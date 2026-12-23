// Setting a course's grade in the course table (DGS 2026-12-22: the page tells a
// student to “set its grade under Coursework”, and the table's grade was plain
// text — the way was to remove the course and enter it again).
import { IMPORTED_FIELDS, type CourseEntry, type Grade } from '../engine/types.ts';

/** Was the row read from a transcript? (`imported` since 2026-10-11, and the older
 * mark of a Notre Dame import.) */
const readFromTranscript = (c: CourseEntry): boolean => c.typedByStudent !== true && (c.imported !== undefined || c.fromNdTranscript === true);

/** Set `c`'s grade. On a row read from a transcript the change is on record: the
 * emails say “then changed by me (grade)” (provenance.ts), since the DGS and the
 * Grad Admin act on what they list, and the grade the transcript gave is kept
 * beside it. Setting that grade back takes both away. A grade already changed in
 * the import preview stays marked: what the reader read is not on the row. */
export function setGrade(c: CourseEntry, grade: Grade): void {
  if (grade === c.grade) return;
  if (readFromTranscript(c)) {
    const changed = new Set(c.changedOnImport ?? []);
    const read = c.gradeRead ?? (changed.has('grade') ? undefined : c.grade);
    if (read === grade) {
      changed.delete('grade');
      delete c.gradeRead;
    } else {
      changed.add('grade');
      if (read !== undefined) c.gradeRead = read;
    }
    const fields = IMPORTED_FIELDS.filter((f) => changed.has(f));
    if (fields.length > 0) c.changedOnImport = fields;
    else delete c.changedOnImport;
  }
  c.grade = grade;
}
