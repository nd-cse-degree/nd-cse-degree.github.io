// The sample sheet (data/*.sample.csv) is "this exact schema in miniature" (data/README.md): a
// maintainer rebuilding the sheet copies it. Red-team RT-243 (2026-12-11): it still carried the
// retired current_semester row, called REQUIRED for the schedule cards, and a course marked as
// offered this semester beside an older last_offered. The samples must raise no warning of their
// own and show the schedule's mechanism as it is.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { rulesFromCsvTexts } from '../src/data/assemble.ts';
import { SHEET_TABS } from '../src/data/types.ts';
import { rowSchedule, sheetSemester } from '../src/ui/schedule-terms.ts';

const tab = (name: string): string => readFileSync(new URL(`../data/${name}.sample.csv`, import.meta.url), 'utf8');
const rules = rulesFromCsvTexts(
  { courses: tab('courses'), parameters: tab('parameters'), categories: tab('categories'), external: tab('external'), universities: tab('universities'), noncse: tab('noncse') },
  { source: 'live', syncedAt: '2026-12-10T00:00:00Z' },
);

describe('the sample sheet (red-team RT-243)', () => {
  it('holds every tab the app reads, and the two tabs of Notre Dame courses have the same columns', () => {
    for (const name of SHEET_TABS) assert.ok(tab(name).length > 0, name);
    assert.equal(tab('noncse').split('\n')[0], tab('courses').split('\n')[0]);
  });
  it('raises only the two title warnings the live sheet raises for the same courses', () => {
    const issues = rules.issues.map((i) => `${i.severity}: ${i.message}`);
    assert.equal(issues.filter((i) => /current_semester/.test(i)).length, 0, issues.join('\n'));
    assert.equal(rules.issues.length, 2, issues.join('\n'));
    for (const i of rules.issues) assert.match(i.message, /title sounds like research\/seminar work/);
  });
  it('marks a course offered this semester only on a row dated this semester', () => {
    const today = { season: 'fall' as const, year: 2026 };
    const rows = [...rules.courses.values()].flat();
    const { term } = sheetSemester(rows, today);
    const stale = rows.filter((r) => r.offeredNow === true && rowSchedule(term, today, r).freshness !== 'current');
    assert.deepEqual(stale.map((r) => r.courseId), []);
  });
});
