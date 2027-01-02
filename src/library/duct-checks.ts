// SPDX-License-Identifier: GPL-3.0-only
/**
 * Conduit fill [N11] and jam ratio [N12]. Core spec section 5.
 * Both warn and never block. A multiconductor cable counts as one cable. Grounds and
 * neutrals count.
 */

import { geometryIssues } from "../engine/geometry.ts";
import type { Issue } from "../engine/types.ts";
import { M_PER_IN } from "../engine/units.ts";
import type { BankLayout, LayoutConduit } from "../schema/layout.ts";
import { BUILTIN_VALUES, type StandardsValues } from "../standards/values.ts";
import { CONDUIT_TYPES, findConduitType, sizeText, type ConduitType } from "./conduits.ts";

export interface DuctCheck {
  conduitId: string;
  cableCount: number;
  fillPercent: number;
  /** Null when the conduit is empty or a cable has no diameter yet. */
  fillLimitPercent: number | null;
  fillOver: boolean;
  /** Conduit inside diameter over cable diameter. Null unless it holds three cables of equal diameter and any others are small. */
  jamRatio: number | null;
  jamInBand: boolean;
  /** Next larger built-in size of the same material that clears both checks. */
  suggestedSize: { typeId: string; label: string; touches: string[] } | null;
  /** Why there is no suggested size, or null when there is one. */
  suggestedSizeReason: string | null;
  messages: string[];
}

const EPS = 1e-9;
/** Diameters closer than half a mil are the same cable size. */
const SAME_DIAMETER_M = 0.0005 * M_PER_IN;
/**
 * A cable under this share of the diameter of three equal ones, such as a
 * ground, does not stop the jam check. Kevin Harbin's choice, 2026-12-31. [N12]
 * gives no size for the fourth cable.
 */
const SMALL_CABLE_SHARE = 0.5;

function limitFor(count: number, N11: StandardsValues["N11"]): number | null {
  return count < 1 ? null : count === 1 ? N11.one : count === 2 ? N11.two : N11.more;
}

function measure(diameters: number[], innerDiameterM: number, { N11, N12 }: StandardsValues) {
  const fillPercent = (100 * diameters.reduce((sum, d) => sum + d * d, 0)) / innerDiameterM ** 2;
  const limit = limitFor(diameters.length, N11);
  const [a = 0, b = 0, c = 0, next = 0] = [...diameters].sort((x, y) => y - x);
  const equal = (a + b + c) / 3;
  const jams = c > 0 && a - c < SAME_DIAMETER_M && next < SMALL_CABLE_SHARE * equal - EPS;
  const jamRatio = jams ? innerDiameterM / equal : null;
  return {
    fillPercent,
    limit,
    fillOver: limit != null && fillPercent > limit + EPS,
    jamRatio,
    jamInBand: jamRatio != null && jamRatio >= N12.low - EPS && jamRatio <= N12.high + EPS,
  };
}

/** `values` are the project's N# values, which a standards dataset can replace. */
export function ductChecks(layout: BankLayout, values: StandardsValues = BUILTIN_VALUES): DuctCheck[] {
  return layout.conduits.filter((conduit) => !conduit.buried).map((conduit) => check(layout, conduit, values));
}

function check(layout: BankLayout, conduit: LayoutConduit, values: StandardsValues): DuctCheck {
  const diameters = conduit.cables.map((cable) => cable.diameterM);
  const found = measure(diameters, conduit.innerDiameterM, values);
  const complete = conduit.uncounted === 0;
  const fillOver = complete && found.fillOver;
  const jamInBand = complete && found.jamInBand;
  const messages: string[] = [];
  if (fillOver) messages.push(`Conduit ${conduit.id}: fill is ${found.fillPercent.toFixed(2)}%, over the ${found.limit}% limit for ${diameters.length === 1 ? "1 cable" : `${diameters.length} cables`} [N11].`);
  if (jamInBand) messages.push(`Conduit ${conduit.id}: jam ratio is ${found.jamRatio!.toFixed(2)}, inside the ${values.N12.low} to ${values.N12.high} band [N12]. Three equal cables can jam in a bend${diameters.length > 3 ? ", even with a smaller cable beside them" : ""}.`);
  const failed = fillOver || jamInBand;
  const suggestion = failed ? suggest(layout, conduit, diameters, values) : { size: null, reason: complete ? "Both checks are clear." : "A cable has no diameter yet, so the conduit is not checked." };
  return {
    conduitId: conduit.id,
    cableCount: diameters.length + conduit.uncounted,
    fillPercent: found.fillPercent,
    fillLimitPercent: complete ? found.limit : null,
    fillOver,
    jamRatio: complete ? found.jamRatio : null,
    jamInBand,
    suggestedSize: suggestion.size,
    suggestedSizeReason: suggestion.reason,
    messages,
  };
}

/** One trade size of a conduit material with a given set of cables in it. */
export interface SizeFit {
  type: ConduitType;
  fillPercent: number;
  limitPercent: number;
  jamRatio: number | null;
  /** Clears both the fill limit and the jam band. */
  fits: boolean;
}

/** Every built-in size of the material with these cables in it, smallest first. Empty without cables. */
export function sizeFits(material: string, diametersM: number[], values: StandardsValues = BUILTIN_VALUES): SizeFit[] {
  if (diametersM.length === 0) return [];
  return CONDUIT_TYPES.filter((type) => type.material === material).map((type) => {
    const at = measure(diametersM, innerM(type), values);
    return { type, fillPercent: at.fillPercent, limitPercent: at.limit!, jamRatio: at.jamRatio, fits: !at.fillOver && !at.jamInBand };
  });
}

/**
 * Diameters in the conduit once a circuit has this cable: a circuit already
 * there, or a new one of 1 phase to neutral, 2 or 3 phases. Null when another
 * cable has no diameter yet.
 */
export function diametersWith(conduit: LayoutConduit, cable: { diameterM: number; cores: number }, circuitId: string | null, phases = 3): number[] | null {
  if (conduit.uncounted > 0) return null;
  const own = conduit.cables.filter((item) => circuitId != null && item.circuitId === circuitId && item.kind !== "ground");
  const others = conduit.cables.filter((item) => !own.includes(item)).map((item) => item.diameterM);
  if (cable.cores > 1) return [...others, cable.diameterM];
  const phase = own.filter((item) => item.kind === "phase");
  // A neutral of its own size keeps it.
  const neutrals = own.filter((item) => item.kind === "neutral").map((item) => (Math.abs(item.diameterM - (phase[0]?.diameterM ?? 0)) < SAME_DIAMETER_M ? cable.diameterM : item.diameterM));
  const count = phase.length || (circuitId != null ? 3 : phases === 1 ? 2 : phases);
  return [...others, ...neutrals, ...Array.from({ length: count }, () => cable.diameterM)];
}

/** Geometry errors that a new size of this conduit would cause. */
export function sizeTouches(layout: BankLayout, conduitId: string, type: ConduitType): string[] {
  const envelope = layout.noConcrete ? null : layout.envelope;
  const bigger = layout.conduits.map((item) => (item.id === conduitId ? { ...item, outerDiameterM: type.odIn * M_PER_IN } : item));
  const before = new Set(geometryIssues({ envelope, conduits: layout.conduits }).errors.map((issue) => issue.message));
  return geometryIssues({ envelope, conduits: bigger }).errors.map((issue) => issue.message).filter((message) => !before.has(message));
}

function suggest(layout: BankLayout, conduit: LayoutConduit, diameters: number[], values: StandardsValues): { size: DuctCheck["suggestedSize"]; reason: string | null } {
  const current = findConduitType(conduit.typeId ?? "");
  if (!current && conduit.typeId) return { size: null, reason: "This conduit is a project type, so no trade size is suggested." };
  if (!current) return { size: null, reason: "This conduit has an entered size, so no trade size is suggested." };
  const next = CONDUIT_TYPES.find((type) => {
    if (type.material !== current.material || type.odIn <= current.odIn) return false;
    const at = measure(diameters, innerM(type), values);
    return !at.fillOver && !at.jamInBand;
  });
  if (!next) return { size: null, reason: `No larger ${current.materialLabel} size clears both checks.` };
  return {
    size: {
      typeId: next.id,
      label: `${sizeText(next)} ${next.materialLabel}`,
      touches: sizeTouches(layout, conduit.id, next),
    },
    reason: null,
  };
}

function innerM(type: ConduitType): number {
  return Number((type.odIn - 2 * type.wallIn).toFixed(4)) * M_PER_IN;
}

export function ductCheckWarnings(checks: DuctCheck[]): Issue[] {
  return checks.flatMap((item) => item.messages.map((message) => ({
    code: message.includes("[N12]") ? "CONDUIT_JAM" : "CONDUIT_FILL",
    message: `${message} ${item.suggestedSize ? `${item.suggestedSize.label} clears both checks.` : item.suggestedSizeReason}`,
    path: item.conduitId,
  })));
}
