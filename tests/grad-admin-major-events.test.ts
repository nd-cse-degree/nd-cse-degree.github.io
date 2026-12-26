// Only an errand opens a request to the Grad Admin. Since 2026-12-19 there is
// one request per errand — the credit transfer, recording the qualifier's
// completion, the master's degree (DGS: "separate them into several buttons")
// — and since 2026-10-15 a milestone date has never started one (DGS: "Can
// you determine major events so that only when those happen, students need to
// submit…", superseding 2026-09-06, when any met requirement made the request
// active). What changed on 2026-12-19: a date and the standing no longer go
// along "for the record" either — each request carries its own evidence only —
// and the doctoral candidacy application, the defense and the dissertation
// are not processed through the app at all (DGS: "OCE and Defense/
// dissertation do not need to be processed in the app").
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { audit } from '../src/engine/audit.ts';
import type { Milestones, Student } from '../src/engine/types.ts';
import { gradAdminAll } from './helpers/grad-admin.ts';
import { nextSteps } from '../src/ui/next-steps.ts';
import { buildRules } from './helpers.ts';
import { ndCourse, phdStudent } from './helpers/student.ts';

const rules = buildRules();
const today = '2027-03-01';
const opts = { todayIso: today, entryTerm: 'Fall 2026', priorStudy: 'None', gpa: 3.6 };
const courses = ['CSE 60641', 'CSE 60111'].map((id) => ndCourse(id, { term: { season: 'fall', year: 2026 } }));
const build = (s: Student) => gradAdminAll(audit(s, rules, today), s, rules, opts);
const NOTHING = { transfer: false, qualifier: false, masters: false };
const NO_LINES = { transfer: [], qualifier: [], masters: [] };
// Every date a saved file may carry, by program (state.ts) — the ones the
// Milestones card takes and the ones the page stopped reading on 2026-12-19.
const DATES: Record<'phd' | 'mscse', (keyof Milestones)[]> = {
  phd: ['advisorIdentified', 'researchQualifierPassed', 'qualifierFormFiled', 'rcrTrainingCompleted', 'candidacyPassed', 'candidacyAdmitted', 'defensePassed', 'dissertationSubmitted', 'msCandidacyApplied'],
  mscse: ['advisorIdentified', 'thesisTopicApproved', 'thesisDefensePassed', 'thesisSubmitted', 'msCandidacyApplied'],
};

describe('a request to the Grad Admin, for an errand only (DGS 2026-10-15, 2026-12-19)', () => {
  it('“Advisor identified” alone — the DGS’s example — opens no request', () => {
    const s = phdStudent({ entryTerm: { season: 'fall', year: 2026 }, gpa: 3.6, courses, milestones: { advisorIdentified: '2026-10-01', advisorName: 'Prof. Example', advisorTtt: 'yes' } });
    const { items, requests, text } = build(s);
    assert.equal(items.count, 0);
    assert.deepEqual(items.ready, NOTHING);
    assert.deepEqual(items.lines, NO_LINES);
    assert.deepEqual(items.actions, NO_LINES);
    assert.deepEqual(requests, {}, 'no email is built for the record alone');
    assert.equal(text, '');
    const steps = nextSteps({ report: audit(s, rules, today), student: s, review: { unlisted: 0, caseByCase: 0 }, requests: { transfer: 0, qualifier: items.ready.qualifier, masters: items.ready.masters } });
    assert.ok(!steps.some((st) => st.href === '#grad-admin'), 'no step sends the student to the Grad Admin card');
  });

  it('every milestone date, of either program, opens no request — the doctoral candidacy, the defense and the dissertation included', () => {
    for (const program of ['phd', 'mscse'] as const) {
      const dated: Milestones = {};
      DATES[program].forEach((key, i) => {
        (dated as Record<string, string>)[key] = `2027-01-${String(10 + i).padStart(2, '0')}`;
      });
      const s = phdStudent({ program, ...(program === 'mscse' ? { msOption: 'thesis' as const } : {}), entryTerm: { season: 'fall', year: 2026 }, gpa: 3.6, courses, milestones: { ...dated, advisorName: 'Prof. Example', advisorTtt: 'yes' } });
      const { items, requests } = build(s);
      assert.equal(items.count, 0, program);
      assert.deepEqual(items.ready, NOTHING, program);
      assert.deepEqual(items.actions, NO_LINES, program);
      assert.deepEqual(requests, {}, program);
    }
  });

  it('with the qualifier date left open, the same record’s only errand is the qualifier — and its request lists no milestone date and no standing', () => {
    // Eight regular courses over three groups with the three core areas: the course components are complete.
    const done = ['CSE 60641', 'CSE 60111', 'CSE 60321', 'CSE 60427', 'CSE 60535', 'CSE 60762', 'CSE 60770', 'CSE 60876'].map((id, i) => ndCourse(id, { term: { season: i < 4 ? 'fall' : 'spring', year: i < 4 ? 2026 : 2027 } }));
    const dated: Milestones = {};
    DATES.phd.filter((k) => k !== 'qualifierFormFiled' && k !== 'defensePassed' && k !== 'dissertationSubmitted').forEach((key, i) => {
      (dated as Record<string, string>)[key] = `2027-01-${String(10 + i).padStart(2, '0')}`;
    });
    const s = phdStudent({ entryTerm: { season: 'fall', year: 2026 }, gpa: 3.6, courses: done, milestones: { ...dated, advisorName: 'Prof. Example', advisorTtt: 'yes' } });
    const { items, requests, list } = gradAdminAll(audit(s, rules, '2027-06-01'), s, rules, { ...opts, todayIso: '2027-06-01' });
    assert.deepEqual(items.ready, { transfer: false, qualifier: true, masters: false });
    assert.deepEqual(list.map((r) => r.kind), ['qualifier']);
    const text = requests.qualifier!.text;
    // The course components, whatever the record says of the research
    // component (dated here): the page does not check it since 2026-12-19, so
    // the request never speaks for the whole examination ("Record the
    // completion of my qualifying examination" until then).
    assert.match(text, /\n1\. Record the completion of my qualifier’s course components — the courses are listed below\.\n/);
    assert.match(text, /I am asking you to record that I have completed the course components of the Ph\.D\. qualifying examination\./);
    assert.doesNotMatch(text, /Why I am writing to you|What happens next/); // the ask alone (DGS 2026-12-26)
    assert.doesNotMatch(text, /completion of my qualifying examination|research component: passed|2027-01-11/);
    // Until 2026-12-19 every dated milestone and every requirement's standing followed the marker.
    assert.doesNotMatch(text, /FOR THE RECORD|MY STANDING|Advisor identified|Responsible Conduct|doctoral candidacy|as I entered it\n- /i);
    assert.doesNotMatch(text, /§/);
  });
});
