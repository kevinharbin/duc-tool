<!-- SPDX-License-Identifier: GPL-3.0-only -->
<script lang="ts">
  /** Project header fields and the unit system. */
  import { NEC_EDITION, NEC_EDITIONS } from "../standards/nec2026.ts";
  import type { ProjectHeader } from "../schema/parse.ts";
  import { PROJECT_COMMENT_LIMIT } from "../commands/limits.ts";
  import type { SizeSet } from "../library/size-set.ts";
  import CommentBox from "./CommentBox.svelte";
  import Field from "./Field.svelte";
  import type { Edit } from "./edit-types.ts";

  interface Props {
    project: ProjectHeader;
    /** The set of built-in cables and conduits the lists offer. */
    sizes: SizeSet;
    locked: boolean;
    edit: Edit;
  }
  let { project, sizes, locked, edit }: Props = $props();

  let problem = $state("");
  const set = (key: string) => (text: string) => edit({ command: "project.update", project: { [key]: text } });
  const choose = (event: Event, key: string) => (problem = set(key)((event.currentTarget as HTMLSelectElement).value) ?? "");
</script>

<h2>Project</h2>
<div class="fields">
  <Field tip="projectName" label="Name" numeric={false} value={project.name} disabled={locked} oncommit={set("name")} />
  <Field tip="projectNumber" label="Number" numeric={false} value={project.number} disabled={locked} oncommit={set("number")} />
  <Field tip="engineer" label="Engineer" numeric={false} value={project.engineer} disabled={locked} oncommit={set("engineer")} />
  <label data-tip="codeEdition"><span class="tip">Code edition</span>
    <select value={project.codeEdition} disabled={locked} onchange={(event) => choose(event, "codeEdition")}>
      {#each [...new Set([...NEC_EDITIONS, project.codeEdition])] as edition (edition)}<option value={edition}>{edition}</option>{/each}
    </select>
  </label>
  <label data-tip="units"><span class="tip">Units</span>
    <select value={project.units} disabled={locked} onchange={(event) => choose(event, "units")}>
      <option value="us">US (in, ft, °C·cm/W)</option>
      <option value="si">SI (mm, m, K·m/W)</option>
    </select>
  </label>
  <label data-tip="sizes"><span class="tip">Built-in cables and conduits</span>
    <select value={sizes} disabled={locked} onchange={(event) => choose(event, "sizes")}>
      <option value="us">AWG, kcmil, and trade sizes</option>
      <option value="metric">mm² cables and mm conduits</option>
    </select>
  </label>
</div>
<p class="note">A bare number is read in these units. A unit can always be typed, such as 36 in or 914 mm. Switching units is one Undo step and does not change any result. The built-in set is only what the lists offer: cables and conduits already in the project stay, and your own are always listed.</p>
{#if project.codeEdition !== NEC_EDITION}<p class="hint" role="status">The article numbers and checks here are from {NEC_EDITION}. Check them against {project.codeEdition}.</p>{/if}

<h3>User comments</h3>
<p class="note">For the reader of the report: where values came from, the assumptions made, and the site standards or specifications to follow.</p>
<CommentBox label="Comments for the report" tip="projectComments" value={project.comments} limit={PROJECT_COMMENT_LIMIT} rows={8} disabled={locked} oncommit={set("comments")} />
{#if problem}<p class="problem" role="alert">{problem}</p>{/if}

<style>
  .fields { display: grid; gap: 0.6rem; }
</style>
