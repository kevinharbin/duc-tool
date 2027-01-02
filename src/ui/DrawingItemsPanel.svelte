<!-- SPDX-License-Identifier: GPL-3.0-only -->
<script lang="ts">
  import { specLength, WARNING_TAPE_DEFAULT_IN } from "../engine/reinforced.ts";
  import { BARE_GROUND_SIZE, type SizeSet } from "../library/size-set.ts";
  import { isRaw, rawList, type Raw } from "../schema/layout.ts";
  import { shownIn } from "../schema/unit-fields.ts";
  import Field from "./Field.svelte";
  import { shown, type Edit } from "./edit-types.ts";

  interface Props {
    bankId: string;
    bank: Raw;
    units: "us" | "si";
    /** The set of built-in sizes the project offers. */
    sizeSet: SizeSet;
    locked: boolean;
    edit: Edit;
  }
  let { bankId, bank, units, sizeSet, locked, edit }: Props = $props();

  let grounds = $derived(rawList(bank.bareGrounds));
  let tape = $derived(isRaw(bank.warningTape) ? bank.warningTape : null);
  let notes = $derived(typeof bank.drawingNotes === "string" ? bank.drawingNotes : "");
  let unit = $derived(units === "us" ? "in" : "mm");
</script>

<h3>Drawing-only items</h3>
<p class="note">Bare ground, warning tape and notes are drawn only. They carry 0 A and do not enter the calculation. A plain number is taken as {unit === "in" ? "inches" : "millimeters"}.</p>

<h4>Bare ground in concrete</h4>
{#each grounds as ground (shown(ground.id))}
  <div class="grid">
    <Field tip="bareGroundX" label="{shown(ground.id)} x" value={shownIn(ground.x, units, "section")} disabled={locked} oncommit={(text) => edit({ command: "bareGround.update", bankId, id: shown(ground.id), ground: { x: text } })} />
    <Field tip="bareGroundY" label="y" value={shownIn(ground.y, units, "section")} disabled={locked} oncommit={(text) => edit({ command: "bareGround.update", bankId, id: shown(ground.id), ground: { y: text } })} />
    <Field tip="bareGroundSize" label="Size" value={shown(ground.size) || BARE_GROUND_SIZE.us} disabled={locked} numeric={false} oncommit={(text) => edit({ command: "bareGround.update", bankId, id: shown(ground.id), ground: { size: text } })} />
  </div>
  <button type="button" disabled={locked} onclick={() => edit({ command: "bareGround.delete", bankId, id: shown(ground.id) })}>Remove {shown(ground.id)}</button>
{/each}
<button type="button" disabled={locked} onclick={() => edit({ command: "bareGround.add", bankId, ground: { size: BARE_GROUND_SIZE[sizeSet], material: "Cu" } })}>
  Add {sizeSet === "metric" ? BARE_GROUND_SIZE.metric : "#4/0"} Cu bare ground
</button>

<h4>Warning tape</h4>
<label class="check" data-tip="warningTape">
  <input type="checkbox" checked={tape?.shown === true} disabled={locked} onchange={(event) => edit({ command: "bank.update", bankId, bank: { warningTape: { shown: (event.currentTarget as HTMLInputElement).checked, depth: shown(tape?.depth) || specLength(WARNING_TAPE_DEFAULT_IN, units) } } })} />
  <span class="tip">Show warning tape</span>
</label>
<Field tip="tapeDepth" label={`Depth below grade (${unit})`} value={shownIn(tape?.depth, units, "section") || specLength(WARNING_TAPE_DEFAULT_IN, units)} disabled={locked} oncommit={(text) => edit({ command: "bank.update", bankId, bank: { warningTape: { shown: true, depth: text } } })} />

<h4>Drawing notes</h4>
<Field tip="drawingNotes" label="Notes" value={notes} disabled={locked} numeric={false} oncommit={(text) => edit({ command: "bank.update", bankId, bank: { drawingNotes: text } })} hint="Concrete strength, backfill type, and similar notes" />

<style>
  .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(7rem, 1fr)); gap: 0.6rem; margin: 0.5rem 0; }
</style>
