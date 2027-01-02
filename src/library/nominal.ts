// SPDX-License-Identifier: GPL-3.0-only
/**
 * Nominal cables: a short way to a cable when the maker is not known yet.
 * Each one is a real built-in vendor row that stands for the rows of the same
 * voltage, insulation level, type, metal and size. Nothing is averaged. A kind
 * that no vendor row fills is not offered.
 */

import { isRaw, type Raw } from "../schema/layout.ts";
import type { UnitSystem } from "../schema/unit-fields.ts";
import { isOffer, offeredText, offeredValues } from "./offered-values.ts";
import { rowLabel, sizeRank } from "./picker.ts";
import { familySet } from "./size-set.ts";
import { cableFromRow, isShieldedRow, rowProblem } from "./to-cable.ts";
import { NOMINAL_CHOICES } from "./nominal-choices.ts";
import type { CableRow } from "./types.ts";

export const NOMINAL_LEVELS = ["voltage", "insulation", "type", "material", "size"] as const;
export type NominalLevel = (typeof NOMINAL_LEVELS)[number];
export type NominalKind = Record<NominalLevel, string>;

const LABELS: Record<NominalLevel, string> = { voltage: "Voltage", insulation: "Insulation level", type: "Type", material: "Conductor", size: "Size" };
/** In the order they are listed. The first insulation level that exists is the default. */
const ORDER: Record<Exclude<NominalLevel, "size">, string[]> = {
  voltage: ["600 V", "5/8 kV", "15 kV", "25 kV", "35 kV", "0.6/1 kV", "3.6/6 kV", "6/10 kV", "8.7/15 kV", "12/20 kV", "18/30 kV"],
  insulation: ["", "133%", "5 kV at 133%, or 8 kV at 100%", "8 kV at 133%", "100%", "5 kV at 100%"],
  type: [
    "Single conductors, THHN/THWN-2", "Single conductors, XHHW-2", "Single conductors, RHH/RHW-2/USE-2", "Three-conductor tray cable, XHHW-2", "Three-conductor VFD cable", "Four-conductor tray cable, XHHW-2",
    "Single conductors, tape shield", "Three-conductor cable, tape shield",
    "Single conductors, XLPE", "Three-conductor cable, XLPE", "Single conductors, XLPE, tape screen", "Three-conductor cable, XLPE, tape screens",
  ],
  material: ["Cu", "Al"],
};
const [THHN, XHHW, RHH, TRAY, VFD, TRAY_FOUR, MV_SINGLE, MV_THREE, METRIC_SINGLE, METRIC_THREE, METRIC_MV_SINGLE, METRIC_MV_THREE] = ORDER.type as [string, string, string, string, string, string, string, string, string, string, string, string];
/** Families that are not here have no nominal cable. */
const TYPE_OF: Record<string, string> = { L1: THHN, L2: XHHW, L3: RHH, L4: TRAY, L6: VFD, M1: MV_SINGLE, M6: MV_SINGLE, M2: MV_THREE, L7: METRIC_SINGLE, L8: METRIC_THREE, M7: METRIC_MV_SINGLE, M8: METRIC_MV_THREE };

/** The kind of a row, or null when the row cannot stand for one. */
export function nominalKind(row: CableRow): NominalKind | null {
  const type = row.cores === 4 ? (row.family === "L4" ? TRAY_FOUR : undefined) : TYPE_OF[row.family ?? ""];
  const material = row.cond_material === "Al" ? "Al" : row.cond_material?.startsWith("Cu") ? "Cu" : null;
  if (!type || !material || !row.cond_size || (row.cores !== 1 && row.cores !== 3 && row.cores !== 4)) return null;
  const kind = { type, material, size: row.cond_size };
  if (familySet(row.family) === "metric") return { voltage: String(row.voltage_rating), insulation: "", ...kind };
  if (/^L/.test(row.family!)) return { voltage: "600 V", insulation: "", ...kind };
  const rating = String(row.voltage_rating ?? "");
  const level = String(row.insulation_level_pct ?? "");
  if (level === "133/100") return rating === "5 kV 133% / 8 kV 100%" ? { voltage: "5/8 kV", insulation: "5 kV at 133%, or 8 kV at 100%", ...kind } : null;
  if (level !== "100" && level !== "133") return null;
  if (rating === "5 kV" || rating === "8 kV") return { voltage: "5/8 kV", insulation: `${rating} at ${level}%`, ...kind };
  return ORDER.voltage.includes(rating) ? { voltage: rating, insulation: `${level}%`, ...kind } : null;
}

export interface NominalCable {
  kind: NominalKind;
  row: CableRow;
  /** All rows it stands for, itself included. */
  rows: CableRow[];
}

const keyOf = (kind: NominalKind) => NOMINAL_LEVELS.map((level) => kind[level]).join("|");

/** The rows of each kind that can be calculated with the values offered for them. */
export function nominalGroups(rows: readonly CableRow[], checked: ReadonlySet<string>): { kind: NominalKind; rows: CableRow[] }[] {
  const groups = new Map<string, { kind: NominalKind; rows: CableRow[] }>();
  for (const row of rows) {
    const kind = nominalKind(row);
    if (!kind || row.vendorRow || rowLabel(row, checked) !== "vendor" || rowProblem(row) != null) continue;
    const offer = offeredValues(row);
    if (offer.insulationRho == null || (isShieldedRow(row) && offer.shieldRdc20 == null)) continue;
    const key = keyOf(kind);
    groups.get(key)?.rows.push(row) ?? groups.set(key, { kind, rows: [row] });
  }
  return [...groups.values()];
}

export function nominalCables(rows: readonly CableRow[], checked: ReadonlySet<string>): NominalCable[] {
  return nominalGroups(rows, checked).flatMap((group) => {
    const row = group.rows.length === 1 ? group.rows[0] : group.rows.find((item) => NOMINAL_CHOICES.includes(item.id));
    return row ? [{ ...group, row }] : [];
  });
}

export interface NominalLevelView {
  level: NominalLevel;
  label: string;
  selected: string | null;
  choices: string[];
}

export interface NominalState {
  levels: NominalLevelView[];
  resolvedId: string | null;
  /** Why a level is asked again, or what is only made at another insulation level. */
  note: string | null;
  /** How many built-in cables the nominal one stands for. */
  standsFor: number;
  /** Their least and greatest overall diameter, inches. */
  odIn: [number, number] | null;
}

const METALS: Record<string, string> = { Cu: "copper", Al: "aluminum" };

/**
 * Narrows the nominal cables level by level. A level with one value, and the
 * insulation level, need no choice. A choice that no longer exists is asked
 * again and never swapped for what is left, and a metal is not filled in while
 * the other one is made at another insulation level.
 */
export function pickNominal(cables: readonly NominalCable[], selection: Record<string, string>): NominalState {
  let left = cables.slice();
  const levels: NominalLevelView[] = [];
  let note: string | null = null;
  for (const level of NOMINAL_LEVELS) {
    const rank = (value: string) => (level === "size" ? sizeRank(value) : ORDER[level].indexOf(value));
    const choices = [...new Set(left.map((item) => item.kind[level]))].sort((a, b) => rank(a) - rank(b));
    const wanted = selection[level] || null;
    const gone = wanted != null && !choices.includes(wanted);
    let elsewhere = false;
    if (level === "material") {
      const { voltage, insulation, type } = left[0]!.kind;
      const others = cables.filter((item) => item.kind.voltage === voltage && item.kind.type === type && item.kind.insulation !== insulation && !choices.includes(item.kind.material));
      elsewhere = others.length > 0;
      if (elsewhere) note = `${sentence(METALS[others[0]!.kind.material]!)} is not built in for ${voltage} at ${insulation}. It is at ${[...new Set(others.map((item) => item.kind.insulation))].join(" and ")}.`;
    }
    const alone = choices.length === 1 && !gone && !elsewhere;
    const selected = wanted != null && !gone ? wanted : alone || level === "insulation" ? choices[0] ?? null : null;
    // Once a metal is chosen, the other one is no longer in question.
    if (level === "material" && selected != null) note = null;
    if (gone && selected == null && !elsewhere) note = `${sentence(METALS[wanted] ?? wanted)} is not built in for these choices, so choose again.`;
    if (!(choices.length === 1 && choices[0] === "")) levels.push({ level, label: LABELS[level], selected, choices });
    if (selected == null) return { levels, resolvedId: null, note, standsFor: 0, odIn: null };
    left = left.filter((item) => item.kind[level] === selected);
  }
  const found = left[0]!;
  const ods = found.rows.map((row) => row.overall_od_in!);
  return { levels, resolvedId: found.row.id, note, standsFor: found.rows.length, odIn: [Math.min(...ods), Math.max(...ods)] };
}

const sentence = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** The widest cable each nominal one stands for, inches, by row id. */
export function widestIn(cables: readonly NominalCable[]): Map<string, number> {
  return new Map(cables.map((item) => [item.row.id, Math.max(...item.rows.map((row) => row.overall_od_in!))]));
}

/** The built-in rows, and which of them are nominal cables now. */
export interface NominalLibrary {
  row(id: string): CableRow | undefined;
  nominal: ReadonlySet<string>;
}

const OFFERED = ["insulationRho", "jacketRho"] as const;
const LOSS = /^(dielectric(Inner|Outer)Diameter|permittivity|insulationLossFactor)$/;

/** True while the circuit still has the nominal cable as it is offered. An edited one, or one that another row has replaced, need not have the lowest ampacity. */
export function isNominalAsOffered(circuit: Raw, units: UnitSystem, library: NominalLibrary): boolean {
  const cable = isRaw(circuit.cable) ? circuit.cable : {};
  const id = String(cable.libraryId ?? "");
  const row = library.nominal.has(id) ? library.row(id) : undefined;
  if (!row) return false;
  const shield = isRaw(cable.shield) ? cable.shield : {};
  const offer = offeredText(row, units);
  if (!OFFERED.every((key) => (offer[key] ? isOffer(key, String(cable[key] ?? ""), offer[key], units) : cable[key] == null))) return false;
  if (offer.shieldRdc20 && !isOffer("shieldRdc20", String(shield.rdc20 ?? ""), offer.shieldRdc20, units)) return false;
  const built = cableFromRow(row, { insulationRho: cable.insulationRho, jacketRho: cable.jacketRho, shieldRdc20: shield.rdc20 });
  if (!built.ok || (circuit.overallDiameter ?? null) !== (built.value.overallDiameter ?? null)) return false;
  // The loss values of an older file, or none at all, have a mark of their own in the results.
  const older = cable.dielectricOuterDiameter == null || cable.permittivitySource === "listed" || cable.insulationLossFactorSource === "listed";
  const same = (has: Raw, wants: Raw): boolean => [...new Set([...Object.keys(has), ...Object.keys(wants)])].every((key) => {
    if (key === "nominal" || key === "provenance" || /Source$/.test(key) || (OFFERED as readonly string[]).includes(key) || (older && LOSS.test(key))) return true;
    const [a, b] = [has[key], wants[key]];
    return isRaw(a) && isRaw(b) ? same(a, b) : JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
  });
  return same(cable, built.value.cable);
}

/** Says which circuits stand on a nominal cable, and whether that is still on the safe side. An assumption of the result, not a warning. */
export function nominalAssumptions(circuits: readonly Raw[], units: UnitSystem, library: NominalLibrary | null): string[] {
  const used = circuits.filter((circuit) => isRaw(circuit.cable) && circuit.cable.nominal === true);
  const offered = used.filter((circuit) => !library || isNominalAsOffered(circuit, units, library));
  const line = (of: readonly Raw[], one: string, more: string, rest: string) => (of.length === 0 ? [] : [`${of.length === 1 ? "Circuit" : "Circuits"} ${of.map((circuit) => String(circuit.id)).join(", ")} ${of.length === 1 ? one : more} ${rest}`]);
  return [
    ...line(offered, "uses", "use", "a nominal cable: of the built-in cables of its kind, the one with the lowest ampacity in a reference bank. It is a conservative stand-in until the exact cable is chosen."),
    ...line(used.filter((circuit) => !offered.includes(circuit)), "started", "started", "from a nominal cable that no longer matches the one offered now. It may not have the lowest ampacity of its kind, so do not take it as conservative. Choose the exact cable, or the nominal one again."),
  ];
}
