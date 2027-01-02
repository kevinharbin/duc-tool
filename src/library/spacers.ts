// SPDX-License-Identifier: GPL-3.0-only
/**
 * Built-in duct spacers. Core spec v1.0.1 section 3, which names the catalog
 * documents. Read-only; a project row is a copy. The pitch the tool uses is
 * always conduit OD + separation. The catalog pitch is kept as a reference.
 */

import { CONDUIT_TYPES } from "./conduits.ts";

export const SPACER_LIBRARY_VERSION = "builtin-spec-1.0.1";
export const CUSTOM_SPACER = "custom";
/** A catalog pitch further from the tool's pitch than this carries a note, inches. */
export const PITCH_NOTE_IN = 1 / 16;

export interface SpacerRow {
  id: string;
  vendor: string;
  series: string;
  /** One part number for a one-piece design, and then the intermediate is null. */
  partBase: string;
  partIntermediate: string | null;
  tradeSize: string;
  odIn: number;
  separationIn: number;
  pitchIn: number;
  catalogPitchH: number | null;
  catalogPitchV: number | null;
  /** Trench bottom to the center of the bottom duct, inches. */
  baseToCentreIn: number | null;
  source: string;
  notes: string[];
  builtIn: boolean;
}

/** Outside diameter of Sch 40 PVC, Sch 80 PVC, and RGS by trade size. Most other built-in types share it. */
export function tradeSizeOd(tradeSize: string): number | null {
  return CONDUIT_TYPES.find((type) => type.tradeSize === tradeSize)?.odIn ?? null;
}

/** Trade size, base height, then per separation: part letters, separation, catalog vertical and horizontal pitch. */
const CARLON: [string, number, [string, number, number, number][]][] = [
  ["2", 4.25, [["JHN", 1.5, 3.88, 4], ["JJN", 2, 4.38, 4.5], ["JLN", 3, 5.38, 5.5]]],
  ["3", 4.81, [["LHN", 1.5, 5.01, 5.125], ["LJN", 2, 5.51, 5.625], ["LLN", 3, 6.51, 6.625]]],
  ["4", 5.31, [["NFN", 1, 5.73, 5.609], ["NHN", 1.5, 6.01, 6.125], ["NJN", 2, 6.51, 6.625], ["NLN", 3, 7.51, 7.625]]],
  ["5", 5.84, [["PHN", 1.5, 7.07, 7.19], ["PJN", 2, 7.57, 7.69], ["PLN", 3, 8.57, 8.69]]],
  ["6", 6.38, [["RHN", 1.5, 8.14, 8.25], ["RJN", 2, 8.64, 8.75], ["RLN", 3, 9.64, 9.75]]],
  ["8", 7.38, [["SHN", 1.5, 10.14, 10.255], ["SJN", 2, 10.64, 10.755], ["SLN", 3, 11.64, 11.755]]],
];

/** Trade size, then part, separation and base height. */
const UDI: [string, [string, number, number][]][] = [
  ["2", [["2W20-2", 2, 4.188], ["2W30-2", 3, 4.688]]],
  ["3", [["3W20-2", 2, 4.75], ["3W30-2", 3, 5.25]]],
  ["4", [["4W10-2", 1, 4], ["4W15-2", 1.5, 5.25], ["4W20-2", 2, 5.25], ["4W30-2", 3, 5.75]]],
  ["5", [["5W15-2", 1.5, 5.781], ["5W20-2", 2, 5.781], ["5W30-2", 3, 6.281]]],
  ["6", [["6W20-2", 2, 6.312], ["6W30-2", 3, 6.812]]],
  ["8", [["8W20-2", 2, 7.312]]],
];

export function pitchNotes(row: Pick<SpacerRow, "pitchIn" | "catalogPitchH" | "catalogPitchV">): string[] {
  return ([["horizontal", row.catalogPitchH], ["vertical", row.catalogPitchV]] as const).flatMap(([name, catalog]) =>
    catalog != null && Math.abs(catalog - row.pitchIn) > PITCH_NOTE_IN + 1e-9
      ? [`The catalog ${name} spacing is ${catalog} in, ${Math.abs(catalog - row.pitchIn).toFixed(3)} in from the ${row.pitchIn} in used here.`]
      : []);
}

function build(given: Omit<SpacerRow, "odIn" | "pitchIn" | "notes" | "builtIn">, notes: string[]): SpacerRow {
  const odIn = tradeSizeOd(given.tradeSize)!;
  const pitchIn = Number((odIn + given.separationIn).toFixed(4));
  return { ...given, odIn, pitchIn, notes: [...pitchNotes({ ...given, pitchIn }), ...notes], builtIn: true };
}

export const SPACERS: readonly SpacerRow[] = [
  ...CARLON.flatMap(([tradeSize, baseToCentreIn, rows]) => rows.map(([part, separationIn, catalogPitchV, catalogPitchH]) => build({
    id: `CARLON-SNAPLOC-${tradeSize}x${separationIn}`,
    vendor: "ABB/Carlon",
    series: "Snap-Loc",
    partBase: `S288${part}`,
    partIntermediate: `S289${part}`,
    tradeSize,
    separationIn,
    catalogPitchH,
    catalogPitchV,
    baseToCentreIn,
    source: "ABB TDS000674 B (2025); Carlon 3-part specification sheet",
  }, [
    ...(tradeSize === "4" ? ["Base height is from the older Carlon sheet. The current sheet prints 4.50 in."] : []),
    "Listed for nonmetallic duct. RGS has the same outside diameter, so the spacing applies to it too.",
  ]))),
  ...UDI.flatMap(([tradeSize, rows]) => rows.map(([part, separationIn, baseToCentreIn]) => build({
    id: `UDI-WUNPEECE-${tradeSize}x${separationIn}`,
    vendor: "UDI",
    series: "Wunpeece",
    partBase: part,
    partIntermediate: null,
    tradeSize,
    separationIn,
    catalogPitchH: null,
    catalogPitchV: null,
    baseToCentreIn,
    source: "Underground Devices chart form 041995AG (2005)",
  }, tradeSize === "6" || tradeSize === "8" ? [`A 3-way version is also listed (${part.replace(/-2$/, "-3")}).`] : []))),
];

export interface SpacerFilter {
  vendor?: string;
  tradeSize?: string;
  separationIn?: number;
}

export function listSpacers(rows: readonly SpacerRow[], filter: SpacerFilter): SpacerRow[] {
  return rows.filter((row) =>
    (filter.vendor == null || row.vendor.toLowerCase() === filter.vendor.toLowerCase()) &&
    (filter.tradeSize == null || row.tradeSize === filter.tradeSize) &&
    (filter.separationIn == null || Math.abs(row.separationIn - filter.separationIn) < 1e-9));
}
