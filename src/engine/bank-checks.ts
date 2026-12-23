// SPDX-License-Identifier: GPL-3.0-only
/**
 * Geometry checks for one bank, including the Reinforced variant and
 * drawing-only items. Core spec section 9.
 */

import { geometryIssues } from "./geometry.ts";
import {
  deriveReinforced,
  drawingItemIssues,
  readBareGrounds,
  readReinforced,
  reinforcedIssues,
} from "./reinforced.ts";
import type { Issue } from "./types.ts";
import { bankLayout, isRaw, rawBanks, unitsOf } from "../schema/layout.ts";

export function bankChecks(root: unknown, bankId: string): { errors: Issue[]; warnings: Issue[] } {
  const layout = bankLayout(root, bankId);
  if (!layout) return { errors: [], warnings: [] };
  const basic = geometryIssues({ envelope: layout.envelope, conduits: layout.conduits });
  const found = rawBanks(root).find((item) => item.id === layout.id);
  const units = unitsOf(root);
  const raw = found?.bank ?? {};
  const settings = isRaw(raw) ? readReinforced(raw, units, layout.envelope?.topDepthM ?? null) : null;
  const grounds = isRaw(raw) ? readBareGrounds(raw, units) : [];

  if (!settings) {
    const items = drawingItemIssues({
      envelope: layout.envelope,
      conduits: layout.conduits,
      bars: [],
      grounds,
    });
    return { errors: [...basic.errors, ...items.errors], warnings: [...basic.warnings, ...items.warnings] };
  }

  const derived = deriveReinforced(layout.conduits, settings);
  if (!derived) {
    return {
      errors: basic.errors,
      warnings: [...basic.warnings, { code: "REINFORCED", message: "Add a conduit before the Reinforced envelope can be built.", path: layout.id }],
    };
  }
  const cage = reinforcedIssues({ settings, derived });
  const items = drawingItemIssues({
    envelope: derived.envelope,
    conduits: derived.conduits,
    bars: derived.bars,
    grounds: grounds.map((ground) => ({ ...ground, xM: ground.xM + derived.shiftXM, yM: ground.yM + derived.shiftYM })),
  });
  return {
    errors: [...basic.errors, ...cage.errors, ...items.errors],
    warnings: [...basic.warnings, ...cage.warnings, ...items.warnings],
  };
}
