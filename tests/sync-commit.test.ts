// The sheet sync's commit step, scripts/sync-commit.sh, run against throwaway repositories with a
// stub `gh` (red-team RT-274, RT-081, 2026-12-11) — GitHub Actions cannot run here, but the git
// half and the decisions can. And scripts/deployed-meta-check.ts's comparison.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { compareDeployed, pagesMetaUrl } from '../scripts/deployed-meta-check.ts';

const SCRIPT = fileURLToPath(new URL('../scripts/sync-commit.sh', import.meta.url));
const dirs: string[] = [];
after(() => {
  for (const d of dirs) rmSync(d, { recursive: true, force: true });
});

// Git isolated from this machine's own settings (signing, hooks, default branch).
const ENV = { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1', GIT_AUTHOR_NAME: 'Test', GIT_AUTHOR_EMAIL: 'test@example.test', GIT_COMMITTER_NAME: 'Test', GIT_COMMITTER_EMAIL: 'test@example.test' };
const git = (cwd: string, ...args: string[]) => {
  const r = spawnSync('git', args, { cwd, env: ENV, encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`git ${args.join(' ')}: ${r.stderr}`);
  return r.stdout.trim();
};
const snapshot = (syncedAt: string) => JSON.stringify({ schemaVersion: 1, syncedAt, csv: {} }) + '\n';

/** A remote holding one commit (X), and a stub gh that logs its arguments. */
function setUp() {
  const root = mkdtempSync(join(tmpdir(), 'sync-commit-'));
  dirs.push(root);
  git(root, 'init', '-q', '--bare', '-b', 'main', 'remote.git');
  const remote = join(root, 'remote.git');
  git(root, 'clone', '-q', remote, 'seed');
  const seed = join(root, 'seed');
  mkdirSync(join(seed, 'data'), { recursive: true });
  writeFileSync(join(seed, 'data', 'snapshot.json'), snapshot('2026-12-01T00:00:00Z'));
  writeFileSync(join(seed, 'app.txt'), 'v1\n');
  git(seed, 'add', '.');
  git(seed, 'commit', '-q', '-m', 'X');
  git(seed, 'push', '-q', 'origin', 'HEAD:main');
  const x = git(seed, 'rev-parse', 'HEAD');
  const log = join(root, 'gh.log');
  const gh = join(root, 'gh');
  writeFileSync(gh, `#!/bin/sh\necho "$@" >> '${log}'\n`);
  chmodSync(gh, 0o755);
  const exit2 = join(root, 'meta-unreadable');
  writeFileSync(exit2, '#!/bin/sh\nexit 2\n');
  chmodSync(exit2, 0o755);
  /** A runner checked out at X, as actions/checkout does, its snapshot rewritten (or not). */
  const runner = (name: string, syncedAt?: string) => {
    git(root, 'clone', '-q', remote, name);
    const dir = join(root, name);
    git(dir, 'checkout', '-q', '-B', 'main', x);
    if (syncedAt) writeFileSync(join(dir, 'data', 'snapshot.json'), snapshot(syncedAt));
    return dir;
  };
  const run = (dir: string, metaCheck = 'true') => spawnSync('bash', [SCRIPT], { cwd: dir, env: { ...ENV, GITHUB_SHA: x, GH: gh, META_CHECK: metaCheck }, encoding: 'utf8' });
  const dispatched = () => {
    try {
      return readFileSync(log, 'utf8').trim().split('\n');
    } catch {
      return [];
    }
  };
  const remoteMain = () => git(root, '--git-dir', remote, 'rev-parse', 'main');
  const remoteSnapshot = () => git(root, '--git-dir', remote, 'show', 'main:data/snapshot.json');
  return { root, seed, x, runner, run, dispatched, remoteMain, remoteSnapshot, exit2, remote };
}

describe('scripts/sync-commit.sh (red-team RT-274, RT-081)', () => {
  it('a changed snapshot on an unmoved main: committed, pushed, the deploy started', () => {
    const t = setUp();
    const r = t.run(t.runner('runner', '2026-12-11T00:00:00Z'));
    assert.equal(r.status, 0, r.stderr);
    assert.match(t.remoteSnapshot(), /2026-12-11T00:00:00Z/);
    assert.deepEqual(t.dispatched(), ['workflow run deploy.yml --ref main']);
  });

  it('main moved by a code commit after checkout: no stale push, a fresh sync started, green (RT-274)', () => {
    const t = setUp();
    const dir = t.runner('runner', '2026-12-11T00:00:00Z');
    writeFileSync(join(t.seed, 'app.txt'), 'v2\n');
    git(t.seed, 'commit', '-q', '-am', 'a code change');
    git(t.seed, 'push', '-q', 'origin', 'HEAD:main');
    const moved = t.remoteMain();
    const r = t.run(dir);
    assert.equal(r.status, 0, r.stderr);
    assert.equal(t.remoteMain(), moved, 'nothing pushed from the stale base');
    assert.doesNotMatch(t.remoteSnapshot(), /2026-12-11/);
    assert.deepEqual(t.dispatched(), ['workflow run sync-sheet.yml --ref main']);
  });

  it('two runs from the same tip: the first deploys, the second starts a fresh sync and ends green (RT-274)', () => {
    const t = setUp();
    const first = t.runner('first', '2026-12-11T00:00:00Z');
    const second = t.runner('second', '2026-12-11T00:05:00Z');
    assert.equal(t.run(first).status, 0);
    const r = t.run(second);
    assert.equal(r.status, 0, r.stderr);
    assert.match(t.remoteSnapshot(), /2026-12-11T00:00:00Z/, "the first run's snapshot stands");
    assert.deepEqual(t.dispatched(), ['workflow run deploy.yml --ref main', 'workflow run sync-sheet.yml --ref main']);
  });

  it('a push refused while main did not move: red, nothing started — it cannot loop (RT-274)', () => {
    const t = setUp();
    const hook = join(t.remote, 'hooks', 'pre-receive');
    writeFileSync(hook, '#!/bin/sh\necho refused >&2\nexit 1\n');
    chmodSync(hook, 0o755);
    const r = t.run(t.runner('runner', '2026-12-11T00:00:00Z'));
    assert.equal(r.status, 1);
    assert.deepEqual(t.dispatched(), []);
  });

  it('an unchanged snapshot: the deploy starts again only when the deployed copy differs (RT-081)', () => {
    const t = setUp();
    const dir = t.runner('runner');
    assert.equal(t.run(dir, 'true').status, 0);
    assert.deepEqual(t.dispatched(), [], 'the same copy: nothing to do');
    const unreadable = t.run(dir, t.exit2);
    assert.equal(unreadable.status, 0);
    assert.match(unreadable.stdout, /not redeploying/);
    assert.deepEqual(t.dispatched(), [], 'cannot tell: nothing started, still green');
    assert.equal(t.run(dir, 'false').status, 0);
    assert.deepEqual(t.dispatched(), ['workflow run deploy.yml --ref main'], 'a different copy: the deploy again');
    assert.equal(t.remoteMain(), t.x, 'and nothing committed');
  });
});

describe('scripts/deployed-meta-check.ts (RT-081)', () => {
  const answer = (status: number, body: string) => (async () => new Response(body, { status })) as unknown as typeof fetch;
  const URL_ = 'https://example.test/data/snapshot-meta.json';
  it('the same syncedAt: 0; another: 1; the site without the file: 1', async () => {
    assert.equal((await compareDeployed('2026-12-08T00:00:00Z', URL_, answer(200, '{"syncedAt":"2026-12-08T00:00:00Z","tabs":{}}'))).code, 0);
    assert.equal((await compareDeployed('2026-12-09T00:00:00Z', URL_, answer(200, '{"syncedAt":"2026-12-08T00:00:00Z","tabs":{}}'))).code, 1);
    assert.equal((await compareDeployed('2026-12-09T00:00:00Z', URL_, answer(404, 'Not Found'))).code, 1);
  });
  it('what cannot be read is 2 — no answer, another error, not JSON, no syncedAt', async () => {
    const throws = (async () => {
      throw new TypeError('fetch failed');
    }) as unknown as typeof fetch;
    for (const f of [throws, answer(500, ''), answer(200, '<html>'), answer(200, '{"tabs":{}}')]) {
      assert.equal((await compareDeployed('2026-12-09T00:00:00Z', URL_, f)).code, 2);
    }
  });
  it('the Pages address of a repository', () => {
    // The app's repository since 2026-12-21: named after its address, which has no path.
    assert.equal(pagesMetaUrl('nd-cse-degree-check/nd-cse-degree-check.github.io'), 'https://nd-cse-degree-check.github.io/data/snapshot-meta.json');
    assert.equal(pagesMetaUrl('Some-Owner/Another-Name'), 'https://some-owner.github.io/Another-Name/data/snapshot-meta.json');
    assert.equal(pagesMetaUrl(''), undefined);
  });
});

// Red-team RT-240: the reachability step named three tabs while the sync fetches five, and the
// docs told the DGS to re-check "the four tabs". Every published tab is named in both.
describe('the published tabs, counted alike (red-team RT-240)', () => {
  const urls = JSON.parse(readFileSync(new URL('../data/sheet-urls.json', import.meta.url), 'utf8')) as Record<string, unknown>;
  const tabs = Object.keys(urls).filter((k) => k !== '_comment' && k !== 'sheet_edit_url').sort();
  it('the sync workflow checks every tab it fetches', () => {
    const workflow = readFileSync(new URL('../.github/workflows/sync-sheet.yml', import.meta.url), 'utf8');
    const loop = workflow.match(/for tab in ([a-z ]+); do/);
    assert.ok(loop, 'the reachability loop was not found');
    assert.deepEqual(loop[1]!.trim().split(/\s+/).sort(), tabs);
  });
  it('the guides never say "the four tabs"', () => {
    for (const doc of ['../README.md', '../MAINTENANCE.md']) {
      assert.doesNotMatch(readFileSync(new URL(doc, import.meta.url), 'utf8'), /the four tabs/, doc);
    }
  });
});
