// SPDX-License-Identifier: GPL-3.0-only
/** Array entry, vendor spacers and free layout. Issue 25. */
import { describe, expect, it } from "vitest";
import { createSession, executeCommand, type CommandRequest, type Session } from "../src/commands/dispatch.ts";
import { M_PER_IN } from "../src/engine/units.ts";
import { FIRST_BANK, firstBankEnvelope, seatOf } from "../src/library/array-layout.ts";
import { CONDUIT_TYPES } from "../src/library/conduits.ts";
import { SPACERS } from "../src/library/spacers.ts";
import { bankLayout, type Raw } from "../src/schema/layout.ts";

const CARLON = { vendor: "ABB/Carlon", separation: 2 };
const od = (size: string) => CONDUIT_TYPES.find((type) => type.tradeSize === size)!.odIn;
const send = (session: Session, request: CommandRequest) => executeCommand(session, request);
const bankOf = (session: Session) => (session.document!.raw as { banks: Raw[] }).banks[0]! as Raw & { conduits: Raw[]; envelope: Raw };

function start(array: CommandRequest["array"], units: "us" | "si" = "us"): Session {
  const session = createSession();
  send(session, { command: "project.create", units });
  send(session, { command: "bank.create", name: "B" });
  const done = send(session, { command: "geometry.set", envelope: { topDepth: "36 in" }, array });
  expect(done.changes, JSON.stringify(done.errors)).toBeTruthy();
  return session;
}
/** Conduit centers in inches, by id. */
const at = (session: Session) => Object.fromEntries(bankLayout(session.document!.raw, "B")!.conduits.map((c) => [c.id, [c.xM / M_PER_IN, c.yM / M_PER_IN] as const]));
const codes = (session: Session) => {
  // Enough of a bank for validate to reach the spacer checks.
  send(session, { command: "soil.set", soil: { earthRho: 90, concreteRho: 80, ambientEarthC: 20 } });
  const cable = { material: "Cu", sizeKcmil: 250, conductorDiameter: "0.5 in", insulationThickness: "0.1 in", insulationRho: "350 Ccm/W", tempNormalC: 90 };
  if (!(bankOf(session).circuits as Raw[]).length) send(session, { command: "circuit.add", conduitId: "D1", circuit: { cable } });
  const done = send(session, { command: "validate" });
  return { warnings: done.warnings.map((issue) => issue.code), errors: done.errors.map((issue) => issue.code), text: [...done.warnings, ...done.errors].map((issue) => issue.message).join("\n") };
};
const PVC = (size: string) => ({ typeId: `sch40-pvc-${size}`, wallRho: 480 });

describe("where a conduit rests, against the Core spec worked values", () => {
  const carlon = (size: string) => ({ odIn: od(size), series: "Snap-Loc" });
  it.each([
    ["2", "4", 0.094], ["1", "4", 0.644], ["1", "3", 0.144], ["2", "3", -0.406], ["1", "2", -0.419],
  ] as const)("%s in conduit in a %s in Carlon spacer: reducer, %f in below center", (conduit, spacer, drop) => {
    const seat = seatOf(od(conduit), carlon(spacer));
    expect(seat).toMatchObject({ holder: "reducer", fits: true });
    expect(Math.abs(seat.dropIn - drop)).toBeLessThan(0.00051);
  });

  it("uses the saddle for UDI and for sizes with no reducer", () => {
    expect(seatOf(od("2"), { odIn: od("4"), series: "Wunpeece" })).toMatchObject({ holder: "saddle", dropIn: 1.0625 });
    expect(seatOf(od("3"), carlon("4"))).toMatchObject({ holder: "saddle", dropIn: 0.5 });
    expect(seatOf(od("4"), carlon("4"))).toMatchObject({ holder: "spacer", dropIn: 0 });
    expect(seatOf(od("5"), carlon("4"))).toMatchObject({ holder: "oversize", dropIn: 0 });
  });
});

describe("vendor spacer", () => {
  it("spaces a uniform array at OD + separation for every built-in spacer", () => {
    for (const row of SPACERS) {
      const session = start({ rows: 2, columns: 2, ...PVC(row.tradeSize), spacer: { vendor: row.vendor, separation: row.separationIn } });
      const p = at(session);
      expect(p.D2![0] - p.D1![0], row.id).toBeCloseTo(row.pitchIn, 3);
      expect(p.D3![1] - p.D1![1], row.id).toBeCloseTo(row.pitchIn, 3);
      const height = bankLayout(session.document!.raw, "B")!.envelope!.heightM / M_PER_IN;
      expect(height - p.D3![1], row.id).toBeCloseTo(row.baseToCentreIn!, 3);
    }
  });

  it("uses the mixed-column rule: 4 in and 6 in columns are 7.5625 in apart, each with its own vertical pitch", () => {
    const session = start({ rows: 2, columns: 2, ...PVC("4"), cellTypes: { "1,2": "sch40-pvc-6", "2,2": "sch40-pvc-6" }, spacer: CARLON });
    const p = at(session);
    expect(bankOf(session).spacer).toMatchObject({ columnSizes: ["4", "6"] });
    expect(p.D2![0] - p.D1![0]).toBeCloseTo(7.5625, 3);
    expect(p.D3![1] - p.D1![1]).toBeCloseTo(6.5, 3);
    expect(p.D4![1] - p.D2![1]).toBeCloseTo(8.625, 3);
    expect(codes(session).warnings).not.toContain("COVER");
  });

  it("derives positions: typing one is refused, and a new size takes its seat", () => {
    const session = start({ rows: 1, columns: 2, ...PVC("4"), spacer: CARLON });
    const before = at(session);
    for (const request of [
      { command: "conduit.update", id: "D1", conduit: { x: 1 } },
      { command: "conduit.add", conduit: { ...PVC("4"), x: 1, y: 1 } },
    ]) expect(send(session, request).errors[0]!.code).toBe("SPACER_POSITION");
    // Even a raw write is put back on pitch.
    send(session, { command: "document.set", path: "banks[0].conduits[0].x", value: "1 in" });
    expect(at(session)).toEqual(before);
    const steps = session.undo.length;
    send(session, { command: "conduit.update", id: "D2", conduit: { typeId: "sch40-pvc-2" } });
    expect(session.undo.length).toBe(steps + 1);
    expect(at(session).D2![1] - before.D2![1]).toBeCloseTo(0.094, 3);
    const got = codes(session) && send(session, { command: "bank.get" }).placements!.find((item) => item.id === "D2")!;
    expect(got).toMatchObject({ holder: "reducer", part: "S287J" });
    expect(got.saddleDropIn).toBeCloseTo(0.094, 3);
    // The column keeps its 4 in spacer and only suggests the smaller one.
    expect(bankOf(session).spacer).toMatchObject({ columnSizes: ["4", "4"] });
    expect(codes(session).warnings).toContain("SPACER_SMALLER");
  });

  it("warns about a larger conduit with the gap that is left, and blocks an overlap", () => {
    const session = start({ rows: 1, columns: 2, ...PVC("4"), spacer: CARLON });
    send(session, { command: "conduit.update", id: "D2", conduit: { typeId: "sch40-pvc-6" } });
    let found = codes(session);
    expect(found.warnings).toContain("SPACER_OVERSIZE");
    // 6.5 center to center, less (4.5 + 6.625) / 2.
    expect(found.text).toContain("0.938 in");
    expect(found.errors).not.toContain("CONDUIT_OVERLAP");
    expect(bankOf(session).spacer).toMatchObject({ columnSizes: ["4", "4"] });
    for (const id of ["D1", "D2"]) send(session, { command: "conduit.update", id, conduit: { typeId: "sch40-pvc-8" } });
    found = codes(session);
    expect(found.errors).toContain("CONDUIT_OVERLAP");
  });

  it("uses the next spacer up for a size the vendor does not make, with a note", () => {
    const session = start({ rows: 1, columns: 2, ...PVC("2-1_2"), spacer: CARLON });
    expect(bankOf(session).spacer).toMatchObject({ columnSizes: ["3", "3"] });
    expect(codes(session).warnings).toContain("SPACER_NONE");
  });

  it("moves to custom spacing when a conduit is dragged off pitch, as one undo step", () => {
    const session = start({ rows: 1, columns: 2, ...PVC("4"), spacer: CARLON });
    const before = structuredClone(session.document!.raw);
    const y = at(session).D2![1];
    const done = send(session, { command: "conduit.update", id: "D2", toCustom: true, conduit: { x: "14 in" } });
    expect(done.changes!.map((change) => change.field)).toContain("banks[0].spacer");
    expect(bankOf(session).spacer).toEqual({ vendor: "custom" });
    expect(at(session).D2).toEqual([14, expect.closeTo(y, 6)]);
    send(session, { command: "undo" });
    expect((session.document!.raw as { banks: unknown[] }).banks).toEqual((before as { banks: unknown[] }).banks);
  });

  it("gives the same places in an SI project", () => {
    const us = at(start({ rows: 2, columns: 3, ...PVC("5"), spacer: CARLON }));
    const si = at(start({ rows: 2, columns: 3, ...PVC("5"), wallRho: 4.8, spacer: CARLON }, "si"));
    for (const id of Object.keys(us)) expect(Math.hypot(us[id]![0] - si[id]![0], us[id]![1] - si[id]![1]), id).toBeLessThan(0.001);
  });

  it("refuses per-row counts, stagger and a separation the vendor does not make", () => {
    const session = start({ rows: 2, columns: 2, ...PVC("4"), spacer: CARLON });
    for (const array of [{ rowCounts: [1, 2] }, { stagger: true }]) expect(send(session, { command: "geometry.set", array }).errors[0]!.code).toBe("CUSTOM_ONLY");
    for (const spacer of [{ vendor: "ABB/Carlon", separation: 2.5 }, { vendor: "Nobody", separation: 2 }, { ...CARLON, columnSizes: ["3-1/2", "4"] }]) {
      expect(send(session, { command: "geometry.set", array: { spacer } }).errors[0]!.code).toBe("SPACER");
    }
  });
});

describe("custom spacing and changes to the array", () => {
  it("centers per-row counts and staggers every second row", () => {
    const counts = at(start({ rowCounts: [1, 2], ...PVC("4"), spacer: "custom", pitchH: 8, pitchV: 7 }));
    expect(counts.D1![0]).toBeCloseTo((counts.D2![0] + counts.D3![0]) / 2, 6);
    expect(counts.D2![1] - counts.D1![1]).toBeCloseTo(7, 6);
    const moved = at(start({ rows: 2, columns: 2, stagger: true, ...PVC("4"), spacer: "custom", pitchH: 8 }));
    expect(moved.D3![0] - moved.D1![0]).toBeCloseTo(4, 6);
    expect(moved.D3![1] - moved.D1![1]).toBeCloseTo(8, 6);
  });

  it("keeps conduits and circuits when the array grows, and will not drop one in use", () => {
    const session = start({ rows: 1, columns: 2, ...PVC("4"), spacer: CARLON, blank: ["1,2"] });
    expect(bankOf(session).conduits.map((item) => item.id)).toEqual(["D1"]);
    codes(session);
    send(session, { command: "geometry.set", array: { rows: 2, columns: 2, blank: [] } });
    expect(bankOf(session).conduits).toHaveLength(4);
    expect(bankOf(session).conduits[0]).toMatchObject({ id: "D1", cell: { row: 0, column: 0 } });
    expect(send(session, { command: "geometry.set", array: { blank: ["1,1"] } }).errors[0]!.code).toBe("CONDUIT_IN_USE");
    const last = String(bankOf(session).conduits[3]!.id);
    send(session, { command: "conduit.delete", id: last });
    expect((bankOf(session).array as Raw).blank).toEqual(["2,2"]);
    expect(send(session, { command: "geometry.set", array: {} }).ok).toBe(true);
    expect(bankOf(session).conduits).toHaveLength(3);
  });

  it("converts to a free layout one way", () => {
    const session = start({ rows: 1, columns: 2, ...PVC("4"), spacer: CARLON });
    const before = at(session);
    send(session, { command: "geometry.convertToFree" });
    expect(at(session)).toEqual(before);
    expect(bankOf(session)).toMatchObject({ layoutMode: "free" });
    expect(bankOf(session).conduits[0]).not.toHaveProperty("cell");
    expect(send(session, { command: "geometry.set", array: { rows: 1, columns: 2 } }).errors[0]!.code).toBe("FREE_LAYOUT");
    expect(send(session, { command: "geometry.convertToFree" }).ok).toBe(false);
    expect(send(session, { command: "conduit.update", id: "D1", conduit: { x: 9 } }).changes).toHaveLength(1);
    expect(session.document!.warnings).toEqual([]);
  });
});

it("sizes the first bank as the Array form would for the same conduits", () => {
  const { rows, columns, tradeSize, separationIn } = FIRST_BANK;
  const size = firstBankEnvelope();
  expect(size).toEqual({ widthIn: 27.875, heightIn: 29.9425, topDepthIn: 36 });
  const made = bankOf(start({ rows, columns, typeId: `sch40-pvc-${tradeSize}`, spacer: { ...CARLON, separation: separationIn }, fitEnvelope: true }));
  expect(made.conduits).toHaveLength(9);
  expect(made.envelope).toEqual({ width: `${size.widthIn} in`, height: `${size.heightIn} in`, topDepth: `${size.topDepthIn} in` });
});

describe("arranging hand-placed conduits on spacers", () => {
  const arrange = (session: Session, more: object = {}) => send(session, { command: "geometry.set", array: { arrange: true, spacer: CARLON, fitEnvelope: true, ...more } });
  const cells = (session: Session) => Object.fromEntries(bankOf(session).conduits.map((c) => [c.id, `${(c.cell as Raw).row},${(c.cell as Raw).column}`]));
  function free(places: [number, number, string?][]): Session {
    const session = createSession();
    send(session, { command: "project.create", units: "us" });
    send(session, { command: "bank.create", name: "B", envelope: { width: 40, height: 40, topDepth: 30 } });
    for (const [x, y, size] of places) expect(send(session, { command: "conduit.add", conduit: { typeId: `sch40-pvc-${size ?? "4"}`, wallRho: 480, x, y } }).changes).toBeTruthy();
    return session;
  }

  it("keeps ids, order, sizes and circuits, and lands where the Array form would", () => {
    // Uneven spacing, not entered row by row.
    const session = free([[20.4, 6], [8, 14.2], [8.3, 6.4], [20, 13.8]]);
    const cable = { material: "Cu", sizeKcmil: 250, conductorDiameter: "0.5 in", insulationThickness: "0.1 in", insulationRho: "350 Ccm/W", tempNormalC: 90 };
    send(session, { command: "circuit.add", conduitId: "D2", circuit: { cable } });
    const circuits = structuredClone(bankOf(session).circuits);
    const before = structuredClone(bankOf(session));
    expect(arrange(session).changes).toBeTruthy();
    send(session, { command: "undo" });
    expect(bankOf(session)).toEqual(before);
    send(session, { command: "redo" });
    expect(bankOf(session).circuits).toEqual(circuits);
    expect(bankOf(session).conduits.map((c) => c.id)).toEqual(["D1", "D2", "D3", "D4"]);
    expect(cells(session)).toEqual({ D1: "0,1", D2: "1,0", D3: "0,0", D4: "1,1" });
    const made = start({ rows: 2, columns: 2, typeId: "sch40-pvc-4", wallRho: 480, spacer: CARLON, fitEnvelope: true });
    expect(Object.values(at(session)).map(String).sort()).toEqual(Object.values(at(made)).map(String).sort());
    expect(bankOf(session).envelope).toMatchObject({ width: (bankOf(made).envelope as Raw).width, height: (bankOf(made).envelope as Raw).height, topDepth: "30 in" });
    expect(codes(session)).not.toContain("OVERLAP");
  });

  it("leaves gaps blank and puts mixed sizes on one bottom in one row", () => {
    const session = free([[5, 5, "6"], [15, 7, "2"], [35, 5, "6"], [35, 15, "6"], [25, 15, "6"]]);
    expect(arrange(session).changes).toBeTruthy();
    expect(cells(session)).toEqual({ D1: "0,0", D2: "0,1", D3: "0,3", D4: "1,3", D5: "1,2" });
    expect((bankOf(session).array as Raw).blank).toEqual(["1,3", "2,1", "2,2"]);
  });

  it("straightens staggered and centered rows without adding columns", () => {
    const stagger = free([[5, 5], [12, 5], [19, 5], [8.5, 12], [15.5, 12], [22.5, 12]]);
    arrange(stagger);
    expect(bankOf(stagger).array).toMatchObject({ rows: 2, columns: 3 });
    expect(cells(stagger)).toEqual({ D1: "0,0", D2: "0,1", D3: "0,2", D4: "1,0", D5: "1,1", D6: "1,2" });
    const pyramid = free([[8.5, 5], [5, 12], [12, 12]]);
    arrange(pyramid);
    expect(bankOf(pyramid).array).toMatchObject({ rows: 2, columns: 2, blank: ["1,2"] });
  });

  it("refuses what it cannot place, and changes nothing", () => {
    const session = free([[5, 5], [6, 6]]);
    const before = structuredClone(session.document!.raw);
    expect(arrange(session).errors[0]).toMatchObject({ code: "ARRANGE", message: "D1 and D2 stand in the same row and column. Move one of them first." });
    expect(session.document!.raw).toEqual(before);
    expect(arrange(free([])).ok).toBe(false);
    expect(arrange(start({ rows: 1, columns: 2, typeId: "sch40-pvc-4", spacer: CARLON })).errors[0]!.code).toBe("ARRANGE");
  });
});

describe("centering in concrete sized by hand", () => {
  it("centers a bank on vendor spacers left to right, and stands it on the bottom", () => {
    const session = start({ rows: 2, columns: 3, ...PVC("4"), spacer: CARLON });
    const old = at(session);
    const height = parseFloat(String(bankOf(session).envelope.height));
    send(session, { command: "geometry.set", envelope: { width: "60 in", height: `${height + 5} in` } });
    expect(send(session, { command: "geometry.centerConduits" }).errors).toEqual(expect.not.arrayContaining([expect.objectContaining({ code: "NO_CHANGE" })]));
    const next = at(session);
    expect(next.D2![0]).toBeCloseTo(30, 3);
    expect(next.D1![0] + next.D3![0]).toBeCloseTo(60, 3);
    for (const id of Object.keys(old)) expect(next[id]![1] - old[id]![1], id).toBeCloseTo(5, 3);
    expect(bankOf(session)).toMatchObject({ layoutMode: "array", envelope: { width: "60 in" } });
    expect(send(session, { command: "geometry.centerConduits" }).errors.map((issue) => issue.code)).toContain("NO_CHANGE");
  });
});
