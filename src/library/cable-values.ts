// SPDX-License-Identifier: GPL-3.0-only
/** The values a circuit's cable takes from its library row, and which of them have been changed by hand. */

import type { UnitKind } from "../schema/unit-fields.ts";
import { isRaw, type Raw } from "../schema/layout.ts";
import type { CableEntry, CableResult } from "./to-cable.ts";

export const CABLE_VALUES: { key: string; label: string; kind: UnitKind | "temperature" }[] = [
  { key: "rdc20", label: "Conductor DC resistance at 20 °C", kind: "resistance" },
  { key: "conductorDiameter", label: "Conductor diameter", kind: "section" },
  { key: "insulationOuterDiameter", label: "Diameter over insulation", kind: "section" },
  { key: "insulationThickness", label: "Insulation thickness", kind: "section" },
  { key: "jacketThickness", label: "Jacket thickness", kind: "section" },
  { key: "jacketOuterDiameter", label: "Overall diameter", kind: "section" },
  { key: "tempNormalC", label: "Normal temperature limit (°C)", kind: "temperature" },
  { key: "tempEmergC", label: "Emergency temperature limit (°C)", kind: "temperature" },
];

/** The cable as its library row gives it, with the resistivities already entered. Null for an entered cable. */
export function libraryCable(cable: unknown, lookup: (id: string, entry: CableEntry) => CableResult): Raw | null {
  if (!isRaw(cable) || typeof cable.libraryId !== "string") return null;
  const shield = isRaw(cable.shield) ? cable.shield : {};
  const built = lookup(cable.libraryId, { insulationRho: cable.insulationRho, jacketRho: cable.jacketRho, shieldRdc20: shield.rdc20 });
  return built.ok ? built.value.cable : null;
}
