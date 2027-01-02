// SPDX-License-Identifier: GPL-3.0-only
/**
 * Normalized bank, already converted to SI. The schema parser produces this;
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
export type Construction = "1/C" | "3/C" | "4/C";

/**
 * How the cores and the filler are built.
 * screened: copper tape on each core. belted: belt insulation.
 * unscreened: filler, then the jacket directly over the cores.
 */
export type CoreAssembly = "screened" | "belted" | "unscreened";

export type ShieldForm = "tape" | "wires";

export interface ShieldInput {
  /** Tape or wire/concentric layer between insulation and jacket. */
  form: ShieldForm;
  meanDiameterM: number;
  /** Tape thickness, or null when the build is given as a wire diameter. */
  thicknessM: number | null;
  /** Diameter of one concentric or shield wire. Null for a tape. */
  wireDiameterM: number | null;
  /** DC resistance of the shield or concentric neutral at 20 °C, Ω/m. */
  rdc20OhmPerM: number;
  alphaPerC: number;
}

export interface NormalizedConductor {
  id: string;
  circuitId: string;
  conduitId: string;
  kind: ConductorKind;
  /** Phase sequence label: A, B, C, or N. Null for an unlabeled ground. */
  phase: string | null;
  /** Parallel set of a split circuit. Spacing is then taken within the set. */
  set?: number;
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
  /** Diameter under the jacket, outside any metallic shield or concentric layer. */
  jacketInnerDiameterM: number;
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
  /** What the circuit must carry with all its sets, amperes. Compared with the rating. Shared by the sets as their load when no current is entered. */
  requiredA?: number;
  /** Fixed-temperature setpoint, °C. */
  temperatureC: number | null;
  /** Fraction 0–1. */
  loadFactor: number;
  /**
   * Explicit loss factor μ. When null, μ = 0.3·LF + 0.7·LF².
   * `lossFactor` and `mu` in the file are the same override.
   */
  lossFactor: number | null;
  /** Neutral current as a fraction of the phase current. 0 when the neutral is not a heat source. */
  neutralFraction: number;
  /** Neutral current in amps for each neutral conductor, whatever the phases carry. neutralFraction is then 0. */
  neutralA?: number;
  /** Dielectric loss per conductor. Default 0. W/m. */
  dielectricWPerM: number;
  /** Mode A proportion. Solved current = scale × share. */
  share: number;
  /** Parallel conductors per phase in the same conduit. currentA is per conductor. */
  sets?: number;
  bonding: BondingMode;
  runLengthM: number | null;
  /** Fraction of the solid-bonded circulating loss kept when cross-bonded. */
  minorSectionImbalance: number | null;
  arrangement: Arrangement;
  /** False when the file left the arrangement out and equilateral was assumed. */
  arrangementEntered?: boolean;
  /** One phase conductor in each set, with the neutral as its return. */
  singlePhase?: true;
  /** A cable of 2 kV or less rated above 75 °C, in a bank with no termination limit. */
  terminationOpen?: true;
  /** Which values behind the dielectric loss are uncited ones for the material, from an older file. */
  dielectricListed?: string;
  /** Which of them are the cited typical ones for the material, not this cable's own. */
  dielectricTypical?: string;
  /** Set when the cable is rated 15 kV or more, or looks it, and has no values for dielectric loss. */
  dielectricMissing?: true;
  /** What was assumed about this circuit. The result carries it. */
  notes?: string[];
  /** Center-to-center phase spacing. Null means cables touching (use cable OD). */
  phaseSpacingM: number | null;
  construction: Construction;
  /** Overall diameter of a 3/C or 4/C cable. Null for 1/C. */
  overallDiameterM: number | null;
  /** Null on a 1/C circuit. Set from cable.coreAssembly or from the shield. */
  coreAssembly: CoreAssembly | null;
  conductorIds: string[];
}

export interface NormalizedConduit {
  id: string;
  /** Meters from the left face of the envelope (or from an arbitrary origin when there is no envelope). */
  xM: number;
  /** Meters down from the top face of the envelope. For a direct-buried conduit this is 0 and depthM is set. */
  yM: number;
  /** Absolute depth of the conduit center, meters. When null, topDepth + y is used. */
  depthM: number | null;
  innerDiameterM: number;
  outerDiameterM: number;
  wallRhoKmPerW: number;
  metallic: boolean;
  magnetic: boolean;
  /** User-supplied conduit loss factor Yp. Null if not supplied. */
  pipeLossFactor: number | null;
  ductMedium: DuctMedium;
  /** True for a direct-buried cable position. There is no duct wall and no air gap. */
  directBuried: boolean;
}

/** A steam line, or anything else in the earth that gives heat. Exactly one of the last two is set. */
export interface HeatSource {
  id: string;
  /** Meters from the left face of the concrete, as for a conduit. */
  xM: number;
  /** Center below grade, meters. */
  depthM: number;
  diameterM: number;
  wattsPerM: number | null;
  /** Temperature of its outside surface, held whatever the cables do. */
  surfaceC: number | null;
}

export interface NormalizedBank {
  id: string;
  name: string;
  method: MethodId;
  solveMode: SolveMode;
  /** Highest temperature that the terminations allow. It caps the limit of every cable of 2 kV or less. */
  terminationLimitC?: number;
  heatSources?: HeatSource[];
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
