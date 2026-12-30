// The dialog behind every copy button (DGS request 2026-09-06 evening): the
// review request for the DGS, the summary for the advisor, the three requests
// for the Grad Admin (one per button since 2026-12-19). A toast vanished in
// four seconds; this stays until OK, showing WHO the message is for (name and
// address from the contact card), its subject, and what to do now. A lead
// line says that the message is on the clipboard (DGS request 2026-09-06, late
// evening) — or that the clipboard was blocked. Since 2026-12-27 it is the
// largest thing in the window, a filled box that also names the keys to paste
// with (DGS: "highlight … even bigger").
// The message itself is NOT shown (DGS 2026-12-27: "don't show the HTML text
// either. Don't let students check. Just let them open the mail app or go to
// their email (e.g., on a browser) to paste the message"); until then the
// dialog drew it, with its plain text behind a selector. Only where the
// browser refused the clipboard does its plain text stand here, to be copied
// by hand: the student would have nothing to paste otherwise.
// A native <dialog> like the opening notice
// (focus trapped, Escape closes); NOT class `consent-overlay`, which the e2e
// harness dismisses on sight. Appended to document.body, so a re-render of
// the page cannot destroy it.
import { MAILTO_BODY_LIMIT, looksLikeEmail, mailto } from './contacts.ts';
import { openModal, returnFocusTo } from './dialogs.ts'; // with confirmDialog, in the first load (2026-12-24)
import { TOOL_NAME } from './brand.ts';
import { el } from './dom.ts';
import { placeInFrame } from './embed.ts';
import { withCheckCodes } from './check-code.ts';
import { labelCitations } from './citations.ts';
import { withVerbatim } from './first-mention.ts';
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
  return addressMissing ? ` and type ${addressPhrase(r)} in the To field` : '';
}
const addressPhrase = (r: CopyRecipient): string => r.addressPhrase ?? `your ${r.role.replace(/^your /i, '')}’s email address`;

/** Step 1's other way (DGS 2026-12-27: "or go to their email (e.g., on a
 * browser) to paste the message"). The message goes in first: copying an
 * address or the subject from this window replaces it on the clipboard. */
export function browserClause(r: CopyRecipient): string {
  const to = usable(r.email) !== undefined;
  const cc = r.cc !== undefined && usable(r.cc.email) !== undefined;
  const above = to && cc ? 'To, Cc and subject' : to ? 'To and subject' : cc ? 'Cc and subject' : 'subject';
  const missing = `${to ? '' : ` and ${addressPhrase(r)}`}${ccClause(r).replace(/^ and add /, ' and ')}`;
  return ` Or open your email in a browser, paste the message into a new email, then add the ${above} above${missing}.`;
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
 * command, which carries both flavours, is tried FIRST: before any `await` of
 * this function, so it runs as close to the click that opened the dialog as it
 * can — inside it, where the page fetched this file beforehand (idle.ts). */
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

/** How the email app's placeholder ends when the dialog asks for the transcripts. */
export const ATTACH_ALL_THEN = 'Then attach ALL your transcript PDFs — your current Notre Dame transcript and every earlier one — and send.';
/** A mailto: link for the recipient (DGS request 2026-09-13): the default
 * email app opens with To, Cc and Subject filled in — and the message itself
 * when the address stays short enough for every client to take it whole.
 * Outlook for Windows truncates a mailto: at about 2 000 characters, and a
 * silently cut-off request is worse than a paste; above that the body is a
 * one-line reminder that the full message is on the clipboard. With no
 * address on file (the advisor's, DGS 2026-09-15) the link still opens the
 * email app — subject and body filled, the To field left for the student. */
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
    ? `[DELETE THIS LINE AND PASTE: the full message was automatically copied to your clipboard by the ${TOOL_NAME} page. Click here, select this text, and paste (Cmd+V on a Mac, Ctrl+V on Windows) to replace it with the message. ${then}]\n\n`
    : `[DELETE THIS LINE AND PASTE: copy the full message from the ${TOOL_NAME} page (select it and copy), then paste it here to replace this text. ${then}]\n\n`;
  const to = usable(r.email);
  const cc = usable(r.cc?.email);
  const params = [
    ...(cc !== undefined ? [`cc=${encodeURIComponent(wellFormed(cc))}`] : []),
    `subject=${encodeURIComponent(wellFormed(subject))}`,
    `body=${!pasteOnly && body.length <= MAILTO_BODY_LIMIT ? body : encodeURIComponent(fallback)}`,
  ];
  return `mailto:${to !== undefined ? encodeURIComponent(wellFormed(to)) : ''}?${params.join('&')}`;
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
  // A request's check code goes in last: it is computed from the words as they are copied (DGS 2026-12-29).
  const message = withCheckCodes({ text: withVerbatim(given.text, keep, labelCitations), html: withVerbatim(given.html, keep, labelCitations) });
  const opts: CopyDialogOptions = { ...given, subject: labelCitations(given.subject), ...message };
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
  // Only when the clipboard was refused: the message as plain text, selected to
  // be copied by hand. A copied one is not shown (DGS 2026-12-27).
  const byHand = copied ? null : (el('textarea', { class: 'copy-preview', readonly: 'readonly', 'aria-label': 'The message to copy', spellcheck: 'false' }) as HTMLTextAreaElement);
  if (byHand) byHand.value = opts.text;
  const title = copied ? `${opts.what} copied` : `${opts.what} — copy it yourself (the clipboard was blocked)`;
  const to = el(
    'p',
    { class: 'copy-to' },
    el('strong', {}, 'To: '),
    `${r.role}${r.name ? `, ${r.name}` : ''}`,
    ...(r.email ? [' (', mailto(r.email), ')'] : []),
  );
  const cc = r.cc ? el('p', { class: 'copy-to' }, el('strong', {}, 'Cc: '), `${r.cc.role}, ${r.cc.name} (`, mailto(r.cc.email), ')') : null;
  const subject = el('p', { class: 'copy-subject' }, el('strong', {}, 'Subject: '), opts.subject);
  // The lead line (DGS request 2026-09-06, late evening): say plainly that the
  // message was copied — or was not. It asked to read the message through until
  // 2026-12-27, when the DGS took the message out of the window and then asked
  // for this: "highlight … even bigger. State clearly that it has been copied
  // already, and the students don't need to do anything other than opening the
  // email app to paste it (Ctrl + V in Windows or Command + V in Mac)." A phone
  // or a tablet has no such keys, so it is told how to paste by touch. A link
  // that carries the message itself leaves nothing to paste.
  const touch = typeof window.matchMedia === 'function' && window.matchMedia('(hover: none) and (pointer: coarse)').matches;
  const how = touch ? 'touch and hold in the new email, then tap “Paste”.' : el('span', { class: 'paste-keys' }, el('kbd', {}, 'Ctrl + V'), ' on Windows, ', el('kbd', {}, 'Command + V'), ' on a Mac.');
  const lead = copied
    ? el(
        'div',
        { class: 'copy-lead copied', id: 'copy-check-lead' },
        el('strong', {}, '✓ The message has already been copied to your clipboard.'),
        bodyIncluded ? null : el('p', {}, 'You don’t need to copy anything yourself. Just open your email and paste it: ', how),
      )
    : el('p', { class: 'copy-lead blocked', id: 'copy-check-lead' }, el('strong', {}, 'The following message was NOT copied — your browser blocked the clipboard.'), ' Select it and copy it yourself: on a phone, touch and hold the message, then Select All and Copy.');
  // Numbered steps (DGS request 2026-09-06 evening): what to do now, in order.
  // The email app first, then the browser (DGS 2026-12-27); by hand when the
  // clipboard was blocked.
  const typeAddress = typeAddressClause(r, addressMissing) + ccClause(r);
  const first = copied
    ? bodyIncluded
      ? `Click “Open in my email app”${typeAddress}.${browserClause(r)}`
      : `Click “Open in my email app”${typeAddress}, then paste the message there.${browserClause(r)}`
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
  const dialog = el(
    'dialog',
    { class: 'consent copy-check', 'aria-labelledby': 'copy-check-title', 'aria-describedby': 'copy-check-lead' }, // the focus starts on the button, past the lead
    el('div', { class: 'consent-box copy-box' }, el('h2', { id: 'copy-check-title' }, title), to, cc, subject, lead, byHand, steps, el('div', { class: 'save-buttons' }, openMail, ok)),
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
  if (byHand === null) {
    // The focus is on the button at the window's end, the window at its title.
    // On a small phone showModal's own focus scrolls it to that button, past
    // the lead: Chrome at once, Safari by a timer of its own.
    const toTop = (): void => void (dialog.scrollTop = 0);
    openMail.focus({ preventScroll: true });
    toTop();
    requestAnimationFrame(toTop);
    setTimeout(toTop, 0);
    return;
  }
  byHand.focus();
  byHand.select();
  // Selecting the text scrolled its box to the last lines (Chrome and Safari).
  const top = (): void => void (byHand.scrollTop = 0);
  top();
  requestAnimationFrame(top);
}
