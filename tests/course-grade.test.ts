// Setting a course's grade in the course table (DGS 2026-12-22). The DGS and the Grad
// Admin act on what the emails list, so a grade that is no longer the transcript's
// says so there — until it is set back.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { CourseEntry } from '../src/engine/types.ts';
import { setGrade } from '../src/ui/course-grade.ts';
import { sourceOf } from '../src/ui/provenance.ts';
import { validateStudent } from '../src/ui/state.ts';
import { ndCourse, phdStudent } from './helpers/student.ts';

const imported = (extra: Partial<CourseEntry> = {}): CourseEntry => ({ ...ndCourse('CSE 60111', { grade: 'IP' }), fromNdTranscript: true, imported: { transcript: 'nd', on: '2026-12-20', app: 'abc1234' }, ...extra });

describe('a grade set in the course table', () => {
  it('on an imported row is marked as the student’s, and the mark goes when it is set back', () => {
    const c = imported();
    setGrade(c, 'A-');
    assert.equal(c.grade, 'A-');
    assert.equal(c.gradeRead, 'IP');
    assert.deepEqual(sourceOf(c), { kind: 'changed', text: 'imported from my Notre Dame transcript, then changed by me (grade)' });
    setGrade(c, 'B+');
    assert.equal(c.gradeRead, 'IP', 'the transcript’s grade, not the student’s last one');
    setGrade(c, 'IP');
    assert.deepEqual(c, imported(), 'nothing is left of the change');
  });
  it('keeps what was changed in the import preview', () => {
    const c = imported({ changedOnImport: ['title'] });
    setGrade(c, 'B');
    assert.deepEqual(c.changedOnImport, ['title', 'grade'], 'in the order the emails list the fields');
    setGrade(c, 'IP');
    assert.deepEqual(c.changedOnImport, ['title']);
    // A grade the student already changed in the preview: what the reader read is not
    // known here, so the mark stays whatever is chosen, and no transcript grade is shown.
    const p = imported({ grade: 'B', changedOnImport: ['grade'] });
    setGrade(p, 'A');
    assert.deepEqual([p.changedOnImport, p.gradeRead], [['grade'], undefined]);
  });
  it('on a row typed by the student, or saved before sources were recorded, is just the grade', () => {
    for (const extra of [{ typedByStudent: true as const }, {}]) {
      const c: CourseEntry = { ...ndCourse('CSE 60111', { grade: 'IP' }), ...extra };
      setGrade(c, 'A');
      assert.deepEqual(c, { ...ndCourse('CSE 60111', { grade: 'A' }), ...extra });
    }
  });
  it('comes back with a saved file; a malformed transcript grade does not', () => {
    const c = imported();
    setGrade(c, 'A');
    const load = (entry: unknown): CourseEntry => validateStudent(JSON.parse(JSON.stringify({ savedAt: '2026-12-22T00:00:00Z', student: phdStudent({ courses: [entry as CourseEntry] }) }))).courses[0]!;
    assert.deepEqual([load(c).grade, load(c).gradeRead, load(c).changedOnImport], ['A', 'IP', ['grade']]);
    assert.equal(load({ ...c, gradeRead: 'excellent' }).gradeRead, undefined);
    assert.equal(load({ ...c, gradeRead: 'A' }).gradeRead, undefined, 'the same grade is no change');
  });
});
