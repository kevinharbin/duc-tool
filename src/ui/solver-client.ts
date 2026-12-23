// SPDX-License-Identifier: GPL-3.0-only
/**
 * Main-thread client for the solver worker. Every UI solve goes through here.
 * Vite inlines the worker so the built HTML stays one file and opens from file://.
 */

import SolverWorker from "../engine/solver.worker.ts?worker&inline";
import type { NormalizedBank } from "../engine/types.ts";
import type { BankSolveReport, SolveProgress } from "../engine/solve.ts";
import type { SolveJobReply, SolveJobRequest } from "../engine/solver-job.ts";

export interface WorkerSolveOptions {
  bankId: string;
  revisionId: number;
  maxIterations?: number;
  timeCapMs?: number;
  onProgress?: (progress: SolveProgress) => void;
}

export interface WorkerSolveHandle {
  id: number;
  promise: Promise<{ status: "done"; result: BankSolveReport } | { status: "cancelled" }>;
  cancel: () => void;
}

let worker: Worker | null = null;
let nextId = 1;
let pending: {
  id: number;
  bankId: string;
  revisionId: number;
  resolve: (value: { status: "done"; result: BankSolveReport } | { status: "cancelled" }) => void;
  onProgress?: (progress: SolveProgress) => void;
} | null = null;

function ensureWorker(): Worker {
  if (worker) return worker;
  worker = new SolverWorker();
  worker.onmessage = (event: MessageEvent<SolveJobReply>) => {
    const reply = event.data;
    if (!pending || reply.id !== pending.id) return;
    if (reply.bankId !== pending.bankId || reply.revisionId !== pending.revisionId) return;
    if (reply.type === "progress") {
      pending.onProgress?.(reply.progress);
      return;
    }
    const current = pending;
    pending = null;
    if (reply.type === "cancelled") current.resolve({ status: "cancelled" });
    else current.resolve({ status: "done", result: reply.result });
  };
  worker.onerror = () => {
    if (!pending) return;
    const current = pending;
    pending = null;
    current.resolve({ status: "cancelled" });
  };
  return worker;
}

export function solveInWorker(bank: NormalizedBank, options: WorkerSolveOptions): WorkerSolveHandle {
  const host = ensureWorker();
  if (pending) {
    host.postMessage({ type: "cancel", id: pending.id });
    pending.resolve({ status: "cancelled" });
    pending = null;
  }
  const id = nextId++;
  const promise = new Promise<{ status: "done"; result: BankSolveReport } | { status: "cancelled" }>((resolve) => {
    pending = { id, bankId: options.bankId, revisionId: options.revisionId, resolve, onProgress: options.onProgress };
  });
  const request: SolveJobRequest = {
    type: "solve",
    id,
    bankId: options.bankId,
    revisionId: options.revisionId,
    bank,
    options: { maxIterations: options.maxIterations, timeCapMs: options.timeCapMs },
  };
  host.postMessage(request);
  return {
    id,
    promise,
    cancel: () => {
      // The solver loop is synchronous, so a cancel message would wait until
      // the current solve finished. Terminating keeps the UI responsive.
      if (pending?.id === id) {
        pending.resolve({ status: "cancelled" });
        pending = null;
      }
      host.terminate();
      if (worker === host) worker = null;
    },
  };
}

