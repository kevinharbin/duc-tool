// SPDX-License-Identifier: GPL-3.0-only
/** Split-phase circuits, issue 27. Every bank here is made up: EXAMPLE DATA. */
import { describe, expect, it } from "vitest";
import "../src/commands/register-cables.ts";
import { createSession, executeCommand, type CommandRequest, type Session } from "../src/commands/dispatch.ts";
import { bankLayout, rawList, type Raw } from "../src/schema/layout.ts";
import { choicesFor, commandsForWrites } from "../src/ui/tables/sheet.ts";
import { columnsFor, rowsFor } from "../src/ui/tables/rows.ts";
import { placesText } from "../src/schema/split.ts";

const LV = { id: "SW-10000-500", insulationRho: "350" };

function run(session: Session, request: CommandRequest) {
  return executeCommand(session, request);
}
function must(session: Session, request: CommandRequest) {
  const done = run(session, request);
  // An edit to a bank that is still being entered is applied, and reports what is missing.
  expect(done.ok || (done.changes?.length ?? 0) > 0, `${request.command}: ${done.errors.map((e) => e.message).join("; ")}`).toBe(true);
  return done;
}
function circuit(session: Session, id = "C1"): Raw {
  const bank = (session.document!.raw as { banks: Raw[] }).banks[0]!;
  return rawList(bank.circuits).find((item) => item.id === id)!;
}
/** D1 to D6 in PVC, 8 in apart, and R1 in steel. X1 has no metallic flag in the file. */
function start(): Session {
  const session = createSession();
  must(session, { command: "project.create" });
  must(session, { command: "bank.create", name: "B", envelope: { width: "64 in", height: "24 in", topDepth: "36 in" } });
  must(session, { command: "soil.set", soil: { earthRho: "90 Ccm/W", concreteRho: "80 Ccm/W", ambientEarthC: 20 } });
  for (let i = 0; i < 6; i++) must(session, { command: "conduit.add", conduit: { id: `D${i + 1}`, typeId: "sch40-pvc-4", x: `${8 + 8 * i} in`, y: "8 in", wallRho: "480 Ccm/W" } });
  must(session, { command: "conduit.add", conduit: { id: "R1", innerDiameter: "4 in", outerDiameter: "4.5 in", metallic: true, magnetic: true, x: "8 in", y: "18 in" } });
  must(session, { command: "circuit.add", conduitId: "D1", cableRow: LV, circuit: { id: "C1" } });
  return session;
}
const move = (phase: string, conduitId: string, more: Partial<CommandRequest> = {}): CommandRequest => ({ command: "circuit.move", id: "C1", phase, conduitId, ...more });

describe("circuit.move with one cable", () => {
  it("splits, labels and rejoins, one undo step each", () => {
    const session = start();
    must(session, move("B", "D2"));
    must(session, move("C", "D3"));
    expect(placesText(circuit(session))).toBe("D1 A · D2 B · D3 C");
    const layout = bankLayout(session.document!.raw, "B")!;
    expect(layout.conduits.slice(0, 3).map((item) => item.contents)).toEqual([["C1 (A)"], ["C1 (B)"], ["C1 (C)"]]);
    expect(layout.conduits[1]!.cables.map((item) => item.label)).toEqual(["C1-B"]);
    const report = must(session, { command: "calc.run" }).result!;
    expect(report.normal!.conductors.map((item) => item.conduitId)).toEqual(["D1", "D2", "D3"]);
    must(session, { command: "undo" });
    expect(placesText(circuit(session))).toBe("D1 A, C · D2 B");
    must(session, move("B", "D1"));
    expect(circuit(session).placements).toBeUndefined();
  });

  it("refuses metallic conduit as the target, as the source, and with no flag", () => {
    const session = start();
    for (const attempt of [() => run(session, move("B", "R1")), () => {
      must(session, { command: "circuit.move", id: "C1", conduitId: "R1" });
      return run(session, move("B", "D2"));
    }]) {
      const done = attempt();
      expect(done.ok).toBe(false);
      expect(done.errors[0]).toMatchObject({ code: "SPLIT_METALLIC" });
      expect(done.errors[0]!.message).toContain("[N29]");
      expect(done.errors[0]!.message).toContain("R1");
    }
    const raw = structuredClone(start().document!.raw) as { banks: { conduits: Raw[] }[] };
    delete raw.banks[0]!.conduits[1]!.metallic;
    const opened = createSession();
    must(opened, { command: "project.open", project: raw });
    expect(run(opened, move("B", "D2")).errors[0]?.code).toBe("SPLIT_METALLIC");
  });

  it("refuses a conduit left with only a neutral or a ground, and a 3/C cable", () => {
    const session = start();
    must(session, { command: "circuit.update", id: "C1", circuit: { neutral: { currentCarrying: true }, grounds: [{ size: "4 AWG", material: "Cu", bare: true }] } });
    expect(run(session, move("ground", "D2")).errors[0]?.code).toBe("SPLIT_NO_PHASE");
    expect(run(session, move("N", "D2")).errors[0]?.code).toBe("SPLIT_NO_PHASE");
    must(session, move("B", "D2"));
    must(session, move("ground", "D2"));
    must(session, move("N", "D2"));
    expect(placesText(circuit(session))).toBe("D1 A, C · D2 B, N, EGC");
    // Now B may not leave them behind.
    expect(run(session, move("B", "D3")).errors[0]?.code).toBe("SPLIT_NO_PHASE");
    const report = must(session, { command: "calc.run" }).result!;
    expect(report.normal!.conductors.find((item) => item.kind === "neutral")?.conduitId).toBe("D2");

    must(session, { command: "circuit.update", id: "C1", circuit: { construction: "3/C" } });
    expect(run(session, move("C", "D3")).errors[0]?.code).toBe("SPLIT_MULTICONDUCTOR");
  });

  it("takes the neutral and grounds along when phase A moves", () => {
    const session = start();
    must(session, { command: "circuit.update", id: "C1", circuit: { neutral: { currentCarrying: true }, grounds: [{ size: "4 AWG", material: "Cu", bare: true }] } });
    must(session, move("A", "D2"));
    expect(placesText(circuit(session))).toBe("D2 A, N, EGC · D1 B, C");
  });

  it("names an unknown cable", () => {
    const session = start();
    expect(run(session, move("N", "D2")).errors[0]?.message).toContain("no neutral");
    expect(run(session, move("A", "D2", { set: 2 })).errors[0]?.message).toContain("set 2");
    expect(run(session, move("A", "D99")).ok).toBe(false);
  });
});

describe("a split circuit after other changes", () => {
  it("is blocked by validate and by calc.run when a conduit becomes metallic, and still saves", () => {
    const session = start();
    must(session, move("B", "D2"));
    must(session, { command: "conduit.update", id: "D2", conduit: { innerDiameter: "4 in", outerDiameter: "4.5 in", metallic: true, magnetic: true } });
    const checks = (["validate", "calc.run"] as const).map((command) => run(session, { command }).errors.filter((item) => item.code === "SPLIT_METALLIC"));
    for (const found of checks) {
      expect(found).toHaveLength(1);
      expect(found[0]!.message).toContain("C1");
      expect(found[0]!.message).toContain("D2");
    }
    expect(run(session, { command: "project.save" }).ok).toBe(true);
  });

  it("keeps its places when a conduit is renamed, and rejoins on a whole move", () => {
    const session = start();
    must(session, { command: "circuit.update", id: "C1", circuit: { grounds: [{ size: "4 AWG", material: "Cu", bare: true }] } });
    must(session, move("B", "D2"));
    must(session, move("ground", "D2"));
    must(session, { command: "conduit.update", id: "D2", conduit: { id: "East" } });
    expect(placesText(circuit(session))).toBe("D1 A, C · East B, EGC");
    must(session, { command: "circuit.move", id: "C1", conduitId: "D4" });
    expect(circuit(session)).toMatchObject({ conduitId: "D4" });
    expect(circuit(session).placements).toBeUndefined();
    expect(placesText(circuit(session))).toBe("D4");
  });
});

describe("placements given at once", () => {
  const six = [1, 2].flatMap((set) => ["A", "B", "C"].map((phase, i) => ({ phase, set, conduitId: `D${(set - 1) * 3 + i + 1}` })));

  it("spreads two sets over six ducts and runs", () => {
    const session = start();
    must(session, { command: "circuit.update", id: "C1", circuit: { sets: 2, placements: six } });
    const report = must(session, { command: "calc.run" }).result!;
    expect(report.normal!.conductors).toHaveLength(6);
    expect(placesText(circuit(session))).toBe("D1 A1 · D2 B1 · D3 C1 · D4 A2 · D5 B2 · D6 C2");
  });

  it("spaces cables within their own set, so a set per duct matches the same set alone", () => {
    const session = start();
    const perDuct = [1, 2].flatMap((set) => ["A", "B", "C"].map((phase) => ({ phase, set, conduitId: `D${set * 3}` })));
    must(session, { command: "circuit.update", id: "C1", circuit: { sets: 2, placements: perDuct, role: "fixed-current", currentA: 100 } });
    const paired = must(session, { command: "calc.run" }).result!.normal!.conductors[0]!;
    const alone = start();
    must(alone, { command: "circuit.move", id: "C1", conduitId: "D3" });
    must(alone, { command: "circuit.add", conduitId: "D6", cableRow: LV, circuit: { id: "C2", role: "fixed-current", currentA: 100 } });
    must(alone, { command: "circuit.update", id: "C1", circuit: { role: "fixed-current", currentA: 100 } });
    const single = must(alone, { command: "calc.run" }).result!.normal!.conductors[0]!;
    expect(paired.ycp).toBeCloseTo(single.ycp, 9);
    expect(paired.temperatureC).toBeCloseTo(single.temperatureC!, 6);
  });

  it("refuses places that miss a cable, and a set count that no longer matches", () => {
    const session = start();
    expect(run(session, { command: "circuit.update", id: "C1", circuit: { placements: six.slice(0, 2) } }).errors[0]?.code).toBe("PLACEMENTS");
    must(session, move("B", "D2"));
    expect(run(session, { command: "circuit.update", id: "C1", circuit: { sets: 2 } }).errors[0]?.code).toBe("PLACEMENTS");
    const added = run(session, { command: "circuit.add", conduitId: "D1", cableRow: LV, circuit: { placements: [{ phase: "A", conduitId: "D1" }, { phase: "B", conduitId: "R1" }, { phase: "C", conduitId: "D1" }] } });
    expect(added.errors[0]?.code).toBe("SPLIT_METALLIC");
  });
});

describe("split circuits with the tables and the Reinforced variant", () => {
  const input = (session: Session) => {
    const bank = (session.document!.raw as { banks: Raw[] }).banks[0]!;
    return { conduits: rawList(bank.conduits), circuits: rawList(bank.circuits), layout: bankLayout(session.document!.raw, "B"), units: "us" as const, unvalidatedPaths: [] };
  };

  it("lists every conduit in the circuits table, and one conduit there puts it back together", () => {
    const session = start();
    must(session, move("B", "D2"));
    const row = rowsFor("circuits", input(session))[0]!;
    expect(row.values.conduit).toBe("D1 A, C · D2 B");
    const ctx = { bankId: "B", ...input(session), conduitIds: ["D1", "D2", "D3"] };
    expect(choicesFor(columnsFor("circuits", "us").find((column) => column.id === "conduit")!, row, ctx).map((item) => item.value).sort()).toEqual(["D1", "D1 A, C · D2 B", "D2", "D3"]);
    expect(commandsForWrites("circuits", "C1", { conduit: row.values.conduit! }, ctx)).toEqual({ ok: true, commands: [] });
    const planned = commandsForWrites("circuits", "C1", { conduit: "D1" }, ctx);
    if (!planned.ok) throw new Error(planned.message);
    must(session, { command: "batch", commands: planned.commands });
    expect(circuit(session).placements).toBeUndefined();
    expect(rowsFor("circuits", input(session))[0]!.values.conduit).toBe("D1");
  });

  it("solves both variants with the cables apart, and moves one ground of a circuit", () => {
    const session = start();
    must(session, move("B", "D2"));
    must(session, { command: "circuit.update", id: "C1", circuit: { grounds: [{ count: 1, size: "2 AWG", material: "Cu", bare: true }] } });
    must(session, { command: "circuit.move", id: "C1", phase: "ground", groundEntry: 1, conduitId: "D2" });
    expect(rawList(circuit(session).grounds)[0]!.conduitId).toBe("D2");
    must(session, { command: "bank.update", bank: { reinforced: true } });
    const done = must(session, { command: "calc.run" });
    expect(done.reinforcedResult!.normal!.conductors.map((item) => item.conduitId)).toEqual(["D1", "D2", "D1"]);
    expect(done.reinforcedResult!.final).toBe(true);
  });
});
