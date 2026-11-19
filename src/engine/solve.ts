// SPDX-License-Identifier: GPL-3.0-only
/**
 * Neher-McGrath steady-state solver. Modes A–D and steady-state emergency.
 * Core spec section 5. Dielectric loss is zero.
 *
 * The iteration is a damped fixed-point loop on conductor temperature and
 * current. Mode A wraps that loop in a scale-factor search.
 */

import {
  defaultAlpha,
  geometricMean,
  proximityFactor,
  rdc20OhmPerFt,
  scaleResistance,
  skinFactor,
} from "./electrical.ts";
import { steelConduitLossFactor } from "./pipe.ts";
import { phaseAngleDeg, solveSheathCurrents, type SheathCableInput } from "./sheath.ts";
import {
  b8Factor,
  circulatingLossFraction,
  eddyLossFractionExample,
  shieldMutualReactance,
  standingVoltageV,
  type ShieldGeometry,
} from "./shield.ts";
import {
  GAP_METALLIC,
  GAP_NONMETALLIC_AIR,
  GAP_NONMETALLIC_SOLID,
  cylindricalResistance,
  shieldedThreeCoreInsulation,
  diffusivityFromRho,
  directBuriedEffectiveDiameterIn,
  ductWallPerTotalWatt,
  earthResistancePerTotalWatt,
  equivalentRadiusIn,
  fictitiousDiameterIn,
  gapResistancePerTotalWatt,
  geometricFactorGb,
  lossFactorFromLoadFactor,
  mutualResistancePerTotalWatt,
  type GapCoefficients,
} from "./thermal.ts";
import { ohmPerFtToMicroOhmPerFt, thermalQuantity, type ThermalQuantity } from "./units.ts";
import type {
  BondingMode,
  NormalizedBank,
  NormalizedCircuit,
  NormalizedConduit,
  NormalizedConductor,
  RatingKind,
  SolveMode,
} from "./types.ts";
import type { Issue } from "./types.ts";

const M_PER_IN = 0.0254;
const M_PER_FT = 0.3048;
const IN_PER_M = 1 / M_PER_IN;
const MAX_ITERATIONS = 200;
const TEMP_TOL_C = 0.001;
const AMP_TOL_A = 0.001;
const DAMP = 0.45;

/** 5e-7 m²/s, converted with 1550 in²/m². Standard value when site data is unavailable. */
const DIFFUSIVITY_CONSTANT_IN2_PER_H = 5e-7 * 1550 * 3600;

export interface QuantityFlags {
  quantity: string;
  where: string;
  label: "EXAMPLE DATA";
  reason: string;
}

export interface MutualContribution {
  fromConduitId: string;
  deltaTC: number;
  thermalOhmFoot: number;
  kelvinMeterPerWatt: number;
}

export interface B8Report {
  applies: boolean;
  geometry: string;
  approximate: boolean;
  xmMicroOhmPerFt: number;
  xmOhmPerM: number;
  ysc: number;
  factor: number;
  /** Ampacity from a solve that ignores shield loss, times the B.8 factor. */
  correctedCurrentA: number | null;
  fullLessConservativeThanB8: boolean;
  note: string | null;
}

export interface ConductorReport {
  id: string;
  circuitId: string;
  conduitId: string;
  kind: string;
  phase: string | null;
  currentA: number | null;
  temperatureC: number | null;
  limitC: number | null;
  overLimit: boolean;
  rdcOhmPerM: number;
  racOhmPerM: number;
  rdcMicroOhmPerFt: number;
  racMicroOhmPerFt: number;
  ycs: number;
  ycp: number;
  yc: number;
  ysc: number;
  yse: number;
  ys: number;
  yp: number;
  qs: number;
  qe: number;
  proximityApproximate: boolean;
  losses: {
    conductorWPerFt: number;
    shieldWPerFt: number;
    pipeWPerFt: number;
    conductorWPerM: number;
    shieldWPerM: number;
  };
  thermal: {
    /** Per this conductor's own I²R. */
    ri: ThermalQuantity;
    rj: ThermalQuantity;
    /** AmpCalc convention: gap resistance times the number of loss-producing conductors. */
    rsd: ThermalQuantity;
    rd: ThermalQuantity;
    re: ThermalQuantity;
    /**
     * Geometric factor of the core insulation in Ri = 0.012·ρ·G.
     * For a 1/C cable this is log10(Dins/d). For a shielded 3/C cable it is
     * the belted factor times the screening factor, in the same units.
     */
    geometricFactorG: number;
    /** Screening factor of a shielded 3/C cable. Null for a 1/C cable. */
    screeningFactor: number | null;
    /** Filler between shielded cores and the overall jacket. Zero for a 1/C cable. */
    rFiller: ThermalQuantity;
    /** Overall jacket of a 3/C cable, per conductor loss. Zero when the jacket is per core. */
    rJacketOverall: ThermalQuantity;
    /** Resistances that multiply the conduit's total watts. */
    rgapTotal: ThermalQuantity;
    rductTotal: ThermalQuantity;
    rearthTotal: ThermalQuantity;
    rJacketShared: ThermalQuantity;
  };
  temperatures: {
    conductorC: number | null;
    cableSurfaceC: number | null;
    shieldC: number | null;
    gapMeanC: number | null;
  };
  mutualDeltaTC: number;
  mutual: MutualContribution[];
  b8: B8Report | null;
  standingVoltageV: number | null;
  standingVoltageNote: string | null;
}

export interface CircuitReport {
  id: string;
  role: string;
  /** Per-conductor phase current. */
  currentA: number | null;
  /** Hottest conductor in the circuit. */
  temperatureC: number | null;
  limitC: number | null;
  loadFactor: number;
  lossFactor: number;
  bonding: BondingMode;
  limitingConductorId: string | null;
  emergencyNotApplicable: boolean;
}

export interface ConduitReport {
  id: string;
  depthM: number;
  directBuried: boolean;
  /** Outside diameter used for the earth path, metres. Duct OD, or the direct-buried effective diameter. */
  effectiveDiameterM: number;
  gapMeanC: number;
  totalLossWPerFt: number;
  totalLossWPerM: number;
  cableCountForGap: number;
  circumscribingCapped: boolean;
}

export interface RatingReport {
  ok: boolean;
  final: boolean;
  rating: RatingKind;
  method: "neher-mcgrath";
  methodLabel: "Neher-McGrath";
  verified: true;
  solveMode: SolveMode;
  iterations: number;
  residualC: number;
  residualA: number;
  converged: boolean;
  uniformScaleA: number | null;
  limiting: { conductorId: string; circuitId: string; temperatureC: number; limitC: number; kind: string }[];
  warnings: Issue[];
  errors: Issue[];
  assumptions: string[];
  exampleData: QuantityFlags[];
  geometry: {
    geometricFactorGb: number | null;
    equivalentRadiusM: number | null;
    fictitiousDiameterM: number;
    diffusivityIn2PerHour: number;
    diffusivityMode: "constant" | "from-rho";
    depthToCenterM: number | null;
  };
  conduits: ConduitReport[];
  conductors: ConductorReport[];
  circuits: CircuitReport[];
}

export interface BankSolveReport {
  ok: boolean;
  final: boolean;
  method: "neher-mcgrath" | "iec-style";
  methodLabel: string;
  verified: boolean;
  solveMode: SolveMode;
  units: "si";
  inputHash: string;
  warnings: Issue[];
  errors: Issue[];
  assumptions: string[];
  normal: RatingReport | null;
  emergency: RatingReport | null;
}

interface WorkConductor {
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
  currentA: number;
  tempC: number;
  emergencyNa: boolean;
}

interface WorkConduit {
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
  /** Phase cables only. Printed Re, Rsd and Rd use this count, not a neutral conductor. */
  phaseCount: number;
  /** Set for a direct-buried position. Null for a real duct, which uses its outside diameter. */
  effectiveDiameterIn: number | null;
  rFillerPerTotal: number;
  rJacketPerTotal: number;
  sharedJacket: boolean;
  sharedJacketOuterIn: number;
  sharedJacketInnerIn: number;
  sharedJacketRho: number;
  tmC: number;
}

interface WorkCircuit {
  src: NormalizedCircuit;
  mu: number;
  spacingIn: number;
  phaseIds: string[];
  neutralFraction: number;
  dielectricWPerFt: number;
}

interface Prepared {
  conductors: Map<string, WorkConductor>;
  conduits: Map<string, WorkConduit>;
  circuits: Map<string, WorkCircuit>;
  order: string[];
  conduitOrder: string[];
  scaled: boolean;
  gb: number | null;
  rbIn: number | null;
  dxIn: number;
  alpha: number;
  alphaMode: "constant" | "from-rho";
  depthToCenterIn: number | null;
  hasConcrete: boolean;
  rhoEarth: number;
  rhoConcrete: number;
  ambient: number;
  frequency: number;
  assumptions: string[];
  warnings: Issue[];
  errors: Issue[];
}

export function inputHash(value: unknown): string {
  const text = JSON.stringify(value);
  let h = 5381;
  for (let i = 0; i < text.length; i++) {
    h = ((h << 5) + h) ^ text.charCodeAt(i);
  }
  return (h >>> 0).toString(16).padStart(8, "0");
}

export function solveBank(bank: NormalizedBank, options?: { b8Comparison?: boolean }): BankSolveReport {
  const baseWarnings: Issue[] = [];
  const assumptions: string[] = [
    "Dielectric loss is zero (Wd = 0).",
    "Neher-McGrath is the method. The IEC-style method is not run.",
    "Thermal-ohm-foot formulas use the rounded factor 0.012, not ln(10)/(2π·30.48) = 0.012023.",
    "Mutual heating uses the earth thermal resistivity in the image term (Core equation 3). The concrete correction is applied on the self external path through Gb, not on each mutual path.",
    "For a loss factor below 1, mutual heating keeps peak loss on the part of the image path inside the fictitious diameter and applies μ only beyond it.",
    "Gap mean temperature is the average of the cable-surface temperature and the inner duct-wall temperature, updated each iteration.",
    "Conductors that share a conduit are one external heat source at the conduit centre. Offsets inside the conduit are not given their own images.",
  ];

  if (bank.method === "iec-style") {
    return {
      ok: false,
      final: false,
      method: "iec-style",
      methodLabel: "IEC-style, unverified",
      verified: false,
      solveMode: bank.solveMode,
      units: "si",
      inputHash: inputHash(bank),
      warnings: [],
      errors: [
        {
          code: "METHOD_NOT_IN_THIS_BUILD",
          message: "IEC-style, unverified is not calculated in this build. Neher-McGrath is the validated reference method.",
        },
      ],
      assumptions,
      normal: null,
      emergency: null,
    };
  }

  const structural = structuralIssues(bank);
  if (structural.errors.length > 0) {
    return {
      ok: false,
      final: false,
      method: "neher-mcgrath",
      methodLabel: "Neher-McGrath",
      verified: true,
      solveMode: bank.solveMode,
      units: "si",
      inputHash: inputHash(bank),
      warnings: structural.warnings,
      errors: structural.errors,
      assumptions,
      normal: null,
      emergency: null,
    };
  }
  baseWarnings.push(...structural.warnings);

  let prepared: Prepared;
  try {
    prepared = prepare(bank, "normal");
  } catch (err) {
    return {
      ok: false,
      final: false,
      method: "neher-mcgrath",
      methodLabel: "Neher-McGrath",
      verified: true,
      solveMode: bank.solveMode,
      units: "si",
      inputHash: inputHash(bank),
      warnings: baseWarnings,
      errors: [{ code: "PREPARE", message: err instanceof Error ? err.message : String(err) }],
      assumptions,
      normal: null,
      emergency: null,
    };
  }
  prepared.warnings.push(...baseWarnings);
  prepared.assumptions.push(...assumptions);

  const normal = solvePrepared(prepared, bank, "normal", options?.b8Comparison !== false);
  const emergency = solveEmergency(bank, normal, prepared, options?.b8Comparison !== false);

  const ok = normal.ok && (emergency == null || emergency.ok);
  const final = normal.final && (emergency == null || emergency.final);
  return {
    ok,
    final,
    method: "neher-mcgrath",
    methodLabel: "Neher-McGrath",
    verified: true,
    solveMode: bank.solveMode,
    units: "si",
    inputHash: inputHash(bank),
    warnings: dedupeIssues([...normal.warnings, ...(emergency?.warnings ?? [])]),
    errors: dedupeIssues([...normal.errors, ...(emergency?.errors ?? [])]),
    assumptions: normal.assumptions,
    normal,
    emergency,
  };
}

function solveEmergency(
  bank: NormalizedBank,
  normal: RatingReport,
  normalPrepared: Prepared,
  b8Comparison: boolean,
): RatingReport | null {
  const anyLimit = bank.conductors.some((c) => c.kind !== "ground" && c.tempEmergC != null);
  if (!anyLimit) {
    return null;
  }
  if (!normal.final) {
    return {
      ...emptyRating(bank, "emergency"),
      ok: false,
      errors: [
        {
          code: "EMERGENCY_SKIPPED",
          message: "Emergency rating was not run because the normal rating did not converge.",
        },
      ],
    };
  }
  const prepared = prepare(bank, "emergency");
  prepared.assumptions = [...normalPrepared.assumptions];
  prepared.warnings.push(...normalPrepared.warnings);
  // Hold conductors with no emergency limit at their normal current.
  for (const [id, work] of prepared.conductors) {
    if (work.emergencyNa) {
      const reported = normal.conductors.find((c) => c.id === id);
      work.currentA = reported?.currentA ?? 0;
      work.currentUnknown = false;
      work.tempUnknown = true;
      work.limitC = null;
    }
  }
  prepared.scaled = bank.solveMode === "A" && [...prepared.conductors.values()].some((c) => !c.emergencyNa && c.tempUnknown && bank.circuits.find((x) => x.id === c.src.circuitId)?.role === "solve-for");
  prepared.assumptions.push(
    "Conductors with no emergency temperature are held at their normal-run current during the emergency solve and reported as n/a. Steady-state emergency only.",
  );
  return solvePrepared(prepared, bank, "emergency", b8Comparison);
}

function emptyRating(bank: NormalizedBank, rating: RatingKind): RatingReport {
  return {
    ok: false,
    final: false,
    rating,
    method: "neher-mcgrath",
    methodLabel: "Neher-McGrath",
    verified: true,
    solveMode: bank.solveMode,
    iterations: 0,
    residualC: 0,
    residualA: 0,
    converged: false,
    uniformScaleA: null,
    limiting: [],
    warnings: [],
    errors: [],
    assumptions: [],
    exampleData: [],
    geometry: {
      geometricFactorGb: null,
      equivalentRadiusM: null,
      fictitiousDiameterM: 0,
      diffusivityIn2PerHour: 0,
      diffusivityMode: bank.diffusivity.mode,
      depthToCenterM: null,
    },
    conduits: [],
    conductors: [],
    circuits: [],
  };
}

function structuralIssues(bank: NormalizedBank): { errors: Issue[]; warnings: Issue[] } {
  const errors: Issue[] = [];
  const warnings: Issue[] = [];
  if (bank.conduits.length > 500 || bank.conductors.length > 1500) {
    errors.push({
      code: "MODEL_CAP",
      message: `Bank exceeds the hard cap of 500 conduits or 1,500 cables (${bank.conduits.length} conduits, ${bank.conductors.length} conductors).`,
    });
  } else if (bank.conduits.length >= 200 || bank.conductors.length >= 600) {
    warnings.push({
      code: "LARGE_MODEL",
      message: `Large model: ${bank.conduits.length} conduits, ${bank.conductors.length} conductors.`,
    });
  }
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
      if (circuit.construction === "3/C") {
        errors.push({
          code: "SPLIT_MULTICONDUCTOR",
          message: `Circuit ${circuit.id} is 3/C and cannot be split across conduits.`,
          path: circuit.id,
        });
      }
      const metallic = phaseConduits.filter((id) => conduitById.get(id)?.metallic);
      if (metallic.length > 0) {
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
    if (circuit.bonding === "cross-bonded" && circuit.minorSectionImbalance == null) {
      warnings.push({
        code: "CROSS_BOND_IMBALANCE",
        message: `Circuit ${circuit.id} is cross-bonded with no minor-section imbalance. Circulating loss from imbalance is taken as zero. Enter an imbalance to include it.`,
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

function prepare(bank: NormalizedBank, rating: RatingKind): Prepared {
  const errors: Issue[] = [];
  const warnings: Issue[] = [];
  const assumptions: string[] = [];
  const rhoEarth = bank.earthRhoKmPerW / 0.01;
  const rhoConcrete = bank.concreteRhoKmPerW / 0.01;
  const hasConcrete = bank.installation === "duct-bank";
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
  let rbIn: number | null = null;
  let depthToCenterIn: number | null = null;
  if (hasConcrete) {
    if (!bank.envelope) throw new Error("A duct bank needs an envelope.");
    const widthIn = bank.envelope.widthM * IN_PER_M;
    const heightIn = bank.envelope.heightM * IN_PER_M;
    rbIn = equivalentRadiusIn(widthIn, heightIn);
    depthToCenterIn = (bank.envelope.topDepthM + bank.envelope.heightM / 2) * IN_PER_M;
    gb = geometricFactorGb(depthToCenterIn, rbIn);
    if (gb == null) {
      errors.push({
        code: "GEOMETRIC_FACTOR",
        message: "The bank centre is not below the equivalent radius, so Gb is not real. Increase the cover or reduce the envelope.",
      });
    }
  }

  const circuits = new Map<string, WorkCircuit>();
  for (const circuit of bank.circuits) {
    const mu = circuit.lossFactor ?? lossFactorFromLoadFactor(circuit.loadFactor);
    if (circuit.lossFactor != null) {
      assumptions.push(`Circuit ${circuit.id}: loss factor μ = ${circuit.lossFactor} overrides 0.3·LF + 0.7·LF².`);
    }
    const phases = bank.conductors.filter((c) => c.circuitId === circuit.id && c.kind === "phase");
    const od = phases[0] ? phases[0].jacketOuterDiameterM * IN_PER_M : 0;
    circuits.set(circuit.id, {
      src: circuit,
      mu,
      spacingIn: 0,
      phaseIds: phases.map((p) => p.id),
      neutralFraction: circuit.neutralFraction,
      dielectricWPerFt: circuit.dielectricWPerM * M_PER_FT,
    });
    const spacing = circuit.phaseSpacingM != null ? circuit.phaseSpacingM * IN_PER_M : od;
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
    const threeC = members.some((c) => circuitOf(c.circuitId)?.construction === "3/C");
    const gap = gapFor(conduit.ductMedium);
    let gapCableCount = 1;
    let gapCableOdIn = 1;
    let sharedJacket = false;
    let sharedOuter = 0;
    let sharedInner = 0;
    let sharedRho = 0;
    let rFillerPerTotal = 0;
    let rJacketPerTotal = 0;
    const phaseMembers = members.filter((c) => c.kind === "phase");
    if (threeC) {
      const circuit = circuitOf(members[0]?.circuitId ?? "");
      const core = phaseMembers[0];
      gapCableCount = 1;
      const overallM = circuit?.overallDiameterM ?? core?.jacketOuterDiameterM ?? 0.0254;
      gapCableOdIn = overallM * IN_PER_M;
      if (core) {
        const buildM = core.shield?.wireDiameterM ?? core.shield?.thicknessM ?? 0;
        const dCoreIn = (core.shield ? core.shield.meanDiameterM + buildM : core.insulationOuterDiameterM) * IN_PER_M;
        const dOverallIn = overallM * IN_PER_M;
        const jacketThkIn = Math.max(0, (core.jacketOuterDiameterM - core.jacketInnerDiameterM) / 2) * IN_PER_M;
        const dUnderIn = jacketThkIn > 0 ? Math.max(dCoreIn, dOverallIn - 2 * jacketThkIn) : dOverallIn;
        const dGroupIn = 2.15 * dCoreIn;
        const fillerRho = core.jacketRhoKmPerW / 0.01;
        rFillerPerTotal = dUnderIn > dGroupIn ? cylindricalResistance(fillerRho, dUnderIn, dGroupIn) : 0;
        rJacketPerTotal = dOverallIn > dUnderIn ? cylindricalResistance(core.jacketRhoKmPerW / 0.01, dOverallIn, dUnderIn) : 0;
      }
    } else {
      gapCableCount = Math.max(1, phaseMembers.length);
      gapCableOdIn = Math.max(...phaseMembers.map((c) => c.jacketOuterDiameterM * IN_PER_M), 0);
    }
    const mus = members.map((c) => circuits.get(c.circuitId)?.mu ?? 1);
    const mu = mus.length ? Math.max(...mus) : 1;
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
      phaseCount: Math.max(1, phaseMembers.length),
      effectiveDiameterIn: conduit.directBuried
        ? directBuriedEffectiveDiameterIn(gapCableOdIn, members.filter((c) => c.kind === "phase").length, !threeC)
        : null,
      sharedJacket,
      sharedJacketOuterIn: sharedOuter,
      sharedJacketInnerIn: sharedInner,
      sharedJacketRho: sharedRho,
      rFillerPerTotal,
      rJacketPerTotal,
      tmC: 60,
    });
  }

  if (bank.conduits.some((conduit) => conduit.magnetic && conduit.pipeLossFactor == null && !conduit.directBuried)) {
    assumptions.push(
      "Magnetic steel conduit uses the Neher-McGrath steel-pipe loss factor (AIEE 57-660, Calculation of Losses). Set pipeLossFactor to override it.",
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
  if (bank.circuits.some((circuit) => circuit.construction === "3/C")) {
    assumptions.push(
      "A shielded 3/C cable uses the belted three-core geometric factor at a belt ratio of 1/2, times a screening factor (Anders, Rating of Electric Power Cables, thermal-resistance chapter; Neher-McGrath, AIEE 57-660, thermal resistance of the insulation). Filler and overall jacket stay separate layers. Filler resistivity is the jacket resistivity. Round cores.",
    );
  }
  if (bank.circuits.some((circuit) => circuit.neutralFraction > 0 && bank.conductors.some((conductor) => conductor.circuitId === circuit.id && conductor.shield?.form === "wires"))) {
    assumptions.push(
      "The neutral current (currentFraction times the mean phase current) is shared equally by the wire shields of that circuit and heats each shield as Ishield²·Rs. It is added to the circulating loss, it is not a separate conductor, and it is not counted in Re, Rsd, or Rd.",
    );
  }
  const mode = effectiveMode(bank.solveMode);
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
    const currentA = circuit.src.currentA ?? 100;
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
      currentA: currentA > 0 ? currentA : 100,
      tempC,
      emergencyNa,
    });
    order.push(src.id);
  }

  const scaled = mode === "A" && order.some((id) => {
    const c = conductors.get(id)!;
    return c.tempUnknown && !c.emergencyNa && circuits.get(c.src.circuitId)?.src.role === "solve-for";
  });

  return {
    conductors,
    conduits,
    circuits,
    order,
    conduitOrder: [...conduits.keys()],
    scaled,
    gb,
    rbIn,
    dxIn,
    alpha,
    alphaMode: bank.diffusivity.mode,
    depthToCenterIn,
    hasConcrete,
    rhoEarth,
    rhoConcrete,
    ambient: bank.ambientEarthC,
    frequency: bank.frequencyHz,
    assumptions,
    warnings,
    errors,
  };
}

function effectiveMode(mode: SolveMode): SolveMode {
  return mode;
}

function gapFor(medium: NormalizedConduit["ductMedium"]): GapCoefficients {
  if (medium === "metallic") return GAP_METALLIC;
  if (medium === "nonmetallic-in-air") return GAP_NONMETALLIC_AIR;
  return GAP_NONMETALLIC_SOLID;
}

interface Snapshot {
  rdcOhmPerFt: number;
  racOhmPerFt: number;
  ycs: number;
  ycp: number;
  yc: number;
  ysc: number;
  /** Closed-form geometry factor used by the B.8 check. The heat equation uses ysc. */
  yscClosed: number;
  b8Geometry: string;
  geometricFactorG: number;
  screeningFactor: number | null;
  yse: number;
  ys: number;
  yp: number;
  ri: number;
  rj: number;
  wCond: number;
  wShield: number;
  wPipe: number;
  wDielectric: number;
  shieldC: number;
  surfaceC: number;
  proximityApproximate: boolean;
  xm: ReturnType<typeof shieldMutualReactance> | null;
  bonding: BondingMode;
  geometryNote: string | null;
  geometryApproximate: boolean;
}

function pipeLossYp(prep: Prepared, conduit: WorkConduit): number {
  if (conduit.pipeLossOverride != null) return conduit.pipeLossOverride;
  if (!conduit.src.magnetic || !(conduit.wallIn > 0) || !(conduit.idIn > 0)) return 0;
  return steelConduitLossFactor({
    insideDiameterIn: conduit.idIn,
    wallThicknessIn: conduit.wallIn,
    frequencyHz: prep.frequency,
  }).yp;
}

function syncNeutralCurrents(prep: Prepared): void {
  for (const circuit of prep.circuits.values()) {
    if (!(circuit.neutralFraction > 0)) continue;
    const phases = circuit.phaseIds
      .map((id) => prep.conductors.get(id))
      .filter((work): work is WorkConductor => work != null && work.src.kind === "phase");
    if (phases.length === 0) continue;
    const phaseCurrent = phases.reduce((sum, work) => sum + work.currentA, 0) / phases.length;
    for (const id of prep.order) {
      const work = prep.conductors.get(id)!;
      if (work.src.circuitId === circuit.src.id && work.src.kind === "neutral") {
        work.currentA = phaseCurrent * circuit.neutralFraction;
      }
    }
  }
}

function collinearPitchIn(points: { x: number; y: number }[]): number | null {
  if (points.length < 2) return null;
  let mx = 0;
  let my = 0;
  for (const point of points) {
    mx += point.x;
    my += point.y;
  }
  mx /= points.length;
  my /= points.length;
  let sxx = 0;
  let syy = 0;
  let sxy = 0;
  for (const point of points) {
    const dx = point.x - mx;
    const dy = point.y - my;
    sxx += dx * dx;
    syy += dy * dy;
    sxy += dx * dy;
  }
  const theta = 0.5 * Math.atan2(2 * sxy, sxx - syy);
  const cosine = Math.cos(theta);
  const sine = Math.sin(theta);
  const along: number[] = [];
  let maxPerp = 0;
  for (const point of points) {
    const dx = point.x - mx;
    const dy = point.y - my;
    along.push(dx * cosine + dy * sine);
    maxPerp = Math.max(maxPerp, Math.abs(-dx * sine + dy * cosine));
  }
  along.sort((a, b) => a - b);
  const span = along[along.length - 1]! - along[0]!;
  if (!(span > 0) || maxPerp > 0.05 * span) return null;
  const steps: number[] = [];
  for (let i = 1; i < along.length; i++) steps.push(along[i]! - along[i - 1]!);
  const pitch = steps[0]!;
  if (!(pitch > 0) || !steps.every((step) => Math.abs(step - pitch) <= 0.05 * pitch)) return null;
  return pitch;
}

function laidCentre(prep: Prepared, work: WorkConductor): { xIn: number; yIn: number } {
  const conduit = prep.conduits.get(work.src.conduitId)!;
  const circuit = prep.circuits.get(work.src.circuitId)!;
  const mates = circuit.phaseIds
    .map((id) => prep.conductors.get(id))
    .filter((other): other is WorkConductor => other != null && other.src.kind === "phase" && other.src.conduitId === work.src.conduitId);
  if (mates.length <= 1) return { xIn: conduit.xIn, yIn: conduit.depthIn };
  const index = Math.max(0, mates.findIndex((other) => other.src.id === work.src.id));
  const spacing = circuit.spacingIn;
  if (circuit.src.arrangement === "flat") {
    return { xIn: conduit.xIn + (index - (mates.length - 1) / 2) * spacing, yIn: conduit.depthIn };
  }
  const radius = mates.length === 3 ? spacing / Math.sqrt(3) : spacing / (2 * Math.sin(Math.PI / mates.length));
  const angle = -Math.PI / 2 + (index * 2 * Math.PI) / mates.length;
  return { xIn: conduit.xIn + radius * Math.cos(angle), yIn: conduit.depthIn + radius * Math.sin(angle) };
}

function sheathInput(prep: Prepared, work: WorkConductor): SheathCableInput | null {
  const shield = work.src.shield;
  if (!shield || work.src.kind !== "phase") return null;
  const circuit = prep.circuits.get(work.src.circuitId)!;
  if (circuit.src.bonding !== "both-ends" && circuit.src.bonding !== "cross-bonded") return null;
  const rdc = scaleResistance(work.rdc20OhmPerFt, work.alpha, 20, work.tempC);
  const ri = cylindricalResistance(work.insRho, work.insOuterIn, work.diameterIn);
  const ycs = skinFactor(rdc / M_PER_FT, work.src.ks, prep.frequency);
  const spacing = proximitySpacing(prep, work, circuit);
  const ycp = spacing.spacingIn > 0
    ? proximityFactor(rdc / M_PER_FT, work.src.kp, prep.frequency, work.diameterIn * M_PER_IN, spacing.spacingIn * M_PER_IN)
    : 0;
  const rac = rdc * (1 + ycs + ycp);
  const shieldC = work.tempC - work.currentA * work.currentA * rac * ri;
  const rs = scaleResistance(shield.rdc20OhmPerM * M_PER_FT, shield.alphaPerC, 20, shieldC);
  const place = laidCentre(prep, work);
  return {
    id: work.src.id,
    xIn: place.xIn,
    yIn: place.yIn,
    currentA: work.currentA,
    phaseDeg: phaseAngleDeg(work.src.phase),
    shieldResistanceMicroOhmPerFt: rs * 1e6,
    shieldMeanDiameterIn: shield.meanDiameterM * IN_PER_M,
    conductorRdcMicroOhmPerFt: rdc * 1e6,
  };
}

function circulatingFromMatrix(prep: Prepared, ignoreShield: boolean): Map<string, number> {
  const out = new Map<string, number>();
  if (ignoreShield) return out;
  const both: SheathCableInput[] = [];
  const cross = new Map<string, SheathCableInput[]>();
  for (const id of prep.order) {
    const work = prep.conductors.get(id)!;
    const input = sheathInput(prep, work);
    if (!input) continue;
    const bonding = prep.circuits.get(work.src.circuitId)!.src.bonding;
    if (bonding === "both-ends") both.push(input);
    else if (bonding === "cross-bonded") {
      const list = cross.get(work.src.circuitId) ?? [];
      list.push(input);
      cross.set(work.src.circuitId, list);
    }
  }
  if (both.length >= 2) {
    for (const row of solveSheathCurrents(both, prep.frequency)) out.set(row.id, row.ysc);
  }
  for (const [circuitId, group] of cross) {
    const imbalance = prep.circuits.get(circuitId)?.src.minorSectionImbalance ?? 0;
    if (group.length >= 2 && imbalance > 0) {
      for (const row of solveSheathCurrents(group, prep.frequency)) out.set(row.id, imbalance * row.ysc);
    }
  }
  return out;
}

function wireNeutralFraction(prep: Prepared, work: WorkConductor, circuit: WorkCircuit, shieldC: number, rdc: number): number {
  const shield = work.src.shield;
  if (shield?.form !== "wires" || !(circuit.neutralFraction > 0) || !(rdc > 0) || !(work.currentA > 0)) return 0;
  const phases = circuit.phaseIds
    .map((id) => prep.conductors.get(id))
    .filter((other): other is WorkConductor => other != null && other.src.kind === "phase" && other.src.shield?.form === "wires");
  if (phases.length === 0) return 0;
  const mean = phases.reduce((sum, other) => sum + other.currentA, 0) / phases.length;
  const inThisShield = (circuit.neutralFraction * mean) / phases.length;
  const rs = scaleResistance(shield.rdc20OhmPerM * M_PER_FT, shield.alphaPerC, 20, shieldC);
  return (inThisShield * inThisShield * rs) / (work.currentA * work.currentA * rdc);
}

function evaluate(prep: Prepared, ignoreShield: boolean): Map<string, Snapshot> {
  syncNeutralCurrents(prep);
  const matrixYsc = circulatingFromMatrix(prep, ignoreShield);
  const out = new Map<string, Snapshot>();
  for (const id of prep.order) {
    const work = prep.conductors.get(id)!;
    const circuit = prep.circuits.get(work.src.circuitId)!;
    const conduit = prep.conduits.get(work.src.conduitId)!;
    const rdc = scaleResistance(work.rdc20OhmPerFt, work.alpha, 20, work.tempC);
    const rdcM = rdc / M_PER_FT;
    const ycs = skinFactor(rdcM, work.src.ks, prep.frequency);
    const spacing = proximitySpacing(prep, work, circuit);
    const ycp = spacing.spacingIn > 0
      ? proximityFactor(rdcM, work.src.kp, prep.frequency, work.diameterIn * M_PER_IN, spacing.spacingIn * M_PER_IN)
      : 0;
    const yc = ycs + ycp;
    const rac = rdc * (1 + yc);
    const threeC = circuit.src.construction === "3/C";
    const screened = threeC ? shieldedThreeCoreInsulation(work.diameterIn, work.insOuterIn) : null;
    const geometricFactorG = screened
      ? screened.gLog10
      : work.insOuterIn > work.diameterIn ? Math.log10(work.insOuterIn / work.diameterIn) : 0;
    const ri = 0.012 * work.insRho * geometricFactorG;
    const rj = threeC ? 0 : cylindricalResistance(work.jacketRho, work.jacketOuterIn, work.jacketInnerIn);
    const wCond = work.currentA * work.currentA * rac;
    const shieldC = work.tempC - wCond * ri;
    let ysc = 0;
    let yscClosed = 0;
    let b8Geometry = circuit.src.arrangement;
    let yse = 0;
    let xm: ReturnType<typeof shieldMutualReactance> | null = null;
    let geometryApproximate = spacing.approximate;
    let geometryNote: string | null = spacing.note;
    const bonding = circuit.src.bonding;
    if (!ignoreShield && work.src.shield && bonding !== "none") {
      const shield = work.src.shield;
      const rs = scaleResistance(shield.rdc20OhmPerM * M_PER_FT, shield.alphaPerC, 20, shieldC);
      const xmGeom = xmGeometry(prep, circuit);
      xm = shieldMutualReactance({
        geometry: xmGeom.geometry,
        spacingIn: xmGeom.spacingIn,
        shieldMeanDiameterIn: shield.meanDiameterM * IN_PER_M,
        conduitInsideDiameterIn: conduit.idIn,
        frequencyHz: prep.frequency,
      });
      geometryApproximate = geometryApproximate || xmGeom.approximate || xm.fellBack;
      b8Geometry = xmGeom.geometry;
      geometryNote = [geometryNote, xmGeom.note, xm.note].filter(Boolean).join(" ") || null;
      const yscSolid = circulatingLossFraction(ohmPerFtToMicroOhmPerFt(rs), ohmPerFtToMicroOhmPerFt(rdc), xm.microOhmPerFt);
      yscClosed = bonding === "cross-bonded" ? (circuit.src.minorSectionImbalance ?? 0) * yscSolid : bonding === "both-ends" ? yscSolid : 0;
      if (matrixYsc.has(id)) {
        ysc = matrixYsc.get(id)!;
        geometryNote = [geometryNote, "Circulating loss uses the phase-label mutual-reactance matrix."].filter(Boolean).join(" ");
      } else ysc = yscClosed;
      yse = eddyLossFractionExample({
        shieldResistanceOhmPerM: rs / M_PER_FT,
        conductorRdcOhmPerM: rdcM,
        shieldMeanDiameterM: shield.meanDiameterM,
        spacingM: xmGeom.spacingIn * M_PER_IN,
        frequencyHz: prep.frequency,
      });
    }
    const yNeutral = wireNeutralFraction(prep, work, circuit, shieldC, rdc);
    const ys = ysc + yse + yNeutral;
    const yp = pipeLossYp(prep, conduit);
    const wShield = work.currentA * work.currentA * rdc * ys;
    const wPipe = work.currentA * work.currentA * rdc * yp;
    const wDielectric = circuit.dielectricWPerFt;
    out.set(id, {
      rdcOhmPerFt: rdc,
      racOhmPerFt: rac,
      ycs,
      ycp,
      yc,
      ysc,
      yscClosed,
      b8Geometry,
      yse,
      ys,
      yp,
      ri,
      rj,
      wCond,
      wShield,
      wPipe,
      wDielectric,
      shieldC,
      surfaceC: work.tempC - wCond * ri - (wCond + wShield) * rj,
      proximityApproximate: spacing.approximate,
      xm,
      bonding,
      geometryNote,
      geometryApproximate,
      geometricFactorG,
      screeningFactor: screened?.screeningFactor ?? null,
    });
  }
  applyOuterCableSurface(prep, out);
  return out;
}

/**
 * The per-core jacket is not the outside of a 3/C cable. The air-gap mean
 * uses the overall surface: core surface minus the cable's total loss times
 * the filler and overall-jacket resistances.
 */
function applyOuterCableSurface(prep: Prepared, snap: Map<string, Snapshot>): void {
  for (const conduit of prep.conduits.values()) {
    const beyond = conduit.rFillerPerTotal + conduit.rJacketPerTotal;
    if (!(beyond > 0)) continue;
    let totalWPerFt = 0;
    const ids: string[] = [];
    for (const id of conduit.heatIds) {
      const row = snap.get(id);
      if (!row) continue;
      totalWPerFt += row.wCond + row.wShield + row.wDielectric;
      ids.push(id);
    }
    const drop = totalWPerFt * beyond;
    for (const id of ids) {
      const row = snap.get(id)!;
      row.surfaceC -= drop;
    }
  }
}

function proximitySpacing(
  prep: Prepared,
  work: WorkConductor,
  circuit: WorkCircuit,
): { spacingIn: number; approximate: boolean; note: string | null } {
  const phases = circuit.phaseIds.map((id) => prep.conductors.get(id)!).filter(Boolean);
  if (phases.length < 2) return { spacingIn: 0, approximate: false, note: null };
  const conduits = new Set(phases.map((p) => p.src.conduitId));
  if (conduits.size === 1 && circuit.src.arrangement !== "flat") {
    return { spacingIn: circuit.spacingIn, approximate: circuit.src.arrangement === "cradled", note: circuit.src.arrangement === "cradled" ? "Cradled proximity uses the touching spacing in the trefoil expression." : null };
  }
  if (conduits.size === 1 && circuit.src.arrangement === "flat") {
    const s = circuit.spacingIn;
    const distances: number[] = [];
    for (let i = 0; i < phases.length; i++) {
      for (let j = i + 1; j < phases.length; j++) distances.push(s * Math.abs(i - j));
    }
    return {
      spacingIn: geometricMean(distances),
      approximate: true,
      note: "Flat proximity uses the geometric mean spacing in the trefoil expression.",
    };
  }
  const distances: number[] = [];
  for (const otherId of circuit.phaseIds) {
    if (otherId === work.src.id) continue;
    const other = prep.conductors.get(otherId)!;
    if (other.src.conduitId === work.src.conduitId) {
      distances.push(circuit.spacingIn);
    } else {
      const a = prep.conduits.get(work.src.conduitId)!;
      const b = prep.conduits.get(other.src.conduitId)!;
      distances.push(Math.hypot(a.xIn - b.xIn, a.depthIn - b.depthIn));
    }
  }
  return {
    spacingIn: geometricMean(distances),
    approximate: true,
    note: "Phase spacing is the geometric mean of the actual centres. Proximity is flagged approximate.",
  };
}

function xmGeometry(
  prep: Prepared,
  circuit: WorkCircuit,
): { geometry: ShieldGeometry; spacingIn: number; approximate: boolean; note: string | null } {
  const phases = circuit.phaseIds.map((id) => prep.conductors.get(id)!);
  const conduitIds = [...new Set(phases.map((p) => p.src.conduitId))];
  if (conduitIds.length === 1) {
    const geometry: ShieldGeometry = circuit.src.arrangement === "flat"
      ? "flat"
      : circuit.src.arrangement === "cradled"
        ? "cradled"
        : "equilateral";
    return { geometry, spacingIn: circuit.spacingIn, approximate: false, note: null };
  }
  const points = conduitIds.map((id) => {
    const conduit = prep.conduits.get(id)!;
    return { x: conduit.xIn, y: conduit.depthIn };
  });
  const pitch = collinearPitchIn(points);
  if (pitch != null) {
    return {
      geometry: "flat",
      spacingIn: pitch,
      approximate: false,
      note: "Collinear, equally spaced ducts use the flat shield formula.",
    };
  }
  const distances: number[] = [];
  for (let i = 0; i < conduitIds.length; i++) {
    for (let j = i + 1; j < conduitIds.length; j++) {
      const a = prep.conduits.get(conduitIds[i]!)!;
      const b = prep.conduits.get(conduitIds[j]!)!;
      distances.push(Math.hypot(a.xIn - b.xIn, a.depthIn - b.depthIn));
    }
  }
  return {
    geometry: "equilateral",
    spacingIn: geometricMean(distances),
    approximate: true,
    note: "Split-circuit shield reactance uses the geometric mean spacing in the equilateral expression.",
  };
}

interface ThermalField {
  rgap: number;
  rduct: number;
  rearth: number;
  rjShared: number;
  gapCapped: boolean;
  /** Circumscribing diameter used in the air-gap formula, inches. */
  equivalentDiameterIn: number;
  qGap: number;
  qEarth: number;
  /** 3/C filler and overall jacket, per total watt. */
  rFiller: number;
  rJacketLayer: number;
}

function fieldOf(prep: Prepared, snap: Map<string, Snapshot>): Map<string, ThermalField> {
  const fields = new Map<string, ThermalField>();
  for (const [id, conduit] of prep.conduits) {
    const heats = conduit.heatIds.filter((hid) => prep.conductors.has(hid));
    let qGap = 0;
    let qPipe = 0;
    for (const hid of heats) {
      const s = snap.get(hid);
      if (!s) continue;
      qGap += s.wCond + s.wShield;
      qPipe += s.wPipe;
    }
    const bare = conduit.directBuried || !(conduit.odIn > 0);
    const gap = bare
      ? { resistance: 0, circumscribingIn: 0, capped: false }
      : gapResistancePerTotalWatt(conduit.gap, conduit.tmC, conduit.gapCableOdIn, conduit.gapCableCount);
    const rduct = bare || !(conduit.wallIn > 0) ? 0 : ductWallPerTotalWatt(conduit.wallRho, conduit.wallIn, conduit.odIn);
    let qDielectric = 0;
    for (const hid of heats) qDielectric += snap.get(hid)?.wDielectric ?? 0;
    qGap += qDielectric;
    const de = conduit.effectiveDiameterIn != null && conduit.effectiveDiameterIn > 0
      ? conduit.effectiveDiameterIn
      : conduit.odIn;
    const rearth = earthResistancePerTotalWatt({
      rhoConcreteCcmPerW: prep.rhoConcrete,
      rhoEarthCcmPerW: prep.rhoEarth,
      mu: conduit.mu,
      depthIn: conduit.depthIn,
      outerDiameterIn: de,
      gb: prep.gb ?? 0,
      dxIn: prep.dxIn,
      hasConcrete: prep.hasConcrete && prep.gb != null,
    });
    const rjShared = conduit.sharedJacket
      ? cylindricalResistance(conduit.sharedJacketRho, conduit.sharedJacketOuterIn, conduit.sharedJacketInnerIn)
      : 0;
    fields.set(id, {
      rgap: conduit.odIn > 0 ? gap.resistance : 0,
      rduct,
      rearth,
      rjShared,
      gapCapped: gap.capped,
      equivalentDiameterIn: gap.circumscribingIn,
      qGap,
      qEarth: qGap + qPipe,
      rFiller: conduit.rFillerPerTotal,
      rJacketLayer: conduit.rJacketPerTotal,
    });
  }
  return fields;
}

function mutualRise(prep: Prepared, fields: Map<string, ThermalField>): Map<string, { total: number; parts: MutualContribution[] }> {
  const out = new Map<string, { total: number; parts: MutualContribution[] }>();
  for (const id of prep.conduitOrder) {
    const target = prep.conduits.get(id)!;
    let total = 0;
    const parts: MutualContribution[] = [];
    for (const otherId of prep.conduitOrder) {
      if (otherId === id) continue;
      const other = prep.conduits.get(otherId)!;
      const q = fields.get(otherId)?.qEarth ?? 0;
      if (q === 0) continue;
      const spacing = Math.hypot(target.xIn - other.xIn, target.depthIn - other.depthIn);
      const image = Math.hypot(target.xIn - other.xIn, target.depthIn + other.depthIn);
      if (!(spacing > 0)) continue;
      const rm = mutualResistancePerTotalWatt({
        rhoEarthCcmPerW: prep.rhoEarth,
        mu: other.mu,
        spacingIn: spacing,
        imageSpacingIn: image,
        dxIn: prep.dxIn,
      });
      const delta = q * rm;
      total += delta;
      parts.push({
        fromConduitId: otherId,
        deltaTC: delta,
        thermalOhmFoot: rm,
        kelvinMeterPerWatt: rm / (1 / M_PER_FT),
      });
    }
    out.set(id, { total, parts });
  }
  return out;
}

function temperatureFrom(
  snap: Snapshot,
  field: ThermalField,
  mutual: number,
  ambient: number,
  othersGapW: number,
  othersPipeW: number,
): number {
  const ownElec = snap.wCond + snap.wShield;
  const ownGap = ownElec + snap.wDielectric;
  return ambient
    + mutual
    + snap.wCond * snap.ri
    + ownElec * snap.rj
    + snap.wDielectric * (0.5 * snap.ri + snap.rj)
    + (othersGapW + ownGap) * (field.rgap + field.rduct + field.rjShared + field.rFiller + field.rJacketLayer)
    + (othersGapW + othersPipeW + ownGap + snap.wPipe) * field.rearth;
}

interface RelaxResult {
  iterations: number;
  residualC: number;
  residualA: number;
  converged: boolean;
  snap: Map<string, Snapshot>;
  fields: Map<string, ThermalField>;
  mutuals: Map<string, { total: number; parts: MutualContribution[] }>;
}

function mutualOhmFt(prep: Prepared, fromId: string, toId: string): number {
  if (fromId === toId) return 0;
  const from = prep.conduits.get(fromId)!;
  const to = prep.conduits.get(toId)!;
  const spacing = Math.hypot(to.xIn - from.xIn, to.depthIn - from.depthIn);
  const image = Math.hypot(to.xIn - from.xIn, to.depthIn + from.depthIn);
  if (!(spacing > 0) || !(image > spacing)) return 0;
  return mutualResistancePerTotalWatt({
    rhoEarthCcmPerW: prep.rhoEarth,
    mu: from.mu,
    spacingIn: spacing,
    imageSpacingIn: image,
    dxIn: prep.dxIn,
  });
}

/** Coupled currents at frozen temperature and gap state. Returns I² for each unknown. */
function solveUnknownCurrents(prep: Prepared, snap: Map<string, Snapshot>, fields: Map<string, ThermalField>): Map<string, number> {
  const ids = prep.order.filter((id) => prep.conductors.get(id)!.currentUnknown);
  const index = new Map(ids.map((id, i) => [id, i]));
  const n = ids.length;
  const out = new Map<string, number>();
  if (n === 0) return out;
  const gapPerP = new Map<string, number>();
  const pipePerP = new Map<string, number>();
  for (const id of prep.order) {
    const s = snap.get(id)!;
    gapPerP.set(id, s.racOhmPerFt + s.rdcOhmPerFt * s.ys);
    pipePerP.set(id, s.rdcOhmPerFt * s.yp);
  }
  const coef = (iId: string, jId: string): number => {
    const iWork = prep.conductors.get(iId)!;
    const jWork = prep.conductors.get(jId)!;
    const jSnap = snap.get(jId)!;
    const field = fields.get(iWork.src.conduitId)!;
    const gapP = gapPerP.get(jId)!;
    const pipeP = pipePerP.get(jId)!;
    let c = 0;
    if (iId === jId) c += jSnap.racOhmPerFt * jSnap.ri + gapP * jSnap.rj;
    if (iWork.src.conduitId === jWork.src.conduitId) {
      c += gapP * (field.rgap + field.rduct + field.rjShared + field.rFiller + field.rJacketLayer);
      c += (gapP + pipeP) * field.rearth;
    } else {
      c += (gapP + pipeP) * mutualOhmFt(prep, jWork.src.conduitId, iWork.src.conduitId);
    }
    return c;
  };
  const matrix = Array.from({ length: n }, () => new Array<number>(n).fill(0));
  const rhs = new Array<number>(n).fill(0);
  for (let i = 0; i < n; i++) {
    const iId = ids[i]!;
    const work = prep.conductors.get(iId)!;
    let b = work.tempC - prep.ambient - dielectricDrop(prep, snap, fields, iId);
    for (const jId of prep.order) {
      const c = coef(iId, jId);
      const column = index.get(jId);
      if (column != null) matrix[i]![column] += c;
      else b -= c * prep.conductors.get(jId)!.currentA ** 2;
    }
    rhs[i] = b;
  }
  const solved = linearSolve(matrix, rhs);
  for (let i = 0; i < n; i++) out.set(ids[i]!, Math.max(0, solved[i] ?? 0));
  return out;
}

/** Temperature already used by dielectric loss, which does not scale with I². */
function dielectricDrop(
  prep: Prepared,
  snap: Map<string, Snapshot>,
  fields: Map<string, ThermalField>,
  iId: string,
): number {
  const iWork = prep.conductors.get(iId)!;
  const iSnap = snap.get(iId)!;
  const field = fields.get(iWork.src.conduitId)!;
  const heats = prep.conduits.get(iWork.src.conduitId)!.heatIds;
  let wdDuct = 0;
  for (const hid of heats) wdDuct += snap.get(hid)?.wDielectric ?? 0;
  let drop = iSnap.wDielectric * (0.5 * iSnap.ri + iSnap.rj);
  drop += wdDuct * (field.rgap + field.rduct + field.rjShared + field.rFiller + field.rJacketLayer + field.rearth);
  for (const otherId of prep.conduitOrder) {
    if (otherId === iWork.src.conduitId) continue;
    let wd = 0;
    for (const hid of prep.conduits.get(otherId)!.heatIds) wd += snap.get(hid)?.wDielectric ?? 0;
    if (wd === 0) continue;
    drop += wd * mutualOhmFt(prep, otherId, iWork.src.conduitId);
  }
  return drop;
}

function linearSolve(matrix: number[][], rhs: number[]): number[] {
  const n = rhs.length;
  const a = matrix.map((row, i) => [...row, rhs[i] ?? 0]);
  for (let col = 0; col < n; col++) {
    let pivot = col;
    for (let r = col + 1; r < n; r++) {
      if (Math.abs(a[r]![col]!) > Math.abs(a[pivot]![col]!)) pivot = r;
    }
    const swap = a[col]!;
    a[col] = a[pivot]!;
    a[pivot] = swap;
    const div = a[col]![col]!;
    if (Math.abs(div) < 1e-18) continue;
    for (let c = col; c <= n; c++) a[col]![c] = a[col]![c]! / div;
    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const factor = a[r]![col]!;
      if (factor === 0) continue;
      for (let c = col; c <= n; c++) a[r]![c] = a[r]![c]! - factor * a[col]![c]!;
    }
  }
  return a.map((row) => row[n] ?? 0);
}

function relax(prep: Prepared, deadlineMs: number): RelaxResult {
  let snap = evaluate(prep, false);
  let fields = fieldOf(prep, snap);
  let mutuals = mutualRise(prep, fields);
  let iterations = 0;
  let residualC = Infinity;
  let residualA = Infinity;
  let converged = false;
  let runaway = false;
  while (iterations < MAX_ITERATIONS && Date.now() < deadlineMs && !runaway) {
    iterations += 1;
    snap = evaluate(prep, false);
    fields = fieldOf(prep, snap);
    mutuals = mutualRise(prep, fields);
    residualC = 0;
    residualA = 0;
    const solvedP = solveUnknownCurrents(prep, snap, fields);
    for (const [id, p] of solvedP) {
      const work = prep.conductors.get(id)!;
      const iNew = Math.sqrt(p);
      residualA = Math.max(residualA, Math.abs(iNew - work.currentA));
      // Full step: the currents are solved together. A short damp keeps the
      // gap-temperature feedback from stepping over the root.
      work.currentA = work.currentA + 0.7 * (iNew - work.currentA);
    }
    snap = evaluate(prep, false);
    fields = fieldOf(prep, snap);
    mutuals = mutualRise(prep, fields);
    for (const id of prep.order) {
      const work = prep.conductors.get(id)!;
      if (!work.tempUnknown) continue;
      const s = snap.get(id);
      if (!s) continue;
      const field = fields.get(work.src.conduitId)!;
      const mutual = mutuals.get(work.src.conduitId)?.total ?? 0;
      let othersGap = 0;
      let othersPipe = 0;
      for (const hid of prep.conduits.get(work.src.conduitId)!.heatIds) {
        if (hid === id) continue;
        const o = snap.get(hid);
        if (!o) continue;
        othersGap += o.wCond + o.wShield + o.wDielectric;
        othersPipe += o.wPipe;
      }
      const tNew = temperatureFrom(s, field, mutual, prep.ambient, othersGap, othersPipe);
      if (!Number.isFinite(tNew) || tNew > 1000) {
        residualC = Number.POSITIVE_INFINITY;
        work.tempC = Math.min(Number.isFinite(work.tempC) ? work.tempC : prep.ambient, 1000);
        runaway = true;
        break;
      }
      residualC = Math.max(residualC, Math.abs(tNew - work.tempC));
      work.tempC = work.tempC + DAMP * (tNew - work.tempC);
    }
    if (runaway) break;
    for (const [cid, conduit] of prep.conduits) {
      const heats = conduit.heatIds.filter((id) => prep.conductors.has(id));
      let surfaceSum = 0;
      let nSurf = 0;
      for (const hid of heats) {
        const s = snap.get(hid);
        if (!s) continue;
        surfaceSum += s.surfaceC;
        nSurf += 1;
      }
      const avgSurface = nSurf ? surfaceSum / nSurf : prep.ambient;
      const field = fields.get(cid)!;
      const tInner = avgSurface - field.qGap * field.rgap;
      const tmNew = 0.5 * (avgSurface + tInner);
      conduit.tmC = conduit.tmC + DAMP * (tmNew - conduit.tmC);
    }
    if (residualC < TEMP_TOL_C && residualA < AMP_TOL_A) {
      converged = true;
      break;
    }
  }
  snap = evaluate(prep, false);
  fields = fieldOf(prep, snap);
  mutuals = mutualRise(prep, fields);
  return { iterations, residualC, residualA, converged, snap, fields, mutuals };
}

function safeRelax(prep: Prepared, deadlineMs: number): RelaxResult {
  try {
    const result = relax(prep, deadlineMs);
    for (const work of prep.conductors.values()) {
      if (!Number.isFinite(work.tempC) || !Number.isFinite(work.currentA)) {
        return { ...result, converged: false, residualC: Number.POSITIVE_INFINITY };
      }
    }
    return result;
  } catch {
    return {
      iterations: 0,
      residualC: Number.POSITIVE_INFINITY,
      residualA: Number.POSITIVE_INFINITY,
      converged: false,
      snap: new Map(),
      fields: new Map(),
      mutuals: new Map(),
    };
  }
}

const GAP_FIT_MIN_DIAMETER_IN = 1;
const GAP_FIT_DROP_LOW_C = 10;
const GAP_FIT_DROP_HIGH_C = 40;

function noteAirGapValidity(prep: Prepared, fields: Map<string, ThermalField>): void {
  for (const [id, conduit] of prep.conduits) {
    if (conduit.directBuried || !(conduit.odIn > 0)) continue;
    const field = fields.get(id);
    if (!field || !(field.rgap > 0)) continue;
    const diameterLow = field.equivalentDiameterIn > 0 && field.equivalentDiameterIn < GAP_FIT_MIN_DIAMETER_IN;
    const drop = field.qGap * field.rgap;
    const dropFar = field.qGap > 1e-6 && (drop < GAP_FIT_DROP_LOW_C || drop > GAP_FIT_DROP_HIGH_C);
    if (!diameterLow && !dropFar) continue;
    const where = `Conduit ${id} at x ${conduit.xIn.toFixed(1)} in, depth ${conduit.depthIn.toFixed(1)} in`;
    const reasons: string[] = [];
    if (diameterLow) reasons.push(`equivalent diameter ${field.equivalentDiameterIn.toFixed(2)} in is under 1 in`);
    if (dropFar) reasons.push(`cable-to-duct drop ${drop.toFixed(1)} °C is far from 20 °C`);
    prep.warnings.push({
      code: "AIR_GAP_RANGE",
      path: id,
      message: `${where}: ${reasons.join("; ")}. The Neher-McGrath air-gap correlation was fitted for equivalent diameters of about 1–4 in and a cable-to-duct drop near 20 °C. The gap formula is unchanged.`,
    });
  }
}

function nonConvergence(prep: Prepared, bank: NormalizedBank, rating: RatingKind, relaxed: RelaxResult): RatingReport {
  return finish(prep, bank, rating, null, relaxed, null);
}

function solvePrepared(prep: Prepared, bank: NormalizedBank, rating: RatingKind, b8Comparison: boolean): RatingReport {
  if (prep.errors.length > 0) {
    return finish(prep, bank, rating, null, {
      iterations: 0,
      residualC: 0,
      residualA: 0,
      converged: false,
      snap: new Map(),
      fields: new Map(),
      mutuals: new Map(),
    }, null);
  }
  const deadline = Date.now() + 60_000;
  if (!prep.scaled) {
    const relaxed = safeRelax(prep, deadline);
    if (!relaxed.converged) return nonConvergence(prep, bank, rating, relaxed);
    const noshield = b8Comparison ? solveIgnoringShield(prep, bank, rating, deadline) : null;
    return finish(prep, bank, rating, null, relaxed, noshield);
  }
  // Mode A: bracket the uniform scale on temperature margin, starting low.
  // Doubling from a large seed (the old 100 A start) runs small conductors
  // past the point where no steady temperature exists.
  const scaledIds = prep.order.filter((id) => {
    const work = prep.conductors.get(id)!;
    const role = prep.circuits.get(work.src.circuitId)!.src.role;
    return role === "solve-for" && work.src.kind === "phase" && work.tempUnknown && !work.emergencyNa;
  });
  const applyScale = (scale: number) => {
    for (const id of scaledIds) {
      const work = prep.conductors.get(id)!;
      work.currentA = scale * work.share;
    }
  };
  const overLimit = (): { fixedCurrent: string[]; fixedTemp: string[]; scaled: string[] } => {
    const fixedCurrent: string[] = [];
    const fixedTemp: string[] = [];
    const scaled: string[] = [];
    for (const id of prep.order) {
      const work = prep.conductors.get(id)!;
      if (work.limitC == null) continue;
      const role = prep.circuits.get(work.src.circuitId)!.src.role;
      if (work.tempC > work.limitC + 0.02) {
        if (role === "fixed-current") fixedCurrent.push(id);
        else if (scaledIds.includes(id)) scaled.push(id);
      }
      if (work.currentUnknown && work.currentA <= AMP_TOL_A && work.limitC != null) {
        // Held at the setpoint only if current stayed positive. A zero current
        // means neighbours already heat it to the setpoint.
        const snapT = work.tempC;
        if (role === "fixed-temperature" && snapT >= (prep.circuits.get(work.src.circuitId)!.src.temperatureC ?? snapT) - 0.05 && work.currentA <= AMP_TOL_A) {
          fixedTemp.push(id);
        }
      }
    }
    return { fixedCurrent, fixedTemp, scaled };
  };

  applyScale(0);
  let relaxed = safeRelax(prep, deadline);
  if (!relaxed.converged) return nonConvergence(prep, bank, rating, relaxed);
  const atZero = overLimit();
  if (atZero.fixedCurrent.length > 0) {
    prep.errors.push({
      code: "FIXED_CURRENT_OVER_LIMIT",
      message: fixedCurrentBlockingMessage(prep, atZero.fixedCurrent),
    });
    return finish(prep, bank, rating, null, relaxed, null);
  }

  const acceptable = (): boolean => {
    if (!relaxed.converged) return false;
    const over = overLimit();
    return over.fixedCurrent.length === 0 && over.scaled.length === 0 && over.fixedTemp.length === 0;
  };
  // Physical ceiling. A trial past the steady-state limit does not converge;
  // that trial becomes the upper bracket instead of being doubled further.
  const SCALE_CAP_A = 20000;
  let lo = 0;
  let hi = 1;
  applyScale(hi);
  relaxed = safeRelax(prep, deadline);
  let guard = 0;
  while (acceptable() && hi < SCALE_CAP_A && guard < 24) {
    lo = hi;
    hi = Math.min(SCALE_CAP_A, hi * 2);
    guard += 1;
    if (hi === lo) break;
    applyScale(hi);
    relaxed = safeRelax(prep, deadline);
  }
  if (acceptable() && hi >= SCALE_CAP_A) {
    prep.errors.push({
      code: "NON_CONVERGENCE",
      message: "Uniform ampacity stayed under the temperature limit up to 20000 A. Not a final result.",
    });
    return finish(prep, bank, rating, null, relaxed, null);
  }
  for (let i = 0; i < 60 && hi - lo > AMP_TOL_A / 2; i++) {
    const mid = 0.5 * (lo + hi);
    applyScale(mid);
    relaxed = safeRelax(prep, deadline);
    if (acceptable()) lo = mid;
    else hi = mid;
  }
  applyScale(lo);
  const best = safeRelax(prep, deadline);
  if (!best.converged) return nonConvergence(prep, bank, rating, best);
  relaxed = best;
  const limitingNow = conductorsAtLimit(prep, best);
  for (const id of limitingNow.fixedCurrent) {
    const work = prep.conductors.get(id)!;
    prep.warnings.push({
      code: "LIMITED_BY_FIXED_CURRENT",
      message: `Limited by fixed-current circuit ${work.src.circuitId} at ${work.currentA.toFixed(1)} A; the uniform ampacity is set by a fixed load, not by the scaled circuits.`,
      path: work.src.circuitId,
    });
  }
  for (const id of limitingNow.fixedTemp) {
    const work = prep.conductors.get(id)!;
    prep.warnings.push({
      code: "FIXED_TEMPERATURE_FLOOR",
      message: `Circuit ${work.src.circuitId} reaches its entered temperature at 0 A from the other circuits. The last valid scale factor is reported.`,
      path: work.src.circuitId,
    });
  }
  const noshield = b8Comparison ? solveIgnoringShield(prep, bank, rating, deadline) : null;
  return finish(prep, bank, rating, lo, best, noshield);
}

function conductorsAtLimit(prep: Prepared, state: RelaxResult): { fixedCurrent: string[]; fixedTemp: string[]; scaled: string[] } {
  const fixedCurrent: string[] = [];
  const fixedTemp: string[] = [];
  const scaled: string[] = [];
  for (const id of prep.order) {
    const work = prep.conductors.get(id)!;
    if (work.limitC == null) continue;
    const role = prep.circuits.get(work.src.circuitId)!.src.role;
    const at = work.tempC >= work.limitC - 0.05;
    if (!at) continue;
    if (role === "fixed-current") fixedCurrent.push(id);
    else if (role === "fixed-temperature") fixedTemp.push(id);
    else scaled.push(id);
  }
  void state;
  return { fixedCurrent, fixedTemp, scaled };
}

function fixedCurrentBlockingMessage(prep: Prepared, ids: string[]): string {
  return ids.map((id) => {
    const work = prep.conductors.get(id)!;
    return `Fixed-current circuit ${work.src.circuitId} is already over its limit at ${work.currentA.toFixed(1)} A (${work.tempC.toFixed(2)} °C, limit ${work.limitC} °C) with the scaled circuits at 0 A. No uniform ampacity is reported.`;
  }).join(" ");
}

function solveIgnoringShield(prep: Prepared, bank: NormalizedBank, rating: RatingKind, deadline: number): Map<string, number> | null {
  const shielded = prep.order.some((id) => prep.conductors.get(id)!.src.shield && prep.circuits.get(prep.conductors.get(id)!.src.circuitId)!.src.bonding === "both-ends");
  if (!shielded) return null;
  // A second independent prepare keeps the full-method state intact.
  const copy = prepare(bank, rating);
  // Second solve with shields removed, so B.8 can multiply that ampacity by I2/I1.
  for (const work of copy.conductors.values()) {
    work.src = { ...work.src, shield: null };
  }
  if (copy.scaled) {
    const scaledIds = copy.order.filter((id) => {
      const work = copy.conductors.get(id)!;
      return copy.circuits.get(work.src.circuitId)!.src.role === "solve-for" && work.src.kind === "phase" && work.tempUnknown;
    });
    let lo = 0;
    let hi = 1;
    const apply = (scale: number) => {
      for (const id of scaledIds) copy.conductors.get(id)!.currentA = scale * copy.conductors.get(id)!.share;
    };
    const hits = () => copy.order.some((id) => {
      const work = copy.conductors.get(id)!;
      return work.limitC != null && work.tempC > work.limitC + 0.02;
    });
    apply(0);
    safeRelax(copy, deadline);
    let guard = 0;
    while (guard < 24 && hi < 20000 && !hits()) {
      lo = hi;
      hi = Math.min(20000, hi * 2);
      guard += 1;
      if (hi === lo) break;
      apply(hi);
      safeRelax(copy, deadline);
    }
    for (let i = 0; i < 30 && hi - lo > 0.01; i++) {
      const mid = 0.5 * (lo + hi);
      apply(mid);
      safeRelax(copy, deadline);
      if (hits()) hi = mid;
      else lo = mid;
    }
    apply(lo);
    safeRelax(copy, deadline);
  } else {
    safeRelax(copy, deadline);
  }
  const currents = new Map<string, number>();
  for (const id of copy.order) currents.set(id, copy.conductors.get(id)!.currentA);
  return currents;
}

function finish(
  prep: Prepared,
  bank: NormalizedBank,
  rating: RatingKind,
  scale: number | null,
  relaxed: RelaxResult,
  noshieldCurrents: Map<string, number> | null,
): RatingReport {
  const exampleData: QuantityFlags[] = [];
  const conductors: ConductorReport[] = [];
  for (const id of prep.order) {
    const work = prep.conductors.get(id)!;
    const snap = relaxed.snap.get(id);
    const field = relaxed.fields.get(work.src.conduitId);
    const mutual = relaxed.mutuals.get(work.src.conduitId);
    const circuit = prep.circuits.get(work.src.circuitId)!;
    if (!snap || !field) continue;
    const nHeat = Math.max(1, prep.conduits.get(work.src.conduitId)!.phaseCount);
    const qs = (1 + snap.yc + snap.ys) / (1 + snap.yc);
    const qe = (1 + snap.yc + snap.ys + snap.yp) / (1 + snap.yc);
    if (snap.yse > 1e-6) {
      exampleData.push({
        quantity: "yse",
        where: id,
        label: "EXAMPLE DATA",
        reason: "Sheath eddy loss is an in-house thin-sheath approximation with no published numeric check in this build.",
      });
    }
    let b8: B8Report | null = null;
    if (work.src.shield && snap.xm) {
      const applies = circuit.src.bonding === "both-ends";
      const factor = b8Factor(snap.yc, applies ? snap.ysc : 0, circuit.src.bonding);
      const bare = noshieldCurrents?.get(id) ?? null;
      const corrected = bare == null ? null : bare * factor;
      b8 = {
        applies,
        geometry: snap.b8Geometry,
        approximate: snap.geometryApproximate,
        xmMicroOhmPerFt: snap.xm.microOhmPerFt,
        xmOhmPerM: snap.xm.ohmPerM,
        ysc: applies ? snap.yscClosed : 0,
        factor,
        correctedCurrentA: corrected,
        fullLessConservativeThanB8: corrected != null && work.currentA > corrected * 1.02,
        note: snap.geometryNote,
      };
    }
    let standing: number | null = null;
    let standingNote: string | null = null;
    if (work.src.shield && snap.xm && (circuit.src.bonding === "single-point" || circuit.src.bonding === "cross-bonded")) {
      if (circuit.src.runLengthM == null) {
        standingNote = "enter run length";
      } else {
        const length = circuit.src.bonding === "cross-bonded" ? circuit.src.runLengthM : circuit.src.runLengthM;
        standing = standingVoltageV(work.currentA, snap.xm.ohmPerM, length);
        standingNote = circuit.src.bonding === "cross-bonded" ? "Per minor section, using the entered section length." : null;
      }
    }
    const limit = work.limitC;
    conductors.push({
      id,
      circuitId: work.src.circuitId,
      conduitId: work.src.conduitId,
      kind: work.src.kind,
      phase: work.src.phase,
      currentA: work.currentA,
      temperatureC: work.tempC,
      limitC: limit,
      overLimit: limit != null && work.tempC > limit + 0.05,
      rdcOhmPerM: snap.rdcOhmPerFt / M_PER_FT,
      racOhmPerM: snap.racOhmPerFt / M_PER_FT,
      rdcMicroOhmPerFt: snap.rdcOhmPerFt * 1e6,
      racMicroOhmPerFt: snap.racOhmPerFt * 1e6,
      ycs: snap.ycs,
      ycp: snap.ycp,
      yc: snap.yc,
      ysc: snap.ysc,
      yse: snap.yse,
      ys: snap.ys,
      yp: snap.yp,
      qs,
      qe,
      proximityApproximate: snap.proximityApproximate,
      losses: {
        conductorWPerFt: snap.wCond,
        shieldWPerFt: snap.wShield,
        pipeWPerFt: snap.wPipe,
        conductorWPerM: snap.wCond / M_PER_FT,
        shieldWPerM: snap.wShield / M_PER_FT,
      },
      thermal: {
        ri: thermalQuantity(snap.ri),
        rj: thermalQuantity(snap.rj),
        rsd: thermalQuantity(field.rgap * nHeat),
        rd: thermalQuantity(field.rduct * nHeat),
        re: thermalQuantity(field.rearth * nHeat),
        geometricFactorG: snap.geometricFactorG,
        screeningFactor: snap.screeningFactor,
        rFiller: thermalQuantity(field.rFiller * nHeat),
        rJacketOverall: thermalQuantity(field.rJacketLayer * nHeat),
        rgapTotal: thermalQuantity(field.rgap),
        rductTotal: thermalQuantity(field.rduct),
        rearthTotal: thermalQuantity(field.rearth),
        rJacketShared: thermalQuantity(field.rjShared),
      },
      temperatures: {
        conductorC: work.tempC,
        cableSurfaceC: snap.surfaceC,
        shieldC: work.src.shield ? snap.shieldC : null,
        gapMeanC: prep.conduits.get(work.src.conduitId)!.tmC,
      },
      mutualDeltaTC: mutual?.total ?? 0,
      mutual: mutual?.parts ?? [],
      b8,
      standingVoltageV: standing,
      standingVoltageNote: standingNote,
    });
  }

  const limiting = conductors
    .filter((c) => c.limitC != null && c.temperatureC != null && c.temperatureC >= c.limitC - 0.05)
    .map((c) => ({
      conductorId: c.id,
      circuitId: c.circuitId,
      temperatureC: c.temperatureC ?? 0,
      limitC: c.limitC ?? 0,
      kind: prep.circuits.get(c.circuitId)?.src.role ?? "",
    }));

  const circuits: CircuitReport[] = bank.circuits.map((circuit) => {
    const members = conductors.filter((c) => c.circuitId === circuit.id);
    const hottest = members.reduce<ConductorReport | null>((best, c) => {
      if (c.temperatureC == null) return best;
      if (!best || (best.temperatureC ?? -Infinity) < c.temperatureC) return c;
      return best;
    }, null);
    const phase = members.find((c) => c.kind === "phase") ?? members[0];
    return {
      id: circuit.id,
      role: circuit.role,
      currentA: phase?.currentA ?? null,
      temperatureC: hottest?.temperatureC ?? null,
      limitC: phase?.limitC ?? null,
      loadFactor: circuit.loadFactor,
      lossFactor: prep.circuits.get(circuit.id)?.mu ?? lossFactorFromLoadFactor(circuit.loadFactor),
      bonding: circuit.bonding,
      limitingConductorId: hottest?.id ?? null,
      emergencyNotApplicable: rating === "emergency" && (phase ? prep.conductors.get(phase.id)?.emergencyNa === true : true),
    };
  });

  const conduitReports: ConduitReport[] = prep.conduitOrder.map((id) => {
    const conduit = prep.conduits.get(id)!;
    const field = relaxed.fields.get(id);
    const deIn = conduit.effectiveDiameterIn != null && conduit.effectiveDiameterIn > 0 ? conduit.effectiveDiameterIn : conduit.odIn;
    return {
      id,
      depthM: conduit.depthIn * M_PER_IN,
      directBuried: conduit.directBuried,
      effectiveDiameterM: deIn * M_PER_IN,
      gapMeanC: conduit.tmC,
      totalLossWPerFt: field?.qEarth ?? 0,
      totalLossWPerM: (field?.qEarth ?? 0) / M_PER_FT,
      cableCountForGap: conduit.gapCableCount,
      circumscribingCapped: field?.gapCapped ?? false,
    };
  });

  noteAirGapValidity(prep, relaxed.fields);
  const final = relaxed.converged && prep.errors.length === 0;
  if (!relaxed.converged && !prep.errors.some((issue) => issue.code === "NON_CONVERGENCE")) {
    const residualC = Number.isFinite(relaxed.residualC) ? relaxed.residualC.toFixed(4) : "not finite";
    const residualA = Number.isFinite(relaxed.residualA) ? relaxed.residualA.toFixed(4) : "not finite";
    prep.errors.push({
      code: "NON_CONVERGENCE",
      message: `Stopped after ${relaxed.iterations} iterations (residual ${residualC} °C, ${residualA} A). Not a final result.`,
    });
  }
  if (prep.gb == null && prep.hasConcrete) {
    // already recorded
  }

  return {
    ok: final,
    final,
    rating,
    method: "neher-mcgrath",
    methodLabel: "Neher-McGrath",
    verified: true,
    solveMode: bank.solveMode,
    iterations: relaxed.iterations,
    residualC: relaxed.residualC,
    residualA: relaxed.residualA,
    converged: relaxed.converged,
    uniformScaleA: scale,
    limiting,
    warnings: prep.warnings,
    errors: prep.errors,
    assumptions: prep.assumptions,
    exampleData,
    geometry: {
      geometricFactorGb: prep.gb,
      equivalentRadiusM: prep.rbIn == null ? null : prep.rbIn * M_PER_IN,
      fictitiousDiameterM: prep.dxIn * M_PER_IN,
      diffusivityIn2PerHour: prep.alpha,
      diffusivityMode: prep.alphaMode,
      depthToCenterM: prep.depthToCenterIn == null ? null : prep.depthToCenterIn * M_PER_IN,
    },
    conduits: conduitReports,
    conductors,
    circuits,
  };
}

function dedupeIssues(issues: Issue[]): Issue[] {
  const seen = new Set<string>();
  const out: Issue[] = [];
  for (const issue of issues) {
    const key = `${issue.code}|${issue.path ?? ""}|${issue.message}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(issue);
  }
  return out;
}
