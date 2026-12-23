<!-- SPDX-License-Identifier: GPL-3.0-only -->
<script lang="ts">
  /**
   * Shows the text for whatever carries data-tip, on hover, tap or keyboard
   * focus. One box serves the whole page. Escape hides it.
   */
  import { HELP, type HelpKey } from "../library/help.ts";

  let text = $state("");
  let place = $state({ left: 0, top: 0 });
  let box = $state<HTMLDivElement | null>(null);
  let owner: HTMLElement | null = null;
  /** Where the label stood when its text was placed. */
  let shownAt = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;

  function show(node: HTMLElement) {
    const next = HELP[node.dataset.tip as HelpKey];
    if (!next) return;
    owner = node;
    shownAt = node.getBoundingClientRect().top;
    text = next;
    // In the top layer, so that it also shows over an open dialog.
    box?.hidePopover?.();
    box?.showPopover?.();
    // The box is measured once its new text is in the page.
    requestAnimationFrame(() => {
      if (!box || owner !== node) return;
      const [target, size] = [node.getBoundingClientRect(), box.getBoundingClientRect()];
      shownAt = target.top;
      // Above the label, so the entry box below it stays clear.
      const top = target.top - size.height - 6;
      place = {
        left: Math.max(8, Math.min(target.left, document.documentElement.clientWidth - size.width - 8)),
        top: top >= 8 ? top : target.bottom + 6,
      };
    });
  }

  function hide() {
    clearTimeout(timer);
    owner = null;
    text = "";
    box?.hidePopover?.();
  }

  function scroll() {
    if (owner && text && Math.abs(owner.getBoundingClientRect().top - shownAt) > 4) hide();
  }

  const tipOf = (target: EventTarget | null) => (target instanceof Element ? target.closest<HTMLElement>("[data-tip]") : null);

  function over(event: PointerEvent) {
    clearTimeout(timer);
    if (event.pointerType === "touch" || (event.target instanceof Node && box?.contains(event.target))) return;
    const node = tipOf(event.target);
    if (node && node === owner) return;
    timer = setTimeout(() => (node ? show(node) : hide()), node ? 350 : 200);
  }

  function focus(event: FocusEvent) {
    clearTimeout(timer);
    const node = tipOf(event.target);
    if (!node) return hide();
    (event.target as Element).setAttribute("aria-describedby", "tooltip");
    show(node);
  }

  function tap(event: MouseEvent) {
    const node = tipOf(event.target);
    if (node) {
      clearTimeout(timer);
      show(node);
    } else if (!(event.target instanceof Node && box?.contains(event.target))) hide();
  }
</script>

<svelte:document onpointerover={over} onfocusin={focus} onclick={tap} onkeydown={(event) => { if (event.key === "Escape") hide(); }} />
<svelte:window onscrollcapture={scroll} />

<div id="tooltip" role="tooltip" popover="manual" class:shown={text !== ""} bind:this={box} style:left="{place.left}px" style:top="{place.top}px">{text}</div>

<style>
  div { inset: auto; margin: 0; border: 0; position: fixed; z-index: 20; visibility: hidden; max-width: min(22rem, calc(100vw - 1rem)); padding: 0.5rem 0.65rem; border-radius: 0.35rem; background: #1c1915; color: #fff; font-size: 0.88rem; line-height: 1.4; box-shadow: 0 2px 10px #0004; }
  .shown { visibility: visible; }
  :global(.tip), :global(legend[data-tip]), :global(.term) { cursor: help; text-decoration: underline dotted #8a8175; text-underline-offset: 0.2em; }
</style>
