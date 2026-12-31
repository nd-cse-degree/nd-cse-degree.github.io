// A course with two rule rows has a schedule on each (a rule change copies the
// row — README § A3). Which row does each schedule card read? Red-team RT-202,
// the DGS's answer to Q16 (2026-12-11, option 2): the row in effect in the
// card's OWN semester — the row the card already displays, and the row the
// self-check's simulation notes read for a planned course. A yes on the other
// row is counted in the line under the cards, and both pages warn while the
// rows disagree, so the DGS can make them the same.
//
// The cases are the review's, on CSE 50502 (rows effective Fall 2026 and Spring
// 2027, both last offered Fall 2026 and offered now): (i) offered_next = yes on
// the Spring 2027 row only; (ii) on the Fall 2026 row only; (iii) on both;
// (iv) (ii) plus offered_next = no on the Spring 2027 row; (v) the Spring 2027
// row dated Spring 2027. Each is read on 31 December 2026 and on 1 January
// 2027, when the calendar's semester changes and the sheet's does not.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { RuleCourse } from '../src/data/types.ts';
import type { Term } from '../src/engine/types.ts';
import { planNotesFor } from '../src/ui/plan-notes.ts';
import { cardReading, sheetSemester } from '../src/ui/schedule-terms.ts';
import { pageSheetIssues, scheduleRowsDisagree } from '../src/ui/sheet-warnings.ts';
import { buildRules } from './helpers.ts';

const fall = (year: number): Term => ({ season: 'fall', year });
const spring = (year: number): Term => ({ season: 'spring', year });
const DEC_31 = fall(2026); // termOfDate('2026-12-31')
const JAN_1 = spring(2027); // termOfDate('2027-01-01')

type Row = Pick<RuleCourse, 'effectiveTerm' | 'lastOffered' | 'offeredNow' | 'offeredNext'> & { name: string };
const row = (name: string, effectiveTerm: Term, cells: { last?: Term; now?: boolean; next?: boolean }): Row => ({
  name,
  effectiveTerm,
  ...(cells.last ? { lastOffered: cells.last } : {}),
  ...(cells.now !== undefined ? { offeredNow: cells.now } : {}),
  ...(cells.next !== undefined ? { offeredNext: cells.next } : {}),
});
/** CSE 50502's two rows with offered_next set as given. */
const course = (fallNext?: boolean, springNext?: boolean, springLast: Term = fall(2026)): Row[] => [
  row('Fall 2026 row', fall(2026), { last: fall(2026), now: true, ...(fallNext !== undefined ? { next: fallNext } : {}) }),
  row('Spring 2027 row', spring(2027), { last: springLast, now: true, ...(springNext !== undefined ? { next: springNext } : {}) }),
];
/** What each card shows for the course on a date: the row it reads, its answer,
 * and whether a yes elsewhere is left out. */
const read = (versions: Row[], today: Term) => {
  const semester = sheetSemester(versions, today).term;
  const one = (card: 'this' | 'next') => {
    const x = cardReading(versions, card, semester, today)!;
    return { row: x.row.name, says: x.says, yesElsewhere: x.yesOnAnotherRow };
  };
  return { semester, this: one('this'), next: one('next') };
};

describe('each schedule card reads the course’s row in effect in its own semester (Q16, option 2)', () => {
  it('(i) yes on the Spring 2027 row only: on the Spring 2027 card, on both dates', () => {
    for (const today of [DEC_31, JAN_1]) {
      const r = read(course(undefined, true), today);
      assert.deepEqual(r.semester, fall(2026));
      assert.deepEqual(r.next, { row: 'Spring 2027 row', says: true, yesElsewhere: false });
      assert.deepEqual(r.this, { row: 'Fall 2026 row', says: true, yesElsewhere: false });
    }
  });

  it('(ii) yes on the Fall 2026 row only: not on the card on either date, and the yes is counted', () => {
    for (const today of [DEC_31, JAN_1]) {
      assert.deepEqual(read(course(true, undefined), today).next, { row: 'Spring 2027 row', says: undefined, yesElsewhere: true });
    }
  });

  it('(iii) yes on both rows: listed on both dates, nothing left out', () => {
    for (const today of [DEC_31, JAN_1]) assert.deepEqual(read(course(true, true), today).next, { row: 'Spring 2027 row', says: true, yesElsewhere: false });
  });

  it('(iv) the Spring 2027 row says no: not listed — the no is the row in effect’s — and the other row’s yes is counted', () => {
    assert.deepEqual(read(course(true, false), DEC_31).next, { row: 'Spring 2027 row', says: false, yesElsewhere: true });
  });

  it('(v) the Spring 2027 row dated Spring 2027, on a sheet that has moved there: that card reads that row, dated it', () => {
    const r = read(course(undefined, undefined, spring(2027)), DEC_31);
    assert.deepEqual(r.semester, spring(2027));
    assert.deepEqual(r.this, { row: 'Spring 2027 row', says: true, yesElsewhere: false });
  });

  it('a course with one row reads it for both cards, as before', () => {
    const only = [row('only row', fall(2026), { last: fall(2026), now: true, next: true })];
    const r = read(only, DEC_31);
    assert.deepEqual(r.this, { row: 'only row', says: true, yesElsewhere: false });
    assert.deepEqual(r.next, { row: 'only row', says: true, yesElsewhere: false });
  });
});

describe('the simulation notes read the same row as the Spring 2027 card', () => {
  const REAL = fall(2026);
  const planned = { courseId: 'CSE 50502', credits: 3, term: spring(2027), grade: 'IP' as const, origin: 'nd' as const };
  const rules = (fallNext: string, springNext: string) =>
    buildRules({
      courses: [
        { course_id: 'CSE 50502', rules_effective_term: 'Fall 2026', set: { offered_next: fallNext } },
        { course_id: 'CSE 50502', rules_effective_term: 'Spring 2027', set: { offered_next: springNext } },
      ],
    });
  const TYPICAL = 'typically offered in fall; planned for Spring 2027';
  it('(iv): the card leaves it off and the note says it is not on the Spring 2027 schedule', () => {
    assert.deepEqual(planNotesFor(rules('yes', 'no'), REAL)(planned), ['not on the Spring 2027 schedule in the course rules', TYPICAL]);
  });
  it('(i): the card lists it and the note says nothing about the schedule', () => {
    assert.deepEqual(planNotesFor(rules('', 'yes'), REAL)(planned), [TYPICAL]);
  });
});

describe('both pages warn while a course’s rows disagree about its schedule', () => {
  const twoRows = (fallSet: Record<string, string>, springSet: Record<string, string>) =>
    buildRules({
      courses: [
        { course_id: 'CSE 50502', rules_effective_term: 'Fall 2026', set: fallSet },
        { course_id: 'CSE 50502', rules_effective_term: 'Spring 2027', set: springSet },
      ],
    });
  it('rows that agree (the live sheet): no warning', () => {
    assert.deepEqual(scheduleRowsDisagree(buildRules(), DEC_31), []);
  });
  it('offered_next on one row only: one on-page warning naming the rows and the cell', () => {
    const issues = scheduleRowsDisagree(twoRows({ offered_next: 'yes' }, {}), DEC_31);
    assert.equal(issues.length, 1);
    assert.equal(issues[0]!.onPage, true);
    assert.equal(issues[0]!.severity, 'warning');
    assert.equal(
      issues[0]!.message,
      'Courses rows 2 and 3 (CSE 50502) disagree in offered_next (row 2: yes; row 3: blank). Each schedule card reads the row in effect in its own semester, so a cell on another row is not read for it — make this cell the same on both rows.',
    );
  });
  it('several cells: each named, in the sheet’s column order', () => {
    const [issue] = scheduleRowsDisagree(twoRows({ offered_now: 'no' }, { offered_next: 'no', last_offered: 'Spring 2026' }), DEC_31);
    assert.match(issue!.message, /disagree in offered_now \(row 2: no; row 3: yes\), offered_next \(row 2: blank; row 3: no\) and last_offered \(row 2: Fall 2026; row 3: Spring 2026\)\. .* make these cells the same on both rows\.$/);
  });
  it('a row a later one replaced before the schedule’s semester is never read by a card again: not compared', () => {
    // The sheet has moved to Spring 2027 (most of its marked rows are dated it), so
    // the Fall 2026 row is replaced for both cards; its stale cells are not reported.
    const rolled = buildRules({
      courses: [
        { course_id: 'CSE 50502', rules_effective_term: 'Fall 2026', set: { offered_next: 'yes' } },
        { course_id: 'CSE 50502', rules_effective_term: 'Spring 2027', set: { last_offered: 'Spring 2027' } },
        { course_id: 'CSE 60641', set: { last_offered: 'Spring 2027' } },
      ],
    });
    assert.deepEqual(scheduleRowsDisagree(rolled, DEC_31), []);
  });
  it('the self-check and the course-rules page show the same list, the sheet’s own issues first', () => {
    const rules = twoRows({ offered_next: 'yes' }, {});
    const shown = pageSheetIssues(rules, DEC_31);
    assert.deepEqual(shown.slice(0, rules.issues.length), rules.issues);
    assert.equal(shown.filter((i) => /disagree in offered_next/.test(i.message)).length, 1);
  });
});
