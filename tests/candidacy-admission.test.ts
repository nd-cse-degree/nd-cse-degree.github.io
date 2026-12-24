// The Oral Candidacy Exam and admission to doctoral candidacy are two things
// (DGS 2026-10-04, P2-dh-3.21-3.24-16: "OCE and doctoral candidacy are two
// different things. One can pass OCE first and then enter the doctoral
// candidacy later. Passing OCE is one of the requirements of doctoral
// candidacy.") — and since 2026-12-19 neither is checked on the page (DGS, on
// the after-OCE review: "OCE and Defense/dissertation do not need to be
// processed in the app"; what comes after the coursework "can remain on the
// app to show the deadline, but no active checking/monitoring are needed").
//
// Each is a DATE LINE: a title, when it is due, and its policies. No status,
// no "Overdue", no probation warning, no review item. What these tests pin is
// what is left:
//   - the two dates — §4.5's eighth semester for the exam (the sheet's
//     candidacy_deadline_semester) and the Graduate School's eighth semester
//     for admission (Academic Code §5.7.3; DGS Handbook §3.22.3) — with every
//     rule that moves them: a medical leave before the semester, an
//     accommodation for a birth or adoption in or before it, the Spring 2020
//     cohort's ninth semester;
//   - the exam's coursework, which is course-relevant and stays as facts on
//     its line (§4.5: "All coursework for the Ph.D. must be completed (or in
//     progress the same semester) before the candidacy exam can be taken");
//   - the exam's date once the student enters it: a plain fact;
//   - every condition for admission, as Relevant Policies.
// Invented records.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { audit } from '../src/engine/audit.ts';
import { DATES_GROUP } from '../src/engine/requirements/context.ts';
import type { CourseEntry, DetailPart, Milestones, Student, Term } from '../src/engine/types.ts';
import { actionItems } from '../src/ui/advisor-summary.ts';
import { gradAdminAll } from './helpers/grad-admin.ts';
import { doesNotApply, scoredRows } from '../src/ui/report.ts';
import { buildRules } from './helpers.ts';
import { ndCourse, phdStudent, transferCourse } from './helpers/student.ts';

const rules = buildRules();
const fall = (year: number): Term => ({ season: 'fall', year });
const spring = (year: number): Term => ({ season: 'spring', year });
const REGULAR = ['CSE 60641', 'CSE 60111', 'CSE 60321', 'CSE 60427', 'CSE 60535', 'CSE 60762', 'CSE 60770', 'CSE 60876'];
/** A Fall 2026 entrant with the 24 regular credits over the first four
 * semesters, those four ticked full-time and a 3.6 GPA. */
function ready(milestones: Milestones, over: Partial<Student> = {}): Student {
  const terms = [fall(2026), spring(2027), fall(2027), spring(2028)];
  return phdStudent({
    gpa: 3.6,
    courses: REGULAR.map((id, i) => ndCourse(id, { term: terms[Math.floor(i / 2)]! })),
    fullTimeTermOverrides: terms,
    milestones: { advisorIdentified: '2026-10-01', advisorName: 'Prof. Example', advisorTtt: 'yes', ...milestones },
    ...over,
  });
}
const rows = (s: Student, today: string, r = rules) => {
  const report = audit(s, r, today);
  return {
    report,
    oce: report.requirements.find((x) => x.id === 'phd.candidacy')!,
    admission: report.requirements.find((x) => x.id === 'phd.candidacyAdmission')!,
    limit: report.requirements.find((x) => x.id === 'phd.timeLimit')!,
  };
};
const notesOf = (parts: DetailPart[] | undefined): string =>
  (parts ?? [])
    .filter((p): p is { note: string; pageOnly?: true } => typeof p === 'object' && 'note' in p)
    .map((p) => p.note)
    .join(' | ');
/** The facts a line shows on its face: plain sentences and lists, no policy note. */
const factsOf = (parts: DetailPart[] | undefined): DetailPart[] => (parts ?? []).filter((p) => typeof p === 'string' || 'lead' in p || 'check' in p);

describe('two date lines, checked against nothing (DGS 2026-12-19)', () => {
  it('each is a title, a date and its policies — no status, no deadline state, not counted', () => {
    const { report, oce, admission } = rows(ready({}), '2027-01-15');
    for (const [line, title, section] of [
      [oce, 'Oral Candidacy Exam (OCE)', '§4.5'],
      [admission, 'Admission to doctoral candidacy', 'Academic Code §6.2.9'],
    ] as const) {
      assert.equal(line.deadlineOnly, true, title);
      assert.equal(line.status, 'not_applicable', title);
      assert.equal(line.statusLabel, undefined, title);
      assert.equal(line.deadline, undefined, 'no deadline state: nothing can call it Overdue or “due soon”');
      assert.equal(line.group, DATES_GROUP);
      assert.equal(line.title, title);
      assert.equal(line.citation.section, section);
      assert.equal(line.dueLine?.label, 'Due by the end of Spring 2030 — your semester 8 (approximate)');
      assert.equal(line.dueLine?.date, '2030-05-31'); // the end of Spring 2030, approximate
      assert.equal(line.dueLine?.passed, false);
      assert.equal(doesNotApply(line), false, 'shown on the page');
    }
    assert.ok(!scoredRows(report).some((r) => r.deadlineOnly), 'never in “x of y met”');
  });

  it('once the date has passed it reads “Was due” — never Overdue, never the probation warning as a finding', () => {
    const { report, oce, admission } = rows(ready({}), '2030-08-01');
    for (const line of [oce, admission]) {
      assert.equal(line.dueLine?.label, 'Was due by the end of Spring 2030 — your semester 8 (approximate)');
      assert.equal(line.dueLine?.passed, true);
      assert.equal(line.status, 'not_applicable');
      assert.equal(line.deadline, undefined);
      assert.doesNotMatch(line.detail, /Overdue|talk to the DGS|you may have been placed on probation/);
      assert.deepEqual(
        (line.detailParts ?? []).filter((p) => typeof p === 'object' && 'warn' in p),
        [],
      );
    }
    // The page does not know whether the exam was taken: nothing is asked of
    // the DGS, and the advisor summary carries no to-do for either line.
    assert.deepEqual((report.reviewFlags ?? []).filter((f) => /candidacy|Oral Candidacy|OCE/i.test(f)), []);
    const items = actionItems(report);
    for (const list of [items.student, items.advisor, items.dgs, items.gradAdmin]) assert.ok(!list.some((t) => /candidacy|Oral Candidacy|OCE/i.test(t)), JSON.stringify(list));
  });

  it('the policy the date comes from is still said — as a policy, behind Relevant Policies', () => {
    const { oce, admission } = rows(ready({}), '2027-01-15');
    assert.match(notesOf(oce.detailParts), /The Graduate School places a student who has not passed the candidacy exam by the end of the eighth semester on probation and discontinues University funding \(Academic Code §6\.2\.8\)/);
    assert.match(notesOf(oce.detailParts), /Passing the Oral Candidacy Exam \(OCE\) is one of the conditions for admission to doctoral candidacy, a separate step with the Graduate School — the next line/);
    assert.match(notesOf(admission.detailParts), /Be admitted by the end of your eighth semester: a student not admitted by then may be placed on probation and risks the loss of Graduate School funding \(Academic Code §5\.7\.3; DGS Handbook §3\.22\.3\)/);
  });
});

describe('the exam’s date is a plain fact, as the student entered it', () => {
  it('entered: “Passed on …, as you entered it” in place of the coursework list', () => {
    const { oce, admission } = rows(ready({ candidacyPassed: '2028-04-01' }), '2028-06-01');
    assert.deepEqual(factsOf(oce.detailParts), ['Passed on 2028-04-01, as you entered it']);
    assert.equal(oce.dueLine?.label, 'Due by the end of Spring 2030 — your semester 8 (approximate)', 'the date line still shows when it was due');
    assert.deepEqual(factsOf(admission.detailParts), [], 'the admission line states no fact about the exam');
  });

  it('nothing is read against it: a late exam, one with the credits short, one below the GPA floor — the same line, and no row moves', () => {
    const strip = (s: Student, today: string) =>
      audit(s, rules, today)
        .requirements.filter((r) => r.id !== 'phd.candidacy' && r.id !== 'phd.msAlongTheWay')
        .map((r) => [r.id, r.status, r.statusLabel, r.detail]);
    const today = '2030-10-01';
    // Late: after the eighth semester.
    assert.deepEqual(strip(ready({ candidacyPassed: '2030-09-15' }), today), strip(ready({ candidacyPassed: '2028-04-01' }), today));
    const late = rows(ready({ candidacyPassed: '2030-09-15' }), today);
    assert.deepEqual(factsOf(late.oce.detailParts), ['Passed on 2030-09-15, as you entered it']);
    assert.deepEqual(late.report.reviewFlags ?? [], rows(ready({ candidacyPassed: '2028-04-01' }), today).report.reviewFlags ?? []);
    // Credits short at the exam (the coursework-at-the-exam question went, 2026-12-19).
    const short = rows(ready({ candidacyPassed: '2027-04-01' }, { courses: [ndCourse('CSE 60641')] }), '2027-06-01');
    assert.equal(short.oce.status, 'not_applicable');
    assert.doesNotMatch(short.oce.detail, /At the exam|waits for the DGS|confirm your coursework/);
    // Below the 3.0 floor: the GPA card says so; the two lines do not weigh it.
    const low = rows(ready({ candidacyPassed: '2028-04-01' }, { gpa: 2.8 }), '2028-06-01');
    for (const line of [low.oce, low.admission]) assert.doesNotMatch(factsOf(line.detailParts).join(' '), /GPA|2\.80/);
    assert.equal(low.report.requirements.find((r) => r.id === 'shared.gpa')!.status, 'unmet');
  });

  it('dates an older saved file still carries are neither shown nor read', () => {
    // The admission, the training, the research component, the defense and the
    // submission had date boxes until 2026-12-19; a file saved before then
    // keeps them (state.ts writes them back), and the result is the one a
    // record without them gets.
    const legacy: Milestones = {
      candidacyPassed: '2028-04-01',
      candidacyAdmitted: '2028-03-01', // before the exam: used to go to the DGS
      rcrTrainingCompleted: '2027-09-15',
      researchQualifierPassed: '2029-06-01', // after its 18 months: used to wait for the DGS
      researchQualifierFailed: '2028-01-10',
      defensePassed: '2027-01-01', // before the exam: used to go to the DGS
      dissertationSubmitted: '2035-01-01', // after the eight years: used to read Eligibility at risk
    };
    const withDates = audit(ready(legacy), rules, '2030-10-01');
    const without = audit(ready({ candidacyPassed: '2028-04-01' }), rules, '2030-10-01');
    assert.deepEqual(withDates.requirements, without.requirements);
    assert.deepEqual(withDates.reviewFlags ?? [], without.reviewFlags ?? []);
    assert.deepEqual(withDates.warnings, without.warnings);
    assert.deepEqual(withDates.summary, without.summary);
    assert.deepEqual(actionItems(withDates), actionItems(without));
  });
});

describe('the eighth semester', () => {
  const DUE8 = 'Due by the end of Spring 2030 — your semester 8 (approximate)';
  const DUE9 = 'Due by the end of Fall 2030 — your semester 9 (the eighth, extended) (approximate)';

  it('the Spring 2020 cohort: the ninth semester on both lines, with Appendix A.4 (DGS 2026-10-04: its silence about admission is an oversight)', () => {
    const terms = [fall(2019), spring(2020), fall(2020), spring(2021)];
    const s = ready({}, { entryTerm: fall(2019), fullTimeTermOverrides: terms, courses: REGULAR.map((id, i) => ndCourse(id, { term: terms[Math.floor(i / 2)]! })) });
    const { oce, admission } = rows(s, '2026-10-04');
    for (const line of [oce, admission]) {
      assert.equal(line.dueLine?.label, 'Was due by the end of Fall 2023 — your semester 9 (the eighth, extended) (approximate)');
      assert.match(notesOf(line.detailParts), /Semester 8 is counted as semester 9 — extended by one semester for students enrolled in Spring 2020 \(Academic Code Appendix A\.4\)/);
    }
    // The policy sentences name the ninth semester and Appendix A.4 (policy review round 3, P3-ac-6.2-app-3 (a)).
    assert.match(notesOf(oce.detailParts), /not passed the candidacy exam by the end of the ninth semester on probation and discontinues University funding \(Academic Code §6\.2\.8, Appendix A\.4\)/);
    assert.match(notesOf(admission.detailParts), /Be admitted by the end of your ninth semester: a student not admitted by then may be placed on probation and risks the loss of Graduate School funding \(Academic Code §5\.7\.3, Appendix A\.4; DGS Handbook §3\.22\.3\)/);
    // Everyone else: the eighth, §6.2.8 alone.
    assert.match(notesOf(rows(ready({}), '2030-08-01').oce.detailParts), /by the end of the eighth semester on probation and discontinues University funding \(Academic Code §6\.2\.8\)/);
  });

  it('moves with an approved leave before the eighth semester — the exam’s and the admission’s alike', () => {
    const { oce, admission } = rows(ready({}, { leaveSemesters: 1, leaveTerms: [spring(2029)] }), '2027-01-15');
    assert.equal(oce.dueLine?.label, DUE9);
    assert.equal(admission.dueLine?.label, DUE9);
    assert.equal(oce.dueLine?.date, '2030-12-31');
    assert.match(notesOf(oce.detailParts), /Semester 8 is counted as semester 9 — extended by 1 semester on approved medical leave before it/);
  });

  // P3-ac-5a-1 (DGS 2026-10-05, option (a)): only a medical leave before the end of the
  // eighth semester of enrollment moves the deadline; an accommodation counts by
  // the semester of the birth or adoption (option 1).
  it('a leave after the eighth semester, or one whose semester is not given, does not move it', () => {
    const after = rows(ready({}, { leaveSemesters: 1, leaveTerms: [fall(2030)] }), '2027-01-15');
    assert.equal(after.oce.dueLine?.label, DUE8);
    assert.match(notesOf(after.oce.detailParts), /Not moved by the 1 medical leave semester after it: only a medical leave before the end of your eighth semester of enrollment, or an accommodation for a birth or adoption in or before it, moves this deadline/);
    const unplaced = rows(ready({}, { leaveSemesters: 1 }), '2027-01-15');
    assert.equal(unplaced.oce.dueLine?.label, DUE8);
    assert.match(notesOf(unplaced.oce.detailParts), /Enter which semester your medical leave was under Your standing/);
    // Its time limit moves either way.
    assert.equal(unplaced.limit.dueLine?.label, 'Due by mid-Spring 2035 — the 8-year limit, extended (approximate)');
    assert.match(unplaced.limit.detail, /extended by 1 semester on approved medical leave/);
  });

  // A leave semester before the entry term, or one entered for two leaves, is
  // not a usable semester: the line names it rather than dropping it without a
  // word (red-team RT-014, 2026-12-10). The eight-year limit still counts every
  // leave (DECISIONS 2026-10-05).
  it('a leave dated before entry, or entered twice, is named on the line; the time limit counts it', () => {
    const twice = rows(ready({}, { leaveSemesters: 2, leaveTerms: [spring(2029), spring(2029)] }), '2027-01-15');
    assert.equal(twice.oce.dueLine?.label, DUE9);
    assert.match(notesOf(twice.oce.detailParts), /Spring 2029 is entered for two of your medical leaves — correct it under Your standing; until then it counts once here/);
    assert.equal(twice.limit.dueLine?.label, 'Due before Fall 2035 — the 8-year limit, extended (approximate)');
    assert.match(twice.limit.detail, /extended by 2 semesters on approved medical leave/);
    const early = rows(ready({}, { leaveSemesters: 1, leaveTerms: [fall(2018)] }), '2027-01-15');
    assert.equal(early.oce.dueLine?.label, DUE8);
    assert.match(notesOf(early.oce.detailParts), /Your medical leave semester Fall 2018 is before your entry term \(Fall 2026\) — correct it under Your standing; until then it is not counted here/);
    assert.match(early.limit.detail, /extended by 1 semester on approved medical leave/);
  });

  it('an accommodation for a birth in the eighth semester moves it, even when taken in the ninth', () => {
    const birthIn8 = rows(ready({}, { accommodationSemesters: 1, accommodationEventTerms: [spring(2030)] }), '2027-01-15');
    assert.equal(birthIn8.oce.dueLine?.label, DUE9);
    assert.equal(birthIn8.admission.dueLine?.label, DUE9);
    assert.match(notesOf(birthIn8.oce.detailParts), /Semester 8 is counted as semester 9 — extended by 1 childbirth\/adoption accommodation for a birth or adoption in or before it/);
    const summerAfter = rows(ready({}, { accommodationSemesters: 1, accommodationEventTerms: [{ season: 'summer', year: 2030 }] }), '2027-01-15');
    assert.equal(summerAfter.oce.dueLine?.label, DUE8, 'a birth in the summer after the eighth semester is after it');
  });

  // Red-team RT-028 (DGS 2026-12-11, Q3 (a)): the semester an accommodation or
  // Appendix A.4 adds is a semester of enrollment too, so a medical leave in it
  // is skipped like any leave before the deadline (Academic Code §6.2.8, "the
  // student's eighth semester of enrollment").
  it('a leave in the semester an accommodation adds moves the deadline past it', () => {
    const s = () => ready({}, { accommodationSemesters: 1, accommodationEventTerms: [spring(2030)], leaveSemesters: 1, leaveTerms: [fall(2030)] });
    const r = rows(s(), '2027-01-15');
    const DUE10 = 'Due by the end of Spring 2031 — your semester 10 (the eighth, extended) (approximate)';
    assert.equal(r.oce.dueLine?.label, DUE10);
    assert.equal(r.admission.dueLine?.label, DUE10);
    assert.match(notesOf(r.oce.detailParts), /Semester 8 is counted as semester 10 — extended by 1 semester on approved medical leave before it and 1 childbirth\/adoption accommodation for a birth or adoption in or before it/);
    assert.doesNotMatch(notesOf(r.oce.detailParts), /Not moved by/);
    // Back from the leave, before the new date: it is still ahead.
    const back = rows(s(), '2031-02-01');
    assert.equal(back.oce.dueLine?.passed, false);
    assert.equal(back.admission.dueLine?.label, DUE10);
  });

  it('the Spring 2020 cohort: a leave in the ninth semester moves it to the tenth (RT-028)', () => {
    const terms = [fall(2019), spring(2020), fall(2020), spring(2021)];
    const s = ready({}, { entryTerm: fall(2019), fullTimeTermOverrides: terms, courses: REGULAR.map((id, i) => ndCourse(id, { term: terms[Math.floor(i / 2)]! })), leaveSemesters: 1, leaveTerms: [fall(2023)] });
    const { oce, admission } = rows(s, '2023-10-01');
    const DUE10 = 'Due by the end of Spring 2024 — your semester 10 (the eighth, extended) (approximate)';
    assert.equal(oce.dueLine?.label, DUE10);
    assert.equal(admission.dueLine?.label, DUE10);
    assert.match(notesOf(oce.detailParts), /Semester 8 is counted as semester 10 — extended by 1 semester on approved medical leave before it and one semester for students enrolled in Spring 2020/);
    assert.doesNotMatch(notesOf(oce.detailParts), /Not moved by/);
  });

  it('a leave after the added semester still does not move it (RT-028)', () => {
    const r = rows(ready({}, { accommodationSemesters: 1, accommodationEventTerms: [spring(2030)], leaveSemesters: 1, leaveTerms: [spring(2031)] }), '2027-01-15');
    assert.equal(r.oce.dueLine?.label, DUE9);
    assert.match(notesOf(r.oce.detailParts), /Not moved by the 1 medical leave semester after it/);
  });

  it('a leave before the eighth semester pushes it past the leave; leaves both sides count only the one before', () => {
    const both = rows(ready({}, { leaveSemesters: 2, leaveTerms: [fall(2028), spring(2031)] }), '2027-01-15');
    assert.equal(both.oce.dueLine?.label, DUE9);
    assert.match(notesOf(both.oce.detailParts), /extended by 1 semester on approved medical leave before it/);
  });
});

describe('the exam’s semester is the department’s number; the admission’s is the Graduate School’s', () => {
  it('a sheet that asks for the exam by semester 6 moves the exam’s line only', () => {
    const early = buildRules({ parameters: { candidacy_deadline_semester: '6' } });
    const open = rows(ready({}), '2027-03-01', early);
    assert.equal(open.oce.dueLine?.label, 'Due by the end of Spring 2029 — your semester 6 (approximate)');
    assert.equal(open.admission.dueLine?.label, 'Due by the end of Spring 2030 — your semester 8 (approximate)');
    const later = rows(ready({}), '2029-09-01', early);
    assert.equal(later.oce.dueLine?.label, 'Was due by the end of Spring 2029 — your semester 6 (approximate)');
    assert.equal(later.admission.dueLine?.passed, false);
  });

  it('a missing number: the line says which, and shows no date — never a default', () => {
    const missing = buildRules({ parameters: { candidacy_deadline_semester: null } });
    const { oce, admission } = rows(ready({}), '2027-03-01', missing);
    assert.equal(oce.dueLine, undefined);
    assert.deepEqual(
      (oce.detailParts ?? []).filter((p): p is { warn: string } => typeof p === 'object' && 'warn' in p).map((p) => p.warn),
      ["This date cannot be shown — the rules sheet is missing 'candidacy_deadline_semester'. Ask the DGS to add it to the Parameters tab"],
    );
    assert.equal(oce.status, 'not_applicable');
    // The coursework facts do not need the number.
    assert.equal(oce.courseworkReady, true);
    // The admission's eighth semester is the Graduate School's, kept in code.
    assert.equal(admission.dueLine?.label, 'Due by the end of Spring 2030 — your semester 8 (approximate)');
  });
});

// The OCE waits for the coursework (CSE §4.5; DGS 2026-10-05: "both 24 credits
// of regular courses and course components of the qualifier examination are
// needed (either completed or expected to complete in the same semester)").
// The line shows it as facts, and `courseworkReady` opens the exam's date box.
describe('the exam’s coursework, on its line', () => {
  const oce = (st: Student, today: string) => audit(st, rules, today).requirements.find((x) => x.id === 'phd.candidacy')!;
  const fall26 = fall(2026);
  const spring27 = spring(2027);
  const TTT: Milestones = { advisorIdentified: '2025-10-01', advisorName: 'Prof. Example', advisorTtt: 'yes' };
  type Lead = { lead: string; items: string[] };
  const lead = (st: Student, today: string): Lead => (oce(st, today).detailParts ?? []).find((p): p is Lead => typeof p === 'object' && 'lead' in p)!;

  it('a first-year student: everything still needed is named, and the eighth-semester date already shows', () => {
    const r = oce(phdStudent({ entryTerm: fall26 }), '2026-10-04');
    assert.notEqual(r.courseworkReady, true);
    assert.equal(r.dueLine?.label, 'Due by the end of Spring 2030 — your semester 8 (approximate)');
    assert.match(r.detail, /^Coursework for the exam: Regular-course credits: 0 of 24 complete — 24 more needed \(transferred regular-course credits count\); Core knowledge: 0 of 3 areas done — Operating Systems: no course yet, Algorithms: no course yet, Computer Architecture: no course yet; Specialization courses: /);
    assert.match(r.detail, /The OCE can be scheduled in the semester your coursework is complete or in its last semester — still needed: 24 more regular-course credits, an Operating Systems core-knowledge course, an Algorithms core-knowledge course, a Computer Architecture core-knowledge course and the specialization courses\./);
  });

  it('the last courses in progress THIS semester: ready — without the research component', () => {
    const st = phdStudent({ entryTerm: fall26, courses: REGULAR.map((id, i) => ndCourse(id, { term: i < 4 ? fall26 : spring27, ...(i < 4 ? {} : { grade: 'IP' as const }) })), milestones: TTT });
    assert.equal(oce(st, '2027-03-01').courseworkReady, true);
    assert.deepEqual(lead(st, '2027-03-01').items, ['Regular-course credits: 12 of 24 complete, 12 in progress — complete at the end of Spring 2027 (transferred regular-course credits count)', 'Core knowledge: done', 'Specialization courses: done']);
    // …but not while those courses are a semester away.
    const before = oce(st, '2026-11-01');
    assert.notEqual(before.courseworkReady, true);
    assert.match(before.detail, /The OCE can be scheduled in Spring 2027 at the earliest, the semester your coursework is expected to be complete\./);
  });

  it('the qualifier’s course components done but the 24 credits short: not ready, and the line says what is needed', () => {
    const st = phdStudent({ entryTerm: fall26, courses: REGULAR.slice(0, 3).map((id) => ndCourse(id, { term: fall26 })) });
    const r = oce(st, '2027-03-01');
    assert.notEqual(r.courseworkReady, true);
    assert.match(r.detail, /^Coursework for the exam: Regular-course credits: 9 of 24 complete — 15 more needed \(transferred regular-course credits count\); Core knowledge: done; Specialization courses: done\./);
    assert.match(r.detail, /The OCE can be scheduled in the semester your coursework is complete or in its last semester — still needed: 15 more regular-course credits\./);
  });

  it('transferred regular-course credits count toward the 24', () => {
    const st = phdStudent({
      entryTerm: fall26,
      priorMs: 'completed',
      bachelorsAwarded: { season: 'spring', year: 2022 },
      courses: [...REGULAR.slice(0, 7).map((id, i) => ndCourse(id, { term: i < 4 ? fall26 : spring27 })), transferCourse('CS 50300', 'Operating Systems', { institution: 'Purdue University', degreeLevel: 'masters' })],
      milestones: TTT,
    });
    assert.equal(oce(st, '2027-03-01').courseworkReady, true);
    assert.equal(lead(st, '2027-03-01').items[0], 'Regular-course credits: 24 of 24 complete (transferred regular-course credits count)');
  });

  // The advisor left the exam's line on 2026-12-19: the advisor card asks the
  // tenured or tenure-track question itself, with its own review item and Next
  // step (DGS: "TTT is important, needs to be checked by the student").
  it('the advisor’s faculty status does not hold the coursework back — the advisor card asks it', () => {
    const coursework = REGULAR.map((id, i) => ndCourse(id, { term: i < 4 ? fall26 : spring27 }));
    for (const milestones of [{}, { advisorName: 'Prof. A' }, { advisorName: 'Prof. A', advisorTtt: 'no' as const }, { advisorName: 'Prof. A', advisorTtt: 'unsure' as const }]) {
      const report = audit(phdStudent({ entryTerm: fall26, courses: coursework, milestones }), rules, '2027-09-15');
      const line = report.requirements.find((x) => x.id === 'phd.candidacy')!;
      assert.equal(line.courseworkReady, true, JSON.stringify(milestones));
      assert.ok(!lead(phdStudent({ entryTerm: fall26, courses: coursework, milestones }), '2027-09-15').items.some((t) => /advisor/i.test(t)));
      assert.notEqual(report.requirements.find((x) => x.id === 'shared.advisor')!.status, 'met', `the advisor card is where it shows: ${JSON.stringify(milestones)}`);
    }
    // The policy is still said on the line.
    const line = oce(phdStudent({ entryTerm: fall26, courses: coursework, milestones: TTT }), '2027-09-15');
    assert.match(notesOf(line.detailParts), /and you have a tenured or tenure-track advisor \(§2\.3\)/);
  });
});

// "This seems to satisfy the condition to make OCE/candidacy in progress, but
// it is still marked as not started. Why?" (DGS 2026-10-05, with a printout):
// the line says why, and only the courses the coursework needs are read.
describe('why the exam’s coursework is not ready yet', () => {
  const fall25 = fall(2025);
  const spring26 = spring(2026);
  const fall26 = fall(2026);
  const spring27 = spring(2027);
  const oce = (st: Student, today: string) => audit(st, rules, today).requirements.find((x) => x.id === 'phd.candidacy')!;
  // The printout's shape: 18 regular credits done (Architecture core and three
  // specialization groups among them), Operating Systems in progress this
  // semester, one more regular course in progress next semester — and no
  // Algorithms core course at all.
  const printout = (extra: CourseEntry[] = []) =>
    phdStudent({
      entryTerm: fall25,
      gpa: 3.6,
      courses: [
        ...['CSE 60321', 'CSE 60427', 'CSE 60535'].map((id) => ndCourse(id, { term: fall25 })),
        ...['CSE 60762', 'CSE 60770', 'CSE 60876'].map((id) => ndCourse(id, { term: spring26 })),
        ndCourse('CSE 60641', { term: fall26, grade: 'IP' }),
        ndCourse('CSE 60868', { term: spring27, grade: 'IP' }),
        ...extra,
      ],
      milestones: { advisorIdentified: '2025-10-01', advisorName: 'Prof. Example', advisorTtt: 'yes' },
    });

  it('a core-knowledge area with no course: the line names it', () => {
    const r = oce(printout(), '2026-10-05');
    assert.notEqual(r.courseworkReady, true);
    assert.match(
      r.detail,
      /^Coursework for the exam: Regular-course credits: 18 of 24 complete, 3 in progress, 3 registered for Spring 2027 — complete at the end of Spring 2027 \(transferred regular-course credits count\); Core knowledge: 1 of 3 areas done — Operating Systems: in progress \(CSE 60641, Fall 2026\), Algorithms: no course yet; Specialization courses: done\. The OCE can be scheduled in the semester your coursework is complete or in its last semester — still needed: an Algorithms core-knowledge course\./,
    );
  });

  it('every component under way, the last one next semester: the line names that semester', () => {
    const st = printout([ndCourse('CSE 60111', { term: spring27, grade: 'IP' })]);
    const r = oce(st, '2026-10-05');
    assert.match(r.detail, /Core knowledge: 1 of 3 areas done — Operating Systems: in progress \(CSE 60641, Fall 2026\), Algorithms: registered \(CSE 60111, Spring 2027\);/);
    assert.match(r.detail, /\. The OCE can be scheduled in Spring 2027 at the earliest, the semester your coursework is expected to be complete\./);
    assert.notEqual(r.courseworkReady, true);
    // …and in that semester it is ready.
    assert.equal(oce(st, '2027-02-15').courseworkReady, true);
  });

  it('a course the coursework does not need, dated next semester, does not hold it back', () => {
    const st = phdStudent({
      entryTerm: fall25,
      gpa: 3.6,
      courses: [
        ...['CSE 60641', 'CSE 60111', 'CSE 60321', 'CSE 60427'].map((id) => ndCourse(id, { term: fall25 })),
        ...['CSE 60535', 'CSE 60762', 'CSE 60770'].map((id) => ndCourse(id, { term: spring26 })),
        ndCourse('CSE 60876', { term: fall26, grade: 'IP' }),
        // Next semester's research registration, already entered.
        ndCourse('CSE 98900', { term: spring27, grade: 'IP', credits: 6 }),
      ],
      milestones: { advisorIdentified: '2025-10-01', advisorName: 'Prof. Example', advisorTtt: 'yes' },
    });
    assert.equal(oce(st, '2026-10-05').courseworkReady, true);
  });
});

// Every condition for admission to doctoral candidacy on the line (DGS
// 2026-10-05: "Doctoral candidacy has more conditions than this. Double check …
// Check all the policies and include them in this card."), as page-only
// Relevant Policies. The exam's own prerequisites — the committee request and
// the written proposal — are on the exam's line, one above.
describe('every condition for admission to doctoral candidacy', () => {
  const fresh = phdStudent({ entryTerm: fall(2026) });

  it('the admission line lists them all under Relevant Policies, and states no fact', () => {
    const { oce, admission } = rows(fresh, '2026-10-04');
    const notes = (admission.detailParts ?? []).filter((p): p is { note: string; pageOnly?: true } => typeof p === 'object' && 'note' in p);
    const text = notes.map((n) => n.note).join(' | ');
    for (const re of [
      /Admission to doctoral candidacy follows the Oral Candidacy Exam \(OCE\) and requires every condition below/,
      /Enrolled in the Ph\.D\. program and registered/,
      /Four consecutive semesters at full-time status in the program — at least 9 credit hours each fall and spring/,
      /the 24 regular-course credits \(§4\.2\) — transferred regular-course credits count/,
      /A cumulative GPA of 3\.0 or better/,
      /All training modules for the Responsible Conduct of Research and ethics: the Graduate School’s 3-hour ethics workshop/,
      // What the training's own card said until 2026-12-19, kept as a sentence here.
      /The ethics workshop is two 90-minute sessions, best taken in your first year; training your research funding requires, such as CITI modules, does not replace the workshop \(DGS Handbook §6\.3\.1\)/,
      /in CSE the written part is the dissertation proposal/,
      /At least one dissertation advisor who is tenured or tenure-track Notre Dame faculty, or a co-advisor who is/,
      /CSE has no language requirement \(§5\.3\)/,
      /official undergraduate transcript \(or diploma\)/,
      /Be admitted by the end of your eighth semester/,
      /the Grad Admin submits the Graduate School’s Application for Admission to Doctoral Candidacy/,
    ])
      assert.match(text, re);
    assert.ok(notes.filter((n) => n.pageOnly).length >= 10);
    assert.deepEqual(factsOf(admission.detailParts), []);
    // Said once: the exam's prerequisites are on the exam's line.
    assert.doesNotMatch(text, /send the DGS a written request naming your committee/);
    assert.match(notesOf(oce.detailParts), /Before the OCE: send the DGS a written request naming your committee — your advisor and at least three voting members/);
  });

  it('the policies stay on the page: no request to the Grad Admin carries them', () => {
    const report = audit(fresh, rules, '2026-10-04');
    const { text } = gradAdminAll(report, fresh, rules, { todayIso: '2026-10-04', entryTerm: 'Fall 2026', priorStudy: 'None', gpa: undefined });
    assert.doesNotMatch(text, /official undergraduate transcript \(or diploma\)|send the DGS a written request naming your committee/);
  });

  // The application is not processed through the app (DGS 2026-12-19: "OCE and
  // Defense/dissertation do not need to be processed in the app"): no request
  // to the Grad Admin carries it and no to-do names it, with every condition met.
  it('with every condition met, no request and no to-do carries the application', () => {
    const s = ready({ candidacyPassed: '2028-04-01' });
    const today = '2028-06-01';
    const report = audit(s, rules, today);
    const items = actionItems(report);
    for (const list of [items.student, items.advisor, items.dgs, items.gradAdmin]) assert.ok(!list.some((t) => /Doctoral Candidacy|admission to doctoral candidacy/i.test(t)), JSON.stringify(list));
    const built = gradAdminAll(report, s, rules, { todayIso: today, entryTerm: 'Fall 2026', priorStudy: 'None', gpa: 3.6 });
    assert.doesNotMatch(built.text, /Doctoral Candidacy/i);
    assert.doesNotMatch(built.text, /§/); // no handbook sections in a request (DGS 2026-10-28)
    assert.ok(![...built.actions, ...built.lines].some((l) => /Doctoral Candidacy/i.test(l)), JSON.stringify(built.lines));
  });
});

// "When something is 'does not apply', hide it and do not show it. Then,
// adjust the x of y met numbers accordingly." (DGS 2026-10-05): which rows the
// page leaves out, and the headline already does not count them.
describe('rows that do not apply', () => {
  it('the transfer row with no transfer course does not apply; an unused allowance, the along-the-way MSCSE and the date lines still show', () => {
    const report = audit(phdStudent({ entryTerm: fall(2026) }), rules, '2026-10-05');
    const byId = (id: string) => report.requirements.find((x) => x.id === id)!;
    assert.equal(doesNotApply(byId('phd.transfer')), true);
    assert.equal(doesNotApply(byId('phd.cap.fourk')), false);
    assert.equal(doesNotApply(byId('phd.msAlongTheWay')), false);
    for (const id of ['phd.qualifier.research', 'phd.candidacy', 'phd.candidacyAdmission', 'phd.timeLimit']) assert.equal(doesNotApply(byId(id)), false, id);
    assert.ok(!scoredRows(report).some(doesNotApply), 'never counted in x of y');
  });
});
