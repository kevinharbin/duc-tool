# CHECKS.md: spot checks against the PDF text

Method: for 3 randomly chosen vendor rows per family (seed 20261124; M5 has 1 vendor row), the cited PDF page was re-extracted with `pdftotext -layout`, the table line was located by catalog/stock number or size, and every numeric field in the JSON row was looked up on that line (thickness fields converted from inches are compared at inches). Rdc, MV insulation thickness and tape shield values were checked against the Table 2 line and the construction text. Southwire rows are also compared to the vendor's own Excel export of the same spec (sheets/sw_SPEC*.csv) for information; the PDF stays authoritative.

Run on 2026-11-25 (America/Chicago). Every fill row added on 2026-11-25 is checked in addition to the random sample.

**Result: 74/74 rows pass.**

## L1: LV 600 V THHN/THWN-2

- **PASS** `SW-10000-4_0` (Southwire SPEC 10000, sheets/sw_SPEC10000.pdf p2, rev Nov. 6, 2026)
  - PDF line (stored row_text, found on this line): `4/0 19 0.512 52 BK 8 0.618 653 719`
  - fields checked on line: cond_od_in=0.512, overall_od_in=0.618, weight_lb_kft=719, metal_weight_lb_kft=653, ins_thk_mil=52, jacket_thk_mil=8
  - Rdc25 0.051 ohm/kft in Table 2 line for 4/0: found
  - vendor Excel export cross-check (5 shared fields, first matching export row): all agree
- **PASS** `SW-10012-1000` (Southwire SPEC 10012, sheets/sw_SPEC10012.pdf p2, rev Dec. 31, 2024)
  - PDF line (stored row_text, found on this line): `1000 58 1.117 72 GY 10 1.224 941 1126`
  - fields checked on line: overall_od_in=1.224, weight_lb_kft=1126, metal_weight_lb_kft=941, cond_od_in(as printed)=1.117, ins_thk_mil=72, jacket_thk_mil=10
  - Rdc25 0.017 ohm/kft in Table 2 line for 1000: found; cond_od_in 1.06 is a vendor written correction of printed 1.117 (Southwire written correction received by Kevin Harbin 2026-11-25); layer sum 1.06 + 2 x 0.072 + 2 x 0.01 = 1.224 vs printed OD 1.224 (gap +0.000): ok
  - vendor Excel export cross-check (5 shared fields, first matching export row): all agree
- **PASS** `ENC-ALTHHN-8` (Encore Wire (a Prysmian company) , sheets/enc_al_thhn.pdf p1, rev Last Edit: 7/27/26)
  - PDF line (stored row_text, found on this line): `8 7 0.134 0.030 0.005 0.204 26`
  - fields checked on line: cond_od_in=0.134, overall_od_in=0.204, weight_lb_kft=26, ins_thk_mil(as in)=0.03, jacket_thk_mil(as in)=0.005
  - Rdc25 1.071 ohm/kft in Table 2 line for 8 (cross-sheet: sheets/sw_SPEC10015.pdf p3): found
- **PASS** `ENC-ALTHHN-3` (Encore Wire (a Prysmian company) , sheets/enc_al_thhn.pdf p1, rev Last Edit: 7/27/26)
  - PDF line (stored row_text, found on this line): `3 7 0.238 0.040 0.006 0.330 73`
  - fields checked on line: cond_od_in=0.238, overall_od_in=0.33, weight_lb_kft=73, ins_thk_mil(as in)=0.04, jacket_thk_mil(as in)=0.006
  - Rdc25 0.3365 ohm/kft is an engineer value (not vendor data): 0.403 at 75 C / 1.19755 = 0.3365: ok

## L2: LV XHHW-2

- **PASS** `SW-10005-12` (Southwire SPEC 10005, sheets/sw_SPEC10005.pdf p2, rev April 22, 2026)
  - PDF line (stored row_text, found on this line): `12 SOLID 0.081 30 BK 0.145 19 25`
  - fields checked on line: cond_od_in=0.081, overall_od_in=0.145, weight_lb_kft=25, metal_weight_lb_kft=19, ins_thk_mil=30
  - Rdc25 1.662 ohm/kft in Table 2 line for 12: found
  - vendor Excel export cross-check (4 shared fields, first matching export row): all agree
- **PASS** `SW-10015-8` (Southwire SPEC 10015, sheets/sw_SPEC10015.pdf p2, rev Jan. 7, 2026)
  - PDF line (stored row_text, found on this line): `8 7 0.134 45 GN 0.23 15 28`
  - fields checked on line: cond_od_in=0.134, overall_od_in=0.23, weight_lb_kft=28, metal_weight_lb_kft=15, ins_thk_mil=45
  - Rdc25 1.071 ohm/kft in Table 2 line for 8: found
  - fill row added 2026-11-25 (all fill rows are checked)
  - vendor Excel export cross-check (4 shared fields, first matching export row): all agree
- **PASS** `ENC-ALXHHW-3` (Encore Wire (a Prysmian company) , sheets/enc_al_xhhw.pdf p1, rev Last Edit: 7/22/2026)
  - PDF line (stored row_text, found on this line): `3 7 0.238 0.045 0.328 67`
  - fields checked on line: cond_od_in=0.238, overall_od_in=0.328, weight_lb_kft=67, ins_thk_mil(as in)=0.045
  - Rdc25 0.3365 ohm/kft is an engineer value (not vendor data): 0.403 at 75 C / 1.19755 = 0.3365: ok
  - fill row added 2026-11-25 (all fill rows are checked)
- **PASS** `SW-10014-1000` (Southwire SPEC 10014, sheets/sw_SPEC10014.pdf p2, rev Dec. 31, 2024)
  - PDF line (stored row_text, found on this line): `1000 58 1.117 80 1.277 1.228 942 1092`
  - fields checked on line: ins_od_in=1.277, overall_od_in=1.228, weight_lb_kft=1092, metal_weight_lb_kft=942, cond_od_in(as printed)=1.117, ins_thk_mil=80
  - Rdc25 0.017 ohm/kft in Table 2 line for 1000: found; cond_od_in 1.06 is applied by engineer direction (not vendor data for this sheet) of printed 1.117 (Kevin Harbin direction 2026-11-25, applying Southwire written correction for SPEC 10012 received by Kevin Harbin 2026-11-25); layer sum 1.06 + 2 x 0.08 + 2 x 0.0 = 1.22 vs printed OD 1.228 (gap +0.008): ok
  - vendor Excel export cross-check (4 shared fields, first matching export row): all agree

## L3: LV RHH/RHW-2/USE-2

- **PASS** `SW-10010-2` (Southwire SPEC 10010, sheets/sw_SPEC10010.pdf p2, rev Sept. 3, 2026)
  - PDF line (stored row_text, found on this line): `2 7 0.283 60 GY 0.409 204 237`
  - fields checked on line: cond_od_in=0.283, overall_od_in=0.409, weight_lb_kft=237, metal_weight_lb_kft=204, ins_thk_mil=60
  - Rdc25 0.162 ohm/kft in Table 2 line for 2: found
  - vendor Excel export cross-check (4 shared fields, first matching export row): all agree
- **PASS** `ENC-ALUSE2-8` (Encore Wire (a Prysmian company) , sheets/enc_al_use2.pdf p1, rev Last Edit: 7/27/26)
  - PDF line (stored row_text, found on this line): `8 7 0.134 0.060 0.254 32`
  - fields checked on line: cond_od_in=0.134, overall_od_in=0.254, weight_lb_kft=32, ins_thk_mil(as in)=0.06
  - Rdc25 1.071 ohm/kft in Table 2 line for 8 (cross-sheet: sheets/sw_SPEC10015.pdf p3): found
  - fill row added 2026-11-25 (all fill rows are checked)
- **PASS** `SW-10020-4_0` (Southwire SPEC 10020, sheets/sw_SPEC10020.pdf p2, rev Sept. 3, 2026)
  - PDF line (stored row_text, found on this line): `4/0 19 0.475 80 BK 0.643 199 269`
  - fields checked on line: cond_od_in=0.475, overall_od_in=0.643, weight_lb_kft=269, metal_weight_lb_kft=199, ins_thk_mil=80
  - Rdc25 0.084 ohm/kft in Table 2 line for 4/0: found
  - vendor Excel export cross-check (4 shared fields, first matching export row): all agree
- **PASS** `ENC-ALUSE2-3` (Encore Wire (a Prysmian company) , sheets/enc_al_use2.pdf p1, rev Last Edit: 7/27/26)
  - PDF line (stored row_text, found on this line): `3 7 0.238 0.060 0.358 78`
  - fields checked on line: cond_od_in=0.238, overall_od_in=0.358, weight_lb_kft=78, ins_thk_mil(as in)=0.06
  - Rdc25 0.3365 ohm/kft is an engineer value (not vendor data): 0.403 at 75 C / 1.19755 = 0.3365: ok
  - fill row added 2026-11-25 (all fill rows are checked)
- **PASS** `SW-45008-1000-TBA` (Southwire SPEC 45008, sheets/sw_SPEC45008.pdf p2, rev Dec. 31, 2024)
  - PDF line (stored row_text, found on this line): `TBA 1000 58 1.117 110 1.337 941 1180 BK`
  - fields checked on line: cond_od_in=1.117, overall_od_in=1.337, weight_lb_kft=1180, metal_weight_lb_kft=941, ins_thk_mil=110
  - Rdc25 0.017 ohm/kft in Table 2 line for 1000: found
  - fill row added 2026-11-25 (all fill rows are checked)
  - vendor Excel export cross-check (4 shared fields, first matching export row): all agree

## L4: LV TC-ER 3/C and 4/C

- **PASS** `SW-45264-500-671494` (Southwire SPEC 45264, sheets/sw_SPEC45264.pdf p2, rev Dec. 31, 2024)
  - PDF line (stored row_text, found on this line): `671494 500 3 34 0.736 65 1 x 250 110 2.214 1665 2486 BK`
  - fields checked on line: cond_od_in=0.736, overall_od_in=2.214, weight_lb_kft=2486, metal_weight_lb_kft=1665, ins_thk_mil=65, jacket_thk_mil=110
  - ground 1x250: found; Rdc25 0.036 ohm/kft in Table 2 line for 500: found
  - vendor Excel export cross-check (5 shared fields, first matching export row): all agree
- **PASS** `SW-45252-600-665768` (Southwire SPEC 45252, sheets/sw_SPEC45252.pdf p2, rev Oct. 1, 2026)
  - PDF line (stored row_text, found on this line): `665768 600 3 61 0.866 80 1 x 400 115 2.503 6860 7877 BK`
  - fields checked on line: cond_od_in=0.866, overall_od_in=2.503, weight_lb_kft=7877, metal_weight_lb_kft=6860, ins_thk_mil=80, jacket_thk_mil=115
  - ground 1x400: found; Rdc25 0.018 ohm/kft in Table 2 line for 600: found
  - vendor Excel export cross-check (5 shared fields, first matching export row): all agree
- **PASS** `PRY-4550-383870` (Prysmian SPEC 4550, sheets/pry_industrial_catalog_8.2025.pdf p28, rev Feb, 2025)
  - PDF line (stored row_text, found on this line): `383870* 3 12 7W 12 0.030 0.76 0.045 1.14 0.430 10.92 82 122 137 204`
  - fields checked on line: overall_od_in=0.43, weight_lb_kft=137, metal_weight_lb_kft=82, ins_thk_mil(as in)=0.03, jacket_thk_mil(as in)=0.045
  - ground 1x12: found
  - fill row added 2026-11-25 (all fill rows are checked)
- **PASS** `ENC-ALTRAY-3-3` (Encore Wire (a Prysmian company) , sheets/enc_al_tray_power_gg_xhhw.pdf p1, rev Last Edit: 5/21/24)
  - PDF line (stored row_text, found on this line): `3 3 4 7 6 AWG Insulated Green 7 0.080 0.080 0.925 1.023 430 523`
  - fields checked on line: overall_od_in=0.925, weight_lb_kft=430, jacket_thk_mil(as in)=0.08
  - ground 1x6: found; Rdc25 0.3365 ohm/kft is an engineer value (not vendor data): 0.403 at 75 C / 1.19755 = 0.3365: ok
  - fill row added 2026-11-25 (all fill rows are checked)
- **PASS** `ENC-ALTRAY-3-4` (Encore Wire (a Prysmian company) , sheets/enc_al_tray_power_gg_xhhw.pdf p1, rev Last Edit: 5/21/24)
  - PDF line (stored row_text, found on this line): `3 3 4 7 6 AWG Insulated Green 7 0.080 0.080 0.925 1.023 430 523`
  - fields checked on line: overall_od_in=1.023, weight_lb_kft=523, jacket_thk_mil(as in)=0.08
  - ground 1x6: found; Rdc25 0.3365 ohm/kft is an engineer value (not vendor data): 0.403 at 75 C / 1.19755 = 0.3365: ok
  - fill row added 2026-11-25 (all fill rows are checked)
- **PASS** `PRY-4550-383860` (Prysmian SPEC 4550, sheets/pry_industrial_catalog_8.2025.pdf p28, rev Feb, 2025)
  - PDF line (stored row_text, found on this line): `383860* 3 14 7W 14 0.030 0.76 0.045 1.14 0.390 9.91 53 79 116 173`
  - fields checked on line: overall_od_in=0.39, weight_lb_kft=116, metal_weight_lb_kft=53, ins_thk_mil(as in)=0.03, jacket_thk_mil(as in)=0.045
  - ground 1x14: found
  - fill row added 2026-11-25 (all fill rows are checked)
- **PASS** `PRY-4550-383880` (Prysmian SPEC 4550, sheets/pry_industrial_catalog_8.2025.pdf p28, rev Feb, 2025)
  - PDF line (stored row_text, found on this line): `383880* 3 10 7W 10 0.030 0.76 0.060 1.52 0.485 12.32 135 201 236 351`
  - fields checked on line: overall_od_in=0.485, weight_lb_kft=236, metal_weight_lb_kft=135, ins_thk_mil(as in)=0.03, jacket_thk_mil(as in)=0.06
  - ground 1x10: found
  - fill row added 2026-11-25 (all fill rows are checked)
- **PASS** `ENC-CUTC-300-3` (Encore Wire (a Prysmian company) , sheets/enc_cu_tc_xhhw_gg.pdf p2, rev Last Edit: 2/17/26)
  - PDF line (stored row_text, found on this line): `300 3 4 37 3 7 0.110 0.110 [ampacity columns omitted] 1.968 2.156 3843 4846`
  - fields checked on line: overall_od_in=1.968, weight_lb_kft=3843, jacket_thk_mil(as in)=0.11
  - ground 1x3: found
  - fill row added 2026-11-25 (all fill rows are checked)
- **PASS** `ENC-CUTC-300-4` (Encore Wire (a Prysmian company) , sheets/enc_cu_tc_xhhw_gg.pdf p2, rev Last Edit: 2/17/26)
  - PDF line (stored row_text, found on this line): `300 3 4 37 3 7 0.110 0.110 [ampacity columns omitted] 1.968 2.156 3843 4846`
  - fields checked on line: overall_od_in=2.156, weight_lb_kft=4846, jacket_thk_mil(as in)=0.11
  - ground 1x3: found
  - fill row added 2026-11-25 (all fill rows are checked)
- **PASS** `ENC-CUTC-400-4` (Encore Wire (a Prysmian company) , sheets/enc_cu_tc_xhhw_gg.pdf p2, rev Last Edit: 2/17/26)
  - PDF line (stored row_text, found on this line): `400 3 4 37 3 7 0.110 0.110 [ampacity columns omitted] 2.187 2.421 4857 6288`
  - fields checked on line: overall_od_in=2.421, weight_lb_kft=6288, jacket_thk_mil(as in)=0.11
  - ground 1x3: found
  - fill row added 2026-11-25 (all fill rows are checked)
- **PASS** `ENC-CUTRAYPC-14-4` (Encore Wire (a Prysmian company) , sheets/enc_cu_tray_pc_gg_xhhw.pdf p1, rev Last Edit: 5/21/24)
  - PDF line (stored row_text, found on this line): `14/4 14 AWG Green Insulated 0.045 [ampacity columns omitted] 0.456 133`
  - fields checked on line: overall_od_in=0.456, weight_lb_kft=133, jacket_thk_mil(as in)=0.045
  - ground 1x14: found
  - fill row added 2026-11-25 (all fill rows are checked)
- **PASS** `OKO-4-8-112-31-3805` (Okonite Section 4: Sheet 8, sheets/oko_4-8.pdf p3, rev None)
  - PDF line (stored row_text, found on this line): `112-31-3805 1000(61X) TC-ER 3 1/0 140 3.56 2.93 74.4 ─ 10894 11656`
  - fields checked on line: overall_od_in=2.93, weight_lb_kft=10894, jacket_thk_mil=140
  - ground 1x1/0: found; insulation 80 mil on the size-group line `112-31-3806 (507mm²) TC 4 80 ─ 140 3.56 3.25 82.6 ─`: found
  - fill row added 2026-11-25 (all fill rows are checked)
- **PASS** `OKO-4-8-112-31-3807` (Okonite Section 4: Sheet 8, sheets/oko_4-8.pdf p3, rev None)
  - PDF line (stored row_text, found on this line): `112-31-3807 TC-ER 4 1/0 140 3.56 3.25 82.6 ─ 14235 15168`
  - fields checked on line: overall_od_in=3.25, weight_lb_kft=14235, jacket_thk_mil=140
  - ground 1x1/0: found; insulation 80 mil on the size-group line `112-31-3806 (507mm²) TC 4 80 ─ 140 3.56 3.25 82.6 ─`: found
  - fill row added 2026-11-25 (all fill rows are checked)

## L5: LV MC feeder

- **PASS** `PRY-7510A-4_0-4_0-4_0-4_0-2` (Prysmian (General Cable) SPEC 7510A, sheets/pry_7510A.pdf p1, rev June, 2017)
  - PDF line (stored row_text, found on this line): `4/0-4/0-4/0-4/0-2* 0.055 1.40 1.43 36.3 1.72 43.7 1.84 46.7 0.060 1.52 859 1278 1489 2216 • Encased in co`
  - fields checked on line: overall_od_in=1.84, armor_od_in=1.72, weight_lb_kft=1489, metal_weight_lb_kft=859, ins_thk_mil(as in)=0.055, jacket_thk_mil(as in)=0.06
  - ground 1x2: found
- **PASS** `PRY-7510A-1-1-1-1-4` (Prysmian (General Cable) SPEC 7510A, sheets/pry_7510A.pdf p1, rev June, 2017)
  - PDF line (stored row_text, found on this line): `1-1-1-1-4* 0.055 1.40 1.03 26.2 1.32 33.5 1.42 36.1 0.050 1.27 354 527 779 1159 Additional appl`
  - fields checked on line: overall_od_in=1.42, armor_od_in=1.32, weight_lb_kft=779, metal_weight_lb_kft=354, ins_thk_mil(as in)=0.055, jacket_thk_mil(as in)=0.05
  - ground 1x4: found
- **PASS** `PRY-7500A-600-600-600-1` (Prysmian (General Cable) SPEC 7500A, sheets/pry_7500A.pdf p1, rev June, 2017)
  - PDF line (stored row_text, found on this line): `600-600-600-1* 0.080 2.03 2.10 53.3 2.39 60.7 1773 2639 2448 3643`
  - fields checked on line: overall_od_in=2.39, armor_od_in=2.39, weight_lb_kft=2448, metal_weight_lb_kft=1773, ins_thk_mil(as in)=0.08
  - ground 1x1: found
- **PASS** `ENC-ALMCPVC-3-3` (Encore Wire (a Prysmian company) , sheets/enc_al_mc_al_pvc_xhhw_gg.pdf p1, rev Last Edit: 4/20/23)
  - PDF line (stored row_text, found on this line): `3/3 7 0.045 6 7 0.045 1.012 0.050 1.112 474`
  - fields checked on line: overall_od_in=1.112, armor_od_in=1.012, weight_lb_kft=474, ins_thk_mil(as in)=0.045, jacket_thk_mil(as in)=0.05
  - ground 1x6: found; Rdc25 0.3365 ohm/kft is an engineer value (not vendor data): 0.403 at 75 C / 1.19755 = 0.3365: ok
  - fill row added 2026-11-25 (all fill rows are checked)
- **PASS** `ENC-ALMCPVC-3-4` (Encore Wire (a Prysmian company) , sheets/enc_al_mc_al_pvc_xhhw_gg.pdf p1, rev Last Edit: 4/20/23)
  - PDF line (stored row_text, found on this line): `3/4 7 0.045 6 7 0.045 1.110 0.050 1.210 565`
  - fields checked on line: overall_od_in=1.21, armor_od_in=1.11, weight_lb_kft=565, ins_thk_mil(as in)=0.045, jacket_thk_mil(as in)=0.05
  - ground 1x6: found; Rdc25 0.3365 ohm/kft is an engineer value (not vendor data): 0.403 at 75 C / 1.19755 = 0.3365: ok
  - fill row added 2026-11-25 (all fill rows are checked)
- **PASS** `SW-60345-1000-677592` (Southwire SPEC 60345, sheets/sw_SPEC60345.pdf p3, rev Feb. 5, 2025)
  - PDF line (stored row_text, found on this line): `677592◊ 1000 4 BK,RD,BE,WE 1.117 61 80 1x600 3.563 5660`
  - fields checked on line: cond_od_in=1.117, overall_od_in=3.563, armor_od_in=3.563, weight_lb_kft=5660, ins_thk_mil=80
  - ground 1x600: found; Rdc25 0.017 ohm/kft in Table 2 line for 1000: found
  - fill row added 2026-11-25 (all fill rows are checked)
  - vendor Excel export cross-check (3 shared fields, first matching export row): all agree

## L6: LV VFD TC-ER with symmetrical grounds

- **PASS** `PRY-10400-10400.00603312` (Prysmian SPEC 10400, sheets/pry_10400.pdf p1, rev November 2026)
  - PDF line (stored row_text, found on this line): `10400.00603312 3/C #6 45 3 - #12 80 0.97 701 75`
  - fields checked on line: overall_od_in=0.97, weight_lb_kft=701, ins_thk_mil=45, jacket_thk_mil=80
  - ground 3x12: found
- **PASS** `SW-45451-750-TBA` (Southwire SPEC 45451, sheets/sw_SPEC45451.pdf p2, rev Aug. 5, 2025)
  - PDF line (stored row_text, found on this line): `TBA 750 3 61 0.968 120 3 x 2/0 2.621 140 2.901 7235 9006 BK`
  - fields checked on line: cond_od_in=0.968, shield_od_in=2.621, overall_od_in=2.901, weight_lb_kft=9006, metal_weight_lb_kft=7235, ins_thk_mil=120, jacket_thk_mil=140
  - ground 3x2/0: found; tape 5 mil: found; Rdc25 0.014 ohm/kft in Table 2 line for 750: found
  - vendor Excel export cross-check (5 shared fields, first matching export row): all agree
- **PASS** `SW-45451-350-644340` (Southwire SPEC 45451, sheets/sw_SPEC45451.pdf p2, rev Aug. 5, 2025)
  - PDF line (stored row_text, found on this line): `644340◊ 350 3 37 0.661 105 3x2 1.879 115 2.109 4110 5098 BK`
  - fields checked on line: cond_od_in=0.661, shield_od_in=1.879, overall_od_in=2.109, weight_lb_kft=5098, metal_weight_lb_kft=4110, ins_thk_mil=105, jacket_thk_mil=115
  - ground 3x2: found; tape 5 mil: found; Rdc25 0.031 ohm/kft in Table 2 line for 350: found
  - vendor Excel export cross-check (5 shared fields, first matching export row): all agree
- **PASS** `OKO-4-30-112-31-6450` (Okonite Section 4: Sheet 30, sheets/oko_4-30.pdf p2, rev None)
  - PDF line (stored row_text, found on this line): `112-31-6450 1000(61X) 80 3#4 140 3.56 2.968 75.39 ─ 11126 11888`
  - fields checked on line: overall_od_in=2.968, weight_lb_kft=11126, ins_thk_mil=80, jacket_thk_mil=140
  - ground 3x4: found; tape 5 mil: found
  - fill row added 2026-11-25 (all fill rows are checked)

## M1: MV-105 EPR 1/C tape shield

- **PASS** `PRY-6355-17031.130205` (Prysmian SPEC 6355, sheets/pry_6355.pdf p1, rev November 2026)
  - PDF line (stored row_text, found on this line): `17031.130205 2 0.27 0.710 0.800 0.080 2.03 1.00 25.40 663 986 275 409 150 165 155 165 - - 3`
  - fields checked on line: cond_od_in=0.27, ins_od_min_in=0.71, ins_od_max_in=0.8, overall_od_in=1.0, weight_lb_kft=663, metal_weight_lb_kft=275, jacket_thk_mil(as in)=0.08
  - insulation 220 mil in text: found
- **PASS** `OKO-2-7-115-23-2943` (Okonite Section 2: Sheet 7, sheets/oko_2-7.pdf p2, rev None)
  - PDF line (stored row_text, found on this line): `115-23-2943 500 253.0 1.07 1.13 80 2.03 1.34 34.3 2180 2280`
  - fields checked on line: ins_od_in=1.07, ins_shield_od_in=1.13, overall_od_in=1.34, weight_lb_kft=2180, jacket_thk_mil=80
  - insulation 140 mil in text: found; tape 5 mil: found
  - fill row added 2026-11-25 (all fill rows are checked)
- **PASS** `OKO-2-7-115-23-2925` (Okonite Section 2: Sheet 7, sheets/oko_2-7.pdf p2, rev None)
  - PDF line (stored row_text, found on this line): `115-23-2925 1/0 53.5 0.67 0.73 60 1.52 0.89 22.6 680 735`
  - fields checked on line: ins_od_in=0.67, ins_shield_od_in=0.73, overall_od_in=0.89, weight_lb_kft=680, jacket_thk_mil=60
  - insulation 140 mil in text: found; tape 5 mil: found
  - fill row added 2026-11-25 (all fill rows are checked)
- **PASS** `OKO-2-7-115-23-2921` (Okonite Section 2: Sheet 7, sheets/oko_2-7.pdf p2, rev None)
  - PDF line (stored row_text, found on this line): `115-23-2921 2 33.6 0.60 0.66 60 1.52 0.82 20.8 525 565`
  - fields checked on line: ins_od_in=0.6, ins_shield_od_in=0.66, overall_od_in=0.82, weight_lb_kft=525, jacket_thk_mil=60
  - insulation 140 mil in text: found; tape 5 mil: found
  - fill row added 2026-11-25 (all fill rows are checked)
- **PASS** `OKO-2-7-115-23-2923` (Okonite Section 2: Sheet 7, sheets/oko_2-7.pdf p2, rev None)
  - PDF line (stored row_text, found on this line): `115-23-2923 1 42.4 0.63 0.69 60 1.52 0.85 21.6 595 650`
  - fields checked on line: ins_od_in=0.63, ins_shield_od_in=0.69, overall_od_in=0.85, weight_lb_kft=595, jacket_thk_mil=60
  - insulation 140 mil in text: found; tape 5 mil: found
  - fill row added 2026-11-25 (all fill rows are checked)
- **PASS** `OKO-2-7-115-23-2927` (Okonite Section 2: Sheet 7, sheets/oko_2-7.pdf p2, rev None)
  - PDF line (stored row_text, found on this line): `115-23-2927 2/0 67.4 0.71 0.77 80 2.03 0.97 24.6 830 885`
  - fields checked on line: ins_od_in=0.71, ins_shield_od_in=0.77, overall_od_in=0.97, weight_lb_kft=830, jacket_thk_mil=80
  - insulation 140 mil in text: found; tape 5 mil: found
  - fill row added 2026-11-25 (all fill rows are checked)
- **PASS** `OKO-2-7-115-23-2929` (Okonite Section 2: Sheet 7, sheets/oko_2-7.pdf p2, rev None)
  - PDF line (stored row_text, found on this line): `115-23-2929 3/0 85.0 0.75 0.81 80 2.03 1.02 25.9 965 1020`
  - fields checked on line: ins_od_in=0.75, ins_shield_od_in=0.81, overall_od_in=1.02, weight_lb_kft=965, jacket_thk_mil=80
  - insulation 140 mil in text: found; tape 5 mil: found
  - fill row added 2026-11-25 (all fill rows are checked)
- **PASS** `OKO-2-7-115-23-2931` (Okonite Section 2: Sheet 7, sheets/oko_2-7.pdf p2, rev None)
  - PDF line (stored row_text, found on this line): `115-23-2931 4/0 107.0 0.81 0.87 80 2.03 1.07 27.2 1130 1195`
  - fields checked on line: ins_od_in=0.81, ins_shield_od_in=0.87, overall_od_in=1.07, weight_lb_kft=1130, jacket_thk_mil=80
  - insulation 140 mil in text: found; tape 5 mil: found
  - fill row added 2026-11-25 (all fill rows are checked)
- **PASS** `OKO-2-7-115-23-2933` (Okonite Section 2: Sheet 7, sheets/oko_2-7.pdf p2, rev None)
  - PDF line (stored row_text, found on this line): `115-23-2933 250 127.0 0.86 0.92 80 2.03 1.13 28.7 1285 1365`
  - fields checked on line: ins_od_in=0.86, ins_shield_od_in=0.92, overall_od_in=1.13, weight_lb_kft=1285, jacket_thk_mil=80
  - insulation 140 mil in text: found; tape 5 mil: found
  - fill row added 2026-11-25 (all fill rows are checked)
- **PASS** `OKO-2-7-115-23-2937` (Okonite Section 2: Sheet 7, sheets/oko_2-7.pdf p2, rev None)
  - PDF line (stored row_text, found on this line): `115-23-2937 350 177.0 0.95 1.01 80 2.03 1.22 31.0 1645 1745`
  - fields checked on line: ins_od_in=0.95, ins_shield_od_in=1.01, overall_od_in=1.22, weight_lb_kft=1645, jacket_thk_mil=80
  - insulation 140 mil in text: found; tape 5 mil: found
  - fill row added 2026-11-25 (all fill rows are checked)
- **PASS** `OKO-2-7-115-23-2949` (Okonite Section 2: Sheet 7, sheets/oko_2-7.pdf p2, rev None)
  - PDF line (stored row_text, found on this line): `115-23-2949 750 380.0 1.25 1.31 80 2.03 1.52 38.6 3060 3235`
  - fields checked on line: ins_od_in=1.25, ins_shield_od_in=1.31, overall_od_in=1.52, weight_lb_kft=3060, jacket_thk_mil=80
  - insulation 140 mil in text: found; tape 5 mil: found
  - fill row added 2026-11-25 (all fill rows are checked)
- **PASS** `OKO-2-7-115-23-2951` (Okonite Section 2: Sheet 7, sheets/oko_2-7.pdf p2, rev None)
  - PDF line (stored row_text, found on this line): `115-23-2951 1000 507.0 1.40 1.46 80 2.03 1.66 42.2 3910 4085`
  - fields checked on line: ins_od_in=1.4, ins_shield_od_in=1.46, overall_od_in=1.66, weight_lb_kft=3910, jacket_thk_mil=80
  - insulation 140 mil in text: found; tape 5 mil: found
  - fill row added 2026-11-25 (all fill rows are checked)
- **PASS** `OKO-2-14-115-23-3198` (Okonite Section 2: Sheet 14, sheets/oko_2-14.pdf p2, rev None)
  - PDF line (stored row_text, found on this line): `115-23-3198 1 42.4 0.87 0.93 80 2.03 1.11 28.2 830 920`
  - fields checked on line: ins_od_in=0.87, ins_shield_od_in=0.93, overall_od_in=1.11, weight_lb_kft=830, jacket_thk_mil=80
  - insulation 260 mil in text: found; tape 5 mil: found
  - fill row added 2026-11-25 (all fill rows are checked)
- **PASS** `OKO-2-14-115-23-3202` (Okonite Section 2: Sheet 14, sheets/oko_2-14.pdf p2, rev None)
  - PDF line (stored row_text, found on this line): `115-23-3202 3/0 85.0 0.99 1.05 80 2.03 1.24 31.4 1185 1280`
  - fields checked on line: ins_od_in=0.99, ins_shield_od_in=1.05, overall_od_in=1.24, weight_lb_kft=1185, jacket_thk_mil=80
  - insulation 260 mil in text: found; tape 5 mil: found
  - fill row added 2026-11-25 (all fill rows are checked)
- **PASS** `OKO-2-14-115-23-3204` (Okonite Section 2: Sheet 14, sheets/oko_2-14.pdf p2, rev None)
  - PDF line (stored row_text, found on this line): `115-23-3204 350 177.0 1.19 1.25 80 2.03 1.44 36.6 1905 2050`
  - fields checked on line: ins_od_in=1.19, ins_shield_od_in=1.25, overall_od_in=1.44, weight_lb_kft=1905, jacket_thk_mil=80
  - insulation 260 mil in text: found; tape 5 mil: found
  - fill row added 2026-11-25 (all fill rows are checked)
- **PASS** `OKO-2-10-135-23-3011` (Okonite Section 2: Sheet 10, sheets/oko_2-10.pdf p2, rev None)
  - PDF line (stored row_text, found on this line): `135-23-3011 2 33.6 0.68 0.75 80 2.03 0.93 23.7 465 525`
  - fields checked on line: ins_od_in=0.68, ins_shield_od_in=0.75, overall_od_in=0.93, weight_lb_kft=465, jacket_thk_mil=80
  - insulation 175 mil in text: found; tape 5 mil: found
  - fill row added 2026-11-25 (all fill rows are checked)
- **PASS** `OKO-2-10-135-23-3013` (Okonite Section 2: Sheet 10, sheets/oko_2-10.pdf p2, rev None)
  - PDF line (stored row_text, found on this line): `135-23-3013 1 42.4 0.72 0.79 80 2.03 0.97 24.7 505 595`
  - fields checked on line: ins_od_in=0.72, ins_shield_od_in=0.79, overall_od_in=0.97, weight_lb_kft=505, jacket_thk_mil=80
  - insulation 175 mil in text: found; tape 5 mil: found
  - fill row added 2026-11-25 (all fill rows are checked)
- **PASS** `OKO-2-10-135-23-3015` (Okonite Section 2: Sheet 10, sheets/oko_2-10.pdf p2, rev None)
  - PDF line (stored row_text, found on this line): `135-23-3015 1/0 53.5 0.76 0.83 80 2.03 1.01 25.7 550 600`
  - fields checked on line: ins_od_in=0.76, ins_shield_od_in=0.83, overall_od_in=1.01, weight_lb_kft=550, jacket_thk_mil=80
  - insulation 175 mil in text: found; tape 5 mil: found
  - fill row added 2026-11-25 (all fill rows are checked)
- **PASS** `OKO-2-10-135-23-3017` (Okonite Section 2: Sheet 10, sheets/oko_2-10.pdf p2, rev None)
  - PDF line (stored row_text, found on this line): `135-23-3017 2/0 67.4 0.81 0.87 80 2.03 1.04 26.4 605 695`
  - fields checked on line: ins_od_in=0.81, ins_shield_od_in=0.87, overall_od_in=1.04, weight_lb_kft=605, jacket_thk_mil=80
  - insulation 175 mil in text: found; tape 5 mil: found
  - fill row added 2026-11-25 (all fill rows are checked)
- **PASS** `OKO-2-10-135-23-3019` (Okonite Section 2: Sheet 10, sheets/oko_2-10.pdf p2, rev None)
  - PDF line (stored row_text, found on this line): `135-23-3019 3/0 85.0 0.86 0.90 80 2.03 1.09 27.7 670 760`
  - fields checked on line: ins_od_in=0.86, ins_shield_od_in=0.9, overall_od_in=1.09, weight_lb_kft=670, jacket_thk_mil=80
  - insulation 175 mil in text: found; tape 5 mil: found
  - fill row added 2026-11-25 (all fill rows are checked)
- **PASS** `OKO-2-10-135-23-3021` (Okonite Section 2: Sheet 10, sheets/oko_2-10.pdf p2, rev None)
  - PDF line (stored row_text, found on this line): `135-23-3021 4/0 107.0 0.91 0.98 80 2.03 1.16 29.5 750 840`
  - fields checked on line: ins_od_in=0.91, ins_shield_od_in=0.98, overall_od_in=1.16, weight_lb_kft=750, jacket_thk_mil=80
  - insulation 175 mil in text: found; tape 5 mil: found
  - fill row added 2026-11-25 (all fill rows are checked)
- **PASS** `OKO-2-10-135-23-3023` (Okonite Section 2: Sheet 10, sheets/oko_2-10.pdf p2, rev None)
  - PDF line (stored row_text, found on this line): `135-23-3023 250 127.0 0.97 1.03 80 2.03 1.21 30.7 830 900`
  - fields checked on line: ins_od_in=0.97, ins_shield_od_in=1.03, overall_od_in=1.21, weight_lb_kft=830, jacket_thk_mil=80
  - insulation 175 mil in text: found; tape 5 mil: found
  - fill row added 2026-11-25 (all fill rows are checked)
- **PASS** `OKO-2-10-135-23-3027` (Okonite Section 2: Sheet 10, sheets/oko_2-10.pdf p2, rev None)
  - PDF line (stored row_text, found on this line): `135-23-3027 350 177.0 1.07 1.14 80 2.03 1.34 34.1 990 1100`
  - fields checked on line: ins_od_in=1.07, ins_shield_od_in=1.14, overall_od_in=1.34, weight_lb_kft=990, jacket_thk_mil=80
  - insulation 175 mil in text: found; tape 5 mil: found
  - fill row added 2026-11-25 (all fill rows are checked)
- **PASS** `OKO-2-10-135-23-3031` (Okonite Section 2: Sheet 10, sheets/oko_2-10.pdf p2, rev None)
  - PDF line (stored row_text, found on this line): `135-23-3031 500 253.0 1.20 1.26 80 2.03 1.44 36.5 1220 1330`
  - fields checked on line: ins_od_in=1.2, ins_shield_od_in=1.26, overall_od_in=1.44, weight_lb_kft=1220, jacket_thk_mil=80
  - insulation 175 mil in text: found; tape 5 mil: found
  - fill row added 2026-11-25 (all fill rows are checked)
- **PASS** `OKO-2-10-135-23-3035` (Okonite Section 2: Sheet 10, sheets/oko_2-10.pdf p2, rev None)
  - PDF line (stored row_text, found on this line): `135-23-3035 750 380.0 1.39 1.45 80 2.03 1.63 41.4 1600 1800`
  - fields checked on line: ins_od_in=1.39, ins_shield_od_in=1.45, overall_od_in=1.63, weight_lb_kft=1600, jacket_thk_mil=80
  - insulation 175 mil in text: found; tape 5 mil: found
  - fill row added 2026-11-25 (all fill rows are checked)
- **PASS** `OKO-2-10-135-23-3037` (Okonite Section 2: Sheet 10, sheets/oko_2-10.pdf p2, rev None)
  - PDF line (stored row_text, found on this line): `135-23-3037 1000 507.0 1.54 1.60 110 2.79 1.85 47.0 2040 2300`
  - fields checked on line: ins_od_in=1.54, ins_shield_od_in=1.6, overall_od_in=1.85, weight_lb_kft=2040, jacket_thk_mil=110
  - insulation 175 mil in text: found; tape 5 mil: found
  - fill row added 2026-11-25 (all fill rows are checked)
- **PASS** `SW-46303-2_0-TBA` (Southwire SPEC 46303, sheets/sw_SPEC46303.pdf p2, rev April 22, 2026)
  - PDF line (stored row_text, found on this line): `TBA 2/0 19 0.405 0.793 0.853 80 1.033 481 866 1064 12.4 2.5`
  - fields checked on line: cond_od_in=0.405, ins_od_in=0.793, ins_shield_od_in=0.853, overall_od_in=1.033, weight_lb_kft=866, metal_weight_lb_kft=481, jacket_thk_mil=80
  - insulation 175 mil in text: found; tape 5 mil: found; Rdc25 0.082 ohm/kft in Table 2 line for 2/0: found
  - fill row added 2026-11-25 (all fill rows are checked)
  - vendor Excel export cross-check (7 shared fields, first matching export row): all agree
- **PASS** `SW-46303-4_0-TBA` (Southwire SPEC 46303, sheets/sw_SPEC46303.pdf p2, rev April 22, 2026)
  - PDF line (stored row_text, found on this line): `TBA 4/0 19 0.512 0.9 0.96 80 1.14 732 1174 1692 13.7 3`
  - fields checked on line: cond_od_in=0.512, ins_od_in=0.9, ins_shield_od_in=0.96, overall_od_in=1.14, weight_lb_kft=1174, metal_weight_lb_kft=732, jacket_thk_mil=80
  - insulation 175 mil in text: found; tape 5 mil: found; Rdc25 0.051 ohm/kft in Table 2 line for 4/0: found
  - fill row added 2026-11-25 (all fill rows are checked)
  - vendor Excel export cross-check (7 shared fields, first matching export row): all agree
- **PASS** `SW-46303-300-TBA` (Southwire SPEC 46303, sheets/sw_SPEC46303.pdf p2, rev April 22, 2026)
  - PDF line (stored row_text, found on this line): `TBA 300 37 0.611 1.007 1.067 80 1.247 1014 1518 2400 15 3`
  - fields checked on line: cond_od_in=0.611, ins_od_in=1.007, ins_shield_od_in=1.067, overall_od_in=1.247, weight_lb_kft=1518, metal_weight_lb_kft=1014, jacket_thk_mil=80
  - insulation 175 mil in text: found; tape 5 mil: found; Rdc25 0.036 ohm/kft in Table 2 line for 300: found
  - fill row added 2026-11-25 (all fill rows are checked)
  - vendor Excel export cross-check (7 shared fields, first matching export row): all agree

## M2: MV-105 EPR 3/C tape shield

- **PASS** `SW-46602-250-672603` (Southwire SPEC 46602, sheets/sw_SPEC46602.pdf p2, rev March 16, 2026)
  - PDF line (stored row_text, found on this line): `672603 250 37 0.558 1.244 1.304 1x2 135 3.145 2879 5548 6000 22 4`
  - fields checked on line: cond_od_in=0.558, ins_od_in=1.244, ins_shield_od_in=1.304, overall_od_in=3.145, weight_lb_kft=5548, metal_weight_lb_kft=2879, jacket_thk_mil=135
  - ground 1x2: found; insulation 320 mil in text: found; tape 5 mil: found; Rdc25 0.043 ohm/kft in Table 2 line for 250: found
  - vendor Excel export cross-check (7 shared fields, first matching export row): all agree
- **PASS** `SW-46202-3_0-558171` (Southwire SPEC 46202, sheets/sw_SPEC46202.pdf p2, rev Oct. 23, 2026)
  - PDF line (stored row_text, found on this line): `558171 3/0 19 0.456 0.724 0.784 1x3 110 1.965 1941 2901 4027 13.8 2.5`
  - fields checked on line: cond_od_in=0.456, ins_od_in=0.724, ins_shield_od_in=0.784, overall_od_in=1.965, weight_lb_kft=2901, metal_weight_lb_kft=1941, jacket_thk_mil=110
  - ground 1x3: found; insulation 115 mil in text: found; tape 5 mil: found; Rdc25 0.064 ohm/kft in Table 2 line for 3/0: found
  - vendor Excel export cross-check (7 shared fields, first matching export row): all agree
- **PASS** `PRY-6255-15493.407505` (Prysmian SPEC 6255, sheets/pry_industrial_catalog_8.2025.pdf p52, rev Feb, 2025)
  - PDF line (stored row_text, found on this line): `15493.407505 1000 1.06 1.320 1.400 2/0 0.140 3.56 3.48 88.39 12601 18752 10070 14986`
  - fields checked on line: cond_od_in=1.06, ins_od_min_in=1.32, ins_od_max_in=1.4, overall_od_in=3.48, weight_lb_kft=12601, metal_weight_lb_kft=10070, jacket_thk_mil(as in)=0.14
  - ground 1x2/0: found; insulation 115 mil in text: found
  - fill row added 2026-11-25 (all fill rows are checked)
- **PASS** `SW-46203-1-TBA` (Southwire SPEC 46203, sheets/sw_SPEC46203.pdf p2, rev March 16, 2026)
  - PDF line (stored row_text, found on this line): `TBA 1 19 0.322 0.59 0.65 1x4 80 1.587 1074 1758 2008 11.1 2`
  - fields checked on line: cond_od_in=0.322, ins_od_in=0.59, ins_shield_od_in=0.65, overall_od_in=1.587, weight_lb_kft=1758, metal_weight_lb_kft=1074, jacket_thk_mil=80
  - ground 1x4: found; insulation 115 mil in text: found; tape 5 mil: found; Rdc25 0.128 ohm/kft in Table 2 line for 1: found
  - fill row added 2026-11-25 (all fill rows are checked)
  - vendor Excel export cross-check (7 shared fields, first matching export row): all agree
- **PASS** `PRY-6455-15493.447505` (Prysmian SPEC 6455, sheets/pry_industrial_catalog_8.2025.pdf p60, rev Feb, 2025)
  - PDF line (stored row_text, found on this line): `15493.447505 1000 1.06 1.520 1.610 2/0 0.140 3.56 3.86 98.04 13481 20062 10123 15064`
  - fields checked on line: cond_od_in=1.06, ins_od_min_in=1.52, ins_od_max_in=1.61, overall_od_in=3.86, weight_lb_kft=13481, metal_weight_lb_kft=10123, jacket_thk_mil(as in)=0.14
  - ground 1x2/0: found; insulation 220 mil in text: found
  - fill row added 2026-11-25 (all fill rows are checked)

## M5: MV-105 EPR 1/C concentric neutral

- **PASS** `SW-46352-4_0-655393` (Southwire SPEC 46352, sheets/sw_SPEC46352.pdf p2, rev Dec. 31, 2024)
  - PDF line (stored row_text, found on this line): `655393 4/0 0.512 0.989 1.080 18 x 14 80 1.357 876 1415 1693 16.3 4`
  - fields checked on line: cond_od_in=0.512, ins_od_in=0.989, ins_shield_od_in=1.08, overall_od_in=1.357, weight_lb_kft=1415, metal_weight_lb_kft=876, jacket_thk_mil=80
  - CN 18x14: found; insulation 220 mil in text: found; Rdc25 0.051 ohm/kft in Table 2 line for 4/0: found
  - vendor Excel export cross-check (7 shared fields, first matching export row): all agree

## M6: MV-105 TR-XLPE 1/C tape shield

- **PASS** `SW-46307-750-669891` (Southwire SPEC 46307, sheets/sw_SPEC46307.pdf p2, rev June 3, 2025)
  - PDF line (stored row_text, found on this line): `669891 750 61 0.968 1.464 1.524 110 1.764 2443 3245 6000 21.2 4.5`
  - fields checked on line: cond_od_in=0.968, ins_od_in=1.464, ins_shield_od_in=1.524, overall_od_in=1.764, weight_lb_kft=3245, metal_weight_lb_kft=2443, jacket_thk_mil=110
  - insulation 220 mil in text: found; tape 5 mil: found; Rdc25 0.014 ohm/kft in Table 2 line for 750: found
  - vendor Excel export cross-check (7 shared fields, first matching export row): all agree
- **PASS** `SW-46307-2_0-641179` (Southwire SPEC 46307, sheets/sw_SPEC46307.pdf p2, rev June 3, 2025)
  - PDF line (stored row_text, found on this line): `641179 2/0 19 0.405 0.884 0.944 80 1.124 493 893 1064 13.5 3`
  - fields checked on line: cond_od_in=0.405, ins_od_in=0.884, ins_shield_od_in=0.944, overall_od_in=1.124, weight_lb_kft=893, metal_weight_lb_kft=493, jacket_thk_mil=80
  - insulation 220 mil in text: found; tape 5 mil: found; Rdc25 0.082 ohm/kft in Table 2 line for 2/0: found
  - vendor Excel export cross-check (7 shared fields, first matching export row): all agree
- **PASS** `SW-46106-1000-TBA` (Southwire SPEC 46106, sheets/sw_SPEC46106.pdf p2, rev Jan. 5, 2026)
  - PDF line (stored row_text, found on this line): `TBA 1000 61 1.117 1.403 1.463 80 1.643 3208 3825 8000 19.7 4`
  - fields checked on line: cond_od_in=1.117, ins_od_in=1.403, ins_shield_od_in=1.463, overall_od_in=1.643, weight_lb_kft=3825, metal_weight_lb_kft=3208, jacket_thk_mil=80
  - insulation 115 mil in text: found; tape 5 mil: found; Rdc25 0.011 ohm/kft in Table 2 line for 1000: found
  - vendor Excel export cross-check (7 shared fields, first matching export row): all agree

## Full automated pass (all vendor rows)

Besides the spot checks above, `tools/fullcheck.py` re-extracted the cited page for every vendor row (686 rows: the 635 merged in PR #95 plus the 51 fill rows added 2026-11-25). For each row it confirmed two things: (a) the stored `row_text` appears verbatim (whitespace-normalised) on that page; where ampacity columns sit mid-row and were left out, each part before and after ` [ampacity columns omitted] ` appears on the page in order with at most 6 tokens between them; and (b) every stored diameter and weight value appears in that text. For the 51 fill rows it also confirmed insulation and jacket thickness (as printed in mil, or inches × 1000), or, where the insulation is printed once per section or size group, the section header or quoted group line on the page. Result: 686/686 rows, 0 mismatches. For SW-10012-1000 and SW-10014-1000, whose conductor diameter carries `cond_od_source`, the check confirms the printed 1.117 in is on the line and the stored value is 1.060 in. On the Prysmian fill rows (SPEC 4550, 6255, 6455) the lb/1000 ft and kg/km weight columns agree on every row (1 lb/1000 ft = 1.48816 kg/km). Rdc values were checked against the PDF Table 2 line when they were built (Southwire: `work/build.py`; SPEC 60322: `work/build_other.py`, parsed from its Table 2).

Known vendor-side inconsistencies. Values are kept exactly as printed and flagged in the row `notes` and in GAPS.md:
- SW SPEC 10014 1000 kcmil: the sheet prints conductor 1.117 in (the Cu value on SPEC 10006) and diameter over insulation 1.277 in (= 1.117 + 2 × 0.080), larger than the approximate OD 1.228 in. On 2026-11-25 Kevin Harbin directed that Southwire's written SPEC 10012 correction (1.060 in) be applied: `cond_od_in` 1.060 with `cond_od_source` kind engineer_direction (not vendor data for 10014); flag removed. Check: 1.060 + 2 × 0.080 = 1.220 in; OD 1.228 in is 0.008 in larger, within the 0.006–0.010 in the other sizes print. The printed 1.277 in insulation OD is kept and still exceeds the OD. SPEC 10015 1000 kcmil (no library row) prints the same numbers.
- SW SPEC 45451 1 AWG (stock 677367): diameter over shield 1.316 in > approximate OD 1.272 in.
- SW SPEC 10010 8 AWG: copper weight 95 lb/kft > total weight 69 lb/kft.
- SW SPEC 10000 8 AWG: the PDF gives conductor OD 0.143 in, but the vendor's own Excel export gives 0.142 in for some stock numbers. PDF kept.
- Layer sum more than 3% off the printed OD: SW 10005 14 AWG, SW 10020 700 kcmil, Encore MC 6/3, 2/3 and 2/4.
- Prysmian SPEC 6360 weights are not monotonic (1 AWG 488 < 2 AWG 518 lb/kft; 3/0 600 < 2/0 649 lb/kft).
- Okonite Sheet 2-10 (Al 15 kV 100%) 3/0 AWG, catalog 135-23-3019: diameter over screen 0.90 in is only 0.04 in over the 0.86 in diameter over insulation; every other size in that section prints 0.06–0.07 in. Kept as printed; noted in the row.
- SW SPEC 10012 1000 kcmil: the sheet prints conductor diameter 1.117 in (the Cu value on SPEC 10000). Southwire confirmed in writing to Kevin Harbin on 2026-11-25 that this is a typo; correct value 1.060 in (compact Al-8000). Stored 1.060 in with `cond_od_source`; flag removed. Check: 1.060 + 2 × 0.072 + 2 × 0.010 = 1.224 in = printed OD. The other SPEC 10012 sizes add up exactly to the printed OD.
- Other rows printing Al 1000 kcmil conductor 1.117 in, unchanged pending Kevin (what 1.060 in would do in brackets):
  - SW-45008-1000-TBA (1/C, unjacketed): 1.117 + 2 × 0.110 = 1.337 in = printed OD exactly [1.060: 1.280 in, 0.057 in short of the OD].
  - SW-46110-1000-560180 and SW-46311-1000-560124 (MV 1/C): diameter over insulation − (cond + 2 × insulation) = 0.011 in, against 0.038–0.070 in on the other sizes [1.060: 0.068 in, in line with 500–750 kcmil].
  - SW-46509-1000-TBA, SW-46510-1000-TBA, SW-46514-1000-TBA (MV 1/C): the same gap is 0.056 in, in line with 750 kcmil (0.056–0.068 in) [1.060: 0.113 in, an outlier].
  - SW-45264-1000-TBA (3/C TC-ER) and SW-60345-1000-677592 (4/C MC): multi-conductor; no single-layer check is possible.
- Prysmian fill rows (SPEC 4550, 6255, 6455): lb/1000 ft and kg/km columns agree on every row (1 lb/1000 ft = 1.48816 kg/km).
