// SPDX-License-Identifier: GPL-3.0-only
/**
 * Heat flow between the cores and the jacket of a round three-core cable.
 *
 * Every boundary in the section is a circle, so the temperature is a sum of
 * circular harmonics about each core and about the cable axis. The unknowns
 * are the harmonics on one core; the other two follow from symmetry. The
 * derivation and the checks are in docs/ENGINE.md section 11.
 *
 * Lengths need only share one unit, except where a name says metres.
 * Resistivities are K·m/W. The result is K·m/W per total watt.
 */

/** Copper, 1/398 K·m/W. Handbook thermal conductivity at room temperature. */
export const COPPER_THERMAL_RHO_KM_PER_W = 1 / 398;

/** Harmonics kept on a core and on the bore. The largest change from doubling both is under 0.1% of the result. */
const CORE_HARMONICS = 40;
const BORE_HARMONICS = 40;

export interface ThreeCoreSection {
  conductorRadius: number;
  /** Over the insulation, inside any copper tape. */
  insulationRadius: number;
  /** Outside of one core, over any copper tape. */
  coreRadius: number;
  boreRadius: number;
  /** Outside of the overall jacket. Equal to boreRadius when there is no jacket. */
  outerRadius: number;
  insulationRho: number;
  fillerRho: number;
  jacketRho: number;
  /** Copper tape thickness on each core. Zero for a core with no tape. */
  tapeThickness: number;
  /**
   * What the jacket surface meets. A film is an area resistance in the same
   * length unit times K·m/W; earth is a resistivity.
   */
  outside: { film: number } | { earthRho: number };
}

/** coth(x), 1 for a large argument. */
function coth(x: number): number {
  return x > 20 ? 1 : 1 / Math.tanh(x);
}

/** Solves a·x = b in place with partial pivoting. */
function solveLinear(a: number[][], b: number[]): number[] {
  const n = b.length;
  for (let k = 0; k < n; k++) {
    let p = k;
    for (let i = k + 1; i < n; i++) if (Math.abs(a[i]![k]!) > Math.abs(a[p]![k]!)) p = i;
    [a[k], a[p]] = [a[p]!, a[k]!];
    [b[k], b[p]] = [b[p]!, b[k]!];
    for (let i = k + 1; i < n; i++) {
      const f = a[i]![k]! / a[k]![k]!;
      if (f === 0) continue;
      for (let j = k; j < n; j++) a[i]![j]! -= f * a[k]![j]!;
      b[i]! -= f * b[k]!;
    }
  }
  for (let i = n - 1; i >= 0; i--) {
    let sum = b[i]!;
    for (let j = i + 1; j < n; j++) sum -= a[i]![j]! * b[j]!;
    b[i] = sum / a[i]![i]!;
  }
  return b;
}

/**
 * Resistance from the mean core surface to the mean bore surface, per total
 * watt. It includes the crowding of heat in the insulation, the filler and the
 * jacket near the three places where the cores meet the bore, so the plain
 * cylindrical insulation and jacket resistances are added to it unchanged.
 */
export function threeCoreInteriorResistance(section: ThreeCoreSection, coreHarmonics = CORE_HARMONICS, boreHarmonics = BORE_HARMONICS): number {
  const a = section.coreRadius;
  const B = section.boreRadius;
  const Ro = section.outerRadius;
  const kf = 1 / section.fillerRho;
  const ki = 1 / section.insulationRho;
  const kj = 1 / section.jacketRho;
  const s = (2 * a) / Math.sqrt(3); // cores touch one another
  const M = coreHarmonics;

  // Reflection of harmonic m at a core, from the insulation behind it and the tape around it.
  const beta = new Float64Array(M + 1);
  const wall = Math.log(section.insulationRadius / section.conductorRadius);
  for (let m = 1; m <= M; m++) {
    const behind = ki * m * coth(m * wall) + (section.tapeThickness * m * m) / (COPPER_THERMAL_RHO_KM_PER_W * a);
    beta[m] = (kf * m - behind) / (kf * m + behind);
  }
  // Reflection of harmonic n at the bore, from the jacket and what is outside it.
  const gamma = (n: number): number => {
    // Outward flux per unit temperature at the jacket surface, times its radius.
    const y = "film" in section.outside ? (section.outside.film > 0 ? Ro / section.outside.film : Infinity) : n / section.outside.earthRho;
    let at = y;
    if (Ro > B * (1 + 1e-9)) {
      const t = Math.tanh(n * Math.log(Ro / B));
      const c = kj * n;
      at = y === Infinity ? c / t : (c * (y + c * t)) / (c + y * t);
    }
    return at === Infinity ? -1 : (kf * n - at) / (kf * n + at);
  };

  const strength = section.fillerRho / (2 * Math.PI); // one watt per metre from each core
  const map = Array.from({ length: M + 1 }, () => new Float64Array(M + 1)); // regular harmonic row from outgoing harmonic col
  const source = new Float64Array(M + 1);

  // The other two cores, at ±120°.
  const D = 2 * a;
  const arg = -Math.PI / 6; // direction of s − s·e^{i120°}
  source[0]! += -strength * (Math.log(a) + 2 * Math.log(D));
  for (let j = 1; j <= M; j++) source[j]! += (2 * strength * (j % 2 ? -1 : 1) * Math.cos(j * arg) * 0.5 ** j) / j;
  for (let m = 1; m <= M; m++) {
    let choose = 1; // C(m + j − 1, j)
    for (let j = 0; j <= M; j++) {
      if (j > 0) choose *= (m + j - 1) / j;
      map[j]![m]! += 2 * choose * (j % 2 ? -1 : 1) * 0.5 ** (m + j) * Math.cos((m * 2 * Math.PI) / 3 - (m + j) * arg);
    }
  }
  // The bore sends back harmonics 3, 6, 9 … of what the three cores put out.
  const x = s / B;
  const u = a / B;
  for (let n = 3; n <= 3 * boreHarmonics; n += 3) {
    const g = gamma(n);
    const back = new Float64Array(M + 1); // C(n, j) x^(n−j) u^j
    let term = x ** n;
    for (let j = 0; j <= Math.min(M, n); j++) {
      back[j] = term;
      term *= (((n - j) / (j + 1)) * u) / x;
    }
    const outLog = (3 * strength * x ** n) / n;
    let out = u ** 1 * x ** (n - 1); // C(n − 1, m − 1) x^(n−m) u^m
    const outgoing = new Float64Array(M + 1);
    for (let m = 1; m <= Math.min(M, n); m++) {
      outgoing[m] = 3 * out;
      out *= (((n - m) / m) * u) / x;
    }
    for (let j = 0; j <= M; j++) {
      const r = g * back[j]!;
      source[j]! += r * outLog;
      for (let m = 1; m <= M; m++) map[j]![m]! += r * outgoing[m]!;
    }
  }
  source[0]! += 3 * strength * Math.log(B); // measured from the mean bore temperature

  const A: number[][] = [];
  const rhs: number[] = [];
  for (let i = 1; i <= M; i++) {
    A.push(Array.from({ length: M }, (_, j) => (i === j + 1 ? 1 : 0) - beta[i]! * map[i]![j + 1]!));
    rhs.push(beta[i]! * source[i]!);
  }
  const amplitude = solveLinear(A, rhs);
  let core = source[0]!;
  for (let m = 1; m <= M; m++) core += map[0]![m]! * amplitude[m - 1]!;
  return core / 3;
}
