// SPDX-License-Identifier: GPL-3.0-only
/**
 * Plain-language tooltips and the About text. Core spec sections 8 and 9.
 * Every input names one of these entries; tests/tooltips.test.ts fails when
 * one does not. No NEC, IEEE or IEC wording belongs here, only references.
 */

/** The kinds of shield bonding, as the report and the tables name them. */
export const BONDING: Record<string, string> = { "both-ends": "Both ends", "single-point": "Single-point", "cross-bonded": "Cross-bonded", none: "None" };

export const HELP = {
  commandSearch: "Type part of a name, such as export or undo. Ctrl+K opens this list from anywhere on the page.",
  // Files, banks and geometry
  bankName: "The name of this duct bank. Each bank in a project needs its own.",
  envelopeWidth: "Overall width of the concrete, from its left face to its right face.",
  envelopeHeight: "Overall height of the concrete, from its top face to its bottom face.",
  topDepth: "Distance from finished grade down to the top of the concrete. A deeper bank runs hotter, because the heat has further to go.",
  cover: "Concrete between a face of the bank and the outside of the nearest conduit.",
  method: "How heat is worked out. Neher-McGrath is the validated method and the default. 'IEC-style, unverified' is built from public secondary sources and has not been checked against the IEC standard. It covers single-conductor cable and three-conductor cable with no shields, in conduit or laid in the earth. For the same inputs it is usually close to Neher-McGrath. In steel conduit with heavy shields it can be several percent higher, because it counts less extra loss there.",
  terminationLimit: "The highest temperature that the equipment terminals allow [NEC 110.14(C)]. The normal rating of every cable of 2 kV or less in this bank stays within it. A lower limit on one circuit still counts. Medium-voltage cables keep their own limit, and so does every emergency rating.",
  frequency: "Frequency of the power system. North America uses 60 Hz. Much of South America, and Europe, use 50 Hz. It changes the extra loss in the conductors, the shields, and steel conduit, so 50 Hz gives a slightly higher ampacity. A new bank takes the frequency of the bank before it.",
  solveMode: "What the run looks for. A raises every circuit by the same share until one reaches its limit. B finds each circuit's own limit. C keeps the entered loads and finds temperatures. D follows each circuit's own load setting.",

  // Project
  projectName: "The name of the project. It is printed on exported drawings and used in file names.",
  projectNumber: "Your own job or project number.",
  engineer: "The engineer responsible for this project.",
  projectComments: "Where values came from, the assumptions made, and the site standards or specifications to follow. It is saved in the file, printed in the report of every bank, and does not affect the results.",
  codeEdition: "The edition of the National Electrical Code the project is designed to. The list has the 2017 through 2026 editions as published, without state changes. It is a record only: the checks here follow the 2026 edition.",
  sizes: "Which built-in cables and conduits the lists offer. You can change it at any time. Cables and conduits you add yourself are always offered.",
  units: "How plain numbers are read and shown. Switching writes the old unit onto the values already entered, so no result changes.",

  // Array layout
  arrayRows: "How many conduits stand one above the other.",
  arrayColumns: "How many conduits lie side by side.",
  arrayConduit: "The conduit put in each new position. Conduits that are already there keep their own type.",
  arraySpacer: "A maker's duct spacer, which then sets every spacing, or spacings you enter yourself.",
  pitchH: "Distance between the centers of neighboring conduits in the same row.",
  pitchV: "Distance between the centers of one row and the next. Leave it blank to use the horizontal distance.",
  rowCounts: "Number of conduits in each row from the top, for rows that are not all the same, such as 1, 2 for a triangle.",
  stagger: "Shifts every second row sideways by half a space, so its conduits sit between the ones above.",
  separation: "Clear distance the spacer keeps between two neighboring conduits of its own size.",
  blankPositions: "Places in the array with no conduit. Give row and column, counted from the top left.",
  fitConcrete: "Sets the width and height of the concrete from the array and its cover.",

  // Drawing
  hideRebar: "Leaves the reinforcing bars out of the picture. Results do not change.",
  bareGroundX: "Distance from the left face of the concrete to the bare ground wire.",
  bareGroundY: "Distance from the top face of the concrete down to the bare ground wire.",
  bareGroundSize: "Size of the bare ground wire in the concrete. It is drawn only and adds no heat.",
  warningTape: "Draws the warning tape above the bank. It does not affect the results.",
  tapeDepth: "Distance from finished grade down to the warning tape.",
  drawingNotes: "Text printed with the drawing. It does not affect the results.",

  // Reinforced road crossing
  reinforced: "A second version of this bank with a cage of steel bars, for road crossings. It has a larger concrete envelope, so it is solved separately. The bars themselves never enter the calculation.",
  barSize: "Reinforcing bar size. A larger number is a thicker bar.",
  barClear: "Gap between the outside of the outer conduits and the nearest bar.",
  barCover: "Concrete between the outside of the bars and the face of the bank.",
  barSpacing: "Largest distance between the centers of neighboring bars. The tool may place them closer to come out even.",
  reinforcedTopDepth: "Distance from finished grade down to the top of the reinforced concrete.",
  minClear: "The tool warns when the gap between a conduit and a bar is smaller than this.",
  minCover: "The tool warns when a bar has less concrete over it than this.",
  minTopDepth: "The tool warns when the reinforced concrete is shallower than this.",
  extent: "How far along the route the reinforcement goes. It is a note on the drawing.",

  // Libraries
  wallThickness: "Thickness of the conduit wall. The inside diameter is the outside diameter less two walls.",
  metallicType: "Tick this when the conduit is made of metal. A circuit cannot be split across metal conduit [N29].",
  valueSource: "The document this row comes from. A row with no source is marked EXAMPLE DATA.",
  spacerVendor: "Maker of the duct spacer.",
  spacerPart: "The maker's part number.",
  trenchToCenter: "Height of the bottom conduit's center above the trench bottom when it rests on this spacer.",
  replaceRows: "When a row in the file has the same type_id as one in the project, the new one takes its place. Without this, such a row is refused.",
  pasteRows: "Copy rows in a spreadsheet and paste them here. The columns are the ones in the template.",
  replaceConduits: "When a row in the file has the same type_id as a project conduit type, the new one takes its place. Without this, the file is refused.",
  pasteConduits: "Copy conduit rows in a spreadsheet and paste them here. The columns are the ones in the template.",
  newCableRow: "A unique name for the cable you are about to enter.",
  cableMode: "Nominal is the short way while the maker is not known: pick voltage, type, metal and size. It uses a real cable from a vendor sheet, the one with the lowest ampacity of its kind. Exact lists every cable by maker, for the final design.",
  nominalVoltage: "Rated voltage of the cable. Pick the class at or above the system voltage.",
  nominalInsulation: "How thick the insulation is for its voltage. 133% suits systems that may take up to an hour to clear a ground fault, and it is the cautious choice when this is not known.",
  nominalType: "How the cable is built: three separate cables, or three conductors under one jacket.",
  unusableCables: "Also lists cables whose data sheet leaves out a value the calculation needs, or has a suspected misprint in one. They can be looked at but not added.",
  draftCables: "Also lists cables you entered that no second person has checked and approved yet.",

  // Running
  iterationCap: "The most rounds of calculation a run may take. A run that reaches it has not settled, so its numbers are not final.",
  timeCap: "The longest a run may take. A run that reaches it stops without final numbers.",

  // Conduits
  conduitId: "A short name for the conduit, such as D1. Circuits refer to it, and it appears on the drawing.",
  conduitX: "Distance from the left face of the concrete to the conduit center.",
  conduitY: "Distance from the top face of the concrete down to the conduit center.",
  conduitType: "What the conduit is made of. Steel conduit adds heat of its own when current flows in the cables inside it.",
  tradeSize: "The nominal size the conduit is sold by. Its real diameters come from the conduit library.",
  innerDiameter: "Inside diameter of the conduit. It decides how many cables fit.",
  outerDiameter: "Outside diameter of the conduit.",
  magneticSteel: "Tick this for steel that a magnet sticks to. Current in the cables then makes extra heat in the conduit wall.",
  wallRho: "Thermal resistivity of the conduit wall: how strongly the wall material resists heat. Higher means hotter cables. Left blank, a built-in conduit uses the value for its material: PVC 650 °C·cm/W (6.5 K·m/W), HDPE 450, fiberglass 347, and steel its own.",
  fill: "Share of the conduit's inside area that the cables take up. Over the limit the tool warns but still runs [N11].",
  jamRatio: "Conduit inside diameter divided by cable diameter, for three equal cables. In a certain range the three cables can wedge side by side in a bend while being pulled [N12]. Other cables, such as a ground, do not stop the check when each is less than half the diameter of the three.",
  conduitPurpose: "What this conduit is kept for, such as Spare or Fiber. The drawing shows it while the conduit is empty, and new sets of a circuit are not put in it on their own.",
  conduitComment: "A note about this conduit. It is saved in the file and does not affect the results.",

  // Spacers
  spacerColumn: "One vertical stack of conduit spacers. Columns stand side by side and set the spacing between conduits.",
  saddleDrop: "How far a conduit settles into the curved seat of its spacer, so its center sits lower than the top of the spacer.",
  reducerSeat: "An insert that lets a smaller conduit sit in a spacer made for a larger one.",

  // Circuits
  circuitId: "A short name for the circuit, such as C1. It names the circuit in the drawing and the results.",
  sets: "Number of parallel cables per phase. The NEC allows this only in 1/0 AWG and larger, apart from a few exceptions [N30]; a smaller cable gives a warning. Two sets means two cables on each phase that share its current. They start in one conduit; use One set per conduit to spread them out. After that, a new set takes the next empty conduit.",
  circuitLoad: "What is known about this circuit. Find its ampacity, give its current, or give its conductor temperature.",
  temperatureLimit: "The highest conductor temperature the rating may use. It starts at the cable's own limit. Set 75 °C here when the terminations are rated 75 °C [NEC 110.14(C)].",
  spreadSets: "Puts each parallel set in a conduit of its own, with its own neutral and grounds. The sets still count as one circuit, and they share the current nearly equally.",
  copyCircuit: "Makes the same circuit again in the conduits you tick, with its cable, load, neutral and grounds. A circuit in several conduits needs as many for each copy.",
  totalCurrent: "Current of the whole circuit: the current in one conductor times the number of parallel sets.",
  conductorTemperature: "The temperature this circuit's conductors are held at, used only when the load is Fixed temperature. The tool finds the current that gives it.",
  current: "Current in one conductor. With parallel sets, this is the share of one cable and not the whole circuit.",
  requiredCurrent: "What the whole feeder must carry, such as its breaker rating: the sum of all parallel sets. The run tells you when the sets carry less. With no current entered, the sets share these amps as their load.",
  phases: "How many loaded conductors the circuit has. A 120 V lighting circuit is line to neutral: one line and a neutral that carries the same current. A two-pole load is line to line. In a 3/C or 4/C cable, the conductors that are not used stay in the cable with no current.",
  motorCurrent: "The full-load current for the motor's horsepower and voltage, from the NEC motor tables and not from the nameplate [NEC 430.6(A)]. It fills Current with this value and Feeder amps with 125% of it [NEC 430.22].",
  loadFactor: "Average load over a day divided by the peak load in that day. 100% is steady full load. A lower value lets the soil cool between peaks.",
  lossFactor: "Average heat loss over a day divided by the loss at peak load. Leave it blank to work it out from the load factor.",
  bonding: "How the cable shields are grounded. Both ends lets current circulate in the shields and adds heat. Single-point and cross-bonded prevent most of that current but leave a standing voltage on the shield.",
  arrangement: "How the three phase cables lie in the conduit: in a triangle, cradled along the bottom, or flat side by side. It sets the spacing used for steel conduit loss and shield loss. Not entered means the cables are calculated as drawn: cradled where the conduit is at least 2.5 cable diameters across, and in a triangle below that. In a shared conduit, not entered means a triangle.",
  runLength: "Length of shield between its grounding point and its open end, or the length of one cross-bonded section. It sets the standing voltage.",
  standingVoltage: "Voltage on a shield at the end that is not grounded, while the circuit carries load. It grows with current and length.",
  b8Factor: "How much shield circulating current lowers the ampacity, compared with shields grounded at one point. It is shown for shields bonded at both ends.",
  neutral: "Adds a neutral cable to this circuit. It is the same cable as the phases until another size is chosen.",
  neutralCable: "The size of the neutral. With many harmonics the neutral can carry more current than a phase, and may need to be larger.",
  neutralCarrying: "Tick this when the neutral carries steady current, as it does with unbalanced or harmonic load. Its heat is then counted.",
  neutralCurrent: "The steady current in the neutral. As a percent, 100 means the same current as a phase, and it follows the phase current when that changes. In amps it stays as entered, and it is for each set. Harmonic loads can take it above 100%.",
  neutralUnit: "How the neutral current is entered: as a percent of the phase current, or as amps.",
  neutralInCable: "Tick this when the neutral conductor inside the cable carries steady current, as it does with unbalanced or harmonic load. Its heat is then counted. Left clear, it takes up its room in the cable and carries nothing.",
  ground: "An equipment grounding conductor. It carries no steady current, so it adds no heat, but it takes up room in the conduit.",
  groundSize: "Size of the equipment grounding conductor to add.",
  groundBare: "Tick this for a bare ground wire. Clear it for an insulated one, which has a larger diameter.",
  circuitComment: "A note about this circuit. It is saved in the file and does not affect the results.",
  moveCircuit: "Moves the whole circuit, with its neutral and grounds, to another conduit.",
  splitCircuit: "A circuit whose phases run in separate conduits. This is only allowed in nonmetallic conduit; it is refused in metallic conduit [N29]. Wider spacing raises the shield circulating loss when shields are bonded at both ends.",

  splitPlace: "The conduit this one cable lies in.",
  tableContents: "The circuits and cables in this conduit.",
  tableBasis: "Nominal means this cable stands for others like it. Choose the exact cable before the design is final.",
  tableThermal: "Shows Annex B when a resistivity here is its value for the material, and EXAMPLE DATA when one has no cited source.",

  // Values of one cable
  conductorResistance: "Resistance of the conductor to direct current at 20 °C. A higher value means more heat for the same current.",
  conductorDiameter: "Diameter of the bare conductor.",
  insulationDiameter: "Diameter over the insulation, without any shield or jacket.",
  insulationThickness: "Thickness of the insulation. Thicker insulation holds more heat in.",
  jacketThickness: "Thickness of the cable's outer covering.",
  normalLimit: "The highest conductor temperature allowed all the time.",
  emergencyLimit: "The highest conductor temperature allowed in short emergencies. The termination limit of the bank does not lower it.",

  // Cables
  family: "The kind of cable, such as low-voltage single conductor or medium-voltage shielded.",
  voltageLevel: "Voltage class and thickness class of the insulation.",
  material: "Conductor metal, copper or aluminum.",
  configuration: "Single-conductor cable, or three conductors in one cable.",
  size: "Conductor size in AWG or kcmil. A larger kcmil number is a larger conductor.",
  vendor: "Maker of the cable whose published sheet gives these dimensions.",
  productLine: "The maker's name for this cable.",
  stranding: "How the wires in the conductor are laid up.",
  groundWireSize: "Size of the ground wire built into the cable.",
  groundWireCount: "How many ground wires are built into the cable. Blank means one, when a size is given. They are drawn and reported, and do not change the ampacity.",
  groundWireInsulated: "Whether the ground wire inside the cable has its own insulation.",
  groundWireOd: "Outside diameter of one ground wire inside the cable, with its insulation if it has any. Blank draws it at the size of a built-in wire of the same gauge.",
  jacket: "Material of the cable's outer covering.",
  overallOd: "Outside diameter of the finished cable.",
  catalogNumber: "The maker's order number.",
  libraryId: "The name of this row in the cable library.",
  insulationRho: "Thermal resistivity of the insulation: how strongly it resists heat leaving the conductor. The data sheets do not give it, so the Annex B value for the material is offered.",
  jacketRho: "Thermal resistivity of the jacket. Leave it blank to use the insulation value.",
  shieldResistance: "Resistance of the metal shield to direct current. It decides how much current circulates when both ends are bonded. The offered value is the least this shield can have, worked out from its size. A real tape is higher, so the offer gives a lower ampacity.",

  // Cables entered in the project
  rowStatus: "Draft while it is being entered, approved once a second person has checked it, retired when it should no longer be used.",
  catalogTitle: "Title of the data sheet or catalog the values were copied from.",
  catalogPage: "Page of the data sheet with these values.",
  catalogDate: "Issue or revision date of the data sheet.",
  sourceUrl: "Web address of the data sheet. The tool only stores it and never opens it.",
  enteredBy: "Initials of the person who typed the values in.",
  checkedBy: "Initials of a second person who compared the values with the data sheet.",
  entryDate: "The day the values were entered.",
  permittivity: "How much charge the insulation holds, compared with air. It is used for dielectric loss, which is counted for shielded library cable.",
  insulationLossFactor: "The share of the charging power that turns to heat in the insulation, also called tan δ or dissipation factor. This heat is there all day, whatever the load. The cable maker can give it. 0 leaves the loss out.",
  voltageRating: "Rated voltage of the cable in kilovolts.",
  insulationLevel: "How thick the insulation is for its voltage class. A higher level is for systems that take longer to clear a ground fault.",
  conductorArea: "Conductor cross-section in kcmil. It must match the size.",
  skinFactor: "Adjusts how much alternating current crowds toward the conductor surface. Blank means 1.",
  proximityFactor: "Adjusts how much nearby cables disturb the current in this one. Blank means 1.",
  insulationMaterial: "What the insulation is made of.",
  shieldType: "How the metal shield around the insulation is built.",
  shieldThickness: "Thickness of the shield tape, or the wire diameter for a wire shield.",
  shieldDiameter: "Diameter measured to the middle of the shield metal.",
  armorType: "Metal armor over the cable, if it has any.",
  armorThickness: "Thickness of the metal armor.",
  shortCircuitLimit: "The highest conductor temperature allowed during a short circuit.",
  emergencySource: "Where the emergency temperature limit came from.",
  rowNotes: "Anything a reviewer should know about this cable.",

  // Soil
  installation: "Whether the conduits are cast in concrete, or laid directly in the earth.",
  besideConcrete: "Lays the conduit in the earth outside the concrete. The array and the spacers leave it where it is, and its heat goes through the earth.",
  heatSourceName: "A name for the source of heat, such as Steam or another duct bank.",
  heatSourceX: "From the left face of the concrete across to the center of the source. Below 0 is to the left of the concrete.",
  heatSourceDepth: "From grade down to the center of the source.",
  heatSourceDiameter: "Outside diameter of the source, with its insulation. For another duct bank use about its width.",
  heatSourceKind: "What is known about the source: the heat it gives per length, or how hot its outside surface is.",
  heatSourceHeat: "Heat that the source gives off all year round, per length. A steam line's insulation data gives it.",
  heatSourceSurface: "Temperature of the outside of the insulation, where it touches the earth. The heat it gives is worked out from it.",
  earthRho: "ρ (rho) is thermal resistivity: how strongly a material resists heat. Dry soil has a high value and lowers the ampacity. Use a field or laboratory test where there is one.",
  concreteRho: "Thermal resistivity of the concrete around the conduits. It is usually lower than that of the soil.",
  ambientEarth: "Soil temperature at the depth of the bank, away from any heat from the cables.",
  rhoSource: "Where the value came from, so a reviewer can judge it. The report shows it. It does not affect the results. A choice that shows a value also fills it in.",
  diffusivityBasis: "Diffusivity is how fast heat spreads through the soil. It matters only for loads that rise and fall during the day.",
  diffusivity: "A diffusivity for this site, from a soil report.",

  // Results
  ampacity: "The largest steady current in one conductor that keeps every cable within its temperature limit. Where parallel cables share the current unevenly this is their average, and the cable that carries the most is given after it.",
  resultTemperature: "Temperature of the hottest conductor in the circuit.",
  emergencyAmpacity: "The current allowed for short emergencies, at the cable's higher emergency temperature. n/a means the cable has no emergency limit.",
  emergencyTemperature: "Conductor temperature at the emergency ampacity.",
  dxfCombined: "One file with every bank at 1:1, left to right in the order of the bank list. Each bank is a block with the name of the bank.",
  dxfIndividual: "A file for each bank, the same as its own export. Browsers that can write to a folder ask for one. The others download one .zip.",
  dxfComments: "Adds the comments of the conduits and circuits, on a layer of their own named COMMENTS.",
  dxfResults: "Adds the current and temperature under each conduit, on a layer named RESULTS. The bank needs a finished run of its present inputs.",
  dxfHeatMap: "Fills each conduit with the color of its hottest conductor, on a layer named HEAT-MAP. The bank needs a finished run of its present inputs.",
  reportPositions: "Prints the intermediate values for every conduit a circuit is in. Without this the report gives only each circuit's hottest position.",
  heatMap: "Colors each conduit by its hottest conductor, from the soil temperature up to the highest limit in the bank.",
  emergencyLimitCheck: "The cable's emergency temperature limit, and whether the temperature at the entered load is within it.",
  ratingPicker: "Normal is for all the time. Emergency is for short periods, at the cable's higher limit.",
  enteredLoad: "The load entered for the circuit, per conductor.",
  rdc: "Resistance of the conductor to direct current at the temperature it reaches here.",
  rac: "Resistance of the conductor to alternating current at the temperature it reaches here. It is a little higher than Rdc.",
  yc: "Extra conductor loss from alternating current, as a share of the direct-current loss.",
  ys: "Shield loss as a share of the conductor's direct-current loss.",
  conductorLoss: "Heat made in one conductor for each unit of length.",
  dielectricLoss: "Steady heat that the voltage makes in the insulation of one cable for each unit of length. It does not depend on the current.",
  shieldLoss: "Heat made in the shield of one cable for each unit of length.",
  ri: "Thermal resistance of the insulation.",
  rj: "Thermal resistance of the jacket on each conductor.",
  rFiller: "Thermal resistance of the filler between the conductors of a multiconductor cable.",
  rJacketOverall: "Thermal resistance of the outer jacket of a multiconductor cable.",
  rsd: "Thermal resistance of the air between the cables and the conduit wall.",
  rd: "Thermal resistance of the conduit wall.",
  re: "Thermal resistance of the concrete and soil around the conduit.",
  mutual: "How much the other conduits warm this one.",
  xm: "How strongly the currents in the cables act on each other's shields. It grows with the spacing between the cables.",
  ysc: "Loss from current circulating in the shields, as a share of the conductor's direct-current loss.",
  b8Current: "The ampacity by the B.8 shield correction, worked out on its own as a check on the full result.",
  exampleData: "A value with no cited source, or a made-up one. Results that use it are not for design.",
} as const satisfies Record<string, string>;

export type HelpKey = keyof typeof HELP;

/** Values in a circuit's cable, by field. */
export const CABLE_VALUE_HELP: Record<string, HelpKey> = {
  rdc20: "conductorResistance", conductorDiameter: "conductorDiameter", insulationOuterDiameter: "insulationDiameter", insulationThickness: "insulationThickness",
  jacketThickness: "jacketThickness", jacketOuterDiameter: "overallOd", tempNormalC: "normalLimit", tempEmergC: "emergencyLimit",
  permittivity: "permittivity", insulationLossFactor: "insulationLossFactor",
};

/** Columns of the intermediate values, by key. */
export const POSITION_HELP: Record<string, HelpKey> = {
  currentA: "current", temperatureC: "resultTemperature", rdc: "rdc", rac: "rac", yc: "yc", ys: "ys", conductorLoss: "conductorLoss", shieldLoss: "shieldLoss", dielectricLoss: "dielectricLoss",
  ri: "ri", rj: "rj", rFiller: "rFiller", rJacketOverall: "rJacketOverall", rsd: "rsd", rd: "rd", re: "re", mutual: "mutual",
};

/** Fields of a project conduit type or spacer. */
export const LIBRARY_HELP = {
  materialLabel: "conduitType", tradeSize: "tradeSize", odIn: "outerDiameter", wallIn: "wallThickness", source: "valueSource",
  vendor: "spacerVendor", partBase: "spacerPart", separationIn: "separation", baseToCentreIn: "trenchToCenter",
} as const satisfies Record<string, HelpKey>;

/** Columns of the tables under the drawing. */
export const TABLE_HELP: Record<string, Record<string, HelpKey>> = {
  positions: { id: "conduitId", x: "conduitX", y: "conduitY", contents: "tableContents" },
  conduits: { id: "conduitId", material: "conduitType", size: "tradeSize", wallRho: "wallRho", comment: "conduitComment", contents: "tableContents", jamRatio: "jamRatio" },
  circuits: {
    id: "circuitId", conduit: "moveCircuit", sets: "sets", role: "circuitLoad", currentA: "current", temperatureC: "conductorTemperature", limitC: "temperatureLimit",
    loadFactor: "loadFactor", lossFactor: "lossFactor", requiredA: "requiredCurrent", bonding: "bonding", comment: "circuitComment",
  },
  cables: {
    id: "circuitId", libraryId: "libraryId", family: "family", voltageLevel: "voltageLevel", cableMaterial: "material", configuration: "configuration",
    cableSize: "size", insulationRho: "insulationRho", jacketRho: "jacketRho", shieldRdc20: "shieldResistance", example: "tableThermal", basis: "tableBasis",
  },
};

/** Columns of the project cable table, by CSV name. */
export const COLUMN_HELP: Record<string, HelpKey> = {
  status: "rowStatus", vendor: "vendor", product: "productLine", catalog_number: "catalogNumber", catalog_title: "catalogTitle", catalog_page: "catalogPage",
  catalog_rev_date: "catalogDate", source_url: "sourceUrl", entered_by: "enteredBy", checked_by: "checkedBy", entry_date: "entryDate",
  voltage_kV: "voltageRating", insulation_level_pct: "insulationLevel", cores: "configuration", cond_material: "material", cond_size: "size", cond_area_kcmil: "conductorArea",
  stranding: "stranding", ks: "skinFactor", kp: "proximityFactor", cond_od_in: "conductorDiameter", rdc_20C_ohm_kft: "conductorResistance",
  ins_material: "insulationMaterial", ins_thk_in: "insulationThickness", ins_rho: "insulationRho", ins_sic: "permittivity", ins_df: "insulationLossFactor",
  shield_type: "shieldType", shield_thk_in: "shieldThickness", shield_mean_dia_in: "shieldDiameter", shield_rdc_ohm_kft: "shieldResistance",
  armor_type: "armorType", armor_thk_in: "armorThickness", jacket_material: "jacket", jacket_thk_in: "jacketThickness", jacket_rho: "jacketRho", overall_od_in: "overallOd",
  temp_normal_C: "normalLimit", temp_emerg_C: "emergencyLimit", temp_sc_C: "shortCircuitLimit", temp_emerg_source: "emergencySource", notes: "rowNotes",
  ground_count: "groundWireCount", ground_size: "groundWireSize", ground_insulated: "groundWireInsulated", ground_od_in: "groundWireOd",
};

/** Terms the core spec names, section 9. */
export const REQUIRED_TERMS: HelpKey[] = [
  "spacerColumn", "saddleDrop", "reducerSeat", "solveMode", "method", "bonding", "standingVoltage", "loadFactor", "jamRatio",
  "fill", "cover", "earthRho", "neutralCarrying", "ground", "splitCircuit",
];

/** The commit this page was built from. vite.config.ts fills it in; it is absent in tests and in the command-line build. */
declare const __BUILD__: string | undefined;

const APP_VERSION = "0.5.5";

export const ABOUT = {
  name: "DUC Tool",
  expansion: "Ductbank Underground Cable Tool",
  appVersion: APP_VERSION,
  /** What to print: two builds of one version can calculate differently. */
  versionText: `${APP_VERSION}${typeof __BUILD__ === "string" && __BUILD__ ? `, build ${__BUILD__}` : ""} (alpha)`,
  specVersion: "Core Specification v1.0.1",
  license: "GPL-3.0-only",
  offline: "This page works fully offline. It has no accounts and no telemetry, and it sends nothing over the network. Your projects stay on this computer.",
  /** On the page, on every page of a report and in the table files, until the tool is released. */
  alpha: "Alpha build",
  alphaText: "Alpha build. This tool is still being tested and its results are not yet reliable. Do not use them for design without an independent check.",
  /** For a drawing, where there is less room. */
  alphaShort: "Alpha build. Not for design without an independent check.",
  disclaimer: "The results support a qualified engineer and do not replace one. The engineer of record is responsible for the inputs, the soil values and the use of the results, and must check them against the codes that apply.",
  /** Third-party code built into the page whose license asks for a notice. */
  notices: "Excel files are written with SheetJS Community Edition, © SheetJS LLC, under the Apache License 2.0.",
  /** Opened only when the user follows the link. scripts/check-offline.mjs allows exactly these two addresses. */
  support: [
    { label: "X Money @kevinharbn", url: "https://x.com/kevinharbn", note: "Send via X Money in the X app." },
    { label: "Buy Me a Coffee", url: "https://buymeacoffee.com/DUCTool", note: "buymeacoffee.com/DUCTool" },
  ],
} as const;
