<!-- SPDX-License-Identifier: GPL-3.0-only -->
<script lang="ts">
  /** Circuits in the selected conduit. Core spec section 9. Every change is one command. */
  import { CABLE_VALUE_HELP } from "../library/help.ts";
  import "../commands/register-cables.ts";
  import { COMMENT_LIMIT } from "../commands/limits.ts";
  import type { BankSolveReport } from "../engine/report.ts";
  import { builtinCables } from "../library/builtin.ts";
  import { isShieldedRow } from "../library/to-cable.ts";
  import { pickerCables } from "../library/vendor-csv.ts";
  import type { Session } from "../commands/dispatch.ts";
  import { isRaw, rawList, type LayoutConduit, type Raw } from "../schema/layout.ts";
  import CablePicker from "./CablePicker.svelte";
  import CommentBox from "./CommentBox.svelte";
  import Term from "./Term.svelte";
  import Field from "./Field.svelte";
  import { isSplit, placesText } from "../schema/split.ts";
  import SplitTable from "./SplitTable.svelte";
  import { CABLE_VALUES, libraryCable } from "../library/cable-values.ts";
  import { cableFromRow } from "../library/to-cable.ts";
  import { shownIn } from "../schema/unit-fields.ts";
  import { shown, type Edit } from "./edit-types.ts";
  import { formatResultNumber } from "./model.ts";

  interface Props {
    bankId: string;
    circuits: Raw[];
    conduits: { id: string; metallic: boolean }[];
    conduit: LayoutConduit | null;
    report: BankSolveReport | null;
    units: "us" | "si";
    locked: boolean;
    /** Circuits with an AI change nobody has reviewed. */
    changed: string[];
    edit: Edit;
    session: Session;
    raw: unknown;
  }
  let { bankId, circuits, conduits, conduit, report, units, locked, changed, edit, session, raw }: Props = $props();

  const GROUND_SIZES = [...new Set(builtinCables.filter((row) => row.family === "L1" && row.cores === 1).map((row) => row.cond_size ?? ""))].filter(Boolean);

  let conduitIds = $derived(conduits.map((item) => item.id));
  let conduitId = $derived(conduit?.id ?? null);
  let here = $derived(circuits.filter((circuit) => conduit?.circuitIds.includes(shown(circuit.id))));

  /** The cable form: closed, adding a circuit, or changing the cable of one. */
  let picking = $state<{ circuitId: string | null } | null>(null);
  let rowId = $state<string | null>(null);
  let insulationRho = $state("");
  let jacketRho = $state("");
  let shieldRdc20 = $state("");
  let problem = $state("");
  let groundSize = $state<Record<string, string>>({});
  let groundBare = $state<Record<string, boolean>>({});

  let row = $derived(builtinCables.find((item) => item.id === rowId) ?? pickerCables(raw, true).find((item) => item.row.id === rowId)?.row ?? null);
  // A project row carries its own shield resistance.
  let needsShield = $derived(row != null && !row.vendorRow && isShieldedRow(row));

  $effect(() => {
    // Another conduit starts with the form closed, so a cable is never added to the wrong one.
    void conduitId;
    picking = null;
    problem = "";
  });

  function applyCable() {
    if (!conduit || !picking) return;
    if (!rowId) {
      problem = "Choose a cable down to one row.";
      return;
    }
    const cableRow = { id: rowId, insulationRho, jacketRho, ...(needsShield ? { shieldRdc20 } : {}) };
    problem = (picking.circuitId == null
      ? edit({ command: "circuit.add", bankId, conduitId: conduit.id, cableRow })
      : edit({ command: "circuit.update", bankId, id: picking.circuitId, cableRow })) ?? "";
    if (!problem) picking = null;
  }

  const set = (id: string, key: string) => (text: string) =>
    edit({ command: "circuit.update", bankId, id, circuit: { [key]: text } });
  const load = (id: string, key: string) => (text: string) =>
    edit({ command: "load.set", bankId, id, circuit: { [key]: text } });

  function tell(reason: string | null) {
    problem = reason ?? "";
  }

  function choose(event: Event, act: (value: string) => string | null, before: string) {
    const select = event.currentTarget as HTMLSelectElement;
    const reason = act(select.value);
    tell(reason);
    if (reason) select.value = before;
  }

  function neutralOf(circuit: Raw): Raw | null {
    return isRaw(circuit.neutral) ? circuit.neutral : null;
  }

  function setNeutral(circuit: Raw, neutral: Raw | null) {
    tell(edit({ command: "circuit.update", bankId, id: shown(circuit.id), circuit: { neutral } }));
  }

  function addGround(circuit: Raw) {
    const id = shown(circuit.id);
    const size = groundSize[id];
    if (!size) return tell("Choose a ground size.");
    tell(edit({
      command: "circuit.update",
      bankId,
      id,
      circuit: { grounds: [...rawList(circuit.grounds), { count: 1, size, material: "Cu", bare: groundBare[id] ?? true }] },
    }));
  }

  function removeGround(circuit: Raw, index: number) {
    tell(edit({ command: "circuit.update", bankId, id: shown(circuit.id), circuit: { grounds: rawList(circuit.grounds).filter((_, i) => i !== index) } }));
  }

  /** Each cable value, with the library value beside it when the cable came from a row. */
  function cableValues(circuit: Raw) {
    const cable = isRaw(circuit.cable) ? circuit.cable : {};
    const row = libraryCable(cable, (id, entry) => {
      const found = builtinCables.find((item) => item.id === id) ?? pickerCables(raw, true).find((item) => item.row.id === id)?.row;
      return found ? cableFromRow(found, entry) : { ok: false, message: "" };
    });
    return CABLE_VALUES.filter((item) => cable[item.key] != null || row?.[item.key] != null || item.key === "tempEmergC").map((item) => {
      const show = (value: unknown) => (item.kind === "temperature" ? shown(value) : shownIn(value, units, item.kind));
      const changed = row != null && JSON.stringify(cable[item.key]) !== JSON.stringify(row[item.key]);
      return { ...item, value: show(cable[item.key]), changed, inLibrary: row != null, libraryText: show(row?.[item.key]) || "blank" };
    });
  }

  const setCable = (id: string, key: string) => (text: string) => edit({ command: "circuit.update", bankId, id, cableValues: { [key]: text } });

  function shielded(circuit: Raw): boolean {
    return isRaw(circuit.cable) && (isRaw(circuit.cable.shield) || isRaw(circuit.cable.metallicLayer));
  }

  function solved(id: string) {
    const conductors = report?.normal?.conductors.filter((item) => item.circuitId === id && item.kind === "phase") ?? [];
    const factors = conductors.flatMap((item) => (item.b8 ? [item.b8.factor] : []));
    const volts = conductors.flatMap((item) => (item.standingVoltageV == null ? [] : [item.standingVoltageV]));
    return {
      b8: factors.length ? Math.min(...factors) : null,
      standing: volts.length ? Math.max(...volts) : null,
      over: conductors.find((item) => item.overLimit) ?? null,
    };
  }
</script>

{#snippet cableForm()}
  <div class="form">
    <h4>{picking?.circuitId == null ? `New circuit in ${conduit?.id}` : `New cable for ${picking?.circuitId}`}</h4>
    <CablePicker {units} project={session} {raw} onresolve={(id) => (rowId = id)} />
    {#if rowId}
      <button type="button" disabled={locked} onclick={() => { const id = rowId!; problem = edit({ command: "cable.add", copyOf: id }) ?? `${id} was copied as a draft. It is under Project cable types below.`; }}>Copy to project and edit</button>
    {/if}
    <p class="note">{row?.vendorRow ? "A thermal resistivity left blank here is taken from the project row." : "The data sheets do not give thermal resistivity or shield resistance, so they are entered here."}</p>
    <div class="grid">
      <label data-tip="insulationRho"><span class="tip">Insulation ρ ({units === "us" ? "C·cm/W" : "K·m/W"})</span> <input bind:value={insulationRho} inputmode="decimal" /></label>
      <label data-tip="jacketRho"><span class="tip">Jacket ρ</span> <input bind:value={jacketRho} inputmode="decimal" placeholder="same as insulation" /></label>
      {#if needsShield}
        <label data-tip="shieldResistance"><span class="tip">Shield DC resistance at 20 °C ({units === "us" ? "µΩ/ft" : "Ω/m"})</span> <input bind:value={shieldRdc20} inputmode="decimal" /></label>
      {/if}
    </div>
    <button type="button" disabled={locked} onclick={applyCable}>{picking?.circuitId == null ? "Add circuit" : "Use this cable"}</button>
    <button type="button" onclick={() => { picking = null; problem = ""; }}>Cancel</button>
  </div>
{/snippet}

<h2>Circuits{conduit ? ` in ${conduit.id}` : ""}</h2>
{#if !conduit}
  <p class="note">Select a conduit to see or add its circuits.</p>
{:else}
  {#if here.length === 0}<p class="note">No circuits in this conduit.</p>{/if}
  {#if problem}<p class="problem" role="alert">{problem}</p>{/if}
  {#each here as circuit (circuit.id)}
    {@const id = shown(circuit.id)}
    {@const role = shown(circuit.role) || "solve-for"}
    {@const hasShield = shielded(circuit)}
    {@const bonding = shown(circuit.bonding) || "none"}
    {@const neutral = neutralOf(circuit)}
    {@const single = circuit.construction !== "3/C"}
    {@const answer = solved(id)}
    <section class="circuit" aria-label={`Circuit ${id}`}>
      <h3>Circuit {id}{#if isSplit(circuit)} <span class="badge">Split</span>{/if}{#if changed.includes(id)}<span class="ai">AI change</span>{/if}</h3>
      {#if isSplit(circuit)}<p class="note">{placesText(circuit)}. Conductors in separate conduits carry equal current in each parallel set.</p>{/if}
      <p class="cable">
        {isRaw(circuit.cable) && circuit.cable.libraryId ? shown(circuit.cable.libraryId) : "Entered cable"}, {single ? "1/C" : "3/C"}, {hasShield ? "shielded" : "unshielded"}
        <button type="button" disabled={locked} onclick={() => { problem = ""; picking = { circuitId: id }; }}>Change cable</button>
      </p>
      {#each builtinCables.find((item) => isRaw(circuit.cable) && item.id === circuit.cable.libraryId)?.data_warnings ?? [] as item (item)}<p class="data-warning">{item}</p>{/each}
      {#if picking?.circuitId === id}{@render cableForm()}{/if}
      <details>
        <summary>Cable values</summary>
        {#each cableValues(circuit) as item (item.key)}
          <div class="cable-value">
            <Field tip={CABLE_VALUE_HELP[item.key]!} label={item.label} value={item.value} disabled={locked} origin={!item.inLibrary ? "entered" : item.changed ? "entered, changed from the library" : "library"} oncommit={setCable(id, item.key)} />
            {#if item.changed}<button type="button" disabled={locked} onclick={() => tell(edit({ command: "circuit.update", bankId, id, resetCable: [item.key] }))}>Reset to library ({item.libraryText})</button>{/if}
          </div>
        {/each}
      </details>
      <div class="grid">
        <Field label="Id" tip="circuitId" numeric={false} value={id} disabled={locked} oncommit={set(id, "id")} />
        {#if single && !Array.isArray(circuit.placements)}
          <Field label="Sets per phase" tip="sets" value={shown(circuit.sets ?? 1)} disabled={locked} oncommit={set(id, "sets")} />
        {/if}
        <label data-tip="circuitLoad"><span class="tip">Load</span>
          <select value={role} disabled={locked} onchange={(event) => choose(event, load(id, "role"), role)}>
            <option value="solve-for">Find the ampacity</option>
            <option value="fixed-current">Fixed current</option>
            <option value="fixed-temperature">Fixed temperature</option>
          </select>
        </label>
        {#if role === "fixed-temperature"}
          <Field label="Conductor °C" tip="conductorTemperature" value={shown(circuit.temperatureC)} disabled={locked} oncommit={load(id, "temperatureC")} />
        {:else}
          <Field label="Current (A)" tip="current" value={shown(circuit.currentA)} disabled={locked} oncommit={load(id, "currentA")} hint="Per conductor" />
        {/if}
        <Field label="Load factor" tip="loadFactor" value={shown(circuit.loadFactor)} disabled={locked} oncommit={load(id, "loadFactor")} />
        <Field label="Loss factor" tip="lossFactor" value={shown(circuit.lossFactor)} disabled={locked} oncommit={load(id, "lossFactor")} hint="Blank: from the load factor" />
        <label data-tip="bonding"><span class="tip">Shield bonding</span>
          <select value={bonding} disabled={locked || !hasShield} onchange={(event) => choose(event, set(id, "bonding"), bonding)}>
            {#if !hasShield}<option value="none">None (no shield)</option>{:else}
              <option value="single-point">Single-point</option>
              <option value="both-ends">Both ends</option>
              <option value="cross-bonded">Cross-bonded</option>
              <option value="none">None</option>
            {/if}
          </select>
        </label>
        {#if hasShield && (bonding === "single-point" || bonding === "cross-bonded")}
          <Field tip="runLength" label={`${bonding === "cross-bonded" ? "Section" : "Run"} length (${units === "us" ? "ft" : "m"})`} value={shownIn(circuit.runLength, units, "run")} disabled={locked} oncommit={set(id, "runLength")} />
        {/if}
      </div>

      {#if hasShield && bonding === "both-ends"}
        <p data-b8>{answer.b8 == null ? "Run the bank to see the B.8 factor." : `B.8 factor ${answer.b8.toFixed(4)}`} <Term tip="b8Factor">What is this?</Term></p>
      {:else if hasShield && (bonding === "single-point" || bonding === "cross-bonded")}
        <p data-standing>
          {answer.standing != null ? `Standing voltage ${formatResultNumber(answer.standing)} V`
            : circuit.runLength == null ? "Enter the length to see the standing voltage." : "Run the bank to see the standing voltage."}
          <Term tip="standingVoltage">What is this?</Term>
        </p>
      {/if}
      {#if answer.over}
        <p class="hint" role="status">Conductor at {formatResultNumber(answer.over.temperatureC)} °C, above its {formatResultNumber(answer.over.limitC)} °C insulation rating [N17].</p>
      {/if}

      {#if single}
        <label class="check" data-tip="neutral">
          <input type="checkbox" checked={neutral != null} disabled={locked} onchange={(event) => setNeutral(circuit, event.currentTarget.checked ? { currentCarrying: false } : null)} />
          <span class="tip">Neutral, same cable as the phases</span>
        </label>
        {#if neutral}
          <label class="check" data-tip="neutralCarrying">
            <input type="checkbox" checked={neutral.currentCarrying === true} disabled={locked} onchange={(event) => setNeutral(circuit, { ...neutral, currentCarrying: event.currentTarget.checked })} />
            <span class="tip">Current-carrying</span>
          </label>
          {#if neutral.currentCarrying === true}
            <Field label="Neutral current, fraction of phase" tip="neutralFraction" value={shown(neutral.currentFraction ?? 1)} disabled={locked}
              oncommit={(text) => edit({ command: "circuit.update", bankId, id, circuit: { neutral: { ...neutral, currentFraction: text } } })} />
          {/if}
        {/if}
      {/if}

      <h4><Term tip="ground">Grounds</Term></h4>
      {#each rawList(circuit.grounds) as ground, i (i)}
        <p class="ground">{shown(ground.count ?? 1)} × {shown(ground.size)} {shown(ground.material)} {ground.bare === false ? "insulated" : "bare"}, 0 A
          <button type="button" disabled={locked} aria-label={`Remove ground ${i + 1} from ${id}`} onclick={() => removeGround(circuit, i)}>Remove</button>
        </p>
      {/each}
      <p class="ground">
        <select data-tip="groundSize" aria-label={`Ground size for ${id}`} bind:value={groundSize[id]} disabled={locked}>
          <option value={undefined}>Size</option>
          {#each GROUND_SIZES as size (size)}<option value={size}>{size}</option>{/each}
        </select>
        <label class="check" data-tip="groundBare"><input type="checkbox" checked={groundBare[id] ?? true} disabled={locked} onchange={(event) => (groundBare[id] = event.currentTarget.checked)} /> <span class="tip">Bare</span></label>
        <button type="button" disabled={locked} onclick={() => addGround(circuit)}>Add ground</button>
      </p>

      {#if single}<SplitTable {bankId} {circuit} {conduits} {locked} {edit} />{/if}
      <CommentBox label="Circuit comment" tip="circuitComment" value={shown(circuit.comment)} limit={COMMENT_LIMIT} disabled={locked} oncommit={set(id, "comment")} />
      <div class="ground">
        <label data-tip="moveCircuit"><span class="tip">Move to</span>
          <select value={conduit.id} disabled={locked || conduitIds.length < 2} onchange={(event) => choose(event, (to) => edit({ command: "circuit.move", bankId, id, conduitId: to }), conduit.id)}>
            {#each conduitIds as other (other)}<option value={other}>{other}</option>{/each}
          </select>
        </label>
        <button type="button" disabled={locked} onclick={() => tell(edit({ command: "circuit.remove", bankId, id }))}>Remove circuit</button>
      </div>
    </section>
  {/each}
  {#if picking && picking.circuitId == null}{@render cableForm()}
  {:else}<button type="button" disabled={locked} onclick={() => { problem = ""; picking = { circuitId: null }; }}>Add a circuit</button>{/if}
{/if}

<style>
  .data-warning { margin: 0.3rem 0; padding: 0.3rem 0.5rem; background: #fff4d6; border-left: 3px solid #c99a1c; }
  .circuit { border-top: 1px solid #c9c0b2; padding: 0.7rem 0; }
  .badge { font-size: 0.75rem; font-weight: 600; padding: 0.1rem 0.4rem; border: 1px solid #1f5a7a; border-radius: 0.6rem; color: #1f5a7a; }
  .cable-value { margin: 0.4rem 0; }
  .form { border: 1px solid #a99f8f; border-radius: 0.4rem; padding: 0.7rem; margin: 0.6rem 0; background: #faf8f3; }
  .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(8rem, 1fr)); gap: 0.6rem; margin: 0.5rem 0; align-items: start; }
  .ground { display: flex; flex-wrap: wrap; gap: 0.5rem; align-items: center; margin: 0.35rem 0; }
</style>
