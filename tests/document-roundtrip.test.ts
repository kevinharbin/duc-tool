// SPDX-License-Identifier: GPL-3.0-only
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { createSession, executeCommand } from "../src/commands/dispatch.ts";
import { solveBank } from "../src/engine/solve.ts";
import {
  loadDocument,
  normalizeKeyOrder,
  normalizedBanks,
  provenanceAt,
  saveDocument,
  setInput,
} from "../src/schema/document.ts";
import { parseProject, parseProjectText, stripJsonComments } from "../src/schema/parse.ts";

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    if (name === "node_modules" || name === "dist" || name === "dist-cli") continue;
    const path = join(dir, name);
    if (statSync(path).isDirectory()) walk(path, out);
    else if (name.endsWith(".dbank.json")) out.push(path);
  }
  return out;
}

function tinyProject(extra: Record<string, unknown> = {}) {
  return {
    fileType: "duc.dbank",
    schemaVersion: 1,
    project: { name: "Tiny", units: "us", ...((extra.project as object) ?? {}) },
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
        ...(extra.bank as object),
      },
    ],
  };
}

describe("project document round trip", () => {
  const fixtures = walk(".");

  it("finds the example file", () => {
    expect(fixtures.some((path) => path.endsWith("docs/examples/example-bank.dbank.json"))).toBe(true);
  });

  it.each(fixtures)("round-trips %s after key-order normalisation", (path) => {
    const original = JSON.parse(stripJsonComments(readFileSync(path, "utf8"))) as unknown;
    const doc = loadDocument(original);
    expect(normalizeKeyOrder(saveDocument(doc))).toEqual(normalizeKeyOrder(original));
    const parsed = parseProject(original);
    expect(normalizedBanks(doc)).toEqual(parsed.banks);
    if (parsed.ok && parsed.banks[0]) {
      expect(solveBank(normalizedBanks(doc)[0]!)).toEqual(solveBank(parsed.banks[0]));
    }
  });

  it("keeps an unknown field, lists its path, and still solves like the parser", () => {
    const original = tinyProject({ bank: { futureWidget: { nested: 1 }, earthRhoPlusMinus: 15 } });
    const doc = loadDocument(original);
    const paths = doc.warnings.filter((warning) => warning.code === "UNKNOWN_FIELD").map((warning) => warning.path);
    expect(paths).toContain("banks[0].futureWidget");
    expect(paths).toContain("banks[0].earthRhoPlusMinus");
    expect(doc.provenance.some((entry) => entry.path.includes("PlusMinus") || entry.path.includes("±"))).toBe(false);
    expect(normalizeKeyOrder(saveDocument(doc))).toEqual(normalizeKeyOrder(original));
    const parsed = parseProject(original);
    expect(solveBank(normalizedBanks(doc)[0]!)).toEqual(solveBank(parsed.banks[0]!));
  });

  it("tags file inputs as user, omissions as default or [N29], and library ids as library", () => {
    const doc = loadDocument(tinyProject());
    expect(provenanceAt(doc, "project.units")).toBe("user");
    expect(provenanceAt(doc, "banks[0].circuits[0].cable.libraryId")).toBe("library");
    expect(doc.libraryRefs).toEqual([{ path: "banks[0].circuits[0].cable.libraryId", id: "EXAMPLE-CABLE" }]);

    const omitted = loadDocument({
      fileType: "duc.dbank",
      schemaVersion: 1,
      project: { name: "Bare" },
      banks: [
        {
          name: "DB",
          ambientEarthC: "20 C",
          earthRho: "90 Ccm/W",
          concreteRho: "85 Ccm/W",
          envelope: { width: "16 in", height: "16 in", topDepth: "30 in" },
          conduits: [{ id: "D1", x: "8 in", innerDiameter: "4 in", wallThickness: "0.2 in", wallRho: "400 Ccm/W" }],
          circuits: [{ id: "C1", conduitId: "D1", cable: { material: "Cu", conductorDiameter: "0.5 in", insulationThickness: "0.1 in", insulationRho: "400 Ccm/W", tempNormalC: 90 } }],
        },
      ],
    });
    expect(provenanceAt(omitted, "project.units")).toBe("default");
    expect(provenanceAt(omitted, "project.codeEdition")).toBe("default");
    expect(provenanceAt(omitted, "banks[0].method")).toBe("default");
    expect(provenanceAt(omitted, "banks[0].solveMode")).toBe("default");
    expect(provenanceAt(omitted, "banks[0].frequencyHz")).toBe("default");
    expect(provenanceAt(omitted, "banks[0].installation")).toBe("default");
    expect(provenanceAt(omitted, "banks[0].diffusivity.mode")).toBe("default");
    expect(provenanceAt(omitted, "banks[0].conduits[0].metallic")).toBe("[N29]");
    expect(provenanceAt(omitted, "banks[0].conduits[0].y")).toBe("default");
    expect(provenanceAt(omitted, "banks[0].circuits[0].loadFactor")).toBe("default");
    expect(provenanceAt(omitted, "banks[0].circuits[0].cable.ks")).toBe("default");
    expect(omitted.provenance.filter((entry) => entry.path === "banks[0].conduits[0].metallic").every((entry) => entry.fromFile === false)).toBe(true);
  });

  it("honours an explicit import or library tag and keeps the revision log", () => {
    const doc = loadDocument({
      schemaVersion: 1,
      project: {
        name: "Imported",
        units: "si",
        provenance: "import",
        revisionLog: [{ id: "r1", author: "Kevin (UI)", summary: "Opened the file", reviewStatus: "unreviewed", extraNote: "kept" }],
      },
      banks: [],
    });
    expect(provenanceAt(doc, "project.name")).toBe("import");
    expect(provenanceAt(doc, "project.units")).toBe("import");
    expect(doc.revisionLog).toEqual([{ id: "r1", author: "Kevin (UI)", summary: "Opened the file", reviewStatus: "unreviewed", at: null }]);
    expect(doc.warnings.some((warning) => warning.path === "project.revisionLog[0].extraNote")).toBe(true);
    const saved = saveDocument(doc) as { project: { revisionLog: { extraNote: string }[] } };
    expect(saved.project.revisionLog[0]?.extraNote).toBe("kept");
  });

  it("edits through setInput and refuses a plus/minus path", () => {
    const doc = loadDocument(tinyProject());
    const refused = setInput(doc, "banks[0].earthRhoPlusMinus", 10);
    expect(refused.ok).toBe(false);
    if (!refused.ok) expect(refused.code).toBe("PLUS_MINUS");
    const edited = setInput(doc, "project.number", "EX-001", "user");
    expect(edited.ok).toBe(true);
    const saved = saveDocument(doc) as { project: { number: string }; banks: { earthRhoPlusMinus?: unknown }[] };
    expect(saved.project.number).toBe("EX-001");
    expect(saved.banks[0]?.earthRhoPlusMinus).toBeUndefined();
    expect(provenanceAt(doc, "project.number")).toBe("user");
  });

  it("commands open, save, and set, and the solver follows the document", () => {
    const session = createSession();
    const opened = executeCommand(session, { command: "project.open", project: tinyProject() });
    expect(opened.ok).toBe(true);
    expect(opened.libraryRefs).toEqual([{ path: "banks[0].circuits[0].cable.libraryId", id: "EXAMPLE-CABLE" }]);
    const before = executeCommand(session, { command: "calc.run", bankId: "DB-1" });
    const changed = executeCommand(session, { command: "document.set", path: "banks[0].earthRho", value: "180 Ccm/W", provenance: "user" });
    expect(changed.ok).toBe(true);
    expect(changed.changes).toEqual([{ field: "banks[0].earthRho", oldValue: "90 Ccm/W", newValue: "180 Ccm/W" }]);
    const after = executeCommand(session, { command: "calc.run", bankId: "DB-1" });
    expect(after.result?.normal?.circuits[0]?.currentA).toBeLessThan(before.result!.normal!.circuits[0]!.currentA!);
    const saved = executeCommand(session, { command: "project.save" });
    expect(saved.ok).toBe(true);
    const body = saved.saved as { banks: { earthRho: string; futureWidget?: unknown }[] };
    expect(body.banks[0]?.earthRho).toBe("180 Ccm/W");
    const direct = parseProject(body);
    expect(solveBank(normalizedBanks(loadDocument(body))[0]!)).toEqual(solveBank(direct.banks[0]!));
  });

  it("the commented example still parses on the old path", () => {
    const text = readFileSync("docs/examples/example-bank.dbank.json", "utf8");
    expect(parseProjectText(text).ok).toBe(true);
  });
});
