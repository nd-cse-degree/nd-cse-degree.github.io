// The courses a student left out although an imported transcript lists them (DGS
// 2026-12-29: "Mark them"). A row taken off the list left no trace, so a low
// grade could go unseen; the emails and Print now name it, and the DGS's request
// gives every course's source as the Grad Admin's do. Only the student's own act
// is noted, never a row the page set aside. Invented transcripts and an invented
// university only.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { audit } from '../src/engine/audit.ts';
import { coursesNeedingDgsReview } from '../src/engine/review.ts';
import type { CourseEntry, LeftOutCourse, Student } from '../src/engine/types.ts';
import { setGrade } from '../src/ui/course-grade.ts';
import { leftOutByStudent, leftOutNoteOf, previewRowOf, relevelByAward } from '../src/ui/external-upload.ts';
import { addLeftOut, dropLeftOut, forgetLeftOut, leftOutCourses, leftOutNote, leftOutOf, leftOutSaid } from '../src/ui/left-out.ts';
import { putBackNdImport, takeNdImport } from '../src/ui/nd-row.ts';
import { untickedByStudent, type NdPreview } from '../src/ui/nd-upload.ts';
import { leftOutLines, sourcesLine, sourcesSentences } from '../src/ui/provenance.ts';
import { buildCombinedReviewRequest, reviewRequestCourses } from '../src/ui/review-request.ts';
import { validateStudent } from '../src/ui/state.ts';
import { gradAdminAll } from './helpers/grad-admin.ts';
import { ndCourse, phdStudent } from './helpers/student.ts';
import { allScenarios, buildRules } from './helpers.ts';

const LAKESIDE = 'Sample Lakeside University';
const ON = { on: '2026-12-29', app: 'abc1234' };
const FALL: CourseEntry['term'] = { season: 'fall', year: 2024 };
const lakeside = (courseId: string, over: Partial<CourseEntry> = {}): CourseEntry => ({
  courseId, title: 'Sample Topics', credits: 3, term: { ...FALL }, grade: 'C', origin: 'transfer', institution: LAKESIDE, degreeLevel: 'masters', imported: { transcript: 'masters', ...ON }, ...over,
});
const ours = (courseId: string, over: Partial<CourseEntry> = {}): CourseEntry => ({ ...ndCourse(courseId, { grade: 'B-' }), fromNdTranscript: true, imported: { transcript: 'nd', ...ON }, ...over });
const NOTE: LeftOutCourse = { transcript: 'masters', institution: LAKESIDE, courseId: 'CSCI 601', title: 'Sample Topics', credits: 3, term: FALL, grade: 'C' };

describe('what is noted of a course taken off the list', () => {
  it('what its transcript says of it', () => {
    assert.deepEqual(leftOutOf(lakeside('CSCI 601')), NOTE);
    const nd = leftOutOf(ours('CSE 60111'))!;
    assert.deepEqual([nd.transcript, nd.courseId, nd.grade, nd.institution], ['nd', 'CSE 60111', 'B-', undefined]);
  });
  it('the transcript’s own grade where the student had set another, and what else is theirs', () => {
    const raised = lakeside('CSCI 601');
    setGrade(raised, 'A');
    assert.deepEqual(leftOutOf(raised), NOTE);
    // Changed in the preview: what the transcript says is not on the row, so the note says whose it is.
    assert.deepEqual(leftOutOf(lakeside('CSCI 601', { grade: 'A', changedOnImport: ['title', 'grade'] })), { ...NOTE, grade: 'A', changed: ['title', 'grade'] });
    assert.deepEqual(leftOutOf(lakeside('CSCI 601', { changedOnImport: ['level'] })), NOTE, '“Taken as” is not on the note');
  });
  it('nothing for a course no transcript brought, or whose source was never recorded', () => {
    assert.equal(leftOutOf(lakeside('CSCI 601', { imported: undefined, typedByStudent: true })), undefined);
    assert.equal(leftOutOf(lakeside('CSCI 601', { imported: undefined })), undefined);
  });
  it('no grade for credit the Notre Dame record shows as accepted: it prints the hours only', () => {
    const block = leftOutOf(lakeside('CSCI 601', { grade: 'IP', imported: { transcript: 'nd', ...ON }, fromNdTranscript: true, ndPosted: { on: { ...FALL } } as never }))!;
    assert.deepEqual([block.transcript, block.grade, block.institution], ['nd', undefined, undefined]);
  });
});

describe('the note on the record', () => {
  it('goes when Undo puts the course back — once, where two are alike', () => {
    const s = phdStudent();
    addLeftOut(s, [leftOutOf(lakeside('CSCI 601'))!, leftOutOf(lakeside('CSCI 601'))!]);
    dropLeftOut(s, leftOutOf(lakeside('CSCI 601'))!);
    assert.equal(s.leftOut?.length, 1);
    dropLeftOut(s, leftOutOf(lakeside('CSCI 601'))!);
    assert.equal(s.leftOut, undefined, 'no empty list is kept');
    addLeftOut(s, []);
    assert.equal(s.leftOut, undefined);
  });
  it('goes with its transcript only, and comes back with it', () => {
    const s = phdStudent();
    addLeftOut(s, [NOTE, { ...NOTE, institution: 'Sample Harbor College' }, { ...NOTE, transcript: 'nd', institution: undefined }]);
    const taken = forgetLeftOut(s, 'masters', 'sample  LAKESIDE university');
    assert.deepEqual(taken, [NOTE], 'the name as the rules match it');
    assert.equal(s.leftOut?.length, 2);
    addLeftOut(s, taken);
    assert.equal(s.leftOut?.length, 3);
    assert.deepEqual(forgetLeftOut(s, 'phd', LAKESIDE), []);
  });
  it('Remove and Import again on the Notre Dame transcript clear its notes, and Undo restores the earlier ones', () => {
    const s = phdStudent({ courses: [ours('CSE 60111')] });
    const early: LeftOutCourse = { transcript: 'nd', courseId: 'CSE 60641', credits: 3, term: FALL, grade: 'C' };
    addLeftOut(s, [early, NOTE]);
    const snap = takeNdImport(s);
    assert.deepEqual(s.leftOut, [NOTE]);
    addLeftOut(s, [{ ...early, courseId: 'CSE 60770' }]); // the replacement leaves out another
    s.courses = [];
    putBackNdImport(s, snap, true);
    assert.deepEqual(s.leftOut?.map((r) => r.courseId), ['CSCI 601', 'CSE 60641']);
  });
  it('says nothing of a course that is on the list after all, unless its grade is another', () => {
    const s = phdStudent({ courses: [lakeside('csci-601', { imported: undefined, typedByStudent: true })] });
    addLeftOut(s, [NOTE]);
    assert.deepEqual(leftOutCourses(s), [], 'typed in again as the transcript has it');
    s.courses[0]!.grade = 'A';
    assert.deepEqual(leftOutCourses(s), [NOTE], 'typed in again with a better grade');
    s.courses[0] = lakeside('CSCI 602');
    assert.deepEqual(leftOutCourses(s), [NOTE]);
    // Without a course number the title tells them apart.
    const codeless = phdStudent({ courses: [lakeside('N/A', { title: 'Sample Topics' })] });
    addLeftOut(codeless, [{ ...NOTE, courseId: 'N/A' }, { ...NOTE, courseId: 'N/A', title: 'Other Sample Topics' }]);
    assert.deepEqual(leftOutCourses(codeless).map((r) => r.title), ['Other Sample Topics']);
  });
  it('survives a saved file; a malformed one is dropped, or only its malformed part', () => {
    const { student } = allScenarios().find((x) => x.name === 'life-phd-finished')!;
    const back = (leftOut: unknown): Student['leftOut'] => validateStudent(JSON.parse(JSON.stringify({ student: { ...student, leftOut } }))).leftOut;
    assert.deepEqual(back([NOTE, { ...NOTE, changed: ['title', 'colour'], credits: 22 }]), [NOTE, { ...NOTE, changed: ['title'], credits: 22 }], 'another university’s credits may pass 15');
    assert.deepEqual(back([{ transcript: 'nd', courseId: 'CSE 60111', credits: 22, term: { season: 'fall' }, grade: 'Z' }]), [{ transcript: 'nd', courseId: 'CSE 60111' }]);
    for (const bad of [undefined, 'x', [], [null, 7, { transcript: 'bogus', courseId: 'X 1' }, { transcript: 'nd', courseId: ' ' }]]) assert.equal(back(bad), undefined);
  });
  it('is read by no rule', () => {
    for (const name of ['life-phd-finished', 'phd-along-the-way-noncse-transfers']) {
      const sc = allScenarios().find((x) => x.name === name)!;
      const rules = buildRules(sc.rules.patch);
      assert.deepEqual(audit({ ...sc.student, leftOut: [NOTE] }, rules, sc.today), audit(sc.student, rules, sc.today));
    }
  });
});

describe('a row left out in an import preview', () => {
  const rules = buildRules({ external: [{ university: LAKESIDE, course_id: 'CSCI 310', title: 'Sample Undergraduate Topic', transferable: 'no', core_area: 'os' }] });
  type Row = ReturnType<typeof previewRowOf>;
  const read = (courseId: string, over: Partial<Row> = {}): Row => {
    const row = { ...previewRowOf({ courseId, title: 'Sample Topics', credits: 3, grade: 'C', season: 'fall', year: 2024 }, 'masters'), ...over };
    row.read = { course: row.courseId, title: row.title, credits: row.credits, season: row.season, year: row.year, grade: row.grade, level: row.level, levelSource: row.levelSource, ...(row.levelOpen ? { levelOpen: true as const } : {}) };
    return row;
  };
  const p = { university: LAKESIDE };
  const isTheirs = (r: Row, university = LAKESIDE): boolean => leftOutByStudent({ university }, rules, r, 'phd');

  it('is the student’s when they untick it', () => {
    const r = read('CSCI 601');
    assert.equal(isTheirs(r), false, 'ticked');
    r.include = false;
    assert.equal(isTheirs(r), true);
    assert.deepEqual(leftOutNoteOf(r, 'masters', LAKESIDE), NOTE);
  });
  it('is not theirs when the page set it aside', () => {
    assert.equal(isTheirs(read('CSCI 101', { level: 'undergraduate', include: false, irrelevant: true })), false, 'as it was read');
    // The university's name, corrected: the DGS's ruling that offered the row was another school's, or is found only now.
    const ruled = read('CSCI 310', { level: 'undergraduate' });
    ruled.include = false;
    assert.equal(isTheirs(ruled), true, 'offered for its core area, and unticked');
    assert.equal(isTheirs(ruled, 'Sample Harbor College'), false);
    assert.equal(isTheirs(read('CSCI 310', { level: 'undergraduate', include: false, irrelevant: true })), false);
  });
  it('is not theirs when the semester of their bachelor’s award makes it undergraduate', () => {
    const rows = [read('CSCI 401', { year: 2022 }), read('CSCI 601')];
    const preview = { slot: 'masters', university: LAKESIDE, rows, bachelorsAwarded: { season: 'spring', year: 2023 }, bachelorsSource: 'student' } as unknown as Parameters<typeof relevelByAward>[0];
    relevelByAward(preview, rules, 'phd');
    assert.deepEqual(rows.map((r) => [r.level, r.include]), [['undergraduate', false], ['graduate', true]]);
    assert.deepEqual(rows.map((r) => isTheirs(r)), [false, false]);
  });
  it('is theirs when they mark a graduate course as undergraduate, but not when the page had to ask', () => {
    assert.equal(isTheirs(read('CSCI 601')), false);
    const marked = Object.assign(read('CSCI 601'), { level: 'undergraduate', levelSource: 'student', include: false });
    assert.equal(isTheirs(marked), true);
    const answered = Object.assign(read('CSCI 550', { levelOpen: true }), { level: 'undergraduate', levelSource: 'student', include: false, levelOpen: undefined });
    assert.equal(isTheirs(answered), false);
  });
  it('is theirs when they retype it into one the page leaves out, and the note keeps what was read', () => {
    const r = Object.assign(read('CSCI 310', { level: 'undergraduate', title: 'Sample Undergraduate Topic' }), { courseId: 'CSCI 999', title: 'Something Else', include: false });
    assert.equal(isTheirs(r), true);
    const note = leftOutNoteOf(r, 'bachelors', LAKESIDE);
    assert.deepEqual([note.transcript, note.courseId, note.title], ['bachelors', 'CSCI 310', 'Sample Undergraduate Topic']);
  });
  it('is never one they typed themselves', () => {
    assert.equal(isTheirs({ ...read('CSCI 601'), read: undefined, manual: true, include: false }), false);
  });
  it('is noted as far as it was read', () => {
    const blank = read('', { title: 'Sample Seminar', credits: undefined, year: undefined, grade: '', rawGrade: 'P', include: false });
    assert.deepEqual(leftOutNoteOf(blank, 'phd', LAKESIDE), { transcript: 'phd', institution: LAKESIDE, courseId: 'N/A', title: 'Sample Seminar', mark: 'P' });
    const converted = Object.assign(read('CSCI 601', { grade: '', rawGrade: '71' }), { grade: 'C', gradeFromScale: true, include: false });
    assert.equal(leftOutNoteOf(converted, 'masters', LAKESIDE).grade, 'C', 'the DGS’s table gave it once the name was typed');
    assert.equal(p.university, LAKESIDE);
  });
  it('on the Notre Dame transcript: only a row the student unticked', () => {
    const courses = ['CSE 60111', 'CSE 60641', 'CSE 60770', 'CSE 20311'].map((courseId) => ({ courseId })) as NdPreview['courses'];
    const tp = { courses, selected: [true, false, false, false], duplicate: [false, false, true, false], startUnticked: [false, false, false, true] };
    assert.deepEqual(untickedByStudent(tp).map((c) => c.courseId), ['CSE 60641']);
    assert.deepEqual(untickedByStudent({ ...tp, startUnticked: undefined }), []);
  });
});

describe('the words', () => {
  const s = phdStudent({ courses: [ours('CSE 60111')] });
  addLeftOut(s, [
    NOTE,
    { ...NOTE, courseId: 'N/A', title: 'Sample Seminar', credits: 1, grade: undefined, mark: 'P' },
    { transcript: 'nd', courseId: 'CSE 60641', credits: 3, term: { season: 'fall', year: 2026 }, grade: 'IP' },
    { ...NOTE, courseId: 'CSCI 602', grade: 'A', changed: ['title', 'credits'] },
  ]);
  const MASTERS = `Read from my master’s transcript (${LAKESIDE}) but left out by me: CSCI 601 Sample Topics (3 credits, C, Fall 2024); “Sample Seminar” (1 credit, P, Fall 2024); CSCI 602 Sample Topics (3 credits, A, Fall 2024; changed by me: title, credits)`;
  const ND = 'Read from my Notre Dame transcript but left out by me: CSE 60641 (3 credits, in progress, Fall 2026)';

  it('in the emails: a sentence per transcript, among the record’s sources', () => {
    assert.deepEqual(leftOutLines(s), [MASTERS, ND]);
    assert.deepEqual(sourcesSentences(s), ['My courses: 1 imported from my Notre Dame transcript.', `${MASTERS}.`, `${ND}.`]);
    assert.equal(sourcesLine(s), `My courses: 1 imported from my Notre Dame transcript. ${MASTERS}. ${ND}.`);
    assert.equal(sourcesLine(phdStudent()), undefined, 'nothing at all');
  });
  it('on the page', () => {
    assert.equal(leftOutNote(phdStudent()), undefined);
    assert.equal(leftOutNote(s), 'Left out by you: CSCI 601 (Fall 2024), “Sample Seminar” (Fall 2024), CSE 60641 (Fall 2026), CSCI 602 (Fall 2024). Your request emails say so. To put one back, import its transcript again.');
    const one = phdStudent();
    addLeftOut(one, [NOTE]);
    assert.equal(leftOutNote(one), 'Left out by you: CSCI 601 (Fall 2024). Your request emails say so. To put it back, import its transcript again.');
    assert.deepEqual([leftOutSaid(0), leftOutSaid(1), leftOutSaid(2)], ['', ' You left out 1 course; your request emails will say so.', ' You left out 2 courses; your request emails will say so.']);
  });

  it('the DGS’s request: every course’s source, and what was left out, below the line', () => {
    const rules = buildRules();
    const student = phdStudent({
      courses: [
        lakeside('CSCI 603', { grade: 'A' }),
        lakeside('CSCI 604', { grade: 'A', changedOnImport: ['title', 'credits', 'term'] }),
        lakeside('CSCI 605', { grade: 'A', imported: undefined, typedByStudent: true }),
        ndCourse('ZZZZ 60001', { grade: 'A', typedByStudent: true }),
      ],
      leftOut: [NOTE],
    });
    const today = '2026-12-29';
    const { nd, external } = reviewRequestCourses(coursesNeedingDgsReview(student, rules, today), () => 'Previous Master’s');
    assert.deepEqual(external.map((c) => [c.courseId, c.source, c.slotLabel]), [
      ['CSCI 603', 'imported', 'Previous Master’s'],
      ['CSCI 604', 'imported, then changed by me (title, credits, term)', 'Previous Master’s'],
      ['CSCI 605', 'typed by me', undefined],
    ]);
    assert.deepEqual(nd.map((c) => [c.courseId, c.source]), [['ZZZZ 60001', 'typed by me']]);
    const built = buildCombinedReviewRequest({ priorStudy: 'Prior M.S., not completed', nd, external, sources: sourcesSentences(student) });
    const [above, below] = built.text.split('(DO NOT MODIFY ANYTHING BELOW THIS LINE)') as [string, string];
    assert.doesNotMatch(above, /left out by me|typed by me|changed by me/);
    assert.match(below, /^\n\nPrior graduate study: Prior M\.S\., not completed\.\nMy courses: 1 imported from my master’s transcript; 1 imported from my master’s transcript, then changed by me; 2 typed by me\.\nRead from my master’s transcript \(Sample Lakeside University\) but left out by me: CSCI 601 Sample Topics \(3 credits, C, Fall 2024\)\.\n/);
    assert.match(below, /\nEntered by hand — Sample Lakeside University:\n- CSCI 605 Sample Topics\n(?: {3}[^\n]+\n)+? {3}Source: typed by me\n/);
    assert.match(below, /\n- CSCI 604 Sample Topics\n(?: {3}[^\n]+\n)+? {3}Source: imported, then changed by me \(title, credits, term\)\n/);
    assert.ok(built.html.includes('<th>Why</th><th>Source</th></tr>'));
    assert.ok(built.html.includes('<td>imported, then changed by me (title, credits, term)</td></tr>'));
    assert.ok(built.html.includes('but left out by me: CSCI 601 Sample Topics (3 credits, C, Fall 2024).</p>'));
  });

  it('the Grad Admin’s requests: a line per transcript under “About this record”', () => {
    const sc = allScenarios().find((x) => x.name === 'life-phd-ms-along-the-way')!;
    const rules = buildRules(sc.rules.patch);
    const student: Student = { ...sc.student, courses: sc.student.courses.map((c) => ({ ...c, fromNdTranscript: true, imported: { transcript: 'nd' as const, ...ON } })), leftOut: s.leftOut };
    const ga = gradAdminAll(audit(student, rules, sc.today), student, rules, { todayIso: sc.today, entryTerm: 'Fall 2021', priorStudy: 'None' });
    const about = ga.text.slice(ga.text.indexOf('ABOUT THIS RECORD'));
    assert.ok(about.includes(`\n- Courses: ${student.courses.length} imported from my Notre Dame transcript\n- ${MASTERS}\n- ${ND}\n- Milestone dates and ticked approvals: my own entries\n`), about);
  });
});
