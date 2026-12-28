// Shapes from a phone's photographs of a record (DGS 2026-12-25): its key gives
// a mark for a course taught in another language and one for a course taught at
// a distance, printed before the grade (and read by the engine as a letter of
// its shape); its master's rows print a score after the grade and the row's
// rank in its class on the line under it; a photographed margin set a quote
// mark before a row's code; titles wrap over two or three lines; each term
// closes with a subtotal line; and the file holds the master's record first,
// then the bachelor's. Every line here is invented, written fresh in those
// shapes (a geoscience school that does not exist); only the column headers,
// the term heading's and the totals line's vocabulary the reader must
// recognise are generic.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { parseExternalTranscript } from '../src/transcript/external.ts';
import { rowOf } from './helpers/row-of.ts';

const SCHOOL = 'NORTHFIELD INSTITUTE OF GEOSCIENCE';
const HEADER = 'Course No.   Course Title   Credits   Grade';
const FALL = 'Semester 1, Academic Year 2030 (Sep. 2030 - Jan. 2031)';
const KEY = 'Key: W = withdrawn; # = taught in French; $ = online learning.';
const ocr = (lines: string[]) => parseExternalTranscript(lines, lines.map(() => 85));
const text = (lines: string[]) => parseExternalTranscript(lines);
const find = (r: ReturnType<typeof parseExternalTranscript>, code: string) => {
  const c = r.courses.find((x) => x.courseId === code);
  return c && { row: rowOf(c), flagged: c.lowConfidence === true, read: c.ocrRead };
};

describe('a course mark the key gives before a grade (DGS 2026-12-25)', () => {
  const lines = (key: boolean, ...rows: string[]) => [SCHOOL, HEADER, FALL, ...rows, 'Subtotal of Credits Earned: 5   Cumulative Credits: 5', ...(key ? [KEY] : [])];
  it('is no part of the grade: "#A-" is an A-, "$#B+" a B+ — on a text layer too', () => {
    const r = text(lines(true, 'AST 101000   Rock Mechanics   3   #A-', 'AST 102000   Map Reading   2   $#B+'));
    assert.equal(find(r, 'AST 101000')?.row, 'AST 101000 | Rock Mechanics | 3 | A- | fall 2030');
    assert.equal(find(r, 'AST 102000')?.row, 'AST 102000 | Map Reading | 2 | B+ | fall 2030');
  });
  it('reads a letter-shaped distance-learning marker when the key defines it', () => {
    const record = [
      SCHOOL, 'Official academic transcript', HEADER, FALL,
      'AST 104000   Sediment Mapping   3   SA-',
      'AST 105000   Coastal Landforms   2   S',
    ];
    assert.equal(ocr(record).courses[0]?.grade, undefined);
    const read = ocr([...record, 'Key: S = online education.']);
    assert.equal(read.courses[0]?.grade, 'A-');
    assert.equal(read.courses[1]?.grade, 'S');
  });
  it('without the key, a grade behind a mark is not read as one', () => {
    const r = text(lines(false, 'AST 101000   Rock Mechanics   3   #A-', 'AST 103000   Coastal Forms   2   A'));
    assert.notEqual(find(r, 'AST 101000')?.row.split(' | ')[3], 'A-');
  });
  it('on a scan, the mark read as a letter of its shape — H for "#", S for "$" — is that mark: the grade after it, flagged, the scan’s reading kept', () => {
    const r = ocr(lines(true, 'AST 101000   Rock Mechanics   3   HA-', 'AST 102000   Map Reading   2   SB+', 'AST 103000   Coastal Forms   2   A'));
    assert.deepEqual(find(r, 'AST 101000'), { row: 'AST 101000 | Rock Mechanics | 3 | A- | fall 2030', flagged: true, read: { grade: 'HA-' } });
    assert.deepEqual(find(r, 'AST 102000'), { row: 'AST 102000 | Map Reading | 2 | B+ | fall 2030', flagged: true, read: { grade: 'SB+' } });
  });
  it('…only on a record whose key gives those marks', () => {
    const r = ocr(lines(false, 'AST 101000   Rock Mechanics   3   HA-', 'AST 103000   Coastal Forms   2   A'));
    assert.notEqual(find(r, 'AST 101000')?.row.split(' | ')[3], 'A-');
  });
});

describe('a score after the grade, and the rank under the row (DGS 2026-12-25)', () => {
  const SCORED = 'Course No.   Course Title   Credits   Grade   Score';
  it('a misread grade’s row keeps its credits: the score after the grade is none of its values', () => {
    const r = ocr([SCHOOL, SCORED, FALL, 'AST 501000   Field Colloquium   1   At   51.10', 'AST 512300   Glacier Dynamics   3   HA   58.20', 'AST 523400   Sediment Transport   3   A-   49.95', 'Subtotal of Credits Earned: 7   Cumulative Credits: 7', KEY]);
    assert.deepEqual(find(r, 'AST 501000'), { row: 'AST 501000 | Field Colloquium | 1 | A | fall 2030', flagged: true, read: { grade: 'At' } });
    assert.deepEqual(find(r, 'AST 512300'), { row: 'AST 512300 | Glacier Dynamics | 3 | A | fall 2030', flagged: true, read: { grade: 'HA' } });
    assert.equal(find(r, 'AST 523400')?.row, 'AST 523400 | Sediment Transport | 3 | A- | fall 2030');
  });
  it('a wrapped title’s next line carrying the row’s rank ("12/47") goes on the title without it — under a "Relative Grade" header', () => {
    const lines = (rank: boolean) => [SCHOOL, SCORED, ...(rank ? ['Relative Grade'] : []), FALL, 'AST 512300   Glacier Dynamics   3   A   58.20', 'Ice Flow Modelling   12/47', 'AST 523400   Sediment Transport   3   A-   49.95', '3/40', 'Subtotal of Credits Earned: 6   Cumulative Credits: 6'];
    assert.equal(find(text(lines(true)), 'AST 512300')?.row, 'AST 512300 | Glacier Dynamics Ice Flow Modelling | 3 | A | fall 2030');
    assert.equal(find(text(lines(false)), 'AST 512300')?.row, 'AST 512300 | Glacier Dynamics | 3 | A | fall 2030');
  });
});

describe('a scanned row’s code, and wrapped titles (DGS 2026-12-25)', () => {
  it('a quote mark the engine set before a row’s code is no part of it', () => {
    const r = ocr([SCHOOL, HEADER, FALL, '‘AST 534500   Delta Morphology   2   B+', 'AST 535500   Tidal Flats   3   A', 'Subtotal of Credits Earned: 5   Cumulative Credits: 5']);
    assert.equal(find(r, 'AST 534500')?.row, 'AST 534500 | Delta Morphology | 2 | B+ | fall 2030');
  });
  it('a title wrapped under its row goes on in the line below on a record closing its terms with a subtotal line', () => {
    const r = text([SCHOOL, HEADER, FALL, 'AST 201000   Survey of Ancient   3   A', 'Pottery Kilns', 'AST 202000   Map Reading   2   B', 'AST 203000   Rock Mechanics   2   A-', 'Subtotal of Credits Earned: 7   Cumulative Credits: 7']);
    assert.equal(find(r, 'AST 201000')?.row, 'AST 201000 | Survey of Ancient Pottery Kilns | 3 | A | fall 2030');
    assert.equal(find(r, 'AST 202000')?.row, 'AST 202000 | Map Reading | 2 | B | fall 2030');
  });
  it('a title ending on a joining word goes on past its next line', () => {
    const r = text([SCHOOL, HEADER, FALL, 'AST 202000   Survey of the   3   A', 'Ancient Pottery of the', 'Delta Region', 'AST 203000   Rock Mechanics   2   A-', 'Subtotal of Credits Earned: 5   Cumulative Credits: 5']);
    assert.equal(find(r, 'AST 202000')?.row, 'AST 202000 | Survey of the Ancient Pottery of the Delta Region | 3 | A | fall 2030');
    assert.equal(find(r, 'AST 203000')?.row, 'AST 203000 | Rock Mechanics | 2 | A- | fall 2030');
  });
});

describe('a lost term heading on a scan holding two records, the later degree’s first (DGS 2026-12-25)', () => {
  const term = (sem: 1 | 2, year: number) => (sem === 1 ? `Semester 1, Academic Year ${year} (Sep. ${year} - Jan. ${year + 1})` : `Semester 2, Academic Year ${year} (Feb. ${year + 1} - June ${year + 1})`);
  const totals = (n: number, total: number) => `Subtotal of Credits Earned: ${n}   Cumulative Credits: ${total}`;
  const MASTERS = [term(1, 2034), 'AST 501000   Field Colloquium   1   A', totals(1, 1), term(2, 2034), 'AST 502000   Glacier Dynamics   3   A', totals(3, 4), term(1, 2035), 'AST 503000   Delta Morphology   3   A', totals(3, 7)];
  const BACHELORS = [
    term(1, 2030), 'AST 101000   Rock Mechanics   3   A', totals(3, 3),
    term(2, 2030), 'AST 102000   Map Reading   3   B', totals(3, 6),
    // the heading of the next term lost
    'AST 103000   Soil Profiles   3   A-', 'AST 104000   River Systems   2   B+', totals(5, 11),
    term(2, 2031), 'AST 105000   Coastal Forms   3   A', totals(3, 14),
    term(1, 2032), 'AST 106000   Field Survey   3   A', totals(3, 17),
  ];
  it('the rows after a term’s totals with no heading take no term in the bachelor’s record — two terms fit there — flagged, never the term above', () => {
    for (const lines of [[SCHOOL, HEADER, ...MASTERS, ...BACHELORS], [SCHOOL, HEADER, ...BACHELORS]]) {
      const r = ocr(lines);
      assert.deepEqual(find(r, 'AST 103000'), { row: 'AST 103000 | Soil Profiles | 3 | A- |  ', flagged: true, read: undefined });
      assert.equal(find(r, 'AST 104000')?.row, 'AST 104000 | River Systems | 2 | B+ |  ');
      assert.equal(find(r, 'AST 102000')?.row, 'AST 102000 | Map Reading | 3 | B | spring 2031');
      assert.equal(find(r, 'AST 105000')?.row, 'AST 105000 | Coastal Forms | 3 | A | spring 2032');
    }
  });
  it('the master’s rows keep their terms, and no rule crosses the break between the two records', () => {
    const r = ocr([SCHOOL, HEADER, ...MASTERS, ...BACHELORS]);
    assert.equal(find(r, 'AST 501000')?.row, 'AST 501000 | Field Colloquium | 1 | A | fall 2034');
    assert.equal(find(r, 'AST 503000')?.row, 'AST 503000 | Delta Morphology | 3 | A | fall 2035');
    assert.equal(find(r, 'AST 101000')?.row, 'AST 101000 | Rock Mechanics | 3 | A | fall 2030');
  });
});
