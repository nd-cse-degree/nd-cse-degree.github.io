// Several transcripts at one level (DGS 2026-12-08: "Students may submit
// multiple MS and multiple Undergrad transcripts. What's the best way to
// handle this? I don't want those rare cases to bother other vast majority of
// the students who only have one transcript for each level." — then "Yes,
// build it"): a row lists one line per university, a course is in the row it
// was imported into, and an updated copy of a transcript already in a row
// replaces it. The schools are invented.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { CourseEntry } from '../src/engine/types.ts';
import { transcriptsInSlot } from '../src/ui/external-rows.ts';
import { replacedByImport, replaceNoteText } from '../src/ui/external-upload.ts';
import { phdStudent, transferCourse } from './helpers/student.ts';

const A = 'Example State University';
const B = 'Lakeside College';
type Row = 'nd' | 'bachelors' | 'masters' | 'phd';
const into = (transcript: Row): Partial<CourseEntry> => ({ imported: { transcript, on: '2026-12-08', app: 'test' } });
const course = (id: string, institution: string, degreeLevel: CourseEntry['degreeLevel'], extra: Partial<CourseEntry> = {}): CourseEntry =>
  transferCourse(id, undefined, { institution, degreeLevel, ...extra });
const ids = (courses: readonly CourseEntry[]): string[] => courses.map((c) => c.courseId);

describe('a row’s transcripts (DGS 2026-12-08)', () => {
  it('one line per university, in the order they were added; two spellings that fold alike are one', () => {
    const s = phdStudent({
      courses: [
        course('CS 101', A, 'bachelors', into('bachelors')),
        course('MA 201', B, 'bachelors', into('bachelors')),
        course('CS 202', 'EXAMPLE STATE UNIVERSITY', 'bachelors', into('bachelors')),
      ],
    });
    assert.deepEqual(
      transcriptsInSlot(s, 'bachelors').map((t) => [t.university, ids(t.courses)]),
      [[A, ['CS 101', 'CS 202']], [B, ['MA 201']]],
    );
  });
  it('a 4+1 transcript’s undergraduate rows stay in the row it was imported into, not in an Undergraduate row of their own', () => {
    const s = phdStudent({ courses: [course('CS 301', A, 'bachelors', into('masters')), course('CS 501', A, 'masters', into('masters'))] });
    assert.deepEqual(transcriptsInSlot(s, 'masters').map((t) => ids(t.courses)), [['CS 301', 'CS 501']]);
    assert.deepEqual(transcriptsInSlot(s, 'bachelors'), []);
  });
  it('a row typed by hand, or saved before imports were marked, is in the row of its degree level; the Notre Dame transcript’s own rows are in none', () => {
    const s = phdStudent({
      courses: [
        course('CS 110', B, 'bachelors', { typedByStudent: true }),
        course('CS 120', B, 'bachelors'),
        course('CS 130', B, 'bachelors', { fromNdTranscript: true }),
        course('CS 140', B, 'bachelors', into('nd')),
      ],
    });
    assert.deepEqual(transcriptsInSlot(s, 'bachelors').map((t) => ids(t.courses)), [['CS 110', 'CS 120']]);
  });
});

describe('an updated copy of a transcript replaces the earlier import (DGS 2026-12-08)', () => {
  const s = phdStudent({
    courses: [
      course('CS 101', A, 'bachelors', into('bachelors')),
      course('CS 102', A, 'bachelors', { typedByStudent: true }),
      course('MA 201', B, 'bachelors', into('bachelors')),
      course('MA 202', B, 'bachelors'), // saved before imports were marked
      course('CS 301', A, 'bachelors', into('masters')),
      course('CS 501', A, 'masters', into('masters')),
    ],
  });
  it('the same university into the same row: what its import brought there — a 4+1 transcript’s undergraduate rows too — never a row typed by hand', () => {
    assert.deepEqual(ids(replacedByImport(s.courses, 'bachelors', 'example state university')), ['CS 101']);
    assert.deepEqual(ids(replacedByImport(s.courses, 'masters', A)), ['CS 301', 'CS 501']);
    assert.deepEqual(ids(replacedByImport(s.courses, 'bachelors', B)), ['MA 201', 'MA 202']);
  });
  it('another university, or the same one in another row, replaces nothing', () => {
    assert.deepEqual(replacedByImport(s.courses, 'bachelors', 'Another College'), []);
    assert.deepEqual(replacedByImport(s.courses, 'phd', A), []);
    assert.deepEqual(replacedByImport(s.courses, 'bachelors', `${A} West Campus`), [], 'a name inside another is another school here');
    assert.deepEqual(replacedByImport(s.courses, 'bachelors', '  '), []);
  });
  it('the preview says so before Add, with the count and the name the row shows', () => {
    assert.equal(replaceNoteText(s, 'bachelors', A), `Adding replaces the 1 course imported earlier from ${A}; courses you typed in by hand are kept.`);
    assert.equal(replaceNoteText(s, 'masters', A.toUpperCase()), `Adding replaces the 2 courses imported earlier from ${A}.`);
    assert.equal(replaceNoteText(s, 'bachelors', 'Another College'), undefined);
  });
});
