<!-- SPDX-License-Identifier: GPL-3.0-only -->
<script lang="ts">
  /** Results per conduit, per shielded circuit and per position. Core spec sections 5 and 9. */
  import { POSITION_HELP } from "../library/help.ts";
  import { positionColumns, type ResultsSummary } from "../results/summary.ts";
  import Term from "./Term.svelte";

  interface Props {
    summary: ResultsSummary;
    units: "us" | "si";
    stale: boolean;
    selected: string[];
    onselect: (conduitId: string) => void;
  }
  let { summary, units, stale, selected, onselect }: Props = $props();

  let wanted = $state<"normal" | "emergency">("normal");
  let shownVariant = $state<"basic" | "reinforced">("basic");
  let variants = $derived(summary.variants.filter((item) => item.normal));
  let variant = $derived(variants.find((item) => item.variant === shownVariant) ?? variants[0]);
  let rating = $derived<"normal" | "emergency">(wanted === "emergency" && variant?.emergency ? "emergency" : "normal");
  let shown = $derived(variant?.[rating] ?? null);
  let columns = $derived(positionColumns(units, shown?.positions ?? []));

  const number = (value: number | null, digits: number) => (value == null || !Number.isFinite(value) ? "—" : value.toFixed(digits));
  const BONDING: Record<string, string> = { "both-ends": "Both ends", "single-point": "Single-point", "cross-bonded": "Cross-bonded", none: "None" };
  let xm = $derived(units === "us" ? { unit: "µΩ/ft", scale: 1 } : { unit: "µΩ/m", scale: 1 / 0.3048 });
</script>

{#snippet caption(what: string)}
  <caption>{what}. {variant?.variant === "reinforced" ? "Reinforced · " : ""}{summary.caption} · {rating} rating{#if stale}{" "}<span class="mark">STALE</span>{/if}{#if summary.exampleData}{" "}<span class="mark">EXAMPLE DATA</span>{/if}</caption>
{/snippet}

{#if shown}
  <p class="pickers">
    {#if variants.length > 1}
      <label data-tip="reinforced"><span class="tip">Variant</span>
        <select value={variant?.variant} onchange={(event) => (shownVariant = event.currentTarget.value === "reinforced" ? "reinforced" : "basic")}>
          <option value="basic">Basic</option><option value="reinforced">Reinforced</option>
        </select>
      </label>
    {/if}
    {#if variant?.emergency}
      <label data-tip="ratingPicker"><span class="tip">Rating</span>
        <select value={rating} onchange={(event) => (wanted = event.currentTarget.value === "emergency" ? "emergency" : "normal")}>
          <option value="normal">Normal</option><option value="emergency">Emergency</option>
        </select>
      </label>
    {/if}
  </p>

  <div class="table-wrap" data-results="conduits">
    <table>
      {@render caption("Per conduit")}
      <thead><tr><th>Conduit</th><th>{summary.solveMode === "C" ? "Load per conductor (A)" : "Ampacity per conductor (A)"}</th><th>Hottest conductor (°C)</th><th>Limit (°C)</th></tr></thead>
      <tbody>
        {#each shown.conduits as duct (duct.conduitId)}
          <tr class:selected={selected.includes(duct.conduitId)}>
            <td><button type="button" aria-pressed={selected.includes(duct.conduitId)} onclick={() => onselect(duct.conduitId)}>{duct.conduitId}</button></td>
            <td>{duct.currents.map((item) => `${item.circuitId}${item.split && item.phases ? ` (${item.phases})` : ""} ${number(item.currentA, 1)}${item.entered && summary.solveMode !== "C" ? " entered load" : ""}`).join(", ") || "—"}</td>
            <td class:over={duct.overLimit}>{number(duct.temperatureC, 1)}{duct.overLimit ? " over its limit" : ""}</td>
            <td>{number(duct.limitC, 1)}</td>
          </tr>
        {/each}
      </tbody>
    </table>
  </div>

  {#if shown.shields.length > 0}
    <div class="table-wrap" data-results="shields">
      <table>
        {@render caption("Shielded circuits, B.8 check [N22] [N24]")}
        <thead><tr>
          <th>Circuit</th><th><Term tip="bonding">Bonding</Term></th><th><Term tip="xm">Xm ({xm.unit})</Term></th><th><Term tip="ysc">Ysc</Term></th><th><Term tip="b8Factor">B.8 factor</Term></th>
          <th>Full result (A)</th><th><Term tip="b8Current">B.8 result (A)</Term></th><th><Term tip="standingVoltage">Standing voltage (V)</Term></th><th>Notes</th>
        </tr></thead>
        <tbody>
          {#each shown.shields as row (row.circuitId)}
            <tr>
              <td>{row.circuitId}</td><td>{BONDING[row.bonding] ?? row.bonding}</td>
              <td>{number(row.xmMicroOhmPerFt * xm.scale, 2)}{row.approximate ? " approx." : ""}</td>
              <td>{number(row.ysc, 4)}</td><td>{number(row.factor, 4)}</td>
              <td>{number(row.currentA, 1)}</td>
              <td class:over={row.fullLessConservativeThanB8}>{number(row.correctedCurrentA, 1)}{row.fullLessConservativeThanB8 ? " more than 2% below the full result" : ""}</td>
              <td>{number(row.standingVoltageV, 1)}</td>
              <td class="wrap">{row.geometry}{row.note ? `. ${row.note}` : ""}</td>
            </tr>
          {/each}
        </tbody>
      </table>
    </div>
  {/if}

  <details>
    <summary>Intermediate values per position</summary>
    <div class="table-wrap" data-results="positions">
      <table>
        {@render caption("Hottest conductor of each circuit in each conduit")}
        <thead><tr><th>Conduit</th><th>Circuit</th>{#each columns as column (column.key)}<th><Term tip={POSITION_HELP[column.key]!}>{column.label}{column.unit ? ` (${column.unit})` : ""}</Term></th>{/each}</tr></thead>
        <tbody>
          {#each shown.positions as row (`${row.conduitId}|${row.circuitId}|${row.conductor.kind}`)}
            <tr class:selected={selected.includes(row.conduitId)}>
              <td>{row.conduitId}</td><td>{row.circuitId}{row.conductor.kind === "neutral" ? " neutral" : ""}{row.phases && row.conductor.kind !== "neutral" ? ` (${row.phases})` : ""}{row.conductor.overLimit ? ", over its limit" : row.limiting ? ", limiting" : ""}</td>
              {#each columns as column (column.key)}<td>{number(column.value(row.conductor), column.digits)}</td>{/each}
            </tr>
          {/each}
        </tbody>
      </table>
    </div>
  </details>
{/if}

<style>
  .pickers { display: flex; flex-wrap: wrap; gap: 1rem; margin: 0.8rem 0 0; }
  select, button { font: inherit; }
  button { padding: 0.15rem 0.5rem; border: 1px solid #c9c0b2; border-radius: 0.35rem; background: #fff; color: inherit; cursor: pointer; }
  table { width: max-content; min-width: 100%; border-collapse: collapse; background: #fff; margin-bottom: 0.8rem; }
  caption { text-align: left; font-weight: 650; padding: 0.4rem 0; }
  th, td { border-bottom: 1px solid #e4ddd2; text-align: left; padding: 0.35rem 0.5rem; white-space: nowrap; font-variant-numeric: tabular-nums; }
  .wrap { white-space: normal; min-width: 12rem; }
  .selected { background: #f3e2d4; }
  .over { color: #a11d1d; font-weight: 650; }
  .mark { font-size: 0.75rem; letter-spacing: 0.04em; font-weight: 700; }
  summary { cursor: pointer; font-weight: 650; padding: 0.3rem 0; }
</style>
