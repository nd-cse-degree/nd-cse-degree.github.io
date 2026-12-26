// The self-check's current semester is the course pages' (DGS 2026-12-26: "make
// the self-check's current semester follow the course pages'"). In the last days
// of December, once the rules sheet is on the spring, the page counts from
// January 1 (src/ui/schedule-terms.ts `dayInCurrentSemester`; its days are in
// schedule-terms.test.ts). Here: what changes then, and what stays the
// calendar's — the date a student typed from a letter, and every date printed.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { audit } from '../src/engine/audit.ts';
import { firstSemesterComplete } from '../src/engine/allocate.ts';
import type { CourseEntry, RequirementResult } from '../src/engine/types.ts';
import { advisorSummary } from '../src/ui/advisor-summary.ts';
import { gradAdminRequests } from '../src/ui/grad-admin-request.ts';
import { allScenarios, buildRules } from './helpers.ts';
import { ndCourse, phdStudent, transferCourse } from './helpers/student.ts';

const DAY = '2026-12-26';
const COUNTED = '2027-01-01';
const rules = buildRules();
const row = (rows: readonly RequirementResult[], id: string): RequirementResult => rows.find((r) => r.id === id)!;

describe('what a semester that has moved on changes in the report', () => {
  const inFall = (over: Partial<CourseEntry> = {}): CourseEntry => ndCourse('CSE 60641', { grade: 'IP', ...over });
  const inSpring = (): CourseEntry => ndCourse('CSE 60111', { grade: 'IP', term: { season: 'spring', year: 2027 } });
  const student = phdStudent({ courses: [inFall(), inSpring()] });

  it('a course of the new semester is in progress, no longer “registered for” it', () => {
    const words = (today: string) => JSON.stringify(row(audit(student, rules, today, DAY).requirements, 'phd.qualifier.core.algorithms'));
    assert.match(words(DAY), /Registered for Spring 2027: /);
    assert.doesNotMatch(words(COUNTED), /Registered for Spring 2027/);
    assert.match(words(COUNTED), /In progress: /);
  });
  it('a course of the semester before is asked for its final grade', () => {
    const asked = (today: string) => audit(student, rules, today, DAY).warnings.some((w) => /Fall 2026 has ended/.test(w));
    assert.equal(asked(DAY), false);
    assert.equal(asked(COUNTED), true);
  });
  it('the first semester is over, so the credit transfer can be requested', () => {
    assert.equal(firstSemesterComplete(student, student.entryTerm, DAY).done, false);
    assert.equal(firstSemesterComplete(student, student.entryTerm, COUNTED).done, true);
  });
});

describe('what stays the calendar’s', () => {
  const letter = (deadline: string, counted: string, day?: string) => {
    const report = audit(phdStudent({ probationLetterDeadline: deadline }), rules, counted, day);
    return { warned: report.warnings.find((w) => w.includes('On probation'))!, state: row(report.requirements, 'shared.goodStanding').deadline!.state };
  };
  it('the deadline of a probation letter: not passed before its day, whatever semester the page is on', () => {
    const open = letter('2026-12-31', COUNTED, DAY);
    assert.match(open.warned, /is 2026-12-31\. /);
    assert.notEqual(open.state, 'overdue');
    const passed = letter('2026-12-21', COUNTED, DAY);
    assert.match(passed.warned, /2026-12-21, has passed/);
    assert.equal(passed.state, 'overdue');
  });
  it('without a second date the two are one, as everywhere else', () => {
    assert.equal(letter('2026-12-31', COUNTED).state, 'overdue');
    assert.notEqual(letter('2026-12-31', DAY).state, 'overdue');
  });
  it('nothing else in a report reads the second date: every scenario, but for a letter', () => {
    let letters = 0;
    for (const sc of allScenarios()) {
      if (sc.student.probationLetterDeadline !== undefined) {
        letters += 1;
        continue;
      }
      const r = buildRules(sc.rules.patch);
      assert.deepEqual(audit(sc.student, r, sc.today, '2020-01-01'), audit(sc.student, r, sc.today), sc.name);
    }
    assert.ok(letters > 0);
  });

  it('the advisor summary prints the day, and names the semester its deadlines are counted from', () => {
    const s = phdStudent({ gpa: 3.6, courses: [ndCourse('CSE 60641')] });
    const { text, html } = advisorSummary(audit(s, rules, COUNTED, DAY), { todayIso: COUNTED, printedIso: DAY, entryTerm: 'Fall 2026', priorStudy: 'None', gpa: 3.6 });
    for (const t of [text, html]) {
      assert.ok(t.includes('as of December 26, 2026 (current semester: Spring 2027).'));
      assert.doesNotMatch(t, /January 1, 2027|2027-01-01/);
    }
  });
  it('and so do the Grad Admin requests: the day', () => {
    const s = phdStudent({ priorMs: 'completed', gpa: 3.6, courses: [transferCourse('CS 50300')] });
    const report = audit(s, rules, COUNTED, DAY);
    const { requests } = gradAdminRequests(report, s, rules, { todayIso: COUNTED, printedIso: DAY, entryTerm: 'Fall 2026', priorStudy: 'M.S.', gpa: 3.6 });
    const made = Object.values(requests).filter((r) => r !== undefined);
    for (const r of made) {
      assert.match(r.text, /Checked with the CSE Graduate Degree Simulation tool on December 26, 2026/);
      assert.doesNotMatch(r.text + r.html, /January 1, 2027|2027-01-01/);
    }
    assert.ok(made.length > 0, 'an invented record with a request to read');
  });
});
