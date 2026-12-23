<!-- SPDX-License-Identifier: GPL-3.0-only -->
<script lang="ts">
  /** Work kept by autosave: offered at launch, or listed from the File menu. */
  import type { AutosaveProject, AutosaveStore, AutosaveVersion } from "./autosave.ts";
  import { compareProjects, type Difference } from "./compare.ts";

  interface Props {
    store: AutosaveStore;
    projects: AutosaveProject[];
    /** True for the offer made at launch. */
    launch: boolean;
    /** False when the restore was turned down. */
    onrestore: (project: AutosaveProject, version: AutosaveVersion) => boolean;
    ondiscard: (project: AutosaveProject) => void;
    onclose: () => void;
  }
  let { store, projects, launch, onrestore, ondiscard, onclose }: Props = $props();

  const SHOWN = 200;
  let opened = $state<string | null>(null);
  let versions = $state.raw<AutosaveVersion[]>([]);
  let compared = $state.raw<{ id: number; rows: Difference[] } | null>(null);
  let problem = $state("");

  const when = (at: string) => new Date(at).toLocaleString();
  const title = (project: AutosaveProject) => project.fileName || `${project.projectName || "Untitled"} (never saved)`;

  async function newestFirst(project: AutosaveProject): Promise<AutosaveVersion[]> {
    problem = "";
    try {
      const list = (await store.versions(project.key)).reverse();
      if (list.length === 0) problem = "No versions were found for this project.";
      return list;
    } catch (err) {
      problem = `The autosave could not be read. ${err instanceof Error ? err.message : String(err)}`;
      return [];
    }
  }

  async function restore(project: AutosaveProject, version?: AutosaveVersion) {
    const chosen = version ?? (await newestFirst(project))[0];
    if (chosen) onrestore(project, chosen);
  }

  async function list(project: AutosaveProject) {
    compared = null;
    if (opened === project.key) {
      opened = null;
      return;
    }
    versions = await newestFirst(project);
    opened = project.key;
  }

  async function compare(project: AutosaveProject, version?: AutosaveVersion) {
    const chosen = version ?? (await newestFirst(project))[0];
    if (!chosen) return;
    if (compared?.id === chosen.id) compared = null;
    else compared = { id: chosen.id, rows: compareProjects(project.savedText, chosen.text) };
    if (!version) {
      opened = project.key;
      versions = [chosen, ...(await newestFirst(project)).filter((item) => item.id !== chosen.id)];
    }
  }
</script>

<section class="autosave" aria-label="Autosave">
  <h2>{launch ? "Unsaved work was found" : "Autosaved versions"}</h2>
  <p class="note">{launch ? "These projects were closed with changes that are not in their files." : "Kept in this browser only, the last 20 versions of each project."}</p>
  {#if projects.length === 0}<p>Nothing is kept yet. A version is made about 2 seconds after a change.</p>{/if}
  {#if problem}<p class="problem" role="alert">{problem}</p>{/if}
  {#each projects as project (project.key)}
    <div class="project">
      <p><strong>{title(project)}</strong>, {when(project.at)}{project.unsaved ? "" : ". Saved or closed since."}</p>
      <button type="button" onclick={() => restore(project)}>Restore</button>
      <button type="button" onclick={() => compare(project)}>Compare</button>
      <button type="button" onclick={() => list(project)}>{opened === project.key ? "Hide versions" : "Versions"}</button>
      <button type="button" onclick={() => ondiscard(project)}>Discard</button>
      {#if opened === project.key}
        <ul>
          {#each versions as version (version.id)}
            <li>{when(version.at)}
              <button type="button" aria-label={`Restore the version of ${when(version.at)}`} onclick={() => restore(project, version)}>Restore</button>
              <button type="button" aria-label={`Compare the version of ${when(version.at)}`} onclick={() => compare(project, version)}>Compare</button>
              {#if compared?.id === version.id}
                {#if project.savedText == null}<p class="note">This project was never saved, so everything in it is listed.</p>{/if}
                {#if compared.rows.length === 0}<p class="note">The inputs are the same as in the file last opened or saved.</p>
                {:else}
                  <table>
                    <thead><tr><th>Field</th><th>File</th><th>Autosave</th></tr></thead>
                    <tbody>{#each compared.rows.slice(0, SHOWN) as row, i (i)}<tr><td>{row.where}</td><td>{row.before}</td><td>{row.after}</td></tr>{/each}</tbody>
                  </table>
                  {#if compared.rows.length > SHOWN}<p class="note">{compared.rows.length - SHOWN} more are not shown.</p>{/if}
                {/if}
              {/if}
            </li>
          {/each}
        </ul>
      {/if}
    </div>
  {/each}
  <button type="button" onclick={onclose}>{launch ? "Decide later" : "Close"}</button>
</section>

<style>
  .autosave { background: #fff; border: 1px solid #1f5a7a; border-radius: 0.4rem; padding: 0.8rem 1rem; margin: 0.8rem 0; }
  h2 { margin-top: 0; }
  .project { border-top: 1px solid #e4ddd2; padding: 0.5rem 0; }
  .project p { margin: 0.2rem 0 0.4rem; overflow-wrap: anywhere; }
  ul { margin: 0.5rem 0 0; padding: 0; list-style: none; max-height: 24rem; overflow: auto; }
  li { padding: 0.3rem 0; }
  td { overflow-wrap: anywhere; }
</style>
