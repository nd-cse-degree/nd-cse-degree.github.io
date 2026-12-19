// `npm run reproduce` on a file whose app version predates the 2026-12-04 history rewrite
// (red-team RT-245): the command it printed named a commit git cannot resolve.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { ROWS_REMOVED_2026_12_19, appVersionLines, differenceLines, splitDifferences } from '../scripts/dev/reproduce-version.mts';
import { REQUIREMENT_IDS } from '../src/engine/audit.ts';

const gitWith = (known: string[], days: Record<string, string[]> = {}) => ({
  resolves: (c: string) => known.includes(c),
  commitsOn: (d: string) => days[d] ?? [],
});

describe('what reproduce says about the student’s app version (red-team RT-245)', () => {
  it('a commit this clone has: the worktree command, as before', () => {
    const lines = appVersionLines({ commit: 'abc1234', date: '2026-12-08' }, 'def5678', 'saved.json', gitWith(['abc1234']));
    assert.match(lines.join('\n'), /git worktree add \.\.\/reproduce-abc1234 abc1234 .* npm run reproduce -- saved\.json/);
  });
  it('a pre-rewrite commit: no command, the rewrite named, that day’s commits as candidates only', () => {
    const lines = appVersionLines({ commit: 'e34279d', date: '2026-10-09' }, 'def5678', 'saved.json', gitWith([], { '2026-10-09': ['1111111 2026-10-09 One change', '2222222 2026-10-09 Another change'] }));
    const text = lines.join('\n');
    assert.doesNotMatch(text, /git worktree add/);
    assert.match(text, /before the 2026-12-04 history rewrite/);
    assert.match(text, /cannot be identified/);
    assert.match(text, /1111111 2026-10-09 One change\n.*2222222 2026-10-09 Another change/);
  });
  it('a commit the 2026-12-19 rewrite renamed: that rewrite named, that day’s commits as candidates only', () => {
    const lines = appVersionLines({ commit: 'aaaa111', date: '2026-12-18' }, 'def5678', 'saved.json', gitWith([], { '2026-12-18': ['3333333 2026-12-18 A change'] }));
    const text = lines.join('\n');
    assert.doesNotMatch(text, /git worktree add/);
    assert.match(text, /before the 2026-12-19 history rewrite/);
    assert.doesNotMatch(text, /2026-12-04/);
    assert.match(text, /cannot be identified/);
    assert.match(text, /3333333 2026-12-18 A change/);
  });
  it('the same commit as this checkout: nothing more to say', () => {
    assert.equal(appVersionLines({ commit: 'def5678' }, 'def5678', 'saved.json', gitWith([])).length, 1);
  });
});

// 2026-12-19 (DGS): the steps after the coursework are dates the page shows
// and does not check. A file saved before then recorded a status for each of
// them, so its re-run is bound to list them — apart from the rows that really
// read differently, and never as a failure of the re-run.
describe('what reproduce says about the rows the page stopped checking on 2026-12-19', () => {
  // A stamp of the shape the page wrote until then (invented verdicts).
  const before: Record<string, string> = {
    'shared.gpa': 'met',
    'phd.qualifier': 'met [done]',
    'phd.qualifier.research': 'met [done]',
    'phd.rcr': 'met',
    'phd.candidacy': 'met [done]',
    'phd.candidacyAdmission': 'in_progress [upcoming]',
    'phd.dissertation.defense': 'unmet',
    'phd.dissertation.submitted': 'unmet',
    'phd.timeLimit': 'in_progress [upcoming]',
  };
  const now: Record<string, string> = {
    'shared.gpa': 'met',
    'phd.qualifier': 'met [done]',
    'phd.qualifier.research': 'date {Due by mid-Spring 2023 — 18 months after you entered the program (approximate)}',
    'phd.candidacy': 'date {Due by the end of Spring 2025 — your semester 8 (approximate)}',
    'phd.candidacyAdmission': 'date {Due by the end of Spring 2025 — your semester 8 (approximate)}',
    'phd.timeLimit': 'date {Due before Fall 2029 — the 8-year limit (approximate)}',
  };

  it('the removed rows are rows the page no longer has', () => {
    for (const id of ROWS_REMOVED_2026_12_19) assert.equal((REQUIREMENT_IDS as readonly string[]).includes(id), false, id);
    assert.deepEqual([...ROWS_REMOVED_2026_12_19].sort(), ['ms.project.report', 'ms.thesis.defense', 'ms.thesis.submitted', 'ms.thesis.topic', 'phd.dissertation.defense', 'phd.dissertation.submitted', 'phd.rcr']);
  });

  it('a file saved before: its no-longer-checked rows are listed apart, and nothing else differs', () => {
    const { noLongerChecked, other } = splitDifferences(before, now);
    assert.deepEqual(noLongerChecked.sort(), ['phd.candidacy', 'phd.candidacyAdmission', 'phd.dissertation.defense', 'phd.dissertation.submitted', 'phd.qualifier.research', 'phd.rcr', 'phd.timeLimit']);
    assert.deepEqual(other, []);
    const { lines, differs } = differenceLines(before, now);
    assert.equal(differs, false);
    assert.equal(lines[0], '7 row(s) the page no longer checks — since 2026-12-19 the steps after the coursework are dates it shows and does not check. What the page showed when the file was saved, and what it shows now:');
    assert.ok(lines.includes('  phd.rcr: met → (no row)'), lines.join('\n'));
    assert.ok(lines.includes('  phd.candidacy: met [done] → date {Due by the end of Spring 2025 — your semester 8 (approximate)}'), lines.join('\n'));
    assert.equal(lines.at(-1), 'Every other row reads as the page showed it when the file was saved (2 rows).');
  });

  it('a row the page still checks that reads differently is still a difference — beside them', () => {
    const { lines, differs } = differenceLines({ ...before, 'phd.qualifier': 'unmet [overdue]' }, now);
    assert.equal(differs, true);
    assert.ok(lines.includes('1 row(s) read differently from what the page showed when the file was saved:'), lines.join('\n'));
    assert.equal(lines.at(-1), '  phd.qualifier: unmet [overdue] → met [done]');
    assert.ok(lines.some((l) => l.includes('a difference on phd.qualifier or phd.msAlongTheWay below may come from the same change')));
  });

  it('a file saved since: a date line whose date moved is an ordinary difference, and equal ones are none', () => {
    assert.deepEqual(differenceLines(now, now), { lines: ['Every row reads as the page showed it when the file was saved (6 rows).'], differs: false });
    const moved = { ...now, 'phd.timeLimit': 'date {Due before Fall 2030 — the 8-year limit (approximate)}' };
    const { lines, differs } = differenceLines(now, moved);
    assert.equal(differs, true);
    assert.deepEqual(lines, ['1 row(s) read differently from what the page showed when the file was saved:', '  phd.timeLimit: date {Due before Fall 2029 — the 8-year limit (approximate)} → date {Due before Fall 2030 — the 8-year limit (approximate)}']);
  });

  it('a row that is new to the page, or gone for another reason, is an ordinary difference', () => {
    const { noLongerChecked, other } = splitDifferences({ 'shared.gpa': 'met', 'example.gone': 'met' }, { 'shared.gpa': 'met', 'example.new': 'unmet' });
    assert.deepEqual(noLongerChecked, []);
    assert.deepEqual(other.sort(), ['example.gone', 'example.new']);
  });
});
