// SPDX-License-Identifier: GPL-3.0-only
/** Soil entry, method and mode, fill and jam checks, drawing export. Issues 22, 28 and 39. Every bank here is made up: EXAMPLE DATA. */
import { describe, expect, it } from "vitest";
import "../src/commands/register-cables.ts";
import { createSession, executeCommand, type CommandRequest, type Session } from "../src/commands/dispatch.ts";
import { bankSvg } from "../src/drawing/bank-svg.ts";
import { M_PER_IN } from "../src/engine/units.ts";
import { rowsFor } from "../src/ui/tables/rows.ts";
import { ductChecks } from "../src/library/duct-checks.ts";
import { CONDUIT_TYPES } from "../src/library/conduits.ts";
import { bankLayout, type BankLayout, type Raw } from "../src/schema/layout.ts";
import { COMMON_USE, EARTH_SOURCES, N4_SOURCE } from "../src/schema/soil.ts";
import { shellView } from "../src/ui/model.ts";

const LV = { id: "SW-10000-500", insulationRho: "350" };

function start(typeId = "sch40-pvc-5"): Session {
  const session = createSession();
  executeCommand(session, { command: "project.create" });
  must(session, { command: "bank.create", name: "B & <1>", envelope: { width: "30", height: "24", topDepth: "36" } });
  must(session, { command: "conduit.add", conduit: { typeId, wallRho: "480", x: "8", y: "8" } });
  must(session, { command: "conduit.add", conduit: { typeId, wallRho: "480", x: "16", y: "8" } });
  must(session, { command: "circuit.add", conduitId: "D1", cableRow: LV });
  return session;
}

function must(session: Session, request: CommandRequest) {
  const before = session.revisionId;
  const done = executeCommand(session, request);
  expect(done.errors.filter((issue) => !issue.path?.startsWith("banks[")), JSON.stringify(done.errors)).toEqual([]);
  expect(session.revisionId).toBeGreaterThan(before);
  return done;
}

const refused = (session: Session, request: CommandRequest) => {
  const before = JSON.stringify(session.document!.raw);
  const done = executeCommand(session, request);
  expect(done.ok).toBe(false);
  expect(JSON.stringify(session.document!.raw)).toBe(before);
  return done.errors[0]!.code;
};
const bankOf = (session: Session) => (session.document!.raw as { banks: Raw[] }).banks[0]!;
const run = (session: Session) => executeCommand(session, { command: "calc.run" });
const soil = (session: Session, values: Raw, provenance?: string) => must(session, { command: "soil.set", soil: values, provenance });

describe("soil.set", () => {
  it("does not use the [N4] default until it is chosen, and drops its source when it is overwritten", () => {
    const session = start();
    soil(session, { ambientEarthC: 20, concreteRho: "80" });
    expect(run(session).ok).toBe(false);
    soil(session, { earthRho: "90 Ccm/W", earthRhoSource: N4_SOURCE }, "[N4]");
    expect(run(session).ok).toBe(true);
    const entry = () => session.document!.provenance.find((item) => item.path === "banks[0].earthRho")!.tag;
    expect(entry()).toBe("[N4]");
    soil(session, { earthRho: "100" });
    expect(entry()).toBe("user");
    expect(bankOf(session).earthRho).toBe("100 Ccm/W");
    expect(bankOf(session).earthRhoSource).toBeUndefined();
  });

  it("cites Annex B for each of its earth values", () => {
    expect(EARTH_SOURCES.map((item) => [item.source, item.ccmPerW])).toEqual([["Annex B, AVG [N4]", 90], ["Annex B, Wet [N4]", 60], ["Annex B, Dry [N4]", 120]]);
    const session = start();
    soil(session, { ambientEarthC: 20, concreteRho: "80" });
    for (const type of EARTH_SOURCES) {
      soil(session, { earthRho: `${type.ccmPerW} Ccm/W`, earthRhoSource: type.source });
      expect(run(session).ok).toBe(true);
      const html = executeCommand(session, { command: "report.export" }).report!.html;
      expect(html.includes("Assumed, not measured: earth thermal resistivity."), type.source).toBe(false);
      expect(/<tr>(?:(?!<\/tr>).)*Earth thermal resistivity(?:(?!<\/tr>).)*<\/tr>/s.exec(html)![0].includes("EXAMPLE DATA"), type.source).toBe(false);
    }
  });

  it("reports the 20 °C earth temperature as common use, not as EXAMPLE DATA", () => {
    const session = start();
    soil(session, { earthRho: "90", concreteRho: "80", ambientEarthC: 20, ambientSource: COMMON_USE });
    expect(run(session).ok).toBe(true);
    const row = /<tr>(?:(?!<\/tr>).)*Ambient earth(?:(?!<\/tr>).)*<\/tr>/s.exec(executeCommand(session, { command: "report.export" }).report!.html)![0];
    expect(row).toContain("Common Use");
    expect(row).not.toContain("EXAMPLE DATA");
    soil(session, { ambientEarthC: 25 });
    expect(bankOf(session).ambientSource).toBeUndefined();
    soil(session, { ambientEarthC: 25, ambientSource: "Field measurement" });
    soil(session, { ambientEarthC: 26 });
    expect(bankOf(session).ambientSource).toBe("Field measurement");
  });

  it("warns outside 30 to 300 and never blocks", () => {
    const session = start();
    soil(session, { ambientEarthC: 20, concreteRho: "80", earthRho: "90" });
    for (const [value, warns] of [["29.9", true], ["30", false], ["300", false], ["300.1", true], ["3 K·m/W", false], ["0.2 K·m/W", true]] as const) {
      soil(session, { earthRho: value });
      const done = run(session);
      expect(done.ok).toBe(true);
      expect(done.warnings.some((issue) => issue.code === "SOIL_RANGE"), value).toBe(warns);
    }
  });

  it("replaces a value stored under the other field name", () => {
    const session = start();
    must(session, { command: "document.set", path: "banks[0].earthRhoKmPerW", value: 1.2 });
    soil(session, { earthRho: "90" });
    expect(bankOf(session).earthRhoKmPerW).toBeUndefined();
    expect(bankOf(session).earthRho).toBe("90 Ccm/W");
  });

  it("takes the three diffusivity bases, and units", () => {
    const session = start();
    soil(session, { ambientEarthC: 20, concreteRho: "80", earthRho: "90" });
    must(session, { command: "load.set", id: "C1", circuit: { loadFactor: "50%" } });
    const amps = () => run(session).result!.normal!.circuits[0]!.currentA!;
    const standard = amps();
    soil(session, { diffusivity: { mode: "constant", alpha: "0.5 mm2/s" } });
    expect(amps()).toBeCloseTo(standard, 2);
    soil(session, { diffusivity: { alpha: "1" } });
    expect((bankOf(session).diffusivity as Raw).alphaIn2PerHour).toBe(1);
    expect(amps()).not.toBeCloseTo(standard, 1);
    soil(session, { diffusivity: { mode: "from-rho" } });
    expect(bankOf(session).diffusivity).toEqual({ mode: "from-rho" });
    for (const diffusivity of [{ alpha: "0" }, { alpha: "2 kg" }, { mode: "from-rho", alpha: "2" }, { mode: "guess" }]) refused(session, { command: "soil.set", soil: { diffusivity } });
    expect(refused(session, { command: "soil.set", soil: { band: 10 } })).toBe("FIELD");
    expect(refused(session, { command: "soil.set", soil: { earthRho: "-5" } })).toBe("RHO");
  });
});

describe("bank.update", () => {
  it("runs the chosen mode, and gives no numbers for IEC-style", () => {
    const session = start();
    soil(session, { ambientEarthC: 20, concreteRho: "80", earthRho: "90" });
    must(session, { command: "bank.update", bank: { solveMode: "C" } });
    expect(run(session).errors.map((issue) => issue.code)).toContain("MODE_C_LOAD");
    must(session, { command: "load.set", id: "C1", circuit: { currentA: 200 } });
    const checked = run(session);
    expect(checked.result!.solveMode).toBe("C");
    expect(checked.result!.normal!.circuits[0]!.currentA).toBe(200);
    must(session, { command: "bank.update", bank: { method: "iec-style" } });
    const iec = run(session);
    expect(iec).toMatchObject({ ok: false, method: "iec-style", verified: false });
    expect(iec.result!.normal).toBeNull();
    const view = shellView({ bank: executeCommand(session, { command: "bank.get" }).bank!, report: iec.result!, method: iec.method!, provenance: [], bankIndex: 0 });
    expect(view).toMatchObject({ rows: null, iec: true });
    expect(view.notice).toMatch(/No calculation is run for IEC-style/);
    refused(session, { command: "bank.update", bank: { solveMode: "E" } });
    refused(session, { command: "bank.update", bank: { method: "guess" } });
    refused(session, { command: "bank.update", bank: {} });
  });
});

describe("fill and jam", () => {
  /** One conduit with cables of the given diameters, inches. */
  function duct(innerIn: number, cables: number[], uncounted = 0) {
    const layout = {
      index: 0, id: "B", name: "B", envelope: null,
      conduits: [{
        index: 0, id: "D1", xM: 0, yM: 0, innerDiameterM: innerIn * M_PER_IN, outerDiameterM: (innerIn + 0.5) * M_PER_IN,
        metallic: false, typeId: null, comment: "", circuitIds: ["C1"], contents: ["C1"], fill: 0, uncounted, hints: [],
        cables: cables.map((d, i) => ({ id: String(i), circuitId: "C1", kind: "phase", label: "A", diameterM: d * M_PER_IN, ref: null, center: null })),
      }],
    } satisfies BankLayout;
    return ductChecks(layout)[0]!;
  }

  it("is exact at, below and above each fill limit [N11]", () => {
    // Fill is the sum of d² over ID². A 10 in duct makes each d² one percent.
    for (const [limit, at] of [[53, [Math.sqrt(53)]], [31, [5, Math.sqrt(6)]], [40, [5, 3, 2, 1, 1]]] as const) {
      const last = at[at.length - 1]!;
      const with_ = (d: number) => duct(10, [...at.slice(0, -1), d]);
      expect(with_(last)).toMatchObject({ fillLimitPercent: limit, fillOver: false });
      expect(with_(last).fillPercent).toBeCloseTo(limit, 9);
      expect(with_(last - 0.001).fillOver).toBe(false);
      expect(with_(last + 0.001).fillOver).toBe(true);
    }
    // Three cables use the same limit as four or more: 36 + 3 + 1 = 40.
    expect(duct(10, [6, Math.sqrt(3), 1]).fillOver).toBe(false);
    expect(duct(10, [6, Math.sqrt(3), 1.01]).fillOver).toBe(true);
  });

  it("is exact at both ends of the jam band, for three equal cables only [N12]", () => {
    for (const [inner, jams] of [[2.799, false], [2.8, true], [3, true], [3.2, true], [3.201, false]] as const) {
      const check = duct(inner, [1, 1, 1]);
      expect(check.jamRatio).toBeCloseTo(inner, 9);
      expect(check.jamInBand, String(inner)).toBe(jams);
    }
    for (const cables of [[1, 1], [1, 1, 1, 1], [1, 1, 1.01]]) expect(duct(3, cables)).toMatchObject({ jamRatio: null, jamInBand: false });
  });

  it("still checks jamming when every other cable is under half the diameter", () => {
    for (const cables of [[1, 1, 1, 0.499], [0.3, 1, 1, 1], [1, 0.2, 1, 0.45, 1]]) {
      const check = duct(3, cables);
      expect(check.jamRatio, String(cables)).toBeCloseTo(3, 9);
      expect(check.jamInBand).toBe(true);
      expect(check.messages.at(-1)).toContain("even with a smaller cable beside them");
    }
    expect(duct(3.3, [1, 1, 1, 0.3])).toMatchObject({ jamInBand: false });
    for (const cables of [[1, 1, 1, 0.5], [1, 1, 1, 0.3, 0.7], [1, 1, 0.4, 0.4], [1.2, 1, 1, 1]]) expect(duct(3, cables), String(cables)).toMatchObject({ jamRatio: null, jamInBand: false });
  });

  it("shows the jam ratio in the conduit table, or N/A", () => {
    const shown = (inner: number, cables: number[]) => rowsFor("conduits", { conduits: [{ id: "D1" }], circuits: [], layout: null, units: "us", unvalidatedPaths: [], checks: [duct(inner, cables)] })[0]!.values.jamRatio;
    expect(shown(3, [1, 1, 1])).toBe("3.00, can jam");
    expect(shown(3, [1, 1, 1, 0.3])).toBe("3.00, can jam");
    expect(shown(4, [1, 1, 1])).toBe("4.00");
    for (const cables of [[], [1], [1, 1, 1, 1]]) expect(shown(3, cables)).toBe("N/A");
  });

  it("does not judge a conduit whose cable has no diameter, or an empty one", () => {
    expect(duct(3, [1, 1, 1], 1)).toMatchObject({ fillLimitPercent: null, jamRatio: null, jamInBand: false, suggestedSize: null, messages: [] });
    expect(duct(3, [])).toMatchObject({ fillLimitPercent: null, fillOver: false, messages: [] });
  });

  it("suggests the next size that clears both checks, and Apply changes that conduit only", () => {
    const session = start("sch40-pvc-2");
    soil(session, { ambientEarthC: 20, concreteRho: "80", earthRho: "90" });
    const done = run(session);
    expect(done.ok).toBe(true);
    const check = done.conduitChecks!.find((item) => item.conduitId === "D1")!;
    expect(check.fillOver).toBe(true);
    expect(done.warnings.some((issue) => issue.code === "CONDUIT_FILL" && issue.message.includes("[N11]"))).toBe(true);
    // Worked independently from the cable diameter: every smaller size fails one check.
    const d = bankLayout(session.document!.raw, "B & <1>")!.conduits[0]!.cables[0]!.diameterM / M_PER_IN;
    const clears = CONDUIT_TYPES.filter((type) => type.material === "sch40-pvc" && type.odIn > 2.375).find((type) => {
      const inner = type.odIn - 2 * type.wallIn;
      return (3 * d * d) / inner ** 2 <= 0.4 && !(inner / d >= 2.8 && inner / d <= 3.2);
    })!;
    expect(check.suggestedSize!.typeId).toBe(clears.id);
    const other = JSON.stringify((bankOf(session).conduits as Raw[])[1]);
    const steps = session.undo.length;
    must(session, { command: "conduit.update", id: "D1", conduit: { typeId: check.suggestedSize!.typeId } });
    expect(session.undo.length).toBe(steps + 1);
    expect(JSON.stringify((bankOf(session).conduits as Raw[])[1])).toBe(other);
    expect(run(session).conduitChecks!.find((item) => item.conduitId === "D1")).toMatchObject({ fillOver: false, jamInBand: false });
  });

  it("says why there is no suggestion, and when the bigger size would touch a neighbor", () => {
    const session = start("rgs-1");
    const checks = () => ductChecks(bankLayout(session.document!.raw, "B & <1>")!);
    must(session, { command: "conduit.update", id: "D2", conduit: { x: "9.5" } });
    expect(checks()[0]!.suggestedSize!.touches.join(" ")).toMatch(/D1|D2/);
    must(session, { command: "conduit.update", id: "D1", conduit: { innerDiameter: "1", outerDiameter: "1.3" } });
    expect(checks()[0]).toMatchObject({ suggestedSize: null });
    expect(checks()[0]!.suggestedSizeReason).toMatch(/entered size/);
    must(session, { command: "conduit.update", id: "D1", conduit: { typeId: "rgs-6" } });
    for (const grounds of [9]) must(session, { command: "circuit.update", id: "C1", circuit: { sets: 6, grounds: [{ size: "500 kcmil", count: grounds, bare: false }] } });
    expect(checks()[0]).toMatchObject({ fillOver: true, suggestedSize: null });
    expect(checks()[0]!.suggestedSizeReason).toMatch(/No larger RGS size/);
  });
});

describe("drawing.export", () => {
  const svgOf = (session: Session) => executeCommand(session, { command: "drawing.export", format: "svg" }).drawing!;

  it("is at full size and labeled, with names escaped", () => {
    const { svg, widthIn, fileName } = svgOf(start());
    expect(fileName).toBe("B & -1-.svg");
    expect(svg).toContain("B &amp; &lt;1&gt; cross-section");
    const root = /width="([\d.]+)in" height="([\d.]+)in" viewBox="(\S+) (\S+) (\S+) (\S+)"/.exec(svg)!;
    expect(root[1]).toBe(root[5]);
    expect(root[2]).toBe(root[6]);
    expect(Number(root[1])).toBeCloseTo(widthIn, 3);
    expect(svg).toMatch(/id="concrete" x="0" y="0" width="30" height="24"/);
    expect(svg).toMatch(/cx="16" cy="8" r="2\.7815"/);
    expect(svg).toContain("D1 · C1");
    expect(svg).toContain("Alpha build.");
    expect(svg.match(/data-cable="phase"/g)).toHaveLength(3);
    expect(svg).not.toMatch(/NaN|undefined|Infinity/);
  });

  it("changes nothing, and refuses the heat map and formats it cannot make", () => {
    const session = start();
    const before = session.revisionId;
    svgOf(session);
    expect(session.revisionId).toBe(before);
    expect(refused(session, { command: "drawing.export", layers: ["heat-map"] })).toBe("HEAT_MAP");
    expect(refused(session, { command: "drawing.export", format: "dwg" })).toBe("FORMAT");
    expect(refused(session, { command: "drawing.export", scope: "sheet" })).toBe("SCOPE");
    must(session, { command: "bank.update", bank: { method: "iec-style" } });
    expect(executeCommand(session, { command: "drawing.export" })).toMatchObject({ ok: true, method: "iec-style", verified: false });
  });

  it("keeps the row spacing line clear of the cover written beside the concrete", () => {
    const layout = bankLayout(start().document!.raw, "B & <1>")!;
    const inch = M_PER_IN;
    const at = (xM: number, yM: number) => ({ ...layout.conduits[0]!, xM: xM * inch, yM: yM * inch, outerDiameterM: 5.563 * inch });
    const bank = { ...layout, envelope: { ...layout.envelope!, widthM: 46.8 * inch, heightM: 20.19 * inch }, conduits: [at(40.5405, 5.7), at(40.5405, 14.51)] };
    for (const units of ["us", "si"] as const) {
      const svg = bankSvg(bank, units)!.svg;
      const [x, , w] = /viewBox="([^"]+)"/.exec(svg)![1]!.split(" ").map(Number) as [number, number, number];
      const words = [...svg.matchAll(/<text x="([\d.]+)"[^>]*font-size="([\d.]+)"[^>]*>([\d.]+)<\/text>/g)].map((m) => ({ from: +m[1]!, to: +m[1]! + m[3]!.length * +m[2]! * 0.556, text: m[3] }));
      const cover = words.find((word) => word.text === (units === "us" ? "3.478" : "88.3"))!;
      const row = words.find((word) => word.text === (units === "us" ? "8.81" : "223.8"))!;
      expect(cover.from).toBeGreaterThan(46.8);
      expect(row.from - 46.8 * 0.03 * 0.3).toBeGreaterThan(cover.to);
      expect(row.to).toBeLessThan(x + w);
    }
  });

  it("draws a bank with no envelope, keeps an outside conduit on the page, and skips an empty bank", () => {
    const layout = bankLayout(start().document!.raw, "B & <1>")!;
    expect(bankSvg({ ...layout, envelope: null }, "si")!.svg).toContain("millimeters");
    const moved = bankSvg({ ...layout, conduits: layout.conduits.map((item) => ({ ...item, xM: -1 })) }, "us")!;
    expect(Number(/viewBox="(\S+)/.exec(moved.svg)![1])).toBeLessThan(-1 / M_PER_IN);
    expect(bankSvg({ ...layout, envelope: null, conduits: [] }, "us")).toBeNull();
  });
});
