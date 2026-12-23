// SPDX-License-Identifier: GPL-3.0-only
/**
 * Session undo stack. Core spec section 6.
 * Ten committed document states. The eleventh push drops the oldest.
 * The same cap applies to redo. The stack is never written to the file.
 *
 * A snapshot keeps the document with project.revisionLog replaced by an
 * empty array. It does not copy the log. The undo entry records the
 * entries that write appended and the entries it trimmed from the front,
 * so undo can rebuild the prior log after the file log is capped.
 *
 * project.dxfPackaging is a display preference. It is not an undo step, so
 * undo and redo leave it as it is.
 */

import { refresh, type ProjectDocument, type ProvenanceTag } from "../schema/document.ts";
import { UNDO_LIMIT } from "./limits.ts";

export { REVISION_LOG_LIMIT, UNDO_LIMIT } from "./limits.ts";

export interface DocSnapshot {
  raw: unknown;
  provenanceOverrides: Record<string, ProvenanceTag>;
  /** Length of project.revisionLog in this state. The entries are not in raw. */
  revisionLogLength: number;
  /** True when the key was present, including an empty array. */
  revisionLogPresent: boolean;
  /** Entries the following write removed from the front of the log. */
  trimmed: unknown[];
  /** Entries the following write appended. */
  appended: unknown[];
}

export function snapshot(doc: ProjectDocument): DocSnapshot {
  const taken = cloneWithoutLog(doc.raw);
  return {
    raw: taken.raw,
    provenanceOverrides: structuredClone(doc.provenanceOverrides),
    revisionLogLength: taken.revisionLogLength,
    revisionLogPresent: taken.revisionLogPresent,
    trimmed: [],
    appended: [],
  };
}

/** Entries removed from the front and entries added at the end. */
export function diffRevisionLog(before: unknown[], after: unknown[]): { trimmed: unknown[]; appended: unknown[] } {
  for (let trim = 0; trim <= before.length; trim++) {
    const shared = before.slice(trim);
    if (after.length < shared.length) continue;
    if (sameEntries(shared, after.slice(0, shared.length))) {
      return {
        trimmed: structuredClone(before.slice(0, trim)),
        appended: structuredClone(after.slice(shared.length)),
      };
    }
  }
  return { trimmed: structuredClone(before), appended: structuredClone(after) };
}

export function trimStack(stack: DocSnapshot[]): void {
  while (stack.length > UNDO_LIMIT) stack.shift();
}

export function installSnapshot(doc: ProjectDocument, snap: DocSnapshot, revisionLog: unknown[]): void {
  const kept = isRecord(doc.raw) && isRecord(doc.raw.project) ? doc.raw.project.dxfPackaging : undefined;
  doc.raw = structuredClone(snap.raw);
  if (isRecord(doc.raw) && isRecord(doc.raw.project)) {
    if (kept === undefined) delete doc.raw.project.dxfPackaging;
    else doc.raw.project.dxfPackaging = kept;
  }
  doc.provenanceOverrides = structuredClone(snap.provenanceOverrides);
  applyRevisionLog(doc.raw, revisionLog, snap.revisionLogPresent);
  refresh(doc);
}

export function rawRevisionLog(raw: unknown): unknown[] {
  if (!isRecord(raw) || !isRecord(raw.project) || !Array.isArray(raw.project.revisionLog)) return [];
  return raw.project.revisionLog;
}

function cloneWithoutLog(raw: unknown): { raw: unknown; revisionLogLength: number; revisionLogPresent: boolean } {
  if (!isRecord(raw) || !isRecord(raw.project) || !Array.isArray(raw.project.revisionLog)) {
    return { raw: structuredClone(raw), revisionLogLength: 0, revisionLogPresent: false };
  }
  const length = raw.project.revisionLog.length;
  const project: Record<string, unknown> = {};
  for (const key of Object.keys(raw.project)) {
    project[key] = key === "revisionLog" ? [] : raw.project[key];
  }
  const copy: Record<string, unknown> = {};
  for (const key of Object.keys(raw)) {
    copy[key] = key === "project" ? project : raw[key];
  }
  return { raw: structuredClone(copy), revisionLogLength: length, revisionLogPresent: true };
}

function applyRevisionLog(raw: unknown, revisionLog: unknown[], present: boolean): void {
  if (!isRecord(raw)) return;
  if (!present && revisionLog.length === 0) {
    if (isRecord(raw.project)) delete raw.project.revisionLog;
    return;
  }
  if (!isRecord(raw.project)) raw.project = {};
  if (!isRecord(raw.project)) return;
  raw.project.revisionLog = structuredClone(revisionLog);
}

function sameEntries(left: unknown[], right: unknown[]): boolean {
  if (left.length !== right.length) return false;
  for (let i = 0; i < left.length; i++) {
    if (JSON.stringify(left[i]) !== JSON.stringify(right[i])) return false;
  }
  return true;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
