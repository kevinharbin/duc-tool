// SPDX-License-Identifier: GPL-3.0-only
/**
 * JSON-in / JSON-out command core. Core spec section 6.
 * Document writes go through document.set or batch. Both return a change
 * list, an author and a revision id. A batch is one undo step. Dry runs
 * do not change the document. Undo history stays in the session.
 */

import { DEFAULT_MAX_ITERATIONS, DEFAULT_TIME_CAP_MS, largeModel, largeModelMessage } from "../engine/limits.ts";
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
import { bankChecks } from "../engine/bank-checks.ts";
import { reinforcedLabel, reinforcedSolverBank } from "../engine/reinforced.ts";
import { bankLayout, bankOf, rawBanks, rawList, unitsOf } from "../schema/layout.ts";
import { isRaw } from "../schema/raw.ts";
import { projectConduitTypes, allConduitTypes, allSpacers } from "../library/project-library.ts";
import { conduitTemplate, readConduitCsv, writeConduitCsv } from "../library/conduit-csv.ts";
import { listSpacers, SPACER_LIBRARY_VERSION, type SpacerRow } from "../library/spacers.ts";
import { spacerIssues, spacerPlacements, type SpacerPlacement } from "../library/array-layout.ts";
import { checkVendorRow, pickerCables, projectCables, readVendorCsv, vendorTemplate, writeVendorCsv, type CellIssue } from "../library/vendor-csv.ts";
import { bankParallelWarnings } from "../library/parallel-size.ts";
import { cableRhoWarnings, soilWarnings } from "../schema/soil.ts";
import { ABOUT } from "../library/help.ts";
import { bankSvg } from "../drawing/bank-svg.ts";
import { ductChecks, ductCheckWarnings, type DuctCheck } from "../library/duct-checks.ts";
import { offeredAssumptions } from "../library/offered-values.ts";
import { nominalAssumptions, type NominalState } from "../library/nominal.ts";
import type { DxfBlock } from "../drawing/dxf.ts";
import { drawingFileNames, projectPart } from "../export/file-names.ts";
import { bankBlocks, blocksDxf, DXF_OPTIONS, type BankDxfInput, type DxfOption } from "../drawing/bank-dxf.ts";
import type { BankTablesInput } from "../export/bank-tables.ts";
import { bankReport, loadedBank, projectReport } from "../report/bank-report.ts";
import { unvalidatedThermalPaths } from "../results/example-data.ts";
import { summarize, type ResultsSummary } from "../results/summary.ts";
import { overrideOf, valuesFor } from "../standards/values.ts";
import { dataSnapshot, libraryChanges, type LibraryChange } from "./data-snapshot.ts";
import { cachedIn, cacheResult, checkSaved, inputHash, resultsCache, type CachedResult } from "./results-cache.ts";
import { applyReviewCommand, applyWrites, authorOf, isReviewCommand } from "./edit.ts";
import { REVIEW_COMMANDS, reviewList, type ReviewEntry } from "./review.ts";
import { EDITOR_COMMANDS, editorLibrary, isEditorCommand, type EditorRequest } from "./editor.ts";
import { migrateProject } from "./migrate.ts";
import { diffRevisionLog, installSnapshot, rawRevisionLog, snapshot, trimStack, type DocSnapshot } from "./history.ts";
import { overCapIssue, rawBankSize } from "./size.ts";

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
  /** review.accept, review.revert, review.done: place of the revision in the log, and of the change in it. */
  entry?: number;
  change?: number;
  /** report.export: intermediate values for every position, not only the hottest of each circuit. */
  allPositions?: boolean;
  /** report.export for scope project: leave out the banks that have no report yet. The response names them. */
  leaveOutNotReady?: boolean;
  /** drawing.export, report.export */
  scope?: string;
  format?: string;
  layers?: string[];
  /** drawing.export for scope project: one file with every bank, or a file per bank. Omitted, the last choice of the project. */
  packaging?: string;
  /** cable.export, conduitType.export: a header and column notes, with no rows. */
  template?: boolean;
  /** cable.pick: choose a nominal cable instead. The selection then holds the levels of library/nominal.ts. */
  nominal?: boolean;
  /** cable.pick: also offer project rows that are still drafts. */
  drafts?: boolean;
  /** spacer.list: any of these narrows the list. */
  spacer?: { vendor?: string; tradeSize?: string; separationIn?: number };
  /** calc.run */
  maxIterations?: number;
  timeCapMs?: number;
  /** cable.pick */
  selection?: Record<string, string>;
  /** cable.pick: leaves out built-in rows that cannot be calculated. */
  usableOnly?: boolean;
  /** cable.pick: a level with one value left is chosen without asking. */
  fillSingle?: boolean;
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
  /** True when the file was written by a newer version, or a bank is over the hard cap. It can be read, not changed or run. */
  readOnly?: boolean;
  readOnlyReason?: "schema" | "over-cap" | null;
  bank?: NormalizedBank;
  result?: BankSolveReport;
  /** calc.run with dryRun: the Reinforced variant as it would be solved. Null when the bank has none. */
  reinforcedBank?: NormalizedBank | null;
  /** Reinforced variant, solved when the bank has one. */
  reinforcedResult?: BankSolveReport;
  method?: string;
  verified?: boolean;
  /** validate, calc.run: fill and jam ratio of each conduit. */
  conduitChecks?: DuctCheck[];
  /** bank.get: center and saddle drop of each conduit in a vendor spacer. */
  placements?: SpacerPlacement[];
  /** drawing.export */
  drawing?: { format: "svg"; fileName: string; svg: string; widthIn: number; heightIn: number; reinforcedSvg?: string };
  /** drawing.export with format dxf: the text of the file, in UTF-8, and the blocks in it. */
  dxf?: { fileName: string; text: string; blocks: string[]; layers: string[] };
  /** drawing.export for scope project. With dryRun `files` is empty, and `banks` gives the names. */
  projectDrawing?: ProjectDrawing;
  /** spacer.list: built-in rows, then the project's own. */
  spacers?: SpacerRow[];
  /** cable.export, conduitType.export */
  csv?: { fileName: string; text: string };
  /** cable.add, cable.update: what the rows still need, by row and column. */
  cableIssues?: CellIssue[];
  /** conduitType.add with csv: rows that were left out, and things to know. */
  conduitIssues?: CellIssue[];
  saved?: unknown;
  provenance?: ProvenanceEntry[];
  revisionLog?: RevisionEntry[];
  libraryRefs?: LibraryRef[];
  /** review.list: AI revisions that no person has reviewed. */
  review?: ReviewEntry[];
  /** library.changes: built-in rows that are not what this file was made with. */
  libraryChanges?: LibraryChange[];
  /** results.check with dryRun: ids of the banks whose saved results are still to be solved again. */
  savedResults?: string[];
  /** report.export: a complete HTML page laid out for Letter paper. Print it to make the PDF. */
  /** `reports` is the number of banks in it, for scope project. */
  report?: { format: "html"; title: string; fileName: string; html: string; reports?: number };
  /** report.export with format csv or xlsx: the names of the tables, and the file as text (csv) or base64 (xlsx). */
  tables?: { format: "csv" | "xlsx"; fileName: string; names: string[]; text?: string; base64?: string };
  /** report.export for scope project: every bank, and why it has no report yet. */
  reportBanks?: ReportBank[];
  /** results.get: the last run per conduit, per position and per shielded circuit. */
  results?: ResultsSummary & { bankId: string; stale: boolean };
  changes?: { field: string; oldValue: unknown; newValue: unknown }[];
  libraryVersion?: string;
  libraryRowCount?: number;
  /** cable.pick with usableOnly: rows left out. */
  hiddenRowCount?: number;
  picker?: PickerState & { resolved: ResolvedCable | null };
  /** cable.pick with nominal. */
  nominal?: NominalState & { resolved: ResolvedCable | null };
}

export interface BankSummary {
  id: string;
  name: string;
  method: string;
  solveMode: string;
  conduitCount: number;
  cableCount: number;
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
  /** Why the engine refuses this row, or null. */
  problem: string | null;
  /** What the user should know about the row's values. */
  dataWarnings: string[];
}

export interface Session {
  revisionId: number;
  parsed: ParseResult | null;
  document: ProjectDocument | null;
  readOnly: boolean;
  readOnlyReason: "schema" | "over-cap" | null;
  undo: DocSnapshot[];
  redo: DocSnapshot[];
  /** Results worked out since the project was opened, by bank id. */
  results: Map<string, CachedResult>;
  /** The last run of each bank in full, for results.get. Never saved. */
  runs: Map<string, { inputHash: string; response: CommandResponse }>;
  now: () => string;
}

export function createSession(options?: { now?: () => string }): Session {
  return {
    revisionId: 0,
    parsed: null,
    document: null,
    readOnly: false,
    readOnlyReason: null,
    undo: [],
    redo: [],
    results: new Map(),
    runs: new Map(),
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
    const cap = overCapIssue(document.raw);
    session.readOnly = readOnly || cap != null;
    session.readOnlyReason = readOnly ? "schema" : cap ? "over-cap" : null;
    session.document = document;
    session.parsed = parsed;
    session.undo = [];
    session.redo = [];
    session.results = new Map();
    session.runs = new Map();
    session.revisionId += 1;
    const { problem } = overrideOf(document.raw);
    if (problem) parsed.warnings.push({ code: "STANDARDS", message: problem, path: "standardsOverride" });
    return {
      ok: parsed.ok,
      command,
      interfaceVersion: COMMAND_INTERFACE_VERSION,
      revisionId: session.revisionId,
      units: "si",
      warnings: cap ? [...parsed.warnings, cap] : parsed.warnings,
      errors: parsed.errors,
      assumptions: parsed.assumptions,
      project: parsed.project,
      banks: summaries(session),
      readOnly: session.readOnly,
      readOnlyReason: session.readOnlyReason,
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
  if (command === "document.set" || command === "batch" || isEditorCommand(command) || isReviewCommand(command)) {
    return writeCommand(session, request);
  }
  if (command === "undo" || command === "redo") {
    return historyCommand(session, command);
  }
  if (command === "cable.export" || command === "conduitType.export") return exportLibrary(session, request);
  if (command === "spacer.list") {
    return {
      ...base(session, command, true),
      libraryVersion: SPACER_LIBRARY_VERSION,
      spacers: listSpacers(allSpacers(session.document?.raw), request.spacer ?? {}),
    };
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
    const inFile = rawBanks(session.document?.raw).find((item) => item.id === bank.id);
    const placements = inFile ? spacerPlacements(session.document?.raw, inFile.bank) : [];
    return { ...base(session, command, true), bank, ...(placements.length ? { placements } : {}) };
  }
  if (command === "validate" || command === "calc.run") {
    if (session.readOnly) return base(session, command, false, [readOnlyIssue(session)]);
    const bank = findBank(session, request.bankId);
    const inputErrors = bankInputErrors(session, request.bankId);
    // A circuit or conduit that could not be read would be left out of the heat calculation, so it blocks the run.
    if (inputErrors.length > 0) return base(session, command, false, inputErrors, session.parsed.warnings);
    if (!bank) return base(session, command, false, [{ code: "BANK", message: "Bank not found." }]);
    const rawBank = bankOf(rawBanks(session.document?.raw), bank.id);
    if (rawBank) {
      const cap = overCapIssue({ banks: [rawBank.bank] });
      if (cap) return base(session, command, false, [cap]);
    }
    const layout = session.document ? bankLayout(session.document.raw, bank.id) : null;
    const geometry = session.document ? bankChecks(session.document.raw, bank.id) : { errors: [], warnings: [] };
    geometry.warnings.push(...(layout?.conduits ?? []).flatMap((conduit) =>
      conduit.hints.map((hint) => ({ code: "DUCT_CONTENTS", message: `Conduit ${conduit.id}: ${hint}`, path: conduit.id }))));
    const inFile = rawBanks(session.document?.raw).find((item) => item.id === bank.id);
    if (inFile) geometry.warnings.push(...spacerIssues(session.document?.raw, inFile.bank));
    const conduitChecks = layout && bank.installation !== "direct-buried-cable" ? ductChecks(layout, valuesFor(session.document?.raw)) : [];
    geometry.warnings.push(...ductCheckWarnings(conduitChecks), ...soilWarnings(bank), ...cableRhoWarnings(bank));
    if (rawBank) {
      geometry.warnings.push(...bankParallelWarnings(rawBank.bank, unitsOf(session.document?.raw), editorLibrary()?.row));
      const size = rawBankSize(rawBank.bank);
      if (largeModel(size)) geometry.warnings.push({ code: "LARGE_MODEL", message: largeModelMessage(size) });
    }
    if (geometry.errors.length > 0) {
      return { ...base(session, command, false, [...session.parsed.errors, ...geometry.errors], [...session.parsed.warnings, ...geometry.warnings]), conduitChecks };
    }
    const reinforcedBank = rawBank ? reinforcedSolverBank(bank, rawBank.bank, unitsOf(session.document?.raw)) : null;
    if (command === "validate") {
      const result = solveBank(bank, solveOptions(request));
      const reinforcedResult = reinforcedBank ? solveBank(reinforcedBank, solveOptions(request)) : undefined;
      return {
        ...base(session, command, session.parsed.ok && result.errors.length === 0 && (reinforcedResult?.errors.length ?? 0) === 0, [...session.parsed.errors, ...result.errors, ...reinforcedLabel(reinforcedResult?.errors ?? [])], [...session.parsed.warnings, ...geometry.warnings, ...result.warnings, ...reinforcedLabel(reinforcedResult?.warnings ?? [])]),
        assumptions: result.assumptions,
        result,
        reinforcedResult,
        method: result.method,
        verified: result.verified,
        conduitChecks,
      };
    }
    if (request.dryRun) {
      return {
        ...base(session, command, true, [], [...session.parsed.warnings, ...geometry.warnings, { code: "DRY_RUN", message: "Dry run: the bank was not solved." }]),
        bank,
        reinforcedBank,
        method: bank.method,
        verified: bank.method !== "iec-style",
        conduitChecks,
      };
    }
    const result = solveBank(bank, solveOptions(request));
    const reinforcedResult = reinforcedBank ? solveBank(reinforcedBank, solveOptions(request)) : undefined;
    return packCalcRun(session, result, geometry.warnings, conduitChecks, reinforcedResult, bank.id);
  }
  if (command === "review.list") return { ...base(session, command, true), review: reviewList(session.document?.raw) };
  if (command === "library.changes") {
    return { ...base(session, command, true), libraryChanges: libraryChanges(session.document?.raw, editorLibrary()) };
  }
  if (command === "results.check") return checkResults(session, request);
  if (command === "drawing.export") return exportDrawing(session, request);
  if (command === "report.export") return exportReport(session, request);
  if (command === "results.get") return getResults(session, request);
  return base(session, command, false, [{
    code: "NOT_IMPLEMENTED",
    message: `Command '${command}' is not in this build. Implemented: project.create, project.open, project.save, document.set, batch, ${EDITOR_COMMANDS.join(", ")}, review.list, ${REVIEW_COMMANDS.join(", ")}, undo, redo, cable.pick, cable.export, conduitType.export, spacer.list, bank.list, bank.get, validate, calc.run, results.get, report.export, results.check, library.changes, drawing.export.`,
  }]);
}

/** Codes of notes that are about the spacers or the size of the model, not about this case. */
const NOT_IN_REPORT = /^(SPACER_|REDUCER_|LARGE_MODEL|COMMENT_LENGTH|SCHEMA_)/;
const ofReinforced = (issue: Issue) => /^(REINFORCED|REBAR_)/.test(issue.code) || issue.message.startsWith("Reinforced: ");

export interface ReportBank {
  bankId: string;
  name: string;
  /** Null when the bank is ready. */
  problem: Issue | null;
  /** A run may make it ready. */
  canRun: boolean;
}

/** Why a bank has no report to give, or null when it has one. The first message names the bank. */
function reportProblem(session: Session, found: ReturnType<typeof rawBanks>[number]): Issue[] | null {
  const say = (code: string, message: string, more: Issue[] = []) => [{ code, message, path: found.name }, ...more];
  const errors = bankInputErrors(session, found.id);
  const bank = findBank(session, found.id);
  if (errors.length > 0 || !bank) return say("INPUTS", `Bank ${found.name} has inputs that are missing or cannot be read. Complete them, then export the report.`, errors);
  if (bank.method === "iec-style") return null;
  const last = session.runs.get(found.id);
  const stale = last?.response.result != null && last.inputHash !== inputHash(session.document?.raw, found.bank);
  if (!last?.response.result || stale) {
    const ready = executeCommand(session, { command: "calc.run", bankId: found.id, dryRun: true });
    if (!ready.ok) return say("BLOCKED", `Bank ${found.name} cannot be run: ${ready.errors[0]?.message ?? "it has errors."}`, ready.errors.slice(1));
    return stale
      ? say("RESULTS_STALE", `The inputs of bank ${found.name} changed after its last run. Run it again, then export the report.`)
      : say("NO_RESULTS", `Bank ${found.name} has no results. Run it, then export the report.`);
  }
  const { result, reinforcedResult } = last.response;
  if (!result!.normal?.final) return say("NOT_FINAL", `The last run of bank ${found.name} did not finish, so it has no results to report.`, result!.errors);
  if (reinforcedResult && !reinforcedResult.normal?.final) return say("NOT_FINAL", `The Reinforced variant of bank ${found.name} did not finish in the last run, so its appendix has no results. Settle it or turn the variant off, then run the bank and export the report.`, reinforcedLabel(reinforcedResult.errors));
  return null;
}

/**
 * Every bank's report in one document, in bank-list order. A bank that has
 * none stops the export and is named, unless the request leaves it out.
 */
function exportReports(session: Session, request: CommandRequest): CommandResponse {
  const { command } = request;
  const project = session.parsed?.project;
  const banks = rawBanks(session.document?.raw);
  if (!project || banks.length === 0) return base(session, command, false, [{ code: "BANK", message: "The project has no banks to report." }]);
  const reportBanks: ReportBank[] = banks.map((found) => {
    const problem = reportProblem(session, found)?.[0] ?? null;
    return { bankId: found.id, name: found.name, problem, canRun: problem != null && ["NO_RESULTS", "RESULTS_STALE", "NOT_FINAL"].includes(problem.code) };
  });
  const waiting = reportBanks.flatMap((item) => item.problem ?? []);
  const ready = reportBanks.filter((item) => !item.problem);
  if (ready.length === 0 || (waiting.length > 0 && !request.leaveOutNotReady)) return { ...base(session, command, false, waiting), reportBanks };
  const leftOut = waiting.map((issue) => ({ ...issue, message: `Left out. ${issue.message}` }));
  if (request.dryRun) return { ...base(session, command, true, [], leftOut), reportBanks };
  const pages: string[] = [];
  for (const { bankId } of ready) {
    const done = exportReport(session, { command, bankId, allPositions: request.allPositions });
    if (!done.report) return { ...base(session, command, false, done.errors), reportBanks };
    pages.push(done.report.html);
  }
  return { ...base(session, command, true, [], leftOut), reportBanks, report: joinReports(session, pages) };
}

/** One document from the reports of single banks. The page makes those one at a time, so that it can show progress. */
export function joinReports(session: Session, pages: readonly string[]): NonNullable<CommandResponse["report"]> {
  const page = projectReport(session.parsed!.project!, pages, session.now());
  return { format: "html", title: page.title, fileName: `${fileSafe(page.title)}.html`, html: page.html, reports: pages.length };
}

/** Why a file that can also be made without results has none. */
const NO_RESULTS_REASON: Record<string, string> = {
  INPUTS: "Some inputs are missing or cannot be read.",
  NO_RESULTS: "The bank has not been run.",
  RESULTS_STALE: "The inputs changed after the last run. Run the bank again to add its results.",
  NOT_FINAL: "The last run did not finish.",
};

/** What the tables of a bank are made from. */
type TableExport = (input: BankTablesInput, format: "csv" | "xlsx", title: string) => { names: string[]; text?: string; base64?: string };
let tableExportImpl: TableExport | null = null;

/** The HTML shell registers this. The headless runner does not. */
export function registerTableExport(impl: TableExport): void {
  tableExportImpl = impl;
}

/**
 * The tables of one bank as CSV or XLSX. The inputs can always be exported.
 * Results are added only from a finished run of the inputs as they stand, and
 * the file and the response both say when there are none.
 */
function exportTables(session: Session, request: CommandRequest, format: "csv" | "xlsx"): CommandResponse {
  const { command } = request;
  const refuse = (code: string, message: string) => base(session, command, false, [{ code, message }]);
  if (!tableExportImpl) return refuse("NOT_AVAILABLE", "The tables are exported from the HTML tool. This build has no cable library.");
  if ((request.scope ?? "bank") !== "bank") return refuse("SCOPE", "Tables are exported for one bank at a time. Give the scope as bank.");
  const { document } = session;
  const root = document?.raw;
  const banks = rawBanks(root);
  const found = request.bankId ? bankOf(banks, request.bankId) : banks[0];
  const project = session.parsed?.project;
  const layout = found ? bankLayout(root, found.id) : null;
  if (!document || !found || !project || !layout) return refuse("BANK", "Bank not found.");
  const iec = found.bank.method === "iec-style";
  const problem = iec ? null : reportProblem(session, found)?.[0] ?? null;
  const last = iec || problem ? undefined : session.runs.get(found.id)?.response;
  const unvalidatedPaths = unvalidatedThermalPaths(document.provenance, banks.indexOf(found), found.bank, unitsOf(session.document?.raw), editorLibrary()?.row);
  const noResults = problem ? NO_RESULTS_REASON[problem.code] ?? problem.message : null;
  const warnings = noResults ? [{ code: "NO_RESULTS", message: `The file has no results. ${noResults}`, path: found.name }] : [];
  if (request.dryRun) return base(session, command, true, [], warnings);
  const title = [project.number, layout.name, "tables", session.now().slice(0, 10)].filter(Boolean).join(" ");
  const made = tableExportImpl({
    project, raw: found.bank, path: found.path, layout, bank: findBank(session, found.id), noResults, unvalidatedPaths,
    run: last?.result ? { result: last.result, reinforced: last.reinforcedResult ?? null, summary: summarize(last.result, last.reinforcedResult, unvalidatedPaths.length > 0) } : null,
    ownCables: pickerCables(root, true),
    conduitTypes: allConduitTypes(root),
    checks: found.bank.installation === "direct-buried-cable" ? [] : ductChecks(layout, valuesFor(root)),
    at: session.now(),
  }, format, title);
  return {
    ...base(session, command, true, [], warnings),
    method: iec ? "iec-style" : "neher-mcgrath",
    verified: !iec,
    tables: { format, fileName: `${fileSafe(title)}.${format}`, ...made },
  };
}

/** One bank's report. It is made only from a finished run of the inputs as they stand, so a signed page never mixes two cases. */
function exportReport(session: Session, request: CommandRequest): CommandResponse {
  const command = request.command;
  const refuse = (code: string, message: string, errors: Issue[] = []) => base(session, command, false, [{ code, message }, ...errors]);
  if (request.format === "csv" || request.format === "xlsx") return exportTables(session, request, request.format);
  if ((request.format ?? "html") !== "html") return refuse("FORMAT", "Give the format as html for the report, which the browser prints to PDF, or as csv or xlsx for the tables.");
  if (request.scope === "project") return exportReports(session, request);
  if ((request.scope ?? "bank") !== "bank") return refuse("SCOPE", "Give the scope as bank or project.");
  const document = session.document;
  const root = document?.raw;
  const banks = rawBanks(root);
  const found = request.bankId ? bankOf(banks, request.bankId) : banks[0];
  const project = session.parsed?.project;
  const layout = found ? bankLayout(root, found.id) : null;
  if (!document || !found || !project || !layout) return refuse("BANK", "Bank not found.");
  const problems = reportProblem(session, found);
  if (problems) return base(session, command, false, problems);
  if (request.dryRun) return base(session, command, true);
  const bank = findBank(session, found.id)!;
  const unvalidatedPaths = unvalidatedThermalPaths(document.provenance, banks.indexOf(found), found.bank, unitsOf(session.document?.raw), editorLibrary()?.row);
  const iec = bank.method === "iec-style";
  const last = iec ? undefined : session.runs.get(found.id);
  const result = last?.response.result;
  const loaded = (of: NormalizedBank | null) => {
    const loads = !of || !result || result.solveMode === "C" ? null : loadedBank(of);
    const atLoad = loads && "bank" in loads ? solveBank(loads.bank, { ...solveOptions(request), b8Comparison: false }) : null;
    return { atLoad, atLoadNote: loads && "note" in loads ? loads.note : atLoad && !atLoad.normal?.final ? "No max conductor temperature at load: that calculation did not settle at the entered loads." : null };
  };
  const seen = new Set<string>();
  const notes = (last?.response.warnings ?? []).filter((issue) => {
    const elsewhere = /^banks\[(\d+)\]/.exec(issue.path ?? "");
    if (NOT_IN_REPORT.test(issue.code) || (elsewhere && Number(elsewhere[1]) !== found.index) || seen.has(issue.message)) return false;
    seen.add(issue.message);
    return true;
  });
  const warnings = notes.filter((issue) => !ofReinforced(issue));
  // Without a concrete envelope there is no Reinforced variant to solve, and so no appendix.
  const reinforcedBank = reinforcedSolverBank(bank, found.bank, unitsOf(root));
  const reinforcedLayout = reinforcedBank ? bankLayout(root, found.id, "reinforced") : null;
  const again = last?.response.reinforcedResult;
  const page = bankReport({
    project, bank, raw: found.bank, path: found.path, layout,
    run: last && result ? { result, summary: summarize(result, null, unvalidatedPaths.length > 0), warnings, inputHash: last.inputHash } : null,
    ...loaded(bank),
    checks: bank.installation === "direct-buried-cable" ? [] : ductChecks(layout, valuesFor(root)),
    provenance: document.provenance,
    unvalidatedPaths,
    ownCables: pickerCables(root, true),
    library: editorLibrary(),
    conduitTypes: allConduitTypes(root),
    override: overrideOf(root).override,
    reinforced: reinforcedLayout ? {
      layout: reinforcedLayout,
      run: again ? { result: again, summary: summarize(again, null, unvalidatedPaths.length > 0) } : null,
      ...loaded(again ? reinforcedBank : null),
      warnings: notes.filter((issue) => ofReinforced(issue) && !warnings.some((basic) => `Reinforced: ${basic.message}` === issue.message)),
    } : null,
    at: session.now(),
    allPositions: request.allPositions === true,
  });
  return {
    ...base(session, command, true),
    method: bank.method,
    verified: !iec,
    report: { format: "html", title: page.title, fileName: `${fileSafe(page.title)}.html`, html: page.html },
  };
}

/** The last run of a bank. Inputs changed since are said, and a run that did not settle has no numbers. */
function getResults(session: Session, request: CommandRequest): CommandResponse {
  const raw = session.document?.raw;
  const banks = rawBanks(raw);
  const found = request.bankId ? bankOf(banks, request.bankId) : banks[0];
  if (!found) return base(session, "results.get", false, [{ code: "BANK", message: "Bank not found." }]);
  const run = session.runs.get(found.id);
  if (!run?.response.result) return base(session, "results.get", false, [{ code: "NO_RESULTS", message: `Bank ${found.name} has not been run since the project was opened. Use calc.run first.`, path: found.name }]);
  const { response } = run;
  const stale = run.inputHash !== inputHash(raw, found.bank);
  const unvalidated = unvalidatedThermalPaths(session.document?.provenance ?? [], banks.indexOf(found), found.bank, unitsOf(session.document?.raw), editorLibrary()?.row).length > 0;
  const summary = summarize(response.result!, response.reinforcedResult, unvalidated);
  return {
    ...base(session, "results.get", response.ok, response.errors, [
      ...(stale ? [{ code: "RESULTS_STALE", message: `The inputs of bank ${found.name} changed after this run. Run it again before using the results.`, path: found.name }] : []),
      ...response.warnings,
    ]),
    assumptions: response.assumptions,
    method: summary.method,
    verified: summary.verified,
    conduitChecks: response.conduitChecks,
    results: { bankId: found.id, stale, ...summary },
  };
}

/** Holds a result for the next save, with the inputs as they are now. */
function keepResult(session: Session, bankId: string, result: BankSolveReport, reinforced?: BankSolveReport): void {
  const raw = session.document?.raw;
  const found = rawBanks(raw).find((item) => item.id === bankId);
  const kept = found ? cacheResult(raw, found.bank, result, session.now(), reinforced) : null;
  if (kept) session.results.set(bankId, kept);
}

/** The document with the built-in data it uses and its last results. A file from a newer version is copied as it is. */
function withKeptData(session: Session, saved: unknown): unknown {
  if (session.readOnly || typeof saved !== "object" || saved === null || Array.isArray(saved)) return saved;
  const { dataSnapshot: _, resultsCache: __, ...rest } = saved as Record<string, unknown>;
  const results = resultsCache(saved, session.results);
  return { ...rest, dataSnapshot: dataSnapshot(saved, editorLibrary()), ...(results ? { resultsCache: results } : {}) };
}

/**
 * Works the saved results out again and lists the ones that differ. With
 * dryRun nothing is solved: `savedResults` names the banks to solve, and the
 * page does that in a worker and calls checkSaved.
 */
function checkResults(session: Session, request: CommandRequest): CommandResponse {
  const raw = session.document?.raw;
  const warnings: Issue[] = [];
  const toSolve: string[] = [];
  const saved = cachedIn(raw);
  for (const { bank, id, name } of session.readOnly ? [] : rawBanks(raw)) {
    const before = saved.get(id);
    if (!before) continue;
    if (before.inputHash !== inputHash(raw, bank)) {
      warnings.push({ code: "RESULTS_INPUTS", message: `The inputs of bank ${name} were changed outside the tool after its results were saved, so the saved results are not used.`, path: name });
      continue;
    }
    toSolve.push(id);
    if (request.dryRun) continue;
    const ready = executeCommand(session, { command: "calc.run", bankId: id, dryRun: true });
    const report = ready.ok && ready.bank ? solveBank(ready.bank, solveOptions(request)) : null;
    const reinforced = report && ready.reinforcedBank ? solveBank(ready.reinforcedBank, solveOptions(request)) : undefined;
    warnings.push(...checkSaved(raw, id, report, reinforced));
  }
  return { ...base(session, "results.check", true, [], warnings), ...(request.dryRun ? { savedResults: toSolve } : {}) };
}
/** Pack a worker result into the same calc.run response the main-thread command returns. */
export function packCalcRun(
  session: Session,
  result: BankSolveReport,
  geometryWarnings: Issue[] = [],
  conduitChecks?: CommandResponse["conduitChecks"],
  reinforcedResult?: BankSolveReport,
  /** The bank it belongs to. The next save then carries the result, so the document must not have changed since the run started. */
  bankId?: string,
): CommandResponse {
  if (bankId) keepResult(session, bankId, result, reinforcedResult);
  session.revisionId += 1;
  const inputs = bankId ? rawBanks(session.document?.raw).find((item) => item.id === bankId) : undefined;
  const response: CommandResponse = {
    ok: result.ok && (reinforcedResult?.ok ?? true),
    command: "calc.run",
    interfaceVersion: COMMAND_INTERFACE_VERSION,
    revisionId: session.revisionId,
    units: "si",
    warnings: [...(session.parsed?.warnings ?? []), ...geometryWarnings, ...result.warnings, ...reinforcedLabel(reinforcedResult?.warnings ?? [])],
    errors: [...(session.parsed?.errors ?? []), ...result.errors, ...reinforcedLabel(reinforcedResult?.errors ?? [])],
    assumptions: [...(session.parsed?.assumptions ?? []), ...result.assumptions, ...nominalAssumptions(rawList(inputs?.bank.circuits), unitsOf(session.document?.raw), editorLibrary()), ...offeredAssumptions(rawList(inputs?.bank.circuits), unitsOf(session.document?.raw), editorLibrary()?.row)],
    result,
    reinforcedResult,
    method: result.method,
    verified: result.verified,
    conduitChecks,
  };
  if (inputs) session.runs.set(inputs.id, { inputHash: inputHash(session.document?.raw, inputs.bank), response });
  return response;
}

/** The project's cable rows as CSV, in project units unless the request names others. */
function exportLibrary(session: Session, request: CommandRequest): CommandResponse {
  const units = request.units ?? (session.parsed?.project?.units === "si" ? "si" : "us");
  const conduits = request.command === "conduitType.export";
  const file = (fileName: string, text: string) => ({ ...base(session, request.command, true), csv: { fileName, text } });
  if (request.template) return conduits ? file("conduit-template.csv", conduitTemplate(units)) : file("cable-template.csv", vendorTemplate(units));
  if (!session.document) return base(session, request.command, false, [{ code: "NO_PROJECT", message: "Open a project before this command." }]);
  const name = fileSafe(session.parsed?.project?.name ?? "project");
  const raw = session.document.raw;
  return conduits ? file(`${name}-conduits.csv`, writeConduitCsv(projectConduitTypes(raw), units)) : file(`${name}-cables.csv`, writeVendorCsv(projectCables(raw), units));
}

function cableIssuesOf(session: Session, request: CommandRequest): CellIssue[] {
  if (request.csv != null) return readVendorCsv(String(request.csv)).issues;
  const rows = projectCables(session.document?.raw);
  const row = request.command === "cable.update" ? rows.find((item) => item.type_id === request.id) : rows.at(-1);
  const check = row ? checkVendorRow(row) : null;
  return check ? [...check.errors, ...check.notes] : [];
}

/** One bank's cross-section. The heat map is not drawn in this build. */
function exportDrawing(session: Session, request: CommandRequest): CommandResponse {
  const command = request.command;
  const refuse = (code: string, message: string) => base(session, command, false, [{ code, message }]);
  if (request.scope === "project") return exportDrawings(session, request);
  if ((request.scope ?? "bank") !== "bank") return refuse("SCOPE", "Give the scope as bank or project.");
  const format = request.format ?? "svg";
  if (format === "png") return refuse("FORMAT", "PNG is made in the app window. Ask for svg here.");
  if (format !== "svg" && format !== "dxf") return refuse("FORMAT", `'${format}' is not a drawing format. Ask for svg or dxf.`);
  const banks = rawBanks(session.document?.raw);
  const found = request.bankId ? bankOf(banks, request.bankId) : banks[0];
  const layout = found ? bankLayout(session.document?.raw, found.id) : null;
  const summary = summaries(session).find((item) => item.id === found?.id);
  if (!layout || !summary) return refuse("BANK", "Bank not found.");
  const options = new Set<DxfOption>();
  for (const layer of request.layers ?? []) {
    const known = DXF_OPTIONS.find((item) => item === layer);
    if (!known) return refuse("LAYER", `There is no layer '${layer}'. Ask for ${DXF_OPTIONS.join(", ")}.`);
    if (known === "heat-map" && summary.solveMode === "B") return refuse("HEAT_MAP", "A mode B bank has no heat map, so it cannot be exported.");
    if (format !== "dxf") return refuse(known === "heat-map" ? "HEAT_MAP" : "LAYER", `The ${known} layer is only in a DXF drawing. Ask for dxf.`);
    if (known !== "comments" && summary.method === "iec-style") return refuse(known === "heat-map" ? "HEAT_MAP" : "NO_RESULTS", "IEC-style, unverified. No calculation is run for this method, so there are no results to draw.");
    options.add(known);
  }
  const units = session.parsed?.project?.units === "si" ? "si" : "us";
  const missing = found!.bank.conduits && rawList(found!.bank.conduits).length - layout.conduits.length;
  const notDrawn = missing ? [{ code: "NOT_DRAWN", message: `${missing} of the conduits have no size or position yet and are not drawn.` }] : [];
  if (format === "dxf") return exportDxf(session, request, found!, options, summary);
  const drawn = bankSvg(layout, units, session.parsed?.project?.name ?? "", null, null, ABOUT.alphaShort);
  if (!drawn) return refuse("EMPTY", "The bank has nothing to draw yet.");
  const reinforcedLayout = bankLayout(session.document?.raw, found!.id, "reinforced");
  const stacked = reinforcedLayout?.variant === "reinforced" && reinforcedLayout.envelope
    ? bankSvg(layout, units, session.parsed?.project?.name ?? "", reinforcedLayout, null, ABOUT.alphaShort)
    : drawn;
  return {
    ...base(session, command, true, [], notDrawn),
    method: summary.method,
    verified: summary.method === "neher-mcgrath",
    drawing: { format: "svg", fileName: `${fileSafe(layout.name)}.svg`, ...(stacked ?? drawn) },
  };
}

export type DxfPackaging = "combined" | "individual";

export interface DrawnBank {
  bankId: string;
  name: string;
  /** Null when the bank has nothing to draw yet. */
  fileName: string | null;
  blocks: string[];
  /** Why the bank has no current results, or null. It is drawn all the same. */
  problem: Issue | null;
  /** Layers that were asked for and are not in this bank's drawing. */
  leftOut: DxfOption[];
}

export interface ProjectDrawing {
  packaging: DxfPackaging;
  files: { name: string; text: string }[];
  /** For individual files that are delivered as one. */
  zipName: string;
  banks: DrawnBank[];
}

/** Every bank as DXF. A bank with no current results is named and drawn without them. */
function exportDrawings(session: Session, request: CommandRequest): CommandResponse {
  const { command } = request;
  const refuse = (code: string, message: string) => base(session, command, false, [{ code, message }]);
  const document = session.document;
  const banks = rawBanks(document?.raw);
  if (!document || banks.length === 0) return refuse("BANK", "The project has no banks to draw.");
  if ((request.format ?? "dxf") !== "dxf") return refuse("FORMAT", "The drawings of all banks are exported as DXF only.");
  const stored = isRaw(document.raw) && isRaw(document.raw.project) ? document.raw.project.dxfPackaging : undefined;
  const packaging = request.packaging ?? (stored === "individual" ? "individual" : "combined");
  if (packaging !== "combined" && packaging !== "individual") return refuse("PACKAGING", "Give the packaging as combined or individual.");
  const options = new Set<DxfOption>();
  for (const layer of request.layers ?? []) {
    const known = DXF_OPTIONS.find((item) => item === layer);
    if (!known) return refuse("LAYER", `There is no layer '${layer}'. Ask for ${DXF_OPTIONS.join(", ")}.`);
    options.add(known);
  }
  const projectName = session.parsed?.project?.name ?? "";
  const names = drawingFileNames(projectName, banks.map((found) => found.name));
  const combinedName = `${projectPart(projectName)}.dxf`;
  const taken = new Set<string>();
  const warnings: Issue[] = [];
  const all: DxfBlock[] = [];
  const files: ProjectDrawing["files"] = [];
  const drawn = banks.map((found, i): DrawnBank => {
    const say = (code: string, message: string) => warnings.push({ code, message: `Bank ${found.name}: ${message}`, path: found.name });
    const summary = summaries(session).find((item) => item.id === found.id)!;
    const iec = summary.method === "iec-style";
    const problem = reportProblem(session, found)?.[0] ?? null;
    const reason = problem ? NO_RESULTS_REASON[problem.code] ?? problem.message : "";
    if (problem) say(problem.code, reason);
    const allowed = new Set([...options].filter((layer) => layer === "comments" || (!iec && !problem && !(layer === "heat-map" && summary.solveMode === "B"))));
    const leftOut = [...options].filter((layer) => !allowed.has(layer));
    // The warning about the results says it for a bank with a problem.
    if (!problem) for (const layer of leftOut) {
      const why = iec ? "IEC-style, unverified, has no results" : "mode B has no heat map";
      say("LAYER_LEFT_OUT", `drawn without the ${layer} layer, because ${why}.`);
    }
    const sheets = bankSheets(session, found, allowed, packaging === "combined" ? taken : new Set());
    for (const issue of sheets.warnings) say(issue.code, issue.message);
    if (sheets.blocks.length === 0) say("EMPTY", "it has nothing to draw yet and is not in the export.");
    else if (packaging === "combined") all.push(...sheets.blocks);
    else if (!request.dryRun) files.push({ name: names[i]!, text: blocksDxf(sheets.blocks)! });
    return {
      bankId: found.id,
      name: found.name,
      fileName: sheets.blocks.length === 0 ? null : packaging === "combined" ? combinedName : names[i]!,
      blocks: sheets.blocks.map((block) => block.name),
      problem: problem && { ...problem, message: reason },
      leftOut,
    };
  });
  if (drawn.every((bank) => bank.fileName == null)) return { ...base(session, command, false, [{ code: "EMPTY", message: "No bank has anything to draw yet." }], warnings) };
  if (packaging === "combined" && !request.dryRun) files.push({ name: combinedName, text: blocksDxf(all)! });
  if (!request.dryRun && !session.readOnly && stored !== packaging && isRaw(document.raw) && isRaw(document.raw.project)) {
    // A display preference: saved with the project, with no undo step and no line in the revision log.
    document.raw = { ...document.raw, project: { ...document.raw.project, dxfPackaging: packaging } };
  }
  return {
    ...base(session, command, true, [], warnings),
    verified: summaries(session).every((bank) => bank.method === "neher-mcgrath"),
    projectDrawing: { packaging, files, zipName: `${projectPart(projectName)}_DXF.zip`, banks: drawn },
  };
}

/** The blocks of a bank, and what could not be drawn. Results are for a bank whose run is current: ask reportProblem first. */
function bankSheets(session: Session, found: ReturnType<typeof rawBanks>[number], options: ReadonlySet<DxfOption>, taken: Set<string>): { blocks: DxfBlock[]; warnings: Issue[] } {
  const { raw, provenance } = session.document!;
  const layout = bankLayout(raw, found.id)!;
  let run: BankDxfInput["run"] = null;
  if (options.has("results") || options.has("heat-map")) {
    const last = session.runs.get(found.id)!.response;
    const unvalidated = unvalidatedThermalPaths(provenance, found.index, found.bank, unitsOf(session.document?.raw), editorLibrary()?.row).length > 0;
    const bank = findBank(session, found.id)!;
    run = { summary: summarize(last.result!, last.reinforcedResult, unvalidated), ambientC: bank.ambientEarthC };
  }
  const missing = rawList(found.bank.conduits).length - layout.conduits.length;
  const loose = layout.conduits.flatMap((conduit) => conduit.cables).filter((cable) => !cable.center).length;
  const blocks = bankBlocks({
    layout,
    reinforced: bankLayout(raw, found.id, "reinforced"),
    units: session.parsed?.project?.units === "si" ? "si" : "us",
    projectName: session.parsed?.project?.name ?? "",
    method: summaries(session).find((item) => item.id === found.id)?.method === "iec-style" ? "IEC-style, unverified" : "Neher-McGrath",
    buried: String(found.bank.installation ?? "").startsWith("direct-buried"),
    options,
    circuitComments: rawList(found.bank.circuits).map((circuit) => ({ id: String(circuit.id ?? ""), comment: String(circuit.comment ?? "") })),
    run,
  }, taken);
  return {
    blocks,
    warnings: [
      ...(missing > 0 ? [{ code: "NOT_DRAWN", message: `${missing} of the conduits have no size or position yet and are not drawn.` }] : []),
      ...(loose ? [{ code: "NOT_DRAWN", message: `${loose} of the cables do not fit in their conduit and are not drawn.` }] : []),
    ],
  };
}

/** The bank as DXF. Results go in only from a finished run of the inputs as they stand. */
function exportDxf(session: Session, request: CommandRequest, found: ReturnType<typeof rawBanks>[number], options: ReadonlySet<DxfOption>, summary: BankSummary): CommandResponse {
  const { command } = request;
  if (options.has("results") || options.has("heat-map")) {
    const problem = reportProblem(session, found)?.[0];
    if (problem) return base(session, command, false, [{ code: problem.code, message: `The drawing cannot show results. ${NO_RESULTS_REASON[problem.code] ?? problem.message}` }]);
  }
  const { blocks, warnings } = bankSheets(session, found, options, new Set());
  const text = blocksDxf(blocks);
  if (!text) return base(session, command, false, [{ code: "EMPTY", message: "The bank has nothing to draw yet." }]);
  const layers = [...new Set(blocks.flatMap((block) => block.items.map((item) => item.layer)))];
  return {
    ...base(session, command, true, [], warnings),
    method: summary.method,
    verified: summary.method === "neher-mcgrath",
    ...(request.dryRun ? {} : { dxf: { fileName: `${fileSafe(found.name)}.dxf`, text, blocks: blocks.map((block) => block.name), layers } }),
  };
}

function fileSafe(name: string): string {
  return name.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, "-").replace(/^[. ]+|[. ]+$/g, "") || "bank";
}

function writeCommand(session: Session, request: CommandRequest): CommandResponse {
  const command = request.command;
  if (!session.document) return base(session, command, false, [{ code: "NO_PROJECT", message: "Open a project before this command." }]);
  if (session.readOnly) return base(session, command, false, [readOnlyIssue(session)]);
  if (command === "batch" && !Array.isArray(request.commands)) {
    return base(session, command, false, [{ code: "BATCH", message: "A batch needs a commands array." }]);
  }
  const target = command === "bank.delete"
    ? (request.bankId ? bankOf(summaries(session), request.bankId) : summaries(session)[0])
    : undefined;
  const removed = target ? { removed: { conduits: target.conduitCount, circuits: target.circuitCount } } : {};
  const commands = command === "batch" ? request.commands ?? [] : [request];
  const meta = { author: authorOf(request), summary: request.summary, nextRevisionId: String(session.revisionId + 1), at: session.now() };
  const outcome = isReviewCommand(command) ? applyReviewCommand(session.document, request, meta) : applyWrites(session.document, commands, meta);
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
    ...(command.startsWith("cable.") ? { cableIssues: cableIssuesOf(session, request) } : {}),
    ...(command === "conduitType.add" && request.csv != null ? { conduitIssues: readConduitCsv(String(request.csv)).issues } : {}),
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

const OVER_CAP_READ_ONLY: Issue = {
  code: "READ_ONLY",
  message: "This file is over the hard cap of 500 conduits or 1,500 cables. It is open for reading only, and runs are blocked.",
};

function readOnlyIssue(session: Session): Issue {
  return session.readOnlyReason === "over-cap" ? OVER_CAP_READ_ONLY : READ_ONLY;
}

function solveOptions(request: CommandRequest): { maxIterations: number; timeCapMs: number } {
  const maxIterations = Number.isFinite(request.maxIterations) && (request.maxIterations ?? 0) > 0 ? Math.round(request.maxIterations!) : DEFAULT_MAX_ITERATIONS;
  const timeCapMs = Number.isFinite(request.timeCapMs) && (request.timeCapMs ?? 0) > 0 ? Math.round(request.timeCapMs!) : DEFAULT_TIME_CAP_MS;
  return { maxIterations, timeCapMs };
}

/** Read errors that belong to one bank, whether or not the bank could be read at all. */
function bankInputErrors(session: Session, bankId: string | undefined): Issue[] {
  const banks = rawBanks(session.document?.raw);
  const found = bankId ? bankOf(banks, bankId) : banks[0];
  if (!found) return [];
  // The parser names a single 'bank' object banks[0].
  const at = `banks[${found.index}]`;
  return (session.parsed?.errors ?? []).filter((issue) => issue.path === at || issue.path?.startsWith(`${at}.`));
}

function findBank(session: Session, bankId: string | undefined): NormalizedBank | null {
  const banks = session.parsed?.banks ?? [];
  if (!bankId) return banks[0] ?? null;
  return bankOf(banks, bankId) ?? null;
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
      cableCount: rawBankSize(bank).cables,
      circuitCount: parsed?.circuits.length ?? rawList(bank.circuits).length,
    };
  });
}

function base(session: Session, command: string, ok: boolean, errors: Issue[] = [], warnings: Issue[] = []): CommandResponse {
  return { ok, command, interfaceVersion: COMMAND_INTERFACE_VERSION, revisionId: session.revisionId, units: "si", warnings, errors };
}
