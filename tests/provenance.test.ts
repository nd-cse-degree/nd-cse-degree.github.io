// Where each course came from (DGS 2026-10-11, item 6: "make the MSCSE-along-
// the-way request safe to act on"): the processing request and the advisor
// summary label every course — from the Notre Dame transcript, typed by the
// student, or imported and then changed — and say that milestone dates and
// approval ticks are the student's own; the alpha notice and the processing
// request no longer call the along-the-way result "informational only" while
// it is the DGS's own review (P3-cse-3-2).
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { audit } from '../src/engine/audit.ts';
import type { CourseEntry, Student } from '../src/engine/types.ts';
import { advisorSummary } from '../src/ui/advisor-summary.ts';
import { parseGradeScale } from '../src/data/grade-scale.ts';
import { applyGradeScale, changedFields, courseEntryOf } from '../src/ui/external-upload.ts';
import { gradAdminAll } from './helpers/grad-admin.ts';
import { BETA_NOTICE } from '../src/ui/handbook.ts';
import { sourceOf, sourcesLine } from '../src/ui/provenance.ts';
import { validateStudent } from '../src/ui/state.ts';
import { allScenarios, buildRules } from './helpers.ts';

const base = (over: Partial<CourseEntry>): CourseEntry => ({ courseId: 'CSE 60111', credits: 3, term: { season: 'fall', year: 2025 }, grade: 'A', origin: 'nd', ...over });
const ON = { on: '2026-10-11', app: 'abc1234' };

describe('each course’s source', () => {
  it('reads the record’s marks, in the student’s voice', () => {
    assert.equal(sourceOf(base({ fromNdTranscript: true, imported: { transcript: 'nd', ...ON } })).text, 'imported from my Notre Dame transcript');
    // A Notre Dame import saved before the labels: still known.
    assert.equal(sourceOf(base({ fromNdTranscript: true })).text, 'imported from my Notre Dame transcript');
    assert.equal(sourceOf(base({ origin: 'transfer', imported: { transcript: 'masters', ...ON } })).text, 'imported from my master’s transcript');
    assert.equal(sourceOf(base({ origin: 'transfer', imported: { transcript: 'bachelors', ...ON }, changedOnImport: ['grade', 'credits'] })).text, 'imported from my bachelor’s transcript, then changed by me (grade, credits)');
    assert.equal(sourceOf(base({ typedByStudent: true })).text, 'typed by me');
    // Saved before 2026-10-11 and not a Notre Dame import: said, not guessed.
    assert.equal(sourceOf(base({})).text, 'source not recorded (entered before October 11, 2026)');
  });

  // Red-team RT-108: a letter the DGS’s table gave after the preview opened —
  // a university name typed or read from the logo, a “Taken as” flipped —
  // was saved as the student’s own grade change.
  it('a letter the DGS’s table gives is the import’s, whenever the table is applied', () => {
    const table = (text: string) => {
      const read = parseGradeScale(text);
      assert.ok('scale' in read, JSON.stringify(read));
      return read.scale;
    };
    const read = { course: 'ABCD 601', title: 'Sample Seminar', credits: 3, season: 'fall' as const, year: 2031, grade: '' as const, level: 'graduate' as const };
    const row: Parameters<typeof applyGradeScale>[0][number] = { include: true, courseId: 'ABCD 601', title: 'Sample Seminar', credits: 3, season: 'fall', year: 2031, grade: '', rawGrade: '91', level: 'graduate', levelSource: 'slot', read };
    applyGradeScale([row], table('A 90-100; B 80-89; F 0-79')); // the name typed after the preview opened
    assert.equal(row.grade, 'A');
    assert.deepEqual(changedFields(row), []);
    // A letter the student picks by hand is still theirs (the menu clears the mark).
    assert.deepEqual(changedFields({ ...row, grade: 'B', gradeFromScale: undefined }), ['grade']);
    // “Taken as” flipped under a table per level: the level is the student’s act, the letter is not.
    const byLevel = (level: 'undergraduate' | 'graduate') => table(level === 'graduate' ? 'A 90-100; B 80-89; F 0-79' : 'A 95-100; B 85-94; C 0-84');
    row.level = 'undergraduate';
    applyGradeScale([row], byLevel);
    assert.equal(row.grade, 'B');
    assert.deepEqual(changedFields(row), ['level']);
  });

  it('the preview’s Add records what the student changed, and a typed row as typed', () => {
    const read = { course: 'CS 50300', title: 'Operating Systems', credits: 3, season: 'fall' as const, year: 2024, grade: 'B' as const, level: 'graduate' as const };
    const row = { courseId: 'CS 50300', title: 'Operating Systems', credits: 3, season: 'fall' as const, year: 2024, grade: 'B' as const, level: 'graduate' as const, read };
    assert.deepEqual(changedFields(row), []);
    // Spacing and case in a course number are not a change (canonicalCourseId).
    assert.deepEqual(changedFields({ ...row, courseId: 'cs50300' }), []);
    assert.deepEqual(changedFields({ ...row, grade: 'A', year: 2023 }), ['term', 'grade']);
    const p = { slot: 'masters' as const, unofficial: undefined, creditSystem: undefined, creditSystemRead: undefined };
    type Row = Parameters<typeof courseEntryOf>[0];
    const added = courseEntryOf({ ...row, grade: 'A' } as unknown as Row, p, 'Purdue University', ON);
    assert.deepEqual(added.imported, { transcript: 'masters', on: '2026-10-11', app: 'abc1234' });
    assert.deepEqual(added.changedOnImport, ['grade']);
    const untouched = courseEntryOf(row as unknown as Row, p, 'Purdue University', ON);
    assert.equal(untouched.changedOnImport, undefined);
    const typed = courseEntryOf({ ...row, manual: true, read: undefined } as unknown as Row, p, 'Purdue University', ON);
    assert.equal(typed.typedByStudent, true);
    assert.equal(typed.imported, undefined);
  });

  it('survives a saved file, and a malformed mark is dropped rather than refusing the file', () => {
    const sc = allScenarios().find((s) => s.name === 'life-phd-finished')!;
    const marked: Student = {
      ...sc.student,
      courses: [
        { ...sc.student.courses[0]!, imported: { transcript: 'nd', ...ON } },
        { ...sc.student.courses[1]!, typedByStudent: true },
        { ...sc.student.courses[2]!, imported: { transcript: 'masters', ...ON }, changedOnImport: ['grade'] },
        { ...sc.student.courses[3]!, imported: { transcript: 'bogus', on: 'yesterday', app: 1 } as never, changedOnImport: ['colour'] as never },
      ],
    };
    const back = validateStudent(JSON.parse(JSON.stringify({ student: marked })));
    assert.deepEqual(back.courses[0]!.imported, { transcript: 'nd', ...ON });
    assert.equal(back.courses[1]!.typedByStudent, true);
    assert.deepEqual(back.courses[2]!.changedOnImport, ['grade']);
    assert.equal(back.courses[3]!.imported, undefined);
    assert.equal(back.courses[3]!.changedOnImport, undefined);
  });
});

describe('the emails', () => {
  const sc = allScenarios().find((s) => s.name === 'life-phd-ms-along-the-way')!;
  const rules = buildRules(sc.rules.patch);
  const student: Student = {
    ...sc.student,
    courses: sc.student.courses.map((c, i) =>
      i === 0 ? { ...c, typedByStudent: true } : i === 1 ? { ...c, fromNdTranscript: true, imported: { transcript: 'nd', ...ON }, changedOnImport: undefined } : { ...c, fromNdTranscript: true, imported: { transcript: 'nd', ...ON } },
    ),
  };
  const report = audit(student, rules, sc.today);
  const ga = gradAdminAll(report, student, rules, { todayIso: sc.today, entryTerm: 'Fall 2021', priorStudy: 'None' });

  it('a request to the Grad Admin labels each course and says the dates and ticks are the student’s own', () => {
    const n = student.courses.length;
    // The record's facts, below the line since 2026-12-19 ("About this
    // record") — the opening's bullets from 2026-10-28 until then.
    assert.ok(ga.text.includes(`\nABOUT THIS RECORD\n`), ga.text.slice(-900));
    assert.ok(ga.text.includes(`\n- Courses: 1 typed by me; ${n - 1} imported from my Notre Dame transcript\n- Milestone dates and ticked approvals: my own entries\n`), ga.text.slice(-900));
    assert.ok(ga.text.indexOf('ABOUT THIS RECORD') > ga.text.indexOf('(DO NOT MODIFY ANYTHING BELOW THIS LINE)'));
    assert.doesNotMatch(ga.text, /My courses:/);
    assert.match(ga.text, /\nCourse\tTitle\tCredits\tGrade\tTerm\tWhere\tCounts toward\tSource\n/);
    assert.match(ga.text, /\ttyped by me\n/);
    assert.match(ga.text, /\timported from my Notre Dame transcript\n/);
    // The date the award rests on is evidence on the award's own row, as the
    // student entered it — never an action (DGS 2026-10-15), and no list of
    // milestone dates "for the record" since 2026-12-19. The exam has no row
    // of its own in a request: it is a date the page shows and does not check
    // (DGS 2026-12-19). No handbook section beside it (DGS 2026-10-28).
    assert.match(ga.text, /\n\[MET\] MSCSE awarded along the way\n    Evidence: Oral Candidacy Exam \(OCE\) passed 2023-11-15, as I entered it\. Earned at Notre Dame: 24 credits of regular courses and 21 credits of research\.\n    The degree self-check is the DGS’s review of this award\.\n/);
    assert.doesNotMatch(ga.text, /\n\[[A-Z ]+\] (?:Oral Candidacy Exam \(OCE\)|OCE)\b/);
    assert.doesNotMatch(ga.text, /Record the milestone|MILESTONE DATES, FOR THE RECORD/);
  });

  it('“informational only” is said of everything, the MSCSE along the way included (DGS 2026-11-05)', () => {
    assert.ok(ga.items.msAlongTheWay, 'the scenario’s award is met');
    // The one major event on this record (DGS 2026-10-15): its milestones are dated, its applications made.
    assert.equal(ga.items.count, 1);
    assert.deepEqual(ga.items.ready, { transfer: false, qualifier: false, masters: true });
    assert.deepEqual(ga.items.lines.masters.map((l) => l.slice(0, 22)), ['MSCSE along the way — ']);
    assert.match(ga.text, /\nI would like to receive the MSCSE that Ph\.D\. students can be awarded along the way, and I am asking you to process it\.\n/);
    // The closing names no section (DGS 2026-10-28) and no exception for the
    // award it carries (DGS 2026-11-05: "let all be informational only").
    assert.match(ga.text, /\(alpha version under testing; informational only — every decision rests with the DGS\)\.\n/);
    assert.doesNotMatch(ga.text, /except the MSCSE along the way|DGS’s own review/);
    // Without the award in the request, the same sentence (the ADGS's on the
    // MSCSE tab — the page's own DGS→ADGS rewrite). The finished thesis
    // record with its master's candidacy application still to submit: the
    // one request an MSCSE record has besides a transfer.
    const msc = allScenarios().find((s) => s.name === 'life-mscse-thesis-finished')!;
    const r2 = buildRules(msc.rules.patch);
    const open: Student = { ...msc.student, milestones: { ...msc.student.milestones, msCandidacyApplied: undefined } };
    const ga2 = gradAdminAll(audit(open, r2, msc.today), open, r2, { todayIso: msc.today, entryTerm: 'Fall 2024', priorStudy: 'None' });
    assert.deepEqual(ga2.items.ready, { transfer: false, qualifier: false, masters: true });
    assert.match(ga2.text, /\(alpha version under testing; informational only — every decision rests with the ADGS\)\.\n/);
    // Thesis direction taken in two semesters is two rows of the course table, each with its term (2026-10-11).
    assert.equal(ga2.items.courses.masters.filter((c) => c.courseId === 'CSE 68901').map((c) => c.term).join(' | '), 'Fall 2025 | Spring 2026');
    // The alpha notice: the DGS's sentence word for word, with nothing after
    // it on the Ph.D. tab either (DGS 2026-11-05).
    const adv = advisorSummary(report, { todayIso: sc.today, entryTerm: 'Fall 2021', priorStudy: 'None', sources: sourcesLine(student) });
    assert.ok(adv.text.includes(`Alpha version under testing. ${BETA_NOTICE} Checked against`));
    assert.doesNotMatch(adv.text, /DGS’s own review/);
    assert.ok(adv.text.includes('My courses: 1 typed by me;'));
  });
});
