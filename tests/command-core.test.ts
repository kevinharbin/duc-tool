// SPDX-License-Identifier: GPL-3.0-only
import { describe, expect, it } from "vitest";
import { createSession, executeCommand, type CommandRequest, type Session } from "../src/commands/dispatch.ts";
import { rawRevisionLog, type DocSnapshot } from "../src/commands/history.ts";
import { REVISION_LOG_LIMIT, UNDO_LIMIT } from "../src/commands/limits.ts";
import { provenanceAt, saveDocument, type ProjectDocument } from "../src/schema/document.ts";

const clock = () => "2026-12-02T00:00:00.000Z";

function tinyProject() {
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
        envelope: { width: "16 in", height: "16 in", topDepth: "30 in" },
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
              tempEmergC: 90,
              tempEmergSource: "user",
              libraryId: "EXAMPLE-CABLE",
            },
          },
        ],
        futureWidget: { nested: 1 },
      },
    ],
  };
}

function bits(doc: ProjectDocument) {
  return {
    file: JSON.stringify(saveDocument(doc)),
    provenanceOverrides: structuredClone(doc.provenanceOverrides),
    provenance: structuredClone(doc.provenance),
    revisionLog: structuredClone(doc.revisionLog),
  };
}

function open() {
  const session = createSession({ now: clock });
  const opened = executeCommand(session, { command: "project.open", project: tinyProject() });
  expect(opened.ok).toBe(true);
  return session;
}

describe("command core", () => {
  it("rejects an invalid batch without changing the document and previews a dry run", () => {
    const session = open();
    const before = bits(session.document!);
    const revisionId = session.revisionId;
    const failed = executeCommand(session, {
      command: "batch",
      author: "Kevin (UI)",
      commands: [
        { command: "document.set", path: "project.number", value: "NOPE" },
        { command: "document.set", path: "banks[0].earthRhoPlusMinus", value: 15 },
        { command: "document.set", path: "project.engineer", value: "NO" },
      ],
    });
    expect(failed.ok).toBe(false);
    expect(failed.errors[0]?.code).toBe("PLUS_MINUS");
    expect(failed.revisionId).toBe(revisionId);
    expect(bits(session.document!)).toEqual(before);
    expect(executeCommand(session, { command: "undo" }).warnings[0]?.code).toBe("UNDO_EMPTY");

    const dry = executeCommand(session, {
      command: "batch",
      author: "Grok CLI (MCP)",
      summary: "Preview only",
      dryRun: true,
      commands: [
        { command: "document.set", path: "project.number", value: "EX-14", provenance: "import" },
        { command: "document.set", path: "banks[0].comment", value: "preview" },
      ],
    });
    expect(dry.ok).toBe(true);
    expect(dry.author).toBe("Grok CLI (MCP)");
    expect(dry.changes).toEqual([
      { field: "project.number", oldValue: undefined, newValue: "EX-14" },
      { field: "banks[0].comment", oldValue: undefined, newValue: "preview" },
    ]);
    expect(dry.revisionEntry?.author).toBe("Grok CLI (MCP)");
    expect(dry.revisionEntry?.summary).toBe("Preview only");
    expect(dry.revisionEntry?.reviewStatus).toBe("unreviewed");
    expect(dry.revisionId).toBe(revisionId);
    expect(bits(session.document!)).toEqual(before);
    expect(provenanceAt(session.document!, "project.number")).toBeUndefined();
  });

  it("logs the author, keeps undo history out of the file, and treats a batch as one step", () => {
    const session = open();
    const openedFile = JSON.stringify(saveDocument(session.document!));
    const edited = executeCommand(session, {
      command: "document.set",
      path: "project.number",
      value: "EX-014",
      author: "Kevin (UI)",
    });
    expect(edited.ok).toBe(true);
    expect(edited.author).toBe("Kevin (UI)");
    expect(edited.changes).toEqual([{ field: "project.number", oldValue: undefined, newValue: "EX-014" }]);
    expect(session.document!.revisionLog).toEqual([
      {
        id: edited.revisionEntry?.id,
        author: "Kevin (UI)",
        summary: "Set project.number",
        reviewStatus: null,
        at: "2026-12-02T00:00:00.000Z",
      },
    ]);
    const afterUser = JSON.stringify(executeCommand(session, { command: "project.save" }).saved);

    executeCommand(session, {
      command: "batch",
      author: "Grok CLI (MCP)",
      summary: "Three fields, one step",
      commands: [
        { command: "document.set", path: "banks[0].earthRho", value: "120 Ccm/W", provenance: "user" },
        { command: "document.set", path: "banks[0].name", value: "North" },
        { command: "document.set", path: "project.engineer", value: "Ada" },
      ],
    });
    expect(session.document!.revisionLog).toHaveLength(2);
    expect(session.document!.revisionLog[1]).toMatchObject({
      author: "Grok CLI (MCP)",
      summary: "Three fields, one step",
      reviewStatus: "unreviewed",
    });
    const saved = executeCommand(session, { command: "project.save" }).saved as { project: { revisionLog: { author: string }[] } };
    expect(saved.project.revisionLog.map((entry) => entry.author)).toEqual(["Kevin (UI)", "Grok CLI (MCP)"]);
    const savedKeys = deepKeys(saved);
    expect(savedKeys).not.toContain("undo");
    expect(savedKeys).not.toContain("redo");
    expect(savedKeys).not.toContain("undoStack");

    const undone = executeCommand(session, { command: "undo" });
    expect(undone.ok).toBe(true);
    expect(JSON.stringify(executeCommand(session, { command: "project.save" }).saved)).toBe(afterUser);
    expect(session.document!.revisionLog.map((entry) => entry.author)).toEqual(["Kevin (UI)"]);

    executeCommand(session, { command: "undo" });
    expect(JSON.stringify(saveDocument(session.document!))).toBe(openedFile);
    expect(executeCommand(session, { command: "undo" }).warnings[0]?.code).toBe("UNDO_EMPTY");
    expect(JSON.stringify(saveDocument(session.document!))).toBe(openedFile);

    executeCommand(session, { command: "redo" });
    executeCommand(session, { command: "redo" });
    expect(JSON.stringify(executeCommand(session, { command: "project.save" }).saved)).toBe(JSON.stringify(saved));
  });

  it("restores the state after two of twelve changes, and the eleventh undo does nothing", () => {
    const session = open();
    const steps: CommandRequest[] = [
      { command: "document.set", path: "project.number", value: "1", author: "Kevin (UI)" },
      { command: "document.set", path: "project.engineer", value: "A", author: "Kevin (UI)" },
      { command: "document.set", path: "banks[0].earthRho", value: "91 Ccm/W", author: "Grok CLI (MCP)" },
      { command: "document.set", path: "banks[0].concreteRho", value: "86 Ccm/W", author: "Kevin (UI)" },
      {
        command: "batch",
        author: "Grok CLI (MCP)",
        summary: "Rename and comment",
        commands: [
          { command: "document.set", path: "banks[0].name", value: "North" },
          { command: "document.set", path: "banks[0].comment", value: "north run" },
          { command: "document.set", path: "project.name", value: "North project" },
        ],
      },
      { command: "document.set", path: "banks[0].ambientEarthC", value: "21 C", author: "Kevin (UI)" },
      { command: "document.set", path: "banks[0].frequencyHz", value: 50, author: "Grok CLI (MCP)" },
      { command: "document.set", path: "banks[0].circuits[0].loadFactor", value: 0.5, author: "Kevin (UI)" },
      { command: "document.set", path: "banks[0].circuits[0].cable.sizeKcmil", value: 350, author: "Kevin (UI)" },
      { command: "document.set", path: "project.number", value: "2", author: "Grok CLI (MCP)" },
      { command: "document.set", path: "banks[0].earthRho", value: "110 Ccm/W", author: "Kevin (UI)" },
      { command: "document.set", path: "banks[0].name", value: "South", author: "Kevin (UI)" },
    ];
    expect(steps).toHaveLength(12);
    const marks = [];
    for (const step of steps) {
      const response = executeCommand(session, step);
      expect(response.ok, JSON.stringify(response.errors)).toBe(true);
      marks.push(bits(session.document!));
    }
    expect(session.document!.revisionLog).toHaveLength(12);
    expect(session.document!.revisionLog[4]?.summary).toBe("Rename and comment");

    for (let i = 0; i < 10; i++) {
      const response = executeCommand(session, { command: "undo" });
      expect(response.ok).toBe(true);
      expect(response.warnings.some((warning) => warning.code === "UNDO_EMPTY")).toBe(false);
    }
    expect(bits(session.document!)).toEqual(marks[1]);
    const eleventh = executeCommand(session, { command: "undo" });
    expect(eleventh.warnings[0]?.code).toBe("UNDO_EMPTY");
    expect(bits(session.document!)).toEqual(marks[1]);

    for (let i = 0; i < 10; i++) executeCommand(session, { command: "redo" });
    expect(bits(session.document!)).toEqual(marks[11]);
    expect(executeCommand(session, { command: "redo" }).warnings[0]?.code).toBe("REDO_EMPTY");
  });

  it("round-trips random serializable commands through undo and redo", () => {
    const rand = mulberry32(14);
    const commands: CommandRequest[] = [];
    for (let i = 0; i < 10; i++) {
      const author = rand() < 0.5 ? "Kevin (UI)" : "Grok CLI (MCP)";
      const first = randomField(rand, i);
      if (rand() < 0.45) {
        const second = randomField(rand, i + 100);
        commands.push({
          command: "batch",
          author,
          summary: `Random batch ${i}`,
          commands: [
            { command: "document.set", path: first.path, value: first.value, provenance: "user" },
            { command: "document.set", path: second.path, value: second.value, provenance: "import" },
          ],
        });
      } else {
        commands.push({ command: "document.set", author, path: first.path, value: first.value, provenance: "user" });
      }
    }

    const applied = runCommands(commands);
    const replayed = runCommands(JSON.parse(JSON.stringify(commands)) as CommandRequest[]);
    expect(replayed.final).toEqual(applied.final);

    for (let i = 0; i < commands.length; i++) {
      const response = executeCommand(applied.session, { command: "undo" });
      expect(response.ok).toBe(true);
    }
    expect(bits(applied.session.document!)).toEqual(applied.original);
    expect(executeCommand(applied.session, { command: "undo" }).warnings[0]?.code).toBe("UNDO_EMPTY");
    expect(bits(applied.session.document!)).toEqual(applied.original);

    for (let i = 0; i < commands.length; i++) executeCommand(applied.session, { command: "redo" });
    expect(bits(applied.session.document!)).toEqual(applied.final);
    expect(JSON.stringify(saveDocument(applied.session.document!))).toBe(applied.final.file);
  });

  it("drops the oldest undo on the 11th write and caps redo the same way", () => {
    const session = open();
    const marks = [];
    for (let i = 0; i < 11; i++) {
      const response = executeCommand(session, {
        command: "document.set",
        path: "project.number",
        value: `N-${i}`,
        author: "Kevin (UI)",
      });
      expect(response.ok).toBe(true);
      marks.push(bits(session.document!));
      expect(session.undo.length).toBeLessThanOrEqual(10);
      expect(session.redo).toHaveLength(0);
    }
    expect(session.undo).toHaveLength(10);
    expect(session.undo[0]?.revisionLogLength).toBe(1);
    expect(session.undo.every((entry) => rawRevisionLog(entry.raw).length === 0)).toBe(true);

    for (let i = 0; i < 10; i++) {
      const response = executeCommand(session, { command: "undo" });
      expect(response.warnings.some((warning) => warning.code === "UNDO_EMPTY")).toBe(false);
      expect(session.redo.length).toBeLessThanOrEqual(10);
    }
    expect(bits(session.document!)).toEqual(marks[0]);
    expect(session.undo).toHaveLength(0);
    expect(session.redo).toHaveLength(10);
    const eleventhUndo = executeCommand(session, { command: "undo" });
    expect(eleventhUndo.warnings[0]?.code).toBe("UNDO_EMPTY");
    expect(bits(session.document!)).toEqual(marks[0]);
    expect(session.redo).toHaveLength(10);

    for (let i = 0; i < 10; i++) {
      const response = executeCommand(session, { command: "redo" });
      expect(response.warnings.some((warning) => warning.code === "REDO_EMPTY")).toBe(false);
      expect(session.undo.length).toBeLessThanOrEqual(10);
    }
    expect(bits(session.document!)).toEqual(marks[10]);
    expect(session.redo).toHaveLength(0);
    expect(executeCommand(session, { command: "redo" }).warnings[0]?.code).toBe("REDO_EMPTY");
    expect(bits(session.document!)).toEqual(marks[10]);
  });

  it("keeps retained revision-log snapshots bounded across 1000 writes", () => {
    const session = open();
    for (let i = 0; i < 1000; i++) {
      const response = executeCommand(session, { command: "document.set", path: "project.number", value: `N-${i}` });
      expect(response.ok).toBe(true);
    }
    expect(session.document!.revisionLog).toHaveLength(REVISION_LOG_LIMIT);
    expect(session.undo).toHaveLength(UNDO_LIMIT);
    expect(retainedLogEntries(session)).toBe(UNDO_LIMIT * 2);

    const head = session.document!.revisionLog[0]?.id;
    for (let i = 0; i < 10; i++) executeCommand(session, { command: "undo" });
    expect(session.redo).toHaveLength(UNDO_LIMIT);
    expect(session.undo).toHaveLength(0);
    expect(retainedLogEntries(session)).toBe(UNDO_LIMIT * 2);
    expect(session.document!.revisionLog).toHaveLength(REVISION_LOG_LIMIT);
    expect(session.document!.revisionLog[0]?.id).not.toBe(head);
    expect(executeCommand(session, { command: "undo" }).warnings[0]?.code).toBe("UNDO_EMPTY");
    expect(retainedLogEntries(session)).toBe(UNDO_LIMIT * 2);
  });

  it("keeps the last 50 revision-log entries and restores them across the cap", () => {
    const session = open();
    const marks: string[][] = [];
    for (let i = 0; i < 60; i++) {
      const response = executeCommand(session, { command: "document.set", path: "project.number", value: `N-${i}` });
      expect(response.ok).toBe(true);
      if (i >= 49) marks.push(logIds(session.document!));
    }
    expect(marks[0]).toHaveLength(REVISION_LOG_LIMIT);
    expect(marks[0]?.[0]).toBe("2");
    expect(marks[0]?.[49]).toBe("51");
    expect(logIds(session.document!)).toEqual(marks[10]);
    expect(marks[10]).toHaveLength(50);
    expect(marks[10]?.[0]).toBe("12");
    expect(marks[10]?.[49]).toBe("61");

    for (let step = 0; step < 10; step++) {
      const response = executeCommand(session, { command: "undo" });
      expect(response.warnings.some((warning) => warning.code === "UNDO_EMPTY")).toBe(false);
      expect(logIds(session.document!)).toEqual(marks[9 - step]);
    }
    for (let step = 0; step < 10; step++) {
      const response = executeCommand(session, { command: "redo" });
      expect(response.warnings.some((warning) => warning.code === "REDO_EMPTY")).toBe(false);
      expect(logIds(session.document!)).toEqual(marks[step + 1]);
    }
  });

  it("saves at most 50 log entries and no undo data, and a reload starts with empty stacks", () => {
    const session = open();
    for (let i = 0; i < 51; i++) {
      executeCommand(session, { command: "document.set", path: "project.number", value: `N-${i}`, author: "Kevin (UI)" });
    }
    const ids = logIds(session.document!);
    expect(ids).toHaveLength(50);
    expect(ids[0]).toBe("3");
    expect(ids[49]).toBe("52");
    executeCommand(session, { command: "undo" });
    expect(session.undo.length).toBeGreaterThan(0);
    expect(session.redo.length).toBeGreaterThan(0);

    const saved = executeCommand(session, { command: "project.save" }).saved as {
      project: { revisionLog: { id: string }[] };
    };
    const keys = deepKeys(saved);
    expect(keys).not.toContain("undo");
    expect(keys).not.toContain("redo");
    expect(keys).not.toContain("undoStack");
    expect(keys).not.toContain("trimmed");
    expect(keys).not.toContain("appended");
    expect(keys).not.toContain("logSuffix");
    expect(saved.project.revisionLog.length).toBeLessThanOrEqual(REVISION_LOG_LIMIT);
    expect(saved.project.revisionLog.map((entry) => entry.id)).toEqual(logIds(session.document!));

    const reopened = createSession({ now: clock });
    const opened = executeCommand(reopened, { command: "project.open", project: saved });
    expect(opened.ok).toBe(true);
    expect(reopened.undo).toEqual([]);
    expect(reopened.redo).toEqual([]);
    expect(logIds(reopened.document!)).toEqual(saved.project.revisionLog.map((entry) => entry.id));
  });

  it("keeps the last 50 entries when a file with 60 is opened", () => {
    const project = tinyProject() as { project: Record<string, unknown> };
    project.project = {
      ...project.project,
      revisionLog: Array.from({ length: 60 }, (_, index) => ({
        id: String(index + 1),
        author: "Kevin (UI)",
        summary: `entry ${index + 1}`,
        reviewStatus: null,
        at: null,
      })),
    };
    const session = createSession({ now: clock });
    const opened = executeCommand(session, { command: "project.open", project });
    expect(opened.ok).toBe(true);
    expect(logIds(session.document!)).toEqual(Array.from({ length: 50 }, (_, index) => String(index + 11)));
    const saved = executeCommand(session, { command: "project.save" }).saved as { project: { revisionLog: unknown[] } };
    expect(saved.project.revisionLog).toHaveLength(50);
    expect(session.undo).toEqual([]);
    expect(session.redo).toEqual([]);
  });

  it("does not record a run or a save, and open clears the stack", () => {
    const session = open();
    const before = bits(session.document!);
    executeCommand(session, { command: "calc.run", bankId: "DB-1" });
    executeCommand(session, { command: "project.save" });
    expect(executeCommand(session, { command: "undo" }).warnings[0]?.code).toBe("UNDO_EMPTY");
    expect(bits(session.document!)).toEqual(before);

    executeCommand(session, { command: "document.set", path: "project.number", value: "KEEP" });
    executeCommand(session, { command: "project.open", project: tinyProject() });
    expect(executeCommand(session, { command: "undo" }).warnings[0]?.code).toBe("UNDO_EMPTY");
    expect(JSON.stringify(saveDocument(session.document!))).toBe(before.file);

    executeCommand(session, { command: "document.set", path: "project.number", value: "A" });
    executeCommand(session, { command: "document.set", path: "project.number", value: "B" });
    executeCommand(session, { command: "undo" });
    executeCommand(session, { command: "document.set", path: "project.number", value: "C" });
    expect(executeCommand(session, { command: "redo" }).warnings[0]?.code).toBe("REDO_EMPTY");
    const saved = saveDocument(session.document!) as { project: { number: string } };
    expect(saved.project.number).toBe("C");
  });
});

function runCommands(commands: CommandRequest[]) {
  const session = open();
  const original = bits(session.document!);
  for (const command of commands) {
    const response = executeCommand(session, command);
    expect(response.ok, JSON.stringify(response.errors)).toBe(true);
    expect(response.interfaceVersion).toBe(1);
  }
  return { session, original, final: bits(session.document!) };
}

function randomField(rand: () => number, i: number): { path: string; value: string } {
  const choices: { path: string; value: string }[] = [
    { path: "project.number", value: `N-${i}` },
    { path: "project.engineer", value: `E-${i}` },
    { path: "project.name", value: `P-${i}` },
    { path: "banks[0].name", value: `B-${i}` },
    { path: "banks[0].comment", value: `c-${i}` },
    { path: "banks[0].earthRho", value: `${100 + i} Ccm/W` },
    { path: "banks[0].concreteRho", value: `${70 + i} Ccm/W` },
    { path: "banks[0].ambientEarthC", value: `${10 + (i % 20)} C` },
  ];
  return choices[Math.floor(rand() * choices.length)]!;
}

function mulberry32(seed: number) {
  let state = seed >>> 0;
  return () => {
    state |= 0;
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function retainedLogEntries(session: Session): number {
  return countLog(session.undo) + countLog(session.redo);
}

function countLog(snaps: DocSnapshot[]): number {
  let count = 0;
  for (const snap of snaps) {
    count += snap.trimmed.length + snap.appended.length;
    count += rawRevisionLog(snap.raw).length;
  }
  return count;
}

function logIds(doc: ProjectDocument): string[] {
  return doc.revisionLog.map((entry) => entry.id);
}

function deepKeys(value: unknown, found: string[] = []): string[] {
  if (Array.isArray(value)) {
    for (const item of value) deepKeys(item, found);
    return found;
  }
  if (value != null && typeof value === "object") {
    for (const key of Object.keys(value as Record<string, unknown>)) {
      found.push(key);
      deepKeys((value as Record<string, unknown>)[key], found);
    }
  }
  return found;
}
