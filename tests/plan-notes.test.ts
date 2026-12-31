// Simulation mode: the course rules' word on a planned course (DGS 2026-10-11,
// item 19) — retired, last offered long ago, explicitly off next semester's
// schedule, or outside its usual season. Facts from the sheet, never a guess:
// a blank or `varies` cell says nothing.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { CourseEntry } from '../src/engine/types.ts';
import { planNotesFor } from '../src/ui/plan-notes.ts';
import { buildRules } from './helpers.ts';

const FALL_2026 = { season: 'fall' as const, year: 2026 }; // the real semester
const planned = (courseId: string, season: 'fall' | 'spring' | 'summer', year: number): CourseEntry => ({ courseId, credits: 3, term: { season, year }, grade: 'IP', origin: 'nd' });

describe('notes on a planned course', () => {
  it('says nothing about a course the rules expect to run', () => {
    // CSE 60641: active, fall, last offered Fall 2026 — planned for Fall 2027.
    assert.deepEqual(planNotesFor(buildRules(), FALL_2026)(planned('CSE 60641', 'fall', 2027)), []);
  });

  it('says nothing about a course already taken or in the real current semester', () => {
    const rules = buildRules({ courses: [{ course_id: 'CSE 60641', set: { active: 'no' } }] });
    const notes = planNotesFor(rules, FALL_2026);
    assert.deepEqual(notes(planned('CSE 60641', 'fall', 2026)), []);
    assert.deepEqual(notes(planned('CSE 60641', 'spring', 2025)), []);
    // …nor about another university's course, nor one not in the rules at all.
    assert.deepEqual(notes({ ...planned('CS 50300', 'fall', 2027), origin: 'transfer', institution: 'Purdue University' }), []);
    assert.deepEqual(notes(planned('MATH 99999', 'fall', 2027)), []);
  });

  it('scans the schedule only once, on the first future course that needs it', (t) => {
    const rules = buildRules();
    const scans = t.mock.method(rules.courses, 'values');
    const notes = planNotesFor(rules, FALL_2026);
    notes(planned('CSE 60111', 'fall', 2026));
    assert.equal(scans.mock.callCount(), 0);
    assert.deepEqual(notes(planned('CSE 60111', 'spring', 2027)), ['not on the Spring 2027 schedule in the course rules']);
    assert.deepEqual(notes(planned('CSE 60641', 'spring', 2027)), ['typically offered in fall; planned for Spring 2027']);
    assert.deepEqual(notes(planned('CSE 60111', 'spring', 2028)), []);
    assert.equal(scans.mock.callCount(), 1);
  });

  it('a retired course', () => {
    const rules = buildRules({ courses: [{ course_id: 'CSE 60641', set: { active: 'no' } }] });
    assert.deepEqual(planNotesFor(rules, FALL_2026)(planned('CSE 60641', 'fall', 2027)), ['retired in the course rules — ask the DGS whether it will run again']);
  });

  it('a course last offered more than two academic years ago — and not one taught every other year', () => {
    const old = buildRules({ courses: [{ course_id: 'CSE 60641', set: { last_offered: 'Fall 2023' } }] });
    assert.deepEqual(planNotesFor(old, FALL_2026)(planned('CSE 60641', 'fall', 2027)), ['last offered in Fall 2023 — check that it will run in Fall 2027']);
    const biennial = buildRules({ courses: [{ course_id: 'CSE 60641', set: { last_offered: 'Fall 2024' } }] });
    assert.deepEqual(planNotesFor(biennial, FALL_2026)(planned('CSE 60641', 'fall', 2027)), []);
  });

  it('explicitly off next semester’s schedule, read as the course-rules page reads it', () => {
    // CSE 60111: offered_next = no, last offered Spring 2026. Since 2026-11-08
    // (DGS) the column speaks on every row for the semester after the sheet's
    // own — the one most courses marked offered now are dated, Fall 2026 here.
    assert.deepEqual(planNotesFor(buildRules(), FALL_2026)(planned('CSE 60111', 'spring', 2027)), ['not on the Spring 2027 schedule in the course rules']);
    const current = buildRules({ courses: [{ course_id: 'CSE 60111', set: { last_offered: 'Fall 2026', offered_now: 'yes', offered_next: 'no' } }] });
    assert.deepEqual(planNotesFor(current, FALL_2026)(planned('CSE 60111', 'spring', 2027)), ['not on the Spring 2027 schedule in the course rules']);
    // Only the next semester: a later spring is not what the column describes.
    assert.deepEqual(planNotesFor(current, FALL_2026)(planned('CSE 60111', 'spring', 2028)), []);
    // A yes says nothing; a blank says nothing.
    const yes = buildRules({ courses: [{ course_id: 'CSE 60111', set: { offered_next: 'yes' } }] });
    assert.deepEqual(planNotesFor(yes, FALL_2026)(planned('CSE 60111', 'spring', 2027)), []);
  });

  it('outside its usual season — fall, spring or both; varies and blank say nothing', () => {
    assert.deepEqual(planNotesFor(buildRules(), FALL_2026)(planned('CSE 60641', 'spring', 2027)), ['typically offered in fall; planned for Spring 2027']);
    const both = buildRules({ courses: [{ course_id: 'CSE 60641', set: { typically_offered: 'both' } }] });
    assert.deepEqual(planNotesFor(both, FALL_2026)(planned('CSE 60641', 'summer', 2027)), ['typically offered in fall and spring; planned for Summer 2027']);
    assert.deepEqual(planNotesFor(both, FALL_2026)(planned('CSE 60641', 'spring', 2027)), []);
    for (const typically_offered of ['varies', '']) {
      const r = buildRules({ courses: [{ course_id: 'CSE 60641', set: { typically_offered } }] });
      assert.deepEqual(planNotesFor(r, FALL_2026)(planned('CSE 60641', 'spring', 2027)), [], typically_offered || 'blank');
    }
  });
});
