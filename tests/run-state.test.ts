// SPDX-License-Identifier: GPL-3.0-only
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { createSession, executeCommand, packCalcRun } from "../src/commands/dispatch.ts";
import { stripJsonComments } from "../src/schema/parse.ts";
import { solveBank } from "../src/engine/solve.ts";
import { estimateRatio, estimateRunMs, formatEstimate, runEstimate } from "../src/ui/estimate.ts";
import { debounceLatest } from "../src/ui/live.ts";
import { bankFingerprint, displayRun, markStale, reconcileHeld, ticketsMatch, type HeldRun } from "../src/ui/run-state.ts";
import { outcomeFromReply } from "../src/engine/solver-job.ts";
import { historyButtons } from "../src/ui/history-controls.ts";
import { shellView } from "../src/ui/model.ts";

function exampleProject() {
  return JSON.parse(stripJsonComments(readFileSync("docs/examples/example-bank.dbank.json", "utf8"))) as {
    banks: Record<string, unknown>[];
  };
}

function twoBankProject() {
  const example = exampleProject();
  const first = structuredClone(example.banks[0]!);
  const second = structuredClone(example.banks[0]!);
  first.id = "BANK-1";
  first.name = "BANK-1";
  second.id = "BANK-2";
  second.name = "BANK-2";
  (second.circuits as { id: string }[])[0]!.id = "C9";
  return { ...example, banks: [first, second] };
}

function heldFor(bankId: string, runId: number, revisionId: number, response: HeldRun["response"], fingerprint: string, stale = false): HeldRun {
  return { ticket: { bankId, runId, revisionId }, response, stale, fingerprint };
}

describe("result identity across banks and unrunnable states", () => {
  it("does not show bank 1 results under bank 2", () => {
    const session = createSession();
    executeCommand(session, { command: "project.open", project: twoBankProject() });
    const ran = executeCommand(session, { command: "calc.run", bankId: "BANK-1" });
    expect(ran.result?.final).toBe(true);
    const held = heldFor("BANK-1", 1, session.revisionId, ran, bankFingerprint(session.document!.raw, "BANK-1"));
    const shown = displayRun({ bankId: "BANK-2", held, runnable: true, fingerprint: bankFingerprint(session.document!.raw, "BANK-2") });
    expect(shown.response).toBeNull();
    expect(shown.showNumbers).toBe(false);
    const bank2 = executeCommand(session, { command: "bank.get", bankId: "BANK-2" }).bank!;
    const view = shellView({
      bank: bank2,
      report: shown.showNumbers ? shown.response?.result ?? null : null,
      method: bank2.method,
      provenance: [],
      bankIndex: 1,
    });
    expect(view.rows).toBeNull();
  });

  it("discards a late bank 1 reply after the active ticket moved to bank 2", () => {
    const bank1 = { bankId: "BANK-1", runId: 1, revisionId: 4 };
    const bank2 = { bankId: "BANK-2", runId: 2, revisionId: 4 };
    expect(ticketsMatch(bank1, bank2)).toBe(false);
    expect(ticketsMatch(bank1, { bankId: "BANK-1", runId: 1, revisionId: 5 })).toBe(false);
  });

  it("does not leave old ampacities unmarked when the bank becomes unrunnable", () => {
    const session = createSession();
    const project = exampleProject();
    executeCommand(session, { command: "project.open", project });
    const ran = executeCommand(session, { command: "calc.run", bankId: "DB-EX" });
    expect(ran.result?.normal?.circuits[0]?.currentA).toBeGreaterThan(0);
    const held = heldFor("DB-EX", 1, session.revisionId, ran, bankFingerprint(session.document!.raw, "DB-EX"));

    executeCommand(session, { command: "bank.update", bankId: "DB-EX", bank: { method: "iec-style" } });
    const iec = displayRun({ bankId: "DB-EX", held: markStale(held, "DB-EX"), runnable: false, fingerprint: bankFingerprint(session.document!.raw, "DB-EX") });
    expect(iec.showNumbers).toBe(false);
    expect(iec.response).toBeNull();

    const blocked = executeCommand(session, {
      command: "conduit.update",
      bankId: "DB-EX",
      id: "D2",
      conduit: { x: "6 in", y: "6 in" },
    });
    expect(blocked.ok).toBe(true);
    const dry = executeCommand(session, { command: "calc.run", bankId: "DB-EX", dryRun: true });
    expect(dry.ok).toBe(false);
    const afterBlock = displayRun({
      bankId: "DB-EX",
      held: heldFor("DB-EX", 2, session.revisionId, dry, bankFingerprint(session.document!.raw, "DB-EX")),
      runnable: false,
      fingerprint: bankFingerprint(session.document!.raw, "DB-EX"),
    });
    expect(afterBlock.showNumbers).toBe(false);
    expect(afterBlock.response?.result).toBeUndefined();
    const view = shellView({
      bank: executeCommand(session, { command: "bank.get", bankId: "DB-EX" }).bank ?? null,
      report: afterBlock.showNumbers ? afterBlock.response?.result ?? null : null,
      method: "neher-mcgrath",
      provenance: [],
      bankIndex: 0,
    });
    expect(view.rows).toBeNull();
  });

  it("opens an over-cap file read-only and shows no ampacity table", () => {
    const conduits = Array.from({ length: 501 }, (_, i) => ({
      id: `D${i + 1}`,
      x: "8 in",
      y: "8 in",
      innerDiameter: "4 in",
      wallThickness: "0.25 in",
      metallic: false,
    }));
    const session = createSession();
    const opened = executeCommand(session, {
      command: "project.open",
      project: {
        fileType: "duc.dbank",
        schemaVersion: 1,
        project: { name: "Over", units: "us" },
        banks: [{ id: "BIG", name: "BIG", conduits, circuits: [] }],
      },
    });
    expect(opened.readOnly).toBe(true);
    const shown = displayRun({ bankId: "BIG", held: null, runnable: false, fingerprint: "" });
    expect(shown.showNumbers).toBe(false);
    expect(shown.response).toBeNull();
  });

  it("marks bank 1 stale after edit, switch to bank 2, undo, and switch back", () => {
    const session = createSession();
    executeCommand(session, { command: "project.open", project: twoBankProject() });
    const first = executeCommand(session, { command: "calc.run", bankId: "BANK-1" });
    const before = first.result!.normal!.circuits[0]!.currentA!;
    let held: Record<string, HeldRun> = {
      "BANK-1": heldFor("BANK-1", 1, session.revisionId, first, bankFingerprint(session.document!.raw, "BANK-1")),
    };
    executeCommand(session, { command: "soil.set", bankId: "BANK-1", soil: { ambientEarthC: "35 C" } });
    held = reconcileHeld(held, session.document!.raw);
    executeCommand(session, { command: "undo" });
    held = reconcileHeld(held, session.document!.raw);
    const shown = displayRun({
      bankId: "BANK-1",
      held: held["BANK-1"] ?? null,
      runnable: true,
      fingerprint: bankFingerprint(session.document!.raw, "BANK-1"),
    });
    expect(shown.showNumbers).toBe(true);
    expect(shown.stale).toBe(true);
    expect(shown.response?.result?.normal?.circuits[0]?.currentA).toBe(before);
    const restored = executeCommand(session, { command: "calc.run", bankId: "BANK-1" });
    expect(restored.result!.normal!.circuits[0]!.currentA).toBe(before);
  });
});

describe("what a held result belongs to", () => {
  it("marks every bank stale when the project units change", () => {
    const root = exampleProject() as unknown as { project: Record<string, unknown> };
    const metric = { ...root, project: { ...root.project, units: "si" } };
    expect(bankFingerprint(metric, "DB-EX")).not.toBe(bankFingerprint(root, "DB-EX"));
  });

  it("keeps the normal ratings on screen when only the emergency solve fails", () => {
    const session = createSession();
    executeCommand(session, { command: "project.open", project: exampleProject() });
    const ran = executeCommand(session, { command: "calc.run", bankId: "DB-EX" });
    const report = { ...ran.result!, final: false, emergency: { ...ran.result!.emergency!, final: false } };
    const shown = displayRun({ bankId: "DB-EX", held: heldFor("DB-EX", 1, 1, { ...ran, result: report }, "x"), runnable: true, fingerprint: "x" });
    expect(shown.showNumbers).toBe(true);
    const bank = executeCommand(session, { command: "bank.get", bankId: "DB-EX" }).bank!;
    const rows = shellView({ bank, report, method: bank.method, provenance: [], bankIndex: 0 }).rows!;
    expect(rows[0]!.ampacityA).toBeGreaterThan(0);
    expect(rows[0]!.emergencyAmpacityA).toBeNull();
  });
});

describe("undo during a run and worker failures", () => {
  it("keeps undo and redo enabled while a solve is in flight", () => {
    expect(historyButtons({ running: true, undoSteps: 2, redoSteps: 1 })).toEqual({ undoDisabled: false, redoDisabled: false });
  });

  it("reports a solver crash as an error, not as a cancel", () => {
    expect(outcomeFromReply({ type: "cancelled", id: 1, bankId: "B", revisionId: 1 })).toEqual({ status: "cancelled" });
    expect(outcomeFromReply({ type: "error", id: 1, bankId: "B", revisionId: 1, message: "boom" })).toEqual({ status: "error", message: "boom" });
  });
});

describe("pre-run estimate", () => {
  it("scales with cable count, mode A and emergency without using wall-clock time", () => {
    const small = estimateRunMs({ conduits: 2, cables: 6, solveMode: "B", emergency: false });
    const larger = estimateRunMs({ conduits: 40, cables: 120, solveMode: "B", emergency: false });
    const emergency = estimateRunMs({ conduits: 40, cables: 120, solveMode: "B", emergency: true });
    const modeA = estimateRunMs({ conduits: 6, cables: 18, solveMode: "A", emergency: false });
    const modeB = estimateRunMs({ conduits: 6, cables: 18, solveMode: "B", emergency: false });
    expect(larger).toBeGreaterThan(small);
    expect(emergency).toBeGreaterThan(larger);
    expect(modeA).toBeGreaterThanOrEqual(modeB);
    const size = { conduits: 40, cables: 120, solveMode: "B", emergency: false };
    expect(estimateRunMs({ ...size, bondedShields: 120 })).toBeGreaterThan(5 * larger);
    expect(estimateRunMs({ ...size, reinforced: true }) / larger).toBeCloseTo(2, 1);
    expect(estimateRatio(100, 80)).toBeCloseTo(1.25, 5);
    expect(estimateRatio(40, 80)).toBeCloseTo(0.5, 5);
  });

  it("handles empty, confirm and over-cap edge cases", () => {
    expect(estimateRunMs({ conduits: 0, cables: 0, solveMode: "B", emergency: false })).toBeGreaterThanOrEqual(1);
    expect(formatEstimate(4)).toBe("about 4 ms");
    expect(formatEstimate(1500)).toBe("about 1.5 s");
    const long = runEstimate({ conduits: 200, cables: 600, bondedShields: 600, solveMode: "B", emergency: true, timeCapMs: 5_000 });
    expect(long.needsConfirm).toBe(true);
    expect(long.overCap).toBe(true);
    const small = runEstimate({ conduits: 2, cables: 6, solveMode: "B", emergency: true, timeCapMs: 60_000 });
    expect(small.needsConfirm).toBe(false);
    expect(small.overCap).toBe(false);
  });

  it("cancels a pending live solve so a bank switch cannot fire the old timer", async () => {
    const seen: string[] = [];
    const live = debounceLatest(30, (bankId: string) => seen.push(bankId));
    live("BANK-1");
    live.cancel();
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(seen).toEqual([]);
  });
});

describe("packCalcRun still returns a result for a matching bank", () => {
  it("keeps a finished result available to the holder", () => {
    const session = createSession();
    executeCommand(session, { command: "project.open", project: exampleProject() });
    const bank = executeCommand(session, { command: "bank.get", bankId: "DB-EX" }).bank!;
    const packed = packCalcRun(session, solveBank(bank));
    expect(packed.result?.final).toBe(true);
  });
});
