// SPDX-License-Identifier: GPL-3.0-only
/**
 * Print layout of the report, for Letter paper. Core spec section 10.
 * The running header is the head of one table around the whole report, because
 * that is what both Edge and Firefox repeat on each page. Page numbers are
 * page-margin text, which a browser without that feature leaves out.
 */

export const REPORT_STYLE = `
@page { size: Letter; margin: 0.5in 0.6in 0.6in; @bottom-right { content: "Page " counter(page) " of " counter(pages); font: 8pt Arial, Helvetica, sans-serif; color: #1c1915; } }
.duc-report { font: 9pt/1.35 Arial, Helvetica, sans-serif; color: #1c1915; background: #fff; }
.duc-report + .duc-report { break-before: page; }
.duc-report * { box-sizing: border-box; }
.duc-report table { border-collapse: collapse; width: 100%; background: none; font-variant-numeric: tabular-nums; }
.duc-report .duc-sheet { table-layout: fixed; }
.duc-report .duc-sheet > thead { display: table-header-group; }
.duc-report .duc-sheet > thead > tr > td { padding: 0 0 0.14in; }
.duc-report .duc-sheet > tbody > tr > td { padding: 0; vertical-align: top; }
.duc-report .running { display: flex; gap: 0.2in; justify-content: space-between; border-bottom: 1.5pt solid #1c1915; padding-bottom: 3pt; font-size: 8.5pt; }
.duc-report .running span { overflow-wrap: anywhere; }
.duc-report .running .when { white-space: nowrap; }
.duc-report .alpha { margin: 2pt 0 0; font-size: 8pt; font-weight: bold; }
.duc-report .front { height: 9.2in; display: flex; flex-direction: column; }
.duc-report .front .figure { flex: 1 1 0; min-height: 0; margin: 0.1in 0; }
.duc-report .front .figure svg { width: 100%; height: 100%; }
.duc-report .signoff { font-size: 11pt; padding-top: 0.2in; white-space: nowrap; }
.duc-report .line { display: inline-block; border-bottom: 0.75pt solid #1c1915; width: 2.9in; margin-right: 0.3in; }
.duc-report .line.short { width: 1.5in; margin-right: 0; }
.duc-report h1 { font-size: 18pt; line-height: 1.2; margin: 0 0 0.1in; }
.duc-report h2 { font-size: 12.5pt; line-height: 1.25; margin: 0.22in 0 0.06in; break-after: avoid; }
.duc-report h3 { font-size: 10pt; margin: 0.12in 0 0.04in; break-after: avoid; }
.duc-report p { margin: 0.05in 0; }
.duc-report ul { margin: 0.04in 0; padding-left: 0.2in; }
.duc-report li { margin: 0.02in 0; break-inside: avoid; }
.duc-report .data { margin: 0.04in 0 0.08in; }
.duc-report .data > caption { text-align: left; font-weight: bold; padding: 0 0 0.04in; break-after: avoid; }
.duc-report .data > thead { display: table-header-group; }
.duc-report .data th, .duc-report .data td { border: 0.5pt solid #8a8175; padding: 2pt 4pt; text-align: left; vertical-align: top; white-space: normal; overflow-wrap: break-word; }
.duc-report .data th { font-weight: bold; border-bottom-width: 1pt; }
.duc-report .keep { break-inside: avoid; }
.duc-report .data tr { break-inside: avoid; }
.duc-report .head td { border: 0; padding: 1.5pt 8pt 1.5pt 0; }
.duc-report .head td:first-child { width: 1.2in; font-weight: bold; }
.duc-report .head.wide td:first-child { width: 2.3in; }
/* On the row, because Firefox passes over a break inside a cell. */
.duc-report .duc-sheet > tbody > .new-page { break-before: page; }
.duc-report h1.appendix { break-after: avoid; }
.duc-report .tag { display: block; font-size: 7.5pt; }
.duc-report .example { font-size: 7pt; font-weight: bold; letter-spacing: 0.03em; white-space: nowrap; }
.duc-report .over { font-weight: bold; }
.duc-report .foot { font-size: 8pt; }
.duc-report .comment { white-space: pre-wrap; }
.duc-report .notice { border: 1pt solid #1c1915; padding: 4pt 6pt; font-weight: bold; }
.duc-report .figure { break-inside: avoid; }
.duc-report .figure svg { display: block; width: 100%; max-height: 6.6in; }
.duc-report .legend svg { display: block; width: 4.6in; height: 0.34in; }
`;
