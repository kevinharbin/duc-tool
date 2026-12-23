<!-- SPDX-License-Identifier: GPL-3.0-only -->
<script lang="ts">
  /** Names the banks that are not ready before every bank's report goes into one PDF. Core spec section 9. */
  import type { ReportBank } from "../commands/dispatch.ts";

  interface Props {
    banks: ReportBank[];
    /** What is being done now. Empty while a choice is waited for. */
    busy: string;
    /** Runs the banks that can run, then exports if every bank is ready. */
    onrun: () => void;
    /** Exports the banks that are ready and leaves the named ones out. */
    onleaveout: () => void;
    onclose: () => void;
  }
  let { banks, busy, onrun, onleaveout, onclose }: Props = $props();
  let dialog = $state<HTMLDialogElement | null>(null);
  let waiting = $derived(banks.filter((item) => item.problem));
  let ready = $derived(banks.length - waiting.length);
  let runnable = $derived(waiting.filter((item) => item.canRun).length);
  $effect(() => {
    if (dialog && !dialog.open) dialog.showModal();
  });
</script>

<dialog bind:this={dialog} aria-labelledby="reports-title" oncancel={(event) => { event.preventDefault(); onclose(); }}>
  <h2 id="reports-title">Export reports (all banks, one PDF)</h2>
  {#if busy}
    <p role="status">{busy}</p>
    <p class="actions"><button type="button" onclick={onclose}>Cancel</button></p>
  {:else}
    <p>{waiting.length === 1 ? "1 bank is" : `${waiting.length} banks are`} not ready to report:</p>
    <ul>
      {#each waiting as item (item.bankId)}<li>{item.problem!.message}</li>{/each}
    </ul>
    <p class="actions">
      {#if runnable > 0}<button type="button" onclick={onrun}>{runnable === 1 ? "Run it and export" : `Run ${runnable} banks and export`}</button>{/if}
      {#if ready > 0}<button type="button" onclick={onleaveout}>Export the other {ready} without {waiting.length === 1 ? "it" : "them"}</button>{/if}
      <button type="button" onclick={onclose}>Cancel</button>
    </p>
  {/if}
</dialog>

<style>
  dialog { width: 36rem; max-width: 92vw; padding: 1.25rem 1.5rem; border: 1px solid #a99f8f; border-radius: 0.5rem; color: inherit; }
  dialog::backdrop { background: #1c191566; }
  h2 { margin: 0 0 0.6rem; font-size: 1.15rem; }
  ul { margin: 0.4rem 0 1rem; padding-left: 1.2rem; max-height: 45vh; overflow: auto; }
  li { margin: 0.25rem 0; overflow-wrap: anywhere; }
  button { font: inherit; color: inherit; background: #fff; border: 1px solid #c9c0b2; border-radius: 0.35rem; padding: 0.35rem 0.8rem; }
  button:hover, button:focus-visible { background: #f0eadf; }
  .actions { display: flex; flex-wrap: wrap; gap: 0.5rem; margin: 0; }
</style>
