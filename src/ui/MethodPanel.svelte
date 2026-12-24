<!-- SPDX-License-Identifier: GPL-3.0-only -->
<script lang="ts">
  /** Calculation method and solve mode of one bank. */
  import type { Raw } from "../schema/layout.ts";
  import Field from "./Field.svelte";
  import { shown, type Edit } from "./edit-types.ts";
  import { IEC_NOTICE, SOLVE_MODES } from "./model.ts";

  interface Props {
    bankId: string;
    bank: Raw;
    locked: boolean;
    edit: Edit;
  }
  let { bankId, bank, locked, edit }: Props = $props();

  let problem = $state("");
  let method = $derived(shown(bank.method) || "neher-mcgrath");
  let mode = $derived(shown(bank.solveMode) || "B");

  function choose(event: Event, key: "method" | "solveMode") {
    problem = edit({ command: "bank.update", bankId, bank: { [key]: (event.currentTarget as HTMLSelectElement).value } }) ?? "";
  }
</script>

<label data-tip="method"><span class="tip">Method</span>
  <select value={method} disabled={locked} onchange={(event) => choose(event, "method")}>
    <option value="neher-mcgrath">Neher-McGrath</option>
    <option value="iec-style">IEC-style, unverified (no calculation)</option>
  </select>
</label>
{#if method === "iec-style"}<p class="notice" role="status">{IEC_NOTICE} Neher-McGrath is the validated reference.</p>{/if}
<label data-tip="solveMode"><span class="tip">Solve mode</span>
  <select value={mode} disabled={locked} onchange={(event) => choose(event, "solveMode")}>
    {#each SOLVE_MODES as item (item.id)}<option value={item.id}>{item.id}. {item.label}</option>{/each}
  </select>
</label>
<p class="note">{SOLVE_MODES.find((item) => item.id === mode)?.about ?? ""}</p>
<div class="limit">
  <Field label="Termination limit (°C)" tip="terminationLimit" value={shown(bank.terminationLimitC)} disabled={locked}
    hint="For every cable of 2 kV or less in this bank. Often 75." oncommit={(text) => edit({ command: "bank.update", bankId, bank: { terminationLimitC: text } })} />
</div>
{#if problem}<p class="problem" role="alert">{problem}</p>{/if}

<style>
  label { display: grid; gap: 0.15rem; font-size: 0.9rem; margin: 0 0 0.6rem; }
  .limit { margin: 0 0 0.6rem; }
</style>
