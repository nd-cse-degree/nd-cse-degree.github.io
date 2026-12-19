// The candidacy deadline after a readmission (policy review round 3,
// P3-ac-6.2-app-1; DGS 2026-10-06: "The clock counts by calendar semesters
// regardless of the gap. However, exceptions can be approved by the graduate
// school when requested by the DGS."). The eighth semester for the Oral
// Candidacy Exam and admission to candidacy counts the fall and spring
// semesters a readmitted student was away — only an approved leave is skipped
// — and the two lines say so and name the exception.
//
// Since 2026-12-19 (DGS) both are dates the page shows and does not check: the
// line reads "Was due …" once the semester has passed, never Overdue, and the
// review request no longer asks the DGS whether to request the exception — the
// note on the line is what is left of it.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { audit } from '../src/engine/audit.ts';
import type { DetailPart, Student, Term } from '../src/engine/types.ts';
import { buildRules } from './helpers.ts';
import { ndCourse, phdStudent } from './helpers/student.ts';

const rules = buildRules();
const TODAY = '2025-10-05';
const fall = (year: number) => ({ season: 'fall' as const, year });
const spring = (year: number) => ({ season: 'spring' as const, year });

/** The finding's student: entered Fall 2021, enrolled to Spring 2023, withdrew, readmitted Fall 2024. */
const readmitted = (over: Partial<Student> = {}): Student =>
  phdStudent({
    entryTerm: fall(2021),
    readmittedTerm: fall(2024),
    bachelorsAwarded: spring(2021),
    gpa: 3.6,
    courses: [ndCourse('CSE 60641', { term: fall(2021) }), ndCourse('CSE 60111', { term: spring(2022) }), ndCourse('CSE 60321', { term: fall(2024) })],
    ...over,
  });
const row = (s: Student, id: string) => audit(s, rules, TODAY).requirements.find((r) => r.id === id)!;
const NOTE = 'Counted in calendar semesters from Fall 2021, the semesters you were away before your readmission in Fall 2024 included (DGS 2026-10-06); the Graduate School can approve an exception when the DGS requests one (Academic Code §1)';
const ASK = /^Candidacy deadline after my readmission: /;
const notesOf = (r: { detailParts?: DetailPart[] }): string[] => (r.detailParts ?? []).filter((p): p is { note: string } => typeof p === 'object' && 'note' in p).map((p) => p.note);

describe('a readmission’s gap is counted toward the eighth semester (DGS 2026-10-06)', () => {
  it('the calendar count stands: Spring 2025, passed — and both lines say why and name the exception', () => {
    for (const id of ['phd.candidacy', 'phd.candidacyAdmission']) {
      const line = row(readmitted(), id);
      assert.equal(line.dueLine?.label, 'Was due by the end of Spring 2025 — your semester 8 (approximate)', id);
      assert.equal(line.deadline, undefined, id);
      assert.ok(notesOf(line).includes(NOTE), `${id}: ${notesOf(line).join(' | ')}`);
      assert.doesNotMatch(line.detail, /review request asks|Overdue/, id);
    }
  });
  it('an approved leave is still the one thing that moves it', () => {
    const onLeave = readmitted({ readmittedTerm: undefined, leaveSemesters: 2, leaveTerms: [fall(2023), spring(2024)] });
    assert.equal(row(onLeave, 'phd.candidacy').dueLine?.label, 'Due by the end of Spring 2026 — your semester 10 (the eighth, extended) (approximate)');
    assert.ok(!row(onLeave, 'phd.candidacy').detail.includes('Counted in calendar semesters'));
  });
  it('the review request asks nothing about the deadline; the readmission itself is still confirmed', () => {
    const flags = audit(readmitted(), rules, TODAY).reviewFlags ?? [];
    assert.ok(!flags.some((f) => ASK.test(f)), JSON.stringify(flags));
    assert.ok(flags.some((f) => /^Readmission: I was readmitted in Fall 2024/.test(f)), 'the readmission line stays');
  });
  it('once the exam’s date is entered its line drops the note; the admission’s line keeps it, whatever an older file dates', () => {
    const passed = readmitted({ milestones: { candidacyPassed: '2025-04-20' } });
    assert.ok(!notesOf(row(passed, 'phd.candidacy')).includes(NOTE));
    assert.match(row(passed, 'phd.candidacy').detail, /^Passed on 2025-04-20, as you entered it\./);
    assert.ok(notesOf(row(passed, 'phd.candidacyAdmission')).includes(NOTE));
    const admitted = readmitted({ milestones: { candidacyPassed: '2025-04-20', candidacyAdmitted: '2025-05-01' } });
    assert.deepEqual(audit(admitted, rules, TODAY).requirements, audit(passed, rules, TODAY).requirements);
    assert.ok(!(audit(admitted, rules, TODAY).reviewFlags ?? []).some((f) => ASK.test(f)));
  });
  it('the warning says the time away is counted; an MSCSE record gets no candidacy lines', () => {
    const w = audit(readmitted(), rules, TODAY).warnings.find((x) => x.startsWith('Readmitted Fall 2024'))!;
    assert.match(w, /the clocks still count from Fall 2021, your original matriculation, in calendar semesters with the time away included \(Academic Code §6\.2\.6; DGS 2026-10-06\)/);
    const ms = audit(readmitted({ program: 'mscse', msOption: 'project' }), rules, TODAY);
    assert.ok(!(ms.reviewFlags ?? []).some((f) => ASK.test(f)));
    assert.equal(ms.requirements.find((r) => r.id === 'phd.candidacy'), undefined);
  });
});

// The note belongs to time away AT OR BEFORE the deadline's semester (red-team
// RT-254, 2026-12-10): the 2026-10-06 ruling — calendar semesters, the time
// away included — differs from counting semesters of enrollment only then.
// Away only after the eighth semester, the deadline had passed before the
// student left: no claim about the time away. The gap starts at the first fall
// or spring semester after the last Notre Dame course before the readmission;
// with no such course its start is unknown, and the note stays (never guess).
describe('the time away is counted only when it lies at or before the deadline (RT-254)', () => {
  const LATER = '2026-02-20';
  const record = (lastBefore: Term | undefined, readmittedTerm: Term, over: Partial<Student> = {}): Student =>
    phdStudent({
      entryTerm: fall(2020),
      readmittedTerm,
      bachelorsAwarded: spring(2020),
      gpa: 3.7,
      courses: [
        ...(lastBefore ? [ndCourse('CSE 60641', { term: fall(2020) }), ndCourse('CSE 98900', { term: lastBefore, credits: 9, grade: 'S' })] : []),
        ndCourse('CSE 98900', { term: readmittedTerm, credits: 9, grade: 'S' }),
      ],
      ...over,
    });
  const look = (s: Student) => {
    const report = audit(s, rules, LATER);
    const byId = (id: string) => report.requirements.find((r) => r.id === id)!;
    return { flags: report.reviewFlags ?? [], oce: byId('phd.candidacy'), admission: byId('phd.candidacyAdmission') };
  };

  it('away only after semester 8 (Spring 2024): the date, with no word of the time away', () => {
    const { flags, oce, admission } = look(record(spring(2024), fall(2025)));
    assert.equal(admission.dueLine?.label, 'Was due by the end of Spring 2024 — your semester 8 (approximate)');
    assert.equal(oce.dueLine?.label, 'Was due by the end of Spring 2024 — your semester 8 (approximate)');
    assert.ok(!flags.some((f) => ASK.test(f)), JSON.stringify(flags));
    assert.ok(flags.some((f) => /^Readmission: I was readmitted in Fall 2025/.test(f)), 'the readmission line stays');
    assert.ok(!admission.detail.includes('Counted in calendar semesters'), admission.detail);
    assert.ok(!oce.detail.includes('Counted in calendar semesters'), oce.detail);
  });

  it('away from semester 8 itself: the note stays, and nothing is asked', () => {
    const { flags, oce, admission } = look(record(fall(2023), fall(2024)));
    assert.ok(!flags.some((f) => ASK.test(f)), JSON.stringify(flags));
    for (const line of [oce, admission])
      assert.ok(line.detail.includes('Counted in calendar semesters from Fall 2020, the semesters you were away before your readmission in Fall 2024 included'), line.detail);
  });

  it('no Notre Dame course before the readmission: the gap’s start is unknown, so the note stays', () => {
    const { flags, admission } = look(record(undefined, fall(2025)));
    assert.ok(!flags.some((f) => ASK.test(f)), JSON.stringify(flags));
    assert.ok(admission.detail.includes('Counted in calendar semesters'), admission.detail);
  });
});
