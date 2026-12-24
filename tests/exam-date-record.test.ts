// A scanned bachelor's record of one table (DGS 2026-12-07: "This isn't read
// correctly. Can you do something?"): its header "Course Number   Course
// Credits Record   Exam Date" — the marks headed "Record", a word space after
// "Credits" — each row's exam date its year and month, the dates of admission
// and of graduation on one line under "Degree Pursued", and the record printed
// twice, its pages again in the language the school issues it in, which the
// English reader reads as garbled titles beside the same numbers. Every line
// here is invented in those shapes (CLAUDE.md: nothing from a transcript on
// GitHub).
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { examMonthTerm, parseExternalTranscript, secondCopyRows, type ExternalCourseCandidate } from '../src/transcript/external.ts';
import { copySkippedNote } from '../src/ui/external-upload.ts';
import { rowOf } from './helpers/row-of.ts';

const HEAD = [
  'EXAMPLE LAKESIDE UNIVERSITY',
  'Record of Undergraduate Study',
  'Name   Sample Student   Degree Pursued   Bachelor of Examples',
  'Date of Admission   September 1, 2030   Date of Graduation   July 1, 2034',
  'Department   School of Lanterns',
  'Course Number   Course   Credits Record   Exam Date',
];
const ROWS = [
  '10000011   Lantern Theory   2   81   2031-01',
  '10000012   Harbour Methods B   2   70   2031-06',
  '10000013   Tidal Studies (2)   3   88   2031-09',
  '10000014   Practice of Lanterns   2   Excellence   2031-11',
  '10000015   Lab. of Harbours   1   76   2032-06',
];
const FOOT = ['Credits Earned   10.0'];
/** The lines as a scan reads them: every line at the given confidence. */
const ocr = (lines: string[], confidence = 85): [string[], number[]] => [lines, lines.map(() => confidence)];
const rows = (lines: string[], confidences?: number[]) => parseExternalTranscript(lines, confidences).courses.map(rowOf);

describe('a table headed “Credits Record   Exam Date” (DGS 2026-12-07)', () => {
  it('maps its columns, so each row keeps its whole title, its mark and its exam date', () => {
    assert.deepEqual(rows([...HEAD, ...ROWS, ...FOOT]), [
      '10000011 | Lantern Theory | 2 | 81 | fall 2030 | undergraduate',
      '10000012 | Harbour Methods B | 2 | 70 | spring 2031 | undergraduate',
      '10000013 | Tidal Studies (2) | 3 | 88 | spring 2031 | undergraduate',
      '10000014 | Practice of Lanterns | 2 | Excellence | fall 2031 | undergraduate',
      '10000015 | Lab. of Harbours | 1 | 76 | spring 2032 | undergraduate',
    ]);
  });
  it('reads it the same from a scan', () => {
    assert.deepEqual(rows(...ocr([...HEAD, ...ROWS, ...FOOT])), rows([...HEAD, ...ROWS, ...FOOT]));
  });
  it('removes a scan gap inside a parenthesized title suffix, preserving spacing outside it', () => {
    const lines = [...HEAD, '10000016   Beacon Workshop( Field Work)   2   91   2031-05', ...ROWS];
    assert.equal(parseExternalTranscript(...ocr(lines)).courses[0]?.title, 'Beacon Workshop(Field Work)');
    assert.equal(parseExternalTranscript(lines).courses[0]?.title, 'Beacon Workshop( Field Work)');
  });
});

describe('examMonthTerm — the term an exam month names (the 2026-09-26 rule, a row’s exam date)', () => {
  it('November to February is the fall — January and February the fall before', () => {
    assert.deepEqual(examMonthTerm(2031, 11), { year: 2031, season: 'fall' });
    assert.deepEqual(examMonthTerm(2031, 12), { year: 2031, season: 'fall' });
    assert.deepEqual(examMonthTerm(2032, 1), { year: 2031, season: 'fall' });
    assert.deepEqual(examMonthTerm(2032, 2), { year: 2031, season: 'fall' });
  });
  it('any other month is the spring', () => {
    for (const m of [3, 6, 7, 9, 10]) assert.deepEqual(examMonthTerm(2032, m), { year: 2032, season: 'spring' });
  });
  it('a month the scan misread names the year alone', () => {
    assert.deepEqual(examMonthTerm(2032, 0), { year: 2032 });
    assert.deepEqual(examMonthTerm(2032, 13), { year: 2032 });
  });
});

describe('the scan’s misreads in such a table (DGS 2026-12-07)', () => {
  const read = (row: string) => rows(...ocr([...HEAD, ...ROWS, row, ...FOOT])).at(-1);
  it('a lone stroke where the credits sit is that cell, unread: never a title word, never 1, and the mark stays the mark', () => {
    assert.equal(read('10000016   Lab. of Tides   |   84   2032-06'), '10000016 | Lab. of Tides | ? | 84 | spring 2032 | undergraduate');
    assert.equal(read('10000017   Lab. of Lanterns   I   80   2032-06'), '10000017 | Lab. of Lanterns | ? | 80 | spring 2032 | undergraduate');
  });
  it('a misread month (“2032-00”, “2032-061”) keeps the exam year and names no season', () => {
    assert.equal(read('10000018   Lantern Survey   3   77   2032-00'), '10000018 | Lantern Survey | 3 | 77 |  2032 | undergraduate');
    assert.equal(read('10000019   Harbour Survey   3   79   2032-061'), '10000019 | Harbour Survey | 3 | 79 |  2032 | undergraduate');
  });
  it('letters where the date sits (a seal printed over it) leave the date unread and the mark in its place', () => {
    assert.equal(read('10000020   Harbour Tools   2   87   QRS'), '10000020 | Harbour Tools | 2 | 87 |  ');
  });
  it('a row that does not line up reads no letter grade where every row so far printed a mark', () => {
    assert.equal(read('10000021   Harbour Design   3   ~7)   B 3!'), '10000021 | Harbour Design | 3 | ? |  ');
  });
  it('none of that on a text layer: a stroke there is no cell, and a letter is a grade', () => {
    assert.notEqual(rows([...HEAD, ...ROWS, '10000016   Lab. of Tides   |   84   2032-06', ...FOOT]).at(-1), '10000016 | Lab. of Tides | ? | 84 | spring 2032 | undergraduate');
  });
});

describe('the bachelor’s date beside the admission date (DGS 2026-12-07)', () => {
  const conferral = (dates: string, confidences = false) => {
    const lines = [...HEAD.slice(0, 3), dates, ...HEAD.slice(4), ...ROWS, ...FOOT];
    return parseExternalTranscript(lines, confidences ? lines.map(() => 85) : undefined).bachelorsConferredOn;
  };
  it('reads the graduation date a scan printed with a full stop or a comma before the year', () => {
    assert.equal(conferral('Date of Admission   September 1, 2030   Date of Graduation   July 1.2034', true), '2034-07-01');
    assert.equal(conferral('Date of Admission   September 1, 2030   Date of Graduation   July 1,2034', true), '2034-07-01');
  });
  it('never takes the admission date for it — not with the graduation date blank, nor unreadable', () => {
    assert.equal(conferral('Date of Admission   September 1, 2030   Date of Graduation'), undefined);
    assert.equal(conferral('Date of Admission   September 1, 2030   Date of Graduation   Jxly l 2O34', true), undefined);
  });
  it('so the rows of a record still in progress are not read as graduate work', () => {
    const lines = [...HEAD.slice(0, 3), 'Date of Admission   September 1, 2030   Date of Graduation', ...HEAD.slice(4), ...ROWS];
    assert.ok(parseExternalTranscript(lines).courses.every((c) => c.level !== 'graduate'));
  });
  it('a date before the label is still the degree’s when no other label owns it', () => {
    const lines = ['EXAMPLE LAKESIDE UNIVERSITY', 'Bachelor of Examples', 'June 15, 2034   Date of Graduation', 'Course Number   Course   Credits Record   Exam Date', ...ROWS];
    assert.equal(parseExternalTranscript(lines).bachelorsConferredOn, '2034-06-15');
  });
});

describe('a second copy of the record (DGS 2026-12-07)', () => {
  // The copy as an English reader reads pages in another script: the titles
  // garbled (a word of four letters or more in each, or the junk-code guard
  // refuses the row before this rule sees it), the numbers the same, the
  // date's dash read as a space.
  const COPY = [
    'Qx ZRTH Kw',
    '10000011   QXZRT Kw   2   81   2031 01',
    '10000012   HWEQ Lq 2)   2   70   2031 06',
    '10000013   Zzqrb (2)   3   88   2031 09',
    '10000015   KQVVX   1   76   2032 06',
  ];
  const ENGLISH = [...HEAD, ...ROWS, ...FOOT];
  const lines = [...ENGLISH, '', ...COPY];
  const confidences = [...ENGLISH.map(() => 85), 100, ...COPY.map(() => 12)];
  it('is left out, counted, and the first copy reads as before', () => {
    const r = parseExternalTranscript(lines, confidences);
    assert.deepEqual(r.courses.map(rowOf), rows(...ocr(ENGLISH)));
    assert.equal(r.copyRowsDropped, 4);
  });
  it('the better-read copy stays whole, even where one of its lines came out at confidence 0', () => {
    const at = lines.indexOf(ROWS[4]!);
    const r = parseExternalTranscript(lines, confidences.map((c, i) => (i === at ? 0 : c)));
    assert.equal(r.copyRowsDropped, 4);
    assert.equal(r.courses.find((c) => c.courseId === '10000015')?.title, 'Lab. of Harbours');
  });
  it('a record with no copy counts none', () => {
    assert.equal(parseExternalTranscript(...ocr(ENGLISH)).copyRowsDropped, undefined);
  });
  it('the better-read row stays when the copy comes first', () => {
    const first = parseExternalTranscript([...COPY, '', ...ENGLISH], [...COPY.map(() => 12), 100, ...ENGLISH.map(() => 85)]);
    for (const id of ['10000011', '10000012', '10000013', '10000015']) {
      const kept = first.courses.filter((c) => c.courseId === id);
      assert.equal(kept.length, 1, id);
      assert.match(kept[0]!.title ?? '', /^(?:Lantern|Harbour|Tidal|Lab\.)/, id);
    }
  });
});

describe('secondCopyRows — what is a copy and what is not', () => {
  const c = (courseId: string, title: string): ExternalCourseCandidate => ({ courseId, title });
  const lineOf = (texts: Map<ExternalCourseCandidate, string>, confidence?: Map<ExternalCourseCandidate, number>) => (x: ExternalCourseCandidate) => ({ text: texts.get(x)!, confidence: confidence?.get(x) });
  const build = (spec: [string, string, string][]) => {
    const courses = spec.map(([id, title]) => c(id, title));
    const texts = new Map(courses.map((x, i) => [x, `${spec[i]![0]}   ${spec[i]![1]}   ${spec[i]![2]}`]));
    return { courses, texts };
  };
  it('retaken courses are no copy: in order and after the record, but in later terms with other grades', () => {
    const { courses, texts } = build([
      ['EX 101', 'Example One', '3   F   Fall 2031'],
      ['EX 102', 'Example Two', '3   D   Fall 2031'],
      ['EX 103', 'Example Three', '3   F   Fall 2031'],
      ['EX 201', 'Example Four', '3   A   Spring 2032'],
      ['EX 101', 'Example One', '3   B   Fall 2033'],
      ['EX 102', 'Example Two', '3   C   Fall 2033'],
      ['EX 103', 'Example Three', '3   B   Spring 2034'],
    ]);
    assert.equal(secondCopyRows(courses, lineOf(texts)).size, 0);
  });
  it('a course numbered alike every term is no copy: each repeats the same one row', () => {
    const { courses, texts } = build([
      ['EX 699', 'Example Research', '6   S   Fall 2031'],
      ['EX 699', 'Example Research', '6   S   Spring 2032'],
      ['EX 699', 'Example Research', '6   S   Fall 2032'],
      ['EX 699', 'Example Research', '6   S   Spring 2033'],
    ]);
    assert.equal(secondCopyRows(courses, lineOf(texts)).size, 0);
  });
  it('two repeated rows are too few to say', () => {
    const { courses, texts } = build([
      ['EX 101', 'Example One', '3   81   2031-01'],
      ['EX 102', 'Example Two', '3   77   2031-06'],
      ['EX 101', 'Qx Zq', '3   81   2031 01'],
      ['EX 102', 'Zq Qx', '3   77   2031 06'],
    ]);
    assert.equal(secondCopyRows(courses, lineOf(texts)).size, 0);
  });
  it('on a text layer the row with a Latin-letter title stays, else the first', () => {
    const { courses, texts } = build([
      ['10000011', '示例理论', '2   81   2031-01'],
      ['10000012', '示例方法', '2   70   2031-06'],
      ['10000013', '示例研究', '3   88   2031-09'],
      ['10000011', 'Lantern Theory', '2   81   2031-01'],
      ['10000012', 'Harbour Methods', '2   70   2031-06'],
      ['10000013', 'Tidal Studies', '3   88   2031-09'],
    ]);
    assert.deepEqual([...secondCopyRows(courses, lineOf(texts))].sort(), [0, 1, 2]);
    const twice = build([
      ['10000011', 'Lantern Theory', '2   81   2031-01'],
      ['10000012', 'Harbour Methods', '2   70   2031-06'],
      ['10000013', 'Tidal Studies', '3   88   2031-09'],
      ['10000011', 'Lantern Theory', '2   81   2031-01'],
      ['10000012', 'Harbour Methods', '2   70   2031-06'],
      ['10000013', 'Tidal Studies', '3   88   2031-09'],
    ]);
    assert.deepEqual([...secondCopyRows(twice.courses, lineOf(twice.texts))].sort(), [3, 4, 5]);
  });
  it('two letter grades read and different are no copy; a grade read on one row only, or on a flagged row, is no evidence (red-team RT-098)', () => {
    const { courses, texts } = build([
      ['EX 101', 'Example One', '3.00   F'],
      ['EX 102', 'Example Two', '3.00   D'],
      ['EX 103', 'Example Three', '3.00   F'],
      ['EX 101', 'Example One', '3.00   B'],
      ['EX 102', 'Example Two', '3.00   C'],
      ['EX 103', 'Example Three', '3.00   B'],
    ]);
    const grades = ['F', 'D', 'F', 'B', 'C', 'B'] as const;
    courses.forEach((x, i) => (x.grade = grades[i]));
    assert.equal(secondCopyRows(courses, lineOf(texts)).size, 0);
    for (const x of courses.slice(3)) x.lowConfidence = true;
    assert.deepEqual([...secondCopyRows(courses, lineOf(texts))].sort(), [3, 4, 5]);
    for (const x of courses.slice(3)) {
      delete x.lowConfidence;
      delete x.grade;
      x.rawGrade = '优';
    }
    assert.deepEqual([...secondCopyRows(courses, lineOf(texts))].sort(), [3, 4, 5]);
  });
});

describe('a retake or a course taken again under a later term header is no copy (red-team RT-098)', () => {
  // Invented lines: decimal credits and letter grades, the term on header
  // lines only — the shape in which the digits of the two rows agree.
  const TOP = ['Example Harbor University', 'Office of the University Registrar', 'Official Academic Transcript', 'Name: Example Student   Student ID: 000000000'];
  const termsOf = (lines: string[]) => parseExternalTranscript(lines).courses.map((c) => `${c.courseId} ${c.grade ?? c.rawGrade ?? '-'} ${c.season ?? '-'} ${c.year ?? '-'}`);
  it('retakes with other grades are all kept', () => {
    const lines = [...TOP, 'Fall 2031', 'EX 101   Example One   3.00   F', 'EX 102   Example Two   3.00   D', 'EX 103   Example Three   3.00   F', 'Spring 2032', 'EX 101   Example One   3.00   B', 'EX 102   Example Two   3.00   C', 'EX 103   Example Three   3.00   B'];
    assert.equal(parseExternalTranscript(lines).copyRowsDropped, undefined);
    assert.deepEqual(termsOf(lines), ['EX 101 F fall 2031', 'EX 102 D fall 2031', 'EX 103 F fall 2031', 'EX 101 B spring 2032', 'EX 102 C spring 2032', 'EX 103 B spring 2032']);
  });
  it('a colloquium, practicum and research trio taken again next term, same grades, is all kept', () => {
    const trio = ['EX 691   Example Colloquium   1.00   S', 'EX 695   Example Practicum   1.00   S', 'EX 699   Example Thesis Research   3.00   S'];
    const lines = [...TOP, 'Fall 2031', 'EX 501   Example Signals   3.00   A', 'Fall 2032', ...trio, 'Spring 2033', ...trio];
    assert.equal(parseExternalTranscript(lines).copyRowsDropped, undefined);
    assert.deepEqual(termsOf(lines), ['EX 501 A fall 2031', 'EX 691 S fall 2032', 'EX 695 S fall 2032', 'EX 699 S fall 2032', 'EX 691 S spring 2033', 'EX 695 S spring 2033', 'EX 699 S spring 2033']);
  });
  const FIRST = ['Fall 2031', 'EX 101   Example One   3.00   A', 'EX 102   Example Two   3.00   B', 'Spring 2032', 'EX 103   Example Three   3.00   A', 'EX 104   Example Four   3.00   B'];
  it('a copy that prints its term headers again repeats the same terms: still a copy', () => {
    const r = parseExternalTranscript([...TOP, ...FIRST, ...FIRST]);
    assert.equal(r.copyRowsDropped, 4);
    assert.equal(r.courses.length, 4);
  });
  it('a copy whose term lines go unread sits under the last term: still a copy', () => {
    const copy = FIRST.filter((l) => /^EX /.test(l));
    const r = parseExternalTranscript([...TOP, ...FIRST, ...copy]);
    assert.equal(r.copyRowsDropped, 4);
    assert.deepEqual(termsOf([...TOP, ...FIRST, ...copy]), ['EX 101 A fall 2031', 'EX 102 B fall 2031', 'EX 103 A spring 2032', 'EX 104 B spring 2032']);
  });
});

describe('the preview’s note (W-CL713)', () => {
  it('says how many rows of the copy were left out, and why', () => {
    assert.equal(copySkippedNote(19), '19 rows repeating courses read earlier in this transcript — a second copy of the record, such as its pages printed again in another language — were left out.');
  });
});

describe('a month and a year as the exam date (transcript sweep 2026-12-23)', () => {
  // Indian mark sheets print it as "Year of Passing" or "Month & Year": a
  // month's name, or its first letter alone, and the year.
  const sheet = (header: string, dates: string[]) => [
    'EXAMPLE LAKESIDE UNIVERSITY',
    'STATEMENT OF COURSES AND GRADES',
    `SEM   COURSE CODE   COURSE NAME   CREDITS   GRADE   ${header}`,
    ...dates.map((date, i) => `${1 + (i >> 1)}   LN67${10 + i}   ${['LANTERN THEORY', 'HARBOUR METHODS I', 'TIDAL STUDIES', 'ROPE AND KNOT DESIGN', 'BEACON WORKSHOP', 'STAR CHARTS'][i]}   ${3 + (i % 2)}   ${['A', 'B+', 'B'][i % 3]}   ${date}`),
  ];
  const terms = (header: string, dates: string[], confidence?: number) => {
    const lines = sheet(header, dates);
    return parseExternalTranscript(lines, confidence === undefined ? undefined : lines.map(() => confidence)).courses.map((c) => `${c.title} ${c.credits} ${c.grade} ${c.season ?? ''} ${c.year ?? ''}`);
  };
  const FIRST = ['LANTERN THEORY 3 A fall 2030', 'HARBOUR METHODS I 4 B+ spring 2031', 'TIDAL STUDIES 3 B fall 2031', 'ROPE AND KNOT DESIGN 4 A spring 2032'];
  it('reads the month’s first letter where every month it can be is one term', () => {
    const dates = ['N30', 'A31', 'N31', 'M32'];
    for (const confidence of [undefined, 88]) assert.deepEqual(terms('YEAR OF PASSING', dates, confidence), FIRST, String(confidence));
  });
  it('names the year alone for a letter that can be months of two terms', () => {
    // January is the fall before; June and July are the spring.
    assert.deepEqual(terms('YEAR OF PASSING', ['N30', 'J31', 'N31', 'M32'])[1], 'HARBOUR METHODS I 4 B+  2031');
  });
  it('reads a month’s name and its year as one cell, never the name as the grade', () => {
    for (const header of ['YEAR OF PASSING', 'MONTH AND YEAR OF PASSING', 'MONTH & YEAR', 'EXAM DATE']) {
      assert.deepEqual(terms(header, ['NOV 2030', 'APR 2031', 'Nov 2031', 'May 2032']), FIRST, header);
      assert.deepEqual(terms(header, ['Nov-30', 'April-31', 'Nov-31', 'May-32']), FIRST, header);
    }
  });
  it('counts the month beside the year where two are printed', () => {
    assert.deepEqual(terms('MONTH & YEAR', ['NOV/DEC 2030', 'APR/MAY 2031', 'NOV/DEC 2031', 'APR/MAY 2032']), FIRST);
  });
  it('leaves Denmark’s “E30” and “F31”, its autumn and its spring, as they were', () => {
    // An F alone is February in a record that names months by their letters.
    assert.deepEqual(terms('EXAM DATE', ['E30', 'F31', 'E31', 'F32']), FIRST);
    assert.deepEqual(terms('EXAM DATE', ['N30', 'F31', 'N31', 'M32'])[1], 'HARBOUR METHODS I 4 B+ fall 2030');
  });
});
