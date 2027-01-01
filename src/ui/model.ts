// SPDX-License-Identifier: GPL-3.0-only
/**
 * Editor shell view model. Core spec section 9.
 * Drawing and results are derived from a normalized bank and calc.run.
 * Rebar is drawn on the Reinforced view and is not an input to the result.
 */

import { IEC_LABEL, IEC_NOTICE } from "../engine/iec.ts";
import { UNEVEN_SHARE } from "../engine/parallel.ts";
import type { BankSolveReport, CircuitReport, ConductorReport } from "../engine/report.ts";
import type { NormalizedBank } from "../engine/types.ts";
import type { ProvenanceEntry } from "../schema/document.ts";
import { IN_PER_M } from "../engine/units.ts";
import type { RowLookup } from "../library/offered-values.ts";
import type { Raw } from "../schema/layout.ts";
import { exampleFlagsOf, unvalidatedThermalPaths, type ExampleFlag } from "../results/example-data.ts";
import { loadEntered } from "../results/summary.ts";

export { isCitedTag, isThermalPath, unvalidatedThermalPaths, type ExampleFlag } from "../results/example-data.ts";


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
  /** One conductor's equal share of the current. */
  ampacityA: number | null;
  /** The parallel cable that carries the most, where the sets share unevenly enough for the warning. */
  most: { currentA: number; conduitId: string } | null;
  temperatureC: number | null;
  emergencyAmpacityA: number | null;
  emergencyTemperatureC: number | null;
  /** The current was entered, so it is a load and not a solved ampacity. */
  loadEntered: boolean;
  /** Limit the conductor is over, or null. */
  overLimitC: number | null;
  emergencyOverLimitC: number | null;
  /** The cable has an emergency limit, so an emergency rating applies. */
  hasEmergency: boolean;
  emergencyLimitC: number | null;
  /** Conduit with the hottest conductor. */
  limitingConduitId: string | null;
}

export interface ShellView {
  drawing: DrawnBank | null;
  /** Null without a finished run. */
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

function mostOf(conductors: readonly ConductorReport[], circuit: CircuitReport): CircuitResultRow["most"] {
  let most: CircuitResultRow["most"] = null;
  for (const item of conductors) {
    if (item.circuitId !== circuit.id || item.kind !== "phase" || item.currentA == null || circuit.currentA == null) continue;
    if (item.currentA > circuit.currentA * UNEVEN_SHARE && item.currentA > (most?.currentA ?? 0) + 1e-3) most = { currentA: item.currentA, conduitId: item.conduitId };
  }
  return most;
}

/** What goes after the ampacity of parallel cables that share unevenly. Empty otherwise. */
export function mostText(row: CircuitResultRow): string {
  return row.most ? `average, ${formatResultNumber(row.most.currentA)} in ${row.most.conduitId}` : "";
}

export function circuitRows(bank: NormalizedBank, report: BankSolveReport): CircuitResultRow[] {
  if (!report.normal) return [];
  return report.normal.circuits.map((circuit) => {
    const other = report.emergency?.circuits.find((item) => item.id === circuit.id);
    const hasEmergency = other != null && !other.emergencyNotApplicable;
    // Without an emergency limit the circuit is only held at its normal current, which is not a rating.
    const emergency = report.emergency?.final && hasEmergency ? other : undefined;
    // A solve that did not finish has no result to show. Its error says why.
    const final = report.normal!.final;
    return {
      circuitId: circuit.id,
      conduitIds: conduitIdsFor(bank, circuit.id),
      ampacityA: final ? circuit.currentA : null,
      most: final ? mostOf(report.normal!.conductors, circuit) : null,
      temperatureC: final ? circuit.temperatureC : null,
      emergencyAmpacityA: emergency?.currentA ?? null,
      emergencyTemperatureC: emergency?.temperatureC ?? null,
      loadEntered: loadEntered(circuit.role, report.solveMode),
      overLimitC: final && circuit.overLimit ? circuit.limitC : null,
      emergencyOverLimitC: emergency?.overLimit ? emergency.limitC : null,
      hasEmergency,
      emergencyLimitC: emergency?.limitC ?? null,
      limitingConduitId: final ? report.normal!.conductors.find((item) => item.id === circuit.limitingConductorId)?.conduitId ?? null : null,
    };
  });
}

/** Definite display to 0.1, matching the result-table rule. No band. */
export function formatResultNumber(value: number | null): string {
  if (value == null || !Number.isFinite(value)) return "—";
  return value.toFixed(1);
}

export function formatLength(meters: number, units: "us" | "si"): string {
  if (!Number.isFinite(meters)) return "—";
  if (units === "si") return `${meters.toFixed(4)} m`;
  return `${(meters * IN_PER_M).toFixed(3)} in`;
}

export function shellView(input: {
  bank: NormalizedBank | null;
  report: BankSolveReport | null;
  /** The Reinforced variant of the same run, for its EXAMPLE DATA flags. */
  reinforced?: BankSolveReport | null;
  method: string | null;
  provenance: ProvenanceEntry[];
  bankIndex: number;
  /** The bank as the file has it, for its recorded soil sources. */
  raw?: Raw | null;
  units?: "us" | "si";
  /** Finds a built-in cable, to tell an offered value from a typed one. */
  cableRow?: RowLookup;
}): ShellView {
  // The method of the numbers on the page. A bank just switched to the other method still shows its last run.
  const iec = (input.report?.method ?? input.bank?.method ?? input.method) === "iec-style";
  const unvalidatedPaths = input.bank ? unvalidatedThermalPaths(input.provenance, input.bankIndex, input.raw, input.units, input.cableRow) : [];
  const exampleFlags = exampleFlagsOf(input.report, input.reinforced);
  const drawing = input.bank ? drawBank(input.bank) : null;
  return {
    drawing,
    rows: !input.bank || !input.report || !input.report.normal?.final ? null : circuitRows(input.bank, input.report),
    iec,
    notice: iec ? IEC_NOTICE : null,
    exampleData: unvalidatedPaths.length > 0 || exampleFlags.length > 0,
    unvalidatedPaths,
    exampleFlags,
    methodLabel: input.report?.methodLabel ?? (iec ? IEC_LABEL : input.bank ? "Neher-McGrath" : ""),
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

function conduitIdsFor(bank: NormalizedBank, circuitId: string): string[] {
  return unique(bank.conductors.filter((conductor) => conductor.circuitId === circuitId).map((conductor) => conductor.conduitId));
}

function unique(values: string[]): string[] {
  return [...new Set(values)];
}
