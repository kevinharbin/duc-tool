// SPDX-License-Identifier: GPL-3.0-only
/** The input differences between two project files, one line per field. */

import { stripJsonComments } from "../schema/parse.ts";

export interface Difference {
  /** Where the field is, in words: "bank DB-1, conduit D2, x". */
  where: string;
  before: string;
  after: string;
}

/** Bookkeeping about the inputs, not inputs. */
const SKIPPED = new Set(["provenance", "revisionLog", "libraryRefs", "dataSnapshot", "resultsCache"]);
const ONE: Record<string, string> = { banks: "bank", conduits: "conduit", circuits: "circuit", grounds: "ground", placements: "place" };

export function compareProjects(before: string | null, after: string): Difference[] {
  const out: Difference[] = [];
  walk(before == null ? undefined : JSON.parse(stripJsonComments(before)), JSON.parse(stripJsonComments(after)), [], out);
  return out;
}

function walk(before: unknown, after: unknown, at: string[], out: Difference[]): void {
  if (JSON.stringify(before) === JSON.stringify(after)) return;
  if (Array.isArray(before) || Array.isArray(after)) {
    const [old, now] = [before, after].map((list) => named(Array.isArray(list) ? list : []));
    const word = ONE[at.at(-1) ?? ""] ?? at.at(-1) ?? "item";
    for (const id of new Set([...old!.keys(), ...now!.keys()])) {
      const place = [...at.slice(0, -1), `${word} ${id}`];
      if (!old!.has(id) || !now!.has(id)) out.push({ where: place.join(", "), before: old!.has(id) ? "present" : "—", after: now!.has(id) ? "added" : "removed" });
      else walk(old!.get(id), now!.get(id), place, out);
    }
    return;
  }
  if (isObject(before) || isObject(after)) {
    const [old, now] = [isObject(before) ? before : {}, isObject(after) ? after : {}];
    for (const key of new Set([...Object.keys(old), ...Object.keys(now)])) {
      if (!SKIPPED.has(key)) walk(old[key], now[key], [...at, key], out);
    }
    return;
  }
  out.push({ where: at.join(", ") || "file", before: text(before), after: text(after) });
}

/** By id where every item has its own, else by place in the list. */
function named(list: unknown[]): Map<string, unknown> {
  const ids = list.map((item) => (isObject(item) ? item.id ?? item.name : null));
  const usable = ids.every((id) => typeof id === "string" && id !== "") && new Set(ids).size === ids.length;
  return new Map(list.map((item, i) => [usable ? String(ids[i]) : String(i + 1), item]));
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function text(value: unknown): string {
  return value === undefined || value === null || value === "" ? "—" : String(value);
}
