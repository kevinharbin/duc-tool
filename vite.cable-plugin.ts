// SPDX-License-Identifier: GPL-3.0-only
/**
 * Serves the built-in cable rows as one virtual module.
 * The HTML build strips source URLs so the offline check sees no network address.
 * Vitest keeps the URLs; they are citation text, not requests.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { Plugin } from "vite";

const VIRTUAL_ID = "virtual:duc-cables";
const RESOLVED_ID = "\0virtual:duc-cables";

export function cableBundlePlugin(options: { stripUrls: boolean }): Plugin {
  return {
    name: "duc-cables",
    resolveId(id) {
      if (id === VIRTUAL_ID) return RESOLVED_ID;
      return null;
    },
    load(id) {
      if (id !== RESOLVED_ID) return null;
      const dir = join(process.cwd(), "data/cables");
      const names = readdirSync(dir)
        .filter((name) => /^[LM]\d+\.json$/.test(name))
        .sort();
      const files = names.map((name) => {
        const data = JSON.parse(readFileSync(join(dir, name), "utf8")) as unknown;
        if (options.stripUrls) scrubUrls(data);
        return data;
      });
      const checks = readFileSync(join(dir, "CHECKS.md"), "utf8");
      return `export default ${JSON.stringify({ files, checks })}`;
    },
  };
}

function scrubUrls(value: unknown): void {
  if (Array.isArray(value)) {
    value.forEach(scrubUrls);
    return;
  }
  if (!value || typeof value !== "object") return;
  const record = value as Record<string, unknown>;
  for (const key of Object.keys(record)) {
    if (key === "source_url") {
      delete record[key];
      continue;
    }
    const child = record[key];
    if (typeof child === "string") record[key] = child.replace(/https?:\/\/\S+/gi, "");
    else scrubUrls(child);
  }
}
