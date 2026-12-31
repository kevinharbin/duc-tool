// SPDX-License-Identifier: GPL-3.0-only
/** Parallel sets, one in each conduit, against a circuit in each conduit with the same currents. EXAMPLE DATA. */
import { describe, expect, it } from "vitest";
import { solveBank } from "../src/engine/index.ts";
import { parseProject } from "../src/schema/parse.ts";
import type { Raw } from "../src/schema/layout.ts";

interface Case { shielded?: boolean; neutral?: boolean; steel?: boolean; bore?: number; arrangement?: string }

const CABLE = { sizeKcmil: 500, material: "Cu", conductorDiameter: "0.789 in", insulationOuterDiameter: "1.25 in", jacketInnerDiameter: "1.3 in", jacketOuterDiameter: "1.46 in", insulationRho: "350 Ccm/W", jacketRho: "350 Ccm/W", tempNormalC: 90 };
const SHIELD = { form: "tape", meanDiameter: "1.28 in", rdc20: "300 uohm/ft", material: "Cu" };

function solve(together: boolean, mode: "A" | "C", given: Case) {
  const homes = ["D1", "D2", "D3"];
  const base: Raw = {
    role: "solve-for", loadFactor: 1, phases: 3, construction: "1/C", bonding: given.shielded ? "both-ends" : "none", currentA: 300,
    cable: { ...CABLE, ...(given.shielded ? { shield: SHIELD } : {}) },
    ...(given.neutral ? { neutral: { currentCarrying: true, currentFraction: 1 } } : {}),
    ...(given.arrangement ? { arrangement: given.arrangement } : {}),
  };
  const places = homes.flatMap((conduitId, i) => [
    ...["A", "B", "C"].map((phase) => ({ phase, set: i + 1, conduitId })),
    ...(given.neutral ? [{ kind: "neutral", phase: "N", set: i + 1, conduitId }] : []),
  ]);
  const parsed = parseProject({
    fileType: "duc.dbank", schemaVersion: 1, project: { name: "sets", units: "us" },
    banks: [{
      id: "B", name: "B", frequencyHz: 60, ambientEarthC: "20 C", earthRho: "90 Ccm/W", concreteRho: "85 Ccm/W", method: "neher-mcgrath", solveMode: mode, installation: "duct-bank",
      envelope: { topDepth: "30 in", width: "32 in", height: "16 in" },
      conduits: homes.map((id, i) => ({ id, x: `${8 + 8 * i} in`, y: "8 in", innerDiameter: `${given.bore ?? 5} in`, wallThickness: "0.25 in", wallRho: "600 Ccm/W", metallic: given.steel === true, magnetic: given.steel === true })),
      circuits: together ? [{ ...base, id: "F", sets: 3, conduitId: "D1", placements: places }] : homes.map((conduitId, i) => ({ ...base, id: `C${i + 1}`, conduitId })),
    }],
  });
  if (!parsed.ok) throw new Error(parsed.errors.map((issue) => issue.message).join(" "));
  const report = solveBank(parsed.banks[0]!, { b8Comparison: false });
  expect(report.normal?.final, report.errors.map((issue) => issue.message).join(" ")).toBe(true);
  return report;
}

/** Hottest conductor and shield loss in each conduit, and the current of one cable. */
function facts(report: ReturnType<typeof solve>) {
  return ["D1", "D2", "D3"].map((id) => {
    const here = report.normal!.conductors.filter((item) => item.conduitId === id);
    return [Math.max(...here.map((item) => item.temperatureC!)), Math.max(...here.map((item) => item.ysc)), here[0]!.currentA, ...here.map((item) => item.yc).sort()];
  });
}

describe("parallel sets with a conduit each", () => {
  const cases: [string, Case][] = [
    ["plain", {}],
    ["shields grounded at both ends", { shielded: true }],
    ["shields, in a conduit that holds them in a triangle", { shielded: true, bore: 3.4 }],
    ["shields, entered flat", { shielded: true, arrangement: "flat" }],
    ["a loaded neutral", { neutral: true }],
    ["steel conduit", { steel: true }],
    ["steel conduit and a loaded neutral", { steel: true, neutral: true }],
  ];
  for (const [name, given] of cases) {
    it(`run as hot as circuits with the same currents: ${name}`, () => {
      for (const mode of ["A", "C"] as const) {
        const [sets, circuits] = [solve(true, mode, given), solve(false, mode, given)];
        facts(sets).flat().forEach((value, i) => expect(value).toBeCloseTo(facts(circuits).flat()[i]!, 2));
        expect(sets.warnings.map((issue) => issue.code)).not.toContain("STEEL_ARRANGEMENT");
      }
    });
  }
});
