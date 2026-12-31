// SPDX-License-Identifier: GPL-3.0-only
/** What the conduits hold, for the size help. */
import { nominalWidestIn } from "../commands/register-cables.ts";
import { M_PER_IN } from "../engine/units.ts";
import { isRaw, type LayoutConduit, type Raw } from "../schema/layout.ts";

/** Conduits of one type with the same cables. */
export interface SizePlan {
  conduits: LayoutConduit[];
  /** Diameters of the cables in each conduit, metres. Null when one is not known. */
  diametersM: number[] | null;
  /** The same with each nominal cable as wide as the widest it stands for. */
  widestM: number[] | null;
}

/** The conduit with each nominal cable as wide as the widest it stands for. */
export function widened(conduit: LayoutConduit, circuits: readonly Raw[]): LayoutConduit {
  const phase = (id: string | null) => conduit.cables.find((item) => item.circuitId === id && (item.kind === "phase" || item.kind === "multiconductor"))?.diameterM;
  return {
    ...conduit,
    cables: conduit.cables.map((item) => {
      const cable = item.circuitId == null ? null : circuits.find((circuit) => circuit.id === item.circuitId)?.cable;
      const widest = isRaw(cable) && cable.nominal === true ? nominalWidestIn.get(String(cable.libraryId)) : null;
      // A ground, or a neutral of its own size, is not the nominal cable.
      return widest != null && item.kind !== "ground" && item.diameterM === phase(item.circuitId) ? { ...item, diameterM: Math.max(item.diameterM, widest * M_PER_IN) } : item;
    }),
  };
}

export function planOf(conduit: LayoutConduit, circuits: readonly Raw[]): SizePlan {
  const held = (item: LayoutConduit) => (item.uncounted > 0 ? null : item.cables.map((cable) => cable.diameterM));
  return { conduits: [conduit], diametersM: held(conduit), widestM: held(widened(conduit, circuits)) };
}

/** Puts together the conduits that would get the same help. */
export function groupPlans(plans: readonly SizePlan[]): SizePlan[] {
  const out = new Map<string, SizePlan>();
  for (const plan of plans) {
    const key = JSON.stringify([plan.conduits[0]!.typeId, plan.conduits[0]!.buried === true, plan.diametersM, plan.widestM]);
    const known = out.get(key);
    out.set(key, known ? { ...known, conduits: [...known.conduits, ...plan.conduits] } : plan);
  }
  return [...out.values()];
}
