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
import { besselArgument, besselLossFraction } from "../src/engine/electrical.ts";
import { steelConduitLossFactor, STEEL_RESISTIVITY_OHM_M } from "../src/engine/pipe.ts";
import { solveBank } from "../src/engine/solve.ts";
import { TRIPLEX_DIRECT_BURIED_DIAMETER_FACTOR } from "../src/engine/thermal.ts";
import { asMicroOhmPerFt, ohmPerFtToMicroOhmPerFt } from "../src/engine/units.ts";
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
    const neutral = normal.conductors.find((c) => c.kind === "neutral")!;
    const phase = normal.conductors.find((c) => c.phase === "A")!;
    expect(neutral.currentA).toBeCloseTo(phase.currentA! * 0.5, 2);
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
    const inside = 4.026;
    const wall = 0.237;
    const computed = steelConduitLossFactor({ insideDiameterIn: inside, wallThicknessIn: wall, frequencyHz: 60 });
    const meanM = (inside + wall) * 0.0254;
    const ohmPerM = STEEL_RESISTIVITY_OHM_M / (Math.PI * meanM * wall * 0.0254);
    const argument = besselArgument(ohmPerM, 1, 60);
    const hand = 1.7 * besselLossFraction(argument);
    expect(computed.yp).toBeCloseTo(hand, 8);
    expect(computed.yp).toBeGreaterThan(0);
    const iron = steelConduitLossFactor({ insideDiameterIn: inside, wallThicknessIn: wall, frequencyHz: 60, iron: true });
    expect(iron.yp).toBeCloseTo(0.8 * hand, 8);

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
    const normal = solveBank(parsed.banks[0]!, { b8Comparison: false }).normal!;
    expect(normal.final).toBe(true);
    expect(normal.conductors[0]!.yp).toBeCloseTo(hand, 4);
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
