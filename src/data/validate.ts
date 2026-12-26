// Cross-tab validation + semantic warnings. Everything lands in Rules.issues as
// plain English for the DGS diagnostics panel.
import { termIndex } from '../engine/term.ts';
import { isCseNumber } from './course-id.ts';
import type { CoursesTab, RuleCourse, SheetIssue } from './types.ts';
import { RESERVED_GROUP_CODES } from './types.ts';

/** The tab a course belongs in, by its number (DGS 2026-12-26: the CSE courses stay in
 * Courses, the other departments' have NonCSECourses). A row in the other one is read all the
 * same: only the sync's log says so. */
const homeOf = (c: RuleCourse): CoursesTab => (isCseNumber(c.courseId) ? 'Courses' : 'NonCSECourses');

/** The rows of both tabs, checked. `apart`: the sheet (or saved copy) has the NonCSECourses
 * tab; without it, every row is where it belongs. */
export function validateCourses(
  courses: RuleCourse[],
  coreAreas: { code: string }[],
  categoryGroups: { code: string }[],
  issues: SheetIssue[],
  apart = false,
): RuleCourse[] {
  const coreCodes = new Set(coreAreas.map((c) => c.code));
  const groupCodes = new Set([...categoryGroups.map((c) => c.code), ...RESERVED_GROUP_CODES]);

  const kept: RuleCourse[] = [];
  // Two rows for one course and rules_effective_term: the LAST row wins, as
  // in the ExternalCourses and Universities tabs, with a warning the web
  // pages show until the older row is deleted (DGS 2026-10-13: "Yes. Follow
  // with the same on-page warning." — it used to keep the first, as an error).
  // Of two rows in the two tabs, the one in the course's own tab wins.
  const dupKeyOf = (c: RuleCourse): string => `${c.courseId}|${c.effectiveTerm ? termIndex(c.effectiveTerm) : 'always'}`;
  const lastOf = new Map<string, RuleCourse>();
  for (const c of courses) {
    const other = lastOf.get(dupKeyOf(c));
    if (other === undefined || c.tab === homeOf(c) || other.tab !== homeOf(other)) lastOf.set(dupKeyOf(c), c);
  }
  for (let c of courses) {
    const last = lastOf.get(dupKeyOf(c))!;
    if (last !== c && last.tab === c.tab) {
      issues.push({
        severity: 'warning',
        tab: last.tab,
        row: last.sheetRow,
        message: duplicateMessage(c, last),
        onPage: true,
      });
      continue;
    }
    if (last !== c) {
      // The two tabs may hold a course for a moment, while its row is being moved: said on the
      // page only where the rows differ, for then one of them is wrong.
      const same = sameRule(c, last);
      issues.push({
        severity: 'warning',
        tab: c.tab,
        row: c.sheetRow,
        message: same
          ? `${c.tab} row ${c.sheetRow} repeats ${c.courseId}, which is in ${last.tab} row ${last.sheetRow}: delete it from ${c.tab}.`
          : `${c.courseId} is in ${c.tab} row ${c.sheetRow} and in ${last.tab} row ${last.sheetRow}, and the two rows differ. The ${last.tab} row is used; delete the ${c.tab} row.`,
        ...(same ? {} : { onPage: true }),
      });
      continue;
    }
    if (apart && c.tab !== homeOf(c)) {
      issues.push({
        severity: 'warning',
        tab: c.tab,
        row: c.sheetRow,
        column: 'course_id',
        message: `${c.tab} row ${c.sheetRow} (${c.courseId}) is ${isCseNumber(c.courseId) ? 'a' : 'not a'} CSE course: it belongs in the ${homeOf(c)} tab. It is read all the same.`,
      });
    }

    if (c.coreArea && !coreCodes.has(c.coreArea)) {
      issues.push({
        severity: 'error',
        tab: c.tab,
        row: c.sheetRow,
        column: 'core_area',
        message: `${c.tab} row ${c.sheetRow} (${c.courseId}), column core_area: '${c.coreArea}' is not in the Categories tab's core list (${[...coreCodes].join(', ')}) — ignored.`,
      });
      c = { ...c, coreArea: undefined, coreAreaUnread: true };
    }
    // A cell may now name several groups (DGS 2026-09-08): each code is
    // checked on its own, the good ones are kept, and only the bad ones are
    // reported — a typo in one code must not throw away the others.
    if (c.categoryGroups && c.categoryGroups.length > 0) {
      const bad = c.categoryGroups.filter((g) => !groupCodes.has(g));
      if (bad.length > 0) {
        issues.push({
          severity: 'error',
          tab: c.tab,
          row: c.sheetRow,
          column: 'category_group',
          message: `${c.tab} row ${c.sheetRow} (${c.courseId}), column category_group: ${bad.map((g) => `'${g}'`).join(', ')} ${bad.length === 1 ? 'is' : 'are'} not in the Categories tab's group list (${[...groupCodes].join(', ')}) — ignored. A cell may name one group, or several separated by ';'.`,
        });
        const goodGroups = c.categoryGroups.filter((g) => groupCodes.has(g));
        c = { ...c, ...(goodGroups.length > 0 ? { categoryGroups: goodGroups } : { categoryGroups: undefined }) };
      }
    }

    // `ineligible` with a group code beside it is a cell that says two
    // opposite things (review R-12, 2026-09-18). `ineligible` wins, silently,
    // so a course the DGS meant to list under Algorithms disappears from that
    // card — with the raw cell still reading "alg; ineligible" in the sheet.
    if (c.categoryIneligible && /[a-z]/i.test((c.categoryGroupRaw ?? '').replace(/ineligible/gi, ''))) {
      issues.push({
        severity: 'warning',
        tab: c.tab,
        row: c.sheetRow,
        column: 'category_group',
        message: `${c.tab} row ${c.sheetRow} (${c.courseId}), column category_group: '${c.categoryGroupRaw}' says 'ineligible' AND names a group. 'ineligible' wins — the course satisfies no §4.4.2 category. Delete one of the two.`,
      });
    }

    // A course marked as running this semester or next while its `active` cell
    // says it is retired (review B-4, 2026-09-18). The schedule cards show
    // live rows only, so the course silently went missing from the card the
    // sheet had just put it on — four live rows were in this state.
    if (!c.active && (c.offeredNow === true || c.offeredNext === true)) {
      issues.push({
        severity: 'warning',
        tab: c.tab,
        row: c.sheetRow,
        column: 'active',
        message: `${c.tab} row ${c.sheetRow} (${c.courseId}): active is 'no' (retired) but ${c.offeredNow === true && c.offeredNext === true ? 'offered_now and offered_next are' : c.offeredNow === true ? 'offered_now is' : 'offered_next is'} 'yes'. A retired course is not shown on the schedule cards, so those cells have no effect — clear them, or set active to 'yes'.`,
      });
    }

    // §3.6.1: "CSE 50xxx courses are preparatory and do not count toward the
    // MSCSE degree requirements" — the engine refuses a CSE 5xxxx course on the
    // MSCSE tab whatever this cell says (DGS 2026-10-03), so anything but `no`
    // here is a cell with no effect.
    if (c.level === 5 && isCseNumber(c.courseId) && c.countsTowardMscse !== undefined && c.countsTowardMscse !== 'no') {
      issues.push({
        severity: 'warning',
        tab: c.tab,
        row: c.sheetRow,
        column: 'counts_toward_mscse',
        message: `${c.tab} row ${c.sheetRow} (${c.courseId}): a 50000-level CSE course, but counts_toward_mscse is '${c.countsTowardMscse}'. §3.6.1 says CSE 50xxx courses do not count toward the MSCSE, so the app refuses it on the MSCSE tab whatever this cell says — set it to 'no'.`,
      });
    }

    // Below the 40000 level nothing earns graduate credit (Academic Code §4.1),
    // whatever the verdict cell says — the engine refuses such a course since
    // 2026-10-03, so a `yes` or an approval here is a cell with no effect.
    if (c.level !== undefined && c.level < 4 && (c.countsTowardMscse !== undefined && c.countsTowardMscse !== 'no' || c.countsTowardPhd !== undefined && c.countsTowardPhd !== 'no')) {
      issues.push({
        severity: 'warning',
        tab: c.tab,
        row: c.sheetRow,
        column: 'counts_toward_mscse / counts_toward_phd',
        message: `${c.tab} row ${c.sheetRow} (${c.courseId}): level ${c.level}, but a counts_toward cell is not 'no'. No course below the 40000 level earns graduate credit (Academic Code §4.1), so the app counts it toward nothing — set both cells to 'no'.`,
      });
    }

    // §3.2 and §4.2 count a course “taken from a department other than CSE” only “at
    // the 60000 level or higher”: the engine refuses one below, and the public page
    // says No, whatever the cells say (DGS 2026-12-22, the page of such courses).
    if ((c.level === 4 || c.level === 5) && !isCseNumber(c.courseId) && (c.countsTowardMscse !== undefined && c.countsTowardMscse !== 'no' || c.countsTowardPhd !== undefined && c.countsTowardPhd !== 'no')) {
      issues.push({
        severity: 'warning',
        tab: c.tab,
        row: c.sheetRow,
        column: 'counts_toward_mscse / counts_toward_phd',
        message: `${c.tab} row ${c.sheetRow} (${c.courseId}): a course from outside CSE at level ${c.level}, but a counts_toward cell is not 'no'. Courses from outside CSE count only at the 60000 level or higher (§3.2, §4.2), so the app counts it toward nothing — set both cells to 'no'.`,
      });
    }

    // Semantic sniff: a research/seminar-titled course typed 'regular' would
    // count toward the 24 regular credits (§3.2/§4.2) — almost certainly a
    // sheet mistake (the live sheet has several such rows).
    if (c.courseType === 'regular' && /\b(research|dissertation|seminar|thesis)\b/i.test(c.title)) {
      issues.push({
        severity: 'warning',
        tab: c.tab,
        row: c.sheetRow,
        column: 'course_type',
        message: `${c.tab} row ${c.sheetRow} (${c.courseId} "${c.title}"): course_type is 'regular', but the title sounds like research/seminar work, which §3.2/§4.2 exclude from regular courses. Double-check this row.`,
      });
    }
    kept.push(c);
  }
  return kept;
}

/** Do two rows of a course say the same? Everything the app reads of them, but where they stand. */
function sameRule(a: RuleCourse, b: RuleCourse): boolean {
  const said = ({ tab: _, sheetRow: __, ...rule }: RuleCourse): string => JSON.stringify(rule);
  return said(a) === said(b);
}

/** The on-page warning for two rows of one course that both read as the same term. A blank cell
 * and an unreadable one ('Fall 27') both read as "always in effect", but they are not the same cell:
 * calling them "the same rules_effective_term" and advising a deletion hid the typo, and the copy
 * then governed every term (red-team RT-280). The rule itself is unchanged — the last row wins. */
function duplicateMessage(earlier: RuleCourse, last: RuleCourse): string {
  const a = earlier.effectiveTermUnreadable;
  const b = last.effectiveTermUnreadable;
  const id = last.courseId;
  const like = "like 'Fall 2026' or 'FA26'";
  if ((a ?? '') === (b ?? '')) {
    return `${last.tab} row ${last.sheetRow} repeats ${id} with the same rules_effective_term (already in row ${earlier.sheetRow}) — the last row wins: row ${last.sheetRow} replaces row ${earlier.sheetRow}; delete the older one.`;
  }
  if (a !== undefined && b !== undefined) {
    return `${last.tab} rows ${earlier.sheetRow} and ${last.sheetRow} (${id}): rules_effective_term '${a}' and '${b}' are not terms ${like}, so both rows are read as always in effect and row ${last.sheetRow} replaces row ${earlier.sheetRow} for every term. Correct the terms.`;
  }
  if (b !== undefined) {
    return `${last.tab} row ${last.sheetRow} (${id}): rules_effective_term '${b}' is not a term ${like}, so the row is read as always in effect and replaces row ${earlier.sheetRow} for every term. Correct the term.`;
  }
  return `${last.tab} row ${earlier.sheetRow} (${id}): rules_effective_term '${a}' is not a term ${like}, so the row is read as always in effect — and row ${last.sheetRow}, also undated, replaces it for every term. Correct the term.`;
}

