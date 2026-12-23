// SPDX-License-Identifier: GPL-3.0-only
/**
 * Results are held per bank and accepted only when bank, run and revision
 * still match. A cached result whose bank fingerprint no longer matches the
 * current document is stale as soon as that bank is viewed.
 */

import type { CommandResponse } from "../commands/dispatch.ts";
import { rawBanks, unitsOf } from "../schema/layout.ts";

export interface RunTicket {
  bankId: string;
  runId: number;
  revisionId: number;
}

export interface HeldRun {
  ticket: RunTicket;
  response: CommandResponse;
  stale: boolean;
  /** Snapshot of the bank that produced this result. */
  fingerprint: string;
}

export function ticketsMatch(a: RunTicket, b: RunTicket): boolean {
  return a.bankId === b.bankId && a.runId === b.runId && a.revisionId === b.revisionId;
}

export function resultBelongsTo(held: HeldRun | null, bankId: string): boolean {
  return held != null && held.ticket.bankId === bankId;
}

/** True when a finished worker reply may replace the held result. */
export function acceptRunResult(heldTicket: RunTicket, active: RunTicket, reply: RunTicket): boolean {
  return ticketsMatch(reply, active) && reply.bankId === heldTicket.bankId && reply.runId === heldTicket.runId;
}

export function bankFingerprint(root: unknown, bankId: string): string {
  const found = rawBanks(root).find((item) => item.id === bankId || item.name === bankId);
  // Bare numbers are read in the project units, so a unit change is a change to every bank.
  return found ? `${unitsOf(root)} ${JSON.stringify(found.bank)}` : "";
}

export function heldMatchesBank(held: HeldRun | null, root: unknown, bankId: string): boolean {
  return held != null && held.ticket.bankId === bankId && held.fingerprint === bankFingerprint(root, bankId);
}

export function displayRun(input: {
  bankId: string;
  held: HeldRun | null;
  runnable: boolean;
  fingerprint: string;
}): { response: CommandResponse | null; stale: boolean; showNumbers: boolean } {
  if (!input.bankId || !resultBelongsTo(input.held, input.bankId)) {
    return { response: null, stale: false, showNumbers: false };
  }
  if (!input.runnable) {
    return { response: input.held!.response.result ? null : input.held!.response, stale: false, showNumbers: false };
  }
  const response = input.held!.response;
  const showNumbers = Boolean(response.result?.normal?.final && response.result.method !== "iec-style");
  const stale = input.held!.stale || input.held!.fingerprint !== input.fingerprint;
  return { response, stale, showNumbers };
}

export function markStale(held: HeldRun | null, bankId: string): HeldRun | null {
  if (!held || held.ticket.bankId !== bankId) return held;
  return { ...held, stale: true };
}

/** Mark every cached result whose bank no longer matches the document. */
export function reconcileHeld(held: Record<string, HeldRun>, root: unknown): Record<string, HeldRun> {
  const next: Record<string, HeldRun> = {};
  for (const [bankId, item] of Object.entries(held)) {
    next[bankId] = heldMatchesBank(item, root, bankId) ? item : { ...item, stale: true };
  }
  return next;
}

export function clearBank(held: Map<string, HeldRun>, bankId: string): void {
  held.delete(bankId);
}
