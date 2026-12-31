// SPDX-License-Identifier: GPL-3.0-only
import { describe, expect, it } from "vitest";
import { createSession, executeCommand } from "../src/commands/dispatch.ts";
import { PVC_WALL_LINE } from "../src/library/conduits.ts";
import { unvalidatedThermalPaths } from "../src/results/example-data.ts";
import { rowsFor } from "../src/ui/tables/rows.ts";

const cable = { material: "Cu", rdc20: "21.1 uOhm/ft", conductorDiameter: "0.79 in", insulationOuterDiameter: "0.95 in", jacketOuterDiameter: "0.95 in", insulationRho: "400 Ccm/W", jacketRho: "400 Ccm/W", tempNormalC: 90 };

/** Two conduits of one type, with one circuit. The wall value is entered or left out. */
function bank(typeId: string, wallRho?: string, units = "us") {
  const session = createSession();
  executeCommand(session, { command: "project.open", project: { fileType: "duc.dbank", schemaVersion: 1, project: { name: "P", units }, banks: [{ id: "B", name: "B", ambientEarthC: 20, earthRho: "90 Ccm/W", concreteRho: "55 Ccm/W", envelope: { width: "20 in", height: "14 in", topDepth: "36 in" }, conduits: [], circuits: [] }] } });
  for (const x of ["6 in", "13.5 in"]) {
    const added = executeCommand(session, { command: "conduit.add", bankId: "B", conduit: { typeId, x, y: "6 in", ...(wallRho ? { wallRho } : {}) } });
    expect(added.changes).toHaveLength(1);
  }
  executeCommand(session, { command: "document.set", path: "banks[0].circuits", value: [{ id: "C1", conduitId: "D1", construction: "1/C", phases: 3, loadFactor: 1, role: "solve-for", cable }] });
  return session;
}
const amps = (session: ReturnType<typeof bank>) => {
  const done = executeCommand(session, { command: "calc.run" });
  expect(done.errors).toEqual([]);
  expect(done.result?.normal?.final).toBe(true);
  return done.result!;
};
const wall = (session: ReturnType<typeof bank>) => session.parsed!.banks[0]!.conduits.map((item) => item.wallRhoKmPerW);

describe("PVC wall thermal resistivity", () => {
  it.each(["sch40-pvc-4", "sch80-pvc-4"])("is 650 °C·cm/W for a blank %s, the same as when it is entered", (typeId) => {
    const blank = bank(typeId);
    expect(wall(blank)).toEqual([6.5, 6.5]);
    expect(amps(blank).normal!.circuits).toEqual(amps(bank(typeId, "650 Ccm/W")).normal!.circuits);
  });

  it("keeps an entered value", () => {
    expect(wall(bank("sch40-pvc-4", "480 Ccm/W"))[0]).toBeCloseTo(4.8, 9);
  });

  it("is cited once in the assumptions and is not EXAMPLE DATA", () => {
    const session = bank("sch40-pvc-4");
    const done = executeCommand(session, { command: "calc.run" });
    expect(done.assumptions!.filter((line) => line === PVC_WALL_LINE)).toHaveLength(1);
    const html = (from: typeof session) => executeCommand(from, { command: "report.export" }).report!.html;
    expect(html(session).split("Annex B, thermal resistivity of PVC")).toHaveLength(2);
    expect(html(session).split("† Annex B value for the material [N4]")).toHaveLength(2);
    const entered = bank("sch40-pvc-4", "650 Ccm/W");
    amps(entered);
    expect(html(entered)).not.toContain("Annex B, thermal resistivity of PVC");
    expect(html(entered)).not.toContain("† Annex B");
    expect(unvalidatedThermalPaths(session.document!.provenance, 0, null).filter((path) => path.includes("wallRho"))).toEqual([]);
  });

  it("does not reach steel or a size entered by hand", () => {
    expect(wall(bank("rgs-4"))).toEqual([0.02, 0.02]);
    const session = bank("sch40-pvc-4");
    executeCommand(session, { command: "conduit.update", bankId: "B", id: "D1", conduit: { innerDiameter: "4 in" } });
    expect(session.parsed!.errors.map((issue) => issue.path)).toContain("banks[0].conduits[0].wallRho");
  });

  it("follows the conduit when its material changes, and comes back when an entry is cleared", () => {
    const session = bank("sch40-pvc-4", "480 Ccm/W");
    const update = (conduit: Record<string, unknown>) => expect(executeCommand(session, { command: "conduit.update", bankId: "B", id: "D1", conduit }).errors).toEqual([]);
    update({ wallRho: "" });
    expect(wall(session)[0]).toBe(6.5);
    update({ typeId: "rgs-4" });
    expect(wall(session)[0]).toBe(0.02);
    update({ typeId: "sch80-pvc-4" });
    expect(wall(session)[0]).toBe(6.5);
  });

  it("shows in the conduit table in project units", () => {
    const conduits = [{ id: "D1", typeId: "sch40-pvc-4" }, { id: "D2", typeId: "rgs-4" }, { id: "D3", typeId: "sch40-pvc-4", wallRho: "480 Ccm/W" }];
    const shown = (units: "us" | "si") => rowsFor("conduits", { conduits, circuits: [], layout: null, units, unvalidatedPaths: [] }).map((row) => row.values.wallRho);
    expect(shown("us")).toEqual(["650", "", "480"]);
    expect(shown("si")[0]).toBe("6.5");
    const marked = rowsFor("conduits", { conduits, circuits: [], layout: null, units: "us", unvalidatedPaths: [] }).map((row) => row.marked);
    expect(marked).toEqual([["wallRho"], [], []]);
  });
});
