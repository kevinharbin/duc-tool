<!-- SPDX-License-Identifier: GPL-3.0-only -->
<script lang="ts">
  import { edgeDistanceM, readReinforced, REINFORCED_DEFAULTS } from "../engine/reinforced.ts";
  import { IN_PER_M } from "../engine/units.ts";
  import { BAR_SIZES } from "../library/rebar.ts";
  import { isRaw, type Raw } from "../schema/layout.ts";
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

  let settings = $derived(readReinforced({ ...bank, reinforced: isRaw(bank.reinforced) ? { ...bank.reinforced, enabled: true } : { enabled: true } }, units, null));
  let enabled = $derived(isRaw(bank.reinforced) && bank.reinforced.enabled === true);
  let stored = $derived(isRaw(bank.reinforced) ? bank.reinforced : {});
  let edgeIn = $derived(settings ? edgeDistanceM(settings) * IN_PER_M : REINFORCED_DEFAULTS.clearIn + 0.625 + REINFORCED_DEFAULTS.coverIn);

  const set = (fields: Raw) => edit({ command: "bank.update", bankId, bank: { reinforced: { ...fields } } });
  const lengthField = (key: string) => (text: string) => set({ [key]: text, enabled: true });
</script>

<h3>Reinforced (road crossing)</h3>
<label class="check">
  <input type="checkbox" checked={enabled} disabled={locked} onchange={(event) => set({ enabled: (event.currentTarget as HTMLInputElement).checked })} />
  Reinforced variant
</label>
<p class="note">Rebar is drawn only and never enters the calculation. The envelope is built from clear, bar diameter and cover. Both Basic and Reinforced are solved.</p>
{#if enabled}
  <p class="note">Per-side edge distance is {edgeIn.toFixed(3)} in (clear + bar diameter + cover). Default #5 with 1.5 in clear and 3 in cover is 5.125 in.</p>
  <div class="grid">
    <label>Bar size
      <select value={shown(stored.barSize) || REINFORCED_DEFAULTS.barSize} disabled={locked} onchange={(event) => set({ barSize: (event.currentTarget as HTMLSelectElement).value, enabled: true })}>
        {#each BAR_SIZES as size (size)}<option value={size}>{size}</option>{/each}
      </select>
    </label>
    <Field label="Clear" value={shown(stored.clear) || `${REINFORCED_DEFAULTS.clearIn} in`} disabled={locked} oncommit={lengthField("clear")} hint="Conduit OD to bar surface" />
    <Field label="Cover" value={shown(stored.cover) || `${REINFORCED_DEFAULTS.coverIn} in`} disabled={locked} oncommit={lengthField("cover")} hint="Bar outer surface to concrete face" />
    <Field label="Spacing" value={shown(stored.spacing) || `${REINFORCED_DEFAULTS.spacingIn} in`} disabled={locked} oncommit={lengthField("spacing")} hint="On centre, never wider" />
    <Field label="Top depth" value={shown(stored.topDepth)} disabled={locked} oncommit={lengthField("topDepth")} hint="Grade to top of reinforced concrete" />
    <Field label="Minimum clear" value={shown(stored.minClear) || `${REINFORCED_DEFAULTS.minClearIn} in`} disabled={locked} oncommit={lengthField("minClear")} />
    <Field label="Minimum cover" value={shown(stored.minCover) || `${REINFORCED_DEFAULTS.minCoverIn} in`} disabled={locked} oncommit={lengthField("minCover")} />
    <Field label="Minimum top depth" value={shown(stored.minTopDepth) || `${REINFORCED_DEFAULTS.minTopDepthIn} in`} disabled={locked} oncommit={lengthField("minTopDepth")} />
  </div>
  <Field label="Extent note" value={shown(stored.extent) || REINFORCED_DEFAULTS.extent} disabled={locked} numeric={false} oncommit={(text) => set({ extent: text, enabled: true })} />
  {#if settings}
    <p class="note">Cage on all four sides, {settings.barSize} at {formatLength(settings.spacingM, units)} on centre. {settings.extent}.</p>
  {/if}
{/if}

<style>
  .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(7rem, 1fr)); gap: 0.6rem; margin: 0.5rem 0 0.8rem; }
</style>
