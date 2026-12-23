<!-- SPDX-License-Identifier: GPL-3.0-only -->
<script lang="ts">
  import { edgeDistanceM, readReinforced, REINFORCED_DEFAULTS, specLength } from "../engine/reinforced.ts";
  import { shownIn } from "../schema/unit-fields.ts";
  import { IN_PER_M } from "../engine/units.ts";
  import { BAR_SIZES } from "../library/rebar.ts";
  import { isRaw, type Raw } from "../schema/layout.ts";
  import { readLength } from "../schema/parse.ts";
  import Field from "./Field.svelte";
  import { shown, type Edit } from "./edit-types.ts";
  import { formatLength } from "./model.ts";

  interface Props {
    bankId: string;
    bank: Raw;
    units: "us" | "si";
    locked: boolean;
    edit: Edit;
  }
  let { bankId, bank, units, locked, edit }: Props = $props();

  let envelope = $derived(isRaw(bank.envelope) ? bank.envelope : null);
  let bankTopM = $derived(envelope ? readLength(envelope.topDepth, units) : null);
  let settings = $derived(readReinforced({ ...bank, reinforced: isRaw(bank.reinforced) ? { ...bank.reinforced, enabled: true } : { enabled: true } }, units, bankTopM));
  let enabled = $derived(isRaw(bank.reinforced) && bank.reinforced.enabled === true);
  let stored = $derived(isRaw(bank.reinforced) ? bank.reinforced : {});
  let followsBank = $derived(stored.topDepth == null || stored.topDepth === "");
  let topDepthShown = $derived(shownIn(stored.topDepth, units, "section") || shownIn(envelope?.topDepth, units, "section") || specLength(REINFORCED_DEFAULTS.minTopDepthIn, units));
  let edgeM = $derived(settings ? edgeDistanceM(settings) : (REINFORCED_DEFAULTS.clearIn + 0.625 + REINFORCED_DEFAULTS.coverIn) * 0.0254);
  let unit = $derived(units === "us" ? "in" : "mm");

  const set = (fields: Raw) => edit({ command: "bank.update", bankId, bank: { reinforced: { ...fields } } });
  const lengthField = (key: string) => (text: string) => set({ [key]: text, enabled: true });
</script>

<h3>Reinforced (road crossing)</h3>
<label class="check" data-tip="reinforced">
  <input type="checkbox" checked={enabled} disabled={locked} onchange={(event) => set({ enabled: (event.currentTarget as HTMLInputElement).checked })} />
  <span class="tip">Reinforced variant</span>
</label>
<p class="note">Rebar is drawn only and never enters the calculation. The envelope is built from clear, bar diameter and cover. Both Basic and Reinforced are solved.</p>
{#if enabled}
  <p class="note">Per-side edge distance is {units === "us" ? `${(edgeM * IN_PER_M).toFixed(3)} in` : `${(edgeM * 1000).toFixed(1)} mm`} (clear + bar diameter + cover). Default #5 with {specLength(1.5, units)} clear and {specLength(3, units)} cover is {specLength(5.125, units)}.</p>
  <div class="grid">
    <label data-tip="barSize"><span class="tip">Bar size</span>
      <select value={shown(stored.barSize) || REINFORCED_DEFAULTS.barSize} disabled={locked} onchange={(event) => set({ barSize: (event.currentTarget as HTMLSelectElement).value, enabled: true })}>
        {#each BAR_SIZES as size (size)}<option value={size}>{size}</option>{/each}
      </select>
    </label>
    <Field tip="barClear" label={`Clear (${unit})`} value={shownIn(stored.clear, units, "section") || specLength(REINFORCED_DEFAULTS.clearIn, units)} disabled={locked} oncommit={lengthField("clear")} hint="Conduit OD to bar surface" />
    <Field tip="barCover" label={`Cover (${unit})`} value={shownIn(stored.cover, units, "section") || specLength(REINFORCED_DEFAULTS.coverIn, units)} disabled={locked} oncommit={lengthField("cover")} hint="Bar outer surface to concrete face" />
    <Field tip="barSpacing" label={`Spacing (${unit})`} value={shownIn(stored.spacing, units, "section") || specLength(REINFORCED_DEFAULTS.spacingIn, units)} disabled={locked} oncommit={lengthField("spacing")} hint={`On centre, never wider. Minimum ${specLength(2, units)}.`} />
    <Field tip="reinforcedTopDepth" label={`Top depth (${unit})`} value={topDepthShown} disabled={locked} oncommit={(text) => set({ topDepth: text, enabled: true })} hint={followsBank ? "Follows the bank top depth. Enter a value to override." : "Grade to top of reinforced concrete"} />
    <Field tip="minClear" label={`Minimum clear (${unit})`} value={shownIn(stored.minClear, units, "section") || specLength(REINFORCED_DEFAULTS.minClearIn, units)} disabled={locked} oncommit={lengthField("minClear")} />
    <Field tip="minCover" label={`Minimum cover (${unit})`} value={shownIn(stored.minCover, units, "section") || specLength(REINFORCED_DEFAULTS.minCoverIn, units)} disabled={locked} oncommit={lengthField("minCover")} />
    <Field tip="minTopDepth" label={`Minimum top depth (${unit})`} value={shownIn(stored.minTopDepth, units, "section") || specLength(REINFORCED_DEFAULTS.minTopDepthIn, units)} disabled={locked} oncommit={lengthField("minTopDepth")} />
  </div>
  {#if !followsBank}
    <button type="button" disabled={locked} onclick={() => set({ topDepth: "", enabled: true })}>Follow bank top depth</button>
  {/if}
  <Field tip="extent" label="Extent note" value={shown(stored.extent) || REINFORCED_DEFAULTS.extent} disabled={locked} numeric={false} oncommit={(text) => set({ extent: text, enabled: true })} />
  {#if settings}
    <p class="note">Cage on all four sides, {settings.barSize} at {formatLength(settings.spacingM, units)} on centre. {settings.extent}.</p>
  {/if}
{/if}

<style>
  .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(7rem, 1fr)); gap: 0.6rem; margin: 0.5rem 0 0.8rem; }
</style>
