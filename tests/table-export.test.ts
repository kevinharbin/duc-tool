// SPDX-License-Identifier: GPL-3.0-only
/** CSV and XLSX of the tables, issue 38. The banks are made up: EXAMPLE DATA. */
import { describe, expect, it } from "vitest";
import { read, utils } from "xlsx";
import "../src/commands/register-cables.ts";
import "../src/commands/register-tables.ts";
import { createSession, executeCommand, type CommandRequest, type Session } from "../src/commands/dispatch.ts";
import { positionColumns } from "../src/results/summary.ts";
import { bankLayout, rawBanks, rawList } from "../src/schema/layout.ts";
import { circuitRows } from "../src/ui/model.ts";
import { ductChecks } from "../src/library/duct-checks.ts";
import { columnsFor, rowsFor, TABLE_KINDS } from "../src/ui/tables/rows.ts";

function must(session: Session, request: CommandRequest) {
  const done = executeCommand(session, request);
  expect(done.ok || (done.changes?.length ?? 0) > 0, `${request.command}: ${done.errors.map((e) => e.message).join("; ")}`).toBe(true);
  return done;
}
function start(solveMode = "B", units: "us" | "si" = "us"): Session {
  const session = createSession({ now: () => "2026-12-23T10:00:00.000Z" });
  must(session, { command: "project.create", units });
  must(session, { command: "project.update", project: { name: "Plant, \"A\"", number: "P-7" } });
  must(session, { command: "bank.create", name: "North", envelope: { width: "24 in", height: "14 in", topDepth: "36 in" } });
  must(session, { command: "soil.set", soil: { earthRho: "90 Ccm/W", concreteRho: "80 Ccm/W", ambientEarthC: 20 } });
  for (const [i, x] of ["7 in", "17 in"].entries()) {
    must(session, { command: "conduit.add", conduit: { typeId: "sch40-pvc-4", x, y: "7 in", wallRho: "480 Ccm/W" } });
    must(session, { command: "circuit.add", conduitId: `D${i + 1}`, cableRow: { id: "SW-10000-500", insulationRho: "350 Ccm/W" } });
    must(session, { command: "load.set", id: `C${i + 1}`, circuit: { currentA: 200 + 100 * i } });
    set(session, `circuits[${i}].cable.tempEmergC`, 130);
  }
  must(session, { command: "bank.update", bank: { solveMode } });
  return session;
}
const set = (session: Session, path: string, value: unknown) => must(session, { command: "document.set", path: `banks[0].${path}`, value });
const run = (session: Session) => must(session, { command: "calc.run", bankId: "North" });
const save = (session: Session, format: "csv" | "xlsx") => must(session, { command: "report.export", bankId: "North", format });

/** What a spreadsheet shows in every cell of every sheet. */
function sheets(session: Session): Record<string, string[][]> {
  const book = read(save(session, "xlsx").tables!.base64!, { type: "base64" });
  return Object.fromEntries(book.SheetNames.map((name) => [name, utils.sheet_to_json<string[]>(book.Sheets[name]!, { header: 1, raw: false, defval: "" })]));
}
/** The rows under the caption and the header, by header. */
const table = (rows: string[][]) => rows.slice(2).map((row) => Object.fromEntries(rows[1]!.map((head, i) => [head, row[i] ?? ""])));

describe("the workbook", () => {
  it.each(["us", "si"] as const)("reads back as the entry tables on the page, in %s units", (units) => {
    const session = start("B", units);
    run(session);
    const book = sheets(session);
    const root = session.document!.raw;
    const bank = rawBanks(root)[0]!.bank;
    for (const { id, label } of TABLE_KINDS) {
      const rows = rowsFor(id, { conduits: rawList(bank.conduits), circuits: rawList(bank.circuits), layout: bankLayout(root, "North"), units, unvalidatedPaths: [0, 1].map((i) => `banks[0].circuits[${i}].cable.insulationRho`), checks: ductChecks(bankLayout(root, "North")!) });
      const names: Record<string, string> = { "solve-for": "Solve for", none: "None" };
      const read = table(book[label]!);
      expect(read.length).toBe(rows.length);
      rows.forEach((row, i) => {
        for (const column of columnsFor(id, units)) expect(read[i]![column.header], `${label} ${row.id} ${column.header}`).toBe(["role", "bonding"].includes(column.id) ? names[row.values[column.id]!] : row.values[column.id]!.replace(/ (Ccm\/W|K·m\/W)$/, ""));
      });
    }
    expect(book.Positions![1]).toContain(units === "us" ? "x (in)" : "x (mm)");
    expect(book["Per position"]![1]).toContain(units === "us" ? "Rdc (µΩ/ft)" : "Rdc (µΩ/m)");
  });

  it.each(["A", "B", "C", "D"])("reads back as the results on the page in mode %s", (mode) => {
    const session = start(mode);
    const done = run(session);
    const book = sheets(session);
    const parsed = session.parsed!.banks[0]!;
    const got = table(book.Results!);
    const say = (value: number | null) => value!.toFixed(1);
    circuitRows(parsed, done.result!).forEach((row, i) => {
      const cells = Object.values(got[i]!);
      expect(cells.slice(0, 5)).toEqual(["Basic", row.circuitId, row.conduitIds.join(", "), say(row.ampacityA), say(row.temperatureC)]);
      expect(cells[5]).toBe(say(mode === "C" ? row.emergencyLimitC : row.emergencyAmpacityA));
    });
    const summary = must(session, { command: "results.get", bankId: "North" }).results!;
    const normal = summary.variants[0]!.normal!;
    const positions = table(book["Per position"]!).filter((row) => row.Rating === "Normal");
    normal.positions.forEach((item, i) => {
      for (const column of positionColumns("us", normal.positions)) {
        const value = column.value(item.conductor);
        expect(positions[i]![`${column.label}${column.unit ? ` (${column.unit})` : ""}`]).toBe(value == null ? "" : value.toFixed(column.digits));
      }
    });
    expect(book.Results![0]![0]).toContain(`Neher-McGrath · mode ${mode} (`);
    expect(table(book["Per conduit"]!).filter((row) => row.Rating === "Emergency")).toHaveLength(2);
  });

  it("gives a value typed in another unit as a number in the unit of the header", () => {
    const session = start();
    set(session, "conduits[0].wallRho", "4.8 K·m/W");
    set(session, "conduits[0].x", "0.5 ft");
    set(session, "circuits[0].cable.shield", { rdc20: "0.05 ohm/kft" });
    set(session, "circuits[0].loadFactor", "62.5%");
    expect(read(save(session, "xlsx").tables!.base64!, { type: "base64" }).Sheets.Circuits!.H3).toMatchObject({ t: "n", v: 0.625 });
    expect(table(sheets(session).Circuits!)[0]!["Load factor"]).toBe("62.5%");
    const book = sheets(session);
    expect(table(book.Conduits!)[0]!["Wall ρ (C·cm/W)"]).toBe("480");
    expect(table(book.Conduits!).every((row) => /^(N\/A|\d+\.\d\d(, can jam)?)$/.test(row["Jam ratio [N12]"]!))).toBe(true);
    expect(table(book.Positions!)[0]!["x (in)"]).toBe("6");
    expect(table(book.Cables!)[0]!["Shield µΩ/ft"]).toBe("50");
  });

  it("holds numbers as numbers, and text as text", () => {
    const session = start();
    set(session, "conduits[0].id", "1-2");
    set(session, "circuits[0].conduitId", "1-2");
    set(session, "conduits[0].comment", "=1+1");
    set(session, "conduits[1].comment", "007");
    run(session);
    const book = read(save(session, "xlsx").tables!.base64!, { type: "base64" });
    expect(book.Sheets.Results!.D3).toMatchObject({ t: "n" });
    expect(book.Sheets.Positions!.A3).toMatchObject({ t: "s", v: "1-2" });
    const comments = Object.values(book.Sheets.Conduits!).filter((cell) => cell.v === "=1+1" || cell.v === "007");
    expect(comments).toHaveLength(2);
    for (const cell of comments) expect(cell).toMatchObject({ t: "s" });
    for (const sheet of Object.values(book.Sheets)) for (const cell of Object.values(sheet)) expect((cell as { f?: string }).f).toBeUndefined();
  });

  it("carries EXAMPLE DATA beside the value, over the results and on the first sheet", () => {
    const session = start();
    run(session);
    const book = sheets(session);
    expect(book.About!.find((row) => row[0]!.startsWith("Earth ρ"))).toEqual(["Earth ρ (°C·cm/W)", "90", "EXAMPLE DATA"]);
    expect(book.About!.some((row) => row[0] === "EXAMPLE DATA")).toBe(true);
    expect(table(book.Conduits!).map((row) => row.Thermal)).toEqual(["EXAMPLE DATA", "EXAMPLE DATA"]);
    expect(table(book.Cables!).map((row) => row.Thermal)).toEqual(["EXAMPLE DATA", "EXAMPLE DATA"]);
    for (const name of ["Results", "Per conduit", "Per position"]) expect(book[name]![0]![0], name).toMatch(/EXAMPLE DATA\. Alpha build/);
    expect(book.About![2]![1]).toMatch(/^Alpha build\. /);
  });

  it("adds the Reinforced variant with its change from Basic", () => {
    const session = start();
    must(session, { command: "bank.update", bank: { reinforced: {} } });
    const done = run(session);
    expect(done.reinforcedResult?.normal?.final).toBe(true);
    const rows = table(sheets(session).Results!);
    expect(rows.map((row) => row.Variant)).toEqual(["Basic", "Basic", "Reinforced", "Reinforced"]);
    expect(rows[0]!["Change vs Basic (A)"]).toBe("");
    const change = done.reinforcedResult!.normal!.circuits[0]!.currentA! - done.result!.normal!.circuits[0]!.currentA!;
    expect(rows[2]!["Change vs Basic (A)"]).toBe(change.toFixed(1));
  });
});

describe("without current results", () => {
  it("gives the entry tables and says why there are no results", () => {
    const session = start();
    const never = save(session, "xlsx");
    expect(never.warnings[0]!.message).toBe("The file has no results. The bank has not been run.");
    expect(never.tables!.names).toEqual(["About", "Positions", "Conduits", "Circuits", "Cables"]);
    run(session);
    set(session, "earthRho", "120 Ccm/W");
    const stale = save(session, "csv");
    expect(stale.warnings[0]!.message).toContain("changed after the last run");
    expect(stale.tables!.names).not.toContain("Results");
    expect(stale.tables!.text).toContain("changed after the last run");
  });

  it("labels an IEC-style bank and its results", () => {
    const session = start();
    must(session, { command: "bank.update", bank: { method: "iec-style" } });
    run(session);
    const done = save(session, "csv");
    expect(done).toMatchObject({ method: "iec-style", verified: false });
    expect(done.tables!.names).toContain("Results");
    expect(done.tables!.text).toContain("Positions. IEC-style, unverified");
    expect(done.tables!.text).toContain("not checked against the IEC standard");
  });
});

describe("the CSV", () => {
  it("holds the same cells as the workbook, table after table", () => {
    const session = start();
    set(session, "conduits[0].comment", "crosses \"A\", north\nsecond line");
    run(session);
    const book = read(save(session, "csv").tables!.text!, { type: "string", raw: true });
    const csv = utils.sheet_to_json<string[]>(book.Sheets[book.SheetNames[0]!]!, { header: 1, raw: false, defval: "", blankrows: true });
    const trim = (row: string[]) => row.join("\u0001").replace(/\u0001+$/, "");
    const wanted = Object.values(sheets(session)).flatMap((rows, i) => [...(i > 0 ? [""] : []), ...rows.map(trim)]);
    expect(csv.map(trim)).toEqual(wanted);
  });

  it("does not let a spreadsheet run entered text as a formula", () => {
    const session = start();
    set(session, "conduits[0].comment", "=HYPERLINK(1)");
    set(session, "conduits[1].comment", "@SUM(1)");
    const { text } = save(session, "csv").tables!;
    expect(text).toContain(",'=HYPERLINK(1),");
    expect(text).toContain(",'@SUM(1),");
  });
});

it("refuses a project-wide or unknown format, and writes nothing on a dry run", () => {
  const session = start();
  expect(executeCommand(session, { command: "report.export", format: "csv", scope: "project" }).errors[0]!.code).toBe("SCOPE");
  expect(executeCommand(session, { command: "report.export", format: "pdf" }).errors[0]!.code).toBe("FORMAT");
  expect(executeCommand(session, { command: "report.export", format: "csv", dryRun: true }).tables).toBeUndefined();
  expect(save(session, "xlsx").tables!.fileName).toBe("P-7 North tables 2026-12-23.xlsx");
});

it("gives the outside of the whole cable for a three-conductor cable in the report", () => {
  const session = start();
  must(session, { command: "conduit.add", conduit: { typeId: "sch40-pvc-4", x: "12 in", y: "7 in", wallRho: "480 Ccm/W" } });
  must(session, { command: "circuit.add", conduitId: "D3", cableRow: { id: "SW-45252-1-480632", insulationRho: "350 Ccm/W" } });
  run(session);
  const html = must(session, { command: "report.export", bankId: "North" }).report!.html;
  // The overall diameter on the vendor sheet.
  expect(html).toContain(" / 1.117 in");
});
