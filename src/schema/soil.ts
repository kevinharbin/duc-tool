// SPDX-License-Identifier: GPL-3.0-only
/** Soil entry rules. Core spec section 3, soil thermal resistivity input. */

import type { Issue, NormalizedBank } from "../engine/types.ts";
import type { Raw } from "./layout.ts";

/** Offered for a blank entry: the resistivities from [N4], the temperature as common use. Never used until the user accepts it. */
export const SOIL_DEFAULTS = { earthRhoCcmPerW: 90, concreteRhoCcmPerW: 55, ambientEarthC: 20 } as const;
export const N4_SOURCE = "Annex B, B.2 basis [N4]";
/** Source of the offered 20 °C earth temperature. Kevin Harbin, 2026-12-31. */
export const COMMON_USE = "Common Use";
/** High end of the usual range for concrete. Offered as an assumption. */
export const CAUTIOUS_CONCRETE_CCM_PER_W = 85;
export const ASSUMED = "Assumed";
/** Earth resistivity by kind of soil, °C·cm/W. The Annex B values [N4]. */
export const SOIL_TYPES: readonly { id: string; label: string; ccmPerW: number; source: string }[] = [
  { id: "average", label: "Average soil", ccmPerW: SOIL_DEFAULTS.earthRhoCcmPerW, source: N4_SOURCE },
  { id: "damp", label: "Damp soil", ccmPerW: 60, source: "Annex B, damp soil [N4]" },
  { id: "very-dry", label: "Very dry soil", ccmPerW: 120, source: "Annex B, very dry soil [N4]" },
];

export const RHO_SOURCES = ["IEEE 442 field test", "Lab test", "Geotech report", ASSUMED];
export const AMBIENT_SOURCES = ["Field measurement", "Geotech report", "Published soil temperatures", COMMON_USE, ASSUMED];

const SOURCED: { values: string[]; source: string; name: string }[] = [
  { values: ["ambientEarthC", "ambientC"], source: "ambientSource", name: "ambient earth temperature" },
  { values: ["earthRho", "earthRhoKmPerW"], source: "earthRhoSource", name: "earth thermal resistivity" },
  { values: ["concreteRho", "concreteRhoKmPerW"], source: "concreteRhoSource", name: "concrete thermal resistivity" },
];

/** The recorded source of a soil value, by either of its names in the file. Blank when there is none. */
export function soilSource(bank: Raw | null | undefined, key: string): string {
  const field = SOURCED.find((item) => item.values.includes(key));
  const source = field ? bank?.[field.source] : null;
  return typeof source === "string" ? source.trim() : "";
}

/** One line for the soil values that are marked as assumed. */
export function soilAssumptions(bank: Raw): string[] {
  const inEarth = bank.installation === "direct-buried-conduit" || bank.installation === "direct-buried-cable";
  const names = SOURCED.filter((item) => bank[item.source] === ASSUMED && item.values.some((key) => bank[key] != null) && !(inEarth && item.source === "concreteRhoSource")).map((item) => item.name);
  return names.length === 0 ? [] : [`Assumed, not measured: ${names.join(", ")}.`];
}

const RANGE_CCM_PER_W = { low: 30, high: 300 };

/** A hint for a resistivity outside 30 to 300 °C·cm/W, or null. */
export function rhoRangeHint(kmPerW: number | null, name: string): string | null {
  if (kmPerW == null) return null;
  const value = kmPerW * 100;
  if (value >= RANGE_CCM_PER_W.low - 1e-9 && value <= RANGE_CCM_PER_W.high + 1e-9) return null;
  return `${name} thermal resistivity is ${Number(value.toPrecision(4))} °C·cm/W, outside the usual ${RANGE_CCM_PER_W.low} to ${RANGE_CCM_PER_W.high}. Check the value and its unit.`;
}

const CABLE_RANGE_CCM_PER_W = { low: 200, high: 1000 };

/** A hint for insulation or a jacket outside 200 to 1000 °C·cm/W, or null. It catches a value typed in the other unit. */
export function cableRhoHint(kmPerW: number | null, name: string): string | null {
  if (kmPerW == null) return null;
  const { low, high } = CABLE_RANGE_CCM_PER_W;
  const value = kmPerW * 100;
  if (value >= low - 1e-9 && value <= high + 1e-9) return null;
  return `${name} thermal resistivity is ${Number(value.toPrecision(4))} °C·cm/W (${Number(kmPerW.toPrecision(4))} K·m/W), outside the usual ${low} to ${high} °C·cm/W. Check the value and its unit.`;
}

/** One hint for each material of each circuit that needs it. */
export function cableRhoWarnings(bank: Pick<NormalizedBank, "circuits" | "conductors">): Issue[] {
  return bank.circuits.flatMap((circuit) => {
    const cable = bank.conductors.find((item) => item.circuitId === circuit.id && item.kind === "phase");
    if (!cable) return [];
    const insulation = cableRhoHint(cable.insulationRhoKmPerW, "Insulation");
    // A blank jacket value is the insulation's.
    const jacket = cable.jacketRhoKmPerW === cable.insulationRhoKmPerW ? null : cableRhoHint(cable.jacketRhoKmPerW, "Jacket");
    return [insulation, jacket].flatMap((message) => (message ? [{ code: "CABLE_RHO_RANGE", message: `Circuit ${circuit.id}: ${message}`, path: circuit.id }] : []));
  });
}

export function soilWarnings(bank: { earthRhoKmPerW: number; concreteRhoKmPerW: number; installation: string }): Issue[] {
  const hints = [
    rhoRangeHint(bank.earthRhoKmPerW, "Earth"),
    bank.installation === "duct-bank" ? rhoRangeHint(bank.concreteRhoKmPerW, "Concrete") : null,
  ];
  return hints.flatMap((message) => (message ? [{ code: "SOIL_RANGE", message }] : []));
}

const MM2_PER_S_PER_IN2_PER_H = 645.16 / 3600;

/** Soil diffusivity in in²/h. A bare number is in²/h in US units and mm²/s in SI units. Null when it cannot be read. */
export function readDiffusivity(value: unknown, units: "us" | "si"): number | null {
  const match = /^\s*(\d*\.?\d+(?:e[-+]?\d+)?)\s*(.*?)\s*$/i.exec(String(value ?? ""));
  if (!match) return null;
  const n = Number(match[1]);
  const unit = match[2]!.toLowerCase().replace(/²|\^2/g, "2").replace(/\s/g, "") || (units === "us" ? "in2/h" : "mm2/s");
  const factor = { "in2/h": 1, "in2/hr": 1, "mm2/s": 1 / MM2_PER_S_PER_IN2_PER_H, "m2/s": 1e6 / MM2_PER_S_PER_IN2_PER_H }[unit];
  return factor === undefined || !(n > 0) || !Number.isFinite(n) ? null : n * factor;
}

export function diffusivityMm2PerS(in2PerHour: number): number {
  return in2PerHour * MM2_PER_S_PER_IN2_PER_H;
}
