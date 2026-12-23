// SPDX-License-Identifier: GPL-3.0-only
/**
 * What the File menu and the command palette offer. Both read one list, so
 * nothing in the menu can be missing from the palette. Core spec section 9.
 */

export interface PageCommand {
  id: string;
  group: string;
  label: string;
  /** Shortcut, as shown. */
  keys?: string;
  disabled?: boolean;
  run: () => void;
}

const plain = (text: string) => text.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");

/** Commands that hold every typed word, in any order. Those whose name starts a word with the first one come first. */
export function findCommands(commands: readonly PageCommand[], text: string): PageCommand[] {
  const words = plain(text).split(/\s+/).filter(Boolean);
  if (words.length === 0) return [...commands];
  const found = commands.filter((item) => {
    const all = plain(`${item.group} ${item.label}`);
    return words.every((word) => all.includes(word));
  });
  const starts = (item: PageCommand) => plain(item.label).split(/[^\p{L}\p{N}]+/u).some((word) => word.startsWith(words[0]!));
  return [...found.filter(starts), ...found.filter((item) => !starts(item))];
}

const TOWARDS: Record<string, readonly [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };

/** The conduit an arrow key goes to from another on the drawing: the nearest one more that way than sideways. */
export function nextConduit(conduits: readonly { id: string; xM: number; yM: number }[], id: string, key: string): string | null {
  const from = conduits.find((item) => item.id === id);
  const way = TOWARDS[key];
  if (!from || !way) return null;
  let best: { id: string; distance: number } | null = null;
  for (const item of conduits) {
    const [dx, dy] = [item.xM - from.xM, item.yM - from.yM];
    const along = dx * way[0] + dy * way[1];
    const across = Math.abs(dx * way[1] + dy * way[0]);
    if (item.id === id || along <= 0 || across > along) continue;
    const distance = along + 2 * across;
    if (!best || distance < best.distance) best = { id: item.id, distance };
  }
  return best?.id ?? null;
}
