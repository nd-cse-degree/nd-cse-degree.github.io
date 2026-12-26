// "Does this look wrong?" (DGS 2026-10-11, item 18): two mailto links that
// let a student tell the DGS the page got something wrong, with what the DGS
// needs to reproduce it — and nothing from the student's record beyond that.
// A mailto link only opens the student's own email app with the message
// filled in; the page sends nothing (CLAUDE.md: no network call), and the
// student reads the message before sending it.
//
//   1. In each result card's Relevant Policies fold: the requirement (title,
//      section, id), what the page shows, and the "Checked with" line — the
//      rules fingerprint and the build, so `npm run reproduce` (with the saved
//      file, if the DGS asks for it) re-runs the very check.
//   2. In each transcript preview: what the reader read and what the student
//      changed, never a course, grade or name in clear. A file of its own,
//      reader-problem.ts, since 2026-12-24: a preview exists only after a
//      transcript was chosen, and this file is in every visitor's first
//      download.
// Reports go to the student's decider — the DGS, the ADGS on the MSCSE tab,
// as everywhere on that tab (DGS 2026-09-11/-15) — and docs/ACCURACY-LOG.md
// records each one: date, requirement or import, cause, scenario added.
import type { RequirementResult } from '../engine/types.ts';
import { verdictOf } from '../engine/verdict.ts';
import { DGS, looksLikeEmail, type Contact } from './contacts.ts';
import { wellFormed } from '../data/unicode.ts';

/** The mailto itself, or nothing when the address in the rules sheet is
 * unusable. Both links are built by it (reader-problem.ts has the second). */
export function problemHref(to: Contact, subject: string, lines: readonly string[]): string | undefined {
  const address = to.email.trim();
  if (!looksLikeEmail(address)) return undefined;
  return `mailto:${encodeURIComponent(wellFormed(address))}?subject=${encodeURIComponent(wellFormed(subject))}&body=${encodeURIComponent(wellFormed(lines.join('\n')))}`;
}

/** The result card's link. `pill` is the card's own status word — for a date
 * the page shows and does not check (DGS 2026-12-19), the date as the card
 * words it, said once: its verdict is that same sentence. */
export function requirementProblemHref(r: RequirementResult, pill: string, checkedWith: string, to: Contact = DGS): string | undefined {
  return problemHref(to, `Degree simulation: this looks wrong — ${r.title} (${r.citation.section})`, [
    'The degree simulation tool shows something that looks wrong to me.',
    '',
    `${r.deadlineOnly ? 'Date' : 'Requirement'}: ${r.title} (${r.citation.section}) — ${r.id}`,
    // The page's own word, then the engine's code on a line of its own: “Not met
    // (in_progress …)” contradicted itself (DGS 2026-12-24 split the two words).
    ...(r.deadlineOnly ? [`The page shows: ${pill} — a date the page shows and does not check`] : [`The page shows: ${pill}`, `Result code, for the DGS: ${verdictOf(r)}`]),
    checkedWith,
    '',
    'What looks wrong, and what I expected instead:',
    '',
  ]);
}
