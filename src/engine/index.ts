// SPDX-License-Identifier: GPL-3.0-only
/**
 * Public engine surface. No UI imports.
 * Neher-McGrath steady state, Core spec section 5.
 */

export { solveBank, inputHash } from "./solve.ts";
export type { SolveOptions, SolveProgress } from "./solve.ts";
export type {
  BankSolveReport,
  RatingReport,
  ConductorReport,
  CircuitReport,
  ConduitReport,
  B8Report,
  QuantityFlags,
} from "./solve.ts";

export {
  CU_OHM_CMIL_PER_FT_20C,
  AL_OHM_CMIL_PER_FT_20C,
  CU_ALPHA_PER_C,
  AL_ALPHA_PER_C,
  rdc20OhmPerFt,
  scaleResistance,
  skinFactor,
  proximityFactor,
  besselArgument,
  besselLossFraction,
} from "./electrical.ts";

export {
  cylindricalResistance,
  ductWallPerTotalWatt,
  steelDuctWallPerTotalWatt,
  STEEL_WALL_THERMAL_RESISTIVITY_KM_PER_W,
  STEEL_WALL_THERMAL_RESISTIVITY_SOURCE,
  gapResistancePerTotalWatt,
  earthResistancePerTotalWatt,
  mutualResistancePerTotalWatt,
  equivalentRadiusIn,
  geometricFactorGb,
  diffusivityFromRho,
  fictitiousDiameterIn,
  lossFactorFromLoadFactor,
  GAP_NONMETALLIC_SOLID,
  circumscribingFactor,
} from "./thermal.ts";

export {
  geometricFactorG2,
  fillerResistancePerTotalWatt,
  fillerExampleReason,
  resolveCoreAssembly,
  TOUCHING_CORE_RATIO,
  FILLER_RATIO_CHECKED_MIN,
  FILLER_RATIO_CHECKED_MAX,
  FILLER_G2_FIT_TOLERANCE,
} from "./filler.ts";

export {
  shieldMutualReactance,
  circulatingLossFraction,
  b8Factor,
  eddyLossFractionExample,
  standingVoltageV,
  XM_MICRO_OHM_PER_FT_PER_DECADE_60HZ,
} from "./shield.ts";

export type {
  NormalizedBank,
  NormalizedCircuit,
  NormalizedConductor,
  NormalizedConduit,
  SolveMode,
  MethodId,
  RatingKind,
  CoreAssembly,
} from "./types.ts";
