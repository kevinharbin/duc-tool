// SPDX-License-Identifier: GPL-3.0-only
/** Current split between parallel cables, docs/ENGINE.md section 14. Every bank here is made up. */
import { describe, expect, it } from "vitest";
import { solveBank } from "../src/engine/index.ts";
import { solveParallelCurrents, type ParallelCable } from "../src/engine/parallel.ts";
import { parseProject } from "../src/schema/parse.ts";
import { circuitRows, mostText } from "../src/ui/model.ts";

const near = (value: number, expected: number, within: number) => expect(Math.abs(value - expected)).toBeLessThan(within);

/** One conduit for each word, on a 7.5 in grid. A letter is a phase, and the digit before it the circuit. */
function bank(rows: string[], more: Record<string, unknown> = {}, circuitMore: Record<string, Record<string, unknown>> = {}) {
  const conduits: Record<string, unknown>[] = [];
  const phases = new Map<string, Map<string, string[]>>();
  rows.forEach((row, y) => row.split(" ").forEach((cell, x) => {
    const id = `D${y + 1}${x + 1}`;
    conduits.push({ id, x: `${6 + 7.5 * x} in`, y: `${6 + 7.5 * y} in`, innerDiameter: "5 in", wallThickness: "0.25 in", wallRho: "600 Ccm/W", metallic: false });
    for (const phase of cell.slice(1)) {
      const mine = phases.get(cell[0]!) ?? new Map<string, string[]>();
      phases.set(cell[0]!, mine.set(phase, [...(mine.get(phase) ?? []), id]));
    }
  }));
  const shielded = (id: string) => circuitMore[id]?.bonding != null;
  const parsed = parseProject({
    fileType: "duc.dbank", schemaVersion: 1, project: { name: "x", units: "us" },
    banks: [{
      id: "B", name: "B", method: "neher-mcgrath", solveMode: "B", frequencyHz: 60, ambientEarthC: 20, earthRho: "90 Ccm/W", concreteRho: "60 Ccm/W",
      diffusivity: { mode: "from-rho" }, installation: "duct-bank", envelope: { width: "50 in", height: `${5 + 7.5 * rows.length} in`, topDepth: "30 in" }, conduits,
      circuits: [...phases].map(([id, mine]) => ({
        id, sets: mine.get("A")!.length, role: "solve-for", loadFactor: 1, arrangement: "equilateral",
        placements: [...mine].flatMap(([phase, ducts]) => ducts.map((conduitId, i) => ({ phase, set: i + 1, conduitId }))),
        cable: {
          material: "Cu", sizeKcmil: 500, layFactor: 1.02, conductorDiameter: "0.789 in", insulationThickness: "0.1 in", insulationRho: "400 Ccm/W",
          tempNormalC: 90, tempEmergC: 105, jacketThickness: "0.08 in", jacketRho: "400 Ccm/W",
          ...(shielded(id) ? { shield: { form: "tape", thickness: "0.005 in", meanDiameter: "1.1 in", rdc20: "300 uohm/ft", alphaPerC: 0.00393 } } : {}),
        },
        ...circuitMore[id],
      })),
      ...more,
    }],
  });
  if (!parsed.ok) throw new Error(JSON.stringify(parsed.errors));
  return parsed.banks[0]!;
}
function shares(report: NonNullable<ReturnType<typeof solveBank>["normal"]>, id = "1"): number[] {
  const each = report.circuits.find((item) => item.id === id)!.currentA!;
  return report.conductors.filter((item) => item.circuitId === id && item.kind === "phase").map((item) => item.currentA! / each);
}
const uneven = (report: { warnings: { code: string }[] }) => report.warnings.filter((item) => item.code === "PARALLEL_UNEVEN");

describe("the split by itself", () => {
  it("gives every cable of a phase the same voltage drop, and keeps the phase current", () => {
    // ABC ABC in a row, 8 in apart, beside one cable with a given current.
    const at = [0, 8, 16, 24, 32, 40, 48];
    const angle = { A: 0, B: -120, C: 120 };
    const cables: ParallelCable[] = [..."ABCABC"].map((phase, i) => ({
      id: String(i), group: phase, ductId: String(i), currentA: 600, phaseDeg: angle[phase as "A"], resistanceMicroOhmPerFt: 25, conductorDiameterIn: 0.8,
    }));
    cables.push({ id: "6", group: null, ductId: "6", currentA: 200, phaseDeg: 0, resistanceMicroOhmPerFt: 25, conductorDiameterIn: 0.8 });
    const solved = solveParallelCurrents(cables, (a, b) => Math.abs(at[Number(a.id)]! - at[Number(b.id)]!), 60);
    const re = (i: number) => (i === 6 ? 200 : solved.get(String(i))!.currentA * Math.cos((solved.get(String(i))!.phaseDeg * Math.PI) / 180));
    const im = (i: number) => (i === 6 ? 0 : solved.get(String(i))!.currentA * Math.sin((solved.get(String(i))!.phaseDeg * Math.PI) / 180));
    // 2ω·10⁻⁷ H/m with the natural logarithm, in µΩ/ft.
    const k = 2 * 2 * Math.PI * 60 * 1e-7 * 0.3048 * 1e6;
    const drop = (i: number) => at.reduce((sum, x, j) => {
      const reactance = -k * Math.log(i === j ? 0.4 * Math.exp(-0.25) : Math.abs(x - at[i]!));
      return [sum[0]! - reactance * im(j), sum[1]! + reactance * re(j)];
    }, [25 * re(i), 25 * im(i)]);
    for (const i of [0, 1, 2]) {
      near(drop(i)[0]!, drop(i + 3)[0]!, 1);
      near(drop(i)[1]!, drop(i + 3)[1]!, 1);
      near(Math.hypot(re(i) + re(i + 3), im(i) + im(i + 3)), 600, 1e-6);
    }
    expect(Math.hypot(drop(0)[0]!, drop(0)[1]!)).toBeGreaterThan(5000);
  });
});

describe("the split in a rating", () => {
  for (const method of ["neher-mcgrath", "iec-style"]) {
    it(`${method}: the hottest cable of an uneven row sets a lower ampacity`, () => {
      const report = solveBank(bank(["1A 1B 1C 1A 1B 1C"], { method })).normal!;
      expect(report.final).toBe(true);
      const split = shares(report);
      near(Math.max(...split), 1.13, 0.01);
      near(Math.min(...split), 0.875, 0.01);
      const hot = report.conductors.reduce((best, item) => (item.temperatureC! > best.temperatureC! ? item : best));
      near(hot.temperatureC!, 90, 0.01);
      expect(hot.currentA).toBeGreaterThan(report.circuits[0]!.currentA!);
      expect(uneven(report)).toHaveLength(1);
      expect(uneven(report)[0]).toMatchObject({ path: "1", message: expect.stringMatching(/phase A in D14 carries 113% and phase A in D11 carries 8[78]%/) });
      expect(report.assumptions.some((line) => line.startsWith("Parallel cables in separate conduits"))).toBe(true);
    });
  }

  it("is exactly even where the layout is", () => {
    for (const rows of [["1A 1B 1C", "1A 1B 1C"], ["1ABC 1ABC", "1ABC 1ABC"], ["1AAA 1BBB 1CCC"]]) {
      const report = solveBank(bank(rows)).normal!;
      expect(report.final).toBe(true);
      for (const split of shares(report)) expect(split).toBe(1);
      expect(uneven(report)).toEqual([]);
    }
  });

  it("counts the other circuits of the bank", () => {
    const report = solveBank(bank(["1A 1B 1C", "1A 1B 1C", "2A 2B 2C", "2A 2B 2C"])).normal!;
    expect(report.final).toBe(true);
    expect(Math.max(...shares(report))).toBeGreaterThan(1.05);
    expect(uneven(report).length).toBe(2);
  });

  it("works in every mode, for the emergency rating, and with shields bonded at both ends", () => {
    const row = ["1A 1B 1C 1A 1B 1C"];
    const found = solveBank(bank(row)).normal!.circuits[0]!.currentA!;
    near(solveBank(bank(row, { solveMode: "A" })).normal!.circuits[0]!.currentA!, found, 0.1);
    // At the ampacity of mode B, mode C gives the limit again.
    const check = solveBank(bank(row, { solveMode: "C" }, { 1: { currentA: found } })).normal!;
    expect(check.circuits[0]!.currentA).toBeCloseTo(found, 6);
    near(check.circuits[0]!.temperatureC!, 90, 0.05);
    const emergency = solveBank(bank(row)).emergency!;
    expect(emergency.circuits[0]!.currentA).toBeGreaterThan(found);
    expect(uneven(emergency)).toHaveLength(1);
    const bonded = solveBank(bank(row, {}, { 1: { bonding: "both-ends" } })).normal!;
    expect(bonded.final).toBe(true);
    expect(Math.max(...shares(bonded))).toBeGreaterThan(1.05);
  });

  it("settles when a neighbor changes the split a lot, and with an idle circuit", () => {
    const hard = solveBank(bank(["1ABC 1A 1B", "1B 1C 1C", "1A 2A 2A", "2BC 2B 2C"])).normal!;
    expect(hard.final).toBe(true);
    const idle = solveBank(bank(["1A 1B 1C", "1A 1B 1C", "2A 2B 2C", "2A 2B 2C"], { solveMode: "C" }, { 1: { currentA: 300 }, 2: { currentA: 0 } })).normal!;
    expect(idle.final).toBe(true);
    expect(idle.circuits[1]!.currentA).toBe(0);
  });
});

describe("the results table", () => {
  it("names the cable with the most current only where the split is uneven", () => {
    const row = bank(["1A 1B 1C 1A 1B 1C"]);
    const report = solveBank(row);
    const [line] = circuitRows(row, report);
    const top = report.normal!.conductors.filter((item) => item.kind === "phase").reduce((best, item) => (item.currentA! > best.currentA! ? item : best));
    expect(line!.most).toEqual({ currentA: top.currentA, conduitId: top.conduitId });
    expect(mostText(line!)).toBe(`average, ${top.currentA!.toFixed(1)} in ${top.conduitId}`);
    const even = bank(["1ABC 1ABC"]);
    const [same] = circuitRows(even, solveBank(even));
    expect(same!.most).toBeNull();
    expect(mostText(same!)).toBe("");
  });
});
