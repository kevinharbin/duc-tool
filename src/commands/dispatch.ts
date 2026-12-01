// SPDX-License-Identifier: GPL-3.0-only
/**
 * JSON-in / JSON-out command stub. Core spec section 6.
 * Enough to open a project, read one bank and run it. Other commands
 * return NOT_IMPLEMENTED so the contract is visible without pretending
 * the editor exists.
 */

import { solveBank, type BankSolveReport } from "../engine/solve.ts";
import type { PickerState } from "../library/picker.ts";
import type { RacComputation } from "../library/rac.ts";
import type { RowLabel } from "../library/types.ts";
import type { NormalizedBank } from "../engine/types.ts";
import {
  isProvenanceTag,
  loadDocument,
  saveDocument,
  setInput,
  type LibraryRef,
  type ProjectDocument,
  type ProvenanceEntry,
  type ProvenanceTag,
  type RevisionEntry,
} from "../schema/document.ts";
import { parseProject, type ParseResult, type ProjectHeader } from "../schema/parse.ts";
import type { Issue } from "../engine/types.ts";

export interface CommandRequest {
  command: string;
  project?: unknown;
  bankId?: string;
  dryRun?: boolean;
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
  revisionId: number;
  units: "si";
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
}

export interface Session {
  revisionId: number;
  parsed: ParseResult | null;
  document: ProjectDocument | null;
}

export function createSession(): Session {
  return { revisionId: 0, parsed: null, document: null };
}

export function executeCommand(session: Session, request: CommandRequest): CommandResponse {
  const command = request.command;
  if (command === "project.open") {
    const document = loadDocument(request.project);
    const parsed = parseProject(request.project);
    parsed.warnings = [...document.warnings, ...parsed.warnings];
    session.document = document;
    session.parsed = parsed;
    session.revisionId += 1;
    return {
      ok: parsed.ok,
      command,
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
  if (command === "document.set") {
    if (!session.document) return base(session, command, false, [{ code: "NO_PROJECT", message: "Open a project before this command." }]);
    const tag = request.provenance == null ? "user" : request.provenance;
    if (!isProvenanceTag(tag)) {
      return base(session, command, false, [{ code: "PROVENANCE", message: "provenance must be library, user, import, default, or [N#]." }]);
    }
    const result = setInput(session.document, request.path ?? "", request.value, tag as ProvenanceTag);
    if (!result.ok) return base(session, command, false, [{ code: result.code, message: result.message }]);
    const parsed = reparse(session);
    return {
      ...base(session, command, parsed.ok, parsed.errors, parsed.warnings),
      assumptions: parsed.assumptions,
      project: parsed.project,
      banks: parsed.banks.map(summary),
      provenance: session.document.provenance,
      revisionLog: session.document.revisionLog,
      libraryRefs: session.document.libraryRefs,
      changes: [{ field: request.path ?? "", oldValue: result.oldValue, newValue: request.value }],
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
    message: `Command '${command}' is not in this build. Implemented: project.open, project.save, document.set, cable.pick, bank.list, bank.get, validate, calc.run.`,
  }]);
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
  return { ok, command, revisionId: session.revisionId, units: "si", warnings, errors };
}
