<!-- SPDX-License-Identifier: GPL-3.0-only -->
<script lang="ts">
  import { ANNEX_MARK } from "../library/offered-values.ts";
  import { gatherQuestion, isSplit } from "../schema/split.ts";
  /**
   * Spreadsheet grid. TanStack Table owns sort and filter view state.
   * Cell edits, paste and fill-down go through the command core.
   */
  import { TABLE_HELP } from "../library/help.ts";
  import type { CommandRequest } from "../commands/dispatch.ts";
  import { tick } from "svelte";
  import {
    cableDraft,
    choicesFor,
    commitCell,
    commitWrites,
    drawingSelectionFromSheet,
    planFillDown,
    planPaste,
    rangeOf,
    selectCell,
    sheetRowsFromDrawing,
    unchanged,
    type CellError,
    type DryRun,
    type SheetContext,
    type SheetSelection,
  } from "./tables/sheet.ts";
  import { columnsFor, type SheetColumn, type SheetRow, type TableKind } from "./tables/rows.ts";
  import { cycleSort, setFilter, visibleRows, type SheetViewState } from "./tables/view.ts";
  import { conduitDraft, resolveConduitType } from "./tables/cascade.ts";
  import type { Selection } from "./model.ts";

  interface Props {
    kind: TableKind;
    rows: SheetRow[];
    units: "us" | "si";
    locked: boolean;
    ctx: SheetContext;
    drawing: Selection | null;
    /** Rows with an AI change nobody has reviewed. */
    changed: string[];
    circuits: SheetContext["circuits"];
    dryRun: DryRun;
    commit: (commands: CommandRequest[], summary: string) => string | null;
    ondrawing: (selection: Selection | null) => void;
  }
  let { kind, rows, units, locked, ctx, drawing, changed, circuits, dryRun, commit, ondrawing }: Props = $props();

  let columns = $derived(columnsFor(kind, units));
  let view = $state<SheetViewState>({ sorting: [], columnFilters: [] });
  let shown = $derived(visibleRows(rows, columns, view));
  let selection = $state<SheetSelection>({ table: kind, active: null, anchor: null });
  let editing = $state<{ rowId: string; columnId: string; text: string } | null>(null);
  let errors = $state<CellError[]>([]);
  let fillTo = $state<string | null>(null);
  let drawingKey = $state("");
  /** Dropdown choices that do not make a whole conduit or cable yet, by row. Nothing is written until they do. */
  let pending = $state<Record<string, Record<string, string>>>({});
  let sheet = $state<HTMLDivElement | null>(null);

  let range = $derived(rangeOf(selection, shown, columns));
  let linked = $derived(sheetRowsFromDrawing(kind, drawing, rows, circuits));

  $effect(() => {
    // A message about a refused entry is out of date once the project has changed.
    void ctx;
    errors = [];
  });

  const keyOf = (item: Selection | null) => (item ? `${item.kind}:${item.id}:${(item.ids ?? [item.id]).join(",")}` : "");

  $effect(() => {
    const key = keyOf(drawing);
    if (key === drawingKey) return;
    drawingKey = key;
    if (linked.length === 0) return;
    const active = drawing && linked.includes(drawing.id) ? drawing.id : linked[linked.length - 1]!;
    // Rows that are not next to each other here stay highlighted, but only one is selected for paste and fill.
    const places = linked.map((id) => shown.findIndex((row) => row.id === id));
    const together = !places.includes(-1) && Math.max(...places) - Math.min(...places) === places.length - 1;
    const far = active === linked[0] ? linked[linked.length - 1]! : linked[0]!;
    const columnId = selection.active?.columnId ?? columns[0]?.id ?? "id";
    selection = {
      table: kind,
      active: { rowId: active, columnId },
      anchor: { rowId: together ? far : active, columnId },
    };
  });

  function errorAt(rowId: string, columnId: string): string {
    return errors.find((item) => item.rowId === rowId && item.columnId === columnId)?.message
      ?? errors.find((item) => item.rowId === rowId && item.columnId === "")?.message
      ?? "";
  }

  function pick(rowId: string, columnId: string, extend: boolean) {
    selection = selectCell(kind, { rowId, columnId }, extend, selection);
    const next = drawingSelectionFromSheet(kind, rangeOf(selection, shown, columns).rowIds, rowId);
    // The drawing hands this back, and it must not replace the cell range.
    drawingKey = keyOf(next);
    ondrawing(next);
    errors = [];
  }

  function startEdit(row: SheetRow, column: SheetColumn) {
    if (locked || !column.editable || column.select) return;
    editing = { rowId: row.id, columnId: column.id, text: valueOf(row, column.id) };
  }

  function focusEdit(node: HTMLInputElement) {
    node.focus({ preventScroll: true });
    node.select();
  }

  function finishEdit() {
    if (!editing) return;
    const { rowId, columnId, text } = editing;
    editing = null;
    const row = rows.find((item) => item.id === rowId);
    if (kind === "cables" && pending[rowId]) {
      draft(rowId, { ...pending[rowId], [columnId]: text });
      return;
    }
    if (unchanged(row, columnId, text)) return;
    apply(commitCell(kind, rowId, columnId, text, ctx, dryRun), "Edit table cell");
  }

  function valueOf(row: SheetRow, columnId: string): string {
    return pending[row.id]?.[columnId] ?? row.values[columnId] ?? "";
  }

  function withPending(row: SheetRow): SheetRow {
    return pending[row.id] ? { ...row, values: { ...row.values, ...pending[row.id] } } : row;
  }

  function discard(rowId: string) {
    const { [rowId]: _, ...rest } = pending;
    pending = rest;
    errors = [];
  }

  function pendingHint(rowId: string): string {
    const held = pending[rowId]!;
    if (kind !== "cables") return "Choose a size and a material from the lists.";
    if (held.libraryId) return "";
    const next = columns.find((column) => column.select && column.id !== "libraryId" && !held[column.id]);
    return next ? `Choose ${next.header.toLowerCase()}.` : "More than one library row fits, so choose the library id.";
  }

  /** Writes a dropdown choice once it names one conduit type or one cable, and holds it until then. */
  function draft(rowId: string, next: Record<string, string>) {
    const ready = kind === "cables" ? Boolean(next.libraryId) : resolveConduitType(next.size ?? "", next.material ?? "", ctx.conduitTypes).ok;
    const writes = kind === "cables" ? Object.fromEntries(Object.entries(next).filter(([key]) => ["libraryId", "insulationRho", "jacketRho", "shieldRdc20"].includes(key))) : next;
    errors = [];
    const planned = ready ? commitWrites(kind, rowId, writes, ctx, dryRun) : null;
    if (planned?.ok) {
      discard(rowId);
      apply(planned, "Edit table cell");
      return;
    }
    pending = { ...pending, [rowId]: next };
    if (planned) errors = planned.errors;
  }

  /** One click selects the cell, as in a spreadsheet. A second click, or one on the arrow, opens the list. */
  function pressSelect(event: MouseEvent, rowId: string, columnId: string) {
    const node = event.currentTarget as HTMLSelectElement;
    const active = selection.active?.rowId === rowId && selection.active.columnId === columnId;
    const onArrow = event.clientX > node.getBoundingClientRect().right - 22;
    if (!event.shiftKey && (active || onArrow)) return;
    event.preventDefault();
  }

  async function choose(row: SheetRow, column: SheetColumn, node: HTMLSelectElement) {
    const { value } = node;
    pick(row.id, column.id, false);
    if (column.select === "material" || column.select === "size") {
      draft(row.id, conduitDraft({ size: valueOf(row, "size"), material: valueOf(row, "material") }, column.select, value, ctx.conduitTypes));
    } else if (kind === "cables") {
      const next = cableDraft(withPending(row), column.id, value);
      if (next) draft(row.id, { ...pending[row.id], ...next });
    } else apply(commitCell(kind, row.id, column.id, value, ctx, dryRun), "Edit table cell");
    // The list goes back to what the project holds when the choice is refused.
    await tick();
    const now = rows.find((item) => item.id === row.id);
    if (now && node.isConnected) node.value = selectValue(now, column);
  }

  function apply(planned: { ok: true; commands: CommandRequest[] } | { ok: false; errors: CellError[] }, summary: string) {
    if (!planned.ok) {
      errors = planned.errors;
      return;
    }
    if (planned.commands.length === 0) {
      errors = [];
      return;
    }
    const gathered = planned.commands.flatMap((command) => (command.command === "circuit.move" && command.phase == null ? circuits.filter((item) => item.id === command.id && isSplit(item)) : []));
    if (gathered.length > 0 && !window.confirm(gathered.map((item) => gatherQuestion(item, planned.commands.find((command) => command.id === item.id)!.conduitId!)).join("\n"))) {
      errors = [];
      return;
    }
    const reason = commit(planned.commands, summary);
    errors = reason ? [{ rowId: selection.active?.rowId ?? "", columnId: selection.active?.columnId ?? "", message: reason }] : [];
  }

  /** Text typed or pasted into a filter or an open cell belongs to that box, not to the cells. */
  const inTextBox = (event: Event) => event.target instanceof HTMLInputElement;

  function onPaste(event: ClipboardEvent) {
    if (locked || inTextBox(event)) return;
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
    if (inTextBox(event) && !editing) return;
    if (!editing && (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "d") {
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
    if (event.key === "Escape" && event.target instanceof HTMLSelectElement) {
      event.preventDefault();
      sheet?.focus({ preventScroll: true });
      return;
    }
    // Dropdowns and buttons use these keys themselves.
    if (!selection.active || event.target instanceof HTMLSelectElement || event.target instanceof HTMLButtonElement) return;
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
      if (column?.select) sheet?.querySelector<HTMLSelectElement>("td.active select")?.focus();
      else if (row && column) startEdit(row, column);
      event.preventDefault();
      return;
    } else return;
    event.preventDefault();
    pick(rowIds[r]!, columnIds[c]!, event.shiftKey);
  }

  /** A new order or filter would change which rows lie between two cells, so only the active cell stays selected. */
  function setView(next: SheetViewState) {
    view = next;
    selection = { ...selection, anchor: selection.active };
  }

  function filterValue(columnId: string): string {
    return String(view.columnFilters.find((item) => item.id === columnId)?.value ?? "");
  }

  function ariaSort(columnId: string): "ascending" | "descending" | "none" {
    const current = view.sorting.find((item) => item.id === columnId);
    return !current ? "none" : current.desc ? "descending" : "ascending";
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
    const current = valueOf(row, column.id);
    if (column.select === "material") {
      if (current === "Entered size") return "Entered size";
      const match = choicesFor(column, withPending(row), ctx).find((choice) => choice.label === current || choice.value === current);
      return match?.value ?? current;
    }
    if (column.select === "size") {
      const match = choicesFor(column, withPending(row), ctx).find((choice) => choice.label === current || choice.value === current);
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
    <table role="presentation">
      <thead role="rowgroup">
        <tr role="row">
          {#each columns as column (column.id)}
            <th role="columnheader" aria-sort={ariaSort(column.id)} data-tip={TABLE_HELP[kind][column.id]}>
              <button type="button" class="sort" onclick={() => setView({ ...view, sorting: cycleSort(view.sorting, column.id) })}>
                <span class="tip">{column.header}</span>{sortMark(column.id)}
              </button>
              <input
                aria-label={`Filter ${column.header}`}
                value={filterValue(column.id)}
                oninput={(event) => setView({ ...view, columnFilters: setFilter(view.columnFilters, column.id, event.currentTarget.value) })}
              />
            </th>
          {/each}
        </tr>
      </thead>
      <tbody role="rowgroup">
        {#each shown as row (row.id)}
          <tr role="row" class:selected={range.rowIds.includes(row.id) || linked.includes(row.id)} class:pending={pending[row.id] != null}>
            {#each columns as column (column.id)}
              {@const active = selection.active?.rowId === row.id && selection.active?.columnId === column.id}
              {@const problem = errorAt(row.id, column.id)}
              <td
                class:active
                class:range={inRange(row.id, column.id)}
                class:invalid={problem !== ""}
                role="gridcell"
                aria-selected={inRange(row.id, column.id)}
                onmousedown={(event) => {
                  // The browser would mark the text between the two cells.
                  if (event.shiftKey && !(event.target instanceof HTMLInputElement)) event.preventDefault();
                }}
                onclick={(event) => {
                  // Clicks inside an open box or a dropdown belong to it.
                  if (event.target instanceof HTMLInputElement) return;
                  pick(row.id, column.id, event.shiftKey);
                  if (event.target instanceof HTMLSelectElement && document.activeElement === event.target) return;
                  sheet?.focus({ preventScroll: true });
                }}
                ondblclick={() => startEdit(row, column)}
                onpointerenter={() => {
                  if (fillTo) fillTo = row.id;
                }}
              >
                {#if column.select && column.editable && !locked}
                  <select
                    tabindex="-1"
                    data-tip={TABLE_HELP[kind][column.id]}
                    aria-label={`${row.id} ${column.header}`}
                    value={selectValue(row, column)}
                    onmousedown={(event) => pressSelect(event, row.id, column.id)}
                    onchange={(event) => void choose(row, column, event.currentTarget)}
                  >
                    {#if selectValue(row, column) === "Entered size"}<option value="Entered size">Entered size</option>{/if}
                    {#if !selectValue(row, column)}<option value="">Choose</option>{/if}
                    {#each choicesFor(column, withPending(row), ctx) as choice (choice.value)}
                      <option value={choice.value}>{choice.label}</option>
                    {/each}
                  </select>
                {:else if editing && editing.rowId === row.id && editing.columnId === column.id}
                  <input
                    data-tip={TABLE_HELP[kind][column.id]}
                    use:focusEdit
                    value={editing.text}
                    disabled={locked}
                    inputmode={column.id === "id" || column.id === "comment" ? "text" : "decimal"}
                    oninput={(event) => (editing = { ...editing!, text: event.currentTarget.value })}
                    onblur={finishEdit}
                  />
                {:else}
                  <span>{valueOf(row, column.id) || row.empty?.[column.id] || "—"}</span>{#if row.marked?.includes(column.id) && pending[row.id] == null}<sup>{ANNEX_MARK}</sup>{/if}{#if column === columns[0] && changed.includes(row.id)}<span class="ai">AI change</span>{/if}
                {/if}
                {#if active && !locked}
                  <button type="button" class="fill" tabindex="-1" aria-label="Fill down" onpointerdown={(event) => beginFill(event, row.id)}></button>
                {/if}
              </td>
            {/each}
          </tr>
        {/each}
      </tbody>
    </table>
  </div>
  {#each Object.keys(pending) as id (id)}
    <p class="hint" role="status">{id}: this choice is not complete, so nothing has changed yet. {pendingHint(id)} <button type="button" onclick={() => discard(id)}>Discard</button></p>
  {/each}
  {#if shown.length === 0}<p class="note">No rows match this filter.</p>{/if}
  {#each errors as item, i (`${item.rowId}:${item.columnId}:${i}`)}
    <p class="problem" role="alert">{item.rowId ? `${[item.rowId, columns.find((column) => column.id === item.columnId)?.header].filter(Boolean).join(" ")}: ` : ""}{item.message}</p>
  {/each}
  <p class="note">Paste from Excel, fill down with Ctrl+D or the square at the corner of the cell. Click a list once to select its cell and again to open it, or click its arrow. Sort and filter change the view only.</p>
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
  tr.pending select { border-style: dashed; }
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
