// SPDX-License-Identifier: GPL-3.0-only
/** Conduit and spacer libraries, and project copies. Issue 20. */
import { describe, expect, it } from "vitest";
import { createSession, executeCommand, type CommandRequest, type Session } from "../src/commands/dispatch.ts";
import { CONDUIT_TYPES } from "../src/library/conduits.ts";
import { SPACERS } from "../src/library/spacers.ts";
import type { Raw } from "../src/schema/layout.ts";

function start(): Session {
  const session = createSession();
  executeCommand(session, { command: "project.create" });
  return session;
}
const send = (session: Session, request: CommandRequest) => executeCommand(session, request);
const library = (session: Session) => (session.document!.raw as { library: Record<string, Raw[]> }).library;

describe("built-in rows", () => {
  it("cites a source on every row", () => {
    for (const row of [...CONDUIT_TYPES, ...SPACERS]) expect(row.source.length, row.id).toBeGreaterThan(10);
    expect(new Set(SPACERS.map((row) => row.id)).size).toBe(SPACERS.length);
    expect(CONDUIT_TYPES).toHaveLength(35 + 11 + 26 + 24 + 13);
    expect(SPACERS).toHaveLength(19 + 14);
  });

  // The "built-in c-c" column of Core spec section 3, typed out so the sum is checked against the signed table.
  const SPEC: Record<string, number[]> = {
    "CARLON-SNAPLOC-2": [3.875, 4.375, 5.375], "CARLON-SNAPLOC-3": [5, 5.5, 6.5], "CARLON-SNAPLOC-4": [5.5, 6, 6.5, 7.5],
    "CARLON-SNAPLOC-5": [7.063, 7.563, 8.563], "CARLON-SNAPLOC-6": [8.125, 8.625, 9.625], "CARLON-SNAPLOC-8": [10.125, 10.625, 11.625],
    "UDI-WUNPEECE-2": [4.375, 5.375], "UDI-WUNPEECE-3": [5.5, 6.5], "UDI-WUNPEECE-4": [5.5, 6, 6.5, 7.5],
    "UDI-WUNPEECE-5": [7.063, 7.563, 8.563], "UDI-WUNPEECE-6": [8.625, 9.625], "UDI-WUNPEECE-8": [10.625],
  };

  it.each(SPACERS.map((row) => [row.id, row] as const))("%s: pitch is conduit OD + separation", (_, row) => {
    const od = CONDUIT_TYPES.find((type) => type.tradeSize === row.tradeSize)!.odIn;
    expect(row.pitchIn).toBeCloseTo(od + row.separationIn, 9);
    expect(SPEC[row.id.replace(/x.*/, "")]).toContain(row.pitchIn);
    for (const [name, catalog] of [["horizontal", row.catalogPitchH], ["vertical", row.catalogPitchV]] as const) {
      const noted = row.notes.some((note) => note.startsWith(`The catalog ${name} spacing`));
      expect(noted, name).toBe(catalog != null && Math.abs(catalog - row.pitchIn) > 0.0625);
    }
  });

  it("notes what the spec notes: every Carlon horizontal pitch, and only 4 in x 1 in vertically", () => {
    const has = (name: string) => SPACERS.filter((row) => row.notes.some((note) => note.includes(`catalog ${name}`))).map((row) => row.id);
    expect(has("horizontal")).toEqual(SPACERS.filter((row) => row.vendor === "ABB/Carlon").map((row) => row.id));
    expect(has("vertical")).toEqual(["CARLON-SNAPLOC-4x1"]);
  });
});

describe("commands", () => {
  it("lists by vendor, size and separation, with no project open", () => {
    const session = createSession();
    expect(send(session, { command: "spacer.list" }).spacers).toHaveLength(SPACERS.length);
    const found = send(session, { command: "spacer.list", spacer: { vendor: "udi", tradeSize: "4", separationIn: 2 } });
    expect(found.spacers!.map((row) => row.partBase)).toEqual(["4W20-2"]);
    expect(found.libraryVersion).toBeTruthy();
  });

  it("copies a spacer to the project, keeps the pitch rule, and drops the citation when a value changes", () => {
    const session = start();
    expect(send(session, { command: "spacer.add", copyOf: "CARLON-SNAPLOC-4x2" }).ok).toBe(true);
    const listed = () => send(session, { command: "spacer.list" }).spacers!.find((row) => row.id === "CARLON-SNAPLOC-4x2-copy")!;
    expect(listed()).toMatchObject({ builtIn: false, pitchIn: 6.5, source: expect.stringContaining("TDS000674") });
    send(session, { command: "spacer.update", id: listed().id, row: { separationIn: "2.5" } });
    expect(listed()).toMatchObject({ pitchIn: 7, source: "" });
    expect(SPACERS.find((row) => row.id === "CARLON-SNAPLOC-4x2")!.pitchIn).toBe(6.5);
    send(session, { command: "undo" });
    expect(listed().pitchIn).toBe(6.5);
    send(session, { command: "spacer.add", row: { id: "X-1", vendor: "X", tradeSize: "4", separationIn: 2 } });
    expect(send(session, { command: "spacer.list", spacer: { vendor: "X" } }).spacers![0]).toMatchObject({ odIn: 4.5, pitchIn: 6.5, source: "" });
  });

  it("refuses to change a built-in row, a reused id and bad values", () => {
    const session = start();
    for (const request of [
      { command: "spacer.update", id: "CARLON-SNAPLOC-4x2", row: { separationIn: 1 } },
      { command: "conduitType.update", id: "rgs-4", row: { wallIn: 1 } },
      { command: "spacer.add", copyOf: "nope" },
      { command: "spacer.add", copyOf: "UDI-WUNPEECE-4x2", row: { id: "udi-wunpeece-4x2" } },
      { command: "spacer.add", row: { id: "Y", tradeSize: "4" } },
      { command: "spacer.add", row: { id: "Y", tradeSize: "4", separationIn: -1 } },
      { command: "conduitType.add", copyOf: "rgs-4", row: { wallIn: 3 } },
      { command: "conduitType.add", copyOf: "rgs-4", row: { metallic: "yes" } },
    ]) expect(send(session, request).ok, JSON.stringify(request)).toBe(false);
    expect((session.document!.raw as Raw).library).toBeUndefined();
  });

  it("places a project conduit type, and saves it in the file", () => {
    const session = start();
    send(session, { command: "bank.create", name: "B", envelope: { width: 30, height: 24, topDepth: 36 } });
    send(session, { command: "conduitType.add", copyOf: "sch40-pvc-4", row: { id: "EB-4", materialLabel: "Type EB", wallIn: 0.1, source: "Sheet 7" } });
    expect(library(session).conduitTypes![0]).toMatchObject({ id: "EB-4", odIn: 4.5, wallIn: 0.1, metallic: false, source: "Sheet 7" });
    send(session, { command: "conduit.add", conduit: { typeId: "EB-4", x: 8, y: 8 } });
    const conduit = (session.document!.raw as { banks: { conduits: Raw[] }[] }).banks[0]!.conduits[0]!;
    expect(conduit).toMatchObject({ typeId: "EB-4", innerDiameter: "4.3 in", metallic: false });
    const saved = JSON.parse(JSON.stringify(send(session, { command: "project.save" }).saved)) as unknown;
    const again = createSession();
    const opened = send(again, { command: "project.open", project: saved });
    expect(opened.warnings.filter((issue) => issue.code === "UNKNOWN_FIELD")).toEqual([]);
    expect(send(again, { command: "conduit.add", conduit: { typeId: "EB-4", x: 20, y: 8 } }).changes).toHaveLength(1);
  });
});
