<!-- SPDX-License-Identifier: GPL-3.0-only -->
<script lang="ts">
  /** The Results step: what the drawing shows, and where each circuit is limited. Core spec section 9. */
  import type { ResultsSummary, VariantSummary } from "../results/summary.ts";

  interface Props {
    summary: ResultsSummary | null;
    variant: VariantSummary | null;
    stale: boolean;
    showHeat: boolean;
    onheat: (on: boolean) => void;
    /** Prints the report of this bank, with every position when asked. */
    onreport: (allPositions: boolean) => void;
    /** Prints the reports of all banks as one document. */
    onreports: (allPositions: boolean) => void;
    /** Saves the tables of this bank. */
    ontables: (format: "xlsx" | "csv") => void;
  }
  let { summary, variant, stale, showHeat, onheat, onreport, onreports, ontables }: Props = $props();
  let allPositions = $state(false);
</script>

<h2>Results</h2>
{#if summary && variant?.normal}
  <p><strong>{variant.variant === "reinforced" ? "Reinforced · " : ""}{summary.caption}</strong>{#if stale}{" "}<span class="mark">STALE</span>{/if}{#if summary.exampleData}{" "}<span class="mark">EXAMPLE DATA</span>{/if}</p>
  {#if variant.heatMap}
    <label class="check" data-tip="heatMap"><input type="checkbox" checked={showHeat} onchange={(event) => onheat(event.currentTarget.checked)} /> <span class="tip">Heat map on the drawing</span></label>
    <p class="note">The drawing shows the hottest conductor temperature in each conduit.</p>
  {:else}
    <p class="note">The drawing shows the ampacity in each conduit, per conductor. In mode B each circuit runs at its own limit, so there is no heat map.</p>
  {/if}
  <h3>Hottest conductor of each circuit</h3>
  <ul>
    {#each variant.normal.positions.filter((item) => item.hottest) as item (`${item.conduitId}|${item.circuitId}`)}
      <li>{item.circuitId}: conduit {item.conduitId}, {item.conductor.temperatureC?.toFixed(1) ?? "—"} °C{item.conductor.overLimit ? ", over its limit" : item.limiting ? ", at its limit" : ""}</li>
    {/each}
  </ul>
  <p class="note">The tables under the drawing give one row per circuit, then the values per conduit and per position.</p>
  <h3>Report</h3>
  <label class="check" data-tip="reportPositions"><input type="checkbox" bind:checked={allPositions} /> <span class="tip">Intermediate values for every position</span></label>
  <button type="button" onclick={() => onreport(allPositions)}>Export report (this bank)…</button>
  <button type="button" onclick={() => onreports(allPositions)}>Export reports (all banks, one PDF)…</button>
  <p class="note">Opens the print window. Choose Save as PDF there, on Letter paper.</p>
  <h3>Tables</h3>
  <button type="button" onclick={() => ontables("xlsx")}>Export tables (Excel)</button>
  <button type="button" onclick={() => ontables("csv")}>Export tables (CSV)</button>
  <p class="note">Positions, conduits, circuits, cables and results of this bank, in the project units.</p>
{:else if summary && summary.variants.length > 0}
  <p>The last run did not finish, so there are no final results to show.</p>
{:else}
  <p>Run the bank to see its results on the drawing and in the tables.</p>
{/if}

<style>
  .mark { font-size: 0.75rem; letter-spacing: 0.04em; font-weight: 700; }
  ul { margin: 0.25rem 0 0.6rem; padding-left: 1.2rem; }
</style>
