// SPDX-License-Identifier: GPL-3.0-only
/**
 * What is inside a 3/C cable, for the drawing only. The cores, shields and
 * jacket come from the cable of the circuit. The grounds and overall shield
 * come from its library row. Nothing here enters the calculation.
 * Lengths are metres from the cable centre, y down.
 */

import { readLength } from "./parse.ts";
import { isRaw, type Raw } from "./raw.ts";

/** Parts of a cable that only its library row gives. */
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

type Lookup = (libraryId: string) => CableExtras | null;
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
  const extras = extrasOf(typeof cable.libraryId === "string" ? cable.libraryId : "");
  const grounds = extras?.grounds ?? [];
  // Printed sizes are rounded, so touching cores can be a little too large for the jacket. They are then drawn slightly smaller.
  for (let scale = 1; scale > 0.85; scale -= 0.005) {
    const spots = arrange(boreM / 2, (coreM / 2) * scale, grounds.map((ground) => (ground.diameterM / 2) * scale));
    if (!spots) continue;
    const metal = cable.material === "Al" ? "Al" : "Cu";
    return {
      boreM,
      metal,
      shieldedCores: shield != null,
      cores: spots.slice(0, 3).map((spot) => ({ ...spot, diameterM: coreM * scale, conductorM: conductorM * scale })),
      grounds: spots.slice(3).map((spot, i) => ({ ...spot, diameterM: grounds[i]!.diameterM * scale, conductorM: grounds[i]!.conductorM * scale, insulated: grounds[i]!.insulated === true })),
      overallShield: extras?.overallShield === true,
      note: words(metal, shield != null, grounds, extras?.overallShield === true),
    };
  }
  return null;
}

function words(metal: "Cu" | "Al", shielded: boolean, grounds: CableExtras["grounds"], overallShield: boolean): string {
  const first = grounds[0];
  const kind = first?.insulated == null ? "" : first.insulated ? "insulated " : "bare ";
  return [
    `Three insulated ${metal === "Al" ? "aluminum" : "copper"} conductors${shielded ? ", each with a shield" : ""}`,
    first ? `${grounds.length} × ${first.size} ${kind}ground${grounds.length > 1 ? "s" : ""} built in` : "",
    overallShield ? "overall shield" : "",
  ].filter(Boolean).join("; ");
}

/**
 * Three touching cores with a ground in each pocket between two of them and
 * the jacket. When the pocket is too small the parts are pushed apart until
 * they fit. Null when they do not.
 */
function arrange(bore: number, core: number, grounds: number[]): { xM: number; yM: number }[] | null {
  const radii = [core, core, core, ...grounds];
  const ring = (2 * core) / Math.sqrt(3);
  const at = (turn: number, distance: number) => ({ xM: distance * Math.sin(turn), yM: -distance * Math.cos(turn) });
  const third = (2 * Math.PI) / 3;
  const spots = radii.map((radius, i) => i < 3
    ? at(i * third, ring)
    : at(Math.PI + (i - 3) * third, ring / 2 + Math.sqrt((core + radius) ** 2 - core ** 2)));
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
