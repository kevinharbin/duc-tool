// SPDX-License-Identifier: GPL-3.0-only
/**
 * Reinforced (road crossing) geometry and drawing-only items.
 * Core spec sections 3 and 9.
 *
 * The reinforced envelope is derived from the outermost conduit ODs.
 * Rebar, bare grounds, warning tape and drawing notes are drawn only
 * and never enter the heat calculation.
 */

import { barDiameterIn, normalizeBarSize } from "../library/rebar.ts";
import { readLength } from "../schema/parse.ts";
import { outsideConcrete } from "./geometry.ts";
import type { Issue, NormalizedBank } from "./types.ts";
import { IN_PER_M, M_PER_IN } from "./units.ts";

export const REINFORCED_DEFAULTS = {
  barSize: "#5",
  spacingIn: 12,
  clearIn: 1.5,
  coverIn: 3,
  minClearIn: 1.5,
  minCoverIn: 3,
  minTopDepthIn: 36,
  extent: "continuous full length of crossing plus 6 ft past each end",
} as const;

export const WARNING_TAPE_DEFAULT_IN = 6;
/** Longitudinal bars stay at least this far apart, and at least two bar diameters. */
export const MIN_BAR_SPACING_IN = 2;
export const BARE_GROUND_DEFAULT = { size: "4/0 AWG", material: "Cu" as const, bare: true };

/** Spec inch defaults written in the project unit system. */
export function specLength(inches: number, units: "us" | "si"): string {
  return units === "us" ? `${inches} in` : `${Number((inches * 25.4).toFixed(3))} mm`;
}

export function minBarSpacingM(barDiameterM: number): number {
  return Math.max(MIN_BAR_SPACING_IN * M_PER_IN, 2 * barDiameterM);
}

const TOLERANCE_M = 1e-6;

type Raw = Record<string, unknown>;

function isRaw(value: unknown): value is Raw {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function rawList(value: unknown): Raw[] {
  return Array.isArray(value) ? value.filter(isRaw) : [];
}

export interface ReinforcedSettings {
  enabled: boolean;
  barSize: string;
  barDiameterM: number;
  spacingM: number;
  clearM: number;
  coverM: number;
  topDepthM: number;
  extent: string;
  minClearM: number;
  minCoverM: number;
  minTopDepthM: number;
}

export interface LayoutBar {
  id: string;
  xM: number;
  yM: number;
  diameterM: number;
}

export interface LayoutBareGround {
  index: number;
  id: string;
  xM: number;
  yM: number;
  diameterM: number;
  size: string;
  material: string;
}

export interface ConduitPlace {
  id: string;
  xM: number;
  yM: number;
  outerDiameterM: number;
}

export interface EnvelopeBox {
  widthM: number;
  heightM: number;
  topDepthM: number;
}

export interface DerivedReinforced {
  envelope: EnvelopeBox;
  /** Added to Basic x and y to place a point in the reinforced envelope. */
  shiftXM: number;
  shiftYM: number;
  edgeM: number;
  bars: LayoutBar[];
  /** Bar-centre rectangle, reinforced coordinates. */
  cage: { x0M: number; y0M: number; x1M: number; y1M: number };
  conduits: ConduitPlace[];
}

export function edgeDistanceM(settings: Pick<ReinforcedSettings, "clearM" | "barDiameterM" | "coverM">): number {
  return settings.clearM + settings.barDiameterM + settings.coverM;
}

export function readReinforced(bank: Raw, units: "us" | "si", basicTopDepthM: number | null): ReinforcedSettings | null {
  if (!isRaw(bank.reinforced) || bank.reinforced.enabled !== true) return null;
  const raw = bank.reinforced;
  const barSize = typeof raw.barSize === "string" && raw.barSize.trim() ? normalizeBarSize(raw.barSize) : REINFORCED_DEFAULTS.barSize;
  const givenDiameter = readLength(raw.barDiameter, units);
  const named = barDiameterIn(barSize);
  const barDiameterM = givenDiameter ?? (named != null ? named * M_PER_IN : 0.625 * M_PER_IN);
  const spacingM = readLength(raw.spacing, units) ?? REINFORCED_DEFAULTS.spacingIn * M_PER_IN;
  const clearM = readLength(raw.clear, units) ?? REINFORCED_DEFAULTS.clearIn * M_PER_IN;
  const coverM = readLength(raw.cover, units) ?? REINFORCED_DEFAULTS.coverIn * M_PER_IN;
  const topDepthM = readLength(raw.topDepth, units) ?? basicTopDepthM ?? REINFORCED_DEFAULTS.minTopDepthIn * M_PER_IN;
  return {
    enabled: true,
    barSize,
    barDiameterM,
    spacingM: spacingM > 0 ? spacingM : REINFORCED_DEFAULTS.spacingIn * M_PER_IN,
    clearM,
    coverM,
    topDepthM,
    extent: typeof raw.extent === "string" && raw.extent.trim() ? raw.extent.trim() : REINFORCED_DEFAULTS.extent,
    minClearM: readLength(raw.minClear, units) ?? REINFORCED_DEFAULTS.minClearIn * M_PER_IN,
    minCoverM: readLength(raw.minCover, units) ?? REINFORCED_DEFAULTS.minCoverIn * M_PER_IN,
    minTopDepthM: readLength(raw.minTopDepth, units) ?? REINFORCED_DEFAULTS.minTopDepthIn * M_PER_IN,
  };
}

/** Entered values that cannot be used. Without this a default would take their place and no message would say so. */
export function reinforcedInputIssues(bank: Raw, units: "us" | "si", path: string): Issue[] {
  if (!isRaw(bank.reinforced) || bank.reinforced.enabled !== true) return [];
  const raw = bank.reinforced;
  const rules = { barDiameter: "positive", spacing: "positive", clear: "any", cover: "any", topDepth: "zero-up", minClear: "zero-up", minCover: "zero-up", minTopDepth: "zero-up" } as const;
  const given = (value: unknown) => value != null && value !== "";
  const out = Object.entries(rules).flatMap(([key, rule]): Issue[] => {
    if (!given(raw[key])) return [];
    const value = readLength(raw[key], units);
    if (value != null && (rule === "any" || (rule === "positive" ? value > 0 : value >= 0))) return [];
    return [{ code: "REINFORCED_INPUT", message: `The Reinforced ${key} '${String(raw[key])}' is not a usable length.`, path: `${path}.reinforced.${key}` }];
  });
  if (given(raw.barSize) && !given(raw.barDiameter) && barDiameterIn(String(raw.barSize)) == null) {
    out.push({ code: "REINFORCED_INPUT", message: `There is no bar size '${String(raw.barSize)}'. Enter a size such as #5, or give the bar diameter.`, path: `${path}.reinforced.barSize` });
  }
  return out;
}

/** Marks messages of the Reinforced solve. Both variants name the same circuits and conduits. */
export function reinforcedLabel(issues: readonly Issue[]): Issue[] {
  return issues.map((issue) => ({ ...issue, message: `Reinforced: ${issue.message}` }));
}

export function deriveReinforced(
  conduits: readonly ConduitPlace[],
  settings: ReinforcedSettings,
): DerivedReinforced | null {
  if (conduits.length === 0) return null;
  const left = Math.min(...conduits.map((c) => c.xM - c.outerDiameterM / 2));
  const right = Math.max(...conduits.map((c) => c.xM + c.outerDiameterM / 2));
  const top = Math.min(...conduits.map((c) => c.yM - c.outerDiameterM / 2));
  const bottom = Math.max(...conduits.map((c) => c.yM + c.outerDiameterM / 2));
  const edgeM = edgeDistanceM(settings);
  const shiftXM = edgeM - left;
  const shiftYM = edgeM - top;
  const envelope: EnvelopeBox = {
    widthM: right - left + 2 * edgeM,
    heightM: bottom - top + 2 * edgeM,
    topDepthM: settings.topDepthM,
  };
  const radius = settings.barDiameterM / 2;
  const cage = {
    x0M: edgeM - settings.clearM - radius,
    y0M: edgeM - settings.clearM - radius,
    x1M: envelope.widthM - (edgeM - settings.clearM - radius),
    y1M: envelope.heightM - (edgeM - settings.clearM - radius),
  };
  return {
    envelope,
    shiftXM,
    shiftYM,
    edgeM,
    bars: placeBars(cage, settings.barDiameterM, settings.spacingM),
    cage,
    conduits: conduits.map((c) => ({ ...c, xM: c.xM + shiftXM, yM: c.yM + shiftYM })),
  };
}

/** Corner bars, then evenly spaced bars on each side, never wider than the set spacing. */
export function placeBars(
  cage: { x0M: number; y0M: number; x1M: number; y1M: number },
  diameterM: number,
  spacingM: number,
): LayoutBar[] {
  // A tiny spacing would place overlapping bars and can freeze the drawing.
  const step = Math.max(spacingM, diameterM, 0.005);
  const top = evenAlong(cage.x0M, cage.x1M, step);
  const bottom = evenAlong(cage.x0M, cage.x1M, step);
  const left = evenAlong(cage.y0M, cage.y1M, step);
  const right = evenAlong(cage.y0M, cage.y1M, step);
  const bars: LayoutBar[] = [];
  const add = (xM: number, yM: number) => {
    bars.push({ id: `R${bars.length + 1}`, xM, yM, diameterM });
  };
  for (const x of top) add(x, cage.y0M);
  for (const y of right.slice(1, -1)) add(cage.x1M, y);
  for (const x of [...bottom].reverse()) add(x, cage.y1M);
  for (const y of [...left.slice(1, -1)].reverse()) add(cage.x0M, y);
  return bars;
}

function evenAlong(start: number, end: number, spacingM: number): number[] {
  const length = end - start;
  if (!(length > TOLERANCE_M)) return [start];
  const gaps = Math.max(1, Math.ceil(length / spacingM - 1e-9));
  const step = length / gaps;
  return Array.from({ length: gaps + 1 }, (_, i) => start + i * step);
}

export function readBareGrounds(bank: Raw, units: "us" | "si"): LayoutBareGround[] {
  return rawList(bank.bareGrounds).flatMap((item, index) => {
    const xM = readLength(item.x, units);
    const yM = readLength(item.y, units);
    const diameterM = readLength(item.outerDiameter, units);
    if (xM == null || yM == null || diameterM == null || !(diameterM > 0)) return [];
    return [{
      index,
      id: typeof item.id === "string" && item.id.trim() ? item.id.trim() : `G${index + 1}`,
      xM,
      yM,
      diameterM,
      size: typeof item.size === "string" ? item.size : BARE_GROUND_DEFAULT.size,
      material: item.material === "Al" ? "Al" : "Cu",
    }];
  });
}

export function readWarningTape(bank: Raw, units: "us" | "si"): { shown: boolean; depthM: number } | null {
  if (!isRaw(bank.warningTape)) return null;
  const shown = bank.warningTape.shown !== false;
  const depthM = readLength(bank.warningTape.depth, units) ?? WARNING_TAPE_DEFAULT_IN * M_PER_IN;
  return { shown, depthM };
}

export function readDrawingNotes(bank: Raw): string {
  if (typeof bank.drawingNotes === "string") return bank.drawingNotes;
  if (Array.isArray(bank.drawingNotes)) {
    return bank.drawingNotes.map((item) => (typeof item === "string" ? item : isRaw(item) && typeof item.text === "string" ? item.text : "")).filter(Boolean).join("\n");
  }
  return "";
}

/**
 * Solver bank for the Reinforced variant. Envelope and conduit positions
 * change; rebar and drawing-only items are left out.
 */
export function reinforcedSolverBank(bank: NormalizedBank, raw: Raw, units: "us" | "si"): NormalizedBank | null {
  if (!bank.envelope || bank.installation !== "duct-bank") return null;
  const settings = readReinforced(raw, units, bank.envelope.topDepthM);
  if (!settings) return null;
  const derived = deriveReinforced(bank.conduits.filter((c) => !c.directBuried && !outsideConcrete(bank.envelope, c)), settings);
  if (!derived) return null;
  const byId = new Map(derived.conduits.map((c) => [c.id, c]));
  return {
    ...bank,
    envelope: derived.envelope,
    ...(bank.heatSources ? { heatSources: bank.heatSources.map((source) => ({ ...source, xM: source.xM + derived.shiftXM })) } : {}),
    conduits: bank.conduits.map((conduit) => {
      const moved = byId.get(conduit.id);
      // In the earth beside the concrete: the same depth below grade.
      if (!moved) return { ...conduit, xM: conduit.xM + derived.shiftXM, depthM: conduit.depthM ?? bank.envelope!.topDepthM + conduit.yM };
      const oldDepth = conduit.depthM ?? bank.envelope!.topDepthM + conduit.yM;
      const newDepth = oldDepth + (settings.topDepthM + moved.yM) - (bank.envelope!.topDepthM + conduit.yM);
      return { ...conduit, xM: moved.xM, yM: moved.yM, depthM: conduit.depthM == null ? null : newDepth };
    }),
  };
}

export function reinforcedIssues(input: {
  settings: ReinforcedSettings;
  derived: DerivedReinforced;
}): { errors: Issue[]; warnings: Issue[] } {
  const errors: Issue[] = [];
  const warnings: Issue[] = [];
  const { settings, derived } = input;
  const radius = settings.barDiameterM / 2;

  if (settings.spacingM < minBarSpacingM(settings.barDiameterM) - TOLERANCE_M) {
    errors.push({
      code: "REBAR_SPACING",
      message: `Bar spacing is ${inches(settings.spacingM)}, under the ${inches(minBarSpacingM(settings.barDiameterM))} minimum.`,
      path: "reinforced.spacing",
    });
  }

  if (settings.topDepthM < settings.minTopDepthM - TOLERANCE_M) {
    warnings.push({
      code: "REINFORCED_DEPTH",
      message: `Reinforced top depth is ${inches(settings.topDepthM)}, under the ${inches(settings.minTopDepthM)} minimum.`,
      path: "reinforced.topDepth",
    });
  }

  for (const bar of derived.bars) {
    const cover = barCoverM(bar, derived.envelope);
    if (cover < settings.minCoverM - TOLERANCE_M) {
      warnings.push({
        code: "REINFORCED_COVER",
        message: `Bar ${bar.id} cover is ${inches(cover)}, under the ${inches(settings.minCoverM)} minimum.`,
        path: bar.id,
      });
    }
    if (!barInside(bar, derived.envelope)) {
      errors.push({
        code: "REBAR_OUTSIDE_CONCRETE",
        message: `Bar ${bar.id} lies outside the concrete.`,
        path: bar.id,
      });
    }
    for (const conduit of derived.conduits) {
      const gap = centreGap(bar, conduit) - radius - conduit.outerDiameterM / 2;
      if (gap < -TOLERANCE_M) {
        errors.push({
          code: "REBAR_OVERLAP",
          message: `Bar ${bar.id} overlaps conduit ${conduit.id} by ${inches(-gap)}.`,
          path: bar.id,
        });
      }
    }
  }
  for (const conduit of derived.conduits) {
    const nearest = nearestBarClear(conduit, derived.bars, derived.cage, radius);
    if (nearest.clearM < -TOLERANCE_M) {
      errors.push({
        code: "REBAR_OVERLAP",
        message: `Bar ${nearest.barId} overlaps conduit ${conduit.id} by ${inches(-nearest.clearM)}.`,
        path: nearest.barId,
      });
    } else if (nearest.clearM < settings.minClearM - TOLERANCE_M) {
      warnings.push({
        code: "REINFORCED_CLEAR",
        message: `Clear from conduit ${conduit.id} to bar ${nearest.barId} is ${inches(nearest.clearM)}, under the ${inches(settings.minClearM)} minimum.`,
        path: conduit.id,
      });
    }
  }
  return { errors, warnings };
}

export function drawingItemIssues(input: {
  envelope: EnvelopeBox | null;
  conduits: readonly ConduitPlace[];
  bars: readonly LayoutBar[];
  grounds: readonly LayoutBareGround[];
}): { errors: Issue[]; warnings: Issue[] } {
  const errors: Issue[] = [];
  const warnings: Issue[] = [];
  const { envelope, conduits, bars, grounds } = input;
  for (const ground of grounds) {
    if (envelope && !circleInside(ground.xM, ground.yM, ground.diameterM / 2, envelope)) {
      const crosses = ground.xM > 0 && ground.yM > 0 && ground.xM < envelope.widthM && ground.yM < envelope.heightM;
      errors.push({
        code: "BARE_GROUND_OUTSIDE",
        message: crosses
          ? `Bare ground ${ground.id} crosses the concrete edge.`
          : `Bare ground ${ground.id} is outside the concrete.`,
        path: ground.id,
      });
    }
    for (const conduit of conduits) {
      const gap = Math.hypot(ground.xM - conduit.xM, ground.yM - conduit.yM) - (ground.diameterM + conduit.outerDiameterM) / 2;
      if (gap < -TOLERANCE_M) {
        errors.push({
          code: "BARE_GROUND_OVERLAP",
          message: `Bare ground ${ground.id} overlaps conduit ${conduit.id} by ${inches(-gap)}.`,
          path: ground.id,
        });
      }
    }
    for (const bar of bars) {
      const gap = Math.hypot(ground.xM - bar.xM, ground.yM - bar.yM) - (ground.diameterM + bar.diameterM) / 2;
      if (gap < -TOLERANCE_M) {
        errors.push({
          code: "BARE_GROUND_OVERLAP",
          message: `Bare ground ${ground.id} overlaps bar ${bar.id} by ${inches(-gap)}.`,
          path: ground.id,
        });
      }
    }
  }
  grounds.forEach((ground, i) => {
    for (const other of grounds.slice(i + 1)) {
      const gap = Math.hypot(ground.xM - other.xM, ground.yM - other.yM) - (ground.diameterM + other.diameterM) / 2;
      if (gap < -TOLERANCE_M) {
        errors.push({
          code: "BARE_GROUND_OVERLAP",
          message: `Bare ground ${ground.id} overlaps bare ground ${other.id} by ${inches(-gap)}.`,
          path: ground.id,
        });
      }
    }
  });
  return { errors, warnings };
}

/**
 * Face clear from a conduit OD to the cage. The design clear is the
 * axis-aligned distance to the bar surface; a corner bar can sit farther
 * away on the diagonal, so the face clear is the measured value.
 */
function nearestBarClear(
  conduit: ConduitPlace,
  bars: readonly LayoutBar[],
  cage: DerivedReinforced["cage"],
  radius: number,
): { barId: string; clearM: number } {
  const faces = [
    { clearM: conduit.xM - conduit.outerDiameterM / 2 - (cage.x0M + radius), bar: bars.find((bar) => Math.abs(bar.xM - cage.x0M) < TOLERANCE_M) },
    { clearM: cage.x1M - radius - (conduit.xM + conduit.outerDiameterM / 2), bar: bars.find((bar) => Math.abs(bar.xM - cage.x1M) < TOLERANCE_M) },
    { clearM: conduit.yM - conduit.outerDiameterM / 2 - (cage.y0M + radius), bar: bars.find((bar) => Math.abs(bar.yM - cage.y0M) < TOLERANCE_M) },
    { clearM: cage.y1M - radius - (conduit.yM + conduit.outerDiameterM / 2), bar: bars.find((bar) => Math.abs(bar.yM - cage.y1M) < TOLERANCE_M) },
  ];
  const nearest = faces.reduce((best, face) => (face.clearM < best.clearM ? face : best));
  return { barId: nearest.bar?.id ?? bars[0]?.id ?? "R1", clearM: nearest.clearM };
}

function barCoverM(bar: LayoutBar, envelope: EnvelopeBox): number {
  const r = bar.diameterM / 2;
  return Math.min(bar.xM - r, bar.yM - r, envelope.widthM - bar.xM - r, envelope.heightM - bar.yM - r);
}

function barInside(bar: LayoutBar, envelope: EnvelopeBox): boolean {
  return circleInside(bar.xM, bar.yM, bar.diameterM / 2, envelope);
}

function circleInside(xM: number, yM: number, r: number, envelope: EnvelopeBox): boolean {
  return xM - r >= -TOLERANCE_M && yM - r >= -TOLERANCE_M && xM + r <= envelope.widthM + TOLERANCE_M && yM + r <= envelope.heightM + TOLERANCE_M;
}

function centreGap(a: { xM: number; yM: number }, b: { xM: number; yM: number }): number {
  return Math.hypot(a.xM - b.xM, a.yM - b.yM);
}

function inches(metres: number): string {
  return `${(metres * IN_PER_M).toFixed(3)} in`;
}
