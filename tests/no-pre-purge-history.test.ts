// No commit from before the 2026-12-04 history purge comes back (DGS 2026-12-04: “Real records
// should never appear on Github. On Github, only synthetic ones can be posted.” — “remove them
// from history as well”). The purge rewrote every commit from the first one that held a real
// record, but a clone made before it still holds the old commits, and GitHub warns that one
// `git pull` then `git push` from such a clone puts them back (“High risk of recontamination”,
// GitHub Docs › Removing sensitive data from a repository). CLAUDE.md's routine merges
// origin/main, runs `npm test` and only then pushes, so this test stops that push: it fails when
// HEAD's history holds one of the old commits. Every rewritten commit descends from the first
// changed one, so that commit alone would do; the two pull requests' old tips, which GitHub
// still advertises, are listed too. The old tip of `main`, which no ref names, is not: printed
// here it only pointed a reader at a commit GitHub still serves by hash (red-team RT-220). A clone without these objects (any clone made since, CI's shallow
// checkout) passes; outside a git checkout the test is skipped.
//
// The second purge, 2026-12-19 (DGS: “Rewrite and force-push”; DECISIONS 2026-12-19): a quoted
// request in docs/STATE.md had carried a student's given name since 2026-12-17. The ten commits
// from the first that held it were rewritten, and its first commit is listed below for the same
// reason — a clone made before that day still holds it.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { describe, it } from 'node:test';

const PRE_PURGE: Record<string, string> = {
  '8796a6586cd31a4908da19fd9930b52ceb5083cd': 'the first commit the purge rewrote, 2026-09-05',
  '3ccffee6349bab51e0b2be549e87c4a1bf5b1108': 'pull request #1 before the purge',
  '4dab8be627a3a445c2629a6f35b916db810b3f0d': 'pull request #2 before the purge',
  '86ff8fdea01e7eb49725233225640d3ca9fce4a7': 'the first commit the 2026-12-19 purge rewrote, 2026-12-17',
};

const git = (args: string[]) => spawnSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });

describe('no commit from before the history purges of 2026-12-04 and 2026-12-19', () => {
  const inCheckout = git(['rev-parse', '--is-inside-work-tree']).stdout?.trim() === 'true';
  it('HEAD’s history holds none of the rewritten commits', { skip: inCheckout ? false : 'not a git checkout' }, () => {
    // `git merge-base --is-ancestor` answers 0 for an ancestor (or HEAD itself), 1 for a commit
    // that is not one, and 128 for a commit this clone does not have.
    const found = Object.entries(PRE_PURGE)
      .filter(([sha]) => git(['merge-base', '--is-ancestor', sha, 'HEAD']).status === 0)
      .map(([sha, what]) => `${sha.slice(0, 10)} (${what})`);
    assert.deepEqual(found, [],
      'This clone holds commits from before a history purge (2026-12-04, 2026-12-19), which carry real records or a student’s name. ' +
      'Do not push it: delete this clone, clone the repository again and redo the change there (docs/STATE.md).');
  });
});
