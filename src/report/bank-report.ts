// SPDX-License-Identifier: GPL-3.0-only
/**
 * The printed report of one bank, as one HTML document. Core spec section 10.
 * The browser prints it to PDF. It names no other bank, holds no change
 * history and no spacer data, and cites standards by [N#] only.
 */

import { coreCount, isMulticore } from "../schema/cores.ts";
import { bankSvg, showLength } from "../drawing/bank-svg.ts";
import { IEC_LABEL, IEC_NOTICE } from "../engine/iec.ts";
import type { BankSolveReport, CircuitReport } from "../engine/report.ts";
import type { Issue, NormalizedBank, NormalizedCircuit } from "../engine/types.ts";
import { edgeDistanceM } from "../engine/reinforced.ts";
import { IN_PER_M, M_PER_FT } from "../engine/units.ts";
import type { DuctCheck } from "../library/duct-checks.ts";
import { ABOUT, BONDING } from "../library/help.ts";
import { ANNEX_MARK, cableFootnote, conduitFootnote, offeredAssumptions, offeredRhos, usesAnnexWall } from "../library/offered-values.ts";
import { nominalAssumptions } from "../library/nominal.ts";
import { rowLabel, sourceTag } from "../library/picker.ts";
import { builtInWall, sizeText as conduitSizeText, type ConduitType } from "../library/conduits.ts";
import type { CableRow } from "../library/types.ts";
import { groupMessages, isAccuracyNote } from "../results/group-messages.ts";
import { groupFlags } from "../results/example-data.ts";
import { ductLabel, heatColor, heatScale, OVER_MARK, positionColumns, type RatingSummary, type ResultsSummary } from "../results/summary.ts";
import type { ProvenanceEntry, ProvenanceTag } from "../schema/document.ts";
import { rawList, isRaw, type BankLayout, type Raw } from "../schema/layout.ts";
import { readNumber, SCHEMA_VERSION, type ProjectHeader } from "../schema/parse.ts";
import { diffusivityMm2PerS, soilAssumptions } from "../schema/soil.ts";
import { phaseCountOf, isSplit, placesText, setCountOf, setsApart } from "../schema/split.ts";
import { NEC, NEC_EDITION, STANDARDS_MODULE, STANDARDS_MODULE_VERSION } from "../standards/nec2026.ts";
import { overrideLines, type StandardsOverride } from "../standards/values.ts";
import { hasNoJacket } from "../library/to-cable.ts";
import { REPORT_STYLE } from "./print-style.ts";

export interface ReinforcedInput {
  layout: BankLayout;
  /** Null when no calculation is run. */
  run: { result: BankSolveReport; summary: ResultsSummary } | null;
  atLoad: BankSolveReport | null;
  atLoadNote: string | null;
  /** Warnings that the Basic bank does not have. */
  warnings: Issue[];
}

export interface BankReportInput {
  project: ProjectHeader;
  bank: NormalizedBank;
  /** The bank as it stands in the file. */
  raw: Raw;
  /** Where the bank is in the file, such as banks[0]. */
  path: string;
  layout: BankLayout;
  run: { result: BankSolveReport; summary: ResultsSummary; warnings: Issue[]; inputHash: string } | null;
  /** The bank solved at its entered loads, by circuit. Null when it was not. */
  atLoad: BankSolveReport | null;
  /** Why there is no temperature at the entered loads. */
  atLoadNote: string | null;
  checks: DuctCheck[];
  provenance: ProvenanceEntry[];
  unvalidatedPaths: string[];
  ownCables: { row: CableRow; approved: boolean }[];
  /** The built-in cable library, or null where it is not loaded, as in the headless solver. */
  library: { row(id: string): CableRow | undefined; checked: ReadonlySet<string>; nominal: ReadonlySet<string> } | null;
  conduitTypes: readonly ConduitType[];
  override: StandardsOverride | null;
  /** The Reinforced variant for the appendix. Null when the bank has none. */
  reinforced: ReinforcedInput | null;
  /** ISO time of the report. */
  at: string;
  allPositions: boolean;
}

const EXAMPLE = '<span class="example">EXAMPLE DATA</span>';
const DASH = "—";
/** A table with no more rows than this is kept on one page. */
const KEEP_ROWS = 20;

export function esc(value: unknown): string {
  return String(value ?? "").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

const one = (value: number | null | undefined) => (value == null || !Number.isFinite(value) ? DASH : value.toFixed(1));
const neat = (value: number, digits = 6) => String(Number(value.toPrecision(digits)));
const text = (value: unknown) => (typeof value === "string" || typeof value === "number" ? String(value).trim() : "");

/** Cells are HTML already. `head` is plain text. */
function table(caption: string, head: string[], rows: string[][], attribute = ""): string {
  // A short table is kept on one page. A long one repeats its head.
  return `<table class="data${rows.length <= KEEP_ROWS ? " keep" : ""}"${attribute}>${caption ? `<caption>${caption}</caption>` : ""}<thead><tr>${head.map((item) => `<th>${esc(item)}</th>`).join("")}</tr></thead><tbody>${rows.map((row) => `<tr>${row.map((cell) => `<td>${cell}</td>`).join("")}</tr>`).join("")}</tbody></table>`;
}

const footnote = (note: string) => (note ? `<p>${esc(note)}</p>` : "");
const list = (items: string[]) => `<ul>${items.map((item) => `<li>${esc(item)}</li>`).join("")}</ul>`;

/** "250 kcmil", "#4", "2/0". */
function sizeText(value: unknown): string {
  const size = text(value).replace(/\s*AWG$/i, "");
  if (/^#?\d{1,2}$/.test(size)) return `#${size.replace("#", "")}`;
  return /^\d{3,4}$/.test(size) ? `${size} kcmil` : size;
}

function groundText(ground: Raw): string {
  const bare = ground.bare === true || ground.insulated === false ? " (bare)" : ground.insulated === true || ground.bare === false ? " (ins.)" : "";
  return `${text(ground.count) || 1} × ${[sizeText(ground.size), text(ground.material), "EGC"].filter(Boolean).join(" ")}${bare}`;
}

export function reportDate(at: string): string {
  return at.slice(0, 10);
}

export function bankReport(input: BankReportInput): { title: string; html: string } {
  const { project, bank, raw, layout, run, summary: shown } = { ...input, summary: input.run?.summary ?? null };
  const units = project.units;
  const us = units === "us";
  const iec = bank.method === "iec-style";
  const lengthUnit = us ? "in" : "mm";
  const length = (meters: number) => `${showLength(meters * IN_PER_M, units)} ${lengthUnit}`;
  const rho = (value: number) => (us ? `${neat(value * 100)} °C·cm/W` : `${neat(value)} K·m/W`);
  const caption = `Basic · ${shown!.caption}`;
  const example = shown ? shown.exampleData : input.unvalidatedPaths.length > 0;
  const mark = example ? ` ${EXAMPLE}` : "";
  const circuits = rawList(raw.circuits);
  const conduits = rawList(raw.conduits);
  const normalOf = new Map(bank.circuits.map((circuit) => [circuit.id, circuit]));
  const basic = shown?.variants.find((item) => item.variant === "basic") ?? null;
  const rating = basic?.normal ?? null;

  const tagAt = (path: string) => input.provenance.find((entry) => entry.path === path)?.tag;
  /** The first of the names a field may have in the file. */
  const fieldPath = (holder: Raw, at: string, ...names: string[]) => `${at}.${names.find((name) => holder[name] != null) ?? names[0]}`;
  const sourceOf = (path: string) => esc(sourceText(tagAt(path)));
  const flagged = (path: string) => (input.unvalidatedPaths.includes(path) ? ` ${EXAMPLE}` : "");

  // ---- cables
  const checked = input.library?.checked ?? new Set<string>();
  const cableOf = (circuit: Raw) => {
    const cable = isRaw(circuit.cable) ? circuit.cable : {};
    const id = text(cable.libraryId);
    const own = input.ownCables.find((item) => item.row.id === id);
    const row = id ? input.library?.row(id) ?? own?.row : undefined;
    return { cable, id, own, row };
  };
  const cableText = (circuit: Raw) => {
    const { cable, row } = cableOf(circuit);
    const size = sizeText(row?.cond_size) || (cable.sizeKcmil != null ? `${text(cable.sizeKcmil)} kcmil` : "");
    const build = row?.cores != null ? `${row.cores}/C` : isMulticore(circuit) ? text(circuit.construction) : "1/C";
    return [`${size} ${row?.cond_material ?? text(cable.material)}`.trim(), build, row?.ins_material, row?.voltage_rating].filter(Boolean).join(", ");
  };
  const conduitsText = (circuit: Raw) => (isSplit(circuit) ? placesText(circuit).replace(/ · /g, "; ") : text(circuit.conduitId) || placesText(circuit));

  // ---- 1. Case basis and inputs
  const soil = (names: string[], note: unknown) => {
    const path = fieldPath(raw, input.path, ...names);
    const tag = sourceText(tagAt(path));
    // The recorded source already names the reference that the value came with.
    const source = [text(note).includes(tag) ? "" : tag, text(note)].filter(Boolean).join(", ");
    return { source: esc(source || "not recorded"), flag: flagged(path) };
  };
  const ambient = soil(["ambientEarthC", "ambientC"], raw.ambientSource);
  const earth = soil(["earthRho", "earthRhoKmPerW"], raw.earthRhoSource);
  const concrete = soil(["concreteRho", "concreteRhoKmPerW"], raw.concreteRhoSource);
  const geometry = run?.result.normal?.geometry;
  const inputs: string[][] = [
    ["Ambient earth temperature", `${neat(bank.ambientEarthC)} °C${ambient.flag}`, ambient.source],
    ["Earth thermal resistivity ρ", rho(bank.earthRhoKmPerW) + earth.flag, earth.source],
    ...(bank.envelope && bank.installation !== "duct-bank" ? [
      ["Installation", "Laid directly in the earth, no concrete", sourceOf(`${input.path}.installation`)],
      ["Depth to the top of the outline", length(bank.envelope.topDepthM), sourceOf(`${input.path}.envelope.topDepth`)],
    ] : bank.envelope ? [
      ["Concrete thermal resistivity ρ", rho(bank.concreteRhoKmPerW) + concrete.flag, concrete.source],
      ["Depth to top of concrete", length(bank.envelope.topDepthM), sourceOf(`${input.path}.envelope.topDepth`)],
      ["Concrete envelope, width × height", `${length(bank.envelope.widthM)} × ${length(bank.envelope.heightM)}`, sourceOf(`${input.path}.envelope.width`)],
    ] : []),
    ...(bank.heatSources ?? []).map((source, i) => {
      const found = run?.result.normal?.heatSources?.[i]?.wattsPerM;
      const heat = (perM: number) => (us ? `${neat(perM * M_PER_FT, 4)} W/ft` : `${neat(perM, 4)} W/m`);
      return [`Heat source ${esc(source.id)}`, `center at x ${length(source.xM)}, ${length(source.depthM)} below grade, ${length(source.diameterM)} across, ${source.wattsPerM != null ? heat(source.wattsPerM) : `surface at ${neat(source.surfaceC!)} °C${found == null ? "" : `, which gives ${heat(found)}`}`}`, sourceOf(`${input.path}.heatSources[${i}].depth`)];
    }),
    ["Frequency", `${neat(bank.frequencyHz)} Hz`, sourceOf(`${input.path}.frequencyHz`)],
    ...(geometry ? [
      ["Soil thermal diffusivity", `${us ? `${neat(geometry.diffusivityIn2PerHour, 4)} in²/h` : `${neat(diffusivityMm2PerS(geometry.diffusivityIn2PerHour), 4)} mm²/s`}${flagged(`${input.path}.diffusivity.alphaIn2PerHour`)}`, geometry.diffusivityMode === "from-rho" ? "worked out from the earth ρ" : "constant"],
      ["Fictitious diameter Dx", length(geometry.fictitiousDiameterM), "worked out from the diffusivity"],
    ] : []),
  ];
  const circuitInputs = bank.circuits.map((circuit) => {
    const index = circuits.findIndex((item) => text(item.id) === circuit.id);
    const item = circuits[index] ?? {};
    const phase = bank.conductors.find((conductor) => conductor.circuitId === circuit.id && conductor.kind === "phase");
    const path = `${input.path}.circuits[${index}]`;
    const offered = offeredRhos(item, units, input.library?.row);
    const mark = (is: boolean) => (is ? `<sup>${ANNEX_MARK}</sup>` : "");
    const mu = circuit.lossFactor ?? 0.3 * circuit.loadFactor + 0.7 * circuit.loadFactor ** 2;
    return [
      esc(circuit.id), `${neat(circuit.loadFactor * 100, 4)}%`, `${neat(mu, 4)}${circuit.lossFactor != null ? " (entered)" : ""}`,
      phase ? `${neat(phase.tempNormalC)} °C` : DASH,
      phase?.tempEmergC != null ? `${neat(phase.tempEmergC)} °C` : "n/a",
      esc(emergencySource(phase?.tempEmergC != null, phase?.tempEmergSource ?? null, cableOf(item).row)),
      phase ? `${rho(phase.insulationRhoKmPerW)}${mark(offered.insulationRho)}${flagged(`${path}.cable.insulationRho`)}<br>${phase.jacketOuterDiameterM > phase.jacketInnerDiameterM && (text(cableOf(item).cable.jacketRho) || !hasNoJacket(cableOf(item).cable, cableOf(item).row)) ? `${rho(phase.jacketRhoKmPerW)}${mark(offered.jacketRho)}${flagged(`${path}.cable.jacketRho`)}` : "no jacket"}` : DASH,
    ];
  });
  const basis: string[][] = [
    ["Duct bank", esc(layout.name)],
    ["Method", iec ? IEC_LABEL : esc(bank.method === "neher-mcgrath" ? "Neher-McGrath, steady state [N1]" : bank.method)],
    ...(shown ? [["Solve mode", esc(modeText(shown))]] : []),
    ["Units", us ? "US (in, ft, °C·cm/W)" : "SI (mm, m, K·m/W)"],
    ...(input.reinforced ? [["Reinforced variant", "This bank has a Reinforced (road crossing) variant. See the appendix."]] : []),
  ];
  const sections: string[] = [];
  const appendix: string[] = [];
  /** A heading stays with the first part, unless that is a long table or list. */
  const add = (to: string[], prefix: string, title: string, given: string[]) => {
    const [first = "", ...rest] = given.filter(Boolean);
    const heading = `<h2>${prefix}${to.length + 1}. ${esc(title)}</h2>`;
    const short = (first.match(/<tr>/g) ?? []).length <= KEEP_ROWS + 1 && (first.match(/<li>/g) ?? []).length <= 8;
    to.push((short ? `<div class="keep">${heading}${first}</div>` : heading + first) + rest.join(""));
  };
  const section = (title: string, ...given: string[]) => add(sections, "", title, given);
  section("Case basis and inputs",
    `<table class="head"><tbody>${basis.map(([name, value]) => `<tr><td>${name}</td><td>${value}</td></tr>`).join("")}</tbody></table>`,
    iec ? `<p class="notice">${IEC_NOTICE}</p>` : "",
    table("Inputs", ["Input", "Value", "Source"], inputs),
    `<p>A blank source is a value entered for this bank.</p>`,
    table("Circuit inputs", ["Circuit", "Load factor", "Loss factor μ", "Insulation limit", "Emergency limit", "Emergency limit source", "Insulation ρ, jacket ρ"], circuitInputs),
    footnote(cableFootnote(circuits, units, input.library?.row)));

  // ---- 2. Summary
  if (run && rating) section("Summary", summaryTable({ result: run.result, atLoad: input.atLoad, atLoadNote: input.atLoadNote, rating }, bank, circuits, caption + mark, cableText, conduitsText));

  // ---- 3. Warnings
  const ofRun = (accuracy: boolean) => groupMessages((run?.warnings ?? []).filter((issue) => isAccuracyNote(issue) === accuracy).map((issue) => issue.message));
  const warnings = ofRun(false);
  /** Notes that ask for nothing but care. They are listed with the warnings and counted apart. */
  const accuracy = ofRun(true).map((message) => `Note on accuracy. ${message} There is nothing to correct. Treat the result as less certain, and keep a margin.`);
  const generic = [...new Set(circuits.flatMap((circuit) => {
    const { row } = cableOf(circuit);
    return row && rowLabel(row, checked) === "Generic" ? [`Circuit ${text(circuit.id)} uses a generic cable row, not a cited vendor product.`] : [];
  }))];
  const aboutData = circuits.flatMap((circuit) => {
    const { id, row } = cableOf(circuit);
    return (row?.data_warnings ?? []).map((item) => `Circuit ${text(circuit.id)}, cable ${id}: ${item}`);
  });
  const notes = [...hotAtLoad(input.atLoad), ...warnings, ...generic, ...aboutData, ...accuracy];
  const flags = shown?.exampleFlags ?? [];
  if (notes.length > 0 || flags.length > 0) section("Warnings",
    notes.length > 0 ? list(notes) : "",
    flags.length > 0 ? `<p>${EXAMPLE} Values with no published check in this build:</p>${list(groupFlags(flags))}` : "");

  // ---- Shielded circuits
  if (rating && rating.shields.length > 0) {
    const scale = us ? 1 : 1 / 0.3048;
    section("Shielded circuits, B.8 check [N22] [N24]", table(caption + mark,
      ["Circuit", "Bonding", `Xm (${us ? "µΩ/ft" : "µΩ/m"})`, "Ysc", "B.8 factor", "Full result (A per conductor)", "B.8 result (A per conductor)", "Standing voltage (V)", "Notes"],
      rating.shields.map((row) => [
        esc(row.circuitId), BONDING[row.bonding] ?? esc(row.bonding), `${(row.xmMicroOhmPerFt * scale).toFixed(2)}${row.approximate ? " approx." : ""}`, row.ysc.toFixed(4), row.factor.toFixed(4), one(row.currentA),
        `${one(row.correctedCurrentA)}${row.fullLessConservativeThanB8 ? '<span class="tag over">more than 2% below the full result</span>' : ""}`, one(row.standingVoltageV), esc([row.geometry, row.note].filter(Boolean).join(". ")),
      ])));
  }

  // ---- 4. Heat map
  if (basic?.heatMap && rating) section("Heat map", heatFigure(layout, rating, bank.ambientEarthC, units, `<strong>${esc(caption)}</strong>${mark}`, "duc-heat"));

  // ---- 5. Schedules
  const sizeOf = (conduit: Raw, index: number) => {
    const type = input.conduitTypes.find((item) => item.id === text(conduit.typeId));
    const place = layout.conduits.find((item) => item.index === index);
    return {
      type,
      place,
      size: place?.buried ? "No conduit" : type ? conduitSizeText(type) : place ? `${length(place.innerDiameterM)} ID` : DASH,
      material: place?.buried ? "Cable in the earth" : type?.materialLabel ?? (conduit.metallic === false ? "Nonmetallic" : conduit.magnetic === false ? "Metallic, nonmagnetic" : "Metallic"),
    };
  };
  const buried = bank.installation === "direct-buried-cable";
  const inEarth = bank.installation !== "duct-bank";
  const groundsIn = (conduit: Raw) => rawList(conduit.grounds).map(groundText);
  if (conduits.length > 0 && !buried) section("Conduit schedule", table(`Conduits${mark}`, ["ID", "Size", "Material", "Contents", "Fill [N11]", "Jam ratio [N12]", "Comment"], conduits.map((conduit, index) => {
    const { place, size, material } = sizeOf(conduit, index);
    const check = input.checks.find((item) => item.conduitId === text(conduit.id));
    const contents = [...(place?.contents ?? []).map((item) => contentText(item)), ...groundsIn(conduit)];
    return [
      esc(conduit.id), esc(size), esc(material), esc(contents.join("; ")) || (place?.purpose ? `Empty, reserved for ${esc(place.purpose)}` : "Empty"),
      check && check.cableCount > 0 ? `${check.fillPercent.toFixed(1)}%${check.fillOver ? ` <span class="over">over ${check.fillLimitPercent}%</span>` : ""}` : DASH,
      check?.jamRatio != null ? `<span${check.jamInBand ? ' class="over"' : ""}>${check.jamInBand ? "BAD" : "OK"} ${check.jamRatio.toFixed(2)}</span>` : "n/a",
      comment(conduit.comment),
    ];
  })));
  const resultHead = shown?.solveMode === "C" ? "Result (°C at load)" : "Result (A)";
  if (circuits.length > 0) section("Circuit schedule",
    table(caption + mark, ["ID", "Conduit", "Cable", "Sets per phase", "Neutral", "Grounds", "Load (A)", ...(rating ? [resultHead] : []), "Comment"], circuits.map((circuit) => {
      const id = text(circuit.id);
      const sets = setCountOf(circuit);
      const solved = run?.result.normal?.circuits.find((item) => item.id === id);
      const load = normalOf.get(id)?.currentA;
      const { cable, row, own } = cableOf(circuit);
      const grounds = rawList(circuit.grounds).map((ground) => `${groundText(ground)}${text(ground.conduitId) && isSplit(circuit) ? ` in ${text(ground.conduitId)}` : ""}`);
      // A project cable's grounds are the ones the circuit was given, like its other values.
      const kept = isRaw(cable.builtInGrounds) ? cable.builtInGrounds : null;
      const built = kept ? { count: kept.count, size: kept.size } : !own && (row?.cores === 3 || row?.cores === 4) ? { count: row.ground_count, size: row.ground_size } : null;
      if (built?.size) grounds.push(`${Number(built.count) > 1 ? `${text(built.count)} × ` : ""}${sizeText(built.size)} EGC (in cable)`);
      return [
        `${esc(id)}${isSplit(circuit) ? `<span class="tag">${setsApart(circuit) ? "sets apart" : "split"}</span>` : ""}`, esc(conduitsText(circuit)) || DASH, esc(cableText(circuit)), String(sets),
        esc(neutralText(circuit, sets)), esc(grounds.join("; ")) || DASH, load == null ? DASH : one(load * sets),
        ...(rating ? [one(shown?.solveMode === "C" ? solved?.temperatureC : solved?.currentA == null ? null : solved.currentA * sets)] : []), comment(circuit.comment),
      ];
    })),
    `<p class="foot">Currents are totals for all parallel sets. Grounds carry 0 A.${circuits.some((circuit) => isSplit(circuit) && !setsApart(circuit)) ? " All conduits of a split circuit are nonmetallic [N29]." : ""}</p>`);

  // ---- 7. Intermediate values
  if (rating) section("Intermediate values", ...positionTables(rating, units, input.allPositions, caption + mark));

  // ---- 8. Data used
  const cableRows = circuits.map((circuit, index) => {
    const { cable, id, own, row } = cableOf(circuit);
    const label = row ? (own ? null : rowLabel(row, checked)) : null;
    const phase = bank.conductors.find((conductor) => conductor.circuitId === text(circuit.id) && conductor.kind === "phase");
    // One jacket is around all the cores of a multiconductor cable.
    const overallM = bank.circuits.find((item) => item.id === text(circuit.id))?.overallDiameterM ?? phase?.jacketOuterDiameterM ?? 0;
    const example = (row != null && (own ? !own.approved : label === "EXAMPLE DATA")) || (id !== "" && !row);
    return [
      esc(circuit.id), esc(cableText(circuit)), phase ? `${[phase.conductorDiameterM, phase.insulationOuterDiameterM, overallM].map((item) => showLength(item * IN_PER_M, units)).join(" / ")} ${lengthUnit}` : DASH,
      `${row ? `${cable.nominal === true ? "Nominal, based on " : ""}${esc(sourceTag(row, "vendor"))}` : id ? `library row ${esc(id)}` : esc(["entered dimensions", sourceText(tagAt(`${input.path}.circuits[${index}].cable.conductorDiameter`))].filter(Boolean).join(", "))}${label === "Generic" ? ' <strong>Generic</strong>' : ""}${example ? ` ${EXAMPLE}` : ""}`,
      esc(text(cable.libraryId)) || DASH,
    ];
  });
  const conduitRows = conduits.map((conduit, index) => {
    const { type, place, size, material } = sizeOf(conduit, index);
    const wall = bank.conduits.find((item) => item.id === text(conduit.id));
    const wallPath = fieldPath(conduit, `${input.path}.conduits[${index}]`, "wallRho", "wallThermalResistivity");
    return [
      esc(conduit.id), esc(`${size} ${material}`), place ? `${length(place.innerDiameterM)} / ${length(place.outerDiameterM)}` : DASH, place ? `${length(place.xM)}, ${length(place.yM)}` : DASH,
      wall && !wall.metallic ? `${rho(wall.wallRhoKmPerW)}${usesAnnexWall(conduit) ? `<sup>${ANNEX_MARK}</sup>` : ""}${flagged(wallPath)}` : DASH, type ? "library" : sourceOf(`${input.path}.conduits[${index}].innerDiameter`) || DASH,
    ];
  });
  section("Cable and conduit data used",
    circuits.length > 0 ? table("Cables", ["Circuit", "Cable", "Diameter: conductor / insulation / cable", "Source", "Library ID"], cableRows) : "",
    conduits.length > 0 && !buried ? table("Conduits", ["ID", "Conduit", "ID / OD", `Center x, y from the top left of the ${inEarth ? "outline" : "concrete"}`, "Wall ρ", "Source"], conduitRows) + footnote(conduitFootnote(conduits)) : "");

  // ---- 9. The user's own words. Paragraphs are apart, so a long text can run over a page.
  const remarks = project.comments.trim();
  if (remarks) section("User comments", ...remarks.split(/\n\s*\n/).map((item) => `<p class="comment">${esc(item)}</p>`));

  // ---- appendix: only what the Reinforced variant changes
  const extra = input.reinforced;
  const set = extra?.layout.reinforced;
  const box = extra?.layout.envelope;
  const extraNotes: string[] = [];
  const signedLength = (meters: number) => (Math.abs(meters) < 1e-6 ? length(0) : `${meters > 0 ? "+" : "−"}${length(Math.abs(meters))}`);
  if (extra && set && box) {
    const put = (title: string, ...given: string[]) => add(appendix, "A", title, given);
    const pairs = (rows: string[][]) => `<table class="head wide"><tbody>${rows.map(([name, value]) => `<tr><td>${name}</td><td>${esc(value)}</td></tr>`).join("")}</tbody></table>`;
    put("Reinforced cross-section", `<div class="figure">${bankSvg(extra.layout, units)?.svg ?? ""}</div>`);
    put("Envelope and rebar", pairs([
      ["Concrete envelope, width × height", `${length(box.widthM)} × ${length(box.heightM)}`],
      ["Edge distance, each side", `${length(edgeDistanceM(set))} from the outermost conduit OD: ${showLength(set.clearM * IN_PER_M, units)} clear + ${showLength(set.barDiameterM * IN_PER_M, units)} bar + ${showLength(set.coverM * IN_PER_M, units)} cover`],
      ["Rebar", `${set.barSize} (${length(set.barDiameterM)}) at ${length(set.spacingM)} on center at most, cage on all four sides`],
      ["Extent along the run", set.extent],
      ["Rebar in the calculation", "Rebar drawn only, not in the calculation: conservative."],
    ]));
    const checks = [
      ["Conduit to bar, clear", set.clearM, set.minClearM],
      ["Bar to concrete face, cover", set.coverM, set.minCoverM],
      ["Grade to top of concrete", box.topDepthM, set.minTopDepthM],
    ] as const;
    put("Depths and checks",
      table("Checks", ["Check", "Value", "Minimum", "Result"], checks.map(([name, value, least]) => [name, length(value), length(least), value < least - 1e-6 ? '<span class="over">Under the minimum</span>' : "OK"])),
      table("Conduit depths", ["Conduit", "Grade to conduit center", "Change vs Basic"], extra.layout.conduits.map((conduit) => {
        const before = layout.conduits.find((item) => item.index === conduit.index);
        const depth = box.topDepthM + conduit.yM;
        return [esc(conduit.id), length(depth), before && layout.envelope ? signedLength(depth - layout.envelope.topDepthM - before.yM) : DASH];
      })));
    const variant = extra.run?.summary.variants[0];
    if (extra.run && variant?.normal && run && rating) {
      const label = `Reinforced · ${extra.run.summary.caption}`;
      const tag = extra.run.summary.exampleData ? ` ${EXAMPLE}` : "";
      put("Results", summaryTable({ result: extra.run.result, atLoad: extra.atLoad, atLoadNote: extra.atLoadNote, rating: variant.normal }, bank, circuits, label + tag, cableText, conduitsText,
        { result: run.result, atLoad: input.atLoad }));
      if (variant.heatMap) put("Heat map", heatFigure({ ...extra.layout, hideRebar: true }, variant.normal, bank.ambientEarthC, units, `<strong>${esc(label)}</strong>${tag}`, "duc-heat-reinforced"));
    }
    extraNotes.push(...hotAtLoad(extra.atLoad), ...groupMessages(extra.warnings.map((issue) => issue.message.replace(/^Reinforced: /, ""))));
    if (extraNotes.length > 0) put("Warnings, Reinforced only", list(extraNotes));
  }

  // ---- end matter
  const assumptions = list([
    "Steady state, with daily load variation by the load-factor method.",
    `One soil thermal resistivity for the whole site${bank.envelope && !inEarth ? ", plus the concrete envelope" : ""}.`,
    ...(circuits.some((circuit) => isSplit(circuit) && !setsApart(circuit)) ? ["A split circuit is allowed only in nonmetallic conduit. Unequal phase spacing uses the geometric mean distance, which is approximate."] : []),
    ...(circuits.some((circuit) => setCountOf(circuit) > 1) ? ["Parallel sets in one conduit share the current equally. In separate conduits the split is calculated from where the cables are drawn."] : []),
    "Voltage drop and charging current are not included.",
    "Grounds carry 0 A. A neutral makes heat only when it is set as current-carrying.",
    "Data marked Generic or EXAMPLE DATA has no cited source. The inputs and the thermal resistivities are the user's responsibility.",
    ...new Set(conduits.flatMap((conduit) => (conduit.metallic === false && conduit.wallRho == null && conduit.wallThermalResistivity == null ? builtInWall(conduit.typeId)?.line ?? [] : []))),
    ...soilAssumptions(raw),
    ...nominalAssumptions(circuits, units, input.library),
    ...offeredAssumptions(circuits, units, input.library?.row),
    // The front page names the method, so the line that says which one ran is left out.
    ...(run?.result.assumptions ?? []).filter((item) => !/^Neher-McGrath is the method/.test(item)),
  ]);
  const everything = [...sections, ...appendix, assumptions].join("");
  const used = Object.values(NEC).filter((ref) => (ref.id === "N1" && !iec) || ref.id === "N17" || everything.includes(`[${ref.id}]`));
  section("References", table("", ["ID", `${NEC_EDITION} reference`, "Used for"], used.map((ref) => [`[${ref.id}]`, esc(ref.article), esc(ref.item)]))
    + (project.codeEdition === NEC_EDITION ? "" : `<p>The project is designed to ${esc(project.codeEdition)}. These article numbers, and the checks that use them, are from ${NEC_EDITION}.</p>`));
  section("Assumptions and limitations", assumptions);
  section("Record", `<table class="head"><tbody>${[
    ["Code edition", project.codeEdition],
    ["Standards data", `${STANDARDS_MODULE} ${STANDARDS_MODULE_VERSION}${input.override ? `, replaced in part by ${input.override.name} (${input.override.source}): ${overrideLines(input.override).join("; ") || "values equal the built-in ones"}` : ""}`],
    ...(run ? [["Input hash", run.inputHash]] : []),
    ["File schema", String(SCHEMA_VERSION)],
    ["License", ABOUT.license],
  ].map(([name, value]) => `<tr><td>${name}</td><td>${esc(value)}</td></tr>`).join("")}</tbody></table><p>${esc(ABOUT.disclaimer)}</p>`);

  // ---- front page
  const date = reportDate(input.at);
  const drawing = bankSvg(layout, units, project.name);
  const flagLine = [
    ...(iec ? [IEC_LABEL] : []),
    ...(example ? ["EXAMPLE DATA: a value used here has no cited source"] : []),
    ...(notes.length > accuracy.length ? [`${notes.length - accuracy.length} ${notes.length - accuracy.length === 1 ? "warning" : "warnings"}`] : []),
    ...(accuracy.length > 0 ? [`${accuracy.length} ${accuracy.length === 1 ? "note" : "notes"} on accuracy`] : []),
    ...(extraNotes.length > 0 ? [`${extraNotes.length} more for the Reinforced variant, in the appendix`] : []),
    ...(input.override ? ["Replaced standards values in use"] : []),
  ].join(" · ") || "None";
  const front = `<div class="front"><h1>${esc(layout.name)} ampacity report</h1>
<p class="notice">${esc(ABOUT.alphaText)}</p>
<table class="head"><tbody>${[
    ["Project", [project.number, project.name].filter((item) => item.trim()).join(" · ")],
    ["Engineer", project.engineer],
    ["Method", shown!.caption],
    ["App version", `${ABOUT.name} ${ABOUT.versionText}`],
    ["Report date", date],
    ["Flags", flagLine],
  ].filter(([, value]) => value!.trim()).map(([name, value]) => `<tr><td>${name}</td><td>${esc(value)}</td></tr>`).join("")}</tbody></table>
<div class="figure">${drawing?.svg ?? ""}</div>
<p class="signoff">Reviewed by: <span class="line"></span>Date: <span class="line short"></span></p></div>`;
  const running = `<div class="running">${project.number.trim() ? `<span>${esc(project.number)}</span>` : ""}<span>${esc(project.name)}</span><span><strong>${esc(layout.name)}</strong>${iec ? ` · ${IEC_LABEL}` : ""}</span><span class="when">${date}</span></div><p class="alpha">${ABOUT.alpha}: results not yet reliable, not for design without an independent check</p>`;
  const title = [project.number.trim(), layout.name, "report", date].filter(Boolean).join(" ");
  const body = `<div class="duc-report"><table class="duc-sheet"><thead><tr><td>${running}</td></tr></thead><tbody><tr><td>${front}</td></tr>${sections.map((item, i) => `<tr${i === 0 ? ' class="new-page"' : ""}><td>${item}</td></tr>`).join("")}${appendix.map((item, i) => `<tr${i === 0 ? ' class="new-page"' : ""}><td>${i === 0 ? '<h1 class="appendix">Appendix: Reinforced (road crossing) variant</h1>' : ""}${item}</td></tr>`).join("")}</tbody></table></div>`;
  return { title, html: documentOf(title, body) };
}

const documentOf = (title: string, body: string) => `<!doctype html>\n<html lang="en"><head><meta charset="utf-8"><title>${esc(title)}</title><style>${REPORT_STYLE}</style></head><body>${body}</body></html>\n`;

/** Every bank's report in one document, each unchanged and on its own pages. No cover and no list of banks. */
export function projectReport(project: ProjectHeader, reports: readonly string[], at: string): { title: string; html: string } {
  const title = [project.number.trim(), project.name.trim() || "DUC-project", "reports", reportDate(at)].filter(Boolean).join(" ");
  // Text from the project is escaped, so these tags are only the document's own.
  return { title, html: documentOf(title, reports.map((html) => html.slice(html.indexOf("<body>") + 6, html.lastIndexOf("</body>"))).join("\n")) };
}

const comment = (value: unknown) => (text(value) ? `<span class="comment">${esc(value)}</span>` : DASH);
const contentText = (item: string) => item.replace(/^(.*) \((.*)\)$/, (_, id: string, held: string) => (/^sets? /.test(held) ? `${id}: ${held}` : `${id}: phase ${held}, split`));
const modeText = (summary: ResultsSummary) => summary.caption.split(" · ").slice(1).join(" · ").replace(/^mode/, "Mode");

function sourceText(tag: ProvenanceTag | undefined): string {
  if (tag === "user" || tag == null) return "";
  return tag === "library" ? "library" : tag === "import" ? "imported" : tag === "default" ? "default" : tag;
}

function emergencySource(has: boolean, source: string | null, row: CableRow | undefined): string {
  if (!has) return "no emergency rating";
  if (source === "default-standard") return "default standard (ICEA S-95-658 / NEMA WC 70)";
  if (source === "datasheet") return `datasheet${row ? ` (${[row.vendor, row.product_line, row.spec_number].filter(Boolean).join(", ")})` : ""}`;
  return "user entry";
}

function neutralText(circuit: Raw, sets: number): string {
  const neutral = isRaw(circuit.neutral) ? circuit.neutral : null;
  const inCable = isMulticore(circuit);
  if (!neutral) return inCable && coreCount(circuit) === 4 && phaseCountOf(circuit) === 3 ? "in cable, 0 A" : DASH;
  const fraction = readNumber(neutral.currentFraction);
  const load = neutral.currentCarrying !== true ? "0 A"
    : neutral.currentA != null ? `${text(neutral.currentA)} A${sets > 1 ? " each" : ""}`
      : `current-carrying${fraction == null ? "" : ` at ${Number((fraction * 100).toPrecision(6))}% of phase current`}`;
  if (inCable) return `in cable, ${load}`;
  const own = isRaw(neutral.cable) && neutral.cable.sizeKcmil != null ? `${text(neutral.cable.libraryId) || `${text(neutral.cable.sizeKcmil)} kcmil`}` : "";
  return `${sets} × ${own || [sizeText(neutral.size), text(neutral.material)].filter(Boolean).join(" ") || "same as phase"}, ${load}`;
}

/** Circuits that their entered loads take over the limit. */
function hotAtLoad(report: BankSolveReport | null): string[] {
  return (report?.normal?.final ? report.normal.circuits : []).filter((circuit) => circuit.overLimit)
    .map((circuit) => `At the entered loads circuit ${circuit.id} reaches ${one(circuit.temperatureC)} °C, over its ${one(circuit.limitC)} °C limit.`);
}

/** The same cover on many bars is one line. */

function heatFigure(layout: BankLayout, rating: RatingSummary, ambientC: number, units: "us" | "si", caption: string, id: string): string {
  const scale = heatScale(rating, ambientC);
  const over = rating.conduits.some((duct) => duct.overLimit);
  const ducts = Object.fromEntries(rating.conduits.map((duct) => [duct.conduitId, { label: ductLabel(duct, true), fill: duct.temperatureC == null ? null : heatColor(duct.temperatureC, scale), over: duct.overLimit }]));
  const map = bankSvg(layout, units, "", null, { ducts, title: "heat map", note: "Hottest conductor in each conduit, °C. Normal rating." });
  return map ? `<div class="figure"><p>${caption} · hottest conductor in each conduit, normal rating</p>${map.svg}<div class="legend">${legend(scale, id)}</div>${over ? `<p class="foot">${OVER_MARK} and a heavy ring: over the limit of its hottest conductor.</p>` : ""}</div>` : "";
}

/** Signed, from the values as they are printed, so the column agrees with the two tables. */
function change(now: number | null | undefined, before: number | null | undefined, unit: string): string {
  if (now == null || before == null) return DASH;
  const difference = Number(now.toFixed(1)) - Number(before.toFixed(1));
  const signed = (value: number) => `${value > 0 ? "+" : value < 0 ? "−" : ""}${Math.abs(value).toFixed(1)}`;
  const rounded = Number(difference.toFixed(1));
  return `${signed(rounded)} ${unit}${unit === "A" && before > 0 ? ` (${signed(Number(((100 * rounded) / before).toFixed(1)))}%)` : ""}`;
}

interface Solved {
  result: BankSolveReport;
  atLoad: BankSolveReport | null;
}

/** With `basic` it is the table of the appendix: no column that Basic already gave, and the change from Basic. */
function summaryTable(input: Solved & { atLoadNote: string | null; rating: RatingSummary }, bank: NormalizedBank, circuits: Raw[], caption: string, cableText: (circuit: Raw) => string, conduitsText: (circuit: Raw) => string, basic?: Solved): string {
  const { result, rating } = input;
  const mode = result.solveMode;
  const normal = new Map(result.normal!.circuits.map((item) => [item.id, item]));
  const emergency = new Map((result.emergency?.circuits ?? []).map((item) => [item.id, item]));
  const settled = result.emergency?.final === true;
  const atLoad = new Map((input.atLoad?.normal?.final ? input.atLoad.normal.circuits : []).map((item) => [item.id, item]));
  const name = basic ? "Reinforced" : "Basic";
  const applies = (id: string) => emergency.get(id)?.emergencyNotApplicable === false;
  const anyEmergency = bank.circuits.some((circuit) => applies(circuit.id));
  const head = [
    "Circuit ID", "Conduit(s)", "Cable", "Sets per phase", "Load (A) and LF",
    mode === "A" ? "Uniform ampacity (A)" : mode === "C" ? "Temperature at load (°C)" : `Ampacity, ${name} (A)`,
    mode === "A" ? "Max conductor temp at load (°C)" : mode === "C" ? "Temperature limit (°C)" : `Max conductor temp, ${name} (°C)`,
    ...(anyEmergency ? [mode === "A" ? "Uniform emergency ampacity (A)" : mode === "C" ? "Emergency limit (°C)" : "Emergency rating (A)"] : []),
    "Limiting position",
  ];
  const over = (value: CircuitReport | undefined) => (value?.overLimit ? `<span class="tag over">over its ${one(value.limitC)} limit</span>` : "");
  const rows = bank.circuits.map((circuit) => {
    const raw = circuits.find((item) => text(item.id) === circuit.id) ?? {};
    const sets = setCountOf(raw);
    const solved = normal.get(circuit.id);
    const total = (value: number | null | undefined) => (value == null ? DASH : one(value * sets));
    const tags = [
      ...(isSplit(raw) ? [setsApart(raw) ? "sets in separate conduits" : "split-phase"] : []),
      ...(mode === "D" ? [circuit.role === "solve-for" ? "solve-for" : circuit.role === "fixed-current" ? "fixed load" : "fixed temp"] : circuit.role === "fixed-current" && mode !== "C" ? ["fixed load"] : circuit.role === "fixed-temperature" && mode !== "C" ? ["fixed temp"] : []),
    ];
    const fixed = circuit.role === "fixed-current" && mode !== "C";
    const position = rating.positions.find((item) => item.circuitId === circuit.id && item.hottest);
    const emerg = emergency.get(circuit.id);
    const limit = atLoad.get(circuit.id);
    return [
      `${esc(circuit.id)}${tags.map((tag) => `<span class="tag">${tag}</span>`).join("")}`,
      esc(conduitsText(raw)) || DASH, esc(cableText(raw)), String(sets),
      `${total(circuit.currentA)}${fixed ? " (fixed)" : ""}<span class="tag">LF ${neat(circuit.loadFactor * 100, 4)}%</span>`,
      mode === "C" ? `${one(solved?.temperatureC)}${over(solved)}` : fixed ? `${DASH} (fixed load)` : `${total(solved?.currentA)}${circuit.role === "fixed-temperature" ? " (fixed temp)" : ""}`,
      mode === "C" ? one(solved?.limitC) : `${one(limit?.temperatureC)}${over(limit)}`,
      ...(anyEmergency ? [!applies(circuit.id) ? "n/a" : !settled ? DASH : mode === "C" ? `${one(emerg?.limitC)}, ${(solved?.temperatureC ?? 0) > (emerg?.limitC ?? Infinity) + 1e-6 ? '<span class="over">over</span>' : "within"}` : fixed ? `${DASH} (fixed load)` : total(emerg?.currentA)] : []),
      position ? `Conduit ${esc(position.conduitId)}${position.conductor.phase ? `, phase ${esc(position.conductor.phase)}` : ""}` : DASH,
    ];
  });
  const lead = [...rating.positions].filter((item) => item.hottest).sort((a, b) => margin(a.conductor) - margin(b.conductor))[0];
  const feet = [
    lead ? `Limiting position of the bank: conduit ${lead.conduitId}, circuit ${lead.circuitId}, at ${one(lead.conductor.temperatureC)} °C${lead.conductor.limitC == null ? "" : ` against its ${one(lead.conductor.limitC)} °C limit`}.` : "",
    mode === "C" ? "" : input.atLoadNote ?? "Max conductor temperature is at the entered loads, with every circuit loaded together.",
    bank.circuits.some((circuit) => setCountOf(circuits.find((item) => text(item.id) === circuit.id) ?? {}) > 1) ? "Loads and ampacities are totals for all parallel sets of a circuit." : "",
    anyEmergency && bank.circuits.some((circuit) => !applies(circuit.id)) ? "n/a: the cable has no emergency limit." : "",
    anyEmergency && !settled ? "The emergency rating did not settle, so it has no result." : "",
  ].filter(Boolean);
  if (basic) {
    const was = new Map(basic.result.normal!.circuits.map((item) => [item.id, item]));
    const wasAtLoad = new Map((basic.atLoad?.normal?.final ? basic.atLoad.normal.circuits : []).map((item) => [item.id, item]));
    head.push("Change vs Basic");
    rows.forEach((row, i) => {
      const { id, role } = bank.circuits[i]!;
      const sets = setCountOf(circuits.find((item) => text(item.id) === id) ?? {});
      const total = (value: number | null | undefined) => (value == null ? null : value * sets);
      row.push(mode === "C" ? change(normal.get(id)?.temperatureC, was.get(id)?.temperatureC, "°C")
        : role === "fixed-current" ? change(atLoad.get(id)?.temperatureC, wasAtLoad.get(id)?.temperatureC, "°C")
          : change(total(normal.get(id)?.currentA), total(was.get(id)?.currentA), "A"));
    });
    // Conduits, cable, sets and load are the same as in Basic.
    for (const row of [head, ...rows]) row.splice(1, 4);
    feet.push(mode === "C" ? "Change vs Basic: temperature at load." : `Change vs Basic: ampacity${bank.circuits.some((circuit) => circuit.role === "fixed-current") ? ", or temperature at load for a fixed load" : ""}.`);
  }
  return table(caption, head, rows, basic ? ' data-report="reinforced"' : ' data-report="summary"') + feet.map((item) => `<p class="foot">${esc(item)}</p>`).join("");
}

const margin = (conductor: { limitC: number | null; temperatureC: number | null }) => (conductor.limitC ?? Infinity) - (conductor.temperatureC ?? -Infinity);

/** Quantities down the side and positions across, because there are more quantities than a page is wide. */
function positionTables(rating: RatingSummary, units: "us" | "si", all: boolean, caption: string): string[] {
  const positions = rating.positions.filter((item) => all || item.hottest);
  const columns = positionColumns(units, positions);
  const ACROSS = 6;
  const out: string[] = [];
  for (let i = 0; i < positions.length; i += ACROSS) {
    const part = positions.slice(i, i + ACROSS);
    out.push(table(i === 0 ? `${caption} · normal rating` : `${caption} · normal rating, continued`, ["Quantity", ...part.map((item) => `${item.circuitId}${item.conductor.kind === "neutral" ? " neutral" : ""}, conduit ${item.conduitId}`)],
      columns.map((column) => [`${esc(column.label)}${column.unit ? ` (${esc(column.unit)})` : ""}`, ...part.map((item) => {
        const value = column.value(item.conductor);
        return value == null || !Number.isFinite(value) ? DASH : value.toFixed(column.digits);
      })])));
  }
  return [`<p>${all ? "The hottest conductor of each circuit in each conduit." : "The hottest conductor of each circuit."} I is the current in one conductor. T is its temperature.</p>${out[0] ?? ""}`, ...out.slice(1)];
}

function legend(scale: { lowC: number; highC: number }, id: string): string {
  const stops = [0, 1 / 3, 2 / 3, 1].map((at) => `<stop offset="${at}" stop-color="${heatColor(scale.lowC + at * (scale.highC - scale.lowC), scale)}"/>`).join("");
  return `<svg viewBox="0 0 460 34" font-family="Arial, Helvetica, sans-serif" font-size="11"><defs><linearGradient id="${id}">${stops}</linearGradient></defs><rect x="0.5" y="2" width="459" height="12" fill="url(#${id})" stroke="#1c1915"/><text x="0" y="28">${scale.lowC.toFixed(0)} °C ambient</text><text x="460" y="28" text-anchor="end">${scale.highC.toFixed(0)} °C, highest limit</text></svg>`;
}

/** The bank with every circuit held at its entered load, or why that cannot be done. The Emergency rating is not needed. */
export function loadedBank(bank: NormalizedBank): { bank: NormalizedBank } | { note: string } {
  const open: NormalizedCircuit[] = bank.circuits.filter((circuit) => circuit.role === "solve-for" && circuit.currentA == null);
  if (open.length > 0) return { note: `No max conductor temperature at load: enter a load for ${open.map((circuit) => circuit.id).join(", ")}.` };
  return {
    bank: {
      ...bank,
      solveMode: "D",
      circuits: bank.circuits.map((circuit) => (circuit.role === "solve-for" ? { ...circuit, role: "fixed-current" as const } : circuit)),
      conductors: bank.conductors.map((conductor) => ({ ...conductor, tempEmergC: null })),
    },
  };
}
