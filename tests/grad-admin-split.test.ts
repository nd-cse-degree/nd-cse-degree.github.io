// One request per errand (DGS 2026-12-19: "For the Grad Admin request button,
// separate them into several buttons. It's not always possible from the
// transcript to infer whether credit has been transferred or the qualifier
// completion has been recorded"). Over every scenario: each request that is
// ready is its own email — its own subject and ask, nothing of another
// errand — written so that a new student can see what is asked, why of this
// reader and what happens next (DGS: "Make it easy for a new PhD student who
// knows nothing about the degree requirements to understand why they are
// sending these to DGS and Grad Admin. Explain what will happen with these
// requests"); every transcript goes with every request (DGS: "students must
// submit all transcripts … whether or not they have submitted these
// transcripts before"); and the doctoral candidacy application, the defense
// and the dissertation are not processed through the app (DGS: "OCE and
// Defense/dissertation do not need to be processed in the app").
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { audit } from '../src/engine/audit.ts';
import { coursesNeedingDgsReview } from '../src/engine/review.ts';
import { termLabel } from '../src/engine/term.ts';
import { actionItems } from '../src/ui/advisor-summary.ts';
import { ATTACH_ALL_THEN } from '../src/ui/copy-dialog.ts';
import { ALL_TRANSCRIPTS_ATTACHED, ATTACH_REMINDER, OFFICIAL_TRANSCRIPT_STEP, STUDENT_LINE, attachAllTranscriptsStep } from '../src/ui/email-html.ts';
import { GRAD_ADMIN_REQUEST_KINDS, type GradAdminRequestKind } from '../src/ui/request-items.ts';
import { nextSteps } from '../src/ui/next-steps.ts';
import { priorStudyLabel, programHistory } from '../src/ui/program-history.ts';
import { buildCombinedReviewRequest, reviewRequestCourses } from '../src/ui/review-request.ts';
import { editablePart, gradAdminAll } from './helpers/grad-admin.ts';
import { allScenarios, buildRules, loadScenario, type ScenarioFile } from './helpers.ts';
import { ndCourse, phdStudent, transferCourse } from './helpers/student.ts';

/** A scenario's requests, with the options the page passes. */
const built = (sc: ScenarioFile) => {
  const rules = buildRules(sc.rules.patch);
  const report = audit(sc.student, rules, sc.today);
  const all = gradAdminAll(report, sc.student, rules, { todayIso: sc.today, entryTerm: termLabel(sc.student.entryTerm), priorStudy: priorStudyLabel(sc.student), gpa: sc.student.gpa, history: programHistory(sc.student) });
  return { rules, report, all };
};
const SUBJECT: Record<GradAdminRequestKind, RegExp> = {
  transfer: /^Credit transfer request \(degree self-check\) — /,
  qualifier: /^Qualifier completion to record \(degree self-check\) — Ph\.D\./,
  masters: /^(?:MSCSE along the way \(degree self-check\) — Ph\.D\.|Master’s candidacy application \(degree self-check\) — M\.S\. in CSE)/,
};
// What an email of one errand never asks for, in the part the student may edit.
const NOT_ITS_ERRAND: Record<GradAdminRequestKind, RegExp> = {
  transfer: /qualif|MSCSE along the way|Master’s Degree Candidacy/i,
  qualifier: /Transfer of Credits|credit transfer|MSCSE along the way|Master’s Degree Candidacy/i,
  masters: /Transfer of Credits|credit transfer|qualif/i,
};
/** The rows of a transfer request's tables of credit still to transfer, cell
 * by cell: university, course, title, credits, ND credits, grade, term, source.
 * (The credit ticked as recorded has a table of its own: "… THE GRADUATE SCHOOL
 * APPROVED — ON MY RECORD, AS I TICKED".) */
const submittedRows = (text: string): string[][] =>
  text
    .split('\n\n')
    .filter((block) => /^TRANSFER CREDIT (?:TO SUBMIT TO|— WAS THE REQUEST SENT TO) [^\n]+\nUniversity\tCourse\t/.test(block))
    .flatMap((block) => block.split('\n').slice(2).map((line) => line.split('\t')));
const scenarios = allScenarios();

describe('one request per errand, over every scenario (DGS 2026-12-19)', () => {
  const seen: Record<GradAdminRequestKind, number> = { transfer: 0, qualifier: 0, masters: 0 };
  let several = 0;
  for (const sc of scenarios) {
    const { all } = built(sc);
    if (all.list.length === 0) continue;
    if (all.list.length > 1) several += 1;
    it(`${sc.name}: ${all.list.map((r) => r.kind).join(' + ')}`, () => {
      // What is ready is what is built, in button order, and the chip counts it.
      assert.deepEqual(all.list.map((r) => r.kind), GRAD_ADMIN_REQUEST_KINDS.filter((k) => all.items.ready[k]));
      assert.equal(all.items.count, all.list.length);
      assert.equal(new Set(all.list.map((r) => r.subject)).size, all.list.length, 'each its own subject');
      for (const r of all.list) {
        seen[r.kind] += 1;
        assert.match(r.subject, SUBJECT[r.kind], r.kind);
        const top = editablePart(r.text);
        // The skeleton: the reminder to the student (DGS 2026-12-27), the
        // student line, what is asked — one sentence, no why or what happens
        // next (DGS 2026-12-26) — what is attached, the sign-off. No list of
        // actions (DGS 2026-12-28: "Grad Admin knows what to do anyway").
        assert.ok(top.startsWith(`${ATTACH_REMINDER}\n\nSubject: ${r.subject}\n\nDear Grad Admin,\n\n${STUDENT_LINE}\n\nI `), `${r.kind}: ${top.slice(0, 500)}`);
        const paragraphs = top.split('\n\n').slice(1);
        assert.match(paragraphs[3] ?? '', /^I (?:am asking you to|would like to) [^\n]+\.$/, r.kind);
        assert.doesNotMatch(top, /Why I am writing to you|What happens next/, r.kind);
        // Every transcript with every request, the current Notre Dame one included.
        assert.ok((paragraphs[4] ?? '').startsWith(ALL_TRANSCRIPTS_ATTACHED), `${r.kind}: ${paragraphs[4]}`);
        assert.ok(r.html.includes(`<p><strong>${ALL_TRANSCRIPTS_ATTACHED.replace(/&/g, '&amp;')}`), `${r.kind}: the transcripts line in bold`);
        assert.deepEqual(paragraphs.slice(5), ['Thank you!', ''], `${r.kind}: the sign-off follows what is attached`);
        assert.doesNotMatch(r.text, /ACTION REQUESTED|^\d+\. /im, r.kind);
        assert.doesNotMatch(r.html, /Action requested|<ol/i, r.kind);
        // The credits it asks to transfer are its own table's, added up (DGS
        // 2026-12-28: "just state how many credits are requested to be
        // transferred").
        if (r.kind === 'transfer') {
          const asked = Number(/ transfer (?:of )?(\d+(?:\.\d+)?) (?:Notre Dame )?credits? from the courses? listed below /.exec(paragraphs[3] ?? '')?.[1]);
          const cells = submittedRows(r.text).map((row) => Number(/^\d+(?:\.\d+)?/.exec(row[4] ?? '')?.[0]));
          assert.ok(cells.length > 0 && cells.every((n) => n > 0), JSON.stringify(cells));
          assert.ok(Math.abs(asked - cells.reduce((sum, n) => sum + n, 0)) <= 0.005 * cells.length + 1e-9, `${paragraphs[3]} — the table: ${cells.join(' + ')}`);
          assert.equal(/ from the course listed below /.test(paragraphs[3] ?? ''), cells.length === 1, paragraphs[3] ?? '');
        }
        assert.doesNotMatch(top, NOT_ITS_ERRAND[r.kind], r.kind);
        // Not processed through the app: the doctoral candidacy application,
        // the defense, the dissertation (a course title below the line may say "dissertation").
        assert.doesNotMatch(r.text, /Doctoral Candidacy/i, r.kind);
        assert.doesNotMatch(top, /dissertation|defense/i, r.kind);
        // Below the line: its own evidence and the record's facts — never
        // the whole standing or the milestone dates (until 2026-12-19).
        const below = r.text.slice(top.length);
        assert.match(below, /\nABOUT THIS RECORD\n- Program: [^\n]+\n/, r.kind);
        assert.doesNotMatch(below, /MY STANDING, REQUIREMENT BY REQUIREMENT|MILESTONE DATES, FOR THE RECORD/, r.kind);
        // No handbook section (DGS 2026-10-28) and never the word "audit" (the saved file's name aside).
        assert.doesNotMatch(r.text, /§/, r.kind);
        assert.doesNotMatch(r.html, /§/, r.kind);
        assert.ok(!/audit/i.test(r.text.replace(/cse-degree-audit-\w+\.json/g, '')), `${r.kind}: never "audit"`);
        assert.ok(!/audit/i.test(r.html.replace(/cse-degree-audit-\w+\.json/g, '')), `${r.kind}: never "audit" (HTML)`);
      }
    });
  }
  it('the scenarios cover each request, and records with more than one', () => {
    for (const k of GRAD_ADMIN_REQUEST_KINDS) assert.ok(seen[k] > 0, `${k}: ${seen[k]}`);
    assert.ok(several > 0);
  });
});

// DGS 2026-12-28: "Instead, just state how many credits are requested to be
// transferred. Include that in 'I am asking you to start the transfer of the
// courses listed below to my Notre Dame record, so that they count toward my
// Ph.D.' this sentence."
describe('the credit transfer request states its credits in its one sentence', () => {
  const ask = (all: ReturnType<typeof built>['all']): string => /\n\n(I am asking you to [^\n]+)\n\nAttached: /.exec(all.requests.transfer!.text)?.[1] ?? '';
  const askOf = (name: string): string => ask(built(loadScenario(name)).all);
  it('several courses, their credits added up; one course', () => {
    assert.equal(askOf('phd-along-the-way-noncse-transfers'), 'I am asking you to start the transfer of 9 credits from the courses listed below to my Notre Dame record, so that they count toward my Ph.D.');
    assert.equal(askOf('phd-transfer-awaits-graduate-school'), 'I am asking you to start the transfer of 3 credits from the course listed below to my Notre Dame record, so that they count toward my Ph.D.');
    assert.equal(askOf('mscse-regular-credits-met-if-graduate-school-approves'), 'I am asking you to start the transfer of 6 credits from the courses listed below to my Notre Dame record, so that they count toward my MSCSE.');
  });
  it('a course a cap cuts gives the part that transfers, not all its credits', () => {
    // 3 + 3 + 4 + 4 + 1 of 4: the non-CSE nine admits one credit of the last.
    assert.match(askOf('phd-transfer-card-names-ticked-and-partial'), / the transfer of 15 credits from the courses listed below /);
  });
  it('credits converted to Notre Dame’s are the Notre Dame credits, and say so', () => {
    // 1.98 + 2.64 + 2.64 + 1.74 of quarter hours; 3 + 3 of two half units.
    assert.match(askOf('mscse-quarter-transfers-add-up-to-thirty'), / the transfer of 9 Notre Dame credits from the courses listed below /);
    assert.match(askOf('phd-masters-credit-factor-grade-scale'), / the transfer of 6 Notre Dame credits from the courses listed below /);
  });
  it('a course already ticked as recorded is not counted again', () => {
    const { all } = built(loadScenario('phd-transfer-ticked-before-a-later-course'));
    assert.deepEqual(all.items.transfers.map((t) => [t.credits, t.recorded === true]), [[4, false], [4, true]]);
    assert.match(ask(all), / the transfer of 4 credits from the course listed below /);
  });
  it('one credit reads in the singular', () => {
    const rules = buildRules({ external: [{ university: 'PURDUE UNIVERSITY', course_id: 'CS 59100', course_title: 'Systems Seminar', transferable_PhD: 'yes', transferable_MSCSE: 'yes', is_cse: 'yes', credit_system: 'semester' }] });
    const student = phdStudent({
      entryTerm: { season: 'fall', year: 2024 }, priorMs: 'completed', bachelorsAwarded: { season: 'spring', year: 2021 },
      background: { bachelors: 'elsewhere', graduate: 'elsewhere', samePlace: false, finished: true },
      courses: [transferCourse('CS 59100', 'Systems Seminar', { credits: 1, term: { season: 'fall', year: 2022 }, degreeLevel: 'masters', institution: 'Purdue University' }), ndCourse('CSE 60641', { term: { season: 'fall', year: 2024 } })],
    });
    const all = gradAdminAll(audit(student, rules, '2025-03-01'), student, rules, { todayIso: '2025-03-01', entryTerm: 'Fall 2024', priorStudy: 'x' });
    assert.equal(ask(all), 'I am asking you to start the transfer of 1 credit from the course listed below to my Notre Dame record, so that it counts toward my Ph.D.');
  });
});

describe('a record with all three errands sends three independent emails', () => {
  const sc = loadScenario('phd-along-the-way-noncse-transfers');
  const { report, all } = built(sc);
  it('three requests, three subjects, three next steps — one per button', () => {
    assert.deepEqual(all.list.map((r) => r.kind), ['transfer', 'qualifier', 'masters']);
    assert.equal(all.items.count, 3);
    const toSubmit = all.items.transfers.filter((t) => t.recorded !== true).length;
    const steps = nextSteps({ report, student: sc.student, review: { unlisted: 0, caseByCase: 0 }, firstSemesterDone: true, requests: { transfer: toSubmit, qualifier: all.items.ready.qualifier, masters: all.items.ready.masters } }).filter((s) => s.href === '#grad-admin');
    // (The master's step is the candidacy application's while that is due — the award needs it first — and the award's own after.)
    assert.equal(all.items.msCandidacyDue, true);
    assert.deepEqual(steps.map((s) => s.key), ['transfer.send', 'qualifier.send', 'ms-candidacy']);
    assert.match(steps[0]!.text, /^Send the credit transfer request \(\d+ courses?\) — the Grad Admin submits it to the Graduate School\.$/);
  });
  it('none carries another’s evidence', () => {
    const [transfer, qualifier, masters] = all.list.map((r) => r.text);
    assert.match(transfer!, /\nTRANSFER CREDIT TO SUBMIT TO THE GRADUATE SCHOOL — /);
    assert.doesNotMatch(transfer!, /COURSES THAT COMPLETE THE QUALIFIER|COURSES COUNTED SO FAR|\[MET\]/);
    assert.match(qualifier!, /\nCOURSES THAT COMPLETE THE QUALIFIER’S COURSE COMPONENTS\n/);
    assert.doesNotMatch(qualifier!, /TRANSFER CREDIT TO SUBMIT|COURSES COUNTED SO FAR|MSCSE awarded along the way/);
    assert.match(masters!, /\nCOURSES COUNTED SO FAR\n/);
    assert.doesNotMatch(masters!, /TRANSFER CREDIT TO SUBMIT|COURSES THAT COMPLETE THE QUALIFIER/);
  });
});

describe('the doctoral candidacy application is not sent through the app', () => {
  it('no request, card line or Grad Admin to-do names it, in any scenario', () => {
    for (const sc of scenarios) {
      const { report, all } = built(sc);
      assert.equal('candidacyApplicationDue' in all.items, false, sc.name);
      assert.ok(!all.lines.some((t) => /Doctoral Candidacy/i.test(t)), sc.name);
      assert.ok(!actionItems(report).gradAdmin.some((t) => /Doctoral Candidacy/i.test(t)), `${sc.name}: ${JSON.stringify(actionItems(report).gradAdmin)}`);
    }
  });
});

describe('the review request opens with the ask alone, over every scenario (DGS 2026-12-26)', () => {
  let withCourses = 0;
  for (const sc of scenarios) {
    const rules = buildRules(sc.rules.patch);
    const pending = coursesNeedingDgsReview(sc.student, rules, sc.today);
    if (pending.length === 0) continue;
    withCourses += 1;
    it(sc.name, () => {
      const decider = sc.student.program === 'mscse' ? 'ADGS' : 'DGS';
      const { nd, external } = reviewRequestCourses(pending, () => 'Master’s');
      const prior = priorStudyLabel(sc.student);
      const r = buildCombinedReviewRequest({ priorStudy: prior, nd, external, history: programHistory(sc.student), decider });
      const top = editablePart(r.text);
      assert.ok(top.startsWith(`${ATTACH_REMINDER}\n\nSubject: ${r.subject}\n\n`), top.slice(0, 400));
      const paragraphs = top.split('\n\n').slice(1);
      assert.equal(paragraphs[1], `Dear ${decider},`);
      assert.equal(paragraphs[2], STUDENT_LINE);
      assert.match(paragraphs[3] ?? '', new RegExp(`^I am asking you to decide whether the courses? listed below can count toward my ${decider === 'ADGS' ? 'MSCSE' : 'Ph\\.D'}\\.$`));
      assert.ok((paragraphs[4] ?? '').startsWith(`${ALL_TRANSCRIPTS_ATTACHED}.`), String(paragraphs[4]));
      assert.doesNotMatch(top, /Why I am asking|What happens next|Prior graduate study/);
      // Prior graduate study is the first thing below the marker line.
      const below = r.text.slice(r.text.indexOf('(DO NOT MODIFY ANYTHING BELOW THIS LINE)\n\n') + '(DO NOT MODIFY ANYTHING BELOW THIS LINE)\n\n'.length);
      assert.ok(below.startsWith(`Prior graduate study: ${prior}`), below.slice(0, 80));
      // A is its line alone, whatever it stands for (DGS 2026-12-28): B, or the thanks, comes next.
      const hasA = /\nA\. Decide in the course rules — no reply needed\.\n(?:B\. |\nThank you!)/.test(top);
      assert.equal(hasA, top.includes('Decide in the course rules'));
      const hasB = top.includes('\nB. Decide for my record — please reply:\n');
      assert.ok(hasA || hasB, 'at least one of the two');
      // …and nothing is lost by it: every course, and all that is open on it, is below the line.
      for (const c of [...nd, ...external]) for (const d of c.ask?.decide ?? []) assert.ok(below.replaceAll('Oral Candidacy Exam (OCE)', 'OCE').includes(d.replaceAll('Oral Candidacy Exam (OCE)', 'OCE')), `${c.courseId}: ${d}`);
      assert.ok(!/audit/i.test(r.text), 'never "audit"');
    });
  }
  it('…and many scenarios have one', () => assert.ok(withCourses > 20, String(withCourses)));
});

describe('every message to the DGS or the Grad Admin opens with a reminder to the student (DGS 2026-12-27)', () => {
  const sc = loadScenario('phd-along-the-way-noncse-transfers');
  const pending = coursesNeedingDgsReview(sc.student, buildRules(sc.rules.patch), sc.today);
  const { nd, external } = reviewRequestCourses(pending, () => 'Master’s');
  const review = { kind: 'review', ...buildCombinedReviewRequest({ priorStudy: priorStudyLabel(sc.student), nd, external, history: programHistory(sc.student), decider: 'DGS' }) };
  const noteOnly = { kind: 'review of a note', ...buildCombinedReviewRequest({ priorStudy: priorStudyLabel(sc.student), nd: [], external: [], notes: ['an invented note'], decider: 'ADGS' }) };

  it('the reminder, word for word: all three kinds of transcript, even if sent before, and to delete the line', () => {
    assert.equal(ATTACH_REMINDER, '[BEFORE YOU SEND: attach ALL your transcripts as PDFs — previous undergraduate, previous graduate, and current Notre Dame — even if you have sent them before. Then delete this line.]');
  });
  it('is the first line of the review request and of each Grad Admin request, in the part the student may edit, once', () => {
    const messages = [review, noteOnly, ...built(sc).all.list];
    assert.deepEqual(messages.map((m) => m.kind), ['review', 'review of a note', 'transfer', 'qualifier', 'masters']);
    for (const m of messages) {
      assert.ok(m.text.startsWith(`${ATTACH_REMINDER}\n\nSubject: ${m.subject}\n\nDear `), `${m.kind}: ${m.text.slice(0, 300)}`);
      assert.ok(editablePart(m.text).includes(ATTACH_REMINDER), m.kind);
      for (const flavour of [m.text, m.html]) assert.equal(flavour.split('BEFORE YOU SEND').length, 2, m.kind);
      // Marked on the words themselves, so the mark goes with them when the student deletes the line.
      assert.match(m.html, /^(?:<div[^>]*>)?<p><strong style="background:#ffe3c9;color:#8a3a00">\[BEFORE YOU SEND: [^<]+\]<\/strong><\/p><p>Subject: /, m.kind);
      // The line to the reader says what is attached, and leaves the list of them to the reminder.
      assert.match(m.text, /\n\nAttached: all my transcripts \(PDF\)(?:\.|; the official transcripts go directly from each university’s registrar to the Graduate School\.)\n/, m.kind);
    }
  });
});

describe('every request’s popup marks the transcripts step (DGS 2026-12-19)', () => {
  it('the step, word for word: all of them, the current Notre Dame one too, even if sent before', () => {
    assert.equal(
      attachAllTranscriptsStep('the DGS reviews'),
      'Attach ALL your transcripts as PDFs — your current Notre Dame transcript and every earlier one, undergraduate and graduate — even if you have sent them before: the DGS reviews this request against them.',
    );
    assert.equal(attachAllTranscriptsStep('the Grad Admin and the ADGS review'), 'Attach ALL your transcripts as PDFs — your current Notre Dame transcript and every earlier one, undergraduate and graduate — even if you have sent them before: the Grad Admin and the ADGS review this request against them.');
    assert.equal(OFFICIAL_TRANSCRIPT_STEP, 'The official transcript is separate: each university’s registrar must send it directly to the Graduate School, which cannot officially approve anything without it.');
    assert.equal(ATTACH_ALL_THEN, 'Then attach ALL your transcript PDFs — your current Notre Dame transcript and every earlier one — and send.');
  });
  // The page has no node-side DOM: read from the source, as simulation.test.ts does. The browser drivers check the dialog itself.
  it('the review dialog and each Grad Admin dialog pass it marked; the advisor summary’s asks for none (W-CL878)', () => {
    const emails = readFileSync(new URL('../src/ui/request-emails.ts', import.meta.url), 'utf8'); // the buttons' messages, out of request-cards.ts since 2026-12-24
    assert.equal((emails.match(/\{ text: attachAllTranscriptsStep\(`[^`]*`\), highlight: true \}/g) ?? []).length, 2, 'the review card’s dialog, and the one the three Grad Admin buttons share');
    assert.equal((emails.match(/attachTranscripts: true/g) ?? []).length, 2);
    const cards = readFileSync(new URL('../src/ui/request-cards.ts', import.meta.url), 'utf8');
    assert.match(cards, /'data-key': key \}/, 'one button per request, keyed gradadmin.<kind>');
    const app = readFileSync(new URL('../src/ui/app.ts', import.meta.url), 'utf8');
    assert.match(app, /attachTranscripts: false/);
    assert.doesNotMatch(app, /attachAllTranscriptsStep/);
    const dialog = readFileSync(new URL('../src/ui/copy-dialog.ts', import.meta.url), 'utf8');
    assert.match(dialog, /step\.highlight \? \{ class: 'copy-must' \} : \{\}/);
    const css = readFileSync(new URL('../src/style-app.css', import.meta.url), 'utf8');
    assert.match(css, /\.copy-check \.copy-steps li\.copy-must \{/);
  });
});
