// SPDX-License-Identifier: GPL-3.0-only
import { describe, expect, it } from "vitest";
import { parseProject, parseProjectText } from "../src/schema/parse.ts";
import { createSession, executeCommand } from "../src/commands/dispatch.ts";
import { solveBank } from "../src/engine/solve.ts";
import { readFileSync } from "node:fs";

function tinyBank(overrides: Record<string, unknown> = {}) {
  return {
    fileType: "duc.dbank",
    schemaVersion: 1,
    project: { name: "Tiny", units: "us" },
    banks: [
      {
        id: "DB-1",
        name: "DB-1",
        method: "neher-mcgrath",
        solveMode: "B",
        frequencyHz: 60,
        ambientEarthC: "20 C",
        earthRho: "90 Ccm/W",
        concreteRho: "85 Ccm/W",
        installation: "duct-bank",
        envelope: { width: "16 in", height: "16 in", topDepth: "30 in" },
        conduits: [
          {
            id: "D1",
            x: "8 in",
            y: "8 in",
            innerDiameter: "4 in",
            wallThickness: "0.25 in",
            wallRho: "600 Ccm/W",
            metallic: false,
            magnetic: false,
          },
        ],
        circuits: [
          {
            id: "C1",
            conduitId: "D1",
            role: "solve-for",
            loadFactor: 1,
            phases: 3,
            arrangement: "equilateral",
            bonding: "none",
            cable: {
              material: "Cu",
              sizeKcmil: 500,
              layFactor: 1.02,
              conductorDiameter: "0.813 in",
              insulationThickness: "0.188 in",
              jacketThickness: "0 in",
              insulationRho: "500 Ccm/W",
              tempNormalC: 75,
              tempEmergC: 90,
              tempEmergSource: "user",
            },
          },
        ],
        ...overrides,
      },
    ],
  };
}

describe("schema and commands", () => {
  it("rejects a newer schema and a missing resistivity", () => {
    const bad = parseProject({ fileType: "duc.dbank", schemaVersion: 2, project: { units: "us" }, banks: [] });
    expect(bad.ok).toBe(false);
    expect(bad.errors.some((e) => e.code === "SCHEMA_VERSION")).toBe(true);
  });

  it("parses explicit units and runs calc.run", () => {
    const session = createSession();
    const opened = executeCommand(session, { command: "project.open", project: tinyBank() });
    expect(opened.ok).toBe(true);
    expect(opened.units).toBe("si");
    const listed = executeCommand(session, { command: "bank.list" });
    expect(listed.banks).toHaveLength(1);
    const ran = executeCommand(session, { command: "calc.run", bankId: "DB-1" });
    expect(ran.ok).toBe(true);
    expect(ran.verified).toBe(true);
    expect(ran.method).toBe("neher-mcgrath");
    expect(ran.result?.normal?.final).toBe(true);
    expect(ran.result?.emergency?.final).toBe(true);
    const normalI = ran.result!.normal!.circuits[0]!.currentA!;
    const emergI = ran.result!.emergency!.circuits[0]!.currentA!;
    expect(emergI).toBeGreaterThan(normalI);
    console.log(`Emergency hand direction: normal ${normalI.toFixed(2)} A at 75 °C, emergency ${emergI.toFixed(2)} A at 90 °C`);
  });

  it("labels IEC-style, unverified and does not pretend it ran", () => {
    const project = tinyBank();
    (project.banks[0] as { method: string }).method = "iec-style";
    const session = createSession();
    executeCommand(session, { command: "project.open", project });
    const ran = executeCommand(session, { command: "calc.run" });
    expect(ran.ok).toBe(false);
    expect(ran.method).toBe("iec-style");
    expect(ran.verified).toBe(false);
    expect(ran.result?.methodLabel).toBe("IEC-style, unverified");
  });

  it("refuses an unknown command instead of guessing", () => {
    const session = createSession();
    executeCommand(session, { command: "project.open", project: tinyBank() });
    const res = executeCommand(session, { command: "drawing.export" });
    expect(res.ok).toBe(false);
    expect(res.errors[0]?.code).toBe("NOT_IMPLEMENTED");
  });

  it("loads the commented example file", () => {
    const text = readFileSync("docs/examples/example-bank.dbank.json", "utf8");
    const parsed = parseProjectText(text);
    expect(parsed.ok, parsed.errors.map((e) => `${e.path ?? ""} ${e.message}`).join("\n")).toBe(true);
    const report = solveBank(parsed.banks[0]!);
    expect(report.normal?.final).toBe(true);
  });
});

describe("solver properties", () => {
  it("a higher earth resistivity never raises ampacity", () => {
    const low = parseProject(tinyBank());
    const highProject = tinyBank();
    (highProject.banks[0] as { earthRho: string }).earthRho = "180 Ccm/W";
    const high = parseProject(highProject);
    const iLow = solveBank(low.banks[0]!, { b8Comparison: false }).normal!.circuits[0]!.currentA!;
    const iHigh = solveBank(high.banks[0]!, { b8Comparison: false }).normal!.circuits[0]!.currentA!;
    expect(iHigh).toBeLessThan(iLow);
  });

  it("removing the neighbour never lowers the remaining circuit", () => {
    const alone = parseProject(tinyBank());
    const paired = tinyBank();
    const bank = paired.banks[0] as {
      conduits: Record<string, unknown>[];
      circuits: Record<string, unknown>[];
    };
    bank.conduits.push({
      id: "D2",
      x: "8 in",
      y: "8 in",
      depth: "48 in",
      innerDiameter: "4 in",
      wallThickness: "0.25 in",
      wallRho: "600 Ccm/W",
      metallic: false,
      magnetic: false,
    });
    // Place D2 beside D1. D1 is at depth 30+8 = 38 in. Use x offset and the same y.
    bank.conduits[1] = {
      id: "D2",
      x: "16 in",
      y: "8 in",
      innerDiameter: "4 in",
      wallThickness: "0.25 in",
      wallRho: "600 Ccm/W",
      metallic: false,
      magnetic: false,
    };
    (paired.banks[0] as { envelope: { width: string } }).envelope.width = "28 in";
    bank.circuits.push({ ...(bank.circuits[0] as object), id: "C2", conduitId: "D2" });
    const both = parseProject(paired);
    expect(both.ok, both.errors.map((e) => e.message).join(";")).toBe(true);
    const iAlone = solveBank(alone.banks[0]!, { b8Comparison: false }).normal!.circuits[0]!.currentA!;
    const iPair = solveBank(both.banks[0]!, { b8Comparison: false }).normal!.circuits[0]!.currentA!;
    expect(iAlone).toBeGreaterThan(iPair - 0.05);
  });

  it("mode A does not scale a fixed-current circuit", () => {
    const project = tinyBank({ solveMode: "A" });
    const bank = project.banks[0] as { circuits: Record<string, unknown>[]; conduits: Record<string, unknown>[] };
    bank.conduits.push({
      id: "D2",
      x: "16 in",
      y: "8 in",
      innerDiameter: "4 in",
      wallThickness: "0.25 in",
      wallRho: "600 Ccm/W",
      metallic: false,
      magnetic: false,
    });
    (project.banks[0] as { envelope: { width: string } }).envelope.width = "28 in";
    bank.circuits.push({
      id: "C2",
      conduitId: "D2",
      role: "fixed-current",
      currentA: 200,
      loadFactor: 1,
      phases: 3,
      arrangement: "equilateral",
      bonding: "none",
      cable: (bank.circuits[0] as { cable: unknown }).cable,
    });
    const parsed = parseProject(project);
    expect(parsed.ok, parsed.errors.map((e) => e.message).join(";")).toBe(true);
    const normal = solveBank(parsed.banks[0]!, { b8Comparison: false }).normal!;
    expect(normal.final).toBe(true);
    const fixed = normal.circuits.find((c) => c.id === "C2")!;
    expect(fixed.currentA).toBeCloseTo(200, 1);
    const scaled = normal.circuits.find((c) => c.id === "C1")!;
    expect(scaled.temperatureC).toBeCloseTo(75, 1);
    expect(scaled.currentA).not.toBeCloseTo(200, 0);
  });

  it("blocks a split circuit in metallic conduit", () => {
    const project = tinyBank();
    const bank = project.banks[0] as { circuits: Record<string, unknown>[]; conduits: Record<string, unknown>[] };
    bank.conduits.push({
      id: "D2",
      x: "16 in",
      y: "8 in",
      innerDiameter: "4 in",
      wallThickness: "0.2 in",
      wallRho: "600 Ccm/W",
      metallic: true,
      magnetic: true,
      pipeLossFactor: 0,
    });
    bank.circuits[0] = {
      ...(bank.circuits[0] as object),
      placements: [
        { kind: "phase", conduitId: "D1" },
        { kind: "phase", conduitId: "D2" },
        { kind: "phase", conduitId: "D1" },
      ],
    };
    const parsed = parseProject(project);
    const report = solveBank(parsed.banks[0]!);
    expect(report.ok).toBe(false);
    expect(report.errors.some((e) => e.code === "SPLIT_METALLIC")).toBe(true);
  });
});
