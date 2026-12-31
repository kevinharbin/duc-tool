// SPDX-License-Identifier: GPL-3.0-only
/** Which values of a bank have no cited source, so results that use them carry EXAMPLE DATA. */

import type { BankSolveReport } from "../engine/report.ts";
import type { ProvenanceEntry, ProvenanceTag } from "../schema/document.ts";
import { offeredRhos, type RowLookup } from "../library/offered-values.ts";
import { rawList, type Raw } from "../schema/layout.ts";
import { soilSource } from "../schema/soil.ts";

const THERMAL_PATH = /(?:^|\.)(earthRho|earthRhoKmPerW|concreteRho|concreteRhoKmPerW|ambientEarthC|ambientC|wallRho|wallThermalResistivity|insulationRho|jacketRho|alphaIn2PerHour)$/;

export interface ExampleFlag {
  where: string;
  quantity: string;
  reason: string;
}

export function isThermalPath(path: string): boolean {
  return THERMAL_PATH.test(path);
}

export function isCitedTag(tag: ProvenanceTag): boolean {
  return tag === "library" || /^\[N\d+\]$/.test(tag);
}

/**
 * A soil value with a recorded source is not example data, and neither is a cable
 * resistivity that is the one offered for its library row. Assumed soil values and
 * offered cable values are listed with the assumptions instead.
 */
export function unvalidatedThermalPaths(provenance: ProvenanceEntry[], bankIndex: number, bank: Raw | null | undefined, units: "us" | "si" = "us", rowOf?: RowLookup): string[] {
  const offered = rawList(bank?.circuits).map((circuit) => offeredRhos(circuit, units, rowOf));
  const isOffered = (path: string) => {
    const match = /\.circuits\[(\d+)\]\.cable\.(insulationRho|jacketRho)$/.exec(path);
    return match != null && offered[Number(match[1])]?.[match[2] as "insulationRho" | "jacketRho"] === true;
  };
  return provenance
    .filter((entry) => isThermalPath(entry.path) && !isCitedTag(entry.tag) && (entry.path.startsWith(`banks[${bankIndex}].`) || entry.path.startsWith("bank.")) && !isOffered(entry.path) && !soilSource(bank, entry.path.slice(entry.path.lastIndexOf(".") + 1)))
    .map((entry) => entry.path);
}

/** Flags the solver raised, for every rating of every variant, each once. */
export function exampleFlagsOf(...reports: (BankSolveReport | null | undefined)[]): ExampleFlag[] {
  const out = new Map<string, ExampleFlag>();
  for (const flag of reports.flatMap((report) => [...(report?.normal?.exampleData ?? []), ...(report?.emergency?.exampleData ?? [])])) {
    const key = `${flag.quantity}|${flag.where}|${flag.reason}`;
    if (!out.has(key)) out.set(key, { where: flag.where, quantity: flag.quantity, reason: flag.reason });
  }
  return [...out.values()];
}

/** The same flag on many conductors is one line. */
export function groupFlags(flags: ExampleFlag[]): string[] {
  const groups = new Map<string, string[]>();
  for (const { quantity, where, reason } of flags) {
    const key = `${quantity}. ${reason}`;
    groups.set(key, [...(groups.get(key) ?? []), where]);
  }
  return [...groups].map(([what, where]) => `${what} At: ${where.join(", ")}.`);
}
