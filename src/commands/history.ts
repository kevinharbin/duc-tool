// SPDX-License-Identifier: GPL-3.0-only
/**
 * Session undo stack. Core spec section 6.
 * Ten committed document states. The stack is never written to the file.
 */

import { refresh, type ProjectDocument, type ProvenanceTag } from "../schema/document.ts";

export const UNDO_LIMIT = 10;

export interface DocSnapshot {
  raw: unknown;
  provenanceOverrides: Record<string, ProvenanceTag>;
}

export function snapshot(doc: ProjectDocument): DocSnapshot {
  return {
    raw: structuredClone(doc.raw),
    provenanceOverrides: structuredClone(doc.provenanceOverrides),
  };
}

export function trimUndo(stack: DocSnapshot[]): void {
  while (stack.length > UNDO_LIMIT) stack.shift();
}

export function installSnapshot(doc: ProjectDocument, snap: DocSnapshot): void {
  doc.raw = structuredClone(snap.raw);
  doc.provenanceOverrides = structuredClone(snap.provenanceOverrides);
  refresh(doc);
}
