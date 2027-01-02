// SPDX-License-Identifier: GPL-3.0-only
/**
 * The parts of the IEC-style method that differ from Neher-McGrath.
 *
 * Source: G. J. Anders, "Rating of Electric Power Cables" (1997), by section.
 * The equations are in this engine's own notation, and no text or table of the
 * book or of an IEC standard is copied. The method has not been checked against
 * IEC 60287, so every result is labeled "IEC-style, unverified".
 * docs/ENGINE.md section 13 lists what the two methods share and where they part.
 *
 * Lengths are inches and resistivities °C·cm/W, as in thermal.ts. Results are
 * thermal ohm-feet per watt of the heat that passes.
 */

import { besselArgument, besselLossFraction } from "./electrical.ts";
import type { EarthResistanceInput } from "./thermal.ts";
import type { Issue, NormalizedBank, NormalizedConduit } from "./types.ts";
import { kmPerWToThermalOhmFt, M_PER_IN } from "./units.ts";

export const IEC_LABEL = "IEC-style, unverified";

/** Shown with the method wherever it is chosen or gives a result. */
export const IEC_NOTICE = `${IEC_LABEL}. Built from a published textbook and not checked against the IEC standard. Neher-McGrath is the validated reference.`;

/** Skin, proximity and shield loss in a steel conduit, against the same cables outside it. Section 7.2.2.4 and the note to 8.3.5.6. */
export const IEC_STEEL_CABLE_LOSS_FACTOR = 1.5;

/**
 * Circulating shield loss of a cross-bonded circuit, for cable in conduit, against the conductor's own loss,
 * where the lengths of the minor sections are not known. Section 8.3.5.5.
 */
export const IEC_CROSS_BOND_LOSS = 0.05;
/** The same for cable laid in the earth with no conduit. */
export const IEC_CROSS_BOND_LOSS_BURIED = 0.03;

/** ρ / 2π, as thermal ohm-feet. Multiply by a natural logarithm. */
const perLn = (rhoCcmPerW: number): number => kmPerWToThermalOhmFt(rhoCcmPerW / 100 / (2 * Math.PI));

/** ln(u + √(u² − 1)) for a cylinder of this diameter with its center at this depth. */
const buriedLn = (depthIn: number, diameterIn: number): number => Math.acosh((2 * depthIn) / diameterIn);

/** Insulation, jacket or plastic conduit wall: any layer between two circles. Sections 9.2.1, 9.4 and 9.6.4.2. */
export function iecLayer(rhoCcmPerW: number, outerIn: number, innerIn: number): number {
  return outerIn > innerIn && innerIn > 0 ? perLn(rhoCcmPerW) * Math.log(outerIn / innerIn) : 0;
}

/** U, V and Y of the air gap, K·m/W with the diameter in mm. Section 9.6.4.1. */
const GAP = {
  metallic: { U: 5.2, V: 1.4, Y: 0.011 },
  "nonmetallic-in-air": { U: 5.2, V: 0.83, Y: 0.006 },
  "nonmetallic-in-concrete": { U: 5.2, V: 0.91, Y: 0.01 },
} as const;

/** Three round cores that touch, in the circle around them: its diameter over that of one core. */
const TOUCHING_BORE = 1 + 2 / Math.sqrt(3);

/**
 * From the cores of a three-conductor cable with no shields to the inside of its jacket, for the
 * heat of all three. Sections 9.2.2.3 and 9.2.2.4. The plain layer of each core's insulation is left
 * out, because the engine has that on its own.
 * The source takes the inside of the jacket as one temperature, as it is under a metal sheath.
 * Room in the jacket past three touching cores is a ring of filler around them.
 */
export function iecThreeCoreFiller(input: { conductorIn: number; coreIn: number; boreIn: number; insulationRhoCcmPerW: number; fillerRhoCcmPerW: number }): number {
  const { conductorIn: d, coreIn, boreIn, insulationRhoCcmPerW: ri, fillerRhoCcmPerW: rf } = input;
  // Insulation thickness over conductor diameter. Between two conductors there is twice as much.
  const x = (coreIn - d) / 2 / d;
  const geometric = 0.85 * Math.log(8.3 * x + 1);
  const perCore = perLn(ri) * geometric + kmPerWToThermalOhmFt((0.031 * (rf - ri) * Math.exp(0.67 * x)) / 100);
  return (perCore - iecLayer(ri, coreIn, d)) / 3 + iecLayer(rf, boreIn, TOUCHING_BORE * coreIn);
}

/** Air between the cables and the conduit. `groupDiameterIn` is the circle around the group. */
export function iecGap(medium: NormalizedConduit["ductMedium"], meanGapC: number, groupDiameterIn: number): number {
  const { U, V, Y } = medium === "metallic" || medium === "nonmetallic-in-air" ? GAP[medium] : GAP["nonmetallic-in-concrete"];
  const denom = 1 + 0.1 * (V + Y * meanGapC) * groupDiameterIn * M_PER_IN * 1000;
  if (!Number.isFinite(denom) || !(denom > 0)) throw new Error("Duct air-gap temperature is not finite.");
  return kmPerWToThermalOhmFt(U / denom);
}

/**
 * Outside of the conduit to ambient earth. Sections 9.6.1, 9.6.5.1 and 9.6.7.
 * The whole path is at the concrete ρ, and the envelope term puts right the part
 * that is earth. Past the fictitious diameter Dx the heat is at the loss factor.
 */
export function iecEarth(input: EarthResistanceInput): number {
  const { outerDiameterIn: De, depthIn, mu } = input;
  if (!(De > 0) || !(2 * depthIn > De)) throw new Error("A conduit must be wholly below grade.");
  const rho = input.hasConcrete ? input.rhoConcreteCcmPerW : input.rhoEarthCcmPerW;
  const all = buriedLn(depthIn, De);
  const near = Math.min(all, Math.log(Math.max(input.dxIn, De) / De));
  const envelope = input.hasConcrete ? mu * perLn(input.rhoEarthCcmPerW - rho) * Math.LN10 * input.gb : 0;
  return perLn(rho) * (near + mu * (all - near)) + envelope;
}

/** Between two conduits, or an outside heat source and a conduit. Sections 9.6.2 and 9.6.7: all of it at the loss factor. */
export function iecMutual(input: { rhoEarthCcmPerW: number; mu: number; spacingIn: number; imageSpacingIn: number; concrete?: { rhoCcmPerW: number; gb: number } | null }): number {
  const { spacingIn, imageSpacingIn, concrete, rhoEarthCcmPerW } = input;
  if (!(spacingIn > 0) || !(imageSpacingIn > spacingIn)) throw new Error("Image spacing must exceed the center spacing.");
  const rho = concrete ? concrete.rhoCcmPerW : rhoEarthCcmPerW;
  return input.mu * (perLn(rho) * Math.log(imageSpacingIn / spacingIn) + (concrete ? perLn(rhoEarthCcmPerW - rho) * Math.LN10 * concrete.gb : 0));
}

/** How cables laid in the earth with no conduit, and touching, differ from one cable alone. */
export interface IecTouching {
  /** Diameter of one cable that has the earth resistance of the group, for the heat of them all, over the diameter of one of them. */
  diameter: number;
  /** Heat leaves only part of the way round, so these layers count for more. */
  insulation: number;
  jacket: number;
}

const ALONE: IecTouching = { diameter: 1, insulation: 1, jacket: 1 };

/**
 * Touching cables in the earth. Section 9.6.3. Each formula there is ln 2u less a constant, per watt
 * of the whole group, so the constant is the logarithm of a diameter. A tape shield keeps the surface of
 * a cable at one temperature. Wires and unshielded cable do not, except that the source gives the
 * triangle one formula for both kinds of shield.
 * More than three cables have no formula. They take that of three for all of their heat, which is cautious.
 */
export function iecTouching(count: number, row: boolean, shield: "tape" | "wires" | null): IecTouching {
  const even = shield === "tape";
  if (count < 2) return ALONE;
  if (count === 2) return { ...ALONE, diameter: Math.exp(even ? 0.451 : 0.295) };
  // The tape-shielded row is the middle cable by superposition (9.6.2): 2^(2/3), as for an unshielded triangle.
  if (row) return { ...ALONE, diameter: even ? 2 ** (2 / 3) : Math.exp(0.297) };
  if (shield == null) return { ...ALONE, diameter: 2 ** (2 / 3) };
  // The factors are for wire shields up to 35 kV. The source asks for none on the insulation under a full metal sheath.
  return { diameter: Math.exp(0.63), insulation: 1.07, jacket: 1.6 };
}

/** Proximity loss of two conductors. Section 7.2.2.3. Three conductors use the same formula as Neher-McGrath. */
export function iecProximityOfTwo(rdcOhmPerM: number, kp: number, frequencyHz: number, conductorDiameterM: number, spacingM: number): number {
  if (!(spacingM > 0) || !(conductorDiameterM > 0)) return 0;
  return 2.9 * besselLossFraction(besselArgument(rdcOhmPerM, kp, frequencyHz)) * (conductorDiameterM / spacingM) ** 2;
}

/** Where a cable is among the three of its set. The phase of an outer cable leads or lags the middle one. */
export type ShieldEddyPlace = "triangle" | "middle" | "leading" | "lagging";

const EDDY: Record<ShieldEddyPlace, readonly [number, (m: number, g: number) => number]> = {
  triangle: [3, (m, g) => (1.14 * m ** 2.45 + 0.33) * g ** (0.92 * m + 1.66)],
  middle: [6, (m, g) => 0.86 * m ** 3.08 * g ** (1.4 * m + 0.7)],
  leading: [1.5, (m, g) => 4.7 * m ** 0.7 * g ** (0.16 * m + 2) + 21 * m ** 3.3 * g ** (1.47 * m + 5.06)],
  lagging: [1.5, (m, g) => ((-0.74 * (m + 2) * Math.sqrt(m)) / (2 + (m - 0.3) ** 2)) * g ** (m + 1) + 0.92 * m ** 3.7 * g ** (m + 2)],
};

/**
 * Shield eddy loss over I²Rdc. Section 8.4.5, for thin shields.
 * None for shields bonded at both ends (8.3.5), or for a shield of wires (8.4.1).
 */
export function iecEddy(input: { shieldResistanceOhmPerM: number; conductorRdcOhmPerM: number; shieldMeanDiameterM: number; spacingM: number; frequencyHz: number; place: ShieldEddyPlace }): number {
  const { shieldResistanceOhmPerM: rs, conductorRdcOhmPerM: rdc, spacingM: s } = input;
  if (!(rs > 0) || !(rdc > 0) || !(s > 0) || !(input.shieldMeanDiameterM > 0)) return 0;
  const m = (2 * Math.PI * input.frequencyHz * 1e-7) / rs;
  const g = input.shieldMeanDiameterM / (2 * s);
  const [first, more] = EDDY[input.place];
  return (rs / rdc) * ((first * g * g * m * m) / (1 + m * m)) * (1 + more(m, g));
}

/** What the method does not do yet. */
export function iecScopeIssues(bank: NormalizedBank): Issue[] {
  const say = (message: string, path: string) => ({ code: "IEC_SCOPE", message: `${IEC_LABEL}: ${message} Use Neher-McGrath for this bank.`, path });
  const three = bank.circuits.filter((circuit) => circuit.construction === "3/C" && (circuit.coreAssembly === "screened" || bank.conductors.some((conductor) => conductor.circuitId === circuit.id && conductor.kind === "phase" && conductor.shield))).map((circuit) => circuit.id);
  const uneven = bank.circuits.filter((circuit) => circuit.construction === "4/C" || (circuit.construction === "3/C" && bank.conductors.filter((conductor) => conductor.circuitId === circuit.id && conductor.kind === "phase").length !== 3)).map((circuit) => circuit.id);
  return [
    ...(uneven.length > 0 ? [say(`${uneven.length === 1 ? `circuit ${uneven[0]} is` : `circuits ${uneven.join(", ")} are`} on a multiconductor cable whose conductors do not all carry the same load, or on a four-conductor cable, and the source has a formula for three equally loaded conductors only.`, uneven[0]!)] : []),
    ...(three.length > 0 ? [say(`three-conductor cable with a shield on each conductor is not calculated by this method (${three.join(", ")}).`, three[0]!)] : []),
  ];
}

/** Said with every result of this method. */
export const IEC_ASSUMPTIONS = [
  "The method is IEC-style: built from G. J. Anders, Rating of Electric Power Cables (1997), chapters 4 and 7 to 9. It has not been checked against IEC 60287-1-1 or 60287-2-1, so it is labeled unverified.",
  "Mutual heating uses the concrete thermal resistivity between conduits in the concrete, with the envelope correction. Without an envelope it uses the earth thermal resistivity.",
  "For a loss factor below 1, a conduit's own heat past the fictitious diameter Dx, and all of its heat that reaches the other conduits, are at the loss factor.",
  "The source gives no air-gap constants for PVC conduit. Nonmetallic conduit uses those for fiber duct, as Neher-McGrath does.",
  "The air-gap temperature is the average of the cable surface and the inner conduit wall, updated each iteration.",
  "Conductors that share a conduit are one external heat source at the conduit center.",
];
