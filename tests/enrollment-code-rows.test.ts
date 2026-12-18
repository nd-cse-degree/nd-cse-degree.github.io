// A quarter-system record whose rows print the course's enrollment code after
// the grade, then attempted, completed and GPA units and the grade points
// (DGS 2026-12-17). A long title wraps around the values: the code and the
// title's start on one line, the values alone on the next, the title's end
// after them. The reader took the enrollment code for the course number and
// the title's end for the title, kept the hyphen between code and title, read
// the attempted units of a pass that completed none, and read no term totals.
// Every line here is invented, written fresh in that shape (a university that
// does not exist); only the column headers and totals labels are generic.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { parseExternalTranscript } from '../src/transcript/external.ts';
import { rowOf } from './helpers/row-of.ts';

const LINES = [
  'Westbrook Coastal University   01/02/2033 9:00:00 AM',
  'Unofficial Transcript',
  'PAT SAMPLE',
  'Fall 2031',
  'Att Comp GPA   Additional',
  'Course   Grade EnrlCd   Points',
  'Unit   Unit Unit   Info',
  'ABC 210A -SIGNAL THEORY',
  'A   11111   3.0   3.0   3.0 12.00',
  'METHODS',
  'ABC 233 -GRAPH MINING   A-   22222   3.0   3.0   3.0 11.10',
  'ABC 588ZZ-SYSTEMS ENGR B+   33333   3.0   3.0   3.0 9.90',
  'LANG 7 -GROUP',
  'P   44444   1.0   0.0   0.0   0.00',
  'TUTORING',
  'Quarter Total (Grad)   GPA 3.67   10.0   9.0 9.0 33.00',
  'Cumulative Total (Grad) GPA 3.67   10.0   9.0 9.0 33.00',
  'Winter 2032',
  'Att Comp GPA   Additional',
  'Course   Grade EnrlCd   Points',
  'Unit   Unit Unit   Info',
  'ABC 290 -OCEAN ACOUSTIC   B+   55555   3.0   3.0   3.0 9.90',
  'ABC 212 -WAVE ' + "' S" + ' METHOD   A   66666   3.0   3.0   3.0 12.00',
  'Quarter Total (Grad)   GPA 3.65   6.0   6.0 6.0 21.90',
  'Cumulative Total (Grad) GPA 3.66   16.0   15.0 15.0 54.90',
];

describe('a record printing each row\'s enrollment code after its grade', () => {
  const r = parseExternalTranscript(LINES);

  it('reads every row with its own code, whole title, completed units and grade', () => {
    assert.deepEqual(r.courses.map(rowOf), [
      'ABC 210A | SIGNAL THEORY METHODS | 3 | A | fall 2031',
      'ABC 233 | GRAPH MINING | 3 | A- | fall 2031',
      'ABC 588ZZ | SYSTEMS ENGR | 3 | B+ | fall 2031',
      'LANG 7 | GROUP TUTORING | 0 | S | fall 2031',
      'ABC 290 | OCEAN ACOUSTIC | 3 | B+ | spring 2032',
      "ABC 212 | WAVE'S METHOD | 3 | A | spring 2032",
    ]);
  });

  it('reads each "Quarter Total" line as the term\'s printed totals', () => {
    assert.deepEqual(
      (r.printedTotals ?? []).map((t) => [t.scope, `${t.term?.season} ${t.term?.year}`, t.earned, t.gpaHours, t.gpa]),
      [['term', 'fall 2031', 9, 9, 3.67], ['term', 'spring 2032', 6, 6, 3.65]],
    );
  });

  it('knows the record counts quarter units', () => {
    assert.equal(r.quarterSystem, true);
  });

  it('leaves a record without the enrollment-code header alone', () => {
    const plain = parseExternalTranscript(LINES.filter((l) => !/EnrlCd/.test(l)));
    assert.notDeepEqual(plain.courses.map(rowOf)[0], 'ABC 210A | SIGNAL THEORY METHODS | 3 | A | fall 2031');
  });
});
