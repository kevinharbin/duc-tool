<!-- SPDX-License-Identifier: GPL-3.0-only -->
<script lang="ts">
  /** Run panel: estimate, caps, progress, Cancel. Core spec section 5. */
  import { DEFAULT_MAX_ITERATIONS, DEFAULT_TIME_CAP_MS } from "../engine/limits.ts";
  import type { SolveProgress } from "../engine/solve.ts";
  import type { RunEstimate } from "./estimate.ts";

  interface Props {
    methodLabel: string;
    solveMode: string;
    estimate: RunEstimate | null;
    running: boolean;
    progress: SolveProgress | null;
    stale: boolean;
    blocked: boolean;
    maxIterations: number;
    timeCapS: number;
    onrun: () => void;
    oncancel: () => void;
    oniterations: (value: number) => void;
    ontimecap: (value: number) => void;
    onraisecap: () => void;
    bankCount: number;
    /** What a run of all banks is doing now. Empty when there is none. */
    allBusy: string;
    onrunall: () => void;
  }
  let {
    methodLabel,
    solveMode,
    estimate,
    running,
    progress,
    stale,
    blocked,
    maxIterations,
    timeCapS,
    onrun,
    oncancel,
    oniterations,
    ontimecap,
    onraisecap,
    bankCount,
    allBusy,
    onrunall,
  }: Props = $props();

  function readPositive(event: Event, fallback: number): number {
    const value = Number((event.currentTarget as HTMLInputElement).value);
    return Number.isFinite(value) && value > 0 ? value : fallback;
  }
</script>

<div class="run-panel">
  <p>{methodLabel || (blocked ? "No bank open" : "This bank still needs some values. Results lists them.")}{methodLabel && solveMode ? `, solve mode ${solveMode}` : ""}</p>
  {#if estimate}
    <p class="estimate">Pre-run estimate: {estimate.label}.</p>
    {#if estimate.overCap}
      <p class="hint" role="status">The estimate is over the {timeCapS} s time cap.
        <button type="button" onclick={onraisecap}>Raise the cap for this run only</button>
      </p>
    {/if}
  {/if}
  <label data-tip="iterationCap"><span class="tip">Iteration cap</span>
    <input type="number" min="1" step="1" value={maxIterations} disabled={running} onchange={(event) => oniterations(readPositive(event, DEFAULT_MAX_ITERATIONS))} />
  </label>
  <label data-tip="timeCap"><span class="tip">Time cap (s)</span>
    <input type="number" min="1" step="1" value={timeCapS} disabled={running} onchange={(event) => ontimecap(readPositive(event, DEFAULT_TIME_CAP_MS / 1000))} />
  </label>
  <p class="actions">
    <button type="button" disabled={blocked || running || allBusy !== ""} onclick={onrun}>Run</button>
    {#if bankCount > 1}<button type="button" disabled={blocked || running || allBusy !== ""} onclick={onrunall}>Run all {bankCount} banks</button>{/if}
    <button type="button" disabled={!running && !allBusy} onclick={oncancel}>Cancel</button>
  </p>
  {#if allBusy}
    <p class="progress" role="status">{allBusy}</p>
  {:else if running && progress}
    <p class="progress" role="status">
      Iteration {progress.iteration}, residual {Number.isFinite(progress.residualC) ? progress.residualC.toFixed(4) : "—"} °C,
      {Number.isFinite(progress.residualA) ? progress.residualA.toFixed(4) : "—"} A,
      {(progress.elapsedMs / 1000).toFixed(1)} s.
    </p>
  {:else if running}
    <p class="progress" role="status">Solving in the background…</p>
  {/if}
  {#if stale}
    <p class="stale" role="status">Results are stale. They belong to an earlier bank, or the last run was cancelled.</p>
  {/if}
</div>

<style>
  .run-panel { display: grid; gap: 0.45rem; }
  .estimate { margin: 0; }
  .actions { display: flex; gap: 0.4rem; margin: 0; }
  .progress, .stale { margin: 0; }
  .stale { font-weight: 650; color: #8a2b0b; }
  label { display: grid; gap: 0.15rem; font-size: 0.9rem; }
  input { font: inherit; width: 100%; padding: 0.3rem 0.45rem; border: 1px solid #a99f8f; border-radius: 0.3rem; }
</style>
