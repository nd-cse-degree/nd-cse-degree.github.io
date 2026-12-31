// The three lists of course rules (DGS 2026-12-22: “three separate pages”): Notre
// Dame's CSE courses, its other departments' courses, and other universities'
// courses. Which rows each holds, and one search over the three. No DOM here:
// courses-page.ts and reviewed-courses-page.ts draw them, course-frame.ts the tabs.
//
// The sheet has a tab for each (Courses, NonCSECourses since 2026-12-26, ExternalCourses),
// but a course's number, not its tab, says which of the first two lists it is on: a row in
// the wrong tab stands on the right list. What a row answers, the lists' names and the rows'
// addresses are in course-answers.ts, which the self-check reads too.
import { resolveRuleRow } from '../data/assemble.ts';
import { isCseNumber } from '../data/course-id.ts';
import { hasNoCourseId, isNotreDameInstitution, normalizeUniversity } from '../data/external.ts';
import type { ExternalRule, RuleCourse, Rules } from '../data/types.ts';
import { countWord } from '../engine/credits.ts'; // never from the engine's requirements: these pages load none of it
import type { Term } from '../engine/types.ts';
import { type CourseList, type DegreeView, asAnswered, capCredits, shows } from './course-answers.ts';

/** Each Notre Dame course once, as the row in effect in `term` has it, with the
 * answers the self-check gives it. */
export function ndCourses(rules: Rules, term: Term): RuleCourse[] {
  const rows: RuleCourse[] = [];
  for (const courseId of rules.courses.keys()) {
    const current = resolveRuleRow(rules, courseId, term);
    if (current) rows.push(asAnswered(current));
  }
  return rows.sort((a, b) => a.courseId.localeCompare(b.courseId));
}

/** What the credits beyond that nine count toward, for courses taken at Notre Dame (DGS
 * 2026-12-23): the Ph.D.'s “sixty (60) credits of courses and research” (§4.2) and not its
 * regular-course credits — the nine “may be used to satisfy the course requirement”
 * (§4.2; DGS 2026-09-12) — and nothing for the MSCSE, whose nine “count toward both” of its
 * totals (§3.2; DGS 2026-10-03). The sheet's numbers; without one of them, no sentence. */
export function beyondOutsideCap(rules: Pick<Rules, 'parameters'>, view: DegreeView = 'all'): string | undefined {
  const [ms, phd, total] = [capCredits(rules, 'outside-cse', 'mscse'), capCredits(rules, 'outside-cse', 'phd'), rules.parameters.number('phd_total_credits_min')];
  if (view === 'mscse') return ms === undefined ? undefined : `beyond ${countWord(ms, 9)}, they do not count`;
  if (phd === undefined || total === undefined || (view === 'all' && ms === undefined)) return undefined;
  return `beyond ${view === 'phd' || ms === phd ? countWord(phd, 9) : 'it'}, they count only toward the Ph.D.’s ${total} credits`;
}

export interface UniversityCourses {
  /** The folded name: what sorts the universities, and their anchors. */
  key: string;
  /** As the sheet has it, never tidied (DGS 2026-10-07). */
  university: string;
  rows: ExternalRule[];
}

/** Other universities' courses the DGS has ruled on, by university. Left out: a row
 * with no answer in any of its three cells (pasted, not yet decided), and a course
 * of Notre Dame itself, whose transfer ruling may stand in that tab (2026-10-06). */
export function universityCourses(external: readonly ExternalRule[]): UniversityCourses[] {
  const byKey = new Map<string, UniversityCourses>();
  for (const r of external) {
    const ruled = r.satisfiesCoreArea !== undefined || r.transferablePhd !== undefined || r.transferableMscse !== undefined;
    if (!ruled || isNotreDameInstitution(r.university)) continue;
    const group = byKey.get(r.universityKey) ?? { key: r.universityKey, university: r.university, rows: [] };
    group.rows.push(r);
    byKey.set(r.universityKey, group);
  }
  // By number, then title; the courses without a number last. Never the sheet's own
  // order: rows pasted from one student's request stand together there.
  const last = (r: ExternalRule): number => Number(hasNoCourseId(r.courseId));
  // Construct the numeric collator once for the list, not at each comparison.
  const byNumber = new Intl.Collator('en', { numeric: true }).compare;
  for (const g of byKey.values()) g.rows.sort((a, b) => last(a) - last(b) || byNumber(a.courseId, b.courseId) || a.title.localeCompare(b.title));
  return [...byKey.values()].sort((a, b) => a.key.localeCompare(b.key));
}

/** A course that is in the rules for the other degree alone: it earns nothing toward the
 * degree shown, and the other one has a use for it — its credit, or a part of the Ph.D.'s
 * qualifier (DGS 2026-12-29: “If it is MSCSE, hide everything that's relevant only to PhD
 * (e.g., things related to qualifying examination, phd credits, etc.)”). The first list and
 * its schedule cards leave it out of a one-degree page; a search and a link to the course
 * still find it, and it answers “No”. A cell nobody has decided yet is not a “No”.
 *
 * The other two lists leave nothing out: they tell a student that a course which is not
 * there has not been reviewed yet, and a “No” there is the ruling on that student's own. */
export function onlyOtherDegree(r: Pick<RuleCourse, 'countsTowardMscse' | 'countsTowardPhd' | 'coreArea' | 'categoryGroups'>, view: DegreeView): boolean {
  if (view === 'all') return false;
  const forMscse = r.countsTowardMscse !== 'no';
  const forPhd = r.countsTowardPhd !== 'no' || !!r.coreArea || (r.categoryGroups?.length ?? 0) > 0;
  return view === 'mscse' ? forPhd && !forMscse : forMscse && !forPhd;
}

// ---------- the search ----------

/** Spacing and punctuation aside: "CSE20110", "cse 20110" and "CSE-20110" are one
 * number (usability review 2026-09-05, item 26; blue-team review 2026-10-17, U26). */
export const squash = (text: string): string => text.toLowerCase().replace(/[\s\-_./]+/g, '');

/** Words a name may or may not have: “University of Illinois at Urbana-Champaign” is
 * “University of Illinois Urbana-Champaign” in the sheet. */
const FILLERS = new Set(['of', 'the', 'and', 'at', 'in', 'for', 'to']);
/** The words of a search; the fillers and a bare “&” only when it has nothing else. */
export function wordsOf(query: string): string[] {
  const all = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const telling = all.filter((w) => /[\p{L}\p{N}]/u.test(w) && !FILLERS.has(w));
  return telling.length > 0 ? telling : all;
}

/** What the search looks at in one course. */
interface Searchable {
  /** Its number, squashed. */
  id: string;
  /** The rest as printed, in small letters: “C++” is found here. */
  text: string;
  /** The rest without accents and punctuation, as university names are compared. */
  folded: string;
  /** The university's folded name, and its initials: “uiuc”, “ucsd”. */
  university?: string;
  initials?: string;
}
const searchable = (id: string, texts: string[], name?: string): Searchable => {
  const text = [...(name === undefined ? [] : [name]), ...texts].join(' ').toLowerCase();
  const university = name === undefined ? undefined : normalizeUniversity(name);
  const initials = university?.split(' ').filter((w) => !FILLERS.has(w)).map((w) => w[0]).join('');
  return { id: squash(id), text, folded: normalizeUniversity(text), ...(university ? { university, initials } : {}) };
};

/** A short word only where a word begins: “uc” is in “Introduction” and “at” in
 * “Statistical”, so “UC San Diego” found the one course of ten with such a title, as if
 * the DGS had reviewed no other (review 2026-12-22). A longer one anywhere: “media” is
 * in “Multimedia”. */
const stands = (part: string, text: string): boolean => (part.length < 4 ? ` ${text}`.includes(` ${part}`) : text.includes(part));
/** Every word is found somewhere — "60641 operating" (U26): in the number, in the words
 * beside it — a hyphen, a comma or a curly apostrophe in either makes no difference —
 * or as the university's initials. */
function found(words: readonly string[]): (s: Searchable) => boolean {
  // Prepare the query once, even when it will be tested against every course.
  const terms = words.map((w) => {
    const number = squash(w);
    const parts = /[+#]/.test(w) ? [] : normalizeUniversity(w).split(' ').filter(Boolean); // “C++” is not “C”
    return { w, number, hasDigit: /\d/.test(number), parts };
  });
  return (s) => terms.every(({ w, number, hasDigit, parts }) => {
    if (hasDigit ? s.id.includes(number) : number !== '' && stands(number, s.id)) return true;
    if (parts.length === 0) return s.text.includes(w);
    if (parts.every((p) => stands(p, s.folded))) return true;
    // “UIUC”, “UNC Charlotte”; two letters only beside a word of the name, “UC San Diego”.
    if (!s.initials?.startsWith(w)) return false;
    return w.length > 2 || w === s.initials || words.some((o) => o.length > 3 && s.university!.includes(normalizeUniversity(o)));
  });
}

/** A Notre Dame course: its number, title, core-knowledge area and specialization
 * categories, by name and by code. Those two are the Ph.D. qualifier's: the MSCSE's view
 * does not show them, so a course found by one would not say why. */
function searchableNd(r: RuleCourse, rules: Pick<Rules, 'coreAreas' | 'categoryGroups'>, view: DegreeView = 'all'): Searchable {
  if (!shows(view, 'phd')) return searchable(r.courseId, [r.title]);
  const core = r.coreArea ? [rules.coreAreas.find((c) => c.code === r.coreArea)?.name ?? '', r.coreArea] : [];
  const groups = rules.categoryGroups.filter((g) => r.categoryGroups?.includes(g.code)).map((g) => g.name);
  return searchable(r.courseId, [r.title, ...core, ...groups]);
}

/** Another university's course: its number, title and core-knowledge area (as above, not
 * in the MSCSE's view), and the university's name (“Pará” is found by “para”) or its initials. */
function searchableExternal(r: ExternalRule, rules: Pick<Rules, 'coreAreas'>, view: DegreeView = 'all'): Searchable {
  const core = r.satisfiesCoreArea && shows(view, 'phd') ? [rules.coreAreas.find((c) => c.code === r.satisfiesCoreArea)?.name ?? '', r.satisfiesCoreArea] : [];
  return searchable(hasNoCourseId(r.courseId) ? '' : r.courseId, [r.title, ...core], r.university);
}

type ListCounts = Readonly<Record<CourseList, number | undefined>>;
export type CourseMatches = ReadonlySet<RuleCourse | ExternalRule>;

/** One set of rows per page and degree. The list, the tabs and the messages about
 * other lists all ask the same question, sometimes several times in one redraw.
 * Keep only the latest search, and prepare the search text only on the first one. */
export function courseLists(rules: Rules, term: Term, view: DegreeView = 'all') {
  const nd = ndCourses(rules, term);
  const nonCse = !rules.tabsNotLoaded?.includes('noncse');
  const hasExternal = !rules.tabsNotLoaded?.includes('external');
  const universities = hasExternal ? universityCourses(rules.external) : [];
  const external = universities.flatMap((u) => u.rows);

  // Retired CSE courses count only if a search finds no current one. A course for
  // the other degree alone counts only in a search. A tab that did not load has
  // no count, even if a misplaced course was read from another tab.
  const counts = (rows: RuleCourse[], elsewhere: number, searching: boolean): ListCounts => {
    let cse = 0;
    let current = 0;
    for (const r of rows) {
      if (!isCseNumber(r.courseId)) continue;
      cse++;
      if (r.active && (searching || !onlyOtherDegree(r, view))) current++;
    }
    return { cse: searching && !current ? cse : current, 'non-cse': nonCse ? rows.length - cse : undefined, 'non-nd': hasExternal ? elsewhere : undefined };
  };

  const totals = counts(nd, external.length, false);
  const index = new Map<RuleCourse | ExternalRule, Searchable>();
  let last: { query: string; matches: CourseMatches; counts: ListCounts } | undefined;
  const search = (text: string) => {
    const query = text.trim();
    if (!query) return undefined;
    if (last?.query === query) return last;
    if (index.size === 0) {
      for (const r of nd) index.set(r, searchableNd(r, rules, view));
      for (const r of external) index.set(r, searchableExternal(r, rules, view));
    }
    const check = found(wordsOf(query));
    const matches = (r: RuleCourse | ExternalRule): boolean => check(index.get(r)!);
    const here = nd.filter(matches);
    const away = external.filter(matches);
    last = { query, matches: new Set([...here, ...away]), counts: counts(here, away.length, true) };
    return last;
  };
  const count = (query: string): ListCounts => search(query)?.counts ?? totals;
  const matches = (query: string): CourseMatches | undefined => search(query)?.matches;
  return { nd, universities, external, count, matches };
}
