// The ExternalCourses tab: courses from OTHER universities the DGS has already
// ruled on — whether each satisfies a §4.4.1 core-knowledge area and whether
// its credits can transfer under §5.2 (feature decisions, docs/DECISIONS.md
// 2026-09-01). Matching is deliberately forgiving about spelling: university
// names are compared case-, punctuation- and diacritic-insensitively, matched
// on the name exactly as transcripts print it (the aliases column was retired
// 2026-09-03) and then without the heading words a transcript prints around it
// (`schoolKey`, DGS 2026-12-25), and course ids ignore spaces and hyphens — but
// a course with no matching row is NEVER guessed at; it stays "not yet reviewed".
//
// How a university's name and a course's number and title are read and compared is in
// names.ts (since 2026-12-24): the course rules' pages need that and none of the rest.
import { exactCredits } from '../engine/credits.ts';
import type { CourseNumbers } from './course-numbers.ts';
import { isTransferMark, type GradeScale } from './grade-scale.ts';
import { courseIdKey, courseName, hasNoCourseId, isNotreDameInstitution, normalizeCourseTitle, normalizeUniversity, schoolKey, subjectCodes } from './names.ts';
import type { ExternalRule, Transferable, UniversityRow } from './types.ts';

export { courseIdKey, courseName, expandInstitutionAbbreviations, hasNoCourseId, isCseCourse, isJohnsHopkins, isNotreDameInstitution, normalizeCourseId, normalizeCourseTitle, normalizeUniversity, schoolKey, subjectCodes } from './names.ts';

/** The institution name given to Notre Dame coursework taken BEFORE the entry
 * term (2026-09-05) — an earlier Notre Dame degree on a combined transcript.
 * Such courses are prior coursework (§5.2: the transfer conditions "also apply
 * to the transfer of credits earned in another program at Notre Dame"), so
 * they carry origin 'transfer' with this institution, and the DGS's
 * ExternalCourses rulings for them live under this name (in the sheet's
 * capital-English convention: UNIVERSITY OF NOTRE DAME). */
export const NOTRE_DAME = 'University of Notre Dame';

/** The ExternalCourses spelling of Notre Dame — the sheet's capital-English
 * convention (DECISIONS 2026-09-05) — for a course from an earlier Notre Dame
 * program in another department, whose §5.2 transfer decision is its row
 * there (policy review round 3, P3-dh-10-2). */
export const NOTRE_DAME_ROW_UNIVERSITY = 'UNIVERSITY OF NOTRE DAME';

/** The §5.2 ruling that applies to THIS student (DGS 2026-09-09: the sheet
 * decides transferability separately for a Ph.D. and an MSCSE student). Always
 * go through here — reading `transferablePhd` directly would apply a Ph.D.
 * ruling to an MSCSE student. */
export function transferableFor(rule: ExternalRule | undefined, program: 'phd' | 'mscse'): Transferable | undefined {
  return program === 'phd' ? rule?.transferablePhd : rule?.transferableMscse;
}

/** Does this ruling mean "somebody has to approve it"? `dgs_approval` and
 * `adgs_approval` are one case for now (DGS 2026-09-09), and both are told to
 * the student as "needs DGS approval". */
export function needsApproval(t: Transferable | undefined): boolean {
  return t === 'dgs_approval' || t === 'adgs_approval';
}

/** The subject code of a course id — "CompSci 537" → "COMPSCI": the letters
 * before the course number, upper-cased and stripped of punctuation, so
 * "CS-503" and "CS 503" answer the same (subjectCodes' first reading; the
 * CSE test reads them all).
 *
 * A code of three numbers joined by colons is school:subject:course —
 * Rutgers', "01:198:344" (its bachelor's record) and "16:198:507" (its
 * graduate school) — and its subject is the middle number, "198": the
 * `cse_subject_codes` list names such a subject by its number (DGS
 * 2026-10-16: "The '198' in the middle refers to Computer Science."). A code
 * of digits alone ("60610", "30240233") still has no subject. */
export function subjectCode(courseId: string): string {
  return subjectCodes(courseId)[0] ?? '';
}

/** A course named with its title beside its number, where a line lists both
 * ("CSE 60111 Algorithms"); a course with no number by its title alone, as
 * `courseName` names it (DGS 2026-12-07). */
export function courseNameWithTitle(c: { courseId: string; title?: string | undefined }): string {
  const title = c.title?.trim();
  return hasNoCourseId(c.courseId) ? courseName(c) : `${c.courseId}${title ? ` ${title}` : ''}`;
}

/** The ExternalCourses rows indexed by university key, then by normalized
 * course id — built once per rows array (a WeakMap keyed on the array itself,
 * so a fresh Rules object gets a fresh index) instead of scanning every row for
 * every course the engine classifies. `findExternalRule` picks among a course
 * id's rows by title; the first matching row wins. */
interface ExternalIndex {
  /** Every row of a course id, in sheet order: one course id may name several
   * courses — a topics number — told apart by the title (DGS 2026-11-07).
   * Rows written with no number ("N/A") are under `''` (`courseIdKey`), and
   * every row is also under its normalized title (DGS 2026-11-22). */
  byUniversity: Map<string, UniversityRulings>;
  /** The university keys of each school (`schoolKey`), in sheet order: nearly
   * always one, two where the sheet has it under two of its names. */
  bySchool: Map<string, string[]>;
}
interface UniversityRulings {
  byCourse: Map<string, ExternalRule[]>;
  byTitle: Map<string, ExternalRule[]>;
}
const EXTERNAL_INDEX = new WeakMap<readonly ExternalRule[], ExternalIndex>();
function externalIndex(rules: readonly ExternalRule[]): ExternalIndex {
  let index = EXTERNAL_INDEX.get(rules);
  if (index) return index;
  index = { byUniversity: new Map(), bySchool: new Map() };
  for (const r of rules) {
    let uni = index.byUniversity.get(r.universityKey);
    if (!uni) {
      uni = { byCourse: new Map(), byTitle: new Map() };
      index.byUniversity.set(r.universityKey, uni);
      const school = schoolKey(r.universityKey);
      index.bySchool.set(school, [...(index.bySchool.get(school) ?? []), r.universityKey]);
    }
    const id = courseIdKey(r.courseId);
    uni.byCourse.set(id, [...(uni.byCourse.get(id) ?? []), r]);
    const title = normalizeCourseTitle(r.title);
    if (title !== '') uni.byTitle.set(title, [...(uni.byTitle.get(title) ?? []), r]);
  }
  EXTERNAL_INDEX.set(rules, index);
  return index;
}

/** The DGS's ruling for one course of one university, or undefined = the DGS
 * has not reviewed that course yet.
 *
 * The same course id with a different title is a different course (DGS
 * 2026-11-07: "There are some courses who share the same course code but
 * different course titles, meaning that they are different courses … They
 * need to be treated as different courses") — Illinois's CS 598 and IIT's
 * CS 595 are topics numbers, one per subject. So a row decides a course only
 * when its `course_title` is the course's title (`normalizeCourseTitle`); a
 * row with a BLANK title decides every course with that id. A course with no
 * title (typed by hand without one) is decided by its id alone only when the
 * tab has one row for it — or a blank-title row. First matching row wins.
 *
 * A school the sheet has under another name — with the heading words its
 * official transcript prints, or without them (`schoolKey`; DGS 2026-12-25) —
 * is the same school: its rows are read as one list, those of the name asked
 * for first, and a course ruled on under both names is decided by that one's. */
export function findExternalRule(
  rules: readonly ExternalRule[],
  university: string,
  courseId: string,
  title: string | undefined,
): ExternalRule | undefined {
  const uni = normalizeUniversity(university);
  if (uni === '') return undefined;
  const index = externalIndex(rules);
  const own = index.byUniversity.get(uni);
  const others = (index.bySchool.get(schoolKey(uni)) ?? []).filter((key) => key !== uni).map((key) => index.byUniversity.get(key)!);
  if (own === undefined && others.length === 0) return undefined;
  const rowsAt = (by: keyof UniversityRulings, key: string): ExternalRule[] => {
    const first = own?.[by].get(key) ?? [];
    const sameCourse = (a: ExternalRule, b: ExternalRule): boolean => courseIdKey(a.courseId) === courseIdKey(b.courseId) && normalizeCourseTitle(a.title) === normalizeCourseTitle(b.title);
    return others.length === 0 ? first : [...first, ...others.flatMap((o) => o[by].get(key) ?? []).filter((r) => !first.some((f) => sameCourse(f, r)))];
  };
  const want = normalizeCourseTitle(title);
  // No course number on the transcript (DGS 2026-11-22: "use the title to
  // match the courses, instead of the course id"): the title is the course —
  // a row written with no number first, else a numbered row of that title
  // when only one number carries it (two numbers under one title are two
  // courses, and the page does not guess which).
  if (hasNoCourseId(courseId)) {
    if (want === '') return undefined;
    const same = rowsAt('byTitle', want);
    const unnumbered = same.find((r) => hasNoCourseId(r.courseId));
    if (unnumbered) return unnumbered;
    return new Set(same.map((r) => courseIdKey(r.courseId))).size === 1 ? same[0] : undefined;
  }
  const rows = rowsAt('byCourse', courseIdKey(courseId));
  const codeWide = (): ExternalRule | undefined => rows.find((r) => normalizeCourseTitle(r.title) === '');
  const byId = want === '' ? (rows.length === 1 ? rows[0] : codeWide()) : (rows.find((r) => normalizeCourseTitle(r.title) === want) ?? codeWide());
  if (byId) return byId;
  // A row the DGS wrote with no number ("N/A") decides a course of its title
  // that does print one (DGS 2026-11-22).
  return want === '' ? undefined : rowsAt('byTitle', want).find((r) => hasNoCourseId(r.courseId));
}

/** The DGS's ruling on a course of the record taken elsewhere or in an earlier Notre Dame
 * program, which the tab rules on under UNIVERSITY OF NOTRE DAME (DECISIONS 2026-09-05;
 * policy review round 3, P3-dh-10-2), whatever spelling the record has ("Notre Dame"). One
 * lookup for the engine and for the page's “Why?” (course-why.ts). */
export function externalRuling(rules: readonly ExternalRule[], c: { institution?: string; courseId: string; title?: string }): ExternalRule | undefined {
  return findExternalRule(rules, c.institution ?? '', c.courseId, c.title) ?? (isNotreDameInstitution(c.institution) ? findExternalRule(rules, NOTRE_DAME_ROW_UNIVERSITY, c.courseId, c.title) : undefined);
}

/** §5.2: "Credits not earned on the semester system, such as trimester and
 * quarter-hour credits, will be transferred on a pro-rata basis." The factors
 * are the Graduate School's — the DGS Handbook's §3.14 pro-rata table
 * (quarter credit hours × .66, trimester credit hours × .88) — so they live
 * here, in code, like its other numbers (DGS 2026-10-04: "move them into
 * code"; README § A5b). From 2026-09-12 until then they were the Parameters
 * rows `quarter_credit_factor` / `trimester_credit_factor`, which the sheet
 * check now reports as no longer read. */
export const QUARTER_CREDIT_FACTOR = 0.66;
export const TRIMESTER_CREDIT_FACTOR = 0.88;
export type CreditSystem = 'quarter' | 'semester' | 'trimester';
/** A non-semester system's factor; undefined for semester (credits as printed). */
export function creditSystemFactor(system: CreditSystem | undefined): number | undefined {
  return system === 'quarter' ? QUARTER_CREDIT_FACTOR : system === 'trimester' ? TRIMESTER_CREDIT_FACTOR : undefined;
}
/** How a factor is printed on a course line: two decimals ("0.67", "0.88"). */
export function creditSystemFactorLabel(factor: number): string {
  return factor.toFixed(2);
}

/** The credit system a university awards in, from the sheet's Universities
 * tab (DGS 2026-10-10; the old per-course ExternalCourses cells only when a
 * sheet has no such tab — `universityCreditSystems` in assemble.ts). It applies
 * to every course from that university, ruled on or not; the name's own entry
 * first, then the school's other name's, as for the rulings. Undefined when the
 * sheet does not say — credits then count as printed, and the course line says
 * the DGS converts them. */
export function universityCreditSystem(
  systems: ReadonlyMap<string, CreditSystem>,
  university: string | undefined,
): CreditSystem | undefined {
  if (university === undefined) return undefined;
  const key = normalizeUniversity(university);
  if (key === '') return undefined;
  return systems.get(key) ?? [...systems].find(([k]) => schoolKey(k) === schoolKey(key))?.[1];
}

/** A university's row in the Universities tab, matched by name the way the
 * ExternalCourses rows are (case, punctuation, diacritics and spacing
 * ignored, and then a transcript's heading words); undefined for a blank name
 * or a university the tab does not list.
 * The parser already kept only the last of two rows for one university. */
export function universityRowFor(universities: readonly UniversityRow[], university: string | undefined): UniversityRow | undefined {
  if (university === undefined) return undefined;
  const key = normalizeUniversity(university);
  if (key === '') return undefined;
  return universities.find((r) => r.universityKey === key) ?? universities.find((r) => schoolKey(r.universityKey) === schoolKey(key));
}

/** The DGS's `credit_factor` for a university (DGS 2026-12-05): every credit
 * its transcript prints counts as this many Notre Dame credits. Never for a
 * Notre Dame row, whose credits are already Notre Dame's. */
export function universityCreditFactor(universities: readonly UniversityRow[], university: string | undefined): number | undefined {
  if (isNotreDameInstitution(university)) return undefined;
  return universityRowFor(universities, university)?.creditFactor;
}

/** The DGS's mark-to-letter table for a course from a university
 * (src/data/grade-scale.ts): its `grade_scale` (DGS 2026-12-05), or — for a
 * course taken as a graduate student, when its row has one — its
 * `graduate_grade_scale` (DGS 2026-12-07: "Treat XJTU's BS and MS
 * differently. They should take different letter grades."). Never for a
 * Notre Dame row. */
export function universityGradeScale(universities: readonly UniversityRow[], university: string | undefined, level: 'undergraduate' | 'graduate'): GradeScale | undefined {
  if (isNotreDameInstitution(university)) return undefined;
  const row = universityRowFor(universities, university);
  return level === 'graduate' ? (row?.graduateGradeScale ?? row?.gradeScale) : row?.gradeScale;
}

/** Is this printed result the university's mark for credit from another school
 * or an exam (TR "T" in either of its tables, DGS 2026-12-28)? Such credit is
 * another school's whatever level it was taken at. */
export function universityTransferMark(universities: readonly UniversityRow[], university: string | undefined, mark: string | undefined): boolean {
  if (mark === undefined || isNotreDameInstitution(university)) return false;
  const row = universityRowFor(universities, university);
  return isTransferMark(row?.gradeScale, mark) || isTransferMark(row?.graduateGradeScale, mark);
}

/** Does the university read its graduate courses by a table of their own
 * (`graduate_grade_scale`, DGS 2026-12-07)? The preview's note then names
 * the level each table is for. */
export function universityGradeScaleByLevel(universities: readonly UniversityRow[], university: string | undefined): boolean {
  if (isNotreDameInstitution(university)) return false;
  return universityRowFor(universities, university)?.graduateGradeScale !== undefined;
}

/** Which of a university's course numbers are undergraduate, shared and
 * graduate (`course_numbers`, DGS 2026-12-27; src/data/course-numbers.ts).
 * Never for Notre Dame, whose transcript states each course's level. */
export function universityCourseNumbers(universities: readonly UniversityRow[], university: string | undefined): CourseNumbers | undefined {
  if (isNotreDameInstitution(university)) return undefined;
  return universityRowFor(universities, university)?.courseNumbers;
}

/** What one course counts for at Notre Dame: the DGS's fixed value for this
 * course when there is one, else the transcript's own credits times
 * `factor` — the Graduate School's for a quarter or trimester system, or the
 * DGS's `credit_factor` for the university — else undefined (count them as
 * printed: no conversion applies, or none is known). */
export function ndEquivalentCredits(
  printed: number,
  rule: { ndCredits?: number } | undefined,
  factor: number | undefined,
): number | undefined {
  if (rule?.ndCredits !== undefined) return rule.ndCredits;
  if (factor !== undefined) return exactCredits(printed * factor);
  return undefined;
}
