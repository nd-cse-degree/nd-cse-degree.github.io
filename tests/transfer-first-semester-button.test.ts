// The credit transfer request waits for the first semester (DGS 2026-12-20:
// "Credit transfer can be requested after the student finish the first
// semester. Do not enable the credit transfer request button until then.").
// CSE §5.2: "A request for credit transfer is considered only after a student
// has completed one semester in a Notre Dame graduate degree program." The
// test of "completed" is the one the transfer row, Next steps and the advisor
// summary already apply (allocate.ts `firstSemesterComplete`, DGS 2026-10-06):
// the entry term has ended — the day after its nominal end, as the advisor
// deadline reads it — or a finished earlier Notre Dame graduate program meets
// it from the start. Until then the button is inactive (no request is built),
// its lines still list what it will submit, the card's chip does not count it,
// and Next steps keeps its waiting step. The card's own sentences are checked
// in the browser (scripts/e2e/drive-app.mjs, checkTransferWaitsForFirstSemester).
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { audit } from '../src/engine/audit.ts';
import type { Student } from '../src/engine/types.ts';
import { termLabel } from '../src/engine/term.ts';
import { nextSteps } from '../src/ui/next-steps.ts';
import { firstSemesterComplete } from '../src/engine/allocate.ts';
import { normalizeEntryTerm } from '../src/engine/term.ts';
import { gradAdminAll } from './helpers/grad-admin.ts';
import { buildRules } from './helpers.ts';
import { phdStudent, transferCourse } from './helpers/student.ts';

const rules = buildRules(); // fixture ExternalCourses tab: CS 50300 transferable=yes for the Ph.D.

// A new Ph.D. student with a finished master's elsewhere, one of whose courses
// the course rules already recommend for transfer (a final A on the record).
const student = (over: Partial<Student> = {}): Student =>
  phdStudent({
    priorMs: 'completed',
    background: { bachelors: 'elsewhere', graduate: 'elsewhere', finished: true },
    courses: [transferCourse('CS 50300', 'Operating Systems', { degreeLevel: 'masters' })],
    ...over,
  });

/** What the page builds on `today`: the requests, and the Next steps fed as render() feeds them. */
const page = (s: Student, today: string) => {
  const report = audit(s, rules, today);
  const all = gradAdminAll(report, s, rules, { todayIso: today, entryTerm: termLabel(s.entryTerm), priorStudy: 'Completed prior M.S. or Ph.D.' });
  const toSubmit = all.items.transfers.filter((t) => t.recorded !== true).length;
  const steps = nextSteps({
    report,
    student: s,
    review: { unlisted: 0, caseByCase: 0 },
    requests: { transfer: all.items.ready.transfer || all.items.firstSemester !== undefined ? toSubmit : 0, qualifier: all.items.ready.qualifier, masters: all.items.ready.masters },
    firstSemesterDone: firstSemesterComplete(s, normalizeEntryTerm(s.entryTerm).term, today).done,
  });
  return { all, step: steps.find((x) => x.key === 'transfer.send') };
};

describe('the credit transfer button waits for the first semester (DGS 2026-12-20)', () => {
  it('a fall entrant in the first semester: no request, the course still listed, the day it opens given', () => {
    const { all, step } = page(student(), '2026-12-20');
    assert.equal(all.requests.transfer, undefined, 'no credit transfer request is built: the button is inactive');
    assert.equal(all.items.ready.transfer, false);
    assert.deepEqual(all.items.firstSemester, { term: { season: 'fall', year: 2026 }, opens: '2027-01-01' });
    assert.deepEqual(all.items.transfers.map((t) => t.courseId), ['CS 50300'], 'what it will submit is still known');
    assert.equal(all.items.lines.transfer.length, 1, 'and listed under the button');
    assert.match(all.items.lines.transfer[0]!, /^CS 50300 \(Purdue University\) — transfer 3 credits, recommended by the DGS in the course rules, to be submitted to the Graduate School \(§5\.2\)$/);
    assert.equal(all.items.count, GRAD_COUNT(all.items.ready), 'the chip counts only the requests that can be sent');
    assert.ok(!all.list.some((r) => r.kind === 'transfer'));
    // Next steps keeps the step, waiting, with the transfer row's timing (red-team RT-036).
    assert.ok(step !== undefined, 'the step is there');
    assert.equal(step.waiting, true);
    assert.equal(step.text, 'Send the credit transfer request (1 course) once your first semester is complete — the Graduate School considers a transfer request only then (§5.2).');
  });

  it('still held on the last day of the term, as the engine dates it (December 31)', () => {
    const { all } = page(student(), '2026-12-31');
    assert.equal(all.requests.transfer, undefined);
    assert.deepEqual(all.items.firstSemester?.opens, '2027-01-01');
  });

  it('from the day after: the request is built, the button active, the step no longer waits', () => {
    const { all, step } = page(student(), '2027-01-01');
    assert.equal(all.items.firstSemester, undefined);
    assert.equal(all.items.ready.transfer, true);
    assert.ok(all.requests.transfer !== undefined, 'the credit transfer request is built');
    assert.match(all.requests.transfer.text, /\nI am asking you to start the transfer of 3 credits from the course listed below to my Notre Dame record, /);
    assert.match(all.requests.transfer.text, /\tCS 50300\tOperating Systems\t3\t3\t/);
    assert.equal(all.items.count, GRAD_COUNT(all.items.ready));
    assert.ok(step !== undefined && step.waiting !== true);
    assert.equal(step.text, 'Send the credit transfer request (1 course) — the Grad Admin submits it to the Graduate School.');
  });

  it('a spring entrant: the button opens the day after the spring ends (June 1)', () => {
    const s = student({ entryTerm: { season: 'spring', year: 2027 } });
    assert.deepEqual(page(s, '2027-05-31').all.items.firstSemester, { term: { season: 'spring', year: 2027 }, opens: '2027-06-01' });
    assert.equal(page(s, '2027-05-31').all.requests.transfer, undefined);
    assert.ok(page(s, '2027-06-01').all.requests.transfer !== undefined, 'the summer after a spring entry counts as done (DGS 2026-10-06)');
  });

  it('a summer early start is read as the fall it leads into, as every row reads it', () => {
    const s = student({ entryTerm: { season: 'summer', year: 2026 } });
    assert.deepEqual(page(s, '2026-12-20').all.items.firstSemester, { term: { season: 'fall', year: 2026 }, opens: '2027-01-01' });
  });

  it('a finished earlier Notre Dame graduate program meets the first semester from the start (DGS 2026-10-06, answer (b))', () => {
    for (const over of [{ ndMasters: { term: { season: 'spring', year: 2026 } } }, { background: { bachelors: 'elsewhere', graduate: 'nd-other', finished: true } }] as Partial<Student>[]) {
      const { all } = page(student(over), '2026-09-15');
      assert.equal(all.items.firstSemester, undefined, JSON.stringify(over));
      assert.deepEqual(all.items.transfers.map((t) => t.courseId), ['CS 50300']);
      assert.equal(all.items.ready.transfer, true);
      assert.ok(all.requests.transfer !== undefined, 'the button is active in the first weeks');
    }
  });

  it('nothing to submit and the first semester not over: no step, nothing held to send', () => {
    const s = student({ courses: [] });
    const { all, step } = page(s, '2026-12-20');
    assert.equal(all.requests.transfer, undefined);
    assert.deepEqual(all.items.firstSemester, { term: { season: 'fall', year: 2026 }, opens: '2027-01-01' }, 'the card still says when it could open');
    assert.equal(step, undefined);
  });

  it('a course ticked as recorded is not held or asked for: there is nothing to send', () => {
    const s = student({ attestations: { transferRecorded: true } });
    const { all, step } = page(s, '2026-12-20');
    assert.equal(all.requests.transfer, undefined);
    assert.equal(step, undefined);
  });
});

/** How many requests the chip counts: those ready to send. */
function GRAD_COUNT(ready: Record<string, boolean>): number {
  return Object.values(ready).filter(Boolean).length;
}
