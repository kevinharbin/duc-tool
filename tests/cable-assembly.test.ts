// SPDX-License-Identifier: GPL-3.0-only
import { describe, expect, it } from "vitest";
import "../src/commands/register-cables.ts";
import { createSession, executeCommand } from "../src/commands/dispatch.ts";
import { builtinCables } from "../src/library/builtin.ts";
import { coreAssemblyForRow } from "../src/library/core-assembly.ts";
import { EXTRA_LEVELS, levelValue, pickRows, SPEC_LEVELS } from "../src/library/picker.ts";

describe("built-in cable filler assembly", () => {
  it("maps every three-core and four-core row and leaves single conductors unmapped", () => {
    const three = builtinCables.filter((row) => row.cores === 3);
    expect(three.length).toBeGreaterThan(0);
    expect(three.every((row) => coreAssemblyForRow(row) != null)).toBe(true);
    expect(three.some((row) => coreAssemblyForRow(row) === "belted")).toBe(false);
    expect(builtinCables.filter((row) => row.cores === 1).every((row) => coreAssemblyForRow(row) == null)).toBe(true);
    expect(builtinCables.filter((row) => row.cores === 4).every((row) => coreAssemblyForRow(row) === "unscreened")).toBe(true);
  });

  it("maps per-core copper tape to screened and the other three-core rows to unscreened", () => {
    const m2 = builtinCables.filter((row) => row.family === "M2" && row.cores === 3);
    expect(m2.length).toBeGreaterThan(0);
    expect(m2.every((row) => coreAssemblyForRow(row) === "screened")).toBe(true);
    expect(m2.every((row) => row.shield_type === "copper tape")).toBe(true);
    const screened = builtinCables.filter((row) => coreAssemblyForRow(row) === "screened");
    expect(screened.every((row) => row.family === "M2" || row.family === "M8")).toBe(true);
    for (const family of ["L4", "L5", "L6"]) {
      const rows = builtinCables.filter((row) => row.family === family && row.cores === 3);
      expect(rows.length).toBeGreaterThan(0);
      expect(rows.every((row) => coreAssemblyForRow(row) === "unscreened")).toBe(true);
    }
    expect(coreAssemblyForRow(row("SW-46402-500-958330"))).toBe("screened");
    expect(coreAssemblyForRow(row("OKO-4-8-112-31-3805"))).toBe("unscreened");
    const overall = builtinCables.find((item) => item.cores === 3 && (item.shield_type ?? "").includes("overall"));
    expect(overall).toBeTruthy();
    expect(coreAssemblyForRow(overall!)).toBe("unscreened");
  });

  it("reports the assembly from the cable picker without a filler picker", () => {
    const session = createSession();
    const screened = executeCommand(session, { command: "cable.pick", selection: selectionFor(row("SW-46402-500-958330")) });
    expect(screened.picker?.resolved?.coreAssembly).toBe("screened");
    const unscreened = executeCommand(session, { command: "cable.pick", selection: selectionFor(row("OKO-4-8-112-31-3805")) });
    expect(unscreened.picker?.resolved?.coreAssembly).toBe("unscreened");
  });
});

function row(id: string) {
  const found = builtinCables.find((item) => item.id === id);
  if (!found) throw new Error(`missing library row ${id}`);
  return found;
}

function selectionFor(item: ReturnType<typeof row>): Record<string, string> {
  const selection: Record<string, string> = {};
  for (const level of SPEC_LEVELS) selection[level] = levelValue(item, level);
  let state = pickRows(builtinCables, selection, new Set());
  if (state.resolvedId === item.id) return selection;
  for (const level of EXTRA_LEVELS) {
    selection[level] = levelValue(item, level);
    state = pickRows(builtinCables, selection, new Set());
    if (state.resolvedId === item.id) return selection;
  }
  throw new Error(`picker did not resolve ${item.id}`);
}
