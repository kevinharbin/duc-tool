// SPDX-License-Identifier: GPL-3.0-only
/** Debounced live recalculation. Only the latest edit is solved. */

import { LIVE_DEBOUNCE_MS } from "../engine/limits.ts";

export function debounceLatest<T extends unknown[]>(waitMs: number, run: (...args: T) => void): (...args: T) => void {
  let timer: ReturnType<typeof setTimeout> | null = null;
  return (...args: T) => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      run(...args);
    }, waitMs);
  };
}

export { LIVE_DEBOUNCE_MS };
