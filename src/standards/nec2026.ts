// SPDX-License-Identifier: GPL-3.0-only
/**
 * Standards module for NFPA 70-2026. Reference IDs, article numbers and
 * short rule parameters only. No NEC text and no tables.
 *
 * Core spec section 7.
 */

export const STANDARDS_MODULE = "nec2026";
export const STANDARDS_MODULE_VERSION = "2026.1";

export interface NecRef {
  id: string;
  article: string;
  item: string;
}

export const NEC: Record<string, NecRef> = {
  N1: {
    id: "N1",
    article: "310.14(B)",
    item: "Neher-McGrath steady-state ampacity under engineering supervision",
  },
  N4: {
    id: "N4",
    article: "Annex B, B.2",
    item: "Table-basis earth resistivity, load factor and ambient earth temperature",
  },
  N11: {
    id: "N11",
    article: "Chapter 9, Table 1",
    item: "Conduit fill limits by conductor count",
  },
  N17: {
    id: "N17",
    article: "Table 310.4(1); Article 315",
    item: "Insulation maximum temperatures",
  },
  N22: {
    id: "N22",
    article: "Annex B, B.8",
    item: "Shield circulating-current correction",
  },
  N24: {
    id: "N24",
    article: "Annex B, Table B.8",
    item: "Shield mutual reactance by geometry",
  },
  N29: {
    id: "N29",
    article: "300.20",
    item: "Circuit conductors grouped in a metal raceway",
  },
};

/** Short parameters cited by [N4]. Not a table. */
export const N4_EARTH_RHO_C_CM_PER_W = 90;
export const N4_AMBIENT_EARTH_C = 20;
export const N4_LOAD_FACTOR = 1;

/** Short parameters cited by [N11]. */
export const N11_FILL_LIMIT = { one: 0.53, two: 0.31, threeOrMore: 0.4 } as const;
