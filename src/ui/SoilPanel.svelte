<!-- SPDX-License-Identifier: GPL-3.0-only -->
<script lang="ts">
  /** Soil and thermal values. Offered defaults stay gray, and are not used, until they are accepted. */
  import { DIFFUSIVITY_CONSTANT_IN2_PER_H } from "../engine/prepare.ts";
  import { isRaw, rawList, type Raw } from "../schema/layout.ts";
  import { readRho } from "../schema/parse.ts";
  import { diffusivityMm2PerS, CAUTIOUS_CONCRETE_CCM_PER_W, ASSUMED, AMBIENT_SOURCES, COMMON_USE, N4_SOURCE, RHO_SOURCES, rhoRangeHint, SOIL_TYPES } from "../schema/soil.ts";
  import type { StandardsValues } from "../standards/values.ts";
  import Fold from "./Fold.svelte";
  import Field from "./Field.svelte";
  import { shownIn } from "../schema/unit-fields.ts";
  import { shown, type Edit, type Origin } from "./edit-types.ts";

  interface Props {
    /** The new layout folds the sections that most banks do not need. */
    folds?: boolean;
    bankId: string;
    bank: Raw;
    units: "us" | "si";
    locked: boolean;
    unvalidatedPaths: string[];
    /** The N4 values in use, built in or from the project's dataset. */
    defaults: StandardsValues["N4"];
    /** Name of the dataset that replaces them, or null. */
    defaultsFrom: string | null;
    origin: Origin;
    /** The project's other banks, and whether each has soil values to give. */
    others: { id: string; name: string; has: boolean }[];
    edit: Edit;
  }
  let { folds = false, bankId, bank, units, locked, unvalidatedPaths, defaults, defaultsFrom, origin, others, edit }: Props = $props();

  let problem = $state("");
  /** Set while the entered-value box is open but still empty. */
  let entering = $state(false);

  const rhoText = (ccmPerW: number) => (units === "us" ? `${ccmPerW} Ccm/W` : `${ccmPerW / 100} K·m/W`);
  let inEarth = $derived(bank.installation === "direct-buried-conduit" || bank.installation === "direct-buried-cable");
  let values = $derived(([
    { key: "earthRho", tip: "earthRho", alias: "earthRhoKmPerW", source: "earthRhoSource", label: "Earth ρ", short: "Earth", offered: rhoText(defaults.earthRhoCcmPerW) },
    { key: "concreteRho", tip: "concreteRho", alias: "concreteRhoKmPerW", source: "concreteRhoSource", label: "Concrete ρ", short: "Concrete", offered: rhoText(defaults.concreteRhoCcmPerW) },
    { key: "ambientEarthC", tip: "ambientEarth", alias: "ambientC", source: "ambientSource", label: "Ambient earth (°C)", short: "", offered: String(defaults.ambientEarthC) },
  ] as const).filter((item) => item.key !== "concreteRho" || !inEarth).map((item) => {
    const key = bank[item.key] == null && bank[item.alias] != null ? item.alias : item.key;
    const value = bank[key];
    return {
      ...item,
      value: item.short ? shownIn(value, units, "rho") : shown(value),
      // The source beside the value says more than "entered".
      origin: value == null || origin(key) === "entered" || shown(bank[item.source]) ? "" : origin(key),
      note: shown(bank[item.source]),
      example: unvalidatedPaths.some((path) => path.endsWith(`.${key}`)),
      range: item.short && value != null ? rhoRangeHint(readRho(value, units), item.short) : null,
    };
  }));

  let diffusivity = $derived(isRaw(bank.diffusivity) ? bank.diffusivity : {});
  let alpha = $derived(typeof diffusivity.alphaIn2PerHour === "number" ? diffusivity.alphaIn2PerHour : null);
  let mode = $derived(diffusivity.mode === "from-rho" ? "from-rho" : alpha != null || entering ? "entered" : "constant");

  function diffusivityText(in2PerHour: number): string {
    return units === "us" ? `${Number(in2PerHour.toPrecision(4))} in²/h` : `${Number(diffusivityMm2PerS(in2PerHour).toPrecision(4))} mm²/s`;
  }

  const set = (key: string) => (text: string) => edit({ command: "soil.set", bankId, soil: { [key]: text === "" ? null : text } });

  /** Where an offered value comes from: the project's dataset, or the built-in source. */
  const offeredSource = (key: string) => (defaultsFrom ? `${defaultsFrom} [N4]` : key === "ambientEarthC" ? COMMON_USE : N4_SOURCE);
  const offeredMark = (key: string) => (offeredSource(key) === COMMON_USE ? `(${COMMON_USE})` : "[N4]");

  function accept(item: { key: string; source: string; offered: string }) {
    const source = offeredSource(item.key);
    problem = edit({ command: "soil.set", bankId, ...(source === COMMON_USE ? {} : { provenance: "[N4]" }), soil: { [item.key]: item.offered, [item.source]: source } }) ?? "";
  }

  let missing = $derived(values.some((item) => !item.value));
  let giver = $derived(others.filter((item) => item.has).at(-1) ?? null);

  const update = (fields: Raw) => edit({ command: "bank.update", bankId, bank: fields });
  let sources = $derived(rawList(bank.heatSources));
  let unit = $derived(units === "us" ? "in" : "mm");
  const blankSource = () => ({ id: "", x: "", depth: "", diameter: "", kind: "heat", value: "" });
  let draft = $state(blankSource());
  const plain = (source: Raw): Raw => Object.fromEntries(Object.entries(source).filter(([key]) => key !== "provenance"));

  function addSource() {
    const { kind, value, ...rest } = draft;
    problem = update({ heatSources: [...sources.map(plain), { ...rest, [kind]: value }] }) ?? "";
    if (!problem) draft = blankSource();
  }
  const setSource = (index: number, key: string) => (text: string) => update({ heatSources: sources.map((item, i) => (i === index ? { ...plain(item), [key]: text } : plain(item))) });
  const removeSource = (index: number) => (problem = update({ heatSources: sources.filter((_, i) => i !== index).map(plain) }) ?? "");

  function useCautious() {
    problem = edit({ command: "soil.set", bankId, soil: { concreteRho: rhoText(CAUTIOUS_CONCRETE_CCM_PER_W), concreteRhoSource: ASSUMED } }) ?? "";
  }

  /** The Annex B average follows a standards dataset that replaces it. */
  let soilTypes = $derived(SOIL_TYPES.map((type) => (type.id === "average" ? { ...type, ccmPerW: defaults.earthRhoCcmPerW, source: defaultsFrom ? `${defaultsFrom} [N4]` : type.source } : type)));
  let soilType = $derived.by(() => {
    const earth = values.find((item) => item.key === "earthRho");
    const now = earth?.value ? readRho(earth.value, units) : null;
    return now == null ? "" : soilTypes.find((type) => Math.abs(now * 100 - type.ccmPerW) < 1e-6 && type.source === earth!.note)?.id ?? "";
  });

  function chooseSoil(event: Event) {
    const type = soilTypes.find((item) => item.id === (event.currentTarget as HTMLSelectElement).value);
    if (type) problem = edit({ command: "soil.set", bankId, provenance: "[N4]", soil: { earthRho: rhoText(type.ccmPerW), earthRhoSource: type.source } }) ?? "";
  }

  function chooseSource(event: Event, key: string) {
    problem = edit({ command: "soil.set", bankId, soil: { [key]: (event.currentTarget as HTMLSelectElement).value || null } }) ?? "";
  }

  function chooseDiffusivity(event: Event) {
    const next = (event.currentTarget as HTMLSelectElement).value;
    entering = next === "entered";
    if (entering) return;
    problem = edit({ command: "soil.set", bankId, soil: { diffusivity: { mode: next } } }) ?? "";
  }

  function setAlpha(text: string): string | null {
    if (text === "") return "Enter a value, or choose the standard value.";
    const reason = edit({ command: "soil.set", bankId, soil: { diffusivity: { mode: "constant", alpha: text } } });
    if (!reason) entering = false;
    return reason;
  }
</script>

<h2>Soil / thermal</h2>
<p class="note">A plain resistivity is taken as {units === "us" ? "C·cm/W" : "K·m/W"}. A value with no source chosen is marked EXAMPLE DATA.</p>
{#if missing && giver}
  <p class="offer"><button type="button" disabled={locked} onclick={() => (problem = edit({ command: "soil.copy", bankId: giver!.id, toBankIds: [bankId] }) ?? "")}>Use the soil values of {giver.name}</button></p>
{/if}
{#each values as item (item.key)}
  <div class="value">
    <div class="pair">
    <Field label={item.label} tip={item.tip} value={item.value} placeholder={item.offered} origin={item.origin} disabled={locked} oncommit={set(item.key)} hint={item.example ? "EXAMPLE DATA" : ""} />
      <label class="source" data-tip="rhoSource"><span class="tip">Source</span>
        <select value={item.note} disabled={locked} onchange={(event) => chooseSource(event, item.source)}>
          <option value="">Not recorded</option>
          {#each [...new Set([...(item.short ? RHO_SOURCES : AMBIENT_SOURCES), item.note])].filter(Boolean) as name (name)}<option value={name}>{name}</option>{/each}
        </select>
      </label>
    </div>
    {#if item.key === "earthRho"}
      <label class="source" data-tip="soilType"><span class="tip">Soil type</span>
        <select value={soilType} disabled={locked} onchange={chooseSoil}>
          <option value="" disabled={soilType !== ""}>{item.value ? "Entered value" : "Choose a soil"}</option>
          {#each soilTypes as type (type.id)}<option value={type.id}>{type.label}, {rhoText(type.ccmPerW)} [N4]</option>{/each}
        </select>
      </label>
    {/if}
    {#if item.offered && !item.value}
      <p class="offer">Not set. {item.offered}{item.short ? "" : " °C"} is offered {offeredMark(item.key)}. <button type="button" disabled={locked} onclick={() => accept(item)}>Accept</button></p>
    {/if}
    {#if item.offered && item.value && item.key !== "earthRho" && item.note !== offeredSource(item.key)}
      <p class="offer"><button type="button" disabled={locked} onclick={() => accept(item)}>Reset to {item.offered}{item.short ? "" : " °C"} {offeredMark(item.key)}</button></p>
    {/if}
    {#if item.key === "concreteRho" && !item.value}
      <p class="offer">{rhoText(CAUTIOUS_CONCRETE_CCM_PER_W)} is the cautious end of the usual range. <button type="button" disabled={locked} onclick={useCautious}>Use it as an assumption</button></p>
    {/if}
    {#if item.range}<p class="hint" role="status">{item.range}</p>{/if}
  </div>
{/each}
<p class="note">Usual values: moist soil 60 to 90, dry or sandy soil 120 and up, concrete 55 to 85 °C·cm/W.</p>

{#if others.length > 0 && !missing}
  <p class="offer"><button type="button" disabled={locked} onclick={() => (problem = edit({ command: "soil.copy", bankId }) ?? "")}>Use these soil values in {others.length === 1 ? others[0]!.name : `all ${others.length} other banks`}</button></p>
{/if}

<h3>Soil diffusivity</h3>
<label class="source" data-tip="diffusivityBasis"><span class="tip">Basis</span>
  <select value={mode} disabled={locked} onchange={chooseDiffusivity}>
    <option value="constant">Standard value</option>
    <option value="entered">Entered value</option>
    <option value="from-rho">Worked out from earth ρ</option>
  </select>
</label>
{#if mode === "constant"}
  <p class="note">{diffusivityText(DIFFUSIVITY_CONSTANT_IN2_PER_H)}, the standard value used when site data is unavailable.</p>
{:else if mode === "entered"}
  <Field tip="diffusivity" label={`Diffusivity (${units === "us" ? "in²/h" : "mm²/s"})`} value={alpha == null ? "" : String(Number((units === "us" ? alpha : diffusivityMm2PerS(alpha)).toPrecision(6)))} disabled={locked} oncommit={setAlpha}
    hint={alpha == null ? "The standard value is used until one is entered." : "EXAMPLE DATA"} />
{/if}
<p class="note">Diffusivity only matters when a load factor is below 100%.</p>
<p class="note">For special backfill in place of concrete, enter the size of the backfill as the concrete size and its thermal resistivity as the concrete ρ.</p>

<Fold title="Outside heat sources" {folds} inUse={sources.length > 0}>
<h3>Outside heat sources</h3>
<p class="note">A steam line, or another duct bank beside or across this one. A crossing is calculated as if it ran alongside, which is on the safe side. For another bank, use the heat shown for it under Results, All banks.</p>
{#each sources as source, i (i)}
  <fieldset>
    <legend>{shown(source.id)}</legend>
    <div class="grid">
      <Field label="Name" tip="heatSourceName" numeric={false} value={shown(source.id)} disabled={locked} oncommit={setSource(i, "id")} />
      <Field label="x from left face" tip="heatSourceX" value={shownIn(source.x, units, "section")} disabled={locked} oncommit={setSource(i, "x")} />
      <Field label="Depth to center" tip="heatSourceDepth" value={shownIn(source.depth, units, "section")} disabled={locked} oncommit={setSource(i, "depth")} />
      <Field label="Diameter" tip="heatSourceDiameter" value={shownIn(source.diameter, units, "section")} disabled={locked} oncommit={setSource(i, "diameter")} />
      {#if source.heat != null}<Field label="Heat" tip="heatSourceHeat" value={shown(source.heat)} disabled={locked} oncommit={setSource(i, "heat")} />
      {:else}<Field label="Surface (°C)" tip="heatSourceSurface" value={shown(source.surfaceC)} disabled={locked} oncommit={setSource(i, "surfaceC")} />{/if}
    </div>
    <button type="button" disabled={locked} onclick={() => removeSource(i)}>Remove {shown(source.id)}</button>
  </fieldset>
{/each}
<details>
  <summary>Add a heat source</summary>
  <div class="grid">
    <label data-tip="heatSourceName"><span class="tip">Name</span> <input bind:value={draft.id} placeholder="such as Steam" disabled={locked} /></label>
    <label data-tip="heatSourceX"><span class="tip">x from left face ({unit})</span> <input bind:value={draft.x} inputmode="decimal" disabled={locked} /></label>
    <label data-tip="heatSourceDepth"><span class="tip">Depth to center ({unit})</span> <input bind:value={draft.depth} inputmode="decimal" disabled={locked} /></label>
    <label data-tip="heatSourceDiameter"><span class="tip">Diameter ({unit})</span> <input bind:value={draft.diameter} inputmode="decimal" disabled={locked} /></label>
    <label data-tip="heatSourceKind"><span class="tip">Known</span>
      <select bind:value={draft.kind} disabled={locked}><option value="heat">Heat per length</option><option value="surfaceC">Surface temperature</option></select>
    </label>
    {#if draft.kind === "heat"}<label data-tip="heatSourceHeat"><span class="tip">Heat ({units === "us" ? "W/ft" : "W/m"})</span> <input bind:value={draft.value} inputmode="decimal" disabled={locked} /></label>
    {:else}<label data-tip="heatSourceSurface"><span class="tip">Surface (°C)</span> <input bind:value={draft.value} inputmode="decimal" disabled={locked} /></label>{/if}
  </div>
  <button type="button" disabled={locked} onclick={addSource}>Add heat source</button>
</details>
</Fold>

{#if problem}<p class="problem" role="alert">{problem}</p>{/if}

<style>
  .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(7.5rem, 1fr)); gap: 0.6rem; margin: 0.4rem 0 0.6rem; align-items: start; }
  fieldset { border: 1px solid #c9c0b2; border-radius: 0.4rem; margin: 0 0 0.7rem; }
  .value { margin: 0 0 0.9rem; }
  .pair { display: grid; grid-template-columns: minmax(0, 2fr) minmax(0, 3fr); gap: 0.6rem; align-items: start; }
  .pair .source { margin: 0; }
  .pair select { width: 100%; min-width: 0; }
  .source { display: grid; gap: 0.15rem; font-size: 0.9rem; margin: 0.3rem 0; }
  .offer { margin: 0.3rem 0; }
</style>
