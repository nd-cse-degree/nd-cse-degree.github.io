// Shapes from the DGS's transcript sweep of 2026-12-16, every line invented
// (a university that does not exist, made-up titles and codes); only the
// column headers are generic layout vocabulary the reader must recognize.
//
// 1. A record printing each grade on two scales, a 10-point grade and a
//    4-point grade after the credits ("Credits   10-Point grade   4-Point
//    grade"): a title holding a number ("… 1B", "… 1 (… - …)", "… 2") lost
//    it to the credits, and the credits went into the grade.
// 2. The same record scanned: the engine runs a row's serial number into the
//    table's rule ("1|XQA…", "5[XQA…", "7/XQA…"), so the row went unread or
//    its code took the rule; a rule read as "I" before the subject, an "O"
//    after it, or an "S" for the number's 5 is offered as a code suggestion,
//    never applied, where three rows of the record show the right form.
// 3. A stray small letter before the university's name in capitals (a crest
//    read as "z") is no part of the name.
// 4. PeopleSoft's two-letter season codes on a line of their own ("SP 2031",
//    "FA 2031", "SU 2032") are the term headers.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { universityGradeScale } from '../src/data/external.ts';
import { parseExternalTranscript, subjectSlipSuggestions } from '../src/transcript/external.ts';
import { applyGradeScale, previewRowOf } from '../src/ui/external-upload.ts';
import { buildRules } from './helpers.ts';
import { rowOf } from './helpers/row-of.ts';

const HEADER = 'Nº   Course ID   Course title   Credits   10-Point grade   4-Point grade';

describe('a record printing a 10-point and a 4-point grade', () => {
  const lines = [
    'RIVERBEND NATIONAL UNIVERSITY',
    'ACADEMIC TRANSCRIPT',
    HEADER,
    '1   QRA00003   Harbor Ideas   2.0   7.00   3.00',
    '2   QRA00004   Granite Law   3.0   6.30   2.65',
    '3   QRA00005   Orchard Readiness Check   0.0   Pass   Pass',
    '4   QXM00003   Harbor Methods 1B   3.0   8.60   3.80',
    '5   QXP00001   General Tides 1 (Waves - Currents)   3.0   7.60   3.30',
    '6   QXC10001   Orchard Programming 1   4.0   9.50   4.00',
    '7   QXC10002   Orchard Programming 2   4.0   10.00   4.00',
    '8   QRA00006   River Studies   3.0   8.50   3.75',
  ];
  it('keeps a number in the title, reads the credits and the 10-point grade', () => {
    assert.deepEqual(parseExternalTranscript(lines).courses.map(rowOf), [
      'QRA 00003 | Harbor Ideas | 2 | 7.00 |  ',
      'QRA 00004 | Granite Law | 3 | 6.30 |  ',
      'QRA 00005 | Orchard Readiness Check | 0 | S |  ',
      'QXM 00003 | Harbor Methods 1B | 3 | 8.60 |  ',
      'QXP 00001 | General Tides 1 (Waves - Currents) | 3 | 7.60 |  ',
      'QXC 10001 | Orchard Programming 1 | 4 | 9.50 |  ',
      'QXC 10002 | Orchard Programming 2 | 4 | 10.00 |  ',
      'QRA 00006 | River Studies | 3 | 8.50 |  ',
    ]);
  });
  it('uses only the matched university’s table on the ten-point mark and keeps the printed credits', () => {
    const parsed = parseExternalTranscript(lines);
    const { universities } = buildRules({
      universities: [{ university: 'Riverbend National University', grade_scale: 'A 8.5-10; B 7-8.49; C 5.5-6.99; F below 5.5' }],
    });
    const rows = parsed.courses.map((course) => previewRowOf(course, 'bachelors'));
    applyGradeScale(rows, universityGradeScale(universities, parsed.university, 'undergraduate'));
    assert.deepEqual(rows.map((r) => r.grade), ['B', 'C', 'S', 'A', 'B', 'A', 'A', 'A']);
    const last = rows.at(-1)!;
    assert.deepEqual([last.credits, last.rawGrade, last.grade], [3, '8.50', 'A']);
    applyGradeScale(rows, universityGradeScale(universities, 'Example Hills University', 'undergraduate'));
    assert.deepEqual([last.credits, last.rawGrade, last.grade], [3, '8.50', '']);
    assert.equal(rows[2]!.grade, 'S');
  });
  it('reads a row of another shape as before when the record prints one scale', () => {
    const one = ['RIVERBEND NATIONAL UNIVERSITY', 'ACADEMIC TRANSCRIPT', 'Nº   Course ID   Course title   Credits   Grade', ...lines.slice(3).map((l) => l.replace(/\s{3}\S+$/, ''))];
    const rows = parseExternalTranscript(one).courses.map(rowOf);
    assert.equal(rows.length, 8);
    // The 4-point column is gone: no row's grade is read from the old 10-point cell as a 4-point one.
    assert.ok(!rows.some((r) => /\| 3\.80 \|/.test(r)));
  });
});

describe('the same record scanned', () => {
  const lines = [
    'z RIVERBEND NATIONAL UNIVERSITY',
    'ACADEMIC TRANSCRIPT',
    HEADER,
    '1|QRA00003 | Harbor Ideas   2.0   7.00   3.00',
    '2   IQRA00004 | Granite Law   3.0   6.30   2.65',
    '3 QRA0000S | Orchard Readiness Check   0.0   Pass   Pass',
    '4 | QXM00003 | Harbor Methods 1B   3.0   8.60   3.80',
    '5[QXP00001 | General Tides 1 (Waves - Currents)   3.0   7.60   375',
    '6   QXCO10001 | Orchard Programming 1   4.0   9.50   4.00',
    '7/QXC10002 | Orchard Programming 2   4.0   10.00   4.00',
    '8   QRA00006 | River Studies   3.0   8.50   3.75',
    '9   QXC10003 | River Systems   4.0   8.00   3.50',
    '10   QXC10004 | Lantern Networks   3.0   7.50   3.25',
    '11   QRA00007 | Lantern Arts   2.0   6.00   2.50',
  ];
  const result = parseExternalTranscript(lines, lines.map(() => 60));
  it('reads every row, the serial and the rule apart from the code, each flagged', () => {
    assert.deepEqual(result.courses.map(rowOf), [
      'QRA 00003 | Harbor Ideas | 2 | 7.00 |  ',
      'IQRA 00004 | Granite Law | 3 | 6.30 |  ',
      'QRA 0000S | Orchard Readiness Check | 0 | S |  ',
      'QXM 00003 | Harbor Methods 1B | 3 | 8.60 |  ',
      'QXP 00001 | General Tides 1 (Waves - Currents) | 3 | 7.60 |  ',
      'QXCO 10001 | Orchard Programming 1 | 4 | 9.50 |  ',
      'QXC 10002 | Orchard Programming 2 | 4 | 10.00 |  ',
      'QRA 00006 | River Studies | 3 | 8.50 |  ',
      'QXC 10003 | River Systems | 4 | 8.00 |  ',
      'QXC 10004 | Lantern Networks | 3 | 7.50 |  ',
      'QRA 00007 | Lantern Arts | 2 | 6.00 |  ',
    ]);
    assert.ok(result.courses.every((c) => c.lowConfidence));
  });
  it('offers the code the record shows as a suggestion, never applying it', () => {
    assert.deepEqual(
      result.courses.filter((c) => c.codeSuggestion !== undefined).map((c) => `${c.courseId} → ${c.codeSuggestion}`),
      ['IQRA 00004 → QRA 00004', 'QRA 0000S → QRA 00005', 'QXCO 10001 → QXC 10001'],
    );
  });
  it('reads the university without the stray letter before it', () => {
    assert.equal(result.university, 'RIVERBEND NATIONAL UNIVERSITY');
  });
});

describe('subjectSlipSuggestions', () => {
  const row = (courseId: string) => ({ courseId, title: 'Harbor Ideas' }) as Parameters<typeof subjectSlipSuggestions>[0][number];
  it('needs three rows of the record showing the right form', () => {
    const two = [row('IQRA 00004'), row('QRA 00003'), row('QRA 00006')];
    assert.equal(subjectSlipSuggestions(two).size, 0);
    const three = [...two, row('QRA 00007')];
    assert.deepEqual([...subjectSlipSuggestions(three).values()], ['QRA 00004']);
  });
  it('leaves a row with a suggestion of its own alone', () => {
    const own = { ...row('IQRA 00004'), codeSuggestion: 'IQRA 00001' };
    const rows = [own, row('QRA 00003'), row('QRA 00006'), row('QRA 00007')];
    assert.equal(subjectSlipSuggestions(rows).size, 0);
  });
  it('reads a letter in the number as a digit only where the subject prints digits as long', () => {
    const rows = [row('QRA 0000S'), row('QRA 00003'), row('QRA 00006'), row('QRB 1234')];
    assert.equal(subjectSlipSuggestions(rows).size, 0);
    assert.deepEqual([...subjectSlipSuggestions([...rows, row('QRA 00007')]).values()], ['QRA 00005']);
  });
});

describe('PeopleSoft two-letter term lines', () => {
  const lines = [
    'UNIVERSITY OF NORTHFIELD',
    'Unofficial Transcript',
    'Beginning of Graduate Record',
    'SP 2031',
    'Program:   Master of Science',
    'Course   Description   Attempted   Earned   Grade   Points',
    'QRST   6301   Harbor Analytics   3.000   3.000   A   12.000',
    'QRST   6302   Granite Systems   3.000   3.000   A-   11.001',
    'QRST   6303   Lantern Design   3.000   3.000   B+   9.999',
    'FA 2031',
    'Course   Description   Attempted   Earned   Grade   Points',
    'QRST   6304   Orchard Networks   3.000   3.000   A   12.000',
    'QRST   6305   River Security   3.000   3.000   A   12.000',
    'SU 2032',
    'Course   Description   Attempted   Earned   Grade   Points',
    'QRST   6306   Meadow Ethics   3.000   3.000   A   12.000',
    'SP 2033',
    'Course   Description   Attempted   Earned   Grade   Points',
    'QRST   6307   Harbor Capstone   3.000   3.000   A   12.000',
  ];
  it('dates every row by the season code and year above it', () => {
    assert.deepEqual(parseExternalTranscript(lines).courses.map(rowOf), [
      'QRST 6301 | Harbor Analytics | 3 | A | spring 2031 | graduate',
      'QRST 6302 | Granite Systems | 3 | A- | spring 2031 | graduate',
      'QRST 6303 | Lantern Design | 3 | B+ | spring 2031 | graduate',
      'QRST 6304 | Orchard Networks | 3 | A | fall 2031 | graduate',
      'QRST 6305 | River Security | 3 | A | fall 2031 | graduate',
      'QRST 6306 | Meadow Ethics | 3 | A | summer 2032 | graduate',
      'QRST 6307 | Harbor Capstone | 3 | A | spring 2033 | graduate',
    ]);
  });
  it('reads a course row that starts with such letters as a course, not a term', () => {
    const withRow = [...lines.slice(0, 7), 'SP   2031   Harbor Seminar   3.000   3.000   A   12.000', ...lines.slice(7)];
    const rows = parseExternalTranscript(withRow).courses.map(rowOf);
    assert.equal(rows.length, 8);
    assert.equal(rows[1], 'SP 2031 | Harbor Seminar | 3 | A | spring 2031 | graduate');
    assert.equal(rows[2], 'QRST 6302 | Granite Systems | 3 | A- | spring 2031 | graduate');
  });
});
