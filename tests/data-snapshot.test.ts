// SPDX-License-Identifier: GPL-3.0-only
/** Data snapshot, results cache and standards dataset, issue 33. Every bank and dataset here is made up: EXAMPLE DATA. */
import { describe, expect, it } from "vitest";
import "../src/commands/register-cables.ts";
import { createSession, executeCommand, packCalcRun, type CommandRequest, type Session } from "../src/commands/dispatch.ts";
import { rawList, type Raw } from "../src/schema/layout.ts";
import { checkSaved } from "../src/commands/results-cache.ts";
import { solveBank } from "../src/engine/solve.ts";
import { BUILTIN_VALUES } from "../src/standards/values.ts";

const ID = "SW-10000-500";
type Saved = Raw & { banks: Raw[]; dataSnapshot: { cables: Raw[]; conduits: Raw[]; standards: Raw; materials: Raw[] }; resultsCache?: { banks: Record<string, { inputHash: string; normal: { circuits: { currentA: number }[] } }> } };

function must(session: Session, request: CommandRequest) {
  const done = executeCommand(session, request);
  expect(done.ok || (done.changes?.length ?? 0) > 0, `${request.command}: ${done.errors.map((e) => e.message).join("; ")}`).toBe(true);
  return done;
}
function start(): Session {
  const session = createSession();
  must(session, { command: "project.create" });
  must(session, { command: "bank.create", name: "B", envelope: { width: "24 in", height: "14 in", topDepth: "36 in" } });
  must(session, { command: "soil.set", soil: { earthRho: "90 Ccm/W", concreteRho: "80 Ccm/W", ambientEarthC: 20 } });
  must(session, { command: "conduit.add", conduit: { typeId: "sch40-pvc-4", x: "7 in", y: "7 in", wallRho: "480 Ccm/W" } });
  must(session, { command: "circuit.add", conduitId: "D1", cableRow: { id: ID, insulationRho: "350" }, circuit: { grounds: [{ size: "2 AWG", material: "Cu", bare: true }] } });
  return session;
}
const save = (session: Session) => must(session, { command: "project.save" }).saved as Saved;
const bank = (session: Session) => (session.document!.raw as { banks: Raw[] }).banks[0]!;
function open(project: unknown) {
  const session = createSession();
  return { session, opened: executeCommand(session, { command: "project.open", project }) };
}
const amps = (session: Session) => must(session, { command: "calc.run" }).result!.normal!.circuits[0]!.currentA!;

/** The file as a release with other built-in data would have saved it: smaller conductor, thicker pipe wall. */
function fromOldRelease(): Saved {
  const saved = structuredClone(save(start()));
  const row = saved.dataSnapshot.cables.find((item) => item.id === ID)!;
  const circuit = rawList(saved.banks[0]!.circuits)[0]!;
  const conduit = rawList(saved.banks[0]!.conduits)[0]!;
  row.rdc_25C_ohm_kft = 2 * (row.rdc_25C_ohm_kft as number);
  (circuit.cable as Raw).rdc20 = `${2 * parseFloat(String((circuit.cable as Raw).rdc20))} uOhm/ft`;
  saved.dataSnapshot.conduits[0]!.wallIn = 0.3;
  conduit.wallThickness = "0.3 in";
  conduit.innerDiameter = "3.9 in";
  return saved;
}

describe("data snapshot", () => {
  it("embeds every row and N# value used", () => {
    const { dataSnapshot } = save(start());
    expect(dataSnapshot.cables.map((row) => row.id)).toContain(ID);
    // The ground wire took its diameter from a row as well.
    expect(dataSnapshot.cables).toHaveLength(2);
    expect(JSON.stringify(dataSnapshot)).not.toContain("http");
    expect(dataSnapshot.conduits).toMatchObject([{ id: "sch40-pvc-4", odIn: 4.5 }]);
    expect(dataSnapshot.materials).toMatchObject([{ id: "Cu" }]);
    expect(dataSnapshot.standards).toMatchObject({ module: "nec2026", values: BUILTIN_VALUES });
  });

  it("never changes an old file's result unless the user updates", () => {
    const old = fromOldRelease();
    const { session } = open(old);
    const before = amps(session);
    const changes = must(session, { command: "library.changes" }).libraryChanges!;
    expect(changes.map((item) => item.id).sort()).toEqual([ID, "sch40-pvc-4"]);
    expect(changes.find((item) => item.id === ID)).toMatchObject({ available: true, uses: [{ bank: "B", item: "C1" }], fields: [{ field: "rdc_25C_ohm_kft" }] });

    // Saving and opening again keeps the old rows, the old values and the offer.
    const again = open(save(session)).session;
    expect(amps(again)).toBe(before);
    expect(must(again, { command: "library.changes" }).libraryChanges).toHaveLength(2);

    must(again, { command: "library.update", ids: [ID] });
    expect(must(again, { command: "library.changes" }).libraryChanges!.map((item) => item.id)).toEqual(["sch40-pvc-4"]);
    must(again, { command: "library.update" });
    expect(must(again, { command: "library.changes" }).libraryChanges).toEqual([]);
    expect(amps(again)).toBeGreaterThan(before * 1.2);
    expect(amps(again)).toBe(amps(start()));
    // The entered value stays, and the update is undone in one step.
    expect((rawList(bank(again).circuits)[0]!.cable as Raw).insulationRho).toBe((rawList(bank(session).circuits)[0]!.cable as Raw).insulationRho);
    must(again, { command: "undo" });
    must(again, { command: "undo" });
    expect(amps(again)).toBe(before);
    expect(save(open(old).session).dataSnapshot.cables.find((row) => row.id === ID)).toEqual(old.dataSnapshot.cables.find((row) => row.id === ID));
  });

  it("does not report a value the user changed, or a row that is gone as updatable", () => {
    const session = start();
    must(session, { command: "document.set", path: "banks[0].conduits[0].innerDiameter", value: "3.8 in" });
    expect(must(open(save(session)).session, { command: "library.changes" }).libraryChanges).toEqual([]);

    const gone = JSON.parse(JSON.stringify(save(start())).replaceAll(ID, "GONE-1")) as Saved;
    const later = open(gone).session;
    expect(must(later, { command: "library.changes" }).libraryChanges).toMatchObject([{ id: "GONE-1", available: false }]);
    expect(executeCommand(later, { command: "library.update" }).errors[0]?.code).toBe("NO_CHANGE");
    expect(save(later).dataSnapshot.cables.map((row) => row.id)).toContain("GONE-1");
  });
});

describe("snapshot with typed values and spacers", () => {
  it("keeps a value typed over the old row when the row is updated", () => {
    const old = fromOldRelease();
    const { session } = open(old);
    must(session, { command: "circuit.update", id: "C1", cableValues: { tempNormalC: 75 } });
    must(session, { command: "library.update", ids: [ID] });
    const cable = rawList(bank(session).circuits)[0]!.cable as Raw;
    expect(cable.tempNormalC).toBe(75);
    expect(cable.rdc20).toBe((rawList(bank(start()).circuits)[0]!.cable as Raw).rdc20);
  });

  it("holds conduits where the file's own spacer row puts them until the row is updated", () => {
    const session = createSession();
    must(session, { command: "project.create" });
    must(session, { command: "bank.create", name: "B", envelope: { width: "30 in", height: "24 in", topDepth: "36 in" } });
    must(session, { command: "bank.update", bank: { solveMode: "B" } });
    must(session, { command: "geometry.set", envelope: { topDepth: "36 in" }, array: { rows: 2, columns: 2, typeId: "sch40-pvc-4", wallRho: "480 Ccm/W" , spacer: { vendor: "ABB/Carlon", separation: 2 } } });
    const now = rawList(bank(session).conduits).map((conduit) => conduit.y);
    const old = structuredClone(save(session)) as Saved & { dataSnapshot: { spacers: Raw[] } };
    expect(old.dataSnapshot.spacers.map((row) => row.id)).toEqual(["CARLON-SNAPLOC-4x2"]);
    // The release that saved the file had the bottom duct 1 in higher.
    old.dataSnapshot.spacers[0]!.baseToCentreIn = (old.dataSnapshot.spacers[0]!.baseToCentreIn as number) + 1;
    for (const conduit of rawList(old.banks[0]!.conduits)) conduit.y = `${parseFloat(String(conduit.y)) - 1} in`;
    const later = open(old).session;
    const before = rawList(bank(later).conduits).map((conduit) => conduit.y);
    must(later, { command: "conduit.update", id: "D1", conduit: { comment: "checked" } });
    expect(rawList(bank(later).conduits).map((conduit) => conduit.y)).toEqual(before);
    const again = open(save(later)).session;
    expect(must(again, { command: "library.changes" }).libraryChanges).toMatchObject([{ kind: "spacer", id: "CARLON-SNAPLOC-4x2", fields: [{ field: "baseToCentreIn" }], uses: [{ bank: "B" }] }]);
    must(again, { command: "library.update" });
    expect(rawList(bank(again).conduits).map((conduit) => parseFloat(String(conduit.y)))).toEqual(now.map((y) => expect.closeTo(parseFloat(String(y)), 6)));
    expect(must(again, { command: "library.changes" }).libraryChanges).toEqual([]);
  });
});

describe("results cache", () => {
  it("is saved with the inputs it belongs to, and dropped when they change", () => {
    const session = start();
    expect(save(session).resultsCache).toBeUndefined();
    const current = amps(session);
    expect(save(session).resultsCache!.banks.B!.normal.circuits[0]!.currentA).toBe(current);
    must(session, { command: "conduit.update", id: "D1", conduit: { comment: "note" } });
    expect(save(session).resultsCache).toBeDefined();
    must(session, { command: "conduit.update", id: "D1", conduit: { x: "8 in" } });
    expect(save(session).resultsCache).toBeUndefined();
  });

  it("is saved from a worker run too, with the Reinforced variant, and checked without solving on the page", () => {
    const session = start();
    must(session, { command: "bank.update", bank: { reinforced: true } });
    const ready = must(session, { command: "calc.run", dryRun: true });
    const [basic, reinforced] = [solveBank(ready.bank!), solveBank(ready.reinforcedBank!)];
    packCalcRun(session, basic, [], undefined, reinforced, "B");
    const saved = save(session) as Saved & { resultsCache: { banks: { B: { reinforced: { normal: { circuits: { currentA: number }[] } } } } } };
    expect(saved.resultsCache.banks.B.reinforced.normal.circuits[0]!.currentA).toBe(reinforced.normal!.circuits[0]!.currentA);

    const same = open(saved).session;
    const first = must(same, { command: "results.check", dryRun: true });
    expect([first.warnings, first.savedResults]).toEqual([[], ["B"]]);
    expect(must(same, { command: "results.check" }).warnings).toEqual([]);
    saved.resultsCache.banks.B.reinforced.normal.circuits[0]!.currentA *= 1.02;
    const found = must(open(saved).session, { command: "results.check" }).warnings;
    expect(found).toHaveLength(1);
    expect(found[0]!.message).toContain("Reinforced C1 was");
    expect(found[0]!.message).not.toContain(": C1 was");
    expect(checkSaved(saved, "B", null)[0]!.message).toContain("no final result");
  });

  it("flags a mismatch above tolerance, not one below, and inputs edited outside", () => {
    const session = start();
    amps(session);
    const saved = save(session);
    const check = (change: (copy: Saved) => void) => {
      const copy = structuredClone(saved);
      change(copy);
      return must(open(copy).session, { command: "results.check" }).warnings;
    };
    const row = (copy: Saved) => copy.resultsCache!.banks.B!.normal.circuits[0]!;
    expect(check(() => undefined)).toEqual([]);
    expect(check((copy) => (row(copy).currentA *= 1.0005))).toEqual([]);
    const found = check((copy) => (row(copy).currentA *= 1.01));
    expect(found).toMatchObject([{ code: "RESULTS_CHANGED" }]);
    expect(found[0]!.message).toContain("C1 was");
    expect(check((copy) => (copy.banks[0]!.earthRho = "120 Ccm/W"))).toMatchObject([{ code: "RESULTS_INPUTS" }]);
  });
});

describe("standards dataset", () => {
  const dataset = (values: unknown) => ({ fileType: "duc.standards", name: "EXAMPLE DATA set", source: "made up", values });

  it("replaces a value for this project only, is recorded, and is removed again", () => {
    const session = start();
    must(session, { command: "standards.load", dataset: dataset({ N11: { more: 2 } }) });
    const over = must(session, { command: "calc.run" });
    expect(over.conduitChecks![0]).toMatchObject({ fillLimitPercent: 2, fillOver: true });
    expect(BUILTIN_VALUES.N11.more).toBe(40);
    const saved = save(session);
    expect(saved.dataSnapshot.standards).toMatchObject({ override: { name: "EXAMPLE DATA set" }, values: { N11: { one: 53, more: 2 } } });
    expect(must(open(saved).session, { command: "calc.run" }).conduitChecks![0]!.fillOver).toBe(true);
    must(session, { command: "standards.clear" });
    expect(must(session, { command: "calc.run" }).conduitChecks![0]).toMatchObject({ fillLimitPercent: 40, fillOver: false });
  });

  it("refuses unknown or impossible values", () => {
    const session = start();
    for (const values of [{}, { N99: { one: 1 } }, { N11: { four: 40 } }, { N11: { one: "53" } }, { N11: { one: 500 } }, { N12: { low: 4 } }, { N11: { constructor: 5 } }]) {
      expect(executeCommand(session, { command: "standards.load", dataset: dataset(values) }).errors[0]?.code, JSON.stringify(values)).toBe("STANDARDS");
    }
    expect(executeCommand(session, { command: "standards.load", dataset: { ...dataset({ N11: { one: 50 } }), source: "" } }).ok).toBe(false);
  });

  it("cannot be edited by an AI client or written around", () => {
    const session = start();
    const author = "Grok CLI (MCP)";
    const load = { command: "standards.load", dataset: dataset({ N11: { more: 90 } }) };
    expect(executeCommand(session, { ...load, author }).errors[0]?.code).toBe("STANDARDS_LOCKED");
    expect(executeCommand(session, { command: "batch", author, commands: [load] }).errors[0]?.code).toBe("STANDARDS_LOCKED");
    for (const path of ["standardsOverride", "standardsOverride.values.N11.more", "dataSnapshot", "resultsCache.banks", " dataSnapshot"]) {
      for (const who of [author, undefined]) {
        expect(executeCommand(session, { command: "document.set", path, value: {}, author: who }).errors[0]?.code, path).toBe("LOCKED");
      }
    }
  });

  it("says so when the dataset in a file is damaged, and uses the built-in values", () => {
    const { session, opened } = open({ ...save(start()), standardsOverride: { fileType: "duc.standards", name: "x", source: "y", values: { N11: { more: -1 } } } });
    expect(opened.warnings.some((item) => item.code === "STANDARDS")).toBe(true);
    expect(must(session, { command: "calc.run" }).conduitChecks![0]!.fillLimitPercent).toBe(40);
  });
});
