// SPDX-License-Identifier: GPL-3.0-only
/**
 * Review of changes made by AI clients. Core spec sections 6 and 9.
 * An unreviewed revision keeps the fields it changed, so a person can accept,
 * edit or take back each one. Changes are found by bank, conduit and circuit
 * id, because list positions move. All of it lives in the revision log.
 */

import { expandEditorCommand, type EditorRequest } from "./editor.ts";
import { writeOutFields, type UnitSystem } from "../schema/unit-fields.ts";
import { isRaw, rawBanks, rawList, type Raw } from "../schema/layout.ts";

type ListKey = "conduits" | "circuits";

/** What a change is about. Without a bank it is the project header or the file itself. */
export interface Target {
  scope?: "project" | "file";
  bank?: string;
  kind?: ListKey;
  id?: string;
}

/** One change. `before` is null for something added and `after` is null for something removed. */
export interface LoggedChange {
  target: Target;
  before: Raw | null;
  after: Raw | null;
  /** The fields that changed. Missing when a whole bank, conduit or circuit was added or removed. */
  fields?: string[];
  /** Place in its list, for something removed. */
  index?: number;
  state?: "accepted" | "reverted";
}

/** pending: not decided. edited: changed by hand since. later: a later AI change covers it. gone: no longer in the file. */
export type ChangeState = "pending" | "accepted" | "reverted" | "edited" | "later" | "gone";

export interface ReviewChange {
  change: number;
  target: Target;
  title: string;
  lines: string[];
  state: ChangeState;
}

export interface ReviewEntry {
  /** Place in project.revisionLog. */
  entry: number;
  author: string;
  summary: string;
  at: string | null;
  /** Null when the revision did not record its fields. */
  changes: ReviewChange[] | null;
}

interface Rename {
  bank: string;
  kind?: ListKey;
  from: string;
  to: string;
}

type Outcome = { ok: true; summary: string; writes: { path: string; value: unknown; provenance?: string; keepTag?: boolean }[]; /** True when the document holds the old values again. */ check?: (root: unknown) => boolean } | { ok: false; code: string; message: string };

/** Fields that only make sense together, so they are taken back together. */
const GROUPS: Record<"bank" | ListKey, string[][]> = {
  bank: [["id", "name"], ["envelope", "layoutMode", "array", "spacer"], ["earthRho", "earthRhoKmPerW", "earthRhoSource"], ["concreteRho", "concreteRhoKmPerW", "concreteRhoSource"], ["ambientEarthC", "ambientC", "ambientSource"]],
  conduits: [["id"], ["x", "y"], ["typeId", "outerDiameter", "innerDiameter", "wallThickness", "metallic", "magnetic", "wallRho"]],
  circuits: [["id"], ["cable", "construction", "overallDiameter"], ["conduitId", "placements", "neutral", "grounds", "sets", "phases"], ["role", "currentA", "temperatureC"], ["loadFactor", "lossFactor"]],
};

// ---- what a write changed

/** Kept by the tool. The rows and results follow from the inputs. */
const KEPT = ["dataSnapshot", "resultsCache"];

/** Every difference between two documents, without the revision log. */
export function documentChanges(before: unknown, after: unknown): { changes: LoggedChange[]; renames: Rename[] } {
  const changes: LoggedChange[] = [];
  const renames: Rename[] = [];
  const [old, now] = [isRaw(before) ? before : {}, isRaw(after) ? after : {}];
  const header = (root: Raw) => without(isRaw(root.project) ? root.project : {}, "revisionLog");
  fieldChanges({ scope: "project" }, header(old), header(now), [], changes);
  const [oldBanks, nowBanks] = [rawBanks(old), rawBanks(now)];
  // Banks that cannot be read as a list of objects are compared as they are.
  const held = (root: Raw, read: number) => (Array.isArray(root.banks) ? root.banks.length : isRaw(root.bank) ? 1 : 0) === read;
  const readable = held(old, oldBanks.length) && held(now, nowBanks.length);
  const rest = (root: Raw) => (readable ? ["project", "banks", "bank", ...KEPT] : ["project", ...KEPT]).reduce(without, root);
  fieldChanges({ scope: "file" }, rest(old), rest(now), [], changes);
  if (!readable) return { changes, renames };
  for (const [a, b] of pairs(oldBanks, nowBanks, (item) => item.id)) {
    if (!a || !b) {
      changes.push({ target: { bank: (a ?? b)!.id }, before: a ? structuredClone(a.bank) : null, after: b ? structuredClone(b.bank) : null, ...(a ? { index: a.index } : {}) });
      continue;
    }
    if (a.id !== b.id) renames.push({ bank: a.id, from: a.id, to: b.id });
    bankChanges(b.id, a.bank, b.bank, changes, renames);
  }
  return { changes, renames };
}

function bankChanges(bank: string, before: Raw, after: Raw, changes: LoggedChange[], renames: Rename[]): void {
  let [old, now] = [before, after];
  const lists: Partial<Record<ListKey, [Raw | null, Raw | null, number][]>> = {};
  for (const kind of ["conduits", "circuits"] as const) {
    const [a, b] = [old[kind], now[kind]];
    if (![a, b].every((list) => list === undefined || (Array.isArray(list) && list.every((item) => isRaw(item) && typeof item.id === "string")))) continue;
    lists[kind] = pairs(rawList(a), rawList(b), (item) => String(item.id)).map(([x, y]) => [x, y, x ? rawList(a).indexOf(x) : -1]);
    old = without(old, kind);
    now = without(now, kind);
  }
  fieldChanges({ bank }, old, now, GROUPS.bank, changes);
  const moved = new Map<string, string>();
  for (const kind of ["conduits", "circuits"] as const) {
    for (const [a, b, index] of lists[kind] ?? []) {
      if (!a || !b) {
        changes.push({ target: { bank, kind, id: String((a ?? b)!.id) }, before: a ? structuredClone(a) : null, after: b ? structuredClone(b) : null, ...(a ? { index } : {}) });
        continue;
      }
      const [from, to] = [String(a.id), String(b.id)];
      if (from !== to) {
        renames.push({ bank, kind, from, to });
        if (kind === "conduits") moved.set(from, to);
      }
      // A circuit that only follows a conduit's new name has not changed.
      fieldChanges({ bank, kind, id: to }, kind === "circuits" ? withConduits(a, moved) : a, b, GROUPS[kind], changes);
    }
  }
}

function without(value: Raw, key: string): Raw {
  return Object.fromEntries(Object.entries(value).filter(([name]) => name !== key));
}

/** Pairs by id, then what is left by place when nothing was added or removed. */
function pairs<T>(before: T[], after: T[], id: (item: T) => string): [T | null, T | null][] {
  const left = [...after];
  const matched = before.map((item): [T | null, T | null] => {
    const at = left.findIndex((other) => id(other) === id(item));
    return [item, at < 0 ? null : left.splice(at, 1)[0]!];
  });
  if (before.length === after.length) {
    matched.forEach((pair, index) => {
      const same = pair[1] ? -1 : left.indexOf(after[index]!);
      if (same >= 0) pair[1] = left.splice(same, 1)[0]!;
    });
  }
  return [...matched, ...left.map((item): [null, T] => [null, item])];
}

function withConduits(circuit: Raw, moved: Map<string, string>): Raw {
  if (moved.size === 0) return circuit;
  const rename = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(rename);
    if (!isRaw(value)) return value;
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, key === "conduitId" ? moved.get(String(item)) ?? item : rename(item)]));
  };
  return rename(circuit) as Raw;
}

function fieldChanges(target: Target, before: Raw, after: Raw, groups: string[][], out: LoggedChange[]): void {
  const changed = [...new Set([...Object.keys(before), ...Object.keys(after)])].filter((key) => !same(before[key], after[key]));
  while (changed.length > 0) {
    const group = groups.find((keys) => keys.includes(changed[0]!)) ?? [changed[0]!];
    const fields = changed.filter((key) => group.includes(key));
    for (const key of fields) changed.splice(changed.indexOf(key), 1);
    const take = (source: Raw) => structuredClone(Object.fromEntries(fields.filter((key) => source[key] !== undefined).map((key) => [key, source[key]])));
    out.push({ target, fields, before: take(before), after: take(after) });
  }
}

/** Keeps the changes not reviewed yet pointing at the right item after a rename. */
export function followRenames(root: unknown, renames: Rename[]): void {
  if (renames.length === 0) return;
  for (const entry of logOf(root)) {
    if (entry.reviewStatus !== "unreviewed") continue;
    for (const { target, before, after } of loggedChanges(entry) ?? []) {
      const moved = new Map(renames.filter((item) => item.kind === "conduits" && item.bank === target.bank).map((item) => [item.from, item.to]));
      if (moved.size > 0 && target.kind !== "conduits") for (const side of [before, after]) if (side) Object.assign(side, withConduits(side, moved));
      for (const { bank, kind, from, to } of renames) {
        if (!kind && target.bank === from) target.bank = to;
        else if (kind && target.bank === bank && target.kind === kind && target.id === from) target.id = to;
      }
    }
  }
}

/** Writes the old unit onto the bare numbers of changes not reviewed yet, as a unit switch does in the banks. */
export function writeOutLog(root: unknown, units: UnitSystem): void {
  for (const entry of logOf(root)) {
    if (entry.reviewStatus !== "unreviewed") continue;
    for (const { target, before, after } of loggedChanges(entry) ?? []) {
      if (target.bank) for (const side of [before, after]) if (side) writeOutFields(side, units);
    }
  }
}

// ---- the list a person works through

export function reviewList(root: unknown): ReviewEntry[] {
  const log = logOf(root);
  return log.flatMap((entry, index) => {
    if (entry.reviewStatus !== "unreviewed") return [];
    const changes = loggedChanges(entry);
    return [{
      entry: index,
      author: typeof entry.author === "string" ? entry.author : "",
      summary: typeof entry.summary === "string" ? entry.summary : "",
      at: typeof entry.at === "string" ? entry.at : null,
      changes: changes?.map((change, i) => ({ change: i, target: change.target, title: titleOf(change), lines: linesOf(change), state: stateOf(root, log, index, i, change) })) ?? null,
    }];
  });
}

/** Ids to highlight, for one bank. A change taken back is not highlighted. */
export function changedIds(list: ReviewEntry[], bank: string): { conduits: string[]; circuits: string[]; bank: boolean } {
  const targets = list.flatMap((entry) => (entry.changes ?? []).filter((item) => item.state !== "reverted" && item.state !== "gone").map((item) => item.target)).filter((target) => target.bank === bank);
  const ids = (kind: ListKey) => [...new Set(targets.filter((target) => target.kind === kind).map((target) => target.id!))];
  return { conduits: ids("conduits"), circuits: ids("circuits"), bank: targets.some((target) => !target.kind) };
}

function stateOf(root: unknown, log: Raw[], entry: number, index: number, change: LoggedChange): ChangeState {
  if (change.state === "accepted" || change.state === "reverted") return change.state;
  const now = find(root, change.target);
  if (!change.fields) return (change.after != null) === (now != null) ? "pending" : change.after ? "gone" : "edited";
  if (!now) return "gone";
  if (change.fields.every((key) => same(now[key], change.after?.[key]))) return "pending";
  return laterChanges(log, entry, index, change).some((item) => item.state !== "reverted") ? "later" : "edited";
}

/** AI changes made after this one to the same thing, or to something inside it. */
function laterChanges(log: Raw[], entry: number, index: number, change: LoggedChange): LoggedChange[] {
  return log.slice(entry).flatMap((item, i) => (item.reviewStatus === "unreviewed" ? (loggedChanges(item) ?? []).slice(i === 0 ? index + 1 : 0) : [])).filter((other) => {
    if (other.target.scope !== change.target.scope || other.target.bank !== change.target.bank) return false;
    if (!change.fields) return !change.target.kind || sameItem(other.target, change.target);
    return sameItem(other.target, change.target) && change.fields.some((key) => other.fields?.includes(key));
  });
}

function sameItem(a: Target, b: Target): boolean {
  return a.kind === b.kind && a.id === b.id;
}

function titleOf(change: LoggedChange): string {
  const { scope, bank, kind, id } = change.target;
  const name = scope ? (scope === "project" ? "Project" : "File") : kind ? `${kind === "conduits" ? "Conduit" : "Circuit"} ${id} in ${bank}` : `Bank ${bank}`;
  return change.fields ? name : `${name} ${change.after ? "added" : "removed"}`;
}

function linesOf(change: LoggedChange): string[] {
  if (!change.fields) return [];
  const [before, after] = [flat(change.before), flat(change.after)];
  return [...new Set([...before.keys(), ...after.keys()])].filter((key) => before.get(key) !== after.get(key)).map((key) => `${key}: ${before.get(key) ?? "not set"} → ${after.get(key) ?? "not set"}`);
}

function flat(value: unknown, path = "", out = new Map<string, string>()): Map<string, string> {
  if (value === null || typeof value !== "object") {
    if (value !== undefined) out.set(path, String(value));
  } else {
    for (const [key, item] of Object.entries(value)) flat(item, Array.isArray(value) ? `${path}[${key}]` : path ? `${path}.${key}` : key, out);
  }
  return out;
}

// ---- decisions. Each edits the log of `root`, a copy, and returns the document writes that go with it.

export interface ReviewRequest {
  command: string;
  entry?: number;
  change?: number;
}

export const REVIEW_COMMANDS = ["review.accept", "review.revert", "review.done"];

export function applyReview(root: unknown, request: ReviewRequest): Outcome {
  const no = (message: string): Outcome => ({ ok: false, code: "REVIEW", message });
  const log = logOf(root);
  const open = reviewList(root).filter((item) => request.entry === undefined || item.entry === request.entry);
  if (open.length === 0) return no("There is no AI change to review here.");
  if (request.command === "review.done") {
    const waiting = open.flatMap((item) => item.changes ?? []).filter((item) => item.state === "pending").length;
    if (waiting > 0) return no(`${waiting === 1 ? "1 change is" : `${waiting} changes are`} not decided yet. Accept, edit or revert ${waiting === 1 ? "it" : "them"} first.`);
    for (const item of open) log[item.entry]!.reviewStatus = "reviewed";
    return { ok: true, summary: "", writes: [] };
  }
  const chosen = open.flatMap((item) => (item.changes ?? []).filter((change) => request.change === undefined || change.change === request.change).map((change) => ({ item, change, logged: loggedChanges(log[item.entry]!)![change.change]! })));
  if (request.command === "review.accept") {
    const waiting = chosen.filter(({ change }) => change.state === "pending");
    if (waiting.length === 0) return no("There is no undecided change to accept.");
    for (const { logged } of waiting) logged.state = "accepted";
    return { ok: true, summary: "", writes: [] };
  }
  if (request.entry === undefined || request.change === undefined || chosen.length !== 1) return no("Choose the one change to revert.");
  const { item, change, logged } = chosen[0]!;
  if (change.state === "reverted") return no("This change was already reverted.");
  const undone = revertWrites(root, logged);
  if (!undone.ok) return undone;
  for (const other of laterChanges(log, item.entry, change.change, logged)) other.state = "reverted";
  logged.state = "reverted";
  return { ...undone, summary: `Reverted a change by ${item.author}: ${change.title}` };
}

function revertWrites(root: unknown, change: LoggedChange): Outcome {
  const no = (message: string): Outcome => ({ ok: false, code: "REVIEW", message });
  const { bank, kind, id, scope } = change.target;
  const run = (request: EditorRequest): Outcome => {
    const done = expandEditorCommand(root, { bankId: bank, ...request });
    return done.ok ? { ok: true, summary: "", writes: done.writes } : { ok: false, code: done.code, message: done.message };
  };
  const found = rawBanks(root).find((item) => item.id === bank);
  if (change.fields) {
    const now = find(root, change.target);
    if (!now) return no(`${titleOf(change)} is no longer in the file.`);
    const before = change.before ?? {};
    if (kind && change.fields.includes("id")) return run({ command: kind === "conduits" ? "conduit.update" : "circuit.update", id, [kind === "conduits" ? "conduit" : "circuit"]: { id: before.id } });
    if (!kind && bank && change.fields.includes("name") && before.name != null) return run({ command: "bank.rename", name: String(before.name) });
    if (kind === "circuits" && found) {
      const missing = missingConduits(before, found.bank);
      if (missing.length > 0) return no(`Conduit ${missing.join(", ")} is not in the bank any more. Bring it back first.`);
    }
    if (scope === "project" && change.fields.includes("units")) return run({ command: "project.update", project: { units: before.units ?? "us" } });
    const base = scope === "project" ? "project." : scope === "file" ? "" : kind ? `${found!.path}.${kind}[${rawList(found!.bank[kind]).indexOf(now)}].` : `${found!.path}.`;
    const provenance = isRaw(before.cable) && before.cable.libraryId != null || before.typeId != null ? "library" : "user";
    return { ok: true, summary: "", writes: change.fields.map((key) => ({ path: `${base}${key}`, value: before[key], provenance })), check: (after) => change.fields!.every((key) => same(find(after, change.target)?.[key], before[key])) };
  }
  if (change.after) {
    if (!find(root, change.target)) return no(`${titleOf(change).replace(/ added$/, "")} is no longer in the file.`);
    return run(!kind ? { command: "bank.delete" } : kind === "conduits" ? { command: "conduit.delete", id } : { command: "circuit.remove", id });
  }
  if (find(root, change.target)) return no(`There is another ${kind === "conduits" ? "conduit" : kind ? "circuit" : "bank"} named ${id ?? bank} now. Rename it first.`);
  const place = (list: unknown) => {
    const next = Array.isArray(list) ? [...list] : [];
    next.splice(change.index ?? next.length, 0, structuredClone(change.before));
    return next;
  };
  if (!kind) return { ok: true, summary: "", writes: [{ path: "banks", value: place(isRaw(root) ? root.banks : []) }] };
  if (!found) return no(`Bank ${bank} is no longer in the file.`);
  const missing = kind === "circuits" ? missingConduits(change.before!, found.bank) : [];
  if (missing.length > 0) return no(`Circuit ${id} was in conduit ${missing.join(", ")}, which is not in the bank. Bring that back first.`);
  return { ok: true, summary: "", writes: [{ path: `${found.path}.${kind}`, value: place(found.bank[kind]) }] };
}

function missingConduits(value: unknown, bank: Raw): string[] {
  const named = new Set<string>();
  const walk = (item: unknown): void => {
    if (Array.isArray(item)) item.forEach(walk);
    else if (isRaw(item)) for (const [key, inner] of Object.entries(item)) key === "conduitId" && typeof inner === "string" ? named.add(inner) : walk(inner);
  };
  walk(value);
  return [...named].filter((id) => !rawList(bank.conduits).some((conduit) => conduit.id === id));
}

// ---- helpers

function find(root: unknown, target: Target): Raw | null {
  if (target.scope === "file") return isRaw(root) ? root : null;
  if (target.scope === "project") return isRaw(root) && isRaw(root.project) ? root.project : null;
  const bank = rawBanks(root).find((item) => item.id === target.bank)?.bank ?? null;
  return bank && target.kind ? rawList(bank[target.kind]).find((item) => item.id === target.id) ?? null : bank;
}

function logOf(root: unknown): Raw[] {
  // Places must match project.revisionLog, so a damaged entry keeps its place.
  const log = isRaw(root) && isRaw(root.project) ? root.project.revisionLog : null;
  return Array.isArray(log) ? log.map((entry) => (isRaw(entry) ? entry : {})) : [];
}

function loggedChanges(entry: Raw): LoggedChange[] | null {
  if (!Array.isArray(entry.changes)) return null;
  const good = entry.changes.every((change) => isRaw(change) && isRaw(change.target) && [change.before, change.after].every((side) => side === null || isRaw(side)) &&
    (change.fields === undefined ? change.before !== null || change.after !== null : Array.isArray(change.fields) && change.fields.every((key) => typeof key === "string")));
  return good ? (entry.changes as unknown as LoggedChange[]) : null;
}

function same(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (Array.isArray(a)) return Array.isArray(b) && a.length === b.length && a.every((item, i) => same(item, b[i]));
  if (!isRaw(a) || !isRaw(b)) return false;
  return [...new Set([...Object.keys(a), ...Object.keys(b)])].every((key) => same(a[key], b[key]));
}
