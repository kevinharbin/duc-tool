// SPDX-License-Identifier: GPL-3.0-only
/**
 * Undo and Redo controls. Core spec section 9.
 * A committed document edit is one undo step. Selection, navigation,
 * zoom, save and run are not edits.
 */

export interface HistoryControlState {
  running: boolean;
  undoSteps: number;
  redoSteps: number;
}

export function historyButtons(state: HistoryControlState): { undoDisabled: boolean; redoDisabled: boolean } {
  // A run does not lock Undo or Redo. Editing stays available while the worker solves.
  void state.running;
  return {
    undoDisabled: state.undoSteps === 0,
    redoDisabled: state.redoSteps === 0,
  };
}

interface StepNote {
  /** What the note line said before the edit, and after it. */
  before: string;
  after: string;
}

/**
 * What the note line said around an edit, by its undo step. Undo and Redo put
 * the matching text back, unless the line has said something else since.
 */
export function createStepNotes() {
  const notes = new WeakMap<object, StepNote>();
  const step = (from: "before" | "after", to: "before" | "after") => (taken: object | undefined, made: object | undefined, now: string): string => {
    const note = taken && notes.get(taken);
    if (!note) return now;
    if (made) notes.set(made, note);
    return now === note[from] ? note[to] : now;
  };
  return {
    keep: (made: object, note: StepNote) => void notes.set(made, note),
    undo: step("after", "before"),
    redo: step("before", "after"),
  };
}

export function shortcutAction(event: {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
  targetTag: string;
}): "undo" | "redo" | "save" | "commands" | null {
  // Ctrl+S saves from inside an entry box too, and never opens the browser's own save.
  if ((event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey && event.key.toLowerCase() === "s") return "save";
  if ((event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey && event.key.toLowerCase() === "k") return "commands";
  if (event.targetTag === "INPUT" || event.targetTag === "TEXTAREA" || event.targetTag === "SELECT") return null;
  if (!(event.ctrlKey || event.metaKey) || event.altKey) return null;
  const key = event.key.toLowerCase();
  if (key === "z") return event.shiftKey ? "redo" : "undo";
  if (key === "y") return "redo";
  return null;
}

/** Commands that must not push an undo step. */
export const NON_UNDO_COMMANDS = [
  "project.create",
  "project.open",
  "project.save",
  "calc.run",
  "validate",
  "bank.list",
  "bank.get",
  "cable.pick",
  "undo",
  "redo",
] as const;

export function blankProject(): { fileType: string; schemaVersion: number; project: { name: string; units: "us" }; banks: [] } {
  return {
    fileType: "duc.dbank",
    schemaVersion: 1,
    project: { name: "Untitled", units: "us" },
    banks: [],
  };
}
