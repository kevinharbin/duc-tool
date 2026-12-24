// SPDX-License-Identifier: GPL-3.0-only
/**
 * 2D finite-volume solve for the interstitial geometric factor.
 *
 * Symmetry sector: 60 degrees. Conductivity is 1. Core surfaces are at
 * temperature 1 and the jacket bore is at temperature 0. Symmetry rays
 * are adiabatic. G2 = 6π / Q_total, with Q_total six times the sector
 * heat flow into the bore, which is T2·6π/ρ at ρ = 1 and ΔT = 1.
 *
 * A concentric annulus uses the same face-conductance scheme so the
 * solver can be checked against 3·ln(Ro/Ri).
 */

import { TOUCHING_CORE_RATIO } from "../src/engine/filler.ts";

const D_CENTER = 2 / Math.sqrt(3);

export interface FillerSolve {
  g2: number;
  heatFlow: number;
  unknowns: number;
}

export function solveConcentricAnnulus(outerOverInner: number, cellsRadial: number, cellsAngular: number): FillerSolve {
  const ri = 1;
  const ro = outerOverInner;
  const rEdge = linspace(ri, ro, cellsRadial + 1);
  const thEdge = linspace(0, Math.PI / 3, cellsAngular + 1);
  return assemble(rEdge, thEdge, ro, null);
}

export function solveTouchingCores(diameterRatio: number, cellsRadial: number, cellsAngular: number): FillerSolve {
  if (!(diameterRatio > TOUCHING_CORE_RATIO)) {
    throw new Error("The jacket bore must be outside the touching cores.");
  }
  const gap = diameterRatio - TOUCHING_CORE_RATIO;
  const nGap = Math.max(16, Math.floor(cellsRadial / 4));
  const nPocket = cellsRadial - nGap;
  const pocket = linspace(0.52, TOUCHING_CORE_RATIO, nPocket + 1);
  const gapEdges = linspace(0, 1, nGap + 1).map((u) => TOUCHING_CORE_RATIO + gap * (u ** 0.85));
  const rEdge = uniqueSorted(pocket.slice(0, -1).concat(gapEdges));
  const u = linspace(0, 1, cellsAngular + 1);
  const thEdge = u.map((s) => {
    const warp = 0.5 * (1 - Math.cos(Math.PI * s));
    return (Math.PI / 3) * (0.5 * s + 0.5 * warp);
  });
  return assemble(rEdge, thEdge, diameterRatio, coreCut);
}

interface CoreCut {
  inCore(r: number, theta: number): boolean;
  rSurface(theta: number): number;
  thetaSurface(r: number): number | null;
}

const coreCut: CoreCut = {
  inCore(r, theta) {
    const x = r * Math.cos(theta) - D_CENTER;
    const y = r * Math.sin(theta);
    return Math.hypot(x, y) <= 1 + 1e-12;
  },
  rSurface(theta) {
    const s = Math.sin(theta);
    const disc = Math.max(0, 1 - (D_CENTER * s) ** 2);
    return D_CENTER * Math.cos(theta) + Math.sqrt(disc);
  },
  thetaSurface(r) {
    if (r <= D_CENTER * 0.5 || r >= TOUCHING_CORE_RATIO) return null;
    const arg = (r * r + D_CENTER * D_CENTER - 1) / (2 * r * D_CENTER);
    if (arg >= 1 || arg <= 0.5) return null;
    return Math.acos(Math.min(1, Math.max(-1, arg)));
  },
};

function assemble(rEdge: number[], thEdge: number[], outerRadius: number, cut: CoreCut | null): FillerSolve {
  const nr = rEdge.length - 1;
  const nth = thEdge.length - 1;
  const rCenter = new Array<number>(nr);
  const thCenter = new Array<number>(nth);
  const dr = new Array<number>(nr);
  const dth = new Array<number>(nth);
  for (let i = 0; i < nr; i++) {
    rCenter[i] = 0.5 * (rEdge[i]! + rEdge[i + 1]!);
    dr[i] = rEdge[i + 1]! - rEdge[i]!;
  }
  for (let j = 0; j < nth; j++) {
    thCenter[j] = 0.5 * (thEdge[j]! + thEdge[j + 1]!);
    dth[j] = thEdge[j + 1]! - thEdge[j]!;
  }
  const filler: boolean[] = new Array(nr * nth);
  for (let i = 0; i < nr; i++) {
    for (let j = 0; j < nth; j++) {
      filler[i * nth + j] = cut == null || !cut.inCore(rCenter[i]!, thCenter[j]!);
    }
  }
  const idx = new Int32Array(nr * nth);
  idx.fill(-1);
  let n = 0;
  for (let p = 0; p < filler.length; p++) {
    if (filler[p]) idx[p] = n++;
  }
  const diag = new Float64Array(n);
  const b = new Float64Array(n);
  const rows: number[] = [];
  const cols: number[] = [];
  const vals: number[] = [];
  const bore: { unknown: number; conductance: number }[] = [];

  const link = (u1: number, u2: number | null, g: number, dirichlet: number | null) => {
    if (!(g > 0) || !Number.isFinite(g)) return;
    diag[u1] += g;
    if (u2 == null) {
      b[u1] += g * (dirichlet ?? 0);
      return;
    }
    diag[u2] += g;
    rows.push(u1, u2);
    cols.push(u2, u1);
    vals.push(-g, -g);
  };

  for (let i = 0; i < nr; i++) {
    for (let j = 0; j < nth; j++) {
      const here = i * nth + j;
      if (!filler[here]) continue;
      const u = idx[here]!;
      if (i + 1 < nr && filler[(i + 1) * nth + j]) {
        const dist = rCenter[i + 1]! - rCenter[i]!;
        const g = (0.5 * (rCenter[i]! + rCenter[i + 1]!)) * dth[j]! / dist;
        link(u, idx[(i + 1) * nth + j]!, g, null);
      } else if (i + 1 === nr) {
        const dist = outerRadius - rCenter[i]!;
        const g = outerRadius * dth[j]! / dist;
        link(u, null, g, 0);
        bore.push({ unknown: u, conductance: g });
      } else if (cut) {
        const rb = cut.rSurface(thCenter[j]!);
        const dist = Math.max(rCenter[i]! - rb, 1e-8);
        const g = (0.5 * (rCenter[i]! + rb)) * dth[j]! / dist;
        link(u, null, g, 1);
      }
      if (cut && (i === 0 || !filler[(i - 1) * nth + j]) && rCenter[i]! > cut.rSurface(thCenter[j]!)) {
        const rb = cut.rSurface(thCenter[j]!);
        const dist = Math.max(rCenter[i]! - rb, 1e-8);
        const g = (0.5 * (rCenter[i]! + rb)) * dth[j]! / dist;
        link(u, null, g, 1);
      }
      if (cut == null && i === 0) {
        const dist = rCenter[i]! - rEdge[0]!;
        const g = rEdge[0]! * dth[j]! / dist;
        link(u, null, g, 1);
      }
      if (j + 1 < nth && filler[i * nth + (j + 1)]) {
        const dist = rCenter[i]! * (thCenter[j + 1]! - thCenter[j]!);
        link(u, idx[i * nth + (j + 1)]!, dr[i]! / dist, null);
      } else if (cut && j + 1 < nth) {
        const tb = cut.thetaSurface(rCenter[i]!);
        if (tb != null && tb > thCenter[j]!) {
          const dist = Math.max(rCenter[i]! * (tb - thCenter[j]!), 1e-8);
          link(u, null, dr[i]! / dist, 1);
        }
      }
      if (cut && j > 0 && !filler[i * nth + (j - 1)]) {
        const tb = cut.thetaSurface(rCenter[i]!);
        if (tb != null && tb < thCenter[j]!) {
          const dist = Math.max(rCenter[i]! * (thCenter[j]! - tb), 1e-8);
          link(u, null, dr[i]! / dist, 1);
        }
      }
    }
  }

  const temperature = conjugateGradient(diag, rows, cols, vals, b);
  let sector = 0;
  for (const face of bore) sector += face.conductance * temperature[face.unknown]!;
  const heatFlow = 6 * sector;
  return { g2: heatFlow > 0 ? (6 * Math.PI) / heatFlow : Number.NaN, heatFlow, unknowns: n };
}

function conjugateGradient(diag: Float64Array, rows: number[], cols: number[], vals: number[], b: Float64Array): Float64Array {
  const n = diag.length;
  const x = new Float64Array(n);
  const r = b.slice();
  const z = new Float64Array(n);
  const p = new Float64Array(n);
  const ap = new Float64Array(n);
  const apply = (vec: Float64Array, out: Float64Array) => {
    for (let i = 0; i < n; i++) out[i] = diag[i]! * vec[i]!;
    for (let k = 0; k < vals.length; k++) out[rows[k]!]! += vals[k]! * vec[cols[k]!]!;
  };
  const pre = (vec: Float64Array, out: Float64Array) => {
    for (let i = 0; i < n; i++) out[i] = diag[i]! > 0 ? vec[i]! / diag[i]! : 0;
  };
  pre(r, z);
  p.set(z);
  let rz = dot(r, z);
  const bNorm = Math.sqrt(dot(b, b)) || 1;
  for (let iter = 0; iter < Math.max(200, 4 * n); iter++) {
    apply(p, ap);
    const pap = dot(p, ap);
    if (!(pap > 0)) break;
    const alpha = rz / pap;
    let rNorm2 = 0;
    for (let i = 0; i < n; i++) {
      x[i] = x[i]! + alpha * p[i]!;
      r[i] = r[i]! - alpha * ap[i]!;
      rNorm2 += r[i]! * r[i]!;
    }
    if (Math.sqrt(rNorm2) / bNorm < 1e-10) break;
    pre(r, z);
    const rzNext = dot(r, z);
    const beta = rzNext / rz;
    for (let i = 0; i < n; i++) p[i] = z[i]! + beta * p[i]!;
    rz = rzNext;
  }
  return x;
}

function dot(a: Float64Array, b: Float64Array): number {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i]! * b[i]!;
  return s;
}

function linspace(lo: number, hi: number, count: number): number[] {
  if (count <= 1) return [lo];
  const out = new Array<number>(count);
  for (let i = 0; i < count; i++) out[i] = lo + ((hi - lo) * i) / (count - 1);
  return out;
}

function uniqueSorted(values: number[]): number[] {
  const sorted = values.slice().sort((a, b) => a - b);
  const out: number[] = [];
  for (const value of sorted) {
    if (out.length === 0 || Math.abs(value - out[out.length - 1]!) > 1e-12) out.push(value);
  }
  return out;
}
