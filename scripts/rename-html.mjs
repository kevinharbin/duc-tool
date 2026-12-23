// SPDX-License-Identifier: GPL-3.0-only
import { readFileSync, renameSync, writeFileSync } from "node:fs";

renameSync("dist/index.html", "dist/duc-tool.html");
// Svelte's dev-error helper embeds a documentation URL. It is never requested.
// Strip it so the file contains no URL.
const html = readFileSync("dist/duc-tool.html", "utf8").replaceAll("https://svelte.dev/e/", "svelte-error:");
// The licences of bundled libraries go with every copy, and the HTML file is the only thing people receive.
const notices = readFileSync("THIRD_PARTY_NOTICES.md", "utf8");
if (notices.includes("--")) throw new Error("THIRD_PARTY_NOTICES.md holds '--', which cannot go in an HTML comment.");
// At the end, so the character set declaration stays within the first bytes of the file.
const end = html.lastIndexOf("</html>");
writeFileSync("dist/duc-tool.html", `${html.slice(0, end)}<!--\n${notices}-->\n${html.slice(end)}`);
