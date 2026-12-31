// SPDX-License-Identifier: GPL-3.0-only
/** Parallel sets below the smallest size the NEC allows [N30]. */
import { describe, expect, it } from "vitest";
import "../src/commands/register-cables.ts";
import { createSession, executeCommand, type CommandRequest, type Session } from "../src/commands/dispatch.ts";
import { builtinCables } from "../src/library/builtin.ts";
import { kcmilOf, parallelSizeWarnings } from "../src/library/parallel-size.ts";
import { rawBanks, rawList, type Raw } from "../src/schema/layout.ts";

function must(session: Session, request: unknown) {
  const done = executeCommand(session, request as CommandRequest);
  if (done.errors.length && !done.changes) throw new Error(done.errors[0]!.message);
  return done;
}
const rowId = (size: string) => builtinCables.find((row) => row.family === "L1" && row.cores === 1 && row.cond_material === "Cu" && row.cond_size === size)!.id;
function bank(size: string, circuit: Raw = {}): Session {
  const session = createSession();
  must(session, { command: "project.create", project: { name: "P", units: "us" } });
  must(session, { command: "bank.create", name: "B", envelope: { width: "24", height: "19", topDepth: "36" } });
  must(session, { command: "soil.set", soil: { earthRho: "90", concreteRho: "55", ambientEarthC: "20" } });
  must(session, { command: "geometry.set", array: { rows: 1, columns: 2, typeId: "sch40-pvc-4", spacer: { vendor: "ABB/Carlon", separation: 3 }, fitEnvelope: true } });
  must(session, { command: "circuit.add", conduitId: "D1", cableRow: { id: rowId(size), insulationRho: "450", jacketRho: "650" }, circuit: { sets: 2, ...circuit } });
  return session;
}
const warned = (session: Session) => {
  const done = executeCommand(session, { command: "calc.run", bankId: "B" } as CommandRequest);
  expect(done.ok, JSON.stringify(done.errors)).toBe(true);
  return done.warnings.filter((issue) => issue.code === "PARALLEL_SIZE").map((issue) => issue.message);
};

describe("parallel sets", () => {
  it("warn below 1/0 AWG and still run", () => {
    const session = bank("1 AWG");
    expect(warned(session)).toEqual([expect.stringMatching(/^Circuit C1: its 2 parallel sets are 1 AWG, smaller than 1\/0 AWG\..*\[N30\]/)]);
    const html = executeCommand(session, { command: "report.export" } as CommandRequest).report!.html;
    expect(html).toContain("its 2 parallel sets are 1 AWG");
    expect(html).toContain("310.10(G)");
    must(session, { command: "circuit.update", id: "C1", circuit: { sets: 1 } });
    expect(warned(session)).toEqual([]);
  });

  it("do not warn at 1/0 AWG and above, or for their grounds", () => {
    expect(warned(bank("1/0 AWG", { grounds: [{ count: 1, size: "6 AWG", material: "Cu", bare: true }] }))).toEqual([]);
    expect(warned(bank("500 kcmil"))).toEqual([]);
  });

  it("judge every built-in cable the same by its size and by its resistance", () => {
    const wrong = [];
    for (const row of builtinCables.filter((item) => item.cores === 1 && item.cond_size && typeof item.rdc_25C_ohm_kft === "number")) {
      const small = kcmilOf(row.cond_size!)! < 105;
      const cable = { material: row.cond_material === "Al" ? "Al" : "Cu", rdc20: `${row.rdc_25C_ohm_kft! * 1000 * 0.98} uOhm/ft` };
      const by = (extra: Raw) => parallelSizeWarnings({ id: "C", sets: 2, cable: { ...cable, ...extra } }, "us", () => row).length > 0;
      if (by({ libraryId: row.id }) !== small || by({}) !== small) wrong.push(row.id);
    }
    expect(wrong).toEqual([]);
  });

  it("read an entered size, and check the neutral", () => {
    const big = { sizeKcmil: 250 };
    const of = (circuit: Raw) => parallelSizeWarnings({ id: "C", sets: 3, cable: big, ...circuit }, "us").map((issue) => issue.message);
    expect(of({})).toEqual([]);
    expect(of({ cable: { sizeKcmil: 66.36 } })[0]).toContain("66.36 kcmil");
    expect(of({ cable: { sizeKcmil: 105.6 } })).toEqual([]);
    expect(of({ neutral: { size: "2 AWG" } })[0]).toContain("its 3 parallel neutrals are 2 AWG");
    expect(of({ neutral: { cable: { sizeKcmil: 83.69 } } })).toHaveLength(1);
    expect(of({ neutral: { size: "1/0 AWG" } })).toEqual([]);
    expect(rawList(rawBanks(bank("1 AWG").document!.raw)[0]!.bank.circuits)).toHaveLength(1);
  });
});
