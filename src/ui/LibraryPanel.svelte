<!-- SPDX-License-Identifier: GPL-3.0-only -->
<script lang="ts">
  /** The conduit and spacer rows with their citations. A copy becomes a project row that can be edited. */
  import { sizeText } from "../library/conduits.ts";
  import type { CommandRequest, CommandResponse } from "../commands/dispatch.ts";
  import { readConduitCsv } from "../library/conduit-csv.ts";
  import type { CellIssue } from "../library/vendor-csv.ts";
  import { LIBRARY_HELP } from "../library/help.ts";
  import { allConduitTypes, allSpacers, projectConduitTypes, projectRows } from "../library/project-library.ts";
  import { listSpacers } from "../library/spacers.ts";
  import Field from "./Field.svelte";
  import { shown, type Edit } from "./edit-types.ts";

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

  let vendor = $state("");
  let tradeSize = $state("");
  let problem = $state("");
  let input = $state<HTMLInputElement | null>(null);
  let pasted = $state("");
  let replace = $state(false);
  let imported = $state("");
  let report = $state.raw<CellIssue[]>([]);
  let openId = $state<string | null>(null);
  let types = $derived(allConduitTypes(raw));
  let own = $derived(new Set(projectConduitTypes(raw).map((item) => item.id)));
  let all = $derived(allSpacers(raw));
  let spacers = $derived(listSpacers(all, { vendor: vendor || undefined, tradeSize: tradeSize || undefined }));

  const CONDUIT_FIELDS = [["materialLabel", "Material", false], ["tradeSize", "Trade size", false], ["odIn", "OD (in)", true], ["wallIn", "Wall (in)", true], ["source", "Source", false]] as const;
  const SPACER_FIELDS = [["vendor", "Vendor", false], ["partBase", "Part", false], ["tradeSize", "Trade size", false], ["odIn", "Conduit OD (in)", true], ["separationIn", "Separation (in)", true], ["baseToCentreIn", "Trench bottom to center (in)", true], ["source", "Source", false]] as const;

  function send(request: Parameters<Edit>[0]) {
    problem = edit(request) ?? "";
  }

  function read(csv: string): boolean {
    const found = readConduitCsv(csv);
    report = found.issues;
    send({ command: "conduitType.add", csv, replace });
    imported = problem ? "" : `${found.rows.length} conduit ${found.rows.length === 1 ? "type was" : "types were"} added. Choose Project types when you add a conduit.`;
    return !problem;
  }

  function onFile(event: Event) {
    const box = event.currentTarget as HTMLInputElement;
    const file = box.files?.[0];
    if (!file) return;
    file.text().then(read, () => (problem = `${file.name} could not be read.`));
    box.value = "";
  }

  function give(template: boolean) {
    const done = ask({ command: "conduitType.export", template, units });
    if (done.csv) download(done.csv.fileName, done.csv.text);
    else problem = done.errors.map((issue) => issue.message).join(" ");
  }
</script>

<details class="library">
  <summary>Conduit and spacer libraries</summary>
  <p class="note">Built-in rows are read-only. A copy is saved in the project file and can be edited. A cited value names its source; a project row with no source is marked EXAMPLE DATA.</p>
  {#if problem}<p class="problem" role="alert">{problem}</p>{/if}

  <h3>Conduit types</h3>
  <p class="note">The built-in PVC and steel types have a wall thermal resistivity. For a project type that is not metal, enter it on the conduit.</p>
  <div class="actions">
    <button type="button" disabled={locked} onclick={() => input?.click()}>Import conduit CSV</button>
    <input bind:this={input} type="file" accept=".csv,text/csv" hidden aria-label="Conduit CSV file" onchange={onFile} />
    <button type="button" disabled={own.size === 0} onclick={() => give(false)}>Export conduit CSV</button>
    <button type="button" onclick={() => give(true)}>Blank conduit template</button>
    <label class="check" data-tip="replaceConduits"><input type="checkbox" bind:checked={replace} /> <span class="tip">Replace conduit types with the same type_id</span></label>
  </div>
  <label class="paste" data-tip="pasteConduits"><span class="tip">Paste conduit rows from a spreadsheet, with or without the header</span>
    <textarea rows="2" bind:value={pasted} disabled={locked}></textarea>
  </label>
  <button type="button" disabled={locked || !pasted.trim()} onclick={() => { if (read(pasted)) pasted = ""; }}>Add pasted conduit rows</button>
  {#if imported}<p role="status">{imported}</p>{/if}
  {#if report.length > 0}
    <h4>Last import</h4>
    <div class="table-wrap scroll">
      <table>
        <thead><tr><th>Line</th><th>Row</th><th>Column</th><th>Message</th></tr></thead>
        <tbody>{#each report as issue, i (i)}<tr><td>{issue.line}</td><td>{issue.typeId}</td><td>{issue.column}</td><td class="notes">{issue.message}</td></tr>{/each}</tbody>
      </table>
    </div>
  {/if}
  <div class="table-wrap scroll">
    <table>
      <thead><tr><th>Type</th><th>OD (in)</th><th>Wall</th><th>ID</th><th>Source</th><th></th></tr></thead>
      <tbody>
        {#each types as type (type.id)}
          <tr>
            <td>{sizeText(type)} {type.materialLabel}{own.has(type.id) ? " (project)" : ""}</td><td>{type.odIn}</td><td>{type.wallIn}</td><td>{(type.odIn - 2 * type.wallIn).toFixed(3)}</td>
            <td class="notes">{type.source || "EXAMPLE DATA"}</td>
            <td><button type="button" disabled={locked} aria-label={`Copy ${type.id} to the project`} onclick={() => send({ command: "conduitType.add", copyOf: type.id })}>Copy</button>{#if own.has(type.id)} <button type="button" aria-label={`Edit ${type.id}`} aria-expanded={openId === type.id} onclick={() => (openId = openId === type.id ? null : type.id)}>{openId === type.id ? "Close" : "Edit"}</button>{/if}</td>
          </tr>
        {/each}
      </tbody>
    </table>
  </div>
  <!-- A row that cannot be used is always open, because it is not in the table. The key is not the row itself: an edit replaces the row, and the box in use would lose the cursor. -->
  {#each projectRows(raw, "conduitTypes").filter((row) => shown(row.id) === openId || !own.has(shown(row.id))) as row, i (`${shown(row.id)}|${i}`)}
    <fieldset disabled={locked}>
      <legend>Project type {shown(row.id)}</legend>
      <div class="grid">
        {#each CONDUIT_FIELDS as [key, label, numeric] (key)}
          <Field tip={LIBRARY_HELP[key]} {label} {numeric} value={shown(row[key])} disabled={locked} oncommit={(text) => edit({ command: "conduitType.update", id: shown(row.id), row: { [key]: text } })} />
        {/each}
      </div>
      <label class="check" data-tip="metallicType"><input type="checkbox" checked={row.metallic !== false} onchange={(event) => send({ command: "conduitType.update", id: shown(row.id), row: { metallic: event.currentTarget.checked } })} /> <span class="tip">Metallic</span></label>
      <p class="note">Conduits already placed keep the size they were placed with.</p>
    </fieldset>
  {/each}

  <h3>Duct spacers</h3>
  <p class="filters">
    <label data-tip="spacerVendor"><span class="tip">Vendor</span> <select bind:value={vendor}><option value="">All</option>{#each [...new Set(all.map((row) => row.vendor))] as name (name)}<option value={name}>{name}</option>{/each}</select></label>
    <label data-tip="tradeSize"><span class="tip">Trade size</span> <select bind:value={tradeSize}><option value="">All</option>{#each [...new Set(all.map((row) => row.tradeSize))] as size (size)}<option value={size}>{size} in</option>{/each}</select></label>
  </p>
  <div class="table-wrap scroll">
    <table>
      <thead><tr><th>Spacer</th><th>Parts</th><th>Separation (in)</th><th>Center to center (in)</th><th>Trench bottom to center (in)</th><th>Source and notes</th><th></th></tr></thead>
      <tbody>
        {#each spacers as row (row.id)}
          <tr>
            <td>{row.vendor} {row.series}, {row.tradeSize} in{row.builtIn ? "" : " (project)"}</td>
            <td>{[row.partBase, row.partIntermediate].filter(Boolean).join(" / ")}</td>
            <td>{row.separationIn}</td><td>{row.pitchIn}</td><td>{row.baseToCentreIn ?? "—"}</td>
            <td class="notes">{row.source || "EXAMPLE DATA"}{#each row.notes as note (note)}<br />{note}{/each}</td>
            <td><button type="button" disabled={locked} aria-label={`Copy ${row.id} to the project`} onclick={() => send({ command: "spacer.add", copyOf: row.id })}>Copy</button></td>
          </tr>
        {/each}
      </tbody>
    </table>
  </div>
  <p class="note">Center to center is always the conduit outside diameter plus the separation. A catalog spacing more than 1/16 in away is noted and not used.</p>
  {#each projectRows(raw, "spacers") as row, i (i)}
    <fieldset disabled={locked}>
      <legend>Project spacer {shown(row.id)}</legend>
      <div class="grid">
        {#each SPACER_FIELDS as [key, label, numeric] (key)}
          <Field tip={LIBRARY_HELP[key]} {label} {numeric} value={shown(row[key])} disabled={locked} oncommit={(text) => edit({ command: "spacer.update", id: shown(row.id), row: { [key]: text } })} />
        {/each}
      </div>
    </fieldset>
  {/each}
</details>

<style>
  .library { margin: 1rem 0; }
  .actions { display: flex; flex-wrap: wrap; gap: 0.5rem; align-items: center; margin: 0.6rem 0; }
  .paste { display: grid; gap: 0.2rem; margin-bottom: 0.4rem; }
  textarea { font: inherit; width: 100%; }
  .scroll { max-height: 18rem; overflow: auto; padding: 0 1.1rem 1.1rem 0; }
  .notes { white-space: normal; min-width: 16rem; }
  .filters { display: flex; gap: 0.8rem; }
  .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(8rem, 1fr)); gap: 0.5rem; }
  fieldset { border: 1px solid #c9c0b2; border-radius: 0.4rem; margin: 0.6rem 0; }
</style>
