// The review request's advisor line lists only the advisors on the record,
// with the answers they were given (red-team RT-038, 2026-12-10). With only a
// co-advisor entered, the line read "my advisor — not tenured or tenure-track
// CSE faculty; Dr. Outside — …": a statement in the student's voice about an
// advisor not on the record, and an answer never given (or the opposite of a
// Yes clicked for an unnamed, undated first advisor). advisorTttState counts
// the first advisor only when a name or a date is on file; the line now does
// the same. On a Ph.D. record the name alone counts since 2026-12-28 (DGS: the
// date is asked on the MSCSE tab only).
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { audit } from '../src/engine/audit.ts';
import type { Milestones, Student } from '../src/engine/types.ts';
import { buildRules } from './helpers.ts';
import { ndCourse, phdStudent } from './helpers/student.ts';

const rules = buildRules();
const msThesis = (milestones: Milestones): Student => ({
  schemaVersion: 1,
  program: 'mscse',
  msOption: 'thesis',
  entryTerm: { season: 'fall', year: 2025 },
  priorMs: 'none',
  gpa: 3.5,
  courses: [ndCourse('CSE 60641', { term: { season: 'fall', year: 2025 } })],
  milestones,
  attestations: {},
});
const phd = (milestones: Milestones): Student => phdStudent({ entryTerm: { season: 'fall', year: 2025 }, gpa: 3.5, milestones });
const flag = (s: Student): string | undefined =>
  (audit(s, rules, '2026-03-01').reviewFlags ?? []).find((f) => /^(Thesis advisor|Advisor)’s faculty status:/.test(f));

for (const [label, make, opening] of [
  ['MSCSE thesis', msThesis, 'Thesis advisor’s faculty status: '],
  ['Ph.D.', phd, 'Advisor’s faculty status: '],
] as const) {
  describe(`${label}: the advisor line names the advisors on the record`, () => {
    it('only a co-advisor entered, answered No: that one name, no “my advisor”', () => {
      const f = flag(make({ advisorName2: 'Dr. Outside', advisorTtt2: 'no' }));
      assert.ok(f?.startsWith(`${opening}Dr. Outside — not tenured or tenure-track CSE faculty. `), String(f));
      assert.doesNotMatch(f!, /my advisor/);
    });
    it('the same with a Yes clicked for an unnamed, undated first advisor', () => {
      const f = flag(make({ advisorTtt: 'yes', advisorName2: 'Dr. Outside', advisorTtt2: 'no' }));
      assert.ok(f?.startsWith(`${opening}Dr. Outside — not tenured or tenure-track CSE faculty. `), String(f));
      assert.doesNotMatch(f!, /my advisor/);
    });
    it('control: a first advisor on record by name and answered No is still listed', () => {
      const f = flag(make({ advisorName: 'Prof. First', advisorTtt: 'no', advisorName2: 'Dr. Outside', advisorTtt2: 'no' }));
      assert.ok(f?.startsWith(`${opening}Prof. First — not tenured or tenure-track CSE faculty; Dr. Outside — not tenured or tenure-track CSE faculty. `), String(f));
    });
    it(make === msThesis ? 'a first advisor on record by date alone is listed too' : 'a date alone puts no first advisor on a Ph.D. record', () => {
      const f = flag(make({ advisorIdentified: '2025-09-15', advisorTtt: 'no', advisorName2: 'Dr. Outside', advisorTtt2: 'no' }));
      const first = make === msThesis ? 'my advisor — not tenured or tenure-track CSE faculty; ' : '';
      assert.ok(f?.startsWith(`${opening}${first}Dr. Outside — not tenured or tenure-track CSE faculty. `), String(f));
    });
  });
}
