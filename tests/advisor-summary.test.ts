// The "Send summary to advisor" email (src/ui/advisor-summary.ts), in the
// shape the DGS asked for on 2026-09-06: the requirements in handbook order,
// one section per group, each row coloured by status (green met / amber in
// progress or needs review / red not yet), with its why and deadline; then
// what the student, the advisor and the DGS each need to do. advisorSummary
// is pure string building over an AuditReport, so hand-made reports are
// enough; no rules or DOM needed.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { AuditReport, CourseEntry, RequirementResult, Student, Term } from '../src/engine/types.ts';
import { actionItems, advisorSummary, approvalItems, reviewForSummary, summaryWhy, whyFor } from '../src/ui/advisor-summary.ts';
import { coursesNeedingDgsReview } from '../src/engine/review.ts';
import { BADGE_STYLE, htmlHeading, htmlRequirementBlock } from '../src/ui/email-html.ts';
import { audit } from '../src/engine/audit.ts';
import { allScenarios, buildRules, loadScenario, phdCaseByCase } from './helpers.ts';
import { ndCourse, phdStudent } from './helpers/student.ts';
import { bareHtml, htmlWords } from './helpers/bare-html.ts';

function req(id: string, title: string, status: RequirementResult['status'], detail = '', group = 'Coursework — §4.2', section = '§4.2'): RequirementResult {
  // What a sentence says is in progress is under way, as the engine marks it (DGS 2026-12-24).
  const underWay = /\bin progress\b/i.test(detail) && status !== 'met' ? { underWay: ['CSE 60535'] } : {};
  return { id, group, title, status, detail, ...underWay, citation: { section, quote: 'quote' } };
}

const report: AuditReport = {
  program: 'phd',
  requirements: [
    req('shared.gpa', 'Cumulative GPA of at least 3.0', 'met', 'Cumulative GPA 3.50 meets the 3.0 minimum.', 'Basic requirements — §2.2–2.3', '§2.2'),
    { ...req('phd.credits.total', '60 total credits of courses & research', 'unmet', '14 of 60 credits complete. In progress: CSE 60535, CSE 98900 (9 credits) — 23 of 60 once passed.'), contributions: [{ courseId: 'CSE 60535', credits: 3, pending: true, kind: 'in_progress' }, { courseId: 'CSE 98900', credits: 6, pending: true, kind: 'in_progress' }] },
    // The courses a credit row counts ride into the Why column (DGS 2026-09-22).
    { ...req('phd.credits.regular', '24 credit hours of regular courses', 'in_progress', '12 of 24 credits complete. In progress: CSE 60535 (3 credits) — 15 of 24 once passed.'), contributions: [{ courseId: 'CSE 60641', credits: 3 }, { courseId: 'CSE 60111', credits: 3 }, { courseId: 'CSE 60535', credits: 3, pending: true as const, kind: 'in_progress' as const }] },
    req('phd.cap.noncse', 'At most 9 credits at 6xxxx from outside CSE', 'needs_dgs_review', 'needs approval: MATH 60610.'),
    req('phd.transfer', 'Transfer credit from prior graduate study', 'not_applicable', 'No prior M.S.'),
    {
      ...req('shared.approvals', 'Approval of your courses', 'needs_dgs_review', '', 'Approvals', '§3.2/§4.2/§5.2'),
      informational: true,
      detailParts: [{ lead: 'Your advisor and the DGS must both approve these — send the review request', items: ['MATH 60610 (non-CSE course — needs advisor + DGS approval (§3.2/§4.2))'] }],
    },
  ],
  courseLines: [{ courseId: 'CSE 60641', term: { season: 'fall', year: 2026 }, text: 'counts toward regular courses (3 cr)', mark: 'counts', counts: [] }],
  summary: { met: 1, conditional: 1, scored: 4 },
  warnings: [], tracks: [],
};

const opts = { todayIso: '2026-09-04', entryTerm: 'Fall 2026', priorStudy: 'No prior graduate degree', gpa: 3.5 };

describe('advisor summary: sections in handbook order, rows coloured by status', () => {
  const { text, html } = advisorSummary(report, opts);

  it('subject line and standing paragraph carry the headline facts', () => {
    assert.match(text, /^Subject: Degree self-check — Ph\.D\., entered Fall 2026 — 2 requirements in progress\n/);
    // No reminder to attach the transcripts: that is for the DGS's and the Grad Admin's messages (W-CL878; DGS 2026-12-27).
    assert.doesNotMatch(`${text}\n${html}`, /BEFORE YOU SEND|attach ALL/i);
    assert.match(text, /\nHere is my current standing from the CSE Graduate Degree Simulation tool, as of September 4, 2026 \(current semester: Fall 2026\)\.\n/);
    assert.match(text, /\nPh\.D\. \(Handbook §4\); entered Fall 2026; no prior graduate degree; cumulative GPA 3\.50\.\n/);
    assert.match(text, /\n1 of 4 requirements met · 1 conditionally met · 2 in progress\.\n/, 'the app’s headline, count for count (2026-12-23)');
    assert.doesNotMatch(text, /2026-09-04/, 'no ISO date anywhere');
  });

  it('text: one section per group in report order; every row tagged with the page status word', () => {
    const basic = text.indexOf('\nBASIC REQUIREMENTS — §2.2–2.3\n');
    const coursework = text.indexOf('\nCOURSEWORK — §4.2\n');
    assert.ok(basic >= 0 && coursework > basic, 'sections in handbook order');
    assert.match(text, /\n  \[MET\] Cumulative GPA of at least 3\.0 \(§2\.2\)\n      Why: Cumulative GPA 3\.50 meets the 3\.0 minimum\.\n/, 'met rows carry their Why (DGS 2026-09-22)');
    assert.match(text, /\n  \[IN PROGRESS\] 60 total credits of courses & research \(§4\.2\)\n      Why: 14 of 60 credits complete\. In progress: CSE 60535, CSE 98900 \(9 credits\) — 23 of 60 once passed\.\n/);
    assert.match(text, /\n  \[IN PROGRESS\] 24 credit hours of regular courses \(§4\.2\)\n      Why: 12 of 24 credits complete\. In progress: CSE 60535 \(3 credits\) — 15 of 24 once passed\.\n/, 'no course list — the summary is enough (DGS 2026-09-23)');
    assert.match(text, /\n  \[CONDITIONALLY MET\] At most 9 credits at 6xxxx from outside CSE \(§4\.2\)\n      Why: Needs approval: MATH 60610\.\n/);
    assert.doesNotMatch(text, /Transfer credit from prior graduate study/, '"does not apply" rows are left out');
    assert.doesNotMatch(text, /\nAPPROVALS\n|Approval of your courses/, 'the sign-off list feeds the to-do lists, not a section');
    assert.doesNotMatch(text, /Courses counted|COURSES COUNTED/, 'no course list (DGS 2026-09-23)');
  });

  it('HTML: a row per requirement under its group’s heading, not a five-column table (DGS 2026-09-28) — the title and the pill on one line, the why beneath', () => {
    // One block per requirement (DGS 2026-09-28, evening: "hard to see which
    // text is for which requirement"), drawn as a row of the app's list since
    // 2026-12-23: the why lives INSIDE the block.
    assert.ok(html.includes(`${htmlHeading('Basic requirements — §2.2–2.3')}${htmlRequirementBlock({ word: 'Met', color: 'green', title: 'Cumulative GPA of at least 3.0', section: '§2.2', lines: ['Cumulative GPA 3.50 meets the 3.0 minimum.'] })}`), html);
    assert.ok(html.includes(htmlRequirementBlock({ word: 'In progress', color: 'amber', title: '60 total credits of courses & research', section: '§4.2', lines: ['14 of 60 credits complete. In progress: CSE 60535, CSE 98900 (9 credits) — 23 of 60 once passed.'] })));
    assert.ok(html.includes(htmlRequirementBlock({ word: 'In progress', color: 'amber', title: '24 credit hours of regular courses', section: '§4.2', lines: ['12 of 24 credits complete. In progress: CSE 60535 (3 credits) — 15 of 24 once passed.'] })), html);
    // The only tables are layout: no column of data, no heading cell.
    assert.doesNotMatch(html, /<th\b|border="1"/, 'no table of data in the advisor summary');
    assert.equal((html.match(/<table /g) ?? []).length, (html.match(/<table role="presentation" /g) ?? []).length, 'every table says it is layout');
    assert.match(BADGE_STYLE.green, /^background:#e4f2ea;color:#10693f$/, 'the page’s met pill');
    // A met row lists its courses too — the Why cell is otherwise empty for it.
    const metWithCourses = advisorSummary({ ...report, requirements: [{ ...report.requirements[0]!, id: 'phd.credits.nd', title: 'Nine at ND', contributions: [{ courseId: 'CSE 60770', credits: 3 }] }] }, opts);
    assert.match(metWithCourses.text, /\[MET\] Nine at ND \(§2\.2\)\n      Why: Cumulative GPA 3\.50 meets the 3\.0 minimum\.\n/, 'contributions are not listed');
    assert.match(advisorSummary(report, { ...opts, advisors: ['Prof. X', 'Prof. Y'] }).text, /\nDear Prof\. X and Prof\. Y,\n[\s\S]*\nACTION REQUESTED — WHAT I NEED FROM YOU, MY ADVISORS\n/);
    assert.match(advisorSummary(report, { ...opts, advisors: ['Prof. X'] }).text, /\nDear Prof\. X,\n[\s\S]*\nACTION REQUESTED — WHAT I NEED FROM YOU, MY ADVISOR\n/);
    assert.match(advisorSummary(report, { ...opts, advisors: ['Prof. X', 'Prof. Y'] }).html, /<p>Dear Prof\. X and Prof\. Y,<\/p>/);
    // A name typed without a title gets "Prof."; an existing title is kept (DGS 2026-09-23).
    assert.match(advisorSummary(report, { ...opts, advisors: ['Matthew Morrison', 'Dr. Sharon Hu'] }).text, /\nDear Prof\. Matthew Morrison and Dr\. Sharon Hu,\n/);
    assert.match(advisorSummary(report, { ...opts, advisors: ['Professor Hu'] }).text, /\nDear Professor Hu,\n/);
    assert.match(text, /\nDear Advisor,\n/, 'no name entered → the generic salutation');
    // A seminar already taken is dropped (DGS 2026-09-23); the open one stays.
    // Two open course statements in a row become bullets; one does not.
    const seminar = advisorSummary({ ...report, requirements: [{ ...report.requirements[0]!, id: 'phd.seminar', title: 'Seminar', detail: 'CSE 63801: done (Fall 2026). CSE 63802: in progress (Spring 2027).' }] }, opts).text;
    assert.match(seminar, /\[MET\] Seminar \(§2\.2\)\n      Why: CSE 63802: in progress \(Spring 2027\)\.\n/);
    const twoOpen = advisorSummary({ ...report, requirements: [{ ...report.requirements[0]!, id: 'phd.seminar', title: 'Seminar', detail: 'CSE 63801: not yet. CSE 63802: in progress (Spring 2027).' }] }, opts).text;
    assert.match(twoOpen, /\[MET\] Seminar \(§2\.2\)\n      Why: CSE 63801: not yet\. CSE 63802: in progress \(Spring 2027\)\.\n/, 'no bullets (DGS 2026-09-23)');
    // The categories row names the groups satisfied, not the courses (DGS 2026-09-23).
    const cats = advisorSummary({ ...report, requirements: [{ ...report.requirements[0]!, id: 'phd.qualifier.categories', title: 'Categories', detail: '', detailParts: [{ lead: '3 qualifying courses covering 2 distinct groups', items: ['CSE 60641 Graduate Operating Systems → Systems and Software', 'CSE 60321 Advanced Computer Architecture → Architecture', 'CSE 60876 Research Methods → Architecture (flexible course — your assignment)'] }] }] }, opts).text;
    assert.match(cats, /\[MET\] Categories \(§2\.2\)\n      Why: 3 qualifying courses covering 2 distinct groups: Systems and Software, Architecture\.\n/);
    // Conditionally met is blue, as on the page (the Grad Admin request's colour, 2026-09-28; amber before).
    assert.ok(html.includes(htmlRequirementBlock({ word: 'Conditionally met', color: 'blue', title: 'At most 9 credits at 6xxxx from outside CSE', section: '§4.2', lines: ['Needs approval: MATH 60610.'] })));
    assert.doesNotMatch(html, /Transfer credit from prior graduate study/);
  });

  it('the advisor’s own actions come FIRST (DGS 2026-09-28), the standing list next, my to-dos and the other parties’ after it, the notices last', () => {
    const order = ['ACTION REQUESTED — WHAT I NEED FROM YOU, MY ADVISOR', 'MY STANDING, REQUIREMENT BY REQUIREMENT', 'COURSEWORK — §4.2', 'WHAT I NEED TO DO', 'WHAT THE DGS NEEDS TO DO', 'Nothing is pending with the Grad Admin.', 'Alpha version under testing.'].map((h) => text.indexOf(`\n${h}`));
    assert.ok(order.every((i) => i >= 0), `all present: ${order}`);
    assert.deepEqual([...order].sort((a, b) => a - b), order);
    assert.match(text, /\n\nDear Advisor,\n\nStudent: \[your name, netID and NDID\]\n\nHere is my current standing/, 'the student line (DGS 2026-09-28)');
    assert.match(text, /\nWHAT I NEED TO DO\n- Complete 46 more credits toward the total-credit requirement \(9 of them in progress\) \(§4\.2\)\.\n- Complete 12 more credits of regular courses \(3 of them in progress\) \(§4\.2\)\.\n- Send the DGS the review request for MATH 60610\.\n/);
    // Each list in its reader's words (DGS 2026-09-28): the advisor approves
    // a non-CSE course for the plan of study; the DGS approves it for the student.
    assert.match(text, /\nACTION REQUESTED — WHAT I NEED FROM YOU, MY ADVISOR\n1\. Approve MATH 60610 — a course from outside CSE, for my coursework \(§3\.2\/§4\.2\)\.\n\nMY STANDING/);
    assert.match(text, /\nWHAT THE DGS NEEDS TO DO\n- Approve MATH 60610 for me — a course from outside CSE \(§3\.2\/§4\.2\)\.\n/);
    assert.match(bareHtml(html), /<strong>Action requested — what I need from you, my advisor<\/strong><ol><li>Approve MATH 60610 — a course from outside CSE, for my coursework/);
    assert.match(bareHtml(html), /<p>What I need to do<\/p><ul><li>Complete 46 more credits/);
    assert.match(bareHtml(html), /<p>What the DGS needs to do<\/p><ul><li>Approve MATH 60610 for me/);
    // The same order in the HTML.
    const drawn = ['Action requested — what I need', 'My standing, requirement by requirement', '>Coursework', '>What I need to do', '>What the DGS needs to do', 'Nothing is pending with the Grad Admin.', 'Alpha version under testing.'].map((h) => html.indexOf(h));
    assert.ok(drawn.every((i) => i >= 0), `all drawn: ${drawn}`);
    assert.deepEqual([...drawn].sort((a, b) => a - b), drawn);
  });

  it('closes with the alpha/no-warranty notice and the handbook edition; no deadline footnote without deadlines', () => {
    assert.match(text, /\nThank you!\n\nAlpha version under testing\. Informational only, no warranty — not an official degree audit; every final decision rests with the DGS\. Checked against the CSE Graduate Studies Handbook \(https:\/\/[^)]+\), together with the Graduate School’s Academic Code, DGS Handbook and 4\+1 guidance\.\n$/);
    assert.doesNotMatch(text, /transcript-PDF|Not all cases are covered|Deadlines are counted from/);
  });
});

// The app was simplified (DGS 2026-10-03: a card shows "what are satisfied by
// what", the explanations behind "Relevant Policies"; 2026-12-19: the steps
// after the coursework are dates) and the summary with it (DGS 2026-12-23).
describe('advisor summary: each row says what the app’s card shows (DGS 2026-12-23)', () => {
  const runs = allScenarios().map((sc) => {
    const report = audit(sc.student, buildRules(sc.rules?.patch), sc.today);
    return { name: sc.name, report, text: advisorSummary(report, { todayIso: sc.today, entryTerm: 'Fall 2024', priorStudy: 'No prior graduate degree', gpa: sc.student.gpa }).text };
  });
  const shown = (report: AuditReport) => report.requirements.filter((r) => !r.informational && r.status !== 'not_applicable' && r.group !== 'Approvals');

  /** The folded sentences the engine marks as about this student (`summary`), as the email voices them. */
  const kept = (r: RequirementResult): string[] => (r.detailParts ?? []).flatMap((p) => (typeof p === 'object' && 'note' in p && p.summary !== undefined ? [whyFor({ ...r, detailParts: [p.summary === true ? p.note : p.summary] })] : [])).filter((t) => t !== '');
  const dropped = (r: RequirementResult): string[] => (r.detailParts ?? []).flatMap((p) => (typeof p === 'object' && 'note' in p && !p.pageOnly && p.summary === undefined ? [whyFor({ ...r, detailParts: [p] })] : [])).filter((t) => t !== '');

  it('the facts of the card, and of its folded sentences only those about this student — in every scenario', () => {
    let left = 0;
    let own = 0;
    for (const { name, report } of runs) {
      for (const r of shown(report)) {
        const why = summaryWhy(r);
        const facts = whyFor(r, false, true);
        const mine = kept(r);
        for (const t of mine) assert.ok(why.includes(t), `${name}: ${r.id}: “${t}”`);
        for (const t of dropped(r)) assert.ok(!why.includes(t) || facts.includes(t) || mine.some((m) => m.includes(t)), `${name}: ${r.id}: “${t}” is the page’s`);
        // Nothing else is added, and nothing is lost.
        assert.equal(why.length, [facts, ...mine].filter((t) => t !== '').join(' ').length, `${name}: ${r.id}: ${why}`);
        left += dropped(r).length;
        own += mine.length;
        // The qualifier card's account of itself is the page's: the row's title says it.
        assert.doesNotMatch(why, /Counts the course components|Dates to keep in mind|the review request asks|ask the DGS$/, `${name}: ${r.id}`);
      }
    }
    assert.ok(left > 1000 && own > 100, `${left} sentences stay on the page, ${own} are the student’s own`);
  });

  it('a row that waits for someone, or cannot be judged, says why — an email has no fold to open', () => {
    for (const { name, report } of runs) {
      for (const r of shown(report)) {
        const why = summaryWhy(r);
        if (r.status !== 'met' && r.deadline === undefined) assert.notEqual(why, '', `${name}: ${r.id} says nothing`);
        if (r.status === 'needs_dgs_review' || r.status === 'cannot_evaluate')
          assert.match(why, /waiting for the DGS|pending review|needs approval|depends? on|not approved|not entered|not answered|cannot|missing|forfeits|must be|the DGS confirms|requires|expects|waits? for|before the examination|on the other side/i, `${name}: ${r.id}: ${why}`);
      }
    }
  });

  it('what a folded sentence says about this student is kept, without the rule and the page’s step after it', () => {
    const row = (name: string, id: string) => summaryWhy(runs.find((x) => x.name === name)!.report.requirements.find((r) => r.id === id)!);
    // The advisor (DGS 2026-12-19: "TTT is important"): the answer No, no answer yet, and a co-advisor who needs a request.
    assert.equal(row('phd-advisor-not-ttt', 'shared.advisor'), 'Advisor: Prof. Example (since 2026-09-10). My advisor is not (or I am not sure they are) tenured or tenure-track CSE faculty — a dissertation director must be (§2.3; Academic Code §6.2.7).');
    assert.equal(row('phd-qualifier-components-overdue', 'shared.advisor'), 'Advisor: Prof. Example (since 2022-09-01). Not answered yet: whether my advisor is tenured or tenure-track CSE faculty (§2.3).');
    assert.equal(row('mscse-thesis-defense-below-gpa-floor', 'shared.advisor'), 'Advisor: Prof. Example (since 2024-10-01). Not answered yet: whether my thesis advisor is tenured or tenure-track CSE faculty (§2.3).');
    assert.match(row('mscse-thesis-coadvisor-not-ttt', 'shared.advisor'), / needs my research advisor’s written request to the (?:A)?DGS and the (?:A)?DGS’s approval \(§2\.3\)\.$/);
    assert.equal(row('mscse-4plus1-gr-row-admitted-after-bachelors', 'shared.advisor'), 'No advisor entered yet.');
    // Done late: when, and who confirms.
    assert.match(row('phd-qualifier-specialization-after-four-semesters', 'phd.qualifier.categories'), / Completed in Fall 2026, after the four semesters \(§4\.4\) — the DGS confirms the extension\.$/);
    // Every part done and still not met: what is missing — and only then.
    assert.equal(row('phd-4plus1-credit-is-not-nd-residency', 'phd.qualifier'), '2 of 2 parts done. Still needed: 3 more credits of regular courses taken at Notre Dame.');
    assert.doesNotMatch(row('gpa-floor', 'phd.qualifier'), /also requires|Still needed/);
    assert.match(row('phd-4plus1-credit-is-not-nd-residency', 'phd.credits.nd'), / Notre Dame coursework I took as an undergraduate counts toward the 60 and the 24, but not here \(§4\.2\)\.$/);
    // What broke the residence run.
    assert.match(row('phd-other-leave-ends-residency-run', 'phd.residency'), / I was on an approved leave for 1 semester: a leave ends the consecutive run, and the four consecutive full-time semesters restart after it \(§4\.3\)\.$/);
    // A deadline that passed only because the transfer's semester is blank.
    assert.match(row('phd-qualifier-clock-transfer-term-not-entered', 'phd.qualifier'), / because the semester I transferred into the Ph\.D\. is not entered\.$/);
    // Why a transfer course is held — each reason once, for all its courses.
    assert.match(row('phd-transfer-taken-after-admission', 'phd.transfer'), /Waiting for the DGS: CS 50300\. CS 50300: Taken after admission — the department and the Graduate School must have approved it in advance \(DGS Handbook §3\.14\)\./);
    assert.equal((row('phd-masters-and-phd-one-university', 'phd.transfer').match(/how their allowances combine/g) ?? []).length, 1);
    assert.match(row('phd-transfer-no-prior-program', 'phd.transfer'), /The 6 is the self-check’s working limit: no document states a transfer allowance for a student with no earlier graduate program, so the DGS decides each course\./);
    // Shared credits already spent, a retake under way, the rule a semester missed.
    assert.match(row('phd-4plus1-double-count-used', 'phd.cap.sharedbs'), /All 6 shared credits were used by the courses I said counted toward both my bachelor’s degree and my MSCSE/);
    assert.match(row('phd-specialization-retake-below-floor', 'phd.qualifier.categories'), / CSE 60111 \(B-\) is below the B floor — my retake in Fall 2026 is in progress \(§4\.4\.2\)\.$/);
    assert.match(row('mscse-semester-below-graduate-level', 'ms.residency'), /fewer than 3 credits at the 60000 level or higher\. The Graduate School expects every full-time graduate student .*\(Academic Code §4\.1\)\.$/);
  });

  it('two cumulative GPA figures on either side of the minimum: both are said, and the DGS is asked', () => {
    const base = phdStudent({ gpa: 3.1, gpaSource: { basis: 'transcript-graduate', programGpa: 2.85 } });
    const other = phdStudent({ gpa: 3.1, gpaSource: { basis: 'program-only', transcriptGpa: 2.9 } });
    for (const [student, figure] of [[base, '2.85'], [other, '2.90']] as const) {
      const r = audit(student, buildRules(), '2027-01-15');
      const { text } = advisorSummary(r, { todayIso: '2027-01-15', entryTerm: 'Fall 2026', priorStudy: 'No prior graduate degree', gpa: student.gpa });
      assert.match(text, new RegExp(`\\[CONDITIONALLY MET\\] Cumulative GPA[^\\n]*\\n      Why: Cumulative GPA 3\\.10 meets the 3\\.0 minimum\\.[^\\n]*${figure.replace('.', '\\.')}, on the other side of the minimum[^\\n]*\\(Academic Code §4\\.5\\)\\.\\n`));
      // The page's "confirm your standing with the DGS" is the student's, not the reader's.
      assert.match(text, /\n- Ask the DGS to confirm my standing — my two cumulative GPA figures fall on either side of the minimum \(§2\.2\)\.\n/);
      assert.equal((text.match(/confirm my standing/g) ?? []).length, 1);
      assert.match(text, /\nWHAT THE DGS NEEDS TO DO\n- Confirm whether my cumulative GPA meets the minimum \(§2\.2\)\.\n/);
    }
  });

  it('the steps the folded sentences named are in the to-do lists', () => {
    const todo = (name: string) => actionItems(runs.find((x) => x.name === name)!.report);
    // The advisor's own errand (§2.3).
    assert.ok(todo('mscse-thesis-coadvisor-not-ttt').advisor.some((t) => /^Send the A?DGS a written request to approve Dr\. Outside as my co-advisor \(§2\.3\)\.$/.test(t)), JSON.stringify(todo('mscse-thesis-coadvisor-not-ttt').advisor));
    // An overdue seminar: ask, and the DGS's own list has the question.
    assert.ok(todo('phd-along-the-way-waits-with-oce').student.includes('Take CSE 63801 and CSE 63802 — the research seminar; its deadline has passed, so ask the DGS about taking them now (§4.2).'), JSON.stringify(todo('phd-along-the-way-waits-with-oce').student));
    assert.ok(todo('phd-along-the-way-waits-with-oce').dgs.includes('Decide whether I may take CSE 63801 and CSE 63802 after the first year (§4.2).'), JSON.stringify(todo('phd-along-the-way-waits-with-oce').dgs));
    // A retake under way is passed, not arranged again.
    assert.deepEqual(todo('phd-specialization-retake-below-floor').student.filter((t) => /§4\.4\.2/.test(t)), ['Pass my Fall 2026 retake of CSE 60111 with a B or higher (§4.4.2).']);
  });

  it('a retake that would not complete the specialization courses is not all that is left', () => {
    const nd = (courseId: string, season: 'fall' | 'spring', year: number, grade: string) => ({ courseId, credits: 3, term: { season, year }, grade, origin: 'nd' }) as CourseEntry;
    const r = audit(phdStudent({ entryTerm: { season: 'fall', year: 2025 }, courses: [nd('CSE 60111', 'fall', 2025, 'B-'), nd('CSE 60111', 'fall', 2026, 'IP')] }), buildRules(), '2026-10-01');
    const about = actionItems(r).student.filter((t) => /§4\.4\.2/.test(t));
    assert.deepEqual(about, ['Pass my Fall 2026 retake of CSE 60111 with a B or higher (§4.4.2).', 'Complete three specialization courses from three distinct groups, each B or higher (§4.4.2).'], JSON.stringify(about));
  });

  it('whether the advisor is tenured or tenure-track, not answered: the row says so, and so does the to-do', () => {
    const r = audit(phdStudent({ milestones: { advisorIdentified: '2026-09-10', advisorName: 'Prof. Example' } }), buildRules(), '2026-10-01'); // no advisorTtt
    assert.equal(r.requirements.find((x) => x.id === 'shared.advisor')?.status, 'cannot_evaluate');
    assert.ok(actionItems(r).student.includes('Answer in the self-check whether my advisor is tenured or tenure-track CSE faculty (§2.3).'), JSON.stringify(actionItems(r).student));
  });

  it('a reason several transfer courses share is said once, of each of them', () => {
    const { text } = runs.find((x) => x.name === 'mscse-three-earlier-programs-wording')!;
    assert.match(text, /Each of CS 50100, EECS 584 and CS 380: From one of my earlier graduate programs — the A?DGS decides how their allowances combine\./);
    assert.equal((text.match(/From one of my earlier graduate programs/g) ?? []).length, 1);
  });

  it('the subject’s number is the one in the line of counts, in every scenario', () => {
    for (const { name, text } of runs) {
      const subject = /^Subject: .* — ([^\n]*)\n/.exec(text)![1]!;
      const counts = /\n(\d+ of \d+ requirements met[^\n]*)\n/.exec(text)?.[1] ?? '';
      const of = (re: RegExp, s: string): string => re.exec(s)?.[1] ?? '0';
      if (!/in progress|passed/.test(subject)) continue;
      assert.equal(of(/(\d+) requirements? in progress/, subject), of(/(\d+) in progress/, counts), `${name}: ${subject} | ${counts}`);
      assert.equal(of(/(\d+) deadlines? passed/, subject), of(/(\d+) overdue/, counts), `${name}: ${subject} | ${counts}`);
    }
  });

  it('nobody is told that nothing is pending with the DGS beside a to-do that asks the DGS', () => {
    for (const { name, report, text } of runs) {
      if (!/Nothing is pending with the DGS/.test(text)) continue;
      assert.deepEqual(actionItems(report).student.filter((t) => /\bask the DGS\b/i.test(t)), [], name);
    }
  });

  it('the steps after the coursework are named under "Dates to keep in mind" and nowhere else', () => {
    for (const { name, report, text } of runs) {
      if (report.program !== 'phd') continue;
      const outside = text.replace(/\nDATES TO KEEP IN MIND[\s\S]*?\n\n/, '\n').replace(/a dissertation director must be/g, '');
      assert.doesNotMatch(outside, /\bOCE\b|Oral Candidacy|doctoral candidacy|research component|dissertation|defen[sc]e/i, name);
    }
  });
});

describe('advisor summary: the 2026-09-28 format items', () => {
  it('three met core-knowledge rows collapse into one line with the areas and their courses', () => {
    const core = (area: string, id: string, course: string) => req(`phd.qualifier.core.${id}`, `Core knowledge: ${area}`, 'met', `Satisfied by ${course}.`, 'Qualifying examination — §4.4', '§4.4.1');
    const r = advisorSummary({ ...report, requirements: [...report.requirements, core('Operating Systems', 'os', 'CSE 60641'), core('Algorithms', 'algorithms', 'CSE 60111'), core('Computer Architecture', 'architecture', 'CSE 60321')] }, opts);
    assert.match(r.text, /\nQUALIFYING EXAMINATION — §4\.4\n  \[MET\] Core knowledge: all three areas \(§4\.4\.1\)\n      Why: Operating Systems: CSE 60641; Algorithms: CSE 60111; Computer Architecture: CSE 60321\.\n\n/);
    assert.equal((r.text.match(/Core knowledge/g) ?? []).length, 1, 'one line, not three');
    // One of them open: one row with its three areas beneath, as the app's
    // card has had them since 2026-10-27, under the word of the area furthest
    // behind (2026-12-23; three rows until then, each with the same deadline).
    const open = advisorSummary({ ...report, requirements: [...report.requirements, core('Operating Systems', 'os', 'CSE 60641'), core('Algorithms', 'algorithms', 'CSE 60111'), { ...core('Computer Architecture', 'architecture', ''), status: 'unmet', detail: 'Not yet.' }] }, opts);
    assert.match(open.text, /\n  \[NOT MET\] Core knowledge \(§4\.4\.1\)\n      \[MET\] Operating Systems: Satisfied by CSE 60641\.\n      \[MET\] Algorithms: Satisfied by CSE 60111\.\n      \[NOT MET\] Computer Architecture: Not yet\.\n/);
    assert.equal((open.text.match(/Core knowledge/g) ?? []).length, 1);
    assert.match(htmlWords(open.html), /Core knowledge \(§4\.4\.1\) Not met Operating Systems Satisfied by CSE 60641\. Met Algorithms Satisfied by CSE 60111\. Met Computer Architecture Not yet\. Not met/);
    // The deadline the open areas share is said once.
    const due = { date: '2028-05-31', approx: true, state: 'upcoming' as const, label: 'Due by the end of Spring 2028 (approximate)' };
    const waiting = (id: string, area: string) => ({ ...core(area, id, ''), status: 'unmet' as const, detail: `No ${area} course yet.`, deadline: due });
    const dated = advisorSummary({ ...report, requirements: [core('Operating Systems', 'os', 'CSE 60641'), waiting('algorithms', 'Algorithms'), waiting('architecture', 'Computer Architecture')] }, opts);
    assert.match(dated.text, /\n  \[NOT MET\] Core knowledge \(§4\.4\.1\)\n      Deadline: Due by the end of Spring 2028\n      \[MET\] Operating Systems: /);
    assert.equal((dated.text.match(/Deadline: Due by/g) ?? []).length, 1);
    assert.equal((dated.html.match(/Deadline:<\/strong> Due by/g) ?? []).length, 1);
    // Areas with different deadlines (none today) keep a row each.
    const apart = advisorSummary({ ...report, requirements: [core('Operating Systems', 'os', 'CSE 60641'), waiting('algorithms', 'Algorithms'), { ...waiting('architecture', 'Computer Architecture'), deadline: { ...due, date: '2028-12-31' } }] }, opts);
    assert.equal((apart.text.match(/\] Core knowledge: /g) ?? []).length, 3);
  });

  it('an allowance is a meter, as on the page (DGS 2026-09-28): "3 of 9 used" in grey, its first sentence not repeated', () => {
    const cap = { ...req('phd.cap.nonCse', 'At most 9 credits at 6xxxx from outside CSE', 'needs_dgs_review', '3 of the 9 non-CSE allowance credits used. Needs approval: MATH 60610.', 'Allowances — §4.2', '§4.2'), allowance: true as const, progress: { have: 3, need: 9, unit: 'credits' } };
    const r = advisorSummary({ ...report, requirements: [...report.requirements.filter((x) => x.id !== 'phd.cap.nonCse'), cap] }, opts);
    assert.match(r.text, /\n  \[3 OF 9 USED\] At most 9 credits at 6xxxx from outside CSE \(§4\.2\)\n      Why: Needs approval: MATH 60610\.\n/);
    assert.ok(r.html.includes(htmlRequirementBlock({ word: '3 of 9 used', color: 'grey', meter: true, title: 'At most 9 credits at 6xxxx from outside CSE', section: '§4.2', lines: ['Needs approval: MATH 60610.'] })), r.html);
    const unused = advisorSummary({ ...report, requirements: [{ ...cap, status: 'not_applicable' as const, statusLabel: 'Not used yet', progress: undefined, detail: '' }] }, opts);
    assert.doesNotMatch(unused.text, /At most 9 credits/, '"does not apply" rows stay out, meter or not');
  });

  it('the Notre Dame programs in the subject and the standing (DGS 2026-09-28)', () => {
    const r = advisorSummary(report, { ...opts, history: { compact: 'Ph.D., entered Fall 2026; MSCSE at Notre Dame, Fall 2024–Spring 2026', earlier: 'Earlier Notre Dame programs: MSCSE at Notre Dame, Fall 2024–Spring 2026.' } });
    assert.equal(r.subject, 'Degree self-check — Ph.D., entered Fall 2026; MSCSE at Notre Dame, Fall 2024–Spring 2026 — 2 requirements in progress');
    assert.match(r.text, /cumulative GPA 3\.50\.\nEarlier Notre Dame programs: MSCSE at Notre Dame, Fall 2024–Spring 2026\.\n1 of 4 requirements met/);
  });

  it('approvalItems: the page’s reasons, re-voiced for each reader (the 2026-09-28 bug: "send the review request" reached the advisor and the DGS)', () => {
    const unlisted = approvalItems('MATH 60610', 'not in the course rules yet — send the review request so the DGS can enter it; a course from outside CSE also needs your advisor’s approval (§4.2)', 'phd');
    assert.deepEqual(unlisted, { advisor: 'Approve MATH 60610 — a course from outside CSE, for my coursework (§4.2).', dgs: 'Enter MATH 60610 in the course rules — it is not listed yet; a course from outside CSE also needs my advisor’s approval (§4.2).' });
    assert.deepEqual(approvalItems('STAT 51200', 'listed as case by case — needs the DGS’s approval for you (§5.2)', 'phd'), { dgs: 'Decide on STAT 51200 for me — the course rules say case by case (§5.2).' });
    assert.deepEqual(approvalItems('CSE 40567', 'needs advisor + DGS approval per the course rules', 'phd'), { advisor: 'Approve CSE 40567 — a course below the 60000 level, for my coursework (§4.2).', dgs: 'Approve CSE 40567 for me — a course below the 60000 level (§4.2).' });
    assert.deepEqual(approvalItems('CS 50300', 'transfer credit needs a DGS recommendation (§5.2)', 'phd'), { dgs: 'Recommend the transfer credit for CS 50300 (§5.2).' });
    for (const item of Object.values({ ...unlisted, ...approvalItems('CSE 40567', 'needs advisor + DGS approval per the course rules', 'mscse') })) assert.doesNotMatch(item, /send the review request|your advisor/);
  });
});

describe('advisor summary: deadlines on the rows that have them', () => {
  const withDeadlines: AuditReport = {
    ...report,
    requirements: [
      ...report.requirements,
      // Rows the page checks against a deadline (since 2026-12-19 the research
      // component, the Oral Candidacy Exam and the time limit are date lines,
      // with no deadline state — see "the dates the page does not check" below).
      {
        ...req('phd.seminar', '2 credits of Research Seminar in year one', 'unmet', 'CSE 63801: not yet. CSE 63802: not yet. Overdue — talk to your advisor and the DGS.'),
        deadline: { date: '2028-02-15', approx: true, state: 'overdue', label: 'Overdue' },
      },
      {
        ...req('phd.qualifier', 'Qualifying examination — course components', 'in_progress', '', 'Qualifying examination — §4.4', '§4.4'),
        deadline: { date: '2030-05-31', approx: true, state: 'upcoming', label: 'Due by the end of Spring 2030 (2030-05-31) (approximate)' },
      },
      {
        ...req('done', 'Something already done', 'met', 'Done.', 'Qualifying examination — §4.4', '§4.4'),
        deadline: { date: '2027-01-01', approx: true, state: 'done', label: 'Complete' },
      },
    ],
    summary: { met: 2, conditional: 0, scored: 6 },
  };
  const { text, html } = advisorSummary(withDeadlines, opts);

  it('subject line adds the passed deadline; the deadline is a line of its own under the row, "!!" when passed (the Grad Admin request’s style, 2026-09-28); semesters, never dates', () => {
    assert.match(text, /^Subject: Degree self-check — Ph\.D\., entered Fall 2026 — 2 requirements in progress, 1 not met, 1 deadline passed\n/, 'the passed deadline is counted once (2026-12-23), and what is under way apart from what is not (DGS 2026-12-24)');
    assert.match(text, /\n  \[OVERDUE\] 2 credits of Research Seminar in year one \(§4\.2\)\n      !! DEADLINE PASSED: was due during Spring 2028\n/);
    // The next open deadline is named up top (DGS 2026-09-28) — the passed one is not "next".
    assert.match(text, /\nNext deadline: Qualifying examination — course components \(§4\.4\) — Due by the end of Spring 2030\.\n\nACTION REQUESTED/);
    assert.match(text, /\nQUALIFYING EXAMINATION — §4\.4\n  \[NOT MET\] Qualifying examination — course components \(§4\.4\)\n      Deadline: Due by the end of Spring 2030\n  \[MET\] Something already done \(§4\.4\)\n      Why: Done\.\n/, 'a far deadline is stated without the alert');
    for (const dueLine of text.split('\n').filter((l: string) => /\bdue\b/i.test(l))) {
      assert.doesNotMatch(dueLine, /\d{4}-\d{2}-\d{2}/, `no ISO date in a deadline line: ${dueLine}`);
    }
    assert.doesNotMatch(text, /\(approximate\)/, 'said once in the footnote');
    assert.match(text, /^Deadlines are counted from Fall 2026 and given by semester; they are approximate — the Graduate School calendar sets the exact dates\.$/m);
    // The same line in the HTML: a red box for a passed deadline (pinned on
    // the qualifier request until 2026-12-19, whose rows are all Met now).
    assert.match(html, /<span style="[^"]*background:#fbe9e7[^"]*"><strong>Deadline passed:<\/strong> was due during Spring 2028<\/span>/);
  });

  it('a transfer from the unfinished MSCSE: the footer names the term the qualifying exam counts from (policy review round 3, P3-text-ui-8)', () => {
    const t = advisorSummary(withDeadlines, { ...opts, entryTerm: 'Fall 2023', qualifierFrom: 'Fall 2025' }).text;
    assert.match(t, /^Deadlines are counted from Fall 2023 — the qualifying exam’s and the first-year seminars’ from Fall 2025, when I transferred into the Ph\.D\. — and given by semester; they are approximate — the Graduate School calendar sets the exact dates\.$/m);
  });

  it('HTML: the deadline inside the row’s block — red when passed, grey when far off', () => {
    assert.ok(html.includes(htmlRequirementBlock({ word: 'Overdue', color: 'red', title: '2 credits of Research Seminar in year one', section: '§4.2', lines: ['CSE 63801: not yet. CSE 63802: not yet.'], deadline: { text: 'was due during Spring 2028', alert: 'passed' } })), html);
    assert.ok(html.includes(htmlRequirementBlock({ word: 'Not met', color: 'notmet', title: 'Qualifying examination — course components', section: '§4.4', deadline: { text: 'Due by the end of Spring 2030', alert: undefined } })), html);
    assert.match(html, /<span style="[^"]*background:#f3f5f8;color:#222a35"><strong>Deadline:<\/strong> Due by the end of Spring 2030<\/span>/);
  });

  it('a deadline in the next semester: the "!!" line, the orange box, and a count in the headline (DGS 2026-09-28)', () => {
    const soon: AuditReport = {
      ...report,
      summary: { ...report.summary, scored: report.summary.scored + 1 },
      requirements: [
        ...report.requirements,
        {
          ...req('phd.qualifier', 'Qualifying examination — course components', 'in_progress', '1 of 2 parts done.', 'Qualifying examination — §4.4', '§4.4'),
          deadline: { date: '2027-05-31', approx: true, state: 'due_soon', horizon: 'next', label: 'Due by the end of Spring 2027 (approximate)' },
        },
      ],
    };
    const r = advisorSummary(soon, opts);
    assert.match(r.text, /\n1 of 5 requirements met · 1 conditionally met · 2 in progress · 1 not met · 1 deadline in this semester or the next\.\n/);
    assert.match(r.text, /\n  \[NOT MET\] Qualifying examination — course components \(§4\.4\)\n      !! DEADLINE NEXT SEMESTER: Due by the end of Spring 2027\n      Why: 1 of 2 parts done\.\n/);
    assert.ok(r.html.includes(htmlRequirementBlock({ word: 'Not met', color: 'notmet', title: 'Qualifying examination — course components', section: '§4.4', lines: ['1 of 2 parts done.'], deadline: { text: 'Due by the end of Spring 2027', alert: 'next' } })), r.html);
    assert.match(r.html, /<span style="[^"]*background:#ffe3c9;color:#8a3a00"><strong>Deadline next semester:<\/strong> Due by the end of Spring 2027<\/span>/);
    assert.match(htmlWords(r.html), /Qualifying examination — course components \(§4\.4\) Not met Deadline next semester: Due by the end of Spring 2027 1 of 2 parts done\./, 'the deadline right under the title, the why after it, all inside the block');
    assert.match(r.text, /\nNext deadline: Qualifying examination — course components \(§4\.4\) — Due by the end of Spring 2027 \(next semester\)\.\n/);
    assert.doesNotMatch(r.text, /\(approximate\)/, 'said once in the footnote');
  });

  it('to-dos: the seminar and the qualifier’s course components, each with its deadline', () => {
    const todo = actionItems(withDeadlines);
    assert.ok(todo.student.includes('Take CSE 63801 and CSE 63802 — the research seminar; its deadline has passed, so ask the DGS about taking them now (§4.2).'), JSON.stringify(todo.student));
    assert.ok(todo.student.includes('Complete the qualifier’s course components (core knowledge and specialization) by the end of Spring 2030 (§4.4).'), JSON.stringify(todo.student));
  });
});

// The dates the page shows and does not check (DGS 2026-12-19: "Things after
// OCE, e.g., dissertation, and all other requirements can remain on the app to
// show the deadline, but no active checking/monitoring are needed."): one
// block after the standing list — the title, its section and the line's own
// words in the student's voice — and no status word, no deadline alert, no
// "next deadline" and no to-do for any of them.
describe('advisor summary: the dates the page does not check', () => {
  const sOpts = { todayIso: '2026-10-04', entryTerm: 'Fall 2026', priorStudy: 'No prior graduate degree' };
  const phd = audit(phdStudent(), buildRules(), '2026-10-04');
  const { text, html } = advisorSummary(phd, sOpts);
  const block = text.slice(text.indexOf('\nDATES TO KEEP IN MIND'), text.indexOf('\nWHAT I NEED TO DO'));

  it('Ph.D.: four lines, each with its title, its section and when it is due — in the first person, “approximate” left to the footnote', () => {
    assert.equal(
      block,
      [
        '',
        'DATES TO KEEP IN MIND (NOT CHECKED BY THE DEGREE SELF-CHECK)',
        '  Research component of the qualifier (§4.4.3)',
        '      Due by mid-Spring 2028 — 18 months after I entered the program',
        '  Oral Candidacy Exam (OCE) (§4.5)',
        '      Due by the end of Spring 2030 — my semester 8',
        '      The OCE can be scheduled in the semester my coursework is complete or in its last semester — still needed: 24 more regular-course credits, an Operating Systems core-knowledge course, an Algorithms core-knowledge course, a Computer Architecture core-knowledge course and the specialization courses',
        '  Admission to doctoral candidacy (Academic Code §6.2.9)',
        '      Due by the end of Spring 2030 — my semester 8',
        '  Dissertation defended and submitted — all Ph.D. requirements complete (§4.3)',
        '      Due before Fall 2034 — the 8-year limit',
        '',
      ].join('\n'),
    );
    assert.doesNotMatch(text, /\(approximate\)/, 'said once in the footnote');
    assert.match(text, /^Deadlines are counted from Fall 2026 and given by semester; they are approximate — the Graduate School calendar sets the exact dates\.$/m);
  });

  it('the block comes after the standing list and before the to-dos, in the HTML too', () => {
    const order = ['\nMY STANDING, REQUIREMENT BY REQUIREMENT', '\nDATES TO KEEP IN MIND (NOT CHECKED BY THE DEGREE SELF-CHECK)', '\nWHAT I NEED TO DO'].map((h) => text.indexOf(h));
    assert.ok(order.every((i) => i >= 0), `all present: ${order}`);
    assert.deepEqual([...order].sort((a, b) => a - b), order);
    assert.ok(html.indexOf('Dates to keep in mind (not checked by the degree self-check)') > html.indexOf('My standing, requirement by requirement'));
    assert.ok(html.indexOf('Dates to keep in mind (not checked by the degree self-check)') < html.indexOf('What I need to do'));
  });

  it('no status word, no alert, never “next deadline”, never counted — before the date and long after it', () => {
    for (const today of ['2026-10-04', '2029-03-01', '2040-01-15']) {
      const report = audit(phdStudent(), buildRules(), today);
      const t = advisorSummary(report, { ...sOpts, todayIso: today }).text;
      const b = t.slice(t.indexOf('\nDATES TO KEEP IN MIND'), t.indexOf('\nWHAT I NEED TO DO'));
      assert.doesNotMatch(b, /\[[A-Z ]+\]|!! |DEADLINE|Overdue|Why:/, today);
      const next = /^Next deadline: (.*)$/m.exec(t)?.[1] ?? '';
      assert.doesNotMatch(next, /Research component|Oral Candidacy Exam|Admission to doctoral candidacy|Dissertation/, today);
      const counted = Number(/(\d+) of (\d+) requirements met/.exec(t)![2]);
      assert.equal(counted, report.summary.scored, today);
    }
    const past = advisorSummary(audit(phdStudent(), buildRules(), '2040-01-15'), { ...sOpts, todayIso: '2040-01-15' }).text;
    assert.match(past, /\n  Dissertation defended and submitted — all Ph\.D\. requirements complete \(§4\.3\)\n      Was due before Fall 2034 — the 8-year limit\n/);
  });

  it('no to-do for any of them: not for the student, the advisor, the DGS or the Grad Admin', () => {
    for (const today of ['2026-10-04', '2029-03-01', '2040-01-15']) {
      const todo = actionItems(audit(phdStudent(), buildRules(), today));
      for (const item of [...todo.student, ...todo.advisor, ...todo.dgs, ...todo.gradAdmin])
        assert.doesNotMatch(item, /research component|Research-Qualifier|Oral Candidacy Exam|\bOCE\b|candidacy|dissertation|Defend|time limit|Complete all requirements|RCR/i, `${today}: ${item}`);
    }
  });

  it('the exam’s date, once entered, is said as the student entered it', () => {
    const s = phdStudent({ milestones: { advisorName: 'Prof. X', advisorTtt: 'yes', candidacyPassed: '2029-04-01' } });
    const t = advisorSummary(audit(s, buildRules(), '2029-05-01'), { ...sOpts, todayIso: '2029-05-01' }).text;
    assert.match(t, /\n  Oral Candidacy Exam \(OCE\) \(§4\.5\)\n      Due by the end of Spring 2030 — my semester 8\n      Passed on 2029-04-01, as I entered it\n/);
  });

  it('MSCSE: one line, named for the route', () => {
    const ms: Student = { schemaVersion: 1, program: 'mscse', msOption: 'thesis', entryTerm: { season: 'fall', year: 2026 }, priorMs: 'none', courses: [], milestones: {}, attestations: {} };
    const t = advisorSummary(audit(ms, buildRules(), '2026-10-04'), sOpts).text;
    assert.match(t, /\nDATES TO KEEP IN MIND \(NOT CHECKED BY THE DEGREE SELF-CHECK\)\n  Thesis defended and submitted — all MSCSE requirements complete \(§3\.3\)\n      Due before Fall 2031 — the 5-year limit\n\nWHAT I NEED TO DO\n/);
    for (const item of Object.values(actionItems(audit(ms, buildRules(), '2026-10-04'))).flat()) assert.doesNotMatch(item, /thesis topic|Defend the thesis|project report|readers|time limit/i, item);
  });

  it('a number missing from the rules sheet: the line says so, and the DGS’s list holds the fix', () => {
    const report = audit(phdStudent(), buildRules({ parameters: { phd_time_limit_years: null } }), '2026-10-04');
    const t = advisorSummary(report, sOpts).text;
    assert.match(t, /\n  Dissertation defended and submitted — all Ph\.D\. requirements complete \(§4\.3\)\n      This date cannot be shown — the rules sheet is missing 'phd_time_limit_years'\. Ask the DGS to add it to the Parameters tab\n/);
    assert.deepEqual(actionItems(report).dgs, ["Add the missing parameter 'phd_time_limit_years' to the rules sheet — without it a date under “Dates to keep in mind” cannot be shown."]);
    assert.doesNotMatch(t, /Nothing is pending with the DGS/);
  });
});

describe('actionItems: the rest of the rules', () => {
  it('basic rows, residency, seminar, categories below the floor, missing parameters, plan of study', () => {
    const r: AuditReport = {
      program: 'phd',
      requirements: [
        req('shared.gpa', 'Cumulative GPA of at least 3.0', 'cannot_evaluate', 'Enter your cumulative GPA from your transcript (transferred grades are not part of it, §5.2).', 'Basic requirements — §2.2–2.3', '§2.2'),
        req('shared.advisor', 'Under continuous advisor supervision', 'unmet', 'No advisor entered — was expected by your first semester. Talk to the DGS.', 'Basic requirements — §2.2–2.3', '§2.3'),
        req('phd.seminar', '2 credits of Research Seminar in year one', 'in_progress', 'CSE 63801: done. CSE 63802: not yet.'),
        req('phd.residency', 'Four consecutive full-time semesters of residence', 'in_progress', 'Longest consecutive full-time run so far: 1 of 4 semesters.', 'Residence and time — §4.3', '§4.3'),
        req('phd.credits.total', '60 total credits of courses and research', 'cannot_evaluate', "Cannot evaluate — the rules sheet is missing 'phd_total_credits_min'. Ask the DGS to add it to the Parameters tab", 'Coursework — §4.2', '§4.2'),
        {
          ...req('phd.qualifier.categories', 'Three specialization courses from three distinct groups, each B or higher', 'in_progress', '', 'Qualifying examination — §4.4', '§4.4.2'),
          detailParts: ['2 of 3 groups covered (3 courses passed)', 'In progress: CSE 60321 — completes this with a B or higher', 'CSE 60111 (B-) is below the B floor — retake it or take another course (§4.4.2)'],
        },
        req('phd.qualifier.core.os', 'Core knowledge: Operating Systems', 'needs_dgs_review', 'CS 50300 (Purdue) — not yet reviewed by the DGS.', 'Qualifying examination — §4.4', '§4.4.1'),
        req('phd.qualifier.core.algorithms', 'Core knowledge: Algorithms', 'unmet', 'No course yet.', 'Qualifying examination — §4.4', '§4.4.1'),
        {
          ...req('shared.approvals', 'Approval of your courses', 'needs_dgs_review', '', 'Approvals', '§3.2/§4.2/§5.2'),
          informational: true,
          detailParts: [
            { lead: 'The DGS has still to decide these — send the review request', items: ['CS 51000 (transfer — not yet reviewed by the DGS; needs DGS + Graduate School approval (§5.2))', 'CSE 60999 (not in the course rules — counted provisionally; needs DGS review)'] },
            'Confirm your advisor approved your coursework (§3.2/§4.2) and tick the box below the milestones',
            'Once approved, tick the box under “Approvals you already have”',
          ],
        },
      ],
      courseLines: [],
      summary: { met: 1, conditional: 0, scored: 10 },
      warnings: [], tracks: [],
    };
    const todo = actionItems(r);
    assert.deepEqual(todo.student, [
      'Report my cumulative GPA (§2.2).',
      // The Ph.D.'s §2.3 wording, not the M.S.'s (policy review round 3, P3-cse-1-2-3).
      'Identify my faculty advisor — the Ph.D. requires continuous advisor supervision (§2.3).',
      'Take CSE 63802 — the research seminar (§4.2).',
      'Register full-time for 3 more consecutive semesters (§4.3).',
      'Pass a course that covers Algorithms — core knowledge (§4.4.1).',
      'Retake or replace CSE 60111 (B-) — a specialization course below the grade floor (§4.4.2).',
      'Send the DGS the review request for CS 51000, CSE 60999.',
    ]);
    assert.deepEqual(todo.advisor, ['Approve my coursework (§4.2).']); // the degree's own section only (2026-09-11)
    assert.deepEqual(todo.dgs, [
      'Confirm the Operating Systems core-knowledge course named in the review request (§4.4.1).',
      // In the DGS's own words (2026-09-28): a §5.2 recommendation, a row to enter.
      'Recommend the transfer credit for CS 51000 (§5.2).',
      'Enter CSE 60999 in the course rules — it is not listed yet (§4.2).',
      "Add the missing parameter 'phd_total_credits_min' to the rules sheet so 60 total credits of courses and research can be checked.",
    ]);
    assert.deepEqual(todo.gradAdmin, []);
    // The MSCSE keeps §2.3's M.S. wording.
    assert.ok(actionItems({ ...r, program: 'mscse' }).student.includes('Identify a thesis or project advisor (§2.3).'));
    // No item for the dissertation, the defense or the time limit (DGS 2026-12-19).
    assert.ok(!todo.student.some((s) => /dissertation|Defend|time limit/i.test(s)));
    // Empty lists say so in the email. Every requirement met, the student's
    // list holds the semester of graduation's step, as Next steps do (red-team
    // RT-312); with nothing due it says "Nothing at the moment".
    const { text } = advisorSummary({ program: 'mscse', requirements: [req('shared.gpa', 'Cumulative GPA of at least 3.0', 'met', 'ok', 'Basic requirements — §2.2–2.3', '§2.2')], courseLines: [], summary: { met: 1, conditional: 0, scored: 1 }, warnings: [], tracks: [] }, opts);
    assert.match(text, /\nACTION REQUESTED — WHAT I NEED FROM YOU, MY ADVISOR\nNothing at the moment\.\n\nMY STANDING[\s\S]*\nWHAT I NEED TO DO\n- Register for at least one credit hour \(a zero-credit course in a summer session\) and complete ND Roll Call in the semester I graduate \(Academic Code §3\.7; DGS Handbook §3\.23\.1\)\.\n\nNothing is pending with the ADGS or the Grad Admin\.\n\nThank you!\n/);
    const notAllMet = advisorSummary({ program: 'mscse', requirements: [req('shared.gpa', 'Cumulative GPA of at least 3.0', 'met', 'ok', 'Basic requirements — §2.2–2.3', '§2.2')], courseLines: [], summary: { met: 1, conditional: 0, scored: 2 }, warnings: [], tracks: [] }, opts).text;
    assert.match(notAllMet, /\nWHAT I NEED TO DO\n- Nothing at the moment\.\n/);
    assert.match(text, /^Subject: Degree self-check — M\.S\. in CSE, entered Fall 2026 — all checked requirements met\n/);
  });

  it('M.S. rows: the credits and one full-time semester; nothing for the thesis or the project (DGS 2026-12-19)', () => {
    const r: AuditReport = {
      program: 'mscse',
      requirements: [
        req('ms.credits.regular', '24 credit hours of regular courses', 'in_progress', '18 of 24 credits complete.', 'Coursework — §3.2', '§3.2'),
        req('ms.residency', 'One full-time semester of residence', 'unmet', 'No full-time term yet — a term counts once its entered credits reach 9 (§2.1.2), or mark a research-heavy term as full-time.', 'Residence and time — §3.3', '§3.3'),
        // The time limit as the engine builds it: a date line, named for the route.
        {
          ...req('ms.timeLimit', 'Thesis defended and submitted, or project report accepted — all MSCSE requirements complete', 'not_applicable', '', 'Dates to keep in mind — not checked on this page', '§3.3'),
          deadlineOnly: true as const,
          dueLine: { date: '2031-08-15', approx: true, passed: false, label: 'Due before Fall 2031 — the 5-year limit (approximate)' },
        },
      ],
      courseLines: [],
      summary: { met: 0, conditional: 0, scored: 2 },
      warnings: [], tracks: [],
    };
    const todo = actionItems(r);
    assert.deepEqual(todo.student, ['Complete 6 more credits of regular courses (§3.2).', 'Register full-time for one semester (or one summer session) (§3.3).']);
    assert.deepEqual(todo.advisor, []);
    assert.deepEqual(todo.dgs, []);
    assert.deepEqual(todo.gradAdmin, []);
    // The same line past its date: still nothing to do, for anyone.
    const past = actionItems({ ...r, requirements: r.requirements.map((x) => (x.id === 'ms.timeLimit' ? { ...x, dueLine: { date: '2031-08-15', approx: true, passed: true, label: 'Was due before Fall 2031 — the 5-year limit (approximate)' } } : x)) });
    assert.deepEqual(past, todo);
  });
});

// The engine's details address the student at the page; the email re-voices
// them (statements about the page dropped, "Overdue —" left to the deadline
// phrase, you/your → I/my) and keeps what is left as short sentences.
describe('whyFor re-voices the engine detail for the advisor', () => {
  it('drops page instructions and "Talk to the DGS", keeps the facts as sentences', () => {
    const r: RequirementResult = {
      ...req('shared.approvals', 'Approval of your courses', 'needs_dgs_review'),
      detailParts: [
        { lead: 'Your advisor and the DGS must both approve these — send the review request', items: ['MATH 60610 (non-CSE course — needs advisor + DGS approval (§3.2/§4.2))'] },
        'Confirm your advisor approved your coursework (§3.2/§4.2) and tick the box below the milestones',
        'Once approved, tick the box under “Approvals you already have”',
      ],
    };
    assert.equal(
      whyFor(r),
      // The page's step to send the review request is cut (red-team RT-187/188).
      'My advisor and the DGS must both approve these: MATH 60610 (non-CSE course — needs advisor + DGS approval (§3.2/§4.2)). Advisor approval of my coursework (§3.2/§4.2) is not yet recorded.',
    );
    assert.equal(whyFor(req('x', 'x', 'in_progress', 'No advisor entered — was expected by your first semester. Talk to the DGS.')), 'No advisor entered — was expected by my first semester.');
    assert.equal(whyFor(req('x', 'x', 'cannot_evaluate', "Cannot evaluate — the rules sheet is missing 'ms_regular_credits_min'. Ask the DGS to add it to the Parameters tab")), "Cannot evaluate — the rules sheet is missing 'ms_regular_credits_min'.");
  });

  it('"Overdue —" statements go only when the row has a passed deadline; you/your become I/my', () => {
    const overdue: RequirementResult = { ...req('x', 'x', 'unmet', 'Overdue — the 8-year limit passed at the start of Fall 2034 (approximate). Talk to the DGS.'), deadline: { date: '2034-08-15', approx: true, state: 'overdue', label: 'Overdue' } };
    assert.equal(whyFor(overdue), '');
    assert.equal(whyFor(req('x', 'x', 'unmet', 'Overdue — the 8-year limit passed at the start of Fall 2034 (approximate). Talk to the DGS.')), 'Overdue — the 8-year limit passed at the start of Fall 2034 (approximate).');
    const spec: RequirementResult = {
      ...req('x', 'x', 'in_progress'),
      detailParts: ['2 of 3 groups covered (3 courses passed)', 'In progress: CSE 60321 — completes this with a B or higher', 'CSE 60111 (B-) is below the B floor — retake it or take another course (§4.4.2)'],
    };
    const why = whyFor(spec);
    assert.ok(why.includes('2 of 3 groups covered (3 courses passed). In progress: CSE 60321 — completes this with a B or higher.'), why);
    assert.ok(why.includes('Below the B floor (§4.4.2): CSE 60111 (B-).'), why);
    assert.equal(whyFor(spec, true), '2 of 3 groups covered (3 courses passed).');
    assert.equal(whyFor(req('x', 'x', 'unmet', 'Cumulative GPA 2.80 is below the 3.0 minimum — you cannot receive a degree or defend until it recovers (§2.2).')), 'Cumulative GPA 2.80 is below the 3.0 minimum — I cannot receive a degree or defend until it recovers (§2.2).');
    assert.equal(whyFor(req('x', 'x', 'in_progress', '§4.2 expects these during the first year — you are in semester 2.')), '§4.2 expects these during the first year — I am in semester 2.');
  });

  it('splits prose at sentence ends but not inside M.S. / Ph.D. / e.g.', () => {
    assert.equal(whyFor(req('x', 'x', 'in_progress', 'Courses from a prior M.S. may transfer (§5.2). The Ph.D. cap is 24 credits, e.g. eight courses.')), 'Courses from a prior M.S. may transfer (§5.2). The Ph.D. cap is 24 credits, e.g. eight courses.');
    assert.equal(whyFor(req('x', 'x', 'in_progress', 'Courses from a prior M.S. may transfer (§5.2). The Ph.D. cap is 24 credits, e.g. eight courses.'), true), 'Courses from a prior M.S. may transfer (§5.2).');
  });
});

// Two people, two jobs (DGS 2026-09-06 evening): the DGS list holds eligibility
// decisions only; processing goes to a fourth list for the Grad Admin.
describe('to-dos: the Grad Admin list (2026-09-06 evening)', () => {
  const req = (id: string, title: string, status: RequirementResult['status'], detail: string, group: string, section: string): RequirementResult => ({
    id,
    title,
    status,
    detail,
    group,
    citation: { section, quote: '' },
  });
  it('a pre-approved transfer is the Grad Admin’s to process, not the DGS’s to decide; the MSCSE and the qualifier’s completed course components are the Grad Admin’s too', () => {
    const r: AuditReport = {
      program: 'phd',
      requirements: [
        { ...req('phd.qualifier', 'Qualifying examination — course components', 'met', '2 of 2 parts done. Remember to ask the Grad Admin to record the completed course components (§4.4)', 'Qualifying examination — §4.4', '§4.4'), qualifierCourseComponentsDone: true },
        { ...req('phd.msAlongTheWay', 'MSCSE awarded along the way', 'met', 'OCE passed 2029-04-01, as you entered it, with 24 regular course credits and 6 research credits completed at Notre Dame.', 'MSCSE along the way — §4.5', '§4.5'), informational: true },
        {
          ...req('shared.approvals', 'Approval of your courses', 'needs_dgs_review', '', 'Approvals', '§3.2/§4.2/§5.2'),
          detailParts: [
            {
              lead: 'Courses pending approval',
              items: [
                'CS 77777 (transfer — not yet reviewed by the DGS; needs DGS + Graduate School approval (§5.2))',
              ],
            },
          ],
        },
      ],
      courseLines: [],
      summary: { met: 2, conditional: 0, scored: 3 },
      warnings: [], tracks: [],
    };
    // The transfer the credit transfer request carries (P3-emails-1,
    // 2026-10-06): passed in, as the page passes advisorTransferList(requestItems(...)).
    // Each errand is its own request since 2026-12-19, and the to-dos name it.
    const todo = actionItems(r, { courses: ['CS 50300'], recorded: false, firstSemesterDone: true });
    assert.deepEqual(todo.gradAdmin, [
      'Process the MSCSE awarded along the way (§3.1, §4.5).',
      'Record the qualifier’s completed course components once my request arrives (§4.4).',
      'Submit the Transfer of Credits request to the Graduate School for CS 50300 — recommended by the DGS (§5.2).',
    ]);
    assert.deepEqual(todo.dgs, ['Recommend the transfer credit for CS 77777 (§5.2).']);
    assert.ok(todo.student.includes('Send the Grad Admin the MSCSE along the way request (§3.1, §4.5).'), JSON.stringify(todo.student));
    assert.ok(todo.student.includes('Ask the Grad Admin to record my qualifier’s completed course components (§4.4).'), JSON.stringify(todo.student));
    assert.ok(todo.student.includes('Send the Grad Admin the credit transfer request for CS 50300 (§5.2) — before the semester my degree is conferred.'), JSON.stringify(todo.student));
    // The doctoral candidacy application is not sent through the app (DGS 2026-12-19).
    assert.ok(![...todo.student, ...todo.gradAdmin].some((t) => /Doctoral Candidacy/i.test(t)));
    assert.ok(todo.student.includes('Send the DGS the review request for CS 77777.'));
    const { text, html, subject } = advisorSummary(r, { todayIso: '2029-05-01', entryTerm: 'Fall 2026', priorStudy: 'Completed prior M.S. or Ph.D.', gpa: 3.5 });
    assert.equal(subject, 'Degree self-check — Ph.D., entered Fall 2026 — 2 of 3 met, 1 conditionally met');
    assert.match(text, /\nWHAT THE GRAD ADMIN NEEDS TO DO\n- Process the MSCSE awarded along the way \(§3\.1, §4\.5\)\.\n/);
    assert.match(bareHtml(html), /<p>What the Grad Admin needs to do<\/p><ul><li>Process the MSCSE awarded along the way/);
  });
});

// A lapsed Incomplete is confirmed, not decided — the Graduate School extends
// one (Academic Code §4.4) — and a second question on the course keeps its
// line (policy review round 3, P3-emails-7).
describe('a lapsed Incomplete in the advisor email (P3-emails-7)', () => {
  const lapsedOn = (courseId: string) => {
    const s = phdStudent({ entryTerm: { season: 'fall', year: 2025 }, gpa: 3.5, courses: [ndCourse(courseId, { term: { season: 'fall', year: 2025 }, grade: 'I' })] });
    return actionItems(audit(s, buildRules(phdCaseByCase(['CSE 40567'])), '2026-10-07')); // a course still waiting for §4.2's approval (RT-247)
  };
  it('a graduate course: one confirmation, the review request’s words', () => {
    const todo = lapsedOn('CSE 60641');
    assert.ok(todo.dgs.includes('Confirm whether the Graduate School extended my Incomplete in CSE 60641, or the grade was posted (Academic Code §4.4).'), JSON.stringify(todo.dgs));
    assert.ok(!todo.dgs.some((d) => /^Decide on CSE 60641/.test(d)), JSON.stringify(todo.dgs));
  });
  it('a 40000-level course: the Incomplete and the approval, both', () => {
    const todo = lapsedOn('CSE 40567');
    assert.ok(todo.dgs.includes('Confirm whether the Graduate School extended my Incomplete in CSE 40567, or the grade was posted (Academic Code §4.4).'), JSON.stringify(todo.dgs));
    assert.ok(todo.dgs.some((d) => /^Approve CSE 40567 for me — a course below the 60000 level/.test(d)), JSON.stringify(todo.dgs));
    assert.ok(todo.advisor.some((d) => /^Approve CSE 40567 — a course below the 60000 level/.test(d)), JSON.stringify(todo.advisor));
  });
  it('the reading itself', () => {
    assert.deepEqual(approvalItems('CSE 60641', 'Incomplete (I) past its deadline (about 2026-02-01) — it became an F unless the Graduate School extended it (Academic Code §4.4); the DGS confirms', 'phd'), {
      incomplete: 'Confirm whether the Graduate School extended my Incomplete in CSE 60641, or the grade was posted (Academic Code §4.4).',
    });
  });
});

// A record finished after the time limit (policy review round 4, P4-phd-1 and
// P4-mscse-1; DGS 2026-10-11) read "Eligibility at risk" and asked for the
// DGS. Since 2026-12-19 the limit is a date the page shows and does not check:
// the defense's and the submission's dates are not read, so the email says
// when the limit was and asks no one for anything about it.
describe('the time limit in the advisor email: a date, whatever an older file dates after it', () => {
  const emailOf = (report: AuditReport) => advisorSummary(report, { todayIso: '2030-01-15', entryTerm: 'Fall 2021', priorStudy: 'No earlier graduate program' }).text;
  it('Ph.D.: a defense and a submission dated after the eight years change nothing', () => {
    const sc = loadScenario('life-phd-finished');
    const s = structuredClone(sc.student);
    const plain = audit(s, buildRules(sc.rules.patch), '2030-01-15');
    s.milestones.defensePassed = '2029-10-01';
    s.milestones.dissertationSubmitted = '2029-10-20';
    const report = audit(s, buildRules(sc.rules.patch), '2030-01-15');
    assert.deepEqual(report.requirements, plain.requirements);
    const row = report.requirements.find((r) => r.id === 'phd.timeLimit')!;
    assert.equal(row.statusLabel, undefined);
    assert.equal(row.dueLine?.passed, true);
    assert.deepEqual(actionItems(report), { student: [], advisor: [], dgs: [], gradAdmin: [] });
    const text = emailOf(report);
    assert.match(text, /\n  Dissertation defended and submitted — all Ph\.D\. requirements complete \(§4\.3\)\n      Was due before Fall 20\d\d — the 8-year limit/);
    assert.doesNotMatch(text, /Eligibility at risk|Complete all requirements|extended my time limit/);
  });
  it('MSCSE: the same for a thesis dated after the five years', () => {
    const sc = loadScenario('life-mscse-thesis-finished');
    const s = structuredClone(sc.student);
    const plain = audit(s, buildRules(sc.rules.patch), '2032-01-15');
    s.milestones.thesisDefensePassed = '2031-10-01';
    s.milestones.thesisSubmitted = '2031-10-20';
    const report = audit(s, buildRules(sc.rules.patch), '2032-01-15');
    assert.deepEqual(report.requirements, plain.requirements);
    assert.equal(report.requirements.find((r) => r.id === 'ms.timeLimit')!.statusLabel, undefined);
    const todo = actionItems(report);
    assert.ok(![...todo.student, ...todo.dgs].some((t) => /time limit|eligibility extension|Complete all requirements/.test(t)), JSON.stringify(todo));
    assert.match(advisorSummary(report, { todayIso: '2032-01-15', entryTerm: 'Fall 2024', priorStudy: 'No earlier graduate program' }).text, /\n  Thesis defended and submitted — all MSCSE requirements complete \(§3\.3\)\n      Was due before Fall 20\d\d — the 5-year limit/);
  });
});

// A dual-degree shared course waits for the Graduate School, not the DGS: its
// credits carry their own kind (the fold title says "waiting for the Graduate
// School"), and the advisor email's "Why" never sends it to the DGS (policy
// review round 4, P4-ac-5; DGS 2026-10-11).
describe('a dual-degree shared course in the advisor email (P4-ac-5)', () => {
  const sc = loadScenario('phd-dual-degree-plan-pending-candidacy');
  const report = audit(sc.student, buildRules(sc.rules.patch), sc.today);
  it('its credits wait for the plan, not the DGS', () => {
    for (const id of ['phd.credits.regular', 'phd.credits.total', 'phd.cap.otherdegree']) {
      const c = report.requirements.find((r) => r.id === id)?.contributions?.find((x) => x.courseId === 'CSE 60641');
      assert.equal(c?.kind, 'plan', `${id}: ${JSON.stringify(c)}`);
    }
  });
  it('the email names the Graduate School', () => {
    const text = advisorSummary(report, { todayIso: sc.today, entryTerm: 'Fall 2024', priorStudy: 'No earlier graduate program' }).text;
    assert.doesNotMatch(text, /waiting for a DGS decision \(CSE 60641\)|the DGS’s decision on CSE 60641/);
    // On the exam's date line since 2026-12-19, and in my own to-dos.
    assert.match(text, /still needed: 3 more regular-course credits \(all of them can be satisfied by CSE 60641 if the Graduate School approves my dual-degree plan of study\)/);
    assert.match(text, /\n- Get the Graduate School’s approval of my dual-degree plan of study, which counts CSE 60641 toward both degrees \(DGS Handbook §2\.9\)\.\n/);
  });
});

// A research seminar passed after the first year is done late: the DGS
// confirms it — before the eight years and after them, when the time limit
// reads "Was due" and asks for nothing (policy review round 4, P4-phd-2; DGS
// 2026-10-12; a date line since 2026-12-19).
describe('a research seminar taken after the first year (P4-phd-2)', () => {
  const sc = loadScenario('phd-seminar-late-everything-else-done');
  for (const today of [sc.today, '2030-01-15']) {
    it(`seen ${today}`, () => {
      const report = audit(sc.student, buildRules(sc.rules.patch), today);
      const limit = report.requirements.find((r) => r.id === 'phd.timeLimit')!;
      assert.equal(limit.deadlineOnly, true);
      assert.equal(limit.dueLine?.label, `${today === '2030-01-15' ? 'Was due' : 'Due'} before Fall 2029 — the 8-year limit (approximate)`);
      const todo = actionItems(report);
      assert.ok(todo.dgs.includes('Confirm my research seminar taken after the first year (§4.2).'), JSON.stringify(todo.dgs));
      assert.ok(!todo.student.some((t) => /^Complete all requirements|^Ask the DGS about the time limit/.test(t)), JSON.stringify(todo.student));
    });
  }
});

// An advisor who is not tenured or tenure-track CSE faculty: the email gives
// the card's two cases, and the DGS an item, so "Nothing is pending with the
// DGS" cannot print beside the advisor row's "ask the DGS" (policy review
// round 4, P4-phd-6; DGS 2026-10-12).
describe('an advisor who is not tenured or tenure-track (P4-phd-6)', () => {
  const s = phdStudent({ entryTerm: { season: 'fall', year: 2026 }, gpa: 3.5, courses: [ndCourse('CSE 60641', { term: { season: 'fall', year: 2026 } })] });
  s.milestones = { advisorIdentified: '2026-09-15', advisorName: 'Prof. Example', advisorTtt: 'no' };
  const report = audit(s, buildRules(), '2026-10-12');
  it('the two cases for the student, the approval for the DGS', () => {
    const todo = actionItems(report);
    assert.ok(todo.student.includes('If my advisor is tenured or tenure-track in another Notre Dame department, ask the DGS to approve them; if not, add a tenured or tenure-track co-advisor (§2.3; department policy).'), JSON.stringify(todo.student));
    assert.ok(todo.dgs.includes('Approve my advisor if they are tenured or tenure-track in another Notre Dame department (§2.3).'), JSON.stringify(todo.dgs));
    const text = advisorSummary(report, { todayIso: '2026-10-12', entryTerm: 'Fall 2026', priorStudy: 'No earlier graduate program' }).text;
    assert.doesNotMatch(text, /Nothing is pending with the DGS/);
  });
});

// A Spring 2020 student's lapsed Incomplete carries Appendix A.1's clause in
// its reason; the email still asks the DGS to confirm, never to decide
// (policy review round 4, P4-ac-1; DGS 2026-10-12).
describe('a lapsed Incomplete, Spring 2020 cohort (P4-ac-1)', () => {
  it('confirm, with the cohort’s clause', () => {
    const s = phdStudent({ entryTerm: { season: 'spring', year: 2020 }, gpa: 3.5, courses: [ndCourse('CSE 60641', { term: { season: 'spring', year: 2026 }, grade: 'I' })] });
    const todo = actionItems(audit(s, buildRules(), '2026-10-11'));
    assert.ok(todo.dgs.includes('Confirm whether the Graduate School extended my Incomplete in CSE 60641, or the grade was posted (Academic Code §4.4; for students enrolled in Spring 2020, Appendix A.1 may give 60 days).'), JSON.stringify(todo.dgs));
    assert.ok(!todo.dgs.some((d) => /^Decide on CSE 60641/.test(d)), JSON.stringify(todo.dgs));
  });
  it('the reading itself, with a second question kept', () => {
    assert.deepEqual(
      approvalItems('CSE 40567', 'Incomplete (I) past its deadline (about 2026-07-01) — it became an F unless the Graduate School extended it (Academic Code §4.4); for students enrolled in Spring 2020, Academic Code Appendix A.1 may give 60 days instead of 30; the DGS confirms; below the 60000 level — advisor + DGS approval per the course rules (§4.2)', 'phd').incomplete,
      'Confirm whether the Graduate School extended my Incomplete in CSE 40567, or the grade was posted (Academic Code §4.4; for students enrolled in Spring 2020, Appendix A.1 may give 60 days).',
    );
  });
});

// Recording the qualifier's completion follows the course components
// (P3-cse-4a-3 (a); policy review round 4, P4-phd-7; DGS 2026-10-12). "Ask the
// Grad Admin to record" since 2026-12-19 — §4.4 names no form — and since the
// same day the research component is a date the page does not check: a date
// entered for it in an older file is not read, and nothing about it is a to-do.
describe('recording the qualifier and the research component (P4-phd-7)', () => {
  const T = (season: 'fall' | 'spring', year: number) => ({ season, year });
  it('the courses on time: Met, with the reminder — whatever an older file says of the research component', () => {
    const base = () => phdStudent({ entryTerm: T('fall', 2024), gpa: 3.8, courses: [ndCourse('CSE 60641', { term: T('fall', 2024) }), ndCourse('CSE 60111', { term: T('spring', 2025) }), ndCourse('CSE 60321', { term: T('spring', 2025) })] });
    const qualifierOf = (milestones: Student['milestones']) => audit({ ...base(), milestones }, buildRules(), '2026-10-11').requirements.find((r) => r.id === 'phd.qualifier')!;
    const q = qualifierOf({ advisorName: 'Prof. X', advisorTtt: 'yes' });
    assert.equal(q.status, 'met', q.detail);
    assert.equal(q.qualifierCourseComponentsDone, true, q.detail);
    assert.equal(q.completedLate, undefined, q.detail);
    assert.match(q.detail, /^2 of 2 parts done\./);
    assert.match(q.detail, /Remember to ask the Grad Admin to record the completed course components \(§4\.4\)/);
    assert.doesNotMatch(q.detail, /the DGS confirms the extension/);
    // Passed late, failed, or passed after a fail in an older file: the same card.
    for (const dates of [{ researchQualifierPassed: '2026-05-01' }, { researchQualifierFailed: '2026-05-01' }, { researchQualifierFailed: '2026-03-01', researchQualifierPassed: '2026-09-01' }])
      assert.deepEqual(qualifierOf({ advisorName: 'Prof. X', advisorTtt: 'yes', ...dates }), q);
  });
  it('the research component is no to-do: not “Complete all three qualifier components”, not “Pass the research component”', () => {
    const s = phdStudent({ gpa: 3.8, courses: [ndCourse('CSE 60641', { term: T('fall', 2026) }), ndCourse('CSE 60111', { term: T('fall', 2026) }), ndCourse('CSE 60321', { term: T('spring', 2027) })] });
    s.milestones = { advisorName: 'Prof. X', advisorTtt: 'yes' };
    const report = audit(s, buildRules(), '2027-06-01');
    assert.equal(report.requirements.find((r) => r.id === 'phd.qualifier')!.qualifierCourseComponentsDone, true);
    const todo = actionItems(report);
    assert.ok(!todo.student.some((t) => /^Complete all three qualifier components|research component/.test(t)), JSON.stringify(todo.student));
    assert.ok(!todo.advisor.some((t) => /research component|Research-Qualifier/.test(t)), JSON.stringify(todo.advisor));
    assert.ok(todo.student.includes('Ask the Grad Admin to record my qualifier’s completed course components (§4.4).'), JSON.stringify(todo.student));
    assert.deepEqual(todo.gradAdmin, ['Record the qualifier’s completed course components once my request arrives (§4.4).']);
  });
});

// The Print file's standing line (red-team RT-182, 2026-12-10): the label of
// a completed prior degree ends in "Ph.D." and the sentence added its own
// stop — "…; completed prior M.S. or Ph.D..". One stop, whatever the label.
describe('the standing sentence without the GPA ends in one full stop (RT-182)', async () => {
  const { standingSentence } = await import('../src/ui/advisor-summary.ts');
  const { PRIOR_LABELS } = await import('../src/ui/program-history.ts');
  const labels = [PRIOR_LABELS.none, PRIOR_LABELS.unfinished, PRIOR_LABELS.completed, 'Prior Ph.D., not completed', 'MSCSE at Notre Dame (one graduate program with the Ph.D.); no graduate degree elsewhere', 'not answered yet'];
  for (const program of ['phd', 'mscse'] as const) {
    for (const priorStudy of labels) {
      it(`${program}: “${priorStudy}”`, () => {
        const line = standingSentence({ program }, { entryTerm: 'Fall 2025', priorStudy, gpa: 3.7, withoutGpa: true });
        assert.ok(line.endsWith('.') && !line.endsWith('..'), line);
      });
    }
  }
  it('the completed label reads as W-CL671 approves the line', () => {
    assert.equal(standingSentence({ program: 'phd' }, { entryTerm: 'Fall 2025', priorStudy: PRIOR_LABELS.completed, gpa: 3.7, withoutGpa: true }), 'Ph.D. (Handbook §4); entered Fall 2025; completed prior M.S. or Ph.D.');
  });
});

// The subject while only the master's candidacy application is open (red-team
// RT-307, 2026-12-10): it ended "all checked requirements met" beside a body
// listing the application as in progress.
describe('advisor summary subject: the MSCSE application still open (RT-307)', () => {
  const subjectOf = (name: string) => {
    const sc = loadScenario(name);
    const report = audit(sc.student, buildRules(sc.rules.patch), sc.today);
    return advisorSummary(report, { todayIso: sc.today, entryTerm: 'Fall 2024', priorStudy: 'No prior graduate degree', gpa: 3.6 }).subject;
  };
  it('names the open application', () => {
    assert.equal(subjectOf('mscse-project-finished-application-open'), 'Degree self-check — M.S. in CSE, entered Fall 2024 — all counted requirements met, master’s candidacy application open');
  });
  it('with the application dated, all checked requirements met', () => {
    assert.equal(subjectOf('life-mscse-project-finished'), 'Degree self-check — M.S. in CSE, entered Fall 2024 — all checked requirements met');
  });
});

// The residency to-do counts from the run still going (red-team RT-184,
// 2026-12-10): it read the longest run on the record, so after a part-time
// fall or spring — which restarts the run (§4.3) — "Register full-time for 2
// more consecutive semesters" was two short.
describe('advisor summary: the residency to-do counts the run still going (RT-184)', () => {
  const nd = (courseId: string, credits: number, season: 'fall' | 'spring', year: number, grade: string) => ({ courseId, credits, term: { season, year }, grade, origin: 'nd' }) as CourseEntry;
  const student = (entry: number, courses: CourseEntry[]) =>
    ({ schemaVersion: 1, program: 'phd', entryTerm: { season: 'fall', year: entry }, bachelorsAwarded: { season: 'spring', year: entry }, priorMs: 'none', background: { bachelors: 'elsewhere', graduate: 'none' }, gpa: 3.6, milestones: { advisorIdentified: `${entry + 1}-09-10`, advisorName: 'Prof. Example', advisorTtt: 'yes' }, attestations: { advisorApprovedPlan: true }, courses }) as unknown as Student;
  const todo = (s: Student) => actionItems(audit(s, buildRules(), '2026-12-10')).student.filter((t) => /^Register full-time/.test(t));
  it('a run broken by part-time semesters: the whole run again', () => {
    const s = student(2024, [
      nd('CSE 60641', 3, 'fall', 2024, 'A'), nd('CSE 60111', 3, 'fall', 2024, 'A'), nd('CSE 60321', 3, 'fall', 2024, 'A'),
      nd('CSE 60770', 3, 'spring', 2025, 'A'), nd('CSE 60535', 3, 'spring', 2025, 'A'), nd('CSE 60625', 3, 'spring', 2025, 'A'),
      nd('CSE 60424', 3, 'fall', 2025, 'A'), nd('CSE 60876', 3, 'spring', 2026, 'A'), nd('CSE 98900', 3, 'fall', 2026, 'IP'),
    ]);
    assert.deepEqual(todo(s), ['Register full-time for four consecutive semesters — my earlier run has ended (§4.3).']);
  });
  it('three full-time semesters, then part-time: not “1 more”', () => {
    const s = student(2023, [
      nd('CSE 98900', 9, 'fall', 2023, 'S'), nd('CSE 98900', 9, 'spring', 2024, 'S'), nd('CSE 98900', 9, 'fall', 2024, 'S'),
      nd('CSE 98900', 3, 'spring', 2025, 'S'), nd('CSE 98900', 3, 'fall', 2025, 'S'), nd('CSE 98900', 3, 'spring', 2026, 'S'), nd('CSE 98900', 3, 'fall', 2026, 'IP'),
    ]);
    assert.deepEqual(todo(s), ['Register full-time for four consecutive semesters — my earlier run has ended (§4.3).']);
  });
  it('an unbroken run still going: the semesters left', () => {
    const s = student(2025, [nd('CSE 98900', 9, 'fall', 2025, 'S'), nd('CSE 98900', 9, 'spring', 2026, 'S'), nd('CSE 98900', 9, 'fall', 2026, 'IP')]);
    assert.deepEqual(todo(s), ['Register full-time for 1 more consecutive semester (§4.3).']);
  });
  it('a run that ended a whole semester ago with nothing since: the whole run again', () => {
    const s = student(2024, [nd('CSE 98900', 9, 'fall', 2024, 'S'), nd('CSE 98900', 9, 'spring', 2025, 'S')]);
    assert.deepEqual(todo(s), ['Register full-time for four consecutive semesters — my earlier run has ended (§4.3).']);
  });
});

// The summary names every course the review request holds (red-team RT-185,
// 2026-12-10): it took its courses from the approvals row only, so an unlisted
// Notre Dame 50000-level course — which counts toward nothing, so no row lists
// it — was in the page's request and first Next step while the email said
// "Nothing is pending with the DGS or the Grad Admin."
describe('advisor summary: the review request’s courses (RT-185)', () => {
  const nd = (courseId: string, credits: number, season: 'fall' | 'spring', year: number, grade: string, title?: string) => ({ courseId, ...(title ? { title } : {}), credits, term: { season, year }, grade, origin: 'nd' }) as CourseEntry;
  const record = (courses: CourseEntry[]) =>
    ({ schemaVersion: 1, program: 'phd', entryTerm: { season: 'fall', year: 2025 }, bachelorsAwarded: { season: 'spring', year: 2025 }, priorMs: 'none', background: { bachelors: 'elsewhere', graduate: 'none' }, gpa: 3.7, milestones: { advisorIdentified: '2025-09-10', advisorName: 'Prof. Example', advisorTtt: 'yes' }, attestations: { advisorApprovedPlan: true }, courses }) as unknown as Student;
  const summarize = (s: Student, rules = buildRules(), today = '2026-12-10') => {
    const report = audit(s, rules, today);
    const pending = coursesNeedingDgsReview(s, rules, today);
    const review = reviewForSummary(pending, s, report);
    return { todo: actionItems(report, undefined, review), text: advisorSummary(report, { todayIso: today, entryTerm: 'Fall 2025', priorStudy: 'No prior graduate degree', gpa: 3.7, review }).text, pending, review };
  };
  it('an unlisted 50000-level course: the send step and the DGS item', () => {
    const { todo, text, pending } = summarize(record([nd('CSE 60641', 3, 'fall', 2025, 'A'), nd('CSE 60111', 3, 'fall', 2025, 'A'), nd('CSE 63801', 1, 'fall', 2025, 'S'), nd('CSE 50500', 3, 'fall', 2025, 'A', 'Some Bridge Course')]));
    assert.deepEqual(pending.map((p) => p.course.entry.courseId), ['CSE 50500'], 'in the page’s request');
    assert.ok(todo.student.includes('Send the DGS the review request for CSE 50500.'), JSON.stringify(todo.student));
    assert.ok(todo.dgs.some((d) => d.includes('CSE 50500')), JSON.stringify(todo.dgs));
    assert.doesNotMatch(text, /Nothing is pending with the A?DGS/);
  });
  it('every scenario: a course in the request is a course the summary names, and the DGS is never “nothing pending” beside it', () => {
    const wrong: string[] = [];
    for (const sc of allScenarios()) {
      const rules = buildRules(sc.rules.patch);
      const { todo, text, review } = summarize(sc.student, rules, sc.today);
      if (review.length === 0) continue;
      for (const r of review) if (!todo.student.some((t) => t.startsWith('Send the DGS the review request') && t.includes(r.courseId))) wrong.push(`${sc.name}: ${r.courseId} not in the send step`);
      if (/Nothing is pending with the A?DGS/.test(text)) wrong.push(`${sc.name}: “Nothing is pending with the DGS”`);
    }
    assert.deepEqual(wrong, []);
  });
});

// The semester of graduation's steps reach the email (red-team RT-312,
// 2026-12-10): Next steps carry them; the summary said "Nothing at the moment"
// beside them, and with the processing request empty it is the only message
// the student sends.
describe('advisor summary: the semester of graduation (RT-312)', () => {
  const student = (name: string, change: (s: Student) => Student = (s) => s) => {
    const sc = loadScenario(name);
    return { sc, s: change(structuredClone(sc.student)) };
  };
  const todoOf = (s: Student, patch: Parameters<typeof buildRules>[0], today: string) => actionItems(audit(s, buildRules(patch), today)).student;
  const GENERAL = 'Register for at least one credit hour (a zero-credit course in a summer session) and complete ND Roll Call in the semester I graduate (Academic Code §3.7; DGS Handbook §3.23.1).';
  it('MSCSE, every requirement met and no semester named: register and complete ND Roll Call', () => {
    const { sc, s } = student('life-mscse-thesis-finished', (s) => ({ ...s, graduationTerm: undefined }));
    assert.ok(todoOf(s, sc.rules.patch, '2026-06-01').includes(GENERAL));
  });
  // A Ph.D. record reads all-met once its coursework is — the exam and the
  // dissertation are dates, not checks — years before graduation (DGS
  // 2026-12-19): the reminder waits for the semester of graduation.
  it('Ph.D., every checked requirement met: nothing until the semester of graduation is entered', () => {
    const { sc, s } = student('life-phd-finished', (s) => ({ ...s, graduationTerm: undefined }));
    assert.deepEqual(todoOf(s, sc.rules.patch, '2026-06-01'), []);
    const named = { ...s, graduationTerm: { season: 'spring' as const, year: 2027 } };
    assert.deepEqual(todoOf(named, sc.rules.patch, '2026-06-01'), ['Register for at least one credit hour in Spring 2027 and complete ND Roll Call — the Graduate School confers my degree only then (Academic Code §3.7; DGS Handbook §3.23.1).']);
  });
  it('an I in the graduation semester: made final, and no Roll Call line beside it', () => {
    const { sc, s } = student('life-mscse-thesis-finished', (s) => ({ ...s, graduationTerm: { season: 'spring', year: 2026 }, courses: [...s.courses, { courseId: 'CSE 60868', credits: 3, term: { season: 'spring', year: 2026 }, grade: 'I', origin: 'nd' } as CourseEntry] }));
    const todo = todoOf(s, sc.rules.patch, '2026-05-20');
    assert.ok(todo.some((t) => t.startsWith('Have the I in CSE 60868 made final before my degree is conferred — the Graduate School confers it only with no I grades in Spring 2026, the semester I graduate')), JSON.stringify(todo));
    assert.equal(todo.some((t) => /Roll Call/.test(t)), false, JSON.stringify(todo));
  });
  it('a named semester with nothing registered for it: register in that semester', () => {
    const { sc, s } = student('life-mscse-thesis-finished', (s) => ({ ...s, graduationTerm: { season: 'fall', year: 2026 } }));
    assert.ok(todoOf(s, sc.rules.patch, '2026-07-15').includes('Register for at least one credit hour in Fall 2026 and complete ND Roll Call — the Graduate School confers my degree only then (Academic Code §3.7; DGS Handbook §3.23.1).'));
  });
});

// RT-189 (red-team, 2026-12-10): the specialization row's group names sat
// after "the course in progress would complete it:", reading as what that
// course would add, and an empty list left "…would complete it:." or "No
// qualifying course yet:.". The names go with the covered count; no list, no colon.
// (That sentence is one of its own since 2026-12-24: “In progress: CSE 60641 —
// completes this with a B or higher”.)
describe('the specialization row names its covered groups beside the count (RT-189)', () => {
  const row = (lead: string, items: string[]): RequirementResult => ({
    ...req('phd.qualifier.categories', 'Three specialization courses from three distinct groups', 'in_progress'),
    detailParts: [{ lead, items }],
  });
  it('in progress: the names sit with the groups covered', () => {
    assert.equal(
      whyFor(row('2 of 3 groups covered (2 courses passed)', ['CSE 60111 Algorithms I → Algorithms', 'CSE 60321 Architecture I → Architecture', 'CSE 60641 Systems I → Systems and Software — in progress; counts with a B or higher'])),
      '2 of 3 groups covered (Algorithms, Architecture; 2 courses passed).',
    );
  });
  it('no group covered: the lead alone, no “:.”', () => {
    const inProgress = ['CSE 60111 Algorithms I → Algorithms — in progress; counts with a B or higher', 'CSE 60321 Architecture I → Architecture — in progress; counts with a B or higher'];
    assert.equal(whyFor(row('0 of 3 groups covered (0 courses passed)', inProgress)), '0 of 3 groups covered (0 courses passed).');
    assert.equal(whyFor(row('No qualifying course yet', inProgress)), 'No qualifying course yet.');
  });
  it('the unmet form keeps its list after the colon', () => {
    assert.equal(whyFor(row('1 qualifying course covering 1 distinct group', ['CSE 60111 Algorithms I → Algorithms'])), '1 qualifying course covering 1 distinct group: Algorithms.');
  });
  it('no scenario’s advisor email ends a statement with “:.”', () => {
    for (const sc of allScenarios()) {
      const { text } = advisorSummary(audit(sc.student, buildRules(sc.rules.patch), sc.today), { todayIso: sc.today, entryTerm: 'Fall 2026', priorStudy: 'None' });
      assert.doesNotMatch(text, /:\./, `${sc.name}: ${text.match(/.{0,80}:\..{0,40}/)?.[0]}`);
    }
  });
});

// RT-190 (red-team, 2026-12-10): "Complete 6 more credits at Notre Dame (9
// of them in progress)" — a part larger than its whole. When the credits in
// progress cover what is left, the bracket says so.
describe('the to-do’s in-progress bracket never exceeds the credits left (RT-190)', () => {
  const base = audit(phdStudent({}), buildRules(), '2026-12-10');
  // The credits come from the row's courses since 2026-12-24, not from its sentence.
  const coming = (credits: number, startsIn?: Term) => ({ courseId: 'CSE 60535', credits, pending: true as const, kind: 'in_progress' as const, ...(startsIn ? { startsIn } : {}) });
  const report = (...contributions: ReturnType<typeof coming>[]): AuditReport => ({ ...base, requirements: [{ ...req('phd.credits.nd', 'At least 9 credits of regular courses taken at Notre Dame', 'in_progress', '3 of 9 credits complete.'), contributions }] });
  it('more in progress than left: “(all in progress)”', () => {
    const todo = actionItems(report(coming(9))).student.join('\n');
    assert.match(todo, /Complete 6 more credits at Notre Dame \(all in progress\) \(§4\.2\)\./);
    assert.doesNotMatch(todo, /9 of them in progress/);
  });
  it('as many in progress as left: “(all in progress)”', () => {
    assert.match(actionItems(report(coming(6))).student.join('\n'), /Complete 6 more credits at Notre Dame \(all in progress\)/);
  });
  it('fewer in progress than left: “(N of them in progress)”, as before', () => {
    assert.match(actionItems(report(coming(3))).student.join('\n'), /Complete 6 more credits at Notre Dame \(3 of them in progress\)/);
  });
  it('registered for a later semester: said as such, never “in progress” (DGS 2026-12-24)', () => {
    const next: Term = { season: 'spring', year: 2027 };
    const todo = (...c: ReturnType<typeof coming>[]) => actionItems(report(...c)).student.join('\n');
    assert.match(todo(coming(3), coming(3, next)), /Complete 6 more credits at Notre Dame \(3 of them in progress, 3 registered for Spring 2027\)/);
    assert.match(todo(coming(3, next)), /Complete 6 more credits at Notre Dame \(3 of them registered for Spring 2027\)/);
    assert.match(todo(coming(9, next)), /Complete 6 more credits at Notre Dame \(all registered for Spring 2027\)/);
  });
});

// RT-195 (red-team, 2026-12-10): a Cannot-evaluate row past its deadline (its
// card: "Overdue — was due by the end of Spring 2018") was worded "Deadline:
// Due by the end of Spring 2018" and named the "Next deadline" years later.
// The email says of a deadline what the card says (DECISIONS 2026-10-11).
describe('a passed deadline is never “Due” or “next” in the advisor email (RT-195)', () => {
  const opts = (today: string) => ({ todayIso: today, entryTerm: 'Fall 2026', priorStudy: 'None' });
  it('a Cannot-evaluate row past its deadline reads “was due”, and is not next', () => {
    const sc = loadScenario('phd-cannot-evaluate-survives-a-passed-deadline');
    const { text } = advisorSummary(audit(sc.student, buildRules(sc.rules.patch), sc.today), opts(sc.today));
    assert.doesNotMatch(text, /Next deadline: [^\n]*Spring 2018/);
    assert.doesNotMatch(text, /Deadline: Due by the end of Spring 2018/);
    assert.match(text, /\n {6}Deadline: was due by the end of Spring 2018\n/);
  });
  it('no scenario names a passed deadline as next, or as “Due”', () => {
    for (const sc of allScenarios()) {
      const report = audit(sc.student, buildRules(sc.rules.patch), sc.today);
      const { text } = advisorSummary(report, opts(sc.today));
      for (const r of report.requirements.filter((x) => x.deadline?.state === 'overdue')) {
        assert.ok(!text.includes(`Next deadline: ${r.title} (`), `${sc.name}: ${r.id} is overdue, not next`);
      }
      const head = text.match(/\nNext deadline: ([^\n]*)/)?.[1];
      if (head) assert.doesNotMatch(head, /was due/, sc.name);
    }
  });
});
