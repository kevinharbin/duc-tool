<!-- SPDX-License-Identifier: GPL-3.0-only -->
<script lang="ts">
  import { sizeSets, type SizedSets } from "../results/size-sets.ts";
  import { solveApart } from "./solver-client.ts";
  import type { CommandRequest } from "../commands/dispatch.ts";

  /** For a circuit that carries less than its feeder amps: finds how many sets do, with the conduits there are. */
  interface Props {
    project: unknown;
    bankId: string;
    circuitId: string;
    requiredA: number;
    locked: boolean;
    use: (commands: CommandRequest[]) => string | null;
  }
  let { project, bankId, circuitId, requiredA, locked, use }: Props = $props();

  let busy = $state("");
  let found = $state.raw<SizedSets | null>(null);
  let problem = $state("");
  let job: { live: boolean; cancel: () => void } | null = null;

  function stop() {
    if (job) {
      job.live = false;
      job.cancel();
    }
    job = null;
    busy = "";
  }

  $effect(() => {
    // An answer holds for the project it was found for.
    void project;
    void circuitId;
    found = null;
    problem = "";
    return stop;
  });

  async function find() {
    const mine = (job = { live: true, cancel: () => undefined as void });
    found = null;
    problem = "";
    busy = "Trying…";
    const answer = await sizeSets(project, bankId, circuitId, (bank, sets) => {
      busy = `Trying ${sets} sets…`;
      const solve = solveApart(bank, null, { maxIterations: 200, timeCapMs: 20_000 });
      mine.cancel = solve.cancel;
      return solve.promise.then((outcome) => (outcome.status === "done" ? outcome.result : null));
    }, () => mine.live);
    if (!mine.live) return;
    job = null;
    busy = "";
    if (typeof answer === "string") problem = answer;
    else found = answer;
  }
</script>

<div class="sets-needed" role="group" aria-label={`Sets for ${circuitId}`}>
  {#if busy}<span role="status">{busy}</span> <button type="button" onclick={stop}>Stop</button>
  {:else if found}
    <span role="status">{found.sets} sets of {circuitId} carry {found.totalA.toFixed(1)} A of the {requiredA} A needed, one set each in {found.conduitIds.join(", ")}.</span>
    <button type="button" disabled={locked} onclick={() => (problem = use(found!.commands) ?? "")}>Use {found.sets} sets</button>
  {:else}
    <button type="button" disabled={locked} onclick={() => void find()}>Find how many sets {circuitId} needs</button>
  {/if}
  {#if problem}<p class="problem" role="alert">{problem}</p>{/if}
</div>

<style>
  .sets-needed { margin: 0.5rem 0; padding: 0.5rem 0.6rem; background: #eef4f7; border-left: 3px solid #1f5a7a; }
  .problem { margin: 0.3rem 0 0; color: #a11d1d; }
</style>
