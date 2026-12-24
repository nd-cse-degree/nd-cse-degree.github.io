// The DGS's rulings of 2026-10-03 on the policy review's residency and
// enrollment findings:
//   P1-residency-enrollment-c4 — "cap a semester's credits by following the
//     graduate school's academic code and the DGS handbook" (Academic Code
//     §3.8: 15 credits of graduate courses a semester, 10 in a summer session);
//   -c5 — three credits at the 60000 level or higher in every full-time
//     semester (Academic Code §4.1), routed to the DGS;
//   -c6 — registration and ND Roll Call in the semester of graduation
//     (Academic Code §3.7), once every requirement is met;
//   -7  — the Ph.D. residency row says the Graduate School's rule is
//     "normally" four full-time semesters (Academic Code §6.2.2).
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { audit } from '../src/engine/audit.ts';
import { classify, overMaxTerms } from '../src/engine/allocate.ts';
import type { AuditReport, CourseEntry, RequirementResult, Student, Term } from '../src/engine/types.ts';
import { gradAdminAll } from './helpers/grad-admin.ts';
import { GRADUATION_SEMESTER_STEP, nextSteps } from '../src/ui/next-steps.ts';
import { buildRules } from './helpers.ts';
import { ndCourse, phdStudent } from './helpers/student.ts';

const rules = buildRules();
const fall = (year: number): Term => ({ season: 'fall', year });
const spring = (year: number): Term => ({ season: 'spring', year });
const at = (term: Term, ids: string[], extra: Partial<CourseEntry> = {}): CourseEntry[] => ids.map((courseId) => ndCourse(courseId, { term, ...extra }));
const row = (r: AuditReport, id: string): RequirementResult => {
  const found = r.requirements.find((x) => x.id === id);
  assert.ok(found, `no row ${id}`);
  return found;
};
const lineOf = (r: AuditReport, courseId: string) => r.courseLines.find((l) => l.courseId === courseId)!;
const SIX_60K = ['CSE 60641', 'CSE 60111', 'CSE 60321', 'CSE 60427', 'CSE 60535', 'CSE 60762'];

describe('a semester’s credits are capped at Academic Code §3.8’s maximum (P1-residency-enrollment-c4)', () => {
  it('18 graduate credits in a fall: 15 count, the course entered last is over the maximum, and a warning names the semester', () => {
    const s = phdStudent({ courses: at(fall(2026), SIX_60K) });
    const r = audit(s, rules, '2027-01-15');
    assert.match(lineOf(r, 'CSE 60762').text, /over the 15-credit semester maximum for Fall 2026 \(Academic Code §3\.8\)/);
    assert.doesNotMatch(lineOf(r, 'CSE 60641').text, /maximum/);
    assert.match(row(r, 'phd.credits.regular').detail, /\b15 of 24\b/);
    const w = r.warnings.find((x) => x.startsWith('Fall 2026: 18 credits of graduate courses'));
    assert.ok(w, r.warnings.join('\n'));
    assert.match(w, /at most 15 in a semester \(Academic Code §3\.8; DGS Handbook §3\.9\), so 3 credits are not counted/);
    assert.match(w, /duplicate row or a wrong credit value; if a credit overload was approved for you, tick it under Approvals you already have/);
  });

  it('a credit overload the student marks as approved lifts the cap for that semester only', () => {
    const s = phdStudent({ courses: at(fall(2026), SIX_60K), creditOverloadTerms: [fall(2026)] });
    const r = audit(s, rules, '2027-01-15');
    assert.doesNotMatch(lineOf(r, 'CSE 60762').text, /maximum/);
    assert.match(row(r, 'phd.credits.regular').detail, /\b18 of 24\b/);
    assert.equal(r.warnings.some((x) => /credits of graduate courses/.test(x)), false);
  });

  it('a summer session is capped at 10 credits of any course', () => {
    const s = phdStudent({ courses: [ndCourse('CSE 98900', { term: { season: 'summer', year: 2027 }, credits: 12, grade: 'S' })] });
    const r = audit(s, rules, '2027-09-01');
    assert.match(lineOf(r, 'CSE 98900').also![0]!.text, /^2 of 12 credits not counted — over the 10-credit summer-session maximum for Summer 2027 \(Academic Code §3\.8\)/);
    assert.ok(r.warnings.some((x) => /^Summer 2027: 12 credits of courses are entered — the Graduate School allows at most 10 in the summer session/.test(x)), r.warnings.join('\n'));
  });

  it('only what could count is summed: a withdrawn course, a 40000-level course in a fall, and a semester before the program take nothing from the maximum', () => {
    const s = phdStudent({
      courses: [
        ...at(fall(2026), SIX_60K.slice(0, 5)),
        ndCourse('CSE 60770', { term: fall(2026), grade: 'W' }),
        ndCourse('CSE 40113', { term: fall(2026) }),
        ...at(spring(2026), ['CSE 60876', 'CSE 60868', 'CSE 60999', 'CSE 63801', 'CSE 63802', 'CSE 60427'].slice(0, 6)),
      ],
    });
    const over = overMaxTerms(classify(s, rules, '2027-01-15').classified, s, s.entryTerm);
    assert.deepEqual(over, []);
    const r = audit(s, rules, '2027-01-15');
    assert.equal(r.warnings.some((x) => /credits of graduate courses/.test(x)), false);
  });
});

describe('three credits at the 60000 level or higher in every full-time semester (P1-residency-enrollment-c5)', () => {
  const below = ['CSE 40113', 'CSE 40567', 'CSE 40243'];
  it('a full-time Ph.D. semester of 40000-level courses only still counts toward residence, and the row and the review request say so', () => {
    const s = phdStudent({ courses: at(fall(2026), below) });
    const r = audit(s, rules, '2027-01-15');
    const res = row(r, 'phd.residency');
    assert.equal(res.status, 'in_progress');
    assert.match(res.detail, /Fall 2026: fewer than 3 credits at the 60000 level or higher/);
    assert.match(res.detail, /unless its associate dean for academic affairs allowed otherwise \(Academic Code §4\.1\); the semester still counts here, and the review request asks the DGS/);
    assert.match(res.detail, /Longest consecutive full-time run so far: 1 of 4/);
    assert.ok(r.reviewFlags?.some((f) => f.startsWith('Fewer than 3 credits at the 60000 level or higher in a full-time semester: Fall 2026 (0 of 9 credits).')), String(r.reviewFlags));
  });

  it('a residency that would be met goes to the DGS instead', () => {
    const s = phdStudent({
      courses: [...at(fall(2026), below), ...at(spring(2027), SIX_60K.slice(0, 3)), ...at(fall(2027), SIX_60K.slice(3, 6)), ...at(spring(2028), ['CSE 60770', 'CSE 60876', 'CSE 60868'])],
    });
    const r = audit(s, rules, '2028-06-01');
    assert.equal(row(r, 'phd.residency').status, 'needs_dgs_review');
  });

  it('the MSCSE residency row does the same', () => {
    const s = phdStudent({ program: 'mscse', courses: at(fall(2026), below) });
    const r = audit(s, rules, '2027-01-15');
    const res = row(r, 'ms.residency');
    assert.equal(res.status, 'needs_dgs_review');
    assert.match(res.detail, /Fall 2026: fewer than 3 credits at the 60000 level or higher/);
  });

  it('three graduate credits in the semester are enough', () => {
    const s = phdStudent({ courses: [...at(fall(2026), below.slice(0, 2)), ...at(fall(2026), ['CSE 60641'])] });
    const r = audit(s, rules, '2027-01-15');
    assert.doesNotMatch(row(r, 'phd.residency').detail, /fewer than 3 credits/);
    assert.equal(r.reviewFlags?.some((f) => /Fewer than 3 credits/.test(f)) ?? false, false);
  });
});

describe('the Ph.D. residency row names the Code’s “normally” where a run broke (P1-residency-enrollment-7)', () => {
  it('a full-time fall, a part-time spring and a full-time fall', () => {
    const s = phdStudent({ courses: [...at(fall(2026), SIX_60K.slice(0, 3)), ...at(spring(2027), ['CSE 60427']), ...at(fall(2027), ['CSE 60535', 'CSE 60762', 'CSE 60770'])] });
    const r = audit(s, rules, '2028-01-15');
    const res = row(r, 'phd.residency');
    assert.equal(res.status, 'in_progress');
    assert.match(res.detail, /The Graduate School’s own rule asks for four full-time semesters “normally” \(Academic Code §6\.2\.2\), so an exception is possible — ask the DGS/);
  });

  it('an unbroken run says nothing about it', () => {
    const s = phdStudent({ courses: at(fall(2026), SIX_60K.slice(0, 3)) });
    assert.doesNotMatch(row(audit(s, rules, '2027-01-15'), 'phd.residency').detail, /normally/);
  });
});

describe('the semester of graduation, once every requirement is met (P1-residency-enrollment-c6)', () => {
  const fake = (met: number, scored: number, program: 'phd' | 'mscse' = 'mscse', graduation?: AuditReport['graduation']): AuditReport =>
    ({ program, requirements: [], courseLines: [], summary: { met, conditional: 0, scored }, warnings: [], tracks: [], reviewFlags: [], graduation }) as unknown as AuditReport;
  const input = (report: AuditReport, student: Student = phdStudent()) => ({ report, student, review: { unlisted: 0, caseByCase: 0 } });

  it('is a next step only when every scored requirement is met', () => {
    assert.ok(nextSteps(input(fake(12, 12))).some((s) => s.text === GRADUATION_SEMESTER_STEP));
    assert.equal(nextSteps(input(fake(11, 12))).some((s) => s.text === GRADUATION_SEMESTER_STEP), false);
    assert.equal(nextSteps(input(fake(0, 0))).some((s) => s.text === GRADUATION_SEMESTER_STEP), false);
    assert.equal(
      GRADUATION_SEMESTER_STEP,
      'Register for at least one credit hour (a zero-credit course in a summer session) and complete ND Roll Call in the semester you graduate (Academic Code §3.7; DGS Handbook §3.23.1).',
    );
  });

  // DGS 2026-12-19: the page checks a Ph.D. student's courses, so the record
  // reads "every requirement met" once the coursework is — years before the
  // dissertation. The general reminder is therefore the MSCSE's; a Ph.D.
  // student gets theirs once the semester of graduation is entered.
  it('a Ph.D. record with everything met and no semester of graduation entered has no such step; with the semester entered, it has', () => {
    assert.equal(nextSteps(input(fake(12, 12, 'phd'))).some((s) => s.key === 'graduation'), false);
    const named = nextSteps(input(fake(12, 12, 'phd', { term: spring(2030), registeredCredits: 1, registered: true, incompletes: [] })));
    assert.ok(named.some((s) => s.text === 'Complete ND Roll Call in Spring 2030, the semester you graduate — you are registered for it (Academic Code §3.7).'), JSON.stringify(named.map((s) => s.text)));
    const notRegistered = nextSteps(input(fake(3, 12, 'phd', { term: spring(2030), registeredCredits: 0, registered: false, incompletes: [] })));
    assert.ok(notRegistered.some((s) => /^Register for at least one credit hour in Spring 2030 and complete ND Roll Call/.test(s.text)), JSON.stringify(notRegistered.map((s) => s.text)));
  });

  // The section belongs to the MSCSE's master's request since 2026-12-19: a
  // Ph.D. student's semester of graduation is the dissertation's, which the
  // app does not process, and the three requests have no other place for it
  // (until then a section of the one processing request, on either tab).
  it('and a section of the MSCSE’s master’s request, in the student’s words', () => {
    const s = phdStudent({ program: 'mscse', msOption: 'project', gpa: 3.5 });
    const opts = { todayIso: '2032-05-01', entryTerm: 'Fall 2026', priorStudy: 'None' };
    // Every counted requirement met, the master's candidacy application still open (it is not counted — RT-307).
    const open = (met: number): AuditReport => ({ ...fake(met, 12), program: 'mscse', requirements: [{ id: 'shared.msCandidacy', status: 'unmet', unscored: true, title: 'Application for admission to master’s degree candidacy', detail: 'Not submitted yet', citation: { section: 'Academic Code §6.1.6', quote: '' } }] }) as unknown as AuditReport;
    const all = gradAdminAll(open(12), s, rules, opts).requests.masters!;
    // The heading is the title alone — no handbook sections in the request (DGS
    // 2026-10-28); a capitals heading keeping the documents' names is upperHeading's
    // own test (email-heading-labels.test.ts). A non-source bracket stays.
    assert.match(all.text, /\nSEMESTER OF GRADUATION\n- I will be registered for at least one credit hour \(a zero-credit course in a summer session\) and complete ND Roll Call in the semester I graduate\.\n/);
    assert.doesNotMatch(all.text, /§/);
    assert.doesNotMatch(gradAdminAll(open(11), s, rules, opts).text, /ND Roll Call/);
    // A Ph.D. record with every requirement met sends the Grad Admin nothing for it.
    assert.deepEqual(gradAdminAll(fake(12, 12), phdStudent({ gpa: 3.5 }), rules, opts).requests, {});
  });
});

describe('a registered semester counts toward residence once it begins (red-team RT-002)', () => {
  // CSE §4.3: "full-time status for four (4) consecutive semesters" — a status
  // held, so a semester counts from its first day (the page's current
  // semester), never while it is only registered for. A Fall 2025 entrant in
  // the third semester on 2026-12-10, with next semester's research
  // registration already on the record.
  const FALL_2025 = ['CSE 60641', 'CSE 60111', 'CSE 60321', 'CSE 60427'];
  const SPRING_2026 = ['CSE 60535', 'CSE 60762', 'CSE 60770', 'CSE 60876'];
  const record = (later: CourseEntry[], over: Partial<Student> = {}): Student =>
    phdStudent({
      entryTerm: fall(2025),
      bachelorsAwarded: spring(2025),
      gpa: 3.6,
      milestones: { advisorIdentified: '2025-09-01', advisorName: 'Prof. Example', advisorTtt: 'yes', researchQualifierPassed: '2026-09-01', qualifierFormFiled: '2026-09-10', rcrTrainingCompleted: '2026-09-15', candidacyPassed: '2026-11-10' },
      attestations: { advisorApprovedPlan: true },
      courses: [
        ndCourse('CSE 63801', { term: fall(2025), credits: 1, grade: 'S' }),
        ...at(fall(2025), FALL_2025),
        ndCourse('CSE 63802', { term: spring(2026), credits: 1, grade: 'S' }),
        ...at(spring(2026), SPRING_2026),
        ndCourse('CSE 98901', { term: fall(2026), credits: 9, grade: 'IP' }),
        ...later,
      ],
      ...over,
    });
  const nextSpring = (credits: number, grade: CourseEntry['grade'] = 'IP') => [ndCourse('CSE 98901', { term: spring(2027), credits, grade })];

  it('next semester’s registration does not complete the run before the semester begins', () => {
    const s = record(nextSpring(9));
    const r = audit(s, rules, '2026-12-10');
    const res = row(r, 'phd.residency');
    assert.equal(res.status, 'in_progress');
    assert.match(res.detail, /Longest consecutive full-time run so far: 3 of 4 semesters \(Fall 2025, Spring 2026, Fall 2026, in progress\)/);
    assert.match(res.detail, /Registered for Spring 2027: 9 credits\./);
    assert.equal(res.satisfiedBy, undefined);
    assert.doesNotMatch(res.detail, /restarts the run/);
  });

  // Admission to candidacy is a date the page shows and does not check (DGS
  // 2026-12-19): its line names the four semesters as a condition and never
  // judges them — no "3 so far", and no "apply now" before or after.
  it('…admission to candidacy names the four semesters as a condition and judges nothing', () => {
    const s = record(nextSpring(9));
    const r = audit(s, rules, '2026-12-10');
    const adm = row(r, 'phd.candidacyAdmission');
    assert.equal(adm.deadlineOnly, true);
    assert.match(adm.detail, /Four consecutive semesters at full-time status in the program — at least 9 credit hours each fall and spring/);
    assert.doesNotMatch(adm.detail, /so far|Every condition is met|apply now/);
    // (The application itself is no longer sent to the Grad Admin through the
    // app, before or after — DGS 2026-12-19.)
    const ga = gradAdminAll(r, s, rules, { todayIso: '2026-12-10', entryTerm: 'Fall 2025', priorStudy: 'None', gpa: 3.6 });
    assert.equal([...ga.actions, ...ga.lines].some((a) => /Doctoral Candidacy/i.test(a)), false, JSON.stringify(ga.actions));
  });

  it('once the semester begins it counts; the admission’s line reads the same as before', () => {
    const s = record(nextSpring(9));
    const r = audit(s, rules, '2027-01-15');
    const res = row(r, 'phd.residency');
    assert.equal(res.status, 'met');
    assert.deepEqual(res.satisfiedBy, ['Fall 2025', 'Spring 2026', 'Fall 2026', 'Spring 2027']);
    assert.doesNotMatch(res.detail, /Registered for|not begun yet/);
    assert.equal(row(r, 'phd.candidacyAdmission').detail, row(audit(s, rules, '2026-12-10'), 'phd.candidacyAdmission').detail);
    assert.doesNotMatch(row(r, 'phd.candidacyAdmission').detail, /Every condition is met|apply now/);
    const ga = gradAdminAll(r, s, rules, { todayIso: '2027-01-15', entryTerm: 'Fall 2025', priorStudy: 'None', gpa: 3.6 });
    assert.equal([...ga.actions, ...ga.lines].some((a) => /Doctoral Candidacy/i.test(a)), false, JSON.stringify(ga.actions));
  });

  it('a full-time tick on a semester not begun waits for it in the same way', () => {
    const s = record([], { fullTimeTermOverrides: [spring(2027)] });
    assert.equal(row(audit(s, rules, '2026-12-10'), 'phd.residency').status, 'in_progress');
    assert.match(row(audit(s, rules, '2026-12-10'), 'phd.residency').detail, /Spring 2027: ticked full-time, not begun yet\./);
    assert.equal(row(audit(s, rules, '2027-01-15'), 'phd.residency').status, 'met');
  });

  it('a part-time registration ahead is not called a broken run, and is not promised to count', () => {
    const r = audit(record(nextSpring(3)), rules, '2026-12-10');
    const res = row(r, 'phd.residency');
    assert.equal(res.status, 'in_progress');
    assert.doesNotMatch(res.detail, /restarts the run|Registered for|not begun yet/);
  });

  it('a final grade dated after today still counts its semester (DECISIONS 2026-09-13), with its warning', () => {
    const r = audit(record(nextSpring(9, 'S')), rules, '2026-12-10');
    assert.equal(row(r, 'phd.residency').status, 'met');
  });

  it('the MSCSE follows the same rule since the DGS answered RT-034 (Q1, 2026-12-11): next semester’s registration does not read Met', () => {
    const s: Student = {
      schemaVersion: 1,
      program: 'mscse',
      entryTerm: fall(2026),
      bachelorsAwarded: spring(2026),
      priorMs: 'none',
      milestones: { advisorIdentified: '2026-09-15', advisorName: 'Prof. Example' },
      attestations: { advisorApprovedPlan: true },
      courses: [...at(fall(2026), ['CSE 60641', 'CSE 60111'], { grade: 'IP' }), ...at(spring(2027), ['CSE 60321', 'CSE 60427', 'CSE 60535'], { grade: 'IP' })],
    };
    const res = row(audit(s, rules, '2026-12-10'), 'ms.residency');
    assert.equal(res.status, 'in_progress');
    assert.doesNotMatch(res.detail, /Full-time in Spring 2027/);
  });
});

// An approved leave for another reason (otherLeaveSemesters, P4-ac-3) broke
// the run without a word in the row, while the same record with a medical
// leave was explained (red-team RT-025, 2026-12-10; DECISIONS 2026-08-31: "An
// approved leave currently breaks the run and the report says so"). No
// eligibility-clock clause and no review line: such a leave moves no clock.
describe('a non-medical approved leave that ends the residency run is said', () => {
  const record = (extra: Partial<Student>, moreAfter = false): Student =>
    phdStudent({
      entryTerm: fall(2024),
      bachelorsAwarded: spring(2024),
      courses: [
        ...at(fall(2024), ['CSE 60641', 'CSE 60111', 'CSE 60321']),
        ...at(spring(2025), ['CSE 60535', 'CSE 60427', 'CSE 60762']),
        ...at(spring(2026), ['CSE 60770', 'CSE 60868', 'CSE 60876']),
        ndCourse('CSE 98900', { term: fall(2026), credits: 9, grade: 'IP' }),
        ...(moreAfter ? [ndCourse('CSE 98900', { term: spring(2027), credits: 9, grade: 'S' }), ndCourse('CSE 98900', { term: fall(2027), credits: 9, grade: 'S' })] : []),
      ],
      ...extra,
    });
  const residency = (s: Student, today = '2026-12-10') => row(audit(s, rules, today), 'phd.residency');
  it('the other leave: the run restarts after it, no medical words, no review line', () => {
    const r = residency(record({ otherLeaveSemesters: 1 }));
    assert.equal(r.status, 'in_progress');
    assert.match(r.detail, /You were on an approved leave for 1 semester: a leave ends the consecutive run, and the four consecutive full-time semesters restart after it \(§4\.3\)/);
    assert.doesNotMatch(r.detail, /medical|eligibility clock|review request/);
  });
  it('no leave: nothing about one', () => {
    assert.doesNotMatch(residency(record({})).detail, /approved leave/);
  });
  it('four full-time semesters after the leave: Met, nothing about it', () => {
    const r = residency(record({ otherLeaveSemesters: 1 }, true), '2028-01-15');
    assert.equal(r.status, 'met');
    assert.doesNotMatch(r.detail, /approved leave/);
  });
  it('a medical leave keeps its own sentence and review line', () => {
    const r = residency(record({ leaveSemesters: 1, leaveTerms: [fall(2025)] }));
    assert.match(r.detail, /You were on approved medical leave for 1 semester: a leave ends the consecutive run, and the four consecutive full-time semesters restart after it\. The Graduate School says a leave “stops the student’s eligibility clock”/);
    assert.doesNotMatch(r.detail, /You were on an approved leave/);
  });
});

describe('the M.S. residency: a registered semester counts once it begins (red-team RT-034, Q1)', () => {
  // CSE §3.3: “registration in full-time status for one semester during the
  // academic year or for one summer session” — a status held, as for the
  // Ph.D. (RT-002). DGS 2026-12-11: the suggested answer (a).
  const ms = (courses: CourseEntry[], over: Partial<Student> = {}): Student =>
    phdStudent({
      program: 'mscse',
      entryTerm: fall(2026),
      bachelorsAwarded: spring(2026),
      background: { bachelors: 'elsewhere', graduate: 'none' },
      milestones: { advisorIdentified: '2026-09-15', advisorName: 'Prof. Example' },
      attestations: { advisorApprovedPlan: true },
      courses,
      ...over,
    });
  const partTimeFall = at(fall(2026), ['CSE 60641', 'CSE 60111'], { grade: 'IP' });
  const springIp = at(spring(2027), ['CSE 60321', 'CSE 60427', 'CSE 60535'], { grade: 'IP' });

  it('next semester’s nine registered credits do not meet it before the semester begins', () => {
    const r = audit(ms([...partTimeFall, ...springIp]), rules, '2026-12-10');
    const res = row(r, 'ms.residency');
    assert.equal(res.status, 'in_progress');
    assert.match(res.detail, /Registered for Spring 2027: 9 credits\./);
    assert.doesNotMatch(res.detail, /Full-time in Spring 2027/);
    assert.equal(res.satisfiedBy, undefined);
  });
  it('…and meet it once that semester begins', () => {
    const r = audit(ms([...partTimeFall, ...springIp]), rules, '2027-01-20');
    const res = row(r, 'ms.residency');
    assert.equal(res.status, 'met');
    assert.match(res.detail, /Full-time in Spring 2027/);
  });
  it('a semester years ahead never counts early', () => {
    const later = at(fall(2029), ['CSE 60321', 'CSE 60427', 'CSE 60535'], { grade: 'IP' });
    assert.equal(row(audit(ms([...partTimeFall, ...later]), rules, '2026-12-10'), 'ms.residency').status, 'in_progress');
  });
  it('a final grade dated ahead still counts, as it always has (2026-09-13: it draws its own warning)', () => {
    const graded = at(fall(2029), ['CSE 60321', 'CSE 60427', 'CSE 60535'], { grade: 'A' });
    assert.equal(row(audit(ms([...partTimeFall, ...graded]), rules, '2026-12-10'), 'ms.residency').status, 'met');
  });
  it('a fall not begun does not make the summer before it count (Academic Code §3.6)', () => {
    const s = ms(
      [ndCourse('CSE 60770', { term: spring(2026), grade: 'A' }), ndCourse('CSE 60625', { term: { season: 'summer', year: 2026 }, grade: 'IP' }), ...at(fall(2026), ['CSE 60333', 'CSE 60746', 'CSE 60111'], { grade: 'IP' })],
      { entryTerm: spring(2026), bachelorsAwarded: spring(2025) },
    );
    const res = row(audit(s, rules, '2026-07-15'), 'ms.residency');
    assert.equal(res.status, 'in_progress');
    assert.match(res.detail, /Registered for Fall 2026: 9 credits\./);
  });
});
