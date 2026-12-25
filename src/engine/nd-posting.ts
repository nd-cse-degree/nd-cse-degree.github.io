// Transfer credit the student's Notre Dame graduate record already shows as
// accepted (policy review round 3, P3-import-1; DGS 2026-10-05: "I want to
// apply (a), (b), and (c), with Option 1", with the three conditions that make
// "only approved credit" true).
//
// The Notre Dame transcript lists such credit in its "Transfer credit
// accepted" block. Graduate credit appears there only after the Graduate
// School has approved it and received the official transcript (Academic Code
// §4.6 criterion 5; DGS Handbook §3.14: "An official transcript from the
// institution where the course/s were taken is required before credits will be
// added to a student's record"). The block dates each row by the Notre Dame
// term the credit was recorded, not the term it was taken.
//
// Shared by the engine (which counts the credit) and the two transcript
// imports (which keep one row per course, whichever transcript came first).
import { hasNoCourseId, isNotreDameInstitution, normalizeCourseId, normalizeCourseTitle, normalizeUniversity, schoolKey } from '../data/external.ts';
import { meetsGradeFloor } from './grades.ts';
import { compareTerm } from './term.ts';
import type { CourseEntry, NdPosting } from './types.ts';

/** The acceptance a transfer row carries: its own `ndPosted`, or — for a row
 * the Notre Dame import added before the mark existed (2026-10-05) — the row
 * itself, read as posted in its own term at its own hours, level unknown. A
 * Notre Dame course filed as earlier coursework (institution Notre Dame) is
 * not transfer credit from another university and carries none. */
export function ndPostingOf(c: CourseEntry): NdPosting | undefined {
  if (c.origin !== 'transfer') return undefined;
  if (c.ndPosted !== undefined) return c.ndPosted;
  if (c.fromNdTranscript === true && !isNotreDameInstitution(c.institution)) {
    return { term: c.term, credits: c.credits, ...(c.registeredLevel !== undefined ? { level: c.registeredLevel } : {}) };
  }
  return undefined;
}

/** One school, however the two transcripts spell it: the same name once
 * folded, or one name inside the other ("Purdue University" and "Purdue
 * University West Lafayette"), word for word. */
export function sameUniversity(a: string | undefined, b: string | undefined): boolean {
  if (a === undefined || b === undefined) return false;
  const x = normalizeUniversity(a);
  const y = normalizeUniversity(b);
  if (x === '' || y === '') return false;
  if (x === y) return true;
  const within = (short: string, long: string) => (` ${long} `).includes(` ${short} `);
  return within(x, y) || within(y, x);
}

/** The schools whose bare name means the flagship campus (DGS 2026-09-12:
 * Purdue, Michigan and Washington are deliberately not systems), and that
 * campus's place, as a transcript may add it. Indiana University and the
 * University of Massachusetts are deliberately NOT here (DGS 2026-10-31,
 * question 11 of the credit-transfer review: "IU has multiple campuses (South
 * Bend, Indianapolis, Bloomington, etc.). U of Massachusetts also has multiple
 * campuses (Lowell, Amherst, Dartmouth, Boston, etc.)"): their bare name and a
 * campus's name stay two schools, and the DGS sees the courses. */
const FLAGSHIP_PLACES: Record<string, string> = {
  'purdue university': 'west lafayette',
  'university of michigan': 'ann arbor',
  'university of washington': 'seattle',
};

/** One school, for counting a student's earlier programs: the same name once
 * folded, or a flagship's bare name and that name with its campus's place
 * ("Purdue University" and "Purdue University West Lafayette"). Stricter than
 * sameUniversity, which pairs a block row with its twin only by course
 * number as well: one name inside the other is also "Indiana University" and
 * "Indiana University of Pennsylvania", or "Purdue University" and "Purdue
 * University Fort Wayne" — two schools, which the two-programs hold must see
 * (review of the fix, 2026-10-29; DECISIONS 2026-10-08). */
export function oneSchool(a: string | undefined, b: string | undefined): boolean {
  // Record words a transcript's header adds, before or after the name, are
  // never a campus: "GEORGIA INSTITUTE OF TECHNOLOGY OFFICIAL DOCUMENT
  // INFORMATION" is Georgia Tech's name on the sheet (CLAUDE.md), and was
  // counted as a second school (review of the fixes, 2026-10-29) — so they go
  // first (schoolKey), and a flagship's campus is read on what is left (a final
  // check of the fixes, the same day).
  const x = schoolKey(a ?? '');
  const y = schoolKey(b ?? '');
  if (x === '' || y === '') return false;
  if (x === y) return true;
  const [short, long] = x.length <= y.length ? [x, y] : [y, x];
  if (!long.startsWith(`${short} `)) return false;
  return FLAGSHIP_PLACES[short] === long.slice(short.length + 1).replace(/^(?:at|in) /, '');
}

/** Two transfer rows that are one course: the same course number from the same
 * other university, whatever term each transcript dates it (P3-import-1 (c)). */
export function sameTransferCourse(a: CourseEntry, b: CourseEntry): boolean {
  if (!(a.origin === 'transfer' && b.origin === 'transfer' && !isNotreDameInstitution(a.institution) && !isNotreDameInstitution(b.institution) && sameUniversity(a.institution, b.institution))) return false;
  // No course number (DGS 2026-11-22: "use the title to match the courses,
  // instead of the course id"): two such rows are one course when their
  // titles are; a row with a number is never the same as one without.
  if (hasNoCourseId(a.courseId) || hasNoCourseId(b.courseId)) {
    const title = normalizeCourseTitle(a.title);
    return hasNoCourseId(a.courseId) && hasNoCourseId(b.courseId) && title !== '' && title === normalizeCourseTitle(b.title);
  }
  return normalizeCourseId(a.courseId) === normalizeCourseId(b.courseId);
}

/** The key two rows share whenever sameTransferCourse says they are one
 * course — the number, or for a row with none its title — and undefined for a
 * row that cannot be one (not a transfer, from Notre Dame, or with neither a
 * number nor a title): the duplicate check compares only rows under one key
 * (red-team RT-167, 2026-12-10). The university is not part of it — it is
 * compared row by row, as word containment (sameUniversity). */
export function transferTwinKey(c: CourseEntry): string | undefined {
  if (c.origin !== 'transfer' || isNotreDameInstitution(c.institution)) return undefined;
  if (hasNoCourseId(c.courseId)) {
    const title = normalizeCourseTitle(c.title);
    return title === '' ? undefined : `title:${title}`;
  }
  return `id:${normalizeCourseId(c.courseId)}`;
}

/** A transfer-block row of the Notre Dame transcript, as either import sees it. */
export type BlockRow = { courseId: string; institution?: string; origin: string; credits: number; title?: string };

const titleKey = (t: string | undefined): string => (t ?? '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/** Each transfer-block row paired with a row of another transcript — the same
 * course from the same university, ONE row per posting: two postings of one
 * course number (two topics courses under it) go to two rows, and a posting
 * with no row left keeps its block row (review of the fixes, 2026-10-29: the
 * second posting was lost, or left a block row beside its course). A row
 * already carrying a posting is taken.
 *
 * Which row: when a course has at least as many postings as rows, every row
 * is one of them, so each posting takes the row with its own title (a
 * topics course's); when it has more rows than postings, the extra rows are
 * retakes, and a posting takes an attempt the Graduate School could have
 * accepted (#22) — the title, then the credits, then the latest only choose
 * among those. Title matches go first, over all the postings, so a posting
 * whose own row is missing never takes another's (a final check of the
 * fixes, 2026-10-29). */
export function pairBlockRows<B extends BlockRow>(rows: readonly CourseEntry[], blocks: readonly B[]): Map<B, CourseEntry> {
  const out = new Map<B, CourseEntry>();
  const taken = new Set<CourseEntry>();
  const transferBlocks = blocks.filter((b) => b.origin === 'transfer');
  const probe = (b: B): CourseEntry => ({ courseId: b.courseId, title: b.title, institution: b.institution, origin: 'transfer' }) as CourseEntry; // the title for a course with no number (2026-11-22)
  const rowsOf = (b: B): CourseEntry[] => rows.filter((c) => c.fromNdTranscript !== true && c.ndPosted === undefined && sameTransferCourse(c, probe(b)));
  // Decided once per course, before any row is taken.
  const everyRowPosted = new Map<B, boolean>(transferBlocks.map((b) => [b, transferBlocks.filter((x) => sameTransferCourse(probe(x), probe(b))).length >= rowsOf(b).length]));
  const sameTitle = (c: CourseEntry, b: B): boolean => titleKey(c.title) !== '' && titleKey(c.title) === titleKey(b.title);
  const take = (b: B, twin: CourseEntry | undefined): void => {
    if (twin === undefined) return;
    out.set(b, twin);
    taken.add(twin);
  };
  // 1. Every row posted: each posting to the row with its own title.
  for (const b of transferBlocks) if (everyRowPosted.get(b)) take(b, preferredTwin(rowsOf(b).filter((c) => !taken.has(c) && sameTitle(c, b))));
  // 2. The rest: an acceptable attempt first when there are retakes, then the
  // same title, the same credits, the latest.
  for (const b of transferBlocks) {
    if (out.has(b)) continue;
    const free = rowsOf(b).filter((c) => !taken.has(c));
    if (free.length === 0) continue;
    const pool = everyRowPosted.get(b) ? free : free.filter((c) => acceptanceRank(c) === Math.min(...free.map(acceptanceRank)));
    const byTitle = pool.filter((c) => sameTitle(c, b));
    const byCredits = pool.filter((c) => Math.abs(c.credits - b.credits) < 1e-9);
    take(b, preferredTwin(byTitle.length > 0 ? byTitle : byCredits.length > 0 ? byCredits : pool));
  }
  return out;
}

/** A record holding BOTH rows of one course — the Notre Dame block's and the
 * other university's — counts it once (condition 2): the other university's
 * row carries the acceptance, and the block row counts nothing. The imports
 * keep the two as one row; this covers records saved before they did, and a
 * course typed by hand. Returns the block rows so paired, each with its twin —
 * paired exactly as the imports pair them (pairBlockRows: each posting takes
 * the row with its own title, title matches over all the postings first), so
 * the order of the terms or of entry never moves a posting to another topic
 * under the same number (red-team RT-056, 2026-12-10). */
export function pairedBlockRows(courses: readonly CourseEntry[]): Map<CourseEntry, CourseEntry> {
  const blocks = courses.filter((b) => b.origin === 'transfer' && b.fromNdTranscript === true && ndPostingOf(b) !== undefined);
  return pairBlockRows(courses, blocks);
}

/** The row of a course the other university lists more than once (a retake,
 * two sections) that the Notre Dame record's acceptance belongs on: the
 * attempt the Graduate School could have accepted — a letter grade of B or
 * better (§5.2 criterion 4), then an S — and of those the latest. The first
 * row in the record used to take it, so a B- attempt carried the posting, the
 * A retake counted as well, and the totals changed with row order
 * (credit-transfer review 2026-10-28, #22). */
export function preferredTwin(rows: readonly CourseEntry[]): CourseEntry | undefined {
  return [...rows].sort((a, b) => acceptanceRank(a) - acceptanceRank(b) || compareTerm(b.term, a.term))[0];
}
/** preferredTwin's order: a letter grade of B or better, then an S, then the rest. */
export function acceptanceRank(c: CourseEntry): number {
  return c.grade !== 'S' && meetsGradeFloor(c.grade, 'B') ? 0 : c.grade === 'S' ? 1 : 2;
}
