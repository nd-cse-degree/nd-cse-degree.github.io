// What a course's row in the rules sheet answers, in the words a reader is told it, and
// where that row stands on the public lists. The three pages of course rules print it for
// every course; the self-check prints it behind a verdict's “Why?” for the student's own
// (course-why.ts, DGS 2026-12-24: “Use the course rule site as the explanation to the
// verdicts given in the app”). One place, so the two cannot say different things. No DOM.
import { isCseNumber } from '../data/course-id.ts';
import { hasNoCourseId, isCseCourse } from '../data/external.ts';
import type { CourseType, Counts, ExternalRule, RuleCourse, Rules } from '../data/types.ts';

// ---------- the three lists ----------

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

/** The id of a Notre Dame course's row on its list: “CSE-60641”. */
export const courseAnchor = (courseId: string): string => courseId.replace(' ', '-');
/** A university's anchor on the page: #university-of-houston. */
export const universityAnchor = (key: string): string => key.replace(/[^\p{L}\p{N}]+/gu, '-');
/** The id of a course's row under its university: a course there is its number and its title. */
export const externalAnchor = (r: Pick<ExternalRule, 'universityKey' | 'courseId' | 'title'>): string => universityAnchor([r.universityKey, hasNoCourseId(r.courseId) ? '' : r.courseId, r.title].filter(Boolean).join(' '));

// ---------- the words of an answer ----------

export const COUNTS_LABEL: Record<Counts, string> = {
  yes: 'Yes',
  no: 'No',
  dgs_approval: 'With DGS approval',
  adgs_approval: 'With ADGS approval', // the sheet names the reviewer per course (2026-09-12)
};
export const countsLabel = (c: Counts | undefined): string => (c ? COUNTS_LABEL[c] : 'Not yet decided');

export const TYPE_LABEL: Record<CourseType, string> = {
  regular: 'Regular course',
  seminar: 'Seminar',
  research: 'Research',
  independent: 'Independent study',
  project: 'Project',
};

// ---------- what a row answers ----------
// The pages must say of a course what the self-check does with it: classify() in
// src/engine/allocate.ts, which tests/course-lists.test.ts compares with these.

export type Program = 'mscse' | 'phd';

/** The degree the lists are shown for: one, or both side by side. */
export type DegreeView = Program | 'all';
/** The view an address names (`?view=phd`), as written by hand too. None, or one there is
 * not: the page asks (DGS 2026-12-29). `qualifier` was a view of the first list until then:
 * a link that has it is a Ph.D. student's. */
export function degreeViewOf(search: string): DegreeView | undefined {
  const view = new URLSearchParams(search).get('view')?.trim().toLowerCase();
  return view === 'qualifier' ? 'phd' : view === 'phd' || view === 'mscse' || view === 'all' ? view : undefined;
}
/** Whether a view has a degree's own columns, rules and words. */
export const shows = (view: DegreeView, program: Program): boolean => view === 'all' || view === program;

/** What the handbook refuses, no cell of the sheet admits: below 40000 nothing earns
 * graduate credit (Academic Code §4.1); “CSE 50xxx courses are preparatory and do not
 * count toward the MSCSE degree requirements” (§3.6.1); and from outside CSE only
 * credits “at the 60000 level or higher” count (§3.2, §4.2). The sheet's own check
 * tells the DGS of such a cell (src/data/validate.ts). */
export function asAnswered(r: RuleCourse): RuleCourse {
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
/** The sheet does not say whether a course that may transfer — to a degree the view
 * shows — is a CSE course: a transcript without course numbers, the box left empty. The
 * self-check holds it for the DGS, whatever its answers (`cseUnknown`). */
export const cseUndecided = (r: ExternalRule, cseCodes: string[] | undefined, view: DegreeView = 'all'): boolean =>
  (['mscse', 'phd'] as const).some((p) => shows(view, p) && canTransfer(r, p)) && isCseCourse(r.courseId, r, cseCodes, r.university) === undefined;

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

/** “MATH 40210”: a Notre Dame number of another department, below 60000. No list needs
 * to have it: such a course earns no credit (§3.2, §4.2). */
export function outsideBelow60000(query: string): string | undefined {
  const m = /^([a-z]{2,5})[\s-]*([1-5]\d{4})$/i.exec(query.trim());
  return m && !isCseNumber(m[1]!) ? `${m[1]!.toUpperCase()} ${m[2]}` : undefined;
}
