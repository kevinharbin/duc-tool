// SPDX-License-Identifier: GPL-3.0-only
/**
 * Geometry and split-phase checks for one bank, including the Reinforced variant and
 * drawing-only items. Core spec section 9.
 */

import { geometryIssues, outsideConcrete } from "./geometry.ts";
import {
  deriveReinforced,
  drawingItemIssues,
  readBareGrounds,
  readReinforced,
  reinforcedInputIssues,
  reinforcedIssues,
} from "./reinforced.ts";
import type { Issue } from "./types.ts";
import { bankLayout, isRaw, rawBanks, rawList, unitsOf } from "../schema/layout.ts";
import { splitIssues } from "../schema/split.ts";

export function bankChecks(root: unknown, bankId: string): { errors: Issue[]; warnings: Issue[] } {
  const layout = bankLayout(root, bankId);
  if (!layout) return { errors: [], warnings: [] };
  const found = rawBanks(root).find((item) => item.id === layout.id);
  const units = unitsOf(root);
  const raw = found?.bank ?? {};
  const geometry = geometryIssues({ envelope: layout.noConcrete ? null : layout.envelope, conduits: layout.conduits });
  const basic = { ...geometry, errors: [...geometry.errors, ...rawList(raw.circuits).flatMap((circuit) => splitIssues(circuit, rawList(raw.conduits)))] };
  const settings = isRaw(raw) ? readReinforced(raw, units, layout.envelope?.topDepthM ?? null) : null;
  const unusable = isRaw(raw) ? reinforcedInputIssues(raw, units, found?.path ?? layout.id) : [];
  const grounds = isRaw(raw) ? readBareGrounds(raw, units) : [];

  const basicItems = drawingItemIssues({
    envelope: layout.envelope,
    conduits: layout.conduits,
    bars: [],
    grounds,
  });

  if (!settings || layout.noConcrete) {
    return { errors: [...basic.errors, ...basicItems.errors], warnings: [...basic.warnings, ...basicItems.warnings] };
  }

  const derived = deriveReinforced(layout.conduits.filter((conduit) => !outsideConcrete(layout.envelope, conduit)), settings);
  if (!derived) {
    return {
      errors: [...basic.errors, ...basicItems.errors, ...unusable],
      warnings: [...basic.warnings, ...basicItems.warnings, { code: "REINFORCED", message: "Add a conduit before the Reinforced envelope can be built.", path: layout.id }],
    };
  }
  const cage = reinforcedIssues({ settings, derived });
  const reinforcedItems = drawingItemIssues({
    envelope: derived.envelope,
    conduits: derived.conduits,
    bars: derived.bars,
    grounds: grounds.map((ground) => ({ ...ground, xM: ground.xM + derived.shiftXM, yM: ground.yM + derived.shiftYM })),
  });
  return {
    errors: uniqueIssues([...basic.errors, ...unusable, ...basicItems.errors, ...cage.errors, ...reinforcedItems.errors]),
    warnings: uniqueIssues([...basic.warnings, ...basicItems.warnings, ...cage.warnings, ...reinforcedItems.warnings]),
  };
}

function uniqueIssues(issues: Issue[]): Issue[] {
  const seen = new Set<string>();
  return issues.filter((issue) => {
    const key = `${issue.code}|${issue.path}|${issue.message}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
