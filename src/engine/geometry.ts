// SPDX-License-Identifier: GPL-3.0-only
/**
 * Geometry checks on one bank. Core spec section 9.
 * Overlapping conduits, and a conduit crossing the concrete face, block a run.
 * Thin cover and small gaps warn and never block. Lengths are meters.
 */

import type { Issue } from "./types.ts";
import { IN_PER_M, M_PER_IN } from "./units.ts";

export interface GeometryConduit {
  id: string;
  xM: number;
  yM: number;
  outerDiameterM: number;
}

export interface GeometryInput {
  envelope: { widthM: number; heightM: number } | null;
  conduits: readonly GeometryConduit[];
}

/** Default minimum cover, conduit outside to concrete face. Core spec section 9. */
export const COVER_MIN_IN = { top: 3, bottom: 3, left: 2, right: 2 } as const;
/** A smaller edge-to-edge gap warns. Core spec section 9. */
export const GAP_MIN_IN = 1;

export type Face = keyof typeof COVER_MIN_IN;

/** Touching conduits, and a cover typed as exactly the minimum, are not faults. */
export const TOLERANCE_M = 1e-6;

export interface Cover {
  face: Face;
  conduitId: string;
  coverM: number;
}

type Place = "inside" | "outside" | "crossing";

function placeOf(envelope: { widthM: number; heightM: number }, conduit: GeometryConduit): Place {
  const r = conduit.outerDiameterM / 2;
  const { xM: x, yM: y } = conduit;
  const inside = x - r >= -TOLERANCE_M && y - r >= -TOLERANCE_M && x + r <= envelope.widthM + TOLERANCE_M && y + r <= envelope.heightM + TOLERANCE_M;
  if (inside) return "inside";
  const nearestX = Math.min(Math.max(x, 0), envelope.widthM);
  const nearestY = Math.min(Math.max(y, 0), envelope.heightM);
  const centerInside = nearestX === x && nearestY === y;
  if (!centerInside && Math.hypot(x - nearestX, y - nearestY) >= r - TOLERANCE_M) return "outside";
  return "crossing";
}

/** True for a conduit wholly in the earth beside, above or below the concrete. */
export function outsideConcrete(envelope: { widthM: number; heightM: number } | null, conduit: GeometryConduit): boolean {
  return envelope != null && placeOf(envelope, conduit) === "outside";
}

/** Cover from the nearest conduit inside the concrete to each face. Empty when there is no envelope or no conduit inside. */
export function concreteCover(input: GeometryInput): Cover[] {
  const envelope = input.envelope;
  if (!envelope) return [];
  const inside = input.conduits.filter((conduit) => placeOf(envelope, conduit) === "inside");
  if (inside.length === 0) return [];
  const measure: Record<Face, (c: GeometryConduit) => number> = {
    top: (c) => c.yM - c.outerDiameterM / 2,
    bottom: (c) => envelope.heightM - c.yM - c.outerDiameterM / 2,
    left: (c) => c.xM - c.outerDiameterM / 2,
    right: (c) => envelope.widthM - c.xM - c.outerDiameterM / 2,
  };
  return (Object.keys(measure) as Face[]).map((face) => {
    const nearest = inside.reduce((best, item) => (measure[face](item) < measure[face](best) ? item : best));
    return { face, conduitId: nearest.id, coverM: measure[face](nearest) };
  });
}

export function edgeGapM(a: GeometryConduit, b: GeometryConduit): number {
  return Math.hypot(a.xM - b.xM, a.yM - b.yM) - (a.outerDiameterM + b.outerDiameterM) / 2;
}

export function geometryIssues(input: GeometryInput): { errors: Issue[]; warnings: Issue[] } {
  const errors: Issue[] = [];
  const warnings: Issue[] = [];
  const { conduits, envelope } = input;
  conduits.forEach((a, i) => {
    for (const b of conduits.slice(i + 1)) {
      const gap = edgeGapM(a, b);
      if (gap < -TOLERANCE_M) {
        errors.push({ code: "CONDUIT_OVERLAP", message: `Conduits ${a.id} and ${b.id} overlap by ${inches(-gap)}.`, path: a.id });
      } else if (gap < GAP_MIN_IN * M_PER_IN - TOLERANCE_M) {
        warnings.push({ code: "CONDUIT_GAP", message: `The gap between conduits ${a.id} and ${b.id} is ${inches(gap)}, under ${GAP_MIN_IN} in.`, path: a.id });
      }
    }
    if (!envelope) return;
    const place = placeOf(envelope, a);
    if (place === "crossing") {
      errors.push({ code: "CONDUIT_CROSSES_CONCRETE", message: `Conduit ${a.id} crosses the concrete edge. Move it fully inside or fully outside.`, path: a.id });
    } else if (place === "outside") {
      warnings.push({ code: "CONDUIT_OUTSIDE_CONCRETE", message: `Conduit ${a.id} is outside the concrete. It is calculated as laid in the earth.`, path: a.id });
    }
  });
  for (const cover of concreteCover(input)) {
    const minimum = COVER_MIN_IN[cover.face];
    if (cover.coverM < minimum * M_PER_IN - TOLERANCE_M) {
      warnings.push({
        code: "COVER",
        message: `Concrete cover at the ${cover.face} is ${inches(cover.coverM)} at conduit ${cover.conduitId}, under the ${minimum} in default.`,
        path: cover.conduitId,
      });
    }
  }
  return { errors, warnings };
}

export function inches(meters: number): string {
  return `${(meters * IN_PER_M).toFixed(3)} in`;
}

/** Edges of a group of conduits, meters. */
export function conduitExtent(conduits: readonly GeometryConduit[]): { left: number; right: number; top: number; bottom: number } {
  return {
    left: Math.min(...conduits.map((c) => c.xM - c.outerDiameterM / 2)),
    right: Math.max(...conduits.map((c) => c.xM + c.outerDiameterM / 2)),
    top: Math.min(...conduits.map((c) => c.yM - c.outerDiameterM / 2)),
    bottom: Math.max(...conduits.map((c) => c.yM + c.outerDiameterM / 2)),
  };
}

/** Positions are written to 0.0001 in, so a group this close to the middle is centered. */
export const CENTERED_M = 0.001 * M_PER_IN;

/** How far a group of conduits has to move to stand in the middle of the envelope. */
export function centerShift(envelope: { widthM: number; heightM: number }, conduits: readonly GeometryConduit[]): { dxM: number; dyM: number } {
  const { left, right, top, bottom } = conduitExtent(conduits);
  return { dxM: (envelope.widthM - left - right) / 2, dyM: (envelope.heightM - top - bottom) / 2 };
}
