<!-- SPDX-License-Identifier: GPL-3.0-only -->
<script lang="ts">
  /** A technical word with a tooltip, outside an input label. */
  import type { Snippet } from "svelte";
  import type { HelpKey } from "../library/help.ts";

  let { tip, children }: { tip: HelpKey; children: Snippet } = $props();
</script>

<button type="button" class="term" data-tip={tip}>{@render children()}</button>

<style>
  .term { font: inherit; color: inherit; text-align: inherit; padding: 0; border: 0; border-radius: 0; background: none; cursor: help; }
</style>
