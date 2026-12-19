// A scanned two-column record printing each row's credits with one decimal,
// then its letter grade and the grade's grade point (DGS 2026-12-18). The
// engine read each half's header with its column names run together, so one
// page's rows took the grade point for their credits and the credits and the
// grade into the title; it dropped the decimal point from most cells ("30" for
// 2.0, "40" for 4.0, "27" for 2.7); and it misread grade cells — a sign lost
// ("B" beside B-'s point), a plus read as a letter ("Cv" beside C+'s point), a
// letter run into its point ("C20"). Every line here is invented, written fresh in those
// shapes (a lighthouse-keeping school that does not exist); only the column
// headers and the "SEMESTER :" heading vocabulary the reader must recognise
// are generic.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { ocrRunTogetherHeaderCells, parseExternalTranscript } from '../src/transcript/external.ts';

const PREAMBLE = [
  'SEAWARD COLLEGE OF LIGHTHOUSE KEEPING',
  'Registry of Academic Records — Statement of Courses Completed by the Student',
  'Programme : Coastal Signalling and Lamp Engineering',
];
/** One half's header, its names run together as the engine read them, with
 * the rule glued to the last word. */
const RUN_TOGETHER_HEADER = 'Course No Course Title   Credits Earned Grade Grade Points)   Course No Course Title   Credits Earned Grade Grade Points';
/** The record's key: a band, its letter and its grade point. */
const KEY = ['Outstanding work   A+   4.0', 'Excellent work   A   4.0', 'Very good work   A-   3.7', 'Good work   B+   3.3', 'Fair work   B-   2.7', 'Fairly fair work   C+   2.3', 'Poor work   D   1.0'];
/** Rows that read whole: credits with one decimal before a plain letter and
 * its point — the record's evidence of its credits' format and of its scale. */
const WHOLE = [
  'LHK101   BEACON OPTICS   2.0   B+   33',
  'LHK102   FOG SIGNAL PRACTICE   2.0   A   40',
  'LHK103   TIDE TABLE READING   2.0   B+   3.3',
];
const ocr = (lines: string[]) => parseExternalTranscript(lines, lines.map(() => 70));
const text = (lines: string[]) => parseExternalTranscript(lines);
const row = (r: ReturnType<typeof ocr>, code: string) => {
  const c = r.courses.find((x) => x.courseId === code);
  return c && { title: c.title, credits: c.credits, grade: c.grade, rawGrade: c.rawGrade, read: c.ocrRead, flagged: c.lowConfidence === true };
};

describe('ocrRunTogetherHeaderCells — column names a scan ran together', () => {
  it('cuts a cell into the names it holds, a misread name repaired', () => {
    assert.deepEqual(ocrRunTogetherHeaderCells('Course No Course Title'), ['Course No', 'Course Title']);
    assert.deepEqual(ocrRunTogetherHeaderCells('Credits Earned Grade Grade Points)'), ['Credits Earned', 'Grade', 'Grade Points']);
    assert.deepEqual(ocrRunTogetherHeaderCells('Course Code Course Title Credits Grade'), ['Course Code', 'Course Title', 'Credits', 'Grade']);
    assert.deepEqual(ocrRunTogetherHeaderCells('Subject Code Subject Name Credit Hours Gradc'), ['Subject Code', 'Subject Name', 'Credit Hours', 'grade']);
  });
  it('leaves a cell a pattern names whole, a qualified cell, and a cell that is no run of names', () => {
    assert.deepEqual(ocrRunTogetherHeaderCells('Grade Points'), ['Grade Points']);
    assert.deepEqual(ocrRunTogetherHeaderCells('Credits Earned'), ['Credits Earned']);
    assert.deepEqual(ocrRunTogetherHeaderCells('Grade (Letter) Grade Points'), ['Grade (Letter) Grade Points']);
    assert.deepEqual(ocrRunTogetherHeaderCells('Lamp Wick Trimming Course'), ['Lamp Wick Trimming Course']);
    assert.deepEqual(ocrRunTogetherHeaderCells('Grade Grade'), ['Grade Grade']);
  });
});

describe('a two-column scan whose header names ran together', () => {
  const lines = [...PREAMBLE, RUN_TOGETHER_HEADER, 'SEMESTER :   SPRING   , 2031', ...WHOLE, 'LHK201   LAMP ROOM SAFETY   2.0   A   40', 'LHK202   SIGNAL FLAG CODES   2.0   A   4.0'];
  it('reads the credits and the grade under their own names, the grade point left out', () => {
    const r = ocr(lines);
    assert.deepEqual(row(r, 'LHK 201'), { title: 'LAMP ROOM SAFETY', credits: 2, grade: 'A', rawGrade: undefined, read: undefined, flagged: true });
    assert.equal(row(r, 'LHK 202')?.credits, 2);
    assert.equal(row(r, 'LHK 202')?.grade, 'A');
  });
});

describe('a credits cell whose decimal point the scan lost, on a record printing one decimal', () => {
  const lines = [...PREAMBLE, 'SEMESTER :   SUMMER   , 2031', ...WHOLE, 'LHK104   KEEPERS LOG WRITING   20   B+   33', 'LHK105   LENS GRINDING PROJECT   40   B   30', 'LHK106   STORM WATCH DUTY   20   A   xq'];
  it('is the value with its point, the scan\'s reading shown and the row flagged', () => {
    const r = ocr(lines);
    assert.deepEqual(row(r, 'LHK 104'), { title: 'KEEPERS LOG WRITING', credits: 2, grade: 'B+', rawGrade: undefined, read: { credits: '20' }, flagged: true });
    assert.equal(row(r, 'LHK 105')?.credits, 4);
    assert.deepEqual(row(r, 'LHK 105')?.read, { credits: '40' });
    // No grade point after the grade: the place of the cell decides alone.
    assert.equal(row(r, 'LHK 106')?.credits, 2);
    assert.deepEqual(row(r, 'LHK 106')?.read, { credits: '20' });
  });
  it('is left as read on a record printing its credits whole, and on a text layer', () => {
    const whole = [...PREAMBLE, 'SEMESTER :   SUMMER   , 2031', 'LHK111   BEACON OPTICS   20   B+   33', 'LHK112   FOG SIGNAL PRACTICE   20   A   40', 'LHK113   TIDE TABLE READING   15   B+   33', 'LHK114   KEEPERS LOG WRITING   20   A   40'];
    assert.equal(row(ocr(whole), 'LHK 111')?.credits, 20);
    assert.equal(row(ocr(whole), 'LHK 113')?.credits, 15);
    assert.equal(row(text(lines), 'LHK 104')?.credits, 20);
  });
});

describe('a grade cell checked against its grade point on the record\'s own scale', () => {
  const lines = [
    ...PREAMBLE,
    'SEMESTER :   FALL   , 2031',
    ...WHOLE,
    'LHK301   COASTAL CHARTS   20   B   27',
    'LHK302   ROCK LIGHT MAINTENANCE   20   Cv   23,',
    'LHK303   CLOCKWORK LAMPS   20   Cv   20',
    'LHK304   HARBOUR PILOTAGE   2.0   C20',
    'LHK305   RESCUE BOAT DRILL   20   :A   40',
    'LHK306   SEABIRD SURVEY   20   Dv   23',
    'LHK307   LANTERN GLASS WORK   20   A-   33',
    ...KEY,
  ];
  it('keeps a letter that agrees with its point', () => {
    const r = ocr(lines);
    assert.equal(row(r, 'LHK 101')?.grade, 'B+');
    assert.equal(row(r, 'LHK 102')?.grade, 'A');
  });
  it('gives no grade for a letter its point contradicts, both readings shown', () => {
    // B has no point on the scale, but 2.7 is B-'s.
    assert.deepEqual(row(ocr(lines), 'LHK 301'), { title: 'COASTAL CHARTS', credits: 2, grade: undefined, rawGrade: undefined, read: { credits: '20', grade: 'B 27' }, flagged: true });
    // A- is 3.7 on the scale.
    assert.deepEqual(row(ocr(lines), 'LHK 307')?.read, { credits: '20', grade: 'A- 33' });
    assert.equal(row(ocr(lines), 'LHK 307')?.grade, undefined);
  });
  it('takes the letter a misread cell begins with when its point names that letter alone', () => {
    const r = ocr(lines);
    assert.deepEqual(row(r, 'LHK 302'), { title: 'ROCK LIGHT MAINTENANCE', credits: 2, grade: 'C+', rawGrade: undefined, read: { credits: '20', grade: 'Cv' }, flagged: true });
    // A+ and A both hold 4.0, and both are the app's A.
    assert.equal(row(r, 'LHK 305')?.grade, 'A');
    assert.deepEqual(row(r, 'LHK 305')?.read, { credits: '20', grade: ':A' });
  });
  it('gives no grade when the point names no letter of the scale, or one the cell does not begin with', () => {
    const r = ocr(lines);
    // No row and no key line gives C its point.
    assert.equal(row(r, 'LHK 303')?.grade, undefined);
    assert.equal(row(r, 'LHK 303')?.rawGrade, undefined);
    assert.deepEqual(row(r, 'LHK 303')?.read, { credits: '20', grade: 'Cv 20' });
    // 2.3 is C+, but the cell begins with D.
    assert.equal(row(r, 'LHK 306')?.grade, undefined);
    assert.deepEqual(row(r, 'LHK 306')?.read, { credits: '20', grade: 'Dv 23' });
  });
  it('reads a letter run into its point', () => {
    assert.deepEqual(row(ocr(lines), 'LHK 304'), { title: 'HARBOUR PILOTAGE', credits: 2, grade: 'C', rawGrade: undefined, read: { grade: 'C20' }, flagged: true });
  });
  it('checks nothing on a text layer, nor on a scan whose points do not fall as its letters do', () => {
    assert.equal(row(text(lines), 'LHK 301')?.grade, 'B');
    const upsideDown = lines.map((l) => l.replace('Poor work   D   1.0', 'Poor work   D   3.9'));
    assert.equal(row(ocr(upsideDown), 'LHK 301')?.grade, 'B');
  });
});
