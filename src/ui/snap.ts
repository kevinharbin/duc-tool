// SPDX-License-Identifier: GPL-3.0-only
/**
 * Snapping while a conduit is placed or dragged. Core spec section 9: to the
 * grid (½ in or 10 mm), to another conduit's centre line, or to a set edge gap.
 * Lengths are metres.
 */

import { M_PER_IN } from "../engine/units.ts";

export interface SnapConduit {
  id: string;
  xM: number;
  yM: number;
  outerDiameterM: number;
}

export interface SnapOptions {
  gridM: number;
  gapM: number;
  /** How close the pointer must be for a centre or gap to win over the grid. */
  reachM: number;
}

export function defaultSnap(units: "us" | "si"): SnapOptions {
  return units === "us"
    ? { gridM: 0.5 * M_PER_IN, gapM: 2 * M_PER_IN, reachM: 0.4 * M_PER_IN }
    : { gridM: 0.01, gapM: 0.05, reachM: 0.008 };
}

export interface Snapped {
  xM: number;
  yM: number;
  by: "grid" | "centre" | "gap";
}

export function snapConduit(at: { xM: number; yM: number }, outerDiameterM: number, others: readonly SnapConduit[], options: SnapOptions): Snapped {
  const { reachM, gridM, gapM } = options;
  const near = (value: number, targets: number[]) =>
    targets.filter((target) => Math.abs(target - value) <= reachM).sort((a, b) => Math.abs(a - value) - Math.abs(b - value))[0];
  const grid = (value: number) => Math.round(value / gridM) * gridM;

  const lineX = near(at.xM, others.map((item) => item.xM));
  const lineY = near(at.yM, others.map((item) => item.yM));
  let xM = lineX ?? grid(at.xM);
  let yM = lineY ?? grid(at.yM);
  let by: Snapped["by"] = lineX != null || lineY != null ? "centre" : "grid";

  // The nearest neighbour sets the gap, along the line to it or square to it when a centre line already holds.
  const neighbour = others
    .map((item) => ({ item, centres: gapM + (item.outerDiameterM + outerDiameterM) / 2 }))
    .map((entry) => ({ ...entry, off: Math.abs(Math.hypot(at.xM - entry.item.xM, at.yM - entry.item.yM) - entry.centres) }))
    .sort((a, b) => a.off - b.off)[0];
  if (neighbour && neighbour.off <= reachM) {
    const { item, centres } = neighbour;
    if (lineY === item.yM && lineX == null) {
      xM = item.xM + Math.sign(at.xM - item.xM || 1) * centres;
      by = "gap";
    } else if (lineX === item.xM && lineY == null) {
      yM = item.yM + Math.sign(at.yM - item.yM || 1) * centres;
      by = "gap";
    } else if (lineX == null && lineY == null) {
      const angle = Math.atan2(at.yM - item.yM, at.xM - item.xM);
      xM = item.xM + centres * Math.cos(angle);
      yM = item.yM + centres * Math.sin(angle);
      by = "gap";
    }
  }
  return { xM, yM, by };
}
