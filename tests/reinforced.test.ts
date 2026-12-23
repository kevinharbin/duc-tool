// SPDX-License-Identifier: GPL-3.0-only
/** Reinforced variant and drawing-only items. Issue 30. Every bank here is made up: EXAMPLE DATA. */
import { describe, expect, it } from "vitest";
import "../src/commands/register-cables.ts";
import { createSession, executeCommand, type CommandRequest, type Session } from "../src/commands/dispatch.ts";
import { deriveReinforced, edgeDistanceM, readReinforced, reinforcedSolverBank } from "../src/engine/reinforced.ts";
import { M_PER_IN } from "../src/engine/units.ts";
import { parseProject } from "../src/schema/parse.ts";
import { bankLayout, type Raw } from "../src/schema/layout.ts";

const LV = { id: "SW-10000-500", insulationRho: "350" };
const PVC5 = { typeId: "sch40-pvc-5", wallRho: "480" };

function start(): Session {
  const session = createSession();
  must(session, { command: "project.create" });
  must(session, { command: "bank.create", name: "B", envelope: { width: "30", height: "24", topDepth: "36" } });
  must(session, { command: "conduit.add", conduit: { ...PVC5, x: "8", y: "8" } });
  must(session, { command: "conduit.add", conduit: { ...PVC5, x: "16", y: "8" } });
  must(session, { command: "circuit.add", conduitId: "D1", cableRow: LV });
  must(session, { command: "batch", commands: [
    { command: "document.set", path: "banks[0].ambientEarthC", value: 20 },
    { command: "document.set", path: "banks[0].earthRho", value: "90 Ccm/W" },
    { command: "document.set", path: "banks[0].concreteRho", value: "55 Ccm/W" },
  ] });
  return session;
}

function must(session: Session, request: CommandRequest) {
  const done = executeCommand(session, request);
  expect(done.ok || done.changes, JSON.stringify(done.errors)).toBeTruthy();
  expect(done.errors.filter((issue) => !issue.path?.startsWith("banks[") && issue.code !== "DUCT_CONTENTS"), JSON.stringify(done.errors)).toEqual([]);
  return done;
}

const bankOf = (session: Session) => (session.document!.raw as { banks: Raw[] }).banks[0]!;
const run = (session: Session) => executeCommand(session, { command: "calc.run", bankId: "B" });
const parsed = (session: Session) => parseProject(session.document!.raw).banks[0]!;

describe("reinforced geometry", () => {
  it("defaults to 5.125 in per side and 6.25 in with #6 and 4 in cover", () => {
    const session = start();
    must(session, { command: "bank.update", bank: { reinforced: true } });
    const layout = bankLayout(session.document!.raw, "B")!;
    const settings = readReinforced(bankOf(session), "us", layout.envelope!.topDepthM)!;
    expect(edgeDistanceM(settings) / M_PER_IN).toBeCloseTo(5.125, 6);
    const derived = deriveReinforced(layout.conduits, settings)!;
    const left = Math.min(...layout.conduits.map((c) => c.xM - c.outerDiameterM / 2));
    expect((derived.conduits[0]!.xM - derived.conduits[0]!.outerDiameterM / 2) / M_PER_IN).toBeCloseTo(5.125, 4);
    expect(left).toBeGreaterThan(0);
    expect(derived.envelope.topDepthM / M_PER_IN).toBeCloseTo(36, 6);
    expect(derived.bars.length).toBeGreaterThanOrEqual(4);
    expect(derived.bars.some((bar) => Math.abs(bar.xM - derived.cage.x0M) < 1e-9 && Math.abs(bar.yM - derived.cage.y0M) < 1e-9)).toBe(true);

    must(session, { command: "bank.update", bank: { reinforced: { barSize: "#6", cover: "4" } } });
    const next = readReinforced(bankOf(session), "us", 36 * M_PER_IN)!;
    expect(next.barDiameterM / M_PER_IN).toBeCloseTo(0.75, 6);
    expect(edgeDistanceM(next) / M_PER_IN).toBeCloseTo(6.25, 6);
  });

  it("places conduits deeper than Basic by the extra top concrete", () => {
    const session = start();
    must(session, { command: "geometry.fitCover" });
    must(session, { command: "bank.update", bank: { reinforced: true } });
    const basic = parsed(session);
    const reinforced = reinforcedSolverBank(basic, bankOf(session), "us")!;
    const basicDepth = basic.envelope!.topDepthM + basic.conduits[0]!.yM;
    const reinforcedDepth = reinforced.envelope!.topDepthM + reinforced.conduits[0]!.yM;
    expect((reinforcedDepth - basicDepth) / M_PER_IN).toBeCloseTo(2.125, 3);
    expect(reinforced.envelope!.widthM).toBeGreaterThan(basic.envelope!.widthM);
  });
});

describe("drawing-only items and the solver", () => {
  it("leaves solver input unchanged apart from the reinforced envelope and depths", () => {
    const session = start();
    must(session, { command: "bank.update", bank: { reinforced: true } });
    const before = parsed(session);
    const beforeReinforced = reinforcedSolverBank(before, bankOf(session), "us")!;
    const beforeRun = run(session);
    expect(beforeRun.ok).toBe(true);
    expect(beforeRun.reinforcedResult?.ok).toBe(true);

    must(session, { command: "bareGround.add", ground: { size: "4/0", material: "Cu", x: "15", y: "2" } });
    must(session, { command: "bank.update", bank: { warningTape: { shown: true, depth: "6" }, drawingNotes: "EXAMPLE DATA: 4000 psi concrete" } });
    const after = parsed(session);
    expect(after).toEqual(before);
    const afterReinforced = reinforcedSolverBank(after, bankOf(session), "us")!;
    expect(afterReinforced).toEqual(beforeReinforced);

    const hidden = bankLayout(session.document!.raw, "B", "reinforced")!;
    expect(hidden.bars!.length).toBeGreaterThan(0);
    const afterRun = run(session);
    expect(afterRun.result!.normal!.circuits[0]!.currentA).toBe(beforeRun.result!.normal!.circuits[0]!.currentA);
    expect(afterRun.reinforcedResult!.normal!.circuits[0]!.currentA).toBe(beforeRun.reinforcedResult!.normal!.circuits[0]!.currentA);
    expect(afterRun.reinforcedResult!.normal!.circuits[0]!.currentA).not.toBe(afterRun.result!.normal!.circuits[0]!.currentA);

    must(session, { command: "bareGround.delete", id: "G1" });
    must(session, { command: "bank.update", bank: { warningTape: false, drawingNotes: "" } });
    const restored = run(session);
    expect(restored.result!.normal!.circuits[0]!.currentA).toBe(beforeRun.result!.normal!.circuits[0]!.currentA);
    expect(restored.reinforcedResult!.inputHash).toBe(beforeRun.reinforcedResult!.inputHash);
  });
});

describe("reinforced checks", () => {
  it("gives no warnings at the defaults", () => {
    const session = start();
    must(session, { command: "bank.update", bank: { reinforced: true } });
    const checked = executeCommand(session, { command: "validate", bankId: "B" });
    expect(checked.warnings.filter((issue) => issue.code.startsWith("REINFORCED_"))).toEqual([]);
    expect(checked.errors.filter((issue) => issue.code.startsWith("REBAR_"))).toEqual([]);
  });

  it("warns below the minimums, uses edited minimums, and blocks overlap while still saving", () => {
    const session = start();
    must(session, { command: "bank.update", bank: { reinforced: true } });
    must(session, { command: "bank.update", bank: { reinforced: { clear: "1.4", enabled: true } } });
    let checked = executeCommand(session, { command: "validate", bankId: "B" });
    expect(checked.ok).toBe(true);
    expect(checked.warnings.some((issue) => issue.code === "REINFORCED_CLEAR" && /1\.400 in/.test(issue.message) && /D1|R\d/.test(issue.message))).toBe(true);

    must(session, { command: "bank.update", bank: { reinforced: { clear: "1.5", cover: "2.9", enabled: true } } });
    checked = executeCommand(session, { command: "calc.run", bankId: "B" });
    expect(checked.ok).toBe(true);
    expect(checked.warnings.some((issue) => issue.code === "REINFORCED_COVER" && /2\.900 in/.test(issue.message) && /R\d/.test(issue.message))).toBe(true);

    must(session, { command: "bank.update", bank: { reinforced: { cover: "3", topDepth: "35", enabled: true } } });
    checked = executeCommand(session, { command: "validate", bankId: "B" });
    expect(checked.warnings.some((issue) => issue.code === "REINFORCED_DEPTH" && /35\.000 in/.test(issue.message))).toBe(true);

    must(session, { command: "bank.update", bank: { reinforced: { topDepth: "36", minClear: "1.3", clear: "1.4", enabled: true } } });
    checked = executeCommand(session, { command: "validate", bankId: "B" });
    expect(checked.warnings.filter((issue) => issue.code === "REINFORCED_CLEAR")).toEqual([]);

    must(session, { command: "bank.update", bank: { reinforced: { minClear: "1.5", clear: "-0.2", enabled: true } } });
    const blocked = run(session);
    expect(blocked.ok).toBe(false);
    expect(blocked.errors.some((issue) => issue.code === "REBAR_OVERLAP" && /R\d/.test(issue.message) && /D\d/.test(issue.message))).toBe(true);
    expect(executeCommand(session, { command: "project.save" }).ok).toBe(true);

    must(session, { command: "bank.update", bank: { reinforced: { clear: "1.5", cover: "-0.1", enabled: true } } });
    const outside = run(session);
    expect(outside.ok).toBe(false);
    expect(outside.errors.some((issue) => issue.code === "REBAR_OUTSIDE_CONCRETE")).toBe(true);
    expect(executeCommand(session, { command: "project.save" }).ok).toBe(true);
  });
});

describe("bare ground checks and export", () => {
  it("flags overlap and outside concrete, and draws the reinforced cage", () => {
    const session = start();
    must(session, { command: "bank.update", bank: { reinforced: true } });
    must(session, { command: "bareGround.add", ground: { x: "8", y: "8" } });
    const overlap = run(session);
    expect(overlap.ok).toBe(false);
    expect(overlap.errors.some((issue) => issue.code === "BARE_GROUND_OVERLAP")).toBe(true);

    must(session, { command: "bareGround.update", id: "G1", ground: { x: "-2", y: "2" } });
    const outside = run(session);
    expect(outside.errors.some((issue) => issue.code === "BARE_GROUND_OUTSIDE")).toBe(true);
    expect(executeCommand(session, { command: "project.save" }).ok).toBe(true);

    must(session, { command: "bareGround.update", id: "G1", ground: { x: "15", y: "2" } });
    const placed = executeCommand(session, { command: "bareGround.add", ground: { size: "4/0", material: "Cu" } });
    expect(placed.ok).toBe(true);
    expect(run(session).ok).toBe(true);
    must(session, { command: "bareGround.delete", id: "G2" });
    must(session, { command: "bank.update", bank: { warningTape: true, drawingNotes: "backfill as specified" } });
    const drawn = executeCommand(session, { command: "drawing.export", format: "svg" });
    expect(drawn.ok).toBe(true);
    expect(drawn.drawing!.svg).toContain("Reinforced");
    expect(drawn.drawing!.svg).toContain("data-bar=");
    expect(drawn.drawing!.svg).toContain("data-bare-ground=");
    expect(drawn.drawing!.svg).toContain("data-warning-tape=");
    expect(drawn.drawing!.svg).toContain("backfill as specified");
  });
});
