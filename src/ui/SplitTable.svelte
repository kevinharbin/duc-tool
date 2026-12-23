<!-- SPDX-License-Identifier: GPL-3.0-only -->
<script lang="ts">
  /** "Split phases…": a conduit for each cable of one circuit. Core spec section 9. Applied as one change. */
  import Term from "./Term.svelte";
  import { isRaw, type Raw } from "../schema/layout.ts";
  import { circuitPlaces, isSplit, placesToFields, setCountOf, type Place } from "../schema/split.ts";
  import { shown, type Edit } from "./edit-types.ts";

  interface Props {
    bankId: string;
    circuit: Raw;
    conduits: { id: string; metallic: boolean }[];
    locked: boolean;
    edit: Edit;
  }
  let { bankId, circuit, conduits, locked, edit }: Props = $props();

  let id = $derived(shown(circuit.id));
  let places = $derived(circuitPlaces(circuit));
  let sets = $derived(setCountOf(circuit));
  /** Choices not applied yet, by row. */
  let chosen = $state<Record<number, string>>({});
  let problem = $state("");

  $effect(() => {
    void circuit;
    chosen = {};
  });

  function name(place: Place): string {
    if (place.phase === "ground") {
      const ground = Array.isArray(circuit.grounds) ? circuit.grounds[place.ground!] : null;
      return `Ground ${place.ground! + 1}${isRaw(ground) ? `, ${shown(ground.count ?? 1)} × ${shown(ground.size)}` : ""}`;
    }
    return `${place.phase === "N" ? "Neutral" : `Phase ${place.phase}`}${sets > 1 ? `, set ${place.set}` : ""}`;
  }

  function apply(next: Place[]) {
    const { conduitId, placements, neutral, grounds } = placesToFields(circuit, next);
    problem = (placements === undefined
      ? edit({ command: "circuit.move", bankId, id, conduitId: String(conduitId) })
      : edit({ command: "circuit.update", bankId, id, circuit: { placements, ...(neutral ? { neutral } : {}), ...(grounds ? { grounds } : {}) } })) ?? "";
  }
</script>

<details>
  <summary>Split phases…</summary>
  <p class="note"><Term tip="splitCircuit">What is a split circuit?</Term></p>
  <p class="note">Give each cable a conduit. A circuit can only be split across nonmetallic conduit [N29], and each conduit it uses needs at least one phase. A cable can also be dragged on the drawing.</p>
  {#each places as place, i (`${place.phase}${place.set ?? ""}${place.ground ?? ""}`)}
    <label class="row" data-tip="splitPlace"><span class="tip">{name(place)}</span>
      <select aria-label={`${id} ${name(place)} conduit`} value={chosen[i] ?? place.conduitId} disabled={locked} onchange={(event) => (chosen[i] = event.currentTarget.value)}>
        {#each conduits as conduit (conduit.id)}<option value={conduit.id}>{conduit.id}{conduit.metallic ? " (metallic)" : ""}</option>{/each}
      </select>
    </label>
  {/each}
  {#if problem}<p class="problem" role="alert">{problem}</p>{/if}
  <button type="button" disabled={locked || Object.keys(chosen).length === 0} onclick={() => apply(places.map((place, i) => ({ ...place, conduitId: chosen[i] ?? place.conduitId })))}>Apply</button>
  {#if isSplit(circuit)}
    <button type="button" disabled={locked} onclick={() => apply(places.map((place) => ({ ...place, conduitId: places[0]!.conduitId })))}>Put back together in {places[0]?.conduitId}</button>
  {/if}
</details>

<style>
  details { margin: 0.5rem 0; }
  .row { display: flex; align-items: center; justify-content: space-between; gap: 0.6rem; margin: 0.25rem 0; max-width: 22rem; }
</style>
