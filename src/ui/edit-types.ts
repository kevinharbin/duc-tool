// SPDX-License-Identifier: GPL-3.0-only
import type { CommandRequest } from "../commands/dispatch.ts";
import { IN_PER_M } from "../engine/units.ts";

/** Sends one command. Returns the reason when it is refused, or null. */
export type Edit = (request: CommandRequest) => string | null;

/** A length for an entry box, in the unit a bare number is read in. */
export function entryLength(metres: number, units: "us" | "si"): string {
  return units === "us" ? String(Number((metres * IN_PER_M).toFixed(4))) : String(Number((metres * 1000).toFixed(3)));
}

/** A stored value as the user typed it. */
export function shown(value: unknown): string {
  return value == null ? "" : String(value);
}
