# DUC Tool engine

Neher-McGrath steady state for cables in a concrete duct bank, as used for the calculation under NEC 310.14(B) [N1]. This note is the engine's own notation. It does not reproduce NEC, IEEE or IEC text or tables.

Sections 1 to 12 are Neher-McGrath, the default and the validated reference. Section 13 is the second method of Core section 5, **IEC-style, unverified**. A bank runs the method that is set for it.

Code lives in `src/engine/` and has no UI imports. Internal storage and the CLI result are SI. A few thermal expressions are evaluated in inches and thermal ohm-feet, because that is the form the 1957 paper gives them in, then converted.

## 1. Ampacity (Core §5 equation 1)

For one conductor, with dielectric loss Wd = 0 (section 10 adds it for shielded cable):

```
Tc = Ta + ΔTmutual + I² · Rac · Ri
   + I² · (Rac + Rdc · Ys) · Rj
   + Qgap · (Rgap + Rduct + Rjacket,shared)
   + Qearth · Rearth
```

- `Tc`, `Ta` conductor and ambient earth temperature, °C
- `I` phase current, A
- `Rdc` DC resistance at `Tc`, Ω/ft in the thermal-ohm-foot form, or Ω/m in SI
- `Rac = Rdc · (1 + Yc)`, `Yc = Ycs + Ycp`
- `Ys = Ysc + Yse` shield loss as a fraction of `I² Rdc`
- `Qgap` total conductor and shield loss in the conduit, W/ft
- `Qearth = Qgap + Qpipe`
- `ΔTmutual` temperature rise from every other conduit

`Ri` multiplies only that conductor's loss. `Rgap`, `Rduct` and `Rearth` multiply the conduit total. The result's `Rsd`, `Rd`, and `Re` are those totals multiplied by the number of loss-producing conductors, so that one conductor's `I² Rac` recovers the same rise when the conductors are equal. The result reports both.

Loss ratios, with `Yp` the user-supplied conduit loss factor (0 if omitted):

```
qs = (1 + Yc + Ys) / (1 + Yc)
qe = (1 + Yc + Ys + Yp) / (1 + Yc)
```

Which is Core's `R′ca = Ri + qs·Rsd + qs·Rd + qe·R′e` when the conductors in the conduit are identical and there is no jacket.

## 2. Resistance (Core §5, Rdc and skin/proximity)

```
Rdc(T) = Rdc(20 °C) · (1 + α · (T − 20))
```

`α` is the coefficient at 20 °C. A data sheet value at 25 °C is first taken to 20 °C: `Rdc(20 °C) = Rdc(25 °C) / (1 + 5 α)`.

If a size is given and `rdc20` is not, at 20 °C:

```
Rdc(20 °C) = ρ20 · lay / (kcmil · 1000)     Ω/ft
```

`ρ20` is 10.371 Ω·cmil/ft for copper (100% IACS) and 17.002 Ω·cmil/ft for aluminum (61.0% IACS). `α` is 0.00393 /°C for copper and 0.00403 /°C for aluminum unless the cable overrides it.

Skin argument, `Rdc` in Ω/m:

```
x = sqrt(8 π f k · 1e-7 / Rdc)
F(x) = x⁴ / (192 + 0.8 x⁴)                 when x ≤ 2.8
F(x) = −0.136 − 0.0177 x + 0.0563 x² − s  when x > 2.8
Ycs = F(x) with k = ks
```

The two ranges do not quite meet: F steps up by 0.0010 at `x = 2.8`. A cable whose steady temperature falls on that step has no solution, so the step is spread out: `s = 0.0010 · (1 − (x − 2.8)/0.1)` up to `x = 2.9`, and 0 above it. AC resistance changes by less than 0.1%.

`ks` and `kp` are 1 when omitted. That is the value for round solid and stranded conductors, copper and aluminum (Kevin Harbin, 2026-12-02). Segmental conductors have no default: enter both from a cited source.

Proximity for two or three phase conductors, `dc` the conductor diameter and `S` the center spacing:

```
Ycp = F(xp) · (dc/S)² · [ 0.312 (dc/S)² + 1.18 / (F(xp) + 0.27) ]
```

`xp` uses `kp`. One phase conductor has `Ycp = 0`. Equilateral spacing is the given phase spacing, or the cable outside diameter when the cables touch. In a 3/C or 4/C cable the touching distance is the outside of one core, `Dcore` in section 11, not the overall jacket. Flat spacing and split-circuit spacing use the geometric mean of the pair distances and are flagged approximate.

Checked against the Linenbrink 2014 worked skin and proximity values.

## 3. Insulation, jacket, gap, duct wall (Core §5)

Thermal ohm-foot, `ρ` in °C·cm/W, diameters in inches. The factor 0.012 is Neher's rounded constant. The exact conversion `ln(10) / (2 π · 30.48)` is 0.012023. Results follow 0.012 so they can be compared with published worked examples.

```
Ri = 0.012 · ρi · log10(Dins / Dcond)
Rj = 0.012 · ρj · log10(Djacket / Dins)
```

Air gap, per total watt in the conduit. `Ds′` is a factor times the cable outside diameter: 1, 1.65, 2.15, 2.50 for 1, 2, 3 and 4 cables (Newton 2000). More than 4 cables keep 2.50 and are flagged; that raises the gap resistance, which is conservative.

```
Rgap = A / (1 + (B + C · Tm) · Ds′)
```

`Tm` is the mean of the overall cable-surface temperature and the inner duct-wall temperature, iterated with the solve. The surface used there is outside every layer of that cable. Where the outermost layer is not the per-core jacket, as on a 3/C cable, the core surface is reduced by the cable's total loss times the filler and overall-jacket resistances before `Tm` is formed. For a nonmetallic duct in concrete or soil the engine uses A = 17, B = 2.3, C = 0.024. Metallic conduit uses A = 17, B = 3.6, C = 0.029. A nonmetallic duct in air uses A = 17, B = 2.1, C = 0.016. Those three sets are the Newton 2000 restatement used by this engine, not a copied table.

The air-gap expression was fitted for an equivalent cable or group diameter of about 1–4 in and a cable-to-duct drop near 20 °C. The formula is not changed outside that fit. The result carries an advisory warning, naming the conduit position, when the equivalent diameter is under 1 in, or when the computed drop is outside 10–40 °C. That band is "Engineer direction: K. Harbin, issue #6, 2026-12-14 (no published source)".

Duct wall, per total watt, `t` thickness and `Dod` outside diameter, inches:

```
Rduct = 0.0104 · ρd · t / (Dod − t)
```

The result's `Rd` is `n · Rduct`. Nonmagnetic walls use this thin-wall form.

A magnetic steel (RGS) wall uses the cylindrical form. Per total watt:

```
T = (ρ_th / 2π) · ln(Do / Di)
```

This engine evaluates that on the conductor path with the same rounded factor as the other cylindrical layers (ρd in °C·cm/W):

```
Rduct = 0.012 · ρd · log10(Do / Di)
```

Reported Rd is `n · Rduct`. When `wallRho` is omitted, ρ_th is 0.020 K·m/W (2.0 °C·cm/W, k ≈ 50 W/(m·K)). Owner note, Kevin Harbin, issue #8 comment 7327694084 (2026-12-01). A supplied `wallRho` replaces that resistivity and still uses this form. At this resistivity the wall drop is a few thousandths of a thermal ohm-foot on a typical RGS wall, negligible beside the earth path. The same bank with the wall omitted (Rd = 0) is the comparison.

A built-in PVC conduit with no `wallRho` uses 6.5 K·m/W (650 °C·cm/W), the Annex B value for PVC [N4] (Kevin Harbin, 2026-12-31; 6.0 before that). A built-in HDPE conduit uses 4.5 K·m/W, the Annex B value for polyethylene [N4], and a built-in fiberglass one 3.47 K·m/W, from the maker's test data. It is one value for every wall of the material, because the thickness is counted apart. Any other nonmetallic conduit needs `wallRho`.

## 4. Concrete envelope and earth (Core §5, geometric factor)

Shorter envelope side `x`, longer side `y`, inches:

```
rb = (x / 2) · (1 + (y / x)²) ^ (0.5 · (x/y) · (4/π − x/y))
u  = Lcenter / rb
Gb = log10( u + sqrt(u² − 1) )
```

`Lcenter` is the depth of the envelope center. This Gb is 0.857 for an envelope 19 in by 26.5 in with its top at 30 in.

Neher and McGrath give `rb` for an envelope up to 3 times as long on one side as on the other. Past that the engine finds what the envelope adds at each conduit by heat conduction (`src/engine/envelope.ts`; Kevin Harbin, 2027-01-01). It holds for both methods.

The concrete is a rectangle of `ρc` in earth of `ρe`, under a ground surface at one temperature. The change of conductivity at its faces acts as a layer of heat sources `σ` on them, with `n` out of the concrete and the image of every source above the ground:

```
σ + (ρe − ρc)/(ρe + ρc) / π · ∂/∂n [ ∫ σ·ln(r′/r) ds + ρc·Σ ln(r′/r) ] = 0
A(j,i) = 1/2π · ∫ σj · ln(r′/r) ds      at conduit i, for one watt in conduit j
```

`A` takes the place of `(ρe − ρc) · ln 10 / 2π · Gb` in the earth term (`i = j`) and in the mutual term of section 5, so each pair of conduits has its own. The loss factor is on it as it is on Gb. The faces are cut into panels that get shorter toward the corners.

At 3 to 1 the ampacity steps by 2 to 3% where Gb gives way to this, at earth 90 and concrete 55 °C·cm/W. Nine conduits in a row, in concrete 74 in by 12 in, rate 7 to 11% higher than with Gb at those values. Where the concrete has the higher ρ, Gb reads high and this is lower.

Fictitious diameter, inches, `α` in in²/h:

```
Dx = 1.02 · sqrt(α · 24)
```

`α = 104 / ρe^0.8` when the bank asks for diffusivity from earth resistivity (Linenbrink 2014). The default is the constant 5×10⁻⁷ m²/s, which is 2.79 in²/h. The result labels that default "standard value when site data is unavailable". Set `alphaIn2PerHour` to use a site value instead.

External resistance per total watt, `De` the duct outside diameter, `L` the conduit-center depth, `μ` the loss factor:

```
Rearth = 0.012 · [ ρc · log10(Dx / De)
                 + μ · ρc · log10(4 L / Dx)
                 + μ · (ρe − ρc) · Gb ]
```

At `μ = 1` the `Dx` terms cancel:

```
Rearth = 0.012 · [ ρc · log10(4 L / De) + (ρe − ρc) · Gb ]
```

With no concrete envelope, `Gb` is omitted and `ρc` is replaced by `ρe`.

`Dx` is raised to `De` if the formula would otherwise put it inside the duct, and the far log is omitted if `4 L` is inside `Dx`.

## 5. Mutual heating (Core §5 equation 3)

Between conduit centers in one concrete envelope, per total watt of the source conduit, `d` the center spacing and `d′` the distance to that conduit's image above the ground surface:

```
Rmutual = 0.012 · [ ρc · ( log10(dsplit / d) + μ · log10(d′ / dsplit) )
                  + μ · (ρe − ρc) · Gb ]
```

`dsplit = max(d, Dx)`. The `Gb` term is the same envelope correction the self term carries in section 4, because the heat of every conduit crosses the concrete and then the earth. With no concrete envelope, `ρc` is replaced by `ρe` and the `Gb` term is omitted; at `μ = 1` that is `0.012 ρe log10(d′ / d)`. A heat source outside the envelope would use that form too. This is equation (3) in inch units. Kevin Harbin, 2026-12-22: before that date the engine used `ρe` for the whole mutual path.

`tests/mutual-envelope.test.ts` compares the external resistance of the hottest conduit (self plus mutual) with a 2D finite-volume conduction solution. The two agree within 2% on 3×3 and 4×4 banks at ρe/ρc of 120/60 and 60/100 °C·cm/W. A bank at 90/85 cannot separate the two forms. Past 3 to 1 the two agree within 0.5% at the edge and the middle of banks up to 8 by 1.

`μ` is the source conduit's loss factor. If several circuits share a conduit, the engine uses the larger `μ` (more of the heat treated as continuous).

```
μ = 0.3 · LF + 0.7 · LF²
```

unless the circuit supplies `lossFactor`. `LF` is a fraction. `LF = 1` is steady peak load and is the default when load factor is omitted [N4].

## 6. Shield loss and B.8 (Core §5 equations 4 and 5, [N22] [N24])

`Xm` in µΩ/ft. The constant 52.92 is the 60 Hz value; it is multiplied by `f/60`.

```
flat, equally spaced     Xm = 52.92 · (f/60) · log10(2 S / DSM)
equilateral / triplex    Xm = 52.92 · (f/60) · log10(2 S / DSM)
cradled                  Xm = 52.92 · (f/60) · log10( (2.52 S / DSM) · (1 − (S / (DP − S))²)^(1/6) )
```

`S` and `DSM` and the conduit inside diameter `DP` are in the same unit. The cradled expression is `2 · GMD / DSM` for three cables lying on the conduit wall: centers on a circle of diameter `DP − S`, neighbors `S` apart, and the outer pair `2 S · sqrt(1 − (S / (DP − S))²)` apart. 2.52 is the rounded `2 · 2^(1/3)`. When `S / (DP − S)` is above `√3 / 2` the outer pair would overlap; the cables are then a triangle, the equilateral expression is used and the result says so. Corrected with Kevin Harbin's approval, 2026-12-22; the earlier sixth power gave about six times the reactance.

```
Ysc = (Rs / Rdc) · Xm² / (Xm² + Rs²)
I2 / I1 = sqrt( (1 + Yc) / (1 + Yc + Ysc) )
```

`Ysc` is included for both-ends bonding. Single-point bonding uses `Ysc = 0` and factor 1. Cross-bonded uses `Ysc = imbalance · Ysc,solid` in the full method, and factor 1 in the B.8 check. If `imbalance` is omitted it is taken as 0 and a warning is set; that omits circulating loss and is not conservative.

When two or more cables are bonded at both ends, the heat-equation `Ysc` is not this one-circuit formula. Conductor currents are phasors from the phase labels (A at 0°, B at −120°, C at +120°, N at 180°). Every both-ends shield in the bank is one bond group. Sheath currents satisfy `(Rs + jX) Is + j X Ic = V`, with the same end voltage `V` on every shield of the group, and they add to zero: current that goes out in one shield comes back in the others, not in the earth. Here `Xii = K·log10(Dref / (DSM/2))` and `Xik = K·log10(Dref / dik)` (Neher-McGrath, AIEE 57-660, Calculation of Losses; Anders, *Rating of Electric Power Cables*, sheath-loss chapter). `Dref` cancels for any layout. For cables in different ducts `dik` is the distance between the duct centers. Cables turn about one another along a run, so how those in one duct lie against those in the next is not known, and the mean of `log d` over every turn is the log of the distance between the centers. Three balanced phases in one duct therefore have no effect on the shields in another. For three cables in a flat row this gives the usual closed form, in which the three shields carry different currents. A shield with no other shield in its group carries no circulating current. Cradled cables enter the matrix at the cradle positions above, in the order they are listed, with the second at the bottom. In a duct that holds more than one circuit or parallel set, each cable enters the matrix at the position it is drawn at (section 12). A single-phase circuit has two opposite currents: two lines are at 0° and 180°, and a separate neutral is a current at 180° with no shield, so it adds only to the right-hand side. For a line and its neutral the positions are the drawn ones. Where the return is in the line's own concentric neutral, only `1 − neutral fraction` of the line current acts on the shields. Any other single both-ends cable keeps the closed-form geometry formula, because a one-cable earth-return matrix is not that formula. The B.8 block still reports the closed-form `Xm` and `Ysc`. Cross-bonded cables stay out of the solid-bond matrix; a circuit with two or more of them uses the same matrix times the entered imbalance.

Ducts that are collinear and equally spaced, in any direction, use the flat formula with `S` equal to that pitch. A vertical column is flat. Spacing that is not equal within 5%, or a set that is not within 5% of a straight line, keeps the geometric-mean spacing in the equilateral expression and is flagged approximate.

Standing voltage, when length is entered: `V = I · Xm · length`, with `Xm` in Ω/m. If length is missing the field says `enter run length`.

Eddy loss `Yse`, for three single conductors in a triangle (Neher-McGrath, AIEE 57-660, Calculation of Losses):

```
m = ω · (μ0 / 4π) / Rs        g = DSM / (2 S)
Yse = 3 · (Rs / Rdc) · g² · (1 + 5 g² / 12) / (1 / m² + 1 / (5 g))
```

With both ends bonded, `Yse` is multiplied by `Rs² / (Rs² + Xm²)`. For any other spacing or grouping the formula is an estimate. It replaced an in-house approximation on 2026-12-24 (Kevin Harbin), which gave about 20 to 30% more loss on tape shields. `tests/neher-mcgrath-1957.test.ts` checks it against the paper's worked example. It is not part of the B.8 factor. The full ampacity is highlighted when it is more than 2% above the B.8 corrected current. That corrected current is a second solve with shield loss removed, times `I2/I1`.

Magnetic steel conduit adds loss in two places (Neher-McGrath, AIEE 57-660, Calculation of Losses). Owner decision, Kevin Harbin, 2026-12-22; it replaces a factor that used the conduit wall alone and did not depend on the conductor.

Loss in the conduit wall, with `S` the conductor spacing and `DP` the conduit inside diameter in inches and `Rdc` in µΩ/ft at the conductor temperature:

```
three 1/C, triangular    Yp = (0.89 S − 0.115 DP) / Rdc
three 1/C, cradled       Yp = (0.34 S + 0.175 DP) / Rdc
one 3/C                  Yp = (1.54 s − 0.115 DP) / Rdc
```

In the 3/C row `s` is from the center of a conductor to the center of the cable, `S / √3` for round cores in contact, which gives the triangular row again. Until 2026-12-24 the engine used `S` there, and the wall loss of a 3/C cable came out 2.5 to 3 times too high. A 4/C cable uses the same row with `s = S / √2`.

These are 60 Hz values, multiplied by `(f/60)^1.5` at other frequencies and never below zero. `Yp` is the conduit loss factor; the IEC-style name is λ2. A flat set in one conduit uses the cradled row. A 1/C set with no arrangement entered uses the row of the drawn arrangement (section 12). Where it shares the conduit or its phases are split, it uses the cradled row with a `STEEL_ARRANGEMENT` warning, because the rest of the calculation assumes a triangle. `pipeLossFactor` replaces `Yp` only.

Loss inside the cable:

```
Ycs, Ycp, Ysc, Yse in magnetic conduit = 1.7 × the value outside it
```

The reported values include the 1.7. The B.8 check uses the same `Ycs`, `Ycp` and `Ysc`.

All three rows and the 1.7 were checked against a clean copy of the paper on 2026-12-24. IEC 60287-1-1 uses 1.5 where this engine uses 1.7.

The formulas come from tests on pipe of about 8 in with three-phase cables, so trade-size conduit is an extrapolation and every steel conduit result stays flagged **EXAMPLE DATA**. A finite-element comparison (Grøft Design, 2025, https://docs.groftdesign.net/papers/Verification_Calculation_cables_steel_pipes_270725.pdf) found up to 62% more wall loss than the IEC formula and conductors up to 3.7 °C hotter.

The paper's 0.8 multiplier is for iron conduit. Steel does not use it and there is no iron conduit input. The wall's electrical resistivity no longer enters the calculation. The conduit report still gives the mean wall temperature as `wallTempC`; loss generated in the wall is not given a separate rise.

## 9. Direct-buried cable

`installation: "direct-buried-cable"` needs no conduit. A triplex of three single conductors in contact uses an earth-portion diameter of `2^(2/3)` = 1.587 times one cable's outside diameter, not the 2.15 duct circumscribing factor. The number is derived from the earth resistance and mutual heating factor of Neher-McGrath, AIEE 57-660, for three equal cables in contact; the paper does not print it. Owner decision, Kevin Harbin, 2026-12-24; it replaces 1.594, a rounded figure used in a published worked example, and lowers ampacity by less than 0.1%. One cable uses its own outside diameter. There is no air gap and no duct wall.

A conduit of a duct bank with `directBuried: true` is such a place for cables, with the same rule. `installation: "direct-buried-conduit"` is a bank with no concrete: the envelope is then only an outline, and its resistivity is not used.

A conduit wholly outside the envelope is in the earth. Its own earth path uses ρe throughout, with no Gb term, and so does the mutual term to every other conduit, inside or outside (equation 3 with ρe). With ρc = ρe this gives the same result as a conduit inside. A conduit that crosses the face is taken as inside.

### Outside heat sources

`heatSources` of a bank holds `{ id, x, depth, diameter, heat | surfaceC }`. Each is a line source with its image above grade, at a loss factor of 1:

```
ΔT = q · 0.012 · ρe · log10(d'/d)
q  = (Ts − Ta − ΔTcables) / (0.012 · ρe · log10(u + √(u² − 1))),  u = 2 · depth / diameter
```

The second line is for a source with a held surface temperature. A source that crosses the bank is calculated as if it ran alongside, which is conservative.

## 10. Loss factor, neutral fraction, dielectric loss, phase labels

μ defaults to 0.3·LF + 0.7·LF². Set `lossFactor` or `mu` to override that formula; the value is μ itself. `dielectricLoss` is watts per meter per phase conductor, or a `W/ft` string. Where it is not given, shielded library cable gets

```
Wd = 2πf · C · U0² · tan δ,   C = 2π·ε0·ε / ln(D/d)
```

with U0 the rated voltage over √3 and D, d the diameters over and under the insulation alone [IEC 60287-1-1]. EPR has ε 3.2 and tan δ 0.008, XLPE 2.4 and 0.0003: typical values for medium voltage insulation from the Southwire Power Cable Manual, 4th edition (EPR in chapter 3; XLPE ε in chapter 6 and tan δ in Table 3-1). They are listed with the assumptions. The manual also gives lower values for EPR; the ones with the most loss are used. It says that tree-retardant XLPE has a slightly higher tan δ and gives no number. The capacitive reactance on the Southwire EPR sheets is reproduced with ε = 3, so 3.2 puts the loss about 7% high. A file from before has EPR 3 and 0.02, or XLPE 2.5 and 0.004, with the source `listed`; those stay EXAMPLE DATA until the update of built-in data is taken. A cable printed with two voltage ratings uses the higher one. Unshielded cable gets 0. Shielded cable that is 15 kV or more, or looks it, but has no such values, as in an older file, gives the warning `DIELECTRIC_LOSS`. When a file with such library cable of any voltage is opened, the update of built-in data offers the values. The loss is steady, so the earth and mutual terms carry it with μ = 1. Inside the cable it drops across half the insulation plus the path outside it. Each cable carries a phase label (`A`, `B`, `C`, or `N`); placements may set `phase` explicitly. Those labels set the sheath-current phasors.

A shield or concentric layer between insulation and jacket is `shield` or `metallicLayer` with `form` `tape` or `wires` (or `concentric-neutral`), `rdc20`, and either a thickness or a wire size (`wireSize` or `wireDiameter`). The mean diameter may be omitted; it then sits one build outside the insulation. The jacket starts at the outside of that layer, which is the mean diameter plus the tape thickness or the wire diameter, so a wire layer given as mean diameter plus wire size does not change the overall diameter by a second, inconsistent build.

`neutral.currentFraction` (default 1 when `currentCarrying` is true) is the neutral current as a fraction of the mean phase current. On a wire shield or concentric neutral that current is shared equally by the wire shields of each parallel set. Each shield is heated by `Ishield² · Rs` and that loss is added to the circulating loss; it is not solved as part of the sheath phasor matrix. A tape shield still gets a separate neutral conductor, at the phase-conductor resistance. Either way the printed `Re`, `Rsd`, and `Rd` are the per-total-watt values times the phase count only.

A neutral takes the values of the phase cable unless `neutral.cable` holds a cable of its own, which must be one unshielded conductor. Its own temperature limit counts, and it can be the conductor that limits the circuit.

## 11. Three-conductor and four-conductor cable

For `construction: "3/C"` and `"4/C"` each core uses the same insulation resistance as a single conductor:

```
G = log10(Dins / Dcond)
Ri = 0.012 · ρi · G
```

One duct is modeled with one 3/C cable. When a 3/C cable shares its duct with another circuit, all the heat in the duct passes through one filler and one jacket. The run gives a `SHARED_DUCT_3C` warning, and the result is not verified.

The filler value is an assumption, because no cable sheet gives one. Every run with a 3/C cable names its circuits and the value in the assumptions, and not as a warning (Kevin Harbin, 2026-12-31).

Three round cores touch one another inside the round jacket bore, and the filler is the pocket region between them. `Dunder` is the bore diameter, `Doverall − 2·tjacket`. `Dcore` is the outside of the copper tape on a screened core, and the insulation outside diameter on a belted or unscreened core. The ratio is `ξ = Dunder / Dcore`. The bore meets the cores when `ξ` equals `1 + 2/√3` (about 2.1547); a bore tighter than 2.155 is taken as 2.155, so the pockets stay in the result.

Heat does not leave the cores evenly. It crowds toward the three places where the cores meet the jacket. The engine solves that heat flow exactly (`src/engine/three-core.ts`). Every boundary is a circle, so the steady temperature in the filler is a series about each core and about the cable axis:

```
T = −ρf/(2π) · Σ ln|wk| + Σk Σm Am·Re[(a/wk)^m] + Σn dn·Re[(z/B)^n]      n = 3, 6, 9 …
```

`a` is the core radius, `B` the bore radius, `wk` the position measured from core `k` and `z` from the cable axis. The three cores carry equal heat, so one set of `Am` serves all three. At each core, harmonic `m` meets the insulation behind it and the copper tape around it, `Ym = (ki·m/a)·coth(m·ln(Dins/Dcond)) + (kCu·t/a²)·m²`. At the bore, harmonic `n` meets the jacket and what is outside the jacket: the duct air as a surface film, or the earth for a directly buried cable. That gives `Am = βm·cm`, where `cm` is what the other cores and the bore send to this core and `βm = (kf·m/a − Ym)/(kf·m/a + Ym)`, with the same form for `dn`. The engine keeps 40 harmonics on a core and 40 on the bore; doubling both changes the result by less than 0.1%.

`rFiller` is the resistance from the mean core surface to the mean bore surface. It carries all of the crowding, in the insulation and the jacket as well as the filler, so `Ri` and the jacket keep their plain formulas. `fillerGeometricFactorG2` states the same resistance as `R = ρf/(6π)·G2`. The reported `rFiller` is that resistance in thermal ohm-feet times the phase count, the same convention as `Re`. The overall jacket is its own layer, `Rjacket = 0.012 · ρj · log10(Doverall / Dunder)` per total watt, reported the same way. Per-core `Rj` is zero so the jacket is not counted twice. `Doverall` is `overallDiameter`. The air-gap mean uses the outside of that jacket.

`ρf` is 10 K·m/W, 1000 °C·cm/W, on every assembly. This is engineer direction, Kevin Harbin: issue #9, 2026-12-01, for unscreened and belted cores, and 2026-12-31 for screened cores, which took the insulation resistivity from 2026-12-24 until then. No cable sheet gives a filler value. A cable with a solid rubber-like filler conducts better, and the tool then reads low. The copper tape uses 1/398 K·m/W. The duct air is taken at its starting mean temperature of 60 °C, because the crowding changes little with it.

Checks in `tests/filler-g2.test.ts`: isothermal cores in an isothermal bore match the finite-volume solution in `tests/filler-fd.ts` within 0.5%; ten made-up cables match a separate finite-element program within 0.3%; and three line sources in one uniform material match the exact image solution. The earlier model took the bore as one temperature, which left the crowding in the jacket out. Against the same finite-element program it read 1% to 10% high in ampacity, depending on the cable.

The assembly is read from the cable definition. `cable.coreAssembly` may be `screened`, `belted`, or `unscreened`. When it is omitted, a tape shield selects screened cores and every other 3/C cable selects unscreened cores.

- **Screened.** Copper tape on each core. Built-in M2 rows are this assembly.
- **Belted.** Set `cable.coreAssembly` to `belted`. No built-in row is belted.
- **Unscreened.** Filler, with the jacket directly over the cores. LV Type TC builds are this assembly, including Okonite Okoseal-N Type TC. Built-in L4, L5 and L6 three-core rows are this assembly. An overall tape or an interlocked armor is not a per-core screen, so those rows stay unscreened. `Dcore` is the insulation outside diameter.

### Cores that do not all carry the same load

A single-phase circuit on an unshielded 3/C cable, and every 4/C cable, has cores with different heat. The same solution is then taken for heat in one core at a time, without the symmetry, which gives the rise `rk` of a core over the mean bore surface for each watt per length in the core `k` places round the ring (`coreInteriorRises`). The engine writes that as a shared part and a part for each pair:

```
rFiller = (r0 + … + r(n−1)) / n          per total watt, as above
Ti = … + rFiller · Σj Wj + Σj (r|i−j| − rFiller) · Wj
```

With equal heat in every core the second sum is zero, and the first is the three-core result. Three phases on a 3/C cable with no neutral never reach this step, so their numbers are as before. Four round cores in contact need `ξ` of at least `1 + √2`; a tighter bore is taken as 2.4145.

Cores are placed round the ring with the phases first and then the neutral, so loaded cores lie next to one another. Where a real cable puts them opposite, the tool reads slightly low. A core with no current stays in the cable as a body with no heat in it. Proximity effect takes the cores as touching neighbors. The neutral carries `neutral.currentFraction` of the phase current, or `neutral.currentA` in every solve mode.

Not calculated: a 4/C cable with shields, a single-phase circuit on a shielded 3/C cable, and either of these loads under the IEC-style method, whose source has a formula for three equally loaded conductors only.

Checks: 24 harmonics match the three-core solution above to six decimals, and a separate finite-volume calculation agrees within 0.3% for three and for four cores. `tests/four-wire.test.ts` checks that two lines and a neutral at full load rate as three phases do, and that percent and amps give one answer.

## 12. Cables in the duct, and geometry checks

`src/engine/pack.ts` gives each cable a resting position. The drawing and the calculation use the same positions. The three phase cables follow the entered arrangement, with any ground or neutral placed around them. With none entered they are cradled when the duct is at least 2.5 cable diameters across, and triangular below that, and `Xm`, the steel wall loss, and the shield matrix all use that arrangement. The assumptions list says so. This holds where one circuit, or one parallel set of it, has the conduit to itself. When the sets of a circuit lie in conduits of unlike size, and one set is cradled, all are calculated cradled. The neutral of a set takes its proximity spacing from the phases of that set. In a shared conduit the shield matrix uses the packed positions, and `Xm` and proximity use a triangle. Anything else is placed one at a time, largest first, at the lowest free spot. Real cables can lie differently, and with both-ends bonding the split of shield loss between cables depends on where they lie. A cable that does not fit is reported and not drawn.

`sets` on a circuit is the number of parallel conductors per phase in one duct. Phases repeat A, B, C. The current is per conductor, and a current-carrying neutral is one conductor per set. Grounds carry 0 A, so they are drawn and counted in the fill figure and are left out of the heat calculation. The fill figure is area only and is not a code check.

`src/engine/geometry.ts` checks the layout before a run. Overlapping conduits and a conduit crossing the concrete face are errors, and the bank is not run. Touching conduits do not overlap. Cover under 3 in at the top or bottom or 2 in at a side, a gap under 1 in, and a conduit outside the concrete are warnings. A conduit may give `y` (from the top of the envelope) or `depth` (from grade). `depth` stands in for a missing `y`, in the drawing and in the heat calculation. Both together must name one position.

These also block a run: a negative or zero value that must be positive (resistivities, diameters, resistances, frequency), a fraction outside 0 to 1, insulation no larger than its conductor, two banks, conduits or circuits with one id, a circuit in a conduit that does not exist, a normal temperature at or below ambient, and directly buried cables in the same place.

A bank with a field that cannot be read is not run, so a circuit is never left out of the heat without a message.

## 13. IEC-style, unverified

Built from G. J. Anders, *Rating of Electric Power Cables* (1997), cited here by section. It has not been checked against IEC 60287-1-1 or 60287-2-1, so every result has the label and `verified: false`. What differs from Neher-McGrath is in `src/engine/iec.ts`. The solve loop, the modes, the geometry, the conductor DC resistance, skin effect, the circulating-current matrix, dielectric loss, Dx and the envelope factor Gb are the same code.

It covers single-conductor cable, shielded or not, and three-conductor cable with no shields on its conductors, in conduit or laid in the earth with no conduit. Three-conductor cable with shielded conductors is refused (`IEC_SCOPE`): the source calls its own rule for that a stopgap. So are four-conductor cable and a single-phase circuit on three-conductor cable (section 11).

Lengths are in meters and ρ is in K·m/W, except where said. `μ` is the loss factor, `L` the depth to the conduit center, `De` the conduit outside diameter, `Dg` the circle around the cables in it.

```
layer        = ρ/2π · ln(Dout/Din)                                     9.2.1, 9.4, 9.6.4.2
metal wall   = 0                                                       9.6.4.2
air gap      = 5.2 / (1 + 0.1·(V + Y·θm)·Dg)          Dg in mm         9.6.4.1
               V, Y = 0.91, 0.010 nonmetallic in concrete
                      0.83, 0.006 nonmetallic in air
                      1.40, 0.011 metallic
own earth    = ρc/2π · [ln(Dx/De) + μ·(ln(u + √(u²−1)) − ln(Dx/De))]   9.6.1, 9.6.7
               + μ·(ρe − ρc)/2π · ln 10 · Gb           u = 2L/De       9.6.5.1
mutual       = μ · [ρc/2π · ln(d′/d) + (ρe − ρc)/2π · ln 10 · Gb]      9.6.2, 9.6.7
```

With no envelope, ρc is ρe and the Gb terms drop out. All of the heat that reaches another conduit is at the loss factor. Neher-McGrath keeps the part inside Dx at full heat. Dielectric heat is at a loss factor of 1 in both.

Losses, where they differ:

- **Proximity of two conductors** (a single-phase circuit, in one set or more): `2.9 · F(x) · (d/s)²`, section 7.2.2.3. Three conductors use the formula of section 2.
- **Shield eddy loss**, section 8.4.5, with `m = ω·10⁻⁷/Rs` and `g = Dsm/2s`:

```
Yse = Rs/Rdc · λ0 · (1 + Δ)
touching, one duct    λ0 = 3g²·m²/(1+m²)    Δ = (1.14·m^2.45 + 0.33)·g^(0.92m + 1.66)
middle of a row       λ0 = 6g²·m²/(1+m²)    Δ = 0.86·m^3.08·g^(1.4m + 0.7)
outer, leading        λ0 = 1.5g²·m²/(1+m²)  Δ = 4.7·m^0.7·g^(0.16m + 2) + 21·m^3.3·g^(1.47m + 5.06)
outer, lagging        λ0 = 1.5g²·m²/(1+m²)  Δ = −0.74·(m + 2)·√m / (2 + (m − 0.3)²) · g^(m + 1) + 0.92·m^3.7·g^(m + 2)
```

  Each cable of an evenly spaced row takes the formula of its place: laid flat in one duct or one place in the earth that nothing else shares, or in three ducts. An outer cable leads or lags by its phase against the middle one. Cables cradled in one duct, or sharing it with another circuit, all take the middle formula, which is the largest, and ducts that are not in an even row take the triangle with the mean spacing. A single-phase circuit uses these formulas too, because the source has none for two cables. They give more loss than two cables have. Eddy loss is zero for shields bonded at both ends (8.3.5) and for shields of wires (8.4.1).
- **Cross-bonded shields** with no minor-section imbalance entered: circulating loss is 5% of the conductor's loss, the value of section 8.3.5.5 for cable in ducts, or 3% for cable laid in the earth. Neher-McGrath takes it as zero, with a warning. An imbalance in the file replaces it in both.
- **Magnetic steel conduit**: skin, proximity, and shield loss are 1.5 times their value outside it, where Neher-McGrath uses 1.7. Section 7.2.2.4 gives 1.5 for skin and proximity. For shields, section 8.3.5.7 prints 1.7, and the note to section 8.3.5.6 says an amendment to the IEC standard was to change it to 1.5. Wall loss uses the coefficients of section 6.

Cable with no conduit has no gap and no wall. Alone in its place, a cable uses its own diameter in the earth formula. Cables in one place touch, and section 9.6.3 has a formula for each layout. Per watt of the whole group each is `ρ/2π · (ln 2u − c)` with `u = 2L/D` for one cable, so the group is one cable of diameter `D · e^c`, and the earth formula above is used with that diameter at any loss factor:

| Cables that touch | Tape shield | Wire shield | No shield |
|---|---|---|---|
| Two | `c` = 0.451 | 0.295 | 0.295 |
| Three in a row | 0.462 (1.587 `D`) | 0.297 | 0.297 |
| Three in a triangle | 0.630 | 0.630 | 0.462 (1.587 `D`) |

- An unshielded triangle is the same as in section 9. The source has the tape-shielded row by superposition, for the middle cable, and prefers that to its own fitted formula.
- A shielded triangle also has the insulation at 1.07 times its resistance and the jacket at 1.6 times, because heat leaves only part of the way round. The source gives these for wire shields, and the first only up to 35 kV; above 35 kV it gives 1.16. It asks for none on the insulation under a full metal sheath. This engine uses 1.07 for a tape shield too, which is the cautious choice.
- More than three cables in one place, a loaded neutral included, have no formula. They take that of three, with the heat of them all.
- The source limits the triangle formula to `u` of 4 or more, which is a depth of two cable diameters.
- Below a loss factor of 1, the whole group's heat is at full value inside `Dx`.
- Cables in different places heat one another as line sources (9.6.2), which the source asks to be two cable diameters apart.

Three-conductor cable with no shields, sections 9.2.2.3 and 9.2.2.4. From one conductor to the inside of the jacket, with `x` the insulation thickness over the conductor diameter and `ρi`, `ρf` the insulation and the filler:

```
G  = 0.85 · ln(8.3·x + 1)
T1 = ρi/2π · G + 0.031 · (ρf − ρi) · e^(0.67x)
```

`G` is the source's general formula for cores that touch one another and the jacket, where there is twice as much insulation between two conductors as between a conductor and the jacket. `ρf` is that of section 11. Where the jacket leaves more room than three touching cores need, the room is a ring of filler, `3 · ρf/2π · ln(bore / circle around the cores)` for each core. Putting the larger thickness in `G` instead reads 15 to 40% low against the exact solution of section 11. The overall jacket is a plain layer. `rFiller` is reported as in section 11, with the plain insulation layer taken out of `T1`.

Against the exact solution with the bore at one temperature, `T1` is within 3% on eight made-up cables from 12 AWG to 750 kcmil. That one temperature is right under a metal sheath. Under a plastic jacket the heat crowds where the cores touch it, and the source does not count that. Against section 11, which does, the ampacity was 1 to 5% higher in 20 made-up cases: most for one large cable alone, and about 1.5% for a full bank. In random banks it was up to about 7% higher, with large cable and a low load factor. The assumptions say so.

The source has no air-gap constants for PVC, so nonmetallic conduit uses those for fiber duct, as section 3 does. Its envelope formula is also for concrete up to three times as long one way as the other, and section 4 has what is done past that.

`tests/iec-style.test.ts` checks each equation against a value worked by hand, and one duct in earth against the whole calculation worked step by step.

## 14. Current split between parallel cables

Parallel cables of one phase are joined at both ends, so each has the same voltage drop. Where the cables of a circuit are in more than one conduit, the engine solves for how the phase current splits (G. J. Anders, *Rating of Electric Power Cables*, 1997, section 8.3.5.9; `src/engine/parallel.ts`). It applies to both methods. With every current a phasor:

```
Rac · Ii + j Σk Xik · Ik = V      the same V for every cable of the phase
Σ Ii = phase current
Xik = K · log10(Dref / dik),  i ≠ k        Xii = K · log10(Dref / GMR),  GMR = (d/2) · e^(−1/4)
```

`K` is that of section 6, and `Dref` cancels. `GMR` is that of a solid round conductor; stranding changes it by about 1%. Shields bonded at both ends are added as one group of conductors whose currents add to zero, as in section 6.

- `dik` is between duct centers for cables in different ducts, for the reason given in section 6. Inside one duct every pair has the geometric mean distance of the cables there, so two cables of one phase in the same duct share equally. One complete set in each conduit therefore comes out equal.
- `Rac`, and the shield resistance, are the mean of the circuit's cables at their own temperatures. A warmer cable has a little more resistance and would take a little less, so the share of the hottest cable is not understated.
- Every circuit of the bank is solved together, in step with the same phase. A neighbor can change a split by 10% or more.
- The split needs the currents and the currents need the split, so the two are solved in turn until no share moves by 0.0001. If they do not settle in 60 passes the result is not final.
- The split is steady for the whole run: same length, joined at both ends, and no transposition. The current a neighbor drives around the parallel cables of a circuit under 1 A is left out.
- A single-phase circuit with a neutral, and 3/C and 4/C cables (each its own circuit), keep equal shares.

A circuit's ampacity is that of an equal share, so that times the sets it is the phase current. Each conductor reports the current it carries. Shares are magnitudes of currents that are not in step, so they need not average 100%. A cable over 105% gives the `PARALLEL_UNEVEN` warning, which names the highest and the lowest. Until 2027-01-01 every set was taken as equal, which rated some layouts too high.

## 7. Solve modes (Core §5)

The loop is a damped fixed-point iteration on `I` and `T` (damping 0.45), at most 200 iterations or 60 s, stopping when the change is under 0.001 °C and 0.001 A. Otherwise the result is not final.

- **A.** One scale on every solve-for circuit (`I = scale · share`, `share` default 1). Fixed-current circuits stay at the entered load. Fixed-temperature circuits are solved so the conductor stays at the entered temperature. The search keeps the largest scale at which every limited conductor is within its limit.
- **B.** Each solve-for circuit is held at its temperature limit and its current is solved. Each row of a bank can have a different ampacity. Each phase of a circuit carries the same current, so the hottest conductor sits at the limit and the others are cooler. This matters when the phases are in different ducts or have different shield loss. A current-carrying neutral that is hotter than its own limit sets the current too.
- **C.** Currents are fixed, including a solve-for circuit, which must have a load. Temperatures are solved.
- **D.** Each circuit uses its own role.

A fixed-current circuit needs an entered current, and a blank one blocks the run. 0 A is an idle circuit. With both-ends bonding its shields still carry a little induced current; the solve uses 1 µA in the conductor there, because shield loss is held as a multiple of I², and reports 0 A.

A circuit over its limit raises the `OVER_LIMIT` warning, and the results table marks its temperature. This happens in mode C, with a fixed current, and when the neighbors alone heat a solve-for circuit past its limit (its ampacity is then 0 A). The currents are solved together, so a circuit that would need less than 0 A is held at 0 A and the others are solved again without its heat. A solve that did not converge shows no numbers in the table.

A fixed-current circuit that is already over its limit at scale 0 is a blocking error and no uniform ampacity is reported. A fixed-current circuit that reaches its limit first is named, with the warning required by Core.

Emergency is the same solve at `tempEmergC`. A conductor with no emergency limit is held at its normal-run current and reported n/a. Only the steady-state emergency rating is implemented.

## 8. What this build does not do

The IEC-style method for three-conductor cable with shielded conductors, four-conductor cable, or cores that do not all carry the same load (section 13).

Transient emergency ratings, heat-source sensitivity, and the Python reference engine stay for later units. Split phase conductors are accepted when every conduit they use is nonmetallic; a metallic conduit is a blocking error [N29].

## CLI

```
npm run build:cli
node dist-cli/run-bank.js docs/examples/example-bank.dbank.json
```

The example file is commented and its numbers are **EXAMPLE DATA**. The result is JSON, `units: "si"`, with every thermal resistance in K·m/W and thermal ohm-feet, losses, `Rdc`, `Rac`, the Y factors, temperatures and the mutual contributions.
