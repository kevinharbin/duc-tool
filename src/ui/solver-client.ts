// SPDX-License-Identifier: GPL-3.0-only
/**
 * Main-thread client for the solver worker. Every UI solve goes through here.
 * Vite inlines the worker so the built HTML stays one file and opens from file://.
 */

import SolverWorker from "../engine/solver.worker.ts?worker&inline";
import type { NormalizedBank } from "../engine/types.ts";
import type { SolveProgress } from "../engine/solve.ts";
import { outcomeFromReply, type SolveJobReply, type SolveJobRequest, type WorkerSolveOutcome } from "../engine/solver-job.ts";

export type { WorkerSolveOutcome };

export interface WorkerSolveOptions {
  bankId: string;
  revisionId: number;
  /** The Reinforced variant, when the bank has one. */
  reinforced?: NormalizedBank | null;
  maxIterations?: number;
  timeCapMs?: number;
  onProgress?: (progress: SolveProgress) => void;
}

export interface WorkerSolveHandle {
  id: number;
  promise: Promise<WorkerSolveOutcome>;
  cancel: () => void;
}

let worker: Worker | null = null;
let nextId = 1;
let pending: {
  id: number;
  bankId: string;
  revisionId: number;
  resolve: (value: WorkerSolveOutcome) => void;
  onProgress?: (progress: SolveProgress) => void;
} | null = null;

/** A worker that failed may never answer again, so the next run starts a new one. */
function failPending(message: string) {
  worker?.terminate();
  worker = null;
  if (!pending) return;
  const current = pending;
  pending = null;
  current.resolve({ status: "error", message });
}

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
    current.resolve(outcomeFromReply(reply)!);
  };
  worker.onerror = (event) => {
    failPending(event.message || "The solver worker stopped with an error.");
  };
  worker.onmessageerror = () => {
    failPending("The solver worker sent a reply that could not be read.");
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
  const promise = new Promise<WorkerSolveOutcome>((resolve) => {
    pending = { id, bankId: options.bankId, revisionId: options.revisionId, resolve, onProgress: options.onProgress };
  });
  const request: SolveJobRequest = {
    type: "solve",
    id,
    bankId: options.bankId,
    revisionId: options.revisionId,
    bank,
    reinforced: options.reinforced,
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

/** One solve in a worker of its own, so it neither waits for a run nor stops one. */
export function solveApart(bank: NormalizedBank, reinforced: NormalizedBank | null | undefined, options?: { maxIterations: number; timeCapMs: number }): { promise: Promise<WorkerSolveOutcome>; cancel: () => void } {
  const own = new SolverWorker();
  let finish: (outcome: WorkerSolveOutcome) => void = () => undefined;
  const promise = new Promise<WorkerSolveOutcome>((resolve) => {
    finish = (outcome) => {
      own.terminate();
      resolve(outcome);
    };
  });
  own.onmessage = (event: MessageEvent<SolveJobReply>) => {
    if (event.data.type !== "progress") finish(outcomeFromReply(event.data)!);
  };
  own.onerror = (event) => finish({ status: "error", message: event.message || "The solver worker stopped with an error." });
  own.postMessage({ type: "solve", id: 1, bankId: "", revisionId: 0, bank, reinforced, options } satisfies SolveJobRequest);
  return { promise, cancel: () => finish({ status: "cancelled" }) };
}
