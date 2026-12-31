// SPDX-License-Identifier: GPL-3.0-only
import { describe, expect, it } from "vitest";
import { keepNewLayout, readNewLayout } from "../src/ui/layout-choice.ts";

describe("layout choice", () => {
  it("starts with the new layout, and keeps the choice", () => {
    const held = new Map<string, string>();
    const store = () => ({ getItem: (key: string) => held.get(key) ?? null, setItem: (key: string, value: string) => void held.set(key, value) });
    expect(readNewLayout(store)).toBe(true);
    keepNewLayout(false, store);
    expect(readNewLayout(store)).toBe(false);
    keepNewLayout(true, store);
    expect(readNewLayout(store)).toBe(true);
  });

  it("starts with the new layout where the browser keeps nothing", () => {
    const blocked = () => {
      throw new Error("blocked");
    };
    expect(() => keepNewLayout(true, blocked)).not.toThrow();
    expect(readNewLayout(blocked)).toBe(true);
  });
});
