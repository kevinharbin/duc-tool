// SPDX-License-Identifier: GPL-3.0-only
/** Nominal cables and the conduit size help. */
import { describe, expect, it } from "vitest";
import { nominalWidestIn } from "../src/commands/register-cables.ts";
import { createSession, executeCommand, type CommandRequest, type Session } from "../src/commands/dispatch.ts";
import { builtinCables, checkedCableIds } from "../src/library/builtin.ts";
import { diametersWith, ductChecks, sizeFits } from "../src/library/duct-checks.ts";
import { NOMINAL_CHOICES } from "../src/library/nominal-choices.ts";
import { isNominalAsOffered, pickNominal, nominalCables, nominalGroups } from "../src/library/nominal.ts";
import { fillValues, offeredText } from "../src/library/offered-values.ts";
import { groupPlans, planOf } from "../src/ui/size-plan.ts";
import { rowsFor } from "../src/ui/tables/rows.ts";
import { bankLayout, rawBanks, type Raw } from "../src/schema/layout.ts";
import { editorLibrary } from "../src/commands/editor.ts";
import type { CableRow } from "../src/library/types.ts";
import { lowestOf } from "./nominal-rank.ts";

const all = nominalCables(builtinCables, checkedCableIds);
const send = (session: Session, request: CommandRequest) => {
  const answer = executeCommand(session, request);
  // A bank still being filled in reports what it lacks, but the change is made.
  expect(answer.ok || answer.changes != null, `${request.command}: ${JSON.stringify(answer.errors)}`).toBe(true);
  return answer;
};
const pick = (selection: Record<string, string>) => pickNominal(all, selection);
const LV = { voltage: "600 V", type: "Single conductors, XHHW-2", material: "Cu", size: "500 kcmil" };
const MV = { voltage: "15 kV", type: "Single conductors, tape shield", material: "Cu", size: "500 kcmil" };

function project(typeId = "sch40-pvc-6"): Session {
  const session = createSession();
  send(session, { command: "project.create", name: "T" });
  send(session, { command: "bank.create", name: "B", envelope: { width: "30", height: "30", topDepth: "36" } });
  send(session, { command: "conduit.add", bankId: bankIn(session).id, conduit: { typeId, x: "15", y: "15" } });
  return session;
}
const bankIn = (session: Session) => rawBanks(session.document!.raw)[0]!;

describe("nominal cables", () => {
  it("are the lowest rated of their kind, and every kind has one", () => {
    const groups = nominalGroups(builtinCables, checkedCableIds);
    expect(all.length).toBe(groups.length);
    const shared = groups.filter((group) => group.rows.length > 1);
    expect(shared.length).toBeGreaterThan(40);
    expect(shared.map((group) => lowestOf(group.rows).id).sort()).toEqual([...NOMINAL_CHOICES].sort());
  }, 60_000);

  it("are checked vendor rows, and leave out what has no nominal cable", () => {
    for (const { row } of all) expect(checkedCableIds.has(row.id), row.id).toBe(true);
    expect(new Set(all.map((item) => item.row.family))).not.toContain("L5");
    expect(new Set(all.map((item) => item.row.family))).not.toContain("M5");
    expect(all.filter((item) => item.row.cores === 4)).toHaveLength(31);
  });

  it("take four choices, with 133% insulation unless another is picked", () => {
    const state = pick(MV);
    expect(state.levels.map((level) => level.level)).toEqual(["voltage", "insulation", "type", "material", "size"]);
    expect(state.levels[1]!.selected).toBe("133%");
    expect(state.standsFor).toBeGreaterThan(3);
    const row = (id: string | null) => builtinCables.find((item) => item.id === id)!;
    expect(row(state.resolvedId).insulation_level_pct).toBe(133);
    expect(row(pick({ ...MV, insulation: "100%" }).resolvedId).insulation_level_pct).toBe(100);
    expect(pick({ voltage: "5/8 kV" }).levels[1]!.selected).toBe("5 kV at 133%, or 8 kV at 100%");
    // Low voltage has no insulation level to ask for.
    expect(pick(LV).levels.map((level) => level.level)).toEqual(["voltage", "type", "material", "size"]);
    expect(pick({}).levels[0]!.choices).toEqual(["600 V", "5/8 kV", "15 kV", "25 kV", "35 kV", "0.6/1 kV", "3.6/6 kV", "6/10 kV", "8.7/15 kV", "12/20 kV", "18/30 kV"]);
  });

  it("keep a lower choice only while it still exists", () => {
    expect(pick({ ...LV, material: "Al" }).levels.at(-1)!.selected).toBe("500 kcmil");
    expect(pick({ ...LV, size: "9 kcmil" }).resolvedId).toBeNull();
    expect(pick({ ...LV, voltage: "15 kV" }).resolvedId).toBeNull();
  });

  it("offer 35 kV copper at 133%", () => {
    const copper = { voltage: "35 kV", type: "Single conductors, tape shield", material: "Cu", size: "500 kcmil" };
    expect(pick(copper)).toMatchObject({ resolvedId: "SW-46702-500-890068", note: null });
  });

  it("never swap a choice for what is left", () => {
    // As if no sheet had copper at 133%.
    const gap = all.filter((item) => item.row.spec_number !== "SPEC 46702");
    const pick = (selection: Record<string, string>) => pickNominal(gap, selection);
    const copper = { voltage: "35 kV", type: "Single conductors, tape shield", material: "Cu", size: "500 kcmil" };
    const state = pick(copper);
    expect(state.levels.at(-1)).toMatchObject({ level: "material", selected: null, choices: ["Al"] });
    expect(state.resolvedId).toBeNull();
    expect(state.note).toBe("Copper is not built in for 35 kV at 133%. It is at 100%.");
    // Aluminum is not filled in either when no metal was chosen yet.
    expect(pick({ ...copper, material: "" }).resolvedId).toBeNull();
    expect(pick({ ...copper, material: "Al" }).resolvedId).not.toBeNull();
    expect(pick({ ...copper, material: "Al" }).note).toBeNull();
    expect(pick({ ...copper, insulation: "100%" })).toMatchObject({ note: null });
    expect(pick({ ...copper, insulation: "100%" }).resolvedId).not.toBeNull();
    // A three-conductor cable does not become single conductors.
    const three = pick({ ...copper, type: "Three-conductor cable, tape shield" });
    expect(three.levels.at(-1)).toMatchObject({ level: "type", selected: null });
    expect(three.note).toContain("choose again");
  });

  it("fill the same values whatever was chosen before", () => {
    const blank = { insulationRho: "", jacketRho: "", shieldRdc20: "" };
    const kinds = [...new Map(all.map((item) => [`${item.row.family}|${item.row.ins_material}|${item.row.jacket_material}`, item.row])).values()];
    expect(kinds.length).toBeGreaterThan(8);
    for (const from of kinds) for (const to of kinds) {
      if (from.id === to.id) continue;
      const direct = fillValues(null, to, blank, "us");
      expect(direct).toEqual(offeredText(to, "us"));
      expect(fillValues(from, to, fillValues(null, from, blank, "us"), "us"), `${from.id} to ${to.id}`).toEqual(direct);
    }
    // A cleared box stays clear for the same cable, and a jacket left blank on purpose stays blank for the next.
    const mv = builtinCables.find((row) => row.id === pick(MV).resolvedId)!;
    const other = builtinCables.find((row) => row.id === pick({ ...MV, size: "250 kcmil" }).resolvedId)!;
    expect(fillValues(mv, mv, blank, "us")).toEqual(blank);
    expect(fillValues(mv, other, { ...offeredText(mv, "us"), jacketRho: "" }, "us").jacketRho).toBe("");
  });

  it("are marked in the circuit, the run and the report until an exact cable replaces them", () => {
    const session = project();
    const bankId = bankIn(session).id;
    const conduitId = String((bankIn(session).bank.conduits as Raw[])[0]!.id);
    const chosen = send(session, { command: "cable.pick", nominal: true, selection: LV }).nominal!;
    expect(chosen.resolved!.id).toBe(chosen.resolvedId);
    const cableRow = { id: chosen.resolvedId!, nominal: true, ...offeredText(builtinCables.find((row) => row.id === chosen.resolvedId)!, "us") };
    send(session, { command: "circuit.add", bankId, conduitId, cableRow });
    const cable = () => (bankIn(session).bank.circuits as Raw[])[0]!.cable as Raw;
    expect(cable()).toMatchObject({ nominal: true, libraryId: chosen.resolvedId });
    send(session, { command: "soil.set", bankId, soil: { earthRho: "90 Ccm/W", concreteRho: "85 Ccm/W", ambientEarthC: 20 } });
    const run = () => send(session, { command: "calc.run", bankId });
    const says = "Circuit C1 uses a nominal cable";
    // The nominal cable is the lowest of its kind, so it is an assumption and not a warning.
    expect(run().warnings.map((issue) => issue.message).join(" ")).not.toContain("nominal");
    expect(run().assumptions!.join(" ")).toContain(says);
    const basis = () => rowsFor("cables", { conduits: [], circuits: bankIn(session).bank.circuits as Raw[], layout: null, units: "us", unvalidatedPaths: [] })[0]!.values.basis;
    expect(basis()).toBe("Nominal");
    const { html } = send(session, { command: "report.export", bankId }).report!;
    expect(html).toContain("Nominal, based on Southwire");
    expect(html.slice(html.indexOf("Assumptions and limitations"))).toContain(says);
    expect(html.split(says)).toHaveLength(2);
    // Another size typed in the tables, or an exact cable, is no longer the nominal one.
    send(session, { command: "circuit.update", bankId, id: "C1", cableRow: { ...cableRow, nominal: false } });
    expect(cable().nominal).toBeUndefined();
    expect(basis()).toBe("");
    expect(run().assumptions!.join(" ")).not.toContain("nominal");
  });

  it("are called conservative only while they are as offered", () => {
    const add = (row: CableRow, units: "us" | "si") => {
      const session = createSession();
      send(session, { command: "project.create", name: "P", units });
      send(session, { command: "bank.create", name: "B", envelope: { width: "40 in", height: "30 in", topDepth: "36 in" } });
      send(session, { command: "soil.set", soil: { earthRho: "90 Ccm/W", concreteRho: "55 Ccm/W", ambientEarthC: 20 } });
      send(session, { command: "conduit.add", conduit: { typeId: "sch40-pvc-8", x: "20 in", y: "15 in" } });
      send(session, { command: "circuit.add", conduitId: "D1", cableRow: { id: row.id, nominal: true, ...offeredText(row, units) } });
      return session;
    };
    const circuit = (session: Session) => (bankIn(session).bank.circuits as Raw[])[0]!;
    const offered = (session: Session, units: "us" | "si") => isNominalAsOffered(circuit(session), units, editorLibrary()!);
    for (const units of ["us", "si"] as const) for (const { row } of all) expect(offered(add(row, units), units), `${row.id} ${units}`).toBe(true);
    const lines = (session: Session) => send(session, { command: "calc.run" }).assumptions!.filter((line) => line.includes("nominal")).join(" ");
    const mv = all.find((item) => item.row.id === pick(MV).resolvedId)!.row;
    expect(lines(add(mv, "us"))).toContain("It is a conservative stand-in");
    for (const cableValues of [{ rdc20: "0.001 ohm/kft" }, { insulationRho: "200" }, { insulationLossFactor: "0" }, { shieldRdc20: "9000" }]) {
      const session = add(mv, "us");
      send(session, { command: "circuit.update", id: "C1", cableValues });
      expect(lines(session), JSON.stringify(cableValues)).toContain("Circuit C1 started from a nominal cable that no longer matches");
      expect(lines(session)).not.toContain("conservative stand-in");
    }
    // The loss values of an older file are marked on their own, and are higher.
    const older = structuredClone(circuit(add(mv, "us")));
    Object.assign(older.cable as Raw, { permittivity: 3, insulationLossFactor: 0.02, permittivitySource: "listed", insulationLossFactorSource: "listed" });
    expect(isNominalAsOffered(older, "us", editorLibrary()!)).toBe(true);
    // Another row is the nominal one now.
    expect(isNominalAsOffered(circuit(add(mv, "us")), "us", { ...editorLibrary()!, nominal: new Set() })).toBe(false);
  });

  it("cannot be claimed for another row", () => {
    const session = project();
    const other = builtinCables.find((row) => row.cores === 1 && !all.some((item) => item.row.id === row.id))!;
    const answer = executeCommand(session, { command: "circuit.add", bankId: bankIn(session).id, conduitId: String((bankIn(session).bank.conduits as Raw[])[0]!.id), cableRow: { id: other.id, nominal: true, insulationRho: "350" } });
    expect(answer.ok).toBe(false);
    expect(answer.errors[0]!.message).toContain("not a nominal cable");
  });
});

describe("conduit size help", () => {
  const IN = 0.0254;

  it("lists what clears fill and jam, by hand", () => {
    const sizes = sizeFits("sch40-pvc", [1 * IN, 1 * IN, 1 * IN]);
    const at = (size: string) => sizes.find((item) => item.type.tradeSize === size)!;
    // 3 × 1² / 3.068² = 31.9 %, and a jam ratio of 3.07 inside the band.
    expect(at("3").fillPercent).toBeCloseTo(31.87, 1);
    expect(at("3").jamRatio).toBeCloseTo(3.068, 3);
    expect(at("3").fits).toBe(false);
    expect(at("2-1/2").fits).toBe(false);
    expect(sizes.find((item) => item.fits)!.type.tradeSize).toBe("3-1/2");
    expect(sizeFits("sch40-pvc", [])).toEqual([]);
    expect(sizeFits("rgs", [IN]).some((item) => item.type.tradeSize === "8")).toBe(false);
  });

  it("foresees the fill that the added or changed cable gives", () => {
    const session = project();
    const bankId = bankIn(session).id;
    const conduitId = String((bankIn(session).bank.conduits as Raw[])[0]!.id);
    const ductOf = () => bankLayout(session.document!.raw, bankId)!.conduits.find((item) => item.id === conduitId)!;
    const fill = () => ductChecks(bankLayout(session.document!.raw, bankId)!).find((item) => item.conduitId === conduitId)!.fillPercent;
    const plan = (cable: { od: number; cores: number }, id: string | null, phases = 3) =>
      (100 * diametersWith(ductOf(), { diameterM: cable.od * IN, cores: cable.cores }, id, phases)!.reduce((sum, d) => sum + d * d, 0)) / ductOf().innerDiameterM ** 2;
    const rowOf = (selection: Record<string, string>) => { const row = builtinCables.find((item) => item.id === pick(selection).resolvedId)!; return { id: row.id, od: row.overall_od_in!, cores: Number(row.cores) }; };
    const add = (phases: number) => {
      const row = rowOf({ ...LV, size: phases === 3 ? "500 kcmil" : "4/0 AWG" });
      const wanted = plan(row, null, phases);
      send(session, { command: "circuit.add", bankId, conduitId, cableRow: { id: row.id, insulationRho: "350" }, ...(phases === 3 ? {} : { circuit: { phases, ...(phases === 1 ? { neutral: { currentCarrying: true, currentFraction: 1 } } : {}) } }) });
      expect(fill()).toBeCloseTo(wanted, 6);
    };
    add(3);
    add(1);
    add(2);
    send(session, { command: "circuit.update", bankId, id: "C1", circuit: { grounds: [{ count: 1, size: "2 AWG", material: "Cu", bare: true }] } });
    // The new cable takes the place of the old one, and the ground stays.
    for (const [id, next] of [["C1", rowOf({ ...LV, size: "250 kcmil" })], ["C2", rowOf({ ...LV, size: "1/0 AWG" })], ["C1", rowOf({ ...LV, type: "Three-conductor tray cable, XHHW-2", size: "4/0 AWG" })], ["C1", rowOf(LV)]] as const) {
      const wanted = plan(next, id);
      send(session, { command: "circuit.update", bankId, id, cableRow: { id: next.id, insulationRho: "350" } });
      expect(fill(), `${id} ${next.id}`).toBeCloseTo(wanted, 6);
    }
  });

  it("allows for the widest cable a nominal one stands for", () => {
    const session = project("sch40-pvc-2");
    const bankId = bankIn(session).id;
    const conduitId = String((bankIn(session).bank.conduits as Raw[])[0]!.id);
    const id = pick({ voltage: "600 V", type: "Three-conductor VFD cable", material: "Cu", size: "12 AWG" }).resolvedId!;
    const plan = () => planOf(bankLayout(session.document!.raw, bankId)!.conduits.find((item) => item.id === conduitId)!, bankIn(session).bank.circuits as Raw[]);
    const smallest = (diameters: number[] | null) => sizeFits("sch40-pvc", diameters!).find((item) => item.fits)!.type.tradeSize;
    send(session, { command: "circuit.add", bankId, conduitId, cableRow: { id, nominal: true, insulationRho: "350", shieldRdc20: "300" } });
    expect(plan().widestM![0]! / IN).toBeCloseTo(nominalWidestIn.get(id)!, 9);
    expect([smallest(plan().diametersM), smallest(plan().widestM)]).toEqual(["3/4", "1"]);
    // The exact cable is just as wide as its sheet says.
    send(session, { command: "circuit.update", bankId, id: "C1", cableRow: { id, insulationRho: "350", shieldRdc20: "300" } });
    expect(plan().widestM).toEqual(plan().diametersM);
  });

  it("puts alike conduits of a split circuit together", () => {
    const base = bankLayout(project().document!.raw, "B")!.conduits[0]!;
    const plan = (id: string, d: number, typeId = "sch40-pvc-4") => ({ conduits: [{ ...base, id, typeId }], diametersM: [d], widestM: [d] });
    const groups = groupPlans([plan("D1", 0.02), plan("D2", 0.02), plan("D3", 0.03), plan("D4", 0.02, "sch40-pvc-5")]);
    expect(groups.map((group) => group.conduits.map((item) => item.id))).toEqual([["D1", "D2"], ["D3"], ["D4"]]);
  });
});
