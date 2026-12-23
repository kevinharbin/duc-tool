// SPDX-License-Identifier: GPL-3.0-only
/** Adds the CSV and XLSX formats to report.export. The headless runner does not load it, because it has no cable library. */

import { bankTables } from "../export/bank-tables.ts";
import { tablesCsv, tablesXlsx } from "../export/table-files.ts";
import { registerTableExport } from "./dispatch.ts";

registerTableExport((input, format, title) => {
  const tables = bankTables(input);
  return { names: tables.map((table) => table.name), ...(format === "csv" ? { text: tablesCsv(tables) } : { base64: tablesXlsx(tables, title, input.at) }) };
});
