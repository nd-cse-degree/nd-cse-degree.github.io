// Toasts live in a stack created once OUTSIDE the root (2026-09-06
// evening). render() rebuilds the page on every change, and an Undo that
// lived inside it died with the first keystroke, checkbox or "Reading…"
// toast after a Remove — the DGS's "the review card never comes back". Now
// a plain toast has one slot (4 s, longer when there is more to read), and each Undo is its own element (12 s
// for a row, 20 s for a transcript-wide removal) that no plain toast
// replaces; Clear and Load a file cancel every Undo, since a
// stale one would splice old rows into a replaced record. An Undo's time
// stops while it is hovered or focused, and Ctrl+Z (⌘Z) outside a text box
// presses the newest one (red-team RT-139, 2026-12-11). The stack is one
// polite live region, so screen readers hear each message (a region created
// per toast would not be announced). (Moved out of app.ts on 2026-09-20.)
// Being outside the root, the stack misses the page's after-render citation
// pass, so each message is labelled here ("CSE §4.4.2", citations.ts).
import { labelCitations } from './citations.ts';
import { el } from './dom.ts';
import { isEmbedded, lastInteractionTop } from './embed.ts';

export interface Toasts {
  /** A plain message: one slot, 4 s — or a third of a second a word, up to 12 s:
   * what an import read from a transcript is 35 words (design review 2026-12-22). */
  toast: (msg: string) => void;
  /** Take the plain message down now (blue-team review 2026-10-17, U8): the
   * import's "Reading the transcript…" went up before the read and stayed its
   * four seconds beside the preview, the OCR offer or the refusal that ended
   * it. The other slots are untouched. */
  dismiss: () => void;
  /** A notice that a choice was made for the student: its own slot, 12 s. */
  notice: (msg: string) => void;
  /** The next step after a finished one (next-step.ts): its own slot, 12 s. */
  nextStepNote: (msg: string) => void;
  /** Dismiss every Undo toast (before the record is replaced wholesale). */
  cancelUndo: () => void;
  /** A toast carrying one action (Undo). Returns its own dismiss: an Undo
   * that a later change makes stale is taken down by that change (red-team
   * RT-103 — a Notre Dame import retires the removal's Undo). */
  toastWithAction: (msg: string, actionLabel: string, action: () => void, opts?: { ttlMs?: number; focusKey?: string; onDismiss?: () => void }) => () => void;
}

/** Create the stack (appended to document.body once) and the four ways to
 * put a message in it. `setFocusAfterRender` is the focus keeper's: an Undo
 * button lives outside the root, so the rebuild has nothing to remember, and
 * the action names the control to focus after its render instead. */
export function createToasts(setFocusAfterRender: (key: string) => void): Toasts {
  const toastStack = el('div', { class: 'toast-stack', role: 'status', 'aria-live': 'polite' });
  document.body.append(toastStack);
  // Embedded, a fixed bottom stack would sit at the end of a tall frame: the
  // stack goes just below where the student last acted instead (2026-09-16).
  const placeToasts = (): void => {
    if (!isEmbedded()) return;
    toastStack.style.top = `${lastInteractionTop() + 48}px`;
  };
  let plainToast: HTMLElement | undefined;
  let plainToastTimer: number | undefined;
  const toast = (msg: string): void => {
    plainToast?.remove();
    const t = el('div', { class: 'toast show' }, labelCitations(msg));
    plainToast = t;
    placeToasts();
    toastStack.prepend(t);
    window.clearTimeout(plainToastTimer);
    plainToastTimer = window.setTimeout(() => {
      t.remove();
      if (plainToast === t) plainToast = undefined;
    }, Math.min(12000, Math.max(4000, 350 * msg.split(/\s+/).length)));
  };
  const dismiss = (): void => {
    window.clearTimeout(plainToastTimer);
    plainToast?.remove();
    plainToast = undefined;
  };
  /** A notice that a choice was made for the student (2026-09-12): its own
   * slot, so the plain toast that follows the same action ("… added to your
   * coursework") does not replace it. Stays 12 s. */
  let noticeToast: HTMLElement | undefined;
  const notice = (msg: string): void => {
    noticeToast?.remove();
    const t = el('div', { class: 'toast show auto-notice' }, labelCitations(msg));
    noticeToast = t;
    placeToasts();
    toastStack.prepend(t);
    window.setTimeout(() => {
      t.remove();
      if (noticeToast === t) noticeToast = undefined;
    }, 12000);
  };
  /** The next step after a finished one (DGS 2026-10-17): its own slot, so
   * the action's own message ("… courses added") stays, and BELOW it — the
   * stack's newest message is first, and the step follows the action. 12 s,
   * a little longer than the ring. */
  let nextStepToast: HTMLElement | undefined;
  let nextStepTimer: number | undefined;
  const nextStepNote = (msg: string): void => {
    nextStepToast?.remove();
    const t = el('div', { class: 'toast show next-step-note' }, labelCitations(msg));
    nextStepToast = t;
    placeToasts();
    toastStack.append(t);
    window.clearTimeout(nextStepTimer);
    nextStepTimer = window.setTimeout(() => {
      t.remove();
      if (nextStepToast === t) nextStepToast = undefined;
    }, 12000);
  };
  const undoToasts = new Map<HTMLElement, number>();
  /** Each live toast's own dismiss, so every way out runs its `onDismiss`. */
  const dismissers = new Map<HTMLElement, () => void>();
  const cancelUndo = (): void => {
    for (const t of [...undoToasts.keys()]) dismissers.get(t)?.();
  };
  // Ctrl+Z or ⌘Z outside a text box presses the newest live Undo (red-team
  // RT-139): the toasts are the page's last tab stops, dozens of Tabs from the
  // row a Remove leaves focus on. A text box keeps the browser's own undo, and
  // nothing is pressed while a dialog is open.
  document.addEventListener('keydown', (e) => {
    if (!(e.key.toLowerCase() === 'z' || e.code === 'KeyZ') || !(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey || e.isComposing || e.defaultPrevented) return;
    const target = e.target instanceof Element ? e.target : null;
    if (target?.closest('textarea, [contenteditable]:not([contenteditable="false"]), input:not([type=checkbox]):not([type=radio]):not([type=button]):not([type=submit]):not([type=reset]):not([type=file])')) return;
    if (document.querySelector('dialog[open]')) return;
    const newest = [...undoToasts.keys()].pop();
    const button = newest?.querySelector<HTMLButtonElement>('.toast-action');
    if (!button) return;
    e.preventDefault();
    button.click();
  });
  /** A toast carrying one action (Undo) — stays longer, is clickable, and
   * survives re-renders. `focusKey` names the control to focus after the
   * action's render (the button lives outside the root, so the rebuild has
   * nothing to remember). */
  const toastWithAction = (msg: string, actionLabel: string, action: () => void, opts: { ttlMs?: number; focusKey?: string; onDismiss?: () => void } = {}): (() => void) => {
    // At most three live Undos — the oldest goes.
    while (undoToasts.size >= 3) {
      const oldest = undoToasts.keys().next().value!;
      const drop = dismissers.get(oldest);
      if (drop) drop();
      else {
        undoToasts.delete(oldest);
        oldest.remove();
      }
    }
    const t = el('div', { class: 'toast show has-action' }, labelCitations(msg), ' ');
    const ttl = opts.ttlMs ?? 12000;
    /** Taken down without its action: the timer, Clear or Load a file, a
     * fourth Undo, or the caller's own dismiss. */
    const dismiss = (): void => {
      if (!undoToasts.has(t)) return;
      window.clearTimeout(undoToasts.get(t));
      undoToasts.delete(t);
      dismissers.delete(t);
      t.remove();
      opts.onDismiss?.();
    };
    // The time stops while the pointer is on the toast or focus is in it, and
    // starts again in full when both have left (red-team RT-139; WCAG 2.2.1):
    // a student about to press Undo never sees it vanish under the pointer or
    // the keyboard.
    let hovered = false;
    let focused = false;
    const hold = (): void => {
      if (undoToasts.has(t)) window.clearTimeout(undoToasts.get(t));
    };
    const resume = (): void => {
      if (hovered || focused || !undoToasts.has(t)) return;
      window.clearTimeout(undoToasts.get(t));
      undoToasts.set(t, window.setTimeout(dismiss, ttl));
    };
    t.addEventListener('mouseenter', () => { hovered = true; hold(); });
    t.addEventListener('mouseleave', () => { hovered = false; resume(); });
    t.addEventListener('focusin', () => { focused = true; hold(); });
    t.addEventListener('focusout', (e) => {
      if (e.relatedTarget instanceof Node && t.contains(e.relatedTarget)) return;
      focused = false;
      resume();
    });
    t.append(
      el(
        'button',
        {
          class: 'toast-action',
          'aria-keyshortcuts': 'Control+Z Meta+Z',
          onclick: () => {
            // Pressed: gone without onDismiss — the action takes over.
            window.clearTimeout(undoToasts.get(t));
            undoToasts.delete(t);
            dismissers.delete(t);
            t.remove();
            if (opts.focusKey !== undefined) setFocusAfterRender(opts.focusKey);
            action();
          },
        },
        actionLabel,
      ),
    );
    placeToasts();
    toastStack.prepend(t);
    dismissers.set(t, dismiss);
    undoToasts.set(t, window.setTimeout(dismiss, ttl));
    return dismiss;
  };
  return { toast, dismiss, notice, nextStepNote, cancelUndo, toastWithAction };
}
