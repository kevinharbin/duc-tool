<!-- SPDX-License-Identifier: GPL-3.0-only -->
<script lang="ts">
  import type { HelpKey } from "../library/help.ts";

  /** One entry box. It commits on change or blur, and keeps refused text on screen with the reason. */
  interface Props {
    label: string;
    /** Tooltip. Every input has one. */
    tip: HelpKey;
    value: string;
    /** Returns the reason when the entry is refused, or null when it is accepted. */
    oncommit: (text: string) => string | null;
    hint?: string;
    /** Grey text in an empty box. It is not a value. */
    placeholder?: string;
    /** Where the value came from. */
    origin?: string;
    numeric?: boolean;
    disabled?: boolean;
    hideLabel?: boolean;
  }
  let { label, tip, value, oncommit, hint = "", placeholder = "", origin = "", numeric = true, disabled = false, hideLabel = false }: Props = $props();

  let problem = $state("");

  function commit(event: Event) {
    const input = event.currentTarget as HTMLInputElement;
    if (input.value.trim() === value.trim()) {
      problem = "";
      return;
    }
    problem = oncommit(input.value.trim()) ?? "";
  }

  function sync(node: HTMLInputElement, next: string) {
    const apply = (text: string) => {
      node.value = text;
      problem = "";
    };
    node.value = next;
    return { update: apply };
  }
</script>

<label class="field" data-tip={tip}>
  <span class:sr={hideLabel}><span class="tip">{label}</span>{#if origin}{" "}<span class="origin">{origin}</span>{/if}</span>
  <input use:sync={value} inputmode={numeric ? "decimal" : "text"} {placeholder} {disabled} aria-invalid={problem ? "true" : "false"} onchange={commit} />
  {#if problem}<span class="problem" role="alert">{problem}</span>
  {:else if hint}<span class="hint">{hint}</span>{/if}
</label>

<style>
  .field { display: grid; gap: 0.15rem; font-size: 0.9rem; }
  input { font: inherit; width: 100%; min-width: 0; padding: 0.3rem 0.45rem; border: 1px solid #a99f8f; border-radius: 0.3rem; background: #fff; color: inherit; }
  input[aria-invalid="true"] { border-color: #a11d1d; }
  .origin { color: #57514a; font-size: 0.78rem; }
  .problem { color: #a11d1d; }
  .hint { color: #57514a; font-size: 0.82rem; }
  .sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
</style>
