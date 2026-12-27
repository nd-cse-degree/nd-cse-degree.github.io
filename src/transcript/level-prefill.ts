// "Taken as" pre-filled from the term (DGS rule, 2026-09-06). Pure logic —
// no DOM — so the rule is unit-tested on its own (tests/level-prefill.test.ts).
import type { Season, Term } from '../engine/types.ts';

export type Level = 'undergraduate' | 'graduate';
/** Where a row's "Taken as" came from, so that the preview can say (2026-09-06):
 * `transcript`, a UG/GR cell, a level block or the bachelor's conferral date on
 * it; `term`, the two-year rule below; `slot`, nothing said, so the level is
 * that of the row the transcript was imported in; `award`, the bachelor's award
 * term set in the preview; `student`, chosen by hand (red-team RT-126: it was
 * counted as the slot's). On the one transcript of a 4+1 (DGS 2026-12-27,
 * src/ui/four-plus-one.ts), also `years`, its first four, and `number`, the
 * course's number by the university's table. */
export type LevelSource = 'transcript' | 'term' | 'slot' | 'award' | 'student' | 'years' | 'number';
export type Slot = 'bachelors' | 'masters' | 'phd';

const SEASON_RANK: Record<Season, number> = { spring: 0, summer: 1, fall: 2 };
const asTerm = (r: { season: Season; year: number | undefined }): Term | undefined =>
  r.year === undefined ? undefined : { season: r.season, year: r.year };
const laterTerm = (a: Term, b: Term): Term => (a.year !== b.year ? (a.year > b.year ? a : b) : SEASON_RANK[a.season] >= SEASON_RANK[b.season] ? a : b);
const earlierTerm = (a: Term, b: Term): Term => (laterTerm(a, b) === a ? b : a);

/** "Taken as" pre-filled from the term (DGS rule, 2026-09-06): on one
 * transcript that covers both a bachelor's and a master's degree, the courses
 * of its LAST TWO YEARS — the final four fall/spring semesters, summers in
 * between included, ending with the latest term on it — were taken as a
 * graduate student, the earlier ones as an undergraduate. Applied in the
 * Master's row only — where a combined transcript goes; a Ph.D. record spans
 * more than two years by nature — when the rows span more than two years.
 * And only when the transcript says NOTHING about levels (DGS, 2026-09-06
 * evening): when it tells which courses were taken as a graduate or an
 * undergraduate student — a UG/GR column, a "Level" block, a dated bachelor's
 * conferral (`levelSource: 'transcript'` on any row) — that pre-fills the
 * column and this rule is not applied at all; rows it leaves unlabelled keep
 * the slot's level. Rows without a year keep the slot's level too.
 *
 * And only when the transcript NAMES A BACHELOR'S DEGREE (DGS bug report
 * 2026-09-08). Spanning more than two years is not evidence of a 4+1: a
 * Master's can simply take three years, and a USC M.S. that did had its first
 * year marked undergraduate. A record that never mentions a bachelor's degree
 * has no undergraduate half to find, so the slot's level stands and the
 * student is left to correct any row by hand — the app does not guess.
 * Returns the window for the preview's explanation. */
export function prefillLevelsByTerm(
  rows: { season: Season; year: number | undefined; level: Level; levelSource: LevelSource }[],
  slot: Slot,
  /** The transcript names a bachelor's degree (dated or not). Without it the
   * rule does not run at all (2026-09-08). */
  bachelorsNamed = false,
): { graduateFrom: Term; latest: Term } | undefined {
  if (slot !== 'masters') return undefined;
  if (!bachelorsNamed) return undefined; // no undergraduate degree on this record — nothing to split
  if (rows.some((r) => r.levelSource === 'transcript')) return undefined; // the transcript decides by itself
  const dated = rows.map(asTerm).filter((t): t is Term => t !== undefined);
  if (dated.length === 0) return undefined;
  const latest = dated.reduce(laterTerm);
  const withinTwoYears = (t: Term) => latest.year - t.year < 2 || (latest.year - t.year === 2 && SEASON_RANK[t.season] > SEASON_RANK[latest.season]);
  if (dated.every(withinTwoYears)) return undefined; // a two-year record: the slot's level stands
  let graduateFrom: Term | undefined;
  let changed = 0;
  for (const r of rows) {
    const t = asTerm(r);
    if (t !== undefined && withinTwoYears(t)) graduateFrom = graduateFrom ? earlierTerm(graduateFrom, t) : t;
    if (r.levelSource !== 'slot' || t === undefined) continue; // the transcript said, or no year — keep it
    r.level = withinTwoYears(t) ? 'graduate' : 'undergraduate';
    r.levelSource = 'term';
    changed += 1;
  }
  // Nothing to explain when the transcript labelled every dated row itself.
  return changed > 0 ? { graduateFrom: graduateFrom ?? latest, latest } : undefined;
}
