<!-- SPDX-License-Identifier: GPL-3.0-only -->
<script lang="ts">
  /** Material and trade size of the chosen conduit. The lists are the ones of the Conduits table. */
  import type { ConduitType } from "../library/conduits.ts";
  import { conduitDraft, conduitTypeParts, materialChoices, resolveConduitType, sizeChoices } from "./tables/cascade.ts";

  interface Props {
    typeId: string;
    types: ConduitType[];
    locked: boolean;
    /** Writes the type. The answer is why it was refused, or nothing. */
    onchoose: (typeId: string) => string;
  }
  let { typeId, types, locked, onchoose }: Props = $props();

  const NONE = { size: "", material: "" };
  /** A choice that does not name one type yet. A new type drops it. */
  let draft = $state<{ for: string; size: string; material: string } | null>(null);
  let problem = $state("");
  let stored = $derived.by(() => {
    const parts = conduitTypeParts(typeId || null, types);
    if (!parts) return NONE;
    const material = materialChoices(null, types).find((item) => item.label === parts.materialLabel)!.value;
    return { material, size: sizeChoices(material, types).find((item) => item.label === parts.sizeLabel)!.value };
  });
  let held = $derived(draft?.for === typeId ? { size: draft.size, material: draft.material } : stored);

  function choose(column: "size" | "material", value: string) {
    problem = "";
    const next = conduitDraft(held, column, value, types);
    const found = resolveConduitType(next.size, next.material, types);
    if (!found.ok) {
      draft = { for: typeId, ...next };
      return;
    }
    draft = null;
    if (found.typeId !== typeId) problem = onchoose(found.typeId);
  }
</script>

<div class="type">
  <label data-tip="conduitType"><span class="tip">Material</span>
    <select value={held.material} disabled={locked} onchange={(event) => { const node = event.currentTarget; choose("material", node.value); node.value = held.material; }}>
      {#if !held.material}<option value="">Entered size</option>{/if}
      {#each materialChoices(held.size || null, types) as item (item.value)}<option value={item.value}>{item.label}</option>{/each}
    </select>
  </label>
  <label data-tip="tradeSize"><span class="tip">Trade size</span>
    <select value={held.size} disabled={locked || !held.material} onchange={(event) => { const node = event.currentTarget; choose("size", node.value); node.value = held.size; }}>
      {#if !held.size}<option value="">Choose</option>{/if}
      {#each held.material ? sizeChoices(held.material, types) : [] as item (item.value)}<option value={item.value}>{item.label}</option>{/each}
    </select>
  </label>
</div>
{#if draft?.for === typeId}<p class="note" role="status">Choose a trade size. The conduit has not changed yet.</p>{/if}
{#if problem}<p class="problem" role="alert">{problem}</p>{/if}

<style>
  .type { display: grid; grid-template-columns: 1fr 1fr; gap: 0.6rem; margin: 0.4rem 0 0.6rem; }
</style>
