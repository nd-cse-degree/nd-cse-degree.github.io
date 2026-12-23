// The Grade cell of a transfer course in the messages that ask the DGS (and
// the Grad Admin) to act on it — the review request's details and the
// credit transfer request's table (red-team RT-314, 2026-12-10).
//
// A letter the student chose against the transcript's printed mark keeps the
// mark (DECISIONS 2026-10-03, P1-transfer-eligibility-7) so the DGS can check
// it against the B that §5.2 requires; the course line on the page says so
// ("B is your own reading of the transcript’s mark “72” — the DGS’s table …
// reads it as B-"). The requests printed the letter alone. Now the cell says
// what the line says; the letter that counts stays the stored one (DECISIONS
// 2026-12-05: a stored letter is never re-read through the table).
import type { ClassifiedCourse } from '../engine/allocate.ts';
import type { CourseEntry } from '../engine/types.ts';

export function requestGradeCell(c: Pick<ClassifiedCourse, 'entry' | 'scaleGrade'>): string {
  const { grade, transcriptMark: mark, origin } = c.entry;
  if (origin !== 'transfer' || mark === undefined) return grade;
  // No grade table for the university: the letter is the student's reading.
  if (c.scaleGrade === undefined) return `${grade} (my reading of the mark “${mark}”)`;
  // The table reads the mark as the stored letter: nothing to check.
  if (c.scaleGrade === grade) return grade;
  return `${grade} (my reading of the mark “${mark}”; the grade table reads it as ${c.scaleGrade})`;
}

/** `cell`, and that the student changed the grade after the import, with what the
 * transcript reads (course-grade.ts) — for the review request, which has no column for a
 * course's source as the credit transfer request has (review 2026-12-22). */
export function changedGrade(c: Pick<CourseEntry, 'grade' | 'gradeRead' | 'changedOnImport'>, cell: string): string {
  if (cell !== c.grade || c.changedOnImport?.includes('grade') !== true) return cell;
  const read = c.gradeRead === 'IP' ? 'In progress' : c.gradeRead;
  return `${cell} (changed by me${read !== undefined ? `; the transcript reads ${read}` : ''})`;
}
