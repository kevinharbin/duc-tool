// SPDX-License-Identifier: GPL-3.0-only
/** The mm² cables and mm conduits, and the project setting that offers them. */
import { expect, it } from "vitest";
import "../src/commands/register-cables.ts";
import { createSession, executeCommand, type Session } from "../src/commands/dispatch.ts";
import { builtinCables } from "../src/library/builtin.ts";
import { CONDUIT_TYPES, sizeText } from "../src/library/conduits.ts";
import { kcmilOf, parallelSizeWarnings } from "../src/library/parallel-size.ts";
import { offeredConduitTypes } from "../src/library/project-library.ts";
import { familySet } from "../src/library/size-set.ts";
import { rowProblem } from "../src/library/to-cable.ts";
import { rawBanks } from "../src/schema/layout.ts";

const metric = builtinCables.filter((row) => familySet(row.family) === "metric");
const byId = (id: string) => builtinCables.find((row) => row.id === id)!;

function project(): Session & { send: (request: object) => ReturnType<typeof executeCommand> } {
  const session = createSession();
  const send = (request: object) => {
    const answer = executeCommand(session, request as never);
    expect(answer.ok || answer.changes != null, JSON.stringify(answer.errors)).toBe(true);
    return answer;
  };
  send({ command: "project.create", name: "T" });
  return Object.assign(session, { send });
}

function bank(cable: string, conduit = "n750-pvc-160") {
  const session = project();
  session.send({ command: "project.update", project: { sizes: "metric", units: "si" } });
  session.send({ command: "bank.create", name: "B", envelope: { width: "600 mm", height: "600 mm", topDepth: "800 mm" } });
  session.send({ command: "soil.set", soil: { earthRho: "0.9 K·m/W", concreteRho: "0.55 K·m/W", ambientEarthC: 20 } });
  session.send({ command: "conduit.add", conduit: { typeId: conduit, x: "300 mm", y: "300 mm" } });
  session.send({ command: "circuit.add", conduitId: "D1", cableRow: { id: cable, insulationRho: "350", jacketRho: "350", ...(cable.includes("XSE") || cable.includes("XSY") ? { shieldRdc20: "150 uOhm/ft" } : {}) } });
  return session;
}

it("the printed mm and ohm/km values come back from the stored ones", () => {
  const row = byId("PRY-N2XSY-8.7_15-1x240");
  expect(row.cond_od_in! * 25.4).toBeCloseTo(18.1, 3);
  expect(row.overall_od_in! * 25.4).toBeCloseTo(34, 3);
  // 0.0754 ohm/km at 20 °C.
  expect((row.rdc_25C_ohm_kft! / 0.3048) / (1 + 0.00393 * 5)).toBeCloseTo(0.0754, 6);
  expect(metric.filter((item) => rowProblem(item)).map((item) => item.id).sort()).toEqual(["PRY-N2XSY-18_30-1x500", "PRY-RETENAX-AL-1x500"]);
});

it("the project setting chooses which built-in cables the lists offer", () => {
  const session = project();
  const nominal = () => session.send({ command: "cable.pick", nominal: true, selection: {} }).nominal!.levels[0]!.choices;
  const families = () => session.send({ command: "cable.pick", selection: {} }).picker!.levels[0]!.choices.map((choice) => choice.value);
  expect(nominal()).toContain("15 kV");
  expect(families()).not.toContain("M7");
  session.send({ command: "project.update", project: { sizes: "metric" } });
  expect(nominal()).toEqual(["0.6/1 kV", "3.6/6 kV", "6/10 kV", "8.7/15 kV", "12/20 kV", "18/30 kV"]);
  expect(families()).toEqual(["L7", "L8", "M7", "M8"]);
  const wrong = executeCommand(session, { command: "project.update", project: { sizes: "both" } } as never);
  expect(wrong.errors[0]!.message).toBe("sizes must be us or metric.");
});

it("conduits follow the setting, and one already in a bank stays in the list", () => {
  const used = bank("PRY-N2XY-1x240", "sch40-pvc-6");
  const offered = offeredConduitTypes(used.document!.raw);
  expect(offered.filter((type) => type.material !== "n750-pvc").map((type) => type.id)).toEqual(["sch40-pvc-6"]);
  expect(offeredConduitTypes(project().document!.raw).some((type) => type.material === "n750-pvc")).toBe(false);
  const type = CONDUIT_TYPES.find((item) => item.id === "n750-pvc-110")!;
  expect(sizeText(type)).toBe("110 mm");
  expect([type.odIn * 25.4, (type.odIn - 2 * type.wallIn) * 25.4].map((value) => Math.round(value * 10) / 10)).toEqual([110.2, 101.4]);
  expect(sizeText(CONDUIT_TYPES.find((item) => item.id === "rgs-4")!)).toBe("4 in");
});

it("changing the setting changes no result", () => {
  const session = bank("PRY-NA2XSEY-12_20-3x240");
  const id = String(rawBanks(session.document!.raw)[0]!.id);
  const amps = () => JSON.stringify(session.send({ command: "calc.run", bankId: id }).result);
  const before = amps();
  expect(before.length).toBeGreaterThan(100);
  session.send({ command: "project.update", project: { sizes: "us" } });
  expect(amps()).toBe(before);
});

it("the report shows mm sizes, and says which tape is assumed", () => {
  const session = bank("PRY-N2XSY-8.7_15-1x240");
  const id = String(rawBanks(session.document!.raw)[0]!.id);
  session.send({ command: "calc.run", bankId: id });
  const { html } = session.send({ command: "report.export", bankId: id }).report!;
  expect(html).toContain("240 mm²");
  expect(html).toContain("160 mm");
  expect(html).not.toContain("160 in");
  expect(html).toContain("A tape of 0.127 mm (5 mil) lapped 25% is used");
});

it("mm² sizes count in the smallest size for parallel cables", () => {
  const warnings = (size: number) => parallelSizeWarnings({ id: "C1", sets: 2, cable: { libraryId: `PRY-N2XY-1x${size}` } }, "si", byId).map((issue) => issue.code);
  // 1/0 AWG is 53.5 mm².
  expect([kcmilOf("50 mm²")! < 105.6, kcmilOf("70 mm2")! > 105.6]).toEqual([true, true]);
  expect([warnings(50), warnings(70)]).toEqual([["PARALLEL_SIZE"], []]);
});

it("a bare ground can be given in mm², and a plain number is mm² in a metric project", () => {
  const session = bank("PRY-N2XY-1x240");
  for (const size of ["50", "50 mm2", "50 mm²"]) session.send({ command: "bareGround.add", ground: { size } });
  session.send({ command: "bareGround.add", ground: {} });
  const grounds = (rawBanks(session.document!.raw)[0]!.bank.bareGrounds as { size: string }[]).map((ground) => ground.size);
  expect(grounds).toEqual(["50 mm²", "50 mm²", "50 mm²", "120 mm²"]);
  session.send({ command: "project.update", project: { sizes: "us" } });
  session.send({ command: "bareGround.add", ground: { size: "2" } });
  expect((rawBanks(session.document!.raw)[0]!.bank.bareGrounds as { size: string }[]).at(-1)!.size).toBe("2 AWG");
});

it("a project conduit with a size too large for inches is shown in mm", () => {
  const named = (tradeSize: string) => sizeText({ material: "project", tradeSize });
  expect(["6", "1-1/4", "110", "110 mm"].map(named)).toEqual(["6 in", "1-1/4 in", "110 mm", "110 mm"]);
});
