// SPDX-License-Identifier: GPL-3.0-only
/** Dielectric loss of shielded cable. From 25 kV up since 2026-12-24, at every voltage since 2026-12-30. */
import { describe, expect, it } from "vitest";
import "../src/commands/register-cables.ts";
import { createSession, executeCommand, type CommandRequest, type Session } from "../src/commands/dispatch.ts";
import { libraryUpdateWrites, type RowSource } from "../src/commands/data-snapshot.ts";
import { builtinCables } from "../src/library/builtin.ts";
import { cableFromRow } from "../src/library/to-cable.ts";
import { parseProject } from "../src/schema/parse.ts";
import { rawBanks, rawList, type Raw } from "../src/schema/layout.ts";

const run = (session: Session, request: CommandRequest) => executeCommand(session, request);
function must(session: Session, request: CommandRequest) {
  const done = run(session, request);
  if (done.errors.length && !done.changes) throw new Error(done.errors[0]!.message);
  return done;
}
function bank(ids: string[], circuit: Raw = {}): Session {
  const session = createSession();
  must(session, { command: "project.create", project: { name: "Loss", units: "us" } } as CommandRequest);
  must(session, { command: "bank.create", name: "B", envelope: { width: "30", height: "30", topDepth: "36" } });
  must(session, { command: "soil.set", soil: { earthRho: "90", concreteRho: "60", ambientEarthC: "20" } });
  ids.forEach((id, i) => {
    must(session, { command: "conduit.add", conduit: { typeId: "sch40-pvc-6", x: String(8 + 14 * (i % 2)), y: String(8 + 14 * Math.floor(i / 2)) } } as CommandRequest);
    must(session, { command: "circuit.add", conduitId: `D${i + 1}`, cableRow: { id, insulationRho: "500", jacketRho: "500", shieldRdc20: "50" }, circuit });
  });
  return session;
}
function solve(session: Session) {
  const done = run(session, { command: "calc.run" });
  if (!done.result?.normal?.final) throw new Error(done.errors[0]?.message ?? "no result");
  return done.result.normal;
}
const codes = (session: Session) => solve(session).warnings.map((issue) => issue.code);
const cableOf = (session: Session, i = 0) => rawList(rawBanks(session.document!.raw)[0]!.bank.circuits)[i]!.cable as Raw;
const watts = (session: Session) => parseProject(session.document!.raw).banks[0]!.circuits[0]!.dielectricWPerM;
const BIG = "SW-46701-1000-608992";
const change = (session: Session, cableValues: Raw) => run(session, { command: "circuit.update", id: "C1", cableValues } as CommandRequest);

describe("dielectric loss", () => {
  it("is 2πf C U0² tan δ of the insulation alone, and shows in the report", () => {
    const session = bank([BIG]);
    // C = 2π ε0 ε / ln(D/d), with 1.863 in over the insulation and 345 mil of it.
    const farads = (2 * Math.PI * 8.8541878e-12 * 3.2) / Math.log(1.863 / 1.173);
    expect(watts(session)).toBeCloseTo(377 * farads * (35000 ** 2 / 3) * 0.008, 3);
    const report = solve(session);
    expect(report.assumptions.join()).toContain("0.144 W/ft in each phase, at the rated 35 kV");
    expect(report.exampleData.map((item) => item.quantity)).not.toContain("dielectricLoss");
    const html = run(session, { command: "report.export" }).report!.html;
    expect(html).toContain("dielectric loss of 0.144 W/ft");
    expect(html).toContain("Circuit C1: insulation permittivity and loss factor are typical values for the material from the Southwire Power Cable Manual");
  });

  it("matches the capacitive reactance on the Southwire EPR sheets with a permittivity of 3", () => {
    // Printed MΩ·1000 ft at 60 Hz.
    for (const [spec, size, printed] of [["SPEC 46701", "1/0 AWG", 0.052], ["SPEC 46701", "1000 kcmil", 0.024], ["SPEC 46702", "1/0 AWG", 0.059], ["SPEC 46702", "1000 kcmil", 0.028], ["SPEC 46709", "1/0 AWG", 0.055], ["SPEC 46710", "1/0 AWG", 0.061], ["SPEC 46501", "1/0 AWG", 0.043], ["SPEC 46509", "250 kcmil", 0.034]] as const) {
      const row = builtinCables.find((item) => item.spec_number === spec && item.cond_size === size)!;
      const made = cableFromRow(row, { insulationRho: "500", shieldRdc20: "50" });
      if (!made.ok) throw new Error(made.message);
      const [outer, inner] = [made.value.cable.dielectricOuterDiameter, made.value.cable.dielectricInnerDiameter].map((value) => parseFloat(String(value)));
      const faradsPerFt = ((2 * Math.PI * 8.8541878e-12 * 3) / Math.log(outer! / inner!)) * 0.3048;
      expect(1 / (377 * faradsPerFt * 1000) / 1e6).toBeCloseTo(printed, 2.7);
    }
  });

  it("is steady heat, so at 0 A the cable is as warm at any load factor", () => {
    const at = (loadFactor: string) => {
      const session = bank([BIG, BIG, BIG], { loadFactor, currentA: "0", role: "fixed-current" });
      must(session, { command: "bank.update", bank: { solveMode: "C" } });
      return solve(session);
    };
    const [full, half] = [at("1"), at("0.5")];
    expect(full.circuits[0]!.temperatureC!).toBeGreaterThan(21);
    half.circuits.forEach((item, i) => expect(item.temperatureC!).toBeCloseTo(full.circuits[i]!.temperatureC!, 6));
    // One bank alone by hand: half the insulation and the jacket, then three cables through the gap, duct and earth.
    const alone = bank([BIG], { loadFactor: "0.5", currentA: "0", role: "fixed-current" });
    must(alone, { command: "bank.update", bank: { solveMode: "C" } });
    const { losses, thermal, temperatureC } = solve(alone).conductors[0]!;
    const w = losses.dielectricWPerFt!;
    expect(w).toBeCloseTo(0.1444, 3);
    const outside = temperatureC! - 20 - w * (0.5 * thermal.ri.thermalOhmFoot + thermal.rj.thermalOhmFoot) - w * (thermal.rsd.thermalOhmFoot + thermal.rd.thermalOhmFoot);
    // The earth term is the one that a load factor of 1 has.
    const steady = bank([BIG], { loadFactor: "1", currentA: "0", role: "fixed-current" });
    must(steady, { command: "bank.update", bank: { solveMode: "C" } });
    expect(outside).toBeCloseTo(w * solve(steady).conductors[0]!.thermal.re.thermalOhmFoot, 2);
  });

  it("lowers the ampacity, more so in a full bank, and the result gives back the limit", () => {
    const loss = (ids: string[], extra: Raw = {}) => {
      const session = bank(ids, extra);
      const counted = solve(session);
      ids.forEach((_, i) => must(session, { command: "circuit.update", id: `C${i + 1}`, cableValues: { insulationLossFactor: "0" } } as CommandRequest));
      const without = solve(session);
      expect(codes(session)).not.toContain("DIELECTRIC_LOSS");
      return 1 - counted.circuits[0]!.currentA! / without.circuits[0]!.currentA!;
    };
    const [one, four] = [loss([BIG]), loss([BIG, BIG, BIG, BIG])];
    expect(one).toBeGreaterThan(0.005);
    expect(four).toBeGreaterThan(1.5 * one);

    const session = bank([BIG, BIG, BIG], { loadFactor: "0.6" });
    const amps = solve(session).circuits.map((item) => item.currentA!);
    amps.forEach((value, i) => must(session, { command: "circuit.update", id: `C${i + 1}`, circuit: { currentA: String(value) } }));
    must(session, { command: "bank.update", bank: { solveMode: "C" } });
    expect(Math.max(...solve(session).circuits.map((item) => item.temperatureC!))).toBeCloseTo(105, 1);
  });

  it("is counted for all shielded cable, at the higher of two printed ratings, and not for a neutral or unshielded cable", () => {
    const kv = new Set<unknown>();
    let shielded = 0;
    for (const row of builtinCables) {
      const made = cableFromRow(row, { insulationRho: "500", jacketRho: "500", shieldRdc20: "50" });
      if (!made.ok) continue;
      if (!made.value.shielded) {
        expect(made.value.cable.insulationLossFactor, row.id).toBeUndefined();
        continue;
      }
      shielded += 1;
      kv.add(made.value.cable.ratedKv);
      expect(made.value.cable.insulationLossFactor, row.id).toBe(/^M[678]$/.test(row.family!) ? 0.0003 : 0.008);
      if (row.voltage_rating === "5 kV 133% / 8 kV 100%") expect(made.value.cable.ratedKv, row.id).toBe(8);
    }
    expect(shielded).toBeGreaterThan(200);
    expect([...kv].sort((a, b) => Number(a) - Number(b))).toEqual([5, 6, 8, 10, 15, 20, 25, 30, 35]);
    // By hand for one 15 kV cable, from the diameters its circuit holds.
    const low = bank(["SW-46301-1_0-672622"]);
    const [outer, inner] = [cableOf(low).dielectricOuterDiameter, cableOf(low).dielectricInnerDiameter].map((value) => parseFloat(String(value)));
    expect(watts(low)).toBeCloseTo((377 * 2 * Math.PI * 8.8541878e-12 * 3.2) / Math.log(outer! / inner!) * (15000 ** 2 / 3) * 0.008, 3);
    expect(watts(low)).toBeGreaterThan(0.02);
    expect(codes(low)).not.toContain("DIELECTRIC_LOSS");
    const session = bank([BIG], { neutral: { currentCarrying: true, currentFraction: 0.2 } });
    const byKind = Object.fromEntries(solve(session).conductors.map((item) => [item.kind, item.losses.dielectricWPerFt ?? 0]));
    expect(byKind.phase).toBeGreaterThan(0.1);
    expect(byKind.neutral).toBe(0);
  });

  it("can take the maker's values, and refuses ones that cannot be", () => {
    const session = bank([BIG]);
    const before = watts(session);
    expect(change(session, { insulationLossFactor: "0.002" }).errors).toEqual([]);
    expect(watts(session)).toBeCloseTo(before / 4, 6);
    expect(change(session, { insulationLossFactor: "2" }).errors[0]!.code).toBe("NUMBER");
    expect(change(session, { permittivity: "0.5" }).errors[0]!.code).toBe("NUMBER");
    must(session, { command: "circuit.update", id: "C1", resetCable: ["insulationLossFactor"] } as CommandRequest);
    expect(watts(session)).toBeCloseTo(before, 9);
    expect(change(bank(["SW-46301-1_0-672622"]), { permittivity: "2.8" }).errors).toEqual([]);
    const plain = bank(["SW-10006-500"]);
    expect(watts(plain)).toBe(0);
    expect(change(plain, { permittivity: "3" }).errors[0]!.code).toBe("CABLE");
  });

  it("lists the typical values as assumptions, and not ones that were entered", () => {
    const session = bank([BIG]);
    const lines = () => solve(session).assumptions.filter((item) => item.includes("Southwire Power Cable Manual"));
    expect(lines()[0]).toContain("insulation permittivity and loss factor are typical values");
    // The maker may well give the same number.
    change(session, { insulationLossFactor: "0.008" });
    expect(lines()[0]).toContain("insulation permittivity is a typical value");
    change(session, { permittivity: "2.9" });
    expect(lines()).toEqual([]);
    must(session, { command: "circuit.update", id: "C1", resetCable: ["permittivity", "insulationLossFactor"] } as CommandRequest);
    expect(lines()[0]).toContain("insulation permittivity and loss factor are typical values");
  });

  it("keeps the uncited values of an older file as example data until its built-in data is updated", () => {
    const saved = structuredClone(must(bank([BIG, BIG]), { command: "project.save" } as CommandRequest).saved) as Raw;
    const [one, two] = rawList(rawBanks(saved)[0]!.bank.circuits).map((circuit) => circuit.cable as Raw);
    for (const cable of [one!, two!]) Object.assign(cable, { permittivity: 3, insulationLossFactor: 0.02, permittivitySource: "listed", insulationLossFactorSource: "listed" });
    Object.assign(two!, { insulationLossFactor: 0.005, insulationLossFactorSource: "user" });
    const session = createSession();
    must(session, { command: "project.open", project: saved } as CommandRequest);
    expect(watts(session)).toBeCloseTo(377 * ((2 * Math.PI * 8.8541878e-12 * 3) / Math.log(1.863 / 1.173)) * (35000 ** 2 / 3) * 0.02, 3);
    expect(solve(session).exampleData.filter((item) => item.quantity === "dielectricLoss").map((item) => item.reason)[0]).toContain(": permittivity and loss factor. Reset them under Cable values");
    const [found, ...rest] = must(session, { command: "library.changes" } as CommandRequest).libraryChanges!;
    expect(rest).toEqual([]);
    expect(found).toMatchObject({ id: BIG, fields: [{ field: "permittivity", before: 3, after: 3.2 }, { field: "insulationLossFactor", before: 0.02, after: 0.008 }] });
    expect(found!.uses).toHaveLength(2);
    must(session, { command: "library.update" } as CommandRequest);
    expect(cableOf(session)).toMatchObject({ permittivity: 3.2, insulationLossFactor: 0.008, permittivitySource: "typical", insulationLossFactorSource: "typical" });
    expect(cableOf(session, 1)).toMatchObject({ permittivity: 3.2, insulationLossFactor: 0.005, permittivitySource: "typical", insulationLossFactorSource: "user" });
    expect(solve(session).exampleData.filter((item) => item.quantity === "dielectricLoss")).toEqual([]);
    expect(must(session, { command: "library.changes" } as CommandRequest).libraryChanges).toEqual([]);
  });

  it("follows a corrected library row, keeps an entered value, and fills an older file", () => {
    const row = builtinCables.find((item) => item.id === BIG)!;
    const updated = (edit: (cable: Raw) => void) => {
      const session = bank([BIG]);
      const raw = structuredClone(session.document!.raw) as Raw;
      const cable = rawList(rawBanks(raw)[0]!.bank.circuits)[0]!.cable as Raw;
      cable.dielectricOuterDiameter = "1.9 in";
      cable.dielectricInnerDiameter = "1.21 in";
      cable.insulationOuterDiameter = cableFromOld().insulationOuterDiameter;
      edit(cable);
      // The file was made when the row had a larger insulation.
      raw.dataSnapshot = { cables: [{ ...structuredClone(row), ins_od_in: 1.9 }] };
      const changes = libraryUpdateWrites(raw, { row: (id) => builtinCables.find((item) => item.id === id), build: cableFromRow } as RowSource);
      return changes.find((item) => item.path.endsWith(".cable"))!.value as Raw;
    };
    const cableFromOld = () => {
      const made = cableFromRow({ ...row, ins_od_in: 1.9 }, { insulationRho: "500", jacketRho: "500", shieldRdc20: "50" });
      if (!made.ok) throw new Error(made.message);
      return made.value.cable;
    };
    expect(updated(() => {}).dielectricOuterDiameter).toBe("1.863 in");
    expect(updated((cable) => Object.assign(cable, { insulationLossFactor: 0.005, insulationLossFactorSource: "user" }))).toMatchObject({ dielectricOuterDiameter: "1.863 in", insulationLossFactor: 0.005, insulationLossFactorSource: "user" });
    expect(updated((cable) => { for (const key of ["dielectricInnerDiameter", "dielectricOuterDiameter", "permittivity", "insulationLossFactor", "permittivitySource", "insulationLossFactorSource"]) delete cable[key]; }))
      .toMatchObject({ dielectricOuterDiameter: "1.863 in", permittivity: 3.2, insulationLossFactor: 0.008, insulationLossFactorSource: "typical" });
  });

  it("warns on an older file, whose cables of 15 kV and more have no such values", () => {
    for (const [id, warned] of [["SW-46501-500-554519", true], [BIG, true], ["SW-46311-500-560117", true], [builtinCables.find((row) => row.voltage_rating === "5 kV 133% / 8 kV 100%" && row.cores === 1 && row.shield_type !== "none")!.id, false]] as const) {
      const session = bank([id]);
      const raw = structuredClone(session.document!.raw) as Raw;
      const cable = rawList(rawBanks(raw)[0]!.bank.circuits)[0]!.cable as Raw;
      for (const key of ["ratedKv", "dielectricInnerDiameter", "dielectricOuterDiameter", "permittivity", "insulationLossFactor"]) delete cable[key];
      must(session, { command: "document.set", path: "banks[0].circuits[0].cable", value: cable } as CommandRequest);
      expect(cableOf(session).ratedKv).toBeUndefined();
      expect(codes(session).includes("DIELECTRIC_LOSS"), id).toBe(warned);
    }
  });

  /** The project as saved before the loss of this cable was counted. */
  function older(id: string): Session {
    const saved = structuredClone(must(bank([id, id]), { command: "project.save" } as CommandRequest).saved) as Raw;
    for (const circuit of rawList(rawBanks(saved)[0]!.bank.circuits)) {
      const cable = circuit.cable as Raw;
      for (const key of ["dielectricInnerDiameter", "dielectricOuterDiameter", "permittivity", "insulationLossFactor", "permittivitySource", "insulationLossFactorSource"]) delete cable[key];
      if (id === TWO_RATINGS) delete cable.ratedKv;
    }
    const session = createSession();
    must(session, { command: "project.open", project: saved } as CommandRequest);
    return session;
  }
  const TWO_RATINGS = builtinCables.find((row) => row.voltage_rating === "5 kV 133% / 8 kV 100%" && row.cores === 1 && cableFromRow(row, { insulationRho: "500", jacketRho: "500", shieldRdc20: "50" }).ok)!.id;

  it("offers an older file the values its cables lack, and one update counts the loss", () => {
    for (const id of ["SW-46311-500-560117", TWO_RATINGS]) {
      const session = older(id);
      expect(watts(session)).toBe(0);
      const [change, ...rest] = must(session, { command: "library.changes" } as CommandRequest).libraryChanges!;
      expect(rest).toEqual([]);
      expect(change).toMatchObject({ id, available: true, fields: [{ field: "insulationLossFactor", before: null, after: 0.008 }] });
      expect(change!.uses).toHaveLength(2);
      must(session, { command: "library.update" } as CommandRequest);
      const fresh = bank([id, id]);
      expect(watts(session)).toBeCloseTo(watts(fresh), 12);
      expect(solve(session).circuits.map((item) => item.currentA)).toEqual(solve(fresh).circuits.map((item) => item.currentA));
      expect(must(session, { command: "library.changes" } as CommandRequest).libraryChanges).toEqual([]);
    }
  });

  it("does not offer them where the loss itself was entered", () => {
    const session = older("SW-46311-500-560117");
    for (const i of [0, 1]) must(session, { command: "document.set", path: `banks[0].circuits[${i}].dielectricLoss`, value: 0.1 } as CommandRequest);
    expect(must(session, { command: "library.changes" } as CommandRequest).libraryChanges).toEqual([]);
  });

  it("counts the loss of an older cable once one of its values is entered or reset", () => {
    const full = watts(bank([TWO_RATINGS]));
    const typed = older(TWO_RATINGS);
    expect(change(typed, { insulationLossFactor: "0.002" }).errors).toEqual([]);
    expect(watts(typed)).toBeCloseTo(full / 4, 9);
    expect(cableOf(typed)).toMatchObject({ permittivitySource: "typical", insulationLossFactorSource: "user" });
    const reset = older(TWO_RATINGS);
    must(reset, { command: "circuit.update", id: "C1", resetCable: ["insulationLossFactor"] } as CommandRequest);
    expect(watts(reset)).toBeCloseTo(full, 9);
  });
});
