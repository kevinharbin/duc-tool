// SPDX-License-Identifier: GPL-3.0-only
/**
 * Interstitial filler of a round three-core or four-core cable.
 *
 * The round cores sit inside the round jacket bore and touch one another.
 * The filler is the pocket region between those circles. There is no
 * concentric filler layer. The heat flow is solved in three-core.ts.
 * docs/ENGINE.md section 11 has the derivation and the checks.
 */

import type { CoreAssembly } from "./types.ts";
import { coreInteriorRises, threeCoreInteriorResistance, type ThreeCoreSection } from "./three-core.ts";
import { kmPerWToThermalOhmFt } from "./units.ts";

export type { CoreAssembly };

/** D_under / D_core when three equal cores touch and the bore is the circumscribing circle. 1 + 2/√3. */
export const TOUCHING_CORE_RATIO = 1 + 2 / Math.sqrt(3);

/** Lowest ratio solved. Below this the bore meets the cores, and the bore is held at this ratio so the pockets stay in the result. */
export const FILLER_RATIO_MIN = 2.155;

export function isCoreAssembly(value: unknown): value is CoreAssembly {
  return value === "screened" || value === "belted" || value === "unscreened";
}

/**
 * Assembly used for the filler. An explicit cable.coreAssembly wins.
 * A tape shield on the core is the screened (SL) build. Anything else,
 * including a wire shield, is the unscreened jacket-over-cores build.
 */
export function resolveCoreAssembly(explicit: unknown, shieldForm: "tape" | "wires" | null): CoreAssembly {
  if (isCoreAssembly(explicit)) return explicit;
  if (shieldForm === "tape") return "screened";
  return "unscreened";
}

/** The same section with a bore that is not smaller than the cores need. */
function withRoom(section: ThreeCoreSection, ratio: number): ThreeCoreSection {
  const boreRadius = Math.max(section.boreRadius, ratio * section.coreRadius);
  return { ...section, boreRadius, outerRadius: section.outerRadius * (boreRadius / section.boreRadius) };
}

/** As FILLER_RATIO_MIN, for four touching cores, which need 1 + √2. */
const FOUR_CORE_RATIO_MIN = 2.4145;

const risesCache = new Map<string, number[]>();

/**
 * Rise of a core over the mean bore surface, thermal ohm-ft per watt in the
 * core k places round from it. For cores that do not all carry the same heat.
 */
export function coreRisesPerWatt(given: ThreeCoreSection, cores: 3 | 4): readonly number[] {
  const section = withRoom(given, cores === 3 ? FILLER_RATIO_MIN : FOUR_CORE_RATIO_MIN);
  const key = JSON.stringify([cores, section]);
  let rises = risesCache.get(key);
  if (!rises) {
    // A search tries the same few cables over and over.
    if (risesCache.size >= 200) risesCache.clear();
    rises = coreInteriorRises(section, cores).map(kmPerWToThermalOhmFt);
    risesCache.set(key, rises);
  }
  return rises;
}

/**
 * Mean core surface to mean bore surface, per total watt of the three cores.
 * g2 states it as a geometric factor, R = ρf/(6π)·g2.
 */
export function fillerResistancePerTotalWatt(section: ThreeCoreSection): { g2: number; kmPerW: number; thermalOhmFt: number } {
  const kmPerW = threeCoreInteriorResistance(withRoom(section, FILLER_RATIO_MIN));
  return { g2: (kmPerW * 6 * Math.PI) / section.fillerRho, kmPerW, thermalOhmFt: kmPerWToThermalOhmFt(kmPerW) };
}
