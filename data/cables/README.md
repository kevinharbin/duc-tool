# Built-in cable library (vendor data)

Core spec v1.0 §4 families L1–L6, M1, M2, M5, M6. Tracked in #45 and #46.

- `L1.json` … `M6.json`: 635 rows. Every row cites vendor, product line, spec number, page, revision and URL. Values are copied as printed; missing values are null with a reason (`nulls`).
- `SCHEMA.md`: field definitions, including `flags` and `rdc_source`.
- `GAPS.md`: coverage under the three-vendor rule (Southwire, Prysmian incl. Encore Wire and General Cable, Okonite): fill sources, out-of-scope cells, primary vendor per family.
- `CHECKS.md`: spot checks and the full re-check against the vendor PDFs.
- `tools/checks.py`, `tools/fullcheck.py`: the check scripts. They need the vendor PDFs, which are **not** in the repository (vendor copyright), so they run only where those sheets are downloaded (`sheets/`).

Two Rdc values do not come from their own sheet; both were set by Kevin on 2026-11-25 and are recorded in `rdc_source`:
- ENC-ALTHHN-8 (Al 8 AWG): Southwire SPEC 10015 value, taken from another vendor sheet.
- ENC-ALTHHN-3 (Al 3 AWG): engineer value, **not vendor data** (Kevin Harbin, PE judgment, 0.403 ohm/kft at 75 C, scaled to 25 C).

Not yet included: the M2 Cu 3/C 25 kV 100% armored rows from Prysmian SPEC 7350 (held until the weight mismatch in #48 item 7 is resolved), and the other fill rows listed in GAPS.md.
