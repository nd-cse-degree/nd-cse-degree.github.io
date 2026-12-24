// “In progress” and “Not met” in the report card (DGS 2026-12-24): “When
// something is not started yet, do not name that as ‘in progress’, and change
// it to ‘not met’ in the report card. Only when something is started but not
// met yet, name that as ‘in progress’ … If something is truly ‘in progress’, I
// would expect to see what current item (course, or something else) will meet
// the requirement when complete.” The engine marks what has begun
// (`RequirementResult.underWay`), the row's facts name it, and report.ts
// `statusWord` picks the word.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { audit } from '../src/engine/audit.ts';
import type { AuditReport, CourseEntry, RequirementResult, Term } from '../src/engine/types.ts';
import { creditsLacking, formatCreditsShortOf } from '../src/engine/credits.ts';
import { hasBegun } from '../src/engine/requirements/context.ts';
import { actionItems } from '../src/ui/advisor-summary.ts';
import { courseworkSentence } from '../src/ui/next-steps.ts';
import { attentionRows, attentionText, contribSummary, furthestBehind, glossaryEntries, headlineCounts, isNotMet, isOverdue, scoredRows, statusWord } from '../src/ui/report.ts';
import { allScenarios, buildRules, loadScenario } from './helpers.ts';
import { ndCourse, phdStudent } from './helpers/student.ts';

const rules = buildRules();
const runs = allScenarios().map((s) => ({ name: s.name, student: s.student, today: s.today, report: audit(s.student, buildRules(s.rules?.patch), s.today) }));
/** What the card shows without opening a selector: the row's facts. */
const facts = (r: RequirementResult): string =>
  (r.shortDetailParts ?? r.detailParts ?? [r.detail])
    .flatMap((p) => (typeof p === 'string' ? [p] : 'note' in p ? [] : 'warn' in p ? [p.warn] : 'check' in p ? [p.check] : [p.lead, ...(p.fold ? [] : p.items)]))
    .join(' ');
const row = (r: AuditReport, id: string): RequirementResult => r.requirements.find((x) => x.id === id)!;

describe('every row of every invented record', () => {
  it('that reads “In progress” names what is under way', () => {
    let seen = 0;
    for (const { name, report } of runs)
      for (const r of report.requirements) {
        if (statusWord(r) !== 'In progress') continue;
        seen++;
        assert.ok((r.underWay ?? []).length > 0, `${name} ${r.id}`);
        for (const item of r.underWay!) assert.ok(facts(r).includes(item), `${name} ${r.id}: “${item}” is not in “${facts(r)}”`);
      }
    assert.ok(seen > 100, `${seen} rows in progress`);
  });

  it('that reads “Not met” says what is missing, and nothing of it is under way', () => {
    let seen = 0;
    for (const { name, report } of runs)
      for (const r of report.requirements) {
        if (statusWord(r) !== 'Not met') continue;
        seen++;
        assert.equal(r.underWay, undefined, `${name} ${r.id}`);
        assert.notEqual(facts(r).trim(), '', `${name} ${r.id} shows no fact`);
        assert.doesNotMatch(facts(r), /in progress/i, `${name} ${r.id}`);
      }
    assert.ok(seen > 1000, `${seen} rows not met`);
  });

  it('is counted once, by the word its pill says', () => {
    for (const { name, report } of runs) {
      const words = scoredRows(report).map(statusWord);
      const said = headlineCounts(report).map((c) => ({ label: c.label, n: Number(/\d+/.exec(c.label)![0]) }));
      const count = (label: RegExp): number => said.find((c) => label.test(c.label))?.n ?? 0;
      assert.equal(count(/ not met$/), words.filter((w) => w === 'Not met').length, name);
      assert.equal(count(/ overdue$/), words.filter((w) => w === 'Overdue').length, name);
      // …and “in progress” only for a card that says it: a transfer the Graduate School has
      // still to approve was counted here, on a page with nothing in progress.
      assert.equal(count(/ in progress$/), words.filter((w) => w === 'In progress').length, name);
      assert.equal(count(/ waiting for the Graduate School$/), words.filter((w) => w === 'Graduate School approval pending').length, name);
      assert.equal(said.reduce((a, c) => a + c.n, 0), report.summary.scored, name);
    }
  });

  it('reads “In progress” when a course of a semester that has begun counts toward its credits', () => {
    for (const { name, student, today, report } of runs)
      for (const r of report.requirements) {
        const now = (r.contributions ?? []).some((c) => c.kind === 'in_progress' && c.entryIndex !== undefined && hasBegun(student.courses[c.entryIndex]!.term, today));
        if (now && (r.status === 'unmet' || r.status === 'in_progress') && !isOverdue(r) && r.statusLabel === undefined) assert.equal(statusWord(r), 'In progress', `${name} ${r.id}`);
      }
  });

  it('listed in Next steps as “In progress”: the box names what is, too', () => {
    let seen = 0;
    for (const { name, report } of runs)
      for (const r of attentionRows(report)) {
        if (statusWord(r) !== 'In progress' || !r.underWay) continue;
        seen++;
        assert.ok(r.underWay.some((item) => attentionText(r).includes(item)), `${name} ${r.id}: “${attentionText(r)}”`);
      }
    assert.ok(seen > 10, `${seen}`);
  });

  it('never reads “Not started”: that is “Not met”', () => {
    for (const { name, report } of runs) for (const r of report.requirements) assert.notEqual(statusWord(r), 'Not started', `${name} ${r.id}`);
    for (const program of ['phd', 'mscse'] as const) {
      const words = glossaryEntries(program).map(([w]) => w);
      assert.ok(words.includes('In progress') && words.includes('Not met') && !words.includes('Not started'));
    }
  });
});

describe('a course being taken, and one registered for later', () => {
  const FALL: Term = { season: 'fall', year: 2026 };
  const SPRING: Term = { season: 'spring', year: 2027 };
  const TODAY = '2026-10-15';
  const report = (...courses: CourseEntry[]): AuditReport => audit(phdStudent({ entryTerm: FALL, courses }), rules, TODAY);
  const now = ndCourse('CSE 60641', { grade: 'IP', term: FALL });
  const later = ndCourse('CSE 60111', { grade: 'IP', term: SPRING });

  it('nothing entered: not met, with what is needed', () => {
    const r = report();
    for (const id of ['phd.credits.total', 'phd.credits.regular', 'phd.credits.nd', 'phd.qualifier', 'phd.qualifier.core.os', 'phd.qualifier.categories', 'phd.seminar', 'phd.residency']) assert.equal(statusWord(row(r, id)), 'Not met', id);
    assert.match(row(r, 'phd.credits.regular').detail, /^0 of 24 credits complete — 24 more needed\./);
  });

  it('taken now: in progress, by name, and how far it gets', () => {
    const r = report(now);
    assert.equal(statusWord(row(r, 'phd.credits.nd')), 'In progress');
    assert.match(row(r, 'phd.credits.nd').detail, /^0 of 9 credits complete\. In progress: CSE 60641 \(3 credits\) — 3 of 9 once passed\./);
    assert.match(row(r, 'phd.qualifier.core.os').detail, /^In progress: CSE 60641 — meets this area once passed\./);
    assert.equal(statusWord(row(r, 'phd.qualifier.core.algorithms')), 'Not met', 'nothing for this area');
    assert.match(row(r, 'phd.qualifier').detail, /In progress: CSE 60641\./);
    // One card for the three areas: a course for one of them is under way.
    const core = r.requirements.filter((x) => x.id.startsWith('phd.qualifier.core.'));
    assert.equal(statusWord(furthestBehind(core)), 'In progress');
  });

  it('three courses that reach the nine: enough once passed', () => {
    const r = report(now, ndCourse('CSE 60770', { grade: 'IP', term: FALL }), ndCourse('CSE 60535', { grade: 'IP', term: FALL }));
    assert.match(row(r, 'phd.credits.nd').detail, /In progress: [^()]+ \(9 credits\) — enough to meet this once passed\./);
  });

  it('registered for next semester only: not met, and the row says when it starts', () => {
    const r = report(later);
    for (const id of ['phd.credits.nd', 'phd.qualifier.core.algorithms', 'phd.qualifier', 'phd.qualifier.categories']) assert.equal(statusWord(row(r, id)), 'Not met', id);
    assert.match(row(r, 'phd.credits.nd').detail, /^0 of 9 credits complete\. Registered for Spring 2027: CSE 60111 \(3 credits\) — 3 of 9 once passed\./);
    assert.match(row(r, 'phd.qualifier.core.algorithms').detail, /^Registered for Spring 2027: CSE 60111 — meets this area once passed\./);
    // …and the same record, once that semester is here.
    const spring = audit(phdStudent({ entryTerm: FALL, courses: [later] }), rules, '2027-02-01');
    assert.equal(statusWord(row(spring, 'phd.qualifier.core.algorithms')), 'In progress');
  });

  it('both: each under its own words, on the card, its fold and the line under the score', () => {
    const r = report(now, later);
    const nd = row(r, 'phd.credits.nd');
    assert.match(nd.detail, /In progress: CSE 60641 \(3 credits\) — 3 of 9 once passed\. Registered for Spring 2027: CSE 60111 \(3 credits\) — 6 of 9 once passed\./);
    assert.equal(contribSummary(nd.contributions!, 9), 'Courses counted (none yet) · 2 to come (6 credits)');
    assert.equal(courseworkSentence(r, [], TODAY), 'Your coursework: 1 is in progress, 1 is registered for Spring 2027.');
  });

  it('in the coursework table too: a course whose semester has not begun is registered, not in progress', () => {
    const line = (r: AuditReport, id: string) => r.courseLines.find((l) => l.courseId === id)!;
    const r = report(now, later);
    assert.match(line(r, 'CSE 60641').text, /^in progress — will count toward regular courses \(3 cr\) when passed/);
    assert.match(line(r, 'CSE 60111').text, /^registered for Spring 2027 — will count toward regular courses \(3 cr\) when passed/);
    for (const { name, report: x } of runs) for (const l of x.courseLines) if (/^registered for /.test(l.text)) assert.equal(l.mark, 'in_progress', `${name} ${l.courseId}`);
  });

  it('the research seminars and a full-time run follow the same rule', () => {
    const seminar = row(report(ndCourse('CSE 63801', { credits: 1, grade: 'S', term: FALL }), ndCourse('CSE 63802', { credits: 1, grade: 'IP', term: SPRING })), 'phd.seminar');
    assert.equal(statusWord(seminar), 'Not met');
    assert.match(seminar.detail, /CSE 63802: registered \(Spring 2027\)\./);
    const run = row(report(now, ndCourse('CSE 98900', { credits: 6, grade: 'IP', term: FALL })), 'phd.residency');
    assert.equal(statusWord(run), 'In progress');
    assert.match(run.detail, /run so far: 1 of 4 semesters \(Fall 2026, in progress\)\./);
  });
});

describe('what the review of 2026-12-24 found', () => {
  const FALL25: Term = { season: 'fall', year: 2025 };
  const FALL26: Term = { season: 'fall', year: 2026 };
  const SPRING27: Term = { season: 'spring', year: 2027 };
  const of = (today: string, ...courses: CourseEntry[]): AuditReport => audit(phdStudent({ entryTerm: FALL25, courses }), rules, today);

  it('a course that fills no open part leaves the qualifier card “Not met”, like its parts', () => {
    // CSE 60770 without its specialization group, as most of the sheet's courses are.
    const plain = buildRules({ courses: [{ course_id: 'CSE 60770', set: { category_group: '' } }] });
    const r = audit(phdStudent({ entryTerm: FALL25, courses: [ndCourse('CSE 60770', { grade: 'IP', term: FALL26 })] }), plain, '2026-10-15');
    assert.equal(statusWord(row(r, 'phd.credits.nd')), 'In progress');
    assert.equal(statusWord(row(r, 'phd.qualifier')), 'Not met', row(r, 'phd.qualifier').detail);
    assert.doesNotMatch(row(r, 'phd.qualifier').detail, /In progress/);
  });

  it('with the parts done, the card says how many of the nine credits are missing', () => {
    const sc = loadScenario('phd-qualifier-needs-nine-nd-credits');
    const r = audit(sc.student, buildRules(sc.rules?.patch), sc.today);
    const [, have] = /^(\d+) of 9 credits complete/.exec(row(r, 'phd.credits.nd').detail)!;
    assert.match(row(r, 'phd.qualifier').detail, new RegExp(`Still needed: ${9 - Number(have)} more credits of regular courses taken at Notre Dame\\.`));
  });

  it('a retake that completes the specialization is all the advisor’s email asks', () => {
    const sc = loadScenario('phd-specialization-retake-below-floor');
    const about = actionItems(audit(sc.student, buildRules(sc.rules?.patch), sc.today)).student.filter((t) => /§4\.4\.2/.test(t));
    assert.deepEqual(about, ['Pass my Fall 2026 retake of CSE 60111 with a B or higher (§4.4.2).']);
  });

  it('a retake registered for a later semester is not in progress: on the card, in its fold, the table and the email', () => {
    const r = of('2026-12-20', ndCourse('CSE 60111', { term: FALL25, grade: 'B-' }), ndCourse('CSE 60111', { term: SPRING27, grade: 'IP' }));
    const card = row(r, 'phd.qualifier.categories');
    assert.doesNotMatch(JSON.stringify([card, r.courseLines]), /in progress/i);
    assert.match(card.detail, /CSE 60111 \(B-\) is below the B floor — you are registered to retake it in Spring 2027 \(§4\.4\.2\)/);
    assert.ok(actionItems(r).student.includes('Pass my Spring 2027 retake of CSE 60111 with a B or higher (§4.4.2).'), JSON.stringify(actionItems(r).student));
  });

  it('after the qualifier deadline too, a core course of a later semester is registered', () => {
    const r = audit(phdStudent({ entryTerm: { season: 'fall', year: 2024 }, courses: [ndCourse('CSE 60641', { grade: 'IP', term: SPRING27 })] }), rules, '2026-10-15');
    assert.match(row(r, 'phd.candidacy').detail, /Operating Systems: registered \(CSE 60641, Spring 2027\) after the qualifier deadline/);
  });

  it('a course that ends after the deadline says so on the specialization card as on the core card', () => {
    const r = of('2026-10-01', ndCourse('CSE 60641', { term: FALL25 }), ndCourse('CSE 60111', { term: FALL25 }), ndCourse('CSE 60321', { grade: 'IP', term: { season: 'fall', year: 2027 } }));
    assert.match(JSON.stringify(row(r, 'phd.qualifier.categories').shortDetailParts), /after the qualifier deadline/);
  });

  it('a core course still being taken at another university is named', () => {
    const elsewhere = ndCourse('CS 50300', { grade: 'IP', term: { season: 'spring', year: 2026 }, origin: 'transfer', institution: 'Purdue University', degreeLevel: 'masters' } as Partial<CourseEntry>);
    const r = row(audit(phdStudent({ entryTerm: FALL26, courses: [elsewhere] }), rules, '2026-05-01'), 'phd.qualifier.core.os');
    assert.match(r.detail, /^In progress: CS 50300 \(Purdue University\) — meets this area once passed\./);
    assert.equal(statusWord(r), 'In progress');
  });

  it('what is left after the courses under way, not the groups they fill', () => {
    const r = row(of('2026-10-15', ndCourse('CSE 60641', { grade: 'IP', term: FALL26 }), ndCourse('CSE 60111', { grade: 'IP', term: FALL26 })), 'phd.qualifier.categories');
    assert.match(r.detail, /In progress: CSE 6\d{4}, CSE 6\d{4} — 2 of 3 groups once passed with a B or higher\. 1 more needed after that, from: Human Centered Computing, Architecture, Data Science and Artificial Intelligence\./);
  });

  it('a full-time run that has ended says what that means; one whose semester is graded goes on', () => {
    const nine = (term: Term, grade: 'A' | 'IP'): CourseEntry => ndCourse('CSE 98900', { credits: 9, grade: grade === 'A' ? 'S' : grade, term });
    const ended = row(of('2028-02-10', nine(FALL25, 'A'), nine({ season: 'spring', year: 2026 }, 'A')), 'phd.residency');
    assert.match(ended.detail, /run so far: 2 of 4 semesters \(Fall 2025, Spring 2026\)\. That run has ended: 4 semesters in a row are needed again\./);
    assert.equal(statusWord(ended), 'Not met');
    const between = row(of('2026-05-20', nine(FALL25, 'A'), nine({ season: 'spring', year: 2026 }, 'A')), 'phd.residency');
    assert.match(between.detail, /Your full-time run is still going: Fall 2026 would be semester 3 of 4\./);
  });

  it('the printed credits and what they lack add up, whatever the figures', () => {
    for (const limit of [6, 9, 24, 30, 60]) for (let n = 0; n < limit; n += 0.0371) assert.ok(Math.abs(Number(formatCreditsShortOf(n, limit)) + Number(creditsLacking(n, limit)) - limit) < 1e-9, `${n} of ${limit}`);
    assert.equal(creditsLacking(23.997, 24), '0.01');
  });
});
