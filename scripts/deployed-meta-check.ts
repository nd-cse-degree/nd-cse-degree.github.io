// Is the deployed copy of the rules this snapshot? Compares data/snapshot.json's syncedAt with the
// deployed site's data/snapshot-meta.json (the build copies it unchanged, src/data/snapshot-meta.ts).
// Exit 0: the same — nothing to do. Exit 1: different, or the site answers that it has no such
// file — the deploy should run again. Exit 2: the deployed file could not be read (no answer,
// another HTTP error, not JSON) — say so and do nothing; the next run asks again.
//
// Why (red-team RT-081, 2026-12-11): the sync starts the deploy only in the run that commits a
// changed snapshot, fire-and-forget. If that deploy failed, every later run found the snapshot
// unchanged and never started it again, so both pages kept the old "last updated" date and the old
// saved copy until someone pushed. Run by scripts/sync-commit.sh on every sync.
//
// Usage: node scripts/deployed-meta-check.ts [meta-url]. Without a URL: the GitHub Pages address
// of $GITHUB_REPOSITORY (https://<owner>.github.io/<repo>/data/snapshot-meta.json, or without
// <repo> for a repository named <owner>.github.io, which GitHub serves at the address itself).
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export type DeployedCheck = 0 | 1 | 2;

/** 0 = the deployed meta has this syncedAt, 1 = it does not (or 404), 2 = it could not be read. */
export async function compareDeployed(committedSyncedAt: string, metaUrl: string, fetchImpl: typeof fetch = fetch): Promise<{ code: DeployedCheck; line: string }> {
  let res: Response;
  try {
    res = await fetchImpl(metaUrl, { cache: 'no-store', signal: AbortSignal.timeout(30_000) });
  } catch (e) {
    return { code: 2, line: `Could not reach ${metaUrl} (${e instanceof Error ? e.message : String(e)}).` };
  }
  if (res.status === 404) return { code: 1, line: `${metaUrl} answered 404: the deployed site has no saved copy's date.` };
  if (!res.ok) return { code: 2, line: `${metaUrl} answered HTTP ${res.status}.` };
  let deployed: unknown;
  try {
    deployed = (JSON.parse(await res.text()) as { syncedAt?: unknown }).syncedAt;
  } catch {
    return { code: 2, line: `${metaUrl} is not the snapshot's meta (not JSON).` };
  }
  if (typeof deployed !== 'string') return { code: 2, line: `${metaUrl} carries no syncedAt.` };
  return deployed === committedSyncedAt
    ? { code: 0, line: `The deployed copy is this snapshot (${deployed}).` }
    : { code: 1, line: `The deployed copy is from ${deployed}; this snapshot is from ${committedSyncedAt}.` };
}

/** The GitHub Pages address of a repository's deployed meta ("owner/repo"). */
export function pagesMetaUrl(repository: string): string | undefined {
  const [owner, repo] = repository.split('/');
  if (!owner || !repo) return undefined;
  const host = `${owner.toLowerCase()}.github.io`;
  return `https://${host}/${repo.toLowerCase() === host ? '' : `${repo}/`}data/snapshot-meta.json`;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const root = join(dirname(fileURLToPath(import.meta.url)), '..');
  const committed = (JSON.parse(readFileSync(join(root, 'data', 'snapshot.json'), 'utf8')) as { syncedAt: string }).syncedAt;
  const url = process.argv[2] ?? pagesMetaUrl(process.env.GITHUB_REPOSITORY ?? '');
  if (!url) {
    console.log('No deployed address: pass one, or run where GITHUB_REPOSITORY is set.');
    process.exit(2);
  }
  const { code, line } = await compareDeployed(committed, url);
  console.log(line);
  process.exit(code);
}
