// SPDX-License-Identifier: GPL-3.0-only
import { describe, expect, it } from "vitest";
import {
  FILLER_G2_FIT_TOLERANCE,
  FILLER_RATIO_CHECKED_MIN,
  fillerExampleReason,
  fillerResistancePerTotalWatt,
  geometricFactorG2,
  TOUCHING_CORE_RATIO,
} from "../src/engine/filler.ts";
import { solveConcentricAnnulus, solveTouchingCores } from "../src/engine/filler-fd.ts";
import { solveBank } from "../src/engine/solve.ts";
import { DEFAULT_FILLER_RHO } from "../src/engine/thermal.ts";
import { parseProject } from "../src/schema/parse.ts";

const RATIOS = [2.155, 2.165, 2.2, 2.5, 2.79, 3];

describe("interstitial filler geometric factor", () => {
  it("matches a concentric annulus to the exact logarithm", () => {
    const solved = solveConcentricAnnulus(Math.E, 40, 40);
    expect(Math.abs(solved.g2 / 3 - 1)).toBeLessThan(0.001);
  });

  it("keeps the fit within 0.5% of the finite-volume reference from 2.155 to 3", () => {
    for (const ratio of RATIOS) {
      const solved = solveTouchingCores(ratio, 80, 60);
      const fit = geometricFactorG2(ratio);
      expect(Math.abs(fit / solved.g2 - 1)).toBeLessThan(FILLER_G2_FIT_TOLERANCE);
    }
    const coarse = solveTouchingCores(2.155, 80, 60);
    const fine = solveTouchingCores(2.155, 140, 100);
    expect(Math.abs(coarse.g2 / fine.g2 - 1)).toBeLessThan(FILLER_G2_FIT_TOLERANCE);
    expect(fine.g2).toBeGreaterThan(0);
  });

  it("keeps a positive pocket factor on a tight lay", () => {
    const floor = geometricFactorG2(FILLER_RATIO_CHECKED_MIN);
    expect(floor).toBeGreaterThan(0);
    expect(geometricFactorG2(TOUCHING_CORE_RATIO)).toBeCloseTo(floor, 12);
    expect(geometricFactorG2(2.15)).toBeCloseTo(floor, 12);
    expect(geometricFactorG2(2.16)).toBeGreaterThan(floor);
  });
});

describe("three-core filler assemblies", () => {
  it("uses the tape outside diameter for a screened core and labels G2 EXAMPLE DATA", () => {
    const solved = run({
      shield: { form: "tape", thickness: "0.005 in", meanDiameter: "1.317 in", rdc20: "1000 uOhm/ft" },
    });
    expect(solved.assembly).toBe("screened");
    // Dcore = 1.317 + 0.005. Dunder = 3.162 - 2*0.135.
    const ratio = (3.162 - 0.27) / 1.322;
    expect(solved.g2).toBeCloseTo(geometricFactorG2(ratio), 8);
    expect(solved.rFillerOhmFt).toBeCloseTo(3 * fillerResistancePerTotalWatt(ratio).thermalOhmFt, 6);
    expect(solved.reason).toContain("§4.1.2.3.1");
    expect(solved.reason).toContain("EXAMPLE DATA");
    expect(solved.reason).toContain("IEC-style, unverified");
    expect(solved.rhoNote).not.toContain("EXAMPLE DATA");
  });

  it("uses the insulation diameter for an unscreened jacket-over-cores cable", () => {
    const solved = run({});
    expect(solved.assembly).toBe("unscreened");
    const ratio = (3.162 - 0.27) / 1.252;
    expect(solved.g2).toBeCloseTo(geometricFactorG2(ratio), 8);
    expect(solved.reason).toBe(fillerExampleReason("unscreened"));
    expect(solved.reason).toContain("finite-volume reference only");
    expect(solved.reason).toContain("EXAMPLE DATA");
  });

  it("selects belted from the cable definition", () => {
    const solved = run({ coreAssembly: "belted" });
    expect(solved.assembly).toBe("belted");
    const ratio = (3.162 - 0.27) / 1.252;
    expect(solved.g2).toBeCloseTo(geometricFactorG2(ratio), 8);
    expect(solved.reason).toContain("§4.1.2.2.4");
    expect(solved.reason).toContain("EXAMPLE DATA");
  });

  it("refuses an unknown assembly and keeps ρf at 10 K·m/W", () => {
    expect(DEFAULT_FILLER_RHO.kmPerW).toBe(10);
    const parsed = parseProject(project({ coreAssembly: "polypropylene" }));
    expect(parsed.ok).toBe(false);
    expect(parsed.errors.some((issue) => issue.code === "CORE_ASSEMBLY")).toBe(true);
  });

  it("does not zero the filler when the bore is inside the old 2.15 circle", () => {
    const dCore = 1.322;
    const dUnder = 2.15 * dCore;
    const overall = dUnder + 2 * 0.135;
    const solved = run({
      overallIn: overall,
      shield: { form: "tape", thickness: "0.005 in", meanDiameter: "1.317 in", rdc20: "1000 uOhm/ft" },
    });
    expect(solved.rFillerOhmFt).toBeGreaterThan(0);
    expect(solved.g2).toBeCloseTo(geometricFactorG2(2.155), 8);
  });
});

function run(extra: Record<string, unknown> & { overallIn?: number }): {
  assembly: string | null;
  g2: number;
  rFillerOhmFt: number;
  reason: string;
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
  const flag = normal.exampleData.find((item) => item.quantity === "G2");
  const rhoNote = normal.assumptions.find((line) => line.includes("Filler thermal resistivity")) ?? "";
  return {
    assembly: phase.thermal.coreAssembly,
    g2: phase.thermal.fillerGeometricFactorG2,
    rFillerOhmFt: phase.thermal.rFiller.thermalOhmFoot,
    reason: flag?.reason ?? "",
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
