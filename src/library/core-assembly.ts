// SPDX-License-Identifier: GPL-3.0-only
/**
 * Maps a built-in cable row to the filler assembly of a multiconductor cable.
 * The choice is read from the row. There is no filler-type picker.
 */

import type { CoreAssembly } from "../engine/filler.ts";
import type { CableRow } from "./types.ts";

/**
 * screened: copper tape on each core (the MV tape-shield rows).
 * unscreened: no per-core metallic screen. The jacket, or an overall
 * covering, is outside the filler. LV Type TC rows are this build.
 * belted is not printed on any built-in row. A bank selects it with
 * cable.coreAssembly = "belted".
 * Four-core rows are all unshielded cores. One-core rows have no filler.
 */
export function coreAssemblyForRow(row: CableRow): CoreAssembly | null {
  if (row.cores === 4) return "unscreened";
  if (row.cores !== 3) return null;
  const shield = (row.shield_type ?? "").trim().toLowerCase();
  const perCoreTape = shield === "copper tape" && typeof row.ins_shield_od_in === "number";
  const familyTape = row.family === "M2" && shield.includes("copper tape") && !shield.includes("overall");
  if (perCoreTape || familyTape) return "screened";
  return "unscreened";
}
