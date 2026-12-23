<!-- SPDX-License-Identifier: GPL-3.0-only -->
<script lang="ts">
  import { COMMENT_LIMIT } from "../commands/limits.ts";
  import { CONDUIT_MATERIALS, CONDUIT_TYPES, findConduitType, type ConduitMaterial } from "../library/conduits.ts";
  import type { DuctCheck } from "../library/duct-checks.ts";
  import type { BankLayout, Raw } from "../schema/layout.ts";
  import CommentBox from "./CommentBox.svelte";
  import Term from "./Term.svelte";
  import Field from "./Field.svelte";
  import { entryLength, shown, type Edit } from "./edit-types.ts";

  interface Props {
    bankId: string;
    conduits: Raw[];
    layout: BankLayout;
    checks: DuctCheck[];
    units: "us" | "si";
    locked: boolean;
    selectedId: string | null;
    /** The conduit fields a click on the drawing will place, or null. */
    placing: Raw | null;
    edit: Edit;
    onselect: (id: string | null) => void;
    onplacing: (fields: Raw | null) => void;
  }
  let { bankId, conduits, layout, checks, units, locked, selectedId, placing, edit, onselect, onplacing }: Props = $props();

  let material = $state<ConduitMaterial | "other">("sch40-pvc");
  let size = $state("");
  let innerDiameter = $state("");
  let outerDiameter = $state("");
  let steel = $state(false);
  let wallRho = $state("");
  let x = $state("");
  let y = $state("");
  let problem = $state("");
  let confirming = $state("");

  let sizes = $derived(CONDUIT_TYPES.filter((type) => type.material === material));
  let unit = $derived(units === "us" ? "in" : "mm");
  let selected = $derived(conduits.find((item) => item.id === selectedId) ?? null);
  let check = $derived(checks.find((item) => item.conduitId === selectedId) ?? null);
  let drawn = $derived(layout.conduits.find((item) => item.id === selectedId) ?? null);

  function fields(): Raw {
    const wall = wallRho.trim() ? { wallRho: wallRho.trim() } : {};
    return material === "other"
      ? { innerDiameter, outerDiameter, metallic: steel, magnetic: steel, ...wall }
      : { typeId: size, ...wall };
  }

  function ready(): string {
    if (material !== "other") return size ? "" : "Choose a size.";
    return innerDiameter.trim() && outerDiameter.trim() ? "" : "Enter the inside and outside diameter.";
  }

  function add() {
    problem = ready();
    if (problem) return;
    problem = edit({ command: "conduit.add", bankId, conduit: { ...fields(), x, y } }) ?? "";
    if (!problem) {
      x = "";
      y = "";
    }
  }

  function togglePlacing() {
    problem = placing ? "" : ready();
    if (problem) return;
    onplacing(placing ? null : fields());
  }

  const set = (id: string, key: string) => (text: string) => {
    const reason = edit({ command: "conduit.update", bankId, id, conduit: { [key]: text } });
    if (!reason && key === "id") onselect(text);
    return reason;
  };

  function remove(id: string, holds: string[]) {
    if (holds.length > 0 && confirming !== id) {
      confirming = id;
      return;
    }
    problem = edit({ command: "conduit.delete", bankId, id, withCircuits: holds.length > 0 }) ?? "";
    confirming = "";
    if (!problem) onselect(null);
  }

  function typeLabel(conduit: Raw): string {
    const type = findConduitType(shown(conduit.typeId));
    return type ? `${type.tradeSize} in ${type.materialLabel}` : "Entered size";
  }
</script>

<h2>Conduits</h2>
{#if conduits.length > 0}
  <div class="table-wrap">
    <table>
      <thead><tr><th>Id</th><th>Type</th><th>x ({unit})</th><th>y ({unit})</th></tr></thead>
      <tbody>
        {#each conduits as conduit, i (i)}
          {@const id = shown(conduit.id)}
          {@const place = layout.conduits.find((item) => item.index === i)}
          <tr class:selected={id === selectedId}>
            <td><button type="button" aria-pressed={id === selectedId} class:pressed={id === selectedId} onclick={() => onselect(id)}>{id}</button></td>
            <td>{typeLabel(conduit)}</td>
            <td><Field hideLabel tip="conduitX" label={`${id} x`} value={place ? entryLength(place.xM, units) : shown(conduit.x)} disabled={locked} oncommit={set(id, "x")} /></td>
            <td><Field hideLabel tip="conduitY" label={`${id} y`} value={place ? entryLength(place.yM, units) : shown(conduit.y)} disabled={locked} oncommit={set(id, "y")} /></td>
          </tr>
        {/each}
      </tbody>
    </table>
  </div>
  <p class="note">x is from the left face and y is down from the top face, both to the conduit centre.</p>
{/if}

{#if selected && selectedId}
  <h3>Conduit {selectedId}</h3>
  <div class="grid">
    <Field label="Id" tip="conduitId" numeric={false} value={selectedId} disabled={locked} oncommit={set(selectedId, "id")} />
    <Field label="Wall ρ" tip="wallRho" value={shown(selected.wallRho)} disabled={locked} oncommit={set(selectedId, "wallRho")}
      hint={selected.metallic === false ? "Needed for PVC. The library gives no value." : "Blank uses the steel default"} />
  </div>
  {#if drawn}
    {#if check && check.cableCount > 0}
      <p><Term tip="fill">Fill</Term> {check.fillPercent.toFixed(1)}%, {check.fillLimitPercent == null ? "not checked: a cable has no diameter yet" : `limit ${check.fillLimitPercent}% for ${check.cableCount === 1 ? "1 cable" : `${check.cableCount} cables`} [N11]`}.
        <Term tip="jamRatio">Jam ratio</Term> {check.jamRatio == null ? "n/a (only for exactly three equal cables)" : `${check.jamRatio.toFixed(2)}, avoid 2.8 to 3.2 [N12]`}.</p>
    {/if}
    {#each drawn.hints as hint (hint)}<p class="hint" role="status">{hint}</p>{/each}
  {/if}
  <CommentBox label="Conduit comment" tip="conduitComment" value={shown(selected.comment)} limit={COMMENT_LIMIT} disabled={locked} oncommit={set(selectedId, "comment")} />
  <button type="button" disabled={locked} onclick={() => remove(selectedId, drawn?.circuitIds ?? [])}>
    {confirming === selectedId ? `Delete with ${drawn?.circuitIds.join(", ")}` : "Delete conduit"}
  </button>
  {#if confirming === selectedId}<button type="button" onclick={() => (confirming = "")}>Keep</button>{/if}
{/if}

<h3>Add a conduit</h3>
<div class="grid">
  <label data-tip="conduitType"><span class="tip">Type</span>
    <select bind:value={material} disabled={locked} onchange={() => { size = ""; onplacing(null); }}>
      {#each CONDUIT_MATERIALS as item (item.id)}<option value={item.id}>{item.label}</option>{/each}
      <option value="other">Other</option>
    </select>
  </label>
  {#if material === "other"}
    <label data-tip="innerDiameter"><span class="tip">ID ({unit})</span> <input bind:value={innerDiameter} inputmode="decimal" disabled={locked} /></label>
    <label data-tip="outerDiameter"><span class="tip">OD ({unit})</span> <input bind:value={outerDiameter} inputmode="decimal" disabled={locked} /></label>
    <label class="check" data-tip="magneticSteel"><input type="checkbox" bind:checked={steel} disabled={locked} /> <span class="tip">Magnetic steel</span></label>
  {:else}
    <label data-tip="tradeSize"><span class="tip">Trade size</span>
      <select bind:value={size} disabled={locked} onchange={() => onplacing(null)}>
        <option value="">Choose</option>
        {#each sizes as type (type.id)}<option value={type.id}>{type.tradeSize} in (OD {type.odIn})</option>{/each}
      </select>
    </label>
  {/if}
  <label data-tip="wallRho"><span class="tip">Wall ρ ({units === "us" ? "C·cm/W" : "K·m/W"})</span> <input bind:value={wallRho} inputmode="decimal" disabled={locked} /></label>
  <label data-tip="conduitX"><span class="tip">x ({unit})</span> <input bind:value={x} inputmode="decimal" disabled={locked} /></label>
  <label data-tip="conduitY"><span class="tip">y ({unit})</span> <input bind:value={y} inputmode="decimal" disabled={locked} /></label>
</div>
<button type="button" disabled={locked} onclick={add}>Add at x, y</button>
<button type="button" disabled={locked} aria-pressed={placing != null} class:pressed={placing != null} onclick={togglePlacing}>
  {placing ? "Stop placing" : "Place on drawing"}
</button>
{#if problem}<p class="problem" role="alert">{problem}</p>{/if}

<style>
  .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(7.5rem, 1fr)); gap: 0.6rem; margin: 0.4rem 0 0.8rem; align-items: start; }
  td :global(.field) { width: 5.2rem; }
  td { white-space: normal; }
</style>
