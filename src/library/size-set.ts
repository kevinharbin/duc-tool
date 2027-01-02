// SPDX-License-Identifier: GPL-3.0-only
/**
 * The two sets of built-in cables and conduits: AWG, kcmil, and trade sizes, or
 * mm² and outside diameters in mm. A project offers one of them. Nothing already
 * in the project changes with it, and the project's own rows are always offered.
 */

import { BARE_GROUND_DEFAULT } from "../engine/reinforced.ts";
import { isRaw } from "../schema/raw.ts";

export const SIZE_SETS = ["us", "metric"] as const;
export type SizeSet = (typeof SIZE_SETS)[number];

export function sizeSetOf(root: unknown): SizeSet {
  return isRaw(root) && isRaw(root.project) && root.project.sizes === "metric" ? "metric" : "us";
}

/** The bare ground wire a bank starts with. 120 mm² is the first mm² size that is not smaller than 4/0 AWG. */
export const BARE_GROUND_SIZE: Record<SizeSet, string> = { us: BARE_GROUND_DEFAULT.size, metric: "120 mm²" };

const METRIC_FAMILIES: ReadonlySet<string> = new Set(["L7", "L8", "M7", "M8"]);

/** The set a cable family of data/cables belongs to. */
export function familySet(family: string | null | undefined): SizeSet {
  return METRIC_FAMILIES.has(family ?? "") ? "metric" : "us";
}
