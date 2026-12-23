// SPDX-License-Identifier: GPL-3.0-only
/** Single-bank report, issue 35. The banks are made up: EXAMPLE DATA. */
import { describe, expect, it } from "vitest";
import "../src/commands/register-cables.ts";
import { createSession, executeCommand, type CommandRequest, type Session } from "../src/commands/dispatch.ts";
import { solveBank } from "../src/engine/solve.ts";

function must(session: Session, request: CommandRequest) {
  const done = executeCommand(session, request);
  expect(done.ok || (done.changes?.length ?? 0) > 0, `${request.command}: ${done.errors.map((e) => e.message).join("; ")}`).toBe(true);
  return done;
}
/** Two conduits with one library cable circuit in each. */
function start(solveMode = "B"): Session {
  const session = createSession({ now: () => "2026-12-23T10:00:00.000Z" });
  must(session, { command: "project.create" });
  must(session, { command: "project.update", project: { name: "Plant <A> & B", number: "P-7", engineer: "E. Example" } });
  must(session, { command: "bank.create", name: "North", envelope: { width: "24 in", height: "14 in", topDepth: "36 in" } });
  must(session, { command: "soil.set", soil: { earthRho: "90 Ccm/W", concreteRho: "80 Ccm/W", ambientEarthC: 20 } });
  for (const [i, x] of ["7 in", "17 in"].entries()) {
    must(session, { command: "conduit.add", conduit: { typeId: "sch40-pvc-4", x, y: "7 in", wallRho: "480 Ccm/W" } });
    must(session, { command: "circuit.add", conduitId: `D${i + 1}`, cableRow: { id: "SW-10000-500", insulationRho: "350" } });
    must(session, { command: "load.set", id: `C${i + 1}`, circuit: { currentA: 200 + 100 * i } });
    must(session, { command: "document.set", path: `banks[0].circuits[${i}].cable.tempEmergC`, value: 130 });
  }
  must(session, { command: "bank.update", bank: { solveMode } });
  return session;
}
const set = (session: Session, path: string, value: unknown) => must(session, { command: "document.set", path: `banks[0].${path}`, value });
function report(session: Session, more: Partial<CommandRequest> = {}) {
  must(session, { command: "calc.run", bankId: "North" });
  return must(session, { command: "report.export", bankId: "North", ...more }).report!;
}
const plain = (html: string) => html.replace(/<style>.*?<\/style>/s, "").replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/\s+/g, " ");
function summary(html: string) {
  const table = /<table[^>]*data-report="summary">.*?<\/table>/s.exec(html)![0];
  const cells = (row: string, tag: string) => [...row.matchAll(new RegExp(`<${tag}>(.*?)</${tag}>`, "gs"))].map((item) => plain(item[1]!).trim());
  const rows = [...table.matchAll(/<tr>(.*?)<\/tr>/gs)].map((item) => item[1]!);
  return { caption: plain(/<caption>(.*?)<\/caption>/s.exec(table)![1]!), head: cells(rows[0]!, "th"), rows: rows.slice(1).map((row) => cells(row, "td")) };
}

describe("report summary", () => {
  it("has the same nine columns in every mode, with the headers of that mode", () => {
    const heads: Record<string, string[]> = {
      A: ["Uniform ampacity (A)", "Max conductor temp at load (°C)", "Uniform emergency ampacity (A)"],
      B: ["Ampacity, Basic (A)", "Max conductor temp, Basic (°C)", "Emergency rating (A)"],
      C: ["Temperature at load (°C)", "Temperature limit (°C)", "Emergency limit (°C)"],
      D: ["Ampacity, Basic (A)", "Max conductor temp, Basic (°C)", "Emergency rating (A)"],
    };
    for (const [mode, middle] of Object.entries(heads)) {
      const { head, caption, rows } = summary(report(start(mode)).html);
      expect(head, mode).toEqual(["Circuit ID", "Conduit(s)", "Cable", "Sets per phase", "Load (A) and LF", ...middle, "Limiting position"]);
      expect(caption).toContain(`Neher-McGrath · mode ${mode} (`);
      expect(caption).toContain("EXAMPLE DATA");
      expect(rows.every((row) => row.length === 9)).toBe(true);
      expect(rows[0]![0], mode).toBe(mode === "D" ? "C1 solve-for" : "C1");
    }
  });

  it("gives the temperature at the entered loads, not at the ampacity", () => {
    const session = start("B");
    const at = summary(report(session).html).rows;
    const check = start("C");
    const same = summary(report(check).html).rows;
    // The entered loads solved on their own give the mode C temperatures.
    expect(at.map((row) => row[6])).toEqual(same.map((row) => row[5]));
    const result = solveBank(must(session, { command: "bank.get" }).bank!);
    expect(at.map((row) => row[5])).toEqual(result.normal!.circuits.map((item) => item.currentA!.toFixed(1)));
  });

  it("leaves the emergency column out only when no circuit has an emergency limit", () => {
    const session = start("A");
    for (const i of [0, 1]) set(session, `circuits[${i}].cable.tempEmergC`, null);
    const { head } = summary(report(session).html);
    expect(head).toHaveLength(8);
    expect(head.join()).not.toContain("emergency");
  });

  it("says which load is missing, and leaves every temperature at load out", () => {
    const session = start("B");
    set(session, "circuits[1].currentA", null);
    const { html } = report(session);
    expect(summary(html).rows.map((row) => row[6])).toEqual(["—", "—"]);
    expect(plain(html)).toContain("enter a load for C2");
  });

  it("warns when a circuit is over its limit at its entered load", () => {
    const session = start("B");
    set(session, "circuits[1].currentA", 900);
    const { html } = report(session);
    expect(plain(html)).toMatch(/At the entered loads circuit C2 reaches [\d.]+ °C, over its 90.0 °C limit/);
    expect(summary(html).rows[1]![6]).toContain("over its 90.0 limit");
  });

  it("gives a fixed load and a circuit with no emergency limit no rating", () => {
    const session = start("D");
    set(session, "circuits[0].role", "fixed-current");
    set(session, "circuits[1].cable.tempEmergC", null);
    const { html } = report(session);
    const [fixed, none] = summary(html).rows;
    expect([fixed![0], fixed![4], fixed![5]]).toEqual(["C1 fixed load", "200.0 (fixed) LF 100%", "— (fixed load)"]);
    expect(none![7]).toBe("n/a");
    expect(plain(html)).toContain("n/a: the cable has no emergency limit.");
  });

  it("shows the total of all parallel sets", () => {
    const session = start("B");
    must(session, { command: "conduit.update", id: "D1", conduit: { typeId: "sch40-pvc-6" } });
    must(session, { command: "circuit.update", id: "C1", circuit: { sets: 2 } });
    const row = summary(report(session).html).rows[0]!;
    const one = solveBank(must(session, { command: "bank.get" }).bank!).normal!.circuits[0]!.currentA!;
    expect([row[3], row[4], row[5]]).toEqual(["2", "400.0 LF 100%", (2 * one).toFixed(1)]);
  });
});

describe("report content", () => {
  it("has a front page, a running header, a sign-off line and end matter", () => {
    const { html, title, fileName } = report(start());
    expect([title, fileName]).toEqual(["P-7 North report 2026-12-23", "P-7 North report 2026-12-23.html"]);
    expect(html.match(/class="running"/g)).toHaveLength(1);
    expect(/<thead><tr><td><div class="running">(.*?)<\/div>/s.exec(html)![1]).toContain("Plant &lt;A&gt; &amp; B");
    const words = plain(html);
    for (const part of ["E. Example", "Reviewed by:", "Date:", "1. Case basis and inputs", "2. Summary", "Input hash", "GPL-3.0", "NFPA 70-2026", "engineer of record", "[N1] 310.14(B)"]) expect(words).toContain(part);
    expect(html).not.toMatch(/https?:\/\/(?!www\.w3\.org)/);
    expect(html).not.toContain("<script");
  });

  it("leaves a blank project number out", () => {
    const session = start();
    must(session, { command: "project.update", project: { number: "" } });
    const { html, title } = report(session);
    expect(title).toBe("North report 2026-12-23");
    expect(/<div class="running">(.*?)<\/div>/s.exec(html)![1]).toMatch(/^<span>Plant/);
  });

  it("shows a heat map in modes A, C and D and none in mode B, and shields only when there are some", () => {
    for (const mode of ["A", "B", "C", "D"]) {
      const { html } = report(start(mode));
      expect(html.includes("heat map</text>"), mode).toBe(mode !== "B");
      expect(html).not.toContain("Shielded circuits");
      // Only the front page drawing has dimensions.
      expect(html.match(/conduits to centre lines/g)).toHaveLength(1);
    }
    const session = start();
    set(session, "circuits[0].cable.shield", { form: "tape", meanDiameter: "1.1 in", thickness: "0.005 in", rdc20: "50 uOhm/ft" });
    set(session, "circuits[0].bonding", "both-ends");
    const words = plain(report(session).html);
    expect(words).toContain("Shielded circuits, B.8 check [N22] [N24]");
    expect(words).toContain("[N24] Annex B, Table B.8");
  });

  it("numbers its sections without gaps", () => {
    for (const mode of ["B", "C"]) {
      const numbers = [...report(start(mode)).html.matchAll(/<h2>(\d+)\./g)].map((item) => Number(item[1]));
      expect(numbers).toEqual(numbers.map((_, i) => i + 1));
    }
  });

  it("names no other bank, history, spacer, enclosure entry, [N18] or uncertainty", () => {
    const session = start();
    must(session, { command: "bank.create", name: "Zanzibar", envelope: { width: "20 in", height: "14 in", topDepth: "30 in" } });
    must(session, { command: "bank.update", bankId: "North", bank: { solveMode: "D" }, author: "Quentin", summary: "Kept the name" });
    const words = plain(report(session).html);
    for (const banned of [/Zanzibar/, /Quentin/, /Kept the name/, /spacer/i, /enclosure/i, /N18/, /uncertaint/i, /±/, /tornado/i, /\bbanks\b/i, /revision/i]) expect(words).not.toMatch(banned);
  });

  it("writes neutrals, grounds and split circuits as the schedule asks", () => {
    const session = start();
    must(session, { command: "circuit.remove", id: "C2" });
    must(session, { command: "circuit.move", id: "C1", phase: "B", conduitId: "D2" });
    set(session, "circuits[0].neutral", { size: "2/0", material: "Cu", currentCarrying: true, outerDiameter: "0.6 in" });
    set(session, "circuits[0].grounds", [{ count: 2, size: "4", material: "Cu", bare: true, outerDiameter: "0.25 in" }, { count: 1, size: "6", material: "Cu", insulated: true, outerDiameter: "0.3 in" }]);
    set(session, "conduits[0].comment", "Pull <first>");
    const words = plain(report(session).html);
    expect(words).toContain("1 × 2/0 Cu, current-carrying");
    expect(words).toContain("2 × #4 Cu EGC (bare); 1 × #6 Cu EGC (ins.)");
    expect(words).toContain("C1: phase B, split");
    expect(words).toContain("split-phase");
    expect(words).toContain("Pull <first>");
    expect(words).toContain("[N29] 300.20");
  });

  it("marks each unvalidated input and gives every source", () => {
    const { html } = report(start());
    const row = (name: string) => plain(new RegExp(`<tr><td>${name}.*?</tr>`, "s").exec(html)![0]);
    expect(row("Earth thermal")).toContain("90 °C·cm/W EXAMPLE DATA user entry");
    expect(row("Frequency")).not.toContain("EXAMPLE DATA");
    expect(plain(html)).toContain("Southwire");
  });

  it("gives every position when asked", () => {
    const session = start();
    must(session, { command: "circuit.remove", id: "C2" });
    must(session, { command: "circuit.move", id: "C1", phase: "B", conduitId: "D2" });
    const count = (html: string) => (html.match(/<th>C1, conduit D\d<\/th>/g) ?? []).length;
    expect([count(report(session).html), count(report(session, { allPositions: true }).html)]).toEqual([1, 2]);
  });

  it("uses millimetres and K·m/W in an SI project", () => {
    const session = start();
    must(session, { command: "project.update", project: { units: "si" } });
    const words = plain(report(session).html);
    expect(words).toContain("0.9 K·m/W");
    expect(words).toContain("µΩ/m");
    expect(words).not.toContain("°C·cm/W");
  });
});

describe("report.export refuses", () => {
  const code = (session: Session, more: Partial<CommandRequest> = {}) => executeCommand(session, { command: "report.export", ...more }).errors[0]?.code;
  it("a bank that is not run, changed since, or not settled", () => {
    const session = start();
    expect(code(session)).toBe("NO_RESULTS");
    must(session, { command: "calc.run" });
    must(session, { command: "conduit.update", id: "D1", conduit: { x: "6 in" } });
    expect(code(session)).toBe("RESULTS_STALE");
    executeCommand(session, { command: "calc.run", maxIterations: 1 });
    expect(code(session)).toBe("NOT_FINAL");
  });
  it("what this build does not have", () => {
    const session = start();
    expect([code(session, { scope: "project" }), code(session, { format: "pdf" }), code(session, { bankId: "none" })]).toEqual(["SCOPE", "FORMAT", "BANK"]);
  });
  it("numbers for IEC-style, but still gives the inputs with the label", () => {
    const session = start();
    must(session, { command: "bank.update", bank: { method: "iec-style" } });
    const done = must(session, { command: "report.export" });
    expect(done.verified).toBe(false);
    const html = done.report!.html;
    expect(/<div class="running">(.*?)<\/div>/s.exec(html)![1]).toContain("IEC-style, unverified");
    expect(html).not.toContain('data-report="summary"');
    expect(plain(html)).not.toMatch(/Heat map|Intermediate values|Result \(/);
  });
});

it("says that Reinforced results are not in the report", () => {
  const session = start();
  must(session, { command: "bank.update", bank: { reinforced: true } });
  const words = plain(report(session).html);
  expect(words).toContain("Its results are not in this report.");
  expect(words).not.toMatch(/rebar/i);
});
