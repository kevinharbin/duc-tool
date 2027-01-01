// SPDX-License-Identifier: GPL-3.0-only
/**
 * The IEC-style method. Inputs are made up, and the expected values are worked by
 * hand from the equations in docs/ENGINE.md section 13. No outside result is used.
 */
import { describe, expect, it } from "vitest";
import { proximityFactor, solveBank } from "../src/engine/index.ts";
import { iecEarth, iecEddy, iecGap, iecLayer, iecMutual, iecProximityOfTwo } from "../src/engine/iec.ts";
import { parseProject } from "../src/schema/parse.ts";

/** Thermal ohm-feet to K·m/W. */
const si = (ohmFt: number) => ohmFt / 3.280839895;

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

  it("air gap of a 50 mm group at 50 °C", () => {
    expect(si(iecGap("nonmetallic-in-concrete", 50, 50 / 25.4))).toBeCloseTo(5.2 / 8.05, 5);
    expect(si(iecGap("metallic", 50, 50 / 25.4))).toBeCloseTo(5.2 / 10.75, 5);
  });

  it("shield eddy loss where the shield resistance makes m = 1", () => {
    const rs = 2 * Math.PI * 60 * 1e-7;
    const input = { shieldResistanceOhmPerM: rs, conductorRdcOhmPerM: rs, shieldMeanDiameterM: 0.03, spacingM: 0.03, frequencyHz: 60 };
    // Touching: 3 · 0.25 · 0.5 = 0.375, times 1 + 1.47 · 0.5^2.58.
    expect(iecEddy({ ...input, row: false })).toBeCloseTo(0.375 * (1 + 1.47 * 0.5 ** 2.58), 10);
    // Row: 6 · 0.25 · 0.5 = 0.75, times 1 + 0.86 · 0.5^2.1.
    expect(iecEddy({ ...input, row: true })).toBeCloseTo(0.75 * (1 + 0.86 * 0.5 ** 2.1), 10);
  });

  it("proximity of two conductors where x² = 1", () => {
    const r = 8 * Math.PI * 60 * 1e-7;
    expect(iecProximityOfTwo(r, 1, 60, 0.01, 0.02)).toBeCloseTo((2.9 * 0.25) / 192.8, 9);
    expect(iecProximityOfTwo(r, 1, 60, 0.01, 0.02)).toBeLessThan(proximityFactor(r, 1, 60, 0.01, 0.02));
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
    const codes = (width: string) => solve({ width }).warnings.concat(solve({ width }).normal!.warnings).map((issue) => issue.code);
    expect(codes("54 in")).not.toContain("IEC_ENVELOPE_SHAPE");
    expect(codes("60 in")).toContain("IEC_ENVELOPE_SHAPE");
  });

  it("refuses three-conductor cable and gives no numbers for it", () => {
    const done = solve({ construction: "3/C" });
    expect(done).toMatchObject({ ok: false, normal: null, verified: false });
    expect(done.errors[0]).toMatchObject({ code: "IEC_SCOPE", message: expect.stringContaining("three-conductor cable") });
  });
});
