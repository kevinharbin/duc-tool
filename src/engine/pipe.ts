// SPDX-License-Identifier: GPL-3.0-only
/**
 * Losses from magnetic steel conduit.
 *
 * Two effects, both from Neher and McGrath, AIEE 57-660 (1957), section
 * "Calculation of Losses". Cited by name and section only; the equations are
 * in this engine's notation.
 *
 * 1. Loss in the conduit wall, as a fraction of conductor I²Rdc. It depends on
 *    conductor spacing S, conduit inside diameter DP and Rdc:
 *      three 1/C, triangular   Yp = (0.89 S − 0.115 DP) / Rdc
 *      three 1/C, cradled      Yp = (0.34 S + 0.175 DP) / Rdc
 *      one 3/C                 Yp = (1.54 s − 0.115 DP) / Rdc
 *    s is from the centre of a conductor to the centre of the 3/C cable,
 *    S / √3 for round cores in contact. That makes the 3/C row equal the
 *    triangular one.
 *    Inches and µΩ/ft at 60 Hz. The two 1/C rows equal the metric coefficients
 *    of the IEC 60287-1-1 steel-pipe clause as restated by Cableizer, which
 *    also gives the 60 Hz basis and the (f/60)^1.5 scaling.
 * 2. Skin, proximity and shield loss inside magnetic conduit are
 *    1.7 times their value outside it.
 *
 * All of it was checked against a clean copy of the paper on 2026-12-24.
 *
 * The paper's 0.8 multiplier is for iron conduit. Steel conduit does not use
 * it, and there is no iron conduit input.
 *
 * The formulas come from tests on pipe of about 8 in with large cables.
 * Trade-size conduit is an extrapolation, so results stay EXAMPLE DATA.
 */

import type { Arrangement, Construction } from "./types.ts";

/** Multiplier on Ycs, Ycp, Ysc and Yse inside magnetic conduit. */
export const MAGNETIC_CONDUIT_CABLE_LOSS_FACTOR = 1.7;

export const STEEL_CONDUIT_LOSS_SOURCE =
  "Neher-McGrath, AIEE 57-660 (1957), Calculation of Losses. The 1/C wall-loss coefficients agree with the IEC 60287-1-1 steel-pipe clause as restated by Cableizer. Owner decision, Kevin Harbin, 2026-12-22.";

/** Why a steel conduit result still carries an EXAMPLE DATA flag. */
export const STEEL_CONDUIT_EXTRAPOLATED =
  "The steel conduit loss formulas come from tests on pipe of about 8 in. Using them for trade-size conduit is an extrapolation with no published check.";

/** Rows of the wall-loss formula: Yp·Rdc = s · S + d · DP, in µΩ/ft and inches at 60 Hz. */
const WALL_LOSS = {
  triangular: { s: 0.89, d: -0.115 },
  cradled: { s: 0.34, d: 0.175 },
  threeConductor: { s: 1.54, d: -0.115 },
} as const;

export type SteelConduitLayout = keyof typeof WALL_LOSS;

/**
 * Which row applies. A flat set in one conduit, and a set whose arrangement
 * was not entered, use the cradled row.
 */
export function steelConduitLayout(construction: Construction, arrangement: Arrangement, arrangementEntered: boolean): SteelConduitLayout {
  if (construction === "3/C") return "threeConductor";
  return arrangement === "equilateral" && arrangementEntered ? "triangular" : "cradled";
}

/** Yp, the conduit wall loss as a fraction of conductor I²Rdc. Never negative. The IEC-style name is λ2. */
export function steelConduitLossFactor(input: {
  layout: SteelConduitLayout;
  /** Between conductor centres, for every layout. */
  spacingIn: number;
  conduitInsideDiameterIn: number;
  conductorRdcMicroOhmPerFt: number;
  frequencyHz: number;
}): number {
  if (!(input.conductorRdcMicroOhmPerFt > 0) || !(input.conduitInsideDiameterIn > 0)) return 0;
  const row = WALL_LOSS[input.layout];
  const spacing = input.layout === "threeConductor" ? input.spacingIn / Math.sqrt(3) : input.spacingIn;
  const at60 = Math.max(0, row.s * spacing + row.d * input.conduitInsideDiameterIn);
  return (at60 * (input.frequencyHz / 60) ** 1.5) / input.conductorRdcMicroOhmPerFt;
}
