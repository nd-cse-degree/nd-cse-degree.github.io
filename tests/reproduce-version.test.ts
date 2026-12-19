// `npm run reproduce` on a file whose app version predates the 2026-12-04 history rewrite
// (red-team RT-245): the command it printed named a commit git cannot resolve.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { appVersionLines } from '../scripts/dev/reproduce-version.mts';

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
