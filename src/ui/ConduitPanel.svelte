<!-- SPDX-License-Identifier: GPL-3.0-only -->
<script lang="ts">
  import type { SizeSet } from "../library/size-set.ts";
  import type { Snippet } from "svelte";
  import { COMMENT_LIMIT } from "../commands/limits.ts";
  import { sizeText, CONDUIT_MATERIALS, findConduitType, builtInWallText, type ConduitMaterial, type ConduitType } from "../library/conduits.ts";
  import type { DuctCheck } from "../library/duct-checks.ts";
  import type { BankLayout, LayoutConduit, Raw } from "../schema/layout.ts";
  import type { StandardsValues } from "../standards/values.ts";
  import CommentBox from "./CommentBox.svelte";
  import ConduitSize from "./ConduitSize.svelte";
  import SizeHelp from "./SizeHelp.svelte";
  import { planOf } from "./size-plan.ts";
  import Term from "./Term.svelte";
  import Field from "./Field.svelte";
  import Fold from "./Fold.svelte";
  import { shownIn } from "../schema/unit-fields.ts";
  import { entryLength, shown, type Edit, type Origin } from "./edit-types.ts";

  interface Props {
    bankId: string;
    conduits: Raw[];
    circuits: Raw[];
    layout: BankLayout;
    standards: StandardsValues;
    checks: DuctCheck[];
    /** True when a vendor spacer sets the positions. */
    fixed: boolean;
    /** Built-in types and the project's own. */
    types: ConduitType[];
    /** The set of built-in conduits the project offers. */
    sizeSet: SizeSet;
    units: "us" | "si";
    locked: boolean;
    selectedId: string | null;
    /** The conduit fields a click on the drawing will place, or null. */
    placing: Raw | null;
    /** Conduits with an AI change nobody has reviewed. */
    changed: string[];
    origin: Origin;
    edit: Edit;
    onselect: (id: string | null) => void;
    onplacing: (fields: Raw | null) => void;
    /** Opens the Geometry step, where the spacers are. */
    ongeometry: () => void;
    /** The circuits of the conduit, for the new layout. It leaves out the list, which the tables have, and puts the chosen conduit first. */
    circuitPanel?: Snippet;
  }
  let { bankId, conduits, circuits, layout, standards, checks, fixed, types, sizeSet, units, locked, selectedId, placing, origin, changed, edit, onselect, onplacing, ongeometry, circuitPanel }: Props = $props();

  // A material of the other set gives way to the first one of the set the project offers.
  let materials = $derived(CONDUIT_MATERIALS.filter((item) => item.set === sizeSet));
  let chosen = $state<ConduitMaterial | "project" | "other" | "none">("sch40-pvc");
  let material = $derived(CONDUIT_MATERIALS.some((item) => item.id === chosen) && !materials.some((item) => item.id === chosen) ? materials[0]!.id : chosen);
  let beside = $state(false);
  let outside = $derived(!layout.noConcrete && (fixed || beside));
  let size = $state("");
  let innerDiameter = $state("");
  let outerDiameter = $state("");
  let steel = $state(false);
  let wallRho = $state("");
  let x = $state("");
  let y = $state("");
  let problem = $state("");
  let confirming = $state("");

  let sizes = $derived(types.filter((type) => type.material === material));
  let unit = $derived(units === "us" ? "in" : "mm");
  let selected = $derived(conduits.find((item) => item.id === selectedId) ?? null);
  let addTitle = $derived(fixed ? "Add a conduit beside the concrete" : "Add a conduit");
  let check = $derived(checks.find((item) => item.conduitId === selectedId) ?? null);
  let drawn = $derived(layout.conduits.find((item) => item.id === selectedId) ?? null);

  function fields(): Raw {
    const place = outside ? { beside: true } : {};
    if (material === "none") return { directBuried: true, ...place };
    const wall = wallRho.trim() ? { wallRho: wallRho.trim() } : {};
    return material === "other"
      ? { innerDiameter, outerDiameter, metallic: steel, magnetic: steel, ...wall, ...place }
      : { typeId: size, ...wall, ...place };
  }

  function ready(): string {
    if (material === "none") return "";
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
    if (conduit.directBuried === true) return "No conduit";
    const type = findConduitType(shown(conduit.typeId), types);
    return type ? `${sizeText(type)} ${type.materialLabel}` : "Entered size";
  }

  const HEADS = [["id", "Id"], ["type", "Type"], ["x", "x"], ["y", "y"]] as const;
  type SortKey = (typeof HEADS)[number][0];
  /** Order of the list only. The bank keeps its own order. */
  let sort = $state<{ key: SortKey; down: boolean } | null>(null);

  /** Up, down, then back to the order of the bank. */
  function sortBy(key: SortKey) {
    sort = sort?.key !== key ? { key, down: false } : sort.down ? null : { key, down: true };
  }

  let rows = $derived.by(() => {
    const list = conduits.map((conduit, i) => ({ conduit, i, id: shown(conduit.id), place: layout.conduits.find((item) => item.index === i) }));
    if (!sort) return list;
    const { key, down } = sort;
    const value = ({ place }: (typeof list)[number]) => (key === "x" ? place?.xM : key === "y" ? place?.yM : place?.outerDiameterM);
    const text = (row: (typeof list)[number]) => (key === "id" ? row.id : key === "type" ? typeLabel(row.conduit) : "");
    return list.sort((a, b) => {
      const [m, n] = key === "id" ? [0, 0] : [value(a), value(b)];
      // A conduit with no place or size yet stays at the end, whichever way the list runs.
      if (m == null || n == null) return Number(m == null) - Number(n == null);
      const order = Math.abs(m - n) > 1e-9 ? m - n : text(a).localeCompare(text(b), undefined, { numeric: true });
      return (down ? -order : order) || a.i - b.i;
    });
  });
</script>

{#if circuitPanel}
  {#if conduits.length > 0}
    <label class="which" data-tip="conduitId"><span class="tip">Conduit</span>
      <select value={selected ? selectedId : ""} onchange={(event) => onselect(event.currentTarget.value || null)}>
        <option value="">Choose, or click one on the drawing</option>
        {#each rows as { conduit, id } (id)}<option value={id}>{id}, {typeLabel(conduit)}{changed.includes(id) ? ", AI change" : ""}</option>{/each}
      </select>
    </label>
  {/if}
  {#if selected && selectedId}
    {@render sizePicker(selected, selectedId)}
    {@render fillCheck()}
    <Fold title="Conduit {selectedId}: position, name, and more" folds>
      {#if drawn && check && check.cableCount > 0}{@render sizeHelp(drawn)}{/if}
      {@render settingsTop(selected, selectedId)}
      {@render settingsRest(selected, selectedId)}
    </Fold>
  {/if}
  {#if problem}<p class="problem" role="alert">{problem}</p>{/if}
  {@render circuitPanel()}
  <Fold title={addTitle} folds inUse={conduits.length === 0}>{@render addForm()}</Fold>
{:else}
<h2>Conduits</h2>
{#if conduits.length > 0}
  <div class="table-wrap">
    <table>
      <thead><tr>
        {#each HEADS as [key, label] (key)}
          <th aria-sort={sort?.key !== key ? "none" : sort.down ? "descending" : "ascending"}>
            <button type="button" class="sort" title="Sort the list" onclick={() => sortBy(key)}>{label}{key === "x" || key === "y" ? ` (${unit})` : ""}{sort?.key !== key ? "" : sort.down ? " ↓" : " ↑"}</button>
          </th>
        {/each}
      </tr></thead>
      <tbody>
        {#each rows as { conduit, i, id, place } (i)}
          <tr class:selected={id === selectedId}>
            <td><button type="button" aria-pressed={id === selectedId} class:pressed={id === selectedId} onclick={() => onselect(id)}>{id}</button>{#if changed.includes(id)}<span class="ai">AI change</span>{/if}</td>
            <td>{typeLabel(conduit)}</td>
            <td><Field hideLabel tip="conduitX" label={`${id} x`} value={place ? entryLength(place.xM, units) : shown(conduit.x)} disabled={locked || (fixed && conduit.beside !== true)} oncommit={set(id, "x")} /></td>
            <td><Field hideLabel tip="conduitY" label={`${id} y`} value={place ? entryLength(place.yM, units) : shown(conduit.y)} disabled={locked || (fixed && conduit.beside !== true)} oncommit={set(id, "y")} /></td>
          </tr>
        {/each}
      </tbody>
    </table>
  </div>
  <p class="note">x is from the left face and y is down from the top face, both to the conduit center. Click a heading to sort the list.{fixed ? " The vendor spacer sets both, except for conduits beside the concrete. Rows and columns are in the Geometry step." : ""}</p>
{/if}

{#if !fixed}
  <p class="note">{conduits.length > 0 ? "To line these up on a vendor's spacers, " : "To place rows and columns on a vendor's spacers, "}<button type="button" class="link" onclick={ongeometry}>use Array in the Geometry step</button>.</p>
{/if}

{#if selected && selectedId}
  <h3>Conduit {selectedId}</h3>
  {@render sizePicker(selected, selectedId)}
  {@render settingsTop(selected, selectedId)}
  {@render fillCheck()}
  {@render settingsRest(selected, selectedId)}
{/if}

<h3>{addTitle}</h3>
{@render addForm()}
{#if problem}<p class="problem" role="alert">{problem}</p>{/if}
{/if}

{#snippet sizePicker(selected: Raw, selectedId: string)}
  {#if selected.directBuried !== true}
    {#key selectedId}<ConduitSize typeId={shown(selected.typeId)} {types} {locked} onchoose={(typeId) => edit({ command: "conduit.update", bankId, id: selectedId, conduit: { typeId } }) ?? ""} />{/key}
  {/if}
{/snippet}

{#snippet settingsTop(selected: Raw, selectedId: string)}
  {#if selected.typeId}<p class="note">Source: {findConduitType(shown(selected.typeId), types)?.source || "EXAMPLE DATA, no source recorded"}</p>{/if}
  <div class="grid">
    <Field label="Id" tip="conduitId" numeric={false} value={selectedId} disabled={locked} oncommit={set(selectedId, "id")} />
    {#if circuitPanel}
      <Field label="x ({unit})" tip="conduitX" value={drawn ? entryLength(drawn.xM, units) : shown(selected.x)} disabled={locked || (fixed && selected.beside !== true)} oncommit={set(selectedId, "x")} />
      <Field label="y ({unit})" tip="conduitY" value={drawn ? entryLength(drawn.yM, units) : shown(selected.y)} disabled={locked || (fixed && selected.beside !== true)} oncommit={set(selectedId, "y")} />
    {/if}
    {#if selected.directBuried !== true}<Field label="Wall ρ" tip="wallRho" value={shownIn(selected.wallRho, units, "rho")} origin={origin(`conduits[${conduits.indexOf(selected)}].wallRho`)} disabled={locked} oncommit={set(selectedId, "wallRho")}
      placeholder={builtInWallText(selected.typeId, units)}
      hint={builtInWallText(selected.typeId, units) ? "Blank uses the built-in value for the material" : selected.metallic === false ? "Needed for this conduit" : "Blank uses the steel default"} />{/if}
  </div>
  <p class="note">{selected.directBuried === true ? "Cables laid in the earth with no conduit. The dashed circle goes round them." : selected.typeId ? `Size from the library: ${typeLabel(selected)}. ${findConduitType(shown(selected.typeId))?.source ?? ""}.` : "Size entered by hand."}</p>
{/snippet}

{#snippet fillCheck()}
  {#if drawn}
    {#if check && check.cableCount > 0}
      <p><Term tip="fill">Fill</Term> {check.fillPercent.toFixed(1)}%, {check.fillLimitPercent == null ? "not checked: a cable has no diameter yet" : `limit ${check.fillLimitPercent}% for ${check.cableCount === 1 ? "1 cable" : `${check.cableCount} cables`} [N11]`}.
        <Term tip="jamRatio">Jam ratio</Term> {check.jamRatio == null ? "n/a (only for three equal cables, with any others under half their diameter)" : `${check.jamRatio.toFixed(2)}, avoid ${standards.N12.low} to ${standards.N12.high} [N12]`}.</p>
      {#if !circuitPanel}{@render sizeHelp(drawn)}{/if}
    {/if}
    {#each drawn.hints as hint (hint)}<p class="hint" role="status">{hint}</p>{/each}
  {/if}
{/snippet}

{#snippet settingsRest(selected: Raw, selectedId: string)}
  <Field label="Reserved for" tip="conduitPurpose" numeric={false} value={shown(selected.purpose)} placeholder="such as Fiber spare" hint="Shown on the drawing while the conduit is empty" disabled={locked} oncommit={set(selectedId, "purpose")} />
  <CommentBox label="Conduit comment" tip="conduitComment" value={shown(selected.comment)} limit={COMMENT_LIMIT} disabled={locked} oncommit={set(selectedId, "comment")} />
  <button type="button" disabled={locked} onclick={() => remove(selectedId, drawn?.circuitIds ?? [])}>
    {confirming === selectedId ? `Delete with ${drawn?.circuitIds.join(", ")}` : "Delete conduit"}
  </button>
  {#if confirming === selectedId}<button type="button" onclick={() => (confirming = "")}>Keep</button>{/if}
{/snippet}

{#snippet sizeHelp(drawn: LayoutConduit)}
  <SizeHelp {bankId} {layout} plan={planOf(drawn, circuits)} {standards} {locked} {edit} />
{/snippet}

{#snippet addForm()}
{#if !fixed && !layout.noConcrete}<label class="check" data-tip="besideConcrete"><input type="checkbox" bind:checked={beside} disabled={locked} /> <span class="tip">Beside the concrete, in the earth</span></label>{/if}
<div class="grid">
  <label data-tip="conduitType"><span class="tip">Type</span>
    <select value={material} disabled={locked} onchange={(event) => { chosen = event.currentTarget.value as typeof chosen; size = ""; onplacing(null); }}>
      {#each materials as item (item.id)}<option value={item.id}>{item.label}</option>{/each}
      {#if types.some((type) => type.material === "project")}<option value="project">Project types</option>{/if}
      <option value="other">Other</option>
      <option value="none">No conduit (cable in earth)</option>
    </select>
  </label>
  {#if material === "other"}
    <label data-tip="innerDiameter"><span class="tip">ID ({unit})</span> <input bind:value={innerDiameter} inputmode="decimal" disabled={locked} /></label>
    <label data-tip="outerDiameter"><span class="tip">OD ({unit})</span> <input bind:value={outerDiameter} inputmode="decimal" disabled={locked} /></label>
    <label class="check" data-tip="magneticSteel"><input type="checkbox" bind:checked={steel} disabled={locked} /> <span class="tip">Magnetic steel</span></label>
  {:else if material !== "none"}
    <label data-tip="tradeSize"><span class="tip">Trade size</span>
      <select bind:value={size} disabled={locked} onchange={() => onplacing(null)}>
        <option value="">Choose</option>
        {#each sizes as type (type.id)}<option value={type.id}>{sizeText(type)} {type.material === "project" ? type.materialLabel : ""} (OD {type.odIn})</option>{/each}
      </select>
    </label>
  {/if}
  {#if material !== "none"}<label data-tip="wallRho"><span class="tip">Wall ρ ({units === "us" ? "C·cm/W" : "K·m/W"})</span> <input bind:value={wallRho} inputmode="decimal" placeholder={material === "other" ? "" : builtInWallText(size, units)} disabled={locked} /></label>{/if}
  <label data-tip="conduitX"><span class="tip">x ({unit})</span> <input bind:value={x} inputmode="decimal" disabled={locked} /></label>
  <label data-tip="conduitY"><span class="tip">y ({unit})</span> <input bind:value={y} inputmode="decimal" disabled={locked} /></label>
</div>
{#if outside}<p class="note">x runs from the left face of the concrete: below 0 is to its left, above {entryLength(layout.envelope?.widthM ?? 0, units)} is to its right. y runs down from the top of the concrete.</p>{/if}
<button type="button" disabled={locked} onclick={add}>Add at x, y</button>
{#if material !== "none"}
<button type="button" disabled={locked} aria-pressed={placing != null} class:pressed={placing != null} onclick={togglePlacing}>
  {placing ? "Stop placing" : "Place on drawing"}
</button>
{/if}
{/snippet}

<style>
  .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(7.5rem, 1fr)); gap: 0.6rem; margin: 0.4rem 0 0.8rem; align-items: start; }
  td :global(.field) { width: 5.2rem; }
  td { white-space: normal; }
  .sort { font: inherit; font-weight: 650; color: inherit; background: transparent; border: 0; padding: 0; cursor: pointer; }
  .which { margin-bottom: 0.6rem; }
  .link { font: inherit; color: inherit; background: transparent; border: 0; padding: 0; text-decoration: underline; cursor: pointer; }
  .sort:hover { text-decoration: underline; }
</style>
