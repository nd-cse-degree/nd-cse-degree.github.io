// "Taken as" on one transcript that covers both degrees of a 4+1 or 5+1 (DGS 2026-12-27: "the first
// four years are undergraduate courses, whatever their codes; those of the fifth or sixth year have to
// be judged by the course's code or number").
//
// So the first four years in which the student took courses there are "UG student", also where the
// transcript registers a course as a graduate one, since a senior took it. After them the transcript's
// own UG/GR decides, course by course; where it prints none, the course's number does, by the
// university's table in the rules sheet (src/data/course-numbers.ts). A number the university gives to
// both levels, or a university without a table, says nothing: the student chooses, the app does not guess.
//
// Until then a date or two years' distance from the end decided. A scholarship's date read as the
// degree's, or a transcript that dates no degree, made the third or fourth year graduate work, and
// degrees awarded together left no graduate course at all.
//
// A student who finished the bachelor's sooner, or began it elsewhere, has graduate courses among the
// four years. They change those rows, or set the semester of the award, which then ends the
// undergraduate years: it is their own answer, where a date read from the transcript may be another's.
//
// Pure logic, no DOM: tests/four-plus-one.test.ts.
import { levelByNumber, type CourseNumbers } from '../data/course-numbers.ts';
import { termIndex } from '../engine/term.ts';
import type { Season, Term } from '../engine/types.ts';
import type { Level } from '../transcript/level-prefill.ts';
import type { TakenAsRow } from './taken-as.ts';

export const UNDERGRADUATE_YEARS = 4;

type Dated = { season: Season; seasonUnread?: true; year: number | undefined };

/** The years in which the student took courses, numbered from 1. An academic year runs from fall to
 * summer, or with the calendar where the studies began in a spring. A year without a course (a leave)
 * is not counted, and a summer before the first semester belongs to the first year. Gives the number of
 * years, and a row's own; undefined for a row whose semester or year the transcript does not say. */
export function studyYears(rows: readonly Dated[]): { count: number; of: (row: Dated) => number | undefined } {
  const terms = rows.filter((r) => r.year !== undefined && r.seasonUnread !== true).map((r): Term => ({ season: r.season, year: r.year! }));
  if (terms.length === 0) return { count: 0, of: () => undefined };
  const semesters = terms.filter((t) => t.season !== 'summer');
  const first = (semesters.length > 0 ? semesters : terms).reduce((a, b) => (termIndex(b) < termIndex(a) ? b : a));
  const fromFall = first.season === 'fall';
  // Named by the calendar year each began in.
  const yearOf = (t: Term): number => Math.max(fromFall && t.season !== 'fall' ? t.year - 1 : t.year, first.year);
  const attended = [...new Set(terms.map(yearOf))].sort((a, b) => a - b);
  return { count: attended.length, of: (r) => (r.year === undefined || r.seasonUnread === true ? undefined : attended.indexOf(yearOf({ season: r.season, year: r.year })) + 1) };
}

/** The level in the transcript's own words for a course: its UG/GR, or its block's. */
const printedLevel = (r: TakenAsRow): Level | undefined => (r.levelPrinted === true ? r.registeredLevel : undefined);

/** Whether the transcript in the Master's row of a 4+1 covers the bachelor's years too. The student is
 * asked on the Ph.D. page ("one transcript for both"); the MSCSE page has one row and does not ask, so
 * there three years or more with a sign of the bachelor's degree say so. More than four years do
 * whatever was answered, and two or fewer never do: a transcript that short is of one degree. */
export function coversBothDegrees(rows: readonly TakenAsRow[], oneTranscript: boolean | undefined, bachelorsNamed: boolean): boolean {
  const { count } = studyYears(rows);
  if (count > UNDERGRADUATE_YEARS) return true;
  if (oneTranscript === false || count === 1 || count === 2) return false;
  return oneTranscript === true || bachelorsNamed || new Set(rows.map(printedLevel).filter((l) => l !== undefined)).size > 1;
}

/** Fill in "Taken as" by the rule above; a row the student has set keeps it. Run again when something it
 * goes by changes: the university's name, a row's course id or semester, the award semester the student sets. */
export function fillByYears(rows: readonly TakenAsRow[], numbers: CourseNumbers | undefined, awardSetByHand?: Term): void {
  const years = studyYears(rows);
  for (const r of rows) {
    if (r.levelSource === 'student') continue;
    delete r.levelOpen;
    const year = years.of(r);
    const afterAward = awardSetByHand !== undefined && year !== undefined && termIndex({ season: r.season, year: r.year! }) > termIndex(awardSetByHand);
    const printed = printedLevel(r);
    const byNumber = levelByNumber(numbers, r.courseId);
    const level = printed ?? (byNumber === 'shared' ? undefined : byNumber);
    if (year !== undefined && year <= UNDERGRADUATE_YEARS && !afterAward) {
      r.level = 'undergraduate';
      r.levelSource = 'years';
    } else if (level !== undefined && (year !== undefined || level === 'undergraduate')) {
      // (Without a year, a graduate course may still be one of the first four years.)
      r.level = level;
      r.levelSource = printed !== undefined ? 'transcript' : 'number';
    } else {
      // Among the graduate rows until the student chooses, so that it stays in sight and ticked.
      r.level = 'graduate';
      r.levelSource = 'slot';
      r.levelOpen = true;
    }
  }
}
