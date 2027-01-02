// SPDX-License-Identifier: GPL-3.0-only
/**
 * Values the data sheets leave out, offered for one library row. Nothing here
 * is used until the user accepts it. A resistivity that is still the offered one
 * is listed with the assumptions and its source. A typed one is EXAMPLE DATA.
 */

import { CU_OHM_CMIL_PER_FT_20C } from "../engine/electrical.ts";
import { awgDiameterMil } from "../engine/units.ts";
import { numberIn, type UnitSystem } from "../schema/unit-fields.ts";
import { isRaw, type Raw } from "../schema/layout.ts";
import { builtInWall } from "./conduits.ts";
import type { CableRow } from "./types.ts";

export const OFFERED_RHO_SOURCE = "Annex B [N4]";

export interface OfferedValues {
  /** °C·cm/W. */
  insulationRho: number | null;
  jacketRho: number | null;
  /** µΩ/ft at 20 °C. The least the shield can have, see leastShieldOhm. */
  shieldRdc20: number | null;
}

/** Annex B values by material [N4], °C·cm/W: rubber and rubber-like, polyethylene, PVC. It does not list XLPE. */
function insulationRho(row: CableRow): number | null {
  const name = row.ins_material ?? "";
  if (/EPR/.test(name)) return 500;
  if (/XLPE/.test(name)) return 450;
  if (/PVC/.test(name)) return 650;
  return null;
}

/**
 * Least DC resistance of a copper shield at 20 °C, µΩ/ft, from its printed
 * size: all the copper of the lapped tape carries current straight along the
 * cable, or the neutral wires have no lay. A real shield is higher. For a
 * power cable shield the lower value gives more shield loss, so it errs
 * toward a lower ampacity.
 */
export function leastShieldOhm(row: CableRow): number | null {
  if (!/copper|concentric/i.test(row.shield_type ?? "")) return null;
  let cmil: number;
  if (/concentric/i.test(row.shield_type ?? "")) {
    const awg = Number(String(row.cn_wire_awg ?? "").replace(/\D/g, ""));
    const count = Number(row.cn_wire_count);
    if (!(awg > 0) || !(count > 0)) return null;
    cmil = count * awgDiameterMil(awg) ** 2;
  } else {
    const lap = parseFloat(String(row.shield_tape_overlap_pct ?? ""));
    if (typeof row.shield_tape_thk_mil !== "number" || typeof row.ins_shield_od_in !== "number" || !(lap >= 0 && lap < 100)) return null;
    // A tape lapped by L puts 1 / (1 − L) layers of copper round the cable. π d t square mils is 4 d t circular mils.
    cmil = (4 * (row.ins_shield_od_in * 1000 + row.shield_tape_thk_mil) * row.shield_tape_thk_mil) / (1 - lap / 100);
  }
  return (CU_OHM_CMIL_PER_FT_20C / cmil) * 1e6;
}

export function offeredValues(row: CableRow): OfferedValues {
  const shield = row.vendorRow ? null : leastShieldOhm(row);
  return {
    insulationRho: row.vendorRow ? null : insulationRho(row),
    // PVC only: Annex B has no value for CPE.
    jacketRho: !row.vendorRow && /^PVC/.test(row.jacket_material ?? "") ? 650 : null,
    shieldRdc20: shield == null ? null : Number(shield.toPrecision(3)),
  };
}

/** The offers as the text of the entry boxes, in project units. Blank where there is none. */
export function offeredText(row: CableRow, units: "us" | "si"): Record<keyof OfferedValues, string> {
  const offer = offeredValues(row);
  const rho = (value: number | null) => (value == null ? "" : String(units === "us" ? value : value / 100));
  const ohm = offer.shieldRdc20;
  return {
    insulationRho: rho(offer.insulationRho),
    jacketRho: rho(offer.jacketRho),
    shieldRdc20: ohm == null ? "" : String(units === "us" ? ohm : Number((ohm / 1e6 / 0.3048).toPrecision(3))),
  };
}

export type EnteredValues = Record<keyof OfferedValues, string>;

const KINDS = { insulationRho: "rho", jacketRho: "rho", shieldRdc20: "resistance" } as const;

/** True when an entry box holds the offered value, whatever unit is written with it. */
export function isOffer(key: keyof OfferedValues, entered: string, offered: string, units: UnitSystem): boolean {
  if (!entered.trim() || !offered) return !entered.trim() && !offered;
  const value = numberIn(entered, units, KINDS[key]);
  return value != null && Math.abs(value - Number(offered)) <= 1e-4 * Number(offered);
}

/**
 * The entered values when a circuit goes from one cable to another. An accepted
 * offer becomes the offer for the new cable. A typed resistivity stays only with
 * the same material, and a typed shield resistance only with the same cable.
 */
export function carryValues(from: CableRow, to: CableRow, held: EnteredValues, units: UnitSystem): EnteredValues {
  if (from.id === to.id) return held;
  const was = offeredText(from, units);
  const now = offeredText(to, units);
  const next = (key: keyof OfferedValues, same: boolean) =>
    !held[key].trim() ? "" : isOffer(key, held[key], was[key], units) ? now[key] : same ? held[key] : "";
  return {
    insulationRho: next("insulationRho", from.ins_material != null && from.ins_material === to.ins_material),
    jacketRho: next("jacketRho", from.jacket_material != null && from.jacket_material === to.jacket_material),
    shieldRdc20: next("shieldRdc20", false),
  };
}

/**
 * As carryValues, for a nominal cable: a box that is blank only because the
 * cable before had nothing to offer takes the offer of the new one, so the
 * values do not depend on the order of the choices. `from` is null for a first
 * cable. The same cable again changes nothing, so a cleared box stays clear.
 */
export function fillValues(from: CableRow | null, to: CableRow, held: EnteredValues, units: UnitSystem): EnteredValues {
  if (from?.id === to.id) return held;
  const now = offeredText(to, units);
  const was = from ? offeredText(from, units) : null;
  const carried = from ? carryValues(from, to, held, units) : held;
  return {
    insulationRho: carried.insulationRho.trim() ? carried.insulationRho : now.insulationRho,
    // Left blank on purpose, it means the same as the insulation.
    jacketRho: carried.jacketRho.trim() || (was?.jacketRho && !held.jacketRho.trim()) ? carried.jacketRho : now.jacketRho,
    shieldRdc20: carried.shieldRdc20.trim() ? carried.shieldRdc20 : now.shieldRdc20,
  };
}

/** Finds a built-in row by its id. */
export type RowLookup = (id: string) => CableRow | undefined;

/** Which resistivities of a circuit's cable are the ones offered for its library row. */
export function offeredRhos(circuit: unknown, units: UnitSystem, rowOf: RowLookup | undefined): { row: CableRow | null; insulationRho: boolean; jacketRho: boolean } {
  const cable = isRaw(circuit) && isRaw(circuit.cable) ? circuit.cable : {};
  const row = typeof cable.libraryId === "string" ? rowOf?.(cable.libraryId) ?? null : null;
  if (!row) return { row: null, insulationRho: false, jacketRho: false };
  const offer = offeredText(row, units);
  const same = (key: "insulationRho" | "jacketRho") => cable[key] != null && offer[key] !== "" && isOffer(key, String(cable[key]), offer[key], units);
  return { row, insulationRho: same("insulationRho"), jacketRho: same("jacketRho") };
}

/** One line for each set of offered values in use. */
export function offeredAssumptions(circuits: readonly Raw[], units: UnitSystem, rowOf: RowLookup | undefined): string[] {
  const groups = new Map<string, string[]>();
  for (const circuit of circuits) {
    const { row, insulationRho, jacketRho } = offeredRhos(circuit, units, rowOf);
    if (!row || (!insulationRho && !jacketRho)) continue;
    const offer = offeredText(row, units);
    const values = [insulationRho && `insulation ${offer.insulationRho}`, jacketRho && `jacket ${offer.jacketRho}`].filter(Boolean).join(" and ");
    const text = `${values} ${units === "us" ? "°C·cm/W" : "K·m/W"}. Cable sheets do not give the thermal resistivity, so it is the value for the material in ${OFFERED_RHO_SOURCE}.${insulationRho && /XLPE/.test(row.ins_material ?? "") ? " Annex B does not list XLPE, so the value for polyethylene is used." : ""}`;
    groups.set(text, [...(groups.get(text) ?? []), String(circuit.id)]);
  }
  const taped = circuits.filter((circuit) => {
    const id = isRaw(circuit.cable) ? circuit.cable.libraryId : null;
    return typeof id === "string" && rowOf?.(id)?.shield_tape_source != null;
  }).map((circuit) => String(circuit.id));
  if (taped.length > 0) groups.set("the cable sheet names copper tape screens and does not give the tape. A tape of 0.127 mm (5 mil) lapped 25% is used, a common size. A thinner one has less screen loss.", taped);
  return [...groups].map(([text, ids]) => `${ids.length === 1 ? "Circuit" : "Circuits"} ${ids.join(", ")}: ${text}`);
}

/** Follows a value that comes from Annex B and not from the vendor. */
export const ANNEX_MARK = "†";
const ANNEX_NOTE = `${ANNEX_MARK} Annex B value for the material [N4], because the vendor's sheet does not give one.`;

/** The footnote for a table of cables, or "" when none of its resistivities is an offered one. */
export function cableFootnote(circuits: readonly Raw[], units: UnitSystem, rowOf: RowLookup | undefined): string {
  const used = circuits.map((circuit) => offeredRhos(circuit, units, rowOf)).filter((item) => item.insulationRho || item.jacketRho);
  if (used.length === 0) return "";
  return used.some((item) => item.insulationRho && /XLPE/.test(item.row?.ins_material ?? "")) ? `${ANNEX_NOTE} Annex B does not list XLPE, so the value for polyethylene is used.` : ANNEX_NOTE;
}

/** True when the run gives this conduit a wall value from Annex B. */
export function usesAnnexWall(conduit: Raw): boolean {
  return conduit.directBuried !== true && conduit.wallRho == null && conduit.wallThermalResistivity == null && builtInWall(conduit.typeId)?.annexB === true;
}

/** The footnote for a table of conduits, or "" when every wall resistivity is an entered one. */
export function conduitFootnote(conduits: readonly Raw[]): string {
  return conduits.some(usesAnnexWall) ? ANNEX_NOTE : "";
}
