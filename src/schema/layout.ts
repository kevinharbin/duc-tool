// SPDX-License-Identifier: GPL-3.0-only
/**
 * What a bank looks like, read straight from the project document. A bank that
 * is still being entered (no soil values, no circuits yet) cannot be solved,
 * but it can be drawn and its geometry can be checked. Lengths are metres.
 */

import { packDuct, type PackItem } from "../engine/pack.ts";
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
import { conduitY, readLength, readNumber, readTemperature } from "./parse.ts";

export type Raw = Record<string, unknown>;

export interface LayoutCable {
  id: string;
  circuitId: string | null;
  kind: "phase" | "multiconductor" | "neutral" | "ground";
  label: string;
  diameterM: number;
  /** From the conduit centre, y down. Null when the cable does not fit. */
  centre: { xM: number; yM: number } | null;
}

export interface LayoutConduit {
  index: number;
  id: string;
  xM: number;
  yM: number;
  innerDiameterM: number;
  outerDiameterM: number;
  metallic: boolean;
  typeId: string | null;
  comment: string;
  circuitIds: string[];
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
  hideRebar?: boolean;
}

export function isRaw(value: unknown): value is Raw {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function rawList(value: unknown): Raw[] {
  return Array.isArray(value) ? value.filter(isRaw) : [];
}

export function unitsOf(root: unknown): "us" | "si" {
  return isRaw(root) && isRaw(root.project) && root.project.units === "si" ? "si" : "us";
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
  const found = rawBanks(root).find((item) => item.id === bankId || item.name === bankId);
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
    const size = conduitSize(conduit, units);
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
  };
  if (variant !== "reinforced" || !settings) return basic;
  const derived = deriveReinforced(conduits, settings);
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

/** Outside diameter of the cable a circuit pulls: one single conductor, or the whole 3/C cable. */
export function circuitCableDiameterM(circuit: Raw, units: "us" | "si"): number | null {
  const overall = circuit.construction === "3/C" ? readLength(circuit.overallDiameter, units) : null;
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
  if (!Array.isArray(circuit.placements)) return home ? [home] : [];
  const ids = rawList(circuit.placements).map((place) => (typeof place.conduitId === "string" ? place.conduitId : home));
  return [...new Set(ids.length ? ids : [home])];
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
  const cables: Omit<LayoutCable, "centre">[] = [];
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
    if (circuitConduits(circuit, conduits)[0] === id) uncounted += unsized(circuit.grounds, units);
    if (circuitConduits(circuit, conduits)[0] === id) cables.push(...groundCables(circuit.grounds, circuitId, units, hints));
  }
  uncounted += unsized(conduit.grounds, units);
  cables.push(...groundCables(conduit.grounds, null, units, hints));
  for (const cable of new Map(cables.filter((item) => item.diameterM > place.innerDiameterM).map((item) => [item.circuitId ?? item.id, item])).values()) {
    hints.push(`Cable OD ${toIn(cable.diameterM)} in${cable.circuitId ? ` on circuit ${cable.circuitId}` : ""} is larger than the ${toIn(place.innerDiameterM)} in duct ID.`);
  }
  const items: PackItem[] = cables.map((cable) => ({ id: cable.id, diameter: cable.diameterM }));
  const packed = packDuct(place.innerDiameterM, items, circuitIds.length === 1 ? arrangement : null);
  const oversize = cables.filter((cable) => cable.diameterM > place.innerDiameterM).length;
  if (packed.unplaced.length > oversize) hints.push(`${packed.unplaced.length} of ${cables.length} cables do not fit in the duct and are not drawn.`);
  return {
    index,
    id,
    ...place,
    metallic: conduit.metallic == null ? true : Boolean(conduit.metallic),
    typeId: typeof conduit.typeId === "string" ? conduit.typeId : null,
    comment: typeof conduit.comment === "string" ? conduit.comment : "",
    circuitIds,
    cables: cables.map((cable) => {
      const spot = packed.items.find((item) => item.id === cable.id);
      return { ...cable, centre: spot ? { xM: spot.x, yM: spot.y } : null };
    }),
    fill: cables.reduce((sum, cable) => sum + cable.diameterM ** 2, 0) / place.innerDiameterM ** 2,
    uncounted,
    hints,
  };
}

function circuitCables(circuit: Raw, circuitId: string, conduitId: string, diameterM: number, conduits: Raw[], units: "us" | "si"): Omit<LayoutCable, "centre">[] {
  const out: Omit<LayoutCable, "centre">[] = [];
  const add = (kind: LayoutCable["kind"], label: string, d = diameterM) =>
    out.push({ id: `${circuitId}|${kind}|${out.length}`, circuitId, kind, label, diameterM: d });
  const home = circuitConduits(circuit, conduits)[0];
  if (circuit.construction === "3/C") add("multiconductor", circuitId);
  else if (Array.isArray(circuit.placements)) {
    rawList(circuit.placements).forEach((place, i) => {
      if ((typeof place.conduitId === "string" ? place.conduitId : circuit.conduitId ?? home) !== conduitId) return;
      if (place.kind === "ground") return;
      const phase = typeof place.phase === "string" ? place.phase : place.kind === "neutral" ? "N" : "ABC"[i] ?? `P${i + 1}`;
      add(place.kind === "neutral" ? "neutral" : "phase", phase);
    });
  } else {
    const phases = readNumber(circuit.phases) ?? 3;
    const sets = Math.max(1, Math.round(readNumber(circuit.sets) ?? 1));
    for (let i = 0; i < Math.round(phases) * sets; i++) add("phase", "ABC"[i % phases] ?? `P${(i % phases) + 1}`);
  }
  const neutral = isRaw(circuit.neutral) ? circuit.neutral : null;
  const shield = isRaw(circuit.cable) && isRaw(circuit.cable.shield) ? circuit.cable.shield : null;
  const neutralIsShield = shield?.form === "wires" || shield?.form === "concentric-neutral";
  if (neutral && !neutralIsShield && circuit.construction !== "3/C" && (typeof neutral.conduitId === "string" ? neutral.conduitId : home) === conduitId) {
    const sets = Array.isArray(circuit.placements) ? 1 : Math.max(1, Math.round(readNumber(circuit.sets) ?? 1));
    for (let i = 0; i < sets; i++) add("neutral", "N", readLength(neutral.outerDiameter, units) ?? diameterM);
  }
  return out;
}

function unsized(grounds: unknown, units: "us" | "si"): number {
  return rawList(grounds).filter((ground) => readLength(ground.outerDiameter, units) == null).length;
}

function groundCables(value: unknown, circuitId: string | null, units: "us" | "si", hints: string[]): Omit<LayoutCable, "centre">[] {
  return rawList(value).flatMap((ground, i) => {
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
      diameterM,
    }));
  });
}

function toIn(metres: number): string {
  return (metres / M_PER_IN).toFixed(3);
}
