// What every dialog of the self-check page shares: opening one as a modal,
// putting focus back where it was opened from, and the yes/no check.
//
// Moved verbatim out of copy-dialog.ts on 2026-12-24 (DGS: "make the app and
// the course site more lightweight"): the opening notice and the
// earlier-degrees questions need these at the first visit, while the copy
// window and the messages it shows are needed only once a request or a summary
// is asked for. So keep this file small, and never import copy-dialog.ts here.
import { el } from './dom.ts';
import { placeInFrame } from './embed.ts';

/** Open a native <dialog> as a modal: focus moves into it, Tab stays inside,
 * the page behind is inert, Escape closes it. Returns false where the browser
 * has no showModal (none current) — the dialog is then simply opened, so the
 * notice still shows and nothing is blocked. */
export function openModal(dialog: HTMLDialogElement): boolean {
  if (typeof dialog.showModal === 'function') {
    dialog.showModal();
    return true;
  }
  dialog.setAttribute('open', '');
  return false;
}

/** Put focus back where a dialog was opened from — the control with this
 * `data-key` — or, failing that (no key, or the control was re-rendered away),
 * the page heading. */
export function returnFocusTo(dataKey?: string): void {
  const opener = dataKey === undefined ? null : document.querySelector<HTMLElement>(`[data-key="${CSS.escape(dataKey)}"]`);
  (opener ?? document.querySelector<HTMLElement>('.masthead h1'))?.focus();
}

/** A yes/no check before something the student probably did not mean — today
 * the 0-credit course and leaving or restarting a simulation (DGS 2026-09-11,
 * for the first: "show a warning message and
 * double-check with the students when they attempt to add 0-credit courses").
 * The same native <dialog> as the copy check: focus trapped, Escape cancels,
 * focus returns to the control that opened it. Resolves true only on the
 * confirm button, so a dismissed dialog never adds anything. */
export function confirmDialog(opts: {
  title: string;
  body: string[];
  confirmLabel: string;
  cancelLabel?: string;
  returnFocusKey: string;
}): Promise<boolean> {
  return new Promise((resolve) => {
    let answer = false;
    const confirm = el('button', { class: 'btn primary', 'data-key': 'confirm.yes' }, opts.confirmLabel);
    const cancel = el('button', { class: 'btn', 'data-key': 'confirm.no' }, opts.cancelLabel ?? 'Cancel');
    const dialog = el(
      'dialog',
      { class: 'consent confirm-check', 'aria-labelledby': 'confirm-title' },
      el(
        'div',
        { class: 'consent-box' },
        el('h2', { id: 'confirm-title' }, opts.title),
        ...opts.body.map((t) => el('p', {}, t)),
        el('div', { class: 'save-buttons' }, confirm, cancel),
      ),
    );
    // Once only: a button click closes the dialog, and the `close` event that
    // follows (queued, after the caller's continuation has run) must not put
    // focus back a second time — the control the dialog was opened from may
    // be gone by then (simulation mode's Exit re-renders the page without it,
    // 2026-10-09), and the page-heading fallback would steal the focus the
    // caller had just placed.
    let done = false;
    const close = (): void => {
      if (done) return;
      done = true;
      if (dialog.open) dialog.close();
      dialog.remove();
      returnFocusTo(opts.returnFocusKey);
      resolve(answer);
    };
    confirm.addEventListener('click', () => {
      answer = true;
      close();
    });
    cancel.addEventListener('click', close);
    dialog.addEventListener('close', close); // Escape cancels
    document.body.append(dialog);
    placeInFrame(dialog, document.querySelector(`[data-key="${CSS.escape(opts.returnFocusKey)}"]`)); // embed mode (2026-09-16)
    openModal(dialog);
    cancel.focus(); // the safe default has focus
  });
}
