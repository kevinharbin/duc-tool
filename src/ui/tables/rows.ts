// SPDX-License-Identifier: GPL-3.0-only
/**
 * Spreadsheet rows for positions, conduits, circuits and cables.
 * Values are the strings the forms show, so the same unit parser reads them.
 */

import type { DuctCheck } from "../../library/duct-checks.ts";
import { ANNEX_MARK, cableFootnote, conduitFootnote, offeredRhos, usesAnnexWall } from "../../library/offered-values.ts";
import { builtinCables, checkedCableIds } from "../../library/builtin.ts";
import { builtInWallText, type ConduitType } from "../../library/conduits.ts";
import { findRow } from "../../library/picker.ts";
import type { CableRow } from "../../library/types.ts";
import { isRaw, type BankLayout, type Raw } from "../../schema/layout.ts";
import { numberIn, type UnitKind } from "../../schema/unit-fields.ts";
import { isSplit, placesText } from "../../schema/split.ts";
import { entryLength, shown } from "../edit-types.ts";
import { cableSelectionOf, conduitTypeParts, ENTERED_SIZE } from "./cascade.ts";
import { hasNoJacket } from "../../library/to-cable.ts";

export type TableKind = "positions" | "conduits" | "circuits" | "cables";

export interface SheetColumn {
  id: string;
  header: string;
  editable: boolean;
  select?: "material" | "size" | "conduit" | "role" | "bonding" | "family" | "voltageLevel" | "cableMaterial" | "configuration" | "cableSize" | "libraryId";
}

export interface SheetRow {
  id: string;
  kind: "conduit" | "circuit";
  values: Record<string, string>;
  /** Columns whose value comes from Annex B. They carry the mark of the footnote. */
  marked?: string[];
  /** What an empty cell of the column says in place of the dash. */
  empty?: Record<string, string>;
}

export const TABLE_KINDS: { id: TableKind; label: string }[] = [
  { id: "positions", label: "Positions" },
  { id: "conduits", label: "Conduits" },
  { id: "circuits", label: "Circuits" },
  { id: "cables", label: "Cables" },
];

export function columnsFor(kind: TableKind, units: "us" | "si"): SheetColumn[] {
  const length = units === "us" ? "in" : "mm";
  const rho = units === "us" ? "C·cm/W" : "K·m/W";
  if (kind === "positions") {
    return [
      { id: "id", header: "Id", editable: true },
      { id: "x", header: `x (${length})`, editable: true },
      { id: "y", header: `y (${length})`, editable: true },
      { id: "contents", header: "Contents", editable: false },
    ];
  }
  if (kind === "conduits") {
    return [
      { id: "id", header: "Id", editable: true },
      { id: "material", header: "Material", editable: true, select: "material" },
      { id: "size", header: "Size", editable: true, select: "size" },
      { id: "wallRho", header: `Wall ρ (${rho})`, editable: true },
      { id: "comment", header: "Comment", editable: true },
      { id: "contents", header: "Contents", editable: false },
      { id: "jamRatio", header: "Jam ratio [N12]", editable: false },
    ];
  }
  if (kind === "circuits") {
    return [
      { id: "id", header: "Id", editable: true },
      { id: "conduit", header: "Conduit", editable: true, select: "conduit" },
      { id: "sets", header: "Sets per phase", editable: true },
      { id: "role", header: "Load", editable: true, select: "role" },
      { id: "currentA", header: "Current (A)", editable: true },
      { id: "temperatureC", header: "Fixed °C", editable: true },
      { id: "limitC", header: "Limit °C", editable: true },
      { id: "loadFactor", header: "Load factor", editable: true },
      { id: "lossFactor", header: "Loss factor", editable: true },
      { id: "requiredA", header: "Feeder amps", editable: true },
      { id: "bonding", header: "Bonding", editable: true, select: "bonding" },
      { id: "comment", header: "Comment", editable: true },
    ];
  }
  return [
    { id: "id", header: "Circuit", editable: false },
    { id: "libraryId", header: "Library id", editable: true, select: "libraryId" },
    { id: "basis", header: "Basis", editable: false },
    { id: "family", header: "Family", editable: true, select: "family" },
    { id: "voltageLevel", header: "Voltage", editable: true, select: "voltageLevel" },
    { id: "cableMaterial", header: "Material", editable: true, select: "cableMaterial" },
    { id: "configuration", header: "Configuration", editable: true, select: "configuration" },
    { id: "cableSize", header: "Size", editable: true, select: "cableSize" },
    { id: "insulationRho", header: `Insulation ρ (${rho})`, editable: true },
    { id: "jacketRho", header: `Jacket ρ (${rho})`, editable: true },
    { id: "shieldRdc20", header: units === "us" ? "Shield µΩ/ft" : "Shield Ω/m", editable: true },
    { id: "example", header: "Thermal", editable: false },
  ];
}

/** A cable row of the project, from pickerCables. */
export interface OwnCable {
  row: CableRow;
  approved: boolean;
}

export function rowsFor(
  kind: TableKind,
  input: { conduits: Raw[]; circuits: Raw[]; layout: BankLayout | null; units: "us" | "si"; unvalidatedPaths: string[]; ownCables?: OwnCable[]; conduitTypes?: readonly ConduitType[]; checks?: readonly DuctCheck[] },
): SheetRow[] {
  if (kind === "positions" || kind === "conduits") {
    return input.conduits.map((conduit, index) => conduitRow(kind, conduit, index, input));
  }
  return input.circuits.map((circuit, index) => (kind === "circuits" ? circuitRow(circuit) : cableRow(circuit, index, input.unvalidatedPaths, input.units, input.ownCables ?? [])));
}

/** Printed with the table when some of its thermal values come from Annex B, else "". */
export function footnoteFor(kind: TableKind, conduits: Raw[], circuits: Raw[], units: "us" | "si"): string {
  return kind === "cables" ? cableFootnote(circuits, units, (id) => findRow(builtinCables, id)) : kind === "conduits" ? conduitFootnote(conduits) : "";
}

function conduitRow(
  kind: "positions" | "conduits",
  conduit: Raw,
  index: number,
  input: { layout: BankLayout | null; units: "us" | "si"; conduitTypes?: readonly ConduitType[]; checks?: readonly DuctCheck[] },
): SheetRow {
  const id = shown(conduit.id) || `conduit-${index + 1}`;
  const place = input.layout?.conduits.find((item) => item.index === index);
  const parts = conduitTypeParts(shown(conduit.typeId) || null, input.conduitTypes);
  const contents = place?.circuitIds.join(", ") || (place?.purpose ? `Reserved: ${place.purpose}` : "");
  if (kind === "positions") {
    return {
      id,
      kind: "conduit",
      values: {
        id,
        x: place ? entryLength(place.xM, input.units) : shown(conduit.x),
        y: place ? entryLength(place.yM, input.units) : shown(conduit.y),
        contents,
      },
    };
  }
  return {
    id,
    kind: "conduit",
    values: {
      id,
      material: parts?.materialLabel ?? ENTERED_SIZE,
      size: parts?.sizeLabel ?? enteredSize(conduit, place, input.units),
      // A blank one shows the built-in value that the run uses.
      wallRho: plainIn(conduit.wallRho, input.units, "rho") || builtInWallText(conduit.typeId, input.units),
      comment: shown(conduit.comment),
      contents,
      jamRatio: jamText(input.checks?.find((item) => item.conduitId === id)),
    },
    marked: usesAnnexWall(conduit) ? ["wallRho"] : [],
  };
}

/** The ratio, with a note when it is in the band to avoid. N/A unless three equal cables are in the conduit, with any others small. */
function jamText(check: DuctCheck | undefined): string {
  return check?.jamRatio == null ? "N/A" : `${check.jamRatio.toFixed(2)}${check.jamInBand ? ", can jam" : ""}`;
}

function enteredSize(conduit: Raw, place: { outerDiameterM: number } | undefined, units: "us" | "si"): string {
  if (place) return units === "us" ? `${entryLength(place.outerDiameterM, units)} in` : `${entryLength(place.outerDiameterM, units)} mm`;
  return shown(conduit.outerDiameter) || shown(conduit.innerDiameter);
}

function circuitRow(circuit: Raw): SheetRow {
  const id = shown(circuit.id);
  return {
    id,
    kind: "circuit",
    values: {
      id,
      conduit: isSplit(circuit) ? placesText(circuit) : shown(circuit.conduitId),
      sets: shown(circuit.sets ?? 1),
      role: shown(circuit.role) || "solve-for",
      currentA: shown(circuit.currentA),
      // Shown only while it counts.
      temperatureC: circuit.role === "fixed-temperature" ? shown(circuit.temperatureC) : "",
      limitC: isRaw(circuit.cable) ? shown(circuit.cable.tempNormalC) : "",
      loadFactor: shown(circuit.loadFactor),
      lossFactor: shown(circuit.lossFactor),
      requiredA: shown(circuit.requiredA),
      bonding: shown(circuit.bonding) || "none",
      comment: shown(circuit.comment),
    },
  };
}

function cableRow(circuit: Raw, index: number, unvalidatedPaths: string[], units: "us" | "si", ownCables: OwnCable[]): SheetRow {
  const id = shown(circuit.id);
  const cable = isRaw(circuit.cable) ? circuit.cable : {};
  const libraryId = shown(cable.libraryId);
  const own = ownCables.find((item) => item.row.id === libraryId);
  const row = libraryId ? findRow(builtinCables, libraryId) ?? own?.row : undefined;
  const selection = cableSelectionOf(row);
  const offered = offeredRhos(circuit, units, (key) => findRow(builtinCables, key));
  const shield = isRaw(cable.shield) ? cable.shield : isRaw(cable.metallicLayer) ? cable.metallicLayer : null;
  const example = unvalidatedPaths.some((path) => path.includes(`circuits[${index}].`) && (path.endsWith(".insulationRho") || path.endsWith(".jacketRho")))
    || (libraryId !== "" && !checkedCableIds.has(libraryId) && own?.approved !== true);
  return {
    id,
    kind: "circuit",
    values: {
      id,
      libraryId,
      basis: cable.nominal === true ? "Nominal" : "",
      family: selection.family ?? "",
      voltageLevel: selection.voltageLevel ?? "",
      cableMaterial: selection.material ?? shown(cable.material),
      configuration: selection.configuration ?? (["1/C", "3/C", "4/C"].includes(shown(circuit.construction)) ? shown(circuit.construction) : ""),
      cableSize: selection.size ?? (cable.sizeKcmil != null ? `${cable.sizeKcmil} kcmil` : shown(cable.size)),
      insulationRho: plainIn(cable.insulationRho, units, "rho"),
      jacketRho: plainIn(cable.jacketRho, units, "rho"),
      shieldRdc20: plainIn(shield?.rdc20, units, "resistance"),
      example: example ? "EXAMPLE DATA" : offered.insulationRho || offered.jacketRho ? `Annex B ${ANNEX_MARK}` : "",
    },
    marked: (["insulationRho", "jacketRho"] as const).filter((key) => offered[key]),
    ...(Object.keys(cable).length > 0 && hasNoJacket(cable, row) ? { empty: { jacketRho: "No jacket" } } : {}),
  };
}

/** The number alone, since the column head has the unit. Text that is not a quantity stays as typed. */
function plainIn(value: unknown, units: "us" | "si", kind: UnitKind): string {
  const number = numberIn(value, units, kind);
  return number == null ? shown(value) : String(number);
}

export function circuitOf(circuits: Raw[], id: string): Raw | undefined {
  return circuits.find((circuit) => shown(circuit.id) === id);
}

export function conduitOf(conduits: Raw[], id: string): Raw | undefined {
  return conduits.find((conduit) => shown(conduit.id) === id);
}
