# Built-in cable library (vendor data)

Core spec v1.0 §4 families L1–L6, M1, M2, M5, M6, and the metric families L7, L8, M7, M8 (mm² sizes, Kevin Harbin, 2027-01-01). Tracked in #45 and #46.

- `L7.json`, `L8.json`, `M7.json`, `M8.json`: 243 rows from Prysmian catalogs to IEC 60502, built and checked by `tools/metric.py`.
- `L1.json` … `M6.json`: 722 rows (635 from PR #95, plus 51 fill rows added 2026-11-25, 8 added 2026-12-23 and 28 added 2026-12-24, from Southwire, Prysmian/Encore and Okonite sheets). Every row cites vendor, product line, spec number, page, revision and URL. Values are copied as printed; missing values are null with a reason (`nulls`).
- `SCHEMA.md`: field definitions, including `flags` and `rdc_source`.
- `GAPS.md`: coverage under the three-vendor rule (Southwire, Prysmian incl. Encore Wire and General Cable, Okonite): fill sources, out-of-scope cells, primary vendor per family.
- `CORRECTIONS.md`: every printed value the tool does not use, what replaced it, why, and whether the vendor confirmed it.
- `CHECKS.md`: spot checks and the full re-check against the vendor PDFs.
- `checks/verified.json`: the rows whose values match their vendor sheet, with the date of the check and a fingerprint of the values. The tool labels every other row EXAMPLE DATA. A row changed after the check loses its place until `tools/fullcheck.py --write <date>` is run again.
- `tools/checks.py`, `tools/fullcheck.py`: the check scripts. They need the vendor PDFs, which are **not** in the repository (vendor copyright), so they run only where those sheets are downloaded (`sheets/`).

Some Rdc values do not come from their own sheet; all were set by Kevin on 2026-11-25 and are recorded in `rdc_source`:
- Al 8 AWG (ENC-ALTHHN-8, ENC-ALUSE2-8): Southwire SPEC 10015 value, taken from another vendor sheet.
- Al 3 AWG (ENC-ALTHHN-3, ENC-ALXHHW-3, ENC-ALUSE2-3; multi-conductor ENC-ALTRAY-3-3/-4, ENC-ALMCPVC-3-3/-4): engineer value, **not vendor data** (Kevin Harbin, PE judgment, 0.403 ohm/kft at 75 C, scaled to 25 C).

Some diameters differ from their sheets; each such row records why in `cond_od_source` or `ins_od_source`. SW-10012-1000 stores conductor 1.060 in, which Southwire confirmed in writing to Kevin Harbin on 2026-11-25 and its sheet has printed since; it needs no `cond_od_source`. By Kevin Harbin's direction, the same 1.060 in is applied to SW-10014-1000 (2026-11-25), to SW-46110-1000-560180 and SW-46311-1000-560124 (2026-11-29), to SW-45264-1000-TBA and SW-60345-1000-677592 (2026-12-01), and to SW-45008-1000-TBA, SW-46509-1000-TBA, SW-46510-1000-TBA and SW-46514-1000-TBA (2026-12-23), and to SW-46709-1000-597784 and SW-46710-1000-597787 (2026-12-24), and SW-10014-1000's diameter over insulation is set to 1.220 in (2026-11-29). These directed values are not vendor statements about those sheets.

By Kevin Harbin's decision of 2026-12-23, four values that contradict the rest of their sheet are replaced and the printed ones kept beside them: SW-45451-14-580672 takes its DC resistance from Southwire SPEC 10003 (`rdc_source`), and SW-10020-700's overall diameter, SW-45451-1-677367's diameter over shield and SW-10010-8's copper weight are calculated (`overall_od_source`, `shield_od_source`, `metal_weight_source`; **not vendor data**).

On LV rows whose sheet prints no diameter over insulation, `ins_od_in` is calculated as conductor diameter + 2 x insulation thickness (Kevin Harbin, 2026-12-02, #84) and `ins_od_source.kind` is `calculated`; it is **not vendor data**. The same sum matches the printed value on all 18 L2 rows that print one. Rows with no conductor diameter stay null.

Metric rows: millimeters are stored as inches (mm / 25.4) and Ω/km at the printed temperature as Ω/1000 ft at 25 °C; `row_text` and `rdc_printed` keep the printed values. Three things are not printed on the sheet of the row:
- M7 and M8: the copper tape. 0.127 mm (5 mil) lapped 25% is used (`shield_tape_source`, **not vendor data** for these sheets).
- L8 copper: the jacket thickness is from another Prysmian catalog, for the same construction (`jacket_thk_source`).
- L7 and L8 aluminum: the sheet prints resistance at 90 °C and 50 Hz, which is taken as DC resistance at 90 °C. It agrees within 0.2% with the DC values Prysmian prints for the same sizes in M7, except 500 mm² (below).

Three-conductor aluminum at 0.6/1 kV stops at 50 mm², because larger ones have sector conductors. `PRY-N2XSY-18_30-1x500` prints 0.0356 Ω/km against 0.0366 on every other 500 mm² cable, so it is flagged and not calculated. `PRY-RETENAX-AL-1x500` is held back too: its resistance is 2.7% under the one in M7.

The 8 M2 Cu 3/C 25 kV 100% rows (Prysmian SPEC 7350) are armored, and five of them have no copper weight because the printed values are disputed (#48 item 7). The sheet gives no DC resistance, so they cannot be calculated from the library.
