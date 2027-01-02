<!-- SPDX-License-Identifier: GPL-3.0-only -->
<script module lang="ts">
  /** The last cable added on this page and the values entered with it, so the next one starts there. */
  let last: { rowId: string; nominal: boolean; units: "us" | "si"; insulationRho: string; jacketRho: string; shieldRdc20: string } | null = null;
</script>

<script lang="ts">
  /** Circuits in the selected conduit. Core spec section 9. Every change is one command. */
  import { coreCount, isMulticore } from "../schema/cores.ts";
  import { CABLE_VALUE_HELP } from "../library/help.ts";
  import { nominalWidestIn } from "../commands/register-cables.ts";
  import { COMMENT_LIMIT } from "../commands/limits.ts";
  import type { BankSolveReport } from "../engine/report.ts";
  import { builtinCables } from "../library/builtin.ts";
  import CableSectionView from "./CableSectionView.svelte";
  import { hasNoJacket, isShieldedRow } from "../library/to-cable.ts";
  import { pickerCables } from "../library/vendor-csv.ts";
  import type { Session } from "../commands/dispatch.ts";
  import { isRaw, rawList, type BankLayout, type LayoutConduit, type Raw } from "../schema/layout.ts";
  import CablePicker from "./CablePicker.svelte";
  import SizeHelp from "./SizeHelp.svelte";
  import { groupPlans, widened, type SizePlan } from "./size-plan.ts";
  import NominalPicker from "./NominalPicker.svelte";
  import CommentBox from "./CommentBox.svelte";
  import Term from "./Term.svelte";
  import Field from "./Field.svelte";
  import { carryValues, fillValues, isOffer, OFFERED_RHO_SOURCE, offeredText } from "../library/offered-values.ts";
  import { sizeSetOf } from "../library/size-set.ts";
  import { selectionOf, sizeRank, sourceTag } from "../library/picker.ts";
  import { diametersWith } from "../library/duct-checks.ts";
  import { parallelSizeWarnings } from "../library/parallel-size.ts";
  import { isNominalAsOffered, nominalKind } from "../library/nominal.ts";
  import { editorLibrary } from "../commands/editor.ts";
  import type { CableRow } from "../library/types.ts";
  import { M_PER_IN } from "../engine/units.ts";
  import type { StandardsValues } from "../standards/values.ts";
  import { circuitPlaces, gatherQuestion, isSplit, oneSetEach, phaseCountOf, placesText, setCountOf, setsApart, spreadConduits } from "../schema/split.ts";
  import { readNumber, readRho } from "../schema/parse.ts";
  import { cableRhoHint } from "../schema/soil.ts";
  import SplitTable from "./SplitTable.svelte";
  import { CABLE_VALUES, keptLimits, libraryCable } from "../library/cable-values.ts";
  import { cableFromRow, type CableEntry } from "../library/to-cable.ts";
  import { shownIn } from "../schema/unit-fields.ts";
  import { shown, type Edit } from "./edit-types.ts";
  import { formatResultNumber } from "./model.ts";

  interface Props {
    bankId: string;
    circuits: Raw[];
    conduits: { id: string; metallic: boolean; circuitIds: string[]; purpose?: string }[];
    conduit: LayoutConduit | null;
    layout: BankLayout;
    standards: StandardsValues;
    report: BankSolveReport | null;
    units: "us" | "si";
    locked: boolean;
    /** Circuits with an AI change nobody has reviewed. */
    changed: string[];
    edit: Edit;
    session: Session;
    raw: unknown;
  }
  let { bankId, circuits, conduits, conduit, layout, standards, report, units, locked, changed, edit, session, raw }: Props = $props();

  let groundSizes = $derived([...new Set<string>(builtinCables.filter((row) => row.family === (sizeSetOf(raw) === "metric" ? "L7" : "L1") && row.cores === 1).map((row) => row.cond_size ?? ""))].filter(Boolean).sort((a, b) => sizeRank(a) - sizeRank(b)));

  let conduitIds = $derived(conduits.map((item) => item.id));
  let conduitId = $derived(conduit?.id ?? null);
  let here = $derived(circuits.filter((circuit) => conduit?.circuitIds.includes(shown(circuit.id))));

  /** The cable form: closed, adding a circuit, or changing the cable of one. */
  let picking = $state<{ circuitId: string | null } | null>(null);
  let rowId = $state<string | null>(null);
  /** The short way to a cable, or the whole list. */
  let nominal = $state(true);
  let insulationRho = $state("");
  let jacketRho = $state("");
  let shieldRdc20 = $state("");
  let problem = $state("");
  let groundSize = $state<Record<string, string>>({});
  let groundBare = $state<Record<string, boolean>>({});

  /** The cable that the entry boxes were filled for. */
  let valuesFor: CableRow | null = null;
  /** Where the pickers start. */
  let start = $state.raw<Record<string, string>>({});
  let nominalStart = $state.raw<Record<string, string>>({});
  /** Conduits ticked for a copy or for the parallel sets, by circuit. */
  let copyTo = $state<Record<string, string[]>>({});
  let motorAmps = $state<Record<string, string>>({});
  let spreadTo = $state<Record<string, string[]>>({});

  const rowOf = (id: string | null): CableRow | null =>
    builtinCables.find((item) => item.id === id) ?? pickerCables(raw, true).find((item) => item.row.id === id)?.row ?? null;
  let row = $derived(rowOf(rowId));
  let offer = $derived(row ? offeredText(row, units) : null);
  let entered = $derived({ insulationRho, jacketRho, shieldRdc20 });
  // A project row carries its own shield resistance.
  let needsShield = $derived(row != null && !row.vendorRow && isShieldedRow(row));
  /** Phases of the circuit being added. A shielded cable is always three-phase. */
  let newPhases = $state("3");
  let asksPhases = $derived(picking?.circuitId === null && row != null && !isShieldedRow(row));

  /** The conduits that would hold the cable in the form, alike ones together, with what each would hold. */
  let planned = $derived.by((): SizePlan[] => {
    if (!conduit || !picking || !row || typeof row.overall_od_in !== "number") return [];
    const { circuitId } = picking;
    const cable = (od: number) => ({ diameterM: od * M_PER_IN, cores: Number(row.cores) });
    const phases = asksPhases ? Number(newPhases) : 3;
    const widest = (nominal ? nominalWidestIn.get(row.id) : null) ?? row.overall_od_in;
    const places = circuitId == null ? [conduit] : [conduit, ...layout.conduits.filter((item) => item.id !== conduit.id && item.circuitIds.includes(circuitId))];
    return groupPlans(places.map((item) => ({
      conduits: [item],
      diametersM: diametersWith(item, cable(row.overall_od_in!), circuitId, phases),
      widestM: diametersWith(widened(item, circuits), cable(widest), circuitId, phases),
    })));
  });

  $effect(() => {
    // Another conduit starts with the form closed, so a cable is never added to the wrong one.
    void conduitId;
    picking = null;
    problem = "";
  });

  /** The boxes hold just what is offered for the cable. */
  let taken = $derived(offer != null && isOffer("insulationRho", insulationRho, offer.insulationRho, units) && isOffer("jacketRho", jacketRho, offer.jacketRho, units) && (!needsShield || isOffer("shieldRdc20", shieldRdc20, offer.shieldRdc20, units)));

  function takeOffer() {
    if (!row || !offer) return;
    ({ insulationRho, jacketRho, shieldRdc20 } = offer);
    valuesFor = row;
  }

  function resolved(id: string | null) {
    rowId = id;
    const next = rowOf(id);
    if (!next) return;
    // Values of the old cable must not pass to the new one unseen.
    if (nominal) ({ insulationRho, jacketRho, shieldRdc20 } = fillValues(valuesFor, next, entered, units));
    else if (valuesFor) ({ insulationRho, jacketRho, shieldRdc20 } = carryValues(valuesFor, next, entered, units));
    valuesFor = next;
  }

  /** Goes between the short way and the whole list, at the same cable where both have it. */
  function setMode(value: boolean) {
    const at = rowOf(rowId);
    if (at) ({ start, nominalStart } = startsAt(at));
    nominal = value;
    // Boxes nobody filled in yet get the offered values on the short way.
    if (value && !insulationRho.trim()) valuesFor = null;
    rowId = null;
  }

  function startsAt(at: CableRow) {
    return { start: selectionOf(at), nominalStart: { ...(nominalKind(at) ?? {}) } };
  }

  /** Opens the cable form at the cable of the circuit, or at the last one used. */
  function openForm(circuitId: string | null) {
    problem = "";
    const from = circuits.find((item) => shown(item.id) === circuitId) ?? (last?.units === units && rowOf(last.rowId) ? null : circuits.at(-1));
    const cable = from && isRaw(from.cable) ? from.cable : null;
    const shield = cable && (isRaw(cable.shield) ? cable.shield : isRaw(cable.metallicLayer) ? cable.metallicLayer : null);
    const held = cable
      ? { rowId: shown(cable.libraryId), nominal: cable.nominal === true, insulationRho: shownIn(cable.insulationRho, units, "rho"), jacketRho: shownIn(cable.jacketRho, units, "rho"), shieldRdc20: shield ? shownIn(shield.rdc20, units, "resistance") : "" }
      : from ? null : last?.units === units ? last : null;
    const startRow = held ? rowOf(held.rowId) : null;
    ({ start, nominalStart } = startRow ? startsAt(startRow) : { start: {}, nominalStart: {} });
    nominal = held && startRow ? held.nominal : true;
    if (held) ({ insulationRho, jacketRho, shieldRdc20 } = held);
    // Values typed for a cable that is in no list say nothing about a nominal one.
    if (nominal && !startRow) insulationRho = jacketRho = shieldRdc20 = "";
    valuesFor = startRow;
    rowId = null;
    newPhases = "3";
    picking = { circuitId };
  }

  /** The limit that stays with the circuit under a new cable. */
  let keeps = $derived.by(() => {
    const cable = circuits.find((item) => picking != null && shown(item.id) === picking.circuitId)?.cable;
    const lookup = (id: string, entry: CableEntry) => { const found = rowOf(id); return found ? cableFromRow(found, entry) : { ok: false as const, message: "" }; };
    const next = row && cable ? { tempNormalC: row.temp_normal_C } : null;
    const limit = next ? keptLimits(cable, libraryCable(cable, lookup), next).tempNormalC : null;
    return limit == null ? "" : `The ${limit} °C limit you entered stays with the circuit.`;
  });

  let turnsThreePhase = $derived.by(() => {
    const circuit = circuits.find((item) => picking != null && shown(item.id) === picking.circuitId);
    return circuit != null && row != null && Number(row.cores) === 3 && isShieldedRow(row) && phaseCountOf(circuit) !== 3;
  });
  /** A loaded neutral that a three-phase circuit loses on a 3/C cable. */
  let losesNeutral = $derived.by(() => {
    const circuit = circuits.find((item) => picking != null && shown(item.id) === picking.circuitId);
    return circuit != null && row != null && Number(row.cores) === 3 && phaseCountOf(circuit) === 3 && neutralOf(circuit)?.currentCarrying === true;
  });
  let rhoHints = $derived(([[insulationRho, "Insulation"], [jacketRho, "Jacket"]] as const).flatMap(([value, name]) => cableRhoHint(value.trim() ? readRho(value, units) : null, name) ?? []));

  const tick = (held: string[], id: string, on: boolean) => (on ? [...held, id] : held.filter((item) => item !== id));
  /** In the order of the bank, so set 1 goes to the first one ticked. */
  const inOrder = (ids: string[]) => conduitIds.filter((id) => ids.includes(id));

  function copyCircuit(id: string) {
    const reason = edit({ command: "circuit.copy", bankId, id, conduitIds: inOrder(copyTo[id] ?? []) });
    tell(reason);
    if (!reason) copyTo[id] = [];
  }

  function applyCable() {
    if (!conduit || !picking) return;
    if (!rowId) {
      problem = "Choose a cable down to one row.";
      return;
    }
    const cableRow = { id: rowId, ...(nominal ? { nominal: true } : {}), insulationRho, jacketRho, ...(needsShield ? { shieldRdc20 } : {}) };
    problem = (picking.circuitId == null
      ? edit({ command: "circuit.add", bankId, conduitId: conduit.id, cableRow, ...(asksPhases && newPhases !== "3" ? { circuit: phaseFields(null, newPhases) } : {}) })
      : edit({ command: "circuit.update", bankId, id: picking.circuitId, cableRow })) ?? "";
    if (problem) return;
    last = { rowId, nominal, units, ...entered };
    picking = null;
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

  /** The phases of a circuit. A line-to-neutral circuit always has a neutral that carries the line current. */
  function phaseFields(circuit: Raw | null, value: string): Raw {
    const neutral = value === "1" ? { ...(circuit ? neutralOf(circuit) : {}), currentCarrying: true, currentFraction: 1, currentA: undefined } : circuit && (phaseCountOf(circuit) === 1 || (isMulticore(circuit) && Number(value) >= coreCount(circuit))) ? null : undefined;
    return { phases: Number(value), ...(neutral === undefined ? {} : { neutral }) };
  }

  const setPhases = (circuit: Raw, value: string): string | null =>
    edit({ command: "circuit.update", bankId, id: shown(circuit.id), circuit: phaseFields(circuit, value) });

  function fillMotor(circuit: Raw) {
    const id = shown(circuit.id);
    const amps = readNumber(motorAmps[id]);
    if (amps == null || !(amps > 0)) return tell("Enter the full-load current of the motor.");
    const neat = (value: number) => Number(value.toFixed(2));
    const reason = edit({ command: "load.set", bankId, id, circuit: { currentA: neat(amps / setCountOf(circuit)), requiredA: neat(amps * 1.25) } });
    tell(reason);
    if (!reason) delete motorAmps[id];
  }

  function currentHint(circuit: Raw): string {
    const sets = setCountOf(circuit);
    const amps = (value: number) => String(Number(value.toFixed(1)));
    const each = readNumber(circuit.currentA);
    const whole = readNumber(circuit.requiredA);
    if (each == null && whole != null) return `Per conductor. Blank uses ${amps(whole / sets)} A, from the feeder amps.`;
    return each != null && sets > 1 ? `Per conductor. ${amps(each * sets)} A in ${sets} sets.` : "Per conductor";
  }

  function moveTo(event: Event, circuit: Raw) {
    const select = event.currentTarget as HTMLSelectElement;
    const before = isSplit(circuit) ? "" : conduit!.id;
    if (isSplit(circuit) && !window.confirm(gatherQuestion(circuit, select.value))) {
      select.value = before;
      return;
    }
    choose(event, (to) => edit({ command: "circuit.move", bankId, id: shown(circuit.id), conduitId: to }), before);
  }

  function neutralOf(circuit: Raw): Raw | null {
    return isRaw(circuit.neutral) ? circuit.neutral : null;
  }

  function setNeutral(circuit: Raw, neutral: Raw | null) {
    tell(edit({ command: "circuit.update", bankId, id: shown(circuit.id), circuit: { neutral } }));
  }

  /** The unit picked for a neutral current, by circuit, until a value is entered in it. */
  let neutralUnits = $state<Record<string, "%" | "A">>({});
  const neutralUnit = (circuit: Raw, neutral: Raw): "%" | "A" => (phaseCountOf(circuit) === 1 ? "%" : neutralUnits[shown(circuit.id)] ?? (neutral.currentA != null ? "A" : "%"));

  function neutralShown(neutral: Raw, unit: "%" | "A"): string {
    if (unit === "A") return shown(neutral.currentA);
    const part = readNumber(neutral.currentFraction ?? (neutral.currentA == null ? 1 : null));
    return part == null ? "" : String(Number((part * 100).toPrecision(10)));
  }

  function setNeutralLoad(circuit: Raw, neutral: Raw, unit: "%" | "A", text: string): string | null {
    const id = shown(circuit.id);
    const { currentA: _amps, currentFraction: _part, ...rest } = neutral;
    const value = text.trim() === "" ? { currentFraction: 1 } : unit === "A" ? { currentA: text } : { currentFraction: `${text.replace(/\s*%$/, "")}%` };
    const reason = edit({ command: "circuit.update", bankId, id, circuit: { neutral: { ...rest, ...value } } });
    if (!reason) delete neutralUnits[id];
    return reason;
  }

  /** Other sizes of the phase cable: the same maker, product and conductor. */
  function neutralRows(circuit: Raw): CableRow[] {
    const own = isRaw(circuit.cable) ? rowOf(shown(circuit.cable.libraryId)) : null;
    if (!own) return [];
    const same = (["vendor", "product_line", "spec_number", "cond_material", "family", "cores"] as const);
    const rows = builtinCables.filter((item) => same.every((key) => (item[key] ?? null) === (own[key] ?? null)) && !isShieldedRow(item)).sort((a, b) => sizeRank(a.cond_size ?? "") - sizeRank(b.cond_size ?? ""));
    return rows.filter((item, i) => rows.findIndex((other) => other.cond_size === item.cond_size) === i);
  }

  function setNeutralCable(circuit: Raw, neutral: Raw, id: string) {
    const { cable: _, ...rest } = neutral;
    const own = isRaw(circuit.cable) ? circuit.cable : {};
    setNeutral(circuit, { ...rest, ...(id ? { cableRow: { id, insulationRho: shownIn(own.insulationRho, units, "rho"), jacketRho: shownIn(own.jacketRho, units, "rho") } } : {}) });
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
      const show = (value: unknown) => (item.kind === "temperature" || item.kind === "number" ? shown(value) : shownIn(value, units, item.kind));
      const source = cable[`${item.key}Source`];
      const changed = row != null && (JSON.stringify(cable[item.key]) !== JSON.stringify(row[item.key]) || (item.kind === "number" && source !== row[`${item.key}Source`]));
      return { ...item, listed: item.kind !== "number" ? "" : source === "typical" ? "typical value, Southwire Power Cable Manual" : source === "listed" ? "listed value, not from its sheet" : "", value: show(cable[item.key]), changed, inLibrary: row != null, libraryText: show(row?.[item.key]) || "blank" };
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

{#snippet phaseChoices()}
  <option value="3">Three-phase</option>
  <option value="1">Single-phase, line to neutral</option>
  <option value="2">Single-phase, line to line</option>
{/snippet}

{#snippet neutralLoad(circuit: Raw, neutral: Raw)}
  {@const id = shown(circuit.id)}
  {@const unit = neutralUnit(circuit, neutral)}
  {@const sets = setCountOf(circuit)}
  <div class="grid">
    <Field label={`Neutral current (${unit === "A" ? "A" : "% of phase"})`} tip="neutralCurrent" value={neutralShown(neutral, unit)} disabled={locked}
      hint={unit === "A" ? (neutral.currentA == null ? `Enter the amps. Until then it is ${neutralShown(neutral, "%")}% of the phase current.` : sets > 1 ? "In each set" : "") : ""}
      oncommit={(text) => setNeutralLoad(circuit, neutral, unit, text)} />
    {#if phaseCountOf(circuit) !== 1}
      <label data-tip="neutralUnit"><span class="tip">Entered as</span>
        <select value={unit} disabled={locked} onchange={(event) => (neutralUnits[id] = event.currentTarget.value as "%" | "A")}>
          <option value="%">Percent of phase current</option>
          <option value="A">Amps</option>
        </select>
      </label>
    {/if}
  </div>
{/snippet}

{#snippet cableForm()}
  <div class="form">
    <h4>{picking?.circuitId == null ? `New circuit in ${conduit?.id}` : `New cable for ${picking?.circuitId}`}</h4>
    <label data-tip="cableMode"><span class="tip">Cable</span>
      <select value={nominal ? "nominal" : "exact"} onchange={(event) => setMode(event.currentTarget.value === "nominal")}>
        <option value="nominal">Nominal cable, maker not known yet</option>
        <option value="exact">Exact vendor or project cable</option>
      </select>
    </label>
    {#if nominal}<NominalPicker project={session} start={nominalStart} onresolve={resolved} />
    {:else}<CablePicker project={session} {raw} {start} onresolve={resolved} />{/if}
    {#if rowId && !nominal}
      <button type="button" disabled={locked} onclick={() => { const id = rowId!; problem = edit({ command: "cable.add", copyOf: id }) ?? `${id} was copied as a draft. It is under Project cable types below.`; }}>Copy to project and edit</button>
    {/if}
    <p class="note">{row?.vendorRow ? "A thermal resistivity left blank here is taken from the project row." : nominal ? "The data sheets do not give thermal resistivity or shield resistance, so published or worked-out values are filled in. You can change them." : "The data sheets do not give thermal resistivity or shield resistance, so they are entered here."}</p>
    <div class="grid">
      <label data-tip="insulationRho"><span class="tip">Insulation ρ ({units === "us" ? "C·cm/W" : "K·m/W"})</span> <input bind:value={insulationRho} inputmode="decimal" /></label>
      <label data-tip="jacketRho"><span class="tip">Jacket ρ</span> <input bind:value={jacketRho} inputmode="decimal" placeholder={row && hasNoJacket({}, row) ? "no jacket" : "same as insulation"} /></label>
      {#if needsShield}
        <label data-tip="shieldResistance"><span class="tip">Shield DC resistance at 20 °C ({units === "us" ? "µΩ/ft" : "Ω/m"})</span> <input bind:value={shieldRdc20} inputmode="decimal" /></label>
      {/if}
    </div>
    {#if asksPhases}
      <label data-tip="phases"><span class="tip">Phases</span>
        <select bind:value={newPhases} disabled={locked}>{@render phaseChoices()}</select>
      </label>
      {#if newPhases === "1"}<p class="note">{Number(row?.cores) > 1 ? "One conductor of the cable is the neutral." : "A neutral is added too."} It carries the same current as the line.</p>{/if}
    {/if}
    {#if offer && (offer.insulationRho || offer.jacketRho || (needsShield && offer.shieldRdc20))}
      <p class="offer">{taken ? "The boxes hold the values offered for this cable:" : "Offered for this cable:"}
        {[
          offer.insulationRho && `insulation ${offer.insulationRho}`,
          offer.jacketRho && `jacket ${offer.jacketRho}`,
        ].filter(Boolean).join(", ")}{#if offer.insulationRho || offer.jacketRho}{" "}{units === "us" ? "C·cm/W" : "K·m/W"} ({OFFERED_RHO_SOURCE}){/if}{#if needsShield && offer.shieldRdc20}; shield {offer.shieldRdc20} {units === "us" ? "µΩ/ft" : "Ω/m"}, the least it can be for its printed size. A real tape is higher, so this gives a lower ampacity{/if}.
        The report lists them as assumptions.
        {#if !taken}<button type="button" disabled={locked} onclick={takeOffer}>Use the offered values</button>{/if}</p>
    {/if}
    {#each planned as plan (plan.conduits.map((item) => item.id).join())}<SizeHelp {bankId} {layout} {plan} {standards} planned {locked} {edit} />{/each}
    {#if keeps}<p class="offer">{keeps}</p>{/if}
    {#if turnsThreePhase}<p class="offer">A shielded 3/C cable is always three-phase, so this circuit changes from single-phase to three-phase.</p>{/if}
    {#if losesNeutral}<p class="offer">All three conductors of a 3/C cable are phases here, so the neutral and its current are taken off. Choose a 4/C cable to keep them.</p>{/if}
    {#each rhoHints as hint (hint)}<p class="offer">{hint}</p>{/each}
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
    {@const single = !isMulticore(circuit)}
    {@const answer = solved(id)}
    <section class="circuit" aria-label={`Circuit ${id}`}>
      <h3>Circuit {id}{#if isSplit(circuit)} <span class="badge">{setsApart(circuit) ? "Sets apart" : "Split"}</span>{/if}{#if changed.includes(id)}<span class="ai">AI change</span>{/if}</h3>
      {#if isSplit(circuit)}<p class="note">{placesText(circuit)}.{setCountOf(circuit) > 1 ? " The split of the current between the parallel cables is calculated." : ""}</p>{/if}
      <p class="cable">
        {isRaw(circuit.cable) && circuit.cable.libraryId ? shown(circuit.cable.libraryId) : "Entered cable"}, {single ? "1/C" : shown(circuit.construction)}, {hasShield ? "shielded" : "unshielded"}
        <button type="button" disabled={locked} onclick={() => openForm(id)}>Change cable</button>
      </p>
      {#if isRaw(circuit.cable) && circuit.cable.nominal === true}
        {@const base = rowOf(shown(circuit.cable.libraryId))}
        <p class="note">Nominal cable{base ? `, based on ${sourceTag(base, "vendor")}` : ""}. {#if isNominalAsOffered(circuit, units, editorLibrary()!)}For the final design, use Change cable to choose the exact one.{:else}It no longer matches the nominal cable offered now, so it may not be conservative. Use Change cable to choose the exact one, or the nominal one again.{/if}</p>
      {/if}
      {#each builtinCables.find((item) => isRaw(circuit.cable) && item.id === circuit.cable.libraryId)?.data_warnings ?? [] as item (item)}<p class="data-warning">{item}</p>{/each}
      {#each parallelSizeWarnings(circuit, units, (key) => rowOf(key) ?? undefined) as issue (issue.message)}<p class="data-warning" role="status"><strong>{issue.message}</strong></p>{/each}
      {#if picking?.circuitId === id}{@render cableForm()}{/if}
      {#if !single}<CableSectionView {circuit} {units} />{/if}
      <details>
        <summary>Cable values</summary>
        {#each cableValues(circuit) as item (item.key)}
          <div class="cable-value">
            <Field tip={CABLE_VALUE_HELP[item.key]!} label={item.label} value={item.value} disabled={locked} origin={!item.inLibrary ? "entered" : item.changed && item.value === "" ? "blank, the library has a value" : item.changed ? "entered, changed from the library" : item.listed || "library"} oncommit={setCable(id, item.key)} />
            {#if item.changed}<button type="button" disabled={locked} onclick={() => tell(edit({ command: "circuit.update", bankId, id, resetCable: [item.key] }))}>Reset to library ({item.libraryText})</button>{/if}
          </div>
        {/each}
      </details>
      <div class="grid">
        <Field label="Id" tip="circuitId" numeric={false} value={id} disabled={locked} oncommit={set(id, "id")} />
        {#if single && (!Array.isArray(circuit.placements) || oneSetEach(circuit))}
          <Field label="Sets per phase" tip="sets" value={shown(circuit.sets ?? 1)} disabled={locked} oncommit={set(id, "sets")} />
        {/if}
        {#if !hasShield || phaseCountOf(circuit) !== 3}
          <label data-tip="phases"><span class="tip">Phases</span>
            <select value={String(phaseCountOf(circuit))} disabled={locked} onchange={(event) => choose(event, (value) => setPhases(circuit, value), String(phaseCountOf(circuit)))}>
              {@render phaseChoices()}
            </select>
          </label>
        {/if}
        <label data-tip="circuitLoad"><span class="tip">Load</span>
          <select value={role} disabled={locked} onchange={(event) => choose(event, load(id, "role"), role)}>
            <option value="solve-for">Find the ampacity</option>
            <option value="fixed-current">Fixed current</option>
            <option value="fixed-temperature">Fixed temperature</option>
          </select>
        </label>
        <Field label="Feeder amps (all sets)" tip="requiredCurrent" value={shown(circuit.requiredA)} disabled={locked} oncommit={load(id, "requiredA")} />
        {#if role === "fixed-temperature"}
          <Field label="Conductor °C" tip="conductorTemperature" value={shown(circuit.temperatureC)} disabled={locked} oncommit={load(id, "temperatureC")} />
        {:else}
          <Field label="Current (A)" tip="current" value={shown(circuit.currentA)} disabled={locked} oncommit={load(id, "currentA")} hint={currentHint(circuit)} />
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
        {#if single}
          <label data-tip="arrangement"><span class="tip">Cable arrangement</span>
            <select value={shown(circuit.arrangement)} disabled={locked} onchange={(event) => choose(event, set(id, "arrangement"), shown(circuit.arrangement))}>
              <option value="">Not entered</option>
              <option value="equilateral">Triangle</option>
              <option value="cradled">Cradled</option>
              <option value="flat">Flat</option>
            </select>
          </label>
        {/if}
        {#if hasShield && (bonding === "single-point" || bonding === "cross-bonded")}
          <Field tip="runLength" label={`${bonding === "cross-bonded" ? "Section" : "Run"} length (${units === "us" ? "ft" : "m"})`} value={shownIn(circuit.runLength, units, "run")} disabled={locked} oncommit={set(id, "runLength")} />
        {/if}
      </div>

      {#if role !== "fixed-temperature"}
        <details>
          <summary>Fill in for a motor…</summary>
          <label data-tip="motorCurrent"><span class="tip">Motor full-load current (A)</span> <input bind:value={motorAmps[id]} inputmode="decimal" disabled={locked} /></label>
          <button type="button" disabled={locked} onclick={() => fillMotor(circuit)}>Fill in current and feeder amps</button>
          <p class="note">Feeder amps become 125% of it.</p>
        </details>
      {/if}

      {#if single && setCountOf(circuit) > 1}
        {@const sets = setCountOf(circuit)}
        {@const ticked = spreadTo[id] ?? spreadConduits(circuit, conduits.map((item) => ({ id: item.id, purpose: item.purpose })), circuits)}
        <div class="spread" role="group" aria-label={`Conduits for the sets of ${id}`}>
          <p>{#if oneSetEach(circuit)}<Term tip="spreadSets">Conduits of the {sets} sets</Term>{:else}{setsApart(circuit) ? `The ${sets} sets share conduits` : `All ${sets} sets are ${isSplit(circuit) ? "split between conduits" : `in ${conduit.id}`}`}. <Term tip="spreadSets">Give each set its own conduit?</Term>{/if}</p>
          <div class="ticks">
            {#each conduitIds as other (other)}
              <label class="check" data-tip="spreadSets"><input type="checkbox" checked={ticked.includes(other)} disabled={locked} onchange={(event) => (spreadTo[id] = tick(ticked, other, event.currentTarget.checked))} /> <span class="tip">{other}</span></label>
            {/each}
          </div>
          <button type="button" disabled={locked || ticked.length !== sets || (oneSetEach(circuit) && ticked.every((other) => circuitPlaces(circuit).some((place) => place.conduitId === other)))} onclick={() => { const reason = edit({ command: "circuit.spread", bankId, id, conduitIds: inOrder(ticked) }); tell(reason); if (!reason) delete spreadTo[id]; }}>One set per conduit</button>
          {#if ticked.length !== sets}<span class="note">Tick {sets} conduits. {ticked.length} {ticked.length === 1 ? "is" : "are"} ticked.</span>{/if}
        </div>
      {/if}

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
          <input type="checkbox" checked={neutral != null} disabled={locked || phaseCountOf(circuit) === 1} onchange={(event) => setNeutral(circuit, event.currentTarget.checked ? { currentCarrying: false } : null)} />
          <span class="tip">Neutral</span>
        </label>
        {#if neutral}
          {@const sizes = hasShield ? [] : neutralRows(circuit)}
          {#if sizes.length > 1 || isRaw(neutral.cable)}
            <label data-tip="neutralCable"><span class="tip">Neutral cable</span>
              <select value={isRaw(neutral.cable) ? shown(neutral.cable.libraryId) : ""} disabled={locked} onchange={(event) => setNeutralCable(circuit, neutral, event.currentTarget.value)}>
                <option value="">Same as the phases</option>
                {#if isRaw(neutral.cable) && !sizes.some((item) => isRaw(neutral.cable) && item.id === neutral.cable.libraryId)}<option value={shown(neutral.cable.libraryId)}>{shown(neutral.cable.libraryId) || "Entered cable"}</option>{/if}
                {#each sizes as item (item.id)}<option value={item.id}>{item.cond_size} {item.cond_material}</option>{/each}
              </select>
            </label>
          {/if}
          <label class="check" data-tip="neutralCarrying">
            <input type="checkbox" checked={neutral.currentCarrying === true} disabled={locked || phaseCountOf(circuit) === 1} onchange={(event) => setNeutral(circuit, { ...neutral, currentCarrying: event.currentTarget.checked })} />
            <span class="tip">Current-carrying</span>
          </label>
          {#if neutral.currentCarrying === true}{@render neutralLoad(circuit, neutral)}{/if}
        {/if}
      {:else if phaseCountOf(circuit) < coreCount(circuit)}
        <label class="check" data-tip="neutralInCable">
          <input type="checkbox" checked={neutral?.currentCarrying === true} disabled={locked || phaseCountOf(circuit) === 1} onchange={(event) => setNeutral(circuit, event.currentTarget.checked ? { currentCarrying: true, currentFraction: 1 } : null)} />
          <span class="tip">The neutral in the cable carries current</span>
        </label>
        {#if neutral?.currentCarrying === true}{@render neutralLoad(circuit, neutral)}{/if}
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
          {#each groundSizes as size (size)}<option value={size}>{size}</option>{/each}
        </select>
        <label class="check" data-tip="groundBare"><input type="checkbox" checked={groundBare[id] ?? true} disabled={locked} onchange={(event) => (groundBare[id] = event.currentTarget.checked)} /> <span class="tip">Bare</span></label>
        <button type="button" disabled={locked} onclick={() => addGround(circuit)}>Add ground</button>
      </p>

      {#if conduitIds.length > 1}
        {@const used = [...new Set(circuitPlaces(circuit).map((place) => place.conduitId))]}
        {@const free = conduits.filter((item) => !used.includes(item.id))}
        {@const chosen = copyTo[id]?.length ?? 0}
        <details>
          <summary>Copy to other conduits…</summary>
          <div class="ticks">
            {#each free as other (other.id)}
              <label class="check" data-tip="copyCircuit"><input type="checkbox" checked={copyTo[id]?.includes(other.id) ?? false} disabled={locked} onchange={(event) => (copyTo[id] = tick(copyTo[id] ?? [], other.id, event.currentTarget.checked))} /> <span class="tip">{other.id}{other.circuitIds.length ? ` (holds ${other.circuitIds.join(", ")})` : ""}</span></label>
            {/each}
          </div>
          <button type="button" disabled={locked} onclick={() => (copyTo[id] = conduits.filter((item) => item.circuitIds.length === 0 && !item.purpose).map((item) => item.id))}>Tick all empty conduits</button>
          <button type="button" disabled={locked || chosen === 0 || chosen % used.length !== 0} onclick={() => copyCircuit(id)}>Copy circuit {id}</button>
          {#if used.length > 1}<p class="note">Tick {used.length} conduits for each copy. {chosen} {chosen === 1 ? "is" : "are"} ticked.</p>{/if}
        </details>
      {/if}
      {#if single}<SplitTable {bankId} {circuit} {conduits} {locked} {edit} />{/if}
      <CommentBox label="Circuit comment" tip="circuitComment" value={shown(circuit.comment)} limit={COMMENT_LIMIT} disabled={locked} oncommit={set(id, "comment")} />
      <div class="ground">
        <label data-tip="moveCircuit"><span class="tip">Move to</span>
          <select value={isSplit(circuit) ? "" : conduit.id} disabled={locked || conduitIds.length < 2} onchange={(event) => moveTo(event, circuit)}>
            {#if isSplit(circuit)}<option value="" disabled>{new Set(circuitPlaces(circuit).map((place) => place.conduitId)).size} conduits</option>{/if}
            {#each conduitIds as other (other)}<option value={other}>{other}</option>{/each}
          </select>
        </label>
        <button type="button" disabled={locked} onclick={() => tell(edit({ command: "circuit.remove", bankId, id }))}>Remove circuit</button>
      </div>
    </section>
  {/each}
  {#if picking && picking.circuitId == null}{@render cableForm()}
  {:else}<button type="button" disabled={locked} onclick={() => openForm(null)}>Add a circuit</button>{/if}
{/if}

<style>
  .data-warning { margin: 0.3rem 0; padding: 0.3rem 0.5rem; background: #fff4d6; border-left: 3px solid #c99a1c; }
  .circuit { border-top: 1px solid #c9c0b2; padding: 0.7rem 0; }
  .badge { font-size: 0.75rem; font-weight: 600; padding: 0.1rem 0.4rem; border: 1px solid #1f5a7a; border-radius: 0.6rem; color: #1f5a7a; }
  .cable-value { margin: 0.4rem 0; }
  .form { border: 1px solid #a99f8f; border-radius: 0.4rem; padding: 0.7rem; margin: 0.6rem 0; background: #faf8f3; }
  .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(8rem, 1fr)); gap: 0.6rem; margin: 0.5rem 0; align-items: start; }
  .ticks { display: flex; flex-wrap: wrap; gap: 0.3rem 0.9rem; margin: 0.4rem 0; }
  .spread { margin: 0.5rem 0; padding: 0.5rem 0.6rem; background: #eef4f7; border-left: 3px solid #1f5a7a; }
  .spread p { margin: 0; }
  .ground { display: flex; flex-wrap: wrap; gap: 0.5rem; align-items: center; margin: 0.35rem 0; }
</style>
