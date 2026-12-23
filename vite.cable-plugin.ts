// SPDX-License-Identifier: GPL-3.0-only
/**
 * Serves the built-in cable rows as one virtual module.
 * The HTML build strips source URLs so the offline check sees no network address.
 * Vitest keeps the URLs; they are citation text, not requests.
 */
import { createHash } from "node:crypto";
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
      const verified = JSON.parse(readFileSync(join(dir, "checks/verified.json"), "utf8")) as { rows: Record<string, string> };
      const rows = files.flatMap((file) => (file as { rows: FingerprintRow[] }).rows);
      return `export default ${JSON.stringify({ files, verified: verifiedIds(rows, verified.rows) })}`;
    },
  };
}

/** The values tools/fullcheck.py compares with the vendor sheet. Keep this list the same as PRINT there. */
const FINGERPRINT = ["source_file", "page", "revision_date", "revision_id", "row_text", "cores", "cond_material", "cond_size", "cond_od_in", "ins_thk_mil", "ins_od_in", "ins_od_min_in", "ins_od_max_in", "ins_shield_od_in", "shield_type", "shield_tape_thk_mil", "shield_od_in", "armor_od_in", "jacket_thk_mil", "overall_od_in", "rdc_25C_ohm_kft", "temp_normal_C", "temp_emerg_C"];

type FingerprintRow = Record<string, unknown> & { id: string };

function fingerprint(row: FingerprintRow): string {
  const values = FINGERPRINT.map((key) => {
    const value = row[key];
    return value == null ? "" : typeof value === "number" ? String(Number(value.toPrecision(10))) : String(value);
  });
  return createHash("sha256").update(values.join("|")).digest("hex").slice(0, 16);
}

/** Rows that passed the sheet check and have not changed since. */
export function verifiedIds(rows: FingerprintRow[], recorded: Record<string, string>): string[] {
  return rows.filter((row) => recorded[row.id] === fingerprint(row)).map((row) => row.id);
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
