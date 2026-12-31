// SPDX-License-Identifier: GPL-3.0-only
/** Conduit CSV import and export. The rows are made up: EXAMPLE DATA. */
import { describe, expect, it } from "vitest";
import { createSession, executeCommand, type CommandRequest, type Session } from "../src/commands/dispatch.ts";
import { conduitTemplate, readConduitCsv } from "../src/library/conduit-csv.ts";
import { projectConduitTypes } from "../src/library/project-library.ts";
import { readVendorCsv } from "../src/library/vendor-csv.ts";

const HEAD = "type_id,material,trade_size,od_in,wall_in,metallic,magnetic,source";
const GOOD = "EX-3_4,Example duct,3/4,1.1,0.05,no,no,\"Sheet 1, page 2\"";
const STEEL = "EX-S,Example steel,2,2.4,0.1,yes,yes,Sheet 2";
const csv = (...rows: string[]) => [HEAD, ...rows].join("\r\n");

function start(): Session {
  const session = createSession();
  executeCommand(session, { command: "project.create" });
  return session;
}
const add = (session: Session, text: string, more: Partial<CommandRequest> = {}) => executeCommand(session, { command: "conduitType.add", csv: text, ...more });
const types = (session: Session) => projectConduitTypes(session.document!.raw);

describe("reading", () => {
  it("reads a file, a byte order mark, and pasted rows without a header", () => {
    const want = { id: "EX-3_4", materialLabel: "Example duct", tradeSize: "3/4", odIn: 1.1, wallIn: 0.05, metallic: false, magnetic: false, source: "Sheet 1, page 2" };
    expect(readConduitCsv(`\uFEFF${csv(GOOD)}`)).toEqual({ rows: [want], issues: [] });
    expect(readConduitCsv("EX-3_4\tExample duct\t3/4\t1.1\t0.05\tFALSE\tFALSE\tSheet 1, page 2").rows).toEqual([want]);
  });

  it("reads millimetres", () => {
    const { rows } = readConduitCsv("type_id,od_mm,wall_mm,metallic,source\nM,50.8,2.54,no,S");
    expect(rows[0]).toMatchObject({ odIn: 2, wallIn: 0.1 });
  });

  it.each([
    ["od_in", "X,A,1,,0.05,no,no,S"],
    ["wall_in", "X,A,1,1.1,,no,no,S"],
    ["wall_in", "X,A,1,1.1,0.55,no,no,S"],
    ["od_in", "X,A,1,-1.1,0.05,no,no,S"],
    ["od_in", "X,A,1,1.1 mm,0.05,no,no,S"],
    ["trade_size", "X,A,4-Mar,1.1,0.05,no,no,S"],
    ["trade_size", "X,A,Jan-02,1.1,0.05,no,no,S"],
    ["metallic", "X,A,1,1.1,0.05,maybe,no,S"],
    ["magnetic", "X,A,1,1.1,0.05,no,yes,S"],
    ["type_id", ",A,1,1.1,0.05,no,no,S"],
    ["type_id", "ex-3_4,A,1,1.1,0.05,no,no,S"],
    ["", "X,A,1,1.1,0.05,no,no,S,more"],
  ])("leaves out a row with a bad %s and keeps the others: %s", (column, bad) => {
    const { rows, issues } = readConduitCsv(csv(GOOD, bad));
    expect(rows.map((row) => row.id)).toEqual(["EX-3_4"]);
    expect(issues).toHaveLength(1);
    expect(issues[0]).toMatchObject({ line: 3, column });
    expect(issues[0]!.message).toContain("The row was not read.");
  });

  it("treats a blank metallic cell as metal, and says so", () => {
    const { rows, issues } = readConduitCsv(csv("X,A,1,1.1,0.05,,,"));
    expect(rows[0]).toMatchObject({ metallic: true, magnetic: true });
    expect(issues.map((issue) => issue.column)).toEqual(["metallic", "source"]);
  });

  it("reads nothing when a needed column is missing or doubled", () => {
    const { rows, issues } = readConduitCsv("type_id,colour,od_in\nX,red,1");
    expect(rows).toEqual([]);
    expect(issues.map((issue) => issue.column)).toEqual(["wall_in", "colour"]);
    expect(readConduitCsv("type_id,od_in,od_mm,wall_in\nX,1,25,0.1").rows).toEqual([]);
    expect(readConduitCsv("").issues).toHaveLength(1);
  });
});

describe("commands", () => {
  it("adds every row in one step that Undo takes back, and places one", () => {
    const session = start();
    const done = add(session, csv(GOOD, STEEL, "BAD,A,1,,0.1,no,no,S"));
    expect(done.ok).toBe(true);
    expect(done.conduitIssues).toHaveLength(1);
    expect(types(session).map((type) => [type.id, type.metallic])).toEqual([["EX-3_4", false], ["EX-S", true]]);
    executeCommand(session, { command: "bank.create", name: "B", envelope: { width: 30, height: 24, topDepth: 36 } });
    expect(executeCommand(session, { command: "conduit.add", conduit: { typeId: "EX-S", x: 8, y: 8 } }).changes).toHaveLength(1);
    for (let i = 0; i < 3; i++) executeCommand(session, { command: "undo" });
    expect(types(session)).toEqual([]);
  });

  it("refuses the whole file for a type_id in use, unless it is to be replaced", () => {
    const session = start();
    add(session, csv(GOOD));
    expect(add(session, csv(STEEL, GOOD)).errors[0]!.code).toBe("TYPE_ID");
    expect(types(session)).toHaveLength(1);
    expect(add(session, csv(STEEL, GOOD.replace("0.05", "0.06")), { replace: true }).ok).toBe(true);
    expect(types(session).map((type) => type.wallIn)).toEqual([0.06, 0.1]);
    expect(add(session, csv(GOOD.replace("EX-3_4", "RGS-4")), { replace: true }).errors[0]!.message).toContain("built-in");
    expect(add(session, csv("X,A,1,,,no,no,S")).errors[0]!.code).toBe("CSV");
  });

  it.each(["us", "si"] as const)("exports what it imports, %s", (units) => {
    const session = start();
    add(session, csv(GOOD, STEEL));
    const { text } = executeCommand(session, { command: "conduitType.export", units }).csv!;
    const again = start();
    expect(add(again, text).conduitIssues).toEqual([]);
    expect(types(again)).toEqual(types(session));
  });

  it("takes headings typed with capitals, here and for cables", () => {
    expect(readConduitCsv("Type_ID,OD_in,Wall_MM\nA,3.5,5.08").rows).toMatchObject([{ id: "A", odIn: 3.5, wallIn: 0.2 }]);
    expect(readVendorCsv("TYPE_ID,Voltage_kv\nA,5").rows).toEqual([{ type_id: "A", voltage_kV: "5" }]);
  });

  it.each([["conduits", readConduitCsv], ["cables", readVendorCsv]] as const)("says when a file of %s is separated by semicolons", (_, read) => {
    for (const text of ["type_id;od_in;wall_in\nA;3,5;0,2", "A;PVC;3;3,5;0,2;no;no;x"]) {
      const { rows, issues } = read(text);
      expect(rows).toEqual([]);
      expect(issues).toHaveLength(1);
      expect(issues[0]!.message).toContain("separated by semicolons");
    }
  });

  it("leaves a semicolon inside a cell alone", () => {
    expect(readConduitCsv("A,PVC,3,3.5,0.2,no,no,Sheet 1; page 2; table 3").rows).toHaveLength(1);
  });

  it("gives a template that reads as empty", () => {
    const done = executeCommand(createSession(), { command: "conduitType.export", template: true, units: "si" });
    expect(done.csv!.text).toBe(conduitTemplate("si"));
    expect(readConduitCsv(done.csv!.text)).toEqual({ rows: [], issues: [{ line: 1, typeId: "", column: "", message: "There are no rows." }] });
  });
});
