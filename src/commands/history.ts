// SPDX-License-Identifier: GPL-3.0-only
/**
 * Session undo stack. Core spec section 6.
 * Ten committed document states. The eleventh push drops the oldest.
 * The same cap applies to redo. The stack is never written to the file.
 *
 * A snapshot keeps the document with project.revisionLog replaced by an
 * empty array, plus the log length. Redo also keeps the suffix undo
 * removed. The live document holds the authored log. Snapshots do not
 * copy that log.
 */

import { refresh, type ProjectDocument, type ProvenanceTag } from "../schema/document.ts";

export const UNDO_LIMIT = 10;

export interface DocSnapshot {
  raw: unknown;
  provenanceOverrides: Record<string, ProvenanceTag>;
  /** Length of project.revisionLog in this state. The entries are not in raw. */
  revisionLogLength: number;
  /** True when the key was present, including an empty array. */
  revisionLogPresent: boolean;
  /**
   * Log entries to append when restoring this state from the older one.
   * Empty on an undo snapshot: the live log is still a superset.
   */
  logSuffix: unknown[];
}

export function snapshot(doc: ProjectDocument): DocSnapshot {
  const taken = cloneWithoutLog(doc.raw);
  return {
    raw: taken.raw,
    provenanceOverrides: structuredClone(doc.provenanceOverrides),
    revisionLogLength: taken.revisionLogLength,
    revisionLogPresent: taken.revisionLogPresent,
    logSuffix: [],
  };
}

export function trimStack(stack: DocSnapshot[]): void {
  while (stack.length > UNDO_LIMIT) stack.shift();
}

export function installSnapshot(doc: ProjectDocument, snap: DocSnapshot, revisionLog: unknown[]): void {
  doc.raw = structuredClone(snap.raw);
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

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
