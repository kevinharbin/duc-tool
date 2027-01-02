// SPDX-License-Identifier: GPL-3.0-only
/**
 * Vendor cable rows of one project and their CSV form. Core spec v1.0.1
 * section 3. A row is kept as the text that was entered, so an export gives
 * back what an import read. Nothing here fills in a missing value.
 */

import { kcmilOf, MM2 } from "./parallel-size.ts";
import { defaultAlpha, rdc20OhmPerFt, scaleResistance } from "../engine/electrical.ts";
import { isRaw, rawList } from "../schema/layout.ts";
import type { CableRow } from "./types.ts";

/** Text by column name. A length column ends in _in or _mm, a resistance in _ohm_kft or _ohm_km. */
export type VendorRow = Record<string, string>;

type Kind = "text" | "enum" | "number" | "date" | "length" | "resistance";

export interface VendorColumn {
  /** Name with its US unit. */
  name: string;
  kind: Kind;
  /** "row": the row cannot be used without it. "citation": the row stays draft without it. */
  need?: "row" | "citation";
  options?: readonly string[];
  /** Zero is allowed. */
  zero?: boolean;
  note: string;
}

const col = (name: string, kind: Kind, note: string, more: Partial<VendorColumn> = {}): VendorColumn => ({ name, kind, note, ...more });
const ROW = { need: "row" } as const;
const CITE = { need: "citation" } as const;
export const INSULATIONS = ["PVC", "XLPE", "TR-XLPE", "EPR"] as const;
const SHIELDS = ["none", "tape", "wire", "concentric neutral", "LC"] as const;

export const VENDOR_COLUMNS: readonly VendorColumn[] = [
  col("type_id", "text", "Unique name of the row", ROW),
  col("status", "enum", "draft, approved or retired", { ...ROW, options: ["draft", "approved", "retired"] }),
  col("vendor", "text", "As printed in the catalog", CITE),
  col("product", "text", "As printed in the catalog", CITE),
  col("catalog_number", "text", "As printed in the catalog", CITE),
  col("catalog_title", "text", "Source document", CITE),
  col("catalog_page", "text", "Page of the source document", CITE),
  col("catalog_rev_date", "date", "YYYY-MM-DD", CITE),
  col("source_url", "text", "Link to the data sheet"),
  col("entered_by", "text", "Initials", CITE),
  col("checked_by", "text", "Initials of a second person. Needed before a row is approved"),
  col("entry_date", "date", "YYYY-MM-DD", CITE),
  col("voltage_kV", "number", "kV", ROW),
  col("insulation_level_pct", "enum", "100, 133 or 173", { options: ["100", "133", "173"] }),
  col("cores", "enum", "1, 3, or 4", { ...ROW, options: ["1", "3", "4"] }),
  col("cond_material", "enum", "Cu or Al", { ...ROW, options: ["Cu", "Al"] }),
  col("cond_size", "text", "Such as 4/0 AWG, 500 kcmil, or 240 mm²", ROW),
  col("cond_area_kcmil", "number", "kcmil. Must match cond_size", ROW),
  col("stranding", "enum", "solid, Class B, compact, compressed or segmental", { ...ROW, options: ["solid", "Class B", "compact", "compressed", "segmental"] }),
  col("ks", "number", "Blank means 1. Needed for segmental, from a cited source"),
  col("kp", "number", "Blank means 1. Needed for segmental, from a cited source"),
  col("cond_od_in", "length", "in", ROW),
  col("rdc_20C_ohm_kft", "resistance", "ohm per 1000 ft at 20 C", ROW),
  col("ins_material", "enum", "PVC, XLPE, TR-XLPE or EPR", { ...ROW, options: INSULATIONS }),
  col("ins_thk_in", "length", "in", ROW),
  col("ins_rho", "number", "C.cm/W"),
  col("ins_sic", "number", "For dielectric loss of shielded cable. Blank: a typical value for the material"),
  col("ins_df", "number", "For dielectric loss of shielded cable. Blank: a typical value for the material", { zero: true }),
  col("shield_type", "enum", "none, tape, wire, concentric neutral or LC", { ...ROW, options: SHIELDS }),
  col("shield_thk_in", "length", "in. Wire diameter for a wire shield. Needed if shielded"),
  col("shield_mean_dia_in", "length", "in. Needed if shielded"),
  col("shield_rdc_ohm_kft", "resistance", "ohm per 1000 ft at 20 C. Needed if shielded"),
  col("armor_type", "enum", "none, interlocked or wire", { options: ["none", "interlocked", "wire"] }),
  col("armor_thk_in", "length", "in", { zero: true }),
  col("jacket_material", "text", "none if unjacketed", ROW),
  col("jacket_thk_in", "length", "in. 0 if unjacketed", { ...ROW, zero: true }),
  col("jacket_rho", "number", "C.cm/W"),
  col("overall_od_in", "length", "in. Within 3 percent of the sum of the layers", ROW),
  col("temp_normal_C", "number", "C", ROW),
  col("temp_emerg_C", "number", "C"),
  col("temp_sc_C", "number", "C"),
  col("temp_emerg_source", "enum", "default standard, datasheet or user", { options: ["default standard", "datasheet", "user"] }),
  col("notes", "text", "Free text"),
  // New columns go last, because rows pasted without a header are read in this order.
  col("ground_count", "number", "Grounds built into a 3/C or 4/C cable. Blank means 1 when a size is given"),
  col("ground_size", "text", "Size of each built-in ground, such as 6 AWG or 16 mm²"),
  col("ground_insulated", "enum", "yes or no", { options: ["yes", "no"] }),
  col("ground_od_in", "length", "in. Outside of one built-in ground. Blank: a listed wire of that size"),
];

/** Columns for the grounds inside a 3/C or 4/C cable. They are for the drawing and the report, not the calculation. */
export const GROUND_COLUMNS = ["ground_count", "ground_size", "ground_insulated", "ground_od_in"];

const MM = 25.4;
/** One ohm per 1000 ft in ohm per km. */
const OHM_KM = 1 / 0.3048;
const TOLERANCE = 0.03;

/** The same column with its metric unit. Columns that are neither a length nor a resistance have one name. */
export function metricName(column: VendorColumn): string {
  if (column.kind === "length") return column.name.replace(/_in$/, "_mm");
  return column.kind === "resistance" ? column.name.replace(/_ohm_kft$/, "_ohm_km") : column.name;
}

const BY_NAME = new Map(VENDOR_COLUMNS.flatMap((column) => [[column.name, column], [metricName(column), column]] as const));
/** The column names in small letters, because a heading may be typed with capitals. */
const ANY_CASE = new Map([...BY_NAME.keys()].map((name) => [name.toLowerCase(), name]));

/** Text of one column in whichever unit the row has it. */
export function cellText(row: VendorRow, column: VendorColumn): string {
  return row[column.name] ?? row[metricName(column)] ?? "";
}

const COLUMN = Object.fromEntries(VENDOR_COLUMNS.map((column) => [column.name, column])) as Record<string, VendorColumn>;
const text = (row: VendorRow, name: string) => cellText(row, COLUMN[name]!);

/** Value of a number column in its US unit, or null. */
export function cellNumber(row: VendorRow, name: string): number | null {
  const column = COLUMN[name]!;
  const written = cellText(row, column).trim();
  if (!/^[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?$/i.test(written)) return null;
  const value = Number(written);
  if (row[column.name] !== undefined || metricName(column) === column.name) return value;
  return column.kind === "length" ? value / MM : value / OHM_KM;
}

export interface CellIssue {
  /** Line of the file, or 0 for a row that did not come from one. */
  line: number;
  typeId: string;
  column: string;
  message: string;
}

export interface RowCheck {
  /** Any of these makes the row unusable. */
  errors: CellIssue[];
  /** Reasons the row stays draft, and things to know. */
  notes: CellIssue[];
  usable: boolean;
  /** Status after the rules: a row without its citation or its second check is a draft. */
  status: "draft" | "approved" | "retired";
}

/** "6" and "6 awg" as "6 AWG", "250 MCM" as "250 kcmil", as the built-in rows write them. */
function sizeName(size: string): string {
  const metric = MM2.exec(size.trim());
  if (metric) return `${metric[1]} mm²`;
  const [, number, unit] = /^([\d./]+)\s*([a-z]*)$/i.exec(size.trim()) ?? [];
  return number ? `${number} ${/^(kcmil|mcm)$/i.test(unit ?? "") ? "kcmil" : "AWG"}` : size.trim();
}

/** The grounds built into a 3/C or 4/C project cable, or null when the row names none. */
export function builtInGrounds(row: VendorRow): { count: number; size: string; insulated: boolean | null; odIn: number | null } | null {
  const size = text(row, "ground_size");
  if (!["3", "4"].includes(text(row, "cores")) || !size.trim()) return null;
  const covered = text(row, "ground_insulated");
  return { count: cellNumber(row, "ground_count") ?? 1, size: sizeName(size), insulated: covered === "yes" ? true : covered === "no" ? false : null, odIn: cellNumber(row, "ground_od_in") };
}

function realDate(value: string): boolean {
  const at = new Date(`${value}T00:00:00Z`);
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(at.getTime()) && at.toISOString().startsWith(value);
}

export function checkVendorRow(row: VendorRow, line = 0): RowCheck {
  const typeId = text(row, "type_id").trim();
  const errors: CellIssue[] = [];
  const notes: CellIssue[] = [];
  const named = (column: string) => (row[column] === undefined && COLUMN[column] && row[metricName(COLUMN[column]!)] !== undefined ? metricName(COLUMN[column]!) : column);
  const error = (column: string, message: string) => errors.push({ line, typeId, column: named(column), message });
  const note = (column: string, message: string) => notes.push({ line, typeId, column: named(column), message });

  let cited = true;
  for (const column of VENDOR_COLUMNS) {
    const value = cellText(row, column).trim();
    if (!value) {
      if (column.need === "row") error(column.name, "This value is required.");
      if (column.need === "citation") {
        cited = false;
        note(column.name, "Part of the source is missing, so the row stays draft.");
      }
      continue;
    }
    if (column.options && !column.options.includes(value)) error(column.name, `'${value}' is not one of: ${column.options.join(", ")}.`);
    if (column.kind === "date" && !realDate(value)) error(column.name, `'${value}' is not a date written YYYY-MM-DD.`);
    if (["number", "length", "resistance"].includes(column.kind)) {
      const number = cellNumber(row, column.name);
      if (number == null) error(column.name, `'${value}' is not a number.`);
      else if (number < 0 || (number === 0 && !column.zero)) error(column.name, column.zero ? "This cannot be below zero." : "This must be above zero.");
    }
  }
  const at = (name: string) => cellNumber(row, name);

  const size = text(row, "cond_size");
  const nominal = kcmilOf(size);
  const area = at("cond_area_kcmil");
  if (size.trim() && nominal == null) error("cond_size", `'${size}' is not a size such as 4/0 AWG, 500 kcmil, or 240 mm².`);
  else if (nominal && area && Math.abs(area / nominal - 1) > 0.01) error("cond_area_kcmil", `${area} kcmil does not match ${size}, which is ${Number(nominal.toPrecision(4))} kcmil [N15].`);

  const stranding = text(row, "stranding");
  if (stranding === "segmental") {
    for (const name of ["ks", "kp"]) if (at(name) == null) error(name, "A segmental conductor has no default. Enter the value from a cited source.");
  } else {
    for (const name of ["ks", "kp"]) if (at(name) != null && at(name) !== 1) note(name, "This replaces the value of 1 for a round conductor.");
  }

  const metal = text(row, "cond_material");
  const rdc = at("rdc_20C_ohm_kft");
  if (nominal && rdc && (metal === "Cu" || metal === "Al")) {
    // A stranded conductor is 2% longer than its strands lie; a core in a multiconductor cable lies longer again.
    const lay = (stranding === "solid" ? 1 : 1.02) * (["3", "4"].includes(text(row, "cores")) ? 1.02 : 1);
    const low = rdc20OhmPerFt(metal, nominal, 1) * 1000;
    // A mm² size is a class of resistance, not an area: 50 mm² of copper is listed at 12% more than its area gives.
    const over = MM2.test(size.trim()) ? 0.15 : TOLERANCE;
    if (rdc < low * (1 - TOLERANCE) || rdc > low * lay * (1 + over)) {
      error("rdc_20C_ohm_kft", `${Number(rdc.toPrecision(4))} ohm/kft is more than ${over * 100}% from ${metal} ${size}, which is ${Number((low * lay).toPrecision(4))} at 20 °C [N15].`);
    }
  }

  const shield = text(row, "shield_type");
  const shielded = shield !== "" && shield !== "none";
  if (shielded && text(row, "cores") === "4") error("shield_type", "A 4/C cable with shields is not calculated. Only unshielded 4/C cable is.");
  if (shielded) for (const name of ["shield_thk_in", "shield_mean_dia_in", "shield_rdc_ohm_kft"]) if (!text(row, name).trim()) error(name, "This is required for a shielded cable.");
  const conductor = at("cond_od_in");
  const insulation = at("ins_thk_in");
  const jacket = at("jacket_thk_in");
  const overall = at("overall_od_in");
  if (conductor && insulation) {
    let core = conductor + 2 * insulation;
    const thickness = at("shield_thk_in");
    const mean = at("shield_mean_dia_in");
    if (shielded && thickness && mean) {
      if (mean - thickness < core * (1 - TOLERANCE)) error("shield_mean_dia_in", `The shield is inside the insulation, which is ${core.toFixed(3)} in across.`);
      // The semiconducting layers have no column, so the sum starts from the shield.
      core = mean + thickness;
    }
    if (jacket != null && overall) {
      const count = text(row, "cores");
      const three = count !== "1";
      const sum = core * (count === "4" ? 1 + Math.SQRT2 : three ? 1 + 2 / Math.sqrt(3) : 1) + 2 * jacket + 2 * (at("armor_thk_in") ?? 0);
      const off = Math.abs(sum / overall - 1) > TOLERANCE;
      if (off && three) note("overall_od_in", `The layers add up to ${sum.toFixed(3)} in. Grounds, tapes and fillers are not in the sum, so check this against the sheet.`);
      else if (off) error("overall_od_in", `The layers add up to ${sum.toFixed(3)} in, more than 3% from ${overall.toFixed(3)} in.`);
    }
  }

  const groundGiven = GROUND_COLUMNS.filter((name) => text(row, name).trim());
  if (groundGiven.length > 0 && text(row, "cores") === "1") note(groundGiven[0]!, "Only a 3/C or 4/C cable has grounds built in. This is not used.");
  else if (groundGiven.length > 0) {
    const count = at("ground_count");
    const groundSize = text(row, "ground_size");
    const across = at("ground_od_in");
    if (!groundSize.trim()) error("ground_size", "Enter the size of the built-in ground, or clear its other columns.");
    else if (kcmilOf(groundSize) == null) error("ground_size", `'${groundSize}' is not a size such as 6 AWG, 250 kcmil, or 16 mm².`);
    if (count != null && count > 0 && (!Number.isInteger(count) || count > 6)) error("ground_count", "Enter a whole number from 1 to 6.");
    if (across && overall && across >= overall) error("ground_od_in", "The ground is as large as the whole cable.");
  }

  const material = text(row, "ins_material");
  const normal = at("temp_normal_C");
  const emergency = at("temp_emerg_C");
  const limit = material === "PVC" ? 90 : 105;
  if (normal && normal > limit) error("temp_normal_C", `${normal} °C is above the ${limit} °C rating of ${material || "this"} insulation [N17].`);
  if (normal && emergency && emergency < normal) error("temp_emerg_C", "The emergency temperature is below the normal temperature.");
  if (text(row, "temp_emerg_source") && emergency == null) note("temp_emerg_source", "There is no emergency temperature for this source.");

  let status = (["draft", "approved", "retired"].includes(text(row, "status")) ? text(row, "status") : "draft") as RowCheck["status"];
  if (status === "approved") {
    const entered = text(row, "entered_by").trim().toLowerCase();
    const checked = text(row, "checked_by").trim().toLowerCase();
    if (!checked) note("checked_by", "A second person has to check the row before it is approved, so it stays draft.");
    else if (checked === entered) note("checked_by", "The person who checks a row is not the one who entered it, so it stays draft.");
    if (!cited || !checked || checked === entered || errors.length > 0) status = "draft";
  }
  return { errors, notes, usable: errors.length === 0 && status !== "retired", status };
}

// ---- CSV

/** Cells of a CSV file, or of rows pasted from a spreadsheet, with the line each row starts on. */
export function parseCells(input: string): { cells: string[]; line: number }[] {
  const source = input.replace(/^\uFEFF/, "");
  const head = source.slice(0, source.search(/[\r\n]|$/));
  const comma = head.includes("\t") ? "\t" : ",";
  const out: { cells: string[]; line: number }[] = [];
  let cells: string[] = [];
  let cell = "";
  let quoted = false;
  let line = 1;
  let start = 1;
  const endRow = () => {
    cells.push(cell);
    if (cells.some((item) => item.trim())) out.push({ cells, line: start });
    cells = [];
    cell = "";
  };
  for (let i = 0; i < source.length; i++) {
    const ch = source[i]!;
    if (ch === "\n") line += 1;
    if (quoted) {
      if (ch === '"' && source[i + 1] === '"') {
        cell += '"';
        i += 1;
      } else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"' && cell === "") quoted = true;
    else if (ch === comma) {
      cells.push(cell);
      cell = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && source[i + 1] === "\n") {
        i += 1;
        line += 1;
      }
      endRow();
      start = line;
    } else cell += ch;
  }
  endRow();
  return out;
}

/** Says so when a file is separated by semicolons, as Excel writes it in some countries. Read with commas it is one long cell. */
function semicolonProblem(table: readonly { cells: string[]; line: number }[]): CellIssue | null {
  const semicolons = (table[0]?.cells.join("").match(/;/g) ?? []).length;
  if (semicolons < 2 || semicolons < table[0]!.cells.length) return null;
  return { line: table[0]!.line, typeId: "", column: "", message: "The columns are separated by semicolons. Nothing was read. Save the file with commas, with a point in numbers, or copy the rows in the spreadsheet and paste them here." };
}

type Say = (line: number, column: string, message: string, typeId?: string) => void;

/** The cells of a file, the list its problems go in, and why nothing can be read from it, if so. */
export function openCsv(input: string): { table: ReturnType<typeof parseCells>; issues: CellIssue[]; say: Say; refused: CellIssue | null } {
  const table = parseCells(input);
  const issues: CellIssue[] = [];
  return {
    table,
    issues,
    say: (line, column, message, typeId = "") => issues.push({ line, typeId, column, message }),
    refused: table.length === 0 ? { line: 1, typeId: "", column: "", message: "There are no rows." } : semicolonProblem(table),
  };
}

export interface CsvRead {
  /** Rows with a type_id. A row with errors is kept so it can be corrected, and cannot be used until then. */
  rows: VendorRow[];
  issues: CellIssue[];
}

/** Reads a file with a header row. Pasted rows with no header are read in the template's column order. */
export function readVendorCsv(input: string): CsvRead {
  const { table, issues, say, refused } = openCsv(input);
  if (refused) return { rows: [], issues: [refused] };
  const first = table[0]!.cells.map((item) => ANY_CASE.get(item.trim().toLowerCase()) ?? item.trim());
  const hasHeader = first.includes("type_id") || first.filter((item) => BY_NAME.has(item)).length > 2;
  const header = hasHeader ? first : VENDOR_COLUMNS.map((column) => column.name);
  if (hasHeader) {
    const seen = new Set<string>();
    for (const name of header) {
      const column = BY_NAME.get(name);
      if (!name) continue;
      if (!column) say(table[0]!.line, name, "This column is not known. It was not read.");
      else if (seen.has(column.name)) {
        say(table[0]!.line, name, "This column is in the file twice. Nothing was read.");
        return { rows: [], issues };
      } else seen.add(column.name);
    }
    if (!seen.has("type_id")) {
      say(table[0]!.line, "type_id", "This column is missing. Nothing was read.");
      return { rows: [], issues };
    }
  }
  const rows: VendorRow[] = [];
  const ids = new Set<string>();
  for (const { cells, line } of hasHeader ? table.slice(1) : table) {
    if (cells[0]!.startsWith("#")) continue;
    const row: VendorRow = {};
    header.forEach((name, i) => {
      if (BY_NAME.has(name) && (cells[i] ?? "") !== "") row[name] = cells[i]!;
    });
    const typeId = (row.type_id ?? "").trim();
    if (cells.length > header.length) say(line, "", `This row has ${cells.length} cells for ${header.length} columns. It was not read.`, typeId);
    else if (!typeId) say(line, "type_id", "This value is required. The row was not read.");
    else if (ids.has(typeId.toLowerCase())) say(line, "type_id", `'${typeId}' is in the file twice. This row was not read.`, typeId);
    else {
      ids.add(typeId.toLowerCase());
      rows.push(row);
      const check = checkVendorRow(row, line);
      issues.push(...check.errors, ...check.notes);
    }
  }
  return { rows, issues };
}

export const quoteCell = (value: string) => (/[",\r\n\t]|^\s|\s$|^#/.test(value) ? `"${value.replace(/"/g, '""')}"` : value);

/** Rows by type_id, columns always in the same order. A value already in the asked unit is written as it was entered. */
export function writeVendorCsv(rows: readonly VendorRow[], units: "us" | "si"): string {
  const nameOf = (column: VendorColumn) => (units === "si" ? metricName(column) : column.name);
  const lines = [VENDOR_COLUMNS.map(nameOf)];
  const sorted = [...rows].sort((a, b) => (text(a, "type_id") < text(b, "type_id") ? -1 : 1));
  for (const row of sorted) {
    lines.push(VENDOR_COLUMNS.map((column) => {
      const kept = row[nameOf(column)];
      if (kept !== undefined) return kept;
      const other = cellText(row, column);
      const number = cellNumber(row, column.name);
      if (!other || number == null) return other;
      const factor = units === "us" ? 1 : column.kind === "length" ? MM : OHM_KM;
      // Fewer digits on the way back to US units, so a value that started there returns as it was.
      return String(Number((number * factor).toPrecision(units === "us" ? 9 : 12)));
    }));
  }
  return `${lines.map((cells) => cells.map(quoteCell).join(",")).join("\r\n")}\r\n`;
}

/** Header and one line of notes. The line starts with #, so it is skipped if it is left in the file. */
export function vendorTemplate(units: "us" | "si"): string {
  const notes = VENDOR_COLUMNS.map((column, i) => {
    let note = column.note;
    if (units === "si" && column.kind === "length") note = note.replace(/^in\b/, "mm");
    if (units === "si" && column.kind === "resistance") note = note.replace("ohm per 1000 ft", "ohm per km");
    if (column.need === "row") note += ". Required";
    if (column.need === "citation") note += ". Required before approval";
    return i === 0 ? `# ${note}` : note;
  });
  const header = VENDOR_COLUMNS.map((column) => (units === "si" ? metricName(column) : column.name));
  return `${header.join(",")}\r\n${notes.map((note) => `"${note}"`).join(",")}\r\n`;
}

// ---- rows of a project

export function projectCables(root: unknown): VendorRow[] {
  const library = isRaw(root) && isRaw(root.library) ? root.library : {};
  return rawList(library.cables).map((row) =>
    Object.fromEntries(Object.entries(row).filter(([, value]) => value != null).map(([key, value]) => [key, String(value)])));
}

/** Rows for the picker: approved ones, and drafts when they are asked for. A row with errors is never offered. */
export function pickerCables(root: unknown, drafts: boolean): { row: CableRow; approved: boolean }[] {
  return projectCables(root).flatMap((row) => {
    const check = checkVendorRow(row);
    if (!check.usable || (check.status === "draft" && !drafts)) return [];
    return [{ row: toCableRow(row), approved: check.status === "approved" }];
  });
}

/** The row as the picker and the resistance preview read it. Dimensions for a run come from vendorCable. */
export function toCableRow(row: VendorRow): CableRow {
  const metal = text(row, "cond_material") as "Cu" | "Al";
  const mean = cellNumber(row, "shield_mean_dia_in");
  const thickness = cellNumber(row, "shield_thk_in");
  const shielded = text(row, "shield_type") !== "none";
  const grounds = builtInGrounds(row);
  return {
    id: text(row, "type_id").trim(),
    family: "Project cables",
    source_kind: "project",
    vendor: text(row, "vendor") || null,
    product_line: text(row, "product") || null,
    spec_number: text(row, "catalog_title") || null,
    catalog_number: text(row, "catalog_number") || null,
    page_text: text(row, "catalog_page") || null,
    revision_date: text(row, "catalog_rev_date") || null,
    voltage_rating: `${text(row, "voltage_kV")} kV`,
    insulation_level_pct: text(row, "insulation_level_pct") || null,
    cores: Number(text(row, "cores")),
    shield_type: shielded ? text(row, "cores") === "3" ? "copper tape" : text(row, "shield_type") : "none",
    ins_shield_od_in: shielded && mean && thickness ? mean - thickness : null,
    cond_material: metal,
    cond_size: text(row, "cond_size"),
    cond_strands: null,
    cond_od_in: cellNumber(row, "cond_od_in"),
    overall_od_in: cellNumber(row, "overall_od_in"),
    ins_material: text(row, "ins_material"),
    ...(grounds ? { ground_count: grounds.count, ground_size: grounds.size, ground_insulated: grounds.insulated } : {}),
    jacket_material: text(row, "jacket_material"),
    rdc_25C_ohm_kft: scaleResistance(cellNumber(row, "rdc_20C_ohm_kft")!, defaultAlpha(metal), 20, 25),
    temp_normal_C: cellNumber(row, "temp_normal_C"),
    vendorRow: row,
  };
}

/** A built-in row in the CSV columns, as a draft. What the built-in row does not give stays blank. */
export function vendorRowFrom(row: CableRow, id: string): VendorRow {
  const inches = (value: number) => String(Number(value.toFixed(6)));
  const has = (value: unknown): value is number => typeof value === "number";
  const out: Record<string, string | null | undefined> = {
    type_id: id,
    status: "draft",
    vendor: row.vendor,
    product: row.product_line,
    catalog_number: row.catalog_number,
    catalog_title: row.spec_number,
    catalog_page: row.page == null ? null : String(row.page),
    catalog_rev_date: row.revision_date && realDate(row.revision_date) ? row.revision_date : null,
    source_url: row.source_url,
    voltage_kV: ratedKv(row),
    insulation_level_pct: /^(100|133|173)$/.test(String(row.insulation_level_pct)) ? String(row.insulation_level_pct) : null,
    cores: row.cores == null ? null : String(row.cores),
    cond_material: row.cond_material?.startsWith("Cu") ? "Cu" : row.cond_material,
    cond_size: row.cond_size,
    stranding: row.cond_strands === "solid" ? "solid" : null,
    cond_od_in: has(row.cond_od_in) ? inches(row.cond_od_in) : null,
    ins_material: INSULATIONS.find((name) => row.ins_material?.startsWith(name)),
    jacket_material: row.jacket_material ?? "none",
    jacket_thk_in: has(row.jacket_thk_mil) ? inches(row.jacket_thk_mil / 1000) : row.jacket_material ? null : "0",
    overall_od_in: has(row.overall_od_in) ? inches(row.overall_od_in) : null,
    temp_normal_C: has(row.temp_normal_C) ? String(row.temp_normal_C) : null,
    temp_emerg_C: has(row.temp_emerg_C) ? String(row.temp_emerg_C) : null,
    temp_emerg_source: has(row.temp_emerg_C) ? "datasheet" : null,
    ...((row.cores === 3 || row.cores === 4) && row.ground_size ? {
      ground_count: String(row.ground_count ?? 1),
      ground_size: row.ground_size,
      ground_insulated: row.ground_insulated == null ? null : row.ground_insulated ? "yes" : "no",
    } : {}),
  };
  const area = kcmilOf(row.cond_size ?? "");
  if (area) out.cond_area_kcmil = String(Number(area.toPrecision(5)));
  if (has(row.rdc_25C_ohm_kft) && (out.cond_material === "Cu" || out.cond_material === "Al")) {
    out.rdc_20C_ohm_kft = String(Number(scaleResistance(row.rdc_25C_ohm_kft, defaultAlpha(out.cond_material), 25, 20).toPrecision(6)));
  }
  if (has(row.ins_od_in) && has(row.cond_od_in)) out.ins_thk_in = inches((row.ins_od_in - row.cond_od_in) / 2);
  const shield = row.shield_type ?? "none";
  out.shield_type = shield === "copper tape" ? "tape" : /concentric/i.test(shield) ? "concentric neutral" : "none";
  if (out.shield_type === "tape" && has(row.shield_tape_thk_mil) && has(row.ins_shield_od_in)) {
    out.shield_thk_in = inches(row.shield_tape_thk_mil / 1000);
    out.shield_mean_dia_in = inches(row.ins_shield_od_in + row.shield_tape_thk_mil / 1000);
  }
  return Object.fromEntries(Object.entries(out).filter((entry): entry is [string, string] => entry[1] != null && entry[1] !== ""));
}

/** One voltage, in kV. A sheet that prints two ratings gives the one for the row's insulation level, and otherwise none. */
export function ratedKv(row: CableRow): string | null {
  const printed = row.voltage_rating ?? "";
  const one = /^(\d+)(?:\/\d+)?\s*(k?)V$/i.exec(printed);
  // IEC cable prints U0/U. The second one is the voltage between phases.
  const metric = /^\d+(?:\.\d+)?\/(\d+)\s*kV$/i.exec(printed);
  if (metric) return metric[1]!;
  if (one && !printed.includes("/")) return String(one[2] ? Number(one[1]) : Number(one[1]) / 1000);
  return null;
}
