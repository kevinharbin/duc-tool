// SPDX-License-Identifier: GPL-3.0-only
/** Four-conductor cable, single-phase circuits on multiconductor cable, and the neutral current. All values are made up unless a library row is named. */
import { describe, expect, it } from "vitest";
import "../src/commands/register-cables.ts";
import { createSession, executeCommand, type CommandRequest, type Session } from "../src/commands/dispatch.ts";
import { solveBank } from "../src/engine/index.ts";
import { coreInteriorRises, threeCoreInteriorResistance } from "../src/engine/three-core.ts";
import { builtinCables } from "../src/library/builtin.ts";
import { cableFromRow } from "../src/library/to-cable.ts";
import { checkVendorRow } from "../src/library/vendor-csv.ts";
import { cableSection } from "../src/schema/cable-section.ts";
import { bankLayout, rawBanks, type Raw } from "../src/schema/layout.ts";
import { parseProject } from "../src/schema/parse.ts";

const CABLE = { material: "Cu", rdc20: "20 uOhm/ft", conductorDiameter: "0.8 in", insulationOuterDiameter: "0.95 in", jacketThickness: "0.08 in", insulationRho: "450 Ccm/W", jacketRho: "650 Ccm/W", tempNormalC: 90 };
const project = (circuit: Raw = {}, bank: Raw = {}) => parseProject({
  fileType: "duc.dbank", schemaVersion: 1, project: { name: "T", units: "us" },
  banks: [{
    id: "B", name: "B", solveMode: "B", ambientEarthC: 20, earthRho: "90 Ccm/W", concreteRho: "55 Ccm/W",
    envelope: { width: "20 in", height: "14 in", topDepth: "36 in" },
    conduits: [{ id: "D1", x: "10 in", y: "7 in", innerDiameter: "4 in", wallThickness: "0.25 in", wallRho: "650 Ccm/W", metallic: false }],
    circuits: [{ id: "C1", conduitId: "D1", role: "solve-for", loadFactor: 1, phases: 3, construction: "3/C", overallDiameter: "2.1 in", cable: CABLE, ...circuit }],
    ...bank,
  }],
});
const FOUR = { construction: "4/C", overallDiameter: "2.46 in" };
const loaded = (fields: Raw) => ({ neutral: { currentCarrying: true, ...fields } });

function solve(circuit: Raw = {}, bank: Raw = {}) {
  const parsed = project(circuit, bank);
  if (!parsed.ok) throw new Error(parsed.errors.map((issue) => issue.message).join(" "));
  const normal = solveBank(parsed.banks[0]!).normal;
  if (!normal) throw new Error("no result");
  return { normal, amps: normal.circuits[0]!.currentA!, at: (phase: string) => normal.conductors.find((item) => item.phase === phase) };
}
const codes = (circuit: Raw, bank: Raw = {}) => {
  const parsed = project(circuit, bank);
  return parsed.ok ? solveBank(parsed.banks[0]!).errors.map((issue) => issue.code) : parsed.errors.map((issue) => issue.code);
};

describe("heat between the cores of one cable", () => {
  const section = { conductorRadius: 0.4, insulationRadius: 0.475, coreRadius: 0.475, boreRadius: 1.15, outerRadius: 1.23, insulationRho: 4.5, fillerRho: 10, jacketRho: 6.5, tapeThickness: 0, outside: { film: 5 } };
  it("gives the three-core resistance when the cores are alike", () => {
    const rises = coreInteriorRises(section, 3);
    expect(rises.reduce((sum, rise) => sum + rise, 0) / 3).toBeCloseTo(threeCoreInteriorResistance(section), 5);
    expect(rises[1]).toBeCloseTo(rises[2]!, 9);
  });

  it("raises a core most by its own heat, and the one across least", () => {
    const [own, beside, across] = coreInteriorRises(section, 4) as [number, number, number, number];
    expect(own).toBeGreaterThan(beside);
    expect(beside).toBeGreaterThan(across);
  });
});

describe("single-phase circuits on a 3/C cable", () => {
  it("rate above three phases, and equal them once the neutral is fully loaded", () => {
    const three = solve();
    const two = solve({ phases: 2 });
    expect(two.normal.conductors).toHaveLength(2);
    expect(two.amps).toBeGreaterThan(three.amps * 1.1);
    // Fewer than the √(3/2) of the heat alone, because the two sit closer to their own heat.
    expect(two.amps).toBeLessThan(three.amps * Math.sqrt(1.5));
    expect(solve({ phases: 2, ...loaded({ currentFraction: 1 }) }).amps).toBeCloseTo(three.amps, 1);
  });

  it("use one conductor for the return of a line to neutral circuit", () => {
    const one = solve({ phases: 1, ...loaded({ currentFraction: 1 }) });
    expect(one.normal.conductors.map((item) => item.phase)).toEqual(["A", "N"]);
    expect(one.at("N")!.currentA).toBeCloseTo(one.amps, 6);
    expect(one.amps / solve({ phases: 2 }).amps).toBeGreaterThan(0.99);
  });

  it("refuse what the cable or the method cannot do", () => {
    expect(codes(loaded({ currentFraction: 1 }))).toContain("NEUTRAL_CORE");
    const shield = { form: "tape", thickness: "0.005 in", meanDiameter: "0.96 in", rdc20: "800 uOhm/ft" };
    expect(codes({ phases: 2, bonding: "single-point", cable: { ...CABLE, shield } })).toContain("PHASES");
    expect(codes({ ...FOUR, bonding: "single-point", cable: { ...CABLE, shield } })).toContain("SHIELD");
    expect(codes({ phases: 2 }, { method: "iec-style" })).toContain("IEC_SCOPE");
    expect(codes(FOUR, { method: "iec-style" })).toContain("IEC_SCOPE");
    expect(codes({}, { method: "iec-style" })).toEqual([]);
  });
});

describe("the neutral current", () => {
  it("lowers the rating as it grows, and every conductor stays within the limit", () => {
    const rated = [0, 0.5, 1, 1.5].map((currentFraction) => solve({ ...FOUR, ...loaded({ currentFraction }) }));
    for (let i = 1; i < rated.length; i++) expect(rated[i]!.amps).toBeLessThan(rated[i - 1]!.amps);
    for (const { normal } of rated) expect(Math.max(...normal.conductors.map((item) => item.temperatureC ?? NaN))).toBeCloseTo(90, 1);
    expect(rated[3]!.at("N")!.temperatureC).toBeCloseTo(90, 1);
    expect(solve(FOUR).amps).toBeCloseTo(rated[0]!.amps, 1);
  });

  it.each([["4/C", FOUR], ["1/C", { construction: "1/C" }]] as const)("gives one answer in amps and in percent, %s", (_, cable) => {
    const percent = solve({ ...cable, ...loaded({ currentFraction: 0.4 }) });
    const amps = solve({ ...cable, ...loaded({ currentA: percent.amps * 0.4 }) });
    expect(amps.amps).toBeCloseTo(percent.amps, 1);
    expect(amps.at("N")!.currentA).toBeCloseTo(percent.amps * 0.4, 6);
    expect(amps.at("N")!.temperatureC).toBeCloseTo(percent.at("N")!.temperatureC ?? NaN, 1);
  });

  it("stays at the entered amps in every solve mode", () => {
    for (const solveMode of ["A", "B", "C", "D"]) expect(solve({ ...FOUR, currentA: 200, ...loaded({ currentA: 120 }) }, { solveMode }).at("N")!.currentA).toBe(120);
  });

  it("is not given twice, or in amps for a line to neutral circuit", () => {
    expect(codes({ ...FOUR, ...loaded({ currentA: 50, currentFraction: 0.5 }) })).toContain("NEUTRAL_CURRENT");
    expect(codes({ ...FOUR, phases: 1, ...loaded({ currentA: 50 }) })).toContain("NEUTRAL_CURRENT");
    expect(codes({ ...FOUR, ...loaded({ currentA: -5 }) }).length).toBeGreaterThan(0);
  });
});

describe("four-conductor cable in the library and the editor", () => {
  const rowId = "SW-45258-500-672240";
  const entry = { insulationRho: "350", jacketRho: "500" };
  const send = (session: Session, request: CommandRequest) => executeCommand(session, request);
  const bankOf = (session: Session) => rawBanks(session.document!.raw)[0]!;
  const circuitOf = (session: Session) => (bankOf(session).bank.circuits as Raw[])[0]!;
  function opened(cableRow: string, circuit?: Raw): Session {
    const session = createSession();
    send(session, { command: "project.create", name: "T" });
    send(session, { command: "bank.create", name: "B", envelope: { width: "30", height: "30", topDepth: "36" } });
    send(session, { command: "conduit.add", bankId: bankOf(session).id, conduit: { typeId: "sch40-pvc-6", x: "15", y: "15" } });
    const added = send(session, { command: "circuit.add", bankId: bankOf(session).id, conduitId: String((bankOf(session).bank.conduits as Raw[])[0]!.id), cableRow: { id: cableRow, ...entry }, ...(circuit ? { circuit } : {}) } as CommandRequest);
    expect(added.changes, JSON.stringify(added.errors)).not.toBeNull();
    return session;
  }

  it("rates every 4/C row with the sizes it needs", () => {
    const four = builtinCables.filter((row) => row.cores === 4);
    const made = four.map((row) => cableFromRow(row, entry)).filter((item) => item.ok);
    expect(made).toHaveLength(51);
    for (const item of made) expect(item.value).toMatchObject({ construction: "4/C", shielded: false });
  });

  it("draws four cores inside the jacket", () => {
    const session = opened(rowId);
    const item = bankOf(session);
    const cable = bankLayout(session.document!.raw, item.id)!.conduits[0]!.cables[0]!;
    expect(cable.section!.cores).toHaveLength(4);
    expect(cable.section!.note).toContain("Four insulated copper conductors");
    for (const core of cable.section!.cores) expect(Math.hypot(core.xM, core.yM) + core.diameterM / 2).toBeLessThanOrEqual(cable.section!.boreM / 2 + 1e-4);
    expect(cableSection({ ...circuitOf(session), construction: "3/C" }, cable.diameterM, "us")!.cores).toHaveLength(3);
  });

  it("keeps the neutral load when a circuit moves to a 4/C cable, and drops it on a 3/C one", () => {
    const single = "SW-10012-500";
    const session = opened(single, { neutral: { currentCarrying: true, currentFraction: "60%", outerDiameter: "1 in" } });
    expect((circuitOf(session).neutral as Raw).currentFraction).toBe(0.6);
    const bankId = bankOf(session).id;
    send(session, { command: "circuit.update", bankId, id: "C1", cableRow: { id: rowId, ...entry } } as CommandRequest);
    expect(circuitOf(session)).toMatchObject({ construction: "4/C", neutral: { currentCarrying: true, currentFraction: 0.6 } });
    expect((circuitOf(session).neutral as Raw).outerDiameter).toBeUndefined();
    send(session, { command: "circuit.update", bankId, id: "C1", cableRow: { id: "SW-45252-500-583697", ...entry } } as CommandRequest);
    expect(circuitOf(session).construction).toBe("3/C");
    expect(circuitOf(session).neutral ?? null).toBeNull();
  });

  it("takes a 4/C project row, and not one with shields", () => {
    const row = {
      type_id: "MY-4", status: "draft", voltage_kV: "0.6", cores: "4", cond_material: "Cu", cond_size: "500 kcmil", cond_area_kcmil: "500", stranding: "Class B", cond_od_in: "0.8", ins_material: "XLPE", ins_thk_in: "0.08",
      shield_type: "none", jacket_material: "PVC", jacket_thk_in: "0.11", overall_od_in: "2.6", rdc_20C_ohm_kft: "0.0216", temp_normal_C: "90",
    };
    expect(checkVendorRow(row).errors.filter((issue) => issue.column === "cores" || issue.column === "overall_od_in" || issue.column === "rdc_20C_ohm_kft")).toEqual([]);
    expect(checkVendorRow({ ...row, shield_type: "tape" }).errors.map((issue) => issue.column)).toContain("shield_type");
  });
});
