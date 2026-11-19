// SPDX-License-Identifier: GPL-3.0-only
/**
 * Headless runner.
 *   node dist-cli/run-bank.js <bank.json>
 * Reads a project JSON file (// comments allowed), runs Neher-McGrath on
 * every bank, and prints JSON on stdout. Exit code 1 when any bank is not final.
 */

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { createSession, executeCommand } from "../src/commands/dispatch.ts";
import { stripJsonComments } from "../src/schema/parse.ts";

const file = process.argv[2];
if (!file || file === "--help" || file === "-h") {
  process.stderr.write("Usage: node dist-cli/run-bank.js <bank.json>\n");
  process.exit(file ? 0 : 1);
}

let project: unknown;
try {
  project = JSON.parse(stripJsonComments(readFileSync(resolve(file), "utf8"))) as unknown;
} catch (err) {
  process.stdout.write(`${JSON.stringify({ ok: false, errors: [{ code: "JSON", message: err instanceof Error ? err.message : String(err) }] }, null, 2)}\n`);
  process.exit(1);
}

const session = createSession();
const opened = executeCommand(session, { command: "project.open", project });
if (!opened.ok || !opened.banks?.length) {
  process.stdout.write(`${JSON.stringify(opened, null, 2)}\n`);
  process.exit(1);
}

const results = opened.banks.map((bank) => executeCommand(session, { command: "calc.run", bankId: bank.id }));
const payload = results.length === 1
  ? results[0]
  : { ok: results.every((r) => r.ok), units: "si", results };
process.stdout.write(`${JSON.stringify(payload, null, 2)}\n`);
process.exit(results.every((r) => r.ok && r.result?.final) ? 0 : 1);
