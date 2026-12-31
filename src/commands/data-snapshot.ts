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
import { spacerSetup } from "../library/array-layout.ts";
import { SPACER_VALUES } from "../library/project-library.ts";
import { SPACERS } from "../library/spacers.ts";
import type { CableEntry, CableForCircuit } from "../library/to-cable.ts";
import type { CableRow } from "../library/types.ts";

/** What the snapshot needs from the cable library. The headless runner has none. */
export interface RowSource {
  row(id: string): CableRow | undefined;
  build(row: CableRow, entry: CableEntry): { ok: true; value: CableForCircuit } | { ok: false; message: string };
  ground(size: string, material: string, bare: boolean): { odIn: number; rowId: string } | null;
}

export interface LibraryChange {
  kind: "cable" | "conduit" | "spacer";
  id: string;
  /** False when the row is no longer built in. Then there is nothing to update to. */
  available: boolean;
  fields: { field: string; before: unknown; after: unknown }[];
  uses: { path: string; bank: string; item: string }[];
}

/** An older file lacks these. They cannot be cleared by hand, so a missing one is not the user's choice. */
export const DIELECTRIC = ["dielectricInnerDiameter", "dielectricOuterDiameter", "permittivity", "insulationLossFactor", "permittivitySource", "insulationLossFactorSource"];

/** Cable fields that come from the row. The rest are the user's. */
const FROM_ROW = ["libraryId", "material", "rdc20", "conductorDiameter", "insulationOuterDiameter", "tempNormalC", "tempEmergC", "tempEmergSource", "jacketOuterDiameter", "jacketThickness", "shield", "coreAssembly", ...DIELECTRIC];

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

/** The fields one use would hold if it were taken from the present row. Null when the row cannot give them. A value typed over the kept row stays. */
function present(use: Use, before: Raw, source: RowSource | null): Raw | null {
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
  const entry = { insulationRho: cable.insulationRho, jacketRho: cable.jacketRho, shieldRdc20: shield.rdc20 };
  const row = source?.row(use.id);
  const built = row ? source!.build(row, entry) : null;
  if (!built?.ok) return null;
  const was = source!.build(before as unknown as CableRow, entry);
  const old: Raw = was.ok ? was.value.cable : {};
  // A value for the material, not one for this cable, so the present one replaces it.
  const general = (key: string) => DIELECTRIC.includes(key) && cable[`${key.replace(/Source$/, "")}Source`] === "listed";
  const typed = (key: string) => was.ok && !general(key) && !same(cable[key], old[key]) && !(cable[key] === undefined && DIELECTRIC.includes(key));
  const kept = Object.fromEntries(Object.entries(cable).filter(([key]) => !FROM_ROW.includes(key) || typed(key)));
  const taken = Object.fromEntries(Object.entries(built.value.cable).filter(([key]) => !FROM_ROW.includes(key) || !typed(key)));
  return { cable: { ...taken, ...kept }, construction: built.value.construction, overallDiameter: built.value.overallDiameter ?? undefined };
}

function differs(use: Use, now: Raw): boolean {
  return Object.entries(now).some(([key, value]) => !same(use.item[key], value) && !(key === "construction" && use.item[key] == null && value === "1/C"));
}

/** True for a cable of an older file, saved before its dielectric loss was counted or with uncited values for it. An entered loss is the user's own and stays. */
function changesLoss(use: Use, now: Raw): boolean {
  const cable = use.item.cable;
  return isRaw(cable) && isRaw(now.cable) && now.cable.dielectricOuterDiameter != null
    && (cable.dielectricOuterDiameter == null || cable.permittivitySource === "listed" || cable.insulationLossFactorSource === "listed")
    && [use.item.dielectricLoss, cable.dielectricLoss, cable.wd].every((value) => value == null);
}

function builtinRow(kind: Use["kind"], id: string, source: RowSource | null): Raw | null {
  const row = (kind === "conduit" ? findConduitType(id) : source?.row(id)) as unknown as Raw | undefined;
  // The single-file build leaves the sheet links out, so they are not part of a snapshot.
  return row ? Object.fromEntries(Object.entries(row).filter(([key]) => !/url/i.test(key))) : null;
}

/** Built-in spacers in use, with the banks that use them. */
function spacerUses(root: unknown): Map<string, { row: Raw; uses: LibraryChange["uses"] }> {
  const out = new Map<string, { row: Raw; uses: LibraryChange["uses"] }>();
  for (const { bank, path, name } of rawBanks(root)) {
    for (const row of spacerSetup(root, bank)?.columns ?? []) {
      if (!row.builtIn) continue;
      const item = out.get(row.id) ?? { row: row as unknown as Raw, uses: [] };
      if (!item.uses.some((use) => use.path === path)) item.uses.push({ path, bank: name, item: "spacer" });
      out.set(row.id, item);
    }
  }
  return out;
}

function spacerChanges(root: unknown): LibraryChange[] {
  return [...spacerUses(root)].flatMap(([id, { row, uses }]) => {
    const after = SPACERS.find((item) => item.id === id)!;
    const fields = SPACER_VALUES.filter((key) => row[key] !== after[key]).map((field) => ({ field, before: row[field] ?? null, after: after[field] ?? null }));
    return fields.length > 0 ? [{ kind: "spacer" as const, id, available: true, fields, uses }] : [];
  });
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
    const now = after ? present(use, before, source) : null;
    const loss = now != null && changesLoss(use, now);
    if (after && ((same(before, after) && !loss) || (now && !differs(use, now)))) continue;
    const key = `${use.kind}|${use.id}`;
    const change = out.get(key) ?? {
      kind: use.kind,
      id: use.id,
      available: now != null,
      fields: after ? [...new Set([...Object.keys(before), ...Object.keys(after)])].filter((field) => !same(before[field], after[field])).map((field) => ({ field, before: before[field] ?? null, after: after[field] ?? null })) : [],
      uses: [],
    };
    if (loss) {
      const [was, next] = [use.item.cable as Raw, (now as Raw).cable as Raw];
      for (const field of was.dielectricOuterDiameter == null ? ["insulationLossFactor"] : ["permittivity", "insulationLossFactor"]) {
        if (!same(was[field], next[field]) && !change.fields.some((item) => item.field === field)) change.fields.push({ field, before: was[field] ?? null, after: next[field] });
      }
    }
    change.uses.push({ path: use.path, bank: use.bank, item: String(use.item.id ?? "") });
    out.set(key, change);
  }
  return [...out.values(), ...spacerChanges(root)];
}

/** Writes that take the present rows over. `ids` limits it to some rows. */
export function libraryUpdateWrites(root: unknown, source: RowSource | null, ids?: string[]): { path: string; value: unknown }[] {
  const changes = libraryChanges(root, source).filter((change) => change.available && (!ids || ids.includes(change.id)));
  const wanted = new Map(changes.filter((change) => change.kind !== "spacer").flatMap((change) => change.uses.map((use) => [use.path, change.kind])));
  const writes = usesOf(root).flatMap((use) => {
    const before = rowsOf(root, use.kind).get(use.id);
    const now = before && wanted.get(use.path) === use.kind ? present(use, before, source) : null;
    return now ? Object.entries(now).filter(([key, value]) => !same(use.item[key], value)).map(([key, value]) => ({ path: `${use.path}.${key}`, value })) : [];
  });
  // Without the kept row the present one is used, and the conduits follow their spacer.
  const spacers = changes.filter((change) => change.kind === "spacer").map((change) => change.id);
  if (spacers.length > 0 && isRaw(root) && isRaw(root.dataSnapshot)) {
    writes.push({ path: "dataSnapshot.spacers", value: rawList(root.dataSnapshot.spacers).filter((row) => !spacers.includes(String(row.id))) });
  }
  return writes;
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
    spacers: [...spacerUses(root).values()].map(({ row }) => structuredClone(row)).sort((a, b) => (String(a.id) < String(b.id) ? -1 : 1)),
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
