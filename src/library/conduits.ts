// SPDX-License-Identifier: GPL-3.0-only
/**
 * Built-in conduit types. Dimensions are the ones signed off in Core spec
 * v1.0.1 section 3, which names the manufacturer sources. Read-only.
 *
 * There is no built-in wall thermal resistivity for PVC: the spec gives no
 * number, so it is entered. Steel uses the engine's cited default.
 */

export type ConduitMaterial = "sch40-pvc" | "sch80-pvc" | "rgs";

export interface ConduitType {
  id: string;
  /** "project" for a row that belongs to one project file. */
  material: ConduitMaterial | "project";
  materialLabel: string;
  tradeSize: string;
  odIn: number;
  wallIn: number;
  metallic: boolean;
  magnetic: boolean;
  source: string;
}

export const CONDUIT_MATERIALS: { id: ConduitMaterial; label: string; metallic: boolean; magnetic: boolean }[] = [
  { id: "sch40-pvc", label: "Sch 40 PVC", metallic: false, magnetic: false },
  { id: "sch80-pvc", label: "Sch 80 PVC", metallic: false, magnetic: false },
  { id: "rgs", label: "RGS", metallic: true, magnetic: true },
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

const SOURCE: Record<ConduitMaterial, string> = {
  "sch40-pvc": "Core spec v1.0.1 section 3 (JM Eagle data sheets; NSF for 8 in)",
  "sch80-pvc": "Core spec v1.0.1 section 3 (JM Eagle data sheets; NSF for 8 in)",
  rgs: "Core spec v1.0.1 section 3 (Steel Tube Institute; ANSI C80.1)",
};

export const CONDUIT_TYPES: ConduitType[] = CONDUIT_MATERIALS.flatMap((material, column) =>
  SIZES.flatMap((row) => {
    const wallIn = row[2 + column] as number | null;
    if (wallIn == null) return [];
    return [{
      id: `${material.id}-${row[0].replace("/", "_")}`,
      material: material.id,
      materialLabel: material.label,
      tradeSize: row[0],
      odIn: row[1],
      wallIn,
      metallic: material.metallic,
      magnetic: material.magnetic,
      source: SOURCE[material.id],
    }];
  }),
);

export function findConduitType(id: string, types: readonly ConduitType[] = CONDUIT_TYPES): ConduitType | undefined {
  return types.find((type) => type.id === id);
}
