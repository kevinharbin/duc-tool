// SPDX-License-Identifier: GPL-3.0-only
/**
 * Turns one library row into the cable a circuit stores. Every dimension comes
 * from the row. Values the sheets do not give (thermal resistivities, and the
 * resistance of a metallic shield) are entered by the user and never filled in.
 */

import { defaultAlpha, scaleResistance } from "../engine/electrical.ts";
import { coreAssemblyForRow } from "./core-assembly.ts";
import type { CableRow } from "./types.ts";

export interface CableEntry {
  insulationRho?: unknown;
  /** Blank uses the insulation value, as in the project file. */
  jacketRho?: unknown;
  /** DC resistance of one tape or concentric shield at 20 °C. */
  shieldRdc20?: unknown;
}

export interface CableForCircuit {
  cable: Record<string, unknown>;
  construction: "1/C" | "3/C";
  overallDiameter: string | null;
  shielded: boolean;
  notes: string[];
}

export type CableResult = { ok: true; value: CableForCircuit } | { ok: false; message: string };

const inch = (value: number) => `${Number(value.toFixed(6))} in`;

export function isShieldedRow(row: CableRow): boolean {
  return (row.cores === 1 && /^M/.test(row.family ?? "")) || coreAssemblyForRow(row) === "screened";
}

/** AWG wire diameter in inches, from the definition of the gauge. */
function awgDiameterIn(awg: number): number {
  return 0.005 * 92 ** ((36 - awg) / 39);
}

export function cableFromRow(row: CableRow, entry: CableEntry): CableResult {
  if (row.cores !== 1 && row.cores !== 3) {
    return { ok: false, message: `${row.id} is a ${row.cores}/C cable. The engine calculates 1/C and 3/C cables only.` };
  }
  const missing = ([
    ["cond_od_in", "conductor diameter"],
    ["ins_od_in", "diameter over insulation"],
    ["overall_od_in", "overall diameter"],
    ["rdc_25C_ohm_kft", "DC resistance"],
    ["temp_normal_C", "normal temperature"],
  ] as const).filter(([key]) => typeof row[key] !== "number").map(([, label]) => label);
  if (missing.length > 0) return { ok: false, message: `${row.id} cannot be calculated. Its sheet does not give: ${missing.join(", ")}.` };
  const metal = row.cond_material === "Al" ? "Al" : row.cond_material?.startsWith("Cu") ? "Cu" : null;
  if (!metal) return { ok: false, message: `${row.id} has no copper or aluminium conductor.` };
  if (blank(entry.insulationRho)) return { ok: false, message: "Enter the insulation thermal resistivity. The data sheets do not give it." };

  const notes: string[] = [];
  const shielded = isShieldedRow(row);
  const overall = row.overall_od_in!;
  const jacketThk = (row.jacket_thk_mil ?? 0) / 1000;
  // The extruded insulation shield is counted as insulation, so its resistance is not lost.
  let insulationOd = Math.max(row.ins_od_in!, row.ins_shield_od_in ?? 0);
  if (row.cores === 1 && insulationOd > overall) {
    notes.push(`The calculated insulation diameter ${insulationOd.toFixed(3)} in is above the printed overall diameter. ${overall} in is used.`);
    insulationOd = overall;
  }
  const alpha = defaultAlpha(metal);
  const cable: Record<string, unknown> = {
    libraryId: row.id,
    material: metal,
    rdc20: `${Number(scaleResistance(row.rdc_25C_ohm_kft! * 1000, alpha, 25, 20).toPrecision(9))} uOhm/ft`,
    conductorDiameter: inch(row.cond_od_in!),
    insulationOuterDiameter: inch(insulationOd),
    insulationRho: entry.insulationRho,
    tempNormalC: row.temp_normal_C,
  };
  if (!blank(entry.jacketRho)) cable.jacketRho = entry.jacketRho;
  if (row.cores === 1) cable.jacketOuterDiameter = inch(overall);
  else if (jacketThk > 0) cable.jacketThickness = inch(jacketThk);

  const emergency = emergencyLimit(row);
  if (emergency) Object.assign(cable, { tempEmergC: emergency.value, tempEmergSource: emergency.source });

  if (shielded) {
    if (blank(entry.shieldRdc20)) return { ok: false, message: "Enter the DC resistance of the metallic shield at 20 °C. The data sheets do not give it." };
    const over = row.ins_shield_od_in ?? insulationOd;
    const wire = typeof row.cn_wire_awg === "string" || typeof row.cn_wire_awg === "number" ? Number(String(row.cn_wire_awg).replace(/\D/g, "")) : NaN;
    if (/concentric/i.test(row.shield_type ?? "")) {
      if (!Number.isFinite(wire)) return { ok: false, message: `${row.id} does not give its concentric wire size.` };
      const d = awgDiameterIn(wire);
      cable.shield = { form: "wires", wireDiameter: inch(d), meanDiameter: inch(over + d), rdc20: entry.shieldRdc20 };
    } else {
      if (typeof row.shield_tape_thk_mil !== "number") return { ok: false, message: `${row.id} does not give its shield tape thickness.` };
      const t = row.shield_tape_thk_mil / 1000;
      cable.shield = { form: "tape", thickness: inch(t), meanDiameter: inch(over + t), rdc20: entry.shieldRdc20 };
    }
  } else if (row.cores === 3 && row.shield_type && row.shield_type !== "none") {
    notes.push("The overall shield on this cable is not modelled. Its loss is left out.");
  }
  if (row.cores === 3) cable.coreAssembly = coreAssemblyForRow(row);
  return {
    ok: true,
    value: { cable, construction: row.cores === 3 ? "3/C" : "1/C", overallDiameter: row.cores === 3 ? inch(overall) : null, shielded, notes },
  };
}

/** Sheet value first, then the Core spec section 3 defaults: MV-105 140 °C, LV thermoset 130 °C, LV thermoplastic none. */
function emergencyLimit(row: CableRow): { value: number; source: "datasheet" | "default-standard" } | null {
  if (typeof row.temp_emerg_C === "number") return { value: row.temp_emerg_C, source: "datasheet" };
  if (/^M/.test(row.family ?? "") && row.temp_normal_C === 105) return { value: 140, source: "default-standard" };
  if (/^L/.test(row.family ?? "") && /XLPE|EPR/.test(row.ins_material ?? "")) return { value: 130, source: "default-standard" };
  return null;
}

/**
 * Outside diameter of a ground wire, inches, from the L1 single-conductor rows
 * of the same size and metal: the conductor when bare, the whole wire when
 * insulated. Null when no row has that size.
 */
export function groundDiameter(rows: readonly CableRow[], size: string, material: string, bare: boolean): { odIn: number; rowId: string } | null {
  const row = rows.find((item) => item.family === "L1" && item.cores === 1 && item.cond_size === size && item.cond_material === material);
  const odIn = bare ? row?.cond_od_in : row?.overall_od_in;
  return row && typeof odIn === "number" ? { odIn, rowId: row.id } : null;
}

function blank(value: unknown): boolean {
  return value == null || (typeof value === "string" && value.trim() === "");
}
