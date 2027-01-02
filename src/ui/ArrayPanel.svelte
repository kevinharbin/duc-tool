<!-- SPDX-License-Identifier: GPL-3.0-only -->
<script lang="ts">
  /** Rows, columns and spacing. Each Apply is one command. */
  import Term from "./Term.svelte";
  import { gridOf, spacerFor, spacerPlacements, spacerSetup } from "../library/array-layout.ts";
  import { sizeText, builtInWallText, type ConduitType } from "../library/conduits.ts";
  import { M_PER_IN } from "../engine/units.ts";
  import { allSpacers } from "../library/project-library.ts";
  import { CUSTOM_SPACER } from "../library/spacers.ts";
  import { bankLayout, isRaw, rawList, type Raw } from "../schema/layout.ts";
  import { shownIn } from "../schema/unit-fields.ts";
  import { shown, type Edit } from "./edit-types.ts";

  interface Props {
    raw: unknown;
    bank: Raw;
    bankId: string;
    types: ConduitType[];
    units: "us" | "si";
    locked: boolean;
    edit: Edit;
  }
  let { raw, bank, bankId, types, units, locked, edit }: Props = $props();

  let array = $derived(isRaw(bank.array) ? bank.array : {});
  let spacer = $derived(isRaw(bank.spacer) ? bank.spacer : {});
  let isArray = $derived(bank.layoutMode === "array");
  let empty = $derived(rawList(bank.conduits).every((item) => item.beside === true));
  let spacers = $derived(allSpacers(raw));
  let unit = $derived(units === "us" ? "in" : "mm");
  let setup = $derived(spacerSetup(raw, bank));
  let placed = $derived(spacerPlacements(raw, bank));

  const fresh = () => ({
    rows: shown(array.rows ?? 1),
    columns: shown(array.columns ?? 2),
    vendor: shown(spacer.vendor) || (spacers[0]?.vendor ?? CUSTOM_SPACER),
    separation: shown(spacer.separation),
    typeId: shown(array.typeId),
    wallRho: shownIn(array.wallRho, units, "rho"),
    pitchH: shownIn(array.pitchH, units, "section"),
    pitchV: shownIn(array.pitchV, units, "section"),
    blank: Array.isArray(array.blank) ? array.blank.join("; ") : "",
    rowCounts: Array.isArray(array.rowCounts) ? array.rowCounts.join(", ") : "",
    stagger: array.stagger === true,
    fit: true,
    topDepth: "",
  });
  let form = $state(fresh());
  let problem = $state("");
  // The form follows the document, so Undo is seen here too.
  $effect(() => {
    void [bank.array, bank.spacer];
    form = fresh();
  });

  let custom = $derived(form.vendor === CUSTOM_SPACER);
  let vendors = $derived([...new Set(spacers.map((row) => row.vendor))]);
  let separations = $derived([...new Set(spacers.filter((row) => row.vendor === form.vendor && fits(row.tradeSize)).map((row) => row.separationIn))].sort((a, b) => a - b));

  /** Conduits placed by hand, and the rows and columns they stand in. */
  let standing = $derived(isArray || empty ? [] : (bankLayout(raw, bankId)?.conduits ?? []).filter((item) => !item.beside));
  let grid = $derived(standing.length ? gridOf(standing.map((item) => ({ x: item.xM, y: item.yM, r: item.outerDiameterM / 2 }))) : null);
  let largestIn = $derived(Math.max(0, ...standing.map((item) => item.outerDiameterM / M_PER_IN)));
  let holding = $derived([...new Set(spacers.filter((row) => row.vendor === form.vendor && spacerFor(spacers, row.vendor, row.separationIn, largestIn)).map((row) => row.separationIn))].sort((a, b) => a - b));
  const many = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

  function arrange(event: Event) {
    event.preventDefault();
    if (!form.separation) return (problem = "Choose the separation.");
    problem = edit({
      command: "geometry.set",
      bankId,
      envelope: form.topDepth.trim() ? { topDepth: form.topDepth } : undefined,
      array: { arrange: true, spacer: { vendor: form.vendor, separation: Number(form.separation) }, fitEnvelope: form.fit },
    }) ?? "";
  }

  /** Vendor sizes for the chosen conduit, or all of them when it has no spacer of its own size. */
  function fits(size: string): boolean {
    const trade = types.find((type) => type.id === form.typeId)?.tradeSize;
    return !trade || !spacers.some((row) => row.vendor === form.vendor && row.tradeSize === trade) || size === trade;
  }

  function apply(event: Event) {
    event.preventDefault();
    if (!custom && !form.separation) return (problem = "Choose the separation.");
    const list = (text: string, by: RegExp) => text.split(by).map((item) => item.trim()).filter(Boolean);
    problem = edit({
      command: "geometry.set",
      bankId,
      envelope: form.topDepth.trim() ? { topDepth: form.topDepth } : undefined,
      array: {
        rows: form.rows,
        columns: form.columns,
        typeId: form.typeId,
        wallRho: form.wallRho,
        spacer: custom ? CUSTOM_SPACER : { vendor: form.vendor, separation: Number(form.separation) },
        blank: list(form.blank, /[;\s]+/),
        rowCounts: custom ? list(form.rowCounts, /[,;\s]+/) : [],
        stagger: custom && form.stagger,
        ...(custom ? { pitchH: form.pitchH || form.pitchV, pitchV: form.pitchV || form.pitchH } : {}),
        fitEnvelope: form.fit,
      },
    }) ?? "";
  }

  function columnSize(column: number, size: string) {
    const columnSizes = setup!.columnSizes.map((old, i) => (i === column ? size : old));
    problem = edit({ command: "geometry.set", bankId, array: { spacer: { vendor: setup!.vendor, separation: setup!.separationIn, columnSizes }, fitEnvelope: true } }) ?? "";
  }

  function retype(id: string, typeId: string) {
    if (typeId) problem = edit({ command: "conduit.update", bankId, id, conduit: { typeId } }) ?? "";
  }

  function holder(item: (typeof placed)[number]): string {
    const drop = `${Math.abs(item.saddleDropIn).toFixed(3)} in ${item.saddleDropIn >= 0 ? "below" : "above"} the spacer center`;
    if (item.holder === "reducer") return `Reducer ${item.part}, ${drop}`;
    if (item.holder === "saddle") return `Rests in the saddle, ${drop}`;
    return item.holder === "oversize" ? "Larger than its spacer" : "Same size as its spacer";
  }
</script>

<h2>Array</h2>
{#if !isArray && !empty}
  <h3>Arrange on spacers</h3>
  <p class="note">These conduits were placed by hand.{grid ? ` They stand in ${many(grid.rows, "row")} and ${many(grid.columns, "column")}.` : ""} Choose a spacer to line them up on it. Each conduit keeps its size and its circuits. Undo puts them back.</p>
  <form onsubmit={arrange}>
    <fieldset disabled={locked}>
      <div class="grid">
        <label data-tip="arraySpacer"><span class="tip">Spacer</span>
          <select bind:value={form.vendor} onchange={() => (form.separation = "")}>
            {#each vendors as name (name)}<option value={name}>{name}</option>{/each}
          </select>
        </label>
        <label data-tip="separation"><span class="tip">Separation (in)</span>
          <select bind:value={form.separation}>
            <option value="">Choose</option>
            {#each holding as value (value)}<option value={String(value)}>{value}</option>{/each}
          </select>
        </label>
        {#if !isRaw(bank.envelope)}<label data-tip="topDepth"><span class="tip">Top depth ({unit})</span> <input bind:value={form.topDepth} inputmode="decimal" /></label>{/if}
        <label class="check" data-tip="fitConcrete"><input type="checkbox" bind:checked={form.fit} /> <span class="tip">Size the concrete to fit</span></label>
      </div>
      <button type="submit">Arrange on spacers</button>
    </fieldset>
  </form>
{:else}
  <form onsubmit={apply}>
    <fieldset disabled={locked}>
      <div class="grid">
        {#if !custom || !form.rowCounts.trim()}
          <label data-tip="arrayRows"><span class="tip">Rows</span> <input bind:value={form.rows} inputmode="decimal" /></label>
          <label data-tip="arrayColumns"><span class="tip">Columns</span> <input bind:value={form.columns} inputmode="decimal" /></label>
        {/if}
        <label data-tip="arrayConduit"><span class="tip">Conduit for new positions</span>
          <select bind:value={form.typeId}>
            <option value="">Choose</option>
            {#each types as type (type.id)}<option value={type.id}>{sizeText(type)} {type.materialLabel}</option>{/each}
          </select>
        </label>
        <label data-tip="wallRho"><span class="tip">Wall ρ ({units === "us" ? "C·cm/W" : "K·m/W"})</span> <input bind:value={form.wallRho} inputmode="decimal" placeholder={builtInWallText(form.typeId, units)} /></label>
        <label data-tip="arraySpacer"><span class="tip">Spacer</span>
          <select bind:value={form.vendor}>
            {#each vendors as name (name)}<option value={name}>{name}</option>{/each}
            <option value={CUSTOM_SPACER}>Custom (engineer-designed)</option>
          </select>
        </label>
        {#if custom}
          <label data-tip="pitchH"><span class="tip">Horizontal, center to center ({unit})</span> <input bind:value={form.pitchH} inputmode="decimal" /></label>
          <label data-tip="pitchV"><span class="tip">Vertical ({unit})</span> <input bind:value={form.pitchV} inputmode="decimal" placeholder="same as horizontal" /></label>
          <label data-tip="rowCounts"><span class="tip">Conduits per row</span> <input bind:value={form.rowCounts} inputmode="decimal" placeholder="such as 1, 2" /></label>
          <label class="check" data-tip="stagger"><input type="checkbox" bind:checked={form.stagger} /> <span class="tip">Move every second row half a space</span></label>
        {:else}
          <label data-tip="separation"><span class="tip">Separation (in)</span>
            <select bind:value={form.separation}>
              <option value="">Choose</option>
              {#each separations as value (value)}<option value={String(value)}>{value}</option>{/each}
            </select>
          </label>
        {/if}
        <label data-tip="blankPositions"><span class="tip">Blank positions</span> <input bind:value={form.blank} placeholder="row,column such as 1,2; 2,1" /></label>
        {#if !isRaw(bank.envelope)}<label data-tip="topDepth"><span class="tip">Top depth ({unit})</span> <input bind:value={form.topDepth} inputmode="decimal" /></label>{/if}
        <label class="check" data-tip="fitConcrete"><input type="checkbox" bind:checked={form.fit} /> <span class="tip">Size the concrete to fit</span></label>
      </div>
      <button type="submit">{isArray ? "Update array" : "Make array"}</button>
    </fieldset>
  </form>
  <p class="note">A conduit with no circuit is a spare. It stays in the calculation. A blank position has no conduit.{custom ? " Custom spacing is the engineer's own design." : " The spacer stands on the bottom of the concrete and sets the bottom cover."}</p>
{/if}
{#if problem}<p class="problem" role="alert">{problem}</p>{/if}

{#if setup}
  <h3>Spacer size per column</h3>
  <div class="grid">
    {#each setup.columnSizes as size, column (column)}
      <label data-tip="spacerColumn"><span class="tip">Column {column + 1}</span>
        <select value={size} disabled={locked} onchange={(event) => columnSize(column, event.currentTarget.value)}>
          {#each spacers.filter((row) => row.vendor === setup.vendor && row.separationIn === setup.separationIn) as row (row.id)}<option value={row.tradeSize}>{row.tradeSize} in</option>{/each}
        </select>
      </label>
    {/each}
  </div>
  <div class="table-wrap">
    <table>
      <thead><tr><th>Conduit</th><th>Size</th><th>Holder: <Term tip="saddleDrop">saddle</Term> or <Term tip="reducerSeat">reducer</Term></th></tr></thead>
      <tbody>
        {#each placed as item (item.id)}
          {@const typeId = shown(rawList(bank.conduits)[item.index]?.typeId)}
          <tr>
            <td>{item.id}</td>
            <td>
              <select data-tip="tradeSize" aria-label={`Size of ${item.id}`} value={typeId} disabled={locked} onchange={(event) => retype(item.id, event.currentTarget.value)}>
                {#if !typeId}<option value="">Entered size</option>{/if}
                {#each types as type (type.id)}<option value={type.id}>{sizeText(type)} {type.materialLabel}</option>{/each}
              </select>
            </td>
            <td class="holder">{holder(item)}</td>
          </tr>
        {/each}
      </tbody>
    </table>
  </div>
{/if}
{#if isArray}
  <button type="button" disabled={locked} onclick={() => (problem = edit({ command: "geometry.convertToFree", bankId }) ?? "")}>Convert to free layout</button>
  <p class="note">This drops the array and the spacer. The conduits stay where they are. Only Undo brings the array back.</p>
{/if}

<style>
  fieldset { border: 0; padding: 0; margin: 0; }
  .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(8rem, 1fr)); gap: 0.6rem; margin: 0.4rem 0 0.8rem; align-items: end; }
  .holder { white-space: normal; }
</style>
