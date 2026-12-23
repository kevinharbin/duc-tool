// SPDX-License-Identifier: GPL-3.0-only
/** Single-bank DXF, issue 40. The banks are made up: EXAMPLE DATA. */
import { describe, expect, it } from "vitest";
import "../src/commands/register-cables.ts";
import { createSession, executeCommand, type CommandRequest, type Session } from "../src/commands/dispatch.ts";
import { blockName, dxfText } from "../src/drawing/dxf.ts";

function must(session: Session, request: CommandRequest) {
  const done = executeCommand(session, request);
  expect(done.ok || (done.changes?.length ?? 0) > 0, `${request.command}: ${done.errors.map((e) => e.message).join("; ")}`).toBe(true);
  return done;
}
/** Concrete 24 x 14 in, 36 in deep, with conduits at 7 and 17 in. */
function start(solveMode = "B", units: "us" | "si" = "us"): Session {
  const session = createSession({ now: () => "2026-12-23T10:00:00.000Z" });
  must(session, { command: "project.create", units });
  must(session, { command: "project.update", project: { name: "Plant 50%% ^A", number: "P-7" } });
  must(session, { command: "bank.create", name: "DB/1", envelope: { width: "24 in", height: "14 in", topDepth: "36 in" } });
  must(session, { command: "soil.set", soil: { earthRho: "90 Ccm/W", concreteRho: "80 Ccm/W", ambientEarthC: 20 } });
  for (const [i, x] of ["7 in", "17 in"].entries()) {
    must(session, { command: "conduit.add", conduit: { typeId: "sch40-pvc-4", x, y: "7 in", wallRho: "480 Ccm/W", comment: i ? "" : "Spare\nfor \"later\"" } });
    must(session, { command: "circuit.add", conduitId: `D${i + 1}`, cableRow: { id: "SW-10000-500", insulationRho: "350 Ccm/W" } });
    must(session, { command: "load.set", id: `C${i + 1}`, circuit: { currentA: 200 + 100 * i } });
  }
  must(session, { command: "circuit.update", id: "C2", circuit: { comment: "Feeder Ω" } });
  must(session, { command: "bank.update", bank: { solveMode } });
  return session;
}
const save = (session: Session, layers: string[] = []) => must(session, { command: "drawing.export", format: "dxf", layers });

interface Item { type: string; block: string; layer: string; codes: [number, string][]; num: (code: number, nth?: number) => number; str: (code: number) => string | undefined }
/** Every entity in the blocks and in model space, with the header variables. */
function read(text: string) {
  const lines = text.split("\r\n");
  const pairs: [number, string][] = [];
  for (let i = 0; i + 1 < lines.length; i += 2) pairs.push([Number(lines[i]), lines[i + 1]!]);
  const header: Record<string, string> = {};
  const items: Item[] = [];
  let section = "";
  let block = "";
  pairs.forEach(([code, value], i) => {
    if (code === 0 && value === "SECTION") section = pairs[i + 1]![1];
    if (code === 9 && section === "HEADER") header[value] = pairs[i + 1]![1];
    if (code !== 0) return;
    const end = pairs.findIndex((pair, k) => k > i && pair[0] === 0);
    const codes = pairs.slice(i + 1, end < 0 ? undefined : end);
    const str = (wanted: number) => codes.find((pair) => pair[0] === wanted)?.[1];
    if (value === "BLOCK") block = str(2)!;
    items.push({ type: value, block: section === "BLOCKS" ? block : section, layer: str(8) ?? "", codes, str, num: (wanted, nth = 0) => Number(codes.filter((pair) => pair[0] === wanted)[nth]?.[1]) });
  });
  const of = (name: string, type: string, layer?: string) => items.filter((item) => item.block === name && item.type === type && (!layer || item.layer === layer));
  return { pairs, header, items, of, layers: items.filter((item) => item.type === "LAYER").map((item) => item.str(2)) };
}
/** What a dimension measures, from its own two points. */
const measure = (item: Item) => (item.num(50) === 90 ? Math.abs(item.num(24) - item.num(23)) : Math.abs(item.num(14) - item.num(13)));

describe("the drawing", () => {
  it.each([["us", 1, 1], ["si", 25.4, 4]] as const)("is at 1:1 in %s units, with the matching header", (units, scale, code) => {
    const { dxf } = save(start("B", units));
    const file = read(dxf!.text);
    expect(file.header).toMatchObject({ $ACADVER: "AC1021", $INSUNITS: String(code), $MEASUREMENT: units === "si" ? "1" : "0", $DIMLFAC: "1.0" });
    expect(dxf!.blocks).toEqual(["DB_1"]);
    const [concrete] = file.of("DB_1", "LWPOLYLINE", "ENVELOPE");
    expect(concrete!.num(10, 1)).toBeCloseTo(24 * scale, 8);
    expect(concrete!.num(20, 2)).toBeCloseTo(-14 * scale, 8);
    const circles = file.of("DB_1", "CIRCLE", "CONDUITS");
    expect(circles.map((item) => [item.num(10), item.num(20)])).toHaveLength(4);
    expect(circles[2]!.num(10)).toBeCloseTo(17 * scale, 8);
    expect(circles[2]!.num(20)).toBeCloseTo(-7 * scale, 8);
    expect(file.of("DB_1", "CIRCLE", "CABLES")).toHaveLength(6);
    const measured = file.of("DB_1", "DIMENSION").map((item) => {
      expect(measure(item)).toBeCloseTo(item.num(42), 8);
      return Number((measure(item) / scale).toFixed(4));
    });
    // Spacing, width, height, top depth, then the cover on the four faces.
    const cover = 7 - circles[0]!.num(40) / scale;
    expect(measured).toEqual([10, 24, 14, 36, cover, cover, cover, cover].map((item) => Number(item.toFixed(4))));
    const [grade] = file.of("DB_1", "LINE", "GRADE");
    expect(grade!.num(20)).toBeCloseTo(36 * scale, 8);
    expect(dxf!.text).not.toMatch(/NaN|Infinity|undefined|\de[+-]?\d/);
  });

  it("is a sound file: every handle once, every owner, block and layer there", () => {
    const { text } = save(start("C"), []).dxf!;
    const { pairs, items, header } = read(text);
    const handles = items.filter((item) => item.type !== "SECTION").flatMap((item) => (item.type === "DIMSTYLE" ? item.str(105) : item.str(5)) ?? []);
    expect(new Set(handles).size).toBe(handles.length);
    expect(Math.max(...handles.map((item) => parseInt(item, 16)))).toBeLessThan(parseInt(header.$HANDSEED!, 16));
    for (const [code, value] of pairs) if (code === 330 && value !== "0") expect(handles).toContain(value);
    const names = items.filter((item) => item.type === "BLOCK").map((item) => item.str(2));
    expect(items.filter((item) => item.type === "BLOCK_RECORD").map((item) => item.str(2))).toEqual(names);
    for (const item of items.filter((one) => ["DIMENSION", "INSERT"].includes(one.type))) expect(names).toContain(item.str(2));
    const layers = items.filter((item) => item.type === "LAYER").map((item) => item.str(2));
    for (const item of items) if (item.layer) expect(layers).toContain(item.layer);
  });

  it("puts the Reinforced variant in a block of its own, clear of the first, with its rebar and dimensions", () => {
    const session = start();
    must(session, { command: "bank.update", bank: { reinforced: {} } });
    const { dxf } = save(session);
    expect(dxf!.blocks).toEqual(["DB_1", "DB_1 REINFORCED"]);
    const file = read(dxf!.text);
    const inserts = file.items.filter((item) => item.type === "INSERT");
    expect(inserts.map((item) => item.str(2))).toEqual(dxf!.blocks);
    expect(inserts[1]!.num(10)).toBeGreaterThan(24);
    const rebar = file.of("DB_1 REINFORCED", "CIRCLE", "REBAR");
    expect(rebar.length).toBeGreaterThan(3);
    expect(rebar[0]!.num(40)).toBeCloseTo(0.3125, 8);
    const named = Object.fromEntries(file.of("DB_1 REINFORCED", "DIMENSION").filter((item) => item.str(1)).map((item) => [item.str(1), Number(measure(item).toFixed(6))]));
    expect(named).toEqual({ "<> cover": 3, "<> #5 bar": 0.625, "<> clear": 1.5 });
    expect(file.of("DB_1", "CIRCLE", "REBAR")).toHaveLength(0);
  });

  it("draws bare grounds and the warning tape where they are, on their own layers", () => {
    const session = start();
    must(session, { command: "document.set", path: "banks[0].warningTape", value: { shown: true, depth: "12 in" } });
    must(session, { command: "document.set", path: "banks[0].bareGrounds", value: [{ id: "G1", size: "4/0", material: "Cu", outerDiameter: "0.528 in", x: "12 in", y: "2 in" }] });
    const file = read(save(session).dxf!.text);
    expect(file.of("DB_1", "LINE", "WARNING-TAPE")[0]!.num(20)).toBeCloseTo(24, 8);
    const [ground] = file.of("DB_1", "CIRCLE", "BARE-GROUND");
    expect([ground!.num(10), ground!.num(20)]).toEqual([12, -2]);
  });

  it("carries the name, the method and the alpha notice, and an IEC-style label", () => {
    const session = start();
    const said = () => read(save(session).dxf!.text).items.filter((item) => item.type === "TEXT").map((item) => item.str(1)).join("\n");
    expect(said()).toContain("DB/1 cross-section, Plant 50%%%%%% ^ A");
    expect(said()).toContain("Method: Neher-McGrath");
    expect(said()).toContain("Alpha build.");
    must(session, { command: "bank.update", bank: { method: "iec-style" } });
    expect(said()).toContain("Method: IEC-style, unverified");
    expect(save(session)).toMatchObject({ method: "iec-style", verified: false });
    expect(executeCommand(session, { command: "drawing.export", format: "dxf", layers: ["results"] }).errors[0]!.code).toBe("NO_RESULTS");
  });
});

describe("optional layers", () => {
  const refused = (session: Session, layers: string[], format = "dxf") => executeCommand(session, { command: "drawing.export", format, layers }).errors[0]?.code;

  it("are off unless they are asked for", () => {
    const session = start("C");
    must(session, { command: "calc.run" });
    expect(save(session).dxf!.layers).toEqual(["GRADE", "TEXT", "ENVELOPE", "CONDUITS", "CABLES", "DIMENSIONS"]);
    expect(save(session, ["comments"]).dxf!.layers).toContain("COMMENTS");
  });

  it("writes the comments", () => {
    const file = read(save(start(), ["comments"]).dxf!.text);
    expect(file.of("DB_1", "TEXT", "COMMENTS").map((item) => item.str(1))).toEqual(["D1: Spare", "for \"later\"", "C2: Feeder Ω"]);
  });

  it("writes the results and the heat map of a current run only", () => {
    const session = start("C");
    expect(refused(session, ["results"])).toBe("NO_RESULTS");
    const { result } = must(session, { command: "calc.run" });
    const file = read(save(session, ["results", "heat-map"]).dxf!.text);
    const said = (layer: string) => file.of("DB_1", "TEXT", layer).map((item) => item.str(1)!);
    expect(said("RESULTS").slice(0, 2)).toEqual(["200.0 A load", "300.0 A load"]);
    expect(said("HEAT-MAP")[0]).toMatch(new RegExp(`^${result!.normal!.circuits[0]!.temperatureC!.toFixed(1)} °C`));
    expect(said("RESULTS").join(" ")).toMatch(/mode C .*EXAMPLE DATA/);
    expect(said("HEAT-MAP").join(" ")).toContain("EXAMPLE DATA");
    const fills = file.of("DB_1", "HATCH", "HEAT-MAP");
    expect(fills).toHaveLength(2);
    expect(fills[0]!.num(420)).toBeGreaterThan(fills[1]!.num(420));
    must(session, { command: "document.set", path: "banks[0].earthRho", value: "120 Ccm/W" });
    expect(refused(session, ["heat-map"])).toBe("RESULTS_STALE");
  });

  it("refuses the heat map of a mode B bank, a layer that is not there, and these layers in an SVG", () => {
    const session = start("B");
    must(session, { command: "calc.run" });
    expect(refused(session, ["heat-map"])).toBe("HEAT_MAP");
    expect(refused(session, ["results"])).toBeUndefined();
    expect(refused(session, ["cables2"])).toBe("LAYER");
    expect(refused(session, ["comments"], "svg")).toBe("LAYER");
  });

  it("changes nothing in the project", () => {
    const session = start();
    const before = session.revisionId;
    save(session, ["comments"]);
    expect(session.revisionId).toBe(before);
  });
});

it("writes text and block names that a CAD program takes", () => {
  expect(dxfText("a\nb\t100% 5%%c ^J")).toBe("a b 100% 5%%%%%%c ^ J");
  const taken = new Set<string>();
  expect(["DB:1", "db*1", "", "é Ω"].map((name) => blockName(name, taken))).toEqual(["DB_1", "db_1-2", "BANK", "é Ω"]);
});
