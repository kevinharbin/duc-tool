// SPDX-License-Identifier: GPL-3.0-only
/**
 * Checks on the built-in cable library JSON. Values stay as committed.
 * The PDF check scripts under data/cables/tools/ are not part of this run.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const DATA_DIR = "data/cables";

type CableFile = {
  family: string;
  title: string;
  rows: CableRow[];
};

type CableRow = Record<string, unknown> & { id: string };

const schemaText = readFileSync(join(DATA_DIR, "SCHEMA.md"), "utf8");

function rowFieldsSection(schema: string): string {
  const start = schema.indexOf("## Row fields");
  const end = schema.indexOf("\n## ", start + 1);
  return schema.slice(start, end === -1 ? undefined : end);
}

function backtickTokens(text: string): string[] {
  return [...text.matchAll(/`([^`]+)`/g)].map((match) => match[1]);
}

function documentedColumns(schema: string): Set<string> {
  const names = new Set<string>();
  for (const token of backtickTokens(rowFieldsSection(schema))) {
    if (/^[a-z][a-z0-9_]*$/i.test(token)) names.add(token);
  }
  return names;
}

function documentedFlags(schema: string): Set<string> {
  const flags = new Set<string>();
  for (const token of backtickTokens(rowFieldsSection(schema))) {
    if (token.startsWith("suspected_vendor_typo:")) flags.add(token);
  }
  return flags;
}

function documentedRdcKinds(schema: string): Set<string> {
  const kinds = new Set<string>();
  for (const token of backtickTokens(rowFieldsSection(schema))) {
    const kind = token.match(/^kind:\s*([a-z][a-z0-9_]*)$/);
    if (kind) kinds.add(kind[1]);
  }
  return kinds;
}

function zeroAllowedColumns(schema: string): Set<string> {
  const allowed = new Set<string>();
  for (const line of schema.split("\n")) {
    if (!line.includes("`jacket_thk_mil`") || !line.includes("`0`")) continue;
    for (const token of backtickTokens(line)) {
      if (token === "jacket_thk_mil") allowed.add(token);
    }
  }
  return allowed;
}

const columns = documentedColumns(schemaText);
const flags = documentedFlags(schemaText);
const rdcKinds = documentedRdcKinds(schemaText);
const zeroAllowed = zeroAllowedColumns(schemaText);

function loadFiles(): { name: string; data: CableFile }[] {
  return readdirSync(DATA_DIR)
    .filter((name) => name.endsWith(".json"))
    .sort()
    .map((name) => ({
      name,
      data: JSON.parse(readFileSync(join(DATA_DIR, name), "utf8")) as CableFile,
    }));
}

const files = loadFiles();

function nonEmpty(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

/** Date carried in a download URL when the sheet prints no revision, e.g. Nov2022. */
const URL_DATE = /(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\d{4}/i;

function citationGaps(row: CableRow): string[] {
  const gaps: string[] = [];
  if (!nonEmpty(row.source_file)) gaps.push("sheet id");
  if (typeof row.page !== "number" || !Number.isInteger(row.page) || row.page < 1) gaps.push("page");
  const revision = nonEmpty(row.revision_date) || nonEmpty(row.revision_id);
  const url = nonEmpty(row.source_url) ? row.source_url : "";
  if (!url || !/^https?:\/\//.test(url)) gaps.push("url");
  if (!revision && !URL_DATE.test(url)) gaps.push("revision or date");
  return gaps;
}

function numericGaps(value: unknown, path: string, gaps: string[]): void {
  if (typeof value === "number") {
    const key = path.split(".").pop() ?? path;
    if (!Number.isFinite(value) || value < 0 || (value === 0 && !zeroAllowed.has(key))) {
      gaps.push(`${path}=${value}`);
    }
    return;
  }
  if (Array.isArray(value)) {
    value.forEach((item, index) => numericGaps(item, `${path}[${index}]`, gaps));
    return;
  }
  if (value && typeof value === "object") {
    for (const [key, item] of Object.entries(value)) {
      numericGaps(item, path ? `${path}.${key}` : key, gaps);
    }
  }
}

describe("built-in cable library", () => {
  it("parses every JSON file and gives every row a unique id", () => {
    expect(files.map((file) => file.name)).toEqual([
      "L1.json",
      "L2.json",
      "L3.json",
      "L4.json",
      "L5.json",
      "L6.json",
      "L7.json",
      "L8.json",
      "M1.json",
      "M2.json",
      "M5.json",
      "M6.json",
      "M7.json",
      "M8.json",
    ]);
    const seen = new Map<string, string>();
    const dupes: string[] = [];
    for (const file of files) {
      expect(Array.isArray(file.data.rows), file.name).toBe(true);
      const inFile = new Set<string>();
      for (const row of file.data.rows) {
        expect(typeof row.id, file.name).toBe("string");
        expect(row.id.length, file.name).toBeGreaterThan(0);
        if (inFile.has(row.id) || seen.has(row.id)) dupes.push(`${file.name} ${row.id}`);
        inFile.add(row.id);
        seen.set(row.id, file.name);
      }
    }
    expect(dupes).toEqual([]);
    expect(seen.size).toBe(965);
  });

  it("gives every row a sheet id, page, revision or date, and URL", () => {
    const flagged: string[] = [];
    for (const file of files) {
      for (const row of file.data.rows) {
        const gaps = citationGaps(row);
        if (gaps.length > 0) flagged.push(`${file.name} ${row.id}: ${gaps.join(", ")}`);
      }
    }
    expect(flagged).toEqual([]);
  });

  it("uses only columns documented in SCHEMA.md", () => {
    expect(columns.has("shield_tape_width_in")).toBe(true);
    expect(columns.has("temp_emerg_source")).toBe(true);
    const flagged: string[] = [];
    for (const file of files) {
      for (const row of file.data.rows) {
        for (const key of Object.keys(row)) {
          if (!columns.has(key)) flagged.push(`${file.name} ${row.id}: ${key}`);
        }
      }
    }
    expect(flagged).toEqual([]);
  });

  it("keeps numeric fields positive where a value is present", () => {
    expect(zeroAllowed.has("jacket_thk_mil")).toBe(true);
    const flagged: string[] = [];
    for (const file of files) {
      for (const row of file.data.rows) {
        const gaps: string[] = [];
        numericGaps(row, row.id, gaps);
        for (const gap of gaps) flagged.push(`${file.name} ${gap}`);
      }
    }
    expect(flagged).toEqual([]);
  });

  it("restricts rdc_source to a documented kind", () => {
    expect(rdcKinds).toEqual(new Set(["cross_sheet_vendor", "engineer_value"]));
    const flagged: string[] = [];
    for (const file of files) {
      for (const row of file.data.rows) {
        if (row.rdc_source == null) continue;
        const source = row.rdc_source as Record<string, unknown>;
        const kind = source.kind;
        if (typeof kind !== "string" || !rdcKinds.has(kind)) {
          flagged.push(`${file.name} ${row.id}: ${String(kind)}`);
          continue;
        }
        if (kind === "engineer_value" && source.vendor_data !== false) {
          flagged.push(`${file.name} ${row.id}: engineer value is not marked vendor_data false`);
        }
        if (kind === "cross_sheet_vendor" && source.cross_sheet !== true) {
          flagged.push(`${file.name} ${row.id}: cross-sheet vendor value is not marked cross_sheet`);
        }
      }
    }
    expect(flagged).toEqual([]);
  });

  it("calculates a missing LV diameter over insulation and marks it as not vendor data", () => {
    const lv = files.filter((file) => file.data.family.startsWith("L")).flatMap((file) => file.data.rows);
    const num = (row: CableRow, key: string) => (typeof row[key] === "number" ? (row[key] as number) : null);
    const sum = (row: CableRow) => num(row, "cond_od_in")! + (2 * num(row, "ins_thk_mil")!) / 1000;
    const kindOf = (row: CableRow) => (row.ins_od_source as Record<string, unknown> | undefined)?.kind;
    const calculable = lv.filter((row) => num(row, "cond_od_in") && num(row, "ins_thk_mil"));
    expect(calculable.filter((row) => num(row, "ins_od_in") == null).map((row) => row.id)).toEqual([]);
    const calculated = lv.filter((row) => kindOf(row) === "calculated");
    expect(calculated.length).toBe(255);
    for (const row of calculated) {
      expect(num(row, "ins_od_in"), row.id).toBeCloseTo(sum(row), 4);
      expect((row.ins_od_source as Record<string, unknown>).vendor_data, row.id).toBe(false);
    }
    // The same sum reproduces every LV value that a sheet prints.
    const printed = calculable.filter((row) => row.ins_od_source == null);
    expect(printed.length).toBeGreaterThan(0);
    for (const row of printed) expect(num(row, "ins_od_in"), row.id).toBeCloseTo(sum(row), 3);
    const mv = files.filter((file) => file.data.family.startsWith("M")).flatMap((file) => file.data.rows);
    expect(mv.filter((row) => kindOf(row) === "calculated")).toEqual([]);
  });

  it("restricts flags to documented values", () => {
    expect(flags.has("suspected_vendor_typo:cond_od_in")).toBe(true);
    const flagged: string[] = [];
    for (const file of files) {
      for (const row of file.data.rows) {
        if (row.flags == null) continue;
        if (!Array.isArray(row.flags)) {
          flagged.push(`${file.name} ${row.id}: flags is not a list`);
          continue;
        }
        for (const flag of row.flags) {
          if (typeof flag !== "string" || !flags.has(flag)) flagged.push(`${file.name} ${row.id}: ${String(flag)}`);
        }
      }
    }
    expect(flagged).toEqual([]);
  });

  it("recomputes ENC-ALTHHN-3 Rdc at 25 C to 4 significant figures", () => {
    const row = files.flatMap((file) => file.data.rows).find((item) => item.id === "ENC-ALTHHN-3");
    expect(row, "ENC-ALTHHN-3").toBeDefined();
    const r75OhmPerKft = 0.403;
    const aluminumT0C = 228.1;
    const recomputed = r75OhmPerKft / ((aluminumT0C + 75) / (aluminumT0C + 25));
    const atFourSigFigs = Number(recomputed.toPrecision(4));
    expect(atFourSigFigs).toBe(0.3365);
    expect(row?.rdc_25C_ohm_kft).toBe(atFourSigFigs);
    const source = row?.rdc_source as Record<string, unknown> | undefined;
    expect(source?.kind).toBe("engineer_value");
    expect(source?.vendor_data).toBe(false);
    expect(source?.value_75C_ohm_kft).toBe(0.403);
  });

  it("holds the eight SPEC 7350 armored rows, with the disputed copper weights blank", () => {
    const rows = files.flatMap((file) => file.data.rows).filter((row) => row.spec_number === "SPEC 7350");
    expect(rows.map((row) => row.cond_size)).toEqual(["1/0 AWG", "2/0 AWG", "4/0 AWG", "250 kcmil", "350 kcmil", "500 kcmil", "750 kcmil", "1000 kcmil"]);
    expect(rows.map((row) => row.metal_weight_lb_kft)).toEqual([1372, null, null, null, null, null, 7758, 10132]);
    for (const row of rows.filter((item) => item.metal_weight_lb_kft === null)) {
      expect((row.nulls as Record<string, string>).metal_weight_lb_kft).toContain("#48 item 7");
    }
  });

  it("takes the large AIRGUARD VFD sizes from SPEC 10000, with a note of what they replace", () => {
    const rows = files.flatMap((file) => file.data.rows).filter((row) => row.spec_number === "SPEC 10000" && row.vendor === "Prysmian");
    expect(rows.map((row) => [row.cond_size, row.overall_od_in, row.ground_size])).toEqual([
      ["250 kcmil", 1.83, "8 AWG"],
      ["350 kcmil", 2.05, "6 AWG"],
      ["500 kcmil", 2.32, "6 AWG"],
    ]);
    for (const row of rows) expect((row.notes as string[]).join(" ")).toContain("Replaces PRY-10400-");
  });

  it("records shield tape width as null on every row", () => {
    const flagged: string[] = [];
    for (const file of files) {
      for (const row of file.data.rows) {
        if (row.shield_tape_width_in !== null) {
          flagged.push(`${file.name} ${row.id}: ${String(row.shield_tape_width_in)}`);
        }
      }
    }
    expect(flagged).toEqual([]);
  });
});
