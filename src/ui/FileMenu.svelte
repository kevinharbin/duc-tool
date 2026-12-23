<!-- SPDX-License-Identifier: GPL-3.0-only -->
<script lang="ts">
  import type { RecentFile } from "./files.ts";

  import type { PageCommand } from "./page-commands.ts";

  interface Props {
    /** The same list the command palette shows. */
    items: PageCommand[];
    recent: RecentFile[];
    onrecent: (entry: RecentFile) => void;
  }
  let { items, recent, onrecent }: Props = $props();
  let menu = $state<HTMLDetailsElement | null>(null);

  function pick(act: () => void) {
    if (menu) menu.open = false;
    // The button just used is hidden now, so a dialog can give the keyboard back to the menu.
    menu?.querySelector("summary")?.focus({ preventScroll: true });
    act();
  }

  function key(event: KeyboardEvent) {
    if (event.key !== "Escape" || !menu?.open) return;
    menu.open = false;
    menu.querySelector("summary")?.focus();
  }

  function outside(event: PointerEvent) {
    if (menu?.open && !menu.contains(event.target as Node)) menu.open = false;
  }
</script>

<svelte:window onpointerdown={outside} onkeydown={key} />

<details class="menu" bind:this={menu}>
  <summary>File</summary>
  <div class="items">
    {#each items as item (item.id)}
      <button type="button" disabled={item.disabled} onclick={() => pick(item.run)}>{item.label}{#if item.keys}{" "}<kbd>{item.keys}</kbd>{/if}</button>
    {/each}
    <p class="heading">Open recent</p>
    {#if recent.length === 0}
      <p class="none">No recent files.</p>
    {:else}
      {#each recent as entry, i (i)}
        {#if entry.handle}
          <button type="button" onclick={() => pick(() => onrecent(entry))}>{entry.name}</button>
        {:else}
          <p class="none">{entry.name}</p>
        {/if}
      {/each}
      {#if recent.some((entry) => !entry.handle)}
        <p class="none">This browser lists the names only. Use Open to choose the file.</p>
      {/if}
    {/if}
  </div>
</details>

<style>
  .menu { position: relative; }
  summary { cursor: pointer; list-style: none; background: #fff; border: 1px solid #c9c0b2; border-radius: 0.35rem; padding: 0.3rem 0.8rem; }
  summary::-webkit-details-marker { display: none; }
  .items { position: absolute; z-index: 5; right: 0; margin-top: 0.3rem; width: 17rem; max-width: 80vw; display: grid; background: #fff; border: 1px solid #a99f8f; border-radius: 0.4rem; padding: 0.35rem; box-shadow: 0 6px 18px #0003; }
  button { font: inherit; color: inherit; text-align: left; background: none; border: 0; border-radius: 0.3rem; padding: 0.4rem 0.6rem; overflow-wrap: anywhere; }
  button:hover:not(:disabled), button:focus-visible { background: #f0eadf; }
  button:disabled { opacity: 0.5; }
  kbd { float: right; font: inherit; font-size: 0.85rem; color: #57514a; }
  .heading { margin: 0.35rem 0 0; padding: 0.4rem 0.6rem 0.1rem; border-top: 1px solid #e4ddd2; font-weight: 650; font-size: 0.85rem; }
  .none { margin: 0; padding: 0.25rem 0.6rem; font-size: 0.88rem; color: #57514a; overflow-wrap: anywhere; }
</style>
