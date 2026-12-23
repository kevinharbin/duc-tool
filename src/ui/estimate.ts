// SPDX-License-Identifier: GPL-3.0-only
/**
 * Pre-run time estimate. Mutual heating is quadratic in conduit count, and
 * mode A repeats the loop. The figure is a guide, not a guarantee.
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

/** Milliseconds. Tuned so a small bank stays well under a second. */
export function estimateRunMs(input: EstimateInput): number {
  const conduits = Math.max(1, input.conduits);
  const cables = Math.max(1, input.cables);
  const mode = input.solveMode === "A" ? 14 : 1;
  const ratings = input.emergency ? 2 : 1;
  const work = conduits * conduits * Math.max(1, cables / conduits);
  return Math.max(40, Math.round(12 + 0.035 * work * mode * ratings));
}

export function formatEstimate(ms: number): string {
  if (ms < 1000) return `about ${Math.max(0.1, ms / 1000).toFixed(1)} s`;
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
