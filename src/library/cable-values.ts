// SPDX-License-Identifier: GPL-3.0-only
/** The values a circuit's cable takes from its library row, and which of them have been changed by hand. */

import type { UnitKind } from "../schema/unit-fields.ts";
import { isRaw, type Raw } from "../schema/layout.ts";
import { readTemperature } from "../schema/parse.ts";
import type { CableEntry, CableResult } from "./to-cable.ts";

export const CABLE_VALUES: { key: string; label: string; kind: UnitKind | "temperature" | "number" }[] = [
  { key: "rdc20", label: "Conductor DC resistance at 20 °C", kind: "resistance" },
  { key: "conductorDiameter", label: "Conductor diameter", kind: "section" },
  { key: "insulationOuterDiameter", label: "Diameter over insulation", kind: "section" },
  { key: "insulationThickness", label: "Insulation thickness", kind: "section" },
  { key: "jacketThickness", label: "Jacket thickness", kind: "section" },
  { key: "jacketOuterDiameter", label: "Overall diameter", kind: "section" },
  { key: "tempNormalC", label: "Normal temperature limit (°C)", kind: "temperature" },
  { key: "tempEmergC", label: "Emergency temperature limit (°C)", kind: "temperature" },
  { key: "permittivity", label: "Insulation permittivity", kind: "number" },
  { key: "insulationLossFactor", label: "Insulation loss factor (tan δ)", kind: "number" },
];

/** The cable as its library row gives it, with the resistivities already entered. Null for an entered cable. */
export function libraryCable(cable: unknown, lookup: (id: string, entry: CableEntry) => CableResult): Raw | null {
  if (!isRaw(cable) || typeof cable.libraryId !== "string") return null;
  const shield = isRaw(cable.shield) ? cable.shield : {};
  const built = lookup(cable.libraryId, { insulationRho: cable.insulationRho, jacketRho: cable.jacketRho, shieldRdc20: shield.rdc20 });
  return built.ok ? built.value.cable : null;
}

const LIMITS = ["tempNormalC", "tempEmergC"] as const;

/**
 * Temperature limits typed over the library row of `cable`, such as 75 °C for
 * terminations. They belong to the circuit, so a new cable keeps each one that
 * is below its own limit. A higher one was the old cable's, and is dropped.
 */
export function keptLimits(cable: unknown, row: Raw | null, next: Raw): Partial<Record<(typeof LIMITS)[number], number>> {
  if (!isRaw(cable) || !row) return {};
  return Object.fromEntries(LIMITS.flatMap((key) => {
    const entered = readTemperature(cable[key]);
    const own = readTemperature(next[key]);
    return entered != null && entered !== readTemperature(row[key]) && own != null && entered < own ? [[key, entered]] : [];
  }));
}
