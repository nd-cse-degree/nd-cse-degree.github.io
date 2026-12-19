// Policy review 2026-10-04 (DGS: "Apply suggested handling"), as it stands
// since 2026-12-19 (DGS: what comes after the coursework is a date the page
// shows and does not check):
// P2-dh-10-19 — the MSCSE thesis readers: tenured or tenure-track CSE faculty,
//   neither of them the advisor (CSE §3.4), an outside reader with the
//   Graduate School's prior approval (DGS Handbook §10.3.8). The question and
//   its review item went with the thesis rows; the rule is a policy on the
//   time-limit line of a thesis (or undecided) record.
// P2-dh-3.14-3.20-23 — a Ph.D. student without an advisor may be dismissed
//   (CSE §2.3; DGS Handbook §3.17): a note on the unmet advisor row. Unchanged.
// P2-dh-4-5-4 — Graduate School tuition scholarships run through the 8th
//   (doctoral) or 5th (master's) year (DGS Handbook §4.2.6): a policy on the
//   time-limit line.
// P2-dh-3.21-3.24-3 — a master's student attending summer session only has
//   seven years (Academic Code §6.1.4): when every Notre Dame term on the
//   record is a summer session, the line shows the seven years' date beside
//   the five's. Nothing is asked of the ADGS any more.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { audit } from '../src/engine/audit.ts';
import type { DetailPart, Milestones, Student, Term } from '../src/engine/types.ts';
import { validateStudent } from '../src/ui/state.ts';
import { buildRules } from './helpers.ts';
import { ndCourse, phdStudent } from './helpers/student.ts';

const rules = buildRules();
const fall = (year: number): Term => ({ season: 'fall', year });
const spring = (year: number): Term => ({ season: 'spring', year });
const summer = (year: number): Term => ({ season: 'summer', year });
const REGULAR = ['CSE 60641', 'CSE 60111', 'CSE 60321', 'CSE 60427', 'CSE 60535', 'CSE 60762', 'CSE 60770', 'CSE 60876'];
/** An MSCSE student (Fall 2024) whose 24 regular credits end in Spring 2026. */
const ms = (msOption: Student['msOption'], milestones: Milestones = {}, terms: Term[] = [fall(2024), spring(2025), fall(2025), spring(2026)]): Student => ({
  schemaVersion: 1,
  program: 'mscse',
  msOption,
  entryTerm: fall(2024),
  priorMs: 'none',
  gpa: 3.5,
  courses: REGULAR.map((id, i) => ndCourse(id, { term: terms[Math.floor((i * terms.length) / REGULAR.length)]! })),
  milestones: { advisorIdentified: '2024-10-01', advisorName: 'Prof. Example', ...milestones },
  attestations: {},
});
const row = (s: Student, id: string, today: string) => audit(s, rules, today).requirements.find((r) => r.id === id)!;
const flags = (s: Student, today: string) => audit(s, rules, today).reviewFlags ?? [];

const notesOf = (r: { detailParts?: DetailPart[] }): string =>
  (r.detailParts ?? [])
    .filter((p): p is { note: string } => typeof p === 'object' && 'note' in p)
    .map((p) => p.note)
    .join(' | ');
const factsOf = (r: { detailParts?: DetailPart[] }): DetailPart[] => (r.detailParts ?? []).filter((p) => typeof p === 'string');
const READERS_RULE =
  /Thesis readers come from the department’s tenured and tenure-track faculty, and your advisor may not be one of the two \(§3\.4\): a non-TTT CSE reader or one from outside the department needs prior approval — you and your advisor send the ADGS a written request — and a reader from outside the program needs the Graduate School’s prior approval too \(DGS Handbook §10\.3\.8\)/;

describe('MSCSE thesis readers: the rule is a policy on the time-limit line (§3.4; DGS Handbook §10.3.8)', () => {
  it('a thesis record: the rule is said, whatever an older file answered — and nothing goes to the ADGS', () => {
    for (const thesisReadersTtt of [undefined, 'yes', 'no', 'unsure'] as const) {
      const s = ms('thesis', { thesisReadersTtt, thesisDefensePassed: '2026-11-20', thesisDefenseFailed: '2026-04-20' });
      const report = audit(s, rules, '2026-12-01');
      const line = report.requirements.find((r) => r.id === 'ms.timeLimit')!;
      assert.equal(line.title, 'Thesis defended and submitted — all MSCSE requirements complete');
      assert.match(notesOf(line), READERS_RULE);
      assert.equal(line.status, 'not_applicable');
      assert.ok(!(report.reviewFlags ?? []).some((x) => x.startsWith('Thesis readers:')), String(thesisReadersTtt));
      for (const id of ['ms.thesis.topic', 'ms.thesis.defense', 'ms.thesis.submitted', 'ms.project.report']) assert.equal(report.requirements.find((r) => r.id === id), undefined, id);
    }
  });
  it('the answer changes nothing: every row reads the same with “no” as with no answer', () => {
    const plain = audit(ms('thesis'), rules, '2026-10-04');
    const answered = audit(ms('thesis', { thesisReadersTtt: 'no' }), rules, '2026-10-04');
    assert.deepEqual(answered.requirements, plain.requirements);
    assert.deepEqual(answered.reviewFlags ?? [], plain.reviewFlags ?? []);
  });
  it('a project record names the project only; an undecided one names both routes', () => {
    const project = row(ms('project'), 'ms.timeLimit', '2026-10-04');
    assert.equal(project.title, 'Project report accepted — all MSCSE requirements complete');
    assert.doesNotMatch(notesOf(project), /Thesis readers/);
    assert.match(notesOf(project), /Project option: the written project report and deliverables must be accepted and approved by your advisor \(§3\.4\)/);
    const undecided = row({ ...ms('undecided'), courses: [] }, 'ms.timeLimit', '2026-10-04');
    assert.equal(undecided.title, 'Thesis defended and submitted, or project report accepted — all MSCSE requirements complete');
    assert.match(notesOf(undecided), READERS_RULE);
    assert.match(notesOf(undecided), /Project option:/);
  });
  it('a saved file keeps one of the three answers and drops anything else', () => {
    const base = ms('thesis');
    assert.equal(validateStudent({ ...base, milestones: { thesisReadersTtt: 'unsure' } }, []).milestones.thesisReadersTtt, 'unsure');
    assert.equal(validateStudent({ ...base, milestones: { thesisReadersTtt: 'maybe' } }, []).milestones.thesisReadersTtt, undefined);
  });
});

describe('a Ph.D. student without an advisor may be dismissed (§2.3; DGS Handbook §3.17)', () => {
  it('the unmet Ph.D. advisor row says so behind Details', () => {
    const r = row(phdStudent(), 'shared.advisor', '2026-10-04');
    assert.equal(r.status, 'unmet');
    assert.ok(r.detailParts?.some((p) => typeof p === 'object' && 'note' in p && /may be subject to dismissal from the program \(§2\.3; DGS Handbook §3\.17\) — report any disruption to the DGS at once$/.test(p.note)));
  });
  it('the MSCSE advisor row is unchanged', () => {
    const r = row({ ...ms('project'), milestones: {} }, 'shared.advisor', '2026-10-04');
    assert.doesNotMatch(r.detail, /dismissal/);
  });
});

describe('Graduate School tuition scholarships through the 8th / 5th year (DGS Handbook §4.2.6)', () => {
  const PHD = /Doctoral students in good standing are eligible for Graduate School tuition scholarships through the 8th year \(DGS Handbook §4\.2\.6\)/;
  const MS = /Master’s students in good standing are eligible for Graduate School tuition scholarships through the 5th year \(DGS Handbook §4\.2\.6\)/;
  it('a policy on the time-limit line of each program — said from the first semester, not timed against the limit', () => {
    assert.match(notesOf(row(phdStudent({ entryTerm: fall(2017), gpa: 3.5 }), 'phd.timeLimit', '2026-10-04')), PHD);
    assert.match(notesOf(row(phdStudent(), 'phd.timeLimit', '2026-10-04')), PHD);
    assert.match(notesOf(row({ ...ms('project', {}, [fall(2021), spring(2022)]), entryTerm: fall(2021) }, 'ms.timeLimit', '2026-03-01')), MS);
    assert.match(notesOf(row(ms('project'), 'ms.timeLimit', '2025-01-15')), MS);
  });
  it('it is a policy, not a finding: never on the line’s face', () => {
    for (const r of [row(phdStudent({ entryTerm: fall(2017), gpa: 3.5 }), 'phd.timeLimit', '2026-10-04'), row(ms('project'), 'ms.timeLimit', '2030-01-15')]) {
      assert.deepEqual(factsOf(r), []);
      assert.equal(r.status, 'not_applicable');
      assert.equal(r.deadline, undefined);
    }
  });
  // P3-dh-4-5-1 (DGS 2026-10-07: option A, "the literal text"): Appendix A
  // extends Academic Code policies only, so the cohort's eighth-year tuition
  // and funding cut-offs did not move — the note names the eighth year while
  // the line's date is the cohort's ninth.
  it('a Fall 2019 entrant (the Spring 2020 cohort): the limit is a year later, the tuition note still says the 8th year', () => {
    const r = row(phdStudent({ entryTerm: fall(2019), gpa: 3.5 }), 'phd.timeLimit', '2027-03-01');
    assert.equal(r.dueLine?.label, 'Due before Fall 2028 — the 8-year limit, extended (approximate)');
    assert.match(notesOf(r), /The limit counts 8 years from Fall 2019 — extended by one year for students enrolled in Spring 2020 \(Academic Code Appendix A\)/);
    assert.match(notesOf(r), PHD);
  });
});

describe('summer session only: the seven years beside the five (Academic Code §6.1.4)', () => {
  // Every Notre Dame course in a summer session, entered for Fall 2021.
  const summerOnly = (milestones: Milestones = {}) => ({ ...ms('project', milestones, [summer(2022), summer(2023), summer(2024), summer(2025)]), entryTerm: fall(2021) });
  const SEVEN = 'Every Notre Dame term on your record is a summer session: a student attending summer session only has seven years (Academic Code §6.1.4), until the start of Fall 2028 (approximate) — whether it applies to you is for the ADGS to confirm';
  it('before the five years: the five on the line, the seven on its face too', () => {
    const r = row(summerOnly(), 'ms.timeLimit', '2025-10-02');
    assert.equal(r.dueLine?.label, 'Due before Fall 2026 — the 5-year limit (approximate)');
    assert.deepEqual(factsOf(r), [SEVEN]);
  });
  it('past the five years, inside the seven: “Was due” for the five, with the seven beside it — never Overdue, and nothing asked', () => {
    const r = row(summerOnly(), 'ms.timeLimit', '2026-10-02');
    assert.equal(r.dueLine?.label, 'Was due before Fall 2026 — the 5-year limit (approximate)');
    assert.deepEqual(factsOf(r), [SEVEN]);
    assert.equal(r.status, 'not_applicable');
    assert.equal(r.deadline, undefined);
    assert.ok(!flags(summerOnly(), '2026-10-02').some((x) => x.startsWith('Time limit:')), 'the review request no longer asks the ADGS about the seven years');
  });
  it('past the seven years too: the same line — the page does not know whether the degree was finished', () => {
    const r = row(summerOnly(), 'ms.timeLimit', '2028-09-01');
    assert.equal(r.dueLine?.label, 'Was due before Fall 2026 — the 5-year limit (approximate)');
    assert.deepEqual(factsOf(r), [SEVEN]);
    assert.doesNotMatch(r.detail, /Overdue/);
  });
  it('one academic-year course on the record: the five years alone', () => {
    const s = summerOnly();
    s.courses = [...s.courses, ndCourse('CSE 60001', { term: fall(2022) })];
    const r = row(s, 'ms.timeLimit', '2026-10-02');
    assert.equal(r.dueLine?.label, 'Was due before Fall 2026 — the 5-year limit (approximate)');
    assert.deepEqual(factsOf(r), []);
    assert.doesNotMatch(r.detail, /summer session/);
  });
  it('a project report or thesis dated in an older file changes nothing, and the Milestones card has no box for either', () => {
    const plain = audit(summerOnly(), rules, '2027-06-01');
    const dated = audit(summerOnly({ projectReportAccepted: '2027-05-01', thesisTopicApproved: '2024-06-01', thesisDefensePassed: '2026-07-15', thesisSubmitted: '2027-05-20' }), rules, '2027-06-01');
    assert.deepEqual(dated.requirements, plain.requirements);
    assert.deepEqual(Object.keys(dated.milestoneDeadlines ?? {}).sort(), ['advisorIdentified', 'msCandidacyApplied']);
  });
});

// University funding and the eight-year line (policy review 2026-10-04,
// P2-dh-4-5-1; DGS: apply the suggested handling — "whether the MSCSE years
// count is not the DGS's call. It's the graduate school's call"). DGS
// Handbook §4.1: good standing includes "graduate enrollment at Notre Dame
// fewer than eight years". Policies on the line; the page gives no funding
// verdict.
describe('funding notes on the Ph.D. eight-year line (DGS Handbook §4.1)', () => {
  const timeRow = (s: Student, today: string) => audit(s, rules, today).requirements.find((r) => r.id === 'phd.timeLimit')!;
  const FUNDING = /The Graduate School also ties University funding to academic good standing, which includes graduate enrollment at Notre Dame of fewer than eight years \(DGS Handbook §4\.1\)/;
  const MS_YEARS = /the years of your Notre Dame MSCSE may count toward the eight\. A student who finishes a master’s at Notre Dame and then enrolls in a separate Ph\.D\. program is eligible for full support \(DGS Handbook §4\.1\); whether the CSE Ph\.D\. is separate from the CSE MSCSE, and so whether those years count, is the Graduate School’s call/;

  it('said as a policy, before the limit and after it', () => {
    const s = phdStudent({ entryTerm: { season: 'fall', year: 2020 } }); // limit: Fall 2028 (a later cohort than Appendix A's)
    assert.equal(timeRow(s, '2029-03-01').dueLine?.label, 'Was due before Fall 2028 — the 8-year limit (approximate)');
    assert.match(notesOf(timeRow(s, '2029-03-01')), FUNDING);
    assert.match(notesOf(timeRow(phdStudent(), '2027-03-01')), FUNDING);
  });

  it('a Ph.D. student who holds a Notre Dame MSCSE is told the Graduate School decides whether those years count', () => {
    const r = timeRow(phdStudent({ ndMasters: { term: { season: 'spring', year: 2026 } } }), '2027-03-01');
    assert.match(notesOf(r), MS_YEARS);
    assert.equal(r.status, 'not_applicable');
    assert.doesNotMatch(notesOf(timeRow(phdStudent(), '2027-03-01')), MS_YEARS);
  });

  // P2-dh-4-5-3 (2026-10-04): a transfer from an unfinished MSCSE keeps the
  // funding clock too (DGS Handbook §4.1: "will not have their funding
  // eligibility reset").
  it('a transfer from the MSCSE is told funding does not reset, and counts from the MSCSE start', () => {
    const s = phdStudent({ entryTerm: { season: 'fall', year: 2025 }, background: { bachelors: 'elsewhere', graduate: 'nd-mscse-transfer' } });
    const r = timeRow(s, '2027-03-01');
    assert.match(notesOf(r), /a move from the master’s to the Ph\.D\. within the same program does not reset funding eligibility \(DGS Handbook §4\.1\), so your funding years count from Fall 2025, when you started the MSCSE/);
    assert.doesNotMatch(notesOf(r), MS_YEARS);
  });
});

// A leave beside an unfinished Ph.D. residency run (policy review 2026-10-04,
// P2-ac-5a-3): the row explains, the review request asks the DGS.
describe('a leave and the Ph.D. residency run (DGS Handbook §3.7.2; §4.3)', () => {
  const rulesL = buildRules();
  const flags = (s: Student) => audit(s, rulesL, '2025-06-01').reviewFlags ?? [];
  const terms: Term[] = [{ season: 'fall', year: 2022 }, { season: 'spring', year: 2023 }];
  const ids = ['CSE 60641', 'CSE 60111', 'CSE 60321', 'CSE 60427', 'CSE 60535', 'CSE 60762'];
  const base = (over: Partial<Student> = {}) =>
    phdStudent({ entryTerm: { season: 'fall', year: 2022 }, courses: ids.map((id, i) => ndCourse(id, { term: terms[Math.floor(i / 3)]! })), ...over });

  it('asks the DGS once a leave is entered and the run is short of four', () => {
    assert.ok(flags(base({ leaveSemesters: 1 })).some((f) => /^Residency and my medical leave: I was on approved medical leave for 1 semester/.test(f)));
    assert.ok(!flags(base()).some((f) => /^Residency and my leave/.test(f)));
  });
});
