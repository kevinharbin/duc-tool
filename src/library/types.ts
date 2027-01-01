// SPDX-License-Identifier: GPL-3.0-only
/**
 * Built-in cable row. Field names match data/cables/SCHEMA.md.
 * Standards are cited by name in the data files; this type copies none of their text.
 */

export interface CableSourceNote {
  vendor_data?: boolean;
  cross_sheet?: boolean;
  kind?: string;
}

export interface CableRow {
  id: string;
  family?: string;
  source_kind?: string;
  vendor?: string | null;
  product_line?: string | null;
  spec_number?: string | null;
  catalog_number?: string | null;
  page?: number | null;
  revision_date?: string | null;
  revision_id?: string | null;
  voltage_rating?: string | null;
  insulation_level_pct?: number | string | null;
  cores?: number | null;
  /** Metallic covering as printed. Used to choose the 3/C filler assembly. */
  shield_type?: string | null;
  /** Diameter over the insulation shield of one core, inches. Present on per-core tape shields. */
  ins_shield_od_in?: number | null;
  armor_type?: string | null;
  cond_material?: string | null;
  cond_size?: string | null;
  cond_strands?: number | string | null;
  cond_od_in?: number | null;
  ins_od_in?: number | null;
  ins_material?: string | null;
  ins_thk_mil?: number | null;
  jacket_thk_mil?: number | null;
  shield_tape_thk_mil?: number | null;
  shield_tape_overlap_pct?: string | number | null;
  cn_wire_awg?: string | number | null;
  cn_wire_count?: number | null;
  temp_emerg_C?: number | null;
  overall_od_in?: number | null;
  ground_count?: number | null;
  ground_size?: string | null;
  ground_insulated?: boolean | null;
  jacket_material?: string | null;
  rdc_25C_ohm_kft?: number | null;
  temp_normal_C?: number | null;
  flags?: string[];
  /** What the user should know about the values, in plain words. */
  data_warnings?: string[];
  source_url?: string | null;
  /** Page of a project row, which can be text. */
  page_text?: string | null;
  /** The entered text, on a row that came from the project and not from the built-in data. */
  vendorRow?: Record<string, string>;
  rdc_source?: CableSourceNote | null;
  cond_od_source?: CableSourceNote | null;
  ins_od_source?: CableSourceNote | null;
  /** Present when a printed value was replaced by one calculated from the same sheet. */
  overall_od_source?: CableSourceNote | null;
  shield_od_source?: CableSourceNote | null;
  metal_weight_source?: CableSourceNote | null;
  /** Present when the sheet names a tape and prints no size for it. */
  shield_tape_source?: CableSourceNote | null;
}

export type RowLabel = "vendor" | "EXAMPLE DATA" | "Generic";
