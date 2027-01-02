// SPDX-License-Identifier: GPL-3.0-only
/**
 * In-memory project document. Core spec sections 3 and 8.
 * The document is the source of truth. `.dbank.json` loads and saves it
 * without dropping fields, except the authored revision log, which keeps
 * the last REVISION_LOG_LIMIT entries. The solver's normalized bank is derived by the
 * existing parser; this module does not change the engine.
 *
 * Provenance tags: library, user, import, default, or [N#].
 * There is no plus/minus input. A plus/minus key stays an unknown field
 * on load (kept, and listed) and is refused by setInput.
 */

import { parseProject } from "./parse.ts";
import { COMMENT_LIMIT, PROJECT_COMMENT_LIMIT, REVISION_LOG_LIMIT } from "../commands/limits.ts";
import type { Issue, NormalizedBank } from "../engine/types.ts";
import { isRaw } from "./raw.ts";

export type ProvenanceTag = "library" | "user" | "import" | "default" | `[N${number}]`;

export interface ProvenanceEntry {
  path: string;
  tag: ProvenanceTag;
  fromFile: boolean;
}

export interface RevisionEntry {
  id: string;
  author: string;
  summary: string;
  reviewStatus: string | null;
  at: string | null;
  /** The fields an unreviewed revision changed, for review. See commands/review.ts. */
  changes?: unknown[];
}

export interface LibraryRef {
  path: string;
  id: string;
}

export interface ProjectDocument {
  raw: unknown;
  warnings: Issue[];
  provenance: ProvenanceEntry[];
  revisionLog: RevisionEntry[];
  libraryRefs: LibraryRef[];
  provenanceOverrides: Record<string, ProvenanceTag>;
  /** What happened when the file was opened, such as an older schema being brought up to date. */
  notices?: Issue[];
}

export type SetInputResult =
  | { ok: true; oldValue: unknown }
  | { ok: false; code: "PLUS_MINUS" | "PATH" | "ROOT"; message: string };

type Field = {
  input?: boolean;
  defaultTag?: ProvenanceTag;
  object?: Schema;
  array?: Schema | "opaque";
};

type Schema = Record<string, Field>;

const LIBRARY_KEYS = new Set(["libraryId", "libraryRef", "typeId"]);

/** These names reach the program's own objects, not the project. */
const UNSAFE_KEYS = new Set(["__proto__", "constructor", "prototype"]);

const PLUS_MINUS_KEY = /plusMinus|plus_minus|uncertaintyBand|uncertainty|±/i;

const SHIELD: Schema = {
  form: { input: true },
  thickness: { input: true },
  wireSize: { input: true },
  wireDiameter: { input: true },
  meanDiameter: { input: true },
  rdc20: { input: true },
  alphaPerC: { input: true },
  provenance: {},
};

/** Drawn and reported only, so they are not inputs of a run. */
const BUILT_IN_GROUNDS: Schema = { count: {}, size: {}, insulated: {}, outerDiameter: {} };

const CABLE: Schema = {
  material: { input: true, defaultTag: "default" },
  sizeKcmil: { input: true },
  layFactor: { input: true, defaultTag: "default" },
  ks: { input: true, defaultTag: "default" },
  kp: { input: true, defaultTag: "default" },
  alphaPerC: { input: true, defaultTag: "default" },
  rdc20: { input: true },
  conductorDiameter: { input: true },
  insulationOuterDiameter: { input: true },
  insulationThickness: { input: true },
  jacketThickness: { input: true, defaultTag: "default" },
  jacketOuterDiameter: { input: true },
  insulationRho: { input: true },
  jacketRho: { input: true },
  tempNormalC: { input: true },
  /** LV for 2 kV or less, MV above. */
  voltageClass: { input: true },
  ratedKv: { input: true },
  /** For dielectric loss: the insulation alone, without its semiconducting layers. */
  dielectricInnerDiameter: { input: true },
  dielectricOuterDiameter: { input: true },
  permittivity: { input: true },
  insulationLossFactor: { input: true },
  /** "typical" for a value of the material from the cited manual, "listed" for the uncited one of an older file, "user" when typed. Absent when the cable's row gives it. */
  permittivitySource: { input: true },
  insulationLossFactorSource: { input: true },
  tempEmergC: { input: true },
  tempEmergSource: { input: true },
  dielectricLoss: { input: true },
  wd: { input: true },
  libraryId: { input: true },
  /** True when the library row was taken as a nominal cable and stands for others like it. */
  nominal: {},
  libraryRef: { input: true },
  typeId: { input: true },
  coreAssembly: { input: true },
  /** The grounds inside a 3/C project cable. For a built-in cable they come from its row. */
  builtInGrounds: { object: BUILT_IN_GROUNDS },
  shield: { object: SHIELD },
  metallicLayer: { object: SHIELD },
  comment: { input: true },
  provenance: {},
};

const PLACEMENT: Schema = {
  kind: { input: true },
  phase: { input: true },
  set: { input: true },
  conduitId: { input: true },
  depth: { input: true },
  x: { input: true },
  y: { input: true },
  provenance: {},
};

const NEUTRAL: Schema = {
  currentCarrying: { input: true },
  currentFraction: { input: true },
  /** Amps in each neutral conductor, instead of currentFraction. */
  currentA: { input: true },
  conduitId: { input: true },
  /** A cable of its own. Without one it is the cable of the phases. */
  cable: { object: CABLE },
  size: { input: true },
  material: { input: true },
  outerDiameter: { input: true },
  provenance: {},
};

const BURIAL: Schema = {
  depth: { input: true },
  x: { input: true },
  y: { input: true },
  provenance: {},
};

const GROUND: Schema = {
  count: { input: true },
  outerDiameter: { input: true },
  size: { input: true },
  material: { input: true },
  bare: { input: true },
  insulated: { input: true },
  conduitId: { input: true },
  comment: { input: true },
  provenance: {},
};

const CIRCUIT: Schema = {
  id: { input: true },
  conduitId: { input: true },
  role: { input: true, defaultTag: "default" },
  currentA: { input: true },
  requiredA: { input: true },
  current: { input: true },
  temperatureC: { input: true },
  loadFactor: { input: true, defaultTag: "default" },
  lossFactor: { input: true },
  mu: { input: true },
  share: { input: true, defaultTag: "default" },
  sets: { input: true },
  bonding: { input: true, defaultTag: "default" },
  runLength: { input: true },
  minorSectionImbalance: { input: true },
  arrangement: { input: true, defaultTag: "default" },
  phaseSpacing: { input: true },
  construction: { input: true, defaultTag: "default" },
  overallDiameter: { input: true },
  phases: { input: true, defaultTag: "default" },
  dielectricLoss: { input: true },
  comment: { input: true },
  cable: { object: CABLE },
  placements: { array: PLACEMENT },
  neutral: { object: NEUTRAL },
  burial: { object: BURIAL },
  grounds: { array: GROUND },
  depth: { input: true },
  x: { input: true },
  y: { input: true },
  provenance: {},
};

const CONDUIT: Schema = {
  id: { input: true },
  typeId: { input: true },
  x: { input: true },
  y: { input: true, defaultTag: "default" },
  depth: { input: true },
  innerDiameter: { input: true },
  idIn: { input: true },
  wallThickness: { input: true },
  outerDiameter: { input: true },
  wallRho: { input: true },
  wallThermalResistivity: { input: true },
  metallic: { input: true, defaultTag: "[N29]" },
  magnetic: { input: true, defaultTag: "default" },
  ductMedium: { input: true },
  pipeLossFactor: { input: true },
  comment: { input: true },
  /** Not a conduit: a place for a cable laid in the earth. */
  directBuried: { input: true },
  /** In the earth outside the concrete. Arrays and spacers leave it where it is. */
  beside: { input: true },
  /** What an empty conduit is kept for. */
  purpose: { input: true },
  grounds: { array: GROUND },
  /** Row and column in the array. */
  cell: { array: "opaque" },
  provenance: {},
};

const ENVELOPE: Schema = {
  width: { input: true },
  height: { input: true },
  topDepth: { input: true },
  provenance: {},
};

const REINFORCED: Schema = {
  enabled: { input: true },
  barSize: { input: true, defaultTag: "default" },
  barDiameter: { input: true },
  spacing: { input: true, defaultTag: "default" },
  clear: { input: true, defaultTag: "default" },
  cover: { input: true, defaultTag: "default" },
  topDepth: { input: true },
  extent: { input: true, defaultTag: "default" },
  minClear: { input: true, defaultTag: "default" },
  minCover: { input: true, defaultTag: "default" },
  minTopDepth: { input: true, defaultTag: "default" },
  provenance: {},
};

const BARE_GROUND: Schema = {
  id: { input: true },
  x: { input: true },
  y: { input: true },
  size: { input: true, defaultTag: "default" },
  material: { input: true, defaultTag: "default" },
  bare: { input: true, defaultTag: "default" },
  outerDiameter: { input: true },
  provenance: {},
};

const WARNING_TAPE: Schema = {
  shown: { input: true },
  depth: { input: true, defaultTag: "default" },
  provenance: {},
};

const DIFFUSIVITY: Schema = {
  mode: { input: true, defaultTag: "default" },
  alphaIn2PerHour: { input: true },
  provenance: {},
};

const HEAT_SOURCE: Schema = {
  id: { input: true },
  x: { input: true },
  depth: { input: true },
  diameter: { input: true },
  /** Heat per length, such as "40 W/ft", or else surfaceC. */
  heat: { input: true },
  surfaceC: { input: true },
  comment: { input: true },
  provenance: {},
};

const BANK: Schema = {
  id: { input: true },
  name: { input: true },
  method: { input: true, defaultTag: "default" },
  solveMode: { input: true, defaultTag: "default" },
  terminationLimitC: { input: true },
  frequencyHz: { input: true, defaultTag: "default" },
  ambientEarthC: { input: true },
  ambientC: { input: true },
  earthRho: { input: true },
  earthRhoKmPerW: { input: true },
  concreteRho: { input: true },
  concreteRhoKmPerW: { input: true },
  earthRhoSource: { input: true },
  concreteRhoSource: { input: true },
  ambientSource: { input: true },
  heatSources: { array: HEAT_SOURCE },
  installation: { input: true, defaultTag: "default" },
  layoutMode: { input: true },
  envelope: { object: ENVELOPE },
  diffusivity: { object: DIFFUSIVITY },
  conduits: { array: CONDUIT },
  circuits: { array: CIRCUIT },
  comment: { input: true },
  reinforced: { object: REINFORCED },
  bareGrounds: { array: BARE_GROUND },
  warningTape: { object: WARNING_TAPE },
  drawingNotes: { input: true },
  spacer: { array: "opaque" },
  /** Array entry: rows, columns, pitches and helpers. */
  array: { array: "opaque" },
  provenance: {},
};

const REVISION: Schema = {
  id: { input: true },
  author: { input: true },
  summary: { input: true },
  reviewStatus: { input: true },
  at: { input: true },
  changes: { array: "opaque" },
  provenance: {},
};

const PROJECT: Schema = {
  name: { input: true },
  number: { input: true },
  engineer: { input: true },
  comments: { input: true },
  units: { input: true, defaultTag: "default" },
  codeEdition: { input: true, defaultTag: "default" },
  /** Which built-in cables and conduits the lists offer, "us" or "metric". It changes no value. */
  sizes: {},
  revisionLog: { array: REVISION },
  /** A display preference, "combined" or "individual": how the drawings of all banks were last exported. */
  dxfPackaging: {},
  provenance: {},
};

const ROOT: Schema = {
  fileType: {},
  schemaVersion: {},
  project: { object: PROJECT },
  banks: { array: BANK },
  bank: { object: BANK },
  standardsOverride: { array: "opaque" },
  dataSnapshot: { array: "opaque" },
  resultsCache: { array: "opaque" },
  /** Rows that belong to this project. */
  library: { array: "opaque" },
};

export function isProvenanceTag(value: string): value is ProvenanceTag {
  return value === "library" || value === "user" || value === "import" || value === "default" || /^\[N\d+\]$/.test(value);
}

/** The source of a value in plain words. */
export function provenanceLabel(tag: ProvenanceTag): string {
  return { library: "library", user: "entered", import: "imported", default: "default" }[tag as string] ?? `default ${tag}`;
}

export function isPlusMinusPath(path: string): boolean {
  return path.split(".").some((part) => PLUS_MINUS_KEY.test(part.replace(/\[\d+\]/g, "")));
}

export function loadDocument(input: unknown): ProjectDocument {
  const doc: ProjectDocument = {
    raw: structuredClone(input),
    warnings: [],
    provenance: [],
    revisionLog: [],
    libraryRefs: [],
    provenanceOverrides: {},
  };
  refresh(doc);
  trimRevisionLog(doc, REVISION_LOG_LIMIT);
  return doc;
}

/** The newest entries. A revision that waits for review is never dropped. */
function capLog(log: unknown[], limit: number): unknown[] {
  let over = log.length - limit;
  return log.filter((entry) => over <= 0 || (isRaw(entry) && entry.reviewStatus === "unreviewed" && Array.isArray(entry.changes)) || (over--, false));
}

/** Drops the oldest authored revisions until the log is within the cap. */
export function trimRevisionLog(doc: ProjectDocument, limit: number): void {
  if (!isRaw(doc.raw) || !isRaw(doc.raw.project) || !Array.isArray(doc.raw.project.revisionLog)) return;
  const log = doc.raw.project.revisionLog;
  if (log.length <= limit) return;
  doc.raw.project.revisionLog = capLog(log, limit);
  refresh(doc);
}

export function saveDocument(doc: ProjectDocument): unknown {
  return structuredClone(doc.raw);
}

export function refresh(doc: ProjectDocument): void {
  const warnings: Issue[] = [];
  const provenance: ProvenanceEntry[] = [];
  const libraryRefs: LibraryRef[] = [];
  collectUnknown(doc.raw, ROOT, "", warnings);
  collectProvenance(doc.raw, ROOT, "", provenance, libraryRefs);
  noteMissingDiffusivity(doc.raw, provenance);
  noteEmergencySource(doc.raw, provenance);
  for (const [path, tag] of Object.entries(doc.provenanceOverrides)) {
    const existing = provenance.find((entry) => entry.path === path);
    if (existing) existing.tag = tag;
  }
  noteLongComments(doc.raw, warnings);
  doc.warnings = warnings;
  doc.provenance = provenance;
  doc.libraryRefs = libraryRefs;
  doc.revisionLog = readRevisionLog(doc.raw, warnings);
}

export function provenanceAt(doc: ProjectDocument, path: string): ProvenanceTag | undefined {
  return doc.provenance.find((entry) => entry.path === path)?.tag;
}

/** Appends one authored revision. The session undo stack is not stored here. */
export function appendRevisionEntry(doc: ProjectDocument, entry: RevisionEntry): void {
  if (!isRaw(doc.raw)) return;
  let project: Record<string, unknown>;
  if (isRaw(doc.raw.project)) project = doc.raw.project;
  else {
    project = {};
    doc.raw.project = project;
  }
  const prior = Array.isArray(project.revisionLog) ? project.revisionLog.slice() : [];
  prior.push({
    id: entry.id,
    author: entry.author,
    summary: entry.summary,
    reviewStatus: entry.reviewStatus,
    at: entry.at,
    ...(entry.changes ? { changes: entry.changes } : {}),
  });
  project.revisionLog = capLog(prior, REVISION_LOG_LIMIT);
  refresh(doc);
}

export function setInput(doc: ProjectDocument, path: string, value: unknown, tag: ProvenanceTag = "user"): SetInputResult {
  if (parsePath(path).length === 0) return { ok: false, code: "PATH", message: "A document path is required." };
  const parts = parsePath(path);
  if (parts.some((part) => UNSAFE_KEYS.has(part.key))) return { ok: false, code: "PATH", message: `The path '${path}' is not a project field.` };
  if (isPlusMinusPath(path)) {
    return {
      ok: false,
      code: "PLUS_MINUS",
      message: "The document takes definite numbers only. Plus/minus inputs are not part of the model.",
    };
  }
  if (!isRaw(doc.raw)) return { ok: false, code: "ROOT", message: "The project document is not an object." };
  const oldValue = writePath(doc.raw, path, value);
  // The tags of the fields under a replaced object or list go with the old value.
  for (const key of Object.keys(doc.provenanceOverrides)) {
    if (key.startsWith(`${path}.`) || key.startsWith(`${path}[`)) delete doc.provenanceOverrides[key];
  }
  doc.provenanceOverrides[path] = tag;
  refresh(doc);
  return { ok: true, oldValue };
}

/** Normalized banks derived from the document. Same parser, same results. */
export function normalizedBanks(doc: ProjectDocument): NormalizedBank[] {
  return parseProject(doc.raw).banks;
}

export function normalizeKeyOrder(value: unknown): unknown {
  if (Array.isArray(value)) return value.map((item) => normalizeKeyOrder(item));
  if (!isRaw(value)) return value;
  const out: Record<string, unknown> = {};
  for (const key of Object.keys(value).sort()) out[key] = normalizeKeyOrder(value[key]);
  return out;
}

function noteMissingDiffusivity(raw: unknown, provenance: ProvenanceEntry[]): void {
  if (!isRaw(raw)) return;
  const banks = Array.isArray(raw.banks) ? raw.banks : isRaw(raw.bank) ? [raw.bank] : [];
  const prefix = Array.isArray(raw.banks) ? "banks" : isRaw(raw.bank) ? "bank" : "";
  if (!prefix) return;
  if (!isRaw(raw.project)) {
    for (const path of ["project.units", "project.codeEdition"]) {
      if (!provenance.some((entry) => entry.path === path)) provenance.push({ path, tag: "default", fromFile: false });
    }
  }
  banks.forEach((bank, index) => {
    if (!isRaw(bank) || isRaw(bank.diffusivity)) return;
    const path = prefix === "banks" ? `banks[${index}].diffusivity.mode` : "bank.diffusivity.mode";
    if (!provenance.some((entry) => entry.path === path)) provenance.push({ path, tag: "default", fromFile: false });
  });
}

function noteEmergencySource(raw: unknown, provenance: ProvenanceEntry[]): void {
  if (!isRaw(raw)) return;
  const banks = Array.isArray(raw.banks) ? raw.banks : [];
  banks.forEach((bank, bankIndex) => {
    if (!isRaw(bank) || !Array.isArray(bank.circuits)) return;
    bank.circuits.forEach((circuit, circuitIndex) => {
      if (!isRaw(circuit) || !isRaw(circuit.cable)) return;
      const cable = circuit.cable;
      if (cable.tempEmergC == null || Object.prototype.hasOwnProperty.call(cable, "tempEmergSource")) return;
      provenance.push({
        path: `banks[${bankIndex}].circuits[${circuitIndex}].cable.tempEmergSource`,
        tag: "default",
        fromFile: false,
      });
    });
  });
}

/** Core spec section 3: a longer comment in a file is kept and flagged. */
function noteLongComments(raw: unknown, warnings: Issue[]): void {
  if (!isRaw(raw)) return;
  const about = isRaw(raw.project) ? raw.project.comments : null;
  if (typeof about === "string" && about.length > PROJECT_COMMENT_LIMIT) {
    warnings.push({ code: "COMMENT_LENGTH", message: `The user comments of the project have ${about.length} characters. The limit is ${PROJECT_COMMENT_LIMIT}. They are kept.`, path: "project.comments" });
  }
  const banks = Array.isArray(raw.banks) ? raw.banks : [raw.bank];
  banks.forEach((bank, bankIndex) => {
    if (!isRaw(bank)) return;
    const at = Array.isArray(raw.banks) ? `banks[${bankIndex}]` : "bank";
    for (const key of ["conduits", "circuits"]) {
      const list = bank[key];
      if (!Array.isArray(list)) continue;
      list.forEach((item, index) => {
        if (!isRaw(item) || typeof item.comment !== "string" || item.comment.length <= COMMENT_LIMIT) return;
        const path = `${at}.${key}[${index}].comment`;
        warnings.push({ code: "COMMENT_LENGTH", message: `The comment at ${path} has ${item.comment.length} characters. The limit is ${COMMENT_LIMIT}. It is kept.`, path });
      });
    }
  });
}

function readRevisionLog(raw: unknown, warnings: Issue[]): RevisionEntry[] {
  if (!isRaw(raw) || !isRaw(raw.project) || !Array.isArray(raw.project.revisionLog)) return [];
  const entries: RevisionEntry[] = [];
  raw.project.revisionLog.forEach((item, index) => {
    const path = `project.revisionLog[${index}]`;
    if (!isRaw(item)) {
      warnings.push({ code: "REVISION", message: "Revision log entry is not an object.", path });
      return;
    }
    entries.push({
      id: typeof item.id === "string" ? item.id : String(index + 1),
      author: typeof item.author === "string" ? item.author : "",
      summary: typeof item.summary === "string" ? item.summary : "",
      reviewStatus: typeof item.reviewStatus === "string" ? item.reviewStatus : null,
      at: typeof item.at === "string" ? item.at : null,
    });
  });
  return entries;
}

function collectUnknown(value: unknown, schema: Schema, path: string, warnings: Issue[]): void {
  if (!isRaw(value)) return;
  for (const key of Object.keys(value)) {
    const field = schema[key];
    const childPath = path ? `${path}.${key}` : key;
    if (!field) {
      warnings.push({ code: "UNKNOWN_FIELD", message: `Unknown field kept at ${childPath}.`, path: childPath });
      continue;
    }
    const child = value[key];
    if (field.object && isRaw(child)) collectUnknown(child, field.object, childPath, warnings);
    if (field.array && field.array !== "opaque" && Array.isArray(child)) {
      child.forEach((item, index) => collectUnknown(item, field.array as Schema, `${childPath}[${index}]`, warnings));
    }
  }
}

function collectProvenance(
  value: unknown,
  schema: Schema,
  path: string,
  provenance: ProvenanceEntry[],
  libraryRefs: LibraryRef[],
): void {
  const presentObject = isRaw(value);
  const parentTag = presentObject ? objectTag(value) : null;
  for (const [key, field] of Object.entries(schema)) {
    const childPath = path ? `${path}.${key}` : key;
    const present = presentObject && Object.prototype.hasOwnProperty.call(value, key);
    if (field.input) {
      if (present) {
        const tag: ProvenanceTag = LIBRARY_KEYS.has(key) ? "library" : parentTag ?? "user";
        provenance.push({ path: childPath, tag, fromFile: true });
        if (LIBRARY_KEYS.has(key) && typeof value[key] === "string") libraryRefs.push({ path: childPath, id: value[key] });
      } else if (field.defaultTag && presentObject) {
        provenance.push({ path: childPath, tag: field.defaultTag, fromFile: false });
      }
    }
    if (!present) continue;
    const child = value[key];
    if (field.object) collectProvenance(child, field.object, childPath, provenance, libraryRefs);
    if (field.array && field.array !== "opaque" && Array.isArray(child)) {
      child.forEach((item, index) => collectProvenance(item, field.array as Schema, `${childPath}[${index}]`, provenance, libraryRefs));
    }
  }
}

function objectTag(value: Record<string, unknown>): ProvenanceTag | null {
  const tag = value.provenance;
  return typeof tag === "string" && isProvenanceTag(tag) ? tag : null;
}

type PathPart = { key: string; index: number | null };

function parsePath(path: string): PathPart[] {
  const parts: PathPart[] = [];
  const re = /([^[.\]]+)|\[(\d+)\]/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(path))) {
    if (match[1]) parts.push({ key: match[1], index: null });
    else if (match[2] && parts.length > 0) parts[parts.length - 1]!.index = Number(match[2]);
  }
  return parts;
}

function writePath(root: Record<string, unknown>, path: string, value: unknown): unknown {
  const parts = parsePath(path);
  let cursor: unknown = root;
  for (let i = 0; i < parts.length - 1; i++) cursor = step(cursor, parts[i]!);
  const last = parts[parts.length - 1]!;
  if (!isRaw(cursor)) throw new Error("path does not land on an object");
  if (last.index == null) {
    const oldValue = cursor[last.key];
    if (value === undefined) delete cursor[last.key];
    else cursor[last.key] = value;
    return oldValue;
  }
  if (!Array.isArray(cursor[last.key])) cursor[last.key] = [];
  const list = cursor[last.key] as unknown[];
  const oldValue = list[last.index];
  list[last.index] = value;
  return oldValue;
}

function step(cursor: unknown, part: PathPart): unknown {
  if (!isRaw(cursor)) throw new Error("path does not land on an object");
  if (part.index == null) {
    if (!isRaw(cursor[part.key])) cursor[part.key] = {};
    return cursor[part.key];
  }
  if (!Array.isArray(cursor[part.key])) cursor[part.key] = [];
  const list = cursor[part.key] as unknown[];
  if (!isRaw(list[part.index])) list[part.index] = {};
  return list[part.index];
}
