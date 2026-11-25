# Built-in cable library (vendor data)

Core spec v1.0 §4 families L1–L6, M1, M2, M5, M6. Tracked in #45 and #46.

- `L1.json` … `M6.json`: 686 rows (635 from PR #95 plus 51 fill rows added 2026-11-25 from Southwire, Prysmian/Encore and Okonite sheets). Every row cites vendor, product line, spec number, page, revision and URL. Values are copied as printed; missing values are null with a reason (`nulls`).
- `SCHEMA.md`: field definitions, including `flags` and `rdc_source`.
- `GAPS.md`: coverage under the three-vendor rule (Southwire, Prysmian incl. Encore Wire and General Cable, Okonite): fill sources, out-of-scope cells, primary vendor per family.
- `CHECKS.md`: spot checks and the full re-check against the vendor PDFs.
- `tools/checks.py`, `tools/fullcheck.py`: the check scripts. They need the vendor PDFs, which are **not** in the repository (vendor copyright), so they run only where those sheets are downloaded (`sheets/`).

Some Rdc values do not come from their own sheet; all were set by Kevin on 2026-11-25 and are recorded in `rdc_source`:
- Al 8 AWG (ENC-ALTHHN-8, ENC-ALUSE2-8): Southwire SPEC 10015 value, taken from another vendor sheet.
- Al 3 AWG (ENC-ALTHHN-3, ENC-ALXHHW-3, ENC-ALUSE2-3; multi-conductor ENC-ALTRAY-3-3/-4, ENC-ALMCPVC-3-3/-4): engineer value, **not vendor data** (Kevin Harbin, PE judgment, 0.403 ohm/kft at 75 C, scaled to 25 C).

Two conductor diameters differ from their sheets (`cond_od_source`): SW-10012-1000 stores 1.060 in instead of the printed 1.117 in after Southwire confirmed the typo in writing to Kevin Harbin on 2026-11-25; SW-10014-1000 stores 1.060 in by Kevin Harbin's direction (same date), applying that SPEC 10012 correction (not a vendor statement about SPEC 10014).

Not yet included: the 8 M2 Cu 3/C 25 kV 100% armored rows from Prysmian SPEC 7350 (held until the weight mismatch in #48 item 7 is resolved).
