// SPDX-License-Identifier: GPL-3.0-only
import { describe, expect, it } from "vitest";
import { solveBank } from "../src/engine/index.ts";
import { phaseAngleDeg, solveSheathCurrents, trefoilYsc } from "../src/engine/sheath.ts";
import { asMicroOhmPerFt } from "../src/engine/units.ts";
import { parseProject } from "../src/schema/parse.ts";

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

  it("matches the closed form of three cables in a flat row, where the shields differ", () => {
    const [rs, rdc, dsm] = [240, 80, 1.3];
    for (const s of [4, 9, 40]) {
      const cables = ["A", "B", "C"].map((phase, i) => ({ id: phase, xIn: i * s, yIn: 30, currentA: 300, phaseDeg: phaseAngleDeg(phase), shieldResistanceMicroOhmPerFt: rs, shieldMeanDiameterIn: dsm, conductorRdcMicroOhmPerFt: rdc }));
      const xm = 52.92 * Math.log10((2 * s) / dsm);
      const step = 52.92 * Math.log10(2);
      const [p, q] = [rs / (xm + step), rs / (xm - step / 3)];
      const [sum, skew, under] = [p * p + 3 * q * q + 4, 2 * Math.sqrt(3) * (p - q), 4 * (p * p + 1) * (q * q + 1)];
      const hand = [(sum + skew) / under, 1 / (q * q + 1), (sum - skew) / under].map((part) => (part * rs) / rdc);
      solveSheathCurrents(cables, 60).forEach((row, i) => expect(row.ysc).toBeCloseTo(hand[i]!, 6));
    }
  });

  it("gives three cables in one duct the same loss whatever the ducts beside them hold, or how they lie", () => {
    const [s, dsm, rs, rdc] = [2.4, 2.1, 42, 7];
    const hand = trefoilYsc(asMicroOhmPerFt(rs), asMicroOhmPerFt(rdc), s, dsm, 60);
    for (const turn of [0, 0.4, 1.7]) {
      const cables = [0, 1, 2, 3, 4, 5, 6, 7, 8].flatMap((k) => {
        const duct = { id: `D${k}`, xIn: (k % 3) * 8, yIn: 30 + Math.floor(k / 3) * 8 };
        return ["A", "B", "C"].map((phase, i) => {
          const angle = turn * k + (i * 2 * Math.PI) / 3;
          return { id: `${k}${phase}`, xIn: duct.xIn + (s / Math.sqrt(3)) * Math.cos(angle), yIn: duct.yIn + (s / Math.sqrt(3)) * Math.sin(angle), duct, currentA: 300, phaseDeg: phaseAngleDeg(phase), shieldResistanceMicroOhmPerFt: rs, shieldMeanDiameterIn: dsm, conductorRdcMicroOhmPerFt: rdc };
        });
      });
      for (const row of solveSheathCurrents(cables, 60)) expect(row.ysc).toBeCloseTo(hand, 6);
    }
  });

  it("leaves a shield with no other shield to come back in without circulating current", () => {
    const [alone] = solveSheathCurrents([{ id: "A", xIn: 0, yIn: 30, currentA: 300, phaseDeg: 0, shieldResistanceMicroOhmPerFt: 240, shieldMeanDiameterIn: 1.3, conductorRdcMicroOhmPerFt: 80 }], 60);
    expect(alone!.sheathCurrentA).toBeCloseTo(0, 6);
  });

  it("places cradled cables on the conduit wall, with the second one at the bottom", () => {
    const parsed = parseProject({
      fileType: "duc.dbank",
      schemaVersion: 1,
      project: { name: "Synthetic cradle", units: "us" },
      banks: [{
        id: "DB",
        name: "DB",
        method: "neher-mcgrath",
        solveMode: "C",
        frequencyHz: 60,
        ambientEarthC: "20 C",
        earthRho: "90 Ccm/W",
        concreteRho: "60 Ccm/W",
        installation: "duct-bank",
        envelope: { width: "16 in", height: "16 in", topDepth: "30 in" },
        conduits: [{ id: "D1", x: "8 in", y: "8 in", innerDiameter: "5 in", wallThickness: "0.25 in", wallRho: "650 Ccm/W", metallic: false, magnetic: false }],
        circuits: [{
          id: "C1",
          conduitId: "D1",
          role: "solve-for",
          currentA: 300,
          loadFactor: 1,
          phases: 3,
          arrangement: "cradled",
          phaseSpacing: "1.5 in",
          bonding: "both-ends",
          cable: {
            material: "Cu",
            sizeKcmil: 500,
            conductorDiameter: "0.79 in",
            insulationThickness: "0.19 in",
            jacketThickness: "0.1 in",
            insulationRho: "450 Ccm/W",
            jacketRho: "400 Ccm/W",
            tempNormalC: 90,
            shield: { form: "tape", thickness: "0.005 in", meanDiameter: "1.2 in", rdc20: "300 uOhm/ft", alphaPerC: 0 },
          },
        }],
      }],
    });
    expect(parsed.ok, parsed.errors.map((e) => e.message).join("; ")).toBe(true);
    const normal = solveBank(parsed.banks[0]!, { b8Comparison: false }).normal!;
    expect(normal.final).toBe(true);
    const radius = (5 - 1.5) / 2;
    const step = 2 * Math.asin(1.5 / 2 / radius);
    const hand = solveSheathCurrents(normal.conductors.map((row, i) => ({
      id: row.id,
      xIn: radius * Math.sin((i - 1) * step),
      yIn: radius * Math.cos((i - 1) * step),
      currentA: 300,
      phaseDeg: phaseAngleDeg(["A", "B", "C"][i]!),
      shieldResistanceMicroOhmPerFt: 300,
      shieldMeanDiameterIn: 1.2,
      conductorRdcMicroOhmPerFt: row.rdcMicroOhmPerFt,
    })), 60);
    normal.conductors.forEach((row, i) => expect(row.ysc / hand[i]!.ysc).toBeCloseTo(1, 4));
  });
});
