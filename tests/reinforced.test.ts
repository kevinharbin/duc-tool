// SPDX-License-Identifier: GPL-3.0-only
/** Reinforced variant and drawing-only items. Issue 30. Every bank here is made up: EXAMPLE DATA. */
import { describe, expect, it } from "vitest";
import "../src/commands/register-cables.ts";
import { createSession, executeCommand, type CommandRequest, type Session } from "../src/commands/dispatch.ts";
import { deriveReinforced, edgeDistanceM, readReinforced, readWarningTape, reinforcedSolverBank, specLength } from "../src/engine/reinforced.ts";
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

  it("follows the bank top depth until an override is set", () => {
    const session = start();
    must(session, { command: "bank.update", bank: { reinforced: true } });
    expect((bankOf(session).reinforced as Raw).topDepth).toBeUndefined();
    const before = run(session);
    expect(before.ok).toBe(true);
    const beforeDepth = reinforcedSolverBank(parsed(session), bankOf(session), "us")!;

    must(session, { command: "geometry.set", envelope: { topDepth: "48" } });
    const followed = readReinforced(bankOf(session), "us", 48 * M_PER_IN)!;
    expect(followed.topDepthM / M_PER_IN).toBeCloseTo(48, 6);
    const afterLayout = bankLayout(session.document!.raw, "B", "reinforced")!;
    expect(afterLayout.envelope!.topDepthM / M_PER_IN).toBeCloseTo(48, 6);
    const afterBank = reinforcedSolverBank(parsed(session), bankOf(session), "us")!;
    expect(afterBank.envelope!.topDepthM / M_PER_IN).toBeCloseTo(48, 6);
    expect(afterBank.conduits[0]!.yM).toBeCloseTo(beforeDepth.conduits[0]!.yM, 9);
    const after = run(session);
    expect(after.ok).toBe(true);
    expect(after.reinforcedResult!.normal!.circuits[0]!.currentA).not.toBe(before.reinforcedResult!.normal!.circuits[0]!.currentA);

    must(session, { command: "geometry.set", envelope: { topDepth: "30" } });
    const shallow = executeCommand(session, { command: "validate", bankId: "B" });
    expect(shallow.warnings.some((issue) => issue.code === "REINFORCED_DEPTH" && /30\.000 in/.test(issue.message))).toBe(true);
    expect(readReinforced(bankOf(session), "us", 30 * M_PER_IN)!.topDepthM / M_PER_IN).toBeCloseTo(30, 6);

    must(session, { command: "bank.update", bank: { reinforced: { topDepth: "42", enabled: true } } });
    must(session, { command: "geometry.set", envelope: { topDepth: "40" } });
    expect((bankOf(session).reinforced as Raw).topDepth).toBe("42 in");
    expect(readReinforced(bankOf(session), "us", 40 * M_PER_IN)!.topDepthM / M_PER_IN).toBeCloseTo(42, 6);
    expect(bankLayout(session.document!.raw, "B", "reinforced")!.envelope!.topDepthM / M_PER_IN).toBeCloseTo(42, 6);

    must(session, { command: "bank.update", bank: { reinforced: { topDepth: "", enabled: true } } });
    expect((bankOf(session).reinforced as Raw).topDepth).toBeUndefined();
    expect(readReinforced(bankOf(session), "us", 40 * M_PER_IN)!.topDepthM / M_PER_IN).toBeCloseTo(40, 6);
  });

  it("moves Reinforced from 30 in to 48 in with the bank top depth", () => {
    const session = start();
    must(session, { command: "geometry.set", envelope: { topDepth: "30" } });
    must(session, { command: "bank.update", bank: { reinforced: true } });
    expect((bankOf(session).reinforced as Raw).topDepth).toBeUndefined();
    expect(readReinforced(bankOf(session), "us", 30 * M_PER_IN)!.topDepthM / M_PER_IN).toBeCloseTo(30, 6);
    expect(bankLayout(session.document!.raw, "B", "reinforced")!.envelope!.topDepthM / M_PER_IN).toBeCloseTo(30, 6);
    const shallow = executeCommand(session, { command: "validate", bankId: "B" });
    expect(shallow.warnings.some((issue) => issue.code === "REINFORCED_DEPTH" && /30\.000 in/.test(issue.message))).toBe(true);

    must(session, { command: "geometry.set", envelope: { topDepth: "48" } });
    expect(readReinforced(bankOf(session), "us", 48 * M_PER_IN)!.topDepthM / M_PER_IN).toBeCloseTo(48, 6);
    expect(bankLayout(session.document!.raw, "B", "reinforced")!.envelope!.topDepthM / M_PER_IN).toBeCloseTo(48, 6);
    expect(reinforcedSolverBank(parsed(session), bankOf(session), "us")!.envelope!.topDepthM / M_PER_IN).toBeCloseTo(48, 6);
    const deep = executeCommand(session, { command: "validate", bankId: "B" });
    expect(deep.warnings.filter((issue) => issue.code === "REINFORCED_DEPTH")).toEqual([]);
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
    assertSvgXml(drawn.drawing!.svg);
  });

  it("exports valid SVG XML with warning tape, bare ground, rebar and notes", () => {
    const session = start();
    must(session, { command: "bank.update", bank: { reinforced: true, warningTape: true, drawingNotes: "4000 psi concrete" } });
    must(session, { command: "bareGround.add", ground: { size: "4/0", material: "Cu" } });
    const drawn = executeCommand(session, { command: "drawing.export", format: "svg" });
    expect(drawn.ok).toBe(true);
    expect(drawn.drawing!.svg).toContain("data-warning-tape=");
    expect(drawn.drawing!.svg).toContain("data-bare-ground=");
    expect(drawn.drawing!.svg).toContain("data-bar=");
    expect(drawn.drawing!.svg).toContain("4000 psi concrete");
    assertSvgXml(drawn.drawing!.svg);
    const tape = drawn.drawing!.svg.split("\n").find((line) => line.includes("data-warning-tape=")) ?? "";
    expect(tape.match(/\sstroke=/g)?.length).toBe(1);
    assertLabelsInside(drawn.drawing!.svg);
  });
});

describe("bare ground placement and spacing", () => {
  it("flags a bare ground outside or crossing the Basic and Reinforced concrete", () => {
    const session = start();
    must(session, { command: "bareGround.add", ground: { size: "4/0", material: "Cu", x: "-1", y: "2" } });
    const basic = executeCommand(session, { command: "validate", bankId: "B" });
    expect(basic.ok).toBe(false);
    expect(basic.errors.some((issue) => issue.code === "BARE_GROUND_OUTSIDE" && /G1/.test(issue.message))).toBe(true);
    expect(executeCommand(session, { command: "calc.run", bankId: "B" }).errors.some((issue) => issue.code === "BARE_GROUND_OUTSIDE")).toBe(true);

    must(session, { command: "bareGround.update", id: "G1", ground: { x: "0.1", y: "2" } });
    const crossing = executeCommand(session, { command: "validate", bankId: "B" });
    expect(crossing.errors.some((issue) => issue.code === "BARE_GROUND_OUTSIDE" && /crosses|outside/.test(issue.message))).toBe(true);

    must(session, { command: "bank.update", bank: { reinforced: true } });
    must(session, { command: "bareGround.update", id: "G1", ground: { x: "-1", y: "2" } });
    const reinforced = executeCommand(session, { command: "validate", bankId: "B" });
    expect(reinforced.ok).toBe(false);
    expect(reinforced.errors.some((issue) => issue.code === "BARE_GROUND_OUTSIDE" && /G1/.test(issue.message))).toBe(true);
  });

  it("places a second default bare ground away from the first", () => {
    const session = start();
    must(session, { command: "bank.update", bank: { reinforced: true } });
    must(session, { command: "bareGround.add", ground: { size: "4/0", material: "Cu" } });
    must(session, { command: "bareGround.add", ground: { size: "4/0", material: "Cu" } });
    const grounds = bankOf(session).bareGrounds as Raw[];
    expect(grounds).toHaveLength(2);
    expect(`${grounds[0]!.x}|${grounds[0]!.y}`).not.toBe(`${grounds[1]!.x}|${grounds[1]!.y}`);
    const checked = executeCommand(session, { command: "validate", bankId: "B" });
    expect(checked.errors.filter((issue) => issue.code === "BARE_GROUND_OVERLAP" || issue.code === "BARE_GROUND_OUTSIDE")).toEqual([]);
    expect(run(session).ok).toBe(true);
  });

  it("refuses bar spacing that is zero, negative or under 2 in", () => {
    const session = start();
    must(session, { command: "bank.update", bank: { reinforced: true } });
    for (const spacing of ["0", "-1", "0.5", "1.9"]) {
      const done = executeCommand(session, { command: "bank.update", bank: { reinforced: { spacing, enabled: true } } });
      expect(done.ok).toBe(false);
      expect(done.errors[0]!.code).toBe("SPACING");
    }
    expect((bankOf(session).reinforced as Raw).spacing).toBe("12 in");
    must(session, { command: "bank.update", bank: { reinforced: { spacing: "2", enabled: true } } });
    expect((bankOf(session).reinforced as Raw).spacing).toBe("2 in");
  });
});

describe("SI defaults", () => {
  function startSi(): Session {
    const session = createSession();
    must(session, { command: "project.create", units: "si" });
    must(session, { command: "bank.create", name: "B", envelope: { width: "762", height: "609.6", topDepth: "914.4" } });
    must(session, { command: "conduit.add", conduit: { typeId: "sch40-pvc-5", wallRho: "480 Ccm/W", x: "203.2", y: "203.2" } });
    must(session, { command: "conduit.add", conduit: { typeId: "sch40-pvc-5", wallRho: "480 Ccm/W", x: "406.4", y: "203.2" } });
    must(session, { command: "circuit.add", conduitId: "D1", cableRow: LV });
    must(session, { command: "batch", commands: [
      { command: "document.set", path: "banks[0].ambientEarthC", value: 20 },
      { command: "document.set", path: "banks[0].earthRho", value: "0.9 K·m/W" },
      { command: "document.set", path: "banks[0].concreteRho", value: "0.55 K·m/W" },
    ] });
    return session;
  }

  it("stores and reads the spec defaults in millimetres", () => {
    const session = startSi();
    must(session, { command: "bank.update", bank: { reinforced: true } });
    must(session, { command: "bank.update", bank: { warningTape: true } });
    must(session, { command: "bareGround.add", ground: { size: "4/0", material: "Cu" } });
    const reinforced = bankOf(session).reinforced as Raw;
    expect(reinforced.clear).toBe(specLength(1.5, "si"));
    expect(reinforced.cover).toBe(specLength(3, "si"));
    expect(reinforced.spacing).toBe(specLength(12, "si"));
    expect(reinforced.barDiameter).toBe(specLength(0.625, "si"));
    expect(reinforced.minClear).toBe(specLength(1.5, "si"));
    expect(reinforced.minCover).toBe(specLength(3, "si"));
    expect(reinforced.minTopDepth).toBe(specLength(36, "si"));
    expect(reinforced.topDepth).toBeUndefined();
    expect(String(reinforced.clear)).not.toMatch(/^1\.5/);
    const settings = readReinforced(bankOf(session), "si", 0.9144)!;
    expect(edgeDistanceM(settings) / M_PER_IN).toBeCloseTo(5.125, 6);
    expect(settings.clearM / M_PER_IN).toBeCloseTo(1.5, 6);
    expect(settings.topDepthM / M_PER_IN).toBeCloseTo(36, 6);
    const tape = readWarningTape(bankOf(session), "si")!;
    expect(tape.depthM / M_PER_IN).toBeCloseTo(6, 6);
    expect((bankOf(session).warningTape as Raw).depth).toBe(specLength(6, "si"));
    const ground = (bankOf(session).bareGrounds as Raw[])[0]!;
    expect(String(ground.outerDiameter)).toMatch(/in$/);
    expect(readLengthIn(ground.outerDiameter, "si")).toBeCloseTo(0.512, 3);
    const checked = executeCommand(session, { command: "validate", bankId: "B" });
    expect(checked.warnings.filter((issue) => issue.code.startsWith("REINFORCED_"))).toEqual([]);
    expect(run(session).ok).toBe(true);
  });

  it("warns on the same physical minima in an SI project", () => {
    const session = startSi();
    must(session, { command: "bank.update", bank: { reinforced: true } });
    must(session, { command: "bank.update", bank: { reinforced: { clear: specLength(1.4, "si"), enabled: true } } });
    const checked = executeCommand(session, { command: "validate", bankId: "B" });
    expect(checked.ok).toBe(true);
    expect(checked.warnings.some((issue) => issue.code === "REINFORCED_CLEAR" && /1\.400 in/.test(issue.message))).toBe(true);
    must(session, { command: "bank.update", bank: { warningTape: { shown: true, depth: specLength(6, "si") } } });
    expect(readWarningTape(bankOf(session), "si")!.depthM / M_PER_IN).toBeCloseTo(6, 6);
  });
});

function readLengthIn(value: unknown, units: "us" | "si"): number {
  const layout = { value, units };
  const text = String(layout.value);
  if (text.endsWith(" in")) return Number(text.slice(0, -3));
  if (text.endsWith(" mm")) return Number(text.slice(0, -3)) / 25.4;
  return Number(text) / (units === "us" ? 1 : 25.4);
}

/** Fails on malformed SVG XML or a repeated attribute on any tag. */
function assertSvgXml(svg: string): void {
  const stack: string[] = [];
  const tagRe = /<\/?([A-Za-z][\w:.-]*)([^>]*)>/g;
  let match: RegExpExecArray | null;
  let found = 0;
  while ((match = tagRe.exec(svg))) {
    found += 1;
    const [raw, name, body] = match;
    if (raw.startsWith("</")) {
      expect(stack.pop(), raw).toBe(name);
      continue;
    }
    const names: string[] = [];
    const attrRe = /([A-Za-z_:][\w:.-]*)\s*=\s*("[^"]*"|'[^']*')/g;
    let attr: RegExpExecArray | null;
    let consumed = body.replace(/\/\s*$/, "");
    while ((attr = attrRe.exec(body))) {
      expect(names, `${name} repeats ${attr[1]}`).not.toContain(attr[1]);
      names.push(attr[1]!);
      consumed = consumed.replace(attr[0], "");
    }
    expect(consumed.trim(), `${name} has an unparsed attribute`).toBe("");
    if (!raw.endsWith("/>")) stack.push(name!);
  }
  expect(found).toBeGreaterThan(0);
  expect(stack).toEqual([]);
  expect(svg).toMatch(/^<svg[\s>]/);
  expect(svg.trimEnd().endsWith("</svg>")).toBe(true);
}

/** Label anchors stay inside the outer viewBox. */
function assertLabelsInside(svg: string): void {
  const sheets = [...svg.matchAll(/viewBox="([^"]+)"/g)].map((match) => match[1]!.split(/\s+/).map(Number));
  const boxes = sheets.length > 1 ? sheets.slice(1) : sheets;
  const texts = [...svg.matchAll(/<text x="([^"]+)" y="([^"]+)"[^>]*>([^<]*)<\/text>/g)];
  expect(texts.length).toBeGreaterThan(0);
  for (const text of texts) {
    const x = Number(text[1]);
    const y = Number(text[2]);
    const inside = boxes.some((box) => x >= box[0]! - 0.01 && y >= box[1]! - 0.01 && x <= box[0]! + box[2]! + 0.01 && y <= box[1]! + box[3]! + 0.01);
    expect(inside, `${text[3]} at ${x},${y}`).toBe(true);
  }
}

describe("Reinforced values and messages from a file", () => {
  it("blocks values it cannot use instead of taking a default", () => {
    for (const [key, value] of [["cover", "abc"], ["topDepth", "-5 in"], ["spacing", "0 in"], ["barDiameter", "-1 in"], ["barSize", "#99"]] as const) {
      const session = start();
      must(session, { command: "document.set", path: "banks[0].reinforced", value: { enabled: true, [key]: value } });
      const out = run(session);
      expect(out.ok, key).toBe(false);
      expect(out.errors.map((issue) => issue.path), key).toContain(`banks[0].reinforced.${key}`);
      expect(out.reinforcedResult).toBeUndefined();
    }
  });

  it("says which variant is over its limit", () => {
    const session = start();
    must(session, { command: "bank.update", bank: { reinforced: true, solveMode: "C" } });
    must(session, { command: "load.set", id: "C1", circuit: { currentA: "800" } });
    const over = run(session).warnings.filter((issue) => issue.code === "OVER_LIMIT").map((issue) => issue.message.startsWith("Reinforced: "));
    expect(over).toContain(true);
    expect(over).toContain(false);
  });

  it("solves a conduit given by depth at the same place as one given by y", () => {
    const current = (change: Record<string, unknown>) => {
      const session = start();
      must(session, { command: "bank.update", bank: { reinforced: { topDepth: "50" } } });
      const raw = bankOf(session);
      const { y: _y, ...rest } = (raw.conduits as Raw[])[0]!;
      must(session, { command: "document.set", path: "banks[0].conduits[0]", value: { ...rest, ...change } });
      return run(session).reinforcedResult!.normal!.circuits[0]!.currentA!;
    };
    expect(current({ depth: "44 in" })).toBeCloseTo(current({ y: "8 in" }), 6);
  });
});
