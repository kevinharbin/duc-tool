<!-- SPDX-License-Identifier: GPL-3.0-only -->
<script lang="ts">
  /** Which trade sizes the cables fit, and the smallest that clears fill and jam. */
  import { findConduitType } from "../library/conduits.ts";
  import { sizeFits, sizeTouches } from "../library/duct-checks.ts";
  import type { BankLayout, LayoutConduit } from "../schema/layout.ts";
  import type { StandardsValues } from "../standards/values.ts";
  import type { Edit } from "./edit-types.ts";

  interface Props {
    bankId: string;
    layout: BankLayout;
    conduit: LayoutConduit;
    /** Diameters of the cables in the conduit, metres. Null when one is not known. */
    diametersM: number[] | null;
    standards: StandardsValues;
    /** True when the cable has not been added yet. */
    planned?: boolean;
    locked: boolean;
    edit: Edit;
  }
  let { bankId, layout, conduit, diametersM, standards, planned = false, locked, edit }: Props = $props();

  let problem = $state("");
  let current = $derived(findConduitType(conduit.typeId ?? ""));
  let sizes = $derived(current && diametersM ? sizeFits(current.material, diametersM, standards) : []);
  let here = $derived(sizes.find((item) => item.type.id === current?.id) ?? null);
  let fitting = $derived(sizes.filter((item) => item.fits));
  let best = $derived(fitting[0] ?? null);
  let touches = $derived(best && here && best.type.odIn > here.type.odIn ? sizeTouches(layout, conduit.id, best.type) : []);

  function use(typeId: string) {
    problem = edit({ command: "conduit.update", bankId, id: conduit.id, conduit: { typeId } }) ?? "";
  }
</script>

{#if current && here}
  <div class="sizes" role="status">
    {#if planned}<p>{conduit.id} with this cable: {here.type.tradeSize} in {current.materialLabel}, {here.fillPercent.toFixed(1)}% full, limit {here.limitPercent}% [N11].
      {here.fits ? "" : here.fillPercent > here.limitPercent ? "It is too full." : `The jam ratio is ${here.jamRatio?.toFixed(2)}, so the cables can jam in a bend [N12].`}</p>{/if}
    {#if best}
      <p>{current.materialLabel} sizes that pass fill and jam: {fitting.map((item) => item.type.tradeSize).join(", ")} in.
        {best.type.id === here.type.id ? `${conduit.id} is already the smallest.` : `The smallest is ${best.type.tradeSize} in, ${best.fillPercent.toFixed(1)}% full.`}</p>
      {#if best.type.id !== here.type.id}
        {#each touches as item (item)}<p class="problem">At {best.type.tradeSize} in: {item}</p>{/each}
        <button type="button" disabled={locked} onclick={() => use(best.type.id)}>Change {conduit.id} to {best.type.tradeSize} in</button>
        <p class="note">A smaller conduit usually lowers the ampacity a little. Run the bank again after a change.</p>
      {/if}
    {:else}
      <p class="problem">No built-in {current.materialLabel} size passes with these cables.</p>
    {/if}
    {#if problem}<p class="problem" role="alert">{problem}</p>{/if}
  </div>
{:else if planned && !conduit.buried}
  <p class="note">{!current ? "This conduit has an entered or project size, so no trade sizes are compared." : "A cable in this conduit has no diameter yet, so the sizes are not checked."}</p>
{/if}

<style>
  .sizes { margin: 0.5rem 0; padding: 0.4rem 0.6rem; border-left: 3px solid #7d9a8c; background: #f3f7f4; }
  .sizes p { margin: 0.2rem 0; }
</style>
