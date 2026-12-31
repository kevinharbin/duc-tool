// SPDX-License-Identifier: GPL-3.0-only
import { describe, expect, it } from "vitest";
import { createSession, executeCommand } from "../src/commands/dispatch.ts";
import { saveDocument } from "../src/schema/document.ts";
import { createStepNotes, blankProject, historyButtons, NON_UNDO_COMMANDS, shortcutAction } from "../src/ui/history-controls.ts";

function tiny() {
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
            },
          },
        ],
      },
    ],
  };
}

describe("undo and redo controls", () => {
  it("leaves undo and redo available during a run and disables them only when the stacks are empty", () => {
    expect(historyButtons({ running: false, undoSteps: 0, redoSteps: 0 })).toEqual({ undoDisabled: true, redoDisabled: true });
    expect(historyButtons({ running: true, undoSteps: 3, redoSteps: 2 })).toEqual({ undoDisabled: false, redoDisabled: false });
    expect(historyButtons({ running: false, undoSteps: 1, redoSteps: 0 })).toEqual({ undoDisabled: false, redoDisabled: true });
  });

  it("maps Ctrl+Z, Ctrl+Y and Ctrl+Shift+Z, and ignores shortcuts inside a field", () => {
    expect(shortcutAction({ key: "z", ctrlKey: true, metaKey: false, shiftKey: false, altKey: false, targetTag: "BODY" })).toBe("undo");
    expect(shortcutAction({ key: "y", ctrlKey: true, metaKey: false, shiftKey: false, altKey: false, targetTag: "DIV" })).toBe("redo");
    expect(shortcutAction({ key: "Z", ctrlKey: true, metaKey: false, shiftKey: true, altKey: false, targetTag: "BUTTON" })).toBe("redo");
    expect(shortcutAction({ key: "z", ctrlKey: true, metaKey: false, shiftKey: false, altKey: false, targetTag: "INPUT" })).toBeNull();
    expect(shortcutAction({ key: "z", ctrlKey: false, metaKey: false, shiftKey: false, altKey: false, targetTag: "BODY" })).toBeNull();
  });

  it("does not record selection stand-ins, save, or run, and clears on Open and New", () => {
    const session = createSession();
    executeCommand(session, { command: "project.open", project: tiny() });
    executeCommand(session, { command: "document.set", path: "project.number", value: "A", author: "Kevin (UI)" });
    const steps = session.undo.length;
    for (const command of NON_UNDO_COMMANDS) {
      if (command === "project.open" || command === "project.create" || command === "undo" || command === "redo") continue;
      executeCommand(session, { command, bankId: "DB-1" });
      expect(session.undo.length, command).toBe(steps);
    }
    executeCommand(session, { command: "undo" });
    expect(session.undo.length).toBe(steps - 1);
    executeCommand(session, { command: "redo" });
    expect(session.undo.length).toBe(steps);
    const beforeOpen = JSON.stringify(saveDocument(session.document!));
    executeCommand(session, { command: "project.open", project: tiny() });
    expect(session.undo).toEqual([]);
    expect(session.redo).toEqual([]);
    expect(JSON.stringify(saveDocument(session.document!))).not.toBe(beforeOpen);

    executeCommand(session, { command: "document.set", path: "project.number", value: "B", author: "Kevin (UI)" });
    expect(session.undo.length).toBeGreaterThan(0);
    executeCommand(session, { command: "project.create" });
    expect(session.document!.raw).toEqual(blankProject());
    expect(session.undo).toEqual([]);
    expect(session.redo).toEqual([]);
    expect(session.document!.revisionLog).toEqual([]);
  });

  it("undoes an AI batch between user edits as one step", () => {
    const session = createSession({ now: () => "2026-12-02T00:00:00.000Z" });
    executeCommand(session, { command: "project.open", project: tiny() });
    executeCommand(session, { command: "document.set", path: "project.number", value: "user", author: "Kevin (UI)" });
    const afterUser = JSON.stringify(saveDocument(session.document!));
    executeCommand(session, {
      command: "batch",
      author: "Grok CLI (MCP)",
      summary: "AI batch",
      commands: [
        { command: "document.set", path: "project.engineer", value: "Ada" },
        { command: "document.set", path: "banks[0].name", value: "North" },
      ],
    });
    executeCommand(session, { command: "document.set", path: "project.number", value: "later", author: "Kevin (UI)" });
    expect(session.undo).toHaveLength(3);
    executeCommand(session, { command: "undo" });
    executeCommand(session, { command: "undo" });
    expect(JSON.stringify(saveDocument(session.document!))).toBe(afterUser);
    expect(session.document!.revisionLog).toHaveLength(1);
  });
});

describe("the note line around an edit", () => {
  const [move, redone, again] = [{}, {}, {}];
  const notes = createStepNotes();
  notes.keep(move, { before: "Saved a.dbank.json.", after: "D1 moved off its spacer." });

  it("goes back on Undo and forward on Redo", () => {
    expect(notes.undo(move, redone, "D1 moved off its spacer.")).toBe("Saved a.dbank.json.");
    expect(notes.redo(redone, again, "Saved a.dbank.json.")).toBe("D1 moved off its spacer.");
    expect(notes.undo(again, {}, "D1 moved off its spacer.")).toBe("Saved a.dbank.json.");
  });

  it("keeps newer text, and text of an edit that set none", () => {
    expect(notes.undo(move, {}, "Downloaded a.svg.")).toBe("Downloaded a.svg.");
    expect(notes.undo({}, {}, "Downloaded a.svg.")).toBe("Downloaded a.svg.");
    expect(notes.undo(undefined, undefined, "")).toBe("");
  });
});
