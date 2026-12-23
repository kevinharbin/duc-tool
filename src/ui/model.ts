// SPDX-License-Identifier: GPL-3.0-only
/**
 * Editor shell view model. Core spec section 9.
 * Drawing and results are derived from a normalised bank and calc.run.
 * Rebar is drawn on the Reinforced view and is not an input to the result.
 */

import type { BankSolveReport } from "../engine/report.ts";
import type { NormalizedBank } from "../engine/types.ts";
import type { ProvenanceEntry, ProvenanceTag } from "../schema/document.ts";
import { IN_PER_M } from "../engine/units.ts";

export const IEC_NOTICE = "IEC-style, unverified. No calculation is run for IEC-style.";

export const SOLVE_MODES = [
  { id: "A", label: "Uniform ampacity", about: "All solve-for circuits rise together until one reaches its temperature limit. Fixed loads stay as entered." },
  { id: "B", label: "Individual ampacity", about: "Each solve-for circuit runs at its own temperature limit. This is the default." },
  { id: "C", label: "Temperature check", about: "Every circuit stays at its entered load and its temperature is worked out. Each circuit needs a load." },
  { id: "D", label: "Mixed", about: "Each circuit follows its own role: solve for ampacity, fixed current or fixed temperature." },
] as const;

export const STEPS = [
  { id: "project", label: "Project" },
  { id: "geometry", label: "Geometry" },
  { id: "conduits", label: "Conduits & cables" },
  { id: "soil", label: "Soil / thermal" },
  { id: "run", label: "Run" },
  { id: "results", label: "Results" },
  { id: "file", label: "Save / open" },
] as const;

export type StepId = (typeof STEPS)[number]["id"];

const THERMAL_PATH = /(?:^|\.)(earthRho|earthRhoKmPerW|concreteRho|concreteRhoKmPerW|ambientEarthC|ambientC|wallRho|wallThermalResistivity|insulationRho|jacketRho|alphaIn2PerHour)$/;

export interface DrawnConduit {
  id: string;
  cx: number;
  cy: number;
  /** True outside radius, same units as the envelope. */
  outerR: number;
  innerR: number;
}

export interface DrawnBank {
  width: number;
  height: number;
  conduits: DrawnConduit[];
}

/** Conduit box as a percentage of the envelope, so the outer edge is the true OD. */
export interface ConduitBox {
  id: string;
  leftPct: number;
  topPct: number;
  widthPct: number;
  heightPct: number;
  borePct: number;
}

export interface CircuitResultRow {
  circuitId: string;
  conduitIds: string[];
  ampacityA: number | null;
  temperatureC: number | null;
  emergencyAmpacityA: number | null;
  emergencyTemperatureC: number | null;
  /** The current was entered, so it is a load and not a solved ampacity. */
  loadEntered: boolean;
  /** Limit the conductor is over, or null. */
  overLimitC: number | null;
  emergencyOverLimitC: number | null;
}

export interface ExampleFlag {
  where: string;
  quantity: string;
  reason: string;
}

export interface ShellView {
  drawing: DrawnBank | null;
  /** Null when the bank is IEC-style: the table is not shown and no result numbers are formatted. */
  rows: CircuitResultRow[] | null;
  iec: boolean;
  notice: string | null;
  exampleData: boolean;
  unvalidatedPaths: string[];
  exampleFlags: ExampleFlag[];
  methodLabel: string;
  solveMode: string;
}

export interface Selection {
  kind: "conduit" | "circuit";
  id: string;
  /** Other ids in a table or drawing range. The active id stays in `id`. */
  ids?: string[];
}

export function drawBank(bank: NormalizedBank): DrawnBank | null {
  if (!bank.envelope) return null;
  return {
    width: bank.envelope.widthM,
    height: bank.envelope.heightM,
    conduits: bank.conduits.map((conduit) => ({
      id: conduit.id,
      cx: conduit.xM,
      cy: conduit.yM,
      outerR: conduit.outerDiameterM / 2,
      innerR: conduit.innerDiameterM / 2,
    })),
  };
}

export function conduitBoxes(drawn: DrawnBank): ConduitBox[] {
  return drawn.conduits.map((conduit) => {
    const outer = conduit.outerR * 2;
    return {
      id: conduit.id,
      leftPct: ((conduit.cx - conduit.outerR) / drawn.width) * 100,
      topPct: ((conduit.cy - conduit.outerR) / drawn.height) * 100,
      widthPct: (outer / drawn.width) * 100,
      heightPct: (outer / drawn.height) * 100,
      borePct: conduit.outerR === 0 ? 0 : (conduit.innerR / conduit.outerR) * 100,
    };
  });
}

export function circuitRows(bank: NormalizedBank, report: BankSolveReport): CircuitResultRow[] {
  if (report.method === "iec-style" || !report.normal) return [];
  return report.normal.circuits.map((circuit) => {
    const emergency = report.emergency?.final ? report.emergency.circuits.find((item) => item.id === circuit.id) : undefined;
    // A solve that did not finish has no result to show. Its error says why.
    const final = report.normal!.final;
    return {
      circuitId: circuit.id,
      conduitIds: conduitIdsFor(bank, circuit.id),
      ampacityA: final ? circuit.currentA : null,
      temperatureC: final ? circuit.temperatureC : null,
      emergencyAmpacityA: emergency?.currentA ?? null,
      emergencyTemperatureC: emergency?.temperatureC ?? null,
      loadEntered: circuit.role === "fixed-current" || (circuit.role === "solve-for" && report.solveMode === "C"),
      overLimitC: final && circuit.overLimit ? circuit.limitC : null,
      emergencyOverLimitC: emergency?.overLimit ? emergency.limitC : null,
    };
  });
}

/** Definite display to 0.1, matching the result-table rule. No band. */
export function formatResultNumber(value: number | null): string {
  if (value == null || !Number.isFinite(value)) return "—";
  return value.toFixed(1);
}

export function formatLength(metres: number, units: "us" | "si"): string {
  if (!Number.isFinite(metres)) return "—";
  if (units === "si") return `${metres.toFixed(4)} m`;
  return `${(metres * IN_PER_M).toFixed(3)} in`;
}

export function formatRho(kmPerW: number): string {
  if (!Number.isFinite(kmPerW)) return "—";
  return `${kmPerW.toFixed(3)} K·m/W`;
}

export function isCitedTag(tag: ProvenanceTag): boolean {
  return tag === "library" || /^\[N\d+\]$/.test(tag);
}

export function unvalidatedThermalPaths(provenance: ProvenanceEntry[], bankIndex: number): string[] {
  return provenance
    .filter((entry) => isThermalPath(entry.path) && !isCitedTag(entry.tag) && inBank(entry.path, bankIndex))
    .map((entry) => entry.path);
}

export function shellView(input: {
  bank: NormalizedBank | null;
  report: BankSolveReport | null;
  method: string | null;
  provenance: ProvenanceEntry[];
  bankIndex: number;
}): ShellView {
  const iec = input.method === "iec-style" || input.bank?.method === "iec-style" || input.report?.method === "iec-style";
  const unvalidatedPaths = input.bank ? unvalidatedThermalPaths(input.provenance, input.bankIndex) : [];
  const exampleFlags = exampleFlagsOf(input.report);
  const drawing = input.bank ? drawBank(input.bank) : null;
  return {
    drawing,
    rows: iec || !input.bank || !input.report || !input.report.normal?.final ? null : circuitRows(input.bank, input.report),
    iec,
    notice: iec ? IEC_NOTICE : null,
    exampleData: unvalidatedPaths.length > 0 || exampleFlags.length > 0,
    unvalidatedPaths,
    exampleFlags,
    methodLabel: input.report?.methodLabel ?? (iec ? "IEC-style, unverified" : input.bank ? "Neher-McGrath" : ""),
    solveMode: input.report?.solveMode ?? input.bank?.solveMode ?? "",
  };
}

export function highlightedIds(bank: NormalizedBank, selection: Selection | null): { conduits: string[]; circuits: string[] } {
  if (!selection) return { conduits: [], circuits: [] };
  const ids = selection.ids?.length ? selection.ids : [selection.id];
  if (selection.kind === "circuit") {
    return { conduits: unique(ids.flatMap((id) => conduitIdsFor(bank, id))), circuits: ids };
  }
  return {
    conduits: ids,
    circuits: unique(ids.flatMap((id) => bank.conductors.filter((conductor) => conductor.conduitId === id).map((conductor) => conductor.circuitId))),
  };
}

export function isThermalPath(path: string): boolean {
  return THERMAL_PATH.test(path);
}

function exampleFlagsOf(report: BankSolveReport | null): ExampleFlag[] {
  const flags = [...(report?.normal?.exampleData ?? []), ...(report?.emergency?.exampleData ?? [])];
  const seen = new Set<string>();
  const out: ExampleFlag[] = [];
  for (const flag of flags) {
    const key = `${flag.quantity}|${flag.where}|${flag.reason}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ where: flag.where, quantity: flag.quantity, reason: flag.reason });
  }
  return out;
}

function conduitIdsFor(bank: NormalizedBank, circuitId: string): string[] {
  return unique(bank.conductors.filter((conductor) => conductor.circuitId === circuitId).map((conductor) => conductor.conduitId));
}

function inBank(path: string, bankIndex: number): boolean {
  return path.startsWith(`banks[${bankIndex}].`) || path.startsWith("bank.");
}

function unique(values: string[]): string[] {
  return [...new Set(values)];
}
