// The courses a request email lists, against the courses on its transcripts.
//
// It says where the two differ, and never more: a PDF altered before it was sent, or one
// this page misreads, looks the same as a changed email. The official transcripts, which
// each university sends to the Graduate School, decide. No DOM.
import type { ExternalParseResult } from '../transcript/external.ts';
import type { ParsedTranscript } from '../transcript/parse.ts';
import { universityGradeScale, universityTransferMark } from '../data/external.ts';
import { gradeFromScale } from '../data/grade-scale.ts';
import { courseIdKey, normalizeCourseTitle, normalizeUniversity } from '../data/names.ts';
import type { Rules } from '../data/types.ts';
import { formatCredits } from '../engine/credits.ts';
import { gpaText } from '../engine/requirements/shared.ts';
import { termLabel } from '../engine/term.ts';
import { resolveCampus } from '../transcript/campus.ts';
import type { ListedCourse, RequestFacts, Slot } from './read-request.ts';

export interface TranscriptRow {
  courseId: string;
  title: string;
  credits: number | undefined;
  /** The letters its printed result can stand for: one, or two where a university reads
   * undergraduate and graduate marks differently. None for a mark in no table. */
  letters: string[];
  /** What is printed, when that is no letter: "72". */
  mark?: string;
  /** "Fall 2024", or "2024" when the season was not read. */
  term: string;
  /** Where the transcript says so. */
  level?: 'undergraduate' | 'graduate';
  /** Credit from another university, as Notre Dame's transcript lists it: "IP" there is no grade. */
  posted?: true;
}

export interface Transcript {
  file: string;
  notreDame: boolean;
  /** As the transcript prints it; undefined when it names none in its text. */
  university?: string;
  rows: TranscriptRow[];
  gpa?: number;
  /** When the current program began, as the app reads it from the terms; then the other
   * semester it can be, after a degree awarded here in between (our MSCSE, say). */
  entered?: string[];
  /** Read from a scan's picture: a difference may be the reading's. */
  approximate?: true;
  /** It covers a bachelor's degree too: the app leaves most of its courses out by itself. */
  undergraduateToo?: true;
}

/** Four years or more: a bachelor's is likely on it, also when it prints no level (a 4+1). */
function spansABachelors(terms: readonly string[]): boolean {
  const years = terms.map((t) => Number(/\d{4}$/.exec(t)?.[0])).filter((y) => y > 0);
  return years.length > 0 && Math.max(...years) - Math.min(...years) >= 4;
}

export function ndTranscript(file: string, parsed: ParsedTranscript): Transcript {
  return {
    file,
    notreDame: true,
    rows: parsed.courses.map((c) => ({
      courseId: c.courseId,
      title: c.title ?? '',
      credits: c.credits,
      letters: [c.grade],
      term: termLabel(c.term),
      ...(c.level ? { level: c.level } : {}),
      ...(c.origin === 'transfer' ? { posted: true as const } : {}),
    })),
    ...(parsed.cumulativeGpa !== undefined ? { gpa: parsed.cumulativeGpa } : {}),
    ...(parsed.entryTerm ? { entered: [parsed.entryTerm.term, ...(parsed.entryTerm.alternative ? [parsed.entryTerm.alternative.term] : [])].map(termLabel) } : {}),
  };
}

export function otherTranscript(file: string, parsed: ExternalParseResult, rules: Pick<Rules, 'universities'>, approximate = false): Transcript {
  const { university } = parsed;
  const rows = parsed.courses
    // Another school's credit, by the university's table, as the import leaves it out.
    .filter((c) => !universityTransferMark(rules.universities, university, c.rawGrade))
    .map((c): TranscriptRow => {
      const byTable = (['graduate', 'undergraduate'] as const).flatMap((level) => gradeFromScale(universityGradeScale(rules.universities, university, level), c.rawGrade) ?? []);
      return {
        courseId: c.courseId,
        title: c.title ?? '',
        credits: c.credits,
        letters: c.grade !== undefined ? [c.grade] : [...new Set(byTable)],
        ...(c.grade === undefined && c.rawGrade !== undefined ? { mark: c.rawGrade } : {}),
        term: c.year === undefined ? '' : c.season === undefined ? String(c.year) : termLabel({ season: c.season, year: c.year }),
        ...(c.level ? { level: c.level } : {}),
      };
    });
  const bachelorsToo = parsed.mixedLevels || parsed.bachelorsNamed || parsed.bachelorsConferred || parsed.bachelorsConferredOn || spansABachelors(rows.map((r) => r.term));
  return {
    file,
    notreDame: false,
    ...(university ? { university } : {}),
    rows,
    ...(approximate ? { approximate: true as const } : {}),
    ...(bachelorsToo ? { undergraduateToo: true as const } : {}),
  };
}

/** The app's own words for the parts of a course (FIELD_WORD in ui/provenance.ts). */
export type Part = 'course number' | 'title' | 'credits' | 'grade' | 'term' | 'level' | 'university';

export interface Difference {
  part: Part;
  /** What the transcript shows there; '' for something this page could not read. */
  transcript: string;
  /** The email itself says the student changed this part. */
  declared: boolean;
  /** No contradiction, only something to look at: the transcript says less there than the
   * email, or this page's reading of that part is a guess. */
  byEye?: true;
}

/** `same`: as on the transcript. `declared`: the student says what they changed.
 * `differs`: they do not. `unsure`: a part could not be read, or the course or a part of
 * it only from a scan (without a difference: not found on that scan).
 * `absent`: on no attached transcript of that university. `no-transcript`: none is attached. */
export type CourseState = 'same' | 'declared' | 'differs' | 'unsure' | 'absent' | 'no-transcript';

export interface CheckedCourse {
  course: ListedCourse;
  state: CourseState;
  differences: Difference[];
  transcript?: Transcript;
}

/** Courses the email's own count leaves unexplained. */
export interface CountGap {
  transcript: Transcript;
  /** How many of the transcript's courses the email says were imported or left out. */
  said: number;
  shown: number;
}

export interface Comparison {
  courses: CheckedCourse[];
  /** Each transcript's courses that the email does not list; `leftOut`: it names them as left out. */
  unlisted: { transcript: Transcript; rows: (TranscriptRow & { leftOut: boolean })[] }[];
  gaps: CountGap[];
  /** What the email states and Notre Dame's transcript shows; no `transcript` when it shows none. */
  gpa?: { email: number; transcript?: number };
  entered?: { email: string; transcript?: string };
  /** Is Notre Dame's transcript here at all? */
  notreDame: boolean;
}

const same = (a: string, b: string): boolean => a.trim().toLowerCase() === b.trim().toLowerCase();
/** "3.667" and "3.67" are not the same figure, though one may be the other rounded: 2.996
 * is under the minimum that 3.00 meets. The emails print up to three decimals. */
export const sameGpa = (a: number, b: number): boolean => gpaText(a) === gpaText(b);
export const roundedGpa = (a: number, b: number): boolean => Math.abs(a - b) < 0.0051;

/** The titles the course rules have for a listed course (page.ts takes them from the sheet). */
export type RulesTitles = (course: ListedCourse) => readonly string[];

/** One university, or two names of which one holds the other ("Purdue University",
 * "Purdue University Fort Wayne"): not enough to call them two. Nor is a campus and the
 * bare name of its system, which some transcripts print: the app had the student choose. */
function sameUniversity(a: string, b: string): boolean {
  const x = normalizeUniversity(a);
  const y = normalizeUniversity(b);
  const campusOf = (campus: string, printed: string): boolean => {
    const { system, campus: named } = resolveCampus(printed);
    return (named ? [named] : (system?.campuses ?? [])).some((c) => normalizeUniversity(c.full) === campus);
  };
  return x === y || x.includes(y) || y.includes(x) || campusOf(x, b) || campusOf(y, a);
}

function differencesOf(course: ListedCourse, row: TranscriptRow, transcript: Transcript, rulesTitles: RulesTitles): Difference[] {
  const out: Difference[] = [];
  const differs = (part: Part, shown: string, byEye = false): void => void out.push({ part, transcript: shown, declared: course.changed.includes(part), ...(byEye ? { byEye: true as const } : {}) });
  if (courseIdKey(course.courseId) !== courseIdKey(row.courseId)) differs('course number', row.courseId || 'no number');
  if (course.title !== '' && row.title !== '' && !same(course.title, course.courseId)) {
    const [mine, printed] = [normalizeCourseTitle(course.title), normalizeCourseTitle(row.title)];
    const cut = mine.startsWith(printed);
    const theRules = rulesTitles(course).some((t) => normalizeCourseTitle(t) === mine);
    // A transcript cuts long titles, and the emails then print the course rules' (`fullerTitle`).
    if (mine !== printed && !(cut && theRules)) differs('title', row.title, cut || theRules || printed.startsWith(mine));
  }
  if (course.credits !== undefined && (row.credits === undefined || Math.abs(row.credits - course.credits) > 0.0051)) differs('credits', row.credits === undefined ? '' : formatCredits(row.credits));
  // Notre Dame prints no grade for the credit it posts: the app keeps "IP" for it, and the
  // emails say that or "—". Any other grade cannot be checked there.
  if (course.grade !== '—' && row.posted === true && row.letters.every((l) => l === 'IP')) {
    if (course.grade !== 'IP') differs('grade', 'not printed', true);
  } else if (course.grade !== '—' && !row.letters.includes(course.grade)) {
    const printed = row.letters.length > 0 ? row.letters.join(' or ') : (row.mark ?? '');
    // "B (my reading of the mark “72”)" where the transcript prints 72: said as it is.
    const reading = row.letters.length === 0 && row.mark !== undefined && course.mark !== undefined && same(row.mark, course.mark);
    out.push({ part: 'grade', transcript: printed, declared: reading || course.changed.includes('grade') });
  }
  if (!same(course.term, row.term) && row.posted !== true) {
    // Only the year was read: enough when it is the email's.
    if (!(/^\d{4}$/.test(row.term) && course.term.endsWith(row.term))) differs('term', row.term);
  }
  // The emails print no level: they put the course under a transcript, and say when the student changed it.
  if (course.changed.includes('level') || (row.level === 'undergraduate' && (course.slot === 'masters' || course.slot === 'phd'))) differs('level', row.level ?? 'not printed', true);
  // By eye: a name in a logo or a letterhead is easily misread, and the student then corrected it.
  if (course.university !== '' && transcript.university !== undefined && !transcript.notreDame && !sameUniversity(course.university, transcript.university)) differs('university', transcript.university, true);
  return out;
}

/** Does the sentence name this course — "CS 501", and not only "CS 5010"? */
function names(sentence: string, course: string): boolean {
  const inWord = (sign: string | undefined): boolean => sign !== undefined && /\w/.test(sign);
  for (let at = course === '' ? -1 : sentence.indexOf(course); at >= 0; at = sentence.indexOf(course, at + 1))
    if (!inWord(sentence[at - 1]) && !inWord(sentence[at + course.length])) return true;
  return false;
}

const isByEye = (d: Difference): boolean => d.transcript === '' || d.byEye === true;
const isOwn = (course: ListedCourse, t: Transcript): boolean => (course.university === '' ? t.notreDame : t.university !== undefined && sameUniversity(course.university, t.university));

/** The transcripts a listed course can be on, those of its own university first. */
function transcriptsFor(course: ListedCourse, all: readonly Transcript[]): Transcript[] {
  if (course.university === '') return all.filter((t) => t.notreDame);
  const others = all.filter((t) => !t.notreDame);
  const own = others.filter((t) => isOwn(course, t));
  // Then one that names no university, or another: the difference is then said. Last,
  // Notre Dame's, which lists credit it accepted.
  return [...own, ...others.filter((t) => !own.includes(t)), ...all.filter((t) => t.notreDame && t.rows.some((r) => r.posted))];
}

export function compareRequest(facts: RequestFacts, transcripts: readonly Transcript[], rulesTitles: RulesTitles = () => []): Comparison {
  const taken = new Set<TranscriptRow>();
  const found = new Map<ListedCourse, { transcript: Transcript; row: TranscriptRow }>();
  // The surest first, so that a course taken in two semesters is not paired crosswise:
  // number and semester, then the number alone, then the title for a changed number.
  const sameNumber = (c: ListedCourse, r: TranscriptRow): boolean => courseIdKey(c.courseId) !== '' && courseIdKey(c.courseId) === courseIdKey(r.courseId);
  const byTitle = (c: ListedCourse, r: TranscriptRow): boolean => c.title !== '' && normalizeCourseTitle(c.title) === normalizeCourseTitle(r.title);
  const byCutTitle = (c: ListedCourse, r: TranscriptRow): boolean => c.title !== '' && r.title !== '' && normalizeCourseTitle(c.title).startsWith(normalizeCourseTitle(r.title));
  const passes: ((c: ListedCourse, r: TranscriptRow) => boolean)[] = [
    (c, r) => sameNumber(c, r) && same(c.term, r.term),
    (c, r) => courseIdKey(c.courseId) === '' && byTitle(c, r) && same(c.term, r.term),
    sameNumber,
    byTitle,
    (c, r) => courseIdKey(c.courseId) === '' && byCutTitle(c, r) && same(c.term, r.term),
  ];
  // Credit that Notre Dame posted has no grade there. It answers first for a course the
  // email took from that transcript, and last for any other, whose grade is to be compared.
  const postedFirst = (c: ListedCourse): boolean => c.university !== '' && (c.slot === 'nd' || c.grade === '—' || c.grade === 'IP');
  for (const first of [true, false])
    for (const fits of passes)
      for (const course of facts.courses) {
        if (found.has(course)) continue;
        const posted = postedFirst(course) === first;
        // Its own university's before another's; of an older and a newer one, the one it agrees with.
        type Hit = { transcript: Transcript; row: TranscriptRow; apart: number };
        const closer = (a: Hit, b: Hit): Hit => ((isOwn(course, a.transcript) ? 0 : 100) + a.apart <= (isOwn(course, b.transcript) ? 0 : 100) + b.apart ? a : b);
        const hits = transcriptsFor(course, transcripts).flatMap((transcript) =>
          transcript.rows.filter((r) => (r.posted === true) === posted && !taken.has(r) && fits(course, r)).map((row): Hit => ({ transcript, row, apart: differencesOf(course, row, transcript, rulesTitles).length })),
        );
        if (hits.length === 0) continue;
        const best = hits.reduce(closer);
        taken.add(best.row);
        found.set(course, best);
      }

  const courses = facts.courses.map((course): CheckedCourse => {
    const hit = found.get(course);
    if (!hit) {
      const own = transcriptsFor(course, transcripts).filter((t) => t.notreDame === (course.university === '') && (t.notreDame || t.university === undefined || sameUniversity(course.university, t.university)));
      // It may stand on a scan and be misread there.
      const scan = own.find((t) => t.approximate);
      return { course, state: own.length === 0 ? 'no-transcript' : scan ? 'unsure' : 'absent', differences: [], ...(scan ? { transcript: scan } : {}) };
    }
    const differences = differencesOf(course, hit.row, hit.transcript, rulesTitles);
    const open = differences.filter((d) => !d.declared);
    const state = differences.length === 0 ? 'same' : open.length === 0 ? 'declared' : hit.transcript.approximate || open.every(isByEye) ? 'unsure' : 'differs';
    return { course, state, differences, transcript: hit.transcript };
  });

  const unlisted = transcripts.map((transcript) => ({
    transcript,
    rows: transcript.rows
      // Not a listed course again, from a second copy of its transcript.
      .filter((r) => !taken.has(r) && !facts.courses.some((c) => sameNumber(c, r) && same(c.term, r.term)))
      .map((r) => ({ ...r, leftOut: names(facts.leftOut, courseIdKey(r.courseId) !== '' ? r.courseId : r.title) })),
  }));

  // Which transcript the app's Master's row held is not on the PDF: the courses found on it say so.
  // (One that Notre Dame's transcript lists too says nothing of the other.)
  const slotOf = (t: Transcript): Slot | undefined => (t.notreDame ? 'nd' : courses.find((c) => c.transcript === t && c.course.slot !== undefined && c.course.slot !== 'nd')?.course.slot);
  // Credit from another university that Notre Dame's transcript lists too is one course on
  // the record; so is one the student had typed before the import. Neither is a gap.
  const posted = transcripts.flatMap((t) => t.rows.filter((r) => r.posted)).length;
  const gaps = transcripts.flatMap((transcript): CountGap[] => {
    const slot = slotOf(transcript);
    // Of undergraduate courses the app itself leaves most out, and says nothing of them.
    if (slot === undefined || slot === 'bachelors' || transcript.undergraduateToo || transcript.approximate || transcripts.filter((t) => slotOf(t) === slot).length !== 1) return [];
    const imported = facts.imported[slot];
    if (imported === undefined) return [];
    const said = imported + unlisted.find((u) => u.transcript === transcript)!.rows.filter((r) => r.leftOut).length;
    const graduate = transcript.rows.filter((r) => r.level !== 'undergraduate' && r.posted !== true).length;
    return said + facts.fromNone + (transcript.notreDame ? 0 : posted) < graduate ? [{ transcript, said, shown: graduate }] : said > transcript.rows.length ? [{ transcript, said, shown: transcript.rows.length }] : [];
  });

  // The last of two Notre Dame transcripts, unless the email agrees with another.
  const nd = transcripts.filter((t) => t.notreDame);
  const gpas = nd.flatMap((t) => (t.gpa !== undefined ? [t.gpa] : []));
  const starts = nd.flatMap((t) => (t.entered !== undefined ? [t.entered] : []));
  const { gpa: stated } = facts;
  const gpa = stated === undefined ? undefined : gpas.reduce<number | undefined>((a, b) => (a !== undefined && Math.abs(a - stated) < Math.abs(b - stated) ? a : b), undefined);
  const entered = starts.flat().find((s) => s === facts.entered) ?? starts.at(-1)?.[0];
  return {
    courses,
    unlisted: unlisted.filter((u) => u.rows.length > 0),
    gaps,
    ...(facts.gpa !== undefined ? { gpa: { email: facts.gpa, ...(gpa !== undefined ? { transcript: gpa } : {}) } } : {}),
    ...(facts.entered !== undefined ? { entered: { email: facts.entered, ...(entered !== undefined ? { transcript: entered } : {}) } } : {}),
    notreDame: nd.length > 0,
  };
}
