// SPDX-License-Identifier: GPL-3.0-only
/** The findings of a trial with three typical banks prepared in the tool, 2026-12-24. */
import { familySet } from "../src/library/size-set.ts";
import { describe, expect, it } from "vitest";
import "../src/commands/register-cables.ts";
import { createSession, executeCommand, type CommandRequest, type Session } from "../src/commands/dispatch.ts";
import { builtinCables } from "../src/library/builtin.ts";
import { leastShieldOhm, offeredText, offeredValues } from "../src/library/offered-values.ts";
import { selectionOf, sizeRank } from "../src/library/picker.ts";
import { rowProblem } from "../src/library/to-cable.ts";
import { bankLayout, rawBanks, rawList, type Raw } from "../src/schema/layout.ts";
import { circuitPlaces, placesText, setsApart, splitContents } from "../src/schema/split.ts";

const LV = builtinCables.find((row) => row.family === "L2" && row.cond_size === "600 kcmil" && row.cond_material === "Cu" && !rowProblem(row))!;
const MV = builtinCables.find((row) => row.id === "SW-46304-500-550508")!;
const run = (session: Session, request: CommandRequest) => executeCommand(session, request);
function must(session: Session, request: CommandRequest) {
  const done = run(session, request);
  if (done.errors.length && !done.changes) throw new Error(done.errors[0]!.message);
  return done;
}
const bank = (session: Session, i = 0): Raw => rawBanks(session.document!.raw)[i]!.bank;
const circuits = (session: Session, i = 0) => rawList(bank(session, i).circuits);

function project(typeId = "sch40-pvc-4", conduits = 6): Session {
  const session = createSession();
  must(session, { command: "project.create", project: { name: "Trial", units: "us" } } as CommandRequest);
  must(session, { command: "bank.create", name: "DB-1", envelope: { width: "24", height: "19", topDepth: "36" } });
  must(session, { command: "soil.set", soil: { earthRho: "90", concreteRho: "80", ambientEarthC: "20" } });
  for (let i = 0; i < conduits; i++) must(session, { command: "conduit.add", conduit: { typeId, x: `${4.5 + 7.5 * (i % 3)} in`, y: `${5.25 + 7.5 * Math.floor(i / 3)} in` } });
  return session;
}
const add = (session: Session, conduitId: string, extra: Raw = {}) =>
  must(session, { command: "circuit.add", conduitId, cableRow: { id: LV.id, insulationRho: "350" }, circuit: { neutral: { currentCarrying: false }, grounds: [{ count: 1, size: "3/0 AWG", material: "Cu", bare: true }], ...extra } });
const amps = (session: Session) => {
  const done = run(session, { command: "calc.run" });
  expect(done.errors).toEqual([]);
  return done.result!.normal!.circuits.map((item) => item.currentA!);
};

describe("a temperature limit that is used", () => {
  it("refuses a conductor temperature that the load would ignore, and names the limit instead", () => {
    const session = project();
    add(session, "D1");
    expect(run(session, { command: "load.set", id: "C1", circuit: { temperatureC: "75" } }).errors[0]).toMatchObject({ code: "TEMPERATURE_LOAD", message: expect.stringContaining("Limit °C") });
    must(session, { command: "load.set", id: "C1", circuit: { role: "fixed-temperature", temperatureC: "75" } });
    must(session, { command: "load.set", id: "C1", circuit: { role: "solve-for" } });
    expect(circuits(session)[0]!.temperatureC).toBeUndefined();
  });

  it("rates the circuit at the limit", () => {
    const session = project();
    add(session, "D1");
    const [full] = amps(session);
    must(session, { command: "circuit.update", id: "C1", cableValues: { tempNormalC: "75" } });
    const [held] = amps(session);
    // Same losses per degree to within the resistance change.
    expect(held! / full!).toBeGreaterThan(Math.sqrt(55 / 70) * 0.99);
    expect(held! / full!).toBeLessThan(0.93);
  });
});

describe("parallel sets in their own conduits", () => {
  it("gives the same current as four equal circuits held to one current", () => {
    const spread = project();
    add(spread, "D1", { sets: 4 });
    must(spread, { command: "circuit.spread", id: "C1" });
    const [circuit] = circuits(spread);
    expect(setsApart(circuit!)).toBe(true);
    const places = circuitPlaces(circuit!);
    for (const [i, id] of ["D1", "D2", "D3", "D4"].entries()) {
      expect(places.filter((place) => place.conduitId === id).map((place) => `${place.phase}${place.set ?? ""}`).sort()).toEqual([`A${i + 1}`, `B${i + 1}`, `C${i + 1}`, `N${i + 1}`, "ground"].sort());
    }
    const apart = project();
    add(apart, "D1");
    must(apart, { command: "circuit.copy", id: "C1", conduitIds: ["D2", "D3", "D4"] });
    must(apart, { command: "bank.update", bank: { solveMode: "A" } });
    const [one] = amps(spread);
    const four = amps(apart);
    expect(four).toHaveLength(4);
    expect(one! / Math.min(...four)).toBeCloseTo(1, 3);
  });

  it("allows whole sets in steel and still refuses split phases there", () => {
    const session = project("rgs-4");
    add(session, "D1", { sets: 2 });
    must(session, { command: "circuit.spread", id: "C1", conduitIds: ["D1", "D5"] });
    expect(amps(session)[0]).toBeGreaterThan(100);
    expect(run(session, { command: "circuit.move", id: "C1", phase: "B", set: 2, conduitId: "D3" }).errors[0]).toMatchObject({ code: "SPLIT_METALLIC" });
  });

  it("asks for one conduit per set, and goes back to one conduit with one ground", () => {
    const session = project();
    add(session, "D1", { sets: 3 });
    expect(run(session, { command: "circuit.spread", id: "C1", conduitIds: ["D1", "D2"] }).errors[0]).toMatchObject({ code: "SETS" });
    expect(run(session, { command: "circuit.spread", id: "C1", conduitIds: ["D1", "D2", "D2"] }).errors[0]).toMatchObject({ code: "SETS" });
    must(session, { command: "circuit.spread", id: "C1" });
    expect(rawList(circuits(session)[0]!.grounds)).toHaveLength(3);
    must(session, { command: "circuit.move", id: "C1", conduitId: "D6" });
    expect(rawList(circuits(session)[0]!.grounds)).toHaveLength(1);
    expect(circuitPlaces(circuits(session)[0]!).every((place) => place.conduitId === "D6")).toBe(true);
  });
});

describe("copies", () => {
  it("copies a circuit with everything but its id, conduit and comment, in one step", () => {
    const session = project();
    add(session, "D1", { loadFactor: "75%", comment: "Feeder 1" });
    const before = session.undo.length;
    must(session, { command: "circuit.copy", id: "C1", conduitIds: ["D3", "D2"] });
    const [first, second, third] = circuits(session);
    const { id: _, conduitId: __, comment, ...rest } = first!;
    expect(comment).toBe("Feeder 1");
    expect(second).toEqual({ ...rest, id: "C2", conduitId: "D3" });
    expect(third).toEqual({ ...rest, id: "C3", conduitId: "D2" });
    expect(session.undo.length).toBe(before + 1);
    expect(run(session, { command: "circuit.copy", id: "C1", conduitIds: ["D9"] }).ok).toBe(false);
  });

  it("copies soil values with their sources to the banks named, or to all", () => {
    const session = project();
    must(session, { command: "soil.set", provenance: "[N4]", soil: { ambientEarthC: "20", ambientSource: "Annex B, B.2 basis [N4]", earthRhoSource: "Geotech report" } } as CommandRequest);
    for (const name of ["DB-2", "DB-3"]) must(session, { command: "bank.create", name, envelope: { width: "24", height: "19", topDepth: "36" } });
    must(session, { command: "soil.copy", bankId: "DB-1", toBankIds: ["DB-2"] });
    expect(bank(session, 1)).toMatchObject({ earthRho: bank(session).earthRho, concreteRho: bank(session).concreteRho, ambientEarthC: 20, earthRhoSource: "Geotech report" });
    expect(bank(session, 2).earthRho).toBeUndefined();
    must(session, { command: "soil.copy", bankId: "DB-1" });
    expect(bank(session, 2).earthRho).toBe(bank(session).earthRho);
    const tag = (i: number) => session.document!.provenance.find((item) => item.path === `banks[${i}].ambientEarthC`)?.tag;
    expect(tag(1)).toBe("[N4]");
    expect(run(session, { command: "soil.copy", bankId: "DB-1", toBankIds: ["DB-9"] }).ok).toBe(false);
  });
});

describe("offered cable values", () => {
  it("offers the Annex B value of the material, and nothing where there is no value", () => {
    expect(offeredValues(LV)).toMatchObject({ insulationRho: 450, shieldRdc20: null });
    expect(offeredValues(MV)).toMatchObject({ insulationRho: 500, jacketRho: null });
    expect(offeredValues(builtinCables.find((row) => row.family === "L1")!).insulationRho).toBe(650);
    for (const row of builtinCables) if (!rowProblem(row)) expect(offeredValues(row).insulationRho, row.id).not.toBeNull();
    expect(offeredText(MV, "si").insulationRho).toBe("5");
  });

  it("works out the least shield resistance from the copper in the tape or wires", () => {
    // Copper section of the lapped tape: π (1.312 + 0.005) in × 0.005 in / 0.75.
    const area = (Math.PI * 1.317 * 0.005) / 0.75;
    expect(leastShieldOhm(MV)).toBeCloseTo(((1.724138e-6 / 2.54) * 12 * 1e6) / area, 0);
    const wires = builtinCables.find((row) => row.family === "M5")!;
    // 18 wires of 14 AWG, 2.525 Ω/1000 ft each at 20 °C.
    expect(leastShieldOhm(wires)!).toBeCloseTo(2525 / 18, 0);
    expect(leastShieldOhm(LV)).toBeNull();
    for (const row of builtinCables) if (/^M/.test(row.family ?? "") && !rowProblem(row)) expect(leastShieldOhm(row), row.id).toBeGreaterThan(50);
  });

  it("errs toward a lower ampacity when shields are bonded at both ends", () => {
    const at = (ohm: string) => {
      const session = project("sch40-pvc-5", 3);
      must(session, { command: "circuit.add", conduitId: "D1", cableRow: { id: MV.id, insulationRho: "500", shieldRdc20: ohm }, circuit: { bonding: "both-ends" } });
      return amps(session)[0]!;
    };
    expect(at(offeredText(MV, "us").shieldRdc20)).toBeLessThan(at("1000"));
  });
});

describe("cable picker", () => {
  const pick = (selection: Record<string, string>, more = {}) => run(createSession(), { command: "cable.pick", selection, ...more });
  it("leaves out cables that cannot be calculated, and fills in single choices", () => {
    const plain = pick({});
    const short = pick({}, { usableOnly: true });
    expect(short.hiddenRowCount).toBe(builtinCables.filter((row) => rowProblem(row) && familySet(row.family) === "us").length);
    expect(short.picker!.levels[0]!.choices.some((choice) => choice.unusableCount > 0)).toBe(false);
    expect(plain.picker!.levels[0]!.choices.some((choice) => choice.value === "L5")).toBe(true);
    const armored = (view: typeof plain) => view.picker!.levels[0]!.choices.find((choice) => choice.value === "L5")!;
    expect(armored(short).count).toBe(armored(plain).count - armored(plain).unusableCount);
    const filled = pick({ family: "L2" }, { usableOnly: true, fillSingle: true }).picker!;
    expect(filled.levels.map((level) => level.level)).toEqual(["family", "voltageLevel", "material"]);
    expect(pick({ family: "L2" }).picker!.nextLevel).toBe("voltageLevel");
  });
  it("starts at a row", () => {
    for (const row of [LV, MV]) expect(pick(selectionOf(row), { usableOnly: true, fillSingle: true }).picker!.resolvedId).toBe(row.id);
  });
  it("ranks wire sizes from small to large", () => {
    expect(["1000 kcmil", "8 AWG", "1/0 AWG", "14 AWG", "250 kcmil", "4/0 AWG"].sort((a, b) => sizeRank(a) - sizeRank(b))).toEqual(["14 AWG", "8 AWG", "1/0 AWG", "4/0 AWG", "250 kcmil", "1000 kcmil"]);
  });
});

describe("names of separated sets", () => {
  it("are short on the drawing and in the tables", () => {
    const session = project();
    add(session, "D1", { sets: 4 });
    must(session, { command: "circuit.spread", id: "C1" });
    const [circuit] = circuits(session);
    expect(placesText(circuit!)).toBe("D1, D2, D3, D4 (one set each)");
    expect(splitContents(circuit!, "D3")).toBe("set 3");
    const labels = bankLayout(session.document!.raw, "DB-1")!.conduits[1]!.cables.map((cable) => cable.label);
    expect(labels.filter((label) => /^[ABCN]$/.test(label)).sort()).toEqual(["A", "B", "C", "N"]);
  });
});
