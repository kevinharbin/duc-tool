// SPDX-License-Identifier: GPL-3.0-only
import { readFileSync } from "node:fs";

const html = readFileSync("dist/duc-tool.html", "utf8");
// XML namespace names, used as text by the drawing code and never requested. Only these exact quoted strings are exempt.
// The two Support / Donate addresses in the About panel are plain links that open only when they are followed.
const known = html.replace(/(["'`])(?:http:\/\/www\.w3\.org\/(?:1999\/xhtml|1999\/xlink|2000\/svg)|https:\/\/x\.com\/kevinharbn|https:\/\/buymeacoffee\.com\/DUCTool)\1/g, "");
// SheetJS writes XLSX files, and carries the XML namespace names of the spreadsheet formats it knows, one address as text in a template, and its licence text.
const checked = known.replace(/http:\/\/(?:schemas\.openxmlformats\.org\/|schemas\.microsoft\.com\/office\/|purl\.org\/dc\/|purl\.oclc\.org\/ooxml\/|docs\.oasis-open\.org\/ns\/office\/|openoffice\.org\/20\d\d\/|www\.w3\.org\/|sheetjs\.com|www\.apache\.org\/licenses\/|macVmlSchemaUri)|(["'`])https:\/\/sheetjs\.com\/\1/g, "");
// Nothing may be loaded from an address, not even from a known one.
const loads = /(?:\bsrc|\baction|\bsrcset|@import|\burl\()\s*[=(]?\s*\\?["'`]?\s*https?:|<link[^>]+https?:/i;
if (loads.test(html)) {
  console.error("duc-tool.html loads something from the network.");
  process.exit(1);
}
const banned = [/https?:\/\//i, /\bfetch\s*\(/, /XMLHttpRequest/, /WebSocket/, /EventSource/, /sendBeacon/, /unpkg|jsdelivr|cdnjs|googleapis/i];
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
