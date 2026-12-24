// SPDX-License-Identifier: GPL-3.0-only
/**
 * Which document fields carry a unit. Core spec section 3: a bare number is
 * read in project units, so a unit switch first writes the old unit onto every
 * bare number. The solver then reads the same metres, K·m/W and Ω/m as before.
 */

import { IN_PER_M } from "../engine/units.ts";
import { isRaw, rawBanks, type Raw } from "./layout.ts";
import { readLength, readResistance, readRho } from "./parse.ts";

export type UnitSystem = "us" | "si";
export type UnitKind = "section" | "run" | "rho" | "resistance";

/** The unit a bare number is read in. The names are the ones the parser accepts. */
export const BARE_UNIT: Record<UnitKind, Record<UnitSystem, string>> = {
  section: { us: "in", si: "mm" },
  run: { us: "ft", si: "m" },
  rho: { us: "Ccm/W", si: "K·m/W" },
  resistance: { us: "uOhm/ft", si: "Ohm/m" },
};

const FIELDS: Record<string, UnitKind> = {
  ...Object.fromEntries([
    "width", "height", "topDepth", "x", "y", "depth", "innerDiameter", "idIn", "wallThickness", "outerDiameter",
    "overallDiameter", "phaseSpacing", "conductorDiameter", "insulationOuterDiameter", "insulationThickness",
    "jacketThickness", "jacketOuterDiameter", "dielectricInnerDiameter", "dielectricOuterDiameter", "thickness", "wireSize", "wireDiameter", "meanDiameter",
    "x0", "pitchH", "pitchV", "barDiameter", "spacing", "clear", "cover", "minClear", "minCover", "minTopDepth", "diameter",
  ].map((key) => [key, "section" as const])),
  ...Object.fromEntries([
    "earthRho", "earthRhoKmPerW", "concreteRho", "concreteRhoKmPerW", "wallRho", "wallThermalResistivity", "insulationRho", "jacketRho",
  ].map((key) => [key, "rho" as const])),
  runLength: "run",
  rdc20: "resistance",
};

/** Objects and lists inside a bank that hold such fields. Anything else in the file is left alone. */
const HOLDERS = new Set(["envelope", "conduits", "circuits", "grounds", "neutral", "burial", "placements", "cable", "shield", "metallicLayer", "array", "reinforced", "bareGrounds", "warningTape", "heatSources"]);

function isBare(value: unknown): boolean {
  if (typeof value === "number") return Number.isFinite(value);
  return typeof value === "string" && value.trim() !== "" && Number.isFinite(Number(value));
}

/** Every bare number in the banks, with the unit it is read in now written out. */
export function writeOutUnits(root: Raw, units: UnitSystem): { path: string; value: string }[] {
  const out: { path: string; value: string }[] = [];
  for (const { bank, path } of rawBanks(root)) walkBare(bank, units, (_holder, _key, value, at) => out.push({ path: `${path}.${at}`, value }));
  return out;
}

/** A copy of a file with the unit written onto every bare number in its banks. */
export function withUnits(root: unknown, units: UnitSystem): unknown {
  const copy = structuredClone(root);
  for (const { bank } of rawBanks(copy)) writeOutFields(bank, units);
  return copy;
}

/** The same for a bank, conduit or circuit, or some of its fields, in place. */
export function writeOutFields(holder: Raw, units: UnitSystem): void {
  walkBare(holder, units, (item, key, value) => (item[key] = value));
}

function walkBare(root: Raw, units: UnitSystem, found: (holder: Raw, key: string, value: string, path: string) => void): void {
  const walk = (holder: Raw, path: string) => {
    for (const [key, value] of Object.entries(holder)) {
      const kind = Object.hasOwn(FIELDS, key) ? FIELDS[key] : undefined;
      if (kind && isBare(value)) found(holder, key, `${String(value).trim()} ${BARE_UNIT[kind][units]}`, `${path}${key}`);
      if (!HOLDERS.has(key)) continue;
      if (Array.isArray(value)) value.forEach((item, i) => isRaw(item) && walk(item, `${path}${key}[${i}].`));
      else if (isRaw(value)) walk(value, `${path}${key}.`);
    }
  };
  walk(root, "");
}

const SYSTEM: Record<string, UnitSystem> = {
  in: "us", inch: "us", inches: "us", ft: "us", foot: "us", feet: "us", mm: "si", m: "si",
  "ccm/w": "us", "c-cm/w": "us", "degccm/w": "us", "km/w": "si",
  "uohm/ft": "us", "µohm/ft": "us", "microohm/ft": "us", "ohm/kft": "us", "ohm/1000ft": "us", "ohm/m": "si", "ω/m": "si",
};

/** The number of a stored value in the project's unit for its kind, whatever unit it was typed in. Null when it cannot be read. */
export function numberIn(value: unknown, units: UnitSystem, kind: UnitKind): number | null {
  if (value == null || String(value).trim() === "") return null;
  if (isBare(value)) return Number(value);
  const text = String(value);
  const si = kind === "rho" ? readRho(text, units) : kind === "resistance" ? readResistance(text, units) : readLength(text, units, kind);
  if (si == null) return null;
  const scale = units === "si"
    ? { section: 1000, run: 1, rho: 1, resistance: 1 }[kind]
    : { section: IN_PER_M, run: IN_PER_M / 12, rho: 100, resistance: 0.3048e6 }[kind];
  return Number((si * scale).toPrecision(7));
}

/** A stored value for an entry box: as typed when it is in the project's units, converted when it is not. */
export function shownIn(value: unknown, units: UnitSystem, kind: UnitKind): string {
  if (value == null) return "";
  const text = String(value);
  const unit = /^[+-]?[\d.]+(?:e[+-]?\d+)?\s*(.+)$/i.exec(text.trim())?.[1]?.toLowerCase().replace(/[·\s]/g, "");
  if (!unit || (SYSTEM[unit] ?? units) === units) return text;
  const number = numberIn(text, units, kind);
  return number == null ? text : `${number} ${BARE_UNIT[kind][units]}`;
}
