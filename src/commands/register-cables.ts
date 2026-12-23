// SPDX-License-Identifier: GPL-3.0-only
/**
 * Registers cable.pick on the command core. Imported by the HTML shell and
 * the picker tests. The headless bank runner does not import it.
 */

import { builtinCables, cableLibraryVersion, checkedCableIds } from "../library/builtin.ts";
import { coreAssemblyForRow } from "../library/core-assembly.ts";
import { findRow, pickRows, rowLabel, sourceTag } from "../library/picker.ts";
import { PLACEHOLDER_CABLES } from "../library/placeholder.ts";
import { computeRac } from "../library/rac.ts";
import { cableFromRow, groundDiameter } from "../library/to-cable.ts";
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

registerCablePick((session, request) => pickCable(session, request));
registerEditorLibrary({
  cable(id, entry) {
    const row = findRow(builtinCables, id);
    return row ? cableFromRow(row, entry) : { ok: false, message: `There is no built-in cable '${id}'.` };
  },
  row(id) {
    const row = findRow(builtinCables, id);
    // The single-file build leaves the sheet links out, so they are not part of a snapshot.
    return row ? Object.fromEntries(Object.entries(row).filter(([key]) => !/url/i.test(key))) : null;
  },
  ground: (size, material, bare) => groundDiameter(builtinCables, size, material, bare),
});

function pickCable(session: Session, request: CommandRequest): CommandResponse {
  if (request.library != null && request.library !== "builtin" && request.library !== "placeholder") {
    return {
      ok: false,
      command: "cable.pick",
      interfaceVersion: COMMAND_INTERFACE_VERSION,
      revisionId: session.revisionId,
      units: "si",
      warnings: [],
      errors: [{ code: "LIBRARY", message: "library must be 'builtin' or 'placeholder'." }],
    };
  }
  const placeholder = request.library === "placeholder";
  const rows = placeholder ? PLACEHOLDER_CABLES : builtinCables;
  const checked = placeholder ? new Set<string>() : checkedCableIds;
  const picked = pickRows(rows, request.selection ?? {}, checked);
  const row = picked.resolvedId ? findRow(rows, picked.resolvedId) : undefined;
  return {
    ok: true,
    command: "cable.pick",
    interfaceVersion: COMMAND_INTERFACE_VERSION,
    revisionId: session.revisionId,
    units: "si",
    warnings: [],
    errors: [],
    libraryVersion: placeholder ? "placeholder-EXAMPLE-DATA" : cableLibraryVersion,
    libraryRowCount: rows.length,
    picker: { ...picked, resolved: row ? resolveCable(row, checked, request) : null },
  };
}

function resolveCable(row: CableRow, checked: ReadonlySet<string>, request: CommandRequest): ResolvedCable {
  const label = rowLabel(row, checked);
  const rac = computeRac(row, {
    temperatureC: request.temperatureC,
    frequencyHz: request.frequencyHz,
    ks: request.ks,
    kp: request.kp,
    spacingM: request.spacingM,
    phaseCount: request.phaseCount,
    racOverrideOhmPerFt: request.racOverrideOhmPerFt,
  });
  return {
    id: row.id,
    sourceTag: sourceTag(row, label),
    odIn: typeof row.overall_od_in === "number" ? row.overall_od_in : null,
    label,
    flags: label === "vendor" ? rac.flags : [label, ...rac.flags],
    rac,
    coreAssembly: coreAssemblyForRow(row),
  };
}
