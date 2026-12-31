// SPDX-License-Identifier: GPL-3.0-only
/** Tooltips and the About panel, issue 43. Reads the panels' source, so an input added without a tooltip fails here. */
import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parse } from "svelte/compiler";
import * as help from "../src/library/help.ts";
import { ABOUT, CABLE_VALUE_HELP, COLUMN_HELP, HELP, REQUIRED_TERMS, TABLE_HELP } from "../src/library/help.ts";
import { CABLE_VALUES } from "../src/library/cable-values.ts";
import { VENDOR_COLUMNS } from "../src/library/vendor-csv.ts";
import { columnsFor, TABLE_KINDS } from "../src/ui/tables/rows.ts";

const files = ["src/App.svelte", ...readdirSync("src/ui").filter((name) => name.endsWith(".svelte")).map((name) => `src/ui/${name}`)];
const INPUTS = new Set(["input", "select", "textarea", "Field", "CommentBox"]);
/** Hidden behind a button, so nobody can point at them. */
const HIDDEN = ['type="file"'];
const lists = help as unknown as Record<string, Record<string, string | Record<string, string>>>;

interface Node { type?: string; name?: string; start: number; end: number; attributes?: Node[]; value?: unknown; [key: string]: unknown }

function check(source: string) {
  const inputs: string[] = [];
  const missing: string[] = [];
  const used: string[] = [];
  const literals = (text: string) => [...text.matchAll(/"(\w+)"/g)].map((match) => match[1]!);
  const tipOf = (node: Node): string | null => {
    const tip = node.attributes?.find((item) => item.name === "tip" || item.name === "data-tip");
    return tip ? source.slice(tip.start, tip.end) : null;
  };
  /** Keys a tooltip attribute can name, or an empty list when that cannot be told. */
  const keysOf = (tip: string): string[] => {
    const named = /\b(\w+_HELP)\[/.exec(tip)?.[1];
    if (named && lists[named]) return Object.values(lists[named]).flatMap((item) => (typeof item === "string" ? [item] : Object.values(item)));
    const direct = literals(tip);
    if (direct.length > 0) return direct;
    if (/^tip=\{item\.tip\}$/.test(tip)) return [...source.matchAll(/\btip: "(\w+)"/g)].map((match) => match[1]!);
    if (/LEVEL_HELP\[/.test(tip)) return literals(/LEVEL_HELP[^=]*= \{([^}]*)\}/.exec(source)?.[1] ?? "");
    // The panel's own `tip` prop. Its callers are checked.
    return /^data-tip=\{tip\}$/.test(tip) ? ["method"] : [];
  };
  const walk = (value: unknown, tip: string | null): void => {
    if (Array.isArray(value)) return value.forEach((item) => walk(item, tip));
    if (typeof value !== "object" || value === null) return;
    const node = value as Node;
    const own = node.attributes ? tipOf(node) : null;
    const now = own ?? tip;
    if (own) used.push(...keysOf(own));
    if (node.name && node.attributes && INPUTS.has(node.name)) {
      const text = source.slice(node.start, node.end);
      if (!HIDDEN.some((mark) => text.includes(mark))) {
        inputs.push(text);
        const keys = now ? keysOf(now) : [];
        if (keys.length === 0 || keys.some((key) => !(key in HELP))) missing.push(text.slice(0, 90));
      }
    }
    for (const [key, item] of Object.entries(node)) if (key !== "attributes") walk(item, now);
  };
  walk(parse(source, { modern: true }).fragment, null);
  return { inputs, missing, used };
}

describe("tooltips", () => {
  const found = files.map((file) => ({ file, ...check(readFileSync(file, "utf8")) }));

  it("exist for every input in every step", () => {
    expect(found.flatMap((item) => item.missing.map((text) => `${item.file}: ${text}`))).toEqual([]);
    const count = (name: string) => found.find((item) => item.file.endsWith(name))!.inputs.length;
    // Guards against the search finding nothing.
    expect(count("CircuitPanel.svelte")).toBeGreaterThanOrEqual(18);
    expect(count("ConduitPanel.svelte")).toBeGreaterThanOrEqual(13);
    expect(count("App.svelte")).toBe(6);
    expect(count("DrawingExport.svelte")).toBe(3);
    expect(count("DrawingsDialog.svelte")).toBe(5);
  });

  it("exist for every column and cable value that is listed in code", () => {
    for (const { id } of TABLE_KINDS) for (const column of columnsFor(id, "us")) expect(TABLE_HELP[id]?.[column.id], `${id} ${column.id}`).toBeDefined();
    for (const column of VENDOR_COLUMNS.slice(1)) expect(COLUMN_HELP[column.name], column.name).toBeDefined();
    for (const item of CABLE_VALUES) expect(CABLE_VALUE_HELP[item.key], item.key).toBeDefined();
  });

  it("are missed when an input has none or names an unknown entry", () => {
    for (const source of ["<label>A <input /></label>", '<label data-tip="nothing"><input /></label>', '<Field label="A" />', "{#if true}<select></select>{/if}", '<Field tip={somewhere} label="A" />']) {
      expect(check(source).missing, source).toHaveLength(1);
    }
    expect(check('<label data-tip="cover"><input /></label>').missing).toEqual([]);
  });

  it("cover the terms the spec names, and only use known entries", () => {
    for (const key of REQUIRED_TERMS) expect(HELP[key].length, key).toBeGreaterThan(20);
    expect(found.flatMap((item) => item.used).filter((key) => !(key in HELP))).toEqual([]);
    // Every other entry is shown somewhere.
    const used = new Set(found.flatMap((item) => item.used));
    const unused = Object.keys(HELP).filter((key) => !used.has(key));
    expect(unused).toEqual([]);
  });
});

describe("About panel", () => {
  it("shows the released version", () => {
    expect(ABOUT.appVersion).toBe((JSON.parse(readFileSync("package.json", "utf8")) as { version: string }).version);
    expect(ABOUT.versionText).toContain(ABOUT.appVersion);
    expect(readFileSync("site/index.html", "utf8")).toContain(`Version ${ABOUT.appVersion},`);
  });

  it("has the two support entries as plain links", () => {
    expect(ABOUT.support.map((item) => item.url)).toEqual(["https://x.com/kevinharbn", "https://buymeacoffee.com/DUCTool"]);
    const source = readFileSync("src/ui/About.svelte", "utf8");
    expect(source).toContain('<a href={item.url} target="_blank" rel="noopener noreferrer">');
    expect(source).not.toMatch(/<(iframe|img|script src|embed|object)\b|\{@html/);
  });
});
