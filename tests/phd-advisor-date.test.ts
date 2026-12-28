// The date an advisor was identified is the MSCSE's only (DGS 2026-12-28, with a
// picture of the box on the Ph.D. tab: "Let's get rid of this for PhD tab. It's
// important for MS, but not for PhD. They are flagged much earlier independently
// from this app or the transcript."). CSE §2.3 dates it for the M.S. — "expected
// to identify a thesis or project advisor by the end of their first semester" —
// and gives the Ph.D. no date. The Ph.D.'s advisor row stays (DGS 2026-12-19:
// "TTT is important"): the name and the tenure question decide it. A date an
// older record holds changes nothing there, is printed nowhere, and is kept.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { audit } from '../src/engine/audit.ts';
import { milestoneIsRead, type Student } from '../src/engine/types.ts';
import { advisorSummary } from '../src/ui/advisor-summary.ts';
import { nextSteps } from '../src/ui/next-steps.ts';
import { sourcesLine } from '../src/ui/provenance.ts';
import { type Refusal, validateStudent } from '../src/ui/state.ts';
import { allScenarios, buildRules } from './helpers.ts';
import { gradAdminAll } from './helpers/grad-admin.ts';
import { ndCourse, phdStudent } from './helpers/student.ts';

const rules = buildRules();
const TODAY = '2026-12-28';
const DATE = '2026-09-10';
const fall = { season: 'fall' as const, year: 2026 };
const phd = (milestones: Student['milestones']): Student => phdStudent({ entryTerm: fall, gpa: 3.6, background: { bachelors: 'elsewhere', graduate: 'none' }, courses: [ndCourse('CSE 60641', { term: fall })], milestones });
const mscse = (milestones: Student['milestones']): Student => ({ ...phd(milestones), program: 'mscse', msOption: 'project' });
const advisor = (s: Student) => audit(s, rules, TODAY).requirements.find((r) => r.id === 'shared.advisor')!;

describe('the advisor on a Ph.D. record is the name, never the date', () => {
  it('a date alone is no advisor: Not met, and the next step asks for the name', () => {
    const s = phd({ advisorIdentified: DATE, advisorTtt: 'yes' });
    const row = advisor(s);
    assert.equal(row.status, 'unmet');
    assert.match(row.detail, /^No advisor entered yet/);
    assert.equal(row.deadline, undefined, '§2.3 sets no date for the Ph.D.');
    const steps = nextSteps({ report: audit(s, rules, TODAY), student: s, review: { unlisted: 0, caseByCase: 0 } }).map((x) => x.key);
    assert.ok(steps.includes('advisor.name'), steps.join(' '));
  });

  it('the same record on the MSCSE tab: the date identifies the advisor, as before', () => {
    const row = advisor(mscse({ advisorIdentified: DATE }));
    assert.equal(row.status, 'met');
    assert.match(row.detail, new RegExp(`^Advisor identified \\(since ${DATE}\\)`));
    assert.equal(row.deadline?.label, 'Advisor identified');
  });

  it('with the name and the tenure answer it is Met, and says no date', () => {
    const row = advisor(phd({ advisorIdentified: DATE, advisorName: 'Prof. Example', advisorTtt: 'yes' }));
    assert.equal(row.status, 'met');
    assert.equal(row.detail, advisor(phd({ advisorName: 'Prof. Example', advisorTtt: 'yes' })).detail);
    assert.doesNotMatch(row.detail, /since|\d{4}-\d{2}-\d{2}/);
  });
});

describe('a date an older Ph.D. record holds changes nothing', () => {
  it('every Ph.D. scenario reads the same with the date and without it', () => {
    let held = 0;
    for (const sc of allScenarios()) {
      if (sc.student.program !== 'phd') continue;
      const r = buildRules(sc.rules.patch);
      const { advisorIdentified, ...rest } = sc.student.milestones;
      if (advisorIdentified) held++;
      const dated = audit({ ...sc.student, milestones: { ...rest, advisorIdentified: '2020-10-01' } }, r, sc.today);
      assert.deepEqual(dated, audit({ ...sc.student, milestones: rest }, r, sc.today), sc.name);
    }
    assert.ok(held > 50, `scenarios that held the date: ${held}`);
  });

  it('no email prints it, nor calls it an entry of the student’s own', () => {
    // A figure found nowhere else on the record.
    const s = phd({ advisorIdentified: '2026-10-09', advisorName: 'Prof. Example', advisorTtt: 'yes' });
    const report = audit(s, rules, TODAY);
    const opts = { todayIso: TODAY, entryTerm: 'Fall 2026', priorStudy: 'None', gpa: 3.6 };
    const summary = advisorSummary(report, { ...opts, sources: sourcesLine(s) });
    for (const text of [summary.text, summary.html, gradAdminAll(report, s, rules, opts).text]) assert.doesNotMatch(text, /2026-10-09/);
    assert.doesNotMatch(sourcesLine(s) ?? '', /milestone dates/);
    // A date the page does read is still the student's own, on both tabs.
    assert.match(sourcesLine(phd({ candidacyPassed: '2026-10-09' })) ?? '', /milestone dates/);
    assert.match(sourcesLine(mscse({ advisorIdentified: '2026-10-09' })) ?? '', /milestone dates/);
  });

  it('a saved file keeps it: loaded and saved again, and counted once more on the MSCSE tab', () => {
    const refusals: Refusal[] = [];
    const s = validateStudent(structuredClone(phd({ advisorIdentified: DATE })), refusals);
    assert.equal(s.milestones.advisorIdentified, DATE);
    assert.deepEqual(refusals, []);
    assert.equal(advisor({ ...s, program: 'mscse', msOption: 'project' }).status, 'met');
  });

  it('one place says which dates the page reads', () => {
    assert.equal(milestoneIsRead('phd', 'advisorIdentified'), false);
    assert.equal(milestoneIsRead('mscse', 'advisorIdentified'), true);
    for (const program of ['phd', 'mscse'] as const) {
      assert.equal(milestoneIsRead(program, 'defensePassed'), false);
      assert.equal(milestoneIsRead(program, 'advisorName'), true);
      assert.equal(milestoneIsRead(program, 'msCandidacyApplied'), true);
    }
  });
});
