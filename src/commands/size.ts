// SPDX-License-Identifier: GPL-3.0-only
/**
 * Conduit and cable counts from the project document. Every cable counts,
 * including grounds and cables that cannot be drawn yet.
 */

import { coreCount, isMulticore } from "../schema/cores.ts";
import { hardCapMessage, overHardCap, type ModelSize } from "../engine/limits.ts";
import type { Issue } from "../engine/types.ts";
import { isRaw, rawBanks, rawList, type Raw } from "../schema/layout.ts";
import { readNumber } from "../schema/parse.ts";

export function rawBankSize(bank: Raw): ModelSize {
  const conduits = Array.isArray(bank.conduits) ? bank.conduits.length : 0;
  let cables = 0;
  for (const circuit of rawList(bank.circuits)) cables += circuitCables(circuit);
  for (const conduit of rawList(bank.conduits)) cables += groundCount(conduit.grounds);
  return { conduits, cables };
}

/** Cables whose shields are bonded at both ends. They are solved together, which sets the run time of a large bank. */
export function bondedShieldCables(bank: Raw): number {
  return rawList(bank.circuits)
    .filter((circuit) => circuit.bonding === "both-ends" && isRaw(circuit.cable) && (isRaw(circuit.cable.shield) || isRaw(circuit.cable.metallicLayer)))
    .reduce((sum, circuit) => sum + (isMulticore(circuit) ? coreCount(circuit) : circuitCables({ ...circuit, grounds: undefined })), 0);
}

export function projectOverCap(root: unknown): { bankId: string; size: ModelSize }[] {
  return rawBanks(root).flatMap((item) => {
    const size = rawBankSize(item.bank);
    return overHardCap(size) ? [{ bankId: item.id, size }] : [];
  });
}

/** Used when an opened file is already over the cap. */
export function overCapIssue(root: unknown): Issue | null {
  const over = projectOverCap(root);
  if (over.length === 0) return null;
  const first = over[0]!;
  return {
    code: "MODEL_CAP",
    path: first.bankId,
    message: `${hardCapMessage(first.size)} The file is open for reading only, and runs are blocked.`,
  };
}

/** Used when an edit would push a normal file past the cap. */
export function refuseCapIssue(root: unknown): Issue | null {
  const over = projectOverCap(root);
  if (over.length === 0) return null;
  const first = over[0]!;
  return {
    code: "MODEL_CAP",
    path: first.bankId,
    message: hardCapMessage(first.size),
  };
}

function circuitCables(circuit: Raw): number {
  let cables = 0;
  if (isMulticore(circuit)) cables += 1;
  else if (Array.isArray(circuit.placements)) cables += circuit.placements.length;
  else {
    const phases = Math.max(1, Math.round(readNumber(circuit.phases) ?? 3));
    const sets = Math.max(1, Math.round(readNumber(circuit.sets) ?? 1));
    cables += phases * sets;
  }
  const shield = isRaw(circuit.cable) && isRaw(circuit.cable.shield) ? circuit.cable.shield : null;
  const neutralIsShield = shield?.form === "wires" || shield?.form === "concentric-neutral";
  if (isRaw(circuit.neutral) && !neutralIsShield && !isMulticore(circuit)) {
    const sets = Array.isArray(circuit.placements) ? 1 : Math.max(1, Math.round(readNumber(circuit.sets) ?? 1));
    cables += sets;
  }
  cables += groundCount(circuit.grounds);
  return cables;
}

function groundCount(value: unknown): number {
  return rawList(value).reduce((sum, ground) => sum + Math.max(1, Math.round(readNumber(ground.count) ?? 1)), 0);
}
