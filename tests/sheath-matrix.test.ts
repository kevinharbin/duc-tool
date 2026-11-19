// SPDX-License-Identifier: GPL-3.0-only
import { describe, expect, it } from "vitest";
import { phaseAngleDeg, solveSheathCurrents, trefoilYsc } from "../src/engine/sheath.ts";
import { asMicroOhmPerFt } from "../src/engine/units.ts";

describe("sheath matrix", () => {
  it("matches the trefoil closed form for phases A, B, C", () => {
    const s = 1.2;
    const dsm = 1.0;
    const rs = 200;
    const rdc = 50;
    const r = s / Math.sqrt(3);
    const cables = [0, 1, 2].map((i) => {
      const ang = -Math.PI / 2 + (i * 2 * Math.PI) / 3;
      return {
        id: `P${i}`,
        xIn: r * Math.cos(ang),
        yIn: r * Math.sin(ang),
        currentA: 300,
        phaseDeg: phaseAngleDeg(["A", "B", "C"][i]!),
        shieldResistanceMicroOhmPerFt: rs,
        shieldMeanDiameterIn: dsm,
        conductorRdcMicroOhmPerFt: rdc,
      };
    });
    const solved = solveSheathCurrents(cables, 60);
    const hand = trefoilYsc(asMicroOhmPerFt(rs), asMicroOhmPerFt(rdc), s, dsm, 60);
    for (const row of solved) expect(row.ysc).toBeCloseTo(hand, 2);
  });
});
