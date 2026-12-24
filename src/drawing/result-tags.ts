// SPDX-License-Identifier: GPL-3.0-only
/** Labels that carry a result over each conduit. They are longer than the conduit names, so they are fitted between neighbours in a row. */

import { IN_PER_M } from "../engine/units.ts";

interface TagConduit {
  id: string;
  xM: number;
  yM: number;
  outerDiameterM: number;
  /** Shown on an empty conduit. */
  purpose?: string;
}

export interface ResultTags {
  /** Letter height, in inches on the bank. */
  size: number;
  lines: Record<string, string[]>;
}

/** Lines of one label: the conduit and its first value together, or the conduit alone on top. */
function tagLines(name: string, label: string[], oneLine: boolean): string[] {
  const [first, ...rest] = label;
  if (!first) return [name];
  return oneLine ? [`${name} · ${first}`, ...rest] : [name, first, ...rest];
}

/** `text` is the normal letter height, and `nameOf` the conduit's own label. */
export function resultTags<T extends TagConduit>(conduits: readonly T[], labels: Record<string, string[] | undefined>, text: number, nameOf: (conduit: T) => string = (conduit) => conduit.id): ResultTags {
  let pitch = Infinity;
  conduits.forEach((a, i) => conduits.slice(i + 1).forEach((b) => {
    if (Math.abs(a.yM - b.yM) < Math.max(a.outerDiameterM, b.outerDiameterM) / 2 && a.xM !== b.xM) pitch = Math.min(pitch, Math.abs(a.xM - b.xM) * IN_PER_M);
  }));
  const build = (oneLine: boolean) => {
    const lines = Object.fromEntries(conduits.map((conduit) => [conduit.id, tagLines(nameOf(conduit), labels[conduit.id] ?? (conduit.purpose ? [conduit.purpose] : []), oneLine)]));
    /** Size at which the longest line leaves a gap to the next label. */
    const fits = pitch / (0.64 * Math.max(1, ...Object.values(lines).flat().map((line) => line.length)));
    return { lines, fits };
  };
  const single = build(true);
  if (single.fits >= text) return { size: text, lines: single.lines };
  const stacked = build(false);
  return { size: Math.min(text, stacked.fits), lines: stacked.lines };
}

interface NamedConduit extends TagConduit {
  contents: string[];
}

/**
 * Conduit names with the circuits they hold. The circuits go on a line of their
 * own, and the letters get smaller, where neighbours would overlap.
 */
export function nameTags<T extends NamedConduit>(conduits: readonly T[], text: number, nameOf: (conduit: T) => string = (conduit) => conduit.id): ResultTags {
  const tags = resultTags(conduits, Object.fromEntries(conduits.map((conduit) => [conduit.id, conduit.contents.length > 0 ? [conduit.contents.join(", ")] : undefined])), text, nameOf);
  // Never so small that it cannot be read. A label that long is a split circuit's, and the table gives it too.
  return { ...tags, size: Math.max(tags.size, text * 0.45) };
}
