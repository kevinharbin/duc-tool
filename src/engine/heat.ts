// SPDX-License-Identifier: GPL-3.0-only
/**
 * Thermal field of one solve state: gap, duct, earth, and mutual heating.
 */

import type { Snapshot } from "./losses.ts";
import type { Prepared } from "./prepare.ts";
import type { MutualContribution } from "./report.ts";
import {
  ductWallPerTotalWatt,
  earthResistancePerTotalWatt,
  gapResistancePerTotalWatt,
  mutualResistancePerTotalWatt,
  steelDuctWallPerTotalWatt,
} from "./thermal.ts";
import { M_PER_FT } from "./units.ts";

export interface ThermalField {
  rgap: number;
  rduct: number;
  rearth: number;
  gapCapped: boolean;
  /** Circumscribing diameter used in the air-gap formula, inches. */
  equivalentDiameterIn: number;
  qGap: number;
  qEarth: number;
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
    const rduct = bare || !(conduit.wallIn > 0)
      ? 0
      : conduit.src.magnetic
        ? steelDuctWallPerTotalWatt(conduit.wallRho, conduit.odIn, conduit.idIn)
        : ductWallPerTotalWatt(conduit.wallRho, conduit.wallIn, conduit.odIn);
    let qDielectric = 0;
    for (const hid of heats) qDielectric += snap.get(hid)?.wDielectric ?? 0;
    qGap += qDielectric;
    const de = conduit.effectiveDiameterIn != null && conduit.effectiveDiameterIn > 0
      ? conduit.effectiveDiameterIn
      : conduit.odIn;
    const rearth = earthResistancePerTotalWatt({
      rhoConcreteCcmPerW: prep.rhoConcrete,
      rhoEarthCcmPerW: prep.rhoEarth,
      mu: conduit.mu,
      depthIn: conduit.depthIn,
      outerDiameterIn: de,
      gb: prep.gb ?? 0,
      dxIn: prep.dxIn,
      hasConcrete: prep.hasConcrete && prep.gb != null,
    });
    fields.set(id, {
      rgap: conduit.odIn > 0 ? gap.resistance : 0,
      rduct,
      rearth,
      gapCapped: gap.capped,
      equivalentDiameterIn: gap.circumscribingIn,
      qGap,
      qEarth: qGap + qPipe,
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

/** Every conduit of a duct bank is inside its one envelope. */
function envelopeOf(prep: Prepared): { rhoCcmPerW: number; gb: number } | null {
  return prep.hasConcrete && prep.gb != null ? { rhoCcmPerW: prep.rhoConcrete, gb: prep.gb } : null;
}

/** Mutual resistance from one conduit to another. Positions and loss factors do not change during a solve. */
const mutualCache = new WeakMap<Prepared, Map<string, Map<string, number>>>();

function mutualTable(prep: Prepared): Map<string, Map<string, number>> {
  let table = mutualCache.get(prep);
  if (!table) {
    table = new Map(prep.conduitOrder.map((from) => [from, new Map(prep.conduitOrder.map((to) => [to, mutualBetween(prep, from, to)]))]));
    mutualCache.set(prep, table);
  }
  return table;
}

/** `parts` lists each source. The loop needs the totals only. */
export function mutualRise(prep: Prepared, fields: Map<string, ThermalField>, withParts = true): Map<string, MutualRise> {
  const table = mutualTable(prep);
  const out = new Map<string, MutualRise>();
  for (const id of prep.conduitOrder) {
    let total = 0;
    const parts: MutualContribution[] = [];
    for (const otherId of prep.conduitOrder) {
      if (otherId === id) continue;
      const q = fields.get(otherId)?.qEarth ?? 0;
      if (q === 0) continue;
      const rm = table.get(otherId)!.get(id)!;
      const delta = q * rm;
      total += delta;
      if (withParts) parts.push({
        fromConduitId: otherId,
        deltaTC: delta,
        thermalOhmFoot: rm,
        kelvinMeterPerWatt: rm / (1 / M_PER_FT),
      });
    }
    out.set(id, { total, parts });
  }
  return out;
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
    + (othersGapW + othersPipeW + ownGap + snap.wPipe) * field.rearth;
}

export function mutualOhmFt(prep: Prepared, fromId: string, toId: string): number {
  return mutualTable(prep).get(fromId)?.get(toId) ?? 0;
}

function mutualBetween(prep: Prepared, fromId: string, toId: string): number {
  if (fromId === toId) return 0;
  const from = prep.conduits.get(fromId)!;
  const to = prep.conduits.get(toId)!;
  const spacing = Math.hypot(to.xIn - from.xIn, to.depthIn - from.depthIn);
  const image = Math.hypot(to.xIn - from.xIn, to.depthIn + from.depthIn);
  if (!(spacing > 0) || !(image > spacing)) return 0;
  return mutualResistancePerTotalWatt({
    rhoEarthCcmPerW: prep.rhoEarth,
    mu: from.mu,
    spacingIn: spacing,
    imageSpacingIn: image,
    dxIn: prep.dxIn,
    concrete: envelopeOf(prep),
  });
}
