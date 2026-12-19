// Red-team RT-029 (DGS 2026-12-11, Q4 option 1): a retake in progress of a
// specialization course passed below §4.4.2's floor (a B-, C+ or C earns Ph.D.
// credit but not the category) counts in progress for the specialization and
// the Oral Candidacy Exam's coursework gate. §4.4.2: "they may choose to
// retake that same course to replace the grade or take another course"; §4.5:
// "All coursework for the Ph.D. must be completed (or in progress the same
// semester) before the candidacy exam can be taken". Credit is unchanged: the
// earlier attempt keeps its credits until the retake has a grade (DECISIONS
// 2026-08-31), as a retake in progress counts toward the nine (2026-11-01).
// The page read exactly as for a student taking nothing.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { audit } from '../src/engine/audit.ts';
import type { CourseEntry, Grade, Student, Term } from '../src/engine/types.ts';
import { buildRules } from './helpers.ts';
import { ndCourse, phdStudent } from './helpers/student.ts';

const rules = buildRules();
const fall = (year: number): Term => ({ season: 'fall', year });
const spring = (year: number): Term => ({ season: 'spring', year });
const c = (id: string, term: Term, grade: Grade = 'A', credits = 3): CourseEntry => ndCourse(id, { term, grade, credits });

/** The finding's record: everything done but the specialization, whose
 * third group waits on CSE 60111 (B-), retaken in Fall 2026. */
const record = (retake: CourseEntry[] = [c('CSE 60111', fall(2026), 'IP')], firstGrade: Grade = 'B-'): Student =>
  phdStudent({
    entryTerm: fall(2025),
    bachelorsAwarded: spring(2025),
    gpa: 3.6,
    milestones: { advisorIdentified: '2025-09-10', advisorName: 'Prof. Synthetic', advisorTtt: 'yes', researchQualifierPassed: '2026-11-01', rcrTrainingCompleted: '2026-03-01' },
    attestations: { advisorApprovedPlan: true },
    courses: [
      c('CSE 63801', fall(2025), 'S', 1), c('CSE 60641', fall(2025)), c('CSE 60770', fall(2025)), c('CSE 60771', fall(2025)), c('CSE 60111', fall(2025), firstGrade),
      c('CSE 63802', spring(2026), 'S', 1), c('CSE 60321', spring(2026)), c('CSE 60762', spring(2026)), c('CSE 60774', spring(2026)), c('CSE 60121', spring(2026)),
      ...retake,
    ],
  });
const rows = (s: Student, today = '2026-12-10') => {
  const report = audit(s, rules, today);
  const find = (id: string) => report.requirements.find((r) => r.id === id)!;
  return { report, find };
};

describe('a retake in progress of a specialization course passed below the floor (RT-029)', () => {
  it('counts in progress for the specialization and opens the OCE gate', () => {
    const { find } = rows(record());
    const cat = find('phd.qualifier.categories');
    assert.equal(cat.status, 'in_progress', cat.detail);
    assert.deepEqual(cat.completingCourses, ['CSE 60111']);
    assert.match(cat.detail, /your retake in Fall 2026 is in progress \(§4\.4\.2\)/);
    assert.doesNotMatch(cat.detail, /retake it or take another course/);
    // The exam's coursework facts are on the Oral Candidacy Exam's date line
    // since 2026-12-19 (the admission's card until then): the page shows the
    // exam's date and does not check the exam, and still says where the
    // coursework for it stands.
    const oce = find('phd.candidacy');
    assert.equal(oce.deadlineOnly, true);
    assert.match(oce.detail, /Specialization courses: in progress — complete at the end of Fall 2026/);
    assert.doesNotMatch(oce.detail, /still needed: the specialization courses/);
    // …and without the retake the same line names the specialization as still needed.
    assert.match(rows(record([])).find('phd.candidacy').detail, /still needed: [^.]*the specialization courses/);
  });
  it('the credit stays as decided: the B- keeps its credits, the retake earns none yet', () => {
    const withRetake = rows(record()).find('phd.credits.regular');
    const without = rows(record([])).find('phd.credits.regular');
    assert.equal(withRetake.status, without.status);
    assert.equal(withRetake.detail.replace(/CSE 60111[^.;]*/g, ''), without.detail.replace(/CSE 60111[^.;]*/g, ''));
  });
  it('the retake’s own line says it counts toward the specialization when passed', () => {
    const { report } = rows(record());
    const line = report.courseLines?.find((l) => l.courseId === 'CSE 60111' && l.term?.season === 'fall' && l.term.year === 2026);
    const text = JSON.stringify(line ?? report);
    assert.match(text, /specialization course \(§4\.4\.2\): in progress — counts with a B or higher, replacing the Fall 2025 grade/);
  });
  it('a same-term duplicate, or a lapsed Incomplete, does not count', () => {
    const dup = rows(record([c('CSE 60111', fall(2025), 'IP')])).find('phd.qualifier.categories');
    assert.notEqual(dup.status, 'in_progress');
    const lapsed = rows(record([c('CSE 60111', spring(2026), 'I')]), '2027-06-01').find('phd.qualifier.categories');
    assert.notEqual(lapsed.status, 'in_progress');
  });
  it('unchanged for a first attempt at the floor, or one that earned nothing (C-, F)', () => {
    const atFloor = rows(record([], 'B')).find('phd.qualifier.categories');
    assert.equal(atFloor.status, 'met');
    const cminus = rows(record([c('CSE 60111', fall(2026), 'IP')], 'C-')).find('phd.qualifier.categories');
    assert.equal(cminus.status, 'in_progress');
  });
});
