// SPDX-License-Identifier: GPL-3.0-only
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import "../src/commands/register-cables.ts";
import { createSession, executeCommand } from "../src/commands/dispatch.ts";
import { stripJsonComments } from "../src/schema/parse.ts";
import { builtinCables, checkedCableIds } from "../src/library/builtin.ts";
import { pickRows } from "../src/library/picker.ts";
import { rowProblem } from "../src/library/to-cable.ts";
import { groupMessages } from "../src/results/group-messages.ts";
import { issueText } from "../src/ui/issue-text.ts";

const example = () => JSON.parse(stripJsonComments(readFileSync("docs/examples/example-bank.dbank.json", "utf8")));

const threeCore = (id: string) => ({
  id, conduitId: "D1", construction: "3/C", overallDiameter: "2 in", loadFactor: 1, role: "solve-for", phases: 3,
  cable: { material: "Cu", rdc20: "25 uOhm/ft", conductorDiameter: "0.7 in", insulationOuterDiameter: "0.85 in", insulationRho: 400, jacketRho: 400, jacketThickness: "0.08 in", tempNormalC: 90, coreAssembly: "unscreened" },
});

function runOf(circuits: unknown[], conduits = ["D1"]) {
  const project = example();
  const bank = project.banks[0];
  bank.reinforced = undefined;
  bank.circuits = circuits;
  bank.conduits = bank.conduits.slice(0, conduits.length).map((conduit: object, i: number) => ({ ...conduit, id: conduits[i] }));
  const session = createSession();
  executeCommand(session, { command: "project.open", project });
  return executeCommand(session, { command: "calc.run" });
}

describe("3/C ratings", () => {
  it("name the filler value as an assumption, and give no warning", () => {
    const done = runOf([threeCore("C1")]);
    expect(done.errors).toEqual([]);
    expect(done.assumptions!.filter((item) => item.includes("1000 °C·cm/W"))).toEqual([expect.stringMatching(/^Circuit C1 uses a 3\/C cable\. The filler between the cores is taken as 1000 °C·cm\/W/)]);
    expect(done.warnings.filter((issue) => /3\/C|filler/.test(issue.message))).toEqual([]);
    expect(done.warnings.some((issue) => issue.code === "SHARED_DUCT_3C")).toBe(false);
  });

  it("are not mentioned for 1/C cables", () => {
    const session = createSession();
    executeCommand(session, { command: "project.open", project: example() });
    const done = executeCommand(session, { command: "calc.run" });
    expect(done.result?.normal?.final).toBe(true);
    expect(done.assumptions!.join(" ")).not.toContain("filler");
  });
});

describe("repeated warnings", () => {
  const gap = (id: string, drop: string) => `Conduit ${id} at x 4.0 in, depth 30.0 in: cable-to-duct drop ${drop} °C is far from 20 °C. The Neher-McGrath air-gap correlation was fitted for a range. Source.`;

  it("become one line with every conduit and the range of values", () => {
    expect(groupMessages([gap("D1", "8.1"), "Other.", gap("D2", "9.4"), gap("D1", "10.2")])).toEqual([
      "Conduits D1, D2: cable-to-duct drop 8.1 to 10.2 °C, far from 20 °C. The Neher-McGrath air-gap correlation was fitted for a range. Source.",
      "Other.",
    ]);
  });

  it("keep a single one, and different ones, as they are", () => {
    const messages = [gap("D1", "8.1"), "Column 1: no spacer.", "Column 2: another reason.", "Bar R1 cover is 1 in."];
    expect(groupMessages(messages)).toEqual(messages);
    expect(groupMessages(["Column 1: no spacer.", "Column 2: no spacer."])).toEqual(["Columns 1, 2: no spacer."]);
  });

  it("keep the Reinforced ones apart", () => {
    expect(groupMessages([gap("D1", "8.1"), `Reinforced: ${gap("D1", "8.1")}`])).toHaveLength(2);
  });

  it("read the message the engine really gives", () => {
    const cold = (id: string, conduitId: string, load: number) => ({ ...threeCore(id), conduitId, role: "fixed-current", currentA: load });
    const messages = runOf([cold("C1", "D1", 40), cold("C2", "D2", 60)], ["D1", "D2"]).warnings.filter((issue) => issue.code === "AIR_GAP_RANGE").map((issue) => issue.message);
    expect(messages.length).toBeGreaterThan(1);
    expect(groupMessages(messages)).toHaveLength(1);
  });
});

describe("rows that cannot be calculated", () => {
  it("are counted in every picker choice", () => {
    const families = pickRows(builtinCables, {}, checkedCableIds).levels[0]!.choices;
    expect(families.reduce((sum, choice) => sum + choice.unusableCount, 0)).toBe(builtinCables.filter((row) => rowProblem(row) != null).length);
    expect(families.some((choice) => choice.unusableCount > 0)).toBe(true);
  });

  it("match the numbers on the webpage", () => {
    const page = readFileSync("site/index.html", "utf8");
    expect(page).toContain(`library of ${builtinCables.length} vendor rows`);
    expect(page).toContain(`can calculate ${builtinCables.filter((row) => rowProblem(row) == null).length} of them`);
  });
});

describe("missing inputs", () => {
  it("name the bank, the value and the step", () => {
    const session = createSession();
    const raw = { project: { name: "P", units: "us" }, banks: [{ id: "DB-1", name: "DB-1", envelope: { width: 20, height: 20, topDepth: 36 }, conduits: [{ id: "D7", x: 5, y: 5 }], circuits: [] }] };
    executeCommand(session, { command: "project.open", project: raw });
    const said = session.parsed!.errors.map((issue) => issueText(issue, raw));
    expect(said).toContain("Bank DB-1: enter the earth ρ in Soil / thermal.");
    expect(said).toContain("Bank DB-1: add at least one circuit in Conduits & cables.");
    expect(said.join(" ")).not.toMatch(/banks\[/);
  });
});

it("refuses a bank name that is not text", () => {
  const session = createSession();
  executeCommand(session, { command: "project.create", name: "P" });
  const done = executeCommand(session, { command: "bank.create", name: 5 } as never);
  expect(done.ok).toBe(false);
  expect(done.errors[0]!.code).toBe("BANK_NAME");
});
