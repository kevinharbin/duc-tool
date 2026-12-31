<!-- SPDX-License-Identifier: GPL-3.0-only -->
<script lang="ts">
  import { onMount, tick } from "svelte";
  import { createSession, executeCommand, joinReports, packCalcRun, type BankSummary, type CommandRequest, type CommandResponse, type ReportBank } from "./commands/dispatch.ts";
  import { bondedShieldCables, rawBankSize } from "./commands/size.ts";
  import { DEFAULT_MAX_ITERATIONS, DEFAULT_TIME_CAP_MS, largeModel, largeModelMessage } from "./engine/limits.ts";
  import type { SolveProgress } from "./engine/solve.ts";
  import type { Issue, NormalizedBank } from "./engine/types.ts";
  import type { ProvenanceEntry } from "./schema/document.ts";
  import { stripJsonComments, type ProjectHeader } from "./schema/parse.ts";
  import { written } from "./commands/editor.ts";
  import { allConduitTypes } from "./library/project-library.ts";
  import { bankChecks } from "./engine/bank-checks.ts";
  import { findConduitType } from "./library/conduits.ts";
  import { bankLayout, conduitSize, isRaw, rawBanks, rawList, type LayoutCable, type Raw } from "./schema/layout.ts";
  import { groupFlags } from "./results/example-data.ts";
  import { isSplit, movedCable, placesText, setCountOf, setsApart, splitIssues } from "./schema/split.ts";
  import { FIRST_BANK, firstBankEnvelope, spacerIssues, spacerSetup } from "./library/array-layout.ts";
  import { M_PER_IN } from "./engine/units.ts";
  import ArrayPanel from "./ui/ArrayPanel.svelte";
  import BankDrawing from "./ui/BankDrawing.svelte";
  import { pickerCables } from "./library/vendor-csv.ts";
  import CableLibrary from "./ui/CableLibrary.svelte";
  import BankMenu from "./ui/BankMenu.svelte";
  import BankTables from "./ui/BankTables.svelte";
  import CircuitPanel from "./ui/CircuitPanel.svelte";
  import ConduitPanel from "./ui/ConduitPanel.svelte";
  import { Autosaver, holdOpen, indexedDbAutosave, openElsewhere, projectKey, type AutosaveProject, type AutosaveVersion } from "./ui/autosave.ts";
  import AutosavePanel from "./ui/AutosavePanel.svelte";
  import DrawingExport from "./ui/DrawingExport.svelte";
  import { groupMessages } from "./results/group-messages.ts";
  import { issueText } from "./ui/issue-text.ts";
  import CommandPalette from "./ui/CommandPalette.svelte";
  import Fold from "./ui/Fold.svelte";
  import FileMenu from "./ui/FileMenu.svelte";
  import type { PageCommand } from "./ui/page-commands.ts";
  import DrawingItemsPanel from "./ui/DrawingItemsPanel.svelte";
  import GeometryPanel from "./ui/GeometryPanel.svelte";
  import LibraryPanel from "./ui/LibraryPanel.svelte";
  import ReinforcedPanel from "./ui/ReinforcedPanel.svelte";
  import MethodPanel from "./ui/MethodPanel.svelte";
  import About from "./ui/About.svelte";
  import Term from "./ui/Term.svelte";
  import Tooltips from "./ui/Tooltips.svelte";
  import { ABOUT } from "./library/help.ts";
  import { changedIds, reviewList, type Target } from "./commands/review.ts";
  import AiChanges from "./ui/AiChanges.svelte";
  import { overrideLines, overrideOf, valuesFor } from "./standards/values.ts";
  import type { LibraryChange } from "./commands/data-snapshot.ts";
  import { checkSaved } from "./commands/results-cache.ts";
  import DataPanel from "./ui/DataPanel.svelte";
  import { printReport } from "./ui/print-report.ts";
  import DrawingsDialog from "./ui/DrawingsDialog.svelte";
  import ReportsDialog from "./ui/ReportsDialog.svelte";
  import ResultDetails from "./ui/ResultDetails.svelte";
  import AllBanks from "./ui/AllBanks.svelte";
  import ResultsStep from "./ui/ResultsStep.svelte";
  import { ductLabel, ductText, heatColor, heatScale, methodCaption, OVER_MARK, summarize } from "./results/summary.ts";
  import RunPanel from "./ui/RunPanel.svelte";
  import SoilPanel from "./ui/SoilPanel.svelte";
  import { runEstimate } from "./ui/estimate.ts";
  import { debounceLatest, LIVE_DEBOUNCE_MS } from "./ui/live.ts";
  import { bankFingerprint, displayRun, markStale, reconcileHeld, type HeldRun, type RunTicket } from "./ui/run-state.ts";
  import { readNumber } from "./schema/parse.ts";
  import SetsNeeded from "./ui/SetsNeeded.svelte";
  import { canSizeSets } from "./results/size-sets.ts";
  import { solveApart, solveInWorker, type WorkerSolveHandle, type WorkerSolveOutcome } from "./ui/solver-client.ts";
  import { ductChecks, type DuctCheck } from "./library/duct-checks.ts";
  import ProjectPanel from "./ui/ProjectPanel.svelte";
  import { originIn, shown } from "./ui/edit-types.ts";
  import { browserHost, canPickToOpen, canSaveInPlace, DEFAULT_FILE_NAME, indexedDbRecents, openFile, openRecent, saveFile, saveFileAs, svgToPng, type FileHandle, type RecentFile, type SaveOutcome } from "./ui/files.ts";
  import { keepNewLayout, readNewLayout } from "./ui/layout-choice.ts";
  import { createStepNotes, historyButtons, shortcutAction } from "./ui/history-controls.ts";
  import {
    circuitRows,
    type CircuitResultRow,
    formatResultNumber,
    highlightedIds,
    IEC_NOTICE,
    shellView,
    STEPS,
    type Selection,
    type StepId,
  } from "./ui/model.ts";

  const session = createSession();


  let fileName = $state("");
  let loadError = $state("");
  let issues = $state<Issue[]>([]);
  let project = $state<ProjectHeader | null>(null);
  let banks = $state<BankSummary[]>([]);
  let selectedBankId = $state("");
  let bank = $state<NormalizedBank | null>(null);
  let heldByBank = $state.raw<Record<string, HeldRun>>({});
  let activeTicket = $state.raw<RunTicket | null>(null);
  let provenance = $state<ProvenanceEntry[]>([]);
  let step = $state<StepId>("file");
  let picked = $state<Selection | null>(null);
  let running = $state(false);
  let progress = $state<SolveProgress | null>(null);
  let maxIterations = $state(DEFAULT_MAX_ITERATIONS);
  let timeCapS = $state(DEFAULT_TIME_CAP_MS / 1000);
  let raiseCapOnce = $state(false);
  let readOnlyReason = $state<"schema" | "over-cap" | null>(null);
  let undoSteps = $state(0);
  let redoSteps = $state(0);
  /** The project document as it stands. Each edit replaces the object. */
  let raw = $state.raw<unknown>(null);
  let readOnly = $state(false);
  let savedText = $state<string | null>(null);
  /** What Revert goes back to: the text last opened or saved. */
  let source = $state.raw<{ name: string; text: string } | null>(null);
  let handle = $state.raw<FileHandle | null>(null);
  let recent = $state.raw<RecentFile[]>([]);
  let status = $state("");
  /** Fields that cannot be read or are missing, each named by its path. */
  let fileErrors = $state.raw<Issue[]>([]);
  let placing = $state.raw<Raw | null>(null);
  let fileInput = $state<HTMLInputElement | null>(null);
  let newBank = $state({ name: "", width: "", height: "", topDepth: "" });
  let bankProblem = $state("");
  /** A bank needs only a name. With any size typed in, all three are needed. */
  let startSize = $derived.by(() => {
    if ([newBank.width, newBank.height, newBank.topDepth].some((text) => text.trim())) return null;
    const { widthIn, heightIn, topDepthIn } = firstBankEnvelope();
    const size = (inches: number) => written(inches * M_PER_IN, units);
    return { width: size(widthIn), height: size(heightIn), topDepth: size(topDepthIn) };
  });
  /** Place of the selected bank in the list, kept while its id changes. */
  let selectedAt = 0;
  /** The open bank action: a name to type, or a delete to confirm. */
  let bankAction = $state<{ kind: "rename" | "copy" | "delete"; name: string; problem: string } | null>(null);
  const host = browserHost();
  const recents = indexedDbRecents();
  const autosaves = indexedDbAutosave();
  let autosaveProblem = $state<string | null>(null);
  const autosaver = new Autosaver(autosaves, (problem) => (autosaveProblem = problem));
  /** The autosave panel: closed, offering unsaved work at launch, or opened from the menu. */
  let recovery = $state.raw<{ launch: boolean; projects: AutosaveProject[] } | null>(null);
  let release = () => undefined as void;

  let unsaved = $derived(raw != null && !readOnly && JSON.stringify(raw) !== savedText);
  /** A save sent as a download. The browser does not say whether it was kept or canceled, so the user does. */
  let sent = $state.raw<{ name: string; at: string; text: string } | null>(null);
  let asking = $derived(sent != null && raw != null && sent.at === JSON.stringify(raw));
  let found = $derived(rawBanks(raw).find((item) => item.id === selectedBankId) ?? null);
  let review = $derived(readOnly ? [] : reviewList(raw));
  let changed = $derived(changedIds(review, found?.id ?? ""));
  let origin = $derived(originIn(provenance, found?.path ?? ""));
  let drawVariant = $state<"basic" | "reinforced">("basic");
  let showHeat = $state(true);
  let hideRebar = $state(false);
  /** Positions as entered. The panels and tables edit these. */
  let layout = $derived(found ? bankLayout(raw, found.id) : null);
  /** What the drawing shows. The Reinforced view shifts the conduits into its larger envelope. */
  let drawn = $derived(found && drawVariant === "reinforced" && isRaw(found.bank.reinforced) && found.bank.reinforced.enabled === true ? bankLayout(raw, found.id, "reinforced") : layout);
  let geometry = $derived(found ? bankChecks(raw, found.id) : { errors: [], warnings: [] });
  let blockedIds = $derived(layout ? layout.conduits.map((item) => item.id).filter((id) => geometry.errors.some((issue) => issue.path === id || issue.message.includes(` ${id} `))) : []);
  let standards = $derived(valuesFor(raw));
  let override = $derived(overrideOf(raw).override);
  /** Built-in rows that changed since the file was saved, until they are updated or kept. */
  let rowChanges = $state.raw<LibraryChange[]>([]);
  /** What the check of the saved results found on open. */
  let resultIssues = $state.raw<Issue[]>([]);
  let checkingSaved = $state(false);
  let stopChecking = () => undefined as void;
  let checks = $derived(layout && found?.bank.installation !== "direct-buried-cable" ? ductChecks(layout, standards) : []);
  let onSpacer = $derived(found != null && spacerSetup(raw, found.bank) != null);
  let spacerNotes = $derived(found ? spacerIssues(raw, found.bank) : []);
  let conduitTypes = $derived(allConduitTypes(raw));
  let locked = $derived(readOnly);
  let modelSize = $derived(found ? rawBankSize(found.bank) : { conduits: 0, cables: 0 });
  let large = $derived(largeModel(modelSize));
  let estimate = $derived(
    found
      ? runEstimate({
          ...modelSize,
          solveMode: found.bank.solveMode === "A" || found.bank.solveMode === "B" || found.bank.solveMode === "C" || found.bank.solveMode === "D" ? String(found.bank.solveMode) : "B",
          emergency: rawList(found.bank.circuits).some((circuit) => isRaw(circuit.cable) && circuit.cable.tempEmergC != null),
          bondedShields: bondedShieldCables(found.bank),
          reinforced: isRaw(found.bank.reinforced) && found.bank.reinforced.enabled === true,
          timeCapMs: timeCapS * 1000,
        })
      : null,
  );
  let selectedConduitId = $derived(picked?.kind === "conduit" ? picked.id : null);
  let placingM = $derived.by(() => {
    if (!placing) return null;
    const type = findConduitType(shown(placing.typeId), conduitTypes);
    if (type) return type.odIn * 0.0254;
    return conduitSize(placing, units)?.outerDiameterM ?? null;
  });
  let controls = $derived(historyButtons({ running, undoSteps, redoSteps }));

  let bankIndex = $derived(Math.max(0, banks.findIndex((item) => item.id === selectedBankId)));
  let shownRun = $derived(displayRun({
    bankId: selectedBankId,
    held: selectedBankId ? heldByBank[selectedBankId] ?? null : null,
    runnable: Boolean(selectedBankId) && !readOnly,
    fingerprint: selectedBankId ? bankFingerprint(raw, selectedBankId) : "",
  }));
  let view = $derived(
    shellView({
      bank,
      report: shownRun.showNumbers ? shownRun.response?.result ?? null : shownRun.response?.result?.method === "iec-style" ? shownRun.response.result : null,
      reinforced: shownRun.showNumbers ? shownRun.response?.reinforcedResult ?? null : null,
      method: shownRun.response?.method ?? bank?.method ?? null,
      provenance,
      bankIndex,
    }),
  );
  let summary = $derived(shownRun.response?.result ? summarize(shownRun.response.result, shownRun.response.reinforcedResult, view.unvalidatedPaths.length > 0) : null);
  /** The variant on the drawing. Its results are never the other one's. */
  let overlayVariant = $derived(summary?.variants.find((item) => item.variant === (drawn?.variant === "reinforced" ? "reinforced" : "basic")) ?? null);
  /** Warnings that are not shown beside the drawing already. */
  let runWarnings = $derived(groupMessages((shownRun.response?.warnings ?? []).filter((issue) => issue.code !== "AIR_GAP_RANGE" && issue.code !== "CONDUIT_FILL" && issue.code !== "CONDUIT_JAM" && !geometry.warnings.some((shownIssue) => shownIssue.message === issue.message) && !spacerNotes.some((note) => note.message === issue.message)).map((issue) => issue.message)));
  /** Notes that ask for nothing but care, so they do not stand among the warnings. */
  let runNotes = $derived(groupMessages((shownRun.response?.warnings ?? []).filter((issue) => issue.code === "AIR_GAP_RANGE").map((issue) => issue.message)));
  let overlay = $derived.by(() => {
    const variant = overlayVariant;
    if (step !== "results" || !variant?.normal || (variant.heatMap && !showHeat)) return null;
    const scale = variant.heatMap ? heatScale(variant.normal, bank?.ambientEarthC ?? 20) : null;
    const ducts = Object.fromEntries(variant.normal.conduits.map((duct) => [duct.conduitId, {
      label: ductLabel(duct, variant.heatMap),
      text: ductText(duct),
      fill: scale && duct.temperatureC != null ? heatColor(duct.temperatureC, scale) : null,
      over: duct.overLimit,
    }]));
    return { heat: variant.heatMap, scale, ducts };
  });
  /** A circuit with parallel sets gets a column with its whole current. */
  let parallel = $derived(found != null && rawList(found.bank.circuits).some((item) => setCountOf(item) > 1));
  let highlight = $derived.by(() => {
    if (bank) return highlightedIds(bank, picked);
    // A bank that cannot be solved yet still shows what is selected.
    if (!picked || !layout) return { conduits: [], circuits: [] };
    const ids = picked.ids?.length ? picked.ids : [picked.id];
    return picked.kind === "conduit"
      ? { conduits: ids, circuits: [...new Set(ids.flatMap((id) => layout.conduits.find((item) => item.id === id)?.circuitIds ?? []))] }
      : { conduits: layout.conduits.filter((item) => ids.some((id) => item.circuitIds.includes(id))).map((item) => item.id), circuits: ids };
  });
  let units = $derived<"us" | "si">(project?.units === "si" ? "si" : "us");

  function onFile(event: Event) {
    const input = event.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (openText(file.name, typeof reader.result === "string" ? reader.result : "", null)) void remember(file.name, null);
      input.value = "";
    };
    reader.onerror = () => (loadError = `${file.name} could not be read.`);
    reader.readAsText(file);
  }

  $effect(() => {
    // Every edit, undo and redo replaces `raw`. Reading a file does too, but then nothing is unsaved.
    if (raw != null && unsaved) autosaver.changed(() => (unsaved ? { text: projectText() ?? "", projectName: project?.name ?? "" } : null));
  });

  function projectText(): string | null {
    const saved = executeCommand(session, { command: "project.save" });
    return saved.ok && saved.saved != null ? `${JSON.stringify(saved.saved, null, 2)}\n` : null;
  }

  function beginAutosave(key: string, savedAs: string | null) {
    release();
    release = holdOpen(key);
    autosaver.begin({ key, fileName, savedText: savedAs, handle });
  }

  async function showAutosaves(launch: boolean) {
    if (!launch) await autosaver.flush();
    try {
      const [all, elsewhere] = await Promise.all([autosaves.projects(), openElsewhere()]);
      const list = all.filter((item) => !elsewhere.has(item.key) || (!launch && item.key === autosaver.key)).sort((a, b) => b.at.localeCompare(a.at));
      const projects = launch ? list.filter((item) => item.unsaved) : list;
      recovery = launch && projects.length === 0 ? null : { launch, projects };
    } catch (err) {
      // A browser that blocks its database has nothing to offer.
      if (!launch) status = `Autosave is not available in this browser. ${err instanceof Error ? err.message : String(err)}`;
    }
  }

  function restoreAutosave(from: AutosaveProject, version: AutosaveVersion): boolean {
    if (!mayLeave()) return false;
    if (!openText(from.fileName, version.text, from.handle ?? null, from)) return false;
    recovery = null;
    status = `Restored the version of ${new Date(version.at).toLocaleString()}. ${from.fileName ? "It is not in the file until you save." : "It has never been saved to a file."}`;
    return true;
  }

  async function discardAutosave(from: AutosaveProject) {
    if (!window.confirm(`Delete every autosaved version of ${from.fileName || from.projectName || "this project"}? This cannot be undone.${from.fileName ? " The project file is not touched." : ""}`)) return;
    try {
      await autosaves.remove(from.key);
    } catch (err) {
      status = `The autosave was not deleted. ${err instanceof Error ? err.message : String(err)}`;
      return;
    }
    const left = recovery?.projects.filter((item) => item.key !== from.key) ?? [];
    recovery = recovery && (left.length > 0 || !recovery.launch) ? { ...recovery, projects: left } : null;
  }

  /** Loads the text of a project file. False when it is not JSON, and then the open project stays. */
  function openText(name: string, text: string, from: FileHandle | null, restored: AutosaveProject | null = null): boolean {
    let body: unknown;
    try {
      body = JSON.parse(stripJsonComments(text)) as unknown;
    } catch (err) {
      loadError = `${name} was not opened. ${err instanceof Error ? err.message : String(err)}`;
      return false;
    }
    const opened = executeCommand(session, { command: "project.open", project: body });
    fileName = name;
    handle = from;
    source = restored ? (restored.savedText == null ? null : { name, text: restored.savedText }) : { name, text };
    readOnly = opened.readOnly ?? false;
    readOnlyReason = opened.readOnlyReason ?? null;
    loadError = "";
    status = "";
    placing = null;
    applyDocumentView();
    // A file brought up to a newer schema differs from the one on disk, so it counts as unsaved.
    savedText = opened.warnings.some((issue) => issue.code === "SCHEMA_MIGRATED") || restored ? null : JSON.stringify(raw);
    issues = [...opened.errors, ...opened.warnings];
    step = "results";
    selectedBankId = "";
    bank = null;
    heldByBank = {};
    activeTicket = null;
    stopSolve();
    picked = null;
    if (banks[0]) selectBank(banks[0].id);
    beginAutosave(restored?.key ?? projectKey(name, project?.name ?? ""), source?.text ?? null);
    listRowChanges();
    void checkSavedResults();
    return true;
  }

  async function remember(name: string, from: FileHandle | null) {
    await recents.put({ name, at: new Date().toISOString(), ...(from ? { handle: from } : {}) });
    recent = await recents.list();
  }

  /** True when it is fine to leave the open project. */
  function mayLeave(): boolean {
    if (!unsaved) return true;
    if (!window.confirm("This project has unsaved changes. Continue and lose them?")) return false;
    // The last version stays under Restore autosave, but it is not offered again at launch.
    void autosaver.flush().then(() => undefined);
    void autosaver.settled();
    return true;
  }

  async function openAny() {
    if (!mayLeave()) return;
    if (!canPickToOpen(host)) {
      fileInput?.click();
      return;
    }
    const got = await openFile(host);
    if ("canceled" in got) return;
    if ("message" in got) loadError = got.message;
    else if (openText(got.name, got.text, got.handle)) await remember(got.name, got.handle);
  }

  async function openFromRecent(entry: RecentFile) {
    if (!mayLeave()) return;
    const got = await openRecent(entry);
    if ("message" in got) loadError = got.message;
    else if (openText(got.name, got.text, got.handle)) await remember(got.name, got.handle);
  }

  async function save(asNew: boolean) {
    if (!project) return;
    // A file from a newer version is only ever copied, never written over.
    if (readOnly && !asNew) return;
    // Ctrl+S inside an entry box: take the entry first.
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    const text = projectText();
    if (text == null) return;
    const at = JSON.stringify(raw);
    const suggested = fileName || (project.name && project.name !== "Untitled" ? project.name : DEFAULT_FILE_NAME);
    const outcome: SaveOutcome = asNew ? await saveFileAs(host, suggested, text) : await saveFile(host, handle, suggested, text);
    if (outcome.status === "canceled") return;
    if (outcome.status === "failed") {
      status = outcome.message;
      return;
    }
    if (outcome.status === "downloaded") {
      sent = { name: outcome.name, at, text };
      status = `${outcome.name} was sent to the browser as a download. The browser does not say whether it was saved, so confirm it at the top of the page.`;
      return;
    }
    handle = outcome.handle;
    await settle(outcome.name, at, text, outcome.handle);
  }

  async function settle(name: string, at: string, text: string, kept: FileHandle | null) {
    sent = null;
    fileName = name;
    savedText = at;
    source = { name, text };
    void autosaver.settled({ fileName: name, savedText: text, handle });
    status = `Saved ${name}.`;
    await remember(name, kept);
  }

  function answerSent(saved: boolean) {
    const given = sent;
    sent = null;
    if (!given) return;
    if (saved) void settle(given.name, given.at, given.text, null);
    else status = `${given.name} was not saved.`;
  }

  function revert() {
    if (!source || !window.confirm(`Go back to ${source.name} as last opened or saved? The changes since then are lost.`)) return;
    void autosaver.settled();
    openText(source.name, source.text, handle);
  }

  function warnOnClose(event: BeforeUnloadEvent) {
    if (unsaved) event.preventDefault();
  }

  /** The same rules the command uses, asked before the drop. */
  function cableProblem(cable: LayoutCable, conduitId: string): string | null {
    const circuit = rawList(found?.bank.circuits).find((item) => item.id === cable.circuitId);
    if (!circuit || !cable.ref) return "This cable cannot be moved on its own.";
    const moved = movedCable(circuit, cable.ref, conduitId);
    return typeof moved === "string" ? moved : splitIssues(moved, rawList(found?.bank.conduits))[0]?.message ?? null;
  }

  function circuitOf(id: string) {
    return rawList(found?.bank.circuits).find((item) => item.id === id) ?? null;
  }

  /** Every change to the bank goes through here, so it is one command and one undo step. */
  function edit(request: CommandRequest): string | null {
    const done = executeCommand(session, { author: "User (UI)", ...request });
    if (!done.ok && done.errors.length > 0 && !done.changes?.length) return done.errors.map((issue) => issue.message).join(" ");
    applyDocumentView();
    refreshBank();
    if (bankCanRun()) scheduleLive();
    else suppressUnrunnable();
    return null;
  }

  const stepNotes = createStepNotes();

  /** An edit on the drawing, with what the note line says about it. Undo brings back what the line said before. */
  function editWithNote(request: CommandRequest, note = "") {
    const before = status;
    const step = session.undo.at(-1);
    status = edit(request) ?? note;
    const made = session.undo.at(-1);
    if (made && made !== step) stepNotes.keep(made, { before, after: status });
  }

  /** Dry-run used by the tables to collect per-cell errors before a batch. */
  function tryEdit(request: CommandRequest): string | null {
    const done = executeCommand(session, { author: "User (UI)", dryRun: true, ...request });
    if (!done.ok && done.errors.length > 0) return done.errors.map((issue) => issue.message).join(" ");
    return null;
  }

  function commitTable(commands: CommandRequest[], summary: string): string | null {
    return edit({ command: "batch", commands, summary });
  }

  /** Keep the last good results and mark them stale until the next solve finishes. */
  function refreshBank() {
    stopAll();
    if (!banks.some((item) => item.id === selectedBankId)) {
      // A rename changes the id in place, and a deleted bank hands over to its neighbor.
      selectedBankId = banks[Math.min(selectedAt, banks.length - 1)]?.id ?? "";
      picked = null;
    }
    selectedAt = Math.max(0, banks.findIndex((item) => item.id === selectedBankId));
    bank = selectedBankId ? executeCommand(session, { command: "bank.get", bankId: selectedBankId }).bank ?? null : null;
    const held = selectedBankId ? heldByBank[selectedBankId] ?? null : null;
    if (held) heldByBank = { ...heldByBank, [selectedBankId]: markStale(held, selectedBankId)! };
    if (picked?.kind === "conduit" && !layout?.conduits.some((item) => item.id === picked!.id)) picked = null;
  }

  function bankCanRun(): boolean {
    if (!selectedBankId || readOnly) return false;
    const ready = executeCommand(session, { command: "calc.run", bankId: selectedBankId, dryRun: true });
    return ready.ok;
  }

  function stopSolve() {
    stopAll();
    scheduleLive.cancel();
    activeSolve?.cancel();
    activeSolve = null;
    running = false;
    progress = null;
  }

  function suppressUnrunnable() {
    stopSolve();
    runSerial += 1;
    activeTicket = selectedBankId ? { bankId: selectedBankId, runId: runSerial, revisionId: session.revisionId } : null;
    if (!selectedBankId) {
      return;
    }
    const ready = executeCommand(session, { command: "calc.run", bankId: selectedBankId, dryRun: true });
    heldByBank = {
      ...heldByBank,
      [selectedBankId]: { ticket: activeTicket!, response: ready, stale: false, fingerprint: bankFingerprint(raw, selectedBankId) },
    };
  }

  function createBank(event: Event) {
    event.preventDefault();
    const { name, ...typed } = newBank;
    bankProblem = edit({ command: "bank.create", name, envelope: startSize ?? typed }) ?? "";
    if (bankProblem) return;
    selectBank(name.trim());
    newBank = { name: "", width: "", height: "", topDepth: "" };
    picked = null;
    step = "conduits";
  }

  function openBankAction(kind: "rename" | "copy" | "delete") {
    bankAction = { kind, name: kind === "copy" ? `${found?.name ?? ""} copy` : found?.name ?? "", problem: "" };
  }

  function applyBankAction(event: Event) {
    event.preventDefault();
    if (!bankAction || !found) return;
    const { kind, name } = bankAction;
    const problem = edit({ command: `bank.${kind}`, bankId: found.id, ...(kind === "delete" ? {} : { name }) });
    if (problem) {
      bankAction.problem = problem;
      return;
    }
    bankAction = null;
    if (kind === "copy") selectBank(name.trim());
  }

  function moveConduit(id: string, xM: number, yM: number) {
    if (!layout) return;
    const held = onSpacer;
    editWithNote({ command: "conduit.update", bankId: layout.id, id, toCustom: true, conduit: { x: written(xM - (drawn?.shiftXM ?? 0), units), y: written(yM - (drawn?.shiftYM ?? 0), units) } },
      held ? `${id} moved off its spacer, so this bank now has custom spacing. Undo puts it back.` : "");
  }

  function applySize(check: DuctCheck) {
    if (!layout || !check.suggestedSize) return;
    editWithNote({ command: "conduit.update", bankId: layout.id, id: check.conduitId, conduit: { typeId: check.suggestedSize.typeId } });
  }

  function exportDxf(layers: string[]) {
    if (!found) return;
    const done = executeCommand(session, { command: "drawing.export", bankId: found.id, format: "dxf", layers });
    if (done.dxf) host.download(done.dxf.fileName, new Blob([done.dxf.text], { type: "application/dxf" }));
    status = [...(done.dxf ? [`Downloaded ${done.dxf.fileName}.`] : []), ...done.errors.map((issue) => issue.message), ...done.warnings.map((issue) => issue.message)].join(" ");
  }

  async function exportDrawing(format: "svg" | "png") {
    if (!layout) return;
    const done = executeCommand(session, { command: "drawing.export", bankId: layout.id, format: "svg" });
    if (!done.drawing) {
      status = done.errors.map((issue) => issue.message).join(" ");
      return;
    }
    const { svg, fileName: svgName, widthIn, heightIn } = done.drawing;
    const name = format === "svg" ? svgName : svgName.replace(/\.svg$/, ".png");
    try {
      host.download(name, format === "svg" ? new Blob([svg], { type: "image/svg+xml" }) : await svgToPng(svg, widthIn, heightIn));
      status = [`Downloaded ${name}.`, ...done.warnings.map((issue) => issue.message)].join(" ");
    } catch (err) {
      status = `${name} was not made. ${err instanceof Error ? err.message : String(err)}`;
    }
  }

  async function exportReport(allPositions: boolean) {
    if (!found) return;
    const bankId = found.id;
    status = "Preparing the report…";
    // The temperatures at the entered loads are worked out now, so the message is painted first.
    await new Promise((resolve) => setTimeout(resolve, 30));
    const done = executeCommand(session, { command: "report.export", bankId, allPositions });
    status = done.report ? "The report is in the print window. Choose Save as PDF there." : done.errors.map((issue) => issue.message).join(" ");
    if (done.report) printReport(done.report);
  }

  function exportTables(format: "xlsx" | "csv") {
    if (!found) return;
    const done = executeCommand(session, { command: "report.export", bankId: found.id, format });
    if (!done.tables) {
      status = done.errors.map((issue) => issue.message).join(" ");
      return;
    }
    const { fileName: name, text, base64 } = done.tables;
    // The mark at the start makes Excel read the CSV as UTF-8.
    const file = base64 != null
      ? new Blob([Uint8Array.from(atob(base64), (char) => char.charCodeAt(0))], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" })
      : new Blob(["\uFEFF", text ?? ""], { type: "text/csv" });
    host.download(name, file);
    status = [`Downloaded ${name}.`, ...done.warnings.map((issue) => issue.message)].join(" ");
  }

  let drawingsOpen = $state(false);

  /** The export of all banks, while it asks or works. */
  let reports = $state.raw<{ allPositions: boolean; banks: ReportBank[]; busy: string } | null>(null);
  let reportSolve: { cancel: () => void } | null = null;

  function checkReports(): ReportBank[] {
    return executeCommand(session, { command: "report.export", scope: "project", dryRun: true }).reportBanks ?? [];
  }

  function exportReports(allPositions: boolean) {
    const list = checkReports();
    if (list.length === 0) return;
    reports = { allPositions, banks: list, busy: "" };
    if (list.every((item) => !item.problem)) void printReports();
  }

  /** Shows what is being done, and gives the page time to paint it. False once the user has canceled. */
  async function reportStep(job: { live: boolean }, busy: string): Promise<boolean> {
    if (!job.live || !reports) return false;
    reports = { ...reports, busy };
    await new Promise((resolve) => setTimeout(resolve, 30));
    return job.live;
  }

  /** The job that the Cancel button of the dialog ends. */
  let reportJob = { live: false };

  /** Solves one bank for a job. Null when the job was canceled meanwhile. */
  async function solveFor(job: { live: boolean }, bankId: string, name: string): Promise<boolean> {
    const ready = executeCommand(session, { command: "calc.run", bankId, dryRun: true });
    if (!ready.ok || !ready.bank) return true;
    const solve = solveApart(ready.bank, ready.reinforcedBank, { maxIterations, timeCapMs: timeCapS * 1000 });
    reportSolve = solve;
    const outcome = await solve.promise;
    if (!job.live) return false;
    reportSolve = null;
    if (outcome.status === "done") keepRun({ bankId, runId: ++runSerial, revisionId: session.revisionId }, ready, outcome);
    else if (outcome.status === "error") status = `The solve of bank ${name} failed. ${outcome.message}`;
    return true;
  }

  let allBusy = $state("");
  let allJob = { live: false };

  function stopAll() {
    if (!allJob.live) return;
    allJob.live = false;
    reportSolve?.cancel();
    reportSolve = null;
    allBusy = "";
  }

  /** Runs every bank that is ready, one after the other. An edit or a change of bank stops it. */
  async function runAll() {
    stopSolve();
    const job = (allJob = { live: true });
    status = "";
    const list = banks.map((item) => ({ ...item, ready: executeCommand(session, { command: "calc.run", bankId: item.id, dryRun: true }).ok }));
    const waiting = list.filter((item) => item.ready);
    for (const [i, { id, name }] of waiting.entries()) {
      allBusy = `Running bank ${name}, ${i + 1} of ${waiting.length}…`;
      if (!await solveFor(job, id, name)) return;
    }
    allJob.live = false;
    allBusy = "";
    syncHistory();
    const over = waiting.flatMap(({ id, name }) => {
      const count = heldByBank[id]?.response.result?.normal?.circuits.filter((item) => item.overLimit).length ?? 0;
      return count ? [`${name} (${count} ${count === 1 ? "circuit" : "circuits"})`] : [];
    });
    const left = list.filter((item) => !item.ready).map((item) => item.name);
    status = [
      `Ran ${waiting.length} of ${list.length} banks.${status ? ` ${status}` : ""}`,
      over.length ? `Over a temperature limit: ${over.join(", ")}.` : "",
      left.length ? `Not run, because values are missing or wrong: ${left.join(", ")}.` : "",
    ].filter(Boolean).join(" ");
  }

  function closeReports() {
    reportJob.live = false;
    reportSolve?.cancel();
    reportSolve = null;
    reports = null;
    // The run of the open bank gave way to these runs.
    if (shownRun.stale && bankCanRun()) scheduleLive();
  }

  async function runForReports() {
    if (!reports) return;
    const job = (reportJob = { live: true });
    // Each run counts as a revision, which a run that is still going would not survive.
    stopSolve();
    const waiting = reports.banks.filter((item) => item.canRun);
    for (const [i, { bankId, name }] of waiting.entries()) {
      if (!await reportStep(job, `Running bank ${name}, ${i + 1} of ${waiting.length}…`)) return;
      if (!await solveFor(job, bankId, name)) return;
    }
    syncHistory();
    reports = { ...reports, banks: checkReports(), busy: "" };
    if (reports.banks.every((item) => !item.problem)) await printReports();
  }

  /** Prints the banks that are ready. The others were named, and the user chose to go on without them. */
  async function printReports() {
    if (!reports) return;
    const job = (reportJob = { live: true });
    const { allPositions, banks: list } = reports;
    const ready = list.filter((item) => !item.problem);
    const pages: string[] = [];
    for (const [i, { bankId, name }] of ready.entries()) {
      if (!await reportStep(job, `Preparing the report of bank ${name}, ${i + 1} of ${ready.length}…`)) return;
      const done = executeCommand(session, { command: "report.export", bankId, allPositions });
      if (!done.report) {
        closeReports();
        status = `No report was exported. ${done.errors[0]?.message ?? ""}`;
        return;
      }
      pages.push(done.report.html);
    }
    closeReports();
    const leftOut = list.filter((item) => item.problem).map((item) => item.name);
    status = `${pages.length === 1 ? "1 report is" : `${pages.length} reports are`} in the print window. Choose Save as PDF there.${leftOut.length > 0 ? ` Left out: ${leftOut.join(", ")}.` : ""}`;
    // The page without the dialog and with this message comes first, because printing holds it.
    await new Promise((resolve) => setTimeout(resolve, 30));
    printReport(joinReports(session, pages));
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
    raw = session.document?.raw ?? null;
    fileErrors = session.parsed?.errors ?? [];
    heldByBank = reconcileHeld(heldByBank, raw);
    syncHistory();
  }

  function selectBank(id: string) {
    stopSolve();
    runSerial += 1;
    selectedBankId = id;
    selectedAt = banks.findIndex((item) => item.id === id);
    bankAction = null;
    picked = null;
    const got = executeCommand(session, { command: "bank.get", bankId: id });
    bank = got.bank ?? null;
    if (!bankCanRun()) suppressUnrunnable();
    else void runBank();
  }

  let activeSolve: WorkerSolveHandle | null = null;
  let runSerial = 0;

  const scheduleLive = debounceLatest(LIVE_DEBOUNCE_MS, () => {
    if (!selectedBankId || readOnly) return;
    void runBank({ live: true });
  });

  /** Files a finished run under its bank. */
  function keepRun(ticket: RunTicket, ready: CommandResponse, outcome: Extract<WorkerSolveOutcome, { status: "done" }>) {
    const parsed = session.parsed?.warnings ?? [];
    const geometryWarnings = ready.warnings.filter((issue) => issue.code !== "DRY_RUN" && !parsed.some((item) => item.code === issue.code && item.message === issue.message));
    const response = packCalcRun(session, outcome.result, geometryWarnings, ready.conduitChecks, outcome.reinforcedResult, ticket.bankId);
    heldByBank = { ...heldByBank, [ticket.bankId]: { ticket, response, stale: false, fingerprint: bankFingerprint(raw, ticket.bankId) } };
  }

  async function runBank(opts: { live?: boolean; timeCapMs?: number } = {}) {
    stopAll();
    if (!selectedBankId) return;
    if (readOnly || !bankCanRun()) {
      suppressUnrunnable();
      return;
    }
    if (!opts.live && estimate?.needsConfirm && !window.confirm(`This run is estimated at ${estimate.label}. Continue?`)) return;
    if (!opts.live && estimate?.overCap && !raiseCapOnce) {
      status = `The estimate is over the ${timeCapS} s time cap. Raise the cap for this run, or raise the cap in the Run step.`;
      return;
    }
    const bankId = selectedBankId;
    const ready = executeCommand(session, { command: "calc.run", bankId, dryRun: true });
    if (!ready.ok) {
      suppressUnrunnable();
      return;
    }
    const solvedBank = ready.bank ?? executeCommand(session, { command: "bank.get", bankId }).bank;
    if (!solvedBank) {
      suppressUnrunnable();
      return;
    }
    const ticket: RunTicket = { bankId, runId: ++runSerial, revisionId: session.revisionId };
    activeTicket = ticket;
    running = true;
    progress = null;
    syncHistory();
    const timeCapMs = opts.timeCapMs ?? (raiseCapOnce && estimate ? Math.max(timeCapS * 1000, Math.ceil(estimate.ms * 1.5)) : timeCapS * 1000);
    raiseCapOnce = false;
    activeSolve?.cancel();
    const handle = solveInWorker(solvedBank, {
      bankId,
      revisionId: ticket.revisionId,
      reinforced: ready.reinforcedBank,
      maxIterations,
      timeCapMs,
      onProgress: (next) => {
        if (activeTicket && activeTicket.runId === ticket.runId && activeTicket.bankId === ticket.bankId) progress = next;
      },
    });
    activeSolve = handle;
    try {
      const outcome = await handle.promise;
      if (!activeTicket || activeTicket.runId !== ticket.runId || activeTicket.bankId !== ticket.bankId || selectedBankId !== ticket.bankId) return;
      if (session.revisionId !== ticket.revisionId) return;
      if (outcome.status === "canceled") {
        const held = heldByBank[ticket.bankId] ?? null;
        if (held) heldByBank = { ...heldByBank, [ticket.bankId]: { ...held, stale: true } };
        status = held?.response.result ? "The run was canceled. The last good results stay on screen, marked stale." : "The run was canceled.";
        return;
      }
      if (outcome.status === "error") {
        const held = heldByBank[ticket.bankId] ?? null;
        if (held) heldByBank = { ...heldByBank, [ticket.bankId]: { ...held, stale: true } };
        status = `The solve failed. ${outcome.message}`;
        return;
      }
      keepRun(ticket, ready, outcome);
    } finally {
      if (activeTicket?.runId === ticket.runId) {
        running = false;
        progress = null;
        activeSolve = null;
        syncHistory();
      }
    }
  }

  function cancelRun() {
    activeSolve?.cancel();
  }

  function raiseCapForRun() {
    raiseCapOnce = true;
    void runBank({ timeCapMs: estimate ? Math.max(timeCapS * 1000, Math.ceil(estimate.ms * 1.5)) : timeCapS * 1000 });
  }

  function undoEdit() {
    if (controls.undoDisabled) return;
    stopSolve();
    const step = session.undo.at(-1);
    executeCommand(session, { command: "undo" });
    status = stepNotes.undo(step, session.redo.at(-1), status);
    applyDocumentView();
    refreshBank();
    if (bankCanRun()) scheduleLive();
    else suppressUnrunnable();
  }

  function redoEdit() {
    if (controls.redoDisabled) return;
    stopSolve();
    const step = session.redo.at(-1);
    executeCommand(session, { command: "redo" });
    status = stepNotes.redo(step, session.undo.at(-1), status);
    applyDocumentView();
    refreshBank();
    if (bankCanRun()) scheduleLive();
    else suppressUnrunnable();
  }

  /** Solves the banks with saved results again, in a worker of its own, and lists what differs. Core spec section 8. */
  async function checkSavedResults() {
    stopChecking();
    const root = raw;
    const first = executeCommand(session, { command: "results.check", dryRun: true });
    resultIssues = first.warnings;
    // Taken now, so an edit during the check does not reach it.
    const jobs = (first.savedResults ?? []).map((bankId) => ({ bankId, ready: executeCommand(session, { command: "calc.run", bankId, dryRun: true }) }));
    let stopped = false;
    let cancel = () => undefined as void;
    stopChecking = () => {
      stopped = true;
      checkingSaved = false;
      cancel();
    };
    checkingSaved = jobs.length > 0;
    for (const { bankId, ready } of jobs) {
      const solve = ready.ok && ready.bank ? solveApart(ready.bank, ready.reinforcedBank) : null;
      cancel = () => solve?.cancel();
      const outcome = await solve?.promise;
      if (stopped) return;
      const done = outcome?.status === "done" ? outcome : null;
      resultIssues = [...resultIssues, ...checkSaved(root, bankId, done?.result ?? null, done?.reinforcedResult)];
    }
    checkingSaved = false;
  }

  /** The open project is gone, or its inputs are no longer the ones the saved results belong to. */
  function dropSavedCheck() {
    stopChecking();
    resultIssues = [];
  }

  function listRowChanges() {
    rowChanges = readOnly ? [] : executeCommand(session, { command: "library.changes" }).libraryChanges ?? [];
  }

  function updateRows(ids?: string[]) {
    status = edit({ command: "library.update", ids }) ?? "";
    if (!status) dropSavedCheck();
    listRowChanges();
  }

  function newProject() {
    if (!mayLeave()) return;
    rowChanges = [];
    dropSavedCheck();
    executeCommand(session, { command: "project.create" });
    fileName = "";
    handle = null;
    source = null;
    readOnly = false;
    readOnlyReason = null;
    loadError = "";
    status = "";
    issues = [];
    placing = null;
    selectedBankId = "";
    bank = null;
    heldByBank = {};
    newBank = { name: "", width: "", height: "", topDepth: "" };
    bankProblem = "";
    stopSolve();
    picked = null;
    applyDocumentView();
    savedText = JSON.stringify(raw);
    beginAutosave(projectKey("", ""), null);
    step = "project";
  }

  let paletteOpen = $state(false);
  let sidePanel = $state<HTMLElement | null>(null);
  /** The new layout is on trial. The classic one stays the default. */
  let newLayout = $state(readNewLayout());
  let bankMenuOpen = $state(false);

  function switchLayout() {
    newLayout = !newLayout;
    keepNewLayout(newLayout);
  }

  async function focusNewBank() {
    bankMenuOpen = true;
    await tick();
    document.querySelector<HTMLInputElement>(".new-bank input")?.focus();
  }

  /** The File menu, in its order. The palette shows these too. */
  let fileCommands = $derived.by((): PageCommand[] => {
    const inPlace = canSaveInPlace(host);
    const noBank = found == null;
    const noBanks = banks.length === 0;
    const item = (id: string, label: string, run: () => void, disabled = false, keys?: string): PageCommand => ({ id, group: "File", label, run, disabled, keys });
    return [
      item("new", "New", newProject),
      item("open", "Open…", openAny),
      item("save", inPlace ? "Save" : "Save (download)", () => void save(false), !project || readOnly, "Ctrl+S"),
      item("save-as", inPlace ? "Save As…" : "Download copy", () => void save(true), !project),
      item("revert", "Revert", revert, source == null || !unsaved),
      item("autosaves", "Restore autosave…", () => void showAutosaves(false)),
      item("report", "Export report (this bank)…", () => exportReport(false), noBank || readOnly),
      item("reports", "Export reports (all banks, one PDF)…", () => exportReports(false), noBanks || readOnly),
      item("dxf", "Export drawing (this bank, DXF)", () => exportDxf([]), noBank),
      item("drawings", "Export drawings (all banks, DXF)…", () => (drawingsOpen = true), noBanks),
      item("xlsx", "Export tables (this bank, Excel)", () => exportTables("xlsx"), noBank || readOnly),
      item("csv", "Export tables (this bank, CSV)", () => exportTables("csv"), noBank || readOnly),
    ];
  });

  let commands = $derived.by((): PageCommand[] => {
    const noDrawing = !layout || (!layout.envelope && layout.conduits.length === 0);
    return [
      { id: "undo", group: "Edit", label: "Undo", keys: "Ctrl+Z", disabled: controls.undoDisabled, run: undoEdit },
      { id: "redo", group: "Edit", label: "Redo", keys: "Ctrl+Y", disabled: controls.redoDisabled, run: redoEdit },
      running
        ? { id: "run", group: "Run", label: "Cancel the run", run: cancelRun }
        : { id: "run", group: "Run", label: "Run this bank", disabled: !selectedBankId || locked, run: () => void runBank() },
      ...STEPS.map((item): PageCommand => ({ id: `step-${item.id}`, group: "Go to", label: item.label, run: () => void goToStep(item.id) })),
      ...banks.filter((item) => item.id !== selectedBankId).map((item): PageCommand => ({ id: `bank-${item.id}`, group: "Bank", label: `Open ${item.name}`, run: () => selectBank(item.id) })),
      { id: "add-bank", group: "Bank", label: "Add a bank", disabled: !project || readOnly, run: () => void focusNewBank() },
      { id: "layout", group: "Go to", label: newLayout ? "Use the classic layout" : "Try the new layout", run: switchLayout },
      ...fileCommands,
      { id: "svg", group: "File", label: "Export drawing (this bank, SVG)", disabled: noDrawing, run: () => void exportDrawing("svg") },
      { id: "png", group: "File", label: "Export drawing (this bank, PNG)", disabled: noDrawing, run: () => void exportDrawing("png") },
      { id: "cables-csv", group: "File", label: "Export project cable types (CSV)", disabled: pickerCables(raw, true).length === 0, run: exportCables },
      ...recent.flatMap((entry, i): PageCommand[] => (entry.handle ? [{ id: `recent-${i}`, group: "File", label: `Open recent: ${entry.name}`, run: () => void openFromRecent(entry) }] : [])),
    ];
  });

  /** Opens a step and puts the keyboard at its start. */
  async function goToStep(id: (typeof STEPS)[number]["id"]) {
    step = id;
    await tick();
    const panel = sidePanel?.querySelector<HTMLElement>(".step");
    panel?.focus({ preventScroll: true });
    panel?.scrollIntoView({ block: "nearest" });
  }

  /** The mark at the start makes Excel read it as UTF-8. */
  const downloadCsv = (name: string, text: string) => host.download(name, new Blob(["\uFEFF", text], { type: "text/csv" }));

  function exportCables() {
    const done = executeCommand(session, { command: "cable.export", template: false, units });
    if (done.csv) downloadCsv(done.csv.fileName, done.csv.text);
    else status = done.errors.map((issue) => issue.message).join(" ");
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
    if (!action) return;
    event.preventDefault();
    // An open dialog comes first. The page behind it does not change.
    if (document.querySelector("dialog[open]")) return;
    if (action === "save") void save(false);
    else if (action === "commands") paletteOpen = true;
    else if (action === "undo") undoEdit();
    else redoEdit();
  }

  onMount(() => {
    window.addEventListener("keydown", onKey);
    window.addEventListener("beforeunload", warnOnClose);
    void recents.list().then((list) => (recent = list));
    void showAutosaves(true);
    // Closing the page does not wait for the 2 s.
    const hide = () => void autosaver.flush();
    const hidden = () => document.visibilityState === "hidden" && hide();
    window.addEventListener("pagehide", hide);
    document.addEventListener("visibilitychange", hidden);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("beforeunload", warnOnClose);
    };
  });

  function chooseConduit(id: string, extend = false) {
    if (extend && picked?.kind === "conduit") {
      // From the conduit chosen first to this one, in table order.
      const order = layout?.conduits.map((item) => item.id) ?? [];
      const held = picked.ids ?? [picked.id];
      const from = order.indexOf(picked.id === held[0] ? held[held.length - 1]! : held[0]!);
      const to = order.indexOf(id);
      picked = { kind: "conduit", id, ids: order.slice(Math.min(from, to), Math.max(from, to) + 1) };
      return;
    }
    picked = { kind: "conduit", id };
  }

  function chooseCircuit(id: string) {
    picked = { kind: "circuit", id };
  }

  /** Goes to where a changed value is entered. */
  function editChange(target: Target) {
    if (target.bank && target.bank !== selectedBankId) selectBank(target.bank);
    if (!target.kind) {
      step = target.bank ? "geometry" : "project";
      return;
    }
    step = "conduits";
    const home = layout?.conduits.find((item) => (target.kind === "conduits" ? item.id === target.id : item.circuitIds.includes(target.id!)));
    picked = home ? { kind: "conduit", id: home.id } : null;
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

  function difference(value: number | null, basic: number | null | undefined): string {
    return value != null && basic != null ? formatResultNumber(value - basic) : "—";
  }
</script>

{#snippet ratingHeads()}
  {#if view.solveMode === "C"}
    <th><Term tip="enteredLoad">Load (A)</Term></th>
    {#if parallel}<th><Term tip="totalCurrent">All sets (A)</Term></th>{/if}
    <th><Term tip="resultTemperature">Temperature at load (°C)</Term></th>
    <th><Term tip="emergencyLimitCheck">Emergency limit (°C)</Term></th>
  {:else}
    <th><Term tip="ampacity">{view.solveMode === "A" ? "Uniform ampacity (A)" : "Ampacity (A)"}</Term></th>
    {#if parallel}<th><Term tip="totalCurrent">All sets (A)</Term></th>{/if}
    <th><Term tip="resultTemperature">Conductor temperature (°C)</Term></th>
    <th><Term tip="emergencyAmpacity">{view.solveMode === "A" ? "Uniform emergency ampacity (A)" : "Emergency ampacity (A)"}</Term></th>
    <th><Term tip="emergencyTemperature">Emergency temperature (°C)</Term></th>
  {/if}
{/snippet}

{#snippet ratingCells(row: CircuitResultRow)}
  {@const circuit = circuitOf(row.circuitId)}
  <td>{formatResultNumber(row.ampacityA)}{#if row.loadEntered && row.ampacityA != null && view.solveMode !== "C"}{" "}(entered load){/if}</td>
  {#if parallel}<td>{row.ampacityA == null || !circuit ? "—" : `${formatResultNumber(row.ampacityA * setCountOf(circuit))}${setCountOf(circuit) > 1 ? ` (${setCountOf(circuit)} sets)` : ""}`}</td>{/if}
  <td class:over={row.overLimitC != null}>{formatResultNumber(row.temperatureC)}{#if row.overLimitC != null}{" "}over its {formatResultNumber(row.overLimitC)} limit{/if}</td>
  {#if view.solveMode === "C"}
    <td class:over={row.emergencyOverLimitC != null}>{!row.hasEmergency ? "n/a" : row.emergencyLimitC == null ? "—" : `${formatResultNumber(row.emergencyLimitC)}, ${row.emergencyOverLimitC != null ? "over" : "within"}`}</td>
  {:else}
    <td>{row.hasEmergency ? formatResultNumber(row.emergencyAmpacityA) : "n/a"}</td>
    <td class:over={row.emergencyOverLimitC != null}>{row.hasEmergency ? formatResultNumber(row.emergencyTemperatureC) : "n/a"}{#if row.emergencyOverLimitC != null}{" "}over its {formatResultNumber(row.emergencyOverLimitC)} limit{/if}</td>
  {/if}
{/snippet}

{#snippet stepButtons()}
  <nav aria-label="Steps">
    {#each STEPS as item (item.id)}
      <button type="button" class:pressed={step === item.id} use:markPressed={step === item.id} onclick={() => (step = item.id)}>
        {item.label}
      </button>
    {/each}
  </nav>
{/snippet}

{#snippet bankList()}
  <section aria-label="Banks">
    <h2>Banks</h2>
    {#if banks.length === 0}
      <p>{project ? "No banks yet." : "No project open."}</p>
    {:else}
      <ul class="plain">
        {#each banks as item (item.id)}
          <li>
            <button type="button" class:pressed={item.id === selectedBankId} use:markPressed={item.id === selectedBankId} onclick={() => selectBank(item.id)}>
              {item.name}
            </button>
            <span class="meta">{item.method === "iec-style" ? "IEC-style, unverified" : "Neher-McGrath"}, mode {item.solveMode}, {item.conduitCount} {item.conduitCount === 1 ? "conduit" : "conduits"}, {item.circuitCount} {item.circuitCount === 1 ? "circuit" : "circuits"}</span>
            {#if review.some((entry) => entry.changes?.some((change) => change.target.bank === item.id && change.state !== "reverted" && change.state !== "gone"))}<span class="ai">AI change</span>{/if}
          </li>
        {/each}
      </ul>
    {/if}
    {#if found && layout && !readOnly}
      <p class="bank-actions">
        <button type="button" onclick={() => openBankAction("rename")}>Rename</button>
        <button type="button" onclick={() => openBankAction("copy")}>Copy</button>
        <button type="button" onclick={() => openBankAction("delete")}>Delete</button>
      </p>
      {#if bankAction}
        <form class="bank-form" onsubmit={applyBankAction}>
          {#if bankAction.kind === "delete"}
            {@const conduitIds = rawList(found.bank.conduits).map((item) => shown(item.id))}
            {@const circuitIds = rawList(found.bank.circuits).map((item) => shown(item.id))}
            <p>Delete {found.name}? This also removes {conduitIds.length ? `conduits ${conduitIds.join(", ")}` : "no conduits"} and {circuitIds.length ? `circuits ${circuitIds.join(", ")}` : "no circuits"}. Undo brings it back.</p>
          {:else}
            <label data-tip="bankName"><span class="tip">{bankAction.kind === "copy" ? `Name for the copy of ${found.name}` : `New name for ${found.name}`}</span> <input bind:value={bankAction.name} /></label>
          {/if}
          <button type="submit">{bankAction.kind === "copy" ? "Make copy" : bankAction.kind === "rename" ? "Save name" : "Delete bank"}</button>
          <button type="button" onclick={() => (bankAction = null)}>Cancel</button>
          {#if bankAction.problem}<p class="problem" role="alert">{bankAction.problem}</p>{/if}
        </form>
      {/if}
    {/if}
    {#if project && !readOnly}
      <form class="new-bank" onsubmit={createBank}>
        <h3>Add a bank</h3>
        <label data-tip="bankName"><span class="tip">Name</span> <input bind:value={newBank.name} /></label>
        <label data-tip="envelopeWidth"><span class="tip">Width ({units === "us" ? "in" : "mm"})</span> <input bind:value={newBank.width} inputmode="decimal" placeholder={startSize?.width} /></label>
        <label data-tip="envelopeHeight"><span class="tip">Height</span> <input bind:value={newBank.height} inputmode="decimal" placeholder={startSize?.height} /></label>
        <label data-tip="topDepth"><span class="tip">Top depth</span> <input bind:value={newBank.topDepth} inputmode="decimal" placeholder={startSize?.topDepth} /></label>
        {#if startSize}<p class="note">Leave the sizes blank to start with room for {FIRST_BANK.rows} × {FIRST_BANK.columns} conduits of {FIRST_BANK.tradeSize} in, {FIRST_BANK.separationIn} in apart. You can change them in the Geometry step.</p>{/if}
        <button type="submit">Add bank</button>
        {#if bankProblem}<p class="problem" role="alert">{bankProblem}</p>{/if}
      </form>
    {/if}
  </section>
{/snippet}

{#snippet circuitPanel()}
  {#if layout && found}
    <CircuitPanel
      bankId={found.id}
      circuits={rawList(found.bank.circuits)}
      {layout}
      {standards}
      conduits={layout.conduits}
      conduit={layout.conduits.find((item) => item.id === selectedConduitId) ?? null}
      report={shownRun.showNumbers ? shownRun.response?.result ?? null : null}
      {units}
      {locked}
      changed={changed.circuits}
      {edit}
      {session}
      {raw}
    />
  {/if}
{/snippet}

<Tooltips />
<main class:new-layout={newLayout}>
  <button type="button" class="skip" onclick={() => void goToStep(step)}>Skip to the steps</button>
  <header>
    <div>
      <h1>DUC Tool</h1>
      <p class="expansion">Ductbank Underground Cable Tool</p>
    </div>
    <dl>
      <div><dt>Spec</dt><dd>{ABOUT.specVersion}</dd></div>
      <div><dt>License</dt><dd>{ABOUT.license}</dd></div>
      <div><dt>File</dt><dd>{fileName || (project ? "Not saved yet" : "No file open")}{#if asking}<span class="unsaved" role="status">Did it save?</span> <span class="answers"><button type="button" onclick={() => answerSent(true)}>Yes</button> <button type="button" onclick={() => answerSent(false)}>No</button></span>{:else if unsaved}<span class="unsaved">Unsaved changes</span>{/if}{#if readOnly}<span class="unsaved">Read-only</span>{/if}</dd></div>
    </dl>
    <input class="file-input" type="file" accept=".json,application/json" aria-label="Open .dbank.json" tabindex="-1" bind:this={fileInput} onchange={onFile} />
    <div class="history">
      <FileMenu items={fileCommands} {recent} onrecent={openFromRecent} />
      <button type="button" onclick={undoEdit} disabled={controls.undoDisabled}>Undo</button>
      <button type="button" onclick={redoEdit} disabled={controls.redoDisabled}>Redo</button>
      <button type="button" title="Ctrl+K" onclick={() => (paletteOpen = true)}>Commands</button>
      <button type="button" title="Both layouts have the same functions. The choice is kept in this browser." onclick={switchLayout}>{newLayout ? "Classic layout" : "Try new layout"}</button>
      <About />
    </div>
  </header>

  <p class="notice"><strong>{ABOUT.alphaText}</strong></p>
  <p class="offline">
    Offline single-file shell. This page does not call the network.
    IEC-style, unverified. No calculation is run for IEC-style.
  </p>

  {#if autosaveProblem}<p class="notice" role="alert">{autosaveProblem}</p>{/if}
  {#if recovery}
    <AutosavePanel store={autosaves} projects={recovery.projects} launch={recovery.launch} onrestore={restoreAutosave} ondiscard={discardAutosave} onclose={() => (recovery = null)} />
  {/if}
  {#if status}<p class="status" role="status">{status}</p>{/if}
  {#if loadError}<p class="notice" role="alert">{loadError}</p>{/if}
  {#if readOnly && readOnlyReason === "over-cap"}<p class="notice" role="status">This file is over the hard cap of 500 conduits or 1,500 cables. It is open for reading only, and runs are blocked.</p>
  {:else if readOnly}<p class="notice" role="status">This file was written by a newer version of the tool. It is open for reading only.</p>{/if}
  {#if large}<p class="banner" role="status">{largeModelMessage(modelSize)}</p>{/if}
  {#if shownRun.stale}<p class="banner" role="status">Results are stale.</p>{/if}
  {#each issues.filter((issue) => issue.code === "SCHEMA_MIGRATED") as issue (issue.message)}<p class="notice" role="status">{issue.message}</p>{/each}

  {#if review.length > 0}<AiChanges {review} {locked} {edit} onedit={editChange} />{/if}
  {#if override}
    <p class="notice" role="status">Standards dataset in use: {override.name} ({override.source}). {overrideLines(override).join("; ") || "Its values equal the built-in ones"}.</p>
  {/if}
  {#if checkingSaved}<p class="note" role="status">Checking the saved results against a new calculation…</p>{/if}
  {#each resultIssues as issue (issue.message)}<p class="notice" role="alert">{issue.message}</p>{/each}
  {#if rowChanges.length > 0}
    <section class="notice" aria-label="Built-in data changes">
      <p>Built-in data used by this file has changed since it was saved. The file keeps its own values unless you update them.</p>
      {#each rowChanges as change (change.kind + change.id)}
        <p><strong>{change.id}</strong>, used by {change.uses.map((use) => `${use.bank} ${use.item}`).join(", ")}: {change.available
          ? change.fields.map((item) => `${item.field} ${item.before ?? "—"} → ${item.after ?? "—"}`).join("; ")
          : "no longer built in, so the saved values stay"}
          {#if change.available}<button type="button" disabled={locked} onclick={() => updateRows([change.id])}>Update {change.id}</button>{/if}</p>
      {/each}
      {#if rowChanges.filter((change) => change.available).length > 1}<button type="button" disabled={locked} onclick={() => updateRows()}>Update all</button>{/if}
      <button type="button" onclick={() => (rowChanges = [])}>Keep the saved values</button>
    </section>
  {/if}

  {#if newLayout}
    <div class="step-bar">
      {@render stepButtons()}
      {#if banks.length > 0}<BankMenu name={found?.name ?? ""} bind:open={bankMenuOpen}>{@render bankList()}</BankMenu>{/if}
    </div>
  {/if}
  <div class="workspace">
    <section class="canvas" aria-label="Duct bank cross-section">
      <div class="drawing">
      <h2>Cross-section</h2>
      {#if layout && (layout.envelope || layout.conduits.length > 0)}
        {#if found && isRaw(found.bank.reinforced) && found.bank.reinforced.enabled === true}
          <p class="export">
            <button type="button" class:pressed={drawVariant === "basic"} onclick={() => (drawVariant = "basic")}>Basic</button>
            <button type="button" class:pressed={drawVariant === "reinforced"} onclick={() => (drawVariant = "reinforced")}>Reinforced</button>
            <label class="check" data-tip="hideRebar"><input type="checkbox" bind:checked={hideRebar} /> <span class="tip">Hide rebar</span></label>
          </p>
        {/if}
        <BankDrawing
          layout={hideRebar ? { ...(drawn ?? layout), hideRebar: true } : drawn ?? layout}
          {units}
          selected={highlight.conduits}
          blocked={blockedIds}
          warned={checks.filter((item) => item.messages.length > 0).map((item) => item.conduitId)}
          {changed}
          {placingM}
          {overlay}
          {locked}
          onselect={chooseConduit}
          {cableProblem}
          onmovecable={(cable, conduitId) => editWithNote({ command: "circuit.move", bankId: layout.id, id: cable.circuitId!, ...cable.ref!, conduitId })}
          onmove={moveConduit}
          onplace={(xM, yM) => editWithNote({ command: "conduit.add", bankId: layout.id, conduit: { ...placing, x: written(xM - (drawn?.shiftXM ?? 0), units), y: written(yM - (drawn?.shiftYM ?? 0), units) } })}
        />
        {#if overlay && summary}
          <div class="legend" data-results="legend">
            <p><strong>{overlayVariant?.variant === "reinforced" ? "Reinforced · " : ""}{summary.caption}</strong>{#if shownRun.stale}<span class="flag">STALE</span>{/if}{#if summary.exampleData}<span class="flag">EXAMPLE DATA</span>{/if}.
              {overlayVariant?.heatMap ? "Hottest conductor in each conduit, normal rating" : "Ampacity in each conduit, per conductor, normal rating"}.</p>
            {#if overlay.heat && overlay.scale}
              <p class="ramp"><span>{overlay.scale.lowC.toFixed(0)} °C ambient</span><span class="bar" style:background={`linear-gradient(to right, ${[0, 1 / 3, 2 / 3, 1].map((part) => heatColor(overlay!.scale!.lowC + part * (overlay!.scale!.highC - overlay!.scale!.lowC), overlay!.scale!)).join(", ")})`}></span><span>{overlay.scale.highC.toFixed(0)} °C, highest limit</span></p>
            {/if}
            {#if Object.values(overlay.ducts).some((duct) => duct.over)}<p>{overlay.heat ? `${OVER_MARK} and a red ring: ` : "Red ring: "}over the limit of its hottest conductor.</p>{/if}
          </div>
        {/if}
        <p class="note">To scale, in {units === "us" ? "inches" : "millimeters"}. Conduit dimensions are between center lines. Cover is from the outside of the conduit. Drag a conduit to move it; it snaps to a grid, to other center lines and to a {units === "us" ? "2 in" : "50 mm"} gap. Drag one cable to another nonmetallic conduit to split its circuit.</p>
        {#each geometry.errors as issue (issue.message)}<p class="error" role="alert">{issue.message} The bank cannot be run until this is fixed.</p>{/each}
        {#each geometry.warnings as issue (issue.message)}<p class="hint" role="status">{issue.message}</p>{/each}
        {#each groupMessages(spacerNotes.map((issue) => issue.message)) as message (message)}<p class="hint" role="status">{message}</p>{/each}
        {#each checks.filter((item) => item.messages.length > 0) as check (check.conduitId)}
          <div class="duct-warning" role="status">
            {#each check.messages as message (message)}<p>{message}</p>{/each}
            {#if check.suggestedSize}
              <p>{check.suggestedSize.label} clears both checks.{#if check.suggestedSize.touches.length} At the present spacing it would block the run: {check.suggestedSize.touches.join(" ")}{/if}
                <button type="button" disabled={locked} onclick={() => applySize(check)}>Apply {check.suggestedSize.label} to {check.conduitId}</button></p>
            {:else}<p>{check.suggestedSizeReason}</p>{/if}
          </div>
        {/each}
        <DrawingExport iec={view.iec} heatMap={view.solveMode !== "B"} onimage={exportDrawing} ondxf={exportDxf} onall={() => (drawingsOpen = true)} />
      {:else}
        <p class="empty">{project ? "Add a bank to start." : "Use File, New to start a bank, or Open to draw one from a file."}</p>
      {/if}
      </div>
      {#if found && layout && (layout.envelope || layout.conduits.length > 0)}
        <div class="tables">
          <BankTables
            bankId={found.id}
            conduits={rawList(found.bank.conduits)}
            circuits={rawList(found.bank.circuits)}
            {layout}
            {units}
            {locked}
            drawing={picked}
            {changed}
            unvalidatedPaths={view.unvalidatedPaths}
            ownCables={pickerCables(raw, true)}
            {conduitTypes}
            dryRun={tryEdit}
            commit={commitTable}
            ondrawing={(selection) => (picked = selection)}
          />
        </div>
      {/if}
    </section>

    {#if view.exampleData}
      <p class="banner" role="status">EXAMPLE DATA. A value used for this bank has no cited source.</p>
    {/if}

    <aside class="side" bind:this={sidePanel}>
      <p class="note">Point at or tap an underlined label to see what it means.</p>
      {#if !newLayout}{@render stepButtons()}{/if}

      <div class="step" tabindex="-1">
        {#if step === "project"}
          {#if project}
            <ProjectPanel {project} {locked} {edit} />
          {:else}
            <h2>Project</h2>
            <p>No project open.</p>
          {/if}
        {:else if step === "geometry"}
          {#if layout && found}
            <GeometryPanel bankId={found.id} envelope={isRaw(found.bank.envelope) ? found.bank.envelope : null} {layout} spacers={onSpacer} {units} {locked} {origin} {edit} />
            {#key found.id}<ArrayPanel {raw} bank={found.bank} bankId={found.id} types={conduitTypes} {units} {locked} {edit} />{/key}
            {#if !layout.noConcrete}<Fold title="Reinforced (road crossing)" folds={newLayout} inUse={isRaw(found.bank.reinforced) && found.bank.reinforced.enabled === true}><ReinforcedPanel bankId={found.id} bank={found.bank} {units} {locked} {edit} /></Fold>{/if}
            <Fold title="Drawing-only items" folds={newLayout} inUse={rawList(found.bank.bareGrounds).length > 0 || (isRaw(found.bank.warningTape) && found.bank.warningTape.shown === true) || shown(found.bank.drawingNotes) !== ""}><DrawingItemsPanel bankId={found.id} bank={found.bank} {units} {locked} {edit} /></Fold>
          {:else}
            <h2>Geometry</h2>
            <p>Add or open a bank first.</p>
          {/if}
        {:else if step === "conduits"}
          {#if layout && found}
            <ConduitPanel
              bankId={found.id}
              conduits={rawList(found.bank.conduits)}
              circuits={rawList(found.bank.circuits)}
              {checks}
              {standards}
              fixed={onSpacer}
              types={conduitTypes}
              {layout}
              {units}
              {locked}
              selectedId={selectedConduitId}
              {placing}
              changed={changed.conduits}
              {origin}
              {edit}
              onselect={(id) => (picked = id ? { kind: "conduit", id } : null)}
              onplacing={(fields) => (placing = fields)}
              ongeometry={() => { placing = null; step = "geometry"; }}
              circuitPanel={newLayout ? circuitPanel : undefined}
            />
            {#if !newLayout}{@render circuitPanel()}{/if}
          {:else}
            <h2>Conduits and cables</h2>
            <p>Add or open a bank first.</p>
          {/if}
          <CableLibrary {raw} {units} locked={locked || !project} {edit} ask={(request) => executeCommand(session, request)} download={downloadCsv} />
          <LibraryPanel {raw} {units} locked={locked || !project} {edit} ask={(request) => executeCommand(session, request)} download={downloadCsv} />
        {:else if step === "soil"}
          {#if found}
            {#key found.id}
              <SoilPanel folds={newLayout} defaults={standards.N4} defaultsFrom={override?.values.N4 ? override.name : null} bankId={found.id} bank={found.bank} {units} {locked} unvalidatedPaths={view.unvalidatedPaths} {origin} {edit}
                others={rawBanks(raw).filter((item) => item.id !== found!.id).map(({ id, name, bank: other }) => ({ id, name, has: (other.earthRho ?? other.earthRhoKmPerW) != null && (other.concreteRho ?? other.concreteRhoKmPerW) != null && (other.ambientEarthC ?? other.ambientC) != null }))} />
            {/key}
          {:else}
            <h2>Soil / thermal</h2>
            <p>Add or open a bank first.</p>
          {/if}
        {:else if step === "run"}
          <h2>Run</h2>
          {#if found}<MethodPanel bankId={found.id} bank={found.bank} {locked} {edit} />{:else}<p>No bank open</p>{/if}
          <RunPanel
            methodLabel={view.methodLabel}
            solveMode={view.solveMode}
            {estimate}
            {running}
            {progress}
            stale={shownRun.stale}
            blocked={!selectedBankId || locked}
            {maxIterations}
            {timeCapS}
            onrun={() => void runBank()}
            oncancel={cancelRun}
            oniterations={(value) => (maxIterations = Math.round(value))}
            ontimecap={(value) => (timeCapS = value)}
            onraisecap={raiseCapForRun}
            bankCount={banks.length}
            {allBusy}
            onrunall={() => void runAll()}
          />
        {:else if step === "results"}
          {#if view.iec}<h2>Results</h2><p class="notice">{IEC_NOTICE}</p><button type="button" onclick={() => exportReport(false)}>Export report (this bank)…</button> <button type="button" onclick={() => exportReports(false)}>Export reports (all banks, one PDF)…</button> <button type="button" onclick={() => exportTables("xlsx")}>Export tables (Excel)</button> <button type="button" onclick={() => exportTables("csv")}>Export tables (CSV)</button>
          {:else}<ResultsStep {summary} variant={overlayVariant} stale={shownRun.stale} {showHeat} onheat={(on) => (showHeat = on)} onreport={exportReport} onreports={exportReports} ontables={exportTables} />{/if}
          <AllBanks {units} banks={banks.map(({ id, name }) => ({ id, name, result: heldByBank[id]?.response.result ?? null, stale: heldByBank[id]?.stale ?? false, cables: Object.fromEntries(rawList(rawBanks(raw).find((item) => item.id === id)?.bank.circuits).map((item) => [shown(item.id), isRaw(item.cable) ? `${shown(item.cable.libraryId)}|${shown(item.cable.rdc20)}` : ""])) }))} />
        {:else}
          <h2>Save / open</h2>
          <p>The File menu opens and saves projects. {canSaveInPlace(host) ? "Save writes back to the open file." : "This browser cannot write to a file, so Save downloads a copy and asks whether it was saved."}</p>
          {#if project}<p>{asking ? "Confirm at the top of the page whether the download was saved." : unsaved ? "There are unsaved changes." : "There are no unsaved changes."}</p>
            <DataPanel {raw} {locked} {edit} />{/if}
        {/if}
      </div>

      {#if !newLayout || banks.length === 0}{@render bankList()}{/if}
    </aside>

    <section class="results" aria-label="Results">
      <h2>Results</h2>
      {#if !view.iec && shownRun.response}
        {#if summary && summary.unfinished.length > 0}<p class="error" role="alert">Not final. This run gave no result for: {summary.unfinished.join(", ")}.</p>{/if}
        {#each shownRun.response.errors as issue, i (i)}<p class="error">{issueText(issue, raw)}</p>{/each}
        {#if runWarnings.length > 0}
          <div class="run-warnings" role="status">
            <strong>{runWarnings.length === 1 ? "1 warning" : `${runWarnings.length} warnings`} from this run</strong>
            <ul>{#each runWarnings as message (message)}<li>{message}</li>{/each}</ul>
          </div>
        {/if}
        {#if runNotes.length > 0}
          <details class="run-notes">
            <summary>{runNotes.length === 1 ? "1 note" : `${runNotes.length} notes`} on accuracy</summary>
            <p>There is nothing to correct. Treat the result as less certain, and keep a margin.</p>
            <ul>{#each runNotes as message (message)}<li>{message}</li>{/each}</ul>
          </details>
        {/if}
      {/if}
      {#if view.iec}
        <p class="notice">{IEC_NOTICE}</p>
      {:else if view.rows}
        <div class="table-wrap">
          <table>
            <caption>
              <Term tip="method">{view.methodLabel}</Term> · <Term tip="solveMode">{methodCaption("", view.solveMode)}</Term>
              {#if shownRun.stale}<span class="flag">STALE</span>{/if}
              {#if view.exampleData}<span class="flag"><Term tip="exampleData">EXAMPLE DATA</Term></span>{/if}
            </caption>
            <thead>
              <tr>
                <th>Circuit</th>
                <th>Conduit</th>
                {@render ratingHeads()}
              </tr>
            </thead>
            <tbody>
              {#each view.rows as row (row.circuitId)}
                {@const circuit = circuitOf(row.circuitId)}
                <tr class:selected={highlight.circuits.includes(row.circuitId)} use:markRow={row.circuitId}>
                  <td>
                    <button type="button" class:pressed={highlight.circuits.includes(row.circuitId)} use:markPressed={highlight.circuits.includes(row.circuitId)} onclick={() => chooseCircuit(row.circuitId)}>
                      {row.circuitId}
                    </button>{#if changed.circuits.includes(row.circuitId)}<span class="ai">AI change</span>{/if}
                  </td>
                  <td>{#if circuit}{placesText(circuit)}{#if isSplit(circuit)} {#if !setsApart(circuit)}<span class="badge">Split</span>{/if}{#if row.limitingConduitId}{" "}hottest in {row.limitingConduitId}{/if}{/if}{:else}{row.conduitIds.join(", ") || "—"}{/if}</td>
                  {@render ratingCells(row)}
                </tr>
              {/each}
            </tbody>
          </table>
        </div>
        {#if found && !shownRun.stale}
          {#each view.rows as row (row.circuitId)}
            {@const circuit = circuitOf(row.circuitId)}
            {@const needed = readNumber(circuit?.requiredA)}
            {#if circuit && needed != null && row.ampacityA != null && canSizeSets(circuit) && (row.overLimitC != null || row.ampacityA * setCountOf(circuit) < needed - 0.05)}
              <SetsNeeded project={raw} bankId={found.id} circuitId={row.circuitId} requiredA={needed} {locked} use={(commands) => commitTable(commands, `Change the sets of ${row.circuitId}`)} />
            {/if}
          {/each}
        {/if}
        {#if bank && shownRun.response?.reinforcedResult?.normal}
          <div class="table-wrap">
            <table>
              <caption>Reinforced · {methodCaption(view.methodLabel, view.solveMode)}. Rebar is drawn only.{#if shownRun.stale}{" "}<span class="flag">STALE</span>{/if}{#if view.exampleData}{" "}<span class="flag">EXAMPLE DATA</span>{/if}</caption>
              <thead>
                <tr>
                  <th>Circuit</th>
                  {@render ratingHeads()}
                  <th>{view.solveMode === "C" ? "Change vs Basic (°C)" : "Change vs Basic (A)"}</th>
                </tr>
              </thead>
              <tbody>
                {#each circuitRows(bank, shownRun.response.reinforcedResult) as row (row.circuitId)}
                  {@const basic = view.rows.find((item) => item.circuitId === row.circuitId)}
                  <tr>
                    <td>{row.circuitId}</td>
                    {@render ratingCells(row)}
                    <td>{view.solveMode === "C" ? difference(row.temperatureC, basic?.temperatureC) : difference(row.ampacityA, basic?.ampacityA)}</td>
                  </tr>
                {/each}
              </tbody>
            </table>
          </div>
        {/if}
        {#if summary}<ResultDetails {summary} {units} stale={shownRun.stale} selected={highlight.conduits} onselect={chooseConduit} />{/if}
        {#if view.exampleFlags.length > 0}
          <ul>
            {#each groupFlags(view.exampleFlags) as line (line)}
              <li><span class="flag">EXAMPLE DATA</span> {line}</li>
            {/each}
          </ul>
        {/if}
      {:else}
        {#if found && !shownRun.response}
          <p class="empty">The bank has changed or has not been run. <button type="button" disabled={locked} onclick={() => void runBank()}>Run</button></p>
        {:else if !shownRun.response}
          <p class="empty">Results appear here after a bank is run.</p>
        {/if}
      {/if}
      {#if !shownRun.response && fileErrors.length > 0}
        <h3>What the file still needs</h3>
        <ul>{#each fileErrors as issue, i (i)}<li>{issueText(issue, raw)}</li>{/each}</ul>
      {/if}
    </section>
  </div>
</main>

{#if paletteOpen}<CommandPalette {commands} onclose={() => (paletteOpen = false)} />{/if}
{#if drawingsOpen}<DrawingsDialog {host} ask={(request) => executeCommand(session, request)} onexported={applyDocumentView} onclose={() => (drawingsOpen = false)} />{/if}
{#if reports}<ReportsDialog banks={reports.banks} busy={reports.busy} onrun={() => void runForReports()} onleaveout={() => void printReports()} onclose={closeReports} />{/if}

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
    max-width: 88rem;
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
  td.over { color: #a11d1d; font-weight: 650; }
  .file-input {
    display: none;
  }
  .answers button { font-size: 0.8rem; padding: 0.1rem 0.5rem; }
  .unsaved {
    display: inline-block;
    margin-left: 0.5rem;
    font-weight: 650;
    color: #8a2b0b;
  }
  .bank-form {
    border: 1px solid #a99f8f;
    border-radius: 0.4rem;
    padding: 0.6rem;
  }
  .bank-form button {
    margin-top: 0.5rem;
  }
  .duct-warning {
    margin: 0.4rem 0;
    padding: 0.5rem 0.75rem;
    background: #fff4d6;
    border: 2px solid #8a5a00;
    border-radius: 0.35rem;
    font-weight: 600;
  }
  .duct-warning p {
    margin: 0.2rem 0;
  }
  .new-bank {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 0.5rem;
    align-items: end;
  }
  .new-bank h3,
  .new-bank p {
    grid-column: 1 / -1;
  }
  :global(:is(.side, .bank-pop) h3) {
    font-size: 1rem;
    margin: 1rem 0 0.35rem;
  }
  :global(:is(.side, .bank-pop) h4) {
    font-size: 0.92rem;
    margin: 0.7rem 0 0.25rem;
  }
  :global(:is(.side, .bank-pop) label:not(.check)) {
    display: grid;
    gap: 0.15rem;
    font-size: 0.9rem;
  }
  :global(:is(.side, .bank-pop) label.check) {
    display: flex;
    gap: 0.4rem;
    align-items: center;
    margin: 0.35rem 0;
  }
  :global(:is(.side, .bank-pop) input:not([type="checkbox"])),
  :global(:is(.side, .bank-pop) select) {
    font: inherit;
    width: 100%;
    min-width: 0;
    padding: 0.3rem 0.45rem;
    border: 1px solid #a99f8f;
    border-radius: 0.3rem;
    background: #fff;
    color: inherit;
  }
  :global(:is(.side, .bank-pop) .note) {
    font-size: 0.88rem;
    color: #57514a;
    margin: 0.35rem 0;
  }
  :global(.problem) {
    color: #a11d1d;
    margin: 0.35rem 0;
  }
  :global(.hint[role="status"]) {
    margin: 0.35rem 0;
    padding: 0.35rem 0.6rem;
    background: #fff4d6;
    border-left: 4px solid #c99a1c;
  }
  .error {
    margin: 0.35rem 0;
    padding: 0.35rem 0.6rem;
    background: #fbe3df;
    border-left: 4px solid #a11d1d;
  }
  .history {
    display: flex;
    flex-wrap: wrap;
    gap: 0.4rem;
  }
  .workspace {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 26rem;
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
  :global(:is(.side, .bank-pop) button),
  button {
    font: inherit;
    color: inherit;
    background: #fff;
    border: 1px solid #c9c0b2;
    border-radius: 0.35rem;
    padding: 0.3rem 0.55rem;
  }
  :global(:is(.side, .bank-pop) button.pressed),
  button.pressed {
    background: #1c1915;
    color: #f4f1ea;
    border-color: #1c1915;
  }
  :global(:is(.side, .bank-pop) button:disabled),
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
  :global(.ai) {
    display: inline-block;
    margin-left: 0.4rem;
    padding: 0 0.35rem;
    border: 1px dashed #6b3fa0;
    border-radius: 0.25rem;
    color: #53307d;
    font-size: 0.75rem;
    font-weight: 700;
  }
  :global(.table-wrap) {
    overflow-x: auto;
    /* Some browsers draw the scroll bar over the content, so it gets an empty strip of its own. */
    padding-bottom: 1.1rem;
    max-width: 100%;
  }
  :global(:is(.side, .bank-pop) table),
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
  :global(:is(.side, .bank-pop) th),
  :global(:is(.side, .bank-pop) td),
  th,
  td {
    border-bottom: 1px solid #e4ddd2;
    text-align: left;
    padding: 0.4rem 0.5rem;
    white-space: nowrap;
  }
  :global(.sheet td) {
    white-space: nowrap;
    min-width: 6.5rem;
  }
  :global(:is(.side, .bank-pop) tr.selected),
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
    /* Drawing with its warnings, step panel, tables, results. Styles only, so no focused box is rebuilt. */
    .canvas { display: contents; }
    .drawing { order: 1; }
    .banner { order: 2; }
    .side { order: 3; }
    .tables { order: 4; }
    .results { order: 5; }
    .drawing,
    .tables,
    .side,
    .results,
    .banner {
      width: 100%;
      min-width: 0;
    }
    nav {
      flex-direction: row;
      flex-wrap: wrap;
    }
    /* A phone zooms the page when a box with smaller text is tapped. */
    :global(.workspace input:not([type="checkbox"])),
    :global(.workspace select),
    :global(.workspace textarea) {
      font-size: 16px;
    }
  }
  /* The panel scrolls by itself, so the drawing stays in view beside it. */
  @media (min-width: 901px) {
    .side { position: sticky; top: 0.5rem; max-height: calc(100vh - 1rem); overflow-y: auto; padding: 0 0.4rem 0.5rem 0.2rem; }
  }
  .step-bar { display: flex; flex-wrap: wrap; gap: 0.5rem 1rem; align-items: center; justify-content: space-between; margin: 0.75rem 0; padding: 0.4rem 0; background: #f4f1ea; border-bottom: 1px solid #c9c0b2; }
  .step-bar nav { flex-direction: row; flex-wrap: wrap; }
  @media (min-width: 901px) {
    /* The steps stay in reach while the page scrolls. */
    .step-bar { position: sticky; top: 0; z-index: 4; }
    .new-layout .side { top: 3.6rem; max-height: calc(100vh - 4.1rem); }
  }
  .step:focus { outline: none; }
  .skip { position: absolute; left: 1rem; top: 0.3rem; z-index: 6; }
  .skip:not(:focus) { width: 1px; height: 1px; padding: 0; border: 0; overflow: hidden; clip-path: inset(50%); }
  .run-warnings { margin: 0.35rem 0; padding: 0.5rem 0.75rem; background: #fff4d6; border-left: 4px solid #c99a1c; }
  .run-warnings ul { margin: 0.25rem 0 0; padding-left: 1.2rem; }
  .legend { margin: 0.4rem 0; }
  .legend p { margin: 0.2rem 0; }
  .ramp { display: flex; align-items: center; gap: 0.6rem; font-size: 0.9rem; }
  .ramp .bar { flex: 0 1 16rem; height: 0.8rem; border: 1px solid #1c1915; border-radius: 0.2rem; }
  .badge { font-size: 0.75rem; font-weight: 600; padding: 0.1rem 0.4rem; border: 1px solid #1f5a7a; border-radius: 0.6rem; color: #1f5a7a; }
</style>
