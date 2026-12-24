// One request per errand (DGS 2026-12-19: "For the Grad Admin request button,
// separate them into several buttons. It's not always possible from the
// transcript to infer whether credit has been transferred or the qualifier
// completion has been recorded"). Over every scenario: each request that is
// ready is its own email — its own subject and actions, nothing of another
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
import { ALL_TRANSCRIPTS_ATTACHED, OFFICIAL_TRANSCRIPT_STEP, STUDENT_LINE, attachAllTranscriptsStep } from '../src/ui/email-html.ts';
import { GRAD_ADMIN_REQUEST_KINDS, type GradAdminRequestKind } from '../src/ui/grad-admin-request.ts';
import { nextSteps } from '../src/ui/next-steps.ts';
import { priorStudyLabel, programHistory } from '../src/ui/program-history.ts';
import { buildCombinedReviewRequest, reviewRequestCourses } from '../src/ui/review-request.ts';
import { editablePart, gradAdminAll } from './helpers/grad-admin.ts';
import { allScenarios, buildRules, loadScenario, type ScenarioFile } from './helpers.ts';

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
        // The skeleton: the student line, what is asked, why of this reader,
        // what happens next, what is attached, the numbered actions, the sign-off.
        assert.ok(top.startsWith(`Subject: ${r.subject}\n\nDear Grad Admin,\n\n${STUDENT_LINE}\n\nI `), `${r.kind}: ${top.slice(0, 300)}`);
        const paragraphs = top.split('\n\n');
        assert.match(paragraphs[3] ?? '', /^I (?:am asking you to|would like to) [^\n]+\.$/, r.kind);
        assert.match(paragraphs[4] ?? '', /^Why I am writing to you: [^\n]+\.$/, r.kind);
        assert.match(paragraphs[5] ?? '', /^What happens next: [^\n]+\.$/, r.kind);
        // Every transcript with every request, the current Notre Dame one included.
        assert.ok((paragraphs[6] ?? '').startsWith(ALL_TRANSCRIPTS_ATTACHED), `${r.kind}: ${paragraphs[6]}`);
        assert.ok(r.html.includes(`<p><strong>${ALL_TRANSCRIPTS_ATTACHED.replace(/&/g, '&amp;')}`), `${r.kind}: the transcripts line in bold`);
        // Its own actions, numbered from 1, and no other errand's.
        const actions = (/\nACTION REQUESTED\n((?:\d+\. [^\n]+\n)+)\nThank you!\n\n$/.exec(top)?.[1] ?? '').trimEnd().split('\n');
        assert.equal(actions.length, all.items.actions[r.kind].length, `${r.kind}: ${JSON.stringify(actions)}`);
        actions.forEach((a, i) => assert.ok(a.startsWith(`${i + 1}. `), a));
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
      assert.ok(![...all.actions, ...all.lines].some((t) => /Doctoral Candidacy/i.test(t)), sc.name);
      assert.ok(!actionItems(report).gradAdmin.some((t) => /Doctoral Candidacy/i.test(t)), `${sc.name}: ${JSON.stringify(actionItems(report).gradAdmin)}`);
    }
  });
});

describe('the review request opens in a new student’s words, over every scenario', () => {
  let withCourses = 0;
  for (const sc of scenarios) {
    const rules = buildRules(sc.rules.patch);
    const pending = coursesNeedingDgsReview(sc.student, rules, sc.today);
    if (pending.length === 0) continue;
    withCourses += 1;
    it(sc.name, () => {
      const decider = sc.student.program === 'mscse' ? 'ADGS' : 'DGS';
      const { nd, external } = reviewRequestCourses(pending, () => 'Master’s');
      const r = buildCombinedReviewRequest({ priorStudy: priorStudyLabel(sc.student), nd, external, history: programHistory(sc.student), decider, transfers: pending.some((p) => p.decidesTransfer === true) });
      const top = editablePart(r.text);
      const paragraphs = top.split('\n\n');
      assert.equal(paragraphs[1], `Dear ${decider},`);
      assert.equal(paragraphs[2], STUDENT_LINE);
      assert.match(paragraphs[3] ?? '', new RegExp(`^I am asking you to decide whether the courses? listed below can count toward my ${decider === 'ADGS' ? 'MSCSE' : 'Ph\\.D'}\\.$`));
      assert.match(paragraphs[4] ?? '', /^Why I am asking: the degree self-check counts a course only once the department has decided how it counts\. (?:This course has|These courses have) no decision yet, so the self-check leaves (?:it|them) out\.$/);
      assert.match(paragraphs[5] ?? '', /^What happens next: you decide (?:the|each) course\. [^\n]+\.$/);
      assert.ok((paragraphs[6] ?? '').startsWith(`${ALL_TRANSCRIPTS_ATTACHED}.\n`), String(paragraphs[6]));
      // A list is named in the opening only when the request has both.
      const hasA = top.includes('\nA. Decide in the course rules — no reply needed:\n');
      const hasB = top.includes('\nB. Decide for my record — please reply:\n');
      assert.ok(hasA || hasB, 'at least one list');
      assert.equal(/For list A .* For list B /.test(paragraphs[5]!), hasA && hasB);
      // The Grad Admin is named only where an approval makes a transfer.
      assert.equal(/I ask the Grad Admin to transfer its credit\.$/.test(paragraphs[5]!), pending.some((p) => p.decidesTransfer === true));
      assert.ok(!/audit/i.test(r.text), 'never "audit"');
    });
  }
  it('…and many scenarios have one', () => assert.ok(withCourses > 20, String(withCourses)));
});

describe('every request’s popup marks the transcripts step (DGS 2026-12-19)', () => {
  it('the step, word for word: all of them, the current Notre Dame one too, even if sent before', () => {
    assert.equal(
      attachAllTranscriptsStep('the DGS reviews'),
      'Attach ALL your transcripts as PDFs — your current Notre Dame transcript and every earlier one, undergraduate and graduate — even if you have sent them before: the DGS reviews this request against them.',
    );
    assert.equal(attachAllTranscriptsStep('the Grad Admin and the ADGS review'), 'Attach ALL your transcripts as PDFs — your current Notre Dame transcript and every earlier one, undergraduate and graduate — even if you have sent them before: the Grad Admin and the ADGS review this request against them.');
    assert.equal(OFFICIAL_TRANSCRIPT_STEP, 'The official transcript is separate: each university’s registrar sends it directly to the Graduate School.');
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
