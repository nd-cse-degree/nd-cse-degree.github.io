// The few words and helpers the page shares with the messages a student copies
// (the requests, the advisor summary): a count and its noun, the programs'
// names, the student's own voice. No DOM.
//
// Out of email-html.ts and email-why.ts since 2026-12-24 (DGS: "make the app
// and the course site more lightweight"): the page needs these at every
// render, and everything else about a message only once its button is clicked.
// So keep this file small — what is here is in every visitor's first download
// — and never import email-html.ts or email-why.ts here, or from anything the
// page loads at start: `npm run bundle-report` shows what the first load holds.
import { deadlineTermLabel } from '../engine/term.ts';
import type { AuditReport, CourseEntry, Program } from '../engine/types.ts';

/** "1 course" / "3 courses" — a count and its noun, pluralised with -s. */
export function plural(n: number, word: string): string {
  return `${n} ${word}${n === 1 ? '' : 's'}`;
}

/** "a", "a and b", "a, b and c". */
export const andList = (xs: readonly string[]): string => (xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);

/** "M.S. in CSE" / "Ph.D." — the subject lines. */
export function programShort(program: Program): string {
  return program === 'mscse' ? 'M.S. in CSE' : 'Ph.D.';
}

/** The heading of a request's third paragraph (email-html.ts RequestOpening), and of the same words on its card. */
export const NEXT_LABEL = 'What happens next';

/** The record's title, or the course rules' when the record's is a cut-off
 * start of it — "Design/Analysis of" for "Design/Analysis of Algorithms" (DGS
 * 2026-10-30: two titles reached the DGS cut off). */
export function fullerTitle(own: string | undefined, rules: string | undefined): string | undefined {
  if (own === undefined || own.trim() === '') return rules ?? own;
  if (rules === undefined) return own;
  const a = own.trim().toLowerCase();
  const b = rules.trim().toLowerCase();
  return b.length > a.length && b.startsWith(a) ? rules.trim() : own;
}

/** Which imported external transcripts were marked UNOFFICIAL — bachelor's,
 * master's, prior Ph.D. — read from the rows the import flagged
 * (`fromUnofficialTranscript`), so removing a transcript's rows removes every
 * warning about it: "master’s", "bachelor’s and master’s"; undefined when no
 * row carries the flag. `one` says whether a single transcript is meant. */
export function unofficialTranscriptSlots(courses: readonly CourseEntry[]): { list: string; one: boolean } | undefined {
  const order: Array<'bachelors' | 'masters' | 'phd'> = ['bachelors', 'masters', 'phd'];
  const label = { bachelors: 'bachelor’s', masters: 'master’s', phd: 'prior Ph.D.' } as const;
  const slots = order.filter((level) => courses.some((c) => c.fromUnofficialTranscript === true && c.origin === 'transfer' && (c.degreeLevel ?? 'masters') === level));
  if (slots.length === 0) return undefined;
  const names = slots.map((s) => label[s]);
  return { list: andList(names), one: slots.length === 1 };
}

/** The student is writing: "you are registered" → "I am registered"; "by your
 * first semester" → "by my first semester". */
export function firstPerson(statement: string): string {
  // The page's section is named "Your standing" whoever writes: should a page
  // step ever get past withoutPageForm, it still names the real section
  // (emails-6, 2026-12-04). A quotation — a handbook or Academic Code
  // sentence in “…” — keeps its own words (red-team RT-187, 2026-12-10).
  return statement
    .split(/(“[^”]*”)/)
    .map((piece) => (piece.startsWith('“') ? piece : piece.split('Your standing').map(voiced).join('Your standing')))
    .join('');
}
function voiced(statement: string): string {
  // "you were" is "I was", and "you and your advisor" is "my advisor and I"
  // (round 5, item 27; DGS 2026-10-14: "I were" in 16 scenarios' emails).
  return statement
    .replace(/\b[Yy]ou and your advisor\b/g, 'my advisor and I')
    .replace(/\byourself\b/g, 'myself')
    .replace(/\bYourself\b/g, 'Myself')
    .replace(/\b[Yy]ou were\b/g, 'I was')
    // "you" after a preposition is the object: "approved by the DGS for you",
    // "applies to you", "set it for you" → "me".
    .replace(/\b(for|to|with|by|of|from|on|about) you\b/g, '$1 me')
    .replace(/\b[Yy]ou are\b/g, 'I am')
    .replace(/\b[Yy]ou\b/g, 'I')
    .replace(/\bYour\b/g, 'My')
    .replace(/\byour\b/g, 'my')
    .replace(/\b[Yy]ours\b/g, 'mine');
}

/** The MSCSE's time limit once its date has passed, named beside the master's
 * candidacy item in the advisor email and the master’s request (policy review
 * round 4, P4-mscse-2; DGS 2026-10-11: option (b)). No document bars filing
 * the application while an extension is sought, so the item stays and the
 * Grad Admin sees the one fact they need beside it. Empty otherwise. Read off
 * the date alone since 2026-12-19: the limit is a date line the page does not
 * check (it read the row's Overdue or “Eligibility at risk” until then). */
export function msLimitPassedClause(report: AuditReport): string {
  if (report.program !== 'mscse') return '';
  const due = report.requirements.find((x) => x.id === 'ms.timeLimit')?.dueLine;
  if (!due?.passed) return '';
  return ` — the MSCSE’s time limit (§3.3) passed at ${deadlineTermLabel(due.date)} (approximate); an extension is the Graduate School’s to grant`;
}

/** A research seminar already counted — "CSE 63801: done (Fall 2025)" — the
 * seminar row's sentence for it (phd.ts seminarRow). Neither the advisor email
 * nor the page's Next steps shows it: both are about what is still open. */
export const DONE_SEMINAR_RE = /^[A-Z]{2,5} \d{5}: done\b/;
