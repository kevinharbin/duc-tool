// SPDX-License-Identifier: GPL-3.0-only
/** The grounds and overall shield of a built-in 3/C cable, for the drawing. */

import { awgDiameterMil, M_PER_IN } from "../engine/units.ts";
import type { CableExtras } from "../schema/cable-section.ts";
import { groundDiameter } from "./to-cable.ts";
import type { CableRow } from "./types.ts";

export function cableExtras(row: CableRow, rows: readonly CableRow[]): CableExtras {
  const size = row.ground_size ?? "";
  const insulated = row.ground_insulated ?? null;
  // The sheets give the size only. The diameter is that of a built-in wire of the same size, or of a solid wire when there is none.
  const across = (bare: boolean) => groundDiameter(rows, size, "Cu", bare)?.odIn ?? (/^\d+ AWG$/.test(size) ? awgDiameterMil(Number.parseInt(size, 10)) / 1000 : null);
  const conductor = across(true);
  const outside = across(insulated !== true);
  return {
    grounds: conductor == null || outside == null ? [] : Array.from({ length: row.ground_count ?? 0 }, () => ({ size, diameterM: outside * M_PER_IN, conductorM: conductor * M_PER_IN, insulated })),
    overallShield: row.shield_type != null && row.shield_type !== "none" && !/^M/.test(row.family ?? ""),
  };
}
