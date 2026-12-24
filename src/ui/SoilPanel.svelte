<!-- SPDX-License-Identifier: GPL-3.0-only -->
<script lang="ts">
  /** Soil and thermal values. Offered defaults stay grey, and are not used, until they are accepted. */
  import { DIFFUSIVITY_CONSTANT_IN2_PER_H } from "../engine/prepare.ts";
  import { isRaw, rawList, type Raw } from "../schema/layout.ts";
  import { readRho } from "../schema/parse.ts";
  import { diffusivityMm2PerS, CAUTIOUS_CONCRETE_CCM_PER_W, N4_SOURCE, RHO_SOURCES, rhoRangeHint } from "../schema/soil.ts";
  import type { StandardsValues } from "../standards/values.ts";
  import Field from "./Field.svelte";
  import { shownIn } from "../schema/unit-fields.ts";
  import { shown, type Edit, type Origin } from "./edit-types.ts";

  interface Props {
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
  let { bankId, bank, units, locked, unvalidatedPaths, defaults, defaultsFrom, origin, others, edit }: Props = $props();

  let problem = $state("");
  /** Set while the entered-value box is open but still empty. */
  let entering = $state(false);

  let earthDefault = $derived(units === "us" ? `${defaults.earthRhoCcmPerW} Ccm/W` : `${defaults.earthRhoCcmPerW / 100} K·m/W`);
  let inEarth = $derived(bank.installation === "direct-buried-conduit" || bank.installation === "direct-buried-cable");
  let values = $derived(([
    { key: "earthRho", tip: "earthRho", alias: "earthRhoKmPerW", source: "earthRhoSource", label: "Earth ρ", short: "Earth", offered: earthDefault },
    { key: "concreteRho", tip: "concreteRho", alias: "concreteRhoKmPerW", source: "concreteRhoSource", label: "Concrete ρ", short: "Concrete", offered: "" },
    { key: "ambientEarthC", tip: "ambientEarth", alias: "ambientC", source: "ambientSource", label: "Ambient earth (°C)", short: "", offered: String(defaults.ambientEarthC) },
  ] as const).filter((item) => item.key !== "concreteRho" || !inEarth).map((item) => {
    const key = bank[item.key] == null && bank[item.alias] != null ? item.alias : item.key;
    const value = bank[key];
    return {
      ...item,
      value: item.short ? shownIn(value, units, "rho") : shown(value),
      origin: value == null ? "" : origin(key),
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

  function accept(item: { key: string; source: string; offered: string }) {
    problem = edit({ command: "soil.set", bankId, provenance: "[N4]", soil: { [item.key]: item.offered, [item.source]: defaultsFrom ? `${defaultsFrom} [N4]` : N4_SOURCE } }) ?? "";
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

  let dryOut = $derived(isRaw(bank.dryOut) ? bank.dryOut : null);
  let dryAt = $state("");
  let dryRho = $state("");
  const setDry = (key: string) => (text: string) => update({ dryOut: { criticalC: dryOut?.criticalC, dryRho: dryOut?.dryRho, [key]: text } });

  function useCautious() {
    problem = edit({ command: "soil.set", bankId, soil: { concreteRho: units === "us" ? `${CAUTIOUS_CONCRETE_CCM_PER_W} Ccm/W` : `${CAUTIOUS_CONCRETE_CCM_PER_W / 100} K·m/W`, concreteRhoSource: "Assumed" } }) ?? "";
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
<p class="note">A plain resistivity is taken as {units === "us" ? "C·cm/W" : "K·m/W"}. A value with no cited source is marked EXAMPLE DATA.</p>
{#if missing && giver}
  <p class="offer"><button type="button" disabled={locked} onclick={() => (problem = edit({ command: "soil.copy", bankId: giver!.id, toBankIds: [bankId] }) ?? "")}>Use the soil values of {giver.name}</button></p>
{/if}
{#each values as item (item.key)}
  <div class="value">
    <Field label={item.label} tip={item.tip} value={item.value} placeholder={item.offered} origin={item.origin} disabled={locked} oncommit={set(item.key)} hint={item.example ? "EXAMPLE DATA" : ""} />
    {#if item.short}
      <label class="source" data-tip="rhoSource"><span class="tip">Source</span>
        <select value={item.note} disabled={locked} onchange={(event) => chooseSource(event, item.source)}>
          <option value="">Not recorded</option>
          {#each [...new Set([...RHO_SOURCES, item.note])].filter(Boolean) as name (name)}<option value={name}>{name}</option>{/each}
        </select>
      </label>
    {/if}
    {#if item.offered && !item.value}
      <p class="offer">Not set. {item.offered}{item.short ? "" : " °C"} is offered [N4]. <button type="button" disabled={locked} onclick={() => accept(item)}>Accept</button></p>
    {/if}
    {#if item.offered && item.value && item.note !== N4_SOURCE}
      <p class="offer"><button type="button" disabled={locked} onclick={() => accept(item)}>Reset to {item.offered}{item.short ? "" : " °C"} [N4]</button></p>
    {/if}
    {#if item.key === "concreteRho" && !item.value}
      <p class="offer">Not set. {units === "us" ? `${CAUTIOUS_CONCRETE_CCM_PER_W} C·cm/W` : `${CAUTIOUS_CONCRETE_CCM_PER_W / 100} K·m/W`} is the cautious end of the usual range. <button type="button" disabled={locked} onclick={useCautious}>Use it as an assumption</button></p>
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

<h3>Outside heat sources</h3>
<p class="note">A steam line, or another duct bank beside or across this one. A crossing is calculated as if it ran alongside, which is on the safe side. For another bank, use the heat shown for it under Results, All banks.</p>
{#each sources as source, i (i)}
  <fieldset>
    <legend>{shown(source.id)}</legend>
    <div class="grid">
      <Field label="Name" tip="heatSourceName" numeric={false} value={shown(source.id)} disabled={locked} oncommit={setSource(i, "id")} />
      <Field label="x from left face" tip="heatSourceX" value={shownIn(source.x, units, "section")} disabled={locked} oncommit={setSource(i, "x")} />
      <Field label="Depth to centre" tip="heatSourceDepth" value={shownIn(source.depth, units, "section")} disabled={locked} oncommit={setSource(i, "depth")} />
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
    <label data-tip="heatSourceDepth"><span class="tip">Depth to centre ({unit})</span> <input bind:value={draft.depth} inputmode="decimal" disabled={locked} /></label>
    <label data-tip="heatSourceDiameter"><span class="tip">Diameter ({unit})</span> <input bind:value={draft.diameter} inputmode="decimal" disabled={locked} /></label>
    <label data-tip="heatSourceKind"><span class="tip">Known</span>
      <select bind:value={draft.kind} disabled={locked}><option value="heat">Heat per length</option><option value="surfaceC">Surface temperature</option></select>
    </label>
    {#if draft.kind === "heat"}<label data-tip="heatSourceHeat"><span class="tip">Heat ({units === "us" ? "W/ft" : "W/m"})</span> <input bind:value={draft.value} inputmode="decimal" disabled={locked} /></label>
    {:else}<label data-tip="heatSourceSurface"><span class="tip">Surface (°C)</span> <input bind:value={draft.value} inputmode="decimal" disabled={locked} /></label>{/if}
  </div>
  <button type="button" disabled={locked} onclick={addSource}>Add heat source</button>
</details>

<h3>Earth that dries out</h3>
<p class="note">Above some temperature the earth next to a hot bank dries, and then holds the heat in. Both values come from a soil report. EXAMPLE DATA: no published worked case checks this yet.</p>
{#if dryOut}
  <div class="grid">
    <Field label="Dries above (°C)" tip="dryOutTemperature" value={shown(dryOut.criticalC)} disabled={locked} oncommit={setDry("criticalC")} />
    <Field label="Dry earth ρ" tip="dryOutRho" value={shownIn(dryOut.dryRho, units, "rho")} disabled={locked} oncommit={setDry("dryRho")} />
  </div>
  <button type="button" disabled={locked} onclick={() => (problem = update({ dryOut: null }) ?? "")}>Do not count drying</button>
{:else}
  <div class="grid">
    <label data-tip="dryOutTemperature"><span class="tip">Dries above (°C)</span> <input bind:value={dryAt} inputmode="decimal" disabled={locked} /></label>
    <label data-tip="dryOutRho"><span class="tip">Dry earth ρ ({units === "us" ? "C·cm/W" : "K·m/W"})</span> <input bind:value={dryRho} inputmode="decimal" disabled={locked} /></label>
  </div>
  <button type="button" disabled={locked} onclick={() => (problem = update({ dryOut: { criticalC: dryAt, dryRho } }) ?? "")}>Count drying</button>
{/if}
{#if problem}<p class="problem" role="alert">{problem}</p>{/if}

<style>
  .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(7.5rem, 1fr)); gap: 0.6rem; margin: 0.4rem 0 0.6rem; align-items: start; }
  fieldset { border: 1px solid #c9c0b2; border-radius: 0.4rem; margin: 0 0 0.7rem; }
  .value { margin: 0 0 0.9rem; }
  .source { display: grid; gap: 0.15rem; font-size: 0.9rem; margin: 0.3rem 0; }
  .offer { margin: 0.3rem 0; }
</style>
