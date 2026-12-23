<!-- SPDX-License-Identifier: GPL-3.0-only -->
<script lang="ts">
  /** The DXF drawings of all banks, as one file or one per bank. Core spec sections 8 and 9. */
  import type { CommandRequest, CommandResponse, DrawnBank, DxfPackaging } from "../commands/dispatch.ts";
  import { zipStored } from "../export/zip.ts";
  import { namesInFolder, pickFolder, writeFolder, type FileHost, type FolderHandle } from "./files.ts";

  interface Props {
    host: FileHost;
    ask: (request: CommandRequest) => CommandResponse;
    /** The project keeps the choice, so the page has to read it again. */
    onexported: () => void;
    onclose: () => void;
  }
  let { host, ask, onexported, onclose }: Props = $props();
  const command = { command: "drawing.export", scope: "project" };
  // The page opens this dialog anew each time, so the last choice of the project is read once.
  // svelte-ignore state_referenced_locally
  let packaging = $state<DxfPackaging>(ask({ ...command, dryRun: true }).projectDrawing?.packaging ?? "combined");
  let comments = $state(false);
  let results = $state(false);
  let heat = $state(false);
  let layers = $derived([...(comments ? ["comments"] : []), ...(results ? ["results"] : []), ...(heat ? ["heat-map"] : [])]);
  let plan = $derived(ask({ ...command, packaging, layers, dryRun: true }));
  let waiting = $derived(plan.projectDrawing?.banks.filter((bank) => bank.problem && bank.fileName) ?? []);
  let more = $derived(plan.warnings.filter((issue) => !plan.projectDrawing?.banks.some((bank) => bank.problem?.code === issue.code && issue.path === bank.name)));
  let hasFolders = $derived(host.showDirectoryPicker != null);

  type Files = { name: string; text: string }[];
  let replace = $state.raw<{ folder: FolderHandle; files: Files; existing: string[]; banks: DrawnBank[] } | null>(null);
  let done = $state.raw<{ message: string; banks: DrawnBank[] } | null>(null);
  let problem = $state("");
  let busy = $state(false);

  let dialog = $state<HTMLDialogElement | null>(null);
  let title = $state<HTMLHeadingElement | null>(null);
  $effect(() => {
    if (!dialog || dialog.open) return;
    dialog.showModal();
    // On the heading, so that no tooltip opens over the choices.
    title?.focus();
  });

  async function exportAll() {
    problem = "";
    busy = true;
    try {
      // The browser opens the folder dialog only straight after the click, so it comes before the drawing work.
      const folder = packaging === "individual" ? await pickFolder(host) : null;
      const made = ask({ ...command, packaging, layers });
      if (!made.projectDrawing) {
        problem = made.errors.map((issue) => issue.message).join(" ");
        return;
      }
      onexported();
      const { files, zipName, banks } = made.projectDrawing;
      if (packaging === "combined") {
        host.download(files[0]!.name, new Blob([files[0]!.text], { type: "application/dxf" }));
        done = { message: `Downloaded ${files[0]!.name}.`, banks };
      } else if (!folder) {
        host.download(zipName, new Blob([zipStored(files, new Date())], { type: "application/zip" }));
        done = { message: `Downloaded ${zipName}, with ${count(files.length)}.`, banks };
      } else {
        const existing = await namesInFolder(folder, files.map((file) => file.name));
        if (existing.length > 0) replace = { folder, files, existing, banks };
        else await write(folder, files, banks);
      }
    } catch (err) {
      problem = `The drawings were not exported. ${err instanceof Error ? err.message : String(err)}`;
    } finally {
      busy = false;
    }
  }

  async function write(folder: FolderHandle, files: Files, banks: DrawnBank[]) {
    replace = null;
    busy = true;
    const outcome = await writeFolder(folder, files);
    busy = false;
    if (outcome.failed) problem = `${outcome.failed.name} could not be written to ${folder.name}. ${outcome.failed.message} ${outcome.written.length > 0 ? `Written before it: ${outcome.written.join(", ")}.` : "No file was written."}`;
    else done = { message: `Wrote ${count(files.length)} to the folder ${folder.name}.`, banks };
  }

  const count = (n: number) => (n === 1 ? "1 drawing" : `${n} drawings`);
</script>

<dialog bind:this={dialog} aria-labelledby="drawings-title" oncancel={(event) => { event.preventDefault(); if (!busy) onclose(); }}>
  <h2 id="drawings-title" tabindex="-1" bind:this={title}>Export drawings (all banks, DXF)</h2>
  {#if done}
    <p role="status">{done.message}</p>
    <ul>
      {#each done.banks as bank (bank.bankId)}
        <li>{bank.name}: {bank.fileName ? (packaging === "combined" ? `block ${bank.blocks.join(" and ")}` : bank.fileName) : "nothing to draw yet, left out"}{bank.leftOut.length > 0 && bank.fileName ? `, without ${bank.leftOut.join(" and ")}` : ""}</li>
      {/each}
    </ul>
    <p class="actions"><button type="button" onclick={onclose}>Close</button></p>
  {:else if replace}
    {@const held = replace}
    <p>The folder {held.folder.name} already has {held.existing.length === 1 ? "this file" : `these ${held.existing.length} files`}:</p>
    <ul>{#each held.existing as name (name)}<li>{name}</li>{/each}</ul>
    <p class="actions">
      <button type="button" onclick={() => void write(held.folder, held.files, held.banks)}>Replace</button>
      <button type="button" onclick={() => (replace = null)}>Cancel</button>
    </p>
  {:else}
    <fieldset disabled={busy}>
      <legend>Files</legend>
      <label data-tip="dxfCombined"><input type="radio" name="packaging" value="combined" bind:group={packaging} /> <span class="tip">Combined: one DXF, each bank as a block</span></label>
      <label data-tip="dxfIndividual"><input type="radio" name="packaging" value="individual" bind:group={packaging} /> <span class="tip">Individual files: one DXF per bank</span></label>
    </fieldset>
    <fieldset disabled={busy}>
      <legend>Also in the drawings</legend>
      <label data-tip="dxfComments"><input type="checkbox" bind:checked={comments} /> <span class="tip">Comments</span></label>
      <label data-tip="dxfResults"><input type="checkbox" bind:checked={results} /> <span class="tip">Results</span></label>
      <label data-tip="dxfHeatMap"><input type="checkbox" bind:checked={heat} /> <span class="tip">Heat map</span></label>
    </fieldset>
    {#if waiting.length > 0}
      <div class="warn">
        <p>{waiting.length === 1 ? "1 bank has" : `${waiting.length} banks have`} no current results. {waiting.length === 1 ? "It is" : "They are"} still drawn, without results:</p>
        <ul>{#each waiting as bank (bank.bankId)}<li>{bank.name}: {bank.problem!.message}</li>{/each}</ul>
      </div>
    {/if}
    {#if more.length > 0}
      <p>Notes:</p>
      <ul>{#each more as issue, i (i)}<li>{issue.message}</li>{/each}</ul>
    {/if}
    {#each plan.errors as issue, i (i)}<p class="error">{issue.message}</p>{/each}
    {#if problem}<p class="error" role="alert">{problem}</p>{/if}
    <p class="actions">
      <button type="button" disabled={busy || !plan.ok} onclick={() => void exportAll()}>{packaging === "combined" ? "Download DXF" : hasFolders ? "Choose folder…" : "Download .zip"}</button>
      <button type="button" disabled={busy} onclick={onclose}>Cancel</button>
    </p>
  {/if}
</dialog>

<style>
  dialog { width: 38rem; max-width: 92vw; padding: 1.25rem 1.5rem; border: 1px solid #a99f8f; border-radius: 0.5rem; color: inherit; }
  dialog::backdrop { background: #1c191566; }
  h2 { margin: 0 0 0.6rem; font-size: 1.15rem; outline: none; }
  fieldset { margin: 0 0 0.9rem; padding: 0; border: 0; display: grid; gap: 0.35rem; }
  legend { padding: 0; margin-bottom: 0.3rem; font-weight: 650; }
  ul { margin: 0.4rem 0 1rem; padding-left: 1.2rem; max-height: 30vh; overflow: auto; }
  li { margin: 0.25rem 0; overflow-wrap: anywhere; }
  p { margin: 0 0 0.4rem; overflow-wrap: anywhere; }
  .warn { margin: 0 0 0.9rem; padding: 0.6rem 0.8rem 0; background: #fff3d6; border: 1px solid #dfbf6c; border-radius: 0.35rem; }
  .error { color: #a11d1d; }
  button { font: inherit; color: inherit; background: #fff; border: 1px solid #c9c0b2; border-radius: 0.35rem; padding: 0.35rem 0.8rem; }
  button:hover:not(:disabled), button:focus-visible { background: #f0eadf; }
  button:disabled { opacity: 0.5; }
  .actions { display: flex; flex-wrap: wrap; gap: 0.5rem; margin: 0; }
</style>
