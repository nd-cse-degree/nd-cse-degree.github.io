// The "MSCSE awarded along the way" card says what the award needs (DGS
// 2026-12-28: "clarify that students must have 24 credits of regular courses
// and 6 credits of research taken at Notre Dame"). While the award is open, the
// need is a fact on the card, right above what the student has, in the same
// words; both numbers are the rules sheet's (ms_regular_credits_min and
// ms_project_credits_min). An award already earned says what was earned, and
// the need stays behind "Relevant Policies".
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { audit } from '../src/engine/audit.ts';
import type { CourseEntry, RequirementResult, Student, Term } from '../src/engine/types.ts';
import { buildRules } from './helpers.ts';
import { ndCourse, phdStudent } from './helpers/student.ts';

const fall = (year: number): Term => ({ season: 'fall', year });
const spring = (year: number): Term => ({ season: 'spring', year });
const rules = buildRules();

const NEED = 'Must be taken at Notre Dame: 24 credits of regular courses and 6 credits of research';
const REGULAR: CourseEntry[] = [
  ndCourse('CSE 60641', { term: fall(2026) }), ndCourse('CSE 60111', { term: spring(2027) }), ndCourse('CSE 60321', { term: spring(2027) }), ndCourse('CSE 60427', { term: fall(2027) }),
  ndCourse('CSE 60535', { term: fall(2027) }), ndCourse('CSE 60762', { term: spring(2028) }), ndCourse('CSE 60770', { term: fall(2028) }), ndCourse('CSE 60876', { term: spring(2028) }),
];
const research = (credits: number): CourseEntry => ndCourse('CSE 98900', { term: fall(2028), credits, grade: 'S' });
const student = (courses: CourseEntry[], milestones: Student['milestones'] = {}): Student => phdStudent({ gpa: 3.9, courses, milestones });
const TODAY = '2029-06-01';
const card = (s: Student, withRules = rules): RequirementResult => audit(s, withRules, TODAY).requirements.find((r) => r.id === 'phd.msAlongTheWay')!;
const facts = (r: RequirementResult): string[] => (r.detailParts ?? [r.detail]).filter((p): p is string => typeof p === 'string');
const notes = (r: RequirementResult): string[] => (r.detailParts ?? []).flatMap((p) => (typeof p === 'object' && 'note' in p ? [p.note] : []));

describe('MSCSE along the way: the card says what must be taken at Notre Dame (DGS 2026-12-28)', () => {
  it('before the Oral Candidacy Exam: the need, what is earned so far, and the exam', () => {
    const r = card(student(REGULAR.slice(0, 3)));
    assert.equal(r.statusLabel, 'Not met');
    assert.deepEqual(facts(r), [NEED, 'Earned at Notre Dame so far: 9 credits of regular courses and 0 credits of research', 'Also needed: the Oral Candidacy Exam (OCE)']);
  });

  it('a count past its number does not hide the number', () => {
    // It read "9 of 24 regular-course credits and 17 research credits": nothing said that 6 are needed.
    const r = card(student([...REGULAR.slice(0, 3), research(9)]));
    assert.deepEqual(facts(r).slice(0, 2), [NEED, 'Earned at Notre Dame so far: 9 credits of regular courses and 9 credits of research']);
  });

  it('both counts reached, the exam still to come', () => {
    const r = card(student([...REGULAR, research(6)]));
    assert.deepEqual(facts(r), [NEED, 'Earned at Notre Dame so far: 24 credits of regular courses and 6 credits of research', 'Still needed: the Oral Candidacy Exam (OCE)']);
  });

  it('the exam passed with a count short', () => {
    const r = card(student([...REGULAR.slice(0, 7), research(1)], { candidacyPassed: '2029-04-15' }));
    assert.equal(r.status, 'in_progress');
    assert.deepEqual(facts(r), ['Oral Candidacy Exam (OCE) passed 2029-04-15, as you entered it', NEED, 'Earned at Notre Dame so far: 21 credits of regular courses and 1 credit of research']);
  });

  it('earned: what was earned is the fact, and the need is behind Relevant Policies', () => {
    const r = card(student([...REGULAR, research(9)], { candidacyPassed: '2029-04-15' }));
    assert.equal(r.status, 'met');
    assert.deepEqual(facts(r), ['Oral Candidacy Exam (OCE) passed 2029-04-15, as you entered it', 'Earned at Notre Dame: 24 credits of regular courses and 9 credits of research']);
    assert.ok(notes(r).some((n) => n.startsWith('Only credits earned at Notre Dame count toward this award: 24 credits of regular courses and 6 credits of research — ')), JSON.stringify(notes(r)));
  });

  it('an open card does not repeat the two numbers behind Relevant Policies, and still says what research is', () => {
    const open = notes(card(student(REGULAR.slice(0, 3))));
    assert.ok(open.includes('Only credits earned at Notre Dame count toward this award (§4.5). Credits of research come from research and dissertation, thesis direction or project courses, not independent study'), JSON.stringify(open));
    assert.ok(!open.some((n) => /24 credits of regular courses and 6 credits of research/.test(n)), JSON.stringify(open));
  });

  it('both numbers follow the rules sheet', () => {
    const r = card(student(REGULAR.slice(0, 3)), buildRules({ parameters: { ms_regular_credits_min: '27', ms_project_credits_min: '3' } }));
    assert.equal(facts(r)[0], 'Must be taken at Notre Dame: 27 credits of regular courses and 3 credits of research');
  });

  it('a number missing from the sheet is said, never guessed', () => {
    const r = card(student(REGULAR.slice(0, 3)), buildRules({ parameters: { ms_project_credits_min: null } }));
    assert.equal(r.status, 'cannot_evaluate');
    assert.match(r.detail, /ms_project_credits_min/);
    assert.doesNotMatch(r.detail, /undefined|Must be taken/);
  });
});
