// "Taken as" on an earlier transcript, and what the student's own answers settle of it.
//
// The preview fills in "Taken as" from the transcript: its level labels, the date the bachelor's
// degree was awarded, or the two-year rule when it says nothing. Each is a reading, and a reading can
// be wrong. A scholarship's date printed beside the degree's name, or semesters numbered "Level 1" to
// "Level 8", made the later years of an undergraduate transcript graduate work, and graduate work
// transfers (DGS 2026-12-27). The opening questions have already asked whether one university gave the
// student both degrees. When it did not, no transcript of theirs holds both kinds of course, and the
// row it was imported in says which kind it holds. So the answers come first. When it did, in one
// program (a 4+1 or 5+1), the first four years are undergraduate and the later ones go by the
// transcript's own UG/GR or the course's number (four-plus-one.ts, the same day). When it did in two
// separate programs and one transcript covers both, the semester of the bachelor's award parts them
// (`fillByAward`; DGS, later that day). Only for a student who has not answered yet is "Taken as" read
// from the transcript as before.
//
// Pure logic, no DOM: tests/taken-as-answers.test.ts, tests/separate-programs.test.ts.
import type { CourseNumbers } from '../data/course-numbers.ts';
import { isNotreDameInstitution } from '../data/external.ts';
import { termIndex, termOfDate } from '../engine/term.ts';
import type { Season, Term } from '../engine/types.ts';
import type { ExternalParseResult } from '../transcript/external.ts';
import { prefillLevelsByTerm, type Level, type LevelSource, type Slot } from '../transcript/level-prefill.ts';
import { isFourPlusOne, mastersAtBachelors, notreDameBachelors, samePlaceOf, type Background } from './background.ts';
import { coversBothDegrees, fillByYears, studyYears, UNDERGRADUATE_YEARS } from './four-plus-one.ts';
import { asksAlsoElsewhere } from './prior-nd.ts';

/** Whether the student's answers rule out a transcript that covers both a bachelor's and a graduate
 * degree: the two were at different universities, or were separate programs at one that gave a
 * transcript for each, or no graduate study was at another university at all. False while the answers
 * do not say. */
export function noCombinedRecord(b: Partial<Background> | undefined): boolean {
  if (b?.bachelors === undefined || b.graduate === undefined) return false;
  if (b.graduate === 'elsewhere') return samePlaceOf(b) === false || (b.combinedProgram === false && b.oneTranscript === false);
  // A Notre Dame MSCSE student with a degree from elsewhere as well is not asked where that was.
  if (asksAlsoElsewhere(b.graduate)) return b.alsoElsewhere === false || notreDameBachelors(b);
  return b.graduate === 'none' || b.graduate === 'nd-other';
}

/** What this needs of a preview row; `level` and `levelSource` are filled in here. */
export interface TakenAsRow {
  courseId: string;
  season: Season;
  seasonUnread?: true;
  year: number | undefined;
  level: Level;
  levelSource: LevelSource;
  /** The level the reader took the transcript to state, which the check against its printed totals uses. */
  registeredLevel?: Level;
  /** …in the transcript's own words for the course or its block, not worked out from a date, a totals
   * line or a numbered level. */
  levelPrinted?: true;
  /** Nothing says which it was: the student chooses, and the row waits for it. `level` holds only the
   * menu's place meanwhile. On one transcript for two degrees alone: a 4+1's (four-plus-one.ts), or two
   * separate programs' until the bachelor's award is entered (`fillByAward`). */
  levelOpen?: true;
}

export interface TakenAs {
  /** Rows of both levels: the preview explains the column and keeps every row in view. */
  mixed: boolean;
  /** The two-year rule's window, when it ran. */
  termPrefill?: { graduateFrom: { season: Season; year: number }; latest: { season: Season; year: number } };
  /** The bachelor's conferral date the preview may use. */
  bachelorsConferredOn?: string;
  /** The date the reader took for the award, not used because courses follow it. */
  awardNotUsed?: string;
  /** One transcript for both degrees of a 4+1: "Taken as" goes by the years and the course numbers, and
   * is filled in again when the university's name, a row or the award term changes (`fillByYears`). */
  byYears?: true;
  /** One transcript for two separate programs at one university: the semester of the bachelor's award
   * decides, and "Taken as" is filled in again when it, or a row's semester, changes (`fillByAward`). */
  byAward?: true;
  /** Undergraduate row: the reader took courses for graduate work, and the student's answers decided
   * otherwise. The preview says so. `all`: it took every one, and the student has a graduate transcript
   * from elsewhere, which this may be. */
  byAnswer?: 'some' | 'all';
  /** Why, when both degrees are from there: each has its own transcript, these are a 4+1's first four
   * years, or the row alone says so. Otherwise the student did no graduate study at that university. */
  byAnswerBecause?: 'own-transcript' | 'first-years' | 'this-row';
  /** Master's or Ph.D. row: this may be the undergraduate transcript, put in the wrong row. The preview
   * says what to do if it is. */
  maybeUndergraduate?: true;
  /** Master's row: the award term the student set by hand decides the rows, as typing it into the
   * preview's box does. The caller applies it (external-upload.ts `relevelByAward`). */
  awardDecides?: true;
}

/** Dated in the award's semester or before it, which is what makes a course an undergraduate one. */
const byAward = (r: TakenAsRow, award: Term): boolean => r.year !== undefined && termIndex({ season: r.season, year: r.year }) <= termIndex(award);

/** A course dated after the award: the date is not that of the degree this transcript is for. */
function coursesFollow(award: string, rows: readonly TakenAsRow[]): boolean {
  const term = termOfDate(award);
  return rows.some((r) => r.year !== undefined && (r.seasonUnread ? r.year > term.year : termIndex({ season: r.season, year: r.year }) > termIndex(term)));
}

/** The date the reader took for the award, for the preview to use, or not when courses follow it. */
function awardFrom(conferredOn: string | undefined, rows: readonly TakenAsRow[]): Pick<TakenAs, 'bachelorsConferredOn' | 'awardNotUsed'> {
  if (conferredOn === undefined) return {};
  return coursesFollow(conferredOn, rows) ? { awardNotUsed: conferredOn } : { bachelorsConferredOn: conferredOn };
}

/** "Taken as" on one transcript for two separate programs at one university (DGS 2026-12-27: some students
 * did the bachelor's and the master's separately, and both may still be on one PDF). The second
 * began after the first was finished, so the bachelor's award parts them: a course dated in its semester
 * or before was taken as an undergraduate, a later one as a graduate student, whatever its number. While
 * the semester is not known the transcript's own UG/GR stands in for it, and a course without one waits.
 * Run again when the award, or a row's semester, changes; a row the student has set keeps it. */
export function fillByAward(rows: readonly TakenAsRow[], award: Term | undefined, source: 'transcript' | 'award'): void {
  for (const r of rows) {
    if (r.levelSource === 'student') continue;
    delete r.levelOpen;
    if (award !== undefined && r.year !== undefined && r.seasonUnread !== true) {
      r.level = byAward(r, award) ? 'undergraduate' : 'graduate';
      r.levelSource = source;
    } else if (r.levelPrinted === true && r.registeredLevel !== undefined) {
      r.level = r.registeredLevel;
      r.levelSource = 'transcript';
    } else {
      // Among the graduate rows meanwhile, so that it stays in sight and ticked.
      r.level = 'graduate';
      r.levelSource = 'slot';
      r.levelOpen = true;
    }
  }
}

/** Whether the date the reader took for the bachelor's award can be the end of the first of two programs:
 * courses follow it, none that the transcript registers as an undergraduate's, and four years of study
 * led to it. Fewer do when the transcript registers every later course as a graduate one. A scholarship's
 * date would make an undergraduate's last years graduate work, so when in doubt the student is asked. */
function endsFirstProgram(date: string, rows: readonly TakenAsRow[]): boolean {
  const award = termOfDate(date);
  const dated = rows.filter((r) => r.year !== undefined && r.seasonUnread !== true);
  const later = dated.filter((r) => !byAward(r, award));
  const registered = (level: Level) => (r: TakenAsRow): boolean => r.levelPrinted === true && r.registeredLevel === level;
  if (later.length === 0 || later.some(registered('undergraduate'))) return false;
  return studyYears(dated.filter((r) => byAward(r, award))).count >= UNDERGRADUATE_YEARS || later.every(registered('graduate'));
}

/** Fill in "Taken as" for a whole preview. `rows` come with the level the reader gave each, or the
 * row's own (undergraduate in the Undergraduate row, graduate in the others). */
export function fillTakenAs(
  rows: TakenAsRow[],
  slot: Slot,
  parsed: Pick<ExternalParseResult, 'university' | 'bachelorsNamed' | 'bachelorsConferredOn' | 'degreeConferred' | 'mixedLevels'>,
  answers: Partial<Background> | undefined,
  /** The bachelor's award term the student set by hand under Your standing, if any. */
  awardSetByHand?: Term,
  /** The university's course numbers in the rules sheet, for a 4+1. */
  numbers?: CourseNumbers,
): TakenAs {
  // The questions ask about other universities; Notre Dame's own transcript states each course's level.
  const elsewhere = !(parsed.university !== undefined && isNotreDameInstitution(parsed.university));
  const separate = noCombinedRecord(answers) && elsewhere;
  const conferredOn = parsed.bachelorsConferredOn;
  /** One university gave the bachelor's and the master's: in one program, or in two. */
  const oneUniversity = elsewhere && slot !== 'phd' && answers !== undefined && mastersAtBachelors(answers);
  const fourPlusOne = oneUniversity && isFourPlusOne(answers);
  if (oneUniversity && !separate) {
    // An Undergraduate row beside "each has its own transcript" holds the bachelor's alone, however many years.
    const both = slot === 'masters' ? coversBothDegrees(rows, answers.oneTranscript, parsed.bachelorsNamed === true) : fourPlusOne && answers.oneTranscript !== false && studyYears(rows).count > UNDERGRADUATE_YEARS;
    if (both) for (const r of rows) if (r.levelPrinted !== true) delete r.registeredLevel; // what a date or a totals line gave
    if (both && !fourPlusOne) {
      const read = conferredOn !== undefined && endsFirstProgram(conferredOn, rows);
      fillByAward(rows, awardSetByHand ?? (read ? termOfDate(conferredOn) : undefined), awardSetByHand !== undefined ? 'award' : 'transcript');
      return { mixed: true, byAward: true, ...(conferredOn === undefined ? {} : read ? { bachelorsConferredOn: conferredOn } : { awardNotUsed: conferredOn }) };
    }
    if (both) {
      fillByYears(rows, numbers, awardSetByHand);
      // A date inside the first four years is not taken for the award: it may be a scholarship's, and the
      // student who did finish by then says so in the preview's box, which asks for the term.
      const years = studyYears(rows);
      const firstYears = rows.filter((r) => (years.of(r) ?? Infinity) <= UNDERGRADUATE_YEARS);
      return { mixed: true, byYears: true, ...awardFrom(conferredOn, firstYears) };
    }
  }
  if ((separate || oneUniversity) && slot === 'bachelors') {
    const graduate = rows.filter((r) => r.level === 'graduate');
    for (const r of graduate) {
      r.level = 'undergraduate';
      r.levelSource = 'slot'; // the row decides, as for a transcript that does not say
      delete r.registeredLevel;
    }
    return {
      mixed: false,
      ...awardFrom(conferredOn, rows),
      ...(graduate.length > 0 ? { byAnswer: graduate.length === rows.length && answers!.graduate === 'elsewhere' ? ('all' as const) : ('some' as const) } : {}),
      ...(graduate.length > 0 && oneUniversity ? { byAnswerBecause: answers.oneTranscript === false ? ('own-transcript' as const) : fourPlusOne ? ('first-years' as const) : ('this-row' as const) } : {}),
    };
  }
  // The graduate transcript of a 4+1 may date both degrees together, after its last course. That date
  // says nothing about the courses, though the reader took every one for the bachelor's.
  if (fourPlusOne && conferredOn !== undefined && !coursesFollow(conferredOn, rows)) {
    for (const r of rows) {
      if (r.levelSource !== 'transcript' || r.levelPrinted === true) continue;
      r.level = 'graduate';
      r.levelSource = 'slot';
      delete r.registeredLevel;
    }
  }
  // The two-year rule looks for an undergraduate half, which the answers rule out: a master's that took
  // three years, on a transcript that names the bachelor's degree it was admitted with, had its first
  // year marked undergraduate. So it does not run. What it would have split may still be the
  // undergraduate transcript, put in the wrong row, and so may one with undergraduate courses on it.
  // Nothing here can tell, so the student is told what to do if it is. An award term the student set by
  // hand is their answer too, and still decides those rows (red-team RT-289): courses in or before it are
  // undergraduate ones, and with none there the transcript is the master's.
  const oneDegree = separate || oneUniversity;
  const wouldSplit = oneDegree && prefillLevelsByTerm(rows.map((r) => ({ ...r })), slot, parsed.bachelorsNamed === true) !== undefined;
  const awardDecides = wouldSplit && awardSetByHand !== undefined && rows.some((r) => byAward(r, awardSetByHand));
  const termPrefill = oneDegree ? undefined : prefillLevelsByTerm(rows, slot, parsed.bachelorsNamed === true);
  const undergraduateYears = awardSetByHand === undefined ? wouldSplit : awardDecides;
  const maybeUndergraduate = oneDegree && !notreDameBachelors(answers!) && parsed.degreeConferred !== true && (undergraduateYears || rows.some((r) => r.level === 'undergraduate'));
  return {
    mixed: parsed.mixedLevels === true || awardDecides || new Set(rows.map((r) => r.level)).size > 1,
    ...(termPrefill ? { termPrefill } : {}),
    ...(conferredOn !== undefined ? { bachelorsConferredOn: conferredOn } : {}),
    ...(maybeUndergraduate ? { maybeUndergraduate: true as const } : {}),
    ...(awardDecides ? { awardDecides: true as const } : {}),
  };
}
