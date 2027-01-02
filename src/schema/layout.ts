// SPDX-License-Identifier: GPL-3.0-only
/**
 * What a bank looks like, read straight from the project document. A bank that
 * is still being entered (no soil values, no circuits yet) cannot be solved,
 * but it can be drawn and its geometry can be checked. Lengths are meters.
 */

import { isMulticore } from "./cores.ts";
import { packDuct, type PackItem } from "../engine/pack.ts";
import { outsideConcrete } from "../engine/geometry.ts";
import {
  deriveReinforced,
  readBareGrounds,
  readDrawingNotes,
  readReinforced,
  readWarningTape,
  type DerivedReinforced,
  type LayoutBar,
  type LayoutBareGround,
  type ReinforcedSettings,
} from "../engine/reinforced.ts";
import type { Arrangement } from "../engine/types.ts";
import { M_PER_IN } from "../engine/units.ts";
import { cableSection, type CableSection } from "./cable-section.ts";
import { isRaw, rawList, type Raw } from "./raw.ts";
import { conduitY, readLength, readNumber, readTemperature } from "./parse.ts";
import { circuitPlaces, isNeutralPlace, isSplit, placeLabel, setsApart, setCountOf, splitContents } from "./split.ts";

export { isRaw, rawList, type Raw };

export interface LayoutCable {
  id: string;
  circuitId: string | null;
  kind: "phase" | "multiconductor" | "neutral" | "ground";
  label: string;
  /** Which cable of the circuit this is. Null for a multiconductor cable and for a ground with no circuit. */
  ref: { phase: string; set?: number; groundEntry?: number } | null;
  diameterM: number;
  /** What a multiconductor cable holds. Absent when its entry does not say. */
  section?: CableSection;
  /** From the conduit center, y down. Null when the cable does not fit. */
  center: { xM: number; yM: number } | null;
}

export interface LayoutConduit {
  index: number;
  id: string;
  xM: number;
  yM: number;
  innerDiameterM: number;
  outerDiameterM: number;
  /** Not a conduit: cables laid in the earth. The diameters go round the cables. */
  buried?: true;
  /** Kept outside the concrete, whatever the array does. */
  beside?: true;
  metallic: boolean;
  typeId: string | null;
  comment: string;
  /** What an empty conduit is kept for, such as Fiber. */
  purpose?: string;
  circuitIds: string[];
  /** The circuits as shown on the drawing: "C3 (A)" for a split one. */
  contents: string[];
  cables: LayoutCable[];
  /** Cable area over duct area, 0–1. Grounds and an uncarrying neutral are counted. */
  fill: number;
  /** Circuits and grounds left out of the fill because they have no diameter yet. */
  uncounted: number;
  /** Plain-language problems with the contents. */
  hints: string[];
}

export interface BankLayout {
  index: number;
  id: string;
  name: string;
  envelope: { widthM: number; heightM: number; topDepthM: number } | null;
  conduits: LayoutConduit[];
  /** basic unless the Reinforced drawing is requested. */
  variant?: "basic" | "reinforced";
  bars?: LayoutBar[];
  cage?: DerivedReinforced["cage"] | null;
  edgeM?: number;
  shiftXM?: number;
  shiftYM?: number;
  reinforced?: ReinforcedSettings | null;
  bareGrounds?: LayoutBareGround[];
  warningTape?: { shown: boolean; depthM: number } | null;
  drawingNotes?: string;
  /** The bank is laid in the earth. The envelope is then only the outline of the group. */
  noConcrete?: true;
  /** One line for each outside heat source. */
  heatNotes?: string[];
  hideRebar?: boolean;
}

export function unitsOf(root: unknown): "us" | "si" {
  return isRaw(root) && isRaw(root.project) && root.project.units === "si" ? "si" : "us";
}

/** The bank with this id, or else the one with this name. A file can name one bank after the id of another. */
export function bankOf<T extends { id: string; name: string }>(banks: readonly T[], key: string): T | undefined {
  return banks.find((item) => item.id === key) ?? banks.find((item) => item.name === key);
}

/** Banks in file order, with the document path each one lives at. */
export function rawBanks(root: unknown): { bank: Raw; path: string; id: string; name: string; index: number }[] {
  if (!isRaw(root)) return [];
  const list = Array.isArray(root.banks) ? root.banks : isRaw(root.bank) ? [root.bank] : [];
  return list.flatMap((bank, index) => {
    if (!isRaw(bank)) return [];
    const name = typeof bank.name === "string" ? bank.name.trim() : "";
    const id = typeof bank.id === "string" && bank.id.trim() ? bank.id.trim() : name || `bank-${index + 1}`;
    return [{ bank, path: Array.isArray(root.banks) ? `banks[${index}]` : "bank", id, name: name || id, index }];
  });
}

export function bankLayout(root: unknown, bankId: string, variant: "basic" | "reinforced" = "basic"): BankLayout | null {
  const found = bankOf(rawBanks(root), bankId);
  if (!found) return null;
  const units = unitsOf(root);
  const { bank } = found;
  let envelope: BankLayout["envelope"] = null;
  if (isRaw(bank.envelope)) {
    const widthM = readLength(bank.envelope.width, units);
    const heightM = readLength(bank.envelope.height, units);
    const topDepthM = readLength(bank.envelope.topDepth, units);
    if (widthM && heightM && widthM > 0 && heightM > 0) envelope = { widthM, heightM, topDepthM: topDepthM ?? 0 };
  }
  const circuits = rawList(bank.circuits);
  const conduits = (Array.isArray(bank.conduits) ? bank.conduits : []).flatMap((conduit, index) => {
    if (!isRaw(conduit)) return [];
    const size = conduit.directBuried === true ? cableRoom(String(conduit.id ?? ""), circuits, rawList(bank.conduits), units) : conduitSize(conduit, units);
    const xM = readLength(conduit.x, units);
    const depthM = readLength(conduit.depth, units);
    if (conduit.y != null && readLength(conduit.y, units) == null) return [];
    const yM = conduitY(readLength(conduit.y, units), depthM, envelope?.topDepthM ?? null);
    if (!size || xM == null) return [];
    return [conduitLayout(conduit, index, { ...size, xM, yM }, circuits, rawList(bank.conduits), units)];
  });
  const settings = readReinforced(bank, units, envelope?.topDepthM ?? null);
  const grounds = readBareGrounds(bank, units);
  const tape = readWarningTape(bank, units);
  const notes = readDrawingNotes(bank);
  const basic: BankLayout = {
    index: found.index,
    id: found.id,
    name: found.name,
    envelope,
    conduits,
    variant: "basic",
    bars: [],
    cage: null,
    reinforced: settings,
    bareGrounds: grounds,
    warningTape: tape,
    drawingNotes: notes,
    ...(isInEarth(bank) ? { noConcrete: true as const } : {}),
    ...(rawList(bank.heatSources).length > 0 ? { heatNotes: rawList(bank.heatSources).map((item) => heatNote(item, units)) } : {}),
  };
  if (variant !== "reinforced" || !settings || basic.noConcrete) return basic;
  const derived = deriveReinforced(conduits.filter((conduit) => !outsideConcrete(envelope, conduit)), settings);
  if (!derived) return { ...basic, variant: "reinforced" };
  return {
    ...basic,
    variant: "reinforced",
    envelope: derived.envelope,
    conduits: conduits.map((conduit) => ({ ...conduit, xM: conduit.xM + derived.shiftXM, yM: conduit.yM + derived.shiftYM })),
    bars: derived.bars,
    cage: derived.cage,
    edgeM: derived.edgeM,
    shiftXM: derived.shiftXM,
    shiftYM: derived.shiftYM,
    bareGrounds: grounds.map((ground) => ({ ...ground, xM: ground.xM + derived.shiftXM, yM: ground.yM + derived.shiftYM })),
  };
}

export function conduitSize(conduit: Raw, units: "us" | "si"): { innerDiameterM: number; outerDiameterM: number } | null {
  const inner = readLength(conduit.innerDiameter ?? conduit.idIn, units);
  const wall = readLength(conduit.wallThickness, units);
  const outer = readLength(conduit.outerDiameter, units) ?? (inner != null && wall != null ? inner + 2 * wall : null);
  return inner != null && outer != null && inner > 0 && outer >= inner ? { innerDiameterM: inner, outerDiameterM: outer } : null;
}

/** True for a bank with no concrete. */
export function isInEarth(bank: Raw): boolean {
  return bank.installation === "direct-buried-conduit" || bank.installation === "direct-buried-cable";
}

/** A circle that the cables at one buried place fit in. */
function cableRoom(id: string, circuits: Raw[], conduits: Raw[], units: "us" | "si"): { innerDiameterM: number; outerDiameterM: number } {
  const sizes = circuits.filter((circuit) => circuitConduits(circuit, conduits).includes(id)).flatMap((circuit) => {
    const diameterM = circuitCableDiameterM(circuit, units);
    return [
      ...(diameterM == null ? [] : circuitCables(circuit, "", id, diameterM, conduits, units).map((cable) => cable.diameterM)),
      ...groundCables(circuit.grounds, "", units, []).map((cable) => cable.diameterM),
    ];
  });
  const factor = [0, 1.001, 2.002, 2.16, 2.42][sizes.length] ?? Math.sqrt(sizes.length / 0.62) * 1.05;
  const diameter = sizes.length === 0 ? 0.05 : Math.max(...sizes) * factor;
  return { innerDiameterM: diameter, outerDiameterM: diameter };
}

function heatNote(item: Raw, units: "us" | "si"): string {
  const length = (key: string) => (item[key] == null ? "?" : /[a-z]/i.test(String(item[key])) ? String(item[key]) : `${String(item[key])} ${units === "us" ? "in" : "mm"}`);
  return `Heat source ${String(item.id ?? "")}: center at x ${length("x")}, ${length("depth")} below grade, ${length("diameter")} across, ${item.heat != null ? String(item.heat) : `surface at ${String(item.surfaceC)} °C`}`;
}

/** Outside diameter of the cable a circuit pulls: one single conductor, or the whole multiconductor cable. */
export function circuitCableDiameterM(circuit: Raw, units: "us" | "si"): number | null {
  const overall = isMulticore(circuit) ? readLength(circuit.overallDiameter, units) : null;
  if (overall != null) return overall;
  const cable = isRaw(circuit.cable) ? circuit.cable : {};
  const given = readLength(cable.jacketOuterDiameter, units);
  if (given != null) return given;
  const conductor = readLength(cable.conductorDiameter, units);
  const thickness = readLength(cable.insulationThickness, units);
  const insulation = readLength(cable.insulationOuterDiameter, units) ?? (conductor != null && thickness != null ? conductor + 2 * thickness : null);
  if (insulation == null) return null;
  const layer = isRaw(cable.metallicLayer) ? cable.metallicLayer : isRaw(cable.shield) ? cable.shield : null;
  let under = insulation;
  if (layer) {
    const build = readLength(layer.wireSize ?? layer.wireDiameter, units) ?? readLength(layer.thickness, units) ?? 0;
    under = Math.max(insulation, (readLength(layer.meanDiameter, units) ?? insulation + build) + build);
  }
  return under + 2 * (readLength(cable.jacketThickness, units) ?? 0);
}

export function circuitConduits(circuit: Raw, conduits: Raw[]): string[] {
  const home = typeof circuit.conduitId === "string" ? circuit.conduitId : typeof conduits[0]?.id === "string" ? conduits[0].id : "";
  return [...new Set(circuitPlaces(circuit, home).map((place) => place.conduitId))].filter(Boolean);
}

function conduitLayout(
  conduit: Raw,
  index: number,
  place: { xM: number; yM: number; innerDiameterM: number; outerDiameterM: number },
  circuits: Raw[],
  conduits: Raw[],
  units: "us" | "si",
): LayoutConduit {
  const id = typeof conduit.id === "string" ? conduit.id : `conduit-${index + 1}`;
  const hints: string[] = [];
  const cables: Omit<LayoutCable, "center">[] = [];
  const circuitIds: string[] = [];
  let arrangement: Arrangement | null = null;
  let uncounted = 0;
  for (const circuit of circuits) {
    if (!circuitConduits(circuit, conduits).includes(id)) continue;
    const circuitId = typeof circuit.id === "string" ? circuit.id : "";
    circuitIds.push(circuitId);
    const rating = isRaw(circuit.cable) ? readNumber(circuit.cable.tempNormalC) : null;
    const fixed = circuit.role === "fixed-temperature" ? readTemperature(circuit.temperatureC) : null;
    if (rating != null && fixed != null && fixed > rating) {
      hints.push(`Circuit ${circuitId} is set to ${fixed} °C, above its ${rating} °C insulation rating [N17].`);
    }
    if (circuit.arrangement === "equilateral" || circuit.arrangement === "cradled" || circuit.arrangement === "flat") arrangement = circuit.arrangement;
    const diameterM = circuitCableDiameterM(circuit, units);
    if (diameterM == null) {
      uncounted += 1;
      hints.push(`Circuit ${circuitId} has no cable diameter yet, so its cables are not drawn.`);
    } else cables.push(...circuitCables(circuit, circuitId, id, diameterM, conduits, units));
    const home = circuitConduits(circuit, conduits)[0];
    const placed = circuitPlaces(circuit, home).filter((place) => place.ground != null && place.conduitId === id).map((place) => place.ground!);
    uncounted += unsized(rawList(circuit.grounds).filter((_, i) => placed.includes(i)), units);
    cables.push(...groundCables(circuit.grounds, circuitId, units, hints, placed));
  }
  uncounted += unsized(conduit.grounds, units);
  cables.push(...groundCables(conduit.grounds, null, units, hints));
  for (const cable of new Map(cables.filter((item) => item.diameterM > place.innerDiameterM).map((item) => [item.circuitId ?? item.id, item])).values()) {
    hints.push(`Cable OD ${toIn(cable.diameterM)} in${cable.circuitId ? ` on circuit ${cable.circuitId}` : ""} is larger than the ${toIn(place.innerDiameterM)} in duct ID.`);
  }
  const purpose = typeof conduit.purpose === "string" ? conduit.purpose.trim() : "";
  if (purpose && circuitIds.length > 0) hints.push(`Conduit ${id} is reserved for ${purpose}, but it holds ${circuitIds.join(", ")}.`);
  const items: PackItem[] = cables.map((cable) => ({ id: cable.id, diameter: cable.diameterM, phase: circuitIds.length === 1 && cable.kind === "phase" }));
  const packed = packDuct(place.innerDiameterM, items, circuitIds.length === 1 ? arrangement : null);
  const oversize = cables.filter((cable) => cable.diameterM > place.innerDiameterM).length;
  if (packed.unplaced.length > oversize) hints.push(`${packed.unplaced.length} of ${cables.length} cables do not fit in the duct and are not drawn.`);
  return {
    index,
    id,
    ...place,
    ...(conduit.directBuried === true ? { buried: true as const } : {}),
    ...(conduit.beside === true ? { beside: true as const } : {}),
    metallic: conduit.directBuried === true ? false : conduit.metallic == null ? true : Boolean(conduit.metallic),
    typeId: typeof conduit.typeId === "string" ? conduit.typeId : null,
    comment: typeof conduit.comment === "string" ? conduit.comment : "",
    ...(purpose ? { purpose } : {}),
    circuitIds,
    contents: circuits.filter((circuit) => circuitIds.includes(typeof circuit.id === "string" ? circuit.id : "")).map((circuit) => {
      const held = splitContents(circuit, id);
      return held == null ? String(circuit.id ?? "") : `${String(circuit.id ?? "")} (${held})`;
    }),
    cables: cables.map((cable) => {
      const spot = packed.items.find((item) => item.id === cable.id);
      return { ...cable, center: spot ? { xM: spot.x, yM: spot.y } : null };
    }),
    fill: cables.reduce((sum, cable) => sum + cable.diameterM ** 2, 0) / place.innerDiameterM ** 2,
    uncounted,
    hints,
  };
}

function circuitCables(circuit: Raw, circuitId: string, conduitId: string, diameterM: number, conduits: Raw[], units: "us" | "si"): Omit<LayoutCable, "center">[] {
  const out: Omit<LayoutCable, "center">[] = [];
  const add = (kind: LayoutCable["kind"], label: string, ref: LayoutCable["ref"], d = diameterM) =>
    out.push({ id: `${circuitId}|${kind}|${out.length}`, circuitId, kind, label, ref, diameterM: d });
  if (isMulticore(circuit)) {
    add("multiconductor", circuitId, null);
    const section = cableSection(circuit, diameterM, units);
    if (section) out[0]!.section = section;
    return out;
  }
  const neutral = isRaw(circuit.neutral) ? circuit.neutral : null;
  const shield = isRaw(circuit.cable) && isRaw(circuit.cable.shield) ? circuit.cable.shield : null;
  const neutralIsShield = shield?.form === "wires" || shield?.form === "concentric-neutral";
  // Whole sets need no circuit name on each cable: the conduit's own label gives the set.
  const split = isSplit(circuit) && !setsApart(circuit);
  const sets = setCountOf(circuit);
  for (const place of circuitPlaces(circuit, circuitConduits(circuit, conduits)[0])) {
    if (place.conduitId !== conduitId || place.ground != null) continue;
    const label = split ? `${circuitId}-${placeLabel(place, sets)}` : place.phase;
    const ref = { phase: place.phase, set: place.set ?? 1 };
    if (place.phase !== "N") add("phase", label, ref);
    else if (!neutralIsShield) add("neutral", label, ref, (neutral && isRaw(neutral.cable) ? circuitCableDiameterM({ cable: neutral.cable }, units) : null) ?? readLength(neutral?.outerDiameter, units) ?? diameterM);
  }
  // Older files may place a neutral without describing it. It is drawn like the phases.
  if (!neutral) for (const place of rawList(circuit.placements)) if (isNeutralPlace(place) && place.conduitId === conduitId) add("neutral", "N", null);
  return out;
}

function unsized(grounds: unknown, units: "us" | "si"): number {
  return rawList(grounds).filter((ground) => readLength(ground.outerDiameter, units) == null).length;
}

function groundCables(value: unknown, circuitId: string | null, units: "us" | "si", hints: string[], only?: number[]): Omit<LayoutCable, "center">[] {
  return rawList(value).flatMap((ground, i) => {
    if (only && !only.includes(i)) return [];
    const diameterM = readLength(ground.outerDiameter, units);
    if (diameterM == null) {
      hints.push(`Ground ${String(ground.size ?? i + 1)}${circuitId ? ` on circuit ${circuitId}` : ""} has no diameter, so it is not drawn or counted.`);
      return [];
    }
    const count = Math.max(1, Math.round(readNumber(ground.count) ?? 1));
    return Array.from({ length: count }, (_, k) => ({
      id: `${circuitId ?? "duct"}|ground|${i}|${k}`,
      circuitId,
      kind: "ground" as const,
      label: "G",
      ref: circuitId == null ? null : { phase: "ground", groundEntry: i + 1 },
      diameterM,
    }));
  });
}

function toIn(meters: number): string {
  return (meters / M_PER_IN).toFixed(3);
}
