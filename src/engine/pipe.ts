// SPDX-License-Identifier: GPL-3.0-only
/**
 * Steel conduit loss factor.
 *
 * Neher and McGrath, AIEE 57-660 (1957), section "Calculation of Losses",
 * the steel-pipe expressions (their eqs. 33–35). Iron uses 0.8 times the
 * steel result. No paper text is reproduced. The Bessel loss fraction is the
 * same one used for conductor skin effect, with the conduit wall's own
 * resistance in place of the conductor resistance.
 *
 * No published numeric case was available here, so the unit test checks this
 * arithmetic rather than a printed ampacity.
 */

import { besselArgument, besselLossFraction } from "./electrical.ts";
import { M_PER_FT, M_PER_IN } from "./units.ts";

/**
 * Mild-steel electrical resistivity used for the conduit wall, Ω·m.
 * Engineer-confirmed, Kevin Harbin, issue #8, 2026-12-01.
 * The 1.7 and 0.8 loss multipliers are not this confirmation.
 */
export const STEEL_RESISTIVITY_OHM_M = 1.7e-7;

/** Source for {@link STEEL_RESISTIVITY_OHM_M}. The 1.7 and 0.8 multipliers are not this source. */
export const STEEL_RESISTIVITY_SOURCE = "Engineer-confirmed, Kevin Harbin, issue #8, 2026-12-01";

export interface SteelPipeLoss {
  /** Pipe loss as a fraction of conductor I²Rdc. */
  yp: number;
  /** Conduit-wall DC resistance, µΩ/ft. */
  pipeResistanceMicroOhmPerFt: number;
  argument: number;
}

/**
 * Yp for a steel conduit. `iron` selects the 0.8 multiplier.
 * Lengths are inches.
 */
export function steelConduitLossFactor(input: {
  insideDiameterIn: number;
  wallThicknessIn: number;
  frequencyHz: number;
  iron?: boolean;
  resistivityOhmM?: number;
}): SteelPipeLoss {
  const diameterM = input.insideDiameterIn * M_PER_IN;
  const thicknessM = input.wallThicknessIn * M_PER_IN;
  const meanDiameterM = diameterM + thicknessM;
  const areaM2 = Math.PI * meanDiameterM * thicknessM;
  const rho = input.resistivityOhmM ?? STEEL_RESISTIVITY_OHM_M;
  if (!(areaM2 > 0) || !(rho > 0)) {
    return { yp: 0, pipeResistanceMicroOhmPerFt: 0, argument: 0 };
  }
  const ohmPerM = rho / areaM2;
  const microOhmPerFt = ohmPerM * M_PER_FT * 1e6;
  const argument = besselArgument(ohmPerM, 1, input.frequencyHz);
  const fraction = besselLossFraction(argument);
  const steel = 1.7 * fraction;
  return {
    yp: input.iron ? 0.8 * steel : steel,
    pipeResistanceMicroOhmPerFt: microOhmPerFt,
    argument,
  };
}
