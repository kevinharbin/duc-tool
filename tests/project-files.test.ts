// SPDX-License-Identifier: GPL-3.0-only
/** Save, Save As, Open and recent files. Issue 31. */
import { describe, expect, it } from "vitest";
import { createSession, executeCommand } from "../src/commands/dispatch.ts";
import { mergeRecent, openRecent, projectFileName, RECENT_LIMIT, saveFile, saveFileAs, type FileHandle, type FileHost, type RecentFile } from "../src/ui/files.ts";
import { shortcutAction } from "../src/ui/history-controls.ts";

function fakeHandle(name: string, permission = "granted") {
  const written: string[] = [];
  const handle: FileHandle = {
    name,
    getFile: async () => ({ name, text: async () => written.at(-1) ?? "" }),
    createWritable: async () => ({ write: async (text) => void written.push(text), close: async () => undefined }),
    queryPermission: async () => "prompt",
    requestPermission: async () => permission,
  };
  return { handle, written };
}

function host(picker?: FileHost["showSaveFilePicker"]) {
  const downloads: [string, string][] = [];
  return { downloads, host: { showSaveFilePicker: picker, download: (name: string, text: string) => void downloads.push([name, text]) } satisfies FileHost };
}

describe("saving", () => {
  it("downloads when the page has no save picker, even with a handle", async () => {
    const page = host();
    expect(await saveFile(page.host, fakeHandle("a.json").handle, "a.json", "{}")).toEqual({ status: "downloaded", name: "a.json" });
    expect(page.downloads).toEqual([["a.json", "{}"]]);
  });

  it("writes back to the open file, and asks for one the first time", async () => {
    const file = fakeHandle("b.json");
    let asked = 0;
    const page = host(async () => (asked++, file.handle));
    expect((await saveFile(page.host, null, "b", "1")).status).toBe("saved");
    expect((await saveFile(page.host, file.handle, "b", "2")).status).toBe("saved");
    expect([asked, file.written, page.downloads]).toEqual([1, ["1", "2"], []]);
  });

  it("treats a closed dialog as no action and reports a refused permission", async () => {
    const closed = host(async () => { throw Object.assign(new Error("closed"), { name: "AbortError" }); });
    expect(await saveFileAs(closed.host, "c", "1")).toEqual({ status: "cancelled" });
    const denied = fakeHandle("d.json", "denied");
    expect((await saveFile(host(async () => denied.handle).host, denied.handle, "d", "1")).status).toBe("failed");
    expect(denied.written).toEqual([]);
  });

  it("makes a usable file name and takes Ctrl+S inside an entry box", () => {
    expect(projectFileName("Unit 1/2")).toBe("Unit 1_2.dbank.json");
    expect(projectFileName(" ")).toBe("project.dbank.json");
    expect(shortcutAction({ key: "s", ctrlKey: true, metaKey: false, shiftKey: false, altKey: false, targetTag: "INPUT" })).toBe("save");
  });
});

describe("recent files", () => {
  it("lists newest first, once each, and reopens from a handle only", async () => {
    let list: RecentFile[] = [];
    for (let i = 0; i < RECENT_LIMIT + 3; i++) list = await mergeRecent(list, { name: `${i}`, at: "" });
    list = await mergeRecent(list, { name: "5", at: "" });
    expect(list).toHaveLength(RECENT_LIMIT);
    expect(list[0]!.name).toBe("5");
    expect(list.filter((item) => item.name === "5")).toHaveLength(1);
    expect(await openRecent({ name: "x", at: "" })).toHaveProperty("message");
    expect(await openRecent({ name: "x", at: "", handle: fakeHandle("x").handle })).toHaveProperty("text");
  });
});

describe("schema versions and load errors", () => {
  const file = (schemaVersion: number, bank: object = {}) => ({
    fileType: "duc.dbank",
    schemaVersion,
    project: { name: "P", units: "us" },
    banks: [{ id: "B", name: "B", ambientEarthC: 20, earthRho: "90 Ccm/W", conduits: [], circuits: [], ...bank }],
  });

  it("opens a newer file for reading only", () => {
    const session = createSession();
    const opened = executeCommand(session, { command: "project.open", project: file(2) });
    expect(opened.readOnly).toBe(true);
    expect(opened.banks).toHaveLength(1);
    for (const request of [{ command: "document.set", path: "project.name", value: "Q" }, { command: "bank.create", name: "C" }, { command: "calc.run", bankId: "B" }]) {
      expect(executeCommand(session, request).errors[0]!.code).toBe("READ_ONLY");
    }
    executeCommand(session, { command: "project.open", project: file(1) });
    expect(executeCommand(session, { command: "bank.create", name: "C" }).changes).toHaveLength(1);
  });

  it("brings an older file up to date in memory with a notice", () => {
    const session = createSession();
    const old = file(0);
    const opened = executeCommand(session, { command: "project.open", project: old });
    expect(opened.warnings.some((issue) => issue.code === "SCHEMA_MIGRATED")).toBe(true);
    expect(old.schemaVersion).toBe(0);
    expect((session.document!.raw as { schemaVersion: number }).schemaVersion).toBe(1);
  });

  it("names each field it cannot read by path", () => {
    const opened = executeCommand(createSession(), {
      command: "project.open",
      project: file(1, { earthRho: "abc", conduits: [{ id: "D1", x: "wide", y: 1, innerDiameter: "five", outerDiameter: 6, metallic: false }] }),
    });
    const paths = opened.errors.map((issue) => issue.path);
    expect(paths).toEqual(expect.arrayContaining(["banks[0].earthRho", "banks[0].conduits[0].x", "banks[0].conduits[0].innerDiameter"]));
  });
});
