// SPDX-License-Identifier: GPL-3.0-only
/**
 * Placeholder cable rows. EXAMPLE DATA — not a catalog and not a design.
 * The picker uses these only when a caller asks for the placeholder library.
 * The built-in module uses the vendor rows.
 */

import type { CableRow } from "./types.ts";

export const PLACEHOLDER_CABLES: CableRow[] = [
  {
    id: "EXAMPLE-L1-CU-12",
    family: "L1",
    source_kind: "example",
    exampleData: true,
    vendor: "EXAMPLE DATA",
    product_line: "placeholder",
    spec_number: null,
    voltage_rating: "600 V",
    insulation_level_pct: null,
    cond_material: "Cu",
    cores: 1,
    cond_size: "12 AWG",
    cond_strands: 7,
    cond_od_in: 0.1,
    overall_od_in: 0.2,
    rdc_25C_ohm_kft: 2,
    temp_normal_C: 90,
    jacket_material: "Nylon",
  },
  {
    id: "EXAMPLE-L1-CU-4_0",
    family: "L1",
    source_kind: "example",
    exampleData: true,
    vendor: "EXAMPLE DATA",
    product_line: "placeholder",
    spec_number: null,
    voltage_rating: "600 V",
    insulation_level_pct: null,
    cond_material: "Cu",
    cores: 1,
    cond_size: "4/0 AWG",
    cond_strands: 19,
    cond_od_in: 0.5,
    overall_od_in: 0.7,
    rdc_25C_ohm_kft: 0.05,
    temp_normal_C: 90,
    jacket_material: "Nylon",
  },
  {
    id: "EXAMPLE-L2-AL-1_0",
    family: "L2",
    source_kind: "example",
    exampleData: true,
    vendor: "EXAMPLE DATA",
    product_line: "placeholder",
    spec_number: null,
    voltage_rating: "600 V",
    insulation_level_pct: null,
    cond_material: "Al",
    cores: 1,
    cond_size: "1/0 AWG",
    cond_strands: 7,
    cond_od_in: 0.4,
    overall_od_in: 0.6,
    rdc_25C_ohm_kft: 0.2,
    temp_normal_C: 90,
    jacket_material: "none",
  },
];
