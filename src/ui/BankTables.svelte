<!-- SPDX-License-Identifier: GPL-3.0-only -->
<script lang="ts">
  import type { SizeSet } from "../library/size-set.ts";
  /** Positions, conduits, circuits and cables under the drawing. Core spec section 9. */
  import type { CommandRequest } from "../commands/dispatch.ts";
  import type { DuctCheck } from "../library/duct-checks.ts";
  import type { ConduitType } from "../library/conduits.ts";
  import type { BankLayout, Raw } from "../schema/layout.ts";
  import type { Selection } from "./model.ts";
  import SpreadsheetTable from "./SpreadsheetTable.svelte";
  import { footnoteFor, rowsFor, TABLE_KINDS, type OwnCable, type TableKind } from "./tables/rows.ts";
  import type { DryRun, SheetContext } from "./tables/sheet.ts";

  interface Props {
    bankId: string;
    conduits: Raw[];
    circuits: Raw[];
    layout: BankLayout;
    units: "us" | "si";
    locked: boolean;
    drawing: Selection | null;
    /** What an AI client changed and nobody has reviewed. */
    changed: { conduits: string[]; circuits: string[] };
    unvalidatedPaths: string[];
    /** The project's own cable rows. */
    ownCables: OwnCable[];
    /** Built-in conduit types and the project's own. */
    conduitTypes: readonly ConduitType[];
    sizeSet: SizeSet;
    /** Fill and jam of each conduit. */
    checks: DuctCheck[];
    dryRun: DryRun;
    commit: (commands: CommandRequest[], summary: string) => string | null;
    ondrawing: (selection: Selection | null) => void;
  }
  let { bankId, conduits, circuits, layout, units, locked, drawing, changed, unvalidatedPaths, ownCables, conduitTypes, sizeSet, checks, dryRun, commit, ondrawing }: Props = $props();

  let kind = $state<TableKind>("positions");
  let ctx = $derived<SheetContext>({ bankId, conduits, circuits, conduitIds: layout.conduits.map((item) => item.id), ownCables, conduitTypes, sizeSet, units });
  let footnote = $derived(footnoteFor(kind, conduits, circuits, units));
  let rows = $derived(rowsFor(kind, { conduits, circuits, layout, units, unvalidatedPaths, ownCables, conduitTypes, checks }));
</script>

<section class="tables" aria-label="Bank tables">
  <h2>Tables</h2>
  <div class="tabs">
    {#each TABLE_KINDS as item (item.id)}
      <button type="button" class:pressed={kind === item.id} aria-pressed={kind === item.id} onclick={() => (kind = item.id)}>{item.label}</button>
    {/each}
  </div>
  {#key `${bankId}|${kind}`}
    <SpreadsheetTable {kind} {rows} {units} {locked} {ctx} {drawing} changed={kind === "circuits" || kind === "cables" ? changed.circuits : changed.conduits} {circuits} {dryRun} {commit} {ondrawing} />
{#if footnote}<p class="note">{footnote}</p>{/if}
  {/key}
</section>

<style>
  .tabs { display: flex; flex-wrap: wrap; gap: 0.35rem; margin: 0.35rem 0; }
  .pressed { background: #1c1915; color: #f4f1ea; border-color: #1c1915; }
</style>
