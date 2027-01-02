// SPDX-License-Identifier: GPL-3.0-only
/**
 * The tables of one bank as plain cells, for the CSV and XLSX files. Core
 * spec section 8. Rows come from the same code as the tables on the page, and
 * a number has the decimals it has there.
 */

import type { DuctCheck } from "../library/duct-checks.ts";
import { ANNEX_MARK, usesAnnexWall } from "../library/offered-values.ts";
import { IEC_LABEL, IEC_NOTICE } from "../engine/iec.ts";
import type { BankSolveReport } from "../engine/report.ts";
import type { NormalizedBank } from "../engine/types.ts";
import type { ConduitType } from "../library/conduits.ts";
import { ABOUT, BONDING } from "../library/help.ts";
import { methodCaption, positionColumns, type RatingSummary, type ResultsSummary } from "../results/summary.ts";
import { rawList, type BankLayout, type Raw } from "../schema/layout.ts";
import { soilSource } from "../schema/soil.ts";
import type { ProjectHeader } from "../schema/parse.ts";
import { isSplit, placesText, setCountOf } from "../schema/split.ts";
import { numberIn, type UnitKind } from "../schema/unit-fields.ts";
import { shown } from "../ui/edit-types.ts";
import { circuitRows, mostText, type CircuitResultRow } from "../ui/model.ts";
import { columnsFor, footnoteFor, rowsFor, TABLE_KINDS, type OwnCable, type TableKind } from "../ui/tables/rows.ts";

/** A number keeps its decimals. One entered as a percentage is 0.5 for 50%. Null is an empty cell. */
export type ExportCell = string | { value: number; digits: number; percent?: boolean } | null;

export interface ExportTable {
  /** Sheet name in the XLSX file. */
  name: string;
  /** Printed over the table. Says the method and EXAMPLE DATA where they apply. */
  caption: string;
  head: string[];
  rows: ExportCell[][];
}

export interface BankTablesInput {
  project: ProjectHeader;
  /** The bank as it stands in the file, and where it is, such as banks[0]. */
  raw: Raw;
  path: string;
  layout: BankLayout;
  /** Null while an input is missing. */
  bank: NormalizedBank | null;
  /** Null when there is no finished run of the inputs as they are. */
  run: { result: BankSolveReport; reinforced: BankSolveReport | null; summary: ResultsSummary } | null;
  /** Why there are no results. */
  noResults: string | null;
  unvalidatedPaths: string[];
  ownCables: OwnCable[];
  conduitTypes: readonly ConduitType[];
  /** Fill and jam of each conduit. */
  checks: readonly DuctCheck[];
  /** ISO time of the export. */
  at: string;
}

const EXAMPLE = "EXAMPLE DATA";
const ROLE: Record<string, string> = { "solve-for": "Solve for", "fixed-current": "Fixed current", "fixed-temperature": "Fixed temp." };
/** Entry columns that hold a quantity. All others are text, so an id such as 1-2 is never read as a date or a number. */
const PLAIN = new Set(["sets", "currentA", "temperatureC", "limitC", "loadFactor", "lossFactor", "requiredA"]);
/** Those that may be typed in another unit than the header has. */
const WITH_UNIT: Record<string, UnitKind> = { x: "section", y: "section", wallRho: "rho", insulationRho: "rho", jacketRho: "rho", shieldRdc20: "resistance" };

/** The number with the decimals it was entered with. Text that is no number stays as it was entered. */
function quantity(entered: string, kind?: UnitKind, units: "us" | "si" = "us"): ExportCell {
  const text = entered.trim();
  if (text === "") return null;
  const percent = /^(\d+(?:\.(\d+))?)\s*%$/.exec(text);
  if (percent) return { value: Number((Number(percent[1]) / 100).toPrecision(12)), digits: percent[2]?.length ?? 0, percent: true };
  const number = kind ? numberIn(text, units, kind) : Number(text.replace(/\s*(?:°?C|A)$/, ""));
  if (number == null || !Number.isFinite(number)) return text;
  const [digits = "", power = "0"] = String(number).split("e");
  return { value: number, digits: Math.min(20, Math.max(0, (digits.split(".")[1]?.length ?? 0) - Number(power))) };
}

/** Rounded as on the page, so the file and the page never differ. */
function fixed(value: number | null | undefined, digits: number): ExportCell {
  return value == null || !Number.isFinite(value) ? null : { value: Number(value.toFixed(digits)), digits };
}
const one = (value: number | null | undefined) => fixed(value, 1);
const words = (...parts: (string | false | null | undefined)[]) => parts.filter(Boolean).join("; ") || null;

export function bankTables(input: BankTablesInput): ExportTable[] {
  const inputs = TABLE_KINDS.map(({ id, label }) => entryTable(id, label, input));
  return [about(input), ...inputs, ...(input.run ? resultTables(input) : [])];
}

function about(input: BankTablesInput): ExportTable {
  const { project, raw, run, layout } = input;
  const us = project.units === "us";
  const iec = raw.method === "iec-style";
  const flagged = (...names: string[]) => (names.some((name) => input.unvalidatedPaths.includes(`${input.path}.${name}`)) ? EXAMPLE : null);
  const rho = us ? "°C·cm/W" : "K·m/W";
  const soil = (label: string, kind: "rho" | null, ...names: string[]): ExportCell[] => {
    const name = names.find((item) => raw[item] != null) ?? names[0]!;
    return [label, quantity(shown(raw[name]), kind ?? undefined, project.units), flagged(...names) ?? (soilSource(raw, name) || null)];
  };
  const flags = run?.summary.exampleFlags ?? [];
  const example = run ? run.summary.exampleData : input.unvalidatedPaths.length > 0;
  return {
    name: "About",
    caption: `Tables of duct bank ${layout.name}`,
    head: ["Item", "Value", "Note"],
    rows: [
      [ABOUT.alpha, ABOUT.alphaText, null],
      ["App version", ABOUT.versionText, null],
      ["Project", project.name, null],
      ...(project.number ? [["Project number", project.number, null]] : []),
      ...(project.comments.trim() ? [["User comments", project.comments.trim(), null]] : []),
      ["Duct bank", layout.name, null],
      ["Method", iec ? IEC_NOTICE : "Neher-McGrath, steady state [N1]", null],
      ["Solve mode", methodCaption("", run?.summary.solveMode ?? (shown(raw.solveMode) || "B")), null],
      ["Frequency", `${shown(raw.frequencyHz) || 60} Hz`, null],
      ["Units", us ? "US (in, ft, °C·cm/W)" : "SI (mm, m, K·m/W)", null],
      ["Exported", input.at.slice(0, 10), null],
      soil("Ambient earth temperature (°C)", null, "ambientEarthC", "ambientC"),
      soil(`Earth ρ (${rho})`, "rho", "earthRho", "earthRhoKmPerW"),
      ...(layout.envelope ? [soil(`Concrete ρ (${rho})`, "rho", "concreteRho", "concreteRhoKmPerW")] : []),
      ["Results", run ? "Finished run of the inputs in this file" : `None. ${input.noResults ?? ""}`.trim(), null],
      ...(run?.summary.unfinished.length ? [["Not final", `This run gave no result for: ${run.summary.unfinished.join(", ")}.`, null]] : []),
      ...(example ? [[EXAMPLE, "A value used for this bank has no cited source.", null]] : []),
      ...flags.map((flag) => [EXAMPLE, `${flag.where} ${flag.quantity}`, flag.reason]),
      ["Use of this file", "The results support a qualified engineer and do not replace one. The engineer of record checks the inputs and the results.", null],
    ],
  };
}

function entryTable(kind: TableKind, label: string, input: BankTablesInput): ExportTable {
  const { raw, layout, project, unvalidatedPaths, ownCables, conduitTypes, checks } = input;
  const conduits = rawList(raw.conduits);
  const columns = columnsFor(kind, project.units);
  const rows = rowsFor(kind, { conduits, circuits: rawList(raw.circuits), layout, units: project.units, unvalidatedPaths, ownCables, conduitTypes, checks });
  // The page flags the duct wall in the drawing step. A file has to say it beside the value.
  const wall = (index: number) => ["wallRho", "wallThermalResistivity"].some((name) => unvalidatedPaths.includes(`${input.path}.conduits[${index}].${name}`));
  const text = (id: string, value: string) => (id === "role" ? ROLE[value] : id === "bonding" ? BONDING[value] : undefined) ?? (value || null);
  return {
    name: label,
    caption: [raw.method === "iec-style" ? `${label}. ${IEC_LABEL}` : label, footnoteFor(kind, conduits, rawList(raw.circuits), project.units)].filter(Boolean).join(". "),
    head: [...columns.map((column) => column.header), ...(kind === "conduits" ? ["Thermal"] : [])],
    rows: rows.map((row, index) => [
      ...columns.map(({ id }) => (PLAIN.has(id) || WITH_UNIT[id] ? quantity(row.values[id] || row.empty?.[id] || "", WITH_UNIT[id], project.units) : text(id, row.values[id] ?? ""))),
      ...(kind === "conduits" ? [wall(index) ? EXAMPLE : usesAnnexWall(conduits[index]!) ? `Annex B ${ANNEX_MARK}` : null] : []),
    ]),
  };
}

function resultTables(input: BankTablesInput): ExportTable[] {
  const { result, reinforced, summary } = input.run!;
  const { units } = input.project;
  const mode = summary.solveMode;
  const caption = (what: string) => `${what}. ${summary.caption}${summary.exampleData ? `. ${EXAMPLE}` : ""}. ${ABOUT.alpha}, results not yet reliable`;
  const out: ExportTable[] = [];

  // ---- one row per circuit
  const variants = [["Basic", result], ...(reinforced ? [["Reinforced", reinforced]] : [])] as [string, BankSolveReport][];
  const basic = input.bank ? circuitRows(input.bank, result) : [];
  const change = (row: CircuitResultRow): ExportCell => {
    const from = basic.find((item) => item.circuitId === row.circuitId);
    const [now, before] = mode === "C" ? [row.temperatureC, from?.temperatureC] : [row.ampacityA, from?.ampacityA];
    return now == null || before == null ? null : one(now - before);
  };
  const circuits = rawList(input.raw.circuits);
  out.push({
    name: "Results",
    caption: caption("Results per circuit"),
    head: [
      "Variant", "Circuit", "Conduit",
      ...(mode === "C"
        ? ["Load per conductor (A)", "Temperature at load (°C)", "Emergency limit (°C)"]
        : [`${mode === "A" ? "Uniform ampacity" : "Ampacity"} per conductor (A)`, "Conductor temperature (°C)", `${mode === "A" ? "Uniform emergency ampacity" : "Emergency ampacity"} per conductor (A)`, "Emergency temperature (°C)"]),
      ...(reinforced ? [mode === "C" ? "Change vs Basic (°C)" : "Change vs Basic (A)"] : []),
      "Notes",
    ],
    rows: variants.flatMap(([variant, report]) => (input.bank ? circuitRows(input.bank, report) : []).map((row) => {
      const circuit = circuits.find((item) => shown(item.id) === row.circuitId);
      const emergency = (value: number | null) => (row.hasEmergency ? one(value) : "n/a");
      return [
        variant, row.circuitId, circuit ? placesText(circuit) : row.conduitIds.join(", "),
        one(row.ampacityA), one(row.temperatureC),
        ...(mode === "C" ? [emergency(row.emergencyLimitC)] : [emergency(row.emergencyAmpacityA), emergency(row.emergencyTemperatureC)]),
        ...(reinforced ? [variant === "Basic" ? null : change(row)] : []),
        words(
          circuit && setCountOf(circuit) > 1 && row.ampacityA != null && `all ${setCountOf(circuit)} sets ${(row.ampacityA * setCountOf(circuit)).toFixed(1)} A`,
          row.most && `current is an ${mostText(row)}`,
          circuit && isSplit(circuit) && row.limitingConduitId && `hottest in ${row.limitingConduitId}`,
          row.loadEntered && row.ampacityA != null && mode !== "C" && "entered load",
          row.overLimitC != null && `over its ${row.overLimitC.toFixed(1)} °C limit`,
          mode === "C"
            ? row.hasEmergency && row.emergencyLimitC != null && `${row.emergencyOverLimitC != null ? "over" : "within"} the emergency limit`
            : row.emergencyOverLimitC != null && `emergency: over its ${row.emergencyOverLimitC.toFixed(1)} °C limit`,
        ),
      ];
    })),
  });

  // ---- the rest, for every variant and rating that has finished
  const ratings = summary.variants.flatMap((variant) => (["normal", "emergency"] as const).flatMap((rating) => {
    const found = variant[rating];
    return found ? [{ lead: [variant.variant === "reinforced" ? "Reinforced" : "Basic", rating === "normal" ? "Normal" : "Emergency"], found }] : [];
  }));
  const each = (rows: (found: RatingSummary) => ExportCell[][]) => ratings.flatMap(({ lead, found }) => rows(found).map((row) => [...lead, ...row]));

  out.push({
    name: "Per conduit",
    caption: caption("Results per conduit"),
    head: ["Variant", "Rating", "Conduit", mode === "C" ? "Load per conductor (A)" : "Ampacity per conductor (A)", "Hottest conductor (°C)", "Limit (°C)", "Notes"],
    rows: each((found) => found.conduits.map((duct) => [
      duct.conduitId,
      duct.currents.map((item) => `${item.circuitId}${item.split && item.phases ? ` (${item.phases})` : ""} ${item.currentA == null ? "—" : item.currentA.toFixed(1)}${item.entered && mode !== "C" ? " load" : ""}`).join(", ") || null,
      one(duct.temperatureC), one(duct.limitC), duct.overLimit ? "over its limit" : null,
    ])),
  });

  if (ratings.some(({ found }) => found.shields.length > 0)) {
    const xm = units === "us" ? { unit: "µΩ/ft", scale: 1 } : { unit: "µΩ/m", scale: 1 / 0.3048 };
    out.push({
      name: "Shield check",
      caption: caption("Shielded circuits, B.8 check [N22] [N24]"),
      head: ["Variant", "Rating", "Circuit", "Bonding", `Xm (${xm.unit})`, "Ysc", "B.8 factor", "Full result (A)", "B.8 result (A)", "Standing voltage (V)", "Notes"],
      rows: each((found) => found.shields.map((row) => [
        row.circuitId, BONDING[row.bonding] ?? row.bonding, fixed(row.xmMicroOhmPerFt * xm.scale, 2), fixed(row.ysc, 4), fixed(row.factor, 4), one(row.currentA), one(row.correctedCurrentA), one(row.standingVoltageV),
        words(row.approximate && "Xm is approximate", row.fullLessConservativeThanB8 && "B.8 result is more than 2% below the full result", row.geometry, row.note),
      ])),
    });
  }

  const columns = positionColumns(units, ratings.flatMap(({ found }) => found.positions));
  out.push({
    name: "Per position",
    caption: caption("Intermediate values of the hottest conductor of each circuit in each conduit"),
    head: ["Variant", "Rating", "Conduit", "Circuit", "Phases", ...columns.map((column) => `${column.label}${column.unit ? ` (${column.unit})` : ""}`), "Notes"],
    rows: each((found) => found.positions.map((row) => [
      row.conduitId, row.circuitId, row.conductor.kind === "neutral" ? "neutral" : row.phases || null,
      ...columns.map((column) => fixed(column.value(row.conductor), column.digits)),
      row.conductor.overLimit ? "over its limit" : row.limiting ? "limiting" : null,
    ])),
  });
  return out;
}

/** Characters that no spreadsheet file can hold. */
export const clean = (text: string) => text.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, "");
