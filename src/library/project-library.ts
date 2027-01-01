// SPDX-License-Identifier: GPL-3.0-only
/**
 * Conduit types and spacers that belong to one project. They live in the file
 * under `library`, so the file carries them. A row that cannot be read is
 * left out here and stays untouched in the file.
 */

import { isRaw, rawList, type Raw } from "../schema/raw.ts";
import { CONDUIT_MATERIALS, CONDUIT_TYPES, type ConduitType } from "./conduits.ts";
import { sizeSetOf } from "./size-set.ts";
import { pitchNotes, SPACERS, type SpacerRow } from "./spacers.ts";

export function projectRows(root: unknown, kind: "conduitTypes" | "spacers"): Raw[] {
  return isRaw(root) && isRaw(root.library) ? rawList(root.library[kind]) : [];
}

const text = (value: unknown) => (typeof value === "string" ? value : "");
const positive = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value) && value > 0;

export function projectConduitTypes(root: unknown): ConduitType[] {
  return projectRows(root, "conduitTypes").flatMap((row) => {
    if (!text(row.id) || !positive(row.odIn) || !positive(row.wallIn) || row.wallIn * 2 >= row.odIn) return [];
    // A missing flag is treated as metallic [N29].
    const metallic = row.metallic !== false;
    return [{
      id: text(row.id),
      material: "project" as const,
      materialLabel: text(row.materialLabel) || "Project type",
      tradeSize: text(row.tradeSize),
      odIn: row.odIn,
      wallIn: row.wallIn,
      metallic,
      magnetic: metallic && row.magnetic !== false,
      source: text(row.source),
    }];
  });
}

export function allConduitTypes(root: unknown): ConduitType[] {
  return [...CONDUIT_TYPES, ...projectConduitTypes(root)];
}

/** What the lists of the project offer: its set of built-in conduits, any other built-in type it already has, and its own. */
export function offeredConduitTypes(root: unknown): ConduitType[] {
  const set = sizeSetOf(root);
  const offered = new Set<string>(CONDUIT_MATERIALS.filter((item) => item.set === set).map((item) => item.id));
  const banks = isRaw(root) ? [...rawList(root.banks), ...(isRaw(root.bank) ? [root.bank] : [])] : [];
  const used = new Set(banks.flatMap((bank) => rawList(bank.conduits).map((conduit) => conduit.typeId)));
  return [...CONDUIT_TYPES.filter((type) => offered.has(type.material) || used.has(type.id)), ...projectConduitTypes(root)];
}

export function projectSpacers(root: unknown): SpacerRow[] {
  return readSpacers(projectRows(root, "spacers"));
}

function readSpacers(rows: Raw[]): SpacerRow[] {
  return rows.flatMap((row) => {
    if (!text(row.id) || !positive(row.odIn) || !positive(row.separationIn)) return [];
    const optional = (value: unknown) => (positive(value) ? value : null);
    const built = {
      id: text(row.id),
      vendor: text(row.vendor),
      series: text(row.series),
      partBase: text(row.partBase),
      partIntermediate: text(row.partIntermediate) || null,
      tradeSize: text(row.tradeSize),
      odIn: row.odIn,
      separationIn: row.separationIn,
      pitchIn: Number((row.odIn + row.separationIn).toFixed(4)),
      catalogPitchH: optional(row.catalogPitchH),
      catalogPitchV: optional(row.catalogPitchV),
      baseToCentreIn: optional(row.baseToCentreIn),
      source: text(row.source),
      builtIn: false,
    };
    return [{ ...built, notes: [...pitchNotes(built), ...(text(row.notes) ? [text(row.notes)] : [])] }];
  });
}

/** Built-in spacers as this file was made with them. A changed row would move the conduits it holds, so it waits for library.update. */
function builtinSpacers(root: unknown): readonly SpacerRow[] {
  const kept = isRaw(root) && isRaw(root.dataSnapshot) ? rawList(root.dataSnapshot.spacers) : [];
  if (kept.length === 0) return SPACERS;
  const rows = new Map(readSpacers(kept).map((row) => [row.id, { ...row, builtIn: true }]));
  return SPACERS.map((row) => {
    const own = rows.get(row.id);
    return own && SPACER_VALUES.some((key) => own[key] !== row[key]) ? own : row;
  });
}

/** The spacer values that place a conduit or are compared with the catalog. */
export const SPACER_VALUES = ["vendor", "tradeSize", "odIn", "separationIn", "baseToCentreIn", "catalogPitchH", "catalogPitchV"] as const;

export function allSpacers(root: unknown): SpacerRow[] {
  return [...builtinSpacers(root), ...projectSpacers(root)];
}
