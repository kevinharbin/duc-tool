// SPDX-License-Identifier: GPL-3.0-only
/**
 * A small DXF writer: the AutoCAD 2007 text format, which is UTF-8 and has true
 * colours. It knows nothing of duct banks. Lengths are drawing units, y up.
 */

export interface DxfLayer {
  name: string;
  /** AutoCAD colour index. */
  colour: number;
}

export interface DxfFormat {
  /** 1 for inches, 4 for millimetres, as in $INSUNITS. */
  insUnits: 1 | 4;
  /** Decimals of a dimension. */
  decimals: number;
  /** Letter height of dimensions. */
  textHeight: number;
}

type Point = readonly [number, number];
type Pair = readonly [code: number, value: string | number];
export type Align = "left" | "middle" | "right";

/** Fixed notation, because some readers do not take an exponent. */
const real = (value: number) => {
  const text = value.toFixed(10).replace(/0+$/, "").replace(/\.$/, ".0");
  return text === "-0.0" ? "0.0" : text;
};
const point = (code: number, [x, y]: Point): Pair[] => [[code, real(x)], [code + 10, real(y)], [code + 20, "0.0"]];

/** One line of text. "%%" and "^" start codes in DXF, so they are written as the codes for themselves. */
export function dxfText(text: string): string {
  return text.replace(/\s+/g, " ").replace(/[\u0000-\u001f\u007f\ud800-\udfff\ufffe\uffff]/g, "").replace(/%{2,}/g, (run) => "%%%".repeat(run.length)).replace(/\^/g, "^ ");
}

/** A block name that AutoCAD takes, and that no earlier block has. It compares names without regard to case. */
export function blockName(wanted: string, taken: Set<string>): string {
  const plain = dxfText(wanted).replace(/[<>/\\":;?*|=,`]/g, "_").trim().slice(0, 200) || "BANK";
  let name = plain;
  for (let i = 2; taken.has(name.toLowerCase()); i++) name = `${plain}-${i}`;
  taken.add(name.toLowerCase());
  return name;
}

/** Width of a line of text, near enough to keep things apart. */
export const textWidth = (text: string, height: number) => text.length * height * 0.62;

interface Entity {
  type: string;
  layer: string;
  colour?: number | undefined;
  data: Pair[];
}
interface Dimension {
  layer: string;
  /** Letter height, which its dimension style is made for. */
  height: number;
  data: (block: string, style: string) => Pair[];
  drawn: Entity[];
}

/** One block: the entities of a drawing and how far they reach. */
export class DxfBlock {
  readonly items: (Entity | Dimension)[] = [];
  readonly min: [number, number] = [Infinity, Infinity];
  readonly max: [number, number] = [-Infinity, -Infinity];

  readonly name: string;
  readonly format: DxfFormat;

  constructor(name: string, format: DxfFormat) {
    this.name = name;
    this.format = format;
  }

  private reach(...points: Point[]) {
    for (const [x, y] of points) {
      this.min[0] = Math.min(this.min[0], x);
      this.min[1] = Math.min(this.min[1], y);
      this.max[0] = Math.max(this.max[0], x);
      this.max[1] = Math.max(this.max[1], y);
    }
  }

  line(layer: string, a: Point, b: Point) {
    this.reach(a, b);
    this.items.push(lineOf(layer, a, b));
  }

  circle(layer: string, [x, y]: Point, radius: number) {
    this.reach([x - radius, y - radius], [x + radius, y + radius]);
    this.items.push({ type: "CIRCLE", layer, data: [[100, "AcDbCircle"], ...point(10, [x, y]), [40, real(radius)]] });
  }

  rectangle(layer: string, [x0, y0]: Point, [x1, y1]: Point) {
    this.reach([x0, y0], [x1, y1]);
    const corners: Point[] = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
    this.items.push({ type: "LWPOLYLINE", layer, data: [[100, "AcDbPolyline"], [90, 4], [70, 1], [43, "0.0"], ...corners.flatMap(([x, y]): Pair[] => [[10, real(x)], [20, real(y)]])] });
  }

  /** A filled circle. `colour` is 0xRRGGBB. */
  disc(layer: string, [x, y]: Point, radius: number, colour: number) {
    this.reach([x - radius, y - radius], [x + radius, y + radius]);
    this.items.push({ type: "HATCH", layer, colour, data: [
      [100, "AcDbHatch"], ...point(10, [0, 0]), ...[[210, "0.0"], [220, "0.0"], [230, "1.0"]] as Pair[], [2, "SOLID"], [70, 1], [71, 0],
      [91, 1], [92, 1], [93, 1], [72, 2], [10, real(x)], [20, real(y)], [40, real(radius)], [50, "0.0"], [51, "360.0"], [73, 1], [97, 0],
      [75, 0], [76, 1], [98, 1], [10, real(x)], [20, real(y)],
    ] });
  }

  text(layer: string, at: Point, height: number, content: string, align: Align = "left") {
    const text = dxfText(content);
    if (!text.trim()) return;
    const wide = textWidth(text, height);
    const left = at[0] - (align === "left" ? 0 : align === "middle" ? wide / 2 : wide);
    this.reach([left, at[1]], [left + wide, at[1] + height]);
    this.items.push(textOf(layer, at, height, text, align, 0));
  }

  /**
   * A linear dimension between two points: across, or up when `vertical`.
   * `at` is the y (or the x) of the dimension line. `suffix` follows the
   * measured value. A value too long for its space goes past the end that
   * `past` names.
   */
  dimension(layer: string, a: Point, b: Point, vertical: boolean, at: number, suffix = "", past: "low" | "high" = "high") {
    const { textHeight: h, decimals } = this.format;
    const along = vertical ? 1 : 0;
    const low = Math.min(a[along], b[along]);
    const high = Math.max(a[along], b[along]);
    const place = (along: number, across: number): Point => (vertical ? [across, along] : [along, across]);
    const measured = `${Number((high - low).toFixed(decimals))}`;
    const wide = textWidth(measured + suffix, h);
    const fits = wide + h * 0.4 <= high - low;
    const centre = fits ? (low + high) / 2 : past === "high" ? high + h * 0.6 + wide / 2 : low - h * 0.6 - wide / 2;
    // Above the line, which is to its left on one that runs up.
    const across = vertical ? at - h * 0.8 : at + h * 0.8;
    const from = fits || past === "high" ? low : centre - wide / 2;
    const to = fits || past === "low" ? high : centre + wide / 2;
    const drawn: Entity[] = [lineOf(layer, place(from, at), place(to, at))];
    for (const p of [a, b]) {
      const side = Math.sign(at - p[1 - along]!);
      if (side !== 0) drawn.push(lineOf(layer, place(p[along], p[1 - along]! + side * Math.min(h * 0.4, Math.abs(at - p[1 - along]!))), place(p[along], at + side * h * 0.5)));
      const tick = h * 0.35;
      const [x, y] = place(p[along], at);
      drawn.push(lineOf(layer, [x - tick, y - tick], [x + tick, y + tick]));
    }
    drawn.push(textOf(layer, place(centre, across), h, measured + dxfText(suffix), "centre", vertical ? 90 : 0));
    this.reach(place(from, at), place(to, at), place(centre, across + (vertical ? -h : h)), a, b);
    this.items.push({ layer, drawn, height: h, data: (block, style) => [
      [100, "AcDbDimension"], [2, block], ...point(10, place(b[along], at)), ...point(11, place(centre, across)), [70, 32 + (fits ? 0 : 128)], [71, 5], [42, real(high - low)],
      [1, suffix ? `<>${dxfText(suffix)}` : ""], [3, style], [100, "AcDbAlignedDimension"], ...point(13, a), ...point(14, b), [50, vertical ? "90.0" : "0.0"], [100, "AcDbRotatedDimension"],
    ] });
  }
}

function lineOf(layer: string, a: Point, b: Point): Entity {
  return { type: "LINE", layer, data: [[100, "AcDbLine"], ...point(10, a), ...point(11, b)] };
}

function textOf(layer: string, at: Point, height: number, text: string, align: Align | "centre", rotation: number): Entity {
  const across = { left: 0, middle: 1, centre: 1, right: 2 }[align];
  return { type: "TEXT", layer, data: [
    [100, "AcDbText"], ...point(10, at), [40, real(height)], [1, text], [50, real(rotation)], [7, "STANDARD"], [72, across],
    ...(align === "left" ? [] : point(11, at)), [100, "AcDbText"], [73, align === "centre" ? 2 : 0],
  ] };
}

/** The file. Each block is inserted once, at full size. */
export function dxfFile(blocks: readonly { block: DxfBlock; at: Point }[], layers: readonly DxfLayer[], format: DxfFormat): string {
  let last = 0x1f;
  const handle = () => (++last).toString(16).toUpperCase();
  const out: Pair[] = [];
  const put = (...pairs: Pair[]) => out.push(...pairs);
  const section = (name: string, body: () => void) => {
    put([0, "SECTION"], [2, name]);
    body();
    put([0, "ENDSEC"]);
  };
  const h = format.textHeight;
  const min: Point = [Math.min(...blocks.map(({ block, at }) => at[0] + block.min[0])), Math.min(...blocks.map(({ block, at }) => at[1] + block.min[1]))];
  const max: Point = [Math.max(...blocks.map(({ block, at }) => at[0] + block.max[0])), Math.max(...blocks.map(({ block, at }) => at[1] + block.max[1]))];

  // ---- block records come first, because everything in a block names its record as owner
  interface Definition { name: string; record: string; anonymous: boolean; items: readonly (Entity | Dimension)[] }
  const definitions: Definition[] = [];
  const names = new Map<Dimension, string>();
  const define = (name: string, items: readonly (Entity | Dimension)[] = [], anonymous = false) => {
    const made = { name, record: handle(), anonymous, items };
    definitions.push(made);
    return made;
  };
  const model = define("*Model_Space");
  define("*Paper_Space");
  for (const { block } of blocks) {
    for (const item of block.items) {
      if (!("drawn" in item)) continue;
      const name = `*D${names.size + 1}`;
      names.set(item, name);
      define(name, item.drawn, true);
    }
    define(block.name, block.items);
  }
  // Drawings of different sizes have letters of different sizes, so each size has its own dimension style.
  const heights = [...new Set([format.textHeight, ...[...names.keys()].map((item) => item.height)])];
  const styleOf = (height: number) => (heights.indexOf(height) === 0 ? "DUC" : `DUC-${heights.indexOf(height) + 1}`);
  const entity = (owner: string, item: Entity | Dimension): Pair[] => [
    [0, "drawn" in item ? "DIMENSION" : item.type], [5, handle()], [330, owner], [100, "AcDbEntity"], [8, item.layer],
    ...("colour" in item && item.colour != null ? [[420, item.colour] as const] : []), ...("drawn" in item ? item.data(names.get(item)!, styleOf(item.height)) : item.data),
  ];

  const tables: Pair[] = [];
  const table = (name: string, rows: ((owner: string) => Pair[])[]) => {
    const owner = handle();
    tables.push([0, "TABLE"], [2, name], [5, owner], [330, "0"], [100, "AcDbSymbolTable"], [70, rows.length], ...(name === "DIMSTYLE" ? [[100, "AcDbDimStyleTable"] as const] : []));
    for (const row of rows) tables.push(...row(owner));
    tables.push([0, "ENDTAB"]);
  };
  const record = (type: string, kind: string, name: string, more: Pair[] = [], id = handle()) => (owner: string): Pair[] => [
    [0, type], [type === "DIMSTYLE" ? 105 : 5, id], [330, owner], [100, "AcDbSymbolTableRecord"], [100, kind], [2, name], ...(type === "BLOCK_RECORD" ? [] : [[70, 0] as const]), ...more,
  ];
  const height = Math.max(max[1] - min[1], (max[0] - min[0]) / 1.6) * 1.05;
  table("VPORT", [record("VPORT", "AcDbViewportTableRecord", "*Active", [
    [10, "0.0"], [20, "0.0"], [11, "1.0"], [21, "1.0"], [12, real((min[0] + max[0]) / 2)], [22, real((min[1] + max[1]) / 2)], [13, "0.0"], [23, "0.0"], [14, "1.0"], [24, "1.0"], [15, "1.0"], [25, "1.0"],
    [16, "0.0"], [26, "0.0"], [36, "1.0"], [17, "0.0"], [27, "0.0"], [37, "0.0"], [40, real(height)], [41, "1.6"], [42, "50.0"], [43, "0.0"], [44, "0.0"], [50, "0.0"], [51, "0.0"],
  ])]);
  table("LTYPE", ["ByBlock", "ByLayer", "Continuous"].map((name) => record("LTYPE", "AcDbLinetypeTableRecord", name, [[3, ""], [72, 65], [73, 0], [40, "0.0"]])));
  table("LAYER", [{ name: "0", colour: 7 }, ...layers].map(({ name, colour }) => record("LAYER", "AcDbLayerTableRecord", name, [[62, colour], [6, "Continuous"], [370, -3], [390, "0"]])));
  const style = handle();
  table("STYLE", [record("STYLE", "AcDbTextStyleTableRecord", "STANDARD", [[40, "0.0"], [41, "1.0"], [50, "0.0"], [71, 0], [42, real(h)], [3, "arial.ttf"], [4, ""]], style)]);
  table("VIEW", []);
  table("UCS", []);
  table("APPID", [record("APPID", "AcDbRegAppTableRecord", "ACAD")]);
  table("DIMSTYLE", heights.map((h) => record("DIMSTYLE", "AcDbDimStyleTableRecord", styleOf(h), [
    [40, "1.0"], [41, real(h * 0.5)], [42, real(h * 0.4)], [43, real(h * 2.6)], [44, real(h * 0.5)], [73, 0], [74, 0], [77, 1], [78, 8], [140, real(h)], [142, real(h * 0.5)], [144, "1.0"], [147, real(h * 0.3)],
    [172, 1], [271, format.decimals], [278, 46], [340, style],
  ])));
  table("BLOCK_RECORD", definitions.map((item) => record("BLOCK_RECORD", "AcDbBlockTableRecord", item.name, [[340, "0"], [70, format.insUnits], [280, 1], [281, 0]], item.record)));

  const body: Pair[] = [];
  for (const item of definitions) {
    body.push([0, "BLOCK"], [5, handle()], [330, item.record], [100, "AcDbEntity"], [8, "0"], [100, "AcDbBlockBegin"], [2, item.name], [70, item.anonymous ? 1 : 0], ...point(10, [0, 0]), [3, item.name], [1, ""]);
    for (const one of item.items) body.push(...entity(item.record, one));
    body.push([0, "ENDBLK"], [5, handle()], [330, item.record], [100, "AcDbEntity"], [8, "0"], [100, "AcDbBlockEnd"]);
  }
  const inserts = blocks.flatMap(({ block, at }) => entity(model.record, { type: "INSERT", layer: "0", data: [[100, "AcDbBlockReference"], [2, block.name], ...point(10, at)] }));
  const [root, group] = [handle(), handle()];

  section("HEADER", () => {
    const set = (name: string, ...pairs: Pair[]) => put([9, name], ...pairs);
    set("$ACADVER", [1, "AC1021"]);
    set("$DWGCODEPAGE", [3, "ANSI_1252"]);
    set("$INSBASE", ...point(10, [0, 0]));
    set("$EXTMIN", ...point(10, min));
    set("$EXTMAX", ...point(10, max));
    set("$TEXTSIZE", [40, real(h)]);
    set("$TEXTSTYLE", [7, "STANDARD"]);
    set("$CLAYER", [8, "0"]);
    set("$DIMSCALE", [40, "1.0"]);
    // Without this LibreCAD takes an inch drawing for millimetres and divides every dimension by 25.4.
    set("$DIMLFAC", [40, "1.0"]);
    set("$DIMASZ", [40, real(h * 0.5)]);
    set("$DIMEXO", [40, real(h * 0.4)]);
    set("$DIMEXE", [40, real(h * 0.5)]);
    set("$DIMTXT", [40, real(h)]);
    set("$DIMTSZ", [40, real(h * 0.5)]);
    set("$DIMGAP", [40, real(h * 0.3)]);
    set("$DIMTIH", [70, 0]);
    set("$DIMTOH", [70, 0]);
    set("$DIMTAD", [70, 1]);
    set("$DIMZIN", [70, 8]);
    set("$DIMDEC", [70, format.decimals]);
    set("$DIMSTYLE", [2, "DUC"]);
    set("$LUNITS", [70, 2]);
    set("$LUPREC", [70, 4]);
    set("$MEASUREMENT", [70, format.insUnits === 4 ? 1 : 0]);
    set("$INSUNITS", [70, format.insUnits]);
    set("$HANDSEED", [5, (last + 1).toString(16).toUpperCase()]);
  });
  section("CLASSES", () => {});
  section("TABLES", () => put(...tables));
  section("BLOCKS", () => put(...body));
  section("ENTITIES", () => put(...inserts));
  section("OBJECTS", () => {
    put([0, "DICTIONARY"], [5, root], [330, "0"], [100, "AcDbDictionary"], [281, 1], [3, "ACAD_GROUP"], [350, group]);
    put([0, "DICTIONARY"], [5, group], [330, root], [100, "AcDbDictionary"], [281, 1]);
  });
  put([0, "EOF"]);
  return out.map(([code, value]) => `${String(code).padStart(3)}\r\n${value}\r\n`).join("");
}
