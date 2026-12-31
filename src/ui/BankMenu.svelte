<!-- SPDX-License-Identifier: GPL-3.0-only -->
<script lang="ts">
  /** The banks in a menu, for the new layout. */
  import type { Snippet } from "svelte";

  interface Props {
    /** The bank in use. A new value closes the menu. */
    name: string;
    open: boolean;
    children: Snippet;
  }
  let { name, open = $bindable(), children }: Props = $props();
  let menu = $state<HTMLDetailsElement | null>(null);

  $effect(() => {
    void name;
    open = false;
  });

  function key(event: KeyboardEvent) {
    if (event.key !== "Escape" || !open || event.defaultPrevented) return;
    open = false;
    menu?.querySelector("summary")?.focus();
  }

  function outside(event: PointerEvent) {
    if (open && !menu?.contains(event.target as Node)) open = false;
  }
</script>

<svelte:window onpointerdown={outside} onkeydown={key} />

<details class="menu" bind:this={menu} bind:open>
  <summary>Bank: <strong>{name || "none"}</strong> ▾</summary>
  <div class="bank-pop">{@render children()}</div>
</details>

<style>
  .menu { position: relative; }
  summary { cursor: pointer; list-style: none; background: #fff; border: 1px solid #c9c0b2; border-radius: 0.35rem; padding: 0.3rem 0.8rem; }
  summary::-webkit-details-marker { display: none; }
  .bank-pop { position: absolute; z-index: 5; right: 0; margin-top: 0.3rem; width: 26rem; max-width: 90vw; max-height: 75vh; overflow-y: auto; background: #f4f1ea; border: 1px solid #a99f8f; border-radius: 0.4rem; padding: 0.8rem; box-shadow: 0 6px 18px #0003; }
</style>
