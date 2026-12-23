// SPDX-License-Identifier: GPL-3.0-only
/**
 * The built-in data a project used, kept in its file. Core spec sections 3 and
 * 8. Circuits and conduits already store their own values, so a new release
 * cannot change them. The snapshot shows what the built-in rows were, so a
 * change can be listed and taken over only if the user asks.
 */

import { defaultAlpha } from "../engine/electrical.ts";
import { findConduitType } from "../library/conduits.ts";
import { isRaw, rawBanks, rawList, type Raw } from "../schema/layout.ts";
import { standardsRecord } from "../standards/values.ts";
import type { CableEntry, CableForCircuit } from "../library/to-cable.ts";

/** What the snapshot needs from the cable library. The headless runner has none. */
export interface RowSource {
  row(id: string): Raw | null;
  cable(id: string, entry: CableEntry): { ok: true; value: CableForCircuit } | { ok: false; message: string };
  ground(size: string, material: string, bare: boolean): { odIn: number; rowId: string } | null;
}

export interface LibraryChange {
  kind: "cable" | "conduit";
  id: string;
  /** False when the row is no longer built in. Then there is nothing to update to. */
  available: boolean;
  fields: { field: string; before: unknown; after: unknown }[];
  uses: { path: string; bank: string; item: string }[];
}

/** Cable fields that come from the row. The rest are the user's. */
const FROM_ROW = ["libraryId", "material", "rdc20", "conductorDiameter", "insulationOuterDiameter", "tempNormalC", "tempEmergC", "tempEmergSource", "jacketOuterDiameter", "jacketThickness", "shield", "coreAssembly"];

interface Use {
  kind: "cable" | "conduit";
  id: string;
  path: string;
  bank: string;
  item: Raw;
}

function usesOf(root: unknown): Use[] {
  return rawBanks(root).flatMap(({ bank, path, name }) => [
    ...eachRaw(bank.circuits).flatMap(({ item, index }) =>
      isRaw(item.cable) && typeof item.cable.libraryId === "string" ? [{ kind: "cable" as const, id: item.cable.libraryId, path: `${path}.circuits[${index}]`, bank: name, item }] : []),
    ...eachRaw(bank.conduits).flatMap(({ item, index }) =>
      typeof item.typeId === "string" && item.typeId ? [{ kind: "conduit" as const, id: item.typeId, path: `${path}.conduits[${index}]`, bank: name, item }] : []),
  ]);
}

function eachRaw(list: unknown): { item: Raw; index: number }[] {
  return Array.isArray(list) ? list.flatMap((item, index) => (isRaw(item) ? [{ item, index }] : [])) : [];
}

/** The fields one use would hold if it were taken from the present row. Null when the row cannot give them. */
function present(use: Use, source: RowSource | null): Raw | null {
  if (use.kind === "conduit") {
    const type = findConduitType(use.id);
    return type ? {
      outerDiameter: `${type.odIn} in`,
      innerDiameter: `${Number((type.odIn - 2 * type.wallIn).toFixed(4))} in`,
      wallThickness: `${type.wallIn} in`,
      metallic: type.metallic,
      magnetic: type.magnetic,
    } : null;
  }
  const cable = use.item.cable as Raw;
  const shield = isRaw(cable.shield) ? cable.shield : {};
  const built = source?.cable(use.id, { insulationRho: cable.insulationRho, jacketRho: cable.jacketRho, shieldRdc20: shield.rdc20 });
  if (!built?.ok) return null;
  const kept = Object.fromEntries(Object.entries(cable).filter(([key]) => !FROM_ROW.includes(key)));
  return { cable: { ...kept, ...built.value.cable }, construction: built.value.construction, overallDiameter: built.value.overallDiameter ?? undefined };
}

function differs(use: Use, now: Raw): boolean {
  return Object.entries(now).some(([key, value]) => !same(use.item[key], value) && !(key === "construction" && use.item[key] == null && value === "1/C"));
}

function builtinRow(kind: Use["kind"], id: string, source: RowSource | null): Raw | null {
  return kind === "conduit" ? (findConduitType(id) as unknown as Raw | undefined) ?? null : source?.row(id) ?? null;
}

function rowsOf(root: unknown, kind: Use["kind"]): Map<string, Raw> {
  const snapshot = isRaw(root) && isRaw(root.dataSnapshot) ? root.dataSnapshot : {};
  return new Map(rawList(snapshot[kind === "cable" ? "cables" : "conduits"]).filter((row) => typeof row.id === "string").map((row) => [row.id as string, row]));
}

/** Built-in rows that are not what this file was made with, where that would change a circuit or a conduit. */
export function libraryChanges(root: unknown, source: RowSource | null): LibraryChange[] {
  const out = new Map<string, LibraryChange>();
  const kept = { cable: rowsOf(root, "cable"), conduit: rowsOf(root, "conduit") };
  for (const use of usesOf(root)) {
    if (use.kind === "cable" && !source) continue;
    const before = kept[use.kind].get(use.id);
    if (!before) continue;
    const after = builtinRow(use.kind, use.id, source);
    const now = after ? present(use, source) : null;
    if (after && (same(before, after) || (now && !differs(use, now)))) continue;
    const key = `${use.kind}|${use.id}`;
    const change = out.get(key) ?? {
      kind: use.kind,
      id: use.id,
      available: now != null,
      fields: after ? [...new Set([...Object.keys(before), ...Object.keys(after)])].filter((field) => !same(before[field], after[field])).map((field) => ({ field, before: before[field] ?? null, after: after[field] ?? null })) : [],
      uses: [],
    };
    change.uses.push({ path: use.path, bank: use.bank, item: String(use.item.id ?? "") });
    out.set(key, change);
  }
  return [...out.values()];
}

/** Writes that take the present rows over. `ids` limits it to some rows. */
export function libraryUpdateWrites(root: unknown, source: RowSource | null, ids?: string[]): { path: string; value: unknown }[] {
  const wanted = new Map(libraryChanges(root, source).filter((change) => change.available && (!ids || ids.includes(change.id))).flatMap((change) => change.uses.map((use) => [use.path, change.kind])));
  return usesOf(root).flatMap((use) => {
    const now = wanted.get(use.path) === use.kind ? present(use, source) : null;
    return now ? Object.entries(now).filter(([key, value]) => !same(use.item[key], value)).map(([key, value]) => ({ path: `${use.path}.${key}`, value })) : [];
  });
}

/** The snapshot to save. A row the file still uses as it was is kept as it was. */
export function dataSnapshot(root: unknown, source: RowSource | null): Raw {
  const changed = new Set(libraryChanges(root, source).map((change) => `${change.kind}|${change.id}`));
  const pick = (kind: Use["kind"], ids: string[]): Raw[] => {
    const before = rowsOf(root, kind);
    return [...new Set(ids)].sort().flatMap((id) => {
      const now = builtinRow(kind, id, source);
      const row = changed.has(`${kind}|${id}`) || !now ? before.get(id) ?? now : now;
      return row ? [structuredClone(row)] : [];
    });
  };
  const uses = usesOf(root);
  const banks = rawBanks(root).map((item) => item.bank);
  const grounds = banks.flatMap((bank) => [...rawList(bank.circuits), ...rawList(bank.conduits)]).flatMap((item) => rawList(item.grounds));
  const groundRows = grounds.flatMap((ground) => source?.ground(String(ground.size ?? ""), ground.material === "Al" ? "Al" : "Cu", ground.bare !== false)?.rowId ?? []);
  const metals = [...new Set(banks.flatMap((bank) => rawList(bank.circuits)).map((circuit) => (isRaw(circuit.cable) && circuit.cable.material === "Al" ? "Al" as const : "Cu" as const)))].sort();
  return {
    standards: standardsRecord(root),
    cables: pick("cable", [...uses.filter((use) => use.kind === "cable").map((use) => use.id), ...groundRows]),
    conduits: pick("conduit", uses.filter((use) => use.kind === "conduit").map((use) => use.id)),
    materials: metals.map((id) => ({ id, alphaPerC: defaultAlpha(id) })),
  };
}

function same(a: unknown, b: unknown): boolean {
  return canonical(a) === canonical(b);
}

/** JSON with sorted keys, so the order fields were written in does not matter. */
export function canonical(value: unknown): string {
  return JSON.stringify(value, (_, item: unknown) =>
    isRaw(item) ? Object.fromEntries(Object.entries(item).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) : item) ?? "null";
}
