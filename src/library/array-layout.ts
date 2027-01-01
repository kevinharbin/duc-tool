// SPDX-License-Identifier: GPL-3.0-only
/**
 * Where the conduits of an array sit when a vendor spacer holds them. Core
 * spec v1.0.1 section 3. Positions are worked out here and never typed in:
 * the spacer columns stand on the trench bottom, which is the bottom of the
 * concrete, and each spacer cell holds one conduit. Lengths in this file are
 * inches unless the name ends in M.
 */

import { COVER_MIN_IN, edgeGapM } from "../engine/geometry.ts";
import type { Issue } from "../engine/types.ts";
import { IN_PER_M, M_PER_IN } from "../engine/units.ts";
import { conduitSize, isRaw, rawBanks, rawList, unitsOf, type Raw } from "../schema/layout.ts";
import { readLength } from "../schema/parse.ts";
import { allSpacers } from "./project-library.ts";
import { CUSTOM_SPACER, SPACERS, type SpacerRow } from "./spacers.ts";

/** Saddle bottom to the underside of the reducer. Core spec section 3 names it as an adjustable constant. */
export const REDUCER_SEAT_OFFSET_IN = 0.5;
/** Part of the reducer height D that the spec takes off when it finds the top of the clip. */
const CLIP_ALLOWANCE_IN = 0.314;
/** Carlon Snap-Loc reducers, ABB TDS000976 A: conduit OD held, smallest spacer OD, seat height B and height D. */
const REDUCERS = [
  { part: "S287F", odIn: 1.315, fromOdIn: 2.375, b: 1.106, d: 2.15 },
  { part: "S287J", odIn: 2.375, fromOdIn: 3.5, b: 1.656, d: 3.26 },
];
const SAME = 0.0005;

export interface Seat {
  /** Conduit center below the spacer center. Negative is above. */
  dropIn: number;
  holder: "spacer" | "saddle" | "reducer" | "oversize";
  /** Reducer part number. */
  part: string | null;
  /** False when a reducer stands above the spacer cell. */
  fits: boolean;
}

/** Where a conduit rests in one spacer cell. */
export function seatOf(conduitOdIn: number, spacer: Pick<SpacerRow, "odIn" | "series">): Seat {
  const diff = spacer.odIn - conduitOdIn;
  if (Math.abs(diff) < SAME) return { dropIn: 0, holder: "spacer", part: null, fits: true };
  if (diff < 0) return { dropIn: 0, holder: "oversize", part: null, fits: true };
  const reducer = spacer.series === "Snap-Loc"
    ? REDUCERS.find((item) => Math.abs(item.odIn - conduitOdIn) < SAME && spacer.odIn > item.fromOdIn - SAME)
    : undefined;
  if (!reducer) return { dropIn: diff / 2, holder: "saddle", part: null, fits: true };
  const seat = REDUCER_SEAT_OFFSET_IN + reducer.b;
  const top = Math.max(seat + conduitOdIn / 2, REDUCER_SEAT_OFFSET_IN + reducer.d - CLIP_ALLOWANCE_IN);
  return { dropIn: spacer.odIn / 2 - seat, holder: "reducer", part: reducer.part, fits: top <= spacer.odIn + SAME };
}

/** What the first bank of a project is sized for when only its name is given. Kevin Harbin, 23 Dec 2026. The 2 in is the default gap of Core spec section 9. */
export const FIRST_BANK = { rows: 3, columns: 3, tradeSize: "6", separationIn: 2, topDepthIn: 36 };

/** The concrete that the Array form would make for FIRST_BANK, inches. The metric 160 mm conduit is smaller than 6 in, so it has the same room. */
export function firstBankEnvelope(): { widthIn: number; heightIn: number; topDepthIn: number } {
  const { rows, columns, tradeSize, separationIn, topDepthIn } = FIRST_BANK;
  const row = SPACERS.find((item) => item.tradeSize === tradeSize && item.separationIn === separationIn)!;
  return {
    widthIn: COVER_MIN_IN.left + (columns - 1) * row.pitchIn + row.odIn + COVER_MIN_IN.right,
    heightIn: COVER_MIN_IN.top + row.odIn / 2 + (rows - 1) * row.pitchIn + row.baseToCentreIn!,
    topDepthIn,
  };
}

/** The spacer for a trade size, or the smallest one the conduit fits in. */
export function spacerFor(rows: readonly SpacerRow[], vendor: string, separationIn: number, odIn: number): SpacerRow | null {
  return rows
    .filter((row) => row.vendor === vendor && Math.abs(row.separationIn - separationIn) < 1e-9 && row.odIn >= odIn - SAME)
    .sort((a, b) => a.odIn - b.odIn)[0] ?? null;
}

export interface SpacerSetup {
  vendor: string;
  separationIn: number;
  columnSizes: string[];
  rows: number;
  /** One spacer row per column. */
  columns: SpacerRow[];
}

/** The vendor spacer of a bank, or null for custom spacing, a free layout, or a setup that cannot be read. */
export function spacerSetup(root: unknown, bank: Raw): SpacerSetup | null {
  const { spacer, array } = bank;
  if (bank.layoutMode !== "array" || !isRaw(spacer) || !isRaw(array) || spacer.vendor === CUSTOM_SPACER) return null;
  if (typeof spacer.vendor !== "string" || typeof spacer.separation !== "number" || typeof array.rows !== "number" || !Array.isArray(spacer.columnSizes)) return null;
  const rows = allSpacers(root);
  const columnSizes = spacer.columnSizes.map(String);
  const columns = columnSizes.map((size) => rows.find((row) => row.vendor === spacer.vendor && row.separationIn === spacer.separation && row.tradeSize === size));
  if (columns.some((row) => !row)) return null;
  return { vendor: spacer.vendor, separationIn: spacer.separation, columnSizes, rows: array.rows, columns: columns as SpacerRow[] };
}

/** Column center lines from the first: half of each spacer OD, plus the separation. */
export function columnOffsets(setup: SpacerSetup): number[] {
  const out = [0];
  for (let i = 1; i < setup.columns.length; i++) out.push(out[i - 1]! + (setup.columns[i - 1]!.odIn + setup.columns[i]!.odIn) / 2 + setup.separationIn);
  return out;
}

/** Spacer center above the trench bottom. A row with no base height stands at 3 in clear, the default cover. */
export function heightAbove(setup: SpacerSetup, column: number, row: number): number {
  const spacer = setup.columns[column]!;
  return (spacer.baseToCentreIn ?? 3 + spacer.odIn / 2) + (setup.rows - 1 - row) * spacer.pitchIn;
}

export function cellOf(conduit: Raw): { row: number; column: number } | null {
  const { cell } = conduit;
  return isRaw(cell) && Number.isInteger(cell.row) && Number.isInteger(cell.column) ? { row: cell.row as number, column: cell.column as number } : null;
}

export interface GridFit {
  rows: number;
  columns: number;
  /** Row and column of each conduit, in the order given. */
  cells: { row: number; column: number }[];
  /** Two conduits that fall in one place, if any. */
  clash: [number, number] | null;
}

/** Positions that belong together along one direction. A conduit joins the group whose middle lies within the larger radius. */
function group(at: number[], radius: number[]): { group: number[]; middle: number[]; radius: number[] } {
  const of: number[] = [];
  const middle: number[] = [];
  const largest: number[] = [];
  const members: number[] = [];
  for (const i of at.map((_, i) => i).sort((a, b) => at[a]! - at[b]!)) {
    const last = middle.length - 1;
    if (last >= 0 && at[i]! - middle[last]! < Math.max(radius[i]!, largest[last]!)) {
      middle[last] = (middle[last]! * members[last]! + at[i]!) / (members[last]! + 1);
      members[last]!++;
      largest[last] = Math.max(largest[last]!, radius[i]!);
    } else {
      middle.push(at[i]!);
      largest.push(radius[i]!);
      members.push(1);
    }
    of[i] = middle.length - 1;
  }
  return { group: of, middle, radius: largest };
}

/** The rows and columns that conduits placed by hand already stand in. Any one unit of length. */
export function gridOf(conduits: readonly { x: number; y: number; r: number }[]): GridFit {
  const radii = conduits.map((item) => item.r);
  const rows = group(conduits.map((item) => item.y), radii);
  const across = group(conduits.map((item) => item.x), radii);
  let columns = across.middle.length;
  const column = [...across.group];
  // Columns that could not stand side by side come from staggered or centered rows.
  // The fullest row then gives the columns, and the others keep their order in it.
  if (across.middle.some((middle, i) => i > 0 && middle - across.middle[i - 1]! < (across.radius[i - 1]! + across.radius[i]!) * (1 - 1e-6))) {
    const inRow = rows.middle.map((_, row) => conduits.map((_, i) => i).filter((i) => rows.group[i] === row).sort((a, b) => conduits[a]!.x - conduits[b]!.x));
    const fullest = inRow.reduce((a, b) => (b.length > a.length ? b : a));
    columns = fullest.length;
    for (const row of inRow) {
      let next = 0;
      row.forEach((i, k) => {
        const end = columns - (row.length - k);
        let best = next;
        for (let at = next; at <= end; at++) {
          if (Math.abs(conduits[fullest[at]!]!.x - conduits[i]!.x) < Math.abs(conduits[fullest[best]!]!.x - conduits[i]!.x) - 1e-9) best = at;
        }
        column[i] = best;
        next = best + 1;
      });
    }
  }
  const cells = conduits.map((_, i) => ({ row: rows.group[i]!, column: column[i]! }));
  const second = cells.findIndex((cell, i) => cells.findIndex((other) => other.row === cell.row && other.column === cell.column) < i);
  const clash: GridFit["clash"] = second < 0 ? null : [cells.findIndex((cell) => cell.row === cells[second]!.row && cell.column === cells[second]!.column), second];
  return { rows: rows.middle.length, columns, cells, clash };
}

export interface SpacerPlacement {
  id: string;
  index: number;
  row: number;
  column: number;
  spacerId: string;
  center: { xIn: number; yIn: number };
  /** Conduit center below the spacer center, inches. Negative is above. */
  saddleDropIn: number;
  holder: Seat["holder"];
  part: string | null;
  fits: boolean;
  odIn: number;
}

export function spacerPlacements(root: unknown, bank: Raw): SpacerPlacement[] {
  const setup = spacerSetup(root, bank);
  const units = unitsOf(root);
  if (!setup || !isRaw(bank.envelope)) return [];
  const height = readLength(bank.envelope.height, units);
  const first = readLength((bank.array as Raw).x0, units);
  if (height == null || first == null) return [];
  const offsets = columnOffsets(setup);
  return rawList(bank.conduits).flatMap((conduit, index) => {
    const cell = cellOf(conduit);
    const size = conduitSize(conduit, units);
    const spacer = cell && setup.columns[cell.column];
    if (!cell || !size || !spacer) return [];
    const odIn = size.outerDiameterM * IN_PER_M;
    const seat = seatOf(odIn, spacer);
    return [{
      id: String(conduit.id),
      index,
      ...cell,
      spacerId: spacer.id,
      center: { xIn: first * IN_PER_M + offsets[cell.column]!, yIn: height * IN_PER_M - heightAbove(setup, cell.column, cell.row) + seat.dropIn },
      saddleDropIn: seat.dropIn,
      holder: seat.holder,
      part: seat.part,
      fits: seat.fits,
      odIn,
    }];
  });
}

/** What the spacer choice means for the conduits. Nothing here blocks a run; an overlap is caught by the geometry checks. */
export function spacerIssues(root: unknown, bank: Raw): Issue[] {
  const setup = spacerSetup(root, bank);
  if (!setup) return [];
  const placed = spacerPlacements(root, bank);
  const asConduit = (item: SpacerPlacement) => ({ id: item.id, xM: item.center.xIn * M_PER_IN, yM: item.center.yIn * M_PER_IN, outerDiameterM: item.odIn * M_PER_IN });
  const out: Issue[] = [];
  for (const item of placed) {
    const spacer = setup.columns[item.column]!;
    if (item.holder === "oversize") {
      const nearest = placed.filter((other) => other !== item)
        .map((other) => ({ id: other.id, gap: edgeGapM(asConduit(item), asConduit(other)) * IN_PER_M }))
        .sort((a, b) => a.gap - b.gap)[0];
      const gap = !nearest ? "" : nearest.gap >= 0 ? ` The gap to ${nearest.id} is ${nearest.gap.toFixed(3)} in.` : ` It overlaps ${nearest.id} by ${(-nearest.gap).toFixed(3)} in.`;
      out.push({ code: "SPACER_OVERSIZE", message: `Conduit ${item.id} (OD ${Number(item.odIn.toFixed(3))} in) is larger than its ${spacer.tradeSize} in spacer.${gap} The spacer size was not changed.`, path: item.id });
    }
    if (!item.fits) out.push({ code: "REDUCER_FIT", message: `Conduit ${item.id}: reducer ${item.part} stands above its ${spacer.tradeSize} in spacer.`, path: item.id });
  }
  setup.columns.forEach((spacer, column) => {
    const inside = placed.filter((item) => item.column === column);
    if (inside.length === 0) return;
    const largest = Math.max(...inside.map((item) => item.odIn));
    const better = largest < spacer.odIn - SAME ? spacerFor(allSpacers(root), setup.vendor, setup.separationIn, largest) : null;
    if (better && better.odIn < spacer.odIn - SAME) {
      out.push({ code: "SPACER_SMALLER", message: `Column ${column + 1}: every conduit also fits a ${better.tradeSize} in spacer.`, path: inside[0]!.id });
    } else if (largest < spacer.odIn - SAME) {
      out.push({ code: "SPACER_NONE", message: `Column ${column + 1}: ${setup.vendor} has no spacer for this conduit size with ${setup.separationIn} in separation, so the ${spacer.tradeSize} in one is used. Custom spacing is the other choice.`, path: inside[0]!.id });
    }
  });
  return out;
}

/** Positions that no longer match the spacer. Applied after every edit, so a spacer bank stays on pitch. */
export function spacerWrites(root: unknown, write: (meters: number) => string): { path: string; value: string }[] {
  const units = unitsOf(root);
  return rawBanks(root).flatMap(({ bank, path }) =>
    spacerPlacements(root, bank).flatMap((item) => {
      const conduit = rawList(bank.conduits)[item.index]!;
      return ([["x", item.center.xIn], ["y", item.center.yIn]] as const).flatMap(([key, inches]) => {
        const at = readLength(conduit[key], units);
        const value = write(inches * M_PER_IN);
        return at != null && Math.abs(at - readLength(value, units)!) < 1e-9 ? [] : [{ path: `${path}.conduits[${item.index}].${key}`, value }];
      });
    }));
}

