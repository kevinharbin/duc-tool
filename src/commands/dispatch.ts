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
import { parseProject, SCHEMA_VERSION, type ParseResult, type ProjectHeader } from "../schema/parse.ts";
import { geometryIssues } from "../engine/geometry.ts";
import { bankLayout, rawBanks, rawList } from "../schema/layout.ts";
import { soilWarnings } from "../schema/soil.ts";
import { bankSvg } from "../drawing/bank-svg.ts";
import { ductChecks, ductCheckWarnings, type DuctCheck } from "../library/duct-checks.ts";
import { overrideOf, valuesFor } from "../standards/values.ts";
import { dataSnapshot, libraryChanges, type LibraryChange } from "./data-snapshot.ts";
import { cachedIn, cacheResult, compareResults, inputHash, resultsCache, type CachedResult } from "./results-cache.ts";
import { applyWrites, authorOf } from "./edit.ts";
import { EDITOR_COMMANDS, editorLibrary, isEditorCommand, type EditorRequest } from "./editor.ts";
import { migrateProject } from "./migrate.ts";
import { diffRevisionLog, installSnapshot, rawRevisionLog, snapshot, trimStack, type DocSnapshot } from "./history.ts";

export const COMMAND_INTERFACE_VERSION = 1;

export interface CommandRequest extends EditorRequest {
  command: string;
  project?: unknown;
  /** project.create */
  units?: "us" | "si";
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
  /** drawing.export */
  scope?: string;
  format?: string;
  layers?: string[];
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
  banks?: BankSummary[];
  /** bank.delete: what went with the bank. */
  removed?: { conduits: number; circuits: number };
  /** True when the file was written by a newer version. It can be read, not changed or run. */
  readOnly?: boolean;
  bank?: NormalizedBank;
  result?: BankSolveReport;
  method?: string;
  verified?: boolean;
  /** validate, calc.run: fill and jam ratio of each conduit. */
  conduitChecks?: DuctCheck[];
  /** drawing.export */
  drawing?: { format: "svg"; fileName: string; svg: string; widthIn: number; heightIn: number };
  saved?: unknown;
  provenance?: ProvenanceEntry[];
  revisionLog?: RevisionEntry[];
  libraryRefs?: LibraryRef[];
  /** library.changes: built-in rows that are not what this file was made with. */
  libraryChanges?: LibraryChange[];
  changes?: { field: string; oldValue: unknown; newValue: unknown }[];
  libraryVersion?: string;
  libraryRowCount?: number;
  picker?: PickerState & { resolved: ResolvedCable | null };
}

export interface BankSummary {
  id: string;
  name: string;
  method: string;
  solveMode: string;
  conduitCount: number;
  circuitCount: number;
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
  readOnly: boolean;
  undo: DocSnapshot[];
  redo: DocSnapshot[];
  /** Results worked out since the project was opened, by bank id. */
  results: Map<string, CachedResult>;
  now: () => string;
}

export function createSession(options?: { now?: () => string }): Session {
  return {
    revisionId: 0,
    parsed: null,
    document: null,
    readOnly: false,
    undo: [],
    redo: [],
    results: new Map(),
    now: options?.now ?? (() => new Date().toISOString()),
  };
}

export function executeCommand(session: Session, request: CommandRequest): CommandResponse {
  const command = request.command;
  if (command === "project.create") {
    const project = {
      fileType: "duc.dbank",
      schemaVersion: SCHEMA_VERSION,
      project: { name: request.name?.trim() || "Untitled", units: request.units === "si" ? "si" : "us" },
      banks: [],
    };
    return { ...executeCommand(session, { command: "project.open", project }), command };
  }
  if (command === "project.open") {
    const { project, notices, readOnly } = migrateProject(request.project);
    const document = loadDocument(project);
    const parsed = parseProject(project);
    document.notices = notices;
    parsed.warnings = [...notices, ...document.warnings, ...parsed.warnings];
    session.readOnly = readOnly;
    session.document = document;
    session.parsed = parsed;
    session.undo = [];
    session.redo = [];
    session.results = new Map();
    session.revisionId += 1;
    const { problem } = overrideOf(document.raw);
    if (problem) parsed.warnings.push({ code: "STANDARDS", message: problem, path: "standardsOverride" });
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
      banks: summaries(session),
      readOnly,
      provenance: document.provenance,
      revisionLog: document.revisionLog,
      libraryRefs: document.libraryRefs,
    };
  }
  if (command === "project.save") {
    if (!session.document) return base(session, command, false, [{ code: "NO_PROJECT", message: "Open a project before this command." }]);
    return {
      ...base(session, command, true, session.parsed?.errors ?? [], session.parsed?.warnings ?? session.document.warnings),
      saved: withKeptData(session, saveDocument(session.document)),
      project: session.parsed?.project,
      provenance: session.document.provenance,
      revisionLog: session.document.revisionLog,
      libraryRefs: session.document.libraryRefs,
    };
  }
  if (command === "document.set" || command === "batch" || isEditorCommand(command)) {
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
      banks: summaries(session),
      project: session.parsed.project,
    };
  }
  if (command === "bank.get") {
    const bank = findBank(session, request.bankId);
    if (!bank) return base(session, command, false, [{ code: "BANK", message: "Bank not found." }]);
    return { ...base(session, command, true), bank };
  }
  if (command === "validate" || command === "calc.run") {
    if (session.readOnly) return base(session, command, false, [READ_ONLY]);
    const bank = findBank(session, request.bankId);
    const inputErrors = bankInputErrors(session, request.bankId);
    // A circuit or conduit that could not be read would be left out of the heat calculation, so it blocks the run.
    if (inputErrors.length > 0) return base(session, command, false, inputErrors, session.parsed.warnings);
    if (!bank) return base(session, command, false, [{ code: "BANK", message: "Bank not found." }]);
    const layout = session.document ? bankLayout(session.document.raw, bank.id) : null;
    const geometry = geometryIssues({ envelope: bank.envelope, conduits: bank.conduits.filter((conduit) => !conduit.directBuried) });
    geometry.warnings.push(...(layout?.conduits ?? []).flatMap((conduit) =>
      conduit.hints.map((hint) => ({ code: "DUCT_CONTENTS", message: `Conduit ${conduit.id}: ${hint}`, path: conduit.id }))));
    const conduitChecks = layout && bank.installation !== "direct-buried-cable" ? ductChecks(layout, valuesFor(session.document?.raw)) : [];
    geometry.warnings.push(...ductCheckWarnings(conduitChecks), ...soilWarnings(bank));
    if (geometry.errors.length > 0) {
      return { ...base(session, command, false, [...session.parsed.errors, ...geometry.errors], [...session.parsed.warnings, ...geometry.warnings]), conduitChecks };
    }
    if (command === "validate") {
      const result = solveBank(bank);
      return {
        ...base(session, command, session.parsed.ok && result.errors.length === 0, [...session.parsed.errors, ...result.errors], [...session.parsed.warnings, ...geometry.warnings, ...result.warnings]),
        assumptions: result.assumptions,
        result,
        method: result.method,
        verified: result.verified,
        conduitChecks,
      };
    }
    if (request.dryRun) {
      return base(session, command, true, [], [{ code: "DRY_RUN", message: "Dry run: the bank was not solved." }]);
    }
    const result = solveBank(bank);
    keepResult(session, bank.id, result);
    session.revisionId += 1;
    return {
      ok: result.ok,
      command,
      interfaceVersion: COMMAND_INTERFACE_VERSION,
      revisionId: session.revisionId,
      units: "si",
      warnings: [...session.parsed.warnings, ...geometry.warnings, ...result.warnings],
      errors: [...session.parsed.errors, ...result.errors],
      assumptions: [...session.parsed.assumptions, ...result.assumptions],
      result,
      method: result.method,
      verified: result.verified,
      conduitChecks,
    };
  }
  if (command === "library.changes") {
    return { ...base(session, command, true), libraryChanges: libraryChanges(session.document?.raw, editorLibrary()) };
  }
  if (command === "results.check") return checkResults(session);
  if (command === "drawing.export") return exportDrawing(session, request);
  if (command === "results.get") {
    return base(session, command, false, [{ code: "NOT_IMPLEMENTED", message: "results.get needs a previous calc.run held by a host. Use calc.run; it returns the result." }]);
  }
  return base(session, command, false, [{
    code: "NOT_IMPLEMENTED",
    message: `Command '${command}' is not in this build. Implemented: project.create, project.open, project.save, document.set, batch, ${EDITOR_COMMANDS.join(", ")}, undo, redo, cable.pick, bank.list, bank.get, validate, calc.run, results.check, library.changes, drawing.export.`,
  }]);
}

function keepResult(session: Session, bankId: string, result: BankSolveReport): void {
  const raw = session.document?.raw;
  const found = rawBanks(raw).find((item) => item.id === bankId);
  const kept = found ? cacheResult(raw, found.bank, result, session.now()) : null;
  if (kept) session.results.set(bankId, kept);
}

/** The document with the built-in data it uses and its last results. A file from a newer version is copied as it is. */
function withKeptData(session: Session, saved: unknown): unknown {
  if (session.readOnly || typeof saved !== "object" || saved === null || Array.isArray(saved)) return saved;
  const { dataSnapshot: _, resultsCache: __, ...rest } = saved as Record<string, unknown>;
  const results = resultsCache(saved, session.results);
  return { ...rest, dataSnapshot: dataSnapshot(saved, editorLibrary()), ...(results ? { resultsCache: results } : {}) };
}

/** Above this many conductors a bank is not solved again on open. */
const CHECK_LIMIT = 300;

/** Works the saved results out again and lists the ones that differ. */
function checkResults(session: Session): CommandResponse {
  const raw = session.document?.raw;
  const warnings: Issue[] = [];
  const saved = cachedIn(raw);
  for (const { bank, id, name } of session.readOnly ? [] : rawBanks(raw)) {
    const before = saved.get(id);
    const parsed = before ? findBank(session, id) : null;
    if (!before || !parsed) continue;
    if (before.inputHash !== inputHash(raw, bank)) {
      warnings.push({ code: "RESULTS_INPUTS", message: `The inputs of bank ${name} were changed outside the tool after its results were saved, so the saved results are not used.`, path: name });
      continue;
    }
    if (parsed.conductors.length > CHECK_LIMIT) {
      warnings.push({ code: "RESULTS_NOT_CHECKED", message: `Bank ${name} is large, so its saved results were not checked on open.`, path: name });
      continue;
    }
    const after = cacheResult(raw, bank, solveBank(parsed), session.now());
    if (after) warnings.push(...compareResults(name, before, after));
    else warnings.push({ code: "RESULTS_CHANGED", message: `Bank ${name} has saved results, but it can no longer be calculated with the same inputs.`, path: name });
  }
  return base(session, "results.check", true, [], warnings);
}

/** One bank's cross-section. The heat map is not drawn in this build. */
function exportDrawing(session: Session, request: CommandRequest): CommandResponse {
  const command = request.command;
  const refuse = (code: string, message: string) => base(session, command, false, [{ code, message }]);
  if ((request.scope ?? "bank") !== "bank") return refuse("SCOPE", "This build exports one bank at a time.");
  const format = request.format ?? "svg";
  if (format === "png") return refuse("FORMAT", "PNG is made in the app window. Ask for svg here.");
  if (format !== "svg") return refuse("FORMAT", `'${format}' is not in this build. Ask for svg.`);
  const banks = rawBanks(session.document?.raw);
  const found = request.bankId ? banks.find((item) => item.id === request.bankId || item.name === request.bankId) : banks[0];
  const layout = found ? bankLayout(session.document?.raw, found.id) : null;
  const summary = summaries(session).find((item) => item.id === found?.id);
  if (!layout || !summary) return refuse("BANK", "Bank not found.");
  for (const layer of request.layers ?? []) {
    if (layer !== "heat-map") return refuse("LAYER", `There is no layer '${layer}'.`);
    return refuse("HEAT_MAP", summary.solveMode === "B" ? "A mode B bank has no heat map, so it cannot be exported." : "The heat map is not in this build.");
  }
  const drawn = bankSvg(layout, session.parsed?.project?.units === "si" ? "si" : "us", session.parsed?.project?.name ?? "");
  if (!drawn) return refuse("EMPTY", "The bank has nothing to draw yet.");
  const missing = found!.bank.conduits && rawList(found!.bank.conduits).length - layout.conduits.length;
  return {
    ...base(session, command, true, [], missing ? [{ code: "NOT_DRAWN", message: `${missing} of the conduits have no size or position yet and are not drawn.` }] : []),
    method: summary.method,
    verified: summary.method === "neher-mcgrath",
    drawing: { format: "svg", fileName: `${fileSafe(layout.name)}.svg`, ...drawn },
  };
}

function fileSafe(name: string): string {
  return name.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, "-").replace(/^[. ]+|[. ]+$/g, "") || "bank";
}

function writeCommand(session: Session, request: CommandRequest): CommandResponse {
  const command = request.command;
  if (!session.document) return base(session, command, false, [{ code: "NO_PROJECT", message: "Open a project before this command." }]);
  if (session.readOnly) return base(session, command, false, [READ_ONLY]);
  if (command === "batch" && !Array.isArray(request.commands)) {
    return base(session, command, false, [{ code: "BATCH", message: "A batch needs a commands array." }]);
  }
  const target = command === "bank.delete"
    ? summaries(session).find((bank) => !request.bankId || bank.id === request.bankId || bank.name === request.bankId)
    : undefined;
  const removed = target ? { removed: { conduits: target.conduitCount, circuits: target.circuitCount } } : {};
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
      ...removed,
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
    ...removed,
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
    banks: summaries(session),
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
  const warnings = [...(session.document?.notices ?? []), ...(session.document?.warnings ?? []), ...parsed.warnings];
  parsed.warnings = warnings;
  session.parsed = parsed;
  session.revisionId += 1;
  return parsed;
}

const READ_ONLY: Issue = {
  code: "READ_ONLY",
  message: "This file was written by a newer version of the tool. It is open for reading only. Update the tool to change or run it.",
};

/** Read errors that belong to one bank, whether or not the bank could be read at all. */
function bankInputErrors(session: Session, bankId: string | undefined): Issue[] {
  const banks = rawBanks(session.document?.raw);
  const found = bankId ? banks.find((item) => item.id === bankId || item.name === bankId) : banks[0];
  if (!found) return [];
  // The parser names a single 'bank' object banks[0].
  const at = `banks[${found.index}]`;
  return (session.parsed?.errors ?? []).filter((issue) => issue.path === at || issue.path?.startsWith(`${at}.`));
}

function findBank(session: Session, bankId: string | undefined): NormalizedBank | null {
  const banks = session.parsed?.banks ?? [];
  if (!bankId) return banks[0] ?? null;
  return banks.find((b) => b.id === bankId || b.name === bankId) ?? null;
}

/** Every bank in the document, including one that is not complete enough to solve. */
function summaries(session: Session): BankSummary[] {
  return rawBanks(session.document?.raw).map(({ bank, id, name }) => {
    const parsed = session.parsed?.banks.find((item) => item.id === id);
    return {
      id,
      name,
      method: parsed?.method ?? (bank.method === "iec-style" ? "iec-style" : "neher-mcgrath"),
      solveMode: parsed?.solveMode ?? (typeof bank.solveMode === "string" ? bank.solveMode : "B"),
      conduitCount: parsed?.conduits.length ?? rawList(bank.conduits).length,
      circuitCount: parsed?.circuits.length ?? rawList(bank.circuits).length,
    };
  });
}

function base(session: Session, command: string, ok: boolean, errors: Issue[] = [], warnings: Issue[] = []): CommandResponse {
  return { ok, command, interfaceVersion: COMMAND_INTERFACE_VERSION, revisionId: session.revisionId, units: "si", warnings, errors };
}
