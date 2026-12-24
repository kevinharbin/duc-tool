// SPDX-License-Identifier: GPL-3.0-only
/** Conduits outside the concrete, cables in earth, outside heat, drying earth and a larger neutral, 2026-12-24. */
import { describe, expect, it } from "vitest";
import "../src/commands/register-cables.ts";
import { createSession, executeCommand, type CommandRequest, type Session } from "../src/commands/dispatch.ts";
import { bankSvg } from "../src/drawing/bank-svg.ts";
import { bankLayout, rawBanks, rawList, type Raw } from "../src/schema/layout.ts";

const run = (session: Session, request: CommandRequest) => executeCommand(session, request);
function must(session: Session, request: CommandRequest) {
  const done = run(session, request);
  if (done.errors.length && !done.changes) throw new Error(done.errors[0]!.message);
  return done;
}
const RHO_E = 90;
const DX = 8.347;
const log = Math.log10;
function bank(concreteRho = "60"): Session {
  const session = createSession();
  must(session, { command: "project.create", project: { name: "Ten", units: "us" } } as CommandRequest);
  must(session, { command: "bank.create", name: "B", envelope: { width: "24", height: "19", topDepth: "36" } });
  must(session, { command: "soil.set", soil: { earthRho: String(RHO_E), concreteRho, ambientEarthC: "20" } });
  must(session, { command: "geometry.set", array: { rows: 2, columns: 3, typeId: "sch40-pvc-2", spacer: { vendor: "ABB/Carlon", separation: 3 }, fitEnvelope: true } } as CommandRequest);
  return session;
}
const add = (session: Session, conduitId: string, extra: Raw = {}, id = "SW-10006-4_0") => must(session, { command: "circuit.add", conduitId, cableRow: { id, insulationRho: "350" }, circuit: extra });
const conduit = (session: Session, given: Raw) => run(session, { command: "conduit.add", conduit: given });
const update = (session: Session, given: Raw) => run(session, { command: "bank.update", bank: given });
const solve = (session: Session) => {
  const done = run(session, { command: "calc.run" });
  if (!done.result?.normal?.final) throw new Error(done.errors[0]?.message ?? "no result");
  return done.result.normal;
};
const amps = (session: Session) => solve(session).circuits.map((item) => item.currentA!);
const raw = (session: Session) => rawBanks(session.document!.raw)[0]!.bank;
/** Loads so small that the cables give no heat. */
const cold = { role: "fixed-current", currentA: "0.001" };

describe("conduits and cables outside the concrete", () => {
  it("do not depend on the concrete, and the ones inside do", () => {
    const at = (rho: string) => {
      const session = bank(rho);
      must(session, { command: "conduit.add", conduit: { typeId: "sch40-pvc-2", beside: true, x: "40", y: "8" } });
      add(session, "D7");
      return session;
    };
    const [same, better] = [at(String(RHO_E)), at("60")];
    expect(amps(better)[0]).toBeCloseTo(amps(same)[0]!, 6);
    for (const session of [same, better]) add(session, "D1");
    expect(amps(better)[1]).toBeGreaterThan(amps(same)[1]! + 1);
  });

  it("give the rise of the published equations", () => {
    const session = bank();
    must(session, { command: "conduit.add", conduit: { typeId: "sch40-pvc-2", beside: true, x: "40", y: "8" } });
    add(session, "D7", { role: "fixed-current", currentA: "200", loadFactor: "0.6" });
    add(session, "D1", cold);
    const result = solve(session);
    const [far, near] = ["D7", "D1"].map((id) => result.conduits.find((item) => item.id === id)!);
    const at = bankLayout(session.document!.raw, "B")!.conduits.find((item) => item.id === "D1")!;
    const [dx, y1, y2] = [40 - at.xM / 0.0254, 36 + at.yM / 0.0254, 44];
    const mu = 0.3 * 0.6 + 0.7 * 0.36;
    const rise = 0.012 * RHO_E * mu * far!.totalLossWPerFt * log(Math.hypot(dx, y1 + y2) / Math.hypot(dx, y1 - y2));
    expect(result.circuits[1]!.temperatureC! - 20).toBeCloseTo(rise, 3);
    expect(near!.totalLossWPerFt).toBeLessThan(1e-6);
  });

  it("are left alone by arrays, spacers, cover and the Reinforced variant", () => {
    const session = bank();
    must(session, { command: "conduit.add", conduit: { typeId: "sch40-pvc-2", beside: true, x: "40", y: "8" } });
    must(session, { command: "conduit.add", conduit: { directBuried: true, beside: true, x: "-12", y: "10" } });
    expect(conduit(session, { typeId: "sch40-pvc-2", x: "50", y: "8" }).errors[0]!.code).toBe("SPACER_POSITION");
    expect(conduit(session, { typeId: "sch40-pvc-2", beside: true, x: "8", y: "8" }).errors[0]!.code).toBe("BESIDE");
    expect(run(session, { command: "conduit.update", id: "D7", conduit: { x: "8" } }).errors[0]!.code).toBe("BESIDE");
    must(session, { command: "conduit.update", id: "D7", conduit: { x: "42" } });
    const before = rawList(raw(session).conduits).slice(6);
    must(session, { command: "geometry.set", array: { rows: 3 } } as CommandRequest);
    must(session, { command: "geometry.fitCover" });
    const after = rawList(raw(session).conduits);
    expect(after).toHaveLength(11);
    expect(after.filter((item) => item.beside === true)).toEqual(before);
    add(session, "D7");
    add(session, "D8");
    add(session, "D1");
    must(session, { command: "bank.update", bank: { reinforced: { enabled: true, topDepth: "36" } } });
    const both = run(session, { command: "calc.run" });
    expect(both.errors).toEqual([]);
    expect(both.reinforcedResult!.normal!.conduits.find((item) => item.id === "D7")!.depthM).toBeCloseTo(44 * 0.0254, 1);
    const svg = bankSvg(bankLayout(session.document!.raw, "B")!, "us")!.svg;
    expect(svg).toContain('data-conduit="D8"');
  });

  it("a cable in the earth has no conduit wall, gap, fill or jam check", () => {
    const [bare, piped] = [bank(), bank()];
    must(bare, { command: "conduit.add", conduit: { directBuried: true, beside: true, x: "40", y: "8" } });
    must(piped, { command: "conduit.add", conduit: { typeId: "sch40-pvc-2", beside: true, x: "40", y: "8" } });
    for (const session of [bare, piped]) add(session, "D7");
    expect(amps(bare)[0]).toBeGreaterThan(amps(piped)[0]! * 1.05);
    expect(run(bare, { command: "calc.run" }).conduitChecks!.some((item) => item.conduitId === "D7")).toBe(false);
  });

  it("a bank with no concrete ignores the concrete value", () => {
    const [one, two] = [bank("60"), bank(String(RHO_E))];
    for (const session of [one, two]) for (const id of ["D1", "D5"]) add(session, id);
    must(one, { command: "bank.update", bank: { installation: "direct-buried-conduit" } });
    amps(one).forEach((value, i) => expect(value).toBeCloseTo(amps(two)[i]!, 6));
    expect(update(one, { installation: "in-air" }).errors).toHaveLength(1);
  });
});

describe("outside heat sources", () => {
  const steam = { id: "Steam", x: "60", depth: "48", diameter: "12" };
  const at = (session: Session) => {
    const place = bankLayout(session.document!.raw, "B")!.conduits[0]!;
    const [dx, y] = [60 - place.xM / 0.0254, 36 + place.yM / 0.0254];
    return log(Math.hypot(dx, y + 48) / Math.hypot(dx, y - 48));
  };

  it("warm a bank by the line-source equation, by heat and by surface temperature", () => {
    const session = bank("90");
    add(session, "D1", cold);
    must(session, { command: "bank.update", bank: { heatSources: [{ ...steam, heat: "40" }] } });
    expect((rawList(raw(session).heatSources)[0]! as Raw).heat).toBe("40 W/ft");
    expect(solve(session).circuits[0]!.temperatureC! - 20).toBeCloseTo(40 * 0.012 * RHO_E * at(session), 3);
    must(session, { command: "bank.update", bank: { heatSources: [{ ...steam, surfaceC: "60" }] } });
    const u = 96 / 12;
    const q = 40 / (0.012 * RHO_E * log(u + Math.sqrt(u * u - 1)));
    const result = solve(session);
    expect(result.heatSources![0]!.wattsPerM * 0.3048).toBeCloseTo(q, 3);
    expect(result.circuits[0]!.temperatureC! - 20).toBeCloseTo(q * 0.012 * RHO_E * at(session), 3);
  });

  it("lower the ampacity to what mode C gives back", () => {
    const session = bank();
    add(session, "D1");
    const before = amps(session)[0]!;
    must(session, { command: "bank.update", bank: { heatSources: [{ ...steam, surfaceC: "70" }] } });
    const after = amps(session)[0]!;
    expect(after).toBeLessThan(before);
    must(session, { command: "circuit.update", id: "C1", circuit: { role: "fixed-current", currentA: String(after) } });
    expect(solve(session).circuits[0]!.temperatureC).toBeCloseTo(90, 1);
  });

  it("are refused where they cannot be", () => {
    const session = bank();
    add(session, "D1");
    expect(update(session, { heatSources: [{ ...steam }] }).errors[0]!.code).toBe("HEAT_SOURCE");
    expect(update(session, { heatSources: [{ ...steam, heat: "warm" }] }).errors[0]!.code).toBe("NUMBER");
    expect(update(session, { heatSources: [{ ...steam, heat: "4" }, { ...steam, heat: "4" }] }).errors[0]!.code).toBe("HEAT_SOURCE");
    for (const bad of [{ x: "10" }, { depth: "5" }]) {
      must(session, { command: "bank.update", bank: { heatSources: [{ ...steam, heat: "4", ...bad }] } });
      expect(run(session, { command: "calc.run" }).errors.map((issue) => issue.code)).toContain("HEAT_SOURCE");
    }
    must(session, { command: "bank.update", bank: { heatSources: [] } });
    expect(raw(session).heatSources).toBeUndefined();
  });
});

describe("earth that dries out", () => {
  const dry = { criticalC: "45", dryRho: "180" };

  it("adds the dry share of the rise over the critical temperature", () => {
    const session = bank();
    must(session, { command: "bank.update", bank: { installation: "direct-buried-conduit" } });
    // No conduit, so that everything inside the earth is in proportion to the heat.
    must(session, { command: "conduit.add", conduit: { directBuried: true, beside: true, x: "40", y: "8" } });
    add(session, "D7", { role: "fixed-current", currentA: "300" });
    const moist = solve(session);
    must(session, { command: "bank.update", bank: { dryOut: dry } });
    const result = solve(session);
    const [depth, od] = [44, moist.conduits.find((entry) => entry.id === "D7")!.effectiveDiameterM / 0.0254];
    const outside = (q: number) => q * 0.012 * RHO_E * (log(DX / od) + log((4 * depth) / DX));
    const [q0, q1] = [moist, result].map((item) => item.conduits.find((entry) => entry.id === "D7")!.totalLossWPerFt);
    expect(outside(q1!)).toBeGreaterThan(25);
    const inside = (moist.circuits[0]!.temperatureC! - 20 - outside(q0!)) / q0!;
    const expected = 20 + outside(q1!) + (outside(q1!) - 25) + inside * q1!;
    expect(Math.abs(result.circuits[0]!.temperatureC! - expected)).toBeLessThan(0.05);
    expect(result.warnings.map((issue) => issue.code)).toContain("DRY_OUT");
    expect(result.exampleData.map((item) => item.quantity)).toContain("dryOut");
  });

  it("changes nothing while the earth stays cool or dries to the same value", () => {
    const session = bank();
    for (const id of ["D1", "D5"]) add(session, id);
    const before = amps(session);
    for (const values of [{ criticalC: "89", dryRho: "300" }, { criticalC: "30", dryRho: "90" }]) {
      must(session, { command: "bank.update", bank: { dryOut: values } });
      amps(session).forEach((value, i) => expect(value).toBeCloseTo(before[i]!, 4));
    }
    expect(update(session, { dryOut: { criticalC: "40" } }).errors[0]!.code).toBe("DRY_OUT");
    must(session, { command: "bank.update", bank: { dryOut: { criticalC: "40", dryRho: "70" } } });
    expect(run(session, { command: "calc.run" }).errors[0]!.code).toBe("DRY_OUT");
  });

  it("settles in every mode, and mode C gives back the limit", () => {
    const session = bank();
    for (const id of ["D1", "D2", "D3", "D4", "D5", "D6"]) add(session, id);
    must(session, { command: "bank.update", bank: { dryOut: dry, heatSources: [{ id: "Steam", x: "60", depth: "48", diameter: "12", surfaceC: "70" }] } });
    must(session, { command: "bank.update", bank: { solveMode: "A" } });
    expect(Math.max(...solve(session).circuits.map((item) => item.temperatureC!))).toBeCloseTo(90, 1);
    must(session, { command: "bank.update", bank: { solveMode: "B" } });
    const found = amps(session);
    found.forEach((value, i) => must(session, { command: "circuit.update", id: `C${i + 1}`, circuit: { currentA: String(value) } }));
    must(session, { command: "bank.update", bank: { solveMode: "C" } });
    for (const item of solve(session).circuits) expect(item.temperatureC).toBeCloseTo(90, 1);
  });
});

describe("a neutral of its own size", () => {
  const neutral = (session: Session, given: Raw) => run(session, { command: "circuit.update", id: "C1", circuit: { neutral: { currentCarrying: true, currentFraction: "1.7", ...given } } });
  const big = { cableRow: { id: "SW-10006-500", insulationRho: "350" } };

  it("runs cooler than the same current in a phase cable, and takes its own room", () => {
    const session = bank();
    must(session, { command: "geometry.set", array: { typeId: "sch40-pvc-4", cellTypes: { "1,1": "sch40-pvc-4" } }, } as CommandRequest);
    add(session, "D1");
    must(session, { command: "circuit.update", id: "C1", circuit: {} });
    neutral(session, {});
    const small = solve(session);
    expect(neutral(session, big).errors).toEqual([]);
    const large = solve(session);
    expect(large.circuits[0]!.currentA).toBeGreaterThan(small.circuits[0]!.currentA! * 1.05);
    const hot = small.conductors.reduce((a, b) => (a.temperatureC! > b.temperatureC! ? a : b));
    expect(hot.kind).toBe("neutral");
    expect(Math.max(...large.conductors.map((item) => item.temperatureC!))).toBeCloseTo(90, 1);
    const cables = bankLayout(session.document!.raw, "B")!.conduits[0]!.cables;
    expect(cables.find((item) => item.kind === "neutral")!.diameterM).toBeGreaterThan(cables[0]!.diameterM * 1.2);
  });

  it("must be one unshielded conductor, and an old size without a cable is told", () => {
    const session = bank();
    add(session, "D1");
    expect(neutral(session, { cableRow: { id: "SW-46304-4_0-550505", insulationRho: "500", shieldRdc20: "369" } }).errors[0]!.code).toBe("CABLE");
    neutral(session, { size: "250 kcmil" });
    expect(solve(session).assumptions.some((line) => /neutral size 250 kcmil/.test(line))).toBe(true);
  });
});

describe("the drawings and the report", () => {
  it("tell what is outside the concrete and what heats the bank", () => {
    const session = bank();
    must(session, { command: "conduit.add", conduit: { directBuried: true, beside: true, x: "40", y: "8" } });
    add(session, "D7");
    must(session, { command: "bank.update", bank: { dryOut: { criticalC: "50", dryRho: "200" }, heatSources: [{ id: "Steam", x: "60", depth: "48", diameter: "12", surfaceC: "60" }] } });
    must(session, { command: "calc.run" });
    const html = run(session, { command: "report.export" }).report!.html;
    for (const part of ["Heat source Steam", "which gives", "Dried-out earth", "Cable in the earth", "surface at 60"]) expect(html).toContain(part);
    const dxf = JSON.stringify(run(session, { command: "drawing.export", format: "dxf" } as CommandRequest));
    expect(dxf).toContain("Heat source Steam");
    must(session, { command: "bank.update", bank: { installation: "direct-buried-conduit" } });
    must(session, { command: "calc.run" });
    const next = run(session, { command: "report.export" }).report!.html;
    expect(next).toContain("no concrete");
    expect(next).not.toContain("Concrete thermal resistivity");
  });
});
