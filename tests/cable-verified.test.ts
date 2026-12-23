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

it("a cable flagged as a likely misprint is refused, with the reason", () => {
  const row = { ...byId("SW-10000-500"), flags: ["suspected_vendor_typo:rdc_25C_ohm_kft"], data_warnings: ["The resistance looks wrong."] };
  const made = cableFromRow(row, { insulationRho: "350" });
  expect(made.ok ? "" : made.message).toBe("SW-10000-500 cannot be calculated. The resistance looks wrong.");
});

it("the four replaced values are used, and the cable with the misprinted resistance can be calculated", () => {
  const vfd = byId("SW-45451-14-580672");
  expect(vfd.rdc_25C_ohm_kft).toBe(byId("SW-10003-14").rdc_25C_ohm_kft);
  expect(cableFromRow(vfd, { insulationRho: "350", shieldRdc20: "1000 uOhm/ft" }).ok).toBe(true);
  expect(byId("SW-10020-700").overall_od_in).toBe(1.105);
  const now = [byId("SW-45451-1-677367"), byId("SW-10010-8")] as unknown as Record<string, number>[];
  expect(now[0]!.shield_od_in).toBeLessThan(now[0]!.overall_od_in!);
  expect(now[1]!.metal_weight_lb_kft).toBeLessThan(now[1]!.weight_lb_kft!);
});

it("a value that is not the one on the sheet always has a warning", () => {
  const changed = builtinCables.filter((row) => row.rdc_source || row.overall_od_source || row.shield_od_source || row.metal_weight_source || [row.cond_od_source, row.ins_od_source].some((source) => source && source.kind !== "calculated"));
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

it("the corrections log lists every value that is not the printed one, as the tool uses it", () => {
  const lines = readFileSync("data/cables/CORRECTIONS.md", "utf8").split("\n");
  const fields = [["cond_od_source", "cond_od_in", "Conductor diameter"], ["ins_od_source", "ins_od_in", "Diameter over insulation"], ["overall_od_source", "overall_od_in", "Overall diameter"], ["shield_od_source", "shield_od_in", "Diameter over shield"], ["metal_weight_source", "metal_weight_lb_kft", "Copper weight"], ["rdc_source", "rdc_25C_ohm_kft", "DC resistance"]] as const;
  let count = 0;
  for (const row of builtinCables as unknown as Record<string, unknown>[]) {
    for (const [source, field, name] of fields) {
      const from = row[source] as Record<string, unknown> | undefined;
      if (!from || (source === "ins_od_source" && from.printed_value_in == null)) continue;
      count += 1;
      const line = lines.find((item) => item.startsWith(`| \`${String(row.id)}\` | ${name}`));
      expect(line, `${String(row.id)} ${name}`).toBeTruthy();
      expect(line!.split("|").some((cell) => Number.parseFloat(cell) === row[field]), line).toBe(true);
    }
  }
  expect(lines.filter((line) => /^\| `[^`]+` \| (Conductor|Diameter|Overall|Copper|DC)/.test(line)).length).toBe(count + 1);
});
