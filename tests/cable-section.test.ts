// SPDX-License-Identifier: GPL-3.0-only
/** The inside of a 3/C cable on the drawings. */
import { describe, expect, it } from "vitest";
import "../src/commands/register-cables.ts";
import { createSession, executeCommand } from "../src/commands/dispatch.ts";
import { cableCircles } from "../src/drawing/cable-circles.ts";
import { M_PER_IN } from "../src/engine/units.ts";
import { builtinCables } from "../src/library/builtin.ts";
import { cableFromRow } from "../src/library/to-cable.ts";
import { cableSection } from "../src/schema/cable-section.ts";
import { bankLayout } from "../src/schema/layout.ts";

const inches = (meters: number) => meters / M_PER_IN;
const usable = builtinCables.filter((row) => row.cores === 3).flatMap((row) => {
  const made = cableFromRow(row, { insulationRho: "350", shieldRdc20: "300" });
  return made.ok ? [{ row, circuit: { construction: "3/C", cable: made.value.cable }, overallM: row.overall_od_in! * M_PER_IN }] : [];
});
const of = (id: string) => usable.find((item) => item.row.id === id)!;

describe("the inside of a 3/C cable", () => {
  it("shows the sizes of the entry and the ground of the library row", () => {
    const { circuit, overallM } = of("SW-45252-1-480632");
    const section = cableSection(circuit, overallM, "us")!;
    expect(section.cores).toHaveLength(3);
    for (const core of section.cores) {
      expect(inches(core.conductorM)).toBeCloseTo(0.322, 6);
      expect(inches(core.diameterM)).toBeCloseTo(0.432, 6);
    }
    expect(inches(section.boreM)).toBeCloseTo(1.117 - 0.16, 6);
    expect(section.grounds).toHaveLength(1);
    expect(section.note).toBe("Three insulated copper conductors; 1 × 6 AWG ground built in");
  });

  it("fits every built-in cable that can be calculated, with no part over another", () => {
    expect(usable.length).toBeGreaterThan(120);
    for (const { row, circuit, overallM } of usable) {
      const section = cableSection(circuit, overallM, "us");
      expect(section, row.id).not.toBeNull();
      expect(section!.grounds, row.id).toHaveLength(row.ground_count ?? 0);
      const parts = [...section!.cores, ...section!.grounds];
      const slack = section!.cores[0]!.diameterM * 0.006;
      parts.forEach((a, i) => {
        expect(Math.hypot(a.xM, a.yM) + a.diameterM / 2, row.id).toBeLessThanOrEqual(section!.boreM / 2 + slack);
        for (const b of parts.slice(i + 1)) expect(Math.hypot(a.xM - b.xM, a.yM - b.yM), row.id).toBeGreaterThanOrEqual((a.diameterM + b.diameterM) / 2 - slack);
      });
      // Only the rounding of printed sizes is taken up.
      expect(inches(section!.cores[0]!.conductorM) / row.cond_od_in!, row.id).toBeGreaterThan(0.9);
      for (const part of cableCircles(section!)) expect(Math.hypot(part.xM, part.yM) + part.radiusM, row.id).toBeLessThanOrEqual(overallM / 2 + slack);
    }
  });

  it("shows no inside when the entry lacks a size, and no ground that is not known", () => {
    const cable = { conductorDiameter: "0.332 in", insulationOuterDiameter: "0.442 in", jacketThickness: "0.08 in", material: "Al" };
    const own = cableSection({ construction: "3/C", cable }, 1.13 * M_PER_IN, "us")!;
    expect(own.grounds).toEqual([]);
    expect(own.metal).toBe("Al");
    expect(cableSection({ construction: "3/C", cable: { ...cable, conductorDiameter: "" } }, 1.13 * M_PER_IN, "us")).toBeNull();
    expect(cableSection({ construction: "3/C", cable }, 0.5 * M_PER_IN, "us")).toBeNull();
  });

  it("is on the SVG and DXF drawings, and leaves fill and ampacity alone", () => {
    const { circuit } = of("SW-45252-1-480632");
    const project = {
      fileType: "duc.dbank", schemaVersion: 1, project: { name: "Section", units: "us" },
      banks: [{
        id: "B", name: "B", frequencyHz: 60, ambientEarthC: 20, earthRho: "90 Ccm/W", concreteRho: "85 Ccm/W", solveMode: "B",
        envelope: { width: "24 in", height: "24 in", topDepth: "30 in" },
        conduits: [{ id: "D1", x: "12 in", y: "12 in", innerDiameter: "4.026 in", outerDiameter: "4.5 in", wallRho: "600 Ccm/W", metallic: false, magnetic: false }],
        circuits: [{ id: "C1", conduitId: "D1", role: "solve-for", loadFactor: 1, bonding: "none", overallDiameter: "1.117 in", ...circuit }],
      }],
    };
    const session = createSession();
    executeCommand(session, { command: "project.open", project });
    const conduit = bankLayout(project, "B")!.conduits[0]!;
    expect(conduit.cables).toHaveLength(1);
    expect(conduit.fill).toBeCloseTo((1.117 / 4.026) ** 2, 9);
    const svg = executeCommand(session, { command: "drawing.export", bankId: "B", format: "svg" });
    const text = JSON.stringify(svg);
    expect(text.match(/data-part=\\"conductor/g)).toHaveLength(3);
    expect(text.match(/data-part=\\"ground/g)).toHaveLength(1);
    const dxf = JSON.stringify(executeCommand(session, { command: "drawing.export", bankId: "B", format: "dxf" }));
    // Jacket, filler, three cores with their conductors, and the ground, besides the two circles of the conduit.
    expect(dxf.match(/AcDbCircle/g)).toHaveLength(2 + 1 + 1 + 6 + 1);
  });
});
