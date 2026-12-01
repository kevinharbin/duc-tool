// SPDX-License-Identifier: GPL-3.0-only
/**
 * Run the headless CLI on every JSON file under a directory and write the
 * outputs to one JSON file. The script holds no case data.
 *
 *   npm run drift -- <cases-dir> <output.json>
 */

import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const casesDir = process.argv[2];
const outputPath = process.argv[3];

if (!casesDir || !outputPath || casesDir === "--help" || casesDir === "-h") {
  process.stderr.write("Usage: npm run drift -- <cases-dir> <output.json>\n");
  process.exit(1);
}

const cli = join(root, "dist-cli", "run-bank.js");
if (!existsSync(cli)) {
  process.stderr.write("dist-cli/run-bank.js is missing. Run npm run build:cli first.\n");
  process.exit(1);
}

const rootDir = resolve(casesDir);
const skip = new Set(["node_modules", "dist", "dist-cli"]);

function walk(dir, found) {
  let entries;
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch (err) {
    process.stderr.write(`${dir}: ${err instanceof Error ? err.message : String(err)}\n`);
    process.exit(1);
  }
  for (const entry of entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))) {
    if (skip.has(entry.name)) continue;
    const path = join(dir, entry.name);
    if (entry.isDirectory()) walk(path, found);
    else if (entry.isFile() && entry.name.endsWith(".json")) found.push(path);
  }
}

const files = [];
walk(rootDir, files);

const cases = [];
for (const file of files) {
  const child = spawnSync(process.execPath, [cli, file], {
    cwd: root,
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  });
  let result = null;
  let parseError = null;
  if (child.stdout) {
    try {
      result = JSON.parse(child.stdout);
    } catch (err) {
      parseError = err instanceof Error ? err.message : String(err);
    }
  }
  const row = {
    file: relative(rootDir, file),
    exitCode: child.status,
    result,
  };
  if (parseError) row.parseError = parseError;
  if (parseError && child.stdout) row.stdout = child.stdout;
  if (child.stderr) row.stderr = child.stderr;
  if (child.error) row.spawnError = child.error.message;
  cases.push(row);
}

const outFile = resolve(outputPath);
mkdirSync(dirname(outFile), { recursive: true });
writeFileSync(outFile, `${JSON.stringify({ cases }, null, 2)}\n`);
process.stderr.write(`Wrote ${cases.length} case ${cases.length === 1 ? "output" : "outputs"} to ${outFile}\n`);
