<!-- SPDX-License-Identifier: GPL-3.0-only -->
<script lang="ts">
  const spec = "Core Specification v1.0";
  const license = "GPL-3.0-only";
</script>

<main>
  <p class="kicker">M3 Electrical and I&amp;C</p>
  <h1>DUC Tool</h1>
  <p class="expansion">Ductbank Underground Cable Tool</p>
  <p>
    Offline single-file shell. No accounts, no telemetry, and this page does not
    call the network. Calculations in this build run through the headless engine,
    not on this screen.
  </p>
  <dl>
    <div>
      <dt>Spec</dt>
      <dd>{spec}</dd>
    </div>
    <div>
      <dt>Licence</dt>
      <dd>{license}</dd>
    </div>
    <div>
      <dt>Default method</dt>
      <dd>Neher-McGrath</dd>
    </div>
    <div>
      <dt>Other method</dt>
      <dd>IEC-style, unverified — not calculated in this build</dd>
    </div>
  </dl>
  <p class="note">
    Run a bank with <code>node dist-cli/run-bank.js &lt;file.dbank.json&gt;</code>.
    The input shape is the commented example under <code>docs/examples/</code>.
  </p>
</main>

<style>
  :global(body) {
    margin: 0;
    background: #f4f1ea;
    color: #1c1915;
    font: 18px/1.45 "Segoe UI", sans-serif;
  }
  main {
    max-width: 40rem;
    margin: 0 auto;
    padding: 3rem 1.25rem 4rem;
  }
  .kicker {
    letter-spacing: 0.08em;
    text-transform: uppercase;
    font-size: 0.75rem;
    margin: 0 0 0.5rem;
  }
  h1 {
    font-size: 2.5rem;
    line-height: 1;
    margin: 0;
  }
  .expansion {
    margin: 0.4rem 0 1.25rem;
    font-size: 1.15rem;
  }
  dl {
    display: grid;
    gap: 0.75rem;
    margin: 1.5rem 0;
  }
  dl div {
    display: grid;
    grid-template-columns: 9rem 1fr;
    gap: 0.75rem;
  }
  dt {
    font-weight: 650;
  }
  dd {
    margin: 0;
  }
  code {
    font-family: ui-monospace, monospace;
    font-size: 0.9em;
  }
  .note {
    padding-top: 0.5rem;
  }
</style>
