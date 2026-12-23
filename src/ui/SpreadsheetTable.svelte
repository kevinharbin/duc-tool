<!-- SPDX-License-Identifier: GPL-3.0-only -->
<script lang="ts">
  /**
   * Spreadsheet grid. TanStack Table owns sort and filter view state.
   * Cell edits, paste and fill-down go through the command core.
   */
  import type { CommandRequest } from "../commands/dispatch.ts";
  import {
    choicesFor,
    commitCell,
    commitWrites,
    drawingSelectionFromSheet,
    planFillDown,
    planPaste,
    rangeOf,
    selectCell,
    sheetRowsFromDrawing,
    type CellError,
    type DryRun,
    type SheetContext,
    type SheetSelection,
  } from "./tables/sheet.ts";
  import { columnsFor, type SheetColumn, type SheetRow, type TableKind } from "./tables/rows.ts";
  import { cycleSort, setFilter, visibleRows, type SheetViewState } from "./tables/view.ts";
  import { normalizeMaterial, normalizeSize } from "./tables/cascade.ts";
  import type { Selection } from "./model.ts";

  interface Props {
    kind: TableKind;
    rows: SheetRow[];
    units: "us" | "si";
    locked: boolean;
    ctx: SheetContext;
    drawing: Selection | null;
    circuits: SheetContext["circuits"];
    dryRun: DryRun;
    commit: (commands: CommandRequest[], summary: string) => string | null;
    ondrawing: (selection: Selection | null) => void;
  }
  let { kind, rows, units, locked, ctx, drawing, circuits, dryRun, commit, ondrawing }: Props = $props();

  let columns = $derived(columnsFor(kind, units));
  let view = $state<SheetViewState>({ sorting: [], columnFilters: [] });
  let shown = $derived(visibleRows(rows, columns, view));
  let selection = $state<SheetSelection>({ table: kind, active: null, anchor: null });
  let editing = $state<{ rowId: string; columnId: string; text: string } | null>(null);
  let errors = $state<CellError[]>([]);
  let fillTo = $state<string | null>(null);
  let drawingKey = $state("");
  let pending = $state<Record<string, { material?: string; size?: string }>>({});
  let sheet = $state<HTMLDivElement | null>(null);

  let range = $derived(rangeOf(selection, shown, columns));

  $effect(() => {
    const ids = sheetRowsFromDrawing(kind, drawing, rows, circuits);
    const key = `${drawing?.kind ?? ""}:${(drawing?.ids ?? (drawing ? [drawing.id] : [])).join(",")}`;
    if (key === drawingKey) return;
    drawingKey = key;
    if (ids.length === 0) return;
    const columnId = selection.active?.columnId ?? columns[0]?.id ?? "id";
    selection = {
      table: kind,
      active: { rowId: ids[ids.length - 1]!, columnId },
      anchor: { rowId: ids[0]!, columnId },
    };
  });

  function errorAt(rowId: string, columnId: string): string {
    return errors.find((item) => item.rowId === rowId && item.columnId === columnId)?.message
      ?? errors.find((item) => item.rowId === rowId && item.columnId === "")?.message
      ?? "";
  }

  function pick(rowId: string, columnId: string, extend: boolean) {
    selection = selectCell(kind, { rowId, columnId }, extend, selection);
    drawingKey = "";
    ondrawing(drawingSelectionFromSheet(kind, rangeOf(selection, shown, columns).rowIds));
    errors = [];
  }

  function startEdit(row: SheetRow, column: SheetColumn) {
    if (locked || !column.editable || column.select) return;
    editing = { rowId: row.id, columnId: column.id, text: row.values[column.id] ?? "" };
  }

  function focusEdit(node: HTMLInputElement) {
    node.focus({ preventScroll: true });
    node.select();
  }

  function finishEdit() {
    if (!editing) return;
    const { rowId, columnId, text } = editing;
    editing = null;
    apply(commitCell(kind, rowId, columnId, text, ctx, dryRun), "Edit table cell");
  }

  function choose(row: SheetRow, column: SheetColumn, value: string) {
    pick(row.id, column.id, false);
    if (column.select === "material" || column.select === "size") {
      const next = { ...pending[row.id], [column.id]: value };
      const size = next.size ?? row.values.size ?? "";
      const material = next.material ?? row.values.material ?? "";
      pending = { ...pending, [row.id]: next };
      const sizeReady = normalizeSize(size) != null;
      const materialReady = normalizeMaterial(material) != null;
      if (!sizeReady || !materialReady) {
        errors = [{ rowId: row.id, columnId: column.id, message: "Choose a built-in size and material." }];
        return;
      }
      pending = { ...pending, [row.id]: {} };
      apply(commitWrites(kind, row.id, { size, material }, ctx, dryRun), "Edit table cell");
      return;
    }
    apply(commitCell(kind, row.id, column.id, value, ctx, dryRun), "Edit table cell");
  }

  function apply(planned: { ok: true; commands: CommandRequest[] } | { ok: false; errors: CellError[] }, summary: string) {
    if (!planned.ok) {
      errors = planned.errors;
      return;
    }
    const reason = commit(planned.commands, summary);
    errors = reason ? [{ rowId: selection.active?.rowId ?? "", columnId: selection.active?.columnId ?? "", message: reason }] : [];
  }

  function onPaste(event: ClipboardEvent) {
    if (locked) return;
    const text = event.clipboardData?.getData("text/plain") ?? "";
    if (!text) return;
    event.preventDefault();
    apply(planPaste(kind, shown, columns, selection, text, ctx, dryRun), "Paste table cells");
  }

  function fillDown(extraRows = 0) {
    if (locked) return;
    apply(planFillDown(kind, shown, columns, selection, ctx, dryRun, extraRows), "Fill table cells down");
  }

  function onKey(event: KeyboardEvent) {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "d") {
      event.preventDefault();
      fillDown();
      return;
    }
    if (editing) {
      if (event.key === "Escape") {
        event.preventDefault();
        editing = null;
      }
      if (event.key === "Enter") {
        event.preventDefault();
        finishEdit();
      }
      return;
    }
    if (!selection.active) return;
    const rowIds = shown.map((row) => row.id);
    const columnIds = columns.map((column) => column.id);
    let r = rowIds.indexOf(selection.active.rowId);
    let c = columnIds.indexOf(selection.active.columnId);
    if (event.key === "ArrowDown") r = Math.min(rowIds.length - 1, r + 1);
    else if (event.key === "ArrowUp") r = Math.max(0, r - 1);
    else if (event.key === "ArrowRight") c = Math.min(columnIds.length - 1, c + 1);
    else if (event.key === "ArrowLeft") c = Math.max(0, c - 1);
    else if (event.key === "Enter" || event.key === "F2") {
      const row = shown.find((item) => item.id === selection.active!.rowId);
      const column = columns.find((item) => item.id === selection.active!.columnId);
      if (row && column) startEdit(row, column);
      event.preventDefault();
      return;
    } else return;
    event.preventDefault();
    pick(rowIds[r]!, columnIds[c]!, event.shiftKey);
  }

  function filterValue(columnId: string): string {
    return String(view.columnFilters.find((item) => item.id === columnId)?.value ?? "");
  }

  function sortMark(columnId: string): string {
    const current = view.sorting.find((item) => item.id === columnId);
    if (!current) return "";
    return current.desc ? " ↓" : " ↑";
  }

  function inRange(rowId: string, columnId: string): boolean {
    return range.rowIds.includes(rowId) && range.columnIds.includes(columnId);
  }

  function beginFill(event: PointerEvent, rowId: string) {
    event.preventDefault();
    event.stopPropagation();
    fillTo = rowId;
    window.addEventListener("pointerup", endFill, { once: true });
  }

  function endFill() {
    const target = fillTo;
    fillTo = null;
    if (!target || !selection.active) return;
    const ids = shown.map((row) => row.id);
    const from = ids.indexOf(selection.active.rowId);
    const to = ids.indexOf(target);
    if (to > from) fillDown(to - (range.rowIds.length > 1 ? ids.indexOf(range.rowIds[range.rowIds.length - 1]!) : from));
  }

  function selectValue(row: SheetRow, column: SheetColumn): string {
    const pendingValue = column.select === "material" || column.select === "size" ? pending[row.id]?.[column.select] : undefined;
    const current = pendingValue ?? row.values[column.id] ?? "";
    if (column.select === "material") {
      if (current === "Entered size") return "Entered size";
      const match = choicesFor(column, row, ctx).find((choice) => choice.label === current || choice.value === current);
      return match?.value ?? current;
    }
    if (column.select === "size") {
      const match = choicesFor(column, row, ctx).find((choice) => choice.label === current || choice.value === current);
      return match?.value ?? current;
    }
    return current;
  }
</script>

<div
  class="sheet"
  bind:this={sheet}
  tabindex="0"
  role="grid"
  aria-label={`${kind} table`}
  onpaste={onPaste}
  onkeydown={onKey}
>
  <div class="table-wrap">
    <table>
      <thead>
        <tr>
          {#each columns as column (column.id)}
            <th>
              <button type="button" class="sort" onclick={() => (view = { ...view, sorting: cycleSort(view.sorting, column.id) })}>
                {column.header}{sortMark(column.id)}
              </button>
              <input
                aria-label={`Filter ${column.header}`}
                value={filterValue(column.id)}
                oninput={(event) => (view = { ...view, columnFilters: setFilter(view.columnFilters, column.id, event.currentTarget.value) })}
              />
            </th>
          {/each}
        </tr>
      </thead>
      <tbody>
        {#each shown as row (row.id)}
          <tr class:selected={range.rowIds.includes(row.id)}>
            {#each columns as column (column.id)}
              {@const active = selection.active?.rowId === row.id && selection.active?.columnId === column.id}
              {@const problem = errorAt(row.id, column.id)}
              <td
                class:active
                class:range={inRange(row.id, column.id)}
                class:invalid={problem !== ""}
                role="gridcell"
                aria-selected={inRange(row.id, column.id)}
                onclick={(event) => {
                  pick(row.id, column.id, event.shiftKey);
                  sheet?.focus({ preventScroll: true });
                }}
                ondblclick={() => startEdit(row, column)}
                onpointerenter={() => {
                  if (fillTo) fillTo = row.id;
                }}
              >
                {#if column.select && column.editable && !locked}
                  <select
                    aria-label={`${row.id} ${column.header}`}
                    value={selectValue(row, column)}
                    onchange={(event) => choose(row, column, event.currentTarget.value)}
                  >
                    {#if selectValue(row, column) === "Entered size"}<option value="Entered size">Entered size</option>{/if}
                    {#if !selectValue(row, column)}<option value="">Choose</option>{/if}
                    {#each choicesFor(column, { ...row, values: { ...row.values, size: pending[row.id]?.size ?? row.values.size, material: pending[row.id]?.material ?? row.values.material } }, ctx) as choice (choice.value)}
                      <option value={choice.value}>{choice.label}</option>
                    {/each}
                  </select>
                {:else if editing && editing.rowId === row.id && editing.columnId === column.id}
                  <input
                    use:focusEdit
                    value={editing.text}
                    disabled={locked}
                    inputmode={column.id === "id" || column.id === "comment" ? "text" : "decimal"}
                    oninput={(event) => (editing = { ...editing!, text: event.currentTarget.value })}
                    onblur={finishEdit}
                  />
                {:else}
                  <span>{row.values[column.id] || "—"}</span>
                {/if}
                {#if active && !locked}
                  <button type="button" class="fill" aria-label="Fill down" onpointerdown={(event) => beginFill(event, row.id)}></button>
                {/if}
              </td>
            {/each}
          </tr>
        {/each}
      </tbody>
    </table>
  </div>
  {#if shown.length === 0}<p class="note">No rows match this filter.</p>{/if}
  {#each errors as item, i (`${item.rowId}:${item.columnId}:${i}`)}
    <p class="problem" role="alert">{item.rowId ? `${item.rowId} ${item.columnId}: ` : ""}{item.message}</p>
  {/each}
  <p class="note">Paste from Excel, fill down with Ctrl+D or the fill handle. Sort and filter change the view only.</p>
</div>

<style>
  .sheet { outline: none; margin: 0.6rem 0 1rem; }
  .sheet:focus-visible { box-shadow: 0 0 0 2px #1f5a7a; }
  th { vertical-align: bottom; }
  th input { display: block; width: 100%; min-width: 4.5rem; margin-top: 0.25rem; font: inherit; font-size: 0.8rem; }
  .sort { font: inherit; font-weight: 650; background: transparent; border: 0; padding: 0; }
  td { position: relative; min-width: 4.5rem; cursor: cell; }
  td.range { background: #f3e2d4; }
  td.active { outline: 2px solid #1f5a7a; outline-offset: -2px; }
  td.invalid { background: #fbe3df; }
  td input, td select { font: inherit; width: 100%; min-width: 8.5rem; }
  td select { min-width: 9.5rem; }
  .fill {
    position: absolute;
    right: 0;
    bottom: 0;
    width: 0.55rem;
    height: 0.55rem;
    padding: 0;
    background: #1f5a7a;
    border: 0;
    cursor: crosshair;
  }
  .problem { display: block; color: #a11d1d; font-size: 0.78rem; white-space: normal; }
  .note { font-size: 0.88rem; color: #57514a; margin: 0.35rem 0; }
</style>
