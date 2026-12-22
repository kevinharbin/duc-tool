// SPDX-License-Identifier: GPL-3.0-only
/**
 * B.8 shield check. The expected numbers are a hand evaluation of Core
 * equations (4) and (5) and the three Xm expressions in section 5.
 * They are not copied from a copyrighted table.
 *
 * Flat worked arithmetic, 60 Hz, S = 2 in, DSM = 1 in, Rs = 200 µΩ/ft,
 * Rdc = 50 µΩ/ft, Yc = 0.05:
 *   Xm = 52.92 * log10(2 * 2 / 1) = 52.92 * log10(4) = 31.861015 µΩ/ft
 *   Ysc = (200/50) * Xm² / (Xm² + 200²) = 0.099000
 *   I2/I1 = sqrt(1.05 / (1.05 + 0.099000)) = 0.955949
 */
import { describe, expect, it } from "vitest";
import { b8Factor, circulatingLossFraction, shieldMutualReactance } from "../src/engine/shield.ts";
import { asMicroOhmPerFt } from "../src/engine/units.ts";

describe("B.8 hand calculation", () => {
  it("flat geometry", () => {
    const xm = shieldMutualReactance({
      geometry: "flat",
      spacingIn: 2,
      shieldMeanDiameterIn: 1,
      conduitInsideDiameterIn: null,
      frequencyHz: 60,
    });
    expect(xm.microOhmPerFt).toBeCloseTo(31.861015, 4);
    const ysc = circulatingLossFraction(asMicroOhmPerFt(200), asMicroOhmPerFt(50), xm.microOhmPerFt);
    expect(ysc).toBeCloseTo(0.099, 4);
    const factor = b8Factor(0.05, ysc, "both-ends");
    expect(factor).toBeCloseTo(0.955949, 5);
    const pct = (100 * Math.abs(factor - 0.955949)) / 0.955949;
    console.log(`B.8 flat: Xm expected 31.861015 computed ${xm.microOhmPerFt.toFixed(6)} µΩ/ft; factor expected 0.955949 computed ${factor.toFixed(6)}; error ${pct.toFixed(4)}%`);
    expect(pct).toBeLessThan(0.1);
  });

  it("equilateral and triplex use 2S/Dsm", () => {
    const spacingIn = 1.5;
    const dsmIn = 1.1;
    const xm = shieldMutualReactance({
      geometry: "equilateral",
      spacingIn,
      shieldMeanDiameterIn: dsmIn,
      conduitInsideDiameterIn: null,
      frequencyHz: 60,
    });
    const expected = 52.92 * Math.log10((2 * spacingIn) / dsmIn);
    const transcribed = 52.92 * Math.log10(spacingIn / dsmIn);
    expect(xm.microOhmPerFt).toBeCloseTo(expected, 6);
    expect(Math.abs(xm.microOhmPerFt - transcribed)).toBeGreaterThan(10);
    const ysc = circulatingLossFraction(asMicroOhmPerFt(150), asMicroOhmPerFt(40), xm.microOhmPerFt);
    const xm2 = expected * expected;
    const hand = (150 / 40) * (xm2 / (xm2 + 150 * 150));
    expect(ysc).toBeCloseTo(hand, 6);
    expect(b8Factor(0.04, ysc, "both-ends")).toBeCloseTo(Math.sqrt(1.04 / (1.04 + hand)), 6);
  });

  it("cradled geometry matches the cable centres", () => {
    const xm = shieldMutualReactance({
      geometry: "cradled",
      spacingIn: 1.2,
      shieldMeanDiameterIn: 1,
      conduitInsideDiameterIn: 5,
      frequencyHz: 60,
    });
    // Three cables on the wall of a 5 in conduit, worked from coordinates.
    const r = (5 - 1.2) / 2;
    const step = 2 * Math.asin(1.2 / 2 / r);
    const at = [-step, 0, step].map((a) => [r * Math.sin(a), r * Math.cos(a)] as const);
    const dist = (i: number, j: number) => Math.hypot(at[i]![0] - at[j]![0], at[i]![1] - at[j]![1]);
    const gmd = Math.cbrt(dist(0, 1) * dist(1, 2) * dist(0, 2));
    const expected = 52.92 * Math.log10((2 * gmd) / 1);
    expect(dist(0, 1)).toBeCloseTo(1.2, 9);
    expect(xm.fellBack).toBe(false);
    // 2.52 is a rounded 2 * 2^(1/3).
    expect(Math.abs(xm.microOhmPerFt - expected) / expected).toBeLessThan(0.001);
    const ysc = circulatingLossFraction(asMicroOhmPerFt(180), asMicroOhmPerFt(60), xm.microOhmPerFt);
    expect(b8Factor(0.03, ysc, "both-ends")).toBeCloseTo(Math.sqrt(1.03 / (1.03 + ysc)), 9);
  });

  it("cradled closes into a triangle when the conduit is too small", () => {
    const at = (conduitInsideDiameterIn: number) => shieldMutualReactance({
      geometry: "cradled",
      spacingIn: 1.2,
      shieldMeanDiameterIn: 1,
      conduitInsideDiameterIn,
      frequencyHz: 60,
    });
    const limit = 1.2 * (1 + 2 / Math.sqrt(3));
    const triangle = 52.92 * Math.log10(2.4);
    expect(at(limit * 0.99).fellBack).toBe(true);
    expect(at(limit * 0.99).microOhmPerFt).toBeCloseTo(triangle, 9);
    expect(at(limit * 1.0001).fellBack).toBe(false);
    expect(Math.abs(at(limit * 1.0001).microOhmPerFt - triangle) / triangle).toBeLessThan(0.001);
  });

  it("single-point and cross-bonded factors are 1", () => {
    expect(b8Factor(0.05, 0.2, "single-point")).toBe(1);
    expect(b8Factor(0.05, 0.2, "cross-bonded")).toBe(1);
    expect(b8Factor(0.05, 0, "none")).toBe(1);
  });

  it("scales Xm with frequency", () => {
    const at60 = shieldMutualReactance({
      geometry: "equilateral",
      spacingIn: 2,
      shieldMeanDiameterIn: 1,
      conduitInsideDiameterIn: null,
      frequencyHz: 60,
    });
    const at50 = shieldMutualReactance({
      geometry: "equilateral",
      spacingIn: 2,
      shieldMeanDiameterIn: 1,
      conduitInsideDiameterIn: null,
      frequencyHz: 50,
    });
    expect(at50.microOhmPerFt).toBeCloseTo(at60.microOhmPerFt * (50 / 60), 6);
  });
});
