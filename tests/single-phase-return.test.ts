// SPDX-License-Identifier: GPL-3.0-only
/** Return currents, phases of 3/C cable, wording without concrete and cable resistivity hints, 2026-12-24. All values are made up. */
import { describe, expect, it } from "vitest";
import "../src/commands/register-cables.ts";
import { createSession, executeCommand, type CommandRequest, type Session } from "../src/commands/dispatch.ts";
import { solveBank } from "../src/engine/index.ts";
import { solveSheathCurrents } from "../src/engine/sheath.ts";
import { parseProject } from "../src/schema/parse.ts";
import { rawBanks, rawList, type Raw } from "../src/schema/layout.ts";

type Fields = Record<string, unknown>;
const NEUTRAL = { neutral: { currentCarrying: true, currentFraction: 1 } };

function circuit(id: string, conduitId: string, extra: Fields = {}, limit = 105, form = "tape"): Fields {
  return {
    id, conduitId, role: "solve-for", loadFactor: 1, construction: "1/C", arrangement: "equilateral", bonding: "both-ends", ...extra,
    cable: {
      material: "Cu", sizeKcmil: 211.6, layFactor: 1.02, ks: 1, kp: 1, conductorDiameter: "0.522 in", insulationOuterDiameter: "0.982 in", jacketOuterDiameter: "1.172 in",
      insulationRho: "350 Ccm/W", jacketRho: "500 Ccm/W", tempNormalC: limit, tempEmergC: 130,
      shield: { form, thickness: "0.005 in", meanDiameter: "0.987 in", rdc20: "900 uOhm/ft" },
    },
  };
}

function solve(circuits: Fields[], mode = "B") {
  const parsed = parseProject({
    fileType: "duc.dbank", schemaVersion: 1, project: { name: "x", units: "us" },
    banks: [{
      id: "B", name: "B", frequencyHz: 60, ambientEarthC: "25 C", earthRho: "120 Ccm/W", concreteRho: "80 Ccm/W", method: "neher-mcgrath", solveMode: mode, installation: "duct-bank",
      envelope: { width: "28 in", height: "12 in", topDepth: "36 in" },
      conduits: [0, 1, 2].map((i) => ({ id: `D${i + 1}`, x: `${6 + i * 8} in`, y: "6 in", innerDiameter: "5.047 in", wallThickness: "0.258 in", wallRho: "600 Ccm/W", metallic: false, magnetic: false })),
      circuits,
    }],
  });
  if (!parsed.ok) throw new Error(parsed.errors[0]!.message);
  const report = solveBank(parsed.banks[0]!, { b8Comparison: false });
  if (!report.normal?.final) throw new Error("not final");
  return report.normal;
}

describe("return current of a single-phase circuit", () => {
  it("matches the closed form of two opposite currents", () => {
    const [s, dsm, rs, rdc] = [1.172, 0.987, 900, 50];
    const pair = [0, 180].map((phaseDeg, i) => ({ id: String(i), xIn: i * s, yIn: 0, currentA: 300, phaseDeg, shieldResistanceMicroOhmPerFt: rs, shieldMeanDiameterIn: dsm, conductorRdcMicroOhmPerFt: rdc }));
    const xm = 52.92 * Math.log10((2 * s) / dsm);
    for (const row of solveSheathCurrents(pair, 60)) expect(row.ysc).toBeCloseTo((rs / rdc) * (xm ** 2 / (xm ** 2 + rs ** 2)), 4);
  });

  it("does not depend on a far reference when a bare neutral brings the current back", () => {
    const line = { id: "L", xIn: 0, yIn: 0, currentA: 300, phaseDeg: 0, shieldResistanceMicroOhmPerFt: 900, shieldMeanDiameterIn: 0.987, conductorRdcMicroOhmPerFt: 50 };
    const [alone] = solveSheathCurrents([line], 60);
    const [paired] = solveSheathCurrents([line], 60, [{ xIn: 1.172, yIn: 0, currentA: 300, phaseDeg: 180 }]);
    expect(paired!.sheathCurrentA).toBeLessThan(0.1 * alone!.sheathCurrentA);
  });

  for (const [name, extra] of [["line to neutral", { phases: 1, ...NEUTRAL }], ["line to line", { phases: 2 }]] as const) {
    it(`${name}: bonding high-resistance tape shields at both ends costs only a little`, () => {
      const amps = (bonding: string) => solve(["D1", "D2"].map((id, i) => circuit(`C${i + 1}`, id, { ...extra, bonding }))).circuits[0]!.currentA!;
      const ratio = amps("both-ends") / amps("single-point");
      expect(ratio).toBeLessThanOrEqual(1);
      expect(ratio).toBeGreaterThan(0.95);
    });
  }

  it("a concentric neutral with the whole return has no circulating loss, alone or beside another", () => {
    const cn = (id: string, duct: string) => circuit(id, duct, { phases: 1, ...NEUTRAL }, 105, "wires");
    for (const circuits of [[cn("C1", "D1")], [cn("C1", "D1"), cn("C2", "D2")]]) for (const item of solve(circuits).conductors) expect(item.ysc).toBe(0);
  });

  for (const labels of [["A"], ["A", "B", "C"]]) {
    it(`two parallel sets of ${labels.length} with concentric neutrals carry what two circuits do`, () => {
      const extra = { phases: labels.length, bonding: "single-point", ...NEUTRAL };
      const two = solve(["D1", "D2"].map((duct, i) => circuit(`C${i + 1}`, duct, extra, 105, "wires")));
      const placements = [1, 2].flatMap((set) => labels.map((phase) => ({ phase, set, conduitId: `D${set}` })));
      const sets = solve([{ ...circuit("C1", "D1", { ...extra, sets: 2, placements }, 105, "wires"), conduitId: undefined }]);
      expect(sets.circuits[0]!.currentA! / two.circuits[0]!.currentA!).toBeCloseTo(1, 3);
    });
  }

  it("gives back its own temperatures when a circuit beside it can carry nothing", () => {
    const circuits = [circuit("C1", "D1", { phases: 1, ...NEUTRAL }), circuit("C2", "D2", {}, 60), circuit("C3", "D3", { phases: 2 })];
    const found = solve(circuits);
    expect(found.circuits[1]!.currentA).toBeLessThan(0.01);
    const held = solve(circuits.map((item, i) => ({ ...item, role: "fixed-current", currentA: found.circuits[i]!.currentA })), "C");
    for (const i of [0, 2]) expect(held.circuits[i]!.temperatureC).toBeCloseTo(found.circuits[i]!.temperatureC!, 1);
  });
});

const run = (session: Session, request: Fields) => executeCommand(session, request as unknown as CommandRequest);
const first = (session: Session): Raw => rawList(rawBanks(session.document?.raw)[0]!.bank.circuits)[0]!;
const LV = { id: "SW-10006-4_0", insulationRho: "350 Ccm/W" };
const THREE = { id: "SW-46402-750-558312", insulationRho: "500 Ccm/W", jacketRho: "500 Ccm/W", shieldRdc20: "300 uOhm/ft" };

function session(extra: Fields = {}, units = "us"): Session {
  const made = createSession();
  run(made, { command: "project.create", name: "S", units });
  run(made, { command: "bank.create", name: "B", envelope: { width: "24 in", height: "12 in", topDepth: "36 in" } });
  run(made, { command: "soil.set", soil: { earthRho: "90 Ccm/W", concreteRho: "65 Ccm/W", ambientEarthC: "20" } });
  run(made, { command: "geometry.set", array: { rows: 1, columns: 2, typeId: "sch40-pvc-5", spacer: "custom", pitchH: "8 in", pitchV: "8 in", fitEnvelope: true } });
  run(made, { command: "circuit.add", conduitId: "D1", cableRow: LV, circuit: extra });
  return made;
}

describe("a 3/C cable is three-phase", () => {
  for (const extra of [{ phases: 1, ...NEUTRAL }, { phases: 2 }]) {
    it(`changes a circuit with ${extra.phases} phase conductors, and Undo brings it back`, () => {
      const [changed, plain] = [session(extra), session()];
      const before = JSON.stringify(first(changed));
      for (const item of [changed, plain]) run(item, { command: "circuit.update", id: "C1", cableRow: THREE });
      expect(first(changed).phases).toBe(3);
      expect(first(changed).neutral).toBeUndefined();
      const amps = [changed, plain].map((item) => run(item, { command: "calc.run" }).result!.normal!.circuits[0]!.currentA!);
      expect(amps[0]).toBeCloseTo(amps[1]!, 6);
      run(changed, { command: "undo" });
      expect(JSON.stringify(first(changed))).toBe(before);
    });
  }

  it("refuses single-phase on one, and an older file that has it gives an error", () => {
    const made = session();
    run(made, { command: "circuit.update", id: "C1", cableRow: THREE });
    expect(run(made, { command: "circuit.update", id: "C1", circuit: { phases: 1 } }).errors[0]!.code).toBe("PHASES");
    expect(run(made, { command: "circuit.add", conduitId: "D2", cableRow: THREE, circuit: { phases: 2 } }).errors[0]!.code).toBe("PHASES");
    run(made, { command: "document.set", path: "banks[0].circuits[0].phases", value: 1 });
    expect(run(made, { command: "calc.run" }).errors.map((issue) => issue.code)).toContain("PHASES");
    run(made, { command: "circuit.update", id: "C1", circuit: { phases: 3 } });
    expect(run(made, { command: "calc.run" }).result!.normal!.final).toBe(true);
  });
});

describe("words and hints", () => {
  it("a report for a bank in the earth speaks of no concrete", () => {
    const made = session();
    run(made, { command: "bank.update", bank: { installation: "direct-buried-conduit" } });
    run(made, { command: "calc.run" });
    const text = run(made, { command: "report.export" }).report!.html.replace(/<style[\s\S]*?<\/style>/g, "").replace(/<[^>]+>/g, " ");
    expect([...text.matchAll(/.{0,30}concrete/gi)].map((found) => found[0].trim())).toEqual([expect.stringContaining("no concrete"), expect.stringContaining("no concrete")]);
  });

  it("points out a cable resistivity typed in the other unit", () => {
    const codes = (value: string, units: string) => {
      const made = session({}, units);
      run(made, { command: "circuit.update", id: "C1", cableValues: { insulationRho: value } });
      return run(made, { command: "calc.run" }).warnings.filter((issue) => issue.code === "CABLE_RHO_RANGE").length;
    };
    expect([codes("500", "si"), codes("5", "si"), codes("5", "us"), codes("500", "us")]).toEqual([1, 0, 1, 0]);
  });
});
