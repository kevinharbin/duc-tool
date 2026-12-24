// SPDX-License-Identifier: GPL-3.0-only
/**
 * What a finished run shows: per conduit, per position and per shielded
 * circuit. Core spec sections 5 and 9. The page and results.get both use it.
 * A rating that did not settle has no numbers here.
 */

import type { BankSolveReport, CircuitReport, ConductorReport, RatingReport } from "../engine/report.ts";
import type { SolveMode } from "../engine/types.ts";
import { exampleFlagsOf, type ExampleFlag } from "./example-data.ts";

export const MODE_NAMES: Record<SolveMode, string> = {
  A: "uniform ampacity",
  B: "individual ampacity",
  C: "temperature check",
  D: "mixed",
};

/** "Neher-McGrath · mode B (individual ampacity)". Every caption states both. */
export function methodCaption(methodLabel: string, solveMode: string): string {
  const name = MODE_NAMES[solveMode as SolveMode];
  return [methodLabel, solveMode ? `mode ${solveMode}${name ? ` (${name})` : ""}` : ""].filter(Boolean).join(" · ");
}

/** The current was entered, so it is a load and not a solved ampacity. */
export function loadEntered(role: string, solveMode: string): boolean {
  return role === "fixed-current" || (role === "solve-for" && solveMode === "C");
}

export interface DuctCurrent {
  circuitId: string;
  /** Phases in this conduit. */
  phases: string;
  /** The circuit has cables in other conduits as well. */
  split: boolean;
  /** Per conductor. */
  currentA: number | null;
  entered: boolean;
}

export interface DuctResult {
  conduitId: string;
  /** Hottest conductor in the conduit. Null when it holds none that is part of the solve. */
  temperatureC: number | null;
  /** Limit of that conductor. */
  limitC: number | null;
  overLimit: boolean;
  currents: DuctCurrent[];
}

/** One circuit in one conduit, by its hottest conductor. A neutral that carries current has its own row. */
export interface PositionResult {
  conduitId: string;
  circuitId: string;
  phases: string;
  /** Holds the hottest conductor of its circuit. */
  hottest: boolean;
  /** That conductor is at its temperature limit, so it sets the rating. */
  limiting: boolean;
  conductor: ConductorReport;
}

/** Shield values of one circuit, for the cable where B.8 lowers the ampacity most. */
export interface ShieldResult {
  circuitId: string;
  conduitId: string;
  bonding: string;
  geometry: string;
  approximate: boolean;
  xmMicroOhmPerFt: number;
  ysc: number;
  factor: number;
  currentA: number | null;
  correctedCurrentA: number | null;
  /** The full result is more than 2% less conservative than B.8. */
  fullLessConservativeThanB8: boolean;
  standingVoltageV: number | null;
  note: string | null;
}

export interface RatingSummary {
  conduits: DuctResult[];
  positions: PositionResult[];
  shields: ShieldResult[];
}

export interface VariantSummary {
  variant: "basic" | "reinforced";
  /** True in modes A, C and D. Mode B shows the ampacity per conduit instead. */
  heatMap: boolean;
  normal: RatingSummary | null;
  emergency: RatingSummary | null;
}

export interface ResultsSummary {
  method: BankSolveReport["method"];
  methodLabel: string;
  verified: boolean;
  solveMode: SolveMode;
  caption: string;
  exampleData: boolean;
  exampleFlags: ExampleFlag[];
  variants: VariantSummary[];
  /** Parts of the run that did not settle and so have no result, in words. */
  unfinished: string[];
}

export function summarize(result: BankSolveReport, reinforced: BankSolveReport | null | undefined, unvalidated: boolean): ResultsSummary {
  const exampleFlags = exampleFlagsOf(result, reinforced);
  const iec = result.method === "iec-style";
  const reports = [["basic", result], ...(reinforced ? [["reinforced", reinforced] as const] : [])] as ["basic" | "reinforced", BankSolveReport][];
  const unfinished = iec ? [] : reports.flatMap(([variant, report]) => {
    const name = variant === "reinforced" ? "Reinforced " : "";
    const open = [...(report.normal?.final ? [] : ["normal rating"]), ...(report.emergency && !report.emergency.final ? ["emergency rating"] : [])];
    return open.map((rating) => (name ? name + rating : rating[0]!.toUpperCase() + rating.slice(1)));
  });
  return {
    method: result.method,
    methodLabel: result.methodLabel,
    verified: result.verified,
    solveMode: result.solveMode,
    caption: methodCaption(result.methodLabel, result.solveMode),
    exampleData: unvalidated || exampleFlags.length > 0,
    exampleFlags,
    // No calculation is run for IEC-style, so there is nothing to show.
    variants: iec ? [] : reports.map(([variant, report]) => {
      const normal = summarizeRating(report.normal);
      return { variant, heatMap: normal != null && report.solveMode !== "B", normal, emergency: normal && summarizeRating(report.emergency) };
    }),
    unfinished,
  };
}

function summarizeRating(rating: RatingReport | null): RatingSummary | null {
  if (!rating?.final) return null;
  const circuits = new Map(rating.circuits.map((circuit) => [circuit.id, circuit]));
  const positions = positionsOf(rating.conductors, circuits);
  return {
    conduits: rating.conduits.map(({ id }) => ductOf(id, rating, positions, circuits)),
    positions,
    shields: shieldsOf(rating.conductors, circuits),
  };
}

const phasesOf = (conductors: ConductorReport[]) => [...new Set(conductors.map((item) => item.phase).filter(Boolean))].join(", ");

function hottest(conductors: ConductorReport[]): ConductorReport {
  return conductors.reduce((best, item) => ((item.temperatureC ?? -Infinity) > (best.temperatureC ?? -Infinity) ? item : best));
}

/** The solver settles within this of a limit. */
const AT_LIMIT_C = 0.05;

function positionsOf(conductors: ConductorReport[], circuits: Map<string, CircuitReport>): PositionResult[] {
  const groups = new Map<string, ConductorReport[]>();
  for (const item of conductors) {
    const key = JSON.stringify([item.conduitId, item.circuitId, item.kind]);
    groups.set(key, [...(groups.get(key) ?? []), item]);
  }
  return [...groups.values()].map((group) => {
    const hot = circuits.get(group[0]!.circuitId)?.limitingConductorId;
    const conductor = group.find((item) => item.id === hot) ?? hottest(group);
    const { temperatureC, limitC } = conductor;
    const atLimit = temperatureC != null && limitC != null && temperatureC > limitC - AT_LIMIT_C;
    return { conduitId: conductor.conduitId, circuitId: conductor.circuitId, phases: phasesOf(group), hottest: conductor.id === hot, limiting: conductor.id === hot && atLimit, conductor };
  });
}

function ductOf(id: string, rating: RatingReport, positions: PositionResult[], circuits: Map<string, CircuitReport>): DuctResult {
  const here = rating.conductors.filter((item) => item.conduitId === id);
  const hot = here.length > 0 ? hottest(here) : null;
  return {
    conduitId: id,
    temperatureC: hot?.temperatureC ?? null,
    limitC: hot?.limitC ?? null,
    overLimit: here.some((item) => item.overLimit),
    currents: positions.filter((item) => item.conduitId === id && item.conductor.kind === "phase").map(({ circuitId, phases, conductor }) => ({
      circuitId,
      phases,
      split: rating.conductors.some((item) => item.circuitId === circuitId && item.conduitId !== id),
      currentA: conductor.currentA,
      entered: loadEntered(circuits.get(circuitId)?.role ?? "", rating.solveMode),
    })),
  };
}

function shieldsOf(conductors: ConductorReport[], circuits: Map<string, CircuitReport>): ShieldResult[] {
  const out = new Map<string, ConductorReport[]>();
  for (const item of conductors) if (item.b8) out.set(item.circuitId, [...(out.get(item.circuitId) ?? []), item]);
  return [...out].map(([circuitId, group]) => {
    const worst = group.reduce((best, item) => (item.b8!.factor < best.b8!.factor ? item : best));
    const { geometry, approximate, xmMicroOhmPerFt, ysc, factor, correctedCurrentA, note } = worst.b8!;
    const volts = group.map((item) => item.standingVoltageV).filter((item) => item != null);
    return {
      circuitId,
      conduitId: worst.conduitId,
      bonding: circuits.get(circuitId)?.bonding ?? "none",
      geometry,
      approximate,
      xmMicroOhmPerFt,
      ysc,
      factor,
      currentA: worst.currentA,
      correctedCurrentA,
      fullLessConservativeThanB8: group.some((item) => item.b8!.fullLessConservativeThanB8),
      standingVoltageV: volts.length > 0 ? Math.max(...volts) : null,
      note: [note, group.find((item) => item.standingVoltageNote)?.standingVoltageNote].filter(Boolean).join(" ") || null,
    };
  });
}

export interface PositionColumn {
  key: string;
  label: string;
  unit: string;
  digits: number;
  value: (conductor: ConductorReport) => number | null;
}

/** Intermediate values, in project units. */
export function positionColumns(units: "us" | "si", positions: PositionResult[]): PositionColumn[] {
  const us = units === "us";
  const col = (key: string, label: string, unit: string, digits: number, value: PositionColumn["value"]): PositionColumn => ({ key, label, unit, digits, value });
  const loss = us ? "W/ft" : "W/m";
  const heat = us ? "thermal Ω·ft" : "K·m/W";
  const per = (conductor: ConductorReport, key: "ri" | "rj" | "rFiller" | "rJacketOverall" | "rsd" | "rd" | "re") => (us ? conductor.thermal[key].thermalOhmFoot : conductor.thermal[key].kelvinMeterPerWatt);
  const multicore = positions.some(({ conductor }) => conductor.thermal.coreAssembly != null);
  return [
    col("currentA", "I", "A", 1, (c) => c.currentA),
    col("temperatureC", "T", "°C", 1, (c) => c.temperatureC),
    col("rdc", "Rdc", us ? "µΩ/ft" : "µΩ/m", 3, (c) => (us ? c.rdcMicroOhmPerFt : c.rdcOhmPerM * 1e6)),
    col("rac", "Rac", us ? "µΩ/ft" : "µΩ/m", 3, (c) => (us ? c.racMicroOhmPerFt : c.racOhmPerM * 1e6)),
    col("yc", "Yc", "", 4, (c) => c.yc),
    col("ys", "Ys", "", 4, (c) => c.ys),
    col("conductorLoss", "Conductor loss", loss, 3, (c) => (us ? c.losses.conductorWPerFt : c.losses.conductorWPerM)),
    col("shieldLoss", "Shield loss", loss, 3, (c) => (us ? c.losses.shieldWPerFt : c.losses.shieldWPerM)),
    ...(positions.some(({ conductor }) => conductor.losses.dielectricWPerFt) ? [col("dielectricLoss", "Dielectric loss", loss, 3, (c) => (us ? c.losses.dielectricWPerFt : c.losses.dielectricWPerM) ?? 0)] : []),
    col("ri", "Ri", heat, 3, (c) => per(c, "ri")),
    col("rj", "Rj", heat, 3, (c) => per(c, "rj")),
    ...(multicore ? [col("rFiller", "R filler", heat, 3, (c) => per(c, "rFiller")), col("rJacketOverall", "R overall jacket", heat, 3, (c) => per(c, "rJacketOverall"))] : []),
    col("rsd", "Rsd", heat, 3, (c) => per(c, "rsd")),
    col("rd", "Rd", heat, 3, (c) => per(c, "rd")),
    col("re", "Re", heat, 3, (c) => per(c, "re")),
    col("mutual", "Mutual ΔT", "°C", 1, (c) => c.mutualDeltaTC),
  ];
}

// ---- the drawing overlay

/** One hue, light to dark. */
const RAMP = [[254, 240, 222], [246, 178, 107], [214, 96, 30], [122, 46, 12]] as const;

export interface HeatScale {
  /** Ambient earth. */
  lowC: number;
  /** Highest conductor limit in the bank, or the highest temperature when no conductor has a limit. */
  highC: number;
}

export function heatScale(rating: RatingSummary, ambientC: number): HeatScale {
  const limits = rating.positions.map((item) => item.conductor.limitC).filter((item) => item != null);
  const temperatures = rating.conduits.map((item) => item.temperatureC).filter((item) => item != null);
  return { lowC: ambientC, highC: Math.max(...(limits.length > 0 ? limits : temperatures), ambientC + 1) };
}

export function heatColour(temperatureC: number, scale: HeatScale): string {
  const at = Math.min(1, Math.max(0, (temperatureC - scale.lowC) / (scale.highC - scale.lowC))) * (RAMP.length - 1);
  const from = Math.min(Math.floor(at), RAMP.length - 2);
  const mixed = RAMP[from]!.map((value, i) => Math.round(value + (RAMP[from + 1]![i]! - value) * (at - from)));
  return `rgb(${mixed.join(" ")})`;
}

const amps = (item: DuctCurrent, unit = " A") => `${item.currentA == null ? "—" : `${item.currentA.toFixed(1)}${unit}`}${item.entered ? " load" : ""}`;

/** Marks a conduit over its limit on the drawing. The legend says what it means. */
export const OVER_MARK = "▲";

/** Short text over a conduit on the drawing, one entry a line. The table lists every circuit. */
export function ductLabel(duct: DuctResult, heatMap: boolean): string[] {
  if (heatMap) return duct.temperatureC == null ? [] : [`${duct.temperatureC.toFixed(1)} °C${duct.overLimit ? ` ${OVER_MARK}` : ""}`];
  if (duct.currents.length === 1) return [amps(duct.currents[0]!)];
  if (duct.currents.length === 2) return duct.currents.map((item) => `${item.circuitId} ${amps(item)}`);
  return duct.currents.length === 0 ? [] : [`${duct.currents.length} circuits`];
}

/** Everything about one conduit, in words. */
export function ductText(duct: DuctResult): string {
  if (duct.temperatureC == null) return `${duct.conduitId}: no conductor in the calculation.`;
  const limit = duct.limitC == null ? "" : `, limit ${duct.limitC.toFixed(1)} °C${duct.overLimit ? ", over the limit" : ""}`;
  return `${duct.conduitId}: hottest conductor ${duct.temperatureC.toFixed(1)} °C${limit}. ${duct.currents.map((item) => `${item.circuitId}${item.split && item.phases ? ` (${item.phases})` : ""} ${amps(item)}`).join(", ")}`;
}
