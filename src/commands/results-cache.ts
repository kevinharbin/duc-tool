// SPDX-License-Identifier: GPL-3.0-only
/**
 * The last results of each bank, saved with a hash of the inputs they belong
 * to. Core spec section 8. On open the results are worked out again and
 * compared, so a change in the calculation is seen and not silent.
 */

import type { BankSolveReport, RatingReport } from "../engine/report.ts";
import type { Issue } from "../engine/types.ts";
import { isRaw, rawBanks, rawList, unitsOf, type Raw } from "../schema/layout.ts";
import { canonical } from "./data-snapshot.ts";

interface CachedRating {
  circuits: { id: string; currentA: number | null; temperatureC: number | null }[];
}

export interface CachedResult {
  inputHash: string;
  at: string;
  normal: CachedRating | null;
  emergency: CachedRating | null;
  /** The Reinforced variant, where the bank has one. */
  reinforced?: { normal: CachedRating | null; emergency: CachedRating | null } | null;
}

/** Results this far apart are the same: 0.1 % or 0.05 A, and 0.1 °C. */
export const CURRENT_TOLERANCE = 0.001;
const CURRENT_FLOOR_A = 0.05;
export const TEMPERATURE_TOLERANCE_C = 0.1;

/** Fields that never reach the calculation. */
const NOT_INPUTS = new Set(["name", "comment", "purpose", "provenance", "drawingNotes", "warningTape", "bareGrounds", "earthRhoSource", "concreteRhoSource", "ambientSource", "libraryId", "nominal", "typeId"]);

/** Two 53-bit hashes of the sorted inputs. It detects a change; it is not a signature. */
export function inputHash(root: unknown, bank: Raw): string {
  const { id: _, ...inputs } = bank;
  const text = `${unitsOf(root)}|${canonical(strip(inputs))}`;
  return `${mix(text, 1)}${mix(text, 2)}`;
}

function strip(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(strip);
  if (!isRaw(value)) return value;
  return Object.fromEntries(Object.entries(value).filter(([key]) => !NOT_INPUTS.has(key)).map(([key, item]) => [key, strip(item)]));
}

function mix(text: string, seed: number): string {
  let a = 0xdeadbeef ^ seed;
  let b = 0x41c6ce57 ^ seed;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    a = Math.imul(a ^ code, 2654435761);
    b = Math.imul(b ^ code, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(16).padStart(14, "0");
}

export function cacheResult(root: unknown, bank: Raw, report: BankSolveReport, at: string, reinforced?: BankSolveReport): CachedResult | null {
  // A result that did not settle is not a result to compare with.
  if ([report, reinforced].some((item) => item && (!item.ok || !item.final))) return null;
  const rows = (rating: RatingReport | null | undefined): CachedRating | null =>
    rating ? { circuits: rating.circuits.map(({ id, currentA, temperatureC }) => ({ id, currentA, temperatureC })) } : null;
  return { inputHash: inputHash(root, bank), at, normal: rows(report.normal), emergency: rows(report.emergency), ...(reinforced ? { reinforced: { normal: rows(reinforced.normal), emergency: rows(reinforced.emergency) } } : {}) };
}

export function cachedIn(root: unknown): Map<string, CachedResult> {
  const cache = isRaw(root) && isRaw(root.resultsCache) && isRaw(root.resultsCache.banks) ? root.resultsCache.banks : {};
  return new Map(Object.entries(cache).filter((entry): entry is [string, Raw & CachedResult] => isRaw(entry[1]) && typeof entry[1].inputHash === "string"));
}

/** The cache to save: only results that belong to the inputs as they are now. */
export function resultsCache(root: unknown, fresh: ReadonlyMap<string, CachedResult>): Raw | null {
  const old = cachedIn(root);
  const banks: Raw = {};
  for (const { bank, id } of rawBanks(root)) {
    const hash = inputHash(root, bank);
    const kept = [fresh.get(id), old.get(id)].find((item) => item?.inputHash === hash);
    if (kept) banks[id] = kept;
  }
  return Object.keys(banks).length > 0 ? { banks } : null;
}

/** Compares the results saved in a file with a new solve of the same bank. `report` is null when it could not be solved. */
export function checkSaved(root: unknown, bankId: string, report: BankSolveReport | null, reinforced?: BankSolveReport): Issue[] {
  const before = cachedIn(root).get(bankId);
  const found = rawBanks(root).find((item) => item.id === bankId);
  if (!before || !found) return [];
  const after = report ? cacheResult(root, found.bank, report, before.at, reinforced) : null;
  if (after) return compareResults(found.name, before, after);
  return [{ code: "RESULTS_CHANGED", message: `Bank ${found.name} has saved results, but a new calculation with the same inputs gave no final result. Run it and check before use.`, path: found.name }];
}

/** What differs between the saved results and the ones worked out now. */
export function compareResults(bankName: string, before: CachedResult, after: CachedResult): Issue[] {
  const lines: string[] = [];
  const ratings = [["", before, after], ["Reinforced ", before.reinforced, after.reinforced]] as const;
  for (const [variant, was, is] of ratings) for (const rating of ["normal", "emergency"] as const) {
    const [old, now] = [rowsById(was?.[rating]), rowsById(is?.[rating])];
    for (const id of new Set([...old.keys(), ...now.keys()])) {
      const [a, b] = [old.get(id), now.get(id)];
      const word = `${variant}${id}${rating === "emergency" ? " emergency" : ""}`;
      if (!apart(a?.currentA, b?.currentA, (x, y) => Math.max(CURRENT_FLOOR_A, CURRENT_TOLERANCE * Math.max(Math.abs(x), Math.abs(y)))) &&
        !apart(a?.temperatureC, b?.temperatureC, () => TEMPERATURE_TOLERANCE_C)) continue;
      lines.push(`${word} was ${show(a?.currentA, "A")} at ${show(a?.temperatureC, "°C")}, now ${show(b?.currentA, "A")} at ${show(b?.temperatureC, "°C")}`);
    }
  }
  if (lines.length === 0) return [];
  const more = lines.length > 6 ? `; and ${lines.length - 6} more` : "";
  return [{ code: "RESULTS_CHANGED", message: `Bank ${bankName} gives other results than the ones saved in the file, with the same inputs: ${lines.slice(0, 6).join("; ")}${more}. Check them before use.`, path: bankName }];
}

function rowsById(rating: CachedRating | null | undefined) {
  return new Map(rawList(rating?.circuits).map((row) => [String(row.id), row as unknown as CachedRating["circuits"][number]]));
}

function apart(a: number | null | undefined, b: number | null | undefined, tolerance: (a: number, b: number) => number): boolean {
  if (typeof a !== "number" || typeof b !== "number") return (a ?? null) !== (b ?? null);
  return Math.abs(a - b) > tolerance(a, b);
}

function show(value: number | null | undefined, unit: string): string {
  return typeof value === "number" ? `${value.toFixed(1)} ${unit}` : "none";
}
