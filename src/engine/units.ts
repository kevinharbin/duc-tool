// SPDX-License-Identifier: GPL-3.0-only
/**
 * Unit conversions. The engine calculates in SI; a few Neher-McGrath
 * expressions are evaluated in the inch / thermal-ohm-foot form that
 * published worked examples use, then converted back.
 */

export const M_PER_IN = 0.0254;
export const M_PER_FT = 0.3048;
export const IN_PER_M = 1 / M_PER_IN;
export const FT_PER_M = 1 / M_PER_FT;


/**
 * Thermal-ohm-foot → K·m/W.
 * ΔT = (W/ft) * R_tof = (W/m * m/ft) * R_tof, so R_SI = R_tof / (ft per m).
 */
export function thermalOhmFtToKmPerW(thermalOhmFt: number): number {
  return thermalOhmFt / FT_PER_M;
}

export function kmPerWToThermalOhmFt(kmPerW: number): number {
  return kmPerW * FT_PER_M;
}

/**
 * Micro-ohm per foot. A branded number so a plain ohm/ft value cannot be
 * passed where a shield-loss formula expects micro-ohm/ft.
 */
declare const microOhmPerFtBrand: unique symbol;
export type MicroOhmPerFt = number & { readonly [microOhmPerFtBrand]: never };

export function asMicroOhmPerFt(value: number): MicroOhmPerFt {
  return value as MicroOhmPerFt;
}

/** Ohm/ft → µΩ/ft. Use this at the boundary; do not multiply ad hoc at the call. */
export function ohmPerFtToMicroOhmPerFt(ohmPerFt: number): MicroOhmPerFt {
  return asMicroOhmPerFt(ohmPerFt * 1e6);
}

export function microOhmPerFtToOhmPerM(microOhmPerFt: MicroOhmPerFt | number): number {
  return (microOhmPerFt * 1e-6) / M_PER_FT;
}

export function fToC(f: number): number {
  return ((f - 32) * 5) / 9;
}

export interface ThermalQuantity {
  /** K·m/W. Multiplies watts per meter. */
  kelvinMeterPerWatt: number;
  /** Thermal ohm-foot. Multiplies watts per foot. Same physical resistance. */
  thermalOhmFoot: number;
}

export function thermalQuantity(thermalOhmFt: number): ThermalQuantity {
  return {
    thermalOhmFoot: thermalOhmFt,
    kelvinMeterPerWatt: thermalOhmFtToKmPerW(thermalOhmFt),
  };
}

/** Diameter of an AWG wire in mils, from the definition of the gauge. 1/0 is 0, 2/0 is -1, and so on. */
export function awgDiameterMil(awg: number): number {
  return 5 * 92 ** ((36 - awg) / 39);
}
