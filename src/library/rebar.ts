// SPDX-License-Identifier: GPL-3.0-only
/**
 * Nominal bar diameters used for the drawn rebar cage.
 * These are the published ASTM A615 / A706 nominal diameters, in inches.
 * Rebar is drawn only and never enters the calculation.
 */

export const BAR_DIAMETER_IN: Record<string, number> = {
  "#3": 0.375,
  "#4": 0.5,
  "#5": 0.625,
  "#6": 0.75,
  "#7": 0.875,
  "#8": 1,
  "#9": 1.128,
  "#10": 1.27,
  "#11": 1.41,
};

export const BAR_SIZES = Object.keys(BAR_DIAMETER_IN);

export function barDiameterIn(size: string): number | null {
  const key = size.trim().startsWith("#") ? size.trim() : `#${size.trim()}`;
  return BAR_DIAMETER_IN[key] ?? null;
}

export function normalizeBarSize(size: string): string {
  const trimmed = size.trim();
  return trimmed.startsWith("#") ? trimmed : `#${trimmed}`;
}
