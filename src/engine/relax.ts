// SPDX-License-Identifier: GPL-3.0-only
/**
 * Damped fixed-point loop on conductor temperature and current.
 */

import { fieldOf, mutualOhmFt, mutualRise, temperatureFrom, type MutualRise, type ThermalField } from "./heat.ts";
import { DEFAULT_MAX_ITERATIONS } from "./limits.ts";
import { evaluate, type Snapshot } from "./losses.ts";
import type { Prepared } from "./prepare.ts";

const TEMP_TOL_C = 0.001;
export const AMP_TOL_A = 0.001;
const DAMP = 0.45;

export interface RelaxControl {
  deadlineMs: number;
  maxIterations?: number;
  onIteration?: (progress: { iterations: number; residualC: number; residualA: number }) => void;
  shouldCancel?: () => boolean;
}

export interface RelaxResult {
  iterations: number;
  residualC: number;
  residualA: number;
  converged: boolean;
  cancelled: boolean;
  snap: Map<string, Snapshot>;
  fields: Map<string, ThermalField>;
  mutuals: Map<string, MutualRise>;
}

/** Coupled currents at frozen temperature and gap state. Returns I² for each unknown. */
function solveUnknownCurrents(prep: Prepared, snap: Map<string, Snapshot>, fields: Map<string, ThermalField>): Map<string, number> {
  const ids = prep.order.filter((id) => prep.conductors.get(id)!.currentUnknown);
  const index = new Map(ids.map((id, i) => [id, i]));
  const n = ids.length;
  const out = new Map<string, number>();
  if (n === 0) return out;
  const gapPerP = new Map<string, number>();
  const pipePerP = new Map<string, number>();
  for (const id of prep.order) {
    const s = snap.get(id)!;
    gapPerP.set(id, s.racOhmPerFt + s.rdcOhmPerFt * s.ys);
    pipePerP.set(id, s.rdcOhmPerFt * s.yp);
  }
  const coef = (iId: string, jId: string): number => {
    const iWork = prep.conductors.get(iId)!;
    const jWork = prep.conductors.get(jId)!;
    const jSnap = snap.get(jId)!;
    const field = fields.get(iWork.src.conduitId)!;
    const gapP = gapPerP.get(jId)!;
    const pipeP = pipePerP.get(jId)!;
    let c = 0;
    if (iId === jId) c += jSnap.racOhmPerFt * jSnap.ri + gapP * jSnap.rj;
    if (iWork.src.conduitId === jWork.src.conduitId) {
      c += gapP * (field.rgap + field.rduct + field.rFiller + field.rJacketLayer);
      c += (gapP + pipeP) * field.rearth;
    } else {
      c += (gapP + pipeP) * mutualOhmFt(prep, jWork.src.conduitId, iWork.src.conduitId);
    }
    return c;
  };
  const matrix = Array.from({ length: n }, () => new Array<number>(n).fill(0));
  const rhs = new Array<number>(n).fill(0);
  for (let i = 0; i < n; i++) {
    const iId = ids[i]!;
    const work = prep.conductors.get(iId)!;
    let b = work.tempC - prep.ambient - dielectricDrop(prep, snap, fields, iId);
    for (const jId of prep.order) {
      const c = coef(iId, jId);
      const column = index.get(jId);
      if (column != null) matrix[i]![column] += c;
      else b -= c * prep.conductors.get(jId)!.currentA ** 2;
    }
    rhs[i] = b;
  }
  const solved = linearSolve(matrix, rhs);
  for (let i = 0; i < n; i++) out.set(ids[i]!, Math.max(0, solved[i] ?? 0));
  return out;
}

/** Temperature already used by dielectric loss, which does not scale with I². */
function dielectricDrop(
  prep: Prepared,
  snap: Map<string, Snapshot>,
  fields: Map<string, ThermalField>,
  iId: string,
): number {
  const iWork = prep.conductors.get(iId)!;
  const iSnap = snap.get(iId)!;
  const field = fields.get(iWork.src.conduitId)!;
  const heats = prep.conduits.get(iWork.src.conduitId)!.heatIds;
  let wdDuct = 0;
  for (const hid of heats) wdDuct += snap.get(hid)?.wDielectric ?? 0;
  let drop = iSnap.wDielectric * (0.5 * iSnap.ri + iSnap.rj);
  drop += wdDuct * (field.rgap + field.rduct + field.rFiller + field.rJacketLayer + field.rearth);
  for (const otherId of prep.conduitOrder) {
    if (otherId === iWork.src.conduitId) continue;
    let wd = 0;
    for (const hid of prep.conduits.get(otherId)!.heatIds) wd += snap.get(hid)?.wDielectric ?? 0;
    if (wd === 0) continue;
    drop += wd * mutualOhmFt(prep, otherId, iWork.src.conduitId);
  }
  return drop;
}

function linearSolve(matrix: number[][], rhs: number[]): number[] {
  const n = rhs.length;
  const a = matrix.map((row, i) => [...row, rhs[i] ?? 0]);
  for (let col = 0; col < n; col++) {
    let pivot = col;
    for (let r = col + 1; r < n; r++) {
      if (Math.abs(a[r]![col]!) > Math.abs(a[pivot]![col]!)) pivot = r;
    }
    const swap = a[col]!;
    a[col] = a[pivot]!;
    a[pivot] = swap;
    const div = a[col]![col]!;
    if (Math.abs(div) < 1e-18) continue;
    for (let c = col; c <= n; c++) a[col]![c] = a[col]![c]! / div;
    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const factor = a[r]![col]!;
      if (factor === 0) continue;
      for (let c = col; c <= n; c++) a[r]![c] = a[r]![c]! - factor * a[col]![c]!;
    }
  }
  return a.map((row) => row[n] ?? 0);
}

function relax(prep: Prepared, control: RelaxControl): RelaxResult {
  const maxIterations = control.maxIterations ?? DEFAULT_MAX_ITERATIONS;
  let snap = evaluate(prep, false);
  let fields = fieldOf(prep, snap);
  let mutuals = mutualRise(prep, fields);
  let iterations = 0;
  let residualC = Infinity;
  let residualA = Infinity;
  let converged = false;
  let cancelled = false;
  let runaway = false;
  while (iterations < maxIterations && Date.now() < control.deadlineMs && !runaway) {
    if (control.shouldCancel?.()) {
      cancelled = true;
      break;
    }
    iterations += 1;
    snap = evaluate(prep, false);
    fields = fieldOf(prep, snap);
    mutuals = mutualRise(prep, fields);
    residualC = 0;
    residualA = 0;
    const solvedP = solveUnknownCurrents(prep, snap, fields);
    for (const [id, p] of solvedP) {
      const work = prep.conductors.get(id)!;
      const iNew = Math.sqrt(p);
      residualA = Math.max(residualA, Math.abs(iNew - work.currentA));
      // Full step: the currents are solved together. A short damp keeps the
      // gap-temperature feedback from stepping over the root.
      work.currentA = work.currentA + 0.7 * (iNew - work.currentA);
    }
    snap = evaluate(prep, false);
    fields = fieldOf(prep, snap);
    mutuals = mutualRise(prep, fields);
    for (const id of prep.order) {
      const work = prep.conductors.get(id)!;
      if (!work.tempUnknown) continue;
      const s = snap.get(id);
      if (!s) continue;
      const field = fields.get(work.src.conduitId)!;
      const mutual = mutuals.get(work.src.conduitId)?.total ?? 0;
      let othersGap = 0;
      let othersPipe = 0;
      for (const hid of prep.conduits.get(work.src.conduitId)!.heatIds) {
        if (hid === id) continue;
        const o = snap.get(hid);
        if (!o) continue;
        othersGap += o.wCond + o.wShield + o.wDielectric;
        othersPipe += o.wPipe;
      }
      const tNew = temperatureFrom(s, field, mutual, prep.ambient, othersGap, othersPipe);
      if (!Number.isFinite(tNew) || tNew > 1000) {
        residualC = Number.POSITIVE_INFINITY;
        work.tempC = Math.min(Number.isFinite(work.tempC) ? work.tempC : prep.ambient, 1000);
        runaway = true;
        break;
      }
      residualC = Math.max(residualC, Math.abs(tNew - work.tempC));
      work.tempC = work.tempC + DAMP * (tNew - work.tempC);
    }
    if (runaway) break;
    for (const [cid, conduit] of prep.conduits) {
      const heats = conduit.heatIds.filter((id) => prep.conductors.has(id));
      let surfaceSum = 0;
      let nSurf = 0;
      for (const hid of heats) {
        const s = snap.get(hid);
        if (!s) continue;
        surfaceSum += s.surfaceC;
        nSurf += 1;
      }
      const avgSurface = nSurf ? surfaceSum / nSurf : prep.ambient;
      const field = fields.get(cid)!;
      const tInner = avgSurface - field.qGap * field.rgap;
      const tmNew = 0.5 * (avgSurface + tInner);
      conduit.tmC = conduit.tmC + DAMP * (tmNew - conduit.tmC);
      // Mean of the inner and outer duct-wall faces. The through-wall drop
      // uses the heat that crosses from the cables. Loss generated in the
      // wall is not given its own rise; at the steel default that rise is
      // negligible next to the air gap. Reported only.
      const tWall = tInner - 0.5 * field.qGap * field.rduct;
      if (Number.isFinite(tWall)) {
        conduit.wallTempC = conduit.wallTempC + DAMP * (tWall - conduit.wallTempC);
      }
    }
    control.onIteration?.({ iterations, residualC, residualA });
    if (residualC < TEMP_TOL_C && residualA < AMP_TOL_A) {
      converged = true;
      break;
    }
  }
  snap = evaluate(prep, false);
  fields = fieldOf(prep, snap);
  mutuals = mutualRise(prep, fields);
  return { iterations, residualC, residualA, converged, cancelled, snap, fields, mutuals };
}

export function safeRelax(prep: Prepared, control: RelaxControl | number): RelaxResult {
  const opts: RelaxControl = typeof control === "number" ? { deadlineMs: control } : control;
  try {
    const result = relax(prep, opts);
    for (const work of prep.conductors.values()) {
      if (!Number.isFinite(work.tempC) || !Number.isFinite(work.currentA)) {
        return { ...result, converged: false, residualC: Number.POSITIVE_INFINITY };
      }
    }
    return result;
  } catch {
    return {
      iterations: 0,
      residualC: Number.POSITIVE_INFINITY,
      residualA: Number.POSITIVE_INFINITY,
      converged: false,
      cancelled: false,
      snap: new Map(),
      fields: new Map(),
      mutuals: new Map(),
    };
  }
}
