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

// ---- Rows the page stopped checking on 2026-12-19 (DGS) ----
//
// On 2026-12-19 the DGS reduced the page's checking to the course-relevant
// requirements: the research component of the qualifier, the Oral Candidacy
// Exam, admission to candidacy and both time limits became DATE LINES — a date
// the page shows and does not check, whose verdict reads "date {Due by …}" —
// and the rows below were removed. A file saved before then recorded a status
// for each, so its re-run is bound to list them; reproduce prints them apart,
// as what changed on the page, so that a row which really reads differently
// stands out.

/** The rows the page had until 2026-12-19 and has no longer. */
export const ROWS_REMOVED_2026_12_19: readonly string[] = ['phd.rcr', 'phd.dissertation.defense', 'phd.dissertation.submitted', 'ms.thesis.topic', 'ms.thesis.defense', 'ms.thesis.submitted', 'ms.project.report'];

const isDateLine = (verdict: string | undefined): boolean => verdict !== undefined && verdict.startsWith('date {');

/** A saved verdict in today's words. “Not started” became “Not met” on
 * 2026-12-24 (DGS): the row did not change, only its word. */
const inTodaysWords = (verdict: string | undefined): string | undefined => verdict?.replace('“Not started”', '“Not met”');

/** The ids whose saved verdict differs from the re-run's, split in two: the
 * rows the page no longer checks (a status then; a date line or no row now),
 * and every other difference. A date line saved as a date line and re-run with
 * another date is an ordinary difference. */
export function splitDifferences(saved: Readonly<Record<string, string>>, now: Readonly<Record<string, string>>): { noLongerChecked: string[]; other: string[] } {
  const ids = [...new Set([...Object.keys(saved), ...Object.keys(now)])].filter((id) => inTodaysWords(saved[id]) !== now[id]);
  const stopped = (id: string): boolean => saved[id] !== undefined && !isDateLine(saved[id]) && (isDateLine(now[id]) || (now[id] === undefined && ROWS_REMOVED_2026_12_19.includes(id)));
  return { noLongerChecked: ids.filter(stopped), other: ids.filter((id) => !stopped(id)) };
}

/** What reproduce prints about the rows: the ones no longer checked first,
 * then the rest — and whether a row the page still checks reads differently
 * (the script's exit code 1). */
export function differenceLines(saved: Readonly<Record<string, string>>, now: Readonly<Record<string, string>>): { lines: string[]; differs: boolean } {
  const { noLongerChecked, other } = splitDifferences(saved, now);
  const total = new Set([...Object.keys(saved), ...Object.keys(now)]).size;
  const lines: string[] = [];
  if (noLongerChecked.length > 0) {
    lines.push(`${noLongerChecked.length} row(s) the page no longer checks — since 2026-12-19 the steps after the coursework are dates it shows and does not check. What the page showed when the file was saved, and what it shows now:`);
    for (const id of noLongerChecked) lines.push(`  ${id}: ${saved[id]} → ${now[id] ?? '(no row)'}`);
    lines.push('  Until then the qualifying examination’s card also counted the research component, and the MSCSE along the way waited for the exam’s coursework to be confirmed: a difference on phd.qualifier or phd.msAlongTheWay below may come from the same change.');
    lines.push('');
  }
  if (other.length === 0) {
    lines.push(`Every ${noLongerChecked.length > 0 ? 'other ' : ''}row reads as the page showed it when the file was saved (${total - noLongerChecked.length} rows).`);
  } else {
    lines.push(`${other.length} row(s) read differently from what the page showed when the file was saved:`);
    for (const id of other) lines.push(`  ${id}: ${saved[id] ?? '(no row)'} → ${now[id] ?? '(no row)'}`);
  }
  return { lines, differs: other.length > 0 };
}
