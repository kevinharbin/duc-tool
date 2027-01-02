# GAPS.md: what the vendor data does not cover

Generated 2026-11-25 from `data/*.json`, `work/summary.json`, `work/fill_sources.json` and `work/classification.json`. Nothing was interpolated or copied from standards tables.

## Three-vendor rule (Kevin, 2026-11-25)
"If those three vendors don't have a cable then for our purposes it doesn't exist. The user can add cables later." The three vendors are Southwire, Prysmian (including Encore Wire and General Cable) and Okonite. Per family, the vendor with the most complete data set is the reference (primary); the others fill cells it does not list. There are no generic rows. Every gap cell is either FILL (a sheet from one of the three publishes it; source recorded below; FILLED lines name the rows extracted on 2026-11-25, FILL lines are not yet extracted) or OUT OF SCOPE (none of the three publishes it; users add it by CSV).

MV size floor used for the matrix: 2 AWG for 5/8 and 15 kV, 1 AWG for 25 kV (smallest size on the downloaded MV sheets).

## Counts (2026-11-25)
Matrix cells: 1048. Covered by vendor rows: 517 (458 before the fill pass, plus 51 fill rows added 2026-11-25 and 8 added 2026-12-23). Fill source known, not yet extracted: 0. Out of scope: 531. Pending Kevin: 0. Library rows: 694.

## DC resistance for Encore Al rows
- **Al 8 AWG: decided by Kevin (2026-11-25): "Al resistance: use Southwire SPEC 10015 for 8 AWG".** ENC-ALTHHN-8 now carries Rdc 1.071 Ω/1000 ft at 25 °C from Southwire SPEC 10015 (SIMpull XHHW-2/RW90 Al, rev 1.000.099, updated Jan. 7, 2026), p. 3, Table 2, re-read from the PDF and from a fresh download on 2026-11-25. Same conductor: SPEC 10015 Table 1 (p. 1) lists 8 AWG with 7 strands and 0.134 in, as Encore prints. The row marks it cross-sheet in `rdc_source`. The L3 Al 8 AWG fill row (Encore USE-2, ENC-ALUSE2-8) carries the same cross-sheet Rdc source; the L2 Al 8 AWG fill row is SPEC 10015 itself (SW-10015-8, Rdc from its own Table 2).
- **Al 3 AWG: decided by Kevin (2026-11-25, 9:38 AM CT): "use a value of 0.403 ohm/kft at 75, scaled back for 25c to match. yes i mean 0.403 that's not a typo."** ENC-ALTHHN-3 now carries Rdc 0.3365 Ω/1000 ft at 25 °C = 0.403 / ((228.1+75)/(228.1+25)) = 0.403 / 1.19755 (Al T0 = 228.1 °C). `rdc_source`: "Kevin Harbin, PE judgment, 0.403 ohm/kft at 75 C, set 2026-11-25; scaled to 25 C with Al T0=228.1 C", `vendor_data: false`, `value_75C_ohm_kft: 0.403`. **Not vendor data.** The L2 and L3 Al 3 AWG fill rows (Encore: ENC-ALXHHW-3, ENC-ALUSE2-3) carry the same value and `rdc_source`. Kevin extended the same value to the multi-conductor Al 3 AWG fill rows on 2026-11-25 ("Yes, use 0.3365 for the multi-conductor Al 3 AWG rows too"): L4 ENC-ALTRAY-3-3/-4 and L5 ENC-ALMCPVC-3-3/-4 carry 0.3365 with the same `rdc_source`.

## Missing fields searched again (2026-12-23, #81, #82, #83)
The current Prysmian downloads of SPEC 6355, 6360, 4580, 10400, 7500A and 7510A, the Encore Cu MC sheet, and the full Industrial Cables catalog (8.2025, 163 pages, which includes SPEC 7150) were checked for the fields the library rows lack. None is published on them, so the fields stay null.

- No page of the catalog prints a DC resistance. No sheet for these products prints a conductor strand count, except 4580, which is stored, and the low-voltage sheets print no conductor diameter.
- SPEC 6355 and 6360 give the shield as annealed copper tape with 25% overlap and print no tape thickness or width. SPEC 6561 prints 5 mil, but it is a different product, so the value is not carried across.
- SPEC 7500A and 7510A: all 76 rows match the December 2026 sheets, which the rows cite since #122.
- The current SPEC 10400 sheet no longer lists 250, 350 and 500 kcmil and points to SPEC 10000 for those sizes. By Kevin's direction (2026-12-23) the three rows are replaced by PRY-10000-10000.25003308, .35003306 and .50003306 from the November 2026 SPEC 10000 sheet. It is the same kind of cable, about 0.19 in smaller overall, with tinned grounds and 6 AWG instead of 7 AWG grounds at 350 kcmil. SPEC 10000 also prints 750 kcmil, which is not added because Southwire SPEC 45451 covers that size.
- Not checked: vendor engineering guides, which give values by conductor and not for these products.
- These rows cannot be used in a circuit as they stand. The user can enter the cable, or choose a Southwire row where one covers the size.

## Sheets that could not be downloaded or were replaced
- Southwire SIMpull XHHW-2 (aluminum) asset link (LinkCard): HTTP 404. Replaced by SPEC 10014 via download_spec.
- rhodessales.com SPEC 46304 PDF (LinkCard): returned an empty file. Replaced by Southwire download_spec 46304.
- SPEC 10010 and 46402 LinkCards are HTML pages; the PDFs came from download_spec.
- LinkCard cable=1160 is SPEC 45052 (control cable); not used for L4.
- Prysmian CVTC 4580 LinkCard is a product page; the PDF was found and used.
- Not used although downloaded: SPEC 45052 (control cable), SPEC 10017 (duplicate Al XHHW sheet).

## L1: LV 600 V THHN/THWN-2
Rows: 46 (all vendor). Vendor rows by sheet: Encore Wire (a Prysmian company) (no spec no.): 2, Southwire SPEC 10000: 18, Southwire SPEC 10003: 6, Southwire SPEC 10012: 20.

- Primary (reference) vendor: Southwire. Southwire SPEC 10000/10003 (Cu) and 10012 (Al): prints conductor OD, Rdc and metal weight.
- Gap cells under the three-vendor rule: 0 filled from another vendor sheet (rows added 2026-11-25), 0 have a fill source not yet extracted, 3 are out of scope (user adds by CSV).
- OUT OF SCOPE #49 Al 1/C 14, 12, 10: No 1/C aluminum building wire below 8 AWG from the three vendors: Southwire Al sheets 10012/10014/10015/10020 start at 8 or 6 AWG (2308-AL sales sheet: "available in sizes 8 AWG and larger"); Encore Al THHN/XHHW-2/USE-2 start at 8 AWG; Prysmian 5290A starts at 6 AWG; Okonite makes no Al LV wire.
- Encore Al THHN/THWN-2 SuperSlick Elite (Last Edit: 7/27/26) rows added for 8 AWG and 3 AWG (ENC-ALTHHN-8, ENC-ALTHHN-3): values as printed, inches x1000 to mil; aluminum weight not printed (null). Rdc: 8 AWG cross-sheet from Southwire SPEC 10015; 3 AWG engineer value 0.3365 ohm/kft at 25 C (0.403 at 75 C, Kevin, not vendor data). Both set by Kevin 2026-11-25. Verified byte-identical to Ops' copy.
- SW-10012-1000 (#48 item 6, resolved 2026-11-25): the sheet prints conductor diameter 1.117 in, the Cu 1000 kcmil value on SPEC 10000. Southwire confirmed in writing to Kevin Harbin on 2026-11-25 that this is a typo; the correct value is 1.060 in (compact Al-8000). The sheet has since been corrected (read 2026-12-23) and the row stores 1.060 in as printed; overall OD 1.224 in kept. Check: 1.060 + 2 × 0.072 + 2 × 0.010 = 1.224 in, equal to the printed OD. All other SPEC 10012 sizes (6 AWG–900 kcmil) print an Al conductor diameter different from the Cu value and add up exactly to the printed OD.
- Other library rows printing Al 1000 kcmil conductor 1.117 in: SW-46110-1000-560180 and SW-46311-1000-560124 (M1) now store 1.060 in by Kevin Harbin's direction of 2026-11-29 (`cond_od_source` kind engineer_direction; see M1). SW-45008-1000-TBA (L3), SW-46509-1000-TBA, SW-46510-1000-TBA (M1) and SW-46514-1000-TBA (M6) store 1.060 in by Kevin Harbin's direction of 2026-12-23, which replaces his 2026-11-29 decision to keep 1.117 in. The outer diameters on these four sheets fit 1.117 in and are kept as printed. SW-45264-1000-TBA (L4) and SW-60345-1000-677592 (L5) now store 1.060 in by Kevin Harbin's direction of 2026-12-01 (`cond_od_source` kind engineer_direction; these sheets do not print diameter over insulation, so insulation-layer OD minus conductor OD cannot be computed).
- Spec split said Generic (Al); Southwire SPEC 10012 (AlumaFlex, AA-8176, an AA-8000-series alloy) publishes Al, so Al is vendor where sized.
- No sheet states an emergency temperature; per spec, THHN thermoplastic has none unless the user enters it (temp_emerg_C null).
- `ins_od_in` calculated on Encore Wire (a Prysmian company), SPEC 10000, SPEC 10003, SPEC 10012: Diameter over insulation not listed on this sheet. Calculated from conductor diameter and insulation thickness (#84).
- `metal_weight_lb_kft` null on Encore Wire (a Prysmian company): Aluminum (conductor-metal) weight not printed on this sheet; only approximate net weight.
- `spec_number` null on Encore Wire (a Prysmian company): Encore sheets carry no spec number.
- `temp_emerg_C` null on Encore Wire (a Prysmian company), SPEC 10000, SPEC 10003, SPEC 10012: Not stated on this sheet.

## L2: LV XHHW-2
Rows: 45 (all vendor). Vendor rows by sheet: Southwire SPEC 10005: 6, Southwire SPEC 10006: 19, Southwire SPEC 10014: 18, Southwire SPEC 10015: 1, Encore Wire (a Prysmian company) (no spec no.): 1.

- Primary (reference) vendor: Southwire. Southwire SPEC 10005/10006 (Cu) and 10014 (Al): prints Rdc and metal weight.
- Gap cells under the three-vendor rule: 2 filled from another vendor sheet (rows added 2026-11-25), 0 have a fill source not yet extracted, 3 are out of scope (user adds by CSV).
- FILLED #50 Al 1/C 8 (SW-10015-8): Southwire SPEC 10015 SIMpull XHHW-2/RW90 Aluminum with AlumaFlex
- FILLED #50 Al 1/C 3 (ENC-ALXHHW-3): Encore Wire (Prysmian) Aluminum XHHW-2 SuperSlick Elite
- OUT OF SCOPE #50 Al 1/C 14, 12, 10: No 1/C aluminum building wire below 8 AWG from the three vendors: Southwire Al sheets 10012/10014/10015/10020 start at 8 or 6 AWG (2308-AL sales sheet: "available in sizes 8 AWG and larger"); Encore Al THHN/XHHW-2/USE-2 start at 8 AWG; Prysmian 5290A starts at 6 AWG; Okonite makes no Al LV wire.
- Spec split said Vendor (Al); Generic (Cu). Cu is now vendor too (SPEC 10005 for 14–10 AWG, SPEC 10006 for larger).
- Spec says Al AA-8000; SPEC 10014 cover text names AA-8176 (an AA-8000-series alloy). Kept as printed.
- SW-10014-1000 (#48 item 8, resolved 2026-11-25; insulation OD 2026-11-29): the sheet prints conductor diameter 1.117 in (the Cu 1000 kcmil value on SPEC 10006) and diameter over insulation 1.277 in (= 1.117 + 2 × 0.080), larger than the OD 1.228 in. By Kevin Harbin's direction, applying Southwire's written SPEC 10012 correction (1000 kcmil compact Al-8000 = 1.060 in), the row stores conductor 1.060 in (2026-11-25, `cond_od_source`) and diameter over insulation 1.220 in (2026-11-29, `ins_od_source`), both kind engineer_direction (`vendor_data: false`; not a vendor statement about SPEC 10014). OD 1.228 in kept. Check: 1.060 + 2 × 0.080 = 1.220 in; OD − 1.220 = 0.008 in, within the 0.006–0.010 in the other sizes print. SPEC 10015 1000 kcmil (#48 item 9) prints the same numbers but has no library row; unchanged.
- Emergency temperature not printed; engine default 130 °C (thermoset) applies, source = default.
- `ins_od_in` calculated on Encore Wire (a Prysmian company), SPEC 10005, SPEC 10006, SPEC 10015: Diameter over insulation not listed on this sheet. Calculated from conductor diameter and insulation thickness (#84).
- `metal_weight_lb_kft` null on Encore Wire (a Prysmian company): Aluminum (conductor-metal) weight not printed on this sheet; only approximate net weight.
- `spec_number` null on Encore Wire (a Prysmian company): Encore sheets carry no spec number.
- `temp_emerg_C` null on Encore Wire (a Prysmian company), SPEC 10005, SPEC 10006, SPEC 10014, SPEC 10015: Not stated on this sheet.

## L3: LV RHH/RHW-2/USE-2
Rows: 41 (all vendor). Vendor rows by sheet: Southwire SPEC 10010: 22, Southwire SPEC 10020: 16, Encore Wire (a Prysmian company) (no spec no.): 2, Southwire SPEC 45008: 1.

- Primary (reference) vendor: Southwire. Southwire SPEC 10010 (Cu) and 10020 (Al): prints Rdc and metal weight.
- Gap cells under the three-vendor rule: 3 filled from another vendor sheet (rows added 2026-11-25), 0 have a fill source not yet extracted, 3 are out of scope (user adds by CSV).
- FILLED #51 Al 1/C 8 (ENC-ALUSE2-8), 3 (ENC-ALUSE2-3): Encore Wire (Prysmian) Aluminum USE-2/RHH/RHW-2
- FILLED #51 Al 1/C 1000 (SW-45008-1000-TBA): Southwire SPEC 45008 AL 600V XLPE RHH/RHW-2/USE-2
- OUT OF SCOPE #51 Al 1/C 14, 12, 10: No 1/C aluminum building wire below 8 AWG from the three vendors: Southwire Al sheets 10012/10014/10015/10020 start at 8 or 6 AWG (2308-AL sales sheet: "available in sizes 8 AWG and larger"); Encore Al THHN/XHHW-2/USE-2 start at 8 AWG; Prysmian 5290A starts at 6 AWG; Okonite makes no Al LV wire.
- Spec split said Generic (Al); Southwire SPEC 10020 publishes Al RHH/RHW-2/USE-2.
- SW-10010-8: copper weight 95 lb/kft printed above total 69 lb/kft (kept, flagged).
- SW-10020-700: printed OD 1.157 in is 0.060 in over the layer sum. Calculated as 1.105 in by Kevin Harbin's decision of 2026-12-23 (`overall_od_source`).
- SW-45008-1000-TBA: Southwire prints Al 1000 kcmil conductor diameter 1.117 in (as on SPEC 10012, 10015 and 60345). Here 1.117 + 2 × 0.110 = 1.337 in equals the printed OD, so it is kept as printed and not flagged. Bears on the SPEC 10012 question in #48. Changed 2026-12-23: 1.060 in by Kevin Harbin's direction; outer diameters kept as printed.
- `ins_od_in` calculated on Encore Wire (a Prysmian company), SPEC 10010, SPEC 10020, SPEC 45008: Diameter over insulation not listed on this sheet. Calculated from conductor diameter and insulation thickness (#84).
- `metal_weight_lb_kft` null on Encore Wire (a Prysmian company): Aluminum (conductor-metal) weight not printed on this sheet; only approximate net weight.
- `spec_number` null on Encore Wire (a Prysmian company): Encore sheets carry no spec number.
- `temp_emerg_C` null on Encore Wire (a Prysmian company): Not stated on this sheet.

## L4: LV TC-ER 3/C and 4/C
Rows: 107 (all vendor). Vendor rows by sheet: Southwire SPEC 45252: 24, Southwire SPEC 45258: 23, Southwire SPEC 45264: 24, Southwire SPEC 45265: 25, Prysmian SPEC 4550: 3, Encore Wire (a Prysmian company) (no spec no.): 6, Okonite Section 4: Sheet 8: 2.

- Primary (reference) vendor: Southwire. Southwire SPEC 45252/45258 (Cu) and 45264/45265 (Al): prints Rdc and metal weight.
- Gap cells under the three-vendor rule: 11 filled from another vendor sheet (rows added 2026-11-25), 0 have a fill source not yet extracted, 11 are out of scope (user adds by CSV).
- FILLED #52 Cu 3/C 14 (PRY-4550-383860), 12 (PRY-4550-383870), 10 (PRY-4550-383880): Prysmian SPEC 4550 CVTC XLPE/PVC TC-ER, bare ground
- FILLED #52 Cu 3/C 300 (ENC-CUTC-300-3): Encore Wire (Prysmian) Cu Type TC-ER power cable, XHHW-2, green insulated ground, PVC jacket
- FILLED #52 Cu 3/C 1000 (OKO-4-8-112-31-3805): Okonite X-Olene-Okoseal Type TC/TC-ER
- FILLED #52 Cu 4/C 14 (ENC-CUTRAYPC-14-4): Encore Wire (Prysmian) Cu Tray Cable Power & Control, XHHW-2, green insulated ground, PVC jacket
- FILLED #52 Cu 4/C 300 (ENC-CUTC-300-4), 400 (ENC-CUTC-400-4): Encore Wire (Prysmian) Cu Type TC-ER power cable, XHHW-2, green insulated ground, PVC jacket
- FILLED #52 Cu 4/C 1000 (OKO-4-8-112-31-3807): Okonite X-Olene-Okoseal Type TC/TC-ER
- FILLED #53 Al 3/C 3 (ENC-ALTRAY-3-3): Encore Wire (Prysmian) Al Tray Cable Power, XHHW-2, green insulated ground, PVC jacket
- FILLED #53 Al 4/C 3 (ENC-ALTRAY-3-4): Encore Wire (Prysmian) Al Tray Cable Power, XHHW-2, green insulated ground, PVC jacket
- OUT OF SCOPE #52 Cu 3/C 3: Not listed on any checked Southwire, Prysmian (incl. Encore/General Cable) or Okonite sheet for this construction and rating.
- OUT OF SCOPE #52 Cu 4/C 12, 10, 3: Not listed on any checked Southwire, Prysmian (incl. Encore/General Cable) or Okonite sheet for this construction and rating.
- OUT OF SCOPE #53 Al 3/C 14, 12, 10: No Al TC-ER below 8 AWG: Southwire 45264/45265 start at 8 AWG, Encore Al tray cable at 6 AWG; Okonite and Prysmian tray cables are copper.
- OUT OF SCOPE #53 Al 4/C 14, 12, 10: No Al TC-ER below 8 AWG: Southwire 45264/45265 start at 8 AWG, Encore Al tray cable at 6 AWG; Okonite and Prysmian tray cables are copper.
- OUT OF SCOPE #53 Al 4/C 1000: Not listed on any checked Southwire, Prysmian (incl. Encore/General Cable) or Okonite sheet for this construction and rating.
- Spec split said Generic (Al); Southwire SPEC 45264/45265 publish Al TC-ER.
- LinkCard cable=1160 is SPEC 45052 (control cable, no ground); not used.
- Insulation OD not printed on any TC-ER sheet.
- SW-45264-1000-TBA (2026-12-01): the sheet prints Al 1000 kcmil conductor 1.117 in. By Kevin Harbin's direction of 2026-12-01, applying Southwire's written SPEC 10012 correction (1.117 in is a typo; 1000 kcmil compact Al-8000 = 1.060 in; that sheet uses compact conductors), the row stores 1.060 in (`cond_od_source` kind engineer_direction, `vendor_data: false`; not a vendor statement about SPEC 45264). Diameter over insulation is not printed, so insulation-layer OD minus conductor OD cannot be computed. Printed line kept in row_text.
- Fill rows 2026-11-25: Prysmian CVTC SPEC 4550 (catalog p. 28, Feb 2025; non-stock items) for Cu 3/C 14–10 AWG; Encore Cu TC-ER (Last Edit 2/17/26) and Cu Tray P&C (5/21/24) and Al Tray Power (5/21/24); Okonite X-Olene-Okoseal TC-ER (Sheet 4-8, code U/25100408) for Cu 1000 kcmil. Encore rows print no insulation thickness, conductor OD or conductor weight; Okonite prints the 80 mil insulation once per size group and says the ground is bare or insulated (ground_insulated null).
- `cond_od_in` null on Encore Wire (a Prysmian company), SPEC 4550, Section 4: Sheet 8: Not listed.
- `cond_strands` null on Encore Wire (a Prysmian company): Not listed in the table.
- `ground_insulated` null on Section 4: Sheet 8: Sheet construction says "bare or insulated" without saying which for this row.
- `ins_od_in` calculated on SPEC 45252, SPEC 45258, SPEC 45264, SPEC 45265: Diameter over insulation not listed on this sheet. Calculated from conductor diameter and insulation thickness (#84).
- `ins_od_in` null on Encore Wire (a Prysmian company), SPEC 4550, Section 4: Sheet 8: Not listed.
- `ins_thk_mil` null on Encore Wire (a Prysmian company): Not listed in the table.
- `ins_thk_mil` null on Encore Wire (a Prysmian company): Not listed.
- `metal_weight_lb_kft` null on Section 4: Sheet 8: Not listed; only approximate net and ship weight.
- `metal_weight_lb_kft` null on Encore Wire (a Prysmian company): Not listed; only approximate net weight.
- `rdc_25C_ohm_kft` null on Encore Wire (a Prysmian company), SPEC 4550, Section 4: Sheet 8: No DC resistance on this sheet.
- `revision_date` null on Section 4: Sheet 8: Sheet prints a sheet code only (U/25100408).
- `spec_number` null on Encore Wire (a Prysmian company): Encore sheets carry no spec number.
- `temp_emerg_C` null on Encore Wire (a Prysmian company): Not stated on this sheet.
- `temp_emerg_C` null on SPEC 4550: Not stated.

## L5: LV MC feeder
Rows: 131 (all vendor). Vendor rows by sheet: Encore Wire (a Prysmian company) (no spec no.): 42, Prysmian SPEC 7150: 10, Prysmian (General Cable) SPEC 7500A: 38, Prysmian (General Cable) SPEC 7510A: 38, Southwire SPEC 60322: 2, Southwire SPEC 60345: 1.

- Primary (reference) vendor: Prysmian. Prysmian: General Cable STABILOY SPEC 7500A/7510A (Al), Encore Cu MC and Duralox SPEC 7150 (Cu): most rows and sizes (126 rows vs 2 Southwire rows). Prysmian sheets omit conductor OD, strand count and Rdc, Southwire Armorlite rows (with those fields) stay as separate rows where Southwire lists the same cable.
- Gap cells under the three-vendor rule: 3 filled from another vendor sheet (rows added 2026-11-25), 0 have a fill source not yet extracted, 9 are out of scope (user adds by CSV).
- FILLED #54 Al 3/C 3 (ENC-ALMCPVC-3-3): Encore Wire (Prysmian) Al Type MC, aluminum armor, PVC jacket, XHHW-2, green insulated ground
- FILLED #54 Al 4/C 3 (ENC-ALMCPVC-3-4): Encore Wire (Prysmian) Al Type MC, aluminum armor, PVC jacket, XHHW-2, green insulated ground
- FILLED #54 Al 4/C 1000 (SW-60345-1000-677592): Southwire SPEC 60345 Armorlite Type MC THHN/THWN Aluminum Conductor Feeder Cable
- OUT OF SCOPE #54 Al 3/C 14, 12, 10, 8: No Al MC below 6 AWG: General Cable STABILOY 7500A/7510A and Encore Al MC start at 6 AWG, Southwire Armorlite Al at 6 AWG (60346) or 1/0 (60345); Okonite and Prysmian Duralox MC are copper.
- OUT OF SCOPE #54 Al 3/C 1000: Not listed on any checked Southwire, Prysmian (incl. Encore/General Cable) or Okonite sheet for this construction and rating.
- OUT OF SCOPE #54 Al 4/C 14, 12, 10, 8: No Al MC below 6 AWG: General Cable STABILOY 7500A/7510A and Encore Al MC start at 6 AWG, Southwire Armorlite Al at 6 AWG (60346) or 1/0 (60345); Okonite and Prysmian Duralox MC are copper.
- No Prysmian sheet titled "Feeder MC" was found. Used: Prysmian Duralox SPEC 7150 (catalog INS-0043, p79, 250–1000 kcmil Cu), Encore Wire Cu MC PVC (Prysmian company; no spec number or printed revision, file name says Nov 2022; insulation thickness not printed), Prysmian STABILOY SPEC 7500A/7510A (Al AA-8030, December 2026; December 2026 verified numerically identical to June 2017; branding updated from General Cable to Prysmian; insulation thickness is minimum average), and Southwire Armorlite SPEC 60322 (2 rows).
- Conductor OD, strand count and Rdc are not printed on the Prysmian 7150, STABILOY or Encore sheets (Southwire 60322 has them); Encore rows also lack conductor weight.
- Encore 6/3, 2/3, 2/4: armor OD + 2 × jacket differs from printed OD by >3% (kept, flagged).
- SPEC 60322 prints insulation OD only in the vendor CSV, not the PDF; left null.
- Fill rows 2026-11-25: Encore Al MC/AIA/PVC (Last Edit 4/20/23) 3 AWG 3/C and 4/C; Southwire Armorlite Al SPEC 60345 1000 kcmil 4/C (Rdc from its Table 2; metal weight not printed). SW-60345-1000-677592 (2026-12-01): the sheet prints Al 1000 kcmil conductor 1.117 in. By Kevin Harbin's direction of 2026-12-01, applying Southwire's written SPEC 10012 correction (1.117 in is a typo; 1000 kcmil compact Al-8000 = 1.060 in; that sheet uses compact conductors), the row stores 1.060 in (`cond_od_source` kind engineer_direction, `vendor_data: false`; not a vendor statement about SPEC 60345). Diameter over insulation is not printed, so insulation-layer OD minus conductor OD cannot be computed. Printed line kept in row_text.
- `cond_od_in` null on Encore Wire (a Prysmian company), SPEC 7150, SPEC 7500A, SPEC 7510A: Not listed.
- `cond_strands` null on Encore Wire (a Prysmian company), SPEC 7150, SPEC 7500A, SPEC 7510A: Not listed.
- `ins_od_in` calculated on SPEC 60322, SPEC 60345: Not in PDF table. Calculated from conductor diameter and insulation thickness (#84).
- `ins_od_in` null on Encore Wire (a Prysmian company), SPEC 7150, SPEC 7500A, SPEC 7510A: Not listed.
- `ins_thk_mil` null on Encore Wire (a Prysmian company): Not listed.
- `metal_weight_lb_kft` null on Encore Wire (a Prysmian company): Not listed.
- `metal_weight_lb_kft` null on Encore Wire (a Prysmian company): Not listed; only approximate net weight.
- `metal_weight_lb_kft` null on SPEC 60345: Not printed on this sheet; only overall weight.
- `rdc_25C_ohm_kft` null on Encore Wire (a Prysmian company), SPEC 7150, SPEC 7500A, SPEC 7510A: Not listed.
- `revision_date` null on Encore Wire (a Prysmian company): No date printed on sheet; file name says Nov2022.
- `spec_number` null on Encore Wire (a Prysmian company): Encore sheets carry no spec number.
- `spec_number` null on Encore Wire (a Prysmian company): Sheet carries no spec number.
- `temp_emerg_C` null on Encore Wire (a Prysmian company): Not stated on this sheet.
- `temp_emerg_C` null on Encore Wire (a Prysmian company), SPEC 60322, SPEC 60345, SPEC 7150, SPEC 7500A, SPEC 7510A: Not stated.

## L6: LV VFD TC-ER with symmetrical grounds
Rows: 53 (all vendor). Vendor rows by sheet: Prysmian SPEC 10400: 11, Prysmian SPEC 10000: 3, Prysmian SPEC 4580: 14, Southwire SPEC 45442: 4, Southwire SPEC 45451: 20, Okonite Section 4: Sheet 30: 1.

- Primary (reference) vendor: Southwire. Southwire SPEC 45451 (and 45442): prints conductor OD and Rdc; Prysmian SPEC 4580/10400 cover more sizes but omit conductor OD and Rdc. Confirmed by Kevin 2026-11-25 ("L6 primary: Southwire").
- Gap cells under the three-vendor rule: 1 filled from another vendor sheet (rows added 2026-11-25), 0 have a fill source not yet extracted, 22 are out of scope (user adds by CSV).
- FILLED #55 Cu 3/C 1000 (OKO-4-30-112-31-6450): Okonite X-Olene-Okoseal Shielded VFD, TC-ER
- OUT OF SCOPE #55 Cu 3/C 3: No 3 AWG VFD cable: Southwire 45440/45441/45443/45444/45446/45451/45453/45455, Prysmian 4560/4580/4585/10000/10400 and Okonite 4-30 all skip 3 AWG.
- OUT OF SCOPE #56 Al 3/C 14, 12, 10, 8, 6, 4, 3, 2, 1, 1/0, 2/0, 3/0, 4/0, 250, 300, 350, 400, 500, 600, 750, 1000: No aluminum VFD cable from Southwire, Prysmian/Encore/General Cable or Okonite (all VFD sheets are copper).
- SPEC 45442 (LinkCard) has 1 ground + drain, not three symmetrical grounds, and is 16–8 AWG (16 AWG excluded). SPEC 45451 (Southwire 2000 V VFD, 3 symmetrical grounds, Cu tape) added. 45442 rows carry a note.
- No Al VFD sheet from Southwire, Prysmian/Encore/General Cable or Okonite: L6 Al is out of scope under the three-vendor rule (users add by CSV).
- SW-45451-14-580672 (2026-12-23): the printed DC resistance, 6.659 ohm/kft, is about 2.6 times that of 14 AWG copper. By Kevin Harbin's decision the row uses Southwire's SPEC 10003 value, 2.631 (`rdc_source`).
- SW-45451-1-677367: shield diameter 1.316 in > OD 1.272 in as printed. Calculated as 1.112 in by Kevin Harbin's decision of 2026-12-23 (`shield_od_source`).
- SPEC 10000 (AIRGUARD EX, 250, 350 and 500 kcmil): the same fields are null as on SPEC 10400.
- SPEC 10400 (armored): strand count, tape thickness, shield OD, conductor weight not printed; 4580 and 10400 lack conductor OD and Rdc.
- Fill row 2026-11-25: Okonite X-Olene-Okoseal Shielded VFD (Sheet 4-30, code J/25090430) Cu 3/C 1000 kcmil, 3 × 4 AWG bare grounds, 5 mil copper tape with 25% minimum overlap. Conductor OD, shield OD, conductor weight and Rdc not printed.
- `cond_od_in` null on SPEC 10400, SPEC 4580, Section 4: Sheet 30: Not listed.
- `cond_strands` null on SPEC 10400: Not listed.
- `ins_od_in` calculated on SPEC 45442, SPEC 45451: Diameter over insulation not listed on this sheet. Calculated from conductor diameter and insulation thickness (#84).
- `ins_od_in` null on SPEC 10400, SPEC 4580, Section 4: Sheet 30: Not listed.
- `metal_weight_lb_kft` null on SPEC 10400: Not listed.
- `metal_weight_lb_kft` null on Section 4: Sheet 30: Not listed; only approximate net and ship weight.
- `rdc_25C_ohm_kft` null on Section 4: Sheet 30: No DC resistance on this sheet.
- `rdc_25C_ohm_kft` null on SPEC 10400, SPEC 4580: Not listed.
- `revision_date` null on Section 4: Sheet 30: Sheet prints a sheet code only (J/25090430).
- `shield_od_in` null on SPEC 10400, SPEC 4580, Section 4: Sheet 30: Not listed.
- `shield_tape_thk_mil` null on SPEC 10400: Tape thickness not stated.
- `temp_emerg_C` null on SPEC 4580: Not stated on sheet.
- `temp_emerg_C` null on SPEC 45442: Not stated on this sheet.
- `temp_emerg_C` null on SPEC 10400: Not stated.
- Excluded (outside scope): SW SPEC 45442 16 AWG (outside 14 AWG–1000 kcmil scope)

## M1: MV-105 EPR 1/C tape shield
Rows: 207 (all vendor). Vendor rows by sheet: Southwire SPEC 46701: 9, Southwire SPEC 46702: 10, Southwire SPEC 46709: 9, Southwire SPEC 46710: 10, Prysmian SPEC 6355: 11, Prysmian SPEC 6360: 11, Southwire SPEC 46101: 11, Southwire SPEC 46102: 12, Southwire SPEC 46110: 12, Southwire SPEC 46301: 10, Southwire SPEC 46302: 13, Southwire SPEC 46304: 11, Southwire SPEC 46311: 13, Southwire SPEC 46501: 7, Southwire SPEC 46502: 12, Southwire SPEC 46509: 9, Southwire SPEC 46510: 9, Okonite Section 2: Sheet 7: 11, Okonite Section 2: Sheet 14: 3, Okonite Section 2: Sheet 10: 11, Southwire SPEC 46303: 3.

- Primary (reference) vendor: Southwire. Southwire (sheets for every Cu rating except 8 kV 133%, plus Al 5/8, 15 and 25 kV); Prysmian 6355/6360 are alternates.
- Gap cells under the three-vendor rule: 28 filled from another vendor sheet (rows added 2026-11-25), 0 have a fill source not yet extracted, 44 are out of scope (user adds by CSV).
- FILLED #57 Cu 1/C 8 kV 133% 2 (OKO-2-7-115-23-2921), 1 (OKO-2-7-115-23-2923), 1/0 (OKO-2-7-115-23-2925), 2/0 (OKO-2-7-115-23-2927), 3/0 (OKO-2-7-115-23-2929), 4/0 (OKO-2-7-115-23-2931), 250 (OKO-2-7-115-23-2933), 350 (OKO-2-7-115-23-2937), 500 (OKO-2-7-115-23-2943), 750 (OKO-2-7-115-23-2949), 1000 (OKO-2-7-115-23-2951): Okonite Okoguard-Okolon TS-CPE MV-105 8 kV, 100% and 133%, 1/C, 5 mil copper tape shield, Section 2 Sheet 7
- FILLED #58 Cu 1/C 15 kV 100% 2/0 (SW-46303-2_0-TBA), 4/0 (SW-46303-4_0-TBA), 300 (SW-46303-300-TBA): Southwire SPEC 46303 CU 15kV NLEPR 100% IL CPE-TP jacket, tape shield
- FILLED #59 Cu 1/C 25 kV 100% 1 (OKO-2-14-115-23-3198), 3/0 (OKO-2-14-115-23-3202), 350 (OKO-2-14-115-23-3204): Okonite Okoguard-Okoseal MV-105 25 kV, 1/C, 5 mil copper tape shield, Section 2 Sheet 14
- FILLED #61 Al 1/C 15 kV 100% 2 (OKO-2-10-135-23-3011), 1 (OKO-2-10-135-23-3013), 1/0 (OKO-2-10-135-23-3015), 2/0 (OKO-2-10-135-23-3017), 3/0 (OKO-2-10-135-23-3019), 4/0 (OKO-2-10-135-23-3021), 250 (OKO-2-10-135-23-3023), 350 (OKO-2-10-135-23-3027), 500 (OKO-2-10-135-23-3031), 750 (OKO-2-10-135-23-3035), 1000 (OKO-2-10-135-23-3037): Okonite Okoguard-Okoseal MV-105 15 kV, aluminum, 1/C, 5 mil copper tape shield, Section 2 Sheet 10
- OUT OF SCOPE #57 Cu 1/C 5 kV 100% 300, 600: No 90 mil (5 kV 100%) sheet for this material/construction: only Southwire 46101 (Cu 1/C). Okonite and Prysmian publish 5/8 kV at 115 mil only.
- OUT OF SCOPE #57 Cu 1/C 5 kV 133% / 8 kV 100% 300: Size not listed on any checked MV sheet at this rating (Okonite and Prysmian MV tables skip 300 and 600 kcmil; Southwire lists them only on a few sheets).
- OUT OF SCOPE #57 Cu 1/C 8 kV 133% 300, 600: 8 kV 133% (140 mil) is printed only by Okonite Sheet 2-7 (Cu 1/C, CPE) and by Prysmian CCW SPEC 9815 (3/C, Type MC-HL, excluded by spec section 4); nothing for this material/construction/size.
- OUT OF SCOPE #58 Cu 1/C 15 kV 133% 300: Size not listed on any checked MV sheet at this rating (Okonite and Prysmian MV tables skip 300 and 600 kcmil; Southwire lists them only on a few sheets).
- OUT OF SCOPE #59 Cu 1/C 25 kV 100% 300, 600: Size not listed on any checked MV sheet at this rating (Okonite and Prysmian MV tables skip 300 and 600 kcmil; Southwire lists them only on a few sheets).
- OUT OF SCOPE #60 Al 1/C 5 kV 100% 2, 1, 1/0, 2/0, 3/0, 4/0, 250, 300, 350, 500, 600, 750, 1000: No 90 mil (5 kV 100%) sheet for this material/construction: only Southwire 46101 (Cu 1/C). Okonite and Prysmian publish 5/8 kV at 115 mil only.
- OUT OF SCOPE #60 Al 1/C 5 kV 133% / 8 kV 100% 300: Size not listed on any checked MV sheet at this rating (Okonite and Prysmian MV tables skip 300 and 600 kcmil; Southwire lists them only on a few sheets).
- OUT OF SCOPE #60 Al 1/C 8 kV 133% 2, 1, 1/0, 2/0, 3/0, 4/0, 250, 300, 350, 500, 600, 750, 1000: 8 kV 133% (140 mil) is printed only by Okonite Sheet 2-7 (Cu 1/C, CPE) and by Prysmian CCW SPEC 9815 (3/C, Type MC-HL, excluded by spec section 4); nothing for this material/construction/size.
- OUT OF SCOPE #61 Al 1/C 15 kV 100% 300, 600: Size not listed on any checked MV sheet at this rating (Okonite and Prysmian MV tables skip 300 and 600 kcmil; Southwire lists them only on a few sheets).
- OUT OF SCOPE #61 Al 1/C 15 kV 133% 300: Size not listed on any checked MV sheet at this rating (Okonite and Prysmian MV tables skip 300 and 600 kcmil; Southwire lists them only on a few sheets).
- OUT OF SCOPE #62 Al 1/C 25 kV 100% 1: Not listed on any checked Southwire, Prysmian (incl. Encore/General Cable) or Okonite sheet for this construction and rating.
- OUT OF SCOPE #62 Al 1/C 25 kV 100% 300, 600: Size not listed on any checked MV sheet at this rating (Okonite and Prysmian MV tables skip 300 and 600 kcmil; Southwire lists them only on a few sheets).
- OUT OF SCOPE #62 Al 1/C 25 kV 133% 1: Not listed on any checked Southwire, Prysmian (incl. Encore/General Cable) or Okonite sheet for this construction and rating.
- OUT OF SCOPE #62 Al 1/C 25 kV 133% 300, 600: Size not listed on any checked MV sheet at this rating (Okonite and Prysmian MV tables skip 300 and 600 kcmil; Southwire lists them only on a few sheets).
- Spec split said Generic for ratings other than 15 kV 133%; Southwire publishes 5 kV 100%, 5/8 kV 133/100%, 15 kV 100%, 25 kV 100% and 133% Cu and several Al sheets, now vendor rows.
- Prysmian 6355/6360: tape thickness, nominal insulation OD (min/max only), insulation-shield OD, strand count and Rdc not printed.
- Prysmian 6360 weights are not monotonic (1 AWG 488 < 2 AWG 518 lb/kft; 3/0 600 < 2/0 649 lb/kft), kept as printed.
- 35 kV added 2026-12-24 at Kevin Harbin's request: Southwire SPEC 46701 (Cu, 100%), 46709 (Al, 100%) and 46710 (Al, 133%), 1/0 AWG to 1000 kcmil. SPEC 46702 (Cu, 133%), the same sizes, was added 2027-01-02.
- Sizes above 1000 kcmil (1250–2000) on Southwire sheets excluded by scope.
- "5/8 kV 133/100%" sheets cover 5 kV 133% and 8 kV 100%; no sheet covers 8 kV 133%.
- SW-46110-1000-560180 and SW-46311-1000-560124 (2026-11-29): both sheets print Al 1000 kcmil conductor 1.117 in. By Kevin Harbin's direction of 2026-11-29, applying Southwire's written SPEC 10012 correction (1000 kcmil compact Al-8000 = 1.060 in), both rows store 1.060 in (`cond_od_source` kind engineer_direction, `vendor_data: false`; not a vendor statement about SPEC 46110 or 46311). Gap check, diameter over insulation − (conductor + 2 × insulation): 46110 1.358 − (1.060 + 0.230) = 0.068 in (was 0.011 in); 46311 1.568 − (1.060 + 0.440) = 0.068 in (was 0.011 in); other sizes on both sheets 0.038–0.070 in. SW-46509/46510 (M1) and SW-46514 (M6) 1000 kcmil keep the printed 1.117 in (Kevin, 2026-11-29): there 1.117 already gives 0.056 in, in line with 750 kcmil, and 1.060 would give 0.113 in. Changed 2026-12-23: 1.060 in by Kevin Harbin's direction; outer diameters kept as printed.
- Fill rows 2026-11-25: Okonite sheets 2-7 (8 kV 133%, Okolon TS-CPE), 2-14 (25 kV 100%, Okoseal PVC) and 2-10 (Al 15 kV 100%, Okoseal PVC) and Southwire SPEC 46303 (Cu 15 kV 100%, CPE-TP). Okonite prints no strand count, conductor OD, conductor weight or Rdc; the sheets carry a sheet code instead of a date (stored as revision_id).
- `cond_od_in` null on Section 2: Sheet 10, Section 2: Sheet 14, Section 2: Sheet 7: Not listed.
- `cond_strands` null on Section 2: Sheet 10, Section 2: Sheet 14, Section 2: Sheet 7: Not listed.
- `cond_strands` null on SPEC 6355, SPEC 6360: Strand count not listed.
- `ins_od_in` null on SPEC 6355, SPEC 6360: Sheet gives insulation diameter as a MIN/MAX range only (stored in ins_od_min_in/ins_od_max_in).
- `ins_shield_od_in` null on SPEC 6355, SPEC 6360: Not listed.
- `metal_weight_lb_kft` null on Section 2: Sheet 10, Section 2: Sheet 14, Section 2: Sheet 7: Not listed; only approximate net and ship weight.
- `rdc_25C_ohm_kft` null on SPEC 6355, SPEC 6360, Section 2: Sheet 10, Section 2: Sheet 14, Section 2: Sheet 7: No DC resistance on this sheet.
- `revision_date` null on Section 2: Sheet 10: Sheet prints a sheet code only (O/26040210).
- `revision_date` null on Section 2: Sheet 7: Sheet prints a sheet code only (R/25080207).
- `revision_date` null on Section 2: Sheet 14: Sheet prints a sheet code only (T/25080214).
- `shield_tape_thk_mil` null on SPEC 6355, SPEC 6360: Sheet states annealed copper tape, 25% overlap, but no tape thickness.
- Excluded (outside scope): SW SPEC 46102 2000 kcmil (outside 14 AWG–1000 kcmil scope); SW SPEC 46301 1250 kcmil (outside 14 AWG–1000 kcmil scope); SW SPEC 46302 1250 kcmil (outside 14 AWG–1000 kcmil scope); SW SPEC 46302 1500 kcmil (outside 14 AWG–1000 kcmil scope); SW SPEC 46302 2000 kcmil (outside 14 AWG–1000 kcmil scope); SW SPEC 46304 1250 kcmil (outside 14 AWG–1000 kcmil scope); SW SPEC 46304 1500 kcmil (outside 14 AWG–1000 kcmil scope); SW SPEC 46304 2000 kcmil (outside 14 AWG–1000 kcmil scope); SW SPEC 46311 1250 kcmil (outside 14 AWG–1000 kcmil scope); SW SPEC 46311 1500 kcmil (outside 14 AWG–1000 kcmil scope); SW SPEC 46311 2000 kcmil (outside 14 AWG–1000 kcmil scope); SW SPEC 46510 1250 kcmil (outside 14 AWG–1000 kcmil scope)

## M2: MV-105 EPR 3/C tape shield
Rows: 70 (all vendor). Vendor rows by sheet: Southwire SPEC 46202: 9, Southwire SPEC 46205: 10, Southwire SPEC 46401: 10, Southwire SPEC 46402: 12, Southwire SPEC 46405: 10, Southwire SPEC 46602: 8, Southwire SPEC 46203: 1, Prysmian SPEC 6255: 1, Prysmian SPEC 6455: 1, Prysmian SPEC 7350: 8.

- Primary (reference) vendor: Southwire. Southwire 46202/46205/46401/46402/46405/46602.
- Gap cells under the three-vendor rule: 11 filled from another vendor sheet (3 added 2026-11-25, 8 added 2026-12-23), 0 have a fill source not yet extracted, 111 are out of scope (user adds by CSV).
- FILLED #63 Cu 3/C 5 kV 133% / 8 kV 100% 1 (SW-46203-1-TBA): Southwire SPEC 46203 CU 5/8kV NLEPR 3/C CPE-TP
- FILLED #47 Cu 3/C 5 kV 133% / 8 kV 100% 1000 (PRY-6255-15493.407505): Prysmian SPEC 6255 Uniblend® PVC
- FILLED #47 Cu 3/C 15 kV 133% 1000 (PRY-6455-15493.447505): Prysmian SPEC 6455 Uniblend® PVC
- FILLED #65 Cu 3/C 25 kV 100% 1/0, 2/0, 4/0, 250, 350, 500, 750, 1000 (PRY-7350-…, added 2026-12-23): Prysmian SPEC 7350 Duralox Uniblend EPR/AIA/PVC, armored, 8.2025 catalog PDF p. 83 (armored only; Kevin 2026-11-25: "looks like 25kv 3/c 100% only comes as armored let's do that instead"). Copper weight is null on 4/0, 250, 350 and 500, where the lb/1000 ft and kg/km columns disagree and the lb value is the one SPEC 7250 (5/8 kV) prints. It is also null on 2/0, where both columns equal SPEC 7250 (#48 item 7, decided by Kevin 2026-12-23).
- `metal_weight_lb_kft` null on SPEC 7350 2/0, 4/0, 250, 350, 500: see the FILLED #65 line.
- `rdc_25C_ohm_kft`, `shield_tape_thk_mil`, `ins_shield_od_in`, `cond_strands` null on SPEC 7350: not printed. `ins_od_in` null: MIN/MAX range only.
- OUT OF SCOPE #63 Cu 3/C 5 kV 100% 2, 1, 1/0, 2/0, 3/0, 4/0, 250, 300, 350, 500, 600, 750: No 90 mil (5 kV 100%) sheet for this material/construction: only Southwire 46101 (Cu 1/C). Okonite and Prysmian publish 5/8 kV at 115 mil only.
- OUT OF SCOPE #47 Cu 3/C 5 kV 100% 1000: No 90 mil (5 kV 100%) sheet for this material/construction: only Southwire 46101 (Cu 1/C). Okonite and Prysmian publish 5/8 kV at 115 mil only.
- OUT OF SCOPE #63 Cu 3/C 5 kV 133% / 8 kV 100% 300, 600: Size not listed on any checked MV sheet at this rating (Okonite and Prysmian MV tables skip 300 and 600 kcmil; Southwire lists them only on a few sheets).
- OUT OF SCOPE #63 Cu 3/C 8 kV 133% 2, 1, 1/0, 2/0, 3/0, 4/0, 250, 300, 350, 500, 600, 750: 8 kV 133% (140 mil) is printed only by Okonite Sheet 2-7 (Cu 1/C, CPE) and by Prysmian CCW SPEC 9815 (3/C, Type MC-HL, excluded by spec section 4); nothing for this material/construction/size.
- OUT OF SCOPE #47 Cu 3/C 8 kV 133% 1000: 8 kV 133% (140 mil) is printed only by Okonite Sheet 2-7 (Cu 1/C, CPE) and by Prysmian CCW SPEC 9815 (3/C, Type MC-HL, excluded by spec section 4); nothing for this material/construction/size.
- OUT OF SCOPE #64 Cu 3/C 15 kV 100% 300, 600: Size not listed on any checked MV sheet at this rating (Okonite and Prysmian MV tables skip 300 and 600 kcmil; Southwire lists them only on a few sheets).
- OUT OF SCOPE #47 Cu 3/C 15 kV 100% 1000: Not listed on any checked Southwire, Prysmian (incl. Encore/General Cable) or Okonite sheet for this construction and rating.
- OUT OF SCOPE #64 Cu 3/C 15 kV 133% 1: Not listed on any checked Southwire, Prysmian (incl. Encore/General Cable) or Okonite sheet for this construction and rating.
- OUT OF SCOPE #64 Cu 3/C 15 kV 133% 300, 600: Size not listed on any checked MV sheet at this rating (Okonite and Prysmian MV tables skip 300 and 600 kcmil; Southwire lists them only on a few sheets).
- OUT OF SCOPE #65 Cu 3/C 25 kV 100% 1, 3/0: Not listed on any checked Southwire, Prysmian (incl. Encore/General Cable) or Okonite sheet for this construction and rating.
- OUT OF SCOPE #65 Cu 3/C 25 kV 100% 300, 600: Size not listed on any checked MV sheet at this rating (Okonite and Prysmian MV tables skip 300 and 600 kcmil; Southwire lists them only on a few sheets).
- OUT OF SCOPE #65 Cu 3/C 25 kV 133% 300, 600: Size not listed on any checked MV sheet at this rating (Okonite and Prysmian MV tables skip 300 and 600 kcmil; Southwire lists them only on a few sheets).
- OUT OF SCOPE #65 Cu 3/C 25 kV 133% 750, 1000: Not listed on any checked Southwire, Prysmian (incl. Encore/General Cable) or Okonite sheet for this construction and rating.
- OUT OF SCOPE #66 Al 3/C 5 kV 100% 2, 1, 1/0, 2/0, 3/0, 4/0, 250, 300, 350, 500, 600, 750: No 90 mil (5 kV 100%) sheet for this material/construction: only Southwire 46101 (Cu 1/C). Okonite and Prysmian publish 5/8 kV at 115 mil only.
- OUT OF SCOPE #47 Al 3/C 5 kV 100% 1000: No 90 mil (5 kV 100%) sheet for this material/construction: only Southwire 46101 (Cu 1/C). Okonite and Prysmian publish 5/8 kV at 115 mil only.
- OUT OF SCOPE #66 Al 3/C 5 kV 133% / 8 kV 100% 300, 600: Size not listed on any checked MV sheet at this rating (Okonite and Prysmian MV tables skip 300 and 600 kcmil; Southwire lists them only on a few sheets).
- OUT OF SCOPE #47 Al 3/C 5 kV 133% / 8 kV 100% 1000: Not listed on any checked Southwire, Prysmian (incl. Encore/General Cable) or Okonite sheet for this construction and rating.
- OUT OF SCOPE #66 Al 3/C 8 kV 133% 2, 1, 1/0, 2/0, 3/0, 4/0, 250, 300, 350, 500, 600, 750: 8 kV 133% (140 mil) is printed only by Okonite Sheet 2-7 (Cu 1/C, CPE) and by Prysmian CCW SPEC 9815 (3/C, Type MC-HL, excluded by spec section 4); nothing for this material/construction/size.
- OUT OF SCOPE #47 Al 3/C 8 kV 133% 1000: 8 kV 133% (140 mil) is printed only by Okonite Sheet 2-7 (Cu 1/C, CPE) and by Prysmian CCW SPEC 9815 (3/C, Type MC-HL, excluded by spec section 4); nothing for this material/construction/size.
- OUT OF SCOPE #67 Al 3/C 15 kV 100% 2, 1, 1/0, 2/0, 3/0, 4/0, 250, 350, 500, 750: Not listed on any checked Southwire, Prysmian (incl. Encore/General Cable) or Okonite sheet for this construction and rating.
- OUT OF SCOPE #67 Al 3/C 15 kV 100% 300, 600: Size not listed on any checked MV sheet at this rating (Okonite and Prysmian MV tables skip 300 and 600 kcmil; Southwire lists them only on a few sheets).
- OUT OF SCOPE #47 Al 3/C 15 kV 100% 1000: Not listed on any checked Southwire, Prysmian (incl. Encore/General Cable) or Okonite sheet for this construction and rating.
- OUT OF SCOPE #67 Al 3/C 15 kV 133% 300, 600: Size not listed on any checked MV sheet at this rating (Okonite and Prysmian MV tables skip 300 and 600 kcmil; Southwire lists them only on a few sheets).
- OUT OF SCOPE #47 Al 3/C 15 kV 133% 1000: Not listed on any checked Southwire, Prysmian (incl. Encore/General Cable) or Okonite sheet for this construction and rating.
- OUT OF SCOPE #68 Al 3/C 25 kV 100% 1, 1/0, 2/0, 3/0, 4/0, 250, 350, 500, 750, 1000: Not listed on any checked Southwire, Prysmian (incl. Encore/General Cable) or Okonite sheet for this construction and rating.
- OUT OF SCOPE #68 Al 3/C 25 kV 100% 300, 600: Size not listed on any checked MV sheet at this rating (Okonite and Prysmian MV tables skip 300 and 600 kcmil; Southwire lists them only on a few sheets).
- OUT OF SCOPE #68 Al 3/C 25 kV 133% 1, 1/0, 2/0, 3/0, 4/0, 250, 350, 500, 750, 1000: Not listed on any checked Southwire, Prysmian (incl. Encore/General Cable) or Okonite sheet for this construction and rating.
- OUT OF SCOPE #68 Al 3/C 25 kV 133% 300, 600: Size not listed on any checked MV sheet at this rating (Okonite and Prysmian MV tables skip 300 and 600 kcmil; Southwire lists them only on a few sheets).
- Prysmian 3/C EPR MV-105: Uniblend PVC SPEC 6255 (5/8 kV) and SPEC 6455 (15 kV 133%) from the Industrial catalog 8.2025 fill 1000 kcmil (lb/kft and kg/km weights agree on both rows). Tape thickness, strand count and Rdc are not printed.
- Spec split said Generic for non-15 kV 133% Cu; Southwire 46202/46205/46401/46405/46602 now provide vendor rows.
- `cond_strands` null on SPEC 6255, SPEC 6455: Strand count not listed.
- `ins_od_in` null on SPEC 6255, SPEC 6455: Sheet gives insulation diameter as a MIN/MAX range only (stored in ins_od_min_in/ins_od_max_in).
- `ins_shield_od_in` null on SPEC 6255, SPEC 6455: Not listed.
- `rdc_25C_ohm_kft` null on SPEC 6255, SPEC 6455: No DC resistance on this sheet.
- `shield_tape_thk_mil` null on SPEC 6255, SPEC 6455: Sheet states annealed copper tape, 25% overlap, but no tape thickness.

## M5: MV-105 EPR 1/C concentric neutral
Rows: 1 (all vendor). Vendor rows by sheet: Southwire SPEC 46352: 1.

- Primary (reference) vendor: Southwire. Southwire SPEC 46352 (the only PVC-jacketed concentric-neutral sheet found from the three vendors).
- Gap cells under the three-vendor rule: 0 filled from another vendor sheet (rows added 2026-11-25), 0 have a fill source not yet extracted, 177 are out of scope (user adds by CSV).
- OUT OF SCOPE #69 Cu 1/C 5 kV 100% 2, 1, 1/0, 2/0, 3/0, 4/0, 250, 300, 350, 500, 600, 750, 1000: No PVC-jacketed MV-105 EPR concentric-neutral sheet except Southwire 46352 (4/0 Cu 15 kV 133% only). Okonite URO-J tables are for the polyethylene (Okolene) jacket; FR-PVC is only an option without published dimensions. Prysmian/General Cable CN cables are PE-jacketed URD.
- OUT OF SCOPE #69 Cu 1/C 5 kV 133% / 8 kV 100% 2, 1, 1/0, 2/0, 3/0, 4/0, 250, 300, 350, 500, 600, 750, 1000: No PVC-jacketed MV-105 EPR concentric-neutral sheet except Southwire 46352 (4/0 Cu 15 kV 133% only). Okonite URO-J tables are for the polyethylene (Okolene) jacket; FR-PVC is only an option without published dimensions. Prysmian/General Cable CN cables are PE-jacketed URD.
- OUT OF SCOPE #69 Cu 1/C 8 kV 133% 2, 1, 1/0, 2/0, 3/0, 4/0, 250, 300, 350, 500, 600, 750, 1000: No PVC-jacketed MV-105 EPR concentric-neutral sheet except Southwire 46352 (4/0 Cu 15 kV 133% only). Okonite URO-J tables are for the polyethylene (Okolene) jacket; FR-PVC is only an option without published dimensions. Prysmian/General Cable CN cables are PE-jacketed URD.
- OUT OF SCOPE #70 Cu 1/C 15 kV 100% 2, 1, 1/0, 2/0, 3/0, 4/0, 250, 300, 350, 500, 600, 750, 1000: No PVC-jacketed MV-105 EPR concentric-neutral sheet except Southwire 46352 (4/0 Cu 15 kV 133% only). Okonite URO-J tables are for the polyethylene (Okolene) jacket; FR-PVC is only an option without published dimensions. Prysmian/General Cable CN cables are PE-jacketed URD.
- OUT OF SCOPE #70 Cu 1/C 15 kV 133% 2, 1, 1/0, 2/0, 3/0, 250, 300, 350, 500, 600, 750, 1000: No PVC-jacketed MV-105 EPR concentric-neutral sheet except Southwire 46352 (4/0 Cu 15 kV 133% only). Okonite URO-J tables are for the polyethylene (Okolene) jacket; FR-PVC is only an option without published dimensions. Prysmian/General Cable CN cables are PE-jacketed URD.
- OUT OF SCOPE #71 Cu 1/C 25 kV 100% 1, 1/0, 2/0, 3/0, 4/0, 250, 300, 350, 500, 600, 750, 1000: No PVC-jacketed MV-105 EPR concentric-neutral sheet except Southwire 46352 (4/0 Cu 15 kV 133% only). Okonite URO-J tables are for the polyethylene (Okolene) jacket; FR-PVC is only an option without published dimensions. Prysmian/General Cable CN cables are PE-jacketed URD.
- OUT OF SCOPE #71 Cu 1/C 25 kV 133% 1, 1/0, 2/0, 3/0, 4/0, 250, 300, 350, 500, 600, 750, 1000: No PVC-jacketed MV-105 EPR concentric-neutral sheet except Southwire 46352 (4/0 Cu 15 kV 133% only). Okonite URO-J tables are for the polyethylene (Okolene) jacket; FR-PVC is only an option without published dimensions. Prysmian/General Cable CN cables are PE-jacketed URD.
- OUT OF SCOPE #72 Al 1/C 5 kV 100% 2, 1, 1/0, 2/0, 3/0, 4/0, 250, 300, 350, 500, 600, 750, 1000: No PVC-jacketed MV-105 EPR concentric-neutral sheet except Southwire 46352 (4/0 Cu 15 kV 133% only). Okonite URO-J tables are for the polyethylene (Okolene) jacket; FR-PVC is only an option without published dimensions. Prysmian/General Cable CN cables are PE-jacketed URD.
- OUT OF SCOPE #72 Al 1/C 5 kV 133% / 8 kV 100% 2, 1, 1/0, 2/0, 3/0, 4/0, 250, 300, 350, 500, 600, 750, 1000: No PVC-jacketed MV-105 EPR concentric-neutral sheet except Southwire 46352 (4/0 Cu 15 kV 133% only). Okonite URO-J tables are for the polyethylene (Okolene) jacket; FR-PVC is only an option without published dimensions. Prysmian/General Cable CN cables are PE-jacketed URD.
- OUT OF SCOPE #72 Al 1/C 8 kV 133% 2, 1, 1/0, 2/0, 3/0, 4/0, 250, 300, 350, 500, 600, 750, 1000: No PVC-jacketed MV-105 EPR concentric-neutral sheet except Southwire 46352 (4/0 Cu 15 kV 133% only). Okonite URO-J tables are for the polyethylene (Okolene) jacket; FR-PVC is only an option without published dimensions. Prysmian/General Cable CN cables are PE-jacketed URD.
- OUT OF SCOPE #73 Al 1/C 15 kV 100% 2, 1, 1/0, 2/0, 3/0, 4/0, 250, 300, 350, 500, 600, 750, 1000: No PVC-jacketed MV-105 EPR concentric-neutral sheet except Southwire 46352 (4/0 Cu 15 kV 133% only). Okonite URO-J tables are for the polyethylene (Okolene) jacket; FR-PVC is only an option without published dimensions. Prysmian/General Cable CN cables are PE-jacketed URD.
- OUT OF SCOPE #73 Al 1/C 15 kV 133% 2, 1, 1/0, 2/0, 3/0, 4/0, 250, 300, 350, 500, 600, 750, 1000: No PVC-jacketed MV-105 EPR concentric-neutral sheet except Southwire 46352 (4/0 Cu 15 kV 133% only). Okonite URO-J tables are for the polyethylene (Okolene) jacket; FR-PVC is only an option without published dimensions. Prysmian/General Cable CN cables are PE-jacketed URD.
- OUT OF SCOPE #74 Al 1/C 25 kV 100% 1, 1/0, 2/0, 3/0, 4/0, 250, 300, 350, 500, 600, 750, 1000: No PVC-jacketed MV-105 EPR concentric-neutral sheet except Southwire 46352 (4/0 Cu 15 kV 133% only). Okonite URO-J tables are for the polyethylene (Okolene) jacket; FR-PVC is only an option without published dimensions. Prysmian/General Cable CN cables are PE-jacketed URD.
- OUT OF SCOPE #74 Al 1/C 25 kV 133% 1, 1/0, 2/0, 3/0, 4/0, 250, 300, 350, 500, 600, 750, 1000: No PVC-jacketed MV-105 EPR concentric-neutral sheet except Southwire 46352 (4/0 Cu 15 kV 133% only). Okonite URO-J tables are for the polyethylene (Okolene) jacket; FR-PVC is only an option without published dimensions. Prysmian/General Cable CN cables are PE-jacketed URD.
- Only one vendor row: Southwire SPEC 46352 publishes only 4/0 Cu, 18 × 14 AWG CN (1/3 neutral).
- Okonite URO-J (EPR, concentric neutral) sheets were reviewed and rejected: jacket is polyethylene (Okolene), which spec §4 excludes (PE/LLDPE not built in), and the sheets show no MV-105 listing.
- Strand count not printed on 46352.
- `cond_strands` null on SPEC 46352: Strand count not listed in the sheet table.

## M6: MV-105 TR-XLPE 1/C tape shield
Rows: 31 (all vendor). Vendor rows by sheet: Southwire SPEC 46106: 10, Southwire SPEC 46307: 12, Southwire SPEC 46514: 9.

- Primary (reference) vendor: Southwire. Southwire 46106/46307/46514.
- Gap cells under the three-vendor rule: 0 filled from another vendor sheet (rows added 2026-11-25), 0 have a fill source not yet extracted, 148 are out of scope (user adds by CSV).
- OUT OF SCOPE #75 Cu 1/C 5 kV 100% 2, 1, 1/0, 2/0, 3/0, 4/0, 250, 300, 350, 500, 600, 750, 1000: No 1/C TR-XLPE tape-shield MV-105 PVC sheet at this rating/size: Southwire TR-XLPE 1/C sheets are 46106 (5/8 kV Cu), 46307 (15 kV 133% Cu), 46514 (25 kV 133% Al); Prysmian has only SPEC 6562 (Al 25/35 kV, 1/0 AWG up); Okonite makes EPR only.
- OUT OF SCOPE #75 Cu 1/C 5 kV 133% / 8 kV 100% 3/0, 300, 600: No 1/C TR-XLPE tape-shield MV-105 PVC sheet at this rating/size: Southwire TR-XLPE 1/C sheets are 46106 (5/8 kV Cu), 46307 (15 kV 133% Cu), 46514 (25 kV 133% Al); Prysmian has only SPEC 6562 (Al 25/35 kV, 1/0 AWG up); Okonite makes EPR only.
- OUT OF SCOPE #75 Cu 1/C 8 kV 133% 2, 1, 1/0, 2/0, 3/0, 4/0, 250, 300, 350, 500, 600, 750, 1000: No 1/C TR-XLPE tape-shield MV-105 PVC sheet at this rating/size: Southwire TR-XLPE 1/C sheets are 46106 (5/8 kV Cu), 46307 (15 kV 133% Cu), 46514 (25 kV 133% Al); Prysmian has only SPEC 6562 (Al 25/35 kV, 1/0 AWG up); Okonite makes EPR only.
- OUT OF SCOPE #76 Cu 1/C 15 kV 100% 2, 1, 1/0, 2/0, 3/0, 4/0, 250, 300, 350, 500, 600, 750, 1000: No 1/C TR-XLPE tape-shield MV-105 PVC sheet at this rating/size: Southwire TR-XLPE 1/C sheets are 46106 (5/8 kV Cu), 46307 (15 kV 133% Cu), 46514 (25 kV 133% Al); Prysmian has only SPEC 6562 (Al 25/35 kV, 1/0 AWG up); Okonite makes EPR only.
- OUT OF SCOPE #76 Cu 1/C 15 kV 133% 300, 600: No 1/C TR-XLPE tape-shield MV-105 PVC sheet at this rating/size: Southwire TR-XLPE 1/C sheets are 46106 (5/8 kV Cu), 46307 (15 kV 133% Cu), 46514 (25 kV 133% Al); Prysmian has only SPEC 6562 (Al 25/35 kV, 1/0 AWG up); Okonite makes EPR only.
- OUT OF SCOPE #77 Cu 1/C 25 kV 100% 1, 1/0, 2/0, 3/0, 4/0, 250, 300, 350, 500, 600, 750, 1000: No 1/C TR-XLPE tape-shield MV-105 PVC sheet at this rating/size: Southwire TR-XLPE 1/C sheets are 46106 (5/8 kV Cu), 46307 (15 kV 133% Cu), 46514 (25 kV 133% Al); Prysmian has only SPEC 6562 (Al 25/35 kV, 1/0 AWG up); Okonite makes EPR only.
- OUT OF SCOPE #77 Cu 1/C 25 kV 133% 1, 1/0, 2/0, 3/0, 4/0, 250, 300, 350, 500, 600, 750, 1000: No 1/C TR-XLPE tape-shield MV-105 PVC sheet at this rating/size: Southwire TR-XLPE 1/C sheets are 46106 (5/8 kV Cu), 46307 (15 kV 133% Cu), 46514 (25 kV 133% Al); Prysmian has only SPEC 6562 (Al 25/35 kV, 1/0 AWG up); Okonite makes EPR only.
- OUT OF SCOPE #78 Al 1/C 5 kV 100% 2, 1, 1/0, 2/0, 3/0, 4/0, 250, 300, 350, 500, 600, 750, 1000: No 1/C TR-XLPE tape-shield MV-105 PVC sheet at this rating/size: Southwire TR-XLPE 1/C sheets are 46106 (5/8 kV Cu), 46307 (15 kV 133% Cu), 46514 (25 kV 133% Al); Prysmian has only SPEC 6562 (Al 25/35 kV, 1/0 AWG up); Okonite makes EPR only.
- OUT OF SCOPE #78 Al 1/C 5 kV 133% / 8 kV 100% 2, 1, 1/0, 2/0, 3/0, 4/0, 250, 300, 350, 500, 600, 750, 1000: No 1/C TR-XLPE tape-shield MV-105 PVC sheet at this rating/size: Southwire TR-XLPE 1/C sheets are 46106 (5/8 kV Cu), 46307 (15 kV 133% Cu), 46514 (25 kV 133% Al); Prysmian has only SPEC 6562 (Al 25/35 kV, 1/0 AWG up); Okonite makes EPR only.
- OUT OF SCOPE #78 Al 1/C 8 kV 133% 2, 1, 1/0, 2/0, 3/0, 4/0, 250, 300, 350, 500, 600, 750, 1000: No 1/C TR-XLPE tape-shield MV-105 PVC sheet at this rating/size: Southwire TR-XLPE 1/C sheets are 46106 (5/8 kV Cu), 46307 (15 kV 133% Cu), 46514 (25 kV 133% Al); Prysmian has only SPEC 6562 (Al 25/35 kV, 1/0 AWG up); Okonite makes EPR only.
- OUT OF SCOPE #79 Al 1/C 15 kV 100% 2, 1, 1/0, 2/0, 3/0, 4/0, 250, 300, 350, 500, 600, 750, 1000: No 1/C TR-XLPE tape-shield MV-105 PVC sheet at this rating/size: Southwire TR-XLPE 1/C sheets are 46106 (5/8 kV Cu), 46307 (15 kV 133% Cu), 46514 (25 kV 133% Al); Prysmian has only SPEC 6562 (Al 25/35 kV, 1/0 AWG up); Okonite makes EPR only.
- OUT OF SCOPE #79 Al 1/C 15 kV 133% 2, 1, 1/0, 2/0, 3/0, 4/0, 250, 300, 350, 500, 600, 750, 1000: No 1/C TR-XLPE tape-shield MV-105 PVC sheet at this rating/size: Southwire TR-XLPE 1/C sheets are 46106 (5/8 kV Cu), 46307 (15 kV 133% Cu), 46514 (25 kV 133% Al); Prysmian has only SPEC 6562 (Al 25/35 kV, 1/0 AWG up); Okonite makes EPR only.
- OUT OF SCOPE #80 Al 1/C 25 kV 100% 1, 1/0, 2/0, 3/0, 4/0, 250, 300, 350, 500, 600, 750, 1000: No 1/C TR-XLPE tape-shield MV-105 PVC sheet at this rating/size: Southwire TR-XLPE 1/C sheets are 46106 (5/8 kV Cu), 46307 (15 kV 133% Cu), 46514 (25 kV 133% Al); Prysmian has only SPEC 6562 (Al 25/35 kV, 1/0 AWG up); Okonite makes EPR only.
- OUT OF SCOPE #80 Al 1/C 25 kV 133% 1, 300, 600: No 1/C TR-XLPE tape-shield MV-105 PVC sheet at this rating/size: Southwire TR-XLPE 1/C sheets are 46106 (5/8 kV Cu), 46307 (15 kV 133% Cu), 46514 (25 kV 133% Al); Prysmian has only SPEC 6562 (Al 25/35 kV, 1/0 AWG up); Okonite makes EPR only.
- Prysmian Al TR-XLPE 25/35 kV (SPEC 6562, catalog p. 65) was checked: its 25 kV 133% sizes (1/0 AWG–1000 kcmil, no 300/600) are already covered by Southwire 46514, so it fills no gap.
- Excluded (outside scope): SW SPEC 46307 1250 kcmil (outside 14 AWG–1000 kcmil scope); SW SPEC 46307 1500 kcmil (outside 14 AWG–1000 kcmil scope); SW SPEC 46307 2000 kcmil (outside 14 AWG–1000 kcmil scope)

## Metric set: L7, L8, M7, M8, and the mm conduits

Rows: 243, all from Prysmian catalogs to IEC 60502 (README.md). Not built in, so the user adds them by CSV:

- L8 aluminum over 50 mm²: the conductors are sector-shaped, and the sheet prints no conductor diameter.
- M7 and M8 under 50 mm², and M8 over 300 mm²: not in the catalog.
- Cable with a copper wire screen: no Prysmian sheet for it has been read.
- M7 and M8 `shield_tape_thk_mil`, `shield_tape_overlap_pct`: not printed. 5 mil lapped 25% is used (`shield_tape_source`).
- M8 `jacket_thk_mil` null: not listed. The space counts as filler, which is on the safe side.
- `temp_emerg_C` null on all rows: no limit is taken from North American standards for these cables.
- Held back for an odd resistance: PRY-N2XSY-18_30-1x500 and PRY-RETENAX-AL-1x500 (CORRECTIONS.md).
- Conduits: steel, corrugated, and double-wall pipe. No maker's table with diameters and walls has been found yet.
