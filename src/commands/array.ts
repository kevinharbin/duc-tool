// SPDX-License-Identifier: GPL-3.0-only
/**
 * Array entry for geometry.set: rows, columns, a vendor spacer or custom
 * pitches, blank positions, per-row counts and stagger. A cell that already
 * has a conduit keeps it, with its circuits.
 */

import { COVER_MIN_IN } from "../engine/geometry.ts";
import { IN_PER_M, M_PER_IN } from "../engine/units.ts";
import { cellOf, columnOffsets, gridOf, heightAbove, seatOf, spacerFor, spacerSetup } from "../library/array-layout.ts";
import { allSpacers } from "../library/project-library.ts";
import { CUSTOM_SPACER, type SpacerRow } from "../library/spacers.ts";
import { bankLayout, circuitConduits, conduitSize, isRaw, rawList, type Raw } from "../schema/layout.ts";
import { readLength, readNumber } from "../schema/parse.ts";

export interface ArrayEntry {
  rows?: unknown;
  columns?: unknown;
  /** Type for positions that have no conduit yet. */
  typeId?: unknown;
  wallRho?: unknown;
  /** Type per position, keyed "row,column" from 1. */
  cellTypes?: Record<string, unknown>;
  /** A vendor and a separation in inches, with an optional trade size per column, or "custom". */
  spacer?: unknown;
  pitchH?: unknown;
  pitchV?: unknown;
  /** Positions with no conduit, "row,column" from 1. */
  blank?: unknown;
  /** Custom only: conduits in each row, centered. */
  rowCounts?: unknown;
  /** Custom only: every second row moves half a pitch. */
  stagger?: unknown;
  /** Size the concrete to the array and the standard cover. On when there is no envelope yet. */
  fitEnvelope?: unknown;
  /** Free layout only: take the rows and columns from where the conduits stand. Every conduit is kept, with its circuits. */
  arrange?: unknown;
}

export interface ArrayHost {
  root: Raw;
  units: "us" | "si";
  bank: Raw;
  conduits: Raw[];
  circuits: Raw[];
  /** Checks one conduit's fields and fills in a library type. */
  fields: (given: Raw) => Raw;
  /** Next free conduit id among those given. */
  newId: (taken: Raw[]) => string;
  length: (value: unknown, name: string) => string;
  written: (metres: number) => string;
  refuse: (code: string, message: string) => never;
}

const MAX_CELLS = 500;

/** The conduits of a free layout with a row and column each, and the array they make. */
function arranged(host: ArrayHost): { conduits: Raw[]; array: ArrayEntry } {
  const { refuse } = host;
  const beside = host.conduits.filter((conduit) => conduit.beside === true);
  const conduits = host.conduits.filter((conduit) => conduit.beside !== true);
  if (conduits.length === 0) refuse("ARRAY", "There are no conduits to arrange.");
  const all = bankLayout(host.root, String(host.bank.id))?.conduits ?? [];
  const placed = conduits.flatMap((conduit, index) => all.filter((item) => item.id === conduit.id).map((item) => ({ ...item, index })));
  const missing = conduits.filter((_, i) => !placed.some((item) => item.index === i));
  if (missing.length > 0) refuse("CONDUIT_POSITION", `Give ${missing.map((item) => String(item.id)).join(", ")} a size and a position first.`);
  const grid = gridOf(placed.map((item) => ({ x: item.xM, y: item.yM, r: item.outerDiameterM / 2 })));
  if (grid.clash) refuse("ARRANGE", `${grid.clash.map((i) => placed[i]!.id).join(" and ")} stand in the same row and column. Move one of them first.`);
  if (grid.rows * grid.columns > MAX_CELLS) refuse("ARRAY", `An array can hold ${MAX_CELLS} positions.`);
  const blank: string[] = [];
  for (let row = 0; row < grid.rows; row++) {
    for (let column = 0; column < grid.columns; column++) {
      if (!grid.cells.some((cell) => cell.row === row && cell.column === column)) blank.push(`${row + 1},${column + 1}`);
    }
  }
  return {
    conduits: [...conduits.map((conduit, i) => ({ ...conduit, cell: grid.cells[placed.findIndex((item) => item.index === i)]! })), ...beside],
    array: { rows: grid.rows, columns: grid.columns, blank, rowCounts: [], stagger: false },
  };
}

export function arrayBank(given: ArrayHost, asked: ArrayEntry, topDepth: unknown): Raw {
  const { arrange, ...plain } = asked;
  const fromFree = arrange === true && given.bank.layoutMode !== "array";
  if (arrange === true && !fromFree) given.refuse("ARRANGE", "This bank already has rows and columns.");
  const found = fromFree ? arranged(given) : null;
  const host = found ? { ...given, conduits: found.conduits } : given;
  const entry: ArrayEntry = found ? { ...plain, ...found.array } : plain;
  const { bank, units, refuse } = host;
  const before = isRaw(bank.array) ? bank.array : {};
  if (!found && bank.layoutMode !== "array" && host.conduits.some((conduit) => conduit.beside !== true)) {
    refuse("FREE_LAYOUT", "This bank has a free layout. Arrange its conduits on spacers, or start from a bank with no conduits.");
  }
  const merged: Raw = { ...before, ...Object.fromEntries(Object.entries(entry).filter(([, value]) => value !== undefined)) };
  const whole = (value: unknown, name: string): number => {
    const n = readNumber(value);
    if (n == null || !Number.isInteger(n) || n < 1) return refuse("ARRAY", `${name} must be a whole number of 1 or more.`);
    return n;
  };
  const spacer = entry.spacer !== undefined ? entry.spacer : bank.spacer;
  const custom = spacer === CUSTOM_SPACER || (isRaw(spacer) && spacer.vendor === CUSTOM_SPACER);
  if (!custom && (!isRaw(spacer) || typeof spacer.vendor !== "string")) refuse("SPACER", "Choose a spacer vendor and separation, or custom spacing.");
  const rowCounts = Array.isArray(merged.rowCounts) && merged.rowCounts.length > 0 ? merged.rowCounts.map((n) => whole(n, "Each row count")) : null;
  const stagger = merged.stagger === true;
  if (!custom && (rowCounts || stagger)) refuse("CUSTOM_ONLY", "Per-row counts and stagger need custom spacing.");
  const rows = rowCounts ? rowCounts.length : whole(merged.rows, "Rows");
  const columns = rowCounts ? Math.max(...rowCounts) : whole(merged.columns, "Columns");
  if (rows * columns > MAX_CELLS) refuse("ARRAY", `An array can hold ${MAX_CELLS} positions.`);
  const blank = (Array.isArray(merged.blank) ? merged.blank : []).map((item) => {
    const [row, column] = String(item).split(",").map(Number);
    if (!Number.isInteger(row) || !Number.isInteger(column) || row! < 1 || column! < 1) refuse("ARRAY", `'${String(item)}' is not a position. Write row,column, such as 1,2.`);
    return `${row},${column}`;
  }).filter((key) => Number(key.split(",")[0]) <= rows && Number(key.split(",")[1]) <= columns);

  // ---- one conduit per position
  const kept = new Map<string, Raw>(host.conduits.flatMap((conduit): [string, Raw][] => {
    const cell = cellOf(conduit);
    return cell ? [[`${cell.row + 1},${cell.column + 1}`, conduit]] : [];
  }));
  const conduits: Raw[] = [];
  for (let row = 0; row < rows; row++) {
    for (let column = 0; column < (rowCounts?.[row] ?? columns); column++) {
      const key = `${row + 1},${column + 1}`;
      if (blank.includes(key)) continue;
      const typeId = entry.cellTypes?.[key];
      const old = kept.get(key);
      const fresh = old && typeId == null
        ? {}
        : host.fields({ typeId: typeId ?? merged.typeId, ...(merged.wallRho != null && merged.wallRho !== "" && !old ? { wallRho: merged.wallRho } : {}) });
      const conduit: Raw = { ...(old ?? { id: host.newId([...host.conduits, ...conduits]) }), ...fresh, cell: { row, column } };
      if (!conduitSize(conduit, units)) refuse("CONDUIT_SIZE", "Choose a conduit type and size for the array.");
      conduits.push(conduit);
    }
  }
  // An arranged bank keeps its conduits in the order it had.
  if (found) conduits.sort((a, b) => host.conduits.findIndex((item) => item.id === a.id) - host.conduits.findIndex((item) => item.id === b.id));
  if (conduits.length === 0) refuse("ARRAY", "Every position is blank.");
  // A conduit kept beside the concrete is no part of the array.
  const beside = host.conduits.filter((conduit) => conduit.beside === true);
  const lost = host.conduits.filter((conduit) => conduit.beside !== true && !conduits.some((item) => item.id === conduit.id));
  const held = lost.filter((conduit) => host.circuits.some((circuit) => circuitConduits(circuit, host.conduits).includes(String(conduit.id))));
  if (held.length > 0) refuse("CONDUIT_IN_USE", `The new array has no place for ${held.map((item) => String(item.id)).join(", ")}, which hold circuits. Move or remove those circuits first.`);

  const od = (conduit: Raw) => conduitSize(conduit, units)!.outerDiameterM * IN_PER_M;
  const next: Raw = { ...bank, layoutMode: "array", conduits };
  next.array = {
    rows, columns,
    ...(merged.typeId ? { typeId: merged.typeId } : {}),
    ...(merged.wallRho != null && merged.wallRho !== "" ? { wallRho: merged.wallRho } : {}),
    ...(blank.length ? { blank } : {}),
    ...(rowCounts ? { rowCounts } : {}),
    ...(stagger ? { stagger } : {}),
  };
  if (custom) next.spacer = { vendor: CUSTOM_SPACER };
  else next.spacer = vendorSpacer(host, spacer as Raw, columns, conduits.map((conduit) => ({ column: cellOf(conduit)!.column, odIn: od(conduit) })));

  // ---- places, from the first column and the trench bottom or the first row
  let places: { x: number; y: number; r: number }[];
  let first = 0;
  let bottomIn = 0;
  if (custom) {
    const pitchH = host.length(merged.pitchH ?? merged.pitchV, "horizontal spacing");
    const pitchV = host.length(merged.pitchV ?? merged.pitchH, "vertical spacing");
    Object.assign(next.array as Raw, { pitchH, pitchV });
    const h = readLength(pitchH, units)! * IN_PER_M;
    const v = readLength(pitchV, units)! * IN_PER_M;
    places = conduits.map((conduit) => {
      const cell = cellOf(conduit)!;
      const centered = rowCounts ? (columns - rowCounts[cell.row]!) / 2 : 0;
      return { x: (cell.column + centered + (stagger && cell.row % 2 === 1 ? 0.5 : 0)) * h, y: cell.row * v, r: od(conduit) / 2 };
    });
  } else {
    const setup = spacerSetup(host.root, next)!;
    const offsets = columnOffsets(setup);
    places = conduits.map((conduit) => {
      const cell = cellOf(conduit)!;
      return { x: offsets[cell.column]!, y: seatOf(od(conduit), setup.columns[cell.column]!).dropIn - heightAbove(setup, cell.column, cell.row), r: od(conduit) / 2 };
    });
  }
  const left = Math.min(...places.map((p) => p.x - p.r));
  const right = Math.max(...places.map((p) => p.x + p.r));
  const top = Math.min(...places.map((p) => p.y - p.r));
  const bottom = Math.max(...places.map((p) => p.y + p.r));
  const envelope = isRaw(bank.envelope) ? bank.envelope : null;
  const write = (inches: number) => host.written(inches * M_PER_IN);
  if (envelope && entry.fitEnvelope !== true) {
    const width = readLength(envelope.width, units);
    const height = readLength(envelope.height, units);
    if (width == null || height == null) return refuse("ENVELOPE", "Enter the envelope width and height first.");
    first = (width * IN_PER_M - left - right) / 2;
    bottomIn = custom ? (height * IN_PER_M - top - bottom) / 2 : height * IN_PER_M;
  } else {
    first = COVER_MIN_IN.left - left;
    bottomIn = COVER_MIN_IN.top - top;
    next.envelope = {
      ...envelope,
      width: write(right - left + COVER_MIN_IN.left + COVER_MIN_IN.right),
      // The spacer base sets the bottom cover. With custom spacing it is the default cover.
      height: write(custom ? bottom - top + COVER_MIN_IN.top + COVER_MIN_IN.bottom : bottomIn),
      topDepth: topDepth == null && envelope ? envelope.topDepth : host.length(topDepth, "top depth"),
    };
  }
  if (!custom) (next.array as Raw).x0 = write(first);
  next.conduits = conduits.map((conduit, i) => {
    const { depth: _depth, ...rest } = conduit;
    return { ...rest, x: write(first + places[i]!.x), y: write(bottomIn + places[i]!.y) };
  });
  (next.conduits as Raw[]).push(...beside);
  return next;
}

/** One vendor and one separation for the bank. A column keeps the size it has; a new one gets the size of its largest conduit. */
function vendorSpacer(host: ArrayHost, given: Raw, columns: number, sizes: { column: number; odIn: number }[]): Raw {
  const rows = allSpacers(host.root);
  const separation = readNumber(given.separation);
  const ofVendor = rows.filter((row) => row.vendor === given.vendor);
  if (ofVendor.length === 0) host.refuse("SPACER", `There is no spacer vendor '${String(given.vendor)}'.`);
  if (separation == null || !ofVendor.some((row) => row.separationIn === separation)) {
    return host.refuse("SPACER", `${String(given.vendor)} spacers hold ${[...new Set(ofVendor.map((row) => row.separationIn))].sort((a, b) => a - b).join(", ")} in. Choose one of these, or custom spacing.`);
  }
  const before = isRaw(host.bank.spacer) && host.bank.spacer.vendor === given.vendor && Array.isArray(host.bank.spacer.columnSizes) ? host.bank.spacer.columnSizes : [];
  const asked = Array.isArray(given.columnSizes) ? given.columnSizes : [];
  const columnSizes = Array.from({ length: columns }, (_, column) => {
    const size = asked[column] ?? before[column];
    if (size) {
      if (!ofVendor.some((row) => row.separationIn === separation && row.tradeSize === String(size))) {
        host.refuse("SPACER", `${String(given.vendor)} has no ${String(size)} in spacer with ${separation} in separation.`);
      }
      return String(size);
    }
    const largest = Math.max(0, ...sizes.filter((item) => item.column === column).map((item) => item.odIn));
    const row: SpacerRow | null = spacerFor(rows, String(given.vendor), separation, largest);
    return row ? row.tradeSize : host.refuse("SPACER", `${String(given.vendor)} has no spacer with ${separation} in separation that holds the conduits in column ${column + 1}.`);
  });
  return { vendor: given.vendor, separation, columnSizes };
}

/** The same conduits with their array positions taken off, for a free layout. */
export function withoutCell(conduits: Raw[]): Raw[] {
  return rawList(conduits).map(({ cell: _cell, ...conduit }) => conduit);
}
