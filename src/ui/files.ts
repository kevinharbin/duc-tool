// SPDX-License-Identifier: GPL-3.0-only
/**
 * Opening and saving project files. Core spec section 8.
 * The path is chosen from what the page can do, never from the browser name:
 * with the File System Access API a file is written back in place, without it
 * a save is a download. The host is passed in so both paths can be tested.
 */

export interface FileHandle {
  name: string;
  getFile(): Promise<{ name: string; text(): Promise<string> }>;
  createWritable(): Promise<{ write(text: string): Promise<void>; close(): Promise<void> }>;
  queryPermission?(options: { mode: "read" | "readwrite" }): Promise<string>;
  requestPermission?(options: { mode: "read" | "readwrite" }): Promise<string>;
}

export interface FileHost {
  showSaveFilePicker?: (options: object) => Promise<FileHandle>;
  showOpenFilePicker?: (options: object) => Promise<FileHandle[]>;
  showDirectoryPicker?: (options: object) => Promise<FolderHandle>;
  download(name: string, data: string | Blob): void;
}

export interface FolderHandle {
  name: string;
  getFileHandle(name: string, options?: { create: boolean }): Promise<Pick<FileHandle, "createWritable">>;
}

export interface RecentFile {
  name: string;
  /** ISO time of the last open or save. */
  at: string;
  /** Missing where the browser cannot keep one. The name is still listed. */
  handle?: FileHandle;
}

export interface RecentStore {
  list(): Promise<RecentFile[]>;
  put(entry: RecentFile): Promise<void>;
}

export const RECENT_LIMIT = 10;
export const DEFAULT_FILE_NAME = "project.dbank.json";

const TYPES = [{ description: "DUC Tool project", accept: { "application/json": [".json"] } }];

export type SaveOutcome =
  | { status: "saved"; name: string; handle: FileHandle }
  | { status: "downloaded"; name: string }
  | { status: "cancelled" }
  | { status: "failed"; message: string };

export function canSaveInPlace(host: FileHost): boolean {
  return typeof host.showSaveFilePicker === "function";
}

export function canPickToOpen(host: FileHost): boolean {
  return typeof host.showOpenFilePicker === "function";
}

/** Writes to the kept file. With none, or without the API, this is Save As. */
export async function saveFile(host: FileHost, handle: FileHandle | null, name: string, text: string): Promise<SaveOutcome> {
  if (!canSaveInPlace(host) || !handle) return saveFileAs(host, name, text);
  return write(handle, text);
}

export async function saveFileAs(host: FileHost, name: string, text: string): Promise<SaveOutcome> {
  const suggested = projectFileName(name);
  if (!canSaveInPlace(host)) {
    host.download(suggested, text);
    return { status: "downloaded", name: suggested };
  }
  try {
    const handle = await host.showSaveFilePicker!({ suggestedName: suggested, types: TYPES });
    return await write(handle, text);
  } catch (err) {
    return failure(err);
  }
}

export async function openFile(host: FileHost): Promise<{ handle: FileHandle; name: string; text: string } | { cancelled: true } | { message: string }> {
  try {
    const [handle] = await host.showOpenFilePicker!({ multiple: false, types: TYPES });
    return handle ? await readHandle(handle) : { cancelled: true };
  } catch (err) {
    const outcome = failure(err);
    return outcome.status === "failed" ? { message: outcome.message } : { cancelled: true };
  }
}

/** Reopens a recent file. The browser may ask for permission first. */
export async function openRecent(entry: RecentFile): Promise<{ handle: FileHandle; name: string; text: string } | { message: string }> {
  if (!entry.handle) return { message: `This browser cannot reopen ${entry.name} by itself. Choose it with Open.` };
  try {
    if (!(await allowed(entry.handle, "read"))) return { message: `Permission to read ${entry.name} was not given.` };
    return await readHandle(entry.handle);
  } catch (err) {
    return { message: `${entry.name} could not be opened. ${err instanceof Error ? err.message : String(err)}` };
  }
}

export function projectFileName(name: string): string {
  const base = [...name].map((ch) => (ch < " " || '\\/:*?"<>|'.includes(ch) ? "_" : ch)).join("").trim();
  if (!base) return DEFAULT_FILE_NAME;
  return /\.json$/i.test(base) ? base : `${base}.dbank.json`;
}

/** Newest first, one entry per file, no more than the limit. */
export async function mergeRecent(list: readonly RecentFile[], entry: RecentFile): Promise<RecentFile[]> {
  const rest: RecentFile[] = [];
  for (const item of list) if (!(await sameFile(item, entry))) rest.push(item);
  return [entry, ...rest].slice(0, RECENT_LIMIT);
}

/** Two folders can hold files of the same name, so handles are compared when both exist. */
async function sameFile(a: RecentFile, b: RecentFile): Promise<boolean> {
  const compare = (a.handle as { isSameEntry?: (other: unknown) => Promise<boolean> } | undefined)?.isSameEntry;
  if (a.handle && b.handle && compare) return compare.call(a.handle, b.handle);
  return a.name === b.name;
}

async function readHandle(handle: FileHandle) {
  const file = await handle.getFile();
  return { handle, name: file.name, text: await file.text() };
}

async function allowed(handle: FileHandle, mode: "read" | "readwrite"): Promise<boolean> {
  if (!handle.queryPermission || !handle.requestPermission) return true;
  if ((await handle.queryPermission({ mode })) === "granted") return true;
  return (await handle.requestPermission({ mode })) === "granted";
}

async function write(handle: FileHandle, text: string): Promise<SaveOutcome> {
  try {
    if (!(await allowed(handle, "readwrite"))) return { status: "failed", message: `Permission to write ${handle.name} was not given. The file was not saved.` };
    const stream = await handle.createWritable();
    await stream.write(text);
    await stream.close();
    return { status: "saved", name: handle.name, handle };
  } catch (err) {
    return failure(err);
  }
}

/** A folder to write into, or null where there is none: no such dialog, closed, or not allowed. The files are then downloaded. */
export async function pickFolder(host: FileHost): Promise<FolderHandle | null> {
  if (!host.showDirectoryPicker) return null;
  try {
    return await host.showDirectoryPicker({ id: "duc-dxf", mode: "readwrite" });
  } catch {
    return null;
  }
}

/** The names that the folder already has. */
export async function namesInFolder(folder: FolderHandle, names: readonly string[]): Promise<string[]> {
  const found: string[] = [];
  for (const name of names) {
    try {
      await folder.getFileHandle(name);
      found.push(name);
    } catch {
      // Not there. Any other trouble is met again, and told, when the file is written.
    }
  }
  return found;
}

/** Stops at the first file that cannot be written. */
export async function writeFolder(folder: FolderHandle, files: readonly { name: string; text: string }[]): Promise<{ written: string[]; failed: { name: string; message: string } | null }> {
  const written: string[] = [];
  for (const file of files) {
    try {
      const stream = await (await folder.getFileHandle(file.name, { create: true })).createWritable();
      await stream.write(file.text);
      await stream.close();
      written.push(file.name);
    } catch (err) {
      return { written, failed: { name: file.name, message: err instanceof Error ? err.message : String(err) } };
    }
  }
  return { written, failed: null };
}

/** Closing a file dialog is not an error. */
function failure(err: unknown): { status: "cancelled" } | { status: "failed"; message: string } {
  if ((err as { name?: string } | null)?.name === "AbortError") return { status: "cancelled" };
  return { status: "failed", message: `The file was not saved or opened. ${err instanceof Error ? err.message : String(err)}` };
}

export function browserHost(): FileHost {
  const page = window as unknown as FileHost;
  return {
    showSaveFilePicker: page.showSaveFilePicker?.bind(window),
    showOpenFilePicker: page.showOpenFilePicker?.bind(window),
    showDirectoryPicker: page.showDirectoryPicker?.bind(window),
    download(name, data) {
      const url = URL.createObjectURL(typeof data === "string" ? new Blob([data], { type: "application/json" }) : data);
      const link = document.createElement("a");
      link.href = url;
      link.download = name;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    },
  };
}

/** Recent files in the browser's own database. When it is blocked, the list is empty and nothing else changes. */
export function indexedDbRecents(): RecentStore {
  const open = () =>
    new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open("duc-tool", 1);
      request.onupgradeneeded = () => request.result.createObjectStore("recent");
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  const run = async <T>(mode: IDBTransactionMode, act: (store: IDBObjectStore) => IDBRequest<T>) => {
    const db = await open();
    try {
      return await new Promise<T>((resolve, reject) => {
        const request = act(db.transaction("recent", mode).objectStore("recent"));
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
    } finally {
      db.close();
    }
  };
  const list = async () => {
    try {
      return ((await run("readonly", (store) => store.get("files"))) as RecentFile[] | undefined) ?? [];
    } catch {
      return [];
    }
  };
  return {
    list,
    async put(entry) {
      const files = await mergeRecent(await list(), entry);
      try {
        await run("readwrite", (store) => store.put(files, "files"));
      } catch {
        // A browser that cannot keep the handle still lists the name. A blocked database must not stop a save.
        const names = files.map((file) => (file === files[0] ? { name: file.name, at: file.at } : file));
        await run("readwrite", (store) => store.put(names, "files")).catch(() => undefined);
      }
    },
  };
}

/** Draws an SVG file as a PNG with its longer side at the given number of pixels. */
export async function svgToPng(svg: string, widthIn: number, heightIn: number, longSide = 3000): Promise<Blob> {
  const scale = longSide / Math.max(widthIn, heightIn);
  const width = Math.round(widthIn * scale);
  const height = Math.round(heightIn * scale);
  const image = new Image();
  image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg.replace(/width="[^"]*in" height="[^"]*in"/, `width="${width}" height="${height}"`))}`;
  await image.decode();
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  canvas.getContext("2d")!.drawImage(image, 0, 0, width, height);
  return new Promise((resolve, reject) => canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("The browser could not make the PNG."))), "image/png"));
}
