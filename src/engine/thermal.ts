// SPDX-License-Identifier: GPL-3.0-only
/**
 * Thermal resistances for a concrete duct bank, in thermal ohm-feet.
 * Multiply a thermal-ohm-foot value by watts per foot to get a temperature rise.
 *
 * The 0.012 factor is Neher's rounded inch/log10 constant. The exact
 * conversion ln(10)/(2 π × 30.48) is 0.012023. The rounded factor is what
 * the public AmpCalc Ex1a intermediates reproduce, so the engine uses it.
 *
 * Sources for the structure (equations are in our notation in docs/ENGINE.md):
 * - J. H. Neher and M. H. McGrath, AIEE 57-660 (1957), by section, no text copied.
 * - T. L. Linenbrink, "Carefully use the Neher-McGrath formula", CSE July 2014, errata.
 * - G. C. Newton, "Understanding the Neher-McGrath Calculation" (2000), for the
 *   three duct-gap coefficient sets and the circumscribing-diameter factors.
 * - Public AmpCalc Ex1a report (CalcWare), used as the numeric check.
 */

/** Gap coefficients. A is thermal-ohm-foot; B and C are per inch and per inch-°C. */
export interface GapCoefficients {
  A: number;
  B: number;
  C: number;
  /** Where the set comes from, for the result assumptions. */
  source: string;
}

export const GAP_NONMETALLIC_SOLID: GapCoefficients = {
  A: 17,
  B: 2.3,
  C: 0.024,
  source: "Newton 2000, fiber duct in a solid surround (concrete)",
};

export const GAP_NONMETALLIC_AIR: GapCoefficients = {
  A: 17,
  B: 2.1,
  C: 0.016,
  source: "Newton 2000, fiber duct in air",
};

export const GAP_METALLIC: GapCoefficients = {
  A: 17,
  B: 3.6,
  C: 0.029,
  source: "Newton 2000, metallic conduit",
};

/**
 * Advisory AIR_GAP_RANGE band. The warning fires when equivalent diameter
 * D'e is under {@link GAP_FIT_MIN_DIAMETER_IN}, or the cable-to-duct
 * temperature drop is outside {@link GAP_FIT_DROP_LOW_C}–{@link GAP_FIT_DROP_HIGH_C}.
 * The gap formula and the Newton 2000 coefficients are unchanged.
 */
export const GAP_FIT_MIN_DIAMETER_IN = 1;
export const GAP_FIT_DROP_LOW_C = 10;
export const GAP_FIT_DROP_HIGH_C = 40;

/** Provenance of the AIR_GAP_RANGE warning band: engineer direction, issue #6, 2026-12-14. */
export const AIR_GAP_RANGE_SOURCE =
  "The range that sets off this warning is the project's own choice and has no published source"

/**
 * Default thermal resistivity of the filler in a round 3/C cable.
 * The engine stores K·m/W. The cylindrical formula takes °C·cm/W, and
 * 1 K·m/W = 100 °C·cm/W, so 10 K·m/W is 1000 °C·cm/W in that formula.
 */
export const DEFAULT_FILLER_RHO: { kmPerW: number; source: string } = {
  kmPerW: 10,
  source: "Engineer direction, Kevin Harbin, issue #9, 2026-12-01; consistent with IEC 60287-2-1 §4.1.2.2.4 (note on filler thermal resistivity)",
};

/**
 * Multiplier from one cable's outside diameter to the diameter of the
 * circle around a touching group. Counts above 4 keep the 4-cable factor
 * (smaller circle, higher gap resistance, conservative) and are flagged.
 */
export function circumscribingFactor(cableCount: number): { factor: number; capped: boolean } {
  if (cableCount <= 1) return { factor: 1, capped: false };
  if (cableCount === 2) return { factor: 1.65, capped: false };
  if (cableCount === 3) return { factor: 2.15, capped: false };
  return { factor: 2.5, capped: cableCount > 4 };
}

/**
 * Insulation or jacket, per one conductor's own loss. Thermal ohm-foot.
 * A shielded 3/C core uses this same cylindrical factor. A screening factor
 * is not applied; one would be EXAMPLE DATA until checked against a cited source.
 */
export function cylindricalResistance(rhoCcmPerW: number, outerIn: number, innerIn: number): number {
  if (!(outerIn > innerIn) || !(innerIn > 0)) return 0;
  return 0.012 * rhoCcmPerW * Math.log10(outerIn / innerIn);
}

/**
 * Air-gap resistance per total watt in the conduit (all conductors together).
 * Thermal ohm-foot. AmpCalc's Rsd equals this value times the conductor count
 * when every conductor carries the same loss.
 */
export function gapResistancePerTotalWatt(
  gap: GapCoefficients,
  meanGapC: number,
  cableOutsideDiameterIn: number,
  cableCount: number,
): { resistance: number; circumscribingIn: number; capped: boolean } {
  const { factor, capped } = circumscribingFactor(cableCount);
  const circumscribingIn = factor * cableOutsideDiameterIn;
  const denom = 1 + (gap.B + gap.C * meanGapC) * circumscribingIn;
  if (!Number.isFinite(meanGapC) || !Number.isFinite(denom) || !(denom > 0)) {
    throw new Error("Duct air-gap temperature is not finite.");
  }
  return { resistance: gap.A / denom, circumscribingIn, capped };
}

/** Duct-wall resistance per total watt. Thermal ohm-foot. Thin-wall form. Nonmagnetic walls. */
export function ductWallPerTotalWatt(
  rhoCcmPerW: number,
  wallThicknessIn: number,
  outerDiameterIn: number,
): number {
  const meanDiameterIn = outerDiameterIn - wallThicknessIn;
  if (!(meanDiameterIn > 0) || !(wallThicknessIn > 0)) return 0;
  return (0.0104 * rhoCcmPerW * wallThicknessIn) / meanDiameterIn;
}

/**
 * RGS / magnetic-steel conduit wall thermal resistivity.
 * 0.020 K·m/W = 2.0 °C·cm/W, so k ≈ 50 W/(m·K).
 * Owner note, Kevin Harbin, issue #8 comment 7327694084 (2026-12-01).
 */
export const STEEL_WALL_THERMAL_RESISTIVITY_KM_PER_W = 0.02;

/** Source for {@link STEEL_WALL_THERMAL_RESISTIVITY_KM_PER_W}. */
export const STEEL_WALL_THERMAL_RESISTIVITY_SOURCE =
  "Owner note, Kevin Harbin, issue #8 comment 7327694084 (2026-12-01): RGS wall thermal resistivity 2.0 °C·cm/W (k ≈ 50 W/(m·K))";

/**
 * Magnetic-steel duct wall, per total watt. Thermal ohm-foot.
 *
 * T = (ρ_th / 2π) · ln(Do/Di). This engine evaluates that on the conductor
 * path with the same rounded 0.012 · ρ · log10(Do/Di) factor as every other
 * cylindrical layer (ρ in °C·cm/W). Reported Rd is this value times the
 * phase count. A supplied wallRho replaces the 0.020 K·m/W default.
 */
export function steelDuctWallPerTotalWatt(rhoCcmPerW: number, outerIn: number, innerIn: number): number {
  return cylindricalResistance(rhoCcmPerW, outerIn, innerIn);
}

/**
 * Equivalent radius of a rectangular envelope, inches.
 * x1 is the shorter side. Checked against AmpCalc Ex1a (Gb = 0.857).
 */
export function equivalentRadiusIn(widthIn: number, heightIn: number): number {
  const x1 = Math.min(widthIn, heightIn);
  const y1 = Math.max(widthIn, heightIn);
  if (!(x1 > 0) || !(y1 > 0)) throw new Error("Envelope sides must be positive.");
  const ratio = x1 / y1;
  const exponent = 0.5 * ratio * (4 / Math.PI - ratio);
  return (x1 / 2) * (1 + (y1 / x1) ** 2) ** exponent;
}

/**
 * Bank geometric factor Gb = log10( u + sqrt(u^2 - 1) ), u = L_centre / rb.
 * Returns null when the bank centre is not below the equivalent radius.
 */
export function geometricFactorGb(depthToCenterIn: number, radiusIn: number): number | null {
  if (!(radiusIn > 0)) return null;
  const u = depthToCenterIn / radiusIn;
  if (!(u > 1)) return null;
  return Math.log10(u + Math.sqrt(u * u - 1));
}

/** α in in²/h from earth resistivity in °C·cm/W. Linenbrink 2014 errata. */
export function diffusivityFromRho(rhoCcmPerW: number): number {
  return 104 / rhoCcmPerW ** 0.8;
}

/** Fictitious diameter Dx, inches. Daily cycle of 24 h. */
export function fictitiousDiameterIn(alphaIn2PerHour: number): number {
  return 1.02 * Math.sqrt(alphaIn2PerHour * 24);
}

export interface EarthResistanceInput {
  rhoConcreteCcmPerW: number;
  rhoEarthCcmPerW: number;
  /** Loss factor μ. 1 = steady peak load. */
  mu: number;
  depthIn: number;
  outerDiameterIn: number;
  gb: number;
  dxIn: number;
  /** False for direct-buried conduit or cable: no concrete correction. */
  hasConcrete: boolean;
}

/**
 * External resistance from the outside of the duct (or cable group) to
 * ambient earth, per total watt of the conduit. Thermal ohm-foot.
 *
 * At μ = 1 with a concrete envelope this is
 *   0.012 [ ρc log10(4 L / De) + (ρe − ρc) Gb ]
 * which reproduces the external part of AmpCalc Ex1a's Rcap on every row.
 */
export function earthResistancePerTotalWatt(input: EarthResistanceInput): number {
  const De = input.outerDiameterIn;
  if (!(De > 0) || !(input.depthIn > 0)) {
    throw new Error("Depth and outside diameter must be positive.");
  }
  const Dx = Math.max(input.dxIn, De);
  const rhoNear = input.hasConcrete ? input.rhoConcreteCcmPerW : input.rhoEarthCcmPerW;
  const logNear = Math.log10(Dx / De);
  const fourL = 4 * input.depthIn;
  const logFar = fourL > Dx ? Math.log10(fourL / Dx) : 0;
  const gbTerm = input.hasConcrete ? input.mu * (input.rhoEarthCcmPerW - input.rhoConcreteCcmPerW) * input.gb : 0;
  return 0.012 * (rhoNear * logNear + input.mu * rhoNear * logFar + gbTerm);
}

/**
 * Mutual resistance between two conduit centres, per total watt of the
 * source conduit. Thermal ohm-foot.
 *
 * With no concrete, at μ = 1 this is 0.012 ρe log10(d′ / d), the image term.
 * When both conduits are in one concrete envelope the log-distance term uses
 * ρc and the envelope correction μ (ρe − ρc) Gb is added, the same correction
 * the self term carries. Spec equation (3). A source outside the envelope
 * omits `concrete`.
 * For μ < 1 the part of the log-distance beyond Dx is at the loss factor and
 * the nearer part stays at peak loss. See docs/ENGINE.md.
 */
export function mutualResistancePerTotalWatt(input: {
  rhoEarthCcmPerW: number;
  mu: number;
  spacingIn: number;
  imageSpacingIn: number;
  dxIn: number;
  concrete?: { rhoCcmPerW: number; gb: number } | null;
}): number {
  const d = input.spacingIn;
  const dPrime = input.imageSpacingIn;
  if (!(d > 0) || !(dPrime > d)) {
    throw new Error("Image spacing must exceed the centre spacing.");
  }
  const direct = Math.log10(dPrime / d);
  const split = Math.max(d, input.dxIn);
  const far = dPrime > split ? Math.log10(dPrime / split) : 0;
  const near = direct - far;
  const rhoNear = input.concrete ? input.concrete.rhoCcmPerW : input.rhoEarthCcmPerW;
  const image = 0.012 * rhoNear * (near + input.mu * far);
  if (!input.concrete) return image;
  return image + 0.012 * input.mu * (input.rhoEarthCcmPerW - rhoNear) * input.concrete.gb;
}

/**
 * Diameter at the start of the earth path for three single-conductor cables
 * in contact (a triplex), as a multiple of one cable's outside diameter.
 *
 * Neher and McGrath, AIEE 57-660 (1957), separate this earth-portion diameter
 * from the circumscribing circle used inside a duct. The circumscribing factor
 * for three touching cables is 2.15 (Newton 2000, used here for the duct air
 * gap). The direct-buried triplex factor is 1.594. Public restatement of that
 * Neher-McGrath group diameter: three single conductors in contact, direct
 * buried, De = 1.594 × one-cable outside diameter.
 */
export const TRIPLEX_DIRECT_BURIED_DIAMETER_FACTOR = 1.594;

/**
 * Effective outside diameter for a direct-buried cable group, inches.
 * One cable, or a 3/C cable passed as a single overall diameter: that diameter.
 * Three or more single conductors in one triplex assembly: 1.594 × one-cable OD.
 */
export function directBuriedEffectiveDiameterIn(oneCableOdIn: number, singleConductorCount: number, triplex: boolean): number {
  if (!(oneCableOdIn > 0)) {
    throw new Error("Direct-buried cable outside diameter must be positive.");
  }
  if (triplex && singleConductorCount >= 3) return TRIPLEX_DIRECT_BURIED_DIAMETER_FACTOR * oneCableOdIn;
  return oneCableOdIn;
}

/**
 * μ from load factor when the circuit does not set an explicit loss factor.
 * Core spec section 3: 0.3 LF + 0.7 LF², LF as a fraction.
 * An explicit `lossFactor` or `mu` on the circuit replaces this formula.
 */
export function lossFactorFromLoadFactor(loadFactor: number): number {
  return 0.3 * loadFactor + 0.7 * loadFactor * loadFactor;
}
