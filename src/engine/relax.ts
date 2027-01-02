// SPDX-License-Identifier: GPL-3.0-only
/**
 * Damped fixed-point loop on conductor temperature and current.
 */

import { fieldOf, mutualOhmFt, mutualRise, temperatureFrom, type MutualRise, type ThermalField, sourceHeats } from "./heat.ts";
import { DEFAULT_MAX_ITERATIONS } from "./limits.ts";
import { evaluate, type Snapshot } from "./losses.ts";
import { coreExcess, type Prepared } from "./prepare.ts";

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
  canceled: boolean;
  /** The temperatures ran away: no steady state at these currents. */
  runaway?: boolean;
  snap: Map<string, Snapshot>;
  fields: Map<string, ThermalField>;
  mutuals: Map<string, MutualRise>;
}

/** A circuit whose current is unknown. Each phase carries the same current, so it has one unknown. */
interface Unknown {
  circuitId: string;
  /** Conductors that can set the limit. One of them is held at its setpoint; the others are cooler. */
  candidates: string[];
  /** I² of each conductor as a multiple of the circuit's I². Parallel cables carry their split, a neutral its fraction. A neutral with entered amps does not change with them and is not here. */
  weights: Map<string, number>;
}

function unknownsOf(prep: Prepared): Unknown[] {
  const out: Unknown[] = [];
  for (const circuit of prep.circuits.values()) {
    const members = prep.order.filter((id) => prep.conductors.get(id)!.src.circuitId === circuit.src.id);
    const phases = members.filter((id) => prep.conductors.get(id)!.currentUnknown);
    if (phases.length === 0) continue;
    const neutrals = members.filter((id) => prep.conductors.get(id)!.src.kind === "neutral");
    out.push({
      circuitId: circuit.src.id,
      // The entered temperature of a fixed-temperature circuit is that of its phases.
      candidates: circuit.src.role === "solve-for" ? [...phases, ...neutrals] : phases,
      weights: new Map([...phases.map((id) => [id, prep.conductors.get(id)!.split ** 2] as const), ...(circuit.neutralA != null ? [] : neutrals.map((id) => [id, circuit.neutralFraction ** 2] as const))]),
    });
  }
  return out;
}

/** Coupled currents at frozen temperature and gap state. Returns I² for each unknown circuit. */
function solveUnknownCurrents(prep: Prepared, snap: Map<string, Snapshot>, fields: Map<string, ThermalField>, unknowns: Unknown[]): number[] {
  const n = unknowns.length;
  if (n === 0) return [];
  const column = new Map(unknowns.flatMap((item, i) => [...item.weights].map(([id, weight]) => [id, { i, weight }] as const)));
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
    const conduit = prep.conduits.get(iWork.src.conduitId)!;
    const gapP = gapPerP.get(jId)!;
    const pipeP = pipePerP.get(jId)!;
    let c = 0;
    if (iId === jId) c += jSnap.racOhmPerFt * jSnap.ri + gapP * jSnap.rj;
    if (iWork.src.conduitId === jWork.src.conduitId) {
      c += gapP * (field.rgap + field.rduct + field.rFiller + field.rJacketLayer);
      if (conduit.cores.size > 0) c += gapP * coreExcess(conduit, iId, jId);
      c += (gapP + pipeP) * field.rearth;
    } else {
      c += (gapP + pipeP) * mutualOhmFt(prep, jWork.src.conduitId, iWork.src.conduitId);
    }
    return c;
  };
  const extra = sourceDrops(prep, fields);
  const matrix = Array.from({ length: n }, () => new Array<number>(n).fill(0));
  const rhs = new Array<number>(n).fill(0);
  for (let i = 0; i < n; i++) {
    const iId = prep.holders.get(unknowns[i]!.circuitId)!;
    const work = prep.conductors.get(iId)!;
    let b = work.setpointC - prep.ambient - dielectricDrop(prep, snap, fields, iId) - extra(work.src.conduitId);
    for (const jId of prep.order) {
      const c = coef(iId, jId);
      const at = column.get(jId);
      if (at) matrix[i]![at.i] += c * at.weight;
      else b -= c * prep.conductors.get(jId)!.currentA ** 2;
    }
    rhs[i] = b;
  }
  // No circuit can carry less than 0 A. One that would need to is held at 0 A
  // and gives no heat, and the others are solved again without it.
  const off = new Set<number>();
  let x: number[] = [];
  for (let pass = 0; pass < 4 * n + 4; pass++) {
    x = linearSolve(
      matrix.map((row, i) => off.has(i) ? row.map((_, j) => (i === j ? 1 : 0)) : row.map((c, j) => (off.has(j) ? 0 : c))),
      rhs.map((b, i) => (off.has(i) ? 0 : b)),
    );
    let worst = -1;
    x.forEach((value, i) => { if (!off.has(i) && value < 0 && (worst < 0 || value < x[worst]!)) worst = i; });
    if (worst >= 0) { off.add(worst); continue; }
    const back = [...off].find((i) => rhs[i]! - matrix[i]!.reduce((sum, c, j) => sum + c * x[j]!, 0) > 1e-9);
    if (back == null) break;
    off.delete(back);
  }
  return x.map((value) => Math.max(0, value));
}

/** Temperature already used by outside heat sources, which the currents of this step do not change. */
function sourceDrops(prep: Prepared, fields: Map<string, ThermalField>): (conduitId: string) => number {
  if (prep.heatSources.length === 0) return () => 0;
  const sources = sourceHeats(prep, fields);
  return (conduitId) => sources.wPerFt.reduce((sum, q, i) => sum + q * sources.toConduit[i]!.get(conduitId)!, 0);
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
  const conduit = prep.conduits.get(iWork.src.conduitId)!;
  const heats = conduit.heatIds;
  let wdDuct = 0;
  for (const hid of heats) wdDuct += snap.get(hid)?.wDielectric ?? 0;
  let drop = iSnap.wDielectric * (0.5 * iSnap.ri + iSnap.rj);
  if (conduit.cores.has(iId)) for (const hid of heats) drop += coreExcess(conduit, iId, hid) * (snap.get(hid)?.wDielectric ?? 0);
  drop += wdDuct * (field.rgap + field.rduct + field.rFiller + field.rJacketLayer + field.rearthSteady);
  for (const otherId of prep.conduitOrder) {
    if (otherId === iWork.src.conduitId) continue;
    let wd = 0;
    for (const hid of prep.conduits.get(otherId)!.heatIds) wd += snap.get(hid)?.wDielectric ?? 0;
    if (wd === 0) continue;
    drop += wd * mutualOhmFt(prep, otherId, iWork.src.conduitId, true);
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

/** Temperature a conductor reaches with the present losses. */
function reachedC(prep: Prepared, id: string, snap: Map<string, Snapshot>, fields: Map<string, ThermalField>, mutuals: Map<string, MutualRise>): number {
  const conduitId = prep.conductors.get(id)!.src.conduitId;
  let othersGap = 0;
  let othersPipe = 0;
  const conduit = prep.conduits.get(conduitId)!;
  let uneven = 0;
  for (const hid of conduit.heatIds) {
    const o = snap.get(hid);
    if (!o) continue;
    if (conduit.cores.size > 0) uneven += coreExcess(conduit, id, hid) * (o.wCond + o.wShield + o.wDielectric);
    if (hid === id) continue;
    othersGap += o.wCond + o.wShield + o.wDielectric;
    othersPipe += o.wPipe;
  }
  return temperatureFrom(snap.get(id)!, fields.get(conduitId)!, mutuals.get(conduitId)?.total ?? 0, prep.ambient, othersGap, othersPipe) + uneven;
}

/** Phases this close to the limiting one, °C, are the same cable in the same place and are held with it. */
const ALIKE_C = 1e-6;

/** Another conductor must be this much hotter, °C, before it takes over as the limiting one. */
const TAKEOVER_C = 1e-4;

function relax(prep: Prepared, control: RelaxControl): RelaxResult {
  const maxIterations = control.maxIterations ?? DEFAULT_MAX_ITERATIONS;
  const unknowns = unknownsOf(prep);
  for (const item of unknowns) {
    if (!prep.holders.has(item.circuitId)) prep.holders.set(item.circuitId, item.candidates[0]!);
    const holder = prep.conductors.get(prep.holders.get(item.circuitId)!)!;
    holder.tempC = holder.setpointC;
  }
  let snap = evaluate(prep, false);
  let fields = fieldOf(prep, snap);
  let mutuals = mutualRise(prep, fields, false);
  let iterations = 0;
  let residualC = Infinity;
  let residualA = Infinity;
  let converged = false;
  let canceled = false;
  let runaway = false;
  while (iterations < maxIterations && Date.now() < control.deadlineMs && !runaway) {
    if (control.shouldCancel?.()) {
      canceled = true;
      break;
    }
    iterations += 1;
    snap = evaluate(prep, false);
    fields = fieldOf(prep, snap);
    mutuals = mutualRise(prep, fields, false);
    residualC = 0;
    residualA = 0;
    solveUnknownCurrents(prep, snap, fields, unknowns).forEach((p, i) => {
      const each = Math.sqrt(p);
      for (const id of unknowns[i]!.weights.keys()) {
        const work = prep.conductors.get(id)!;
        if (!work.currentUnknown) continue;
        const iNew = each * work.split;
        residualA = Math.max(residualA, Math.abs(iNew - work.currentA));
        // Full step: the currents are solved together. A short damp keeps the
        // gap-temperature feedback from stepping over the root.
        work.currentA = work.currentA + 0.7 * (iNew - work.currentA);
      }
    });
    snap = evaluate(prep, false);
    fields = fieldOf(prep, snap);
    mutuals = mutualRise(prep, fields, false);
    const held = new Set(prep.holders.values());
    const reached = new Map<string, number>();
    const reachedHolder = new Map([...prep.holders].map(([circuitId, id]) => [circuitId, reachedC(prep, id, snap, fields, mutuals)]));
    for (const id of prep.order) {
      const work = prep.conductors.get(id)!;
      if (!snap.has(id)) continue;
      const tNew = reachedC(prep, id, snap, fields, mutuals);
      reached.set(id, tNew);
      if (held.has(id)) continue;
      const holder = reachedHolder.get(work.src.circuitId);
      if (holder != null && work.currentUnknown && work.tempC === work.setpointC && Math.abs(tNew - holder) < ALIKE_C) continue;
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
    // The hottest conductor of a circuit sets its current.
    let changedHolder = false;
    for (const item of unknowns) {
      const now = prep.holders.get(item.circuitId)!;
      const over = (id: string) => reached.get(id)! - prep.conductors.get(id)!.setpointC;
      const hottest = item.candidates.reduce((best, id) => (over(id) > over(best) + TAKEOVER_C ? id : best), now);
      if (hottest === now) continue;
      prep.holders.set(item.circuitId, hottest);
      const work = prep.conductors.get(hottest)!;
      work.tempC = work.setpointC;
      changedHolder = true;
    }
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
    if (!changedHolder && residualC < TEMP_TOL_C && residualA < AMP_TOL_A) {
      converged = true;
      break;
    }
  }
  snap = evaluate(prep, false);
  fields = fieldOf(prep, snap);
  mutuals = mutualRise(prep, fields);
  // At 0 A a circuit can be hotter than its setpoint, because its neighbors heat it past that.
  for (const item of unknowns) {
    const work = prep.conductors.get(prep.holders.get(item.circuitId)!)!;
    if (work.currentA <= AMP_TOL_A) work.tempC = Math.max(work.tempC, reachedC(prep, work.src.id, snap, fields, mutuals));
  }
  return { iterations, residualC, residualA, converged, canceled, runaway, snap, fields, mutuals };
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
      canceled: false,
      snap: new Map(),
      fields: new Map(),
      mutuals: new Map(),
    };
  }
}
