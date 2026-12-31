<!-- SPDX-License-Identifier: GPL-3.0-only -->
<script lang="ts">
  import type { HelpKey } from "../library/help.ts";

  interface Props {
    label: string;
    tip: HelpKey;
    value: string;
    limit: number;
    disabled: boolean;
    rows?: number;
    oncommit: (text: string) => string | null;
  }
  let { label, tip, value, limit, disabled, rows = 2, oncommit }: Props = $props();

  let text = $state("");
  let refused = $state("");
  $effect(() => {
    text = value;
    refused = "";
  });
  // Text over the limit is kept on screen so it can be shortened. It is not stored.
  let over = $derived(text.trim().length > limit);

  function commit() {
    if (text.trim() !== value.trim()) refused = oncommit(text) ?? "";
  }
</script>

<label data-tip={tip}><span class="tip">{label}</span>
  <textarea {rows} bind:value={text} {disabled} aria-invalid={over} onchange={commit}></textarea>
  <span class:problem={over}>{text.trim().length}/{limit}{over ? ". Too long, so it is not saved." : ""}</span>
</label>
{#if refused && !over}<p class="problem" role="alert">{refused}</p>{/if}

<style>
  label { display: grid; gap: 0.15rem; font-size: 0.9rem; margin: 0.5rem 0; }
  textarea { font: inherit; width: 100%; resize: vertical; padding: 0.3rem 0.45rem; border: 1px solid #a99f8f; border-radius: 0.3rem; }
  textarea[aria-invalid="true"] { border-color: #a11d1d; }
  span { font-variant-numeric: tabular-nums; font-size: 0.85rem; }
</style>
