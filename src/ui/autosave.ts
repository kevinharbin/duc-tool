// SPDX-License-Identifier: GPL-3.0-only
/**
 * Autosave. Core spec section 8. About 2 s after a change the project text goes
 * to the browser's own database, the last 20 versions per project. A version is
 * the text a normal Save would write, so it never holds the undo history. The
 * store and the clock are passed in so the rules can be tested without a browser.
 */

import type { FileHandle } from "./files.ts";

export const VERSION_LIMIT = 20;
export const AUTOSAVE_DELAY_MS = 2000;

/** One project the browser has versions of. */
export interface AutosaveProject {
  key: string;
  /** File name, or blank for a project never saved. */
  fileName: string;
  projectName: string;
  /** ISO time of the newest version. */
  at: string;
  /** True while the newest version holds work that is not in the project file. */
  unsaved: boolean;
  /** The text last opened or saved, to compare with. Null for a project never saved. */
  savedText: string | null;
  /** Lets Save write to the same file after a restore, where the browser can keep it. */
  handle?: FileHandle | null;
}

export interface AutosaveVersion {
  id: number;
  key: string;
  at: string;
  text: string;
}

export interface AutosaveStore {
  projects(): Promise<AutosaveProject[]>;
  /** Oldest first. */
  versions(key: string): Promise<AutosaveVersion[]>;
  /** Adds one version and removes all but the newest `limit`, in one step. */
  add(project: AutosaveProject, version: { at: string; text: string }, limit: number): Promise<void>;
  /** Changes the project's own entry. No effect when it has none. */
  mark(key: string, change: Partial<Omit<AutosaveProject, "key">>): Promise<void>;
  remove(key: string): Promise<void>;
}

/** What the page has open, as far as autosave needs to know. */
export interface OpenProject {
  key: string;
  fileName: string;
  savedText: string | null;
  handle: FileHandle | null;
}

export interface Clock {
  set(act: () => void, ms: number): unknown;
  clear(timer: unknown): void;
  now(): string;
}

const browserClock: Clock = {
  set: (act, ms) => setTimeout(act, ms),
  clear: (timer) => clearTimeout(timer as number),
  now: () => new Date().toISOString(),
};

/** The project name is part of the key, because two folders can hold files of the same name. */
export function projectKey(fileName: string, projectName: string): string {
  return fileName ? `file:${fileName}|${projectName}` : `new:${crypto.randomUUID()}`;
}

export class Autosaver {
  private open: OpenProject | null = null;
  private read: (() => { text: string; projectName: string } | null) | null = null;
  private timer: unknown = null;
  /** Writes run one after another, so an older version never lands on a newer one. */
  private queue: Promise<void> = Promise.resolve();

  constructor(
    private readonly store: AutosaveStore,
    /** Called with a message when a version could not be kept, and with null when that works again. */
    private readonly report: (problem: string | null) => void = () => undefined,
    private readonly clock: Clock = browserClock,
  ) {}

  get key(): string | null {
    return this.open?.key ?? null;
  }

  /** The page opened, created or restored a project. Nothing is written until it changes. */
  begin(open: OpenProject): void {
    this.cancel();
    this.open = open;
  }

  /** The project changed. `read` gives its text when the wait is over. */
  changed(read: () => { text: string; projectName: string } | null): void {
    this.cancel();
    if (!this.open) return;
    this.read = read;
    this.timer = this.clock.set(() => void this.flush(), AUTOSAVE_DELAY_MS);
  }

  /** Writes a waiting version now, for example when the page is closing. */
  flush(): Promise<void> {
    const { open, read } = this;
    this.cancel();
    const now = open && read ? read() : null;
    if (!open || !now) return this.queue;
    const at = this.clock.now();
    return this.write(() => this.store.add(
      { key: open.key, fileName: open.fileName, projectName: now.projectName, at, unsaved: true, savedText: open.savedText, handle: open.handle },
      { at, text: now.text },
      VERSION_LIMIT,
    ));
  }

  /** The project is in its file, or its changes were given up. Old versions are kept, but not offered at launch. */
  settled(saved?: { fileName: string; savedText: string; handle: FileHandle | null }): Promise<void> {
    this.cancel();
    if (!this.open) return this.queue;
    if (saved) this.open = { ...this.open, ...saved };
    const { key } = this.open;
    return this.write(() => this.store.mark(key, { unsaved: false, ...saved }));
  }

  private cancel(): void {
    if (this.timer != null) this.clock.clear(this.timer);
    this.timer = null;
    this.read = null;
  }

  private write(act: () => Promise<void>): Promise<void> {
    this.queue = this.queue.then(act).then(
      () => this.report(null),
      (err) => this.report(`Autosave is not working in this browser, so save the file yourself. ${err instanceof Error ? err.message : String(err)}`),
    );
    return this.queue;
  }
}

/** A separate database from the recent files, so neither can block the other. */
export function indexedDbAutosave(name = "duc-tool-autosave"): AutosaveStore {
  const open = () =>
    new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open(name, 1);
      request.onupgradeneeded = () => {
        request.result.createObjectStore("projects", { keyPath: "key" });
        request.result.createObjectStore("versions", { keyPath: "id", autoIncrement: true }).createIndex("key", "key");
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  const run = async <T>(mode: IDBTransactionMode, act: (projects: IDBObjectStore, versions: IDBObjectStore, done: (value: T) => void) => void): Promise<T | undefined> => {
    const db = await open();
    try {
      return await new Promise<T | undefined>((resolve, reject) => {
        let value: T | undefined;
        const step = db.transaction(["projects", "versions"], mode);
        step.oncomplete = () => resolve(value);
        step.onerror = () => reject(step.error);
        step.onabort = () => reject(step.error ?? new Error("The browser stopped the write."));
        act(step.objectStore("projects"), step.objectStore("versions"), (got) => (value = got));
      });
    } finally {
      db.close();
    }
  };
  const add = (project: AutosaveProject, version: { at: string; text: string }, limit: number) =>
    run<void>("readwrite", (projects, versions) => {
      projects.put(project);
      versions.add({ key: project.key, ...version }).onsuccess = () => {
        const keys = versions.index("key").getAllKeys(project.key);
        keys.onsuccess = () => keys.result.slice(0, Math.max(0, keys.result.length - limit)).forEach((id) => versions.delete(id));
      };
    });
  return {
    async projects() {
      return (await run<AutosaveProject[]>("readonly", (projects, _, done) => {
        const all = projects.getAll();
        all.onsuccess = () => done(all.result as AutosaveProject[]);
      })) ?? [];
    },
    async versions(key) {
      return (await run<AutosaveVersion[]>("readonly", (_, versions, done) => {
        const all = versions.index("key").getAll(key);
        all.onsuccess = () => done(all.result as AutosaveVersion[]);
      })) ?? [];
    },
    async add(project, version, limit) {
      try {
        await add(project, version, limit);
      } catch (err) {
        // Some browsers cannot keep a file handle. The version matters more.
        if (!project.handle || (err as { name?: string }).name !== "DataCloneError") throw err;
        await add({ ...project, handle: null }, version, limit);
      }
    },
    async mark(key, change) {
      const put = (fields: typeof change) => run<void>("readwrite", (projects) => {
        const found = projects.get(key);
        found.onsuccess = () => {
          if (found.result) projects.put({ ...(found.result as AutosaveProject), ...fields });
        };
      });
      try {
        await put(change);
      } catch (err) {
        if (!change.handle) throw err;
        await put({ ...change, handle: null });
      }
    },
    async remove(key) {
      await run<void>("readwrite", (projects, versions) => {
        projects.delete(key);
        const keys = versions.index("key").getAllKeys(key);
        keys.onsuccess = () => keys.result.forEach((id) => versions.delete(id));
      });
    },
  };
}

/**
 * Marks a project as open in this window, so another window does not offer its
 * work for recovery. Returns what releases it. Without the Web Locks API
 * nothing is held, and the offer shows the time so it can be judged.
 */
export function holdOpen(key: string): () => void {
  let release = () => undefined as void;
  const held = new Promise<void>((resolve) => (release = resolve));
  try {
    void navigator.locks?.request(`duc-tool:${key}`, () => held).catch(() => undefined);
  } catch {
    // Not available for this page.
  }
  return release;
}

export async function openElsewhere(): Promise<Set<string>> {
  try {
    const state = await navigator.locks?.query();
    return new Set((state?.held ?? []).map((lock) => lock.name ?? "").filter((name) => name.startsWith("duc-tool:")).map((name) => name.slice(9)));
  } catch {
    return new Set();
  }
}
