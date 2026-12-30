// SPDX-License-Identifier: GPL-3.0-only
/**
 * Rac for one library row. Core spec section 3: Rac = Rdc(T) · (1 + Ycs + Ycp).
 * Vendor sheets store Rdc at 25 °C. Ycs and Ycp use the engine's skin and
 * proximity factors. ks and kp default to 1 for round solid and stranded
 * conductors, Cu or Al (Kevin Harbin, 2026-12-02, issue #109). No built-in
 * row is segmental; a segmental conductor needs its own ks and kp.
 *
 * Ycp needs a phase spacing. The caller gives it: `cable.pick` uses touching
 * cables unless told otherwise. With none, Ycp is 0 and flagged.
 */

import { defaultAlpha, proximityFactor, scaleResistance, skinFactor } from "../engine/electrical.ts";
import type { CableRow } from "./types.ts";
import { cellNumber } from "./vendor-csv.ts";

export interface RacOptions {
  temperatureC?: number;
  frequencyHz?: number;
  ks?: number;
  kp?: number;
  /** Centre spacing of the phase conductors, metres. */
  spacingM?: number;
  /** 1 forces Ycp to 0. Omitted with a spacing uses the proximity factor. */
  phaseCount?: number;
  racOverrideOhmPerFt?: number;
}

export interface RacComputation {
  temperatureC: number | null;
  temperatureProvenance: "library" | "user" | "default";
  frequencyHz: number;
  frequencyProvenance: "default" | "user";
  ks: number;
  kp: number;
  ksProvenance: "default" | "user";
  kpProvenance: "default" | "user";
  rdc25OhmPerKft: number | null;
  rdcAtTempOhmPerFt: number | null;
  ycs: number | null;
  ycp: number | null;
  computedRacOhmPerFt: number | null;
  racOhmPerFt: number | null;
  override: boolean;
  flags: string[];
}

export function computeRac(row: CableRow, options: RacOptions = {}): RacComputation {
  const flags: string[] = [];
  const metal = metalOf(row.cond_material);
  const temperatureFromRow = typeof row.temp_normal_C === "number" ? row.temp_normal_C : null;
  const temperatureC = options.temperatureC ?? temperatureFromRow;
  const temperatureProvenance = options.temperatureC != null ? "user" : temperatureFromRow != null ? "library" : "default";
  const frequencyHz = options.frequencyHz ?? 60;
  const frequencyProvenance = options.frequencyHz != null ? "user" : "default";
  const ksRow = row.vendorRow ? cellNumber(row.vendorRow, "ks") : null;
  const kpRow = row.vendorRow ? cellNumber(row.vendorRow, "kp") : null;
  const ks = options.ks ?? ksRow ?? 1;
  const kp = options.kp ?? kpRow ?? 1;
  const ksProvenance = (options.ks ?? ksRow) != null ? "user" : "default";
  const kpProvenance = (options.kp ?? kpRow) != null ? "user" : "default";
  if (row.rdc_source?.vendor_data === false) flags.push("Rdc is not vendor data");
  if (row.cond_od_source?.vendor_data === false) flags.push("Conductor OD is not vendor data");
  if (row.ins_od_source?.vendor_data === false) flags.push("Insulation OD is not vendor data");

  const rdc25 = typeof row.rdc_25C_ohm_kft === "number" ? row.rdc_25C_ohm_kft : null;
  let rdcAtTempOhmPerFt: number | null = null;
  let ycs: number | null = null;
  let ycp: number | null = null;
  let computed: number | null = null;
  if (rdc25 == null || temperatureC == null || metal == null) {
    if (rdc25 == null) flags.push("Rdc is not on this row; Rac was not computed");
    if (temperatureC == null) flags.push("Normal temperature is not on this row; Rac was not computed");
    if (metal == null) flags.push("Conductor material is not Cu or Al; Rac was not computed");
  } else {
    rdcAtTempOhmPerFt = scaleResistance(rdc25 / 1000, defaultAlpha(metal), 25, temperatureC);
    const rdcOhmPerM = rdcAtTempOhmPerFt / 0.3048;
    ycs = skinFactor(rdcOhmPerM, ks, frequencyHz);
    ycp = proximity(row, rdcOhmPerM, kp, frequencyHz, options, flags);
    computed = rdcAtTempOhmPerFt * (1 + ycs + ycp);
  }
  const override = typeof options.racOverrideOhmPerFt === "number" && Number.isFinite(options.racOverrideOhmPerFt);
  if (override) flags.push("user override");
  return {
    temperatureC,
    temperatureProvenance,
    frequencyHz,
    frequencyProvenance,
    ks,
    kp,
    ksProvenance,
    kpProvenance,
    rdc25OhmPerKft: rdc25,
    rdcAtTempOhmPerFt,
    ycs,
    ycp,
    computedRacOhmPerFt: computed,
    racOhmPerFt: override ? options.racOverrideOhmPerFt! : computed,
    override,
    flags,
  };
}

function proximity(row: CableRow, rdcOhmPerM: number, kp: number, frequencyHz: number, options: RacOptions, flags: string[]): number {
  if (options.phaseCount === 1) {
    flags.push("Ycp is 0 for a single conductor");
    return 0;
  }
  if (!(options.spacingM != null && options.spacingM > 0) || typeof row.cond_od_in !== "number") {
    flags.push("Ycp omitted: the phase spacing is not known");
    return 0;
  }
  return proximityFactor(rdcOhmPerM, kp, frequencyHz, row.cond_od_in * 0.0254, options.spacingM);
}

function metalOf(material: CableRow["cond_material"]): "Cu" | "Al" | null {
  if (material === "Al") return "Al";
  if (material === "Cu" || material === "Cu (tinned)") return "Cu";
  return null;
}
