// SPDX-License-Identifier: GPL-3.0-only
/**
 * Document writes for the command core. Applies to a clone so a failed
 * batch or a dry run leaves the session document untouched.
 */

import {
  appendRevisionEntry,
  isProvenanceTag,
  provenanceAt,
  refresh,
  setInput,
  type ProjectDocument,
  type RevisionEntry,
} from "../schema/document.ts";
import { applyReview, documentChanges, followRenames, REVIEW_COMMANDS, writeOutLog, type ReviewRequest } from "./review.ts";
import { rawRevisionLog } from "./history.ts";
import { unitsOf } from "../schema/layout.ts";
import { withUnits } from "../schema/unit-fields.ts";
import { spacerWrites } from "../library/array-layout.ts";
import { commentProblem, expandEditorCommand, isEditorCommand, written, type EditorRequest } from "./editor.ts";
import { refuseCapIssue } from "./size.ts";

export interface WriteCommand extends EditorRequest {
  path?: string;
  value?: unknown;
  provenance?: string;
}

export const DEFAULT_AUTHOR = "Kevin (UI)";

export interface FieldChange {
  field: string;
  oldValue: unknown;
  newValue: unknown;
}

export interface WriteSuccess {
  ok: true;
  changes: FieldChange[];
  revisionEntry: RevisionEntry | null;
  document: ProjectDocument;
  committed: boolean;
}

export interface WriteFailure {
  ok: false;
  code: string;
  message: string;
  path?: string;
}

export function authorOf(request: { author?: string }): string {
  const author = request.author?.trim();
  return author ? author : DEFAULT_AUTHOR;
}

/** Authors such as "Grok CLI (MCP)" stay unreviewed until a person accepts them. */
export function reviewStatusFor(author: string): string | null {
  return author.includes("(MCP)") ? "unreviewed" : null;
}

export function applyWrites(
  source: ProjectDocument,
  commands: WriteCommand[],
  meta: { author: string; summary?: string; nextRevisionId: string; at: string },
): WriteSuccess | WriteFailure {
  if (commands.length === 0) {
    return { ok: true, changes: [], revisionEntry: null, document: source, committed: false };
  }
  const doc = cloneDocument(source);
  const changes: FieldChange[] = [];
  for (const command of commands) {
    let steps = [command];
    let own = false;
    if ((command?.command === "standards.load" || command?.command === "standards.clear") && reviewStatusFor(meta.author) != null) {
      return { ok: false, code: "STANDARDS_LOCKED", message: "Standards values can only be replaced by a person in the app." };
    }
    if (command?.command === "library.update" && reviewStatusFor(meta.author) != null) {
      return { ok: false, code: "LIBRARY_LOCKED", message: "Built-in data that changed since the file was saved can only be taken over by a person in the app." };
    }
    if (command != null && isEditorCommand(command.command)) {
      const expanded = expandEditorCommand(doc.raw, command);
      if (!expanded.ok) return expanded;
      own = true;
      steps = expanded.writes.map(({ keepTag, ...write }) => ({
        command: "document.set",
        ...write,
        provenance: keepTag ? provenanceAt(doc, write.path) : write.provenance ?? command.provenance,
      }));
    }
    for (const step of steps) {
      if (!own && isKeptByTool(step?.path)) {
        return { ok: false, code: "LOCKED", message: `${String(step.path)} is kept by the tool and cannot be set.`, path: step.path };
      }
      const applied = applyOne(doc, step);
      if (!applied.ok) return applied;
      if (applied.change) changes.push(applied.change);
    }
    const held = holdBySpacers(doc, changes);
    if (held) return held;
  }
  if (!sameJson(rawRevisionLog(source.raw), rawRevisionLog(doc.raw))) {
    return { ok: false, code: "LOCKED", message: "The revision log is kept by the tool and cannot be set.", path: "project.revisionLog" };
  }
  if (changes.length === 0) {
    return { ok: true, changes: [], revisionEntry: null, document: source, committed: false };
  }
  const cap = refuseCapIssue(doc.raw);
  if (cap) {
    return { ok: false, code: "MODEL_CAP", message: cap.message, path: cap.path };
  }
  const revisionEntry: RevisionEntry = {
    id: meta.nextRevisionId,
    author: meta.author,
    summary: meta.summary?.trim() || summaryFrom(changes),
    reviewStatus: reviewStatusFor(meta.author),
    at: meta.at,
  };
  const difference = followLog(source, doc);
  if (revisionEntry.reviewStatus) revisionEntry.changes = difference.changes;
  appendRevisionEntry(doc, revisionEntry);
  return { ok: true, changes, revisionEntry, document: doc, committed: true };
}

/** A vendor spacer holds its conduits, so their positions follow every change. */
function holdBySpacers(doc: ProjectDocument, changes: FieldChange[]): WriteFailure | null {
  for (const write of spacerWrites(doc.raw, (metres) => written(metres, unitsOf(doc.raw)))) {
    const applied = applyOne(doc, { command: "document.set", ...write, provenance: "library" });
    if (!applied.ok) return applied;
    if (applied.change) changes.push(applied.change);
  }
  return null;
}

/** What a write changed. Changes not reviewed yet follow renames and a unit switch, so they still mean the same. */
function followLog(source: ProjectDocument, doc: ProjectDocument): ReturnType<typeof documentChanges> {
  const units = unitsOf(source.raw);
  const switched = units !== unitsOf(doc.raw);
  if (switched) writeOutLog(doc.raw, units);
  const difference = documentChanges(switched ? withUnits(source.raw, units) : source.raw, doc.raw);
  followRenames(doc.raw, difference.renames);
  return difference;
}

/** Accepts, reverts or closes AI changes. One undo step, like any other write. */
export function applyReviewCommand(source: ProjectDocument, command: WriteCommand, meta: { author: string; nextRevisionId: string; at: string }): WriteSuccess | WriteFailure {
  if (reviewStatusFor(meta.author) != null) return { ok: false, code: "REVIEW_LOCKED", message: "AI changes are reviewed by a person in the app." };
  const doc = cloneDocument(source);
  const done = applyReview(doc.raw, command as ReviewRequest);
  if (!done.ok) return done;
  const changes: FieldChange[] = [];
  for (const write of done.writes) {
    const { keepTag, ...step } = write;
    const applied = applyOne(doc, { command: "document.set", ...step, provenance: keepTag ? provenanceAt(doc, write.path) : write.provenance });
    if (!applied.ok) return applied;
    if (applied.change) changes.push(applied.change);
  }
  const held = holdBySpacers(doc, changes);
  if (held) return held;
  if (done.check && !done.check(doc.raw)) {
    return { ok: false, code: "REVIEW", message: "The duct spacer of this bank sets the position of its conduits. Revert the change to the spacer or the array instead." };
  }
  const cap = refuseCapIssue(doc.raw);
  if (cap) return { ok: false, code: "MODEL_CAP", message: cap.message, path: cap.path };
  followLog(source, doc);
  const revisionEntry = changes.length > 0 ? { id: meta.nextRevisionId, author: meta.author, summary: done.summary, reviewStatus: null, at: meta.at } : null;
  if (revisionEntry) appendRevisionEntry(doc, revisionEntry);
  else refresh(doc);
  return { ok: true, changes, revisionEntry, document: doc, committed: true };
}

export function isReviewCommand(command: unknown): boolean {
  return typeof command === "string" && REVIEW_COMMANDS.includes(command);
}

/** The snapshot, the saved results and the standards data are not inputs. */
function isKeptByTool(path: unknown): boolean {
  return typeof path === "string" && /^\s*(dataSnapshot|resultsCache|standardsOverride)(?![A-Za-z0-9_])/.test(path);
}

function applyOne(doc: ProjectDocument, request: WriteCommand): { ok: true; change: FieldChange | null } | WriteFailure {
  if (request == null || typeof request !== "object" || typeof request.command !== "string") {
    return { ok: false, code: "BATCH", message: "Each batch operation must be a command object." };
  }
  if (request.command !== "document.set") {
    return {
      ok: false,
      code: "BATCH",
      message: `A batch only applies document.set and the bank editing commands. '${request.command}' is not a document write.`,
    };
  }
  const tagText = request.provenance == null ? "user" : request.provenance;
  if (typeof tagText !== "string" || !isProvenanceTag(tagText)) {
    return { ok: false, code: "PROVENANCE", message: "provenance must be library, user, import, default, or [N#]." };
  }
  const path = request.path ?? "";
  const tooLong = commentProblem(path, request.value);
  if (tooLong) return { ok: false, code: "COMMENT_LENGTH", message: tooLong, path };
  const beforeTag = provenanceAt(doc, path);
  let result: ReturnType<typeof setInput>;
  try {
    result = setInput(doc, path, request.value, tagText);
  } catch (err) {
    return { ok: false, code: "PATH", message: err instanceof Error ? err.message : String(err), path };
  }
  if (!result.ok) return { ok: false, code: result.code, message: result.message, path };
  const valueChanged = !sameJson(result.oldValue, request.value);
  const tagChanged = beforeTag !== provenanceAt(doc, path);
  if (!valueChanged && !tagChanged) return { ok: true, change: null };
  return {
    ok: true,
    change: { field: path, oldValue: copyValue(result.oldValue), newValue: copyValue(request.value) },
  };
}

function summaryFrom(changes: FieldChange[]): string {
  if (changes.length === 1) return `Set ${changes[0]!.field}`;
  return `Set ${changes.map((change) => change.field).join(", ")}`;
}

function cloneDocument(doc: ProjectDocument): ProjectDocument {
  const copy: ProjectDocument = {
    raw: structuredClone(doc.raw),
    warnings: [],
    provenance: [],
    revisionLog: [],
    libraryRefs: [],
    provenanceOverrides: structuredClone(doc.provenanceOverrides),
    notices: doc.notices,
  };
  refresh(copy);
  return copy;
}

function sameJson(a: unknown, b: unknown): boolean {
  return stableJson(a) === stableJson(b);
}

function stableJson(value: unknown): string {
  return JSON.stringify(orderKeys(value));
}

function orderKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map((item) => orderKeys(item));
  if (value == null || typeof value !== "object") return value;
  const out: Record<string, unknown> = {};
  for (const key of Object.keys(value as Record<string, unknown>).sort()) {
    out[key] = orderKeys((value as Record<string, unknown>)[key]);
  }
  return out;
}

function copyValue(value: unknown): unknown {
  if (value === undefined) return undefined;
  return structuredClone(value);
}
