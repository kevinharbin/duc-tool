// SPDX-License-Identifier: GPL-3.0-only
/** Command palette search, its shortcut, and arrow keys on the drawing. Issue 44. */
import { describe, expect, it } from "vitest";
import { shortcutAction } from "../src/ui/history-controls.ts";
import { findCommands, nextConduit, type PageCommand } from "../src/ui/page-commands.ts";

const item = (group: string, label: string): PageCommand => ({ id: label, group, label, run: () => undefined });
const list = [item("Edit", "Undo"), item("Go to", "Soil / thermal"), item("File", "Export drawing (SVG)"), item("Bank", "Open Énergie"), item("File", "Open…")];
const labels = (text: string) => findCommands(list, text).map((entry) => entry.label);

describe("command search", () => {
  it("finds every word in any order, without case or accents", () => {
    expect(labels("  ")).toHaveLength(5);
    expect(labels("svg EXPORT")).toEqual(["Export drawing (SVG)"]);
    expect(labels("energie")).toEqual(["Open Énergie"]);
    expect(labels("file open")).toEqual(["Open…"]);
    expect(labels("zzz")).toEqual([]);
  });
  it("puts a name that starts with the word first", () => {
    expect(findCommands([item("File", "Reopen"), item("File", "Open…")], "open").map((entry) => entry.label)).toEqual(["Open…", "Reopen"]);
  });
  it("opens with Ctrl+K, also from an entry box", () => {
    const press = { key: "k", ctrlKey: true, metaKey: false, shiftKey: false, altKey: false, targetTag: "INPUT" };
    expect(shortcutAction(press)).toBe("commands");
    expect(shortcutAction({ ...press, ctrlKey: false, metaKey: true })).toBe("commands");
    expect(shortcutAction({ ...press, ctrlKey: false })).toBeNull();
    expect(shortcutAction({ ...press, shiftKey: true })).toBeNull();
  });
});

describe("arrow keys on the drawing", () => {
  // Two rows, the second one staggered, and a small conduit that sits low in the first row.
  const conduits = [["A", 0, 0], ["B", 7, 1], ["C", 14, 0], ["D", 3.5, 7], ["E", 10.5, 7]].map(([id, xM, yM]) => ({ id: id as string, xM: xM as number, yM: yM as number }));
  it.each([["A", "ArrowRight", "B"], ["B", "ArrowRight", "C"], ["C", "ArrowRight", null], ["A", "ArrowDown", "D"], ["B", "ArrowDown", "D"], ["E", "ArrowUp", "B"], ["E", "ArrowLeft", "D"], ["B", "ArrowUp", null], ["A", "Enter", null], ["Z", "ArrowUp", null]])("%s %s goes to %s", (from, key, to) => {
    expect(nextConduit(conduits, from, key)).toBe(to);
  });
});
