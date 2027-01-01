// SPDX-License-Identifier: GPL-3.0-only
/**
 * Steady-state solver for both methods. Modes A–D and steady-state emergency.
 * Core spec section 5. Dielectric loss is counted for shielded cable.
 *
 * The iteration is a damped fixed-point loop on conductor temperature and
 * current. Mode A wraps that loop in a scale-factor search.
 *
 * Result types live in report.ts, bank preparation in prepare.ts, conductor
 * and shield loss in losses.ts, the thermal field in heat.ts, and the
 * fixed-point loop in relax.ts.
 */

import { sourceHeats, type ThermalField } from "./heat.ts";
import { STEEL_CONDUIT_EXTRAPOLATED } from "./pipe.ts";
import { DEFAULT_MAX_ITERATIONS, DEFAULT_TIME_CAP_MS } from "./limits.ts";
import { IEC_ASSUMPTIONS, IEC_LABEL } from "./iec.ts";
import { IDLE_CURRENT_A, prepare, structuralIssues, type Prepared, type WorkConductor } from "./prepare.ts";
import { applySplits, parallelSplits, type Split } from "./losses.ts";
import { UNEVEN_SHARE } from "./parallel.ts";
import { AMP_TOL_A, safeRelax, type RelaxControl, type RelaxResult } from "./relax.ts";
import {
  inputHash,
  type B8Report,
  type BankSolveReport,
  type CircuitReport,
  type ConductorReport,
  type ConduitReport,
  type QuantityFlags,
  type RatingReport,
} from "./report.ts";
import { b8Factor, standingVoltageV } from "./shield.ts";
import {
  AIR_GAP_RANGE_SOURCE,
  GAP_FIT_DROP_HIGH_C,
  GAP_FIT_DROP_LOW_C,
  GAP_FIT_MIN_DIAMETER_IN,
  lossFactorFromLoadFactor,
} from "./thermal.ts";
import type { Issue, NormalizedBank, NormalizedCircuit, RatingKind } from "./types.ts";
import { M_PER_FT, M_PER_IN, thermalQuantity } from "./units.ts";

export { inputHash };
export type {
  B8Report,
  BankSolveReport,
  CircuitReport,
  ConductorReport,
  ConduitReport,
  MutualContribution,
  QuantityFlags,
  RatingReport,
} from "./report.ts";

export interface SolveProgress {
  rating: RatingKind;
  iteration: number;
  residualC: number;
  residualA: number;
  elapsedMs: number;
}

export interface SolveOptions {
  b8Comparison?: boolean;
  maxIterations?: number;
  timeCapMs?: number;
  onProgress?: (progress: SolveProgress) => void;
  shouldCancel?: () => boolean;
}

interface SolveRuntime {
  started: number;
  deadline: number;
  maxIterations: number;
  rating: RatingKind;
  iterationBase: number;
  onProgress?: (progress: SolveProgress) => void;
  shouldCancel?: () => boolean;
}

/** How a method is named wherever it gives a result. */
function named(bank: NormalizedBank): Pick<BankSolveReport, "method" | "methodLabel" | "verified"> {
  return bank.method === "iec-style"
    ? { method: "iec-style", methodLabel: IEC_LABEL, verified: false }
    : { method: "neher-mcgrath", methodLabel: "Neher-McGrath", verified: true };
}

function neherAssumptions(bank: NormalizedBank): string[] {
  return [
    "Neher-McGrath is the method. The IEC-style method is not run.",
    "Thermal-ohm-foot formulas use the rounded factor 0.012, not ln(10)/(2π·30.48) = 0.012023.",
    bank.envelope && bank.installation !== "duct-bank"
      ? "Mutual heating uses the earth thermal resistivity in the image term (Core equation 3)."
      : "Mutual heating uses the concrete thermal resistivity in the image term (Core equation 3), with the same Gb correction for the concrete envelope as the self external path. Without an envelope it uses the earth thermal resistivity.",
    "For a loss factor below 1, mutual heating keeps peak loss on the part of the image path inside the fictitious diameter and applies μ only beyond it.",
    "Gap mean temperature is the average of the cable-surface temperature and the inner duct-wall temperature, updated each iteration.",
    "Conductors that share a conduit are one external heat source at the conduit center. Offsets inside the conduit are not given their own images.",
  ];
}

export function solveBank(bank: NormalizedBank, options?: SolveOptions): BankSolveReport {
  const baseWarnings: Issue[] = [];
  const assumptions: string[] = [
    bank.circuits.some((circuit) => circuit.dielectricWPerM > 0)
      ? "Dielectric loss is steady heat, so the earth outside the cable carries it at a loss factor of 1."
      : "Dielectric loss is zero (Wd = 0).",
    ...(bank.method === "iec-style" ? IEC_ASSUMPTIONS : neherAssumptions(bank)),
  ];

  const structural = structuralIssues(bank);
  if (structural.errors.length > 0) {
    return {
      ok: false,
      final: false,
      ...named(bank),
      solveMode: bank.solveMode,
      units: "si",
      inputHash: inputHash(bank),
      warnings: structural.warnings,
      errors: structural.errors,
      assumptions,
      normal: null,
      emergency: null,
    };
  }
  baseWarnings.push(...structural.warnings);

  let prepared: Prepared;
  try {
    prepared = prepare(bank, "normal");
  } catch (err) {
    return {
      ok: false,
      final: false,
      ...named(bank),
      solveMode: bank.solveMode,
      units: "si",
      inputHash: inputHash(bank),
      warnings: baseWarnings,
      errors: [{ code: "PREPARE", message: err instanceof Error ? err.message : String(err) }],
      assumptions,
      normal: null,
      emergency: null,
    };
  }
  prepared.warnings.push(...baseWarnings);
  prepared.assumptions.push(...assumptions);

  const runtime = makeRuntime(options, "normal");
  const normal = solvePrepared(prepared, bank, "normal", options?.b8Comparison !== false, runtime);
  runtime.rating = "emergency";
  runtime.iterationBase = 0;
  runtime.deadline = Date.now() + (options?.timeCapMs ?? DEFAULT_TIME_CAP_MS);
  const emergency = solveEmergency(bank, normal, prepared, options?.b8Comparison !== false, runtime);

  const ok = normal.ok && (emergency == null || emergency.ok);
  const final = normal.final && (emergency == null || emergency.final);
  return {
    ok,
    final,
    ...named(bank),
    solveMode: bank.solveMode,
    units: "si",
    inputHash: inputHash(bank),
    warnings: dedupeIssues([...normal.warnings, ...(emergency?.warnings ?? [])]),
    errors: dedupeIssues([...normal.errors, ...(emergency?.errors ?? [])]),
    assumptions: normal.assumptions,
    normal,
    emergency,
  };
}

function makeRuntime(options: SolveOptions | undefined, rating: RatingKind): SolveRuntime {
  return {
    started: Date.now(),
    deadline: Date.now() + (options?.timeCapMs ?? DEFAULT_TIME_CAP_MS),
    maxIterations: options?.maxIterations ?? DEFAULT_MAX_ITERATIONS,
    rating,
    iterationBase: 0,
    onProgress: options?.onProgress,
    shouldCancel: options?.shouldCancel,
  };
}

function relaxControl(runtime: SolveRuntime): RelaxControl {
  return {
    deadlineMs: runtime.deadline,
    maxIterations: runtime.maxIterations,
    shouldCancel: runtime.shouldCancel,
    onIteration: (progress) => {
      runtime.onProgress?.({
        rating: runtime.rating,
        iteration: runtime.iterationBase + progress.iterations,
        residualC: progress.residualC,
        residualA: progress.residualA,
        elapsedMs: Date.now() - runtime.started,
      });
    },
  };
}

function runRelax(prep: Prepared, runtime: SolveRuntime): RelaxResult {
  const relaxed = safeRelax(prep, relaxControl(runtime));
  runtime.iterationBase += relaxed.iterations;
  return relaxed;
}

function solveEmergency(
  bank: NormalizedBank,
  normal: RatingReport,
  normalPrepared: Prepared,
  b8Comparison: boolean,
  runtime: SolveRuntime,
): RatingReport | null {
  const anyLimit = bank.conductors.some((c) => c.kind !== "ground" && c.tempEmergC != null);
  if (!anyLimit) {
    return null;
  }
  if (!normal.final) {
    return {
      ...emptyRating(bank, "emergency"),
      ok: false,
      errors: [
        {
          code: "EMERGENCY_SKIPPED",
          message: "Emergency rating was not run because the normal rating did not converge.",
        },
      ],
    };
  }
  const prepared = prepare(bank, "emergency");
  prepared.assumptions = [...normalPrepared.assumptions];
  prepared.warnings.push(...normalPrepared.warnings);
  // Hold conductors with no emergency limit at their normal current.
  for (const [id, work] of prepared.conductors) {
    if (work.emergencyNa) {
      const reported = normal.conductors.find((c) => c.id === id);
      // The split is solved again from an equal share.
      const circuit = work.src.kind === "phase" ? normal.circuits.find((c) => c.id === work.src.circuitId) : undefined;
      work.currentA = circuit?.currentA ?? reported?.currentA ?? 0;
      work.currentUnknown = false;
      work.tempUnknown = true;
      work.limitC = null;
    }
  }
  prepared.scaled = bank.solveMode === "A" && [...prepared.conductors.values()].some((c) => !c.emergencyNa && c.tempUnknown && bank.circuits.find((x) => x.id === c.src.circuitId)?.role === "solve-for");
  prepared.assumptions.push(
    "Conductors with no emergency temperature are held at their normal-run current during the emergency solve and reported as n/a. Steady-state emergency only.",
  );
  return solvePrepared(prepared, bank, "emergency", b8Comparison, runtime);
}

function emptyRating(bank: NormalizedBank, rating: RatingKind): RatingReport {
  return {
    ok: false,
    final: false,
    rating,
    ...named(bank),
    solveMode: bank.solveMode,
    iterations: 0,
    residualC: 0,
    residualA: 0,
    converged: false,
    uniformScaleA: null,
    limiting: [],
    warnings: [],
    errors: [],
    assumptions: [],
    exampleData: [],
    geometry: {
      geometricFactorGb: null,
      equivalentRadiusM: null,
      fictitiousDiameterM: 0,
      diffusivityIn2PerHour: 0,
      diffusivityMode: bank.diffusivity.mode,
      depthToCenterM: null,
    },
    conduits: [],
    conductors: [],
    circuits: [],
  };
}

function noteAirGapValidity(prep: Prepared, fields: Map<string, ThermalField>): void {
  for (const [id, conduit] of prep.conduits) {
    if (conduit.directBuried || !(conduit.odIn > 0)) continue;
    const field = fields.get(id);
    if (!field || !(field.rgap > 0)) continue;
    const diameterLow = field.equivalentDiameterIn > 0 && field.equivalentDiameterIn < GAP_FIT_MIN_DIAMETER_IN;
    const drop = field.qGap * field.rgap;
    const dropFar = field.qGap > 1e-6 && (drop < GAP_FIT_DROP_LOW_C || drop > GAP_FIT_DROP_HIGH_C);
    if (!diameterLow && !dropFar) continue;
    const where = `Conduit ${id} at x ${conduit.xIn.toFixed(1)} in, depth ${conduit.depthIn.toFixed(1)} in`;
    const reasons: string[] = [];
    if (diameterLow) reasons.push(`equivalent diameter ${field.equivalentDiameterIn.toFixed(2)} in is under 1 in`);
    if (dropFar) reasons.push(`cable-to-duct drop ${drop.toFixed(1)} °C is far from 20 °C`);
    prep.warnings.push({
      code: "AIR_GAP_RANGE",
      path: id,
      message: `${where}: ${reasons.join("; ")}. The ${prep.iec ? "IEC-style" : "Neher-McGrath"} air-gap correlation was fitted for equivalent diameters of about 1–4 in and a cable-to-duct drop near 20 °C. The gap formula is unchanged. ${AIR_GAP_RANGE_SOURCE}.`,
    });
  }
}

function nonConvergence(prep: Prepared, bank: NormalizedBank, rating: RatingKind, relaxed: RelaxResult): RatingReport {
  return finish(prep, bank, rating, null, relaxed, null);
}

/** Splits that move less than this from one pass to the next are settled. */
const SPLIT_TOL = 1e-4;
const SPLIT_PASSES = 60;

/**
 * Parallel cables in separate conduits do not share equally. The split needs the currents
 * of every circuit and the currents need the split, so the two are solved in turn.
 */
function solvePrepared(prep: Prepared, bank: NormalizedBank, rating: RatingKind, b8Comparison: boolean, runtime: SolveRuntime): RatingReport {
  let splits = prep.errors.length > 0 ? new Map<string, Split>() : parallelSplits(prep);
  if (splits.size === 0) return solveAtSplits(prep, bank, rating, b8Comparison, runtime);
  const before = prep.warnings.length;
  for (let pass = 1; ; pass++) {
    applySplits(prep, splits);
    prep.warnings.length = before;
    const report = solveAtSplits(prep, bank, rating, b8Comparison, runtime);
    if (!report.final) return report;
    const next = parallelSplits(prep);
    const moved = Math.max(...[...next].map(([id, item]) => Math.abs(item.split - splits.get(id)!.split)));
    if (moved < SPLIT_TOL) {
      if (rating === "normal") noteSplits(prep);
      return report;
    }
    if (pass === SPLIT_PASSES) {
      prep.errors.push({ code: "NON_CONVERGENCE", message: "The split of the current between parallel cables did not settle. Not a final result." });
      return { ...report, ok: false, final: false, converged: false };
    }
    splits = next;
  }
}

/** What the split is, for the report. A warning when it is large enough to act on. */
function noteSplits(prep: Prepared): void {
  prep.assumptions.push(
    "Parallel cables in separate conduits share the current by their resistance and by where they are drawn (Anders, section 8.3.5.9). The other circuits are counted, in step with the same phase. Parallel cables in one conduit share equally. All are taken as the same length, joined at both ends.",
  );
  for (const circuit of prep.circuits.values()) {
    const cables = circuit.phaseIds.map((id) => prep.conductors.get(id)!);
    const high = cables.reduce((best, work) => (work.split > best.split + 1e-6 ? work : best));
    const low = cables.reduce((best, work) => (work.split < best.split - 1e-6 ? work : best));
    if (!(high.split > UNEVEN_SHARE)) continue;
    const says = (work: WorkConductor) => `phase ${work.src.phase} in ${work.src.conduitId} carries ${Math.round(work.split * 100)}%`;
    prep.warnings.push({
      code: "PARALLEL_UNEVEN",
      message: `Circuit ${circuit.src.id}: its parallel cables do not share the current equally. Of an equal share, ${says(high)} and ${says(low)}. The results count this. A complete set in each conduit (One set per conduit) shares it more evenly.`,
      path: circuit.src.id,
    });
  }
}

function solveAtSplits(prep: Prepared, bank: NormalizedBank, rating: RatingKind, b8Comparison: boolean, runtime: SolveRuntime): RatingReport {
  if (prep.errors.length > 0) {
    return finish(prep, bank, rating, null, {
      iterations: 0,
      residualC: 0,
      residualA: 0,
      converged: false,
      canceled: false,
      snap: new Map(),
      fields: new Map(),
      mutuals: new Map(),
    }, null);
  }
  if (!prep.scaled) {
    const relaxed = runRelax(prep, runtime);
    if (!relaxed.converged) return nonConvergence(prep, bank, rating, relaxed);
    const noshield = b8Comparison ? solveIgnoringShield(prep, bank, rating, runtime) : null;
    return finish(prep, bank, rating, null, relaxed, noshield);
  }
  // Mode A: bracket the uniform scale on temperature margin, starting low.
  // Doubling from a large seed (the old 100 A start) runs small conductors
  // past the point where no steady temperature exists.
  const scaledIds = prep.order.filter((id) => {
    const work = prep.conductors.get(id)!;
    const role = prep.circuits.get(work.src.circuitId)!.src.role;
    return role === "solve-for" && work.src.kind === "phase" && work.tempUnknown && !work.emergencyNa;
  });
  const applyScale = (scale: number) => {
    for (const id of scaledIds) {
      const work = prep.conductors.get(id)!;
      work.currentA = scale * work.share * work.split;
    }
  };
  const overLimit = (): { fixedCurrent: string[]; fixedTemp: string[]; scaled: string[] } => {
    const fixedCurrent: string[] = [];
    const fixedTemp: string[] = [];
    const scaled: string[] = [];
    for (const id of prep.order) {
      const work = prep.conductors.get(id)!;
      if (work.limitC == null) continue;
      const role = prep.circuits.get(work.src.circuitId)!.src.role;
      if (work.tempC > work.limitC + 0.02) {
        if (role === "fixed-current") fixedCurrent.push(id);
        else if (role === "solve-for" && !work.emergencyNa) scaled.push(id);
      }
      if (work.currentUnknown && work.currentA <= AMP_TOL_A && work.limitC != null) {
        // Held at the setpoint only if current stayed positive. A zero current
        // means neighbors already heat it to the setpoint.
        const snapT = work.tempC;
        if (role === "fixed-temperature" && snapT >= (prep.circuits.get(work.src.circuitId)!.src.temperatureC ?? snapT) - 0.05 && work.currentA <= AMP_TOL_A) {
          fixedTemp.push(id);
        }
      }
    }
    return { fixedCurrent, fixedTemp, scaled };
  };

  applyScale(0);
  let relaxed = runRelax(prep, runtime);
  if (!relaxed.converged) return nonConvergence(prep, bank, rating, relaxed);
  const atZero = overLimit();
  if (atZero.fixedCurrent.length > 0) {
    prep.errors.push({
      code: "FIXED_CURRENT_OVER_LIMIT",
      message: fixedCurrentBlockingMessage(prep, atZero.fixedCurrent),
    });
    return finish(prep, bank, rating, null, relaxed, null);
  }

  const acceptable = (): boolean => {
    if (!relaxed.converged) return false;
    const over = overLimit();
    return over.fixedCurrent.length === 0 && over.scaled.length === 0 && over.fixedTemp.length === 0;
  };
  // Physical ceiling. A trial past the steady-state limit does not converge;
  // that trial becomes the upper bracket instead of being doubled further.
  const SCALE_CAP_A = 20000;
  let lo = 0;
  let hi = 1;
  // A trial that neither settled nor ran away says nothing about the limit.
  let unsettled: RelaxResult | null = null;
  const settledOrOver = () => (relaxed.converged || relaxed.runaway ? null : relaxed);
  applyScale(hi);
  relaxed = runRelax(prep, runtime);
  unsettled = settledOrOver();
  let guard = 0;
  while (acceptable() && hi < SCALE_CAP_A && guard < 24) {
    lo = hi;
    hi = Math.min(SCALE_CAP_A, hi * 2);
    guard += 1;
    if (hi === lo) break;
    applyScale(hi);
    relaxed = runRelax(prep, runtime);
    unsettled = settledOrOver();
  }
  if (acceptable() && hi >= SCALE_CAP_A) {
    prep.errors.push({
      code: "NON_CONVERGENCE",
      message: "Uniform ampacity stayed under the temperature limit up to 20000 A. Not a final result.",
    });
    return finish(prep, bank, rating, null, relaxed, null);
  }
  for (let i = 0; i < 60 && hi - lo > AMP_TOL_A / 2; i++) {
    const mid = 0.5 * (lo + hi);
    applyScale(mid);
    relaxed = runRelax(prep, runtime);
    if (acceptable()) lo = mid;
    else {
      hi = mid;
      unsettled = settledOrOver();
    }
  }
  applyScale(lo);
  const best = runRelax(prep, runtime);
  if (!best.converged) return nonConvergence(prep, bank, rating, best);
  relaxed = best;
  const limitingNow = conductorsAtLimit(prep, best);
  // The search stopped under such a trial, and nothing is at its limit: this is not the rating.
  if (unsettled && Object.values(limitingNow).every((ids) => ids.length === 0)) return nonConvergence(prep, bank, rating, unsettled);
  for (const id of limitingNow.fixedCurrent) {
    const work = prep.conductors.get(id)!;
    prep.warnings.push({
      code: "LIMITED_BY_FIXED_CURRENT",
      message: `Limited by fixed-current circuit ${work.src.circuitId} at ${(work.currentA / work.split).toFixed(1)} A; the uniform ampacity is set by a fixed load, not by the scaled circuits.`,
      path: work.src.circuitId,
    });
  }
  for (const id of limitingNow.fixedTemp) {
    const work = prep.conductors.get(id)!;
    prep.warnings.push({
      code: "FIXED_TEMPERATURE_FLOOR",
      message: `Circuit ${work.src.circuitId} reaches its entered temperature at 0 A from the other circuits. The last valid scale factor is reported.`,
      path: work.src.circuitId,
    });
  }
  const noshield = b8Comparison ? solveIgnoringShield(prep, bank, rating, runtime) : null;
  return finish(prep, bank, rating, lo, best, noshield);
}

function conductorsAtLimit(prep: Prepared, state: RelaxResult): { fixedCurrent: string[]; fixedTemp: string[]; scaled: string[] } {
  const fixedCurrent: string[] = [];
  const fixedTemp: string[] = [];
  const scaled: string[] = [];
  for (const id of prep.order) {
    const work = prep.conductors.get(id)!;
    if (work.limitC == null) continue;
    const role = prep.circuits.get(work.src.circuitId)!.src.role;
    const at = work.tempC >= work.limitC - 0.05;
    if (!at) continue;
    if (role === "fixed-current") fixedCurrent.push(id);
    else if (role === "fixed-temperature") fixedTemp.push(id);
    else scaled.push(id);
  }
  void state;
  return { fixedCurrent, fixedTemp, scaled };
}

function fixedCurrentBlockingMessage(prep: Prepared, ids: string[]): string {
  return ids.map((id) => {
    const work = prep.conductors.get(id)!;
    return `Fixed-current circuit ${work.src.circuitId} is already over its limit at ${(work.currentA / work.split).toFixed(1)} A (${work.tempC.toFixed(2)} °C, limit ${work.limitC} °C) with the scaled circuits at 0 A. No uniform ampacity is reported.`;
  }).join(" ");
}

function solveIgnoringShield(prep: Prepared, bank: NormalizedBank, rating: RatingKind, runtime: SolveRuntime): Map<string, number> | null {
  const shielded = prep.order.some((id) => prep.conductors.get(id)!.src.shield && prep.circuits.get(prep.conductors.get(id)!.src.circuitId)!.src.bonding === "both-ends");
  if (!shielded) return null;
  // A second independent prepare keeps the full-method state intact.
  const copy = prepare(bank, rating);
  applySplits(copy, new Map([...prep.conductors].map(([id, work]) => [id, { split: work.split, angleDeg: work.angleDeg }])));
  // Second solve with shields removed, so B.8 can multiply that ampacity by I2/I1.
  for (const work of copy.conductors.values()) {
    work.src = { ...work.src, shield: null };
  }
  if (copy.scaled) {
    const scaledIds = copy.order.filter((id) => {
      const work = copy.conductors.get(id)!;
      return copy.circuits.get(work.src.circuitId)!.src.role === "solve-for" && work.src.kind === "phase" && work.tempUnknown;
    });
    let lo = 0;
    let hi = 1;
    const apply = (scale: number) => {
      for (const id of scaledIds) copy.conductors.get(id)!.currentA = scale * copy.conductors.get(id)!.share * copy.conductors.get(id)!.split;
    };
    const hits = () => copy.order.some((id) => {
      const work = copy.conductors.get(id)!;
      return work.limitC != null && work.tempC > work.limitC + 0.02;
    });
    apply(0);
    runRelax(copy, runtime);
    let guard = 0;
    while (guard < 24 && hi < 20000 && !hits()) {
      lo = hi;
      hi = Math.min(20000, hi * 2);
      guard += 1;
      if (hi === lo) break;
      apply(hi);
      runRelax(copy, runtime);
    }
    for (let i = 0; i < 30 && hi - lo > 0.01; i++) {
      const mid = 0.5 * (lo + hi);
      apply(mid);
      runRelax(copy, runtime);
      if (hits()) hi = mid;
      else lo = mid;
    }
    apply(lo);
    runRelax(copy, runtime);
  } else {
    runRelax(copy, runtime);
  }
  const currents = new Map<string, number>();
  for (const id of copy.order) currents.set(id, copy.conductors.get(id)!.currentA);
  return currents;
}

function finish(
  prep: Prepared,
  bank: NormalizedBank,
  rating: RatingKind,
  scale: number | null,
  relaxed: RelaxResult,
  noshieldCurrents: Map<string, number> | null,
): RatingReport {
  const exampleData: QuantityFlags[] = bank.circuits.filter((circuit) => circuit.dielectricListed).map((circuit) => ({
    quantity: "dielectricLoss",
    where: circuit.id,
    label: "EXAMPLE DATA",
    reason: `Listed values for the insulation material, not from the cable's sheet: ${circuit.dielectricListed}. Reset them under Cable values to take the cited ones, or enter the maker's there.`,
  }));
  const conductors: ConductorReport[] = [];
  for (const id of prep.order) {
    const work = prep.conductors.get(id)!;
    const reached = relaxed.snap.get(id);
    // The stand-in for 0 A makes the shield ratios meaningless, so they are left out.
    const idle = work.currentA <= IDLE_CURRENT_A;
    const snap = reached && idle ? { ...reached, ysc: 0, ys: 0, yse: 0 } : reached;
    const field = relaxed.fields.get(work.src.conduitId);
    const mutual = relaxed.mutuals.get(work.src.conduitId);
    const circuit = prep.circuits.get(work.src.circuitId)!;
    if (!snap || !field) continue;
    const nHeat = Math.max(1, prep.conduits.get(work.src.conduitId)!.phaseCount);
    const qs = (1 + snap.yc + snap.ys) / (1 + snap.yc);
    const qe = (1 + snap.yc + snap.ys + snap.yp) / (1 + snap.yc);
    const pipe = prep.conduits.get(work.src.conduitId)!;
    if (pipe.src.magnetic && !pipe.directBuried && !exampleData.some((flag) => flag.quantity === "steelConduitLoss" && flag.where === pipe.src.id)) {
      exampleData.push({
        quantity: "steelConduitLoss",
        where: pipe.src.id,
        label: "EXAMPLE DATA",
        reason: STEEL_CONDUIT_EXTRAPOLATED,
      });
    }
    let b8: B8Report | null = null;
    if (work.src.shield && snap.xm) {
      const applies = circuit.src.bonding === "both-ends";
      const factor = b8Factor(snap.yc, applies ? snap.ysc : 0, circuit.src.bonding);
      const bare = noshieldCurrents?.get(id) ?? null;
      const corrected = bare == null ? null : bare * factor;
      b8 = {
        applies,
        geometry: snap.b8Geometry,
        approximate: snap.geometryApproximate,
        xmMicroOhmPerFt: snap.xm.microOhmPerFt,
        xmOhmPerM: snap.xm.ohmPerM,
        ysc: applies ? snap.yscClosed : 0,
        factor,
        correctedCurrentA: corrected,
        fullLessConservativeThanB8: corrected != null && work.currentA > corrected * 1.02,
        note: snap.geometryNote,
      };
    }
    let standing: number | null = null;
    let standingNote: string | null = null;
    if (work.src.shield && snap.xm && (circuit.src.bonding === "single-point" || circuit.src.bonding === "cross-bonded")) {
      if (circuit.src.runLengthM == null) {
        standingNote = "enter run length";
      } else {
        const length = circuit.src.bonding === "cross-bonded" ? circuit.src.runLengthM : circuit.src.runLengthM;
        standing = standingVoltageV(work.currentA, snap.xm.ohmPerM, length);
        standingNote = circuit.src.bonding === "cross-bonded" ? "Per minor section, using the entered section length." : null;
      }
    }
    const limit = work.limitC;
    conductors.push({
      id,
      circuitId: work.src.circuitId,
      conduitId: work.src.conduitId,
      kind: work.src.kind,
      phase: work.src.phase,
      currentA: idle ? 0 : work.currentA,
      temperatureC: work.tempC,
      limitC: limit,
      overLimit: limit != null && work.tempC > limit + 0.05,
      rdcOhmPerM: snap.rdcOhmPerFt / M_PER_FT,
      racOhmPerM: snap.racOhmPerFt / M_PER_FT,
      rdcMicroOhmPerFt: snap.rdcOhmPerFt * 1e6,
      racMicroOhmPerFt: snap.racOhmPerFt * 1e6,
      ycs: snap.ycs,
      ycp: snap.ycp,
      yc: snap.yc,
      ysc: snap.ysc,
      yse: snap.yse,
      ys: snap.ys,
      yp: snap.yp,
      qs,
      qe,
      proximityApproximate: snap.proximityApproximate,
      losses: {
        conductorWPerFt: snap.wCond,
        shieldWPerFt: snap.wShield,
        pipeWPerFt: snap.wPipe,
        conductorWPerM: snap.wCond / M_PER_FT,
        shieldWPerM: snap.wShield / M_PER_FT,
        ...(snap.wDielectric > 0 ? { dielectricWPerFt: snap.wDielectric, dielectricWPerM: snap.wDielectric / M_PER_FT } : {}),
      },
      thermal: {
        ri: thermalQuantity(snap.ri),
        rj: thermalQuantity(snap.rj),
        rsd: thermalQuantity(field.rgap * nHeat),
        rd: thermalQuantity(field.rduct * nHeat),
        re: thermalQuantity(field.rearth * nHeat),
        geometricFactorG: snap.geometricFactorG,
        fillerGeometricFactorG2: pipe.fillerG2,
        coreAssembly: pipe.coreAssembly,
        rFiller: thermalQuantity(field.rFiller * nHeat),
        rJacketOverall: thermalQuantity(field.rJacketLayer * nHeat),
        rgapTotal: thermalQuantity(field.rgap),
        rductTotal: thermalQuantity(field.rduct),
        rearthTotal: thermalQuantity(field.rearth),
      },
      temperatures: {
        conductorC: work.tempC,
        cableSurfaceC: snap.surfaceC,
        shieldC: work.src.shield ? snap.shieldC : null,
        gapMeanC: prep.conduits.get(work.src.conduitId)!.tmC,
      },
      mutualDeltaTC: mutual?.total ?? 0,
      mutual: mutual?.parts ?? [],
      b8,
      standingVoltageV: standing,
      standingVoltageNote: standingNote,
    });
  }

  const limiting = conductors
    .filter((c) => c.limitC != null && c.temperatureC != null && c.temperatureC >= c.limitC - 0.05)
    .map((c) => ({
      conductorId: c.id,
      circuitId: c.circuitId,
      temperatureC: c.temperatureC ?? 0,
      limitC: c.limitC ?? 0,
      kind: prep.circuits.get(c.circuitId)?.src.role ?? "",
    }));

  const circuits: CircuitReport[] = bank.circuits.map((circuit) => {
    const members = conductors.filter((c) => c.circuitId === circuit.id);
    // Same comparison and tie-break as main: strict < keeps the earlier conductor.
    // members follows prep.order, which is bank conductor order with grounds omitted.
    const hottest = members.reduce<ConductorReport | null>((best, c) => {
      if (c.temperatureC == null) return best;
      if (!best || (best.temperatureC ?? -Infinity) < c.temperatureC) return c;
      return best;
    }, null);
    const phase = members.find((c) => c.kind === "phase") ?? members[0];
    return {
      id: circuit.id,
      role: circuit.role,
      // One conductor's equal share, so that times the sets it is the phase current.
      currentA: phase?.currentA == null ? null : phase.currentA / (prep.conductors.get(phase.id)?.split ?? 1),
      temperatureC: hottest?.temperatureC ?? null,
      limitC: phase?.limitC ?? null,
      overLimit: hottest?.overLimit ?? false,
      loadFactor: circuit.loadFactor,
      lossFactor: prep.circuits.get(circuit.id)?.mu ?? lossFactorFromLoadFactor(circuit.loadFactor),
      bonding: circuit.bonding,
      limitingConductorId: hottest?.id ?? null,
      emergencyNotApplicable: rating === "emergency" && (phase ? prep.conductors.get(phase.id)?.emergencyNa === true : true),
    };
  });

  const conduitReports: ConduitReport[] = prep.conduitOrder.map((id) => {
    const conduit = prep.conduits.get(id)!;
    const field = relaxed.fields.get(id);
    const deIn = conduit.effectiveDiameterIn != null && conduit.effectiveDiameterIn > 0 ? conduit.effectiveDiameterIn : conduit.odIn;
    return {
      id,
      depthM: conduit.depthIn * M_PER_IN,
      directBuried: conduit.directBuried,
      effectiveDiameterM: deIn * M_PER_IN,
      gapMeanC: conduit.tmC,
      wallTempC: conduit.wallTempC,
      totalLossWPerFt: field?.qEarth ?? 0,
      totalLossWPerM: (field?.qEarth ?? 0) / M_PER_FT,
      cableCountForGap: conduit.gapCableCount,
      circumscribingCapped: field?.gapCapped ?? false,
    };
  });

  // A run that ran away has no temperatures to judge.
  if (Number.isFinite(relaxed.residualC)) noteAirGapValidity(prep, relaxed.fields);
  const final = relaxed.converged && prep.errors.length === 0;
  if (final) {
    for (const circuit of circuits) {
      if (!circuit.overLimit) continue;
      const at = `${rating === "emergency" ? "Emergency rating: c" : "C"}ircuit ${circuit.id} reaches ${circuit.temperatureC!.toFixed(1)} °C, over its ${circuit.limitC} °C limit`;
      prep.warnings.push({
        code: "OVER_LIMIT",
        message: (circuit.currentA ?? 0) > AMP_TOL_A ? `${at}, at ${circuit.currentA!.toFixed(1)} A.` : `${at}, at 0 A. The other circuits already heat it past its limit, so it has no ampacity here.`,
        path: circuit.id,
      });
    }
    for (const circuit of rating === "normal" ? circuits : []) {
      const src = bank.circuits.find((item) => item.id === circuit.id);
      const short = shortfallA(src, circuit.currentA);
      if (!src || short == null) continue;
      const total = circuit.currentA! * (src.sets ?? 1);
      const entered = bank.solveMode === "C" || src.role === "fixed-current";
      prep.warnings.push({
        code: "FEEDER_SHORT",
        message: entered
          ? `Circuit ${circuit.id} was run at ${total.toFixed(1)} A in all, not at its feeder amps of ${src.requiredA} A. Clear Current (A) to use the feeder amps, or run mode B to check them.`
          : `Circuit ${circuit.id} carries ${total.toFixed(1)} A in all, ${short.toFixed(1)} A short of its feeder amps of ${src.requiredA} A.`,
        path: circuit.id,
      });
    }
    const pushed = circuits.filter((circuit) => circuit.overLimit && bank.circuits.find((item) => item.id === circuit.id)?.role === "fixed-current").map((circuit) => circuit.id);
    if (bank.solveMode === "B" && rating === "normal" && pushed.length > 0 && bank.circuits.some((circuit) => circuit.role === "solve-for")) {
      prep.warnings.push({
        code: "MODE_B_FIXED_LOAD",
        message: `Solve mode B does not hold fixed loads (${pushed.join(", ")}) to their limits, so the ampacities found here cannot all be used together. Mode A also keeps the fixed loads within their limits.`,
      });
    }
  }
  if (relaxed.canceled && !prep.errors.some((issue) => issue.code === "CANCELED")) {
    prep.errors.push({
      code: "CANCELED",
      message: "The run was canceled. The last good results stay on screen, marked stale.",
    });
  } else if (!relaxed.converged && !prep.errors.some((issue) => issue.code === "NON_CONVERGENCE")) {
    const residualC = Number.isFinite(relaxed.residualC) ? relaxed.residualC.toFixed(4) : "not finite";
    const residualA = Number.isFinite(relaxed.residualA) ? relaxed.residualA.toFixed(4) : "not finite";
    const loads = bank.circuits.filter((circuit) => (circuit.currentA ?? 0) > 0 && (circuit.role === "fixed-current" || (bank.solveMode === "C" && circuit.role === "solve-for")));
    if (!Number.isFinite(relaxed.residualC) && loads.length > 0) {
      const list = loads.map((circuit) => `${circuit.id} ${neat(circuit.currentA!)} A${(circuit.sets ?? 1) > 1 ? `, which is ${neat(circuit.currentA! * circuit.sets!)} A for its ${circuit.sets} sets` : ""}`);
      prep.errors.push({
        code: "NON_CONVERGENCE",
        message: `The entered loads are too high for this bank: the cables would heat without end, so there is no temperature to give. Load in each conductor: ${list.join("; ")}. Current (A) is for one conductor, not for the whole feeder. Not a final result.`,
      });
    } else prep.errors.push({
      code: "NON_CONVERGENCE",
      message: `Stopped after ${relaxed.iterations} iterations (residual ${residualC} °C, ${residualA} A). ${worstPosition(prep)} Not a final result.`,
    });
  }
  if (prep.gb == null && prep.hasConcrete) {
    // already recorded
  }

  return {
    ok: final,
    final,
    rating,
    ...named(bank),
    solveMode: bank.solveMode,
    iterations: relaxed.iterations,
    residualC: relaxed.residualC,
    residualA: relaxed.residualA,
    converged: relaxed.converged,
    uniformScaleA: scale,
    limiting,
    warnings: prep.warnings,
    errors: prep.errors,
    assumptions: prep.assumptions,
    exampleData,
    geometry: {
      geometricFactorGb: prep.gb,
      equivalentRadiusM: prep.rbIn == null ? null : prep.rbIn * M_PER_IN,
      fictitiousDiameterM: prep.dxIn * M_PER_IN,
      diffusivityIn2PerHour: prep.alpha,
      diffusivityMode: prep.alphaMode,
      depthToCenterM: prep.depthToCenterIn == null ? null : prep.depthToCenterIn * M_PER_IN,
    },
    conduits: conduitReports,
    ...(prep.heatSources.length > 0 && final ? { heatSources: sourceHeats(prep, relaxed.fields).wPerFt.map((q, i) => ({ id: prep.heatSources[i]!.id, wattsPerM: q / M_PER_FT })) } : {}),
    conductors,
    circuits,
  };
}

/** How far the rating of all sets is under the feeder amps. Null when it is enough, or none are entered. */
export function shortfallA(circuit: NormalizedCircuit | undefined, currentA: number | null): number | null {
  if (circuit?.requiredA == null || currentA == null) return null;
  const short = circuit.requiredA - currentA * (circuit.sets ?? 1);
  return short > 0.05 ? short : null;
}

const neat = (value: number): string => String(Number(value.toFixed(1)));

function worstPosition(prep: Prepared): string {
  let worstId = "";
  let worstTemp = -Infinity;
  for (const id of prep.order) {
    const work = prep.conductors.get(id);
    if (!work || !Number.isFinite(work.tempC)) continue;
    if (work.tempC > worstTemp) {
      worstTemp = work.tempC;
      worstId = id;
    }
  }
  if (!worstId) return "The worst position could not be named.";
  const work = prep.conductors.get(worstId)!;
  return `Worst position: conductor ${worstId} in conduit ${work.src.conduitId} at ${worstTemp.toFixed(2)} °C.`;
}

function dedupeIssues(issues: Issue[]): Issue[] {
  const seen = new Set<string>();
  const out: Issue[] = [];
  for (const issue of issues) {
    const key = `${issue.code}|${issue.path ?? ""}|${issue.message}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(issue);
  }
  return out;
}
