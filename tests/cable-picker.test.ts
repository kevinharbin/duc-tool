// SPDX-License-Identifier: GPL-3.0-only
import { describe, expect, it } from "vitest";
import "../src/commands/register-cables.ts";
import { createSession, executeCommand } from "../src/commands/dispatch.ts";
import { defaultAlpha, proximityFactor, scaleResistance, skinFactor } from "../src/engine/electrical.ts";
import { builtinCables, cableLibraryVersion, checkedCableIds } from "../src/library/builtin.ts";
import { EXTRA_LEVELS, levelValue, pickRows, rowLabel, SPEC_LEVELS } from "../src/library/picker.ts";
import { PLACEHOLDER_CABLES } from "../src/library/placeholder.ts";
import { computeRac } from "../src/library/rac.ts";
import { cableFromRow, rowProblem } from "../src/library/to-cable.ts";
import { solveBank } from "../src/engine/index.ts";
import { parseProject } from "../src/schema/parse.ts";

describe("cascading cable picker", () => {
  it("loads the built-in library as a versioned module", () => {
    expect(builtinCables).toHaveLength(722);
    expect(cableLibraryVersion).toBe("builtin-2026-12-24");
    expect(checkedCableIds.size).toBe(722);
    expect(new Set(builtinCables.map((row) => row.id)).size).toBe(722);
  });

  it("lists only values that exist above the current choice, with match counts", () => {
    const top = pickRows(builtinCables, {}, checkedCableIds);
    expect(top.nextLevel).toBe("family");
    expect(top.levels).toHaveLength(1);
    const familyCount = top.levels[0]!.choices.reduce((sum, choice) => sum + choice.count, 0);
    expect(familyCount).toBe(722);
    const l1 = top.levels[0]!.choices.find((choice) => choice.value === "L1");
    expect(l1?.count).toBe(builtinCables.filter((row) => row.family === "L1").length);

    const narrowed = pickRows(builtinCables, { family: "L1" }, checkedCableIds);
    expect(narrowed.nextLevel).toBe("voltageLevel");
    const voltages = new Set(builtinCables.filter((row) => row.family === "L1").map((row) => levelValue(row, "voltageLevel")));
    expect(narrowed.levels[1]!.choices.map((choice) => choice.value).sort()).toEqual([...voltages].sort());
    expect(narrowed.levels[1]!.choices.reduce((sum, choice) => sum + choice.count, 0)).toBe(l1?.count);
    expect(narrowed.levels[1]!.choices.some((choice) => choice.value.includes("15 kV"))).toBe(false);
  });

  it("resolves every built-in row to exactly that row", () => {
    let uniqueAtFive = 0;
    let neededExtra = 0;
    for (const row of builtinCables) {
      const selection: Record<string, string> = {};
      for (const level of SPEC_LEVELS) selection[level] = levelValue(row, level);
      let state = pickRows(builtinCables, selection, checkedCableIds);
      if (state.resolvedId === row.id) {
        uniqueAtFive += 1;
        expect(state.note).toBeNull();
        expect(state.levels.every((level) => !level.extra)).toBe(true);
        continue;
      }
      neededExtra += 1;
      for (const level of EXTRA_LEVELS) {
        selection[level] = levelValue(row, level);
        state = pickRows(builtinCables, selection, checkedCableIds);
        if (state.resolvedId != null) break;
      }
      expect(state.resolvedId).toBe(row.id);
      expect(state.matchCount).toBe(1);
      expect(state.note).toContain("more detail");
    }
    expect(uniqueAtFive).toBeGreaterThan(0);
    expect(neededExtra).toBeGreaterThan(0);
  });

  it("flags unchecked rows EXAMPLE DATA and keeps a checked row as vendor data", () => {
    const checked = builtinCables.find((row) => row.id === "SW-10000-4_0");
    expect(checked).toBeTruthy();
    const checkedPick = pickRows(builtinCables, selectionFor(checked!), checkedCableIds);
    expect(checkedPick.resolvedId).toBe("SW-10000-4_0");
    const session = createSession();
    const response = executeCommand(session, { command: "cable.pick", selection: selectionFor(checked!) });
    expect(response.ok).toBe(true);
    expect(response.picker?.resolved?.label).toBe("vendor");
    expect(response.picker?.resolved?.sourceTag).toContain("Southwire");
    expect(response.picker?.resolved?.sourceTag).not.toContain("EXAMPLE DATA");
    expect(response.picker?.resolved?.odIn).toBe(0.618);
    expect(response.picker?.resolved?.flags.some((flag) => flag === "EXAMPLE DATA")).toBe(false);

    expect(builtinCables.filter((row) => rowLabel(row, checkedCableIds) === "EXAMPLE DATA")).toEqual([]);
    expect(rowLabel(checked!, new Set())).toBe("EXAMPLE DATA");
    expect(rowLabel({ ...checked!, flags: ["suspected_vendor_typo:cond_od_in"] }, checkedCableIds)).toBe("EXAMPLE DATA");
  });

  it("computes Rac from Rdc(T)·(1+Ycs+Ycp) and flags a user override", () => {
    const row = builtinCables.find((item) => item.id === "SW-10000-4_0")!;
    const rac = computeRac(row);
    const rdcFt = scaleResistance(0.051 / 1000, defaultAlpha("Cu"), 25, 90);
    const ycs = skinFactor(rdcFt / 0.3048, 1, 60);
    expect(rac.computedRacOhmPerFt).toBeCloseTo(rdcFt * (1 + ycs), 12);
    expect(rac.ycp).toBe(0);
    expect(rac.flags).toContain("Ycp omitted: the phase spacing is not known");
    expect(rac.override).toBe(false);

    const spaced = computeRac(row, { spacingM: 0.02 });
    const ycp = proximityFactor(rdcFt / 0.3048, 1, 60, 0.512 * 0.0254, 0.02);
    expect(spaced.ycp).toBeCloseTo(ycp, 12);
    expect(spaced.computedRacOhmPerFt).toBeCloseTo(rdcFt * (1 + ycs + ycp), 12);
    expect(spaced.flags.some((flag) => flag.startsWith("Ycp omitted"))).toBe(false);

    const overridden = computeRac(row, { racOverrideOhmPerFt: 0.001 });
    expect(overridden.override).toBe(true);
    expect(overridden.racOhmPerFt).toBe(0.001);
    expect(overridden.flags).toContain("user override");
    expect(overridden.computedRacOhmPerFt).toBeCloseTo(rdcFt * (1 + ycs), 12);
  });

  it("shows the resistance of touching cables, the same as the run gives", () => {
    const session = createSession();
    const ids = ["SW-10000-500", ...["M1", "M2", "M5"].map((family) => builtinCables.find((row) => row.family === family && rowProblem(row) == null)!.id)];
    for (const id of ids) {
      const row = builtinCables.find((item) => item.id === id)!;
      const shown = executeCommand(session, { command: "cable.pick", selection: { ...selectionFor(row), id } }).picker?.resolved;
      expect(shown?.id).toBe(id);
      const made = cableFromRow(row, { insulationRho: "350", shieldRdc20: "1000 uOhm/ft" });
      if (!made.ok) throw new Error(made.message);
      const { cable, construction, overallDiameter } = made.value;
      const parsed = parseProject({
        fileType: "duc.dbank", schemaVersion: 1, project: { name: "P", units: "us" },
        banks: [{
          id: "B", name: "B", envelope: { width: "24 in", height: "24 in", topDepth: "36 in" }, ambientEarthC: 20, earthRho: "90 Ccm/W", concreteRho: "85 Ccm/W",
          conduits: [{ id: "D1", x: "12 in", y: "12 in", outerDiameter: "8.625 in", innerDiameter: "7.98 in", wallRho: "600 Ccm/W", metallic: false }],
          circuits: [{ id: "C1", conduitId: "D1", construction, phases: 3, loadFactor: 1, role: "solve-for", bonding: construction === "1/C" && cable.shield ? "single-point" : cable.shield ? "both-ends" : "none", cable, ...(overallDiameter ? { overallDiameter } : {}) }],
        }],
      });
      if (!parsed.ok) throw new Error(JSON.stringify(parsed.errors));
      const run = solveBank(parsed.banks[0]!, { b8Comparison: false }).normal!.conductors[0]!;
      expect(shown!.rac.ycp, id).toBeGreaterThan(0);
      expect(shown!.rac.ycp! / run.ycp, id).toBeCloseTo(1, 4);
      expect(shown!.rac.flags.some((flag) => flag.startsWith("Ycp"))).toBe(false);
    }
  });

  it("takes a 25 °C data sheet resistance to 20 °C before using the 20 °C coefficient", () => {
    expect(scaleResistance(1, 0.00393, 20, 25)).toBeCloseTo(1.01965, 12);
    expect(scaleResistance(1.01965, 0.00393, 25, 20)).toBeCloseTo(1, 12);
    expect(scaleResistance(1.01965, 0.00393, 25, 90)).toBeCloseTo(1.2751, 12);
  });

  it("labels an engineer Rdc as not vendor data and skips Rac when Rdc is absent", () => {
    const engineer = builtinCables.find((row) => row.id === "ENC-ALTHHN-3");
    expect(engineer?.rdc_source?.vendor_data).toBe(false);
    const flags = computeRac(engineer!).flags;
    expect(flags).toContain("Rdc is not vendor data");
    const missing = builtinCables.find((row) => row.rdc_25C_ohm_kft == null);
    expect(missing).toBeTruthy();
    const missingRac = computeRac(missing!);
    expect(missingRac.racOhmPerFt).toBeNull();
    expect(missingRac.flags).toContain("Rdc is not on this row; Rac was not computed");
  });

  it("works on the placeholder library and through the command with no project open", () => {
    const selection = {
      family: "L1",
      voltageLevel: "600 V",
      material: "Cu",
      configuration: "1/C",
      size: "12 AWG",
    };
    const state = pickRows(PLACEHOLDER_CABLES, selection, new Set());
    expect(state.resolvedId).toBe("EXAMPLE-L1-CU-12");
    expect(state.note).toBeNull();
    expect(state.levels).toHaveLength(5);
    const open = pickRows(PLACEHOLDER_CABLES, { family: "L1", voltageLevel: "600 V", material: "Cu", configuration: "1/C" }, new Set());
    const sizes = open.levels.at(-1)!.choices;
    expect(sizes.map((choice) => choice.value)).toEqual(["12 AWG", "4/0 AWG"]);
    expect(sizes.every((choice) => choice.exampleDataCount === choice.count)).toBe(true);

    const session = createSession();
    const response = executeCommand(session, {
      command: "cable.pick",
      library: "placeholder",
      selection,
      racOverrideOhmPerFt: 1,
    });
    expect(response.ok).toBe(true);
    expect(response.libraryVersion).toBe("placeholder-EXAMPLE-DATA");
    expect(response.libraryRowCount).toBe(3);
    expect(response.picker?.resolved?.label).toBe("EXAMPLE DATA");
    expect(response.picker?.resolved?.flags).toContain("user override");
    expect(response.picker?.resolved?.rac.racOhmPerFt).toBe(1);
    expect(response.picker?.resolved?.odIn).toBe(0.2);
  });
});

function selectionFor(row: (typeof builtinCables)[number]): Record<string, string> {
  const selection: Record<string, string> = {};
  for (const level of SPEC_LEVELS) selection[level] = levelValue(row, level);
  let state = pickRows(builtinCables, selection, checkedCableIds);
  if (state.resolvedId === row.id) return selection;
  for (const level of EXTRA_LEVELS) {
    selection[level] = levelValue(row, level);
    state = pickRows(builtinCables, selection, checkedCableIds);
    if (state.resolvedId === row.id) return selection;
  }
  return selection;
}
