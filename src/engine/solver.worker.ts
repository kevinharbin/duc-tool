// SPDX-License-Identifier: GPL-3.0-only
/**
 * Browser worker entry. Bundled inline so the single-file HTML can open from file://.
 */

import { runSolveJob, type SolveJobMessage } from "./solver-job.ts";

let activeId = 0;
let cancelledId = 0;

addEventListener("message", (event: MessageEvent<SolveJobMessage>) => {
  const message = event.data;
  if (message.type === "cancel") {
    cancelledId = message.id;
    return;
  }
  if (message.type !== "solve") return;
  activeId = message.id;
  cancelledId = 0;
  runSolveJob(
    message,
    (reply) => postMessage(reply),
    () => cancelledId === activeId,
  );
});
