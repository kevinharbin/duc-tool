// SPDX-License-Identifier: GPL-3.0-only
/**
 * JSON-in / JSON-out command core. Core spec section 6.
 * Document writes go through document.set or batch. Both return a change
 * list, an author and a revision id. A batch is one undo step. Dry runs
 * do not change the document. Undo history stays in the session.
 */

import { solveBank, type BankSolveReport } from "../engine/solve.ts";
import type { PickerState } from "../library/picker.ts";
import type { RacComputation } from "../library/rac.ts";
import type { CoreAssembly } from "../engine/types.ts";
import type { RowLabel } from "../library/types.ts";
import type { Issue, NormalizedBank } from "../engine/types.ts";
import {
  loadDocument,
  saveDocument,
  type LibraryRef,
  type ProjectDocument,
  type ProvenanceEntry,
  type RevisionEntry,
} from "../schema/document.ts";
import { parseProject, type ParseResult, type ProjectHeader } from "../schema/parse.ts";
import { applyWrites, authorOf } from "./edit.ts";
import { diffRevisionLog, installSnapshot, rawRevisionLog, snapshot, trimStack, type DocSnapshot } from "./history.ts";

export const COMMAND_INTERFACE_VERSION = 1;

export interface CommandRequest {
  command: string;
  project?: unknown;
  bankId?: string;
  dryRun?: boolean;
  /** Who made the change. Writes default to "Kevin (UI)" when this is omitted. */
  author?: string;
  /** Plain revision-log line. Omitted writes get a summary from the fields they set. */
  summary?: string;
  /** batch: document.set operations, applied fully or not at all. */
  commands?: CommandRequest[];
  /** document.set: path such as banks[0].earthRho */
  path?: string;
  value?: unknown;
  provenance?: string;
  /** cable.pick */
  library?: "builtin" | "placeholder";
  selection?: Record<string, string>;
  spacingM?: number;
  phaseCount?: number;
  temperatureC?: number;
  frequencyHz?: number;
  ks?: number;
  kp?: number;
  racOverrideOhmPerFt?: number;
}

export interface CommandResponse {
  ok: boolean;
  command: string;
  interfaceVersion: number;
  revisionId: number;
  units: "si";
  author?: string;
  revisionEntry?: RevisionEntry | null;
  warnings: Issue[];
  errors: Issue[];
  assumptions?: string[];
  project?: ProjectHeader | null;
  banks?: { id: string; name: string; method: string; solveMode: string; conduitCount: number; circuitCount: number }[];
  bank?: NormalizedBank;
  result?: BankSolveReport;
  method?: string;
  verified?: boolean;
  saved?: unknown;
  provenance?: ProvenanceEntry[];
  revisionLog?: RevisionEntry[];
  libraryRefs?: LibraryRef[];
  changes?: { field: string; oldValue: unknown; newValue: unknown }[];
  libraryVersion?: string;
  libraryRowCount?: number;
  picker?: PickerState & { resolved: ResolvedCable | null };
}

export interface ResolvedCable {
  id: string;
  sourceTag: string;
  odIn: number | null;
  label: RowLabel;
  flags: string[];
  rac: RacComputation;
  /** Null unless the row is a three-core cable. */
  coreAssembly: CoreAssembly | null;
}

export interface Session {
  revisionId: number;
  parsed: ParseResult | null;
  document: ProjectDocument | null;
  undo: DocSnapshot[];
  redo: DocSnapshot[];
  now: () => string;
}

export function createSession(options?: { now?: () => string }): Session {
  return {
    revisionId: 0,
    parsed: null,
    document: null,
    undo: [],
    redo: [],
    now: options?.now ?? (() => new Date().toISOString()),
  };
}

export function executeCommand(session: Session, request: CommandRequest): CommandResponse {
  const command = request.command;
  if (command === "project.open") {
    const document = loadDocument(request.project);
    const parsed = parseProject(request.project);
    parsed.warnings = [...document.warnings, ...parsed.warnings];
    session.document = document;
    session.parsed = parsed;
    session.undo = [];
    session.redo = [];
    session.revisionId += 1;
    return {
      ok: parsed.ok,
      command,
      interfaceVersion: COMMAND_INTERFACE_VERSION,
      revisionId: session.revisionId,
      units: "si",
      warnings: parsed.warnings,
      errors: parsed.errors,
      assumptions: parsed.assumptions,
      project: parsed.project,
      banks: parsed.banks.map(summary),
      provenance: document.provenance,
      revisionLog: document.revisionLog,
      libraryRefs: document.libraryRefs,
    };
  }
  if (command === "project.save") {
    if (!session.document) return base(session, command, false, [{ code: "NO_PROJECT", message: "Open a project before this command." }]);
    return {
      ...base(session, command, true, session.parsed?.errors ?? [], session.parsed?.warnings ?? session.document.warnings),
      saved: saveDocument(session.document),
      project: session.parsed?.project,
      provenance: session.document.provenance,
      revisionLog: session.document.revisionLog,
      libraryRefs: session.document.libraryRefs,
    };
  }
  if (command === "document.set" || command === "batch") {
    return writeCommand(session, request);
  }
  if (command === "undo" || command === "redo") {
    return historyCommand(session, command);
  }
  if (command === "cable.pick") {
    if (!cablePickImpl) {
      return base(session, command, false, [{ code: "NO_LIBRARY", message: "The cable library is not loaded in this host." }]);
    }
    return cablePickImpl(session, request);
  }
  if (!session.parsed) {
    return base(session, command, false, [{ code: "NO_PROJECT", message: "Open a project before this command." }]);
  }
  if (command === "bank.list") {
    return {
      ...base(session, command, session.parsed.ok, session.parsed.errors, session.parsed.warnings),
      banks: session.parsed.banks.map(summary),
      project: session.parsed.project,
    };
  }
  if (command === "bank.get") {
    const bank = findBank(session, request.bankId);
    if (!bank) return base(session, command, false, [{ code: "BANK", message: "Bank not found." }]);
    return { ...base(session, command, true), bank };
  }
  if (command === "validate" || command === "calc.run") {
    const bank = findBank(session, request.bankId);
    if (!bank) return base(session, command, false, [{ code: "BANK", message: "Bank not found." }]);
    if (command === "validate") {
      const result = solveBank(bank);
      return {
        ...base(session, command, session.parsed.ok && result.errors.length === 0, [...session.parsed.errors, ...result.errors], [...session.parsed.warnings, ...result.warnings]),
        assumptions: result.assumptions,
        result,
        method: result.method,
        verified: result.verified,
      };
    }
    if (request.dryRun) {
      return base(session, command, true, [], [{ code: "DRY_RUN", message: "Dry run: the bank was not solved." }]);
    }
    const result = solveBank(bank);
    session.revisionId += 1;
    return {
      ok: result.ok,
      command,
      interfaceVersion: COMMAND_INTERFACE_VERSION,
      revisionId: session.revisionId,
      units: "si",
      warnings: [...session.parsed.warnings, ...result.warnings],
      errors: [...session.parsed.errors, ...result.errors],
      assumptions: [...session.parsed.assumptions, ...result.assumptions],
      result,
      method: result.method,
      verified: result.verified,
    };
  }
  if (command === "results.get") {
    return base(session, command, false, [{ code: "NOT_IMPLEMENTED", message: "results.get needs a previous calc.run held by a host. Use calc.run; it returns the result." }]);
  }
  return base(session, command, false, [{
    code: "NOT_IMPLEMENTED",
    message: `Command '${command}' is not in this build. Implemented: project.open, project.save, document.set, batch, undo, redo, cable.pick, bank.list, bank.get, validate, calc.run.`,
  }]);
}

function writeCommand(session: Session, request: CommandRequest): CommandResponse {
  const command = request.command;
  if (!session.document) return base(session, command, false, [{ code: "NO_PROJECT", message: "Open a project before this command." }]);
  if (command === "batch" && !Array.isArray(request.commands)) {
    return base(session, command, false, [{ code: "BATCH", message: "A batch needs a commands array." }]);
  }
  const commands = command === "batch" ? request.commands ?? [] : [request];
  const outcome = applyWrites(session.document, commands, {
    author: authorOf(request),
    summary: request.summary,
    nextRevisionId: String(session.revisionId + 1),
    at: session.now(),
  });
  if (!outcome.ok) {
    return base(session, command, false, [{ code: outcome.code, message: outcome.message, path: outcome.path }]);
  }
  const author = authorOf(request);
  if (request.dryRun || !outcome.committed) {
    return {
      ...base(session, command, true, [], session.parsed?.warnings ?? session.document.warnings),
      ...documentView(session),
      author,
      changes: outcome.changes,
      revisionEntry: outcome.revisionEntry,
    };
  }
  const beforeLog = structuredClone(rawRevisionLog(session.document.raw));
  const snap = snapshot(session.document);
  session.redo = [];
  session.document = outcome.document;
  const change = diffRevisionLog(beforeLog, rawRevisionLog(session.document.raw));
  snap.trimmed = change.trimmed;
  snap.appended = change.appended;
  session.undo.push(snap);
  trimStack(session.undo);
  const parsed = reparse(session);
  return {
    ...base(session, command, parsed.ok, parsed.errors, parsed.warnings),
    ...documentView(session),
    author,
    changes: outcome.changes,
    revisionEntry: outcome.revisionEntry,
  };
}

function historyCommand(session: Session, command: "undo" | "redo"): CommandResponse {
  if (!session.document) return base(session, command, false, [{ code: "NO_PROJECT", message: "Open a project before this command." }]);
  const restored = command === "undo" ? popUndo(session) : popRedo(session);
  if (!restored) {
    const code = command === "undo" ? "UNDO_EMPTY" : "REDO_EMPTY";
    const message = command === "undo" ? "Nothing to undo." : "Nothing to redo.";
    return base(session, command, true, [], [{ code, message }]);
  }
  const parsed = reparse(session);
  return { ...base(session, command, parsed.ok, parsed.errors, parsed.warnings), ...documentView(session) };
}

function popUndo(session: Session): boolean {
  if (!session.document || session.undo.length === 0) return false;
  const prev = session.undo.pop();
  if (!prev) return false;
  const currentLog = rawRevisionLog(session.document.raw);
  const redo = snapshot(session.document);
  redo.trimmed = structuredClone(prev.trimmed);
  redo.appended = structuredClone(prev.appended);
  session.redo.push(redo);
  trimStack(session.redo);
  installSnapshot(session.document, prev, restorePriorLog(currentLog, prev));
  return true;
}

function popRedo(session: Session): boolean {
  if (!session.document || session.redo.length === 0) return false;
  const next = session.redo.pop();
  if (!next) return false;
  const currentLog = rawRevisionLog(session.document.raw);
  const undo = snapshot(session.document);
  undo.trimmed = structuredClone(next.trimmed);
  undo.appended = structuredClone(next.appended);
  session.undo.push(undo);
  trimStack(session.undo);
  installSnapshot(session.document, next, reapplyLog(currentLog, next));
  return true;
}

function restorePriorLog(current: unknown[], snap: DocSnapshot): unknown[] {
  const kept = current.slice(0, Math.max(0, current.length - snap.appended.length));
  return structuredClone(snap.trimmed).concat(kept);
}

function reapplyLog(current: unknown[], snap: DocSnapshot): unknown[] {
  return current.slice(snap.trimmed.length).concat(structuredClone(snap.appended));
}

function documentView(session: Session) {
  return {
    assumptions: session.parsed?.assumptions,
    project: session.parsed?.project ?? null,
    banks: session.parsed?.banks.map(summary),
    provenance: session.document?.provenance,
    revisionLog: session.document?.revisionLog,
    libraryRefs: session.document?.libraryRefs,
  };
}

export type CablePick = (session: Session, request: CommandRequest) => CommandResponse;

let cablePickImpl: CablePick | null = null;

/** The HTML shell and the picker tests register this. The headless solver does not. */
export function registerCablePick(impl: CablePick): void {
  cablePickImpl = impl;
}

function reparse(session: Session): ParseResult {
  const parsed = parseProject(session.document?.raw);
  const warnings = [...(session.document?.warnings ?? []), ...parsed.warnings];
  parsed.warnings = warnings;
  session.parsed = parsed;
  session.revisionId += 1;
  return parsed;
}

function findBank(session: Session, bankId: string | undefined): NormalizedBank | null {
  const banks = session.parsed?.banks ?? [];
  if (!bankId) return banks[0] ?? null;
  return banks.find((b) => b.id === bankId || b.name === bankId) ?? null;
}

function summary(bank: NormalizedBank) {
  return {
    id: bank.id,
    name: bank.name,
    method: bank.method === "iec-style" ? "iec-style" : bank.method,
    solveMode: bank.solveMode,
    conduitCount: bank.conduits.length,
    circuitCount: bank.circuits.length,
  };
}

function base(session: Session, command: string, ok: boolean, errors: Issue[] = [], warnings: Issue[] = []): CommandResponse {
  return { ok, command, interfaceVersion: COMMAND_INTERFACE_VERSION, revisionId: session.revisionId, units: "si", warnings, errors };
}
