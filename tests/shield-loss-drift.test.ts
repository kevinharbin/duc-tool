// SPDX-License-Identifier: GPL-3.0-only
/**
 * Synthetic shielded banks at an entered load, compared bit for bit with the
 * solver frozen from main 7961d14. Mode B is not compared: the frozen solver
 * gave each phase of one circuit its own current. Numbers here are generated, not catalogue data.
 */
import { describe, expect, it } from "vitest";
import { solveBank } from "../src/engine/solve.ts";
import type { BankSolveReport } from "../src/engine/solve.ts";
import { parseProject } from "../src/schema/parse.ts";
import { solveBank as solveBankMain } from "./legacy/solve-main.ts";

const duct = {
  innerDiameter: "5 in",
  wallThickness: "0.25 in",
  wallRho: "650 Ccm/W",
  metallic: false,
  magnetic: false,
};

function project(bank: Record<string, unknown>) {
  return {
    fileType: "duc.dbank",
    schemaVersion: 1,
    project: { name: "Synthetic shield grid", units: "us" },
    banks: [{ id: "DB", name: "DB", frequencyHz: 60, ambientEarthC: "20 C", ...bank }],
  };
}

function cable(shieldRdc: string, form: "tape" | "wires") {
  const shield = form === "tape"
    ? { form: "tape", thickness: "0.005 in", meanDiameter: "1.15 in", rdc20: shieldRdc, alphaPerC: 0.00393 }
    : { form: "wires", wireDiameter: "0.08 in", meanDiameter: "1.2 in", rdc20: shieldRdc, alphaPerC: 0.00393 };
  return {
    material: "Cu",
    sizeKcmil: 500,
    layFactor: 1.03,
    ks: 1,
    kp: 0.8,
    conductorDiameter: "0.79 in",
    insulationThickness: "0.19 in",
    jacketThickness: "0.07 in",
    insulationRho: "450 Ccm/W",
    jacketRho: "400 Ccm/W",
    tempNormalC: 90,
    shield,
  };
}

type Layout = "trefoil" | "flat-split" | "two-duct";

function bankFor(input: {
  earthRho: number;
  loadFactor: number;
  bonding: "both-ends" | "single-point" | "cross-bonded";
  shieldRdc: string;
  layout: Layout;
  form: "tape" | "wires";
  neutral: boolean;
}): Record<string, unknown> {
  const spacing = input.layout === "trefoil" ? "2.4 in" : "7.5 in";
  const conduits = input.layout === "trefoil"
    ? [{ id: "D1", x: "10 in", y: "8 in", ...duct }]
    : input.layout === "two-duct"
      ? [
          { id: "D1", x: "6 in", y: "8 in", ...duct },
          { id: "D2", x: "16 in", y: "8 in", ...duct },
        ]
      : [
          { id: "D1", x: "5 in", y: "8 in", ...duct },
          { id: "D2", x: "12.5 in", y: "8 in", ...duct },
          { id: "D3", x: "20 in", y: "8 in", ...duct },
        ];
  const phases = input.layout === "two-duct" ? ["A", "B"] : ["A", "B", "C"];
  const placements = input.layout === "trefoil"
    ? undefined
    : phases.map((phase, index) => ({ phase, conduitId: `D${index + 1}` }));
  return {
    method: "neher-mcgrath",
    solveMode: "C",
    // The frozen solver predates the concrete term in mutual heating (2026-12-22).
    // Equal resistivities make that term zero, so split layouts still compare shield loss bit for bit.
    concreteRho: input.layout === "trefoil" ? "80 Ccm/W" : `${input.earthRho} Ccm/W`,
    earthRho: `${input.earthRho} Ccm/W`,
    installation: "duct-bank",
    envelope: {
      width: input.layout === "trefoil" ? "20 in" : "28 in",
      height: "16 in",
      topDepth: "30 in",
    },
    conduits,
    circuits: [{
      id: "C1",
      conduitId: "D1",
      role: "solve-for",
      currentA: 150,
      loadFactor: input.loadFactor,
      phases: phases.length,
      arrangement: input.layout === "trefoil" ? "equilateral" : "flat",
      phaseSpacing: spacing,
      bonding: input.bonding,
      minorSectionImbalance: input.bonding === "cross-bonded" ? 0.08 : undefined,
      runLength: input.bonding === "both-ends" ? undefined : "400 ft",
      placements,
      neutral: input.neutral ? { currentCarrying: true, currentFraction: 0.4 } : undefined,
      cable: cable(input.shieldRdc, input.form),
    }],
  };
}

function cases(): { name: string; bank: Record<string, unknown> }[] {
  const out: { name: string; bank: Record<string, unknown> }[] = [];
  const rhos = [45, 75, 90, 140, 220];
  const loadFactors = [0.5, 0.75, 1];
  const bondings = ["both-ends", "single-point", "cross-bonded"] as const;
  const shields = ["90 uOhm/ft", "350 uOhm/ft", "1400 uOhm/ft"];
  const layouts: Layout[] = ["trefoil", "flat-split", "two-duct"];
  for (const earthRho of rhos) {
    for (const loadFactor of loadFactors) {
      for (const bonding of bondings) {
        for (const shieldRdc of shields) {
          for (const layout of layouts) {
            // The frozen solver has the two lines of this circuit 120° apart, not opposite, so bonded shields differ
            // (2026-12-24). tests/single-phase-return.test.ts checks those against the closed form.
            if (layout === "two-duct" && bonding !== "single-point") continue;
            out.push({
              name: `rho${earthRho}-lf${loadFactor}-${bonding}-${shieldRdc}-${layout}`,
              bank: bankFor({ earthRho, loadFactor, bonding, shieldRdc, layout, form: "tape", neutral: false }),
            });
          }
        }
      }
    }
  }
  for (const earthRho of [60, 120, 200]) {
    for (const loadFactor of [0.6, 1]) {
      out.push({
        name: `wires-rho${earthRho}-lf${loadFactor}`,
        bank: bankFor({
          earthRho,
          loadFactor,
          bonding: "both-ends",
          shieldRdc: "250 uOhm/ft",
          layout: "flat-split",
          form: "wires",
          neutral: true,
        }),
      });
    }
  }
  return out;
}

const isLineToLineNote = (line: unknown) => typeof line === "string" && /^Circuit \S+: single-phase, line to line, /.test(line);

function differ(path: string, left: unknown, right: unknown): string | null {
  if (typeof left === "number" && typeof right === "number") {
    if (Object.is(left, right)) return null;
    const denom = Math.max(Math.abs(left), Math.abs(right));
    const rel = denom === 0 ? 0 : Math.abs(left - right) / denom;
    return `${path}: ${left} vs ${right} (rel ${rel})`;
  }
  // The frozen snapshot describes the mutual heating used before 2026-12-22. Only that sentence may differ.
  if (typeof left === "string" && typeof right === "string" && left.startsWith("Mutual heating uses the concrete ") && right.startsWith("Mutual heating uses the earth ")) return null;
  if (left == null || right == null || typeof left !== "object" || typeof right !== "object") {
    return Object.is(left, right) ? null : `${path}: ${String(left)} vs ${String(right)}`;
  }
  // The frozen snapshot predates the note on two-conductor circuits (2026-12-24).
  if (Array.isArray(left) && left.some(isLineToLineNote)) return differ(path, left.filter((line) => !isLineToLineNote(line)), right);
  if (Array.isArray(left) || Array.isArray(right)) {
    if (!Array.isArray(left) || !Array.isArray(right) || left.length !== right.length) {
      return `${path}: length ${Array.isArray(left) ? left.length : "na"} vs ${Array.isArray(right) ? right.length : "na"}`;
    }
    for (let i = 0; i < left.length; i++) {
      const hit = differ(`${path}[${i}]`, left[i], right[i]);
      if (hit) return hit;
    }
    return null;
  }
  const a = left as Record<string, unknown>;
  const b = right as Record<string, unknown>;
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  for (const key of keys) {
    // The frozen snapshot predates the interstitial filler report fields.
    // A 1/C result carries G2 = 0 and a null assembly; the shield numbers are unchanged.
    if ((key === "fillerGeometricFactorG2" || key === "coreAssembly" || key === "wallTempC" || key === "overLimit") && b[key] === undefined) continue;
    const hit = differ(`${path}.${key}`, a[key], b[key]);
    if (hit) return hit;
  }
  return null;
}

describe("shield-loss bit compatibility with main", () => {
  it("matches the frozen solver on a shield grid at an entered load", () => {
    const grid = cases();
    expect(grid.length).toBeGreaterThan(200);
    const misses: string[] = [];
    for (const item of grid) {
      const parsed = parseProject(project(item.bank));
      expect(parsed.ok, `${item.name}: ${parsed.errors.map((e) => e.message).join("; ")}`).toBe(true);
      const bank = parsed.banks[0]!;
      const live = solveBank(bank, { b8Comparison: false });
      const frozen = solveBankMain(bank, { b8Comparison: false }) as BankSolveReport;
      const hit = differ(item.name, live, frozen);
      if (hit) misses.push(hit);
    }
    expect(misses, misses.slice(0, 8).join("\n")).toEqual([]);
  }, 120_000);
});
