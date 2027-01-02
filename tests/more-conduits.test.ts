// SPDX-License-Identifier: GPL-3.0-only
import { describe, expect, it } from "vitest";
import { createSession, executeCommand } from "../src/commands/dispatch.ts";
import { builtInWallText, CONDUIT_MATERIALS, CONDUIT_TYPES } from "../src/library/conduits.ts";
import { rowsFor } from "../src/ui/tables/rows.ts";

const cable = { material: "Cu", rdc20: "21.1 uOhm/ft", conductorDiameter: "0.79 in", insulationOuterDiameter: "0.95 in", jacketOuterDiameter: "0.95 in", insulationRho: "400 Ccm/W", jacketRho: "400 Ccm/W", tempNormalC: 90 };

function run(typeId: string, { concrete = true, x = "6 in", wallRho = "" } = {}) {
  const session = createSession();
  const place = { envelope: { width: "20 in", height: "14 in", topDepth: "36 in" }, ...(concrete ? {} : { installation: "direct-buried-conduit" }) };
  executeCommand(session, { command: "project.open", project: { fileType: "duc.dbank", schemaVersion: 1, project: { name: "P", units: "us" }, banks: [{ id: "B", name: "B", ambientEarthC: 20, earthRho: "90 Ccm/W", concreteRho: "55 Ccm/W", ...place, conduits: [], circuits: [] }] } });
  executeCommand(session, { command: "conduit.add", bankId: "B", conduit: { typeId, x, y: "6 in", ...(wallRho ? { wallRho } : {}) } });
  executeCommand(session, { command: "document.set", path: "banks[0].circuits", value: [{ id: "C1", conduitId: "D1", construction: "1/C", phases: 3, loadFactor: 1, role: "solve-for", cable }] });
  const done = executeCommand(session, { command: "calc.run" });
  expect(done.errors).toEqual([]);
  return { session, done, amps: done.result!.normal!.circuits[0]!.currentA ?? NaN, wall: session.parsed!.banks[0]!.conduits[0]!.wallRhoKmPerW };
}
const messages = (item: ReturnType<typeof run>) => JSON.stringify(item.done.warnings);

describe("utility duct, HDPE, and fiberglass conduit", () => {
  it("has a wall that leaves room inside, a source, and sizes in order, for every material", () => {
    for (const material of CONDUIT_MATERIALS) {
      const own = CONDUIT_TYPES.filter((type) => type.material === material.id);
      expect(own.length, material.id).toBeGreaterThan(2);
      expect(own.map((type) => type.odIn)).toEqual(own.map((type) => type.odIn).sort((a, b) => a - b));
      for (const type of own) expect(type.wallIn / type.odIn, type.id).toBeLessThan(0.16);
    }
    expect(new Set(CONDUIT_TYPES.map((type) => type.id)).size).toBe(CONDUIT_TYPES.length);
  });

  it("has SDR walls that are the diameter over the ratio, not the misprinted ones", () => {
    for (const [material, ratio] of [["hdpe-sdr11", 11], ["hdpe-sdr13_5", 13.5]] as const) {
      for (const type of CONDUIT_TYPES.filter((item) => item.material === material)) expect(Math.abs(type.odIn / ratio - type.wallIn), type.id).toBeLessThan(0.0011);
    }
    expect(CONDUIT_TYPES.find((type) => type.id === "hdpe-sdr13_5-4")!.odIn).toBe(4.5);
  });

  it.each([["db120-pvc-4", 6.5, "650"], ["hdpe-sdr11-4", 4.5, "450"], ["fiberglass-sw-4", 3.47, "347"]] as const)("gives a blank %s the wall value of its material", (typeId, value, text) => {
    const blank = run(typeId);
    expect(blank.wall).toBe(value);
    expect(builtInWallText(typeId, "us")).toBe(text);
    expect(blank.amps).toBeCloseTo(run(typeId, { wallRho: `${text} Ccm/W` }).amps, 6);
    expect(blank.done.assumptions!.filter((line) => line.includes("with no wall thermal resistivity"))).toHaveLength(1);
  });

  it("marks the values from Annex B, and not the one from the maker", () => {
    const conduits = [{ id: "D1", typeId: "hdpe-sch40-4" }, { id: "D2", typeId: "fiberglass-sw-4" }];
    expect(rowsFor("conduits", { conduits, circuits: [], layout: null, units: "us", unvalidatedPaths: [] }).map((row) => row.marked)).toEqual([["wallRho"], []]);
    const html = executeCommand(run("fiberglass-sw-4").session, { command: "report.export" }).report!.html;
    expect(html).toContain("Atkore FRE");
    expect(html).not.toContain("† Annex B");
  });

  it("warns about encased duct in the earth, and only there", () => {
    const text = "only for use in concrete";
    expect(messages(run("eb35-pvc-4"))).not.toContain(text);
    expect(messages(run("eb35-pvc-4", { concrete: false }))).toContain(text);
    expect(messages(run("fiberglass-tw-4", { concrete: false }))).toContain(text);
    expect(messages(run("eb35-pvc-4", { x: "30 in" }))).toContain("Conduit D1 is in the earth");
    expect(messages(run("db60-pvc-4", { concrete: false }))).not.toContain(text);
  });
});
