// SPDX-License-Identifier: GPL-3.0-only
/**
 * Pre-run time estimate.
 * Core spec section 11 asks for an estimate within about ×2 of the run.
 */

import { CONFIRM_ESTIMATE_MS, DEFAULT_TIME_CAP_MS } from "../engine/limits.ts";
import type { ModelSize } from "../engine/limits.ts";

export interface EstimateInput extends ModelSize {
  solveMode: string;
  emergency: boolean;
  /** Cables whose shields are bonded at both ends. */
  bondedShields?: number;
  /** The Reinforced variant is solved too. */
  reinforced?: boolean;
  timeCapMs?: number;
}

export interface RunEstimate {
  ms: number;
  label: string;
  needsConfirm: boolean;
  overCap: boolean;
}

/**
 * Milliseconds, fitted to times measured on this engine for 6 to 1,200 cables.
 * Mutual heating grows a little faster than the square of the cable count.
 * Shields bonded at both ends share one matrix, which grows with the cube and
 * soon takes most of the time. Mode A solves many times to find its scale.
 */
export function estimateRunMs(input: EstimateInput): number {
  const cables = Math.max(1, input.cables || input.conduits);
  const shields = input.bondedShields ?? 0;
  const heat = input.solveMode === "A" ? 0.0016 * cables ** 2.25 : 0.000176 * cables ** 2.4;
  const shield = (input.solveMode === "A" ? 0.0086 : 0.00061) * shields ** 3;
  const one = 4 + 0.15 * cables + heat + shield;
  return Math.round(one * (input.emergency ? 2.1 : 1) * (input.reinforced ? 2 : 1));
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
