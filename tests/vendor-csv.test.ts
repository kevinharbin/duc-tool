// SPDX-License-Identifier: GPL-3.0-only
/** Vendor cable CSV and project cable rows. Issue 23. The rows here are made up: EXAMPLE DATA. */
import { describe, expect, it } from "vitest";
import "../src/commands/register-cables.ts";
import { createSession, executeCommand, type CommandRequest, type Session } from "../src/commands/dispatch.ts";
import { builtinCables } from "../src/library/builtin.ts";
import { checkVendorRow, metricName, parseCells, pickerCables, projectCables, readVendorCsv, VENDOR_COLUMNS, vendorRowFrom, writeVendorCsv, type VendorRow } from "../src/library/vendor-csv.ts";
import { bankLayout, rawBanks, rawList, type Raw } from "../src/schema/layout.ts";
import { commandsForWrites } from "../src/ui/tables/sheet.ts";
import { rowsFor } from "../src/ui/tables/rows.ts";

const GOOD: VendorRow = {
  type_id: "EXAMPLE-15KV-500-CU", status: "approved", vendor: "EXAMPLE DATA", product: "Example, \"quoted\"", catalog_number: "EX-1",
  catalog_title: "Example sheet", catalog_page: "3", catalog_rev_date: "2026-01-31", entered_by: "AB", checked_by: "CD", entry_date: "2026-02-01",
  voltage_kV: "15", insulation_level_pct: "133", cores: "1", cond_material: "Cu", cond_size: "500 kcmil", cond_area_kcmil: "500", stranding: "compressed",
  cond_od_in: "0.789", rdc_20C_ohm_kft: "0.0212", ins_material: "EPR", ins_thk_in: "0.22", ins_rho: "500", shield_type: "tape", shield_thk_in: "0.005",
  shield_mean_dia_in: "1.345", shield_rdc_ohm_kft: "0.6", jacket_material: "PVC", jacket_thk_in: "0.08", overall_od_in: "1.51",
  temp_normal_C: "105", temp_emerg_C: "140", temp_emerg_source: "datasheet", notes: "line one\nline two",
};
const LV: VendorRow = {
  ...GOOD, type_id: "EXAMPLE-LV", voltage_kV: "0.6", shield_type: "none", ins_material: "XLPE", ins_thk_in: "0.095", jacket_material: "none", jacket_thk_in: "0", overall_od_in: "0.98", temp_normal_C: "90",
};
for (const key of ["shield_thk_in", "shield_mean_dia_in", "shield_rdc_ohm_kft", "insulation_level_pct", "temp_emerg_C", "temp_emerg_source", "ins_rho"]) delete LV[key];

const csv = (...rows: VendorRow[]) => writeVendorCsv(rows, "us");
const send = (session: Session, request: CommandRequest) => executeCommand(session, request);
const errorsOf = (change: Partial<VendorRow>, from = GOOD) => checkVendorRow({ ...from, ...change } as VendorRow).errors.map((issue) => issue.column);

function start(units: "us" | "si" = "us"): Session {
  const session = createSession();
  send(session, { command: "project.create", units });
  send(session, { command: "bank.create", name: "B", envelope: { width: "30 in", height: "24 in", topDepth: "36 in" } });
  send(session, { command: "soil.set", soil: { earthRho: "90 Ccm/W", concreteRho: "80 Ccm/W", ambientEarthC: 20 } });
  send(session, { command: "conduit.add", conduit: { typeId: "sch40-pvc-6", x: "15 in", y: "12 in", wallRho: "480 Ccm/W" } });
  return session;
}

describe("the CSV text", () => {
  it("reads quotes, line breaks in a cell, CRLF, a byte order mark and tabs", () => {
    expect(parseCells('\uFEFFa,b\r\n"x, ""y""","1\n2"\r\n\r\nz,\r\n').map((row) => [row.line, ...row.cells])).toEqual([[1, "a", "b"], [2, 'x, "y"', "1\n2"], [5, "z", ""]]);
    expect(parseCells("a\tb,c\n1\t2").map((row) => row.cells)).toEqual([["a", "b,c"], ["1", "2"]]);
  });

  it("round-trips every cell, sorted by type_id with stable columns", () => {
    const once = csv(GOOD, LV);
    const read = readVendorCsv(once);
    expect(read.rows).toEqual([GOOD, LV].sort((a, b) => (a.type_id! < b.type_id! ? -1 : 1)));
    expect(csv(...read.rows.reverse())).toBe(once);
    expect(once.split("\r\n")[0]).toBe(VENDOR_COLUMNS.map((column) => column.name).join(","));
  });

  it("round-trips a metric file as written, and converts between units", () => {
    const metric = writeVendorCsv([GOOD], "si");
    expect(metric.split("\r\n")[0]).toContain("overall_od_mm");
    expect(metric).toContain("rdc_20C_ohm_km");
    const read = readVendorCsv(metric);
    expect(read.issues).toEqual([]);
    expect(read.rows[0]).toMatchObject({ overall_od_mm: "38.354" });
    expect(Number(read.rows[0]!.rdc_20C_ohm_km)).toBeCloseTo(0.0212 / 0.3048, 9);
    expect(writeVendorCsv(read.rows, "si")).toBe(metric);
    expect(csv(...read.rows)).toBe(csv(GOOD));
  });

  it("names the line and column of each error, and keeps the row unusable", () => {
    const read = readVendorCsv(csv(GOOD, { ...LV, cond_od_in: "0.7x", stranding: "Class Q" }));
    expect(read.issues.map((issue) => [issue.line, issue.typeId, issue.column])).toEqual(expect.arrayContaining([[4, "EXAMPLE-LV", "cond_od_in"], [4, "EXAMPLE-LV", "stranding"]]));
    expect(read.issues.every((issue) => issue.typeId === "EXAMPLE-LV")).toBe(true);
  });

  it("says what it could not read", () => {
    const messages = (text: string) => readVendorCsv(text).issues.map((issue) => `${issue.line} ${issue.column} ${issue.message}`).join("\n");
    expect(messages("type_id,overal_od_in,vendor\nA,1,V")).toContain("1 overal_od_in This column is not known");
    expect(readVendorCsv("type_id,overall_od_in,overall_od_mm\nA,1,2").rows).toEqual([]);
    expect(readVendorCsv("vendor,product,cores\nA,1,2").rows).toEqual([]);
    expect(messages(`${csv(GOOD)}${csv(GOOD).split("\r\n").slice(1).join("\r\n")}`)).toContain("in the file twice");
    expect(messages("type_id,vendor,cores\n,V,1")).toContain("2 type_id This value is required");
    expect(messages("type_id,vendor,cores\nA,V,1,x")).toContain("4 cells for 3 columns");
    expect(messages("")).toContain("no rows");
  });

  it("reads pasted rows with no header in the template's order", () => {
    const cells = VENDOR_COLUMNS.map((column) => (column.name === "notes" || column.name === "product" ? "x" : GOOD[column.name] ?? ""));
    expect(readVendorCsv(cells.join("\t")).rows[0]).toMatchObject({ type_id: GOOD.type_id, overall_od_in: "1.51" });
  });

  it("gives a template that imports as no rows, and works once a row is added", () => {
    for (const units of ["us", "si"] as const) {
      const text = send(createSession(), { command: "cable.export", template: true, units }).csv!.text;
      const [header, notes] = parseCells(text).map((row) => row.cells);
      expect(notes).toHaveLength(header!.length);
      expect(header).toEqual(VENDOR_COLUMNS.map((column) => (units === "si" ? metricName(column) : column.name)));
      expect(readVendorCsv(text)).toEqual({ rows: [], issues: [] });
      const own = writeVendorCsv([GOOD], units).split("\r\n").slice(1).join("\r\n");
      expect(readVendorCsv(text + own).rows).toHaveLength(1);
    }
  });
});

describe("the row rules", () => {
  it("accepts the good rows", () => {
    for (const row of [GOOD, LV]) expect(checkVendorRow(row)).toMatchObject({ errors: [], usable: true, status: "approved" });
  });

  it("checks each rule", () => {
    for (const column of VENDOR_COLUMNS.filter((item) => item.need === "row")) expect(errorsOf({ [column.name]: "" }), column.name).toContain(column.name);
    expect(errorsOf({ cores: "4" })).toContain("cores");
    expect(errorsOf({ voltage_kV: "0" })).toContain("voltage_kV");
    expect(errorsOf({ ins_thk_in: "-1" })).toContain("ins_thk_in");
    expect(errorsOf({ entry_date: "2026-02-30" })).toEqual(["entry_date"]);
    expect(errorsOf({ entry_date: "2/1/2026" })).toEqual(["entry_date"]);
    expect(errorsOf({ cond_area_kcmil: "350" })).toEqual(["cond_area_kcmil"]);
    expect(errorsOf({ cond_size: "big" })).toEqual(["cond_size"]);
    expect(errorsOf({ stranding: "segmental" })).toEqual(["ks", "kp"]);
    expect(errorsOf({ stranding: "segmental", ks: "0.44", kp: "0.37" })).toEqual([]);
    expect(errorsOf({ shield_rdc_ohm_kft: "" })).toEqual(["shield_rdc_ohm_kft"]);
    expect(errorsOf({ temp_normal_C: "120", temp_emerg_C: "140" })).toEqual(["temp_normal_C"]);
    expect(errorsOf({ temp_emerg_C: "100" })).toEqual(["temp_emerg_C"]);
  });

  it("holds Rdc to 3% and the layers to 3%", () => {
    // 500 kcmil copper at 20 °C is 0.02074 Ω/kft before the stranding allowance and 0.02116 after it.
    expect(errorsOf({ rdc_20C_ohm_kft: "0.0217" })).toEqual([]);
    expect(errorsOf({ rdc_20C_ohm_kft: "0.0219" })).toEqual(["rdc_20C_ohm_kft"]);
    expect(errorsOf({ rdc_20C_ohm_kft: "0.0200" })).toEqual(["rdc_20C_ohm_kft"]);
    expect(errorsOf({ overall_od_in: String(1.51 * 1.025) })).toEqual([]);
    expect(errorsOf({ overall_od_in: String(1.51 * 1.04) })).toEqual(["overall_od_in"]);
    // The sum for a 3/C cable has no column for fillers, so it is a note.
    const three = checkVendorRow({ ...LV, cores: "3", overall_od_in: "2.5" });
    expect(three.errors).toEqual([]);
    expect(three.notes.map((issue) => issue.column)).toEqual(["overall_od_in"]);
  });

  it("agrees with the built-in rows on Rdc, apart from their rounding", () => {
    const off = builtinCables.filter((row) => (row.cores === 1 || row.cores === 3) && row.rdc_25C_ohm_kft && row.rdc_25C_ohm_kft > 0.05)
      .filter((row) => checkVendorRow(vendorRowFrom(row, "x")).errors.some((issue) => issue.column === "rdc_20C_ohm_kft")).map((row) => row.id);
    // SPEC 45442 is flexible, with 41 to 168 fine strands, and runs about 9% higher. The CSV has no such stranding.
    expect(off.filter((id) => !id.startsWith("SW-45442-"))).toEqual([]);
  });

  it("keeps a row draft without its source or a second person's check", () => {
    for (const change of [{ catalog_page: "" }, { checked_by: "" }, { checked_by: "ab" }, { entered_by: "" }, { cores: "2" }] as Partial<VendorRow>[]) {
      expect(checkVendorRow({ ...GOOD, ...change } as VendorRow).status, JSON.stringify(change)).toBe("draft");
    }
  });
});

describe("project rows", () => {
  const picked = (session: Session, drafts = false) => send(session, { command: "cable.pick", drafts, selection: { family: "Project cables" } }).picker!;

  it("imports, offers approved rows only, and shows drafts on request", () => {
    const session = start();
    const { checked_by: _none, ...unchecked } = LV;
    const done = send(session, { command: "cable.add", csv: csv(GOOD, unchecked) });
    expect(done.changes).toHaveLength(1);
    expect(done.cableIssues!.map((issue) => issue.column)).toEqual(["checked_by"]);
    expect(projectCables(session.document!.raw).map((row) => row.status)).toEqual(["approved", "draft"]);
    expect(picked(session).matchCount).toBe(1);
    expect(picked(session, true).matchCount).toBe(2);
    send(session, { command: "undo" });
    expect(projectCables(session.document!.raw)).toEqual([]);
  });

  it("puts a project cable in a circuit with its own dimensions and shield resistance, in either file unit", () => {
    const cables = (["us", "si"] as const).map((units) => {
      const session = start();
      send(session, { command: "cable.add", csv: writeVendorCsv([GOOD], units) });
      const resolved = send(session, { command: "cable.pick", selection: { family: "Project cables", voltageLevel: "15 kV | 133%", material: "Cu", configuration: "1/C", size: "500 kcmil" } }).picker!.resolved!;
      expect(resolved).toMatchObject({ id: GOOD.type_id, odIn: expect.closeTo(1.51, 9), label: "vendor" });
      expect(resolved.sourceTag).toContain("p.3");
      const added = send(session, { command: "circuit.add", conduitId: "D1", cableRow: { id: GOOD.type_id! } });
      expect(added.changes, JSON.stringify(added.errors)).toBeTruthy();
      const bank = send(session, { command: "bank.get" });
      expect(bank.errors).toEqual([]);
      return (session.document!.raw as { banks: { circuits: { cable: Raw }[] }[] }).banks[0]!.circuits[0]!.cable;
    });
    expect(cables[0]).toMatchObject({ conductorDiameter: "0.789 in", insulationOuterDiameter: "1.34 in", jacketOuterDiameter: "1.51 in", insulationRho: "500 Ccm/W", tempEmergC: 140, tempEmergSource: "datasheet", shield: { form: "tape", rdc20: "600 uOhm/ft" } });
    expect(cables[1]).toEqual(cables[0]);
  });

  it("refuses to use a row with errors, a retired row, and one with no thermal resistivity", () => {
    const session = start();
    send(session, { command: "cable.add", csv: csv({ ...GOOD, cond_od_in: "0" }, LV) });
    const add = (id: string, more = {}) => send(session, { command: "circuit.add", conduitId: "D1", cableRow: { id, ...more } });
    expect(add(GOOD.type_id!).errors[0]!.message).toContain("cond_od_in");
    expect(add("EXAMPLE-LV").errors[0]!.message).toContain("thermal resistivity");
    send(session, { command: "cable.update", id: "EXAMPLE-LV", row: { status: "retired" } });
    expect(add("EXAMPLE-LV", { insulationRho: 400 }).errors[0]!.message).toContain("retired");
  });

  it("refuses a type_id that is taken unless it is replaced", () => {
    const session = start();
    send(session, { command: "cable.add", csv: csv(GOOD) });
    expect(send(session, { command: "cable.add", csv: csv(GOOD) }).errors[0]!.code).toBe("TYPE_ID");
    expect(send(session, { command: "cable.add", replace: true, csv: csv({ ...GOOD, notes: "new" }) }).changes).toHaveLength(1);
    expect(projectCables(session.document!.raw)).toHaveLength(1);
    expect(send(session, { command: "cable.add", csv: csv({ ...GOOD, type_id: builtinCables[0]!.id }) }).errors[0]!.message).toContain("built-in");
  });

  it("copies a built-in row as a draft, and never fills in what it lacks", () => {
    const session = start();
    const from = builtinCables.find((row) => row.family === "M1" && row.shield_type === "copper tape" && row.ins_shield_od_in)!;
    const done = send(session, { command: "cable.add", copyOf: from.id });
    const row = projectCables(session.document!.raw)[0]!;
    expect(row).toMatchObject({ type_id: `${from.id}-copy`, status: "draft", vendor: from.vendor, overall_od_in: String(from.overall_od_in) });
    expect(row).not.toHaveProperty("ins_rho");
    expect(row).not.toHaveProperty("entered_by");
    expect(done.cableIssues!.map((issue) => issue.column)).toEqual(expect.arrayContaining(["stranding", "shield_rdc_ohm_kft", "entered_by"]));
    expect(send(session, { command: "cable.update", id: from.id, row: { notes: "x" } }).errors[0]!.message).toContain("read-only");
  });

  it("takes away the second check when a value changes, and refuses an early approval", () => {
    const session = start();
    send(session, { command: "cable.add", csv: csv(GOOD) });
    const update = (row: Raw) => send(session, { command: "cable.update", id: GOOD.type_id, row });
    update({ notes: "still approved" });
    expect(projectCables(session.document!.raw)[0]).toMatchObject({ status: "approved", checked_by: "CD" });
    update({ jacket_thk_in: "0.085" });
    expect(projectCables(session.document!.raw)[0]).toMatchObject({ status: "draft" });
    expect(projectCables(session.document!.raw)[0]).not.toHaveProperty("checked_by");
    expect(update({ status: "approved" }).errors[0]!.code).toBe("NOT_APPROVED");
    expect(update({ status: "approved", checked_by: "EF" }).changes).toHaveLength(1);
    expect(update({ made_up: "1" }).errors[0]!.code).toBe("COLUMN");
    update({ overall_od_mm: "38.4" });
    expect(projectCables(session.document!.raw)[0]).not.toHaveProperty("overall_od_in");
  });

  it("shows in the cable table, can be put in by its id, and can be reset to its row", () => {
    const session = start();
    send(session, { command: "cable.add", csv: csv(GOOD, LV) });
    send(session, { command: "circuit.add", conduitId: "D1", cableRow: { id: GOOD.type_id! } });
    const table = () => {
      const bank = rawBanks(session.document!.raw)[0]!.bank;
      const ownCables = pickerCables(session.document!.raw, true);
      const input = { conduits: rawList(bank.conduits), circuits: rawList(bank.circuits), layout: null, units: "us" as const, unvalidatedPaths: [], ownCables };
      return { row: rowsFor("cables", input)[0]!.values, ctx: { bankId: "B", ...input, conduitIds: ["D1"] } };
    };
    expect(table().row).toMatchObject({ libraryId: GOOD.type_id, family: "Project cables", cableSize: "500 kcmil", example: "" });
    send(session, { command: "circuit.update", id: "C1", cableValues: { conductorDiameter: "0.8 in" } });
    expect(send(session, { command: "circuit.update", id: "C1", resetCable: ["conductorDiameter"] }).errors).toEqual([]);
    expect((rawList(rawBanks(session.document!.raw)[0]!.bank.circuits)[0]!.cable as Raw).conductorDiameter).toBe("0.789 in");
    // Another insulation, and no resistivity on its row: the old one is not carried over.
    const bare = commandsForWrites("cables", "C1", { libraryId: LV.type_id! }, table().ctx);
    expect(bare.ok && send(session, { command: "batch", commands: bare.commands }).errors[0]!.message).toMatch(/insulation thermal resistivity/);
    const planned = commandsForWrites("cables", "C1", { libraryId: LV.type_id!, insulationRho: "350" }, table().ctx);
    if (!planned.ok) throw new Error(planned.message);
    expect(send(session, { command: "batch", commands: planned.commands }).errors).toEqual([]);
    expect(table().row.libraryId).toBe(LV.type_id);
    expect(commandsForWrites("cables", "C1", { libraryId: "NOT-THERE" }, table().ctx).ok).toBe(false);
  });

  it("saves the rows in the project file and exports the same rows after reopening", () => {
    const session = start();
    send(session, { command: "cable.add", csv: csv(GOOD, LV) });
    const saved = JSON.parse(JSON.stringify(send(session, { command: "project.save" }).saved)) as unknown;
    const again = createSession();
    expect(send(again, { command: "project.open", project: saved }).warnings.filter((issue) => issue.code === "UNKNOWN_FIELD")).toEqual([]);
    expect(send(again, { command: "cable.export" }).csv!.text).toBe(csv(GOOD, LV));
  });
});

describe("a ground built into a project cable", () => {
  const THREE: VendorRow = {
    ...LV, type_id: "EXAMPLE-3C", cores: "3", cond_size: "1 AWG", cond_area_kcmil: "83.69", cond_od_in: "0.322", rdc_20C_ohm_kft: "0.127",
    ins_thk_in: "0.055", ins_rho: "350", jacket_material: "PVC", jacket_thk_in: "0.08", overall_od_in: "1.117", ground_count: "1", ground_size: "6", ground_insulated: "no",
  };
  const placed = (row: VendorRow) => {
    const session = start();
    send(session, { command: "cable.add", csv: csv(row) });
    const done = send(session, { command: "circuit.add", bankId: rawBanks(session.document!.raw)[0]!.id, conduitId: "D1", cableRow: { id: row.type_id! }, circuit: { loadFactor: 1 } });
    expect(done.errors).toEqual([]);
    return session;
  };
  const cableIn = (session: Session) => bankLayout(session.document!.raw, rawBanks(session.document!.raw)[0]!.id)!.conduits[0]!.cables[0]!;

  it("is checked, and round-trips in the CSV file", () => {
    expect(checkVendorRow(THREE).errors).toEqual([]);
    expect(readVendorCsv(csv(THREE)).rows).toEqual([THREE]);
    expect(errorsOf({ ground_size: "" }, THREE)).toEqual(["ground_size"]);
    expect(errorsOf({ ground_size: "big" }, THREE)).toEqual(["ground_size"]);
    expect(errorsOf({ ground_count: "1.5" }, THREE)).toEqual(["ground_count"]);
    expect(errorsOf({ ground_od_in: "2" }, THREE)).toEqual(["ground_od_in"]);
    const single = checkVendorRow({ ...GOOD, ground_size: "6 AWG" });
    expect(single.errors).toEqual([]);
    expect(single.notes.map((issue) => issue.column)).toEqual(["ground_size"]);
  });

  it("is drawn and reported, and changes no result", () => {
    const session = placed(THREE);
    const section = cableIn(session).section!;
    expect(section.grounds).toHaveLength(1);
    expect(section.note).toBe("Three insulated copper conductors; 1 × 6 AWG bare ground built in");
    const id = rawBanks(session.document!.raw)[0]!.id;
    const solved = (of: Session) => send(of, { command: "calc.run", bankId: id }).result!.normal!.circuits[0]!.currentA;
    const bare = placed({ ...THREE, ground_count: "", ground_size: "", ground_insulated: "" });
    expect(cableIn(bare).section!.grounds).toEqual([]);
    expect(solved(session)).toBe(solved(bare));
    expect(JSON.stringify(send(session, { command: "report.export", bankId: id }))).toContain("#6 EGC (in cable)");
  });

  it("takes an entered count, insulation, and diameter", () => {
    const { section } = cableIn(placed({ ...THREE, ground_count: "3", ground_size: "10 AWG", ground_insulated: "yes", ground_od_in: "0.15" }));
    expect(section!.grounds).toHaveLength(3);
    expect(section!.grounds[0]!.insulated).toBe(true);
    expect(section!.grounds[0]!.diameterM / 0.0254).toBeCloseTo(0.15, 6);
    const large = cableIn(placed({ ...THREE, ground_od_in: "0.6" })).section!;
    expect(large.grounds).toEqual([]);
    expect(large.note).toContain("does not fit");
  });

  it("comes along when a built-in row is copied", () => {
    const session = start();
    send(session, { command: "cable.add", copyOf: "SW-45252-1-480632" });
    expect(rawList((session.document!.raw as Raw & { library: Raw }).library.cables)[0]).toMatchObject({ ground_count: "1", ground_size: "6 AWG" });
  });
});
