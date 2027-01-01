// SPDX-License-Identifier: GPL-3.0-only
/**
 * Sheath circulating currents for shields bonded at both ends.
 *
 * Neher and McGrath, AIEE 57-660 (1957), section "Calculation of Losses",
 * and G. J. Anders, "Rating of Electric Power Cables", sheath-loss chapter.
 * Cited by name and section only. The equations below are this engine's notation.
 *
 * Conductor currents are phasors taken from each cable's phase label
 * (A at 0°, B at −120°, C at +120°). Every shield bonded at both ends is in
 * one matrix: the mutual reactance between cable i and cable k is
 *   X_ik = K · log10(D_ref / d_ik)    i ≠ k
 *   X_ii = K · log10(D_ref / (Dsm_i / 2))
 * with K = 52.92 · (f/60) µΩ/ft when distances are in inches. Sheath currents
 * satisfy (Rs + j X) I_s + j X I_c = V, with the same end voltage V on every
 * shield of the group, and they add to zero: current that goes out in one shield
 * comes back in the others, not in the earth. D_ref then cancels for any layout.
 * Cables turn about one another along a run, so how the cables of one duct lie
 * against those of the next is not known. The mean of log d over every turn is
 * the log of the distance between the duct centers, so d_ik is that distance for
 * cables in different ducts. Within a duct it is the distance between the cables.
 * A single-phase circuit has two opposite currents. A separate neutral has no
 * shield, so it is a bare return current that only adds to the right-hand side.
 *
 * For three identical cables in equilateral contact this reduces to
 *   Ysc = (Rs / Rdc) · Xm² / (Xm² + Rs²),  Xm = K · log10(2 S / Dsm).
 */

import { asMicroOhmPerFt, type MicroOhmPerFt } from "./units.ts";
import { XM_MICRO_OHM_PER_FT_PER_DECADE_60HZ } from "./shield.ts";

/** Where a cable is, and the center of the duct that holds it. */
export interface CablePlace {
  xIn: number;
  yIn: number;
  duct?: { id: string; xIn: number; yIn: number };
}

export interface SheathCableInput extends CablePlace {
  id: string;
  currentA: number;
  /** The part of currentA that does not come back in this cable's own shield. All of it when left out. */
  outsideA?: number;
  /** Degrees. A = 0, B = −120, C = +120. */
  phaseDeg: number;
  shieldResistanceMicroOhmPerFt: number;
  shieldMeanDiameterIn: number;
  conductorRdcMicroOhmPerFt: number;
}

/** Current in a conductor with no shield, such as the neutral of a single-phase circuit. */
export interface ReturnCurrent extends CablePlace {
  currentA: number;
  phaseDeg: number;
}

export interface SheathCableResult {
  id: string;
  sheathCurrentA: number;
  /** Circulating loss / (I² Rdc). */
  ysc: number;
  lossWPerFt: number;
}

/** A complex number. */
export interface C {
  re: number;
  im: number;
}

const ZERO: C = { re: 0, im: 0 };

export function cadd(a: C, b: C): C {
  return { re: a.re + b.re, im: a.im + b.im };
}
function csub(a: C, b: C): C {
  return { re: a.re - b.re, im: a.im - b.im };
}
export function cmul(a: C, b: C): C {
  return { re: a.re * b.re - a.im * b.im, im: a.re * b.im + a.im * b.re };
}
export function cdiv(a: C, b: C): C {
  const den = b.re * b.re + b.im * b.im;
  if (!(den > 0)) return ZERO;
  return { re: (a.re * b.re + a.im * b.im) / den, im: (a.im * b.re - a.re * b.im) / den };
}
export function cabs(a: C): number {
  return Math.hypot(a.re, a.im);
}

/** Phase angle from a placement label. Unknown labels are treated as phase A. */
export function phaseAngleDeg(label: string | null): number {
  switch ((label ?? "A").trim().toUpperCase()) {
    case "B":
      return -120;
    case "C":
      return 120;
    case "N":
      return 180;
    default:
      return 0;
  }
}

export function phasor(magnitude: number, deg: number): C {
  const rad = (deg * Math.PI) / 180;
  return { re: magnitude * Math.cos(rad), im: magnitude * Math.sin(rad) };
}

function distanceIn(a: CablePlace, b: CablePlace): number {
  const [from, to] = a.duct && b.duct && a.duct.id !== b.duct.id ? [a.duct, b.duct] : [a, b];
  return Math.hypot(from.xIn - to.xIn, from.yIn - to.yIn);
}

/**
 * Solve sheath currents for one solidly bonded group.
 * Cables closer than 0.01 in are treated as 0.01 in apart so the log stays finite.
 */
export function solveSheathCurrents(cables: SheathCableInput[], frequencyHz: number, returns: ReturnCurrent[] = []): SheathCableResult[] {
  const n = cables.length;
  if (n === 0) return [];
  const k = XM_MICRO_OHM_PER_FT_PER_DECADE_60HZ * (frequencyHz / 60);
  const dRef = 1e6;
  const xAt = (distanceIn: number): number => k * Math.log10(dRef / Math.max(distanceIn, 0.01));
  const x: number[][] = Array.from({ length: n }, () => new Array<number>(n).fill(0));
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) {
      if (i === j) x[i]![j] = xAt(cables[i]!.shieldMeanDiameterIn / 2);
      else x[i]![j] = xAt(distanceIn(cables[i]!, cables[j]!));
    }
  }
  const ic = cables.map((c) => phasor(c.outsideA ?? c.currentA, c.phaseDeg));
  // Right-hand side −j X I_c, and matrix Rs + j X.
  const rhs: C[] = [];
  const a: C[][] = Array.from({ length: n }, () => Array.from({ length: n }, () => ({ ...ZERO })));
  for (let i = 0; i < n; i++) {
    let drive: C = ZERO;
    for (let j = 0; j < n; j++) drive = cadd(drive, cmul({ re: 0, im: x[i]![j]! }, ic[j]!));
    for (const back of returns) {
      drive = cadd(drive, cmul({ re: 0, im: xAt(distanceIn(cables[i]!, back)) }, phasor(back.currentA, back.phaseDeg)));
    }
    // drive = j X I_c, and the sheath equation wants −j X I_c.
    rhs.push(cmul({ re: 0, im: -1 }, drive));
    for (let j = 0; j < n; j++) {
      const resistance = i === j ? cables[i]!.shieldResistanceMicroOhmPerFt : 0;
      a[i]![j] = { re: resistance, im: x[i]![j]! };
    }
  }
  // With no end voltage the currents need not add to zero. The voltage that makes them do so is common to every shield.
  const free = solveComplex(a, rhs);
  const perVolt = solveComplex(a, rhs.map(() => ({ re: 1, im: 0 })));
  const volts = cdiv(free.reduce(cadd, ZERO), perVolt.reduce(cadd, ZERO));
  const is = free.map((current, i) => csub(current, cmul(volts, perVolt[i]!)));
  return cables.map((c, i) => {
    const current = cabs(is[i] ?? ZERO);
    // I² · Rs with Rs in µΩ/ft is watts per foot after × 10⁻⁶.
    const loss = current * current * c.shieldResistanceMicroOhmPerFt * 1e-6;
    const denom = c.currentA * c.currentA * c.conductorRdcMicroOhmPerFt * 1e-6;
    return {
      id: c.id,
      sheathCurrentA: current,
      ysc: denom > 0 ? loss / denom : 0,
      lossWPerFt: loss,
    };
  });
}

export function solveComplex(matrix: C[][], rhs: C[]): C[] {
  const n = rhs.length;
  const a = matrix.map((row, i) => [...row.map((v) => ({ ...v })), { ...rhs[i]! }]);
  for (let col = 0; col < n; col++) {
    let pivot = col;
    for (let r = col + 1; r < n; r++) {
      if (cabs(a[r]![col]!) > cabs(a[pivot]![col]!)) pivot = r;
    }
    const swap = a[col]!;
    a[col] = a[pivot]!;
    a[pivot] = swap;
    const div = a[col]![col]!;
    if (cabs(div) < 1e-12) continue;
    for (let c = col; c <= n; c++) a[col]![c] = cdiv(a[col]![c]!, div);
    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const factor = a[r]![col]!;
      if (cabs(factor) === 0) continue;
      for (let c = col; c <= n; c++) a[r]![c] = csub(a[r]![c]!, cmul(factor, a[col]![c]!));
    }
  }
  return a.map((row) => row[n] ?? ZERO);
}

/** Closed-form trefoil circulating factor, for the regression check. */
export function trefoilYsc(shieldMicroOhmPerFt: MicroOhmPerFt, conductorMicroOhmPerFt: MicroOhmPerFt, spacingIn: number, shieldMeanDiameterIn: number, frequencyHz: number): number {
  const xm = asMicroOhmPerFt(XM_MICRO_OHM_PER_FT_PER_DECADE_60HZ * (frequencyHz / 60) * Math.log10((2 * spacingIn) / shieldMeanDiameterIn));
  const rs = shieldMicroOhmPerFt;
  const rdc = conductorMicroOhmPerFt;
  const xm2 = xm * xm;
  return (rs / rdc) * (xm2 / (xm2 + rs * rs));
}
