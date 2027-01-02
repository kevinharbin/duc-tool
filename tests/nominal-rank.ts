// SPDX-License-Identifier: GPL-3.0-only
/** Ranks the rows of one kind of cable by ampacity in one plain bank, for the nominal cables. */
import { solveBank } from "../src/engine/index.ts";
import { offeredText } from "../src/library/offered-values.ts";
import { cableFromRow } from "../src/library/to-cable.ts";
import type { CableRow } from "../src/library/types.ts";
import { parseProject } from "../src/schema/parse.ts";

/** Ampacity of the row alone in a 6 in Sch 40 PVC duct, 8 in for a multiconductor cable, with every value the tool offers for it. */
export function referenceAmps(row: CableRow, ducts = 1, bonding?: string): number {
  const { insulationRho, jacketRho, shieldRdc20 } = offeredText(row, "us");
  const made = cableFromRow(row, { insulationRho: `${insulationRho} Ccm/W`, ...(jacketRho ? { jacketRho: `${jacketRho} Ccm/W` } : {}), ...(shieldRdc20 ? { shieldRdc20: `${shieldRdc20} uohm/ft` } : {}) });
  if (!made.ok) throw new Error(made.message);
  const { cable, construction, overallDiameter, shielded } = made.value;
  const [outer, wall] = construction !== "1/C" ? [8.625, 0.322] : [6.625, 0.28];
  const ids = Array.from({ length: ducts }, (_, i) => i);
  const parsed = parseProject({
    fileType: "duc.dbank", schemaVersion: 1, project: { name: "nominal", units: "us" },
    banks: [{
      id: "B", name: "nominal", frequencyHz: 60, ambientEarthC: "20 C", earthRho: "90 Ccm/W", concreteRho: "85 Ccm/W", method: "neher-mcgrath", solveMode: "A", installation: "duct-bank",
      envelope: { topDepth: "30 in", width: `${14 + 11 * (ducts - 1)} in`, height: "14 in" },
      conduits: ids.map((i) => ({ id: `D${i}`, x: `${7 + 11 * i} in`, y: "7 in", innerDiameter: `${outer - 2 * wall} in`, wallThickness: `${wall} in`, wallRho: "650 Ccm/W", metallic: false, magnetic: false })),
      circuits: ids.map((i) => ({ id: `C${i}`, conduitId: `D${i}`, role: "solve-for", loadFactor: 1, phases: 3, construction, bonding: bonding && shielded ? bonding : shielded ? "single-point" : "none", ...(overallDiameter ? { overallDiameter } : {}), cable })),
    }],
  });
  if (!parsed.ok) throw new Error(`${row.id}: ${parsed.errors.map((issue) => issue.message).join(" ")}`);
  const amps = solveBank(parsed.banks[0]!, { b8Comparison: false }).normal?.circuits.map((circuit) => circuit.currentA ?? NaN) ?? [NaN];
  return Math.min(...amps);
}

/** The row with the lowest ampacity. Rows within 0.01 A are the same, and the first id is taken. */
export function lowestOf(rows: readonly CableRow[]): CableRow {
  const rated = rows.map((row) => ({ row, amps: referenceAmps(row) }));
  const least = Math.min(...rated.map((item) => item.amps));
  return rated.filter((item) => item.amps <= least + 0.01).map((item) => item.row).sort((a, b) => (a.id < b.id ? -1 : 1))[0]!;
}
