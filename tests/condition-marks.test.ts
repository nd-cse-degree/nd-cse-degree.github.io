// Marks on a card's conditions (DGS 2026-10-06: "In the progress result cards,
// it's hard to see what are met and what are not met. Can you make them
// visible more easily?"). The engine gives each condition a mark — met, in
// progress, waiting for the DGS, not yet — which the page draws in the
// bullet's place with the course table's ✓ ◐ ● ✕. The words stay in the text,
// so the emails and the plain detail are unchanged.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { audit } from '../src/engine/audit.ts';
import type { ConditionMark, DetailPart, Milestones, Student, Term } from '../src/engine/types.ts';
import { buildRules } from './helpers.ts';
import { ndCourse, phdStudent } from './helpers/student.ts';

const rules = buildRules();
const fall = (year: number): Term => ({ season: 'fall', year });
const spring = (year: number): Term => ({ season: 'spring', year });
const REGULAR = ['CSE 60641', 'CSE 60111', 'CSE 60321', 'CSE 60427', 'CSE 60535', 'CSE 60762', 'CSE 60770', 'CSE 60876'];
const student = (courses: number, milestones: Milestones = {}): Student => {
  const terms = [fall(2024), spring(2025), fall(2025), spring(2026)];
  return phdStudent({
    entryTerm: fall(2024),
    bachelorsAwarded: spring(2024),
    gpa: 3.6,
    courses: REGULAR.slice(0, courses).map((id, i) => ndCourse(id, { term: terms[Math.floor(i / 2)]! })),
    fullTimeTermOverrides: terms,
    milestones: { advisorIdentified: '2024-10-01', advisorName: 'Prof. Example', advisorTtt: 'yes', ...milestones },
  });
};
// The Oral Candidacy Exam's line (a date line since 2026-12-19): its
// "Coursework for the exam" items are the conditions that still carry marks.
// The admission card's own six marked conditions went with its checking — the
// admission line is a date and its policies.
const card = (s: Student) => audit(s, rules, '2026-10-06').requirements.find((r) => r.id === 'phd.candidacy')!;
type Lead = { lead: string; items: string[]; marks?: ConditionMark[] };
const leadPart = (parts: DetailPart[] | undefined): Lead => (parts ?? []).find((p): p is Lead => typeof p === 'object' && 'lead' in p)!;

describe('the Oral Candidacy Exam’s line marks each coursework condition (DGS 2026-10-06)', () => {
  it('coursework complete: every item marked met, and the line says the exam’s date box is open', () => {
    const c = card(student(8));
    const lead = leadPart(c.detailParts);
    assert.equal(lead.lead, 'Coursework for the exam');
    assert.deepEqual(lead.items.map((t) => t.replace(/:.*$/, '')), ['Regular-course credits', 'Core knowledge', 'Specialization courses']);
    assert.deepEqual(lead.marks, ['met', 'met', 'met']);
    assert.equal(c.courseworkReady, true);
  });
  it('coursework short: the items carry parallel marks — in progress and not yet are told apart', () => {
    const s = student(6);
    s.courses.push(ndCourse('CSE 60770', { term: fall(2026), grade: 'IP' }));
    const c = card(s);
    const lead = leadPart(c.detailParts);
    assert.equal(lead.marks?.length, lead.items.length);
    const byLabel = Object.fromEntries(lead.items.map((t, i) => [t.replace(/:.*$/, ''), lead.marks![i]]));
    assert.equal(byLabel['Regular-course credits'], 'not_yet');
    assert.equal(byLabel['Core knowledge'], 'met'); // the three areas are one line (DGS 2026-10-27)
    assert.notEqual(c.courseworkReady, true);
  });
  it('the advisor is no longer one of the items: the advisor card asks the tenured or tenure-track question itself', () => {
    const report = audit(student(8, { advisorTtt: 'unsure' }), rules, '2026-10-06');
    const lead = leadPart(report.requirements.find((r) => r.id === 'phd.candidacy')!.detailParts);
    assert.ok(!lead.items.some((t) => /advisor/i.test(t)));
    assert.equal(report.requirements.find((r) => r.id === 'shared.advisor')!.status, 'needs_dgs_review', 'the advisor card still sends “Not sure” to the DGS');
  });
  it('the admission line carries no marked condition and no fact — a date and its policies', () => {
    const c = audit(student(8), rules, '2026-10-06').requirements.find((r) => r.id === 'phd.candidacyAdmission')!;
    assert.equal(c.deadlineOnly, true);
    assert.deepEqual((c.detailParts ?? []).filter((p) => typeof p === 'string' || 'check' in p || 'lead' in p), []);
    assert.ok((c.detailParts ?? []).length > 0, 'its conditions are there as Relevant Policies');
  });
});

// §4.4.1's three areas are one line on the Oral Candidacy Exam's line, as the
// specialization is (DGS 2026-10-27: "fold these … into one core knowledge
// requirement, just like the specialization"), marked by the area furthest behind.
describe('core knowledge is one condition on the Oral Candidacy Exam’s line (DGS 2026-10-27)', () => {
  const leadOf = (s: Student) => {
    const lead = leadPart(card(s).detailParts);
    const i = lead.items.findIndex((t) => t.startsWith('Core knowledge'));
    return { items: lead.items.filter((t) => t.startsWith('Core knowledge')), text: lead.items[i], mark: lead.marks![i] };
  };
  it('one area done, one in progress, one with no course: one line, marked not yet, naming the two open areas', () => {
    const s = { ...student(0), entryTerm: fall(2025) }; // the qualifier's four semesters still running
    s.courses = [ndCourse('CSE 60641', { term: spring(2026) }), ndCourse('CSE 60111', { term: fall(2026), grade: 'IP' })];
    const c = leadOf(s);
    assert.equal(c.items.length, 1);
    assert.equal(c.text, 'Core knowledge: 1 of 3 areas done — Algorithms: in progress (CSE 60111, Fall 2026), Computer Architecture: no course yet');
    assert.equal(c.mark, 'not_yet');
  });
  it('every area done: "Core knowledge: done", marked met', () => {
    const c = leadOf(student(6));
    assert.deepEqual([c.items.length, c.text, c.mark], [1, 'Core knowledge: done', 'met']);
  });
  it('the last open area in progress: marked in progress', () => {
    const s = { ...student(0), entryTerm: fall(2025) };
    s.courses = [ndCourse('CSE 60641', { term: spring(2026) }), ndCourse('CSE 60321', { term: spring(2026) }), ndCourse('CSE 60111', { term: fall(2026), grade: 'IP' })];
    const c = leadOf(s);
    assert.equal(c.text, 'Core knowledge: 2 of 3 areas done — Algorithms: in progress (CSE 60111, Fall 2026)');
    assert.equal(c.mark, 'in_progress');
  });
  // In progress outranks waiting for the DGS, as on the core card (red-team
  // RT-030; DGS 2026-12-11, question 5: option 1).
  it('one area waiting for the DGS and one in progress: marked in progress', () => {
    const s = { ...student(0), entryTerm: fall(2025) };
    s.courses = [
      { courseId: 'CS 3540', title: 'Operating Systems', credits: 3, term: fall(2023), grade: 'A', origin: 'transfer', institution: 'Invented State University', degreeLevel: 'bachelors' },
      ndCourse('CSE 60321', { term: spring(2026) }),
      ndCourse('CSE 60111', { term: fall(2026), grade: 'IP' }),
    ];
    const c = leadOf(s);
    assert.equal(c.text, 'Core knowledge: 1 of 3 areas done — Operating Systems: waiting for the DGS (CS 3540), Algorithms: in progress (CSE 60111, Fall 2026)');
    assert.equal(c.mark, 'in_progress');
  });
  it('past the qualifier deadline, a course in progress is late, not "no course yet"', () => {
    const s = student(0); // entered Fall 2024: the four semesters ended with Spring 2026
    s.courses = [ndCourse('CSE 60641', { term: spring(2026) }), ndCourse('CSE 60321', { term: spring(2026) }), ndCourse('CSE 60111', { term: fall(2026), grade: 'IP' })];
    const c = leadOf(s);
    assert.equal(c.text, 'Core knowledge: 2 of 3 areas done — Algorithms: in progress (CSE 60111, Fall 2026) after the qualifier deadline');
    assert.equal(c.mark, 'not_yet');
  });
});
