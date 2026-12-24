// The three lists of course rules (DGS 2026-12-22: “three separate pages”): Notre
// Dame's CSE courses, its other departments' courses, and other universities'
// courses. Which rows each holds, and one search over the three. No DOM here:
// courses-page.ts and reviewed-courses-page.ts draw them, course-frame.ts the tabs.
//
// The sheet stays as it is: its Courses tab holds the first two, told apart by the
// course number, and its ExternalCourses tab the third.
import { resolveRuleRow } from '../data/assemble.ts';
import { hasNoCourseId, isCseCourse, isNotreDameInstitution, normalizeUniversity } from '../data/external.ts';
import type { ExternalRule, RuleCourse, Rules } from '../data/types.ts';
import { countWord } from '../engine/credits.ts'; // never from the engine's requirements: these pages load none of it
import type { Term } from '../engine/types.ts';

export type CourseList = 'cse' | 'non-cse' | 'non-nd';

/** Each list's name (the DGS's) and its own page. `courses.html` keeps its address:
 * the handbook, the department's menu and the short link lead there. */
export const LISTS: Record<CourseList, { name: string; file: string }> = {
  cse: { name: 'ND CSE courses', file: 'courses.html' },
  'non-cse': { name: 'ND non-CSE courses', file: 'courses-non-cse.html' },
  'non-nd': { name: 'Non-ND courses', file: 'courses-non-nd.html' },
};
export const LIST_ORDER: readonly CourseList[] = ['cse', 'non-cse', 'non-nd'];

/** The list a page's address names — with or without “.html”, as hosts serve it, in any
 * case and with its hyphens escaped (`%2D`), as some write it. */
export function listOfPath(pathname: string): CourseList {
  const page = pathname.split('/').pop()!.replace(/%2d/gi, '-').toLowerCase().replace(/\.html$/, '');
  return LIST_ORDER.find((l) => LISTS[l].file === `${page}.html`) ?? 'cse';
}

/** A CSE course by its own number. Never the Parameters list `cse_subject_codes`,
 * which says what other universities call CSE. */
export const isCseNumber = (courseId: string): boolean => /^CSE\b/i.test(courseId);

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

// ---------- what a row answers ----------
// The pages must say of a course what the self-check does with it: classify() in
// src/engine/allocate.ts, which tests/course-lists.test.ts compares with these.

type Program = 'mscse' | 'phd';

/** What the handbook refuses, no cell of the sheet admits: below 40000 nothing earns
 * graduate credit (Academic Code §4.1); “CSE 50xxx courses are preparatory and do not
 * count toward the MSCSE degree requirements” (§3.6.1); and from outside CSE only
 * credits “at the 60000 level or higher” count (§3.2, §4.2). The sheet's own check
 * tells the DGS of such a cell (src/data/validate.ts). */
function asAnswered(r: RuleCourse): RuleCourse {
  const cse = isCseNumber(r.courseId);
  const never = r.level !== undefined && (r.level < 4 || (!cse && r.level < 6));
  const mscse = never || r.level === 5 ? 'no' : r.countsTowardMscse;
  const phd = never ? 'no' : r.countsTowardPhd;
  return mscse === r.countsTowardMscse && phd === r.countsTowardPhd ? r : { ...r, countsTowardMscse: mscse, countsTowardPhd: phd };
}

/** The core-knowledge area a Notre Dame course satisfies (§4.4.1), as its row answers: the
 * area's code, or `null` for none, which is what a blank cell says — but nothing where the
 * row holds no answer at all, or an area that could not be read. */
export const coreAreaOf = (r: RuleCourse): string | null | undefined =>
  r.coreArea ?? (r.coreAreaUnread || (r.countsTowardMscse === undefined && r.countsTowardPhd === undefined) ? undefined : null);

/** The allowance a course that can count shares with others: CSE courses below 60000
 * the one of six credits (§3.2: “Up to six (6) credits at the 40000 level may count …”;
 * §4.2: “Up to six (6) credits from CSE 4xxxx may count …”), courses from outside CSE the
 * one of nine (“Up to nine (9) credits at the 60000 level or higher taken from a
 * department other than CSE may …”) — the MSCSE's of every type (DGS 2026-10-03), the
 * Ph.D.'s regular courses only (DGS 2026-09-12). */
export type SharedCap = 'below-60000' | 'outside-cse';
export function sharedCap(r: RuleCourse, program: Program): SharedCap | undefined {
  const answer = program === 'mscse' ? r.countsTowardMscse : r.countsTowardPhd;
  if (answer === undefined || answer === 'no') return undefined;
  if (isCseNumber(r.courseId)) return r.level === 4 || r.level === 5 ? 'below-60000' : undefined;
  return program === 'mscse' || r.courseType === 'regular' ? 'outside-cse' : undefined;
}
/** The same of another university's course, by the app's own answer to “is it a CSE
 * course?” (the DGS's box, else the list of codes). Undecided: `cseUndecided`. */
export function sharedCapExternal(r: ExternalRule, program: Program, cseCodes: string[] | undefined): SharedCap | undefined {
  return canTransfer(r, program) && isCseCourse(r.courseId, r, cseCodes, r.university) === false ? 'outside-cse' : undefined;
}
const canTransfer = (r: ExternalRule, program: Program): boolean => {
  const answer = program === 'mscse' ? r.transferableMscse : r.transferablePhd;
  return answer !== undefined && answer !== 'no';
};
/** The sheet does not say whether a course that may transfer is a CSE course — a
 * transcript without course numbers, the box left empty: the self-check holds it for
 * the DGS, whatever its answers (`cseUnknown`). */
export const cseUndecided = (r: ExternalRule, cseCodes: string[] | undefined): boolean =>
  (canTransfer(r, 'mscse') || canTransfer(r, 'phd')) && isCseCourse(r.courseId, r, cseCodes, r.university) === undefined;

const CAP_KEYS = {
  'below-60000': { mscse: 'ms_4xxxx_credits_max', phd: 'phd_4xxxx_cse_credits_max' },
  'outside-cse': { mscse: 'ms_noncse_credits_max', phd: 'phd_noncse_6xxxx_credits_max' },
} as const;
/** An allowance's credits, in the sheet's own number; undefined when the sheet has none. */
export const capCredits = (rules: Pick<Rules, 'parameters'>, cap: SharedCap, program: Program): number | undefined => rules.parameters.number(CAP_KEYS[cap][program]);
/** “9-credit cap”, for beside an answer. */
export function capNote(rules: Pick<Rules, 'parameters'>, cap: SharedCap | undefined, program: Program): string | undefined {
  const credits = cap && capCredits(rules, cap, program);
  return credits === undefined ? undefined : `${credits}-credit cap`;
}

/** What the credits beyond that nine count toward, for courses taken at Notre Dame (DGS
 * 2026-12-23): the Ph.D.'s “sixty (60) credits of courses and research” (§4.2) and not its
 * regular-course credits — the nine “may be used to satisfy the course requirement”
 * (§4.2; DGS 2026-09-12) — and nothing for the MSCSE, whose nine “count toward both” of its
 * totals (§3.2; DGS 2026-10-03). The sheet's numbers; without one of them, no sentence. */
export function beyondOutsideCap(rules: Pick<Rules, 'parameters'>): string | undefined {
  const [ms, phd, total] = [capCredits(rules, 'outside-cse', 'mscse'), capCredits(rules, 'outside-cse', 'phd'), rules.parameters.number('phd_total_credits_min')];
  if (ms === undefined || phd === undefined || total === undefined) return undefined;
  return `beyond ${ms === phd ? countWord(phd, 9) : 'it'}, they count only toward the Ph.D.’s ${total} credits`;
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
  for (const g of byKey.values()) g.rows.sort((a, b) => last(a) - last(b) || a.courseId.localeCompare(b.courseId, 'en', { numeric: true }) || a.title.localeCompare(b.title));
  return [...byKey.values()].sort((a, b) => a.key.localeCompare(b.key));
}

/** A university's anchor on the page: #university-of-houston. */
export const universityAnchor = (key: string): string => key.replace(/[^\p{L}\p{N}]+/gu, '-');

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
export interface Searchable {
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
export const found = (words: readonly string[], s: Searchable): boolean =>
  words.every((w) => {
    const number = squash(w);
    if (/\d/.test(number) ? s.id.includes(number) : number !== '' && stands(number, s.id)) return true;
    const parts = /[+#]/.test(w) ? [] : normalizeUniversity(w).split(' ').filter(Boolean); // “C++” is not “C”
    if (parts.length === 0) return s.text.includes(w);
    if (parts.every((p) => stands(p, s.folded))) return true;
    // “UIUC”, “UNC Charlotte”; two letters only beside a word of the name, “UC San Diego”.
    if (!s.initials?.startsWith(w)) return false;
    return w.length > 2 || w === s.initials || words.some((o) => o.length > 3 && s.university!.includes(normalizeUniversity(o)));
  });

/** A Notre Dame course: its number, title, core-knowledge area and specialization
 * categories, by name and by code. */
export function searchableNd(r: RuleCourse, rules: Pick<Rules, 'coreAreas' | 'categoryGroups'>): Searchable {
  const core = r.coreArea ? [rules.coreAreas.find((c) => c.code === r.coreArea)?.name ?? '', r.coreArea] : [];
  const groups = rules.categoryGroups.filter((g) => r.categoryGroups?.includes(g.code)).map((g) => g.name);
  return searchable(r.courseId, [r.title, ...core, ...groups]);
}

/** Another university's course: its number, title and core-knowledge area, and the
 * university's name (“Pará” is found by “para”) or its initials. */
export function searchableExternal(r: ExternalRule, rules: Pick<Rules, 'coreAreas'>): Searchable {
  const core = r.satisfiesCoreArea ? [rules.coreAreas.find((c) => c.code === r.satisfiesCoreArea)?.name ?? '', r.satisfiesCoreArea] : [];
  return searchable(hasNoCourseId(r.courseId) ? '' : r.courseId, [r.title, ...core], r.university);
}

/** “MATH 40210”: a Notre Dame number of another department, below 60000. No list needs
 * to have it: such a course earns no credit (§3.2, §4.2). */
export function outsideBelow60000(query: string): string | undefined {
  const m = /^([a-z]{2,5})[\s-]*([1-5]\d{4})$/i.exec(query.trim());
  return m && !isCseNumber(m[1]!) ? `${m[1]!.toUpperCase()} ${m[2]}` : undefined;
}

/** How many courses of each list a search finds — what the tabs say — or, with no
 * search, how many each holds. As the lists show them: retired CSE courses count only
 * when no current one is found; the few of other departments are all listed. Undefined:
 * that tab of the sheet did not load, and the page says so. */
export function listCounter(rules: Rules, term: Term): (query: string) => Record<CourseList, number | undefined> {
  const nd = ndCourses(rules, term).map((r) => ({ r, s: searchableNd(r, rules) }));
  const external = rules.tabsNotLoaded?.includes('external') ? undefined : universityCourses(rules.external).flatMap((g) => g.rows.map((r) => searchableExternal(r, rules)));
  return (query) => {
    const words = wordsOf(query);
    const ofNd = (cse: boolean): number => {
      const hits = nd.filter(({ r, s }) => isCseNumber(r.courseId) === cse && found(words, s));
      if (!cse) return hits.length;
      const current = hits.filter(({ r }) => r.active).length;
      return current > 0 || words.length === 0 ? current : hits.length;
    };
    return { cse: ofNd(true), 'non-cse': ofNd(false), 'non-nd': external?.filter((s) => found(words, s)).length };
  };
}
