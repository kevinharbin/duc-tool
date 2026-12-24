// SPDX-License-Identifier: GPL-3.0-only
/**
 * Neher and McGrath, AIEE 57-660 (1957), Appendix IV: the 69 kV single-conductor
 * example in a 2 × 3 duct bank, and the losses of the pipe-type example. Inputs
 * and results only.
 */
import { describe, expect, it } from "vitest";
import { solveBank } from "../src/engine/index.ts";
import { steelConduitLossFactor } from "../src/engine/pipe.ts";
import { eddyLossFraction, shieldMutualReactance } from "../src/engine/shield.ts";
import { parseProject } from "../src/schema/parse.ts";

const perM = (microOhmPerFt: number) => microOhmPerFt / 1e6 / 0.3048;

function bank() {
  const cable = {
    material: "Cu", sizeKcmil: 1500, layFactor: 1.02, ks: 0.72, kp: 0.8,
    conductorDiameter: "1.543 in", insulationOuterDiameter: "2.113 in", jacketOuterDiameter: "2.373 in",
    // The lead sheath is the outside of the cable, so the jacket layer has no resistance.
    insulationRho: "550 Ccm/W", jacketRho: "0.001 Ccm/W", tempNormalC: 75, voltageClass: "MV",
    ratedKv: 69, permittivity: 3.5, insulationLossFactor: 0.005, dielectricInnerDiameter: "1.543 in", dielectricOuterDiameter: "2.113 in",
    shield: { form: "tape", thickness: "0.13 in", meanDiameter: "2.243 in", rdc20: "113.4 uOhm/ft" },
  };
  const at = { D1: [4.5, 4.5], D2: [4.5, 13.5], D3: [4.5, 22.5], D4: [13.5, 4.5], D5: [13.5, 13.5], D6: [13.5, 22.5] };
  const circuit = (id: string, ducts: string[]) => ({
    id, conduitId: ducts[0], placements: ["A", "B", "C"].map((phase, i) => ({ phase, conduitId: ducts[i] })),
    role: "solve-for", loadFactor: 1, lossFactor: 0.8, arrangement: "equilateral", bonding: "single-point", phases: 3, construction: "1/C", cable,
  });
  const parsed = parseProject({
    fileType: "duc.dbank", schemaVersion: 1, project: { name: "1957", units: "us", codeEdition: "NFPA 70-2026" },
    banks: [{
      id: "B", name: "B", method: "neher-mcgrath", solveMode: "A", frequencyHz: 60, ambientEarthC: "25 C", earthRho: "120 Ccm/W", concreteRho: "85 Ccm/W",
      installation: "duct-bank", envelope: { width: "18 in", height: "27 in", topDepth: "30 in" },
      conduits: Object.entries(at).map(([id, [x, y]]) => ({ id, x: `${x} in`, y: `${y} in`, innerDiameter: "5 in", wallThickness: "0.25 in", wallRho: "480 Ccm/W", metallic: false, magnetic: false })),
      circuits: [circuit("C1", ["D2", "D1", "D3"]), circuit("C2", ["D5", "D6", "D4"])],
    }],
  });
  if (!parsed.ok) throw new Error(parsed.errors.map((e) => e.message).join("; "));
  return solveBank(parsed.banks[0]!, { b8Comparison: false }).normal!;
}

describe("the 1957 paper's worked examples", () => {
  it("gives the 696 A of the duct bank within 1%", () => {
    const result = bank();
    expect(result.final).toBe(true);
    for (const circuit of result.circuits) expect(Math.abs(circuit.currentA! / 696 - 1)).toBeLessThan(0.01);
    const cable = result.conductors.find((row) => row.conduitId === "D2")!;
    expect(cable.ycs).toBeCloseTo(0.075, 2);
    expect(cable.ycp).toBeCloseTo(0.007, 2);
    expect(cable.yse.toFixed(3)).toBe("0.005");
    expect(result.exampleData.some((flag) => flag.quantity === "yse")).toBe(false);
  });

  it("gives its open-shield eddy loss, and less with the shields closed", () => {
    const input = { shieldResistanceOhmPerM: perM(130), conductorRdcOhmPerM: perM(8.6), shieldMeanDiameterM: 2.243 * 0.0254, spacingM: 9 * 0.0254, frequencyHz: 60 };
    const open = eddyLossFraction(input);
    // Its example drops one small term: 396 / (Rs Rdc) · g² (1 + 5 g² / 12), printed as 0.006.
    const g = 2.243 / 18;
    const short = (396 / (130 * 8.6)) * g * g * (1 + (5 / 12) * g * g);
    expect(short.toFixed(3)).toBe("0.006");
    expect(Math.abs(open / short - 1)).toBeLessThan(0.02);
    expect(eddyLossFraction({ ...input, closedShieldReactanceOhmPerM: perM(130) }) / open).toBeCloseTo(0.5, 9);
  });

  it("gives the cradled reactance and steel pipe loss of the pipe-type cable", () => {
    // Its example uses the shortened distance factor of 2.3 and gets 20.0. The full form is 5% higher.
    const xm = shieldMutualReactance({ geometry: "cradled", spacingIn: 2.76, shieldMeanDiameterIn: 2.66, conduitInsideDiameterIn: 8.125, frequencyHz: 60 });
    expect(Math.abs(xm.microOhmPerFt - 20)).toBeLessThan(1);
    expect(steelConduitLossFactor({ layout: "cradled", spacingIn: 2.76, conduitInsideDiameterIn: 8.13, conductorRdcMicroOhmPerFt: 6.35, frequencyHz: 60 })).toBeCloseTo(0.372, 3);
  });
});
