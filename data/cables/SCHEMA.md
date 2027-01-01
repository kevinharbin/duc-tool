# DUC built-in cable library: data schema (draft for PR)

One JSON file per family in `data/` (`L1.json` … `M6.json`):

```json
{ "family": "M1", "title": "...", "reference_standards": "ICEA S-93-639; UL 1072",
  "schema": "see SCHEMA.md", "generated": "2026-11-24", "rows": [ ... ] }
```

Standards are cited by ID only. No standards text or tables (NEC Chapter 9, ICEA, UL, IEEE, IEC) are reproduced. NEC-based ampacity columns printed on the vendor sheets were deliberately **not** captured.

## Row fields

All values are copied as printed on the cited sheet. Nothing is interpolated, scaled or derived, with two exceptions. LV diameters over insulation that a sheet does not print are calculated and marked in `ins_od_source`. Prysmian, Encore and Stabiloy thicknesses printed in inches are stored in mil (inches × 1000, exact). Rows where this applies say so in `ins_thk_basis` or `notes`. A value differs from the printed one only when the vendor has corrected it in writing, or Kevin has directed that such a correction be applied to the same conductor on another sheet (or to a diameter that follows from it); such rows carry `cond_od_source` or `ins_od_source`. A field the sheet does not print is `null`, and its reason is in `nulls`.

| Field | Type / unit | Meaning |
|---|---|---|
| `id` | string | Stable id: `SW-<spec>-<size>[-<stock>]`, `PRY-<spec>-<catalog>`, `ENC-…`, `GEN-<fam>-<mat>-<cores>C-<size>` |
| `family` | L1–L8, M1, M2, M5–M8 | Core spec v1.0 section 4 family. L7, L8, M7, and M8 are the mm² sizes |
| `source_kind` | `vendor` | All built-in rows are vendor rows (three-vendor rule, see below) |
| `flags` | list of strings, optional | Machine-readable flags, e.g. `suspected_vendor_typo:cond_od_in` or `suspected_vendor_typo:rdc_25C_ohm_kft`. The value stays as printed. A row with this flag is not calculated and keeps the EXAMPLE DATA label |
| `data_warnings` | list of strings, optional | What a user should know about the values, in plain words. Shown when the cable is chosen, on its circuit and in the report |
| `rdc_source` | object, optional | Present only when Rdc is NOT from the row's own sheet. Two kinds: (1) cross-sheet vendor value (`kind: cross_sheet_vendor`, `cross_sheet: true`): vendor, spec, URL, page, table, revision, printed line, basis; (2) engineer value (`kind: engineer_value`, `vendor_data: false`): `source` (who, basis, date), `value_75C_ohm_kft`, `scaling`. Both kinds only by Kevin's decision |
| `cond_od_source` | object, optional | Present only when `cond_od_in` is NOT the value printed on the row's own sheet because the vendor corrected it in writing. Two kinds: (1) "vendor_correction", the vendor corrected this sheet's value in writing (`vendor_data: true`, `cross_sheet: false`); (2) "engineer_direction", a vendor's written correction for another sheet applied to this row by Kevin's direction (`vendor_data: false`, `cross_sheet: true`, plus `correction_spec_number`, `directed_by`, `directed_date`). Both carry vendor, spec, `printed_value_in` (as printed; `row_text` keeps the printed line), `corrected_value_in`, `source`, basis and layer-sum check. Only by Kevin's decision |
| `ins_od_source` | object, optional | Same structure as `cond_od_source`, with one more kind: "calculated" (`vendor_data: false`, `printed_value_in: null`), used on LV rows whose sheet prints a conductor diameter and an insulation thickness but no diameter over insulation. The value is conductor diameter + 2 x insulation thickness (Kevin Harbin, 2026-12-02, issue #84). It is not used on MV rows, where the conductor screen would be missed. Otherwise as `cond_od_source`, for `ins_od_in` (diameter over insulation): `printed_value_in` as printed, `corrected_value_in` as stored, plus source, basis and layer check. Only by Kevin's decision |
| `overall_od_source`, `shield_od_source`, `metal_weight_source` | object, optional | Present only when the printed `overall_od_in`, `shield_od_in` or `metal_weight_lb_kft` contradicts the rest of its sheet and is replaced by a value calculated from that sheet (kind "calculated", `vendor_data: false`), with the printed value, the calculated one and the sum. `row_text` keeps the printed line. Only by Kevin's decision |
| `vendor`, `product_line` | string | As printed (product line = sheet title) |
| `spec_number` | string | Vendor SPEC number (`SPEC 46302`), or null |
| `catalog_number` | string | Vendor stock/catalog number for the row; null when the sheet lists sizes only |
| `catalog_flags` | [string] | Sheet markers on the row (◊ stock item, ** tinned, ! no CSA, * non-stock) |
| `source_file` | path | PDF under `sheets/` |
| `source_url` | URL | Where the PDF was downloaded (2026-11-24) |
| `page` | int | 1-based PDF page of the table row |
| `revision_date`, `revision_id` | string | As printed (Southwire "UPDATED … REVISION x"; Prysmian month/year; Encore "Last Edit" date; Okonite sheet code such as R/25080207 in `revision_id`, as Okonite prints no date) |
| `row_text` | string | The table line as extracted by pdftotext, whitespace-normalised (audit trail). Ampacity columns printed on the line are not stored: the text stops before them, or, where they sit mid-row, they are replaced by ` [ampacity columns omitted] ` and each part is checked on the page separately |
| `voltage_rating` | string | As printed, e.g. `600/1000 V`, `5 kV 133% / 8 kV 100%` |
| `insulation_level_pct` | 100 / 133 / "133/100" / null | MV only |
| `cores` | int | Phase (circuit) conductors: 1, 3 or 4 |
| `cond_material` | `Cu` / `Al` / `Cu (tinned)` | |
| `cond_size` | string | `"4/0 AWG"`, `"500 kcmil"`, `"240 mm²"` |
| `cond_strands` | int / `"solid"` / null | Strand count as printed |
| `cond_stranding_desc` | string | Stranding class/description from the sheet's construction text |
| `cond_od_in` | in | Diameter over conductor |
| `ins_material` | string | e.g. `PVC`, `XLPE (XHHW-2)`, `EPR (NL-EPR)`, `TR-XLPE` |
| `ins_thk_mil` | mil | Insulation thickness |
| `ins_thk_basis` | string | `nominal (sheet table)`, `nominal (sheet construction text)`, `minimum average …`, `nominal (sheet table section header …)` (Okonite MV tables print the insulation once per section), `nominal (sheet table, value printed once for the … size group)` (the printed group line is quoted in `notes`) |
| `ins_od_in` | in | Diameter over insulation (nominal) |
| `ins_od_min_in`, `ins_od_max_in` | in | Prysmian MV sheets give the insulation diameter as a min/max range |
| `ins_shield_od_in` | in | Diameter over the extruded insulation shield (MV) |
| `shield_type` | string | `none`, `copper tape`, `concentric neutral …`, foil/braid, etc. |
| `shield_tape_thk_mil`, `shield_tape_overlap_pct` | mil, string | From the construction text |
| `shield_tape_width_in` | in, nullable | Shield tape width in inches. Null unless a vendor sheet prints it. Sourced only from a vendor sheet. |
| `cn_wire_count`, `cn_wire_awg` | int, string | Concentric neutral wires (M5) |
| `shield_od_in` | in | Diameter over the overall shield (VFD) |
| `drain` | string | Drain wire as printed (`1x16`) |
| `ground_count`, `ground_size`, `ground_insulated` | int, string, bool/null | Grounding conductors as printed (`GG` = green insulated) |
| `armor_type`, `armor_od_in` | string, in | MC armor (not a shield, per spec) |
| `jacket_material`, `jacket_thk_mil` | string, mil | `0` for unjacketed singles / bare MC |
| `overall_od_in` | in | Approximate/nominal cable OD |
| `weight_lb_kft`, `metal_weight_lb_kft`, `metal_weight_label` | lb/1000 ft | Net weight and conductor-metal weight; label says which metal |
| `shield_cu_weight_lb_kft` | lb/1000 ft | Copper (tape) weight on Al MV rows, where printed |
| `rdc_25C_ohm_kft` | Ω/1000 ft at 25 °C | Vendor DC resistance, verified against the PDF Table 2 line. Not converted to 20 °C. |
| `rdc_printed` | string, metric rows | The resistance as printed, with its temperature, such as `0.387 Ω/km at 20 °C`. `rdc_25C_ohm_kft` is that value at 25 °C per 1000 ft |
| `shield_tape_source` | object, metric rows | Present when the sheet names a copper tape and prints no thickness or overlap. Says which are used, and why |
| `jacket_thk_source` | object, metric rows | Present when the jacket thickness is from another sheet of the same vendor for the same construction: URL, page, and printed line |
| `temp_normal_C`, `temp_emerg_C`, `temp_sc_C` | °C | Only where the sheet states them; `temp_emerg_source` = `datasheet` when set |
| `nulls` | {field: reason} | Why each missing field is null |
| `notes` | [string] | Footnotes, anomalies and layer-sum check results |

### No generic rows (three-vendor rule, Kevin 2026-11-25)
"If those three vendors don't have a cable then for our purposes it doesn't exist. The user can add cables later." Built-in rows come only from Southwire, Prysmian (including Encore Wire and General Cable) or Okonite sheets. A combination none of them publishes is out of scope; users add it by CSV. Per family, the vendor with the most complete data set is the reference, and the others fill cells it does not list (see GAPS.md). A value not printed on the row's own sheet stays null with a reason; it is not taken from a standards table or computed unless Kevin decides otherwise (Kevin 2026-11-25: Al 8 AWG Rdc from Southwire SPEC 10015, recorded in `rdc_source`; Al 3 AWG Rdc is an engineer value set by Kevin, 0.403 ohm/kft at 75 C scaled to 25 C, marked not vendor data, GAPS.md).

## Mapping to the Core spec CSV columns (section 3)

`cond_od_in`→`cond_od_in`; `ins_thk_mil/1000`→`ins_thk_in`; `jacket_thk_mil/1000`→`jacket_thk_in`; `overall_od_in`→`overall_od_in`; `shield_tape_thk_mil/1000`→`shield_thk_in`; `voltage_rating`→`voltage_kV`; `insulation_level_pct`→`insulation_level_pct`; vendor/product/spec/catalog/page/revision → the citation columns. `rdc_20C_ohm_kft` is not stored: sheets give 25 °C, and correcting the temperature is the engine's job, not part of data entry.
