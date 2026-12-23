// SPDX-License-Identifier: GPL-3.0-only
/** Writes the tables of a bank as CSV text or as an XLSX workbook. Nothing here reads a file. */

import { utils, write, type CellObject, type WorkSheet } from "xlsx";
import { clean, type ExportCell, type ExportTable } from "./bank-tables.ts";

/** Text that a spreadsheet would run as a formula gets an apostrophe in front. */
function csvText(text: string): string {
  const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return /[",\r\n]|^\s|\s$/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

function csvCell(cell: ExportCell): string {
  if (cell == null) return "";
  return typeof cell === "string" ? csvText(clean(cell)) : numberText(cell);
}

/** A number as the page shows it. */
const numberText = (cell: { value: number; digits: number; percent?: boolean }) => (cell.percent ? `${(cell.value * 100).toFixed(cell.digits)}%` : cell.value.toFixed(cell.digits));

/** One file: every table under its caption, with a blank line between them. */
export function tablesCsv(tables: readonly ExportTable[]): string {
  const lines = (table: ExportTable) => [[table.caption], table.head, ...table.rows].map((row) => row.map(csvCell).join(","));
  return `${tables.map((table) => lines(table).join("\r\n")).join("\r\n\r\n")}\r\n`;
}

function xlsxCell(cell: ExportCell): CellObject | null {
  if (cell == null) return null;
  // Text is stored as text, so an id or a comment is never a formula, a date or a number.
  if (typeof cell === "string") return { t: "s", v: clean(cell) };
  return { t: "n", v: cell.value, z: cell.digits > 0 ? `0.${"0".repeat(cell.digits)}${cell.percent ? "%" : ""}` : cell.percent ? "0%" : "0" };
}

const width = (cell: ExportCell) => (cell == null ? 0 : typeof cell === "string" ? cell.length : numberText(cell).length);

/** One sheet per table: the caption in row 1, the headers in row 2. Returned as base64. */
export function tablesXlsx(tables: readonly ExportTable[], title: string, at: string): string {
  const book = utils.book_new();
  for (const { name, caption, head, rows } of tables) {
    const sheet: WorkSheet = {};
    [[caption], head, ...rows].forEach((row, r) => row.forEach((item, c) => {
      const cell = xlsxCell(item);
      if (cell) sheet[utils.encode_cell({ r, c })] = cell;
    }));
    sheet["!ref"] = utils.encode_range({ s: { r: 0, c: 0 }, e: { r: rows.length + 1, c: head.length - 1 } });
    sheet["!cols"] = head.map((text, c) => ({ wch: Math.min(60, Math.max(8, text.length, ...rows.map((row) => width(row[c] ?? null))) + 2) }));
    if (rows.length > 0) sheet["!autofilter"] = { ref: utils.encode_range({ s: { r: 1, c: 0 }, e: { r: rows.length + 1, c: head.length - 1 } }) };
    utils.book_append_sheet(book, sheet, name);
  }
  book.Props = { Title: clean(title), CreatedDate: new Date(at) };
  return write(book, { type: "base64", bookType: "xlsx", compression: true }) as string;
}
