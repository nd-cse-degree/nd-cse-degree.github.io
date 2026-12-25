// How the name of a university and the number and title of a course are read and
// compared, whoever wrote them: a transcript, a student or the sheet. Out of external.ts,
// bodies unchanged, on 2026-12-24: every page needs these, the course rules' pages none of
// the rest (the match against the DGS's rulings, the credit conversions). external.ts, the
// one to import from, re-exports them all.
import { namesOtherNotreDame } from './other-notre-dames.ts';
import type { ExternalRule } from './types.ts';

/** Abbreviations transcripts use in an institution's name, spelled out (DGS
 * 2026-09-08: "Georgia Inst. of Technology" is how Georgia Tech's UNOFFICIAL
 * transcript prints it; students, the DGS and the Grad Admin should all read
 * the real name). Applied for display AND inside `normalizeUniversity`, so a
 * sheet row written either way still matches the transcript.
 *
 * Conservative on purpose. "Tech" is expanded only with its full stop —
 * "Georgia Tech" is a name in its own right and must not become "Georgia
 * Technology" — and "St." is left alone, since it is Saint in one name and
 * State in another. */
const ABBREVIATIONS: [RegExp, string][] = [
  [/\binst\.?(?=\s|$)/gi, 'Institute'],
  [/\buniv\.?(?=\s|$)/gi, 'University'],
  [/\bcoll\.?(?=\s|$)/gi, 'College'],
  [/\bpoly\.?(?=\s|$)/gi, 'Polytechnic'],
  [/\bintl\.?(?=\s|$)/gi, 'International'],
  [/\bnatl\.?(?=\s|$)/gi, 'National'],
  [/\bengr\.?(?=\s|$)/gi, 'Engineering'],
  [/\btech\.(?=\s|$)/gi, 'Technology'],
  [/\bsci\.(?=\s|$)/gi, 'Science'],
  [/\bagri\.(?=\s|$)/gi, 'Agricultural'],
];

/** An institution's name with those abbreviations spelled out. Everything else
 * is left exactly as given — this is not a spell-checker. */
export function expandInstitutionAbbreviations(name: string): string {
  return ABBREVIATIONS.reduce((out, [re, word]) => out.replace(re, word), name).replace(/\s{2,}/g, ' ').trim();
}

// Remembered per name (efficiency, 2026-10-07): one audit asks about the same
// few names hundreds of times (classify's duplicate check compares every pair
// of transfer rows), and each fold runs about twenty regular expressions. The
// fold depends on the name alone, so a remembered answer is the same answer —
// if it ever depends on anything else (a sheet parameter, a setting), remove
// this cache. Capped so names read from transcripts cannot grow it without limit.
const universityFolds = new Map<string, string>();

/** "Univ. of Notre-Dame " → "university of notre dame" (abbreviations spelled
 * out since 2026-09-08, then case, punctuation and
 * diacritics ignored; whitespace collapsed). Non-Latin letters are kept, but
 * the sheet convention (2026-09-03) is the university's name in CAPITAL
 * ENGLISH exactly as its transcripts print it.
 *
 * The sheet's university names are what the import read from official
 * transcripts and are never altered (DGS 2026-10-07). This folds the same way
 * on both sides — case, punctuation, spacing, spelled-out abbreviations, a
 * leading "The" — and must never drop a word from a name (which school a name
 * means is `schoolKey`'s question). The fold itself is foldUniversity, below;
 * this remembers its answers. */
export function normalizeUniversity(name: string): string {
  let folded = universityFolds.get(name);
  if (folded === undefined) {
    if (universityFolds.size >= 1000) universityFolds.clear();
    folded = foldUniversity(name);
    universityFolds.set(name, folded);
  }
  return folded;
}

/** The fold normalizeUniversity remembers — see its comment for the rules. */
function foldUniversity(name: string): string {
  return expandInstitutionAbbreviations(name)
    .normalize('NFKD')
    .replace(/\p{M}+/gu, '') // strip the accents NFKD split off
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
    // "The Johns Hopkins University" and "Johns Hopkins University" are one
    // school; a sheet row written either way must match (2026-09-08).
    .replace(/^the /, '');
}

/** Words of a transcript's own heading, as the reader meets them beside a
 * school's name (stripRecordWords in src/transcript/external.ts). */
const RECORD_WORDS = new Set(['official', 'unofficial', 'electronic', 'academic', 'student', 'transcript', 'transcripts', 'record', 'records', 'document', 'documents', 'information', 'copy', 'office', 'registrar', 'page']);

const schoolKeys = new Map<string, string>(); // remembered per name, and capped, as universityFolds is

/** Which school a name means: the folded name without the heading words a
 * transcript prints before or after it. "GEORGIA INSTITUTE OF TECHNOLOGY
 * OFFICIAL DOCUMENT INFORMATION" is what Georgia Tech's official transcript
 * prints, so its rulings are filed under all of it, for good (DGS 2026-10-07);
 * its unofficial transcript prints the plain name, and found none of them (DGS
 * 2026-12-25). For comparing two names only: never shown, never stored, and
 * asked only after the name itself (external.ts). A campus is not a heading
 * word, so "Purdue University Fort Wayne" stays a school of its own. */
export function schoolKey(name: string): string {
  let key = schoolKeys.get(name);
  if (key === undefined) {
    if (schoolKeys.size >= 1000) schoolKeys.clear();
    key = withoutRecordWords(normalizeUniversity(name));
    schoolKeys.set(name, key);
  }
  return key;
}

function withoutRecordWords(folded: string): string {
  const words = folded.split(' ').filter((w) => w !== '');
  const filler = (w: string): boolean => RECORD_WORDS.has(w) || w === 'of' || w === 'the' || w === 'and';
  let start = 0;
  let end = words.length;
  while (end > start && filler(words[end - 1]!)) end -= 1;
  while (start < end && filler(words[start]!)) start += 1;
  // A name of filler words alone is not stripped to nothing, nor one that only
  // begins or ends with an "of".
  return start < end && [...words.slice(0, start), ...words.slice(end)].some((w) => RECORD_WORDS.has(w)) ? words.slice(start, end).join(' ') : folded;
}

/** Every reading of a course id's subject, the whole prefix first (credit-
 * transfer review 2026-10-28). Schools print a college prefix or a level
 * suffix around the department: Wisconsin "COMP SCI 787", UT Austin "C S 314",
 * Boston University "CAS CS 505" (college, then department), NYU
 * "CSCI-GA.1170" and Indiana "CSCI-P 556" (department, then a level or campus
 * letter), Johns Hopkins "EN.601.433" (school.department.course). Reading only
 * the first word made every one of them a course outside CSE, cut by the
 * nine. The candidates are the letters of everything before the course number
 * ("COMPSCI", "CS", "CASCS", "CSCIGA"), its first and its last part ("CAS",
 * "CS"; "CSCI", "GA"), one or two letters glued to the number after a word
 * ("CAS CS505" → "CS"; DGS 2026-11-03), and a department number between a
 * school and a course number ("601"; Rutgers' "198"). A course is a CSE course
 * when any candidate is on the `cse_subject_codes` list. A code of digits
 * alone has none. */
export function subjectCodes(courseId: string, institution?: string): string[] {
  const numbered = /^\s*\d{1,2}\s*:\s*(\d{3})\s*:\s*\d{3}\s*$/.exec(courseId);
  if (numbered) return [numbered[1]!];
  const id = courseId.toUpperCase();
  // A leading scheme year or level before the letters is not the subject's
  // end: VTU "18CS53", KCL "7CCSMML" (review of the fix, 2026-10-29 — it read
  // as no subject).
  const body = id.replace(/^\s*\d+(?=\s*[A-Z])/, '');
  let prefix = /^[^0-9]*/.exec(body)![0];
  // One or two letters glued to the course number after a separate subject
  // word belong to the number: City College "CSC I0400" is subject CSC, not
  // CSCI (review of the fix, 2026-10-29). Written without a lookbehind, which
  // Safari before 16.4 cannot compile.
  // …and are a reading of their own, last: after a college word they are the
  // department — "CAS CS505" is Boston University's CS, as "CAS CS 505" is
  // (DGS 2026-11-03: the final check's question of 2026-10-29, option (b); it
  // read as the college, CAS, outside CSE). A letter of a course number
  // ("COMS W4111", "SS ZG519") names a CSE course only if the list holds it.
  const glued = /\s([A-Z]{1,2})$/.exec(prefix);
  let gluedLetters: string | undefined;
  if (glued && /[A-Z]/.test(prefix.slice(0, glued.index))) {
    gluedLetters = glued[1]!;
    prefix = prefix.slice(0, glued.index + 1);
  }
  const parts = prefix.split(/[^A-Z]+/).filter((p) => p !== '');
  const out = parts.length > 0 ? [parts.join(''), parts[0]!, parts[parts.length - 1]!] : [];
  if (gluedLetters !== undefined) out.push(gluedLetters);
  const dotted = /^\s*[A-Z]{1,4}\.(\d{3})\.\d{3}/.exec(id);
  if (dotted) out.push(dotted[1]!);
  // The same code in Johns Hopkins' two-cell layout, "EN 601.433" (red-team
  // RT-285): its department too, for Johns Hopkins only — at another school
  // "EE 601.001" is course 601, section 001, not department 601.
  const spaced = isJohnsHopkins(institution) ? /^\s*[A-Z]{2}\s+(\d{3})\.\d{3}\s*$/.exec(id) : null;
  if (spaced) out.push(spaced[1]!);
  return [...new Set(out)];
}

/** Is this institution Johns Hopkins? Its course codes are
 * school.department.course ("EN.601.433"), and its two-cell layout prints the
 * same code with a space ("EN 601.433"; DECISIONS 2026-09-08, 2026-10-30;
 * red-team RT-285). Through normalizeUniversity, so "The Johns Hopkins
 * University" and a name that goes on to a school ("Johns Hopkins University
 * Whiting School of Engineering") are the same institution. */
export function isJohnsHopkins(institution: string | undefined): boolean {
  return institution !== undefined && /^johns hopkins\b/.test(normalizeUniversity(institution));
}

/** Is a course from ANOTHER university a CSE course, for §4.2's nine-credit
 * allowance for courses "taken from a department other than CSE"? (DGS
 * 2026-09-09.)
 *
 *   1. the ExternalCourses row's `is_cse override` box, when the DGS has
 *      ticked it: this one course is a CSE course (DGS 2026-12-07; an
 *      unticked box leaves it to the list). An `is_cse` cell of the column's
 *      pre-checkbox form still reads yes / no (ECE is on the list on purpose
 *      since 2026-10-04: the department reads "a department other than CSE"
 *      as "outside computing"; P4-data-6);
 *   2. otherwise the Parameters tab's `cse_subject_codes` list;
 *   3. `undefined` when the sheet has no list at all (or a blank cell) — the
 *      course is then held for the DGS, who decides whether it is a CSE course
 *      (allocate.ts `cseUnknown`, since 2026-10-03; it used to leave the
 *      allowance off — policy review round 3, P3-sheet-6 (a)).
 *
 * A code the list does not name is OUTSIDE CSE, not "unknown": the list is
 * where the DGS says which codes mean CSE, so its silence is an answer. The
 * course's line says which of the two decided it, so a wrong answer is
 * visible and correctable rather than silent. */
export function isCseCourse(
  courseId: string,
  rule: ExternalRule | undefined,
  cseSubjectCodes: string[] | undefined,
  /** The course's university: a Johns Hopkins code read in its two-cell
   * layout names its department only there (subjectCodes; RT-285). */
  institution?: string,
): boolean | undefined {
  if (rule?.isCse !== undefined) return rule.isCse;
  if (cseSubjectCodes === undefined) return undefined;
  // No course number, no subject to read (DGS 2026-11-22): a tick in the
  // DGS's is_cse override box decides, and until then nothing is assumed.
  if (hasNoCourseId(courseId)) return undefined;
  return subjectCodes(courseId, institution).some((code) => cseSubjectCodes.includes(code));
}

/** True for any spelling of Notre Dame as an institution name.
 *
 * Goes through normalizeUniversity() — the same folding every OTHER
 * institution comparison in this file uses — so hyphens, full stops and the
 * abbreviations a transcript (or a student typing the name by hand) may carry
 * are gone before the comparison: "Notre-Dame" and "Univ. of Notre Dame" are
 * the same school as "University of Notre Dame". The old regex read `\s*`
 * between the two words, so every hyphenated spelling silently failed — which
 * zeroed a 4+1's credit, dropped their coursework out of the DGS review
 * request, and refused it as a §5.2 transfer it never was (red-team 2026-09-13).
 *
 * A bare "ND" is accepted only when it is the WHOLE name: a student typing
 * just those two letters into this app can only mean Notre Dame, while
 * "ND State University" is a different school and must not match. */
/** The University of Notre Dame's own names, folded as normalizeUniversity
 * folds them (red-team RT-044): "Notre Dame" or "University of Notre Dame",
 * either with "du Lac" (its legal name); after "University of Notre Dame", one
 * of its colleges, schools or offices ("… College of Engineering", "… Office
 * of the Registrar", "… Graduate School"); then the town a transcript or a
 * student may write after the name ("…, Notre Dame, IN 46556"). Any OTHER
 * name containing "Notre Dame" is another school, never this one: an
 * institution named before it ("Saint Mary's College, Notre Dame, Indiana",
 * "Holy Cross College at Notre Dame") or a further part of its name after it
 * ("Notre Dame of Marbel University", "Université Notre-Dame d'Haïti",
 * "Notre Dame College of Ohio") — DECISIONS 2026-10-08, item 11: other
 * universities named Notre Dame are not Notre Dame. A college or school is
 * accepted only after "University of", so "Notre Dame College of …" stays out. */
const NOTRE_DAME_OWN_NAME = new RegExp(
  '^(?:university of notre dame(?: du lac)?' +
    '(?: (?:the )?graduate school| (?:college|school) of [\\p{L}\\p{N} ]+?| office of the (?:university )?registrar| registrar)?' +
    '|notre dame(?: du lac)?)' +
    '(?: notre dame| south bend)?(?: in| indiana)?(?: \\d{5}(?: \\d{4})?)?(?: usa| united states(?: of america)?)?$',
  'u',
);

export function isNotreDameInstitution(name: string | undefined): boolean {
  if (name === undefined) return false;
  const normalized = normalizeUniversity(name);
  if (normalized === 'nd') return true;
  // Its own name first: the engine asks this of every course from elsewhere,
  // several times over, and the list of the others is the slow part — it is
  // read only for a name that passes (efficiency, 2026-12-24).
  if (!NOTRE_DAME_OWN_NAME.test(normalized)) return false;
  // The other Notre Dames read on the folded name too, so a hyphen, an accent
  // or a capital cannot slip past the list (red-team RT-044).
  return !namesOtherNotreDame(name) && !namesOtherNotreDame(normalized);
}

/** "cs-5321" / "CS 5321" / "cs5321" → "CS5321". */
export function normalizeCourseId(id: string): string {
  return id.toUpperCase().replace(/[\s\-–—_./]+/g, '');
}

/** What a student or the DGS types for a course whose transcript prints no
 * course number — "N/A", "n/a", "NA", "none", "-", "TBD" … — normalized. */
const NO_COURSE_ID = new Set(['', 'NA', 'NONE', 'NIL', 'NULL', 'TBA', 'TBD', 'NOCODE', 'NOID', 'NONUMBER', 'NOTAPPLICABLE', 'NOTAVAILABLE', 'UNKNOWN', '?']);

/** A course with no course number (DGS 2026-11-22, on Xi'an Jiaotong
 * University's transcripts, which print none: "When this happens, can you use
 * the title to match the courses, instead of the course id?"). Such a course
 * is its university and its TITLE — in the ExternalCourses match
 * (`findExternalRule`), the review request's rows, the duplicate check and
 * the CSE test — never "the course N/A". */
export function hasNoCourseId(id: string | undefined): boolean {
  return NO_COURSE_ID.has(normalizeCourseId(id ?? ''));
}

/** How a course is named wherever the app lists it in words (DGS 2026-12-07:
 * "Can you let the courses be listed with the titles instead of course numbers
 * if the course numbers are 'N/A'? If that's not the case, just list courses
 * using the course numbers."): a course with no course number
 * (`hasNoCourseId`) by its title, in quotes so a list of them reads apart
 * (“Machine Learning”, “Distributed Computing”); any other by its number. A
 * course with neither keeps what it has. Never a key: matching, sorting and
 * the paste-ready sheet rows keep the id itself. */
export function courseName(c: { courseId: string; title?: string | undefined }): string {
  const title = c.title?.trim();
  return hasNoCourseId(c.courseId) && title ? `“${title}”` : c.courseId;
}

/** A course id as courses are told apart by it: the normalized id, or `''`
 * for every way of writing "no number" — so "N/A" and "none" are one key and
 * the title decides. */
export function courseIdKey(id: string | undefined): string {
  return hasNoCourseId(id) ? '' : normalizeCourseId(id ?? '');
}

/** A course title as the match compares it (DGS 2026-11-07): case, spacing
 * and punctuation aside, "&" as "and" — "Text Mining: A New Paradigm" and
 * "TEXT MINING - A NEW PARADIGM" are one title. */
export function normalizeCourseTitle(title: string | undefined): string {
  return (title ?? '')
    .toUpperCase()
    .replace(/&/g, ' AND ')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}
