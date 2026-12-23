// SPDX-License-Identifier: GPL-3.0-only
/** Hands a report page to the browser's print dialog, which saves it as PDF. Core spec section 10. */

const ROOT = "print-report";
/** The report is only on paper, and the app only on screen. */
const SWITCH = `@media screen { #${ROOT} { display: none; } } @media print { body { margin: 0; padding: 0; background: #fff; } body > :not(#${ROOT}) { display: none !important; } }`;

let restore: (() => void) | null = null;

/** The PDF is named after the page title, so the title is the report's until printing ends. */
export function printReport(report: { title: string; html: string }): void {
  restore?.();
  const page = new DOMParser().parseFromString(report.html, "text/html");
  const root = document.createElement("div");
  root.id = ROOT;
  const style = document.createElement("style");
  style.textContent = SWITCH;
  root.append(style, ...Array.from(page.querySelectorAll("style")), ...Array.from(page.body.childNodes));
  const title = document.title;
  restore = () => {
    window.removeEventListener("afterprint", done);
    root.remove();
    document.title = title;
    restore = null;
  };
  const done = () => restore?.();
  document.body.append(root);
  document.title = report.title;
  window.addEventListener("afterprint", done);
  window.print();
}
