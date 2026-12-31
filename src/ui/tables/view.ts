// SPDX-License-Identifier: GPL-3.0-only
/**
 * View-only sorting and filtering on TanStack Table.
 * These models never write the document and never create an undo step.
 */

import {
  createTable,
  getCoreRowModel,
  getFilteredRowModel,
  getSortedRowModel,
  type ColumnDef,
  type ColumnFiltersState,
  type SortingState,
  type TableState,
} from "@tanstack/table-core";
import type { SheetColumn, SheetRow } from "./rows.ts";

export interface SheetViewState {
  sorting: SortingState;
  columnFilters: ColumnFiltersState;
}

export function emptyView(): SheetViewState {
  return { sorting: [], columnFilters: [] };
}

export function visibleRows(rows: SheetRow[], columns: SheetColumn[], view: SheetViewState): SheetRow[] {
  const defs: ColumnDef<SheetRow, unknown>[] = columns.map((column) => ({
    id: column.id,
    accessorFn: (row) => row.values[column.id] || row.empty?.[column.id] || "",
    filterFn: "includesString",
    sortingFn: "alphanumeric",
  }));
  const state = {
    sorting: view.sorting,
    columnFilters: view.columnFilters.filter((filter) => String(filter.value ?? "").trim() !== ""),
  } as TableState;
  const table = createTable({
    data: rows,
    columns: defs,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getFilteredRowModel: getFilteredRowModel(),
    state,
    onStateChange: () => {},
    renderFallbackValue: null,
    getRowId: (row) => row.id,
  });
  return table.getRowModel().rows.map((row) => row.original);
}

export function cycleSort(sorting: SortingState, columnId: string): SortingState {
  const current = sorting.find((item) => item.id === columnId);
  if (!current) return [{ id: columnId, desc: false }];
  if (!current.desc) return [{ id: columnId, desc: true }];
  return [];
}

export function setFilter(filters: ColumnFiltersState, columnId: string, value: string): ColumnFiltersState {
  const rest = filters.filter((item) => item.id !== columnId);
  return value.trim() === "" ? rest : [...rest, { id: columnId, value }];
}
