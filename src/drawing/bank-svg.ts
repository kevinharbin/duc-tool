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

const SVG_NS = "http://www.w3.org/2000/svg";
export const CIRCUIT_COLOURS = ["#8a3b12", "#1f5a7a", "#3f6b2a", "#6b3a78", "#8a6a12", "#2a6b66"];
export const GROUND_COLOUR = "#4d8b57";
export const NEUTRAL_COLOUR = "#d8d2c6";
const INK = "#1c1915";

export interface BankSvg {
  svg: string;
  widthIn: number;
  heightIn: number;
}

/** Distinct centre lines, in inches. */
export function centreLines(metres: number[]): number[] {
  const out: number[] = [];
  for (const value of [...metres].sort((a, b) => a - b)) {
    if (out.length === 0 || value - out[out.length - 1]! > 0.0005 * M_PER_IN) out.push(value);
  }
  return out.map((value) => value * IN_PER_M);
}

export function showLength(inches: number, units: "us" | "si"): string {
  return units === "us" ? `${Number(inches.toFixed(3))}` : `${Number((inches * 25.4).toFixed(1))}`;
}

export function bankSvg(layout: BankLayout, units: "us" | "si", projectName = ""): BankSvg | null {
  if (!layout.envelope && layout.conduits.length === 0) return null;
  const right = Math.max(...layout.conduits.map((c) => (c.xM + c.outerDiameterM / 2) * IN_PER_M), 0);
  const low = Math.max(...layout.conduits.map((c) => (c.yM + c.outerDiameterM / 2) * IN_PER_M), 0);
  const width = layout.envelope ? layout.envelope.widthM * IN_PER_M : right;
  const height = layout.envelope ? layout.envelope.heightM * IN_PER_M : low;
  const text = Math.max(width, height) * 0.03;
  const line = text * 0.06;
  // A conduit outside the concrete is still on the page.
  const minX = Math.min(0, ...layout.conduits.map((c) => (c.xM - c.outerDiameterM / 2) * IN_PER_M));
  const minY = Math.min(0, ...layout.conduits.map((c) => (c.yM - c.outerDiameterM / 2) * IN_PER_M));
  const maxX = Math.max(width, right);
  const maxY = Math.max(height, low);
  const box = { x: minX - text * 6, y: minY - text * 5, w: maxX - minX + text * 13, h: maxY - minY + text * 14 };
  const show = (inches: number) => showLength(inches, units);
  const unit = units === "us" ? "in" : "mm";
  const out: string[] = [];
  const stroke = (x1: number, y1: number, x2: number, y2: number, extra = "") =>
    out.push(`<line x1="${n(x1)}" y1="${n(y1)}" x2="${n(x2)}" y2="${n(y2)}" stroke="${INK}" stroke-width="${n(line)}"${extra}/>`);
  const say = (x: number, y: number, content: string, extra = "", size = text) =>
    out.push(`<text x="${n(x)}" y="${n(y)}" font-size="${n(size)}" fill="${INK}"${extra}>${xml(content)}</text>`);
  const middle = ' text-anchor="middle"';

  out.push(`<rect x="${n(box.x)}" y="${n(box.y)}" width="${n(box.w)}" height="${n(box.h)}" fill="#ffffff"/>`);
  say(box.x + text, box.y + text * 1.6, `${layout.name} cross-section${projectName ? `, ${projectName}` : ""}`, ' font-weight="bold"', text * 1.2);
  if (layout.envelope) {
    out.push(`<rect id="concrete" x="0" y="0" width="${n(width)}" height="${n(height)}" fill="#e7e1d6" stroke="${INK}" stroke-width="${n(line * 1.5)}"/>`);
    say(box.x + text, box.y + text * 3, `Top at ${show(layout.envelope.topDepthM * IN_PER_M)} ${unit}, concrete ${show(width)} x ${show(height)} ${unit}`);
  }

  const dash = ` stroke-dasharray="${n(text * 0.35)} ${n(text * 0.25)}"`;
  const columns = centreLines(layout.conduits.map((conduit) => conduit.xM));
  const rows = centreLines(layout.conduits.map((conduit) => conduit.yM));
  const below = maxY + text * 2.6;
  const beside = maxX + text * 2.6;
  columns.forEach((x, i) => {
    stroke(x, maxY, x, below + text * 0.5, dash);
    if (i === 0) return;
    stroke(columns[i - 1]!, below, x, below);
    say((columns[i - 1]! + x) / 2, below - text * 0.35, show(x - columns[i - 1]!), middle);
  });
  rows.forEach((y, i) => {
    stroke(maxX, y, beside + text * 0.5, y, dash);
    if (i === 0) return;
    stroke(beside, rows[i - 1]!, beside, y);
    say(beside + text * 0.3, (rows[i - 1]! + y) / 2 + text * 0.35, show(y - rows[i - 1]!));
  });

  const tags: (() => void)[] = [];
  const circuits = [...new Set(layout.conduits.flatMap((conduit) => conduit.circuitIds))];
  for (const conduit of layout.conduits) {
    const cx = conduit.xM * IN_PER_M;
    const cy = conduit.yM * IN_PER_M;
    const r = (conduit.outerDiameterM / 2) * IN_PER_M;
    out.push(`<g data-conduit="${xml(conduit.id)}">`);
    out.push(`<circle cx="${n(cx)}" cy="${n(cy)}" r="${n(r)}" fill="#c9c0b2" stroke="${INK}" stroke-width="${n(line)}"/>`);
    out.push(`<circle cx="${n(cx)}" cy="${n(cy)}" r="${n((conduit.innerDiameterM / 2) * IN_PER_M)}" fill="#ffffff" stroke="#8a8175" stroke-width="${n(line * 0.7)}"/>`);
    for (const cable of conduit.cables) {
      if (!cable.centre) continue;
      const x = cx + cable.centre.xM * IN_PER_M;
      const y = cy + cable.centre.yM * IN_PER_M;
      const cr = (cable.diameterM / 2) * IN_PER_M;
      const fill = cable.kind === "ground" ? GROUND_COLOUR
        : cable.kind === "neutral" ? NEUTRAL_COLOUR
        : cable.circuitId ? CIRCUIT_COLOURS[circuits.indexOf(cable.circuitId) % CIRCUIT_COLOURS.length]! : "#6a635a";
      out.push(`<circle data-cable="${cable.kind}" cx="${n(x)}" cy="${n(y)}" r="${n(cr)}" fill="${fill}" stroke="${INK}" stroke-width="${n(line * 0.7)}"/>`);
      if (cable.kind !== "multiconductor") {
        out.push(`<text x="${n(x)}" y="${n(y + cr * 0.35)}" font-size="${n(cableTextSize(cr, cable.label))}" text-anchor="middle" fill="${cable.kind === "neutral" ? INK : "#ffffff"}">${xml(cable.label)}</text>`);
      }
    }
    // Drawn last, over a halo, so a dimension line never runs through a label.
    const label = `${conduit.id}${conduit.circuitIds.length ? ` · ${conduit.contents.join(", ")}` : ""}`;
    tags.push(() => {
      say(cx, cy - r - text * 0.25, label, `${middle} font-weight="bold" stroke="${layout.envelope ? "#e7e1d6" : "#ffffff"}" stroke-width="${n(text * 0.35)}" stroke-linejoin="round" aria-hidden="true"`);
      say(cx, cy - r - text * 0.25, label, `${middle} font-weight="bold"`);
    });
    out.push("</g>");
  }

  for (const cover of concreteCover({ envelope: layout.envelope, conduits: layout.conduits })) {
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
    } else {
      const from = cover.face === "top" ? 0 : cy + r;
      const x = cx + r * 0.6;
      stroke(x, from, x, from + gap);
      say(x + text * 0.3, from + gap / 2 + text * 0.35, show(gap));
    }
  }

  for (const tag of tags) tag();

  const bar = scaleBar(Math.max(width, height), units);
  const barY = below + text * 2.6;
  stroke(0, barY, bar.inches, barY, ' data-scale-bar="true"');
  stroke(0, barY - text * 0.4, 0, barY + text * 0.4);
  stroke(bar.inches, barY - text * 0.4, bar.inches, barY + text * 0.4);
  say(bar.inches + text * 0.5, barY + text * 0.35, bar.label);
  say(0, barY + text * 1.9, `Dimensions in ${units === "us" ? "inches" : "millimetres"}, conduits to centre lines. Results are not shown.`, "", text * 0.8);

  const svg = `<svg xmlns="${SVG_NS}" width="${n(box.w)}in" height="${n(box.h)}in" viewBox="${n(box.x)} ${n(box.y)} ${n(box.w)} ${n(box.h)}" font-family="Arial, Helvetica, sans-serif">\n<title>${xml(layout.name)} cross-section</title>\n${out.join("\n")}\n</svg>\n`;
  return { svg, widthIn: box.w, heightIn: box.h };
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
