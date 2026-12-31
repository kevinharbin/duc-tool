// SPDX-License-Identifier: GPL-3.0-only
/**
 * The cross-section of a bank as DXF blocks. Core spec section 8. Everything
 * is at 1:1 in the project unit, grade and warning tape included. The origin
 * of a block is the top left corner of the concrete.
 */

import { concreteCover } from "../engine/geometry.ts";
import { IN_PER_M } from "../engine/units.ts";
import { ABOUT } from "../library/help.ts";
import { ductLabel, heatColour, heatScale, OVER_MARK, type ResultsSummary } from "../results/summary.ts";
import type { BankLayout } from "../schema/layout.ts";
import { cableTextSize, centreLines, showLength } from "./bank-svg.ts";
import { cableCircles } from "./cable-circles.ts";
import { blockName, DxfBlock, dxfFile, type DxfFormat, type DxfLayer } from "./dxf.ts";
import { nameTags, resultTags } from "./result-tags.ts";

/** Layers that are left out unless they are asked for. */
export const DXF_OPTIONS = ["comments", "results", "heat-map"] as const;
export type DxfOption = (typeof DXF_OPTIONS)[number];

export const DXF_LAYERS: readonly DxfLayer[] = [
  { name: "ENVELOPE", colour: 7 },
  { name: "GRADE", colour: 34 },
  { name: "CONDUITS", colour: 5 },
  { name: "CABLES", colour: 1 },
  { name: "TEXT", colour: 7 },
  { name: "DIMENSIONS", colour: 8 },
  { name: "REBAR", colour: 32 },
  { name: "BARE-GROUND", colour: 3 },
  { name: "WARNING-TAPE", colour: 30 },
  { name: "COMMENTS", colour: 6 },
  { name: "RESULTS", colour: 4 },
  { name: "HEAT-MAP", colour: 1 },
];

export interface BankDxfInput {
  layout: BankLayout;
  /** The Reinforced layout, or null when the bank has none. */
  reinforced: BankLayout | null;
  units: "us" | "si";
  projectName: string;
  /** "Neher-McGrath" or "IEC-style, unverified". */
  method: string;
  /** True for cables or conduits in soil with no concrete, whose depths are from grade. */
  buried: boolean;
  options: ReadonlySet<DxfOption>;
  circuitComments: readonly { id: string; comment: string }[];
  /** A finished run of the inputs as they stand. Needed for results and heat-map. */
  run: { summary: ResultsSummary; ambientC: number; threeCore: boolean } | null;
}

/** The blocks of one bank, Basic first. `taken` holds the names of blocks already in the file. */
export function bankBlocks(input: BankDxfInput, taken: Set<string> = new Set()): DxfBlock[] {
  const { layout, reinforced } = input;
  const name = blockName(layout.name, taken);
  const sheets = [draw(input, layout, name)];
  if (reinforced?.variant === "reinforced" && reinforced.envelope) sheets.push(draw(input, reinforced, blockName(`${name} REINFORCED`, taken)));
  return sheets.filter((sheet) => sheet != null);
}

/** One file, with the blocks left to right. Null when there is nothing to draw. */
export function blocksDxf(blocks: readonly DxfBlock[]): string | null {
  if (blocks.length === 0) return null;
  let right = 0;
  const placed = blocks.map((block, i) => {
    const gap = Math.max(block.format.textHeight, blocks[Math.max(0, i - 1)]!.format.textHeight) * 6;
    const x = i === 0 ? 0 : right + gap - block.min[0];
    right = x + block.max[0];
    return { block, at: [x, 0] as const };
  });
  const used = new Set(blocks.flatMap((block) => block.items.map((item) => item.layer)));
  return dxfFile(placed, DXF_LAYERS.filter((layer) => used.has(layer.name)), blocks[0]!.format);
}

function draw(input: BankDxfInput, layout: BankLayout, name: string): DxfBlock | null {
  const { envelope, conduits } = layout;
  if (!envelope && conduits.length === 0) return null;
  const us = input.units === "us";
  const unit = us ? "in" : "mm";
  const scale = us ? IN_PER_M : 1000;
  const show = (metres: number) => showLength(metres * IN_PER_M, input.units);
  const across = (metres: number) => metres * scale;
  const up = (metres: number) => -metres * scale;

  const left = Math.min(0, ...conduits.map((item) => across(item.xM - item.outerDiameterM / 2)));
  const right = Math.max(envelope ? across(envelope.widthM) : 0, ...conduits.map((item) => across(item.xM + item.outerDiameterM / 2)));
  const top = Math.max(envelope ? 0 : -Infinity, ...conduits.map((item) => up(item.yM - item.outerDiameterM / 2)));
  const low = Math.min(envelope ? up(envelope.heightM) : Infinity, ...conduits.map((item) => up(item.yM + item.outerDiameterM / 2)));
  const t = Math.max(right - left, top - low) * 0.025;
  const format: DxfFormat = { insUnits: us ? 1 : 4, decimals: us ? 3 : 1, textHeight: t };
  const out = new DxfBlock(name, format);
  const reinforced = layout.variant === "reinforced";

  // ---- grade and concrete
  const grade = envelope ? across(envelope.topDepthM) : input.buried ? 0 : null;
  if (grade != null) {
    out.line("GRADE", [left - t * 6, grade], [right + t * 6, grade]);
    out.text("TEXT", [right + t * 6, grade + t * 0.4], t, "Finished grade", "right");
  }
  if (envelope) out.rectangle("ENVELOPE", [0, 0], [across(envelope.widthM), up(envelope.heightM)]);
  if (layout.warningTape?.shown && grade != null) {
    const y = grade - across(layout.warningTape.depthM);
    out.line("WARNING-TAPE", [0, y], [envelope ? across(envelope.widthM) : right, y]);
    out.text("WARNING-TAPE", [0, y - t * 1.1], t * 0.8, `Warning tape ${show(layout.warningTape.depthM)} ${unit} below grade`);
  }

  // ---- results, under the cables
  const variant = input.run?.summary.variants.find((item) => item.variant === (reinforced ? "reinforced" : "basic"));
  const rating = variant?.normal ?? null;
  const heat = rating && variant?.heatMap && input.options.has("heat-map") ? heatScale(rating, input.run!.ambientC) : null;
  const results = rating != null && input.options.has("results");
  const ductOf = (id: string) => rating?.conduits.find((item) => item.conduitId === id);
  if (heat) for (const conduit of conduits) {
    const temperature = ductOf(conduit.id)?.temperatureC;
    if (temperature != null) out.disc("HEAT-MAP", [across(conduit.xM), up(conduit.yM)], across(conduit.innerDiameterM / 2), rgb(heatColour(temperature, heat)));
  }

  // ---- conduits and what is in them
  const names = nameTags(conduits, t * (IN_PER_M / scale));
  const nameSize = names.size * (scale / IN_PER_M);
  for (const conduit of conduits) {
    const x = across(conduit.xM);
    const y = up(conduit.yM);
    if (!conduit.buried) {
      out.circle("CONDUITS", [x, y], across(conduit.outerDiameterM / 2));
      out.circle("CONDUITS", [x, y], across(conduit.innerDiameterM / 2));
    }
    const label = names.lines[conduit.id]!;
    label.forEach((line, i) => out.text("TEXT", [x, y + across(conduit.outerDiameterM / 2) + nameSize * (0.3 + 1.2 * (label.length - 1 - i))], nameSize, line, "middle"));
    for (const cable of conduit.cables) {
      if (!cable.centre) continue;
      const at = [x + across(cable.centre.xM), y + up(cable.centre.yM)] as const;
      const radius = across(cable.diameterM / 2);
      out.circle("CABLES", at, radius);
      if (cable.section) for (const part of cableCircles(cable.section)) out.circle("CABLES", [at[0] + across(part.xM), at[1] + up(part.yM)], across(part.radiusM));
      if (cable.kind === "multiconductor") continue;
      const size = cableTextSize(radius, cable.label);
      out.text("TEXT", [at[0], at[1] - size * 0.35], size, cable.label, "middle");
    }
  }
  if (heat || results) {
    const labels = conduits.map((conduit) => {
      const duct = ductOf(conduit.id);
      const temperature = duct ? ductLabel(duct, true).map((line) => line.replace(OVER_MARK, "over limit")) : [];
      return { conduit, amps: results && duct ? [...ductLabel(duct, false), ...(heat ? [] : temperature)] : [], heat: heat ? temperature : [] };
    });
    const lines = Object.fromEntries(labels.map((item) => [item.conduit.id, [...item.amps, ...item.heat]]));
    const gapBelow = Math.min(...conduits.flatMap((a) => conduits.filter((b) => b.yM > a.yM && Math.abs(a.xM - b.xM) < (a.outerDiameterM + b.outerDiameterM) / 2).map((b) => across(b.yM - a.yM - (a.outerDiameterM + b.outerDiameterM) / 2))));
    const most = Math.max(1, ...Object.values(lines).map((item) => item.length));
    // Small enough to stand between a conduit and the label of the one below it. resultTags works in inches.
    const size = Math.min(resultTags(conduits, lines, t * 0.8 * (IN_PER_M / scale), () => "").size * (scale / IN_PER_M), Math.max(t * 0.2, (gapBelow - t * 1.5) / (most * 1.25)));
    for (const item of labels) [...item.amps, ...item.heat].forEach((content, i) => {
      out.text(i < item.amps.length ? "RESULTS" : "HEAT-MAP", [across(item.conduit.xM), up(item.conduit.yM + item.conduit.outerDiameterM / 2) - size * 1.25 * (i + 1)], size, content, "middle");
    });
  }

  // ---- rebar and bare grounds
  if (reinforced && layout.cage) {
    const { x0M, y0M, x1M, y1M } = layout.cage;
    out.rectangle("REBAR", [across(x0M), up(y0M)], [across(x1M), up(y1M)]);
    for (const bar of layout.bars ?? []) out.circle("REBAR", [across(bar.xM), up(bar.yM)], across(bar.diameterM / 2));
  }
  for (const ground of layout.bareGrounds ?? []) {
    const radius = across(ground.diameterM / 2);
    out.circle("BARE-GROUND", [across(ground.xM), up(ground.yM)], radius);
    out.text("BARE-GROUND", [across(ground.xM) + radius + t * 0.3, up(ground.yM) - t * 0.3], t * 0.8, `${ground.id} 0 A`);
  }

  // ---- dimensions
  const dim = (...given: Parameters<DxfBlock["dimension"]> extends [string, ...infer Rest] ? Rest : never) => out.dimension("DIMENSIONS", ...given);
  const inUnit = (metres: number[]) => centreLines(metres).map((inches) => (inches / IN_PER_M) * scale);
  const columns = inUnit(conduits.map((item) => item.xM));
  const rows = inUnit(conduits.map((item) => item.yM)).map((y) => -y);
  // From the edge of the drawing, so that no line crosses the conduits and their labels.
  columns.forEach((x, i) => i > 0 && dim([columns[i - 1]!, low], [x, low], false, low - t * 3));
  rows.forEach((y, i) => i > 0 && dim([right, rows[i - 1]!], [right, y], true, right + t * 3.5));
  if (envelope) {
    const [w, d] = [across(envelope.widthM), up(envelope.heightM)];
    dim([0, d], [w, d], false, low - t * 5.8);
    dim([w, 0], [w, d], true, right + t * 6.3);
    dim([0, 0], [0, grade!], true, left - t * 3.5);
    for (const cover of concreteCover({ envelope: layout.noConcrete ? null : envelope, conduits })) {
      const conduit = conduits.find((item) => item.id === cover.conduitId)!;
      const [x, y, r] = [across(conduit.xM), up(conduit.yM), across(conduit.outerDiameterM / 2)];
      if (cover.face === "left") dim([0, y], [x - r, y], false, y, "", "low");
      else if (cover.face === "right") dim([x + r, y], [w, y], false, y);
      else if (cover.face === "top") dim([0, 0], [x, y + r], true, left - t * 3.5);
      else dim([x, y - r], [x, d], true, x + r + t * 1.2, "", "low");
    }
    const set = layout.reinforced;
    const first = conduits.reduce<(typeof conduits)[number] | null>((best, item) => (!best || item.xM - item.outerDiameterM / 2 < best.xM - best.outerDiameterM / 2 ? item : best), null);
    const bar = (layout.bars ?? []).reduce<{ xM: number; yM: number; diameterM: number } | null>((best, item) => (!best || item.xM < best.xM - 1e-9 || (Math.abs(item.xM - best.xM) < 1e-9 && item.yM < best.yM) ? item : best), null);
    if (reinforced && set && first && bar) {
      const y = up(bar.yM);
      const [b0, b1] = [across(bar.xM - bar.diameterM / 2), across(bar.xM + bar.diameterM / 2)];
      const edge = [across(first.xM - first.outerDiameterM / 2), up(first.yM)] as const;
      dim([0, 0], [b0, y], false, t * 1.6, " cover", "low");
      dim([b0, y], [b1, y], false, t * 3.4, ` ${set.barSize} bar`, "low");
      dim([b1, y], edge, false, t * 5.2, " clear", "low");
    }
  }

  // ---- notes under the drawing
  const say = (layer: string, y: number, content: string, size = t * 0.9) => out.text(layer, [left, y], size, content);
  let y = low - t * 9;
  const next = (step = 1.6) => (y -= t * step);
  say("TEXT", y, `${layout.name}${reinforced ? " Reinforced" : ""} cross-section${input.projectName.trim() ? `, ${input.projectName.trim()}` : ""}`, t * 1.3);
  next();
  say("TEXT", y, `Method: ${input.method}. Drawn 1:1 in ${us ? "inches" : "millimetres"}.`);
  if (envelope) say("TEXT", next(), `${layout.noConcrete ? "Laid in the earth, no concrete. Top of the outline" : "Top of concrete"} ${show(envelope.topDepthM)} ${unit} below grade, ${layout.noConcrete ? "outline" : "concrete"} ${show(envelope.widthM)} x ${show(envelope.heightM)} ${unit}`);
  if (reinforced && layout.edgeM != null) {
    say("TEXT", next(), `Reinforced edge ${show(layout.edgeM)} ${unit} from the outermost conduit.${layout.reinforced ? ` Rebar ${layout.reinforced.barSize} at ${show(layout.reinforced.spacingM)} ${unit} on centre at most.` : ""} Rebar is drawn only.`);
  }
  const lines = (layer: string, content: string) => wrap(content).forEach((line) => say(layer, next(), line));
  if (layout.drawingNotes) lines("TEXT", layout.drawingNotes);
  for (const note of layout.heatNotes ?? []) lines("TEXT", note);
  lines("TEXT", ABOUT.alphaText);
  if (rating && (heat || results)) {
    const { summary } = input.run!;
    // On both layers, because either one can be turned off in the CAD program.
    let flag = summary.exampleData ? " EXAMPLE DATA: a value used here has no cited source." : "";
    if (input.run!.threeCore) flag += " Ratings of 3/C cables may read high.";
    if (results) lines("RESULTS", `Results: ${summary.caption}, normal rating, amperes per conductor, hottest conductor in each conduit.${flag}`);
    if (heat) lines("HEAT-MAP", `Heat map: hottest conductor in each conduit, normal rating, ${heat.lowC.toFixed(1)} to ${heat.highC.toFixed(1)} °C.${flag}`);
  }
  if (input.options.has("comments")) {
    const comments = [...conduits.map((item) => ({ id: item.id, comment: item.comment })), ...input.circuitComments].filter((item) => item.comment.trim());
    for (const item of comments) lines("COMMENTS", `${item.id}: ${item.comment}`);
  }
  return out;
}

/** "rgb(214 96 30)" as one number. */
const rgb = (colour: string) => (colour.match(/\d+/g) ?? []).reduce((all, part) => all * 256 + Number(part), 0);

/** Lines of at most about 80 characters, so that they stay clear of the next drawing. */
function wrap(text: string): string[] {
  return text.split(/\r?\n/).flatMap((line) => line.match(/\S.{0,79}(?=\s|$)|\S{80}/g) ?? []);
}
