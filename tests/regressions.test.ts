// SPDX-License-Identifier: GPL-3.0-only
/**
 * Regressions from local testing, plus the 19 Nov 2026 spec rulings that
 * change a number: diffusivity and the steel-pipe factor.
 */
import { packDuct, restingArrangement } from "../src/engine/pack.ts";
import { spawn } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { CU_ALPHA_PER_C } from "../src/engine/electrical.ts";
import {
  steelConduitLayout,
  steelConduitLossFactor,
  STEEL_CONDUIT_LOSS_SOURCE,
  STEEL_CONDUIT_EXTRAPOLATED,
  type SteelConduitLayout,
} from "../src/engine/pipe.ts";
import { solveBank } from "../src/engine/solve.ts";
import {
  AIR_GAP_RANGE_SOURCE,
  FILLER_RHO_SOURCE,
  cylindricalResistance,
  ductWallPerTotalWatt,
  GAP_FIT_DROP_HIGH_C,
  GAP_FIT_DROP_LOW_C,
  GAP_FIT_MIN_DIAMETER_IN,
  STEEL_WALL_THERMAL_RESISTIVITY_KM_PER_W,
  STEEL_WALL_THERMAL_RESISTIVITY_SOURCE,
  TRIPLEX_DIRECT_BURIED_DIAMETER_FACTOR,
} from "../src/engine/thermal.ts";
import { asMicroOhmPerFt, kmPerWToThermalOhmFt, ohmPerFtToMicroOhmPerFt } from "../src/engine/units.ts";
import { circulatingLossFraction } from "../src/engine/shield.ts";
import { parseProject } from "../src/schema/parse.ts";

const duct = {
  innerDiameter: "5 in",
  wallThickness: "0.25 in",
  wallRho: "650 Ccm/W",
  metallic: false,
  magnetic: false,
};

function cable(extra: Record<string, unknown> = {}) {
  return {
    material: "Cu",
    sizeKcmil: 500,
    layFactor: 1.02,
    ks: 1,
    kp: 1,
    conductorDiameter: "0.813 in",
    insulationThickness: "0.188 in",
    jacketThickness: "0 in",
    insulationRho: "500 Ccm/W",
    tempNormalC: 75,
    ...extra,
  };
}

function project(bank: Record<string, unknown>) {
  return {
    fileType: "duc.dbank",
    schemaVersion: 1,
    project: { name: "Regression", units: "us" },
    banks: [{ id: "DB", name: "DB", frequencyHz: 60, ambientEarthC: "20 C", earthRho: "90 Ccm/W", ...bank }],
  };
}

describe("shield loss units", () => {
  it("uses micro-ohm per foot for Rs, Rdc, and Xm together", () => {
    const parsed = parseProject(project({
      method: "neher-mcgrath",
      solveMode: "B",
      concreteRho: "85 Ccm/W",
      installation: "duct-bank",
      envelope: { width: "16 in", height: "16 in", topDepth: "30 in" },
      conduits: [{ id: "D1", x: "8 in", y: "8 in", ...duct }],
      circuits: [{
        id: "C1",
        conduitId: "D1",
        role: "solve-for",
        loadFactor: 1,
        phases: 3,
        arrangement: "equilateral",
        bonding: "both-ends",
        cable: cable({
          shield: { form: "tape", meanDiameter: "1.05 in", rdc20: "800 uOhm/ft", alphaPerC: 0.00393 },
        }),
      }],
    }));
    expect(parsed.ok, parsed.errors.map((e) => e.message).join(";")).toBe(true);
    const normal = solveBank(parsed.banks[0]!, { b8Comparison: false }).normal!;
    expect(normal.final).toBe(true);
    const row = normal.conductors.find((c) => c.kind === "phase")!;
    const shieldC = row.temperatures.shieldC!;
    const rsAtT = 800e-6 * (1 + 0.00393 * (shieldC - 20));
    const rdcAtT = row.rdcMicroOhmPerFt * 1e-6;
    const ratio = rsAtT / rdcAtT;
    const yHand = circulatingLossFraction(
      ohmPerFtToMicroOhmPerFt(rsAtT),
      ohmPerFtToMicroOhmPerFt(rdcAtT),
      asMicroOhmPerFt(row.b8!.xmMicroOhmPerFt),
    );
    expect(row.ysc).toBeCloseTo(yHand, 4);
    expect(row.ysc).toBeLessThan(ratio * 0.25);
    expect(ratio).toBeGreaterThan(5);
  });
});

describe("direct-buried triplex", () => {
  it("takes its diameter from three separate heat sources in contact", () => {
    // Self term plus two neighbours, each 0.012 ρ log10(image distance / distance), at depth L.
    const [L, D] = [36, 1.2];
    const three = Math.log10((4 * L) / D) + 2 * Math.log10((2 * L) / D);
    const one = 3 * Math.log10((4 * L) / (TRIPLEX_DIRECT_BURIED_DIAMETER_FACTOR * D));
    expect(one).toBeCloseTo(three, 12);
    expect(TRIPLEX_DIRECT_BURIED_DIAMETER_FACTOR).toBeCloseTo(1.587, 3);
  });

  it("runs without a conduit and uses 1.587 times one cable OD", () => {
    const parsed = parseProject(project({
      method: "neher-mcgrath",
      solveMode: "B",
      installation: "direct-buried-cable",
      circuits: [{
        id: "C1",
        role: "solve-for",
        loadFactor: 1,
        phases: 3,
        arrangement: "equilateral",
        bonding: "none",
        burial: { depth: "36 in", x: "0 in" },
        cable: cable({ tempNormalC: 90, jacketThickness: "0 in" }),
      }],
    }));
    expect(parsed.ok, parsed.errors.map((e) => e.message).join(";")).toBe(true);
    expect(parsed.banks[0]!.conduits).toHaveLength(1);
    expect(parsed.banks[0]!.conduits[0]!.directBuried).toBe(true);
    const report = solveBank(parsed.banks[0]!, { b8Comparison: false });
    expect(report.normal?.final).toBe(true);
    const od = parsed.banks[0]!.conductors[0]!.jacketOuterDiameterM;
    expect(report.normal!.conduits[0]!.effectiveDiameterM).toBeCloseTo(TRIPLEX_DIRECT_BURIED_DIAMETER_FACTOR * od, 5);
    expect(report.normal!.conductors[0]!.currentA).toBeGreaterThan(10);
  });
});

describe("mode A on 12 AWG", () => {
  it("brackets from a low current and returns a finite ampacity", () => {
    const parsed = parseProject(project({
      method: "neher-mcgrath",
      solveMode: "A",
      concreteRho: "85 Ccm/W",
      installation: "duct-bank",
      envelope: { width: "12 in", height: "12 in", topDepth: "30 in" },
      conduits: [{
        id: "D1",
        x: "6 in",
        y: "6 in",
        innerDiameter: "1 in",
        wallThickness: "0.133 in",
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
        arrangement: "equilateral",
        bonding: "none",
        cable: cable({
          sizeKcmil: 6.53,
          layFactor: 1,
          conductorDiameter: "0.081 in",
          insulationThickness: "0.03 in",
          tempNormalC: 75,
        }),
      }],
    }));
    expect(parsed.ok, parsed.errors.map((e) => e.message).join(";")).toBe(true);
    const normal = solveBank(parsed.banks[0]!, { b8Comparison: false }).normal!;
    expect(normal.final, normal.errors.map((e) => e.message).join(";")).toBe(true);
    const current = normal.circuits[0]!.currentA!;
    expect(current).toBeGreaterThan(1);
    expect(current).toBeLessThan(80);
    expect(normal.conductors[0]!.temperatureC).toBeCloseTo(75, 0);
  });
});

describe("schema additions", () => {
  it("accepts a shield layer, phase labels, neutral fraction, dielectric loss, and an explicit mu", () => {
    const parsed = parseProject(project({
      method: "neher-mcgrath",
      solveMode: "C",
      concreteRho: "85 Ccm/W",
      installation: "duct-bank",
      envelope: { width: "16 in", height: "16 in", topDepth: "30 in" },
      conduits: [{ id: "D1", x: "8 in", y: "8 in", ...duct }],
      circuits: [{
        id: "C1",
        conduitId: "D1",
        role: "solve-for",
        currentA: 200,
        loadFactor: 1,
        mu: 0.4,
        dielectricLoss: "0.05 W/ft",
        neutral: { currentCarrying: true, currentFraction: 0.5 },
        arrangement: "equilateral",
        bonding: "both-ends",
        placements: [
          { phase: "A", conduitId: "D1" },
          { phase: "B", conduitId: "D1" },
          { phase: "C", conduitId: "D1" },
        ],
        cable: cable({
          metallicLayer: { form: "wires", thickness: "0.02 in", rdc20: "400 uOhm/ft" },
          jacketThickness: "0.05 in",
        }),
      }],
    }));
    expect(parsed.ok, parsed.errors.map((e) => e.message).join(";")).toBe(true);
    const bank = parsed.banks[0]!;
    expect(bank.circuits[0]!.lossFactor).toBe(0.4);
    expect(bank.circuits[0]!.neutralFraction).toBe(0.5);
    expect(bank.circuits[0]!.dielectricWPerM).toBeCloseTo(0.05 / 0.3048, 6);
    const phases = bank.conductors.filter((c) => c.kind === "phase").map((c) => c.phase);
    expect(phases).toEqual(["A", "B", "C"]);
    const shield = bank.conductors[0]!.shield!;
    expect(shield.form).toBe("wires");
    expect(shield.thicknessM).toBeCloseTo(0.02 * 0.0254, 6);
    expect(bank.conductors[0]!.jacketInnerDiameterM).toBeGreaterThan(bank.conductors[0]!.insulationOuterDiameterM);
    const normal = solveBank(bank, { b8Comparison: false }).normal!;
    expect(normal.final).toBe(true);
    expect(normal.conductors.some((c) => c.kind === "neutral")).toBe(false);
    const phase = normal.conductors.find((c) => c.phase === "A")!;
    const rsOverRdc = (400e-6 * (1 + 0.00393 * ((phase.temperatures.shieldC ?? 75) - 20))) / (phase.rdcMicroOhmPerFt * 1e-6);
    expect(phase.ys - phase.ysc - phase.yse).toBeCloseTo((0.5 / 3) ** 2 * rsOverRdc, 3);
    expect(normal.assumptions.some((line) => line.includes("overrides"))).toBe(true);
  });
});

describe("soil diffusivity default", () => {
  it("uses 2.79 in²/h and labels the standard value", () => {
    const parsed = parseProject(project({
      method: "neher-mcgrath",
      solveMode: "C",
      concreteRho: "85 Ccm/W",
      installation: "duct-bank",
      diffusivity: { mode: "constant" },
      envelope: { width: "16 in", height: "16 in", topDepth: "30 in" },
      conduits: [{ id: "D1", x: "8 in", y: "8 in", ...duct }],
      circuits: [{
        id: "C1",
        conduitId: "D1",
        currentA: 100,
        loadFactor: 1,
        phases: 1,
        bonding: "none",
        cable: cable(),
      }],
    }));
    const report = solveBank(parsed.banks[0]!, { b8Comparison: false });
    expect(report.normal?.geometry.diffusivityIn2PerHour).toBeCloseTo(2.79, 2);
    expect(report.assumptions.join(" ")).toContain("standard value when site data is unavailable");
  });
});

describe("steel conduit loss", () => {
  const at = (layout: SteelConduitLayout, extra: { spacingIn?: number; rdc?: number; hz?: number } = {}) => steelConduitLossFactor({
    layout,
    spacingIn: extra.spacingIn ?? 1.2,
    conduitInsideDiameterIn: 4,
    conductorRdcMicroOhmPerFt: extra.rdc ?? 25,
    frequencyHz: extra.hz ?? 60,
  });

  it("equals the metric steel-pipe coefficients for 1/C sets", () => {
    // IEC 60287-1-1 steel-pipe clause as restated by Cableizer: mm and Ω/m, 60 Hz.
    const metric = (s: number, d: number) => {
      const ohmPerM = 25e-6 / 0.3048;
      return (1e-5 * (s * 1.2 * 25.4 + d * 4 * 25.4)) / ohmPerM;
    };
    expect(at("triangular") / metric(0.0115, -0.001485)).toBeCloseTo(1, 2);
    expect(at("cradled") / metric(0.00438, 0.00226)).toBeCloseTo(1, 2);
  });

  it("follows the conductor, the frequency and the zero floor", () => {
    expect(at("threeConductor")).toBeCloseTo(((1.54 * 1.2) / Math.sqrt(3) - 0.115 * 4) / 25, 12);
    // Three round cores in contact lose the same as three single conductors in a triangle.
    expect(at("threeConductor") / at("triangular")).toBeCloseTo(1, 2);
    expect(at("cradled", { rdc: 50 })).toBeCloseTo(at("cradled") / 2, 12);
    // Cableizer lists 0.760 at 50 Hz.
    expect(at("cradled", { hz: 50 }) / at("cradled")).toBeCloseTo(0.76, 2);
    expect(at("triangular", { spacingIn: 0.4 })).toBe(0);
  });

  it("uses the cradled form unless a triangle was entered", () => {
    expect(steelConduitLayout("1/C", "equilateral", true)).toBe("triangular");
    expect(steelConduitLayout("1/C", "equilateral", false)).toBe("cradled");
    expect(steelConduitLayout("1/C", "flat", true)).toBe("cradled");
    expect(steelConduitLayout("1/C", "cradled", true)).toBe("cradled");
    expect(steelConduitLayout("3/C", "equilateral", false)).toBe("threeConductor");
  });

  function run(conduitExtra: Record<string, unknown>, circuitExtra: Record<string, unknown> = {}) {
    const parsed = parseProject(project({
      method: "neher-mcgrath",
      solveMode: "C",
      concreteRho: "85 Ccm/W",
      installation: "duct-bank",
      envelope: { width: "16 in", height: "16 in", topDepth: "30 in" },
      conduits: [{ id: "D1", x: "8 in", y: "8 in", innerDiameter: "4.026 in", wallThickness: "0.237 in", wallRho: "2 Ccm/W", metallic: true, ...conduitExtra }],
      circuits: [{
        id: "C1",
        conduitId: "D1",
        currentA: 300,
        loadFactor: 1,
        phases: 3,
        bonding: "both-ends",
        cable: cable({ shield: { form: "tape", meanDiameter: "1.19 in", rdc20: "300 uOhm/ft" } }),
        ...circuitExtra,
      }],
    }));
    expect(parsed.ok, parsed.errors.map((e) => e.message).join(";")).toBe(true);
    const report = solveBank(parsed.banks[0]!, { b8Comparison: false });
    expect(report.normal!.final).toBe(true);
    return { report, row: report.normal!.conductors[0]!, flags: report.normal!.exampleData };
  }

  it("raises skin, proximity and shield loss by 1.7 in magnetic conduit only", () => {
    const steel = run({ magnetic: true, pipeLossFactor: 0 }).row;
    const plain = run({ magnetic: false }).row;
    // The ratios are taken at slightly different temperatures.
    for (const key of ["ycs", "ycp", "ysc", "yse"] as const) {
      expect(plain[key]).toBeGreaterThan(0);
      expect(Math.abs(steel[key] / plain[key] / 1.7 - 1), key).toBeLessThan(0.03);
    }
    expect(steel.b8!.ysc / plain.b8!.ysc / 1.7).toBeCloseTo(1, 1);
    expect(steel.racMicroOhmPerFt / steel.rdcMicroOhmPerFt).toBeCloseTo(1 + steel.ycs + steel.ycp, 9);
    expect(steel.temperatureC!).toBeGreaterThan(plain.temperatureC!);
    expect(plain.yp).toBe(0);
  });

  it("puts the wall loss on the conductor Rdc in the solve, and an override replaces it", () => {
    const { report } = run({ magnetic: true });
    expect(report.assumptions.join(" ")).toContain(STEEL_CONDUIT_LOSS_SOURCE);
    const wall = (arrangement: string | undefined) => {
      const { row } = run({ magnetic: true }, { arrangement, phaseSpacing: "1.3 in" });
      return row.yp * row.rdcMicroOhmPerFt;
    };
    expect(wall("equilateral")).toBeCloseTo(0.89 * 1.3 - 0.115 * 4.026, 6);
    expect(wall("cradled")).toBeCloseTo(0.34 * 1.3 + 0.175 * 4.026, 6);
    expect(wall(undefined)).toBeCloseTo(0.34 * 1.3 + 0.175 * 4.026, 6);
    expect(run({ magnetic: true, pipeLossFactor: 0.02 }).row.yp).toBe(0.02);
  });

  it("does not warn about the arrangement in steel conduit where the drawing shows it", () => {
    const warned = (conduit: Record<string, unknown>, circuit: Record<string, unknown> = {}) =>
      run(conduit, circuit).report.warnings.filter((issue) => issue.code === "STEEL_ARRANGEMENT").length;
    expect(warned({ magnetic: true })).toBe(0);
    expect(warned({ magnetic: true }, { arrangement: "equilateral" })).toBe(0);
    expect(warned({ magnetic: true }, { arrangement: "cradled" })).toBe(0);
    expect(warned({ magnetic: true, pipeLossFactor: 0.02 })).toBe(0);
    expect(warned({ magnetic: true }, { construction: "3/C", overallDiameter: "3 in" })).toBe(0);
    expect(warned({ magnetic: false })).toBe(0);
  });

  it("calculates a missing arrangement as it is drawn", () => {
    // 1.189 in cables: 3.4 across in the 4.026 in conduit, 2.44 in the 2.9 in one.
    for (const [bore, drawn, other] of [["4.026 in", "cradled", "equilateral"], ["2.9 in", "equilateral", "cradled"]] as const) {
      for (const magnetic of [true, false]) {
        const at = (arrangement?: string) => run({ innerDiameter: bore, magnetic }, { arrangement });
        expect(at().row.temperatureC).toBe(at(drawn).row.temperatureC);
        expect(at().row.racMicroOhmPerFt).toBe(at(drawn).row.racMicroOhmPerFt);
        expect(at().row.ysc).toBe(at(drawn).row.ysc);
        expect(at().row.ysc).not.toBe(at(other).row.ysc);
        expect(at().report.assumptions.join(" ")).toContain("No cable arrangement is entered for circuit C1. The cables are calculated as drawn");
        expect(at(drawn).report.assumptions.join(" ")).not.toContain("No cable arrangement is entered");
      }
    }
    expect(restingArrangement(4.026, 1.189)).toBe("cradled");
    expect(restingArrangement(2.9, 1.189)).toBe("equilateral");
  });

  it("draws the phase cables in the entered arrangement with a ground beside them", () => {
    const phases = ["A", "B", "C"].map((id) => ({ id, diameter: 1.28, phase: true })), all = [...phases, { id: "G", diameter: 0.908 }];
    for (const arrangement of ["equilateral", "cradled", null] as const) {
      const alone = packDuct(6, phases, arrangement), drawn = packDuct(6, all, arrangement);
      expect(drawn.items.slice(0, 3)).toEqual(alone.items);
      expect(drawn.unplaced).toEqual([]);
      const ground = drawn.items.find((item) => item.id === "G")!;
      expect(Math.hypot(ground.x, ground.y) + ground.r).toBeLessThanOrEqual(3 + 1e-6);
      for (const item of alone.items) expect(Math.hypot(ground.x - item.x, ground.y - item.y)).toBeGreaterThanOrEqual(ground.r + item.r - 1e-6);
    }
  });

  it("flags trade-size conduit as an extrapolation", () => {
    const flag = run({ magnetic: true }).flags.find((item) => item.quantity === "steelConduitLoss");
    expect(flag?.label).toBe("EXAMPLE DATA");
    expect(flag?.reason).toBe(STEEL_CONDUIT_EXTRAPOLATED);
    expect(run({ magnetic: false }).flags.some((item) => item.quantity === "steelConduitLoss")).toBe(false);
  });
});

describe("RGS steel wall thermal resistance", () => {
  const doIn = 4.5;
  const diIn = 4.05;
  const wallIn = 0.225;

  function steelBank(conduitExtra: Record<string, unknown> = {}) {
    return project({
      method: "neher-mcgrath",
      solveMode: "B",
      concreteRho: "85 Ccm/W",
      installation: "duct-bank",
      envelope: { width: "16 in", height: "16 in", topDepth: "30 in" },
      conduits: [{
        id: "D1",
        x: "8 in",
        y: "8 in",
        innerDiameter: `${diIn} in`,
        wallThickness: `${wallIn} in`,
        metallic: true,
        magnetic: true,
        ...conduitExtra,
      }],
      circuits: [{
        id: "C1",
        conduitId: "D1",
        role: "solve-for",
        loadFactor: 1,
        phases: 3,
        arrangement: "equilateral",
        bonding: "none",
        cable: cable({ tempEmergC: 90, tempEmergSource: "user" }),
      }],
    });
  }

  it("defaults an omitted wallRho to 0.020 K·m/W and uses the cylindrical wall", () => {
    expect(STEEL_WALL_THERMAL_RESISTIVITY_KM_PER_W).toBe(0.02);
    expect(STEEL_WALL_THERMAL_RESISTIVITY_SOURCE).toContain("7327694084");
    expect(STEEL_WALL_THERMAL_RESISTIVITY_SOURCE).toContain("2.0 °C·cm/W");
    const parsed = parseProject(steelBank());
    expect(parsed.ok, parsed.errors.map((e) => e.message).join(";")).toBe(true);
    expect(parsed.banks[0]!.conduits[0]!.wallRhoKmPerW).toBe(0.02);
    expect(parsed.assumptions.join(" ")).toContain(STEEL_WALL_THERMAL_RESISTIVITY_SOURCE);

    const report = solveBank(parsed.banks[0]!, { b8Comparison: false });
    const normal = report.normal!;
    expect(normal.final).toBe(true);
    const phase = normal.conductors.find((c) => c.kind === "phase")!;
    const perTotal = cylindricalResistance(2, doIn, diIn);
    expect(phase.thermal.rductTotal.thermalOhmFoot).toBeCloseTo(perTotal, 8);
    expect(phase.thermal.rd.thermalOhmFoot).toBeCloseTo(3 * perTotal, 8);
    expect(phase.thermal.rductTotal.kelvinMeterPerWatt).toBeCloseTo(perTotal * 0.3048, 8);
    expect(report.assumptions.join(" ")).toContain("T = (ρ_th / 2π) · ln(Do/Di)");
    // 464.07 A before the 2026-12-22 steel conduit loss correction.
    expect(phase.currentA).toBeCloseTo(457.15537, 4);
  });

  it("keeps a supplied wallRho and still uses the cylindrical steel wall", () => {
    const parsed = parseProject(steelBank({ wallRho: "400 Ccm/W" }));
    expect(parsed.ok).toBe(true);
    expect(parsed.banks[0]!.conduits[0]!.wallRhoKmPerW).toBeCloseTo(4, 8);
    expect(parsed.assumptions.join(" ")).not.toContain(STEEL_WALL_THERMAL_RESISTIVITY_SOURCE);
    const phase = solveBank(parsed.banks[0]!, { b8Comparison: false }).normal!.conductors.find((c) => c.kind === "phase")!;
    const perTotal = cylindricalResistance(400, doIn, diIn);
    expect(phase.thermal.rductTotal.thermalOhmFoot).toBeCloseTo(perTotal, 8);
    expect(phase.thermal.rductTotal.thermalOhmFoot).not.toBeCloseTo(ductWallPerTotalWatt(400, wallIn, doIn), 6);
  });

  it("still requires wallRho when the conduit is not magnetic steel", () => {
    for (const flags of [
      { metallic: false, magnetic: false },
      { metallic: true, magnetic: false },
    ]) {
      const parsed = parseProject(steelBank(flags));
      expect(parsed.ok, JSON.stringify(flags)).toBe(false);
      expect(parsed.errors.some((e) => e.path?.endsWith("wallRho"))).toBe(true);
    }
  });
});

describe("phase labels in the sheath matrix", () => {
  function split(phases: string[]) {
    return parseProject(project({
      method: "neher-mcgrath",
      solveMode: "C",
      concreteRho: "85 Ccm/W",
      installation: "duct-bank",
      envelope: { width: "24 in", height: "16 in", topDepth: "30 in" },
      conduits: [
        { id: "D1", x: "4 in", y: "8 in", ...duct },
        { id: "D2", x: "16 in", y: "8 in", ...duct },
      ],
      circuits: [{
        id: "C1",
        role: "solve-for",
        currentA: 300,
        loadFactor: 1,
        bonding: "both-ends",
        arrangement: "flat",
        placements: phases.map((phase, index) => ({ phase, conduitId: index === 0 ? "D1" : "D2" })),
        cable: cable({
          shield: { form: "tape", meanDiameter: "1.05 in", rdc20: "200 uOhm/ft", alphaPerC: 0.00393 },
        }),
      }],
    }));
  }

  it("changes circulating loss when the two cables are the same phase", () => {
    const opposed = split(["A", "B"]);
    const same = split(["A", "A"]);
    expect(opposed.ok, opposed.errors.map((e) => e.message).join(";")).toBe(true);
    expect(same.ok, same.errors.map((e) => e.message).join(";")).toBe(true);
    const yOpposed = solveBank(opposed.banks[0]!, { b8Comparison: false }).normal!.conductors.map((c) => c.ysc);
    const ySame = solveBank(same.banks[0]!, { b8Comparison: false }).normal!.conductors.map((c) => c.ysc);
    expect(Math.abs(ySame[0]! - yOpposed[0]!)).toBeGreaterThan(0.05);
    expect(ySame[0]).toBeCloseTo(ySame[1]!, 4);
  });
});

describe("collinear ducts", () => {
  it("uses the flat pitch, including a vertical column", () => {
    const parsed = parseProject(project({
      method: "neher-mcgrath",
      solveMode: "C",
      concreteRho: "85 Ccm/W",
      installation: "duct-bank",
      envelope: { width: "16 in", height: "24 in", topDepth: "30 in" },
      conduits: [
        { id: "D1", x: "8 in", y: "4 in", ...duct },
        { id: "D2", x: "8 in", y: "10 in", ...duct },
        { id: "D3", x: "8 in", y: "16 in", ...duct },
      ],
      circuits: [{
        id: "C1",
        role: "solve-for",
        currentA: 250,
        loadFactor: 1,
        bonding: "both-ends",
        arrangement: "equilateral",
        placements: [
          { phase: "A", conduitId: "D1" },
          { phase: "B", conduitId: "D2" },
          { phase: "C", conduitId: "D3" },
        ],
        cable: cable({
          shield: { form: "tape", meanDiameter: "1.05 in", rdc20: "300 uOhm/ft" },
        }),
      }],
    }));
    expect(parsed.ok, parsed.errors.map((e) => e.message).join(";")).toBe(true);
    const row = solveBank(parsed.banks[0]!, { b8Comparison: false }).normal!.conductors[0]!;
    const flat = 52.92 * Math.log10((2 * 6) / 1.05);
    const gmd = 52.92 * Math.log10((2 * (6 * 6 * 12) ** (1 / 3)) / 1.05);
    expect(row.b8!.geometry).toBe("flat");
    expect(row.b8!.xmMicroOhmPerFt).toBeCloseTo(flat, 4);
    expect(Math.abs(row.b8!.xmMicroOhmPerFt - gmd)).toBeGreaterThan(1);
    expect(row.b8!.note).toContain("Collinear");
  });
});

describe("concentric neutral", () => {
  function bank(fraction: number | null, wire: boolean) {
    return parseProject(project({
      method: "neher-mcgrath",
      solveMode: "C",
      concreteRho: "85 Ccm/W",
      installation: "duct-bank",
      envelope: { width: "16 in", height: "16 in", topDepth: "30 in" },
      conduits: [{ id: "D1", x: "8 in", y: "8 in", ...duct }],
      circuits: [{
        id: "C1",
        conduitId: "D1",
        role: "solve-for",
        currentA: 200,
        loadFactor: 1,
        phases: 3,
        arrangement: "equilateral",
        bonding: "none",
        ...(fraction == null ? {} : { neutral: { currentCarrying: true, currentFraction: fraction } }),
        cable: cable({
          shield: wire
            ? { form: "wires", meanDiameter: "1.30 in", wireSize: "0.10 in", rdc20: "500 uOhm/ft", alphaPerC: 0.00393 }
            : { form: "tape", meanDiameter: "1.30 in", thickness: "0.01 in", rdc20: "500 uOhm/ft" },
          jacketThickness: "0.08 in",
        }),
      }],
    }));
  }

  it("puts the neutral current in the wires and does not add a cable to Re", () => {
    const withNeutral = bank(0.5, true);
    const plain = bank(null, true);
    expect(withNeutral.ok, withNeutral.errors.map((e) => e.message).join(";")).toBe(true);
    const core = withNeutral.banks[0]!.conductors[0]!;
    expect(core.jacketInnerDiameterM).toBeCloseTo(1.4 * 0.0254, 5);
    expect(core.jacketOuterDiameterM).toBeCloseTo(1.56 * 0.0254, 5);
    expect(withNeutral.banks[0]!.conductors.some((c) => c.kind === "neutral")).toBe(false);
    const loaded = solveBank(withNeutral.banks[0]!, { b8Comparison: false }).normal!;
    const bare = solveBank(plain.banks[0]!, { b8Comparison: false }).normal!;
    const phase = loaded.conductors.find((c) => c.phase === "A")!;
    const rs = 500e-6 * (1 + 0.00393 * ((phase.temperatures.shieldC ?? 75) - 20));
    const inShield = 0.5 * 200 / 3;
    expect(phase.losses.shieldWPerFt).toBeCloseTo(inShield * inShield * rs, 4);
    expect(phase.thermal.re.thermalOhmFoot).toBeCloseTo(bare.conductors[0]!.thermal.re.thermalOhmFoot, 4);
    expect(loaded.conductors.filter((c) => c.kind === "phase")).toHaveLength(3);
  });
});

describe("shielded three-conductor thermal path", () => {
  it("reports core geometric factor, filler, and overall jacket", () => {
    // Southwire SPEC 46402, catalog 958330, page 2, revision Oct. 23, 2026
    // (1.000.005). Library row SW-46402-500-958330 in data/cables/M2.json.
    // Printed: conductor 0.789 in, insulation OD 1.252 in, insulation-shield
    // OD 1.312 in, copper tape 5 mil, jacket 135 mil, overall 3.162 in,
    // Rdc 0.021 ohm/kft at 25 °C, normal temperature 105 °C. 3/C Cu 500 kcmil,
    // 15 kV 133%. The tape mean diameter is the printed insulation-shield OD
    // plus one tape thickness (1.317 in). Dcore is that mean plus the tape
    // thickness (1.322 in). Dunder is the printed overall OD minus twice the
    // printed jacket thickness. Insulation and jacket thermal resistivity,
    // and the shield DC resistance, are not on the sheet: EXAMPLE DATA.
    const tapeIn = 0.005;
    const insShieldOdIn = 1.312;
    const meanShieldIn = insShieldOdIn + tapeIn;
    const dCore = meanShieldIn + tapeIn;
    const jacketIn = 0.135;
    const overallIn = 3.162;
    const condIn = 0.789;
    const insOdIn = 1.252;
    const dUnder = overallIn - 2 * jacketIn;
    const rdc20OhmPerKft = 0.021 / (1 + CU_ALPHA_PER_C * (25 - 20));
    const parsed = parseProject(project({
      method: "neher-mcgrath",
      solveMode: "B",
      concreteRho: "85 Ccm/W",
      installation: "duct-bank",
      envelope: { width: "16 in", height: "16 in", topDepth: "30 in" },
      conduits: [{ id: "D1", x: "8 in", y: "8 in", ...duct }],
      circuits: [{
        id: "C1",
        conduitId: "D1",
        role: "solve-for",
        loadFactor: 1,
        phases: 3,
        construction: "3/C",
        overallDiameter: `${overallIn} in`,
        bonding: "none",
        cable: cable({
          conductorDiameter: `${condIn} in`,
          insulationOuterDiameter: `${insOdIn} in`,
          insulationRho: "500 Ccm/W",
          jacketRho: "600 Ccm/W",
          jacketThickness: `${jacketIn} in`,
          tempNormalC: 105,
          rdc20: `${rdc20OhmPerKft} ohm/kft`,
          shield: {
            form: "tape",
            thickness: `${tapeIn} in`,
            meanDiameter: `${meanShieldIn} in`,
            rdc20: "1000 uOhm/ft",
          },
        }),
      }],
    }));
    expect(parsed.ok, parsed.errors.map((e) => e.message).join(";")).toBe(true);
    const core = parsed.banks[0]!.conductors[0]!;
    expect(core.conductorDiameterM).toBeCloseTo(condIn * 0.0254, 6);
    expect(core.insulationOuterDiameterM).toBeCloseTo(insOdIn * 0.0254, 6);
    expect(core.shield!.meanDiameterM).toBeCloseTo(meanShieldIn * 0.0254, 6);
    expect(parsed.banks[0]!.circuits[0]!.overallDiameterM).toBeCloseTo(overallIn * 0.0254, 6);
    const normal = solveBank(parsed.banks[0]!, { b8Comparison: false }).normal!;
    expect(normal.final).toBe(true);
    const phase = normal.conductors[0]!;
    const g = Math.log10(insOdIn / condIn);
    const ratio = dUnder / dCore;
    expect(ratio).toBeLessThan(2.3);
    expect(ratio).toBeGreaterThan(2.155);
    expect(phase.thermal.coreAssembly).toBe("screened");
    expect(phase.thermal.geometricFactorG).toBeCloseTo(g, 5);
    expect(phase.thermal.ri.thermalOhmFoot).toBeCloseTo(cylindricalResistance(500, insOdIn, condIn), 4);
    expect(phase.thermal).not.toHaveProperty("screeningFactor");
    expect(phase.thermal.rj.thermalOhmFoot).toBe(0);
    // Three phases, filler at the insulation's 5 K·m/W, stated as R = ρf/(6π)·G2.
    expect(phase.thermal.rFiller.kelvinMeterPerWatt).toBeCloseTo((3 * 5 * phase.thermal.fillerGeometricFactorG2) / (6 * Math.PI), 6);
    expect(phase.thermal.rFiller.thermalOhmFoot).toBeCloseTo(kmPerWToThermalOhmFt(phase.thermal.rFiller.kelvinMeterPerWatt), 6);
    expect(phase.thermal.rJacketOverall.thermalOhmFoot).toBeCloseTo(3 * 0.012 * 600 * Math.log10(overallIn / dUnder), 4);
    expect(normal.assumptions.some((line) => line.includes(FILLER_RHO_SOURCE))).toBe(true);
    expect(normal.exampleData.some((flag) => flag.quantity === "G2")).toBe(false);
    const phases = normal.conductors.filter((row) => row.kind === "phase");
    const perTotal = (phase.thermal.rFiller.thermalOhmFoot + phase.thermal.rJacketOverall.thermalOhmFoot) / phases.length;
    const totalW = phases.reduce((sum, row) => sum + row.losses.conductorWPerFt + row.losses.shieldWPerFt, 0);
    const coreSurface = phase.temperatureC! - phase.losses.conductorWPerFt * phase.thermal.ri.thermalOhmFoot;
    const overall = coreSurface - totalW * perTotal;
    expect(phase.temperatures.cableSurfaceC).toBeCloseTo(overall, 4);
    expect(phase.temperatures.cableSurfaceC!).toBeLessThan(coreSurface - 0.01);
    const rgap = phase.thermal.rsd.thermalOhmFoot / phases.length;
    const gapDrop = totalW * rgap;
    const surface = phase.temperatures.cableSurfaceC!;
    const gapMean = phase.temperatures.gapMeanC!;
    expect(gapMean).toBeLessThan(surface);
    expect(gapMean).toBeGreaterThan(surface - gapDrop);
  });
});

describe("air-gap correlation range", () => {
  it("cites the warning as engineer direction and keeps the 1 in / 10 °C / 40 °C thresholds", () => {
    expect(GAP_FIT_MIN_DIAMETER_IN).toBe(1);
    expect(GAP_FIT_DROP_LOW_C).toBe(10);
    expect(GAP_FIT_DROP_HIGH_C).toBe(40);
    expect(AIR_GAP_RANGE_SOURCE).toBe(
      "The range that sets off this warning is the project's own choice and has no published source",
    );
    const parsed = parseProject(project({
      method: "neher-mcgrath",
      solveMode: "C",
      concreteRho: "85 Ccm/W",
      installation: "duct-bank",
      envelope: { width: "16 in", height: "16 in", topDepth: "30 in" },
      conduits: [{ id: "D1", x: "8 in", y: "8 in", ...duct }],
      circuits: [{
        id: "C1",
        conduitId: "D1",
        role: "solve-for",
        currentA: 10,
        loadFactor: 1,
        phases: 1,
        bonding: "none",
        cable: cable({ conductorDiameter: "0.10 in", insulationThickness: "0.03 in", sizeKcmil: 6.53 }),
      }],
    }));
    expect(parsed.ok, parsed.errors.map((e) => e.message).join(";")).toBe(true);
    const report = solveBank(parsed.banks[0]!, { b8Comparison: false });
    const normal = report.normal!;
    const warning = normal.warnings.find((item) => item.code === "AIR_GAP_RANGE");
    expect(warning?.message).toContain(AIR_GAP_RANGE_SOURCE);
    expect(warning?.message).not.toContain("EXAMPLE DATA");
    expect(normal.errors.some((item) => item.code === "AIR_GAP_RANGE")).toBe(false);
    expect(report.errors.some((item) => item.code === "AIR_GAP_RANGE")).toBe(false);
    expect(normal.exampleData.some((flag) => /gap/i.test(flag.quantity) || /gap/i.test(flag.reason))).toBe(false);
  });

  it("warns, and names the conduit, when the equivalent diameter is under 1 in", () => {
    const parsed = parseProject(project({
      method: "neher-mcgrath",
      solveMode: "C",
      concreteRho: "85 Ccm/W",
      installation: "duct-bank",
      envelope: { width: "16 in", height: "16 in", topDepth: "30 in" },
      conduits: [{ id: "D1", x: "8 in", y: "8 in", ...duct }],
      circuits: [{
        id: "C1",
        conduitId: "D1",
        role: "solve-for",
        currentA: 10,
        loadFactor: 1,
        phases: 1,
        bonding: "none",
        cable: cable({ conductorDiameter: "0.10 in", insulationThickness: "0.03 in", sizeKcmil: 6.53 }),
      }],
    }));
    expect(parsed.ok, parsed.errors.map((e) => e.message).join(";")).toBe(true);
    const normal = solveBank(parsed.banks[0]!, { b8Comparison: false }).normal!;
    const warning = normal.warnings.find((item) => item.code === "AIR_GAP_RANGE");
    expect(warning?.message).toContain("Conduit D1 at x 8.0 in, depth 38.0 in");
    expect(warning?.message).toContain("under 1 in");
    expect(warning?.message).toContain(AIR_GAP_RANGE_SOURCE);
    expect(warning?.message).not.toContain("EXAMPLE DATA");
    expect(normal.conductors[0]!.currentA).toBeCloseTo(10, 4);
  });

  it("warns when the cable-to-duct drop is far from 20 C and does not change the gap formula", () => {
    const parsed = parseProject(project({
      method: "neher-mcgrath",
      solveMode: "C",
      concreteRho: "85 Ccm/W",
      installation: "duct-bank",
      envelope: { width: "16 in", height: "16 in", topDepth: "30 in" },
      conduits: [{ id: "D1", x: "4 in", y: "6 in", ...duct }],
      circuits: [{
        id: "C1",
        conduitId: "D1",
        role: "solve-for",
        currentA: 5,
        loadFactor: 1,
        phases: 1,
        bonding: "none",
        cable: cable(),
      }],
    }));
    expect(parsed.ok, parsed.errors.map((e) => e.message).join(";")).toBe(true);
    const normal = solveBank(parsed.banks[0]!, { b8Comparison: false }).normal!;
    const warning = normal.warnings.find((item) => item.code === "AIR_GAP_RANGE");
    expect(warning?.message).toContain("Conduit D1 at x 4.0 in, depth 36.0 in");
    expect(warning?.message).toContain("far from 20");
    expect(warning?.message).not.toContain("under 1 in");
    expect(warning?.message).toContain(AIR_GAP_RANGE_SOURCE);
    expect(warning?.message).not.toContain("EXAMPLE DATA");
    const tm = normal.conductors[0]!.temperatures.gapMeanC!;
    const ds = 0.813 + 2 * 0.188;
    const hand = 17 / (1 + (2.3 + 0.024 * tm) * ds);
    expect(normal.conductors[0]!.thermal.rsd.thermalOhmFoot).toBeCloseTo(hand, 4);
  });
});

describe("CLI stdout", () => {
  it("returns the whole JSON when the pipe is not read immediately", async () => {
    const bank = project({
      method: "neher-mcgrath",
      solveMode: "C",
      concreteRho: "85 Ccm/W",
      installation: "duct-bank",
      envelope: { width: "110 in", height: "20 in", topDepth: "30 in" },
      conduits: Array.from({ length: 16 }, (_, i) => ({
        id: `D${i + 1}`,
        x: `${4 + i * 6} in`,
        y: "8 in",
        ...duct,
      })),
      circuits: Array.from({ length: 16 }, (_, i) => ({
        id: `C${i + 1}`,
        conduitId: `D${i + 1}`,
        currentA: 150,
        loadFactor: 1,
        phases: 3,
        bonding: "none",
        cable: cable(),
      })),
    });
    const dir = mkdtempSync(join(tmpdir(), "duc-cli-"));
    const file = join(dir, "bank.json");
    writeFileSync(file, JSON.stringify(bank));
    const child = spawn(process.execPath, ["--experimental-strip-types", "tools/run-bank.ts", file], {
      stdio: ["ignore", "pipe", "pipe"],
    });
    child.stdout.pause();
    await new Promise((resolve) => setTimeout(resolve, 4000));
    const chunks: Buffer[] = [];
    child.stdout.resume();
    const exitCode = await new Promise<number | null>((resolve, reject) => {
      child.stdout.on("data", (chunk: Buffer) => chunks.push(chunk));
      child.on("error", reject);
      child.on("exit", resolve);
    });
    const text = Buffer.concat(chunks).toString("utf8");
    expect(text.length).toBeGreaterThan(60_000);
    expect(() => JSON.parse(text)).not.toThrow();
    expect(exitCode).toBe(0);
  }, 60_000);
});

describe("default conductor spacing", () => {
  const tape = { form: "tape", meanDiameter: "1.06 in", thickness: "0.005 in", rdc20: "300 uOhm/ft" };

  function solve(construction: "1/C" | "3/C", shield: Record<string, unknown> | null, phaseSpacing?: string) {
    const parsed = parseProject(project({
      method: "neher-mcgrath",
      solveMode: "B",
      concreteRho: "85 Ccm/W",
      installation: "duct-bank",
      envelope: { width: "16 in", height: "16 in", topDepth: "30 in" },
      conduits: [{ id: "D1", x: "8 in", y: "8 in", ...duct }],
      circuits: [{
        id: "C1",
        conduitId: "D1",
        role: "solve-for",
        loadFactor: 1,
        phases: 3,
        construction,
        overallDiameter: construction === "3/C" ? "2.6 in" : undefined,
        phaseSpacing,
        bonding: shield ? "both-ends" : "none",
        cable: cable({
          conductorDiameter: "0.789 in",
          insulationThickness: "0.095 in",
          jacketThickness: "0.11 in",
          ...(shield ? { shield } : {}),
        }),
      }],
    }));
    expect(parsed.ok, parsed.errors.map((e) => e.message).join(";")).toBe(true);
    const normal = solveBank(parsed.banks[0]!, { b8Comparison: false }).normal!;
    expect(normal.final).toBe(true);
    return normal.conductors[0]!;
  }

  it.each([
    // Insulation outside diameter: 0.789 + 2 × 0.095.
    ["3/C unscreened cores", "3/C", null, "0.979 in"],
    // Outside of the copper tape: 1.06 + 0.005.
    ["3/C screened cores", "3/C", tape, "1.065 in"],
    // Outside of the jacket on each cable: 0.979 + 2 × 0.11.
    ["1/C touching cables", "1/C", null, "1.199 in"],
  ] as const)("%s", (_name, construction, shield, spacing) => {
    const omitted = solve(construction, shield);
    const entered = solve(construction, shield, spacing);
    expect(omitted.ycp).toBeCloseTo(entered.ycp, 9);
    expect(omitted.ysc).toBeCloseTo(entered.ysc, 9);
    expect(omitted.currentA!).toBeCloseTo(entered.currentA!, 3);
  });
});
