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
    const ysc = circulatingLossFraction(200, 50, xm.microOhmPerFt);
    expect(ysc).toBeCloseTo(0.099, 4);
    const factor = b8Factor(0.05, ysc, "both-ends");
    expect(factor).toBeCloseTo(0.955949, 5);
    const pct = (100 * Math.abs(factor - 0.955949)) / 0.955949;
    console.log(`B.8 flat: Xm expected 31.861015 computed ${xm.microOhmPerFt.toFixed(6)} µΩ/ft; factor expected 0.955949 computed ${factor.toFixed(6)}; error ${pct.toFixed(4)}%`);
    expect(pct).toBeLessThan(0.1);
  });

  it("equilateral geometry", () => {
    const xm = shieldMutualReactance({
      geometry: "equilateral",
      spacingIn: 1.5,
      shieldMeanDiameterIn: 1.1,
      conduitInsideDiameterIn: null,
      frequencyHz: 60,
    });
    // 52.92 * log10(1.5/1.1) = 7.128249
    expect(xm.microOhmPerFt).toBeCloseTo(7.128249, 4);
    const ysc = circulatingLossFraction(150, 40, xm.microOhmPerFt);
    expect(ysc).toBeCloseTo(0.00845, 4);
    expect(b8Factor(0.04, ysc, "both-ends")).toBeCloseTo(0.995962, 4);
  });

  it("cradled geometry uses the spec expression", () => {
    const xm = shieldMutualReactance({
      geometry: "cradled",
      spacingIn: 1.2,
      shieldMeanDiameterIn: 1,
      conduitInsideDiameterIn: 5,
      frequencyHz: 60,
    });
    // 52.92 * log10( (2.52*1.2/1)^6 * sqrt(1 - (1.2/3.8)^2) ) = 151.387122
    expect(xm.fellBack).toBe(false);
    expect(xm.microOhmPerFt).toBeCloseTo(151.387122, 3);
    const ysc = circulatingLossFraction(180, 60, xm.microOhmPerFt);
    expect(b8Factor(0.03, ysc, "both-ends")).toBeCloseTo(0.673177, 4);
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
