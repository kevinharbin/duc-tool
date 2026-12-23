<!-- SPDX-License-Identifier: GPL-3.0-only -->
<script lang="ts">
  /** Saves the cross-section of the open bank. The optional layers are for DXF only, and off until they are chosen. */
  interface Props {
    /** An IEC-style bank has no results to draw. */
    iec: boolean;
    /** False in mode B, which has no heat map. */
    heatMap: boolean;
    onimage: (format: "svg" | "png") => void;
    ondxf: (layers: string[]) => void;
    /** Asks how to save the drawings of every bank. */
    onall: () => void;
  }
  let { iec, heatMap, onimage, ondxf, onall }: Props = $props();
  let comments = $state(false);
  let results = $state(false);
  let heat = $state(false);

  function saveDxf() {
    ondxf([...(comments ? ["comments"] : []), ...(results && !iec ? ["results"] : []), ...(heat && heatMap && !iec ? ["heat-map"] : [])]);
  }
</script>

<div class="export">
  <p>Export drawing (this bank):
    <button type="button" onclick={saveDxf}>DXF</button>
    <button type="button" onclick={() => onimage("svg")}>SVG</button>
    <button type="button" onclick={() => onimage("png")}>PNG</button>
  </p>
  <p class="layers">Also in the DXF:
    <label data-tip="dxfComments"><input type="checkbox" bind:checked={comments} /> <span class="tip">Comments</span></label>
    {#if !iec}
      <label data-tip="dxfResults"><input type="checkbox" bind:checked={results} /> <span class="tip">Results</span></label>
      {#if heatMap}<label data-tip="dxfHeatMap"><input type="checkbox" bind:checked={heat} /> <span class="tip">Heat map</span></label>{/if}
    {/if}
  </p>
  <p><button type="button" onclick={onall}>Export drawings (all banks, DXF)…</button></p>
</div>

<style>
  p { margin: 0.35rem 0; }
  .layers { display: flex; flex-wrap: wrap; gap: 0.35rem 1rem; }
  label { white-space: nowrap; }
</style>
