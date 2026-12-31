// Which semesters the course-rules page's two schedule cards stand for, and
// what a row's offered_now / offered_next say about them.
//
// Since 2026-11-08 the SHEET dates the schedule (DGS: "I want to change how
// 'current semester' is calculated. Use the 'last_offered' column to infer
// that. The latest semester there is the current semester."), after the DGS
// found the Spring 2027 card missing every course not running in Fall 2026:
// `offered_next` had been read only on rows dated this semester, and a course
// not running now cannot honestly be dated now (DGS 2026-09-18: last_offered is
// "the last time this course was offered").
//
// So: `offered_now` speaks for the schedule's semester only on a row dated it (a
// course running now was last offered now); `offered_next` speaks for the
// semester after it on every row. A date past the semester after today's is a
// typo, and is left out.
//
// Which semester that is: the one most rows marked `offered_now` = yes are dated
// (DGS 2026-12-26). It was the latest date of any row until two courses, dated
// Spring 2027 ahead of time, moved the whole page: nothing under Spring 2027, and
// its 46 courses under Fall 2027. That sheet is the first case below.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import type { Term } from '../src/engine/types.ts';
import { resolveRuleRow, rulesFromCsvTexts } from '../src/data/assemble.ts';
import { serializeCsv } from '../src/data/csv.ts';
import { courseLists, ndCourses } from '../src/ui/course-lists.ts';
import { addDaysIso, termOfDate } from '../src/engine/term.ts';
import { afterTeachingTerm, dayInCurrentSemester, emptyScheduleCardText, latestDatable, pageSemester, rowSchedule, scheduleTerms, sheetSemester, teachingTermOf } from '../src/ui/schedule-terms.ts';
import { fixtureCsvTexts } from './helpers.ts';

const fall = (year: number): Term => ({ season: 'fall', year });
const spring = (year: number): Term => ({ season: 'spring', year });
const summer = (year: number): Term => ({ season: 'summer', year });
const dated = (...terms: (Term | undefined)[]) => terms.map((lastOffered) => (lastOffered ? { lastOffered } : {}));
type Row = { lastOffered?: Term; offeredNow?: boolean; offeredNext?: boolean };
/** So many rows with this date and these marks. */
const rowsOf = (n: number, lastOffered: Term, marks: Omit<Row, 'lastOffered'> = {}): Row[] => Array.from({ length: n }, () => ({ lastOffered, ...marks }));
/** Rules whose sheet has moved on to this semester. */
const sheetOn = (scheduled: Term) => ({ courses: new Map([['CSE 60111', rowsOf(1, scheduled, { offeredNow: true })]]) }) as unknown as Parameters<typeof pageSemester>[0];

describe('the teaching terms a schedule is kept for', () => {
  it('fall is followed by the next spring, spring by the same year’s fall', () => {
    assert.deepEqual(afterTeachingTerm(fall(2026)), spring(2027));
    assert.deepEqual(afterTeachingTerm(spring(2027)), fall(2027));
  });
  it('during the summer, the date’s teaching semester is the fall that is coming', () => {
    assert.deepEqual(teachingTermOf(summer(2027)), fall(2027));
    assert.deepEqual(scheduleTerms(fall(2026)), { thisTerm: fall(2026), nextTerm: spring(2027) });
  });
});

describe('the schedule’s semester is the one most courses marked as offered now are dated (DGS 2026-12-26)', () => {
  const NOW = { offeredNow: true };
  const NEXT = { offeredNext: true };
  /** The sheet in Fall 2026, in numbers: 33 courses run in the fall alone, 17 in both semesters,
   * 33 in the spring alone, and the rest ran before. */
  const inFall = (): Row[] => [...rowsOf(33, fall(2026), NOW), ...rowsOf(17, fall(2026), { ...NOW, ...NEXT }), ...rowsOf(33, spring(2026), NEXT), ...rowsOf(240, fall(2024))];
  const semesterOf = (rows: Row[], today: Term = fall(2026)): Term => sheetSemester(rows, today).term;

  it('courses dated the next semester ahead of time do not move it, and stand on its card', () => {
    const ahead = rowsOf(2, spring(2027), NEXT); // as at noon on 2026-12-26
    const sheet = [...inFall(), ...ahead];
    assert.deepEqual(sheetSemester(sheet, fall(2026)), { term: fall(2026), fromSheet: true });
    for (const r of ahead) assert.deepEqual(rowSchedule(fall(2026), fall(2026), r), { freshness: 'other', next: true });
    // Read as before, the same two dates moved it: every offered_next then spoke for Fall 2027.
    assert.deepEqual(semesterOf(dated(...sheet.map((r) => r.lastOffered))), spring(2027));
    // Retired courses dated ahead, however many, are not marked either.
    assert.deepEqual(semesterOf([...sheet, ...rowsOf(60, spring(2027))]), fall(2026));
  });
  it('nor does the date of one course that is marked already, because it runs in both semesters', () => {
    const sheet = inFall();
    const both = sheet.findIndex((r) => r.offeredNow && r.offeredNext);
    sheet[both] = { ...sheet[both]!, lastOffered: spring(2027) };
    assert.deepEqual(semesterOf(sheet), fall(2026));
    // That one course leaves the Fall 2026 card, and the line under the cards counts it.
    assert.deepEqual(rowSchedule(fall(2026), fall(2026), sheet[both]!), { freshness: 'other', next: true });
  });
  it('it moves once most of the marked courses carry the new date, with or without the old marks', () => {
    const rolled = [...rowsOf(50, spring(2027), NOW), ...rowsOf(33, fall(2026)), ...rowsOf(240, fall(2024))];
    assert.deepEqual(semesterOf(rolled), spring(2027));
    const marksLeft = [...rowsOf(50, spring(2027), NOW), ...rowsOf(33, fall(2026), NOW)];
    assert.deepEqual(semesterOf(marksLeft), spring(2027));
    // Halfway through the edit it still names the semester most of them carry.
    assert.deepEqual(semesterOf([...rowsOf(20, spring(2027), NOW), ...rowsOf(33, fall(2026), NOW)]), fall(2026));
  });
  it('as many with each date: the later one', () => {
    assert.deepEqual(semesterOf([...rowsOf(3, fall(2026), NOW), ...rowsOf(3, spring(2027), NOW)]), spring(2027));
    assert.deepEqual(semesterOf([...rowsOf(3, spring(2027), NOW), ...rowsOf(3, fall(2026), NOW)]), spring(2027));
  });
  it('the calendar does not move it, and neither do a “no”, a summer or a typo', () => {
    for (const today of [fall(2026), spring(2027), summer(2027)]) assert.deepEqual(semesterOf(inFall(), today), fall(2026));
    const others = [...rowsOf(60, spring(2027), { offeredNow: false }), ...rowsOf(60, summer(2027), NOW), ...rowsOf(60, fall(2062), NOW)];
    assert.deepEqual(semesterOf([...inFall(), ...others]), fall(2026));
  });
});

describe('with no course marked as offered now, the latest fall or spring in last_offered (DGS 2026-11-08)', () => {
  it('the latest date in the column, whatever the calendar says', () => {
    assert.deepEqual(sheetSemester(dated(spring(2026), fall(2026), fall(2025), undefined), fall(2026)), { term: fall(2026), fromSheet: true });
    // The calendar moved on and the sheet did not: the sheet's semester stands.
    assert.deepEqual(sheetSemester(dated(spring(2026), fall(2026)), spring(2027)), { term: fall(2026), fromSheet: true });
    // The DGS dated next semester's courses early: the schedule rolls over now.
    assert.deepEqual(sheetSemester(dated(fall(2026), spring(2027)), fall(2026)), { term: spring(2027), fromSheet: true });
  });
  it('a summer date does not move it — the cards are fall and spring', () => {
    assert.deepEqual(sheetSemester(dated(spring(2027), summer(2027)), summer(2027)), { term: spring(2027), fromSheet: true });
  });
  it('a date past the semester after today’s is a typo, and is left out', () => {
    assert.deepEqual(latestDatable(fall(2026)), spring(2027));
    assert.deepEqual(sheetSemester(dated(fall(2026), fall(2062), fall(2027)), fall(2026)), { term: fall(2026), fromSheet: true });
  });
  it('with no fall or spring date at all, the date’s own semester', () => {
    assert.deepEqual(sheetSemester(dated(undefined, summer(2026)), fall(2026)), { term: fall(2026), fromSheet: false });
    assert.deepEqual(sheetSemester([], summer(2027)), { term: fall(2027), fromSheet: false });
  });
});

describe('the semester the course pages call current, and show the rules of (DGS 2026-12-26)', () => {
  /** What the pages name on a day, with a sheet that has moved on to `scheduled`. */
  const on = (scheduled: Term, todayIso: string) => pageSemester(sheetOn(scheduled), todayIso);

  it('the sheet’s, in the days between the fall’s examinations and the new year', () => {
    for (const day of ['2026-12-20', '2026-12-26', '2026-12-31', '2027-01-01', '2027-05-31']) assert.deepEqual(on(spring(2027), day), { scheduled: spring(2027), term: spring(2027), behind: false, coming: false }, day);
  });
  it('the calendar’s own once that has passed the sheet’s: a replaced rule is not shown for a sheet nobody has moved on', () => {
    assert.deepEqual(on(fall(2026), '2027-01-01'), { scheduled: fall(2026), term: spring(2027), behind: true, coming: false });
    assert.deepEqual(on(spring(2027), '2027-06-01'), { scheduled: spring(2027), term: summer(2027), behind: true, coming: false });
    assert.deepEqual(on(spring(2027), '2027-08-15'), { scheduled: spring(2027), term: fall(2027), behind: true, coming: false });
  });
  it('a fall the sheet has moved on to in the spring’s last weeks or in the summer is the coming semester, not this one', () => {
    for (const day of ['2027-04-20', '2027-05-31', '2027-06-01', '2027-08-14']) assert.deepEqual(on(fall(2027), day), { scheduled: fall(2027), term: fall(2027), behind: false, coming: true }, day);
    assert.equal(on(fall(2027), '2027-08-15').coming, false);
  });
  it('and so is a spring the sheet has moved on to before the fall’s examinations are over', () => {
    for (const day of ['2026-11-16', '2026-12-10', '2026-12-19']) assert.deepEqual(on(spring(2027), day), { scheduled: spring(2027), term: spring(2027), behind: false, coming: true }, day);
  });
  it('with no date on the sheet, the calendar’s', () => {
    const none = (todayIso: string) => pageSemester({ courses: new Map() }, todayIso);
    assert.deepEqual(none('2026-12-26'), { scheduled: fall(2026), term: fall(2026), behind: false, coming: false });
    assert.deepEqual(none('2027-07-01'), { scheduled: fall(2027), term: fall(2027), behind: false, coming: true });
  });

  it('a course that satisfied an area in Fall 2026 only: gone from the pages with Spring 2027, and still right for who took it', () => {
    // As CSE 50502 is on the sheet, on a course of the test's own, in a sheet moved on to Spring 2027.
    const OWN = 'CSE 69992';
    const texts = fixtureCsvTexts();
    const cols = texts.courses.split('\n')[0]!.split(',');
    const usual = { credit_min: '3', credit_max: '3', credits_default: '3', course_type: 'regular', counts_toward_mscse: 'no', active: 'yes', dgs_reviewed: 'yes' };
    const rows: Record<string, string>[] = [
      { course_id: 'CSE 69993', title: 'Example Course', counts_toward_phd: 'yes', last_offered: 'Spring 2027', offered_now: 'yes', rules_effective_term: 'Fall 2026' },
      { course_id: OWN, title: 'Example Bridge Course', counts_toward_phd: 'yes', core_area: 'algorithms', last_offered: 'Fall 2026', rules_effective_term: 'Fall 2026' },
      { course_id: OWN, title: 'Example Bridge Course', counts_toward_phd: 'no', last_offered: 'Fall 2026', rules_effective_term: 'Spring 2027' },
    ];
    const rules = rulesFromCsvTexts({ ...texts, courses: serializeCsv([cols, ...rows.map((r) => cols.map((c) => ({ ...usual, ...r })[c as keyof typeof usual] ?? ''))]) }, { source: 'snapshot', syncedAt: '2026-12-26T00:00:00Z' });
    const { term } = pageSemester(rules, '2026-12-26');
    assert.deepEqual(term, spring(2027));
    const shown = ndCourses(rules, term).find((r) => r.courseId === OWN)!;
    assert.deepEqual([shown.countsTowardPhd, shown.coreArea], ['no', undefined]);
    // The search counts what the lists show: no Algorithms course by this title.
    assert.equal(courseLists(rules, term).count('Example Bridge Algorithms').cse, 0);
    assert.equal(courseLists(rules, fall(2026)).count('Example Bridge Algorithms').cse, 1);
    // The self-check reads the rule of the semester the course was taken in.
    assert.equal(resolveRuleRow(rules, OWN, fall(2026))?.coreArea, 'algorithms');
    assert.equal(resolveRuleRow(rules, OWN, spring(2027))?.coreArea, undefined);
  });

  it('every course page asks for it: none reads its rules by the date', () => {
    for (const file of ['courses-page.ts', 'reviewed-courses-page.ts', 'course-frame.ts']) {
      const src = readFileSync(new URL(`../src/ui/${file}`, import.meta.url), 'utf8');
      assert.match(src, /\bpageSemester\(rules, /, file);
      assert.doesNotMatch(src, /\b(ndCourses|courseLists|rowNotes)\([^;]*\b(currentTerm|termOfDate)\b(?![^;]*\)\.term)/, file);
    }
  });
});

describe('the day the self-check counts from: its current semester is the course pages’ (DGS 2026-12-26)', () => {
  it('the first day of the spring, from the day the pages call it current; before that and after it, the day itself', () => {
    const day = (iso: string, sheet: Term = spring(2027)) => dayInCurrentSemester(sheetOn(sheet), iso);
    for (const d of ['2026-12-20', '2026-12-26', '2026-12-31']) assert.equal(day(d), '2027-01-01', d);
    for (const d of ['2026-10-01', '2026-12-19', '2027-01-01', '2027-01-08', '2027-03-15']) assert.equal(day(d), d, d);
  });
  it('a sheet nobody has moved on holds nothing back, and one moved on to the coming fall moves nothing ahead', () => {
    for (const d of ['2026-12-26', '2027-01-01', '2027-02-10', '2027-09-01']) assert.equal(dayInCurrentSemester(sheetOn(fall(2026)), d), d, d);
    for (const d of ['2027-05-20', '2027-06-10', '2027-08-14', '2027-08-15']) assert.equal(dayInCurrentSemester(sheetOn(fall(2027)), d), d, d);
    assert.equal(dayInCurrentSemester({ courses: new Map() }, '2026-12-26'), '2026-12-26'); // no date on the sheet
  });
  it('on every day of two years, whatever the sheet is on: the semester the course pages call current, or the calendar’s while they name a coming one', () => {
    let ahead = 0;
    for (const sheet of [fall(2026), spring(2027), fall(2027), spring(2028)]) {
      const rules = sheetOn(sheet);
      for (let d = '2026-08-15'; d < '2028-08-15'; d = addDaysIso(d, 1)!) {
        const page = pageSemester(rules, d);
        const counted = dayInCurrentSemester(rules, d);
        assert.deepEqual(termOfDate(counted), page.coming ? termOfDate(d) : page.term, `${d}, sheet on ${sheet.season} ${sheet.year}`);
        assert.ok(counted >= d, 'time never runs backwards');
        if (counted === d) continue;
        ahead += 1;
        assert.ok(d.slice(5) >= '12-20' && counted === `${Number(d.slice(0, 4)) + 1}-01-01`, `${d} is read as ${counted}`);
      }
    }
    assert.equal(ahead, 24); // December 20 to 31, of the two falls a sheet here is moved on from
  });
  it('the page reads no semester from the calendar but the sheet’s own typo guard', () => {
    const src = readFileSync(new URL('../src/ui/app.ts', import.meta.url), 'utf8');
    assert.deepEqual([...src.matchAll(/^.*termOfDate\((?:realTodayIso|today\.iso)\).*$/gm)].map((m) => m[0].trim()), ['const sheetIssues = pageSheetIssues(rules, termOfDate(realTodayIso));']);
    assert.ok(src.includes('diagnosticsCard(sheetIssues)'));
  });
});

describe('what one row says about the two cards', () => {
  const row = (lastOffered: Term | undefined, offeredNow?: boolean, offeredNext?: boolean) => ({ ...(lastOffered ? { lastOffered } : {}), ...(offeredNow !== undefined ? { offeredNow } : {}), ...(offeredNext !== undefined ? { offeredNext } : {}) });
  const TODAY = fall(2026);
  it('dated the schedule’s semester: both columns as written', () => {
    assert.deepEqual(rowSchedule(fall(2026), TODAY, row(fall(2026), true, false)), { freshness: 'current', this: true, next: false });
    assert.deepEqual(rowSchedule(fall(2026), TODAY, row(fall(2026), true)), { freshness: 'current', this: true });
  });
  it('not running now, on next semester’s schedule: listed for next semester (the DGS’s report)', () => {
    // CSE 60111: last offered Spring 2026, offered_next = yes, read in Fall 2026.
    assert.deepEqual(rowSchedule(fall(2026), TODAY, row(spring(2026), undefined, true)), { freshness: 'other', next: true });
    assert.deepEqual(rowSchedule(fall(2026), TODAY, row(fall(2025), undefined, true)), { freshness: 'other', next: true });
    assert.deepEqual(rowSchedule(fall(2026), TODAY, row(undefined, undefined, true)), { freshness: 'undated', next: true });
  });
  it('an offered_now beside an earlier date is left over from when the course ran: not shown', () => {
    assert.deepEqual(rowSchedule(fall(2026), TODAY, row(spring(2026), true, false)), { freshness: 'other', next: false });
    assert.deepEqual(rowSchedule(fall(2026), TODAY, row(undefined, true)), { freshness: 'undated' });
    // The sheet rolled to Spring 2027: last semester's fall courses leave the card.
    assert.deepEqual(rowSchedule(spring(2027), TODAY, row(fall(2026), true, true)), { freshness: 'other', next: true });
  });
  it('a row dated past the semester after today’s shows nothing', () => {
    assert.deepEqual(rowSchedule(fall(2026), TODAY, row(fall(2027), true, true)), { freshness: 'ahead' });
    assert.deepEqual(rowSchedule(spring(2027), TODAY, row(spring(2027), true, true)), { freshness: 'current', this: true, next: true });
  });
  it('a summer last_offered counts as the fall that follows it', () => {
    assert.deepEqual(rowSchedule(fall(2026), TODAY, row(summer(2026), true)), { freshness: 'current', this: true });
    assert.deepEqual(rowSchedule(fall(2026), TODAY, row(summer(2025), false, true)), { freshness: 'other', next: true });
  });
  it('the sheet of 2026-11-08: 13 courses running now and 24 that are not, all on the Spring 2027 card', () => {
    const live = [...Array(13).fill(row(fall(2026), true, true)), ...Array(24).fill(row(spring(2026), undefined, true))];
    const semester = sheetSemester(live, TODAY).term;
    assert.deepEqual(semester, fall(2026));
    assert.equal(live.filter((r) => rowSchedule(semester, TODAY, r).next === true).length, 37);
    assert.equal(live.filter((r) => rowSchedule(semester, TODAY, r).this === true).length, 13);
  });
});

// Reading (c), confirmed by the DGS on 2026-11-08 with: "For (c), when there
// is such a typo, show a warning on the webpage."
describe('a last_offered too late to be true is warned about on the pages', () => {
  it('a date past the semester after today’s: one on-page warning per row, naming the cell', async () => {
    const { buildRules } = await import('./helpers.ts');
    const { lastOfferedTypoIssues, coursesPageWarnings, diagnosticsContent } = await import('../src/ui/sheet-warnings.ts');
    const rules = buildRules({ courses: [{ course_id: 'CSE 60641', set: { last_offered: 'Fall 2062' } }] });
    const issues = lastOfferedTypoIssues(rules, fall(2026));
    assert.equal(issues.length, 1);
    const [w] = issues;
    assert.equal(w!.onPage, true);
    assert.equal(w!.severity, 'warning');
    assert.equal(w!.column, 'last_offered');
    assert.match(w!.message, /^Courses row \d+ \(CSE 60641\): last_offered is Fall 2062, later than Spring 2027 — a course cannot last have been offered then, so it is taken for a typo: it does not set the semester the schedule describes, and the course is left off the schedule\. Correct the cell\.$/);
    // Shown on both pages: the course-rules page and the self-check's box.
    assert.equal(coursesPageWarnings(issues, false).masthead.length, 1);
    assert.equal(coursesPageWarnings(issues, true).notices.length, 1);
    assert.match(diagnosticsContent(issues)!.summary, /^Rules-sheet warning — for the DGS$/);
  });
  it('next semester is not a typo — dating next semester’s courses is how the schedule rolls over', async () => {
    const { buildRules } = await import('./helpers.ts');
    const { lastOfferedTypoIssues } = await import('../src/ui/sheet-warnings.ts');
    assert.deepEqual(lastOfferedTypoIssues(buildRules({ courses: [{ course_id: 'CSE 60641', set: { last_offered: 'Spring 2027' } }] }), fall(2026)), []);
    assert.deepEqual(lastOfferedTypoIssues(buildRules(), fall(2026)), [], 'the fixture sheet has none');
    // In the summer, "today's" semester is the coming fall: Spring 2028 is the limit.
    assert.deepEqual(lastOfferedTypoIssues(buildRules({ courses: [{ course_id: 'CSE 60641', set: { last_offered: 'Spring 2028' } }] }), summer(2027)), []);
    assert.equal(lastOfferedTypoIssues(buildRules({ courses: [{ course_id: 'CSE 60641', set: { last_offered: 'Fall 2028' } }] }), summer(2027)).length, 1);
  });
});

describe('an empty schedule card’s sentence (red-team RT-203)', () => {
  it('one answer, a “no”: it is NOT being offered', () => {
    assert.equal(emptyScheduleCardText(1, 'Spring 2027'), 'Only 1 course has been marked for Spring 2027 so far, and it is not being offered. The rest of the semester is not on the sheet yet.');
  });
  it('a few answers, all “no”; none at all; five or more', () => {
    assert.equal(emptyScheduleCardText(3, 'Spring 2027'), 'Only 3 courses have been marked for Spring 2027 so far, and none of them are being offered. The rest of the semester is not on the sheet yet.');
    assert.equal(emptyScheduleCardText(0, 'Spring 2027'), 'The rules sheet does not list Spring 2027 yet.');
    assert.equal(emptyScheduleCardText(7, 'Spring 2027'), 'No course is listed for Spring 2027.');
  });
  it('the card counts only the rows it could list — active CSE courses (courses-page.ts)', () => {
    const src = readFileSync(new URL('../src/ui/courses-page.ts', import.meta.url), 'utf8');
    // Since Q16 (DGS 2026-12-11) the card's own semester's row decides, its `active` included;
    // on a one-degree page, less the courses that are for the other degree alone (DGS 2026-12-29).
    assert.ok(src.includes('const onCards = (row: RuleCourse): boolean => row.active && !isNonCse(row) && !onlyOtherDegree(row, view);'));
    assert.ok(src.includes('const items = readingsHere.filter((x) => x.says === true && onCards(x.row)).map((x) => x.row);'));
    assert.ok(src.includes('const answered = readingsHere.filter((x) => onCards(x.row) && x.says !== undefined).length;'));
  });
  // Red-team RT-207's question (DGS 2026-12-11, the suggested answer): a
  // non-CSE course in a qualifier card keeps its "Offered <term>" tag, though
  // the schedule cards leave non-CSE courses out (DGS 2026-09-21).
  it('a non-CSE course keeps its qualifier-card tag; only the schedule cards leave it out (courses-page.ts)', () => {
    const src = readFileSync(new URL('../src/ui/courses-page.ts', import.meta.url), 'utf8');
    const start = src.indexOf('const taggedFor = ');
    const tag = src.slice(start, src.indexOf('};', start));
    assert.ok(tag.includes('return x.says === true && x.row.active;'), tag);
    assert.ok(!tag.includes('isNonCse'), tag);
    assert.ok(src.includes('const listedOn = (r: RuleCourse, which: ScheduleCard): boolean => taggedFor(r, which) && onCards(readingOf(r, which).row);'));
  });
});
