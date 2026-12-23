// SPDX-License-Identifier: GPL-3.0-only
/** Project-wide DXF, issue 41. The banks are made up: EXAMPLE DATA. */
import { describe, expect, it } from "vitest";
import { crc32 as nodeCrc32 } from "node:zlib";
import "../src/commands/register-cables.ts";
import { createSession, executeCommand, type CommandRequest, type Session } from "../src/commands/dispatch.ts";
import { drawingFileNames, projectPart } from "../src/export/file-names.ts";
import { crc32, zipStored } from "../src/export/zip.ts";
import { namesInFolder, pickFolder, writeFolder, type FolderHandle } from "../src/ui/files.ts";

function must(session: Session, request: CommandRequest) {
  const done = executeCommand(session, request);
  expect(done.ok || (done.changes?.length ?? 0) > 0, `${request.command}: ${done.errors.map((e) => e.message).join("; ")}`).toBe(true);
  return done;
}
/** A bank for each name, each with one loaded conduit, in solve mode C unless told otherwise. */
function start(names: string[], solveMode = "C"): Session {
  const session = createSession({ now: () => "2026-12-23T10:00:00.000Z" });
  must(session, { command: "project.create", name: "Plant 5" });
  names.forEach((name, i) => {
    const bankId = must(session, { command: "bank.create", name, envelope: { width: `${20 + 8 * i} in`, height: "14 in", topDepth: "36 in" } }).banks!.at(-1)!.id;
    must(session, { command: "soil.set", bankId, soil: { earthRho: "90 Ccm/W", concreteRho: "80 Ccm/W", ambientEarthC: 20 } });
    const conduitId = "D1";
    must(session, { command: "conduit.add", bankId, conduit: { typeId: "sch40-pvc-4", x: "10 in", y: "7 in", wallRho: "480 Ccm/W" } });
    must(session, { command: "circuit.add", bankId, conduitId, cableRow: { id: "SW-10000-500", insulationRho: "350 Ccm/W" } });
    must(session, { command: "load.set", bankId, id: "C1", circuit: { currentA: 200 } });
    must(session, { command: "bank.update", bankId, bank: { solveMode } });
  });
  return session;
}
const idOf = (session: Session, name: string) => executeCommand(session, { command: "bank.list" }).banks!.find((bank) => bank.name === name)!.id;
const all = (session: Session, more: Partial<CommandRequest> = {}) => executeCommand(session, { command: "drawing.export", scope: "project", ...more });
/** Names after a group code, such as the blocks placed in model space. */
const after = (text: string, type: string, code: string) => [...text.matchAll(new RegExp(`  0\\r\\n${type}\\r\\n[^]*?\\r\\n\\s*${code}\\r\\n(.*)\\r\\n`, "g"))].map((match) => match[1]);

describe("file names", () => {
  it("takes the cases of Core spec section 11", () => {
    const long = "L".repeat(200);
    const names = drawingFileNames("Plant 5", ["DB/1", "DB:1", "db 1.", "CON", long, "Банк é", "db_1", "a\tb?", " x. ", "..."]);
    expect(names.slice(0, 4)).toEqual(["Plant 5_DB_1.dxf", "Plant 5_DB_1-2.dxf", "Plant 5_db 1.dxf", "Plant 5_CON_.dxf"]);
    expect(names[4]).toBe(`Plant 5_${"L".repeat(112)}.dxf`);
    expect(names.slice(5)).toEqual(["Plant 5_Банк é.dxf", "Plant 5_db_1-3.dxf", "Plant 5_a_b_.dxf", "Plant 5_x.dxf", "Plant 5_bank.dxf"]);
    expect([drawingFileNames("  ", ["DB"])[0], projectPart(""), projectPart("com1")]).toEqual(["DUC-project_DB.dxf", "DUC-project", "com1_"]);
  });

  it("keeps the limit with a suffix, cuts no character in two, and passes over a name that a bank has", () => {
    const long = drawingFileNames("P", ["x".repeat(130), "X".repeat(140)]);
    expect(long.map((name) => name.length)).toEqual([124, 124]);
    expect(long[1]).toMatch(/X-2\.dxf$/);
    expect(drawingFileNames("P", ["a-2", "a", "A"])).toEqual(["P_a-2.dxf", "P_a.dxf", "P_A-3.dxf"]);
    const wide = drawingFileNames("P", ["😀".repeat(130)])[0]!;
    expect([...wide]).toHaveLength(124);
    expect(wide).not.toMatch(/\p{Cs}/u);
  });
});

it("writes a stored .zip with CRC-32 and UTF-8 names", () => {
  const text = new TextEncoder().encode("123456789");
  expect(crc32(text)).toBe(0xcbf43926);
  const zip = Buffer.from(zipStored([{ name: "a.dxf", text: "123456789" }, { name: "é Ω.dxf", text: "Ω\r\n" }, { name: "none", text: "" }], new Date(2026, 11, 23, 10, 30, 8)));
  const end = zip.length - 22;
  expect([zip.readUInt32LE(end), zip.readUInt16LE(end + 10)]).toEqual([0x06054b50, 3]);
  expect(zip.readUInt32LE(end + 12) + zip.readUInt32LE(end + 16)).toBe(end);
  const read = [];
  for (let p = zip.readUInt32LE(end + 16); p < end; p += 46 + zip.readUInt16LE(p + 28)) {
    const at = zip.readUInt32LE(p + 42);
    const [size, named] = [zip.readUInt32LE(p + 24), zip.readUInt16LE(at + 26)];
    const data = zip.subarray(at + 30 + named, at + 30 + named + size);
    expect([zip.readUInt32LE(p), zip.readUInt32LE(at)]).toEqual([0x02014b50, 0x04034b50]);
    // The header of the file says the same as its line in the directory: version, flags, method, time, CRC, sizes.
    expect(zip.subarray(at + 4, at + 30)).toEqual(zip.subarray(p + 6, p + 32));
    expect([zip.readUInt16LE(at + 6), zip.readUInt16LE(at + 8)]).toEqual([0x0800, 0]);
    expect(zip.readUInt32LE(at + 14)).toBe(nodeCrc32(data));
    read.push([zip.subarray(at + 30, at + 30 + named).toString(), data.toString()]);
  }
  expect(read).toEqual([["a.dxf", "123456789"], ["é Ω.dxf", "Ω\r\n"], ["none", ""]]);
  expect([zip.readUInt16LE(12) >> 9, (zip.readUInt16LE(12) >> 5) & 15, zip.readUInt16LE(12) & 31, zip.readUInt16LE(10) >> 11]).toEqual([46, 12, 23, 10]);
});

describe("the drawings of a project", () => {
  it("puts every bank in one file as a block, in the order of the list, with its Reinforced variant after it", () => {
    const session = start(["DB/1", "DB:1", "East"]);
    for (const name of ["DB/1", "DB:1"]) must(session, { command: "bank.update", bankId: idOf(session, name), bank: { reinforced: {} } });
    const { projectDrawing: made, verified } = all(session, { packaging: "combined" });
    expect(made!.files.map((file) => file.name)).toEqual(["Plant 5.dxf"]);
    const { text } = made!.files[0]!;
    const blocks = ["DB_1", "DB_1 REINFORCED", "DB_1-2", "DB_1-2 REINFORCED", "East"];
    expect(made!.banks.flatMap((bank) => bank.blocks)).toEqual(blocks);
    expect(after(text, "INSERT", "2")).toEqual(blocks);
    const at = after(text, "INSERT", "10").map(Number);
    expect(at).toEqual([...at].sort((a, b) => a - b));
    // Each drawing keeps its own letter height, so each has its own dimension style.
    const styles = after(text, "DIMSTYLE", "2");
    expect(new Set(styles).size).toBe(styles.length);
    expect(new Set(after(text, "DIMENSION", "3"))).toEqual(new Set(styles));
    expect(verified).toBe(true);
  });

  it("writes a file per bank, the same as the export of that bank", () => {
    const session = start(["DB/1", "DB:1"]);
    must(session, { command: "bank.update", bankId: idOf(session, "DB/1"), bank: { reinforced: {} } });
    const { projectDrawing: made } = all(session, { packaging: "individual", layers: ["comments"] });
    expect(made!.files.map((file) => file.name)).toEqual(["Plant 5_DB_1.dxf", "Plant 5_DB_1-2.dxf"]);
    expect(made).toMatchObject({ zipName: "Plant 5_DXF.zip", banks: [{ name: "DB/1", fileName: "Plant 5_DB_1.dxf" }, { name: "DB:1", fileName: "Plant 5_DB_1-2.dxf" }] });
    made!.banks.forEach((bank, i) => expect(made!.files[i]!.text).toBe(executeCommand(session, { command: "drawing.export", bankId: bank.bankId, format: "dxf", layers: ["comments"] }).dxf!.text));
  });

  it("names the banks that are stale, blocked or empty, and drops none without a word", () => {
    const session = start(["Good", "Stale", "Blocked", "Mode B"]);
    must(session, { command: "bank.create", name: "Empty" });
    must(session, { command: "bank.update", bankId: idOf(session, "Mode B"), bank: { solveMode: "B" } });
    for (const name of ["Good", "Stale", "Mode B"]) must(session, { command: "calc.run", bankId: idOf(session, name) });
    must(session, { command: "load.set", bankId: idOf(session, "Stale"), id: "C1", circuit: { currentA: 210 } });
    must(session, { command: "document.set", path: "banks[2].earthRho", value: "wet" });
    for (const packaging of ["combined", "individual"]) {
      const plan = all(session, { packaging, layers: ["results", "heat-map"], dryRun: true });
      expect(plan.projectDrawing!.files).toEqual([]);
      const made = all(session, { packaging, layers: ["results", "heat-map"] });
      expect(made.projectDrawing!.banks).toEqual(plan.projectDrawing!.banks);
      expect(made.projectDrawing!.banks.map((bank) => [bank.name, bank.problem?.code, bank.leftOut.join(), bank.fileName != null])).toEqual([
        ["Good", undefined, "", true],
        ["Stale", "RESULTS_STALE", "results,heat-map", true],
        ["Blocked", "INPUTS", "results,heat-map", true],
        ["Mode B", undefined, "heat-map", true],
        ["Empty", "INPUTS", "results,heat-map", false],
      ]);
      const said = made.warnings.map((issue) => issue.message).join("\n");
      expect(said).toContain("Bank Stale: The inputs changed after the last run.");
      expect(said).toContain("Bank Blocked: Some inputs are missing or cannot be read.");
      expect(said).toContain("Bank Mode B: drawn without the heat-map layer, because mode B has no heat map.");
      expect(said).toContain("Bank Empty: it has nothing to draw yet and is not in the export.");
    }
    const [good, , , modeB] = all(session, { packaging: "individual", layers: ["results", "heat-map"] }).projectDrawing!.files;
    expect([good!, modeB!].map((file) => [file.text.includes("RESULTS"), file.text.includes("HEAT-MAP")])).toEqual([[true, true], [true, false]]);
  });

  it("marks an IEC-style bank and says that not every method is verified", () => {
    const session = start(["DB-1", "DB-2"]);
    must(session, { command: "bank.update", bankId: idOf(session, "DB-2"), bank: { method: "iec-style" } });
    const made = all(session, { packaging: "individual", layers: ["results"] });
    expect(made.verified).toBe(false);
    expect(made.projectDrawing!.files[1]!.text).toContain("IEC-style, unverified");
    expect(made.projectDrawing!.banks[1]!.leftOut).toEqual(["results"]);
  });

  it("refuses what it cannot do", () => {
    const code = (session: Session, more: Partial<CommandRequest>) => all(session, more).errors[0]?.code;
    const session = start(["DB-1"]);
    expect([code(session, { format: "svg" }), code(session, { packaging: "zip" }), code(session, { layers: ["x"] })]).toEqual(["FORMAT", "PACKAGING", "LAYER"]);
    const empty = createSession();
    must(empty, { command: "project.create" });
    expect(code(empty, {})).toBe("BANK");
    must(empty, { command: "bank.create", name: "E" });
    expect(code(empty, {})).toBe("EMPTY");
  });
});

describe("the choice of packaging", () => {
  const kept = (session: Session) => (must(session, { command: "project.save" }).saved as { project: { dxfPackaging?: string } }).project.dxfPackaging;

  it("is kept with the project, and is not an undo step", () => {
    const session = start(["DB-1"]);
    must(session, { command: "calc.run" });
    must(session, { command: "undo" });
    must(session, { command: "redo" });
    const before = { undo: session.undo.length, redo: session.redo.length, revision: session.revisionId, log: session.document!.revisionLog.length };
    all(session, { packaging: "individual", dryRun: true });
    expect(kept(session)).toBeUndefined();
    all(session, { packaging: "individual" });
    expect({ undo: session.undo.length, redo: session.redo.length, revision: session.revisionId, log: session.document!.revisionLog.length }).toEqual(before);
    expect(all(session, { dryRun: true }).projectDrawing!.packaging).toBe("individual");
    must(session, { command: "undo" });
    expect(kept(session)).toBe("individual");
    must(session, { command: "redo" });
    expect(kept(session)).toBe("individual");

    const again = createSession();
    must(again, { command: "project.open", project: structuredClone(must(session, { command: "project.save" }).saved) });
    expect(again.document!.warnings).toEqual(session.document!.warnings);
    expect(all(again).projectDrawing!.packaging).toBe("individual");
    expect(all(start(["Other"])).projectDrawing!.packaging).toBe("combined");
  });

  it("leaves a run current and a read-only file alone", () => {
    const session = start(["DB-1"]);
    must(session, { command: "calc.run" });
    all(session, { packaging: "individual" });
    expect(executeCommand(session, { command: "results.get" }).results!.stale).toBe(false);
    session.readOnly = true;
    expect(all(session, { packaging: "combined" }).ok).toBe(true);
    expect(kept(session)).toBe("individual");
  });
});

describe("a folder", () => {
  const files = [{ name: "a.dxf", text: "A" }, { name: "b.dxf", text: "B" }];
  function folder(held: Record<string, string>, locked = ""): FolderHandle {
    return {
      name: "Drawings",
      async getFileHandle(name, options) {
        if (!(name in held) && !options?.create) throw new DOMException("none", "NotFoundError");
        return { async createWritable() {
          if (name === locked) throw new Error("It is open elsewhere.");
          return { async write(text: string) { held[name] = text; }, async close() {} };
        } };
      },
    };
  }

  it("lists the names it already has, and takes the files", async () => {
    const held: Record<string, string> = { "b.dxf": "old" };
    expect(await namesInFolder(folder(held), files.map((file) => file.name))).toEqual(["b.dxf"]);
    expect(held).toEqual({ "b.dxf": "old" });
    expect(await writeFolder(folder(held), files)).toEqual({ written: ["a.dxf", "b.dxf"], failed: null });
    expect(held).toEqual({ "a.dxf": "A", "b.dxf": "B" });
  });

  it("says which file could not be written, and which were", async () => {
    expect(await writeFolder(folder({}, "b.dxf"), files)).toEqual({ written: ["a.dxf"], failed: { name: "b.dxf", message: "It is open elsewhere." } });
  });

  it("gives way to a download where there is no folder dialog, or it is closed", async () => {
    const download = () => {};
    expect(await pickFolder({ download })).toBeNull();
    expect(await pickFolder({ download, showDirectoryPicker: async () => { throw new DOMException("closed", "AbortError"); } })).toBeNull();
  });
});
