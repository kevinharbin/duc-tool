// SPDX-License-Identifier: GPL-3.0-only
import { describe, expect, it } from "vitest";
import { FILLER_RATIO_MIN, fillerResistancePerTotalWatt } from "../src/engine/filler.ts";
import { threeCoreInteriorResistance, type ThreeCoreSection } from "../src/engine/three-core.ts";
import { solveBank } from "../src/engine/solve.ts";
import { kmPerWToThermalOhmFt } from "../src/engine/units.ts";
import { parseProject } from "../src/schema/parse.ts";
import { solveConcentricAnnulus, solveTouchingCores } from "./filler-fd.ts";

/** Isothermal cores in an isothermal bore: the case the finite-volume solver covers. */
const bare = (ratio: number): ThreeCoreSection => ({
  conductorRadius: 0.4, insulationRadius: 0.5, coreRadius: 0.5, boreRadius: ratio / 2, outerRadius: ratio / 2,
  insulationRho: 1e-9, fillerRho: 6 * Math.PI, jacketRho: 1, tapeThickness: 0, outside: { film: 0 },
});

/**
 * Made-up cables solved with a separate finite-element program (triangular mesh, 480 points
 * around each core), 2026-12-24. Not from any standard. Inches, K·m/W, and the last column
 * is the rise from the conductors to the jacket surface in K·m/W per total watt.
 * name, conductor, over insulation, tape, bore, jacket, insulation, filler, jacket rho, duct air, rise.
 */
const FIELD: [string, number, number, number, number, number, number, number, number, number, number][] = [
  ["500 kcmil, copper tape", 0.789, 1.252, 0.005, 2.72081, 0.11, 3.5, 3.5, 6, 0.25, 0.2501],
  ["filler 10 K·m/W", 0.789, 1.252, 0.005, 2.72081, 0.11, 3.5, 10, 6, 0.25, 0.3633],
  ["no duct air", 0.789, 1.252, 0.005, 2.72081, 0.11, 3.5, 3.5, 6, 0, 0.2346],
  ["no copper tape", 0.789, 1.252, 0, 2.69927, 0.11, 3.5, 3.5, 6, 0.25, 0.2869],
  ["no copper tape, filler 10 K·m/W", 0.789, 1.252, 0, 2.69927, 0.11, 3.5, 10, 6, 0.25, 0.4117],
  ["2 AWG", 0.292, 0.772, 0.005, 1.68655, 0.11, 3.5, 3.5, 6, 0.25, 0.3851],
  ["1000 kcmil", 1.152, 1.63, 0.005, 3.53529, 0.14, 3.5, 3.5, 6, 0.25, 0.2287],
  ["600 V, unscreened", 0.813, 0.973, 0, 2.09811, 0.08, 4, 4, 4, 0.25, 0.1982],
  ["loose lay 2.25", 0.789, 1.252, 0.005, 2.83950, 0.11, 3.5, 3.5, 6, 0.25, 0.2700],
  ["loose lay 2.4", 0.789, 1.252, 0.005, 3.02880, 0.11, 3.5, 3.5, 6, 0.25, 0.3007],
];

describe("heat flow from three cores to the jacket", () => {
  it("checks the finite-volume solver on a concentric annulus", () => {
    expect(Math.abs(solveConcentricAnnulus(Math.E, 40, 40).g2 / 3 - 1)).toBeLessThan(0.001);
  });

  it("matches the finite-volume solution within 0.5% when the cores and the bore are isothermal", () => {
    for (const ratio of [2.2, 2.5, 2.79, 3]) {
      expect(Math.abs(threeCoreInteriorResistance(bare(ratio)) / solveTouchingCores(ratio, 80, 60).g2 - 1)).toBeLessThan(0.005);
    }
  });

  it.each(FIELD)("matches a separate finite-element solution within 0.3%%: %s", (_name, dc, dins, tape, bore, tj, ri, rf, rj, gap, rise) => {
    const od = bore + 2 * tj;
    const section: ThreeCoreSection = {
      conductorRadius: dc / 2, insulationRadius: dins / 2, coreRadius: dins / 2 + tape, boreRadius: bore / 2, outerRadius: od / 2,
      insulationRho: ri, fillerRho: rf, jacketRho: rj, tapeThickness: tape, outside: { film: gap * Math.PI * od },
    };
    const inside = threeCoreInteriorResistance(section);
    const total = (ri * Math.log(dins / dc)) / (6 * Math.PI) + inside + (rj * Math.log(od / bore)) / (2 * Math.PI);
    expect(Math.abs(total / rise - 1)).toBeLessThan(0.003);
    expect(Math.abs(threeCoreInteriorResistance(section, 80, 80) / inside - 1)).toBeLessThan(0.001);
  });

  it("reduces to nothing but the crowding when every material is the same", () => {
    // Three line sources in a uniform cylinder with the surface isothermal: exact image solution.
    const [r, s, R, rho] = [0.05, 0.6, 1.5, 4];
    const section: ThreeCoreSection = {
      conductorRadius: r, insulationRadius: s * Math.sqrt(3) / 2, coreRadius: s * Math.sqrt(3) / 2, boreRadius: 1.3, outerRadius: R,
      insulationRho: rho, fillerRho: rho, jacketRho: rho, tapeThickness: 0, outside: { film: 0 },
    };
    const total = (rho * Math.log(section.insulationRadius / r)) / (6 * Math.PI) + threeCoreInteriorResistance(section) + (rho * Math.log(R / 1.3)) / (2 * Math.PI);
    const exact = (rho / (6 * Math.PI)) * Math.log((R ** 6 - s ** 6) / (3 * r * s ** 2 * R ** 3));
    expect(Math.abs(total / exact - 1)).toBeLessThan(0.002);
  });

  it("meets the earth when the cable is directly buried", () => {
    const [, dc, dins, tape, bore, tj, ri, rf, rj] = FIELD[0]!;
    const at = (outside: ThreeCoreSection["outside"]) => threeCoreInteriorResistance({
      conductorRadius: dc / 2, insulationRadius: dins / 2, coreRadius: dins / 2 + tape, boreRadius: bore / 2, outerRadius: bore / 2 + tj,
      insulationRho: ri, fillerRho: rf, jacketRho: rj, tapeThickness: tape, outside });
    expect(at({ earthRho: 1e-9 })).toBeCloseTo(at({ film: 0 }), 6);
    expect(at({ earthRho: 0.9 })).toBeGreaterThan(at({ film: 0 }));
    expect(at({ earthRho: 0.9 })).toBeLessThan(at({ film: 1e9 }));
  });

  it("keeps the pockets on a tight lay", () => {
    const tight = fillerResistancePerTotalWatt({ ...bare(2.15), insulationRho: 5 });
    expect(tight.kmPerW).toBeGreaterThan(0);
    expect(tight.kmPerW).toBeCloseTo(fillerResistancePerTotalWatt({ ...bare(FILLER_RATIO_MIN), insulationRho: 5 }).kmPerW, 10);
  });
});

describe("three-core filler assemblies", () => {
  const tape = { shield: { form: "tape", thickness: "0.005 in", meanDiameter: "1.317 in", rdc20: "1000 uOhm/ft" } };

  it("uses the tape outside diameter for a screened core", () => {
    const solved = run(tape);
    expect(solved.assembly).toBe("screened");
    // Dcore = 1.317 + 0.005. Dunder = 3.162 - 2*0.135. Insulation and filler 500, jacket 600 °C·cm/W.
    // The film is the engine's own duct-air term at 60 °C, so only its size is checked here.
    const at = (film: number) => fillerResistancePerTotalWatt({
      conductorRadius: 0.3945, insulationRadius: 0.626, coreRadius: 0.661, boreRadius: 1.446, outerRadius: 1.581,
      insulationRho: 5, fillerRho: 5, jacketRho: 6, tapeThickness: 0.005, outside: { film },
    });
    expect(solved.rFillerOhmFt).toBeGreaterThan(3 * at(0).thermalOhmFt);
    expect(solved.rFillerOhmFt).toBeLessThan(3 * at(1e9).thermalOhmFt);
    expect(solved.g2).toBeGreaterThan(at(0).g2);
    expect(solved.rhoNote).toContain("takes the thermal resistivity of the insulation when each core has a copper tape");
    expect(solved.example).toBe(false);
  });

  it("selects unscreened and belted cores from the cable definition", () => {
    const bareCores = run({});
    expect(bareCores.assembly).toBe("unscreened");
    const belted = run({ coreAssembly: "belted" });
    expect(belted.assembly).toBe("belted");
    expect(belted.g2).toBeCloseTo(bareCores.g2, 10);
    // Without the copper tape to spread the heat, more of it crowds at the contacts.
    expect(bareCores.rFillerOhmFt).toBeGreaterThan(run(tape).rFillerOhmFt);
  });

  it("keeps the filler at 10 K·m/W when the cores have no copper tape", () => {
    const solved = run({});
    // R = 3 phases · ρf/(6π) · G2, in thermal ohm-feet.
    expect(solved.rFillerOhmFt).toBeCloseTo(kmPerWToThermalOhmFt((3 * 10 * solved.g2) / (6 * Math.PI)), 6);
    expect(solved.rhoNote).toContain("10 K·m/W (1000 °C·cm/W) when the cores have none");
    const taped = run(tape);
    expect(taped.rFillerOhmFt).toBeCloseTo(kmPerWToThermalOhmFt((3 * 5 * taped.g2) / (6 * Math.PI)), 6);
  });

  it("refuses an unknown assembly", () => {
    const parsed = parseProject(project({ coreAssembly: "polypropylene" }));
    expect(parsed.ok).toBe(false);
    expect(parsed.errors.some((issue) => issue.code === "CORE_ASSEMBLY")).toBe(true);
  });

  it("does not zero the filler when the bore is inside the touching circle", () => {
    expect(run({ overallIn: 2.15 * 1.322 + 2 * 0.135, ...tape }).rFillerOhmFt).toBeGreaterThan(0);
  });
});

function run(extra: Record<string, unknown> & { overallIn?: number }): {
  assembly: string | null;
  g2: number;
  rFillerOhmFt: number;
  example: boolean;
  rhoNote: string;
} {
  const overallIn = extra.overallIn ?? 3.162;
  const cableExtra = { ...extra };
  delete cableExtra.overallIn;
  const parsed = parseProject(project({ ...cableExtra, overallIn }));
  expect(parsed.ok, parsed.errors.map((issue) => issue.message).join(";")).toBe(true);
  const normal = solveBank(parsed.banks[0]!, { b8Comparison: false }).normal!;
  expect(normal.final).toBe(true);
  const phase = normal.conductors[0]!;
  const rhoNote = normal.assumptions.find((line) => line.includes("Filler and overall jacket")) ?? "";
  return {
    assembly: phase.thermal.coreAssembly,
    g2: phase.thermal.fillerGeometricFactorG2,
    rFillerOhmFt: phase.thermal.rFiller.thermalOhmFoot,
    example: normal.exampleData.some((item) => item.quantity === "G2"),
    rhoNote,
  };
}

function project(cableExtra: Record<string, unknown> & { overallIn?: number }) {
  const overallIn = cableExtra.overallIn ?? 3.162;
  const cable = { ...cableExtra };
  delete cable.overallIn;
  return {
    fileType: "duc.dbank",
    schemaVersion: 1,
    project: { name: "Filler", units: "us" },
    banks: [{
      id: "DB",
      name: "DB",
      frequencyHz: 60,
      ambientEarthC: "20 C",
      earthRho: "90 Ccm/W",
      method: "neher-mcgrath",
      solveMode: "B",
      concreteRho: "85 Ccm/W",
      installation: "duct-bank",
      envelope: { width: "16 in", height: "16 in", topDepth: "30 in" },
      conduits: [{
        id: "D1",
        x: "8 in",
        y: "8 in",
        innerDiameter: "5 in",
        wallThickness: "0.25 in",
        wallRho: "650 Ccm/W",
        metallic: false,
        magnetic: false,
      }],
      circuits: [{
        id: "C1",
        conduitId: "D1",
        role: "solve-for",
        loadFactor: 1,
        phases: 3,
        construction: "3/C",
        overallDiameter: `${overallIn} in`,
        bonding: "none",
        cable: {
          material: "Cu",
          sizeKcmil: 500,
          layFactor: 1.02,
          ks: 1,
          kp: 1,
          conductorDiameter: "0.789 in",
          insulationOuterDiameter: "1.252 in",
          insulationRho: "500 Ccm/W",
          jacketRho: "600 Ccm/W",
          jacketThickness: "0.135 in",
          tempNormalC: 105,
          rdc20: "0.0206 ohm/kft",
          ...cable,
        },
      }],
    }],
  };
}
