// Which semesters the course-rules page's two schedule cards stand for, and
// what a Courses-tab row's `offered_now` / `offered_next` say about them (DGS
// 2026-09-09; dated per row 2026-09-14; dated by the sheet since 2026-11-08).
//
// The semester the schedule describes comes from the SHEET (DGS 2026-11-08: "I
// want to change how 'current semester' is calculated. Use the 'last_offered'
// column to infer that. The latest semester there is the current semester."):
// the fall or spring that MOST rows marked `offered_now` = yes carry in
// `last_offered`, the two course tabs taken together (`sheetSemester`). Until
// 2026-12-26 it was the latest date of any row. That day two courses were dated
// Spring 2027 ahead of time, and the whole page followed them: nothing under
// Spring 2027, and its courses under Fall 2027. One course's date no longer
// moves the schedule (DGS 2026-12-26).
// The DGS rolls the schedule over by dating and marking the courses that run in
// the new semester; until most are, the cards keep naming the semesters the
// columns were written for, so a late update never prints last semester's
// courses under this semester's NAME (the concern the per-row dating of
// 2026-09-14 answered).
//
// Per row (`rowSchedule`): `offered_now` speaks for that semester only on a row
// dated it — a course running now was last offered now (DGS 2026-09-18), so a
// row dated earlier is a course that ran before, whose `yes` is left over.
// `offered_next` speaks for the semester after it on EVERY row (DGS
// 2026-11-08: Spring 2027 courses not running in Fall 2026 were missing from
// the next-semester card — a course not running now cannot be dated now, and
// the sheet's own semester now dates the column instead).
//
// A course with several rule rows (a rule change copies its row — README § A3)
// has a schedule on each. Each card reads the row in effect in ITS OWN semester
// — the row the card displays and the simulation notes read (red-team Q16, DGS
// 2026-12-11, option 2: `cardReading`); a yes on another row is counted in the
// line under the cards, and the pages warn while the rows disagree
// (sheet-warnings.ts `scheduleRowsDisagree`).
//
// The pages show each course's rule for that semester too, and name it beside
// their title (`pageSemester`, DGS 2026-12-26). The self-check's current
// semester is the same one (`dayInCurrentSemester`, the same day).
//
// DOM-free so the rule has a test matrix (tests/schedule-terms.test.ts).
import { ruleRowIn } from '../data/assemble.ts';
import { addDaysIso, endOfTerm, semesterSeq, termOfDate } from '../engine/term.ts';
import type { Rules } from '../data/types.ts';
import type { Season, Term } from '../engine/types.ts';

/** Schedules are kept for FALL and SPRING. Summer is not a graduate teaching
 * term here, so the term after a fall is the next spring and vice versa. */
export function afterTeachingTerm(t: Term): Term {
  return t.season === 'fall' ? { season: 'spring', year: t.year + 1 } : { season: 'fall', year: t.year };
}

/** The teaching semester a date belongs to: itself for fall and spring, and
 * during the summer the fall that is coming — which is what a student reads a
 * schedule to plan for. */
export function teachingTermOf(today: Term): Term {
  return today.season === 'summer' ? { season: 'fall' as Season, year: today.year } : today;
}

/** Fall/spring order: negative when `a` comes first. */
function compareTeaching(a: Term, b: Term): number {
  return semesterSeq(a) - semesterSeq(b);
}

/** Same fall or spring. */
export function sameTeachingTerm(a: Term, b: Term): boolean {
  return compareTeaching(teachingTermOf(a), teachingTermOf(b)) === 0;
}

/** The latest `last_offered` a row may carry: the teaching semester after
 * today's. A course cannot last have been offered in a term that has not
 * happened, but the DGS may date next semester's courses before it starts —
 * that is how the schedule is rolled over (DGS 2026-11-08). Anything later is
 * a slip of the keyboard ("Fall 2062"), and one such cell must not carry the
 * whole page to its semester: it is left out, and counted. */
export function latestDatable(today: Term): Term {
  return afterTeachingTerm(teachingTermOf(today));
}

/** The semester the sheet's schedule describes: the FALL or SPRING that most
 * rows marked `offered_now` = yes carry in `last_offered`, retired or not; on a
 * tie the later one. Most, and not the latest of them, so that no single course
 * moves the schedule (DGS 2026-12-26): a course that runs in both semesters is
 * marked already, and its date alone would.
 *
 * With no such row (nothing is marked yet), the latest date of any row, which
 * was the whole rule until then (DGS 2026-11-08: "The latest semester there is
 * the current semester."). With no fall or spring date at all, the calendar's
 * own teaching semester (`fromSheet` false).
 *
 * Summer dates are not schedule semesters (the cards are fall/spring) and are
 * skipped, so dating a summer course does not move the schedule to the fall
 * before its courses are marked; a date past `latestDatable` is a typo and is
 * skipped too. */
export function sheetSemester(rows: Iterable<{ lastOffered?: Term; offeredNow?: boolean }>, today: Term): { term: Term; fromSheet: boolean } {
  const limit = latestDatable(today);
  const marked = new Map<number, { term: Term; rows: number }>();
  let latest: Term | undefined;
  for (const r of rows) {
    const t = r.lastOffered;
    if (t === undefined || t.season === 'summer' || compareTeaching(t, limit) > 0) continue;
    const term: Term = { season: t.season, year: t.year };
    if (latest === undefined || compareTeaching(term, latest) > 0) latest = term;
    if (r.offeredNow !== true) continue;
    const same = marked.get(semesterSeq(term));
    if (same) same.rows += 1;
    else marked.set(semesterSeq(term), { term, rows: 1 });
  }
  const [most] = [...marked.values()].sort((a, b) => b.rows - a.rows || compareTeaching(b.term, a.term));
  const term = most?.term ?? latest;
  return term === undefined ? { term: teachingTermOf(today), fromSheet: false } : { term, fromSheet: true };
}

/** How a row's `last_offered` stands to the schedule's semester.
 *   `current` — dated it: `offered_now` speaks for it.
 *   `other`   — dated another semester (an earlier one, or a summer): its
 *               `offered_now` is left over from when it ran, and not shown.
 *   `undated` — no readable `last_offered`: the same.
 *   `ahead`   — dated past `latestDatable` (a typo): the row shows nothing. */
export type RowFreshness = 'current' | 'other' | 'undated' | 'ahead';

export interface RowSchedule {
  /** What the row says about the schedule semester's card: true/false as
   * recorded, undefined when the row says nothing usable. */
  this?: boolean;
  /** The same for the semester after it. */
  next?: boolean;
  freshness: RowFreshness;
}

/** What one row says about the two cards: `semester` is the schedule's
 * semester (`sheetSemester`), `today` the date's — for the typo guard. */
export function rowSchedule(semester: Term, today: Term, row: { lastOffered?: Term; offeredNow?: boolean; offeredNext?: boolean }): RowSchedule {
  const dated = row.lastOffered === undefined ? undefined : teachingTermOf(row.lastOffered);
  if (dated !== undefined && compareTeaching(dated, latestDatable(today)) > 0) return { freshness: 'ahead' };
  const freshness: RowFreshness = dated === undefined ? 'undated' : compareTeaching(dated, teachingTermOf(semester)) === 0 ? 'current' : 'other';
  return {
    freshness,
    ...(freshness === 'current' && row.offeredNow !== undefined ? { this: row.offeredNow } : {}),
    ...(row.offeredNext !== undefined ? { next: row.offeredNext } : {}),
  };
}

/** One of the two schedule cards. */
export type ScheduleCard = 'this' | 'next';

/** What a course says about one schedule card (red-team Q16, DGS 2026-12-11:
 * option 2 — "The row in effect in each card's semester"). */
export interface CardReading<R> {
  /** The course's row in effect in the card's semester: the one the card
   * displays, and the one whose cells decide whether it is listed. */
  row: R;
  /** What that row says about the card (`rowSchedule`): true/false, absent when
   * it says nothing usable. */
  says?: boolean;
  freshness: RowFreshness;
  /** Another of the course's rows says yes for this card and the row in effect
   * does not: the yes is not shown, and the line under the cards counts it. */
  yesOnAnotherRow: boolean;
}

/** `versions`: all of one course's rows, sorted as `rules.courses` keeps them;
 * `semester`: the schedule's semester (`sheetSemester`); `today`: the date's
 * semester, for the typo guard. */
export function cardReading<R extends { effectiveTerm?: Term; lastOffered?: Term; offeredNow?: boolean; offeredNext?: boolean }>(
  versions: readonly R[],
  card: ScheduleCard,
  semester: Term,
  today: Term,
): CardReading<R> | undefined {
  const { thisTerm, nextTerm } = scheduleTerms(semester);
  const row = ruleRowIn(versions, card === 'this' ? thisTerm : nextTerm);
  if (row === undefined) return undefined;
  const said = (r: R): boolean | undefined => {
    const rs = rowSchedule(semester, today, r);
    return card === 'this' ? rs.this : rs.next;
  };
  const says = said(row);
  return {
    row,
    ...(says !== undefined ? { says } : {}),
    freshness: rowSchedule(semester, today, row).freshness,
    yesOnAnotherRow: says !== true && versions.some((v) => v !== row && said(v) === true),
  };
}

/** The rows whose `last_offered` is past `latestDatable(today)`: a typo the
 * schedule ignores (reading (c), confirmed by the DGS on 2026-11-08 with
 * "when there is such a typo, show a warning on the webpage" —
 * sheet-warnings.ts `lastOfferedTypoIssues`). */
export function lastOfferedTypos<R extends { lastOffered?: Term }>(rows: Iterable<R>, today: Term): R[] {
  const limit = latestDatable(today);
  return [...rows].filter((r) => r.lastOffered !== undefined && compareTeaching(teachingTermOf(r.lastOffered), limit) > 0);
}

/** What an EMPTY schedule card says (courses-page.ts), from how many of the rows
 * the card could list — active CSE courses — have an answer for its semester
 * (red-team RT-203, 2026-12-11). None: the semester is not on the sheet yet.
 * Fewer than five: the answers so far, all "no" — the singular said "it is being
 * offered" over an empty card, and non-CSE or retired rows marked yes, which the
 * card never lists, were counted (review R-9 kept a lone "no" from reading as a
 * published empty schedule). Five or more: none is listed. */
export function emptyScheduleCardText(answered: number, termText: string): string {
  if (answered === 0) return `The rules sheet does not list ${termText} yet.`;
  if (answered < 5) {
    return `Only ${answered} course${answered === 1 ? ' has' : 's have'} been marked for ${termText} so far, and ${answered === 1 ? 'it is not' : 'none of them are'} being offered. The rest of the semester is not on the sheet yet.`;
  }
  return `No course is listed for ${termText}.`;
}

/** The two cards' semesters: the schedule's semester and the one after. */
export function scheduleTerms(semester: Term): { thisTerm: Term; nextTerm: Term } {
  const thisTerm = teachingTermOf(semester);
  return { thisTerm, nextTerm: afterTeachingTerm(thisTerm) };
}

/** The semester the three course-rules pages call current, and how the sheet's
 * schedule stands to the calendar. */
export interface PageSemester {
  /** The semester the sheet's schedule describes (`sheetSemester`). */
  scheduled: Term;
  /** The one the pages name, and whose rules their lists show: the schedule's,
   * or the calendar's own once that has passed it — a sheet nobody has moved on
   * must not go on showing a rule that a newer one has replaced. */
  term: Term;
  /** The calendar has left the schedule's semester. */
  behind: boolean;
  /** The sheet has moved on before the semester we are in is over: to the fall
   * in the spring or the summer, to the spring before the fall's examinations
   * end. “This semester” would tell a reader in June that classes they cannot
   * register for yet are under way (review R-18, 2026-09-18). */
  coming: boolean;
}

/** From this day the fall is over: its examinations end between December 13
 * and 19 in the Registrar's calendars for 2025 to 2032 (registrar.nd.edu). The
 * calendar's own fall lasts to December 31 (term.ts `termOfDate`). */
const FALL_IS_OVER = '12-20';

/** DGS 2026-12-26, with the fall over and the sheet moved on to Spring 2027:
 * CSE 50502 satisfied the Algorithms area in Fall 2026 only, so the page should
 * no longer list it there. Until that day the schedule followed the sheet, but
 * each course's rule followed the calendar, which calls 26 December Fall 2026:
 * two semesters on one page, and neither named as the current one.
 *
 * `todayIso` is Notre Dame's date. The self-check asks here too, for its own
 * current semester (`dayInCurrentSemester`); a course on a student's record is
 * still judged by the rule of the semester it was taken in. */
export function pageSemester(rules: Pick<Rules, 'courses'>, todayIso: string): PageSemester {
  const today = termOfDate(todayIso);
  const fallIsOver = today.season === 'fall' && todayIso.slice(5, 10) >= FALL_IS_OVER;
  const scheduled = teachingTermOf(sheetSemester([...rules.courses.values()].flat(), today).term);
  const behind = compareTeaching(scheduled, teachingTermOf(today)) < 0;
  return {
    scheduled,
    term: behind ? today : scheduled,
    behind,
    coming: compareTeaching(scheduled, today) > 0 && !fallIsOver,
  };
}

/** The day the self-check counts from: every semester it names, every deadline
 * and every “in progress” (DGS 2026-12-26, in Korean: “make the self-check's
 * current semester follow the course pages'”; it said Fall 2026 beside pages
 * that said Spring 2027). Today — or, once the course pages call the spring the
 * current semester in the last days of December, the day after the fall's last:
 * the page then reads what it would read on January 1 anyway.
 *
 * A semester the course pages call “coming” is not the current one yet: moving
 * the sheet on early must not tell every student that the fall's deadlines have
 * passed while they are sitting its examinations. And a sheet nobody has moved
 * on holds nothing back: the pages name the calendar's semester then.
 *
 * Only for counting. A date the page prints, stamps or compares with one the
 * student typed stays the calendar's (app.ts `realTodayIso`). */
export function dayInCurrentSemester(rules: Pick<Rules, 'courses'>, todayIso: string): string {
  const { term, coming } = pageSemester(rules, todayIso);
  const today = termOfDate(todayIso);
  if (coming || compareTeaching(term, today) <= 0) return todayIso;
  return addDaysIso(endOfTerm(today).date, 1) ?? todayIso;
}
