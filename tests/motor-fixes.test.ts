// SPDX-License-Identifier: GPL-3.0-only
/** The pain points of a motor and lighting duct bank, 2026-12-24. */
import { describe, expect, it } from "vitest";
import "../src/commands/register-cables.ts";
import { createSession, executeCommand, type CommandRequest, type Session } from "../src/commands/dispatch.ts";
import { bankSvg } from "../src/drawing/bank-svg.ts";
import { nameTags } from "../src/drawing/result-tags.ts";
import { bankLayout, rawBanks, rawList, type Raw } from "../src/schema/layout.ts";
import { inputHash } from "../src/commands/results-cache.ts";
import { circuitPlaces, oneSetEach } from "../src/schema/split.ts";

const run = (session: Session, request: CommandRequest) => executeCommand(session, request);
function must(session: Session, request: CommandRequest) {
  const done = run(session, request);
  if (done.errors.length && !done.changes) throw new Error(done.errors[0]!.message);
  return done;
}
const circuit = (session: Session, i = 0) => rawList(rawBanks(session.document!.raw)[0]!.bank.circuits)[i]!;
const conduit = (session: Session, id: string) => bankLayout(session.document!.raw, "B")!.conduits.find((item) => item.id === id)!;
function bank(): Session {
  const session = createSession();
  must(session, { command: "project.create", project: { name: "Motors", units: "us" } } as CommandRequest);
  must(session, { command: "bank.create", name: "B", envelope: { width: "24", height: "19", topDepth: "36" } });
  must(session, { command: "soil.set", soil: { earthRho: "90", concreteRho: "85", ambientEarthC: "20" } });
  must(session, { command: "geometry.set", array: { rows: 2, columns: 3, typeId: "sch40-pvc-2", spacer: { vendor: "ABB/Carlon", separation: 3 }, fitEnvelope: true } } as CommandRequest);
  return session;
}
const add = (session: Session, conduitId: string, id = "SW-10006-8", extra: Raw = {}) => must(session, { command: "circuit.add", conduitId, cableRow: { id, insulationRho: "350" }, circuit: extra });
const limitTo = (session: Session, value: unknown) => run(session, { command: "bank.update", bank: { terminationLimitC: value } });
const normal = (session: Session) => run(session, { command: "calc.run" }).result!.normal!;
const codes = (session: Session) => normal(session).warnings.map((issue) => issue.code);

describe("the termination limit of a bank", () => {
  it("caps every low-voltage cable, present and future, and a lower limit still counts", () => {
    const session = bank();
    add(session, "D1");
    expect(normal(session).circuits[0]!.temperatureC).toBeCloseTo(90, 0);
    must(session, { command: "bank.update", bank: { terminationLimitC: "75 °C" } });
    add(session, "D2");
    must(session, { command: "circuit.update", id: "C2", cableValues: { tempNormalC: "60" } });
    expect(normal(session).circuits.map((item) => Math.round(item.temperatureC!))).toEqual([75, 60]);
    expect((circuit(session).cable as Raw).tempNormalC).toBe(90);
    expect(normal(session).assumptions.filter((line) => /termination limit of the bank/.test(line))).toHaveLength(1);
    limitTo(session, "");
    expect(rawBanks(session.document!.raw)[0]!.bank.terminationLimitC).toBeUndefined();
    for (const bad of ["warm", 0, -5]) expect(limitTo(session, bad).errors[0]).toMatchObject({ code: "NUMBER" });
  });

  it("gives the rating that a limit on the circuit gives", () => {
    const [one, two] = [bank(), bank()];
    for (const session of [one, two]) add(session, "D1", "SW-10006-3");
    limitTo(one, 75);
    must(two, { command: "circuit.update", id: "C1", cableValues: { tempNormalC: "75" } });
    expect(normal(one).circuits[0]!.currentA).toBeCloseTo(normal(two).circuits[0]!.currentA!, 6);
  });

  it("leaves medium-voltage cable alone, and warns until it is entered", () => {
    const session = bank();
    must(session, { command: "circuit.add", conduitId: "D1", cableRow: { id: "SW-46304-4_0-550505", insulationRho: "500", shieldRdc20: "369" } });
    expect(codes(session)).not.toContain("TERMINATION_LIMIT");
    add(session, "D2");
    expect(normal(session).warnings.filter((issue) => issue.code === "TERMINATION_LIMIT").map((issue) => issue.message)).toEqual([expect.stringMatching(/^Circuit C2: rated above 75 °C/)]);
    limitTo(session, 75);
    expect(codes(session)).not.toContain("TERMINATION_LIMIT");
    expect(normal(session).circuits.map((item) => Math.round(item.temperatureC!))).toEqual([105, 75]);
    limitTo(session, 90);
    expect(codes(session)).not.toContain("TERMINATION_LIMIT");
  });

  it("knows a file from before the class was kept by its shield", () => {
    const session = bank();
    add(session, "D1");
    const old = structuredClone(session.document!.raw) as Raw;
    delete (rawList(rawBanks(old)[0]!.bank.circuits)[0]!.cable as Raw).voltageClass;
    const again = createSession();
    must(again, { command: "project.open", project: old });
    limitTo(again, 75);
    expect(Math.round(normal(again).circuits[0]!.temperatureC!)).toBe(75);
  });
});

describe("single-phase circuits", () => {
  const lighting = (session: Session) => must(session, { command: "circuit.update", id: "C1", circuit: { phases: 1, neutral: { currentCarrying: true, currentFraction: 1 } } });

  it("have a line and a loaded neutral, and run cooler than three phases at the same current", () => {
    const session = bank();
    add(session, "D1", "SW-10005-12", { currentA: 16 });
    must(session, { command: "bank.update", bank: { solveMode: "C" } });
    const three = normal(session).circuits[0]!.temperatureC!;
    lighting(session);
    const result = normal(session);
    expect(circuitPlaces(circuit(session)).map((place) => place.phase)).toEqual(["A", "N"]);
    expect(result.conductors.map((item) => [item.kind, item.currentA])).toEqual([["phase", 16], ["neutral", 16]]);
    expect(result.circuits[0]!.temperatureC).toBeLessThan(three);
    expect(result.assumptions.join()).toMatch(/line to neutral. The neutral is a loaded conductor/);
    // Two cables lie in the duct, as in a line-to-line circuit.
    expect(result.conduits.find((item) => item.id === "D1")!.cableCountForGap).toBe(2);
    must(session, { command: "circuit.update", id: "C1", circuit: { phases: 2, neutral: null } });
    expect(normal(session).circuits[0]!.temperatureC).toBeCloseTo(result.circuits[0]!.temperatureC!, 1);
    must(session, { command: "circuit.update", id: "C1", circuit: { phases: 3 } });
    expect(normal(session).circuits[0]!.temperatureC).toBeCloseTo(three, 6);
  });

  it("can be added as such, the same as when changed afterwards", () => {
    const [direct, later] = [bank(), bank()];
    add(direct, "D1", "SW-10005-12", { phases: 1, neutral: { currentCarrying: true, currentFraction: 1 } });
    add(later, "D1", "SW-10005-12");
    lighting(later);
    expect(circuit(direct)).toEqual(circuit(later));
    add(direct, "D2", "SW-10005-12", { phases: 2 });
    expect(circuitPlaces(circuit(direct, 1)).map((place) => place.phase)).toEqual(["A", "B"]);
  });

  it("can be chosen after the sets were spread out", () => {
    const session = bank();
    add(session, "D1", "SW-10006-8", { sets: 2 });
    must(session, { command: "circuit.spread", id: "C1" });
    lighting(session);
    expect(oneSetEach(circuit(session))).toBe(true);
    expect(circuitPlaces(circuit(session)).map((place) => `${place.phase}${place.set} ${place.conduitId}`)).toEqual(["A1 D1", "A2 D2", "N1 D1", "N2 D2"]);
    expect(run(session, { command: "calc.run" }).errors).toEqual([]);
  });
});

describe("a conduit that is kept for something", () => {
  const reserve = (session: Session, id: string, purpose: string) => run(session, { command: "conduit.update", id, conduit: { purpose } });

  it("says so on the drawing while it is empty", () => {
    const session = bank();
    reserve(session, "D3", " Spare, fiber ");
    const tags = () => nameTags(bankLayout(session.document!.raw, "B")!.conduits, 0.5).lines;
    expect(tags().D3!.join(" ")).toContain("Spare, fiber");
    expect(tags().D6!.join(" ")).toBe("D6");
    add(session, "D3");
    expect(tags().D3!.join(" ")).not.toContain("fiber");
    expect(conduit(session, "D3").hints).toContain("Conduit D3 is reserved for Spare, fiber, but it holds C1.");
    reserve(session, "D3", "");
    expect(conduit(session, "D3").purpose).toBeUndefined();
    expect(reserve(session, "D3", "x".repeat(25)).errors[0]).toMatchObject({ code: "PURPOSE" });
  });

  it("is not taken by new sets", () => {
    const session = bank();
    reserve(session, "D2", "Fiber");
    add(session, "D1", "SW-10006-8", { sets: 2 });
    must(session, { command: "circuit.spread", id: "C1" });
    must(session, { command: "circuit.update", id: "C1", circuit: { sets: 5 } });
    expect([...new Set(circuitPlaces(circuit(session)).map((place) => place.conduitId))]).toEqual(["D1", "D3", "D4", "D5", "D6"]);
    expect(run(session, { command: "circuit.update", id: "C1", circuit: { sets: 6 } }).errors[0]!.message).toContain("Add 1 conduit first");
  });
});

describe("the report and the exports", () => {
  it("say what was assumed, what is reserved, and count the air-gap note apart from the warnings", () => {
    const session = bank();
    add(session, "D1");
    must(session, { command: "circuit.update", id: "C1", circuit: { phases: 1, neutral: { currentCarrying: true, currentFraction: 1 } } });
    limitTo(session, 75);
    run(session, { command: "calc.run" });
    const hash = () => inputHash(session.document!.raw, rawBanks(session.document!.raw)[0]!.bank);
    const before = hash();
    must(session, { command: "conduit.update", id: "D3", conduit: { purpose: "Fiber <1>" } });
    expect(hash()).toBe(before);
    const html = must(session, { command: "report.export", bankId: "B" }).report!.html;
    expect(html).toContain("Empty, reserved for Fiber &lt;1&gt;");
    expect(html).toContain("the termination limit of the bank [NEC 110.14(C)]");
    expect(html).toContain("single-phase, line to neutral");
    expect(html).toMatch(/1 note on accuracy/);
    expect(html).toContain("There is nothing to correct.");
    limitTo(session, 60);
    expect(hash()).not.toBe(before);
    expect(bankSvg(bankLayout(session.document!.raw, "B")!, "us", "Motors")!.svg).toContain("Fiber &lt;1&gt;");
  });
});
