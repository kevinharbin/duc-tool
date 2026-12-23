// SPDX-License-Identifier: GPL-3.0-only
/** Inputs and layouts that once gave a wrong ampacity without a message. Every bank here is made up: EXAMPLE DATA. */
import { describe, expect, it } from "vitest";
import "../src/commands/register-cables.ts";
import { createSession, executeCommand } from "../src/commands/dispatch.ts";
import { solveBank } from "../src/engine/solve.ts";
import { bankLayout } from "../src/schema/layout.ts";
import { parseProject } from "../src/schema/parse.ts";
import { circuitRows } from "../src/ui/model.ts";

type Raw = Record<string, unknown>;

const cable = {
  material: "Cu", sizeKcmil: 500, layFactor: 1.02, conductorDiameter: "0.789 in", insulationThickness: "0.095 in",
  jacketThickness: "0 in", insulationRho: "350 Ccm/W", tempNormalC: 90, tempEmergC: 105, tempEmergSource: "user",
};
const shield = { form: "tape", thickness: "0.005 in", meanDiameter: "0.98 in", rdc20: "300 uOhm/ft" };
const duct = (id: string, x: number, y: number, more: Raw = {}): Raw => ({
  id, x: `${x} in`, y: `${y} in`, innerDiameter: "5 in", wallThickness: "0.25 in", wallRho: "480 Ccm/W", metallic: false, magnetic: false, ...more,
});
const circuit = (id: string, conduitId: string, more: Raw = {}): Raw => ({
  id, conduitId, role: "solve-for", loadFactor: 1, phases: 3, arrangement: "equilateral", bonding: "none", cable, ...more,
});
const nine = Array.from({ length: 9 }, (_, i) => duct(`D${i + 1}`, 8 + 8 * (i % 3), 8 + 8 * Math.floor(i / 3)));

function file(bank: Raw): Raw & { banks: Raw[] } {
  return {
    fileType: "duc.dbank", schemaVersion: 1, project: { name: "Audit", units: "us" },
    banks: [{
      id: "B", name: "B", method: "neher-mcgrath", solveMode: "B", frequencyHz: 60, ambientEarthC: "20 C", earthRho: "90 Ccm/W", concreteRho: "55 Ccm/W",
      installation: "duct-bank", envelope: { width: "32 in", height: "32 in", topDepth: "30 in" }, conduits: nine, circuits: [circuit("C1", "D1")], ...bank,
    }],
  };
}

function open(bank: Raw) {
  const session = createSession();
  executeCommand(session, { command: "project.open", project: file(bank) });
  return session;
}
const run = (bank: Raw) => executeCommand(open(bank), { command: "calc.run", bankId: "B" });

function solved(bank: Raw) {
  const parsed = parseProject(file(bank));
  expect(parsed.errors).toEqual([]);
  const report = solveBank(parsed.banks[0]!, { b8Comparison: false });
  expect(report.errors).toEqual([]);
  return { bank: parsed.banks[0]!, report, normal: report.normal! };
}
const hottest = (normal: ReturnType<typeof solved>["normal"], id: string) =>
  Math.max(...normal.conductors.filter((item) => item.circuitId === id).map((item) => item.temperatureC!));

function codes(bank: Raw): string[] {
  const out = run(bank);
  expect(out.ok).toBe(false);
  expect(out.result?.normal?.circuits ?? []).toEqual([]);
  return out.errors.map((issue) => issue.code);
}

const split = (a: string, b: string, c: string) => [{ phase: "A", conduitId: a }, { phase: "B", conduitId: b }, { phase: "C", conduitId: c }];

describe("one current per circuit", () => {
  const others = [circuit("C2", "D2"), circuit("C3", "D4"), circuit("C4", "D6"), circuit("C5", "D8")];

  it("rates a split circuit by its hottest phase, whichever phase that is", () => {
    const ratings = [["D1", "D5", "D9"], ["D5", "D1", "D9"], ["D1", "D9", "D5"]].map(([a, b, c]) => {
      const { normal } = solved({ circuits: [circuit("C1", a!, { placements: split(a!, b!, c!) }), ...others] });
      const phases = normal.conductors.filter((item) => item.circuitId === "C1");
      expect(new Set(phases.map((item) => item.currentA)).size).toBe(1);
      const middle = phases.find((item) => item.conduitId === "D5")!;
      expect(middle.temperatureC).toBeCloseTo(90, 2);
      for (const item of phases) if (item !== middle) expect(item.temperatureC).toBeLessThan(88);
      return normal.circuits[0]!.currentA!;
    });
    expect(ratings[1]).toBeCloseTo(ratings[0]!, 1);
    expect(ratings[2]).toBeCloseTo(ratings[0]!, 1);
  });

  it("gives ratings that put the hottest conductor on its limit when run as loads", () => {
    let seed = 7;
    const next = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
    const spare = (used: Set<string>) => {
      let id = "";
      do id = `D${1 + next(9)}`; while (used.has(id));
      used.add(id);
      return id;
    };
    for (let round = 0; round < 40; round++) {
      const used = new Set<string>();
      const circuits = Array.from({ length: 1 + next(3) }, (_, i) => {
        const wire = { cable: next(2) ? { ...cable, jacketThickness: "0.08 in", shield } : cable, bonding: next(2) ? "both-ends" : "single-point" };
        const more: Raw = { loadFactor: 0.5 + next(6) / 10, ...("shield" in wire.cable ? wire : {}), neutral: next(4) === 0 ? { currentCarrying: true, currentFraction: 0.5 + next(15) / 10 } : undefined };
        if (next(2)) return circuit(`C${i}`, spare(used), more);
        const ducts = [spare(used), spare(used), spare(used)] as const;
        return circuit(`C${i}`, ducts[0], { ...more, placements: split(...ducts) });
      });
      const rated = solved({ circuits });
      const loaded = solved({ solveMode: "C", circuits: circuits.map((item, i) => ({ ...item, currentA: rated.normal.circuits[i]!.currentA })) });
      for (const item of circuits) expect(hottest(loaded.normal, item.id as string), `round ${round} ${JSON.stringify(circuits)}`).toBeCloseTo(90, 1);
    }
  }, 60_000);

  it("lets a neutral that runs hotter than the phases set the rating, in modes A and B", () => {
    for (const solveMode of ["A", "B"]) {
      const { normal } = solved({ solveMode, circuits: [circuit("C1", "D1", { neutral: { currentCarrying: true, currentFraction: 1.9 } })] });
      expect(hottest(normal, "C1")).toBeCloseTo(90, 1);
      expect(normal.conductors.find((item) => item.kind === "neutral")!.temperatureC).toBeCloseTo(90, 1);
    }
  });
});

describe("fixed current", () => {
  it("blocks a blank load and takes 0 A as no load", () => {
    const alone = solved({ circuits: [circuit("C1", "D1")] }).normal.circuits[0]!.currentA!;
    expect(codes({ circuits: [circuit("C1", "D1"), circuit("C2", "D2", { role: "fixed-current" })] })).toEqual(["FIXED_CURRENT_LOAD"]);
    const { normal } = solved({ circuits: [circuit("C1", "D1"), circuit("C2", "D2", { role: "fixed-current", currentA: 0 })] });
    expect(normal.circuits[1]!.currentA).toBe(0);
    expect(normal.circuits[0]!.currentA).toBeCloseTo(alone, 1);
  });

  it("solves a shielded circuit at 0 A beside a loaded one", () => {
    const wire = { cable: { ...cable, jacketThickness: "0.08 in", shield }, bonding: "both-ends" };
    const { normal } = solved({ circuits: [circuit("C1", "D1", wire), circuit("C2", "D2", { ...wire, role: "fixed-current", currentA: 0 })] });
    expect(normal.circuits[1]!.currentA).toBe(0);
    for (const item of normal.conductors.slice(3)) expect(Number.isFinite(item.temperatureC) && item.ysc === 0).toBe(true);
  });
});

describe("over the limit", () => {
  it("warns and marks the table for a load that is too high", () => {
    const { bank, report, normal } = solved({ solveMode: "C", circuits: [circuit("C1", "D1", { currentA: 700 }), circuit("C2", "D2", { currentA: 100 })] });
    expect(normal.circuits[0]!.overLimit).toBe(true);
    expect(report.warnings.filter((item) => item.code === "OVER_LIMIT").map((item) => item.path)).toContain("C1");
    const [hot, cool] = circuitRows(bank, report);
    expect(hot).toMatchObject({ loadEntered: true, overLimitC: 90 });
    expect(cool!.overLimitC).toBeNull();
  });

  it("does not warn at a rating", () => {
    for (const solveMode of ["A", "B"]) {
      expect(solved({ solveMode, circuits: [circuit("C1", "D1"), circuit("C2", "D5")] }).report.warnings.filter((item) => item.code === "OVER_LIMIT")).toEqual([]);
    }
  });

  it("shows no numbers for a solve that did not finish", () => {
    const { bank, report } = solved({});
    const [row] = circuitRows(bank, { ...report, normal: { ...report.normal!, final: false } });
    expect(row).toMatchObject({ ampacityA: null, temperatureC: null });
  });
});

describe("values that cannot be real", () => {
  const cases: [string, Raw, string][] = [
    ["negative earth resistivity", { earthRho: "-90 Ccm/W" }, "RANGE"],
    ["negative concrete resistivity", { concreteRho: "-55 Ccm/W" }, "RANGE"],
    ["zero frequency", { frequencyHz: 0 }, "RANGE"],
    ["negative insulation resistivity", { circuits: [circuit("C1", "D1", { cable: { ...cable, insulationRho: "-350 Ccm/W" } })] }, "RANGE"],
    ["negative wall resistivity", { conduits: [duct("D1", 8, 8, { wallRho: "-480 Ccm/W" })] }, "RANGE"],
    ["loss factor over 1", { circuits: [circuit("C1", "D1", { lossFactor: 5 })] }, "RANGE"],
    ["negative loss factor", { circuits: [circuit("C1", "D1", { lossFactor: -1 })] }, "RANGE"],
    ["negative share", { circuits: [circuit("C1", "D1", { share: -1 })] }, "RANGE"],
    ["negative current", { circuits: [circuit("C1", "D1", { role: "fixed-current", currentA: -100 })] }, "RANGE"],
    ["negative percent load factor", { circuits: [circuit("C1", "D1", { loadFactor: "-20%" })] }, "LOAD_FACTOR"],
    ["percent load factor over 100", { circuits: [circuit("C1", "D1", { loadFactor: "150%" })] }, "LOAD_FACTOR"],
    ["insulation smaller than the conductor", { circuits: [circuit("C1", "D1", { cable: { ...cable, insulationThickness: undefined, insulationOuterDiameter: "0.5 in" } })] }, "INSULATION"],
    ["no phases", { circuits: [circuit("C1", "D1", { phases: 0 })] }, "PHASES"],
    ["part of a phase", { circuits: [circuit("C1", "D1", { phases: 1.4 })] }, "PHASES"],
    ["limit below ambient", { circuits: [circuit("C1", "D1", { cable: { ...cable, tempNormalC: 15 } })] }, "TEMP_LIMIT"],
    ["two circuits with one id", { circuits: [circuit("C1", "D1"), circuit("C1", "D2")] }, "CIRCUIT_ID"],
    ["two conduits with one id", { conduits: [duct("D1", 8, 8), duct("D1", 16, 8)] }, "CONDUIT_ID"],
    ["a conduit that does not exist", { circuits: [circuit("C1", "D77")] }, "CONDUIT_REF"],
    ["a y and a depth that disagree", { conduits: [duct("D1", 8, 8, { depth: "60 in" })] }, "CONDUIT_DEPTH"],
  ];
  it.each(cases)("blocks %s", (_name, bank, code) => expect(codes(bank)).toContain(code));

  it("still opens and saves such a file", () => {
    const session = open({ earthRho: "-90 Ccm/W" });
    expect(session.document).not.toBeNull();
    expect(executeCommand(session, { command: "project.save" }).ok).toBe(true);
  });
});

describe("buried in the same place", () => {
  const bank = (x: (string | undefined)[]) => ({
    installation: "direct-buried-cable", envelope: undefined, conduits: [],
    circuits: x.map((at, i) => ({ id: `C${i + 1}`, role: "solve-for", loadFactor: 1, cable, burial: { depth: "36 in", ...(at ? { x: at } : {}) } })),
  });
  it("blocks circuits with no x of their own, and runs them side by side", () => {
    expect(codes(bank([undefined, undefined]))).toContain("BURIED_OVERLAP");
    expect(solved(bank(["0 in", "7.5 in"])).normal.circuits).toHaveLength(2);
    expect(solved(bank([undefined])).normal.circuits).toHaveLength(1);
  });
});

describe("conduit depth", () => {
  const { y: _y, ...noY } = duct("D1", 8, 8) as { y: string };
  const deep = { ...noY, depth: "46 in" };

  it("draws and calculates a conduit given by depth at the same place", () => {
    expect(bankLayout(file({ conduits: [deep] }), "B")!.conduits[0]!.yM).toBeCloseTo(16 * 0.0254, 9);
    const byDepth = solved({ conduits: [deep] }).normal.circuits[0]!.currentA!;
    expect(byDepth).toBeCloseTo(solved({ conduits: [duct("D1", 8, 16)] }).normal.circuits[0]!.currentA!, 6);
  });

  it("follows a move and a new top depth", () => {
    const session = open({ conduits: [deep] });
    const conduit = () => (session.document!.raw as { banks: { conduits: Raw[] }[] }).banks[0]!.conduits[0]!;
    expect(executeCommand(session, { command: "geometry.set", bankId: "B", envelope: { topDepth: "40" } }).ok).toBe(true);
    expect(conduit().depth).toBeUndefined();
    expect(bankLayout(session.document!.raw, "B")!.conduits[0]!.yM).toBeCloseTo(16 * 0.0254, 9);
    const again = open({ conduits: [deep] });
    expect(executeCommand(again, { command: "conduit.update", bankId: "B", id: "D1", conduit: { y: "8" } }).ok).toBe(true);
    expect(executeCommand(again, { command: "calc.run", bankId: "B" }).result!.normal!.circuits[0]!.currentA).toBeCloseTo(solved({ conduits: [duct("D1", 8, 8)] }).normal.circuits[0]!.currentA!, 6);
  });
});

describe("document.set paths", () => {
  it("cannot reach the program's own objects", () => {
    for (const path of ["__proto__.polluted", "constructor.prototype.polluted", "banks[0].__proto__.polluted"]) {
      const out = executeCommand(open({}), { command: "document.set", path, value: 1 });
      expect(out.ok).toBe(false);
      expect(out.errors[0]!.code).toBe("PATH");
    }
    expect(({} as Raw).polluted).toBeUndefined();
  });
});

describe("a circuit that its neighbours already heat past its limit", () => {
  /** Nine circuits, with the middle one held to a lower temperature. */
  const bank = (middle: Raw | null, more: Raw = {}): Raw => ({
    earthRho: "150 Ccm/W", concreteRho: "85 Ccm/W",
    circuits: nine.flatMap((_, i) => (i === 4 ? (middle ? [circuit("C5", "D5", middle)] : []) : [circuit(`C${i + 1}`, `D${i + 1}`)])),
    ...more,
  });
  const amps = (normal: ReturnType<typeof solved>["normal"], id: string) => normal.circuits.find((item) => item.id === id)!.currentA!;
  const alone = solved(bank(null));

  it.each([80, 75, 60])("gives no heat at 0 A, so the others carry what they carry without it (%i °C)", (tempNormalC) => {
    const mixed = solved(bank({ cable: { ...cable, tempNormalC, tempEmergC: tempNormalC } }));
    expect(amps(mixed.normal, "C5")).toBe(0);
    expect(mixed.report.warnings.some((issue) => issue.code === "OVER_LIMIT" && issue.path === "C5")).toBe(true);
    for (const id of ["C1", "C2", "C4", "C9"]) expect(amps(mixed.normal, id)).toBeCloseTo(amps(alone.normal, id), 1);
    for (const id of ["C1", "C2"]) {
      expect(amps(mixed.report.emergency!, id)).toBeCloseTo(amps(alone.report.emergency!, id), 0);
    }
  });

  it("reaches the same temperatures when its currents are entered as loads", () => {
    const middle = { cable: { ...cable, tempNormalC: 60 } };
    const found = solved(bank(middle)).normal;
    const loaded = bank(middle, { solveMode: "C" });
    for (const item of loaded.circuits as Raw[]) item.currentA = amps(found, item.id as string);
    const back = solved(loaded).normal;
    for (const item of nine.map((_, i) => `C${i + 1}`)) expect(hottest(back, item)).toBeCloseTo(hottest(found, item), 1);
  });

  it("does the same for a fixed-temperature circuit in mode D", () => {
    const mixed = solved(bank({ role: "fixed-temperature", temperatureC: 60 }, { solveMode: "D" }));
    expect(amps(mixed.normal, "C5")).toBe(0);
    expect(amps(mixed.normal, "C1")).toBeCloseTo(amps(alone.normal, "C1"), 1);
  });

  it("brings back a circuit that has room once another is held at 0 A", () => {
    const edge = bank({ cable: { ...cable, tempNormalC: 60 } });
    (edge.circuits as Raw[])[1] = circuit("C2", "D2", { cable: { ...cable, tempNormalC: 75 } });
    const { normal } = solved(edge);
    for (const item of normal.circuits) {
      if (item.currentA! > 0.01) expect(item.temperatureC!).toBeCloseTo(item.limitC!, 1);
      else expect(item.temperatureC!).toBeGreaterThan(item.limitC! - 0.05);
    }
  });
});

describe("a bank named after the id of another bank", () => {
  it("is never run, read or reported in place of it", () => {
    const project = file({});
    const first = project.banks[0]!;
    project.banks = [{ ...first, id: "X", name: "NORTH", ambientEarthC: "5 C" }, { ...structuredClone(first), id: "NORTH", name: "SOUTH", ambientEarthC: "30 C" }];
    const session = createSession();
    expect(executeCommand(session, { command: "project.open", project }).ok).toBe(true);
    const amp = (bankId: string) => executeCommand(session, { command: "calc.run", bankId }).result!.normal!.circuits[0]!.currentA!;
    expect(amp("NORTH")).toBeLessThan(amp("X"));
    expect(amp("SOUTH")).toBe(amp("NORTH"));
    expect(executeCommand(session, { command: "bank.get", bankId: "NORTH" }).bank!.name).toBe("SOUTH");
    expect(executeCommand(session, { command: "report.export", bankId: "NORTH" }).report!.title).toContain("SOUTH");
  });
});

it("states the mutual heating method that is used", () => {
  const text = solved({}).report.assumptions.find((item) => item.startsWith("Mutual heating uses"))!;
  expect(text).toContain("concrete thermal resistivity");
  expect(text).toContain("same Gb correction");
});
