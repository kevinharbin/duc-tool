// SPDX-License-Identifier: GPL-3.0-only
/** How many conductors one cable of a circuit holds, for the file and for the engine alike. */

/** 3 or 4 for a 3/C or 4/C cable, and 1 for anything else. */
export function coreCount(circuit: { construction?: unknown }): 1 | 3 | 4 {
  return circuit.construction === "3/C" ? 3 : circuit.construction === "4/C" ? 4 : 1;
}

/** All conductors of the circuit are in one cable. */
export function isMulticore(circuit: { construction?: unknown }): boolean {
  return coreCount(circuit) > 1;
}
