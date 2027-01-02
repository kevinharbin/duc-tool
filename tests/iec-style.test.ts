// SPDX-License-Identifier: GPL-3.0-only
/**
 * The IEC-style method. Inputs are made up, and the expected values are worked by
 * hand from the equations in docs/ENGINE.md section 13. No outside result is used.
 */
import { describe, expect, it } from "vitest";
import { proximityFactor, solveBank } from "../src/engine/index.ts";
import { iecEarth, iecEddy, iecGap, iecLayer, iecMutual, iecProximityOfTwo, iecThreeCoreFiller, iecTouching } from "../src/engine/iec.ts";
import { threeCoreInteriorResistance } from "../src/engine/three-core.ts";
import { parseProject } from "../src/schema/parse.ts";

/** Thermal ohm-feet to K·m/W. */
const si = (ohmFt: number) => ohmFt / 3.280839895;

/** m, g, and the loss over I²Rs of the leading, middle, and lagging shield, each solved as 72 filaments. */
const ROWS: [number, number, [number, number, number]][] = [
  [0.1, 0.3, [0.001422, 0.0053951, 0.001325]],
  [0.3, 0.45, [0.034008, 0.10316, 0.021627]],
  [1, 0.3, [0.09089, 0.2872, 0.063953]],
  [1, 0.45, [0.29919, 0.70292, 0.1367]],
];

describe("IEC-style parts, by hand", () => {
  it("layers, earth and mutual heating use ρ/2π and the natural logarithm", () => {
    // ρ = 1 K·m/W, so each is 0.159155 times its logarithm.
    expect(si(iecLayer(100, Math.E, 1))).toBeCloseTo(0.159155, 5);
    const earth = { rhoConcreteCcmPerW: 0, rhoEarthCcmPerW: 100, hasConcrete: false, mu: 1, outerDiameterIn: 10, depthIn: 50, dxIn: 20, gb: 0 } as Parameters<typeof iecEarth>[0];
    // ln(10 + √99) = 2.993223
    expect(si(iecEarth(earth))).toBeCloseTo(0.476386, 5);
    // ln 2 at full heat, and the other 2.300076 at half.
    expect(si(iecEarth({ ...earth, mu: 0.5 }))).toBeCloseTo(0.159155 * (0.693147 + 1.150038), 5);
    // The whole path is at the loss factor: 0.5 × 0.159155 × ln 10.
    expect(si(iecMutual({ rhoEarthCcmPerW: 100, mu: 0.5, spacingIn: 10, imageSpacingIn: 100 }))).toBeCloseTo(0.183233, 5);
    // In concrete at ρ 0.5 with Gb = 1: 0.5 ln 10 for the path and 0.5 ln 10 for the earth.
    expect(si(iecMutual({ rhoEarthCcmPerW: 100, mu: 1, spacingIn: 10, imageSpacingIn: 100, concrete: { rhoCcmPerW: 50, gb: 1 } }))).toBeCloseTo(0.366467, 5);
  });

  it("three touching cores to the jacket, against the exact heat flow with the jacket at one temperature", () => {
    for (const [d, t] of [[0.092, 0.045], [0.292, 0.045], [0.789, 0.065], [0.789, 0.095]] as const) {
      const core = d + 2 * t;
      const bore = 2.155 * core;
      const mine = 3 * si(iecThreeCoreFiller({ conductorIn: d, coreIn: core, boreIn: bore, insulationRhoCcmPerW: 400, fillerRhoCcmPerW: 1000 }));
      const exact = 3 * threeCoreInteriorResistance({ conductorRadius: d / 2, insulationRadius: core / 2, coreRadius: core / 2, boreRadius: bore / 2, outerRadius: bore / 2 + 1e-6, insulationRho: 4, fillerRho: 10, jacketRho: 1e-6, tapeThickness: 0, outside: { film: 1e-9 } });
      const insulation = 4 * 0.159155 * Math.log(core / d);
      expect(Math.abs((mine + insulation) / (exact + insulation) - 1), `${d}`).toBeLessThan(0.035);
    }
  });

  it("air gap of a 50 mm group at 50 °C", () => {
    expect(si(iecGap("nonmetallic-in-concrete", 50, 50 / 25.4))).toBeCloseTo(5.2 / 8.05, 5);
    expect(si(iecGap("metallic", 50, 50 / 25.4))).toBeCloseTo(5.2 / 10.75, 5);
  });

  it("shield eddy loss where the shield resistance makes m = 1", () => {
    const rs = 2 * Math.PI * 60 * 1e-7;
    const input = { shieldResistanceOhmPerM: rs, conductorRdcOhmPerM: rs, shieldMeanDiameterM: 0.03, spacingM: 0.03, frequencyHz: 60 };
    // Touching: 3 · 0.25 · 0.5 = 0.375, times 1 + 1.47 · 0.5^2.58.
    expect(iecEddy({ ...input, place: "triangle" })).toBeCloseTo(0.375 * (1 + 1.47 * 0.5 ** 2.58), 10);
    // Row: 6 · 0.25 · 0.5 = 0.75, times 1 + 0.86 · 0.5^2.1.
    expect(iecEddy({ ...input, place: "middle" })).toBeCloseTo(0.75 * (1 + 0.86 * 0.5 ** 2.1), 10);
    // Outer: 1.5 · 0.25 · 0.5 = 0.1875.
    expect(iecEddy({ ...input, place: "leading" })).toBeCloseTo(0.1875 * (1 + 4.7 * 0.5 ** 2.16 + 21 * 0.5 ** 6.53), 10);
    expect(iecEddy({ ...input, place: "lagging" })).toBeCloseTo(0.1875 * (1 - (0.74 * 3 * 0.25) / 2.49 + 0.92 * 0.125), 10);
  });

  it("shield eddy loss of a row agrees with its three shields solved as 72 filaments each", () => {
    // Loss over I²Rs, left to right, where the left cable leads the middle one.
    for (const [m, g, direct] of ROWS) {
      const rs = (2 * Math.PI * 60 * 1e-7) / m;
      (["leading", "middle", "lagging"] as const).forEach((place, i) => {
        const loss = iecEddy({ shieldResistanceOhmPerM: rs, conductorRdcOhmPerM: rs, shieldMeanDiameterM: 2 * g, spacingM: 1, frequencyHz: 60, place });
        expect(Math.abs(loss / direct[i]! - 1), `${m} ${g} ${place}`).toBeLessThan(0.06);
      });
    }
  });

  it("proximity of two conductors where x² = 1", () => {
    const r = 8 * Math.PI * 60 * 1e-7;
    expect(iecProximityOfTwo(r, 1, 60, 0.01, 0.02)).toBeCloseTo((2.9 * 0.25) / 192.8, 9);
    expect(iecProximityOfTwo(r, 1, 60, 0.01, 0.02)).toBeLessThan(proximityFactor(r, 1, 60, 0.01, 0.02));
  });
});

describe("cable laid in the earth with no conduit", () => {
  /** One circuit, 0.9 in cables 36 in deep. Each spot holds the phases named. */
  function buried(o: { spots?: string[]; apartIn?: number; shield?: "tape" | "wires"; arrangement?: string; bonding?: string; phases?: number; method?: string; loadFactor?: number; neutral?: boolean; circuits?: number } = {}) {
    const spots = o.spots ?? ["ABC"];
    const parsed = parseProject({
      fileType: "duc.dbank", schemaVersion: 1, project: { name: "made up", units: "us" },
      banks: [{
        id: "B", name: "B", method: o.method ?? "iec-style", solveMode: "B", frequencyHz: 60, ambientEarthC: 20, earthRho: "100 Ccm/W", diffusivity: { mode: "from-rho" },
        installation: "direct-buried-conduit",
        conduits: spots.map((_, i) => ({ id: `D${i + 1}`, directBuried: true, x: `${20 + i * (o.apartIn ?? 10)} in`, depth: "36 in" })),
        circuits: Array.from({ length: o.circuits ?? 1 }, (_, i) => ({
          id: `C${i + 1}`, conduitId: "D1", role: "solve-for", loadFactor: o.loadFactor ?? 1, arrangement: o.arrangement ?? "equilateral", phases: o.phases ?? 3,
          ...(spots.length > 1 ? { placements: spots.flatMap((names, i) => [...names].map((phase) => ({ phase, conduitId: `D${i + 1}` }))) } : {}),
          ...(o.neutral ? { neutral: { currentCarrying: true } } : {}),
          ...(o.shield ? { bonding: o.bonding ?? "single-point", runLength: "300 ft" } : {}),
          cable: {
            material: "Cu", sizeKcmil: 250, layFactor: 1.02, conductorDiameter: "0.5 in", insulationThickness: "0.1 in", insulationRho: "350 Ccm/W", tempNormalC: 90, jacketThickness: "0.08 in", jacketRho: "400 Ccm/W",
            ...(o.shield === "tape" ? { shield: { form: "tape", thickness: "0.005 in", meanDiameter: "0.715 in", rdc20: "700 uohm/ft", alphaPerC: 0.00393 } } : {}),
            ...(o.shield === "wires" ? { shield: { form: "wires", wireDiameter: "0.02 in", meanDiameter: "0.73 in", rdc20: "700 uohm/ft", alphaPerC: 0.00393 } } : {}),
          },
        })),
      }],
    });
    expect(parsed.errors).toEqual([]);
    const done = solveBank(parsed.banks[0]!, { b8Comparison: false });
    expect(done.errors).toEqual([]);
    expect(done.normal!.final).toBe(true);
    return done.normal!;
  }

  it("gives each touching group the earth resistance of its own formula", () => {
    // ln 2u for one cable, u = 40, and the diameter that stands for the group, per watt of the group.
    const group = (count: number, row: boolean, shield: "tape" | "wires" | null) => 3 * (Math.log(80) - Math.log(iecTouching(count, row, shield).diameter));
    expect(iecTouching(1, false, "tape")).toEqual({ diameter: 1, insulation: 1, jacket: 1 });
    // A shielded triangle, per cable: 3 (ln 2u − 0.630) in units of ρ/2π.
    for (const shield of ["tape", "wires"] as const) expect(group(3, false, shield)).toBeCloseTo(3 * (Math.log(80) - 0.63), 9);
    // Unshielded: ln 2u + 2 ln u.
    expect(group(3, false, null)).toBeCloseTo(Math.log(80) + 2 * Math.log(40), 9);
    // A row: the middle cable has both neighbors one diameter away, or the fitted 0.297.
    expect(group(3, true, "tape")).toBeCloseTo(Math.log(80) + 2 * Math.log(40), 9);
    expect(group(3, true, "wires")).toBeCloseTo(3 * (Math.log(80) - 0.297), 9);
    expect([iecTouching(2, false, "tape"), iecTouching(2, false, null)].map((item) => Number(Math.log(item.diameter).toFixed(6)))).toEqual([0.451, 0.295]);
    expect(iecTouching(6, false, null)).toEqual(iecTouching(3, false, null));
  });

  for (const shield of ["tape", "wires", undefined] as const) {
    it(`a triangle with ${shield ?? "no"} shield adds up, layer by layer`, () => {
      const report = buried({ shield });
      const cable = report.conductors[0]!;
      const perLn = 1 / (2 * Math.PI);
      const [core, all] = [cable.losses.conductorWPerM!, cable.losses.conductorWPerM! + cable.losses.shieldWPerM!];
      const jacketIn = shield === "tape" ? 0.72 : shield === "wires" ? 0.75 : 0.7;
      const over = jacketIn + 0.16;
      const insulation = 3.5 * perLn * Math.log(0.7 / 0.5) * (shield ? 1.07 : 1);
      const jacket = 4 * perLn * Math.log(over / jacketIn) * (shield ? 1.6 : 1);
      const group = over * Math.exp(shield ? 0.63 : (2 / 3) * Math.log(2));
      const earth = perLn * Math.acosh(72 / group);
      expect(Math.abs(20 + core * insulation + all * (jacket + 3 * earth) - 90)).toBeLessThan(0.05);
      if (shield === "tape") expect(all).toBeGreaterThan(core);
    });
  }

  it("gives each cable of a row the shield eddy loss of its place", () => {
    const yse = (o: Parameters<typeof buried>[0]) => Object.fromEntries(buried({ shield: "tape", ...o }).conductors.map((cable) => [cable.phase, cable.yse!]));
    for (const o of [{ spots: ["A", "B", "C"], apartIn: 1.2 }, { arrangement: "flat" }]) {
      const row = yse(o);
      expect(row.B! / row.A!).toBeGreaterThan(3);
      expect(row.B! / row.C!).toBeGreaterThan(3.9);
      expect(row.A!).toBeGreaterThan(1.03 * row.C!);
    }
    // With C in the middle, B leads it.
    const turned = yse({ spots: ["A", "C", "B"], apartIn: 1.2 });
    expect(turned.C!).toBeGreaterThan(3 * turned.B!);
    expect(turned.B!).toBeGreaterThan(turned.A!);
    // Cradled cables, and places that are not in an even row, are alike.
    const cradled = yse({ arrangement: "cradled" });
    expect(cradled.A! / cradled.B!).toBeCloseTo(1, 2);
  });

  it("gives all cables the largest shield eddy loss of a row when circuits share a place", () => {
    const yse = (circuits: number) => buried({ shield: "tape", arrangement: "flat", circuits }).conductors.map((cable) => cable.yse!);
    const alone = Math.max(...yse(1));
    expect(yse(2)).toHaveLength(6);
    for (const loss of yse(2)) expect(Math.abs(loss / alone - 1)).toBeLessThan(0.05);
  });

  it("rates a bank with an empty place the same as without it, by both methods", () => {
    for (const method of ["iec-style", "neher-mcgrath"]) {
      const one = buried({ method });
      const two = buried({ method, spots: ["ABC", ""] });
      expect(two.final, method).toBe(true);
      expect(two.circuits[0]!.currentA).toBe(one.circuits[0]!.currentA);
      expect(two.conduits[1]!.totalLossWPerFt).toBe(0);
    }
  });

  it("rates an unshielded triangle as Neher-McGrath does, and cables apart higher", () => {
    const of = (o: Parameters<typeof buried>[0]) => buried(o).circuits[0]!.currentA!;
    expect(Math.abs(of({}) / of({ method: "neher-mcgrath" }) - 1)).toBeLessThan(0.005);
    expect(of({ loadFactor: 0.7 })).toBeGreaterThan(of({}));
    expect(of({ arrangement: "flat" })).toBeLessThan(of({}));
    expect(of({ spots: ["A", "B", "C"] })).toBeGreaterThan(of({}));
  });

  it("cross-bonded shields lose 3% in the earth, and the report says so", () => {
    const report = buried({ shield: "tape", bonding: "cross-bonded" });
    const cable = report.conductors[0]!;
    expect(cable.ysc! / (1 + cable.yc!)).toBeCloseTo(0.03, 9);
    expect(report.assumptions.join(" ")).toContain("3% of the conductor's loss");
    expect(report.assumptions.join(" ")).toContain("touch one another");
  });

  it("counts a loaded neutral, and says what it does with four cables", () => {
    const report = buried({ neutral: true });
    expect(report.circuits[0]!.currentA).toBeLessThan(buried().circuits[0]!.currentA!);
    expect(report.assumptions.join(" ")).toContain("More than three cables");
  });
});

interface Options { method?: string; loadFactor?: number; steel?: boolean; bonding?: string; construction?: string; width?: string; single?: boolean; buried?: boolean; phases?: number; sets?: number; imbalance?: number }

function bank(o: Options = {}) {
  const at = o.single ? [[8, 8]] : [[5, 5], [13, 5], [5, 13], [13, 13]];
  const shielded = o.bonding != null;
  const parsed = parseProject({
    fileType: "duc.dbank", schemaVersion: 1, project: { name: "made up", units: "us" },
    banks: [{
      id: "B", name: "B", method: o.method ?? "iec-style", solveMode: "B", frequencyHz: 60, ambientEarthC: 20,
      earthRho: "90 Ccm/W", concreteRho: "60 Ccm/W", diffusivity: { mode: "from-rho" },
      ...(o.buried ? { installation: "direct-buried-conduit" } : { installation: "duct-bank", envelope: { width: o.width ?? "18 in", height: "18 in", topDepth: "30 in" } }),
      conduits: at.map(([x, y], i) => ({ id: `D${i}`, x: `${x} in`, ...(o.buried ? { depth: "38 in" } : { y: `${y} in` }), innerDiameter: "4 in", wallThickness: "0.25 in", wallRho: "600 Ccm/W", metallic: !!o.steel, magnetic: !!o.steel })),
      circuits: at.map((_, i) => ({
        id: `C${i}`, conduitId: `D${i}`, role: "solve-for", loadFactor: o.loadFactor ?? 1, arrangement: "equilateral", phases: o.phases ?? 3, sets: o.sets ?? 1, ...(o.imbalance != null ? { minorSectionImbalance: o.imbalance } : {}), construction: o.construction ?? "1/C",
        ...(o.construction === "3/C" ? { overallDiameter: "2.1 in" } : {}),
        ...(shielded ? { bonding: o.bonding, runLength: "300 ft" } : {}),
        cable: {
          material: "Cu", sizeKcmil: 400, layFactor: 1.02, ks: 1, kp: 1, conductorDiameter: "0.72 in", insulationThickness: "0.1 in", insulationRho: "400 Ccm/W", tempNormalC: 90,
          jacketThickness: shielded ? "0.08 in" : "0 in", jacketRho: "400 Ccm/W",
          ...(shielded ? { shield: { form: "tape", thickness: "0.005 in", meanDiameter: "0.935 in", rdc20: "500 uohm/ft", alphaPerC: 0.00393 } } : {}),
        },
      })),
    }],
  });
  expect(parsed.errors).toEqual([]);
  return parsed.banks[0]!;
}
const solve = (o: Options = {}) => solveBank(bank(o), { b8Comparison: false });
const amps = (o: Options = {}) => {
  const done = solve(o);
  expect(done.errors).toEqual([]);
  expect(done.normal!.final).toBe(true);
  return Math.min(...done.normal!.circuits.map((circuit) => circuit.currentA!));
};

describe("IEC-style bank", () => {
  it("one duct in earth gives the current worked out step by step", () => {
    const got = solve({ single: true, buried: true });
    const mm = 25.4, perLn = 1 / (2 * Math.PI);
    const conductor = got.normal!.conductors[0]!;
    const rdc = conductor.rdcOhmPerM!;
    const x4 = ((8 * Math.PI * 60 * 1e-7) / rdc) ** 2;
    const f = x4 / (192 + 0.8 * x4);
    const y2 = (0.72 / 0.92) ** 2;
    const rac = rdc * (1 + f + f * y2 * (0.312 * y2 + 1.18 / (f + 0.27)));
    const insulation = 4 * perLn * Math.log(0.92 / 0.72);
    const wall = 6 * perLn * Math.log(4.5 / 4);
    const u = (2 * 38) / 4.5;
    const earth = 0.9 * perLn * Math.log(u + Math.sqrt(u * u - 1));
    let current = 300;
    for (let i = 0; i < 200; i++) {
      const watts = current * current * rac;
      const inner = 20 + 3 * watts * (wall + earth);
      const mean = (90 - watts * insulation + inner) / 2;
      const gap = 5.2 / (1 + 0.1 * (0.91 + 0.01 * mean) * 2.15 * 0.92 * mm);
      current = (current + Math.sqrt(70 / (rac * (insulation + 3 * (gap + wall + earth))))) / 2;
    }
    expect(Math.abs(got.normal!.circuits[0]!.currentA! / current - 1)).toBeLessThan(0.001);
  });

  it("is labeled unverified in the run and in each rating, with its own assumptions", () => {
    const done = solve();
    const label = { method: "iec-style", methodLabel: "IEC-style, unverified", verified: false };
    expect(done).toMatchObject(label);
    expect(done.normal).toMatchObject(label);
    expect(done.assumptions.join(" ")).toContain("has not been checked against IEC 60287");
    expect(done.assumptions.join(" ")).not.toMatch(/0\.012|Neher-McGrath is the method/);
  });

  it("is close to Neher-McGrath for the same inputs, but not the same calculation", () => {
    for (const o of [{}, { loadFactor: 0.7 }, { bonding: "both-ends" }, { bonding: "single-point" }] as Options[]) {
      const ratio = amps(o) / amps({ ...o, method: "neher-mcgrath" });
      expect(ratio, JSON.stringify(o)).not.toBe(1);
      expect(Math.abs(ratio - 1), JSON.stringify(o)).toBeLessThan(0.02);
    }
  });

  it("has no eddy loss in shields bonded at both ends, and some in shields bonded at one", () => {
    const yse = (bonding: string) => solve({ bonding }).normal!.conductors[0]!.yse!;
    expect(yse("both-ends")).toBe(0);
    expect(yse("single-point")).toBeGreaterThan(0);
  });

  it("takes 5% of the conductor's loss for cross-bonded shields, unless the file has an imbalance", () => {
    const done = solve({ bonding: "cross-bonded" });
    const cable = done.normal!.conductors[0]!;
    expect(cable.ysc! / (1 + cable.yc!)).toBeCloseTo(0.05, 9);
    const all = (report: typeof done) => report.assumptions.join(" ") + report.normal!.assumptions.join(" ");
    expect(all(done)).toContain("5% of the conductor's loss");
    expect(done.warnings.map((issue) => issue.code)).not.toContain("CROSS_BOND_IMBALANCE");
    const entered = solve({ bonding: "cross-bonded", imbalance: 0 });
    expect(entered.normal!.conductors[0]!.ysc).toBe(0);
    expect(all(entered)).not.toContain("5% of the conductor's loss");
    const neher = solve({ bonding: "cross-bonded", method: "neher-mcgrath" });
    expect(neher.normal!.conductors[0]!.ysc).toBe(0);
    expect(neher.warnings.map((issue) => issue.code)).toContain("CROSS_BOND_IMBALANCE");
  });

  it("uses the formula for two conductors in a single-phase circuit, in one set or two", () => {
    const ycp = (o: Options) => solve({ single: true, ...o }).normal!.conductors[0]!.ycp!;
    expect(ycp({ phases: 2, sets: 2 })).toBeCloseTo(ycp({ phases: 2 }), 4);
    expect(ycp({ phases: 2, sets: 2 })).toBeLessThan(0.9 * ycp({ phases: 3, sets: 2 }));
  });

  it("says that a single-phase circuit takes the shield eddy formula for three cables", () => {
    const said = (o: Options) => solve(o).normal!.assumptions.join(" ").includes("formula for three cables");
    expect([said({ bonding: "single-point", phases: 2 }), said({ bonding: "single-point" }), said({ bonding: "both-ends", phases: 2 })]).toEqual([true, false, false]);
  });

  it("raises cable loss 1.5 times in steel, and gives the metal wall no resistance", () => {
    const [plain, steel] = [solve({ single: true }), solve({ single: true, steel: true })];
    const yc = (done: typeof plain) => done.normal!.conductors[0]!.yc!;
    expect(yc(steel) / yc(plain)).toBeCloseTo(1.5, 2);
    expect(steel.assumptions.join(" ") + steel.normal!.assumptions.join(" ")).toContain("wall is taken as zero");
  });

  it("says so when the concrete is over three times as wide as it is high", () => {
    const said = (width: string) => solve({ width }).normal!.assumptions.join(" ").includes("The Gb formula does not reach that far");
    expect(said("54 in")).toBe(false);
    expect(said("60 in")).toBe(true);
  });

  it("rates three-conductor cable with no shields a little above Neher-McGrath, and says why", () => {
    const o: Options = { construction: "3/C", single: true };
    const ratio = amps(o) / amps({ ...o, method: "neher-mcgrath" });
    expect(ratio).toBeGreaterThan(1);
    expect(ratio).toBeLessThan(1.06);
    const text = solve(o).normal!.assumptions.join(" ");
    expect(text).toContain("up to about 7% high");
    expect(text).toContain("The filler between the cores is taken as 1000");
    expect(text).not.toContain("exact heat flow");
  });

  it("adds up from a conductor of a three-conductor cable to the earth, layer by layer", () => {
    const report = solve({ construction: "3/C", single: true, buried: true }).normal!;
    const perLn = 1 / (2 * Math.PI);
    const conductor = report.conductors[0]!;
    const watts = conductor.losses.conductorWPerM!;
    const x = 0.1 / 0.72;
    const core = 4 * perLn * 0.85 * Math.log(8.3 * x + 1) + 0.031 * 6 * Math.exp(0.67 * x);
    const ring = 10 * perLn * Math.log(2.1 / ((1 + 2 / Math.sqrt(3)) * 0.92));
    const mean = report.conduits[0]!.gapMeanC;
    const gap = 5.2 / (1 + 0.1 * (0.91 + 0.01 * mean) * 2.1 * 25.4);
    const earth = 0.9 * perLn * Math.acosh(76 / 4.5);
    const rise = watts * (core + 3 * (ring + gap + 6 * perLn * Math.log(4.5 / 4) + earth));
    expect(Math.abs(20 + rise - 90)).toBeLessThan(0.05);
  });

  it("refuses three-conductor cable with shielded conductors and gives no numbers for it", () => {
    const done = solve({ construction: "3/C", bonding: "both-ends" });
    expect(done).toMatchObject({ ok: false, normal: null, verified: false });
    expect(done.errors[0]).toMatchObject({ code: "IEC_SCOPE", message: expect.stringContaining("three-conductor cable") });
  });
});
