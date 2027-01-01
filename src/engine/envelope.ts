// SPDX-License-Identifier: GPL-3.0-only
/**
 * Concrete envelope of any shape, by heat conduction.
 *
 * The Neher-McGrath Gb stands for the concrete as a round body. That holds for
 * an envelope up to 3 times as wide as it is high, or as high as it is wide.
 * Past that, this finds what the envelope adds at every conduit.
 *
 * Steady conduction in two materials: a concrete rectangle in earth, under a
 * ground surface at one temperature. The change of conductivity at the face of
 * the rectangle acts as a layer of heat sources on it, whose strength follows
 * from the heat that crosses. docs/ENGINE.md section 4 has the equations.
 */

export interface EnvelopeShape {
  widthIn: number;
  heightIn: number;
  topIn: number;
}

/** x is from the left face of the concrete. Depth is from the ground surface. */
export interface EnvelopePoint {
  xIn: number;
  depthIn: number;
}

/** Widest or highest envelope, side to side, that Gb stands for. Neher and McGrath give it with the formula. */
export const GB_SHAPE_MAX = 3;

/** Panels on half of the shorter side. They are shorter toward the corners, and the longer side has more. */
const PANELS = 10;

interface Panel {
  x: number;
  y: number;
  /** Along the face, and out of the concrete. */
  tx: number;
  ty: number;
  nx: number;
  ny: number;
  half: number;
}

/** Shares of a side from its two corners to the middle: 0 … 1, close together at both ends. */
function graded(count: number): number[] {
  return Array.from({ length: count + 1 }, (_, i) => (1 - Math.cos((Math.PI * i) / count)) / 2);
}

function panelsOf({ widthIn: w, heightIn: h, topIn: top }: EnvelopeShape): Panel[] {
  const out: Panel[] = [];
  const side = (x0: number, y0: number, tx: number, ty: number, nx: number, ny: number, length: number) => {
    const count = Math.min(6 * PANELS, Math.ceil(2 * PANELS * Math.sqrt(length / Math.min(w, h))));
    const at = graded(count);
    for (let i = 0; i < count; i++) {
      const middle = ((at[i]! + at[i + 1]!) / 2) * length;
      out.push({ x: x0 + tx * middle, y: y0 + ty * middle, tx, ty, nx, ny, half: ((at[i + 1]! - at[i]!) / 2) * length });
    }
  };
  side(0, top, 1, 0, 0, -1, w);
  side(0, top + h, 1, 0, 0, 1, w);
  side(0, top, 0, 1, -1, 0, h);
  side(w, top, 0, 1, 1, 0, h);
  return out;
}

/** ∫ −ln r along a panel, and the same with −1/r pulled along (ex, ey), at a point. */
function potential(panel: Panel, x: number, y: number): number {
  const s = (x - panel.x) * panel.tx + (y - panel.y) * panel.ty;
  const d = (x - panel.x) * panel.nx + (y - panel.y) * panel.ny;
  const part = (u: number) => {
    const r2 = u * u + d * d;
    return r2 === 0 ? 0 : 0.5 * u * Math.log(r2) - u + (d === 0 ? 0 : d * Math.atan(u / d));
  };
  return -(part(panel.half - s) - part(-panel.half - s));
}
function gradient(panel: Panel, x: number, y: number, ex: number, ey: number): number {
  const s = (x - panel.x) * panel.tx + (y - panel.y) * panel.ty;
  const d = (x - panel.x) * panel.nx + (y - panel.y) * panel.ny;
  const [a, b] = [s + panel.half, s - panel.half];
  const along = -0.5 * Math.log((a * a + d * d) / (b * b + d * d));
  const across = d === 0 ? 0 : -(Math.atan(a / d) - Math.atan(b / d));
  return along * (panel.tx * ex + panel.ty * ey) + across * (panel.nx * ex + panel.ny * ey);
}

/** Solves a·X = B with partial pivoting. Each row of `b` has one value for each conduit. */
function solve(a: Float64Array[], b: Float64Array[]): void {
  const n = a.length;
  for (let k = 0; k < n; k++) {
    let p = k;
    for (let i = k + 1; i < n; i++) if (Math.abs(a[i]![k]!) > Math.abs(a[p]![k]!)) p = i;
    [a[k], a[p]] = [a[p]!, a[k]!];
    [b[k], b[p]] = [b[p]!, b[k]!];
    const [ak, bk] = [a[k]!, b[k]!];
    for (let i = k + 1; i < n; i++) {
      const [ai, bi] = [a[i]!, b[i]!];
      const f = ai[k]! / ak[k]!;
      if (f === 0) continue;
      for (let j = k; j < n; j++) ai[j]! -= f * ak[j]!;
      for (let j = 0; j < bk.length; j++) bi[j]! -= f * bk[j]!;
    }
  }
  for (let i = n - 1; i >= 0; i--) {
    const [ai, bi] = [a[i]!, b[i]!];
    for (let j = 0; j < bi.length; j++) {
      let sum = bi[j]!;
      for (let k = i + 1; k < n; k++) sum -= ai[k]! * b[k]![j]!;
      bi[j] = sum / ai[i]!;
    }
  }
}

/**
 * What the envelope adds to the resistance between each pair of points in the
 * concrete, over the same pair with concrete everywhere, in the unit of ρ and
 * per 2π: multiply by 1/(2π) for K·m/W. `out[j][i]` is at point i for heat at j.
 */
export function envelopeAddition(shape: EnvelopeShape, points: readonly EnvelopePoint[], rhoConcrete: number, rhoEarth: number): number[][] {
  if (rhoConcrete === rhoEarth) return points.map(() => points.map(() => 0));
  const panels = panelsOf(shape);
  const contrast = (rhoEarth - rhoConcrete) / (rhoEarth + rhoConcrete);
  // The layer on a face: σ + (contrast/π)·(pull of the other panels and of the heat, out of the concrete) = 0.
  const c = contrast / Math.PI;
  const a = panels.map((at) => Float64Array.from(panels, (from) => c * (gradient(from, at.x, at.y, at.nx, at.ny) - gradient(from, at.x, -at.y, at.nx, -at.ny))));
  panels.forEach((_, i) => (a[i]![i]! += 1));
  const pull = (dx: number, dy: number, nx: number, ny: number) => -(dx * nx + dy * ny) / (dx * dx + dy * dy);
  const b = panels.map((at) => Float64Array.from(points, (point) =>
    -c * rhoConcrete * (pull(at.x - point.xIn, at.y - point.depthIn, at.nx, at.ny) - pull(at.x - point.xIn, at.y + point.depthIn, at.nx, at.ny))));
  solve(a, b);
  return points.map((_, j) => points.map((point) =>
    panels.reduce((sum, panel, k) => sum + b[k]![j]! * (potential(panel, point.xIn, point.depthIn) - potential(panel, point.xIn, -point.depthIn)), 0)));
}
