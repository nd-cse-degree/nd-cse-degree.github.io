// A university's own conversions in the Universities tab (DGS 2026-12-05, for
// a university whose transcripts print a one-term course as 0.5 and a mark
// instead of a letter: "multiply 6 to the credit hours … use this table to
// convert from the mark to the letter grade"): `credit_factor` multiplies every
// printed credit, `grade_scale` turns a printed mark into a letter. The
// university, the courses and every table below are invented (FERPA;
// tests/README.md) — none is a real transcript's or a real university's key.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { gradeFromScale, gradeScaleText, isTransferMark, markNumber, parseGradeScale, type GradeBand } from '../src/data/grade-scale.ts';
import { parseUniversitiesTab } from '../src/data/parse.ts';
import type { SheetIssue } from '../src/data/types.ts';
import { universityCreditFactor, universityGradeScale, universityGradeScaleByLevel, universityTransferMark } from '../src/data/external.ts';
import { audit } from '../src/engine/audit.ts';
import { coursesNeedingDgsReview } from '../src/engine/review.ts';
import type { CourseEntry, Student } from '../src/engine/types.ts';
import { applyGradeScale, courseEntryOf, creditFactorNote, gradeScaleNote, levelGradeScaleNote, previewRowOf, setTransferRowsAside, transferMarkedNote } from '../src/ui/external-upload.ts';
import { parseExternalTranscript } from '../src/transcript/external.ts';
import { reviewRequestCourses } from '../src/ui/review-request.ts';
import { withoutGrades } from '../src/ui/results-page.ts';
import { buildRules } from './helpers.ts';

const TABLE = 'A 93-100; B 85-92; C 77-84; D 70-76; F below 70';
const scaleOf = (text: string): GradeBand[] => {
  const read = parseGradeScale(text);
  assert.ok('scale' in read, JSON.stringify(read));
  return read.scale;
};

describe('parseGradeScale — the grade_scale cell', () => {
  it('reads one range per letter, separated by semicolons, commas or line breaks', () => {
    assert.deepEqual(
      scaleOf(TABLE).map((b) => [b.written, b.letter, b.low, b.high, b.belowHigh ?? false]),
      [['A', 'A', 93, 100, false], ['B', 'B', 85, 92, false], ['C', 'C', 77, 84, false], ['D', 'D', 70, 76, false], ['F', 'F', -Infinity, 70, true]],
    );
    assert.equal(scaleOf('A+ 95–100%, A 90-94, B 80 - 89\nF 0-79').length, 4);
    assert.equal(scaleOf('a: 91-100; f under 91').length, 2);
  });
  it('a range written highest first or with a tilde, as a key prints it, and one mark alone (DGS 2026-12-05)', () => {
    const scale = scaleOf('A 100~93; B 92-85; C 84～77; D 71; F below 71');
    assert.deepEqual(scale.map((b) => [b.written, b.low, b.high]), [['A', 93, 100], ['B', 85, 92], ['C', 77, 84], ['D', 71, 71], ['F', -Infinity, 71]]);
    assert.deepEqual(['93', '85', '71', '72', '70.5'].map((m) => gradeFromScale(scale, m)), ['A', 'B', 'D', undefined, 'F']);
    assert.equal(gradeScaleText(scale), 'A 93–100, B 85–92, C 77–84, D 71, F below 71');
    assert.ok('problem' in parseGradeScale('D 71; F 71-80'), 'one mark shared by two letters is still refused');
  });
  it('a letter the app has no grade for is read as the import reads it printed: A+ as A, D+ and D- as D', () => {
    assert.deepEqual(scaleOf('A+ 95-100; D+ 60-64; D- 55-59').map((b) => b.letter), ['A', 'D', 'D']);
    assert.deepEqual(scaleOf('A+ 95-100; D+ 60-64; D- 55-59').map((b) => b.written), ['A+', 'D+', 'D-']);
  });
  it('refuses what it cannot read, and two ranges that share a mark — never a guessed letter', () => {
    for (const [text, problem] of [
      ['', /no ranges/],
      ['A ninety to a hundred', /is not a letter and a range of marks/],
      ['E 50-59', /“E” in “E 50-59” is not a letter grade/],
      ['A 91-100; B 81-91', /the ranges for A and B overlap/],
      ['F below 70; D below 75', /the ranges for F and D overlap/],
    ] as const) {
      const read = parseGradeScale(text);
      assert.ok('problem' in read && problem.test(read.problem), `${text}: ${JSON.stringify(read)}`);
    }
    assert.ok('scale' in parseGradeScale('F below 70; D 70-76'), '“below 70” ends where 70 begins');
  });
});

describe('gradeFromScale — a printed mark to a letter', () => {
  const scale = scaleOf(TABLE);
  it('the range the mark falls in, both ends included; "below" leaves its own number out', () => {
    assert.deepEqual(['100', '93', '92', '85', '84.5', '76', '70', '69', '0'].map((m) => gradeFromScale(scale, m)), ['A', 'A', 'B', 'B', undefined, 'D', 'D', 'F', 'F']);
  });
  it('reads the number of a mark however it is printed; a result that is not a mark gets nothing', () => {
    assert.deepEqual(['95%', '087', '91 HD', '94,5'].map(markNumber), [95, 87, 91, 94.5]);
    assert.equal(gradeFromScale(scaleOf('A 16-20; B 12-15; F below 12'), '16/20'), 'A');
    for (const m of ['PAS', 'WDN', 'Very Good', 'IP', '']) assert.equal(gradeFromScale(scale, m), undefined, m);
    assert.equal(gradeFromScale(undefined, '95'), undefined, 'no table, no letter');
  });
  it('prints the table for the preview’s note', () => {
    assert.equal(gradeScaleText(scale), 'A 93–100, B 85–92, C 77–84, D 70–76, F below 70');
  });
});

describe('the Universities tab’s credit_factor and grade_scale columns', () => {
  const tab = (rows: string) => `university,credit_system,credit_factor,grade_scale,notes\n${rows}`;
  it('reads both, and a sheet without the columns as before', () => {
    const issues: SheetIssue[] = [];
    const [row] = parseUniversitiesTab(tab(`Example Lakeside University,,6,"${TABLE}",\n`), issues);
    assert.deepEqual(issues, []);
    assert.equal(row?.creditFactor, 6);
    assert.equal(row?.gradeScale?.length, 5);
    assert.equal(parseUniversitiesTab(tab('X UNIVERSITY,semester,×2.5,,\n'), [])[0]?.creditFactor, 2.5, '“×2.5” is 2.5, beside semester');
    const old = parseUniversitiesTab('university,credit_system,notes\nX UNIVERSITY,quarter,\n', []);
    assert.equal(old[0]?.creditFactor, undefined);
    assert.equal(old[0]?.gradeScale, undefined);
  });
  it('a bad factor, a factor beside quarter or trimester, or a table it cannot read: an error, and the cell is ignored', () => {
    const issues: SheetIssue[] = [];
    const rows = parseUniversitiesTab(tab(`X UNIVERSITY,,six,,\nY UNIVERSITY,,60,,\nZ UNIVERSITY,quarter,6,,\nW UNIVERSITY,,,"A 91-100; B 85-95",\n`), issues);
    assert.deepEqual(rows.map((r) => [r.creditFactor, r.creditSystem, r.gradeScale]), [[undefined, undefined, undefined], [undefined, undefined, undefined], [undefined, 'quarter', undefined], [undefined, undefined, undefined]]);
    assert.deepEqual(issues.map((i) => [i.severity, i.row, i.column]), [['error', 2, 'credit_factor'], ['error', 3, 'credit_factor'], ['error', 4, 'credit_factor'], ['error', 5, 'grade_scale']]);
    assert.match(issues[0]!.message, /credit_factor must be a number above 0 and at most 12 .* Got 'six'\. That cell is ignored/);
    assert.match(issues[2]!.message, /credit_system says quarter and credit_factor says 6 — fill in only one of them\. credit_factor is ignored; quarter hours convert at the Graduate School’s factor\./);
    assert.match(issues[3]!.message, /grade_scale cannot be read — the ranges for A and B overlap/);
  });
  it('is found by the university name as the import reads it — never for a Notre Dame row', () => {
    const rules = buildRules({ universities: [{ university: 'Example Lakeside University', credit_factor: '6', grade_scale: TABLE }, { university: 'UNIVERSITY OF NOTRE DAME', credit_factor: '2', grade_scale: TABLE }] });
    assert.equal(universityCreditFactor(rules.universities, 'EXAMPLE LAKESIDE UNIVERSITY'), 6);
    assert.equal(universityGradeScale(rules.universities, 'Example Lakeside University', 'undergraduate')?.length, 5);
    assert.equal(universityGradeScale(rules.universities, 'Example Lakeside University', 'graduate')?.length, 5, 'one table for every level');
    assert.equal(universityCreditFactor(rules.universities, 'University of Notre Dame'), undefined);
    assert.equal(universityGradeScale(rules.universities, 'University of Notre Dame', 'graduate'), undefined);
    assert.equal(universityCreditFactor(rules.universities, 'Another University'), undefined);
  });
});

const LAKESIDE = 'Example Lakeside University';
const rules = buildRules({ universities: [{ university: LAKESIDE, credit_factor: '6', grade_scale: TABLE }] });
const course = (courseId: string, extra: Partial<CourseEntry> = {}): CourseEntry => ({
  courseId,
  title: 'Sample Data Models',
  credits: 0.5,
  term: { season: 'fall', year: 2024 },
  grade: 'A',
  origin: 'transfer',
  institution: LAKESIDE,
  degreeLevel: 'masters',
  ...extra,
});
const student = (courses: CourseEntry[]): Student => ({ schemaVersion: 1, program: 'phd', entryTerm: { season: 'fall', year: 2026 }, bachelorsAwarded: { season: 'spring', year: 2022 }, priorMs: 'completed', gpa: 3.6, milestones: {}, attestations: {}, courses });
const lineOf = (s: Student, courseId: string) => audit(s, rules, '2027-06-01').courseLines.find((l) => l.courseId === courseId)!.text;

describe('the engine: credits × the factor, and what the line says of a table letter', () => {
  it('a graduate course’s 0.5 counts 3 Notre Dame credits, said on its line; no “as printed” note', () => {
    const t = lineOf(student([course('INFOSCI 9105A', { transcriptMark: '95' })]), 'INFOSCI 9105A');
    assert.equal(t, 'waiting for the DGS — would count toward regular courses (3 cr) if approved (§5.2)');
  });
  it('a letter the table gives is the DGS’s reading; another letter is the student’s, and the line says what the table reads', () => {
    const s = student([course('INFOSCI 9105A', { transcriptMark: '95' }), course('INFOSCI 9240B', { title: 'Imaginary Networks', grade: 'A-', transcriptMark: '87', term: { season: 'spring', year: 2025 } })]);
    const report = audit(s, buildRules({ universities: [{ university: LAKESIDE, credit_factor: '6', grade_scale: TABLE }], external: [{ university: LAKESIDE, course_id: 'INFOSCI 9105A', course_title: 'Sample Data Models', transferable_PhD: 'yes', transferable_MSCSE: 'yes', is_cse: 'yes' }, { university: LAKESIDE, course_id: 'INFOSCI 9240B', course_title: 'Imaginary Networks', transferable_PhD: 'yes', transferable_MSCSE: 'yes', is_cse: 'yes' }] }), '2027-06-01');
    const counted = report.courseLines.find((l) => l.courseId === 'INFOSCI 9105A')!.text;
    assert.match(counted, /counts toward regular courses \(3 cr\)/);
    assert.match(counted, /counted as 3 ND credits at × 6, the DGS’s conversion for this university \(transcript shows 0\.5; §5\.2\)/);
    assert.match(counted, /the transcript’s mark “95” reads as A by the DGS’s table for this university/);
    assert.doesNotMatch(counted, /your own reading/);
    const differs = report.courseLines.find((l) => l.courseId === 'INFOSCI 9240B')!.text;
    assert.match(differs, /A- is your own reading of the transcript’s mark “87” — the DGS’s table for this university reads it as B; the DGS checks it against the B that §5\.2 requires/);
    // The printed results file names no grade (DGS 2026-11-22).
    const printed = withoutGrades(`${counted} ${differs}`);
    assert.doesNotMatch(printed, /“\d|reads as [A-F]|reads it as [A-F]|\bA-? is\b/);
  });
  it('without a table the line is the student’s reading, as before', () => {
    const t = audit(student([course('INFOSCI 9105A', { transcriptMark: '95' })]), buildRules({ universities: [{ university: LAKESIDE, credit_factor: '6' }], external: [{ university: LAKESIDE, course_id: 'INFOSCI 9105A', course_title: 'Sample Data Models', transferable_PhD: 'yes', transferable_MSCSE: 'yes', is_cse: 'yes' }] }), '2027-06-01').courseLines.find((l) => l.courseId === 'INFOSCI 9105A')!.text;
    assert.match(t, /A is your own reading of the transcript’s mark “95” — the DGS checks it against the B that §5\.2 requires/);
  });
  it('every course line carries its Notre Dame credits beside the printed ones, an undergraduate course’s too (DGS 2026-12-05)', () => {
    const s = student([course('INFOSCI 2105A', { title: 'Operating Systems', degreeLevel: 'bachelors', transcriptMark: '95' }), course('INFOSCI 9105A', { transcriptMark: '95' })]);
    const lines = audit(s, rules, '2027-06-01').courseLines;
    assert.deepEqual(
      lines.map((l) => [l.courseId, l.ndCredits, l.ndCreditsHow]),
      [['INFOSCI 2105A', 3, '× 6, the DGS’s conversion for this university'], ['INFOSCI 9105A', 3, '× 6, the DGS’s conversion for this university']],
    );
    // A quarter school's, by the Graduate School's factor; none where nothing converts.
    const quarter = buildRules({ universities: [{ university: LAKESIDE, credit_system: 'quarter' }] });
    assert.deepEqual(audit(student([course('INFOSCI 9105A', { credits: 4 })]), quarter, '2027-06-01').courseLines.map((l) => [l.ndCredits, l.ndCreditsHow]), [[2.64, 'quarter hours × 0.66']]);
    const semester = buildRules({ universities: [{ university: LAKESIDE, credit_system: 'semester' }] });
    assert.deepEqual(audit(student([course('INFOSCI 9105A', { credits: 3 })]), semester, '2027-06-01').courseLines.map((l) => l.ndCredits), [undefined]);
    // The DGS's fixed value for one course.
    const fixed = buildRules({ universities: [{ university: LAKESIDE, credit_factor: '6' }], external: [{ university: LAKESIDE, course_id: 'INFOSCI 9105A', course_title: 'Sample Data Models', transferable_PhD: 'yes', transferable_MSCSE: 'yes', is_cse: 'yes', nd_credits: '2' }] });
    assert.deepEqual(audit(student([course('INFOSCI 9105A')]), fixed, '2027-06-01').courseLines.map((l) => [l.ndCredits, l.ndCreditsHow]), [[2, 'the DGS’s value for this course']]);
  });
  it('the review request shows an undergraduate course’s credits converted too, though they count nothing', () => {
    const s = student([course('INFOSCI 2105A', { title: 'Operating Systems', degreeLevel: 'bachelors', transcriptMark: '95' })]);
    const pending = coursesNeedingDgsReview(s, rules);
    const { external } = reviewRequestCourses(pending, () => undefined);
    assert.deepEqual(external.map((c) => [c.courseId, c.credits, c.ndCredits]), [['INFOSCI 2105A', 0.5, 3]]);
  });
});

describe('the import preview', () => {
  type Row = Parameters<typeof applyGradeScale>[0][number];
  const row = (rawGrade: string | undefined, grade: Row['grade'] = ''): Row =>
    ({ include: true, courseId: 'INFOSCI 2105A', title: 'Sample Data Models', credits: 0.5, grade, ...(rawGrade !== undefined ? { rawGrade } : {}), season: 'fall', year: 2030, level: 'undergraduate', levelSource: 'slot' }) as Row;
  it('fills in each letter the table gives, and leaves the rest for the student', () => {
    const rows = [row('95'), row('71'), row('PAS'), row(undefined, 'B'), row('105')];
    applyGradeScale(rows, scaleOf(TABLE));
    assert.deepEqual(rows.map((r) => [r.grade, r.gradeFromScale ?? false]), [['A', true], ['D', true], ['', false], ['B', false], ['', false]]);
    // The record keeps the mark as printed beside the letter.
    const entry = courseEntryOf(rows[0]!, { slot: 'bachelors' }, LAKESIDE);
    assert.equal(entry.grade, 'A');
    assert.equal(entry.transcriptMark, '95');
  });
  it('converts a numeric mark with a single raised resit sign and retains that sign on save', () => {
    const scale = scaleOf(TABLE);
    for (const mark of ['87*', '87°', '87†']) {
      const r = row(mark);
      applyGradeScale([r], scale);
      const entry = courseEntryOf(r, { slot: 'bachelors' }, LAKESIDE);
      assert.deepEqual([entry.grade, entry.transcriptMark], ['B', mark]);
      applyGradeScale([r], undefined);
      assert.equal(r.grade, '');
    }
    for (const mark of ['*87', '87**', '87°1', '87+', '87?', 'A*']) assert.equal(gradeFromScale(scale, mark), undefined);
  });
  it('follows the university: another name’s table, or none, replaces the letters a table gave', () => {
    const rows = [row('95'), row('87', 'B+')];
    applyGradeScale(rows, scaleOf(TABLE));
    applyGradeScale(rows, scaleOf('A 80-100; F below 80'));
    assert.deepEqual(rows.map((r) => r.grade), ['A', 'B+'], 'the student’s own letter stays');
    applyGradeScale(rows, undefined);
    assert.deepEqual(rows.map((r) => r.grade), ['', 'B+']);
  });
  it('says what the factor and the table do (W-CL690, W-CL691)', () => {
    assert.equal(creditFactorNote(LAKESIDE, 6, 0.5), 'Each credit on this transcript is 6 Notre Dame credits — the DGS’s conversion for Example Lakeside University: a 0.5-credit course is 3 Notre Dame credits.');
    assert.match(creditFactorNote(LAKESIDE, 6, 0), /: a 1-credit course is 6 Notre Dame credits\.$/, 'never a 0-credit example');
    assert.equal(
      gradeScaleNote(LAKESIDE, scaleOf(TABLE)),
      'Each mark is read as a letter by the DGS’s table for Example Lakeside University (A 93–100, B 85–92, C 77–84, D 70–76, F below 70); the mark is shown beside its letter. A mark the table does not cover is left for you to choose.',
    );
  });
});

// A university whose graduate transcripts print another key than its
// undergraduate ones (DGS 2026-12-07: "Treat XJTU's BS and MS differently.
// They should take different letter grades."): `graduate_grade_scale` is the
// table of a course taken as a graduate student. Both tables are invented, and
// so is the decimal rule's table: each range reaching up to the next one ("B
// 76-87.9"), so a mark with a decimal reads by the range below it (the DGS's
// answer for that university: "Range below").
describe('graduate_grade_scale — a table for courses taken as a graduate student (DGS 2026-12-07)', () => {
  const GRADUATE = 'A 88-100; B 76-87.9; C 64-75.9; F below 64';
  const HARBOUR = 'Example Harbour University';
  const tab = (rows: string) => `university,credit_system,credit_factor,grade_scale,graduate_grade_scale,notes\n${rows}`;
  const split = buildRules({ universities: [{ university: HARBOUR, grade_scale: TABLE, graduate_grade_scale: GRADUATE }] });
  it('is read beside grade_scale; one it cannot read is an error, and the cell is ignored', () => {
    const issues: SheetIssue[] = [];
    const rows = parseUniversitiesTab(tab(`${HARBOUR},,,"${TABLE}","${GRADUATE}",\nY UNIVERSITY,,,,"A 90-100; B 80-95",\n`), issues);
    assert.equal(rows[0]?.gradeScale?.length, 5);
    assert.equal(rows[0]?.graduateGradeScale?.length, 4);
    assert.equal(rows[1]?.graduateGradeScale, undefined);
    assert.deepEqual(issues.map((i) => [i.severity, i.row, i.column]), [['error', 3, 'graduate_grade_scale']]);
    assert.match(issues[0]!.message, /graduate_grade_scale cannot be read — the ranges for A and B overlap, so a mark in both would have two letters\. .* That cell is ignored \(a mark from Y UNIVERSITY on a course taken as a graduate student is read by its grade_scale, as before\)\./);
  });
  it('a graduate course reads by it, an undergraduate one by grade_scale; with none, both by grade_scale', () => {
    assert.deepEqual(['undergraduate', 'graduate'].map((lv) => gradeFromScale(universityGradeScale(split.universities, 'EXAMPLE HARBOUR UNIVERSITY', lv as 'graduate'), '90')), ['B', 'A']);
    assert.equal(universityGradeScaleByLevel(split.universities, HARBOUR), true);
    assert.equal(universityGradeScaleByLevel(rules.universities, LAKESIDE), false);
    const gradOnly = buildRules({ universities: [{ university: HARBOUR, graduate_grade_scale: GRADUATE }] });
    assert.equal(universityGradeScale(gradOnly.universities, HARBOUR, 'undergraduate'), undefined, 'no undergraduate table: the student reads the mark');
  });
  it('the range below: a decimal mark between two whole-number ranges is read by the lower one once the range reaches up to the next', () => {
    const scale = scaleOf(GRADUATE);
    assert.deepEqual(['87.6', '75.5', '63.9', '88'].map((m) => gradeFromScale(scale, m)), ['B', 'C', 'F', 'A']);
    assert.equal(gradeFromScale(scaleOf('A 88-100; B 76-87; C 64-75; F below 64'), '87.6'), undefined, 'whole-number ranges leave it for the student');
  });
  type Row = Parameters<typeof applyGradeScale>[0][number];
  const row = (rawGrade: string, level: Row['level'], grade: Row['grade'] = ''): Row =>
    ({ include: true, courseId: 'N/A', title: 'Sample Harbour Signals', credits: 2, grade, rawGrade, season: 'fall', year: 2031, level, levelSource: 'slot' }) as Row;
  const scales = (level: Row['level']) => universityGradeScale(split.universities, HARBOUR, level);
  it('the import gives each row the letter of its level’s table, and moves it when “Taken as” changes', () => {
    const rows = [row('90', 'graduate'), row('90', 'undergraduate'), row('75.5', 'graduate'), row('90', 'graduate', 'B+')];
    applyGradeScale(rows, scales);
    assert.deepEqual(rows.map((r) => [r.grade, r.gradeFromScale ?? false]), [['A', true], ['B', true], ['C', true], ['B+', false]]);
    rows[0]!.level = 'undergraduate';
    applyGradeScale([rows[0]!], scales);
    assert.equal(rows[0]!.grade, 'B');
    rows[3]!.level = 'undergraduate';
    applyGradeScale([rows[3]!], scales);
    assert.equal(rows[3]!.grade, 'B+', 'the student’s own letter stays');
  });
  it('the preview says which table is whose (W-CL707, W-CL708)', () => {
    assert.equal(
      levelGradeScaleNote(HARBOUR, { graduate: scaleOf(GRADUATE) }),
      'Each mark is read as a letter by the DGS’s table for courses taken as a graduate student at Example Harbour University (A 88–100, B 76–87.9, C 64–75.9, F below 64); the mark is shown beside its letter, and the letter follows “Taken as” if you change it. A mark the table does not cover is left for you to choose.',
    );
    assert.equal(
      levelGradeScaleNote(HARBOUR, { graduate: scaleOf(GRADUATE), undergraduate: scaleOf(TABLE) }),
      'Each mark is read as a letter by the DGS’s tables for Example Harbour University: for courses taken as a graduate student, A 88–100, B 76–87.9, C 64–75.9, F below 64; as an undergraduate, A 93–100, B 85–92, C 77–84, D 70–76, F below 70. The mark is shown beside its letter, and the letter follows “Taken as” if you change it. A mark a table does not cover is left for you to choose.',
    );
  });
  it('the course line reads a graduate course’s mark by the graduate table', () => {
    const external = [{ university: HARBOUR, course_id: 'N/A', course_title: 'Sample Harbour Signals', transferable_PhD: 'yes', transferable_MSCSE: 'yes', is_cse: 'yes' }, { university: HARBOUR, course_id: 'N/A', course_title: 'Sample Lantern Basics', transferable_PhD: 'no', transferable_MSCSE: 'no', is_cse: 'yes' }];
    const r = buildRules({ universities: [{ university: HARBOUR, grade_scale: TABLE, graduate_grade_scale: GRADUATE }], external });
    const s = student([
      course('N/A', { title: 'Sample Harbour Signals', institution: HARBOUR, credits: 3, grade: 'A', transcriptMark: '90' }),
      course('N/A', { title: 'Sample Lantern Basics', institution: HARBOUR, credits: 3, grade: 'B', transcriptMark: '90', degreeLevel: 'bachelors', term: { season: 'fall', year: 2020 } }),
    ]);
    const lines = audit(s, r, '2027-06-01').courseLines;
    const textOf = (i: number) => lines.find((l) => l.entryIndex === i)?.text ?? JSON.stringify(lines);
    assert.match(textOf(0), /the transcript’s mark “90” reads as A by the DGS’s table for this university/);
    // (The undergraduate table gives 90 a B — the graduate course's A above is the graduate table's.)
    assert.match(textOf(1), /^not counted — taken as an undergraduate \(§5\.2\)/);
  });
});

// A word the transcript prints as a course's result, given its letter by the
// table (DGS 2026-12-07: "3.0 is B, 2.0 is C", for the word grades a
// university prints beside its marks): the word in quotes. The table and the
// words are invented, or the generic vocabulary of a grade key.
describe('a grade table’s quoted words (DGS 2026-12-07)', () => {
  const WORDS = 'A 90-100; B 80-89.9; F below 80; A "Excellent"; B “良”; C \'Fair\'';
  it('reads a letter and a word in quotes — straight, curly or single — beside the ranges', () => {
    const scale = scaleOf(WORDS);
    assert.deepEqual(scale.filter((b) => b.word !== undefined).map((b) => [b.written, b.word]), [['A', 'Excellent'], ['B', '良'], ['C', 'Fair']]);
    assert.equal(gradeScaleText(scale), 'A 90–100, B 80–89.9, F below 80, A “Excellent”, B “良”, C “Fair”');
  });
  it('gives the printed word its letter, case and spacing aside; any other word nothing', () => {
    const scale = scaleOf(WORDS);
    assert.deepEqual(['良', 'excellent', ' FAIR ', 'Good', '通过', '95', '85.5'].map((m) => gradeFromScale(scale, m)), ['B', 'A', 'C', undefined, undefined, 'A', 'B']);
  });
  it('refuses a word given two letters, and a word with a digit or no quotes reads as a bad range', () => {
    assert.match((parseGradeScale('A "Pass"; B "pass"') as { problem: string }).problem, /“Pass” is given two letters/);
    assert.match((parseGradeScale('B "Grade 2"') as { problem: string }).problem, /is not a letter and a range of marks .* the word in quotes: B "Good"/);
    assert.ok('problem' in parseGradeScale('A ninety to a hundred'), 'words without quotes are still no entry');
  });
  it('comes through the published CSV, its quotes doubled, and the import fills the letter in', () => {
    const issues: SheetIssue[] = [];
    const csv = 'university,credit_system,credit_factor,grade_scale,graduate_grade_scale,notes\nExample Harbour University,,,,"A 90-100; F below 90; B ""Good""; C ""Average""",\n';
    const [row] = parseUniversitiesTab(csv, issues);
    assert.deepEqual(issues, []);
    assert.deepEqual(row?.graduateGradeScale?.map((b) => b.word ?? `${b.low}`), ['90', '-Infinity', 'Good', 'Average']);
    type Row = Parameters<typeof applyGradeScale>[0][number];
    const rows = (['Good', 'Average', 'Pass'] as const).map((rawGrade) => ({ include: true, courseId: 'N/A', title: 'Sample Kite Studies', credits: 2, grade: '', rawGrade, season: 'fall', year: 2031, level: 'graduate', levelSource: 'slot' }) as Row);
    applyGradeScale(rows, row?.graduateGradeScale);
    assert.deepEqual(rows.map((r) => [r.grade, r.gradeFromScale ?? false]), [['B', true], ['C', true], ['', false]]);
  });
});

// Grades between two of the app's letters, and results that are no letter
// (DGS 2026-12-28, for UW–Madison: "Add grade conversion so that the grades are
// imported correctly"). The table is the one the Universities tab holds: each
// mark is on the registrar's public transcript key
// (https://kb.wisc.edu/registrar/102294 — AB is 3.5, BC is 2.5, DR is
// Dropped). Every course, term and credit below is invented.
describe('a table for grades between two letters, and for results that are no letter (DGS 2026-12-28)', () => {
  const MADISON = 'University of Wisconsin–Madison';
  const BETWEEN = 'B+ "AB"; C+ "BC"; S "SD"; U "UD"; U "N"; W "DR"';
  it('a word may be read as S, U, I, W or V; a range of marks may not, nor may a word be “in progress”', () => {
    const scale = scaleOf(`${BETWEEN}; I "IN"; V "AU"`);
    assert.deepEqual(scale.map((b) => [b.word, b.letter, b.written]), [['AB', 'B+', 'B+'], ['BC', 'C+', 'C+'], ['SD', 'S', 'S'], ['UD', 'U', 'U'], ['N', 'U', 'U'], ['DR', 'W', 'W'], ['IN', 'I', 'I'], ['AU', 'V', 'V']]);
    assert.equal(gradeScaleText(scaleOf(BETWEEN)), 'B+ “AB”, C+ “BC”, S “SD”, U “UD”, U “N”, W “DR”');
    // Separated by commas or line breaks, and with curly quotes, as a letter's.
    for (const text of ['B+ "AB", W "DR", S "SD"', 'B+ “AB”\nw “DR”\ns “SD”']) assert.deepEqual(scaleOf(text).map((b) => [b.letter, b.word]), [['B+', 'AB'], ['W', 'DR'], ['S', 'SD']], text);
    assert.match((parseGradeScale('W 0-10') as { problem: string }).problem, /“W 0-10” is not a letter and a range of marks/);
    assert.match((parseGradeScale('IP "P"') as { problem: string }).problem, /“IP "P"” is not a letter and a range of marks .* W "DR" for a dropped course, or TR "T" for transfer credit/);
    for (const [text, letter] of [['S+ "SD"', 'S+'], ['W- "DR"', 'W-'], ['E "Poor"', 'E']] as const) assert.equal((parseGradeScale(text) as { problem: string }).problem, `“${letter}” in “${text}” is not a grade a word can have (A+ to D-, F, S, U, I, W or V, or TR for transfer credit)`);
  });
  const parsed = parseExternalTranscript([
    'UNIVERSITY OF WISCONSIN-MADISON',
    'Fall 2023-2024',
    'Course   Title   Credits   Grade   Points',
    'COMP SCI 701   IMAGINARY COMPILERS   3.00   AB   10.500',
    'COMP SCI 702   PRETEND NETWORKS   3.00   BC   7.500',
    'COMP SCI 703   SAMPLE QUEUES   3.00   A   12.000',
    'COMP SCI 704   MADE-UP LOGIC   3.00   DR   0.000',
    'Spring 2023-2024',
    'Course   Title   Credits   Grade   Points',
    'COMP SCI 705   INVENTED GRAPHS   3.00   SD   0.000',
    'COMP SCI 706   FICTIONAL CACHES   3.00   UD   0.000',
    'COMP SCI 707   PRACTICE SEMINAR   1.00   N   0.000',
    'COMP SCI 708   UNREAL PROOFS   3.00   NW   0.000',
  ]);
  const external = ['701', '702', '704'].map((n) => ({ university: MADISON, course_id: `COMP SCI ${n}`, course_title: parsed.courses.find((c) => c.courseId.endsWith(n))!.title!, transferable_PhD: 'yes', transferable_MSCSE: 'yes', is_cse: 'yes' }));
  const madison = buildRules({ universities: [{ university: MADISON, credit_system: 'semester', grade_scale: BETWEEN }], external });
  for (const slot of ['bachelors', 'masters'] as const) {
    it(`the import fills in each grade of the table on a ${slot === 'bachelors' ? 'bachelor’s' : 'master’s'} transcript, the printed one kept beside it`, () => {
      assert.equal(parsed.university, MADISON, 'the name the reader takes finds the row');
      const rows = parsed.courses.map((c) => previewRowOf(c, slot));
      assert.deepEqual(rows.map((r) => r.grade), ['', '', 'A', '', '', '', '', ''], 'without the table every one but the A is left to the student');
      applyGradeScale(rows, (level) => universityGradeScale(madison.universities, parsed.university, level));
      assert.deepEqual(rows.map((r) => [r.rawGrade, r.grade, r.gradeFromScale ?? false]), [['AB', 'B+', true], ['BC', 'C+', true], [undefined, 'A', false], ['DR', 'W', true], ['SD', 'S', true], ['UD', 'U', true], ['N', 'U', true], ['NW', '', false]]);
      const entry = courseEntryOf(rows[0]!, { slot }, MADISON);
      assert.deepEqual([entry.grade, entry.transcriptMark], ['B+', 'AB']);
    });
  }
  it('in the results an AB can transfer, a BC is below the B of §5.2, and a dropped course earns nothing', () => {
    const rows = parsed.courses.map((c) => previewRowOf(c, 'masters'));
    applyGradeScale(rows, (level) => universityGradeScale(madison.universities, MADISON, level));
    const courses = rows.filter((r) => ['701', '702', '704'].some((n) => r.courseId.endsWith(n))).map((r) => courseEntryOf(r, { slot: 'masters' }, MADISON));
    const s = { ...student(courses), priorMs: 'completed' as const };
    const text = (n: string) => audit(s, madison, '2027-06-01').courseLines.find((l) => l.courseId === `COMP SCI ${n}`)!.text;
    assert.match(text('701'), /counts toward regular courses \(3 cr\).*the transcript’s mark “AB” reads as B\+ by the DGS’s table for this university/);
    assert.match(text('702'), /^not counted — grade below B \(§5\.2\)/);
    assert.match(text('704'), /withdrawn \(W\) — earns no credit/);
    // Where the sheet has no answer yet, the review request asks about the AB alone.
    const unreviewed = buildRules({ universities: [{ university: MADISON, credit_system: 'semester', grade_scale: BETWEEN }] });
    assert.deepEqual(reviewRequestCourses(coursesNeedingDgsReview(s, unreviewed), () => undefined).external.map((c) => c.courseId), ['COMP SCI 701']);
    // Which of the two letters an in-between grade takes changes no result: A- and B+ both reach the B, B- and C+ neither.
    const other = (grade: 'A-' | 'B-', n: string) => audit({ ...s, courses: courses.map((c) => (c.courseId.endsWith(n) ? { ...c, grade } : c)) }, madison, '2027-06-01').requirements.map((r) => [r.id, r.status]);
    const asIs = audit(s, madison, '2027-06-01').requirements.map((r) => [r.id, r.status]);
    assert.deepEqual(other('A-', '701'), asIs);
    assert.deepEqual(other('B-', '702'), asIs);
  });

  // T and TI on that key are no grades: Transfer Credit Awarded, and Transfer in
  // Progress. The registrar lists credit from other schools and from exams with a T.
  const TRANSFERRED = `${BETWEEN}; TR "T"; TR "TI"`;
  it('TR gives a word no letter: it marks credit from another school or an exam', () => {
    const scale = scaleOf(TRANSFERRED);
    assert.deepEqual(scale.slice(-2).map((b) => [b.word, b.letter, b.written, b.transfer]), [['T', undefined, 'TR', true], ['TI', undefined, 'TR', true]]);
    assert.deepEqual(['T', ' t ', 'TI', 'AB', 'TT', '', undefined].map((m) => isTransferMark(scale, m)), [true, true, true, false, false, false, false]);
    assert.equal(isTransferMark(undefined, 'T'), false);
    assert.equal(gradeFromScale(scale, 'T'), undefined, 'no letter is made up for it');
    assert.equal(gradeScaleText(scale), gradeScaleText(scaleOf(BETWEEN)), 'the note on the letters does not list it');
    assert.deepEqual(scaleOf('W "DR", TR "T", B+ "AB"\ntr “TI”').map((b) => b.word), ['DR', 'T', 'AB', 'TI'], 'separated as the other entries are');
    assert.match((parseGradeScale('TR 0-10') as { problem: string }).problem, /“TR 0-10” is not a letter and a range of marks/);
    assert.match((parseGradeScale('TR+ "T"') as { problem: string }).problem, /“TR\+” in “TR\+ "T"” is not a grade a word can have/);
    assert.match((parseGradeScale('W "T"; TR "t"') as { problem: string }).problem, /“T” is given two letters/);
  });
  it('its rows leave the preview, wherever the table stands, and come back for a university whose table does not mark them', () => {
    const MILWAUKEE = 'University of Wisconsin–Milwaukee';
    const rules = buildRules({ universities: [{ university: MADISON, grade_scale: TRANSFERRED }, { university: MILWAUKEE, grade_scale: BETWEEN }, { university: 'Example Harbour University', grade_scale: 'A 90-100; F below 90', graduate_grade_scale: 'A 80-100; F below 80; TR "XC"' }] });
    const marks = (university: string, mark: string) => universityTransferMark(rules.universities, university, mark);
    assert.deepEqual([marks(MADISON, 'T'), marks(MILWAUKEE, 'T'), marks('University of Wisconsin', 'T'), marks('Example Harbour University', 'XC'), marks('University of Notre Dame', 'T')], [true, false, false, true, false]);
    type Preview = Parameters<typeof setTransferRowsAside>[0];
    const row = (courseId: string, rawGrade?: string) => ({ include: true, courseId, title: 'Sample Title', credits: 3, grade: rawGrade === undefined ? 'A' : '', ...(rawGrade !== undefined ? { rawGrade } : {}), season: 'fall', year: 2031, level: 'undergraduate', levelSource: 'slot' }) as Preview['rows'][number];
    const read = [row('MATH 790', 'T'), row('COMP SCI 701', 'AB'), row('PHYSICS 791', 'TI'), row('COMP SCI 703')];
    const p: Preview = { university: 'University of Wisconsin', rows: [...read], allRows: read };
    const shown = () => p.rows.map((r) => r.courseId);
    setTransferRowsAside(p, rules);
    assert.deepEqual([shown(), p.transferRows], [read.map((r) => r.courseId), undefined], 'the system alone has no table');
    p.rows.push({ ...row('TYPED 100'), manual: true });
    p.university = MADISON;
    for (const again of [1, 2]) {
      setTransferRowsAside(p, rules);
      assert.deepEqual([shown(), p.transferRows?.map((r) => r.courseId)], [['COMP SCI 701', 'COMP SCI 703', 'TYPED 100'], ['MATH 790', 'PHYSICS 791']], `run ${again}`);
    }
    assert.equal(p.allRows, read, 'the check against the printed totals still sees every row read, and none typed');
    assert.equal(transferMarkedNote(p.transferRows!, p.university), '2 rows graded “T” or “TI” were left out: at University of Wisconsin–Madison, that is credit from another school or an exam. A course taken at another school belongs on that school’s own transcript.');
    assert.match(transferMarkedNote([read[0]!], MADISON), /^1 row graded “T” was left out: /);
    p.university = MILWAUKEE;
    setTransferRowsAside(p, rules);
    assert.deepEqual([shown(), 'transferRows' in p], [[...read.map((r) => r.courseId), 'TYPED 100'], false]);
  });
});
