// The steps after the coursework are DATES the page shows and does not check
// (DGS 2026-12-19: "I'd like to simplify this app and reduce its checking to
// course-relevant requirements. Things after OCE, e.g., dissertation, and all
// other requirements can remain on the app to show the deadline, but no active
// checking/monitoring are needed."). The research component of the qualifier,
// the Oral Candidacy Exam, admission to candidacy and both time limits are
// date lines; the RCR training, the defense, the dissertation's submission and
// the MSCSE's thesis and project milestones have no row at all.
//
// What must hold of EVERY record — so it is checked over every scenario, the
// ones written for the old checks included (their fixtures keep the dates an
// older saved file carries):
//   1. a date line is never scored, never open, never late: no status, no
//      deadline state, no "Overdue" or "due soon" — only "Due …" / "Was due …";
//   2. nothing is asked or said because of one: no review item, no Next step,
//      no line under Needs attention, no to-do for the student, the advisor or
//      the Grad Admin, nothing in a request to the Grad Admin;
//   3. the rows the page no longer has are in no report;
//   4. the dates the page stopped reading change nothing, and stay on the
//      record: a file saved before loads with them and saves them back.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { REQUIREMENT_IDS, audit } from '../src/engine/audit.ts';
import { DATES_GROUP } from '../src/engine/requirements/context.ts';
import { UNREAD_MILESTONE_KEYS, type AuditReport, type RequirementResult, type Student } from '../src/engine/types.ts';
import { verdictOf } from '../src/engine/verdict.ts';
import { actionItems, advisorSummary } from '../src/ui/advisor-summary.ts';
import { nextSteps } from '../src/ui/next-steps.ts';
import { DATES_INTRO, attentionRows, isOverdue, notCheckedLine, scoredRows } from '../src/ui/report.ts';
import { OCE_FULL, shortenAfterFirst } from '../src/ui/first-mention.ts';
import { validateStudent } from '../src/ui/state.ts';
import { ROWS_REMOVED_2026_12_19 } from '../scripts/dev/reproduce-version.mts';
import { gradAdminAll } from './helpers/grad-admin.ts';
import { allScenarios, buildRules } from './helpers.ts';

/** The five date lines, by tab. */
const DATE_LINES = { phd: ['phd.qualifier.research', 'phd.candidacy', 'phd.candidacyAdmission', 'phd.timeLimit'], mscse: ['ms.timeLimit'] } as const;
const ALL_DATE_LINES: readonly string[] = [...DATE_LINES.phd, ...DATE_LINES.mscse];

const runs = allScenarios().map((sc) => {
  const rules = buildRules(sc.rules?.patch);
  return { sc, rules, report: audit(sc.student, rules, sc.today) };
});
const lines = (report: AuditReport): RequirementResult[] => report.requirements.filter((r) => r.deadlineOnly);
/** The same report without its date lines — what the page's lists and emails
 * must read as if they had been given. */
const without = (report: AuditReport): AuditReport => ({ ...report, requirements: report.requirements.filter((r) => !r.deadlineOnly) });
const REVIEW = { unlisted: 0, caseByCase: 0 };

describe('a date line is a date, and nothing else', () => {
  it('only the five rows are date lines, each on its own tab and in the dates group, drawn last', () => {
    let seen = 0;
    for (const { sc, report } of runs) {
      const ids = lines(report).map((r) => r.id);
      for (const id of ids) assert.ok((DATE_LINES[report.program] as readonly string[]).includes(id), `${sc.name}: ${id} on the ${report.program} tab`);
      for (const r of report.requirements) {
        assert.equal(r.deadlineOnly === true, ALL_DATE_LINES.includes(r.id), `${sc.name}: ${r.id}`);
        assert.equal(r.group === DATES_GROUP, r.deadlineOnly === true, `${sc.name}: ${r.id} is in “${r.group}”`);
      }
      // Last on the page: no checked row comes after the first date line.
      const first = report.requirements.findIndex((r) => r.deadlineOnly);
      if (first >= 0) assert.ok(report.requirements.slice(first).every((r) => r.deadlineOnly), `${sc.name}: a checked row follows a date line`);
      // The MSCSE's limit and the Ph.D.'s are always there; the others unless the step is behind the student
      // (the qualifier passed under the earlier requirements leaves no research date).
      assert.ok(ids.includes(report.program === 'phd' ? 'phd.timeLimit' : 'ms.timeLimit'), `${sc.name}: the time limit’s line`);
      seen += ids.length;
    }
    assert.ok(seen > runs.length, 'the scenarios bring date lines');
  });

  it('never scored, never open, never late — no status, no deadline state, no pill of its own', () => {
    for (const { sc, report } of runs) {
      const scored = new Set(scoredRows(report).map((r) => r.id));
      for (const r of lines(report)) {
        const at = `${sc.name}: ${r.id}`;
        assert.equal(r.status, 'not_applicable', at);
        assert.equal(scored.has(r.id), false, at);
        assert.equal(r.deadline, undefined, `${at} carries a deadline state`);
        assert.equal(isOverdue(r), false, at);
        for (const key of ['statusLabel', 'progress', 'completedLate', 'informational', 'unscored', 'allowance', 'forfeitReview', 'completingCourses'] as const) assert.equal(r[key], undefined, `${at} carries ${key}`);
        assert.match(verdictOf(r), /^date \{(?:(?:Due|Was due) [^}]+|no date)\}$/, at);
      }
      // The dial counts the checked rows only.
      assert.equal(report.summary.scored, scored.size, sc.name);
      assert.ok(report.summary.met + report.summary.conditional <= report.summary.scored, sc.name);
    }
  });

  it('says "Due …" until its date passes and "Was due …" after — never Overdue, never "due soon"', () => {
    let due = 0;
    let was = 0;
    for (const { sc, report } of runs) {
      for (const r of lines(report)) {
        const at = `${sc.name}: ${r.id}`;
        if (r.dueLine) {
          // "by the end of Spring 2030" includes its own day; "before Fall 2034" is
          // the semester's first day, already past the limit (term.ts pastDeadline).
          const before = /^(?:Was due|Due) before /.test(r.dueLine.label);
          assert.equal(r.dueLine.passed, before ? sc.today >= r.dueLine.date : sc.today > r.dueLine.date, `${at}: ${r.dueLine.date} against ${sc.today}`);
          assert.match(r.dueLine.label, r.dueLine.passed ? /^Was due (?:by|before) / : /^Due (?:by|before) /, at);
          assert.match(r.dueLine.date, /^\d{4}-\d{2}-\d{2}$/, at);
          if (r.dueLine.passed) was += 1;
          else due += 1;
        }
        for (const text of [r.title, r.dueLine?.label ?? '', r.detail]) assert.doesNotMatch(text, /overdue|due soon|deadline passed|past due/i, at);
      }
    }
    assert.ok(due > 100 && was > 20, `both forms are covered (${due} upcoming, ${was} passed)`);
  });

  it('with no date to show it names the missing Parameters row — never a default, and the DGS is the only one told', () => {
    let missing = 0;
    for (const { sc, report } of runs) {
      for (const r of lines(report)) {
        if (r.dueLine) continue;
        missing += 1;
        assert.match(r.detail, /This date cannot be shown — the rules sheet is missing '[a-z_]+'/, `${sc.name}: ${r.id}`);
      }
    }
    // No scenario's own rules lack a date's number; the rule is pinned on a sheet without one.
    assert.equal(missing, 0);
    const { sc, rules } = runs.find((x) => x.report.program === 'phd')!;
    const lacking = { ...rules, parameters: { ...rules.parameters, number: (key: string) => (key === 'phd_time_limit_years' ? undefined : rules.parameters.number(key)) } } as typeof rules;
    const report = audit(sc.student, lacking, sc.today);
    const limit = report.requirements.find((r) => r.id === 'phd.timeLimit')!;
    assert.equal(limit.dueLine, undefined);
    assert.match(limit.detail, /This date cannot be shown — the rules sheet is missing 'phd_time_limit_years'\. Ask the DGS to add it to the Parameters tab/);
    const items = actionItems(report);
    assert.ok(items.dgs.some((t) => t.includes("Add the missing parameter 'phd_time_limit_years' to the rules sheet")), items.dgs.join(' | '));
    for (const who of ['student', 'advisor', 'gradAdmin'] as const) assert.deepEqual(items[who], actionItems(without(report))[who], who);
    // A line that DOES show its date and says a part of the coursework cannot
    // be checked asks for nothing itself: that part's own card (Cannot
    // evaluate) is the one that asks the DGS for the number — once.
    const blank = runs.find((x) => x.sc.name === 'phd-cannot-evaluate-survives-a-passed-deadline')!;
    const oce = blank.report.requirements.find((r) => r.id === 'phd.candidacy')!;
    assert.ok(oce.dueLine, 'the exam’s date is shown');
    assert.match(oce.detail, /Specialization courses: cannot be checked — [^.]*the rules sheet is missing 'category_courses_required'/);
    const asked = actionItems(blank.report).dgs.filter((t) => t.includes("'category_courses_required'"));
    assert.equal(asked.length, 1, asked.join(' | '));
    assert.doesNotMatch(asked[0]!, /cannot be shown/);
  });

  it('the admission line still quotes this year’s form deadlines when the sheet carries them', () => {
    // The optional, display-only `candidacy_form_deadlines` row (policy review
    // 2026-10-03): the Graduate School's dates for the application, as the DGS
    // typed them. The card that quoted them became a date line; the sentence
    // among its Relevant Policies still does, and names the calendar alone
    // when the row is missing or blank.
    const { sc } = runs.find((x) => x.report.program === 'phd')!;
    const admission = (patch?: Record<string, string | null>) =>
      audit(sc.student, buildRules({ ...sc.rules?.patch, parameters: { ...sc.rules?.patch?.parameters, ...patch } }), sc.today).requirements.find((r) => r.id === 'phd.candidacyAdmission')!;
    const sentence = 'the Grad Admin submits the Graduate School’s Application for Admission to Doctoral Candidacy by the Graduate School calendar’s deadline for the semester';
    assert.ok(admission({ candidacy_form_deadlines: 'fall: Oct 1; spring: Mar 1' }).detail.includes(`${sentence} (fall: Oct 1; spring: Mar 1) (Academic Code §6.2.9; DGS Handbook §3.22.3)`));
    for (const none of [{ candidacy_form_deadlines: null }, { candidacy_form_deadlines: '  ' }]) {
      const line = admission(none);
      assert.ok(line.detail.includes(`${sentence} (Academic Code §6.2.9; DGS Handbook §3.22.3)`), JSON.stringify(none));
      assert.ok(line.dueLine, 'the line’s own date does not depend on the row');
    }
    // The date itself is the eighth semester's either way.
    assert.equal(admission({ candidacy_form_deadlines: 'fall: Oct 1; spring: Mar 1' }).dueLine?.label, admission({ candidacy_form_deadlines: null }).dueLine?.label);
  });
});

describe('nothing is asked or said because of a date line', () => {
  it('no Next step and no line under Needs attention', () => {
    for (const { sc, report } of runs) {
      const input = { student: sc.student, review: REVIEW };
      const steps = nextSteps({ ...input, report });
      assert.deepEqual(steps, nextSteps({ ...input, report: without(report) }), sc.name);
      for (const s of steps) {
        for (const id of s.covers ?? []) assert.equal(ALL_DATE_LINES.includes(id), false, `${sc.name}: step ${s.key} covers ${id}`);
        assert.doesNotMatch(s.href ?? '', /phd\.candidacy|phd\.timeLimit|ms\.timeLimit|phd\.qualifier\.research/, `${sc.name}: step ${s.key}`);
      }
      const attention = attentionRows(report).map((r) => r.id);
      assert.deepEqual(attention.filter((id) => ALL_DATE_LINES.includes(id)), [], sc.name);
      assert.deepEqual(attention, attentionRows(without(report)).map((r) => r.id), sc.name);
    }
  });

  // The one place a date line's date is read (DGS 2026-10-11, policy review
  // round 4, P4-mscse-2 option (b); the master's application is unchanged,
  // 2026-12-19): beside the master's candidacy item, the MSCSE's time limit is
  // named once its date has passed — a fact about the date, said to the Grad
  // Admin who files the application. It adds no item and takes none away.
  const LIMIT_PASSED = / — the MSCSE’s time limit(?: \(§3\.3\))? passed at the start of (?:Fall|Spring|Summer) \d{4} \(approximate\); an extension is the Graduate School’s to grant/g;
  const withoutLimitClause = (text: string) => text.replace(LIMIT_PASSED, '');
  // In the request itself it is a line of its own, after what is attached
  // (2026-12-28; beside the numbered action until then).
  const LIMIT_NOTE = /\nNote: the MSCSE’s time limit passed at the start of (?:Fall|Spring|Summer) \d{4} \(approximate\); an extension is the Graduate School’s to grant\.(?=\n)/g;
  const withoutLimitNote = (text: string) => text.replace(LIMIT_NOTE, '');

  it('no to-do for the student, the advisor, the DGS or the Grad Admin', () => {
    let named = 0;
    for (const { sc, report } of runs) {
      const items = actionItems(report);
      const bare = actionItems(without(report));
      for (const who of ['student', 'advisor', 'dgs', 'gradAdmin'] as const) {
        assert.deepEqual(items[who].map(withoutLimitClause), bare[who], `${sc.name}: ${who}`);
        const naming = items[who].filter((t) => t !== withoutLimitClause(t));
        if (naming.length === 0) continue;
        named += 1;
        // Only on the MSCSE tab, only once the limit's date has passed, only beside the master's application.
        assert.equal(report.requirements.find((r) => r.id === 'ms.timeLimit')?.dueLine?.passed, true, sc.name);
        for (const t of naming) assert.match(t, /Application for Admission to Master’s Degree Candidacy/, `${sc.name}: ${t}`);
      }
    }
    assert.ok(named > 0, 'a scenario past the MSCSE limit with the application still to file');
  });

  it('no review item: the DGS is asked about no step after the coursework', () => {
    for (const { sc, report } of runs) {
      for (const flag of report.reviewFlags ?? []) {
        assert.doesNotMatch(flag, /^(?:Thesis readers|Candidacy deadline after my readmission|Time-limit extension|Time limit|Summer-session|Examinations from before)/, `${sc.name}: ${flag}`);
        // (The advisor's item — kept, 2026-12-19 — names "a dissertation director": the rule it asks about, not a step.)
        assert.doesNotMatch(flag, /Oral Candidacy Exam|\bOCE\b|\bdefen[cs]e\b|official readers|research component|research qualifier|eight-year|8-year|five-year limit|5-year limit|time limit/i, `${sc.name}: ${flag}`);
      }
    }
  });

  it('a request to the Grad Admin rests on no date line and states no date of one', () => {
    for (const { sc, rules, report } of runs) {
      const opts = { todayIso: sc.today, entryTerm: 'Fall 2021', priorStudy: 'None' };
      const ga = gradAdminAll(report, sc.student, rules, opts);
      const bare = gradAdminAll(without(report), sc.student, rules, opts);
      assert.deepEqual(ga.items.ready, bare.items.ready, sc.name);
      assert.equal(withoutLimitNote(ga.text), bare.text, sc.name);
      for (const r of lines(report)) {
        if (r.dueLine) assert.ok(!ga.text.includes(r.dueLine.label), `${sc.name}: ${r.id}’s date is in a request`);
        assert.ok(!ga.text.includes(`] ${r.title}\n`), `${sc.name}: ${r.id} is a row of a request`);
      }
      assert.doesNotMatch(ga.text, /Was due|Dates to keep in mind/i, sc.name);
    }
  });

  it('the advisor summary lists them in one block, with a date and no status', () => {
    for (const { sc, report } of runs) {
      const text = advisorSummary(report, { todayIso: sc.today, entryTerm: 'Fall 2021', priorStudy: 'None' }).text;
      const dated = lines(report);
      const block = text.indexOf('\nDATES TO KEEP IN MIND (NOT CHECKED BY THE DEGREE SELF-CHECK)\n');
      assert.equal(block >= 0, dated.length > 0, sc.name);
      for (const r of dated) {
        // Never with a status tag, wherever it is named…
        assert.doesNotMatch(text, new RegExp(`\\[[A-Z ]+\\] ${r.title.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} \\(`), `${sc.name}: ${r.id}`);
        // …and named once, after every checked requirement.
        const at = text.indexOf(`\n  ${r.title} (`, block);
        assert.ok(at > block, `${sc.name}: ${r.id} is in the block`);
        assert.ok(text.indexOf('\n  [', at) === -1 || text.indexOf('\n  [', at) > text.indexOf('\nWHAT I NEED TO DO', at), `${sc.name}: a checked row follows ${r.id}`);
      }
    }
  });
});

describe('what the page says it does not check', () => {
  it('the heading and its sentence', () => {
    assert.equal(DATES_GROUP, 'Dates to keep in mind — not checked on this page');
    assert.equal(DATES_INTRO, 'This page checks your courses. The steps below are tracked by you, your advisor and the Grad Admin — the page shows when each is due and does not know whether it is done.');
  });

  it('the line under an all-met dial names the steps left out, per program', () => {
    assert.equal(notCheckedLine('phd'), 'The research component, the Oral Candidacy Exam (OCE), candidacy and the dissertation are not checked here — see “Dates to keep in mind”.');
    assert.equal(notCheckedLine('mscse'), 'The thesis or project report is not checked here — see “Dates to keep in mind”.');
  });

  // The line is the report's opening statement: it names the exam with its
  // acronym, as every string does — in the advisor summary and wherever a
  // surface shortens repeats, the rule has the full name to keep or shorten.
  it('the exam is named with its acronym, so a first mention defines it', () => {
    const line = notCheckedLine('phd');
    assert.ok(line.includes(OCE_FULL));
    assert.equal(shortenAfterFirst(`${line} Oral Candidacy Exam (OCE)`), `${line} OCE`);
    assert.equal(shortenAfterFirst(`Oral Candidacy Exam (OCE) passed. ${line}`), `Oral Candidacy Exam (OCE) passed. ${line.replace(OCE_FULL, 'OCE')}`);
  });

  // On the page the line is left as written, wherever the exam was named
  // before it. The dial is drawn twice — in the report and, earlier in the
  // document, in the summary a phone shows at the top — and one of the two is
  // hidden at any width: counted in document order, the hidden copy took the
  // full name and the dial on a desktop screen read "the OCE" (seen in
  // Chrome, 2026-12-19). Pinned on the rule's skip and on the class the line
  // carries; drive-app.mjs reads both dials in each browser.
  it('the line under the dial keeps the exam’s full name on the page, in the dial and in its phone copy', () => {
    const rule = readFileSync(new URL('../src/ui/first-mention.ts', import.meta.url), 'utf8');
    assert.match(rule, /closest\('[^']*, \.not-checked-line, [^']*'\)/, 'applyFirstMentionRule skips the line under the dial');
    const page = readFileSync(new URL('../src/ui/report.ts', import.meta.url), 'utf8');
    assert.match(page, /el\('div', \{ class: 'subline not-checked-line' \}, notCheckedLine\(report\.program\)\)/, 'the line carries the class the rule skips');
  });

  // The exam's line is titled in full, as the engine writes it — and the page
  // must leave that title alone: the group heading that spelled the exam out
  // over its card ("Spell out OCE here", DGS 2026-10-06) went with the group,
  // so the line's own title is the label read on its own now. Without the
  // skip, the page's first-mention rule left "OCE" alone as the card's title
  // (seen in Chrome, 2026-12-19). The page's walker needs a DOM, which these
  // tests do not have — pinned on the two sides the skip is made of; the
  // browser run (drive-app.mjs) reads the title on the page.
  it('the exam’s line keeps its full name as its title on the page', () => {
    for (const { sc, report } of runs) {
      const line = report.requirements.find((r) => r.id === 'phd.candidacy');
      if (line) assert.equal(line.title, OCE_FULL, sc.name);
    }
    const rule = readFileSync(new URL('../src/ui/first-mention.ts', import.meta.url), 'utf8');
    assert.match(rule, /closest\('details\.glossary, \.group-head, \.req-date \.req-title, /, 'applyFirstMentionRule skips a date line’s title');
    const page = readFileSync(new URL('../src/ui/report.ts', import.meta.url), 'utf8');
    assert.match(page, /class: 'req req-date'[^\n]*\n\s*el\('div', \{ class: 'req-head' \}, el\('h4', \{ class: 'req-title' \}, r\.title\)\),/, 'a date line’s card is .req-date and its title .req-title');
  });
});

describe('the rows the page no longer has', () => {
  it('are no requirement ids, and are in no report', () => {
    assert.deepEqual([...ROWS_REMOVED_2026_12_19].filter((id) => (REQUIREMENT_IDS as readonly string[]).includes(id)), []);
    for (const { sc, report } of runs) {
      for (const r of report.requirements) {
        assert.equal(ROWS_REMOVED_2026_12_19.includes(r.id), false, `${sc.name}: ${r.id}`);
        assert.ok((REQUIREMENT_IDS as readonly string[]).includes(r.id), `${sc.name}: ${r.id} is not a known id`);
      }
    }
  });

  it('every date line’s id is still a requirement id (a saved stamp and the verdict table name it)', () => {
    for (const id of ALL_DATE_LINES) assert.ok((REQUIREMENT_IDS as readonly string[]).includes(id), id);
  });
});

describe('the dates the page stopped reading', () => {
  const strip = (student: Student): Student => {
    const s = structuredClone(student);
    for (const key of UNREAD_MILESTONE_KEYS) delete s.milestones[key];
    if (s.attestations) delete s.attestations.oceConfirmedByDgs;
    return s;
  };
  const carriers = runs.filter(({ sc }) => UNREAD_MILESTONE_KEYS.some((k) => sc.student.milestones[k] !== undefined) || sc.student.attestations?.oceConfirmedByDgs !== undefined);

  it('change nothing: every scenario that carries one reads the same without it', () => {
    assert.ok(carriers.length > 50, `the fixtures keep the older dates (${carriers.length} scenarios)`);
    for (const { sc, rules, report } of carriers) assert.deepEqual(audit(strip(sc.student), rules, sc.today), report, sc.name);
  });

  it('…whatever they hold: a failed research component, a defense before the exam, a submission after the limit', () => {
    const { sc, rules, report } = runs.find((x) => x.sc.name === 'life-phd-ms-along-the-way')!;
    const odd = structuredClone(sc.student);
    Object.assign(odd.milestones, { researchQualifierFailed: '2022-01-10', defensePassed: '2021-09-01', dissertationSubmitted: '2035-01-01', candidacyAdmitted: '2020-01-01', rcrTrainingCompleted: '2040-01-01' });
    odd.attestations = { ...odd.attestations, oceConfirmedByDgs: true };
    assert.deepEqual(audit(odd, rules, sc.today), report);
  });

  it('stay on the record: a file saved before loads with them and saves them back', () => {
    const { sc } = runs.find((x) => x.sc.name === 'life-phd-ms-along-the-way')!;
    const older = structuredClone(sc.student);
    const dates = { researchQualifierPassed: '2022-11-01', researchQualifierFailed: '2022-05-02', candidacyAdmitted: '2024-01-20', rcrTrainingCompleted: '2022-03-04', defensePassed: '2026-04-06', dissertationSubmitted: '2026-04-20', thesisTopicApproved: '2023-02-03', thesisReadersTtt: 'unsure', thesisDefensePassed: '2023-11-07', thesisSubmitted: '2023-11-21', thesisDefenseFailed: '2023-09-12', projectReportAccepted: '2023-12-01' } as const;
    assert.deepEqual(Object.keys(dates).sort(), [...UNREAD_MILESTONE_KEYS].sort(), 'every unread field is in the file');
    Object.assign(older.milestones, dates);
    older.attestations = { ...older.attestations, oceConfirmedByDgs: true };
    // "Save to a file" writes the record as it stands; loading runs validateStudent.
    const refusals: { key: string; text: string; message: string }[] = [];
    const loaded = validateStudent(JSON.parse(JSON.stringify({ savedAt: '2026-11-30T15:00:00.000Z', student: older })), refusals);
    assert.deepEqual(refusals, []);
    for (const [key, value] of Object.entries(dates)) assert.equal(loaded.milestones[key as keyof typeof dates], value, key);
    assert.equal(loaded.attestations?.oceConfirmedByDgs, true);
    // …and the next save holds them still.
    const again = validateStudent(JSON.parse(JSON.stringify({ savedAt: '2026-12-20T15:00:00.000Z', student: loaded })));
    assert.deepEqual(again.milestones, loaded.milestones);
    assert.deepEqual(again.attestations, loaded.attestations);
  });

  it('one that is no date is dropped on load without a word — it has no box to be entered again in', () => {
    const { sc } = runs.find((x) => x.sc.name === 'life-phd-ms-along-the-way')!;
    const bad = structuredClone(sc.student);
    Object.assign(bad.milestones, { defensePassed: '2029-02-31', candidacyPassed: '2029-02-31' });
    const refusals: { key: string; text: string; message: string }[] = [];
    const loaded = validateStudent({ student: JSON.parse(JSON.stringify(bad)) }, refusals);
    assert.equal(loaded.milestones.defensePassed, undefined);
    // The exam's date is still entered, so its refusal is still said — and only its.
    assert.equal(loaded.milestones.candidacyPassed, undefined);
    assert.deepEqual(refusals.map((r) => r.key), ['milestone.candidacyPassed']);
  });
});
