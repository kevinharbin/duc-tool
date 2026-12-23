// SPDX-License-Identifier: GPL-3.0-only
/**
 * Cascading choices for spreadsheet dropdown cells.
 * A size or material list holds only combinations that exist in the built-in
 * conduit types. Cable levels reuse the section 9 picker.
 */

import { CONDUIT_MATERIALS, CONDUIT_TYPES, findConduitType, type ConduitMaterial } from "../../library/conduits.ts";
import { levelValue, pickRows, SPEC_LEVELS, type PickerLevel } from "../../library/picker.ts";
import type { CableRow } from "../../library/types.ts";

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

export function cableLevelChoices(
  rows: readonly CableRow[],
  selection: Record<string, string>,
  level: PickerLevel,
  checkedIds: ReadonlySet<string>,
): Choice[] {
  const view = pickRows(rows, selection, checkedIds);
  const found = view.levels.find((item) => item.level === level);
  if (found) return found.choices.map((choice) => ({ value: choice.value, label: choice.value }));
  const prior: Record<string, string> = {};
  for (const item of SPEC_LEVELS) {
    if (item === level) break;
    if (selection[item]) prior[item] = selection[item]!;
  }
  const next = pickRows(rows, prior, checkedIds);
  return (next.levels.find((item) => item.level === level)?.choices ?? []).map((choice) => ({ value: choice.value, label: choice.value }));
}

export function cableSelectionOf(row: CableRow | undefined): Record<string, string> {
  if (!row) return {};
  const selection: Record<string, string> = {};
  for (const level of SPEC_LEVELS) selection[level] = levelValue(row, level);
  return selection;
}

export function resolveCableRow(
  rows: readonly CableRow[],
  selection: Record<string, string>,
  checkedIds: ReadonlySet<string>,
): { ok: true; id: string } | { ok: false; message: string } {
  const view = pickRows(rows, selection, checkedIds);
  if (view.resolvedId) return { ok: true, id: view.resolvedId };
  if (view.matchCount === 0) return { ok: false, message: "No cable matches those picker values." };
  return { ok: false, message: "Choose the remaining cable levels until one library row remains." };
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
