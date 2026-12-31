<!-- SPDX-License-Identifier: GPL-3.0-only -->
<script lang="ts">
  /** A section the new layout folds away. It opens when the bank uses it. The classic layout shows it as it is. */
  import type { Snippet } from "svelte";

  interface Props {
    title: string;
    folds: boolean;
    inUse?: boolean;
    children: Snippet;
  }
  let { title, folds, inUse = false, children }: Props = $props();
  let open = $state(false);

  // Only a change of use opens it. After that it stays as the user leaves it.
  $effect(() => {
    if (inUse) open = true;
  });
</script>

{#if folds}
  <details class="fold" bind:open>
    <summary>{title}</summary>
    {@render children()}
  </details>
{:else}
  {@render children()}
{/if}

<style>
  .fold { margin: 0.6rem 0; padding: 0.4rem 0; border-top: 1px solid #c9c0b2; }
  summary { cursor: pointer; font-weight: 650; }
  /* The section brings its own heading, which the line above already says. */
  .fold > :global(summary + h3) { display: none; }
</style>
