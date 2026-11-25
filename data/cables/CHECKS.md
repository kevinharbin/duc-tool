# CHECKS.md: spot checks against the PDF text

Method: for 3 randomly chosen vendor rows per family (seed 20261124; M5 has 1 vendor row), the cited PDF page was re-extracted with `pdftotext -layout`, the table line was located by catalog/stock number or size, and every numeric field in the JSON row was looked up on that line (thickness fields converted from inches are compared at inches). Rdc, MV insulation thickness and tape shield values were checked against the Table 2 line and the construction text. Southwire rows are also compared to the vendor's own Excel export of the same spec (sheets/sw_SPEC*.csv) for information; the PDF stays authoritative.

Run on 2026-11-24 (America/New_York).

**Result: 29/29 rows pass.**

## L1: LV 600 V THHN/THWN-2

- **PASS** `SW-10000-4_0` (Southwire SPEC 10000, sheets/sw_SPEC10000.pdf p2, rev Nov. 6, 2026)
  - PDF line: `4/0 19 0.512 52 BK 8 0.618 653 719`
  - fields checked on line: cond_od_in=0.512, overall_od_in=0.618, weight_lb_kft=719, metal_weight_lb_kft=653, ins_thk_mil=52, jacket_thk_mil=8
  - Rdc25 0.051 ohm/kft in Table 2 line for 4/0: found
  - vendor Excel export cross-check (5 shared fields, first matching export row): all agree
- **PASS** `SW-10012-1000` (Southwire SPEC 10012, sheets/sw_SPEC10012.pdf p2, rev Dec. 31, 2024)
  - PDF line: `1000 58 1.117 72 GY 10 1.224 941 1126`
  - fields checked on line: cond_od_in=1.117, overall_od_in=1.224, weight_lb_kft=1126, metal_weight_lb_kft=941, ins_thk_mil=72, jacket_thk_mil=10
  - Rdc25 0.017 ohm/kft in Table 2 line for 1000: found
  - vendor Excel export cross-check (5 shared fields, first matching export row): all agree
- **PASS** `ENC-ALTHHN-8` (Encore Wire (a Prysmian company) , sheets/enc_al_thhn.pdf p1, rev Last Edit: 7/27/26)
  - PDF line: `8 7 0.134 0.030 0.005 0.204 26 40 45 500' 1000' 2500' 5000' Reels`
  - fields checked on line: cond_od_in=0.134, overall_od_in=0.204, weight_lb_kft=26, ins_thk_mil(as in)=0.03, jacket_thk_mil(as in)=0.005
  - Rdc25 1.071 ohm/kft in Table 2 line for 8 (cross-sheet: sheets/sw_SPEC10015.pdf p3): found
- **PASS** `ENC-ALTHHN-3` (Encore Wire (a Prysmian company) , sheets/enc_al_thhn.pdf p1, rev Last Edit: 7/27/26)
  - PDF line: `3 7 0.238 0.040 0.006 0.330 73 75 85 500' 1000' 2500' 5000' Reels`
  - fields checked on line: cond_od_in=0.238, overall_od_in=0.33, weight_lb_kft=73, ins_thk_mil(as in)=0.04, jacket_thk_mil(as in)=0.006
  - Rdc25 0.3365 ohm/kft is an engineer value (not vendor data): 0.403 at 75 C / 1.19755 = 0.3365: ok

## L2: LV XHHW-2

- **PASS** `SW-10005-12` (Southwire SPEC 10005, sheets/sw_SPEC10005.pdf p2, rev April 22, 2026)
  - PDF line: `12 SOLID 0.081 30 BK 0.145 19 25`
  - fields checked on line: cond_od_in=0.081, overall_od_in=0.145, weight_lb_kft=25, metal_weight_lb_kft=19, ins_thk_mil=30
  - Rdc25 1.662 ohm/kft in Table 2 line for 12: found
  - vendor Excel export cross-check (4 shared fields, first matching export row): all agree
- **PASS** `SW-10006-4` (Southwire SPEC 10006, sheets/sw_SPEC10006.pdf p3, rev Oct. 21, 2026)
  - PDF line: `4 7 0.225 45 BK 0.321 128 148`
  - fields checked on line: cond_od_in=0.225, overall_od_in=0.321, weight_lb_kft=148, metal_weight_lb_kft=128, ins_thk_mil=45
  - Rdc25 0.258 ohm/kft in Table 2 line for 4: found
  - vendor Excel export cross-check (4 shared fields, first matching export row): all agree
- **PASS** `SW-10014-600` (Southwire SPEC 10014, sheets/sw_SPEC10014.pdf p2, rev Dec. 31, 2024)
  - PDF line: `600 37 0.813 80 0.973 0.981 565 681`
  - fields checked on line: cond_od_in=0.813, ins_od_in=0.973, overall_od_in=0.981, weight_lb_kft=681, metal_weight_lb_kft=565, ins_thk_mil=80
  - Rdc25 0.03 ohm/kft in Table 2 line for 600: found
  - vendor Excel export cross-check (4 shared fields, first matching export row): all agree

## L3: LV RHH/RHW-2/USE-2

- **PASS** `SW-10020-4_0` (Southwire SPEC 10020, sheets/sw_SPEC10020.pdf p2, rev Sept. 3, 2026)
  - PDF line: `4/0 19 0.475 80 BK 0.643 199 269`
  - fields checked on line: cond_od_in=0.475, overall_od_in=0.643, weight_lb_kft=269, metal_weight_lb_kft=199, ins_thk_mil=80
  - Rdc25 0.084 ohm/kft in Table 2 line for 4/0: found
  - vendor Excel export cross-check (4 shared fields, first matching export row): all agree
- **PASS** `SW-10020-300` (Southwire SPEC 10020, sheets/sw_SPEC10020.pdf p2, rev Sept. 3, 2026)
  - PDF line: `300 35 0.57 95 BK 0.77 282 381`
  - fields checked on line: cond_od_in=0.57, overall_od_in=0.77, weight_lb_kft=381, metal_weight_lb_kft=282, ins_thk_mil=95
  - Rdc25 0.059 ohm/kft in Table 2 line for 300: found
  - vendor Excel export cross-check (4 shared fields, first matching export row): all agree
- **PASS** `SW-10010-1_0` (Southwire SPEC 10010, sheets/sw_SPEC10010.pdf p2, rev Sept. 3, 2026)
  - PDF line: `1/0 19 0.362 80 BK 0.528 325 380`
  - fields checked on line: cond_od_in=0.362, overall_od_in=0.528, weight_lb_kft=380, metal_weight_lb_kft=325, ins_thk_mil=80
  - Rdc25 0.102 ohm/kft in Table 2 line for 1/0: found
  - vendor Excel export cross-check (4 shared fields, first matching export row): all agree

## L4: LV TC-ER 3/C and 4/C

- **PASS** `SW-45264-250-646667` (Southwire SPEC 45264, sheets/sw_SPEC45264.pdf p2, rev Dec. 31, 2024)
  - PDF line: `646667 250 3 22 0.52 65 1x1 80 1.586 793 1266 BK`
  - fields checked on line: cond_od_in=0.52, overall_od_in=1.586, weight_lb_kft=1266, metal_weight_lb_kft=793, ins_thk_mil=65, jacket_thk_mil=80
  - ground 1x1: found; Rdc25 0.07 ohm/kft in Table 2 line for 250: found
  - vendor Excel export cross-check (5 shared fields, first matching export row): all agree
- **PASS** `SW-45264-3_0-599619` (Southwire SPEC 45264, sheets/sw_SPEC45264.pdf p2, rev Dec. 31, 2024)
  - PDF line: `599619 3/0 3 15 0.423 55 1x4 80 1.337 519 881 BK`
  - fields checked on line: cond_od_in=0.423, overall_od_in=1.337, weight_lb_kft=881, metal_weight_lb_kft=519, ins_thk_mil=55, jacket_thk_mil=80
  - ground 1x4: found; Rdc25 0.105 ohm/kft in Table 2 line for 3/0: found
  - vendor Excel export cross-check (5 shared fields, first matching export row): all agree
- **PASS** `SW-45265-6-TBA` (Southwire SPEC 45265, sheets/sw_SPEC45265.pdf p2, rev April 14, 2025)
  - PDF line: `TBA 6 4 7 0.169 45 1x8 60 0.753 119 262 BK`
  - fields checked on line: cond_od_in=0.169, overall_od_in=0.753, weight_lb_kft=262, metal_weight_lb_kft=119, ins_thk_mil=45, jacket_thk_mil=60
  - ground 1x8: found; Rdc25 0.674 ohm/kft in Table 2 line for 6: found
  - vendor Excel export cross-check (5 shared fields, first matching export row): all agree

## L5: LV MC feeder

- **PASS** `PRY-7500A-600-600-600-1` (Prysmian (General Cable) SPEC 7500A, sheets/pry_7500A.pdf p1, rev June, 2017)
  - PDF line: `Applications: 600-600-600-1* 0.080 2.03 2.10 53.3 2.39 60.7 1773 2639 2448 3643`
  - fields checked on line: overall_od_in=2.39, armor_od_in=2.39, weight_lb_kft=2448, metal_weight_lb_kft=1773, ins_thk_mil(as in)=0.08
  - ground 1x1: found
- **PASS** `ENC-CUMCPVC-750-3` (Encore Wire (a Prysmian company) , sheets/encore_cu_mc_al_pvc_xhhw.pdf p2, rev None)
  - PDF line: `750-3 Stranded 1 AWG Bare 2.631 2.781 0.075 8015 475 535 1000' Reels`
  - fields checked on line: overall_od_in=2.781, armor_od_in=2.631, weight_lb_kft=8015, jacket_thk_mil(as in)=0.075
  - ground 1x1: found
- **PASS** `ENC-CUMCPVC-14-3` (Encore Wire (a Prysmian company) , sheets/encore_cu_mc_al_pvc_xhhw.pdf p1, rev None)
  - PDF line: `14/3 Stranded 14 AWG 0.498 0.598 0.050 175 20 25 250' 1000'`
  - fields checked on line: overall_od_in=0.598, armor_od_in=0.498, weight_lb_kft=175, jacket_thk_mil(as in)=0.05
  - ground 1x14: found

## L6: LV VFD TC-ER with symmetrical grounds

- **PASS** `SW-45451-4-569389` (Southwire SPEC 45451, sheets/sw_SPEC45451.pdf p2, rev Aug. 5, 2025)
  - PDF line: `569389◊ 4 3 7 0.225 70 3 x 12 0.825 80 0.985 547 815 BK`
  - fields checked on line: cond_od_in=0.225, shield_od_in=0.825, overall_od_in=0.985, weight_lb_kft=815, metal_weight_lb_kft=547, ins_thk_mil=70, jacket_thk_mil=80
  - ground 3x12: found; tape 5 mil: found; Rdc25 0.258 ohm/kft in Table 2 line for 4: found
  - vendor Excel export cross-check (5 shared fields, first matching export row): all agree
- **PASS** `SW-45451-8-569388` (Southwire SPEC 45451, sheets/sw_SPEC45451.pdf p2, rev Aug. 5, 2025)
  - PDF line: `569388◊ 8 3 7 0.141 70 3 x 14 0.652 60 0.772 270 456 BK`
  - fields checked on line: cond_od_in=0.141, shield_od_in=0.652, overall_od_in=0.772, weight_lb_kft=456, metal_weight_lb_kft=270, ins_thk_mil=70, jacket_thk_mil=60
  - ground 3x14: found; tape 5 mil: found; Rdc25 0.653 ohm/kft in Table 2 line for 8: found
  - vendor Excel export cross-check (5 shared fields, first matching export row): all agree
- **PASS** `PRY-10400-10400.00803314` (Prysmian SPEC 10400, sheets/pry_10400.pdf p1, rev November 2026)
  - PDF line: `10400.00803314 3/C #8 45 3 - #14 80 0.89 542 55`
  - fields checked on line: overall_od_in=0.89, weight_lb_kft=542, ins_thk_mil=45, jacket_thk_mil=80
  - ground 3x14: found

## M1: MV-105 EPR 1/C tape shield

- **PASS** `SW-46102-2_0-955013` (Southwire SPEC 46102, sheets/sw_SPEC46102.pdf p2, rev Jan. 5, 2026)
  - PDF line: `955013◊ 2/0 19 0.405 0.674 0.734 80 0.914 476 749 1064 11 2.5`
  - fields checked on line: cond_od_in=0.405, ins_od_in=0.674, ins_shield_od_in=0.734, overall_od_in=0.914, weight_lb_kft=749, metal_weight_lb_kft=476, jacket_thk_mil=80
  - insulation 115 mil in text: found; tape 5 mil: found; Rdc25 0.082 ohm/kft in Table 2 line for 2/0: found
  - vendor Excel export cross-check (7 shared fields, first matching export row): all agree
- **PASS** `SW-46502-4_0-644618` (Southwire SPEC 46502, sheets/sw_SPEC46502.pdf p2, rev Dec. 31, 2024)
  - PDF line: `644618 4/0 19 0.512 1.19 1.25 80 1.43 759 1472 1692 17.2 3.5`
  - fields checked on line: cond_od_in=0.512, ins_od_in=1.19, ins_shield_od_in=1.25, overall_od_in=1.43, weight_lb_kft=1472, metal_weight_lb_kft=759, jacket_thk_mil=80
  - insulation 320 mil in text: found; tape 5 mil: found; Rdc25 0.051 ohm/kft in Table 2 line for 4/0: found
  - vendor Excel export cross-check (7 shared fields, first matching export row): all agree
- **PASS** `SW-46302-350-956037` (Southwire SPEC 46302, sheets/sw_SPEC46302.pdf p2, rev Nov. 11, 2026)
  - PDF line: `956037◊ 350 37 0.661 1.147 1.207 80 1.387 1183 1780 2800 16.6 3.5`
  - fields checked on line: cond_od_in=0.661, ins_od_in=1.147, ins_shield_od_in=1.207, overall_od_in=1.387, weight_lb_kft=1780, metal_weight_lb_kft=1183, jacket_thk_mil=80
  - insulation 220 mil in text: found; tape 5 mil: found; Rdc25 0.031 ohm/kft in Table 2 line for 350: found
  - vendor Excel export cross-check (7 shared fields, first matching export row): all agree

## M2: MV-105 EPR 3/C tape shield

- **PASS** `SW-46602-250-672603` (Southwire SPEC 46602, sheets/sw_SPEC46602.pdf p2, rev March 16, 2026)
  - PDF line: `672603 250 37 0.558 1.244 1.304 1x2 135 3.145 2879 5548 6000 22 4`
  - fields checked on line: cond_od_in=0.558, ins_od_in=1.244, ins_shield_od_in=1.304, overall_od_in=3.145, weight_lb_kft=5548, metal_weight_lb_kft=2879, jacket_thk_mil=135
  - ground 1x2: found; insulation 320 mil in text: found; tape 5 mil: found; Rdc25 0.043 ohm/kft in Table 2 line for 250: found
  - vendor Excel export cross-check (7 shared fields, first matching export row): all agree
- **PASS** `SW-46202-1_0-956300` (Southwire SPEC 46202, sheets/sw_SPEC46202.pdf p2, rev Oct. 23, 2026)
  - PDF line: `956300◊ 1/0 19 0.362 0.63 0.69 1x4 110 1.762 1289 2149 2534 12.3 2`
  - fields checked on line: cond_od_in=0.362, ins_od_in=0.63, ins_shield_od_in=0.69, overall_od_in=1.762, weight_lb_kft=2149, metal_weight_lb_kft=1289, jacket_thk_mil=110
  - ground 1x4: found; insulation 115 mil in text: found; tape 5 mil: found; Rdc25 0.102 ohm/kft in Table 2 line for 1/0: found
  - vendor Excel export cross-check (7 shared fields, first matching export row): all agree
- **PASS** `SW-46405-350-668903` (Southwire SPEC 46405, sheets/sw_SPEC46405.pdf p2, rev March 16, 2026)
  - PDF line: `668903 350 35 0.616 1.102 1.162 1x3 135 2.838 464 999 3524 6300 19.9 3.5`
  - fields checked on line: cond_od_in=0.616, ins_od_in=1.102, ins_shield_od_in=1.162, overall_od_in=2.838, weight_lb_kft=3524, metal_weight_lb_kft=999, jacket_thk_mil=135
  - ground 1x3: found; insulation 220 mil in text: found; tape 5 mil: found; Rdc25 0.051 ohm/kft in Table 2 line for 350: found
  - vendor Excel export cross-check (7 shared fields, first matching export row): all agree

## M5: MV-105 EPR 1/C concentric neutral

- **PASS** `SW-46352-4_0-655393` (Southwire SPEC 46352, sheets/sw_SPEC46352.pdf p2, rev Dec. 31, 2024)
  - PDF line: `655393 4/0 0.512 0.989 1.080 18 x 14 80 1.357 876 1415 1693 16.3 4`
  - fields checked on line: cond_od_in=0.512, ins_od_in=0.989, ins_shield_od_in=1.08, overall_od_in=1.357, weight_lb_kft=1415, metal_weight_lb_kft=876, jacket_thk_mil=80
  - CN 18x14: found; insulation 220 mil in text: found; Rdc25 0.051 ohm/kft in Table 2 line for 4/0: found
  - vendor Excel export cross-check (7 shared fields, first matching export row): all agree

## M6: MV-105 TR-XLPE 1/C tape shield

- **PASS** `SW-46307-350-673425` (Southwire SPEC 46307, sheets/sw_SPEC46307.pdf p2, rev June 3, 2025)
  - PDF line: `673425 350 37 0.661 1.147 1.207 80 1.387 1182 1717 2800 16.6 3.5`
  - fields checked on line: cond_od_in=0.661, ins_od_in=1.147, ins_shield_od_in=1.207, overall_od_in=1.387, weight_lb_kft=1717, metal_weight_lb_kft=1182, jacket_thk_mil=80
  - insulation 220 mil in text: found; tape 5 mil: found; Rdc25 0.031 ohm/kft in Table 2 line for 350: found
  - vendor Excel export cross-check (7 shared fields, first matching export row): all agree
- **PASS** `SW-46106-750-TBA` (Southwire SPEC 46106, sheets/sw_SPEC46106.pdf p2, rev Jan. 5, 2026)
  - PDF line: `TBA 750 61 0.968 1.254 1.314 80 1.494 2424 2974 6000 17.9 4`
  - fields checked on line: cond_od_in=0.968, ins_od_in=1.254, ins_shield_od_in=1.314, overall_od_in=1.494, weight_lb_kft=2974, metal_weight_lb_kft=2424, jacket_thk_mil=80
  - insulation 115 mil in text: found; tape 5 mil: found; Rdc25 0.014 ohm/kft in Table 2 line for 750: found
  - vendor Excel export cross-check (7 shared fields, first matching export row): all agree
- **PASS** `SW-46106-1_0-673356` (Southwire SPEC 46106, sheets/sw_SPEC46106.pdf p2, rev Jan. 5, 2026)
  - PDF line: `673356 1/0 19 0.362 0.63 0.69 80 0.87 390 626 844 10.4 2`
  - fields checked on line: cond_od_in=0.362, ins_od_in=0.63, ins_shield_od_in=0.69, overall_od_in=0.87, weight_lb_kft=626, metal_weight_lb_kft=390, jacket_thk_mil=80
  - insulation 115 mil in text: found; tape 5 mil: found; Rdc25 0.102 ohm/kft in Table 2 line for 1/0: found
  - vendor Excel export cross-check (7 shared fields, first matching export row): all agree


## Full automated pass (all vendor rows)

Besides the random spot checks above, `work/fullcheck.py` re-extracted the cited page for every vendor row (635 rows, including the 2 Encore Al THHN rows added 2026-11-25). For each row it confirmed two things: (a) the stored `row_text` appears verbatim (whitespace-normalised) on that page, and (b) every stored diameter and weight value appears in that line. Result: 635/635 rows, 0 mismatches. Rdc values were checked against the PDF Table 2 line when they were built (Southwire: `work/build.py`; SPEC 60322: `work/build_other.py`, parsed from its Table 2).

Known vendor-side inconsistencies. Values are kept exactly as printed and flagged in the row `notes` and in GAPS.md:
- SW SPEC 10014 1000 kcmil: diameter over insulation 1.277 in > approximate OD 1.228 in.
- SW SPEC 45451 1 AWG (stock 677367): diameter over shield 1.316 in > approximate OD 1.272 in.
- SW SPEC 10010 8 AWG: copper weight 95 lb/kft > total weight 69 lb/kft.
- SW SPEC 10000 8 AWG: the PDF gives conductor OD 0.143 in, but the vendor's own Excel export gives 0.142 in for some stock numbers. PDF kept.
- Layer sum more than 3% off the printed OD: SW 10012 1000 kcmil, SW 10005 14 AWG, SW 10014 1000 kcmil, SW 10020 700 kcmil, Encore MC 6/3, 2/3 and 2/4.
- Prysmian SPEC 6360 weights are not monotonic (1 AWG 488 < 2 AWG 518 lb/kft; 3/0 600 < 2/0 649 lb/kft).
