// SPDX-License-Identifier: GPL-3.0-only
/** Single-bank report, issue 35. The banks are made up: EXAMPLE DATA. */
import { describe, expect, it } from "vitest";
import "../src/commands/register-cables.ts";
import { createSession, executeCommand, type CommandRequest, type Session } from "../src/commands/dispatch.ts";
import { solveBank } from "../src/engine/solve.ts";
import { NEC_EDITIONS } from "../src/standards/nec2026.ts";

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

it("says on the front page and in the header of every page that this is an alpha build", () => {
  for (const method of ["neher-mcgrath", "iec-style"]) {
    const session = start();
    if (method === "iec-style") must(session, { command: "bank.update", bank: { method } });
    must(session, { command: "calc.run", bankId: "North" });
    const { html } = must(session, { command: "report.export", bankId: "North" }).report!;
    expect(/<thead>.*?<\/thead>/s.exec(html)![0], method).toContain("Alpha build");
    expect(plain(html)).toContain("Alpha build. This tool is still being tested");
  }
});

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
  it("says which code edition the references are from when the project is designed to another", () => {
    expect(NEC_EDITIONS).toEqual(["2026", "2023", "2020", "2017", "2008"].map((year) => `NFPA 70-${year}`));
    const session = start();
    expect(plain(report(session).html)).not.toContain("is designed to");
    must(session, { command: "project.update", project: { codeEdition: "NFPA 70-2020" } });
    const words = plain(report(session).html);
    for (const part of ["Code edition NFPA 70-2020", "NFPA 70-2026 reference", "designed to NFPA 70-2020. These article numbers, and the checks that use them, are from NFPA 70-2026."]) expect(words).toContain(part);
  });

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
      expect(html.match(/conduits to center lines/g)).toHaveLength(1);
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
    expect(row("Earth thermal")).toContain("90 °C·cm/W EXAMPLE DATA not recorded");
    expect(row("Frequency")).not.toContain("EXAMPLE DATA");
    expect(plain(html)).toContain("Southwire");
    expect(row("Frequency")).not.toContain("user entry");
  });

  it("shows a recorded source in place of EXAMPLE DATA, and lists what is assumed", () => {
    const session = start();
    must(session, { command: "soil.set", soil: { earthRho: "90 Ccm/W", earthRhoSource: "Lab test", concreteRho: "85 Ccm/W", concreteRhoSource: "Assumed", ambientEarthC: 21, ambientSource: "Geotech report" } });
    const { html } = report(session);
    const row = (name: string) => plain(new RegExp(`<tr><td>${name}.*?</tr>`, "s").exec(html)![0]);
    expect(row("Earth thermal")).toMatch(/90 °C·cm\/W Lab test/);
    expect(row("Ambient earth")).toMatch(/21 °C Geotech report/);
    expect(row("Concrete thermal")).toMatch(/85 °C·cm\/W Assumed/);
    expect(plain(html)).toContain("Assumed, not measured: concrete thermal resistivity.");
    must(session, { command: "soil.set", soil: { earthRhoSource: null } });
    expect(plain(report(session).html)).toMatch(/Earth thermal resistivity ρ 90 °C·cm\/W EXAMPLE DATA not recorded/);
  });

  it("lists an offered cable resistivity as an assumption, and marks a typed one", () => {
    const session = start();
    const set = (value: string) => must(session, { command: "circuit.update", id: "C1", cableValues: { insulationRho: value } });
    const cell = () => plain(/<h3>Circuit inputs|<caption>Circuit inputs[\s\S]*?<\/table>/.exec(report(session).html)?.[0] ?? report(session).html);
    set("650 Ccm/W");
    const words = plain(report(session).html);
    expect(words).toContain("Circuit C1: insulation 650 °C·cm/W. Cable sheets do not give the thermal resistivity, so it is the value for the material in Annex B [N4].");
    expect(words).toContain("[N4] Annex B, B.2");
    expect(cell()).toMatch(/650 °C·cm\/W (?!EXAMPLE)/);
    const note = "† Annex B value for the material [N4], because the vendor's sheet does not give one.";
    expect(words).toContain(note);
    expect(words).toMatch(/650 °C·cm\/W ?†/);
    set("640 Ccm/W");
    expect(plain(report(session).html)).not.toContain("Circuit C1: insulation");
    expect(cell()).toContain("640 °C·cm/W EXAMPLE DATA");
  });

  it("gives every position when asked", () => {
    const session = start();
    must(session, { command: "circuit.remove", id: "C2" });
    must(session, { command: "circuit.move", id: "C1", phase: "B", conduitId: "D2" });
    const count = (html: string) => (html.match(/<th>C1, conduit D\d<\/th>/g) ?? []).length;
    expect([count(report(session).html), count(report(session, { allPositions: true }).html)]).toEqual([1, 2]);
  });

  it("uses millimeters and K·m/W in an SI project", () => {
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
    expect([code(session, { scope: "page" }), code(session, { format: "pdf" }), code(session, { bankId: "none" })]).toEqual(["SCOPE", "FORMAT", "BANK"]);
  });
  it("an IEC-style bank before its run, and labels the method on every page after it", () => {
    const session = start();
    must(session, { command: "bank.update", bank: { method: "iec-style" } });
    expect(code(session)).toBe("NO_RESULTS");
    must(session, { command: "calc.run" });
    const done = must(session, { command: "report.export" });
    expect(done.verified).toBe(false);
    const html = done.report!.html;
    expect(/<div class="running">(.*?)<\/div>/s.exec(html)![1]).toContain("IEC-style, unverified");
    expect(html).toContain('data-report="summary"');
    expect(plain(html)).toContain("not checked against the IEC standard");
    expect(plain(html)).toMatch(/IEC-style, unverified · mode/);
    expect(plain(html)).not.toContain("Neher-McGrath is the method");
  });
});

describe("Reinforced appendix", () => {
  const TITLE = "Appendix: Reinforced (road crossing) variant";
  const strengthen = (session: Session, reinforced: unknown = true) => must(session, { command: "bank.update", bank: { reinforced } });
  const split = (html: string) => {
    const at = html.indexOf(`<h1 class="appendix">${TITLE}`);
    expect(at).toBeGreaterThan(0);
    return [html.slice(0, at), html.slice(at)] as const;
  };
  const results = (html: string) => summary(html.replace(/data-report="summary"/g, "").replace(/data-report="reinforced"/, 'data-report="summary"'));

  it("is there only for a bank with the variant, and leaves the standard summary as it was", () => {
    const plainRun = report(start()).html;
    expect(plain(plainRun)).not.toMatch(/Appendix|rebar/i);
    const session = start();
    strengthen(session);
    const { html } = report(session);
    const [standard] = split(html);
    expect(summary(standard)).toEqual(summary(plainRun));
    expect(plain(standard)).toContain("See the appendix.");
    expect(standard).not.toContain("Ampacity, Reinforced");
  });

  it("gives the envelope, edge, rebar, depths and passed checks of the defaults", () => {
    const session = start();
    strengthen(session);
    const words = plain(split(report(session).html)[1]);
    for (const part of [
      "5.125 in from the outermost conduit OD: 1.5 clear + 0.625 bar + 3 cover", "#5 (0.625 in) at 12 in on center at most", "6 ft past each end",
      "Rebar drawn only, not in the calculation: conservative.", "Conduit to bar, clear 1.5 in 1.5 in OK", "Bar to concrete face, cover 3 in 3 in OK", "Grade to top of concrete 36 in 36 in OK",
    ]) expect(words).toContain(part);
    // Sch 40 PVC 4 in has a 4.5 in OD: 36 + 5.125 + 2.25 in, against 36 + 7 in in Basic.
    expect(words).toContain("D1 43.375 in +0.375 in");
    expect(words).not.toContain("Warnings, Reinforced only");
  });

  it("repeats nothing that is the same in Basic", () => {
    const session = start();
    strengthen(session);
    const words = plain(split(report(session).html)[1]);
    for (const same of ["P-7", "E. Example", "2026-12-23", "Reviewed by", "310.14(B)", "Earth thermal", "Load factor", "Southwire", "Sets per phase", "Input hash"]) expect(words).not.toContain(same);
  });

  it("has the summary columns of each mode with the change from Basic", () => {
    const heads: Record<string, string[]> = {
      A: ["Uniform ampacity (A)", "Max conductor temp at load (°C)", "Uniform emergency ampacity (A)"],
      B: ["Ampacity, Reinforced (A)", "Max conductor temp, Reinforced (°C)", "Emergency rating (A)"],
      C: ["Temperature at load (°C)", "Temperature limit (°C)", "Emergency limit (°C)"],
      D: ["Ampacity, Reinforced (A)", "Max conductor temp, Reinforced (°C)", "Emergency rating (A)"],
    };
    for (const [mode, middle] of Object.entries(heads)) {
      const session = start(mode);
      strengthen(session, { topDepth: "60 in" });
      const { html } = report(session);
      const [before, after] = [summary(html), results(html)];
      expect(after.head, mode).toEqual(["Circuit ID", ...middle, "Limiting position", "Change vs Basic"]);
      expect(after.caption.trim()).toMatch(new RegExp(`^Reinforced · Neher-McGrath · mode ${mode} .*EXAMPLE DATA$`));
      after.rows.forEach((row, i) => {
        const difference = Number(row[1]) - Number(before.rows[i]![5]);
        expect(difference, mode).not.toBe(0);
        expect(Number(row[5]!.replace("−", "-").split(" ")[0]), mode).toBeCloseTo(difference, 6);
        expect(row[5], mode).toMatch(mode === "C" ? /^[+−][\d.]+ °C$/ : /^[+−][\d.]+ A \([+−][\d.]+%\)$/);
      });
      expect((html.match(/heat map<\/text>/g) ?? []).length, mode).toBe(mode === "B" ? 0 : 2);
    }
  });

  it("takes its numbers from the Reinforced solve, as totals of the sets", () => {
    const session = start();
    strengthen(session);
    must(session, { command: "conduit.update", id: "D1", conduit: { typeId: "sch40-pvc-6" } });
    must(session, { command: "circuit.update", id: "C1", circuit: { sets: 2 } });
    const run = must(session, { command: "calc.run" }).reinforcedResult!;
    const { rows } = results(must(session, { command: "report.export" }).report!.html);
    expect(rows.map((row) => row[1])).toEqual(run.normal!.circuits.map((item, i) => (item.currentA! * (i === 0 ? 2 : 1)).toFixed(1)));
  });

  it("gives a fixed load its change in temperature", () => {
    const session = start("D");
    set(session, "circuits[0].role", "fixed-current");
    strengthen(session, { topDepth: "60 in" });
    const { html } = report(session);
    expect(results(html).rows[0]![1]).toBe("— (fixed load)");
    expect(results(html).rows[0]![5]).toMatch(/^[+−][\d.]+ °C$/);
    expect(plain(html)).toContain("or temperature at load for a fixed load");
  });

  it("puts its own warnings in the appendix, and says so on the front page", () => {
    const session = start();
    strengthen(session, { clear: "1.4 in", cover: "2.9 in", topDepth: "35 in" });
    const [standard, extra] = split(report(session).html).map(plain) as [string, string];
    expect(extra).toMatch(/Bars R1, R2, .*: cover is 2\.900 in, under the 3\.000 in minimum/);
    expect(extra).toContain("Reinforced top depth is 35.000 in, under the 36.000 in minimum.");
    expect(extra).toMatch(/Clear from conduit D1 to bar R\d+ is 1\.400 in/);
    expect(extra).toContain("D1 42.175 in −0.825 in");
    expect(extra.match(/Under the minimum/g)).toHaveLength(3);
    expect(standard).not.toMatch(/Bar R1|top depth is 35/);
    expect(standard).toMatch(/\d+ more for the Reinforced variant, in the appendix/);
  });

  it("is refused when the variant did not settle, and has results for IEC-style", () => {
    const session = start();
    strengthen(session);
    must(session, { command: "calc.run" });
    const run = [...session.runs.values()][0]!;
    run.response = { ...run.response, reinforcedResult: { ...run.response.reinforcedResult!, normal: null } };
    const refused = executeCommand(session, { command: "report.export" });
    expect(refused.errors[0]).toMatchObject({ code: "NOT_FINAL", message: expect.stringContaining("Reinforced variant of bank North") });
    must(session, { command: "bank.update", bank: { method: "iec-style" } });
    must(session, { command: "calc.run" });
    const [, extra] = split(must(session, { command: "report.export" }).report!.html);
    expect(extra).toContain("Envelope and rebar");
    expect(extra).toMatch(/Ampacity/);
  });
});

describe("reports of all banks", () => {
  /** North (B), South (C, shielded, Reinforced) and East (IEC-style), in that order. */
  function three(): Session {
    const session = start();
    for (const name of ["South", "East"]) must(session, { command: "bank.copy", bankId: "North", name });
    must(session, { command: "bank.update", bankId: "South", bank: { solveMode: "C", reinforced: true } });
    must(session, { command: "document.set", path: "banks[1].circuits[0].cable.shield", value: { form: "tape", meanDiameter: "1.1 in", thickness: "0.005 in", rdc20: "50 uOhm/ft" } });
    must(session, { command: "document.set", path: "banks[1].circuits[0].bonding", value: "both-ends" });
    must(session, { command: "bank.update", bankId: "East", bank: { method: "iec-style" } });
    return session;
  }
  const all = (session: Session, more: Partial<CommandRequest> = {}) => executeCommand(session, { command: "report.export", scope: "project", ...more });
  const body = (html: string) => html.slice(html.indexOf("<body>") + 6, html.lastIndexOf("</body>"));

  it("holds each bank's own report unchanged, in bank-list order, and nothing else", () => {
    const session = three();
    for (const bankId of ["North", "South", "East"]) must(session, { command: "calc.run", bankId });
    const { report: made, warnings } = must(session, { command: "report.export", scope: "project" });
    const singles = ["North", "South", "East"].map((bankId) => body(must(session, { command: "report.export", bankId }).report!.html));
    expect(body(made!.html)).toBe(singles.join("\n"));
    expect([made!.reports, made!.title]).toEqual([3, "P-7 Plant <A> & B reports 2026-12-23"]);
    expect(warnings).toEqual([]);
    expect(made!.html.match(/class="front"/g)).toHaveLength(3);
    expect(made!.html.match(/<style>/g)).toHaveLength(1);
  });

  it("names every bank that is not ready, with the reason, and exports nothing", () => {
    const session = three();
    for (const bankId of ["North", "East"]) must(session, { command: "calc.run", bankId });
    must(session, { command: "conduit.update", bankId: "North", id: "D1", conduit: { x: "6 in" } });
    // Two conduits in the same place cannot be run.
    must(session, { command: "document.set", path: "banks[1].conduits[1].x", value: "7 in" });
    const refused = all(session);
    expect(refused.report).toBeUndefined();
    expect(refused.errors.map((issue) => [issue.path, issue.code])).toEqual([["North", "RESULTS_STALE"], ["South", "BLOCKED"]]);
    expect(refused.errors[1]!.message).toMatch(/^Bank South cannot be run: ./);
    expect(refused.reportBanks!.map((item) => [item.name, item.problem != null, item.canRun])).toEqual([["North", true, true], ["South", true, false], ["East", false, false]]);
  });

  it("leaves a bank out only when asked, and says which", () => {
    const session = three();
    for (const bankId of ["North", "East"]) must(session, { command: "calc.run", bankId });
    const done = all(session, { leaveOutNotReady: true });
    expect(done.report!.reports).toBe(2);
    expect(done.warnings.map((issue) => issue.message)).toEqual(["Left out. Bank South has no results. Run it, then export the report."]);
    expect(plain(done.report!.html)).not.toMatch(/\bSouth\b/);
  });

  it("checks without making the report, and refuses when no bank is ready or there is none", () => {
    const session = start();
    expect(all(session, { dryRun: true }).errors.map((issue) => issue.code)).toEqual(["NO_RESULTS"]);
    expect(all(session, { leaveOutNotReady: true }).ok).toBe(false);
    must(session, { command: "calc.run" });
    const ready = all(session, { dryRun: true });
    expect([ready.ok, ready.report]).toEqual([true, undefined]);
    const empty = createSession();
    expect(all(empty).errors[0]?.code).toBe("NO_PROJECT");
    must(empty, { command: "project.create" });
    expect(all(empty).errors[0]?.code).toBe("BANK");
  });
});

describe("user comments of the project", () => {
  const comments = "Earth \u03c1 from the <2024> geotech report.\nLoads from the one-line.\n\nFollow site standard E-101 & NEC [N11].";
  it("are printed in full in every report and the tables, and change no result", () => {
    const session = start();
    const before = report(session).html;
    expect(before).not.toContain("User comments");
    const amps = (html: string) => summary(html).rows;
    must(session, { command: "project.update", project: { comments: `  ${comments}\n` } });
    expect((session.document!.raw as { project: { comments: string } }).project.comments).toBe(comments);
    // The finished run still stands.
    const { html } = must(session, { command: "report.export", bankId: "North" }).report!;
    expect(html).toMatch(/<h2>\d+\. User comments<\/h2>/);
    expect(html).toContain('<p class="comment">Earth \u03c1 from the &lt;2024&gt; geotech report.\nLoads from the one-line.</p>');
    expect(html).toContain('<p class="comment">Follow site standard E-101 &amp; NEC [N11].</p>');
    expect(html.indexOf("User comments")).toBeLessThan(html.indexOf(". References"));
    expect(amps(html)).toEqual(amps(before));
    must(session, { command: "project.update", project: { comments: "" } });
    expect(must(session, { command: "report.export", bankId: "North" }).report!.html).not.toContain("User comments");
  });
  it("hold 5000 characters, and a longer text in a file is kept and flagged", () => {
    const session = start();
    must(session, { command: "project.update", project: { comments: "x".repeat(5000) } });
    const refused = executeCommand(session, { command: "project.update", project: { comments: "x".repeat(5001) } });
    expect(refused.errors[0]!.message).toContain("5000 characters");
    const raw = structuredClone(session.document!.raw) as { project: { comments: string } };
    raw.project.comments = "x".repeat(5001);
    const other = createSession();
    const opened = executeCommand(other, { command: "project.open", project: raw } as CommandRequest);
    expect(opened.warnings.map((issue) => issue.path)).toContain("project.comments");
    expect(other.parsed!.project!.comments).toHaveLength(5001);
  });
});
