// The check code at the end of every request email (DGS 2026-12-29: the check page
// "read[s] my email to check whether the 'Do not modify below' contents are intact").
// Eight characters computed from what stands between the DO-NOT-MODIFY line and the
// code itself; the check page (check.html) computes them again from the email
// that arrived. Any word, number or name changed there gives other characters.
//
// The two copies of a message — plain text and HTML — say the same in different
// signs, so each carries its own code: the one the student pasted is the one checked.
//
// What a mail program changes by itself must not change the code: line breaks, spaces,
// the look, straight and curly quotes, hyphens, the bullets of a list. All of that is
// left out below.
//
// No proof, and never to be called one: this code is public, so whoever studies it can
// compute a matching code for a changed text. The transcripts are what a request is
// checked against (src/check/).
import { fnv1aHex } from '../data/fingerprint.ts';
import { DO_NOT_MODIFY_MARKER, LOOK, esc } from './email-html.ts';

/** The bullets a mail program may write into the text for a list, and the "·" between
 * our own facts: they say nothing. */
export const BULLETS = '\\u00B7\\u2022\\u2023\\u2043\\u2219\\u25AA\\u25AB\\u25CB\\u25CF\\u25E6\\uF0A7\\uF0B7';

/** Text as the code reads it: only its letters, digits and signs, in order. Never change
 * this once emails carry codes: every one sent before would look changed. */
export function canonicalText(text: string): string {
  return text
    .normalize('NFKC') // "…" is "...", a no-break space a space, "ﬁ" "fi"
    .replace(/[\u2018\u2019\u201A\u201B\u02BC\u2032]/g, "'")
    .replace(/[\u201C\u201D\u201E\u201F\u2033]/g, '"')
    .replace(/[\u2010-\u2015\u2212]/g, '-')
    .replace(/-{2,}/g, '-') // "--" and "–" are one dash; before the spaces go, or "A-" and a "-" after it would be one too
    .replace(new RegExp(`[${BULLETS}]`, 'g'), '')
    .replace(/[\s\u00AD\u200B-\u200F\u2060\uFEFF]+/g, '');
}

/** The code of a message's protected part. */
export const checkCodeOf = (protectedText: string): string => fnv1aHex(canonicalText(protectedText));

/** What the line says (W-CL1278). The check page finds the code by its first two words. */
const codeLine = (code: string): string => `Check code: ${code}`;
/** The code in a received message: the first eight characters, whatever follows them. In an
 * HTML message that can be the signature's first word, with nothing in between; in the
 * requests copied on December 29 and 30, 2026 it is “(shows whether this part was changed)”. */
export const CODE_LINE = /Check\s*code:\s*([0-9a-f]{8})/;

/** The signs the emails' builders write by name. One that is missing here would make
 * an untouched email look changed: tests/request-check.test.ts reads every request the
 * scenarios produce, and fails on a name this list does not know. */
const SIGNS: Record<string, string> = { lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', middot: '·', amp: '&' };

/** The words of our own HTML, as a browser's `textContent` gives them. Only for the
 * markup the emails' builders write: a received email is read by src/check/email-text.ts. */
export const wordsOf = (html: string): string =>
  html.replace(/<[^>]*>/g, '').replace(/&(?:#(\d+)|([a-z]+));/gi, (sign, n: string | undefined, name: string | undefined) => (n !== undefined ? String.fromCodePoint(Number(n)) : (SIGNS[name!.toLowerCase()] ?? sign)));

const below = (message: string): string => message.slice(message.indexOf(DO_NOT_MODIFY_MARKER) + DO_NOT_MODIFY_MARKER.length);

/** Both copies of a request with their check codes as the last line; a message without
 * the DO-NOT-MODIFY line (the advisor summary) as it is. Last of all steps: the wording
 * must not change after it (copy-dialog.ts). */
export function withCheckCodes(message: { text: string; html: string }): { text: string; html: string } {
  if (!message.html.includes(DO_NOT_MODIFY_MARKER)) return { text: message.text, html: message.html };
  const text = message.text.replace(/\n*$/, '\n');
  const line = codeLine(checkCodeOf(wordsOf(below(message.html))));
  // Inside the message's own wrapper, in the size and color of its last lines.
  const end = /(?:<\/div>\s*)*$/.exec(message.html)!.index;
  return {
    text: `${text}${codeLine(checkCodeOf(below(text)))}\n`,
    html: `${message.html.slice(0, end)}<p style="margin:4px 0;font-size:12px;color:${LOOK.muted}">${esc(line)}</p>${message.html.slice(end)}`,
  };
}

/** The DO-NOT-MODIFY line in a received message, where it may have other spaces in it. */
export const MARKER_LINE = new RegExp(DO_NOT_MODIFY_MARKER.replace(/[()]/g, '\\$&').replace(/ /g, '\\s+'));

/** A received message's protected part: its text, and the code it carries. Undefined
 * for a message without the DO-NOT-MODIFY line. What stands after the code — a
 * signature, an earlier message — is not part of it. */
export function protectedPart(messageText: string): { text: string; code?: string } | undefined {
  const marker = MARKER_LINE.exec(messageText);
  if (!marker) return undefined;
  const rest = messageText.slice(marker.index + marker[0].length);
  const line = CODE_LINE.exec(rest);
  return line ? { text: rest.slice(0, line.index), code: line[1]! } : { text: rest };
}
