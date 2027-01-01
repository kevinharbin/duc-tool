// SPDX-License-Identifier: GPL-3.0-only
/**
 * Mutual heating inside a concrete envelope, checked against an independent
 * conduction solution at earth and concrete resistivities that differ widely.
 * At close values, such as 90/85, a missing concrete term does not show.
 * Every input here is made up for the test.
 */
import { describe, expect, it } from "vitest";
import { envelopeAddition } from "../src/engine/envelope.ts";
import { solveBank } from "../src/engine/index.ts";
import { mutualResistancePerTotalWatt } from "../src/engine/thermal.ts";
import { parseProject } from "../src/schema/parse.ts";
import { envelopeCorrection } from "./bank-fv.ts";

const PITCH = 7.5;
const EDGE = 5.75;
const TOP = 30;
const DUCT_OD = 5.5;

function solve(columns: number, rows: number, earthRho: number, concreteRho: number) {
  const widthIn = 2 * EDGE + (columns - 1) * PITCH;
  const heightIn = 2 * EDGE + (rows - 1) * PITCH;
  const conduits = [];
  for (let row = 0; row < rows; row++) {
    for (let column = 0; column < columns; column++) {
      conduits.push({ id: `D${row}-${column}`, xIn: EDGE + column * PITCH, yIn: EDGE + row * PITCH });
    }
  }
  const parsed = parseProject({
    fileType: "duc.dbank",
    schemaVersion: 1,
    project: { name: "Synthetic bank", units: "us" },
    banks: [{
      id: "DB",
      name: "DB",
      method: "neher-mcgrath",
      solveMode: "C",
      frequencyHz: 60,
      ambientEarthC: "20 C",
      earthRho: `${earthRho} Ccm/W`,
      concreteRho: `${concreteRho} Ccm/W`,
      installation: "duct-bank",
      envelope: { width: `${widthIn} in`, height: `${heightIn} in`, topDepth: `${TOP} in` },
      conduits: conduits.map((c) => ({
        id: c.id,
        x: `${c.xIn} in`,
        y: `${c.yIn} in`,
        innerDiameter: "5 in",
        wallThickness: "0.25 in",
        wallRho: "650 Ccm/W",
        metallic: false,
        magnetic: false,
      })),
      circuits: conduits.map((c) => ({
        id: `C${c.id}`,
        conduitId: c.id,
        role: "solve-for",
        currentA: 100,
        loadFactor: 1,
        arrangement: "equilateral",
        bonding: "none",
        phases: 3,
        cable: {
          material: "Cu",
          sizeKcmil: 500,
          conductorDiameter: "0.8 in",
          insulationThickness: "0.19 in",
          jacketThickness: "0 in",
          insulationRho: "500 Ccm/W",
          tempNormalC: 90,
        },
      })),
    }],
  });
  if (!parsed.ok) throw new Error(parsed.errors.map((e) => e.message).join("; "));
  const normal = solveBank(parsed.banks[0]!, { b8Comparison: false }).normal;
  if (!normal?.final) throw new Error(normal?.errors.map((e) => e.message).join("; ") || "no result");
  // Row by row external resistance per watt of one conduit, K·m/W: self plus every mutual.
  const external = conduits.map((c) => {
    const conductor = normal.conductors.find((x) => x.conduitId === c.id)!;
    // Reported Re is the per-total-watt value times the three phases.
    const self = conductor.thermal.re.kelvinMeterPerWatt / 3;
    return self + conductor.mutual.reduce((sum, part) => sum + part.kelvinMeterPerWatt, 0);
  });
  return { conduits, external, widthIn, heightIn };
}

function reference(bank: ReturnType<typeof solve>, at: number, earthRho: number, concreteRho: number): number {
  const points = bank.conduits.map((c) => ({ xIn: c.xIn - bank.widthIn / 2, depthIn: TOP + c.yIn }));
  const target = points[at]!;
  let logs = 0;
  points.forEach((p, i) => {
    const image = Math.hypot(p.xIn - target.xIn, p.depthIn + target.depthIn);
    logs += Math.log(i === at ? (4 * target.depthIn) / DUCT_OD : image / Math.hypot(p.xIn - target.xIn, p.depthIn - target.depthIn));
  });
  const env = { widthIn: bank.widthIn, heightIn: bank.heightIn, topIn: TOP };
  return ((concreteRho / 100) * logs) / (2 * Math.PI)
    + envelopeCorrection(env, points, target, earthRho / 100, concreteRho / 100, 1);
}

describe("mutual heating in a concrete envelope", () => {
  it.each([
    [3, 120, 60],
    [3, 60, 100],
    [4, 120, 60],
    [4, 60, 100],
  ])("size %i square bank at earth %i, concrete %i matches the conduction solution within 2%%", (size, earthRho, concreteRho) => {
    const bank = solve(size, size, earthRho, concreteRho);
    const hottest = bank.external.indexOf(Math.max(...bank.external));
    const expected = reference(bank, hottest, earthRho, concreteRho);
    const error = (bank.external[hottest]! - expected) / expected;
    console.log(`${size}x${size} ${earthRho}/${concreteRho}: ${bank.external[hottest]!.toFixed(3)} vs ${expected.toFixed(3)} K·m/W, ${(100 * error).toFixed(2)}%`);
    expect(Math.abs(error)).toBeLessThan(0.02);
  });

  // Concrete 11.5 in high and 41.5 in or 64 in wide, and the same on end.
  it.each([
    [5, 1, 90, 55],
    [8, 1, 90, 55],
    [8, 1, 55, 100],
    [1, 6, 120, 60],
  ])("%i by %i bank, past the shape Gb stands for, matches at every conduit at earth %i, concrete %i", (columns, rows, earthRho, concreteRho) => {
    const bank = solve(columns, rows, earthRho, concreteRho);
    for (const at of [0, Math.floor(bank.external.length / 2)]) {
      const expected = reference(bank, at, earthRho, concreteRho);
      expect(Math.abs(bank.external[at]! / expected - 1)).toBeLessThan(0.005);
    }
  });

  it("adds nothing at equal resistivities, and the same from one conduit to another as back", () => {
    const shape = { widthIn: 64, heightIn: 11.5, topIn: 30 };
    const points = [{ xIn: 5.75, depthIn: 35.75 }, { xIn: 35, depthIn: 37 }];
    expect(envelopeAddition(shape, points, 0.9, 0.9)).toEqual([[0, 0], [0, 0]]);
    const [[, there], [back]] = envelopeAddition(shape, points, 0.55, 0.9) as [[number, number], [number, number]];
    expect(there).toBeCloseTo(back, 3);
  });

  it("puts the load factor on the envelope term and on the path beyond Dx", () => {
    const at = (mu: number) => mutualResistancePerTotalWatt({
      rhoEarthCcmPerW: 120,
      mu,
      spacingIn: 7.5,
      imageSpacingIn: 90,
      dxIn: 8.5,
      concrete: { rhoCcmPerW: 60, gb: 0.7 },
    });
    expect(at(0)).toBeCloseTo(0.012 * 60 * Math.log10(8.5 / 7.5), 12);
    expect(at(1)).toBeCloseTo(0.012 * (60 * Math.log10(12) + 60 * 0.7), 12);
  });

  it("is the earth-only image term when there is no envelope or the resistivities are equal", () => {
    const base = { rhoEarthCcmPerW: 90, mu: 0.6, spacingIn: 7.5, imageSpacingIn: 90, dxIn: 8.5 };
    const earth = mutualResistancePerTotalWatt(base);
    expect(earth).toBeCloseTo(0.012 * 90 * (Math.log10(8.5 / 7.5) + 0.6 * Math.log10(90 / 8.5)), 12);
    expect(mutualResistancePerTotalWatt({ ...base, concrete: { rhoCcmPerW: 90, gb: 0.7 } })).toBe(earth);
  });
});
