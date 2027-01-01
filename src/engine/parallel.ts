// SPDX-License-Identifier: GPL-3.0-only
/**
 * How parallel cables of one phase share its current.
 *
 * Source: G. J. Anders, "Rating of Electric Power Cables" (1997), section 8.3.5.9.
 * Cited by name and section only. The equations below are this engine's notation.
 *
 * Parallel cables of a phase are joined at both ends, so each has the same voltage
 * drop. With every current a phasor,
 *   R_i I_i + j Σ_k X_ik I_k = V   the same V for every cable of that phase
 *   Σ I_i = the phase current
 *   X_ik = K · log10(D_ref / d_ik)   i ≠ k,   X_ii = K · log10(D_ref / GMR)
 * with K as in sheath.ts. Shields bonded at both ends are more conductors, joined as
 * one group whose currents add to zero. D_ref cancels inside each group.
 */

import { cdiv, cmul, cadd, cabs, phasor, solveComplex, type C } from "./sheath.ts";
import { XM_MICRO_OHM_PER_FT_PER_DECADE_60HZ } from "./shield.ts";

/** Geometric mean radius of a solid round conductor, as a part of its radius: e^(−1/4). Stranding changes it by about 1%. */
const GMR_OF_ROUND = Math.exp(-0.25);

/** A cable whose highest share is over this gets a warning. Under it the rating counts the split and says nothing more. */
export const UNEVEN_SHARE = 1.05;

export interface ParallelCable {
  id: string;
  /** Cables with the same group are joined at both ends. Null for a cable whose current is given. */
  group: string | null;
  ductId: string;
  /** Total phasor of the group, or the given current of this cable. */
  currentA: number;
  phaseDeg: number;
  resistanceMicroOhmPerFt: number;
  conductorDiameterIn: number;
  /** A shield bonded at both ends. */
  shield?: { resistanceMicroOhmPerFt: number; meanDiameterIn: number };
}

/** Phasor current of every cable that is in a group. distanceIn is between two different cables. */
export function solveParallelCurrents(
  cables: ParallelCable[],
  distanceIn: (a: ParallelCable, b: ParallelCable) => number,
  frequencyHz: number,
): Map<string, { currentA: number; phaseDeg: number }> {
  const k = XM_MICRO_OHM_PER_FT_PER_DECADE_60HZ * (frequencyHz / 60);
  const x = (distance: number) => k * Math.log10(1000 / Math.max(distance, 0.01));
  const given = cables.filter((cable) => cable.group == null);
  const wires = [
    ...cables.filter((cable) => cable.group != null).map((cable) => ({ cable, shield: false, group: cable.group! })),
    ...cables.filter((cable) => cable.shield).map((cable) => ({ cable, shield: true, group: "shields" })),
  ];
  const groups = [...new Set(wires.map((wire) => wire.group))];
  const n = wires.length;
  const size = n + groups.length;
  const zero = (): C => ({ re: 0, im: 0 });
  const a = Array.from({ length: size }, () => Array.from({ length: size }, zero));
  const rhs = Array.from({ length: size }, zero);
  // Between a wire and another: the cable distance, or the shield radius inside one cable.
  const between = (p: (typeof wires)[number], q: { cable: ParallelCable }) =>
    p.cable === q.cable ? p.cable.shield!.meanDiameterIn / 2 : distanceIn(p.cable, q.cable);
  wires.forEach((wire, i) => {
    wires.forEach((other, j) => {
      a[i]![j] = i !== j ? { re: 0, im: x(between(wire, other)) }
        : wire.shield ? { re: wire.cable.shield!.resistanceMicroOhmPerFt, im: x(wire.cable.shield!.meanDiameterIn / 2) }
          : { re: wire.cable.resistanceMicroOhmPerFt, im: x((wire.cable.conductorDiameterIn / 2) * GMR_OF_ROUND) };
    });
    const g = n + groups.indexOf(wire.group);
    a[i]![g] = { re: -1, im: 0 };
    a[g]![i] = { re: 1, im: 0 };
    for (const source of given) {
      rhs[i] = cadd(rhs[i]!, cmul({ re: 0, im: -x(between(wire, { cable: source })) }, phasor(source.currentA, source.phaseDeg)));
    }
  });
  groups.forEach((group, g) => {
    const first = group === "shields" ? null : wires.find((wire) => wire.group === group)!.cable;
    if (first) rhs[n + g] = phasor(first.currentA, first.phaseDeg);
  });
  const solved = solveComplex(a, rhs);
  const out = new Map<string, { currentA: number; phaseDeg: number }>();
  wires.forEach((wire, i) => {
    if (wire.shield) return;
    // Measured from the phase angle, so an even share gives that angle exactly.
    const turned = cdiv(solved[i]!, phasor(1, wire.cable.phaseDeg));
    out.set(wire.cable.id, { currentA: cabs(turned), phaseDeg: wire.cable.phaseDeg + (Math.atan2(turned.im, turned.re) * 180) / Math.PI });
  });
  return out;
}
