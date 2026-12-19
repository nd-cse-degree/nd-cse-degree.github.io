// Simulation mode and planned grades AFTER the simulated semester (red-team
// RT-311; the DGS's answer to question 24, 2026-12-11, option 2a: "Leave such
// courses out of the audit in the mode, with one note saying how many were set
// aside; milestone dates still count").
//
// The mode tells the student to plan courses "with the grades you expect"; the
// real page counts a final grade dated after today with a "usually a typo"
// warning (DGS 2026-09-13). So in the mode, a planned course graded for a
// semester after the simulated one is left out of the report — picking a later
// semester counts it — and the plan keeps every row. The record here is
// invented, in the shape of the e2e's example M.S. record.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { audit } from '../src/engine/audit.ts';
import type { CourseEntry, Grade, Student, Term } from '../src/engine/types.ts';
import { planCourseLines, setAsideNote, simulatedPlan, simulationToday } from '../src/ui/simulation.ts';
import { buildRules } from './helpers.ts';

const rules = buildRules();
const REAL = '2026-12-10';
const fall = (year: number): Term => ({ season: 'fall', year });
const spring = (year: number): Term => ({ season: 'spring', year });
const nd = (courseId: string, credits: number, term: Term, grade: Grade): CourseEntry => ({ courseId, credits, term, grade, origin: 'nd' });

/** Fall 2025 – Fall 2026 as taken, then a plan graded through Spring 2029 —
 * with the Fall 2028 course typed BEFORE the Spring 2027 one, so the rows after
 * it change number in the audit's copy. */
const plan = (): Student =>
  ({
    schemaVersion: 1,
    program: 'mscse',
    msOption: 'project',
    entryTerm: fall(2025),
    bachelorsAwarded: spring(2025),
    priorMs: 'none',
    background: { bachelors: 'elsewhere', graduate: 'none' },
    gpa: 3.6,
    milestones: { advisorIdentified: '2026-09-10', advisorName: 'Prof. Example', advisorTtt: 'yes', projectReportAccepted: '2029-04-20' },
    attestations: { advisorApprovedPlan: true },
    courses: [
      nd('CSE 60641', 3, fall(2025), 'A'),
      nd('CSE 60535', 3, fall(2025), 'A-'),
      nd('CSE 40113', 3, fall(2025), 'B+'),
      nd('CSE 60770', 3, spring(2026), 'A'),
      nd('CSE 60424', 3, spring(2026), 'B+'),
      nd('CSE 40166', 3, spring(2026), 'B'),
      nd('CSE 60625', 3, fall(2026), 'A-'),
      nd('CSE 68902', 6, fall(2026), 'A-'),
      nd('CSE 60427', 3, fall(2028), 'A'), // index 8: after Spring 2027
      nd('CSE 60111', 3, spring(2027), 'A'), // index 9: in Spring 2027
      nd('CSE 60868', 3, spring(2029), 'A-'),
      nd('CSE 60321', 3, spring(2029), 'B+'),
      nd('CSE 60884', 3, fall(2028), 'IP'), // planned, no grade yet: not a final grade, so kept as on the real page
    ],
  }) as Student;

describe('simulated Spring 2027 with a plan graded through Spring 2029 (Q24, option 2a)', () => {
  const today = simulationToday(spring(2027), REAL);
  const student = plan();
  const p = simulatedPlan(student, today);

  it('leaves out the three courses with a final grade after Spring 2027, and keeps every row of the plan', () => {
    assert.deepEqual(
      p.setAside.map(({ c, index }) => [c.courseId, index]),
      [
        ['CSE 60427', 8],
        ['CSE 60868', 10],
        ['CSE 60321', 11],
      ],
    );
    assert.equal(student.courses.length, 13);
    assert.equal(p.student.courses.length, 10);
    assert.ok(p.student.courses.some((c) => c.courseId === 'CSE 60884'), 'an IP row after the simulated semester stays, as on the real page');
  });

  it('the report counts none of the 9 credits after Spring 2027, and gives no “usually a typo” warning', () => {
    const report = audit(p.student, rules, today);
    const total = report.requirements.find((r) => r.id === 'ms.credits.total')!;
    // The whole plan read Met on its later grades (the test rules leave three
    // earlier courses waiting for the ADGS, so the copy reads 21 complete).
    assert.match(audit(student, rules, today).requirements.find((r) => r.id === 'ms.credits.total')!.detail, /^30 credits — the 30-credit minimum is met\./);
    assert.match(total.detail, /^21 of 30 credits complete\./);
    for (const id of ['CSE 60427', 'CSE 60868', 'CSE 60321']) assert.ok(!report.courseLines.some((l) => l.courseId === id), `${id} is not in the audit`);
    assert.ok(!report.warnings.some((w) => /usually a typo/.test(w)), report.warnings.join(' | '));
  });

  // Only courses are set aside: the plan's copy keeps every milestone as
  // entered — the ones the page reads (the advisor card is Met on its dated
  // identification) and an older file's ones it no longer reads (the project
  // report's date, a date the page shows and does not check since 2026-12-19),
  // so saving the plan writes them back.
  it('milestone dates are not set aside: the advisor’s date still counts, and a date the page no longer reads stays on the record', () => {
    assert.deepEqual(p.student.milestones, student.milestones);
    assert.equal(p.student.milestones.projectReportAccepted, '2029-04-20');
    const report = audit(p.student, rules, today);
    assert.equal(report.requirements.find((r) => r.id === 'shared.advisor')!.status, 'met');
    assert.equal(report.requirements.some((r) => r.id === 'ms.project.report'), false);
    assert.equal(report.requirements.find((r) => r.id === 'ms.timeLimit')!.title, 'Project report accepted — all MSCSE requirements complete');
  });

  it('the coursework table gets a line for every row of the plan, by the plan’s row number', () => {
    const lines = planCourseLines(audit(p.student, rules, today).courseLines, p, spring(2027));
    const byIndex = new Map(lines.filter((l) => l.entryIndex !== undefined).map((l) => [l.entryIndex!, l]));
    // CSE 60111 is row 9 of the plan and row 8 of the audit's copy.
    assert.equal(byIndex.get(9)?.courseId, 'CSE 60111');
    assert.notEqual(byIndex.get(9)?.mark, 'excluded');
    const left = byIndex.get(8)!;
    assert.equal(left.courseId, 'CSE 60427');
    assert.equal(left.mark, 'excluded');
    assert.equal(left.text, 'Left out of this simulation: graded for Fall 2028, after Spring 2027 — pick Fall 2028 as the current semester in this simulation to count it.');
    assert.equal(byIndex.get(11)?.text, 'Left out of this simulation: graded for Spring 2029, after Spring 2027 — pick Spring 2029 as the current semester in this simulation to count it.');
    for (let i = 0; i < student.courses.length; i++) assert.equal(byIndex.get(i)?.courseId, student.courses[i]!.courseId, `row ${i}`);
  });

  it('one note in the banner, with the count', () => {
    assert.equal(setAsideNote(p.setAside.length, spring(2027)), '3 planned courses with a grade for a semester after Spring 2027 are left out of this report — pick a later current semester in this simulation to count them.');
    assert.equal(setAsideNote(1, spring(2027)), '1 planned course with a grade for a semester after Spring 2027 is left out of this report — pick its semester as the current semester in this simulation to count it.');
    assert.equal(setAsideNote(0, spring(2027)), undefined);
  });
});

describe('what the mode leaves alone', () => {
  it('simulating Spring 2029 leaves nothing out: the audit reads the plan itself', () => {
    const student = plan();
    const p = simulatedPlan(student, simulationToday(spring(2029), REAL));
    assert.equal(p.setAside.length, 0);
    assert.equal(p.student, student);
  });

  it('the real page still counts a future-dated final grade, with its warning (DGS 2026-09-13)', () => {
    const report = audit(plan(), rules, '2027-01-15');
    assert.ok(report.warnings.some((w) => /^CSE 60427 is dated Fall 2028, which is after Spring 2027 — it is still counted, but check the term/.test(w)), report.warnings.join(' | '));
  });
});
