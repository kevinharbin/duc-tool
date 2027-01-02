<!-- SPDX-License-Identifier: GPL-3.0-only -->
<script lang="ts">
  /** The inside of one 3/C or 4/C cable, enlarged. The bank drawing shows the same at its own scale. */
  import { cableCircles } from "../drawing/cable-circles.ts";
  import { IN_PER_M } from "../engine/units.ts";
  import { cableSection } from "../schema/cable-section.ts";
  import { circuitCableDiameterM, type Raw } from "../schema/layout.ts";

  interface Props {
    circuit: Raw;
    units: "us" | "si";
  }
  let { circuit, units }: Props = $props();
  let overallM = $derived(circuitCableDiameterM(circuit, units));
  let section = $derived(overallM == null ? null : cableSection(circuit, overallM, units));
</script>

{#if section && overallM != null}
  {@const half = (overallM / 2) * IN_PER_M}
  <figure>
    <svg viewBox="{-half * 1.03} {-half * 1.03} {half * 2.06} {half * 2.06}" role="img" aria-label="Cross-section of the cable: {section.note}">
      <circle r={half} class="jacket" />
      {#each cableCircles(section) as part, i (i)}
        <circle data-part={part.part} cx={part.xM * IN_PER_M} cy={part.yM * IN_PER_M} r={part.radiusM * IN_PER_M} fill={part.fill} stroke={part.stroke ?? "#1c1915"} />
      {/each}
    </svg>
    <figcaption>{section.note}. Enlarged. White is insulation, green is a ground.</figcaption>
  </figure>
{/if}

<style>
  figure { display: flex; align-items: center; gap: 0.8rem; margin: 0.5rem 0; }
  svg { flex: none; width: 7.5rem; height: 7.5rem; }
  circle { stroke-width: 1; vector-effect: non-scaling-stroke; }
  .jacket { fill: #4a453d; stroke: #1c1915; }
  figcaption { font-size: 0.9rem; }
</style>
