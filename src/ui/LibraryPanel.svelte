<!-- SPDX-License-Identifier: GPL-3.0-only -->
<script lang="ts">
  /** The conduit and spacer rows with their citations. A copy becomes a project row that can be edited. */
  import { LIBRARY_HELP } from "../library/help.ts";
  import { allConduitTypes, allSpacers, projectConduitTypes, projectRows, projectSpacers } from "../library/project-library.ts";
  import { listSpacers } from "../library/spacers.ts";
  import Field from "./Field.svelte";
  import { shown, type Edit } from "./edit-types.ts";

  interface Props {
    raw: unknown;
    locked: boolean;
    edit: Edit;
  }
  let { raw, locked, edit }: Props = $props();

  let vendor = $state("");
  let tradeSize = $state("");
  let problem = $state("");
  let types = $derived(allConduitTypes(raw));
  let own = $derived(new Set(projectConduitTypes(raw).map((item) => item.id)));
  let all = $derived(allSpacers(raw));
  let spacers = $derived(listSpacers(all, { vendor: vendor || undefined, tradeSize: tradeSize || undefined }));

  const CONDUIT_FIELDS = [["materialLabel", "Material", false], ["tradeSize", "Trade size", false], ["odIn", "OD (in)", true], ["wallIn", "Wall (in)", true], ["source", "Source", false]] as const;
  const SPACER_FIELDS = [["vendor", "Vendor", false], ["partBase", "Part", false], ["tradeSize", "Trade size", false], ["odIn", "Conduit OD (in)", true], ["separationIn", "Separation (in)", true], ["baseToCentreIn", "Trench bottom to centre (in)", true], ["source", "Source", false]] as const;

  function send(request: Parameters<Edit>[0]) {
    problem = edit(request) ?? "";
  }
</script>

<details class="library">
  <summary>Conduit and spacer libraries</summary>
  <p class="note">Built-in rows are read-only. A copy is saved in the project file and can be edited. A cited value names its source; a project row with no source is marked EXAMPLE DATA.</p>
  {#if problem}<p class="problem" role="alert">{problem}</p>{/if}

  <h3>Conduit types</h3>
  <p class="note">The library has no wall thermal resistivity for PVC, because there is no cited value. It is entered on the conduit and marked EXAMPLE DATA. Steel uses the cited default in the engine.</p>
  <div class="table-wrap scroll">
    <table>
      <thead><tr><th>Type</th><th>OD (in)</th><th>Wall</th><th>ID</th><th>Source</th><th></th></tr></thead>
      <tbody>
        {#each types as type (type.id)}
          <tr>
            <td>{type.tradeSize} in {type.materialLabel}{own.has(type.id) ? " (project)" : ""}</td><td>{type.odIn}</td><td>{type.wallIn}</td><td>{(type.odIn - 2 * type.wallIn).toFixed(3)}</td>
            <td>{type.source || "EXAMPLE DATA"}</td>
            <td><button type="button" disabled={locked} aria-label={`Copy ${type.id} to the project`} onclick={() => send({ command: "conduitType.add", copyOf: type.id })}>Copy</button></td>
          </tr>
        {/each}
      </tbody>
    </table>
  </div>
  {#each projectRows(raw, "conduitTypes") as row, i (i)}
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
      <thead><tr><th>Spacer</th><th>Parts</th><th>Separation (in)</th><th>Centre to centre (in)</th><th>Trench bottom to centre (in)</th><th>Source and notes</th><th></th></tr></thead>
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
  <p class="note">Centre to centre is always the conduit outside diameter plus the separation. A catalog spacing more than 1/16 in away is noted and not used.</p>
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
  .scroll { max-height: 18rem; overflow: auto; }
  .notes { white-space: normal; min-width: 16rem; }
  .filters { display: flex; gap: 0.8rem; }
  .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(8rem, 1fr)); gap: 0.5rem; }
  fieldset { border: 1px solid #c9c0b2; border-radius: 0.4rem; margin: 0.6rem 0; }
</style>
