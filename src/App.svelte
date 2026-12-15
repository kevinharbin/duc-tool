<!-- SPDX-License-Identifier: GPL-3.0-only -->
<script lang="ts">
  import { onMount } from "svelte";
  import { createSession, executeCommand, type CommandResponse } from "./commands/dispatch.ts";
  import type { Issue, NormalizedBank } from "./engine/types.ts";
  import type { ProvenanceEntry } from "./schema/document.ts";
  import { stripJsonComments, type ProjectHeader } from "./schema/parse.ts";
  import CablePicker from "./ui/CablePicker.svelte";
  import { blankProject, historyButtons, shortcutAction } from "./ui/history-controls.ts";
  import {
    conduitBoxes,
    formatLength,
    formatResultNumber,
    formatRho,
    highlightedIds,
    IEC_NOTICE,
    shellView,
    STEPS,
    type Selection,
    type StepId,
  } from "./ui/model.ts";

  const spec = "Core Specification v1.0.1";
  const license = "GPL-3.0-only";
  const session = createSession();

  interface BankSummary {
    id: string;
    name: string;
    method: string;
    solveMode: string;
    conduitCount: number;
    circuitCount: number;
  }

  let fileName = $state("");
  let loadError = $state("");
  let issues = $state<Issue[]>([]);
  let project = $state<ProjectHeader | null>(null);
  let banks = $state<BankSummary[]>([]);
  let selectedBankId = $state("");
  let bank = $state<NormalizedBank | null>(null);
  let run = $state<CommandResponse | null>(null);
  let provenance = $state<ProvenanceEntry[]>([]);
  let step = $state<StepId>("file");
  let picked = $state<Selection | null>(null);
  let running = $state(false);
  let undoSteps = $state(0);
  let redoSteps = $state(0);
  let controls = $derived(historyButtons({ running, undoSteps, redoSteps }));

  let bankIndex = $derived(Math.max(0, banks.findIndex((item) => item.id === selectedBankId)));
  let view = $derived(
    shellView({
      bank,
      report: run?.result ?? null,
      method: run?.method ?? bank?.method ?? null,
      provenance,
      bankIndex,
    }),
  );
  let highlight = $derived(bank ? highlightedIds(bank, picked) : { conduits: [], circuits: [] });
  let units = $derived(project?.units === "si" ? "si" : "us");

  function onFile(event: Event) {
    const input = event.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      openText(file.name, typeof reader.result === "string" ? reader.result : "");
      input.value = "";
    };
    reader.readAsText(file);
  }

  function openText(name: string, text: string) {
    let body: unknown;
    try {
      body = JSON.parse(stripJsonComments(text)) as unknown;
    } catch (err) {
      loadError = err instanceof Error ? err.message : String(err);
      return;
    }
    const opened = executeCommand(session, { command: "project.open", project: body });
    fileName = name;
    project = opened.project ?? null;
    provenance = opened.provenance ?? [];
    issues = [...opened.errors, ...opened.warnings];
    loadError = opened.ok ? "" : opened.errors.map((issue) => issue.message).join(" ");
    const listed = executeCommand(session, { command: "bank.list" });
    banks = listed.banks ?? [];
    step = "results";
    const first = banks[0];
    if (opened.ok && first) selectBank(first.id);
    else {
      selectedBankId = "";
      bank = null;
      run = null;
      picked = null;
    }
    syncHistory();
  }

  function syncHistory() {
    undoSteps = session.undo.length;
    redoSteps = session.redo.length;
  }

  function applyDocumentView() {
    const listed = executeCommand(session, { command: "bank.list" });
    banks = listed.banks ?? [];
    project = listed.project ?? session.parsed?.project ?? null;
    provenance = session.document?.provenance ?? [];
    syncHistory();
  }

  function selectBank(id: string) {
    selectedBankId = id;
    picked = null;
    const got = executeCommand(session, { command: "bank.get", bankId: id });
    bank = got.bank ?? null;
    runBank();
  }

  function runBank() {
    if (!selectedBankId || running) return;
    running = true;
    syncHistory();
    try {
      run = executeCommand(session, { command: "calc.run", bankId: selectedBankId });
    } finally {
      running = false;
      syncHistory();
    }
  }

  function undoEdit() {
    if (controls.undoDisabled) return;
    executeCommand(session, { command: "undo" });
    applyDocumentView();
    picked = null;
    const still = banks.some((item) => item.id === selectedBankId);
    if (!still) {
      selectedBankId = banks[0]?.id ?? "";
      bank = null;
      run = null;
    }
    if (selectedBankId) {
      const got = executeCommand(session, { command: "bank.get", bankId: selectedBankId });
      bank = got.bank ?? null;
    }
    run = null;
  }

  function redoEdit() {
    if (controls.redoDisabled) return;
    executeCommand(session, { command: "redo" });
    applyDocumentView();
    picked = null;
    if (selectedBankId) {
      const got = executeCommand(session, { command: "bank.get", bankId: selectedBankId });
      bank = got.bank ?? null;
    }
    run = null;
  }

  function newProject() {
    executeCommand(session, { command: "project.open", project: blankProject() });
    fileName = "";
    loadError = "";
    issues = [];
    project = session.parsed?.project ?? null;
    provenance = session.document?.provenance ?? [];
    banks = [];
    selectedBankId = "";
    bank = null;
    run = null;
    picked = null;
    step = "project";
    syncHistory();
  }

  function onKey(event: KeyboardEvent) {
    const action = shortcutAction({
      key: event.key,
      ctrlKey: event.ctrlKey,
      metaKey: event.metaKey,
      shiftKey: event.shiftKey,
      altKey: event.altKey,
      targetTag: event.target instanceof Element ? event.target.tagName : "",
    });
    if (!action || running) return;
    event.preventDefault();
    if (action === "undo") undoEdit();
    else redoEdit();
  }

  onMount(() => {
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  function downloadCopy() {
    const saved = executeCommand(session, { command: "project.save" });
    if (!saved.ok || saved.saved == null) return;
    const blob = new Blob([`${JSON.stringify(saved.saved, null, 2)}\n`], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = fileName || "project.dbank.json";
    link.click();
    URL.revokeObjectURL(url);
  }

  function chooseConduit(id: string) {
    picked = { kind: "conduit", id };
  }

  function chooseCircuit(id: string) {
    picked = { kind: "circuit", id };
  }

  function placeSheet(node: HTMLDivElement, ratio: number) {
    const apply = (value: number) => {
      node.style.aspectRatio = String(value);
    };
    apply(ratio);
    return { update: apply };
  }

  function placeConduit(
    node: HTMLButtonElement,
    box: { id: string; leftPct: number; topPct: number; widthPct: number; heightPct: number },
  ) {
    const apply = (next: typeof box) => {
      node.style.left = `${next.leftPct}%`;
      node.style.top = `${next.topPct}%`;
      node.style.width = `${next.widthPct}%`;
      node.style.height = `${next.heightPct}%`;
      node.dataset.conduit = next.id;
    };
    apply(box);
    return { update: apply };
  }

  function placeBore(node: HTMLSpanElement, borePct: number) {
    const apply = (value: number) => {
      node.style.width = `${value}%`;
      node.style.height = `${value}%`;
    };
    apply(borePct);
    return { update: apply };
  }

  function markPressed(node: HTMLButtonElement, on: boolean) {
    const apply = (value: boolean) => {
      node.setAttribute("aria-pressed", value ? "true" : "false");
    };
    apply(on);
    return { update: apply };
  }

  function markRow(node: HTMLTableRowElement, id: string) {
    const apply = (next: string) => {
      node.dataset.circuit = next;
    };
    apply(id);
    return { update: apply };
  }
</script>

<main>
  <header>
    <div>
      <p class="kicker">M3 Electrical and I&amp;C</p>
      <h1>DUC Tool</h1>
      <p class="expansion">Ductbank Underground Cable Tool</p>
    </div>
    <dl>
      <div><dt>Spec</dt><dd>{spec}</dd></div>
      <div><dt>Licence</dt><dd>{license}</dd></div>
      <div><dt>File</dt><dd>{fileName || "No file open"}</dd></div>
    </dl>
    <label class="open">
      Open .dbank.json
      <input type="file" accept=".json,application/json" onchange={onFile} />
    </label>
    <div class="history">
      <button type="button" onclick={newProject}>New</button>
      <button type="button" onclick={undoEdit} disabled={controls.undoDisabled}>Undo</button>
      <button type="button" onclick={redoEdit} disabled={controls.redoDisabled}>Redo</button>
    </div>
  </header>

  <p class="offline">
    Offline single-file shell. This page does not call the network.
    IEC-style, unverified. No calculation is run for IEC-style.
  </p>

  <div class="workspace">
    <section class="canvas" aria-label="Duct bank cross-section">
      <h2>Cross-section</h2>
      {#if view.drawing}
        <div class="sheet" use:placeSheet={view.drawing.width / view.drawing.height}>
          {#each conduitBoxes(view.drawing) as box (box.id)}
            <button
              type="button"
              class="conduit"
              class:selected={highlight.conduits.includes(box.id)}
              use:placeConduit={box}
              onclick={() => chooseConduit(box.id)}
            >
              <span class="bore" use:placeBore={box.borePct}></span>
              <span class="tag">{box.id}</span>
            </button>
          {/each}
        </div>
        <p class="note">The envelope and the outer edge of each conduit are to scale. That edge is the true outside diameter.</p>
      {:else}
        <p class="empty">Open a .dbank.json file to draw the bank.</p>
      {/if}
    </section>

    {#if view.exampleData}
      <p class="banner" role="status">EXAMPLE DATA. A value used for this bank has no cited source.</p>
    {/if}

    <aside class="side">
      <nav aria-label="Steps">
        {#each STEPS as item (item.id)}
          <button type="button" class:pressed={step === item.id} use:markPressed={step === item.id} onclick={() => (step = item.id)}>
            {item.label}
          </button>
        {/each}
      </nav>

      <div class="step">
        {#if step === "project"}
          <h2>Project</h2>
          {#if project}
            <dl>
              <div><dt>Name</dt><dd>{project.name}</dd></div>
              <div><dt>Number</dt><dd>{project.number || "—"}</dd></div>
              <div><dt>Engineer</dt><dd>{project.engineer || "—"}</dd></div>
              <div><dt>Units</dt><dd>{project.units}</dd></div>
              <div><dt>Code edition</dt><dd>{project.codeEdition}</dd></div>
            </dl>
          {:else}
            <p>No project open.</p>
          {/if}
        {:else if step === "geometry"}
          <h2>Geometry</h2>
          {#if bank?.envelope}
            <dl>
              <div><dt>Width</dt><dd>{formatLength(bank.envelope.widthM, units)}</dd></div>
              <div><dt>Height</dt><dd>{formatLength(bank.envelope.heightM, units)}</dd></div>
              <div><dt>Top depth</dt><dd>{formatLength(bank.envelope.topDepthM, units)}</dd></div>
            </dl>
          {:else}
            <p>This bank has no envelope.</p>
          {/if}
        {:else if step === "conduits"}
          <h2>Conduits and cables</h2>
          {#if bank}
            <ul class="plain">
              {#each bank.conduits as conduit (conduit.id)}
                <li>
                  <button type="button" class:pressed={highlight.conduits.includes(conduit.id)} use:markPressed={highlight.conduits.includes(conduit.id)} onclick={() => chooseConduit(conduit.id)}>
                    {conduit.id}
                  </button>
                  OD {formatLength(conduit.outerDiameterM, units)}, ID {formatLength(conduit.innerDiameterM, units)}
                </li>
              {/each}
            </ul>
          {/if}
          <CablePicker />
        {:else if step === "soil"}
          <h2>Soil / thermal</h2>
          {#if bank}
            <dl>
              <div>
                <dt>Ambient</dt>
                <dd>
                  {bank.ambientEarthC.toFixed(1)} °C
                  {#if view.unvalidatedPaths.some((path) => path.endsWith("ambientEarthC") || path.endsWith("ambientC"))}
                    <span class="flag">EXAMPLE DATA</span>
                  {/if}
                </dd>
              </div>
              <div>
                <dt>Earth ρ</dt>
                <dd>
                  {formatRho(bank.earthRhoKmPerW)}
                  {#if view.unvalidatedPaths.some((path) => path.endsWith("earthRho") || path.endsWith("earthRhoKmPerW"))}
                    <span class="flag">EXAMPLE DATA</span>
                  {/if}
                </dd>
              </div>
              <div>
                <dt>Concrete ρ</dt>
                <dd>
                  {formatRho(bank.concreteRhoKmPerW)}
                  {#if view.unvalidatedPaths.some((path) => path.endsWith("concreteRho") || path.endsWith("concreteRhoKmPerW"))}
                    <span class="flag">EXAMPLE DATA</span>
                  {/if}
                </dd>
              </div>
            </dl>
          {:else}
            <p>No bank open.</p>
          {/if}
        {:else if step === "run"}
          <h2>Run</h2>
          <p>{view.methodLabel || "No bank open"}{view.solveMode ? `, solve mode ${view.solveMode}` : ""}</p>
          {#if selectedBankId && !running}
            <button type="button" onclick={runBank}>Run</button>
          {:else}
            <button type="button" disabled>Run</button>
          {/if}
        {:else if step === "results"}
          <h2>Results</h2>
          <p>The table under the drawing lists one row per circuit. The caption states the method and the solve mode.</p>
        {:else}
          <h2>Save / open</h2>
          <p>Open uses the file input above. Download copy writes the current project document.</p>
          {#if project}
            <button type="button" onclick={downloadCopy}>Download copy</button>
          {:else}
            <button type="button" disabled>Download copy</button>
          {/if}
        {/if}
      </div>

      <section aria-label="Banks">
        <h2>Banks</h2>
        {#if banks.length === 0}
          <p>No banks.</p>
        {:else}
          <ul class="plain">
            {#each banks as item (item.id)}
              <li>
                <button type="button" class:pressed={item.id === selectedBankId} use:markPressed={item.id === selectedBankId} onclick={() => selectBank(item.id)}>
                  {item.name}
                </button>
                <span class="meta">{item.method}, mode {item.solveMode}, {item.conduitCount} conduits, {item.circuitCount} circuits</span>
              </li>
            {/each}
          </ul>
        {/if}
      </section>
    </aside>

    <section class="results" aria-label="Results">
      <h2>Results</h2>
      {#if loadError}
        <p class="notice">{loadError}</p>
      {/if}
      {#if view.iec}
        <p class="notice">{IEC_NOTICE}</p>
      {:else if view.rows}
        <div class="table-wrap">
          <table>
            <caption>
              {view.methodLabel}, solve mode {view.solveMode}
              {#if view.exampleData}<span class="flag">EXAMPLE DATA</span>{/if}
            </caption>
            <thead>
              <tr>
                <th>Circuit</th>
                <th>Conduit</th>
                <th>Ampacity (A)</th>
                <th>Conductor temperature (°C)</th>
                <th>Emergency ampacity (A)</th>
                <th>Emergency temperature (°C)</th>
              </tr>
            </thead>
            <tbody>
              {#each view.rows as row (row.circuitId)}
                <tr class:selected={highlight.circuits.includes(row.circuitId)} use:markRow={row.circuitId}>
                  <td>
                    <button type="button" class:pressed={highlight.circuits.includes(row.circuitId)} use:markPressed={highlight.circuits.includes(row.circuitId)} onclick={() => chooseCircuit(row.circuitId)}>
                      {row.circuitId}
                    </button>
                  </td>
                  <td>{row.conduitIds.join(", ") || "—"}</td>
                  <td>{formatResultNumber(row.ampacityA)}</td>
                  <td>{formatResultNumber(row.temperatureC)}</td>
                  <td>{formatResultNumber(row.emergencyAmpacityA)}</td>
                  <td>{formatResultNumber(row.emergencyTemperatureC)}</td>
                </tr>
              {/each}
            </tbody>
          </table>
        </div>
        {#if view.exampleFlags.length > 0}
          <ul>
            {#each view.exampleFlags as flag (`${flag.where}:${flag.quantity}:${flag.reason}`)}
              <li><span class="flag">EXAMPLE DATA</span> {flag.where} {flag.quantity}. {flag.reason}</li>
            {/each}
          </ul>
        {/if}
      {:else}
        <p class="empty">Results appear here after a bank is opened.</p>
      {/if}
      {#if !view.iec && run && run.errors.length > 0}
        <ul>
          {#each run.errors as issue (`${issue.code}:${issue.message}`)}
            <li>{issue.message}</li>
          {/each}
        </ul>
      {/if}
      {#if issues.length > 0 && !bank}
        <ul>
          {#each issues as issue (`${issue.path ?? ""}:${issue.message}`)}
            <li>{issue.message}</li>
          {/each}
        </ul>
      {/if}
    </section>
  </div>
</main>

<style>
  :global(*),
  :global(*::before),
  :global(*::after) {
    box-sizing: border-box;
  }
  :global(body) {
    margin: 0;
    background: #f4f1ea;
    color: #1c1915;
    font: 16px/1.45 "Segoe UI", sans-serif;
  }
  main {
    max-width: 72rem;
    margin: 0 auto;
    padding: 1.25rem 1rem 3rem;
  }
  header {
    display: flex;
    flex-wrap: wrap;
    gap: 1rem 2rem;
    align-items: end;
    justify-content: space-between;
  }
  .kicker {
    letter-spacing: 0.08em;
    text-transform: uppercase;
    font-size: 0.75rem;
    margin: 0 0 0.35rem;
  }
  h1 {
    font-size: 2rem;
    line-height: 1;
    margin: 0;
  }
  h2 {
    font-size: 1.05rem;
    margin: 0 0 0.5rem;
  }
  .expansion {
    margin: 0.35rem 0 0;
  }
  dl {
    display: grid;
    gap: 0.35rem;
    margin: 0;
  }
  dl div {
    display: grid;
    grid-template-columns: 7.5rem 1fr;
    gap: 0.5rem;
  }
  dt {
    font-weight: 650;
  }
  dd {
    margin: 0;
  }
  .offline {
    margin: 1rem 0;
  }
  .open {
    display: grid;
    gap: 0.25rem;
    font-weight: 650;
  }
  .history {
    display: flex;
    flex-wrap: wrap;
    gap: 0.4rem;
  }
  .workspace {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 20rem;
    grid-template-areas:
      "banner banner"
      "canvas side"
      "results side";
    gap: 1rem;
    align-items: start;
  }
  .canvas,
  .side,
  .results,
  .banner {
    min-width: 0;
    max-width: 100%;
  }
  .canvas { grid-area: canvas; }
  .side { grid-area: side; }
  .results { grid-area: results; }
  .banner { grid-area: banner; }
  .sheet {
    position: relative;
    width: 100%;
    background: #e7e1d6;
    border: 1px solid #1c1915;
    border-radius: 0.4rem;
  }
  .conduit {
    position: absolute;
    box-sizing: border-box;
    border-radius: 50%;
    border: 1.5px solid #1c1915;
    background: #f7f4ee;
    padding: 0;
    display: grid;
    place-items: center;
  }
  .conduit.selected {
    border-color: #8a3b12;
    border-width: 3px;
    z-index: 1;
  }
  .bore {
    position: absolute;
    left: 50%;
    top: 50%;
    transform: translate(-50%, -50%);
    box-sizing: border-box;
    border-radius: 50%;
    border: 1px solid #8a8175;
    background: #fff;
    pointer-events: none;
  }
  .tag {
    position: relative;
    z-index: 1;
    font-size: 0.8rem;
  }
  nav {
    display: flex;
    flex-direction: column;
    gap: 0.35rem;
  }
  .step,
  .side section,
  .canvas,
  .results {
    background: transparent;
  }
  button {
    font: inherit;
    color: inherit;
    background: #fff;
    border: 1px solid #c9c0b2;
    border-radius: 0.35rem;
    padding: 0.3rem 0.55rem;
  }
  button.pressed {
    background: #1c1915;
    color: #f4f1ea;
    border-color: #1c1915;
  }
  button:disabled {
    opacity: 0.55;
  }
  .plain {
    list-style: none;
    margin: 0 0 0.8rem;
    padding: 0;
  }
  .plain li {
    margin: 0.35rem 0;
  }
  .meta,
  .note,
  .empty {
    color: #3f3a34;
  }
  .banner,
  .notice {
    margin: 0;
    padding: 0.6rem 0.75rem;
    background: #fff4d6;
    border: 1px solid #e0c36a;
    border-radius: 0.35rem;
    font-weight: 650;
  }
  .flag {
    display: inline-block;
    margin-left: 0.35rem;
    font-size: 0.75rem;
    letter-spacing: 0.04em;
    font-weight: 700;
  }
  .table-wrap {
    overflow-x: auto;
    max-width: 100%;
  }
  table {
    width: max-content;
    min-width: 100%;
    border-collapse: collapse;
    background: #fff;
  }
  caption {
    text-align: left;
    font-weight: 650;
    padding: 0.4rem 0;
  }
  th,
  td {
    border-bottom: 1px solid #e4ddd2;
    text-align: left;
    padding: 0.4rem 0.5rem;
    white-space: nowrap;
  }
  tr.selected {
    background: #f3e2d4;
  }
  input[type="file"] {
    font: inherit;
    max-width: 100%;
  }
  @media (max-width: 900px) {
    .workspace {
      display: flex;
      flex-direction: column;
    }
    .canvas { order: 1; }
    .banner { order: 2; }
    .side { order: 3; }
    .results { order: 4; }
    .canvas,
    .side,
    .results,
    .banner {
      width: 100%;
    }
  }
</style>
