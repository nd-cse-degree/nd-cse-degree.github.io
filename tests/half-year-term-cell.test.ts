// A translated record whose term opens the line of its first course (DGS
// 2026-12-15): "2 Sem/2031   QX310   …", the ordinal's superscript ("nd")
// printed on the line above, a summer session as "Summer/2032", and the rows
// under it printing no term cell of their own. The reader took the term's
// three-letter word for a title and dropped each term's first course, and a
// footnote star on the workload ("60*") pushed the grade and credits into
// the title. Every line here is invented, written fresh in that shape (a
// university that does not exist); only the column headers are generic.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { parseExternalTranscript } from '../src/transcript/external.ts';
import { rowOf } from './helpers/row-of.ts';

const LINES = [
  'NORTHFIELD STATE UNIVERSITY   Page:   1 of 2',
  'ACADEMIC TRANSCRIPT',
  'Term   Code   Description   Mark   Workload   Credit',
  'nd',
  '2 Sem/ 2031   QX310   Harbor Lights Studies   A   180   12',
  'QX320   Granite Patterns   B   180   12',
  'Summer/2032   QX330   Lantern Practice II   A   90   6',
  'st',
  '1 Sem/2032   QX340   Meadow Systems I   A   180   12',
  'QX350   Dissertation Work   P   -----   -----',
  'Further Courses',
  'Term   Code   Description   Mark   Workload   Credit',
  'nd',
  '2nd Sem/2034   QX360   River Methods   A   60*   4',
  'QX370   Orchard Theory I   B   60*   4',
  'st',
  '1 Sem/2035   QX380   Summer Field Methods   A   60   4',
];

describe('a half-year term cell before the code', () => {
  const rows = parseExternalTranscript(LINES).courses.map(rowOf);
  it('reads every course, the first of each term included, with its term', () => {
    assert.deepEqual(rows, [
      'QX 310 | Harbor Lights Studies | 12 | A | fall 2031',
      'QX 320 | Granite Patterns | 12 | B | fall 2031',
      'QX 330 | Lantern Practice II | 6 | A | summer 2032',
      'QX 340 | Meadow Systems I | 12 | A | spring 2032',
      'QX 350 | Dissertation Work | ? | S | spring 2032',
      'QX 360 | River Methods | 4 | A | fall 2034',
      'QX 370 | Orchard Theory I | 4 | B | fall 2034',
      'QX 380 | Summer Field Methods | 4 | A | spring 2035',
    ]);
  });
  it('drops the footnote star from the workload, never reading it into the title', () => {
    assert.ok(!rows.some((r) => r.includes('*')));
  });
});
