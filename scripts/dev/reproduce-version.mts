// What `npm run reproduce` says about the app version a saved file names
// (red-team RT-245, 2026-12-11). Kept apart from reproduce.mts, which runs on
// import, so a test can call it.
//
// The stamp names the build by its 7-character commit and the commit's date
// (src/ui/stamp.ts). The 2026-12-04 history purge (DECISIONS 2026-12-04)
// renamed every commit from 2026-09-05 on and kept no old-to-new map, so a file
// saved between 2026-10-11 and 2026-12-04 names a commit no clone made since
// has. For such a name the exact build cannot be identified: the commits of
// the stamp's date are listed as candidates, never one of them as the
// student's version (a day often has several), and no worktree command is
// printed, since git could not resolve it.
//
// A second rewrite on 2026-12-19 (DECISIONS 2026-12-19) renamed the ten
// commits of 2026-12-17 to 2026-12-19 that followed the first one holding a
// student's given name in docs/STATE.md. A file saved in those three days may
// name one of them; it is answered the same way, with that rewrite named.

export interface AppStamp {
  commit: string;
  date?: string;
  modified?: boolean;
}

export interface VersionGit {
  /** Does this name resolve to a commit in this clone? */
  resolves(commit: string): boolean;
  /** `%h %cs %s` of main's first-parent commits dated `date` (YYYY-MM-DD). */
  commitsOn(date: string): string[];
}

/** The lines reproduce prints about the student's app version. */
export function appVersionLines(stamp: AppStamp, head: string, file: string, git: VersionGit): string[] {
  const lines = [`App: the student's page ran ${stamp.commit}${stamp.date ? ` (${stamp.date})` : ''}${stamp.modified ? ' with local changes' : ''}; this re-run uses the code at ${head}.`];
  if (stamp.commit === head) return lines;
  if (git.resolves(stamp.commit)) {
    lines.push(`  A difference below may come from code changed since ${stamp.commit}. To re-run with that code exactly:`);
    lines.push(`  git worktree add ../reproduce-${stamp.commit} ${stamp.commit} && cd ../reproduce-${stamp.commit} && npm ci && npm run reproduce -- ${file}`);
    return lines;
  }
  // ISO dates compare as text. Only an unresolved name reaches here, so a commit of
  // 2026-12-17 that the second rewrite left alone has already been answered above.
  const secondRewrite = stamp.date !== undefined && stamp.date >= '2026-12-17' && stamp.date <= '2026-12-19';
  lines.push(secondRewrite
    ? `  ${stamp.commit} is not in this clone: it names a build from before the 2026-12-19 history rewrite, which renamed ten commits of 2026-12-17 to 2026-12-19. The exact build cannot be identified.`
    : `  ${stamp.commit} is not in this clone: it names a build from before the 2026-12-04 history rewrite, which renamed every commit from 2026-09-05 on. The exact build cannot be identified.`);
  const candidates = stamp.date ? git.commitsOn(stamp.date) : [];
  if (candidates.length > 0) {
    lines.push(`  Commits of ${stamp.date} after the rewrite — the student's build was one of these or close to them (the stamp cannot say which):`);
    for (const c of candidates) lines.push(`    ${c}`);
  } else {
    lines.push(`  No commit on main is dated ${stamp.date ?? 'that day'}; a difference below may come from code changed since then.`);
  }
  return lines;
}
