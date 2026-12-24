// SPDX-License-Identifier: GPL-3.0-only
/**
 * Shield / sheath loss and the B.8 circulating-current check.
 *
 * B.8 follows Core spec equations (4) and (5) and the three Xm expressions
 * in section 5. The 52.92 µΩ/ft constant is the 60 Hz value of
 * (μ0 ω / 2π) ln(10), converted to µΩ/ft. It is scaled by f/60 at other
 * frequencies. Spec sections: B.8 check [N22] [N24].
 *
 * Eddy loss follows Neher and McGrath, AIEE 57-660 (1957), Calculation of
 * Losses. It is not part of B.8.
 */

import { asMicroOhmPerFt, microOhmPerFtToOhmPerM, type MicroOhmPerFt } from "./units.ts";

export type ShieldGeometry = "flat" | "equilateral" | "cradled";

/** µΩ/ft per decade of distance ratio, at 60 Hz. */
export const XM_MICRO_OHM_PER_FT_PER_DECADE_60HZ = 52.92;

export interface XmResult {
  microOhmPerFt: MicroOhmPerFt;
  ohmPerM: number;
  /** True when the cables cannot lie in a cradle and 2S/DSM was used. */
  fellBack: boolean;
  note: string | null;
}

/**
 * Conductor-to-shield mutual reactance.
 * Lengths in inches. DSM is the shield mean diameter.
 */
export function shieldMutualReactance(input: {
  geometry: ShieldGeometry;
  spacingIn: number;
  shieldMeanDiameterIn: number;
  conduitInsideDiameterIn: number | null;
  frequencyHz: number;
}): XmResult {
  const scale = XM_MICRO_OHM_PER_FT_PER_DECADE_60HZ * (input.frequencyHz / 60);
  const s = input.spacingIn;
  const dsm = input.shieldMeanDiameterIn;
  if (!(s > 0) || !(dsm > 0)) {
    throw new Error("Shield spacing and mean diameter must be positive.");
  }
  if (input.geometry === "flat") {
    const xm = asMicroOhmPerFt(scale * Math.log10((2 * s) / dsm));
    return { microOhmPerFt: xm, ohmPerM: microOhmPerFtToOhmPerM(xm), fellBack: false, note: null };
  }
  if (input.geometry === "equilateral") {
    // Triplex / trefoil. Kevin Harbin, 19 Nov 2026: the spec's S/DSM was a
    // transcription error. The factor is 2S/Dsm, the same distance ratio as flat.
    const xm = asMicroOhmPerFt(scale * Math.log10((2 * s) / dsm));
    return { microOhmPerFt: xm, ohmPerM: microOhmPerFtToOhmPerM(xm), fellBack: false, note: null };
  }
  const dp = input.conduitInsideDiameterIn;
  if (dp == null || !(dp > s)) {
    const xm = asMicroOhmPerFt(scale * Math.log10((2 * s) / dsm));
    return {
      microOhmPerFt: xm,
      ohmPerM: microOhmPerFtToOhmPerM(xm),
      fellBack: true,
      note: "Cradled Xm needs a conduit inside diameter larger than the phase spacing. The flat expression was used.",
    };
  }
  const radial = s / (dp - s);
  const under = 1 - radial * radial;
  // Below a third-cable distance of S the cables cannot lie in a cradle of
  // pitch S. They close into a triangle at S / (DP − S) = √3 / 2.
  if (under < 0.25 - 1e-9) {
    const xm = asMicroOhmPerFt(scale * Math.log10((2 * s) / dsm));
    return {
      microOhmPerFt: xm,
      ohmPerM: microOhmPerFtToOhmPerM(xm),
      fellBack: true,
      note: "The conduit is too small for a cradle at this spacing, so the cables close into a triangle. The equilateral expression was used.",
    };
  }
  // Geometric mean of the three centre distances S, S and 2 S √under, times 2 / DSM.
  // 2.52 is the rounded 2 · 2^(1/3).
  const arg = (2.52 * s / dsm) * under ** (1 / 6);
  if (!(arg > 0)) {
    throw new Error("Cradled Xm argument is not positive.");
  }
  const xm = asMicroOhmPerFt(scale * Math.log10(arg));
  return { microOhmPerFt: xm, ohmPerM: microOhmPerFtToOhmPerM(xm), fellBack: false, note: null };
}

/**
 * Circulating-loss fraction Ysc = shield loss / (I² Rdc).
 * Every argument is micro-ohm per foot. Core spec equation (5).
 */
export function circulatingLossFraction(shieldResistance: MicroOhmPerFt, conductorRdc: MicroOhmPerFt, xm: MicroOhmPerFt): number {
  if (!(conductorRdc > 0)) return 0;
  const xm2 = xm * xm;
  const rs2 = shieldResistance * shieldResistance;
  return (shieldResistance / conductorRdc) * (xm2 / (xm2 + rs2));
}

/** B.8 factor I2/I1. Core spec equation (4). Single-point and cross-bonded return 1. */
export function b8Factor(yc: number, ysc: number, bonding: "both-ends" | "single-point" | "cross-bonded" | "none"): number {
  if (bonding !== "both-ends") return 1;
  const den = 1 + yc + ysc;
  if (!(den > 0)) return 1;
  return Math.sqrt((1 + yc) / den);
}

/**
 * Eddy-loss fraction, shield eddy loss / (I² Rdc), for three single conductors
 * in a triangle.
 *
 * Neher and McGrath, AIEE 57-660 (1957), Calculation of Losses, in this
 * engine's notation. With m = ω (μ0 / 4π) / Rs and g = DSM / 2S:
 *   3 (Rs / Rdc) · g² (1 + 5 g² / 12) / (1 / m² + 1 / (5 g)).
 * Shields bonded at both ends carry current that lowers the eddy loss, by
 * Rs² / (Rs² + Xm²). Other spacings and groups are an estimate.
 * It is reported beside Ysc and does not enter the B.8 check.
 */
export function eddyLossFraction(input: {
  shieldResistanceOhmPerM: number;
  conductorRdcOhmPerM: number;
  shieldMeanDiameterM: number;
  spacingM: number;
  frequencyHz: number;
  /** Xm, only when the shields are bonded at both ends. */
  closedShieldReactanceOhmPerM?: number;
}): number {
  const rs = input.shieldResistanceOhmPerM;
  const rdc = input.conductorRdcOhmPerM;
  const s = input.spacingM;
  if (!(rs > 0) || !(rdc > 0) || !(s > 0) || !(input.shieldMeanDiameterM > 0)) return 0;
  const m = (1e-7 * 2 * Math.PI * input.frequencyHz) / rs;
  const g = input.shieldMeanDiameterM / (2 * s);
  const open = ((3 * rs) / rdc) * ((g * g * (1 + (5 / 12) * g * g)) / (1 / (m * m) + 1 / (5 * g)));
  const xm = input.closedShieldReactanceOhmPerM ?? 0;
  return (open * rs * rs) / (rs * rs + xm * xm);
}

/** Open-end standing voltage, volts. V = I × Xm × length. */
export function standingVoltageV(currentA: number, xmOhmPerM: number, lengthM: number): number {
  return currentA * xmOhmPerM * lengthM;
}
