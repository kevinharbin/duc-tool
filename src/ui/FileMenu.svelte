<!-- SPDX-License-Identifier: GPL-3.0-only -->
<script lang="ts">
  import type { RecentFile } from "./files.ts";

  interface Props {
    hasProject: boolean;
    readOnly: boolean;
    unsaved: boolean;
    canRevert: boolean;
    /** False when the page can only download a copy. */
    savesInPlace: boolean;
    recent: RecentFile[];
    onnew: () => void;
    onopen: () => void;
    onrecent: (entry: RecentFile) => void;
    onsave: () => void;
    onsaveas: () => void;
    onrevert: () => void;
    onautosaves: () => void;
    /** Prints the report of the open bank. */
    onreport: () => void;
    /** Prints every bank's report as one document. */
    onreports: () => void;
    /** Saves the tables of the open bank. */
    ontables: (format: "xlsx" | "csv") => void;
    /** Saves the drawing of the open bank as DXF, with no optional layers. */
    ondxf: () => void;
    /** Asks how to save the drawings of every bank. */
    ondrawings: () => void;
    hasBanks: boolean;
    hasBank: boolean;
  }
  let p: Props = $props();
  let menu = $state<HTMLDetailsElement | null>(null);

  function pick(act: () => void) {
    if (menu) menu.open = false;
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
    <button type="button" onclick={() => pick(p.onnew)}>New</button>
    <button type="button" onclick={() => pick(p.onopen)}>Open…</button>
    <button type="button" disabled={!p.hasProject || p.readOnly} onclick={() => pick(p.onsave)}>
      {p.savesInPlace ? "Save" : "Save (download)"} <kbd>Ctrl+S</kbd>
    </button>
    <button type="button" disabled={!p.hasProject} onclick={() => pick(p.onsaveas)}>{p.savesInPlace ? "Save As…" : "Download copy"}</button>
    <button type="button" disabled={!p.canRevert || !p.unsaved} onclick={() => pick(p.onrevert)}>Revert</button>
    <button type="button" onclick={() => pick(p.onautosaves)}>Restore autosave…</button>
    <button type="button" disabled={!p.hasBank || p.readOnly} onclick={() => pick(p.onreport)}>Export report (this bank)…</button>
    <button type="button" disabled={!p.hasBanks || p.readOnly} onclick={() => pick(p.onreports)}>Export reports (all banks, one PDF)…</button>
    <button type="button" disabled={!p.hasBank} onclick={() => pick(p.ondxf)}>Export drawing (this bank, DXF)</button>
    <button type="button" disabled={!p.hasBanks} onclick={() => pick(p.ondrawings)}>Export drawings (all banks, DXF)…</button>
    <button type="button" disabled={!p.hasBank || p.readOnly} onclick={() => pick(() => p.ontables("xlsx"))}>Export tables (this bank, Excel)</button>
    <button type="button" disabled={!p.hasBank || p.readOnly} onclick={() => pick(() => p.ontables("csv"))}>Export tables (this bank, CSV)</button>
    <p class="heading">Open recent</p>
    {#if p.recent.length === 0}
      <p class="none">No recent files.</p>
    {:else}
      {#each p.recent as entry, i (i)}
        {#if entry.handle}
          <button type="button" onclick={() => pick(() => p.onrecent(entry))}>{entry.name}</button>
        {:else}
          <p class="none">{entry.name}</p>
        {/if}
      {/each}
      {#if p.recent.some((entry) => !entry.handle)}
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
