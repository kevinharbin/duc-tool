// SPDX-License-Identifier: GPL-3.0-only
/** Debounced live recalculation. Only the latest edit is solved. */

import { LIVE_DEBOUNCE_MS } from "../engine/limits.ts";

export interface Debounced<T extends unknown[]> {
  (...args: T): void;
  cancel: () => void;
}

export function debounceLatest<T extends unknown[]>(waitMs: number, run: (...args: T) => void): Debounced<T> {
  let timer: ReturnType<typeof setTimeout> | null = null;
  const scheduled = ((...args: T) => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      run(...args);
    }, waitMs);
  }) as Debounced<T>;
  scheduled.cancel = () => {
    if (timer) clearTimeout(timer);
    timer = null;
  };
  return scheduled;
}

export { LIVE_DEBOUNCE_MS };
