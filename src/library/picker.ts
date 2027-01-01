// SPDX-License-Identifier: GPL-3.0-only
/**
 * Cascading cable picker. Core spec section 9.
 * Levels: family, voltage and insulation level, material, configuration, size.
 * The signed five levels do not always identify one built-in row (more than one
 * vendor row can share them). Further levels are added only while more than one
 * row remains, and only a level that still distinguishes those rows.
 */

import { rowProblem } from "./to-cable.ts";
import type { CableRow, RowLabel } from "./types.ts";

export const SPEC_LEVELS = ["family", "voltageLevel", "material", "configuration", "size"] as const;
export const EXTRA_LEVELS = ["vendor", "productLine", "stranding", "groundSize", "jacket", "overallOd", "catalogNumber", "id"] as const;
export type PickerLevel = (typeof SPEC_LEVELS)[number] | (typeof EXTRA_LEVELS)[number];

export const LEVEL_LABELS: Record<PickerLevel, string> = {
  family: "Family",
  voltageLevel: "Voltage and insulation level",
  material: "Material",
  configuration: "Configuration",
  size: "Size",
  vendor: "Vendor",
  productLine: "Product line",
  stranding: "Stranding",
  groundSize: "Ground size",
  jacket: "Jacket",
  overallOd: "Overall OD (in)",
  catalogNumber: "Catalog number",
  id: "Library id",
};

/** The names of the cable families. Core spec section 4. */
export const FAMILY_NAMES: Record<string, string> = {
  L1: "LV 600 V: THHN/THWN-2",
  L2: "LV: XHHW-2",
  L3: "LV: RHH/RHW-2/USE-2",
  L4: "LV: TC-ER multiconductor",
  L5: "LV: MC feeder",
  L6: "LV: VFD cable, TC-ER, symmetrical grounds",
  M1: "MV-105 EPR, 1/C, tape shield",
  M2: "MV-105 EPR, 3/C, tape shield",
  M5: "MV-105 EPR, 1/C, concentric neutral",
  M6: "MV-105 TR-XLPE, 1/C, tape shield",
  L7: "LV 0.6/1 kV: XLPE, 1/C, mm² sizes",
  L8: "LV 0.6/1 kV: XLPE, 3/C, mm² sizes",
  M7: "MV XLPE, 1/C, tape screen, mm² sizes",
  M8: "MV XLPE, 3/C, tape screens, mm² sizes",
};

const EXTRA_NOTE = "More than one cable fits the choices so far, so the picker asks for more detail until one is left.";

export interface PickerChoice {
  value: string;
  count: number;
  exampleDataCount: number;
  /** Rows the engine refuses, because data is missing or the construction is not covered. */
  unusableCount: number;
}

export interface PickerLevelView {
  level: PickerLevel;
  label: string;
  extra: boolean;
  selected: string | null;
  choices: PickerChoice[];
}

export interface PickerState {
  levels: PickerLevelView[];
  nextLevel: PickerLevel | null;
  matchCount: number;
  resolvedId: string | null;
  note: string | null;
}

export function levelValue(row: CableRow, level: PickerLevel): string {
  switch (level) {
    case "family":
      return text(row.family);
    case "voltageLevel":
      return voltageLevel(row);
    case "material":
      return text(row.cond_material);
    case "configuration":
      return row.cores == null ? "(none)" : `${row.cores}/C`;
    case "size":
      return text(row.cond_size);
    case "vendor":
      return text(row.vendor);
    case "productLine":
      return text(row.product_line);
    case "stranding":
      return stranding(row.cond_strands);
    case "groundSize":
      return text(row.ground_size);
    case "jacket":
      return text(row.jacket_material);
    case "overallOd":
      return row.overall_od_in == null ? "(none)" : String(row.overall_od_in);
    case "catalogNumber":
      return text(row.catalog_number);
    case "id":
      return text(row.id);
  }
}

const TYPO = "suspected_vendor_typo:";

export function rowLabel(row: CableRow, checkedIds: ReadonlySet<string>): RowLabel {
  const flags = Array.isArray(row.flags) ? row.flags.map((flag) => flag.toLowerCase()) : [];
  if (row.source_kind === "generic" || flags.includes("generic")) return "Generic";
  if (flags.some((flag) => flag.startsWith(TYPO)) || !checkedIds.has(row.id)) return "EXAMPLE DATA";
  return "vendor";
}

export function sourceTag(row: CableRow, label: RowLabel): string {
  const citation = [row.vendor, row.product_line, row.spec_number, (row.page ?? row.page_text) != null ? `p.${row.page ?? row.page_text}` : null, row.revision_date || row.revision_id]
    .filter((part) => part != null && String(part).trim() !== "")
    .map((part) => String(part))
    .join(" · ");
  if (label === "vendor") return citation || "vendor";
  return citation ? `${label} · ${citation}` : label;
}

export function pickRows(rows: readonly CableRow[], selection: Record<string, string>, checkedIds: ReadonlySet<string>, options: { fillSingle?: boolean } = {}): PickerState {
  const levels: PickerLevelView[] = [];
  let subset = rows.slice();
  let usedExtra = false;
  const push = (level: PickerLevel, extra: boolean): boolean => {
    const choices = group(subset, level, checkedIds);
    // With fillSingle, a level with one value left needs no choice.
    const wanted = selection[level];
    const selected = options.fillSingle && choices.length === 1 && !choices.some((choice) => choice.value === wanted) ? choices[0]!.value : wanted;
    const known = selected != null && choices.some((choice) => choice.value === selected);
    levels.push({ level, label: LEVEL_LABELS[level], extra, selected: known ? selected : null, choices });
    if (!known) return false;
    subset = subset.filter((row) => levelValue(row, level) === selected);
    return true;
  };
  for (const level of SPEC_LEVELS) {
    if (!push(level, false)) return finish(levels, level, subset, usedExtra);
  }
  for (const level of EXTRA_LEVELS) {
    if (subset.length <= 1) break;
    const distinct = new Set(subset.map((row) => levelValue(row, level)));
    if (distinct.size <= 1) continue;
    usedExtra = true;
    if (!push(level, true)) return finish(levels, level, subset, usedExtra);
  }
  return finish(levels, null, subset, usedExtra);
}

/** Every level of one row, to start the picker at it. */
export function selectionOf(row: CableRow): Record<string, string> {
  return Object.fromEntries([...SPEC_LEVELS, ...EXTRA_LEVELS].map((level) => [level, levelValue(row, level)]));
}

export function findRow(rows: readonly CableRow[], id: string): CableRow | undefined {
  return rows.find((row) => row.id === id);
}

function finish(levels: PickerLevelView[], nextLevel: PickerLevel | null, subset: readonly CableRow[], usedExtra: boolean): PickerState {
  const resolvedId = nextLevel == null && subset.length === 1 ? subset[0]!.id : null;
  return {
    levels,
    nextLevel,
    matchCount: subset.length,
    resolvedId,
    note: usedExtra ? EXTRA_NOTE : null,
  };
}

function group(rows: readonly CableRow[], level: PickerLevel, checkedIds: ReadonlySet<string>): PickerChoice[] {
  const counts = new Map<string, { count: number; exampleDataCount: number; unusableCount: number }>();
  for (const row of rows) {
    const value = levelValue(row, level);
    const current = counts.get(value) ?? { count: 0, exampleDataCount: 0, unusableCount: 0 };
    current.count += 1;
    if (rowLabel(row, checkedIds) !== "vendor") current.exampleDataCount += 1;
    if (rowProblem(row) != null) current.unusableCount += 1;
    counts.set(value, current);
  }
  return [...counts.entries()]
    .map(([value, stats]) => ({ value, ...stats }))
    .sort((a, b) => compareValues(level, a.value, b.value));
}

function compareValues(level: PickerLevel, a: string, b: string): number {
  if (level === "size") return sizeRank(a) - sizeRank(b) || a.localeCompare(b);
  if (level === "overallOd") return Number(a) - Number(b) || a.localeCompare(b);
  return a.localeCompare(b, undefined, { numeric: true });
}

export function sizeRank(value: string): number {
  const awg = /^(\d+) AWG$/i.exec(value);
  if (awg) return -Number(awg[1]);
  const aught = /^(\d+)\/0 AWG$/i.exec(value);
  if (aught) return 1000 + Number(aught[1]);
  const kcmil = /^(\d+(?:\.\d+)?) kcmil$/i.exec(value);
  if (kcmil) return 2000 + Number(kcmil[1]);
  const metric = /^(\d+(?:\.\d+)?) mm²$/i.exec(value);
  if (metric) return 5000 + Number(metric[1]);
  return 9000;
}

function voltageLevel(row: CableRow): string {
  const voltage = text(row.voltage_rating);
  const insulation = row.insulation_level_pct;
  if (insulation == null || insulation === "") return voltage;
  return `${voltage} | ${insulation}%`;
}

function stranding(value: CableRow["cond_strands"]): string {
  if (value == null || value === "") return "(none)";
  if (value === "solid") return "solid";
  return `${value} strands`;
}

function text(value: unknown): string {
  if (value == null || value === "") return "(none)";
  return String(value);
}
