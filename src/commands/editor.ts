// SPDX-License-Identifier: GPL-3.0-only
/**
 * Bank editing commands. Core spec section 6: bank.create, bank.copy,
 * bank.rename, bank.delete, bank.update, soil.set, geometry.set,
 * geometry.fitCover, conduit.add/update/delete, circuit.add/update/move/remove
 * and load.set. Each one is turned into document writes, so the change list,
 * dry run, batches and Undo work as they do for document.set.
 *
 * A bare number is read in project units and stored with its unit written out.
 */

import { COVER_MIN_IN } from "../engine/geometry.ts";
import { IN_PER_M, M_PER_IN } from "../engine/units.ts";
import { arrayBank, withoutCell, type ArrayEntry } from "./array.ts";
import { cellOf, spacerSetup } from "../library/array-layout.ts";
import { CUSTOM_SPACER } from "../library/spacers.ts";
import { COMMENT_LIMIT } from "./limits.ts";
import { findConduitType } from "../library/conduits.ts";
import { allConduitTypes, allSpacers, projectRows } from "../library/project-library.ts";
import { tradeSizeOd } from "../library/spacers.ts";
import type { CableEntry, CableResult } from "../library/to-cable.ts";
import {
  bankLayout,
  circuitConduits,
  conduitSize,
  isRaw,
  rawBanks,
  rawList,
  unitsOf,
  type Raw,
} from "../schema/layout.ts";
import { N4_SOURCE, readDiffusivity } from "../schema/soil.ts";
import { readLength, readLoadFactor, readNumber, readResistance, readRho, readTemperature } from "../schema/parse.ts";

export interface EditorRequest {
  command?: string;
  bankId?: string;
  /** Conduit or circuit id the command acts on. */
  id?: string;
  /** bank.create, bank.copy, bank.rename */
  name?: string;
  /** bank.update */
  bank?: { method?: unknown; solveMode?: unknown };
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
  /** circuit.add, circuit.update: a built-in library row, with the values its sheet does not give. */
  cableRow?: { id: string } & CableEntry;
  /** circuit.move */
  conduitId?: string;
  /** conduitType.add, spacer.add: the library row to copy. */
  copyOf?: string;
  /** conduitType.add/update, spacer.add/update: fields of the project row. */
  row?: Raw;
  /** conduit.delete: also remove the circuits in it. */
  withCircuits?: boolean;
}

export interface Write {
  path: string;
  value: unknown;
}

export type Expansion = { ok: true; writes: Write[] } | { ok: false; code: string; message: string; path?: string };

export interface EditorLibrary {
  cable(id: string, entry: CableEntry): CableResult;
  ground(size: string, material: string, bare: boolean): { odIn: number; rowId: string } | null;
}

let library: EditorLibrary | null = null;

/** The HTML shell and the tests register this. The headless solver does not need it. */
export function registerEditorLibrary(impl: EditorLibrary): void {
  library = impl;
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
  "geometry.set": geometrySet,
  "geometry.fitCover": fitCover,
  "geometry.convertToFree": convertToFree,
  "conduit.add": conduitAdd,
  "conduit.update": conduitUpdate,
  "conduit.delete": conduitDelete,
  "circuit.add": circuitAdd,
  "circuit.update": circuitUpdate,
  "circuit.move": circuitMove,
  "circuit.remove": circuitRemove,
  "load.set": loadSet,
};

/** Commands on the project itself. They need no bank. */
const PROJECT_COMMANDS: Record<string, (root: Raw, request: EditorRequest) => Write[]> = {
  "conduitType.add": (root, request) => libraryAdd(root, request, "conduitTypes"),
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
    const found = request.bankId ? banks.find((item) => item.id === request.bankId || item.name === request.bankId) : banks[0];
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
  if (!/(?:conduits|circuits)\[\d+\]\.comment$/.test(path) || typeof value !== "string") return null;
  return value.length > COMMENT_LIMIT ? `A comment can hold ${COMMENT_LIMIT} characters. This one has ${value.length}.` : null;
}

// ---- banks and geometry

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
      frequencyHz: 60,
      installation: "duct-bank",
      ...(request.envelope ? { envelope: envelopeOf(unitsOf(root), request.envelope) } : {}),
      conduits: [],
      circuits: [],
    },
  }];
}

/** A trimmed name that no other bank uses as its name or id. */
function freeBankName(root: Raw, given: string | undefined, self: string | null): string {
  const name = given?.trim() ?? "";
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
  onlyKeys(given, ["method", "solveMode"], "bank.update");
  if (blank(given.method) && blank(given.solveMode)) throw new Refusal("BANK", "Give the method or the solve mode.");
  oneOf(given.method, ["neher-mcgrath", "iec-style"], "method");
  oneOf(given.solveMode, ["A", "B", "C", "D"], "solveMode");
  return Object.entries(given).filter(([, value]) => !blank(value)).map(([key, value]) => ({ path: `${ctx.path}.${key}`, value }));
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
      // The [N4] source belongs to the offered default, not to a value typed over it.
      if (given[item.source] === undefined && ctx.bank[item.source] === N4_SOURCE) put(item.source, undefined);
    }
    if (given[item.source] !== undefined) put(item.source, blank(given[item.source]) ? undefined : String(given[item.source]).trim());
  }
  if (given.diffusivity !== undefined) put("diffusivity", diffusivityOf(ctx, given.diffusivity));
  return writes;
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
    written: (metres) => written(metres, ctx.units),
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
  if (!next) throw new Refusal("ENVELOPE", "Give the envelope width, height or top depth.");
  if (!isRaw(ctx.bank.envelope)) return [{ path: `${ctx.path}.envelope`, value: envelopeOf(ctx.units, next) }];
  const writes: Write[] = [];
  if (next.width !== undefined) writes.push({ path: `${ctx.path}.envelope.width`, value: length(next.width, "width", ctx.units, "positive") });
  if (next.height !== undefined) writes.push({ path: `${ctx.path}.envelope.height`, value: length(next.height, "height", ctx.units, "positive") });
  if (next.topDepth !== undefined) writes.push({ path: `${ctx.path}.envelope.topDepth`, value: length(next.topDepth, "top depth", ctx.units, "zero-up") });
  return writes;
}

/** Sizes the envelope to the default cover. The conduits keep their spacing; the top depth stays as entered. */
function fitCover(ctx: Context): Write[] {
  if (spacerSetup(ctx.root, ctx.bank)) return setArray(ctx, { fitEnvelope: true }, undefined);
  const layout = bankLayout(ctx.root, ctx.bankId);
  if (!layout || layout.conduits.length === 0) throw new Refusal("CONDUITS", "Add a conduit before setting the cover.");
  if (layout.conduits.length !== ctx.conduits.length) throw new Refusal("CONDUITS", "Every conduit needs a position and size before the cover can be set.");
  if (!layout.envelope) throw new Refusal("ENVELOPE", "Enter the envelope width, height and top depth first.");
  const placed = layout.conduits;
  const edge = (pick: (c: (typeof placed)[number]) => number, best: (...values: number[]) => number) => best(...placed.map(pick));
  const left = edge((c) => c.xM - c.outerDiameterM / 2, Math.min);
  const right = edge((c) => c.xM + c.outerDiameterM / 2, Math.max);
  const top = edge((c) => c.yM - c.outerDiameterM / 2, Math.min);
  const bottom = edge((c) => c.yM + c.outerDiameterM / 2, Math.max);
  const dx = COVER_MIN_IN.left * M_PER_IN - left;
  const dy = COVER_MIN_IN.top * M_PER_IN - top;
  const writes: Write[] = [
    { path: `${ctx.path}.envelope.width`, value: written(right - left + (COVER_MIN_IN.left + COVER_MIN_IN.right) * M_PER_IN, ctx.units) },
    { path: `${ctx.path}.envelope.height`, value: written(bottom - top + (COVER_MIN_IN.top + COVER_MIN_IN.bottom) * M_PER_IN, ctx.units) },
  ];
  for (const conduit of layout.conduits) {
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

// ---- conduits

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
  if (given.wallRho != null) out.wallRho = rho(given.wallRho, "duct wall thermal resistivity", ctx.units);
  checkComment(out);
  return out;
}

function conduitAdd(ctx: Context, request: EditorRequest): Write[] {
  const given = request.conduit ?? {};
  if (spacerSetup(ctx.root, ctx.bank)) throw new Refusal("SPACER_POSITION", "A vendor spacer sets the positions. Add a row or column to the array, or change to custom spacing.");
  const fields = conduitFields(ctx, given);
  const id = newId(ctx.conduits, fields.id, "D", "Conduit");
  if (fields.x == null || fields.y == null) throw new Refusal("CONDUIT", "Give the conduit centre: x from the left face and y down from the top face.");
  const conduit: Raw = { ...fields, id };
  if (!conduitSize(conduit, ctx.units)) throw new Refusal("CONDUIT_SIZE", "Choose a conduit type and size, or enter an inside and outside diameter.");
  if (typeof conduit.metallic !== "boolean") throw new Refusal("CONDUIT", "Say whether the conduit is metallic.");
  return [{ path: `${ctx.path}.conduits[${ctx.conduits.length}]`, value: dropBlank(conduit) }];
}

function conduitUpdate(ctx: Context, request: EditorRequest): Write[] {
  const index = indexOf(ctx.conduits, request.id, "Conduit");
  const at = `${ctx.path}.conduits[${index}]`;
  const current = ctx.conduits[index]!;
  const fields = conduitFields(ctx, request.conduit ?? {});
  const writes: Write[] = [];
  if (spacerSetup(ctx.root, ctx.bank) && ["x", "y", "depth"].some((key) => fields[key] !== undefined)) {
    if (!request.toCustom) throw new Refusal("SPACER_POSITION", "A vendor spacer sets this position, so it cannot be typed. Change to custom spacing first.");
    writes.push({ path: `${ctx.path}.spacer`, value: { vendor: CUSTOM_SPACER } });
  }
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
      if (isRaw(circuit.neutral) && circuit.neutral.conduitId === current.id) writes.push({ path: `${ctx.path}.circuits[${i}].neutral.conduitId`, value: id });
      rawList(circuit.placements).forEach((place, k) => {
        if (place.conduitId === current.id) writes.push({ path: `${ctx.path}.circuits[${i}].placements[${k}].conduitId`, value: id });
      });
    });
  }
  if (!conduitSize({ ...current, ...fields }, ctx.units)) throw new Refusal("CONDUIT_SIZE", "The outside diameter must be larger than the inside diameter.");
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
      const metres = readLength(typeof value === "number" ? `${value} in` : value, "us");
      if (metres == null || !(metres > 0)) throw new Refusal("ROW", `${key} must be a number above zero, in inches.`);
      out[key] = Number((metres * IN_PER_M).toFixed(4));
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
  if (!blank(given.currentA)) out.currentA = atLeastZero(given.currentA, "load current");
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
    if (!blank(neutral.currentFraction)) neutral.currentFraction = atLeastZero(neutral.currentFraction, "neutral current fraction");
    if (neutral.outerDiameter != null) neutral.outerDiameter = length(neutral.outerDiameter, "neutral diameter", ctx.units, "positive");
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
    const entry = { ...request.cableRow };
    if (!blank(entry.insulationRho)) entry.insulationRho = rho(entry.insulationRho, "insulation thermal resistivity", ctx.units);
    if (!blank(entry.jacketRho)) entry.jacketRho = rho(entry.jacketRho, "jacket thermal resistivity", ctx.units);
    if (!blank(entry.shieldRdc20)) entry.shieldRdc20 = resistance(entry.shieldRdc20, ctx.units);
    const built = library.cable(entry.id, entry);
    if (!built.ok) throw new Refusal("CABLE", built.message);
    fields.cable = built.value.cable;
    fields.construction = built.value.construction;
    fields.overallDiameter = built.value.overallDiameter ?? undefined;
    if (built.value.construction === "3/C") {
      fields.arrangement = undefined;
      if ((readNumber(fields.sets ?? current?.sets) ?? 1) > 1) throw new Refusal("SETS", "Enter parallel 3/C cables as separate circuits.");
      if (Array.isArray(current?.placements)) throw new Refusal("SPLIT_MULTICONDUCTOR", "This circuit is split across conduits. A 3/C cable cannot be split.");
    }
  }
  const cable = fields.cable ?? current?.cable;
  const shielded = shieldedCable(cable);
  // Core spec section 5: the default returns when the cable changes between shielded and unshielded.
  const changed = fields.cable !== undefined && (!current || shieldedCable(current.cable) !== shielded);
  if (fields.bonding === undefined && changed) fields.bonding = shielded ? "single-point" : "none";
  const bonding = fields.bonding ?? current?.bonding ?? "none";
  if (!shielded && bonding !== "none") throw new Refusal("BONDING", "This cable has no metallic shield, so its bonding stays at none.");
}

function circuitAdd(ctx: Context, request: EditorRequest): Write[] {
  const fields = circuitFields(ctx, request.circuit ?? {});
  const id = newId(ctx.circuits, fields.id, "C", "Circuit");
  const conduitId = request.conduitId ?? fields.conduitId;
  indexOf(ctx.conduits, conduitId, "Conduit");
  if (!request.cableRow && !isRaw(fields.cable)) throw new Refusal("CABLE", "Choose a cable.");
  withCable(ctx, request, fields, null);
  const circuit = { role: "solve-for", loadFactor: 1, phases: 3, ...fields, id, conduitId };
  return [{ path: `${ctx.path}.circuits[${ctx.circuits.length}]`, value: dropBlank(circuit) }];
}

function circuitUpdate(ctx: Context, request: EditorRequest): Write[] {
  const index = indexOf(ctx.circuits, request.id, "Circuit");
  const current = ctx.circuits[index]!;
  const fields = circuitFields(ctx, request.circuit ?? {});
  if (fields.id !== undefined && fields.id !== current.id) fields.id = newId(ctx.circuits, fields.id, "C", "Circuit");
  if (fields.conduitId !== undefined && fields.conduitId !== current.conduitId) throw new Refusal("CIRCUIT", "Use circuit.move to change the conduit.");
  if (Number(fields.sets) > 1 && current.construction === "3/C" && !request.cableRow) throw new Refusal("SETS", "Enter parallel 3/C cables as separate circuits.");
  withCable(ctx, request, fields, current);
  return Object.entries(fields).map(([key, value]) => ({ path: `${ctx.path}.circuits[${index}].${key}`, value: value === "" || value === null ? undefined : value }));
}

function loadSet(ctx: Context, request: EditorRequest): Write[] {
  const allowed = ["role", "currentA", "temperatureC", "loadFactor", "lossFactor"];
  const extra = Object.keys(request.circuit ?? {}).filter((key) => !allowed.includes(key));
  if (extra.length > 0) throw new Refusal("LOAD", `load.set does not take ${extra.join(", ")}.`);
  return circuitUpdate(ctx, request);
}

/** Moves the whole circuit, its neutral and its grounds. Splitting one is a separate command. */
function circuitMove(ctx: Context, request: EditorRequest): Write[] {
  const index = indexOf(ctx.circuits, request.id, "Circuit");
  indexOf(ctx.conduits, request.conduitId, "Conduit");
  const at = `${ctx.path}.circuits[${index}]`;
  const circuit = ctx.circuits[index]!;
  const writes: Write[] = [{ path: `${at}.conduitId`, value: request.conduitId }];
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

function blank(value: unknown): boolean {
  return value == null || (typeof value === "string" && value.trim() === "");
}

function dropBlank(value: Raw): Raw {
  return Object.fromEntries(Object.entries(value).filter(([, item]) => !blank(item)));
}

function indexOf(list: Raw[], id: unknown, kind: "Conduit" | "Circuit"): number {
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

function atLeastZero(value: unknown, name: string): number {
  const n = readNumber(value);
  if (n == null || n < 0) throw new Refusal("NUMBER", `The ${name} must be a number of zero or more.`);
  return n;
}

function length(value: unknown, name: string, units: "us" | "si", rule: "positive" | "zero-up" | "any", kind: "section" | "run" = "section"): string {
  const metres = blank(value) ? null : readLength(value, units, kind);
  if (metres == null) throw new Refusal("LENGTH", `Enter ${name} as a number, or with a unit such as '36 in' or '914 mm'.`);
  if (rule === "positive" && !(metres > 0)) throw new Refusal("LENGTH", `${name} must be more than zero.`);
  if (rule === "zero-up" && metres < 0) throw new Refusal("LENGTH", `${name} cannot be negative.`);
  return withUnit(value, units === "us" ? (kind === "run" ? "ft" : "in") : kind === "run" ? "m" : "mm");
}

function rho(value: unknown, name: string, units: "us" | "si"): string {
  const parsed = readRho(value, units);
  if (parsed == null || !(parsed > 0)) throw new Refusal("RHO", `Enter the ${name} as a number above zero, or with a unit such as '350 Ccm/W'.`);
  return withUnit(value, units === "us" ? "Ccm/W" : "K·m/W");
}

function resistance(value: unknown, units: "us" | "si"): string {
  const parsed = readResistance(value, units);
  if (parsed == null || !(parsed > 0)) throw new Refusal("RESISTANCE", "Enter the shield resistance as a number above zero, or with a unit such as '300 uOhm/ft'.");
  return withUnit(value, units === "us" ? "uOhm/ft" : "Ohm/m");
}

/** Text that already has a unit is kept as typed. A bare number gets the unit it was read in. */
function withUnit(value: unknown, unit: string): string {
  const text = String(value).trim();
  return Number.isFinite(Number(text)) ? `${text} ${unit}` : text;
}

/** A computed length, to well inside the 0.001 in geometry tolerance. */
export function written(metres: number, units: "us" | "si"): string {
  return units === "us" ? `${Number((metres * IN_PER_M).toFixed(4))} in` : `${Number((metres * 1000).toFixed(3))} mm`;
}
