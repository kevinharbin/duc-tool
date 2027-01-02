// SPDX-License-Identifier: GPL-3.0-only
/**
 * Standards module for NFPA 70-2026. Reference IDs, article numbers and
 * short rule parameters only. No NEC text and no tables.
 *
 * Core spec section 7.
 */

export const STANDARDS_MODULE = "nec2026";
export const STANDARDS_MODULE_VERSION = "2026.1";

/** The edition the references and checks here are from. */
export const NEC_EDITION = "NFPA 70-2026";

/** Editions in effect in at least one state, newest first: NFPA's NEC enforcement page, as of 2026-08-03. 2008 is left out (Kevin Harbin, 2027-01-02). */
export const NEC_EDITIONS = [NEC_EDITION, "NFPA 70-2023", "NFPA 70-2020", "NFPA 70-2017"] as const;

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
    item: "Thermal resistivity of soil and materials, load factor, and ambient earth temperature",
  },
  N11: {
    id: "N11",
    article: "Chapter 9, Table 1",
    item: "Conduit fill limits by conductor count",
  },
  N12: {
    id: "N12",
    article: "Chapter 9, Table 1, informational note",
    item: "Jam ratio band for three conductors",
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
  N30: {
    id: "N30",
    article: "310.10(G)",
    item: "Smallest conductor allowed in parallel",
  },
};

/** Fill limit in percent by number of cables in the conduit [N11]. Null when it is empty. */
export function fillLimitPercent(cableCount: number): number | null {
  if (cableCount < 1) return null;
  return cableCount === 1 ? 53 : cableCount === 2 ? 31 : 40;
}

/** Smallest conductor allowed in parallel [N30]. */
export const PARALLEL_MIN = { size: "1/0 AWG", kcmil: 105.6 } as const;

/** Jam ratio band for three equal cables, ends included [N12]. */
export const JAM_BAND = { low: 2.8, high: 3.2 } as const;
