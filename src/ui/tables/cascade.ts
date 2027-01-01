// SPDX-License-Identifier: GPL-3.0-only
/**
 * Cascading choices for spreadsheet dropdown cells.
 * A size or material list holds the built-in conduit types and the project's
 * own. Cable levels reuse the section 9 picker.
 */

import { CONDUIT_MATERIALS, CONDUIT_TYPES, sizeText, type ConduitType } from "../../library/conduits.ts";
import { builtinCables, checkedCableIds } from "../../library/builtin.ts";
import { rowProblem } from "../../library/to-cable.ts";
import { levelValue, pickRows, SPEC_LEVELS, type PickerLevel } from "../../library/picker.ts";
import type { CableRow } from "../../library/types.ts";

export type CableLevel = (typeof SPEC_LEVELS)[number];

export const ENTERED_SIZE = "Entered size";

export interface Choice {
  value: string;
  label: string;
}

interface ConduitEntry {
  typeId: string;
  size: string;
  sizeLabel: string;
  material: string;
  materialLabel: string;
  own: boolean;
}

const entryCache = new WeakMap<readonly ConduitType[], ConduitEntry[]>();

/**
 * The size and material that pick each type. A project type is listed under its
 * own material, marked when a built-in one has the same name. Types that share
 * both show their id, so every pair picks one type.
 */
function conduitEntries(types: readonly ConduitType[]): ConduitEntry[] {
  const held = entryCache.get(types);
  if (held) return held;
  const pair = (type: ConduitType) => `${type.material}|${clean(type.materialLabel)}|${clean(type.tradeSize)}`;
  const counts = new Map<string, number>();
  for (const type of types) counts.set(pair(type), (counts.get(pair(type)) ?? 0) + 1);
  const entries = types.map((type) => {
    const own = type.material === "project";
    const twice = counts.get(pair(type))! > 1;
    const size = !type.tradeSize ? type.id : twice ? `${type.tradeSize} (${type.id})` : type.tradeSize;
    const taken = own && CONDUIT_MATERIALS.some((item) => clean(item.label) === clean(type.materialLabel) || clean(item.id) === clean(type.materialLabel));
    const materialLabel = taken ? `${type.materialLabel} (project)` : type.materialLabel;
    return {
      typeId: type.id,
      size,
      sizeLabel: !type.tradeSize ? type.id : twice ? `${sizeText(type)} (${type.id})` : sizeText(type),
      material: own ? `project:${clean(materialLabel)}` : type.material,
      materialLabel,
      own,
    };
  });
  entryCache.set(types, entries);
  return entries;
}

function uniqueChoices(choices: Choice[]): Choice[] {
  return [...new Map(choices.map((choice) => [choice.value, choice] as const).reverse()).values()].reverse();
}

/** Built-in materials that have this size, then the project's own. A size no built-in type has limits nothing. */
export function materialChoices(tradeSize: string | null, types: readonly ConduitType[] = CONDUIT_TYPES): Choice[] {
  const entries = conduitEntries(types);
  const size = normalizeSize(tradeSize, types);
  const limited = entries.some((entry) => !entry.own && entry.size === size);
  return uniqueChoices(entries.filter((entry) => entry.own || !limited || entry.size === size).map((entry) => ({ value: entry.material, label: entry.materialLabel })));
}

export function sizeChoices(material: string | null, types: readonly ConduitType[] = CONDUIT_TYPES): Choice[] {
  const id = normalizeMaterial(material, types);
  return uniqueChoices(conduitEntries(types).filter((entry) => (id ? entry.material === id : !entry.own)).map((entry) => ({ value: entry.size, label: entry.sizeLabel })));
}

export function resolveConduitType(sizeText: string, materialText: string, types: readonly ConduitType[] = CONDUIT_TYPES): { ok: true; typeId: string } | { ok: false; message: string } {
  const size = normalizeSize(sizeText, types);
  const material = normalizeMaterial(materialText, types);
  if (!size) return { ok: false, message: `There is no conduit trade size '${sizeText.trim()}'.` };
  if (!material) return { ok: false, message: `There is no conduit material '${materialText.trim()}'.` };
  const entries = conduitEntries(types);
  const entry = entries.find((item) => item.size === size && item.material === material);
  if (!entry) {
    const materialLabel = entries.find((item) => item.material === material)!.materialLabel;
    return { ok: false, message: `There is no ${entries.find((item) => item.size === size)!.sizeLabel} ${materialLabel} conduit.` };
  }
  return { ok: true, typeId: entry.typeId };
}

/**
 * Size and material after one dropdown choice. A material without the size
 * shown takes its only size, or leaves the size to be chosen.
 */
export function conduitDraft(values: { size: string; material: string }, columnId: "size" | "material", value: string, types: readonly ConduitType[] = CONDUIT_TYPES): { size: string; material: string } {
  const next = { ...values, [columnId]: value };
  if (columnId === "material" && normalizeSize(next.size, types) && !resolveConduitType(next.size, value, types).ok) {
    const sizes = sizeChoices(value, types);
    next.size = sizes.length === 1 ? sizes[0]!.value : "";
  }
  return next;
}

export function conduitTypeParts(typeId: string | null, types: readonly ConduitType[] = CONDUIT_TYPES): { sizeLabel: string; materialLabel: string } | null {
  return (typeId && conduitEntries(types).find((entry) => entry.typeId === typeId)) || null;
}

/** Rows the engine can calculate. A row whose sheet leaves out a needed dimension is not offered. */
export const usableCables: readonly CableRow[] = builtinCables.filter((row) => rowProblem(row) == null);

type CableSelection = Partial<Record<PickerLevel, string>>;

const levelCache = new Map<string, Choice[]>();

/** Values one level can take, given the levels before it. Empty until those are chosen. */
export function cableLevelChoices(selection: CableSelection, level: CableLevel): Choice[] {
  const prior: Record<string, string> = {};
  for (const item of SPEC_LEVELS) {
    if (item === level) break;
    const value = selection[item];
    if (!value) return [];
    prior[item] = value;
  }
  const key = JSON.stringify([level, prior]);
  let choices = levelCache.get(key);
  if (!choices) {
    choices = (pickRows(usableCables, prior, checkedCableIds).levels.find((item) => item.level === level)?.choices ?? []).map((choice) => ({ value: choice.value, label: choice.value }));
    levelCache.set(key, choices);
  }
  return choices;
}

/** Library rows that fit all five levels. Empty until all five are chosen. */
export function cableRowsFor(selection: CableSelection): CableRow[] {
  if (SPEC_LEVELS.some((level) => !selection[level])) return [];
  return usableCables.filter((row) => SPEC_LEVELS.every((level) => levelValue(row, level) === selection[level]));
}

/**
 * Sets one level. Levels after it are kept while they still exist, filled in
 * when only one value is left, and cleared from the first one that needs a choice.
 * Null when the value is not offered.
 */
export function chooseCableLevel(selection: CableSelection, level: CableLevel, value: string): CableSelection | null {
  if (!cableLevelChoices(selection, level).some((choice) => choice.value === value)) return null;
  const next: CableSelection = {};
  let after = false;
  for (const item of SPEC_LEVELS) {
    if (item === level) {
      next[item] = value;
      after = true;
    } else if (!after) next[item] = selection[item];
    else {
      const choices = cableLevelChoices(next, item);
      const kept = choices.find((choice) => choice.value === selection[item]) ?? (choices.length === 1 ? choices[0] : undefined);
      if (!kept) break;
      next[item] = kept.value;
    }
  }
  return next;
}

export function cableSelectionOf(row: CableRow | undefined): CableSelection {
  if (!row) return {};
  const selection: CableSelection = {};
  for (const level of SPEC_LEVELS) selection[level] = levelValue(row, level);
  return selection;
}

/** Text as it is compared: no spaces, case, dashes, or a unit at the end. */
function clean(text: string): string {
  return text.trim().toLowerCase().replace(/[\s_-]+/g, "");
}

function cleanSize(text: string): string {
  return text.trim().toLowerCase().replace(/\s*(?:in(?:ch(?:es)?)?|mm)$/, "").replace(/\s+/g, "").replace("_", "/");
}

function normalizeSize(text: string | null | undefined, types: readonly ConduitType[]): string | null {
  const size = cleanSize(text ?? "");
  if (!size) return null;
  return conduitEntries(types).find((entry) => cleanSize(entry.size) === size || cleanSize(entry.sizeLabel) === size)?.size ?? null;
}

function normalizeMaterial(text: string | null | undefined, types: readonly ConduitType[]): string | null {
  const material = clean(text ?? "");
  if (!material) return null;
  return conduitEntries(types).find((entry) => clean(entry.material) === material || clean(entry.materialLabel) === material)?.material ?? null;
}
