// SPDX-License-Identifier: GPL-3.0-only
/** An input problem in the words of the page. The commands keep the document path. */

import type { Issue } from "../engine/types.ts";
import { STEPS } from "./model.ts";

const stepName = (id: (typeof STEPS)[number]["id"]) => STEPS.find((item) => item.id === id)!.label;

/** Field → its name on the page and the step it is entered in. */
const FIELDS: Record<string, [string, (typeof STEPS)[number]["id"]]> = {
  ambientEarthC: ["ambient earth temperature", "soil"],
  earthRho: ["earth ρ", "soil"],
  concreteRho: ["concrete ρ", "soil"],
  wallRho: ["wall ρ", "conduits"],
  insulationRho: ["insulation ρ", "conduits"],
  jacketRho: ["jacket ρ", "conduits"],
};

const record = (value: unknown) => (typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {});
const at = (list: unknown, index: string | undefined) => (Array.isArray(list) ? record(list[Number(index)]) : {});

/** "Bank DB-1, conduit D2" */
function place(path: string, raw: unknown): string {
  const root = record(raw);
  const bankIndex = /^banks\[(\d+)\]/.exec(path)?.[1];
  const bank = bankIndex == null ? record(root.bank) : at(root.banks, bankIndex);
  const [, list, index] = /\b(conduits|circuits)\[(\d+)\]/.exec(path) ?? [];
  const parts = [bankIndex == null && !path.startsWith("bank.") ? "" : `Bank ${bank.name ?? bank.id ?? Number(bankIndex ?? 0) + 1}`];
  if (list) parts.push(`${list === "conduits" ? "conduit" : "circuit"} ${at(bank[list], index).id ?? Number(index) + 1}`);
  return parts.filter(Boolean).join(", ");
}

export function issueText(issue: Issue, raw: unknown): string {
  const path = issue.path ?? "";
  if (!/^(banks\[|bank\.)/.test(path)) return path && !issue.message.includes(path) ? `${path}: ${issue.message}` : issue.message;
  const where = place(path, raw);
  const key = /([A-Za-z0-9]+)$/.exec(path)?.[1] ?? "";
  const field = FIELDS[key];
  if (issue.code === "CONDUITS") return `${where}: add at least one conduit in ${stepName("geometry")}.`;
  if (issue.code === "CIRCUITS") return `${where}: add at least one circuit in ${stepName("conduits")}.`;
  if (field && issue.code === "REQUIRED") return `${where}: enter the ${field[0]} in ${stepName(field[1])}.`;
  if (field) return `${where}, ${field[0]}: ${issue.message}`;
  // The message of a missing value does not name it.
  if (/^Missing (value|length|resistance)\.$|^Expected a number/.test(issue.message)) return `${where}, ${key.replace(/([A-Z])/g, " $1").toLowerCase()}: ${issue.message}`;
  return `${where}: ${issue.message}`;
}
