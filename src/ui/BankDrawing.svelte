<!-- SPDX-License-Identifier: GPL-3.0-only -->
<script lang="ts">
  /**
   * The bank to scale: concrete, conduits, cables where they rest, cover and
   * center-line dimensions. A conduit is moved by dragging it, or placed by a
   * click. Each drop is one change.
   */
  import { nameTags, resultTags } from "../drawing/result-tags.ts";
  import { concreteCover } from "../engine/geometry.ts";
  import { cableCircles } from "../drawing/cable-circles.ts";
  import { cableTextSize, centerLines as lines, CIRCUIT_COLORS as COLORS, GROUND_COLOR, NEUTRAL_COLOR, showLength, textWidth } from "../drawing/bank-svg.ts";
  import { IN_PER_M, M_PER_IN } from "../engine/units.ts";
  import type { BankLayout } from "../schema/layout.ts";
  import type { LayoutCable } from "../schema/layout.ts";
  import { nextConduit } from "./page-commands.ts";
  import { defaultSnap, snapConduit } from "./snap.ts";

  interface Props {
    layout: BankLayout;
    units: "us" | "si";
    selected: string[];
    blocked: string[];
    /** Conduits that fail the fill or jam check. */
    warned: string[];
    /** What an AI client changed and nobody has reviewed. */
    changed: { conduits: string[]; circuits: string[]; bank: boolean };
    /** Outside diameter of the conduit being placed, or null when none is. */
    placingM: number | null;
    /** Results per conduit: a short label, the full text, and a color when the heat map is on. */
    overlay?: { heat: boolean; ducts: Record<string, { label: string[]; text: string; fill: string | null; over: boolean }> } | null;
    locked: boolean;
    onselect: (id: string, extend?: boolean) => void;
    /** A click beside the conduits. */
    onclear: () => void;
    onmove: (id: string, xM: number, yM: number) => void;
    onplace: (xM: number, yM: number) => void;
    /** Why one cable may not go to a conduit, or null when it may. */
    cableProblem: (cable: LayoutCable, conduitId: string) => string | null;
    onmovecable: (cable: LayoutCable, conduitId: string) => void;
  }
  let { layout, units, selected, blocked, warned, changed, placingM, overlay = null, locked, onselect, onclear, onmove, onplace, cableProblem, onmovecable }: Props = $props();

  let svg = $state<SVGSVGElement | null>(null);
  let drag = $state<{ id: string; dx: number; dy: number; startX: number; startY: number; x: number; y: number; moved: boolean } | null>(null);
  /** One cable on its way to another conduit, with what each conduit would answer. */
  let carry = $state<{ cable: LayoutCable; from: string; x: number; y: number; px: number; py: number; startX: number; startY: number; moved: boolean; answers: Record<string, string | null> } | null>(null);
  let ghost = $state<{ x: number; y: number } | null>(null);

  let width = $derived((layout.envelope?.widthM ?? 0.6) * IN_PER_M);
  let height = $derived((layout.envelope?.heightM ?? 0.6) * IN_PER_M);
  let span = $derived(Math.max(width, height));
  let text = $derived(span * 0.03);

  let pad = $derived(span * 0.17);
  let conduits = $derived(layout.conduits.map((conduit) => (drag?.id === conduit.id ? { ...conduit, xM: drag.x, yM: drag.y } : conduit)));
  /** Room for a conduit or cable laid beside the concrete. */
  let out = $derived({
    left: Math.max(0, ...conduits.map((c) => -(c.xM - c.outerDiameterM / 2) * IN_PER_M)),
    right: Math.max(0, ...conduits.map((c) => (c.xM + c.outerDiameterM / 2) * IN_PER_M - width)),
    top: Math.max(0, ...conduits.map((c) => -(c.yM - c.outerDiameterM / 2) * IN_PER_M)),
    low: Math.max(0, ...conduits.map((c) => (c.yM + c.outerDiameterM / 2) * IN_PER_M - height)),
  });
  let notes = $derived([...(layout.drawingNotes ? [layout.drawingNotes] : []), ...(layout.heatNotes ?? [])]);
  /** End of the lines to the conduit spacings, under the concrete. Notes and the lower margin follow it. */
  let under = $derived(height + out.low + pad * 0.62);
  let tapeY = $derived(layout.warningTape?.shown && layout.envelope ? -text * 2.4 : null);
  let viewTop = $derived(Math.min(-pad * 0.7 - out.top, (tapeY ?? 0) - text * 1.8));
  let circuits = $derived([...new Set(layout.conduits.flatMap((conduit) => conduit.circuitIds))]);
  let tags = $derived(resultTags(conduits, Object.fromEntries(Object.entries(overlay?.ducts ?? {}).map(([id, duct]) => [id, duct.label])), text, (conduit) => `${conduit.id}${isChanged(conduit) ? " · AI" : ""}`));
  let names = $derived(nameTags(conduits, text, (conduit) => `${conduit.id}${isChanged(conduit) ? " · AI" : ""}`));
  let covers = $derived(concreteCover({ envelope: layout.noConcrete ? null : layout.envelope, conduits }));
  let columns = $derived(lines(conduits.map((conduit) => conduit.xM)));
  let rows = $derived(lines(conduits.map((conduit) => conduit.yM)));
  /** The line of the row spacings, right of the concrete and clear of the cover written there. */
  let beside = $derived(Math.max(width + out.right + pad * 0.5, width + text * 0.8 + textWidth(covers.filter((cover) => cover.face === "right").map((cover) => show(cover.coverM * IN_PER_M)), text)));
  let viewRight = $derived(Math.max(
    pad * ((layout.warningTape?.shown || (layout.bareGrounds?.length ?? 0) > 0 || out.right > 0) ? 1.8 : 1),
    beside - width - out.right + text * 0.8 + textWidth(rows.slice(1).map((y, i) => show(y - rows[i]!)), text),
  ));

  function isChanged(conduit: { id: string; circuitIds: string[] }): boolean {
    return changed.conduits.includes(conduit.id) || conduit.circuitIds.some((id) => changed.circuits.includes(id));
  }

  function show(inches: number): string {
    return showLength(inches, units);
  }

  function color(circuitId: string | null): string {
    return circuitId ? COLORS[circuits.indexOf(circuitId) % COLORS.length]! : "#6a635a";
  }

  function at(event: PointerEvent): { x: number; y: number } | null {
    const matrix = svg?.getScreenCTM();
    if (!matrix) return null;
    const point = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());
    return { x: point.x * M_PER_IN, y: point.y * M_PER_IN };
  }

  function press(event: PointerEvent, id: string) {
    if (placingM != null || event.button !== 0) return;
    onselect(id, event.shiftKey);
    const point = at(event);
    const conduit = layout.conduits.find((item) => item.id === id);
    if (locked || !point || !conduit) return;
    svg?.setPointerCapture(event.pointerId);
    drag = { id, dx: conduit.xM - point.x, dy: conduit.yM - point.y, startX: event.clientX, startY: event.clientY, x: conduit.xM, y: conduit.yM, moved: false };
  }

  function pressCable(event: PointerEvent, conduitId: string, cable: LayoutCable) {
    // A 3/C cable cannot be split, so it moves with its conduit.
    if (placingM != null || event.button !== 0 || locked || !cable.ref) return;
    const point = at(event);
    if (!point) return;
    event.stopPropagation();
    onselect(conduitId);
    svg?.setPointerCapture(event.pointerId);
    const answers = Object.fromEntries(layout.conduits.filter((item) => item.id !== conduitId).map((item) => [item.id, cableProblem(cable, item.id)]));
    carry = { cable, from: conduitId, x: point.x, y: point.y, px: event.clientX, py: event.clientY, startX: event.clientX, startY: event.clientY, moved: false, answers };
  }

  let over = $derived.by(() => {
    if (!carry?.moved) return null;
    const { x, y } = carry;
    return layout.conduits.find((item) => Math.hypot(item.xM - x, item.yM - y) <= item.outerDiameterM / 2)?.id ?? null;
  });
  let refusal = $derived(carry && over && over !== carry.from ? carry.answers[over] ?? null : null);

  function move(event: PointerEvent) {
    const point = at(event);
    if (!point) return;
    if (carry) {
      const moved = carry.moved || Math.hypot(event.clientX - carry.startX, event.clientY - carry.startY) >= 4;
      carry = { ...carry, x: point.x, y: point.y, px: event.clientX, py: event.clientY, moved };
      return;
    }
    if (placingM != null) {
      const spot = snapConduit({ xM: point.x, yM: point.y }, placingM, layout.conduits, defaultSnap(units));
      ghost = { x: spot.xM, y: spot.yM };
      return;
    }
    if (!drag) return;
    // A click that shakes by a pixel or two is not a move.
    if (!drag.moved && Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY) < 4) return;
    const conduit = layout.conduits.find((item) => item.id === drag!.id)!;
    const others = layout.conduits.filter((item) => item.id !== conduit.id);
    const spot = snapConduit({ xM: point.x + drag.dx, yM: point.y + drag.dy }, conduit.outerDiameterM, others, defaultSnap(units));
    drag = { ...drag, x: spot.xM, y: spot.yM, moved: true };
  }

  function release() {
    if (carry) {
      const { cable, from } = carry;
      const to = over;
      carry = null;
      if (to && to !== from) onmovecable(cable, to);
      return;
    }
    const done = drag;
    drag = null;
    if (!done?.moved) return;
    const conduit = layout.conduits.find((item) => item.id === done.id);
    if (conduit && (conduit.xM !== done.x || conduit.yM !== done.y)) onmove(done.id, done.x, done.y);
  }

  function place(event: PointerEvent) {
    if (placingM == null || event.button !== 0) return;
    move(event);
    if (ghost) onplace(ghost.x, ghost.y);
    ghost = null;
  }

  /** Whether the press began beside the conduits. A drag also ends in a click on the drawing, and that one keeps the selection. */
  let beganBeside = false;

  function noteStart(event: PointerEvent) {
    beganBeside = placingM == null && event.button === 0 && !(event.target as Element).closest("[data-conduit]");
  }

  /** At the click, not the press, so that a value still being typed in the side panel is entered first. */
  function clearBeside() {
    if (beganBeside) onclear();
    beganBeside = false;
  }

  /** The one conduit that Tab reaches. The arrow keys go on from there. */
  let reached = $state("");
  let stop = $derived([reached, selected[0], layout.conduits[0]?.id].find((id) => layout.conduits.some((item) => item.id === id)));

  function key(event: KeyboardEvent, id: string) {
    if (event.key.startsWith("Arrow")) {
      event.preventDefault();
      const next = nextConduit(layout.conduits, id, event.key);
      if (next) svg?.querySelector<SVGGElement>(`[data-conduit="${CSS.escape(next)}"]`)?.focus();
      return;
    }
    if (event.key !== "Enter" && event.key !== " ") return;
    event.preventDefault();
    onselect(id);
  }

  function escape(event: KeyboardEvent) {
    if (event.key === "Escape") drag = carry = null;
  }
</script>

<svelte:window onkeydown={escape} />

{#snippet resultTag(conduit: BankLayout["conduits"][number], cx: number, top: number)}
  {@const lines = tags.lines[conduit.id] ?? []}
  {@const size = tags.size}
  {#each lines as line, i (i)}
    <text x={cx} y={top - size * (0.25 + 1.1 * (lines.length - 1 - i))} font-size={size} text-anchor="middle" class="tag">{line}</text>
  {/each}
{/snippet}

{#snippet tag(conduit: BankLayout["conduits"][number], cx: number, top: number)}
  {@const lines = names.lines[conduit.id] ?? []}
  {#each lines as line, i (i)}
    <text x={cx} y={top - names.size * (0.25 + 1.1 * (lines.length - 1 - i))} font-size={names.size} text-anchor="middle" class="tag">{line}</text>
  {/each}
{/snippet}

<!-- svelte-ignore a11y_no_static_element_interactions, a11y_click_events_have_key_events -->
<svg
  bind:this={svg}
  viewBox={`${-pad - out.left} ${viewTop} ${width + pad + viewRight + out.left + out.right} ${under + text * (1 + 1.1 * notes.length) - viewTop}`}
  class:placing={placingM != null}
  aria-label={`Cross-section of ${layout.name}. The arrow keys move between conduits.`}
  onpointermove={move}
  onpointerup={release}
  onpointercancel={() => (drag = carry = null)}
  onpointerdowncapture={noteStart}
  onpointerdown={place}
  onclick={clearBeside}
  onpointerleave={() => (ghost = null)}
>
  {#if layout.envelope}
    <rect x="0" y="0" {width} {height} class="concrete" class:earth={layout.noConcrete} class:changed={changed.bank} />
    <text x={width / 2} y={-text * 0.7} font-size={text} text-anchor="middle">
      {layout.variant === "reinforced" ? "Reinforced · " : ""}{layout.noConcrete ? "In earth, no concrete · outline top" : "Top"} at {show(layout.envelope.topDepthM * IN_PER_M)} {units === "us" ? "in" : "mm"} · {layout.noConcrete ? "outline" : "concrete"} {show(width)} × {show(height)}{changed.bank ? " · AI" : ""}
    </text>
  {/if}

  {#if layout.variant === "reinforced" && layout.cage && !layout.hideRebar}
    <rect x={layout.cage.x0M * IN_PER_M} y={layout.cage.y0M * IN_PER_M} width={(layout.cage.x1M - layout.cage.x0M) * IN_PER_M} height={(layout.cage.y1M - layout.cage.y0M) * IN_PER_M} class="tie" />
    {#each layout.bars ?? [] as bar (bar.id)}
      <circle data-bar={bar.id} cx={bar.xM * IN_PER_M} cy={bar.yM * IN_PER_M} r={(bar.diameterM / 2) * IN_PER_M} class="bar" />
    {/each}
  {/if}

  {#each columns as x, i (x)}
    <line x1={x} x2={x} y1={height * 0.98} y2={under} class="extension" />
    {#if i > 0}
      <line x1={columns[i - 1]} x2={x} y1={height + out.low + pad * 0.5} y2={height + out.low + pad * 0.5} class="dimension" />
      <text x={(columns[i - 1]! + x) / 2} y={height + out.low + pad * 0.5 - text * 0.35} font-size={text} text-anchor="middle">{show(x - columns[i - 1]!)}</text>
    {/if}
  {/each}
  {#each rows as y, i (y)}
    <line x1={width * 0.98} x2={beside + pad * 0.12} y1={y} y2={y} class="extension" />
    {#if i > 0}
      <line x1={beside} x2={beside} y1={rows[i - 1]} y2={y} class="dimension" />
      <text x={beside + text * 0.3} y={(rows[i - 1]! + y) / 2 + text * 0.35} font-size={text}>{show(y - rows[i - 1]!)}</text>
    {/if}
  {/each}

  {#each conduits as conduit (conduit.id)}
    {@const cx = conduit.xM * IN_PER_M}
    {@const cy = conduit.yM * IN_PER_M}
    {@const r = (conduit.outerDiameterM / 2) * IN_PER_M}
    <g
      role="button"
      tabindex={conduit.id === stop ? 0 : -1}
      onfocus={() => (reached = conduit.id)}
      data-conduit={conduit.id}
      aria-label={`Conduit ${conduit.id}${conduit.circuitIds.length ? `, holds ${conduit.contents.join(", ")}` : conduit.purpose ? `, empty, reserved for ${conduit.purpose}` : ", empty"}${warned.includes(conduit.id) ? ", fill or jam warning" : ""}${isChanged(conduit) ? ", AI change not reviewed" : ""}${overlay?.ducts[conduit.id] ? `. ${overlay.ducts[conduit.id]!.text}` : ""}`}
      aria-pressed={selected.includes(conduit.id)}
      class="conduit"
      class:selected={selected.includes(conduit.id)}
      class:allowed={carry?.moved && carry.answers[conduit.id] === null}
      class:refused={carry?.moved && carry.answers[conduit.id] != null}
      class:warned={warned.includes(conduit.id)}
      class:changed={isChanged(conduit)}
      class:blocked={blocked.includes(conduit.id)}
      class:over={overlay?.ducts[conduit.id]?.over}
      onpointerdown={(event) => press(event, conduit.id)}
      onkeydown={(event) => key(event, conduit.id)}
    >
      {#if overlay?.ducts[conduit.id]}<title>{overlay.ducts[conduit.id]!.text}</title>{/if}
      <circle {cx} {cy} {r} class="wall" class:earth={conduit.buried} />
      {#if !conduit.buried || overlay?.ducts[conduit.id]?.fill}<circle {cx} {cy} r={(conduit.innerDiameterM / 2) * IN_PER_M} class="bore" style:fill={overlay?.ducts[conduit.id]?.fill} />{/if}
      {#each conduit.cables as cable (cable.id)}
        {#if cable.center}
          {@const x = cx + cable.center.xM * IN_PER_M}
          {@const y = cy + cable.center.yM * IN_PER_M}
          {@const cr = (cable.diameterM / 2) * IN_PER_M}
          <circle data-cable={cable.kind} cx={x} cy={y} r={cr} onpointerdown={(event) => pressCable(event, conduit.id, cable)} fill={overlay?.heat ? "#fff" : cable.kind === "ground" ? GROUND_COLOR : cable.kind === "neutral" ? NEUTRAL_COLOR : color(cable.circuitId)} class="cable" class:loose={cable.ref != null && !locked} />
          {#if cable.section}
            <g data-cable-parts={cable.label}>
              {#if !overlay}<title>{cable.section.note}</title>{/if}
              {#each cableCircles(cable.section, overlay?.heat === true) as part, i (i)}
                <circle data-part={part.part} cx={x + part.xM * IN_PER_M} cy={y + part.yM * IN_PER_M} r={part.radiusM * IN_PER_M} fill={part.fill} stroke={part.stroke ?? "#1c1915"} class="part" />
              {/each}
            </g>
          {/if}
          {#if cable.kind !== "multiconductor"}
            <text {x} y={y + cr * 0.35} font-size={cableTextSize(cr, cable.label)} text-anchor="middle" class:light={cable.kind !== "neutral" && !overlay?.heat}>{cable.label}</text>
          {/if}
        {/if}
      {/each}
      {#if !overlay}{@render tag(conduit, cx, cy - r)}{/if}
      {#if isChanged(conduit)}<circle {cx} {cy} r={r * 1.08} class="change" />{/if}
    </g>
  {/each}

  {#each covers as cover (cover.face)}
    {@const conduit = conduits.find((item) => item.id === cover.conduitId)!}
    {@const cx = conduit.xM * IN_PER_M}
    {@const cy = conduit.yM * IN_PER_M}
    {@const r = (conduit.outerDiameterM / 2) * IN_PER_M}
    {@const gap = cover.coverM * IN_PER_M}
    {#if cover.face === "left" || cover.face === "right"}
      {@const from = cover.face === "left" ? 0 : cx + r}
      <line x1={from} x2={from + gap} y1={cy} y2={cy} class="dimension" />
      <text data-cover={cover.face} x={cover.face === "left" ? -text * 0.4 : width + text * 0.4} y={cy - text * 0.4} font-size={text} text-anchor={cover.face === "left" ? "end" : "start"}>{show(gap)}</text>
    {:else if cover.face === "top"}
      <!-- Beside the concrete, clear of the conduit names. -->
      <line x1={-text * 0.9} x2={cx} y1={gap} y2={gap} class="extension" />
      <line x1={-text * 0.9} x2="0" y1="0" y2="0" class="extension" />
      <line x1={-text * 0.6} x2={-text * 0.6} y1="0" y2={gap} class="dimension" />
      <text data-cover="top" x={-text * 1.1} y={gap / 2 + text * 0.35} font-size={text} text-anchor="end">{show(gap)}</text>
    {:else}
      {@const from = cy + r}
      <line x1={cx + r * 0.6} x2={cx + r * 0.6} y1={from} y2={from + gap} class="dimension" />
      <text data-cover={cover.face} x={cx + r * 0.6 - text * 0.3} y={from + gap / 2 + text * 0.35} font-size={text} text-anchor="end">{show(gap)}</text>
    {/if}
  {/each}

  {#each overlay ? conduits : [] as conduit (conduit.id)}
    {@render resultTag(conduit, conduit.xM * IN_PER_M, (conduit.yM - conduit.outerDiameterM / 2) * IN_PER_M)}
  {/each}

  {#each layout.bareGrounds ?? [] as ground (ground.id)}
    {@const cx = ground.xM * IN_PER_M}
    {@const cy = ground.yM * IN_PER_M}
    {@const r = (ground.diameterM / 2) * IN_PER_M}
    <circle data-bare-ground={ground.id} {cx} {cy} {r} class="bare" />
    <text x={cx} y={cy < height * 0.25 ? cy + r + text * 0.9 : cy - r - text * 0.45} font-size={text * 0.75} text-anchor="middle">{ground.id} 0 A</text>
  {/each}
  {#if tapeY != null}
    <line x1="0" x2={width} y1={tapeY} y2={tapeY} class="tape" />
    <text x="0" y={tapeY - text * 0.35} font-size={text * 0.75}>Warning tape {show((layout.warningTape?.depthM ?? 0) * IN_PER_M)} {units === "us" ? "in" : "mm"} below grade</text>
  {/if}
  {#each notes as note, i (i)}
    <text x="0" y={under + text * (1.4 + 1.1 * i)} font-size={text * 0.8}>{note}</text>
  {/each}
  {#if carry?.moved}
    <circle cx={carry.x * IN_PER_M} cy={carry.y * IN_PER_M} r={(carry.cable.diameterM / 2) * IN_PER_M} class="ghost" />
  {/if}
  {#if ghost && placingM != null}
    <circle cx={ghost.x * IN_PER_M} cy={ghost.y * IN_PER_M} r={(placingM / 2) * IN_PER_M} class="ghost" />
    <text x={ghost.x * IN_PER_M} y={ghost.y * IN_PER_M} font-size={text} text-anchor="middle">{show(ghost.x * IN_PER_M)}, {show(ghost.y * IN_PER_M)}</text>
  {/if}
</svg>
{#if carry && refusal}<div class="refusal" role="status" style:left="{carry.px + 14}px" style:top="{carry.py + 14}px">{refusal}</div>{/if}

<style>
  svg { display: block; width: 100%; max-height: 34rem; background: #faf8f3; border: 1px solid #c9c0b2; border-radius: 0.4rem; user-select: none; }
  .placing { cursor: crosshair; }
  rect.earth, circle.earth { fill: none; stroke-dasharray: 0.6 0.4; }
  text { fill: #1c1915; pointer-events: none; font-variant-numeric: tabular-nums; }
  text.light { fill: #fff; }
  .concrete { fill: #e7e1d6; stroke: #1c1915; vector-effect: non-scaling-stroke; }
  .conduit { cursor: grab; outline: none; touch-action: none; }
  .wall { fill: #c9c0b2; stroke: #1c1915; vector-effect: non-scaling-stroke; }
  .bore { fill: #fff; stroke: #8a8175; vector-effect: non-scaling-stroke; }
  .cable { stroke: #1c1915; stroke-width: 0.75; vector-effect: non-scaling-stroke; }
  .part { stroke-width: 0.5; vector-effect: non-scaling-stroke; }
  .selected .wall, .conduit:focus-visible .wall { stroke: #1f5a7a; stroke-width: 3; }
  .warned .wall { fill: #f2cf7a; stroke: #8a5a00; stroke-width: 3; }
  .over .wall { stroke: #a11d1d; stroke-width: 4; }
  .blocked .wall { fill: #e9b3ab; stroke: #a11d1d; stroke-width: 3; }
  .change { fill: none; stroke: #6b3fa0; stroke-width: 3; stroke-dasharray: 6 3; vector-effect: non-scaling-stroke; pointer-events: none; }
  .concrete.changed { stroke: #6b3fa0; stroke-width: 3; stroke-dasharray: 6 3; }
  .loose { cursor: grab; }
  .loose:hover { stroke-width: 2.5; }
  .allowed .wall { fill: #bfe0c4; stroke: #1f6a34; stroke-width: 3; }
  .refused { opacity: 0.45; }
  .refusal { position: fixed; z-index: 5; max-width: 20rem; padding: 0.45rem 0.6rem; border-radius: 0.3rem; background: #1c1915; color: #fff; font-size: 0.85rem; pointer-events: none; }
  .dimension { stroke: #1c1915; stroke-width: 1; vector-effect: non-scaling-stroke; }
  .extension { stroke: #8a8175; stroke-dasharray: 4 3; vector-effect: non-scaling-stroke; }
  .ghost { fill: #1f5a7a33; stroke: #1f5a7a; vector-effect: non-scaling-stroke; pointer-events: none; }
  .tag { font-weight: 650; paint-order: stroke; stroke: #e7e1d6; stroke-width: 4; vector-effect: non-scaling-stroke; }
  .bar { fill: #5a4632; stroke: #1c1915; vector-effect: non-scaling-stroke; }
  .tie { fill: none; stroke: #5a4632; vector-effect: non-scaling-stroke; }
  .bare { fill: #4d8b57; stroke: #1c1915; vector-effect: non-scaling-stroke; }
  .tape { stroke: #c45c12; stroke-width: 2; stroke-dasharray: 6 3; vector-effect: non-scaling-stroke; }
</style>
