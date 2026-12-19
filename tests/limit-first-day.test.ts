// A time limit that falls on a term's first day (red-team RT-004). The eight
// and five years count from the entry term's nominal first day, so with no
// half-year shift they end on another term's first day — worded as already
// past on that day: "Due before Fall 2029", "passed at the start of Fall 2029"
// (DECISIONS 2026-09-05). Every comparison against such a date is exclusive
// (pastDeadline, src/engine/term.ts); a limit a leave moved to mid-term, and
// every end-of-term deadline, keep their own day. A simulated later semester's
// "today" is its first day (DECISIONS 2026-10-09), so a simulated Fall 2029
// must read what the real page reads in Fall 2029.
//
// Since 2026-12-19 (DGS) the limits and the exam's semester are dates the page
// shows and does not check: the same boundary decides "Due …" against "Was
// due …" on their lines, and nothing reads Overdue or goes to the DGS.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { audit } from '../src/engine/audit.ts';
import { pastDeadline } from '../src/engine/term.ts';
import type { Student } from '../src/engine/types.ts';
import { simulationToday } from '../src/ui/simulation.ts';
import { buildRules } from './helpers.ts';
import { phdStudent } from './helpers/student.ts';

const rules = buildRules();
const scenarioStudent = (name: string): Student => JSON.parse(readFileSync(new URL(`./scenarios/${name}.json`, import.meta.url), 'utf8')).student;
const row = (s: Student, today: string, id: string) => {
  const r = audit(s, rules, today).requirements.find((x) => x.id === id);
  assert.ok(r, `${id} is in the report`);
  return r;
};

describe('pastDeadline', () => {
  it('a term’s first day is already past on that day', () => {
    assert.equal(pastDeadline('2029-08-14', '2029-08-15'), false);
    assert.equal(pastDeadline('2029-08-15', '2029-08-15'), true);
    assert.equal(pastDeadline('2030-01-10', '2030-01-10'), true);
    assert.equal(pastDeadline('2030-06-01', '2030-06-01'), true);
  });
  it('an end-of-term or mid-term deadline includes its own day', () => {
    assert.equal(pastDeadline('2030-05-31', '2030-05-31'), false);
    assert.equal(pastDeadline('2030-06-01', '2030-05-31'), true);
    assert.equal(pastDeadline('2030-02-15', '2030-02-15'), false);
    assert.equal(pastDeadline('2030-02-16', '2030-02-15'), true);
  });
});

describe('the eight-year limit on its own day', () => {
  const s = scenarioStudent('clock-phd-8-year-limit-after');

  it('a simulated Fall 2029 reads “Was due before Fall 2029”, with the completion-status note; the day before, “Due”', () => {
    const today = simulationToday({ season: 'fall', year: 2029 }, '2026-12-10');
    assert.equal(today, '2029-08-15');
    const r = row(s, today, 'phd.timeLimit');
    assert.equal(r.dueLine?.label, 'Was due before Fall 2029 — the 8-year limit (approximate)');
    assert.equal(r.dueLine?.passed, true);
    assert.equal(r.status, 'not_applicable');
    assert.equal(r.deadline, undefined);
    assert.match(r.detail, /dissertation completion status \(Academic Code §6\.2\.6\.1\)/);
    const before = row(s, '2029-08-14', 'phd.timeLimit');
    assert.equal(before.dueLine?.label, 'Due before Fall 2029 — the 8-year limit (approximate)');
    assert.equal(before.dueLine?.passed, false);
  });

  it('a defense dated on that day, or the day before, is not read: the same line, and no row or Milestones box for it', () => {
    const plain = audit(s, rules, '2029-09-01');
    for (const defensePassed of ['2029-08-14', '2029-08-15']) {
      const dated = audit({ ...s, milestones: { ...s.milestones, defensePassed } }, rules, '2029-09-01');
      assert.deepEqual(dated.requirements, plain.requirements);
      assert.equal(dated.requirements.find((r) => r.id === 'phd.dissertation.defense'), undefined);
      assert.equal(dated.milestoneDeadlines!.defensePassed, undefined);
      assert.equal(dated.milestoneDeadlines!.dissertationSubmitted, undefined);
    }
  });

  it('a limit one semester of leave moved to mid-term still includes its own day', () => {
    const leave = { ...s, leaveSemesters: 1 };
    const on = row(leave, '2030-02-15', 'phd.timeLimit');
    assert.equal(on.dueLine?.label, 'Due by mid-Spring 2030 — the 8-year limit, extended (approximate)');
    assert.equal(row(leave, '2030-02-16', 'phd.timeLimit').dueLine?.label, 'Was due by mid-Spring 2030 — the 8-year limit, extended (approximate)');
  });

  it('an end-of-term date keeps its own day: the exam’s line reads “Due” on the last day of semester 8 and “Was due” the day after', () => {
    const oce = (today: string) => row(phdStudent(), today, 'phd.candidacy').dueLine!;
    assert.equal(oce('2030-05-31').label, 'Due by the end of Spring 2030 — your semester 8 (approximate)');
    assert.equal(oce('2030-06-01').label, 'Was due by the end of Spring 2030 — your semester 8 (approximate)');
    // The Milestones box beside the exam's date says the same and carries no state.
    const d = audit(phdStudent({ milestones: { candidacyPassed: '2030-05-31' } }), rules, '2030-06-15').milestoneDeadlines!;
    assert.equal(d.candidacyPassed!.state, undefined);
  });
});

describe('the five-year limit on its own day', () => {
  const s = scenarioStudent('clock-ms-5-year-limit-after');

  it('a simulated Fall 2029 reads “Was due before Fall 2029”; the day before, “Due”', () => {
    const r = row(s, simulationToday({ season: 'fall', year: 2029 }, '2026-12-10'), 'ms.timeLimit');
    assert.equal(r.dueLine?.label, 'Was due before Fall 2029 — the 5-year limit (approximate)');
    assert.equal(r.deadline, undefined);
    assert.equal(row(s, '2029-08-14', 'ms.timeLimit').dueLine?.label, 'Due before Fall 2029 — the 5-year limit (approximate)');
  });

  it('a project report dated on that day, or the day before, is not read', () => {
    const plain = audit(s, rules, '2029-09-01');
    for (const projectReportAccepted of ['2029-08-14', '2029-08-15']) {
      const dated = audit({ ...s, milestones: { ...s.milestones, projectReportAccepted } }, rules, '2029-09-01');
      assert.deepEqual(dated.requirements, plain.requirements);
      assert.equal(dated.requirements.find((r) => r.id === 'ms.project.report'), undefined);
    }
  });
});
