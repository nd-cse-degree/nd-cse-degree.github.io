// A Banner record’s wrapped titles, its credit-by-examination block and its
// key’s grade prefixes (DGS 2026-12-04, from a UNC Charlotte transcript: wrapped
// topics titles read only their first line, a title cut at a comma dropped its
// row, the credit-by-examination term closed the transfer block, and a grade
// behind the key’s prefix was not read). Every line below is invented in that
// layout — no line of a real transcript is here (FERPA; tests/README.md).
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { parseExternalTranscript } from '../src/transcript/external.ts';
import { checkTotals } from '../src/transcript/totals-check.ts';

/** String.prototype.isWellFormed (ES2024; the project's lib is ES2022). */
const isWellFormed = (s: string): boolean => (s as unknown as { isWellFormed(): boolean }).isWellFormed();

const HEADER = 'SUBJ   NO.   C   COURSE TITLE   CRED GRD   PTS R';
const RULE = '_________________________________________________________________';
// An invented key in the shape such keys take: a letter, a star, what it means.
const KEY = [
  'Course Indicators:',
  'G*   Hours counted, points not counted',
  'R*   Hours and points excluded',
  'Replaced Grades:',
  'Q*   Grade replaced by a later attempt',
  'Other Marks:',
  'T*   Credit from another school (transfer)',
  '*Not in the GPA.',
];
const RECORD = [
  'Example State University ID: 000000000   Date of Birth: 01-JAN',
  'Record of: SAMPLE STUDENT',
  'Degrees Awarded Bachelor of Arts 10-MAY-2024',
  HEADER,
  RULE,
  'TRANSFER CREDIT ACCEPTED BY THE INSTITUTION:',
  'F18 - F19   Example Comm Clg',
  'HIST 1101   World History I   3.00 TA',
  'Ehrs:   3.00 GPA-Hrs:   0.00 QPts:   0.00 GPA:   0.00',
  'Summer 2020   AP - Advanced Placement Credit',
  'MATH 1100   Finite Mathematics   3.00 TP',
  'PSYC 1101   Intro to Psychology   3.00 TP',
  'Ehrs:   6.00 GPA-Hrs:   0.00 QPts:   0.00 GPA:   0.00',
  'INSTITUTION CREDIT:',
  'Fall 2020',
  'History',
  'HIST 3410   M   Topics in History:   3.00 A   12.00',
  'Maritime Trade in the Early',
  'Modern Atlantic',
  'CHEM 1251   M   General Chemistry I   4.00 QF   0.00',
  'PHIL 2150   M   Topics in Ethics,   3.00 B   9.00',
  'Technology, and Society:',
  'Privacy and Power',
  'GEOG 2100   M   Maps and Society   3.00 A   12.00',
  'Ehrs:   9.00 GPA-Hrs: 13.00   QPts:   33.00 GPA:   2.54',
  'Good Standing',
  'Spring 2021',
  'History',
  'CHEM 1251   M   General Chemistry I   4.00 B   12.00',
  'PHIL 4150   M   Topics in Ethics,   3.00 A   12.00',
  '********************* CONTINUED ON PAGE   2   ********************',
  'Example Registrar',
  'Example State University ID: 000000000   Date of Birth: 01-JAN   Date Issued: 01-DEC-2026',
  'Record of: SAMPLE STUDENT   Course Level:',
  'Undergraduate',
  'Page: 2',
  HEADER,
  RULE,
  'Institution Information continued:',
  'Technology, and Society:',
  'Data and Consent',
  'R',
  'Ehrs:   7.00 GPA-Hrs: 7.00   QPts:   24.00 GPA:   3.43',
  'Good Standing',
  '********************** TRANSCRIPT TOTALS ***********************',
  ...KEY,
];

describe('a Banner record’s wrapped titles (DGS 2026-12-04)', () => {
  const r = parseExternalTranscript(RECORD);
  const titles = Object.fromEntries(r.courses.map((c) => [`${c.courseId} ${c.season} ${c.year}`, c.title]));
  it('a title goes on in the lines under its row', () => {
    assert.equal(titles['HIST 3410 fall 2020'], 'Topics in History: Maritime Trade in the Early Modern Atlantic');
    assert.equal(titles['PHIL 2150 fall 2020'], 'Topics in Ethics, Technology, and Society: Privacy and Power');
  });
  it('a first title line ending in a comma keeps its row', () => {
    assert.ok(r.courses.some((c) => c.courseId === 'PHIL 2150'));
    assert.ok(r.courses.some((c) => c.courseId === 'PHIL 4150'));
  });
  it('across a page break the title resumes after “Institution Information continued:”', () => {
    assert.equal(titles['PHIL 4150 spring 2021'], 'Topics in Ethics, Technology, and Society: Data and Consent');
  });
  it('a term’s own lines — its major, a standing, a stray repeat mark — are no title', () => {
    assert.equal(titles['GEOG 2100 fall 2020'], 'Maps and Society');
    assert.equal(titles['CHEM 1251 spring 2021'], 'General Chemistry I');
    assert.ok(!Object.values(titles).some((t) => /History$|Standing|\bR$/.test(t ?? '') && !/Atlantic/.test(t ?? '')));
  });
  it('the credit-by-examination term keeps the transfer block open until INSTITUTION CREDIT', () => {
    assert.equal(r.transferRowsSkipped, 3);
    assert.ok(!r.courses.some((c) => ['HIST 1101', 'MATH 1100', 'PSYC 1101'].includes(c.courseId)));
  });
  it('“QF” under the key’s “Q*” entry for a replaced grade is an F, and the retake reads as printed', () => {
    const chem = r.courses.filter((c) => c.courseId === 'CHEM 1251').map((c) => [c.season, c.grade, c.rawGrade]);
    assert.deepEqual(chem, [['fall', 'F', undefined], ['spring', 'B', undefined]]);
  });
  it('every printed total adds up', () => {
    const rows = r.courses.map((c) => (c.year !== undefined && c.season !== undefined && c.credits !== undefined ? { term: { season: c.season, year: c.year }, credits: c.credits, grade: c.grade ?? c.rawGrade ?? "" } : undefined));
    assert.deepEqual(checkTotals(rows, r.printedTotals ?? []), []);
  });
});

describe('what the Banner rules leave alone', () => {
  it('without the key’s prefix entries “QF” stays as printed, and “TA” is no transfer mark', () => {
    const r = parseExternalTranscript(RECORD.filter((l) => !KEY.includes(l)));
    assert.equal(r.courses.find((c) => c.courseId === 'CHEM 1251')?.rawGrade, 'QF');
  });
  it('the key’s transfer prefix leaves out a row outside any transfer block', () => {
    const r = parseExternalTranscript(['Example State University', HEADER, 'Fall 2020', 'HIST 1101   World History I   3.00 TA', 'GEOG 2100   M   Maps and Society   3.00 A   12.00', 'Ehrs:   3.00 GPA-Hrs: 3.00   QPts:   12.00 GPA:   4.00', ...KEY]);
    assert.deepEqual(r.courses.map((c) => c.courseId), ['GEOG 2100']);
    assert.equal(r.transferRowsSkipped, 1);
  });
  it('a record that prints no Banner term totals takes no line under a row into its title', () => {
    const r = parseExternalTranscript(['Example University', 'Fall 2020', 'CS 501   Algorithms   3.00   A', 'Core and Technical Elective Courses', 'CS 502   Topics in Systems,   3.00   B', 'Networks and Clouds', ...Array(6).fill('Issued by the Registrar.')]);
    assert.equal(r.courses.find((c) => c.courseId === 'CS 501')?.title, 'Algorithms');
    // …and a title ending in a comma is still refused there (keys and prose).
    assert.ok(!r.courses.some((c) => c.courseId === 'CS 502'));
  });
});

// A title over the 150-unit cap whose cut falls inside a character outside the
// Basic Multilingual Plane (red-team RT-288): the cut drops the whole
// character, so the title stays well-formed — half of one made the review
// request's email link throw.
describe('a long wrapped title is cut between characters (RT-288)', () => {
  const lines = (pad: string) => [
    'Invented State University',
    'Office of the Registrar',
    'Official Transcript',
    'Student: Sample Q. Person',
    '',
    'Fall 2023',
    'CS 59100   Special Topics in Computer Systems   3.0   A',
    'Continuing Studies of Networked Systems Design',
    `And Further Considerations About Software${pad}`,
    'Plus Measurement and \u{1D53C} Analysis Today',
    'With Applied Techniques',
    'Ehrs: 3.00  GPA-Hrs: 3.00  QPts: 12.00  GPA: 4.00',
    '',
    'Cumulative GPA: 4.00',
  ];
  it('the cut would split the character: it is left out whole', () => {
    const title = parseExternalTranscript(lines('xxxx')).courses[0]!.title!;
    assert.ok(title.length <= 150, String(title.length));
    assert.equal(isWellFormed(title), true);
    assert.doesNotThrow(() => encodeURIComponent(title));
  });
  it('one unit earlier, the character is kept', () => {
    const title = parseExternalTranscript(lines('xxx')).courses[0]!.title!;
    assert.ok(title.endsWith('\u{1D53C}'), title.slice(-12));
    assert.equal(isWellFormed(title), true);
  });
});


// A Banner record that prints its totals without colons and without the "Q"
// ("Ehrs   6.00   GPA-Hrs   6.00 Pts   21.30 GPA   3.55"), and heads its own credit
// with its name where Banner's default is "INSTITUTION CREDIT:" (DGS 2026-12-23).
describe('a Banner record whose totals print no colons, its own credit under its name', () => {
  const RECORD = [
    'Record of: Sample   Student   Page: 1',
    'Student Level: Graduate',
    'Degree Awarded: Master of Arts 10-MAY-2031',
    'Major: Lantern Studies',
    'SUBJ NO   COURSE TITLE   CRDT   GRD PTS',
    '--------------------------------------------------',
    'EXAMPLE HARBOR UNIVERSITY CREDIT:',
    'Fall 2029',
    'School of Invented Crafts',
    'Lantern Studies',
    'LANT 5110   Principles Of Lantern   3.00 B+   9.90',
    'Repair',
    'LANT 5120   Glass Cutting   3.00 A-   11.10',
    'Ehrs   6.00   GPA-Hrs   6.00 Pts   21.00 GPA   3.50',
    'CUM   6.00   GPA-Hrs   6.00 Pts   21.00 GPA   3.50',
    'Good Standing',
    'Spring 2030',
    'LANT 5130   Harbor Signals And Their   3.00 A   12.00',
    'Upkeep',
    'Ehrs   3.00   GPA-Hrs   3.00 Pts   12.00 GPA   4.00',
    'CUM   9.00   GPA-Hrs   9.00 Pts   33.00 GPA   3.67',
    'Good Standing',
    '***************** TRANSCRIPT TOTALS *****************',
    'Earned Hrs GPA Hrs   Points   GPA',
    'TOTAL INSTITUTION   9.00   9.00   33.00   3.67',
    'OVERALL   9.00   9.00   33.00   3.67',
  ];
  const r = parseExternalTranscript(RECORD);
  it('a title goes on in the line under its row', () => {
    assert.deepEqual(r.courses.map((c) => c.title), ['Principles Of Lantern Repair', 'Glass Cutting', 'Harbor Signals And Their Upkeep']);
  });
  it('the university is the heading’s name, without “CREDIT:”', () => {
    assert.equal(r.university, 'EXAMPLE HARBOR UNIVERSITY');
  });
  it('…also with no degree printed above it, and after a transfer block', () => {
    assert.equal(parseExternalTranscript(RECORD.filter((l) => !/^Degree/.test(l))).university, 'EXAMPLE HARBOR UNIVERSITY');
    const at = RECORD.indexOf('EXAMPLE HARBOR UNIVERSITY CREDIT:');
    const transferred = parseExternalTranscript([...RECORD.slice(0, at), 'TRANSFER CREDIT ACCEPTED BY INSTITUTION:', 'Fall 2027   Other Lakes University', 'LANT 1010   Wick Trimming   3.00 TR', ...RECORD.slice(at)].filter((l) => !/^Degree/.test(l)));
    assert.equal(transferred.university, 'EXAMPLE HARBOR UNIVERSITY');
    assert.equal(transferred.transferRowsSkipped, 1);
    assert.equal(transferred.courses.length, 3);
  });
  it('each term’s printed totals are read, and add up', () => {
    assert.deepEqual(r.printedTotals?.map((t) => [t.scope, t.term?.season, t.earned, t.gpa]), [['term', 'fall', 6, 3.5], ['term', 'spring', 3, 4], ['overall', undefined, 9, 3.67]]);
    const rows = r.courses.map((c) => ({ term: { season: c.season!, year: c.year! }, credits: c.credits!, grade: c.grade! }));
    assert.deepEqual(checkTotals(rows, r.printedTotals ?? []), []);
  });
  it('“CREDIT:” after words that name no university is no name', () => {
    assert.equal(parseExternalTranscript(RECORD.map((l) => (l.endsWith('CREDIT:') ? 'RESIDENT CREDIT:' : l))).university, undefined);
  });
});
