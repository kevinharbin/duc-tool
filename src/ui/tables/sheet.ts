// SPDX-License-Identifier: GPL-3.0-only
/**
 * Spreadsheet writes. Every change is a command-core request. Paste and
 * fill-down are planned as one batch: one invalid cell rejects the whole
 * action, and a valid action is one undo step.
 */

import { familySet, type SizeSet } from "../../library/size-set.ts";
import type { ConduitType } from "../../library/conduits.ts";
import { carryValues } from "../../library/offered-values.ts";
import { isShieldedRow } from "../../library/to-cable.ts";
import type { CableRow } from "../../library/types.ts";
import type { CommandRequest } from "../../commands/dispatch.ts";
import { builtinCables } from "../../library/builtin.ts";
import { findRow } from "../../library/picker.ts";
import { isRaw, type Raw } from "../../schema/layout.ts";
import { shown } from "../edit-types.ts";
import type { Selection } from "../model.ts";
import {
  cableLevelChoices,
  cableRowsFor,
  cableSelectionOf,
  chooseCableLevel,
  conduitTypeParts,
  ENTERED_SIZE,
  materialChoices,
  resolveConduitType,
  sizeChoices,
  type Choice,
} from "./cascade.ts";
import { isSplit, placesText } from "../../schema/split.ts";
import { circuitOf, conduitOf, type SheetColumn, type SheetRow, type TableKind } from "./rows.ts";
import { parseTsv } from "./tsv.ts";

export interface CellRef {
  rowId: string;
  columnId: string;
}

export interface SheetSelection {
  table: TableKind;
  active: CellRef | null;
  anchor: CellRef | null;
}

export interface CellError {
  rowId: string;
  columnId: string;
  message: string;
}

export interface SheetContext {
  bankId: string;
  conduits: Raw[];
  circuits: Raw[];
  conduitIds: string[];
  /** The project's own cable rows. */
  ownCables?: { row: CableRow }[];
  /** Built-in conduit types and the project's own. */
  conduitTypes?: readonly ConduitType[];
  /** The set of built-in cables the project offers. */
  sizeSet?: SizeSet;
  /** Units of the project. */
  units: "us" | "si";
}

export type DryRun = (request: CommandRequest) => string | null;

const CABLE_LEVEL: Record<string, "family" | "voltageLevel" | "material" | "configuration" | "size"> = {
  family: "family",
  voltageLevel: "voltageLevel",
  cableMaterial: "material",
  configuration: "configuration",
  cableSize: "size",
};

export function selectCell(table: TableKind, cell: CellRef, extend: boolean, current: SheetSelection): SheetSelection {
  if (extend && current.table === table && current.anchor) return { table, active: cell, anchor: current.anchor };
  return { table, active: cell, anchor: cell };
}

export function rangeOf(selection: SheetSelection, rows: SheetRow[], columns: SheetColumn[]): { rowIds: string[]; columnIds: string[] } {
  if (!selection.active || !selection.anchor) return { rowIds: [], columnIds: [] };
  const rowIds = rows.map((row) => row.id);
  const columnIds = columns.map((column) => column.id);
  const r0 = rowIds.indexOf(selection.anchor.rowId);
  const r1 = rowIds.indexOf(selection.active.rowId);
  const c0 = columnIds.indexOf(selection.anchor.columnId);
  const c1 = columnIds.indexOf(selection.active.columnId);
  if (r0 < 0 || r1 < 0 || c0 < 0 || c1 < 0) return { rowIds: [selection.active.rowId], columnIds: [selection.active.columnId] };
  return {
    rowIds: rowIds.slice(Math.min(r0, r1), Math.max(r0, r1) + 1),
    columnIds: columnIds.slice(Math.min(c0, c1), Math.max(c0, c1) + 1),
  };
}

export function drawingSelectionFromSheet(kind: TableKind, rowIds: string[], activeId?: string): Selection | null {
  if (rowIds.length === 0) return null;
  const drawingKind = kind === "circuits" || kind === "cables" ? "circuit" : "conduit";
  return { kind: drawingKind, id: activeId ?? rowIds[rowIds.length - 1]!, ids: rowIds };
}

export function sheetRowsFromDrawing(kind: TableKind, selection: Selection | null, rows: SheetRow[], circuits: Raw[]): string[] {
  if (!selection) return [];
  const ids = selection.ids?.length ? selection.ids : [selection.id];
  if (kind === "positions" || kind === "conduits") {
    if (selection.kind === "conduit") return ids.filter((id) => rows.some((row) => row.id === id));
    return rows.filter((row) => ids.some((circuitId) => circuitConduitIds(circuits, circuitId).includes(row.id))).map((row) => row.id);
  }
  if (selection.kind === "circuit") return ids.filter((id) => rows.some((row) => row.id === id));
  return rows.filter((row) => ids.some((conduitId) => circuitConduitIds(circuits, row.id).includes(conduitId))).map((row) => row.id);
}

export function choicesFor(column: SheetColumn, row: SheetRow, ctx: SheetContext): Choice[] {
  if (column.select === "material") return materialChoices(row.values.size ?? null, ctx.conduitTypes);
  if (column.select === "size") {
    const material = row.values.material === ENTERED_SIZE ? null : row.values.material ?? null;
    return withCurrent(sizeChoices(material, ctx.conduitTypes), row.values.size);
  }
  if (column.select === "conduit") return withCurrent(ctx.conduitIds.map((id) => ({ value: id, label: id })), row.values.conduit);
  if (column.select === "role") {
    return [
      { value: "solve-for", label: "Solve for" },
      { value: "fixed-current", label: "Fixed current" },
      { value: "fixed-temperature", label: "Fixed temp." },
    ];
  }
  if (column.select === "bonding") {
    const circuit = circuitOf(ctx.circuits, row.id);
    const shielded = circuit != null && isRaw(circuit.cable) && (isRaw(circuit.cable.shield) || isRaw(circuit.cable.metallicLayer));
    if (!shielded) return [{ value: "none", label: "None" }];
    return [
      { value: "single-point", label: "Single-point" },
      { value: "both-ends", label: "Both ends" },
      { value: "cross-bonded", label: "Cross-bonded" },
      { value: "none", label: "None" },
    ];
  }
  if (!column.select) return [];
  const selection = cableSelectionOfRow(row);
  const choices = column.select === "libraryId"
    ? cableRowsFor(selection).map((item) => ({ value: item.id, label: item.id }))
    : cableLevelChoices(selection, CABLE_LEVEL[column.select]!).filter((choice) => column.select !== "family" || familySet(choice.value) === (ctx.sizeSet ?? "us"));
  return withCurrent(choices, row.values[column.id]);
}

/** The picker levels a cable row shows, up to the first one that is not chosen. */
function cableSelectionOfRow(row: SheetRow): ReturnType<typeof cableSelectionOf> {
  const selection: ReturnType<typeof cableSelectionOf> = {};
  for (const [columnId, level] of Object.entries(CABLE_LEVEL)) {
    if (!row.values[columnId]) break;
    selection[level] = row.values[columnId];
  }
  return selection;
}

/**
 * The cable cells after one dropdown choice. The library id is blank until one
 * row is left, so nothing is written before the choice is complete.
 */
export function cableDraft(row: SheetRow, columnId: string, value: string): Record<string, string> | null {
  if (columnId === "libraryId") return { ...draftOf(cableSelectionOfRow(row)), libraryId: value };
  const next = chooseCableLevel(cableSelectionOfRow(row), CABLE_LEVEL[columnId]!, value);
  if (!next) return null;
  const rows = cableRowsFor(next);
  return { ...draftOf(next), libraryId: rows.length === 1 ? rows[0]!.id : "" };
}

function draftOf(selection: ReturnType<typeof cableSelectionOf>): Record<string, string> {
  return Object.fromEntries(Object.entries(CABLE_LEVEL).map(([columnId, level]) => [columnId, selection[level] ?? ""]));
}

function withCurrent(choices: Choice[], current: string | undefined): Choice[] {
  if (!current || choices.some((choice) => choice.value === current || choice.label === current)) return choices;
  return [{ value: current, label: current }, ...choices];
}

export function commandsForWrites(kind: TableKind, rowId: string, writes: Record<string, string>, ctx: SheetContext): { ok: true; commands: CommandRequest[] } | { ok: false; message: string; columnId: string } {
  if (kind === "positions" || kind === "conduits") return conduitCommands(kind, rowId, writes, ctx);
  if (kind === "circuits") return circuitCommands(rowId, writes, ctx);
  return cableCommands(rowId, writes, ctx);
}

export function planPaste(
  kind: TableKind,
  rows: SheetRow[],
  columns: SheetColumn[],
  selection: SheetSelection,
  text: string,
  ctx: SheetContext,
  dryRun: DryRun,
): { ok: true; commands: CommandRequest[] } | { ok: false; errors: CellError[] } {
  let grid = parseTsv(text);
  if (grid.length === 0) return { ok: false, errors: [{ rowId: "", columnId: "", message: "The clipboard has no cells to paste." }] };
  if (!selection.active) return { ok: false, errors: [{ rowId: "", columnId: "", message: "Select a cell before pasting." }] };
  const rowIds = rows.map((row) => row.id);
  const columnIds = columns.map((column) => column.id);
  // A paste starts at the top left of the selection, wherever the last click was.
  const range = rangeOf(selection, rows, columns);
  const startRow = rowIds.indexOf(range.rowIds[0] ?? selection.active.rowId);
  const startCol = columnIds.indexOf(range.columnIds[0] ?? selection.active.columnId);
  // One copied cell fills the whole selection.
  if (grid.length === 1 && grid[0]!.length === 1) {
    const [value] = grid[0]!;
    grid = range.rowIds.map(() => range.columnIds.map(() => value!));
  }
  if (startRow < 0 || startCol < 0) return { ok: false, errors: [{ rowId: selection.active.rowId, columnId: selection.active.columnId, message: "The active cell is not in this table." }] };
  const errors: CellError[] = [];
  const byRow = new Map<string, Record<string, string>>();
  for (let r = 0; r < grid.length; r++) {
    const line = grid[r]!;
    const row = rows[startRow + r];
    if (!row) {
      errors.push({ rowId: "", columnId: "", message: `The paste has ${grid.length} rows and only ${rows.length - startRow} rows remain from the first selected cell.` });
      break;
    }
    for (let c = 0; c < line.length; c++) {
      const column = columns[startCol + c];
      if (!column) {
        errors.push({ rowId: row.id, columnId: "", message: "The paste is wider than the remaining columns." });
        break;
      }
      if (!column.editable) {
        errors.push({ rowId: row.id, columnId: column.id, message: `${column.header} cannot be edited.` });
        continue;
      }
      if (unchanged(row, column.id, line[c]!)) continue;
      const writes = byRow.get(row.id) ?? {};
      writes[column.id] = line[c]!;
      byRow.set(row.id, writes);
    }
  }
  return finishPlan(kind, byRow, ctx, dryRun, errors);
}

export function planFillDown(
  kind: TableKind,
  rows: SheetRow[],
  columns: SheetColumn[],
  selection: SheetSelection,
  ctx: SheetContext,
  dryRun: DryRun,
  extraRows = 0,
): { ok: true; commands: CommandRequest[] } | { ok: false; errors: CellError[] } {
  const range = rangeOf(selection, rows, columns);
  let rowIds = range.rowIds;
  if (extraRows > 0 && selection.active) {
    const ids = rows.map((row) => row.id);
    const start = ids.indexOf(rowIds[0] ?? selection.active.rowId);
    rowIds = ids.slice(start, start + rowIds.length + extraRows);
  }
  if (rowIds.length < 2) return { ok: false, errors: [{ rowId: selection.active?.rowId ?? "", columnId: selection.active?.columnId ?? "", message: "Select the cells to fill, including the source row." }] };
  const source = rows.find((row) => row.id === rowIds[0]);
  if (!source) return { ok: false, errors: [{ rowId: "", columnId: "", message: "The source row is not in this table." }] };
  const errors: CellError[] = [];
  const byRow = new Map<string, Record<string, string>>();
  for (const rowId of rowIds.slice(1)) {
    const writes: Record<string, string> = {};
    for (const columnId of range.columnIds) {
      const column = columns.find((item) => item.id === columnId);
      if (!column?.editable) {
        errors.push({ rowId, columnId, message: `${column?.header ?? columnId} cannot be edited.` });
        continue;
      }
      const value = source.values[columnId] ?? "";
      if (!unchanged(rows.find((row) => row.id === rowId), columnId, value)) writes[columnId] = value;
    }
    if (Object.keys(writes).length > 0) byRow.set(rowId, writes);
  }
  return finishPlan(kind, byRow, ctx, dryRun, errors);
}

export function commitCell(
  kind: TableKind,
  rowId: string,
  columnId: string,
  text: string,
  ctx: SheetContext,
  dryRun: DryRun,
): { ok: true; commands: CommandRequest[] } | { ok: false; errors: CellError[] } {
  return commitWrites(kind, rowId, { [columnId]: text }, ctx, dryRun);
}

export function commitWrites(
  kind: TableKind,
  rowId: string,
  writes: Record<string, string>,
  ctx: SheetContext,
  dryRun: DryRun,
): { ok: true; commands: CommandRequest[] } | { ok: false; errors: CellError[] } {
  return finishPlan(kind, new Map([[rowId, writes]]), ctx, dryRun, []);
}

/** A cell that already shows this text is not written, so rounding on screen never reaches the file. */
export function unchanged(row: SheetRow | undefined, columnId: string, text: string): boolean {
  return row != null && (row.values[columnId] ?? "").trim() === text.trim();
}

function finishPlan(
  kind: TableKind,
  byRow: Map<string, Record<string, string>>,
  ctx: SheetContext,
  dryRun: DryRun,
  errors: CellError[],
): { ok: true; commands: CommandRequest[] } | { ok: false; errors: CellError[] } {
  const commands: CommandRequest[] = [];
  for (const [rowId, writes] of byRow) {
    const planned = commandsForWrites(kind, rowId, writes, ctx);
    if (!planned.ok) {
      errors.push({ rowId, columnId: planned.columnId, message: planned.message });
      continue;
    }
    for (const command of planned.commands) {
      const reason = dryRun(command);
      if (reason) errors.push({ rowId, columnId: columnForCommand(writes, command), message: reason });
      else commands.push(command);
    }
  }
  if (errors.length > 0) return { ok: false, errors };
  return { ok: true, commands };
}

function conduitCommands(
  kind: TableKind,
  rowId: string,
  writes: Record<string, string>,
  ctx: SheetContext,
): { ok: true; commands: CommandRequest[] } | { ok: false; message: string; columnId: string } {
  const conduit = conduitOf(ctx.conduits, rowId);
  if (!conduit) return { ok: false, message: `Conduit ${rowId} is not in this bank.`, columnId: "id" };
  const fields: Raw = {};
  if (writes.x != null) fields.x = writes.x;
  if (writes.y != null) fields.y = writes.y;
  if (writes.wallRho != null) fields.wallRho = writes.wallRho;
  if (writes.comment != null) fields.comment = writes.comment;
  if (writes.id != null) fields.id = writes.id;
  if (kind === "conduits" && (writes.size != null || writes.material != null)) {
    const parts = conduitTypeParts(shown(conduit.typeId) || null, ctx.conduitTypes);
    const size = writes.size ?? parts?.sizeLabel ?? shown(conduit.outerDiameter);
    const material = writes.material ?? parts?.materialLabel ?? ENTERED_SIZE;
    if (material === ENTERED_SIZE) return { ok: false, message: "Choose a size and a material from the lists.", columnId: writes.material != null ? "material" : "size" };
    const resolved = resolveConduitType(size, material, ctx.conduitTypes);
    if (!resolved.ok) return { ok: false, message: resolved.message, columnId: writes.size != null ? "size" : "material" };
    fields.typeId = resolved.typeId;
  }
  if (Object.keys(fields).length === 0) return { ok: true, commands: [] };
  return { ok: true, commands: [{ command: "conduit.update", bankId: ctx.bankId, id: rowId, conduit: fields }] };
}

function circuitCommands(
  rowId: string,
  writes: Record<string, string>,
  ctx: SheetContext,
): { ok: true; commands: CommandRequest[] } | { ok: false; message: string; columnId: string } {
  const circuit = circuitOf(ctx.circuits, rowId);
  if (!circuit) return { ok: false, message: `Circuit ${rowId} is not in this bank.`, columnId: "id" };
  const commands: CommandRequest[] = [];
  const update: Raw = {};
  const load: Raw = {};
  if (writes.sets != null) update.sets = writes.sets;
  if (writes.bonding != null) update.bonding = bondingValue(writes.bonding);
  if (writes.comment != null) update.comment = writes.comment;
  if (writes.id != null) update.id = writes.id;
  if (writes.role != null) load.role = roleValue(writes.role);
  if (writes.currentA != null) load.currentA = writes.currentA;
  if (writes.requiredA != null) load.requiredA = writes.requiredA;
  if (writes.temperatureC != null) load.temperatureC = writes.temperatureC;
  if (writes.loadFactor != null) load.loadFactor = writes.loadFactor;
  if (writes.lossFactor != null) load.lossFactor = writes.lossFactor;
  // One conduit for a split circuit puts all its cables there.
  if (writes.conduit != null && writes.conduit !== (isSplit(circuit) ? placesText(circuit) : shown(circuit.conduitId))) {
    if (!ctx.conduitIds.includes(writes.conduit)) return { ok: false, message: `Conduit ${writes.conduit} is not in this bank.`, columnId: "conduit" };
    commands.push({ command: "circuit.move", bankId: ctx.bankId, id: rowId, conduitId: writes.conduit });
  }
  if (Object.keys(load).length > 0) commands.push({ command: "load.set", bankId: ctx.bankId, id: rowId, circuit: load });
  if (writes.limitC != null) commands.push({ command: "circuit.update", bankId: ctx.bankId, id: rowId, ...(writes.limitC.trim() ? { cableValues: { tempNormalC: writes.limitC } } : { resetCable: ["tempNormalC"] }) });
  if (Object.keys(update).length > 0) commands.push({ command: "circuit.update", bankId: ctx.bankId, id: rowId, circuit: update });
  return { ok: true, commands };
}

function cableCommands(
  rowId: string,
  writes: Record<string, string>,
  ctx: SheetContext,
): { ok: true; commands: CommandRequest[] } | { ok: false; message: string; columnId: string } {
  const circuit = circuitOf(ctx.circuits, rowId);
  if (!circuit) return { ok: false, message: `Circuit ${rowId} is not in this bank.`, columnId: "id" };
  const cable = isRaw(circuit.cable) ? circuit.cable : {};
  const shield = isRaw(cable.shield) ? cable.shield : isRaw(cable.metallicLayer) ? cable.metallicLayer : null;
  const current = shown(cable.libraryId);
  let libraryId = writes.libraryId ?? current;
  const touched = Object.keys(CABLE_LEVEL).filter((key) => writes[key] != null);
  if (touched.length > 0 && writes.libraryId == null) {
    let selection = cableSelectionOf(findRow(builtinCables, current));
    for (const key of touched) {
      const next = chooseCableLevel(selection, CABLE_LEVEL[key]!, writes[key]!);
      if (!next) return { ok: false, message: `The library has no such cable with '${writes[key]}'.`, columnId: key };
      selection = next;
    }
    const found = cableRowsFor(selection);
    if (found.length !== 1) return { ok: false, message: found.length === 0 ? "Choose the remaining cable levels." : `${found.length} library rows fit. Give the library id.`, columnId: touched[0]! };
    libraryId = found[0]!.id;
  }
  const given = Object.fromEntries(["insulationRho", "jacketRho", "shieldRdc20"].filter((key) => writes[key] != null).map((key) => [key, writes[key]]));
  // The same cable keeps its own values. Loading the row again would reset them.
  if (libraryId === current && writes.libraryId !== "") {
    return { ok: true, commands: Object.keys(given).length === 0 ? [] : [{ command: "circuit.update", bankId: ctx.bankId, id: rowId, cableValues: given }] };
  }
  if (!findRow(builtinCables, libraryId) && !ctx.ownCables?.some((item) => item.row.id === libraryId)) return { ok: false, message: libraryId ? `There is no cable '${libraryId}'.` : "Choose a cable down to one library row.", columnId: "libraryId" };
  const rowOf = (id: string) => findRow(builtinCables, id) ?? ctx.ownCables?.find((item) => item.row.id === id)?.row;
  const from = rowOf(current);
  const to = rowOf(libraryId);
  const held = { insulationRho: shown(cable.insulationRho), jacketRho: shown(cable.jacketRho), shieldRdc20: shown(shield?.rdc20) };
  // Values that belong to the old cable must not pass to the new one unseen.
  const cableRow = { id: libraryId, ...(from && to ? carryValues(from, to, held, ctx.units) : held), ...given };
  if (from && to && !to.vendorRow && isShieldedRow(to) && !cableRow.shieldRdc20) return { ok: false, message: `${libraryId} needs a shield resistance of its own. Use Change cable on the circuit, or paste the cable and the resistance together.`, columnId: "libraryId" };
  return { ok: true, commands: [{ command: "circuit.update", bankId: ctx.bankId, id: rowId, cableRow }] };
}

function columnForCommand(writes: Record<string, string>, command: CommandRequest): string {
  if (command.cableValues?.tempNormalC !== undefined || command.resetCable) return "limitC";
  if (command.command === "circuit.move") return "conduit";
  if (command.command === "load.set") return Object.keys(writes).find((key) => ["role", "currentA", "requiredA", "temperatureC", "loadFactor", "lossFactor"].includes(key)) ?? "role";
  return Object.keys(writes)[0] ?? "";
}

function circuitConduitIds(circuits: Raw[], circuitId: string): string[] {
  const circuit = circuitOf(circuits, circuitId);
  if (!circuit) return [];
  if (Array.isArray(circuit.placements)) {
    return [...new Set(circuit.placements.flatMap((place) => (isRaw(place) && typeof place.conduitId === "string" ? [place.conduitId] : [])))];
  }
  return typeof circuit.conduitId === "string" ? [circuit.conduitId] : [];
}

export function roleValue(text: string): string {
  const trimmed = text.trim().toLowerCase();
  if (trimmed === "find the ampacity" || trimmed === "solve-for") return "solve-for";
  if (trimmed === "fixed current" || trimmed === "fixed-current") return "fixed-current";
  if (trimmed === "fixed temperature" || trimmed === "fixed-temperature") return "fixed-temperature";
  return text.trim();
}

export function bondingValue(text: string): string {
  const trimmed = text.trim().toLowerCase().replace(/\s+/g, "-");
  if (trimmed === "none-(no-shield)" || trimmed === "none") return "none";
  if (trimmed === "single-point" || trimmed === "both-ends" || trimmed === "cross-bonded") return trimmed;
  return text.trim();
}
