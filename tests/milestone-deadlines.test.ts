// The deadline beside every date in the Milestones card (DGS 2026-10-04: "In
// the Milestones, next to all the dates, specify the deadlines.").
// report.milestoneDeadlines (src/engine/requirements/milestone-deadlines.ts),
// worded by src/ui/milestone-deadline.ts. The card must never raise an alarm
// the report does not, nor say "late" about a date that is merely missing
// (the adversarial review's cases, 2026-10-04).
//
// Since 2026-12-19 (DGS: the page checks the course-relevant requirements;
// what comes after shows its date only) the card has four dates on the Ph.D.
// tab — the advisor, the qualifier's recorded completion, the Oral Candidacy
// Exam and the master's candidacy application — and two on the MSCSE tab. The
// boxes for the research component, the RCR training, the admission, the
// defense, the dissertation and the MSCSE's thesis and project went, and
// their deadlines with them: those dates are lines under "Dates to keep in
// mind". The exam's box carries its line's own words and no state.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { audit } from '../src/engine/audit.ts';
import { deadlinePoint } from '../src/engine/term.ts';
import type { MilestoneDateKey, Milestones, Student } from '../src/engine/types.ts';
import { deadlineText } from '../src/ui/milestone-deadline.ts';
import { allScenarios, buildRules } from './helpers.ts';
import { ndCourse, phdStudent } from './helpers/student.ts';

const rules = buildRules();
const deadlines = (s: Student, today: string) => audit(s, rules, today).milestoneDeadlines ?? {};
const texts = (s: Student, today: string) => Object.fromEntries(Object.entries(deadlines(s, today)).map(([k, v]) => [k, deadlineText(v!)]));
const mscse = (over: Partial<Student> = {}): Student => ({ schemaVersion: 1, program: 'mscse', entryTerm: { season: 'fall', year: 2026 }, priorMs: 'none', courses: [], milestones: {}, attestations: {}, ...over });
const fall = (year: number) => ({ season: 'fall' as const, year });
const spring = (year: number) => ({ season: 'spring' as const, year });

const PHD_KEYS: MilestoneDateKey[] = ['advisorIdentified', 'qualifierFormFiled', 'candidacyPassed', 'msCandidacyApplied'];
const MS_KEYS: MilestoneDateKey[] = ['advisorIdentified', 'msCandidacyApplied'];
/** The dates whose boxes left the card on 2026-12-19. */
const GONE: MilestoneDateKey[] = ['researchQualifierPassed', 'researchQualifierFailed', 'rcrTrainingCompleted', 'candidacyAdmitted', 'defensePassed', 'dissertationSubmitted', 'thesisTopicApproved', 'thesisDefensePassed', 'thesisDefenseFailed', 'thesisSubmitted', 'projectReportAccepted'];

describe('every date in the card has its deadline', () => {
  it('Ph.D., a Fall 2026 entrant in the first semester', () => {
    const t = texts(phdStudent(), '2026-10-04');
    assert.deepEqual(Object.keys(t).sort(), [...PHD_KEYS].sort());
    assert.deepEqual(t, {
      advisorIdentified: 'No deadline of its own — continuous advisor supervision is required throughout the Ph.D. (§2.3)',
      qualifierFormFiled: 'Due by the end of Spring 2028 — the qualifier’s 4 semesters (§4.4)',
      candidacyPassed: 'Due by the end of Spring 2030 (semester 8, §4.5) — for your planning; the page does not check this date',
      msCandidacyApplied: 'No date of its own — by the Graduate School calendar’s deadline for the semester you graduate in (Academic Code §6.1.6)',
    });
  });

  it('MSCSE: the advisor by the end of the first semester, and the master’s application by the Graduate School calendar', () => {
    const t = texts(mscse(), '2026-10-04');
    assert.deepEqual(Object.keys(t).sort(), [...MS_KEYS].sort());
    assert.equal(t['advisorIdentified'], 'Due by the end of Fall 2026 — your first semester (§2.3) · due this semester');
    assert.equal(t['msCandidacyApplied'], 'No date of its own — by the Graduate School calendar’s deadline for the semester you graduate in (Academic Code §6.1.6)');
  });

  it('no deadline for a date the card no longer has — on any record, whatever an older file carries', () => {
    const legacy: Milestones = { researchQualifierPassed: '2025-06-01', researchQualifierFailed: '2025-01-10', rcrTrainingCompleted: '2025-09-15', candidacyPassed: '2026-04-15', candidacyAdmitted: '2026-05-01', defensePassed: '2028-04-01', dissertationSubmitted: '2028-04-20' };
    for (const s of [phdStudent(), phdStudent({ entryTerm: fall(2023), milestones: legacy }), mscse(), mscse({ msOption: 'thesis', milestones: { thesisTopicApproved: '2027-01-10', thesisDefensePassed: '2028-04-01', thesisSubmitted: '2028-04-20', projectReportAccepted: '2028-05-01' } })]) {
      const d = deadlines(s, '2028-10-04');
      for (const key of GONE) assert.equal(d[key], undefined, key);
    }
    for (const sc of allScenarios()) {
      const d = audit(sc.student, buildRules(sc.rules.patch), sc.today).milestoneDeadlines ?? {};
      assert.deepEqual(Object.keys(d).filter((k) => !(sc.student.program === 'phd' ? PHD_KEYS : MS_KEYS).includes(k as MilestoneDateKey)), [], sc.name);
    }
  });
});

describe('the same date the requirement row counts against', () => {
  it('Ph.D.: the qualifier’s four semesters and the exam line’s eighth semester', () => {
    const s = phdStudent({ entryTerm: fall(2024), leaveSemesters: 1, leaveTerms: [{ season: 'spring', year: 2026 }], attestations: { qualifierExtensionSemesters: 1 } });
    const r = audit(s, rules, '2025-10-01');
    const d = r.milestoneDeadlines!;
    assert.equal(d.qualifierFormFiled!.date, r.requirements.find((x) => x.id === 'phd.qualifier')!.deadline!.date);
    assert.equal(d.candidacyPassed!.date, r.requirements.find((x) => x.id === 'phd.candidacy')!.dueLine!.date);
    assert.equal(deadlineText(d.candidacyPassed!), 'Due by the end of Fall 2028 (semester 9 — the eighth, extended; §4.5) — for your planning; the page does not check this date');
    // The Spring 2026 leave is inside the qualifier's four semesters, so it
    // moves them (red-team RT-032; DGS 2026-12-11, Q12 (a)).
    assert.equal(deadlineText(d.qualifierFormFiled!), 'Due by the end of Spring 2027 — the qualifier’s 4 semesters, extended by the DGS by one semester and by 1 semester on approved medical leave (§4.4)');
  });
  it('MSCSE: the advisor', () => {
    const r = audit(mscse(), rules, '2026-10-04');
    assert.equal(r.milestoneDeadlines!.advisorIdentified!.date, r.requirements.find((x) => x.id === 'shared.advisor')!.deadline!.date);
  });
});

describe('where the record stands against it', () => {
  it('the exam’s box carries no state: an entered date is never “late”, an empty box never “Overdue”', () => {
    // Entered after the eighth semester (Fall 2018 entrant, the Spring 2020 cohort's ninth: Fall 2022).
    const dated = deadlines(phdStudent({ entryTerm: fall(2018), milestones: { candidacyPassed: '2025-04-15' } }), '2026-10-04');
    assert.equal(dated.candidacyPassed!.state, undefined);
    assert.equal(dated.candidacyPassed!.due, undefined);
    assert.equal(deadlineText(dated.candidacyPassed!), 'Was due by the end of Fall 2022 (semester 9 — the eighth, extended; §4.5) — for your planning; the page does not check this date');
    // Empty, long past the semester: the same sentence, no alarm.
    const empty = deadlines(phdStudent({ entryTerm: fall(2018) }), '2026-10-04');
    assert.deepEqual(empty.candidacyPassed, dated.candidacyPassed);
    assert.doesNotMatch(deadlineText(empty.candidacyPassed!), /Overdue|after this deadline/);
    // Ahead of it: “Due by”.
    assert.match(deadlineText(deadlines(phdStudent({ entryTerm: fall(2023), milestones: { candidacyPassed: '2026-04-15' } }), '2026-10-04').candidacyPassed!), /^Due by the end of Spring 2027 \(semester 8, §4\.5\) — for your planning; the page does not check this date$/);
  });

  it('the qualifier’s recording: Overdue and late in the report’s words while a course component is open', () => {
    const open = deadlines(phdStudent({ entryTerm: fall(2023) }), '2026-10-04');
    assert.equal(open.qualifierFormFiled!.state, 'overdue');
    assert.equal(deadlineText(open.qualifierFormFiled!), 'Overdue — the deadline was the end of Spring 2025 — the qualifier’s 4 semesters (§4.4)');
    const soon = deadlines(phdStudent({ entryTerm: fall(2025) }), '2026-10-04');
    assert.equal(soon.qualifierFormFiled!.state, 'due_soon');
    assert.match(deadlineText(soon.qualifierFormFiled!), /^Due by the end of Spring 2027 — the qualifier’s 4 semesters \(§4\.4\) · due next semester$/);
  });

  it('the qualifier passed under the earlier rules: its recording is still asked for', () => {
    const d = deadlines(phdStudent({ entryTerm: fall(2020), attestations: { qualifierPassedUnderPriorRules: true } }), '2026-10-04');
    assert.equal(deadlineText(d.qualifierFormFiled!), 'No deadline of its own — you passed the qualifying examination under the earlier requirements; if the completion is not recorded yet, ask the Grad Admin to record it (§4.4)');
    const recorded = deadlines(phdStudent({ entryTerm: fall(2020), attestations: { qualifierPassedUnderPriorRules: true }, milestones: { qualifierFormFiled: '2022-05-01' } }), '2026-10-04');
    assert.equal(deadlineText(recorded.qualifierFormFiled!), 'No deadline of its own — you passed the qualifying examination under the earlier requirements');
  });

  it('the course components complete: the recording has no date of its own — with or without the research component', () => {
    const s = (milestones: Milestones = {}) =>
      phdStudent({
        entryTerm: fall(2022),
        courses: [ndCourse('CSE 60111', { term: fall(2022) }), ndCourse('CSE 60321', { term: fall(2022) }), ndCourse('CSE 60641', { term: spring(2023) })],
        milestones,
      });
    const r = audit(s(), rules, '2026-10-04');
    assert.equal(r.requirements.find((x) => x.id === 'phd.qualifier')!.status, 'met');
    const TEXT = 'No deadline of its own — the qualifier’s course components are complete; ask the Grad Admin to record them (§4.4)';
    assert.equal(deadlineText(r.milestoneDeadlines!.qualifierFormFiled!), TEXT);
    // An older file's research-component date makes no difference.
    assert.equal(deadlineText(deadlines(s({ researchQualifierPassed: '2023-12-01' }), '2026-10-04').qualifierFormFiled!), TEXT);
    assert.equal(deadlineText(deadlines(s({ researchQualifierFailed: '2023-12-01' }), '2026-10-04').qualifierFormFiled!), TEXT);
    // Recorded: nothing more to ask.
    assert.equal(deadlineText(deadlines(s({ qualifierFormFiled: '2023-06-01' }), '2026-10-04').qualifierFormFiled!), 'No deadline of its own — the qualifier’s course components are complete (§4.4)');
  });

  it('a transfer from the MSCSE: the qualifier clocks from the transfer, the eighth semester from the MSCSE start', () => {
    const s = phdStudent({ entryTerm: fall(2025), background: { bachelors: 'elsewhere', graduate: 'nd-mscse-transfer', transferredTerm: spring(2026) } });
    const t = texts(s, '2026-10-04');
    assert.equal(t['qualifierFormFiled'], 'Due by the end of Fall 2027 — the qualifier’s 4 semesters, counted from your transfer (§4.4)');
    assert.equal(t['candidacyPassed'], 'Due by the end of Spring 2029 (semester 8, §4.5) — for your planning; the page does not check this date');
  });

  it('MSCSE: an advisor on record is done, dated after the first semester or only named', () => {
    assert.equal(deadlines(mscse({ entryTerm: fall(2025), milestones: { advisorName: 'Prof. Example' } }), '2026-10-04').advisorIdentified!.state, 'done');
    const d = deadlines(mscse({ entryTerm: fall(2025), milestones: { advisorIdentified: '2026-03-01' } }), '2026-10-04');
    assert.equal(d.advisorIdentified!.state, 'done');
    assert.equal(deadlineText(d.advisorIdentified!), 'Due by the end of Fall 2025 — your first semester (§2.3)');
  });

  it('MSCSE: a finished thesis record raises nothing, before the five years or after them', () => {
    const sc = allScenarios().find((x) => x.name === 'mscse-thesis-complete')!;
    const s: Student = sc.student;
    for (const today of ['2031-05-01', '2031-10-01']) {
      const r = audit(s, buildRules(sc.rules.patch), today);
      assert.equal(r.requirements.find((x) => x.id === 'ms.timeLimit')!.status, 'not_applicable');
      for (const [k, v] of Object.entries(r.milestoneDeadlines ?? {})) assert.ok(v!.state !== 'overdue' && v!.state !== 'due_soon' && v!.state !== 'late', `${k} at ${today}: ${v!.state}`);
    }
  });

  it('a parameter missing from the sheet: no deadline is shown for it', () => {
    const r = audit(phdStudent(), buildRules({ parameters: { candidacy_deadline_semester: null } }), '2026-10-04');
    assert.equal(r.milestoneDeadlines!.candidacyPassed, undefined);
    const q = audit(phdStudent(), buildRules({ parameters: { qualifier_deadline_semesters: null } }), '2026-10-04');
    assert.equal(q.milestoneDeadlines!.qualifierFormFiled, undefined);
    assert.ok(q.milestoneDeadlines!.candidacyPassed);
  });

  // One phrase per date (DECISIONS 2026-09-05: a day inside a term reads
  // "mid-Spring 2028") — the phrase the boxes and the date lines share.
  it('the shared phrase for a day inside a term', () => {
    assert.equal(deadlinePoint('2027-04-20'), 'mid-Spring 2027');
  });
});

// Appendix A: "Students enrolled during the spring 2020 semester" (policy
// review round 3, P3-ac-6.2-app-2; DGS 2026-10-07: option (a)). A Notre Dame
// graduate enrollment IN Spring 2020 puts a later Ph.D. entrant in the cohort;
// one that ended before it does not. Scenario phd-covid-cohort-through-nd-mscse
// has the MSCSE conferred in Spring 2020.
describe('the Spring 2020 cohort, read from Notre Dame graduate enrollment', () => {
  const ndMs = (courseId: string, term: Student['entryTerm']) => ({ courseId, credits: 3, term, grade: 'A' as const, origin: 'transfer' as const, institution: 'University of Notre Dame', degreeLevel: 'masters' as const });
  const limit = (s: Student) => audit(s, buildRules(), '2026-10-05').requirements.find((r) => r.id === 'phd.timeLimit')!.dueLine?.label ?? '';
  const fall = (year: number) => ({ season: 'fall' as const, year });
  const spring = (year: number) => ({ season: 'spring' as const, year });
  it('a Notre Dame graduate course dated Spring 2020: in the cohort, with no conferral term on the record', () => {
    assert.match(limit(phdStudent({ entryTerm: fall(2020), courses: [ndMs('CSE 60001', spring(2020)), ndCourse('CSE 60641', { term: fall(2020) })] })), /^Due before Fall 2029/);
  });
  it('a master’s conferred in Spring 2019, its courses before then: not in the cohort', () => {
    assert.match(limit(phdStudent({ entryTerm: fall(2020), ndMasters: { term: spring(2019) }, courses: [ndMs('CSE 60001', fall(2017)), ndMs('CSE 60002', fall(2018)), ndCourse('CSE 60641', { term: fall(2020) })] })), /^Due before Fall 2028/);
  });
  it('an undergraduate course in Spring 2020 is not graduate enrollment', () => {
    const ug = { ...ndMs('CSE 40001', spring(2020)), degreeLevel: 'bachelors' as const };
    assert.match(limit(phdStudent({ entryTerm: fall(2020), courses: [ug, ndCourse('CSE 60641', { term: fall(2020) })] })), /^Due before Fall 2028/);
  });
});
