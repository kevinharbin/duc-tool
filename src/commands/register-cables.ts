// SPDX-License-Identifier: GPL-3.0-only
/**
 * Registers cable.pick on the command core. Imported by the HTML shell and
 * the picker tests. The headless bank runner does not import it.
 */

import { builtinCables, cableLibraryVersion, checkedCableIds } from "../library/builtin.ts";
import { coreAssemblyForRow } from "../library/core-assembly.ts";
import { findRow, pickRows, rowLabel, sourceTag } from "../library/picker.ts";
import { computeRac } from "../library/rac.ts";
import { cableFromRow, groundDiameter, rowProblem, touchingSpacingM } from "../library/to-cable.ts";
import { checkVendorRow, pickerCables, projectCables, toCableRow } from "../library/vendor-csv.ts";
import { nominalCables, pickNominal, widestIn } from "../library/nominal.ts";
import { familySet, sizeSetOf } from "../library/size-set.ts";
import type { CableRow } from "../library/types.ts";
import {
  COMMAND_INTERFACE_VERSION,
  registerCablePick,
  type CommandRequest,
  type CommandResponse,
  type ResolvedCable,
  type Session,
} from "./dispatch.ts";
import { registerEditorLibrary } from "./editor.ts";
import { registerCableExtras } from "../schema/cable-section.ts";
import { cableExtras } from "../library/cable-extras.ts";

const nominal = nominalCables(builtinCables, checkedCableIds);
/** The widest cable each nominal one stands for, inches, by row id. */
export const nominalWidestIn: ReadonlyMap<string, number> = widestIn(nominal);
const nominalOf = { us: nominal.filter((item) => familySet(item.row.family) === "us"), metric: nominal.filter((item) => familySet(item.row.family) === "metric") };
const nominalIds = new Set(nominal.map((item) => item.row.id));

registerCablePick((session, request) => pickCable(session, request));
registerEditorLibrary({
  cable(id, entry, root) {
    const row = findRow(builtinCables, id);
    if (row) return cableFromRow(row, entry);
    const own = projectCables(root).find((item) => item.type_id === id);
    if (!own) return { ok: false, message: `There is no cable '${id}' in the library.` };
    const check = checkVendorRow(own);
    if (check.errors.length > 0) return { ok: false, message: `${id} cannot be used yet. ${check.errors[0]!.column}: ${check.errors[0]!.message}` };
    return check.usable ? cableFromRow(toCableRow(own), entry) : { ok: false, message: `${id} is retired.` };
  },
  row: (id) => findRow(builtinCables, id),
  checked: checkedCableIds,
  nominal: nominalIds,
  build: cableFromRow,
  ground: (size, material, bare) => groundDiameter(builtinCables, size, material, bare),
});

registerCableExtras((id, given) => cableExtras(findRow(builtinCables, id) ?? undefined, given, builtinCables));

function pickCable(session: Session, request: CommandRequest): CommandResponse {
  if (request.nominal) {
    const picked = pickNominal(nominalOf[sizeSetOf(session.document?.raw)], request.selection ?? {});
    const row = picked.resolvedId ? findRow(builtinCables, picked.resolvedId) : undefined;
    return {
      ok: true,
      command: "cable.pick",
      interfaceVersion: COMMAND_INTERFACE_VERSION,
      revisionId: session.revisionId,
      units: "si",
      warnings: [],
      errors: [],
      libraryVersion: cableLibraryVersion,
      nominal: { ...picked, resolved: row ? resolveCable(row, checkedCableIds) : null },
    };
  }
  const own = pickerCables(session.document?.raw, request.drafts === true);
  // The set the project offers, and the family a circuit already has.
  const set = sizeSetOf(session.document?.raw);
  const offered = builtinCables.filter((row) => familySet(row.family) === set || row.family === request.selection?.family);
  const all: readonly CableRow[] = [...own.map((item) => item.row), ...offered];
  // Built-in rows only: a project row says itself what it still needs.
  const rows = request.usableOnly ? all.filter((row) => row.vendorRow || rowProblem(row) == null) : all;
  const checked = own.length ? new Set([...checkedCableIds, ...own.filter((item) => item.approved).map((item) => item.row.id)]) : checkedCableIds;
  const picked = pickRows(rows, request.selection ?? {}, checked, { fillSingle: request.fillSingle });
  const row = picked.resolvedId ? findRow(rows, picked.resolvedId) : undefined;
  return {
    ok: true,
    command: "cable.pick",
    interfaceVersion: COMMAND_INTERFACE_VERSION,
    revisionId: session.revisionId,
    units: "si",
    warnings: [],
    errors: [],
    libraryVersion: cableLibraryVersion,
    libraryRowCount: rows.length,
    hiddenRowCount: all.length - rows.length,
    picker: { ...picked, resolved: row ? resolveCable(row, checked) : null },
  };
}

function resolveCable(row: CableRow, checked: ReadonlySet<string>): ResolvedCable {
  const label = rowLabel(row, checked);
  const rac = computeRac(row, touchingSpacingM(row));
  return {
    id: row.id,
    sourceTag: sourceTag(row, label),
    odIn: typeof row.overall_od_in === "number" ? row.overall_od_in : null,
    label,
    flags: label === "vendor" ? rac.flags : [label, ...rac.flags],
    rac,
    coreAssembly: coreAssemblyForRow(row),
    problem: rowProblem(row),
    dataWarnings: row.data_warnings ?? [],
  };
}
