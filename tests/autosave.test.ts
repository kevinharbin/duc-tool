// SPDX-License-Identifier: GPL-3.0-only
/** Autosave and the compare view, issue 32. Every project here is made up: EXAMPLE DATA. */
import { describe, expect, it } from "vitest";
import { createSession, executeCommand } from "../src/commands/dispatch.ts";
import { Autosaver, projectKey, VERSION_LIMIT, type AutosaveProject, type AutosaveStore, type AutosaveVersion, type Clock } from "../src/ui/autosave.ts";
import { compareProjects } from "../src/ui/compare.ts";

function memoryStore() {
  const projects = new Map<string, AutosaveProject>();
  let versions: AutosaveVersion[] = [];
  let next = 1;
  const store: AutosaveStore = {
    projects: async () => [...projects.values()],
    versions: async (key) => versions.filter((item) => item.key === key),
    async add(project, version, limit) {
      projects.set(project.key, project);
      versions.push({ id: next++, key: project.key, ...version });
      const own = versions.filter((item) => item.key === project.key);
      const gone = new Set(own.slice(0, Math.max(0, own.length - limit)).map((item) => item.id));
      versions = versions.filter((item) => !gone.has(item.id));
    },
    async mark(key, change) {
      const found = projects.get(key);
      if (found) projects.set(key, { ...found, ...change });
    },
    async remove(key) {
      projects.delete(key);
      versions = versions.filter((item) => item.key !== key);
    },
  };
  return store;
}

function manualClock() {
  let waiting: { act: () => void; ms: number } | null = null;
  let tick = 0;
  const clock: Clock = {
    set: (act, ms) => (waiting = { act, ms }),
    clear: () => (waiting = null),
    now: () => new Date(Date.UTC(2026, 0, 1, 0, 0, tick++)).toISOString(),
  };
  return { clock, wait: () => waiting?.ms ?? null, fire: () => { const due = waiting; waiting = null; due?.act(); } };
}

const file = { key: "file:a.dbank.json|A", fileName: "a.dbank.json", savedText: "{}", handle: null };
const text = (value: string) => () => ({ text: value, projectName: "A" });

describe("autosave", () => {
  it("writes once, 2 s after the last of several changes", async () => {
    const store = memoryStore();
    const time = manualClock();
    const saver = new Autosaver(store, undefined, time.clock);
    saver.begin(file);
    saver.changed(text("1"));
    saver.changed(text("2"));
    expect(time.wait()).toBe(2000);
    expect(await store.versions(file.key)).toEqual([]);
    time.fire();
    await saver.flush();
    expect((await store.versions(file.key)).map((item) => item.text)).toEqual(["2"]);
    expect(await store.projects()).toMatchObject([{ unsaved: true, savedText: "{}" }]);
  });

  it("drops the oldest at the 21st version, per project", async () => {
    const store = memoryStore();
    const saver = new Autosaver(store, undefined, manualClock().clock);
    saver.begin({ ...file, key: "other" });
    saver.changed(text("other"));
    await saver.flush();
    saver.begin(file);
    for (let i = 1; i <= VERSION_LIMIT + 1; i++) {
      saver.changed(text(String(i)));
      await saver.flush();
    }
    const kept = (await store.versions(file.key)).map((item) => item.text);
    expect(kept).toHaveLength(20);
    expect(kept[0]).toBe("2");
    expect(kept.at(-1)).toBe("21");
    expect(await store.versions("other")).toHaveLength(1);
  });

  it("is not offered after a save, or when an undo went back to the saved state", async () => {
    const store = memoryStore();
    const time = manualClock();
    const saver = new Autosaver(store, undefined, time.clock);
    saver.begin(file);
    saver.changed(() => null);
    time.fire();
    await saver.flush();
    expect(await store.projects()).toEqual([]);
    saver.changed(text("1"));
    await saver.flush();
    await saver.settled({ fileName: "b.dbank.json", savedText: "1", handle: null });
    expect(await store.projects()).toMatchObject([{ unsaved: false, fileName: "b.dbank.json", savedText: "1" }]);
  });

  it("reports a browser that cannot keep versions, and carries on", async () => {
    const store = memoryStore();
    store.add = async () => { throw new Error("quota"); };
    const said: (string | null)[] = [];
    const saver = new Autosaver(store, (problem) => said.push(problem), manualClock().clock);
    saver.begin(file);
    saver.changed(text("1"));
    await saver.flush();
    expect(said[0]).toContain("quota");
  });

  it("never holds the undo history", () => {
    const session = createSession();
    executeCommand(session, { command: "project.create" });
    executeCommand(session, { command: "bank.create", name: "OLD-NAME" });
    executeCommand(session, { command: "bank.rename", bankId: "OLD-NAME", name: "NEW" });
    expect(session.undo).toHaveLength(2);
    const saved = executeCommand(session, { command: "project.save" }).saved as Record<string, unknown>;
    expect(Object.keys(saved)).not.toContain("undo");
    expect(Object.keys(saved)).not.toContain("redo");
    expect(JSON.stringify((saved as { banks: unknown }).banks)).not.toContain("OLD-NAME");
  });

  it("keeps files of the same name apart by project name, and gives each new project its own key", () => {
    expect(projectKey("a.json", "One")).not.toBe(projectKey("a.json", "Two"));
    expect(projectKey("", "")).not.toBe(projectKey("", ""));
  });
});

describe("compare", () => {
  const bank = (conduits: unknown[]) => JSON.stringify({ project: { name: "A" }, revisionLog: [{ id: Math.random() }], banks: [{ id: "B1", conduits }] });

  it("names each changed field and matches items by id, not place", () => {
    const before = `// EXAMPLE DATA\n${bank([{ id: "D1", x: "4 in" }, { id: "D2", x: "8 in" }])}`;
    const after = bank([{ id: "D2", x: "9 in" }, { id: "D3", x: "12 in" }]);
    expect(compareProjects(before, after)).toEqual([
      { where: "bank B1, conduit D1", before: "present", after: "removed" },
      { where: "bank B1, conduit D2, x", before: "8 in", after: "9 in" },
      { where: "bank B1, conduit D3", before: "—", after: "added" },
    ]);
  });

  it("finds nothing between equal inputs, and lists all of a project never saved", () => {
    const one = bank([{ id: "D1" }]);
    expect(compareProjects(one, bank([{ id: "D1" }]))).toEqual([]);
    expect(compareProjects(null, one).map((row) => row.where)).toContain("bank B1");
  });
});
