// SPDX-License-Identifier: GPL-3.0-only
/**
 * What is inside a 3/C or 4/C cable, for the drawing only. The cores, shields and
 * jacket come from the cable of the circuit. The grounds come from
 * the cable too when it is a project cable, and otherwise, like the overall
 * shield, from its library row. Nothing here enters the calculation.
 * Lengths are meters from the cable center, y down.
 */

import { coreCount } from "./cores.ts";
import { readLength, readNumber } from "./parse.ts";
import { isRaw, type Raw } from "./raw.ts";

/** Grounds as a circuit keeps them, from the row of a project cable. */
export interface GivenGrounds {
  count: number;
  size: string;
  insulated: boolean | null;
  outerDiameterM: number | null;
}

/** Parts of a cable that are only drawn. */
export interface CableExtras {
  grounds: { size: string; diameterM: number; conductorM: number; insulated: boolean | null }[];
  overallShield: boolean;
}

interface Part {
  xM: number;
  yM: number;
  diameterM: number;
  conductorM: number;
}

export interface CableSection {
  /** Inside of the jacket, which holds the filler. */
  boreM: number;
  metal: "Cu" | "Al";
  shieldedCores: boolean;
  cores: Part[];
  grounds: (Part & { insulated: boolean })[];
  overallShield: boolean;
  /** What the cable holds, in words. */
  note: string;
}

type Lookup = (libraryId: string, given: GivenGrounds | null) => CableExtras | null;
let extrasOf: Lookup = () => null;

/** The library loads the built-in rows, which the command core does not import. */
export function registerCableExtras(lookup: Lookup): void {
  extrasOf = lookup;
}

/** Null when the entry lacks a size, or its parts are far too large for its outside diameter. */
export function cableSection(circuit: Raw, overallM: number, units: "us" | "si"): CableSection | null {
  const cable = isRaw(circuit.cable) ? circuit.cable : {};
  const conductorM = readLength(cable.conductorDiameter, units);
  const thickness = readLength(cable.insulationThickness, units);
  const insulationM = readLength(cable.insulationOuterDiameter, units) ?? (conductorM != null && thickness != null ? conductorM + 2 * thickness : null);
  if (!conductorM || !insulationM || insulationM < conductorM) return null;
  const shield = isRaw(cable.shield) ? cable.shield : null;
  const mean = shield ? readLength(shield.meanDiameter, units) : null;
  const build = shield ? readLength(shield.thickness ?? shield.wireDiameter, units) ?? 0 : 0;
  const coreM = Math.max(insulationM, mean == null ? 0 : mean + build);
  const boreM = overallM - 2 * (readLength(cable.jacketThickness, units) ?? 0);
  const extras = extrasOf(typeof cable.libraryId === "string" ? cable.libraryId : "", givenGrounds(cable, units));
  const grounds = extras?.grounds ?? [];
  const metal = cable.material === "Al" ? "Al" : "Cu";
  const count = coreCount(circuit) === 4 ? 4 : 3;
  const note = words(count, metal, shield != null, grounds, extras?.overallShield === true);
  const draw = (held: CableExtras["grounds"], text: string): CableSection | null => {
    // Printed sizes are rounded, so touching cores can be a little too large for the jacket. They are then drawn slightly smaller.
    for (let scale = 1; scale > 0.85; scale -= 0.005) {
      const spots = arrange(count, boreM / 2, (coreM / 2) * scale, held.map((ground) => (ground.diameterM / 2) * scale));
      if (!spots) continue;
      return {
        boreM,
        metal,
        shieldedCores: shield != null,
        cores: spots.slice(0, count).map((spot) => ({ ...spot, diameterM: coreM * scale, conductorM: conductorM * scale })),
        grounds: spots.slice(count).map((spot, i) => ({ ...spot, diameterM: held[i]!.diameterM * scale, conductorM: held[i]!.conductorM * scale, insulated: held[i]!.insulated === true })),
        overallShield: extras?.overallShield === true,
        note: text,
      };
    }
    return null;
  };
  return draw(grounds, note) ?? (grounds.length > 0 ? draw([], `${note}; the ground does not fit at these sizes and is not drawn`) : null);
}

/** The grounds a circuit's cable keeps, or null. */
export function givenGrounds(cable: Raw, units: "us" | "si"): GivenGrounds | null {
  const given = isRaw(cable.builtInGrounds) ? cable.builtInGrounds : null;
  if (!given || typeof given.size !== "string" || !given.size) return null;
  return {
    count: Math.min(6, Math.max(1, Math.round(readNumber(given.count) ?? 1))),
    size: given.size,
    insulated: typeof given.insulated === "boolean" ? given.insulated : null,
    outerDiameterM: readLength(given.outerDiameter, units),
  };
}

function words(count: 3 | 4, metal: "Cu" | "Al", shielded: boolean, grounds: CableExtras["grounds"], overallShield: boolean): string {
  const first = grounds[0];
  const kind = first?.insulated == null ? "" : first.insulated ? "insulated " : "bare ";
  return [
    `${count === 4 ? "Four" : "Three"} insulated ${metal === "Al" ? "aluminum" : "copper"} conductors${shielded ? ", each with a shield" : ""}`,
    first ? `${grounds.length} × ${first.size} ${kind}ground${grounds.length > 1 ? "s" : ""} built in` : "",
    overallShield ? "overall shield" : "",
  ].filter(Boolean).join("; ");
}

/**
 * Three or four touching cores in a ring, with a ground in each pocket between two of them and
 * the jacket. When the pocket is too small the parts are pushed apart until
 * they fit. Null when they do not.
 */
function arrange(count: 3 | 4, bore: number, core: number, grounds: number[]): { xM: number; yM: number }[] | null {
  const radii = [...Array.from({ length: count }, () => core), ...grounds];
  const step = (2 * Math.PI) / count;
  const ring = count === 4 ? core * Math.SQRT2 : (2 * core) / Math.sqrt(3);
  // From the cable center to the line between two neighbors.
  const gap = count === 4 ? core : ring / 2;
  const at = (turn: number, distance: number) => ({ xM: distance * Math.sin(turn), yM: -distance * Math.cos(turn) });
  const spots = radii.map((radius, i) => i < count
    ? at(i * step, ring)
    : at(Math.PI + (count === 4 ? step / 2 : 0) + (i - count) * step, gap + Math.sqrt((core + radius) ** 2 - core ** 2)));
  const close = core * 0.005;
  for (let pass = 0; pass < 300; pass++) {
    let worst = 0;
    for (let i = 0; i < spots.length; i++) {
      for (let j = i + 1; j < spots.length; j++) {
        const [a, b] = [spots[i]!, spots[j]!];
        const [dx, dy] = [b.xM - a.xM, b.yM - a.yM];
        const apart = Math.hypot(dx, dy) || 1e-9;
        const over = radii[i]! + radii[j]! - apart;
        if (over <= 0) continue;
        worst = Math.max(worst, over);
        const push = over / 2 / apart;
        a.xM -= dx * push;
        a.yM -= dy * push;
        b.xM += dx * push;
        b.yM += dy * push;
      }
      const spot = spots[i]!;
      const reach = Math.hypot(spot.xM, spot.yM);
      const out = reach + radii[i]! - bore;
      if (out <= 0) continue;
      if (radii[i]! >= bore) return null;
      worst = Math.max(worst, out);
      spot.xM *= (reach - out) / reach;
      spot.yM *= (reach - out) / reach;
    }
    if (worst <= close) return spots;
  }
  return null;
}
