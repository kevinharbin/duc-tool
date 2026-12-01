<!-- SPDX-License-Identifier: GPL-3.0-only -->
<script lang="ts">
  import { createSession, executeCommand } from "./commands/dispatch.ts";

  const spec = "Core Specification v1.0.1";
  const license = "GPL-3.0-only";
  const session = createSession();

  let selection = $state<Record<string, string>>({});
  let overrideText = $state("");
  let spacingText = $state("");

  function numeric(text: string): number | undefined {
    const trimmed = text.trim();
    if (!trimmed) return undefined;
    const value = Number(trimmed);
    return Number.isFinite(value) ? value : undefined;
  }

  let view = $derived(
    executeCommand(session, {
      command: "cable.pick",
      selection,
      racOverrideOhmPerFt: numeric(overrideText),
      spacingM: numeric(spacingText),
    }),
  );

  function choose(level: string, value: string) {
    const order = view.picker?.levels.map((item) => item.level) ?? [];
    const next: Record<string, string> = {};
    for (const key of order) {
      if (key === level) {
        next[key] = value;
        break;
      }
      const kept = selection[key];
      if (kept) next[key] = kept;
    }
    if (!(level in next)) next[level] = value;
    selection = next;
  }

  function resetPicker() {
    selection = {};
    overrideText = "";
    spacingText = "";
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

<main>
  <p class="kicker">M3 Electrical and I&amp;C</p>
  <h1>DUC Tool</h1>
  <p class="expansion">Ductbank Underground Cable Tool</p>
  <p>
    Offline single-file shell. No accounts, no telemetry, and this page does not
    call the network. Calculations in this build run through the headless engine,
    not on this screen.
  </p>
  <dl>
    <div>
      <dt>Spec</dt>
      <dd>{spec}</dd>
    </div>
    <div>
      <dt>Licence</dt>
      <dd>{license}</dd>
    </div>
    <div>
      <dt>Default method</dt>
      <dd>Neher-McGrath</dd>
    </div>
    <div>
      <dt>Other method</dt>
      <dd>IEC-style, unverified — not calculated in this build</dd>
    </div>
    <div>
      <dt>Cable library</dt>
      <dd>{view.libraryVersion} · {view.libraryRowCount} rows</dd>
    </div>
  </dl>

  {#snippet choiceLabel(choice: { value: string; count: number; exampleDataCount: number })}
    <span class="choice-value">{choice.value}</span>
    <span class="count">{choice.count}</span>
    {#if choice.exampleDataCount === choice.count}
      <span class="flag">EXAMPLE DATA</span>
    {:else if choice.exampleDataCount > 0}
      <span class="flag">{choice.exampleDataCount} EXAMPLE DATA</span>
    {/if}
  {/snippet}

  <section class="picker" aria-label="Cable picker">
    <h2>Cable picker</h2>
    <p>
      Family, voltage and insulation level, material, configuration, then size.
      Each level lists only values that exist for the choices above it, with the
      number of matching rows. A row that has not been checked against its cited
      sheet is marked EXAMPLE DATA.
    </p>
    {#if view.picker}
      <p class="match">{view.picker.matchCount} matching {view.picker.matchCount === 1 ? "row" : "rows"}</p>
      {#each view.picker.levels as level (level.level)}
        <fieldset>
          <legend>
            {level.label}{level.extra ? " — needed to reach one row" : ""}
          </legend>
          <div class="choices">
            {#each level.choices as choice (choice.value)}
              {#if level.selected === choice.value}
                <button type="button" class="pressed" aria-pressed="true" onclick={() => choose(level.level, choice.value)}>
                  {@render choiceLabel(choice)}
                </button>
              {:else}
                <button type="button" aria-pressed="false" onclick={() => choose(level.level, choice.value)}>
                  {@render choiceLabel(choice)}
                </button>
              {/if}
            {/each}
          </div>
        </fieldset>
      {/each}
      {#if view.picker.note}
        <p class="note">{view.picker.note}</p>
      {/if}
      {#if view.picker.resolved}
        {@const cable = view.picker.resolved}
        <div class="resolved" aria-live="polite">
          <h3>{cable.id}</h3>
          {#if cable.label !== "vendor"}
            <p class="flag-line">{cable.label}</p>
          {/if}
          <p><span class="label">Source</span> {cable.sourceTag}</p>
          <p><span class="label">OD</span> {cable.odIn == null ? "not on the row" : `${cable.odIn} in`}</p>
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
      <label>
        Phase spacing (m)
        <input use:syncValue={spacingText} inputmode="decimal" oninput={(event) => (spacingText = event.currentTarget.value)} />
      </label>
      <label>
        Rac override (Ω/ft)
        <input use:syncValue={overrideText} inputmode="decimal" oninput={(event) => (overrideText = event.currentTarget.value)} />
      </label>
      <button type="button" class="reset" onclick={resetPicker}>Reset picker</button>
    </div>
    <p class="note">
      Blank spacing leaves Ycp at 0 and flags it. A Rac override replaces the computed value and is flagged.
      ks and kp stay at the parser default of 1 unless a later edit sets them.
    </p>
  </section>

  <p class="note">
    Run a bank with <code>node dist-cli/run-bank.js &lt;file.dbank.json&gt;</code>.
    The input shape is the commented example under <code>docs/examples/</code>.
  </p>
</main>

<style>
  :global(body) {
    margin: 0;
    background: #f4f1ea;
    color: #1c1915;
    font: 18px/1.45 "Segoe UI", sans-serif;
  }
  main {
    max-width: 46rem;
    margin: 0 auto;
    padding: 3rem 1.25rem 4rem;
  }
  .kicker {
    letter-spacing: 0.08em;
    text-transform: uppercase;
    font-size: 0.75rem;
    margin: 0 0 0.5rem;
  }
  h1 {
    font-size: 2.5rem;
    line-height: 1;
    margin: 0;
  }
  h2 {
    font-size: 1.4rem;
    margin: 0 0 0.4rem;
  }
  h3 {
    margin: 0 0 0.4rem;
    font-size: 1.1rem;
  }
  .expansion {
    margin: 0.4rem 0 1.25rem;
    font-size: 1.15rem;
  }
  dl {
    display: grid;
    gap: 0.75rem;
    margin: 1.5rem 0;
  }
  dl div {
    display: grid;
    grid-template-columns: 9rem 1fr;
    gap: 0.75rem;
  }
  dt,
  .label {
    font-weight: 650;
  }
  dd {
    margin: 0;
  }
  code {
    font-family: ui-monospace, monospace;
    font-size: 0.9em;
  }
  .picker {
    margin: 2rem 0 1rem;
    padding-top: 0.5rem;
  }
  .match {
    font-weight: 650;
  }
  fieldset {
    border: 1px solid #d9d2c5;
    border-radius: 0.4rem;
    margin: 0 0 0.8rem;
    padding: 0.6rem 0.7rem 0.7rem;
  }
  legend {
    padding: 0 0.3rem;
    font-weight: 650;
  }
  .choices {
    display: flex;
    flex-wrap: wrap;
    gap: 0.4rem;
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
  button.pressed {
    background: #1c1915;
    color: #f4f1ea;
    border-color: #1c1915;
  }
  .choice-value {
    margin-right: 0.4rem;
  }
  .count {
    font-variant-numeric: tabular-nums;
    opacity: 0.75;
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
  .reset {
    background: transparent;
  }
  .note {
    padding-top: 0.5rem;
  }
</style>
