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
}

export interface SolveJobCancelled {
  type: "cancelled";
  id: number;
  bankId: string;
  revisionId: number;
}

export type SolveJobReply = SolveJobProgress | SolveJobDone | SolveJobCancelled;

export function runSolveJob(
  request: SolveJobRequest,
  post: (reply: SolveJobReply) => void,
  shouldCancel: () => boolean,
): BankSolveReport {
  const options: SolveOptions = {
    ...request.options,
    shouldCancel,
    onProgress: (progress) => post({ type: "progress", id: request.id, bankId: request.bankId, revisionId: request.revisionId, progress }),
  };
  const result = solveBank(request.bank, options);
  if (shouldCancel() || result.errors.some((issue) => issue.code === "CANCELLED")) {
    post({ type: "cancelled", id: request.id, bankId: request.bankId, revisionId: request.revisionId });
  } else {
    post({ type: "done", id: request.id, bankId: request.bankId, revisionId: request.revisionId, result });
  }
  return result;
}
