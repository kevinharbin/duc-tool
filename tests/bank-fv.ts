// SPDX-License-Identifier: GPL-3.0-only
/**
 * Reference conduction solution for the envelope correction. Test helper only.
 *
 * 2D finite volumes on a graded grid: a concrete rectangle in earth, the ground
 * surface at zero rise, and equal line sources of 1 W/m at the duct centres.
 * The same grid is solved with the real envelope and with concrete everywhere.
 * The difference is smooth at the sources, so it is the envelope correction
 * alone. The log terms in concrete are added to it in closed form by the test.
 *
 * Lengths are inches; ρ is K·m/W. Nothing here comes from a published table.
 */

export interface Envelope {
  widthIn: number;
  heightIn: number;
  topIn: number;
}

/** Depths are from the ground surface; x is from the envelope centreline. */
export interface Point {
  xIn: number;
  depthIn: number;
}

const GROWTH = 1.15;
const FAR_IN = 1500;

function graded(from: number, first: number): number[] {
  const out: number[] = [];
  for (let at = from + first, step = first; ; step *= GROWTH, at += step) {
    out.push(at);
    if (at > from + FAR_IN) return out;
  }
}

/** Temperature rise at `target` from the envelope correction, K per W/m in every duct. */
export function envelopeCorrection(env: Envelope, sources: Point[], target: Point, rhoEarth: number, rhoConcrete: number, h: number): number {
  const half = env.widthIn / 2;
  // Whole cells across the envelope, so its faces fall on cell faces.
  const nxIn = Math.round(env.widthIn / h);
  const hx = env.widthIn / nxIn;
  const inner = Array.from({ length: nxIn + 1 }, (_, i) => -half + i * hx);
  const right = graded(half, hx);
  const X = [...right.map((v) => -v).reverse(), ...inner, ...right];
  const nTop = Math.round(env.topIn / h);
  const nBody = Math.round(env.heightIn / h);
  const Y = [
    ...Array.from({ length: nTop }, (_, i) => (i * env.topIn) / nTop),
    ...Array.from({ length: nBody + 1 }, (_, i) => env.topIn + (i * env.heightIn) / nBody),
    ...graded(env.topIn + env.heightIn, env.heightIn / nBody),
  ];
  const nx = X.length - 1;
  const ny = Y.length - 1;
  const cx = Array.from({ length: nx }, (_, i) => (X[i]! + X[i + 1]!) / 2);
  const cy = Array.from({ length: ny }, (_, j) => (Y[j]! + Y[j + 1]!) / 2);
  const dx = (i: number) => X[i + 1]! - X[i]!;
  const dy = (j: number) => Y[j + 1]! - Y[j]!;

  const weights = (p: Point): [number, number][] => {
    const i = cx.findIndex((v) => v > p.xIn);
    const j = cy.findIndex((v) => v > p.depthIn);
    const tx = (p.xIn - cx[i - 1]!) / (cx[i]! - cx[i - 1]!);
    const ty = (p.depthIn - cy[j - 1]!) / (cy[j]! - cy[j - 1]!);
    return [
      [(i - 1) * ny + j - 1, (1 - tx) * (1 - ty)],
      [i * ny + j - 1, tx * (1 - ty)],
      [(i - 1) * ny + j, (1 - tx) * ty],
      [i * ny + j, tx * ty],
    ];
  };

  const solve = (rhoOutside: number): number => {
    const n = nx * ny;
    const rho = new Float64Array(n);
    for (let i = 0; i < nx; i++) {
      for (let j = 0; j < ny; j++) {
        const inside = Math.abs(cx[i]!) < half && cy[j]! > env.topIn && cy[j]! < env.topIn + env.heightIn;
        rho[i * ny + j] = inside ? rhoConcrete : rhoOutside;
      }
    }
    const gx = new Float64Array(n);
    const gy = new Float64Array(n);
    const diag = new Float64Array(n);
    for (let i = 0; i < nx; i++) {
      for (let j = 0; j < ny; j++) {
        const k = i * ny + j;
        if (i + 1 < nx) {
          const g = dy(j) / ((dx(i) * rho[k]! + dx(i + 1) * rho[k + ny]!) / 2);
          gx[k] = g;
          diag[k]! += g;
          diag[k + ny]! += g;
        }
        if (j + 1 < ny) {
          const g = dx(i) / ((dy(j) * rho[k]! + dy(j + 1) * rho[k + 1]!) / 2);
          gy[k] = g;
          diag[k]! += g;
          diag[k + 1]! += g;
        }
        if (j === 0) diag[k]! += dx(i) / ((dy(0) * rho[k]!) / 2);
      }
    }
    // Conjugate gradients with a diagonal preconditioner.
    const t = new Float64Array(n);
    const r = new Float64Array(n);
    for (const source of sources) for (const [k, w] of weights(source)) r[k]! += w;
    const p = new Float64Array(n);
    const ap = new Float64Array(n);
    let rz = 0;
    for (let k = 0; k < n; k++) {
      p[k] = r[k]! / diag[k]!;
      rz += r[k]! * p[k]!;
    }
    const stop = rz * 1e-20;
    for (let it = 0; it < 20_000 && rz > stop; it++) {
      for (let k = 0; k < n; k++) ap[k] = diag[k]! * p[k]!;
      for (let k = 0; k < n; k++) {
        if (gx[k]) {
          ap[k]! -= gx[k]! * p[k + ny]!;
          ap[k + ny]! -= gx[k]! * p[k]!;
        }
        if (gy[k]) {
          ap[k]! -= gy[k]! * p[k + 1]!;
          ap[k + 1]! -= gy[k]! * p[k]!;
        }
      }
      let pap = 0;
      for (let k = 0; k < n; k++) pap += p[k]! * ap[k]!;
      const step = rz / pap;
      let next = 0;
      for (let k = 0; k < n; k++) {
        t[k]! += step * p[k]!;
        r[k]! -= step * ap[k]!;
        next += (r[k]! * r[k]!) / diag[k]!;
      }
      const beta = next / rz;
      rz = next;
      for (let k = 0; k < n; k++) p[k] = r[k]! / diag[k]! + beta * p[k]!;
    }
    if (rz > stop) throw new Error("Reference conduction solution did not converge.");
    return weights(target).reduce((sum, [k, w]) => sum + w * t[k]!, 0);
  };
  return solve(rhoEarth) - solve(rhoConcrete);
}
