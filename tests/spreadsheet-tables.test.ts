// SPDX-License-Identifier: GPL-3.0-only
/** Spreadsheet tables. Issue 29. Banks here are made up: EXAMPLE DATA. */
import { describe, expect, it } from "vitest";
import "../src/commands/register-cables.ts";
import { createSession, executeCommand, type CommandRequest, type Session } from "../src/commands/dispatch.ts";
import { highlightedIds } from "../src/ui/model.ts";
import { cableLevelChoices, cableRowsFor, chooseCableLevel, cableSelectionOf, materialChoices, resolveConduitType, sizeChoices, usableCables, type CableLevel } from "../src/ui/tables/cascade.ts";
import { rowsFor } from "../src/ui/tables/rows.ts";
import {
  cableDraft,
  commandsForWrites,
  drawingSelectionFromSheet,
  planFillDown,
  planPaste,
  sheetRowsFromDrawing,
  type SheetContext,
} from "../src/ui/tables/sheet.ts";
import { parseTsv } from "../src/ui/tables/tsv.ts";
import { emptyView, visibleRows } from "../src/ui/tables/view.ts";
import { columnsFor } from "../src/ui/tables/rows.ts";
import { bankLayout, rawList, type Raw } from "../src/schema/layout.ts";

const PVC5 = { typeId: "sch40-pvc-5", wallRho: "480" };
const LV = { id: "SW-10000-500", insulationRho: "350" };

function start(): Session {
  const session = createSession();
  must(session, { command: "project.create" });
  must(session, { command: "bank.create", name: "B", envelope: { width: "30", height: "30", topDepth: "36" } });
  must(session, { command: "conduit.add", conduit: { ...PVC5, x: "8", y: "8" } });
  must(session, { command: "conduit.add", conduit: { ...PVC5, x: "16", y: "8" } });
  must(session, { command: "circuit.add", conduitId: "D1", cableRow: LV });
  must(session, { command: "circuit.add", conduitId: "D2", cableRow: LV });
  must(session, { command: "batch", commands: [
    { command: "document.set", path: "banks[0].ambientEarthC", value: 20 },
    { command: "document.set", path: "banks[0].earthRho", value: "90 Ccm/W" },
    { command: "document.set", path: "banks[0].concreteRho", value: "55 Ccm/W" },
  ] });
  return session;
}

function must(session: Session, request: CommandRequest) {
  const before = session.revisionId;
  const done = executeCommand(session, request);
  expect(done.errors.filter((issue) => !issue.path?.startsWith("banks[")), JSON.stringify(done.errors)).toEqual([]);
  if (request.command !== "project.create") expect(session.revisionId).toBeGreaterThan(before);
  return done;
}

function ctxOf(session: Session): SheetContext {
  const bank = (session.document!.raw as { banks: Raw[] }).banks[0]!;
  const layout = bankLayout(session.document!.raw, "B")!;
  return { bankId: "B", conduits: rawList(bank.conduits), circuits: rawList(bank.circuits), conduitIds: layout.conduits.map((item) => item.id), units: "us" };
}

function dry(session: Session) {
  return (request: CommandRequest) => {
    const done = executeCommand(session, { ...request, dryRun: true });
    return done.ok ? null : done.errors.map((issue) => issue.message).join(" ");
  };
}

function snapshot(session: Session) {
  return { raw: JSON.stringify(session.document!.raw), undo: session.undo.length };
}

describe("spreadsheet tables", () => {
  it("parses Excel TSV, including quoted cells", () => {
    expect(parseTsv("8\t9\n10\t11\n")).toEqual([["8", "9"], ["10", "11"]]);
    expect(parseTsv("\"a\tb\"\tc")).toEqual([["a\tb", "c"]]);
  });

  it("offers only valid conduit sizes and refuses 8 in RGS", () => {
    expect(sizeChoices("rgs").map((choice) => choice.value)).not.toContain("8");
    expect(sizeChoices("sch40-pvc").map((choice) => choice.value)).toContain("8");
    expect(materialChoices("8").map((choice) => choice.value)).not.toContain("rgs");
    expect(resolveConduitType("8 in", "RGS")).toEqual({ ok: false, message: "There is no 8 in RGS conduit." });
    expect(resolveConduitType("5", "Sch 40 PVC")).toEqual({ ok: true, typeId: "sch40-pvc-5" });
  });

  it("rejects a paste with one invalid cell and leaves the document and undo stack unchanged", () => {
    const session = start();
    const before = snapshot(session);
    const ctx = ctxOf(session);
    const rows = rowsFor("positions", { conduits: ctx.conduits, circuits: ctx.circuits, layout: bankLayout(session.document!.raw, "B"), units: "us", unvalidatedPaths: [] });
    const columns = columnsFor("positions", "us");
    const planned = planPaste(
      "positions",
      rows,
      columns,
      { table: "positions", active: { rowId: "D1", columnId: "x" }, anchor: { rowId: "D1", columnId: "x" } },
      "9\tnot-a-length\n11\t12",
      ctx,
      dry(session),
    );
    expect(planned.ok).toBe(false);
    if (planned.ok) return;
    expect(planned.errors.length).toBeGreaterThan(0);
    expect(planned.errors.some((error) => error.rowId === "D1" && /y|length|number/i.test(error.message + error.columnId))).toBe(true);
    expect(snapshot(session)).toEqual(before);
  });

  it("applies a valid paste as one undo step", () => {
    const session = start();
    const undo = session.undo.length;
    const ctx = ctxOf(session);
    const rows = rowsFor("positions", { conduits: ctx.conduits, circuits: ctx.circuits, layout: bankLayout(session.document!.raw, "B"), units: "us", unvalidatedPaths: [] });
    const planned = planPaste(
      "positions",
      rows,
      columnsFor("positions", "us"),
      { table: "positions", active: { rowId: "D1", columnId: "x" }, anchor: { rowId: "D1", columnId: "x" } },
      "9\t10\n17\t11",
      ctx,
      dry(session),
    );
    expect(planned.ok).toBe(true);
    if (!planned.ok) return;
    must(session, { command: "batch", commands: planned.commands, summary: "Paste table cells" });
    expect(session.undo.length).toBe(undo + 1);
    const layout = bankLayout(session.document!.raw, "B")!;
    expect(layout.conduits[0]!.xM).toBeCloseTo(9 * 0.0254, 6);
    expect(layout.conduits[1]!.yM).toBeCloseTo(11 * 0.0254, 6);
    executeCommand(session, { command: "undo" });
    expect(bankLayout(session.document!.raw, "B")!.conduits[0]!.xM).toBeCloseTo(8 * 0.0254, 6);
  });

  it("fills down as one batch and one undo step, validating each cell", () => {
    const session = start();
    const undo = session.undo.length;
    const ctx = ctxOf(session);
    const rows = rowsFor("positions", { conduits: ctx.conduits, circuits: ctx.circuits, layout: bankLayout(session.document!.raw, "B"), units: "us", unvalidatedPaths: [] });
    const planned = planFillDown(
      "positions",
      rows,
      columnsFor("positions", "us"),
      { table: "positions", active: { rowId: "D2", columnId: "x" }, anchor: { rowId: "D1", columnId: "x" } },
      ctx,
      dry(session),
    );
    expect(planned.ok).toBe(true);
    if (!planned.ok) return;
    must(session, { command: "batch", commands: planned.commands, summary: "Fill table cells down" });
    expect(session.undo.length).toBe(undo + 1);
    expect(bankLayout(session.document!.raw, "B")!.conduits[1]!.xM).toBeCloseTo(8 * 0.0254, 6);

    const bad = planFillDown(
      "conduits",
      rowsFor("conduits", { conduits: ctxOf(session).conduits, circuits: ctx.circuits, layout: bankLayout(session.document!.raw, "B"), units: "us", unvalidatedPaths: [] }),
      columnsFor("conduits", "us"),
      { table: "conduits", active: { rowId: "D2", columnId: "wallRho" }, anchor: { rowId: "D1", columnId: "wallRho" } },
      ctxOf(session),
      dry(session),
    );
    expect(bad.ok).toBe(true);
  });

  it("refuses an invalid fill-down cell and writes nothing", () => {
    const session = start();
    const before = snapshot(session);
    const ctx = ctxOf(session);
    const rows = rowsFor("conduits", { conduits: ctx.conduits, circuits: ctx.circuits, layout: bankLayout(session.document!.raw, "B"), units: "us", unvalidatedPaths: [] });
    rows[0]!.values.wallRho = "0";
    const planned = planFillDown(
      "conduits",
      rows,
      columnsFor("conduits", "us"),
      { table: "conduits", active: { rowId: "D2", columnId: "wallRho" }, anchor: { rowId: "D1", columnId: "wallRho" } },
      ctx,
      dry(session),
    );
    expect(planned.ok).toBe(false);
    expect(snapshot(session).raw).toBe(before.raw);
  });

  it("refuses 8 in RGS through the same conduit update the form uses", () => {
    const session = start();
    const ctx = ctxOf(session);
    const planned = commandsForWrites("conduits", "D1", { size: "8 in", material: "RGS" }, ctx);
    expect(planned.ok).toBe(false);
    if (planned.ok) return;
    expect(planned.message).toMatch(/8 in RGS/);
    const dryReason = dry(session)({ command: "conduit.update", bankId: "B", id: "D1", conduit: { typeId: "rgs-8" } });
    expect(dryReason).toMatch(/rgs-8|no built-in/i);
  });

  it("sorts and filters the view without changing the document or the undo stack", () => {
    const session = start();
    const before = snapshot(session);
    const ctx = ctxOf(session);
    const rows = rowsFor("positions", { conduits: ctx.conduits, circuits: ctx.circuits, layout: bankLayout(session.document!.raw, "B"), units: "us", unvalidatedPaths: [] });
    const columns = columnsFor("positions", "us");
    const sorted = visibleRows(rows, columns, { sorting: [{ id: "id", desc: true }], columnFilters: [] });
    expect(sorted.map((row) => row.id)).toEqual(["D2", "D1"]);
    const filtered = visibleRows(rows, columns, { sorting: [], columnFilters: [{ id: "id", value: "D1" }] });
    expect(filtered.map((row) => row.id)).toEqual(["D1"]);
    expect(emptyView()).toEqual({ sorting: [], columnFilters: [] });
    expect(snapshot(session)).toEqual(before);
  });

  it("keeps table range selection and drawing selection in sync both ways", () => {
    const session = start();
    const ctx = ctxOf(session);
    const layout = bankLayout(session.document!.raw, "B")!;
    const positions = rowsFor("positions", { conduits: ctx.conduits, circuits: ctx.circuits, layout, units: "us", unvalidatedPaths: [] });
    const circuits = rowsFor("circuits", { conduits: ctx.conduits, circuits: ctx.circuits, layout, units: "us", unvalidatedPaths: [] });
    expect(drawingSelectionFromSheet("positions", ["D1", "D2"])).toEqual({ kind: "conduit", id: "D2", ids: ["D1", "D2"] });
    expect(sheetRowsFromDrawing("positions", { kind: "conduit", id: "D2", ids: ["D1", "D2"] }, positions, ctx.circuits)).toEqual(["D1", "D2"]);
    expect(sheetRowsFromDrawing("circuits", { kind: "conduit", id: "D1" }, circuits, ctx.circuits)).toEqual(["C1"]);
    expect(sheetRowsFromDrawing("positions", { kind: "circuit", id: "C2" }, positions, ctx.circuits)).toEqual(["D2"]);
    const bank = executeCommand(session, { command: "bank.get", bankId: "B" }).bank!;
    expect(highlightedIds(bank, { kind: "conduit", id: "D2", ids: ["D1", "D2"] }).conduits).toEqual(["D1", "D2"]);
    expect(highlightedIds(bank, { kind: "circuit", id: "C2", ids: ["C1", "C2"] }).circuits).toEqual(["C1", "C2"]);
  });

  function sheet(session: Session, kind: "positions" | "circuits" | "cables") {
    const ctx = ctxOf(session);
    return { ctx, columns: columnsFor(kind, "us"), rows: rowsFor(kind, { conduits: ctx.conduits, circuits: ctx.circuits, layout: bankLayout(session.document!.raw, "B"), units: "us", unvalidatedPaths: [] }) };
  }
  const cable = (session: Session, i = 0) => ctxOf(session).circuits[i]!.cable as Raw;

  it("keeps a cable's own limits when only its thermal values are edited", () => {
    const session = start();
    must(session, { command: "document.set", path: "banks[0].circuits[0].cable.tempNormalC", value: 75 });
    const before = structuredClone(cable(session));
    const { ctx } = sheet(session, "cables");
    const planned = commandsForWrites("cables", "C1", { insulationRho: "349", jacketRho: "400" }, ctx);
    if (!planned.ok) throw new Error(planned.message);
    must(session, { command: "batch", commands: planned.commands });
    expect(cable(session)).toEqual({ ...before, insulationRho: "349 Ccm/W", jacketRho: "400 Ccm/W" });
    // Naming the cable it already has changes nothing.
    expect(commandsForWrites("cables", "C1", { libraryId: LV.id }, ctx)).toEqual({ ok: true, commands: [] });
    for (const [values, code] of [[{ insulationRho: "" }, "CABLE"], [{ insulationRho: "-1" }, null], [{ shieldRdc20: "5" }, "SHIELD"], [{ sizeKcmil: 750 }, null]] as const) {
      const refused = executeCommand(session, { command: "circuit.update", id: "C1", cableValues: values as Record<string, unknown> });
      expect(refused.ok, JSON.stringify(values)).toBe(false);
      if (code) expect(refused.errors[0]!.code).toBe(code);
    }
  });

  it("edits the thermal values of a cable that is not from the library", () => {
    const session = start();
    must(session, { command: "document.set", path: "banks[0].circuits[0].cable.libraryId", value: undefined });
    const planned = commandsForWrites("cables", "C1", { insulationRho: "300" }, ctxOf(session));
    if (!planned.ok) throw new Error(planned.message);
    must(session, { command: "batch", commands: planned.commands });
    expect(cable(session).insulationRho).toBe("300 Ccm/W");
  });

  it("pastes from the top left of the selection, and one cell into all of it", () => {
    const session = start();
    for (const y of ["18", "26"]) must(session, { command: "conduit.add", conduit: { ...PVC5, x: "8", y } });
    const { ctx, rows, columns } = sheet(session, "positions");
    const picked = { table: "positions" as const, anchor: { rowId: "D1", columnId: "x" }, active: { rowId: "D2", columnId: "x" } };
    const two = planPaste("positions", rows, columns, picked, "9\n17", ctx, dry(session));
    expect(two.ok && two.commands.map((item) => [item.id, item.conduit!.x])).toEqual([["D1", "9"], ["D2", "17"]]);
    const one = planPaste("positions", rows, columns, { ...picked, active: { rowId: "D3", columnId: "x" } }, "9", ctx, dry(session));
    expect(one.ok && one.commands.map((item) => item.id)).toEqual(["D1", "D2", "D3"]);
    // Cells that already hold the value are not written.
    expect(planPaste("positions", rows, columns, picked, "8\n16", ctx, dry(session))).toEqual({ ok: true, commands: [] });
  });

  it("offers only cable choices that lead to a cable", () => {
    const columnOf: Record<CableLevel, string> = { family: "family", voltageLevel: "voltageLevel", material: "cableMaterial", configuration: "configuration", size: "cableSize" };
    const levels = Object.keys(columnOf) as CableLevel[];
    const families = [...new Map(usableCables.map((row) => [JSON.stringify(cableSelectionOf(row)), row])).values()];
    for (const row of families.filter((_, i) => i % 7 === 0)) {
      const selection = cableSelectionOf(row);
      for (const level of levels) {
        for (const choice of cableLevelChoices(selection, level)) {
          let next = chooseCableLevel(selection, level, choice.value)!;
          for (const open of levels.filter((item) => !next[item])) next = next[open] ? next : chooseCableLevel(next, open, cableLevelChoices(next, open)[0]!.value)!;
          expect(cableRowsFor(next).length, `${row.id} ${level} ${choice.value}`).toBeGreaterThan(0);
        }
      }
    }
  });

  it("holds a cable choice until one row is left", () => {
    const session = start();
    const { rows } = sheet(session, "cables");
    const family = cableDraft(rows[0]!, "family", "M1")!;
    expect(family).toMatchObject({ family: "M1", libraryId: "" });
    expect(cableDraft(rows[0]!, "family", "nothing")).toBeNull();
    const size = cableDraft(rows[0]!, "cableSize", "750 kcmil")!;
    expect(size.libraryId).not.toBe("");
    const planned = commandsForWrites("cables", "C1", { libraryId: size.libraryId! }, ctxOf(session));
    expect(planned.ok && planned.commands[0]!.cableRow).toMatchObject({ id: size.libraryId, insulationRho: "350 Ccm/W" });
  });
});
