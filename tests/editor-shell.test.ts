// SPDX-License-Identifier: GPL-3.0-only
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { createSession, executeCommand } from "../src/commands/dispatch.ts";
import { IEC_NOTICE } from "../src/engine/iec.ts";
import { M_PER_IN } from "../src/engine/units.ts";
import { loadDocument } from "../src/schema/document.ts";
import { stripJsonComments } from "../src/schema/parse.ts";
import {
  STEPS,
  conduitBoxes,
  formatResultNumber,
  highlightedIds,
  shellView,
  unvalidatedThermalPaths,
} from "../src/ui/model.ts";

function exampleProject() {
  return JSON.parse(stripJsonComments(readFileSync("docs/examples/example-bank.dbank.json", "utf8"))) as {
    banks: { method?: string }[];
  };
}

describe("editor shell", () => {
  it("names the section 9 steps", () => {
    expect(STEPS.map((step) => step.label)).toEqual([
      "Project",
      "Geometry",
      "Conduits & cables",
      "Soil / thermal",
      "Run",
      "Results",
      "Save / open",
    ]);
  });

  it("draws the example bank to scale and matches calc.run", () => {
    const session = createSession();
    const project = exampleProject();
    const opened = executeCommand(session, { command: "project.open", project });
    expect(opened.ok).toBe(true);
    const ran = executeCommand(session, { command: "calc.run", bankId: "DB-EX" });
    const got = executeCommand(session, { command: "bank.get", bankId: "DB-EX" });
    expect(ran.ok).toBe(true);
    expect(got.bank).toBeTruthy();
    const view = shellView({
      bank: got.bank!,
      report: ran.result!,
      method: ran.method!,
      provenance: opened.provenance ?? [],
      bankIndex: 0,
    });

    const drawn = view.drawing!;
    expect(drawn.conduits.map((conduit) => conduit.id)).toEqual(["D1", "D2"]);
    expect(drawn.width / M_PER_IN).toBeCloseTo(20, 5);
    expect(drawn.height / M_PER_IN).toBeCloseTo(16, 5);
    expect(drawn.conduits[0]!.cx / M_PER_IN).toBeCloseTo(6, 5);
    expect(drawn.conduits[0]!.cy / M_PER_IN).toBeCloseTo(6, 5);
    expect(drawn.conduits[1]!.cx / M_PER_IN).toBeCloseTo(14, 5);
    expect(drawn.conduits[0]!.outerR * 2 / M_PER_IN).toBeCloseTo(4.4, 5);
    expect(drawn.conduits[0]!.innerR * 2 / M_PER_IN).toBeCloseTo(4, 5);
    expect((drawn.conduits[1]!.cx - drawn.conduits[0]!.cx) / drawn.width).toBeCloseTo(8 / 20, 8);
    expect((drawn.conduits[0]!.outerR * 2) / drawn.width).toBeCloseTo(4.4 / 20, 8);
    const boxes = conduitBoxes(drawn);
    expect(boxes[0]!.widthPct).toBeCloseTo((4.4 / 20) * 100, 5);
    expect(boxes[0]!.heightPct).toBeCloseTo((4.4 / 16) * 100, 5);
    expect(boxes[0]!.leftPct).toBeCloseTo(((6 - 2.2) / 20) * 100, 5);
    expect(boxes[1]!.leftPct - boxes[0]!.leftPct).toBeCloseTo((8 / 20) * 100, 5);
    expect(boxes[0]!.borePct).toBeCloseTo((4 / 4.4) * 100, 5);

    expect(view.methodLabel).toBe("Neher-McGrath");
    expect(view.solveMode).toBe("B");
    expect(view.rows).toHaveLength(2);
    ran.result!.normal!.circuits.forEach((circuit, index) => {
      const row = view.rows![index]!;
      expect(row.circuitId).toBe(circuit.id);
      expect(row.ampacityA).toBe(circuit.currentA);
      expect(row.temperatureC).toBe(circuit.temperatureC);
      const emergency = ran.result!.emergency!.circuits[index]!;
      // Held at its normal current without an emergency limit, which is not a rating.
      expect(row.emergencyAmpacityA).toBe(emergency.emergencyNotApplicable ? null : emergency.currentA);
      expect(row.emergencyTemperatureC).toBe(emergency.emergencyNotApplicable ? null : emergency.temperatureC);
      for (const shown of [row.ampacityA, row.temperatureC, row.emergencyAmpacityA, row.emergencyTemperatureC]) {
        const text = formatResultNumber(shown);
        expect(text).toBe(shown == null ? "—" : shown.toFixed(1));
        expect(text).not.toMatch(/±|\+\/-/);
      }
    });
    expect(view.exampleData).toBe(true);
    expect(view.unvalidatedPaths.length).toBeGreaterThan(0);
    expect(view.iec).toBe(false);

    expect(highlightedIds(got.bank!, { kind: "conduit", id: "D1" })).toEqual({ conduits: ["D1"], circuits: ["C1"] });
    expect(highlightedIds(got.bank!, { kind: "circuit", id: "C2" })).toEqual({ conduits: ["D2"], circuits: ["C2"] });
    expect(highlightedIds(got.bank!, { kind: "conduit", id: "D1" }).circuits).toEqual(
      highlightedIds(got.bank!, { kind: "circuit", id: "C1" }).circuits,
    );
  });

  it("shows the IEC-style notice with its result rows", () => {
    const project = exampleProject();
    project.banks[0]!.method = "iec-style";
    const session = createSession();
    executeCommand(session, { command: "project.open", project });
    const ran = executeCommand(session, { command: "calc.run", bankId: "DB-EX" });
    const got = executeCommand(session, { command: "bank.get", bankId: "DB-EX" });
    expect(ran.ok).toBe(true);
    expect(ran.verified).toBe(false);
    const view = shellView({
      bank: got.bank!,
      report: ran.result ?? null,
      method: ran.method ?? null,
      provenance: session.document?.provenance ?? [],
      bankIndex: 0,
    });
    expect(view.iec).toBe(true);
    expect(view.notice).toBe(IEC_NOTICE);
    expect(view.methodLabel).toBe("IEC-style, unverified");
    // A bank switched back keeps the notice with the old numbers, and not without them.
    const back = { ...got.bank!, method: "neher-mcgrath" as const };
    const shown = (report: typeof ran.result | null) => shellView({ bank: back, report: report ?? null, method: "iec-style", provenance: [], bankIndex: 0 }).notice;
    expect([shown(ran.result), shown(null)]).toEqual([IEC_NOTICE, null]);
    expect(view.rows!.length).toBeGreaterThan(0);
  });

  it("hides the EXAMPLE DATA banner when every thermal value is cited and the run flags none", () => {
    const project = citedProject();
    const doc = loadDocument(project);
    expect(unvalidatedThermalPaths(doc.provenance, 0, null)).toEqual([]);
    const session = createSession();
    executeCommand(session, { command: "project.open", project });
    const ran = executeCommand(session, { command: "calc.run", bankId: "DB-1" });
    const got = executeCommand(session, { command: "bank.get", bankId: "DB-1" });
    expect(ran.ok).toBe(true);
    const view = shellView({
      bank: got.bank!,
      report: ran.result!,
      method: ran.method!,
      provenance: doc.provenance,
      bankIndex: 0,
    });
    expect(view.exampleFlags).toEqual([]);
    expect(view.exampleData).toBe(false);

    const flagged = structuredClone(ran.result!);
    flagged.normal!.exampleData.push({
      quantity: "yse",
      where: "C1",
      label: "EXAMPLE DATA",
      reason: "in-house approximation",
    });
    const withFlag = shellView({
      bank: got.bank!,
      report: flagged,
      method: ran.method!,
      provenance: doc.provenance,
      bankIndex: 0,
    });
    expect(withFlag.exampleData).toBe(true);
    expect(withFlag.exampleFlags).toEqual([{ where: "C1", quantity: "yse", reason: "in-house approximation" }]);
  });
});

function citedProject() {
  const cable = {
    provenance: "[N4]",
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
  };
  return {
    fileType: "duc.dbank",
    schemaVersion: 1,
    project: { name: "Cited", units: "us", provenance: "[N4]" },
    banks: [
      {
        provenance: "[N4]",
        id: "DB-1",
        name: "DB-1",
        method: "neher-mcgrath",
        solveMode: "B",
        frequencyHz: 60,
        ambientEarthC: "20 C",
        earthRho: "90 Ccm/W",
        concreteRho: "85 Ccm/W",
        installation: "duct-bank",
        diffusivity: { mode: "constant", provenance: "[N4]" },
        envelope: { width: "16 in", height: "16 in", topDepth: "30 in" },
        conduits: [
          {
            provenance: "[N4]",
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
            provenance: "[N4]",
            id: "C1",
            conduitId: "D1",
            role: "solve-for",
            loadFactor: 1,
            phases: 3,
            arrangement: "equilateral",
            bonding: "none",
            cable,
          },
        ],
      },
    ],
  };
}
