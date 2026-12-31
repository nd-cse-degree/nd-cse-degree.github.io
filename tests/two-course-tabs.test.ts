// The sheet's two tabs of Notre Dame courses (DGS 2026-12-26: leave the CSE courses in the
// Courses tab, and make one more tab for the non-CSE courses). Where a row stands changes
// nothing a student or a visitor sees: every invented record, and the course pages, read the
// same from one tab, from two, and with a row in the wrong one. Invented rows only.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { type CsvTexts, rulesFromCsvTexts } from '../src/data/assemble.ts';
import { isCseNumber } from '../src/data/course-id.ts';
import { parseCsv, serializeCsv } from '../src/data/csv.ts';
import { rulesFingerprint } from '../src/data/fingerprint.ts';
import type { RuleCourse, Rules, SheetIssue } from '../src/data/types.ts';
import { audit } from '../src/engine/audit.ts';
import { buildCombinedReviewRequest } from '../src/ui/review-request.ts';
import { courseLists, ndCourses } from '../src/ui/course-lists.ts';
import { sheetSemester } from '../src/ui/schedule-terms.ts';
import { onPageWarnings, pageSheetIssues } from '../src/ui/sheet-warnings.ts';
import { allScenarios, applyPatch, fixtureCsvTexts } from './helpers.ts';

const FALL_2026 = { season: 'fall' as const, year: 2026 };
const rulesOf = (texts: CsvTexts): Rules => rulesFromCsvTexts(texts, { source: 'snapshot', syncedAt: '2026-08-31T00:00:00Z' });
const [HEAD = []] = parseCsv(fixtureCsvTexts().courses);
const USUAL: Record<string, string> = { title: 'Invented Course', credit_min: '3', credit_max: '3', credits_default: '3', course_type: 'regular', counts_toward_mscse: 'adgs_approval', counts_toward_phd: 'yes', active: 'yes', last_offered: 'Fall 2026', rules_effective_term: 'Fall 2026', dgs_reviewed: 'yes' };
const row = (course_id: string, cells: Record<string, string> = {}): string[] => HEAD.map((h) => cells[h] ?? (h === 'course_id' ? course_id : h === 'level' ? /\d/.exec(course_id)![0] : (USUAL[h] ?? '')));
const tab = (...rows: string[][]): string => serializeCsv([HEAD, ...rows]);

/** The same rows three ways: every course in Courses, as before the new tab; the two tabs; and
 * the two tabs with every row in Courses all the same. */
function threeWays(texts: CsvTexts, extra: string[][] = []): { one: Rules; two: Rules; wrong: Rules } {
  const { noncse, ...rest } = texts;
  const [head = [], ...rows] = parseCsv(texts.courses);
  const all = [...rows.filter((r) => r.some((c) => c !== '')), ...(noncse === undefined ? [] : parseCsv(noncse).slice(1)), ...extra];
  const cse = (r: string[]): boolean => isCseNumber((r[head.indexOf('course_id')] ?? '').trim());
  const courses = serializeCsv([head, ...all]);
  return {
    one: rulesOf({ ...rest, courses }),
    two: rulesOf({ ...rest, courses: serializeCsv([head, ...all.filter(cse)]), noncse: serializeCsv([head, ...all.filter((r) => !cse(r))]) }),
    wrong: rulesOf({ ...rest, courses, noncse: serializeCsv([head]) }),
  };
}
/** What a value says, but for where a rule's row stands in the sheet. */
const said = (value: unknown): string => JSON.stringify(value, (key, v: unknown) => (key === 'tab' || key === 'sheetRow' ? undefined : v));

describe('one tab of Notre Dame courses or two: the same results', () => {
  it('every invented record, with a ruling for each of its courses outside CSE', () => {
    let ruled = 0;
    for (const { name, today, rules, student } of allScenarios()) {
      const texts = applyPatch(fixtureCsvTexts(), rules?.patch);
      const listed = new Set([texts.courses, texts.noncse ?? ''].flatMap((t) => parseCsv(t).map((r) => r[0])));
      const ids = [...new Set(student.courses.map((c) => c.courseId))].filter((id) => /^[A-Z]{2,5} \d{5}$/.test(id) && !isCseNumber(id) && !listed.has(id));
      const { one, two, wrong } = threeWays(texts, ids.map((id) => row(id)));
      const report = said(audit(student, one, today));
      assert.equal(said(audit(student, two, today)), report, name);
      assert.equal(said(audit(student, wrong, today)), report, `${name}, its rows in the wrong tab`);
      if (ids.length > 0 && said(audit(student, rulesOf(texts), today)) !== report) ruled++;
    }
    // Not for want of such courses: these records read differently once the rows are there.
    assert.ok(ruled >= 5, `${ruled} records`);
  });

  it('the course pages: the same lists, in the same order, with the same counts', () => {
    const snapshot = (JSON.parse(readFileSync(new URL('../data/snapshot.json', import.meta.url), 'utf8')) as { csv: CsvTexts }).csv;
    for (const texts of [fixtureCsvTexts(), snapshot]) {
      const { one, two, wrong } = threeWays(texts, [row('EE 69991'), row('EE 69992', { active: 'no' })]);
      for (const rules of [two, wrong]) {
        assert.equal(said(ndCourses(rules, FALL_2026).filter((r) => isCseNumber(r.courseId))), said(ndCourses(one, FALL_2026).filter((r) => isCseNumber(r.courseId))));
        assert.equal(said(ndCourses(rules, FALL_2026).filter((r) => !isCseNumber(r.courseId))), said(ndCourses(one, FALL_2026).filter((r) => !isCseNumber(r.courseId))));
        for (const q of ['', 'EE 6999', 'invented']) assert.deepEqual(courseLists(rules, FALL_2026).count(q), courseLists(one, FALL_2026).count(q), q);
      }
      assert.ok(courseLists(two, FALL_2026).count('')['non-cse']! >= 2);
    }
  });

  it('the schedule’s semester is read from the two tabs together', () => {
    const now = (id: string, last_offered: string): string[] => row(id, { last_offered, offered_now: 'yes' });
    const semester = (courses: string[][], noncse: string[][]) => sheetSemester([...rulesOf({ ...fixtureCsvTexts(), courses: tab(...courses), noncse: tab(...noncse) }).courses.values()].flat(), FALL_2026).term;
    const spring = [now('EE 69991', 'Spring 2027'), now('EE 69992', 'Spring 2027')];
    assert.deepEqual(semester([now('CSE 69991', 'Fall 2026')], spring), { season: 'spring', year: 2027 });
    assert.deepEqual(semester([now('CSE 69991', 'Fall 2026'), now('CSE 69992', 'Fall 2026'), now('CSE 69993', 'Fall 2026')], spring), FALL_2026);
  });
});

describe('a row in the wrong tab, and a course in both', () => {
  const read = (courses: string[][], noncse: string[][]): { issues: SheetIssue[]; rules: Rules; rule: (id: string) => RuleCourse } => {
    const rules = rulesOf({ ...fixtureCsvTexts(), courses: tab(...courses), noncse: tab(...noncse) });
    return { rules, issues: rules.issues.filter((i) => i.tab === 'Courses' || i.tab === 'NonCSECourses'), rule: (id) => rules.courses.get(id)!.at(-1)! };
  };
  const messages = (issues: SheetIssue[]): string[] => issues.map((i) => `${i.severity}: ${i.message}`);

  it('a row in the wrong tab is read; the sync’s log says where it belongs, the page nothing', () => {
    const { issues, rules, rule } = read([row('CSE 69991'), row('EE 69991')], [row('CSE 69992')]);
    assert.deepEqual(messages(issues), [
      'warning: Courses row 3 (EE 69991) is not a CSE course: it belongs in the NonCSECourses tab. It is read all the same.',
      'warning: NonCSECourses row 2 (CSE 69992) is a CSE course: it belongs in the Courses tab. It is read all the same.',
    ]);
    assert.deepEqual(onPageWarnings(pageSheetIssues(rules, FALL_2026)), []);
    assert.equal(rule('EE 69991').countsTowardPhd, 'yes');
    assert.equal(rule('CSE 69992').countsTowardPhd, 'yes');
  });

  it('the same row in both tabs is said in the log alone', () => {
    const { issues, rules, rule } = read([row('CSE 69991'), row('EE 69991')], [row('EE 69991')]);
    assert.deepEqual(messages(issues), ['warning: Courses row 3 repeats EE 69991, which is in NonCSECourses row 2: delete it from Courses.']);
    assert.deepEqual(onPageWarnings(pageSheetIssues(rules, FALL_2026)), []);
    assert.equal(rules.courses.get('EE 69991')!.length, 1);
    assert.equal(rule('EE 69991').tab, 'NonCSECourses');
  });

  it('two rows that differ: the one in the course’s own tab is used, and the page says so', () => {
    const { issues, rules, rule } = read([row('EE 69991', { counts_toward_phd: 'no' }), row('CSE 69991')], [row('EE 69991'), row('CSE 69991', { counts_toward_phd: 'no' })]);
    assert.deepEqual(messages(issues), [
      'warning: EE 69991 is in Courses row 2 and in NonCSECourses row 2, and the two rows differ. The NonCSECourses row is used; delete the Courses row.',
      'warning: CSE 69991 is in NonCSECourses row 3 and in Courses row 3, and the two rows differ. The Courses row is used; delete the NonCSECourses row.',
    ]);
    assert.equal(onPageWarnings(pageSheetIssues(rules, FALL_2026)).length, 2);
    assert.equal(rule('EE 69991').countsTowardPhd, 'yes');
    assert.equal(rule('CSE 69991').countsTowardPhd, 'yes');
  });

  it('two terms of one course may stand in different tabs: both are read', () => {
    const { rules, issues } = read([row('EE 69991', { counts_toward_phd: 'no' })], [row('EE 69991', { rules_effective_term: 'Fall 2027' })]);
    assert.deepEqual(rules.courses.get('EE 69991')!.map((r) => [r.effectiveTerm?.year, r.countsTowardPhd]), [[2026, 'no'], [2027, 'yes']]);
    assert.equal(issues.length, 1, 'only that the first belongs in the other tab');
    // Each is named with its own tab when their schedule cells disagree.
    const apart = read([row('EE 69991', { offered_next: 'yes' })], [row('EE 69991', { rules_effective_term: 'Spring 2027' })]);
    const said = onPageWarnings(pageSheetIssues(apart.rules, FALL_2026)).map((i) => i.message);
    assert.equal(said.length, 1);
    assert.match(said[0]!, /^Courses row 2 and NonCSECourses row 2 \(EE 69991\) disagree in offered_next \(Courses row 2: yes; NonCSECourses row 2: blank\)\. /);
  });

  it('a mistake in the new tab is reported under its own name', () => {
    const { issues, rules } = read([row('CSE 69991')], [row('EE 69991', { course_type: 'regulr' }), row('EE 6999'), row('EE 69993'), row('EE 69993')]);
    assert.deepEqual(issues.map((i) => i.tab), ['NonCSECourses', 'NonCSECourses', 'NonCSECourses']);
    assert.match(issues[0]!.message, /^NonCSECourses row 2 \(EE 69991\), column course_type: 'regulr' is not one of /);
    assert.match(issues[1]!.message, /^NonCSECourses row 3, column course_id: 'EE 6999' is not in the form 'CSE 60641'/);
    assert.match(issues[2]!.message, /^NonCSECourses row 5 repeats EE 69993 with the same rules_effective_term \(already in row 4\) — the last row wins/);
    assert.equal(rules.courses.has('EE 69991'), false);
    // A renamed column, too.
    const renamed = rulesOf({ ...fixtureCsvTexts(), noncse: tab(row('EE 69991')).replace('counts_toward_phd', 'counts_for_phd') });
    assert.ok(renamed.issues.some((i) => i.severity === 'error' && i.message.startsWith("The NonCSECourses tab has no 'counts_toward_phd' column")));
  });
});

describe('the rules from before the tab existed', () => {
  it('hold the other departments’ rows in Courses, and nothing is misplaced', () => {
    const { noncse: _, ...before } = fixtureCsvTexts();
    const rules = rulesOf({ ...before, courses: tab(row('CSE 69991'), row('EE 69991')) });
    assert.deepEqual(rules.issues.filter((i) => i.tab === 'Courses'), []);
    assert.equal(rules.courses.get('EE 69991')![0]!.countsTowardPhd, 'yes');
  });

  it('keep the fingerprint their results were stamped with', () => {
    const before: CsvTexts = { courses: 'course_id,title\nCSE 60001,Alpha\n', parameters: 'key,value\nx,1\n', categories: 'g\n', external: 'university\nU\n', universities: 'university\nU\n' };
    assert.equal(rulesFingerprint(before), '89bef96c', 'made with the app of 2026-12-26, before the tab');
    assert.notEqual(rulesFingerprint({ ...before, noncse: 'course_id,title\n' }), '89bef96c');
  });
});

describe('the review request’s rows for the sheet', () => {
  const pending = (courseId: string, title: string) => ({ courseId, title, credits: 3, grade: 'A', termText: 'Fall 2026', reason: 'not in the course rules yet', unlisted: true });
  const rowsFor = (...nd: ReturnType<typeof pending>[]): string => {
    const { text } = buildCombinedReviewRequest({ priorStudy: 'None', nd, external: [] });
    return text.slice(text.indexOf('Rows for the rules sheet'), text.indexOf('Course details:')).trim();
  };
  it('stand under the tab each belongs in', () => {
    assert.equal(
      rowsFor(pending('EE 69991', 'Invented Signals'), pending('CSE 69991', 'Invented Systems')),
      'Rows for the rules sheet — Courses tab:\n\nCSE 69991\tInvented Systems\n\nRows for the rules sheet — NonCSECourses tab:\n\nEE 69991\tInvented Signals',
    );
  });
  it('and a tab with none is not named', () => {
    assert.doesNotMatch(rowsFor(pending('EE 69991', 'Invented Signals')), /— Courses tab/);
    assert.doesNotMatch(rowsFor(pending('CSE 69991', 'Invented Systems')), /NonCSECourses/);
  });
});
