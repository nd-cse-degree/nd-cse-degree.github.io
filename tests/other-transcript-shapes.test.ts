// Other universities' transcript shapes a sweep of the DGS's transcript
// folder found misread (2026-12-09), and the two page layouts that split
// rows. Every line is invented in the shape seen; only the layouts' own
// vocabulary (column headers, totals labels, Banner's break lines) is real.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { parseExternalTranscript } from '../src/transcript/external.ts';
import { missingOf, previewRowOf, readyToAdd } from '../src/ui/external-upload.ts';
import { dropWatermarks, groupLineRuns, repeatedHeaderColumns, yearBands, type Run } from '../src/transcript/layout.ts';

const FILLER = Array.from({ length: 10 }, (_, i) => `Filler line number ${i} of the explanation of the grading system here`);
const rows = (lines: string[]) => parseExternalTranscript(lines).courses.map((c) => `${c.courseId} | ${c.title} | ${c.credits} | ${c.grade ?? `raw ${c.rawGrade}`} | ${c.season ?? '?'} ${c.year ?? '?'}`);

describe('the title-first layout with a lettered code, and a name at the end of a sentence (2026-12-09)', () => {
  const lines = [
    'This sample record lists the classes a learner',
    'UNOFFICIAL TRANSCRIPT   finished in any sample program here, all of',
    'them invented for this test and all of them',
    'completed at the University of Example.',
    'NAME:   Sample, Pat',
    'COURSE TITLE   CRSE NR   UNITS GRADE PNTS',
    '---------   Fall 2031 Main Campus   ------',
    'Sample Methods Seminar   ABCD 6000   1.0   B   3.00',
    'Topics in Sample Study   ABCD 7000   3.0   A   12.00',
    'Sample Robots and Things',
    'Sample Speaking Skills   EFGH 1130   2.0   A   8.00',
    'ATT 6.0 EARNED 6.0 GPAHRS 6.0 GPAPTS 23.00   GPA 3.833',
    '---------   Spring 2032 Main Campus   ------',
    'Sample Dissertation   ABCD 8990   3.0   IP   0.00',
    '***** END OF ACADEMIC RECORD ****',
    ...FILLER,
  ];
  it('reads every row: the title, then the code, the units, the grade — and a topic line under its row', () => {
    assert.deepEqual(rows(lines), [
      'ABCD 6000 | Sample Methods Seminar | 1 | B | fall 2031',
      'ABCD 7000 | Topics in Sample Study Sample Robots and Things | 3 | A | fall 2031',
      'EFGH 1130 | Sample Speaking Skills | 2 | A | fall 2031',
      'ABCD 8990 | Sample Dissertation | 3 | IP | spring 2032',
    ]);
  });
  it('names the school from the sentence’s end, without its lead-in', () => {
    assert.equal(parseExternalTranscript(lines).university, 'University of Example');
  });
  it('a code-first row is not read title-first', () => {
    assert.deepEqual(rows(['EXAMPLE STATE UNIVERSITY', 'Fall 2031', 'ABCD 6000   Sample Methods Seminar   1.0   B   3.00', ...FILLER]), ['ABCD 6000 | Sample Methods Seminar | 1 | B | fall 2031']);
  });
});

describe('Banner records (2026-12-09)', () => {
  it('"4.00 IN PROGRESS" is the in-progress mark, not a grade "IN"', () => {
    assert.deepEqual(
      rows(['EXAMPLE STATE UNIVERSITY', 'SUBJ   NO.   COURSE TITLE   CRED GRD   PTS R', 'INSTITUTION CREDIT:', 'Spring 2032 Semester', 'IN PROGRESS WORK', 'ABCD 7375   Sample Topic Course   4.00 IN PROGRESS', 'In Progress Credits   4.00', ...FILLER]),
      ['ABCD 7375 | Sample Topic Course | 4 | IP | spring 2032'],
    );
  });
  const official = [
    'EXAMPLE STATE UNIVERSITY',
    'Record of:   Pat Sample',
    'Subj   Crs   Title   Crd   Grd   Pts   R',
    '--------------------- Fall 2031 --------------------',
    'ABCD   101   Introduction to   3.00 A   12.00',
    'Sample Methods',
    'ABCD   102   Sample Course Two   3.00 B   9.00',
    'First Honors',
    'ABCD   103   Sample Survey of Things   3.00 A   12.00',
    'II',
    'ABCD   104   Sample Course Four   3.00 A   12.00',
    'R',
    'Page 1',
    '',
    'EXAMPLE STATE UNIVERSITY',
    'ID:   123456789   OFFICE OF THE UNIVERSITY REGISTRAR',
    'Subj   Crs   Title   Crd   Grd   Pts   R',
    '-------------------- Spring 2032 -------------------',
    'ABCD   201   Sample Course Three   3.00 A   12.00',
    'First',
    ...FILLER,
  ];
  it('a title wrapped under its row is read whole on a record that prints Banner’s table header and no term totals — a Roman numeral too, an honors line or a lone mark not', () => {
    assert.deepEqual(rows(official), [
      'ABCD 101 | Introduction to Sample Methods | 3 | A | fall 2031',
      'ABCD 102 | Sample Course Two | 3 | B | fall 2031',
      'ABCD 103 | Sample Survey of Things II | 3 | A | fall 2031',
      'ABCD 104 | Sample Course Four | 3 | A | fall 2031',
      'ABCD 201 | Sample Course Three | 3 | A | spring 2032',
    ]);
  });
  it('a field’s label before a number ("ID:") is no course row', () => {
    assert.equal(parseExternalTranscript(official).courses.some((c) => c.courseId === '123456789'), false);
  });
  it('a "Course Topic(s):" line under its row is the course’s topic', () => {
    assert.deepEqual(
      rows(['EXAMPLE STATE UNIVERSITY', 'Summer 2031   Main', 'Program   : Sample Graduate', 'Course   Title   Hrs Grd', 'ABCD   59500   SELECTED TOPICS   3.00 A', 'Course Topic(s): SAMPLE THEORY & PRACTICE', 'ABCD   69600   SAMPLE PROJECTS   1.00 A-', ...FILLER]),
      ['ABCD 59500 | SELECTED TOPICS: SAMPLE THEORY & PRACTICE | 3 | A | summer 2031', 'ABCD 69600 | SAMPLE PROJECTS | 1 | A- | summer 2031'],
    );
  });
  it('a topic line under its row is read on a record whose terms close with a "Term Units … Term GPA" box', () => {
    assert.deepEqual(
      rows([
        'EXAMPLE STATE UNIVERSITY',
        'OFFICIAL ACADEMIC TRANSCRIPT',
        'Fall Semester 2031   (08-20-2031 to 12-14-2031)',
        'ABCD-699   A   4.0   Sample Topics',
        '(Sample Study of Things)',
        'Term Units   Term Units   Term GPA   Term Grade   Term',
        'Attempted   Earned   Units   Points   GPA',
        '4.0   4.0   4.0   16.00   4.00',
        ...FILLER,
      ]),
      ['ABCD 699 | Sample Topics (Sample Study of Things) | 4 | A | fall 2031'],
    );
  });
});

describe('page layouts that split rows (2026-12-09)', () => {
  const run = (text: string, x: number, y: number): Run => ({ text, x, y, width: text.length * 4 });
  it('yearBands leaves a two-column Banner page alone whose right column ends above the left column’s later terms', () => {
    // On a line grid both columns share baselines, and the right column —
    // the end of the left column's last term — names no year.
    const left = [run('Fall 2030 - Main', 40, 700), run('ABCD 101 Sample One', 40, 690), run('ABCD 102 Sample Two', 40, 680), run('ABCD 103 Sample Three', 40, 670), run('Fall 2031 - Main', 40, 600), run('ABCD 104 Sample Four', 40, 590), run('Spring 2032 - Main', 40, 500), run('ABCD 105 Sample Five', 40, 490)];
    const right = [run('ABCD 201 Right One', 300, 690), run('ABCD 202 Right Two', 300, 680), run('ABCD 203 Right Three', 300, 670), run('Totals line', 300, 660), run('Closing line', 300, 650)];
    assert.equal(yearBands(groupLineRuns(left), groupLineRuns(right)), undefined);
  });
  it('yearBands leaves a page alone that prints Banner’s column break', () => {
    const left = [run('Academic Year 2030-2031', 40, 700), run('SAMP0001 Left One', 40, 680), run('SAMP0002 Left Two', 40, 660), run('Academic Year 2031-2032', 40, 600), run('SAMP0003 Left Three', 40, 580), run('**** CONTINUED ON NEXT COLUMN ****', 40, 560)];
    const right = [run('SAMP0101 Right One', 300, 680), run('SAMP0102 Right Two', 300, 660), run('SAMP0103 Right Three', 300, 640), run('SAMP0104 Right Four', 300, 580), run('SAMP0105 Right Five', 300, 560)];
    assert.equal(yearBands(groupLineRuns(left), groupLineRuns(right)), undefined);
  });
  it('dropWatermarks keeps a word that recurs in course titles beside their other words, and still drops a tiled phrase', () => {
    const runs: Run[] = [];
    for (const [x, y] of [[80, 700], [85, 650], [377, 600], [377, 550], [377, 500], [435, 450], [435, 400]] as const) {
      runs.push({ text: 'Lexicon', x, y, width: 33.7 }, { text: 'II', x: x + 33.7 + 4.8, y, width: 8 });
    }
    for (let k = 0; k < 4; k++) for (const x of [60, 220, 380]) runs.push({ text: 'SAMPLE COPY', x, y: 720 - 160 * k, width: 60 });
    const kept = dropWatermarks(runs);
    assert.equal(kept.filter((r) => r.text === 'Lexicon').length, 7);
    assert.equal(kept.filter((r) => r.text === 'SAMPLE COPY').length, 0);
  });
  it('dropWatermarks keeps column headers repeated over every table of a two-column page (DGS 2026-12-17)', () => {
    const runs: Run[] = [];
    const line = (y: number, cells: [string, number][]) => { for (const [text, x] of cells) runs.push({ text, x, y, width: text.length * 4.5 }); };
    for (const y of [700, 560]) line(y, [['Course', 70], ['Description', 140], ['Attempted', 242], ['Earned', 288], ['Grade', 335], ['Points', 370]]);
    for (const y of [650, 520]) line(y, [['Attempted', 242], ['Earned', 288], ['GPA Units', 320], ['Points', 370]]);
    line(680, [['Attempted', 590], ['Earned', 637], ['GPA Units', 668], ['Points', 720]]);
    line(600, [['Attempted', 470], ['Earned', 525], ['Points', 620], ['GPA', 670]]);
    for (let k = 0; k < 4; k++) for (const x of [60, 300, 540]) runs.push({ text: 'SAMPLE COPY', x, y: 710 - 60 * k, width: 60 });
    const kept = dropWatermarks(runs);
    assert.equal(kept.filter((r) => r.text === 'Attempted').length, 6);
    assert.equal(kept.filter((r) => r.text === 'Points').length, 6);
    assert.equal(kept.filter((r) => r.text === 'SAMPLE COPY').length, 0);
  });
  it('repeatedHeaderColumns needs a group of headings repeated, not one word', () => {
    const runs = [
      run('Fall Semester 2031', 13, 650),
      run('ABCD-101', 13, 600), run('A', 99, 600), run('4.0', 128, 600), run('Sample Course', 152, 600),
      run('Term Units', 13, 566), run('Term Units', 85, 566), run('Term', 157, 566), run('GPA', 181, 566), run('Term', 219, 566), run('Grade', 243, 566), run('Term', 286, 566),
      run('Attempted', 13, 556), run('Earned', 94, 556), run('Units', 161, 556), run('Points', 224, 556), run('GPA', 286, 556),
      run('ABCD-102', 13, 476), run('B', 99, 476), run('4.0', 128, 476), run('Sample Networks', 152, 476),
    ];
    assert.equal(repeatedHeaderColumns(runs), undefined);
  });
});

describe('the second look: page images against the readings (2026-12-09)', () => {
  it('a title printed after the values keeps a lone "a"', () => {
    assert.deepEqual(rows(['EXAMPLE STATE UNIVERSITY', 'OFFICIAL ACADEMIC TRANSCRIPT', 'Spring Semester 2031   (01-10-2031 to 05-12-2031)', 'ABCD-101   A   4.0   Writing a Sample Paper', 'Term Units   Term Units   Term GPA   Term Grade   Term', ...FILLER]), ['ABCD 101 | Writing a Sample Paper | 4 | A | spring 2031']);
  });
  it('a title centred over its row: the line above when the row’s own cell starts mid-phrase (a colon there is the title’s), the line below when it ends on a joining word', () => {
    assert.deepEqual(
      rows(['SAMPLE TECH UNIVERSITY', 'Major: Sample Science', 'Course Code   Course Title   Credit   Grade', 'Fall 2031', 'Sample Thinking: Sample Solutions', 'ABCD1701   in Product and Sample Design   2   A', 'ABCD1702   Sample Course Two   3   B', 'Introduction to the Sample Thought', 'ABCD1016   and the Sample System of   5   A', 'Sample Studies with Long Words', 'ABCD1030   Sample Course Four   2   A-', 'Sample Thinking: Shared Ideas', 'ABCD1777   3   A', 'and Sample Applications', ...FILLER]),
      [
        'ABCD 1701 | Sample Thinking: Sample Solutions in Product and Sample Design | 2 | A | fall 2031',
        'ABCD 1702 | Sample Course Two | 3 | B | fall 2031',
        'ABCD 1016 | Introduction to the Sample Thought and the Sample System of Sample Studies with Long Words | 5 | A | fall 2031',
        'ABCD 1030 | Sample Course Four | 2 | A- | fall 2031',
        'ABCD 1777 | Sample Thinking: Shared Ideas and Sample Applications | 3 | A | fall 2031',
      ],
    );
  });
  it('a finished record’s own "Date of Graduation", with no graduate degree named, is the bachelor’s conferral', () => {
    const p = parseExternalTranscript(['SAMPLE NORTHERN UNIVERSITY', 'Date of Enrollment: August 2027   Date of Graduation: July 2031', 'Course Title   Credit   Score', 'Academic Year 2030-2031 Semester 2', 'Sample Course One   3   88', 'Sample Course Two   2   91', ...FILLER]);
    assert.equal(p.bachelorsConferredOn, '2031-07-15');
    const q = parseExternalTranscript(['SAMPLE NORTHERN UNIVERSITY', 'Degree Candidate: Master', 'Date of Graduation: July 2031', 'Course Title   Credit   Score', 'Academic Year 2030-2031 Semester 2', 'Sample Course One   3   88', ...FILLER]);
    assert.equal(q.bachelorsConferredOn, undefined, 'a master’s record’s graduation is not the bachelor’s');
  });
  it('a marks memo’s "Name of the College :" field is never the university', () => {
    const p = parseExternalTranscript(['SAMPLE TECHNOLOGICAL UNIVERSITY SAMPLECITY', 'Name of the College : 08-S A M P,SAMPLECITY', 'Fall 2031', 'ABCD 101   Sample Course One   3.0   A', 'ABCD 102   Sample Course Two   3.0   B', ...FILLER]);
    assert.doesNotMatch(p.university ?? '', /Name of the College/);
  });
  it('OCR’s reading of a Roman numeral closing a title is the numeral', () => {
    const lines = ['SAMPLE STATE UNIVERSITY', 'Fall 2031', 'ABCD 103   Sample Program lll   2.0   A', 'ABCD 104   Sample Course 1   3.0   A', ...FILLER];
    const p = parseExternalTranscript(lines, lines.map(() => 90));
    assert.deepEqual(p.courses.map((c) => c.title), ['Sample Program III', 'Sample Course 1']);
    assert.equal(parseExternalTranscript(lines).courses[0]!.title, 'Sample Program lll', 'a text layer is read as printed');
  });
});

describe('a ruled grid read by OCR (2026-12-09)', () => {
  const header = 'Undergraduate Academic Transcript Of Sample South University';
  it('a bare term number after the year is the term: "Academic Year 2030-2031 2 Term" is the spring', () => {
    const lines = [header, 'Course   Category   Credit   Score', 'Academic Year 2030-2031 1 Term', 'Sample English One   RC   3   93', 'Academic Year 2030-2031 2 Term', 'Sample Health Education   RC   1   84', ...FILLER];
    assert.deepEqual(parseExternalTranscript(lines).courses.map((c) => `${c.season} ${c.year}`), ['fall 2030', 'spring 2031']);
  });
  it('an OCR’d header keeps its columns through noise words ("Course Te", "=,")', () => {
    const lines = [header, 'Course Te   Category Credit   Score', 'Academic Year 2030-2031 1 Term', 'Sample English One   RC   3   93', 'Sample Circuits Course   RC   4   97', ...FILLER];
    assert.equal(parseExternalTranscript(lines, lines.map(() => 60)).courses.length, 2);
  });
});

describe('a season the reader could not read (2026-12-09)', () => {
  it('is asked for in the preview, never filled in as Fall, and the row waits for it', () => {
    const row = previewRowOf({ courseId: 'ABCD 101', title: 'Sample Course', credits: 3, grade: 'A', year: 2031 } as Parameters<typeof previewRowOf>[0], 'bachelors');
    assert.equal(row.seasonUnread, true);
    assert.equal(readyToAdd(row), false);
    assert.equal(readyToAdd({ ...row, seasonUnread: undefined }), true);
    assert.equal(previewRowOf({ courseId: 'ABCD 102', title: 'Sample Course', credits: 3, grade: 'A', season: 'spring', year: 2031 } as Parameters<typeof previewRowOf>[0], 'bachelors').seasonUnread, undefined);
  });
  // RT-106 (red-team 2026-12-10): a row held back only by its unread semester named nothing
  // ("ABCD 101 needs ;") and sent the cursor to its year box.
  it('is named in what the row still needs, so the hint and Add name it (RT-106)', () => {
    const row = previewRowOf({ courseId: 'ABCD 101', title: 'Sample Course', credits: 3, grade: 'A', year: 2031 } as Parameters<typeof previewRowOf>[0], 'bachelors');
    assert.deepEqual(missingOf(row), ['a semester']);
    assert.deepEqual(missingOf({ ...row, seasonUnread: undefined }), []);
    assert.deepEqual(missingOf({ ...row, year: undefined }), ['a semester', 'a year']);
  });
});

describe('a scan’s code-less row put back in its cells (2026-12-09)', () => {
  const head = ['Undergraduate Academic Transcript Of Sample South University', 'Course   Category   Credit   Score   Course   Category   Credit   Score', 'Academic Year 2030-2031 1 Term'];
  const read = (row: string) => {
    const lines = [...head, row, ...FILLER];
    return parseExternalTranscript(lines, lines.map(() => 60)).courses.map((c) => `${c.title} | ${c.credits} | ${c.grade ?? c.rawGrade}${c.ocrRead?.credits ? ` (read ${c.ocrRead.credits})` : ''}${c.lowConfidence ? ' ⚠' : ''}`);
  };
  it('a stray mark cell at its end goes; a credit and a mark joined by one space are two cells', () => {
    assert.deepEqual(read('Sample Education And Foundation   RC  3  81   i'), ['Sample Education And Foundation | 3 | 81 ⚠']);
  });
  it('a credit value whose decimal point the scan lost is the half-credit, shown beside the reading and flagged', () => {
    assert.deepEqual(read('Sample Mathematics Two   rc   55 86'), ['Sample Mathematics Two | 5.5 | 86 (read 55) ⚠']);
  });
  it('a text layer is read as printed', () => {
    const lines = [...head, 'Sample Mathematics Two   RC   55   86', ...FILLER];
    assert.equal(parseExternalTranscript(lines).courses[0]?.credits, 55);
  });
});

describe('a remark in a column of its own after a title printed after the values (DGS 2026-12-09)', () => {
  // Rows run "CODE   GRADE   UNITS   TITLE"; a note printed far to the right
  // of a few reads as one more cell after the title's. Invented lines.
  const HEAD = ['EXAMPLE STATE UNIVERSITY', 'OFFICIAL ACADEMIC TRANSCRIPT', 'Fall Semester 2031   (08-18-2031 to 12-11-2031)'];
  const PLAIN = ['ABCD-501   A   3.0   Sample Course One', 'ABCD-502   B+   3.0   Sample Course Two', 'ABCD-503   A-   3.0   Sample Course Three'];
  const BOX = ['Term Units   Term Units   Term GPA   Term Grade   Term', 'Attempted   Earned   Units   Points   GPA', '10.0   10.0   9.0   33.00   3.67'];
  const last = (lines: string[]) => rows([...HEAD, ...lines, ...BOX, ...FILLER]).at(-1);
  it('is no part of the title where the other rows print their title as one cell', () => {
    assert.deepEqual(rows([...HEAD, ...PLAIN, 'ABCD-590A   IP   1.0   Sample Research   Kept once in a sample series', ...BOX, ...FILLER]), [
      'ABCD 501 | Sample Course One | 3 | A | fall 2031',
      'ABCD 502 | Sample Course Two | 3 | B+ | fall 2031',
      'ABCD 503 | Sample Course Three | 3 | A- | fall 2031',
      'ABCD 590A | Sample Research | 1 | IP | fall 2031',
    ]);
  });
  it('stays in the title with too few rows to show the shape, a title cell ending on a joining word, or a cell that reads as no remark', () => {
    assert.equal(last([...PLAIN.slice(0, 2), 'ABCD-590A   IP   1.0   Sample Research   Kept once in a sample series']), 'ABCD 590A | Sample Research Kept once in a sample series | 1 | IP | fall 2031');
    assert.equal(last([...PLAIN, 'ABCD-591   A   3.0   Topics in   Sample Lighthouse Studies']), 'ABCD 591 | Topics in Sample Lighthouse Studies | 3 | A | fall 2031');
    assert.equal(last([...PLAIN, 'ABCD-592   A   3.0   Sample Studies   taken at the sample campus']), 'ABCD 592 | Sample Studies taken at the sample campus | 3 | A | fall 2031');
    assert.equal(last([...PLAIN, 'ABCD-593   A   3.0   Sample Studies   Seminar']), 'ABCD 593 | Sample Studies Seminar | 3 | A | fall 2031');
  });
  it('stays in the title where as many rows print two cells as one', () => {
    const two = ['ABCD-501   A   3.0   Sample Course   One Of Two', 'ABCD-502   B+   3.0   Sample Course   Two Of Two', 'ABCD-503   A-   3.0   Sample Course Three', 'ABCD-504   A   3.0   Sample Course Four', 'ABCD-505   A   3.0   Sample Course Five'];
    assert.equal(last([...two, 'ABCD-590A   IP   1.0   Sample Research   Kept once in a sample series']), 'ABCD 590A | Sample Research Kept once in a sample series | 1 | IP | fall 2031');
  });
  it('is left alone on a scan, where a word gap inside a title may read as a cell gap', () => {
    const lines = [...HEAD, ...PLAIN, 'ABCD-590A   IP   1.0   Sample Research   Kept once in a sample series', ...BOX, ...FILLER];
    assert.equal(parseExternalTranscript(lines, lines.map(() => 95)).courses.at(-1)?.title, 'Sample Research Kept once in a sample series');
  });
});
