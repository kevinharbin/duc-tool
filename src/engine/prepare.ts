// SPDX-License-Identifier: GPL-3.0-only
/**
 * Bank preparation. Structural checks and the working state the loop mutates.
 */

import { outsideConcrete } from "./geometry.ts";
import { defaultAlpha, rdc20OhmPerFt } from "./electrical.ts";
import { normalizedSize, sizeIssues } from "./limits.ts";
import { envelopeAddition, GB_SHAPE_MAX } from "./envelope.ts";
import { IEC_CROSS_BOND_LOSS, IEC_CROSS_BOND_LOSS_BURIED, IEC_STEEL_CABLE_LOSS_FACTOR, iecLayer, iecScopeIssues, iecThreeCoreFiller, iecTouching, type IecTouching } from "./iec.ts";
import { MAGNETIC_CONDUIT_CABLE_LOSS_FACTOR, STEEL_CONDUIT_LOSS_SOURCE, STEEL_CONDUIT_EXTRAPOLATED } from "./pipe.ts";
import {
  GAP_METALLIC,
  GAP_NONMETALLIC_AIR,
  GAP_NONMETALLIC_SOLID,
  FILLER_RHO_KM_PER_W,
  FILLER_RHO_SOURCE,
  cylindricalResistance,
  diffusivityFromRho,
  STEEL_WALL_THERMAL_RESISTIVITY_SOURCE,
  directBuriedEffectiveDiameterIn,
  equivalentRadiusIn,
  fictitiousDiameterIn,
  gapResistancePerTotalWatt,
  geometricFactorGb,
  lossFactorFromLoadFactor,
  type GapCoefficients,
} from "./thermal.ts";
import { coreCount, isMulticore } from "../schema/cores.ts";
import { coreRisesPerWatt, fillerResistancePerTotalWatt, resolveCoreAssembly } from "./filler.ts";
import { restingArrangement } from "./pack.ts";
import { IN_PER_M, M_PER_FT, kmPerWToThermalOhmFt } from "./units.ts";
import type {
  CoreAssembly,
  Issue,
  NormalizedBank,
  NormalizedCircuit,
  NormalizedConduit,
  NormalizedConductor,
  RatingKind,
  HeatSource,
} from "./types.ts";

/** 5e-7 m²/s, converted with 1550 in²/m². Standard value when site data is unavailable. */
export const DIFFUSIVITY_CONSTANT_IN2_PER_H = 5e-7 * 1550 * 3600;

/**
 * Stands in for 0 A in a circuit whose shields are bonded at both ends. The
 * neighbors still induce shield current there, and the engine carries shield
 * loss as a multiple of I², so I cannot be exactly zero. Reported as 0.
 */
export const IDLE_CURRENT_A = 1e-6;

/** Mean duct-air temperature the solve starts from, °C. */
const START_GAP_MEAN_C = 60;

export interface WorkConductor {
  src: NormalizedConductor;
  rdc20OhmPerFt: number;
  alpha: number;
  diameterIn: number;
  insOuterIn: number;
  jacketInnerIn: number;
  jacketOuterIn: number;
  insRho: number;
  jacketRho: number;
  limitC: number | null;
  currentUnknown: boolean;
  tempUnknown: boolean;
  share: number;
  /** This cable's current over an equal share of its phase. Exactly 1 unless parallel cables are in different conduits. */
  split: number;
  /** Angle of its current when that differs from the phase label's. */
  angleDeg: number | null;
  currentA: number;
  tempC: number;
  emergencyNa: boolean;
  /** Temperature a circuit with an unknown current is solved to: its limit, or the entered temperature. */
  setpointC: number;
}

export interface WorkConduit {
  src: NormalizedConduit;
  xIn: number;
  depthIn: number;
  idIn: number;
  odIn: number;
  wallIn: number;
  wallRho: number;
  gap: GapCoefficients;
  mu: number;
  /** Null means: compute the steel-pipe factor when the conduit is magnetic. */
  pipeLossOverride: number | null;
  /** Loss-producing conductors. */
  heatIds: string[];
  gapCableCount: number;
  gapCableOdIn: number;
  directBuried: boolean;
  /** IEC-style, with no conduit: what touching its neighbors does to each cable. Null otherwise. */
  touching: IecTouching | null;
  /** False in a bank with no concrete, and for a conduit in the earth beside it. */
  inConcrete: boolean;
  /** Phase cables only. Printed Re, Rsd and Rd use this count, not a neutral conductor. */
  phaseCount: number;
  /** Set for a direct-buried position. Null for a real duct, which uses its outside diameter. */
  effectiveDiameterIn: number | null;
  rFillerPerTotal: number;
  rJacketPerTotal: number;
  /** Cores of a multiconductor cable whose cores do not all carry the same heat, by conductor id. Empty otherwise. */
  cores: Map<string, WorkCore>;
  /** The filler resistance as a geometric factor, R = ρf/(2πn)·G2 for n cores. Zero when the conduit has no 3/C filler. */
  fillerG2: number;
  coreAssembly: CoreAssembly | null;
  tmC: number;
  /**
   * Mean duct-wall temperature, °C. Reported only.
   * Halfway between the inner and outer duct-wall temperatures. Starts at ambient.
   */
  wallTempC: number;
}

/** Where a core is in its cable, and how the heat of the others reaches it. */
export interface WorkCore {
  circuitId: string;
  /** Round the ring of cores, from 0. The phases come first and the neutral is next to the last of them. */
  place: number;
  /** Rise over the mean bore surface from a watt in the core so many places away, thermal ohm-ft. */
  rises: readonly number[];
}

/**
 * What the heat of one conductor adds to another in the same duct past the
 * filler resistance that all the heat in the duct is given, thermal ohm-ft.
 * Zero unless both are cores of one cable with unequal heat.
 */
export function coreExcess(conduit: WorkConduit, toId: string, fromId: string): number {
  const to = conduit.cores.get(toId);
  const from = to && conduit.cores.get(fromId);
  if (!to || !from || from.circuitId !== to.circuitId) return 0;
  return to.rises[Math.abs(to.place - from.place)]! - conduit.rFillerPerTotal;
}

export interface WorkCircuit {
  src: NormalizedCircuit;
  mu: number;
  spacingIn: number;
  phaseIds: string[];
  neutralFraction: number;
  /** Amps in each neutral conductor, when they are entered as amps. */
  neutralA?: number;
  dielectricWPerFt: number;
}

export interface Prepared {
  /** IEC-style rather than Neher-McGrath. iec.ts has what differs. */
  iec: boolean;
  conductors: Map<string, WorkConductor>;
  conduits: Map<string, WorkConduit>;
  circuits: Map<string, WorkCircuit>;
  order: string[];
  conduitOrder: string[];
  scaled: boolean;
  /** Conductor held at its setpoint, by circuit with an unknown current. Kept between solves as a starting point. */
  holders: Map<string, string>;
  gb: number | null;
  /** In place of gb, from one conduit to another or to itself, where the envelope is too wide or too high for it. */
  gbBetween: Map<string, Map<string, number>> | null;
  rbIn: number | null;
  dxIn: number;
  alpha: number;
  alphaMode: "constant" | "from-rho";
  depthToCenterIn: number | null;
  hasConcrete: boolean;
  rhoEarth: number;
  heatSources: HeatSource[];
  rhoConcrete: number;
  ambient: number;
  frequency: number;
  assumptions: string[];
  warnings: Issue[];
  errors: Issue[];
}

export function structuralIssues(bank: NormalizedBank): { errors: Issue[]; warnings: Issue[] } {
  const errors: Issue[] = [];
  const warnings: Issue[] = [];
  if (bank.method === "iec-style") errors.push(...iecScopeIssues(bank));
  const sized = sizeIssues(normalizedSize(bank));
  errors.push(...sized.errors);
  warnings.push(...sized.warnings);
  const byCircuit = new Map<string, NormalizedConductor[]>();
  for (const c of bank.conductors) {
    const list = byCircuit.get(c.circuitId) ?? [];
    list.push(c);
    byCircuit.set(c.circuitId, list);
  }
  const conduitById = new Map(bank.conduits.map((c) => [c.id, c]));
  for (const circuit of bank.circuits) {
    const members = byCircuit.get(circuit.id) ?? [];
    const phaseConduits = [...new Set(members.filter((c) => c.kind === "phase").map((c) => c.conduitId))];
    if (phaseConduits.length > 1) {
      if (isMulticore(circuit)) {
        errors.push({
          code: "SPLIT_MULTICONDUCTOR",
          message: `Circuit ${circuit.id} is ${circuit.construction} and cannot be split across conduits.`,
          path: circuit.id,
        });
      }
      const metallic = phaseConduits.filter((id) => conduitById.get(id)?.metallic);
      // Parallel sets that are each complete in one conduit are not split phases.
      const homes = new Map<number | undefined, Set<string>>();
      for (const c of members) if (c.kind === "phase") homes.set(c.set, (homes.get(c.set) ?? new Set()).add(c.conduitId));
      const wholeSets = !homes.has(undefined) && [...homes.values()].every((used) => used.size === 1);
      if (metallic.length > 0 && !wholeSets) {
        errors.push({
          code: "SPLIT_METALLIC",
          message: `Circuit ${circuit.id} is split across metallic conduit (${metallic.join(", ")}). A circuit's conductors stay together in metallic conduit [N29].`,
          path: circuit.id,
        });
      }
    }
    if (bank.solveMode === "C" && circuit.role === "solve-for" && circuit.currentA == null) {
      errors.push({
        code: "MODE_C_LOAD",
        message: `Enter a load for ${circuit.id}.`,
        path: circuit.id,
      });
    }
    if (circuit.role === "fixed-current" && circuit.currentA == null) {
      errors.push({
        code: "FIXED_CURRENT_LOAD",
        message: `Circuit ${circuit.id} is fixed-current but has no current. Enter its load. 0 is accepted for an idle circuit.`,
        path: circuit.id,
      });
    }
    if (circuit.role === "fixed-temperature") {
      const limit = members.find((c) => c.kind === "phase")?.tempNormalC;
      if (circuit.temperatureC == null) {
        errors.push({ code: "FIXED_T", message: `Circuit ${circuit.id} is fixed-temperature but has no temperature.`, path: circuit.id });
      } else if (limit != null && circuit.temperatureC > limit) {
        errors.push({
          code: "FIXED_T_ABOVE_LIMIT",
          message: `Circuit ${circuit.id} fixed temperature ${circuit.temperatureC} °C is above its insulation limit ${limit} °C.`,
          path: circuit.id,
        });
      }
    }
    if (bank.method !== "iec-style" && circuit.bonding === "cross-bonded" && circuit.minorSectionImbalance == null) {
      warnings.push({
        code: "CROSS_BOND_IMBALANCE",
        message: `Circuit ${circuit.id} is cross-bonded. Any current left in the shields because the sections differ in length is taken as zero, so the rating may be slightly high.`,
        path: circuit.id,
      });
    }
    const steelIds = phaseConduits.filter((conduitId) => {
      const conduit = conduitById.get(conduitId);
      return conduit?.magnetic && !conduit.directBuried && conduit.pipeLossFactor == null;
    });
    if (circuit.construction === "1/C" && asDrawn(bank, circuit).arrangementEntered === false && steelIds.length > 0) {
      warnings.push({
        code: "STEEL_ARRANGEMENT",
        message: `Circuit ${circuit.id} is in steel conduit (${steelIds.join(", ")}) with no cable arrangement entered, and it shares the conduit or its phases are split. Conduit wall loss uses the cradled formula; the rest of the calculation assumes a triangle. Choose the cable arrangement on the circuit, under Conduits & cables.`,
        path: circuit.id,
      });
    }
    if (members.some((c) => c.shield) && circuit.bonding === "none") {
      warnings.push({
        code: "SHIELD_BONDING_NONE",
        message: `Circuit ${circuit.id} has a metallic shield and bonding 'none'. Shield loss is omitted.`,
        path: circuit.id,
      });
    }
  }
  for (const conduit of bank.conduits) {
    const inside = [...new Set(bank.conductors.filter((c) => c.conduitId === conduit.id).map((c) => c.circuitId))];
    if (inside.length > 1 && bank.circuits.some((c) => isMulticore(c) && inside.includes(c.id))) {
      warnings.push({
        code: "SHARED_DUCT_3C",
        message: `Conduit ${conduit.id} holds a ${bank.circuits.find((c) => isMulticore(c) && inside.includes(c.id))!.construction} cable and another circuit (${inside.join(", ")}). The duct model takes one multiconductor cable per duct, so all the heat in this duct is passed through one filler and jacket. Not verified.`,
        path: conduit.id,
      });
    }
  }
  errors.push(...buriedOverlaps(bank), ...earthIssues(bank));
  const rhoEarthCcm = bank.earthRhoKmPerW / 0.01;
  const rhoConcCcm = bank.concreteRhoKmPerW / 0.01;
  if (rhoEarthCcm < 30 || rhoEarthCcm > 300) {
    warnings.push({ code: "RHO_RANGE", message: `Earth resistivity ${rhoEarthCcm} °C·cm/W is outside 30–300.` });
  }
  if (bank.installation === "duct-bank" && (rhoConcCcm < 30 || rhoConcCcm > 300)) {
    warnings.push({ code: "RHO_RANGE", message: `Concrete resistivity ${rhoConcCcm} °C·cm/W is outside 30–300.` });
  }
  return { errors, warnings };
}

/**
 * Directly buried cables that would lie inside one another. Two positions at
 * the same spot have no center distance, so their mutual heating would be lost.
 */
function buriedOverlaps(bank: NormalizedBank): Issue[] {
  const spots = bank.conduits.filter((conduit) => conduit.directBuried).map((conduit) => {
    const inside = bank.conductors.filter((conductor) => conductor.conduitId === conduit.id);
    const circuit = bank.circuits.find((item) => item.id === inside[0]?.circuitId);
    const cable = circuit && isMulticore(circuit) ? circuit.overallDiameterM ?? 0 : 0;
    return { circuitId: circuit?.id ?? "", x: conduit.xM, depth: conduit.depthM ?? 0, odM: Math.max(cable, ...inside.map((item) => item.jacketOuterDiameterM)) };
  });
  return spots.flatMap((a, i) => spots.slice(i + 1).flatMap((b) => {
    if (Math.hypot(a.x - b.x, a.depth - b.depth) >= (a.odM + b.odM) / 2 - 1e-6) return [];
    const who = a.circuitId === b.circuitId ? `Cables of circuit ${a.circuitId}` : `Circuits ${a.circuitId} and ${b.circuitId}`;
    return [{ code: "BURIED_OVERLAP", message: `${who} are buried in the same place. Give each position its own x or depth, at least one cable diameter apart.`, path: a.circuitId }];
  }));
}

/** Laid in the earth, although the bank has concrete. */
function inEarth(bank: NormalizedBank, conduit: NormalizedConduit): boolean {
  return bank.envelope != null && outsideConcrete(bank.envelope, { ...conduit, yM: conduit.depthM == null ? conduit.yM : conduit.depthM - bank.envelope.topDepthM });
}

/** Things in the earth that are in the way of something else. */
function earthIssues(bank: NormalizedBank): Issue[] {
  const errors: Issue[] = [];
  const top = bank.envelope?.topDepthM ?? 0;
  const spots = bank.conduits.map((conduit) => ({
    conduit,
    depthM: conduit.depthM ?? top + conduit.yM,
    odM: conduit.directBuried ? Math.max(0, ...bank.conductors.filter((item) => item.conduitId === conduit.id).map((item) => item.jacketOuterDiameterM)) : conduit.outerDiameterM,
  }));
  for (const source of bank.heatSources ?? []) {
    if (source.depthM <= source.diameterM / 2) errors.push({ code: "HEAT_SOURCE", message: `Heat source ${source.id} must be wholly below grade.`, path: source.id });
    if (bank.installation === "duct-bank" && bank.envelope && !outsideConcrete(bank.envelope, { id: source.id, xM: source.xM, yM: source.depthM - top, outerDiameterM: source.diameterM })) {
      errors.push({ code: "HEAT_SOURCE", message: `Heat source ${source.id} is in the concrete. Its place must be in the earth outside it.`, path: source.id });
    }
    const hit = spots.find((spot) => Math.hypot(spot.conduit.xM - source.xM, spot.depthM - source.depthM) < (spot.odM + source.diameterM) / 2);
    if (hit) errors.push({ code: "HEAT_SOURCE", message: `Heat source ${source.id} overlaps ${hit.conduit.id}.`, path: source.id });
    const other = (bank.heatSources ?? []).find((item) => item !== source && item.id > source.id && Math.hypot(item.xM - source.xM, item.depthM - source.depthM) < (item.diameterM + source.diameterM) / 2);
    if (other) errors.push({ code: "HEAT_SOURCE", message: `Heat sources ${source.id} and ${other.id} overlap.`, path: source.id });
  }
  return errors;
}

/** Outside of one core of a 3/C or 4/C cable, m: over the copper tape when screened, otherwise over the insulation. */
function threeCoreGeometry(circuit: NormalizedCircuit, core: NormalizedConductor): { assembly: CoreAssembly; coreDiameterM: number } {
  const assembly = circuit.coreAssembly ?? resolveCoreAssembly(null, core.shield?.form ?? null);
  const buildM = core.shield?.wireDiameterM ?? core.shield?.thicknessM ?? 0;
  const screenedM = core.shield ? core.shield.meanDiameterM + buildM : core.insulationOuterDiameterM;
  return { assembly, coreDiameterM: assembly === "screened" ? screenedM : core.insulationOuterDiameterM };
}

/**
 * A circuit with no arrangement entered lies as the drawing shows it. That is
 * known where its three phase cables, or those of each parallel set, have one
 * conduit to themselves.
 */
function asDrawn(bank: NormalizedBank, circuit: NormalizedCircuit): NormalizedCircuit {
  if (circuit.arrangementEntered !== false || circuit.construction !== "1/C") return circuit;
  const phases = bank.conductors.filter((item) => item.circuitId === circuit.id && item.kind === "phase");
  const homes = [...new Set(phases.map((item) => item.conduitId))];
  const rests: NormalizedCircuit["arrangement"][] = [];
  for (const id of homes) {
    const conduit = bank.conduits.find((item) => item.id === id);
    const here = phases.filter((item) => item.conduitId === id);
    // One whole parallel set, and nothing of another circuit.
    if (!conduit || conduit.directBuried || here.length !== 3 || here.some((item) => item.set !== here[0]!.set)) return circuit;
    if (bank.conductors.some((item) => item.conduitId === id && item.circuitId !== circuit.id && item.kind !== "ground")) return circuit;
    rests.push(restingArrangement(conduit.innerDiameterM, here[0]!.jacketOuterDiameterM));
  }
  if (rests.length === 0) return circuit;
  // A circuit has one arrangement. In conduits of unlike size, the one with the larger shield loss is used.
  return { ...circuit, arrangement: rests.includes("cradled") ? "cradled" : rests[0]!, arrangementEntered: true };
}

export function prepare(given: NormalizedBank, rating: RatingKind): Prepared {
  const bank: NormalizedBank = { ...given, circuits: given.circuits.map((circuit) => asDrawn(given, circuit)) };
  const errors: Issue[] = [];
  const warnings: Issue[] = [];
  const assumptions: string[] = [];
  const rhoEarth = bank.earthRhoKmPerW / 0.01;
  const rhoConcrete = bank.concreteRhoKmPerW / 0.01;
  const hasConcrete = bank.installation === "duct-bank";
  const iec = bank.method === "iec-style";
  let alpha: number;
  if (bank.diffusivity.mode === "from-rho") {
    alpha = diffusivityFromRho(rhoEarth);
    assumptions.push(`Soil diffusivity derived from earth resistivity: ${alpha.toFixed(4)} in²/h (104 / ρ^0.8).`);
  } else {
    if (bank.diffusivity.alphaIn2PerHour == null) {
      alpha = DIFFUSIVITY_CONSTANT_IN2_PER_H;
      assumptions.push(
        `Soil diffusivity ${alpha} in²/h (5e-7 m²/s), standard value when site data is unavailable.`,
      );
    } else {
      alpha = bank.diffusivity.alphaIn2PerHour;
      assumptions.push(`Soil diffusivity ${alpha} in²/h, entered for this bank.`);
    }
  }
  const dxIn = fictitiousDiameterIn(alpha);

  let gb: number | null = null;
  /** The envelope is past the shape Gb stands for, so envelope.ts finds what it adds at each conduit. */
  let wide = false;
  let rbIn: number | null = null;
  let depthToCenterIn: number | null = null;
  if (hasConcrete) {
    if (!bank.envelope) throw new Error("A duct bank needs an envelope.");
    const widthIn = bank.envelope.widthM * IN_PER_M;
    const heightIn = bank.envelope.heightM * IN_PER_M;
    rbIn = equivalentRadiusIn(widthIn, heightIn);
    const ratio = Math.max(widthIn / heightIn, heightIn / widthIn);
    wide = ratio > GB_SHAPE_MAX;
    depthToCenterIn = (bank.envelope.topDepthM + bank.envelope.heightM / 2) * IN_PER_M;
    gb = wide ? null : geometricFactorGb(depthToCenterIn, rbIn);
    if (gb == null && !wide) {
      errors.push({
        code: "GEOMETRIC_FACTOR",
        message: "The bank center is not below the equivalent radius, so Gb is not real. Increase the cover or reduce the envelope.",
      });
    }
  }

  if (wide) {
    assumptions.push(`The concrete is more than ${GB_SHAPE_MAX} times as long on one side as on the other. The Gb formula does not reach that far, so what the concrete adds at each conduit is worked out from the heat flow through the concrete and the earth (docs/ENGINE.md section 4).`);
  }

  const circuits = new Map<string, WorkCircuit>();
  for (const circuit of bank.circuits) {
    assumptions.push(...(circuit.notes ?? []));
    const mu = circuit.lossFactor ?? lossFactorFromLoadFactor(circuit.loadFactor);
    if (circuit.lossFactor != null) {
      assumptions.push(`Circuit ${circuit.id}: loss factor μ = ${circuit.lossFactor} overrides 0.3·LF + 0.7·LF².`);
    }
    const phases = bank.conductors.filter((c) => c.circuitId === circuit.id && c.kind === "phase");
    // Touching centers. The jacket of a multiconductor cable is around all the cores, so it does not space them.
    const touchingM = !phases[0]
      ? 0
      : isMulticore(circuit)
        ? threeCoreGeometry(circuit, phases[0]).coreDiameterM
        : phases[0].jacketOuterDiameterM;
    circuits.set(circuit.id, {
      src: circuit,
      mu,
      spacingIn: 0,
      phaseIds: phases.map((p) => p.id),
      neutralFraction: circuit.neutralFraction,
      ...(circuit.neutralA == null ? {} : { neutralA: circuit.neutralA }),
      dielectricWPerFt: circuit.dielectricWPerM * M_PER_FT,
    });
    const spacing = circuit.phaseSpacingM != null ? circuit.phaseSpacingM * IN_PER_M : touchingM * IN_PER_M;
    const work = circuits.get(circuit.id)!;
    work.spacingIn = spacing;
  }

  const conduits = new Map<string, WorkConduit>();
  for (const conduit of bank.conduits) {
    const depthM = conduit.depthM ?? (bank.envelope ? bank.envelope.topDepthM + conduit.yM : null);
    if (depthM == null) throw new Error(`Conduit ${conduit.id} has no depth.`);
    const members = bank.conductors.filter((c) => c.conduitId === conduit.id);
    const circuitOf = (id: string) => bank.circuits.find((c) => c.id === id);
    // The parser emits a neutral conductor only when it carries current. Grounds are not heat sources.
    const heatIds = members.filter((c) => c.kind !== "ground").map((c) => c.id);
    const multicore = members.map((c) => circuitOf(c.circuitId)).filter((c, i, all): c is NormalizedCircuit => c != null && isMulticore(c) && all.indexOf(c) === i);
    const threeC = multicore.length > 0;
    const gap = gapFor(conduit.ductMedium);
    let gapCableCount = 1;
    let gapCableOdIn = 1;
    let rFillerPerTotal = 0;
    let rJacketPerTotal = 0;
    let fillerG2 = 0;
    const cores = new Map<string, WorkCore>();
    let coreAssembly: CoreAssembly | null = null;
    // In a line-to-neutral circuit the neutral carries the load back, so it counts as one of the cables in the duct.
    const phaseMembers = members.filter((c) => c.kind === "phase" || (c.kind === "neutral" && circuitOf(c.circuitId)?.singlePhase === true));
    if (threeC) {
      const circuit = multicore[0];
      const core = phaseMembers.find((c) => c.circuitId === circuit?.id);
      gapCableCount = 1;
      const overallM = circuit?.overallDiameterM ?? core?.jacketOuterDiameterM ?? 0.0254;
      gapCableOdIn = overallM * IN_PER_M;
      if (core && circuit) {
        const geometry = threeCoreGeometry(circuit, core);
        coreAssembly = geometry.assembly;
        const dCoreIn = geometry.coreDiameterM * IN_PER_M;
        const dOverallIn = overallM * IN_PER_M;
        const jacketThkIn = Math.max(0, (core.jacketOuterDiameterM - core.jacketInnerDiameterM) / 2) * IN_PER_M;
        const dUnderIn = jacketThkIn > 0 ? Math.max(dCoreIn, dOverallIn - 2 * jacketThkIn) : dOverallIn;
        // Duct air at the starting mean temperature. The result changes little with it.
        const gapKmPerW = conduit.directBuried ? 0 : gapResistancePerTotalWatt(gap, START_GAP_MEAN_C, dOverallIn, 1).resistance / kmPerWToThermalOhmFt(1);
        if (iec) {
          rFillerPerTotal = iecThreeCoreFiller({ conductorIn: core.conductorDiameterM * IN_PER_M, coreIn: dCoreIn, boreIn: dUnderIn, insulationRhoCcmPerW: core.insulationRhoKmPerW / 0.01, fillerRhoCcmPerW: FILLER_RHO_KM_PER_W / 0.01 });
          fillerG2 = (rFillerPerTotal / kmPerWToThermalOhmFt(1)) * 6 * Math.PI / FILLER_RHO_KM_PER_W;
          rJacketPerTotal = iecLayer(core.jacketRhoKmPerW / 0.01, dOverallIn, dUnderIn);
        } else {
          const sectionOf = (core: NormalizedConductor) => ({
            conductorRadius: (core.conductorDiameterM * IN_PER_M) / 2,
            insulationRadius: (core.insulationOuterDiameterM * IN_PER_M) / 2,
            coreRadius: dCoreIn / 2,
            boreRadius: dUnderIn / 2,
            outerRadius: dOverallIn / 2,
            insulationRho: core.insulationRhoKmPerW,
            fillerRho: FILLER_RHO_KM_PER_W,
            jacketRho: core.jacketRhoKmPerW,
            tapeThickness: core.shield?.form === "tape" ? (core.shield.thicknessM ?? 0) * IN_PER_M : 0,
            outside: conduit.directBuried ? { earthRho: bank.earthRhoKmPerW } : { film: gapKmPerW * Math.PI * dOverallIn },
          });
          if (coreCount(circuit) === 3) {
            const filler = fillerResistancePerTotalWatt(sectionOf(core));
            fillerG2 = filler.g2;
            rFillerPerTotal = filler.thermalOhmFt;
          }
          // Three phases on three cores all heat alike. Any other load needs the rise of each core from each.
          for (const item of multicore) {
            const own = members.filter((c) => c.circuitId === item.id && c.kind !== "ground");
            const count = coreCount(item);
            if (count === 1 || (count === 3 && own.length === 3 && own.every((c) => c.kind === "phase"))) continue;
            const rises = coreRisesPerWatt(sectionOf(own[0] ?? core), count);
            if (item === circuit && count === 4) {
              rFillerPerTotal = rises.reduce((sum, rise) => sum + rise, 0) / count;
              fillerG2 = (rFillerPerTotal / kmPerWToThermalOhmFt(1)) * 2 * count * Math.PI / FILLER_RHO_KM_PER_W;
            }
            own.forEach((c, place) => cores.set(c.id, { circuitId: item.id, place, rises }));
          }
          rJacketPerTotal = dOverallIn > dUnderIn ? cylindricalResistance(core.jacketRhoKmPerW / 0.01, dOverallIn, dUnderIn) : 0;
        }
      }
    } else {
      gapCableCount = Math.max(1, phaseMembers.length);
      // A neutral can have a place to itself.
      gapCableOdIn = Math.max(...(phaseMembers.length > 0 ? phaseMembers : members).map((c) => c.jacketOuterDiameterM * IN_PER_M), 0);
    }
    const mus = members.map((c) => circuits.get(c.circuitId)?.mu ?? 1);
    const mu = mus.length ? Math.max(...mus) : 1;
    // Every cable that gives heat counts, and a neutral with load is one.
    const heated = members.filter((c) => c.kind !== "ground");
    const cable = heated.find((c) => c.kind === "phase");
    const touching = iec && conduit.directBuried && !threeC
      ? iecTouching(heated.length, circuitOf(cable?.circuitId ?? "")?.arrangement !== "equilateral", cable?.shield?.form ?? null)
      : null;
    conduits.set(conduit.id, {
      src: conduit,
      xIn: conduit.xM * IN_PER_M,
      depthIn: depthM * IN_PER_M,
      idIn: conduit.innerDiameterM * IN_PER_M,
      odIn: conduit.outerDiameterM * IN_PER_M,
      wallIn: ((conduit.outerDiameterM - conduit.innerDiameterM) / 2) * IN_PER_M,
      wallRho: conduit.wallRhoKmPerW / 0.01,
      gap,
      mu,
      pipeLossOverride: conduit.pipeLossFactor,
      heatIds,
      gapCableCount,
      gapCableOdIn,
      directBuried: conduit.directBuried,
      touching,
      inConcrete: hasConcrete && !inEarth(bank, conduit),
      phaseCount: Math.max(1, phaseMembers.length),
      effectiveDiameterIn: members.length === 0 ? null : touching ? touching.diameter * gapCableOdIn : conduit.directBuried
        ? directBuriedEffectiveDiameterIn(gapCableOdIn, members.filter((c) => c.kind === "phase").length, !threeC)
        : null,
      rFillerPerTotal,
      rJacketPerTotal,
      fillerG2,
      cores,
      coreAssembly,
      tmC: START_GAP_MEAN_C,
      wallTempC: bank.ambientEarthC,
    });
  }

  const typical = new Map<string, string[]>();
  for (const circuit of bank.circuits) if (circuit.dielectricTypical) typical.set(circuit.dielectricTypical, [...(typical.get(circuit.dielectricTypical) ?? []), circuit.id]);
  for (const [names, ids] of typical) {
    const both = names.includes(" and ");
    assumptions.push(`${ids.length === 1 ? "Circuit" : "Circuits"} ${ids.join(", ")}: insulation ${names} ${both ? "are typical values" : "is a typical value"} for the material from the Southwire Power Cable Manual, 4th edition, chapters 3 and 6, because the cable's sheet does not give ${both ? "them" : "it"}. The maker's own can be entered under Cable values.`);
  }
  const lossy = bank.circuits.filter((circuit) => circuit.dielectricMissing).map((circuit) => circuit.id);
  if (lossy.length > 0) warnings.push({ code: "DIELECTRIC_LOSS", message: `Circuit${lossy.length > 1 ? "s" : ""} ${lossy.join(", ")}: this looks like shielded cable of 15 kV or more, and its dielectric loss is not counted, so the ampacity shown is too high. Choose the cable from the library again to count it, or reset its insulation loss factor under Cable values.`, path: lossy[0]! });
  const open = bank.circuits.filter((circuit) => circuit.terminationOpen).map((circuit) => circuit.id);
  if (open.length > 0) {
    warnings.push({
      code: "TERMINATION_LIMIT",
      message: `${open.length === 1 ? "Circuit" : "Circuits"} ${open.join(", ")}: rated above 75 °C, and the bank has no termination limit. Equipment terminations are often rated 60 °C or 75 °C [NEC 110.14(C)]. Enter the termination limit in the Run step. Enter the cable's own limit there if the terminations allow it.`,
    });
  }

  if (hasConcrete && bank.conduits.some((conduit) => inEarth(bank, conduit))) {
    assumptions.push("A conduit or cable outside the concrete is taken as laid in the earth. Between it and the conduits in the concrete the image term uses the earth thermal resistivity, with no Gb correction (Core equation 3).");
  }
  const bare = hasConcrete ? bank.conduits.filter((conduit) => conduit.directBuried && !inEarth(bank, conduit)).map((conduit) => conduit.id) : [];
  if (bare.length > 0) {
    warnings.push({ code: "CABLE_IN_CONCRETE", message: `${bare.join(", ")}: a cable with no conduit lies inside the concrete outline. That is right when the outline stands for backfill, not for concrete.`, path: bare[0]! });
  }
  if (bank.heatSources?.length) {
    assumptions.push("An outside heat source is a line source in the earth with its image above grade. Heat entered as W is steady. A surface temperature is held, and the heat it gives is worked out with the heat of the cables counted.");
  }

  const drawn = bank.circuits.filter((circuit, i) => circuit !== given.circuits[i]);
  for (const [arrangement, words] of [["cradled", "side by side on the bottom of the conduit (cradled)"], ["equilateral", "in a triangle"]] as const) {
    const ids = drawn.filter((circuit) => circuit.arrangement === arrangement).map((circuit) => circuit.id);
    if (ids.length > 0) assumptions.push(`No cable arrangement is entered for ${ids.length > 1 ? "circuits" : "circuit"} ${ids.join(", ")}. The cables are calculated as drawn, ${words}.`);
  }

  const steel = bank.conduits.filter((conduit) => conduit.magnetic && !conduit.directBuried);
  if (steel.length > 0) {
    if (iec) assumptions.push(
      `In magnetic steel conduit, skin, proximity and shield loss are ${IEC_STEEL_CABLE_LOSS_FACTOR} times their value outside it (Anders, section 7.2.2.4 for skin and proximity, and the note to section 8.3.5.6 for shields, which says the older 1.7 was to become 1.5). Conduit wall loss uses the formulas of section 8.3.7. ${STEEL_CONDUIT_EXTRAPOLATED}`,
    );
    else assumptions.push(
      `In magnetic steel conduit, skin, proximity and shield loss are ${MAGNETIC_CONDUIT_CABLE_LOSS_FACTOR} times their value outside it. ${STEEL_CONDUIT_LOSS_SOURCE} ${STEEL_CONDUIT_EXTRAPOLATED}`,
    );
  }
  if (!iec && steel.some((conduit) => conduit.pipeLossFactor == null)) {
    assumptions.push(
      "Steel conduit wall loss Yp uses the conductor spacing, the conduit inside diameter and Rdc (Neher-McGrath, AIEE 57-660, Calculation of Losses). A flat set, or a 1/C set whose arrangement is neither entered nor known from the drawing, uses the cradled formula. The formulas come from tests on pipe of about 8 in with three-phase cables; trade-size conduit is an extrapolation. Set pipeLossFactor to override Yp.",
    );
  }
  if (iec) {
    const shielded = bank.circuits.filter((circuit) => circuit.bonding !== "none" && bank.conductors.some((conductor) => conductor.circuitId === circuit.id && conductor.shield));
    const guessed = shielded.filter((circuit) => circuit.bonding === "cross-bonded" && circuit.minorSectionImbalance == null).map((circuit) => circuit.id);
    const isBare = new Set(bank.conduits.filter((conduit) => conduit.directBuried).map((conduit) => conduit.id));
    const bareCable = (id: string) => bank.conductors.some((conductor) => conductor.circuitId === id && conductor.kind === "phase" && isBare.has(conductor.conduitId));
    for (const [ids, loss] of [[guessed.filter((id) => !bareCable(id)), IEC_CROSS_BOND_LOSS], [guessed.filter(bareCable), IEC_CROSS_BOND_LOSS_BURIED]] as const) {
      if (ids.length > 0) assumptions.push(`Cross-bonded with no lengths of the minor sections (${ids.join(", ")}): the current that still circulates in the shields is taken to lose ${loss * 100}% of the conductor's loss (Anders, section 8.3.5.5).`);
    }
    const touching = [...conduits.values()].filter((conduit) => conduit.touching && conduit.touching.diameter !== 1);
    if (touching.length > 0) assumptions.push("Cables in one place in the earth, with no conduit, touch one another. Their earth resistance is that of the group (Anders, section 9.6.3)." + (touching.some((conduit) => conduit.touching!.jacket !== 1) ? " For shielded cables in a triangle, the insulation counts 1.07 times and the jacket 1.6 times, because heat leaves only part of the way round. These are the values for cable up to 35 kV." : ""));
    const many = touching.filter((conduit) => conduit.heatIds.length > 3).map((conduit) => conduit.src.id);
    if (many.length > 0) assumptions.push(`More than three cables are together in the earth (${many.join(", ")}). The source has no formula for that, so they take the one for three, with the heat of all of them. That is cautious.`);
    if (isBare.size > 1) assumptions.push("Cables in different places in the earth heat one another as line sources. The source asks for two cable diameters between centers for that (Anders, section 9.6.2).");
    const pair = shielded.filter((circuit) => circuit.bonding !== "both-ends" && new Set(bank.conductors.filter((conductor) => conductor.circuitId === circuit.id && conductor.kind === "phase").map((conductor) => conductor.phase)).size < 3 && bank.conductors.some((conductor) => conductor.circuitId === circuit.id && conductor.shield && conductor.shield.form !== "wires")).map((circuit) => circuit.id);
    if (pair.length > 0) assumptions.push(`Shield eddy loss of a single-phase circuit (${pair.join(", ")}) uses the formula for three cables, because the source has none for two. It gives more loss than two cables have.`);
  }
  if (iec && bank.conduits.some((conduit) => conduit.metallic || conduit.magnetic)) assumptions.push("The thermal resistance of a metal conduit wall is taken as zero.");
  if (!iec && bank.conduits.some((conduit) => conduit.magnetic && !conduit.directBuried && conduit.outerDiameterM > conduit.innerDiameterM)) {
    assumptions.push(
      `A magnetic steel conduit wall uses T = (ρ_th / 2π) · ln(Do/Di), evaluated as 0.012·ρ·log10(Do/Di) thermal ohm-ft per total watt (ρ in °C·cm/W). Reported Rd is that value times the phase count. Omitted wallRho uses 0.020 K·m/W (2.0 °C·cm/W). ${STEEL_WALL_THERMAL_RESISTIVITY_SOURCE}. A supplied wallRho replaces that resistivity.`,
    );
  }
  const bothEndsShields = bank.conductors.filter((conductor) => {
    if (conductor.kind !== "phase" || !conductor.shield) return false;
    return bank.circuits.find((circuit) => circuit.id === conductor.circuitId)?.bonding === "both-ends";
  });
  if (bothEndsShields.length >= 2) {
    assumptions.push(
      "Shield circulating loss for two or more both-ends cables uses each cable's phase label and the mutual-reactance matrix between every conductor and shield (Neher-McGrath, AIEE 57-660, Calculation of Losses; Anders, Rating of Electric Power Cables, sheath-loss chapter). All both-ends shields in the bank are one bond group. A single both-ends cable keeps the closed-form geometry formula.",
    );
  }
  const multicore = bank.circuits.filter(isMulticore);
  if (multicore.length > 0) {
    const assemblies = [...new Set(multicore.map((circuit) => circuit.coreAssembly ?? "unscreened"))];
    const ids = multicore.map((circuit) => circuit.id).join(", ");
    const kinds = [...new Set(multicore.map((circuit) => circuit.construction))].sort().join(" and ");
    const unequal = multicore.filter((circuit) => [...conduits.values()].some((conduit) => [...conduit.cores.values()].some((core) => core.circuitId === circuit.id))).map((circuit) => circuit.id);
    assumptions.push(
      `${multicore.length === 1 ? `Circuit ${ids} uses a ${kinds} cable` : `Circuits ${ids} use ${kinds} cables`}. The filler between the cores is taken as ${FILLER_RHO_KM_PER_W * 100} °C·cm/W (${FILLER_RHO_KM_PER_W} K·m/W), because cable sheets do not give a value. ${FILLER_RHO_SOURCE}.`,
    );
    if (iec) assumptions.push(
      "Inside a 3/C cable the heat path is that of Anders, sections 9.2.2.3 and 9.2.2.4. It takes the inside of the jacket as one temperature, as it is under a metal sheath. Under a plastic jacket the heat crowds where the conductors touch it, which this leaves out, so the ampacity can read up to about 7% high, most for large cable. Neher-McGrath in this tool counts it.",
    );
    else assumptions.push(
      `A ${kinds} core uses the same insulation factor as a 1/C cable, Ri = 0.012·ρ·log10(Dins/d). Filler and overall jacket are separate layers. Round cores that touch one another. The filler fills the pockets between the cores and the jacket bore.`,
    );
    if (!iec) assumptions.push(
      `The filler resistance is the exact heat flow from ${kinds === "3/C" ? "three" : "the"} round cores through the filler and the jacket (docs/ENGINE.md section 11). It includes the crowding of heat where the cores meet the jacket. Assemblies in this bank: ${assemblies.join(", ")}.`,
    );
    if (unequal.length > 0) assumptions.push(
      `${unequal.length === 1 ? `The conductors of circuit ${unequal[0]}` : `The conductors of circuits ${unequal.join(", ")}`} do not all carry the same load in one cable, so each conductor is calculated with its own heat and with what the others add to it. A conductor with no current still takes up its place. Loaded conductors are taken to lie next to one another.`,
    );
  }
  if (bank.circuits.some((circuit) => (circuit.neutralFraction > 0 || circuit.neutralA != null) && bank.conductors.some((conductor) => conductor.circuitId === circuit.id && conductor.shield?.form === "wires"))) {
    assumptions.push(
      `The neutral current (${bank.circuits.some((circuit) => circuit.neutralA != null) ? "the entered amps, or " : ""}currentFraction times the mean phase current) is shared equally by the wire shields of that circuit and heats each shield as Ishield²·Rs. It is added to the circulating loss, it is not a separate conductor, and it is not counted in Re, Rsd, or Rd.`,
    );
  }
  const mode = bank.solveMode;
  const conductors = new Map<string, WorkConductor>();
  const order: string[] = [];
  for (const src of bank.conductors) {
    if (src.kind === "ground") continue;
    const circuit = circuits.get(src.circuitId);
    if (!circuit) throw new Error(`Conductor ${src.id} has no circuit.`);
    const rdc20 = src.rdc20OhmPerM != null
      ? src.rdc20OhmPerM * M_PER_FT
      : rdc20OhmPerFt(src.material, src.sizeKcmil ?? 0, src.layFactor);
    if (!(rdc20 > 0)) throw new Error(`Conductor ${src.id} has no DC resistance. Supply a size or rdc20.`);
    const limit = rating === "emergency" ? src.tempEmergC : src.tempNormalC;
    const emergencyNa = rating === "emergency" && src.tempEmergC == null;
    const role = circuit.src.role;
    let currentUnknown = false;
    let tempUnknown = false;
    let share = circuit.src.share;
    if (src.kind === "neutral") {
      // Neutral current tracks the phase current times the neutral fraction.
      currentUnknown = false;
      tempUnknown = true;
    } else if (emergencyNa) {
      currentUnknown = false;
      tempUnknown = true;
    } else if (role === "fixed-current" || (role === "solve-for" && mode === "C")) {
      currentUnknown = false;
      tempUnknown = true;
    } else if (role === "fixed-temperature" || (role === "solve-for" && (mode === "B" || mode === "D"))) {
      currentUnknown = true;
      tempUnknown = false;
    } else {
      // solve-for in mode A: current is the shared scale.
      currentUnknown = false;
      tempUnknown = true;
    }
    const tempC = !tempUnknown
      ? (role === "fixed-temperature" ? circuit.src.temperatureC ?? src.tempNormalC : limit ?? src.tempNormalC)
      : (limit ?? src.tempNormalC);
    const entered = circuit.src.currentA;
    const loaded = role === "fixed-current" || (role === "solve-for" && mode === "C");
    const idle = circuit.src.bonding === "both-ends" && src.shield ? IDLE_CURRENT_A : 0;
    // An unknown current needs a starting value. An entered one is used as it is.
    const currentA = loaded ? (entered || idle) : entered != null && entered > 0 ? entered : 100;
    conductors.set(src.id, {
      src,
      rdc20OhmPerFt: rdc20,
      alpha: src.alphaPerC || defaultAlpha(src.material),
      diameterIn: src.conductorDiameterM * IN_PER_M,
      insOuterIn: src.insulationOuterDiameterM * IN_PER_M,
      jacketInnerIn: src.jacketInnerDiameterM * IN_PER_M,
      jacketOuterIn: src.jacketOuterDiameterM * IN_PER_M,
      insRho: src.insulationRhoKmPerW / 0.01,
      jacketRho: src.jacketRhoKmPerW / 0.01,
      limitC: limit,
      currentUnknown,
      tempUnknown,
      share,
      split: 1,
      angleDeg: null,
      currentA,
      tempC,
      emergencyNa,
      setpointC: role === "fixed-temperature" ? circuit.src.temperatureC ?? src.tempNormalC : limit ?? src.tempNormalC,
    });
    order.push(src.id);
  }

  const scaled = mode === "A" && order.some((id) => {
    const c = conductors.get(id)!;
    return c.tempUnknown && !c.emergencyNa && circuits.get(c.src.circuitId)?.src.role === "solve-for";
  });

  return {
    iec,
    conductors,
    conduits,
    circuits,
    order,
    conduitOrder: [...conduits.keys()],
    scaled,
    holders: new Map(),
    gb,
    gbBetween: wide && bank.envelope ? wideEnvelope(bank.envelope, [...conduits.values()].filter((conduit) => conduit.inConcrete), rhoConcrete, rhoEarth) : null,
    rbIn,
    dxIn,
    alpha,
    alphaMode: bank.diffusivity.mode,
    depthToCenterIn,
    hasConcrete,
    heatSources: bank.heatSources ?? [],
    rhoEarth,
    rhoConcrete,
    ambient: bank.ambientEarthC,
    frequency: bank.frequencyHz,
    assumptions,
    warnings,
    errors,
  };
}

/** What the envelope adds between conduits, as the Gb that gives the same. */
function wideEnvelope(envelope: NonNullable<NormalizedBank["envelope"]>, inside: readonly WorkConduit[], rhoConcrete: number, rhoEarth: number): Map<string, Map<string, number>> {
  const added = envelopeAddition(
    { widthIn: envelope.widthM * IN_PER_M, heightIn: envelope.heightM * IN_PER_M, topIn: envelope.topDepthM * IN_PER_M },
    inside, rhoConcrete, rhoEarth,
  );
  const perGb = (rhoEarth - rhoConcrete) * Math.LN10;
  return new Map(inside.map((from, j) => [from.src.id, new Map(inside.map((to, i) => [to.src.id, perGb === 0 ? 0 : added[j]![i]! / perGb]))]));
}

function gapFor(medium: NormalizedConduit["ductMedium"]): GapCoefficients {
  if (medium === "metallic") return GAP_METALLIC;
  if (medium === "nonmetallic-in-air") return GAP_NONMETALLIC_AIR;
  return GAP_NONMETALLIC_SOLID;
}
