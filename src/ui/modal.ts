// SPDX-License-Identifier: GPL-3.0-only
/** Opens a dialog when it is put on the page. When it goes, the keyboard is back where it was. */
export function modal(dialog: HTMLDialogElement) {
  const before = document.activeElement;
  dialog.showModal();
  return {
    destroy() {
      dialog.close();
      // Something else may have taken the focus on purpose, such as the next dialog.
      const lost = !document.activeElement || document.activeElement === document.body;
      if (lost && before instanceof HTMLElement && before.isConnected) before.focus({ preventScroll: true });
    },
  };
}
