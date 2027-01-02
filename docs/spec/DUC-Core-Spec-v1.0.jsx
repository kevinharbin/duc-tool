import {
  Page,
  Section,
  Text,
  Callout,
  BulletList,
  NumberedList,
  Table,
  Properties,
  TableOfContents,
  Equation,
  Frac,
  Sqrt,
  Sum,
  Diagram,
  Bars,
  Steps,
  LinkCards,
  Status,
} from "grok/canvas";

export default function App() {
  return (
    <Page
      title="DUC Tool — Core Specification v1.0.1"
      summary="DUC Tool (Ductbank Underground Cable Tool). Core specification v1.0.1, signed off by Kevin Harbin, 19 Nov 2026, for programming. v1.0.1 + Kevin 2026-12-31: the filler of a 3/C cable is 1000 °C·cm/W on screened cores too; with no arrangement entered, cables are calculated as they are drawn. v1.0.1 + Kevin 2026-12-30: Rac has no user override; dielectric loss is counted for all shielded library cable, not only from 25 kV up. v1.0.1 + Kevin 2026-12-24: the resistance of the filler of a 3/C cable includes the crowding of heat where the cores meet the jacket. v1.0.1 + Kevin 2026-12-22: equation (3) uses the concrete resistivity plus the Gb envelope correction between conduits in one envelope; the cradled Xm row is corrected to the sixth root. v1.0.1 + Kevin 2026-12-22: steel conduit loss uses conductor spacing, conduit inside diameter and Rdc, with 1.7 on skin, proximity and circulating loss; this replaces the wall-resistivity form of 2026-12-15, and the 0.8 iron multiplier is dropped. v1.0.1 + Kevin 2026-12-02: ks = kp = 1 for round conductors. v1.0.1 + Kevin 2026-12-01: ± inputs removed, definite numbers only. v1.0.1: engine clarifications approved by Kevin on 19 Nov 2026 in answer to the coding bot's PR #1 questions (B.8 triangular Xm uses 2S/Dsm; soil diffusivity default; μ only beyond Dx; steel conduit pipe loss on by default; no-limit conductors stay at normal current in the emergency solve; cross-bonded with no imbalance entered gives zero circulating loss with a warning; recorded engine defaults). v1.0: spec signed off for programming; the automated network-disabled release-build check is dropped. v0.5.16: Kevin approved the summary table mockup as shown (column order, temperature at the entered load, multi-set totals, '— (fixed load)'); every solve mode uses the same summary columns with mode-specific headers; new open question on keeping the network-disabled release check. v0.5.15: emergency ratings apply in all solve modes (mode A gets a second uniform scaling run to the emergency limits; mode D combines the mode B and C emergency rules); the first release keeps steady-state emergency ratings only, with transient and cyclic ratings left in Extensions phase 4 because getting them wrong is non-conservative. v0.5.14: Kevin approved the mode A fixed-temperature rule, the fixed-circuit limit handling and the mode C load rule; all are decided. v0.5.13: AI testing is limited to Grok Bot and Grok CLI; in mode A a fixed-current circuit stays at its entered load (a heat source, not scaled) with its temperature checked throughout, and in mode C a solve-for circuit is treated the same way; mode A's handling of fixed-temperature circuits has a proposed default, to confirm. v0.5.12: reinforced geometry corrected: the reinforced envelope is larger than Basic; on all four sides the edge sits 1.5 in clear + bar diameter + 3 in clear cover from the outermost conduit OD (5.125 in with #5), replacing the Basic per-side cover; the envelope top stays at the set depth, so conduits sit deeper and results generally differ from Basic; rebar is drawn only, never in the calculation, as a conservative margin. v0.5.11: reinforced variant follows a standard road-crossing detail, rebar drawn only (not thermal), 36 in grade-to-top-of-envelope cover confirmed; the reinforced report is an appendix holding only what differs; optional bare ground in concrete and warning tape in the drawing. v0.5.10: reinforced (road-crossing) defaults from Kevin (#5 rebar at 12 in on center, 1.5 in clear to conduits, 3 in clear to the concrete edge, 36 in minimum cover; rebar extent the full crossing plus 6 ft past each end) with geometry checks; built-in cable list approved. v0.5.9: LV emergency temperature is set by insulation type (thermoset 130 °C default, editable; thermoplastic none unless entered), with its source shown in the report. v0.5.8: grounds are entered per circuit (several allowed) and the neutral may differ in size from the phases; the summary table has a set column order (to review before public release); concrete ρ is a single value with no ± band; new list of possible future features (section 15). v0.5.7: IEEE 835 tolerance is pass at 2% or less, fail above; split-phase neutral/ground and metallic-flag rules are decided; the Wi-Fi-off test is not required. v0.5.6: the IEC 60287 method is built from public secondary sources and labeled 'IEC-style, unverified' everywhere; Neher-McGrath (NEC 310.14(B), validated against IEEE 835) is the default and reference method. v0.5.5 brought split-phase circuits into Core: a circuit's phases may sit in separate conduits only when every conduit involved is nonmetallic; in metallic conduit it is a blocking error [N29]. v0.5.4 recorded receipt of Kevin's IEEE 835 copy and adds a private validation plan against it (section 11); IEC 60287 is still needed. v0.5.3 gave project-wide DXF export a choice: one combined DXF, or individual DXF files per bank (written to a chosen folder in Edge, or delivered as one .zip). v0.5.2 recorded the 18 Nov laptop test: Edge (Chromium) is the primary target browser with Save As through the File System Access API; Firefox is supported with save falling back to a plain download. v0.5.1 added project-wide PDF export (every bank's report in one PDF), project-wide DXF export (every bank's drawing), and Buy Me a Coffee as a second donation method. Defines the main program only: goals, features, and what is in and out of scope. The import feature, reference-software comparison, private companion and later phases are in the DUC Tool — Extensions Specification v0.5. The single v0.4.49 spec is kept unchanged as the archive."
      width="column"
    >
      <TableOfContents
        items={[
          { label: "At a glance", id: "glance" },
          { label: "1. Goals and scope", id: "s1" },
          { label: "2. Delivery and stack", id: "s2" },
          { label: "3. Data model", id: "s3" },
          { label: "4. Built-in cable list", id: "cables" },
          { label: "5. Calculation engine", id: "s5" },
          { label: "6. AI / MCP command interface", id: "s6" },
          { label: "7. NEC references (NFPA 70-2026)", id: "nec" },
          { label: "8. Files and export", id: "s8" },
          { label: "9. UI/UX", id: "s9" },
          { label: "10. Reporting", id: "s10" },
          { label: "11. Verification and QA", id: "s11" },
          { label: "12. Delivery phases", id: "s12" },
          { label: "13. Risks", id: "s13" },
          { label: "14. Open questions", id: "s14" },
          { label: "15. Possible future features (not planned)", id: "s15" },
          { label: "Related pages and sources", id: "src" },
        ]}
      />

      <Section heading="At a glance" id="glance">
        <Properties
          items={[
            { label: "Form", value: "One self-contained HTML file that runs fully offline in a browser: no external data files, installs, accounts, telemetry or network." },
            { label: "Browsers", value: "Primary target: Microsoft Edge (Chromium), opened from a local folder (file://), with Save and Save As through the File System Access API. Supported: Firefox, with save falling back to a plain download to the Downloads folder. Capabilities are feature-detected, never assumed from the browser name." },
            { label: "Save / resume", value: "Each evaluation is one versioned project file (`.dbank.json`) on the local drive, with Save, Save As, Open, recent files and autosave recovery. The file embeds the cable, conduit, spacer and NEC reference data it used." },
            { label: "Banks", value: "A project holds any number of named duct banks (name required, unique). Bank list with Add, Copy, Rename and Delete (confirm, undoable in the session). Each bank is its own section and its own report." },
            { label: "Geometry entry", value: "A new bank starts blank. Three equivalent, synced entry methods: array, direct on the drawing, and individual conduits; plus free placement. No templates, presets or common-layout dropdown." },
            { label: "Methods", value: "Neher-McGrath steady state [N1] (default, validated reference) and an IEC-style steady-state method built from public secondary sources (labeled 'IEC-style, unverified'), with the load-factor method for daily load variation. Method set per bank; only the selected method runs." },
            { label: "Solve modes", value: "A uniform, B individual (default), C temperature check, D mixed. Mode set per bank. No heat map in mode B." },
            { label: "Ratings", value: "Normal and steady-state emergency ratings (e.g. 140 °C for MV-105; 130 °C default for LV thermoset insulation; none for LV thermoplastic unless entered) in the first release." },
            { label: "Circuits", value: "Any number of circuits per conduit; parallel conductors per phase; grounds at 0 A (counted in fill and jam, drawn); neutral current-carrying checkbox." },
            { label: "Reinforced variant", value: "Optional 'Reinforced (road crossing)' variant per bank: same conduits and circuits, encased in a larger envelope with a rebar cage on all four sides; both variants calculated and viewed; the reinforced report is an appendix to the bank's report. Per side, envelope edge = outermost conduit OD + 1.5 in clear + bar diameter + 3 in clear cover (5.125 in with #5), replacing the Basic cover; envelope top at the set depth (at least 36 in), so conduits sit deeper. Editable: clear, bar size (#5 default), cover, spacing (12 in OC). Rebar is drawn only, never in the calculation (conservative)." },
            { label: "AI / agent interface", value: "Documented JSON command interface used by the UI and AI tools alike, plus an MCP connector for Grok Bot and Grok CLI. AI edits behave exactly like user edits, on the same Undo stack." },
            { label: "Exports", value: "PDF report per bank or one project-wide PDF with every bank's report; DXF per bank, or project-wide as one combined DXF or as individual DXF files per bank; SVG, PNG, CSV/XLSX." },
            { label: "Code basis", value: "NFPA 70-2026. Only [N#] reference IDs with article/table numbers and short rule parameters; no copyrighted NEC, IEEE or IEC text or tables in anything shared (IEEE 835 is used only for private validation; IEC-style work cites secondary sources by name and section)." },
            { label: "License", value: "GPL-3.0, free to use and distribute. Code in a private GitHub repo. Kevin is asked again before the repo is made public or the tool is released." },
            { label: "Status", value: <Status tone="success">v1.0.1: Signed off by Kevin Harbin, 19 Nov 2026, for programming (v1.0; v1.0.1 adds approved engine clarifications). 2 open items (section 14), both before public release</Status> },
          ]}
        />
      </Section>

      <Section heading="1. Goals and scope" id="s1">
        <Text>Purpose: compute steady-state conductor temperatures and ampacities for cables in concrete-encased duct banks, direct-buried conduits and direct-buried cables.</Text>
        <Section heading="Goals">
          <BulletList
            items={[
              "Accurate enough to sign off on: numerical error under 0.1%, validated against published worked examples.",
              "Quick to set up and change: a typical six-duct bank is entered in minutes, and a change such as swapping a cable, moving a circuit or changing ρ takes one action and shows the result straight away.",
              "Free for anyone to use, offline, on any modern browser.",
              "Traceable: every NEC-derived value tagged [N#]; every library value carries its source.",
              "AI-ready: AI tools can build, revise and run calculations through the same interface the UI uses, with every change visible and reviewable.",
            ]}
          />
        </Section>
        <Section heading="Users">
          <BulletList
            items={[
              "Primary: power and I&C engineers doing or checking duct bank designs (engineering supervision under NEC 310.14(B) [N1] and 315.60(B) [N2]).",
              "Secondary: designers and EITs entering layouts, and reviewers checking vendor or consultant calculations.",
            ]}
          />
        </Section>
        <Section heading="In scope">
          <BulletList
            items={[
              "Cables from 600 V to 35 kV: 1/C, triplexed, 3/C, and unshielded 4/C, Cu and Al, shielded and unshielded, with or without a jacket (built-in library covers 600 V, MV-105 at 5/8, 15 and 25 kV, and MV-105 1/C at 35 kV: Cu 100%, Al 100% and 133%).",
              "One or more independent, named duct banks per project, each its own section and report; mixed duct sizes and materials; spare or empty ducts.",
              "Duct bank geometry by array, directly on the drawing, one conduit at a time, or free placement; built-in vendor spacer library with Custom spacing.",
              "Any number of circuits per conduit; parallel conductors per phase; grounds and current-carrying neutrals.",
              "Split-phase circuits: a single-conductor circuit's phases spread over separate conduits, allowed only in nonmetallic conduit (blocked in metallic conduit [N29]).",
              "Solve modes A–D (default B) and Neher-McGrath (default) or IEC-style (unverified), both set per bank.",
              "Normal and steady-state emergency ratings.",
              "Reinforced (road crossing) variant per bank.",
              "Load factor and loss factor per circuit (load-factor method), mutual heating, and external heat sources (e.g. steam lines).",
              "One native soil ρ and the concrete ρ, both user-entered, plus ambient earth temperature and burial depth.",
              "MV shield bonding modes (both ends, single-point, cross-bonded) with standing voltage, and the B.8 shield check.",
              "Conduit fill and jam-ratio checks (loud warnings, never blocking).",
              "A built-in library of common cables, conduits and spacers, plus CSV import/export of vendor-specific cable types per calculation.",
              "Saving each evaluation to the local drive and resuming later, with autosave recovery.",
              "AI/agent command interface and MCP connector.",
              "PDF report per bank, or one project-wide PDF containing every bank's report; DXF drawing per bank, or project-wide DXF of every bank (one combined file or individual files per bank); CSV/XLSX tables; SVG and PNG drawings.",
              "Hypothetical design calculations only; mining and heavy-industrial use (long MV feeders, project-level derating policy).",
            ]}
          />
        </Section>
        <Section heading="Out of scope">
          <BulletList
            items={[
              "Cables in air, in tray or aerial.",
              "Pipe-type HPFF/HPGF, submarine cables, tunnels and troughs.",
              "Short-circuit thermal ratings, magnetic fields and cable impedance studies.",
              "IEC 60853 hourly-profile cyclic rating (daily variation is covered by the load-factor method).",
              "Paper-insulated cables.",
              "Local or state NEC amendments: NFPA 70-2026 as published.",
              "Voltage drop and charging current. Dielectric loss of unshielded cable (Wd = 0).",
              "Multiple soil ρ values: no backfill zones and no soil layers.",
              "Soil dry-out: soil ρ is used as estimated or measured (Kevin Harbin, 2026-12-24).",
              "Estimating soil thermal resistivity: ρ always comes from the user.",
              "Field measurements (DTS, thermocouples) and field validation.",
              "Writing DWG directly (DXF is written instead and opens in AutoCAD without loss).",
              "Reading or writing other programs' native project files (`.ugs`, SKM database).",
              "Copyrighted NEC material (Annex B tables, figures, examples or NEC text) in the tool, its repo or anything shared.",
              "Enclosure entry: the tool is never used for duct spacing at enclosure entry.",
              "What-if comparison (the All banks table only lists the results of the banks side by side), named snapshots and case comparison (`case.diff`).",
              "Automatic cable sizing mode; parallel-set or feeder grouping.",
              "Templates, presets or a common-layout dropdown.",
              "Replacing engineering judgment or the engineer's seal.",
              "Import from other programs and a vendor diff view: see Extensions spec, section 1.",
              "Private companion tool (Annex B table checks): see Extensions spec, section 3.",
              "Transient emergency ratings, FEA, thermally interacting banks, layout optimization (phase 4): see Extensions spec, section 4.",
              "Revit 2026 add-in and duct bank family (phase 5): see Extensions spec, section 6.",
              "User guide: see Extensions spec, section 7.",
              "Support / donate links beyond X Money and Buy Me a Coffee: see Extensions spec, section 8.",
            ]}
          />
        </Section>
      </Section>

      <Section heading="2. Delivery and stack" id="s2">
        <BulletList
          items={[
            "UI: TypeScript plus a small framework (Svelte or React), built into one static HTML file that works offline.",
            "Grid editing: an MIT-licensed data grid (AG Grid Community, Glide Data Grid or TanStack Table); not Handsontable (not free for commercial use).",
            "Engine: pure TypeScript module with no UI dependencies, run in a Web Worker so recalculation never freezes the screen.",
            "Command interface: a documented JSON-in/JSON-out layer on the engine and project model. The UI is one client; AI tools are another (section 6).",
            "MCP connector: a separate small local helper running the same engine bundle headless against `.dbank.json` files. The single-file app works fully without it.",
            "Reference engine: a separate Python package (numpy), written from the spec, never ported from the TypeScript; used only for cross-checks.",
            "Files: SheetJS Community for .xls/.xlsx; browser print-to-PDF or pdfmake for reports.",
            "Packaging: the build inlines all code, styles, fonts, libraries and built-in data into one HTML file. No CDN, server, accounts or telemetry.",
            "Storage: project files on the user's chosen local folder; autosave and recent files in the browser's IndexedDB.",
            "Repo and CI: private GitHub repo, GitHub Actions CI. The app is distributed as the single HTML file. The 18 Nov 2026 laptop test showed the file runs from file:// in Edge and Firefox, so no hosted copy is planned (GitHub Pages from a private repo would need a paid plan). Repo location never affects saving.",
          ]}
        />
        <Diagram
          direction="horizontal"
          nodes={[
            { id: "ui", label: "Editor UI", detail: "Drawing, tables, libraries" },
            { id: "mcp", label: "MCP connector", detail: "AI tools" },
            { id: "cmd", label: "Command interface", detail: "JSON in/out" },
            { id: "model", label: "Project JSON", detail: "Versioned schema" },
            { id: "eng", label: "TS engine", detail: "Web Worker" },
            { id: "py", label: "Python reference", detail: "Cross-check" },
            { id: "rep", label: "Outputs", detail: "PDF, CSV, DXF" },
          ]}
          edges={[
            { from: "ui", to: "cmd" },
            { from: "mcp", to: "cmd" },
            { from: "cmd", to: "model" },
            { from: "model", to: "eng" },
            { from: "model", to: "py", dashed: true, label: "test cases" },
            { from: "eng", to: "rep" },
          ]}
        />
      </Section>

      <Section heading="3. Data model" id="s3">
        <Section heading="Project units">
          <Table
            columns={["Quantity", "US customary (default)", "SI (alternate)", "Stored internally (SI)"]}
            rows={[
              ["Lengths in the section (OD, ID, spacing, envelope, depth)", "in", "mm", "m"],
              ["Run and section lengths (bonding)", "ft", "m", "m"],
              ["Conductor size", "AWG / kcmil", "mm² (AWG/kcmil designation kept as the cable name)", "m² (designation stored as text)"],
              ["Temperature", "°C; °F shown alongside on request", "°C", "°C (K for differences)"],
              ["Thermal resistivity", "°C·cm/W", "K·m/W", "K·m/W"],
              ["Resistance", "µΩ/ft", "Ω/km", "Ω/m"],
              ["Losses", "W/ft", "W/m", "W/m"],
              ["Current, voltage", "A, V", "A, V", "A, V"],
            ]}
          />
          <BulletList
            items={[
              "Set per project on Project setup (`project.units`: `us` or `si`); US customary is the default.",
              "Every value is stored and calculated in SI doubles; conversion happens only at display, entry, report, export and API boundaries, so switching units never changes a result. A unit switch is undoable.",
              "Any field accepts an explicit unit (\"36 in\", \"0.9 m\", \"914 mm\"); a bare number is read in project units.",
              "Reports and DXF use the project units (DXF unit header to match).",
              "API/MCP: project units by default; an optional per-request `units` field returns that one request in the other system without changing the project. Every response states its units.",
              "Each input records where it came from (library, user, import, default, or NEC reference [N#]).",
            ]}
          />
        </Section>
        <Section heading="Entities">
          <Table
            columns={["Entity", "Key fields", "Rules"]}
            rows={[
              ["Project", "Name, number, engineer, user comments (free text of up to 5000 characters: sources, assumptions, site standards and specifications; Kevin Harbin, 2026-12-31), code edition (default NFPA 70-2026; the list also has 2023, 2020, and 2017, which are in effect in a state by NFPA's enforcement page as of 2026-08-03, with no state changes; 2008, still in effect in a few, is left out; Kevin Harbin, 2027-01-02), standards module version, units, revision log with author (person or named AI client) and review status", "Holds any number of banks"],
              ["Standards module (built in)", "Versioned, separated section of the app code holding the N# IDs, article/table references and short rule parameters only", "No NEC tables or text; updated with app releases; optional override dataset"],
              ["Case", "Installation type, ambient earth temperature (default 20 °C, source 'Common Use'; Kevin Harbin, 2026-12-31), frequency, tolerances", "Calculation method and solve mode are not case settings; they are set per bank"],
              ["Duct bank", "`name` (required, unique in the project, e.g. 'DB-1'); calculation method (Neher-McGrath, default; or IEC-style, unverified); solve mode (A–D, default B); optional `reinforced` variant (enabled flag; rebar {bar size, default #5 (0.625 in); spacing, default 12 in on center; cage on all four sides}; clear distances {conduit OD to bar, default 1.5 in; bar outer surface to concrete face (cover), default 3 in}; envelope derived per side as outermost conduit OD + clear + bar diameter + cover (default 5.125 in), replacing the Basic per-side cover; top depth of the reinforced envelope, default the bank's set top depth, checked against the minimum, default 36 in; rebar extent along the run, default the full length of the road crossing plus 6 ft past each end; all editable per bank; rebar never in the thermal model); optional drawing items: `bareGrounds[]` in the concrete {x, y, size, material, default #4/0 Cu bare}, 0 A and not a heat source, and `warningTape` {shown, depth below grade, default 6 in}; optional drawing notes (e.g. concrete strength, backfill), no effect on calculation; envelope width, height, top depth (fixed value); concrete ρ; origin convention; layout mode (`array` or `free`; free is one-way from array); array helpers (`blank[]`, `rowCounts[]`, `stagger`); spacer {vendor, separation, columnSizes[]}; the set of conduits", "The model is the conduits plus the envelope; array, drawing and tables are views on it and stay in sync. A new bank starts blank. Each bank is calculated and reported on its own, with no mutual heating between banks. Deleting a bank removes its conduits, circuits and results"],
              ["Conduit", "Position (grid cell or free x,y), trade size, type (built-in or user/CSV) or spare/empty, optional `comment`, optional `grounds[]` with no circuit (bare or insulated, size), `circuits[]`", "Spare and empty ducts stay in the thermal model as air-filled"],
              ["Circuit", "`id`; `cable` {family, rating, material, config, size}; phase arrangement (1/C equilateral, cradled, flat, 3/C, 4/C); `count` = parallel conductors per phase; `role` (fixed I, fixed T, solve-for); `current` or `tmax`; `lf`, loss factor μ; `neutral` {size and material, defaulting to the phase conductor but free to differ; `current-carrying` flag and current (checked: default = phase current, editable; unchecked: 0 A)}; `grounds[]`, entered per circuit, not per phase: zero or more entries, each {count, size, material Cu/Al, bare or insulated}, always 0 A; `bonding` {mode, length}; in-service flag; optional `comment`; `placements[]`: one entry per cable {phase A/B/C/N or ground, parallel set number, conduit ID}, defaulting to the circuit's home conduit", "A circuit's cables normally share one conduit; a 1/C circuit may be split across conduits only if every conduit it uses is nonmetallic (section 5). Multiconductor cables can't be split. A conduit may hold any number of circuits. μ defaults from LF as 0.3·LF + 0.7·LF² (adjustable, shown in the report)"],
              ["Comments", "Conduit and circuit comments", "Plain UTF-8 text, line breaks allowed, max 500 characters, trimmed; over-long is refused in UI and API (kept but flagged on file load). Never affect any calculation"],
              ["Cable type", "Conductor, insulation, shield (incl. Rs and mean diameter DSM [N22]), jacket, dimensions, Rdc, temperature ratings (normal and emergency), emergency-temperature source (`default standard`, `datasheet` or `user`), source citation", "Rac computed from Rdc(T)·(1+Ycs+Ycp), with no user override (Kevin, 2026-12-30)"],
              ["Conduit type", "Built in: Sch 40 PVC, Sch 80 PVC, RGS, EB and DB PVC duct, HDPE and fiberglass by trade size, with OD, ID, area, wall ρ, magnetic flag, `metallic` flag (PVC no, RGS yes)", "Other types (IMC, PVC-coated RGS, heavy wall fiberglass, aluminum…) by user entry or CSV; `metallic` is required for these and a missing value is treated as metallic; steel adds conduit losses (Yp)"],
              ["Thermal inputs", "Native soil ρ, concrete ρ, ambient temperature, ρ source", "Native soil fills everything outside the concrete. Definite numbers only"],
              ["External heat sources", "Location, diameter, W/m or surface temperature", "Steam/process lines"],
              ["Results", "Per position: I, T, Rdc, Rac, Yc, Ys, losses, Ri, Rj, Rsd, Rd, Re, mutual ΔT, sensitivity; per variant (Basic, Reinforced) and per rating (normal, emergency)", "Kept with an input hash"],
            ]}
          />
        </Section>
        <Section heading="Soil thermal resistivity input">
          <BulletList
            items={[
              "ρ is a required user input for earth and concrete; the tool never infers it.",
              "The source list of the earth ρ has the three Annex B values [N4]: AVG 90, Wet 60, and Dry 120 °C·cm/W. That of the concrete ρ has the Annex B 55 °C·cm/W [N4], and that of the ambient temperature has 20 °C as Common Use. Choosing one fills in its value. A blank value says that it is not set; there is no button to accept one, and typing over a filled-in value clears its source (Kevin Harbin, 2026-12-31).",
              "Hints: moist soil 60–90, dry or sandy soil 120 and up, concrete 55–85 °C·cm/W; warning outside 30–300.",
              "Each ρ and the ambient temperature record their source (IEEE 442 field test or field measurement, lab test, geotech report, published soil temperatures, common use, assumed). A value with no recorded source is marked EXAMPLE DATA; an assumed one is listed with the assumptions (Kevin, 2026-12-31). Earth ρ, concrete ρ and ambient temperature are definite numbers only (Kevin, 2026-12-01).",
              "There is no ± input and no uncertainty band. Results use the entered numbers.",
            ]}
          />
        </Section>
        <Section heading="Built-in library">
          <Table
            columns={["Content", "Coverage", "Source / tag"]}
            rows={[
              ["Conductors", "Cu and Al, 14 AWG–2000 kcmil, Class B and compact: area, diameter, Rdc, default ks/kp", "Computed from nominal areas and standard resistivities (ASTM/ICEA basis), not copied from the NEC"],
              ["LV cable types (600 V)", "Cu and Al: THHN/THWN-2, XHHW-2, RHW-2/USE-2 single conductors; 3/C and 4/C TC-ER and MC; VFD TC-ER with symmetrical grounds", "Manufacturer catalog dimensions and ratings"],
              ["MV cable types", "MV-105 only: 5/8, 15 and 25 kV; 100% and 133%; EPR base (TR-XLPE only where a cited vendor product is MV-105); tape shield and concentric neutral with Rs and DSM; 1/C and 3/C; Cu and Al; PVC or CPE/rubber jacket; 105 °C normal, 140 °C emergency", "ICEA S-93-639 / S-94-649 classes and representative catalogs; Generic rows flagged"],
              ["Material properties", "Insulation: EPR, XLPE, PVC with nylon sheath, TR-XLPE (vendor MV-105 row only). Jackets: PVC and CPE/thermoset rubber. Thermal ρ for each; duct wall and concrete defaults; insulation table extensible", "Neher-McGrath and published secondary-source values (IEC-style); max temperatures [N17]"],
              ["Conduits", "Sch 40 PVC, Sch 80 PVC and RGS, every trade size 3/4–6 in, plus 8 in Sch 40 and Sch 80 PVC (RGS stops at 6 in). 1/2 in not built in. Since 2027-01-02 (Kevin Harbin), with the least wall on the maker's sheet: PVC utility duct EB-20, EB-35, DB-60, DB-100 and DB-120; HDPE Sch 40, SDR 11 and SDR 13.5 up to 4 in; fiberglass IPS thin wall and standard wall up to 6 in. Metric set (Kevin Harbin, 2027-01-01): solid PVC N-750 for use underground, IEC 61386-24, 25–160 mm by outside diameter, with the least wall", "Manufacturer data sheets (JM Eagle, Steel Tube Institute / ANSI C80.1, NSF for 8 in PVC, Hoffens N-750, CANTEX and Heritage utility duct, Southwire SPEC 87001, 87003 and 87005, Atkore FRE below ground)"],
            ]}
          />
          <BulletList
            items={[
              "Conduit OD (in), shared by all three types: 3/4 1.050, 1 1.315, 1-1/4 1.660, 1-1/2 1.900, 2 2.375, 2-1/2 2.875, 3 3.500, 3-1/2 4.000, 4 4.500, 5 5.563, 6 6.625, 8 8.625.",
              "Wall (in), same size order. Sch 40 PVC: .113, .133, .140, .145, .154, .203, .216, .226, .237, .258, .280, 8 in .322. Sch 80 PVC: .154, .179, .191, .200, .218, .276, .300, .318, .337, .375, .432, 8 in .500. RGS: .107, .126, .133, .138, .146, .193, .205, .215, .225, .245, .266. ID = OD − 2 × wall.",
              "Built-in rows are read-only and versioned with the app; users copy a row to make a project variant.",
              "Every built-in row carries a source tag shown in the UI and report. Values come from manufacturer, ICEA and product-standard sources; none are invented and no NEC tables are copied.",
              "No paper insulation.",
            ]}
          />
        </Section>
        <Section heading="Built-in duct spacer library">
          <Text>Carlon Snap-Loc (primary, default vendor) and Underground Devices (UDI) Wunpeece (second). Spacers are editable data like the cable library: read-only versioned built-ins, copy-and-edit, other vendors by CSV. Each row cites its catalog document and revision. Spacer information is for entry convenience only and is not printed in the report.</Text>
          <Callout lead="Spacing rule" tone="info">
            Built-in center-to-center spacing, horizontal and vertical, is conduit OD + the spacer's nominal separation (1, 1½, 2 or 3 in). Sch 40 PVC, Sch 80 PVC and RGS share the OD for each trade size. Vendor catalog dimensions are kept as a reference cross-check only; a difference above 1/16 in carries an informational note. Base height (trench bottom to duct center) comes from the catalog.
          </Callout>
          <Table
            columns={["Field", "Meaning"]}
            rows={[
              ["spacer_id, vendor, series", "e.g. CARLON-SNAPLOC-4x2, ABB/Carlon, Snap-Loc"],
              ["part_base, part_intermediate", "Base and intermediate catalog numbers (e.g. S288NJN / S289NJN); one part for one-piece designs (UDI 4W20-2)"],
              ["trade_size", "Conduit trade size the spacer fits"],
              ["separation", "Nominal wall-to-wall separation the spacer holds"],
              ["pitch_h, pitch_v", "Center-to-center spacing used by the tool: conduit OD + separation"],
              ["catalog_pitch_h, catalog_pitch_v", "Vendor's published dimensions, reference only"],
              ["base_to_center", "Trench bottom to center of the bottom duct; bottom-cover hint"],
              ["applies_to", "Sch 40 PVC, Sch 80 PVC, RGS, plus user/CSV types with a matching OD"],
              ["source_url, doc_rev, date, notes", "Catalog citation and any discrepancy notes"],
            ]}
          />
          <Table
            columns={["Carlon Snap-Loc", "Separation", "Built-in c-c, H and V", "Catalog vertical c-c (ref.)", "Catalog horizontal c-c (ref.)", "Base: trench bottom to duct center"]}
            rows={[
              ["2 in: S288/S289 JHN, JJN, JLN", "1½ / 2 / 3", "3.875 / 4.375 / 5.375", "3.88 / 4.38 / 5.38", "4.000 / 4.500 / 5.500 (note)", "4.25"],
              ["3 in: LHN, LJN, LLN", "1½ / 2 / 3", "5.000 / 5.500 / 6.500", "5.01 / 5.51 / 6.51", "5.125 / 5.625 / 6.625 (note)", "4.81"],
              ["4 in: NFN, NHN, NJN, NLN", "1 / 1½ / 2 / 3", "5.500 / 6.000 / 6.500 / 7.500", "5.73 (note) / 6.01 / 6.51 / 7.51", "5.609 / 6.125 / 6.625 / 7.625 (note)", "5.31 (current sheet 4.50, note)"],
              ["5 in: PHN, PJN, PLN", "1½ / 2 / 3", "7.063 / 7.563 / 8.563", "7.07 / 7.57 / 8.57", "7.190 / 7.690 / 8.690 (note)", "5.84"],
              ["6 in: RHN, RJN, RLN", "1½ / 2 / 3", "8.125 / 8.625 / 9.625", "8.14 / 8.64 / 9.64", "8.250 / 8.750 / 9.750 (note)", "6.38"],
              ["8 in: SHN, SJN, SLN", "1½ / 2 / 3", "10.125 / 10.625 / 11.625", "10.14 / 10.64 / 11.64", "10.255 / 10.755 / 11.755 (note)", "7.38"],
            ]}
          />
          <Table
            columns={["UDI Wunpeece (form 041995AG)", "Separation", "Built-in c-c, H and V", "Trench bottom to duct center"]}
            rows={[
              ["2 in: 2W20-2, 2W30-2", "2 / 3", "4.375 / 5.375", "4.188 / 4.688"],
              ["3 in: 3W20-2, 3W30-2", "2 / 3", "5.500 / 6.500", "4.750 / 5.250"],
              ["4 in: 4W10-2, 4W15-2, 4W20-2, 4W30-2", "1 / 1½ / 2 / 3", "5.500 / 6.000 / 6.500 / 7.500", "4.000 / 5.250 / 5.250 / 5.750"],
              ["5 in: 5W15-2, 5W20-2, 5W30-2", "1½ / 2 / 3", "7.063 / 7.563 / 8.563", "5.781 / 5.781 / 6.281"],
              ["6 in: 6W20-2, 6W30-2 (-3 = 3-way)", "2 / 3", "8.625 / 9.625", "6.312 / 6.812"],
              ["8 in: 8W20-2, 8W20-3 (3-way)", "2", "10.625", "7.312"],
            ]}
          />
          <BulletList
            items={[
              "Sources: ABB TDS000674 B (2025) and the older Carlon 3-part spec sheet; the 4 in base height uses the older sheet's 5.31 (consistent 3.06 in bottom clearance). UDI chart form 041995AG (2005), accepted as-is. Carlon spacers are listed for nonmetallic duct; RGS has the same OD, so the spacing applies, with an info note.",
              "One spacer brand and one separation per bank; spacer trade size is the one per-column choice; conduit size is per conduit.",
              "Column rule for mixed sizes: each column's base spacer sets its centerline and spacer size. Horizontal pitch between adjacent columns = (OD1 + OD2)/2 + separation; vertical pitch per column = that column's OD + separation; rows in unlike columns need not line up. Same rule for UDI.",
              "Sizes with no vendor spacer (3/4–1-1/2, 2-1/2, 3-1/2 in): the smallest spacer that fits is used (2, 3 or 4 in), with an info note offering Custom spacing. Never blocked.",
              "Smaller conduit in a larger spacer rests in the bottom of the saddle: x on the column centerline, y lowered by (OD_s − OD_c)/2. The lowered center is used everywhere (spacing, gaps, cover, heat-source positions, checks, DXF, report). In vendor-spacer mode conduit position is derived and read-only; the API returns `center` and `saddleDrop`.",
              "Carlon reducer seat: where a Carlon Snap-Loc reducer holds that exact size and fits the spacer (S287F: 1 in, all spacer sizes, B = 1.106 in, D = 2.15 in; S287J: 2 in, 3 in and larger spacers, B = 1.656 in, D = 3.26 in; ABB TDS000976 A), the conduit center = saddle bottom + reducerSeatOffset + B. reducerSeatOffset = 0.5 in, a named, adjustable constant. Fit check: conduit top and clip top (flange + D − 0.314 in) must stay within the spacer envelope, else a loud non-blocking warning. Worked values relative to the spacer center: 2 in in 4 in, 0.094 below; 1 in in 4 in, 0.644 below; 1 in in 3 in, 0.144 below; 2 in in 3 in, 0.406 above; 1 in in 2 in, 0.419 above (all fit; the last two are tight). UDI, other sizes, and Custom or free layouts use the saddle-bottom rule.",
              "A conduit larger than its column's spacer: loud non-blocking warning; geometry keeps the spacer centerline with the true OD; a reduced positive gap is reported; an overlap is a blocking error (file still saves). Spacer sizes never change automatically; when every conduit in a column is smaller, a gentle smaller-spacer suggestion is offered.",
              "Mutual heating is always calculated from the actual centers, whatever the spacer.",
            ]}
          />
        </Section>
        <Section heading="Adaptability">
          <BulletList
            items={[
              "Cables, conduits, materials, spacers and standards data can be added or changed later without redesign.",
              "Per calculation: vendor or special types come in through CSV or by copying and editing a built-in row, and are saved in the project file.",
              "Built-in data modules are separate, versioned sections of the app code; changes are listed in release notes.",
              "The insulation list is an extensible table (thermal ρ, temperature ratings), not fixed code.",
              "Saved projects keep their embedded data snapshot, so a library change never silently changes an old result.",
            ]}
          />
        </Section>
        <Section heading="Vendor cable types: CSV format">
          <Text>One row per cable type, UTF-8, comma-separated, header row, units in column names. Imported types are saved inside the project file; CSV is the exchange format, not the store. The app exports a blank template with column notes. This is part of the core program and is separate from the later feature that imports from other programs.</Text>
          <Table
            columns={["Column", "Unit", "Req", "Rule / note"]}
            rows={[
              ["`type_id`", "text", "Yes", "Unique; e.g. `OKO-OKOGUARD-15KV-500KCMIL-CU`"],
              ["`status`", "draft / approved / retired", "Yes", "Only approved rows appear in pickers by default"],
              ["`vendor`, `product`, `catalog_number`", "text", "Yes", "As printed in the catalog"],
              ["`catalog_title`, `catalog_page`, `catalog_rev_date`", "text, text, YYYY-MM-DD", "Yes", "Source document citation"],
              ["`source_url`", "URL", "No", "Link to the data sheet"],
              ["`entered_by`, `checked_by`, `entry_date`", "initials, date", "Yes*", "`checked_by` required before status = approved"],
              ["`voltage_kV`, `insulation_level_pct`", "kV, %", "Yes, No", "kV > 0; level 100/133/173"],
              ["`cores`", "1 or 3", "Yes", "Integer"],
              ["`cond_material`", "Cu / Al", "Yes", "Enumerated"],
              ["`cond_size`, `cond_area_kcmil`", "text, kcmil", "Yes", "Area must match size label [N15]"],
              ["`stranding`", "enum", "Yes", "Class B, compact, compressed, segmental. Round solid and stranded conductors, Cu or Al, use ks = kp = 1 (Kevin Harbin, 2026-12-02). Segmental conductors have no default: enter ks and kp from a cited source"],
              ["`ks`, `kp`", "–", "No", "Override of the round-conductor default of 1; flagged. Required for segmental conductors"],
              ["`cond_od_in`", "in", "Yes", "> 0"],
              ["`rdc_20C_ohm_kft`", "Ω/1000 ft at 20 °C", "Yes", "Checked against built-in conductor data within ±3%"],
              ["`ins_material`, `ins_thk_in`", "enum, in", "Yes", "From the extensible insulation table; thickness > 0"],
              ["`ins_rho`", "°C·cm/W", "No", "Defaults by material; flagged when defaulted"],
              ["`ins_sic`, `ins_df`", "–", "No", "For dielectric loss of shielded cable. Blank uses the typical value for the insulation"],
              ["`shield_type`", "enum", "Yes", "none, tape, wire, concentric neutral, LC"],
              ["`shield_thk_in`, `shield_mean_dia_in`, `shield_rdc_ohm_kft`", "in, in, Ω/1000 ft", "If shielded", "Rs and DSM feed the B.8 check [N22] [N24]"],
              ["`armor_type`, `armor_thk_in`", "enum, in", "No", "Interlocked, wire, none"],
              ["`jacket_material`, `jacket_thk_in`, `jacket_rho`", "enum, in, °C·cm/W", "Yes, Yes, No", "Thickness may be 0 for unjacketed"],
              ["`overall_od_in`", "in", "Yes", "Must match the sum of layers within 3%"],
              ["`ground_count`, `ground_size`, `ground_insulated`, `ground_od_in`", "–, text, yes / no, in", "No", "Grounds built into a 3/C cable (Kevin, 2026-12-31). Last in the file. Drawn and reported; they do not enter the calculation. A blank count is 1, and a blank diameter is that of a built-in wire of the same gauge"],
              ["`temp_normal_C`", "°C", "Yes", "Checked against insulation rating [N17]"],
              ["`temp_emerg_C`, `temp_sc_C`", "°C", "No", "Emergency and short-circuit limits; `temp_emerg_C` drives emergency ratings. If blank on an LV row, the insulation-type default applies (thermoset 130 °C; thermoplastic none)"],
              ["`temp_emerg_source`", "enum", "No", "`default standard`, `datasheet` or `user`; set to `datasheet` when a vendor value is entered with its citation"],
              ["`notes`", "text", "No", "Free text"],
            ]}
          />
          <BulletList
            items={[
              "Imperial column names by default; a metric file uses `_mm`, `_ohm_km` suffixes. One unit per column.",
              "Validation on load: required fields, ranges, enums, unique type_id, dates, layer consistency, Rdc and temperature checks. Errors listed by row and column; invalid rows are not usable.",
              "Values come from catalogs and are never invented; a row with a missing citation stays draft.",
            ]}
          />
          <Steps
            steps={[
              { title: "Add or edit a type", detail: "Import a CSV, paste rows from a data sheet into the library table, or copy a built-in row and edit it." },
              { title: "Cite the source", detail: "Fill vendor, catalog, page and revision date; the row stays draft until they are present." },
              { title: "Validate", detail: "The tool checks the row and shows errors inline." },
              { title: "Check and approve", detail: "A second person fills `checked_by`; status becomes approved." },
              { title: "Save and reuse", detail: "Types are saved in the project file; export writes a CSV with stable column order, sorted by type_id." },
            ]}
          />
        </Section>
      </Section>

      <Section heading="4. Built-in cable list" id="cables">
        <Text>Ten type families, each expanded by voltage class, insulation level, conductor material and size into library rows. Starting catalogs: Southwire and Prysmian (General Cable lines now come from Prysmian North America data sheets). Numeric data is entered from the cited data sheets and ICEA classes, then double-checked; Kevin approved the list as shown on 19 Nov 2026.</Text>
        <Table
          columns={["#", "Group / type", "Construction", "Conductor and sizes", "Generic or vendor", "Generic reference", "Reference products"]}
          rows={[
            ["L1", "LV 600 V: THHN/THWN-2", "1/C, PVC insulation, nylon sheath, 90 °C", "Cu and Al, 14 AWG–1000 kcmil", "Vendor (Cu); Generic (Al)", "UL 83; ICEA S-95-658", "Southwire SIMpull THHN/THWN-2 Copper"],
            ["L2", "LV: XHHW-2", "1/C, XLPE, 90 °C wet/dry", "Cu and Al (AA-8000), 14 AWG–1000 kcmil", "Vendor (Al); Generic (Cu)", "UL 44; ICEA S-95-658", "Southwire SIMpull XHHW-2 (Al)"],
            ["L3", "LV: RHH/RHW-2/USE-2", "1/C, XLPE, 90 °C, direct-burial rated", "Cu and Al, 14 AWG–1000 kcmil", "Vendor (Cu); Generic (Al)", "UL 44, UL 854; ICEA S-95-658", "Southwire RHH/RHW-2/USE-2 Copper (SPEC 10010)"],
            ["L4", "LV: TC-ER multiconductor", "3/C and 4/C XHHW-2 with ground, PVC jacket", "Cu and Al, 14 AWG–1000 kcmil", "Vendor (Cu); Generic (Al)", "UL 1277; ICEA S-95-658", "Southwire CU 600/1000 V XLPE PVC jacket XHHW-2, CT rated"],
            ["L5", "LV: MC feeder", "3/C and 4/C, aluminum armor, with or without PVC jacket", "Cu and Al, 14 AWG–1000 kcmil", "Vendor where dimensions are published; Generic otherwise", "UL 1569; ICEA S-95-658", "Prysmian Feeder MC"],
            ["L6", "LV: VFD cable, TC-ER, symmetrical grounds", "XLPE conductors, three symmetrical grounds, shield, jacket", "Cu and Al, per data sheet", "Vendor (Cu); Generic (Al)", "UL 1277; ICEA S-95-658", "Southwire Machine Flex TCU VFD (SPEC 45442); Prysmian CVTC VFD (SPEC 4580); Prysmian AIRGUARD VFD (SPEC 10400); Prysmian AIRGUARD EX VFD (SPEC 10000) for 250 kcmil and larger"],
            ["M1", "MV-105 EPR, 1/C, tape shield", "5/8, 15, 25 kV; 100% and 133%; 5 mil Cu tape; PVC or CPE jacket", "Cu and Al, smallest practical ICEA size to 1000 kcmil", "Vendor (15 kV 133% Cu and Al); Generic (other ratings)", "ICEA S-93-639; UL 1072", "Prysmian Uniblend (SPEC 6355, 6360); Southwire SPEC 46304 and SIMpull PVC MV-105"],
            ["M2", "MV-105 EPR, 3/C, tape shield", "5/8, 15, 25 kV; 100% and 133%; grounds; PVC or CPE jacket", "Cu and Al, smallest practical ICEA size to 1000 kcmil", "Vendor (15 kV 133% Cu); Generic (others)", "ICEA S-93-639; UL 1072", "Southwire SPEC 46402; Prysmian 3/C EPR MV-105"],
            ["M5", "MV-105 EPR, 1/C, concentric neutral", "5/8, 15, 25 kV; 100% and 133%; Cu concentric neutral; PVC jacket", "Cu and Al, smallest practical ICEA size to 1000 kcmil", "Vendor (15 kV 133% Cu); Generic (others)", "ICEA S-94-649; UL 1072", "Southwire 15 kV NL-EPR 133% concentric neutral SIMpull PVC MV-105"],
            ["M6", "MV-105 TR-XLPE, 1/C, tape shield", "5/8, 15, 25 kV; 100% and 133%; 5 mil Cu tape; PVC jacket", "Cu and Al, smallest practical ICEA size to 1000 kcmil", "Vendor (5/8 kV Cu); Generic (others)", "ICEA S-93-639; UL 1072", "Southwire SPEC 46106"],
          ]}
        />
        <BulletList
          items={[
            "Generic rows (no cited vendor product) carry a 'Generic' flag and their reference standards, shown in the library table, UI and report. NEC Chapter 9 dimensions are not reproduced in any row.",
            "Vendor rows carry vendor, product line, spec number, catalog number, page and revision date; read-only (copy to modify).",
            "Metric set since 2027-01-01 (Kevin Harbin): families L7 and L8 (0.6/1 kV XLPE, 1/C and 3/C) and M7 and M8 (3.6/6 to 18/30 kV XLPE with copper tape screens, 1/C and 3/C), Cu and Al, in mm², from Prysmian catalogs to IEC 60502. `project.sizes`, us or metric, set with `project.update`, chooses which built-in cables and conduits the lists offer. It changes no value: what is already in the project stays, and the project's own cables and conduits are always offered. Units and frequency are separate settings. Their catalog prints no tape size, so 0.127 mm lapped 25% is used and listed as an assumption.",
            "Built in since 2026-12-24 (Kevin Harbin): 35 kV 1/C, Southwire SPEC 46701 (Cu 100%), 46709 (Al 100%) and 46710 (Al 133%); 46702 (Cu 133%) since 2027-01-02. Not built in (vendor CSV or later data update): other 35 kV, MV-90 TR-XLPE, MP-GC, MC-HL, PE/LLDPE and LSZH jackets.",
            "MC armor (L5) is not a shield.",
            "LV emergency temperature by insulation type (decided 18 Nov 2026): thermoset insulation (XHHW-2, RHW-2/USE-2 and the XLPE or EPR conductors in L2–L6) defaults to 130 °C emergency, citing ICEA S-95-658 / NEMA WC 70 (current edition to confirm). Thermoplastic insulation (L1 THHN/THWN-2) has no emergency rating unless the user enters one. The user can edit any value. Vendor data sheets (e.g. Southwire, Prysmian) can confirm a specific cable, and then the source becomes 'datasheet'. Standards are cited by name only.",
          ]}
        />
        <LinkCards
          links={[
            { title: "Southwire SIMpull THHN/THWN-2 Copper", site: "southwire.com", href: "https://cabletechsupport.southwire.com/en/cablespec/download_cable/?cable=49644&country=US" },
            { title: "Southwire SIMpull XHHW-2 (aluminum)", site: "southwire.com", href: "https://assets.southwire.com/ImConvServlet/imconv/836164cc4dc80e4ac0ec0972a6b09958347c109d/origin?assetDescr=Simpull+XHHW-2.spec" },
            { title: "Southwire RHH/RHW-2/USE-2 Copper (SPEC 10010)", site: "southwire.com", href: "https://www.southwire.com/wire-cable/building-wire/rhh-rhw-2-use-2-copper-silicone-free-/p/SPEC10010" },
            { title: "Southwire CU 600/1000 V XLPE PVC jacket XHHW-2 (TC)", site: "southwire.com", href: "https://cabletechsupport.southwire.com/en/cablespec/download_cable/?cable=1160&country=US" },
            { title: "Southwire Machine Flex TCU VFD TC-ER (SPEC 45442)", site: "southwire.com", href: "https://cabletechsupport.southwire.com/en/cablespec/download_spec/?country=US&spec=45442" },
            { title: "Southwire 15 kV NL-EPR 133% TS CPE MV-105 (SPEC 46304)", site: "rhodessales.com", href: "http://rhodessales.com/wp-content/uploads/2017/12/SPEC46304CU1C220NLEPRtapeCPE15KV133-MV105.pdf" },
            { title: "Southwire 15 kV NL-EPR 133% TS SIMpull PVC MV-105", site: "southwire.com", href: "https://cabletechsupport.southwire.com/en/cablespec/download_cable/?cable=940&country=US" },
            { title: "Southwire MV-105 3/C NL-EPR 133% TS PVC (SPEC 46402)", site: "southwire.com", href: "https://cabletechsupport.southwire.com/en/tile/56/spec/46402/?country=US" },
            { title: "Southwire 15 kV NL-EPR 133% concentric neutral SIMpull PVC MV-105", site: "southwire.com", href: "https://cabletechsupport.southwire.com/en/cablespec/download_cable/?cable=2751&country=US" },
            { title: "Southwire CU 5/8 kV TRXLPE SIMpull PVC MV-105 (SPEC 46106)", site: "southwire.com", href: "https://cabletechsupport.southwire.com/cablespec/download_cable/?cable=4634&country=US" },
            { title: "Prysmian Uniblend PVC High Speed 15 kV 133% MV-105 (SPEC 6355)", site: "na.prysmian.com", href: "https://na.prysmian.com/sites/na.prysmian.com/files/media/documents/Uniblend%C2%AE%20PVC%20High%20Speed%20-%20SPEC%206355.pdf" },
            { title: "Prysmian Aluminum Uniblend Easy Glider 15 kV MV-105 (SPEC 6360)", site: "na.prysmian.com", href: "https://na.prysmian.com/sites/na.prysmian.com/files/media/products/Aluminum%20Uniblend%C2%AE%20Easy%20Glider%C2%AE%20SPEC%206360.pdf" },
            { title: "Prysmian Industrial and Construction line card", site: "na.prysmian.com", href: "https://na.prysmian.com/sites/na.prysmian.com/files/2025-04/Prysmian%20%26%20Encore_Industrial%20%26%20Construction%20Line%20Card.pdf" },
            { title: "Prysmian CVTC VFD TC-ER (SPEC 4580)", site: "na.prysmian.com", href: "https://na.prysmian.com/product-center/electrification/cvtc-vfd-cable-spec-4580" },
            { title: "Prysmian AIRGUARD VFD (SPEC 10400)", site: "na.prysmian.com", href: "https://na.prysmian.com/sites/na.prysmian.com/files/media/products/AIRGUARD%C2%AE%20VFD%20SPEC%2010400.pdf" },
            { title: "Prysmian AIRGUARD EX VFD (SPEC 10000)", site: "na.prysmian.com", href: "https://na.prysmian.com/sites/na.prysmian.com/files/media/products/AIRGUARD%C2%AE%20EX%20VFD%20SPEC%2010000.pdf" },
          ]}
        />
      </Section>

      <Section heading="5. Calculation engine" id="s5">
        <Section heading="Methods">
          <BulletList
            items={[
              "Neher-McGrath (AIEE 57-660), as used for NEC 310.14(B) [N1], including its load-factor treatment of daily load variation.",
              "Neher-McGrath is the default for new banks and the validated reference method (NEC 310.14(B) [N1], checked against IEEE 835 and the Annex B cases).",
              "IEC-style method (losses, Rac, sheath circulating and eddy losses, thermal resistances, duct-bank geometric factor) following the structure of IEC 60287-1-1 and 60287-2-1. It is built only from public secondary sources: G. J. Anders, 'Rating of Electric Power Cables' (IEEE Press), published IEEE and CIGRE papers including CIGRE TB 880, and vendor or utility guides. No IEC copy was used. It covers single-conductor cable, and three-conductor cable with no shields on its conductors, in conduit or laid in the earth with no conduit (Kevin Harbin, 2027-01-01); three-conductor cable with shielded conductors is refused until there is a better source for it (docs/ENGINE.md section 13). The spec and code cite these by source name and section only, and write equations in our own notation, with no IEC text or tables reproduced.",
              "The IEC-style method is labeled 'IEC-style, unverified' wherever a method name appears: method picker, results header, heat-map labels, PDF report (front page, running header and method section), DXF title text, CSV/XLSX headers, and every AI/MCP response (`method: \"iec-style\"`, `verified: false`). Choosing it shows a one-line note that Neher-McGrath is the validated reference.",
              "Both are in the MVP. The method is selected per bank; only the selected method runs, and results are labeled with it.",
              "Mutual heating: Kennelly image method. Duct bank envelope: geometric factor Gb. Past a concrete section 3 times as long on one side as on the other, which Gb does not reach, what the concrete adds is found at each conduit by heat conduction, for both methods (Kevin Harbin, 2027-01-01; docs/ENGINE.md section 4).",
              "Dielectric loss (Kevin Harbin, 2026-12-24; all shielded library cable since 2026-12-30, before that only 25 kV and up): 2πf·C·U0²·tan δ at the rated voltage, steady at a loss factor of 1. A cable printed with two ratings uses the higher one. Zero for unshielded cable. Permittivity and tan δ by insulation: EPR 3.2 and 0.008, XLPE 2.4 and 0.0003 (typical values from the Southwire Power Cable Manual, 4th edition, chapters 3 and 6; Kevin Harbin, 2026-12-31), editable on the circuit and listed with the assumptions. The earlier, uncited values of an older file stay EXAMPLE DATA until its built-in data is updated.",
            ]}
          />
        </Section>
        <Section heading="Core equations (outline)">
          <Equation label="(1)">
            {"I = "}
            <Sqrt>
              <Frac num="Tc − (Ta + ΔTd)" den="Rdc · (1 + Yc) · R′ca" />
            </Sqrt>
            {" × 10³  A"}
          </Equation>
          <Text>(1) Neher-McGrath, per NEC 310.14(B) [N1], with Rdc in µΩ/ft at Tc and R′ca in thermal Ω·ft. ΔTd covers mutual heating from other positions only. R′ca = Ri + qs·Rsd + qs·Rd + qe·R′e; the load factor enters R′e through the fictitious diameter Dx.</Text>
          <Equation label="(2)">
            {"I = "}
            <Sqrt>
              <Frac num="Δθ" den="R·T1 + n·R·(1 + λ1)·T2 + n·R·(1 + λ1 + λ2)·(T3 + T4)" />
            </Sqrt>
          </Equation>
          <Text>(2) IEC-style (unverified) form in our own notation, from public secondary sources (Anders; CIGRE TB 880), with Wd = 0. λ1 and λ2 are the sheath and armor/conduit loss factors; T1 to T4 are the thermal resistances.</Text>
          <Equation label="(3)">
            {"Δθp = "}
            <Sum from="k ≠ p" />
            <Frac num="Wk" den="2π" />
            {" · [ρc · ln(d′pk / dpk) + (ρe − ρc) · ln(10) · Gb]"}
          </Equation>
          <Text>(3) Image-method temperature rise at position p from every other heat source k (d′ = distance to k's image above the ground surface), for conduits in one concrete envelope. Gb is the envelope geometric factor (log10 form), as in the self-heating term. With no concrete, or for a source outside the envelope, the bracket is ρe · ln(d′pk / dpk). Shown for a loss factor of 1. Corrected with Kevin's approval, 2026-12-22; the earlier form used one ρ for the whole path. Exact constants are checked against the source papers during the build.</Text>
        </Section>
        <Section heading="Solve modes (set per bank)">
          <Table
            columns={["Mode", "Definition", "Use", "Heat map"]}
            rows={[
              ["A. Uniform ampacity", "One scale factor on all solve-for circuits, raised together until any circuit reaches its temperature limit; fixed-current circuits stay at their entered load (rules below)", "Matches the NEC Annex B tables [N6] and IEEE 835", "Yes"],
              ["B. Individual ampacity (default)", "Each solve-for circuit runs at its own temperature limit, with every circuit's losses coupled into the others' temperatures", "Default for new banks; outer positions get their full ampacity", "No: the drawing shows the ampacity in each duct"],
              ["C. Temperature check", "All currents fixed (a solve-for circuit is held at its entered load); solve every temperature", "Checking a design at known loads", "Yes"],
              ["D. Mixed", "Each circuit is fixed current, fixed temperature, or solve-for", "Real projects", "Yes"],
            ]}
          />
          <BulletList
            items={[
              "Each bank has its own solve mode and method picker; switching either marks results stale until re-run.",
              "Results headers, heat-map labels and report captions state both, e.g. 'Neher-McGrath · mode B (individual ampacity)' or 'IEC-style, unverified · mode C (temperature check)'.",
              "Mode B is not unique in general, so the tool states the rule it used and reports iterations and residuals; it reports the limiting cable per circuit.",
              "Mode A, fixed-current circuits (decided v0.5.13; limit handling approved v0.5.14): the circuit stays at its entered load throughout and acts as a heat source; it is not scaled. Its conductor temperature is checked against its limit at every step. If it reaches its limit before any scaled circuit does, scaling stops there and that fixed circuit is reported as the limiting circuit, with a loud warning: 'Limited by fixed-current circuit <id> at <I> A; the uniform ampacity is set by a fixed load, not by the scaled circuits.' If it is already over its limit at the starting point (scaled circuits at 0 A), the run returns a blocking result error naming the circuit, its load, its temperature and its limit; no uniform ampacity is reported and the file still saves.",
              "Mode C, solve-for circuits (decided v0.5.13; load rule approved v0.5.14): treated the same way. The circuit is held at its entered load and its temperature is solved and checked against its limit; over the limit is reported as for any other circuit in mode C. A solve-for circuit with no load entered is a blocking validation error in mode C ('enter a load for <id>').",
              "Mode A, fixed-temperature circuits (decided v0.5.14): the circuit is ignored for scaling. At each scaling step its current is solved so its conductor sits at the entered temperature (as in mode D), and that current is its heat contribution. Its limit still applies: an entered temperature above the insulation limit is a blocking validation error. If heating from the other circuits pushes it to its entered temperature at 0 A, the run stops with a loud warning naming the circuit, and the last valid scale factor is reported.",
              "Result columns (decided v0.5.16): every mode uses the same summary columns (section 10); only the headers change by mode.",
            ]}
          />
        </Section>
        <Section heading="Emergency ratings">
          <BulletList
            items={[
              "First release: steady-state runs at each cable's emergency limit (`temp_emerg_C`, e.g. 140 °C for MV-105) instead of the normal limit.",
              "LV limits come from the insulation type: thermoset (XHHW-2, RHW-2, USE-2; XLPE/EPR) defaults to 130 °C per ICEA S-95-658 / NEMA WC 70 (edition to confirm), editable; thermoplastic (THHN/THWN-2) has none unless the user enters one. A circuit with no emergency limit shows 'n/a' for its emergency result, with a note; in the emergency solve it stays at its normal current (decided v1.0.1).",
              "Each emergency temperature records its source: default standard, datasheet (vendor, product, spec or page) or user entry.",
              "Emergency applies in all solve modes (decided v0.5.15), shown beside the normal result:",
              "Mode A: a second uniform scaling run raises the solve-for circuits together until any circuit reaches its emergency limit; the uniform emergency ampacity is reported beside the normal one. Fixed-current circuits stay at their entered load and fixed-temperature circuits hold their entered temperature, neither scaled, each checked against its emergency limit, with the same limit handling as the normal run (loud warning when one limits first; blocking result error when one starts over its emergency limit).",
              "Mode B: emergency ampacity per solve-for circuit. Mode C: conductor temperature at the entered loads checked against each emergency limit.",
              "Mode D: solve-for circuits get an emergency ampacity as in mode B; fixed-load circuits get a temperature check against their emergency limit as in mode C; fixed-temperature circuits keep their entered temperature.",
              "First release is steady-state emergency only (decided v0.5.15). Time-limited transient emergency and cyclic ratings (IEC 60853-style: thermal capacitances, preload, attainment factor, 10-minute minimum duration, 2.5× cap; ducts slow the thermal response considerably) stay in Extensions phase 4. Reason: transient ratings can be roughly 2× the steady-state value, so an error there is non-conservative; steady-state emergency is the safe first step.",
              "Background only: ELEK, 'Emergency and cyclic ratings of HV cables' (Sources). Its tables have apparent copy errors (e.g. Table V repeats Table III), so it is not a validation source.",
            ]}
          />
        </Section>
        <Section heading="MV shield circulating current: B.8 check">
          <Text>The full method calculates shield losses directly (Ys = Ysc + Yse) from the actual geometry and bonding. The B.8 correction [N22] runs as an independent check beside the full result, implemented from public sources (Neher-McGrath 1957, IEEE 525-2016) and cited by section number only.</Text>
          <Equation label="(4)">
            {"I2 / I1 = "}
            <Sqrt>
              <Frac num="1 + Yc1" den="1 + Yc1 + Ysc" />
            </Sqrt>
          </Equation>
          <Equation label="(5)">
            {"Ysc = "}
            <Frac num="Rs" den="Rdc" />
            {" · "}
            <Frac num="Xm²" den="Xm² + Rs²" />
          </Equation>
          <Table
            columns={["Geometry", "Xm (µΩ/ft)", "Tool input"]}
            rows={[
              ["Flat, equally spaced", "52.92·log10(2S/DSM)", "S = axial spacing between adjacent cables"],
              ["Equilateral triangular (triplexed or trefoil)", "52.92·log10(2S/Dsm) at 60 Hz (corrected v1.0.1; the earlier S/DSM was a transcription slip)", "S = c-c spacing between cables; Dsm = mean shield diameter"],
              ["Cradled in conduit", "52.92·log10[(2.52S/DSM) · (1 − (S/(DP − S))²)^(1/6)] at 60 Hz (corrected with Kevin's approval, 2026-12-22; the earlier form had a sixth power and a square root)", "DP = conduit inside diameter; triangular when S/(DP − S) is above √3/2"],
            ]}
          />
          <BulletList
            items={[
              "Applies only to both-ends bonding; single-point and cross-bonded give Ysc = 0 and a factor of 1.",
              "Xm values are in µΩ/ft at 60 Hz. S is the center-to-center spacing and Dsm (DSM) the mean shield diameter, in the same units.",
              "Split circuits: S comes from the actual cable centers in their separate conduits, using the flat formula for equally spaced cables in a row; other layouts use the geometric mean distance, flagged approximate. The cradled formula applies only to cables sharing one conduit.",
              "Output per MV position: Xm, Ysc, the B.8 factor and the corrected value beside the full result; a full result more than 2% less conservative than B.8 is highlighted.",
            ]}
          />
        </Section>
        <Section heading="Shield bonding modes">
          <Table
            columns={["Mode", "Shield losses", "Standing voltage", "Plain impact"]}
            rows={[
              ["Both ends (solid)", "Circulating λ1′ plus eddy λ1″", "None at normal load", "Circulating current heats the cable, so ampacity drops; simplest to install"],
              ["Single-point", "Eddy λ1″ only", "Reported, rising to the open end with load and run length", "Higher ampacity; standing voltage limits run length"],
              ["Cross-bonded", "Eddy λ1″; λ1′ from the entered minor-section imbalance; with no imbalance entered, λ1′ = 0 and a warning says circulating loss is assumed zero (decided v1.0.1)", "Reported per minor section", "Near single-point ampacity on long runs; needs link boxes"],
            ]}
          />
          <BulletList
            items={[
              "Defaults, editable with no confirm prompt: no metallic shield = None (locked); shielded MV (M1, M2, M5, M6) = single-point; L6 VFD overall shield = both ends. The default reapplies when the cable type changes between unshielded and shielded.",
              "Run length (single-point) or minor-section length (cross-bonded) is entered in the picker. A single-point circuit with no length still runs; its standing voltage shows 'enter run length'.",
              "3/C cables keep their own shield-loss treatment; bonding still sets whether circulating current is included.",
            ]}
          />
        </Section>
        <Section heading="Circuits, grounds and neutrals">
          <BulletList
            items={[
              "A conduit may hold any number of circuits. Each has its own ID, cable selection, arrangement, parallel conductors per phase, role and load, load factor and bonding.",
              "By default all conductors of a circuit (every phase, parallel conductors, neutral and ground) sit in one conduit.",
              "Split-phase circuits: the tool treats a circuit as split when its cables' placements (circuit + phase + set) name more than one conduit; no separate switch. Splitting is allowed only when every conduit holding any of that circuit's cables is nonmetallic (PVC, HDPE, fiberglass/RTRC and similar). If any of them is metallic (RGS/RMC, IMC, EMT, aluminum, PVC-coated steel), it is a blocking error naming the circuit and the metallic conduit(s) and citing [N29]. The file still opens and saves; the run is blocked until the cables are regrouped or the conduit is changed. Multiconductor cables can't be split. Each split must have at least one phase conductor in each conduit it uses; a conduit holding only that circuit's neutral or ground is a blocking error.",
              "Neutral and ground placement in a split circuit (decided 18 Nov 2026): the neutral and each EGC may go in any conduit that holds at least one of the circuit's phase conductors. By default both follow phase A of set 1. There is no rule for how many grounds each conduit needs; a split circuit with no EGC only gets the usual note.",
              "Thermal treatment of split circuits is the same as for any cable: each cable is its own heat source at its drawn position, conduit internal resistances use each conduit's actual contents, and fill and jam are checked per conduit (jam is 'n/a' for one cable in a conduit). Parallel cables of a phase in separate conduits share its current by their impedance and drawn position, with the other circuits counted; the rating uses that split, and a cable over 105% of an equal share gives a PARALLEL_UNEVEN warning. Parallel cables in one conduit share equally (Kevin Harbin, 2027-01-01; until then every set was taken as equal).",
              "Shield and sheath losses in split MV circuits come from the actual cable centers across the conduits, under the circuit's existing bonding setting. Wider spacing raises circulating loss with both-ends bonding (λ1′ shown, with a loud warning on split circuits) and raises standing voltage with single-point or cross-bonding (reported). Unequal spacing uses the geometric mean distance and is flagged approximate.",
              "Every cable is a separate heat source at its drawn position, so mutual heating inside a conduit is computed directly. NEC adjustment factors for more than three current-carrying conductors are not applied (that would double-count).",
              "Grounds are entered per circuit, not per phase, and a circuit can have several (e.g. two #4 Cu EGCs as one entry with count 2, or separate entries of different sizes). They carry 0 A (no heat) but count in fill and jam, are drawn, and are part of the bundle geometry. Multiconductor cables show the vendor ground from cable data. 'Add ground' (bare or insulated, chosen size and count) is offered on single-conductor circuits and on empty conduits.",
              "The neutral may be a different size (and material) from the phase conductors; it defaults to the phase size. Its OD comes from its own size for fill, jam and drawing, and its own Rdc is used when it is current-carrying.",
              "Neutral 'current-carrying' checkbox per circuit: checked, the current defaults to the phase current and is editable, as a percent of the phase current or in amps for each set (Kevin Harbin, 2027-01-02) (harmonics can exceed phase current) and the neutral is a heat source; unchecked, 0 A.",
              "Parallel sets of a cable or a neutral smaller than 1/0 AWG are allowed with a loud warning (drawing, circuit panel, `validate`, `calc.run`, and report) and never block [N30]. The size comes from the cable data, or from its DC resistance when no size is given. Grounds are not checked. Parallel 3/C and 4/C cables are entered as separate circuits, so they are not checked (Kevin Harbin, 2026-12-31). The section and the size are the same in the 2023 and 2026 editions.",
              "Every cable counts toward the 600-cable banner and 1,500-cable cap.",
            ]}
          />
        </Section>
        <Section heading="Conduit fill and jam ratio">
          <BulletList
            items={[
              "Fill on the combined contents of each conduit (all circuits and grounds): limit 53% / 31% / 40% by cable count [N11], area from cable ODs and the conduit ID.",
              "Jam ratio only when the conduit holds three conductors of equal OD and any other cable in it, such as a ground, is less than half that OD; warning band 2.8–3.2 [N12]. Otherwise 'n/a'. [N12] gives no size for the other cable; half is an engineering choice (Kevin Harbin, 2026-12-31).",
              "Failures warn loudly (banner, highlighted ducts, report, `validate` and `calc.run`) and never block.",
              "Size suggestion: each failure names the next larger trade size of the same material that clears both checks (checked size by size), with one-click Apply (one undoable change, that conduit only; spacer and overlap checks re-run). If none up to 6 in RGS / 8 in PVC works, the message says so. API: `suggestedSize` or null with a reason.",
            ]}
          />
        </Section>
        <Section heading="Load variation: load-factor method">
          <Text>Daily load variation uses only the Neher-McGrath / Annex B load-factor method [N1] [N4]: the user enters load factor LF (average ÷ peak) and optional loss factor μ; losses inside the fictitious diameter Dx are at peak and the soil beyond Dx sees average losses. Output is the peak ampacity for that LF; LF 100% means steady state. A note says LF below 100% must be verifiable by measurement or calculation [N23].</Text>
          <Text>Dx is computed from the soil thermal diffusivity as in Neher-McGrath. The diffusivity is either the method's default constant or derived from earth ρ; this is a per-bank method option (default: constant), shown with the Dx value in the report. The option exists so published worked examples that derive Dx from ρ can be reproduced.</Text>
          <Text>Diffusivity default (decided v1.0.1): 5×10⁻⁷ m²/s (≈ 2.79 in²/h), editable, labeled 'standard value, used when site data is unavailable'. The optional from-ρ mode is kept.</Text>
          <Text>Loss factor μ (decided v1.0.1): μ is applied only to the part of the thermal circuit beyond Dx; everything inside Dx sees peak losses.</Text>
        </Section>
        <Section heading="Engine clarifications and defaults (v1.0.1)">
          <BulletList
            items={[
              "Steel conduit pipe loss: uses the Neher-McGrath (1957) formulation, cited by name and section only, and is on by default for steel (magnetic metallic) conduit; the user may turn it off per bank, flagged in the report. Wall loss at 60 Hz, with S and DP in inches and Rdc in µΩ/ft: triangular Yp = (0.89·S − 0.115·DP)/Rdc; cradled Yp = (0.34·S + 0.175·DP)/Rdc; 3/C Yp = (1.54·s − 0.115·DP)/Rdc, with s from the conductor center to the cable center, S/√3 for round cores in contact; never below zero; × (f/60)^1.5 at other frequencies. A flat set in one conduit uses the cradled form. A 1/C set with no arrangement entered uses the form of the drawn arrangement (Kevin, 2026-12-31); where it shares the conduit or is split, it uses the cradled form with a warning. In magnetic conduit Ycs, Ycp, Ysc and the shield eddy term Yse are also multiplied by 1.7 (Kevin Harbin, 2026-12-22, replacing the wall-resistivity form of 2026-12-15). The paper's 0.8 multiplier is for iron conduit and is not used. Checked against a clean copy of the paper (2026-12-24). Trade-size conduit is an extrapolation and stays EXAMPLE DATA. Shield eddy loss uses the paper's formula for three single conductors, reduced where shields are bonded at both ends (Kevin Harbin, 2026-12-24).",
              "Magnetic steel wall thermal resistivity (owner note, Kevin Harbin, issue #8 comment 7327694084, 2026-12-01): when wallRho is omitted, 0.020 K·m/W (2.0 °C·cm/W, k ≈ 50 W/(m·K)). A supplied wallRho replaces it. Wall resistance per total watt is T = (ρ_th / 2π) · ln(Do/Di), evaluated with the engine's 0.012 thermal ohm-ft factor; reported Rd is that value times the phase count. Nonmagnetic walls keep the thin-wall form.",
              "Termination limit (2026-12-24): `terminationLimitC` of a bank, set with `bank.update`, caps the normal temperature limit of every cable of 2 kV or less in it [NEC 110.14(C)]. A lower limit on a circuit still counts; medium-voltage cables and emergency limits are not changed. Without it, a cable of 2 kV or less rated above 75 °C gives the warning TERMINATION_LIMIT.",
              "Outside the concrete (2026-12-24): a conduit wholly outside the envelope is calculated as laid in the earth. `beside: true` keeps it out of arrays, spacers and cover; `directBuried: true` is a place for cables with no conduit. `installation` direct-buried-conduit is a bank with no concrete.",
              "External heat sources (2026-12-24): `heatSources` of a bank, each with x, depth, diameter and either heat per length or surface temperature. A crossing is calculated as if it ran alongside.",
              "Neutral size (2026-12-24): `neutral.cable` holds the neutral's own cable. An older file that gives only a size gets a note, and the neutral is calculated as the phase cable.",
              "Single-phase circuits (2026-12-24): with one phase conductor per set, a current-carrying neutral counts as a cable in the duct air-gap resistance, and proximity effect between the line and the neutral is not counted. With two, proximity effect uses the three-phase formula. The result states both as assumptions. The shield calculation counts the return current: the neutral opposes the line, and two lines oppose each other. A shielded 3/C cable is always three-phase.",
              "Multiconductor cable (Kevin Harbin, 2027-01-02): an unshielded 3/C cable takes a single-phase circuit, line to neutral or line to line, and an unshielded 4/C cable takes one or three phases. A conductor left over is the neutral, with the current of `neutral.currentFraction` or `neutral.currentA`, or carries nothing. Where the conductors do not all carry the same load, the heat of each and what it adds to the others is calculated, and the hottest one sets the rating. A three-phase 3/C cable with a neutral current, a shielded 4/C cable, and a neutral current in amps on a line to neutral circuit are refused. Neher-McGrath only.",
              "Insulation and jacket thermal resistivity (Kevin Harbin, 2026-12-31): cable sheets do not give it, so the Annex B value for the material is offered [N4]: 500 °C·cm/W for EPR, 450 for XLPE, which takes the polyethylene value, and 650 for PVC. An offered value in use is listed with the assumptions. A typed one is EXAMPLE DATA.",
              "PVC wall thermal resistivity (Kevin Harbin, 2026-12-31): when wallRho is omitted on a built-in Sch 40 or Sch 80 PVC conduit, 6.5 K·m/W (650 °C·cm/W), the Annex B value for PVC [N4]. A supplied wallRho replaces it. Other nonmetallic conduits need an entered value.",
              "Emergency solve: a conductor with no emergency limit stays at its normal current (it still heats its neighbors) and its emergency result shows 'n/a' in the report.",
              "Air-gap temperature (between cable and conduit wall) is iterated with the conductor temperature, not fixed.",
              "Thermal ohm-ft conversion factor: 0.012, the engine constant in the logarithmic thermal-resistance terms that takes ρ in °C·cm/W to thermal Ω·ft (documented in the code and the report's method notes).",
              "A conduit type with no metallic flag counts as metallic (conservative; consistent with the split-phase rule).",
            ]}
          />
        </Section>
        <Section heading="Iteration and convergence">
          <BulletList
            items={[
              "Outer loop on Rac(T) and shield losses until the change is under 0.001 °C and 0.001 A.",
              "Coupled positions: damped fixed-point iteration, switching to Newton if it stalls.",
              "Guards: maximum iterations, divergence or no-solution detection (e.g. a fixed-current neighbor already over the limit), with a message naming the position.",
              "Fully deterministic across browsers (IEEE-754 doubles, fixed operation order).",
            ]}
          />
        </Section>
        <Section heading="Engine limits and safeguards">
          <Table
            columns={["Safeguard", "Behavior"]}
            rows={[
              ["Soft warning", "At 200 conduits or 600 cables in a bank: non-blocking 'large model' banner"],
              ["Hard cap", "500 conduits or 1,500 cables. Adding beyond is refused (UI and API); never truncated. A file already over the cap opens read-only and runs are blocked"],
              ["Web Worker", "Every solve runs in a worker with progress (iteration, residual, time) and Cancel; Cancel keeps the last good results, marked stale"],
              ["Iteration and time caps", "200 iterations and 60 s by default, adjustable; hitting either stops with a non-convergence warning naming the worst position; no unconverged result shown as final"],
              ["Pre-run estimate", "Shown beside Run; confirm above about 10 s; if over the time cap, offers to raise it for that run only"],
              ["Throttled live updates", "Debounced about 300 ms; only the latest edit is solved"],
              ["UI never locks", "Editing, scrolling, saving and Cancel stay responsive; recalculating results show a stale indicator"],
            ]}
          />
        </Section>
        <Section heading="Precision">
          <Table
            columns={["Quantity", "Internal / tolerance", "Displayed"]}
            rows={[
              ["Ampacity", "Converged to 0.001 A", "0.1 A; optional CIGRE TB 880 rounding (1/5/10 A)"],
              ["Conductor temperature", "0.001 °C", "0.1 °C"],
              ["Thermal resistances", "Full double precision", "4 significant figures"],
            ]}
          />
          <Text>Engine numerical target: within 0.1%. Results use the entered numbers.</Text>
        </Section>
      </Section>

      <Section heading="6. AI / MCP command interface" id="s6">
        <Text>AI tools can use the program's features to enter and revise calculations while Kevin reviews and edits by hand in the UI. The UI is built on the same documented command interface from the MVP.</Text>
        <Table
          columns={["Command", "Does", "Returns"]}
          rows={[
            ["`project.create`, `project.open`, `project.save`", "New, open or save a `.dbank.json` file", "Project summary, path, schema version, load errors"],
            ["`case.create`, `case.copy`, `case.get`", "Add, copy or read a case", "Case JSON"],
            ["`bank.list`, `bank.get`", "List banks (ID, name, method, mode, counts); read one bank in full, including computed conduit centers", "Bank list; bank JSON"],
            ["`bank.create`, `bank.copy`, `bank.rename`, `bank.delete`", "Add a blank named bank; copy with conduits and circuits under a new name; rename (unique); delete with its conduits, circuits and results (one Undo step; the UI confirms)", "Bank ID and name; removed counts for delete"],
            ["`bank.update`", "Set the bank's method, solve mode and frequency, 50 or 60 Hz; toggle its Reinforced variant", "Updated bank; results marked stale"],
            ["`cable.add`, `cable.update`", "Use, copy-and-edit, or import a CSV cable row", "Cable row, validation messages"],
            ["`conduitType.add`, `conduitType.update`, `conduitType.export`", "Copy-and-edit, or import and export as CSV, a project conduit type", "Conduit type row, validation messages; CSV text"],
            ["`geometry.set`", "Per bank: envelope, top depth, units; array fill (rows, columns, spacer_id or 'custom', pitches, sizes, spares); direct edits; individual conduit add/update/remove", "Conduit set, envelope, warnings"],
            ["`geometry.convertToFree`, `geometry.fitCover`, `geometry.centerConduits`", "Convert array to free layout (one-way); size the envelope to the minimum cover; move the conduits to the middle of the envelope", "Updated bank and change list (one Undo step)"],
            ["`conduit.add`, `conduit.update`, `conduit.delete`", "Add at x, y with size, material, comment; change size, material, position, comment, or `purpose` (up to 24 characters: what an empty conduit is kept for; the drawing shows it while the conduit is empty, and new sets are not put there); delete", "Conduit, gap/overlap/cover/spacer results, warnings"],
            ["`circuit.copy`, `circuit.spread`", "Copy a circuit to other conduits; put each parallel set, with its neutral and its own grounds, in a conduit of its own. After that, `circuit.update` with another number of `sets` gives each new set the next empty conduit, or takes the last ones out, and is refused when conduits are missing. Conduits that each hold complete sets are not split phases, so metallic conduit is allowed for them [N29]", "New circuits; conduit of each set"],
            ["`circuit.add`, `circuit.update`, `circuit.move`, `circuit.remove`", "Add, edit, move (comment moves with it) or remove a circuit; any number per conduit; `neutral` {size, material, current-carrying, `currentFraction` (0.5 or '50%') or `currentA`}, `phases` (3; 1 for line to neutral, with a current-carrying neutral; 2 for line to line) and `grounds[]` {count, size, material, bare/insulated} per circuit. `circuit.add` and `circuit.update` accept `placements[]`; `circuit.move` moves the whole circuit or, with `phase` (and optional `set`), one phase conductor, the neutral or a ground. Same split rules as the UI: a move or placement that would split a circuit into or across metallic conduit is refused with error `SPLIT_METALLIC` and [N29]; splitting a multiconductor cable, or leaving a conduit with only a neutral or ground, is refused", "Conduit contents, fill and jam, cable count, split status per circuit, warnings"],
            ["`soil.copy`", "Give other banks this bank's soil values and their sources", "Updated values"],
            ["`soil.set`, `load.set`", "Earth ρ, concrete ρ and ambient, each a single value with its source; current, feeder amps (`requiredA`: what all sets of a circuit must carry together; compared with the rating, and shared by the sets as their load when no current is entered), max temperature, LF, μ, role per circuit", "Updated values, warnings"],
            ["`calc.run`", "Solve the bank with its own method and solve mode (default B); normal and emergency; Basic and Reinforced", "Results per position, iteration report"],
            ["`results.get`, `validate`", "Read results; run all checks, including split circuits that touch metallic conduit (e.g. after a conduit material change)", "Results, standing voltages, warnings (fill and jam flagged), blocking errors (split circuit in metallic conduit with [N29]), [N#] references"],
            ["`report.export`", "`scope`: `bank` (one bank's report; bank ID) or `project` (one PDF containing every bank's report, in bank-list order, each with its own front page and headers); CSV of the tables per bank", "PDF/CSV path(s); for project scope, the number of reports included"],
            ["`spacer.list`, `spacer.add`", "List spacers by vendor, size, separation; add or copy a project spacer row", "Spacer rows with pitch and source"],
            ["`drawing.export`", "`scope`: `bank` (one bank's cross-section as DXF, SVG or PNG) or `project` (DXF only, every bank, see section 8) with `packaging`: `combined` (one DXF) or `individual` (one DXF per bank; optional `folder` to write into, otherwise one .zip); default is the project's last choice; optional layers; Reinforced variant included where present; the heat-map layer is refused for a mode-B bank (in project scope it is left out for mode-B banks only, with a note in the response)", "File path(s) (or the .zip path); for project scope, the packaging used, the banks included with their file names, and any layers omitted"],
          ]}
        />
        <BulletList
          items={[
            "Contract: JSON in and out with a published schema and interface version. Responses carry `ok`, the change list (field, old value, new value), warnings, errors and a revision ID.",
            "AI edits behave exactly like user edits: same validation, same warnings, same Undo/Redo stack. Each AI command or batch is one Undo step.",
            "Batches apply fully or not at all. Any write can run as a dry run.",
            "The UI, MCP connector and test suite call the same engine bundle, so results are identical whichever client ran them.",
            "AI clients cannot edit the built-in standards module or NEC reference data.",
          ]}
        />
        <Section heading="MCP connector and approval">
          <BulletList
            items={[
              "A small MCP connector exposes the commands as tools. Grok Bot (chat) and Grok CLI (terminal) are the only tested clients (decided v0.5.13). Other MCP-capable tools may connect but are untested and unsupported.",
              "Read tools (open, get, validate, run on a copy) run freely. Write tools (change a bank, save over a file, delete, export a final report) need Kevin's approval in the client.",
              "The AI works only on project files in a folder Kevin chooses.",
            ]}
          />
        </Section>
        <Section heading="No silent AI changes">
          <BulletList
            items={[
              "Every change is tagged with its author (e.g. `Kevin (UI)`, `Grok Bot (MCP)`, `Grok CLI (MCP)`) and written to the revision log with a plain summary.",
              "A file with unreviewed AI changes opens with a banner and a change list highlighted on the drawing and tables; each change can be accepted, edited or reverted, then marked reviewed.",
              "Review happens in the editor; the report carries no change history.",
            ]}
          />
        </Section>
      </Section>

      <Section heading="7. NEC references (NFPA 70-2026)" id="nec">
        <Callout lead="Copyright rule" tone="warning">
          No copyrighted NEC material (tables, figures, examples or text) goes into the tool, its repo, its reports or anything shared. The tool holds only [N#] IDs, the edition, article/table numbers and short rule parameters (e.g. fill limits, default ρ, LF and ambient), in a separate versioned module (e.g. `standards/nec2026`). The release build and repo are scanned on every release.
        </Callout>
        <BulletList
          items={[
            "Basis: NFPA 70-2026 (issued 20 Aug 2025, effective 9 Sep 2025), used as published.",
            "The Annex B typical thermal resistivities [N4], the conduit fill limits of 53% for one conductor, 31% for two, and 40% for more than two [N11], and the jam ratio note [N12] are the same in the 2011 through 2026 editions (confirmed by Kevin Harbin, 2026-12-31).",
            "A new edition means a new module version in an app release, checked item by item against this table.",
            "Optional 'Load standards update' replaces specific N# values; a banner shows when active and the project file and report record it.",
            "NEC-derived defaults and checks show an [N#] badge in the UI.",
          ]}
        />
        <Table
          columns={["ID", "NEC 2026 reference", "Item", "Use in the tool"]}
          rows={[
            ["N1", "310.14(B) and its equation", "Neher-McGrath general equation and variables", "Ampacity/temperature solve (eq. 1); report method basis"],
            ["N2", "315.60(B) (verify subsection)", "Engineering supervision for MV ampacity, and its equation", "MV basis statement; source of B.8"],
            ["N3", "310.14(A) lower-ampacity rule and 10 ft / 10% exception", "Lowest ampacity along a run", "UI warning when one circuit is modeled in more than one case; report note"],
            ["N4", "Annex B, B.2", "Table basis: earth ρ 90, LF 100%, ambient earth 20 °C", "UI defaults and hints"],
            ["N5", "Annex B, Figure B.2(1)", "Duct bank details 1–3", "Companion and QA geometry only (not a template)"],
            ["N6", "Annex B, Tables B.2(1), B.2(3), B.2(5)–B.2(10)", "Published ampacities", "Private test suite and companion only"],
            ["N7", "Annex B, B.3 and Figure B.3", "Interpolation chart", "Analytic version in the engine; chart in the companion"],
            ["N8", "Annex B, B.2 separation note", "Bank separation that avoids mutual heating", "UI hint on bank spacing"],
            ["N9", "Annex B, B.6", "Enclosure entry spacing", "Not used (no enclosure entry)"],
            ["N10", "Tables 315.60(C)(x) (numbers to verify)", "MV duct bank and direct-buried ampacities", "QA: MV validation cases (private suite)"],
            ["N11", "Chapter 9, Table 1", "Conduit fill limits", "Fill check; report Fill column"],
            ["N12", "Chapter 9, Table 1 informational note", "Jam ratio band for three conductors", "Jam warning 2.8–3.2; report Jam Ratio column"],
            ["N13", "Chapter 9, Table 4", "Conduit dimensions", "Companion cross-check of the conduit library"],
            ["N14", "Chapter 9, Tables 5 and 5A", "LV conductor dimensions", "Companion cross-check"],
            ["N15", "Chapter 9, Table 8", "Conductor area and Rdc", "CSV area/Rdc validation reference; companion cross-check"],
            ["N16", "Chapter 9, Table 9", "AC resistance and reactance", "Companion Rac sanity check"],
            ["N17", "Table 310.4(1) and Article 315 ratings", "Insulation maximum temperatures", "CSV validation; UI warning if Tc exceeds rating"],
            ["N18", "110.14(C)", "Termination temperature limits", "Termination limit of a bank and the TERMINATION_LIMIT warning"],
            ["N19", "Annex B, B.1", "Equation application and units", "Term definitions; report variable list"],
            ["N20", "Annex B, B.4", "Duct assumptions behind the tables", "Default duct settings; QA setup"],
            ["N21", "Annex B, B.5", "Notes for Tables B.2(6), B.2(7)", "QA case setup"],
            ["N22", "Annex B, B.8, Eqs. B.8a–B.8g", "MV shield current correction", "B.8 check (eqs. 4–5); Rs, DSM fields; report MV section"],
            ["N23", "Annex B, B.7", "Figure B.3 examples; LF must be verifiable", "QA; UI note on LF"],
            ["N24", "Annex B, Table B.8", "Xm by geometry", "Xm from position geometry and conduit ID"],
            ["N25", "Annex B, Table B.2(11)", "Raceway diversity factors", "Companion only"],
            ["N26", "Annex B, Figures B.2(2)–B.2(4)", "Multi-cable-per-phase charts", "QA chart cross-check once digitized"],
            ["N27", "Annex B, Figure B.2(1) Details 1–10", "Geometry behind Tables B.2(5)–B.2(10)", "Companion and QA geometry"],
            ["N28", "Annex B, Tables B.2(8)–B.2(10) notes", "UF derate and ambient rows", "Companion quick check"],
            ["N29", "300.20 (verify subsection)", "Induced currents in metal raceways; grouping of a circuit's conductors", "Blocking error for a split circuit in metallic conduit; split-circuit tooltip and report note"],
            ["N30", "310.10(G)", "Smallest conductor allowed in parallel", "PARALLEL_SIZE warning"],
          ]}
        />
      </Section>

      <Section heading="8. Files and export" id="s8">
        <Section heading="Project files: save, resume and recovery">
          <Table
            columns={["File part", "Contents"]}
            rows={[
              ["Header", "File type ID, app name and version, `schemaVersion`, timestamps, saved-by name"],
              ["Project, cases and banks", "All inputs: banks, geometry, conduits, circuits, loading, thermal inputs, solve settings per bank, comments"],
              ["Spacers", "Per bank: one brand and separation, per-column sizes, or 'custom (engineer-designed)' pitches"],
              ["Data snapshot", "Every cable, conduit, spacer and material row used, the standards module version and every N# value used (incl. any override)"],
              ["Results cache", "Last results with an input hash"],
              ["History", "Authored revision log and review status. Undo history is never saved"],
            ]}
          />
          <Table
            columns={["Action", "Edge, primary (Chromium; File System Access API available)", "Firefox, supported (no File System Access API; also any other browser without it)"]}
            rows={[
              ["Open", "File System Access picker (showOpenFilePicker); file handle kept", "File input picker or drag and drop"],
              ["Save", "Writes back to the same file through the kept handle", "Plain download of the `.dbank.json` to the Downloads folder (or wherever the browser's download setting puts it)"],
              ["Save As", "Save dialog (showSaveFilePicker): choose folder and name", "Plain download with the new name to the Downloads folder; the menu item says 'Download copy' and a one-time note explains why"],
              ["Recent files", "Handles in IndexedDB; one-click reopen", "Names listed; re-select the file or restore from autosave"],
              ["Print / PDF", "Browser print dialog", "Browser print dialog"],
            ]}
          />
          <BulletList
            items={[
              "Autosave about 2 s after every change to IndexedDB, last 20 versions per project. On launch, newer unsaved work offers Restore, Compare or Discard.",
              "Unsaved indicator, warning on closing with unsaved changes, Revert to last saved.",
              "Schema versioning: integer `schemaVersion`; older files migrate in memory with a notice (original untouched until saved); a newer-version file opens read-only.",
              "Unknown fields are warnings: the file opens, each field is listed with its path, and kept untouched on save.",
              "Load errors name each missing or invalid field with its path (e.g. `cases[0].banks[1].conduits[3].od`); nothing is guessed; `project.open` returns the same list.",
              "A reopened project uses its embedded data; if built-in data changed, the differences are shown and the user may update.",
              "On open, results are recalculated and compared with the cache; mismatches above tolerance are flagged.",
              "Feature detection: the app checks for `showSaveFilePicker` / `showOpenFilePicker` at startup and picks the save path from what exists, not from the browser name. Without the API, Save and Save As fall back to a plain download and Open uses the file input; nothing is blocked and no error is shown.",
              "Laptop test (18 Nov 2026, from a local folder, network online): Edge 157 passed every check (JavaScript from file://, local storage, canvas drawing, download save, Save As dialog, open via file input, print). Firefox 160 passed every check except the Save As dialog (not supported); plain download save worked. A separate Wi-Fi-off run is not required (Kevin, 18 Nov 2026).",
            ]}
          />
        </Section>
        <Section heading="Exports">
          <BulletList
            items={[
              "PDF report per bank (section 10).",
              "Project-wide PDF: one PDF containing the reports for all duct banks in the project, in bank-list order. Each bank's report is complete and unchanged (its own front page with sign-off line, running header with its bank name, sections per the report rules). No combined cover, index or table of contents: banks are not enumerated. Single-bank PDF export remains.",
              "CSV/XLSX of the positions, cables and results tables; a blank XLSX template for bulk entry; vendor cable CSV (section 3).",
              "DXF drawing, written directly by the browser app: per bank, and for a reinforced bank both Basic and Reinforced on separate layers or blocks. Envelope; conduits at true OD and ID; cables; rebar on its own layer for the Reinforced variant (full cage on all four sides, every bar, with the 1.5 in clear, bar size and 3 in cover dimensioned); optional bare ground in concrete and warning tape on their own layers; position and circuit labels; envelope, spacing and top-depth dimensions; the four concrete cover dimensions; optional COMMENTS layer ('Include comments', off by default).",
              "DXF layers: concrete/envelope, conduits, cables, text, dimensions, plus an optional results or heat-map layer, off by default; no heat-map layer for a mode-B bank. Project units, 1:1, unit header to match. Opens in AutoCAD and can be linked into Revit as linework.",
              "Project-wide DXF offers a choice of packaging, asked at export time; the last choice is remembered per project (saved in the project file as a display preference, not an Undo step). Single-bank DXF export remains. Both options follow the single-bank layer rules per bank: results/heat-map layer off by default and never written for a mode-B bank.",
              "(a) Combined: one DXF file in model space. Each bank is a separate named block (block name = bank name; its Reinforced variant, where present, a second block named '<bank name> REINFORCED'), each inserted once at true 1:1 scale, laid out left to right in bank-list order with a clear gap, and labeled with its bank name on the text layer. Layers are shared across banks (same names as the single-bank DXF).",
              "(b) Individual files: one DXF per bank, each identical to that bank's single-bank export (Reinforced variant included on separate layers or blocks as in the single-bank DXF). File name: '<project name>_<bank name>.dxf' (project name 'DUC-project' if blank).",
              "File-name sanitizing for individual files: characters not allowed in Windows file names (\\ / : * ? \" < > | and control characters) become '_'; leading and trailing spaces and trailing dots are removed; Windows reserved names (CON, PRN, AUX, NUL, COM1–9, LPT1–9) get a trailing '_'; names are limited to 120 characters before '.dxf'. If two banks sanitize to the same name (compared without regard to case), the later ones in bank-list order get '-2', '-3' and so on. The export summary lists each bank with its final file name.",
              "Delivery of individual files, feature-detected with no error shown: where `showDirectoryPicker` exists (Edge), the user picks a folder and every file is written into it; existing files with the same names are listed and the user chooses Replace or Cancel. Where it does not exist (Firefox), or the user declines or cancels the folder dialog, the files are delivered as one '<project name>_DXF.zip' to the Downloads folder. The .zip uses the stored method (no compression) with CRC-32 and UTF-8 file names, written by the app's own built-in code with no external library.",
              "Banks with stale or blocked results are named in a warning before either option exports; nothing is skipped silently.",
              "SVG and PNG of the drawing.",
              "Standards update dataset (optional JSON of N# overrides), loaded in the app.",
            ]}
          />
        </Section>
      </Section>

      <Section heading="9. UI/UX" id="s9">
        <Section heading="Layout">
          <BulletList
            items={[
              "The duct bank cross-section is the main canvas and is always visible. Steps (Project, Geometry, Conduits & cables, Soil / thermal, Run, Results, Save / open) sit in a row above the drawing, with the banks in a menu and the fields in a side panel; a step changes the editable fields and the canvas overlay, never the drawing itself. This is the standard layout (Kevin Harbin, 2026-12-31). A header button switches to the classic one, with the steps and the banks in the side panel, which is kept for now. Both have the same functions, and the choice stays in the browser, not in the project file.",
              "Overlays: Project shows units; Geometry shows dimensions, spacer labels and gaps; Conduits & cables shows circuit labels and cables with the selected conduit highlighted; Soil / thermal shows ρ values; Run shows progress; Results shows the conductor-temperature heat map with temperatures per duct in modes A, C and D, and in mode B the drawing with the ampacity per duct (no heat map, no toggle); Save / open shows file status.",
              "Selection is shared across the drawing, tables and steps.",
              "Bank list beside the step panel: every bank by name, with Add (blank), Copy (with conduits and circuits, new name), Rename (unique) and Delete (confirm naming the conduits and circuits removed; undoable in the session). Selecting a bank shows it on the drawing.",
              "Responsive: under about 900 px the layout stacks (drawing first, full width; then warnings, step panel, tables). Wide tables scroll sideways.",
              "Mobile editing keeps focus: a focused field never loses focus or the keyboard when the viewport resizes; panels are not re-rendered while they contain the focused field; values commit on change or blur; numeric fields use inputmode=decimal.",
              "About panel: tool name and expansion, app version, spec version, schemaVersion, GPL-3.0 license, offline/no-telemetry notice, engineering disclaimer, and a Support / Donate list with two entries: X Money @kevinharbn (https://x.com/kevinharbn; send via X Money in the X app) and Buy Me a Coffee, buymeacoffee.com/DUCTool (https://buymeacoffee.com/DUCTool). Plain external links opened with target=\"_blank\" rel=\"noopener noreferrer\"; no embedded widgets, badges or scripts. The list is held in the built-in data module.",
            ]}
          />
        </Section>
        <Section heading="Geometry entry">
          <BulletList
            items={[
              "New bank: starts blank (envelope width, height, top depth). A project starts blank (File > New) or opens a saved `.dbank.json`.",
              "Array entry: rows, columns, one pitch or separate H and V spacing, conduit size and type uniform or per cell, spare or empty cells.",
              "Spacer pick: vendor then separation, filtered to the trade size; spacing defaults to and snaps to the spacer pitch; base height offered as the bottom-cover hint. 'Custom (engineer-designed)' takes any pitch and shows a neutral note; moving a conduit off pitch switches the bank to Custom and lists the change.",
              "Grid helpers: blank positions; conduits per row (e.g. 2,1 or 1,2), rows centered; stagger odd rows by half a pitch. Per-row counts and stagger need Custom spacing. 'Convert to free layout' is one-way (undoable).",
              "Free placement: any x, y (x from the left concrete face, y down from the top face), typed or dragged, with snapping to grid (½ in / 10 mm), other centers, or a set edge gap (default 2 in / 50 mm). Spacer library does not apply; gap, overlap, edge and cover checks do.",
              "Direct entry: place, move, mirror and mark spare on the drawing; drag cables or circuits into ducts.",
              "Splitting a circuit by dragging: on a 1/C circuit, one phase conductor (or the neutral or a ground) can be dragged to another duct. While dragging, nonmetallic target ducts are highlighted as allowed. If the source or target is metallic, the drop is refused and a tooltip says that a circuit's phases can only be split across nonmetallic conduit [N29]. Each drop is one Undo step. The selected-circuit panel also has 'Split phases…', a small table that assigns each phase and set to a duct with the same rules.",
              "Individual entry: one conduit at a time in the conduit table or a form.",
              "All methods edit the same model and stay in sync with the drawing and tables.",
              "Custom spacing shows edge-to-edge gaps for the selected conduit (show-for-all toggle and gap columns available) and a toggle between center-to-center and edge-to-edge entry (storage stays center coordinates). Gap under 1 in warns.",
              "Reinforced variant geometry (corrected in v0.5.12 from Kevin's description): the conduits keep their layout and are encased in concrete; a rebar cage surrounds them on all four sides; outside the cage is a further layer of concrete. Per side, the reinforced envelope edge is set from the outermost conduit OD by: envelope edge distance = rebar clear (default 1.5 in, conduit OD to bar surface) + bar diameter (#5 = 0.625 in) + concrete cover (default 3 in, bar outer surface to concrete face) = 5.125 in by default. This replaces the Basic per-side cover (3 in top and bottom, 2 in sides) in the Reinforced variant only, so the reinforced envelope is larger than Basic. Both distances are clear distances (confirmed by Kevin, v0.5.12). Rebar positions come from this rule: bar centers lie on a rectangle offset (clear + half the bar diameter) from the outermost conduit ODs, with a bar at each corner and longitudinal bars between, evenly spaced and never wider than the set spacing (default 12 in on center); the tie around them is drawn as a line. The user can edit clear, bar size, cover and spacing; the envelope and bars follow. The top of the reinforced envelope stays at the set depth (default the bank's top depth; at least 36 in below grade at road crossings), measured from finished grade to the top of the concrete. The conduits therefore sit deeper than in Basic (by the extra top concrete, 2.125 in with the defaults) and the envelope holds more concrete. Rebar runs continuously the full length of the crossing plus 6 ft past each end; this is stated as a note because the calculation is a cross-section.",
              "Rebar is drawn only and never enters the calculation (confirmed by Kevin, v0.5.12). Reason: steel rebar would help heat dissipate, so leaving it out keeps a conservative safety margin in the rest of the calculation. The appendix states this. Reinforced results come from the larger envelope and deeper conduits, so they generally differ from Basic; the appendix always shows them with the change from Basic.",
              "Optional drawing items, any bank: a bare ground conductor laid in the concrete (not in a conduit), placed at x, y (default #4/0 Cu, top region of the envelope), drawn and dimensioned, 0 A and not a heat source, and checked for overlap with conduits and rebar and for staying inside the concrete. Warning tape is drawn as a line at a set depth below grade (default 6 in). Free-text drawing notes cover items like concrete strength and backfill type. None of these affects the calculation.",
              "Reinforced checks: with the defaults the geometry meets 1.5 in, 3 in and 36 in by construction, so no warnings are expected. Loud warnings (never blocking, matching the existing cover rule) appear when user edits go below the minimums: conduit-to-bar clear under 1.5 in; bar-to-face cover under 3 in; reinforced top depth (grade to top of envelope) under 36 in. The minimums themselves are editable. Each warning names the bar or conduit and the measured value, and appears in the banner, the drawing, `validate`, `calc.run` and the report appendix. A bar overlapping a conduit or lying outside the concrete is a blocking error (file still saves), as for conduits.",
              "Concrete cover dimensions always shown (OD of the nearest conduit to each face); 'Set dimensions based on standard cover' sizes the envelope to the minimum cover (default 3 in top and bottom, 2 in sides), one undoable action. 'Center the conduits' (Kevin, 2026-12-31) moves them together to the middle of an envelope that was sized by hand, and keeps its size and their spacing; on vendor spacers it centers left to right only, because the spacer base sets the height. Cover below those values warns loudly, never blocks.",
              "A conduit fully inside or fully outside the concrete is valid; one crossing the concrete edge is a blocking error (file still saves). Overlapping conduits are a blocking error.",
              "Dimensions tie to conduit centerlines; c-c spacing dimensions sit below the bank on dashed extension lines. No floating dimension lines.",
            ]}
          />
        </Section>
        <Section heading="Conduits, cables and circuits">
          <BulletList
            items={[
              "Conduit table under the drawing, one row per conduit: editable Size and Material, Spacer / holder column with a vendor spacer, gap columns with Custom spacing, a Comment column (truncated, full text on hover or tap), and the jam ratio [N12], which reads N/A where it does not apply (Kevin Harbin, 2026-12-31). Invalid combinations (e.g. 8 in RGS) are refused inline.",
              "Selected-conduit panel: size, material, circuit list (Add circuit, Remove), conduit and circuit comment boxes with a live 0/500 count, 'Add ground', and per circuit: ID, cable picker, parallel conductors per phase, role and load, neutral size picker (defaults to the phase size) with the current-carrying checkbox and editable current in percent of the phase current or amps (the neutral inside a 3/C or 4/C cable has the same two), a grounds list (add several; count, size, material, bare or insulated), bonding with its length.",
              "Cascading cable picker: family, voltage and insulation level, material, configuration, size. Each lists only values that exist for the choices above it, with match counts, and resolves to exactly one library row whose source tag and OD are shown. 'Copy to project and edit' and 'Import CSV' sit in the same panel.",
              "Nominal cables (Kevin Harbin, 2026-12-31): a short way to a cable while the maker is not known, by voltage, insulation level (133% first), type, metal and size. Each is one real vendor row, the one with the lowest ampacity of its kind in a reference bank, never an average and never from a standard's table. A kind with no vendor row is not offered. `cable.nominal` records the choice. When the cable is edited, or another row is now the nominal one, the same line says that it may not be conservative. The nominal cable is on the safe side of its kind, so the run and the report list it as an assumption and not as a warning. Cables with armor or a concentric neutral are chosen as exact cables.",
              "Conduit size help (Kevin Harbin, 2026-12-31): with a cable chosen, the panel lists the trade sizes of the conduit's material that clear fill [N11] and jam [N12], names the smallest, and changes the conduit only when asked.",
              "Cables drawn to scale at true OD, resting at the conduit bottom: three 1/C cradled when D/d is 2.5 or more, triangular below, and calculated the same way when no arrangement is entered (Kevin, 2026-12-31); an entered arrangement is drawn as entered, also with a ground or neutral in the conduit; multiconductor cables as one circle, and inside a 3/C cable its conductors, insulation, core shields and jacket at the sizes of the cable entry, with the built-in grounds and overall shield of its library row (Kevin, 2026-12-31). Without a diameter for a built-in ground, it is drawn at the size of a built-in wire of the same gauge. The circuit panel shows the same section enlarged. The inside is drawn only and does not enter the calculation; several circuits packed together largest first. Grounds are drawn and shown as 0 A. Cables of a split circuit share the circuit color and carry a circuit-phase label (e.g. 'C3-A'); selecting one highlights all its conduits.",
              "Conduit table Contents and circuit table Conduit columns show splits: for example 'C3 (A)' in a duct, and 'D1 A · D2 B · D3 C' with a 'Split' badge for the circuit.",
              "Spreadsheet-style tables for positions, circuits, cables and conduits: paste from Excel, fill-down, sort and filter.",
            ]}
          />
        </Section>
        <Section heading="Bank settings, run and results">
          <BulletList
            items={[
              "Per bank: method picker (Neher-McGrath, the default, or 'IEC-style, unverified', with a tooltip explaining that it is built from public secondary sources and not checked against the IEC standard) and solve mode picker (default B; A, C and D one click away). Results header and labels state both.",
              "Reinforced (road crossing) toggle per bank: switches the drawing between Basic and Reinforced; both are calculated and shown in results, report and exports. Rebar defaults to #5 at 12 in on center, 1.5 in clear from conduits and 3 in clear cover to the concrete face, with the reinforced envelope built from these (5.125 in per side) and its top at 36 in minimum depth, all editable; rebar runs the full length of the crossing plus 6 ft past each end (editable default; the report states the extent as a note, since the calculation is a cross-section). Rebar is shown in the cross-section view, drawing, PDF and DXF (cage on all four sides, bars at the set spacing); it is drawn only and never enters the calculation, as a conservative margin (stated in the appendix).",
              "Shield bonding picker per circuit (defaults in section 5); both ends shows the B.8 factor, single-point and cross-bonded show standing voltage.",
              "Run panel: pre-run estimate, progress, Cancel, non-convergence warning, large-model banner.",
              "Live recalculation in a Web Worker with a stale indicator.",
              "Fill and jam failures: prominent banner and highlighted ducts; never block.",
              "Inline hints: cable OD over duct ID, Tc above the insulation rating [N17], ρ outside 30–300 °C·cm/W.",
              "Soil ρ fields: always user-entered, blank until typed or filled in from the source list [N4], range hints, source picker.",
            ]}
          />
        </Section>
        <Section heading="General behavior">
          <BulletList
            items={[
              "Tooltips: every input and jargon term has a plain-language tooltip (hover or tap), e.g. spacer column, saddle drop, reducer seat, solve modes, method, bonding modes, standing voltage, load factor, jam ratio, fill, cover, ρ, neutral current-carrying, ground, split circuit (phases in separate nonmetallic conduits; blocked in metallic conduit [N29]; wider spacing raises shield circulating loss with both-ends bonding). Text lives in the built-in data module.",
              "Undo and Redo, session only: ten committed changes deep (Ctrl+Z / Ctrl+Y or Ctrl+Shift+Z, plus buttons). A change is one committed edit (field on change or blur, pick, drag, add or remove, bank add/copy/rename/delete, Apply, cover button, convert to free, unit switch, or one AI batch). Selection, navigation, zoom, save and run are not changes. Disabled during a run; never saved in the file; cleared on Open or New.",
              "Every value shows where it came from (library, user, imported, default), with reset-to-library.",
              "Keyboard first: tab order, arrow keys in grids, a command palette.",
              "File menu: New, Open, Open recent, Save (Ctrl+S), Save As, Revert, Restore autosave; file name and saved state always visible.",
              "AI changes panel: lists AI changes, highlights them, accept/edit/revert each, mark reviewed.",
              "Export DXF, SVG and PNG from the drawing; results layer off by default.",
              "Export actions (File menu and Results step): 'Export report (this bank)' and 'Export reports (all banks, one PDF)'; 'Export drawing (this bank)' as DXF, SVG or PNG; and 'Export drawings (all banks, DXF)…', which opens a small choice: 'Combined: one DXF, each bank as a block' or 'Individual files: one DXF per bank', with the project's last choice preselected. For individual files the button reads 'Choose folder…' in Edge and 'Download .zip' where folder writing is not available. Project-wide actions are offered when the project has at least one bank; banks with stale or blocked results are named in a warning before export (both DXF options and the PDF) and are not silently skipped.",
            ]}
          />
        </Section>
      </Section>

      <Section heading="10. Reporting" id="s10">
        <BulletList
          items={[
            "Project-wide PDF: one PDF holding every bank's report in bank-list order, each report exactly as below (own front page, headers and sign-off line), with no combined cover, index or bank list. Single-bank PDF export remains.",
            "One report per duct bank. Banks are never listed or counted in a report. Case-specific content first; content generic to every calculation at the very end or omitted. Sections that don't apply are left out entirely (e.g. the MV shield section for an LV bank).",
            "Running header on every page: project number (omitted when blank, never a placeholder), project name, duct bank name, report date.",
            "Front page only: title, Project, Engineer, App version, Report date, a one-line Flags summary, the Basic cross-section drawing to scale (position IDs, cables, the four cover dimensions, c-c spacing, envelope), and one sign-off line at the bottom: 'Reviewed by: ____  Date: ____'.",
            "1. Case basis and inputs: project file, bank name (and Reinforced variant if any), method, solve mode, units; inputs with source as definite numbers (ambient, earth ρ, concrete ρ, top depth, envelope, layout, cover, frequency, LF and μ, insulation and emergency limits). No ± inputs. Each emergency temperature shows its source: 'default standard (ICEA S-95-658 / NEMA WC 70)', 'datasheet (vendor, product, spec)' or 'user entry'; LV thermoplastic cables without one show 'no emergency rating'.",
            "2. Summary: one row per circuit. Column order (chosen in v0.5.8; approved by Kevin from the mockup, 19 Nov 2026; to revisit before public sharing, open question 2): Circuit ID | Conduit(s) | Cable (size, material, type) | Sets per phase | Load (A) and LF | Ampacity, Basic (A) | Max conductor temp, Basic (°C) | Emergency rating (A, or °C in mode C) | Limiting position. Columns that don't apply are left out (emergency applies in every mode since v0.5.15; the column is left out only when no circuit has an emergency limit; in mode A it holds the uniform emergency ampacity). Reinforced results are in the appendix, not in this table. The limiting position is also stated under the table. Every results caption states method and solve mode.",
            "Summary display rules (decided v0.5.16, from the approved mockup): max conductor temperature is shown at the entered load (footnoted), since at the ampacity it would just equal the limit; multi-set circuits show load and ampacity as circuit totals for all sets, with the set count in 'Sets per phase'; a fixed-load circuit shows '— (fixed load)' in the ampacity column, '(fixed)' under its load and a 'fixed load' tag under its circuit ID; a circuit with no emergency limit shows 'n/a' with a footnote; a split-phase circuit carries a 'split-phase' tag under its circuit ID and lists all its conduits.",
            "Summary headers by solve mode (decided v0.5.16; same columns and order in every mode): Mode A: 'Uniform ampacity (A)'; 'Max conductor temp at load (°C)'; emergency column 'Uniform emergency ampacity (A)'. Mode B: as in the approved mockup, 'Ampacity, Basic (A)'; 'Max conductor temp, Basic (°C)' with the 'at the entered load' footnote; 'Emergency rating (A)'. Mode C: the ampacity column reads 'Temperature at load (°C)'; the max-temp column reads 'Temperature limit (°C)' (the normal limit, for comparison); emergency column 'Emergency limit (°C)' with 'within' or 'over' against the temperature at load. Mode D: headers as mode B, and each row is tagged under its circuit ID with its solve type ('solve-for', 'fixed load' or 'fixed temp'); fixed-load rows show '— (fixed load)' and fixed-temperature rows show their solved current with '(fixed temp)'.",
            "3. Warnings: fill and jam failures [N11] [N12], lower-ampacity rule [N3], other case notes (generic library data). Reinforced-only warnings are in the appendix. The termination-temperature [N18] warning, when no limit is entered.",
            "Shielded MV banks only, after the warnings: bonding mode, Xm, Ysc, B.8 factor beside the full result [N22] [N24], standing voltage.",
            "4. Heat maps for Basic in modes A, C and D. Mode-B reports have no heat maps.",
            "5. Conduit schedule (ID, size, material, contents, Fill, Jam Ratio, comment) and circuit schedule (ID, conduit, cable, sets per phase, neutral, grounds, load, result, comment), comments in full. Neutral cell: count × size and material plus its setting, e.g. '1 × 2/0 Cu, current-carrying' or '1 × 1/0 Al, 0 A', or 'in cable, 120 A' for a conductor of a multiconductor cable; '—' if none. Grounds cell: one group per entry as count × size, material, 'EGC' and bare or insulated, e.g. '2 × #4 Cu EGC (bare)', with several groups separated by '; ' (e.g. '2 × #4 Cu EGC (bare); 1 × #6 Cu EGC (ins.)'); multiconductor vendor grounds read e.g. '3 × #10 Cu EGC (in cable)'; '—' if none. Grounds placed in an empty conduit without a circuit show in that conduit's Contents cell in the same format. Jam Ratio shows 'OK <ratio>' or 'BAD <ratio>' (BAD inside 2.8–3.2) only for exactly 3 conductors; anything else, empty ducts included, shows 'n/a' with no number. Grounds show 0 A; the neutral shows its current-carrying setting. A split circuit shows in each conduit row with the phases it holds (e.g. 'C3: phase A, split'). In the circuit row its Conduit cell lists every conduit with its phases (e.g. 'D1 A, D2 B, D3 C, EGC in D1'), with a 'split' marker and a note that all its conduits are nonmetallic [N29].",
            "6. No uncertainty band and no sensitivity tornado. Earth ρ, ambient, concrete ρ and depth are definite numbers (Kevin, 2026-12-01).",
            "7. Intermediate values per position (limiting position always; others switchable).",
            "8. Cable and conduit data used with source tags; Generic rows flagged.",
            "9. User comments: the project's own text in full, in the report of every bank, only when there is any (Kevin Harbin, 2026-12-31).",
            "At the very end: NEC reference IDs with article/table numbers (no NEC text); Assumptions and Limitations (steady-state with load-factor method; one soil ρ plus concrete ρ; split-phase circuits only in nonmetallic conduit, parallel sets share current equally in one conduit and by calculation in separate conduits, unequal spacing uses the geometric mean distance (approximate); Wd = 0, no voltage drop or charging current; grounds 0 A and neutral only when current-carrying; generic data where flagged; inputs and ρ are the user's responsibility); code edition, standards module version and any override; input hash; schema version; license (GPL-3.0); engineer-of-record disclaimer.",
            "Appendix: Reinforced (road crossing) variant, only when the bank has one. It follows the standard report under the same running header, with no front page, and holds only what differs: the reinforced cross-section with the rebar cage; reinforced envelope size and per-side edge distance (clear + bar diameter + cover); rebar settings (size, spacing, clear, cover, extent along the run, 'rebar drawn only, not in the calculation: conservative'); top depth (grade to top of envelope) and resulting conduit depths, with the check results; a results table using the summary column order (ampacity, max conductor temperature, emergency rating, limiting position) with a change-vs-Basic column; heat maps in modes A, C and D; and reinforced-only warnings. It does not repeat project number, engineer, run date, references, method description or any input that is unchanged from Basic. Each bank's appendix stays with that bank in the project-wide PDF.",
            "Not in the report: duct spacer information; enclosure entry; Annex B cross-checks or errata; any list or count of banks; change history.",
            "Output: PDF via print layout (Letter), per bank or project-wide; CSV/XLSX of all tables; PNG/SVG/DXF of the drawing, with DXF also project-wide.",
          ]}
        />
      </Section>

      <Section heading="11. Verification and QA" id="s11">
        <Table
          columns={["Reference", "What it checks", "Pass target"]}
          rows={[
            ["CIGRE TB 880 cases", "IEC-style method intermediate and final values against the published TB 880 cases (in scope)", "Per TB 880 guidance; passing does not remove the 'unverified' label"],
            ["IEC-style label everywhere", "Bank on the IEC-style method: picker, results, heat map, PDF (front page, header, method section), DXF title text, CSV/XLSX, `calc.run`, `results.get`, `report.export`, `drawing.export` responses; new bank default", "'IEC-style, unverified' shown in every place and `verified: false` in every response; new banks default to Neher-McGrath"],
            ["Private suite: Annex B Tables B.2(5)–B.2(10) [N6], Tables 315.60(C)(x) [N10]", "Main engine against published tables (values never in the shared repo)", "Within 2%"],
            ["Private suite: IEEE 835 duct-bank tables (see the validation plan below)", "Neher-McGrath, mode A, 29 table cases including 4 spaced one-cable-per-duct cases (each at three earth ρ and two load factors) on the privately owned copy; values never in the shared repo", "Within 2% per value passes; above 2% fails"],
            ["Private suite: IEEE 835 worked examples", "Hand-calculation examples in the IEEE 835 annex: intermediate values (Rdc at temperature, skin and proximity, shield loss ratio, each thermal resistance) and the final ampacity", "Intermediates within 1%; final ampacity within 1%"],
            ["Engine clarifications (v1.0.1)", "Triplexed MV circuit, both ends; LF 75% with μ; steel and PVC conduit; emergency run with a THHN circuit; cross-bonded circuit with no imbalance; a user conduit type with no metallic flag", "Triangular Xm uses 2S/Dsm (hand check within 0.1%); default diffusivity 5×10⁻⁷ m²/s shown with Dx; μ affects only the beyond-Dx term; pipe loss on for steel, absent for PVC; THHN stays at normal current with 'n/a'; cross-bonded gives λ1′ = 0 plus a warning; flagless conduit treated as metallic; air-gap temperature iterated"],
            ["B.8 shield correction [N22] [N24]", "Hand calc of Xm, Ysc, I2/I1 for flat, triangular, cradled; single-point/cross-bonded = 1.000", "Within 0.1%"],
            ["Full method vs B.8", "Multi-point bonded MV cases", "No more than 2% less conservative, or explained"],
            ["Shield bonding modes", "Hand calc of λ1′, λ1″ and standing voltage in both methods", "Within 0.5%"],
            ["Emergency rating", "MV-105 circuit in mode B at 140 °C", "Matches a hand check within 0.1%"],
            ["Emergency in mode A", "Mode A bank (MV-105 and XHHW-2 solve-for circuits, one fixed-current and one fixed-temperature circuit); run; then raise the fixed load so it reaches its emergency limit first, then so it starts over it", "Second uniform run to the emergency limits; uniform emergency ampacity beside the normal one; fixed circuits held, not scaled, checked against emergency limits; loud warning when a fixed circuit limits first; blocking result error when it starts over; THHN without a limit shows n/a"],
            ["Emergency in mode D", "Mode D bank with solve-for, fixed-current and fixed-temperature circuits", "Solve-for circuits: emergency ampacity matching a mode B run of the same bank; fixed-current circuits: temperature checked against the emergency limit matching mode C; fixed-temperature circuits hold their temperature"],
            ["No transient emergency in Core", "Look for time-limited or cyclic emergency inputs in UI, `calc.run` and report", "None present; report states emergency ratings are steady-state"],
            ["LV emergency defaults and sources", "XHHW-2, RHW-2/USE-2, TC-ER and MC circuits; THHN with and without a user value; an XHHW-2 value edited by the user; a CSV row with a datasheet value", "Thermoset 130 °C with source 'default standard'; THHN 'n/a' until entered, then 'user entry'; edits show 'user entry'; CSV value shows 'datasheet'; report shows each source"],
            ["Method and mode per bank", "Two banks (NM mode B, IEC mode C); switch and re-run", "Only the selected method runs; labels correct; heat map only on the mode-C bank; switching marks stale"],
            ["Mode A with a fixed-current circuit", "Mode A bank with three solve-for circuits and one fixed at 200 A: (a) fixed circuit stays under its limit; (b) raise it so it reaches its limit before the scaled circuits; (c) raise it so it is over its limit with the scaled circuits at 0 A", "(a) fixed circuit stays at 200 A, is not scaled, its heat is included and its temperature is reported; (b) scaling stops when it reaches its limit, it is named as the limiting circuit, loud warning shown; (c) blocking result error naming the circuit, load, temperature and limit, no uniform ampacity, file still saves; `calc.run` matches the UI"],
            ["Mode C with a solve-for circuit", "Mode C bank with one circuit marked solve-for and a load entered; then clear its load", "Held at the entered load, temperature solved and checked like the others; with no load, a blocking validation error 'enter a load for <id>'"],
            ["Mode A with a fixed-temperature circuit", "Mode A bank with one circuit fixed at 75 °C; then set it above the insulation limit", "Not scaled; its current is solved at each step to hold 75 °C and included as heat; above the limit is a blocking validation error; if the others heat it to 75 °C at 0 A, the run stops with a loud warning naming it and reports the last valid scale factor"],
            ["Heat map", "Mode C, then mode B; export report and DXF", "Mode B: no heat map or toggle, ampacity per duct, no heat-map figures or DXF layer; `drawing.export` refuses the layer"],
            ["Banks", "Add, copy, rename (duplicate refused), delete with Undo; same via bank.* commands; export reports", "Behaves as specified; one report per bank with its name in the header"],
            ["Reinforced variant", "Toggle, view, run, export a bank with defaults; then change bar size to #6 and cover to 4 in", "Same conduits and circuits; envelope edge 5.125 in from the outermost conduit OD on all four sides (then 1.5 + 0.75 + 4 = 6.25 in); envelope top at the set depth, conduits deeper than Basic; rebar cage drawn in view, PDF and DXF with dimensions; rebar has no thermal effect (results identical with rebar hidden); results differ from Basic and the appendix shows the change"],
            ["Reinforced appendix", "Bank with Reinforced variant; single-bank and project-wide PDF", "Appendix follows the standard report, no front page, holds only the differing items listed in section 10 (drawing, rebar settings and checks, depth, results with change vs Basic, heat maps, reinforced warnings); no project number, engineer, run date, references or method repeated; main summary has no Reinforced columns"],
            ["Bare ground in concrete and warning tape", "Add a #4/0 Cu bare ground in the top of the envelope and warning tape at 6 in; move the ground onto a conduit and outside the concrete", "Drawn in view, PDF and DXF on their own layers; ground 0 A, no heat; overlap and outside-concrete flagged; results unchanged"],
            ["Reinforced defaults and checks", "New reinforced bank (defaults); then set clear to 1.4 in, cover to 2.9 in and the reinforced top depth to 35 in; edit the minimums and re-check; overlap a bar with a conduit", "Defaults: cage on four sides, #5 at 12 in OC, 1.5 / 3 / 36 in, built by construction with no warnings; each under-minimum case gives a loud non-blocking warning with the measured value (banner, drawing, `validate`, report); edited minimums used; overlap is a blocking error; file still saves"],
            ["Multiple circuits per conduit", "Two 3-1/C circuits in one conduit; a 3-1/C set plus a 3/C", "Separate heat sources; packed drawing; fill uses all cables; no NEC adjustment factor"],
            ["Split circuit in nonmetallic conduit", "3-1/C 500 kcmil, one cable per Sch 40 PVC duct; repeat with HDPE and RTRC user types (metallic = no); two parallel sets spread over six ducts", "Detected as split from placements; runs; each cable its own heat source; fill per conduit, jam 'n/a'; circuit shown as split in UI and report"],
            ["Split circuit in metallic conduit", "Same circuit with one duct RGS; all RGS; an aluminum user type; a user type with no metallic flag; a split PVC circuit whose conduit is then changed to RGS", "Blocking error naming the circuit and the metallic conduit(s), citing [N29]; file opens and saves; run blocked; same error from `validate` and `calc.run`"],
            ["Split rules in UI and commands", "Drag phase B to a PVC duct, then to an RGS duct; 'Split phases…' table; `circuit.move` with `phase` into PVC and into RGS; try to split a 3/C cable; move only the ground into an empty duct", "PVC drop allowed (one Undo step); RGS drop refused with the [N29] tooltip; command refused with `SPLIT_METALLIC`; 3/C split and ground-only duct refused; UI and API messages identical"],
            ["Neutral and ground in split circuits", "Neutral and EGC in each of the circuit's conduits in turn; then in a conduit the circuit doesn't use", "Allowed in any conduit holding a phase of the circuit (default with phase A, set 1); elsewhere refused"],
            ["Split MV shield losses", "Shielded 15 kV circuit, trefoil in one duct vs one cable per duct at two spacings; both ends, single-point and cross-bonded", "λ1′ rises with spacing for both ends (warning shown), matches a hand calc within 0.5%; standing voltage rises with spacing; GMD flag on an unequal layout; B.8 uses the flat formula"],
            ["Grounds and neutral", "Added grounds (one entry with count 2, plus a second entry of another size), vendor ground, ground in empty conduit; neutral smaller than and same as the phase; neutral unchecked, default, 1.7 × phase", "Grounds 0 W but in fill, jam, drawing and DXF; schedule shows e.g. '2 × #4 Cu EGC (bare); 1 × #6 Cu EGC (ins.)'; neutral uses its own OD and Rdc; neutral heats only when checked"],
            ["Fill and jam", "Hand-checked cases at, below and above each limit; size suggestion and Apply", "Exact; warn never block; suggestion is smallest size that clears both"],
            ["Summary columns per mode", "Same bank run in modes A, B, C and D (with one 2-set circuit, one split-phase circuit, one fixed-load and, in D, one fixed-temperature circuit)", "Same nine columns in the same order in every mode; headers: A 'Uniform ampacity (A)' / 'Uniform emergency ampacity (A)'; B as the approved mockup; C 'Temperature at load (°C)' / 'Temperature limit (°C)' / 'Emergency limit (°C)' with within/over; D mode-B headers with a solve-type tag on every row; 2-set circuit shows circuit totals; fixed load shows '— (fixed load)'; temperature footnoted as at the entered load"],
            ["Report layout", "LV and shielded MV banks, with and without Reinforced", "Front page and section order as specified; Reinforced only in the appendix; n/a sections omitted; no spacer, enclosure or N18 content; Jam Ratio rule; depth without ±"],
            ["Spacers, saddle drop and reducer seat", "Every built-in spacer row; 2 in in 4 in spacer; 1 in in 4 in and 2 in; mixed 4 in and 6 in columns", "Pitch = OD + separation; drop (4.5 − 2.375)/2 = 1.0625 in; reducer centers as listed; mixed column pitch 7.5625 in"],
            ["Geometry checks", "Cover, gaps, concrete edge, overlap, cover button, free placement, grid helpers", "Hand geometry within 0.001 in; warnings and blocking errors as specified"],
            ["Shield bonding defaults", "Unshielded LV, shielded MV, L6 VFD, MC; type switches", "None / single-point / both ends / None; default reapplied on type change"],
            ["Undo/Redo and AI edits", "Twelve mixed changes; Undo, Redo; an AI batch between user edits; an invalid AI edit", "Exactly ten undo; AI batch is one step; same validation error as the UI; nothing saved in the file"],
            ["Tooltips", "Every input and jargon term in each step", "None missing"],
            ["Units", "Every golden case in US and SI, round trip; explicit-unit entry; API `units`", "Results bit-for-bit identical; project setting unchanged"],
            ["Project files", "Round trip, migration, autosave recovery, load errors, unknown fields, over-cap file", "As specified in section 8"],
            ["Edge from file:// (primary)", "Release build opened from a local folder on a laptop in current Edge: run a bank, autosave, Save (write back), Save As dialog, Open, print, DXF and PDF export", "All pass; Save As uses the File System Access dialog and Save writes back to the same file"],
            ["Firefox from file:// (supported)", "Same steps in current Firefox", "All pass; Save and Save As produce a plain download to the Downloads folder; Open via file input; no error shown for the missing API"],
            ["Save-path feature detection", "Edge with `showSaveFilePicker` hidden (simulated), and Firefox", "App chooses the download fallback from the missing API, not the browser name"],
            ["Autosave storage from file://", "Autosave, close, reopen and restore in Edge and Firefox (the 18 Nov test covered local storage; the app uses IndexedDB)", "Restore offered with the latest version in both browsers"],
            ["Engine limits", "Thresholds 200/600 and caps 500/1,500; Cancel; non-convergence; estimate within ×2; throttling", "As specified; UI never locks"],
            ["Mobile and responsive", "390 × 844 viewport and real phones; 1400 × 900 desktop", "Focus and keyboard kept; stacked layout; desktop unchanged"],
            ["Command interface and MCP", "Golden cases built through commands only; Grok Bot and Grok CLI approval behavior", "Identical results; writes need approval; changes logged"],
            ["DXF export", "Open and measure in LibreCAD and ezdxf", "Match within drawing precision"],
            ["Project-wide PDF", "Project with three banks (one LV, one shielded MV with Reinforced variant, one mode B); export all, and each single bank", "One PDF with three complete reports in bank-list order, each identical to its single-bank export (front page, header with its bank name, sign-off line); no cover, index or bank list; `report.export` scope project matches the UI"],
            ["Project-wide DXF, combined", "Same project; export all banks as Combined in Edge and in Firefox; read back in LibreCAD and ezdxf", "One named block per bank plus a '<name> REINFORCED' block where present, each 1:1 and matching its single-bank DXF; labels by bank name; shared layers; no heat-map layer for the mode-B bank; `drawing.export` (packaging combined) matches the UI"],
            ["Project-wide DXF, individual files in Edge", "Same project; Individual files; pick a folder; repeat into the same folder (Replace, then Cancel); repeat and cancel the folder dialog", "One DXF per bank written to the folder, each identical to its single-bank export (Reinforced included); existing names listed with Replace/Cancel; canceling the folder dialog delivers the .zip to Downloads; no error shown"],
            ["Project-wide DXF, individual files in Firefox", "Same project; Individual files", "One '<project>_DXF.zip' in Downloads; it opens in Windows Explorer and 7-Zip, stored (no compression), CRC-32 valid, one DXF per bank with the expected names; no error shown for the missing folder API"],
            ["DXF file-name sanitizing and collisions", "Banks named 'DB/1', 'DB:1', 'db 1.', 'CON', a 200-character name and a non-ASCII name; blank project name", "Invalid characters replaced, trailing dots and spaces removed, reserved name suffixed, length capped at 120; case-insensitive collisions get -2, -3 in bank-list order; blank project uses 'DUC-project'; UTF-8 names correct inside the .zip; summary lists final names"],
            ["DXF packaging choice remembered", "Export as Individual, save and reopen the project, export again; then a second project", "Individual preselected for that project after reopening; the other project keeps its own choice; the choice is not an Undo step"],
            ["Stale or blocked banks on project export", "One bank with stale results and one with a blocking error; export PDF, Combined DXF and Individual DXF", "Warning names both banks before each export; nothing skipped silently"],
            ["About panel donations", "Open About; follow both Support / Donate entries", "X Money @kevinharbn and buymeacoffee.com/DUCTool listed as plain links opening in a new tab; no embedded scripts"],
            ["Copyright scan", "Release build and repo", "No NEC table data or text"],
            ["Python reference engine", "Every test case, every build", "Within 0.01%"],
          ]}
        />
        <BulletList
          items={[
            "Golden JSON test suite on every change (GitHub Actions). Private IEEE 835 and Annex B cases run locally from a private file outside the repo.",
            "Property tests: symmetric layouts give symmetric results; higher ρ never raises ampacity; removing a neighbor never lowers it.",
            "A validation report is published with each release.",
            "NEC re-check on each new edition: every [N#] item checked, module version updated, golden suite re-run.",
          ]}
        />
        <Section heading="IEEE 835 validation plan (private)">
          <Text>Kevin's copy of IEEE 835 (1994 edition, reaffirmed 2012) is used only for private validation of the Neher-McGrath engine. Its tables come from a modified Neher-McGrath calculation for fixed standard layouts, so they test the core math, mutual heating in duct banks, the load-factor treatment and shield losses. No IEEE text, table values or figures go on this page, in the repo or in any shared file. The case list and published values sit in a private file on the box.</Text>
          <Table
            columns={["Group", "Cases", "What it covers"]}
            rows={[
              ["600 V single-conductor, triplexed in duct banks", "14 (10 Cu, 4 Al)", "1, 3 (with one spare duct), 6 and 9 duct layouts; sizes from 12 AWG to 750 kcmil; 75 °C and 90 °C limits"],
              ["5–15 kV shielded single-conductor, triplexed in duct banks", "9 (6 Cu, 3 Al)", "Same four layouts; 2 AWG to 500 kcmil; full and reduced neutrals; shields bonded at both ends"],
              ["15 kV shielded three-conductor in duct banks", "2 (Cu)", "1 and 6 duct layouts"],
              ["Spaced, one cable per duct (5–15 kV)", "4 (3 Cu, 1 Al)", "Split-phase circuits in nonmetallic ducts (un-parked in v0.5.5): one and two circuits, shield circulating current with both-ends bonding, open shields as single-point, the two-circuit phase arrangement"],
              ["Annex worked examples", "4", "Step-by-step hand calculations (buried conduit, direct buried, shielded cable with shield losses, single-phase concentric neutral); checks intermediate values, not just the answer"],
            ]}
          />
          <BulletList
            items={[
              "Each table case is checked at all three published earth ρ values and both load factors, so the 29 table cases give 174 compared ampacities, plus the worked-example values.",
              "Runs use Neher-McGrath, mode A (uniform ampacity), which is how the tables are rated.",
              "Validation basis (decided by Kevin 2026-12-14, confirmed 2026-12-24): the table cases use concrete ρ = earth ρ, with diffusivity derived from ρ. This removes the envelope term in the comparison only; the engine keeps its concrete-envelope correction for real designs. Runs on both bases showed that the source tables behave as if concrete ρ equals earth ρ. That is an inference from the comparison, not a statement by the source. One 3×3 case (V14) reads low on this basis and is kept as an open, conservative deviation.",
              "The test file sets each table's stated conditions through normal inputs: earth ambient, earth and concrete ρ, cover to the top of the bank, duct spacing and size, conductor temperature limit, load factor with the table's loss factor entered as μ, and shield bonding (both ends, or single-point for open shields).",
              "The table cable constructions (insulation, jacket, shield or neutral size) are entered as user cable types, because the built-in MV list is MV-105 only. Neutral sizes are given as a fraction of the phase conductance and entered as Rs.",
              "The duct wall material used by the tables isn't a built-in conduit, so it's entered as a user conduit type with its own wall ρ.",
              "The tables don't state the concrete envelope outline. The suite uses one fixed edge clearance for every case, recorded in the private file, and reports how much the results move if it changes.",
              "Expected small differences are listed in the validation report, not tuned away: the tables include dielectric loss (the table cables are entered by hand, so the tool counts none for them unless `dielectricLoss` is entered), use an alternative skin and proximity formula, and use their own resistance basis.",
              "Tolerance (decided 18 Nov 2026): each published value passes at 2% or less and fails above 2%. Worked-example intermediate values and final ampacities must be within 1%.",
            ]}
          />
        </Section>
      </Section>

      <Section heading="12. Delivery phases" id="s12">
        <Table
          columns={["Phase", "Scope", "Exit criteria"]}
          rows={[
            ["0. Spec + data", "This spec; remaining NEC 2026 reference checks; built-in cable, conduit and spacer data assembled and checked; built-in cable list approved by Kevin (19 Nov 2026); company-laptop file:// test (done 18 Nov 2026: Edge and Firefox pass; Wi-Fi-off run not required)", "Done: Kevin signed off the spec for programming on 19 Nov 2026 (v1.0)"],
            ["1. MVP", "Everything in this spec except the MCP connector: single-file offline app; both methods; modes A–D; emergency ratings; banks; reinforced variant; circuits, grounds and neutral; split-phase circuits in nonmetallic conduit; bonding and B.8; fill and jam; libraries and CSV; files and autosave; command interface; AI changes panel; PDF report per bank and project-wide; DXF per bank and project-wide, SVG, PNG; tooltips; Undo/Redo", "Passes B.8 and in-scope CIGRE TB 880 cases; private Annex B and IEEE 835 cases pass; file round trip and DXF tests pass"],
            ["1A. AI connector (right after MVP)", "MCP connector with approval for writes; Grok Bot and Grok CLI", "An AI can create, revise and run a bank that Kevin reviews in the editor, with every change logged"],
            ["2. XLSX template", "Blank XLSX template for bulk entry", "Template round trip passes"],
            ["3. Heat sources and sensitivity", "External heat sources; sensitivity tornado", "Heat-source cases agree with independent hand checks"],
            ["Later (optional). IEC verification", "If an IEC 60287-1-1 and 60287-2-1 copy is obtained: check the IEC-style method clause by clause and against the standard's own cases, fix differences, then drop the 'unverified' label", "All checks pass; label removed in a release note"],
            ["Later", "Private companion (2B), phase 4, Revit add-in (5), import feature, user guide (split-phase circuits, formerly phase 4b, moved into Core in v0.5.5)", "See the Extensions spec"],
          ]}
        />
      </Section>

      <Section heading="13. Risks" id="s13">
        <Table
          columns={["Risk", "Impact", "Mitigation"]}
          rows={[
            ["NEC renumbering in future editions", "Stale references", "Standards module plus reference table; re-check per edition; override dataset"],
            ["Browser file access differs (Firefox has no File System Access API)", "Save is less convenient in Firefox (download to the Downloads folder)", "Edge is the primary target; feature-detected download/upload fallback, confirmed working in Firefox 160; autosave recovery"],
            ["IT blocks local HTML or file APIs (e.g. after a policy or browser update)", "Can't run on company laptops", "Passed on the test laptop 18 Nov 2026 in Edge and Firefox; re-test after major browser updates; fallback: hosted static page or an optional desktop wrapper"],
            ["Generic MV cable data differs from the cable bought", "Small rating error", "Generic rows flagged in UI and report; vendor CSV for final design"],
            ["Catalog data entry errors in the CSV", "Wrong results", "Citation columns, validation, second-person check before approval"],
            ["Small method differences (Gb, Dx, Yc variants)", "1–3% disagreement with other tools", "Intermediate values in the report; documented method options"],
            ["IEEE 835 and IEC texts are paid", "Gaps in validation data", "IEEE 835 copy received 18 Nov 2026 (private suite); no IEC copy, so the IEC method is IEC-style from public secondary sources and labeled unverified, with Neher-McGrath as the default reference; table tests stay private"],
            ["Liability for a free tool", "Misuse without engineering review", "Disclaimer, validation report, sign-off line"],
            ["AI makes an unintended change", "Wrong inputs", "Write approval, dry runs, authored change list, review status, Undo per batch"],
            ["Copyrighted NEC content slips in", "Copyright exposure", "References only; copyright scan every release"],
            ["Scope creep", "MVP slips", "Later features held in the Extensions spec behind phase gates"],
          ]}
        />
      </Section>

      <Section heading="14. Open questions" id="s14">
        <Callout lead="Rule" tone="info">An open question stays on this list until Kevin resolves it. Items 1–5 carry over from v0.4.49; items 6–8 are new gaps in the solve-mode definitions; items 9–13 are report details raised in the sample-report review; item 14 (added in v0.5.1) was resolved in v0.5.3; item 1 was narrowed and a new item 14 added in v0.5.4; that item 14 was resolved in v0.5.5; item 1 (IEC copy) was resolved in v0.5.6, so the remaining items moved up one number; in v0.5.8 the grounds and concrete ρ ± questions were resolved and the summary-column question became the reminder at item 8, so the items after them moved up; in v0.5.9 the LV emergency-temperature question was resolved and the last item moved up; in v0.5.10 the cable-list item was resolved, so every item moved up one number, and the road-crossing and reinforced-reporting items were narrowed; in v0.5.11 both were resolved, so the items between and after them moved up; v0.5.12 corrected the reinforced geometry and left the list unchanged; in v0.5.13 the AI-clients item was resolved, so every item moved up one number, and the solve-modes item was narrowed to fixed-temperature circuits in mode A; in v0.5.14 that item was resolved, so the items after it moved up one number; in v0.5.15 the emergency-ratings item was resolved, so the items after it moved up one number; in v0.5.16 the result-columns item was resolved, the reminder moved up to item 2, and a new item 3 (network-disabled release check) was added; in v1.0 item 3 was resolved (check dropped) and item 1 was narrowed to the OK before public release, since the programming sign-off was given.</Callout>
        <NumberedList
          items={[
            "Kevin's OK before the repo is made public or the tool is released. (His sign-off for programming was given on 19 Nov 2026, v1.0.)",
            "Reminder: the summary table column order (set in section 10, v0.5.8) should be considered more carefully before the tool is shared publicly; check it alongside item 1 (OK before public release). Kevin approved the order from the mockup on 19 Nov 2026; this reminder stays until he revisits it before public sharing.",
          ]}
        />
        <Callout lead="Clarified in v1.0.1 (19 Nov 2026)" tone="info">Approved by Kevin in answer to the coding bot's PR #1 questions; the sign-off stands and the 2 open items are unchanged. (1) B.8 Xm for triplexed/equilateral cables = 52.92·log10(2S/Dsm) µΩ/ft at 60 Hz (S = c-c spacing, Dsm = mean shield diameter), correcting the earlier S/DSM transcription slip. (2) Soil diffusivity default 5×10⁻⁷ m²/s (≈ 2.79 in²/h), editable, labeled the standard value when site data is unavailable; from-ρ mode kept. (3) μ applied only beyond Dx. (4) Steel conduit pipe loss per Neher-McGrath (1957), cited by name and section, on by default for steel. (5) No emergency limit: stays at normal current in the emergency solve; report shows n/a. (6) Cross-bonded with no imbalance entered: zero circulating loss plus a warning. Engine defaults recorded: air-gap temperature iterated; thermal ohm-ft conversion factor 0.012; missing metallic flag = metallic. See section 5 and QA in section 11.</Callout>
        <Callout lead="Resolved in v1.0 (19 Nov 2026): signed off for programming" tone="success">Signed off by Kevin Harbin, 19 Nov 2026, for programming ('have DUC Dev get started'). (1) Narrowed: item 1. The sign-off before programming is given; his separate OK before the repo is made public or the tool is released stays open. (2) Resolved: former item 3. Kevin dropped the section 11 automated check that tested each release build with the network disabled ('skip that automated check'); it is removed from section 11. The offline, single-file requirement itself is unchanged. (3) The reminder to revisit the summary column order before public sharing stays open (item 2).</Callout>
        <Callout lead="Resolved in v0.5.16 (19 Nov 2026)" tone="info">(1) Summary table: Kevin approved the mockup exactly as shown: the column order, max conductor temperature in mode B shown at the entered load, multi-set circuits shown as circuit totals, and fixed-load circuits showing '— (fixed load)' in the ampacity column (section 10). The reminder to revisit the order before public sharing stays (item 2). (2) Former item 2 (result columns per solve mode), resolved: every mode uses the same summary columns, with only the headers changing: 'Uniform ampacity (A)' in mode A; 'Temperature at load (°C)' in mode C, with the max-temp column reading 'Temperature limit (°C)'; mode D tags each row with its solve type (sections 5 and 10). (3) Added: item 3, whether to keep the section 11 network-disabled release check. QA updated in section 11.</Callout>
        <Callout lead="Resolved in v0.5.15 (19 Nov 2026)" tone="info">Former item 2 (emergency ratings in modes A and D). Kevin approved ('yes good'): emergency applies in all modes. Mode A runs a second uniform scaling to the emergency limits and reports the uniform emergency ampacity beside the normal one, with fixed-current and fixed-temperature circuits held, not scaled, and checked against their emergency limits under the normal mode A rules. Mode D gives solve-for circuits an emergency ampacity as in mode B and checks fixed-load circuits against their emergency limit as in mode C. The first release keeps steady-state emergency ratings; transient and cyclic ratings stay in Extensions phase 4 because they can be roughly 2× steady state and an error is non-conservative. ELEK article added to Sources as background only. See sections 5, 10 and 11.</Callout>
        <Callout lead="Resolved in v0.5.14 (19 Nov 2026)" tone="info">Former item 2 (solve modes: mode A with a fixed-temperature circuit). Kevin approved ('good rules') all three v0.5.13 proposals, now decided in section 5: (1) Mode A, fixed temperature: not scaled; its current is solved at each step to hold its entered temperature and counts as heat; an entered temperature above the insulation limit is a blocking validation error; if the other circuits heat it to that temperature at 0 A, the run stops with a loud warning and reports the last valid scale factor. (2) Mode A, fixed-current limit handling: a loud warning naming it as the limiting circuit when it reaches its limit first; a blocking result error when it is over its limit at the start. (3) Mode C: a solve-for circuit needs a load entered (blocking validation error otherwise). QA rows in section 11 updated.</Callout>
        <Callout lead="Resolved/Narrowed in v0.5.13 (19 Nov 2026)" tone="info">(1) Resolved: AI clients (former item 1). Test only with Grok clients, Grok Bot and Grok CLI; other MCP tools are untested (section 6). (2) Narrowed: solve modes (now item 2). Mode A: a fixed-current circuit stays at its entered load as a heat source, is not scaled, and has its temperature checked throughout; if it reaches its limit first it is reported as the limiting circuit with a loud warning, and if it is already over its limit at the start the run returns a blocking result error. Mode C: a solve-for circuit is held at its entered load with its temperature checked (Kevin: 'pretty much what you suggested'). Still open: how mode A treats a fixed-temperature circuit; proposed default, to confirm: ignored for scaling, current solved to hold its entered temperature, limit still applied (section 5). QA added in section 11.</Callout>
        <Callout lead="Corrected in v0.5.12 (19 Nov 2026)" tone="warning">Kevin corrected the reinforced geometry. The reinforced envelope is not the same as Basic: on all four sides the conduits are encased, the rebar sits 1.5 in clear from the outermost conduit surface, and a further 3 in of concrete covers the bar (clear, bar outer surface to face). Per-side edge distance from the outermost conduit OD = 1.5 in clear + bar diameter (#5 = 0.625 in) + 3 in cover = 5.125 in, replacing the Basic per-side cover in the Reinforced variant; clear, bar size and cover are editable, and rebar positions follow from them. The envelope top stays at the set depth (at least 36 in at road crossings), so conduits sit deeper and the envelope holds more concrete; Reinforced results generally differ from Basic. Removed: v0.5.11's 'no extra concrete layer' and 'results equal Basic unless deeper'. Clear-distance interpretation confirmed. Rebar is drawn only and never in the calculation: Kevin's reason is that rebar would help heat dissipate, so leaving it out keeps a conservative safety margin. Defaults now meet the checks by construction; warnings remain for edits below 1.5 in, 3 in or 36 in. Open questions unchanged (6). See sections 3, 8, 9, 10 and 11.</Callout>
        <Callout lead="Resolved in v0.5.11 (19 Nov 2026)" tone="info">(1) Road-crossing details (former item 2), from Kevin's standard detail: [corrected in v0.5.12: the envelope is not the same as Basic; see the v0.5.12 callout] rebar #5 at 12 in OC, 3 in from the concrete face; at least 1.5 in clear to conduits; bars run 6 ft past each end of the crossing; rebar is shown in the view, drawing, PDF and DXF and is drawn only, not modeled thermally. (2) Reinforced variant reporting (former item 8): the reinforced report is an appendix to the bank's standard report with only what differs (drawing, rebar settings and checks, depth, results, warnings), not repeating project-level information; depth and cover are confirmed as finished grade to the top of the envelope. Also added: optional bare ground in concrete (default #4/0 Cu, 0 A), warning tape (default 6 in below grade) and drawing notes. See sections 3, 8, 9, 10 and 11.</Callout>
        <Callout lead="Resolved/Narrowed in v0.5.10 (19 Nov 2026)" tone="info">(1) Resolved: built-in cable list (former item 1): Kevin approved the list in section 4 as shown. (2) Narrowed: road-crossing details (now item 2). Kevin set rebar #5 at 12 in on center, at least 1.5 in from any conduit, at least 3 in from the concrete edge, and at least 36 in cover. These are editable defaults with loud non-blocking checks (sections 3 and 9, QA in section 11). Kevin also set the rebar extent: the full length of the crossing plus 6 ft beyond, taken as 6 ft past each end (editable default; interpretation flagged for Kevin). Still open: extra concrete layer thickness, and whether rebar is modeled thermally. (3) Narrowed: reinforced variant reporting (now item 8). Cover is taken as finished grade to the top of the concrete envelope, flagged for Kevin to confirm; report detail level is still open.</Callout>
        <Callout lead="Resolved in v0.5.9 (18 Nov 2026)" tone="info">Former item 9 (emergency temperatures for LV cables): set by insulation type. Thermoset (XHHW-2, RHW-2, USE-2; XLPE/EPR) defaults to 130 °C emergency, citing ICEA S-95-658 / NEMA WC 70 (current edition to confirm), and is editable. Thermoplastic (THHN/THWN-2) has no emergency rating unless the user enters one. The report shows each emergency temperature's source (default standard, datasheet or user entry), and vendor data sheets (Southwire, Prysmian) can confirm specific cables. See sections 3, 4, 5 and 10.</Callout>
        <Callout lead="Resolved in v0.5.8 (18 Nov 2026)" tone="info">(1) Grounds in the report (former item 8): grounds are entered per circuit, not per phase, and a circuit can have several; the neutral may be a different size from the phases. Data model, circuit schedule and report updated; grounds show as e.g. '2 × #4 Cu EGC (bare)'. (2) Summary table column order (former item 9): order chosen and written into section 10; kept open as a reminder (item 8) to review before public release. (3) Concrete ρ ± band (former item 10): dropped from the first release; concrete ρ is a single entered value. The band is listed under possible future features (section 15).</Callout>
        <Callout lead="Resolved in v0.5.7 (18 Nov 2026)" tone="info">Kevin's decisions, none of which close an open question: (1) IEEE 835 validation tolerance is pass at 2% or less, fail above 2%; the 2–5% investigate band is removed. (2) Split-phase rules are confirmed: the neutral and EGC may go in any conduit holding one of the circuit's phases; a conduit with only a neutral or ground is blocked; a missing metallic flag counts as metallic; changing a conduit under a split circuit to metallic blocks the run. (3) The Wi-Fi-off (true offline) laptop test is not required; its QA row is removed.</Callout>
        <Callout lead="Resolved in v0.5.6 (18 Nov 2026)" tone="info">Former item 1 (IEC 60287 copy): Kevin decided not to wait for a copy. The IEC method is built from public secondary sources (Anders, published IEEE/CIGRE papers, vendor and utility guides) and labeled 'IEC-style, unverified' everywhere. Neher-McGrath / NEC 310.14(B) / IEEE 835 stays the validated reference and the default. Verifying against IEC 60287-1-1 and 60287-2-1 is a later, optional item (section 12).</Callout>
        <Callout lead="Resolved in v0.5.5" tone="info">Item 14 (split-phase circuits): Kevin allows a circuit's phase conductors to be split across separate conduits only in nonmetallic conduit; in metallic conduit it is a blocking error [N29]. See section 5 (rules and losses), section 9 (drag and tooltip), section 10 (schedules) and section 11 (QA). The 4 IEEE 835 spaced cases are now in the validation run. Neutral and ground placement in split circuits was confirmed in v0.5.7 (section 5).</Callout>
        <Callout lead="Narrowed in v0.5.4" tone="info">Item 1: Kevin's IEEE 835 copy (1994 edition, reaffirmed 2012) was received on 18 Nov 2026 and is used privately for validation (section 11). Only the IEC 60287 copy remains open.</Callout>
        <Callout lead="Resolved in v0.5.3" tone="info">Project-wide DXF packaging: Kevin chose to offer both, the combined DXF as proposed and individual files per bank (section 8). Individual files go to a chosen folder in Edge, or as one .zip to Downloads where folder writing isn't available.</Callout>
        <Callout lead="Resolved in v0.5.2" tone="info">Company-laptop test (18 Nov 2026): the file runs from a local folder in Edge 157 (all checks pass, including the Save As dialog) and Firefox 160 (all pass except Save As, which falls back to a plain download). No hosted copy is needed. A Wi-Fi-off run is not required (v0.5.7).</Callout>
      </Section>

      <Section heading="15. Possible future features (not planned)" id="s15">
        <Text>Ideas only, recorded so they aren't lost. None is scheduled, and the out-of-scope list in section 1 still applies. Features planned for later phases are in the Extensions spec.</Text>
        <BulletList
          items={[
            "What-if comparison, named snapshots and case comparison (`case.diff`).",
            "Automatic cable sizing; parallel-set or feeder grouping.",
            "Templates, presets or a common-layout dropdown.",
            "Backfill zones and layered soils (more than one soil ρ).",
            "IEC 60853 hourly-profile cyclic rating.",
            "Voltage drop and charging current.",
            "More built-in cable types now left to vendor CSV: other 35 kV, MV-90 TR-XLPE, MP-GC, MC-HL, PE/LLDPE and LSZH jackets.",
          ]}
        />
      </Section>

      <Section heading="Related pages and sources" id="src">
        <LinkCards
          links={[
            { title: "DUC Tool — Extensions Specification v0.5", site: "cursor.com", href: "https://cursor.com/canvas/store-e00c0d31-b379-441a-8ad2-fb08e465382a/c3633189-deb1-4d0f-b8b0-d4c1b5a2d484" },
            { title: "DUC Tool — Design Specification v0.4.49 (archive)", site: "cursor.com", href: "https://cursor.com/canvas/store-e00c0d31-b379-441a-8ad2-fb08e465382a/603b3730-092d-4052-b172-0cc076db5ffb" },
            { title: "NFPA 70 (NEC) 2026 edition", site: "nfpa.org", href: "https://www.nfpa.org/product/nfpa-70-national-electrical-code-nec/p0070code/nfpa-70-national-electrical-code-nec-2026/7026sb" },
            { title: "CIGRE TB 880 rating examples for tool verification", site: "e-cigre.org", href: "https://www.e-cigre.org/publications/detail/880-power-cable-rating-examples-for-calculation-tool-verification.html" },
            { title: "IEEE 835-1994 Power Cable Ampacity Tables", site: "ieee.org", href: "https://standards.ieee.org/ieee/835/1228/" },
            { title: "IEC 60287-2-1 preview", site: "vde-verlag.de", href: "https://assets.vde-verlag.de/iec-normen/preview-pdf/info_iec60287-2-1%7Bed2.0.RLV%7Den.pdf" },
            { title: "Carlon Snap-Loc spacers, ABB TDS000674 B (2025)", site: "elliottelectric.com", href: "https://www.elliottelectric.com/Media/S289NLN-TAB-1021-6-Attachment.pdf" },
            { title: "Carlon Snap-Loc spacer 3-part specification", site: "carlonsales.com", href: "https://carlonsales.com/techinfo/specifications/Spec-Snap-LocSpacer.pdf" },
            { title: "Carlon Snap-Loc reducer S287F / S287J (TDS000976)", site: "tnb.com", href: "https://www-public.tnb.com/shared/msds/TDS000976.pdf" },
            { title: "Carlon Snap-N-Stac installation instructions (ISSPC)", site: "carlonsales.com", href: "https://carlonsales.com/techinfo/installationtraining/IT-ISSPC.pdf" },
            { title: "Underground Devices Wunpeece spacer dimensions", site: "powerplantsupplyco.com", href: "https://powerplantsupplyco.com/ppsco-content/uploads/2017/03/Wunpeece-Duct-Spacers-Dimension-Info.pdf" },
            { title: "Underground Devices 8 in Wunpeece spacers", site: "udevices.com", href: "https://udevices.com/product-categories/duct-spacers/wunpeece-duct-spacers/8-wunpeece-spacers/" },
            { title: "JM Eagle Sch 40/80 PVC conduit submittal", site: "jmeagle.com", href: "https://www.jmeagle.com/sites/default/files/JM%20Eagle_Electrical%20Conduit_SchduleSeries_onesheet_rev9.pdf" },
            { title: "NSF spec: Sch 40 and 80 PVC conduit, 8 to 12 in", site: "info.nsf.org", href: "https://info.nsf.org/CERTIFIED/SELNK/31765.pdf" },
            { title: "Steel Tube Institute: rigid metal conduit (ANSI C80.1)", site: "steeltubeinstitute.org", href: "https://steeltubeinstitute.org/steel-conduit/rigid-metal-conduit/" },
            { title: "Wheatland Tube rigid metal conduit submittal", site: "wheatland.com", href: "https://www.wheatland.com/wp-content/uploads/2022/05/Rigid-Metal-Conduit-Submittal-Sheet-%E2%80%93-Canada-English.pdf" },
            { title: "ELEK: Emergency and cyclic ratings of HV cables (background only; tables have apparent copy errors, e.g. Table V repeats Table III; not a validation source)", site: "elek.com", href: "https://elek.com/articles/emergency-and-cyclic-ratings-of-hv-cables/" },
            { title: "Southwire Power Cable Installation Guide", site: "southwire.com", href: "https://www.southwire.com/medias/sys_master/installation-manuals/installation-manuals/h29/hb6/8887676141598/PowerCableInstallGuidepdf.pdf" },
          ]}
        />
      </Section>
    </Page>
  );
}
