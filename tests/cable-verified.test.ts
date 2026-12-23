// SPDX-License-Identifier: GPL-3.0-only
/** Which built-in rows count as checked, and what the user is told about odd vendor data. */
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import "../src/commands/register-cables.ts";
import { createSession, executeCommand } from "../src/commands/dispatch.ts";
import { builtinCables } from "../src/library/builtin.ts";
import { cableFromRow } from "../src/library/to-cable.ts";
import { verifiedIds } from "../vite.cable-plugin.ts";

const recorded = (JSON.parse(readFileSync("data/cables/checks/verified.json", "utf8")) as { rows: Record<string, string> }).rows;
const rows = builtinCables as unknown as Parameters<typeof verifiedIds>[0];
const byId = (id: string) => builtinCables.find((row) => row.id === id)!;
const misprint = "SW-45451-14-580672";

it("a row counts as checked only while its values are the ones that were checked", () => {
  const row = rows.find((item) => item.id === "SW-10000-500")!;
  expect(verifiedIds([row], recorded)).toEqual([row.id]);
  for (const change of [{ rdc_25C_ohm_kft: 0.03 }, { cond_od_in: 0.8 }, { overall_od_in: null }, { revision_id: "new" }]) {
    expect(verifiedIds([{ ...row, ...change }], recorded), JSON.stringify(change)).toEqual([]);
  }
  expect(verifiedIds([{ ...row, id: "NEW-1" }], recorded)).toEqual([]);
});

it("the tool and the check script compare the same fields", () => {
  const list = (file: string, name: string) => new RegExp(`${name} ?= ?\\[(.*?)\\]`, "s").exec(readFileSync(file, "utf8"))![1]!.match(/[A-Za-z_0-9]+/g);
  expect(list("vite.cable-plugin.ts", "FINGERPRINT")).toEqual(list("data/cables/tools/fullcheck.py", "PRINT"));
});

it("a cable with a likely misprint is refused, with the reason", () => {
  const made = cableFromRow(byId(misprint), { insulationRho: "350", shieldRdc20: "1000 uOhm/ft" });
  expect(made.ok).toBe(false);
  expect(made.ok ? "" : made.message).toMatch(/cannot be calculated\. The sheet prints a DC resistance of 6\.659/);
});

it("a value that is not the one on the sheet always has a warning", () => {
  const changed = builtinCables.filter((row) => row.rdc_source || [row.cond_od_source, row.ins_od_source].some((source) => source && source.kind !== "calculated"));
  expect(changed.length).toBeGreaterThan(5);
  expect(changed.filter((row) => !row.data_warnings?.length).map((row) => row.id)).toEqual([]);
});

it("the picker and the report say what is odd about a cable", () => {
  const session = createSession();
  const run = (command: object) => executeCommand(session, command as never);
  run({ command: "project.create", name: "P" });
  run({ command: "bank.create", name: "North", envelope: { width: "24 in", height: "14 in", topDepth: "36 in" } });
  run({ command: "soil.set", soil: { earthRho: "90 Ccm/W", concreteRho: "80 Ccm/W", ambientEarthC: 20 } });
  run({ command: "conduit.add", conduit: { typeId: "sch40-pvc-6", x: "12 in", y: "7 in" } });
  expect(run({ command: "circuit.add", conduitId: "D1", cableRow: { id: "SW-10014-1000", insulationRho: "350" } }).errors).toEqual([]);
  run({ command: "calc.run", bankId: "North" });
  const { html } = run({ command: "report.export", bankId: "North" }).report!;
  expect(html).toContain("Circuit C1, cable SW-10014-1000: The conductor diameter is 1.060 in by Kevin Harbin");
});
