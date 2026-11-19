// SPDX-License-Identifier: GPL-3.0-only
/**
 * Normalised bank, already converted to SI. The schema parser produces this;
 * the solver consumes it. No UI types.
 */

export type SolveMode = "A" | "B" | "C" | "D";
export type MethodId = "neher-mcgrath" | "iec-style";
export type CircuitRole = "solve-for" | "fixed-current" | "fixed-temperature";
export type BondingMode = "none" | "both-ends" | "single-point" | "cross-bonded";
export type Arrangement = "equilateral" | "flat" | "cradled";
export type RatingKind = "normal" | "emergency";
export type ConductorKind = "phase" | "neutral" | "ground";
export type Metal = "Cu" | "Al";
export type Installation = "duct-bank" | "direct-buried-conduit" | "direct-buried-cable";
export type DuctMedium = "nonmetallic-in-concrete" | "nonmetallic-in-air" | "metallic";
export type Construction = "1/C" | "3/C";

export interface ShieldInput {
  meanDiameterM: number;
  /** DC resistance of the shield at 20 °C, Ω/m. */
  rdc20OhmPerM: number;
  alphaPerC: number;
}

export interface NormalizedConductor {
  id: string;
  circuitId: string;
  conduitId: string;
  kind: ConductorKind;
  material: Metal;
  /** Null when rdc20OhmPerM is supplied directly. */
  sizeKcmil: number | null;
  layFactor: number;
  ks: number;
  kp: number;
  alphaPerC: number;
  /** When set, used instead of the metal resistivity and size. Ω/m at 20 °C. */
  rdc20OhmPerM: number | null;
  conductorDiameterM: number;
  insulationOuterDiameterM: number;
  jacketOuterDiameterM: number;
  insulationRhoKmPerW: number;
  jacketRhoKmPerW: number;
  tempNormalC: number;
  tempEmergC: number | null;
  tempEmergSource: "default-standard" | "datasheet" | "user" | null;
  shield: ShieldInput | null;
}

export interface NormalizedCircuit {
  id: string;
  role: CircuitRole;
  /** Phase current, amperes per conductor. */
  currentA: number | null;
  /** Fixed-temperature setpoint, °C. */
  temperatureC: number | null;
  /** Fraction 0–1. */
  loadFactor: number;
  /** When null, μ = 0.3·LF + 0.7·LF². */
  lossFactor: number | null;
  /** Mode A proportion. Solved current = scale × share. */
  share: number;
  bonding: BondingMode;
  runLengthM: number | null;
  /** Fraction of the solid-bonded circulating loss kept when cross-bonded. */
  minorSectionImbalance: number | null;
  arrangement: Arrangement;
  /** Centre-to-centre phase spacing. Null means cables touching (use cable OD). */
  phaseSpacingM: number | null;
  construction: Construction;
  /** Overall diameter of a 3/C cable. Null for 1/C. */
  overallDiameterM: number | null;
  conductorIds: string[];
}

export interface NormalizedConduit {
  id: string;
  /** Metres from the left face of the envelope (or from an arbitrary origin when there is no envelope). */
  xM: number;
  /** Metres down from the top face of the envelope. For a direct-buried conduit this is 0 and depthM is set. */
  yM: number;
  /** Absolute depth of the conduit centre, metres. When null, topDepth + y is used. */
  depthM: number | null;
  innerDiameterM: number;
  outerDiameterM: number;
  wallRhoKmPerW: number;
  metallic: boolean;
  magnetic: boolean;
  /** User-supplied conduit loss factor Yp. Null if not supplied. */
  pipeLossFactor: number | null;
  ductMedium: DuctMedium;
}

export interface NormalizedBank {
  id: string;
  name: string;
  method: MethodId;
  solveMode: SolveMode;
  frequencyHz: number;
  ambientEarthC: number;
  earthRhoKmPerW: number;
  concreteRhoKmPerW: number;
  diffusivity: { mode: "constant" | "from-rho"; alphaIn2PerHour: number | null };
  envelope: { widthM: number; heightM: number; topDepthM: number } | null;
  installation: Installation;
  conduits: NormalizedConduit[];
  circuits: NormalizedCircuit[];
  conductors: NormalizedConductor[];
}

export interface Issue {
  code: string;
  message: string;
  path?: string;
}
