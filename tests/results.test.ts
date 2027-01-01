// SPDX-License-Identifier: GPL-3.0-only
/** Results step, issue 34. The banks are made up: EXAMPLE DATA. */
import { describe, expect, it } from "vitest";
import "../src/commands/register-cables.ts";
import { createSession, executeCommand, type CommandRequest, type Session } from "../src/commands/dispatch.ts";
import { POSITION_HELP } from "../src/library/help.ts";
import { ductLabel, heatColor, heatScale, positionColumns } from "../src/results/summary.ts";
import { circuitRows } from "../src/ui/model.ts";

function must(session: Session, request: CommandRequest) {
  const done = executeCommand(session, request);
  expect(done.ok || (done.changes?.length ?? 0) > 0, `${request.command}: ${done.errors.map((e) => e.message).join("; ")}`).toBe(true);
  return done;
}
/** Two conduits, one LV circuit in each. */
function start(solveMode = "B"): Session {
  const session = createSession();
  must(session, { command: "project.create" });
  must(session, { command: "bank.create", name: "B", envelope: { width: "24 in", height: "14 in", topDepth: "36 in" } });
  must(session, { command: "soil.set", soil: { earthRho: "90 Ccm/W", concreteRho: "80 Ccm/W", ambientEarthC: 20 } });
  for (const [i, x] of ["7 in", "17 in"].entries()) {
    must(session, { command: "conduit.add", conduit: { typeId: "sch40-pvc-4", x, y: "7 in", wallRho: "480 Ccm/W" } });
    must(session, { command: "circuit.add", conduitId: `D${i + 1}`, cableRow: { id: "SW-10000-500", insulationRho: "350" } });
    must(session, { command: "load.set", id: `C${i + 1}`, circuit: { currentA: 200 + 100 * i } });
  }
  must(session, { command: "bank.update", bank: { solveMode } });
  return session;
}
/** The cable as shielded, with made-up shield values. */
function shield(session: Session, bonding: string) {
  must(session, { command: "document.set", path: "banks[0].circuits[0].cable.shield", value: { form: "tape", meanDiameter: "1.1 in", thickness: "0.005 in", rdc20: "50 uOhm/ft" } });
  must(session, { command: "document.set", path: "banks[0].circuits[0].bonding", value: bonding });
}
const results = (session: Session) => must(session, { command: "results.get" }).results!;

describe("results.get", () => {
  it("needs a run, and gives the last one per conduit and position", () => {
    const session = start();
    expect(executeCommand(session, { command: "results.get" }).errors[0]?.code).toBe("NO_RESULTS");
    const ran = must(session, { command: "calc.run" });
    const got = results(session);
    expect(got).toMatchObject({ bankId: "B", stale: false, verified: true, caption: "Neher-McGrath · mode B (individual ampacity)", exampleData: true, unfinished: [] });
    const basic = got.variants[0]!;
    expect(basic.normal!.conduits.map((duct) => duct.currents[0]!.currentA)).toEqual(ran.result!.normal!.circuits.map((circuit) => circuit.currentA));
    expect(basic.normal!.positions).toHaveLength(2);
    expect(basic.normal!.positions.every((item) => item.limiting)).toBe(true);
    // The parts add up to what the solver used.
    const c = basic.normal!.positions[0]!.conductor;
    expect(c.racOhmPerM).toBeCloseTo(c.rdcOhmPerM * (1 + c.yc), 12);
  });

  it("says when the inputs changed since, and forgets results of another project", () => {
    const session = start();
    must(session, { command: "calc.run" });
    must(session, { command: "conduit.update", id: "D1", conduit: { comment: "seen" } });
    expect(results(session).stale).toBe(false);
    must(session, { command: "conduit.update", id: "D1", conduit: { x: "6 in" } });
    const late = must(session, { command: "results.get" });
    expect(late.results!.stale).toBe(true);
    expect(late.warnings[0]!.code).toBe("RESULTS_STALE");
    must(session, { command: "undo" });
    expect(results(session).stale).toBe(false);
    must(session, { command: "project.create" });
    expect(executeCommand(session, { command: "results.get" }).ok).toBe(false);
  });

  it("never gives numbers from a run that did not settle", () => {
    const session = start();
    must(session, { command: "calc.run" });
    expect(executeCommand(session, { command: "calc.run", maxIterations: 1 }).ok).toBe(false);
    const got = executeCommand(session, { command: "results.get" });
    expect(got.ok).toBe(false);
    expect(got.errors.length).toBeGreaterThan(0);
    expect(got.results!.unfinished).toContain("Normal rating");
    expect(got.results!.variants).toMatchObject([{ heatMap: false, normal: null, emergency: null }]);
    expect(got.result).toBeUndefined();
  });

  it("gives the numbers of an IEC-style bank with the label", () => {
    const session = start();
    must(session, { command: "bank.update", bank: { method: "iec-style" } });
    executeCommand(session, { command: "calc.run" });
    const got = executeCommand(session, { command: "results.get" });
    expect(got.verified).toBe(false);
    expect(got.results).toMatchObject({ verified: false, unfinished: [] });
    expect(got.results!.variants[0]!.normal).not.toBeNull();
    expect(got.results!.caption).toContain("unverified");
  });
});

describe("heat map", () => {
  it("is there in modes A, C and D and not in mode B, for both variants", () => {
    for (const mode of ["A", "B", "C", "D"]) {
      const session = start(mode);
      must(session, { command: "bank.update", bank: { reinforced: true } });
      must(session, { command: "calc.run" });
      const { variants, caption } = results(session);
      expect(variants.map((item) => [item.variant, item.heatMap]), mode).toEqual([["basic", mode !== "B"], ["reinforced", mode !== "B"]]);
      expect(caption).toContain(`mode ${mode} (`);
    }
  });

  it("calls only the circuit at its limit limiting in mode A", () => {
    const session = start("A");
    must(session, { command: "circuit.update", id: "C1", cableValues: { tempNormalC: 75 } });
    must(session, { command: "calc.run" });
    const { positions } = results(session).variants[0]!.normal!;
    expect(positions.map((item) => [item.circuitId, item.hottest, item.limiting])).toEqual([["C1", true, true], ["C2", true, false]]);
  });

  it("labels a conduit with its temperature, or its ampacity in mode B", () => {
    const [check, ampacity] = ["C", "B"].map((mode) => {
      const session = start(mode);
      must(session, { command: "calc.run" });
      return results(session).variants[0]!;
    });
    const duct = check!.normal!.conduits[1]!;
    expect(ductLabel(duct, true)).toEqual([`${duct.temperatureC!.toFixed(1)} °C`]);
    expect(ductLabel(duct, false)).toEqual(["300.0 A load"]);
    expect(ductLabel({ ...duct, overLimit: true }, true)[0]).toMatch(/ °C ▲$/);
    const both = { ...duct, currents: [...duct.currents, { ...duct.currents[0]!, circuitId: "C9" }] };
    expect(ductLabel(both, false)).toEqual(["C2 300.0 A load", "C9 300.0 A load"]);
    expect(ductLabel({ ...both, currents: [...both.currents, both.currents[0]!] }, false)).toEqual(["3 circuits"]);
    expect(ductLabel(ampacity!.normal!.conduits[0]!, false)[0]).toMatch(/^\d+\.\d A$/);
  });

  it("runs from the ambient temperature to the highest limit and gets darker all the way", () => {
    const session = start("C");
    must(session, { command: "calc.run" });
    const scale = heatScale(results(session).variants[0]!.normal!, 20);
    expect(scale).toEqual({ lowC: 20, highC: 90 });
    const light = [20, 35, 50, 65, 80, 90].map((t) => {
      const [r, g, b] = heatColor(t, scale).match(/\d+/g)!.map(Number);
      return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
    });
    expect(light).toEqual([...light].sort((a, b) => b - a));
    expect(heatColor(140, scale)).toBe(heatColor(90, scale));
  });

  it("shows a split circuit in each of its conduits, and nothing for an empty one", () => {
    const session = start();
    must(session, { command: "circuit.remove", id: "C2" });
    must(session, { command: "circuit.move", id: "C1", phase: "B", conduitId: "D2" });
    must(session, { command: "calc.run" });
    const [one, two] = results(session).variants[0]!.normal!.conduits;
    expect([one!.currents, two!.currents].map(([item]) => [item!.phases, item!.split])).toEqual([["A, C", true], ["B", true]]);
    must(session, { command: "circuit.move", id: "C1", conduitId: "D1" });
    must(session, { command: "calc.run" });
    const empty = results(session).variants[0]!.normal!.conduits.find((item) => item.conduitId === "D2");
    if (empty) expect([empty.temperatureC, ductLabel(empty, true), ductLabel(empty, false)]).toEqual([null, [], []]);
  });
});

describe("tables", () => {
  it("give the B.8 factor for shields bonded at both ends and standing voltage for the others", () => {
    const both = start();
    shield(both, "both-ends");
    must(both, { command: "calc.run" });
    const [row, ...others] = results(both).variants[0]!.normal!.shields;
    expect(others).toEqual([]);
    expect(row!.factor).toBeLessThan(1);
    expect(row!.standingVoltageV).toBeNull();
    const single = start();
    shield(single, "single-point");
    must(single, { command: "document.set", path: "banks[0].circuits[0].runLength", value: "500 ft" });
    must(single, { command: "calc.run" });
    const open = results(single).variants[0]!.normal!.shields[0]!;
    expect([open.factor, open.ysc]).toEqual([1, 0]);
    expect(open.standingVoltageV).toBeGreaterThan(0);
  });

  it("show n/a, not the held normal current, for a circuit with no emergency limit", () => {
    const session = start();
    must(session, { command: "document.set", path: "banks[0].circuits[0].cable.tempEmergC", value: null });
    must(session, { command: "document.set", path: "banks[0].circuits[1].cable.tempEmergC", value: 105 });
    const ran = must(session, { command: "calc.run" });
    const [none, has] = circuitRows(must(session, { command: "bank.get" }).bank!, ran.result!);
    expect(none).toMatchObject({ hasEmergency: false, emergencyAmpacityA: null, emergencyTemperatureC: null, limitingConduitId: "D1" });
    expect(has!.hasEmergency).toBe(true);
    expect(has!.emergencyAmpacityA).toBeGreaterThan(0);
  });

  it("explain every column, and give the same physical value in both unit systems", () => {
    const session = start();
    must(session, { command: "calc.run" });
    const { positions } = results(session).variants[0]!.normal!;
    const [us, si] = [positionColumns("us", positions), positionColumns("si", positions)];
    for (const column of us) expect(POSITION_HELP[column.key], column.key).toBeDefined();
    const at = (list: typeof us, key: string) => list.find((item) => item.key === key)!.value(positions[0]!.conductor)!;
    expect(at(si, "rdc") * 0.3048).toBeCloseTo(at(us, "rdc"), 6);
    expect(at(si, "conductorLoss") * 0.3048).toBeCloseTo(at(us, "conductorLoss"), 6);
    // Loss times resistance is a temperature, whichever units it is in.
    expect(at(si, "conductorLoss") * at(si, "ri")).toBeCloseTo(at(us, "conductorLoss") * at(us, "ri"), 6);
  });
});
