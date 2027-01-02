// SPDX-License-Identifier: GPL-3.0-only
/**
 * `.dbank.json` parser. Schema version 1.
 * Bare numbers use the project unit system. Strings may carry an explicit unit.
 * Nothing thermal is invented: missing earth resistivity, concrete resistivity,
 * ambient temperature, or cable build-up is an error. A magnetic steel conduit
 * with no wallRho uses 0.020 K·m/W (owner note, issue #8 comment 7327694084).
 *
 * Core spec sections 3 and 8.
 */

import { outsideConcrete } from "../engine/geometry.ts";
import { defaultAlpha } from "../engine/electrical.ts";
import { isCoreAssembly, resolveCoreAssembly } from "../engine/filler.ts";
import {
  STEEL_WALL_THERMAL_RESISTIVITY_KM_PER_W,
  STEEL_WALL_THERMAL_RESISTIVITY_SOURCE,
} from "../engine/thermal.ts";
import type {
  Arrangement,
  BondingMode,
  CircuitRole,
  Construction,
  DuctMedium,
  Installation,
  Metal,
  MethodId,
  HeatSource,
  NormalizedBank,
  NormalizedCircuit,
  NormalizedConduit,
  NormalizedConductor,
  SolveMode,
} from "../engine/types.ts";
import type { Issue } from "../engine/types.ts";
import { builtInWall, encasedOnly } from "../library/conduits.ts";
import { coreCount } from "./cores.ts";
import { fToC } from "../engine/units.ts";
import { isRaw } from "./raw.ts";

export const SCHEMA_VERSION = 1;
export const FILE_TYPE = "duc.dbank";

export interface ParseResult {
  ok: boolean;
  errors: Issue[];
  warnings: Issue[];
  /** Assumptions created by documented defaults (frequency, load factor, method, mode). */
  assumptions: string[];
  banks: NormalizedBank[];
  project: ProjectHeader | null;
}

export interface ProjectHeader {
  name: string;
  number: string;
  engineer: string;
  /** Free text for the report: sources, assumptions, site standards. */
  comments: string;
  units: "us" | "si";
  codeEdition: string;
  schemaVersion: number;
}

type UnitSystem = "us" | "si";

const LENGTH_SECTION = "section";
const LENGTH_RUN = "run";

export function parseProject(input: unknown): ParseResult {
  const errors: Issue[] = [];
  const warnings: Issue[] = [];
  const assumptions: string[] = [];
  if (!isRaw(input)) {
    return fail(errors, warnings, assumptions, [{ code: "TYPE", message: "Project JSON must be an object." }]);
  }
  const schemaVersion = input.schemaVersion;
  if (schemaVersion !== SCHEMA_VERSION) {
    errors.push({
      code: "SCHEMA_VERSION",
      message: `schemaVersion must be ${SCHEMA_VERSION}. Got ${String(schemaVersion)}.`,
      path: "schemaVersion",
    });
  }
  if (input.fileType != null && input.fileType !== FILE_TYPE) {
    errors.push({
      code: "FILE_TYPE",
      message: `fileType must be ${FILE_TYPE}.`,
      path: "fileType",
    });
  }
  const projectRaw = isRaw(input.project) ? input.project : {};
  const units = projectRaw.units === "si" ? "si" : projectRaw.units === "us" || projectRaw.units == null ? "us" : null;
  if (units == null) {
    errors.push({ code: "UNITS", message: "project.units must be 'us' or 'si'.", path: "project.units" });
  }
  const unitSystem: UnitSystem = units ?? "us";
  if (projectRaw.units == null) {
    assumptions.push("project.units omitted; US customary is the default.");
  }
  const header: ProjectHeader = {
    name: typeof projectRaw.name === "string" ? projectRaw.name : "",
    number: typeof projectRaw.number === "string" ? projectRaw.number : "",
    engineer: typeof projectRaw.engineer === "string" ? projectRaw.engineer : "",
    comments: typeof projectRaw.comments === "string" ? projectRaw.comments : "",
    units: unitSystem,
    codeEdition: typeof projectRaw.codeEdition === "string" ? projectRaw.codeEdition : "NFPA 70-2026",
    schemaVersion: SCHEMA_VERSION,
  };
  const banksRaw = Array.isArray(input.banks) ? input.banks : input.bank != null ? [input.bank] : null;
  if (banksRaw == null) {
    errors.push({ code: "BANKS", message: "A project needs a banks array (or one bank object).", path: "banks" });
    return { ok: false, errors, warnings, assumptions, banks: [], project: header };
  }
  const seen = new Set<string>();
  const ids = new Set<string>();
  const banks: NormalizedBank[] = [];
  banksRaw.forEach((raw, index) => {
    const parsed = parseBank(raw, index, unitSystem, errors, warnings, assumptions);
    if (!parsed) return;
    const key = parsed.name.toLowerCase();
    if (seen.has(key)) {
      errors.push({ code: "BANK_NAME", message: `Bank name '${parsed.name}' is duplicated.`, path: `banks[${index}].name` });
    }
    seen.add(key);
    if (ids.has(parsed.id)) errors.push({ code: "BANK_ID", message: `Two banks have the id '${parsed.id}'. Give each its own.`, path: `banks[${index}].id` });
    ids.add(parsed.id);
    banks.push(parsed);
  });
  return { ok: errors.length === 0, errors, warnings, assumptions, banks, project: header };
}

/** Strip // and block comments so example files can be documented. Strings are preserved. */
export function stripJsonComments(text: string): string {
  let out = "";
  let i = 0;
  let inString = false;
  let escaped = false;
  while (i < text.length) {
    const ch = text[i]!;
    const next = text[i + 1];
    if (inString) {
      out += ch;
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === "\"") inString = false;
      i += 1;
      continue;
    }
    if (ch === "\"") {
      inString = true;
      out += ch;
      i += 1;
      continue;
    }
    if (ch === "/" && next === "/") {
      i += 2;
      while (i < text.length && text[i] !== "\n") i += 1;
      continue;
    }
    if (ch === "/" && next === "*") {
      i += 2;
      while (i < text.length && !(text[i] === "*" && text[i + 1] === "/")) i += 1;
      i += 2;
      continue;
    }
    out += ch;
    i += 1;
  }
  return out;
}

export function parseProjectText(text: string): ParseResult {
  try {
    return parseProject(JSON.parse(stripJsonComments(text)) as unknown);
  } catch (err) {
    return fail([], [], [], [{ code: "JSON", message: err instanceof Error ? err.message : String(err) }]);
  }
}

/** An entered number that has no physical meaning blocks the run of its bank. Null values were reported when they were read. */
function mustBe(errors: Issue[], value: number | null | undefined, rule: "positive" | "zero-up" | "fraction", name: string, path: string): void {
  if (value == null) return;
  if (rule === "positive" ? value > 0 : rule === "zero-up" ? value >= 0 : value >= 0 && value <= 1) return;
  const say = { positive: "above zero", "zero-up": "zero or more", fraction: "from 0 to 1" }[rule];
  errors.push({ code: "RANGE", message: `The ${name} must be ${say}.`, path });
}

/**
 * Conduit center below the top of the envelope, meters, or below grade when there is no envelope.
 * A depth stands in for a missing y, so the drawing and the calculation use one position.
 */
export function conduitY(yM: number | null, depthM: number | null, topDepthM: number | null): number {
  if (depthM != null && (yM == null || topDepthM == null)) return depthM - (topDepthM ?? 0);
  return yM ?? 0;
}

function parseBank(
  raw: unknown,
  index: number,
  units: UnitSystem,
  errors: Issue[],
  warnings: Issue[],
  assumptions: string[],
): NormalizedBank | null {
  const path = `banks[${index}]`;
  if (!isRaw(raw)) {
    errors.push({ code: "BANK", message: "Bank must be an object.", path });
    return null;
  }
  const name = typeof raw.name === "string" ? raw.name.trim() : "";
  if (!name) errors.push({ code: "BANK_NAME", message: "Bank name is required.", path: `${path}.name` });
  const id = typeof raw.id === "string" && raw.id.trim() ? raw.id.trim() : name || `bank-${index + 1}`;
  let method: MethodId = "neher-mcgrath";
  if (raw.method == null) assumptions.push(`Bank ${name || id}: method omitted; Neher-McGrath is the default.`);
  else if (raw.method === "neher-mcgrath" || raw.method === "iec-style") method = raw.method;
  else errors.push({ code: "METHOD", message: "method must be 'neher-mcgrath' or 'iec-style'.", path: `${path}.method` });
  let solveMode: SolveMode = "B";
  if (raw.solveMode == null) assumptions.push(`Bank ${name || id}: solve mode omitted; mode B is the default.`);
  else if (raw.solveMode === "A" || raw.solveMode === "B" || raw.solveMode === "C" || raw.solveMode === "D") solveMode = raw.solveMode;
  else errors.push({ code: "MODE", message: "solveMode must be A, B, C or D.", path: `${path}.solveMode` });

  const termination = raw.terminationLimitC == null ? null : numberAt(raw.terminationLimitC, `${path}.terminationLimitC`, errors);
  mustBe(errors, termination, "positive", "termination limit", `${path}.terminationLimitC`);

  const frequency = raw.frequencyHz == null ? 60 : numberAt(raw.frequencyHz, `${path}.frequencyHz`, errors);
  if (raw.frequencyHz == null) assumptions.push(`Bank ${name || id}: frequency omitted; 60 Hz is used.`);
  const ambient = requiredQuantity(raw.ambientEarthC ?? raw.ambientC, `${path}.ambientEarthC`, errors, (value, unit) => parseTemperature(value, unit, errors, `${path}.ambientEarthC`));
  let installation: Installation = "duct-bank";
  if (raw.installation == null) installation = "duct-bank";
  else if (raw.installation === "duct-bank" || raw.installation === "direct-buried-conduit" || raw.installation === "direct-buried-cable") installation = raw.installation;
  else errors.push({ code: "INSTALLATION", message: "installation is not recognized.", path: `${path}.installation` });

  const earthRho = requiredQuantity(raw.earthRho ?? raw.earthRhoKmPerW, `${path}.earthRho`, errors, (value, unit) => parseRho(value, unit, units, errors, `${path}.earthRho`));
  const concreteGiven = raw.concreteRho ?? raw.concreteRhoKmPerW;
  const concreteRho = installation === "duct-bank" || concreteGiven != null
    ? requiredQuantity(concreteGiven, `${path}.concreteRho`, errors, (value, unit) => parseRho(value, unit, units, errors, `${path}.concreteRho`))
    : earthRho;

  mustBe(errors, frequency, "positive", "frequency", `${path}.frequencyHz`);
  mustBe(errors, earthRho, "positive", "earth thermal resistivity", `${path}.earthRho`);
  if (concreteGiven != null) mustBe(errors, concreteRho, "positive", "concrete thermal resistivity", `${path}.concreteRho`);

  let envelope: NormalizedBank["envelope"] = null;
  if (isRaw(raw.envelope)) {
    const width = requiredLength(raw.envelope.width, `${path}.envelope.width`, units, LENGTH_SECTION, errors);
    const height = requiredLength(raw.envelope.height, `${path}.envelope.height`, units, LENGTH_SECTION, errors);
    const topDepth = requiredLength(raw.envelope.topDepth, `${path}.envelope.topDepth`, units, LENGTH_SECTION, errors);
    mustBe(errors, width, "positive", "envelope width", `${path}.envelope.width`);
    mustBe(errors, height, "positive", "envelope height", `${path}.envelope.height`);
    mustBe(errors, topDepth, "zero-up", "top depth", `${path}.envelope.topDepth`);
    if (width != null && height != null && topDepth != null) envelope = { widthM: width, heightM: height, topDepthM: topDepth };
  } else if (installation === "duct-bank") {
    errors.push({ code: "ENVELOPE", message: "A duct bank needs an envelope (width, height, topDepth).", path: `${path}.envelope` });
  }

  const diffRaw = isRaw(raw.diffusivity) ? raw.diffusivity : null;
  let diffMode: "constant" | "from-rho" = "constant";
  let alpha: number | null = null;
  if (diffRaw) {
    if (diffRaw.mode === "from-rho") diffMode = "from-rho";
    else if (diffRaw.mode === "constant" || diffRaw.mode == null) diffMode = "constant";
    else errors.push({ code: "DIFFUSIVITY", message: "diffusivity.mode must be 'constant' or 'from-rho'.", path: `${path}.diffusivity.mode` });
    if (diffRaw.alphaIn2PerHour != null) alpha = numberAt(diffRaw.alphaIn2PerHour, `${path}.diffusivity.alphaIn2PerHour`, errors);
    mustBe(errors, alpha, "positive", "soil diffusivity", `${path}.diffusivity.alphaIn2PerHour`);
  }

  const heatSources = (Array.isArray(raw.heatSources) ? raw.heatSources : []).flatMap((item, i): HeatSource[] => {
    const at = `${path}.heatSources[${i}]`;
    if (!isRaw(item)) {
      errors.push({ code: "HEAT_SOURCE", message: "A heat source must be an object.", path: at });
      return [];
    }
    const place = (["x", "depth", "diameter"] as const).map((key) => requiredLength(item[key], `${at}.${key}`, units, LENGTH_SECTION, errors));
    mustBe(errors, place[1] ?? null, "positive", "heat source depth", `${at}.depth`);
    mustBe(errors, place[2] ?? null, "positive", "heat source diameter", `${at}.diameter`);
    const id = String(item.id ?? "").trim();
    if (!id) errors.push({ code: "HEAT_SOURCE", message: "A heat source needs a name.", path: `${at}.id` });
    if ((item.heat == null) === (item.surfaceC == null)) {
      errors.push({ code: "HEAT_SOURCE", message: `Give heat source ${id} either its heat per length or its surface temperature, not both.`, path: at });
      return [];
    }
    const wattsPerM = item.heat == null ? null : parseWattsPerMeter(item.heat, `${at}.heat`, errors);
    mustBe(errors, wattsPerM, "zero-up", "heat of the source", `${at}.heat`);
    const surfaceC = item.surfaceC == null ? null : requiredQuantity(item.surfaceC, `${at}.surfaceC`, errors, (value, unit) => parseTemperature(value, unit, errors, `${at}.surfaceC`));
    if (surfaceC != null && ambient != null && surfaceC <= ambient) errors.push({ code: "HEAT_SOURCE", message: `The surface of heat source ${id} must be hotter than the ambient earth.`, path: `${at}.surfaceC` });
    const [xM, depthM, diameterM] = place;
    if (!id || xM == null || depthM == null || diameterM == null || (wattsPerM == null && surfaceC == null)) return [];
    return [{ id, xM, depthM, diameterM, wattsPerM, surfaceC }];
  });
  if (new Set(heatSources.map((item) => item.id)).size < heatSources.length) errors.push({ code: "HEAT_SOURCE", message: "Two heat sources have the same name. Give each its own.", path: `${path}.heatSources` });

  const conduits: NormalizedConduit[] = [];
  const conduitRaw = Array.isArray(raw.conduits) ? raw.conduits : [];
  if (conduitRaw.length === 0 && installation !== "direct-buried-cable") {
    errors.push({ code: "CONDUITS", message: "A bank needs at least one conduit.", path: `${path}.conduits` });
  }
  conduitRaw.forEach((item, i) => {
    const parsed = parseConduit(item, `${path}.conduits[${i}]`, units, installation, envelope?.topDepthM ?? null, errors, warnings, assumptions);
    if (!parsed) return;
    if (conduits.some((other) => other.id === parsed.id)) {
      errors.push({ code: "CONDUIT_ID", message: `Two conduits have the id '${parsed.id}'. Give each its own.`, path: `${path}.conduits[${i}].id` });
    }
    conduits.push(parsed);
  });
  const bare = conduitRaw.flatMap((item) => {
    const placed = isRaw(item) && item.directBuried !== true && encasedOnly(item.typeId) ? conduits.find((conduit) => conduit.id === item.id) : undefined;
    return placed && (installation !== "duct-bank" || !envelope || outsideConcrete(envelope, { ...placed, yM: placed.depthM == null ? placed.yM : placed.depthM - envelope.topDepthM })) ? [placed.id] : [];
  });
  if (bare.length > 0) {
    warnings.push({
      code: "ENCASED_ONLY",
      message: `${bare.length === 1 ? "Conduit" : "Conduits"} ${bare.join(", ")} ${bare.length === 1 ? "is" : "are"} in the earth, and the maker offers this type only for use in concrete.`,
      path: `${path}.conduits`,
    });
  }

  const circuits: NormalizedCircuit[] = [];
  const conductors: NormalizedConductor[] = [];
  const circuitRaw = Array.isArray(raw.circuits) ? raw.circuits : [];
  if (circuitRaw.length === 0) errors.push({ code: "CIRCUITS", message: "A bank needs at least one circuit.", path: `${path}.circuits` });
  circuitRaw.forEach((item, i) => {
    const at = `${path}.circuits[${i}]`;
    const before = circuits.length;
    parseCircuit(item, at, units, installation, conduits, errors, assumptions, circuits, conductors, termination, frequency ?? 60);
    const added = circuits[before];
    if (!added) return;
    if (circuits.slice(0, before).some((other) => other.id === added.id)) {
      errors.push({ code: "CIRCUIT_ID", message: `Two circuits have the id '${added.id}'. Give each its own.`, path: `${at}.id` });
    }
    // One message names a conduit that does not exist, however many conductors are in it.
    const lost = new Set(conductors.filter((item) => item.circuitId === added.id && !conduits.some((conduit) => conduit.id === item.conduitId)).map((item) => item.conduitId));
    for (const conduitId of lost) if (conduitId) errors.push({ code: "CONDUIT_REF", message: `Circuit ${added.id} is in conduit '${conduitId}', which is not in this bank.`, path: `${at}.conduitId` });
    const limit = conductors.find((item) => item.circuitId === added.id)?.tempNormalC;
    if (limit != null && ambient != null && limit <= ambient) {
      errors.push({ code: "TEMP_LIMIT", message: `The normal temperature of circuit ${added.id} (${limit} °C) must be above the ambient earth temperature (${ambient} °C).`, path: `${at}.cable.tempNormalC` });
    }
  });

  if (ambient == null || earthRho == null || concreteRho == null || frequency == null) return null;
  return {
    id,
    name: name || id,
    method,
    solveMode,
    ...(termination != null ? { terminationLimitC: termination } : {}),
    frequencyHz: frequency,
    ambientEarthC: ambient,
    earthRhoKmPerW: earthRho,
    concreteRhoKmPerW: concreteRho,
    diffusivity: { mode: diffMode, alphaIn2PerHour: alpha },
    envelope,
    installation,
    ...(heatSources.length > 0 ? { heatSources } : {}),
    conduits,
    circuits,
    conductors,
  };
}

function parseConduit(
  raw: unknown,
  path: string,
  units: UnitSystem,
  installation: Installation,
  topDepthM: number | null,
  errors: Issue[],
  warnings: Issue[],
  assumptions: string[],
): NormalizedConduit | null {
  if (!isRaw(raw)) {
    errors.push({ code: "CONDUIT", message: "Conduit must be an object.", path });
    return null;
  }
  const id = typeof raw.id === "string" ? raw.id : "";
  if (!id) errors.push({ code: "CONDUIT_ID", message: "Conduit id is required.", path: `${path}.id` });
  const x = requiredLength(raw.x, `${path}.x`, units, LENGTH_SECTION, errors);
  const yGiven = raw.y == null ? null : requiredLength(raw.y, `${path}.y`, units, LENGTH_SECTION, errors);
  const depth = raw.depth == null ? null : requiredLength(raw.depth, `${path}.depth`, units, LENGTH_SECTION, errors);
  if (raw.directBuried === true) {
    if (x == null || (yGiven == null && depth == null)) {
      if (x != null) errors.push({ code: "CONDUIT_DEPTH", message: `${id || path} needs a depth.`, path: `${path}.depth` });
      return null;
    }
    const y = conduitY(yGiven, depth, topDepthM);
    return {
      id: id || path, xM: x, yM: y, depthM: depth ?? (topDepthM == null ? y : null), innerDiameterM: 0, outerDiameterM: 0, wallRhoKmPerW: 0,
      metallic: false, magnetic: false, pipeLossFactor: null, ductMedium: "nonmetallic-in-concrete", directBuried: true,
    };
  }
  const inner = requiredLength(raw.innerDiameter ?? raw.idIn, `${path}.innerDiameter`, units, LENGTH_SECTION, errors);
  const wall = raw.wallThickness == null ? null : requiredLength(raw.wallThickness, `${path}.wallThickness`, units, LENGTH_SECTION, errors);
  const outerExplicit = raw.outerDiameter == null ? null : requiredLength(raw.outerDiameter, `${path}.outerDiameter`, units, LENGTH_SECTION, errors);
  const outer = outerExplicit ?? (inner != null && wall != null ? inner + 2 * wall : null);
  if (outer == null) errors.push({ code: "CONDUIT_OD", message: "Conduit needs outerDiameter or wallThickness.", path });
  const y = conduitY(yGiven, depth, topDepthM);
  if (yGiven != null && depth != null && topDepthM != null && Math.abs(depth - topDepthM - yGiven) > 1e-4) {
    errors.push({ code: "CONDUIT_DEPTH", message: `Conduit ${id} has a y and a depth that give two different positions. Remove one of them.`, path: `${path}.depth` });
  }
  mustBe(errors, inner, "positive", "conduit inside diameter", `${path}.innerDiameter`);
  if (inner != null && outer != null && outer < inner) {
    errors.push({ code: "CONDUIT_OD", message: `Conduit ${id} has an outside diameter smaller than its inside diameter.`, path });
  }
  // A missing metallic flag is treated as metallic [N29].
  const metallic = raw.metallic == null ? true : Boolean(raw.metallic);
  const magnetic = raw.magnetic == null ? metallic : Boolean(raw.magnetic);
  if (raw.metallic == null && installation !== "direct-buried-cable") {
    warnings.push({
      code: "METALLIC_DEFAULTED",
      message: `Conduit ${id || path} has no metallic flag. It is treated as metallic [N29].`,
      path,
    });
  }
  const suppliedRho = raw.wallRho ?? raw.wallThermalResistivity;
  let wallRho: number | null;
  if (suppliedRho == null && magnetic) {
    wallRho = STEEL_WALL_THERMAL_RESISTIVITY_KM_PER_W;
    assumptions.push(
      `Conduit ${id || path}: wallRho omitted on magnetic steel. 0.020 K·m/W (2.0 °C·cm/W) is used. ${STEEL_WALL_THERMAL_RESISTIVITY_SOURCE}.`,
    );
  } else if (suppliedRho == null && !metallic && builtInWall(raw.typeId) != null) {
    const wall = builtInWall(raw.typeId)!;
    wallRho = wall.rho;
    if (!assumptions.includes(wall.line)) assumptions.push(wall.line);
  } else {
    wallRho = requiredQuantity(suppliedRho, `${path}.wallRho`, errors, (value, unit) => parseRho(value, unit, units, errors, `${path}.wallRho`));
  }
  let ductMedium: DuctMedium = "nonmetallic-in-concrete";
  if (raw.ductMedium === "metallic" || raw.ductMedium === "nonmetallic-in-air" || raw.ductMedium === "nonmetallic-in-concrete") {
    ductMedium = raw.ductMedium;
  } else if (magnetic || metallic) ductMedium = "metallic";
  else if (installation === "direct-buried-conduit") ductMedium = "nonmetallic-in-concrete";
  const pipe = raw.pipeLossFactor == null ? null : numberAt(raw.pipeLossFactor, `${path}.pipeLossFactor`, errors);
  mustBe(errors, wallRho, installation === "direct-buried-cable" ? "zero-up" : "positive", "duct wall thermal resistivity", `${path}.wallRho`);
  mustBe(errors, pipe, "zero-up", "conduit loss factor", `${path}.pipeLossFactor`);
  if (x == null || (raw.y != null && yGiven == null) || inner == null || outer == null || wallRho == null) return null;
  return {
    id: id || path,
    xM: x,
    yM: y,
    depthM: depth,
    innerDiameterM: inner,
    outerDiameterM: outer,
    wallRhoKmPerW: wallRho,
    metallic,
    magnetic,
    pipeLossFactor: pipe,
    ductMedium,
    directBuried: false,
  };
}

function parseCircuit(
  raw: unknown,
  path: string,
  units: UnitSystem,
  installation: Installation,
  conduits: NormalizedConduit[],
  errors: Issue[],
  assumptions: string[],
  circuits: NormalizedCircuit[],
  conductors: NormalizedConductor[],
  termination: number | null,
  frequencyHz: number,
): void {
  if (!isRaw(raw)) {
    errors.push({ code: "CIRCUIT", message: "Circuit must be an object.", path });
    return;
  }
  const id = typeof raw.id === "string" ? raw.id : "";
  if (!id) errors.push({ code: "CIRCUIT_ID", message: "Circuit id is required.", path: `${path}.id` });
  const role = parseRole(raw.role, path, errors);
  const current = raw.currentA == null && raw.current == null ? null : numberAt(raw.currentA ?? raw.current, `${path}.currentA`, errors);
  const temperature = raw.temperatureC == null ? null : numberAt(raw.temperatureC, `${path}.temperatureC`, errors);
  let loadFactor = 1;
  if (raw.loadFactor == null) assumptions.push(`Circuit ${id || path}: load factor omitted; 1.0 (steady peak) is used.`);
  else loadFactor = parseLoadFactor(raw.loadFactor, `${path}.loadFactor`, errors) ?? 1;
  if (raw.lossFactor != null && raw.mu != null && Number(raw.lossFactor) !== Number(raw.mu)) {
    errors.push({ code: "LOSS_FACTOR", message: "lossFactor and mu are both set and they differ. Use one explicit loss factor.", path: `${path}.lossFactor` });
  }
  const lossFactor = raw.lossFactor == null && raw.mu == null
    ? null
    : numberAt(raw.lossFactor ?? raw.mu, `${path}.lossFactor`, errors);
  const share = raw.share == null ? 1 : numberAt(raw.share, `${path}.share`, errors) ?? 1;
  mustBe(errors, current, "zero-up", "current", `${path}.currentA`);
  const required = raw.requiredA == null ? null : numberAt(raw.requiredA, `${path}.requiredA`, errors);
  mustBe(errors, required, "positive", "feeder amps", `${path}.requiredA`);
  mustBe(errors, lossFactor, "fraction", "loss factor", `${path}.lossFactor`);
  mustBe(errors, share, "positive", "share", `${path}.share`);
  const bonding = parseBonding(raw.bonding, path, errors);
  const runLength = raw.runLength == null ? null : requiredLength(raw.runLength, `${path}.runLength`, units, LENGTH_RUN, errors);
  const imbalance = raw.minorSectionImbalance == null ? null : numberAt(raw.minorSectionImbalance, `${path}.minorSectionImbalance`, errors);
  const arrangement = parseArrangement(raw.arrangement, path, errors);
  const phaseSpacing = raw.phaseSpacing == null ? null : requiredLength(raw.phaseSpacing, `${path}.phaseSpacing`, units, LENGTH_SECTION, errors);
  const construction: Construction = raw.construction === "3/C" || raw.construction === "4/C" ? raw.construction : "1/C";
  const multi = construction !== "1/C";
  const overall = raw.overallDiameter == null ? null : requiredLength(raw.overallDiameter, `${path}.overallDiameter`, units, LENGTH_SECTION, errors);
  const home = typeof raw.conduitId === "string" ? raw.conduitId : installation === "direct-buried-cable" ? "" : conduits[0]?.id ?? "";
  if (!home && installation !== "direct-buried-cable") {
    errors.push({ code: "CONDUIT_REF", message: `Circuit ${id} needs a conduitId.`, path });
  }

  mustBe(errors, runLength, "zero-up", "run length", `${path}.runLength`);
  mustBe(errors, imbalance, "fraction", "minor-section imbalance", `${path}.minorSectionImbalance`);
  mustBe(errors, phaseSpacing, "positive", "phase spacing", `${path}.phaseSpacing`);
  mustBe(errors, overall, "positive", "overall diameter", `${path}.overallDiameter`);

  const cable = isRaw(raw.cable) ? raw.cable : null;
  if (!cable) {
    errors.push({ code: "CABLE", message: `Circuit ${id} needs a cable object.`, path: `${path}.cable` });
    return;
  }
  const material: Metal = cable.material === "Al" ? "Al" : cable.material === "Cu" ? "Cu" : "Cu";
  if (cable.material !== "Cu" && cable.material !== "Al") {
    errors.push({ code: "MATERIAL", message: "cable.material must be Cu or Al.", path: `${path}.cable.material` });
  }
  const sizeKcmil = cable.sizeKcmil == null ? null : numberAt(cable.sizeKcmil, `${path}.cable.sizeKcmil`, errors);
  const layFactor = cable.layFactor == null ? 1 : numberAt(cable.layFactor, `${path}.cable.layFactor`, errors) ?? 1;
  const ks = cable.ks == null ? 1 : numberAt(cable.ks, `${path}.cable.ks`, errors) ?? 1;
  const kp = cable.kp == null ? 1 : numberAt(cable.kp, `${path}.cable.kp`, errors) ?? 1;
  const alpha = cable.alphaPerC == null ? defaultAlpha(material) : numberAt(cable.alphaPerC, `${path}.cable.alphaPerC`, errors) ?? defaultAlpha(material);
  const rdc20 = cable.rdc20 == null ? null : parseResistancePerM(cable.rdc20, `${path}.cable.rdc20`, units, errors);
  const conductorDiameter = requiredLength(cable.conductorDiameter, `${path}.cable.conductorDiameter`, units, LENGTH_SECTION, errors);
  const insulationOuter = cable.insulationOuterDiameter != null
    ? requiredLength(cable.insulationOuterDiameter, `${path}.cable.insulationOuterDiameter`, units, LENGTH_SECTION, errors)
    : conductorDiameter != null && cable.insulationThickness != null
      ? conductorDiameter + 2 * (requiredLength(cable.insulationThickness, `${path}.cable.insulationThickness`, units, LENGTH_SECTION, errors) ?? 0)
      : null;
  if (insulationOuter == null) errors.push({ code: "INSULATION", message: "Cable needs insulationOuterDiameter or insulationThickness.", path });
  const jacketThickness = cable.jacketThickness == null ? 0 : requiredLength(cable.jacketThickness, `${path}.cable.jacketThickness`, units, LENGTH_SECTION, errors) ?? 0;
  const jacketOuter = cable.jacketOuterDiameter != null
    ? requiredLength(cable.jacketOuterDiameter, `${path}.cable.jacketOuterDiameter`, units, LENGTH_SECTION, errors)
    : insulationOuter != null ? insulationOuter + 2 * jacketThickness : null;
  const insRho = requiredQuantity(cable.insulationRho, `${path}.cable.insulationRho`, errors, (value, unit) => parseRho(value, unit, units, errors, `${path}.cable.insulationRho`));
  const jacketRho = cable.jacketRho == null
    ? insRho
    : requiredQuantity(cable.jacketRho, `${path}.cable.jacketRho`, errors, (value, unit) => parseRho(value, unit, units, errors, `${path}.cable.jacketRho`));
  const ownLimit = numberAt(cable.tempNormalC, `${path}.cable.tempNormalC`, errors);
  const tempEmerg = cable.tempEmergC == null ? null : numberAt(cable.tempEmergC, `${path}.cable.tempEmergC`, errors);
  const emergSource: NormalizedConductor["tempEmergSource"] =
    cable.tempEmergSource === "datasheet" || cable.tempEmergSource === "default-standard" || cable.tempEmergSource === "user"
      ? cable.tempEmergSource
      : tempEmerg == null ? null : "user";
  const layerRaw = isRaw(cable.metallicLayer) ? cable.metallicLayer : isRaw(cable.shield) ? cable.shield : null;
  let shield: NormalizedConductor["shield"] = null;
  let shieldThicknessM = 0;
  if (layerRaw) {
    const form = layerRaw.form === "wires" || layerRaw.form === "concentric-neutral" ? "wires" : "tape";
    const thickness = layerRaw.thickness == null ? null : requiredLength(layerRaw.thickness, `${path}.cable.shield.thickness`, units, LENGTH_SECTION, errors);
    const wireSize = layerRaw.wireSize == null && layerRaw.wireDiameter == null
      ? null
      : requiredLength(layerRaw.wireSize ?? layerRaw.wireDiameter, `${path}.cable.shield.wireSize`, units, LENGTH_SECTION, errors);
    const build = wireSize ?? thickness;
    const meanExplicit = layerRaw.meanDiameter == null ? null : requiredLength(layerRaw.meanDiameter, `${path}.cable.shield.meanDiameter`, units, LENGTH_SECTION, errors);
    const mean = meanExplicit ?? (insulationOuter != null && build != null ? insulationOuter + build : null);
    if (mean == null) {
      errors.push({ code: "SHIELD", message: "A metallic shield or neutral layer needs meanDiameter or thickness.", path: `${path}.cable.shield` });
    }
    const sRdc = layerRaw.rdc20 == null ? null : parseResistancePerM(layerRaw.rdc20, `${path}.cable.shield.rdc20`, units, errors);
    if (sRdc == null) {
      errors.push({ code: "SHIELD", message: "A metallic shield or neutral layer needs rdc20.", path: `${path}.cable.shield.rdc20` });
    }
    const sAlpha = layerRaw.alphaPerC == null ? 0.00393 : numberAt(layerRaw.alphaPerC, `${path}.cable.shield.alphaPerC`, errors) ?? 0.00393;
    if (mean != null && sRdc != null) {
      shield = { form, meanDiameterM: mean, thicknessM: thickness, wireDiameterM: wireSize, rdc20OhmPerM: sRdc, alphaPerC: sAlpha };
      shieldThicknessM = build ?? 0;
    }
  }
  const metallicOuter = shield == null ? null : shield.meanDiameterM + shieldThicknessM;
  const jacketInner = insulationOuter == null
    ? metallicOuter
    : metallicOuter == null
      ? insulationOuter
      : Math.max(insulationOuter, metallicOuter);
  const jacketOuterResolved = cable.jacketOuterDiameter != null
    ? jacketOuter
    : jacketInner == null ? null : jacketInner + 2 * jacketThickness;
  // Terminations limit low-voltage cable. Older files do not give the class, and there an unshielded cable counts as one.
  const lowVoltage = cable.voltageClass != null ? cable.voltageClass === "LV" : shield == null;
  const capped = termination != null && lowVoltage && ownLimit != null && termination < ownLimit;
  const tempNormal = capped ? termination : ownLimit;
  if (conductorDiameter == null || insulationOuter == null || jacketInner == null || jacketOuterResolved == null || insRho == null || jacketRho == null || tempNormal == null) return;

  const at = (key: string) => `${path}.cable.${key}`;
  mustBe(errors, sizeKcmil, "positive", "conductor size", at("sizeKcmil"));
  mustBe(errors, layFactor, "positive", "lay factor", at("layFactor"));
  mustBe(errors, ks, "zero-up", "ks", at("ks"));
  mustBe(errors, kp, "zero-up", "kp", at("kp"));
  mustBe(errors, alpha, "positive", "conductor temperature coefficient", at("alphaPerC"));
  mustBe(errors, rdc20, "positive", "conductor DC resistance", at("rdc20"));
  mustBe(errors, insRho, "positive", "insulation thermal resistivity", at("insulationRho"));
  mustBe(errors, jacketRho, "positive", "jacket thermal resistivity", at("jacketRho"));
  mustBe(errors, conductorDiameter, "positive", "conductor diameter", at("conductorDiameter"));
  mustBe(errors, jacketThickness, "zero-up", "jacket thickness", at("jacketThickness"));
  mustBe(errors, shield?.rdc20OhmPerM, "positive", "shield DC resistance", at("shield.rdc20"));
  mustBe(errors, shield?.meanDiameterM, "positive", "shield mean diameter", at("shield.meanDiameter"));
  if (insulationOuter <= conductorDiameter) {
    errors.push({ code: "INSULATION", message: `The insulation of circuit ${id} must be larger across than its conductor.`, path: at("insulationOuterDiameter") });
  }
  // The outside of a multiconductor cable is its overall diameter, so the core has no jacket of its own to compare.
  if (construction === "1/C" && jacketOuterResolved < insulationOuter - 1e-6) {
    errors.push({ code: "JACKET", message: `The jacket of circuit ${id} is smaller across than its insulation.`, path: at("jacketOuterDiameter") });
  }

  const phaseCount = raw.phases == null ? 3 : numberAt(raw.phases, `${path}.phases`, errors) ?? 3;
  if (!Number.isInteger(phaseCount) || phaseCount < 1) {
    errors.push({ code: "PHASES", message: "phases must be a whole number of 1 or more.", path: `${path}.phases` });
    return;
  }
  if (multi && phaseCount > 3) {
    errors.push({ code: "PHASES", message: `Circuit ${id || path} has a ${construction} cable, which takes 1, 2, or 3 phases.`, path: `${path}.phases` });
    return;
  }
  if (multi && shield && (construction === "4/C" || phaseCount !== 3)) {
    errors.push(construction === "4/C"
      ? { code: "SHIELD", message: `Circuit ${id || path} has a 4/C cable with shields, which is not calculated. Only unshielded 4/C cable is.`, path: `${path}.cable` }
      : { code: "PHASES", message: `Circuit ${id || path} has a shielded 3/C cable, which is calculated as three-phase only. Set its phases to three-phase.`, path: `${path}.phases` });
    return;
  }
  const placements = Array.isArray(raw.placements) ? raw.placements : null;
  const sets = raw.sets == null ? 1 : numberAt(raw.sets, `${path}.sets`, errors) ?? 1;
  if (!Number.isInteger(sets) || sets < 1) {
    errors.push({ code: "SETS", message: "sets (parallel conductors per phase) must be a whole number of 1 or more.", path: `${path}.sets` });
    return;
  }
  if (sets > 1 && placements && construction === "1/C" && installation !== "direct-buried-cable") {
    const phases = placements.filter((place) => isRaw(place) && (place.kind == null || place.kind === "phase") && place.phase !== "N") as Record<string, unknown>[];
    const cells = new Set(phases.map((place) => `${String(place.phase)}|${String(place.set)}`));
    const whole = phases.every((place) => Number.isInteger(place.set) && Number(place.set) >= 1 && Number(place.set) <= sets);
    if (!whole || phases.length !== phaseCount * sets || cells.size !== phases.length) {
      errors.push({ code: "SETS", message: `The placements must name each of the ${phaseCount} phases once in each of the ${sets} sets.`, path: `${path}.placements` });
      return;
    }
  } else if (sets > 1 && (multi || installation === "direct-buried-cable")) {
    errors.push({
      code: "SETS",
      message: "sets applies to single conductors in conduit. Enter parallel multiconductor or direct-buried cables as separate circuits.",
      path: `${path}.sets`,
    });
    return;
  }
  const enteredLoss = raw.dielectricLoss ?? cable.dielectricLoss ?? cable.wd;
  const lossSource = (source: string) => [["permittivity", "permittivity"], ["insulationLossFactor", "loss factor"]].flatMap(([key, name]) => (cable[`${key}Source`] === source ? [name!] : [])).join(" and ");
  const [listed, typical] = [lossSource("listed"), lossSource("typical")];
  const insulated = enteredLoss == null && shield != null ? dielectricOf(cable, frequencyHz, units, path, errors) : null;
  const dielectricWPerM = insulated ? insulated.wattsPerM : parseWattsPerMeter(enteredLoss ?? 0, `${path}.dielectricLoss`, errors) ?? 0;
  mustBe(errors, dielectricWPerM, "zero-up", "dielectric loss", `${path}.dielectricLoss`);
  let neutralFraction = 0;
  let neutralA: number | null = null;
  const fault = (code: string, message: string, key: string) => errors.push({ code, message, path: `${path}.neutral.${key}` });
  if (isRaw(raw.neutral) && raw.neutral.currentCarrying === true && phaseCount >= coreCount({ construction }) && multi) {
    fault("NEUTRAL_CORE", `Circuit ${id || path} is three-phase on a 3/C cable, so no conductor is left for a neutral with current. Choose a 4/C cable, or take the neutral current off.`, "currentCarrying");
  } else if (isRaw(raw.neutral) && raw.neutral.currentCarrying === true && raw.neutral.currentA != null) {
    neutralA = numberAt(raw.neutral.currentA, `${path}.neutral.currentA`, errors);
    mustBe(errors, neutralA, "zero-up", "neutral current", `${path}.neutral.currentA`);
    if (raw.neutral.currentFraction != null) fault("NEUTRAL_CURRENT", `Give the neutral current of circuit ${id || path} in amps or as a part of the phase current, not both.`, "currentA");
    if (phaseCount === 1) fault("NEUTRAL_CURRENT", `Circuit ${id || path} is line to neutral, so its neutral carries the line current. Give the neutral current as a part of it, not in amps.`, "currentA");
  } else if (isRaw(raw.neutral) && raw.neutral.currentCarrying === true) {
    neutralFraction = raw.neutral.currentFraction == null ? 1 : numberAt(raw.neutral.currentFraction, `${path}.neutral.currentFraction`, errors) ?? 1;
    if (!(neutralFraction >= 0)) {
      errors.push({ code: "NEUTRAL_FRACTION", message: "Neutral current fraction must be zero or positive.", path: `${path}.neutral.currentFraction` });
      neutralFraction = 0;
    }
  }
  const notes: string[] = [];
  if (capped) notes.push(`Circuit ${id || path}: rated at ${termination} °C, the termination limit of the bank [NEC 110.14(C)], not at the ${ownLimit} °C of its cable.`);
  if (isRaw(raw.neutral) && raw.neutral.size != null && !isRaw(raw.neutral.cable) && !multi) notes.push(`Circuit ${id || path}: the neutral size ${String(raw.neutral.size)} has no cable with it, so the neutral is calculated as the phase cable.`);
  if (insulated && insulated.wattsPerM > 0) notes.push(`Circuit ${id || path}: dielectric loss of ${(insulated.wattsPerM * 0.3048).toFixed(3)} W/ft in each phase, at the rated ${insulated.kv} kV and ${frequencyHz} Hz, with permittivity ${insulated.permittivity} and loss factor ${insulated.lossFactor}. It is steady heat, whatever the load.`);
  if (phaseCount === 1) notes.push(`Circuit ${id || path}: single-phase, line to neutral. ${neutralFraction > 0 ? "The neutral is a loaded conductor. " : ""}Proximity effect between the line and the neutral is not counted.`);
  if (phaseCount === 2) notes.push(`Circuit ${id || path}: single-phase, line to line, with two loaded conductors in each ${multi ? "cable" : "set"}. Proximity effect uses the three-phase formula.`);
  if (neutralA != null) notes.push(`Circuit ${id || path}: the neutral carries ${neutralA} A whatever the phases carry${sets > 1 ? ", in each set" : ""}.`);
  if (construction === "4/C" && !(neutralFraction > 0) && !(neutralA != null && neutralA > 0)) notes.push(`Circuit ${id || path}: ${phaseCount === 3 ? "the neutral of its 4/C cable carries no current" : `the ${phaseCount === 2 ? "two" : "three"} other conductors of its 4/C cable carry no current`}.`);
  const conductorIds: string[] = [];
  const baseCable = {
    circuitId: id || path,
    material,
    sizeKcmil,
    layFactor,
    ks,
    kp,
    alphaPerC: alpha,
    rdc20OhmPerM: rdc20,
    conductorDiameterM: conductorDiameter,
    insulationOuterDiameterM: insulationOuter,
    jacketInnerDiameterM: jacketInner,
    jacketOuterDiameterM: jacketOuterResolved,
    insulationRhoKmPerW: insRho,
    jacketRhoKmPerW: jacketRho,
    tempNormalC: tempNormal,
    tempEmergC: tempEmerg,
    tempEmergSource: emergSource,
    shield,
  };
  const circuitBurial = isRaw(raw.burial) ? raw.burial : null;
  const defaultDepth = installation === "direct-buried-cable"
    ? requiredLength(circuitBurial?.depth ?? raw.depth, `${path}.burial.depth`, units, LENGTH_SECTION, errors)
    : null;
  const defaultX = installation === "direct-buried-cable"
    ? requiredLength(circuitBurial?.x ?? raw.x ?? 0, `${path}.burial.x`, units, LENGTH_SECTION, errors)
    : 0;
  const defaultY = installation === "direct-buried-cable"
    ? requiredLength(circuitBurial?.y ?? raw.y ?? 0, `${path}.burial.y`, units, LENGTH_SECTION, errors)
    : 0;
  if (installation === "direct-buried-cable" && defaultDepth == null) return;

  const pushConductor = (kind: "phase" | "neutral" | "ground", phase: string | null, conduitId: string, index: number, ownShield: NormalizedConductor["shield"], set?: number, own?: NormalizedConductor | null) => {
    const cid = `${id}.${kind}.${index + 1}`;
    conductors.push({ ...baseCable, ...own, id: cid, conduitId, kind, phase, shield: ownShield, ...(set == null ? {} : { set }) });
    conductorIds.push(cid);
  };
  /** A neutral with a cable of its own, read in the same way as the cable of a circuit. */
  const ownNeutral = (circuit: Record<string, unknown>, own: Record<string, unknown>): NormalizedConductor | null => {
    const read: NormalizedConductor[] = [];
    parseCircuit({ id, cable: own, construction: "1/C", conduitId: conduits[0]?.id ?? "-", phases: 1, loadFactor: circuit.loadFactor, role: "solve-for" }, `${path}.neutral`, units, "duct-bank", conduits, errors, [], [], read, termination, frequencyHz);
    return read[0] ?? null;
  };
  const neutralPlaces = new Map<number, string>();
  if (placements) {
    placements.forEach((place, pIndex) => {
      if (!isRaw(place)) return;
      // With circuit.neutral given, a neutral placement only says where that neutral is.
      if (isRaw(raw.neutral) && (place.kind === "neutral" || (place.kind == null && place.phase === "N"))) {
        if (typeof place.conduitId === "string") neutralPlaces.set(typeof place.set === "number" ? place.set : 1, place.conduitId);
        return;
      }
      const kind = place.kind === "neutral" || place.kind === "ground" ? place.kind : "phase";
      const phase = typeof place.phase === "string" ? place.phase : kind === "neutral" ? "N" : phaseLetter(pIndex);
      let conduitId = typeof place.conduitId === "string" ? place.conduitId : home;
      if (installation === "direct-buried-cable") {
        const depth = place.depth == null ? defaultDepth : requiredLength(place.depth, `${path}.placements[${pIndex}].depth`, units, LENGTH_SECTION, errors);
        const x = place.x == null ? defaultX : requiredLength(place.x, `${path}.placements[${pIndex}].x`, units, LENGTH_SECTION, errors);
        const y = place.y == null ? defaultY : requiredLength(place.y, `${path}.placements[${pIndex}].y`, units, LENGTH_SECTION, errors);
        if (depth == null || x == null || y == null) return;
        conduitId = directBuriedConduitId(conduits, id || path, x, y, depth);
      }
      pushConductor(kind, phase, conduitId, pIndex, kind === "ground" ? null : shield, kind === "phase" && sets > 1 ? Number(place.set) : undefined);
    });
  } else if (installation === "direct-buried-cable" && defaultDepth != null && defaultX != null && defaultY != null) {
    const conduitId = directBuriedConduitId(conduits, id || path, defaultX, defaultY, defaultDepth);
    for (let p = 0; p < phaseCount; p++) pushConductor("phase", phaseLetter(p), conduitId, p, shield);
  } else {
    for (let p = 0; p < phaseCount * sets; p++) pushConductor("phase", phaseLetter(p % phaseCount), home, p, shield);
  }
  const neutralLoaded = neutralFraction > 0 || neutralA != null;
  const neutralInWires = shield?.form === "wires" && neutralLoaded;
  if (neutralLoaded && !neutralInWires) {
    const own = conductors.filter((c) => c.circuitId === (id || path) && c.kind === "phase");
    const conduitId = !multi && isRaw(raw.neutral) && typeof raw.neutral.conduitId === "string"
      ? raw.neutral.conduitId
      : (own.find((c) => c.phase === "A" && (c.set ?? 1) === 1) ?? own[0])?.conduitId ?? home;
    const own1 = !multi && isRaw(raw.neutral) && isRaw(raw.neutral.cable) ? ownNeutral(raw, raw.neutral.cable) : null;
    for (let s = 0; s < sets; s++) pushConductor("neutral", "N", neutralPlaces.get(s + 1) ?? conduitId, s, shield?.form === "wires" ? shield : null, sets > 1 ? s + 1 : undefined, own1);
  }
  circuits.push({
    id: id || path,
    role,
    currentA: current ?? (required != null && role !== "fixed-temperature" ? required / sets : null),
    ...(required != null ? { requiredA: required } : {}),
    temperatureC: temperature,
    loadFactor,
    lossFactor,
    neutralFraction,
    ...(neutralA == null ? {} : { neutralA }),
    dielectricWPerM,
    share,
    sets,
    bonding,
    runLengthM: runLength,
    minorSectionImbalance: imbalance,
    arrangement,
    arrangementEntered: raw.arrangement != null,
    ...(notes.length > 0 ? { notes } : {}),
    ...(phaseCount === 1 ? { singlePhase: true as const } : {}),
    ...(insulated && insulated.wattsPerM > 0 && listed ? { dielectricListed: listed } : {}),
    ...(insulated && insulated.wattsPerM > 0 && typical ? { dielectricTypical: typical } : {}),
    ...(enteredLoss == null && !insulated && shield != null && (cable.ratedKv != null ? Number(cable.ratedKv) >= 15 : (insulationOuter - conductorDiameter) / 2 > THICK_INSULATION_M) ? { dielectricMissing: true as const } : {}),
    ...(termination == null && lowVoltage && ownLimit != null && ownLimit > 75 ? { terminationOpen: true as const } : {}),
    phaseSpacingM: phaseSpacing,
    construction,
    overallDiameterM: overall,
    coreAssembly: coreAssemblyOf(construction, cable.coreAssembly, shield?.form ?? null, path, errors),
    conductorIds,
  });
}

/**
 * Dielectric loss of one shielded core, W/m: 2πf · C · U0² · tan δ, with
 * C = 2π·ε0·ε / ln(D/d) and U0 the rated voltage to ground [IEC 60287-1-1; N1].
 */
function dielectricOf(cable: Record<string, unknown>, frequencyHz: number, units: UnitSystem, path: string, errors: Issue[]): { wattsPerM: number; kv: number; permittivity: number; lossFactor: number } | null {
  if (["ratedKv", "dielectricInnerDiameter", "dielectricOuterDiameter", "permittivity", "insulationLossFactor"].some((key) => cable[key] == null)) return null;
  const at = (key: string) => `${path}.cable.${key}`;
  const [inner, outer] = ["dielectricInnerDiameter", "dielectricOuterDiameter"].map((key) => requiredLength(cable[key], at(key), units, LENGTH_SECTION, errors));
  const [kv, permittivity, lossFactor] = ["ratedKv", "permittivity", "insulationLossFactor"].map((key) => numberAt(cable[key], at(key), errors));
  mustBe(errors, kv, "positive", "rated voltage", at("ratedKv"));
  mustBe(errors, permittivity, "positive", "insulation permittivity", at("permittivity"));
  mustBe(errors, lossFactor, "fraction", "insulation loss factor", at("insulationLossFactor"));
  if (inner == null || outer == null || kv == null || permittivity == null || lossFactor == null) return null;
  if (!(inner > 0 && outer > inner)) {
    errors.push({ code: "INSULATION", message: "The diameter over the insulation must be larger than the diameter under it.", path: at("dielectricOuterDiameter") });
    return null;
  }
  const farads = (2 * Math.PI * 8.8541878e-12 * permittivity) / Math.log(outer / inner);
  return { wattsPerM: 2 * Math.PI * frequencyHz * farads * ((kv * 1000) ** 2 / 3) * lossFactor, kv, permittivity, lossFactor };
}

/** Insulation with its semiconducting layers, on 15 kV cable and up. In the library the thickest 8 kV cable has 0.186 in and the thinnest 15 kV cable 0.216 in. */
const THICK_INSULATION_M = 0.201 * 0.0254;

function coreAssemblyOf(
  construction: Construction,
  explicit: unknown,
  shieldForm: "tape" | "wires" | null,
  path: string,
  errors: Issue[],
): NormalizedCircuit["coreAssembly"] {
  if (construction === "1/C") return null;
  if (explicit != null && explicit !== "" && !isCoreAssembly(explicit)) {
    errors.push({
      code: "CORE_ASSEMBLY",
      message: "cable.coreAssembly must be screened, belted, or unscreened.",
      path: `${path}.cable.coreAssembly`,
    });
  }
  return resolveCoreAssembly(isCoreAssembly(explicit) ? explicit : null, shieldForm);
}

function phaseLetter(index: number): string {
  return ["A", "B", "C"][index] ?? `P${index + 1}`;
}

function directBuriedConduitId(conduits: NormalizedConduit[], circuitId: string, xM: number, yM: number, depthM: number): string {
  const key = `${circuitId}|${xM.toFixed(5)}|${yM.toFixed(5)}|${depthM.toFixed(5)}`;
  const existing = conduits.find((c) => c.directBuried && c.id === `db:${key}`);
  if (existing) return existing.id;
  const id = `db:${key}`;
  conduits.push({
    id,
    xM,
    yM: 0,
    depthM,
    innerDiameterM: 0,
    outerDiameterM: 0,
    wallRhoKmPerW: 0,
    metallic: false,
    magnetic: false,
    pipeLossFactor: null,
    ductMedium: "nonmetallic-in-concrete",
    directBuried: true,
  });
  return id;
}

function parseWattsPerMeter(value: unknown, path: string, errors: Issue[]): number | null {
  if (value == null) return 0;
  const parsed = splitUnit(value);
  if (!parsed) {
    errors.push({ code: "NUMBER", message: "Dielectric loss must be a number or a string with a unit.", path });
    return null;
  }
  const unit = (parsed.unit ?? "W/m").toLowerCase().replace(/\s/g, "");
  if (unit === "w/m") return parsed.value;
  if (unit === "w/ft") return parsed.value / 0.3048;
  errors.push({ code: "UNIT", message: `Dielectric-loss unit '${parsed.unit}' is not supported. Use W/m or W/ft.`, path });
  return null;
}

function parseRole(value: unknown, path: string, errors: Issue[]): CircuitRole {
  if (value == null || value === "solve-for") return "solve-for";
  if (value === "fixed-current" || value === "fixed-temperature") return value;
  errors.push({ code: "ROLE", message: "role must be solve-for, fixed-current or fixed-temperature.", path: `${path}.role` });
  return "solve-for";
}

function parseBonding(value: unknown, path: string, errors: Issue[]): BondingMode {
  if (value == null || value === "none") return "none";
  if (value === "both-ends" || value === "single-point" || value === "cross-bonded") return value;
  errors.push({ code: "BONDING", message: "bonding must be none, both-ends, single-point or cross-bonded.", path: `${path}.bonding` });
  return "none";
}

function parseArrangement(value: unknown, path: string, errors: Issue[]): Arrangement {
  if (value == null || value === "equilateral") return "equilateral";
  if (value === "flat" || value === "cradled") return value;
  errors.push({ code: "ARRANGEMENT", message: "arrangement must be equilateral, flat or cradled.", path: `${path}.arrangement` });
  return "equilateral";
}

function parseLoadFactor(value: unknown, path: string, errors: Issue[]): number | null {
  const text = typeof value === "string" ? value.trim() : "";
  const percent = text.endsWith("%");
  const read = numberAt(percent ? text.slice(0, -1).trim() || null : value, path, errors);
  const n = read != null && percent ? read / 100 : read;
  if (n == null) return null;
  if (n < 0 || n > 1) {
    errors.push({ code: "LOAD_FACTOR", message: "Load factor must be a fraction from 0 to 1, or a percent string such as '75%'.", path });
    return null;
  }
  return n;
}

function parseTemperature(value: number, unit: string | null, errors: Issue[], path: string): number | null {
  if (unit == null || unit === "C" || unit === "°C" || unit === "degC") return value;
  if (unit === "F" || unit === "°F") return fToC(value);
  errors.push({ code: "UNIT", message: `Temperature unit '${unit}' is not supported.`, path });
  return null;
}

function parseRho(value: number, unit: string | null, units: UnitSystem, errors: Issue[], path: string): number | null {
  const u = (unit ?? (units === "us" ? "ccm/w" : "k·m/w")).toLowerCase().replace(/[·.\s]/g, "");
  if (u === "ccm/w" || u === "c-cm/w" || u === "c·cm/w" || u === "degccm/w") return value * 0.01;
  if (u === "km/w" || u === "k·m/w" || u === "km/w") return value;
  errors.push({ code: "UNIT", message: `Thermal resistivity unit '${unit ?? "(bare)"}' is not supported. Use Ccm/W or K·m/W.`, path });
  return null;
}

function parseResistancePerM(value: unknown, path: string, units: UnitSystem, errors: Issue[]): number | null {
  const parsed = splitUnit(value);
  if (parsed == null) {
    if (value == null) {
      errors.push({ code: "REQUIRED", message: "Missing resistance.", path });
      return null;
    }
    errors.push({ code: "NUMBER", message: "Resistance must be a number or a string with a unit.", path });
    return null;
  }
  const unit = (parsed.unit ?? (units === "us" ? "uohm/ft" : "ohm/m")).toLowerCase().replace(/\s/g, "");
  if (unit === "ohm/m" || unit === "ω/m") return parsed.value;
  if (unit === "uohm/ft" || unit === "µohm/ft" || unit === "microohm/ft") return (parsed.value * 1e-6) / 0.3048;
  if (unit === "ohm/kft" || unit === "ohm/1000ft") return (parsed.value / 1000) / 0.3048;
  errors.push({ code: "UNIT", message: `Resistance unit '${parsed.unit}' is not supported.`, path });
  return null;
}

function requiredLength(value: unknown, path: string, units: UnitSystem, kind: "section" | "run", errors: Issue[]): number | null {
  if (value == null) {
    errors.push({ code: "REQUIRED", message: "Missing length.", path });
    return null;
  }
  const parsed = splitUnit(value);
  if (!parsed) {
    errors.push({ code: "NUMBER", message: "Length must be a number or a string with a unit.", path });
    return null;
  }
  const unit = parsed.unit ?? (units === "us" ? (kind === "section" ? "in" : "ft") : kind === "section" ? "mm" : "m");
  return lengthToM(parsed.value, unit, path, errors);
}

function lengthToM(value: number, unit: string, path: string, errors: Issue[]): number | null {
  const u = unit.toLowerCase();
  if (u === "m") return value;
  if (u === "mm") return value / 1000;
  if (u === "in" || u === "inch" || u === "inches") return value * 0.0254;
  if (u === "ft" || u === "foot" || u === "feet") return value * 0.3048;
  errors.push({ code: "UNIT", message: `Length unit '${unit}' is not supported.`, path });
  return null;
}

function requiredQuantity<T>(value: unknown, path: string, errors: Issue[], convert: (n: number, unit: string | null) => T | null): T | null {
  if (value == null) {
    errors.push({ code: "REQUIRED", message: "Missing value.", path });
    return null;
  }
  const parsed = splitUnit(value);
  if (!parsed) {
    errors.push({ code: "NUMBER", message: "Expected a number or a string with a unit.", path });
    return null;
  }
  return convert(parsed.value, parsed.unit);
}

function numberAt(value: unknown, path: string, errors: Issue[]): number | null {
  const n = typeof value === "number" ? value : typeof value === "string" ? Number(value) : NaN;
  if (!Number.isFinite(n)) {
    errors.push({ code: "NUMBER", message: "Expected a finite number.", path });
    return null;
  }
  return n;
}

function splitUnit(value: unknown): { value: number; unit: string | null } | null {
  if (typeof value === "number" && Number.isFinite(value)) return { value, unit: null };
  if (typeof value !== "string") return null;
  const text = value.trim();
  const match = /^([+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)\s*(.*)$/i.exec(text);
  if (!match) return null;
  const n = Number(match[1]);
  if (!Number.isFinite(n)) return null;
  const unit = match[2]?.trim() ?? "";
  return { value: n, unit: unit.length ? unit : null };
}

function fail(errors: Issue[], warnings: Issue[], assumptions: string[], extra: Issue[]): ParseResult {
  return { ok: false, errors: [...errors, ...extra], warnings, assumptions, banks: [], project: null };
}

/** One length as the project file writes it: a number in project units, or text with a unit. Meters, or null when it cannot be read. */
export function readLength(value: unknown, units: "us" | "si", kind: "section" | "run" = "section"): number | null {
  return value == null ? null : requiredLength(value, "", units, kind, []);
}

export function readNumber(value: unknown): number | null {
  return value == null || value === "" ? null : numberAt(value, "", []);
}

/** Thermal resistivity, K·m/W, or null when it cannot be read. */
export function readRho(value: unknown, units: "us" | "si"): number | null {
  return value == null || value === "" ? null : requiredQuantity(value, "", [], (n, unit) => parseRho(n, unit, units, [], ""));
}

export function readTemperature(value: unknown): number | null {
  return value == null || value === "" ? null : requiredQuantity(value, "", [], (n, unit) => parseTemperature(n, unit, [], ""));
}

/** DC resistance, Ω/m, or null when it cannot be read. */
export function readResistance(value: unknown, units: "us" | "si"): number | null {
  return value == null || value === "" ? null : parseResistancePerM(value, "", units, []);
}

export function readLoadFactor(value: unknown): number | null {
  return value == null || value === "" ? null : parseLoadFactor(value, "", []);
}
