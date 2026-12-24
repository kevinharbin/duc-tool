// SPDX-License-Identifier: GPL-3.0-only
/** The findings of the 2000 A feeder trial, 2026-12-24. */
import { describe, expect, it } from "vitest";
import "../src/commands/register-cables.ts";
import { createSession, executeCommand, type CommandRequest, type Session } from "../src/commands/dispatch.ts";
import { solveBank } from "../src/engine/solve.ts";
import { sizeSets } from "../src/results/size-sets.ts";
import { rawBanks, rawList, type Raw } from "../src/schema/layout.ts";
import { circuitPlaces, oneSetEach, setsApart } from "../src/schema/split.ts";

const run = (session: Session, request: CommandRequest) => executeCommand(session, request);
function must(session: Session, request: CommandRequest) {
  const done = run(session, request);
  if (done.errors.length && !done.changes) throw new Error(done.errors[0]!.message);
  return done;
}
const circuit = (session: Session, i = 0) => rawList(rawBanks(session.document!.raw)[0]!.bank.circuits)[i]!;
const homes = (session: Session) => [...new Set(circuitPlaces(circuit(session)).map((place) => place.conduitId))];

/** 600 kcmil XHHW-2 at 75 °C in 4 in PVC, one set in each conduit. */
function feeder(columns: number, sets: number, extra: Raw = {}): Session {
  const session = createSession();
  must(session, { command: "project.create", project: { name: "Feeder", units: "us" } } as CommandRequest);
  must(session, { command: "bank.create", name: "B", envelope: { width: "24", height: "19", topDepth: "36" } });
  must(session, { command: "soil.set", soil: { earthRho: "90", concreteRho: "85", ambientEarthC: "20" } });
  must(session, { command: "geometry.set", array: { rows: 2, columns, typeId: "sch40-pvc-4", spacer: { vendor: "ABB/Carlon", separation: 3 }, fitEnvelope: true } } as CommandRequest);
  must(session, { command: "circuit.add", conduitId: "D1", cableRow: { id: "SW-10006-600", insulationRho: "350" }, circuit: { sets, grounds: [{ count: 1, size: "250 kcmil", material: "Cu", bare: true }], ...extra } });
  must(session, { command: "circuit.update", id: "C1", cableValues: { tempNormalC: "75" } });
  if (sets > 1) must(session, { command: "circuit.spread", id: "C1" });
  return session;
}
const setSets = (session: Session, sets: number) => run(session, { command: "circuit.update", id: "C1", circuit: { sets } });
const calc = (session: Session) => run(session, { command: "calc.run" });

describe("the number of sets of a circuit that is spread out", () => {
  it("grows into the empty conduits and shrinks again, with a ground in each", () => {
    const session = feeder(5, 5);
    const before = homes(session);
    expect(setSets(session, 8).errors).toEqual([]);
    expect(homes(session)).toEqual([...before, "D6", "D7", "D8"]);
    expect(oneSetEach(circuit(session))).toBe(true);
    expect(circuitPlaces(circuit(session)).filter((place) => place.phase === "ground").map((place) => place.conduitId).sort()).toEqual([...homes(session)].sort());
    must(session, { command: "undo" } as CommandRequest);
    expect(homes(session)).toEqual(before);
    setSets(session, 3);
    expect(homes(session)).toEqual(["D1", "D2", "D3"]);
    setSets(session, 1);
    expect(homes(session)).toEqual(["D1"]);
    expect(circuit(session).placements).toBeUndefined();
    expect(rawList(circuit(session).grounds)).toHaveLength(1);
  });

  it("carries the neutral along and does not take conduits of other circuits", () => {
    const session = feeder(3, 2, { neutral: { currentCarrying: false } });
    must(session, { command: "circuit.add", conduitId: "D3", cableRow: { id: "SW-10006-500", insulationRho: "350" } });
    setSets(session, 4);
    expect(homes(session)).toEqual(["D1", "D2", "D4", "D5"]);
    expect(setsApart(circuit(session))).toBe(true);
  });

  it("says how many conduits are missing", () => {
    const session = feeder(3, 5);
    expect(setSets(session, 8).errors[0]).toMatchObject({ code: "SETS", message: expect.stringContaining("Add 2 conduits first") });
    expect(homes(session)).toHaveLength(5);
  });
});

describe("feeder amps", () => {
  const short = (session: Session) => calc(session).result!.normal!.warnings.filter((issue) => issue.code === "FEEDER_SHORT").map((issue) => issue.message);

  it("are compared with all sets, and do not change the rating", () => {
    const session = feeder(3, 5);
    const plain = calc(session).result!.normal!.circuits[0]!.currentA!;
    expect(short(session)).toEqual([]);
    must(session, { command: "load.set", id: "C1", circuit: { requiredA: "2000 A" } });
    expect(circuit(session).requiredA).toBe(2000);
    expect(calc(session).result!.normal!.circuits[0]!.currentA!).toBeCloseTo(plain, 1);
    expect(short(session)).toEqual([`Circuit C1 carries ${(plain * 5).toFixed(1)} A in all, ${(2000 - plain * 5).toFixed(1)} A short of its feeder amps of 2000 A.`]);
    must(session, { command: "load.set", id: "C1", circuit: { requiredA: 1500 } });
    expect(short(session)).toEqual([]);
    for (const requiredA of [0, -5, "many"]) expect(run(session, { command: "load.set", id: "C1", circuit: { requiredA } }).errors).not.toEqual([]);
    must(session, { command: "load.set", id: "C1", circuit: { requiredA: "" } });
    expect(circuit(session).requiredA).toBeUndefined();
  });

  it("are the load in mode C when no current is entered, shared by the sets", () => {
    const session = feeder(5, 5, { requiredA: 2000 });
    must(session, { command: "bank.update", bankId: "B", bank: { solveMode: "C" } } as CommandRequest);
    expect(calc(session).result!.normal!.circuits[0]!.currentA).toBeCloseTo(400, 6);
    setSets(session, 8);
    expect(calc(session).result!.normal!.circuits[0]!.currentA).toBeCloseTo(250, 6);
    must(session, { command: "load.set", id: "C1", circuit: { currentA: 200 } });
    expect(short(session)).toEqual(["Circuit C1 was run at 1600.0 A in all, not at its feeder amps of 2000 A. Clear Current (A) to use the feeder amps, or run mode B to check them."]);
  });

  it("typed as the current of one conductor give a message that says so", () => {
    const session = feeder(3, 5, { currentA: 2000 });
    must(session, { command: "bank.update", bankId: "B", bank: { solveMode: "C" } } as CommandRequest);
    const normal = calc(session).result!.normal!;
    expect(normal.errors.map((issue) => issue.message).join()).toMatch(/too high for this bank.*C1 2000 A, which is 10000 A for its 5 sets.*one conductor/);
    expect(normal.warnings.filter((issue) => issue.code === "AIR_GAP_RANGE")).toEqual([]);
  });
});

describe("finding the number of sets", () => {
  const size = (session: Session) => sizeSets(session.document!.raw, "B", "C1", async (bank) => solveBank(bank));

  it("gives the fewest that carry the feeder amps, and leaves the project alone", async () => {
    const session = feeder(5, 5, { requiredA: 2000 });
    const before = JSON.stringify(session.document!.raw);
    const found = await size(session);
    if (typeof found === "string") throw new Error(found);
    expect(JSON.stringify(session.document!.raw)).toBe(before);
    expect(found.totalA).toBeGreaterThanOrEqual(2000);
    must(session, { command: "batch", commands: found.commands } as CommandRequest);
    const now = calc(session).result!.normal!;
    expect(now.circuits[0]!.currentA! * found.sets).toBeCloseTo(found.totalA, 0);
    expect(homes(session)).toEqual(found.conduitIds);
    setSets(session, found.sets - 1);
    expect(calc(session).result!.normal!.circuits[0]!.currentA! * (found.sets - 1)).toBeLessThan(2000);
  });

  it("starts from one conduit and works from the temperatures in mode C", async () => {
    const session = feeder(5, 1, { requiredA: 2000, currentA: 400 });
    must(session, { command: "bank.update", bankId: "B", bank: { solveMode: "C" } } as CommandRequest);
    const found = await size(session);
    if (typeof found === "string") throw new Error(found);
    must(session, { command: "batch", commands: found.commands } as CommandRequest);
    const [mine] = calc(session).result!.normal!.circuits;
    expect(mine!.currentA! * found.sets).toBeCloseTo(2000, 3);
    expect(mine!.overLimit).toBe(false);
    expect(oneSetEach(circuit(session))).toBe(true);
  });

  it("says when the conduits there are do not suffice", async () => {
    expect(await size(feeder(3, 5, { requiredA: 2000 }))).toMatch(/^Even 6 sets.*they carry 17\d\d\.\d A\. Add conduits/);
    expect(await size(feeder(1, 2, { requiredA: 2000 }))).toMatch(/no empty conduit/);
  });
});
