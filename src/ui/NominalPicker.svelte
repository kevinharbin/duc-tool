<!-- SPDX-License-Identifier: GPL-3.0-only -->
<script lang="ts">
  /** Short way to a cable while its maker is not known. See library/nominal.ts. */
  import { untrack } from "svelte";
  import "../commands/register-cables.ts";
  import { executeCommand, type Session } from "../commands/dispatch.ts";
  import type { HelpKey } from "../library/help.ts";
  import type { NominalLevel } from "../library/nominal.ts";

  interface Props {
    project: Session;
    start?: Record<string, string>;
    onresolve: (id: string | null) => void;
  }
  let { project, start = {}, onresolve }: Props = $props();

  // The start is read once. Later choices are the user's.
  let selection = $state<Record<string, string>>(untrack(() => ({ ...start })));
  const LEVEL_HELP: Record<NominalLevel, HelpKey> = { voltage: "nominalVoltage", insulation: "nominalInsulation", type: "nominalType", material: "material", size: "size" };
  const METAL: Record<string, string> = { Cu: "Copper", Al: "Aluminum" };

  let view = $derived(executeCommand(project, { command: "cable.pick", nominal: true, selection }).nominal);
  let resolvedId = $derived(view?.resolvedId ?? null);
  // Only a new cable is reported. What the form does with it must not call this again.
  $effect(() => {
    const id = resolvedId;
    untrack(() => onresolve(id));
  });
</script>

<section aria-label="Nominal cable">
  {#each view?.levels ?? [] as level (level.level)}
    <label class="level" data-tip={LEVEL_HELP[level.level]}><span class="tip">{level.label}</span>
      <!-- A choice below stays when it still exists for the new choice above it. -->
      <select value={level.selected ?? ""} onchange={(event) => (selection = { ...selection, [level.level]: event.currentTarget.value })}>
        {#if level.selected == null}<option value="">Choose</option>{/if}
        {#each level.choices as choice (choice)}<option value={choice}>{METAL[choice] ?? choice}</option>{/each}
      </select>
    </label>
  {/each}
  {#if view?.note}<p class="gap" role="status">{view.note}</p>{/if}
  {#if view?.resolved && view.odIn}
    {@const [least, most] = view.odIn}
    <div class="resolved" aria-live="polite">
      <p><strong>Nominal, based on</strong> {view.resolved.sourceTag}</p>
      <p>Overall diameter {view.resolved.odIn} in.
        {view.standsFor === 1 ? "It is the only built-in cable of this kind." : `It has the lowest ampacity of the ${view.standsFor} built-in cables of this kind${least === most ? "" : `, which are ${least} to ${most} in across`}.`}</p>
      {#each view.resolved.dataWarnings as item (item)}<p class="data-warning">{item}</p>{/each}
    </div>
  {/if}
</section>

<style>
  .level { margin: 0 0 0.7rem; }
  select { font: inherit; width: 100%; padding: 0.35rem 0.45rem; border: 1px solid #c9c0b2; border-radius: 0.3rem; background: #fff; }
  .resolved { background: #fff; border: 1px solid #ddd5c8; border-radius: 0.4rem; padding: 0.4rem 0.6rem; }
  .resolved p { margin: 0.2rem 0; }
  .gap { margin: 0.3rem 0; padding: 0.3rem 0.5rem; background: #fff4d6; border-left: 3px solid #c99a1c; }
  .data-warning { padding: 0.3rem 0.5rem; background: #fff4d6; border-left: 3px solid #c99a1c; }
</style>
