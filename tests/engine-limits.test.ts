// SPDX-License-Identifier: GPL-3.0-only
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { createSession, executeCommand } from "../src/commands/dispatch.ts";
import { rawBankSize } from "../src/commands/size.ts";
import { HARD_CABLE_LIMIT, HARD_CONDUIT_LIMIT, LIVE_DEBOUNCE_MS, SOFT_CABLE_LIMIT, SOFT_CONDUIT_LIMIT } from "../src/engine/limits.ts";
import { solveBank } from "../src/engine/solve.ts";
import { runSolveJob, type SolveJobReply } from "../src/engine/solver-job.ts";
import { parseProject, stripJsonComments } from "../src/schema/parse.ts";
import { runEstimate } from "../src/ui/estimate.ts";
import { debounceLatest } from "../src/ui/live.ts";
import { shellView } from "../src/ui/model.ts";

function exampleProject() {
  return JSON.parse(stripJsonComments(readFileSync("docs/examples/example-bank.dbank.json", "utf8"))) as unknown;
}

function tiny(extra: Record<string, unknown> = {}) {
  return {
    fileType: "duc.dbank",
    schemaVersion: 1,
    project: { name: "Tiny", units: "us" },
    banks: [
      {
        id: "DB-1",
        name: "DB-1",
        method: "neher-mcgrath",
        solveMode: "B",
        frequencyHz: 60,
        ambientEarthC: "20 C",
        earthRho: "90 Ccm/W",
        concreteRho: "85 Ccm/W",
        installation: "duct-bank",
        envelope: { width: "400 in", height: "400 in", topDepth: "30 in" },
        conduits: [
          {
            id: "D1",
            x: "8 in",
            y: "8 in",
            innerDiameter: "4 in",
            wallThickness: "0.25 in",
            wallRho: "600 Ccm/W",
            metallic: false,
            magnetic: false,
          },
        ],
        circuits: [
          {
            id: "C1",
            conduitId: "D1",
            role: "solve-for",
            loadFactor: 1,
            phases: 3,
            arrangement: "equilateral",
            bonding: "none",
            cable: {
              material: "Cu",
              sizeKcmil: 500,
              layFactor: 1.02,
              conductorDiameter: "0.813 in",
              insulationThickness: "0.188 in",
              jacketThickness: "0 in",
              insulationRho: "500 Ccm/W",
              tempNormalC: 75,
            },
          },
        ],
        ...extra,
      },
    ],
  };
}

function manyConduits(count: number) {
  return Array.from({ length: count }, (_, i) => ({
    id: `D${i + 1}`,
    x: `${8 + (i % 20) * 8} in`,
    y: `${8 + Math.floor(i / 20) * 8} in`,
    innerDiameter: "4 in",
    wallThickness: "0.25 in",
    wallRho: "600 Ccm/W",
    metallic: false,
    magnetic: false,
  }));
}

function goldenBanks() {
  const example = parseProject(exampleProject());
  const tinyBank = parseProject(tiny()).banks[0]!;
  const mode = (solveMode: "A" | "B") => {
    const duct = (id: string, x: string, y: string) => ({
      id, x, y, innerDiameter: "5 in", wallThickness: "0.25 in", wallRho: "650 Ccm/W", metallic: false, magnetic: false,
    });
    return parseProject({
      fileType: "duc.dbank",
      schemaVersion: 1,
      project: { name: "AmpCalc Ex1a", units: "us" },
      banks: [{
        id: "EX1A", name: "EX1A", method: "neher-mcgrath", solveMode, frequencyHz: 60,
        ambientEarthC: "20 C", earthRho: "90 Ccm/W", concreteRho: "85 Ccm/W",
        diffusivity: { mode: "from-rho" }, installation: "duct-bank",
        envelope: { width: "19 in", height: "26.5 in", topDepth: "30 in" },
        conduits: [duct("D1", "5.75 in", "5.75 in"), duct("D2", "13.25 in", "5.75 in"), duct("D3", "5.75 in", "13.25 in"), duct("D4", "13.25 in", "13.25 in"), duct("D5", "5.75 in", "20.75 in"), duct("D6", "13.25 in", "20.75 in")],
        circuits: ["D1", "D2", "D3", "D4", "D5", "D6"].map((conduitId, i) => ({
          id: `C${i + 1}`, conduitId, role: "solve-for", loadFactor: 1, arrangement: "equilateral", bonding: "none", phases: 3, construction: "1/C",
          cable: { material: "Cu", sizeKcmil: 500, layFactor: 1.02, ks: 1, kp: 1, conductorDiameter: "0.813 in", insulationThickness: "0.188 in", jacketThickness: "0 in", insulationRho: "500 Ccm/W", tempNormalC: 75 },
        })),
      }],
    }).banks[0]!;
  };
  return [
    { name: "example", bank: example.banks[0]! },
    { name: "tiny", bank: tinyBank },
    { name: "ampcalc-ex1a-A", bank: mode("A") },
    { name: "ampcalc-ex1a-B", bank: mode("B") },
  ];
}

describe("worker identity", () => {
  it.each(goldenBanks())("matches the main-thread solve on $name", ({ bank }) => {
    const main = solveBank(bank);
    let worker: ReturnType<typeof solveBank> | null = null;
    runSolveJob({ type: "solve", id: 1, bankId: bank.id, revisionId: 1, bank }, (reply) => {
      if (reply.type === "done") worker = reply.result;
    }, () => false);
    expect(worker).toEqual(main);
    expect(JSON.stringify(worker)).toBe(JSON.stringify(main));
  });
});

describe("Reinforced in the worker", () => {
  it("returns the same two results as calc.run on the main thread", () => {
    const session = createSession();
    executeCommand(session, { command: "project.open", project: exampleProject() });
    executeCommand(session, { command: "bank.update", bankId: "DB-EX", bank: { reinforced: true } });
    const main = executeCommand(session, { command: "calc.run", bankId: "DB-EX" });
    const ready = executeCommand(session, { command: "calc.run", bankId: "DB-EX", dryRun: true });
    const replies: SolveJobReply[] = [];
    runSolveJob({ type: "solve", id: 1, bankId: "DB-EX", revisionId: 1, bank: ready.bank!, reinforced: ready.reinforcedBank }, (reply) => replies.push(reply), () => false);
    const done = replies.at(-1)!;
    expect(done.type).toBe("done");
    if (done.type !== "done") return;
    expect(done.result).toEqual(main.result);
    expect(main.reinforcedResult?.final).toBe(true);
    expect(done.reinforcedResult).toEqual(main.reinforcedResult);
  });
});

describe("cancel and caps", () => {
  it("stops a cancelled solve and does not mark it final", () => {
    const bank = parseProject(tiny()).banks[0]!;
    let calls = 0;
    const result = solveBank(bank, {
      shouldCancel: () => {
        calls += 1;
        return calls > 1;
      },
    });
    expect(result.final).toBe(false);
    expect(result.errors.some((issue) => issue.code === "CANCELLED")).toBe(true);
  });

  it("names the worst position when the iteration cap is hit", () => {
    const bank = parseProject(tiny()).banks[0]!;
    const result = solveBank(bank, { maxIterations: 1 });
    expect(result.final).toBe(false);
    const warning = result.errors.find((issue) => issue.code === "NON_CONVERGENCE");
    expect(warning?.message).toMatch(/Worst position:/);
    expect(warning?.message).toMatch(/Not a final result/);
    const view = shellView({ bank, report: result, method: result.method, provenance: [], bankIndex: 0 });
    expect(view.rows).toBeNull();
  });
});

describe("size safeguards", () => {
  it("warns at the large-model thresholds and refuses the hard cap", () => {
    expect(SOFT_CONDUIT_LIMIT).toBe(200);
    expect(SOFT_CABLE_LIMIT).toBe(600);
    expect(HARD_CONDUIT_LIMIT).toBe(500);
    expect(HARD_CABLE_LIMIT).toBe(1500);

    const large = tiny({ conduits: manyConduits(200) });
    expect(rawBankSize(large.banks[0]!).conduits).toBe(200);
    const largeParsed = parseProject(large);
    expect(largeParsed.banks[0]?.conduits.length).toBe(200);
    const warned = solveBank(largeParsed.banks[0]!);
    expect(warned.warnings.some((issue) => issue.code === "LARGE_MODEL")).toBe(true);

    const over = tiny({ conduits: manyConduits(501) });
    expect(rawBankSize(over.banks[0]!).conduits).toBe(501);
    const session = createSession();
    const opened = executeCommand(session, { command: "project.open", project: over });
    expect(opened.readOnly).toBe(true);
    expect(opened.readOnlyReason).toBe("over-cap");
    expect(executeCommand(session, { command: "calc.run", bankId: "DB-1" }).errors[0]?.code).toBe("READ_ONLY");
    expect(executeCommand(session, { command: "document.set", path: "project.name", value: "Nope" }).errors[0]?.code).toBe("READ_ONLY");
  });

  it("refuses adding a conduit past the hard cap and does not truncate", () => {
    const session = createSession();
    const project = tiny({ conduits: manyConduits(500) });
    executeCommand(session, { command: "project.open", project });
    const before = JSON.stringify(session.document!.raw);
    const added = executeCommand(session, {
      command: "conduit.add",
      bankId: "DB-1",
      conduit: { id: "D501", x: "200 in", y: "200 in", innerDiameter: "4 in", outerDiameter: "4.5 in", metallic: false, magnetic: false },
    });
    expect(added.ok).toBe(false);
    expect(added.errors[0]?.code).toBe("MODEL_CAP");
    expect(added.errors[0]?.message).toMatch(/hard cap is 500 conduits or 1500 cables/);
    expect(added.errors[0]?.message).not.toMatch(/read-only|reading only/);
    expect(session.readOnly).toBe(false);
    expect(JSON.stringify(session.document!.raw)).toBe(before);
    expect(rawBankSize((session.document!.raw as { banks: { conduits: unknown[] }[] }).banks[0]!).conduits).toBe(500);
  });

  it("counts every cable, including grounds, toward the cable cap", () => {
    const grounds = Array.from({ length: 1501 }, (_, i) => ({ size: "#4", count: 1, outerDiameter: "0.3 in", id: i }));
    const project = tiny({
      circuits: [
        {
          id: "C1",
          conduitId: "D1",
          role: "fixed-current",
          currentA: 0,
          loadFactor: 1,
          phases: 1,
          cable: {
            material: "Cu",
            sizeKcmil: 500,
            conductorDiameter: "0.813 in",
            insulationThickness: "0.188 in",
            jacketThickness: "0 in",
            insulationRho: "500 Ccm/W",
            tempNormalC: 75,
          },
          grounds,
        },
      ],
    });
    expect(rawBankSize(project.banks[0]!).cables).toBeGreaterThan(HARD_CABLE_LIMIT);
    const opened = executeCommand(createSession(), { command: "project.open", project });
    expect(opened.readOnlyReason).toBe("over-cap");
  });
});

describe("estimate and live updates", () => {
  it("asks for confirmation above about 10 s and flags an estimate over the time cap", () => {
    const small = runEstimate({ conduits: 2, cables: 6, solveMode: "B", emergency: true, timeCapMs: 60_000 });
    expect(small.needsConfirm).toBe(false);
    const huge = runEstimate({ conduits: 400, cables: 1200, bondedShields: 1200, solveMode: "A", emergency: true, timeCapMs: 60_000 });
    expect(huge.needsConfirm).toBe(true);
    expect(huge.overCap).toBe(true);
  });

  it("debounces to the latest call only", async () => {
    const seen: number[] = [];
    const push = debounceLatest(LIVE_DEBOUNCE_MS, (value: number) => seen.push(value));
    push(1);
    push(2);
    push(3);
    await new Promise((resolve) => setTimeout(resolve, LIVE_DEBOUNCE_MS + 40));
    expect(seen).toEqual([3]);
  });
});
