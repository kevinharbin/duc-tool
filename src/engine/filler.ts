// SPDX-License-Identifier: GPL-3.0-only
/**
 * Interstitial filler of a round three-core cable.
 *
 * Three round cores sit inside the round jacket bore and touch one another.
 * The filler is the pocket region between those circles. There is no
 * concentric filler layer. The derivation, the fit and the tolerance are
 * in docs/ENGINE.md. The finite-volume solver is filler-fd.ts.
 */

import type { CoreAssembly } from "./types.ts";
import { DEFAULT_FILLER_RHO } from "./thermal.ts";
import { kmPerWToThermalOhmFt } from "./units.ts";

export type { CoreAssembly };

/** D_under / D_core when three equal cores touch and the bore is the circumscribing circle. 1 + 2/√3. */
export const TOUCHING_CORE_RATIO = 1 + 2 / Math.sqrt(3);

/** Lowest ratio on the checked finite-volume table. Below this the bore meets the cores. */
export const FILLER_RATIO_CHECKED_MIN = 2.155;

/** Highest ratio on the checked finite-volume table. */
export const FILLER_RATIO_CHECKED_MAX = 3;

/**
 * Max |fit − finite-volume| / finite-volume on the checked table, including
 * the spread between an 80×60 sector mesh and a 180×140 mesh.
 * docs/ENGINE.md states this tolerance.
 */
export const FILLER_G2_FIT_TOLERANCE = 0.005;

/**
 * G2(δ) = a1·√δ + a2·δ + a3·δ^1.5 + a4·δ² + a5·δ³
 * δ = D_under/D_core − (1 + 2/√3)
 * Least squares against the finite-volume table in docs/ENGINE.md.
 */
const G2_FIT = [
  1.0362013524785867,
  0.4607782447401618,
  0.2014778123097979,
  -0.1674217998932318,
  0.0110293186689715,
] as const;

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

/**
 * Geometric factor G2 in T2 = ρf/(6π)·G2.
 * Ratios under {@link FILLER_RATIO_CHECKED_MIN} use the value at that floor
 * so a tight lay keeps the pocket resistance. The checked range is
 * 2.155 to 3; the same polynomial is used above 3.
 */
export function geometricFactorG2(diameterRatio: number): number {
  const xi = Number.isFinite(diameterRatio) ? diameterRatio : FILLER_RATIO_CHECKED_MIN;
  const used = Math.max(FILLER_RATIO_CHECKED_MIN, xi);
  const delta = used - TOUCHING_CORE_RATIO;
  const root = Math.sqrt(delta);
  const g2 = G2_FIT[0] * root
    + G2_FIT[1] * delta
    + G2_FIT[2] * delta * root
    + G2_FIT[3] * delta * delta
    + G2_FIT[4] * delta * delta * delta;
  return g2 > 0 ? g2 : 0;
}

/** T2 in K·m/W per total watt, and the thermal-ohm-foot value the solver stores. */
export function fillerResistancePerTotalWatt(diameterRatio: number, rhoKmPerW: number = DEFAULT_FILLER_RHO.kmPerW): {
  g2: number;
  kmPerW: number;
  thermalOhmFt: number;
} {
  const g2 = geometricFactorG2(diameterRatio);
  const kmPerW = (rhoKmPerW / (6 * Math.PI)) * g2;
  return { g2, kmPerW, thermalOhmFt: kmPerWToThermalOhmFt(kmPerW) };
}

/** Clause ids only. No standard text. */
export function fillerExampleReason(assembly: CoreAssembly): string {
  const common = "G2 is this project's fit to a 2D finite-volume solution of three round cores in a round jacket bore (docs/ENGINE.md). IEC-style, unverified. EXAMPLE DATA.";
  if (assembly === "unscreened") {
    return `Unscreened cores with filler and the jacket directly over them use that fit, checked against the finite-volume reference only. ${common}`;
  }
  if (assembly === "belted") {
    return `Belted cores use that fit. IEC 60287-2-1 §4.1.2.2.4. ${common}`;
  }
  return `Screened cores, copper tape on each core, use that fit. IEC 60287-2-1 §4.1.2.3.1, §4.1.2.5 and §4.1.3.2. ${common}`;
}
