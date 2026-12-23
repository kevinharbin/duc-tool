// SPDX-License-Identifier: GPL-3.0-only
/** Review of AI changes, issue 42. The bank is made up: EXAMPLE DATA. */
import { describe, expect, it } from "vitest";
import "../src/commands/register-cables.ts";
import { createSession, executeCommand, type CommandRequest, type Session } from "../src/commands/dispatch.ts";
import { changedIds, reviewList } from "../src/commands/review.ts";
import { rawList, type Raw } from "../src/schema/layout.ts";

const AI = "Grok CLI (MCP)";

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
  must(session, { command: "circuit.add", conduitId: "D1", cableRow: { id: "SW-10000-500", insulationRho: "350" } });
  return session;
}
const root = (session: Session) => session.document!.raw;
const bank = (session: Session) => (root(session) as { banks: Raw[] }).banks[0]!;
const log = (session: Session) => (root(session) as { project: { revisionLog: Raw[] } }).project.revisionLog;
/** The document without its log. */
const inputs = (session: Session) => {
  const copy = structuredClone(root(session)) as { project: Raw; dataSnapshot?: Raw };
  delete copy.project.revisionLog;
  delete copy.dataSnapshot;
  return copy;
};
const list = (session: Session) => must(session, { command: "review.list" }).review!;
const all = (session: Session) => list(session).flatMap((entry) => (entry.changes ?? []).map((change) => ({ ...change, entry: entry.entry })));
function reopen(session: Session): Session {
  const next = createSession();
  must(next, { command: "project.open", project: JSON.parse(JSON.stringify(must(session, { command: "project.save" }).saved)) });
  return next;
}
function revert(session: Session, title: string) {
  const item = all(session).find((change) => change.title === title && change.state !== "reverted")!;
  return executeCommand(session, { command: "review.revert", entry: item.entry, change: item.change });
}

/** The fixture: changes by Grok CLI, made through commands, then saved and opened. */
function fixture() {
  const session = start();
  const before = inputs(session);
  must(session, { command: "conduit.update", id: "D1", conduit: { x: "6 in", y: "6 in" }, author: AI });
  must(session, {
    command: "batch", author: AI, summary: "Second conduit and drier soil",
    commands: [
      { command: "conduit.add", conduit: { typeId: "sch40-pvc-4", x: "17 in", y: "7 in", wallRho: "480 Ccm/W" } },
      { command: "circuit.add", conduitId: "D2", cableRow: { id: "SW-10000-500", insulationRho: "350" } },
      { command: "soil.set", soil: { earthRho: "120 Ccm/W" } },
    ],
  });
  return { session: reopen(session), before };
}

describe("AI changes", () => {
  it("are listed and highlighted after the file is opened", () => {
    const { session } = fixture();
    expect(all(session).map((item) => item.title).sort()).toEqual(["Bank B", "Circuit C2 in B added", "Conduit D1 in B", "Conduit D2 in B added"]);
    expect(all(session).every((item) => item.state === "pending")).toBe(true);
    expect(all(session)[0]!.lines).toEqual([expect.stringMatching(/^x: 7 in → 6 in/), expect.stringMatching(/^y: 7 in → 6 in/)]);
    expect(changedIds(reviewList(root(session)), "B")).toEqual({ conduits: ["D1", "D2"], circuits: ["C2"], bank: true });
    expect(reviewList(root(start()))).toEqual([]);
  });

  it("reverts one change in one undo step", () => {
    const { session } = fixture();
    const open = structuredClone(root(session));
    must(session, { command: "undo" });
    expect(root(session)).toEqual(open);
    expect(revert(session, "Conduit D1 in B").ok).toBe(true);
    expect(rawList(bank(session).conduits)[0]).toMatchObject({ x: "7 in", y: "7 in" });
    expect(bank(session).earthRho).toBe("120 Ccm/W");
    expect(all(session).find((item) => item.title === "Conduit D1 in B")!.state).toBe("reverted");
    expect(log(session).at(-1)).toMatchObject({ author: "Kevin (UI)", summary: "Reverted a change by Grok CLI (MCP): Conduit D1 in B", reviewStatus: null });
    must(session, { command: "undo" });
    expect(root(session)).toEqual(open);
    must(session, { command: "redo" });
    expect(rawList(bank(session).conduits)[0]).toMatchObject({ x: "7 in" });
    expect(all(session).find((item) => item.title === "Conduit D1 in B")!.state).toBe("reverted");
  });

  it("gives the first document back when every change is reverted", () => {
    const { session, before } = fixture();
    expect(revert(session, "Conduit D2 in B added").errors[0]?.message).toContain("holds C2");
    for (const title of ["Circuit C2 in B added", "Conduit D2 in B added", "Bank B", "Conduit D1 in B"]) expect(revert(session, title).errors, title).toEqual([]);
    expect(inputs(session)).toEqual(before);
    expect(changedIds(reviewList(root(session)), "B")).toEqual({ conduits: [], circuits: [], bank: false });
  });

  it("keeps the decisions and the reviewed mark in the saved file", () => {
    const { session } = fixture();
    expect(executeCommand(session, { command: "review.done" }).errors[0]?.message).toContain("4 changes are not decided");
    const first = all(session)[0]!;
    must(session, { command: "review.accept", entry: first.entry, change: first.change });
    must(session, { command: "soil.set", soil: { earthRho: "100 Ccm/W" } });
    expect(all(session).map((item) => item.state).sort()).toEqual(["accepted", "edited", "pending", "pending"]);
    const later = reopen(session);
    expect(all(later).map((item) => item.state).sort()).toEqual(["accepted", "edited", "pending", "pending"]);
    executeCommand(later, { command: "review.accept" });
    expect(executeCommand(later, { command: "review.done" }).ok).toBe(true);
    expect(list(later)).toEqual([]);
    const reviewed = reopen(later);
    expect(list(reviewed)).toEqual([]);
    expect(log(reviewed).filter((entry) => entry.author === AI).map((entry) => entry.reviewStatus)).toEqual(["reviewed", "reviewed"]);
    must(later, { command: "undo" });
    expect(list(later)).toHaveLength(2);
  });

  it("brings back what was removed, in its place", () => {
    const session = start();
    must(session, { command: "conduit.add", conduit: { typeId: "sch40-pvc-4", x: "17 in", y: "7 in" } });
    const before = inputs(session);
    must(session, { command: "conduit.delete", id: "D1", withCircuits: true, author: AI });
    expect(revert(session, "Circuit C1 in B removed").errors[0]?.message).toContain("Bring that back first");
    expect(revert(session, "Conduit D1 in B removed").changes).toHaveLength(1);
    expect(revert(session, "Circuit C1 in B removed").changes).toHaveLength(1);
    expect(inputs(session)).toEqual(before);

    must(session, { command: "bank.create", name: "Z" });
    const two = inputs(session);
    must(session, { command: "bank.delete", bankId: "B", author: AI });
    expect(revert(session, "Bank B removed").changes).toHaveLength(1);
    expect(inputs(session)).toEqual(two);
  });

  it("follows renames by the AI and by a person", () => {
    const session = start();
    const before = inputs(session);
    must(session, { command: "conduit.update", id: "D1", conduit: { x: "6 in" }, author: AI });
    must(session, { command: "conduit.update", id: "D1", conduit: { id: "North" }, author: AI });
    // The circuit only follows the new name, so it is not a change of its own.
    expect(all(session).map((item) => item.title)).toEqual(["Conduit North in B", "Conduit North in B"]);
    must(session, { command: "conduit.update", id: "North", conduit: { id: "South" } });
    must(session, { command: "bank.rename", bankId: "B", name: "Bank 2" });
    expect(all(session)[0]).toMatchObject({ title: "Conduit South in Bank 2", state: "pending" });
    must(session, { command: "undo" });
    must(session, { command: "undo" });
    const rename = all(session)[1]!;
    must(session, { command: "review.revert", entry: rename.entry, change: rename.change });
    expect(rawList(bank(session).circuits)[0]!.conduitId).toBe("D1");
    must(session, { command: "review.revert", entry: all(session)[0]!.entry, change: 0 });
    expect(inputs(session)).toEqual(before);
  });

  it("takes later AI changes back with an earlier one", () => {
    const session = start();
    must(session, { command: "soil.set", soil: { earthRho: "100 Ccm/W" }, author: AI });
    must(session, { command: "soil.set", soil: { earthRho: "110 Ccm/W" }, author: AI });
    expect(all(session).map((item) => item.state)).toEqual(["later", "pending"]);
    must(session, { command: "review.revert", entry: all(session)[0]!.entry, change: 0 });
    expect(bank(session).earthRho).toBe("90 Ccm/W");
    expect(all(session).map((item) => item.state)).toEqual(["reverted", "reverted"]);
  });

  it("shows a change made with a plain path, whatever it is", () => {
    const session = start();
    must(session, { command: "document.set", path: "project.name", value: "New", author: AI });
    must(session, { command: "document.set", path: "extra", value: { a: 1 }, author: AI });
    must(session, { command: "document.set", path: "banks[0].circuits[0].cable.insulationRho", value: "500 Ccm/W", author: AI });
    expect(all(session).map((item) => item.title)).toEqual(["Project", "File", "Circuit C1 in B"]);
    expect(all(session)[2]!.lines).toHaveLength(1);
  });

  it("cannot be reviewed or hidden by the AI", () => {
    const { session } = fixture();
    for (const command of ["review.accept", "review.done", "review.revert"]) {
      expect(executeCommand(session, { command, author: AI, entry: 5, change: 0 }).errors[0]?.code).toBe("REVIEW_LOCKED");
    }
    const at = log(session).findIndex((entry) => entry.reviewStatus === "unreviewed");
    for (const [path, value] of [[`project.revisionLog[${at}].reviewStatus`, "reviewed"], ["project.revisionLog", []], ["project", { units: "us" }]] as const) {
      expect(executeCommand(session, { command: "document.set", path, value, author: AI }).errors[0]?.code, path).toBe("LOCKED");
    }
    // Sixty later edits do not push it out of the log either.
    for (let i = 0; i < 60; i++) must(session, { command: "soil.set", soil: { ambientEarthC: 21 + (i % 2) } });
    expect(list(reopen(session))).toHaveLength(2);
    expect(log(session)).toHaveLength(50);
  });

  it("does not record history for people, or show it in an exported drawing", () => {
    const { session } = fixture();
    expect(log(session).filter((entry) => entry.author !== AI).every((entry) => !("changes" in entry))).toBe(true);
    const drawing = JSON.stringify(must(session, { command: "drawing.export", bankId: "B", format: "svg" }));
    expect(drawing).toContain("<svg");
    expect(drawing).not.toContain("Grok");
  });

  it("opens older and damaged entries", () => {
    const saved = must(fixture().session, { command: "project.save" }).saved as { project: { revisionLog: Raw[] } };
    const entries = saved.project.revisionLog.filter((entry) => entry.reviewStatus === "unreviewed");
    delete entries[0]!.changes;
    entries[1]!.changes = [{ target: null }];
    const session = createSession();
    must(session, { command: "project.open", project: saved });
    expect(list(session).map((entry) => entry.changes)).toEqual([null, null]);
    expect(executeCommand(session, { command: "review.done" }).ok).toBe(true);
    expect(list(session)).toEqual([]);
  });
});

describe("AI changes and the other editing commands", () => {
  const conduit = (session: Session, id: string) => rawList(bank(session).conduits).find((item) => item.id === id)!;

  it("mean the same after a person switches the units", () => {
    const session = start();
    must(session, { command: "document.set", path: "banks[0].conduits[0].x", value: 7 });
    must(session, { command: "conduit.update", id: "D1", conduit: { x: 6 }, author: AI });
    must(session, { command: "project.update", project: { units: "si" } });
    // Still waiting for a person, and not reported as edited.
    expect(all(session).map((item) => item.state)).toEqual(["pending"]);
    expect(revert(session, "Conduit D1 in B").errors).toEqual([]);
    expect(conduit(session, "D1").x).toBe("7 in");
  });

  it("list a unit switch as one change, and reverting it keeps every size", () => {
    const session = start();
    must(session, { command: "document.set", path: "banks[0].conduits[0].x", value: 7 });
    must(session, { command: "project.update", project: { units: "si" }, author: AI });
    expect(all(session).map((item) => [item.title, item.lines])).toEqual([["Project", ["units: us → si"]]]);
    must(session, { command: "document.set", path: "banks[0].conduits[0].y", value: 180 });
    expect(revert(session, "Project").errors).toEqual([]);
    expect((root(session) as { project: Raw }).project.units).toBe("us");
    expect([conduit(session, "D1").x, conduit(session, "D1").y]).toEqual(["7 in", "180 mm"]);
  });

  it("do not claim a conduit went back while a duct spacer holds it", () => {
    const session = createSession();
    must(session, { command: "project.create" });
    must(session, { command: "bank.create", name: "B", envelope: { width: "24 in", height: "24 in", topDepth: "36 in" } });
    const array = (separation: number) => ({ command: "geometry.set", array: { rows: 2, columns: 2, typeId: "sch40-pvc-4", wallRho: "480 Ccm/W", spacer: { vendor: "ABB/Carlon", separation } } }) as CommandRequest;
    must(session, array(2));
    const before = inputs(session);
    must(session, { ...array(3), author: AI });
    const refused = revert(session, "Conduit D2 in B");
    expect(refused.errors[0]?.message).toContain("duct spacer");
    expect(all(session).find((item) => item.title === "Conduit D2 in B")!.state).toBe("pending");
    // The bank has no soil values yet, so the reply still lists those.
    expect(revert(session, "Bank B").changes?.length).toBeGreaterThan(0);
    expect(inputs(session)).toEqual(before);
  });

  it("take a split circuit back together again in one step, and follow a renamed conduit", () => {
    const session = start();
    must(session, { command: "conduit.add", conduit: { typeId: "sch40-pvc-4", x: "17 in", y: "7 in", wallRho: "480 Ccm/W" } });
    must(session, { command: "circuit.move", id: "C1", phase: "B", conduitId: "D2", author: AI });
    const [change, ...others] = all(session);
    expect([change!.title, others]).toEqual(["Circuit C1 in B", []]);
    must(session, { command: "conduit.update", id: "D1", conduit: { id: "X1" } });
    expect(all(session)[0]!.state).toBe("pending");
    expect(revert(session, "Circuit C1 in B").errors).toEqual([]);
    expect(rawList(bank(session).circuits)[0]).toMatchObject({ conduitId: "X1" });
    expect(rawList(bank(session).circuits)[0]!.placements).toBeUndefined();
  });

  it("cannot take over changed built-in data", () => {
    expect(executeCommand(start(), { command: "library.update", author: AI }).errors[0]?.code).toBe("LIBRARY_LOCKED");
  });
});
