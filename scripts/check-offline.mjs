// SPDX-License-Identifier: GPL-3.0-only
import { readFileSync } from "node:fs";

const html = readFileSync("dist/duc-tool.html", "utf8");
// XML namespace names, used as text by the drawing code and never requested. Only these exact quoted strings are exempt.
// The two Support / Donate addresses in the About panel are plain links that open only when they are followed.
const checked = html.replace(/(["'`])(?:http:\/\/www\.w3\.org\/(?:1999\/xhtml|1999\/xlink|2000\/svg)|https:\/\/x\.com\/kevinharbn|https:\/\/buymeacoffee\.com\/DUCTool)\1/g, "");
const banned = [/https?:\/\//i, /\bfetch\s*\(/, /XMLHttpRequest/, /WebSocket/, /unpkg|jsdelivr|cdnjs|googleapis/i];
const hits = banned.filter((pattern) => pattern.test(checked)).map(String);
if (hits.length > 0) {
  console.error(`duc-tool.html failed the offline check: ${hits.join(", ")}`);
  process.exit(1);
}
if (!html.includes("IEC-style, unverified")) {
  console.error("duc-tool.html does not label IEC-style, unverified.");
  process.exit(1);
}
console.log(`duc-tool.html is self-contained (${html.length} bytes).`);
