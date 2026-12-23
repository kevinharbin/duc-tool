// SPDX-License-Identifier: GPL-3.0-only
/**
 * Where round cables lie in a round duct. Core spec section 9.
 * The drawing and the shield calculation both use these positions, so the
 * cables are calculated where they are drawn.
 *
 * Coordinates are relative to the duct centre, x right and y down, in the
 * unit of the diameters given. This is a resting layout, not a pull or a
 * fill check.
 */

export interface PackItem {
  id: string;
  diameter: number;
}

export interface PackedItem {
  id: string;
  x: number;
  y: number;
  r: number;
}

export interface PackResult {
  items: PackedItem[];
  /** Ids that did not fit. They are not drawn and have no position. */
  unplaced: string[];
}

/** Core spec section 9: three equal cables are cradled when the duct is at least this many cable diameters across. */
export const CRADLE_RATIO = 2.5;

const EPS = 1e-9;

/** Three equal touching cables on the duct wall, the second at the bottom. Null when the outer pair would overlap. */
export function cradleOfThree(bore: number, diameter: number): { x: number; y: number }[] | null {
  const ratio = diameter / (bore - diameter);
  if (!(ratio > 0 && ratio * ratio < 0.75)) return null;
  const radius = (bore - diameter) / 2;
  const step = 2 * Math.asin(ratio);
  return [-step, 0, step].map((angle) => ({ x: radius * Math.sin(angle), y: radius * Math.cos(angle) }));
}

/** Three equal touching cables with two on the wall and one on top. Null when they do not fit. */
export function triangleOfThree(bore: number, diameter: number): { x: number; y: number }[] | null {
  const reach = (bore - diameter) / 2;
  const half = diameter / 2;
  if (reach < half) return null;
  const y = Math.sqrt(reach * reach - half * half);
  const top = y - (diameter * Math.sqrt(3)) / 2;
  if (Math.abs(top) > reach * (1 + EPS)) return null;
  return [{ x: -half, y }, { x: 0, y: top }, { x: half, y }];
}

/**
 * Three equal cables follow the arrangement, or the cradle ratio when none is
 * given. Anything else is placed one at a time, largest first, each at the
 * lowest free spot touching the wall or its neighbours.
 */
export function packDuct(bore: number, cables: readonly PackItem[], arrangement?: "equilateral" | "cradled" | "flat" | null): PackResult {
  if (cables.length === 3 && cables.every((item) => Math.abs(item.diameter - cables[0]!.diameter) <= 1e-6 * cables[0]!.diameter)) {
    const d = cables[0]!.diameter;
    const cradled = arrangement === "cradled" || arrangement === "flat" || (arrangement == null && bore / d >= CRADLE_RATIO);
    const spots = (cradled ? cradleOfThree(bore, d) : null) ?? triangleOfThree(bore, d);
    if (spots) return { items: cables.map((item, i) => ({ id: item.id, ...spots[i]!, r: d / 2 })), unplaced: [] };
  }
  const order = cables.map((item, index) => ({ item, index })).sort((a, b) => b.item.diameter - a.item.diameter || a.index - b.index);
  const items: PackedItem[] = [];
  const unplaced: string[] = [];
  for (const { item } of order) {
    const r = item.diameter / 2;
    const spot = lowestSpot(bore / 2, r, items);
    if (spot) items.push({ id: item.id, ...spot, r });
    else unplaced.push(item.id);
  }
  return { items, unplaced };
}

function lowestSpot(bore: number, r: number, placed: readonly PackedItem[]): { x: number; y: number } | null {
  const reach = bore - r;
  if (!(r > 0) || reach < -EPS * bore) return null;
  const spots: { x: number; y: number }[] = [{ x: 0, y: Math.max(0, reach) }];
  placed.forEach((a, i) => {
    spots.push(...crossings({ x: 0, y: 0 }, reach, a, a.r + r));
    for (const b of placed.slice(i + 1)) spots.push(...crossings(a, a.r + r, b, b.r + r));
  });
  const slack = 1e-7 * bore;
  const free = spots.filter((spot) =>
    Math.hypot(spot.x, spot.y) <= reach + slack
    && placed.every((other) => Math.hypot(spot.x - other.x, spot.y - other.y) >= other.r + r - slack));
  // Lowest first. On a tie the left spot wins, so the layout is the same on every run.
  free.sort((a, b) => (Math.abs(a.y - b.y) > slack ? b.y - a.y : a.x - b.x));
  return free[0] ?? null;
}

function crossings(a: { x: number; y: number }, ra: number, b: { x: number; y: number }, rb: number): { x: number; y: number }[] {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const d = Math.hypot(dx, dy);
  if (!(d > 0) || d > ra + rb || d < Math.abs(ra - rb)) return [];
  const along = (ra * ra - rb * rb + d * d) / (2 * d);
  const off = Math.sqrt(Math.max(0, ra * ra - along * along));
  const mx = a.x + (along * dx) / d;
  const my = a.y + (along * dy) / d;
  return [{ x: mx - (off * dy) / d, y: my + (off * dx) / d }, { x: mx + (off * dy) / d, y: my - (off * dx) / d }];
}
