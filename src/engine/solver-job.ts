// SPDX-License-Identifier: GPL-3.0-only
/**
 * One solve job. The Web Worker and the identity tests both call this, so
 * a worker result is the same object the main thread would have produced.
 */

import type { NormalizedBank } from "./types.ts";
import { solveBank, type BankSolveReport, type SolveOptions, type SolveProgress } from "./solve.ts";

export interface SolveJobRequest {
  type: "solve";
  id: number;
  bankId: string;
  revisionId: number;
  bank: NormalizedBank;
  /** The Reinforced variant, solved after the bank in the same job. */
  reinforced?: NormalizedBank | null;
  options?: {
    b8Comparison?: boolean;
    maxIterations?: number;
    timeCapMs?: number;
  };
}

export interface SolveJobCancel {
  type: "cancel";
  id: number;
}

export type SolveJobMessage = SolveJobRequest | SolveJobCancel;

export interface SolveJobProgress {
  type: "progress";
  id: number;
  bankId: string;
  revisionId: number;
  progress: SolveProgress;
}

export interface SolveJobDone {
  type: "done";
  id: number;
  bankId: string;
  revisionId: number;
  result: BankSolveReport;
  reinforcedResult?: BankSolveReport;
}

export interface SolveJobCancelled {
  type: "cancelled";
  id: number;
  bankId: string;
  revisionId: number;
}

export interface SolveJobFailed {
  type: "error";
  id: number;
  bankId: string;
  revisionId: number;
  message: string;
}

export type SolveJobReply = SolveJobProgress | SolveJobDone | SolveJobCancelled | SolveJobFailed;

export type WorkerSolveOutcome =
  | { status: "done"; result: BankSolveReport; reinforcedResult?: BankSolveReport }
  | { status: "cancelled" }
  | { status: "error"; message: string };

/** Maps a worker reply to the outcome the UI should show. */
export function outcomeFromReply(reply: SolveJobReply): WorkerSolveOutcome | null {
  if (reply.type === "progress") return null;
  if (reply.type === "cancelled") return { status: "cancelled" };
  if (reply.type === "error") return { status: "error", message: reply.message };
  return { status: "done", result: reply.result, reinforcedResult: reply.reinforcedResult };
}

/** A small bank runs thousands of iterations a second. The page needs only a few updates. */
const PROGRESS_EVERY_MS = 100;

export function runSolveJob(
  request: SolveJobRequest,
  post: (reply: SolveJobReply) => void,
  shouldCancel: () => boolean,
): BankSolveReport {
  let postedAt = 0;
  const options: SolveOptions = {
    ...request.options,
    shouldCancel,
    onProgress: (progress) => {
      if (Date.now() - postedAt < PROGRESS_EVERY_MS) return;
      postedAt = Date.now();
      post({ type: "progress", id: request.id, bankId: request.bankId, revisionId: request.revisionId, progress });
    },
  };
  const result = solveBank(request.bank, options);
  const reinforcedResult = request.reinforced && !shouldCancel() ? solveBank(request.reinforced, options) : undefined;
  if (shouldCancel() || [result, reinforcedResult].some((report) => report?.errors.some((issue) => issue.code === "CANCELLED"))) {
    post({ type: "cancelled", id: request.id, bankId: request.bankId, revisionId: request.revisionId });
  } else {
    post({ type: "done", id: request.id, bankId: request.bankId, revisionId: request.revisionId, result, reinforcedResult });
  }
  return result;
}
