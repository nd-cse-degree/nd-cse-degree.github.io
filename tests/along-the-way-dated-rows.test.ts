// The along-the-way MSCSE's 24 regular-course credits and a 50000-level
// course (DGS 2026-10-03, answering the question left open by
// P1-deadlines-20): "it may count after DGS approval if the sheet says
// 'dgs_approval'. I made it possible with approval for Fall 2026 only.
// Starting Spring 2027, I added another row to indicate that the course will
// not count towards regular course credits or total credits."
//
// The count is the Ph.D.'s own Notre Dame regular credits, so the
// counts_toward_phd column and its dated rows decide. The DGS's sheet edit of
// 2026-12-05 then made the Fall 2026 row `yes` (pre-approved: it counts inside
// §4.2's allowance with no tick, DECISIONS 2026-09-09), and since red-team
// RT-247 (2026-12-11) the fixture mirrors both live rows. The dgs_approval
// path the DGS described is still the engine's, so it is tested on a row
// patched back to that value.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { audit } from '../src/engine/audit.ts';
import type { CourseEntry, Term } from '../src/engine/types.ts';
import type { Rules } from '../src/data/types.ts';
import { buildRules } from './helpers.ts';
import { ndCourse, phdStudent } from './helpers/student.ts';

const rules = buildRules();
const caseByCase = buildRules({ courses: [{ course_id: 'CSE 50502', rules_effective_term: 'Fall 2026', set: { counts_toward_phd: 'dgs_approval' } }] });

const at = (courseId: string, term: Term, extra: Partial<CourseEntry> = {}): CourseEntry => ndCourse(courseId, { term, ...extra });
const SEVEN: CourseEntry[] = [
  at('CSE 60641', { season: 'fall', year: 2026 }),
  at('CSE 60111', { season: 'spring', year: 2027 }),
  at('CSE 60321', { season: 'spring', year: 2027 }),
  at('CSE 60427', { season: 'fall', year: 2027 }),
  at('CSE 60535', { season: 'fall', year: 2027 }),
  at('CSE 60762', { season: 'spring', year: 2028 }),
  at('CSE 60770', { season: 'fall', year: 2028 }),
];
const RESEARCH = at('CSE 98900', { season: 'fall', year: 2027 }, { credits: 6, grade: 'S' });
const run = (bridge: CourseEntry, withRules: Rules = rules) => {
  const s = phdStudent({ gpa: 3.9, courses: [...SEVEN, bridge, RESEARCH], milestones: { candidacyPassed: '2029-04-15' } });
  const r = audit(s, withRules, '2029-06-01');
  return {
    along: r.requirements.find((q) => q.id === 'phd.msAlongTheWay')!,
    line: r.courseLines.find((l) => l.courseId === 'CSE 50502')!,
    total: r.requirements.find((q) => q.id === 'phd.credits.total')!,
  };
};

describe('CSE 50502 and the along-the-way MSCSE, by the sheet’s dated rows (DGS 2026-10-03)', () => {
  it('Fall 2026 (yes since 2026-12-05): counts inside §4.2’s allowance and completes the 24, with nothing to tick', () => {
    const { along, line } = run(at('CSE 50502', { season: 'fall', year: 2026 }));
    assert.equal(line.mark, 'counts');
    assert.match(line.text, /uses the 50000-level allowance \(6 credits, §4\.2\)/);
    assert.equal(along.status, 'met');
    assert.match(along.detail, /Earned at Notre Dame: 24 credits of regular courses and 6 credits of research/);
  });

  it('a dgs_approval row (Fall 2026 until 2026-12-05), approved: counts inside §4.2’s allowance and completes the 24', () => {
    const { along, line } = run(at('CSE 50502', { season: 'fall', year: 2026 }, { dgsApproved: true }), caseByCase);
    assert.equal(line.mark, 'counts');
    assert.match(line.text, /uses the 50000-level allowance \(6 credits, §4\.2\)/);
    assert.equal(along.status, 'met');
  });

  it('a dgs_approval row, not yet approved: waits for the DGS and is not earned yet', () => {
    const { along, line } = run(at('CSE 50502', { season: 'fall', year: 2026 }), caseByCase);
    assert.equal(line.mark, 'pending');
    assert.equal(along.status, 'in_progress');
    assert.match(along.detail, /Earned at Notre Dame so far: 21 credits of regular courses/);
  });

  it('Spring 2027 on ("no"): counts toward neither the regular credits nor the total, whatever is ticked', () => {
    const { along, line, total } = run(at('CSE 50502', { season: 'spring', year: 2027 }, { dgsApproved: true }));
    assert.equal(line.mark, 'excluded');
    assert.match(line.text, /^not counted — the course rules say it does not count toward the Ph\.D\./);
    assert.match(along.detail, /Earned at Notre Dame so far: 21 credits of regular courses/);
    assert.match(total.detail, /^27 of 60 credits complete — 33 more needed\./);
  });
});
