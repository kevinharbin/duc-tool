// SPDX-License-Identifier: GPL-3.0-only
import { readFileSync } from "node:fs";

const html = readFileSync("dist/duc-tool.html", "utf8");
const banned = [/https?:\/\//i, /\bfetch\s*\(/, /XMLHttpRequest/, /WebSocket/, /unpkg|jsdelivr|cdnjs|googleapis/i];
const hits = banned.filter((pattern) => pattern.test(html)).map(String);
if (hits.length > 0) {
  console.error(`duc-tool.html failed the offline check: ${hits.join(", ")}`);
  process.exit(1);
}
if (!html.includes("IEC-style, unverified")) {
  console.error("duc-tool.html does not label IEC-style, unverified.");
  process.exit(1);
}
console.log(`duc-tool.html is self-contained (${html.length} bytes).`);
