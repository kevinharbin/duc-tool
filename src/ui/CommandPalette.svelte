<!-- SPDX-License-Identifier: GPL-3.0-only -->
<script lang="ts">
  /** Every page action in one list that can be searched. Core spec section 9. */
  import { tick } from "svelte";
  import { modal } from "./modal.ts";
  import { findCommands, type PageCommand } from "./page-commands.ts";

  interface Props {
    commands: PageCommand[];
    onclose: () => void;
  }
  let { commands, onclose }: Props = $props();
  let dialog = $state<HTMLDialogElement | null>(null);
  let list = $state<HTMLUListElement | null>(null);
  let text = $state("");
  let at = $state(0);
  let found = $derived(findCommands(commands, text));

  function choose(item: PageCommand | undefined) {
    if (!item || item.disabled) return;
    // Closed first, so the command starts from where the keyboard was. It runs within the key press, which a file dialog needs.
    dialog?.close();
    onclose();
    item.run();
  }

  async function go(to: number) {
    at = Math.max(0, Math.min(found.length - 1, to));
    await tick();
    list?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: "nearest" });
  }

  function key(event: KeyboardEvent) {
    const last = found.length - 1;
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") onclose();
    else if (event.isComposing) return;
    else if (event.key === "ArrowDown") void go(at >= last ? 0 : at + 1);
    else if (event.key === "ArrowUp") void go(at <= 0 ? last : at - 1);
    else if (event.key === "PageDown") void go(at + 8);
    else if (event.key === "PageUp") void go(at - 8);
    else if (event.key === "Enter") choose(found[at]);
    else return;
    event.preventDefault();
  }
</script>

<!-- svelte-ignore a11y_no_noninteractive_element_interactions, a11y_click_events_have_key_events -->
<dialog bind:this={dialog} use:modal aria-label="Commands" oncancel={(event) => { event.preventDefault(); onclose(); }} onclick={(event) => { if (event.target === dialog) onclose(); }}>
  <div class="box">
    <!-- svelte-ignore a11y_autofocus -->
    <input
      autofocus
      type="text"
      data-tip="commandSearch"
      role="combobox"
      aria-label="Search commands"
      aria-expanded="true"
      aria-controls="command-list"
      aria-activedescendant={found[at] ? `command-${found[at]!.id}` : undefined}
      autocomplete="off"
      placeholder="Type to search, such as export or soil"
      value={text}
      oninput={(event) => { text = event.currentTarget.value; void go(0); }}
      onkeydown={key}
    />
    <ul id="command-list" role="listbox" aria-label="Commands" bind:this={list}>
      {#each found as item, i (item.id)}
        <li id={`command-${item.id}`} role="option" aria-selected={i === at} aria-disabled={item.disabled ? "true" : undefined} onclick={() => choose(item)}>
          <span class="group">{item.group}</span><span>{item.label}</span>{#if item.keys}<kbd>{item.keys}</kbd>{/if}
        </li>
      {/each}
    </ul>
    {#if found.length === 0}<p role="status">No command matches.</p>{/if}
    <p class="keys">↑ ↓ to move, Enter to choose, Esc to close. Greyed commands are not available now. On the drawing and in the tables, the arrow keys move between conduits or cells, and Enter selects or edits.</p>
  </div>
</dialog>

<style>
  dialog { width: 36rem; max-width: 94vw; margin-top: 8vh; padding: 0; border: 1px solid #a99f8f; border-radius: 0.5rem; color: inherit; }
  dialog::backdrop { background: #1c191566; }
  .box { padding: 0.75rem; }
  input { font: inherit; width: 100%; padding: 0.45rem 0.6rem; border: 1px solid #a99f8f; border-radius: 0.35rem; }
  ul { list-style: none; margin: 0.5rem 0; padding: 0; max-height: min(24rem, 50vh); overflow: auto; }
  li { display: flex; gap: 0.75rem; align-items: baseline; padding: 0.4rem 0.6rem; border-radius: 0.3rem; cursor: pointer; overflow-wrap: anywhere; }
  li:hover { background: #f0eadf; }
  li[aria-selected="true"] { background: #1c1915; color: #f4f1ea; }
  li[aria-disabled] { opacity: 0.5; cursor: default; }
  .group { flex: 0 0 4.5rem; font-size: 0.85rem; }
  kbd { margin-left: auto; font: inherit; font-size: 0.85rem; white-space: nowrap; }
  p { margin: 0.4rem 0.6rem; }
  .keys { margin: 0; font-size: 0.85rem; color: #57514a; }
</style>
