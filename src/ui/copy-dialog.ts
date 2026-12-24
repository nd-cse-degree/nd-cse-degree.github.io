// The check-before-you-send dialog behind every copy button (DGS request
// 2026-09-06 evening): the review request for the DGS, the summary for the
// advisor, the three requests for the Grad Admin (one per button since
// 2026-12-19). A toast vanished in
// four seconds; this stays until OK, showing WHO the message is for (name and
// address from the contact card), its subject, and the message itself — so a
// student can read it before pasting, and can still copy it by hand when the
// browser refused the clipboard. An emphasised lead line right above the
// message says that THIS is what is on the clipboard (DGS request 2026-09-06,
// late evening) — or that the clipboard was blocked. A native <dialog> like the opening notice
// (focus trapped, Escape closes); NOT class `consent-overlay`, which the e2e
// harness dismisses on sight. Appended to document.body, so a re-render of
// the page cannot destroy it.
import { looksLikeEmail, mailto } from './contacts.ts';
import { el } from './dom.ts';
import { placeInFrame } from './embed.ts';
import { labelCitations } from './citations.ts';
import { withVerbatim } from './first-mention.ts';
import { drawMessage, readMessage } from './message-preview.ts';
import { wellFormed } from '../data/unicode.ts';

export interface CopyRecipient {
  role: string;
  name?: string;
  email?: string;
  /** How step 1 names the address to type when none is on file — "your
   * advisors’ email addresses" for two advisors (red-team RT-192, 2026-12-10).
   * Omitted: "your <role>’s email address". */
  addressPhrase?: string;
  /** `addressPhrase` names the Cc's address for step 1 when the rules
   * sheet's is unusable — "the DGS’s address" (red-team RT-193). */
  cc?: { role: string; name: string; email: string; addressPhrase?: string };
}

/** A usable address, trimmed — or undefined for a missing one and for one the
 * page shows as unusable (red-team RT-193, 2026-12-10): "Open in my email
 * app" then leaves it out, as it does a missing address (DGS 2026-09-15). */
function usable(email: string | undefined): string | undefined {
  return email !== undefined && looksLikeEmail(email) ? email.trim() : undefined;
}

/** Step 1's " and add … in Cc" when the Cc's address is unusable (RT-193). */
export function ccClause(r: CopyRecipient): string {
  return r.cc && usable(r.cc.email) === undefined ? ` and add ${r.cc.addressPhrase ?? `the ${r.cc.role}’s address`} in Cc` : '';
}

/** Step 1's " and type … in the To field" when the address is missing; empty
 * otherwise (DGS 2026-09-15: the link opens with an empty To). */
export function typeAddressClause(r: CopyRecipient, addressMissing: boolean): string {
  return addressMissing ? ` and type ${r.addressPhrase ?? `your ${r.role.replace(/^your /i, '')}’s email address`} in the To field` : '';
}

export interface CopyDialogOptions {
  /** "Review request", "Summary for your advisor", "Credit transfer request". */
  what: string;
  recipient: CopyRecipient;
  subject: string;
  text: string;
  html: string;
  /** The steps after "paste it into a new email", in order — e.g. attaching
   * the original transcripts (emphasised), attaching the saved self-check
   * file (DGS request 2026-09-06 evening: numbered, step by step). The
   * dialog adds the paste step first and "Send it" last. `highlight` draws
   * the step as a marked box, in bold — the one thing the student must not
   * miss: attaching ALL the transcripts (DGS 2026-12-19: "In all the popup
   * after clicking the button, highlight that the students must submit all
   * transcripts … whether or not they have submitted these transcripts
   * before"). */
  steps?: { text: string; emphasis?: boolean; highlight?: boolean }[];
  /** Whether a step asks for the transcripts (red-team RT-191, 2026-12-10):
   * the email app's placeholder says to attach them only then. The review
   * request and every request to the Grad Admin do (all of them, each time —
   * DGS 2026-12-19, superseding P-45's "only with transfer credit"); the
   * advisor summary never (W-CL878). Omitted: true. */
  attachTranscripts?: boolean;
  /** Pieces of the text and HTML the citation labels leave exactly as they
   * are — the review request's paste-ready sheet rows (red-team RT-194). */
  verbatim?: readonly string[];
  /** data-key of the button that opened the dialog: focus returns there. */
  returnFocusKey: string;
}

/** Write a message to the clipboard in BOTH flavours (2026-09-03):
 * text/plain keeps tab-separated rows; text/html carries real tables — HTML
 * email flattens tabs to spaces, but a table survives Gmail and pastes into
 * Sheets as cells. Rejects when the browser refuses the clipboard altogether.
 *
 * A browser without ClipboardItem (Firefox before 127 — its ESR 115 — and any
 * older engine) could copy only the plain text through the async API, and the
 * tables were lost (cross-browser review, 2026-10-10). There the legacy
 * command, which carries both flavours, is tried FIRST: before any `await`,
 * so it still runs inside the click that opened the dialog. */
export async function writeClipboard(built: { text: string; html: string }): Promise<void> {
  const asyncHtml = typeof ClipboardItem !== 'undefined' && typeof navigator.clipboard?.write === 'function';
  if (!asyncHtml && copyViaCommand(built)) return;
  if (asyncHtml) {
    try {
      await navigator.clipboard.write([
        new ClipboardItem({
          'text/plain': new Blob([built.text], { type: 'text/plain' }),
          'text/html': new Blob([built.html], { type: 'text/html' }),
        }),
      ]);
      return;
    } catch {
      /* fall through */
    }
  }
  try {
    await navigator.clipboard.writeText(built.text);
    return;
  } catch {
    /* fall through */
  }
  if (asyncHtml && copyViaCommand(built)) return;
  throw new Error('clipboard blocked');
}

/** The legacy copy command, with BOTH flavours. Inside a cross-origin
 * <iframe> Chrome refuses the async clipboard unless the frame carries
 * allow="clipboard-write" (DGS 2026-09-16); the command still works there
 * within the click that opened the dialog. It copied the plain text only
 * until 2026-09-23, so the embedded page's requests pasted without their
 * tables (DGS: "They used to be"); a `copy` listener now hands the command
 * both flavours, as the async path does. True when the browser copied. */
function copyViaCommand(built: { text: string; html: string }): boolean {
  const ta = document.createElement('textarea');
  ta.value = built.text;
  ta.setAttribute('readonly', '');
  ta.style.position = 'fixed';
  ta.style.top = '0';
  ta.style.left = '-9999px';
  document.body.append(ta);
  ta.select();
  const both = (e: ClipboardEvent): void => {
    if (!e.clipboardData) return;
    e.clipboardData.setData('text/plain', built.text);
    e.clipboardData.setData('text/html', built.html);
    e.preventDefault();
  };
  document.addEventListener('copy', both);
  let ok = false;
  try {
    ok = document.execCommand('copy');
  } catch {
    ok = false;
  }
  document.removeEventListener('copy', both);
  ta.remove();
  return ok;
}

/** A mailto: link for the recipient (DGS request 2026-09-13): the default
 * email app opens with To, Cc and Subject filled in — and the message itself
 * when the address stays short enough for every client to take it whole.
 * Outlook for Windows truncates a mailto: at about 2 000 characters, and a
 * silently cut-off request is worse than a paste; above that the body is a
 * one-line reminder that the full message is on the clipboard. With no
 * address on file (the advisor's, DGS 2026-09-15) the link still opens the
 * email app — subject and body filled, the To field left for the student. */
export const MAILTO_BODY_LIMIT = 1800;
/** How the email app's placeholder ends when the dialog asks for the transcripts. */
export const ATTACH_ALL_THEN = 'Then attach ALL your transcript PDFs — your current Notre Dame transcript and every earlier one — and send.';
export function mailtoHref(
  r: CopyRecipient,
  subject: string,
  text: string,
  copied: boolean,
  /** The message has tables (2026-09-23): a mailto: body is plain text, so
   * the tables would arrive as "a | b | c" lines — the reminder to paste the
   * copied message is used instead, whatever the length. */
  pasteOnly = false,
  /** A step of the dialog asks for the transcripts (RT-191): the placeholder
   * repeats it; without one it ends "Then send." */
  attachTranscripts = true,
): string {
  // Well-formed first: half a character, from a title cut inside it or a
  // hand-edited file, made encodeURIComponent throw and the dialog never
  // opened (red-team RT-288).
  const body = encodeURIComponent(wellFormed(text));
  // The body when the message is too long for the link (DGS 2026-09-16: say
  // plainly that it was auto-copied and that THIS text is to be replaced).
  // ALL of them, the current Notre Dame transcript included (DGS 2026-12-19) —
  // until then the DGS's sentence of 2026-09-16, "Then attach your transcript PDFs and send."
  const then = attachTranscripts ? ATTACH_ALL_THEN : 'Then send.';
  const fallback = copied
    ? `[DELETE THIS LINE AND PASTE: the full message was automatically copied to your clipboard by the degree self-check page. Click here, select this text, and paste (Cmd+V on a Mac, Ctrl+V on Windows) to replace it with the message. ${then}]\n\n`
    : `[DELETE THIS LINE AND PASTE: copy the full message from the degree self-check page (select it and copy), then paste it here to replace this text. ${then}]\n\n`;
  const to = usable(r.email);
  const cc = usable(r.cc?.email);
  const params = [
    ...(cc !== undefined ? [`cc=${encodeURIComponent(wellFormed(cc))}`] : []),
    `subject=${encodeURIComponent(wellFormed(subject))}`,
    `body=${!pasteOnly && body.length <= MAILTO_BODY_LIMIT ? body : encodeURIComponent(fallback)}`,
  ];
  return `mailto:${to !== undefined ? encodeURIComponent(wellFormed(to)) : ''}?${params.join('&')}`;
}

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

/** Copy, then show the dialog — with the "copy it yourself" variant when the
 * clipboard was refused (the message is then focused and selected, so Cmd+C
 * works at once). */
/** A copy dialog is on its way or open (red-team RT-154, 2026-12-10): a
 * second click while the first waits for the clipboard opened a second,
 * identical dialog over it, and copied the message twice. Set before the
 * first await; cleared when the dialog closes, or if it could not be shown. */
let copyDialogBusy = false;

export async function copyDialog(given: CopyDialogOptions): Promise<void> {
  if (copyDialogBusy) return;
  copyDialogBusy = true;
  // Which document each section is from, in all three messages (DGS
  // 2026-10-03): "CSE §4.2", "Academic Code §…", "DGS Handbook §…".
  const keep = given.verbatim ?? [];
  const opts: CopyDialogOptions = { ...given, subject: labelCitations(given.subject), text: withVerbatim(given.text, keep, labelCitations), html: withVerbatim(given.html, keep, labelCitations) };
  let copied = true;
  try {
    await writeClipboard(opts);
  } catch {
    copied = false;
  }
  try {
    showCopyDialog(opts, copied, () => (copyDialogBusy = false));
  } catch (err) {
    copyDialogBusy = false; // the buttons must not go dead
    throw err;
  }
}

function showCopyDialog(opts: CopyDialogOptions, copied: boolean, closed: () => void): void {
  const r = opts.recipient;
  const ok = el('button', { class: 'btn', 'data-key': 'copy.ok' }, 'OK');
  // "Open in my email app" (DGS 2026-09-13): a mailto: link styled as the
  // primary button, so the address, the cc and the subject are never retyped.
  // Every message with a table (the DGS review request, the Grad Admin
  // request) is pasted, never pre-filled as plain text: the tables are what
  // the DGS copies into the sheet (DGS 2026-09-23). So is the advisor summary,
  // whose look stands on layout tables since 2026-12-23: a link carries plain
  // text only, and the message would arrive without it.
  const hasTables = /<table\b/i.test(opts.html);
  const href = mailtoHref(r, opts.subject, opts.text, copied, hasTables, opts.attachTranscripts ?? true);
  const bodyIncluded = !hasTables && encodeURIComponent(wellFormed(opts.text)).length <= MAILTO_BODY_LIMIT;
  const openMail = el('a', { class: 'btn primary', 'data-key': 'copy.email', href, target: '_blank', rel: 'noopener' }, 'Open in my email app');
  const addressMissing = usable(r.email) === undefined; // missing, or unusable (RT-193)
  const plain = el('textarea', { class: 'copy-preview', readonly: 'readonly', 'aria-label': copied ? 'The copied message as plain text' : 'The message to copy', spellcheck: 'false' }) as HTMLTextAreaElement;
  plain.value = opts.text;
  // The message as it will look once pasted (2026-12-23); its plain text, which
  // a program without formatting receives, behind a selector. When the
  // clipboard was refused, the plain text itself: it is selected to be copied.
  const preview = copied ? el('div', { class: 'copy-message', role: 'region', tabindex: '0', 'aria-label': 'The copied message' }) : plain;
  if (copied) preview.append(drawMessage(readMessage(opts.html)));
  const asText = copied ? el('details', { class: 'copy-plain' }, el('summary', {}, 'As plain text'), plain) : null;
  const title = copied ? `${opts.what} copied — check it before you send` : `${opts.what} — copy it yourself (the clipboard was blocked)`;
  const to = el(
    'p',
    { class: 'copy-to' },
    el('strong', {}, 'To: '),
    `${r.role}${r.name ? `, ${r.name}` : ''}`,
    ...(r.email ? [' (', mailto(r.email), ')'] : []),
  );
  const cc = r.cc ? el('p', { class: 'copy-to' }, el('strong', {}, 'Cc: '), `${r.cc.role}, ${r.cc.name} (`, mailto(r.cc.email), ')') : null;
  const subject = el('p', { class: 'copy-subject' }, el('strong', {}, 'Subject: '), opts.subject);
  // The lead line above the message (DGS request 2026-09-06, late evening):
  // say plainly that the text below is what was copied. Shortened in the trim
  // review (P-34, 2026-09-18): since 2026-09-13 "Open in my email app" can
  // carry the body itself, so "exactly what you will paste" no longer
  // described step 1. The copied statement stays its own bold sentence.
  const lead = copied
    ? el('p', { class: 'copy-lead copied' }, el('strong', {}, '✓ This message has been copied to your clipboard.'), ' Read it through before you send.')
    : el('p', { class: 'copy-lead blocked' }, el('strong', {}, 'The following message was NOT copied — your browser blocked the clipboard.'), ' Select it and copy it yourself: on a phone, touch and hold the message, then Select All and Copy.');
  // Numbered steps (DGS request 2026-09-06 evening): what to do now, in order.
  // One short step when the email app can be opened (DGS 2026-09-13: "just
  // 'Click open in my email app'"); the paste instructions only when it
  // cannot, or when the clipboard was blocked.
  const typeAddress = typeAddressClause(r, addressMissing) + ccClause(r);
  const first = copied
    ? bodyIncluded
      ? `Click “Open in my email app”${typeAddress}.`
      : `Click “Open in my email app”${typeAddress}, then paste the copied message into the email.`
    : `Click “Open in my email app”${typeAddress}, then select the whole message above, copy it (on a phone: touch and hold, Select All, Copy) and paste it into the email.`;
  const steps = el(
    'ol',
    { class: 'copy-steps' },
    el('li', {}, first),
    ...(opts.steps ?? []).map((step) => el('li', step.highlight ? { class: 'copy-must' } : {}, step.emphasis || step.highlight ? el('strong', {}, step.text) : step.text)),
    // "the email is yours" restated "nothing is sent by this page" (trim
    // review 2026-09-18, P-38).
    el('li', {}, 'Send it. This page sends nothing.'),
  );
  // No closing "Check the message, the name and the address" note: the title,
  // the lead and the printed To/Cc/Subject lines already say to check it
  // (trim review 2026-09-18, P-28).
  const dialog = el(
    'dialog',
    { class: 'consent copy-check', 'aria-labelledby': 'copy-check-title' },
    el('div', { class: 'consent-box copy-box' }, el('h2', { id: 'copy-check-title' }, title), to, cc, subject, lead, preview, asText, steps, el('div', { class: 'save-buttons' }, openMail, ok)),
  );
  const close = (): void => {
    if (dialog.open) dialog.close();
    dialog.remove();
    closed();
    returnFocusTo(opts.returnFocusKey);
  };
  ok.addEventListener('click', close);
  dialog.addEventListener('close', close); // Escape
  document.body.append(dialog);
  placeInFrame(dialog, document.querySelector(`[data-key="${CSS.escape(opts.returnFocusKey)}"]`)); // embed mode: beside the button (2026-09-16)
  openModal(dialog);
  if (copied) openMail.focus({ preventScroll: true }); // the window stays at its title: the button is at its end
  else {
    plain.focus();
    plain.select();
  }
  // The message opens at its first line: "Read it through before you send".
  // Selecting it scrolled the box to its last lines (Chrome and Safari).
  const top = (): void => void (preview.scrollTop = 0);
  top();
  requestAnimationFrame(top);
}

/** A yes/no check before something the student probably did not mean — today
 * only the 0-credit course (DGS 2026-09-11: "show a warning message and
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
