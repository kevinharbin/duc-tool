// SPDX-License-Identifier: GPL-3.0-only
/**
 * Thermal field of one solve state: gap, duct, earth, and mutual heating.
 */

import { iecEarth, iecGap, iecLayer, iecMutual } from "./iec.ts";
import type { Snapshot } from "./losses.ts";
import type { Prepared, WorkConduit } from "./prepare.ts";
import type { MutualContribution } from "./report.ts";
import {
  ductWallPerTotalWatt,
  earthResistancePerTotalWatt,
  gapResistancePerTotalWatt,
  mutualResistancePerTotalWatt,
  steelDuctWallPerTotalWatt,
} from "./thermal.ts";
import { IN_PER_M, M_PER_FT } from "./units.ts";

export interface ThermalField {
  rgap: number;
  rduct: number;
  rearth: number;
  gapCapped: boolean;
  /** Circumscribing diameter used in the air-gap formula, inches. */
  equivalentDiameterIn: number;
  qGap: number;
  qEarth: number;
  /** The part of qEarth that is dielectric loss. It is steady, so it has a loss factor of 1 in the earth. */
  qDielectric: number;
  /** rearth at a loss factor of 1. */
  rearthSteady: number;
  /** 3/C filler and overall jacket, per total watt. */
  rFiller: number;
  rJacketLayer: number;
}

export function fieldOf(prep: Prepared, snap: Map<string, Snapshot>): Map<string, ThermalField> {
  const fields = new Map<string, ThermalField>();
  for (const [id, conduit] of prep.conduits) {
    const heats = conduit.heatIds.filter((hid) => prep.conductors.has(hid));
    let qGap = 0;
    let qPipe = 0;
    for (const hid of heats) {
      const s = snap.get(hid);
      if (!s) continue;
      qGap += s.wCond + s.wShield;
      qPipe += s.wPipe;
    }
    const bare = conduit.directBuried || !(conduit.odIn > 0);
    const gap = bare
      ? { resistance: 0, circumscribingIn: 0, capped: false }
      : gapResistancePerTotalWatt(conduit.gap, conduit.tmC, conduit.gapCableOdIn, conduit.gapCableCount);
    if (prep.iec && !bare) gap.resistance = iecGap(conduit.src.ductMedium, conduit.tmC, gap.circumscribingIn);
    const rduct = bare || !(conduit.wallIn > 0)
      ? 0
      : prep.iec
      ? (conduit.src.metallic || conduit.src.magnetic ? 0 : iecLayer(conduit.wallRho, conduit.odIn, conduit.idIn))
      : conduit.src.magnetic
        ? steelDuctWallPerTotalWatt(conduit.wallRho, conduit.odIn, conduit.idIn)
        : ductWallPerTotalWatt(conduit.wallRho, conduit.wallIn, conduit.odIn);
    let qDielectric = 0;
    for (const hid of heats) qDielectric += snap.get(hid)?.wDielectric ?? 0;
    qGap += qDielectric;
    const de = conduit.effectiveDiameterIn != null && conduit.effectiveDiameterIn > 0
      ? conduit.effectiveDiameterIn
      : conduit.odIn;
    // A place with no conduit and nothing in it has no surface and no heat.
    const empty = heats.length === 0 && !(de > 0);
    const gb = gbOf(prep, conduit, conduit);
    const earth = (mu: number) => empty ? 0 : (prep.iec ? iecEarth : earthResistancePerTotalWatt)({
      rhoConcreteCcmPerW: prep.rhoConcrete,
      rhoEarthCcmPerW: prep.rhoEarth,
      mu,
      depthIn: conduit.depthIn,
      outerDiameterIn: de,
      gb: gb ?? 0,
      dxIn: prep.dxIn,
      hasConcrete: conduit.inConcrete && gb != null,
    });
    const rearth = earth(conduit.mu);
    fields.set(id, {
      rgap: conduit.odIn > 0 ? gap.resistance : 0,
      rduct,
      rearth,
      gapCapped: gap.capped,
      equivalentDiameterIn: gap.circumscribingIn,
      qGap,
      qEarth: qGap + qPipe,
      qDielectric,
      rearthSteady: qDielectric > 0 ? earth(1) : rearth,
      rFiller: conduit.rFillerPerTotal,
      rJacketLayer: conduit.rJacketPerTotal,
    });
  }
  return fields;
}

export interface MutualRise {
  total: number;
  parts: MutualContribution[];
}

/** One Gb for the whole envelope, or its own for each pair where the shape is past that formula. */
function gbOf(prep: Prepared, from: WorkConduit, to: WorkConduit): number | null {
  return prep.gbBetween ? prep.gbBetween.get(from.src.id)?.get(to.src.id) ?? null : prep.gb;
}

/** The one envelope. A path uses it when both its ends are inside. */
function envelopeOf(prep: Prepared, from: WorkConduit, to: WorkConduit): { rhoCcmPerW: number; gb: number } | null {
  const gb = gbOf(prep, from, to);
  return prep.hasConcrete && from.inConcrete && to.inConcrete && gb != null ? { rhoCcmPerW: prep.rhoConcrete, gb } : null;
}

/** Mutual resistance from one conduit to another. Positions and loss factors do not change during a solve. */
type MutualTable = Map<string, Map<string, number>>;
const mutualCache = new WeakMap<Prepared, MutualTable>();
const steadyCache = new WeakMap<Prepared, MutualTable>();

/** `steady` is for heat that is there all day, at a loss factor of 1. */
function mutualTable(prep: Prepared, steady = false): MutualTable {
  const cache = steady ? steadyCache : mutualCache;
  let table = cache.get(prep);
  if (!table) {
    table = new Map(prep.conduitOrder.map((from) => [from, new Map(prep.conduitOrder.map((to) => [to, mutualBetween(prep, from, to, steady)]))]));
    cache.set(prep, table);
  }
  return table;
}

/** `parts` lists each source. The loop needs the totals only. */
export function mutualRise(prep: Prepared, fields: Map<string, ThermalField>, withParts = true): Map<string, MutualRise> {
  const table = mutualTable(prep);
  const out = new Map<string, MutualRise>();
  const sources = prep.heatSources.length > 0 ? sourceHeats(prep, fields) : null;
  for (const id of prep.conduitOrder) {
    let total = 0;
    const parts: MutualContribution[] = [];
    for (const otherId of prep.conduitOrder) {
      if (otherId === id) continue;
      const q = fields.get(otherId)?.qEarth ?? 0;
      if (q === 0) continue;
      const steady = fields.get(otherId)!.qDielectric;
      const varying = table.get(otherId)!.get(id)!;
      const delta = q * varying + (steady > 0 ? steady * (mutualTable(prep, true).get(otherId)!.get(id)! - varying) : 0);
      const rm = steady > 0 ? delta / q : varying;
      total += delta;
      if (withParts) parts.push({
        fromConduitId: otherId,
        deltaTC: delta,
        thermalOhmFoot: rm,
        kelvinMeterPerWatt: rm / (1 / M_PER_FT),
      });
    }
    prep.heatSources.forEach((source, i) => {
      const q = sources!.wPerFt[i]!;
      const rm = sources!.toConduit[i]!.get(id)!;
      total += q * rm;
      if (withParts) parts.push({ fromConduitId: source.id, deltaTC: q * rm, thermalOhmFoot: rm, kelvinMeterPerWatt: rm * M_PER_FT });
    });
    out.set(id, { total, parts });
  }
  return out;
}

/** Earth resistance between a line source and a point, thermal ohm-feet. */
function lineOhmFt(prep: Prepared, mu: number, a: { xIn: number; depthIn: number }, b: { xIn: number; depthIn: number }): number {
  return (prep.iec ? iecMutual : mutualResistancePerTotalWatt)({
    rhoEarthCcmPerW: prep.rhoEarth,
    mu,
    spacingIn: Math.hypot(a.xIn - b.xIn, a.depthIn - b.depthIn),
    imageSpacingIn: Math.hypot(a.xIn - b.xIn, a.depthIn + b.depthIn),
    dxIn: prep.dxIn,
  });
}

/** Heat of each outside source, W/ft, and its resistance to each conduit. */
export function sourceHeats(prep: Prepared, fields: Map<string, ThermalField>): { wPerFt: number[]; toConduit: Map<string, number>[] } {
  const at = prep.heatSources.map((source) => ({ xIn: source.xM * IN_PER_M, depthIn: source.depthM * IN_PER_M }));
  const wPerFt = prep.heatSources.map((source) => (source.wattsPerM ?? 0) * M_PER_FT);
  const wanted = prep.heatSources.map((source, i) => {
    if (source.surfaceC == null) return null;
    const rise = source.surfaceC - prep.ambient;
    const u = (2 * source.depthM) / source.diameterM;
    const fromCables = prep.conduitOrder.reduce((sum, id) => {
      const from = prep.conduits.get(id)!;
      const field = fields.get(id);
      const steady = field?.qDielectric ?? 0;
      return sum + ((field?.qEarth ?? 0) - steady) * lineOhmFt(prep, from.mu, from, at[i]!) + (steady > 0 ? steady * lineOhmFt(prep, 1, from, at[i]!) : 0);
    }, 0);
    return { ohmFt: prep.iec ? iecLayer(prep.rhoEarth, u + Math.sqrt(u * u - 1), 1) : 0.012 * prep.rhoEarth * Math.log10(u + Math.sqrt(u * u - 1)), riseC: rise - fromCables };
  });
  for (let pass = 0; pass < 30; pass++) {
    wanted.forEach((item, i) => {
      if (!item) return;
      const others = wPerFt.reduce((sum, q, j) => (j === i ? sum : sum + q * lineOhmFt(prep, 1, at[j]!, at[i]!)), 0);
      wPerFt[i] = Math.max(0, (item.riseC - others) / item.ohmFt);
    });
  }
  return { wPerFt, toConduit: at.map((spot) => new Map(prep.conduitOrder.map((id) => [id, lineOhmFt(prep, 1, spot, prep.conduits.get(id)!)]))) };
}

export function temperatureFrom(
  snap: Snapshot,
  field: ThermalField,
  mutual: number,
  ambient: number,
  othersGapW: number,
  othersPipeW: number,
): number {
  const ownElec = snap.wCond + snap.wShield;
  const ownGap = ownElec + snap.wDielectric;
  return ambient
    + mutual
    + snap.wCond * snap.ri
    + ownElec * snap.rj
    + snap.wDielectric * (0.5 * snap.ri + snap.rj)
    + (othersGapW + ownGap) * (field.rgap + field.rduct + field.rFiller + field.rJacketLayer)
    + (othersGapW + othersPipeW + ownGap + snap.wPipe) * field.rearth
    + field.qDielectric * (field.rearthSteady - field.rearth);
}

export function mutualOhmFt(prep: Prepared, fromId: string, toId: string, steady = false): number {
  return mutualTable(prep, steady).get(fromId)?.get(toId) ?? 0;
}

function mutualBetween(prep: Prepared, fromId: string, toId: string, steady: boolean): number {
  if (fromId === toId) return 0;
  const from = prep.conduits.get(fromId)!;
  const to = prep.conduits.get(toId)!;
  const spacing = Math.hypot(to.xIn - from.xIn, to.depthIn - from.depthIn);
  const image = Math.hypot(to.xIn - from.xIn, to.depthIn + from.depthIn);
  if (!(spacing > 0) || !(image > spacing)) return 0;
  return (prep.iec ? iecMutual : mutualResistancePerTotalWatt)({
    rhoEarthCcmPerW: prep.rhoEarth,
    mu: steady ? 1 : from.mu,
    spacingIn: spacing,
    imageSpacingIn: image,
    dxIn: prep.dxIn,
    concrete: envelopeOf(prep, from, to),
  });
}
