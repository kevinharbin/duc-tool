// SPDX-License-Identifier: GPL-3.0-only
/** Mode A next to the join of the two skin-effect ranges, 2026-12-29. All values are made up. */
import { describe, expect, it } from "vitest";
import { solveBank } from "../src/engine/index.ts";
import { besselLossFraction } from "../src/engine/electrical.ts";
import { parseProject } from "../src/schema/parse.ts";

function solve(ambientC: number, solveMode: string, currentA?: number) {
  const first = 4.75;
  const conduits = [0, 1, 2].flatMap((row) => [0, 1].map((col) => ({
    id: `D${col}${row}`, x: `${first + col * 8} in`, y: `${first + row * 8} in`, innerDiameter: "5 in", wallThickness: "0.25 in", wallRho: "500 Ccm/W", metallic: false, magnetic: false,
  })));
  const parsed = parseProject({
    fileType: "duc.dbank", schemaVersion: 1, project: { name: "x", units: "us" },
    banks: [{
      id: "B", name: "B", frequencyHz: 60, ambientEarthC: `${ambientC} C`, earthRho: "110 Ccm/W", concreteRho: "70 Ccm/W", method: "neher-mcgrath", solveMode, installation: "duct-bank",
      envelope: { width: `${2 * first + 8} in`, height: `${2 * first + 16} in`, topDepth: "30 in" }, conduits,
      circuits: [0, 1].map((col) => ({
        id: `C${col}`, conduitId: `D${col}0`, role: currentA ? "fixed-current" : "solve-for", ...(currentA ? { currentA } : {}), loadFactor: 1, construction: "1/C", arrangement: "equilateral", bonding: "none",
        placements: ["A", "B", "C"].map((phase, row) => ({ phase, conduitId: `D${col}${row}` })),
        cable: { material: "Cu", sizeKcmil: 2000, layFactor: 1.02, ks: 1, kp: 1, conductorDiameter: "1.632 in", insulationOuterDiameter: "2.2 in", jacketOuterDiameter: "2.4 in", insulationRho: "350 Ccm/W", jacketRho: "500 Ccm/W", tempNormalC: 75 },
      })),
    }],
  });
  if (!parsed.ok) throw new Error(parsed.errors[0]!.message);
  return solveBank(parsed.banks[0]!, { b8Comparison: false }).normal!;
}

describe("the join of the two skin-effect ranges", () => {
  it("has no step", () => {
    expect(besselLossFraction(2.8 + 1e-9) - besselLossFraction(2.8)).toBeLessThan(1e-8);
    expect(besselLossFraction(2.9 + 1e-9) - besselLossFraction(2.9 - 1e-9)).toBeLessThan(1e-8);
    for (let x = 2.7; x < 3; x += 0.001) expect(besselLossFraction(x + 0.001)).toBeGreaterThan(besselLossFraction(x));
  });

  it("changes nothing outside x = 2.8 to 2.9", () => {
    for (const x of [1, 2.8]) expect(besselLossFraction(x)).toBe(x ** 4 / (192 + 0.8 * x ** 4));
    for (const x of [2.9, 3.4]) expect(besselLossFraction(x)).toBeCloseTo(-0.136 - 0.0177 * x + 0.0563 * x * x, 12);
  });

  it("settles at every load that puts a cable on it", () => {
    for (let amps = 480; amps <= 560; amps += 0.5) expect(solve(25, "C", amps).final, String(amps)).toBe(true);
  });

  it("gives a mode A rating with a cable at its limit when a search step lands on it", () => {
    // The search doubles 1 A up to 512 A. At about 27 °C ambient that load puts a cable on the join.
    for (let ambient = 26; ambient < 29; ambient += 0.02) {
      const found = solve(ambient, "A");
      expect(found.final).toBe(true);
      expect(Math.max(...found.conductors.map((item) => item.temperatureC!)), ambient.toFixed(2)).toBeCloseTo(75, 1);
    }
    // 150 solves: more time than the default on a busy machine.
  }, 20_000);
});
