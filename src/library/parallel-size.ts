// SPDX-License-Identifier: GPL-3.0-only
/** Conductors in parallel below the smallest size the NEC allows [N30]. It warns and never blocks. */

import { isMulticore } from "../schema/cores.ts";
import type { Issue } from "../engine/types.ts";
import { awgDiameterMil } from "../engine/units.ts";
import { isRaw, rawList, type Raw } from "../schema/layout.ts";
import { readNumber, readResistance } from "../schema/parse.ts";
import { setCountOf } from "../schema/split.ts";
import { PARALLEL_MIN } from "../standards/nec2026.ts";
import type { CableRow } from "./types.ts";

type RowLookup = (id: string) => CableRow | undefined;

/** A size such as 95 mm², as people type it. */
export const MM2 = /^(\d+(?:\.\d+)?)\s*(?:mm²|mm2|mm\^2|sq\.?\s*mm)$/i;
const KCMIL_PER_MM2 = 1.973525;

/** Area of a size such as 2 AWG, 1/0 AWG, 250 kcmil, or 95 mm², in kcmil. */
export function kcmilOf(size: string): number | null {
  const kcmil = /^(\d+(?:\.\d+)?)\s*(kcmil|mcm)$/i.exec(size.trim());
  if (kcmil) return Number(kcmil[1]);
  const metric = MM2.exec(size.trim());
  if (metric) return Number(metric[1]) * KCMIL_PER_MM2;
  const awg = /^(\d+)(\/0)?\s*(awg)?$/i.exec(size.trim());
  if (!awg) return null;
  const gauge = awg[2] ? 1 - Number(awg[1]) : Number(awg[1]);
  return gauge < -3 || gauge > 40 ? null : awgDiameterMil(gauge) ** 2 / 1000;
}

/** Ω·kcmil/ft at 20 °C. Only to tell 1 AWG from 1/0 AWG, which are 20% apart, so stranding does not matter. */
const OHM_KCMIL_PER_FT = { Cu: 0.01037, Al: 0.017 } as const;
const FT_PER_M = 1 / 0.3048;

/** The size of a cable that is too small to be paralleled, or null when it is large enough or not known. */
function tooSmall(cable: Raw, units: "us" | "si", rowOf: RowLookup | undefined): string | null {
  const least = PARALLEL_MIN.kcmil;
  const area = readNumber(cable.sizeKcmil);
  if (area != null) return area < least * 0.999 ? `${area} kcmil` : null;
  const size = typeof cable.libraryId === "string" ? rowOf?.(cable.libraryId)?.cond_size : null;
  const listed = size ? kcmilOf(size) : null;
  if (listed != null) return listed < least * 0.999 ? size! : null;
  const ohmPerM = cable.rdc20 == null ? null : readResistance(cable.rdc20, units);
  if (ohmPerM == null || !(ohmPerM > 0)) return null;
  const metal = /^al/i.test(String(cable.material)) ? "Al" : "Cu";
  // Halfway between 1 AWG and 1/0 AWG.
  return OHM_KCMIL_PER_FT[metal] / (ohmPerM / FT_PER_M) < least * 0.9 ? `smaller than ${PARALLEL_MIN.size}` : null;
}

/** The warnings of one circuit. Grounds are not counted: the NEC sizes them by another rule. */
export function parallelSizeWarnings(circuit: Raw, units: "us" | "si", rowOf?: RowLookup): Issue[] {
  const sets = setCountOf(circuit);
  if (sets < 2 || isMulticore(circuit) || !isRaw(circuit.cable)) return [];
  const id = String(circuit.id ?? "");
  const neutral = isRaw(circuit.neutral) ? circuit.neutral : null;
  const phase = tooSmall(circuit.cable, units, rowOf);
  let small: string | null = null;
  if (neutral && isRaw(neutral.cable)) small = tooSmall(neutral.cable, units, rowOf);
  else if (neutral && typeof neutral.size === "string") {
    const area = kcmilOf(neutral.size);
    small = area != null && area < PARALLEL_MIN.kcmil * 0.999 ? neutral.size : null;
  }
  const say = (what: string, size: string) => ({
    code: "PARALLEL_SIZE",
    message: `Circuit ${id}: ${what} ${size.startsWith("smaller") ? size : `${size}, smaller than ${PARALLEL_MIN.size}`}. The NEC does not allow conductors that small in parallel, apart from a few exceptions [N30]. Use fewer sets of a larger cable.`,
    path: id,
  });
  return [
    ...(phase ? [say(`its ${sets} parallel sets are`, phase)] : []),
    ...(small ? [say(`its ${sets} parallel neutrals are`, small)] : []),
  ];
}

export function bankParallelWarnings(bank: Raw, units: "us" | "si", rowOf?: RowLookup): Issue[] {
  return rawList(bank.circuits).flatMap((circuit) => parallelSizeWarnings(circuit, units, rowOf));
}
