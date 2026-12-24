// The requests for the Grad Admin (src/ui/grad-admin-request.ts). One request
// per errand since 2026-12-19 (DGS: "separate them into several buttons. It's
// not always possible from the transcript to infer whether credit has been
// transferred or the qualifier completion has been recorded"): the credit
// transfer, the recording of the qualifier's completion and the master's
// degree — each its own email with a plain-language opening (what I am
// asking, why I am writing to you, what happens next), its numbered actions,
// the editable / do-not-modify markers, its own evidence below the line and
// the DGS in cc. Until then ONE "processing request" carried all of it with
// every requirement's standing (DGS 2026-09-06, 2026-09-28, 2026-10-15); the
// tables' own cells are still checked here, through the same table builder.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { audit } from '../src/engine/audit.ts';
import type { CourseEntry, Grade, Student } from '../src/engine/types.ts';
import { OCE_FULL } from '../src/ui/first-mention.ts';
import { processingItems, requirementTables, selfCheckFileName } from '../src/ui/grad-admin-request.ts';
import { allTables, editablePart, gradAdminAll } from './helpers/grad-admin.ts';
import { htmlRequirementBlock } from '../src/ui/email-html.ts';
import { whyFor } from '../src/ui/email-why.ts';
import { bareHtml } from './helpers/bare-html.ts';
import { buildRules, loadScenario } from './helpers.ts';
import { ndCourse, phdStudent, transferCourse } from './helpers/student.ts';

const rules = buildRules(); // fixture ExternalCourses tab: CS 50300 transferable=yes (core os), CS 59000 no
const purdue = (courseId: string, title: string): CourseEntry => transferCourse(courseId, title, { degreeLevel: 'masters' });
const nd = (courseId: string, title: string, season: 'fall' | 'spring', year: number, grade: Grade = 'A', credits = 3): CourseEntry => ndCourse(courseId, { title, credits, term: { season, year }, grade });
const student = (extra: Partial<Student> = {}): Student => phdStudent({
  priorMs: 'completed',
  gpa: 3.5,
  courses: [
    purdue('CS 50300', 'Operating Systems'),
    purdue('CS 59000', 'Special Topics'),
    purdue('CS 77777', 'Unruled Topics'),
    // The candidacy exam needs the coursework complete or in progress (§4.5,
    // enforced since 2026-09-12): eight regular courses at Notre Dame.
    ...['CSE 60641', 'CSE 60111', 'CSE 60321', 'CSE 60427', 'CSE 60535', 'CSE 60762', 'CSE 60770', 'CSE 60876'].map((courseId, i) => ({
      // Two a semester, complete before the Spring 2029 OCE (§4.5 as of the exam's semester, 2026-10-06).
      courseId, credits: 3, term: { season: (Math.floor(i / 2) % 2 === 0 ? 'fall' : 'spring') as 'fall' | 'spring', year: 2026 + Math.floor((Math.floor(i / 2) + 1) / 2) }, grade: 'A' as const, origin: 'nd' as const,
    })),
  ],
  milestones: { advisorIdentified: '2026-09-10', advisorName: 'Prof. Example', advisorTtt: 'yes', candidacyPassed: '2029-04-01' },
  ...extra,
});
const opts = { todayIso: '2029-05-01', entryTerm: 'Fall 2026', priorStudy: 'Completed prior M.S. or Ph.D.', gpa: 3.5 };
const build = (s: Student) => gradAdminAll(audit(s, rules, opts.todayIso), s, rules, opts);
/** The text holds this passage, word for word. */
const has = (text: string, part: string, why = 'missing') => assert.ok(text.includes(part), `${why}: ${JSON.stringify(part)}\n--- in ---\n${text.slice(0, 2400)}`);

describe('re-voicing for an email from the student', () => {
  // The engine speaks to the student ("your"); a request is the student
  // writing (advisor-summary.ts firstPerson). The seminar row's note for an
  // MSCSE→Ph.D. transfer is one such sentence (2026-10-04).
  it('“your transfer” reads “my transfer”', () => {
    const s = student({ background: { bachelors: 'elsewhere', graduate: 'nd-mscse-transfer', transferredTerm: { season: 'spring', year: 2027 } } });
    const report = audit(s, rules, opts.todayIso);
    // The transfer note is a { note } — folded behind "Relevant Policies" on
    // the card — so the row as a request would print it leaves it out (facts
    // only, DGS 2026-10-28); the deadline it explains still counts from the
    // transfer. (No request prints the seminar row since 2026-12-19: this is
    // the table builder every request shares.)
    const row = allTables(report, s, rules).rows.find((t) => t.id === 'phd.seminar')!;
    assert.equal(row.word, 'Overdue');
    assert.deepEqual(row.deadline, { text: 'Overdue — was due by the end of Fall 2027 — the first year (approximate)', alert: 'passed' });
    assert.deepEqual(row.lines, ['Progress: CSE 63801: not yet. CSE 63802: not yet.']);
    const built = build(s);
    assert.equal(built.list.length, 2, 'the credit transfer and the qualifier');
    assert.doesNotMatch(built.text, /The first year is counted from/);
    assert.doesNotMatch(built.text, /\byour transfer\b/);
    // The re-voicing itself, where the note is still said (whyFor with its
    // notes — the advisor summary's).
    const seminar = report.requirements.find((r) => r.id === 'phd.seminar')!;
    assert.match(whyFor(seminar), /The first year is counted from my transfer into the Ph\.D\. in Spring 2027\./);
    assert.doesNotMatch(whyFor(seminar), /\byour transfer\b/);
  });
});

describe('processingItems', () => {
  // `dgs_approval` (DGS 2026-09-08): the DGS has ruled on the COURSE but not on
  // this student, so the Grad Admin has nothing to process until they do.
  it('a course the DGS decides case by case is not processable until the tick on that course records the approval (per course since 2026-09-27)', () => {
    const withCase = student({ courses: [purdue('STAT 51200', 'Applied Regression Analysis')] });
    const items = processingItems(audit(withCase, rules, opts.todayIso), withCase, rules);
    assert.deepEqual(items.transfers.map((t) => t.courseId), [], 'nothing for the Grad Admin yet');
    assert.equal(items.ready.transfer, false);
    assert.deepEqual(build(withCase).requests, {}, 'and no request is built for it');
    // Once the DGS's approval has come through and the student says so, it is
    // processed like any other approved transfer.
    const attested = { ...withCase, courses: withCase.courses.map((c) => ({ ...c, dgsApproved: true as const })) };
    const after = processingItems(audit(attested, rules, opts.todayIso), attested, rules);
    assert.deepEqual(after.transfers.map((t) => `${t.courseId}:${t.state}`), ['STAT 51200:approved']);
    assert.equal(after.ready.transfer, true);
    assert.match(build(attested).requests.transfer!.text, /\n1\. Submit the Transfer of Credits request to the Graduate School for STAT 51200 Applied Regression Analysis /);
  });

  it('the pre-approved transfer and the qualifier’s completion are one request each; unruled and denied courses never appear; a milestone date opens nothing', () => {
    const s = student();
    const report = audit(s, rules, opts.todayIso);
    const items = processingItems(report, s, rules);
    assert.deepEqual(items.transfers.map((t) => `${t.courseId}:${t.state}`), ['CS 50300:pre-approved']);
    assert.equal(items.msAlongTheWay, false, 'no M.S. coursework at Notre Dame yet');
    // The qualifier's completion (P3-cse-4a-3 (a), 2026-10-07): the course
    // components are complete. The card counts those alone since 2026-12-19
    // (DGS: the research component is a date the page does not check), so it
    // reads Met with no research result on the record.
    assert.equal(items.qualifierFormDue, true);
    const q = report.requirements.find((r) => r.id === 'phd.qualifier')!;
    assert.equal(q.status, 'met');
    assert.equal(report.requirements.find((r) => r.id === 'phd.qualifier.research')!.deadlineOnly, true);
    // "Ask the Grad Admin to record" since 2026-12-19 — §4.4 names no form
    // ("file the qualifier completion form with the Grad Admin" until then).
    assert.match(q.detail, /^2 of 2 parts done\. .*The research component is your advisor’s to decide; its date is under “Dates to keep in mind” \(§4\.4\.3\)\. Remember to ask the Grad Admin to record the completed course components \(§4\.4\)\.$/);
    // One request per errand (DGS 2026-12-19): two are ready, and the chip
    // counts requests — the two milestone dates (advisor, OCE) open nothing.
    assert.deepEqual(items.ready, { transfer: true, qualifier: true, masters: false });
    assert.equal(items.count, 2, 'the credit transfer and the qualifier');
    assert.deepEqual(items.lines, {
      // The credits to transfer said outright (DGS 2026-10-28); the card's line keeps its §.
      transfer: ['CS 50300 (Purdue University) — transfer 3 credits, recommended by the DGS in the course rules, to be submitted to the Graduate School (§5.2)'],
      qualifier: ['The qualifier’s course components are complete — core knowledge, specialization and nine credits of regular courses at Notre Dame (§4.4)'],
      masters: [],
    });
    assert.deepEqual(items.actions, {
      transfer: ['Submit the Transfer of Credits request to the Graduate School for CS 50300 Operating Systems (Purdue University, Fall 2024) — transfer 3 credits; recommended by the DGS in the course rules (§5.2).'],
      qualifier: ['Record the completion of my qualifier’s course components — the courses are listed below (§4.4).'],
      masters: [],
    });
    // Each request's own evidence (DGS 2026-12-19): the qualifier's rows in
    // the order printed; the transfer's evidence is its own tables. The
    // research component is a date line, and a date line is never evidence.
    assert.deepEqual(items.evidence.qualifier.map((t) => `${t.id}:${t.word}`), [
      'phd.qualifier:Met',
      'phd.qualifier.core.os:Met',
      'phd.qualifier.core.algorithms:Met',
      'phd.qualifier.core.architecture:Met',
      'phd.qualifier.categories:Met',
      'phd.credits.nd:Met',
    ]);
    assert.deepEqual(items.evidence.transfer, []);
    assert.deepEqual(items.evidence.masters, []);
    assert.deepEqual(items.courses.qualifier.map((c) => c.courseId), ['CSE 60111', 'CSE 60641', 'CSE 60321', 'CSE 60427', 'CSE 60535', 'CSE 60762', 'CSE 60770', 'CSE 60876']);
    assert.deepEqual(items.courses.transfer, []);
    // The DGS recommends, the Graduate School approves (policy review
    // 2026-10-04, P1-page-text-ui-3): once the student ticks it approved and
    // recorded, there is no transfer left to request — and the qualifier's
    // request says nothing of transfer credit.
    const ticked = { ...s, attestations: { ...s.attestations, transferRecorded: true } };
    const after = build(ticked);
    assert.deepEqual(after.items.ready, { transfer: false, qualifier: true, masters: false });
    assert.equal(after.items.count, 1, 'the qualifier alone');
    assert.deepEqual(after.items.lines.transfer, []);
    assert.deepEqual(after.items.actions.transfer, []);
    assert.equal(after.requests.transfer, undefined);
    assert.doesNotMatch(after.text, /CS 50300|transfer credit/i);
    // A requirement as a request prints it — the table builder's own cells.
    const rows = allTables(report, s, rules).rows;
    const row = (id: string) => rows.find((t) => t.id === id)!;
    assert.equal(row('shared.gpa').heading, 'Cumulative GPA of at least 3.0 (§2.2)');
    assert.deepEqual(row('shared.gpa').lines, ['Evidence: cumulative GPA 3.50.']);
    assert.deepEqual(row('shared.advisor').lines, ['Evidence: advisor Prof. Example; date 2026-09-10, as I entered it.']); // the student's own statement (item 6, 2026-10-11)
    // A date the page does not check builds no table — it is never printed
    // as a requirement's standing (the exam's own row did until 2026-12-19).
    assert.deepEqual(requirementTables(report, s, rules, ['phd.candidacy', 'phd.candidacyAdmission', 'phd.qualifier.research', 'phd.timeLimit']).rows, []);
    assert.ok(!rows.some((t) => report.requirements.find((r) => r.id === t.id)?.deadlineOnly), 'no date line among the tables');
    // A row the record does not have, or one that does not apply, is left out.
    assert.deepEqual(requirementTables(report, s, rules, ['ms.residency', 'phd.cap.fourk', 'shared.gpa']).rows.map((t) => t.id), ['shared.gpa']);
  });

  it('a tick changes nothing for a yes course and cannot settle an unlisted one (2026-09-27); an M.S. student’s milestone dates open nothing', () => {
    const s = student();
    for (const c of s.courses) c.dgsApproved = true;
    const items = processingItems(audit(s, rules, opts.todayIso), s, rules);
    assert.deepEqual(items.transfers.map((t) => `${t.courseId}:${t.state}`), ['CS 50300:pre-approved']);
    const ms = student({ program: 'mscse', milestones: { thesisDefensePassed: '2028-04-01', candidacyPassed: '2029-04-01' } });
    const msItems = processingItems(audit(ms, rules, opts.todayIso), ms, rules);
    assert.deepEqual(msItems.ready, { transfer: false, qualifier: false, masters: false });
    assert.equal(msItems.qualifierFormDue, false, 'the MSCSE has no qualifier');
  });

  it('course-based requirements table the courses the engine counted; residency tables the semesters', () => {
    // Ph.D.: core knowledge from a Notre Dame course, the two seminars.
    const s = student({
      courses: [nd('CSE 60641', 'Graduate Operating Systems', 'fall', 2026), nd('CSE 63801', 'Research Seminar I', 'fall', 2026, 'S', 1), nd('CSE 63802', 'Research Seminar II', 'spring', 2027, 'S', 1)],
      milestones: {},
      priorMs: 'none',
    });
    const report = audit(s, rules, '2027-06-01');
    const { rows, courses } = requirementTables(report, s, rules, ['phd.qualifier.core.os', 'phd.qualifier.core.algorithms', 'phd.seminar']);
    assert.deepEqual(rows.map((t) => [t.heading, t.word, t.lines]), [
      ['Core knowledge: Operating Systems (§4.4.1)', 'Met', ['Evidence: CSE 60641 (in the course table above).']],
      ['Core knowledge: Algorithms (§4.4.1)', 'In progress', ['Progress: No Algorithms course yet.']],
      ['2 credits of Research Seminar in year one (§4.2)', 'Met', ['Evidence: CSE 63801, CSE 63802 (in the course table above).']],
    ]);
    // ONE course table, each course with every row it feeds (DGS 2026-09-28).
    assert.deepEqual(courses.map((c) => [c.courseId, c.title, c.credits, c.grade, c.term, c.where, c.countsToward.join('; ')]), [
      ['CSE 60641', 'Graduate Operating Systems', '3', 'A', 'Fall 2026', 'Notre Dame', 'Core: OS (§4.4.1)'],
      ['CSE 63801', 'Research Seminar I', '1', 'S', 'Fall 2026', 'Notre Dame', 'Research seminar (2 cr) (§4.2)'],
      ['CSE 63802', 'Research Seminar II', '1', 'S', 'Spring 2027', 'Notre Dame', 'Research seminar (2 cr) (§4.2)'],
    ]);
    // M.S.: one full-time semester (9+ credits) satisfies residency — a semester table.
    const ms = student({
      program: 'mscse',
      priorMs: 'none',
      milestones: {},
      courses: [nd('CSE 60641', 'Graduate Operating Systems', 'fall', 2026), nd('CSE 60111', 'Complexity and Algorithms', 'fall', 2026), nd('CSE 60321', 'Advanced Computer Architecture', 'fall', 2026)],
    });
    const residency = allTables(audit(ms, rules, '2027-06-01'), ms, rules).rows.find((t) => t.id === 'ms.residency')!;
    assert.deepEqual([residency.heading, residency.columns, residency.rows, residency.lines], ['One semester of full-time status (or one summer session) (§3.3)', ['Semester'], [['Fall 2026']], []]);
  });
});

describe('gradAdminRequests', () => {
  it('each request addresses the Grad Admin with the DGS in cc; carries its subject, a plain-language opening, the transcripts line, the markers and its own tables; never says "audit"', () => {
    const built = build(student());
    assert.deepEqual(built.list.map((r) => [r.kind, r.subject]), [
      ['transfer', 'Credit transfer request (degree self-check) — Ph.D., entered Fall 2026'],
      ['qualifier', 'Qualifier completion to record (degree self-check) — Ph.D., entered Fall 2026'],
    ]);
    const transfer = built.requests.transfer!;
    const qualifier = built.requests.qualifier!;

    // ---- The credit transfer request. The part the student may edit, whole:
    // what I am asking, why I am writing to you, what happens next (DGS
    // 2026-12-19: "Make it easy for a new PhD student who knows nothing about
    // the degree requirements to understand why they are sending these …
    // Explain what will happen with these requests") — the record's bullets of
    // 2026-10-28 moved below the line. Every transcript goes with it (DGS
    // 2026-12-19). The credits to transfer said outright, no handbook
    // sections (DGS 2026-10-28).
    assert.equal(
      editablePart(transfer.text),
      [
        'Subject: Credit transfer request (degree self-check) — Ph.D., entered Fall 2026',
        '',
        'Dear Grad Admin,',
        '',
        'Student: [your name, netID and NDID]',
        '',
        'I am asking you to start the transfer of the course listed below to my Notre Dame record, so that it counts toward my Ph.D.',
        '',
        'Why I am writing to you: the department asks students to send a credit transfer request to the Grad Admin. The DGS (in cc) has already recommended this course for transfer; the Graduate School makes the final decision.',
        '',
        'What happens next: you submit the Transfer of Credits request to the Graduate School. Once it is approved and the credit is on my Notre Dame record, I mark it as recorded in the degree self-check. If any of it is already on my record, please let me know.',
        '',
        'Attached: all my transcripts (PDF) — my current Notre Dame transcript and every earlier one, undergraduate and graduate; the official transcripts go directly from each university’s registrar to the Graduate School.',
        '',
        'ACTION REQUESTED',
        '1. Submit the Transfer of Credits request to the Graduate School for CS 50300 Operating Systems (Purdue University, Fall 2024) — transfer 3 credits; recommended by the DGS in the course rules.',
        '',
        'Thank you!',
        '',
        '',
      ].join('\n'),
    );
    // Below the line: its own evidence only (DGS 2026-12-19) — the transfer
    // table, then the record's facts. "ND credits" always holds the credits
    // to transfer (DGS 2026-10-28: never empty).
    has(
      transfer.text,
      [
        '(You may edit anything above this line)',
        '----------------------------------------------------------------',
        '(DO NOT MODIFY ANYTHING BELOW THIS LINE)',
        '',
        'TRANSFER CREDIT TO SUBMIT TO THE GRADUATE SCHOOL — RECOMMENDED BY THE DGS IN THE COURSE RULES',
        'University\tCourse\tTitle\tCredits\tND credits\tGrade\tTerm\tSource',
        'Purdue University\tCS 50300\tOperating Systems\t3\t3\tA\tFall 2024\tsource not recorded (entered before October 11, 2026)',
        '',
        'ABOUT THIS RECORD',
        '- Program: Ph.D., entered Fall 2026',
        '- Prior study: completed prior M.S. or Ph.D.',
        '- GPA: 3.50',
        '- Courses: 11 with no recorded source (entered before October 11, 2026)',
        '- Milestone dates and ticked approvals: my own entries',
        '- Checked with the CSE degree self-check on May 1, 2029',
        '',
        'Generated by the CSE degree self-check tool (alpha version under testing; informational only — every decision rests with the DGS).',
        '',
      ].join('\n'),
    );
    assert.ok(transfer.text.endsWith('every decision rests with the DGS).\n'));
    // Nothing of the other errand, of the standing or of the milestone dates.
    assert.doesNotMatch(transfer.text, /qualif|MY STANDING|MILESTONE DATES, FOR THE RECORD|COURSES COUNTED|\[MET\]|\[OVERDUE\]/i);
    assert.doesNotMatch(transfer.text, /CS 59000|CS 77777/, 'a denied and an unruled course never appear');

    // ---- The qualifier request.
    assert.equal(
      editablePart(qualifier.text),
      [
        'Subject: Qualifier completion to record (degree self-check) — Ph.D., entered Fall 2026',
        '',
        'Dear Grad Admin,',
        '',
        'Student: [your name, netID and NDID]',
        '',
        'I am asking you to record that I have completed the course components of the Ph.D. qualifying examination.',
        '',
        'Why I am writing to you: the department asks students to notify the office when they complete the qualifier’s course requirement, and you keep the official record. The degree self-check shows the course components complete: core knowledge, specialization and nine credits of regular courses at Notre Dame. The research component is separate — my advisor files its own form. The DGS is in cc.',
        '',
        'What happens next: you check the courses listed below against my record and record the completion. If you need a form or anything else from me, please tell me; if it is already recorded, a short reply is enough. I then enter the date in the degree self-check.',
        '',
        'Attached: all my transcripts (PDF) — my current Notre Dame transcript and every earlier one, undergraduate and graduate.',
        '',
        'ACTION REQUESTED',
        '1. Record the completion of my qualifier’s course components — the courses are listed below.',
        '',
        'Thank you!',
        '',
        '',
      ].join('\n'),
    );
    // ONE course table, each course with every row it feeds (DGS 2026-09-28)
    // — here the rows the qualifier rests on.
    has(
      qualifier.text,
      [
        '(DO NOT MODIFY ANYTHING BELOW THIS LINE)',
        '',
        'COURSES THAT COMPLETE THE QUALIFIER’S COURSE COMPONENTS',
        'Course\tTitle\tCredits\tGrade\tTerm\tWhere\tCounts toward\tSource',
        'CSE 60111\tComplexity and Algorithms\t3\tA\tFall 2026\tNotre Dame\t9 regular credits at ND; Core: Alg; Specialization (3 groups)\tsource not recorded (entered before October 11, 2026)',
        'CSE 60641\tGraduate Operating Systems\t3\tA\tFall 2026\tNotre Dame\t9 regular credits at ND; Core: OS; Specialization (3 groups)\tsource not recorded (entered before October 11, 2026)',
        '',
      ].join('\n'),
    );
    assert.equal((qualifier.text.match(/CSE 60876\t/g) ?? []).length, 1, 'a course prints once, not under every row it feeds');
    // The qualifier's rows (a [WORD] tag per row in plain text): lines, not
    // filler tables (DGS 2026-09-28) — what meets a row. Every row is Met by
    // the time the request is offered, and the research component — a date
    // the page does not check — is not among them (DGS 2026-12-19).
    has(
      qualifier.text,
      [
        '',
        '[MET] Qualifying examination — course components',
        '    Evidence: 2 of 2 parts done.',
        '',
        '[MET] Core knowledge: Operating Systems',
        '    Evidence: CSE 60641 (in the course table above).',
        '',
        '[MET] Core knowledge: Algorithms',
        '    Evidence: CSE 60111 (in the course table above).',
        '',
        '[MET] Core knowledge: Computer Architecture',
        '    Evidence: CSE 60321 (in the course table above).',
        '',
        '[MET] Three specialization courses from three distinct groups, each B or higher',
        '    Evidence: CSE 60111, CSE 60641, CSE 60321, CSE 60427, CSE 60535 (in the course table above).',
        '',
        '[MET] At least 9 credits of regular courses taken at Notre Dame',
        '    Evidence: CSE 60111, CSE 60641, CSE 60321, CSE 60427, CSE 60535, CSE 60762, CSE 60770, CSE 60876 (in the course table above).',
        '',
        'ABOUT THIS RECORD',
        '- Program: Ph.D., entered Fall 2026',
      ].join('\n'),
    );
    // Nothing of the other errand; no row the qualifier does not rest on
    // (until 2026-12-19 every requirement's standing followed).
    assert.doesNotMatch(qualifier.text, /Transfer of Credits|CS 50300|Purdue|MY STANDING|MILESTONE DATES, FOR THE RECORD|Cumulative GPA of|Research Seminar|Dissertation|doctoral candidacy|within 8 years|\[OVERDUE\]|DEADLINE|Research component:|Dates to keep in mind|Oral Candidacy/i);
    assert.doesNotMatch(qualifier.text, /Three votes of four|requires both seminars/, 'no note of a card’s Relevant Policies');

    // ---- What holds of every request.
    for (const r of built.list) {
      assert.match(r.text, new RegExp(`^Subject: ${r.subject.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\n\\nDear Grad Admin,\\n\\nStudent: \\[your name, netID and NDID\\]\\n\\nI am asking you to `), r.kind);
      // The same skeleton as the other emails (DGS 2026-09-28): the numbered actions above the sign-off, then the markers.
      assert.match(r.text, /\n\nACTION REQUESTED\n1\. [^\n]+\n\nThank you!\n\n\(You may edit anything above this line\)\n-{10,}\n\(DO NOT MODIFY ANYTHING BELOW THIS LINE\)\n\n/, r.kind);
      assert.match(r.text, /\n\nWhy I am writing to you: [^\n]+\n\nWhat happens next: [^\n]+\n\nAttached: all my transcripts \(PDF\) — my current Notre Dame transcript and every earlier one, undergraduate and graduate[.;]/, r.kind);
      // No handbook section anywhere in a request (DGS 2026-10-28), in either flavour.
      assert.doesNotMatch(r.text, /§/, r.kind);
      assert.doesNotMatch(r.html, /§/, r.kind);
      assert.match(r.text, /\nGenerated by the CSE degree self-check tool \(alpha version under testing; informational only — every decision rests with the DGS\)\.\n$/, r.kind);
      assert.ok(!/audit/i.test(r.text.replace(/cse-degree-audit-\w+\.json/g, '')), 'never the word "audit" (the saved file’s name aside)');
      // No doctoral candidacy application, defense or dissertation in a request (DGS 2026-12-19).
      assert.doesNotMatch(r.text, /Doctoral Candidacy|defense|dissertation/i, r.kind);
      const html = bareHtml(r.html);
      assert.match(html, /^<div><p>Subject: [^<]+<\/p><p>Dear Grad Admin,<\/p><p>Student: <strong>\[your name, netID and NDID\]<\/strong><\/p><p>I am asking you to /, r.kind);
      assert.match(html, /<p><strong>\(You may edit anything above this line\)<\/strong><\/p><hr><p><strong>\(DO NOT MODIFY ANYTHING BELOW THIS LINE\)<\/strong><\/p>/, r.kind);
      assert.match(html, /<p>About this record<\/p><ul><li>Program: Ph\.D\., entered Fall 2026<\/li><li>Prior study: completed prior M\.S\. or Ph\.D\.<\/li><li>GPA: 3\.50<\/li><li>Courses: 11 with no recorded source \(entered before October 11, 2026\)<\/li><li>Milestone dates and ticked approvals: my own entries<\/li><li>Checked with the CSE degree self-check on May 1, 2029<\/li><\/ul>/, r.kind);
    }
    // HTML: the opening as three paragraphs with their labels in bold, the
    // transcripts line in bold (DGS 2026-10-28; "all my transcripts" since 2026-12-19), the actions a numbered list.
    has(
      bareHtml(transfer.html),
      '<p>I am asking you to start the transfer of the course listed below to my Notre Dame record, so that it counts toward my Ph.D.</p><p><strong>Why I am writing to you:</strong> the department asks students to send a credit transfer request to the Grad Admin. The DGS (in cc) has already recommended this course for transfer; the Graduate School makes the final decision.</p><p><strong>What happens next:</strong> you submit the Transfer of Credits request to the Graduate School. Once it is approved and the credit is on my Notre Dame record, I mark it as recorded in the degree self-check. If any of it is already on my record, please let me know.</p><p><strong>Attached: all my transcripts (PDF) — my current Notre Dame transcript and every earlier one, undergraduate and graduate; the official transcripts go directly from each university’s registrar to the Graduate School.</strong></p><table><tr><td><strong>Action requested</strong><ol><li>Submit the Transfer of Credits request to the Graduate School for CS 50300 Operating Systems (Purdue University, Fall 2024) — transfer 3 credits; recommended by the DGS in the course rules.</li></ol></td></tr></table><p>Thank you!</p>',
    );
    has(bareHtml(transfer.html), '<p>Transfer credit to submit to the Graduate School — recommended by the DGS in the course rules</p><table><tr><th>University</th><th>Course</th><th>Title</th><th>Credits</th><th>ND credits</th><th>Grade</th><th>Term</th><th>Source</th></tr><tr><td>Purdue University</td><td>CS 50300</td><td>Operating Systems</td><td>3</td><td>3</td><td>A</td><td>Fall 2024</td>');
    has(bareHtml(qualifier.html), '<p>Courses that complete the qualifier’s course components</p><table><tr><th>Course</th><th>Title</th><th>Credits</th><th>Grade</th><th>Term</th><th>Where</th><th>Counts toward</th><th>Source</th></tr>');
    // HTML: the page's pill colours inline (mail clients keep no stylesheet).
    // One block per requirement (DGS 2026-09-28, evening), the evidence inside
    // it — a row of the app's list since 2026-12-23, as in the advisor summary.
    has(qualifier.html, htmlRequirementBlock({ word: 'Met', color: 'green', title: 'Core knowledge: Operating Systems', section: '', part: true, lines: ['Evidence: CSE 60641 (in the course table above).'] }));
    has(qualifier.html, htmlRequirementBlock({ word: 'Met', color: 'green', title: 'Qualifying examination — course components', section: '', lines: ['Evidence: 2 of 2 parts done.'] }));
    assert.match(qualifier.html, /background:#e4f2ea;color:#10693f">Met<\/span>/);
    // The qualifier's own pill and the nine credits' are filled; its components' are not (2026-12-23).
    assert.equal((qualifier.html.match(/border-radius:99px/g) ?? []).length, 2);
    assert.doesNotMatch(qualifier.html, /Overdue|Deadline passed|Research component:/);
    assert.equal(selfCheckFileName('mscse', '2026-10-21'), 'cse-degree-audit-mscse-2026-10-21.json'); // the day checked in the name (U24)
  });

  it('a record with nothing for the Grad Admin builds no request — a met requirement alone never did (DGS 2026-10-15), and nothing is sent "for the record" (DGS 2026-12-19)', () => {
    const bare = student({ courses: [], milestones: {}, attestations: {} });
    const built = build(bare);
    assert.equal(built.items.count, 0, 'a met GPA row is no request');
    assert.deepEqual(built.items.ready, { transfer: false, qualifier: false, masters: false });
    assert.deepEqual(built.items.lines, { transfer: [], qualifier: [], masters: [] });
    assert.deepEqual(built.items.actions, { transfer: [], qualifier: [], masters: [] }, 'nothing to ask the Grad Admin to do');
    assert.deepEqual(built.requests, {});
    assert.equal(built.text, '');
    // The row itself still reads as the page shows it.
    const rows = allTables(audit(bare, rules, opts.todayIso), bare, rules).rows;
    assert.deepEqual(rows.find((t) => t.id === 'shared.gpa')?.lines, ['Evidence: cumulative GPA 3.50.']);
    // …and what the page does not check has no row to print at all.
    assert.equal(rows.some((t) => /^phd\.(dissertation|rcr|candidacy|timeLimit)|^phd\.qualifier\.research$/.test(t.id)), false, JSON.stringify(rows.map((t) => t.id)));
    assert.equal(rows.find((t) => t.id === 'phd.qualifier')?.word, 'Overdue', 'a row the page checks keeps its word');
  });
});

describe('the master’s candidacy item past the MSCSE’s time limit (policy review round 4, P4-mscse-2 (b), DGS 2026-10-11)', () => {
  it('stays in the request and the advisor email, with the passed limit named beside it and the 30 credits cited to DGS Handbook §3.21.1', async () => {
    const { actionItems } = await import('../src/ui/advisor-summary.ts');
    const sc = loadScenario('mscse-last-course-after-the-limit');
    const r = buildRules(sc.rules?.patch);
    const report = audit(sc.student, r, sc.today);
    const req = gradAdminAll(report, sc.student, r, { ...opts, todayIso: sc.today });
    assert.deepEqual(req.items.ready, { transfer: false, qualifier: false, masters: true });
    // The item (the page card's) keeps its sections; the request prints it
    // without them (DGS 2026-10-28: "No need to refer to handbook sections").
    assert.deepEqual(req.items.actions.masters, ['Initiate my Application for Admission to Master’s Degree Candidacy (Academic Code §6.1.6) — the self-check shows a 3.0 GPA and 30 credits, counting this semester’s (DGS Handbook §3.21.1) — the MSCSE’s time limit (§3.3) passed at the start of Fall 2026 (approximate); an extension is the Graduate School’s to grant.']);
    const text = req.requests.masters!.text;
    assert.match(text, /\n1\. Initiate my Application for Admission to Master’s Degree Candidacy — the self-check shows a 3\.0 GPA and 30 credits, counting this semester’s — the MSCSE’s time limit passed at the start of Fall 2026 \(approximate\); an extension is the Graduate School’s to grant\.\n/);
    // …and the opening says it too, where a new student reads why they are writing (DGS 2026-12-19).
    has(text, '\nI am asking you to start my Application for Admission to Master’s Degree Candidacy.\n\nWhy I am writing to you: the Graduate School requires this application before it awards a master’s degree, and it reaches the Graduate School through the department. The degree self-check shows a cumulative GPA of 3.0 or better and 30 credits, counting this semester’s — the MSCSE’s time limit passed at the start of Fall 2026 (approximate); an extension is the Graduate School’s to grant. The ADGS is in cc.\n\nWhat happens next: you submit the application by the Graduate School calendar’s deadline for the semester I graduate in. Please tell me if you need anything from me. I then enter its date in the degree self-check.\n');
    assert.doesNotMatch(text, /§/);
    assert.ok(actionItems(report).gradAdmin.some((x) => /Master’s Degree Candidacy .*time limit \(§3\.3\) passed at the start of Fall 2026/.test(x)));
  });
  // A record whose candidacy item IS printed (round 5, item 36: the old record
  // had no such item, so the test could not fail).
  it('a record inside its time limit has no such clause', () => {
    const sc = loadScenario('mscse-candidacy-application-due');
    const r = buildRules(sc.rules.patch);
    const report = audit(sc.student, r, sc.today);
    const { requests, items } = gradAdminAll(report, sc.student, r, opts);
    assert.equal(items.msCandidacyDue, true);
    const text = requests.masters!.text;
    assert.equal(requests.masters!.subject, 'Master’s candidacy application (degree self-check) — M.S. in CSE, entered Fall 2026');
    assert.match(text, /\n1\. Initiate my Application for Admission to Master’s Degree Candidacy — the self-check shows a 3\.0 GPA and 30 credits, counting this semester’s\.\n/);
    assert.doesNotMatch(text, /time limit passed/);
    // Its own evidence: the GPA and the 30 credits it rests on, over the courses counted.
    assert.match(text, /\nCOURSES COUNTED SO FAR\nCourse\tTitle\tCredits\tGrade\tTerm\tWhere\tCounts toward\tSource\n/);
    assert.match(text, /\n\[MET\] Cumulative GPA of at least 3\.0\n    Evidence: cumulative GPA \d\.\d\d\.\n/);
    assert.deepEqual(items.evidence.masters.map((t) => t.id), ['shared.gpa', 'ms.credits.total']);
  });
});

// The course table prints what is counted: credit on the Notre Dame record has
// no grade ("—", not "IP"), and a quarter course its semester-hour conversion
// with the transcript's figure in brackets (policy review round 4,
// P4-transfer-6; DGS 2026-10-12).
describe('the course table prints the credits counted (P4-transfer-6)', () => {
  const sp25 = { season: 'spring' as const, year: 2025 };
  const posted: CourseEntry = { courseId: 'CS 50100', title: 'Advanced Operating Systems', credits: 3, term: sp25, grade: 'IP', origin: 'transfer', institution: 'Purdue University', fromNdTranscript: true, registeredLevel: 'graduate', ndPosted: { term: sp25, credits: 3, level: 'graduate', institution: 'Purdue University' } };
  const ucsd = transferCourse('CSE 250A', 'Probabilistic Reasoning', { institution: 'University of California, San Diego', credits: 4, term: { season: 'fall', year: 2022 }, degreeLevel: 'masters' });
  const quarterRules = buildRules({ external: [{ university: 'UNIVERSITY OF CALIFORNIA, SAN DIEGO', course_id: 'CSE 250A', course_title: 'Probabilistic Reasoning', transferable_PhD: 'yes', transferable_MSCSE: 'yes', is_cse: 'yes', credit_system: 'quarter' }] });
  const row = (extra: CourseEntry[], r = buildRules(), id: string) => {
    const s = phdStudent({ entryTerm: { season: 'fall', year: 2024 }, priorMs: 'completed', bachelorsAwarded: { season: 'spring', year: 2021 }, background: { bachelors: 'elsewhere', graduate: 'elsewhere', finished: true }, courses: [...extra, ndCourse('CSE 60641', { term: { season: 'fall', year: 2024 } })] });
    return allTables(audit(s, r, '2026-10-11'), s, r).courses.find((c) => c.courseId === id);
  };
  it('credit on the Notre Dame record: “—”, not “IP”', () => {
    const c = row([posted], buildRules(), 'CS 50100');
    assert.ok(c, 'listed');
    assert.equal(c.grade, '—');
    assert.equal(c.credits, '3');
  });
  it('a quarter course: the converted credits, the transcript’s figure in brackets', () => {
    const c = row([ucsd], quarterRules, 'CSE 250A');
    assert.ok(c, 'listed');
    assert.equal(c.credits, '2.64 (4 quarter credits on the transcript)');
  });
});
