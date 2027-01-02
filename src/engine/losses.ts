// SPDX-License-Identifier: GPL-3.0-only
/**
 * Conductor and shield loss at a frozen temperature and current.
 * shieldLoss is the only shield-loss computation. The sheath-matrix helper
 * and evaluate both call it.
 */

import { geometricMean, proximityFactor, scaleResistance, skinFactor } from "./electrical.ts";
import { packDuct } from "./pack.ts";
import { iecEddy, iecLayer, iecProximityOfTwo, IEC_CROSS_BOND_LOSS, IEC_CROSS_BOND_LOSS_BURIED, IEC_STEEL_CABLE_LOSS_FACTOR, type ShieldEddyPlace } from "./iec.ts";
import { MAGNETIC_CONDUIT_CABLE_LOSS_FACTOR, steelConduitLayout, steelConduitLossFactor } from "./pipe.ts";
import { coreExcess, type Prepared, type WorkCircuit, type WorkConductor, type WorkConduit } from "./prepare.ts";
import { coreCount, isMulticore } from "../schema/cores.ts";
import { solveParallelCurrents, type ParallelCable } from "./parallel.ts";
import { phaseAngleDeg, solveSheathCurrents, type CablePlace, type ReturnCurrent, type SheathCableInput } from "./sheath.ts";
import {
  circulatingLossFraction,
  eddyLossFraction,
  shieldMutualReactance,
  type ShieldGeometry,
} from "./shield.ts";
import { cylindricalResistance } from "./thermal.ts";
import type { BondingMode } from "./types.ts";
import { IN_PER_M, M_PER_FT, M_PER_IN, ohmPerFtToMicroOhmPerFt } from "./units.ts";

export interface Snapshot {
  rdcOhmPerFt: number;
  racOhmPerFt: number;
  ycs: number;
  ycp: number;
  yc: number;
  ysc: number;
  /** Closed-form geometry factor used by the B.8 check. The heat equation uses ysc. */
  yscClosed: number;
  b8Geometry: string;
  geometricFactorG: number;
  yse: number;
  ys: number;
  yp: number;
  ri: number;
  rj: number;
  wCond: number;
  wShield: number;
  wPipe: number;
  wDielectric: number;
  shieldC: number;
  surfaceC: number;
  proximityApproximate: boolean;
  xm: ReturnType<typeof shieldMutualReactance> | null;
  bonding: BondingMode;
  geometryNote: string | null;
  geometryApproximate: boolean;
}

/** Yp of a magnetic steel conduit, or the entered pipeLossFactor. */
function pipeLossYp(prep: Prepared, conduit: WorkConduit, circuit: WorkCircuit, rdcOhmPerFt: number): number {
  if (conduit.pipeLossOverride != null) return conduit.pipeLossOverride;
  if (!conduit.src.magnetic) return 0;
  return steelConduitLossFactor({
    layout: steelConduitLayout(circuit.src.construction, circuit.src.arrangement, circuit.src.arrangementEntered !== false),
    // The formula takes the distance of the cores from the cable center as S/√3. Four touching cores are S/√2 from it.
    spacingIn: circuit.src.construction === "4/C" ? circuit.spacingIn * Math.sqrt(1.5) : circuit.spacingIn,
    conduitInsideDiameterIn: conduit.idIn,
    conductorRdcMicroOhmPerFt: rdcOhmPerFt * 1e6,
    frequencyHz: prep.frequency,
  });
}

/** Current of an equal share. The splits of a phase need not average 1, because its currents are not in step. */
function meanCurrent(phases: WorkConductor[]): number {
  return phases.reduce((sum, work) => sum + work.currentA, 0) / phases.reduce((sum, work) => sum + work.split, 0);
}

function syncNeutralCurrents(prep: Prepared): void {
  for (const circuit of prep.circuits.values()) {
    if (!(circuit.neutralFraction > 0) && circuit.neutralA == null) continue;
    const phases = circuit.phaseIds
      .map((id) => prep.conductors.get(id))
      .filter((work): work is WorkConductor => work != null && work.src.kind === "phase");
    if (phases.length === 0) continue;
    const phaseCurrent = meanCurrent(phases);
    for (const id of prep.order) {
      const work = prep.conductors.get(id)!;
      if (work.src.circuitId === circuit.src.id && work.src.kind === "neutral") {
        work.currentA = circuit.neutralA ?? phaseCurrent * circuit.neutralFraction;
      }
    }
  }
}

function collinearPitchIn(points: { x: number; y: number }[]): number | null {
  if (points.length < 2) return null;
  let mx = 0;
  let my = 0;
  for (const point of points) {
    mx += point.x;
    my += point.y;
  }
  mx /= points.length;
  my /= points.length;
  let sxx = 0;
  let syy = 0;
  let sxy = 0;
  for (const point of points) {
    const dx = point.x - mx;
    const dy = point.y - my;
    sxx += dx * dx;
    syy += dy * dy;
    sxy += dx * dy;
  }
  const theta = 0.5 * Math.atan2(2 * sxy, sxx - syy);
  const cosine = Math.cos(theta);
  const sine = Math.sin(theta);
  const along: number[] = [];
  let maxPerp = 0;
  for (const point of points) {
    const dx = point.x - mx;
    const dy = point.y - my;
    along.push(dx * cosine + dy * sine);
    maxPerp = Math.max(maxPerp, Math.abs(-dx * sine + dy * cosine));
  }
  along.sort((a, b) => a - b);
  const span = along[along.length - 1]! - along[0]!;
  if (!(span > 0) || maxPerp > 0.05 * span) return null;
  const steps: number[] = [];
  for (let i = 1; i < along.length; i++) steps.push(along[i]! - along[i - 1]!);
  const pitch = steps[0]!;
  if (!(pitch > 0) || !steps.every((step) => Math.abs(step - pitch) <= 0.05 * pitch)) return null;
  return pitch;
}

/** Positions in ducts that hold more than one circuit or set, per solve. The layout does not change during a solve. */
const sharedDuctCache = new WeakMap<Prepared, Map<string, Map<string, { xIn: number; yIn: number }>>>();

/**
 * Cable centers in a duct that several circuits or parallel sets share, from
 * the same packing the drawing uses. So is a line with its neutral. Null when the
 * duct holds one other set, which keeps the arrangement positions in laidCenter.
 */
function sharedDuctCenters(prep: Prepared, conduit: WorkConduit): Map<string, { xIn: number; yIn: number }> | null {
  const works = conduit.heatIds.map((id) => prep.conductors.get(id)!);
  const phases = works.filter((work) => work.src.kind === "phase");
  const lineAndNeutral = works.length > phases.length && phases.some((work) => prep.circuits.get(work.src.circuitId)!.src.singlePhase);
  if (!lineAndNeutral && new Set(phases.map((work) => work.src.circuitId)).size <= 1 && phases.length <= 3) return null;
  let cache = sharedDuctCache.get(prep);
  if (!cache) sharedDuctCache.set(prep, (cache = new Map()));
  const known = cache.get(conduit.src.id);
  if (known) return known;
  const cables = new Map<string, { id: string; diameter: number; cores: WorkConductor[]; spacing: number }>();
  for (const work of works) {
    const circuit = prep.circuits.get(work.src.circuitId)!;
    const multi = isMulticore(circuit.src);
    const id = multi ? `cable:${circuit.src.id}` : work.src.id;
    const cable = cables.get(id) ?? {
      id,
      diameter: (multi ? circuit.src.overallDiameterM ?? work.src.jacketOuterDiameterM : work.src.jacketOuterDiameterM) * IN_PER_M,
      cores: [],
      spacing: circuit.spacingIn,
    };
    cable.cores.push(work);
    cables.set(id, cable);
  }
  const packed = packDuct(conduit.idIn, [...cables.values()]);
  const centers = new Map<string, { xIn: number; yIn: number }>();
  for (const cable of cables.values()) {
    // A cable that does not fit still needs its own position, so it is set beside the duct.
    const spot = packed.items.find((item) => item.id === cable.id)
      ?? { x: conduit.idIn + packed.unplaced.indexOf(cable.id) * cable.diameter, y: 0 };
    cable.cores.forEach((core, index) => {
      const count = coreCount(prep.circuits.get(core.src.circuitId)!.src);
      const radius = count === 1 ? 0 : count === 4 ? cable.spacing / Math.SQRT2 : cable.spacing / Math.sqrt(3);
      const angle = -Math.PI / 2 + (index * 2 * Math.PI) / count;
      centers.set(core.src.id, {
        xIn: conduit.xIn + spot.x + radius * Math.cos(angle),
        yIn: conduit.depthIn + spot.y + radius * Math.sin(angle),
      });
    });
  }
  cache.set(conduit.src.id, centers);
  return centers;
}

function laidCenter(prep: Prepared, work: WorkConductor): { xIn: number; yIn: number } {
  const conduit = prep.conduits.get(work.src.conduitId)!;
  const shared = sharedDuctCenters(prep, conduit)?.get(work.src.id);
  if (shared) return shared;
  const circuit = prep.circuits.get(work.src.circuitId)!;
  const mates = circuit.phaseIds
    .map((id) => prep.conductors.get(id))
    .filter((other): other is WorkConductor => other != null && other.src.kind === "phase" && other.src.conduitId === work.src.conduitId);
  if (mates.length <= 1) return { xIn: conduit.xIn, yIn: conduit.depthIn };
  const index = Math.max(0, mates.findIndex((other) => other.src.id === work.src.id));
  const spacing = circuit.spacingIn;
  if (circuit.src.arrangement === "flat") {
    return { xIn: conduit.xIn + (index - (mates.length - 1) / 2) * spacing, yIn: conduit.depthIn };
  }
  if (circuit.src.arrangement === "cradled" && mates.length === 3) {
    // Centers on a circle of radius (DP − S)/2, neighbors S apart, middle cable at the bottom.
    // A tighter conduit closes the cables into the triangle below, as in shieldMutualReactance.
    const ratio = spacing / (conduit.idIn - spacing);
    if (ratio > 0 && ratio * ratio < 0.75) {
      const cradleRadius = (conduit.idIn - spacing) / 2;
      const swing = (index - 1) * 2 * Math.asin(ratio);
      return { xIn: conduit.xIn + cradleRadius * Math.sin(swing), yIn: conduit.depthIn + cradleRadius * Math.cos(swing) };
    }
  }
  const radius = mates.length === 3 ? spacing / Math.sqrt(3) : spacing / (2 * Math.sin(Math.PI / mates.length));
  const angle = -Math.PI / 2 + (index * 2 * Math.PI) / mates.length;
  return { xIn: conduit.xIn + radius * Math.cos(angle), yIn: conduit.depthIn + radius * Math.sin(angle) };
}

/** The phase conductors one cable is spaced from: its own parallel set when a split circuit gives one. */
function setMates(prep: Prepared, work: WorkConductor, circuit: WorkCircuit): WorkConductor[] {
  const phases = circuit.phaseIds.map((id) => prep.conductors.get(id)!).filter(Boolean);
  const mates = work.src.set == null ? phases : phases.filter((other) => other.src.set === work.src.set);
  // Sets kept in one conduit have no set numbers on their phases, so a neutral there takes the whole circuit.
  return mates.length > 0 ? mates : phases;
}

/** A line-to-line circuit. Parallel sets in one conduit are one list of cables, so the count does not tell. */
function hasTwoPhases(mates: WorkConductor[]): boolean {
  return new Set(mates.map((work) => work.src.phase ?? work.src.id)).size === 2;
}

function proximitySpacing(
  prep: Prepared,
  work: WorkConductor,
  circuit: WorkCircuit,
): { spacingIn: number; approximate: boolean; note: string | null } {
  const phases = setMates(prep, work, circuit);
  if (phases.length < 2) return { spacingIn: 0, approximate: false, note: null };
  const conduits = new Set(phases.map((p) => p.src.conduitId));
  if (conduits.size === 1 && circuit.src.arrangement !== "flat") {
    return { spacingIn: circuit.spacingIn, approximate: circuit.src.arrangement === "cradled", note: circuit.src.arrangement === "cradled" ? "Cradled proximity uses the touching spacing in the trefoil expression." : null };
  }
  if (conduits.size === 1 && circuit.src.arrangement === "flat") {
    const s = circuit.spacingIn;
    const distances: number[] = [];
    for (let i = 0; i < phases.length; i++) {
      for (let j = i + 1; j < phases.length; j++) distances.push(s * Math.abs(i - j));
    }
    return {
      spacingIn: geometricMean(distances),
      approximate: true,
      note: "Flat proximity uses the geometric mean spacing in the trefoil expression.",
    };
  }
  const distances: number[] = [];
  for (const other of phases) {
    if (other.src.id === work.src.id) continue;
    if (other.src.conduitId === work.src.conduitId) {
      distances.push(circuit.spacingIn);
    } else {
      const a = prep.conduits.get(work.src.conduitId)!;
      const b = prep.conduits.get(other.src.conduitId)!;
      distances.push(Math.hypot(a.xIn - b.xIn, a.depthIn - b.depthIn));
    }
  }
  return {
    spacingIn: geometricMean(distances),
    approximate: true,
    note: "Phase spacing is the geometric mean of the actual centers. Proximity is flagged approximate.",
  };
}

function xmGeometry(
  prep: Prepared,
  work: WorkConductor,
  circuit: WorkCircuit,
): { geometry: ShieldGeometry; spacingIn: number; approximate: boolean; note: string | null } {
  const phases = setMates(prep, work, circuit);
  const conduitIds = [...new Set(phases.map((p) => p.src.conduitId))];
  if (conduitIds.length === 1) {
    const geometry: ShieldGeometry = circuit.src.arrangement === "flat"
      ? "flat"
      : circuit.src.arrangement === "cradled"
        ? "cradled"
        : "equilateral";
    return { geometry, spacingIn: circuit.spacingIn, approximate: false, note: null };
  }
  const points = conduitIds.map((id) => {
    const conduit = prep.conduits.get(id)!;
    return { x: conduit.xIn, y: conduit.depthIn };
  });
  const pitch = collinearPitchIn(points);
  if (pitch != null) {
    return {
      geometry: "flat",
      spacingIn: pitch,
      approximate: false,
      note: "Collinear, equally spaced ducts use the flat shield formula.",
    };
  }
  const distances: number[] = [];
  for (let i = 0; i < conduitIds.length; i++) {
    for (let j = i + 1; j < conduitIds.length; j++) {
      const a = prep.conduits.get(conduitIds[i]!)!;
      const b = prep.conduits.get(conduitIds[j]!)!;
      distances.push(Math.hypot(a.xIn - b.xIn, a.depthIn - b.depthIn));
    }
  }
  return {
    geometry: "equilateral",
    spacingIn: geometricMean(distances),
    approximate: true,
    note: "Split-circuit shield reactance uses the geometric mean spacing in the equilateral expression.",
  };
}

/**
 * The place of a cable for its IEC-style shield eddy loss. It is known for three phases that have a duct to
 * themselves, laid flat, or three ducts in a row. All others take the middle of a row, which is the largest loss.
 */
function eddyPlace(prep: Prepared, work: WorkConductor, circuit: WorkCircuit, geometry: ShieldGeometry): ShieldEddyPlace {
  if (geometry === "equilateral") return "triangle";
  const mates = setMates(prep, work, circuit);
  if (geometry !== "flat" || mates.length !== 3 || new Set(mates.map((mate) => mate.src.phase)).size !== 3) return "middle";
  const ducts = [...new Set(mates.map((mate) => mate.src.conduitId))].map((id) => prep.conduits.get(id)!);
  const alone = ducts.length === 1 && ducts[0]!.heatIds.every((id) => mates.some((mate) => mate.src.id === id));
  if (!alone && ducts.length !== 3) return "middle";
  const places = mates.map((mate) => {
    const duct = prep.conduits.get(mate.src.conduitId)!;
    return { mate, ...(alone ? laidCenter(prep, mate) : { xIn: duct.xIn, yIn: duct.depthIn }) };
  });
  const reach = (from: (typeof places)[number]) => Math.max(...places.map((to) => Math.hypot(from.xIn - to.xIn, from.yIn - to.yIn)));
  const middle = places.reduce((best, place) => (reach(place) < reach(best) ? place : best)).mate;
  if (middle === work) return "middle";
  const ahead = (phaseAngleDeg(work.src.phase) - phaseAngleDeg(middle.src.phase) + 360) % 360;
  return ahead === 120 ? "leading" : ahead === 240 ? "lagging" : "middle";
}

function wireNeutralFraction(prep: Prepared, work: WorkConductor, circuit: WorkCircuit, shieldC: number, rdc: number): number {
  const shield = work.src.shield;
  if (shield?.form !== "wires" || !(circuit.neutralFraction > 0 || circuit.neutralA != null) || !(rdc > 0) || !(work.currentA > 0)) return 0;
  const phases = circuit.phaseIds
    .map((id) => prep.conductors.get(id))
    .filter((other): other is WorkConductor => other != null && other.src.kind === "phase" && other.src.shield?.form === "wires");
  if (phases.length === 0) return 0;
  const mean = meanCurrent(phases);
  // Each parallel set brings back its own neutral current, in its own shields.
  const inThisShield = ((circuit.neutralA ?? circuit.neutralFraction * mean) * (circuit.src.sets ?? 1)) / phases.length;
  const rs = scaleResistance(shield.rdc20OhmPerM * M_PER_FT, shield.alphaPerC, 20, shieldC);
  return (inThisShield * inThisShield * rs) / (work.currentA * work.currentA * rdc);
}

interface ShieldLoss {
  rdcOhmPerFt: number;
  racOhmPerFt: number;
  ycs: number;
  ycp: number;
  yc: number;
  ysc: number;
  yscClosed: number;
  b8Geometry: string;
  geometricFactorG: number;
  yse: number;
  ys: number;
  ri: number;
  rj: number;
  wCond: number;
  wShield: number;
  shieldC: number;
  proximityApproximate: boolean;
  xm: ReturnType<typeof shieldMutualReactance> | null;
  bonding: BondingMode;
  geometryNote: string | null;
  geometryApproximate: boolean;
  /** Ohm per foot at the shield temperature. Null when circulating and eddy loss are omitted. */
  shieldResistanceOhmPerFt: number | null;
}

/**
 * Shield loss for one conductor, plus the conductor loss it is measured against.
 * matrixYsc is the circulating fraction from a bond group when this cable is in one.
 *
 * The sheath-matrix helper and the heat equation do not group Rac or the shield
 * temperature the same way. Both expressions stay in this function so each caller
 * is bit-compatible with the pre-refactor engine.
 */
function shieldLoss(
  prep: Prepared,
  work: WorkConductor,
  matrixYsc: number | undefined,
  ignoreShield: boolean,
  order: "sheath-matrix" | "heat",
): ShieldLoss {
  const circuit = prep.circuits.get(work.src.circuitId)!;
  const conduit = prep.conduits.get(work.src.conduitId)!;
  const rdc = scaleResistance(work.rdc20OhmPerFt, work.alpha, 20, work.tempC);
  // Losses inside the cable rise in magnetic conduit. Exactly 1 elsewhere.
  const inPipe = conduit.src.magnetic ? (prep.iec ? IEC_STEEL_CABLE_LOSS_FACTOR : MAGNETIC_CONDUIT_CABLE_LOSS_FACTOR) : 1;
  const layer = prep.iec ? iecLayer : cylindricalResistance;
  const proximity = prep.iec && hasTwoPhases(setMates(prep, work, circuit)) ? iecProximityOfTwo : proximityFactor;
  if (order === "sheath-matrix") {
    // Bit-compatibility: (1 + Ycs + Ycp) and I*I*Rac*Ri, as the old sheath helper wrote them.
    const ri = (conduit.touching?.insulation ?? 1) * layer(work.insRho, work.insOuterIn, work.diameterIn);
    const ycs = inPipe * skinFactor(rdc / M_PER_FT, work.src.ks, prep.frequency);
    const spacing = proximitySpacing(prep, work, circuit);
    const ycp = spacing.spacingIn > 0
      ? inPipe * proximity(rdc / M_PER_FT, work.src.kp, prep.frequency, work.diameterIn * M_PER_IN, spacing.spacingIn * M_PER_IN)
      : 0;
    const rac = rdc * (1 + ycs + ycp);
    const shieldC = work.tempC - work.currentA * work.currentA * rac * ri - 0.5 * dielectricOf(work, circuit) * ri;
    const shield = work.src.shield;
    const rs = shield == null ? null : scaleResistance(shield.rdc20OhmPerM * M_PER_FT, shield.alphaPerC, 20, shieldC);
    return {
      rdcOhmPerFt: rdc,
      racOhmPerFt: rac,
      ycs,
      ycp,
      yc: ycs + ycp,
      ysc: 0,
      yscClosed: 0,
      b8Geometry: circuit.src.arrangement,
      geometricFactorG: 0,
      yse: 0,
      ys: 0,
      ri,
      rj: 0,
      wCond: 0,
      wShield: 0,
      shieldC,
      proximityApproximate: spacing.approximate,
      xm: null,
      bonding: circuit.src.bonding,
      geometryNote: spacing.note,
      geometryApproximate: spacing.approximate,
      shieldResistanceOhmPerFt: rs,
    };
  }
  // Bit-compatibility: Yc = Ycs + Ycp, then (I*I*Rac)*Ri, as the old heat equation wrote them.
  const rdcM = rdc / M_PER_FT;
  const ycs = inPipe * skinFactor(rdcM, work.src.ks, prep.frequency);
  const spacing = proximitySpacing(prep, work, circuit);
  const ycp = spacing.spacingIn > 0
    ? inPipe * proximity(rdcM, work.src.kp, prep.frequency, work.diameterIn * M_PER_IN, spacing.spacingIn * M_PER_IN)
    : 0;
  const yc = ycs + ycp;
  const rac = rdc * (1 + yc);
  const threeC = isMulticore(circuit.src);
  const geometricFactorG = work.insOuterIn > work.diameterIn ? Math.log10(work.insOuterIn / work.diameterIn) : 0;
  const ri = (conduit.touching?.insulation ?? 1) * layer(work.insRho, work.insOuterIn, work.diameterIn);
  const rj = threeC ? 0 : (conduit.touching?.jacket ?? 1) * layer(work.jacketRho, work.jacketOuterIn, work.jacketInnerIn);
  const wCond = work.currentA * work.currentA * rac;
  const shieldC = work.tempC - wCond * ri - 0.5 * dielectricOf(work, circuit) * ri;
  let ysc = 0;
  let yscClosed = 0;
  let b8Geometry = circuit.src.arrangement;
  let yse = 0;
  let xm: ReturnType<typeof shieldMutualReactance> | null = null;
  let geometryApproximate = spacing.approximate;
  let geometryNote: string | null = spacing.note;
  let shieldResistanceOhmPerFt: number | null = null;
  const bonding = circuit.src.bonding;
  if (!ignoreShield && work.src.shield && bonding !== "none") {
    const shield = work.src.shield;
    const rs = scaleResistance(shield.rdc20OhmPerM * M_PER_FT, shield.alphaPerC, 20, shieldC);
    shieldResistanceOhmPerFt = rs;
    const xmGeom = xmGeometry(prep, work, circuit);
    xm = shieldMutualReactance({
      geometry: xmGeom.geometry,
      spacingIn: xmGeom.spacingIn,
      shieldMeanDiameterIn: shield.meanDiameterM * IN_PER_M,
      conduitInsideDiameterIn: conduit.idIn,
      frequencyHz: prep.frequency,
    });
    geometryApproximate = geometryApproximate || xmGeom.approximate || xm.fellBack;
    b8Geometry = xmGeom.geometry;
    geometryNote = [geometryNote, xmGeom.note, xm.note].filter(Boolean).join(" ") || null;
    const yscSolid = inPipe * circulatingLossFraction(ohmPerFtToMicroOhmPerFt(rs), ohmPerFtToMicroOhmPerFt(rdc), xm.microOhmPerFt);
    yscClosed = bonding === "cross-bonded" ? (circuit.src.minorSectionImbalance ?? 0) * yscSolid : bonding === "both-ends" ? yscSolid : 0;
    // The source gives this against the loss with skin and proximity, and Ysc is against I²Rdc.
    if (prep.iec && bonding === "cross-bonded" && circuit.src.minorSectionImbalance == null) yscClosed = (conduit.directBuried ? IEC_CROSS_BOND_LOSS_BURIED : IEC_CROSS_BOND_LOSS) * (1 + yc);
    if (matrixYsc !== undefined) {
      ysc = inPipe * matrixYsc;
      geometryNote = [geometryNote, "Circulating loss uses the phase-label mutual-reactance matrix."].filter(Boolean).join(" ");
    } else ysc = yscClosed;
    const eddy = {
      shieldResistanceOhmPerM: rs / M_PER_FT,
      conductorRdcOhmPerM: rdcM,
      shieldMeanDiameterM: shield.meanDiameterM,
      spacingM: xmGeom.spacingIn * M_PER_IN,
      frequencyHz: prep.frequency,
    };
    if (!prep.iec) yse = inPipe * eddyLossFraction({ ...eddy, ...(bonding === "both-ends" ? { closedShieldReactanceOhmPerM: xm.ohmPerM } : {}) });
    else if (bonding !== "both-ends" && shield.form !== "wires") yse = inPipe * iecEddy({ ...eddy, place: eddyPlace(prep, work, circuit, xmGeom.geometry) });
  }
  const yNeutral = wireNeutralFraction(prep, work, circuit, shieldC, rdc);
  const ys = ysc + yse + yNeutral;
  const wShield = work.currentA * work.currentA * rdc * ys;
  return {
    rdcOhmPerFt: rdc,
    racOhmPerFt: rac,
    ycs,
    ycp,
    yc,
    ysc,
    yscClosed,
    b8Geometry,
    geometricFactorG,
    yse,
    ys,
    ri,
    rj,
    wCond,
    wShield,
    shieldC,
    proximityApproximate: spacing.approximate,
    xm,
    bonding,
    geometryNote,
    geometryApproximate,
    shieldResistanceOhmPerFt,
  };
}

/** Angle of one phase current. The two lines of a line-to-line circuit carry opposite currents. */
function currentAngleDeg(prep: Prepared, work: WorkConductor, circuit: WorkCircuit): number {
  if (work.angleDeg != null) return work.angleDeg;
  const labels = [...new Set(circuit.phaseIds.map((id) => prep.conductors.get(id)!.src.phase))];
  return labels.length === 2 ? 180 * labels.indexOf(work.src.phase) : phaseAngleDeg(work.src.phase);
}

/** The place of a cable for the shield matrix, with the center of its duct. */
function shieldPlace(prep: Prepared, work: WorkConductor): CablePlace {
  const conduit = prep.conduits.get(work.src.conduitId)!;
  return { ...laidCenter(prep, work), duct: { id: conduit.src.id, xIn: conduit.xIn, yIn: conduit.depthIn } };
}

/** The neutral cables of a line-to-neutral circuit, which bring its current back. */
function returnCurrents(prep: Prepared, circuit: WorkCircuit): ReturnCurrent[] {
  const line = prep.conductors.get(circuit.phaseIds[0] ?? "");
  if (!circuit.src.singlePhase || !line) return [];
  return prep.order.map((id) => prep.conductors.get(id)!)
    .filter((work) => work.src.kind === "neutral" && work.src.circuitId === circuit.src.id && work.currentA > 0)
    .map((work) => ({ ...shieldPlace(prep, work), currentA: work.currentA, phaseDeg: phaseAngleDeg(line.src.phase) + 180 }));
}

function sheathInput(prep: Prepared, work: WorkConductor): SheathCableInput | null {
  const shield = work.src.shield;
  if (!shield || work.src.kind !== "phase") return null;
  const circuit = prep.circuits.get(work.src.circuitId)!;
  if (circuit.src.bonding !== "both-ends" && circuit.src.bonding !== "cross-bonded") return null;
  const loss = shieldLoss(prep, work, undefined, false, "sheath-matrix");
  const rs = loss.shieldResistanceOhmPerFt;
  if (rs == null) return null;
  return {
    id: work.src.id,
    ...shieldPlace(prep, work),
    currentA: work.currentA,
    // The return in a concentric neutral cancels the line current for everything outside it.
    ...(circuit.src.singlePhase && shield.form === "wires" ? { outsideA: work.currentA * Math.max(0, 1 - circuit.neutralFraction) } : {}),
    phaseDeg: currentAngleDeg(prep, work, circuit),
    shieldResistanceMicroOhmPerFt: rs * 1e6,
    shieldMeanDiameterIn: shield.meanDiameterM * IN_PER_M,
    conductorRdcMicroOhmPerFt: loss.rdcOhmPerFt * 1e6,
  };
}

function circulatingFromMatrix(prep: Prepared, ignoreShield: boolean): Map<string, number> {
  const out = new Map<string, number>();
  if (ignoreShield) return out;
  const both: SheathCableInput[] = [];
  const cross = new Map<string, SheathCableInput[]>();
  const returning = [...prep.circuits.values()].filter((circuit) => circuit.src.singlePhase && circuit.neutralFraction > 0 && circuit.src.bonding === "both-ends");
  const returns = returning.flatMap((circuit) => returnCurrents(prep, circuit));
  for (const id of prep.order) {
    const work = prep.conductors.get(id)!;
    const input = sheathInput(prep, work);
    if (!input) continue;
    const bonding = prep.circuits.get(work.src.circuitId)!.src.bonding;
    if (bonding === "both-ends") both.push(input);
    else if (bonding === "cross-bonded") {
      const list = cross.get(work.src.circuitId) ?? [];
      list.push(input);
      cross.set(work.src.circuitId, list);
    }
  }
  // One cable alone keeps the closed form of a triangle, unless its return current is known.
  if (both.length >= 2 || returning.length > 0) {
    for (const row of solveSheathCurrents(both, prep.frequency, returns)) out.set(row.id, row.ysc);
  }
  for (const [circuitId, group] of cross) {
    const imbalance = prep.circuits.get(circuitId)?.src.minorSectionImbalance ?? 0;
    if (group.length >= 2 && imbalance > 0) {
      for (const row of solveSheathCurrents(group, prep.frequency)) out.set(row.id, imbalance * row.ysc);
    }
  }
  return out;
}

/** Parallel cables in more than one conduit. In one conduit their places are not known, so they stay equal. */
export function setsInSeveralDucts(prep: Prepared, circuit: WorkCircuit): boolean {
  if ((circuit.src.sets ?? 1) < 2 || circuit.src.singlePhase || isMulticore(circuit.src)) return false;
  return new Set(circuit.phaseIds.map((id) => prep.conductors.get(id)!.src.conduitId)).size > 1;
}

export interface Split {
  split: number;
  angleDeg: number | null;
}

/** Under this the current of a circuit is too small to measure a split against. */
const SPLIT_FLOOR_A = 1;

/**
 * The split of every parallel cable at the present currents and temperatures, with the
 * other circuits of the bank counted. Distances follow sheath.ts: duct centers between
 * ducts. Cables of one duct turn about one another, so each pair there has the mean
 * distance of them all, and two of one phase in a duct share equally. The cables of a
 * circuit take their mean resistance: a warmer one would take a little less than this.
 */
export function parallelSplits(prep: Prepared): Map<string, Split> {
  const out = new Map<string, Split>();
  const uneven = [...prep.circuits.values()].filter((circuit) => setsInSeveralDucts(prep, circuit));
  if (uneven.length === 0) return out;
  const works = prep.order.map((id) => prep.conductors.get(id)!).filter((work) => work.src.kind === "phase");
  const places = new Map(works.map((work) => [work.src.id, laidCenter(prep, work)]));
  const ducts = new Map<string, string[]>();
  for (const work of works) ducts.set(work.src.conduitId, [...(ducts.get(work.src.conduitId) ?? []), work.src.id]);
  const inside = new Map([...ducts].map(([duct, ids]) => {
    const distances = ids.flatMap((id, i) => ids.slice(i + 1).map((other) => {
      const [from, to] = [places.get(id)!, places.get(other)!];
      return Math.max(0.01, Math.hypot(from.xIn - to.xIn, from.yIn - to.yIn));
    }));
    return [duct, distances.length > 0 ? geometricMean(distances) : 0.01] as const;
  }));
  const distance = (a: ParallelCable, b: ParallelCable): number => {
    if (a.ductId === b.ductId) return inside.get(a.ductId)!;
    const [from, to] = [prep.conduits.get(a.ductId)!, prep.conduits.get(b.ductId)!];
    return Math.hypot(from.xIn - to.xIn, from.depthIn - to.depthIn);
  };
  const mean = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / values.length;
  const resistance = new Map([...prep.circuits.values()].filter((circuit) => circuit.phaseIds.length > 0).map((circuit) => {
    const losses = circuit.phaseIds.map((id) => shieldLoss(prep, prep.conductors.get(id)!, undefined, false, "sheath-matrix"));
    return [circuit.src.id, { conductor: mean(losses.map((loss) => loss.racOhmPerFt)) * 1e6, shield: mean(losses.map((loss) => loss.shieldResistanceOhmPerFt ?? 0)) * 1e6 }] as const;
  }));
  const solve = (only: WorkCircuit | null): void => {
    const cables = works.filter((work) => !only || work.src.circuitId === only.src.id).map((work): ParallelCable => {
      const circuit = prep.circuits.get(work.src.circuitId)!;
      const ohms = resistance.get(circuit.src.id)!;
      const each = only ? 100 : work.currentA / work.split;
      const shared = setsInSeveralDucts(prep, circuit);
      const mates = circuit.phaseIds.filter((id) => prep.conductors.get(id)!.src.phase === work.src.phase).length;
      // A concentric neutral brings its part of a single-phase current back in the same cable.
      const outside = circuit.src.singlePhase && work.src.shield?.form === "wires" ? Math.max(0, 1 - circuit.neutralFraction) : 1;
      return {
        id: work.src.id,
        group: shared ? `${circuit.src.id} ${work.src.phase}` : null,
        ductId: work.src.conduitId,
        currentA: shared ? each * mates : each * outside,
        phaseDeg: currentAngleDeg(prep, { ...work, angleDeg: null }, circuit),
        resistanceMicroOhmPerFt: ohms.conductor,
        conductorDiameterIn: work.diameterIn,
        ...(circuit.src.bonding === "both-ends" && work.src.shield && ohms.shield > 0
          ? { shield: { resistanceMicroOhmPerFt: ohms.shield, meanDiameterIn: work.src.shield.meanDiameterM * IN_PER_M } }
          : {}),
      };
    });
    if (!only) {
      for (const circuit of prep.circuits.values()) {
        returnCurrents(prep, circuit).forEach((back, i) => cables.push({
          id: `${circuit.src.id} return ${i}`, group: null, ductId: back.duct!.id, currentA: back.currentA, phaseDeg: back.phaseDeg, resistanceMicroOhmPerFt: 0, conductorDiameterIn: 0,
        }));
      }
    }
    for (const [id, current] of solveParallelCurrents(cables, distance, prep.frequency)) {
      const work = prep.conductors.get(id)!;
      const each = only ? 100 : work.currentA / work.split;
      if (!(each >= SPLIT_FLOOR_A)) continue;
      const split = current.currentA / each;
      const phaseDeg = currentAngleDeg(prep, { ...work, angleDeg: null }, prep.circuits.get(work.src.circuitId)!);
      const turn = Math.abs(current.phaseDeg - phaseDeg);
      // Rounding is not a split.
      out.set(id, Math.abs(split - 1) < 1e-9 && turn < 1e-7 ? { split: 1, angleDeg: null } : { split, angleDeg: current.phaseDeg });
    }
  };
  solve(null);
  // A circuit with no current to speak of takes the split it has alone.
  for (const circuit of uneven) if (!out.has(circuit.phaseIds[0]!)) solve(circuit);
  return out;
}

/** Sets the split of each parallel cable and keeps the current of its circuit. */
export function applySplits(prep: Prepared, splits: Map<string, Split>): void {
  for (const [id, { split, angleDeg }] of splits) {
    const work = prep.conductors.get(id)!;
    work.currentA = (work.currentA / work.split) * split;
    work.split = split;
    work.angleDeg = angleDeg;
  }
}

/** Dielectric loss of one conductor, W/ft. Only the phases have voltage to ground. */
function dielectricOf(work: WorkConductor, circuit: WorkCircuit): number {
  return work.src.kind === "phase" ? circuit.dielectricWPerFt : 0;
}

export function evaluate(prep: Prepared, ignoreShield: boolean): Map<string, Snapshot> {
  syncNeutralCurrents(prep);
  const matrixYsc = circulatingFromMatrix(prep, ignoreShield);
  const out = new Map<string, Snapshot>();
  for (const id of prep.order) {
    const work = prep.conductors.get(id)!;
    const circuit = prep.circuits.get(work.src.circuitId)!;
    const conduit = prep.conduits.get(work.src.conduitId)!;
    const loss = shieldLoss(prep, work, matrixYsc.has(id) ? matrixYsc.get(id) : undefined, ignoreShield, "heat");
    const yp = pipeLossYp(prep, conduit, circuit, loss.rdcOhmPerFt);
    const wPipe = work.currentA * work.currentA * loss.rdcOhmPerFt * yp;
    const wDielectric = dielectricOf(work, circuit);
    out.set(id, {
      rdcOhmPerFt: loss.rdcOhmPerFt,
      racOhmPerFt: loss.racOhmPerFt,
      ycs: loss.ycs,
      ycp: loss.ycp,
      yc: loss.yc,
      ysc: loss.ysc,
      yscClosed: loss.yscClosed,
      b8Geometry: loss.b8Geometry,
      geometricFactorG: loss.geometricFactorG,
      yse: loss.yse,
      ys: loss.ys,
      yp,
      ri: loss.ri,
      rj: loss.rj,
      wCond: loss.wCond,
      wShield: loss.wShield,
      wPipe,
      wDielectric,
      shieldC: loss.shieldC,
      surfaceC: work.tempC - loss.wCond * loss.ri - (loss.wCond + loss.wShield) * loss.rj - wDielectric * (0.5 * loss.ri + loss.rj),
      proximityApproximate: loss.proximityApproximate,
      xm: loss.xm,
      bonding: loss.bonding,
      geometryNote: loss.geometryNote,
      geometryApproximate: loss.geometryApproximate,
    });
  }
  applyOuterCableSurface(prep, out);
  return out;
}

/**
 * The per-core jacket is not the outside of a multiconductor cable. The air-gap mean
 * uses the overall surface: core surface minus the cable's total loss times
 * the filler and overall-jacket resistances.
 */
function applyOuterCableSurface(prep: Prepared, snap: Map<string, Snapshot>): void {
  for (const conduit of prep.conduits.values()) {
    const beyond = conduit.rFillerPerTotal + conduit.rJacketPerTotal;
    if (!(beyond > 0)) continue;
    let totalWPerFt = 0;
    const ids: string[] = [];
    const heats = new Map<string, number>();
    for (const id of conduit.heatIds) {
      const row = snap.get(id);
      if (!row) continue;
      totalWPerFt += row.wCond + row.wShield + row.wDielectric;
      ids.push(id);
      heats.set(id, row.wCond + row.wShield + row.wDielectric);
    }
    const drop = totalWPerFt * beyond;
    for (const id of ids) {
      const row = snap.get(id)!;
      row.surfaceC -= drop;
      if (conduit.cores.has(id)) for (const from of ids) row.surfaceC -= coreExcess(conduit, id, from) * heats.get(from)!;
    }
  }
}
