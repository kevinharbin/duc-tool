// SPDX-License-Identifier: GPL-3.0-only
/**
 * Versioned built-in cable module. Rows are the vendor JSON under data/cables.
 * A row is checked when data/cables/checks/verified.json records that its values
 * match its cited sheet and they have not changed since (vite.cable-plugin.ts).
 * Other rows are labelled EXAMPLE DATA by the picker.
 */

import library from "virtual:duc-cables";
import type { CableRow } from "./types.ts";

interface CableFile {
  family: string;
  generated?: string;
  rows: CableRow[];
}

const files = library.files as CableFile[];

export const builtinCables: CableRow[] = files.flatMap((file) => file.rows);

const latestGenerated = files.map((file) => file.generated ?? "").sort().at(-1) ?? "undated";

export const cableLibraryVersion = `builtin-${latestGenerated}`;

export const checkedCableIds: ReadonlySet<string> = new Set(library.verified);
