// SPDX-License-Identifier: GPL-3.0-only
/**
 * Pre-run time estimate. Work grows faster than conduit count because mutual
 * heating is quadratic and the current solve is denser as cables are added.
 * Core spec section 11 asks for an estimate within about ×2 of the run.
 */

import { CONFIRM_ESTIMATE_MS, DEFAULT_TIME_CAP_MS } from "../engine/limits.ts";
import type { ModelSize } from "../engine/limits.ts";

export interface EstimateInput extends ModelSize {
  solveMode: string;
  emergency: boolean;
  timeCapMs?: number;
}

export interface RunEstimate {
  ms: number;
  label: string;
  needsConfirm: boolean;
  overCap: boolean;
}

/**
 * Milliseconds. Fitted to median Neher-McGrath times on this engine:
 * about 0.00062 · cables^2.5 for mode B, emergency about twice that.
 * Mode A is slower on small banks and similar on large ones.
 */
export function estimateRunMs(input: EstimateInput): number {
  const cables = Math.max(1, input.cables || input.conduits);
  const work = 0.00062 * cables ** 2.5;
  const emergency = input.emergency ? 2.05 : 1;
  const mode = input.solveMode === "A" ? (cables < 40 ? 4.5 : cables < 180 ? 2.2 : 1) : 1;
  const raw = 0.6 + work * emergency * mode;
  // Small banks finish in a few milliseconds; keep the estimate in that range.
  const floor = input.solveMode === "A" && cables < 40 ? 12 : cables <= 30 ? 8 : 1;
  return Math.max(floor, Math.round(raw));
}

export function formatEstimate(ms: number): string {
  if (ms < 1000) return `about ${Math.max(1, Math.round(ms))} ms`;
  if (ms < 10_000) return `about ${(ms / 1000).toFixed(1)} s`;
  return `about ${Math.round(ms / 1000)} s`;
}

export function runEstimate(input: EstimateInput): RunEstimate {
  const ms = estimateRunMs(input);
  const cap = input.timeCapMs ?? DEFAULT_TIME_CAP_MS;
  return {
    ms,
    label: formatEstimate(ms),
    needsConfirm: ms >= CONFIRM_ESTIMATE_MS,
    overCap: ms > cap,
  };
}

/** Ratio of estimate to measured time. Spec target is within ×2. */
export function estimateRatio(estimateMs: number, measuredMs: number): number {
  if (!(measuredMs > 0)) return estimateMs > 0 ? Infinity : 1;
  return estimateMs / measuredMs;
}
