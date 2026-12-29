// The courses a student left out of the record although an imported transcript
// lists them (DGS 2026-12-29: "Mark them"). Typed and changed rows have said so
// in the emails since 2026-10-11 (provenance.ts), but a row taken off the list,
// or unticked before the import added it, left no trace: a course with a low
// grade could go unseen. The record now keeps what the transcript says of it,
// and the emails and Print list it (provenance.ts leftOutLines).
//
// Only the student's own act is kept: ✕ on an imported row (app.ts), and a row
// unticked in an import preview (nd-upload.ts, external-upload.ts). Not what the
// page leaves out by itself — a course already entered, an undergraduate course
// that cannot matter — nor a row typed by hand, nor one whose source was never
// recorded. The note goes with its transcript: Remove, and importing the same
// transcript again, start afresh. In simulation mode nothing is noted, since a
// row removed there is a plan.
//
// No proof, like every mark on the record: it is the student's own file, in
// their own browser. A request is checked against the attached transcripts.
import { courseIdKey, courseName, normalizeCourseTitle, normalizeUniversity } from '../data/names.ts';
import { compareTerm, termLabel } from '../engine/term.ts';
import { ndPostingOf } from '../engine/nd-posting.ts';
import type { CourseEntry, LeftOutCourse, Student } from '../engine/types.ts';

/** What is noted when a row is taken off the list: the transcript's own grade
 * where the student had set another, and which other parts are theirs. Undefined
 * for a row no transcript brought. */
export function leftOutOf(c: CourseEntry): LeftOutCourse | undefined {
  if (c.typedByStudent === true) return undefined;
  const transcript = c.fromNdTranscript === true ? 'nd' : c.imported?.transcript;
  if (transcript === undefined) return undefined;
  const changed = (c.changedOnImport ?? []).filter((f) => f !== 'level' && !(f === 'grade' && c.gradeRead !== undefined));
  // Transfer credit the Notre Dame record shows as accepted prints hours only.
  const graded = !(c.fromNdTranscript === true && ndPostingOf(c) !== undefined);
  return {
    transcript,
    ...(transcript !== 'nd' && c.institution ? { institution: c.institution } : {}),
    courseId: c.courseId,
    ...(c.title ? { title: c.title } : {}),
    credits: c.credits,
    term: { ...c.term },
    ...(graded ? { grade: c.gradeRead ?? c.grade } : {}),
    ...(changed.length > 0 ? { changed } : {}),
  };
}

const keep = (s: Student, rows: LeftOutCourse[]): void => void (s.leftOut = rows.length > 0 ? rows : undefined);

export function addLeftOut(s: Student, rows: readonly LeftOutCourse[]): void {
  if (rows.length > 0) keep(s, [...(s.leftOut ?? []), ...rows]);
}

/** The row is back on the list (Undo): its note goes, once. */
export function dropLeftOut(s: Student, row: LeftOutCourse): void {
  const rows = s.leftOut ?? [];
  const at = rows.findIndex((r) => JSON.stringify(r) === JSON.stringify(row));
  if (at >= 0) keep(s, rows.filter((_, i) => i !== at));
}

/** Takes one transcript's notes off the record — it is being removed, or read
 * again — and gives them back, for the Undo. Another university's transcript in
 * the same row keeps its own. */
export function forgetLeftOut(s: Student, transcript: LeftOutCourse['transcript'], university = ''): LeftOutCourse[] {
  const its = (r: LeftOutCourse): boolean => r.transcript === transcript && (transcript === 'nd' || normalizeUniversity(r.institution ?? '') === normalizeUniversity(university));
  const rows = s.leftOut ?? [];
  const taken = rows.filter(its);
  if (taken.length > 0) keep(s, rows.filter((r) => !its(r)));
  return taken;
}

/** The notes that still say something: a course that is on the list after all,
 * with the same semester, credits and grade — typed in again, or brought by
 * another transcript — is not left out. One typed in with another grade is: the
 * two are then read side by side. */
export function leftOutCourses(student: Student): LeftOutCourse[] {
  const same = (r: LeftOutCourse, c: CourseEntry): boolean =>
    courseIdKey(r.courseId) === courseIdKey(c.courseId) &&
    (courseIdKey(r.courseId) !== '' || normalizeCourseTitle(r.title) === normalizeCourseTitle(c.title)) &&
    r.term !== undefined &&
    compareTerm(r.term, c.term) === 0 &&
    r.credits === c.credits &&
    r.grade === (c.gradeRead ?? c.grade);
  return (student.leftOut ?? []).filter((r) => !student.courses.some((c) => same(r, c)));
}

/** What a message on the page adds when it notes `n` courses (W-CL1246). */
export const leftOutSaid = (n: number): string => (n === 0 ? '' : ` You left out ${n === 1 ? '1 course' : `${n} courses`}; your request emails will say so.`);

/** The page's own line about them, under the course list (W-CL1247). */
export function leftOutNote(student: Student): string | undefined {
  const rows = leftOutCourses(student);
  if (rows.length === 0) return undefined;
  const list = rows.map((r) => `${courseName(r)}${r.term ? ` (${termLabel(r.term)})` : ''}`).join(', ');
  return `Left out by you: ${list}. Your request emails say so. To put ${rows.length === 1 ? 'it' : 'one'} back, import its transcript again.`;
}
