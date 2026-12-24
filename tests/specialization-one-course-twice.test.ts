// Red-team RT-012 (DGS 2026-12-11, Q25 (a)): one course taken twice is one of
// §4.4.2's "three category specialization courses from three distinct
// groups" and fills one group, whichever degree used the earlier credit; the
// later taking's grade stands (DECISIONS 2026-08-31: the last passing attempt
// counts, and for §4.4.2 "the retake grade replaces this one"). A row counted
// toward the bachelor's stays out of the retake grouping for credit (DECISIONS
// 2026-10-29 batch 5 (a)), so neither taking was superseded and the matcher
// gave the two takings two groups: Met on two courses.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { audit } from '../src/engine/audit.ts';
import type { CourseEntry, Grade, Student, Term } from '../src/engine/types.ts';
import { buildRules } from './helpers.ts';
import { ndCourse, phdStudent } from './helpers/student.ts';

const rules = buildRules();
const fall = (year: number): Term => ({ season: 'fall', year });
const spring = (year: number): Term => ({ season: 'spring', year });
/** Taken in the bachelor's years and counted toward the bachelor's. */
const bsTaking = (id: string, term: Term, grade: Grade): CourseEntry => ({ courseId: id, credits: 3, term, grade, origin: 'transfer', institution: 'University of Notre Dame', degreeLevel: 'bachelors', countedToward: 'bs' }) as CourseEntry;
const student = (courses: CourseEntry[]): Student =>
  phdStudent({
    entryTerm: fall(2025),
    bachelorsAwarded: spring(2025),
    background: { bachelors: 'nd-cse', graduate: 'none' },
    gpa: 3.7,
    milestones: { advisorIdentified: '2025-09-04', advisorName: 'Dr. Example', advisorTtt: 'yes' },
    attestations: { advisorApprovedPlan: true },
    courses,
  });
const categories = (s: Student) => audit(s, rules, '2026-12-10').requirements.find((r) => r.id === 'phd.qualifier.categories')!;

describe('one course taken twice, once counted toward the bachelor’s (RT-012)', () => {
  it('is one course in one group, as when the earlier row counted toward nothing', () => {
    const bs = categories(student([bsTaking('CSE 60876', spring(2025), 'B+'), ndCourse('CSE 60876', { term: spring(2026), grade: 'A-' }), ndCourse('CSE 60111', { term: spring(2026) })]));
    const neither = categories(student([{ ...bsTaking('CSE 60876', spring(2025), 'B+'), countedToward: 'neither' } as CourseEntry, ndCourse('CSE 60876', { term: spring(2026), grade: 'A-' }), ndCourse('CSE 60111', { term: spring(2026) })]));
    assert.notEqual(bs.status, 'met', bs.detail);
    assert.match(bs.detail, /^2 qualifying courses covering 2 distinct groups|2 of 3 groups covered \(2 courses passed\)/);
    assert.equal(bs.status, neither.status);
    assert.equal((bs.detail.match(/CSE 60876 Research Methods →/g) ?? []).length, 1, bs.detail);
  });
  it('a course listed in one group, taken twice, prints once and counts once', () => {
    const r = categories(student([bsTaking('CSE 60641', fall(2024), 'A-'), ndCourse('CSE 60641', { term: fall(2025) }), ndCourse('CSE 60876', { term: spring(2026), grade: 'A-' })]));
    assert.equal((r.detail.match(/CSE 60641 Graduate Operating Systems →/g) ?? []).length, 1, r.detail);
    assert.doesNotMatch(r.detail, /^3 qualifying courses/);
  });
  it('the later taking’s grade stands: a bachelor’s B+ then a Ph.D. B- does not qualify', () => {
    const r = categories(student([bsTaking('CSE 60111', spring(2025), 'B+'), ndCourse('CSE 60111', { term: spring(2026), grade: 'B-' }), ndCourse('CSE 60641', { term: fall(2025) })]));
    assert.match(r.detail, /CSE 60111 \(B-\) is below the B floor/);
    assert.doesNotMatch(r.detail, /CSE 60111 Complexity and Algorithms → /);
  });
  it('a second taking in progress is not a second course', () => {
    const r = categories(student([bsTaking('CSE 60876', spring(2025), 'B+'), ndCourse('CSE 60876', { term: fall(2026), grade: 'IP' }), ndCourse('CSE 60111', { term: spring(2026) })]));
    assert.doesNotMatch(r.detail, /completes? this/);
  });
});
