// SPDX-License-Identifier: GPL-3.0-only
/**
 * Where each cable of a circuit sits, and the rules for splitting one across
 * conduits. Core spec section 5. The drawing, the commands and the run checks
 * all use this one set of rules, so they refuse with the same words.
 */

import { isMulticore } from "./cores.ts";
import type { Issue } from "../engine/types.ts";
import { isRaw, rawList, type Raw } from "./layout.ts";
import { readNumber } from "./parse.ts";

export interface Place {
  /** A, B, C; N for the neutral; "ground". */
  phase: string;
  /** Parallel set, from 1. Null for a ground. */
  set: number | null;
  /** Entry in grounds[], from 0. Null for a phase or the neutral. */
  ground: number | null;
  conduitId: string;
}

const LETTERS = "ABC";
const text = (value: unknown): string | null => (typeof value === "string" && value.trim() ? value.trim() : null);

export function phaseCountOf(circuit: Raw): number {
  return Math.max(1, Math.round(readNumber(circuit.phases) ?? 3));
}

export function setCountOf(circuit: Raw): number {
  return Math.max(1, Math.round(readNumber(circuit.sets) ?? 1));
}

/** Placements that hold the neutral only say where it is. circuit.neutral says what it is. */
export function isNeutralPlace(place: Raw): boolean {
  return place.kind === "neutral" || (place.kind == null && place.phase === "N");
}

/** A buried circuit gives each cable its own x, y and depth, so it is not in conduits at all. */
function buried(circuit: Raw): boolean {
  return rawList(circuit.placements).some((place) => place.x != null || place.y != null || place.depth != null);
}

/** Every cable of a circuit with its conduit. The neutral and the grounds follow phase A of set 1 unless they are placed. */
export function circuitPlaces(circuit: Raw, home = text(circuit.conduitId) ?? ""): Place[] {
  const out: Place[] = [];
  const entries = Array.isArray(circuit.placements) ? rawList(circuit.placements) : null;
  if (entries) {
    entries.filter((place) => place.kind !== "ground" && !isNeutralPlace(place)).forEach((place, i) =>
      out.push({ phase: text(place.phase) ?? LETTERS[i] ?? `P${i + 1}`, set: readNumber(place.set) ?? 1, ground: null, conduitId: text(place.conduitId) ?? home }));
  } else {
    const phases = isMulticore(circuit) ? 1 : phaseCountOf(circuit);
    for (let i = 0; i < phases * (isMulticore(circuit) ? 1 : setCountOf(circuit)); i++) {
      out.push({ phase: LETTERS[i % phases] ?? `P${(i % phases) + 1}`, set: Math.floor(i / phases) + 1, ground: null, conduitId: home });
    }
  }
  const lead = (out.find((place) => place.phase === "A" && place.set === 1) ?? out[0])?.conduitId ?? home;
  const neutral = isRaw(circuit.neutral) ? circuit.neutral : null;
  if (neutral && !isMulticore(circuit)) {
    for (let set = 1; set <= setCountOf(circuit); set++) {
      const entry = entries?.find((place) => isNeutralPlace(place) && (readNumber(place.set) ?? 1) === set);
      out.push({ phase: "N", set, ground: null, conduitId: text(entry?.conduitId) ?? text(neutral.conduitId) ?? lead });
    }
  }
  rawList(circuit.grounds).forEach((ground, i) => out.push({ phase: "ground", set: null, ground: i, conduitId: text(ground.conduitId) ?? lead }));
  return out;
}

export function isSplit(circuit: Raw): boolean {
  return !buried(circuit) && new Set(circuitPlaces(circuit).map((place) => place.conduitId)).size > 1;
}

/** Every parallel set is complete in one conduit, neutral included, and the sets are not all in the same one. */
export function setsApart(circuit: Raw): boolean {
  if (isMulticore(circuit) || !isSplit(circuit)) return false;
  const homes = new Map<number, Set<string>>();
  for (const place of circuitPlaces(circuit)) if (place.set != null) homes.set(place.set, (homes.get(place.set) ?? new Set()).add(place.conduitId));
  return [...homes.values()].every((used) => used.size === 1);
}

/** The fields that put parallel set n in the nth conduit, with its neutral and its own copy of each ground. */
export function spreadSets(circuit: Raw, conduitIds: string[]): Raw {
  const places = circuitPlaces(circuit).filter((place) => place.phase !== "ground").map((place) => ({ ...place, conduitId: conduitIds[(place.set ?? 1) - 1]! }));
  const grounds = oneOfEach(rawList(circuit.grounds));
  return {
    ...placesToFields({ ...circuit, grounds: [] }, places),
    ...(grounds.length > 0 ? { grounds: conduitIds.flatMap((conduitId, i) => grounds.map((ground) => (i === 0 ? { ...ground } : { ...ground, conduitId }))) } : {}),
  };
}

/** Each parallel set has a conduit to itself, so the number of sets can change without starting again. */
export function oneSetEach(circuit: Raw): boolean {
  return setsApart(circuit) && new Set(circuitPlaces(circuit).filter((place) => place.set != null).map((place) => place.conduitId)).size === setCountOf(circuit);
}

/** The fields for another number of sets, one in each conduit. */
export function resizedSets(circuit: Raw, sets: number, conduitIds: string[]): Raw {
  return { sets, ...spreadSets({ ...circuit, sets, placements: undefined }, conduitIds) };
}

/** The circuit's own conduit, then the empty ones in order, up to one per set. */
export function spreadConduits(circuit: Raw, conduits: Raw[], circuits: Raw[]): string[] {
  const own = [...new Set(circuitPlaces(circuit).map((place) => place.conduitId))];
  const used = new Set(circuits.flatMap((item) => circuitPlaces(item).map((place) => place.conduitId)));
  // A conduit that is reserved for something is not free.
  const free = conduits.filter((item) => !text(item.purpose)).map((item) => String(item.id)).filter((id) => !used.has(id));
  return [...own, ...free].slice(0, setCountOf(circuit));
}

/** Grounds without their conduit, each kind once. */
export function oneOfEach(grounds: Raw[]): Raw[] {
  const plain = grounds.map(({ conduitId: _, ...ground }) => ground);
  return plain.filter((ground, i) => plain.findIndex((other) => JSON.stringify(other) === JSON.stringify(ground)) === i);
}

/** Asked before a circuit in several conduits is put in one, because its places are lost. */
export function gatherQuestion(circuit: Raw, conduitId: string): string {
  const count = new Set(circuitPlaces(circuit).map((place) => place.conduitId)).size;
  return `Circuit ${String(circuit.id)} is in ${count} conduits. Put all of it in ${conduitId}? Undo brings it back.`;
}

/** Short name of one cable. The set number is given only when there is more than one. */
export function placeLabel(place: Place, sets: number): string {
  if (place.phase === "ground") return "EGC";
  return `${place.phase}${sets > 1 ? place.set : ""}`;
}

/** For a split circuit, what one conduit holds: "A, N", or "set 2" when it holds whole sets. Null for a circuit kept together. */
export function splitContents(circuit: Raw, conduitId: string): string | null {
  if (!isSplit(circuit)) return null;
  const sets = setCountOf(circuit);
  if (setsApart(circuit)) {
    const held = [...new Set(circuitPlaces(circuit).flatMap((place) => (place.conduitId === conduitId && place.set != null ? [place.set] : [])))];
    return `${held.length === 1 ? "set" : "sets"} ${held.join(", ")}`;
  }
  return [...new Set(circuitPlaces(circuit).filter((place) => place.conduitId === conduitId).map((place) => placeLabel(place, sets)))].join(", ");
}

/** "D1 A · D2 B · D3 C", or the one conduit of a circuit kept together. */
export function placesText(circuit: Raw): string {
  const places = circuitPlaces(circuit);
  const ids = [...new Set(places.map((place) => place.conduitId))];
  if (!isSplit(circuit)) return ids.join(", ");
  if (setsApart(circuit) && ids.length === setCountOf(circuit)) return `${ids.join(", ")} (one set each)`;
  return ids.map((id) => `${id} ${splitContents(circuit, id)}`).join(" · ");
}

/** Why a circuit may not be split the way it is. Empty when it is allowed, or not split. */
export function splitIssues(circuit: Raw, conduits: Raw[]): Issue[] {
  if (buried(circuit)) return [];
  const id = String(circuit.id ?? "");
  const places = circuitPlaces(circuit);
  const used = [...new Set(places.map((place) => place.conduitId))];
  if (used.length < 2) return [];
  if (isMulticore(circuit)) {
    return [{ code: "SPLIT_MULTICONDUCTOR", message: `Circuit ${id} is a ${String(circuit.construction)} cable. It cannot be split across conduits.`, path: id }];
  }
  const out: Issue[] = [];
  // A conduit with no metallic flag counts as metallic.
  const metallic = used.filter((conduitId) => conduits.find((item) => item.id === conduitId)?.metallic !== false);
  // Metallic conduit is allowed when each conduit holds complete sets, so its currents cancel.
  if (metallic.length > 0 && !setsApart(circuit)) {
    out.push({
      code: "SPLIT_METALLIC",
      message: `Circuit ${id} would be split with metallic conduit (${metallic.join(", ")}). A circuit's conductors can only be split across nonmetallic conduit [N29].`,
      path: id,
    });
  }
  const alone = used.filter((conduitId) => !places.some((place) => place.conduitId === conduitId && place.phase !== "N" && place.phase !== "ground"));
  if (alone.length > 0) {
    out.push({
      code: "SPLIT_NO_PHASE",
      message: `Conduit ${alone.join(", ")} would hold only the neutral or a ground of circuit ${id}. Each conduit it uses needs at least one of its phase conductors.`,
      path: id,
    });
  }
  return out;
}

/** The fields that put the cables where `places` says. Only what differs from the default is written. */
export function placesToFields(circuit: Raw, places: Place[]): Raw {
  const phases = places.filter((place) => place.phase !== "N" && place.phase !== "ground");
  const lead = (phases.find((place) => place.phase === "A" && place.set === 1) ?? phases[0]!).conduitId;
  const together = places.every((place) => place.conduitId === lead);
  const neutrals = places.filter((place) => place.phase === "N" && place.conduitId !== lead);
  const entry = (place: Place): Raw => ({ phase: place.phase, set: place.set, conduitId: place.conduitId });
  const out: Raw = {
    conduitId: lead,
    placements: together ? undefined : [...phases.map(entry), ...neutrals.map((place) => ({ kind: "neutral", ...entry(place) }))],
  };
  if (isRaw(circuit.neutral) && circuit.neutral.conduitId != null) {
    const { conduitId: _, ...neutral } = circuit.neutral;
    out.neutral = neutral;
  }
  const grounds = rawList(circuit.grounds);
  if (grounds.length > 0) {
    out.grounds = grounds.map((ground, i) => {
      const { conduitId: _, ...rest } = ground;
      const at = places.find((place) => place.ground === i)?.conduitId ?? lead;
      return at === lead ? rest : { ...rest, conduitId: at };
    });
  }
  return out;
}

/** The circuit with one cable in another conduit, or a sentence saying why there is no such cable. */
export function movedCable(circuit: Raw, cable: { phase: string; set?: number; groundEntry?: number }, conduitId: string): Raw | string {
  const id = String(circuit.id ?? "");
  if (isMulticore(circuit)) return `Circuit ${id} is a ${String(circuit.construction)} cable. It cannot be split across conduits.`;
  if (buried(circuit)) return `Circuit ${id} is buried without conduit. Move its cables by their own x, y and depth.`;
  const places = circuitPlaces(circuit);
  const ground = cable.phase === "ground" ? (cable.groundEntry ?? 1) - 1 : null;
  const at = places.findIndex((place) => place.phase === cable.phase && place.ground === ground && (ground != null || place.set === (cable.set ?? 1)));
  if (at < 0) return `Circuit ${id} has no ${ground != null ? `ground ${ground + 1}` : cable.phase === "N" ? "neutral" : `phase ${cable.phase}`}${ground == null && cable.set != null ? ` in set ${cable.set}` : ""}.`;
  const lead = places.find((place) => place.phase === "A" && place.set === 1) ?? places[0]!;
  const before = lead.conduitId;
  // A neutral or ground that was never placed keeps following phase A of set 1.
  const placed = (place: Place) => place.phase === "N"
    ? rawList(circuit.placements).some((item) => isNeutralPlace(item) && (readNumber(item.set) ?? 1) === place.set) || (isRaw(circuit.neutral) && text(circuit.neutral.conduitId) != null && circuit.neutral.conduitId !== before)
    : text(rawList(circuit.grounds)[place.ground ?? -1]?.conduitId) != null;
  const next = places.map((place, i) => {
    if (i === at) return { ...place, conduitId };
    const follows = places[at] === lead && (place.phase === "N" || place.phase === "ground") && !placed(place);
    return follows ? { ...place, conduitId } : place;
  });
  return { ...circuit, ...placesToFields(circuit, next) };
}
