<!-- SPDX-License-Identifier: GPL-3.0-only -->
<script lang="ts">
  /** Calculation method and solve mode of one bank. */
  import type { Raw } from "../schema/layout.ts";
  import Field from "./Field.svelte";
  import { shown, type Edit } from "./edit-types.ts";
  import { IEC_LABEL, IEC_NOTICE } from "../engine/iec.ts";
  import { SOLVE_MODES } from "./model.ts";
  import { POWER_FREQUENCIES_HZ } from "../commands/editor.ts";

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

  let hz = $derived(Number(shown(bank.frequencyHz) || 60));

  function choose(event: Event, key: "method" | "solveMode" | "frequencyHz") {
    problem = edit({ command: "bank.update", bankId, bank: { [key]: (event.currentTarget as HTMLSelectElement).value } }) ?? "";
  }
</script>

<label data-tip="method"><span class="tip">Method</span>
  <select value={method} disabled={locked} onchange={(event) => choose(event, "method")}>
    <option value="neher-mcgrath">Neher-McGrath</option>
    <option value="iec-style">{IEC_LABEL}</option>
  </select>
</label>
{#if method === "iec-style"}<p class="notice" role="status">{IEC_NOTICE}</p>{/if}
<label data-tip="solveMode"><span class="tip">Solve mode</span>
  <select value={mode} disabled={locked} onchange={(event) => choose(event, "solveMode")}>
    {#each SOLVE_MODES as item (item.id)}<option value={item.id}>{item.id}. {item.label}</option>{/each}
  </select>
</label>
<p class="note">{SOLVE_MODES.find((item) => item.id === mode)?.about ?? ""}</p>
<label data-tip="frequency"><span class="tip">Frequency</span>
  <select value={String(hz)} disabled={locked} onchange={(event) => choose(event, "frequencyHz")}>
    {#each [...new Set([...POWER_FREQUENCIES_HZ, hz])] as item (item)}<option value={String(item)}>{item} Hz</option>{/each}
  </select>
</label>
<div class="limit">
  <Field label="Termination limit (°C)" tip="terminationLimit" value={shown(bank.terminationLimitC)} disabled={locked}
    hint="For every cable of 2 kV or less in this bank. Often 75." oncommit={(text) => edit({ command: "bank.update", bankId, bank: { terminationLimitC: text } })} />
</div>
{#if problem}<p class="problem" role="alert">{problem}</p>{/if}

<style>
  label { display: grid; gap: 0.15rem; font-size: 0.9rem; margin: 0 0 0.6rem; }
  .limit { margin: 0 0 0.6rem; }
</style>
