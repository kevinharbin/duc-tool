// SPDX-License-Identifier: GPL-3.0-only
/**
 * Editing commands. Core spec section 6: project.update, bank.create, bank.copy,
 * bank.rename, bank.delete, bank.update, soil.set, geometry.set,
 * geometry.fitCover, conduit.add/update/delete,
 * circuit.add/copy/spread/update/move/remove, soil.copy and load.set. Each one is turned into document writes, so the change list,
 * dry run, batches and Undo work as they do for document.set.
 *
 * A bare number is read in project units and stored with its unit written out.
 */

import { CENTERED_M, centerShift, conduitExtent, COVER_MIN_IN, outsideConcrete } from "../engine/geometry.ts";
import { minBarSpacingM, REINFORCED_DEFAULTS, specLength, WARNING_TAPE_DEFAULT_IN } from "../engine/reinforced.ts";
import { IN_PER_M, M_PER_IN } from "../engine/units.ts";
import { arrayBank, withoutCell, type ArrayEntry } from "./array.ts";
import { cellOf, spacerSetup } from "../library/array-layout.ts";
import { CUSTOM_SPACER } from "../library/spacers.ts";
import { barDiameterIn, normalizeBarSize } from "../library/rebar.ts";
import { COMMENT_LIMIT, PROJECT_COMMENT_LIMIT } from "./limits.ts";
import { DIELECTRIC, libraryUpdateWrites } from "./data-snapshot.ts";
import { readOverride, STANDARDS_FILE_TYPE } from "../standards/values.ts";
import { CONDUIT_TYPES, findConduitType } from "../library/conduits.ts";
import { readConduitCsv } from "../library/conduit-csv.ts";
import { allConduitTypes, allSpacers, projectRows } from "../library/project-library.ts";
import { MM2 } from "../library/parallel-size.ts";
import { BARE_GROUND_SIZE, SIZE_SETS, sizeSetOf, type SizeSet } from "../library/size-set.ts";
import { tradeSizeOd } from "../library/spacers.ts";
import type { CableEntry, CableResult } from "../library/to-cable.ts";
import type { CableRow } from "../library/types.ts";
import { cellText, checkVendorRow, metricName, projectCables, readVendorCsv, VENDOR_COLUMNS, vendorRowFrom, type CellIssue, type VendorRow } from "../library/vendor-csv.ts";
import {
  bankOf,
  bankLayout,
  circuitConduits,
  conduitSize,
  isRaw,
  rawBanks,
  rawList,
  unitsOf,
  type Raw,
  isInEarth,
  type LayoutConduit,
} from "../schema/layout.ts";
import { coreCount, isMulticore } from "../schema/cores.ts";
import { circuitPlaces, isNeutralPlace, oneSetEach, resizedSets, spreadConduits, isSplit, movedCable, oneOfEach, phaseCountOf, placesToFields, setCountOf, setsApart, splitIssues, spreadSets } from "../schema/split.ts";
import { readDiffusivity } from "../schema/soil.ts";
import { writeOutUnits } from "../schema/unit-fields.ts";
import { CABLE_VALUES, keptLimits, libraryCable } from "../library/cable-values.ts";
import { readLength, readLoadFactor, readNumber, readResistance, readRho, readTemperature } from "../schema/parse.ts";
import { blank } from "../schema/raw.ts";

export interface EditorRequest {
  command?: string;
  /** project.update: name, number, engineer, comments, codeEdition, units, sizes. */
  project?: unknown;
  bankId?: string;
  /** Conduit or circuit id the command acts on. */
  id?: string;
  /** bank.create, bank.copy, bank.rename */
  name?: string;
  /** bank.update */
  bank?: {
    method?: unknown;
    solveMode?: unknown;
    frequencyHz?: unknown;
    terminationLimitC?: unknown;
    installation?: unknown;
    heatSources?: unknown;
    reinforced?: unknown;
    warningTape?: unknown;
    drawingNotes?: unknown;
  };
  /** bareGround.add, bareGround.update */
  ground?: Raw;
  /** soil.set. A null value clears the entry. */
  soil?: Raw;
  /** geometry.set, bank.create */
  envelope?: { width?: unknown; height?: unknown; topDepth?: unknown };
  /** geometry.set: rows, columns and spacing. See commands/array.ts. */
  array?: ArrayEntry;
  /** conduit.update: a conduit moved off a vendor spacer takes the whole bank to custom spacing. */
  toCustom?: boolean;
  /** conduit.add, conduit.update: fields as in the project file, plus typeId for a built-in type. */
  conduit?: Raw;
  /** circuit.add, circuit.update, load.set: fields as in the project file. */
  circuit?: Raw;
  /** circuit.add, circuit.update: a built-in library row, with the values its sheet does not give. `nominal` records that it stands for others like it. */
  cableRow?: { id: string; nominal?: boolean } & CableEntry;
  /** circuit.update: new values for the cable already in the circuit. Nothing else about it changes. See library/cable-values.ts. */
  cableValues?: Raw;
  /** circuit.update: cable values to take from the library row again. */
  resetCable?: string[];
  /** circuit.move: the conduit to move to. Alone it moves the whole circuit. */
  conduitId?: string;
  /** circuit.copy: a new circuit in each. circuit.spread: one per set, or left out for this circuit's conduit and the next empty ones. */
  conduitIds?: string[];
  /** soil.copy: the banks that take the values. Without it, every other bank. */
  toBankIds?: string[];
  /** library.update: the row ids to take over. Without it, every changed row. */
  ids?: string[];
  /** standards.load */
  dataset?: unknown;
  /** circuit.move: move one cable only. A, B, C, N or "ground". */
  phase?: string;
  /** circuit.move with phase: the parallel set, from 1. Default 1. */
  set?: number;
  /** circuit.move with phase "ground": which ground entry, from 1. Default 1. */
  groundEntry?: number;
  /** cable.add, conduitType.add: CSV text, or rows pasted from a spreadsheet. */
  csv?: string;
  /** cable.add, conduitType.add with csv: a row with a type_id already in the project takes its place. */
  replace?: boolean;
  /** cable.add, conduitType.add, spacer.add: the library row to copy. */
  copyOf?: string;
  /** cable.add and cable.update: values by CSV column name. conduitType and spacer commands: fields of the project row. */
  row?: Raw;
  /** conduit.delete: also remove the circuits in it. */
  withCircuits?: boolean;
}

export interface Write {
  path: string;
  value: unknown;
  /** Source tag of this one value. Left out, the command's own tag is used. */
  provenance?: string;
  /** The value means the same as before, so it keeps its source tag. */
  keepTag?: boolean;
}

export type Expansion = { ok: true; writes: Write[] } | { ok: false; code: string; message: string; path?: string };

export interface EditorLibrary {
  cable(id: string, entry: CableEntry, root: unknown): CableResult;
  /** A built-in row, to copy. */
  row(id: string): CableRow | undefined;
  /** The built-in rows checked against their published sheet. */
  checked: ReadonlySet<string>;
  /** The built-in rows that are nominal cables. */
  nominal: ReadonlySet<string>;
  ground(size: string, material: string, bare: boolean): { odIn: number; rowId: string } | null;
  /** The cable a row gives. The row may be the one a project file kept. */
  build(row: CableRow, entry: CableEntry): CableResult;
}

let library: EditorLibrary | null = null;

/** The HTML shell and the tests register this. The headless solver does not need it. */
export function registerEditorLibrary(impl: EditorLibrary): void {
  library = impl;
}

export function editorLibrary(): EditorLibrary | null {
  return library;
}

class Refusal extends Error {
  readonly code: string;
  readonly path?: string;

  constructor(code: string, message: string, path?: string) {
    super(message);
    this.code = code;
    this.path = path;
  }
}

const COMMANDS: Record<string, (ctx: Context, request: EditorRequest) => Write[]> = {
  "bank.copy": bankCopy,
  "bank.rename": bankRename,
  "bank.delete": bankDelete,
  "bank.update": bankUpdate,
  "soil.set": soilSet,
  "soil.copy": soilCopy,
  "geometry.set": geometrySet,
  "geometry.fitCover": fitCover,
  "geometry.centerConduits": centerConduits,
  "geometry.convertToFree": convertToFree,
  "conduit.add": conduitAdd,
  "conduit.update": conduitUpdate,
  "conduit.delete": conduitDelete,
  "circuit.add": circuitAdd,
  "circuit.copy": circuitCopy,
  "circuit.spread": circuitSpread,
  "circuit.update": circuitUpdate,
  "circuit.move": circuitMove,
  "circuit.remove": circuitRemove,
  "load.set": loadSet,
  "bareGround.add": bareGroundAdd,
  "bareGround.update": bareGroundUpdate,
  "bareGround.delete": bareGroundDelete,
};

/** Commands on the project itself. They need no bank. */
const PROJECT_COMMANDS: Record<string, (root: Raw, request: EditorRequest) => Write[]> = {
  "project.update": projectUpdate,
  "library.update": libraryRowsUpdate,
  "standards.load": standardsLoad,
  "standards.clear": standardsClear,
  "cable.add": cableAdd,
  "cable.update": cableUpdate,
  "conduitType.add": (root, request) => (request.csv != null ? conduitTypesImport(root, request) : libraryAdd(root, request, "conduitTypes")),
  "conduitType.update": (root, request) => libraryUpdate(root, request, "conduitTypes"),
  "spacer.add": (root, request) => libraryAdd(root, request, "spacers"),
  "spacer.update": (root, request) => libraryUpdate(root, request, "spacers"),
};

export const EDITOR_COMMANDS = ["bank.create", ...Object.keys(PROJECT_COMMANDS), ...Object.keys(COMMANDS)];

export function isEditorCommand(command: unknown): command is string {
  return typeof command === "string" && EDITOR_COMMANDS.includes(command);
}

interface Context {
  root: Raw;
  units: "us" | "si";
  bank: Raw;
  path: string;
  bankId: string;
  conduits: Raw[];
  circuits: Raw[];
}

export function expandEditorCommand(root: unknown, request: EditorRequest): Expansion {
  try {
    if (!isRaw(root)) throw new Refusal("ROOT", "The project document is not an object.");
    if (request.command === "bank.create") return { ok: true, writes: bankCreate(root, request) };
    const onProject = PROJECT_COMMANDS[request.command ?? ""];
    if (onProject) return { ok: true, writes: onProject(root, request) };
    const run = COMMANDS[request.command ?? ""];
    if (!run) throw new Refusal("NOT_IMPLEMENTED", `Command '${request.command}' is not an edit command.`);
    const banks = rawBanks(root);
    const found = request.bankId ? bankOf(banks, request.bankId) : banks[0];
    if (!found) throw new Refusal("BANK", "Bank not found.");
    const ctx: Context = {
      root,
      units: unitsOf(root),
      bank: found.bank,
      path: found.path,
      bankId: found.id,
      conduits: rawList(found.bank.conduits),
      circuits: rawList(found.bank.circuits),
    };
    for (const key of ["conduits", "circuits"] as const) {
      if (Array.isArray(found.bank[key]) && ctx[key].length !== found.bank[key].length) {
        throw new Refusal("DOCUMENT", `${ctx.path}.${key} holds an entry that is not an object. Fix the file first.`, `${ctx.path}.${key}`);
      }
    }
    return { ok: true, writes: run(ctx, request) };
  } catch (err) {
    if (err instanceof Refusal) return { ok: false, code: err.code, message: err.message, path: err.path };
    throw err;
  }
}

/** Refuses a comment over the limit wherever it is written. */
export function commentProblem(path: string, value: unknown): string | null {
  if (path === "project.comments" && typeof value === "string" && value.length > PROJECT_COMMENT_LIMIT) return `The user comments can hold ${PROJECT_COMMENT_LIMIT} characters. These have ${value.length}.`;
  if (!/(?:conduits|circuits)\[\d+\]\.comment$/.test(path) || typeof value !== "string") return null;
  return value.length > COMMENT_LIMIT ? `A comment can hold ${COMMENT_LIMIT} characters. This one has ${value.length}.` : null;
}

// ---- project

function projectUpdate(root: Raw, request: EditorRequest): Write[] {
  const given = isRaw(request.project) ? request.project : {};
  onlyKeys(given, ["name", "number", "engineer", "comments", "codeEdition", "units", "sizes"], "project.update");
  if (Object.keys(given).length === 0) throw new Refusal("PROJECT", "Give a project field to set.");
  const writes: Write[] = [];
  for (const key of ["name", "number", "engineer", "comments", "codeEdition"]) {
    if (given[key] === undefined) continue;
    const text = String(given[key] ?? "").trim();
    if (!text && key === "name") throw new Refusal("PROJECT", "Enter a project name.");
    writes.push({ path: `project.${key}`, value: text || undefined });
  }
  if (given.units !== undefined) {
    if (given.units !== "us" && given.units !== "si") throw new Refusal("UNITS", "units must be us or si.");
    if (given.units !== unitsOf(root)) writes.push(...writeOutUnits(root, unitsOf(root)).map((write) => ({ ...write, keepTag: true })));
    writes.push({ path: "project.units", value: given.units });
  }
  if (given.sizes !== undefined) {
    if (!(SIZE_SETS as readonly unknown[]).includes(given.sizes)) throw new Refusal("SIZES", "sizes must be us or metric.");
    writes.push({ path: "project.sizes", value: given.sizes });
  }
  return writes;
}

// ---- banks and geometry

/** Power systems run at one of these. A file can hold another value. */
export const POWER_FREQUENCIES_HZ: readonly number[] = [60, 50];

function bankCreate(root: Raw, request: EditorRequest): Write[] {
  if (root.bank != null) throw new Refusal("BANK", "This file holds a single 'bank' object, so another bank cannot be added.");
  const name = freeBankName(root, request.name, null);
  return [{
    path: `banks[${Array.isArray(root.banks) ? root.banks.length : 0}]`,
    value: {
      id: name,
      name,
      method: "neher-mcgrath",
      solveMode: "B",
      // The next bank of a project is on the same power system.
      frequencyHz: POWER_FREQUENCIES_HZ.find((hz) => hz === Number(rawBanks(root).at(-1)?.bank.frequencyHz)) ?? 60,
      installation: "duct-bank",
      ...(request.envelope ? { envelope: envelopeOf(unitsOf(root), request.envelope) } : {}),
      conduits: [],
      circuits: [],
    },
  }];
}

/** A trimmed name that no other bank uses as its name or id. */
function freeBankName(root: Raw, given: unknown, self: string | null): string {
  const name = typeof given === "string" ? given.trim() : "";
  if (!name) throw new Refusal("BANK_NAME", "Enter a bank name.");
  const same = (value: string) => value.toLowerCase() === name.toLowerCase();
  if (rawBanks(root).some((bank) => bank.id !== self && (same(bank.name) || same(bank.id)))) {
    throw new Refusal("BANK_NAME", `A bank named '${name}' already exists.`);
  }
  return name;
}

function bankCopy(ctx: Context, request: EditorRequest): Write[] {
  if (!Array.isArray(ctx.root.banks)) throw new Refusal("BANK", "This file holds a single 'bank' object, so another bank cannot be added.");
  const name = freeBankName(ctx.root, request.name, null);
  return [{ path: `banks[${ctx.root.banks.length}]`, value: { ...structuredClone(ctx.bank), id: name, name } }];
}

/** The id follows the name when it was the name, so the old name is free again. */
function bankRename(ctx: Context, request: EditorRequest): Write[] {
  const name = freeBankName(ctx.root, request.name, ctx.bankId);
  const writes: Write[] = [{ path: `${ctx.path}.name`, value: name }];
  if (ctx.bank.id != null && ctx.bank.id === ctx.bank.name) writes.push({ path: `${ctx.path}.id`, value: name });
  return writes;
}

/** Removes the bank with its conduits and circuits. */
function bankDelete(ctx: Context): Write[] {
  if (!Array.isArray(ctx.root.banks)) throw new Refusal("BANK", "This file holds a single 'bank' object, so the bank cannot be deleted.");
  return [{ path: "banks", value: ctx.root.banks.filter((bank) => bank !== ctx.bank) }];
}

function bankUpdate(ctx: Context, request: EditorRequest): Write[] {
  const given = request.bank ?? {};
  onlyKeys(given, ["method", "solveMode", "frequencyHz", "terminationLimitC", "installation", "heatSources", "reinforced", "warningTape", "drawingNotes"], "bank.update");
  if (blank(given.method) && blank(given.solveMode) && blank(given.frequencyHz) && given.terminationLimitC === undefined && given.installation === undefined && given.heatSources === undefined && given.reinforced === undefined && given.warningTape === undefined && given.drawingNotes === undefined) {
    throw new Refusal("BANK", "Give the method, the solve mode, the frequency, the termination limit, the installation, the heat sources, the Reinforced variant, warning tape or drawing notes.");
  }
  oneOf(given.method, ["neher-mcgrath", "iec-style"], "method");
  oneOf(given.solveMode, ["A", "B", "C", "D"], "solveMode");
  const writes: Write[] = [];
  if (!blank(given.method)) writes.push({ path: `${ctx.path}.method`, value: given.method });
  if (!blank(given.solveMode)) writes.push({ path: `${ctx.path}.solveMode`, value: given.solveMode });
  if (!blank(given.frequencyHz)) {
    const hz = Number(given.frequencyHz);
    if (!POWER_FREQUENCIES_HZ.includes(hz)) throw new Refusal("FREQUENCY", "The frequency is 50 or 60 Hz.");
    writes.push({ path: `${ctx.path}.frequencyHz`, value: hz });
  }
  if (given.terminationLimitC !== undefined) {
    const degrees = blank(given.terminationLimitC) ? undefined : readTemperature(given.terminationLimitC);
    if (degrees === null || (degrees !== undefined && !(degrees > 0))) throw new Refusal("NUMBER", "The termination limit must be a temperature above 0 °C, such as 75.");
    writes.push({ path: `${ctx.path}.terminationLimitC`, value: degrees });
  }
  if (given.installation !== undefined) {
    oneOf(given.installation, ["duct-bank", "direct-buried-conduit"], "installation");
    if (blank(given.installation)) throw new Refusal("INSTALLATION", "Say whether the bank is in concrete (duct-bank) or in the earth (direct-buried-conduit).");
    writes.push({ path: `${ctx.path}.installation`, value: given.installation });
  }
  if (given.heatSources !== undefined) writes.push({ path: `${ctx.path}.heatSources`, value: heatSourcesOf(ctx, given.heatSources) });
  if (given.reinforced !== undefined) writes.push({ path: `${ctx.path}.reinforced`, value: reinforcedOf(ctx, given.reinforced) });
  if (given.warningTape !== undefined) writes.push({ path: `${ctx.path}.warningTape`, value: warningTapeOf(ctx, given.warningTape) });
  if (given.drawingNotes !== undefined) {
    writes.push({ path: `${ctx.path}.drawingNotes`, value: blank(given.drawingNotes) ? undefined : String(given.drawingNotes) });
  }
  return writes;
}

function heatSourcesOf(ctx: Context, given: unknown): Raw[] | undefined {
  if (given == null) return undefined;
  if (!Array.isArray(given) || !given.every(isRaw)) throw new Refusal("HEAT_SOURCE", "Give the heat sources as a list.");
  const out = given.map((item: Raw) => {
    onlyKeys(item, ["id", "x", "depth", "diameter", "heat", "surfaceC", "comment"], "A heat source");
    const id = String(item.id ?? "").trim();
    if (!id) throw new Refusal("HEAT_SOURCE", "Give the heat source a name, such as Steam.");
    if (blank(item.heat) === blank(item.surfaceC)) throw new Refusal("HEAT_SOURCE", `Give ${id} either its heat per length or its surface temperature.`);
    const surfaceC = blank(item.surfaceC) ? null : readTemperature(item.surfaceC);
    if (!blank(item.surfaceC) && surfaceC == null) throw new Refusal("NUMBER", "The surface temperature is not a number.");
    const heat = blank(item.heat) ? null : /^([\d.]+)\s*(W\/ft|W\/m)?$/i.exec(String(item.heat).trim());
    if (!blank(item.heat) && !heat) throw new Refusal("NUMBER", "Give the heat as a number, with W/ft or W/m if you like.");
    const row: Raw = {
      id,
      x: length(item.x, "x of the heat source", ctx.units, "any"),
      depth: length(item.depth, "depth of the heat source", ctx.units, "positive"),
      diameter: length(item.diameter, "diameter of the heat source", ctx.units, "positive"),
      ...(heat ? { heat: `${atLeastZero(heat[1], "heat of the source")} ${heat[2] ?? (ctx.units === "us" ? "W/ft" : "W/m")}` } : { surfaceC }),
      ...(blank(item.comment) ? {} : { comment: String(item.comment) }),
    };
    checkComment(row);
    return row;
  });
  if (new Set(out.map((item) => item.id)).size < out.length) throw new Refusal("HEAT_SOURCE", "Another heat source has this name.");
  return out.length > 0 ? out : undefined;
}

function reinforcedOf(ctx: Context, given: unknown): Raw | undefined {
  if (given === false || given == null) {
    const current = isRaw(ctx.bank.reinforced) ? { ...ctx.bank.reinforced, enabled: false } : { enabled: false };
    return current;
  }
  if (given === true) given = { enabled: true };
  if (!isRaw(given)) throw new Refusal("REINFORCED", "Give the Reinforced settings as an object, or true to turn the variant on.");
  onlyKeys(given, ["enabled", "barSize", "barDiameter", "spacing", "clear", "cover", "topDepth", "extent", "minClear", "minCover", "minTopDepth"], "reinforced");
  const current = isRaw(ctx.bank.reinforced) ? ctx.bank.reinforced : {};
  if (given.enabled === false) return { ...current, enabled: false };
  const barSize = normalizeBarSize(String(given.barSize ?? current.barSize ?? REINFORCED_DEFAULTS.barSize));
  const named = barDiameterIn(barSize);
  if (given.barSize !== undefined && named == null && given.barDiameter == null && current.barDiameter == null) {
    throw new Refusal("BAR_SIZE", `There is no bar size '${barSize}'. Enter a size such as #5 or #6, or give the bar diameter.`);
  }
  const namedDiameter = named != null ? specLength(named, ctx.units) : undefined;
  const diameter = given.barDiameter ?? (given.barSize !== undefined && namedDiameter ? namedDiameter : current.barDiameter ?? namedDiameter);
  // Omit topDepth to follow the bank. An empty value clears an override.
  const topDepth = given.topDepth !== undefined
    ? (blank(given.topDepth) ? undefined : length(given.topDepth, "reinforced top depth", ctx.units, "zero-up"))
    : current.topDepth;
  return dropBlank({
    ...current,
    enabled: given.enabled === undefined ? true : Boolean(given.enabled),
    barSize,
    barDiameter: diameter == null ? undefined : length(diameter, "bar diameter", ctx.units, "positive"),
    spacing: barSpacing(ctx, given.spacing ?? current.spacing ?? specLength(REINFORCED_DEFAULTS.spacingIn, ctx.units), diameter),
    clear: length(given.clear ?? current.clear ?? specLength(REINFORCED_DEFAULTS.clearIn, ctx.units), "rebar clear", ctx.units, "any"),
    cover: length(given.cover ?? current.cover ?? specLength(REINFORCED_DEFAULTS.coverIn, ctx.units), "concrete cover", ctx.units, "any"),
    topDepth,
    extent: String(given.extent ?? current.extent ?? REINFORCED_DEFAULTS.extent).trim(),
    minClear: length(given.minClear ?? current.minClear ?? specLength(REINFORCED_DEFAULTS.minClearIn, ctx.units), "minimum clear", ctx.units, "zero-up"),
    minCover: length(given.minCover ?? current.minCover ?? specLength(REINFORCED_DEFAULTS.minCoverIn, ctx.units), "minimum cover", ctx.units, "zero-up"),
    minTopDepth: length(given.minTopDepth ?? current.minTopDepth ?? specLength(REINFORCED_DEFAULTS.minTopDepthIn, ctx.units), "minimum top depth", ctx.units, "zero-up"),
  });
}

function warningTapeOf(ctx: Context, given: unknown): Raw | undefined {
  if (given === false || given == null) return { shown: false, depth: specLength(WARNING_TAPE_DEFAULT_IN, ctx.units) };
  if (given === true) given = { shown: true };
  if (!isRaw(given)) throw new Refusal("WARNING_TAPE", "Give the warning tape as an object, or true to show it.");
  onlyKeys(given, ["shown", "depth"], "warningTape");
  const current = isRaw(ctx.bank.warningTape) ? ctx.bank.warningTape : {};
  return {
    shown: given.shown === undefined ? true : Boolean(given.shown),
    depth: length(given.depth ?? current.depth ?? specLength(WARNING_TAPE_DEFAULT_IN, ctx.units), "warning tape depth", ctx.units, "zero-up"),
  };
}

function bareGroundsOf(ctx: Context): Raw[] {
  return rawList(ctx.bank.bareGrounds);
}

/** "4/0" as "4/0 AWG", and "120 mm2" as "120 mm²". A plain number is mm² in a metric project. */
function groundSizeName(size: string, set: SizeSet): string {
  const trimmed = size.trim();
  const metric = MM2.exec(trimmed)?.[1] ?? (set === "metric" && /^\d+(\.\d+)?$/.test(trimmed) ? trimmed : null);
  if (metric) return `${metric} mm²`;
  if (/^\d+\/\d+$/.test(trimmed) || /^\d+$/.test(trimmed)) return `${trimmed} AWG`;
  return trimmed;
}

function bareGroundFields(ctx: Context, given: Raw, current: Raw | null): Raw {
  const size = groundSizeName(String(given.size ?? current?.size ?? BARE_GROUND_SIZE[sizeSetOf(ctx.root)]), sizeSetOf(ctx.root));
  const material = (given.material ?? current?.material) === "Al" ? "Al" : "Cu";
  const out: Raw = { ...(current ?? {}), ...given, size, material, bare: true };
  if (given.x != null) out.x = length(given.x, "x", ctx.units, "any");
  if (given.y != null) out.y = length(given.y, "y", ctx.units, "any");
  if (given.outerDiameter != null) out.outerDiameter = length(given.outerDiameter, "ground diameter", ctx.units, "positive");
  else if (current?.outerDiameter == null || given.size != null || given.material != null) {
    const found = library?.ground(size, material, true);
    if (!found) throw new Refusal("GROUND", `The library has no ${material} ${size} wire. Enter its outside diameter.`);
    out.outerDiameter = `${found.odIn} in`;
  }
  return out;
}

function barSpacing(ctx: Context, value: unknown, diameter: unknown): string {
  const spacingM = blank(value) ? null : readLength(value, ctx.units);
  const diameterM = readLength(diameter, ctx.units) ?? 0.625 * 0.0254;
  const minimum = minBarSpacingM(diameterM);
  if (spacingM == null || spacingM < minimum - 1e-9) {
    throw new Refusal("SPACING", `Bar spacing must be at least ${written(minimum, ctx.units)}, and more than the bar diameter.`);
  }
  return length(value, "bar spacing", ctx.units, "positive");
}

function defaultGroundPlace(ctx: Context, diameterM: number): { x: string; y: string } {
  const reinforced = isRaw(ctx.bank.reinforced) && ctx.bank.reinforced.enabled === true;
  const layout = bankLayout(ctx.root, ctx.bankId, reinforced ? "reinforced" : "basic");
  const width = layout?.envelope?.widthM ?? 0.3;
  const height = layout?.envelope?.heightM ?? 0.3;
  // Sit in the top cover, clear of the cage, the conduits and earlier grounds.
  const y = layout?.envelope ? Math.min((layout.edgeM ?? 0.0762) / 2, height * 0.12) : 0.03;
  const taken = [
    ...(layout?.bareGrounds ?? []).map((ground) => ({ xM: ground.xM, yM: ground.yM, r: ground.diameterM / 2 })),
    ...(layout?.conduits ?? []).map((conduit) => ({ xM: conduit.xM, yM: conduit.yM, r: conduit.outerDiameterM / 2 })),
    ...(layout?.bars ?? []).map((bar) => ({ xM: bar.xM, yM: bar.yM, r: bar.diameterM / 2 })),
  ];
  const radius = diameterM / 2;
  const startX = Math.max(radius + 0.02, Math.min(width * 0.12, width / 2));
  const cageTop = layout?.cage?.y0M ?? height * 0.22;
  const yM = Math.min(y, Math.max(radius + 0.01, cageTop - radius - 0.02));
  const step = Math.max(0.045, radius * 6);
  const candidates: { xM: number; yM: number }[] = [];
  for (let i = 0; i < 16; i++) {
    const xM = startX + i * step;
    if (xM + radius > width) break;
    candidates.push({ xM, yM });
  }
  const clearOf = (spot: { xM: number; yM: number }) =>
    spot.xM - radius >= -1e-9 && spot.yM - radius >= -1e-9 && spot.xM + radius <= width + 1e-9 && spot.yM + radius <= height + 1e-9
    && taken.every((item) => Math.hypot(spot.xM - item.xM, spot.yM - item.yM) >= radius + item.r + 0.002);
  const free = candidates.find(clearOf);
  const spot = free ?? { xM: Math.min(width - radius, startX + taken.length * step), yM };
  return {
    x: written(spot.xM - (layout?.shiftXM ?? 0), ctx.units),
    y: written(spot.yM - (layout?.shiftYM ?? 0), ctx.units),
  };
}

function bareGroundAdd(ctx: Context, request: EditorRequest): Write[] {
  const given = request.ground ?? {};
  const fields = bareGroundFields(ctx, given, null);
  const list = bareGroundsOf(ctx);
  const id = newId(list, fields.id, "G", "Ground");
  const diameterM = readLength(fields.outerDiameter, ctx.units) ?? 0.02;
  const place = defaultGroundPlace(ctx, diameterM);
  if (fields.x == null) fields.x = place.x;
  if (fields.y == null) fields.y = place.y;
  return [{ path: `${ctx.path}.bareGrounds[${list.length}]`, value: dropBlank({ ...fields, id }) }];
}

function bareGroundUpdate(ctx: Context, request: EditorRequest): Write[] {
  const list = bareGroundsOf(ctx);
  const index = indexOf(list, request.id, "Ground");
  const fields = bareGroundFields(ctx, request.ground ?? {}, list[index]!);
  if (fields.id !== undefined && fields.id !== list[index]!.id) fields.id = newId(list, fields.id, "G", "Ground");
  return Object.entries(fields).map(([key, value]) => ({ path: `${ctx.path}.bareGrounds[${index}].${key}`, value: value === "" || value === null ? undefined : value }));
}

function bareGroundDelete(ctx: Context, request: EditorRequest): Write[] {
  const list = bareGroundsOf(ctx);
  const index = indexOf(list, request.id, "Ground");
  return [{ path: `${ctx.path}.bareGrounds`, value: list.filter((_, i) => i !== index) }];
}

/** Soil values under both names a project file can use. */
const SOIL_VALUES = [
  { key: "earthRho", alias: "earthRhoKmPerW", source: "earthRhoSource", name: "earth thermal resistivity" },
  { key: "concreteRho", alias: "concreteRhoKmPerW", source: "concreteRhoSource", name: "concrete thermal resistivity" },
  { key: "ambientEarthC", alias: "ambientC", source: "ambientSource", name: "ambient earth temperature" },
] as const;

function soilSet(ctx: Context, request: EditorRequest): Write[] {
  const given = request.soil ?? {};
  onlyKeys(given, [...SOIL_VALUES.flatMap((item) => [item.key, item.source]), "diffusivity"], "soil.set");
  if (Object.keys(given).length === 0) throw new Refusal("SOIL", "Give a soil value to set.");
  const writes: Write[] = [];
  const put = (key: string, value: unknown) => writes.push({ path: `${ctx.path}.${key}`, value });
  for (const item of SOIL_VALUES) {
    const value = given[item.key];
    if (value !== undefined) {
      let next: unknown;
      if (!blank(value) && item.key === "ambientEarthC") {
        next = readTemperature(value);
        if (next == null) throw new Refusal("NUMBER", "Enter the ambient earth temperature in °C.");
      } else if (!blank(value)) next = rho(value, item.name, ctx.units);
      put(item.key, next);
      if (ctx.bank[item.alias] !== undefined) put(item.alias, undefined);
      // The [N4] source and the common one belong to the value they came with, not to one typed over it.
      if (given[item.source] === undefined && /\[N4\]$|^Common Use$/.test(String(ctx.bank[item.source] ?? ""))) put(item.source, undefined);
    }
    if (given[item.source] !== undefined) put(item.source, blank(given[item.source]) ? undefined : String(given[item.source]).trim());
  }
  if (given.diffusivity !== undefined) put("diffusivity", diffusivityOf(ctx, given.diffusivity));
  return writes;
}

/** Gives other banks this bank's soil values, with their sources. A value this bank lacks is left alone. */
function soilCopy(ctx: Context, request: EditorRequest): Write[] {
  const banks = rawBanks(ctx.root);
  const wanted = request.toBankIds;
  const targets = banks.filter((bank) => bank.id !== ctx.bankId && (!wanted || wanted.includes(bank.id)));
  if (targets.length === 0 || (wanted && targets.length !== new Set(wanted).size)) throw new Refusal("BANK", "Give other banks of this project to copy the soil values to.");
  const held = SOIL_VALUES.filter((item) => !blank(ctx.bank[item.key] ?? ctx.bank[item.alias]));
  if (held.length === 0) throw new Refusal("SOIL", "This bank has no soil values to copy.");
  return targets.flatMap((bank) => [
    ...held.flatMap((item) => {
      const key = blank(ctx.bank[item.key]) ? item.alias : item.key;
      const other = key === item.key ? item.alias : item.key;
      const source = ctx.bank[item.source];
      // The offered value keeps its citation in the other bank too.
      const provenance = String(source ?? "").endsWith("[N4]") ? "[N4]" : undefined;
      return [
        { path: `${bank.path}.${key}`, value: ctx.bank[key], provenance },
        ...(bank.bank[other] === undefined ? [] : [{ path: `${bank.path}.${other}`, value: undefined }]),
        ...(source === undefined && bank.bank[item.source] === undefined ? [] : [{ path: `${bank.path}.${item.source}`, value: source }]),
      ];
    }),
    ...(ctx.bank.diffusivity === undefined && bank.bank.diffusivity === undefined ? [] : [{ path: `${bank.path}.diffusivity`, value: structuredClone(ctx.bank.diffusivity) }]),
  ]);
}

function diffusivityOf(ctx: Context, given: unknown): Raw {
  if (!isRaw(given)) throw new Refusal("DIFFUSIVITY", "Give the diffusivity mode: constant or from-rho.");
  onlyKeys(given, ["mode", "alpha"], "diffusivity");
  const mode = given.mode ?? "constant";
  oneOf(mode, ["constant", "from-rho"], "diffusivity mode");
  if (blank(given.alpha)) return { mode };
  if (mode === "from-rho") throw new Refusal("DIFFUSIVITY", "Diffusivity from ρ takes no entered value.");
  const alpha = readDiffusivity(given.alpha, ctx.units);
  if (alpha == null) throw new Refusal("DIFFUSIVITY", "Enter the diffusivity as a number above zero, or with a unit such as '2.79 in2/h' or '0.5 mm2/s'.");
  return { mode, alphaIn2PerHour: Number(alpha.toPrecision(9)) };
}

function envelopeOf(units: "us" | "si", envelope: NonNullable<EditorRequest["envelope"]>): Raw {
  return {
    width: length(envelope.width, "width", units, "positive"),
    height: length(envelope.height, "height", units, "positive"),
    topDepth: length(envelope.topDepth, "top depth", units, "zero-up"),
  };
}

function setArray(ctx: Context, entry: ArrayEntry, topDepth: unknown): Write[] {
  const next = arrayBank({
    ...ctx,
    fields: (given) => conduitFields(ctx, given),
    newId: (taken) => newId(taken, undefined, "D", "Conduit"),
    length: (value, name) => length(value, name, ctx.units, name === "top depth" ? "zero-up" : "positive"),
    written: (meters) => written(meters, ctx.units),
    refuse: (code, message) => {
      throw new Refusal(code, message);
    },
  }, entry, topDepth);
  return ["envelope", "layoutMode", "array", "spacer", "conduits"].map((key) => ({ path: `${ctx.path}.${key}`, value: next[key] }));
}

/** Drops the array and the spacer and keeps every conduit where it is. There is no way back but Undo. */
function convertToFree(ctx: Context): Write[] {
  if (ctx.bank.layoutMode !== "array") throw new Refusal("FREE_LAYOUT", "This bank already has a free layout.");
  return [
    { path: `${ctx.path}.layoutMode`, value: "free" },
    { path: `${ctx.path}.array`, value: undefined },
    { path: `${ctx.path}.spacer`, value: undefined },
    { path: `${ctx.path}.conduits`, value: withoutCell(ctx.conduits) },
  ];
}

function geometrySet(ctx: Context, request: EditorRequest): Write[] {
  if (request.array) return setArray(ctx, request.array, request.envelope?.topDepth);
  const next = request.envelope;
  // Conduits keep their place in the concrete, so an absolute depth would be left behind.
  const moved = next?.topDepth === undefined ? [] : settleDepths(ctx);
  if (!next) throw new Refusal("ENVELOPE", "Give the envelope width, height or top depth.");
  if (!isRaw(ctx.bank.envelope)) return [{ path: `${ctx.path}.envelope`, value: envelopeOf(ctx.units, next) }];
  const writes: Write[] = [];
  if (next.width !== undefined) writes.push({ path: `${ctx.path}.envelope.width`, value: length(next.width, "width", ctx.units, "positive") });
  if (next.height !== undefined) writes.push({ path: `${ctx.path}.envelope.height`, value: length(next.height, "height", ctx.units, "positive") });
  if (next.topDepth !== undefined) writes.push({ path: `${ctx.path}.envelope.topDepth`, value: length(next.topDepth, "top depth", ctx.units, "zero-up") });
  return [...writes, ...moved];
}

/** Replaces each absolute conduit depth by the y it stands for. */
function settleDepths(ctx: Context): Write[] {
  if (!isRaw(ctx.bank.envelope)) return [];
  return (bankLayout(ctx.root, ctx.bankId)?.conduits ?? []).filter((conduit) => ctx.conduits[conduit.index]?.depth != null).flatMap((conduit) => [
    { path: `${ctx.path}.conduits[${conduit.index}].y`, value: written(conduit.yM, ctx.units) },
    { path: `${ctx.path}.conduits[${conduit.index}].depth`, value: undefined },
  ]);
}

/** Sizes the envelope to the default cover. The conduits keep their spacing; the top depth stays as entered. */
function fitCover(ctx: Context): Write[] {
  if (spacerSetup(ctx.root, ctx.bank)) return setArray(ctx, { fitEnvelope: true }, undefined);
  const layout = bankLayout(ctx.root, ctx.bankId);
  if (!layout || layout.conduits.length === 0) throw new Refusal("CONDUITS", "Add a conduit before setting the cover.");
  if (layout.conduits.length !== ctx.conduits.length) throw new Refusal("CONDUITS", "Every conduit needs a position and size before the cover can be set.");
  if (!layout.envelope) throw new Refusal("ENVELOPE", "Enter the envelope width, height and top depth first.");
  const placed = layout.conduits.filter((conduit) => !conduit.beside);
  if (placed.length === 0) throw new Refusal("CONDUITS", "Add a conduit in the concrete before setting the cover.");
  const { left, right, top, bottom } = conduitExtent(placed);
  const dx = COVER_MIN_IN.left * M_PER_IN - left;
  const dy = COVER_MIN_IN.top * M_PER_IN - top;
  const writes: Write[] = [
    { path: `${ctx.path}.envelope.width`, value: written(right - left + (COVER_MIN_IN.left + COVER_MIN_IN.right) * M_PER_IN, ctx.units) },
    { path: `${ctx.path}.envelope.height`, value: written(bottom - top + (COVER_MIN_IN.top + COVER_MIN_IN.bottom) * M_PER_IN, ctx.units) },
  ];
  return [...writes, ...shifted(ctx, layout.conduits, dx, dy)];
}

function shifted(ctx: Context, conduits: LayoutConduit[], dx: number, dy: number): Write[] {
  const writes: Write[] = [];
  for (const conduit of conduits) {
    const at = `${ctx.path}.conduits[${conduit.index}]`;
    if (Math.abs(dx) > 1e-9) writes.push({ path: `${at}.x`, value: written(conduit.xM + dx, ctx.units) });
    if (Math.abs(dy) > 1e-9) {
      writes.push({ path: `${at}.y`, value: written(conduit.yM + dy, ctx.units) });
      const depth = readLength(ctx.conduits[conduit.index]!.depth, ctx.units);
      if (depth != null) writes.push({ path: `${at}.depth`, value: written(depth + dy, ctx.units) });
    }
  }
  return writes;
}

/**
 * Moves the conduits together to the middle of the envelope, which keeps its
 * size. On vendor spacers the height comes from the spacer base, so they are
 * centered left to right and stand on the bottom. Conduits beside the concrete stay.
 */
function centerConduits(ctx: Context): Write[] {
  const layout = bankLayout(ctx.root, ctx.bankId);
  if (!layout?.envelope) throw new Refusal("ENVELOPE", "Enter the envelope width, height and top depth first.");
  const placed = layout.conduits.filter((conduit) => !conduit.beside);
  if (placed.length === 0) throw new Refusal("CONDUITS", "Add a conduit in the concrete before centering.");
  if (layout.conduits.length !== ctx.conduits.length) throw new Refusal("CONDUITS", "Every conduit needs a position and size before they can be centered.");
  if (spacerSetup(ctx.root, ctx.bank)) {
    const writes = setArray(ctx, {}, undefined);
    const next = rawList(writes.find((write) => write.path === `${ctx.path}.conduits`)?.value);
    const off = placed.some((conduit) => {
      const to = next.find((item) => item.id === conduit.id);
      return to != null && Math.hypot(readLength(to.x, ctx.units)! - conduit.xM, readLength(to.y, ctx.units)! - conduit.yM) > CENTERED_M;
    });
    if (off) return writes;
  } else {
    const { dxM, dyM } = centerShift(layout.envelope, placed);
    if (Math.hypot(dxM, dyM) > CENTERED_M) return shifted(ctx, placed, dxM, dyM);
  }
  throw new Refusal("NO_CHANGE", "The conduits are already centered.");
}

// ---- conduits

const PURPOSE_LIMIT = 24;

function conduitFields(ctx: Context, given: Raw): Raw {
  const out: Raw = { ...given };
  for (const key of ["x", "y", "depth"]) if (given[key] != null) out[key] = length(given[key], key, ctx.units, "any");
  for (const key of ["innerDiameter", "outerDiameter", "wallThickness"]) if (given[key] != null) out[key] = length(given[key], key, ctx.units, "positive");
  if (typeof given.typeId === "string" && given.typeId) {
    const type = findConduitType(given.typeId, allConduitTypes(ctx.root));
    if (!type) throw new Refusal("CONDUIT_TYPE", `There is no conduit type '${given.typeId}'.`);
    Object.assign(out, {
      outerDiameter: `${type.odIn} in`,
      innerDiameter: `${Number((type.odIn - 2 * type.wallIn).toFixed(4))} in`,
      wallThickness: `${type.wallIn} in`,
      metallic: type.metallic,
      magnetic: type.magnetic,
    });
  }
  if (given.purpose !== undefined) {
    const purpose = blank(given.purpose) ? undefined : String(given.purpose).trim();
    if (purpose && purpose.length > PURPOSE_LIMIT) throw new Refusal("PURPOSE", `Keep what the conduit is for to ${PURPOSE_LIMIT} characters, so it fits on the drawing.`);
    out.purpose = purpose;
  }
  if (given.directBuried === true) Object.assign(out, { directBuried: true, metallic: false, typeId: undefined, innerDiameter: undefined, outerDiameter: undefined, wallThickness: undefined, magnetic: undefined, wallRho: undefined });
  else if (given.directBuried === false || given.typeId || given.innerDiameter != null) out.directBuried = undefined;
  if (given.beside !== undefined) out.beside = given.beside === true ? true : undefined;
  // A cleared value goes back to the built-in one of the material, where it has one.
  if (given.wallRho === "") out.wallRho = undefined;
  else if (given.wallRho != null) out.wallRho = rho(given.wallRho, "duct wall thermal resistivity", ctx.units);
  checkComment(out);
  return out;
}

/** A conduit kept beside the concrete must be wholly outside it. */
function checkBeside(ctx: Context, conduit: Raw): void {
  if (isInEarth(ctx.bank)) return;
  const layout = bankLayout(ctx.root, ctx.bankId);
  const xM = readLength(conduit.x, ctx.units);
  const yM = readLength(conduit.y, ctx.units);
  if (!layout?.envelope || xM == null || yM == null) return;
  const size = conduit.directBuried === true ? 0 : conduitSize(conduit, ctx.units)?.outerDiameterM ?? 0;
  if (!outsideConcrete(layout.envelope, { id: "", xM, yM, outerDiameterM: size })) {
    throw new Refusal("BESIDE", `This place is in the concrete. x runs from the left face, so use an x below 0 or above ${written(layout.envelope.widthM, ctx.units)}, or a y below the bottom at ${written(layout.envelope.heightM, ctx.units)}.`);
  }
}

function conduitAdd(ctx: Context, request: EditorRequest): Write[] {
  const given = request.conduit ?? {};
  if (given.beside !== true && spacerSetup(ctx.root, ctx.bank)) throw new Refusal("SPACER_POSITION", "A vendor spacer sets the positions. Add a row or column to the array, change to custom spacing, or place the conduit beside the concrete.");
  const fields = conduitFields(ctx, given);
  const id = newId(ctx.conduits, fields.id, "D", "Conduit");
  if (fields.x == null || fields.y == null) throw new Refusal("CONDUIT", "Give the conduit center: x from the left face and y down from the top face.");
  const conduit: Raw = { ...fields, id };
  if (conduit.beside === true) checkBeside(ctx, conduit);
  if (conduit.directBuried !== true && !conduitSize(conduit, ctx.units)) throw new Refusal("CONDUIT_SIZE", "Choose a conduit type and size, or enter an inside and outside diameter.");
  if (typeof conduit.metallic !== "boolean") throw new Refusal("CONDUIT", "Say whether the conduit is metallic.");
  return [{ path: `${ctx.path}.conduits[${ctx.conduits.length}]`, value: dropBlank(conduit) }];
}

function conduitUpdate(ctx: Context, request: EditorRequest): Write[] {
  const index = indexOf(ctx.conduits, request.id, "Conduit");
  const at = `${ctx.path}.conduits[${index}]`;
  const current = ctx.conduits[index]!;
  const fields = conduitFields(ctx, request.conduit ?? {});
  const writes: Write[] = [];
  if (current.beside !== true && spacerSetup(ctx.root, ctx.bank) && ["x", "y", "depth"].some((key) => fields[key] !== undefined)) {
    if (!request.toCustom) throw new Refusal("SPACER_POSITION", "A vendor spacer sets this position, so it cannot be typed. Change to custom spacing first.");
    writes.push({ path: `${ctx.path}.spacer`, value: { vendor: CUSTOM_SPACER } });
  }
  // A new y in the concrete replaces an absolute depth.
  if (fields.y != null && fields.depth === undefined && current.depth != null && isRaw(ctx.bank.envelope)) fields.depth = undefined;
  // Entered diameters replace a built-in type, so the type name must not stay behind.
  const resized = ["innerDiameter", "outerDiameter", "wallThickness", "metallic", "magnetic"].some((key) => request.conduit?.[key] !== undefined);
  if (resized && !request.conduit?.typeId && current.typeId != null) fields.typeId = undefined;
  if (fields.typeId) {
    // The old wall value belongs to the old material.
    const types = allConduitTypes(ctx.root);
    const family = (id: unknown) => {
      const type = findConduitType(String(id ?? ""), types);
      return type ? `${type.material}|${type.materialLabel}` : null;
    };
    const before = family(current.typeId);
    if (before !== family(fields.typeId) && request.conduit?.wallRho === undefined) fields.wallRho = undefined;
  }
  if (fields.id !== undefined && fields.id !== current.id) {
    const id = newId(ctx.conduits, fields.id, "D", "Conduit");
    fields.id = id;
    ctx.circuits.forEach((circuit, i) => {
      if (circuit.conduitId === current.id) writes.push({ path: `${ctx.path}.circuits[${i}].conduitId`, value: id });
      rawList(circuit.grounds).forEach((ground, k) => {
        if (ground.conduitId === current.id) writes.push({ path: `${ctx.path}.circuits[${i}].grounds[${k}].conduitId`, value: id });
      });
      if (isRaw(circuit.neutral) && circuit.neutral.conduitId === current.id) writes.push({ path: `${ctx.path}.circuits[${i}].neutral.conduitId`, value: id });
      rawList(circuit.placements).forEach((place, k) => {
        if (place.conduitId === current.id) writes.push({ path: `${ctx.path}.circuits[${i}].placements[${k}].conduitId`, value: id });
      });
    });
  }
  const next = { ...current, ...fields };
  if (next.beside === true) checkBeside(ctx, next);
  if (next.directBuried !== true && !conduitSize(next, ctx.units)) throw new Refusal("CONDUIT_SIZE", "The outside diameter must be larger than the inside diameter.");
  return [...Object.entries(fields).map(([key, value]) => ({ path: `${at}.${key}`, value: value === "" || value === null ? undefined : value })), ...writes];
}

function conduitDelete(ctx: Context, request: EditorRequest): Write[] {
  const index = indexOf(ctx.conduits, request.id, "Conduit");
  const inside = ctx.circuits.filter((circuit) => circuitConduits(circuit, ctx.conduits).includes(request.id!));
  if (inside.length > 0 && !request.withCircuits) {
    throw new Refusal("CONDUIT_IN_USE", `Conduit ${request.id} holds ${inside.map((item) => String(item.id)).join(", ")}. Move or remove the circuits first, or delete them with the conduit.`);
  }
  const writes: Write[] = [{ path: `${ctx.path}.conduits`, value: ctx.conduits.filter((_, i) => i !== index) }];
  const cell = cellOf(ctx.conduits[index]!);
  if (cell && isRaw(ctx.bank.array)) {
    // The position stays in the array as a blank one.
    writes.push({ path: `${ctx.path}.array.blank`, value: [...(Array.isArray(ctx.bank.array.blank) ? ctx.bank.array.blank : []), `${cell.row + 1},${cell.column + 1}`] });
  }
  if (inside.length > 0) writes.push({ path: `${ctx.path}.circuits`, value: ctx.circuits.filter((circuit) => !inside.includes(circuit)) });
  return writes;
}

// ---- built-in data and standards values

function libraryRowsUpdate(root: Raw, request: EditorRequest): Write[] {
  const writes = libraryUpdateWrites(root, library, request.ids);
  if (writes.length === 0) throw new Refusal("NO_CHANGE", "No built-in row used here has changed since this file was saved.");
  return writes;
}

function standardsLoad(_root: Raw, request: EditorRequest): Write[] {
  const read = readOverride(request.dataset);
  if (!read.ok) throw new Refusal("STANDARDS", read.message);
  return [{ path: "standardsOverride", value: { fileType: STANDARDS_FILE_TYPE, ...read.value } }];
}

function standardsClear(root: Raw): Write[] {
  if (root.standardsOverride == null) throw new Refusal("STANDARDS", "No standards dataset is in use.");
  return [{ path: "standardsOverride", value: undefined }];
}

// ---- project library rows

type LibraryKind = "conduitTypes" | "spacers";

const ROW_FIELDS: Record<LibraryKind, { text: string[]; positive: string[]; flags: string[] }> = {
  conduitTypes: { text: ["id", "materialLabel", "tradeSize", "source"], positive: ["odIn", "wallIn"], flags: ["metallic", "magnetic"] },
  spacers: {
    text: ["id", "vendor", "series", "partBase", "partIntermediate", "tradeSize", "source", "notes"],
    positive: ["odIn", "separationIn", "catalogPitchH", "catalogPitchV", "baseToCentreIn"],
    flags: [],
  },
};

function libraryFields(kind: LibraryKind, given: Raw): Raw {
  const rule = ROW_FIELDS[kind];
  onlyKeys(given, [...rule.text, ...rule.positive, ...rule.flags], "The row");
  const out: Raw = {};
  for (const [key, value] of Object.entries(given)) {
    if (rule.flags.includes(key)) {
      if (typeof value !== "boolean") throw new Refusal("ROW", `${key} must be true or false.`);
      out[key] = value;
    } else if (rule.text.includes(key)) out[key] = String(value ?? "").trim();
    else if (blank(value)) out[key] = undefined;
    else {
      const meters = readLength(typeof value === "number" ? `${value} in` : value, "us");
      if (meters == null || !(meters > 0)) throw new Refusal("ROW", `${key} must be a number above zero, in inches.`);
      out[key] = Number((meters * IN_PER_M).toFixed(4));
    }
  }
  return out;
}

function checkLibraryRow(kind: LibraryKind, row: Raw): void {
  if (blank(row.id)) throw new Refusal("ROW", "The row needs an id.");
  if (row.odIn == null) throw new Refusal("ROW", "Enter the conduit outside diameter.");
  if (kind === "spacers" && row.separationIn == null) throw new Refusal("ROW", "Enter the separation the spacer holds.");
  if (kind === "conduitTypes") {
    if (row.wallIn == null) throw new Refusal("ROW", "Enter the wall thickness.");
    if (Number(row.wallIn) * 2 >= Number(row.odIn)) throw new Refusal("ROW", "The wall is too thick for the outside diameter.");
  }
}

/** Adds a project row: a copy of any library row, a new one, or a copy with changes. */
function libraryAdd(root: Raw, request: EditorRequest, kind: LibraryKind): Write[] {
  const all: { id: string }[] = kind === "spacers" ? allSpacers(root) : allConduitTypes(root);
  const taken = new Set(all.map((row) => row.id.toLowerCase()));
  let start: Raw = {};
  if (request.copyOf) {
    const from = all.find((row) => row.id === request.copyOf) as Raw | undefined;
    if (!from) throw new Refusal("ROW", `There is no library row '${request.copyOf}'.`);
    const rule = ROW_FIELDS[kind];
    const keep = [...rule.text, ...rule.positive, ...rule.flags].filter((key) => key !== "notes" && from[key] != null);
    start = Object.fromEntries(keep.map((key) => [key, from[key]]));
    let n = 1;
    while (taken.has(`${request.copyOf}-copy${n > 1 ? n : ""}`.toLowerCase())) n += 1;
    start.id = `${request.copyOf}-copy${n > 1 ? n : ""}`;
  }
  const given = libraryFields(kind, request.row ?? {});
  const row: Raw = { ...start, ...given };
  if (kind === "spacers" && row.odIn == null) row.odIn = tradeSizeOd(String(row.tradeSize ?? "")) ?? undefined;
  if (request.copyOf && differs(start, given)) row.source = given.source ?? "";
  checkLibraryRow(kind, row);
  if (taken.has(String(row.id).toLowerCase())) throw new Refusal("ROW", `A library row '${String(row.id)}' already exists.`);
  return [{ path: `library.${kind}[${projectRows(root, kind).length}]`, value: dropBlank(row) }];
}

/** Every usable row of a CSV file in one step. */
function conduitTypesImport(root: Raw, request: EditorRequest): Write[] {
  const read = readConduitCsv(String(request.csv));
  if (read.rows.length === 0) throw new Refusal("CSV", csvProblem(read.issues));
  const next = [...projectRows(root, "conduitTypes")];
  const same = (a: unknown, b: unknown) => String(a ?? "").toLowerCase() === String(b).toLowerCase();
  for (const row of read.rows) {
    if (CONDUIT_TYPES.some((type) => same(type.id, row.id))) throw new Refusal("TYPE_ID", `'${String(row.id)}' is a built-in row. Give the project row another type_id.`);
    const at = next.findIndex((item) => same(item.id, row.id));
    if (at >= 0 && !request.replace) throw new Refusal("TYPE_ID", `'${String(row.id)}' is already in the project. Choose to replace it, or give the row another type_id.`);
    next.splice(at < 0 ? next.length : at, at < 0 ? 0 : 1, dropBlank(at < 0 ? row : { ...row, id: next[at]!.id }));
  }
  return [{ path: "library.conduitTypes", value: next }];
}

/** The citation covers the catalog values, so a changed value drops it. */
function differs(before: Raw, given: Raw): boolean {
  return Object.entries(given).some(([key, value]) => !["id", "source", "notes"].includes(key) && value !== before[key]);
}

function libraryUpdate(root: Raw, request: EditorRequest, kind: LibraryKind): Write[] {
  const rows = projectRows(root, kind);
  const index = rows.findIndex((row) => row.id === request.id);
  if (index < 0) throw new Refusal("ROW", `Project row ${String(request.id)} was not found. Built-in rows are read-only; copy one first.`);
  const given = libraryFields(kind, request.row ?? {});
  if (given.id !== undefined && given.id !== request.id) throw new Refusal("ROW", "The id of a row does not change. Copy the row under a new id.");
  const next: Raw = { ...rows[index]!, ...given };
  if (kind === "spacers" && given.tradeSize !== undefined && given.odIn === undefined) {
    const od = tradeSizeOd(String(given.tradeSize));
    if (od != null) next.odIn = od;
  }
  if (differs(rows[index]!, given) && given.source === undefined) next.source = undefined;
  checkLibraryRow(kind, next);
  return [{ path: `library.${kind}[${index}]`, value: dropBlank(next) }];
}

// ---- project cable rows

function cableCells(given: Raw): VendorRow {
  const names = new Set(VENDOR_COLUMNS.flatMap((column) => [column.name, metricName(column)]));
  const out: VendorRow = {};
  for (const [key, value] of Object.entries(given)) {
    if (!names.has(key)) throw new Refusal("COLUMN", `'${key}' is not a cable column.`);
    out[key] = value == null ? "" : String(value);
  }
  return out;
}

/** Sets the cells of a row. A column is kept in one unit, so the other unit's cell goes. */
function mergeCells(row: VendorRow, cells: VendorRow): VendorRow {
  const out = { ...row };
  for (const [key, value] of Object.entries(cells)) {
    const column = VENDOR_COLUMNS.find((item) => item.name === key || metricName(item) === key)!;
    delete out[column.name];
    delete out[metricName(column)];
    if (value.trim() !== "") out[key] = value;
  }
  return out;
}

/** The file never holds a status the rules do not allow. */
function settled(row: VendorRow): VendorRow {
  return { ...row, status: checkVendorRow(row).status };
}

/** Why nothing was read. A long file repeats itself, so only the first lines are named. */
function csvProblem(issues: CellIssue[]): string {
  const named = issues.slice(0, 3).map((issue) => `Line ${issue.line}${issue.column ? `, ${issue.column}` : ""}: ${issue.message}`);
  return [...named, ...(issues.length > 3 ? [`${issues.length - 3} more.`] : [])].join(" ");
}

function cableAdd(root: Raw, request: EditorRequest): Write[] {
  const rows = projectCables(root);
  const builtIn = (id: string) => library?.row(id) != null;
  let incoming: VendorRow[];
  if (request.csv != null) {
    const read = readVendorCsv(String(request.csv));
    if (read.rows.length === 0) throw new Refusal("CSV", csvProblem(read.issues));
    incoming = read.rows;
  } else {
    let start: VendorRow = { status: "draft" };
    if (request.copyOf) {
      const own = rows.find((row) => row.type_id === request.copyOf);
      const from = library?.row(request.copyOf);
      if (!own && !from) throw new Refusal("CABLE", `There is no cable '${request.copyOf}' in the library.`);
      let id = `${request.copyOf}-copy`;
      for (let n = 2; rows.some((row) => row.type_id?.toLowerCase() === id.toLowerCase()); n++) id = `${request.copyOf}-copy${n}`;
      const { checked_by: _checked, ...copied } = own ?? vendorRowFrom(from!, id);
      start = { ...copied, type_id: id, status: "draft" };
    }
    incoming = [mergeCells(start, cableCells(request.row ?? {}))];
  }
  const next = [...rows];
  for (const row of incoming) {
    const id = cellText(row, VENDOR_COLUMNS[0]!).trim();
    if (!id) throw new Refusal("TYPE_ID", "A cable row needs a type_id.");
    if (builtIn(id)) throw new Refusal("TYPE_ID", `'${id}' is a built-in row. Give the project row another type_id.`);
    const at = next.findIndex((item) => item.type_id?.toLowerCase() === id.toLowerCase());
    if (at >= 0 && !request.replace) throw new Refusal("TYPE_ID", `'${id}' is already in the project. Choose to replace it, or give the row another type_id.`);
    next.splice(at < 0 ? next.length : at, at < 0 ? 0 : 1, settled({ ...row, type_id: id }));
  }
  return [{ path: "library.cables", value: next }];
}

function cableUpdate(root: Raw, request: EditorRequest): Write[] {
  const rows = projectCables(root);
  const index = rows.findIndex((row) => row.type_id === request.id);
  if (index < 0) throw new Refusal("CABLE", `Project cable ${String(request.id)} was not found. Built-in rows are read-only; copy one first.`);
  const cells = cableCells(request.row ?? {});
  if (cells.type_id !== undefined && cells.type_id !== request.id) throw new Refusal("TYPE_ID", "The type_id of a row does not change. Copy the row under a new type_id.");
  const next = mergeCells(rows[index]!, cells);
  // A second check covers the values that were there, so a changed value needs it again.
  const values = Object.keys(cells).filter((key) => !["status", "checked_by", "notes", "source_url"].includes(key) && cells[key] !== (rows[index]![key] ?? ""));
  if (values.length > 0) {
    if (cells.checked_by === undefined) delete next.checked_by;
    if (cells.status === undefined && next.status === "approved") next.status = "draft";
  }
  if (cells.status === "approved") {
    const check = checkVendorRow(next);
    if (check.status !== "approved") {
      const why = check.errors[0] ?? check.notes.find((item) => item.message.endsWith("draft."));
      throw new Refusal("NOT_APPROVED", `This row cannot be approved yet. ${why ? `${why.column}: ${why.message}` : ""}`.trim());
    }
  }
  return [{ path: `library.cables[${index}]`, value: settled(next) }];
}

// ---- circuits

const BONDINGS = ["none", "both-ends", "single-point", "cross-bonded"];
const ROLES = ["solve-for", "fixed-current", "fixed-temperature"];
const ARRANGEMENTS = ["equilateral", "cradled", "flat"];

function circuitFields(ctx: Context, given: Raw): Raw {
  const out: Raw = { ...given };
  oneOf(given.bonding, BONDINGS, "bonding");
  oneOf(given.role, ROLES, "role");
  oneOf(given.arrangement, ARRANGEMENTS, "arrangement");
  if (!blank(given.runLength)) out.runLength = length(given.runLength, "run length", ctx.units, "positive", "run");
  if (!blank(given.sets)) {
    const sets = readNumber(given.sets);
    if (sets == null || !Number.isInteger(sets) || sets < 1) throw new Refusal("SETS", "Sets per phase must be a whole number of 1 or more.");
    out.sets = sets;
  }
  if (!blank(given.currentA)) out.currentA = atLeastZero(String(given.currentA).replace(/\s*(?:A|amps?)$/i, ""), "load current");
  if (!blank(given.requiredA)) out.requiredA = aboveZero(String(given.requiredA).replace(/\s*(?:A|amps?)$/i, ""), "feeder amps");
  if (!blank(given.temperatureC)) {
    const value = readTemperature(given.temperatureC);
    if (value == null) throw new Refusal("NUMBER", "The conductor temperature is not a number.");
    out.temperatureC = value;
  }
  if (!blank(given.loadFactor)) {
    const value = readLoadFactor(given.loadFactor);
    if (value == null) throw new Refusal("LOAD_FACTOR", "Enter the load factor as a fraction from 0 to 1, or a percent such as 75%.");
    out.loadFactor = value;
  }
  for (const key of ["lossFactor", "minorSectionImbalance"]) {
    if (blank(given[key])) continue;
    const value = atLeastZero(given[key], key === "lossFactor" ? "loss factor" : "minor-section imbalance");
    if (value > 1) throw new Refusal("NUMBER", `The ${key === "lossFactor" ? "loss factor" : "minor-section imbalance"} must be from 0 to 1.`);
    out[key] = value;
  }
  if (isRaw(given.neutral)) {
    const neutral: Raw = { ...given.neutral };
    if (!blank(neutral.currentFraction)) {
      const given = String(neutral.currentFraction).trim();
      const value = atLeastZero(given.replace(/\s*%$/, ""), "neutral current");
      neutral.currentFraction = given.endsWith("%") ? Number((value / 100).toPrecision(10)) : value;
    }
    if (!blank(neutral.currentA)) neutral.currentA = atLeastZero(String(neutral.currentA).replace(/\s*(?:A|amps?)$/i, ""), "neutral current");
    if (neutral.outerDiameter != null) neutral.outerDiameter = length(neutral.outerDiameter, "neutral diameter", ctx.units, "positive");
    if (neutral.cableRow !== undefined) {
      const row = neutral.cableRow;
      delete neutral.cableRow;
      delete neutral.cable;
      if (isRaw(row)) {
        const entry = { ...row, id: String(row.id ?? "") } as { id: string } & CableEntry;
        if (!blank(entry.insulationRho)) entry.insulationRho = rho(entry.insulationRho, "insulation thermal resistivity", ctx.units);
        if (!blank(entry.jacketRho)) entry.jacketRho = rho(entry.jacketRho, "jacket thermal resistivity", ctx.units);
        const built = library?.cable(entry.id, entry, ctx.root);
        if (!built) throw new Refusal("NO_LIBRARY", "The cable library is not loaded in this host.");
        if (!built.ok) throw new Refusal("CABLE", built.message);
        if (built.value.construction !== "1/C" || built.value.shielded) throw new Refusal("CABLE", "The neutral must be a single conductor with no shield.");
        neutral.cable = built.value.cable;
      }
    }
    out.neutral = neutral;
  }
  if (given.grounds != null) out.grounds = rawList(given.grounds).map((ground) => groundOf(ctx, ground));
  checkComment(out);
  return out;
}

/** Grounds carry 0 A. The diameter comes from the entry, or from the L1 library row of that size and metal. */
function groundOf(ctx: Context, ground: Raw): Raw {
  const count = readNumber(ground.count ?? 1);
  if (count == null || !Number.isInteger(count) || count < 1) throw new Refusal("GROUND", "The number of grounds must be a whole number of 1 or more.");
  const size = String(ground.size ?? "").trim();
  if (!size) throw new Refusal("GROUND", "Choose a ground size.");
  const material = ground.material === "Al" ? "Al" : "Cu";
  const bare = ground.bare !== false;
  const out: Raw = { ...ground, count, size, material, bare };
  if (ground.outerDiameter != null) out.outerDiameter = length(ground.outerDiameter, "ground diameter", ctx.units, "positive");
  else {
    const found = library?.ground(size, material, bare);
    if (!found) throw new Refusal("GROUND", `The library has no ${material} ${size} wire. Enter its outside diameter.`);
    out.outerDiameter = `${found.odIn} in`;
  }
  return out;
}

function shieldedCable(cable: unknown): boolean {
  return isRaw(cable) && (isRaw(cable.shield) || isRaw(cable.metallicLayer));
}

function withCable(ctx: Context, request: EditorRequest, fields: Raw, current: Raw | null): void {
  if (request.cableRow) {
    if (!library) throw new Refusal("NO_LIBRARY", "The cable library is not loaded in this host.");
    const { nominal, ...entry } = request.cableRow;
    if (nominal && !library.nominal.has(entry.id)) throw new Refusal("CABLE", `${entry.id} is not a nominal cable. Add it as an exact cable.`);
    if (!blank(entry.insulationRho)) entry.insulationRho = rho(entry.insulationRho, "insulation thermal resistivity", ctx.units);
    if (!blank(entry.jacketRho)) entry.jacketRho = rho(entry.jacketRho, "jacket thermal resistivity", ctx.units);
    if (!blank(entry.shieldRdc20)) entry.shieldRdc20 = resistance(entry.shieldRdc20, ctx.units);
    const built = library.cable(entry.id, entry, ctx.root);
    if (!built.ok) throw new Refusal("CABLE", built.message);
    fields.cable = nominal ? { ...built.value.cable, nominal: true } : built.value.cable;
    fields.construction = built.value.construction;
    fields.overallDiameter = built.value.overallDiameter ?? undefined;
    if (isMulticore(built.value)) {
      const kind = built.value.construction;
      fields.arrangement = undefined;
      // A shielded 3/C cable is always three-phase. The return neutral of a single-phase circuit goes with the old cable.
      if (current && built.value.shielded && fields.phases === undefined && phaseCountOf(current) !== 3) {
        fields.phases = 3;
        if (phaseCountOf(current) === 1 && fields.neutral === undefined) fields.neutral = null;
      }
      // A neutral is now a conductor of this cable, or has no place in it. What it was made of goes with the old cable.
      if (current && isRaw(current.neutral) && fields.neutral === undefined) {
        const { currentCarrying, currentFraction, currentA } = current.neutral;
        const kept = Object.fromEntries(Object.entries({ currentCarrying, currentFraction, currentA }).filter(([, value]) => value != null));
        fields.neutral = phaseCountOf({ phases: fields.phases ?? current.phases }) < coreCount(built.value) && currentCarrying === true ? kept : null;
      }
      if ((readNumber(fields.sets ?? current?.sets) ?? 1) > 1) throw new Refusal("SETS", `Enter parallel ${kind} cables as separate circuits.`);
      if (Array.isArray(current?.placements)) throw new Refusal("SPLIT_MULTICONDUCTOR", `This circuit is split across conduits. A ${kind} cable cannot be split.`);
    }
  }
  const cable = fields.cable ?? current?.cable;
  const shielded = shieldedCable(cable);
  if ((fields.construction ?? current?.construction) === "3/C" && shielded && fields.phases != null && Number(fields.phases) !== 3) {
    throw new Refusal("PHASES", "A shielded 3/C cable is calculated as three-phase only.");
  }
  // Core spec section 5: the default returns when the cable changes between shielded and unshielded.
  const changed = fields.cable !== undefined && (!current || shieldedCable(current.cable) !== shielded);
  if (fields.bonding === undefined && changed) fields.bonding = shielded ? "single-point" : "none";
  const bonding = fields.bonding ?? current?.bonding ?? "none";
  if (!shielded && bonding !== "none") throw new Refusal("BONDING", "This cable has no metallic shield, so its bonding stays at none.");
}

/** Resistivities and shield resistance, which most sheets leave out. They have no library value to go back to. */
const SHEET_GAPS = ["insulationRho", "jacketRho", "shieldRdc20"];

/** Single cable values, typed over the library row or taken from it again. The rest of the cable stays as it is. */
function cableValueWrites(ctx: Context, request: EditorRequest, current: Raw, at: string): Write[] {
  const given = request.cableValues ?? {};
  const reset = request.resetCable ?? [];
  if (Object.keys(given).length === 0 && reset.length === 0) return [];
  const known = CABLE_VALUES.map((item) => item.key);
  onlyKeys(given, [...known, ...SHEET_GAPS], "cableValues");
  onlyKeys(Object.fromEntries(reset.map((key) => [key, null])), known, "The cable");
  if (!isRaw(current.cable)) throw new Refusal("CABLE", "This circuit has no cable yet.");
  const writes: Write[] = [];
  const next: Raw = { ...current.cable };
  const put = (key: string, value: unknown, provenance: string) => {
    next[key] = value;
    writes.push({ path: `${at}.${key}`, value, provenance });
  };
  const lib = library;
  const row = lib ? libraryCable(current.cable, (rowId, entry) => lib.cable(rowId, entry, ctx.root)) : null;
  // A cable from an older file has none of the values behind dielectric loss. One of them alone would count no loss.
  if ([...Object.keys(given).filter((key) => !blank(given[key])), ...reset].some((key) => key === "permittivity" || key === "insulationLossFactor") && next.dielectricOuterDiameter == null && row?.dielectricOuterDiameter != null) {
    for (const key of ["ratedKv", ...DIELECTRIC]) put(key, row[key], "library");
  }
  for (const [key, value] of Object.entries(given)) {
    if (value === undefined) continue;
    if (SHEET_GAPS.includes(key)) {
      if (blank(value) && key !== "jacketRho") throw new Refusal("CABLE", key === "insulationRho" ? "Enter the insulation thermal resistivity." : "Enter the DC resistance of the metallic shield at 20 °C.");
      if (key === "shieldRdc20") {
        const layer = ["shield", "metallicLayer"].find((name) => isRaw((current.cable as Raw)[name]));
        if (!layer) throw new Refusal("SHIELD", "This cable has no metallic shield.");
        writes.push({ path: `${at}.${layer}.rdc20`, value: resistance(value, ctx.units) });
      } else writes.push({ path: `${at}.${key}`, value: blank(value) ? undefined : rho(value, key === "insulationRho" ? "insulation thermal resistivity" : "jacket thermal resistivity", ctx.units) });
      continue;
    }
    const item = CABLE_VALUES.find((entry) => entry.key === key)!;
    if (blank(value) && key === "tempEmergC") {
      put(key, undefined, "user");
      put("tempEmergSource", undefined, "user");
      continue;
    }
    if (item.kind === "resistance") put(key, resistance(value, ctx.units, "conductor"), "user");
    else if (item.kind === "temperature") {
      const degrees = readTemperature(value);
      if (degrees == null) throw new Refusal("NUMBER", `The ${item.label.toLowerCase()} is not a number.`);
      put(key, degrees, "user");
      if (key === "tempEmergC") put("tempEmergSource", "user", "user");
    } else if (item.kind === "number") {
      const number = readNumber(value);
      if (number == null || number < (key === "permittivity" ? 1 : 0) || (key === "insulationLossFactor" && number >= 1)) throw new Refusal("NUMBER", key === "permittivity" ? "The permittivity must be a number of 1 or more." : "The loss factor must be a number from 0 up to 1, such as 0.02.");
      if (next.dielectricOuterDiameter == null) throw new Refusal("CABLE", "Dielectric loss is counted for shielded library cable only.");
      put(key, number, "user");
      put(`${key}Source`, "user", "user");
    } else put(key, length(value, item.label.toLowerCase(), ctx.units, key === "jacketThickness" ? "zero-up" : "positive"), "user");
  }
  if (reset.length > 0) {
    if (!row) throw new Refusal("CABLE", "This cable has no library row to go back to.");
    for (const key of reset) {
      put(key, row[key], "library");
      if (key === "tempEmergC") put("tempEmergSource", row.tempEmergSource, "library");
      if (key === "permittivity" || key === "insulationLossFactor") put(`${key}Source`, row[`${key}Source`], "library");
    }
  }
  const [core, insulation, outside] = ["conductorDiameter", "insulationOuterDiameter", "jacketOuterDiameter"].map((key) => readLength(next[key], ctx.units));
  if (core != null && insulation != null && insulation < core) throw new Refusal("CABLE", "The diameter over insulation is smaller than the conductor.");
  if (outside != null && insulation != null && outside < insulation) throw new Refusal("CABLE", "The overall diameter is smaller than the diameter over insulation.");
  return writes;
}

function circuitAdd(ctx: Context, request: EditorRequest): Write[] {
  const fields = circuitFields(ctx, request.circuit ?? {});
  const id = newId(ctx.circuits, fields.id, "C", "Circuit");
  const conduitId = request.conduitId ?? fields.conduitId;
  indexOf(ctx.conduits, conduitId, "Conduit");
  if (!request.cableRow && !isRaw(fields.cable)) throw new Refusal("CABLE", "Choose a cable.");
  withCable(ctx, request, fields, null);
  const circuit = { role: "solve-for", loadFactor: 1, phases: 3, ...fields, id, conduitId };
  checkPlaces(ctx, circuit);
  return [{ path: `${ctx.path}.circuits[${ctx.circuits.length}]`, value: dropBlank(circuit) }];
}

/**
 * The same circuit again in other conduits: cable, load, neutral and grounds.
 * A circuit in several conduits takes as many for each copy, in the same order.
 * The comment stays with the first.
 */
function circuitCopy(ctx: Context, request: EditorRequest): Write[] {
  const source = ctx.circuits[indexOf(ctx.circuits, request.id, "Circuit")]!;
  const to = request.conduitIds ?? [];
  if (to.length === 0) throw new Refusal("CONDUIT", "Choose a conduit for the copy.");
  if (rawList(source.placements).some((place) => place.x != null || place.y != null || place.depth != null)) throw new Refusal("CIRCUIT", `Circuit ${String(source.id)} is buried without conduit, so it cannot be copied to a conduit.`);
  for (const conduitId of to) indexOf(ctx.conduits, conduitId, "Conduit");
  const places = circuitPlaces(source);
  const used = [...new Set(places.map((place) => place.conduitId))];
  if (to.length % used.length !== 0 || new Set(to).size !== to.length) throw new Refusal("CONDUIT", `Circuit ${String(source.id)} is in ${used.length} conduits, so each copy needs ${used.length} different conduits.`);
  const list = [...ctx.circuits];
  return Array.from({ length: to.length / used.length }, (_, copy) => {
    const { comment: _comment, ...kept } = structuredClone(source);
    const moved = places.map((place) => ({ ...place, conduitId: to[copy * used.length + used.indexOf(place.conduitId)]! }));
    const next = dropBlank({ ...kept, ...placesToFields(kept, moved), id: newId(list, undefined, "C", "Circuit") });
    checkPlaces(ctx, next);
    list.push(next);
    return { path: `${ctx.path}.circuits[${list.length - 1}]`, value: next };
  });
}

/** Puts one parallel set in each conduit, with its own neutral and grounds. It stays one circuit. */
function circuitSpread(ctx: Context, request: EditorRequest): Write[] {
  const index = indexOf(ctx.circuits, request.id, "Circuit");
  const circuit = ctx.circuits[index]!;
  const sets = setCountOf(circuit);
  if (isMulticore(circuit)) throw new Refusal("SETS", `Enter parallel ${String(circuit.construction)} cables as separate circuits.`);
  if (sets < 2) throw new Refusal("SETS", "This circuit has one set. Enter the sets per phase first.");
  const to = request.conduitIds ?? spreadConduits(circuit, ctx.conduits, ctx.circuits);
  for (const conduitId of to) indexOf(ctx.conduits, conduitId, "Conduit");
  if (to.length !== sets || new Set(to).size !== sets) throw new Refusal("SETS", `Circuit ${String(circuit.id)} has ${sets} sets, so it needs ${sets} different conduits.${request.conduitIds ? "" : ` Only ${to.length} ${to.length === 1 ? "is" : "are"} free.`}`);
  const fields = spreadSets(circuit, to);
  checkPlaces(ctx, { ...circuit, ...fields });
  return Object.entries(fields).map(([key, value]) => ({ path: `${ctx.path}.circuits[${index}].${key}`, value }));
}

function circuitUpdate(ctx: Context, request: EditorRequest): Write[] {
  const index = indexOf(ctx.circuits, request.id, "Circuit");
  const current = ctx.circuits[index]!;
  const fields = circuitFields(ctx, request.circuit ?? {});
  if (fields.id !== undefined && fields.id !== current.id) fields.id = newId(ctx.circuits, fields.id, "C", "Circuit");
  if (fields.conduitId !== undefined && fields.conduitId !== current.conduitId) throw new Refusal("CIRCUIT", "Use circuit.move to change the conduit.");
  if (Number(fields.sets) > 1 && isMulticore(current) && !request.cableRow) throw new Refusal("SETS", `Enter parallel ${String(current.construction)} cables as separate circuits.`);
  if (request.cableRow && (request.cableValues || request.resetCable)) throw new Refusal("CABLE", "Choose a library row or change single values, not both in one command.");
  const role = fields.role ?? current.role ?? "solve-for";
  if (role !== "fixed-temperature") {
    if (!blank(fields.temperatureC)) throw new Refusal("TEMPERATURE_LOAD", "A conductor temperature is only used when the load is Fixed temperature. To rate the circuit at a lower limit, such as 75 °C, set its Limit °C.");
    // Left behind, it would look as if it still counted.
    if (fields.role !== undefined && current.temperatureC !== undefined) fields.temperatureC = null;
  }
  withCable(ctx, request, fields, current);
  const phases = fields.phases != null && Number(fields.phases) !== phaseCountOf(current);
  if (((fields.sets != null && fields.sets !== setCountOf(current)) || phases) && fields.placements === undefined && oneSetEach(current)) {
    // Sets that stand alone keep their conduits. New ones take the empty conduits in order.
    const sets = Number(fields.sets ?? setCountOf(current));
    const next = Object.fromEntries(Object.entries({ ...current, ...fields }).filter(([, value]) => value !== null && value !== ""));
    const to = spreadConduits({ ...current, sets }, ctx.conduits, ctx.circuits);
    if (to.length < sets) {
      const more = sets - to.length;
      throw new Refusal("SETS", `Circuit ${String(current.id)} has one set in each conduit. ${sets} sets need ${sets} conduits, and it has ${to.length} with the empty ones. Add ${more} ${more === 1 ? "conduit" : "conduits"} first.`);
    }
    Object.assign(fields, resizedSets(next, sets, to));
  }
  if (["placements", "sets", "phases", "neutral", "grounds"].some((key) => key in fields)) {
    if (Array.isArray(fields.placements)) {
      // The home conduit is where phase A of set 1 is.
      const lead = rawList(fields.placements).find((place) => place.phase === "A" && (place.set ?? 1) === 1);
      if (typeof lead?.conduitId === "string") fields.conduitId = lead.conduitId;
    }
    if (fields.neutral === null && Array.isArray(current.placements) && fields.placements === undefined) {
      const kept = rawList(current.placements).filter((place) => !isNeutralPlace(place));
      if (kept.length !== current.placements.length) fields.placements = kept;
    }
    const merged = Object.fromEntries(Object.entries({ ...current, ...fields }).filter(([, value]) => value !== null && value !== ""));
    if (Array.isArray(merged.placements) || isSplit(merged)) checkPlaces(ctx, merged);
  }
  const at = `${ctx.path}.circuits[${index}]`;
  const lib = library;
  const kept = request.cableRow && lib
    ? keptLimits(current.cable, libraryCable(current.cable, (rowId, entry) => lib.cable(rowId, entry, ctx.root)), fields.cable as Raw)
    : {};
  return [
    ...Object.entries(fields).map(([key, value]) => ({ path: `${at}.${key}`, value: value === "" || value === null ? undefined : value })),
    ...Object.entries(kept).map(([key, value]) => ({ path: `${at}.cable.${key}`, value, provenance: "user" })),
    ...("tempEmergC" in kept ? [{ path: `${at}.cable.tempEmergSource`, value: "user", provenance: "user" }] : []),
    ...cableValueWrites(ctx, request, current, `${at}.cable`),
  ];
}

function loadSet(ctx: Context, request: EditorRequest): Write[] {
  const allowed = ["role", "currentA", "requiredA", "temperatureC", "loadFactor", "lossFactor"];
  const extra = Object.keys(request.circuit ?? {}).filter((key) => !allowed.includes(key));
  if (extra.length > 0) throw new Refusal("LOAD", `load.set does not take ${extra.join(", ")}.`);
  return circuitUpdate(ctx, request);
}

/** Refuses a circuit split in a way the rules do not allow, or placements that do not cover its cables. */
function checkPlaces(ctx: Context, circuit: Raw): void {
  for (const place of rawList(circuit.placements)) indexOf(ctx.conduits, place.conduitId ?? circuit.conduitId, "Conduit");
  for (const ground of rawList(circuit.grounds)) if (ground.conduitId != null) indexOf(ctx.conduits, ground.conduitId, "Conduit");
  if (Array.isArray(circuit.placements)) {
    const sets = setCountOf(circuit);
    const phases = phaseCountOf(circuit);
    const cells = rawList(circuit.placements).filter((place) => !isNeutralPlace(place)).map((place) => `${String(place.phase)}|${place.set ?? 1}`);
    const wanted = Array.from({ length: phases * sets }, (_, i) => `${"ABC"[i % phases]}|${Math.floor(i / phases) + 1}`);
    if (cells.length !== wanted.length || wanted.some((cell) => !cells.includes(cell))) {
      throw new Refusal("PLACEMENTS", `Circuit ${String(circuit.id)} is split across conduits. Give a conduit for each of its ${phases} phases in ${sets === 1 ? "its one set" : `each of ${sets} sets`}, or put it back in one conduit first.`);
    }
  }
  const issue = splitIssues(circuit, ctx.conduits)[0];
  if (issue) throw new Refusal(issue.code, issue.message);
}

/** Moves the whole circuit with its neutral and grounds, or with `phase` one cable of it. */
function circuitMove(ctx: Context, request: EditorRequest): Write[] {
  const index = indexOf(ctx.circuits, request.id, "Circuit");
  indexOf(ctx.conduits, request.conduitId, "Conduit");
  const at = `${ctx.path}.circuits[${index}]`;
  const circuit = ctx.circuits[index]!;
  if (request.phase != null) {
    const moved = movedCable(circuit, { phase: request.phase, set: request.set, groundEntry: request.groundEntry }, request.conduitId!);
    if (typeof moved === "string") throw new Refusal(isMulticore(circuit) ? "SPLIT_MULTICONDUCTOR" : "CIRCUIT", moved);
    checkPlaces(ctx, moved);
    return (["conduitId", "placements", "neutral", "grounds"] as const)
      .filter((key) => JSON.stringify(moved[key]) !== JSON.stringify(circuit[key]))
      .map((key) => ({ path: `${at}.${key}`, value: moved[key] }));
  }
  const writes: Write[] = [{ path: `${at}.conduitId`, value: request.conduitId }];
  if (isSplit(circuit)) {
    // Every cable goes to one conduit, so the separate places are dropped.
    const whole = placesToFields(circuit, circuitPlaces(circuit).map((place) => ({ ...place, conduitId: request.conduitId! })));
    // Each conduit had its own copy of the grounds. One conduit needs one.
    if (setsApart(circuit) && whole.grounds) whole.grounds = oneOfEach(rawList(whole.grounds));
    return Object.entries(whole).map(([key, value]) => ({ path: `${at}.${key}`, value }));
  }
  rawList(circuit.grounds).forEach((ground, i) => {
    if (ground.conduitId != null) writes.push({ path: `${at}.grounds[${i}].conduitId`, value: request.conduitId });
  });
  rawList(circuit.placements).forEach((place, i) => {
    if (place.conduitId != null) writes.push({ path: `${at}.placements[${i}].conduitId`, value: request.conduitId });
  });
  if (isRaw(circuit.neutral) && circuit.neutral.conduitId != null) writes.push({ path: `${at}.neutral.conduitId`, value: request.conduitId });
  return writes;
}

function circuitRemove(ctx: Context, request: EditorRequest): Write[] {
  const index = indexOf(ctx.circuits, request.id, "Circuit");
  return [{ path: `${ctx.path}.circuits`, value: ctx.circuits.filter((_, i) => i !== index) }];
}

// ---- helpers

function dropBlank(value: Raw): Raw {
  return Object.fromEntries(Object.entries(value).filter(([, item]) => !blank(item)));
}

function indexOf(list: Raw[], id: unknown, kind: "Conduit" | "Circuit" | "Ground"): number {
  const index = list.findIndex((item) => item.id === id);
  if (index < 0) throw new Refusal(kind.toUpperCase(), blank(id) ? `Choose a ${kind.toLowerCase()}.` : `${kind} ${String(id)} is not in this bank.`);
  return index;
}

function newId(list: Raw[], given: unknown, prefix: string, kind: string): string {
  const taken = new Set(list.map((item) => String(item.id).toLowerCase()));
  if (given !== undefined) {
    const id = String(given ?? "").trim();
    if (!id) throw new Refusal(`${kind.toUpperCase()}_ID`, `${kind} id is required.`);
    if (taken.has(id.toLowerCase())) throw new Refusal(`${kind.toUpperCase()}_ID`, `${kind} ${id} already exists in this bank.`);
    return id;
  }
  let n = list.length + 1;
  while (taken.has(`${prefix}${n}`.toLowerCase())) n += 1;
  return `${prefix}${n}`;
}

function checkComment(fields: Raw): void {
  if (typeof fields.comment !== "string") return;
  fields.comment = fields.comment.trim();
  const problem = commentProblem("conduits[0].comment", fields.comment);
  if (problem) throw new Refusal("COMMENT_LENGTH", problem);
}

function onlyKeys(given: Raw, allowed: string[], command: string): void {
  const extra = Object.keys(given).filter((key) => !allowed.includes(key));
  if (extra.length > 0) throw new Refusal("FIELD", `${command} does not take ${extra.join(", ")}.`);
}

function oneOf(value: unknown, allowed: string[], name: string): void {
  if (!blank(value) && !allowed.includes(String(value))) throw new Refusal(name.toUpperCase(), `${name} must be one of: ${allowed.join(", ")}.`);
}

function aboveZero(value: unknown, name: string): number {
  const read = atLeastZero(value, name);
  if (read === 0) throw new Refusal("NUMBER", `The ${name} must be more than 0.`);
  return read;
}

function atLeastZero(value: unknown, name: string): number {
  const n = readNumber(value);
  if (n == null || n < 0) throw new Refusal("NUMBER", `The ${name} must be a number of zero or more.`);
  return n;
}

function length(value: unknown, name: string, units: "us" | "si", rule: "positive" | "zero-up" | "any", kind: "section" | "run" = "section"): string {
  const meters = blank(value) ? null : readLength(value, units, kind);
  if (meters == null) throw new Refusal("LENGTH", `Enter ${name} as a number, or with a unit such as '36 in' or '914 mm'.`);
  if (rule === "positive" && !(meters > 0)) throw new Refusal("LENGTH", `${name} must be more than zero.`);
  if (rule === "zero-up" && meters < 0) throw new Refusal("LENGTH", `${name} cannot be negative.`);
  return withUnit(value, units === "us" ? (kind === "run" ? "ft" : "in") : kind === "run" ? "m" : "mm");
}

function rho(value: unknown, name: string, units: "us" | "si"): string {
  const parsed = readRho(value, units);
  if (parsed == null || !(parsed > 0)) throw new Refusal("RHO", `Enter the ${name} as a number above zero, or with a unit such as '350 Ccm/W'.`);
  return withUnit(value, units === "us" ? "Ccm/W" : "K·m/W");
}

function resistance(value: unknown, units: "us" | "si", name = "shield"): string {
  const parsed = readResistance(value, units);
  if (parsed == null || !(parsed > 0)) throw new Refusal("RESISTANCE", `Enter the ${name} resistance as a number above zero, or with a unit such as '300 uOhm/ft'.`);
  return withUnit(value, units === "us" ? "uOhm/ft" : "Ohm/m");
}

/** Text that already has a unit is kept as typed. A bare number gets the unit it was read in. */
function withUnit(value: unknown, unit: string): string {
  const text = String(value).trim();
  return Number.isFinite(Number(text)) ? `${text} ${unit}` : text;
}

/** A computed length, to well inside the 0.001 in geometry tolerance. */
export function written(meters: number, units: "us" | "si"): string {
  return units === "us" ? `${Number((meters * IN_PER_M).toFixed(4))} in` : `${Number((meters * 1000).toFixed(3))} mm`;
}
