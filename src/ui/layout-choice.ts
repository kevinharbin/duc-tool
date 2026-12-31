// SPDX-License-Identifier: GPL-3.0-only
/** Which page layout this browser shows. It is a choice of the user, not of the project, so no file holds it. */

const KEY = "duc-tool-layout";

type Store = Pick<Storage, "getItem" | "setItem">;

/** The classic layout, unless the new one was chosen here before. */
export function readNewLayout(store: () => Store = () => localStorage): boolean {
  try {
    return store().getItem(KEY) === "new";
  } catch {
    return false;
  }
}

/** A browser that keeps nothing starts with the classic layout next time. */
export function keepNewLayout(on: boolean, store: () => Store = () => localStorage): void {
  try {
    store().setItem(KEY, on ? "new" : "classic");
  } catch {
    // The choice still holds for this visit.
  }
}
