<!-- SPDX-License-Identifier: GPL-3.0-only -->
<script lang="ts">
  /** Which trade sizes the cables fit, and the smallest that clears fill and jam. */
  import { sizeText, findConduitType } from "../library/conduits.ts";
  import { sizeFits, sizeTouches } from "../library/duct-checks.ts";
  import type { BankLayout } from "../schema/layout.ts";
  import type { StandardsValues } from "../standards/values.ts";
  import type { Edit } from "./edit-types.ts";
  import type { SizePlan } from "./size-plan.ts";

  interface Props {
    bankId: string;
    layout: BankLayout;
    plan: SizePlan;
    standards: StandardsValues;
    /** True when the cable has not been added yet. */
    planned?: boolean;
    locked: boolean;
    edit: Edit;
  }
  let { bankId, layout, plan, standards, planned = false, locked, edit }: Props = $props();

  let problem = $state("");
  let names = $derived(plan.conduits.map((item) => item.id).join(", "));
  let many = $derived(plan.conduits.length > 1);
  let current = $derived(findConduitType(plan.conduits[0]!.typeId ?? ""));
  let sizes = $derived(current && plan.diametersM ? sizeFits(current.material, plan.diametersM, standards) : []);
  /** The same sizes with the widest cables that the nominal ones stand for. */
  let widest = $derived(current && plan.widestM ? sizeFits(current.material, plan.widestM, standards) : []);
  let wider = $derived(widest.some((item, i) => item.fillPercent > sizes[i]!.fillPercent + 1e-6));
  let here = $derived(sizes.find((item) => item.type.id === current?.id) ?? null);
  let fitting = $derived(widest.filter((item, i) => item.fits && sizes[i]!.fits));
  let best = $derived(fitting[0] ?? null);
  let smaller = $derived(best != null && here != null && best.type.odIn < here.type.odIn);
  let touches = $derived(best && here && best.type.odIn > here.type.odIn ? [...new Set(plan.conduits.flatMap((item) => sizeTouches(layout, item.id, best.type)))] : []);

  function use(typeId: string) {
    const question = `A smaller conduit runs hotter and lowers the ampacity. In test banks, the smallest size that fits carried 3 to 7% less than an 8 in conduit. Run the bank again after the change.\n\nChange ${names} from ${here ? sizeText(here.type) : ""} to ${best ? sizeText(best.type) : ""}?`;
    if (smaller && !window.confirm(question)) return;
    const changes = plan.conduits.map((item) => ({ command: "conduit.update", bankId, id: item.id, conduit: { typeId } }));
    problem = edit(changes.length === 1 ? changes[0]! : { command: "batch", summary: `Size of ${names}`, commands: changes }) ?? "";
  }
</script>

{#if current && here}
  <div class="sizes" role="status">
    {#if planned}<p>{names} with this cable: {sizeText(here.type)} {current.materialLabel}, {here.fillPercent.toFixed(1)}% full, limit {here.limitPercent}% [N11].
      {here.fits ? "" : here.fillPercent > here.limitPercent ? "That is too full." : `The jam ratio is ${here.jamRatio?.toFixed(2)}, so the cables can jam in a bend [N12].`}</p>{/if}
    {#if best}
      <p>{current.materialLabel} sizes that pass fill and jam: {fitting.map((item) => sizeText(item.type)).join(", ")}.
        {best.type.id === here.type.id ? `${names} ${many ? "are" : "is"} already the smallest.` : `The smallest is ${sizeText(best.type)}, ${best.fillPercent.toFixed(1)}% full.`}
        {wider ? "This allows for the widest cable of the nominal kind." : ""}</p>
      {#if best.type.id !== here.type.id}
        {#each touches as item (item)}<p class="problem">At {sizeText(best.type)}: {item}</p>{/each}
        <button type="button" disabled={locked} onclick={() => use(best.type.id)}>Change {names} to {sizeText(best.type)}</button>
      {/if}
    {:else}
      <p class="problem">No built-in {current.materialLabel} size passes with these cables.</p>
    {/if}
    {#if problem}<p class="problem" role="alert">{problem}</p>{/if}
  </div>
{:else if planned && !plan.conduits[0]!.buried}
  <p class="note">{names}: {!current ? "an entered or project size, so no trade sizes are compared." : "a cable in it has no diameter yet, so the sizes are not checked."}</p>
{/if}

<style>
  .sizes { margin: 0.5rem 0; padding: 0.4rem 0.6rem; border-left: 3px solid #7d9a8c; background: #f3f7f4; }
  .sizes p { margin: 0.2rem 0; }
</style>
