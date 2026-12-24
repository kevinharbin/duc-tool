<!-- SPDX-License-Identifier: GPL-3.0-only -->
<script lang="ts">
  import { concreteCover, COVER_MIN_IN } from "../engine/geometry.ts";
  import { IN_PER_M } from "../engine/units.ts";
  import type { BankLayout, Raw } from "../schema/layout.ts";
  import Term from "./Term.svelte";
  import Field from "./Field.svelte";
  import { shownIn } from "../schema/unit-fields.ts";
  import type { Edit, Origin } from "./edit-types.ts";
  import { formatLength } from "./model.ts";

  interface Props {
    bankId: string;
    envelope: Raw | null;
    layout: BankLayout;
    units: "us" | "si";
    locked: boolean;
    origin: Origin;
    edit: Edit;
  }
  const setInstallation = (event: Event) => (fitProblem = edit({ command: "bank.update", bankId, bank: { installation: (event.currentTarget as HTMLSelectElement).value } }) ?? "");
  let { bankId, envelope, layout, units, locked, origin, edit }: Props = $props();

  let unit = $derived(units === "us" ? "in" : "mm");
  let covers = $derived(concreteCover({ envelope: layout.noConcrete ? null : layout.envelope, conduits: layout.conduits }));
  let fitProblem = $state("");

  const set = (key: "width" | "height" | "topDepth") => (text: string) =>
    edit({ command: "geometry.set", bankId, envelope: { [key]: text } });
</script>

<h2>Geometry</h2>
<p class="note">A plain number is taken as {unit === "in" ? "inches" : "millimetres"}. A unit can be typed, such as 36 in or 914 mm.</p>
<label class="installation" data-tip="installation"><span class="tip">Installation</span>
  <select value={layout.noConcrete ? "direct-buried-conduit" : "duct-bank"} disabled={locked} onchange={setInstallation}>
    <option value="duct-bank">In concrete</option>
    <option value="direct-buried-conduit">Directly in the earth, no concrete</option>
  </select>
</label>
{#if layout.noConcrete}<p class="note">The size below is then only the outline of the group on the drawing. Its top depth sets how deep everything lies.</p>{/if}
<div class="grid">
  <Field label="Width" tip="envelopeWidth" value={shownIn(envelope?.width, units, "section")} origin={origin("envelope.width")} disabled={locked} oncommit={set("width")} />
  <Field label="Height" tip="envelopeHeight" value={shownIn(envelope?.height, units, "section")} origin={origin("envelope.height")} disabled={locked} oncommit={set("height")} />
  <Field label="Top depth" tip="topDepth" value={shownIn(envelope?.topDepth, units, "section")} origin={origin("envelope.topDepth")} disabled={locked} oncommit={set("topDepth")} hint={layout.noConcrete ? "Grade to top of outline" : "Grade to top of concrete"} />
</div>
<button type="button" disabled={locked || layout.conduits.length === 0} onclick={() => (fitProblem = edit({ command: "geometry.fitCover", bankId }) ?? "")}>
  Set dimensions based on standard cover
</button>
{#if fitProblem}<p class="problem" role="alert">{fitProblem}</p>{/if}
<p class="note">Standard cover is {COVER_MIN_IN.top} in top and bottom and {COVER_MIN_IN.left} in at the sides. The conduits keep their spacing and the top depth does not change.</p>

{#if !layout.noConcrete}
<h3>Concrete <Term tip="cover">cover</Term></h3>
{#if covers.length === 0}
  <p class="note">Cover is shown once a conduit is inside the concrete.</p>
{:else}
  <table>
    <thead><tr><th>Face</th><th>Cover</th><th>Nearest</th></tr></thead>
    <tbody>
      {#each covers as cover (cover.face)}
        {@const thin = cover.coverM * IN_PER_M < COVER_MIN_IN[cover.face] - 1e-4}
        <tr class:thin>
          <td>{cover.face}</td>
          <td>{formatLength(cover.coverM, units)}{thin ? ` (under ${COVER_MIN_IN[cover.face]} in)` : ""}</td>
          <td>{cover.conduitId}</td>
        </tr>
      {/each}
    </tbody>
  </table>
{/if}
{/if}

<style>
  .installation { display: grid; gap: 0.15rem; max-width: 20rem; }
  .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(7rem, 1fr)); gap: 0.6rem; margin: 0.5rem 0 0.8rem; }
  .thin { color: #8a2b0b; font-weight: 650; }
</style>
