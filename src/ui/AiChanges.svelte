<!-- SPDX-License-Identifier: GPL-3.0-only -->
<script lang="ts">
  /** Changes made by an AI client that no person has reviewed. Core spec sections 6 and 9. */
  import type { ChangeState, ReviewEntry, Target } from "../commands/review.ts";
  import type { Edit } from "./edit-types.ts";

  interface Props {
    review: ReviewEntry[];
    locked: boolean;
    edit: Edit;
    onedit: (target: Target) => void;
  }
  let { review, locked, edit, onedit }: Props = $props();

  let problem = $state("");
  let waiting = $derived(review.flatMap((entry) => entry.changes ?? []).filter((change) => change.state === "pending").length);
  let authors = $derived([...new Set(review.map((entry) => entry.author))].join(", "));

  const STATES: Record<ChangeState, string> = {
    pending: "Not decided",
    accepted: "Accepted",
    reverted: "Reverted",
    edited: "Edited since",
    later: "Changed again below",
    gone: "No longer in the file",
  };

  const send = (command: string, entry?: number, change?: number) => (problem = edit({ command, entry, change }) ?? "");
</script>

<section class="changes" aria-label="AI changes">
  <p role="status"><strong>This file has AI changes that are not reviewed yet, by {authors}.</strong>
    {waiting === 0 ? "Every change is decided." : `${waiting} still to decide.`} Changed items are marked AI on the drawing and in the tables.</p>
  <p>
    <button type="button" disabled={locked || waiting === 0} onclick={() => send("review.accept")}>Accept all</button>
    <button type="button" disabled={locked || waiting > 0} onclick={() => send("review.done")}>Mark reviewed</button>
  </p>
  {#if problem}<p class="problem" role="alert">{problem}</p>{/if}
  <div class="list">
    {#each review as entry (entry.entry)}
      <h3>{entry.author}{entry.at ? `, ${entry.at.slice(0, 16).replace("T", " ")} UTC` : ""}</h3>
      <p class="note">{entry.summary}</p>
      {#if !entry.changes}
        <p>This revision did not record which fields it changed, so check the inputs themselves.</p>
      {:else if entry.changes.length === 0}
        <p>No value changed.</p>
      {:else}
        <ul>
          {#each entry.changes as item (item.change)}
            <li data-state={item.state}>
              <strong>{item.title}</strong> <span class="state">{STATES[item.state]}</span>
              {#each item.lines.slice(0, 6) as line (line)}<br />{line}{/each}
              {#if item.lines.length > 6}<details><summary>{item.lines.length - 6} more</summary>{#each item.lines.slice(6) as line (line)}{line}<br />{/each}</details>{/if}
              <span class="actions">
                {#if item.state === "pending"}<button type="button" disabled={locked} onclick={() => send("review.accept", entry.entry, item.change)}>Accept</button>{/if}
                {#if item.state !== "gone" && item.state !== "reverted"}<button type="button" disabled={locked} onclick={() => onedit(item.target)}>Edit</button>
                  <button type="button" disabled={locked} onclick={() => send("review.revert", entry.entry, item.change)}>Revert</button>{/if}
              </span>
            </li>
          {/each}
        </ul>
      {/if}
    {/each}
  </div>
</section>

<style>
  .changes { padding: 0.6rem 0.75rem; border: 2px dashed #6b3fa0; border-radius: 0.35rem; background: #f6f1fb; }
  .changes > p { margin: 0 0 0.4rem; }
  h3 { margin: 0.6rem 0 0.2rem; }
  .note { margin: 0; }
  .list { max-height: 18rem; overflow-y: auto; }
  ul { margin: 0; padding: 0; list-style: none; }
  li { padding: 0.35rem 0; border-top: 1px solid #d6c8e6; overflow-wrap: anywhere; }
  .state { color: #53307d; font-size: 0.85rem; }
  .actions { display: block; margin-top: 0.25rem; }
</style>
