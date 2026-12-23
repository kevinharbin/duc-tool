// SPDX-License-Identifier: GPL-3.0-only
/**
 * Plain-language tooltips and the About text. Core spec sections 8 and 9.
 * Every input names one of these entries; tests/tooltips.test.ts fails when
 * one does not. No NEC, IEEE or IEC wording belongs here, only references.
 */

export const HELP = {
  // Files, banks and geometry
  bankName: "The name of this duct bank. Each bank in a project needs its own.",
  envelopeWidth: "Overall width of the concrete, from its left face to its right face.",
  envelopeHeight: "Overall height of the concrete, from its top face to its bottom face.",
  topDepth: "Distance from finished grade down to the top of the concrete. A deeper bank runs hotter, because the heat has further to go.",
  cover: "Concrete between a face of the bank and the outside of the nearest conduit.",
  method: "How heat is worked out. Neher-McGrath is the validated method and the default. 'IEC-style, unverified' is built from public secondary sources and has not been checked against the IEC standard; it gives no numbers in this version.",
  solveMode: "What the run looks for. A raises every circuit by the same share until one reaches its limit. B finds each circuit's own limit. C keeps the entered loads and finds temperatures. D follows each circuit's own load setting.",

  // Conduits
  conduitId: "A short name for the conduit, such as D1. Circuits refer to it, and it appears on the drawing.",
  conduitX: "Distance from the left face of the concrete to the conduit centre.",
  conduitY: "Distance from the top face of the concrete down to the conduit centre.",
  conduitType: "What the conduit is made of. Steel conduit adds heat of its own when current flows in the cables inside it.",
  tradeSize: "The nominal size the conduit is sold by. Its real diameters come from the built-in table.",
  innerDiameter: "Inside diameter of the conduit. It decides how many cables fit.",
  outerDiameter: "Outside diameter of the conduit.",
  magneticSteel: "Tick this for steel that a magnet sticks to. Current in the cables then makes extra heat in the conduit wall.",
  wallRho: "Thermal resistivity of the conduit wall: how strongly the wall material resists heat. Higher means hotter cables.",
  fill: "Share of the conduit's inside area that the cables take up. Over the limit the tool warns but still runs [N11].",
  jamRatio: "Conduit inside diameter divided by cable diameter, for three equal cables. In a certain range the three cables can wedge side by side in a bend while being pulled [N12].",
  conduitComment: "A note about this conduit. It is saved in the file and does not affect the results.",

  // Spacers
  spacerColumn: "One vertical stack of conduit spacers. Columns stand side by side and set the spacing between conduits.",
  saddleDrop: "How far a conduit settles into the curved seat of its spacer, so its centre sits lower than the top of the spacer.",
  reducerSeat: "An insert that lets a smaller conduit sit in a spacer made for a larger one.",

  // Circuits
  circuitId: "A short name for the circuit, such as C1. It names the circuit in the drawing and the results.",
  sets: "Number of parallel cables per phase. Two sets means two cables on each phase that share the current equally.",
  circuitLoad: "What is known about this circuit. Find its ampacity, give its current, or give its conductor temperature.",
  conductorTemperature: "The temperature this circuit's conductors are held at. The tool finds the current that gives it.",
  current: "Current in one conductor. With parallel sets, this is the share of one cable and not the whole circuit.",
  loadFactor: "Average load over a day divided by the peak load in that day. 100% is steady full load. A lower value lets the soil cool between peaks.",
  lossFactor: "Average heat loss over a day divided by the loss at peak load. Leave it blank to work it out from the load factor.",
  bonding: "How the cable shields are grounded. Both ends lets current circulate in the shields and adds heat. Single-point and cross-bonded prevent most of that current but leave a standing voltage on the shield.",
  runLength: "Length of shield between its grounding point and its open end, or the length of one cross-bonded section. It sets the standing voltage.",
  standingVoltage: "Voltage on a shield at the end that is not grounded, while the circuit carries load. It grows with current and length.",
  b8Factor: "How much shield circulating current lowers the ampacity, compared with shields grounded at one point. It is shown for shields bonded at both ends.",
  neutral: "Adds a neutral cable of the same type as the phases to this circuit.",
  neutralCarrying: "Tick this when the neutral carries steady current, as it does with unbalanced or harmonic load. Its heat is then counted.",
  neutralFraction: "Neutral current divided by phase current. 1 means the same current as a phase.",
  ground: "An equipment grounding conductor. It carries no steady current, so it adds no heat, but it takes up room in the conduit.",
  groundSize: "Size of the equipment grounding conductor to add.",
  groundBare: "Tick this for a bare ground wire. Clear it for an insulated one, which has a larger diameter.",
  circuitComment: "A note about this circuit. It is saved in the file and does not affect the results.",
  moveCircuit: "Moves the whole circuit, with its neutral and grounds, to another conduit.",
  splitCircuit: "A circuit whose phases run in separate conduits. This is only allowed in nonmetallic conduit; it is refused in metallic conduit [N29]. Wider spacing raises the shield circulating loss when shields are bonded at both ends.",

  // Cables
  family: "The kind of cable, such as low-voltage single conductor or medium-voltage shielded.",
  voltageLevel: "Voltage class and thickness class of the insulation.",
  material: "Conductor metal, copper or aluminium.",
  configuration: "Single-conductor cable, or three conductors in one cable.",
  size: "Conductor size in AWG or kcmil. A larger kcmil number is a larger conductor.",
  vendor: "Maker of the cable whose published sheet gives these dimensions.",
  productLine: "The maker's name for this cable.",
  stranding: "How the wires in the conductor are laid up.",
  groundWireSize: "Size of the ground wire built into the cable.",
  jacket: "Material of the cable's outer covering.",
  overallOd: "Outside diameter of the finished cable.",
  catalogNumber: "The maker's order number.",
  libraryId: "The name of this row in the built-in cable library.",
  insulationRho: "Thermal resistivity of the insulation: how strongly it resists heat leaving the conductor. The data sheets do not give it.",
  jacketRho: "Thermal resistivity of the jacket. Leave it blank to use the insulation value.",
  shieldResistance: "Resistance of the metal shield to direct current. It decides how much current circulates when both ends are bonded.",
  phaseSpacing: "Distance between the centres of neighbouring phase cables. It is only used for the resistance shown in this picker.",
  racOverride: "Rac is the resistance of the conductor to alternating current, which is a little higher than to direct current. A value entered here replaces the computed one in this picker.",

  // Soil
  earthRho: "ρ (rho) is thermal resistivity: how strongly a material resists heat. Dry soil has a high value and lowers the ampacity. Use a field or laboratory test where there is one.",
  concreteRho: "Thermal resistivity of the concrete around the conduits. It is usually lower than that of the soil.",
  ambientEarth: "Soil temperature at the depth of the bank, away from any heat from the cables.",
  rhoSource: "Where the value came from, so a reviewer can judge it. It does not affect the results.",
  diffusivityBasis: "Diffusivity is how fast heat spreads through the soil. It matters only for loads that rise and fall during the day.",
  diffusivity: "A diffusivity for this site, from a soil report.",

  // Results
  ampacity: "The largest steady current each conductor can carry without passing its temperature limit.",
  resultTemperature: "Temperature of the hottest conductor in the circuit.",
  emergencyAmpacity: "The current allowed for short emergencies, at the cable's higher emergency temperature. A dash means the cable has no emergency rating here.",
  emergencyTemperature: "Conductor temperature at the emergency ampacity.",
  exampleData: "A value with no cited source, or a made-up one. Results that use it are not for design.",
} as const satisfies Record<string, string>;

export type HelpKey = keyof typeof HELP;

/** Terms the core spec names, section 9. */
export const REQUIRED_TERMS: HelpKey[] = [
  "spacerColumn", "saddleDrop", "reducerSeat", "solveMode", "method", "bonding", "standingVoltage", "loadFactor", "jamRatio",
  "fill", "cover", "earthRho", "neutralCarrying", "ground", "splitCircuit",
];

export const ABOUT = {
  name: "DUC Tool",
  expansion: "Ductbank Underground Cable Tool",
  appVersion: "0.1.0",
  specVersion: "Core Specification v1.0.1",
  licence: "GPL-3.0-only",
  offline: "This page works fully offline. It has no accounts and no telemetry, and it sends nothing over the network. Your projects stay on this computer.",
  disclaimer: "The results support a qualified engineer and do not replace one. The engineer of record is responsible for the inputs, the soil values and the use of the results, and must check them against the codes that apply.",
  /** Opened only when the user follows the link. scripts/check-offline.mjs allows exactly these two addresses. */
  support: [
    { label: "X Money @kevinharbn", url: "https://x.com/kevinharbn", note: "Send via X Money in the X app." },
    { label: "Buy Me a Coffee", url: "https://buymeacoffee.com/DUCTool", note: "buymeacoffee.com/DUCTool" },
  ],
} as const;
