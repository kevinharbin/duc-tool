// SPDX-License-Identifier: GPL-3.0-only
/**
 * Frozen copy of src/engine/pipe.ts from before 2026-12-22, used only by solve-main.ts.
 * Steel conduit loss factor.
 *
 * The loss fraction is the same Bessel polynomial used for conductor skin
 * effect, with the conduit wall's own DC resistance in place of the
 * conductor resistance. The method is the Neher-McGrath steel-pipe factor
 * (AIEE 57-660, section "Calculation of Losses"), cited by name and section
 * only. No paper text is reproduced.
 *
 * The steel result is multiplied by 1.7, and iron by a further 0.8. Those
 * two multipliers have no recorded source. They are unchanged and stay
 * EXAMPLE DATA.
 *
 * Wall electrical resistivity is 1.5×10⁻⁷ Ω·m at 20 °C:
 *   ρ(T) = ρ20 · [1 + 0.004 · (T − 20)]
 * with T in °C and 0.004 in 1/K. The citation is secondhand. L. Meyerhoff,
 * AIEE Transactions, 1952 (steel pipe resistivity), as cited in Grøft Design,
 * "Verification calculation of cables in steel pipes" (2025). The original
 * paper has not yet been checked. This is not an IEC 60287 table value.
 * The paper URL is recorded in docs/ENGINE.md and is not embedded here, so
 * the offline HTML build stays free of network addresses.
 *
 * No published numeric case was available here, so the unit test checks this
 * arithmetic rather than a printed ampacity.
 */

import { besselArgument, besselLossFraction, scaleResistance } from "../../src/engine/electrical.ts";
import { M_PER_FT, M_PER_IN } from "../../src/engine/units.ts";

/**
 * Mild-steel electrical resistivity of the conduit wall at 20 °C, Ω·m.
 * Secondhand citation; the original paper has not yet been checked.
 * Not an IEC 60287 table value.
 * The 1.7 and 0.8 loss multipliers are not this value and have no source.
 */
export const STEEL_RESISTIVITY_OHM_M = 1.5e-7;

/** Temperature coefficient of {@link STEEL_RESISTIVITY_OHM_M}, 1/K, at 20 °C. */
export const STEEL_RESISTIVITY_ALPHA_PER_K = 0.004;

/**
 * Source for {@link STEEL_RESISTIVITY_OHM_M} and {@link STEEL_RESISTIVITY_ALPHA_PER_K}.
 * Secondhand: the original Meyerhoff paper has not yet been checked.
 * The 1.7 and 0.8 multipliers are not this source.
 */
export const STEEL_RESISTIVITY_SOURCE =
  "L. Meyerhoff, AIEE Transactions, 1952 (steel pipe resistivity), as cited secondhand in Grøft Design, Verification calculation of cables in steel pipes (2025). The original paper has not yet been checked. Not an IEC 60287 table value. Owner decision, Kevin Harbin, 2026-12-15.";

/**
 * ρ(T) = ρ20 · [1 + α · (T − 20)], Ω·m.
 * T is °C. At 20 °C this is {@link STEEL_RESISTIVITY_OHM_M}.
 */
export function steelResistivityOhmM(tempC: number): number {
  return scaleResistance(STEEL_RESISTIVITY_OHM_M, STEEL_RESISTIVITY_ALPHA_PER_K, 20, tempC);
}

export interface SteelPipeLoss {
  /** Pipe loss as a fraction of conductor I²Rdc. The IEC-style name for this factor is λ2. */
  yp: number;
  /** Electrical resistivity used for the wall, Ω·m. */
  resistivityOhmM: number;
  /** Conduit-wall DC resistance, µΩ/ft. */
  pipeResistanceMicroOhmPerFt: number;
  argument: number;
}

/**
 * Yp for a steel conduit. `iron` selects the 0.8 multiplier.
 * Lengths are inches.
 *
 * When `resistivityOhmM` is omitted, ρ is {@link steelResistivityOhmM} at
 * `temperatureC` (20 °C when that is omitted). An explicit resistivity is
 * used as given and is not scaled again.
 *
 * Lower ρ raises Yp. In both branches of the Bessel fraction, the argument
 * x = sqrt(8 π f · 10⁻⁷ / R) falls as ρ rises (R = ρ / A), and F(x) rises
 * with x. The 1.7 and 0.8 multipliers are positive constants, so they do
 * not change that direction. A lower resistivity is the conservative
 * direction: more conduit loss, less ampacity.
 */
export function steelConduitLossFactor(input: {
  insideDiameterIn: number;
  wallThicknessIn: number;
  frequencyHz: number;
  iron?: boolean;
  /** °C. Used only when `resistivityOhmM` is omitted. */
  temperatureC?: number;
  resistivityOhmM?: number;
}): SteelPipeLoss {
  const diameterM = input.insideDiameterIn * M_PER_IN;
  const thicknessM = input.wallThicknessIn * M_PER_IN;
  const meanDiameterM = diameterM + thicknessM;
  const areaM2 = Math.PI * meanDiameterM * thicknessM;
  const rho = input.resistivityOhmM ?? steelResistivityOhmM(input.temperatureC ?? 20);
  if (!(areaM2 > 0) || !(rho > 0)) {
    return { yp: 0, pipeResistanceMicroOhmPerFt: 0, argument: 0, resistivityOhmM: rho };
  }
  const ohmPerM = rho / areaM2;
  const microOhmPerFt = ohmPerM * M_PER_FT * 1e6;
  const argument = besselArgument(ohmPerM, 1, input.frequencyHz);
  const fraction = besselLossFraction(argument);
  const steel = 1.7 * fraction;
  return {
    yp: input.iron ? 0.8 * steel : steel,
    resistivityOhmM: rho,
    pipeResistanceMicroOhmPerFt: microOhmPerFt,
    argument,
  };
}
