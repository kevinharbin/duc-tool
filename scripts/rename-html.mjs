// SPDX-License-Identifier: GPL-3.0-only
import { readFileSync, renameSync, writeFileSync } from "node:fs";

renameSync("dist/index.html", "dist/duc-tool.html");
// Svelte's dev-error helper embeds a documentation URL. It is never requested.
// Strip it so the file contains no URL.
const html = readFileSync("dist/duc-tool.html", "utf8").replaceAll("https://svelte.dev/e/", "svelte-error:");
writeFileSync("dist/duc-tool.html", html);
