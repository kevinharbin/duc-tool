<!-- SPDX-License-Identifier: GPL-3.0-only -->
<script lang="ts">
  /** Soil and thermal values. Offered defaults stay grey, and are not used, until they are accepted. */
  import { DIFFUSIVITY_CONSTANT_IN2_PER_H } from "../engine/prepare.ts";
  import { isRaw, type Raw } from "../schema/layout.ts";
  import { readRho } from "../schema/parse.ts";
  import { diffusivityMm2PerS, N4_SOURCE, RHO_SOURCES, rhoRangeHint } from "../schema/soil.ts";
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
    edit: Edit;
  }
  let { bankId, bank, units, locked, unvalidatedPaths, defaults, defaultsFrom, origin, edit }: Props = $props();

  let problem = $state("");
  /** Set while the entered-value box is open but still empty. */
  let entering = $state(false);

  let earthDefault = $derived(units === "us" ? `${defaults.earthRhoCcmPerW} Ccm/W` : `${defaults.earthRhoCcmPerW / 100} K·m/W`);
  let values = $derived(([
    { key: "earthRho", tip: "earthRho", alias: "earthRhoKmPerW", source: "earthRhoSource", label: "Earth ρ", short: "Earth", offered: earthDefault },
    { key: "concreteRho", tip: "concreteRho", alias: "concreteRhoKmPerW", source: "concreteRhoSource", label: "Concrete ρ", short: "Concrete", offered: "" },
    { key: "ambientEarthC", tip: "ambientEarth", alias: "ambientC", source: "ambientSource", label: "Ambient earth (°C)", short: "", offered: String(defaults.ambientEarthC) },
  ] as const).map((item) => {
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
<p class="note">A bare resistivity is read in {units === "us" ? "C·cm/W" : "K·m/W"}. A value with no cited source is marked EXAMPLE DATA.</p>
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
    {#if item.range}<p class="hint" role="status">{item.range}</p>{/if}
  </div>
{/each}
<p class="note">Usual values: moist soil 60 to 90, dry or sandy soil 120 and up, concrete 55 to 85 °C·cm/W.</p>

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
{#if problem}<p class="problem" role="alert">{problem}</p>{/if}

<style>
  .value { margin: 0 0 0.9rem; }
  .source { display: grid; gap: 0.15rem; font-size: 0.9rem; margin: 0.3rem 0; }
  .offer { margin: 0.3rem 0; }
</style>
