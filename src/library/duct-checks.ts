// SPDX-License-Identifier: GPL-3.0-only
/**
 * Conduit fill [N11] and jam ratio [N12]. Core spec section 5.
 * Both warn and never block. A 3/C cable counts as one cable. Grounds and
 * neutrals count.
 */

import { geometryIssues } from "../engine/geometry.ts";
import type { Issue } from "../engine/types.ts";
import { M_PER_IN } from "../engine/units.ts";
import type { BankLayout, LayoutConduit } from "../schema/layout.ts";
import { fillLimitPercent, JAM_BAND } from "../standards/nec2026.ts";
import { CONDUIT_TYPES, findConduitType, type ConduitType } from "./conduits.ts";

export interface DuctCheck {
  conduitId: string;
  cableCount: number;
  fillPercent: number;
  /** Null when the conduit is empty or a cable has no diameter yet. */
  fillLimitPercent: number | null;
  fillOver: boolean;
  /** Conduit inside diameter over cable diameter. Null unless it holds exactly three cables of equal diameter. */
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

function measure(diameters: number[], innerDiameterM: number) {
  const fillPercent = (100 * diameters.reduce((sum, d) => sum + d * d, 0)) / innerDiameterM ** 2;
  const limit = fillLimitPercent(diameters.length);
  const equal = diameters.length === 3 && Math.max(...diameters) - Math.min(...diameters) < SAME_DIAMETER_M;
  const jamRatio = equal ? innerDiameterM / (diameters.reduce((sum, d) => sum + d, 0) / 3) : null;
  return {
    fillPercent,
    limit,
    fillOver: limit != null && fillPercent > limit + EPS,
    jamRatio,
    jamInBand: jamRatio != null && jamRatio >= JAM_BAND.low - EPS && jamRatio <= JAM_BAND.high + EPS,
  };
}

export function ductChecks(layout: BankLayout): DuctCheck[] {
  return layout.conduits.map((conduit) => check(layout, conduit));
}

function check(layout: BankLayout, conduit: LayoutConduit): DuctCheck {
  const diameters = conduit.cables.map((cable) => cable.diameterM);
  const found = measure(diameters, conduit.innerDiameterM);
  const complete = conduit.uncounted === 0;
  const fillOver = complete && found.fillOver;
  const jamInBand = complete && found.jamInBand;
  const messages: string[] = [];
  if (fillOver) messages.push(`Conduit ${conduit.id}: fill is ${found.fillPercent.toFixed(2)}%, over the ${found.limit}% limit for ${diameters.length === 1 ? "1 cable" : `${diameters.length} cables`} [N11].`);
  if (jamInBand) messages.push(`Conduit ${conduit.id}: jam ratio is ${found.jamRatio!.toFixed(2)}, inside the ${JAM_BAND.low} to ${JAM_BAND.high} band [N12]. Three equal cables can jam in a bend.`);
  const failed = fillOver || jamInBand;
  const suggestion = failed ? suggest(layout, conduit, diameters) : { size: null, reason: complete ? "Both checks are clear." : "A cable has no diameter yet, so the conduit is not checked." };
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

function suggest(layout: BankLayout, conduit: LayoutConduit, diameters: number[]): { size: DuctCheck["suggestedSize"]; reason: string | null } {
  const current = findConduitType(conduit.typeId ?? "");
  if (!current && conduit.typeId) return { size: null, reason: "This conduit is a project type, so no trade size is suggested." };
  if (!current) return { size: null, reason: "This conduit has an entered size, so no trade size is suggested." };
  const next = CONDUIT_TYPES.find((type) => {
    if (type.material !== current.material || type.odIn <= current.odIn) return false;
    const at = measure(diameters, innerM(type));
    return !at.fillOver && !at.jamInBand;
  });
  if (!next) return { size: null, reason: `No larger ${current.materialLabel} size clears both checks.` };
  const bigger = layout.conduits.map((item) => (item.id === conduit.id ? { ...item, outerDiameterM: next.odIn * M_PER_IN } : item));
  const geometry = geometryIssues({ envelope: layout.envelope, conduits: bigger });
  const before = new Set(geometryIssues({ envelope: layout.envelope, conduits: layout.conduits }).errors.map((issue) => issue.message));
  return {
    size: {
      typeId: next.id,
      label: `${next.tradeSize} in ${next.materialLabel}`,
      touches: geometry.errors.map((issue) => issue.message).filter((message) => !before.has(message)),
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
