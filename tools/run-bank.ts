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
  process.exitCode = file ? 0 : 1;
} else {
  let project: unknown;
  try {
    project = JSON.parse(stripJsonComments(readFileSync(resolve(file), "utf8"))) as unknown;
  } catch (err) {
    writeStdout(`${JSON.stringify({ ok: false, errors: [{ code: "JSON", message: err instanceof Error ? err.message : String(err) }] }, null, 2)}\n`, 1);
    project = null;
  }
  if (project != null) {
    const session = createSession();
    const opened = executeCommand(session, { command: "project.open", project });
    if (!opened.ok || !opened.banks?.length) {
      writeStdout(`${JSON.stringify(opened, null, 2)}\n`, 1);
    } else {
      const results = opened.banks.map((bank) => executeCommand(session, { command: "calc.run", bankId: bank.id }));
      const payload = results.length === 1
        ? results[0]
        : { ok: results.every((r) => r.ok), units: "si", results };
      const code = results.every((r) => r.ok && r.result?.final) ? 0 : 1;
      writeStdout(`${JSON.stringify(payload, null, 2)}\n`, code);
    }
  }
}

/**
 * Set the exit code and write stdout. Do not call process.exit() here: a pipe
 * that is not reading yet would truncate the buffer. If the write does not
 * fit, wait for drain; the process then ends on its own with exitCode.
 */
function writeStdout(text: string, code: number): void {
  process.exitCode = code;
  const flushed = process.stdout.write(text);
  if (!flushed) {
    process.stdout.once("drain", () => {
      // exitCode is already set. Nothing else is keeping the process alive.
    });
  }
}
