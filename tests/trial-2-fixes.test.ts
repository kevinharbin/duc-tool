// SPDX-License-Identifier: GPL-3.0-only
/** The findings of the second trial, with five banks, 2026-12-24. */
import { describe, expect, it } from "vitest";
import "../src/commands/register-cables.ts";
import { createSession, executeCommand, type CommandRequest, type Session } from "../src/commands/dispatch.ts";
import { nameTags } from "../src/drawing/result-tags.ts";
import { builtinCables } from "../src/library/builtin.ts";
import { carryValues, offeredText } from "../src/library/offered-values.ts";
import type { CableRow } from "../src/library/types.ts";
import { groupFlags } from "../src/results/example-data.ts";
import { bankLayout, rawBanks, rawList, type Raw } from "../src/schema/layout.ts";
import { circuitPlaces, setsApart } from "../src/schema/split.ts";
import { commandsForWrites } from "../src/ui/tables/sheet.ts";

const row = (id: string): CableRow => builtinCables.find((item) => item.id === id)!;
const LV = "SW-10006-500";
const THHN = "SW-10000-8";
const MV = (size: string, code: string) => `SW-46304-${size}-${code}`;
const MV40 = MV("4_0", "550505");
const MV350 = MV("350", "550507");
const run = (session: Session, request: CommandRequest) => executeCommand(session, request);
function must(session: Session, request: CommandRequest) {
  const done = run(session, request);
  if (done.errors.length && !done.changes) throw new Error(done.errors[0]!.message);
  return done;
}
const circuits = (session: Session) => rawList(rawBanks(session.document!.raw)[0]!.bank.circuits);
const cable = (session: Session, i = 0) => circuits(session)[i]!.cable as Raw;

function project(columns = 6, typeId = "sch40-pvc-5"): Session {
  const session = createSession();
  must(session, { command: "project.create", project: { name: "Trial", units: "us" } } as CommandRequest);
  must(session, { command: "bank.create", name: "DB", envelope: { width: String(9 * columns), height: "20", topDepth: "36" } });
  must(session, { command: "soil.set", soil: { earthRho: "90", concreteRho: "80", ambientEarthC: "20" } });
  for (let i = 0; i < 2 * columns; i++) must(session, { command: "conduit.add", conduit: { typeId, x: `${5 + 8.5 * (i % columns)} in`, y: `${5.5 + 8.5 * Math.floor(i / columns)} in` } });
  return session;
}
function add(session: Session, conduitId: string, id: string, circuit: Raw = {}) {
  const offer = offeredText(row(id), "us");
  must(session, { command: "circuit.add", conduitId, cableRow: { id, ...offer }, circuit });
}
const swap = (session: Session, id: string, circuit = "C1") => must(session, { command: "circuit.update", id: circuit, cableRow: { id, ...offeredText(row(id), "us") } });

describe("a limit typed for the circuit", () => {
  const limited = (id: string, value: string) => {
    const session = project();
    add(session, "D1", id);
    must(session, { command: "circuit.update", id: "C1", cableValues: { tempNormalC: value } });
    return session;
  };
  const tag = (session: Session) => session.document!.provenance.find((item) => item.path === "banks[0].circuits[0].cable.tempNormalC")?.tag;

  it("stays when the cable changes, as the user's value", () => {
    const session = limited(LV, "75");
    swap(session, "SW-10006-600");
    expect(cable(session)).toMatchObject({ libraryId: "SW-10006-600", tempNormalC: 75, tempEmergC: 130, tempEmergSource: "default-standard" });
    expect(tag(session)).toBe("user");
    swap(session, LV);
    expect(cable(session).tempNormalC).toBe(75);
    must(session, { command: "circuit.update", id: "C1", resetCable: ["tempNormalC"] });
    expect(cable(session).tempNormalC).toBe(90);
    must(session, { command: "undo" } as CommandRequest);
    expect(cable(session).tempNormalC).toBe(75);
  });

  it("stays through the cable table", () => {
    const session = limited(THHN, "75");
    const plan = commandsForWrites("cables", "C1", { cableSize: "6 AWG" }, { bankId: "DB", conduits: [], circuits: circuits(session), conduitIds: ["D1"], units: "us" });
    if (!plan.ok) throw new Error(plan.message);
    must(session, { command: "batch", commands: plan.commands } as CommandRequest);
    expect(cable(session)).toMatchObject({ libraryId: "SW-10000-6", tempNormalC: 75 });
  });

  it("does not raise the limit of the new cable, and an untouched limit follows the cable", () => {
    const high = limited(MV40, "100");
    swap(high, LV);
    expect(cable(high).tempNormalC).toBe(90);
    const plain = project();
    add(plain, "D1", LV);
    swap(plain, MV40);
    expect(cable(plain).tempNormalC).toBe(105);
    swap(plain, LV);
    expect(cable(plain).tempNormalC).toBe(90);
  });

  it("keeps an emergency limit in the same way", () => {
    const session = project();
    add(session, "D1", LV);
    must(session, { command: "circuit.update", id: "C1", cableValues: { tempEmergC: "105" } });
    swap(session, "SW-10006-600");
    expect(cable(session)).toMatchObject({ tempNormalC: 90, tempEmergC: 105, tempEmergSource: "user" });
  });
});

describe("values that go with a cable", () => {
  it("replaces accepted offers by those of the new cable", () => {
    const now = carryValues(row(MV40), row(MV350), { insulationRho: "500 Ccm/W", jacketRho: "", shieldRdc20: "369 uOhm/ft" }, "us");
    expect(now).toEqual(offeredText(row(MV350), "us"));
    expect(now.shieldRdc20).toBe("321");
  });

  it("drops a typed shield resistance, and a typed resistivity only for another material", () => {
    const held = { insulationRho: "450", jacketRho: "", shieldRdc20: "1000" };
    expect(carryValues(row(MV40), row(MV350), held, "us")).toEqual({ insulationRho: "450", jacketRho: "", shieldRdc20: "" });
    expect(carryValues(row(MV40), row(LV), held, "us").insulationRho).toBe("");
    expect(carryValues(row(MV40), row(MV40), held, "us")).toBe(held);
  });

  it("works in SI", () => {
    const si = offeredText(row(MV40), "si");
    expect(carryValues(row(MV40), row(MV350), { ...si, insulationRho: "500 Ccm/W" }, "si")).toEqual(offeredText(row(MV350), "si"));
  });

  it("holds in the cable table, which refuses rather than keep a wrong shield value", () => {
    const session = project();
    add(session, "D1", MV40);
    const plan = () => commandsForWrites("cables", "C1", { libraryId: MV350 }, { bankId: "DB", conduits: [], circuits: circuits(session), conduitIds: ["D1"], units: "us" });
    expect(plan()).toMatchObject({ ok: true, commands: [{ cableRow: { id: MV350, insulationRho: expect.stringMatching(/^500/), shieldRdc20: "321" } }] });
    must(session, { command: "circuit.update", id: "C1", cableValues: { shieldRdc20: "1000" } });
    expect(plan()).toMatchObject({ ok: false, message: expect.stringContaining("shield resistance of its own") });
  });
});

describe("copies of a circuit in several conduits", () => {
  it("copies whole sets, one conduit each, as often as asked", () => {
    const session = project();
    add(session, "D1", LV, { sets: 3, neutral: { currentCarrying: false }, grounds: [{ count: 1, size: "4/0 AWG", material: "Cu", bare: true }] });
    must(session, { command: "circuit.spread", id: "C1", conduitIds: ["D1", "D2", "D7"] });
    must(session, { command: "circuit.copy", id: "C1", conduitIds: ["D3", "D4", "D9", "D5", "D6", "D11"] });
    const all = circuits(session);
    expect(all.map((item) => item.id)).toEqual(["C1", "C2", "C3"]);
    expect(all.every(setsApart)).toBe(true);
    const at = (i: number, id: string) => circuitPlaces(all[i]!).filter((place) => place.conduitId === id).map((place) => `${place.phase}${place.set ?? ""}`).sort();
    expect(at(1, "D9")).toEqual(at(0, "D7"));
    expect(at(2, "D5")).toEqual(at(0, "D1"));
    expect(run(session, { command: "calc.run" }).errors).toEqual([]);
  });

  it("asks for as many conduits as the circuit uses, and keeps the steel rule for split phases", () => {
    const session = project();
    add(session, "D1", LV, { sets: 2 });
    must(session, { command: "circuit.spread", id: "C1", conduitIds: ["D1", "D2"] });
    for (const conduitIds of [["D3"], ["D3", "D3"], ["D3", "D4", "D5"]]) expect(run(session, { command: "circuit.copy", id: "C1", conduitIds }).errors[0]).toMatchObject({ code: "CONDUIT" });
    const split = project();
    add(split, "D1", LV);
    must(split, { command: "circuit.move", id: "C1", phase: "B", conduitId: "D2" });
    must(split, { command: "conduit.update", id: "D4", conduit: { typeId: "rgs-5" } });
    must(split, { command: "circuit.copy", id: "C1", conduitIds: ["D5", "D6"] });
    expect(circuitPlaces(circuits(split)[1]!).map((place) => place.conduitId)).toEqual(["D5", "D6", "D5"]);
    expect(run(split, { command: "circuit.copy", id: "C1", conduitIds: ["D3", "D4"] }).errors[0]).toMatchObject({ code: "SPLIT_METALLIC" });
  });
});

describe("messages", () => {
  it("tells that mode B does not hold fixed loads to their limits", () => {
    const session = project();
    add(session, "D1", LV);
    add(session, "D2", THHN, { role: "fixed-current", currentA: 60 });
    const codes = () => run(session, { command: "calc.run" }).result!.warnings.map((issue) => issue.code);
    expect(codes().filter((code) => code === "MODE_B_FIXED_LOAD")).toHaveLength(1);
    must(session, { command: "load.set", id: "C2", circuit: { currentA: 5 } });
    expect(codes()).not.toContain("MODE_B_FIXED_LOAD");
  });

  it("clears the steel conduit warning in a shared conduit once the arrangement is chosen, and can be set back", () => {
    const session = project(2, "rgs-5");
    add(session, "D1", LV);
    add(session, "D1", LV, { arrangement: "cradled" });
    const warned = () => run(session, { command: "calc.run" }).result!.warnings.some((issue) => issue.code === "STEEL_ARRANGEMENT");
    expect(warned()).toBe(true);
    must(session, { command: "circuit.update", id: "C1", circuit: { arrangement: "cradled" } });
    expect(warned()).toBe(false);
    must(session, { command: "circuit.update", id: "C1", circuit: { arrangement: "" } });
    expect(circuits(session)[0]!.arrangement).toBeUndefined();
    expect(warned()).toBe(true);
  });

  it("puts one line for the same note on many cables", () => {
    expect(groupFlags(["a", "b"].map((where) => ({ where, quantity: "yse", reason: "In-house." })))).toEqual(["yse. In-house. At: a, b."]);
  });
});

describe("conduit names on the drawing", () => {
  it("do not overlap in a wide bank, and stay on one line where there is room", () => {
    const session = project(6);
    add(session, "D1", LV, { sets: 6 });
    must(session, { command: "circuit.spread", id: "C1", conduitIds: ["D1", "D2", "D3", "D4", "D5", "D6"] });
    const { conduits } = bankLayout(session.document!.raw, "DB")!;
    const wide = nameTags(conduits, 54 * 0.03);
    expect(wide.lines.D2).toEqual(["D2", "C1 (set 2)"]);
    expect(wide.lines.D9).toEqual(["D9"]);
    expect("C1 (set 2)".length * 0.64 * wide.size).toBeLessThanOrEqual(8.5);
    const small = nameTags(conduits, 0.6);
    expect(small.lines.D2).toEqual(["D2 · C1 (set 2)"]);
    expect(small.size).toBe(0.6);
  });
});
