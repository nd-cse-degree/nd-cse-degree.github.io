// A semester by its name, its order and its date: what the rules sheet's reader and
// the course rules' pages need of term.ts, in a file of its own (bodies unchanged,
// 2026-12-24) — those pages downloaded the self-check's deadlines and semester counts
// with it. term.ts, the one to import from, re-exports everything here.
import type { Season, Term } from './types.ts';

const SEASON_ORDER: Record<Season, number> = { spring: 0, summer: 1, fall: 2 };

/** Total order over terms: Spring 2026 < Summer 2026 < Fall 2026 < Spring 2027 … */
export function termIndex(t: Term): number {
  return t.year * 3 + SEASON_ORDER[t.season];
}

export function compareTerm(a: Term, b: Term): number {
  return termIndex(a) - termIndex(b);
}

/** A season's label — "Fall", "Spring", "Summer" — as termLabel and every
 * season dropdown print it. One home since 2026-10-22 (blue-team review
 * 2026-10-17, W9): app.ts, background.ts and external-upload.ts each
 * capitalised it themselves. */
export function seasonName(se: Season): string {
  return se.charAt(0).toUpperCase() + se.slice(1);
}

export function termLabel(t: Term): string {
  return `${seasonName(t.season)} ${t.year}`;
}

/** The reverse lookup, keyed by the lower-cased code. */
const SEASON_OF_CODE: Readonly<Record<string, Season | undefined>> = { fa: 'fall', sp: 'spring', su: 'summer' };
/** A semester CODE as the pages print it — "FA26", "SP27", "SU26" — back to a
 * Term (DGS 2026-09-09: the sheet takes the code, because "Fall 2026" invites
 * typos that a four-character code does not). Forgiving about case, a space or
 * a hyphen, and a four-digit year; the long form "Fall 2026" still works, so a
 * cell written the old way keeps its meaning. Two digits mean the 21st
 * century, which is the only century this app is for. */
export function parseTermCode(s: string): Term | undefined {
  const m = /^\s*(fa|sp|su)\s*[-\s]?\s*(\d{2}|\d{4})\s*$/i.exec(s);
  if (!m || !m[1] || !m[2]) return parseTermLabel(s);
  const season = SEASON_OF_CODE[m[1].toLowerCase()];
  if (season === undefined) return parseTermLabel(s); // unreachable: the pattern admits only fa|sp|su
  const digits = m[2];
  return { season, year: digits.length === 2 ? 2000 + Number(digits) : Number(digits) };
}

/** "Fall 2026" → Term. Returns undefined for anything else. */
export function parseTermLabel(s: string): Term | undefined {
  const m = /^\s*(spring|summer|fall)\s+(\d{4})\s*$/i.exec(s);
  if (!m || !m[1] || !m[2]) return undefined;
  return { season: m[1].toLowerCase() as Season, year: Number(m[2]) };
}

/** Which term a calendar date falls in: Jan–May spring, Jun 1–Aug 14 summer,
 * Aug 15–Dec 31 fall (nominal semester boundaries; approximate by design). */
export function termOfDate(iso: string): Term {
  const year = Number(iso.slice(0, 4));
  const month = Number(iso.slice(5, 7));
  const day = Number(iso.slice(8, 10));
  if (month <= 5) return { season: 'spring', year };
  if (month < 8 || (month === 8 && day < 15)) return { season: 'summer', year };
  return { season: 'fall', year };
}

/** Sequential index over fall/spring terms only (summer maps to the preceding spring). */
export function semesterSeq(t: Term): number {
  if (t.season === 'fall') return t.year * 2 + 1;
  return t.year * 2; // spring and summer both map to the year's spring slot
}
