// SPDX-License-Identifier: GPL-3.0-only
/** The grounds and overall shield of a 3/C cable, for the drawing. */

import { awgDiameterMil, M_PER_IN } from "../engine/units.ts";
import type { CableExtras, GivenGrounds } from "../schema/cable-section.ts";
import { groundDiameter } from "./to-cable.ts";
import type { CableRow } from "./types.ts";

/** `row` is the built-in row, if the cable has one. `given` are the grounds of a project cable. */
export function cableExtras(row: CableRow | undefined, given: GivenGrounds | null, rows: readonly CableRow[]): CableExtras {
  const held = given ?? { count: row?.ground_count ?? 0, size: row?.ground_size ?? "", insulated: row?.ground_insulated ?? null, outerDiameterM: null };
  const { size, insulated } = held;
  // The sheets give the size only. The diameter is that of a built-in wire of the same size, or of a solid wire when there is none.
  const across = (bare: boolean) => {
    const odIn = groundDiameter(rows, size, "Cu", bare)?.odIn ?? (/^\d+ AWG$/.test(size) ? awgDiameterMil(Number.parseInt(size, 10)) / 1000 : null);
    return odIn == null ? null : odIn * M_PER_IN;
  };
  const diameterM = held.outerDiameterM ?? across(insulated !== true);
  const conductorM = across(true) ?? diameterM;
  return {
    grounds: diameterM == null || conductorM == null ? [] : Array.from({ length: held.count }, () => ({ size, diameterM, conductorM: Math.min(conductorM, diameterM), insulated })),
    overallShield: row?.shield_type != null && row.shield_type !== "none" && !/^M/.test(row.family ?? ""),
  };
}
