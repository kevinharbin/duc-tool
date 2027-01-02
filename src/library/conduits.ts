// SPDX-License-Identifier: GPL-3.0-only
/**
 * Built-in conduit types. Dimensions are the ones signed off in Core spec
 * v1.0.1 section 3, which names the manufacturer sources. The others are from
 * the makers' sheets, with the least wall the sheet gives. Read-only.
 *
 * A wall thermal resistivity left blank uses the built-in value of the
 * material: the ones below, and for steel the engine's cited default.
 */

import type { SizeSet } from "./size-set.ts";

/**
 * What a built-in conduit wall is made of, K·m/W. One value for every wall
 * thickness: it is a property of the material, and the thickness is counted apart.
 */
const WALLS = {
  pvc: { rho: 6.5, annexB: true, line: "PVC conduits with no wall thermal resistivity entered use 6.5 K·m/W (650 °C·cm/W). Annex B, thermal resistivity of PVC [N4]." },
  hdpe: { rho: 4.5, annexB: true, line: "HDPE conduits with no wall thermal resistivity entered use 4.5 K·m/W (450 °C·cm/W). Annex B, thermal resistivity of polyethylene [N4]." },
  fiberglass: { rho: 3.47, annexB: false, line: "Fiberglass conduits with no wall thermal resistivity entered use 3.47 K·m/W (347 °C·cm/W), from the test data in the Atkore FRE below ground conduit catalog." },
} as const;

/** Said once for a bank, however many conduits use the value. */
export const PVC_WALL_LINE = WALLS.pvc.line;

const inches = (mm: number) => Number((mm / 25.4).toFixed(5));

export type ConduitMaterial =
  | "sch40-pvc" | "sch80-pvc" | "rgs"
  | "eb20-pvc" | "eb35-pvc" | "db60-pvc" | "db100-pvc" | "db120-pvc"
  | "hdpe-sch40" | "hdpe-sdr11" | "hdpe-sdr13_5"
  | "fiberglass-tw" | "fiberglass-sw"
  | "n750-pvc";

export interface ConduitType {
  id: string;
  /** "project" for a row that belongs to one project file. */
  material: ConduitMaterial | "project";
  materialLabel: string;
  /** In inches, or the outside diameter in mm for the metric set. */
  tradeSize: string;
  odIn: number;
  wallIn: number;
  metallic: boolean;
  magnetic: boolean;
  source: string;
}

interface MaterialRow {
  id: ConduitMaterial;
  label: string;
  metallic: boolean;
  magnetic: boolean;
  set: SizeSet;
  wall: keyof typeof WALLS | null;
  /** Made to be encased in concrete, not for direct burial. */
  encasedOnly?: true;
}
const plastic = (id: ConduitMaterial, label: string, wall: keyof typeof WALLS, set: SizeSet = "us"): MaterialRow => ({ id, label, metallic: false, magnetic: false, set, wall });

/** In the order of the lists. */
export const CONDUIT_MATERIALS: MaterialRow[] = [
  plastic("sch40-pvc", "Sch 40 PVC", "pvc"),
  plastic("sch80-pvc", "Sch 80 PVC", "pvc"),
  { id: "rgs", label: "RGS", metallic: true, magnetic: true, set: "us", wall: null },
  { ...plastic("eb20-pvc", "EB-20 PVC", "pvc"), encasedOnly: true },
  { ...plastic("eb35-pvc", "EB-35 PVC", "pvc"), encasedOnly: true },
  plastic("db60-pvc", "DB-60 PVC", "pvc"),
  plastic("db100-pvc", "DB-100 PVC", "pvc"),
  plastic("db120-pvc", "DB-120 PVC", "pvc"),
  plastic("hdpe-sch40", "HDPE Sch 40", "hdpe"),
  plastic("hdpe-sdr11", "HDPE SDR 11", "hdpe"),
  plastic("hdpe-sdr13_5", "HDPE SDR 13.5", "hdpe"),
  { ...plastic("fiberglass-tw", "Fiberglass thin wall", "fiberglass"), encasedOnly: true },
  plastic("fiberglass-sw", "Fiberglass standard wall", "fiberglass"),
  plastic("n750-pvc", "N-750 PVC", "pvc", "metric"),
];

/** Trade size, OD, then wall for Sch 40, Sch 80 and RGS, inches. RGS stops at 6 in. */
const SIZES: [string, number, number, number, number | null][] = [
  ["3/4", 1.05, 0.113, 0.154, 0.107],
  ["1", 1.315, 0.133, 0.179, 0.126],
  ["1-1/4", 1.66, 0.14, 0.191, 0.133],
  ["1-1/2", 1.9, 0.145, 0.2, 0.138],
  ["2", 2.375, 0.154, 0.218, 0.146],
  ["2-1/2", 2.875, 0.203, 0.276, 0.193],
  ["3", 3.5, 0.216, 0.3, 0.205],
  ["3-1/2", 4, 0.226, 0.318, 0.215],
  ["4", 4.5, 0.237, 0.337, 0.225],
  ["5", 5.563, 0.258, 0.375, 0.245],
  ["6", 6.625, 0.28, 0.432, 0.266],
  ["8", 8.625, 0.322, 0.5, null],
];

/**
 * Solid PVC conduit for use underground, 750 N, IEC 61386-24. Nominal size, mean
 * outside diameter, and least wall, mm, from the Hoffens N-750 sheet.
 */
const METRIC_SIZES: [string, number, number][] = [
  ["25", 25.1, 1.4],
  ["32", 32.1, 1.8],
  ["40", 40.1, 2],
  ["50", 50.1, 2.4],
  ["63", 63.2, 3],
  ["75", 75.2, 3.6],
  ["90", 90.2, 4.3],
  ["110", 110.2, 4.4],
  ["125", 125.2, 4.8],
  ["140", 140.2, 5.4],
  ["160", 160.3, 6.2],
];

/**
 * Least wall by trade size, inches, for the types with the outside diameters of
 * SIZES. SDR walls are the diameter over the ratio. Two printed values are
 * misprints and are not used: see data/cables/CORRECTIONS.md.
 */
const WALLS_BY_SIZE: Partial<Record<ConduitMaterial, Record<string, number>>> = {
  "eb20-pvc": { "2": 0.06, "3": 0.061, "4": 0.082, "5": 0.103, "6": 0.125 },
  "eb35-pvc": { "2": 0.06, "3": 0.076, "4": 0.1, "5": 0.126, "6": 0.152 },
  "db60-pvc": { "2": 0.06, "3": 0.092, "4": 0.121, "5": 0.152, "6": 0.182 },
  "db100-pvc": { "3": 0.112, "4": 0.145, "5": 0.179, "6": 0.213 },
  "db120-pvc": { "1": 0.06, "1-1/2": 0.06, "2": 0.077, "3": 0.118, "4": 0.154, "5": 0.191, "6": 0.227 },
  "hdpe-sch40": { "3/4": 0.113, "1": 0.133, "1-1/4": 0.14, "1-1/2": 0.145, "2": 0.154, "2-1/2": 0.203, "3": 0.216, "4": 0.237 },
  "hdpe-sdr11": { "3/4": 0.095, "1": 0.12, "1-1/4": 0.151, "1-1/2": 0.173, "2": 0.216, "2-1/2": 0.261, "3": 0.318, "4": 0.409 },
  "hdpe-sdr13_5": { "3/4": 0.078, "1": 0.097, "1-1/4": 0.123, "1-1/2": 0.141, "2": 0.176, "2-1/2": 0.213, "3": 0.259, "4": 0.333 },
  "fiberglass-sw": { "3/4": 0.066, "1": 0.066, "1-1/4": 0.066, "1-1/2": 0.066, "2": 0.07, "3": 0.07, "4": 0.07, "5": 0.095, "6": 0.11 },
};

/** Trade size, outside diameter, and wall, inches, where the diameter is the type's own. */
const OWN_SIZES: Partial<Record<ConduitMaterial, [string, number, number][]>> = {
  "fiberglass-tw": [["4", 4.47, 0.055], ["5", 5.513, 0.07], ["6", 6.575, 0.085]],
  "fiberglass-sw": [["2-1/2", 2.89, 0.07]],
};

/** No trade size is larger, in inches, and the metric sizes start at 16 mm. */
const MAX_TRADE_IN = 12;

const CANTEX = "CANTEX EB and DB Conduit sell sheet";
const HERITAGE = "Heritage Plastics (Atkore) PVC Utility Duct sheet";
const FRE = "Atkore FRE Below Ground Conduit catalog, IPS series";
const SOURCE: Record<ConduitMaterial, string> = {
  "sch40-pvc": "Core spec v1.0.1 section 3 (JM Eagle data sheets; NSF for 8 in)",
  "sch80-pvc": "Core spec v1.0.1 section 3 (JM Eagle data sheets; NSF for 8 in)",
  rgs: "Core spec v1.0.1 section 3 (Steel Tube Institute; ANSI C80.1)",
  "eb20-pvc": CANTEX,
  "eb35-pvc": `${CANTEX}; 2 and 3 in from the ${HERITAGE}`,
  "db60-pvc": CANTEX,
  "db100-pvc": CANTEX,
  "db120-pvc": `${CANTEX}; 1-1/2 in from the ${HERITAGE}`,
  "hdpe-sch40": "Southwire SPEC 87005",
  "hdpe-sdr11": "Southwire SPEC 87003",
  "hdpe-sdr13_5": "Southwire SPEC 87001",
  "fiberglass-tw": FRE,
  "fiberglass-sw": FRE,
  "n750-pvc": "Hoffens PVC Conduit Subterráneo Schedule N-750 data sheet (IEC 61386-24)",
};

/** Size, outside diameter, and wall of every size of a material, in inches. */
function sizesOf(id: ConduitMaterial): (readonly [string, number, number | null])[] {
  if (id === "n750-pvc") return METRIC_SIZES.map(([size, od, wall]) => [size, inches(od), inches(wall)]);
  const first = (["sch40-pvc", "sch80-pvc", "rgs"] as ConduitMaterial[]).indexOf(id);
  if (first >= 0) return SIZES.map((row) => [row[0], row[1], row[2 + first] as number | null]);
  const walls = WALLS_BY_SIZE[id] ?? {};
  return SIZES.flatMap((row) => OWN_SIZES[id]?.filter((own) => own[0] === row[0]) ?? []).concat(SIZES.flatMap((row) => (walls[row[0]] ? [[row[0], row[1], walls[row[0]]!] as [string, number, number]] : []))).sort((a, b) => a[1] - b[1]);
}

export const CONDUIT_TYPES: ConduitType[] = CONDUIT_MATERIALS.flatMap((material) =>
  sizesOf(material.id).flatMap(([size, odIn, wallIn]) => {
    if (wallIn == null) return [];
    return [{
      id: `${material.id}-${size.replace("/", "_")}`,
      material: material.id,
      materialLabel: material.label,
      tradeSize: size,
      odIn,
      wallIn,
      metallic: material.metallic,
      magnetic: material.magnetic,
      source: SOURCE[material.id],
    }];
  }),
);

function materialOf(typeId: unknown): MaterialRow | undefined {
  const id = typeof typeId === "string" ? findConduitType(typeId)?.material : null;
  return id == null ? undefined : CONDUIT_MATERIALS.find((item) => item.id === id);
}

/** What a conduit of this built-in type uses when no wall resistivity is entered, K·m/W. Null for steel and for every other conduit. */
export function builtInWall(typeId: unknown): (typeof WALLS)[keyof typeof WALLS] | null {
  const wall = materialOf(typeId)?.wall;
  return wall ? WALLS[wall] : null;
}

/** The same as the text of an entry box in project units. */
export function builtInWallText(typeId: unknown, units: "us" | "si"): string {
  const wall = builtInWall(typeId);
  return wall ? String(units === "us" ? Number((wall.rho * 100).toFixed(4)) : wall.rho) : "";
}

/** True for a type made only for concrete encasement, such as EB duct. */
export function encasedOnly(typeId: unknown): boolean {
  return materialOf(typeId)?.encasedOnly === true;
}

export function findConduitType(id: string, types: readonly ConduitType[] = CONDUIT_TYPES): ConduitType | undefined {
  return types.find((type) => type.id === id);
}

/** "6 in", or "160 mm" for a metric conduit. A project type can have its unit in its size. Without one, a number too large for inches is mm. */
export function sizeText(type: Pick<ConduitType, "material" | "tradeSize">): string {
  if (!type.tradeSize || /(in|mm)$/i.test(type.tradeSize)) return type.tradeSize;
  return `${type.tradeSize} ${CONDUIT_MATERIALS.find((item) => item.id === type.material)?.set === "metric" || Number(type.tradeSize) > MAX_TRADE_IN ? "mm" : "in"}`;
}
