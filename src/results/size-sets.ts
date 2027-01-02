// SPDX-License-Identifier: GPL-3.0-only
/**
 * How many parallel sets a circuit needs for its feeder amps, by running the
 * bank with more sets, each in a conduit of its own. It only uses conduits that
 * are in the bank, and it works on a copy, so the project does not change.
 */

import { isRaw } from "../schema/raw.ts";
import { readNumber } from "../schema/parse.ts";
import { isMulticore } from "../schema/cores.ts";
import { createSession, executeCommand, type CommandRequest } from "../commands/dispatch.ts";
import type { BankSolveReport } from "../engine/solve.ts";
import type { NormalizedBank } from "../engine/types.ts";
import { rawBanks, rawList, type Raw } from "../schema/layout.ts";
import { oneSetEach, setCountOf, isSplit, spreadConduits } from "../schema/split.ts";

export interface SizedSets {
  sets: number;
  totalA: number;
  conduitIds: string[];
  /** Makes the change in the project. */
  commands: CommandRequest[];
}

export type SolveBank = (bank: NormalizedBank, sets: number) => Promise<BankSolveReport | null>;

/** Sets can be found for a 1/C circuit that is in one conduit or has a conduit for each set. */
export function canSizeSets(circuit: Raw): boolean {
  return !isMulticore(circuit) && (oneSetEach(circuit) || !isSplit(circuit));
}

/** The number of sets, or a sentence saying why there is none. */
export async function sizeSets(project: unknown, bankId: string, circuitId: string, solve: SolveBank, live: () => boolean = () => true): Promise<SizedSets | string> {
  const bank = rawBanks(project).find((item) => item.id === bankId)?.bank;
  const circuit = rawList(bank?.circuits).find((item) => item.id === circuitId);
  if (!bank || !circuit) return `There is no circuit ${circuitId}.`;
  const start = setCountOf(circuit);
  const free = (sets: number) => spreadConduits({ ...circuit, sets }, rawList(bank.conduits), rawList(bank.circuits));
  const most = free(1000).length;

  // Entered neutral amps are for each set, so the same total is shared by more of them.
  const neutral = isRaw(circuit.neutral) ? circuit.neutral : null;
  const neutralA = neutral ? readNumber(neutral.currentA) : null;
  const neutralFor = (sets: number) => (neutralA == null ? {} : { neutral: { ...neutral, currentA: Number(((neutralA * start) / sets).toPrecision(6)) } });

  const attempt = async (sets: number): Promise<{ ok: boolean; totalA: number; required: number; commands: CommandRequest[] } | string> => {
    const conduitIds = free(sets);
    const commands = [
      // In mode C the load is what the sets share, so an entered current must not stand in its way.
      { command: "circuit.update", bankId, id: circuitId, circuit: { sets, ...(bank.solveMode === "C" ? { currentA: "" } : {}), ...neutralFor(sets) } },
      ...(oneSetEach(circuit) || sets === 1 ? [] : [{ command: "circuit.spread", bankId, id: circuitId, conduitIds }]),
    ] as CommandRequest[];
    const session = createSession();
    executeCommand(session, { command: "project.open", project: structuredClone(project) });
    const edited = executeCommand(session, { command: "batch", commands });
    if (edited.errors.length > 0 && !edited.changes) return edited.errors[0]!.message;
    const ready = executeCommand(session, { command: "calc.run", bankId, dryRun: true });
    if (!ready.ok || !ready.bank) return ready.errors[0]?.message ?? "The bank cannot be run.";
    const report = await solve(ready.bank, sets);
    const normal = report?.normal;
    const mine = normal?.circuits.find((item) => item.id === circuitId);
    const required = ready.bank.circuits.find((item) => item.id === circuitId)?.requiredA ?? 0;
    if (!normal?.final || mine?.currentA == null) return { ok: false, totalA: 0, required, commands };
    const totalA = mine.currentA * sets;
    return { ok: totalA >= required - 0.05 && !normal.circuits.some((item) => item.overLimit), totalA, required, commands };
  };

  const spare = `Add conduits in the Geometry step, or use a larger cable.`;
  if (most <= start) return `There is no empty conduit for another set. ${spare}`;
  // The most sets first: when they are not enough, no smaller number is.
  const all = await attempt(most);
  if (!live()) return "";
  if (typeof all === "string") return all;
  if (!all.ok) return `Even ${most} sets, one in every conduit that is free, are not enough${bank.solveMode !== "C" && all.totalA > 0 ? `: they carry ${all.totalA.toFixed(1)} A` : ""}. ${spare}`;
  for (let sets = start + 1; sets < most; sets++) {
    const next = await attempt(sets);
    if (!live()) return "";
    if (typeof next === "string") return next;
    if (next.ok) return { sets, totalA: next.totalA, conduitIds: free(sets), commands: next.commands };
  }
  return { sets: most, totalA: all.totalA, conduitIds: free(most), commands: all.commands };
}
