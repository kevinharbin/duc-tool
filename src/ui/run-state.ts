// SPDX-License-Identifier: GPL-3.0-only
/**
 * Results are held per bank and accepted only when bank, run and revision
 * still match. An unrunnable bank never keeps another state's ampacities.
 */

import type { CommandResponse } from "../commands/dispatch.ts";

export interface RunTicket {
  bankId: string;
  runId: number;
  revisionId: number;
}

export interface HeldRun {
  ticket: RunTicket;
  response: CommandResponse;
  stale: boolean;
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

export function displayRun(input: {
  bankId: string;
  held: HeldRun | null;
  runnable: boolean;
}): { response: CommandResponse | null; stale: boolean; showNumbers: boolean } {
  if (!input.bankId || !resultBelongsTo(input.held, input.bankId)) {
    return { response: null, stale: false, showNumbers: false };
  }
  if (!input.runnable) {
    return { response: input.held!.response.result ? null : input.held!.response, stale: false, showNumbers: false };
  }
  const response = input.held!.response;
  const showNumbers = Boolean(response.result?.final && response.result.method !== "iec-style");
  return { response, stale: input.held!.stale, showNumbers };
}

export function markStale(held: HeldRun | null, bankId: string): HeldRun | null {
  if (!held || held.ticket.bankId !== bankId) return held;
  return { ...held, stale: true };
}

export function clearBank(held: Map<string, HeldRun>, bankId: string): void {
  held.delete(bankId);
}
