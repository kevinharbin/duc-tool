// SPDX-License-Identifier: GPL-3.0-only
/**
 * Solver result types.
 */

import type { BondingMode, CoreAssembly, Issue, RatingKind, SolveMode } from "./types.ts";
import type { ThermalQuantity } from "./units.ts";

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
    /** Left out where it is zero. */
    dielectricWPerFt?: number;
    dielectricWPerM?: number;
  };
  thermal: {
    /** Per this conductor's own I²R. */
    ri: ThermalQuantity;
    rj: ThermalQuantity;
    /** AmpCalc convention: gap resistance times the number of loss-producing conductors. */
    rsd: ThermalQuantity;
    rd: ThermalQuantity;
    re: ThermalQuantity;
    /** Geometric factor of the core insulation, G = log10(Dins/d), so Ri = 0.012·ρ·G. Same for 1/C and 3/C. */
    geometricFactorG: number;
    /** The filler resistance as a geometric factor, R = ρf/(6π)·G2. Zero for a 1/C cable. */
    fillerGeometricFactorG2: number;
    /** Null for a 1/C cable. */
    coreAssembly: CoreAssembly | null;
    /** Filler between the cores and the overall jacket, per the phase count. Zero for a 1/C cable. */
    rFiller: ThermalQuantity;
    /** Overall jacket of a 3/C cable, per conductor loss. Zero when the jacket is per core. */
    rJacketOverall: ThermalQuantity;
    /** Resistances that multiply the conduit's total watts. */
    rgapTotal: ThermalQuantity;
    rductTotal: ThermalQuantity;
    rearthTotal: ThermalQuantity;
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
  /** The hottest conductor is over its limit. */
  overLimit: boolean;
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
  /**
   * Mean duct-wall temperature, °C. Reported only.
   * Equal to ambient when the conduit is not a magnetic steel duct.
   */
  wallTempC: number;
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
  /** Heat that each outside source gives, W/m. Only with outside sources. */
  heatSources?: { id: string; wattsPerM: number }[];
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

export function inputHash(value: unknown): string {
  const text = JSON.stringify(value);
  let h = 5381;
  for (let i = 0; i < text.length; i++) {
    h = ((h << 5) + h) ^ text.charCodeAt(i);
  }
  return (h >>> 0).toString(16).padStart(8, "0");
}
