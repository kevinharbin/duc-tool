// SPDX-License-Identifier: GPL-3.0-only
/**
 * CSV form of a project's own conduit types. A row that lacks a dimension is
 * reported and left out; nothing here fills one in.
 */

import { readLength } from "../schema/parse.ts";
import { IN_PER_M } from "../engine/units.ts";
import type { Raw } from "../schema/raw.ts";
import type { ConduitType } from "./conduits.ts";
import { parseCells, quoteCell, semicolonProblem, type CellIssue } from "./vendor-csv.ts";

/** Column, field of the project row, note for the template. A length column may end in _mm instead. */
const COLUMNS = [
  ["type_id", "id", "Unique name of the row. Required"],
  ["material", "materialLabel", "Such as PVC Type EB"],
  ["trade_size", "tradeSize", "Such as 1-1/4. Set the column to Text in Excel or it turns 3/4 into a date"],
  ["od_in", "odIn", "in. Outside diameter. Required"],
  ["wall_in", "wallIn", "in. Wall thickness. Required"],
  ["metallic", "metallic", "yes or no. Blank means yes"],
  ["magnetic", "magnetic", "yes or no. Blank means yes if metallic"],
  ["source", "source", "The document the values come from. Blank is marked EXAMPLE DATA"],
] as const;

const metric = (name: string) => name.replace(/_in$/, "_mm");
const COLUMN_NAMES = COLUMNS.map(([name]) => name as string);
const FLAG: Record<string, boolean> = { yes: true, true: true, y: true, no: false, false: false, n: false };

export interface ConduitCsvRead {
  /** Only rows that can be used. */
  rows: Raw[];
  issues: CellIssue[];
}

/** Reads a file with a header row. Pasted rows with no header are read in the template's column order. */
export function readConduitCsv(input: string): ConduitCsvRead {
  const table = parseCells(input);
  const issues: CellIssue[] = [];
  const say = (line: number, column: string, message: string, typeId = "") => issues.push({ line, typeId, column, message });
  if (table.length === 0) return { rows: [], issues: [{ line: 1, typeId: "", column: "", message: "There are no rows." }] };

  const semicolons = semicolonProblem(table);
  if (semicolons) return { rows: [], issues: [semicolons] };

  const known = (name: string) => COLUMN_NAMES.find((item) => item === name || metric(item) === name);
  const names = table[0]!.cells.map((item) => item.trim());
  const first = names.map((item) => (known(item.toLowerCase()) ? item.toLowerCase() : item));
  const hasHeader = first.includes("type_id") || first.filter(known).length > 2;
  const header = hasHeader ? first : COLUMN_NAMES;
  if (hasHeader) {
    const line = table[0]!.line;
    const seen = new Set<string>();
    for (const name of header) {
      if (!name) continue;
      const column = known(name);
      if (!column) say(line, name, "This column is not known. It was not read.");
      else if (seen.has(column)) {
        say(line, name, "This column is in the file twice. Nothing was read.");
        return { rows: [], issues };
      } else seen.add(column);
    }
    const lost = ["type_id", "od_in", "wall_in"].filter((name) => !seen.has(name));
    if (lost.length > 0) {
      // First, because it is the reason nothing was read.
      return { rows: [], issues: [...lost.map((column) => ({ line, typeId: "", column, message: "This column is missing. Nothing was read." })), ...issues] };
    }
  }

  const rows: Raw[] = [];
  const ids = new Set<string>();
  for (const { cells, line } of hasHeader ? table.slice(1) : table) {
    if (cells[0]!.startsWith("#")) continue;
    const at = (name: string) => {
      const index = header.findIndex((item) => known(item) === name);
      return { name: header[index] ?? name, value: (cells[index] ?? "").trim() };
    };
    const id = at("type_id").value;
    const before = issues.length;
    const refuse = (column: string, message: string) => say(line, column, `${message} The row was not read.`, id);

    if (cells.length > header.length) refuse("", `This row has ${cells.length} cells for ${header.length} columns.`);
    else if (!id) refuse("type_id", "This value is required.");
    else if (ids.has(id.toLowerCase())) refuse("type_id", `'${id}' is in the file twice.`);
    ids.add(id.toLowerCase());
    if (issues.length > before) continue;

    const size = at("trade_size").value;
    if (/^\d{1,2}-[a-z]{3}(-\d+)?$|^[a-z]{3}-\d+$|^\d{1,2}\/\d{1,2}\/\d{2,4}$/i.test(size)) refuse("trade_size", `'${size}' is a date. Excel changes sizes such as 3/4 unless the column is set to Text.`);
    const length = (column: string): number => {
      const { name, value } = at(column);
      if (!value) refuse(name, "This value is required.");
      else {
        const metres = /^[-+]?[\d.]+(e[-+]?\d+)?$/i.test(value) ? readLength(`${value} ${name.endsWith("_mm") ? "mm" : "in"}`, "us") : null;
        if (metres != null && metres > 0) return Number((metres * IN_PER_M).toFixed(4));
        refuse(name, `'${value}' is not a number above zero.`);
      }
      return NaN;
    };
    const flag = (column: string): boolean | undefined => {
      const { value } = at(column);
      if (value && FLAG[value.toLowerCase()] === undefined) refuse(column, `'${value}' is not yes or no.`);
      return FLAG[value.toLowerCase()];
    };
    const odIn = length("od_in");
    const wallIn = length("wall_in");
    if (wallIn * 2 >= odIn) refuse(at("wall_in").name, "The wall is too thick for the outside diameter.");
    const metallic = flag("metallic");
    const magnetic = flag("magnetic");
    if (metallic === false && magnetic) refuse("magnetic", "A conduit that is not metallic cannot be magnetic.");
    if (issues.length > before) continue;

    if (metallic === undefined) say(line, "metallic", "This is blank, so the conduit is treated as metallic [N29].", id);
    if (!at("source").value) say(line, "source", "There is no source, so the row is marked EXAMPLE DATA.", id);
    rows.push({
      id,
      materialLabel: at("material").value,
      tradeSize: size,
      odIn,
      wallIn,
      metallic: metallic ?? true,
      magnetic: magnetic ?? metallic ?? true,
      source: at("source").value,
    });
  }
  if (rows.length === 0 && issues.length === 0) say(1, "", "There are no rows.");
  return { rows, issues };
}

const headerOf = (units: "us" | "si") => COLUMN_NAMES.map((name) => (units === "si" ? metric(name) : name));

export function writeConduitCsv(types: readonly ConduitType[], units: "us" | "si"): string {
  const lines = types.map((type) => COLUMNS.map(([, key]) => {
    const value = type[key];
    if (typeof value === "boolean") return value ? "yes" : "no";
    if (typeof value === "number") return String(units === "si" ? Number((value * 25.4).toFixed(4)) : value);
    return value;
  }));
  return `${[headerOf(units), ...lines].map((cells) => cells.map(quoteCell).join(",")).join("\r\n")}\r\n`;
}

/** Header and one line of notes. The line starts with #, so it is skipped if it is left in the file. */
export function conduitTemplate(units: "us" | "si"): string {
  const notes = COLUMNS.map(([, , note], i) => `"${i === 0 ? "# " : ""}${units === "si" ? note.replace(/^in\b/, "mm") : note}"`);
  return `${headerOf(units).join(",")}\r\n${notes.join(",")}\r\n`;
}
