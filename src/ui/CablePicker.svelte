<!-- SPDX-License-Identifier: GPL-3.0-only -->
<script lang="ts">
  import { untrack } from "svelte";
  import type { HelpKey } from "../library/help.ts";
  import { FAMILY_NAMES, type PickerChoice, type PickerLevel } from "../library/picker.ts";
  import "../commands/register-cables.ts";
  import { createSession, executeCommand, type Session } from "../commands/dispatch.ts";

  import { readLength, readResistance } from "../schema/parse.ts";

  interface Props {
    units?: "us" | "si";
    /** Told which row the choices lead to, or null. With it, the row can be put in a circuit. */
    onresolve?: (id: string | null) => void;
    /** The open project, whose own cables are then offered too. */
    project?: Session;
    /** Changes with the document, so the rows are read again. */
    raw?: unknown;
    /** The levels to start from, such as those of the last cable used. */
    start?: Record<string, string>;
  }
  let { units = "us", onresolve, project, raw, start = {} }: Props = $props();

  const alone = createSession();
  let session = $derived((void raw, project ?? alone));
  let drafts = $state(false);

  let showUnusable = $state(false);

  // The start is read once. Later choices are the user's.
  let selection = $state<Record<string, string>>(untrack(() => ({ ...start })));
  let overrideText = $state("");
  let spacingText = $state("");

  const LEVEL_HELP: Record<PickerLevel, HelpKey> = {
    family: "family", voltageLevel: "voltageLevel", material: "material", configuration: "configuration", size: "size",
    vendor: "vendor", productLine: "productLine", stranding: "stranding", groundSize: "groundWireSize", jacket: "jacket",
    overallOd: "overallOd", catalogNumber: "catalogNumber", id: "libraryId",
  };

  let spacingM = $derived(spacingText.trim() ? readLength(spacingText, units) ?? undefined : undefined);
  let override = $derived(overrideText.trim() ? readResistance(overrideText, units) ?? undefined : undefined);

  let view = $derived(
    executeCommand(session, {
      command: "cable.pick",
      selection,
      drafts,
      usableOnly: !showUnusable,
      fillSingle: true,
      racOverrideOhmPerFt: override == null ? undefined : override * 0.3048,
      spacingM,
    }),
  );

  let resolvedId = $derived(view.picker?.resolved?.id ?? null);
  $effect(() => onresolve?.(resolvedId));

  function choose(level: string, value: string) {
    const order = view.picker?.levels.map((item) => item.level) ?? [];
    const next: Record<string, string> = {};
    // The levels below are chosen again. An empty value clears this one too.
    for (const key of order) {
      if (key === level) break;
      const kept = selection[key];
      if (kept) next[key] = kept;
    }
    if (value) next[level] = value;
    selection = next;
  }

  /** "500 kcmil (4 rows, 2 EXAMPLE DATA)" */
  function choiceText(level: PickerLevel, { value, count, exampleDataCount, unusableCount }: PickerChoice): string {
    const name = level === "family" && FAMILY_NAMES[value] ? `${value} · ${FAMILY_NAMES[value]}` : value;
    const example = exampleDataCount === 0 ? "" : exampleDataCount === count ? ", EXAMPLE DATA" : `, ${exampleDataCount} EXAMPLE DATA`;
    const unusable = unusableCount === 0 ? "" : unusableCount === count ? ", cannot be calculated" : `, ${unusableCount} cannot be calculated`;
    return `${name} (${count} ${count === 1 ? "row" : "rows"}${example}${unusable})`;
  }

  function resetPicker() {
    selection = {};
    overrideText = "";
    spacingText = "";
  }

  function assemblyLabel(assembly: "screened" | "belted" | "unscreened"): string {
    if (assembly === "screened") return "screened cores, copper tape on each core";
    if (assembly === "belted") return "belted";
    return "unscreened cores, jacket directly over the filler";
  }

  function formatOhm(value: number | null): string {
    if (value == null || !Number.isFinite(value)) return "not computed";
    return `${value.toPrecision(4)} Ω/ft`;
  }

  function syncValue(node: HTMLInputElement, value: string) {
    const apply = (next: string) => {
      if (node.value !== next) node.value = next;
    };
    apply(value);
    return { update: apply };
  }
</script>

<section class="picker" aria-label="Cable picker">
  <h3>Cable picker</h3>
  <p>
    Choose from the top down. Each list holds only what exists for the choices
    above it, and one with a single value fills itself in. A row that has not
    been checked against its cited sheet is marked EXAMPLE DATA. {onresolve ? "Nothing changes in the bank until the cable is added." : "This picker is read-only and does not change the open bank."}
  </p>
  {#if project}<label class="drafts" data-tip="draftCables"><span><input type="checkbox" bind:checked={drafts} /> <span class="tip">Show draft project cables</span></span></label>{/if}
  <label class="drafts" data-tip="unusableCables"><span><input type="checkbox" bind:checked={showUnusable} /> <span class="tip">Show cables that cannot be calculated{view.hiddenRowCount ? ` (${view.hiddenRowCount})` : ""}</span></span></label>
  <p class="library">{view.libraryVersion} · {view.libraryRowCount} rows</p>
  {#if view.picker}
    <p class="match">{view.picker.matchCount} matching {view.picker.matchCount === 1 ? "row" : "rows"}</p>
    {#each view.picker.levels as level (level.level)}
      <label class="level" data-tip={LEVEL_HELP[level.level]}>
        <span class="tip">{level.label}{level.extra ? " (needed to reach one row)" : ""}</span>
        <select value={level.selected ?? ""} onchange={(event) => choose(level.level, event.currentTarget.value)}>
          <option value="">Choose from {level.choices.length}</option>
          {#each level.choices as choice (choice.value)}<option value={choice.value}>{choiceText(level.level, choice)}</option>{/each}
        </select>
      </label>
    {/each}
    {#if view.picker.note}
      <p class="note">{view.picker.note}</p>
    {/if}
    {#if view.picker.resolved}
      {@const cable = view.picker.resolved}
      <div class="resolved" aria-live="polite">
        <h4>{cable.id}</h4>
        {#if cable.label !== "vendor"}
          <p class="flag-line">{cable.label}</p>
        {/if}
        {#if cable.problem}<p class="problem">{cable.problem}</p>{/if}
        {#each cable.dataWarnings.filter((item) => !cable.problem?.includes(item)) as item (item)}<p class="data-warning">{item}</p>{/each}
        <p><span class="label">Source</span> {cable.sourceTag}</p>
        <p><span class="label">OD</span> {cable.odIn == null ? "not on the row" : `${cable.odIn} in`}</p>
        {#if cable.coreAssembly}
          <p>
            <span class="label">Filler</span>
            {assemblyLabel(cable.coreAssembly)}.
            <span class="flag">EXAMPLE DATA</span>
          </p>
        {/if}
        <p>
          <span class="label">Rac</span>
          {formatOhm(cable.rac.racOhmPerFt)}
          at {cable.rac.temperatureC ?? "—"} °C.
          Rdc(T) {formatOhm(cable.rac.rdcAtTempOhmPerFt)},
          Ycs {cable.rac.ycs == null ? "—" : cable.rac.ycs.toPrecision(4)},
          Ycp {cable.rac.ycp == null ? "—" : cable.rac.ycp.toPrecision(4)}.
        </p>
        <p class="report">
          Report: {cable.id}; OD {cable.odIn ?? "n/a"} in; {cable.sourceTag}; Rac {formatOhm(cable.rac.racOhmPerFt)}{cable.rac.override ? "; user override" : ""}.
        </p>
        <ul>
          {#each cable.flags as flag}
            <li>{flag}</li>
          {/each}
        </ul>
      </div>
    {/if}
  {/if}
  <div class="overrides">
    <label data-tip="phaseSpacing">
      <span class="tip">Phase spacing ({units === "us" ? "in" : "mm"})</span>
      <input use:syncValue={spacingText} inputmode="decimal" oninput={(event) => (spacingText = event.currentTarget.value)} />
    </label>
    <label data-tip="racOverride">
      <span class="tip">Rac override ({units === "us" ? "µΩ/ft" : "Ω/m"})</span>
      <input use:syncValue={overrideText} inputmode="decimal" oninput={(event) => (overrideText = event.currentTarget.value)} />
    </label>
    <button type="button" class="reset" onclick={resetPicker}>Reset picker</button>
  </div>
  <p class="note">
    Blank spacing leaves Ycp at 0 and flags it. A Rac override replaces the computed value and is flagged.
    ks and kp are 1, the value for round solid and stranded conductors.
  </p>
</section>

<style>
  .data-warning { margin: 0.3rem 0; padding: 0.3rem 0.5rem; background: #fff4d6; border-left: 3px solid #c99a1c; }
  h3,
  h4 {
    margin: 0 0 0.4rem;
    font-size: 1.05rem;
  }
  .library,
  .match {
    font-weight: 650;
  }
  .level {
    margin: 0 0 0.7rem;
  }
  select {
    font: inherit;
    width: 100%;
    padding: 0.35rem 0.45rem;
    border: 1px solid #c9c0b2;
    border-radius: 0.3rem;
    background: #fff;
  }
  button {
    font: inherit;
    color: inherit;
    background: #fff;
    border: 1px solid #c9c0b2;
    border-radius: 0.35rem;
    padding: 0.35rem 0.55rem;
    text-align: left;
    max-width: 100%;
  }
  .flag,
  .flag-line {
    display: inline-block;
    margin-left: 0.35rem;
    font-size: 0.75rem;
    letter-spacing: 0.04em;
    font-weight: 700;
  }
  .flag-line {
    margin: 0 0 0.4rem;
  }
  .resolved {
    background: #fff;
    border: 1px solid #d9d2c5;
    border-radius: 0.4rem;
    padding: 0.8rem 0.9rem;
  }
  .resolved p {
    margin: 0.25rem 0;
  }
  .report {
    margin-top: 0.6rem;
  }
  ul {
    margin: 0.4rem 0 0;
    padding-left: 1.1rem;
  }
  .overrides {
    display: flex;
    flex-wrap: wrap;
    gap: 0.8rem;
    align-items: end;
    margin-top: 0.8rem;
  }
  label {
    display: grid;
    gap: 0.2rem;
    font-size: 0.9rem;
  }
  input {
    font: inherit;
    padding: 0.3rem 0.45rem;
    border: 1px solid #c9c0b2;
    border-radius: 0.3rem;
    width: 10rem;
    max-width: 100%;
  }
  .drafts input {
    width: auto;
  }
  .reset {
    background: transparent;
  }
  .note {
    padding-top: 0.5rem;
  }
</style>
