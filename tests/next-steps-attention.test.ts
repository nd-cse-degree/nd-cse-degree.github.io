// The report's Next steps list (policy review round 3, P3-chg-phd-2; DGS
// 2026-10-06: "Apply the suggested handling"). From 2026-10-06 an Oral
// Candidacy Exam overdue or due this or next semester was listed, and a final
// submission was no step before its defense was dated.
//
// Since 2026-12-19 (DGS: the page checks the course-relevant requirements;
// what comes after shows its date only) none of these is a step at all: the
// exam, admission to candidacy, the dissertation and the MSCSE's thesis are
// dates under "Dates to keep in mind", and a date line is never a Next step,
// however far past its date. This file pins that, and the rows that still are.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { audit } from '../src/engine/audit.ts';
import type { Milestones, Student, Term } from '../src/engine/types.ts';
import { nextSteps } from '../src/ui/next-steps.ts';
import { attentionRows, attentionText } from '../src/ui/report.ts';
import { buildRules } from './helpers.ts';
import { ndCourse, phdStudent } from './helpers/student.ts';

const rules = buildRules();
const fall = (year: number): Term => ({ season: 'fall', year });
const spring = (year: number): Term => ({ season: 'spring', year });
const REGULAR = ['CSE 60641', 'CSE 60111', 'CSE 60321', 'CSE 60427', 'CSE 60535', 'CSE 60762', 'CSE 60770', 'CSE 60876'];

/** Coursework over the first four semesters, those four ticked full-time, a TTT advisor and the RCR training — no OCE date. */
function ready(entry: number, milestones: Milestones = {}): Student {
  const terms = [fall(entry), spring(entry + 1), fall(entry + 1), spring(entry + 2)];
  return phdStudent({
    entryTerm: fall(entry),
    bachelorsAwarded: spring(entry),
    gpa: 3.6,
    courses: REGULAR.map((id, i) => ndCourse(id, { term: terms[Math.floor(i / 2)]! })),
    fullTimeTermOverrides: terms,
    milestones: { advisorIdentified: `${entry}-10-01`, advisorName: 'Prof. Example', advisorTtt: 'yes', rcrTrainingCompleted: `${entry + 1}-09-15`, ...milestones },
  });
}
const listed = (s: Student, today: string): string[] => attentionRows(audit(s, rules, today)).map((r) => r.id);

describe('Next steps: a date the page does not check is never a step', () => {
  it('an exam past its eighth semester is not listed (Fall 2022 entrant, 2026-10-05); nor is admission', () => {
    const report = audit(ready(2022), rules, '2026-10-05');
    const oce = report.requirements.find((r) => r.id === 'phd.candidacy')!;
    assert.equal(oce.dueLine?.label, 'Was due by the end of Spring 2026 — your semester 8 (approximate)');
    assert.equal(oce.deadline, undefined);
    const ids = attentionRows(report).map((r) => r.id);
    for (const id of ['phd.candidacy', 'phd.candidacyAdmission', 'phd.qualifier.research', 'phd.timeLimit']) assert.ok(!ids.includes(id), `${id}: ${JSON.stringify(ids)}`);
    assert.ok(!attentionRows(report).some((r) => r.deadlineOnly));
  });
  it('an exam due next semester is not listed either (Fall 2023 entrant, seventh semester)', () => {
    const report = audit(ready(2023), rules, '2026-10-05');
    assert.equal(report.requirements.find((r) => r.id === 'phd.candidacy')!.dueLine?.label, 'Due by the end of Spring 2027 — your semester 8 (approximate)');
    assert.ok(!attentionRows(report).some((r) => r.deadlineOnly));
    assert.ok(!nextSteps({ report, student: ready(2023), review: { unlisted: 0, caseByCase: 0 } }).some((x) => /Oral Candidacy|OCE|candidacy exam/i.test(x.text)));
  });
  it('an OCE years away is not a step; nor is the submission for a first-semester student', () => {
    const first = phdStudent({ entryTerm: fall(2026), gpa: 3.6, courses: [ndCourse('CSE 60641', { term: fall(2026), grade: 'IP' })] });
    const ids = listed(first, '2026-10-05');
    assert.ok(!ids.includes('phd.candidacy'));
    assert.ok(!ids.includes('phd.dissertation.submitted'), JSON.stringify(ids));
  });
  it('once the OCE is dated, it leaves the list and admission can join it', () => {
    const ids = listed(ready(2022, { candidacyPassed: '2026-09-20' }), '2026-10-05');
    assert.ok(!ids.includes('phd.candidacy'));
    assert.ok(!ids.includes('phd.dissertation.submitted'), 'still no defense');
  });
  // Simulation mode (DGS 2026-10-09; D7): the folded "nothing is sent" step
  // carries the union of the sending steps' covers, so the rows the list
  // leaves out are exactly the same in and out of the mode.
  it('in simulation mode the attention rows are unchanged: the one folded step covers what the sending steps covered', () => {
    const s = ready(2022, { candidacyPassed: '2026-09-20' });
    const report = audit(s, rules, '2026-10-05');
    const input = { report, student: s, review: { unlisted: 1, caseByCase: 0 }, processingCount: 3 };
    const plain = nextSteps(input);
    const folded = nextSteps({ ...input, simulation: true });
    assert.ok(plain.some((x) => x.href === '#dgs-review') && plain.some((x) => x.href === '#grad-admin'), 'the record has sending steps to fold');
    assert.equal(folded.filter((x) => /^In simulation mode nothing is sent/.test(x.text)).length, 1, 'said once');
    assert.ok(!folded.some((x) => (x.href === '#dgs-review' || x.href === '#grad-admin') && !/^In simulation mode/.test(x.text)), 'no other step sends');
    const covered = (steps: typeof plain) => new Set(steps.flatMap((x) => x.covers ?? []));
    assert.deepEqual(covered(folded), covered(plain));
    assert.deepEqual(
      attentionRows(report, covered(folded)).map((r) => r.id),
      attentionRows(report, covered(plain)).map((r) => r.id),
    );
  });
  it('the MSCSE thesis: no row and no step for the defense or the submission, before the limit or after it', () => {
    const thesis: Student = phdStudent({
      program: 'mscse',
      msOption: 'thesis',
      entryTerm: fall(2025),
      bachelorsAwarded: spring(2025),
      gpa: 3.6,
      courses: [ndCourse('CSE 60641', { term: fall(2025) })],
      milestones: { advisorIdentified: '2025-10-01', advisorName: 'Prof. Example' },
    });
    for (const today of ['2026-10-05', '2031-10-05']) {
      const report = audit(thesis, rules, today);
      assert.equal(report.requirements.some((r) => r.id.startsWith('ms.thesis.')), false);
      const limit = report.requirements.find((r) => r.id === 'ms.timeLimit')!;
      assert.equal(limit.title, 'Thesis defended and submitted — all MSCSE requirements complete');
      assert.equal(limit.dueLine?.passed, today > '2030-08-31');
      assert.ok(!attentionRows(report).some((r) => r.deadlineOnly || r.id === 'ms.timeLimit'), today);
    }
  });
});

// Next steps printed the seminar row's first sentence — CSE 63801's, normally
// the seminar already passed — and never named the open one (red-team RT-018,
// 2026-12-10). A leading done seminar is skipped, as the advisor email already
// drops it (DGS 2026-09-23); the card is unchanged.
describe('Next steps names the open seminar, not the one done', () => {
  const seminarStudent = (courses: { id: string; term: Term; grade?: 'S' | 'IP' }[]) =>
    phdStudent({
      entryTerm: fall(2025),
      gpa: 3.5,
      courses: [ndCourse('CSE 60111', { term: fall(2025) }), ...courses.map((c) => ndCourse(c.id, { term: c.term, credits: 1, grade: c.grade ?? 'S' }))],
    });
  const seminarLine = (s: Student, today: string): string => {
    const row = attentionRows(audit(s, rules, today)).find((r) => r.id === 'phd.seminar');
    assert.ok(row, `the seminar row is on the list on ${today}`);
    return attentionText(row);
  };
  for (const today of ['2026-03-10', '2026-12-10'])
    it(`one seminar passed, the other not taken (${today})`, () => {
      const line = seminarLine(seminarStudent([{ id: 'CSE 63801', term: fall(2025) }]), today);
      assert.match(line, /CSE 63802/);
      assert.doesNotMatch(line, /CSE 63801: done/);
    });
  it('the second in progress', () => {
    const line = seminarLine(seminarStudent([{ id: 'CSE 63801', term: fall(2025) }, { id: 'CSE 63802', term: spring(2026), grade: 'IP' }]), '2026-03-10');
    assert.match(line, /^CSE 63802: in progress/);
  });
  it('both passed, the second after the first year: the next statement, not a done seminar', () => {
    const line = seminarLine(seminarStudent([{ id: 'CSE 63801', term: fall(2025) }, { id: 'CSE 63802', term: spring(2027) }]), '2027-06-01');
    assert.notEqual(line, '');
    assert.doesNotMatch(line, /: done\b/);
    assert.match(line, /^Taken after/);
  });
});
