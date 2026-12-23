// SPDX-License-Identifier: GPL-3.0-only
/** Project fields, the unit switch and library reset. Issue 19. Every bank here is made up: EXAMPLE DATA. */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import "../src/commands/register-cables.ts";
import { createSession, executeCommand, type CommandRequest, type Session } from "../src/commands/dispatch.ts";
import type { Raw } from "../src/schema/layout.ts";
import { parseProject, stripJsonComments } from "../src/schema/parse.ts";
import { shownIn } from "../src/schema/unit-fields.ts";
import { originIn } from "../src/ui/edit-types.ts";

/** Every unit-bearing field as a bare number, so each one has to survive the switch. */
function bareProject(units: "us" | "si"): Raw {
  const k = units === "us" ? 1 : 25.4;
  const rho = units === "us" ? 1 : 0.01;
  const shield = { form: "tape", thickness: 0.005 * k, meanDiameter: 1.1 * k, rdc20: units === "us" ? 300 : 0.00098 };
  const cable = { material: "Cu", rdc20: units === "us" ? 21.6 : 7.1e-5, conductorDiameter: 0.78 * k, insulationOuterDiameter: "1.09" as unknown, insulationRho: 400 * rho, jacketRho: 500 * rho, tempNormalC: 105, tempEmergC: 140 };
  cable.insulationOuterDiameter = String(1.09 * k);
  return {
    fileType: "duc.dbank", schemaVersion: 1, project: { name: "t", units },
    banks: [{
      id: "B", name: "B", method: "neher-mcgrath", solveMode: "B", frequencyHz: 60, installation: "duct-bank",
      ambientEarthC: 20, earthRho: 90 * rho, concreteRho: 55 * rho, provenance: "import",
      envelope: { width: 30 * k, height: 20 * k, topDepth: 36 * k },
      conduits: [
        { id: "D1", x: 8 * k, y: 8 * k, innerDiameter: 5.047 * k, wallThickness: 0.258 * k, wallRho: 480 * rho, metallic: false, grounds: [{ count: 1, outerDiameter: 0.3 * k }] },
        { id: "D2", x: 20 * k, y: 8 * k, depth: 44 * k, innerDiameter: 5.047 * k, outerDiameter: 5.563 * k, wallRho: 480 * rho, metallic: false },
      ],
      circuits: [
        { id: "C1", conduitId: "D1", bonding: "single-point", runLength: units === "us" ? 1000 : 300, loadFactor: 0.75, cable: { ...cable, jacketThickness: 0.08 * k, shield } },
        { id: "C2", conduitId: "D2", cable: { ...cable, jacketOuterDiameter: 1.25 * k }, neutral: { currentCarrying: true, outerDiameter: 1 * k } },
      ],
    }],
  };
}

function open(project: unknown): Session {
  const session = createSession();
  executeCommand(session, { command: "project.open", project });
  return session;
}
const send = (session: Session, request: CommandRequest) => executeCommand(session, request);
const switchTo = (session: Session, units: string) => send(session, { command: "project.update", project: { units } });
const solve = (session: Session) => JSON.stringify(send(session, { command: "calc.run" }).result);

describe("unit switch", () => {
  it("leaves every parsed number and every result identical to the last bit, there and back", () => {
    const example = JSON.parse(stripJsonComments(readFileSync("docs/examples/example-bank.dbank.json", "utf8"))) as unknown;
    for (const project of [bareProject("us"), bareProject("si"), example]) {
      const session = open(project);
      const banks = JSON.stringify(parseProject(session.document!.raw).banks);
      const result = solve(session);
      expect(result).toContain("currentA");
      const from = session.parsed!.project!.units;
      for (const units of from === "us" ? ["si", "us"] : ["us", "si"]) {
        expect(switchTo(session, units).errors).toEqual([]);
        expect(session.parsed!.project!.units).toBe(units);
        expect(JSON.stringify(session.parsed!.banks)).toBe(banks);
        expect(solve(session)).toBe(result);
      }
    }
  });

  it("is one undo step, keeps the source of each value and leaves other fields alone", () => {
    const project = bareProject("us");
    (project.banks as Raw[])[0]!.myNote = { width: 12 };
    const session = open(project);
    const before = structuredClone(session.document!.raw) as Raw;
    const tag = (path: string) => session.document!.provenance.find((item) => item.path === path)?.tag;
    switchTo(session, "si");
    expect(session.undo.length).toBe(1);
    expect(tag("banks[0].earthRho")).toBe("import");
    expect(((session.document!.raw as { banks: Raw[] }).banks[0]!.myNote as Raw).width).toBe(12);
    send(session, { command: "undo" });
    expect(session.document!.raw).toEqual(before);
  });

  it("reads a bare number in the new units, and an explicit unit in either", () => {
    const session = open(bareProject("us"));
    switchTo(session, "si");
    const width = () => session.parsed!.banks[0]!.envelope!.widthM;
    for (const [text, metres] of [["914", 0.914], ["36 in", 0.9144], ["0.9 m", 0.9]] as const) {
      send(session, { command: "geometry.set", envelope: { width: text } });
      expect(width()).toBeCloseTo(metres, 12);
    }
    send(session, { command: "circuit.update", id: "C1", circuit: { currentA: "210 A", role: "fixed-current" } });
    expect(session.parsed!.banks[0]!.circuits[0]!.currentA).toBe(210);
  });

  it("shows a value in project units", () => {
    expect(shownIn("36 in", "us", "section")).toBe("36 in");
    expect(shownIn("36 in", "si", "section")).toBe("914.4 mm");
    expect(shownIn("90 Ccm/W", "si", "rho")).toBe("0.9 K·m/W");
    expect(shownIn("0.9 K·m/W", "us", "rho")).toBe("90 Ccm/W");
    expect(shownIn("1000 ft", "si", "run")).toBe("304.8 m");
    expect(shownIn("304.8 m", "us", "run")).toBe("1000 ft");
    expect(shownIn(36, "si", "section")).toBe("36");
    expect(shownIn("3 furlongs", "si", "section")).toBe("3 furlongs");
  });
});

describe("project fields and library reset", () => {
  it("sets the header, and refuses a blank name and unknown fields", () => {
    const session = open(bareProject("us"));
    send(session, { command: "project.update", project: { name: " Site 4 ", number: "77", engineer: "E. One" } });
    expect(session.parsed!.project).toMatchObject({ name: "Site 4", number: "77", engineer: "E. One" });
    for (const project of [{ name: " " }, { units: "cgs" }, { colour: "red" }, {}]) expect(send(session, { command: "project.update", project }).ok).toBe(false);
  });

  it("types over a library value and takes it back", () => {
    const session = open(bareProject("us"));
    send(session, { command: "circuit.add", conduitId: "D1", cableRow: { id: "SW-10000-500", insulationRho: "350" } });
    const cable = () => (((session.document!.raw as { banks: Raw[] }).banks[0]!.circuits as Raw[])[2]!.cable as Raw);
    const library = structuredClone(cable());
    const id = "C3";
    expect(send(session, { command: "circuit.update", id, cableValues: { tempEmergC: "120", conductorDiameter: "20 mm" } }).errors).toEqual([]);
    expect(cable()).toMatchObject({ tempEmergC: 120, tempEmergSource: "user", conductorDiameter: "20 mm" });
    expect(send(session, { command: "circuit.update", id, cableValues: { conductorDiameter: "9" } }).errors[0]!.code).toBe("CABLE");
    send(session, { command: "circuit.update", id, resetCable: ["tempEmergC", "conductorDiameter"] });
    expect(cable()).toEqual(library);
    const origin = originIn(session.document!.provenance, "banks[0]");
    expect(origin("circuits[2].cable.conductorDiameter")).toBe("library");
    expect(origin("circuits[2].cable.insulationRho")).toBe("entered");
    expect(send(session, { command: "circuit.update", id: "C1", resetCable: ["rdc20"] }).ok).toBe(false);
  });
});
