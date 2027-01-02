// SPDX-License-Identifier: GPL-3.0-only
/**
 * Heat flow between the cores and the jacket of a round three-core or
 * four-core cable.
 *
 * Every boundary in the section is a circle, so the temperature is a sum of
 * circular harmonics about each core and about the cable axis. The unknowns
 * are the harmonics on one core when all three carry the same heat, and those on
 * every core when they do not. The
 * derivation and the checks are in docs/ENGINE.md section 11.
 *
 * Lengths need only share one unit, except where a name says meters.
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

/** How each harmonic comes back from a core, and from the bore. */
function reflections(section: ThreeCoreSection, M: number): { beta: Float64Array; gamma: (n: number) => number } {
  const a = section.coreRadius;
  const B = section.boreRadius;
  const Ro = section.outerRadius;
  const kf = 1 / section.fillerRho;
  const ki = 1 / section.insulationRho;
  const kj = 1 / section.jacketRho;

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
  return { beta, gamma };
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
  const s = (2 * a) / Math.sqrt(3); // cores touch one another
  const M = coreHarmonics;
  const { beta, gamma } = reflections(section, M);

  const strength = section.fillerRho / (2 * Math.PI); // one watt per meter from each core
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

/** Harmonics per core where the cores do not carry the same heat. All the cores are unknown then, so there are fewer. */
const UNEQUAL_HARMONICS = 24;

/**
 * The same resistance when the cores do not carry the same heat. Item k is the
 * rise of one core over the mean bore surface, per watt in the core k places
 * round the ring from it, so item 0 is from its own heat. Three or four equal
 * cores that touch their neighbors. One without current still takes up its
 * place. With equal heat the sum, over the number of cores, is the resistance
 * per total watt.
 *
 * Potentials are the real part of complex harmonics. An outgoing one on core k is
 * A (a/w)^m with w from the center of the core, and its boundary makes conj(A)
 * equal to beta times the harmonic that arrives.
 */
export function coreInteriorRises(section: ThreeCoreSection, cores: 3 | 4, harmonics = UNEQUAL_HARMONICS): number[] {
  const a = section.coreRadius;
  const B = section.boreRadius;
  const M = harmonics;
  const N = cores;
  const { beta, gamma } = reflections(section, M);
  const ring = a / Math.sin(Math.PI / N);
  const S = section.fillerRho / (2 * Math.PI);
  const size = N * M;
  // arrive = L · A + K · conj(A) + source, for harmonics 0 to M on each core. One watt is in core 0.
  const at = (core: number, m: number) => core * (M + 1) + m;
  const rows = N * (M + 1);
  const zeros = () => Array.from({ length: rows }, () => new Float64Array(size));
  const [Lr, Li, Kr, Ki] = [zeros(), zeros(), zeros(), zeros()];
  const sr = new Float64Array(rows);
  const si = new Float64Array(rows);
  const angle = (core: number) => (2 * Math.PI * core) / N;

  for (let k = 0; k < N; k++) {
    for (let l = 0; l < N; l++) {
      if (l === k) continue;
      const dx = ring * (Math.cos(angle(k)) - Math.cos(angle(l)));
      const dy = ring * (Math.sin(angle(k)) - Math.sin(angle(l)));
      const u = a / Math.hypot(dx, dy);
      const turn = -Math.atan2(dy, dx); // angle of a/d
      if (l === 0) {
        sr[at(k, 0)]! += -S * Math.log(Math.hypot(dx, dy));
        for (let j = 1; j <= M; j++) {
          const size0 = (S * (j % 2 ? -1 : 1) * u ** j) / j;
          sr[at(k, j)]! += size0 * Math.cos(j * turn);
          si[at(k, j)]! += size0 * Math.sin(j * turn);
        }
      }
      for (let m = 1; m <= M; m++) {
        let choose = 1; // C(m + j − 1, j)
        for (let j = 0; j <= M; j++) {
          if (j > 0) choose *= (m + j - 1) / j;
          const term = choose * (j % 2 ? -1 : 1) * u ** (m + j);
          Lr[at(k, j)]![l * M + m - 1]! += term * Math.cos((m + j) * turn);
          Li[at(k, j)]![l * M + m - 1]! += term * Math.sin((m + j) * turn);
        }
      }
    }
  }
  sr[0]! += -S * Math.log(a);
  for (let k = 0; k < N; k++) sr[at(k, 0)]! += S * Math.log(B); // measured from the mean bore temperature

  // The bore sends back every harmonic of what the cores put out.
  const x = ring / B;
  const u = a / B;
  const inward = new Float64Array(M + 1); // C(n, j) x^(n−j) u^j
  const outward = new Float64Array(M + 1); // C(n − 1, m − 1) x^(n−m) u^m
  for (let n = 1; n <= 4 * BORE_HARMONICS; n++) {
    const g = gamma(n);
    let term = x ** n;
    for (let j = 0; j <= M; j++) {
      inward[j] = j <= n ? term : 0;
      term *= (((n - j) / (j + 1)) * u) / x;
    }
    let out = u * x ** (n - 1);
    for (let m = 1; m <= M; m++) {
      outward[m] = m <= n ? out : 0;
      out *= (((n - m) / m) * u) / x;
    }
    const log = (S * x ** n) / n; // core 0 lies at angle 0
    for (let k = 0; k < N; k++) {
      for (let j = 0; j <= Math.min(M, n); j++) {
        const back = g * inward[j]!;
        const phase = (n - j) * angle(k);
        sr[at(k, j)]! += back * log * Math.cos(phase);
        si[at(k, j)]! += back * log * Math.sin(phase);
        for (let l = 0; l < N; l++) {
          for (let m = 1; m <= Math.min(M, n); m++) {
            const both = back * outward[m]!;
            const way = phase - (n - m) * angle(l);
            Kr[at(k, j)]![l * M + m - 1]! += both * Math.cos(way);
            Ki[at(k, j)]![l * M + m - 1]! += both * Math.sin(way);
          }
        }
      }
    }
  }

  // conj(A) = beta · arrive, with the real and the imaginary parts of A as unknowns.
  const A = Array.from({ length: 2 * size }, () => new Array<number>(2 * size).fill(0));
  const rhs = new Array<number>(2 * size).fill(0);
  for (let k = 0; k < N; k++) {
    for (let m = 1; m <= M; m++) {
      const i = k * M + m - 1;
      const row = at(k, m);
      const b = beta[m]!;
      for (let c = 0; c < size; c++) {
        A[i]![c] = (i === c ? 1 : 0) - b * (Lr[row]![c]! + Kr[row]![c]!);
        A[i]![size + c] = -b * (Ki[row]![c]! - Li[row]![c]!);
        A[size + i]![c] = -b * (Li[row]![c]! + Ki[row]![c]!);
        A[size + i]![size + c] = (i === c ? -1 : 0) - b * (Lr[row]![c]! - Kr[row]![c]!);
      }
      rhs[i] = b * sr[row]!;
      rhs[size + i] = b * si[row]!;
    }
  }
  const amplitude = solveLinear(A, rhs);
  return Array.from({ length: N }, (_, k) => {
    const row = at(k, 0);
    let rise = sr[row]!;
    for (let c = 0; c < size; c++) rise += (Lr[row]![c]! + Kr[row]![c]!) * amplitude[c]! + (Ki[row]![c]! - Li[row]![c]!) * amplitude[size + c]!;
    return rise;
  });
}
