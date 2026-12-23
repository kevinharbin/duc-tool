// SPDX-License-Identifier: GPL-3.0-only
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { createSession, executeCommand, packCalcRun } from "../src/commands/dispatch.ts";
import { parseProject, stripJsonComments } from "../src/schema/parse.ts";
import { solveBank } from "../src/engine/solve.ts";
import { estimateRatio, estimateRunMs, formatEstimate, runEstimate } from "../src/ui/estimate.ts";
import { debounceLatest } from "../src/ui/live.ts";
import { displayRun, markStale, ticketsMatch, type HeldRun } from "../src/ui/run-state.ts";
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

function heldFor(bankId: string, runId: number, revisionId: number, response: HeldRun["response"], stale = false): HeldRun {
  return { ticket: { bankId, runId, revisionId }, response, stale };
}

describe("result identity across banks and unrunnable states", () => {
  it("does not show bank 1 results under bank 2", () => {
    const session = createSession();
    executeCommand(session, { command: "project.open", project: twoBankProject() });
    const ran = executeCommand(session, { command: "calc.run", bankId: "BANK-1" });
    expect(ran.result?.final).toBe(true);
    const held = heldFor("BANK-1", 1, session.revisionId, ran);
    const shown = displayRun({ bankId: "BANK-2", held, runnable: true });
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
    const held = heldFor("DB-EX", 1, session.revisionId, ran);

    executeCommand(session, { command: "bank.update", bankId: "DB-EX", bank: { method: "iec-style" } });
    const iec = displayRun({ bankId: "DB-EX", held: markStale(held, "DB-EX"), runnable: false });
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
      held: heldFor("DB-EX", 2, session.revisionId, dry),
      runnable: false,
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
    const shown = displayRun({ bankId: "BIG", held: null, runnable: false });
    expect(shown.showNumbers).toBe(false);
    expect(shown.response).toBeNull();
  });
});

describe("pre-run estimate", () => {
  function timedBank(conduits: number, mode: "A" | "B", emergency: boolean) {
    const ducts = [];
    const circuits = [];
    for (let i = 0; i < conduits; i++) {
      const col = i % 12;
      const row = Math.floor(i / 12);
      ducts.push({
        id: `D${i + 1}`,
        x: `${6 + col * 8} in`,
        y: `${6 + row * 8} in`,
        innerDiameter: "5 in",
        wallThickness: "0.25 in",
        wallRho: "600 Ccm/W",
        metallic: false,
        magnetic: false,
      });
      circuits.push({
        id: `C${i + 1}`,
        conduitId: `D${i + 1}`,
        role: "solve-for",
        loadFactor: 1,
        phases: 3,
        arrangement: "equilateral",
        bonding: "none",
        cable: {
          material: "Cu",
          sizeKcmil: 500,
          conductorDiameter: "0.813 in",
          insulationThickness: "0.188 in",
          jacketThickness: "0 in",
          insulationRho: "500 Ccm/W",
          tempNormalC: 75,
          ...(emergency ? { tempEmergC: 90, tempEmergSource: "user" } : {}),
        },
      });
    }
    return parseProject({
      fileType: "duc.dbank",
      schemaVersion: 1,
      project: { name: "T", units: "us" },
      banks: [{
        id: "B",
        name: "B",
        method: "neher-mcgrath",
        solveMode: mode,
        frequencyHz: 60,
        ambientEarthC: "20 C",
        earthRho: "90 Ccm/W",
        concreteRho: "85 Ccm/W",
        installation: "duct-bank",
        envelope: { width: `${8 + 12 * 8} in`, height: `${8 + Math.ceil(conduits / 12) * 8} in`, topDepth: "30 in" },
        conduits: ducts,
        circuits,
      }],
    }).banks[0]!;
  }

  function medianMs(bank: ReturnType<typeof timedBank>): number {
    solveBank(bank);
    const times = [0, 1, 2].map(() => {
      const t0 = performance.now();
      solveBank(bank);
      return performance.now() - t0;
    }).sort((a, b) => a - b);
    return times[1]!;
  }

  it.each([
    { conduits: 20, mode: "B" as const, emergency: true },
    { conduits: 40, mode: "B" as const, emergency: false },
    { conduits: 40, mode: "A" as const, emergency: false },
  ])("stays within about ×2 for $conduits conduits, mode $mode, emergency $emergency", ({ conduits, mode, emergency }) => {
    const bank = timedBank(conduits, mode, emergency);
    const measured = medianMs(bank);
    const estimate = estimateRunMs({
      conduits: bank.conduits.length,
      cables: bank.conductors.length,
      solveMode: mode,
      emergency,
    });
    const ratio = estimateRatio(estimate, measured);
    expect(ratio).toBeGreaterThanOrEqual(0.5);
    expect(ratio).toBeLessThanOrEqual(2);
  });

  it("keeps a small-bank estimate in the same range as a short solve", () => {
    const bank = timedBank(6, "B", false);
    const measured = medianMs(bank);
    const estimate = estimateRunMs({
      conduits: bank.conduits.length,
      cables: bank.conductors.length,
      solveMode: "B",
      emergency: false,
    });
    expect(estimate).toBeGreaterThanOrEqual(1);
    expect(estimate).toBeLessThanOrEqual(Math.max(50, measured * 2));
    expect(measured).toBeLessThan(50);
  });

  it("handles empty, confirm and over-cap edge cases", () => {
    expect(estimateRunMs({ conduits: 0, cables: 0, solveMode: "B", emergency: false })).toBeGreaterThanOrEqual(1);
    expect(formatEstimate(4)).toBe("about 4 ms");
    expect(formatEstimate(1500)).toBe("about 1.5 s");
    const long = runEstimate({ conduits: 200, cables: 600, solveMode: "B", emergency: true, timeCapMs: 5_000 });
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
