// The page's own form stays on the page (policy review round 3, P3-emails-4;
// DGS 2026-10-07: "apply the suggested handling"): "enter the date under
// Milestones" was copied into the advisor's email from the master's
// candidacy step, the thesis readers, the thesis submission and the ethics
// training. The instruction is cut and the fact kept.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { audit } from '../src/engine/audit.ts';
import { ATTACH_REMINDER } from '../src/ui/email-html.ts';
import { actionItems, advisorSummary, whyFor } from '../src/ui/advisor-summary.ts';
import { allScenarios, buildRules } from './helpers.ts';

describe('the advisor email never says “under Milestones” (P3-emails-4)', () => {
  it('no scenario’s advisor email does', () => {
    for (const sc of allScenarios()) {
      const rules = buildRules(sc.rules.patch);
      const report = audit(sc.student, rules, sc.today);
      const { text } = advisorSummary(report, { todayIso: sc.today, entryTerm: 'Fall 2026', priorStudy: 'None' });
      assert.doesNotMatch(text, /under Milestones/i, `${sc.name}: ${text.match(/.{0,80}under Milestones.{0,40}/i)?.[0]}`);
    }
  });
  it('a fact before the instruction is kept', () => {
    // An invented row (no requirement has this id): the re-voicing is what is checked.
    const row = {
      id: 'example.row',
      group: 'Example',
      title: 'An example requirement',
      status: 'unmet' as const,
      detail: '',
      detailParts: ['Not yet', { note: 'A condition of admission to candidacy (DGS Handbook §3.22.3); enter the date under Milestones once all are done' }],
      citation: { section: 'DGS Handbook §3.22.3', quote: '' },
    };
    assert.equal(whyFor(row), 'Not yet. A condition of admission to candidacy (DGS Handbook §3.22.3).');
    const advisor = { ...row, id: 'shared.advisor', detailParts: ['No advisor entered', { note: 'Enter your advisor under Milestones. A student who is not under the supervision of a faculty advisor may be subject to dismissal from the program (§2.3)' }] };
    assert.equal(whyFor(advisor), 'No advisor entered. A student who is not under the supervision of a faculty advisor may be subject to dismissal from the program (§2.3).');
  });
  // The thesis topic's items (student: propose it; advisor: approve it) went
  // on 2026-12-19 with the thesis rows — the thesis is a date the page shows
  // and does not check, and a date line gives no one a to-do.
  it('an MSCSE thesis record: no to-do about the thesis topic, the readers, the defense or the submission, for anyone', () => {
    const theses = allScenarios().filter((x) => x.student.program === 'mscse' && x.student.msOption === 'thesis');
    assert.ok(theses.length >= 3, 'thesis-option scenarios, with the topic open and approved');
    assert.ok(theses.some((x) => !x.student.milestones.thesisTopicApproved) && theses.some((x) => x.student.milestones.thesisTopicApproved || x.student.milestones.thesisDefensePassed), 'with and without the older dates');
    for (const sc of theses) {
      const todo = actionItems(audit(sc.student, buildRules(sc.rules.patch), sc.today));
      for (const item of [...todo.student, ...todo.advisor, ...todo.dgs, ...todo.gradAdmin]) assert.doesNotMatch(item, /thesis topic|readers?\b|defen[sc]e|submit my thesis|thesis (?:is|was) submitted/i, `${sc.name}: ${item}`);
    }
  });
});

// emails-6 (round 5, 2026-10-14; DGS 2026-12-04 “Drop the page steps”): the
// first-person rewrite turned “… under Your standing” into “… under My
// standing”, a section no page has — and the step itself is the student's, on
// the page, no news to the advisor. Every section is the page's form now.
describe('the emails carry no page step under any section (emails-6)', () => {
  // A page card or the review request is the page's too (red-team RT-187/188, 2026-12-10).
  const PAGE_STEP = /\bunder (?:Milestones|Your standing|My standing|Coursework|Full-time terms|Special situations)\b|\bTranscripts card\b|\bsend the review request\b/i;
  it('no scenario’s advisor email or Grad Admin request does', async () => {
    const { gradAdminAll } = await import('./helpers/grad-admin.ts'); // the requests that are ready, joined
    for (const sc of allScenarios()) {
      const rules = buildRules(sc.rules.patch);
      const report = audit(sc.student, rules, sc.today);
      const opts = { todayIso: sc.today, entryTerm: 'Fall 2026', priorStudy: 'None' };
      for (const text of [advisorSummary(report, opts).text, gradAdminAll(report, sc.student, rules, opts).text]) {
        assert.doesNotMatch(text, PAGE_STEP, `${sc.name}: ${text.match(new RegExp(`.{0,80}(?:${PAGE_STEP.source}).{0,40}`, 'i'))?.[0]}`);
      }
    }
  });
  const row = (note: string) => ({
    id: 'shared.goodStanding', group: 'Standing', title: 'Good standing', status: 'unmet' as const, detail: '',
    detailParts: ['On probation', { note }], citation: { section: 'Academic Code §5.7.1', quote: '' },
  });
  it('a clause naming the section is cut and the fact kept, with its citation', () => {
    assert.equal(
      whyFor(row('You return to good standing the semester after the letter’s stipulations are met (Academic Code §5.7.2); once the ADGS confirms it, clear the probation date under Your standing')),
      'On probation. I return to good standing the semester after the letter’s stipulations are met (Academic Code §5.7.2).',
    );
    assert.equal(whyFor(row('Cumulative GPA 35.00 is outside the 0.00–4.00 range, so it cannot be checked — correct it under Coursework')), 'On probation. Cumulative GPA 35.00 is outside the 0.00–4.00 range, so it cannot be checked.');
    assert.equal(
      whyFor(row('not counted yet — dated before Fall 2023, and this record knows only that your bachelor’s degree was awarded before then; set the semester it was awarded, under Your standing (§5.2)')),
      'On probation. Not counted yet — dated before Fall 2023, and this record knows only that my bachelor’s degree was awarded before then (§5.2).',
    );
    assert.equal(
      whyFor(row('A semester counts once the courses you entered for it add up to 9 credits (§2.1.2); if you were full-time on research, tick that semester under Your standing (Full-time terms)')),
      'On probation. A semester counts once the courses I entered for it add up to 9 credits (§2.1.2).',
    );
  });
  it('an instruction leading into a fact leaves the fact', () => {
    assert.equal(
      whyFor(row('Enter which semester your medical leave was under Your standing: only a medical leave before the end of your eighth semester, or an accommodation for a birth or adoption in or before it, moves this deadline, so until then it is not counted here')),
      'On probation. Not entered yet: which semester my medical leave was. Only a medical leave before the end of my eighth semester, or an accommodation for a birth or adoption in or before it, moves this deadline, so until then it is not counted.',
    );
    assert.equal(
      whyFor(row('not counted yet — set the semester your bachelor’s degree was awarded, under Your standing: your Notre Dame MSCSE’s courses count toward the Ph.D.')),
      'On probation. Not counted yet — my Notre Dame MSCSE’s courses count toward the Ph.D.',
    );
  });
  it('what “Once …, answer under Milestones …” leaves is dropped, not sent as a fragment', () => {
    assert.equal(whyFor(row('Once your two readers are nominated, answer under Milestones whether both are tenured or tenure-track')), 'On probation.');
  });
  it('a review item’s reason loses its step too', () => {
    const sc = allScenarios().find((x) => x.name === 'mscse-4plus1-gr-row-admitted-after-bachelors')!;
    const todo = actionItems(audit(sc.student, buildRules(sc.rules.patch), sc.today));
    const item = todo.dgs.find((t) => t.startsWith('Decide on CSE 60641'));
    assert.ok(item?.endsWith('is after my bachelor’s degree (Spring 2026); the ADGS confirms.'), String(item));
  });
  it('the section keeps its name if a step ever gets through', async () => {
    const { firstPerson } = await import('../src/ui/email-why.ts');
    assert.equal(firstPerson('your term, under Your standing, is set'), 'my term, under Your standing, is set');
  });
});

// RT-315 (red-team, 2026-12-10): the Ph.D. qualifier row's “One card per part
// below” is the page describing its own cards; the email has none (trim
// review P-40). The Grad Admin request already left it out (factsOnly).
describe('the advisor email names no card of the page (RT-315)', () => {
  it('no scenario’s advisor email says “One card per part below”', () => {
    let phd = 0;
    for (const sc of allScenarios()) {
      if (sc.student.program !== 'phd') continue;
      phd++;
      const report = audit(sc.student, buildRules(sc.rules.patch), sc.today);
      const { text, html } = advisorSummary(report, { todayIso: sc.today, entryTerm: 'Fall 2026', priorStudy: 'None' });
      assert.doesNotMatch(text, /card per part/i, sc.name);
      assert.doesNotMatch(html, /card per part/i, sc.name);
    }
    assert.ok(phd > 100, `Ph.D. scenarios: ${phd}`);
  });
});

// RT-316 (red-team, 2026-12-10): the advisor summary printed three cap rows'
// titles with the page's "your" ("At most 6 credits shared with your
// bachelor’s degree") in a message the student writes; the Grad Admin request
// had the page's "your" in a deadline label and a credits cell. The emails
// are in the student's voice (round 5 item 27, DGS 2026-10-14).
describe('the student’s emails never say “your” of the student (RT-316)', () => {
  // The two placeholders speak TO the student: the line to fill in, and the reminder to delete (DGS 2026-12-27).
  const yours = (text: string): string[] =>
    text
      .replaceAll(ATTACH_REMINDER, '')
      .replace(/\[your name, netID and NDID\]/g, '')
      .replace(/“[^”]*”/g, '“…”')
      .split('\n')
      .filter((l) => /\byour\b/i.test(l));
  it('the three cap titles read “my”', async () => {
    const { loadScenario } = await import('./helpers.ts');
    const want: [string, RegExp][] = [
      ['mscse-shared-with-bs', /At most 6 credits shared with my bachelor’s degree/],
      ['phd-bs-nd-double-count-cap', /At most 6 credits counted toward two degrees \(my bachelor’s and the Ph\.D\.\)/],
      ['mscse-dual-degree-shared-nine', /At most 9 credits shared with my other degree/],
    ];
    for (const [name, re] of want) {
      const sc = loadScenario(name);
      const { text, html } = advisorSummary(audit(sc.student, buildRules(sc.rules.patch), sc.today), { todayIso: sc.today, entryTerm: 'Fall 2026', priorStudy: 'None' });
      assert.match(text, re, name);
      assert.match(html, re, name);
    }
  });
  it('no scenario’s advisor email or Grad Admin request says “your”', async () => {
    const { gradAdminAll } = await import('./helpers/grad-admin.ts'); // the requests that are ready, joined
    for (const sc of allScenarios()) {
      const rules = buildRules(sc.rules.patch);
      const report = audit(sc.student, rules, sc.today);
      const opts = { todayIso: sc.today, entryTerm: 'Fall 2026', priorStudy: 'None' };
      for (const text of [advisorSummary(report, opts).text, gradAdminAll(report, sc.student, rules, opts).text]) {
        assert.deepEqual(yours(text), [], sc.name);
      }
    }
  });
});

// RT-187 follow-up (2026-12-11): a card step's sentence another clause follows
// after a ";" — a 40000-level course both "outside the 4+1" and "counted
// toward the bachelor's" read the step in its Why.
it('a card step’s sentence followed by a “;” clause goes, and the clause stays', async () => {
  const { withoutPageForm } = await import('../src/ui/email-why.ts');
  assert.equal(
    withoutPageForm('taken as an undergraduate outside the Integrated 4+1 program — only with the program’s advance approval; the DGS decides. If you were in the 4+1, say so in the earlier-degrees questions in the Transcripts card; the Graduate School’s answer allows the sharing — the DGS confirms'),
    'taken as an undergraduate outside the Integrated 4+1 program — only with the program’s advance approval; the DGS decides; the Graduate School’s answer allows the sharing — the DGS confirms',
  );
});
