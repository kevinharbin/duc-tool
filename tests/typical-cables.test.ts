// SPDX-License-Identifier: GPL-3.0-only
/** Typical cables and the conduit size help. */
import { describe, expect, it } from "vitest";
import "../src/commands/register-cables.ts";
import { createSession, executeCommand, type CommandRequest, type Session } from "../src/commands/dispatch.ts";
import { builtinCables, checkedCableIds } from "../src/library/builtin.ts";
import { diametersWith, ductChecks, sizeFits } from "../src/library/duct-checks.ts";
import { TYPICAL_CHOICES } from "../src/library/typical-choices.ts";
import { pickTypical, typicalCables, typicalGroups } from "../src/library/typical.ts";
import { bankLayout, rawBanks, type Raw } from "../src/schema/layout.ts";
import { lowestOf } from "./typical-rank.ts";

const all = typicalCables(builtinCables, checkedCableIds);
const send = (session: Session, request: CommandRequest) => {
  const answer = executeCommand(session, request);
  // A bank still being filled in reports what it lacks, but the change is made.
  expect(answer.ok || answer.changes != null, `${request.command}: ${JSON.stringify(answer.errors)}`).toBe(true);
  return answer;
};
const pick = (selection: Record<string, string>) => pickTypical(all, selection);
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

describe("typical cables", () => {
  it("are the lowest rated of their kind, and every kind has one", () => {
    const groups = typicalGroups(builtinCables, checkedCableIds);
    expect(all.length).toBe(groups.length);
    const shared = groups.filter((group) => group.rows.length > 1);
    expect(shared.length).toBeGreaterThan(40);
    expect(shared.map((group) => lowestOf(group.rows).id).sort()).toEqual([...TYPICAL_CHOICES].sort());
  }, 60_000);

  it("are checked vendor rows, and leave out what has no typical cable", () => {
    for (const { row } of all) expect(checkedCableIds.has(row.id), row.id).toBe(true);
    expect(new Set(all.map((item) => item.row.family))).not.toContain("L5");
    expect(new Set(all.map((item) => item.row.family))).not.toContain("M5");
    expect(all.some((item) => item.row.cores === 4)).toBe(false);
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
    expect(pick({}).levels[0]!.choices).toEqual(["600 V", "5/8 kV", "15 kV", "25 kV", "35 kV"]);
  });

  it("keep a lower choice only while it still exists", () => {
    expect(pick({ ...LV, material: "Al" }).levels.at(-1)!.selected).toBe("500 kcmil");
    expect(pick({ ...LV, size: "9 kcmil" }).resolvedId).toBeNull();
    expect(pick({ ...LV, voltage: "15 kV" }).resolvedId).toBeNull();
  });

  it("are marked in the circuit, the run and the report until an exact cable replaces them", () => {
    const session = project();
    const bankId = bankIn(session).id;
    const conduitId = String((bankIn(session).bank.conduits as Raw[])[0]!.id);
    const chosen = send(session, { command: "cable.pick", typical: true, selection: LV }).typical!;
    expect(chosen.resolved!.id).toBe(chosen.resolvedId);
    const cableRow = { id: chosen.resolvedId!, typical: true, insulationRho: "350", jacketRho: "" };
    send(session, { command: "circuit.add", bankId, conduitId, cableRow });
    const cable = () => (bankIn(session).bank.circuits as Raw[])[0]!.cable as Raw;
    expect(cable()).toMatchObject({ typical: true, libraryId: chosen.resolvedId });
    send(session, { command: "soil.set", bankId, soil: { earthRho: "90 Ccm/W", concreteRho: "85 Ccm/W", ambientEarthC: 20 } });
    const codes = () => send(session, { command: "validate", bankId }).warnings.map((issue) => issue.code);
    expect(codes()).toContain("TYPICAL_CABLE");
    send(session, { command: "calc.run", bankId });
    expect(send(session, { command: "report.export", bankId }).report!.html).toContain("Typical, based on Southwire");
    // Another size typed in the tables, or an exact cable, is no longer the typical one.
    send(session, { command: "circuit.update", bankId, id: "C1", cableRow: { ...cableRow, typical: false } });
    expect(cable().typical).toBeUndefined();
    expect(codes()).not.toContain("TYPICAL_CABLE");
  });

  it("cannot be claimed for another row", () => {
    const session = project();
    const other = builtinCables.find((row) => row.cores === 1 && !all.some((item) => item.row.id === row.id))!;
    const answer = executeCommand(session, { command: "circuit.add", bankId: bankIn(session).id, conduitId: String((bankIn(session).bank.conduits as Raw[])[0]!.id), cableRow: { id: other.id, typical: true, insulationRho: "350" } });
    expect(answer.ok).toBe(false);
    expect(answer.errors[0]!.message).toContain("not a typical cable");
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
});
