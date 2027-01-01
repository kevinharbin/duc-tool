<!-- SPDX-License-Identifier: GPL-3.0-only -->
<script lang="ts">
  /** The result of every bank that has been run, one column each. A circuit that runs through several banks is governed by its lowest ampacity. */
  import type { BankSolveReport } from "../engine/report.ts";

  interface Props {
    banks: { id: string; name: string; result: BankSolveReport | null; stale: boolean; /** What cable each circuit has. */ cables: Record<string, string> }[];
    units: "us" | "si";
  }
  let { banks, units }: Props = $props();

  let run = $derived(banks.filter((bank) => bank.result?.normal?.final).map((bank) => ({ ...bank, normal: bank.result!.normal!, atLoad: bank.result!.solveMode === "C" })));
  let rows = $derived([...new Set(run.flatMap((bank) => bank.normal.circuits.map((item) => item.id)))].map((id) => {
    const cells = run.map((bank) => ({ bank, circuit: bank.normal.circuits.find((item) => item.id === id) ?? null }));
    // The same id with another cable is another circuit.
    const lowestOf = (cable: string | undefined) => {
      const amps = cells.flatMap(({ bank, circuit }) => (circuit?.currentA != null && !bank.atLoad && circuit.role === "solve-for" && bank.cables[id] === cable ? [circuit.currentA] : []));
      return amps.length > 1 ? Math.min(...amps) : null;
    };
    return { id, cells: cells.map(({ bank, circuit }) => ({
      key: bank.id,
      text: !circuit ? "" : bank.atLoad || circuit.role !== "solve-for" ? `${circuit.currentA?.toFixed(1) ?? "—"} A load, ${circuit.temperatureC?.toFixed(1) ?? "—"} °C` : `${circuit.currentA?.toFixed(1) ?? "—"} A`,
      over: circuit?.overLimit ?? false,
      lowest: !bank.atLoad && circuit?.role === "solve-for" && circuit.currentA === lowestOf(bank.cables[id]),
    })) };
  }));
  const heat = (bank: (typeof run)[number]) => bank.normal.conduits.reduce((sum, item) => sum + (units === "us" ? item.totalLossWPerFt : item.totalLossWPerM), 0);
</script>

{#if banks.length > 1}
  <h3>All banks</h3>
  {#if run.length === 0}
    <p class="note">Run all banks in the Run step to see them side by side.</p>
  {:else}
    <div class="table-wrap" data-all-banks>
      <table>
        <thead><tr><th>Circuit</th>{#each run as bank (bank.id)}<th>{bank.name}{bank.result?.verified ? "" : ` (${bank.result?.methodLabel})`}{bank.stale ? " (STALE)" : ""}</th>{/each}</tr></thead>
        <tbody>
          {#each rows as row (row.id)}
            <tr><td>{row.id}</td>{#each row.cells as cell (cell.key)}<td class={{ lowest: cell.lowest, over: cell.over }}>{cell.text}{cell.over ? " over limit" : ""}{cell.lowest ? " lowest" : ""}</td>{/each}</tr>
          {/each}
          <tr class="heat"><td>Heat given off</td>{#each run as bank (bank.id)}<td>{heat(bank).toFixed(1)} {units === "us" ? "W/ft" : "W/m"}</td>{/each}</tr>
        </tbody>
      </table>
    </div>
    <p class="note">Normal rating, per conductor. Where one circuit runs through several banks, under the same id and with the same cable, the lowest ampacity governs it. The heat is at these currents, and is a peak where the load factor is below 100%.{run.length < banks.length ? ` Not run: ${banks.filter((bank) => !run.some((item) => item.id === bank.id)).map((bank) => bank.name).join(", ")}.` : ""}</p>
  {/if}
{/if}

<style>
  .lowest { font-weight: 700; }
  .over { color: #a11d1d; }
  .heat td { border-top: 1px solid #1c1915; }
</style>
