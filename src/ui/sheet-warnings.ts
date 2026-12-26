// What the pages show of the rules sheet's own issues (DGS 2026-10-12 / -13:
// a row listed twice — "show a warning on the web pages"), without the DOM so
// tests can read it (policy review round 5, item 36; DGS 2026-10-14).
import { ruleRowIn } from '../data/assemble.ts';
import type { RuleCourse, Rules, SheetIssue } from '../data/types.ts';
import { compareTerm, termLabel } from '../engine/term.ts';
import type { Term } from '../engine/types.ts';
import { lastOfferedTypos, latestDatable, sheetSemester, teachingTermOf } from './schedule-terms.ts';
import { andList } from './words.ts';

/** The rules sheet's issues as both pages show them: the sheet's own, and the
 * two that depend on today's date, which the sheet's parse does not know — a
 * last_offered too late to be true, and a course whose rows disagree about its
 * schedule. One list, so the self-check and the course-rules page never differ. */
export function pageSheetIssues(rules: Pick<Rules, 'courses' | 'issues'>, today: Term): SheetIssue[] {
  return [...rules.issues, ...lastOfferedTypoIssues(rules, today), ...scheduleRowsDisagree(rules, today)];
}

/** The warnings the pages show although the sheet has no error (SheetIssue
 * `onPage`): a university or a Notre Dame course listed twice. */
export function onPageWarnings(issues: readonly SheetIssue[]): SheetIssue[] {
  return issues.filter((i) => i.onPage === true);
}

/** The self-check's diagnostics box: every issue while the sheet has an error
 * (usability review 2026-09-05, item 19 — warnings alone are the DGS's and the
 * sync prints them), else only the on-page warnings; null when there is
 * nothing to show. */
export function diagnosticsContent(issues: readonly SheetIssue[]): { issues: SheetIssue[]; summary: string } | null {
  const errors = issues.filter((i) => i.severity === 'error').length;
  const shown = errors > 0 ? [...issues] : onPageWarnings(issues);
  if (shown.length === 0) return null;
  return {
    issues: shown,
    summary:
      errors > 0
        ? `Rules-sheet diagnostics (${errors} errors, ${issues.filter((i) => i.severity === 'warning').length} warnings) — for the DGS`
        : `Rules-sheet ${shown.length === 1 ? 'warning' : `warnings (${shown.length})`} — for the DGS`,
  };
}

/** The student's notice when a live load went without an optional tab
 * (red-team RT-074, 2026-12-11). The DGS's warning (load.ts) was shown only
 * beside a sheet error, so a student read "Waiting for the DGS" for courses
 * the DGS had approved, or quarter units counted as semester ones, with no
 * word on the page — and a reload usually brings the tab back. */
export function tabsNotLoadedNotice(rules: Pick<Rules, 'tabsNotLoaded'>): { lead: string; text: string } | null {
  const tabs = rules.tabsNotLoaded ?? [];
  if (tabs.length === 0) return null;
  const parts: string[] = [];
  const add = (what: string, so: string): number => parts.push(`${what} could not be loaded ${parts.length === 0 ? 'just now' : 'either'}, so ${so}`);
  const waiting = 'those courses show as waiting for the DGS and count no credits yet.';
  if (tabs.includes('external')) add('The DGS’s rulings on courses from other universities', waiting);
  if (tabs.includes('noncse')) add('The DGS’s rulings on Notre Dame courses outside CSE', waiting);
  if (tabs.includes('universities')) add('The list of universities’ credit systems', 'a course from another university counts its credits as its transcript prints them, unless your import recorded quarter or trimester units.');
  return { lead: 'Part of the course rules did not load.', text: `${parts.join(' ')} Reload the page to try again.` };
}

/** Where the course-rules page shows its on-page warnings: under the
 * rules-date line, and — the embedded page has no masthead — at the head of
 * the notices instead (round 5, item 17; DGS 2026-10-14). */
export function coursesPageWarnings(issues: readonly SheetIssue[], embedded: boolean): { masthead: SheetIssue[]; notices: SheetIssue[] } {
  const shown = onPageWarnings(issues);
  return embedded ? { masthead: [], notices: shown } : { masthead: shown, notices: [] };
}

/** The course-rules page's line for an on-page warning. */
export function sheetWarningText(i: SheetIssue): string {
  return `Rules sheet — for the DGS: ${i.message}`;
}

/** A `last_offered` later than the semester after today's (DGS 2026-11-08:
 * "when there is such a typo, show a warning on the webpage"): the schedule
 * already ignores it (reading (c)); this says so on both pages, as an on-page
 * warning beside the sheet's own. It depends on today's date, so the pages
 * add it when they render — the sheet's parse knows no date. */
export function lastOfferedTypoIssues(rules: Pick<Rules, 'courses'>, today: Term): SheetIssue[] {
  const latest = termLabel(latestDatable(today));
  const out: SheetIssue[] = [];
  for (const r of lastOfferedTypos([...rules.courses.values()].flat(), today)) {
    out.push({
      severity: 'warning',
      tab: r.tab,
      row: r.sheetRow,
      column: 'last_offered',
      onPage: true,
      message: `${r.tab} row ${r.sheetRow} (${r.courseId}): last_offered is ${termLabel(r.lastOffered!)}, later than ${latest} — a course cannot last have been offered then, so it is taken for a typo: it does not set the semester the schedule describes, and the course is left off the schedule. Correct the cell.`,
    });
  }
  return out.sort((a, b) => (a.row ?? 0) - (b.row ?? 0));
}

/** A course whose rows disagree in offered_now, offered_next or last_offered
 * (red-team Q16, DGS 2026-12-11: "the page also warns when a course's rows
 * disagree in these cells, so you can make them equal"). Each schedule card
 * reads the row in effect in its own semester (schedule-terms.ts
 * `cardReading`), so a yes put on one row only — the natural rollover edit —
 * counts for one card and not the other. Only the rows the schedule can still
 * read are compared: the one in effect in the schedule's semester and every
 * later one. A row a later one has replaced since is never read by a card
 * again, and keeping its cells current would be busywork. One per course. */
export function scheduleRowsDisagree(rules: Pick<Rules, 'courses'>, today: Term): SheetIssue[] {
  const all = [...rules.courses.values()];
  const semester = teachingTermOf(sheetSemester(all.flat(), today).term);
  const yesNo = (v: boolean | undefined): string => (v === undefined ? 'blank' : v ? 'yes' : 'no');
  const cells: { column: string; show: (r: RuleCourse) => string }[] = [
    { column: 'offered_now', show: (r) => yesNo(r.offeredNow) },
    { column: 'offered_next', show: (r) => yesNo(r.offeredNext) },
    { column: 'last_offered', show: (r) => (r.lastOffered ? termLabel(r.lastOffered) : 'blank') },
  ];
  const out: SheetIssue[] = [];
  for (const versions of all) {
    const inEffect = ruleRowIn(versions, semester);
    const read = versions.filter((r) => r === inEffect || (r.effectiveTerm !== undefined && compareTerm(r.effectiveTerm, semester) > 0));
    if (read.length < 2) continue;
    const bySheet = [...read].sort((a, b) => a.sheetRow - b.sheetRow);
    const differ = cells.filter((c) => new Set(bySheet.map(c.show)).size > 1);
    if (differ.length === 0) continue;
    const [first] = bySheet as [RuleCourse];
    // One row of the course stands in the other tab: each is named with its own.
    const apart = bySheet.some((r) => r.tab !== first.tab);
    const nameOf = (r: RuleCourse): string => `${apart ? `${r.tab} ` : ''}row ${r.sheetRow}`;
    const rowList = apart ? andList(bySheet.map(nameOf)) : `${first.tab} rows ${andList(bySheet.map((r) => `${r.sheetRow}`))}`;
    const what = andList(differ.map((c) => `${c.column} (${bySheet.map((r) => `${nameOf(r)}: ${c.show(r)}`).join('; ')})`));
    out.push({
      severity: 'warning',
      tab: first.tab,
      row: first.sheetRow,
      column: differ[0]!.column,
      onPage: true,
      message: `${rowList} (${first.courseId}) disagree in ${what}. Each schedule card reads the row in effect in its own semester, so a cell on another row is not read for it — make ${differ.length === 1 ? 'this cell' : 'these cells'} the same on ${bySheet.length === 2 ? 'both rows' : `all ${bySheet.length} rows`}.`,
    });
  }
  return out.sort((a, b) => (a.row ?? 0) - (b.row ?? 0));
}
