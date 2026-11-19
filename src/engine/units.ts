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

/** °C·cm/W → K·m/W. 100 °C·cm/W = 1 K·m/W. */
export const KM_PER_W_PER_CCM = 0.01;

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

export function ohmPerFtToOhmPerM(ohmPerFt: number): number {
  return ohmPerFt / M_PER_FT;
}

export function ohmPerMToOhmPerFt(ohmPerM: number): number {
  return ohmPerM * M_PER_FT;
}

export function microOhmPerFtToOhmPerM(microOhmPerFt: number): number {
  return (microOhmPerFt * 1e-6) / M_PER_FT;
}

export function ohmPerMToMicroOhmPerFt(ohmPerM: number): number {
  return (ohmPerM * M_PER_FT) / 1e-6;
}

export function cToF(c: number): number {
  return (c * 9) / 5 + 32;
}

export function fToC(f: number): number {
  return ((f - 32) * 5) / 9;
}

export interface ThermalQuantity {
  /** K·m/W. Multiplies watts per metre. */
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
