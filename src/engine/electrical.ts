// SPDX-License-Identifier: GPL-3.0-only
/**
 * DC resistance, temperature scaling, skin effect and proximity effect.
 *
 * Copper 10.371 Ω·cmil/ft at 20 °C is 100% IACS. The aluminium companion
 * 17.002 Ω·cmil/ft is the figure printed with it in the public AmpCalc Ex1a
 * library data (CalcWare, report Ex1a). Temperature coefficients are the
 * usual 20 °C values for annealed copper and aluminium.
 *
 * The skin argument is the Bessel argument
 *   x = sqrt(8 π f k 1e-7 / Rdc)
 * with Rdc in Ω/m. For x ≤ 2.8 the loss fraction is x^4 / (192 + 0.8 x^4);
 * above that, -0.136 - 0.0177 x + 0.0563 x^2. Both the public AmpCalc Ex1a
 * skin factor and the Linenbrink 2014 worked example land on this polynomial.
 *
 * Proximity for two or three single conductors (equilateral / trefoil),
 * written in our notation and checked against those same two public examples:
 *   Ycp = F(x) (dc/S)^2 [ 0.312 (dc/S)^2 + 1.18 / (F(x) + 0.27) ]
 * where S is the centre-to-centre spacing of the phase conductors.
 */

export const CU_OHM_CMIL_PER_FT_20C = 10.371;
export const AL_OHM_CMIL_PER_FT_20C = 17.002;
export const CU_ALPHA_PER_C = 0.00393;
export const AL_ALPHA_PER_C = 0.00403;

export function resistivityOhmCmilPerFt(material: "Cu" | "Al"): number {
  return material === "Cu" ? CU_OHM_CMIL_PER_FT_20C : AL_OHM_CMIL_PER_FT_20C;
}

export function defaultAlpha(material: "Cu" | "Al"): number {
  return material === "Cu" ? CU_ALPHA_PER_C : AL_ALPHA_PER_C;
}

/** Ω/ft at 20 °C from a circular-mil size and a lay factor. */
export function rdc20OhmPerFt(material: "Cu" | "Al", kcmil: number, layFactor: number): number {
  return (resistivityOhmCmilPerFt(material) / (kcmil * 1000)) * layFactor;
}

/** Resistance at another temperature. `alphaPerC` is the coefficient at 20 °C, so a value given at 25 °C goes by way of 20 °C. */
export function scaleResistance(rdcAtRef: number, alphaPerC: number, refC: number, tempC: number): number {
  return (rdcAtRef / (1 + alphaPerC * (refC - 20))) * (1 + alphaPerC * (tempC - 20));
}

/** Bessel argument x for skin or proximity. Rdc in Ω/m. */
export function besselArgument(rdcOhmPerM: number, kFactor: number, frequencyHz: number): number {
  return Math.sqrt((8 * Math.PI * frequencyHz * 1e-7 * kFactor) / rdcOhmPerM);
}

const RANGE_END = 2.8;
/** The step between the two ranges is spread over this much of x. */
const JOIN_WIDTH = 0.1;
const lowRange = (x: number) => x ** 4 / (192 + 0.8 * x ** 4);
const highRange = (x: number) => -0.136 - 0.0177 * x + 0.0563 * x * x;
const STEP = highRange(RANGE_END) - lowRange(RANGE_END);

/**
 * Loss fraction F(x) from the Bessel argument.
 *
 * The two ranges do not quite meet: F steps up by 0.0010 at x = 2.8. A cable
 * whose steady temperature falls on that step has no solution, and the
 * iteration swings between its two sides. So the step is spread over a short
 * range of x. That changes F by at most 0.0010, below x = 2.9 only.
 */
export function besselLossFraction(x: number): number {
  if (x <= RANGE_END) {
    const x4 = x * x * x * x;
    return x4 / (192 + 0.8 * x4);
  }
  const past = (x - RANGE_END) / JOIN_WIDTH;
  return highRange(x) - (past < 1 ? STEP * (1 - past) : 0);
}

export function skinFactor(rdcOhmPerM: number, ks: number, frequencyHz: number): number {
  return besselLossFraction(besselArgument(rdcOhmPerM, ks, frequencyHz));
}

/**
 * Proximity loss fraction for two or three phase conductors.
 * Returns 0 for a single conductor. `spacingM` is the centre spacing used
 * in the formula (equilateral spacing, or a flagged GMD for other layouts).
 */
export function proximityFactor(
  rdcOhmPerM: number,
  kp: number,
  frequencyHz: number,
  conductorDiameterM: number,
  spacingM: number,
): number {
  if (!(spacingM > 0) || !(conductorDiameterM > 0)) return 0;
  const f = besselLossFraction(besselArgument(rdcOhmPerM, kp, frequencyHz));
  const ratio = conductorDiameterM / spacingM;
  const r2 = ratio * ratio;
  return f * r2 * (0.312 * r2 + 1.18 / (f + 0.27));
}

/** Geometric mean of positive distances. */
export function geometricMean(distances: number[]): number {
  const usable = distances.filter((d) => d > 0);
  if (usable.length === 0) return 0;
  let logSum = 0;
  for (const d of usable) logSum += Math.log(d);
  return Math.exp(logSum / usable.length);
}
