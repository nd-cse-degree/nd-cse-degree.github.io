// A course with no course number is listed by its title, everywhere the app
// names courses in words (DGS 2026-12-07: "Can you let the courses be listed
// with the titles instead of course numbers if the course numbers are 'N/A'?
// If that's not the case, just list courses using the course numbers.").
// Invented universities and courses throughout.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { courseName, courseNameWithTitle } from '../src/data/external.ts';
import { parseExternalTab } from '../src/data/parse.ts';
import type { SheetIssue } from '../src/data/types.ts';
import { audit } from '../src/engine/audit.ts';
import { courseworkSentence } from '../src/ui/next-steps.ts';
import { buildRules } from './helpers.ts';
import { phdStudent, transferCourse } from './helpers/student.ts';

const UNI = 'Example Lakeside University';

describe('courseName: the title when there is no number, else the number (DGS 2026-12-07)', () => {
  it('every way of writing "no number" gives the title, in quotes', () => {
    for (const id of ['N/A', 'n/a', 'none', '-', '']) assert.equal(courseName({ courseId: id, title: ' Harbour Signals ' }), '“Harbour Signals”', id);
  });
  it('a course with a number keeps its number, title or not', () => {
    assert.equal(courseName({ courseId: 'LAN 50100', title: 'Lantern Theory' }), 'LAN 50100');
    assert.equal(courseName({ courseId: 'LAN 50100' }), 'LAN 50100');
  });
  it('a course with neither keeps what it has', () => {
    assert.equal(courseName({ courseId: 'N/A' }), 'N/A');
    assert.equal(courseName({ courseId: 'N/A', title: '  ' }), 'N/A');
  });
  it('where a line lists number and title, a course with no number shows its title once', () => {
    assert.equal(courseNameWithTitle({ courseId: 'LAN 50100', title: 'Lantern Theory' }), 'LAN 50100 Lantern Theory');
    assert.equal(courseNameWithTitle({ courseId: 'N/A', title: 'Harbour Signals' }), '“Harbour Signals”');
  });
});

describe('the lists name courses with no number by their titles', () => {
  const fall = (year: number) => ({ season: 'fall' as const, year });
  const course = (title: string) => transferCourse('N/A', title, { credits: 3, term: fall(2024), degreeLevel: 'masters', institution: UNI });
  const student = phdStudent({
    entryTerm: fall(2026),
    priorMs: 'completed',
    bachelorsAwarded: { season: 'spring', year: 2024 },
    background: { bachelors: 'elsewhere', graduate: 'elsewhere', samePlace: false, finished: true },
    courses: [course('Harbour Signals'), course('Lantern Networks')],
  });
  const report = audit(student, buildRules(), '2027-01-15');

  it('the transfer row: waiting for the DGS, by title', () => {
    const row = report.requirements.find((r) => r.id === 'phd.transfer')!;
    assert.match(row.detail, /Waiting for the DGS: “Harbour Signals”\. “Harbour Signals”: The course rules do not say whether it is a CSE course/);
    assert.match(row.detail, /Waiting for the DGS: “Lantern Networks”\./);
    assert.doesNotMatch(row.detail, /N\/A/);
  });
  it('the next steps’ coursework sentence, by title', () => {
    assert.match(courseworkSentence(report, [], '2030-01-01') ?? '', /2 are waiting for the DGS \(“Harbour Signals”, “Lantern Networks”\)/);
  });
  it('each course line keeps its id for matching, and carries its title', () => {
    assert.deepEqual(report.courseLines.map((l) => [l.courseId, l.title]), [['N/A', 'Harbour Signals'], ['N/A', 'Lantern Networks']]);
  });
});

describe('the result cards name courses with no number by their titles (red-team RT-177)', () => {
  const fall = (year: number) => ({ season: 'fall' as const, year });
  const course = (title: string) => transferCourse('N/A', title, { credits: 3, term: fall(2024), degreeLevel: 'masters', institution: UNI });
  const student = phdStudent({
    entryTerm: fall(2026),
    priorMs: 'completed',
    bachelorsAwarded: { season: 'spring', year: 2024 },
    gpa: 3.8,
    background: { bachelors: 'elsewhere', graduate: 'elsewhere', samePlace: false, finished: true },
    courses: [course('Harbour Signals'), course('Lantern Networks'), course('Invented Algorithms')],
  });
  const report = audit(student, buildRules(), '2027-01-15');

  it('the “Courses counted” folds: each course by its title', () => {
    const listed = report.requirements.flatMap((r) => r.contributions ?? []);
    assert.ok(listed.length > 0);
    for (const c of listed) assert.notEqual(courseName(c), 'N/A', JSON.stringify(c));
    assert.ok(listed.some((c) => courseName(c) === '“Harbour Signals”'));
  });
  it('the Approvals card: the page names the courses; the plain detail keeps the ids the advisor email splits', () => {
    const row = report.requirements.find((r) => r.id === 'shared.approvals')!;
    // The card shows shortDetailParts (report.ts); the plain detail is the email's.
    assert.doesNotMatch(JSON.stringify(row.shortDetailParts), /N\/A/);
    assert.match(JSON.stringify(row.shortDetailParts), /“Harbour Signals”, “Lantern Networks”/);
    assert.match(row.detail, /N\/A/);
  });
  // The exam's coursework facts are on the Oral Candidacy Exam's date line
  // since 2026-12-19 (the admission's card until then).
  it('the exam line’s core line names the course waiting for the DGS by its title', () => {
    const card = report.requirements.find((r) => r.id === 'phd.candidacy')!;
    assert.match(card.detail, /Algorithms: waiting for the DGS \(“Invented Algorithms”\)/);
    assert.doesNotMatch(card.detail, /waiting for the DGS \(N\/A\)/);
    // The row's own key stays the id (DGS 2026-12-07: pendingBy keeps it).
    assert.deepEqual(report.requirements.find((r) => r.id === 'phd.qualifier.core.algorithms')!.pendingBy, ['N/A']);
  });
});

describe('the sheet diagnostics name an ExternalCourses row with no number by its title', () => {
  it('a bad cell on such a row', () => {
    const issues: SheetIssue[] = [];
    // The whole header (a missing column is an error since red-team RT-075); the row's other cells are blank.
    parseExternalTab(['university,course_id,course_title,transferable_PhD,satisfies_core_area,transferable_MSCSE,is_cse override,nd_credits', `"${UNI}","N/A","Harbour Signals","perhaps"`].join('\n'), [], issues);
    assert.equal(issues.length, 1);
    assert.match(issues[0]!.message, /^ExternalCourses row 2 \(Example Lakeside University “Harbour Signals”\): transferable_phd must be /);
  });
});
