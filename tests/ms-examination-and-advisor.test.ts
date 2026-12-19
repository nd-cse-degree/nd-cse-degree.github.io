// Policy review 2026-10-04 (DGS: "Apply the suggested handling"), as it stands
// since 2026-12-19 (DGS: the MSCSE's thesis and project milestones are not
// checked on the page — they are named on the time-limit line, the one date
// kept for them):
// P2-ac-5b-6.1-11 — Academic Code §6.1.5's timing: the master's examination
//   (for CSE, the project report or the thesis defense) by the end of the term
//   after the coursework; a policy on the time-limit line.
// P2-ac-5b-6.1-12 — a failed thesis defense: one retake, by the end of the
//   following semester (Academic Code §6.1.5); a policy on a thesis record's
//   line.
// P2-ac-6.2-app-8 — a Ph.D. advisor who is tenured or tenure-track CSE
//   faculty (CSE §2.3; Academic Code §6.2.7), as the student answers it.
//   Unchanged: the advisor row stays fully checked (DGS 2026-12-19, row 8).
// P2-ac-5b-6.1-14 — the thesis topic, proposed with the advisor's approval
//   for the program's (Academic Code §6.1.7): a policy on a thesis record's
//   line.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { audit } from '../src/engine/audit.ts';
import type { DetailPart, Milestones, Student } from '../src/engine/types.ts';
import { validateStudent } from '../src/ui/state.ts';
import { buildRules } from './helpers.ts';
import { ndCourse, phdStudent } from './helpers/student.ts';

const rules = buildRules();
const fall = (year: number) => ({ season: 'fall' as const, year });
const spring = (year: number) => ({ season: 'spring' as const, year });
const REGULAR = ['CSE 60641', 'CSE 60111', 'CSE 60321', 'CSE 60427', 'CSE 60535', 'CSE 60762', 'CSE 60770', 'CSE 60876'];
/** An MSCSE student (Fall 2024) whose 24 regular credits end in Spring 2026. */
const ms = (msOption: Student['msOption'], milestones: Milestones = {}): Student => ({
  schemaVersion: 1,
  program: 'mscse',
  msOption,
  entryTerm: fall(2024),
  priorMs: 'none',
  gpa: 3.5,
  courses: REGULAR.map((id, i) => ndCourse(id, { term: [fall(2024), spring(2025), fall(2025), spring(2026)][Math.floor(i / 2)]! })),
  milestones: { advisorIdentified: '2024-10-01', advisorName: 'Prof. Example', ...milestones },
  attestations: {},
});
const row = (s: Student, id: string, today: string) => audit(s, rules, today).requirements.find((r) => r.id === id)!;

const notesOf = (r: { detailParts?: DetailPart[] }): string[] =>
  (r.detailParts ?? []).filter((p): p is { note: string } => typeof p === 'object' && 'note' in p).map((p) => p.note);
const limit = (s: Student, today: string) => row(s, 'ms.timeLimit', today);
/** The rows that left the page on 2026-12-19. */
const GONE = ['ms.thesis.topic', 'ms.thesis.defense', 'ms.thesis.submitted', 'ms.project.report'];

describe('Academic Code §6.1.5: the master’s examination by the end of the term after the coursework', () => {
  const RULE = 'Academic Code §6.1.5 expects the master’s examination — for CSE, the project report or the thesis defense — by the end of the term after your coursework';
  it('a policy on the time-limit line of every route, before that term and after it', () => {
    for (const option of ['project', 'thesis', 'undecided'] as const) {
      for (const today of ['2026-10-04', '2027-01-15']) assert.ok(notesOf(limit(ms(option), today)).includes(RULE), `${option} ${today}`);
    }
  });
  it('nothing is timed against it: the same line whether a route is dated or not, and no row for either route', () => {
    const open = audit(ms('project'), rules, '2027-01-15');
    const dated = audit(ms('project', { projectReportAccepted: '2026-12-01' }), rules, '2027-01-15');
    assert.deepEqual(dated.requirements, open.requirements);
    for (const id of GONE) assert.equal(open.requirements.find((r) => r.id === id), undefined, id);
    assert.doesNotMatch(limit(ms('project'), '2027-01-15').detail, /confirm your timeline/);
  });
});

describe('a failed thesis defense: one retake, by the end of the following semester (Academic Code §6.1.5)', () => {
  const RULE = /you must pass the oral thesis defense examination \(§3\.4\); after a failed attempt, one retake if the program recommends it, by the end of the following semester \(Academic Code §6\.1\.5\)$/;
  it('a policy on a thesis record’s time-limit line; not on a project record’s', () => {
    assert.ok(notesOf(limit(ms('thesis'), '2026-10-04')).some((n) => RULE.test(n)));
    assert.ok(notesOf(limit(ms('undecided'), '2026-10-04')).some((n) => RULE.test(n)));
    assert.ok(!notesOf(limit(ms('project'), '2026-10-04')).some((n) => RULE.test(n)));
  });
  it('a fail and a pass dated in an older file are not read: no retake clock, no Overdue, no question for the ADGS', () => {
    const plain = audit(ms('thesis'), rules, '2027-04-01');
    for (const milestones of [{ thesisDefenseFailed: '2026-04-20' }, { thesisDefenseFailed: '2026-04-20', thesisDefensePassed: '2026-11-20' }, { thesisDefenseFailed: '2026-04-20', thesisDefensePassed: '2027-03-01' }]) {
      const r = audit(ms('thesis', milestones), rules, '2027-04-01');
      assert.deepEqual(r.requirements, plain.requirements);
      assert.deepEqual(r.reviewFlags ?? [], plain.reviewFlags ?? []);
      assert.deepEqual(Object.keys(r.milestoneDeadlines ?? {}).sort(), ['advisorIdentified', 'msCandidacyApplied']);
    }
    assert.doesNotMatch(limit(ms('thesis', { thesisDefenseFailed: '2026-04-20' }), '2027-04-01').detail, /Retake due|Overdue/);
  });
});

describe('a Ph.D. advisor who is tenured or tenure-track CSE faculty (§2.3; Academic Code §6.2.7)', () => {
  const phd = (m: Milestones) => phdStudent({ milestones: { advisorIdentified: '2026-09-10', advisorName: 'Prof. A', ...m } });
  const advisor = (s: Student) => audit(s, rules, '2027-01-15');
  it('“yes”: Met, as before', () => {
    assert.equal(advisor(phd({ advisorTtt: 'yes' })).requirements.find((r) => r.id === 'shared.advisor')!.status, 'met');
  });
  it('not answered: a missing input, asked for', () => {
    const r = advisor(phd({})).requirements.find((x) => x.id === 'shared.advisor')!;
    assert.equal(r.status, 'cannot_evaluate');
    assert.match(r.detail, /Answer under Milestones whether your advisor is tenured or tenure-track CSE faculty — a dissertation director must be \(§2\.3; Academic Code §6\.2\.7\)/);
  });
  it('“no” or “not sure”: Conditionally met, and in the review request', () => {
    const report = advisor(phd({ advisorTtt: 'unsure' }));
    const r = report.requirements.find((x) => x.id === 'shared.advisor')!;
    assert.equal(r.status, 'needs_dgs_review');
    // The two cases, and no exception for a non-tenure-track advisor (P3-cross-doc-2; DGS 2026-10-07, department policy).
    assert.match(r.detail, /an advisor who is not tenured or tenure-track cannot advise alone — a tenured or tenure-track co-advisor is required/);
    assert.doesNotMatch(r.detail, /written approval/);
    assert.ok((report.reviewFlags ?? []).includes('Advisor’s faculty status: Prof. A — not sure whether tenured or tenure-track CSE faculty. A dissertation director must be tenured or tenure-track CSE faculty (§2.3; Academic Code §6.2.7) — an advisor who is tenured or tenure-track in another Notre Dame department needs the DGS’s approval (§2.3); an advisor who is not tenured or tenure-track cannot advise alone — a tenured or tenure-track co-advisor is required (department policy; Academic Code §6.2.7; DGS Handbook §10.3.1).'), JSON.stringify(report.reviewFlags));
  });
  it('two advisors: one “yes” is enough; “no” for both goes to the DGS', () => {
    assert.equal(advisor(phd({ advisorName2: 'Prof. B', advisorTtt: 'no', advisorTtt2: 'yes' })).requirements.find((r) => r.id === 'shared.advisor')!.status, 'met');
    assert.equal(advisor(phd({ advisorName2: 'Prof. B', advisorTtt: 'no', advisorTtt2: 'no' })).requirements.find((r) => r.id === 'shared.advisor')!.status, 'needs_dgs_review');
  });
  it('the MSCSE is not asked', () => {
    const r = audit(ms('project'), rules, '2026-10-04').requirements.find((x) => x.id === 'shared.advisor')!;
    assert.equal(r.status, 'met');
  });
  it('a saved file keeps only the three answers', () => {
    assert.deepEqual(validateStudent({ ...phd({}), milestones: { advisorName: 'Prof. A', advisorTtt: 'maybe', advisorTtt2: 'no' } }, []).milestones, { advisorName: 'Prof. A', advisorTtt2: 'no' });
  });
});

describe('the thesis topic, approved before the defense (Academic Code §6.1.7)', () => {
  const RULE = 'Thesis option: with your advisor’s approval you propose a thesis topic for the program’s approval (§3.4; Academic Code §6.1.7)';
  it('a policy on a thesis record’s time-limit line, and no row of its own', () => {
    const report = audit(ms('thesis'), rules, '2026-10-04');
    assert.ok(notesOf(report.requirements.find((r) => r.id === 'ms.timeLimit')!).includes(RULE));
    assert.equal(report.requirements.find((r) => r.id === 'ms.thesis.topic'), undefined);
    assert.ok(!notesOf(limit(ms('project'), '2026-10-04')).includes(RULE));
  });
  it('a topic date in an older file is not read: the same result, the same count', () => {
    const plain = audit(ms('thesis'), rules, '2026-10-04');
    const dated = audit(ms('thesis', { thesisTopicApproved: '2026-02-15' }), rules, '2026-10-04');
    assert.deepEqual(dated.requirements, plain.requirements);
    assert.deepEqual(dated.summary, plain.summary);
  });
  it('the route is the one chosen, or the one the courses show — never read from a milestone date', () => {
    const TITLE = { thesis: 'Thesis defended and submitted — all MSCSE requirements complete', project: 'Project report accepted — all MSCSE requirements complete', undecided: 'Thesis defended and submitted, or project report accepted — all MSCSE requirements complete' };
    assert.equal(limit(ms('undecided'), '2026-10-04').title, TITLE.undecided);
    assert.equal(limit(ms('undecided', { thesisTopicApproved: '2026-02-15', thesisDefensePassed: '2026-11-20' }), '2027-01-15').title, TITLE.undecided);
    assert.equal(limit(ms('undecided', { projectReportAccepted: '2026-11-20' }), '2027-01-15').title, TITLE.undecided);
    const withCourse = (id: string): Student => ({ ...ms('undecided'), courses: [...ms('undecided').courses, ndCourse(id, { term: fall(2026), credits: 6, grade: 'IP' })] });
    assert.equal(limit(withCourse('CSE 68901'), '2026-10-04').title, TITLE.thesis);
    assert.equal(limit(withCourse('CSE 68902'), '2026-10-04').title, TITLE.project);
  });
});

describe('the topic’s sections name their documents', () => {
  it('“§3.4” is the CSE handbook’s next to the Academic Code’s §6.1.7', async () => {
    const { labelCitations } = await import('../src/ui/citations.ts');
    const r = audit(ms('thesis'), rules, '2026-10-04').requirements.find((x) => x.id === 'ms.timeLimit')!;
    assert.match(labelCitations(r.detail), /\(CSE §3\.4; Academic Code §6\.1\.7\)/);
  });
});

// The MSCSE thesis advisor's faculty status (policy review 2026-10-04,
// P2-dh-10-5; DGS: "Apply suggested handling"): CSE §2.3 and the Graduate
// School's thesis-adviser criteria (DGS Handbook §10.3.2, §10.3.8). Asked on
// the thesis option only — the project option is the handbook's to settle.
describe('MSCSE thesis advisor: tenured or tenure-track (CSE §2.3; DGS Handbook §10.3.2, §10.3.8)', () => {
  const today = '2026-03-01';
  it('the thesis option asks: unanswered cannot be evaluated, yes is met', () => {
    assert.equal(row(ms('thesis'), 'shared.advisor', today).status, 'cannot_evaluate');
    assert.match(row(ms('thesis'), 'shared.advisor', today).detail, /Answer under Milestones whether your thesis advisor is tenured or tenure-track CSE faculty/);
    assert.equal(row(ms('thesis', { advisorTtt: 'yes' }), 'shared.advisor', today).status, 'met');
  });

  it('“no” or “not sure” for every advisor goes to the ADGS; a TTT co-advisor settles it', () => {
    for (const answer of ['no', 'unsure'] as const) {
      const report = audit(ms('thesis', { advisorTtt: answer }), rules, today);
      const advisor = report.requirements.find((r) => r.id === 'shared.advisor')!;
      assert.equal(advisor.status, 'needs_dgs_review');
      assert.match(advisor.detail, /tenured or tenure-track in another Notre Dame department needs the ADGS’s approval \(§2\.3\); an advisor who is not tenured or tenure-track cannot advise alone — a tenured or tenure-track co-advisor is required \(department policy; DGS Handbook §10\.3\.2\)/);
      assert.ok((report.reviewFlags ?? []).some((f) => /^Thesis advisor’s faculty status: Prof\. Example — not (sure whether )?tenured or tenure-track CSE faculty/.test(f) && /cannot advise alone/.test(f)));
    }
    assert.equal(row(ms('thesis', { advisorTtt: 'no', advisorName2: 'Prof. Co', advisorTtt2: 'yes' }), 'shared.advisor', today).status, 'met');
  });

  it('the project option and an undecided student are not asked', () => {
    for (const option of ['project', 'undecided'] as const) {
      const report = audit(ms(option, { advisorTtt: 'no' }), rules, today);
      assert.equal(report.requirements.find((r) => r.id === 'shared.advisor')!.status, 'met');
      assert.ok(!(report.reviewFlags ?? []).some((f) => /faculty status/.test(f)));
    }
  });
});
