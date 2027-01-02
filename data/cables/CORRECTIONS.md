# Corrections: printed vendor values the tool does not use

Every built-in value that differs from the one on its vendor sheet, and values left as printed although they look odd. The record on each row (`cond_od_source` and the like) has the full reasoning. `tests/cable-verified.test.ts` fails when a corrected value is missing here.

## Confirmed by the vendor

| Cable | Value | Was printed | Now | Confirmed |
|---|---|---|---|---|
| `SW-10012-1000` | Conductor diameter | 1.117 in | 1.060 in | Southwire, in writing to Kevin Harbin, 2026-11-25. The sheet now prints 1.060 in |

## Assumed misprints, changed by Kevin Harbin's decision

The vendor has not confirmed these.

| Cable | Value | Printed | Used | Basis | Decided |
|---|---|---|---|---|---|
| `SW-10014-1000` | Conductor diameter | 1.117 in | 1.060 in | Southwire's written correction for SPEC 10012, applied to this sheet | 2026-11-25 |
| `SW-10014-1000` | Diameter over insulation | 1.277 in | 1.220 in | Southwire's written correction for SPEC 10012, applied to this sheet | 2026-11-29 |
| `SW-46110-1000-560180` | Conductor diameter | 1.117 in | 1.060 in | Southwire's written correction for SPEC 10012, applied to this sheet | 2026-11-29 |
| `SW-46311-1000-560124` | Conductor diameter | 1.117 in | 1.060 in | Southwire's written correction for SPEC 10012, applied to this sheet | 2026-11-29 |
| `SW-45264-1000-TBA` | Conductor diameter | 1.117 in | 1.060 in | Southwire's written correction for SPEC 10012, applied to this sheet | 2026-12-01 |
| `SW-60345-1000-677592` | Conductor diameter | 1.117 in | 1.060 in | Southwire's written correction for SPEC 10012, applied to this sheet | 2026-12-01 |
| `SW-10010-8` | Copper weight | 95 lb/1000 ft | 51 lb/1000 ft | Weight per kcmil on the same sheet. Copper cannot weigh more than its cable | 2026-12-23 |
| `SW-10020-700` | Overall diameter | 1.157 in | 1.105 in | Layer sum plus the allowance on the neighbouring sizes | 2026-12-23 |
| `SW-45008-1000-TBA` | Conductor diameter | 1.117 in | 1.060 in | Southwire's written correction for SPEC 10012, applied to this sheet | 2026-12-23 |
| `SW-45451-1-677367` | Diameter over shield | 1.316 in | 1.112 in | Overall diameter less the jacket. A shield cannot be larger than its cable | 2026-12-23 |
| `SW-45451-14-580672` | DC resistance at 25 °C | 6.659 Ω/1000 ft | 2.631 Ω/1000 ft | SPEC 10003 value. The printed one is the resistance of 18 AWG, the size of this cable's ground wires | 2026-12-23 |
| `SW-46509-1000-TBA` | Conductor diameter | 1.117 in | 1.060 in | Southwire's written correction for SPEC 10012, applied to this sheet | 2026-12-23 |
| `SW-46510-1000-TBA` | Conductor diameter | 1.117 in | 1.060 in | Southwire's written correction for SPEC 10012, applied to this sheet | 2026-12-23 |
| `SW-46514-1000-TBA` | Conductor diameter | 1.117 in | 1.060 in | Southwire's written correction for SPEC 10012, applied to this sheet | 2026-12-23 |
| `SW-46709-1000-597784` | Conductor diameter | 1.117 in | 1.060 in | Southwire's written correction for SPEC 10012, applied to this sheet. Its other diameters fit 1.060 in | 2026-12-24 |
| `SW-46710-1000-597787` | Conductor diameter | 1.117 in | 1.060 in | Southwire's written correction for SPEC 10012, applied to this sheet. Its other diameters fit 1.060 in | 2026-12-24 |

SW-45008-1000-TBA: its diameter over insulation is not printed, and is calculated from the 1.060 in conductor.

## Not on the sheet, taken from elsewhere

| Cable | Value | Used | Source | Decided |
|---|---|---|---|---|
| `ENC-ALTHHN-8` | DC resistance at 25 °C | 1.071 Ω/1000 ft | Southwire SPEC 10015 | 2026-11-25 |
| `ENC-ALTHHN-3` | DC resistance at 25 °C | 0.3365 Ω/1000 ft | Engineer value, Kevin Harbin | 2026-11-25 |
| `ENC-ALXHHW-3` | DC resistance at 25 °C | 0.3365 Ω/1000 ft | Engineer value, Kevin Harbin | 2026-11-25 |
| `ENC-ALUSE2-8` | DC resistance at 25 °C | 1.071 Ω/1000 ft | Southwire SPEC 10015 | 2026-11-25 |
| `ENC-ALUSE2-3` | DC resistance at 25 °C | 0.3365 Ω/1000 ft | Engineer value, Kevin Harbin | 2026-11-25 |
| `ENC-ALTRAY-3-3` | DC resistance at 25 °C | 0.3365 Ω/1000 ft | Engineer value, Kevin Harbin | 2026-11-25 |
| `ENC-ALTRAY-3-4` | DC resistance at 25 °C | 0.3365 Ω/1000 ft | Engineer value, Kevin Harbin | 2026-11-25 |
| `ENC-ALMCPVC-3-3` | DC resistance at 25 °C | 0.3365 Ω/1000 ft | Engineer value, Kevin Harbin | 2026-11-25 |
| `ENC-ALMCPVC-3-4` | DC resistance at 25 °C | 0.3365 Ω/1000 ft | Engineer value, Kevin Harbin | 2026-11-25 |

Diameters over insulation that a low-voltage sheet does not print are calculated on every such row (`ins_od_source`, kind "calculated") and are not listed.

## Odd, but left as printed

| Cable | What is odd |
|---|---|
| `SW-46110-2-560182` | The diameter over the insulation shield (0.640 in) and overall diameter (0.790 in) are larger than on the 1 AWG cable. The weights agree with the larger size, so it may be right |
| `SW-46701-250-555870` | The diameter over the insulation shield (1.385 in) is 0.091 in over the insulation. Every other size on the sheet is 0.060 in, which would give 1.354 in and an overall diameter of 1.534 in instead of 1.565 in |
| `SW-46702-350-890067` | The diameter over insulation (1.527 in) is 0.026 in over the conductor and insulation together. The same conductor on SPEC 46701 and SPEC 46302 has 0.046 in, which would give 1.547 in here. The diameters outside it follow |
| `ENC-CUMCPVC-6-3`, `ENC-CUMCPVC-2-3`, `ENC-CUMCPVC-2-4` | Armor and jacket do not add up to the overall diameter. These cables cannot be calculated |
| `OKO-2-10-135-23-3019` | The insulation shield is thinner than on the other sizes. This cable cannot be calculated |
| Prysmian SPEC 6360 | 2 AWG (518 lb/1000 ft), 2/0 AWG (649) and 250 kcmil (1181) are heavier than the next larger size (488, 600 and 1032). No effect on ratings |
| Prysmian SPEC 7350, five sizes | Copper weights are left blank. On 4/0, 250, 350 and 500 the lb/1000 ft and kg/km columns disagree. On 2/0 the weight is only 17 lb over 1/0. No effect on ratings |
| `PRY-N2XSY-18_30-1x500` | The DC resistance is printed as 0.0356 Ω/km. The other 500 mm² copper cables of the catalog print 0.0366. This cable cannot be calculated |
| `PRY-RETENAX-AL-1x500` | Resistance printed as 0.0755 Ω/km at 90 °C. The 0.0605 Ω/km at 20 °C in the Prysmian MV catalog is 0.0776 at 90 °C, and the other sizes of the two catalogs agree within 0.2%. This cable cannot be calculated |
| Southwire SPEC 46405 and SPEC 46514, 2/0 AWG | Total weights (2401 and 877 lb/1000 ft) are higher than on 3/0 AWG (2359 and 829). No effect on ratings |

## Printed on a sheet, but not stored in the tool

| Sheet | Value | Printed | Expected |
|---|---|---|---|
| Southwire SPEC 45451, 14 AWG, stock 580672 | AC resistance at 75 °C | 8.265 Ω/1000 ft | 3.265 Ω/1000 ft, as on SPEC 10003. Same cause as its DC resistance |
| Okonite Section 4, Sheet 8, catalog 112-31-3777 | Overall diameter in mm | 20.7 mm | 29.7 mm, which is the printed 1.17 in. The tool uses inches |
| Southwire SPEC 87003 (HDPE conduit, SDR 11), 2 in, stock 633754 | Least wall | 0.261 in | 0.216 in, as on the other 2 in row of the sheet, and 2.375 / 11. The tool uses 0.216 in |
| Southwire SPEC 87001 (HDPE conduit, SDR 13.5), 4 in | Outside diameter | 3.794 in | 4.500 in, as on SPEC 87003 and 87005. The printed value is the inside diameter. The tool uses 4.500 in |
