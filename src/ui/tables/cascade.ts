// SPDX-License-Identifier: GPL-3.0-only
/**
 * Cascading choices for spreadsheet dropdown cells.
 * A size or material list holds only combinations that exist in the built-in
 * conduit types. Cable levels reuse the section 9 picker.
 */

import { CONDUIT_MATERIALS, CONDUIT_TYPES, findConduitType, type ConduitMaterial } from "../../library/conduits.ts";
import { builtinCables, checkedCableIds } from "../../library/builtin.ts";
import { cableFromRow } from "../../library/to-cable.ts";
import { levelValue, pickRows, SPEC_LEVELS, type PickerLevel } from "../../library/picker.ts";
import type { CableRow } from "../../library/types.ts";

export type CableLevel = (typeof SPEC_LEVELS)[number];

export const ENTERED_SIZE = "Entered size";

export interface Choice {
  value: string;
  label: string;
}

export function materialChoices(tradeSize: string | null): Choice[] {
  const size = normalizeSize(tradeSize);
  return CONDUIT_MATERIALS.filter((material) => !size || CONDUIT_TYPES.some((type) => type.material === material.id && type.tradeSize === size)).map(
    (material) => ({ value: material.id, label: material.label }),
  );
}

export function sizeChoices(material: string | null): Choice[] {
  const id = normalizeMaterial(material);
  const sizes = [...new Set(CONDUIT_TYPES.filter((type) => !id || type.material === id).map((type) => type.tradeSize))];
  return sizes.map((size) => ({ value: size, label: `${size} in` }));
}

export function resolveConduitType(sizeText: string, materialText: string): { ok: true; typeId: string } | { ok: false; message: string } {
  const size = normalizeSize(sizeText);
  const material = normalizeMaterial(materialText);
  if (!size) return { ok: false, message: `There is no conduit trade size '${sizeText.trim()}'.` };
  if (!material) return { ok: false, message: `There is no conduit material '${materialText.trim()}'.` };
  const type = CONDUIT_TYPES.find((item) => item.tradeSize === size && item.material === material);
  if (!type) {
    const materialLabel = CONDUIT_MATERIALS.find((item) => item.id === material)?.label ?? materialText.trim();
    return { ok: false, message: `There is no ${size} in ${materialLabel} conduit.` };
  }
  return { ok: true, typeId: type.id };
}

export function conduitTypeParts(typeId: string | null): { size: string; material: string; materialLabel: string } | null {
  const type = typeId ? findConduitType(typeId) : undefined;
  if (!type) return null;
  return { size: type.tradeSize, material: type.material, materialLabel: type.materialLabel };
}

/** Rows the engine can calculate. A row whose sheet leaves out a needed dimension is not offered. */
export const usableCables: readonly CableRow[] = builtinCables.filter((row) => cableFromRow(row, { insulationRho: "1", shieldRdc20: "1" }).ok);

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

export function normalizeSize(text: string | null | undefined): string | null {
  if (text == null) return null;
  const trimmed = text.trim().replace(/\s*in(?:ch(?:es)?)?$/i, "").replace(/\s+/g, "");
  if (!trimmed) return null;
  const known = [...new Set(CONDUIT_TYPES.map((type) => type.tradeSize))];
  return known.find((size) => size === trimmed || size.replace("/", "_") === trimmed) ?? null;
}

export function normalizeMaterial(text: string | null | undefined): ConduitMaterial | null {
  if (text == null) return null;
  const trimmed = text.trim().toLowerCase().replace(/[_-]+/g, " ");
  if (!trimmed) return null;
  const found = CONDUIT_MATERIALS.find((material) => {
    const label = material.label.toLowerCase();
    return material.id === text.trim() || label === trimmed || label.replace(/\s+/g, "") === trimmed.replace(/\s+/g, "") || material.id.replace(/-/g, " ") === trimmed;
  });
  return found?.id ?? null;
}
