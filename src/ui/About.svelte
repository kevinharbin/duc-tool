<!-- SPDX-License-Identifier: GPL-3.0-only -->
<script lang="ts">
  /** About panel. Core spec section 9. */
  import { ABOUT } from "../library/help.ts";
  import { SCHEMA_VERSION } from "../schema/parse.ts";

  let dialog = $state<HTMLDialogElement | null>(null);
</script>

<button type="button" onclick={() => dialog?.showModal()}>About</button>
<dialog bind:this={dialog} aria-labelledby="about-title">
  <h2 id="about-title">{ABOUT.name}</h2>
  <p>{ABOUT.expansion}</p>
  <dl>
    <div><dt>App version</dt><dd>{ABOUT.appVersion} (alpha)</dd></div>
    <div><dt>Spec</dt><dd>{ABOUT.specVersion}</dd></div>
    <div><dt>File schema</dt><dd>{SCHEMA_VERSION}</dd></div>
    <div><dt>Licence</dt><dd>{ABOUT.licence}</dd></div>
  </dl>
  <p>{ABOUT.offline}</p>
  <p>{ABOUT.notices}</p>
  <h3>Engineering disclaimer</h3>
  <p><strong>{ABOUT.alphaText}</strong></p>
  <p>{ABOUT.disclaimer}</p>
  <h3>Support / Donate</h3>
  <ul>
    {#each ABOUT.support as item (item.url)}
      <li><a href={item.url} target="_blank" rel="noopener noreferrer">{item.label}</a>. {item.note}</li>
    {/each}
  </ul>
  <p class="note">These links open in a new tab and need a connection. Nothing is loaded from them here.</p>
  <button type="button" onclick={() => dialog?.close()}>Close</button>
</dialog>

<style>
  dialog { max-width: 34rem; padding: 1.25rem 1.5rem; border: 1px solid #a99f8f; border-radius: 0.5rem; color: inherit; }
  dialog::backdrop { background: #1c191566; }
  button { font: inherit; padding: 0.35rem 0.7rem; border: 1px solid #c9c0b2; border-radius: 0.35rem; background: #fff; color: inherit; cursor: pointer; }
  dl { margin: 0.75rem 0; }
  dl div { display: flex; gap: 0.75rem; }
  dt { min-width: 7rem; font-weight: 650; }
  dd { margin: 0; }
  h2 { margin: 0; }
  h3 { margin: 1rem 0 0.25rem; }
  p { margin: 0.35rem 0; }
  ul { margin: 0; padding-left: 1.2rem; }
  a { color: #1f5a7a; }
</style>
