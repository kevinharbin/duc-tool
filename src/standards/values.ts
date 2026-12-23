// SPDX-License-Identifier: GPL-3.0-only
/**
 * The N# values the tool uses, and the optional dataset that replaces some of
 * them for one project. Core spec section 7. The built-in module is never
 * changed: a project carries its replacement values beside it.
 */

import { fillLimitPercent, JAM_BAND, NEC, STANDARDS_MODULE, STANDARDS_MODULE_VERSION } from "./nec2026.ts";
import { SOIL_DEFAULTS } from "../schema/soil.ts";

export interface StandardsValues {
  /** Fill limit in percent for one cable, two cables, and three or more. */
  N11: { one: number; two: number; more: number };
  /** Jam ratio band for three equal cables, ends included. */
  N12: { low: number; high: number };
  /** Defaults offered for a blank soil entry. */
  N4: { earthRhoCcmPerW: number; ambientEarthC: number };
}

export const BUILTIN_VALUES: Readonly<StandardsValues> = {
  N11: { one: fillLimitPercent(1)!, two: fillLimitPercent(2)!, more: fillLimitPercent(3)! },
  N12: { ...JAM_BAND },
  N4: { ...SOIL_DEFAULTS },
};

const ALLOWED: { [K in keyof StandardsValues]: Record<string, [low: number, high: number]> } = {
  N11: { one: [1, 100], two: [1, 100], more: [1, 100] },
  N12: { low: [1, 10], high: [1, 10] },
  N4: { earthRhoCcmPerW: [1, 2000], ambientEarthC: [-50, 60] },
};

export const STANDARDS_FILE_TYPE = "duc.standards";

export interface StandardsOverride {
  name: string;
  /** Where the values come from: an edition and article, or a client standard. Never the text of it. */
  source: string;
  values: Partial<{ [K in keyof StandardsValues]: Partial<StandardsValues[K]> }>;
}

type Checked = { ok: true; value: StandardsOverride } | { ok: false; message: string };

export function readOverride(input: unknown): Checked {
  const no = (message: string): Checked => ({ ok: false, message });
  if (!isObject(input) || input.fileType !== STANDARDS_FILE_TYPE) return no(`This is not a standards dataset. Its fileType must be '${STANDARDS_FILE_TYPE}'.`);
  const name = typeof input.name === "string" ? input.name.trim() : "";
  const source = typeof input.source === "string" ? input.source.trim() : "";
  if (!name || !source) return no("A standards dataset needs a name and a source.");
  if (!isObject(input.values) || Object.keys(input.values).length === 0) return no("The dataset replaces no values.");
  const values: Record<string, Record<string, number>> = {};
  for (const [id, fields] of Object.entries(input.values)) {
    const allowed = ALLOWED[id as keyof StandardsValues];
    if (!allowed) return no(`${id} has no value that can be replaced. The dataset can hold ${Object.keys(ALLOWED).join(", ")}.`);
    if (!isObject(fields)) return no(`${id} must be an object of values.`);
    for (const [key, value] of Object.entries(fields)) {
      const range = Object.hasOwn(allowed, key) ? allowed[key] : undefined;
      if (!range) return no(`${id} has no value '${key}'. It can hold ${Object.keys(allowed).join(", ")}.`);
      if (typeof value !== "number" || !(value >= range[0] && value <= range[1])) return no(`${id} ${key} must be a number from ${range[0]} to ${range[1]}.`);
      (values[id] ??= {})[key] = value;
    }
  }
  const band = { ...BUILTIN_VALUES.N12, ...values.N12 };
  if (band.low >= band.high) return no("The low end of the N12 band must be below the high end.");
  return { ok: true, value: { name, source, values } };
}

/** The dataset a project file carries. A damaged one is ignored, and `problem` says so. */
export function overrideOf(root: unknown): { override: StandardsOverride | null; problem: string | null } {
  if (!isObject(root) || root.standardsOverride == null) return { override: null, problem: null };
  const read = readOverride(root.standardsOverride);
  return read.ok ? { override: read.value, problem: null } : { override: null, problem: `The standards dataset in this file is not used. ${read.message}` };
}

export function valuesFor(root: unknown): StandardsValues {
  const values = overrideOf(root).override?.values;
  return {
    N11: { ...BUILTIN_VALUES.N11, ...values?.N11 },
    N12: { ...BUILTIN_VALUES.N12, ...values?.N12 },
    N4: { ...BUILTIN_VALUES.N4, ...values?.N4 },
  };
}

/** "N12 low 2.8 → 2.7", one line per replaced value that differs. */
export function overrideLines(override: StandardsOverride): string[] {
  return Object.entries(override.values).flatMap(([id, fields]) =>
    Object.entries(fields).flatMap(([key, value]) => {
      const before = (BUILTIN_VALUES[id as keyof StandardsValues] as Record<string, number>)[key];
      return before === value ? [] : [`${id} ${key} ${before} → ${value}`];
    }));
}

/** What the project file records about the standards data in use. */
export function standardsRecord(root: unknown) {
  const { override } = overrideOf(root);
  return {
    module: STANDARDS_MODULE,
    version: STANDARDS_MODULE_VERSION,
    values: valuesFor(root),
    references: Object.values(NEC).map((ref) => ref.id),
    ...(override ? { override: { name: override.name, source: override.source } } : {}),
  };
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
