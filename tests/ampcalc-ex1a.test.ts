// SPDX-License-Identifier: GPL-3.0-only
/**
 * Public AmpCalc Ex1a (CalcWare sample report, file Ex1a.ugs).
 * Source: https://www.calcware.com/wp-content/uploads/2026/01/report1-1.pdf
 * NEC Detail 3, six ducts, 3-1/C 500 kcmil Cu, 75 °C, earth ρ 90, concrete ρ 85, 20 °C.
 * Published ampacities by row: 295.3 / 258.9 / 276.8 A. Pass target: within 1%.
 * Published intermediates are compared in their own assertions.
 * No NEC table values are stored here.
 */
import { describe, expect, it } from "vitest";
import { solveBank } from "../src/engine/index.ts";
import {
  cylindricalResistance,
  ductWallPerTotalWatt,
  equivalentRadiusIn,
  gapResistancePerTotalWatt,
  GAP_NONMETALLIC_SOLID,
  geometricFactorGb,
} from "../src/engine/thermal.ts";
import { proximityFactor, rdc20OhmPerFt, scaleResistance, skinFactor } from "../src/engine/electrical.ts";
import { parseProject } from "../src/schema/parse.ts";
import { microOhmPerFtToOhmPerM } from "../src/engine/units.ts";

const PUBLISHED = {
  topA: 295.3,
  middleA: 258.9,
  bottomA: 276.8,
  rdcMicroOhmPerFt: 25.729,
  racMicroOhmPerFt: 26.994,
  ycs: 0.0164,
  ycp: 0.0328,
  ri: 0.9905,
  rsd: 4.829,
  rd: 0.966,
  gb: 0.857,
} as const;

function ex1aProject(mode: "A" | "B") {
  const duct = (id: string, x: string, y: string) => ({
    id,
    x,
    y,
    innerDiameter: "5 in",
    wallThickness: "0.25 in",
    wallRho: "650 Ccm/W",
    metallic: false,
    magnetic: false,
  });
  const circuit = (id: string, conduitId: string) => ({
    id,
    conduitId,
    role: "solve-for",
    loadFactor: 1,
    arrangement: "equilateral",
    bonding: "none",
    phases: 3,
    construction: "1/C",
    cable: {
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
    },
  });
  return {
    fileType: "duc.dbank",
    schemaVersion: 1,
    project: { name: "AmpCalc Ex1a", units: "us", codeEdition: "NFPA 70-2026" },
    banks: [
      {
        id: "EX1A",
        name: "EX1A",
        method: "neher-mcgrath",
        solveMode: mode,
        frequencyHz: 60,
        ambientEarthC: "20 C",
        earthRho: "90 Ccm/W",
        concreteRho: "85 Ccm/W",
        diffusivity: { mode: "from-rho" },
        installation: "duct-bank",
        envelope: { width: "19 in", height: "26.5 in", topDepth: "30 in" },
        conduits: [
          duct("D1", "5.75 in", "5.75 in"),
          duct("D2", "13.25 in", "5.75 in"),
          duct("D3", "5.75 in", "13.25 in"),
          duct("D4", "13.25 in", "13.25 in"),
          duct("D5", "5.75 in", "20.75 in"),
          duct("D6", "13.25 in", "20.75 in"),
        ],
        circuits: ["D1", "D2", "D3", "D4", "D5", "D6"].map((conduitId, i) => circuit(`C${i + 1}`, conduitId)),
      },
    ],
  };
}

describe("AmpCalc Ex1a published intermediates", () => {
  it("matches Rdc, skin, proximity and Rac at 75 °C", () => {
    const rdc20 = rdc20OhmPerFt("Cu", 500, 1.02);
    const rdc75 = scaleResistance(rdc20, 0.00393, 20, 75);
    const rdcMicro = rdc75 * 1e6;
    const rdcM = microOhmPerFtToOhmPerM(rdcMicro);
    const ycs = skinFactor(rdcM, 1, 60);
    const ycp = proximityFactor(rdcM, 1, 60, 0.813 * 0.0254, 1.189 * 0.0254);
    const racMicro = rdcMicro * (1 + ycs + ycp);
    expect(Math.abs(rdcMicro - PUBLISHED.rdcMicroOhmPerFt) / PUBLISHED.rdcMicroOhmPerFt).toBeLessThan(0.001);
    expect(Math.abs(ycs - PUBLISHED.ycs)).toBeLessThan(0.00015);
    expect(Math.abs(ycp - PUBLISHED.ycp)).toBeLessThan(0.0002);
    expect(Math.abs(racMicro - PUBLISHED.racMicroOhmPerFt) / PUBLISHED.racMicroOhmPerFt).toBeLessThan(0.002);
  });

  it("matches Ri, duct wall, air gap at 60 °C and Gb", () => {
    const ri = cylindricalResistance(500, 1.189, 0.813);
    expect(ri).toBeCloseTo(PUBLISHED.ri, 3);
    const rdOne = 3 * ductWallPerTotalWatt(650, 0.25, 5.5);
    expect(rdOne).toBeCloseTo(PUBLISHED.rd, 2);
    const gap = gapResistancePerTotalWatt(GAP_NONMETALLIC_SOLID, 60, 1.189, 3);
    expect(3 * gap.resistance).toBeCloseTo(PUBLISHED.rsd, 2);
    const rb = equivalentRadiusIn(19, 26.5);
    const gb = geometricFactorGb(30 + 26.5 / 2, rb);
    expect(gb).not.toBeNull();
    expect(Math.abs((gb ?? 0) - PUBLISHED.gb)).toBeLessThan(0.001);
  });
});

describe("AmpCalc Ex1a mode B ampacities", () => {
  const parsed = parseProject(ex1aProject("B"));
  if (!parsed.ok) throw new Error(parsed.errors.map((e) => e.message).join("; "));
  const report = solveBank(parsed.banks[0]!, { b8Comparison: false });
  const normal = report.normal;
  if (!normal?.final) throw new Error(normal?.errors.map((e) => e.message).join("; ") || "no result");

  function amps(conduitId: string): number {
    const row = normal!.conductors.find((c) => c.conduitId === conduitId && c.kind === "phase");
    if (row?.currentA == null) throw new Error(`missing ${conduitId}`);
    return row.currentA;
  }

  const rows = [
    { name: "top", conduit: "D1", expected: PUBLISHED.topA },
    { name: "middle", conduit: "D3", expected: PUBLISHED.middleA },
    { name: "bottom", conduit: "D5", expected: PUBLISHED.bottomA },
  ];

  it.each(rows)("$name row is within 1% of $expected A", ({ conduit, expected }) => {
    const computed = amps(conduit);
    const pct = (100 * (computed - expected)) / expected;
    // Printed for the validation report.
    console.log(`AmpCalc Ex1a ${conduit}: expected ${expected} A, computed ${computed.toFixed(2)} A, error ${pct.toFixed(3)}%`);
    expect(Math.abs(pct)).toBeLessThan(1);
  });

  it("is symmetric left to right", () => {
    expect(amps("D1")).toBeCloseTo(amps("D2"), 1);
    expect(amps("D3")).toBeCloseTo(amps("D4"), 1);
    expect(amps("D5")).toBeCloseTo(amps("D6"), 1);
  });

  it("reports external resistance and losses an engineer can recompute", () => {
    const top = normal.conductors.find((c) => c.conduitId === "D1");
    expect(top).toBeTruthy();
    expect(top!.thermal.ri.thermalOhmFoot).toBeCloseTo(PUBLISHED.ri, 2);
    expect(top!.thermal.rd.thermalOhmFoot).toBeCloseTo(PUBLISHED.rd, 2);
    expect(top!.losses.conductorWPerFt).toBeGreaterThan(0);
    expect(top!.mutual.length).toBe(5);
    expect(normal.geometry.geometricFactorGb).toBeCloseTo(PUBLISHED.gb, 2);
  });
});

describe("AmpCalc Ex1a mode A", () => {
  it("holds every solve-for circuit at one current and the middle row at 75 °C", () => {
    const parsed = parseProject(ex1aProject("A"));
    expect(parsed.ok).toBe(true);
    const report = solveBank(parsed.banks[0]!, { b8Comparison: false });
    const normal = report.normal;
    expect(normal?.final).toBe(true);
    const currents = ["D1", "D3", "D5"].map((id) => normal!.conductors.find((c) => c.conduitId === id)!.currentA!);
    expect(currents[0]).toBeCloseTo(currents[1]!, 1);
    expect(currents[1]).toBeCloseTo(currents[2]!, 1);
    const middle = normal!.conductors.find((c) => c.conduitId === "D3")!;
    const top = normal!.conductors.find((c) => c.conduitId === "D1")!;
    expect(middle.temperatureC).toBeCloseTo(75, 1);
    expect(top.temperatureC!).toBeLessThan(75);
    expect(middle.currentA!).toBeGreaterThan(PUBLISHED.middleA);
    expect(middle.currentA!).toBeLessThan(PUBLISHED.topA);
    console.log(
      `AmpCalc Ex1a mode A: uniform ${middle.currentA!.toFixed(2)} A, middle ${middle.temperatureC!.toFixed(2)} °C, top ${top.temperatureC!.toFixed(2)} °C`,
    );
  });
});
