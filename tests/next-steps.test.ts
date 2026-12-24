// The "Next steps" block under the dial (DGS 2026-09-27, clarity proposal 1):
// the coursework sentence read off the course lines, the record-level steps
// each shown only when it applies, and the nearest deadline for the empty
// state. Minimal hand-built reports; no DOM.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { audit } from '../src/engine/audit.ts';
import type { AuditReport, CourseLine, RequirementResult, Student } from '../src/engine/types.ts';
import { courseworkSentence, nearestDeadline, nextSteps } from '../src/ui/next-steps.ts';
import { validateStudent } from '../src/ui/state.ts';
import { buildRules } from './helpers.ts';
import { ndCourse, phdStudent } from './helpers/student.ts';

const line = (courseId: string, mark: CourseLine['mark'], text: string): CourseLine => ({ courseId, term: { season: 'fall', year: 2026 }, text, mark, counts: [] });
const row = (id: string, status: RequirementResult['status'], extra: Partial<RequirementResult> = {}): RequirementResult =>
  ({ id, group: 'g', title: id, status, detail: '', citation: { section: '§', quote: '' }, ...extra }) as RequirementResult;
const report = (requirements: RequirementResult[], courseLines: CourseLine[] = []): AuditReport =>
  ({ program: 'phd', requirements, courseLines, summary: { met: 0, conditional: 0, scored: 0 }, warnings: [], tracks: [], reviewFlags: [] }) as unknown as AuditReport;

// An answered earlier-degrees question (2026-10-08): unanswered, Next steps
// leads with asking it (the test at the end of this file).
const ANSWERED: Student['background'] = { bachelors: 'elsewhere', graduate: 'none' };

describe('next steps (DGS 2026-09-27)', () => {
  it('the coursework sentence counts the marks and quotes a refused line’s own reason', () => {
    const r = report([], [
      line('CSE 60641', 'counts', 'counts toward regular courses (3 cr)'),
      line('CSE 60876', 'in_progress', 'in progress — will count toward regular courses (3 cr) when passed'),
      line('MATH 60610', 'pending', 'waiting for the DGS — would count toward regular courses (3 cr) once approved'),
      line('CS 50300', 'excluded', 'not counted — taken before your bachelor’s degree was awarded (Spring 2021), so not as a graduate student (§5.2); may still satisfy the Operating Systems core-knowledge requirement (§4.4.1) after DGS review'),
    ]);
    assert.equal(
      courseworkSentence(r, [], '2030-01-01'),
      'Your coursework: 1 course counts now, 1 is in progress, 1 is waiting for the DGS (MATH 60610), 1 does not count (CS 50300 — taken before your bachelor’s degree was awarded (Spring 2021), so not as a graduate student (§5.2)).',
    );
    assert.equal(courseworkSentence(report([]), [], '2030-01-01'), undefined);
  });
  it('each step appears only when it applies, in the order a student takes them', () => {
    const s: Student = { ...phdStudent(), background: ANSWERED, courses: [{ courseId: 'CSE 60641', credits: 3, term: { season: 'fall', year: 2026 }, grade: 'A', origin: 'nd' }] };
    s.entryTermInferred = { how: 'the admit-term line on your transcript' };
    s.bachelorsAwarded = { season: 'spring', year: 2021 };
    s.bachelorsAwardedInferred = { how: 'the Bachelor of Science awarded 2021-05-16' };
    const r = report([row('shared.advisor', 'unmet'), row('shared.approvals', 'needs_dgs_review')]);
    const steps = nextSteps({ report: r, student: s, review: { unlisted: 1, caseByCase: 1 } });
    assert.deepEqual(steps.map((x) => x.text), [
      'Check what your transcript set — first semester Fall 2026, bachelor’s degree Spring 2021 (Your standing).',
      'Send the review request: 1 course is not in the course rules yet, and 1 needs the DGS’s approval for you.',
      'Enter your advisor’s name under Milestones.',
      'Confirm your advisor approved your coursework and tick the box under Approvals.',
      // No transfer among them: an approval may open nothing to send (red-team RT-040).
      'When the DGS answers, come back to this page — it reads the latest course rules — and tick the box next to each course approved for you; then send any request the Grad Admin card shows as ready.',
      'Send the summary to your advisor whenever you like.',
    ]);
    assert.deepEqual(steps.map((x) => x.href), ['#standing', '#dgs-review', '#milestones', '#milestones', '#grad-admin', undefined]);
    // The rows a step covers leave the attention list (no double listing).
    assert.deepEqual(steps[1]?.covers, ['phd.transfer', 'ms.transfer', 'shared.approvals']);
    assert.deepEqual(steps[2]?.covers, ['shared.advisor']);
  });
  // Simulation mode (DGS 2026-10-09: "no DGS request, grad admin request, or
  // advisor report should be possible"; D7): the sending steps fold into one.
  it('in simulation mode the review, Grad Admin, after-the-answer and advisor-summary steps become ONE "nothing is sent" step carrying their covers', () => {
    const s: Student = { ...phdStudent(), background: ANSWERED, courses: [{ courseId: 'CSE 60641', credits: 3, term: { season: 'fall', year: 2026 }, grade: 'A', origin: 'nd' }] };
    s.entryTermInferred = { how: 'the admit-term line on your transcript' };
    const r = report([row('shared.advisor', 'unmet'), row('shared.approvals', 'needs_dgs_review')]);
    const input = { report: r, student: s, review: { unlisted: 1, caseByCase: 1 }, requests: { transfer: 1, qualifier: true, masters: false } };
    const plain = nextSteps(input);
    assert.equal(plain.filter((x) => x.href === '#dgs-review' || x.href === '#grad-admin' || /advisor whenever/.test(x.text)).length, 5, 'five sending steps outside the mode: the review, the wait, two requests, the summary');
    const steps = nextSteps({ ...input, simulation: true });
    assert.deepEqual(steps.map((x) => x.text), [
      'Check what your transcript set — first semester Fall 2026 (Your standing).',
      'In simulation mode nothing is sent: this plan would put 2 courses before the DGS and 2 requests before the Grad Admin.',
      'Enter your advisor’s name under Milestones.',
      'Confirm your advisor approved your coursework and tick the box under Approvals.',
    ]);
    assert.equal(steps[1]?.href, '#dgs-review', 'in the review step’s place, pointing at its card');
    // The union of the folded steps' covers, so the attention list is unchanged.
    assert.deepEqual(steps[1]?.covers, ['phd.transfer', 'ms.transfer', 'shared.approvals']);
    assert.deepEqual(new Set(steps.flatMap((x) => x.covers ?? [])), new Set(plain.flatMap((x) => x.covers ?? [])));
  });
  it('the one step names what there is: the Grad Admin alone, "items" when the DGS has more than courses, and the plain sentence when nothing would be sent', () => {
    const s: Student = { ...phdStudent(), background: ANSWERED, courses: [{ courseId: 'CSE 60641', credits: 3, term: { season: 'fall', year: 2026 }, grade: 'A', origin: 'nd' }] };
    s.attestations.advisorApprovedPlan = true;
    const settled = report([row('shared.advisor', 'met'), row('shared.approvals', 'not_applicable')]);
    assert.deepEqual(nextSteps({ report: settled, student: s, review: { unlisted: 0, caseByCase: 0 }, requests: { transfer: 3, qualifier: true, masters: false }, simulation: true }), [
      // Counted in requests, one per errand (DGS 2026-12-19) — three courses to transfer are one request.
      { key: 'simulation', waiting: true, text: 'In simulation mode nothing is sent: this plan would put 2 requests before the Grad Admin.', href: '#grad-admin' },
    ]);
    const advisorToDgs = report([row('shared.advisor', 'needs_dgs_review'), row('shared.approvals', 'not_applicable')]);
    const st = nextSteps({ report: advisorToDgs, student: s, review: { unlisted: 1, caseByCase: 0 }, simulation: true });
    // The advisor's step is its own since P4-phd-6, and sends nothing in the mode.
    assert.deepEqual(st, [
      { key: 'simulation', waiting: true, text: 'In simulation mode nothing is sent: this plan would put 2 items before the DGS.', href: '#dgs-review', covers: ['phd.transfer', 'ms.transfer', 'shared.approvals'] },
      { key: 'advisor.faculty', text: 'Your advisor is not tenured or tenure-track CSE faculty (or you are not sure): if they are tenured or tenure-track in another Notre Dame department, the DGS approves them; if not, add a tenured or tenure-track co-advisor under Milestones (§2.3; department policy).', href: '#milestones', covers: ['shared.advisor'] },
    ]);
    assert.deepEqual(nextSteps({ report: settled, student: s, review: { unlisted: 0, caseByCase: 0 }, simulation: true }), [{ key: 'simulation', waiting: true, text: 'In simulation mode nothing is sent — no request or summary goes out from a plan.' }]);
    // Nothing to fold: the list as it is (an empty record has no steps).
    assert.deepEqual(nextSteps({ report: report([row('shared.advisor', 'met')]), student: { ...phdStudent(), background: ANSWERED }, review: { unlisted: 0, caseByCase: 0 }, simulation: true }), []);
  });
  it('a settled record has only the advisor summary left; an empty record has nothing', () => {
    const s: Student = { ...phdStudent(), background: ANSWERED, courses: [{ courseId: 'CSE 60641', credits: 3, term: { season: 'fall', year: 2026 }, grade: 'A', origin: 'nd' }] };
    s.attestations.advisorApprovedPlan = true;
    const r = report([row('shared.advisor', 'met'), row('shared.approvals', 'not_applicable')]);
    assert.deepEqual(nextSteps({ report: r, student: s, review: { unlisted: 0, caseByCase: 0 } }).map((x) => x.text), ['Send the summary to your advisor whenever you like.']);
    // One step per request to the Grad Admin that is ready (DGS 2026-12-19) —
    // until then one "Send the processing request (2 items)".
    assert.deepEqual(nextSteps({ report: r, student: s, review: { unlisted: 0, caseByCase: 0 }, requests: { transfer: 2, qualifier: true, masters: true } }).map((x) => [x.key, x.text, x.href]), [
      ['transfer.send', 'Send the credit transfer request (2 courses) — the Grad Admin submits it to the Graduate School.', '#grad-admin'],
      ['qualifier.send', 'Ask the Grad Admin to record your qualifier’s completed course components (§4.4).', '#grad-admin'],
      ['masters.send', 'Send the MSCSE along the way request — the Grad Admin processes the award (§4.5).', '#grad-admin'],
      ['advisor-summary', 'Send the summary to your advisor whenever you like.', undefined],
    ]);
    assert.deepEqual(nextSteps({ report: r, student: s, review: { unlisted: 0, caseByCase: 0 }, requests: { transfer: 1, qualifier: false, masters: false } }).map((x) => x.text), ['Send the credit transfer request (1 course) — the Grad Admin submits it to the Graduate School.', 'Send the summary to your advisor whenever you like.']);
    assert.deepEqual(nextSteps({ report: report([row('shared.advisor', 'met')]), student: { ...phdStudent(), background: ANSWERED }, review: { unlisted: 0, caseByCase: 0 } }), []);
  });
  it('before the first semester is complete, the credit transfer step gives §5.2’s timing (red-team RT-036)', () => {
    const s: Student = { ...phdStudent(), background: ANSWERED };
    s.attestations.advisorApprovedPlan = true;
    const r = report([row('shared.advisor', 'met'), row('shared.approvals', 'not_applicable')]);
    const steps = (input: { transfer: number; qualifier?: boolean; firstSemesterDone?: boolean }) =>
      nextSteps({ report: r, student: s, review: { unlisted: 0, caseByCase: 0 }, requests: { transfer: input.transfer, qualifier: input.qualifier === true, masters: false }, ...(input.firstSemesterDone === undefined ? {} : { firstSemesterDone: input.firstSemesterDone }) });
    const step = (input: Parameters<typeof steps>[0]) => steps(input).find((x) => x.key === 'transfer.send');
    assert.deepEqual(step({ transfer: 2, firstSemesterDone: false }), { key: 'transfer.send', waiting: true, text: 'Send the credit transfer request (2 courses) once your first semester is complete — the Graduate School considers a transfer request only then (§5.2).', href: '#grad-admin' });
    // Another request ready too: it has its own step and can go now (one
    // request per errand since 2026-12-19 — until then one step said both).
    const both = steps({ transfer: 2, qualifier: true, firstSemesterDone: false });
    assert.equal(both.find((x) => x.key === 'transfer.send')?.waiting, true);
    assert.deepEqual(both.find((x) => x.key === 'qualifier.send'), { key: 'qualifier.send', text: 'Ask the Grad Admin to record your qualifier’s completed course components (§4.4).', href: '#grad-admin' });
    // The first semester complete, or nothing known: as before.
    for (const input of [{ transfer: 2, firstSemesterDone: true }, { transfer: 2 }]) {
      assert.deepEqual(step(input), { key: 'transfer.send', text: 'Send the credit transfer request (2 courses) — the Grad Admin submits it to the Graduate School.', href: '#grad-admin' }, JSON.stringify(input));
    }
    // No transfer to submit: no transfer step, whatever the semester.
    assert.equal(step({ transfer: 0, qualifier: true, firstSemesterDone: false }), undefined);
  });
  it('…and so does the step that waits for the DGS’s answer about a transfer', () => {
    const s: Student = { ...phdStudent(), background: ANSWERED };
    const r = report([row('shared.approvals', 'needs_dgs_review')]);
    const wait = (transfers: number, firstSemesterDone?: boolean) => nextSteps({ report: r, student: s, review: { unlisted: 0, caseByCase: 1, transfers }, ...(firstSemesterDone === undefined ? {} : { firstSemesterDone }) }).find((x) => x.key === 'review.wait')?.text;
    assert.equal(wait(1, false), 'When the DGS answers, come back to this page — it reads the latest course rules — and tick the box next to each course approved for you; then send the credit transfer request once your first semester is complete — the Graduate School considers a transfer request only then (§5.2).');
    assert.equal(wait(1, true), 'When the DGS answers, come back to this page — it reads the latest course rules — and tick the box next to each course approved for you; then send the credit transfer request, and the Grad Admin submits it to the Graduate School.');
    // No transfer among them: nothing waits for the first semester, and the
    // request is sent only if the approval opens one (red-team RT-040).
    assert.equal(wait(0, false), 'When the DGS answers, come back to this page — it reads the latest course rules — and tick the box next to each course approved for you; then send any request the Grad Admin card shows as ready.');
  });
  it('the nearest deadline still ahead names the row and its chip', () => {
    const r = report([
      row('phd.candidacy', 'in_progress', { shortTitle: 'OCE', deadline: { date: '2030-05-31', approx: true, state: 'upcoming', label: 'Due by the end of Spring 2030 — semester 8 (approximate)' } }),
      row('phd.qualifier', 'in_progress', { deadline: { date: '2028-05-31', approx: true, state: 'upcoming', label: 'Due by the end of Spring 2028 (approximate)' } }),
      row('phd.timeLimit', 'met', { deadline: { date: '2027-01-01', approx: true, state: 'done', label: 'Complete' } }),
    ]);
    assert.equal(nearestDeadline(r), 'phd.qualifier: Due by the end of Spring 2028 (approximate)');
    assert.equal(nearestDeadline(report([])), undefined);
  });
});

// The advisor step follows the advisor card (policy review round 3,
// P3-cse-1-2-2; DGS 2026-10-06: "Apply the suggested handling"). Since
// 2026-10-04 the card is also not met with a name on file — the faculty-status
// question unanswered, or answered No or Not sure — and the step still said
// "Enter your advisor’s name". The review-request step now also counts the
// request's non-course items, and says the advisor's when the DGS must
// approve it; neither triggers the "tick the box next to each course" step.
describe('the advisor step and the review request’s other items (P3-cse-1-2-2)', () => {
  const withCourse = (): Student => ({ ...phdStudent(), background: ANSWERED, courses: [{ courseId: 'CSE 60641', credits: 3, term: { season: 'fall', year: 2026 }, grade: 'A', origin: 'nd' }], attestations: { advisorApprovedPlan: true } });
  const steps = (r: AuditReport, review = { unlisted: 0, caseByCase: 0 }) => nextSteps({ report: r, student: withCourse(), review });
  const FLAG = 'Advisor’s faculty status: Prof. Example — not sure whether tenured or tenure-track CSE faculty. A dissertation director must be tenured or tenure-track CSE faculty (§2.3; Academic Code §6.2.7) — an advisor who is tenured or tenure-track in another Notre Dame department needs the DGS’s approval (§2.3); an advisor who is not tenured or tenure-track cannot advise alone — a tenured or tenure-track co-advisor is required (department policy; Academic Code §6.2.7; DGS Handbook §10.3.1).';
  const withFlags = (rows: RequirementResult[], flags: string[]) => ({ ...report(rows), reviewFlags: flags }) as AuditReport;

  it('(b) a name on file, faculty status unanswered: answer it — not “enter the name”', () => {
    const st = steps(report([row('shared.advisor', 'cannot_evaluate')]));
    assert.deepEqual(st.map((x) => x.text), ['Answer under Milestones whether your advisor is tenured or tenure-track CSE faculty (§2.3).', 'Send the summary to your advisor whenever you like.']);
    assert.deepEqual(st[0]?.covers, ['shared.advisor']);
    assert.equal(st[0]?.href, '#milestones');
  });
  // P4-phd-6 (DGS 2026-10-12): the card's two cases, each with its remedy —
  // the DGS's approval for an advisor tenured or tenure-track in another
  // department, a co-advisor for one who is not tenured or tenure-track.
  it('(c) No or Not sure: the two cases, each with its remedy; no “tick the box next to each course”', () => {
    const st = steps(withFlags([row('shared.advisor', 'needs_dgs_review')], [FLAG]));
    assert.deepEqual(st.map((x) => x.text), ['Your advisor is not tenured or tenure-track CSE faculty (or you are not sure): if they are tenured or tenure-track in another Notre Dame department, send the review request for the DGS’s approval; if not, add a tenured or tenure-track co-advisor under Milestones (§2.3; department policy).', 'Send the summary to your advisor whenever you like.']);
    assert.deepEqual(st[0]?.covers, ['shared.advisor']);
    assert.equal(st[0]?.href, '#milestones');
  });
  it('one review-request step for courses and other items, counted as items; the advisor beside it', () => {
    const r = withFlags([row('shared.advisor', 'needs_dgs_review'), row('shared.approvals', 'needs_dgs_review')], [FLAG, 'Readmission: I was readmitted in Fall 2024 …']);
    const st = steps(r, { unlisted: 1, caseByCase: 0 });
    assert.equal(st[0]?.text, 'Send the review request: 1 course is not in the course rules yet, and 1 other item needs the DGS’s decision.');
    assert.deepEqual(st[0]?.covers, ['phd.transfer', 'ms.transfer', 'shared.approvals']);
    assert.equal(st[1]?.text, 'Your advisor is not tenured or tenure-track CSE faculty (or you are not sure): if they are tenured or tenure-track in another Notre Dame department, send the review request for the DGS’s approval; if not, add a tenured or tenure-track co-advisor under Milestones (§2.3; department policy).', 'the advisor has its own step (P4-phd-6)');
    assert.equal(st.filter((x) => x.text.startsWith('Send the review request')).length, 1, 'said once');
  });
  it('other items alone: counted, with no course step after them', () => {
    const st = steps(withFlags([row('shared.advisor', 'met')], ['Readmission: …', 'Time limit: …']));
    assert.deepEqual(st.map((x) => x.text), ['Send the review request: 2 items need the DGS’s decision.', 'Send the summary to your advisor whenever you like.']);
    assert.equal(st[0]?.covers, undefined, 'no course rows to cover');
  });
  // The thesis topic's step (P3-emails-4 (3), DGS 2026-10-07) went on
  // 2026-12-19 with the thesis rows: what comes after the coursework is a
  // date under "Dates to keep in mind", and a date line feeds no step.
  it('an MSCSE thesis record has no step about the thesis topic, the defense or the submission — the engine’s own rows', () => {
    const rules = buildRules();
    const s = phdStudent({ program: 'mscse', msOption: 'thesis', background: ANSWERED, entryTerm: { season: 'fall', year: 2025 }, gpa: 3.5, courses: [ndCourse('CSE 60641', { term: { season: 'fall', year: 2025 } })], milestones: { advisorIdentified: '2025-10-01', advisorName: 'Prof. Example', advisorTtt: 'yes' } });
    for (const today of ['2026-02-01', '2031-02-01']) {
      const r = audit(s, rules, today);
      assert.equal(r.requirements.some((x) => x.id.startsWith('ms.thesis.')), false);
      const st = nextSteps({ report: r, student: s, review: { unlisted: 0, caseByCase: 0 } });
      assert.equal(st.some((x) => /thesis topic|defen[sc]e|submit your thesis|time limit/i.test(x.text)), false, JSON.stringify(st.map((x) => x.text)));
      assert.equal(st.some((x) => (x.covers ?? []).includes('ms.timeLimit')), false);
    }
  });
  it('the MSCSE thesis option says “thesis advisor”', () => {
    const r = { ...report([row('shared.advisor', 'cannot_evaluate')]), program: 'mscse' } as AuditReport;
    assert.equal(steps(r)[0]?.text, 'Answer under Milestones whether your thesis advisor is tenured or tenure-track CSE faculty (§2.3).');
  });
  it('from the engine: a saved record with a name and no answer; then “Not sure”', () => {
    const rules = buildRules();
    const s = (advisorTtt?: 'yes' | 'no' | 'unsure'): Student => ({
      ...phdStudent({ background: ANSWERED, entryTerm: { season: 'fall', year: 2025 }, gpa: 3.5, courses: [ndCourse('CSE 60641', { term: { season: 'fall', year: 2025 } })] }),
      milestones: { advisorIdentified: '2025-10-01', advisorName: 'Prof. Example', ...(advisorTtt ? { advisorTtt } : {}) },
      attestations: { advisorApprovedPlan: true },
    });
    const run = (st: Student) => nextSteps({ report: audit(st, rules, '2026-10-06'), student: st, review: { unlisted: 0, caseByCase: 0 } }).map((x) => x.text);
    assert.ok(run(s()).includes('Answer under Milestones whether your advisor is tenured or tenure-track CSE faculty (§2.3).'));
    assert.ok(!run(s()).some((t) => t.startsWith('Enter your advisor’s name')));
    const unsure = run(s('unsure'));
    assert.equal(unsure[0], 'Your advisor is not tenured or tenure-track CSE faculty (or you are not sure): if they are tenured or tenure-track in another Notre Dame department, send the review request for the DGS’s approval; if not, add a tenured or tenure-track co-advisor under Milestones (§2.3; department policy).', JSON.stringify(unsure));
    assert.ok(!unsure.some((t) => /tick the box next to each course/.test(t)));
    assert.ok(!run(s('yes')).some((t) => /advisor’s (name|faculty status)|tenured or tenure-track/.test(t)), 'a Yes leaves nothing to do');
  });
});

// The earlier-degrees questions moved from the opening dialog to the page (DGS
// 2026-10-08, Option 1): unanswered, Next steps asks for them.
describe('the earlier-degrees questions, asked on the page (2026-10-08)', () => {
  it('unanswered: a step pointing at the Transcripts card; answered: none', () => {
    const r = report([row('shared.advisor', 'met')]);
    const steps = nextSteps({ report: r, student: phdStudent(), review: { unlisted: 0, caseByCase: 0 } });
    // Since DGS 2026-12-08 the questions are the opening dialog's: a record without an answer is asked them from the card's "Answer".
    assert.deepEqual(steps[0], { key: 'earlier-degrees', text: 'Answer the questions about your earlier degrees — “Answer” in the Transcripts card. They decide which earlier transcripts to add and how §5.2 applies to them.', href: '#earlier-degrees' });
    assert.equal(nextSteps({ report: r, student: { ...phdStudent(), background: ANSWERED }, review: { unlisted: 0, caseByCase: 0 } }).length, 0);
  });
});

describe('UI review (2026-10-08): what waits for the student, and what waits for the earlier degrees', () => {
  it('a course waiting on the student’s answer “needs your answer”, with a step', () => {
    const r = report([], [
      line('CSE 60111', 'pending', 'not counted yet — say which degrees this course has already counted toward, next to the course'),
      line('CSE 60999', 'pending', 'waiting for the DGS — would count toward regular courses (3 cr) once approved'),
    ]);
    assert.equal(courseworkSentence(r, ['CSE 60111'], '2030-01-01'), 'Your coursework: 1 needs your answer (CSE 60111), 1 is waiting for the DGS (CSE 60999).');
    const s: Student = { ...phdStudent(), background: ANSWERED, courses: [{ courseId: 'CSE 60111', credits: 3, term: { season: 'fall', year: 2024 }, grade: 'A', origin: 'nd' }] };
    const steps = nextSteps({ report: r, student: s, review: { unlisted: 0, caseByCase: 0 }, needsAnswer: ['CSE 60111', 'CSE 60321'] });
    assert.ok(steps.some((x) => x.text === 'Say which degrees CSE 60111 and CSE 60321 already counted toward — next to each course under Coursework; if you are not sure, ask the DGS.' && x.href === '#coursework'));
  });
  it('before the earlier degrees are answered, a review of earlier coursework only waits — and so does “When the DGS answers”', () => {
    const s: Student = { ...phdStudent(), courses: [{ courseId: 'CS 50300', credits: 3, term: { season: 'fall', year: 2022 }, grade: 'A', origin: 'transfer', institution: 'Purdue University', degreeLevel: 'masters' }] };
    const r = report([row('shared.approvals', 'needs_dgs_review'), row('phd.transfer', 'needs_dgs_review')]);
    const steps = nextSteps({ report: r, student: s, review: { unlisted: 1, caseByCase: 0, earlierOnly: true } });
    assert.ok(steps[0]?.text.startsWith('Answer the questions about your earlier degrees'));
    assert.ok(!steps.some((x) => /review request|When the DGS answers/.test(x.text)), JSON.stringify(steps.map((x) => x.text)));
    assert.deepEqual(steps[0]?.covers, ['shared.approvals', 'phd.transfer', 'ms.transfer']);
  });
  it('a Ph.D. student who finished the Notre Dame MSCSE is told to set the Ph.D. start', () => {
    const s: Student = { ...phdStudent(), background: { bachelors: 'nd-cse', ndIntegrated: true, graduate: 'nd-4plus1', alsoElsewhere: false }, entryTerm: { season: 'fall', year: 2024 }, entryTermInferred: { how: 'the first graduate-level term on your transcript' } };
    const steps = nextSteps({ report: report([]), student: s, review: { unlisted: 0, caseByCase: 0 } });
    assert.equal(steps[0]?.text, 'Set the semester you entered the Ph.D. (Your standing) — Fall 2024, read from your transcript, is your MSCSE’s first semester.');
  });
  it('…and is told the term a degree awarded mid-record suggests (red-team RT-297)', () => {
    const s: Student = { ...phdStudent(), background: { bachelors: 'nd-cse', graduate: 'nd-mscse' }, entryTerm: { season: 'fall', year: 2022 }, entryTermInferred: { how: 'the first graduate-level term on your transcript', alternative: { term: { season: 'fall', year: 2024 }, why: 'your transcript also shows a Master of Science awarded 2024-05-12' } } };
    const steps = nextSteps({ report: report([]), student: s, review: { unlisted: 0, caseByCase: 0 } });
    assert.equal(steps[0]?.text, 'Set the semester you entered the Ph.D. (Your standing) — Fall 2022, read from your transcript, is your MSCSE’s first semester; your transcript suggests Fall 2024.');
    assert.ok(!steps[0]?.text.includes('does not show it'));
  });
});

// UI review item 11 (DGS 2026-10-09: option (b)): a move into CSE from an
// unfinished program in another Notre Dame department keeps that program's
// clock, so the step asks for its first term once the answer says "not finished".
describe('entry term after an unfinished program in another Notre Dame department (item 11, 2026-10-09)', () => {
  const base = (): Student => ({
    ...phdStudent(),
    entryTerm: { season: 'fall', year: 2022 },
    entryTermInferred: {
      how: 'the first graduate-level term in Computer Science and Engineering on your transcript — your graduate terms in Electrical Engineering before it are another program',
      alternative: { term: { season: 'fall', year: 2021 }, why: 'your transcript shows graduate terms in Electrical Engineering from Fall 2021 …', otherProgram: true },
    },
  });
  const stepsOf = (s: Student) => nextSteps({ report: audit(s, buildRules(), '2027-06-01'), student: s, review: { unlisted: 0, caseByCase: 0 } }).map((x) => x.text);
  it('"not finished": the step names the earlier program’s first term, read from the transcript', () => {
    const s = { ...base(), background: { bachelors: 'elsewhere' as const, graduate: 'nd-other' as const, finished: false } };
    const steps = stepsOf(s);
    assert.ok(steps.some((t) => t === 'Set the semester you entered your earlier Notre Dame program (Your standing) — Fall 2022, read from your transcript, is your first CSE semester; a move from an unfinished program keeps that program’s clock, and your transcript shows Fall 2021 (DGS Handbook §3.15).'), steps.join(' | '));
    assert.ok(!steps.some((t) => /Check what your transcript set — first semester/.test(t)), 'not the generic check as well');
  });
  // Red-team RT-163 (2026-12-10): every load rebuilt the flag without
  // otherProgram, so after a reload or Load a file the step and the note fell
  // back to the generic check — and its "Looks right".
  it('"not finished": the step outlasts a reload — the saved record keeps the other-program reading', () => {
    const s = { ...base(), background: { bachelors: 'elsewhere' as const, graduate: 'nd-other' as const, finished: false } };
    const reloaded = validateStudent(JSON.parse(JSON.stringify(s)));
    assert.deepEqual(reloaded.entryTermInferred, s.entryTermInferred);
    assert.ok(stepsOf(reloaded).some((t) => t.startsWith('Set the semester you entered your earlier Notre Dame program (Your standing)')), stepsOf(reloaded).join(' | '));
  });
  it('a reading that is not another program’s stays without the mark after a reload', () => {
    const s = { ...base(), entryTermInferred: { how: 'the first graduate-level term on your transcript', alternative: { term: { season: 'fall' as const, year: 2024 }, why: 'your transcript also shows a Master of Science awarded 2024-05-12', otherProgram: 'yes' as unknown as true } } };
    assert.deepEqual(validateStudent(JSON.parse(JSON.stringify(s))).entryTermInferred, { how: 'the first graduate-level term on your transcript', alternative: { term: { season: 'fall', year: 2024 }, why: 'your transcript also shows a Master of Science awarded 2024-05-12' } });
  });
  it('"finished": the first CSE term stands, with the generic check', () => {
    const s = { ...base(), background: { bachelors: 'elsewhere' as const, graduate: 'nd-other' as const, finished: true } };
    const steps = stepsOf(s);
    assert.ok(!steps.some((t) => /earlier Notre Dame program/.test(t)), steps.join(' | '));
    assert.ok(steps.some((t) => /Check what your transcript set — first semester Fall 2022/.test(t)), steps.join(' | '));
  });
  // Blue-team review 2026-10-17 (U4): with no answer yet the Ph.D. reading's
  // "Looks right" is withheld (app.ts), so the step cannot name it — the
  // earlier-degrees step comes first, and the check follows the answer.
  it('no answer yet: no "Check what your transcript set" for the withheld Ph.D. reading; the earlier-degrees step leads', () => {
    const steps = stepsOf({ ...base(), background: undefined });
    assert.ok(!steps.some((t) => /earlier Notre Dame program|Check what your transcript set/.test(t)), steps.join(' | '));
    assert.ok(steps[0]?.startsWith('Answer the questions about your earlier degrees'), steps.join(' | '));
  });
});

// Blue-team review 2026-10-17 (U4): the check step names only readings the
// page can confirm. A fresh record's entry term is ASSUMED (state.ts), not
// read — it was said as "what your transcript set" with nothing to click; a
// bachelor's known only to be BEFORE a term (the standalone master's,
// 2026-09-20) has nothing to confirm; a Ph.D. reading whose "Looks right"
// waits for the earlier-degrees answer is said to wait.
describe('the check step names only what the page can confirm (U4, 2026-10-17)', () => {
  const run = (s: Student) => nextSteps({ report: report([row('shared.advisor', 'met')]), student: s, review: { unlisted: 0, caseByCase: 0 } });
  it('an assumed entry term is its own "set it" step, never "what your transcript set"', () => {
    const s: Student = { ...phdStudent(), background: ANSWERED, entryTerm: { season: 'fall', year: 2026 }, entryTermInferred: { how: 'assumed' }, courses: [{ courseId: 'CSE 60641', credits: 3, term: { season: 'fall', year: 2026 }, grade: 'A', origin: 'nd' }] };
    const steps = run(s);
    assert.deepEqual(steps[0], { key: 'standing.entry', text: 'Set the semester you entered the program under Your standing — Fall 2026 is only assumed.', href: '#standing' });
    assert.ok(!steps.some((x) => /Check what your transcript set/.test(x.text)), steps.map((x) => x.text).join(' | '));
  });
  it('a "before" bachelor’s reading is left out of the check step; an exact one is in it', () => {
    const s: Student = { ...phdStudent(), background: ANSWERED, entryTermInferred: { how: 'the admit-term line on your transcript' }, bachelorsAwarded: { season: 'summer', year: 2023 }, bachelorsAwardedInferred: { how: 'the first semester on your Purdue University master’s transcript', before: { season: 'fall', year: 2023 } } };
    assert.equal(run(s)[0]?.text, 'Check what your transcript set — first semester Fall 2026 (Your standing).');
    // The "before" reading alone: no check step at all.
    const beforeOnly: Student = { ...s, entryTermInferred: undefined };
    assert.ok(!run(beforeOnly).some((x) => x.key === 'standing.check'), 'nothing to confirm');
    const exact: Student = { ...s, bachelorsAwardedInferred: { how: 'the Bachelor of Science awarded 2023-05-16' }, bachelorsAwarded: { season: 'spring', year: 2023 } };
    assert.equal(run(exact)[0]?.text, 'Check what your transcript set — first semester Fall 2026, bachelor’s degree Spring 2023 (Your standing).');
  });
  it('a Ph.D. reading whose "Looks right" waits for the earlier-degrees answer: the bachelor’s half only, and said to wait', () => {
    const s: Student = { ...phdStudent(), entryTerm: { season: 'fall', year: 2025 }, entryTermInferred: { how: 'the first graduate-level term on your transcript' }, bachelorsAwarded: { season: 'spring', year: 2025 }, bachelorsAwardedInferred: { how: 'the Bachelor of Science awarded 2025-05-18' } };
    const steps = run(s);
    assert.equal(steps.find((x) => x.key === 'standing.check')?.text, 'Check what your transcript set — bachelor’s degree Spring 2025 (Your standing) — the entry term is checked after you answer the earlier-degrees questions.');
    // An admit-term reading is confirmable before the answer, as on the card.
    const admit: Student = { ...s, entryTermInferred: { how: 'the admit-term line on your transcript' } };
    assert.equal(run(admit).find((x) => x.key === 'standing.check')?.text, 'Check what your transcript set — first semester Fall 2025, bachelor’s degree Spring 2025 (Your standing).');
    // Answered: the plain check.
    assert.equal(run({ ...s, background: ANSWERED }).find((x) => x.key === 'standing.check')?.text, 'Check what your transcript set — first semester Fall 2025, bachelor’s degree Spring 2025 (Your standing).');
    // The MSCSE never withholds it.
    assert.equal(run({ ...s, program: 'mscse' }).find((x) => x.key === 'standing.check')?.text, 'Check what your transcript set — first semester Fall 2025, bachelor’s degree Spring 2025 (Your standing).');
  });
});
