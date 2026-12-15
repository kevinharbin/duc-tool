// SPDX-License-Identifier: GPL-3.0-only
/**
 * Regressions from local testing, plus the 19 Nov 2026 spec rulings that
 * change a number: diffusivity and the steel-pipe factor.
 */
import { spawn } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { besselArgument, besselLossFraction, CU_ALPHA_PER_C } from "../src/engine/electrical.ts";
import {
  steelConduitLossFactor,
  steelResistivityOhmM,
  STEEL_RESISTIVITY_ALPHA_PER_K,
  STEEL_RESISTIVITY_OHM_M,
  STEEL_RESISTIVITY_SOURCE,
} from "../src/engine/pipe.ts";
import { fillerResistancePerTotalWatt, geometricFactorG2 } from "../src/engine/filler.ts";
import { solveBank } from "../src/engine/solve.ts";
import {
  AIR_GAP_RANGE_SOURCE,
  cylindricalResistance,
  DEFAULT_FILLER_RHO,
  ductWallPerTotalWatt,
  GAP_FIT_DROP_HIGH_C,
  GAP_FIT_DROP_LOW_C,
  GAP_FIT_MIN_DIAMETER_IN,
  STEEL_WALL_THERMAL_RESISTIVITY_KM_PER_W,
  STEEL_WALL_THERMAL_RESISTIVITY_SOURCE,
  TRIPLEX_DIRECT_BURIED_DIAMETER_FACTOR,
} from "../src/engine/thermal.ts";
import { asMicroOhmPerFt, KM_PER_W_PER_CCM, kmPerWToThermalOhmFt, ohmPerFtToMicroOhmPerFt } from "../src/engine/units.ts";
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
  it("runs without a conduit and uses 1.594 times one cable OD", () => {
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

describe("steel conduit pipe loss", () => {
  it("matches the steel-pipe arithmetic and is on without an override", () => {
    expect(STEEL_RESISTIVITY_OHM_M).toBe(1.5e-7);
    expect(STEEL_RESISTIVITY_ALPHA_PER_K).toBe(0.004);
    expect(steelResistivityOhmM(20)).toBe(1.5e-7);
    const at75 = 1.5e-7 * (1 + 0.004 * (75 - 20));
    expect(steelResistivityOhmM(75)).toBeCloseTo(at75, 16);
    expect(STEEL_RESISTIVITY_SOURCE).toContain("secondhand");
    expect(STEEL_RESISTIVITY_SOURCE).toContain("original paper has not yet been checked");
    expect(STEEL_RESISTIVITY_SOURCE).toContain("Not an IEC 60287 table value");
    expect(STEEL_RESISTIVITY_SOURCE).toContain("Meyerhoff");

    const inside = 4.026;
    const wall = 0.237;
    const atRho = (rho: number) => {
      const meanM = (inside + wall) * 0.0254;
      const ohmPerM = rho / (Math.PI * meanM * wall * 0.0254);
      return 1.7 * besselLossFraction(besselArgument(ohmPerM, 1, 60));
    };
    const cold = steelConduitLossFactor({ insideDiameterIn: inside, wallThicknessIn: wall, frequencyHz: 60 });
    expect(cold.resistivityOhmM).toBe(STEEL_RESISTIVITY_OHM_M);
    expect(cold.yp).toBeCloseTo(atRho(STEEL_RESISTIVITY_OHM_M), 8);
    expect(cold.yp).toBeGreaterThan(0);
    const hot = steelConduitLossFactor({ insideDiameterIn: inside, wallThicknessIn: wall, frequencyHz: 60, temperatureC: 75 });
    expect(hot.resistivityOhmM).toBeCloseTo(at75, 16);
    expect(hot.yp).toBeCloseTo(atRho(at75), 8);
    expect(hot.yp).toBeLessThan(cold.yp);
    const lowerRho = steelConduitLossFactor({
      insideDiameterIn: inside,
      wallThicknessIn: wall,
      frequencyHz: 60,
      resistivityOhmM: 1.2e-7,
    });
    const higherRho = steelConduitLossFactor({
      insideDiameterIn: inside,
      wallThicknessIn: wall,
      frequencyHz: 60,
      resistivityOhmM: 2.0e-7,
      temperatureC: 90,
    });
    expect(lowerRho.yp).toBeGreaterThan(higherRho.yp);
    expect(higherRho.resistivityOhmM).toBe(2.0e-7);
    const iron = steelConduitLossFactor({ insideDiameterIn: inside, wallThicknessIn: wall, frequencyHz: 60, iron: true });
    expect(iron.yp).toBeCloseTo(0.8 * cold.yp, 8);

    const parsed = parseProject(project({
      method: "neher-mcgrath",
      solveMode: "C",
      concreteRho: "85 Ccm/W",
      installation: "duct-bank",
      envelope: { width: "16 in", height: "16 in", topDepth: "30 in" },
      conduits: [{
        id: "D1",
        x: "8 in",
        y: "8 in",
        innerDiameter: "4.026 in",
        wallThickness: "0.237 in",
        wallRho: "400 Ccm/W",
        metallic: true,
        magnetic: true,
      }],
      circuits: [{
        id: "C1",
        conduitId: "D1",
        currentA: 100,
        loadFactor: 1,
        phases: 3,
        bonding: "none",
        cable: cable(),
      }],
    }));
    expect(parsed.warnings.some((w) => w.code === "YP_OMITTED")).toBe(false);
    const report = solveBank(parsed.banks[0]!, { b8Comparison: false });
    const normal = report.normal!;
    expect(normal.final).toBe(true);
    const wallC = normal.conduits[0]!.wallTempC;
    expect(wallC).toBeGreaterThan(20);
    const atWall = steelConduitLossFactor({
      insideDiameterIn: inside,
      wallThicknessIn: wall,
      frequencyHz: 60,
      temperatureC: wallC,
    });
    expect(normal.conductors[0]!.yp).toBeCloseTo(atWall.yp, 8);
    expect(normal.conductors[0]!.yp).toBeLessThan(cold.yp);
    expect(report.assumptions.join(" ")).toContain(STEEL_RESISTIVITY_SOURCE);
    expect(report.assumptions.join(" ")).toContain("EXAMPLE DATA");
    const ypFlag = normal.exampleData.find((flag) => flag.quantity === "yp");
    expect(ypFlag?.label).toBe("EXAMPLE DATA");
    expect(ypFlag?.reason).toContain("have no recorded source and remain EXAMPLE DATA");
    expect(ypFlag?.reason).toContain(STEEL_RESISTIVITY_SOURCE);
    expect(ypFlag?.reason).not.toContain("no worked case");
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
    expect(phase.currentA).toBeCloseTo(464.07059, 4);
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
    const fillerRhoCcmPerW = DEFAULT_FILLER_RHO.kmPerW / KM_PER_W_PER_CCM;
    expect(DEFAULT_FILLER_RHO.kmPerW).toBe(10);
    expect(fillerRhoCcmPerW).toBe(1000);
    expect(DEFAULT_FILLER_RHO.source).toBe(
      "Engineer direction, Kevin Harbin, issue #9, 2026-12-01; consistent with IEC 60287-2-1 §4.1.2.2.4 (note on filler thermal resistivity)",
    );
    const ratio = dUnder / dCore;
    expect(ratio).toBeLessThan(2.3);
    expect(ratio).toBeGreaterThan(2.155);
    expect(phase.thermal.coreAssembly).toBe("screened");
    const g2 = geometricFactorG2(ratio);
    const fillerLayer = fillerResistancePerTotalWatt(ratio);
    expect(fillerLayer.kmPerW).toBeCloseTo((DEFAULT_FILLER_RHO.kmPerW / (6 * Math.PI)) * g2, 12);
    expect(phase.thermal.fillerGeometricFactorG2).toBeCloseTo(g2, 8);
    expect(phase.thermal.geometricFactorG).toBeCloseTo(g, 5);
    expect(phase.thermal.ri.thermalOhmFoot).toBeCloseTo(cylindricalResistance(500, insOdIn, condIn), 4);
    expect(phase.thermal).not.toHaveProperty("screeningFactor");
    expect(phase.thermal.rj.thermalOhmFoot).toBe(0);
    expect(phase.thermal.rFiller.thermalOhmFoot).toBeCloseTo(3 * kmPerWToThermalOhmFt(fillerLayer.kmPerW), 6);
    expect(phase.thermal.rFiller.kelvinMeterPerWatt).toBeCloseTo(3 * fillerLayer.kmPerW, 6);
    expect(phase.thermal.rJacketOverall.thermalOhmFoot).toBeCloseTo(3 * 0.012 * 600 * Math.log10(overallIn / dUnder), 4);
    const fillerNote = normal.assumptions.find((line) => line.includes("Filler thermal resistivity"));
    expect(fillerNote).toContain("10 K·m/W");
    expect(fillerNote).toContain("1000 °C·cm/W");
    expect(fillerNote).toContain(DEFAULT_FILLER_RHO.source);
    expect(fillerNote).not.toContain("EXAMPLE DATA");
    const g2Flag = normal.exampleData.find((flag) => flag.quantity === "G2");
    expect(g2Flag?.label).toBe("EXAMPLE DATA");
    expect(g2Flag?.reason).toContain("IEC-style, unverified");
    expect(g2Flag?.reason).toContain("§4.1.2.3.1");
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
      "Engineer direction: K. Harbin, issue #6, 2026-12-14 (no published source)",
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
