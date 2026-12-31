<!-- SPDX-License-Identifier: GPL-3.0-only -->
<script lang="ts">
  /** The project's own cable rows: CSV in and out, pasted rows, and one row at a time. */
  import { COLUMN_HELP } from "../library/help.ts";
  import type { CommandRequest, CommandResponse } from "../commands/dispatch.ts";
  import { cellText, checkVendorRow, GROUND_COLUMNS, metricName, projectCables, readVendorCsv, VENDOR_COLUMNS, type CellIssue } from "../library/vendor-csv.ts";
  import Field from "./Field.svelte";
  import type { Edit } from "./edit-types.ts";

  interface Props {
    raw: unknown;
    units: "us" | "si";
    locked: boolean;
    edit: Edit;
    /** A command that answers and changes nothing. */
    ask: (request: CommandRequest) => CommandResponse;
    download: (name: string, text: string) => void;
  }
  let { raw, units, locked, edit, ask, download }: Props = $props();

  let input = $state<HTMLInputElement | null>(null);
  let pasted = $state("");
  let replace = $state(false);
  let problem = $state("");
  let report = $state.raw<CellIssue[]>([]);
  let openId = $state<string | null>(null);
  let newId = $state("");

  let rows = $derived(projectCables(raw).map((row) => ({ row, id: row.type_id ?? "", check: checkVendorRow(row) })));
  let open = $derived(rows.find((item) => item.id === openId) ?? null);
  /** The ground columns stand after the overall diameter, and only for a cable that can have a ground inside. */
  let shownColumns = $derived.by(() => {
    const ground = VENDOR_COLUMNS.filter((column) => GROUND_COLUMNS.includes(column.name));
    const inside = !open || open.row.cores !== "1" ? ground : ground.filter((column) => cellText(open!.row, column));
    return VENDOR_COLUMNS.slice(1).filter((column) => !ground.includes(column)).flatMap((column) => (column.name === "overall_od_in" ? [column, ...inside] : [column]));
  });
  const nameHere = (column: (typeof VENDOR_COLUMNS)[number]) => (units === "si" ? metricName(column) : column.name);

  function read(csv: string): boolean {
    report = readVendorCsv(csv).issues;
    problem = edit({ command: "cable.add", csv, replace }) ?? "";
    return !problem;
  }

  function onFile(event: Event) {
    const file = (event.currentTarget as HTMLInputElement).files?.[0];
    if (!file) return;
    file.text().then(read, () => (problem = `${file.name} could not be read.`));
    (event.currentTarget as HTMLInputElement).value = "";
  }

  function give(template: boolean) {
    const done = ask({ command: "cable.export", template, units });
    if (done.csv) download(done.csv.fileName, done.csv.text);
    else problem = done.errors.map((issue) => issue.message).join(" ");
  }
</script>

<details class="library">
  <summary>Project cable types{rows.length ? ` (${rows.length})` : ""}</summary>
  <p class="note">Vendor cables that are not built in. They are saved in the project file. Enter only values printed on a cited data sheet. A row without its source, or without a second person's check, stays a draft.</p>
  <div class="actions">
    <button type="button" disabled={locked} onclick={() => input?.click()}>Import CSV</button>
    <input bind:this={input} type="file" accept=".csv,text/csv" hidden onchange={onFile} />
    <button type="button" disabled={rows.length === 0} onclick={() => give(false)}>Export CSV</button>
    <button type="button" onclick={() => give(true)}>Blank template</button>
    <label data-tip="replaceRows"><input type="checkbox" bind:checked={replace} /> <span class="tip">Replace rows with the same type_id</span></label>
  </div>
  <label class="paste" data-tip="pasteRows"><span class="tip">Paste rows from a spreadsheet, with or without the header</span>
    <textarea rows="3" bind:value={pasted} disabled={locked}></textarea>
  </label>
  <button type="button" disabled={locked || !pasted.trim()} onclick={() => { if (read(pasted)) pasted = ""; }}>Add pasted rows</button>
  <form onsubmit={(event) => { event.preventDefault(); problem = edit({ command: "cable.add", row: { type_id: newId } }) ?? ""; if (!problem) { openId = newId.trim(); newId = ""; } }}>
    <label data-tip="newCableRow"><span class="tip">New row</span> <input bind:value={newId} placeholder="type_id" disabled={locked} /></label>
    <button type="submit" disabled={locked || !newId.trim()}>Add empty row</button>
  </form>
  {#if problem}<p class="problem" role="alert">{problem}</p>{/if}
  {#if report.length > 0}
    <h4>Last import</h4>
    <div class="table-wrap scroll">
      <table>
        <thead><tr><th>Line</th><th>Row</th><th>Column</th><th>Message</th></tr></thead>
        <tbody>{#each report as issue, i (i)}<tr><td>{issue.line}</td><td>{issue.typeId}</td><td>{issue.column}</td><td class="wrap">{issue.message}</td></tr>{/each}</tbody>
      </table>
    </div>
  {/if}
  {#if rows.length > 0}
    <div class="table-wrap scroll">
      <table>
        <thead><tr><th>type_id</th><th>Status</th><th>Source</th><th></th></tr></thead>
        <tbody>
          {#each rows as { row, id, check } (id)}
            <tr>
              <td>{id}</td>
              <td class:problem={check.errors.length > 0}>{check.errors.length ? `Not usable, ${check.errors.length} to fix` : check.status}</td>
              <td class="wrap">{[row.vendor, row.product, row.catalog_number].filter(Boolean).join(" · ") || "No source"}</td>
              <td><button type="button" aria-expanded={openId === id} onclick={() => (openId = openId === id ? null : id)}>{openId === id ? "Close" : "Edit"}</button></td>
            </tr>
          {/each}
        </tbody>
      </table>
    </div>
  {/if}
  {#if open}
    <h4>{open.id}</h4>
    {#each [...open.check.errors, ...open.check.notes] as issue, i (i)}<p class={i < open.check.errors.length ? "problem" : "note"}>{issue.column}: {issue.message}</p>{/each}
    <div class="grid">
      {#each shownColumns as column (column.name)}
        {@const kept = open.row[metricName(column)] !== undefined && open.row[column.name] === undefined ? metricName(column) : open.row[column.name] !== undefined ? column.name : nameHere(column)}
        {@const value = cellText(open.row, column)}
        {#if column.options}
          <label data-tip={COLUMN_HELP[column.name]}><span class="tip">{column.name}</span>
            <select {value} disabled={locked} onchange={(event) => { const box = event.currentTarget; problem = edit({ command: "cable.update", id: open!.id, row: { [column.name]: box.value } }) ?? ""; if (problem) box.value = value; }}>
              <option value=""></option>
              {#each column.options as option (option)}<option value={option}>{option}</option>{/each}
            </select>
          </label>
        {:else}
          <Field tip={COLUMN_HELP[column.name]!} label={kept} numeric={!["text", "date"].includes(column.kind)} {value} disabled={locked} oncommit={(text) => edit({ command: "cable.update", id: open!.id, row: { [kept]: text } })} />
        {/if}
      {/each}
    </div>
    <p class="note">A changed value takes away the second check. Circuits that already use this row keep the values they were given.</p>
  {/if}
</details>

<style>
  .library { margin: 1rem 0; }
  .actions, form { display: flex; flex-wrap: wrap; gap: 0.5rem; align-items: center; margin: 0.6rem 0; }
  .paste { display: grid; gap: 0.2rem; }
  textarea { font: inherit; width: 100%; }
  .scroll { max-height: 18rem; overflow: auto; padding: 0 1.1rem 1.1rem 0; margin: 0.6rem 0; }
  .wrap { white-space: normal; min-width: 10rem; }
  .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(9rem, 1fr)); gap: 0.5rem; align-items: start; }
</style>
