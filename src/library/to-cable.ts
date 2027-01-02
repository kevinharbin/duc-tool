// SPDX-License-Identifier: GPL-3.0-only
/**
 * Turns one library row into the cable a circuit stores. Every dimension comes
 * from the row. Values the sheets do not give (thermal resistivities, and the
 * resistance of a metallic shield) are entered by the user and never filled in.
 */

import { awgDiameterMil } from "../engine/units.ts";
import { defaultAlpha, scaleResistance } from "../engine/electrical.ts";
import { coreAssemblyForRow } from "./core-assembly.ts";
import { familySet } from "./size-set.ts";
import type { CableRow } from "./types.ts";
import { builtInGrounds, cellNumber, cellText, ratedKv, VENDOR_COLUMNS, type VendorRow } from "./vendor-csv.ts";
import { blank } from "../schema/raw.ts";

export interface CableEntry {
  insulationRho?: unknown;
  /** Blank uses the insulation value, as in the project file. */
  jacketRho?: unknown;
  /** DC resistance of one tape or concentric shield at 20 °C. */
  shieldRdc20?: unknown;
}

export interface CableForCircuit {
  cable: Record<string, unknown>;
  construction: "1/C" | "3/C" | "4/C";
  overallDiameter: string | null;
  shielded: boolean;
  notes: string[];
}

export type CableResult = { ok: true; value: CableForCircuit } | { ok: false; message: string };

/** The voltage dielectric loss is worked out at, kV. A shielded cable printed with two ratings takes the higher one, so the ampacity errs low. */
function lossVoltage(row: CableRow, shielded: boolean): number | null {
  const one = ratedKv(row);
  if (one != null || !shielded) return one == null ? null : Number(one);
  const all = [...(row.voltage_rating ?? "").matchAll(/(\d+)\s*kV/gi)].map((match) => Number(match[1]));
  return all.length > 0 ? Math.max(...all) : null;
}

/**
 * Typical relative permittivity and loss factor of medium voltage insulation.
 * Source: Southwire Power Cable Manual, 4th edition. EPR: chapter 3, on
 * ethylene-propylene rubber. XLPE: chapter 6 for the permittivity and Table 3-1
 * for the loss factor. Kevin Harbin's choice, 2026-12-31. The source is stored as
 * "typical". A file from before that has other values, with the source "listed".
 */
const DIELECTRIC: [RegExp, { permittivity: number; insulationLossFactor: number }][] = [
  [/EPR/, { permittivity: 3.2, insulationLossFactor: 0.008 }],
  [/XLPE/, { permittivity: 2.4, insulationLossFactor: 0.0003 }],
];

function dielectricOf(kv: number | null, material: string, outer: number, thickness: number | null | undefined, given: { permittivity?: number | null; insulationLossFactor?: number | null } = {}): Record<string, unknown> {
  const typical = DIELECTRIC.find(([name]) => name.test(material))?.[1];
  const permittivity = given.permittivity ?? typical?.permittivity;
  const insulationLossFactor = given.insulationLossFactor ?? typical?.insulationLossFactor;
  if (kv == null || !thickness || outer <= 2 * thickness || permittivity == null || insulationLossFactor == null) return {};
  return {
    dielectricInnerDiameter: inch(outer - 2 * thickness), dielectricOuterDiameter: inch(outer), permittivity, insulationLossFactor,
    ...(given.permittivity == null ? { permittivitySource: "typical" } : {}),
    ...(given.insulationLossFactor == null ? { insulationLossFactorSource: "typical" } : {}),
  };
}

const inch = (value: number) => `${Number(value.toFixed(6))} in`;

export function isShieldedRow(row: CableRow): boolean {
  if (row.vendorRow) return row.shield_type !== "none";
  return (row.cores === 1 && /^M/.test(row.family ?? "")) || coreAssemblyForRow(row) === "screened";
}

/**
 * The cable of a project row. The row gives every dimension, and also the
 * shield resistance. A thermal resistivity on the row is used where the entry
 * is blank, and is never filled in when both are.
 */
function cableFromVendorRow(row: VendorRow, entry: CableEntry): CableResult {
  const at = (name: string) => cellNumber(row, name);
  const text = (name: string) => cellText(row, VENDOR_COLUMNS.find((column) => column.name === name)!);
  const onRow = (name: string) => (at(name) == null ? undefined : `${at(name)} Ccm/W`);
  const insulationRho = blank(entry.insulationRho) ? onRow("ins_rho") : entry.insulationRho;
  if (blank(insulationRho)) return { ok: false, message: "Enter the insulation thermal resistivity. The row does not give it." };
  const cores = Number(text("cores"));
  const three = cores === 3 || cores === 4;
  const metal = text("cond_material") as "Cu" | "Al";
  const conductor = at("cond_od_in")!;
  const shieldType = text("shield_type");
  const shielded = shieldType !== "none";
  const thickness = at("shield_thk_in");
  const mean = at("shield_mean_dia_in");
  const notes: string[] = [];
  // Layers between the insulation and the shield are counted as insulation.
  const insulationOd = shielded ? mean! - thickness! : conductor + 2 * at("ins_thk_in")!;
  const cable: Record<string, unknown> = {
    libraryId: text("type_id").trim(),
    material: metal,
    rdc20: `${Number((at("rdc_20C_ohm_kft")! * 1000).toPrecision(9))} uOhm/ft`,
    conductorDiameter: inch(conductor),
    insulationOuterDiameter: inch(insulationOd),
    insulationRho,
    tempNormalC: at("temp_normal_C"),
    ...(at("voltage_kV") != null ? { voltageClass: at("voltage_kV")! <= 2 ? "LV" : "MV", ratedKv: at("voltage_kV") } : {}),
  };
  const jacketRho = blank(entry.jacketRho) ? onRow("jacket_rho") : entry.jacketRho;
  if (!blank(jacketRho)) cable.jacketRho = jacketRho;
  if (at("ks") != null) cable.ks = at("ks");
  if (at("kp") != null) cable.kp = at("kp");
  const armored = !["", "none"].includes(text("armor_type"));
  if (armored) notes.push("The armor on this cable is counted as part of the jacket. Its loss is left out.");
  if (three) {
    const outside = at("jacket_thk_in")! + (at("armor_thk_in") ?? 0);
    if (outside > 0) cable.jacketThickness = inch(outside);
  } else cable.jacketOuterDiameter = inch(at("overall_od_in")!);
  const emergency = at("temp_emerg_C");
  if (emergency != null) {
    const source = text("temp_emerg_source");
    Object.assign(cable, { tempEmergC: emergency, tempEmergSource: source === "datasheet" ? "datasheet" : source === "default standard" ? "default-standard" : "user" });
  } else if (at("voltage_kV")! <= 2 && text("ins_material") !== "PVC") Object.assign(cable, { tempEmergC: 130, tempEmergSource: "default-standard" });
  if (shielded) {
    const wires = shieldType === "wire" || shieldType === "concentric neutral";
    if (cores === 4) return { ok: false, message: "A 4/C cable with shields is not calculated. Only unshielded 4/C cable is." };
    if (three && wires) return { ok: false, message: "A 3/C cable with wire shields is not calculated. Tape shields on each core are." };
    cable.shield = {
      form: wires ? "wires" : "tape",
      ...(wires ? { wireDiameter: inch(thickness!) } : { thickness: inch(thickness!) }),
      meanDiameter: inch(mean!),
      rdc20: blank(entry.shieldRdc20) ? `${Number((at("shield_rdc_ohm_kft")! * 1000).toPrecision(9))} uOhm/ft` : entry.shieldRdc20,
    };
  }
  if (shielded) Object.assign(cable, dielectricOf(at("voltage_kV"), text("ins_material"), insulationOd, at("ins_thk_in"), { permittivity: at("ins_sic"), insulationLossFactor: at("ins_df") }));
  if (three) cable.coreAssembly = shielded ? "screened" : "unscreened";
  const grounds = builtInGrounds(row);
  if (grounds) cable.builtInGrounds = {
    count: grounds.count, size: grounds.size,
    ...(grounds.insulated == null ? {} : { insulated: grounds.insulated }),
    ...(grounds.odIn == null ? {} : { outerDiameter: inch(grounds.odIn) }),
  };
  return { ok: true, value: { cable, construction: cores === 4 ? "4/C" : three ? "3/C" : "1/C", overallDiameter: three ? inch(at("overall_od_in")!) : null, shielded, notes } };
}

export function cableFromRow(row: CableRow, entry: CableEntry): CableResult {
  if (row.vendorRow) return cableFromVendorRow(row.vendorRow, entry);
  if (row.cores !== 1 && row.cores !== 3 && row.cores !== 4) {
    return { ok: false, message: `${row.id} is a ${row.cores}/C cable. The engine calculates 1/C, 3/C, and 4/C cables only.` };
  }
  if (row.cores === 4 && isShieldedRow(row)) return { ok: false, message: `${row.id} is a 4/C cable with shields, which is not calculated.` };
  const typo = row.flags?.some((flag) => flag.startsWith("suspected_vendor_typo:"));
  if (typo) return { ok: false, message: `${row.id} cannot be calculated. ${row.data_warnings?.[0] ?? "A value on its sheet looks like a misprint."}` };
  const missing = ([
    ["cond_od_in", "conductor diameter"],
    ["ins_od_in", "diameter over insulation"],
    ["overall_od_in", "overall diameter"],
    ["rdc_25C_ohm_kft", "DC resistance"],
    ["temp_normal_C", "normal temperature"],
  ] as const).filter(([key]) => typeof row[key] !== "number").map(([, label]) => label);
  if (missing.length > 0) return { ok: false, message: `${row.id} cannot be calculated. Its sheet does not give: ${missing.join(", ")}.` };
  const metal = row.cond_material === "Al" ? "Al" : row.cond_material?.startsWith("Cu") ? "Cu" : null;
  if (!metal) return { ok: false, message: `${row.id} has no copper or aluminum conductor.` };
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
  const lossKv = lossVoltage(row, shielded);
  const cable: Record<string, unknown> = {
    libraryId: row.id,
    material: metal,
    rdc20: `${Number(scaleResistance(row.rdc_25C_ohm_kft! * 1000, alpha, 25, 20).toPrecision(9))} uOhm/ft`,
    conductorDiameter: inch(row.cond_od_in!),
    insulationOuterDiameter: inch(insulationOd),
    insulationRho: entry.insulationRho,
    tempNormalC: row.temp_normal_C,
    voltageClass: /^L/.test(row.family ?? "") ? "LV" : "MV",
    ...(lossKv != null ? { ratedKv: lossKv } : {}),
  };
  if (!blank(entry.jacketRho)) cable.jacketRho = entry.jacketRho;
  if (row.cores === 1) cable.jacketOuterDiameter = inch(overall);
  else if (jacketThk > 0) cable.jacketThickness = inch(jacketThk);

  const emergency = emergencyLimit(row);
  if (emergency) Object.assign(cable, { tempEmergC: emergency.value, tempEmergSource: emergency.source });

  if (shielded) {
    Object.assign(cable, dielectricOf(lossKv, row.ins_material ?? "", row.ins_od_in!, (row.ins_thk_mil ?? 0) / 1000));
    if (blank(entry.shieldRdc20)) return { ok: false, message: "Enter the DC resistance of the metallic shield at 20 °C. The data sheets do not give it." };
    const over = row.ins_shield_od_in ?? insulationOd;
    const wire = typeof row.cn_wire_awg === "string" || typeof row.cn_wire_awg === "number" ? Number(String(row.cn_wire_awg).replace(/\D/g, "")) : NaN;
    if (/concentric/i.test(row.shield_type ?? "")) {
      if (!Number.isFinite(wire)) return { ok: false, message: `${row.id} does not give its concentric wire size.` };
      const d = awgDiameterMil(wire) / 1000;
      cable.shield = { form: "wires", wireDiameter: inch(d), meanDiameter: inch(over + d), rdc20: entry.shieldRdc20 };
    } else {
      if (typeof row.shield_tape_thk_mil !== "number") return { ok: false, message: `${row.id} does not give its shield tape thickness.` };
      const t = row.shield_tape_thk_mil / 1000;
      cable.shield = { form: "tape", thickness: inch(t), meanDiameter: inch(over + t), rdc20: entry.shieldRdc20 };
    }
  } else if (row.cores !== 1 && row.shield_type && row.shield_type !== "none") {
    notes.push("The overall shield on this cable is not modeled. Its loss is left out.");
  }
  if (row.cores !== 1) cable.coreAssembly = coreAssemblyForRow(row);
  return {
    ok: true,
    value: { cable, construction: row.cores === 4 ? "4/C" : row.cores === 3 ? "3/C" : "1/C", overallDiameter: row.cores !== 1 ? inch(overall) : null, shielded, notes },
  };
}

/** Sheet value first, then the Core spec section 3 defaults: MV-105 140 °C, LV thermoset 130 °C, LV thermoplastic none. */
function emergencyLimit(row: CableRow): { value: number; source: "datasheet" | "default-standard" } | null {
  if (typeof row.temp_emerg_C === "number") return { value: row.temp_emerg_C, source: "datasheet" };
  // The defaults are for cable to North American standards.
  if (familySet(row.family) === "metric") return null;
  if (/^M/.test(row.family ?? "") && row.temp_normal_C === 105) return { value: 140, source: "default-standard" };
  if (/^L/.test(row.family ?? "") && /XLPE|EPR/.test(row.ins_material ?? "")) return { value: 130, source: "default-standard" };
  return null;
}

/**
 * Outside diameter of a ground wire, inches, from the L1 single-conductor rows,
 * or the L7 ones for a size in mm²,
 * of the same size and metal: the conductor when bare, the whole wire when
 * insulated. Null when no row has that size.
 */
export function groundDiameter(rows: readonly CableRow[], size: string, material: string, bare: boolean): { odIn: number; rowId: string } | null {
  const row = rows.find((item) => item.family === (/mm²$/.test(size) ? "L7" : "L1") && item.cores === 1 && item.cond_size === size && item.cond_material === material);
  const odIn = bare ? row?.cond_od_in : row?.overall_od_in;
  return row && typeof odIn === "number" ? { odIn, rowId: row.id } : null;
}

/**
 * Center distance of touching phase conductors, meters, from the same cable
 * the run uses: the outside of a 1/C cable, or of one core of a 3/C or 4/C cable,
 * whose jacket is around all of them. Null when the row cannot be calculated.
 */
export function touchingSpacingM(row: CableRow): number | null {
  const made = cableFromRow(row, { insulationRho: "1", shieldRdc20: "1" });
  if (!made.ok) return null;
  const { cable, construction } = made.value;
  const at = (value: unknown) => (typeof value === "string" ? Number.parseFloat(value) : 0) * 0.0254;
  if (construction === "1/C") return at(cable.jacketOuterDiameter);
  const shield = cable.coreAssembly === "screened" ? (cable.shield as Record<string, unknown> | undefined) : undefined;
  return shield ? at(shield.meanDiameter) + at(shield.wireDiameter ?? shield.thickness) : at(cable.insulationOuterDiameter);
}

const problems = new WeakMap<CableRow, { message: string | null }>();

/** Why a row can never be calculated, or null when it can. Values the user enters with the cable are taken as given. */
export function rowProblem(row: CableRow): string | null {
  let known = problems.get(row);
  if (!known) {
    const made = cableFromRow(row, { insulationRho: "1", shieldRdc20: "1" });
    problems.set(row, (known = { message: made.ok ? null : made.message }));
  }
  return known.message;
}

/** True when the maker lists no jacket. Without a row, when the cable has no layer entered outside its insulation. */
export function hasNoJacket(cable: Record<string, unknown>, row: CableRow | null | undefined): boolean {
  if (row) return row.jacket_material ? /^none$/i.test(row.jacket_material) : row.jacket_thk_mil === 0;
  return blank(cable.libraryId) && blank(cable.jacketOuterDiameter) && !(parseFloat(String(cable.jacketThickness ?? 0)) > 0);
}
