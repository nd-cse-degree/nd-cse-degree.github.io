// Typed accessors over the Parameters tab. A missing or malformed value returns
// undefined AND records a SheetIssue; the engine turns undefined into
// "cannot evaluate — rules sheet is missing <key>" (never a silent pass).
import { GRADE_POINTS } from '../engine/grades.ts';
import type { Grade } from '../engine/types.ts';
import { canonicalCourseId } from './course-id.ts';
import type { Parameters, SheetIssue } from './types.ts';
import { DISPLAY_PARAMETER_KEYS, KNOWN_PARAMETER_KEYS, RETIRED_PARAMETER_KEYS } from './types.ts';

/** Parameters rows whose number is also the Graduate School's minimum, with
 * no constant in the code behind them (README § A5b): each with the Graduate
 * School's value, its test for "looser" and the Graduate School's sentence.
 * A looser row reads as the Graduate School's value (policy review round 3,
 * P3-ac-5b-6.1-4; DGS 2026-10-07: option (a), "Yes — hold the Graduate
 * School's floor"), as the Courses tab's §4.1 level guard already works. */
const GRADUATE_SCHOOL_FLOORS: { key: string; floor: number; looser: (n: number) => boolean; limit: string; source: string }[] = [
  { key: 'ms_time_limit_years', floor: 5, looser: (n) => n > 5, limit: 'at most 5 years', source: 'Academic Code §6.1.4: “All requirements for the master’s degree must be completed within five years.”' },
  { key: 'ms_total_credits_min', floor: 30, looser: (n) => n < 30, limit: 'at least 30 credits', source: 'Academic Code §6.1.1: “At least thirty (30) credit hours are required for the master’s degree.”' },
  { key: 'gpa_min', floor: 3, looser: (n) => n < 3, limit: 'at least 3.0', source: 'Academic Code §4.5: “Continuation in a graduate degree program, admission to degree candidacy, and graduation require maintenance of at least a 3.0 (B) cumulative grade point average”' },
  { key: 'fulltime_credits_min', floor: 9, looser: (n) => n < 9, limit: 'at least 9 credits', source: 'Academic Code §3.3: “A full-time student is one who registers for at least nine credit hours per semester.”' },
  { key: 'summer_fulltime_credits_min', floor: 6, looser: (n) => n < 6, limit: 'at least 6 credits', source: 'DGS Handbook §10.3.2: “may include summer session if the student is registered for six or more credits” — the DGS kept this row on the sheet on 2026-10-04, never to be set below six' },
  { key: 'phd_time_limit_years', floor: 8, looser: (n) => n > 8, limit: 'at most 8 years', source: 'Academic Code §6.2.6: “The student must fulfill all doctoral requirements, including the dissertation, its defense, and the official submission within eight years from the time of matriculation”' },
  // Seven more rows that carry an Academic Code number themselves (policy
  // review round 4, P4-data-1; DGS 2026-10-11: option (a), the rule of
  // 2026-10-07 — "a row may tighten the rule, never loosen it"): the §4.6
  // transfer caps and five-year windows, and §4.1's six credits below 60000.
  // transfer_min_grade (§4.6's B) is held in gradeLetter(), below; the Ph.D.'s
  // sixty credits (§6.2.1, with its branch for a previously awarded master's)
  // in the engine (phd.ts phdTotalRequired) and warned about here.
  { key: 'transfer_unfinished_ms_credits_max', floor: 6, looser: (n) => n > 6, limit: 'at most 6 credits', source: 'Academic Code §4.6: “A student transferring from an unfinished master’s program may not transfer more than six (6) semester credit hours”' },
  { key: 'ms_transfer_completed_ms_credits_max', floor: 9, looser: (n) => n > 9, limit: 'at most 9 credits', source: 'Academic Code §4.6: “If the student has completed a master’s or Ph.D. program, he or she may transfer up to nine (9) semester credit hours to a Notre Dame master’s program”' },
  { key: 'phd_transfer_completed_ms_credits_max', floor: 24, looser: (n) => n > 24, limit: 'at most 24 credits', source: 'Academic Code §4.6: “… and up to 24 semester-credit hours to a Notre Dame Ph.D. program”' },
  { key: 'ms_transfer_window_years', floor: 5, looser: (n) => n > 5, limit: 'at most 5 years', source: 'Academic Code §4.6: “the courses were completed within a five-year period prior to admission to a graduate degree program at Notre Dame”' },
  { key: 'phd_transfer_window_years', floor: 5, looser: (n) => n > 5, limit: 'at most 5 years', source: 'Academic Code §4.6: “the courses were completed within a five-year period prior to admission to a graduate degree program at Notre Dame”' },
  { key: 'ms_4xxxx_credits_max', floor: 6, looser: (n) => n > 6, limit: 'at most 6 credits', source: 'Academic Code §4.1: “The advanced undergraduate courses numbered 40000 – 59999 may be taken to satisfy up to six hours of graduate credit requirements.”' },
  { key: 'phd_4xxxx_cse_credits_max', floor: 6, looser: (n) => n > 6, limit: 'at most 6 credits', source: 'Academic Code §4.1: “The advanced undergraduate courses numbered 40000 – 59999 may be taken to satisfy up to six hours of graduate credit requirements.”' },
];

/** §4.6's grade floor for transfer credit (P4-data-1 (a)): a letter below B is
 * looser than the Graduate School allows, so the app holds B. */
const TRANSFER_GRADE_FLOOR = { key: 'transfer_min_grade', floor: 'B', source: 'Academic Code §4.6: “grades of B (3.0 on 4.0 scale) or better were achieved”' };
/** The subject codes a cse_subject_codes cell holds: split on ; , or /, each entry's letters and
 * digits only, upper-cased (so "COMP SCI" and "CSCI-GA" match a course id's code), empties dropped.
 * One reading for the list and for the blank-cell check (red-team RT-276). */
const subjectCodesIn = (cell: string): string[] =>
  cell
    .split(/[;,/]/)
    .map((s) => s.trim().toUpperCase().replace(/[^A-Z0-9]/g, ''))
    .filter((s) => s !== '');
const letterPoints = (v: string): number => ({ A: 4, B: 3, C: 2, D: 1 })[v.charAt(0) as 'A' | 'B' | 'C' | 'D'] + (v.endsWith('+') ? 0.3 : v.endsWith('-') ? -0.3 : 0);
/** The Academic Code's Ph.D. credit floor (§6.2.1): sixty, or 30 beyond a
 * previously awarded master's — so a lower row is warned about, and the engine
 * holds sixty for a student without such a master's (P4-data-1 (a)). */
export const PHD_TOTAL_CREDITS_FLOOR = 60;
const FLOOR_OF = new Map(GRADUATE_SCHOOL_FLOORS.map((f) => [f.key, f]));

/** What each number on the Parameters tab counts, and the most it could be
 * (red-team RT-057, 2026-12-11). The reader refused only a blank cell or text
 * that is no number, so -1 or 0 in a minimum row turned the requirement Met,
 * a fraction of a month reached a deadline as "2027-2.5-15" and 1e9 semesters
 * walked the candidacy count a billion times, with no line naming the key. A
 * value below 0, written other than as plain digits, a fraction where the
 * rule counts whole things, or beyond any value the rule could have is a
 * mistyped cell — held exactly like a missing one (DECISIONS 2026-10-11,
 * P4-data-2): an error naming the key, and "cannot evaluate". The bounds are
 * loose on purpose — a row above one is a typo, not a policy. README § A5
 * lists them. */
type NumberKind = 'credits' | 'semesters' | 'months' | 'years' | 'courses' | 'groups' | 'gpa';
const KIND: Record<NumberKind, { whole: boolean; max: number; unit: string; plausible: string }> = {
  credits: { whole: false, max: 200, unit: 'credits', plausible: 'number of credits' },
  semesters: { whole: true, max: 20, unit: 'semesters', plausible: 'number of semesters' },
  months: { whole: true, max: 120, unit: 'months', plausible: 'number of months' },
  years: { whole: true, max: 15, unit: 'years', plausible: 'number of years' },
  courses: { whole: true, max: 50, unit: 'courses', plausible: 'number of courses' },
  groups: { whole: true, max: 50, unit: 'groups', plausible: 'number of groups' },
  gpa: { whole: false, max: 4, unit: 'grade points', plausible: 'GPA' },
};
/** Every key the engine reads as a number (PARAMETER_READERS' default), with
 * its kind — tests/parameter-values.test.ts fails on one left out. */
export const NUMBER_KINDS: Readonly<Record<string, NumberKind>> = {
  ms_total_credits_min: 'credits',
  ms_regular_credits_min: 'credits',
  ms_project_credits_min: 'credits',
  ms_4xxxx_credits_max: 'credits',
  ms_noncse_credits_max: 'credits',
  ms_time_limit_years: 'years',
  ms_transfer_completed_ms_credits_max: 'credits',
  ms_transfer_window_years: 'years',
  phd_total_credits_min: 'credits',
  phd_regular_credits_min: 'credits',
  phd_nd_credits_min: 'credits',
  phd_4xxxx_cse_credits_max: 'credits',
  phd_noncse_6xxxx_credits_max: 'credits',
  phd_transfer_window_years: 'years',
  phd_transfer_completed_ms_credits_max: 'credits',
  phd_residency_semesters: 'semesters',
  phd_time_limit_years: 'years',
  transfer_unfinished_ms_credits_max: 'credits',
  fulltime_credits_min: 'credits',
  summer_fulltime_credits_min: 'credits',
  qualifier_deadline_semesters: 'semesters',
  category_courses_required: 'courses',
  category_distinct_groups_required: 'groups',
  research_qualifier_deadline_months: 'months',
  candidacy_deadline_semester: 'semesters',
  gpa_min: 'gpa',
};

/** What a 0 does in a row where it is legal but likely a slip (RT-057): it is
 * followed, and the DGS is warned by name. Not in a cap (`_max`), where 0 is
 * an ordinary "none", nor in a Graduate School row whose 0 is looser — that
 * row's own warning says the floor is used (as does phd_total_credits_min's). */
const ZERO_EFFECT: Readonly<Record<string, string>> = {
  ms_regular_credits_min: 'every student meets the requirement it sets',
  ms_project_credits_min: 'every student meets the requirement it sets',
  phd_regular_credits_min: 'every student meets the requirement it sets',
  phd_nd_credits_min: 'every student meets the requirement it sets',
  phd_residency_semesters: 'every student meets the requirement it sets',
  category_courses_required: 'every student meets the requirement it sets',
  category_distinct_groups_required: 'every student meets the requirement it sets',
  ms_time_limit_years: 'every student is past the time limit',
  phd_time_limit_years: 'every student is past the time limit',
  ms_transfer_window_years: 'no course is recent enough to transfer',
  phd_transfer_window_years: 'no course is recent enough to transfer',
  qualifier_deadline_semesters: 'the deadline it sets falls at entry',
  research_qualifier_deadline_months: 'the deadline it sets falls at entry',
  candidacy_deadline_semester: 'the deadline it sets falls at entry',
};

/** A Parameters cell read as a number: the number, or what it should have
 * been (the error's "is not …"). A blank cell is never 0 (Number('') is). */
function checkNumber(key: string, value: string): { n: number } | { want: string } {
  const v = value.trim();
  if (v === '') return { want: 'a number (the cell is blank)' };
  const n = Number(v);
  if (!Number.isFinite(n)) return { want: 'a number' };
  if (n < 0) return { want: 'a number of 0 or more' };
  // Number() also takes '1e9', '0x10' and '+5' (RT-057).
  if (!/^\d+(\.\d+)?$/.test(v)) return { want: 'a plain number such as 24 (digits and a decimal point only)' };
  const kind = NUMBER_KINDS[key] !== undefined ? KIND[NUMBER_KINDS[key]!] : undefined;
  if (kind?.whole && !Number.isInteger(n)) return { want: `a whole number of ${kind.unit}` };
  if (kind && n > kind.max) return { want: `a plausible ${kind.plausible} (${kind.max} at most)` };
  return { n };
}

/** The reader the engine uses for each key that is not a number (moved here
 * from context.ts, red-team RT-251, so assembly can read every key the same
 * way). cse_subject_codes' reader never reports: its blank cell is an
 * assembly error of its own. */
export const PARAMETER_READERS: Readonly<Record<string, 'grade' | 'codes' | 'courses'>> = {
  category_min_grade: 'grade',
  transfer_min_grade: 'grade',
  cse_subject_codes: 'codes',
  phd_seminar_courses: 'courses',
};

/** One key's value, through the reader the engine uses for it. */
export function readParameter(params: Parameters, key: string): unknown {
  switch (PARAMETER_READERS[key]) {
    case 'grade':
      return params.gradeLetter(key);
    case 'codes':
      return params.codeList(key);
    case 'courses':
      return params.courseList(key);
    default:
      return params.number(key);
  }
}

export function makeParameters(
  raw: Map<string, { value: string; section: string; row: number }>,
  issues: SheetIssue[],
): Parameters {
  const known = new Set<string>(KNOWN_PARAMETER_KEYS);
  const display = new Set<string>(DISPLAY_PARAMETER_KEYS);

  // What a missing key actually costs. The general answer is "the requirement
  // cannot be evaluated"; a key whose absence does something else says so,
  // rather than sending the DGS looking for a row that never turns amber
  // (2026-09-09).
  const MISSING_CONSEQUENCE: Record<string, string> = {
    summer_fulltime_credits_min:
      'the MSCSE residency row cannot count a summer session by its credits — it reads "cannot evaluate" for a student whose only registration that could count is a summer (a summer beside a full-time spring or fall still counts)',
    // What the engine does since 2026-10-03 (policy review round 3,
    // P3-sheet-6 (a)): it holds the course, it does not skip the limit.
    cse_subject_codes:
      'a course transferred from another university can be placed inside CSE (for the nine-credit limit on courses "taken from a department other than CSE", §3.2/§4.2) only by a tick in its ExternalCourses row’s is_cse override box, and outside CSE not at all, so every such course without a tick is held for the DGS instead of counting — today that is nearly all of them, including courses the sheet already approves',
  };
  for (const key of known) {
    if (!raw.has(key)) {
      const consequence = MISSING_CONSEQUENCE[key] ?? 'every requirement that needs it will show "cannot evaluate"';
      issues.push({
        severity: 'error',
        tab: 'Parameters',
        message: `The Parameters tab is missing the key '${key}' — ${consequence} until it is added.`,
      });
    }
  }
  // A blank subject-code cell reads as a missing key (codeList), with the same
  // cost, and used to raise nothing (P3-sheet-6 (a)). Blank as codeList reads it:
  // a cell of punctuation only ("-") holds no code either (red-team RT-276).
  const codes = raw.get('cse_subject_codes');
  if (codes !== undefined && subjectCodesIn(codes.value).length === 0) {
    issues.push({
      severity: 'error',
      tab: 'Parameters',
      row: codes.row,
      column: 'value',
      message: `Parameters row ${codes.row}: 'cse_subject_codes' is blank — ${MISSING_CONSEQUENCE.cse_subject_codes} until the codes are filled in.`,
    });
  }
  for (const [key, entry] of raw) {
    // A key moved into the code (README § A5b): changing the row changes
    // nothing, so the DGS is told to delete it (2026-10-04).
    const retired = RETIRED_PARAMETER_KEYS[key];
    if (retired !== undefined) {
      issues.push({
        severity: 'warning',
        tab: 'Parameters',
        row: entry.row,
        message: `Parameters row ${entry.row}: '${key}' is no longer read — ${retired}. Changing the row changes nothing; delete it.`,
      });
      continue;
    }
    if (!known.has(key) && !display.has(key)) {
      issues.push({
        severity: 'warning',
        tab: 'Parameters',
        row: entry.row,
        message: `Parameters row ${entry.row}: the app does not know the key '${key}' — ignored (fine if it is for humans).`,
      });
    }
  }

  // The Graduate School's own minimums that live only on this tab (policy
  // review round 3, P3-ac-5b-6.1-4; DGS 2026-10-07: "apply the suggested
  // handling"). The Academic Code: "The following information represents the
  // minimum standards established by the Graduate School. Individual programs
  // may require higher standards." Such a row may be tightened, never
  // loosened. A looser one is warned about, and the app holds the Graduate
  // School's value (number(), below; DGS 2026-10-07, P3-ac-5b-6.1-4 (a)).
  // The warning names the value the app uses, so the next DGS sees why.
  for (const floor of GRADUATE_SCHOOL_FLOORS) {
    const entry = raw.get(floor.key);
    if (!entry) continue;
    // A value the reader refuses is reported as such (RT-057), not as looser.
    const read = checkNumber(floor.key, entry.value);
    if ('want' in read || !floor.looser(read.n)) continue;
    issues.push({
      severity: 'warning',
      tab: 'Parameters',
      row: entry.row,
      column: 'value',
      message: `Parameters row ${entry.row}: '${floor.key}' is ${entry.value.trim()}, looser than the Graduate School allows — ${floor.limit} (${floor.source}). The app uses the Graduate School’s ${floor.floor} instead: a program may set a higher standard, never a lower one. Set the row to ${floor.floor} or stricter.`,
    });
  }

  const grade = raw.get(TRANSFER_GRADE_FLOOR.key);
  if (grade && /^[A-D][+-]?$/.test(grade.value.trim().toUpperCase()) && letterPoints(grade.value.trim().toUpperCase()) < letterPoints(TRANSFER_GRADE_FLOOR.floor)) {
    issues.push({
      severity: 'warning',
      tab: 'Parameters',
      row: grade.row,
      column: 'value',
      message: `Parameters row ${grade.row}: '${TRANSFER_GRADE_FLOOR.key}' is ${grade.value.trim()}, looser than the Graduate School allows — B or better (${TRANSFER_GRADE_FLOOR.source}). The app uses B instead: a program may set a higher standard, never a lower one. Set the row to B or stricter.`,
    });
  }
  const phdTotal = raw.get('phd_total_credits_min');
  const phdTotalRead = phdTotal ? checkNumber('phd_total_credits_min', phdTotal.value) : undefined;
  if (phdTotal && phdTotalRead && 'n' in phdTotalRead && phdTotalRead.n < PHD_TOTAL_CREDITS_FLOOR) {
    issues.push({
      severity: 'warning',
      tab: 'Parameters',
      row: phdTotal.row,
      column: 'value',
      message: `Parameters row ${phdTotal.row}: 'phd_total_credits_min' is ${phdTotal.value.trim()}, below the Graduate School's sixty — Academic Code §6.2.1: “At least sixty (60) credit hours, or a minimum of 30 credit hours beyond a previously awarded master’s degree, are required for the Ph.D.” The app holds 60 for a student without an earlier master's and follows this row for one with it. Check the row.`,
    });
  }

  // A 0 that waives a minimum, closes a window or moves a deadline to entry
  // (RT-057): followed — it may be meant — and named, so a slip is seen.
  for (const [key, effect] of Object.entries(ZERO_EFFECT)) {
    const entry = raw.get(key);
    if (!entry) continue;
    const read = checkNumber(key, entry.value);
    if ('want' in read || read.n !== 0) continue;
    issues.push({
      severity: 'warning',
      tab: 'Parameters',
      row: entry.row,
      column: 'value',
      message: `Parameters row ${entry.row}: '${key}' is 0, so ${effect}. The app follows the row; if 0 is not what was meant, correct it.`,
    });
  }

  const reported = new Set<string>();
  /** `consequence` names what the reader loses, since a display-only key does
   * not make any requirement "cannot evaluate" (2026-09-09). */
  const badValue = (key: string, want: string, consequence = 'the requirements that need it show "cannot evaluate"') => {
    if (reported.has(key)) return;
    reported.add(key);
    const entry = raw.get(key);
    issues.push({
      severity: 'error',
      tab: 'Parameters',
      row: entry?.row,
      column: 'value',
      message: `Parameters key '${key}': value '${entry?.value}' is not ${want} — ${consequence}.`,
    });
  };

  const parameters: Parameters = {
    raw,
    number: (key) => {
      const entry = raw.get(key);
      if (!entry) return undefined;
      // A blank cell, text, or a number the rule cannot have reads as missing (RT-057).
      const read = checkNumber(key, entry.value);
      if ('want' in read) {
        badValue(key, read.want);
        return undefined;
      }
      // A Graduate School floor set looser reads as the floor (P3-ac-5b-6.1-4 (a)).
      const floor = FLOOR_OF.get(key);
      return floor !== undefined && floor.looser(read.n) ? floor.floor : read.n;
    },
    gradeLetter: (key) => {
      const entry = raw.get(key);
      if (!entry) return undefined;
      const v = entry.value.trim().toUpperCase();
      if (!/^[A-D][+-]?$/.test(v)) {
        badValue(key, "a letter grade like 'B'");
        return undefined;
      }
      // §4.6's B held (P4-data-1 (a)) — first, so a D- or D+ there still reads as B.
      if (key === TRANSFER_GRADE_FLOOR.key && letterPoints(v) < letterPoints(TRANSFER_GRADE_FLOOR.floor)) return TRANSFER_GRADE_FLOOR.floor;
      // A floor must be a passing letter on Notre Dame's own table (A, A-, B+, … D): A+, D+ and
      // D- passed the pattern, yet no grade can be compared with them, so every course failed the
      // floor — "an A is below the D- floor" (red-team RT-275). Refused like any mistyped cell.
      if ((GRADE_POINTS[v as Grade] ?? 0) <= 0) {
        badValue(key, "a letter grade like 'B'");
        return undefined;
      }
      return v;
    },
    // A list of SUBJECT codes — "CS; CSCI; COMPSCI" (2026-09-09). Forgiving
    // about the separator (; , /) and about case, like the Courses tab's
    // category_group cell. A BLANK cell reads the same as a missing key —
    // undefined, "the sheet has not said" — never as an empty list: an empty
    // list would mean "no subject code anywhere means CSE", which would put
    // every transferred course inside the non-CSE allowance on the strength
    // of an empty cell.
    codeList: (key) => {
      const entry = raw.get(key);
      if (!entry) return undefined;
      // Letters and digits only, as subjectCodes reads a course id, so
      // "COMP SCI" or "CSCI-GA" in the cell matches (credit-transfer review
      // 2026-10-28: such an entry never equalled the derived code).
      const list = subjectCodesIn(entry.value);
      return list.length > 0 ? list : undefined;
    },
    // A list of COURSE ids — phd_seminar_courses, "CSE 63801, CSE 63802".
    // Forgiving about the separator (, ; / or a line break, like codeList) and
    // about case and the space before the number, as every course-id lookup is
    // (canonicalCourseId). An entry that is not a subject and a number makes
    // the whole cell a bad value — reported, and read as missing, so the row
    // reads Cannot evaluate rather than a silently different rule; the word
    // "and" is not taken for a separator (red-team RT-006, 2026-12-10).
    courseList: (key) => {
      const entry = raw.get(key);
      if (!entry) return undefined;
      const list = entry.value
        .split(/[,;/\n\r]/)
        .map((s) => s.trim())
        .filter((s) => s !== '')
        .map(canonicalCourseId);
      if (list.length === 0 || list.some((id) => !/^[A-Z]{2,6} \d{4,6}$/.test(id))) {
        badValue(key, "a list of course ids like 'CSE 63801, CSE 63802'");
        return undefined;
      }
      return list;
    },
  };
  // Every value read once now, through the reader the engine uses (red-team
  // RT-251): the readers report a bad value only when first asked, so
  // `npm run sync-sheet`, which prints the issues straight after assembly,
  // said "0 error(s)" for a sheet the self-check called broken. `reported`
  // keeps the engine's later reads from repeating a message.
  for (const key of known) if (raw.has(key)) readParameter(parameters, key);
  return parameters;
}
