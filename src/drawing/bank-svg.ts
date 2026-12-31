// SPDX-License-Identifier: GPL-3.0-only
/**
 * The cross-section as a stand-alone SVG file. Core spec section 8.
 * The page size is written in inches at full size, so 1 in on the drawing is
 * 1 in on the bank. Results are not drawn. Styles are attributes, because
 * drawing programs often skip style sheets.
 */

import { concreteCover } from "../engine/geometry.ts";
import { IN_PER_M, M_PER_IN } from "../engine/units.ts";
import type { BankLayout } from "../schema/layout.ts";
import { cableCircles } from "./cable-circles.ts";
import { nameTags, resultTags } from "./result-tags.ts";

const SVG_NS = "http://www.w3.org/2000/svg";
export const CIRCUIT_COLORS = ["#8a3b12", "#1f5a7a", "#3f6b2a", "#6b3a78", "#8a6a12", "#2a6b66"];
export const GROUND_COLOR = "#4d8b57";
export const NEUTRAL_COLOR = "#d8d2c6";
const INK = "#1c1915";

export interface BankSvg {
  svg: string;
  widthIn: number;
  heightIn: number;
}

/** Results drawn over the conduits of one sheet. */
export interface SvgOverlay {
  ducts: Record<string, { label: string[]; fill: string | null; over: boolean }>;
  /** Replaces "cross-section" in the title. */
  title: string;
  /** What the results are. It stands where a plain drawing says that it shows none. */
  note: string;
}

/** Distinct center lines, in inches. */
export function centerLines(meters: number[]): number[] {
  const out: number[] = [];
  for (const value of [...meters].sort((a, b) => a - b)) {
    if (out.length === 0 || value - out[out.length - 1]! > 0.0005 * M_PER_IN) out.push(value);
  }
  return out.map((value) => value * IN_PER_M);
}

export function showLength(inches: number, units: "us" | "si"): string {
  return units === "us" ? `${Number(inches.toFixed(3))}` : `${Number((inches * 25.4).toFixed(1))}`;
}

/** About as wide as the widest of these numbers is drawn, at this text size. */
export function textWidth(words: string[], size: number): number {
  return Math.max(0, ...words.map((word) => word.length)) * size * 0.62;
}

export function bankSvg(layout: BankLayout, units: "us" | "si", projectName = "", below: BankLayout | null = null, overlay: SvgOverlay | null = null, notice = ""): BankSvg | null {
  const first = drawSheet(layout, units, projectName, overlay, notice);
  if (!first) return null;
  if (!below) return first;
  const second = drawSheet(below, units, projectName, null, notice);
  if (!second) return first;
  const gap = 0.4;
  const widthIn = Math.max(first.widthIn, second.widthIn);
  const heightIn = first.heightIn + gap + second.heightIn;
  const nest = (sheet: BankSvg, y: number) => {
    const view = /viewBox="([^"]+)"/.exec(sheet.svg)?.[1] ?? `0 0 ${sheet.widthIn} ${sheet.heightIn}`;
    const body = sheet.svg.replace(/^<svg[^>]*>\n?/, "").replace(/<\/svg>\s*$/, "");
    return `<svg x="0" y="${n(y)}" width="${n(sheet.widthIn)}" height="${n(sheet.heightIn)}" viewBox="${view}">${body}</svg>`;
  };
  const svg = `<svg xmlns="${SVG_NS}" width="${n(widthIn)}in" height="${n(heightIn)}in" viewBox="0 0 ${n(widthIn)} ${n(heightIn)}" font-family="Arial, Helvetica, sans-serif">\n<title>${xml(layout.name)} cross-section</title>\n${nest(first, 0)}\n${nest(second, first.heightIn + gap)}\n</svg>\n`;
  return { svg, widthIn, heightIn };
}

function drawSheet(layout: BankLayout, units: "us" | "si", projectName: string, overlay: SvgOverlay | null = null, notice = ""): BankSvg | null {
  if (!layout.envelope && layout.conduits.length === 0) return null;
  const extras = drawingExtent(layout);
  const right = Math.max(...layout.conduits.map((c) => (c.xM + c.outerDiameterM / 2) * IN_PER_M), extras.right, 0);
  const low = Math.max(...layout.conduits.map((c) => (c.yM + c.outerDiameterM / 2) * IN_PER_M), extras.low, 0);
  const width = layout.envelope ? layout.envelope.widthM * IN_PER_M : right;
  const height = layout.envelope ? layout.envelope.heightM * IN_PER_M : low;
  const text = Math.max(width, height) * 0.03;
  const line = text * 0.06;
  // A conduit outside the concrete is still on the page.
  const minX = Math.min(0, extras.left, ...layout.conduits.map((c) => (c.xM - c.outerDiameterM / 2) * IN_PER_M));
  const minY = Math.min(0, extras.top, ...layout.conduits.map((c) => (c.yM - c.outerDiameterM / 2) * IN_PER_M));
  const maxX = Math.max(width, right);
  const maxY = Math.max(height, low);
  const rightPad = text * (layout.warningTape?.shown || (layout.bareGrounds?.length ?? 0) > 0 ? 22 : 13);
  const show = (inches: number) => showLength(inches, units);
  const columns = centerLines(layout.conduits.map((conduit) => conduit.xM));
  const rows = centerLines(layout.conduits.map((conduit) => conduit.yM));
  const covers = overlay ? [] : concreteCover({ envelope: layout.noConcrete ? null : layout.envelope, conduits: layout.conduits });
  // The line of the row spacings, clear of the cover written right of the concrete.
  const beside = Math.max(maxX + text * 2.6, width + text * 0.8 + textWidth(covers.filter((cover) => cover.face === "right").map((cover) => show(cover.coverM * IN_PER_M)), text));
  const rowsEnd = overlay ? 0 : beside + text * 0.8 + textWidth(rows.slice(1).map((y, i) => show(y - rows[i]!)), text);
  const box = { x: minX - text * 6, y: minY - text * 7, w: Math.max(maxX + rightPad - text * 6, rowsEnd) - minX + text * 6, h: maxY - minY + text * (18 + 1.2 * (layout.heatNotes?.length ?? 0)) };
  const unit = units === "us" ? "in" : "mm";
  const out: string[] = [];
  const dash = ` stroke-dasharray="${n(text * 0.35)} ${n(text * 0.25)}"`;
  const stroke = (x1: number, y1: number, x2: number, y2: number, extra = "", color = INK) =>
    out.push(`<line x1="${n(x1)}" y1="${n(y1)}" x2="${n(x2)}" y2="${n(y2)}" stroke="${color}" stroke-width="${n(line)}"${extra}/>`);
  const say = (x: number, y: number, content: string, extra = "", size = text) =>
    out.push(`<text x="${n(x)}" y="${n(y)}" font-size="${n(size)}" fill="${INK}"${extra}>${xml(content)}</text>`);
  const middle = ' text-anchor="middle"';

  out.push(`<rect x="${n(box.x)}" y="${n(box.y)}" width="${n(box.w)}" height="${n(box.h)}" fill="#ffffff"/>`);
  const variant = layout.variant === "reinforced" ? " Reinforced" : "";
  say(box.x + text, box.y + text * 1.6, `${layout.name}${variant} ${overlay?.title ?? "cross-section"}${projectName ? `, ${projectName}` : ""}`, ' font-weight="bold"', text * 1.2);
  if (layout.envelope) {
    out.push(`<rect id="concrete" x="0" y="0" width="${n(width)}" height="${n(height)}" fill="${layout.noConcrete ? "none" : "#e7e1d6"}" stroke="${INK}" stroke-width="${n(line * 1.5)}"${layout.noConcrete ? dash : ""}/>`);
    say(box.x + text, box.y + text * 3, `${layout.noConcrete ? "In earth, no concrete. Outline top" : "Top"} at ${show(layout.envelope.topDepthM * IN_PER_M)} ${unit}, ${layout.noConcrete ? "outline" : "concrete"} ${show(width)} x ${show(height)} ${unit}`);
  }
  if (layout.variant === "reinforced" && layout.cage && !layout.hideRebar) {
    const { x0M, y0M, x1M, y1M } = layout.cage;
    out.push(`<rect data-rebar-tie="true" x="${n(x0M * IN_PER_M)}" y="${n(y0M * IN_PER_M)}" width="${n((x1M - x0M) * IN_PER_M)}" height="${n((y1M - y0M) * IN_PER_M)}" fill="none" stroke="#5a4632" stroke-width="${n(line * 1.2)}"/>`);
    for (const bar of layout.bars ?? []) {
      out.push(`<circle data-bar="${xml(bar.id)}" cx="${n(bar.xM * IN_PER_M)}" cy="${n(bar.yM * IN_PER_M)}" r="${n((bar.diameterM / 2) * IN_PER_M)}" fill="#5a4632" stroke="${INK}" stroke-width="${n(line * 0.6)}"/>`);
    }
    if (layout.edgeM != null) {
      say(box.x + text, box.y + text * 4.2, `Reinforced edge ${show(layout.edgeM * IN_PER_M)} ${unit} from the outermost conduit. Rebar is drawn only.`);
    }
  }

  const below = maxY + text * 2.6;
  // A results drawing has no dimensions, so that they never cross its longer labels.
  if (!overlay) columns.forEach((x, i) => {
    stroke(x, maxY, x, below + text * 0.5, dash);
    if (i === 0) return;
    stroke(columns[i - 1]!, below, x, below);
    say((columns[i - 1]! + x) / 2, below - text * 0.35, show(x - columns[i - 1]!), middle);
  });
  if (!overlay) rows.forEach((y, i) => {
    stroke(maxX, y, beside + text * 0.5, y, dash);
    if (i === 0) return;
    stroke(beside, rows[i - 1]!, beside, y);
    say(beside + text * 0.3, (rows[i - 1]! + y) / 2 + text * 0.35, show(y - rows[i - 1]!));
  });

  const tags: (() => void)[] = [];
  const circuits = [...new Set(layout.conduits.flatMap((conduit) => conduit.circuitIds))];
  const results = overlay ? resultTags(layout.conduits, Object.fromEntries(Object.entries(overlay.ducts).map(([id, duct]) => [id, duct.label])), text) : nameTags(layout.conduits, text);
  for (const conduit of layout.conduits) {
    const cx = conduit.xM * IN_PER_M;
    const cy = conduit.yM * IN_PER_M;
    const r = (conduit.outerDiameterM / 2) * IN_PER_M;
    out.push(`<g data-conduit="${xml(conduit.id)}">`);
    const duct = overlay?.ducts[conduit.id];
    out.push(`<circle cx="${n(cx)}" cy="${n(cy)}" r="${n(r)}" fill="${conduit.buried ? "none" : "#c9c0b2"}"${conduit.buried ? dash : ""} stroke="${duct?.over ? "#a11d1d" : INK}" stroke-width="${n(duct?.over ? line * 4 : line)}"/>`);
    if (!conduit.buried || duct?.fill) out.push(`<circle cx="${n(cx)}" cy="${n(cy)}" r="${n((conduit.innerDiameterM / 2) * IN_PER_M)}" fill="${duct?.fill ?? "#ffffff"}" stroke="#8a8175" stroke-width="${n(line * 0.7)}"/>`);
    for (const cable of conduit.cables) {
      if (!cable.center) continue;
      const x = cx + cable.center.xM * IN_PER_M;
      const y = cy + cable.center.yM * IN_PER_M;
      const cr = (cable.diameterM / 2) * IN_PER_M;
      const fill = duct?.fill ? "#ffffff" : cable.kind === "ground" ? GROUND_COLOR
        : cable.kind === "neutral" ? NEUTRAL_COLOR
        : cable.circuitId ? CIRCUIT_COLORS[circuits.indexOf(cable.circuitId) % CIRCUIT_COLORS.length]! : "#6a635a";
      out.push(`<circle data-cable="${cable.kind}" cx="${n(x)}" cy="${n(y)}" r="${n(cr)}" fill="${fill}" stroke="${INK}" stroke-width="${n(line * 0.7)}"/>`);
      if (cable.section) {
        const title = duct ? "" : `<title>${xml(cable.section.note)}</title>`;
        out.push(`<g data-cable-parts="${xml(cable.label)}">${title}${cableCircles(cable.section, duct?.fill != null).map((part) => {
          const radius = part.radiusM * IN_PER_M;
          return `<circle data-part="${part.part}" cx="${n(x + part.xM * IN_PER_M)}" cy="${n(y + part.yM * IN_PER_M)}" r="${n(radius)}" fill="${part.fill}" stroke="${part.stroke ?? INK}" stroke-width="${n(Math.min(line * 0.3, radius * 0.12))}"/>`;
        }).join("")}</g>`);
      }
      if (cable.kind !== "multiconductor") {
        out.push(`<text x="${n(x)}" y="${n(y + cr * 0.35)}" font-size="${n(cableTextSize(cr, cable.label))}" text-anchor="middle" fill="${duct?.fill || cable.kind === "neutral" ? INK : "#ffffff"}">${xml(cable.label)}</text>`);
      }
    }
    // Drawn last, over a halo, so a dimension line never runs through a label.
    const lines = results.lines[conduit.id]!;
    const size = results.size;
    tags.push(() => lines.forEach((content, i) => {
      const y = cy - r - size * (0.25 + 1.1 * (lines.length - 1 - i));
      say(cx, y, content, `${middle} font-weight="bold" stroke="${layout.envelope && !layout.noConcrete && cx > 0 && cx < width ? "#e7e1d6" : "#ffffff"}" stroke-width="${n(size * 0.35)}" stroke-linejoin="round" aria-hidden="true"`, size);
      say(cx, y, content, `${middle} font-weight="bold"`, size);
    }));
    out.push("</g>");
  }

  for (const cover of covers) {
    const conduit = layout.conduits.find((item) => item.id === cover.conduitId)!;
    const cx = conduit.xM * IN_PER_M;
    const cy = conduit.yM * IN_PER_M;
    const r = (conduit.outerDiameterM / 2) * IN_PER_M;
    const gap = cover.coverM * IN_PER_M;
    if (cover.face === "left" || cover.face === "right") {
      const from = cover.face === "left" ? 0 : cx + r;
      stroke(from, cy, from + gap, cy);
      if (cover.face === "left") say(-text * 0.4, cy - text * 0.4, show(gap), ' text-anchor="end"');
      else say(width + text * 0.4, cy - text * 0.4, show(gap));
    } else if (cover.face === "top") {
      // Beside the concrete, clear of the conduit names.
      stroke(-text * 0.9, gap, cx, gap, dash);
      stroke(-text * 0.9, 0, 0, 0, dash);
      stroke(-text * 0.6, 0, -text * 0.6, gap);
      say(-text * 1.1, gap / 2 + text * 0.35, show(gap), ' text-anchor="end"');
    } else {
      const from = cy + r;
      const x = cx + r * 0.6;
      stroke(x, from, x, from + gap);
      say(x - text * 0.3, from + gap / 2 + text * 0.35, show(gap), ' text-anchor="end"');
    }
  }

  for (const tag of tags) tag();

  for (const ground of layout.bareGrounds ?? []) {
    const cx = ground.xM * IN_PER_M;
    const cy = ground.yM * IN_PER_M;
    const r = (ground.diameterM / 2) * IN_PER_M;
    out.push(`<circle data-bare-ground="${xml(ground.id)}" cx="${n(cx)}" cy="${n(cy)}" r="${n(r)}" fill="${GROUND_COLOR}" stroke="${INK}" stroke-width="${n(line * 0.7)}"/>`);
    const labelY = cy < height * 0.25 ? cy + r + text * 0.9 : cy - r - text * 0.45;
    say(cx, labelY, `${ground.id} 0 A`, middle, text * 0.75);
  }
  if (layout.warningTape?.shown && layout.envelope) {
    const y = -text * 2.4;
    stroke(0, y, width, y, ' data-warning-tape="true"', "#c45c12");
    say(0, y - text * 0.35, `Warning tape ${show(layout.warningTape.depthM * IN_PER_M)} ${unit} below grade`, "", text * 0.75);
  }
  const bar = scaleBar(Math.max(width, height), units);
  const barY = overlay ? maxY + text * 1.6 : below + text * 2.6;
  stroke(0, barY, bar.inches, barY, ' data-scale-bar="true"');
  stroke(0, barY - text * 0.4, 0, barY + text * 0.4);
  stroke(bar.inches, barY - text * 0.4, bar.inches, barY + text * 0.4);
  say(bar.inches + text * 0.5, barY + text * 0.35, bar.label);
  say(0, barY + text * 1.9, overlay?.note ?? `Dimensions in ${units === "us" ? "inches" : "millimeters"}, conduits to center lines. Results are not shown.`, "", text * 0.8);
  if (notice) say(0, barY + text * 3.1, notice, "", text * 0.8);
  [...(layout.drawingNotes ? [layout.drawingNotes] : []), ...(layout.heatNotes ?? [])].forEach((note, i) => say(0, barY + text * ((notice ? 4.3 : 3.1) + 1.2 * i), note, "", text * 0.8));

  const svg = `<svg xmlns="${SVG_NS}" width="${n(box.w)}in" height="${n(box.h)}in" viewBox="${n(box.x)} ${n(box.y)} ${n(box.w)} ${n(box.h)}" font-family="Arial, Helvetica, sans-serif">\n<title>${xml(layout.name)} cross-section</title>\n${out.join("\n")}\n</svg>\n`;
  return { svg, widthIn: box.w, heightIn: box.h };
}

function drawingExtent(layout: BankLayout): { left: number; right: number; top: number; low: number } {
  let left = 0;
  let right = 0;
  let top = 0;
  let low = 0;
  for (const bar of layout.hideRebar ? [] : layout.bars ?? []) {
    left = Math.min(left, (bar.xM - bar.diameterM / 2) * IN_PER_M);
    right = Math.max(right, (bar.xM + bar.diameterM / 2) * IN_PER_M);
    top = Math.min(top, (bar.yM - bar.diameterM / 2) * IN_PER_M);
    low = Math.max(low, (bar.yM + bar.diameterM / 2) * IN_PER_M);
  }
  for (const ground of layout.bareGrounds ?? []) {
    left = Math.min(left, (ground.xM - ground.diameterM / 2) * IN_PER_M);
    right = Math.max(right, (ground.xM + ground.diameterM / 2) * IN_PER_M);
    top = Math.min(top, (ground.yM - ground.diameterM / 2) * IN_PER_M);
    low = Math.max(low, (ground.yM + ground.diameterM / 2) * IN_PER_M);
  }
  return { left, right, top, low };
}

function scaleBar(spanIn: number, units: "us" | "si"): { inches: number; label: string } {
  const steps = units === "us" ? [1, 2, 3, 6, 12, 24, 36, 60, 120] : [25, 50, 100, 200, 500, 1000, 2000].map((mm) => mm / 25.4);
  const inches = steps.filter((step) => step <= spanIn * 0.5).pop() ?? steps[0]!;
  return { inches, label: units === "us" ? `${inches} in` : `${Math.round(inches * 25.4)} mm` };
}

/** Letter height that keeps a cable's label inside the cable. */
export function cableTextSize(radius: number, label: string): number {
  return Math.min(radius, (radius * 3) / label.length);
}

function n(value: number): string {
  return String(Number(value.toFixed(4)));
}

function xml(value: string): string {
  // Control characters are not allowed in an XML file, even escaped.
  return value.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}
