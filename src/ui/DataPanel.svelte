<!-- SPDX-License-Identifier: GPL-3.0-only -->
<script lang="ts">
  /** Loads or removes the project's standards dataset. Core spec section 7. */
  import { stripJsonComments } from "../schema/parse.ts";
  import { NEC, STANDARDS_MODULE_VERSION } from "../standards/nec2026.ts";
  import { overrideLines, overrideOf } from "../standards/values.ts";
  import type { Edit } from "./edit-types.ts";

  interface Props {
    raw: unknown;
    locked: boolean;
    edit: Edit;
  }
  let { raw, locked, edit }: Props = $props();

  let problem = $state("");
  let input = $state<HTMLInputElement | null>(null);
  let active = $derived(overrideOf(raw).override);

  async function load(event: Event) {
    const field = event.currentTarget as HTMLInputElement;
    const file = field.files?.[0];
    if (!file) return;
    try {
      problem = edit({ command: "standards.load", dataset: JSON.parse(stripJsonComments(await file.text())) }) ?? "";
    } catch (err) {
      problem = `${file.name} was not loaded. ${err instanceof Error ? err.message : String(err)}`;
    }
    field.value = "";
  }
</script>

<h3>Standards data</h3>
<p class="note">Built in: NFPA 70-2026, module {STANDARDS_MODULE_VERSION}. A dataset can replace the values of {["N4", "N11", "N12"].map((id) => `${id} (${NEC[id]!.item})`).join("; ")}, for this project only. The built-in module does not change.</p>
{#if active}
  <p><strong>{active.name}</strong> is in use. Source: {active.source}.</p>
  <ul>{#each overrideLines(active) as line (line)}<li>{line}</li>{/each}</ul>
  <button type="button" disabled={locked} onclick={() => (problem = edit({ command: "standards.clear" }) ?? "")}>Remove dataset</button>
{/if}
<button type="button" disabled={locked} onclick={() => input?.click()}>Load standards update…</button>
<input class="hidden" type="file" accept=".json,application/json" bind:this={input} onchange={load} aria-label="Standards dataset file" />
{#if problem}<p class="problem" role="alert">{problem}</p>{/if}

<style>
  .hidden { display: none; }
</style>
