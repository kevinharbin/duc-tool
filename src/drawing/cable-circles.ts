// SPDX-License-Identifier: GPL-3.0-only
/** The inside of a 3/C or 4/C cable as circles, back to front. The screen, SVG and DXF drawings share it. */

import type { CableSection } from "../schema/cable-section.ts";

export interface CableCircle {
  part: "filler" | "insulation" | "conductor" | "ground";
  xM: number;
  yM: number;
  radiusM: number;
  fill: string;
  /** Null for the ink of the drawing. */
  stroke: string | null;
}

const METAL = { Cu: "#c47a3d", Al: "#aab2b9" };
const FILLER = "#d9d1c3";
const INSULATION = "#fffdf7";
const GROUND = "#4d8b57";

/** `plain` leaves the colors out, for a drawing whose colors show temperature. */
export function cableCircles(section: CableSection, plain = false): CableCircle[] {
  const paint = (color: string) => (plain ? "#ffffff" : color);
  const line = (color: string) => (plain ? null : color);
  const out: CableCircle[] = [];
  const add = (part: CableCircle["part"], spot: { xM: number; yM: number }, diameterM: number, fill: string, stroke: string | null = null) =>
    out.push({ part, xM: spot.xM, yM: spot.yM, radiusM: diameterM / 2, fill: paint(fill), stroke });
  // An overall shield is shown as an edge.
  add("filler", { xM: 0, yM: 0 }, section.boreM, FILLER, section.overallShield ? line(METAL.Cu) : null);
  for (const core of section.cores) {
    add("insulation", core, core.diameterM, INSULATION, section.shieldedCores ? line(METAL.Cu) : null);
    add("conductor", core, core.conductorM, METAL[section.metal]);
  }
  for (const ground of section.grounds) {
    add("ground", ground, ground.diameterM, GROUND);
    if (ground.insulated) add("conductor", ground, ground.conductorM, METAL.Cu);
  }
  return out;
}
