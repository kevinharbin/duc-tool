// SPDX-License-Identifier: GPL-3.0-only
/** The plain objects of a project file. */

export type Raw = Record<string, unknown>;

export function isRaw(value: unknown): value is Raw {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** True for nothing, or for text with nothing in it. */
export function blank(value: unknown): boolean {
  return value == null || (typeof value === "string" && value.trim() === "");
}

export function rawList(value: unknown): Raw[] {
  return Array.isArray(value) ? value.filter(isRaw) : [];
}
