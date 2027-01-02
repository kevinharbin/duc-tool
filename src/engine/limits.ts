// SPDX-License-Identifier: GPL-3.0-only
/**
 * Engine size and run caps. Core spec section 5, "Engine limits and safeguards".
 */

import { isMulticore } from "../schema/cores.ts";
import type { Issue, NormalizedBank } from "./types.ts";

/** Non-blocking large-model banner. */
export const SOFT_CONDUIT_LIMIT = 200;
export const SOFT_CABLE_LIMIT = 600;

/** Adding beyond this is refused. A file already over it opens read-only. */
export const HARD_CONDUIT_LIMIT = 500;
export const HARD_CABLE_LIMIT = 1500;

export const DEFAULT_MAX_ITERATIONS = 200;
export const DEFAULT_TIME_CAP_MS = 60_000;
export const LIVE_DEBOUNCE_MS = 300;
export const CONFIRM_ESTIMATE_MS = 10_000;

export interface ModelSize {
  conduits: number;
  cables: number;
}

export function overHardCap(size: ModelSize): boolean {
  return size.conduits > HARD_CONDUIT_LIMIT || size.cables > HARD_CABLE_LIMIT;
}

export function largeModel(size: ModelSize): boolean {
  return size.conduits >= SOFT_CONDUIT_LIMIT || size.cables >= SOFT_CABLE_LIMIT;
}

export function hardCapMessage(size: ModelSize): string {
  return `This bank has ${size.conduits} conduits and ${size.cables} cables. The hard cap is ${HARD_CONDUIT_LIMIT} conduits or ${HARD_CABLE_LIMIT} cables. Nothing was added or removed.`;
}

export function largeModelMessage(size: ModelSize): string {
  return `Large model: ${size.conduits} conduits, ${size.cables} cables.`;
}

export function sizeIssues(size: ModelSize): { errors: Issue[]; warnings: Issue[] } {
  if (overHardCap(size)) {
    return { errors: [{ code: "MODEL_CAP", message: hardCapMessage(size) }], warnings: [] };
  }
  if (largeModel(size)) {
    return { errors: [], warnings: [{ code: "LARGE_MODEL", message: largeModelMessage(size) }] };
  }
  return { errors: [], warnings: [] };
}

/** Cable count on a parsed bank. A 3/C or 4/C circuit is one cable. Grounds in the conductor list count. */
export function normalizedSize(bank: NormalizedBank): ModelSize {
  const threeC = new Set(bank.circuits.filter((circuit) => isMulticore(circuit)).map((circuit) => circuit.id));
  const seen = new Set<string>();
  let cables = 0;
  for (const conductor of bank.conductors) {
    if (threeC.has(conductor.circuitId)) {
      if (seen.has(conductor.circuitId)) continue;
      seen.add(conductor.circuitId);
    }
    cables += 1;
  }
  return { conduits: bank.conduits.length, cables };
}
