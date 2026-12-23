// SPDX-License-Identifier: GPL-3.0-only
/**
 * Schema versions on open. Core spec section 8. An older file is brought up to
 * date in memory with a notice, and the file itself does not change until it
 * is saved. A newer file opens for reading only.
 */

import type { Issue } from "../engine/types.ts";
import { SCHEMA_VERSION } from "../schema/parse.ts";

type Raw = Record<string, unknown>;

/** One step per version: STEPS[n] turns version n into n + 1. Version 1 is the first released schema, so a file marked 0 is read with the version 1 fields. */
const STEPS: Record<number, (project: Raw) => Raw> = {
  0: (project) => project,
};

export function migrateProject(input: unknown): { project: unknown; notices: Issue[]; readOnly: boolean } {
  const kept = { project: input, notices: [], readOnly: false };
  if (typeof input !== "object" || input === null || Array.isArray(input)) return kept;
  const from = (input as Raw).schemaVersion;
  if (typeof from !== "number" || !Number.isInteger(from) || from < 0 || from === SCHEMA_VERSION) return kept;
  if (from > SCHEMA_VERSION) return { ...kept, readOnly: true };
  let project = structuredClone(input) as Raw;
  for (let version = from; version < SCHEMA_VERSION; version++) project = { ...STEPS[version]!(project), schemaVersion: version + 1 };
  return {
    project,
    readOnly: false,
    notices: [{
      code: "SCHEMA_MIGRATED",
      message: `This file uses schema version ${from}. It was updated to version ${SCHEMA_VERSION} in memory. The file does not change until you save it.`,
      path: "schemaVersion",
    }],
  };
}
