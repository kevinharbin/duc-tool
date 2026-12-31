// SPDX-License-Identifier: GPL-3.0-only
/**
 * Values the data sheets leave out, offered for one library row. Nothing here
 * is used until the user accepts it, and an accepted resistivity still counts
 * as EXAMPLE DATA.
 */

import { CU_OHM_CMIL_PER_FT_20C } from "../engine/electrical.ts";
import { awgDiameterMil } from "../engine/units.ts";
import { numberIn, type UnitSystem } from "../schema/unit-fields.ts";
import type { CableRow } from "./types.ts";

export const OFFERED_RHO_SOURCE = "IEC 60287-2-1, as listed by Cableizer";

export interface OfferedValues {
  /** °C·cm/W. */
  insulationRho: number | null;
  jacketRho: number | null;
  /** µΩ/ft at 20 °C. The least the shield can have, see leastShieldOhm. */
  shieldRdc20: number | null;
}

/** Thermal resistivity by material, °C·cm/W. EPR and PVC insulation depend on the voltage class. */
function insulationRho(row: CableRow): number | null {
  const name = row.ins_material ?? "";
  const medium = /^M/.test(row.family ?? "");
  if (/EPR/.test(name)) return medium ? 500 : 350;
  if (/XLPE/.test(name)) return 350;
  if (/PVC/.test(name)) return medium ? 600 : 500;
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
    // PVC only: the list has no value for CPE.
    jacketRho: !row.vendorRow && /^PVC/.test(row.jacket_material ?? "") ? 500 : null,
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
