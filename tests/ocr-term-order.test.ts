// A scanned record whose semester headings run oldest first, each term closed
// by its printed totals (DGS 2026-12-18). The engine read one heading's year
// wrong — a year before the heading above it — and garbled two headings
// past reading, so their rows took the term above. Every line here is
// invented, written fresh in those shapes (an orchard school that does not
// exist); only the "SEMESTER :" heading vocabulary, the column header and the
// totals labels the reader must recognise are generic.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { parseExternalTranscript } from '../src/transcript/external.ts';

const PREAMBLE = ['NORTHWIND ACADEMY OF ORCHARD SCIENCE', 'Office of Student Records — Statement of Courses', 'Programme : Fruit Tree Husbandry'];
const HEADER = 'Course No   Course Title   Credits Earned   Grade   Grade Points';
const heading = (season: string, year: number | string) => `SEMESTER :   ${season}   , ${year}`;
const TOTALS = ['SEMESTER   Credits Attempted   7.5   Credits Earned   7.5   GPA   3.25', 'CUMULATIVE   Credits Attempted   22.5   Credits Earned   22.5   CGPA   3.15'];
/** A heading the engine could not read. */
const GARBLED = 'Il oe rra QU MMNER   XX';
let n = 100;
const rows = (count = 2) => Array.from({ length: count }, () => `ORC${++n}   GRAFTING PRACTICE   2.5   A   4.0`);
const block = (head: string, count = 2) => [head, ...rows(count), ...TOTALS];

const ocr = (lines: string[]) => parseExternalTranscript(lines, lines.map(() => 90));
const text = (lines: string[]) => parseExternalTranscript(lines);
const terms = (r: ReturnType<typeof ocr>) => r.courses.map((c) => `${c.courseId} ${c.season ?? '-'} ${c.year ?? '-'}${c.lowConfidence ? ' ⚠' : ''}`);

describe('a scan whose heading reads a year before the heading above it', () => {
  n = 100;
  const lines = [
    ...PREAMBLE, HEADER,
    ...block(heading('SPRING', 2031)), ...block(heading('SUMMER', 2031)), ...block(heading('FALL', 2031)),
    ...block(heading('SPRING', 2032)),
    ...block(heading('SUMMER', 2031)), // printed 2032
    ...block(heading('FALL', 2032)), ...block(heading('SPRING', 2033)),
    // The key: a term named in its prose and a GPA figure in a sentence are no term.
    'Plus and minus letters were first used in the Fall 2030 term',
    'Probation follows a term CGPA under 1.80',
  ];
  it('takes the one term between its neighbours that has the season it reads, flagged', () => {
    const t = terms(ocr(lines));
    assert.deepEqual(t.slice(8, 10), ['ORC 109 summer 2032 ⚠', 'ORC 110 summer 2032 ⚠']);
    assert.deepEqual(t.slice(6, 8), ['ORC 107 spring 2032', 'ORC 108 spring 2032']);
    assert.deepEqual(t.slice(10, 12), ['ORC 111 fall 2032', 'ORC 112 fall 2032']);
  });
  it('reads a PDF with a text layer as printed', () => {
    const t = terms(text(lines));
    assert.deepEqual(t.slice(8, 10), ['ORC 109 summer 2031', 'ORC 110 summer 2031']);
  });
});

describe('a scan whose heading the engine could not read', () => {
  n = 200;
  const lines = [
    ...PREAMBLE, HEADER,
    ...block(heading('SPRING', 2031)), ...block(heading('SUMMER', 2031)), ...block(heading('FALL', 2031)),
    ...block(heading('SPRING', 2032)),
    ...block(GARBLED, 3), // printed Summer 2032
    ...block(heading('FALL', 2032)),
  ];
  it('gives the rows after a term’s totals the one term between the headings around them, flagged', () => {
    const t = terms(ocr(lines));
    assert.deepEqual(t.slice(8, 11), ['ORC 209 summer 2032 ⚠', 'ORC 210 summer 2032 ⚠', 'ORC 211 summer 2032 ⚠']);
    assert.deepEqual(t.slice(6, 8), ['ORC 207 spring 2032', 'ORC 208 spring 2032']);
    assert.deepEqual(t.slice(11), ['ORC 212 fall 2032', 'ORC 213 fall 2032']);
  });
  it('reads a PDF with a text layer as printed', () => {
    const t = terms(text(lines));
    assert.deepEqual(t.slice(8, 11), ['ORC 209 spring 2032', 'ORC 210 spring 2032', 'ORC 211 spring 2032']);
  });
});

describe('a heading the order contradicts but does not settle', () => {
  it('leaves rows under a lost heading with no term when two terms fit between its neighbours', () => {
    n = 300;
    const lines = [
      ...PREAMBLE, HEADER,
      ...block(heading('FALL', 2030)), ...block(heading('SPRING', 2031)), ...block(heading('SUMMER', 2031)),
      ...block(GARBLED), // Fall 2031 or Spring 2032: both fit
      ...block(heading('SUMMER', 2032)),
    ];
    const t = terms(ocr(lines));
    assert.deepEqual(t.slice(6, 8), ['ORC 307 - - ⚠', 'ORC 308 - - ⚠']);
    assert.deepEqual(t.slice(8), ['ORC 309 summer 2032', 'ORC 310 summer 2032']);
  });
  it('leaves rows with no term when the season a heading reads is not the one term that fits', () => {
    n = 400;
    const lines = [
      ...PREAMBLE, HEADER,
      ...block(heading('SPRING', 2031)), ...block(heading('SUMMER', 2031)), ...block(heading('FALL', 2031)),
      ...block(heading('SPRING', 2032)),
      ...block(heading('FALL', 2030)), // only Summer 2032 fits
      ...block(heading('FALL', 2032)),
    ];
    const t = terms(ocr(lines));
    assert.deepEqual(t.slice(8, 10), ['ORC 409 - - ⚠', 'ORC 410 - - ⚠']);
  });
});

describe('records the order check leaves as read', () => {
  it('a record listing its terms newest first', () => {
    n = 500;
    const lines = [
      ...PREAMBLE, HEADER,
      ...block(heading('FALL', 2032)), ...block(heading('SUMMER', 2032)), ...block(heading('SPRING', 2032)),
      ...block(GARBLED), ...block(heading('SPRING', 2031)),
    ];
    const t = terms(ocr(lines));
    assert.deepEqual(t.slice(6, 8), ['ORC 507 spring 2032', 'ORC 508 spring 2032']);
    assert.ok(t.every((x) => !x.endsWith('⚠')));
  });
  it('a record printing no term totals', () => {
    n = 600;
    const lines = [
      ...PREAMBLE, HEADER,
      heading('SPRING', 2031), ...rows(), heading('SUMMER', 2031), ...rows(), heading('FALL', 2031), ...rows(),
      GARBLED, ...rows(), heading('SUMMER', 2032), ...rows(),
    ];
    const t = terms(ocr(lines));
    assert.deepEqual(t.slice(6, 8), ['ORC 607 fall 2031', 'ORC 608 fall 2031']);
    assert.ok(t.every((x) => !x.endsWith('⚠')));
  });
  it('a lost heading after the last heading read, with nothing after it to bound it', () => {
    n = 700;
    const lines = [...PREAMBLE, HEADER, ...block(heading('SPRING', 2031)), ...block(heading('SUMMER', 2031)), ...block(heading('FALL', 2031)), ...block(GARBLED)];
    const t = terms(ocr(lines));
    assert.deepEqual(t.slice(6), ['ORC 707 fall 2031', 'ORC 708 fall 2031']);
  });
});
