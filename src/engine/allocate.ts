// Credit classification and cap allocation.
//
// Every entered course is first CLASSIFIED: which pool it can fill (regular /
// project / seminar / total-only / none), which credit caps it consumes, and how
// certain its credit is (definite / in progress / provisional — see status.ts).
// Then ALLOCATION fills the caps at credit granularity, order-independently:
// uncapped and single-cap credits greedily (provably optimal by an exchange
// argument), the rare multi-cap courses by exact search — never the prototype's
// entry-order greedy, where re-sorting the course list changed the verdict.
import { exactCredits, formatCredits } from './credits.ts';
import { canonicalCourseId, isIncompleteCourseId, resolveRuleRow } from '../data/assemble.ts';
import { approverToken, needsCourseApproval } from './decider.ts';
import { courseName, courseNameWithTitle, creditSystemFactor, creditSystemFactorLabel, externalRuling, hasNoCourseId, isCseCourse, isNotreDameInstitution, ndEquivalentCredits, needsApproval, normalizeCourseTitle, normalizeUniversity, transferableFor, universityCreditFactor, universityCreditSystem, universityGradeScale } from '../data/external.ts';
import { gradeFromScale } from '../data/grade-scale.ts';
import type { Counts, ExternalRule, RuleCourse, Rules, Transferable } from '../data/types.ts';
import { coreTitleSuggestion } from './core-title.ts';
import { looksNonRegularTitle } from '../data/course-checks.ts';
import { GRADES, GRADE_POINTS, countedTowardNoDegree, isAudit, isInProgress, isPassed, isWithdrawn, meetsGradeFloor, passesCreditFloor } from './grades.ts';
import type { Tier, TierSums } from './status.ts';
import { ZERO_SUMS } from './status.ts';
import { isEarlyStartCourse } from './early-start.ts';
import { transferKey, transferRecordedFor } from './transfer-recorded.ts';
import { postedTerms, type NdLumpCover } from './nd-lump.ts';
import { addDaysIso, addYearsIso, compareIso, compareTerm, endOfTerm, normalizeEntryTerm, semesterNumber, shiftTermYears, startOfTerm, termIndex, termLabel, termOfDate } from './term.ts';
import type { CourseEntry, Grade, MarkedLine, NdPosting, Program, Student, Term } from './types.ts';
import { ndPostingOf, oneSchool, pairedBlockRows, sameTransferCourse, transferTwinKey } from './nd-posting.ts';
import { countWord, isCovidCohort } from './requirements/context.ts';

/** `nondegree` (2026-10-03): Academic Code §2.3 — "No more than 12 credit hours
 * earned by a student while in non-degree status may be counted toward a degree
 * program." A Graduate School number, so it lives in code (as §3.5's six does,
 * DGS 2026-09-27), not in the Parameters tab. */
export type CapId = 'fourk' | 'noncse' | 'transfer' | 'sharedbs' | 'nondegree' | 'otherdegree' | `term:${number}`;
export const NON_DEGREE_CREDITS_MAX = 12;

/** `otherdegree` (2026-10-04, policy review P2-ac-1-3-2): Academic Code §2.2 —
 * "No more than nine credit hours of classes from any one master's degree may
 * be counted toward any other graduate degree" (DGS Handbook §2.9: the same
 * nine). For a student enrolled in two Notre Dame programs at once, the
 * courses ticked as also counting toward the other degree. A Graduate School
 * number, so it lives in code beside NON_DEGREE_CREDITS_MAX. */
export const DUAL_DEGREE_SHARED_CREDITS_MAX = 9;
/** `sharedbs`: Academic Code §4.6 — "students in an integrated
 * bachelor's/master's degree program may count up to six graduate-level
 * credits toward both degrees" (CSE §3.5's "one or two 3-credit CSE regular
 * courses" is the same six; the Ph.D.'s six counted toward two degrees is the
 * Graduate School's 2026-09-22 answer, and the same six). A Graduate School
 * number, so it lives in code (DGS 2026-09-27: "can't be changed by DGS …
 * rooted in the code"; policy review round 3, P3-sheet-5 / P3-sheet-6 (c);
 * DGS 2026-10-07: option (a)). It was the Parameters row
 * `ms_bs_double_count_credits_max` until then (RETIRED_PARAMETER_KEYS). */
export const BS_SHARED_CREDITS_MAX = 6;

/** `term:<termIndex>` (2026-10-03): Academic Code §3.8 "Maximal Registration"
 * — "During each semester of the academic year, a graduate student should not
 * register for more than 15 credit hours of graduate courses, i.e., 60000
 * through 90000-level courses. In the summer session, a graduate student
 * should not register for more than 10 credit hours." The DGS Handbook (§3.9)
 * says "may not"; a credit overload is the Registrar's eForm (§3.10.1).
 * DGS 2026-10-03 (P1-residency-enrollment-c4): "Change the code and cap a
 * semester's credits by following the graduate school's academic code and
 * the DGS handbook." Graduate School numbers, in code like §2.3's twelve. */
export const SEMESTER_GRADUATE_CREDITS_MAX = 15;
export const SUMMER_CREDITS_MAX = 10;

/** A Notre Dame semester of the program whose countable registrations exceed
 * §3.8's maximum: graduate courses (60000-90000) in a fall or spring, every
 * course in a summer session. */
export interface OverMaxTerm {
  term: Term;
  credits: number;
  max: number;
  /** The student ticked "a credit overload was approved" for this term: no cap. */
  overloadApproved: boolean;
  /** The courses the cap applies to, in the order entered. */
  courses: ClassifiedCourse[];
}

/** The semesters over §3.8's maximum. Pure — the audit turns each one the
 * student has not marked as an approved overload into a cap (registrationCaps);
 * the milestones card reads it to offer the overload tick. Only courses that
 * could count are summed (a W, a failed grade, an ineligible row or a same-term
 * duplicate takes nothing from the cap), and only from the entry term on — an
 * undergraduate semester before the program is not a graduate registration.
 * The early-start summer just before a fall entry is one: its courses are the
 * program's (P3-chg-other-1; DGS 2026-10-05), and its student is "considered
 * fulltime … in the summer with any registration" (Academic Code §3.6). */
export function overMaxTerms(classified: readonly ClassifiedCourse[], student: Student, entry: Term): OverMaxTerm[] {
  const approved = new Set((student.creditOverloadTerms ?? []).map((t) => termIndex(t)));
  const byTerm = new Map<number, { term: Term; credits: number; courses: ClassifiedCourse[] }>();
  for (const cc of classified) {
    const c = cc.entry;
    if (c.origin !== 'nd' || (termIndex(c.term) < termIndex(entry) && !isEarlyStartCourse(c, student))) continue;
    if (cc.pool === 'none' || cc.superseded || cc.withdrawn || cc.audited || cc.unrecognizedGrade || !passesCreditFloor(c.grade)) continue;
    if (c.term.season !== 'summer' && !(levelOf(c, cc.rule) >= 6)) continue;
    const key = termIndex(c.term);
    const rec = byTerm.get(key) ?? { term: c.term, credits: 0, courses: [] };
    rec.credits += c.credits;
    rec.courses.push(cc);
    byTerm.set(key, rec);
  }
  const out: OverMaxTerm[] = [];
  for (const [key, rec] of [...byTerm.entries()].sort((a, b) => a[0] - b[0])) {
    const max = rec.term.season === 'summer' ? SUMMER_CREDITS_MAX : SEMESTER_GRADUATE_CREDITS_MAX;
    if (rec.credits > max) out.push({ term: rec.term, credits: rec.credits, max, overloadApproved: approved.has(key), courses: rec.courses });
  }
  return out;
}

/** The caps for those semesters, attached to their courses (the audit's own
 * classified list). The allocator then counts at most `max` credits from the
 * semester — the courses entered first fill it — and each line beyond it reads
 * "over the 15-credit semester maximum for Fall 2026 (Academic Code §3.8)". */
export function registrationCaps(over: readonly OverMaxTerm[]): CapSpec[] {
  const caps: CapSpec[] = [];
  for (const o of over) {
    if (o.overloadApproved) continue;
    const id: CapId = `term:${termIndex(o.term)}`;
    caps.push({ id, limit: o.max, label: `${o.max}-credit ${o.term.season === 'summer' ? 'summer-session' : 'semester'} maximum for ${termLabel(o.term)}`, section: 'Academic Code §3.8' });
    for (const cc of o.courses) if (!cc.caps.includes(id)) cc.caps = [...cc.caps, id];
  }
  return caps;
}

/** Academic Code §4.4: an Incomplete has "30 calendar days from when grades
 * were due … The instructor of record then has 14 calendar days to report the
 * grade" — after that it "will be changed permanently to a grade of F". The
 * app does not know when grades were due, so the nominal end of the term
 * stands in for it and the date is marked approximate like every other. */
export const INCOMPLETE_GRACE_DAYS = 30 + 14;
export function incompleteDeadline(term: Term): string | undefined {
  return addDaysIso(endOfTerm(term).date, INCOMPLETE_GRACE_DAYS);
}

export interface CapSpec {
  id: CapId;
  /** undefined = the Parameters tab is missing the cap → treated as 0 here and
   * surfaced as "cannot evaluate" on the cap's requirement row. */
  limit: number | undefined;
  /** e.g. "6-credit 40000-level cap" */
  label: string;
  section: string;
}

export type Pool = 'regular' | 'project' | 'seminar' | 'total_only' | 'none';

export interface ClassifiedCourse {
  entry: CourseEntry;
  /** What a §5.2 hold the sheet cannot settle waits for (an S grade, taken
   * after admission, no earlier program, …), for the line of a course still a
   * candidate — it named no hold (credit-transfer review 2026-10-28, #72). */
  transferHold?: string;
  /** A Notre Dame retake of this transferred attempt is in progress — the
   * term of the latest: a passing retake replaces the attempt, so its
   * credit transfer request waits for the retake's grade (DGS 2026-11-03,
   * question 14's reading (3): option (b)). The attempt still counts. */
  retakeHold?: Term;
  rule?: RuleCourse;
  pool: Pool;
  ineligibleReason?: string; // when pool === 'none'
  caps: CapId[];
  tier: Tier;
  /** Needs advisor/DGS sign-off (dgs_approval row, unknown course, non-CSE, transfer). */
  approvalPending?: string;
  unknown?: boolean;
  /** A `yes` in the sheet for a transfer course (DGS 2026-09-27): counted
   * outright, with this note on its line — the Grad Admin still records it. */
  approvedNote?: string;
  superseded?: boolean;
  /** A Ph.D. retake in progress beside an earlier attempt this degree counts
   * but §4.2's nine at Notre Dame cannot (DGS 2026-11-01, question 14: option
   * (b)). Still superseded for every other requirement — its credits count
   * once — while the Notre Dame-only pass counts `live`, the retake's own
   * classification, in place of `replaces`, the attempt counted meanwhile. */
  nineMeanwhile?: { live: ClassifiedCourse; replaces: CourseEntry };
  /** Who said the credits were quarter hours: the DGS's ExternalCourses row,
   * or the transcript's own term headers (2026-09-11). */
  creditSystemSource?: 'sheet' | 'transcript' | 'student';
  /** Transfer rows only (F5, 2026-09-12): the DGS has reviewed this course —
   * an ExternalCourses verdict, or a Courses-tab row for a Notre Dame course —
   * so the §5.2 checkbox can settle it. */
  reviewed?: boolean;
  /** Notre Dame coursework that is not §5.2 transfer credit even though it
   * earns nothing (a regular bachelor's 60000-level course; a pre-entry
   * course with no prior program on record — 2026-09-12): the transfer row
   * neither lists nor counts it. */
  notTransferCredit?: true;
  /** Coursework from the student's own Notre Dame MSCSE, on a Ph.D. record
   * (Graduate School through the DGS, 2026-09-22): a move from a master's to
   * a Ph.D. in the same discipline counts ALL the credits — beyond §5.2's
   * twenty-four and without transfer approval — so the course is counted by
   * the Courses tab's verdict alone, and its line says why. */
  ndMastersCredit?: true;
  /** Which non-semester system the credits were converted from (F6,
   * 2026-09-12) — or `factor`: the DGS's credit_factor for the university
   * (DGS 2026-12-05). */
  convertedFrom?: 'quarter' | 'trimester' | 'factor';
  /** The course's credits in Notre Dame credits, where a conversion applies
   * and they differ from the printed figure — the DGS's nd_credits for the
   * course, or the printed credits × the DGS's credit_factor for the
   * university or the Graduate School's quarter or trimester factor — on every
   * row from another university, an undergraduate course's included, whose
   * credits count nothing: the coursework table and the review request show
   * the figure beside the printed one (DGS 2026-12-05: "Need to show the
   * equivalent ND's credits next to the original credits"). Display only;
   * counting reads `effectiveCredits`. `ndEquivalentHow` says how it came. */
  ndEquivalent?: number;
  ndEquivalentHow?: string;
  /** The letter the university's grade_scale gives the transcript's printed
   * mark (DGS 2026-12-05) — the course line says the letter came from the
   * DGS's table, or that the letter entered differs from it. */
  scaleGrade?: Grade;
  /** The factor used for that conversion — the Graduate School's (DGS Handbook
   * §3.14), in code since 2026-10-04 (data/external.ts). */
  conversionFactor?: number;
  /** MSCSE only: how a Notre Dame course taken as an undergraduate is applied
   * — to both degrees (inside §3.5's shared credits) or to the MSCSE alone.
   * Chosen by the app, never by the student (DGS 2026-09-11). */
  bsShare?: 'both' | 'mscse';
  /** The grade is not one the app knows (an 'X' from a hand-edited file): the
   * row is not a registration the residency count may use (2026-09-11). A W
   * or an I IS a registration since 2026-10-03 and is not flagged here. */
  unrecognizedGrade?: boolean;
  /** Audited (grade V): earns nothing and is not a registration toward the
   * semester's full-time status (residency.ts) — 2026-10-04. */
  audited?: true;
  /** Withdrawn (W): a registration that earns nothing (Academic Code §4.2);
   * the full-time count still sees it (§3.3), and a semester of nothing but
   * withdrawals is sent to the DGS rather than counted (policy review 2026-10-03). */
  withdrawn?: true;
  /** An Incomplete still inside its 30 + 14 days (Academic Code §4.4): the
   * date it lapses, for the course line. */
  incompleteDue?: string;
  /** An Incomplete of a student in the Spring 2020 cohort (policy review
   * round 3, P3-cse-5-6-4; DGS 2026-10-07: option (b)): the deadline stays
   * 30 + 14 days, and the line notes that Academic Code Appendix A.1 may give
   * 60 days, for the DGS to confirm. */
  incompleteCohortNote?: true;
  /** An Incomplete past that date: an F unless the Graduate School extended
   * it — counted provisionally and sent to the DGS. */
  incompleteLapsed?: true;
  /** An Incomplete in the semester the student plans to graduate (policy
   * review round 3, P3-dh-3.1-3.13-3; DGS 2026-10-06): the Graduate School
   * confers the degree only with no I grades in that semester (DGS Handbook
   * §3.23.1), so the course line says so. */
  incompleteInGraduationTerm?: true;
  /** Shared with the student's other degree, and the Graduate School has yet
   * to approve the dual-degree plan of study — that is ALL it waits for
   * (policy review round 3, P3-dh-front-1-2-2; DGS 2026-10-06): no DGS
   * decision is open, so it stays out of the review request and the DGS's
   * to-dos (DGS Handbook §2.9: "The plan must then be approved by the
   * Graduate School"). */
  dualPlanOnly?: true;
  /** A transfer graded S (pass): a pass/fail mark cannot show the B §5.2
   * criterion 4 requires, so the course waits for the DGS (DGS 2026-10-03). */
  passFailGrade?: true;
  /** A course from another university taken after admission — at or after
   * the entry term, or, for a Notre Dame MSCSE holder, after the semester of
   * the Ph.D. admission letter (admissionTiming; DGS 2026-10-30): the Graduate
   * School requires the department's and its own approval BEFORE such a
   * course is taken (DGS Handbook §3.14) — the DGS confirms. */
  afterAdmission?: true;
  /** A Notre Dame MSCSE holder's course from another university taken in the
   * semester of the Ph.D. admission letter (DGS 2026-10-30): before or after
   * the decision is the DGS's to settle, and with it the advance approval. */
  admissionSemester?: true;
  /** Not counted yet: a Notre Dame MSCSE holder's course from another
   * university taken before the Ph.D. began, on a record with no semester of
   * the Ph.D. admission letter — the student is asked (DGS 2026-10-30). */
  phdAdmissionUnknown?: true;
  /** A course whose ExternalCourses verdict is `yes` that a record-level §5.2
   * hold sends to the DGS — graded S, no earlier graduate program, taken after
   * admission or in the admission-letter semester, an undated MSCSE window —
   * so its tick records the DGS's ruling (`dgsHoldApproved`) and releases the
   * hold, as on a case-by-case row (red-team RT-055, 2026-12-10). Set from the
   * facts, ticked or not, so the box stays once ticked. */
  yesRowHeld?: true;
  /** A course from another university taken while enrolled at Notre Dame — at
   * or after the entry term, or during the student's own Notre Dame MSCSE
   * (takenWhileEnrolled): no earlier program, whatever its hold (P4-transfer-3;
   * credit-transfer review 2026-10-28, #23). */
  duringNdEnrollment?: true;
  /** A course from another university on the record of a student with NO
   * earlier graduate program: the Academic Code states a transfer allowance
   * only for an unfinished (6) or a completed (9/24) program (§4.6), none for
   * graduate courses taken outside any program — so the DGS decides (DGS
   * 2026-10-03: "route such courses to DGS review"). */
  noPriorProgram?: true;
  /** Transfer credit already on the Notre Dame record, on a record where no
   * document states a transfer limit — no earlier graduate program, or an
   * unfinished Ph.D. (policy review round 4, P4-transfer-2; DGS 2026-10-11:
   * option (a)): the Graduate School approved and recorded it, so it counts in
   * full, outside this page's working limit, which meters only the courses the
   * DGS still decides. It carries no 'transfer' cap but is still transfer
   * credit: it is totalled with it and listed on the §5.2 row. */
  transferOutsideCap?: true;
  /** A course held for the DGS by a record-level fact — before a readmission,
   * before an interruption of five years or more, from a Notre Dame MSCSE five
   * years or more before the Ph.D., non-degree coursework, or Notre Dame
   * coursework from before admission when the earlier program was elsewhere —
   * whose DGS ruling the student recorded with the course's tick (policy
   * review round 4, P4-ac-2; DGS 2026-10-11: option (a), as every other DGS
   * answer is recorded). The hold is released, and the tick box stays. */
  dgsHoldTicked?: true;
  /** A posted course whose title reads as research, independent study or a
   * seminar (P4-transfer-8; DGS 2026-10-11: option (a)): counted toward the
   * total only, as the DGS ruled for a prior master's thesis (2026-09-22). */
  postedNonRegular?: true;
  /** §5.2's five-year window for a student who finished the Notre Dame MSCSE
   * before the Ph.D. counts back from the MSCSE admission (policy review round
   * 3, P3-prior-programs-4; DGS 2026-10-07: option (b)), and this record does
   * not show when the MSCSE began (no MSCSE course on it) — a course outside
   * the Ph.D.'s window may be inside it, so the DGS decides. */
  windowStartUnknown?: true;
  /** A graduate course of a combined bachelor's and master's program at another
   * university that gave both degrees together, dated in or before the award of
   * the bachelor's (DGS 2026-12-27; combinedDegreesTogether): whether the
   * student took it "as a graduate student" (§5.2) is the DGS's to decide. */
  degreesTogether?: true;
  /** One of the courses drawing on §5.2's allowance when they come from two
   * earlier graduate programs (policy review round 3, P3-prior-programs-3;
   * DGS 2026-10-07: option (3)): the documents do not say how two programs'
   * allowances combine, so every such course waits for the DGS. */
  twoPrograms?: true;
  /** An Incomplete from another university (P3-ac-4-1; DGS 2026-10-05): held
   * for the DGS until it is graded — never on Notre Dame's §4.4 clock. */
  outsideIncomplete?: true;
  /** A course from another university the sheet cannot place inside or
   * outside CSE (no tick in its `is_cse override` box, and a
   * `cse_subject_codes` list that cannot tell): §4.2's
   * nine-credit non-CSE allowance depends on the answer, so the course waits
   * for the DGS rather than counting as CSE by default (DGS 2026-10-03: a
   * non-CSE transfer "needs to follow the sheet's rule"). */
  cseUnknown?: true;
  /** Transfer credit the Notre Dame record shows as accepted (P3-import-1;
   * DGS 2026-10-05, Option 1): the posting this course carries — its own, or
   * that of the transcript-block row it was paired with. */
  ndPosting?: NdPosting;
  /** Covered by a transferred-credit total on the Notre Dame record — credits
   * from this course's school with no course named (nd-lump.ts, DGS
   * 2026-12-26): recorded, nothing to send, as `ndPosting` is; nothing else
   * about the course changes. Set by classify() when audit() passes the
   * coverage it read from its first allocation. */
  ndLump?: NdLumpCover;
  /** …and why such credit still waits for the DGS (its level is not shown, or
   * it was recorded before this program began). The DGS's answer for this
   * student is the tick on the course. */
  ndPostingHeld?: string;
  /** A course from another university whose credit system is unknown — no
   * ExternalCourses row, a row with a blank `credit_system`, or a value the
   * sheet parser rejected — and no `nd_credits`: its credits are shown as the
   * transcript prints them, and the line says so (DGS 2026-10-03,
   * P1-units-4plus1-c7: "whenever credit_system is blank or not recognized,
   * not only when the row is missing"). */
  creditsAsPrinted?: true;
  /** The student's own tick on the course is what settled a case-by-case
   * approval (DGS 2026-09-27) — the line and the rows a tick flips to Met keep
   * saying so (policy review 2026-10-03, P1-levels-grades-credits-30: the
   * approval is self-attested; the DGS office holds the record). */
  tickApproved?: true;
  /** A Notre Dame graduate course from before admission, taken in non-degree
   * status (Academic Code §2.3): counted provisionally inside the 12-credit
   * allowance, sent to the DGS. */
  nonDegree?: true;
  /** A 4+1's extra (unshared) graduate course the transcript does not show
   * moved from UG to GR registration — the Graduate School counts it only once
   * it was "officially transferred" before the bachelor's was conferred (4+1
   * guidance; policy review 2026-10-03). */
  ugToGrUnverified?: true;
  /** Notre Dame coursework taken as an undergraduate, listed in the course
   * rules, that waits (or waited) on an approval the DGS gives for THIS
   * student — the UG→GR move, the Code's §4.6 advance approval, the BS + Ph.D.
   * double count, §3.5's non-CSE course, an admission term the transcript
   * contradicts: the course carries the "The DGS approved this course for me"
   * tick (DGS 2026-10-08), and the tick settles them. */
  dgsApprovalAsked?: true;
  /** …and the tick settled such an approval (said on the line). */
  dgsTicked?: true;
  /** A 4+1's unshared graduate course the transcript registers GR (moved from
   * UG to GR, which happens before the bachelor's is awarded) on a record whose
   * answered Integrated-program admission is AFTER the bachelor's — the two
   * facts conflict, so it counts provisionally, the DGS confirms, and the
   * student is asked to recheck the term (policy review round 3,
   * P3-fourplusone-2; DGS 2026-10-07: option (2)). */
  admissionTermConflict?: true;
  /** A Notre Dame graduate course from before admission on a record whose
   * earlier graduate program was at ANOTHER university (policy review round
   * 3, P3-dh-3.14-3.20-3; DGS 2026-10-06: option (c)) — not credit from an
   * earlier Notre Dame program, and possibly non-degree coursework (Academic
   * Code §2.3's twelve): it waits for the DGS, with no §5.2 projection. Also
   * one dated after the student's Notre Dame MSCSE was awarded and before
   * the Ph.D. (afterNdMastersAward; DGS 2026-10-31, question 7). */
  ndBeforeAdmission?: true;
  /** The MSCSE's award term, on an ndBeforeAdmission course dated after it:
   * not the MSCSE's coursework, which ended with the award (DGS 2026-10-31,
   * question 7 of the credit-transfer review). Its line and the review
   * request say so. */
  afterNdMastersAward?: Term;
  /** Coursework dated before an interruption of five years or more (Academic
   * Code §5.5: "Credit for any course or examination will be forfeited"),
   * sent to the DGS rather than counted or refused (policy review 2026-10-03). */
  interrupted?: true;
  /** …the same, because the student's own Notre Dame MSCSE ended five years
   * or more before the Ph.D. began (DGS 2026-10-06, with policy review round
   * 3, P3-cse-5-6-3): `interrupted` is set too, so every reader of a forfeited
   * course treats it alike; this flag only words it. */
  mscseSeparated?: true;
  /** Transfer-only: the DGS's ExternalCourses ruling for this course, when one
   * exists (attached even when the course earns no credit, so §4.4.1 core
   * knowledge can still see a DGS-confirmed course). */
  external?: ExternalRule;
  /** Transfer-only: the §5.2 ruling that applies to THIS student — the sheet
   * decides transferability separately for a Ph.D. and an MSCSE student
   * (2026-09-09). Resolved here, once, so nothing downstream has to know the
   * student's program or which column to read. */
  transferable?: Transferable;
  /** Transfer-only: an earlier Notre Dame program's course whose transfer is
   * settled — its ExternalCourses row says yes, or its tick — while its
   * Courses-tab row still asks something of it (an approval, or a verdict the
   * DGS has not entered): what it asks. The §5.2 card lists it as waiting,
   * never as approved (red-team RT-270, 2026-12-10). */
  coursesTabApproval?: string;
  /** Transfer-only: the DGS's ND-equivalent credit value (ExternalCourses
   * nd_credits, or converted from the university's quarter system — §5.2
   * "pro-rata"); counting uses this instead of the credits
   * printed on the transcript. */
  effectiveCredits?: number;
  /** True when effectiveCredits came from converting the university's quarter
   * hours rather than from a fixed nd_credits (2026-09-08) — the line says
   * which, so a student can tell a conversion from the DGS's own figure. */
  creditsConverted?: true;
}

/** The colour of a course's line (DGS request 2026-09-06 — "pending review
 * amber, counts after review green, does not count red"): `counts` = credit
 * (or a §4.4.1 core area) is earned now; `in_progress` = taken now, credit
 * once it is passed; `pending` = counted only provisionally until an
 * advisor/DGS approval; `excluded` = earns nothing (over a cap, failed,
 * ineligible, not relevant).
 *
 * `in_progress` and `pending` were one amber mark until 2026-09-13, when the
 * DGS asked for the three states to be told apart: a course being TAKEN and a
 * course waiting on someone's signature are different things to a student
 * reading their own report, and only one of them is theirs to act on. */
export type CourseMark = 'counts' | 'in_progress' | 'pending' | 'excluded';

export interface CourseAllocation {
  course: ClassifiedCourse;
  countedRegular: number;
  countedOther: number; // project / seminar / total_only credits
  excluded: number;
  excludedReason?: string;
  /** Credits the non-CSE allowance refused that still count toward the
   * total-credit requirement (F1, 2026-09-12) — part of `countedOther`. */
  overCapToTotal?: number;
  /** The caps that ran out on this course, when any credit was refused —
   * so a course table can name the cap that cut it, not the §5.2 cap by
   * default (round 5 verification, transfer-1, 2026-10-14). */
  boundCaps?: CapId[];
  /** The regular-course credits this course counts toward §4.2's nine at
   * Notre Dame and the MSCSE along the way — from the pass over the Notre
   * Dame courses alone, so transfer credit never takes them (allocate,
   * credit-transfer review 2026-10-28); 0 for a course not taken here. */
  ndRegularCredits?: number;
  /** A §5.2 candidate the DGS has still to decide for this student: which
   * candidates fill a cap is the DGS's choice, so none is "over the cap"
   * (DGS 2026-09-06). */
  candidate?: true;
  explanation: string; // the per-course line shown to the student
  mark: CourseMark;
  /** The credits a cap refused of a course it admitted in part — a ✕ line of
   * their own (DGS 2026-12-22); `explanation` holds only what counts. */
  also?: MarkedLine[];
  /** What the course does for the Ph.D. qualifier (§4.4.1), when that is a
   * separate fact from the credit (DGS 2026-09-27): its own line, its own
   * mark. Absent on the MSCSE tab and on a line that is only about the
   * qualifier. */
  qualifier?: { mark: CourseMark; text: string };
}

export interface AllocationResult {
  perCourse: CourseAllocation[];
  /** Credits counted toward the regular-course requirement, per certainty tier. */
  regular: TierSums;
  project: TierSums;
  seminar: TierSums;
  totalOnly: TierSums;
  /** Passed/IP/provisional credits toward the 30/60 "courses and research" total. */
  total: TierSums;
  /** Regular-pool credits taken at Notre Dame (§4.2's nine-at-ND check). */
  ndRegular: TierSums;
  /** Research-ish credits taken at Notre Dame — courses the rules sheet types
   * 'research' or 'project' (thesis/project direction, research &
   * dissertation). The §4.5 along-the-way MSCSE needs 6 of these (DGS
   * decision 2026-09-04); independent study does not count. */
  ndResearch: TierSums;
  /** Counted transfer credits (all provisional unless attested). */
  transfer: TierSums;
  capUsage: Map<CapId, { used: number; limit: number | undefined; excluded: string[] }>;
}

/** A Notre Dame course id's department, as the Courses tab writes it. */
export const deptOf = (id: string): string => canonicalCourseId(id).split(' ')[0] ?? '';
/** The lead of an unknown course's pending note when its number cannot be
 * read (red-team RT-047/RT-062, 2026-12-10). */
const UNREAD_NUMBER = 'the course number could not be read — check it (a Notre Dame course number has five digits); if it is right, it is ';

/** The course's level digit: the sheet row's `level` when there is one, else
 * the first digit of the five-digit number; NaN when the id has no such number. */
export const levelOf = (course: CourseEntry, rule?: RuleCourse): number => (rule?.level !== undefined ? rule.level : levelOfId(course.courseId));
/** The level digit a course id's number gives. A five-digit number only, read
 * on the canonical id with both sides anchored (red-team RT-062, 2026-12-10):
 * "CSE 630712" was read from its last five digits, as 30000-level. The
 * canonical id puts the space back in "CSE30124", so its level still reads; a
 * number of any other length has no level (NaN) — an unknown course, not a
 * refused one. */
export const levelOfId = (courseId: string): number => {
  const m = /\b(\d)\d{4}\b/.exec(canonicalCourseId(courseId));
  return m ? Number(m[1]) : NaN;
};

/** The level floor a Notre Dame course from outside CSE that the Courses tab
 * does not list is refused on, as its course line says it — undefined for a
 * CSE course, a number at the 60000 level or above, and one whose level cannot
 * be read (RT-047). The classifier and the add-a-course form's note both use
 * it, so the note promises a review only where the request can carry one
 * (red-team RT-302, 2026-12-10). Free-text non-CSE course (decision Q6). Level
 * floors per decisions Q5/Q19: 40000-level counts nothing; below 60000-level
 * counts nothing. */
export function unlistedNonCseFloor(courseId: string, program: Program): string | undefined {
  if (deptOf(courseId) === 'CSE') return undefined;
  const level = levelOfId(courseId);
  const section = program === 'mscse' ? '§3.2' : '§4.2';
  if (level === 4) return `not counted — non-CSE 40000-level courses do not count (${section})`;
  // Below 60000 only when a number was read (red-team RT-047, 2026-12-10): a
  // number that cannot be read (NaN) is an unknown course, which the review
  // request takes to the DGS (F8, 2026-09-12) — it was refused as "below the
  // 60000 level".
  if (level < 6) return `not counted — below the 60000 level (${section}; DGS decision 2026-08-31)`;
  return undefined;
}

/** Could this Notre Dame course, taken as an undergraduate, count toward the
 * degree being audited? The transcript preview has to decide whether a row is
 * worth showing before the engine ever sees it, and the answer must be the
 * engine's own — the level floor below, plus the sheet's "does not count"
 * (2026-09-11). It says "could", not "does": the answer to the "already
 * counted toward…" question and the caps decide the rest. */
export function priorNdUndergraduateCanCount(course: CourseEntry, rule: RuleCourse | undefined, program: Program): boolean {
  if (!undergradLevelEligible(levelOf(course, rule), course.courseId, rule)) return false;
  if (rule === undefined) return true; // not in the sheet: counted provisionally, and the DGS is asked
  return (program === 'mscse' ? rule.countsTowardMscse : rule.countsTowardPhd) !== 'no';
}

/** Which degrees a course has already counted toward is asked of a Ph.D.
 * student (Graduate School via the DGS, 2026-09-10 evening; 2026-09-22) about
 * Notre Dame coursework taken as an undergraduate that COULD count here — the
 * course table's select and the Next-steps item read this one test (UI review,
 * 2026-10-08). The MSCSE is never asked (DGS 2026-09-11), nor is a row that
 * counted toward no degree — withdrawn, audited or failed — which no answer
 * could make count (red-team RT-067, 2026-12-10). Moved here from the page so
 * a test can pin it. */
export function asksWhichDegrees(c: CourseEntry, student: Student, rules: Rules): boolean {
  if (countedTowardNoDegree(c.grade)) return false;
  const awardTerm = student.bachelorsAwarded;
  const asUndergraduate = isNotreDameInstitution(c.institution) && (c.degreeLevel === 'bachelors' || (awardTerm !== undefined && termIndex(c.term) <= termIndex(awardTerm)));
  return asUndergraduate && student.program === 'phd' && priorNdUndergraduateCanCount(c, resolveRuleRow(rules, c.courseId, c.term), student.program);
}

/** A Notre Dame course filed as taken as an undergraduate (in or before the
 * bachelor's term) that can count — the branch of classifyTransfer that never
 * reads the Academic Code §2.3 non-degree answer, so the page does not ask
 * that question about it (UI review, 2026-10-08). One test for both. */
export function ndUndergraduateCounting(course: CourseEntry, rule: RuleCourse | undefined, bachelorsAwarded: Term | undefined): boolean {
  const asUndergraduate = course.degreeLevel === 'bachelors' || (bachelorsAwarded !== undefined && compareTerm(course.term, bachelorsAwarded) <= 0);
  return asUndergraduate && isNotreDameInstitution(course.institution) && undergradLevelEligible(levelOf(course, rule), course.courseId, rule);
}

/** The level floor for Notre Dame coursework taken as an undergraduate: 60000
 * and above; CSE at the 40000 level; CSE at the 50000 level only when the
 * sheet lists the course. */
function undergradLevelEligible(level: number, courseId: string, rule: RuleCourse | undefined): boolean {
  return level >= 6 || (deptOf(courseId) === 'CSE' && (level === 4 || (level === 5 && rule !== undefined)));
}

/** What a sheet row's verdict still asks of this student: undefined when the
 * course counts outright (or the matching checkbox is ticked), else the
 * approval-pending reason the course line carries. `level` is whatever the
 * caller reads as the course's level — the row's own, or the number's digit. */
function approvalStatus(counts: Counts | undefined, approved: boolean): string | undefined {
  // `approved` is the course's own tick (DGS 2026-09-27): it settles a
  // case-by-case verdict and nothing else — a `yes` needs none, a blank cell
  // is the DGS's to fill first.
  const approvalAttested = approved;
  return counts === undefined
    ? 'the course rules do not say whether it counts — needs DGS review'
    : needsCourseApproval(counts)
      ? approvalAttested
        ? undefined
        : `needs advisor + ${approverToken(counts)} approval per the course rules`
      : undefined;
}

/** §3.2 (September 2026 edition): "Up to six (6) credits at the 40000 level may
 * count … subject to approval by the advisor and the ADGS." From 2026-10-02 to
 * 2026-10-03 this made every MSCSE credit below the 60000 level wait for the
 * course's tick, a `yes` row included. DGS 2026-10-03 (P1-levels-grades-
 * credits-8): the two programs are the same — a `yes` in the course rules IS
 * the ADGS's pre-approval, `adgs_approval` means the course may count after the
 * ADGS approves it for this student (the per-course tick), and the advisor's
 * approval is the plan-of-study box; the six-credit allowance still limits a
 * pre-approved course. So nothing is left for this function to add. */

/** How an EARLIER NOTRE DAME course may count once it transfers in under §5.2
 * (2026-09-09), read from its own Courses-tab row — the same reading classify()
 * makes for a course taken in the program. Until this existed every transfer
 * landed in the regular pool, so a prior Notre Dame research or thesis course
 * counted toward §4.2's twenty-four REGULAR credits, which §4.2 excludes in as
 * many words ("Research seminar, research credits, and other similar courses
 * do not count as regular courses"), and a prior 40000-level course never
 * touched §4.2's six-credit 4xxxx cap.
 *
 * Only Notre Dame's own courses are read this way: the Courses tab describes
 * Notre Dame's catalogue, and a course from another university that happens to
 * share a Notre Dame number is not the same course. */
function priorNdShape(
  courseId: string,
  rule: RuleCourse,
  program: Program,
  approved: boolean,
): { pool: Pool; caps: CapId[]; approvalPending?: string } | { ineligibleReason: string } {
  const counts = program === 'mscse' ? rule.countsTowardMscse : rule.countsTowardPhd;
  const programName = program === 'mscse' ? 'MSCSE' : 'Ph.D.';
  if (counts === 'no') {
    // A verdict names the policy, "the course rules"; "rules sheet" is kept only where
    // the spreadsheet itself is the object, e.g. a missing parameter (trim review
    // 2026-09-18, P-54 — the same rename at the seven sibling verdicts below).
    return { ineligibleReason: `not counted — the course rules say this course does not count toward the ${programName}` };
  }
  const isCse = deptOf(courseId) === 'CSE';
  // The sheet row's verdict is read the same way for a course taken before
  // the program as for one taken in it (DGS 2026-09-11): `dgs_approval` is a
  // decision about the COURSE, not about this student, so the course counts
  // provisionally and stays in the review request until the approval exists.
  // Nearly every 40000-level row says `dgs_approval` for the MSCSE, which is
  // what makes an earlier Notre Dame undergraduate 40000-level course
  // something that MAY count — listed, never counted silently.
  // Below the 40000 level nothing earns graduate credit, whatever the sheet's
  // verdict cell says (Academic Code §4.1; policy review 2026-10-03 — the
  // guard used to exist for UNLISTED courses only).
  if (rule.level !== undefined && rule.level < 4) {
    return { ineligibleReason: 'not counted — below the 40000 level; no course under 40000 earns graduate credit (Academic Code §4.1)' };
  }
  // §3.6.1 for the MSCSE, whatever the cell says (DGS 2026-10-03) — as in classify().
  if (program === 'mscse' && rule.level === 5 && isCse) {
    return { ineligibleReason: 'not counted — a 50000-level CSE course is preparatory and does not count toward the MSCSE, whatever the course rules say (§3.6.1)' };
  }
  const belowSixty = rule.level === 4 || rule.level === 5;
  // Every course below 60000 draws the six-credit allowance, whatever its type
  // (Academic Code §4.1: "40000 – 59999 may be taken to satisfy up to six hours
  // of graduate credit requirements"; DGS 2026-10-03) — a research or
  // independent-study row at that level used to escape the cap.
  const approvalPending = approvalStatus(counts, approved);
  const shape =(pool: Pool, caps: CapId[]) => ({ pool, caps, ...(approvalPending !== undefined ? { approvalPending } : {}) });
  // The id decides for §3.2's two project courses, here as in the program (2026-09-11).
  if (program === 'mscse' && isMsProjectCourse(courseId)) return shape('project', []);
  if (belowSixty && !isCse) {
    // Cited to the degree's own section, not the decision date (policy review
    // 2026-10-03, P1-page-text-engine-20): §3.2/§4.2 admit non-CSE credit only
    // "at the 60000 level or higher".
    return { ineligibleReason: `not counted — non-CSE ${rule.level}0000-level courses do not count (${program === 'mscse' ? '§3.2' : '§4.2'})` };
  }
  // §3.2 (September 2026) caps non-CSE credit at nine toward the 30 as well as
  // the 24, so for the MSCSE every non-CSE course draws it, seminars and
  // research included (DGS 2026-10-03); §4.2 scopes the Ph.D.'s nine to the
  // course requirement, so only its regular courses do.
  const nonCse: CapId[] = !isCse && (program === 'mscse' || rule.courseType === 'regular') ? ['noncse'] : [];
  const levelCaps: CapId[] = [...(belowSixty ? (['fourk'] as CapId[]) : []), ...nonCse];
  switch (rule.courseType) {
    case 'regular':
      return shape('regular', levelCaps);
    case 'project':
      // §3.2's six project credits are CSE 68901/68902 by number, and the
      // Ph.D. has no project requirement: any other project-typed course
      // counts toward the total only (credit-transfer review 2026-10-28, #37).
      return shape('total_only', levelCaps);
    case 'seminar':
      return shape('seminar', levelCaps);
    case 'research':
    case 'independent':
      return shape('total_only', levelCaps);
  }
}

/** The level floors for a Notre Dame course dated before the entry term that
 * the Courses tab does not list (red-team RT-048, 2026-12-10): priorNdShape
 * holds them for a listed row, and the branches that read it skipped them for
 * an unlisted one, which then waited for the DGS as possible credit. The
 * floors are classifyOne's for an unlisted course taken in the program:
 * nothing below 40000 (Academic Code §4.1; F8, 2026-09-12); non-CSE credit
 * from 60000 only (2026-08-31); a CSE 50000-level course only when listed
 * (§4.2; Q19) and never for the MSCSE (§3.6.1). A CSE 40000-level course
 * draws the six credits below 60000, as it does in the program. Anything else
 * — 60000 and above, or a number that cannot be read (RT-047) — returns
 * undefined and keeps the unlisted path: provisional, sent to the DGS. */
function unlistedPriorNdShape(courseId: string, level: number, program: Program): { pool: Pool; caps: CapId[]; approvalPending?: string } | { ineligibleReason: string } | undefined {
  const isCse = deptOf(courseId) === 'CSE';
  if (level < 4) return { ineligibleReason: 'not counted — below the 40000 level; no course under 40000 earns graduate credit (Academic Code §4.1)' };
  if (!isCse && (level === 4 || level === 5)) return { ineligibleReason: `not counted — non-CSE ${level}0000-level courses do not count (${program === 'mscse' ? '§3.2' : '§4.2'})` };
  if (isCse && level === 5) {
    return {
      ineligibleReason:
        program === 'mscse'
          ? 'not counted — a 50000-level CSE course is preparatory and does not count toward the MSCSE, whatever the course rules say (§3.6.1)'
          : 'not counted — a 50000-level course counts only if the DGS has listed it in the course rules (§4.2)',
    };
  }
  if (isCse && level === 4) return { pool: 'regular', caps: ['fourk'] };
  return undefined;
}

/** §3.2 names the M.S. project and thesis-direction courses by NUMBER — "six
 * (6) credit hours of Masters project (CSE 68902) or Masters thesis direction
 * (CSE 68901)" — so for the MSCSE the course id decides, not the Courses tab's
 * `course_type` cell (DGS 2026-09-11: "change the rule so that students can
 * take 6 credits of CSE 68902 or 6 credits of CSE 68901. Ignore the course
 * type."). The live sheet types CSE 68901 as `research`, which put every
 * thesis-option student's credits in the total-only pool and left §3.2's six
 * credits reading "0 of 6" while the row told them to register for it.
 *
 * Six credits of either course satisfies the row, and so does a mix of the
 * two. The Ph.D. is untouched: §3.2 is the master's section, and a Ph.D.
 * student's thesis-direction credits are research credits. */
const MS_PROJECT_COURSE_IDS = ['CSE 68901', 'CSE 68902'];
/** The project-course test, on the canonical id at every site (DGS 2026-09-20): the
 * entry form canonicalises ids, so this only matters for a hand-edited save file
 * with "cse 68902" — which used to be a project course on one path and not another. */
const isMsProjectCourse = (courseId: string): boolean => MS_PROJECT_COURSE_IDS.includes(canonicalCourseId(courseId));
/** One of the Ph.D.'s research seminars (phd_seminar_courses), compared as
 * every course id is — case and the space before the number aside (RT-006). */
const isSeminarCourse = (courseId: string, seminarCourseIds: readonly string[] | undefined): boolean =>
  (seminarCourseIds ?? []).some((id) => canonicalCourseId(id) === canonicalCourseId(courseId));

function tierFor(grade: Grade, provisional: boolean): Tier {
  if (provisional) return 'provisional'; // worst uncertainty dominates
  if (isInProgress(grade)) return 'in_progress';
  return 'definite';
}

/** Academic Code §5.5: "Credit for any course or examination will be forfeited
 * if the student interrupts his or her program of study for five years or
 * more." A Graduate School number, so it lives here, not in the sheet. */
export const ACADEMIC_CODE_FORFEIT_YEARS = 5;

/** Academic Code §5.5's forfeiture boundary: `term`, the first term back after
 * five years or more away — the readmission term on file, measured from the
 * last Notre Dame term before it, or an interruption the Notre Dame transcript
 * itself shows (`fromTranscript`, red-team RT-265) — and `after`, the last
 * Notre Dame term before the time away.
 *
 * How the five years are counted (policy review round 3, P3-ac-5a-2; DGS
 * 2026-10-05: "Apply the suggested handling"): the time actually away, from
 * the END of that last term to the START of the readmission term.
 * (Subtracting the year numbers read Fall 2018 → Spring 2023, about four
 * years, as five.) The Code does not say how the years are counted — this
 * default is recorded for the DGS (DECISIONS 2026-10-05): Fall to Fall or
 * Spring to Spring five years apart is just under five years away, so it is a
 * shorter gap (DGS Handbook §3.3). Coursework from before it is held for the
 * DGS (classify), and so are the examinations passed before it (P3-ac-5a-3,
 * context.ts `beforeForfeiture`). */
export interface ForfeitureBoundary {
  term: Term;
  /** Undefined when no Notre Dame course of the program dates the time away. */
  after?: Term;
  fromTranscript: boolean;
  /** No Notre Dame course of the program before the readmission, and the
   * entry term ends five years or more before it: how long the student was
   * away cannot be told, so what is dated before it waits for the DGS as after
   * a long interruption (red-team RT-266; CLAUDE.md: never guess). */
  lengthUnknown?: true;
}

/** The latest interruption of five years or more, once a readmission is on
 * file. The record holds one readmission term, and a student readmitted twice
 * — six years away, back, then a shorter time away — who entered the later
 * one had the earlier interruption hidden: the courses and examinations from
 * before it counted (red-team RT-265, 2026-12-10). On an imported Notre Dame
 * transcript an empty fall or spring is a fact (transcriptGapSemesters), so
 * two consecutive Notre Dame terms of the transcript five years or more apart
 * are such an interruption too, counted the same way (end to start); a
 * Notre Dame course entered by hand between them breaks it. A hand-entered
 * record infers nothing — a research-only semester may be left empty there
 * (DECISIONS 2026-10-04) — and neither does a record with no readmission on
 * file: the transcript-gap question asks first. */
export function forfeitureBoundary(student: Student): ForfeitureBoundary | undefined {
  const readmitted = student.readmittedTerm;
  if (readmitted === undefined) return undefined;
  const long = (from: Term, to: Term): boolean => startOfTerm(to).date >= addYearsIso(endOfTerm(from).date, ACADEMIC_CODE_FORFEIT_YEARS);
  const entry = normalizeEntryTerm(student.entryTerm).term;
  // The time away starts after the last Notre Dame term of the PROGRAM before
  // the readmission (DECISIONS 2026-10-05). With none on the record — a
  // hand-entered record listing only the semesters since the return, or only
  // courses from before the entry term — the entry term is the one Notre Dame
  // semester known: less than five years from its end to the readmission
  // proves the time away short; five years or more and its length cannot be
  // told (red-team RT-266, 2026-12-10: it read as short, and the examinations
  // from before it as met).
  const lastBefore = lastNotreDameTermBefore(student, readmitted);
  const known = lastBefore !== undefined && termIndex(lastBefore) >= termIndex(entry) ? lastBefore : undefined;
  let found: ForfeitureBoundary | undefined =
    known !== undefined
      ? long(known, readmitted)
        ? { term: readmitted, after: known, fromTranscript: false }
        : undefined
      : compareTerm(entry, readmitted) < 0 && long(entry, readmitted)
        ? { term: readmitted, fromTranscript: false, lengthUnknown: true }
        : undefined;
  if (student.courses.some((c) => c.fromNdTranscript === true)) {
    const atNd = student.courses.filter((c) => (c.origin === 'nd' || isNotreDameInstitution(c.institution)) && termIndex(c.term) >= termIndex(entry));
    const distinct = (cs: CourseEntry[]): Term[] => [...new Map(cs.map((c) => [termIndex(c.term), c.term])).values()].sort(compareTerm);
    const imported = distinct(atNd.filter((c) => c.fromNdTranscript === true));
    const anyNd = distinct(atNd);
    for (let i = 1; i < imported.length; i++) {
      const [a, b] = [imported[i - 1]!, imported[i]!];
      if (!long(a, b) || anyNd.some((t) => compareTerm(t, a) > 0 && compareTerm(t, b) < 0)) continue;
      if (found === undefined || compareTerm(b, found.term) > 0) found = { term: b, after: a, fromTranscript: true };
    }
  }
  return found;
}

/** How a course line names the interruption (red-team RT-265): the
 * readmission on file, or the transcript's own run of semesters. */
export function interruptionWhen(f: ForfeitureBoundary): string {
  return f.fromTranscript && f.after !== undefined ? `your Notre Dame transcript shows no registration after ${termLabel(f.after)} until ${termLabel(f.term)}` : `readmitted ${termLabel(f.term)}`;
}

/** A course line's hold: before an interruption of five years or more, or
 * before a readmission whose time away the record does not date (red-team
 * RT-266). A course taken elsewhere after the last Notre Dame semester before
 * the time away was taken DURING it, and is held all the same (DECISIONS
 * 2026-10-29, batch 6 (d): transfer credit from before a readmission after
 * five years or more is held) — said as it is (red-team RT-268, 2026-12-10). */
export function forfeitHold(f: ForfeitureBoundary, c?: Pick<CourseEntry, 'term'>): string {
  if (f.lengthUnknown) return `taken before your readmission in ${termLabel(f.term)}, after a time away your record does not date — Academic Code §5.5 forfeits the credit if you were away five years or more, unless the DGS and the Graduate School rule otherwise`;
  return `taken ${duringInterruption(f, c) ? 'during' : 'before'} an interruption of five years or more (${interruptionWhen(f)}) — Academic Code §5.5 forfeits the credit unless the DGS and the Graduate School rule otherwise`;
}

/** Was this course taken during the time away — after the last Notre Dame
 * semester before it? Only a course from elsewhere can be (red-team RT-268). */
export function duringInterruption(f: ForfeitureBoundary, c?: Pick<CourseEntry, 'term'>): boolean {
  return c !== undefined && !f.lengthUnknown && f.after !== undefined && compareTerm(c.term, f.after) > 0;
}

/** The last term of a Notre Dame course before `before` — where a readmitted
 * student's time away begins (forfeitureBoundary; the candidacy
 * deadline's gap, red-team RT-254). Undefined when no Notre Dame course
 * precedes it: the gap's start is then unknown. */
export function lastNotreDameTermBefore(student: Student, before: Term): Term | undefined {
  return student.courses
    .filter((c) => (c.origin === 'nd' || isNotreDameInstitution(c.institution)) && compareTerm(c.term, before) < 0)
    .map((c) => c.term)
    .sort(compareTerm)
    .pop();
}

/** §5.2 / DGS Handbook §3.14: "A request for credit transfer is considered
 * only after a student has completed one semester in a Notre Dame graduate
 * degree program" (policy review round 3, P3-dh-3.14-3.20-4; DGS 2026-10-06:
 * "Apply the handling. My answer to the question is (b)."). Done once the
 * entry term has ended — the end the advisor deadline already uses
 * (milestone-deadlines.ts), so a spring entrant's summer counts as done; the
 * two copies of this test used to keep the summer in the spring semester.
 * And (b): a finished earlier Notre Dame graduate program already meets it —
 * the student's own MSCSE (or a 4+1's), or a degree finished in another
 * Notre Dame department. `byEarlierProgram` says which. */
export function firstSemesterComplete(student: Student, entry: Term, todayIso: string | undefined): { done: boolean; byEarlierProgram: boolean } {
  const byEarlierProgram = student.ndMasters !== undefined || (student.background?.graduate === 'nd-other' && student.background.finished === true);
  const ended = todayIso !== undefined && todayIso > endOfTerm(entry).date;
  return { done: ended || byEarlierProgram, byEarlierProgram: byEarlierProgram && !ended };
}

/** The student's own Notre Dame MSCSE coursework on a Ph.D. record: Notre
 * Dame courses dated before the Ph.D. began, after the bachelor's degree — or
 * before it, when the student says the course counted toward the MSCSE (a
 * 4+1's). Bachelor's-only courses are not the graduate program's. */
export function isOwnMscseCoursework(student: Student, c: CourseEntry): boolean {
  if (student.program !== 'phd' || student.ndMasters === undefined) return false;
  if (!(c.origin === 'nd' || isNotreDameInstitution(c.institution)) || c.degreeLevel === 'bachelors') return false;
  // A course the transcript shows in non-degree status is non-degree
  // coursework "whenever it was taken" (DGS 2026-12-09), not the MSCSE's — and
  // a term in that status is no admission to the MSCSE, so it neither counts
  // in full nor dates the MSCSE's start, end or separation (red-team RT-045).
  if (c.ndNonDegreeStatus === true) return false;
  if (compareTerm(c.term, normalizeEntryTerm(student.entryTerm).term) >= 0) return false;
  // The MSCSE ends at its award (DGS 2026-10-31, question 7 of the
  // credit-transfer review: after the conferral "the student wasn't enrolled
  // in any ND program"). A Notre Dame course dated after the award term is not
  // the MSCSE's: it neither counts as its coursework (classifyTransfer holds
  // it for the DGS) nor restarts the five-year separation (mscseSeparation).
  // With no award term on file, the last course still dates the end.
  if (student.ndMasters.term !== undefined && compareTerm(c.term, student.ndMasters.term) > 0) return false;
  // The early-start summer just before the Ph.D. is the Ph.D.'s own
  // coursework (P3-chg-other-1, DGS 2026-10-05), not the MSCSE's — read as the
  // MSCSE's, it dated the MSCSE to that summer and erased a five-year
  // separation (credit-transfer review 2026-10-28, #9).
  if (c.origin === 'nd' && isEarlyStartCourse(c, student)) return false;
  // With no award term every such row is read as the MSCSE's, so its
  // separation and the courses taken elsewhere during it stay held; the row
  // itself asks for the award term (a final check of the fixes, 2026-10-29,
  // reverted a narrower reading that let both holds go).
  const awarded = student.bachelorsAwarded;
  return awarded === undefined || compareTerm(c.term, awarded) > 0 || c.countedToward === 'mscse' || c.countedToward === 'both';
}

/** Taken while enrolled at Notre Dame: at or after the entry term, or during
 * the student's own Notre Dame MSCSE (Academic Code §4.6 criterion 3: "or
 * while enrolled in a graduate degree program at Notre Dame"). Such a course
 * is no earlier program, posted or not (P4-transfer-3; credit-transfer review
 * 2026-10-28, #23). Until 2026-10-30 this was also the test for "after
 * admission" (#39); the DGS's answer to question 5 dates that from the Ph.D.
 * admission letter instead (admissionTiming). */
export function takenWhileEnrolled(student: Student, entry: Term, term: Term): boolean {
  if (compareTerm(term, entry) >= 0) return true;
  const start = ownMscseStart(student);
  if (start === undefined || compareTerm(start, entry) >= 0) return false;
  const end = ownMscseEnd(student);
  return compareTerm(term, start) >= 0 && (end === undefined || compareTerm(term, end) <= 0);
}

/** Where a course taken elsewhere stands to the admission DGS Handbook §3.14
 * means: "The University requires prior approval of the department and the
 * Graduate School for formal courses taken elsewhere and applied to the
 * degree program after the student’s admission to Notre Dame." For Ph.D.
 * credit that is the Ph.D. admission (DGS 2026-10-30, question 5 of the
 * credit-transfer review: "admission to the program the credit is going
 * into" — Academic Code §2.1 makes admission to the doctoral program a
 * separate decision from the master's), not the Notre Dame MSCSE's.
 *
 * Read from the semester of the Ph.D. admission letter only for a Notre Dame
 * MSCSE holder's course taken after the MSCSE began and before the Ph.D.
 * began (the DGS's scope, option 1): later than that semester it is after
 * admission; earlier, an ordinary transfer that needed no approval in advance
 * (Academic Code §4.6); in that semester the DGS decides; with no semester
 * given the student is asked. Every other course before the entry term is
 * before admission, as it always was; one at or after the entry term is after. */
export type AdmissionTiming = 'before' | 'after' | 'admission-semester' | 'unknown';
export function admissionTiming(student: Student, entry: Term, term: Term): AdmissionTiming {
  if (compareTerm(term, entry) >= 0) return 'after';
  if (!betweenMscseAndPhd(student, entry, term)) return 'before';
  const letter = student.phdAdmittedTerm;
  if (letter === undefined) return 'unknown';
  const order = compareTerm(term, letter);
  return order > 0 ? 'after' : order === 0 ? 'admission-semester' : 'before';
}

/** A Ph.D. record's course dated after the student's own Notre Dame MSCSE
 * began — or after it ended, when no MSCSE course dates its start — and before
 * the Ph.D. entry: the courses whose place against the Ph.D. admission the
 * semester of the admission letter decides (admissionTiming). */
export function betweenMscseAndPhd(student: Student, entry: Term, term: Term): boolean {
  if (student.program !== 'phd' || student.ndMasters === undefined || compareTerm(term, entry) >= 0) return false;
  const start = ownMscseStart(student);
  if (start !== undefined && compareTerm(start, entry) < 0 && compareTerm(term, start) >= 0) return true;
  const end = ownMscseEnd(student);
  return end !== undefined && compareTerm(end, entry) < 0 && compareTerm(term, end) > 0;
}

/** When the student's own Notre Dame MSCSE ended: its award term, or else its
 * last course on the record (a course after the award is not the MSCSE's —
 * DGS 2026-10-31, question 7). */
export function ownMscseEnd(student: Student): Term | undefined {
  if (student.ndMasters?.term !== undefined) return student.ndMasters.term;
  return student.courses
    .filter((c) => isOwnMscseCoursework(student, c))
    .map((c) => c.term)
    .sort(compareTerm)
    .pop();
}

/** What a five-year separation from the Notre Dame MSCSE holds for the DGS
 * (Academic Code §5.5; P3-cse-5-6-3's recorded scope): the student's own MSCSE
 * coursework, and also a 4+1's senior-year course the student says counted
 * toward the MSCSE — its answer read before the bachelor's level sets it
 * aside (policy review round 4, P4-phd-9; DGS 2026-10-12: "apply the
 * suggested handling"). A course counted toward both degrees is already
 * refused for the Ph.D., so in practice this reaches the "MSCSE only" ones.
 * The §5.2 window's start (ownMscseStart) still reads isOwnMscseCoursework
 * alone: a shared senior-year course is not the MSCSE admission. */
export function heldWithSeparatedMscse(student: Student, c: CourseEntry): boolean {
  if (isOwnMscseCoursework(student, c)) return true;
  if (student.program !== 'phd' || student.ndMasters === undefined) return false;
  if (!(c.origin === 'nd' || isNotreDameInstitution(c.institution))) return false;
  if (compareTerm(c.term, normalizeEntryTerm(student.entryTerm).term) >= 0) return false;
  return c.countedToward === 'mscse' || c.countedToward === 'both';
}

/** A course that draws on §5.2's transfer allowance and is not refused,
 * superseded or already held as outside any program — nor taken elsewhere
 * after admission (policy review round 4, P4-transfer-3; DGS 2026-10-11:
 * option (a)): a course taken while enrolled at Notre Dame is no earlier
 * program (Academic Code §4.6 criterion 3 names it separately) and keeps its
 * own hold, so one summer course elsewhere no longer turns a finished
 * master's into "two earlier graduate programs". */
function drawsOnTransferAllowance(cc: ClassifiedCourse): boolean {
  return !cc.superseded && cc.ineligibleReason === undefined && cc.noPriorProgram !== true && cc.afterAdmission !== true && cc.duringNdEnrollment !== true && cc.caps.includes('transfer') && cc.entry.degreeLevel !== 'bachelors';
}
/** The earlier graduate programs those courses come from, by university as
 * the record names it (folded, so "Purdue University" and "PURDUE UNIV" are
 * one) — an earlier Notre Dame program is one of them (P3-prior-programs-3).
 * A master's and a Ph.D. at one university are two (red-team RT-061; DGS
 * 2026-12-11, question 7: answer (a)) when its courses are filed at both
 * levels — the Previous Master's and Previous Ph.D. Transcript rows file them
 * so: "a master's at X" and "a Ph.D. at X". A row with no level could belong
 * to either and makes no third; rows at one level, or with none, stay one
 * program, as a master's earned on the way inside one Ph.D. may be. */
export function earlierTransferPrograms(classified: readonly ClassifiedCourse[], entry?: Term, student?: Student): string[] {
  const programs: { name: string; label: string; levels: Set<'masters' | 'phd'> }[] = [];
  for (const cc of classified) {
    if (!drawsOnTransferAllowance(cc)) continue;
    // Credit already posted for a course taken at or after the entry term —
    // the other university's own row dates it (a block row's term is the
    // posting's) — is a course taken after admission, not an earlier program
    // (P4-transfer-3 (a); credit-transfer review 2026-10-28, #23: posting a
    // summer course turned a finished master's into two programs).
    if (entry !== undefined && cc.ndPosting !== undefined && cc.entry.fromNdTranscript !== true && (student !== undefined ? takenWhileEnrolled(student, entry, cc.entry.term) : compareTerm(cc.entry.term, entry) >= 0)) continue;
    const name = cc.entry.institution ?? '';
    if (normalizeUniversity(name) === '') continue;
    const nd = isNotreDameInstitution(name);
    // One school however its transcripts spell it ("Purdue University" and
    // "Purdue University West Lafayette", #18) — but two schools whose names
    // nest are two (oneSchool, not the import's looser sameUniversity).
    const level = cc.entry.degreeLevel === 'masters' || cc.entry.degreeLevel === 'phd' ? cc.entry.degreeLevel : undefined;
    const known = programs.find((p) => (nd ? p.name === 'NOTRE DAME' : p.name !== 'NOTRE DAME' && oneSchool(p.name, name)));
    if (known !== undefined) {
      if (level !== undefined) known.levels.add(level);
      continue;
    }
    programs.push({ name: nd ? 'NOTRE DAME' : name, label: nd ? 'an earlier Notre Dame program' : name, levels: new Set(level !== undefined ? [level] : []) });
  }
  return programs.flatMap((p) => (p.name !== 'NOTRE DAME' && p.levels.size === 2 ? [`a master’s at ${p.label}`, `a Ph.D. at ${p.label}`] : [p.label]));
}

/** Whether the earlier-degrees answer names the degree, a master's or a Ph.D.
 * (DGS 2026-12-08): that of a graduate degree at another university, unless it
 * is a master's at the bachelor's university, which its own answers name (DGS
 * 2026-12-27), and of one held or started beside the Notre Dame MSCSE. The page asks by this same test
 * (src/ui/background.ts asksElsewhereDegree). */
export function asksElsewhereDegree(b: { bachelors?: string; graduate?: string; samePlace?: boolean; alsoElsewhere?: boolean }): boolean {
  const ndBachelors = b.bachelors === 'nd-cse' || b.bachelors === 'nd-other';
  return (b.graduate === 'elsewhere' && (ndBachelors || b.samePlace === false)) || ((b.graduate === 'nd-mscse' || b.graduate === 'nd-4plus1' || b.graduate === 'nd-mscse-transfer') && b.alsoElsewhere === true);
}

/** A bachelor's and a master's in one combined program at another university,
 * a 4+1 or 5+1. An answer from before 2026-12-27 does not say whether the two
 * were one program, and counts as one until the student has said. The page goes
 * by this same test (src/ui/background.ts isFourPlusOne). */
export function combinedProgramElsewhere(b: { bachelors?: string; graduate?: string; samePlace?: boolean; combinedProgram?: boolean; elsewhereDegree?: string }): boolean {
  const ndBachelors = b.bachelors === 'nd-cse' || b.bachelors === 'nd-other';
  return b.graduate === 'elsewhere' && !ndBachelors && b.elsewhereDegree !== 'phd' && b.elsewhereDegree !== 'both' && b.samePlace === true && b.combinedProgram !== false;
}

/** Whether that program, at `institution`, gave the student both degrees
 * together, as far as the record shows (DGS 2026-12-27): the master's is
 * finished, and no graduate course from that university is dated after the
 * bachelor's award. Where the master's came later, some are, and the award
 * parts the courses as for everyone else. A course the Notre Dame record posts
 * is dated by its posting, so it says nothing here. */
export function combinedDegreesTogether(student: Student, institution: string | undefined): boolean {
  const awarded = student.bachelorsAwarded;
  if (awarded === undefined || student.bachelorsAwardedInferred?.before !== undefined) return false;
  if (student.background?.finished !== true || !combinedProgramElsewhere(student.background) || isNotreDameInstitution(institution)) return false;
  const earlier = student.courses.filter((c) => c.origin === 'transfer' && c.fromNdTranscript !== true);
  const graduate = earlier.filter((c) => c.degreeLevel !== 'bachelors');
  const here = graduate.filter((c) => oneSchool(c.institution, institution));
  if (here.length === 0 || here.some((c) => compareTerm(c.term, awarded) > 0)) return false;
  // A graduate course taken elsewhere is not the program's: where another
  // university's courses show both levels, the program was there.
  const undergraduateAt = (name: string | undefined): boolean => earlier.some((c) => c.degreeLevel === 'bachelors' && oneSchool(c.institution, name));
  return undergraduateAt(institution) || !graduate.some((c) => undergraduateAt(c.institution));
}

/** Why such a course waits, on its line and on the transfer card. */
export function degreesTogetherReason(awarded: Term): string {
  return `taken in your combined program before your bachelor’s degree was awarded (${termLabel(awarded)}), so the DGS decides whether you took it as a graduate student (§5.2)`;
}

/** Whether the earlier program that was not finished was a Ph.D. — Academic
 * Code §4.6 and CSE §5.2 state six transfer credits for an unfinished
 * MASTER'S and no figure for an unfinished Ph.D. (P4-transfer-4, DGS
 * 2026-10-12). The answer to "Which degree was it?" decides (red-team
 * RT-060; DGS 2026-12-11, question 6: answer (a)): "a Ph.D." is one, "a
 * master's" is not, even beside a transfer course filed at the Ph.D. level.
 * Unanswered, or answered "Both", a transfer course filed at the Ph.D.
 * level (an import into the Previous Ph.D. Transcript row) decides, as it did
 * alone before the question was asked. The one test behind the posted credit
 * counted in full (classifyPosted), the transfer card's "The 6 is …"
 * (requirements/transfer.ts) and the page's and emails' wording
 * (src/ui/program-history.ts unfinishedPhdElsewhere). */
export function unfinishedPhdEarlier(student: Student): boolean {
  if (student.priorMs !== 'unfinished') return false;
  const b = student.background;
  const said = b !== undefined && asksElsewhereDegree(b) ? b.elsewhereDegree : undefined;
  if (said === 'phd') return true;
  if (said === 'masters') return false;
  return student.courses.some((c) => c.origin === 'transfer' && c.degreeLevel === 'phd');
}

/** CSE §5.2's "before the semester in which the graduate degree is conferred",
 * named once the student has entered the semester they plan to graduate in
 * (policy review round 3, P3-import-4; DGS 2026-10-07: option (b), "Term-aware
 * wording"). `closed`: that semester has begun. No count or status changes. */
export function conferralWindow(student: Student, todayIso: string | undefined): { before: string; closed?: Term } {
  const g = student.graduationTerm;
  if (g === undefined) return { before: 'before the semester your degree is conferred' };
  const before = `before ${termLabel(g)}, the semester you plan to graduate in`;
  return todayIso !== undefined && todayIso >= startOfTerm(g).date ? { before, closed: g } : { before };
}
/** The sentence once that semester has begun (P3-import-4 (b)). */
export function transferWindowClosedText(g: Term): string {
  return `you plan to graduate in ${termLabel(g)}, and §5.2 considers a transfer request only before that semester — if yours was not sent before then, ask the DGS`;
}

/** When the student's own Notre Dame MSCSE began, read from its earliest
 * course on the record — the admission §5.2's five-year window counts back
 * from (P3-prior-programs-4 (b)). Undefined without such a course. */
export function ownMscseStart(student: Student): Term | undefined {
  return student.courses
    .filter((c) => isOwnMscseCoursework(student, c))
    .map((c) => c.term)
    .sort(compareTerm)[0];
}

/** A separation of five years or more between the student's Notre Dame MSCSE
 * and the Ph.D. (DGS 2026-10-06, with policy review round 3, P3-cse-5-6-3: "If
 * a student finished MSCSE in Spring 2019 and come back to PhD in Fall 2026,
 * that can be treated as a separation from the graduate program that is 5
 * years or longer, so the prior credits/coursework may be forfeited. This
 * needs to be reviewed by DGS and approved by the graduate school. So, the
 * student must get an approval for all the credits/coursework to count
 * towards the PhD."). The Graduate School treats the CSE MSCSE and Ph.D. as
 * one graduate program (2026-10-03), so Academic Code §5.5 applies: "Credit
 * for any course or examination will be forfeited if the student interrupts
 * his or her program of study for five years or more." Measured as a
 * readmission's is: from the end of the MSCSE's last term to the start of the
 * Ph.D. That term is the award term — a later Notre Dame course is not the
 * MSCSE's and does not restart the clock (DGS 2026-10-31, question 7: it was
 * the later of the two until then) — or, with no award term on file, the last
 * MSCSE course. Returns that last term, or undefined when the gap is shorter
 * or there is no Notre Dame MSCSE. */
export function mscseSeparation(student: Student): Term | undefined {
  if (student.program !== 'phd' || student.ndMasters === undefined) return undefined;
  const entry = normalizeEntryTerm(student.entryTerm).term;
  const last = [...student.courses.filter((c) => isOwnMscseCoursework(student, c)).map((c) => c.term), ...(student.ndMasters.term ? [student.ndMasters.term] : [])]
    .filter((t) => compareTerm(t, entry) < 0)
    .sort(compareTerm)
    .pop();
  if (last === undefined) return undefined;
  return startOfTerm(entry).date >= addYearsIso(endOfTerm(last).date, ACADEMIC_CODE_FORFEIT_YEARS) ? last : undefined;
}

/** An interruption of five years or more INSIDE the student's own Notre Dame
 * MSCSE (red-team RT-271; DGS 2026-12-11, question 10, answer (c)): nothing
 * records whether Academic Code §5.5 — "Credit for any course or examination
 * will be forfeited if the student interrupts his or her program of study for
 * five years or more" — reaches an MSCSE the Graduate School has since
 * conferred, so its courses from before the interruption keep counting, and
 * the warning and the review request ask the DGS whether they stand. Two
 * consecutive terms of the MSCSE's coursework, both read from the Notre Dame
 * transcript, five years or more apart — counted as a readmission's, from the
 * end of one to the start of the next (DECISIONS 2026-10-05). A course entered
 * by hand between them breaks it, and a hand-entered record infers nothing: an
 * empty hand-entered semester is never a gap (DECISIONS 2026-10-04). The latest
 * such interruption, or undefined. */
export function mscseInterruption(student: Student): { after: Term; until: Term } | undefined {
  if (student.program !== 'phd' || student.ndMasters === undefined) return undefined;
  const rows = student.courses.filter((c) => isOwnMscseCoursework(student, c));
  const terms = [...new Map(rows.map((c) => [termIndex(c.term), c.term])).values()].sort(compareTerm);
  const imported = new Set(rows.filter((c) => c.fromNdTranscript === true).map((c) => termIndex(c.term)));
  let found: { after: Term; until: Term } | undefined;
  for (let k = 1; k < terms.length; k++) {
    const after = terms[k - 1]!;
    const until = terms[k]!;
    if (imported.has(termIndex(after)) && imported.has(termIndex(until)) && startOfTerm(until).date >= addYearsIso(endOfTerm(after).date, ACADEMIC_CODE_FORFEIT_YEARS)) found = { after, until };
  }
  return found;
}

/** Whether the sheet decides this course case by case — `dgs_approval` /
 * `adgs_approval` in the Courses tab for a Notre Dame course, or in the
 * ExternalCourses tab for a course from elsewhere — so that the DGS's answer
 * for THIS student is recorded on the course (DGS 2026-09-27). */
export function decidedCaseByCase(c: ClassifiedCourse, program: Program): boolean {
  // Credit on the Notre Dame record the DGS confirms for this student (P3-import-1, 2026-10-05).
  if (c.ndPostingHeld !== undefined) return true;
  // …and its record-level hold too, as for a Notre Dame course: the review
  // request asks the DGS to rule on it, and the box is where the student
  // records the answer (review of the fixes, 2026-10-29 — there was none).
  if (c.entry.origin === 'transfer' && !isNotreDameInstitution(c.entry.institution)) return needsApproval(c.transferable) || c.dgsHoldTicked === true || c.interrupted === true || c.yesRowHeld === true;
  // A §5.2 candidate from an earlier Notre Dame program (policy review round
  // 3, P3-dh-10-2; DGS 2026-10-06: "Apply the suggested handling"): its
  // transfer verdict is its ExternalCourses row, so a `dgs_approval` there is
  // this student's to record — the Courses tab says only what the course is.
  if (c.entry.origin === 'transfer' && c.caps.includes('transfer') && (needsApproval(c.transferable) || c.yesRowHeld === true)) return true;
  // Notre Dame coursework taken as an undergraduate that waits on an approval
  // the DGS gives for this student (DGS 2026-10-08).
  if (c.dgsApprovalAsked) return true;
  // A course held by a record-level fact — a readmission, an interruption of
  // five years or more, a separated Notre Dame MSCSE, non-degree status, Notre
  // Dame coursework before admission — or one whose hold the tick released
  // (policy review round 4, P4-ac-2; DGS 2026-10-11: option (a)). Non-degree
  // and before-admission courses need their Courses-tab row first.
  if (c.dgsHoldTicked || c.interrupted) return true;
  if ((c.nonDegree || c.ndBeforeAdmission) && c.rule !== undefined) return true;
  // A §5.2 candidate from an earlier Notre Dame program with no transfer
  // decision yet — no ExternalCourses row, or one whose cell is blank: no
  // tick can make it count until the DGS enters it, so no box (red-team
  // RT-071, 2026-12-10; DECISIONS 2026-09-27, clarity 4g: "no tick can settle
  // it"). A box already ticked stays, so it can be unticked.
  if (c.entry.origin === 'transfer' && c.caps.includes('transfer') && c.transferable === undefined) return c.entry.dgsApproved === true;
  if (!c.rule) return false;
  return needsCourseApproval(program === 'mscse' ? c.rule.countsTowardMscse : c.rule.countsTowardPhd);
}

/** A course held for the DGS by a record-level fact (or released by its
 * ruling): its box records `dgsHoldApproved` (round 5, item 29 (b)). */
/** Held by a record-level fact whose ruling is not ticked yet: a case-by-case
 * tick given before the hold is not "as you ticked" for it (29 (b)). */
export function holdAwaitsRuling(c: ClassifiedCourse): boolean {
  return heldByRecord(c) && c.entry.dgsHoldApproved !== true;
}

export function heldByRecord(c: ClassifiedCourse): boolean {
  return c.dgsHoldTicked === true || c.interrupted === true || c.yesRowHeld === true || ((c.nonDegree === true || c.ndBeforeAdmission === true) && c.rule !== undefined);
}

/** Courses still graded IP in a semester that has ended, one group per
 * semester, earliest first (blue-team review 2026-10-17, U21). */
export interface StaleInProgress {
  term: Term;
  /** The course ids, in the course table's order (term, then id), each once. */
  courseIds: string[];
  /** At least one is a Notre Dame course, so "Import again" is a fix path. */
  nd: boolean;
}

/** The IP courses of every semester before today's, grouped by semester.
 * No `today` (a caller that audits nothing dated) → nothing. */
export function staleInProgressTerms(courses: readonly CourseEntry[], today?: string): StaleInProgress[] {
  if (today === undefined) return [];
  const current = termOfDate(today);
  const groups = new Map<number, StaleInProgress>();
  // Credit already posted on the Notre Dame record is finished credit: its
  // "IP" is only the transfer block printing no grade (P3-import-3; credit-
  // transfer review 2026-10-28, #41), and the posting term is always past.
  const stale = courses.filter((c) => c.grade === 'IP' && ndPostingOf(c) === undefined && compareTerm(c.term, current) < 0).sort((a, b) => compareTerm(a.term, b.term) || a.courseId.localeCompare(b.courseId));
  for (const c of stale) {
    const g = groups.get(termIndex(c.term)) ?? { term: c.term, courseIds: [], nd: false };
    // By name (`courseName`: its title when it has no number, DGS 2026-12-07)
    // — the warning and the next step print these.
    const name = courseName(c);
    if (!g.courseIds.includes(name)) g.courseIds.push(name);
    // "Import again" can update only a row a Notre Dame import brought: an
    // import never touches a course the student typed (W-CL367, DGS
    // 2026-10-09), so a typed or unflagged row gets the grade path alone
    // (red-team RT-283: the advice to import again changed nothing, every time).
    if (c.origin === 'nd' && c.fromNdTranscript === true) g.nd = true;
    groups.set(termIndex(c.term), g);
  }
  return [...groups.values()];
}

/** The warning for one ended semester: "Fall 2026 has ended and CSE 60770,
 * CSE 60876 still read In progress — import your updated Notre Dame
 * transcript (Import again) or set each course’s grade." A group with no
 * Notre Dame course has no transcript to import again, so it gets the grade
 * path alone.
 *
 * `simulation`: the page's simulation mode (DGS 2026-10-09), where the
 * imports are inert and "today" is the simulated semester's, so the semester
 * may have ended only in the plan. The page swaps this variant in for the engine's
 * (simulation.ts `simulationWarnings`; DGS 2026-10-25: "yes, reword"), in the
 * words of the mode's own course hint: "In this simulation, Fall 2026 has
 * ended and CSE 60770 still reads In progress — give it the grade you expect
 * under Coursework." The engine itself never knows the mode. */
export function staleInProgressSentence(g: StaleInProgress, simulation = false): string {
  const one = g.courseIds.length === 1;
  const still = `${g.courseIds.join(', ')} still ${one ? 'reads' : 'read'} In progress`;
  if (simulation) return `In this simulation, ${termLabel(g.term)} has ended and ${still} — give ${one ? 'it' : 'each course'} the grade you expect under Coursework.`;
  const fix = `set ${one ? 'its' : 'each course’s'} grade`;
  return `${termLabel(g.term)} has ended and ${still} — ${g.nd ? `import your updated Notre Dame transcript (Import again) or ${fix}` : fix}.`;
}

/** Classify every course. Returns classified courses in a stable order
 * (term, then course id, then input order) — the allocator's fill order. */
/** A course dated after today's semester that carries a final grade — the
 * rows the classifier counts with the "usually a typo" warning on the real
 * page (DGS 2026-09-13), and the rows simulation mode leaves out of the report
 * (red-team RT-311, DGS 2026-12-11, Q24 option 2a — src/ui/simulation.ts). */
export function finalGradeAfter(c: CourseEntry, today: string): boolean {
  return !isInProgress(c.grade) && GRADES.includes(c.grade) && compareTerm(c.term, termOfDate(today)) > 0;
}

export function classify(student: Student, rules: Rules, today?: string, lumps?: ReadonlyMap<string, NdLumpCover>): {
  classified: ClassifiedCourse[];
  warnings: string[];
  /** Courses still "In progress" in a semester that has ended (U21). */
  staleInProgress: StaleInProgress[];
} {
  const warnings: string[] = [];
  const { program } = student;
  // Which subject codes mean "CSE" on another university's transcript
  // (2026-09-09). undefined = the sheet has no list, and no transferred course
  // is placed inside or outside CSE.
  const cseSubjectCodes = rules.parameters.codeList('cse_subject_codes');
  const entry = normalizeEntryTerm(student.entryTerm).term;
  const params = rules.parameters;
  const transferFloor = params.gradeLetter('transfer_min_grade');
  // §5.2 criterion 3's five-year window belongs to both degrees (DGS
  // 2026-09-11: "The five-year transfer window apply to MSCSE as well").
  // Until today only the Ph.D. had a key, so an MSCSE student's decade-old
  // coursework was never refused on age — the check simply did not run for
  // them. One key per degree, because the Graduate School may yet distinguish
  // them and the sheet is where that belongs.
  const windowYears = params.number(program === 'mscse' ? 'ms_transfer_window_years' : 'phd_transfer_window_years');
  // Each course's governing Courses-tab row, resolved once.
  const ruleRows = new Map<CourseEntry, RuleCourse | undefined>();
  const ruleOf = (c: CourseEntry): RuleCourse | undefined => {
    if (!ruleRows.has(c)) ruleRows.set(c, resolveRuleRow(rules, c.courseId, c.term));
    return ruleRows.get(c);
  };

  const futureFinals: { c: CourseEntry; at: number }[] = [];
  for (const c of student.courses) {
    if (c.origin === 'transfer' && !(c.institution ?? '').trim()) {
      warnings.push(`${courseName(c)}: no university is recorded for this course — the DGS cannot look it up without one. Edit the row and add the university.`);
    }
    // A course dated after today with a final grade (DGS 2026-09-13: "yes, but
    // get a warning"). It still counts as entered — the app takes the
    // student's word for their own record — but nobody sits a course that has
    // not happened yet, so the likeliest cause is a mistyped year.
    // Its place in the list is kept; the words wait for the classification
    // (below): "it is still counted" only beside a row that counts (red-team
    // RT-065, 2026-12-10 — an F, W or V row read it beside "not counted").
    if (today !== undefined && finalGradeAfter(c, today)) {
      futureFinals.push({ c, at: warnings.length });
      warnings.push('');
    }
  }
  // The mirror of that check (blue-team review 2026-10-17, U21): a course
  // still "In progress" in a semester that has ENDED. The record was imported
  // or typed mid-semester and never updated, so the dial keeps counting the
  // course as in progress and a deadline row it would satisfy can read
  // Overdue for a course the student passed — the misread of DGS 2026-09-29,
  // from the other side. Only a plain IP: an I (Incomplete) has its own lapse
  // rule further down. ONE warning per ended semester, naming the courses and
  // both fix paths — "Import again" replaces the Notre Dame import (DGS
  // 2026-10-09, item 13); a course from another university can only be given
  // its grade. The groups are also returned as data, so the Next steps list
  // can carry the same step (next-steps.ts `grades.update`).
  const staleInProgress = staleInProgressTerms(student.courses, today);
  for (const g of staleInProgress) warnings.push(staleInProgressSentence(g));
  // The same course id twice in the SAME term from different origins (DGS
  // 2026-09-13: "yes, should get a warning"). Credit is NOT de-duplicated —
  // ids may legitimately collide across universities (2026-08-31) — but
  // nobody sits the same course at two institutions in one term, so this is
  // almost always one course entered twice (an import plus a hand-added row),
  // and every other suspect-entry path in this file says something.
  const sameTerm = new Map<string, CourseEntry[]>();
  // A course whose duplicate group is warned with its mixed answers, so the
  // retake rule's own warning below is not said beside it (a final check of
  // the fixes, 2026-10-29: "3 times" and "2 times — its credits count once").
  const mixedAnswers = new Set<string>();
  for (const c of student.courses) {
    // Every way of writing "no number" is one key; the titles then decide (DGS 2026-11-22).
    const key = `${hasNoCourseId(c.courseId) ? '' : canonicalCourseId(c.courseId)}|${termIndex(c.term)}`;
    const group = sameTerm.get(key);
    if (group) group.push(c);
    else sameTerm.set(key, [c]);
  }
  /** Rows of one course number — or of none — whose titles all differ are
   * different courses (DGS 2026-11-07: "share the same course code but
   * different course titles, meaning that they are different courses";
   * 2026-11-22: a course with no number is its title). A row with no title
   * could be any of them, so it keeps the warning. */
  const differentCourses = (group: readonly CourseEntry[]): boolean => {
    const titles = group.map((c) => normalizeCourseTitle(c.title));
    return titles.every((t) => t !== '') && new Set(titles).size === titles.length;
  };
  for (const group of sameTerm.values()) {
    if (group.length < 2) continue;
    if (!group.every((c) => c.origin === 'nd' || isNotreDameInstitution(c.institution)) && differentCourses(group)) continue;
    // All Notre Dame: a regular course's duplicates are the retake rule's
    // below; a seminar, research or independent-study course is counted per
    // row (its credits may accumulate across terms), so a second row in the
    // same term is said here — it read nothing and counted twice
    // (credit-transfer review 2026-10-28, #62).
    if (group.every((c) => c.origin === 'nd' || isNotreDameInstitution(c.institution))) {
      // The retake rule below takes a regular course's rows when every one is
      // an attempt at this degree; one used for the bachelor's is not, and a
      // seminar, research or independent course is counted per row — said here
      // (review of the fix, 2026-10-29).
      const attemptHere = (c: CourseEntry): boolean => c.origin === 'nd' || c.countedToward !== 'bs';
      // Two or more of this degree's attempts among them count once, and the
      // retake rule says so: the rows are not all "counted separately" (review
      // of the fixes, 2026-10-29).
      if ((ruleOf(group[0]!)?.courseType ?? 'regular') === 'regular' && !group.every(attemptHere) && group.filter(attemptHere).length >= 2) {
        warnings.push(`${courseName(group[0]!)} is entered ${group.length} times for ${termLabel(group[0]!.term)}, with different answers about which degrees it counted toward — if it is one registration, remove the duplicates.`);
        mixedAnswers.add(canonicalCourseId(group[0]!.courseId));
      }
      else if ((ruleOf(group[0]!)?.courseType ?? 'regular') !== 'regular' || !group.every(attemptHere))
        warnings.push(`${courseName(group[0]!)} is entered ${group.length} times for ${termLabel(group[0]!.term)}. Each row is counted separately — if it is one registration, remove the duplicate.`);
      continue;
    }
    warnings.push(
      `${courseName(group[0]!)} is entered ${group.length} times for ${termLabel(group[0]!.term)}, under different origins (${[...new Set(group.map((c) => (c.origin === 'nd' ? 'Notre Dame' : (c.institution ?? 'another university'))))].join(' and ')}). Each row is counted separately — if it is one course, remove the duplicate.`,
    );
  }
  // The same course from the same other university on two rows, whatever
  // their terms (policy review round 3, P3-import-2; the 2026-08-31 promise
  // "duplicate entries warned"). The Notre Dame transfer block's row and its
  // twin already count as one course (P3-import-1 (c), pairedBlockRows); any
  // other pair — a transcript imported twice, a row typed by hand — is
  // counted twice, so it is said. Same-term pairs are the warning above's.
  const paired = pairedBlockRows(student.courses);
  const inPair = new Set<CourseEntry>([...paired.keys(), ...paired.values()]);
  const grouped = new Set<CourseEntry>();
  // Only rows under one key can be one course (sameTransferCourse implies the
  // same transferTwinKey), so each row is compared with its own bucket, in
  // record order, not with every row (red-team RT-167, 2026-12-10: the scan
  // grew with the square of a large record). The university is compared
  // inside the bucket, never keyed: sameUniversity is word containment.
  const twinBuckets = new Map<string, CourseEntry[]>();
  for (const c of student.courses) {
    const key = transferTwinKey(c);
    if (key === undefined) continue;
    const bucket = twinBuckets.get(key);
    if (bucket) bucket.push(c);
    else twinBuckets.set(key, [c]);
  }
  for (const a of student.courses) {
    if (grouped.has(a) || inPair.has(a)) continue;
    const key = transferTwinKey(a);
    const candidates = key === undefined ? [] : (twinBuckets.get(key) ?? []);
    const group = [a, ...candidates.filter((b) => b !== a && !inPair.has(b) && sameTransferCourse(a, b))];
    if (group.length < 2) continue;
    for (const c of group) grouped.add(c);
    if (new Set(group.map((c) => termIndex(c.term))).size < 2) continue;
    if (differentCourses(group)) continue; // one number, different titles: different courses (DGS 2026-11-07)
    // Each row with its own acceptance on the Notre Dame record: the Graduate
    // School took them as separate courses — two topics courses under one
    // number — so there is no duplicate to remove (review of the fixes, 2026-10-29).
    if (group.every((c) => c.ndPosted !== undefined)) continue;
    warnings.push(
      `${courseName(a)} from ${a.institution} is entered ${group.length} times (${group.map((c) => termLabel(c.term)).join(', ')}). Each row is counted separately, so its credit may be counted twice — if it is one course, remove the duplicate.`,
    );
  }
  // THE 4+1's SHARED CREDITS, chosen by the app (DGS 2026-09-11): "let the
  // top two CSE 40xxx courses count towards both BS and MSCSE. Do not let
  // students choose what counts to what … When the transcript has 60xxx
  // courses, try to save them for the graduate degree." So §3.5's shared
  // allowance is filled from the student's 40000-level CSE courses first —
  // best grade first, then earliest — and only if those do not fill it from
  // 60000-level courses inside §3.5's window, earliest first. Everything else
  // applies to the MSCSE alone. The student is told which is which.
  const bsShared = new Set<CourseEntry>();
  if (program === 'mscse') {
    // The Graduate School's six, in code since 2026-10-07 (P3-sheet-5 (a)): it
    // can no longer go missing, so the P3-sheet-6 (b) branch for a missing row
    // is gone with the row.
    const limit = BS_SHARED_CREDITS_MAX;
    const awarded = student.bachelorsAwarded;
    // Only a course that can count toward the MSCSE at all is worth a share of
    // the six — a 40000-level row the sheet marks `no` would otherwise take a
    // slot from one that counts.
    const undergrad = (c: CourseEntry) => {
      if (c.origin !== 'transfer' || !isNotreDameInstitution(c.institution)) return false;
      if (!(c.degreeLevel === 'bachelors' || (awarded !== undefined && compareTerm(c.term, awarded) <= 0))) return false;
      if (!GRADES.includes(c.grade) || !passesCreditFloor(c.grade)) return false;
      const rule = ruleOf(c);
      if (!priorNdUndergraduateCanCount(c, rule, 'mscse')) return false;
      // §3.5 (Sept-2026 revision draft): "3-credit CSE REGULAR courses at the
      // 60000 level or higher, and count these both as undergraduate CSE
      // electives/Tech electives and as course requirements for the MSCSE
      // degree" — a project/research/seminar/independent-study course does
      // not draw on the shared bachelor's-and-MSCSE credit, even if it is
      // otherwise eligible (DGS decision 2026-09-12). An unlisted course
      // keeps the benefit of the doubt, as elsewhere in this file.
      return rule === undefined || rule.courseType === 'regular';
    };
    const lvl = (c: CourseEntry) => levelOf(c, ruleOf(c));
    const points = (c: CourseEntry) => GRADE_POINTS[c.grade] ?? 0;
    const fourk = student.courses
      .filter((c) => undergrad(c) && deptOf(c.courseId) === 'CSE' && lvl(c) === 4)
      .sort((a, b) => points(b) - points(a) || compareTerm(a.term, b.term) || a.courseId.localeCompare(b.courseId));
    // §3.5 names "CSE regular courses at the 60000 level or higher": a MATH or
    // EE graduate course never fills the shared pair (policy review 2026-10-03).
    // A course the transcript registers GR was moved off the bachelor's (the
    // 4+1 guidance moves "graduate-level courses … over and above those being
    // used to satisfy the undergraduate degree"), so the courses still on the
    // bachelor's — registered UG, or with no level shown — are shared first,
    // earliest first within each (policy review round 4, P4-mscse-4; DGS
    // 2026-10-11: option (a)). The 40000-level-first order of 2026-09-11 stands.
    const registeredGr = (c: CourseEntry) => (c.registeredLevel === 'graduate' ? 1 : 0);
    const sixk = student.courses
      .filter((c) => undergrad(c) && deptOf(c.courseId) === 'CSE' && lvl(c) >= 6 && (awarded === undefined || semesterNumber(awarded, c.term) >= -1))
      .sort((a, b) => registeredGr(a) - registeredGr(b) || compareTerm(a.term, b.term) || a.courseId.localeCompare(b.courseId));
    let used = 0;
    for (const c of [...fourk, ...sixk]) {
      if (used + c.credits > limit) continue;
      bsShared.add(c);
      used += c.credits;
    }
  }

  // ONE COURSE, TWO ROWS (policy review round 3, P3-import-1 (c) and its
  // condition 2; DGS 2026-10-05): the Notre Dame transcript's transfer-credit
  // block and the other university's own transcript can both list a course.
  // The imports keep such a course as one row; a record saved before they did,
  // or a course typed by hand, still holds both — the other university's row
  // then carries the block row's acceptance, and the block row counts nothing.
  const pairedBlocks = pairedBlockRows(student.courses);
  const twinPostings = new Map<CourseEntry, NdPosting>();
  for (const [block, twin] of pairedBlocks) twinPostings.set(twin, ndPostingOf(block)!);
  const posting = (c: CourseEntry): NdPosting | undefined => twinPostings.get(c) ?? (pairedBlocks.has(c) ? undefined : ndPostingOf(c));
  // Everything the transfer branch reads, gathered once (see ClassifyEnv).
  const env: ClassifyEnv = { rules, student, program, entry, transferFloor, windowYears, cseSubjectCodes, bsShared, today, posting, lumps };
  // Readmission after a withdrawal (Academic Code §5.5: "Credit for any course
  // or examination will be forfeited if the student interrupts his or her
  // program of study for five years or more" — policy review 2026-10-03). The
  // interruption is measured from the last Notre Dame term before the
  // readmission to the readmission term itself; five years or more and every
  // course from before it is counted provisionally and sent to the DGS.
  // The boundary may be an interruption the transcript shows rather than the
  // readmission on file (red-team RT-265): courses from before IT are held.
  const forfeiture = forfeitureBoundary(student);
  // "Credit for ANY course" — transfer credit from another university too,
  // posted or not (credit-transfer review 2026-10-28, #7: it counted and went
  // to the Grad Admin while the warning said every earlier course waits).
  const interruptedCourse = (c: CourseEntry): boolean => forfeiture !== undefined && compareTerm(c.term, forfeiture.term) < 0;
  // A shorter gap — readmission after a withdrawal or a missed fall or spring
  // semester, less than five years away — holds nothing: DGS Handbook §3.3
  // lets the program "reject some or all past credits", and this program
  // counts them (DGS 2026-11-03: "Count if within 5 years. DGS approval if over
  // 5 years." — question 6's answer of 2026-10-30, given for posted credit,
  // applied to the program's own Notre Dame courses and the student's own
  // Notre Dame MSCSE's as well). Until then they waited for the DGS (policy
  // review 2026-10-04, P2-dh-3.1-3.13-4; credit-transfer review batch 6 (e)).
  // The Notre Dame MSCSE five years or more before the Ph.D. (DGS 2026-10-06):
  // every one of its courses waits for the DGS and the Graduate School.
  const separatedSince = mscseSeparation(student);
  const sorted = [...student.courses].sort(
    (a, b) => compareTerm(a.term, b.term) || a.courseId.localeCompare(b.courseId),
  );

  // Retakes / duplicate entries: credits count once (DGS default 2026-08-31 —
  // no document states it; §4.4.2's grade replacement is about the category
  // specialization only, so the credit sentences no longer cite it: policy
  // review 2026-10-03, P1-page-text-engine-17). Applies to ND
  // courses that are (or look like) regular courses; project/research/seminar
  // credits legitimately accumulate, and foreign transfer ids may collide with
  // ND numbering without being retakes.
  // Which attempt counts: the last PASSING final grade; failing that, a live
  // in-progress retake (so a student re-taking a failed course gets in-progress
  // credit, and a later failed attempt never erases an earlier pass).
  const supersededSet = new Set<CourseEntry>();
  const byId = new Map<string, CourseEntry[]>();
  // Notre Dame's catalogue, wherever the row is filed: a course of this
  // program, or Notre Dame coursework from before it that could count toward
  // this degree — the student's own MSCSE, a 4+1's or an undergraduate's
  // course not used for the bachelor's, an earlier Notre Dame program's
  // (credit-transfer review 2026-10-28, #5: one attempt filed as earlier
  // coursework counted twice, with no warning). A course used for the
  // bachelor's is that degree's, not an attempt at this one.
  const notreDameAttempt = (c: CourseEntry): boolean =>
    c.origin === 'nd' || (c.origin === 'transfer' && isNotreDameInstitution(c.institution) && c.countedToward !== 'bs');
  // Within one term the best grade last, so a same-term duplicate is decided
  // by its grade, not by which row was entered last (#61).
  // Then the transcript's own row over a hand-typed one, then more credits:
  // never entry order (review of the fix, 2026-10-29).
  const gradeKey = (c: CourseEntry): number => GRADE_POINTS[c.grade] ?? (isPassed(c.grade) ? 3 : -1);
  const attemptOrder = [...sorted].sort(
    (a, b) =>
      compareTerm(a.term, b.term) ||
      a.courseId.localeCompare(b.courseId) ||
      gradeKey(a) - gradeKey(b) ||
      Number(a.imported !== undefined || a.fromNdTranscript === true) - Number(b.imported !== undefined || b.fromNdTranscript === true) ||
      a.credits - b.credits ||
      // …then the row the DGS ticked, then its title: the same record gives the
      // same verdict whatever the row order (review of the fixes, 2026-10-29).
      Number(a.dgsApproved === true) - Number(b.dgsApproved === true) ||
      Number(a.dgsHoldApproved === true) - Number(b.dgsHoldApproved === true) ||
      (a.title ?? '').localeCompare(b.title ?? ''),
  );
  for (const c of attemptOrder) {
    if (!notreDameAttempt(c)) continue;
    const type = ruleOf(c)?.courseType ?? 'regular';
    if (type !== 'regular') continue;
    // By the id's one spelling, as every rule lookup reads it (red-team RT-064,
    // 2026-12-10): "cse60641" and "CSE 60641" in a hand-edited or older file
    // are one course, its credits counted once.
    const key = canonicalCourseId(c.courseId);
    const list = byId.get(key) ?? [];
    list.push(c);
    byId.set(key, list);
  }
  // Two topics under one number in one term are two courses (red-team RT-116;
  // DGS 2026-12-11, picks: "count both when titles differ") — two topics of a
  // special-topics or directed-readings number, which the transcript reader
  // keeps apart since 369a38a. A number is read as such only when every row of
  // it carries a title and one term holds two different ones: then each title
  // is its own course, and a later row of one title is that topic's retake. A
  // row with no title could be any of them (DGS 2026-11-07), so the number
  // stays one course and counts once, as before — one registration typed by
  // hand beside its imported row is never counted twice.
  const topicNumbers = new Set<string>();
  for (const [id, attempts] of byId) {
    if (attempts.some((a) => normalizeCourseTitle(a.title) === '')) continue;
    const titlesByTerm = new Map<number, Set<string>>();
    for (const a of attempts) titlesByTerm.set(termIndex(a.term), (titlesByTerm.get(termIndex(a.term)) ?? new Set<string>()).add(normalizeCourseTitle(a.title)));
    if ([...titlesByTerm.values()].some((titles) => titles.size >= 2)) topicNumbers.add(id);
  }
  for (const id of topicNumbers) {
    const attempts = byId.get(id)!;
    byId.delete(id);
    for (const a of attempts) {
      const key = `${id}|${normalizeCourseTitle(a.title)}`;
      byId.set(key, [...(byId.get(key) ?? []), a]);
    }
  }
  /** The retake rule's key for a row: its number, or number and title on a
   * topics number (above). */
  const retakeKeyOf = (c: CourseEntry): string => {
    const id = canonicalCourseId(c.courseId);
    return topicNumbers.has(id) ? `${id}|${normalizeCourseTitle(c.title)}` : id;
  };
  // An attempt an earlier degree used — on the Ph.D., one answered as counted
  // toward both the bachelor's and the MSCSE, or a bachelor's-years row not
  // answered yet — cannot count here. Of two rows of ONE semester (a
  // duplicate, not a retake), the one that can is "the one counted", whatever
  // the row order (review of the fixes, 2026-10-29: a ticked row answered
  // "both" beat its twin that counts); a later retake still replaces an
  // earlier attempt, as the last passing grade does.
  const usableHere = (a: CourseEntry): boolean =>
    !(
      program === 'phd' &&
      a.origin === 'transfer' &&
      (a.countedToward === 'both' || (a.countedToward === undefined && (a.degreeLevel === 'bachelors' || (student.bachelorsAwarded !== undefined && compareTerm(a.term, student.bachelorsAwarded) <= 0))))
    );
  // A LIVE retake wins over a passed attempt that earns no credit — C- or D
  // since the 2026-09-12 floor (red-team 2026-09-13). The student is sitting
  // the course again for exactly the credit that grade cannot give, which is
  // the same reason a live retake is preferred to a failed attempt; deciding
  // this on isPassed alone let the C- stay "the one counted" and threw the
  // in-progress credit away with it, which also starved §4.5's
  // candidacy-readiness gate. Between two FINAL grades the §4.4.2 rule is
  // unchanged: the retake grade replaces, whatever it is.
  // …and so does one an earlier degree already used: on the Ph.D., an
  // earlier Notre Dame attempt counted toward both the bachelor's and the
  // MSCSE cannot count here, so a live retake is the attempt that can
  // (review of the fix, 2026-10-29: it read "the Spring 2025 attempt … is
  // the one counted" beside that attempt's own "not counted").
  // …nor, while a live retake is under way, an attempt from before a
  // readmission after five years or more that the DGS has not ruled stands:
  // the retake counts as in progress, and if the DGS rules the old credit
  // stands, the old attempt counts again and the retake is the repeat (DGS
  // 2026-10-30, question 3: option (a); a shorter readmission holds nothing
  // since 2026-11-03).
  // …nor one its own line refuses — an earlier Notre Dame program's course
  // graded below B or ruled not to transfer (§5.2): settleRetakes below reads
  // that from the classification.
  const heldByReadmission = (a: CourseEntry): boolean => a.dgsHoldApproved !== true && interruptedCourse(a);
  const earnsHere = (a: CourseEntry): boolean => passesCreditFloor(a.grade) && usableHere(a) && !heldByReadmission(a);
  /** Which attempt of one course counts, and which attempts it supersedes,
   * given which attempts earn credit here (`earns`). */
  const pickAttempt = (attempts: readonly CourseEntry[], earns: (a: CourseEntry) => boolean): { counted: CourseEntry; superseded: CourseEntry[] } => {
    const passing = attempts.filter((a) => isPassed(a.grade));
    const inProgress = attempts.filter((a) => isInProgress(a.grade));
    const last = passing[passing.length - 1];
    const twinHere = last === undefined || usableHere(last) ? undefined : passing.filter((a) => termIndex(a.term) === termIndex(last.term) && usableHere(a)).pop();
    const lastPassing = twinHere ?? last;
    const counted =
      lastPassing !== undefined && (earns(lastPassing) || inProgress.length === 0)
        ? lastPassing
        : inProgress.length > 0
          ? inProgress[inProgress.length - 1]!
          : attempts[attempts.length - 1]!; // all failed → last one (earns nothing anyway)
    // A failed attempt beside one that earns nothing here keeps its own line
    // ("failed — earns no credit"), not "the … attempt is the one counted".
    return { counted, superseded: attempts.filter((a) => a !== counted && (earns(counted) || isPassed(a.grade) || isInProgress(a.grade))) };
  };
  // The attempt each retaken course counts — the one the others' lines name.
  const countedOf = new Map<string, CourseEntry>();
  // A retake classified as if it were the attempt counted (settleRetakes).
  const liveRun = new Set<CourseEntry>();
  for (const [id, attempts] of byId) {
    if (attempts.length < 2) continue;
    const { counted, superseded } = pickAttempt(attempts, earnsHere);
    countedOf.set(id, counted);
    for (const a of superseded) supersededSet.add(a);
    const number = id.split('|')[0]!;
    if (!mixedAnswers.has(number) || new Set(attempts.map((a) => termIndex(a.term))).size > 1)
      warnings.push(`${topicNumbers.has(number) ? courseNameWithTitle(attempts[0]!) : id} is entered ${attempts.length} times — its credits count once.`);
  }

  const classifyEntry = (c: CourseEntry): ClassifiedCourse => {
    const rule = ruleOf(c);
    const grade = c.grade;
    const base: ClassifiedCourse = { entry: c, rule, pool: 'none', caps: [], tier: 'provisional' };

    // Guard rails for hand-edited/imported data: an unknown grade or a
    // missing/negative credit value must never be silently counted.
    if (!GRADES.includes(grade)) {
      warnings.push(`${courseName(c)}: grade '${String(grade)}' is not recognized — the course is not counted. Fix the entry.`);
      return { ...base, unrecognizedGrade: true, ineligibleReason: `not counted — unrecognized grade '${String(grade)}'` };
    }
    // Withdrawn (Academic Code §4.2: "posted on the student's permanent record
    // with the grade of W"): no credit, but the semester's registered hours
    // still include it (§3.3) — residency.ts reads the flag (2026-10-03).
    // The full-time clause is said of a Notre Dame registration only — the
    // only kind residency.ts counts (policy review round 3, P3-ac-4-1; DGS
    // 2026-10-05): another university's W says nothing about a Notre Dame semester.
    if (isWithdrawn(grade)) {
      return { ...base, withdrawn: true, ineligibleReason: `withdrawn (W) — earns no credit${c.origin === 'nd' ? '; it still counts as a registration for that semester’s full-time status (Academic Code §3.3)' : ''}` };
    }
    // Audited (Academic Code §2.4, §4.3; DGS Handbook §3.12 — policy review
    // 2026-10-04, P2-ac-1-3-6 / P2-ac-4-10): on the record, earning nothing,
    // and not part of the semester's registered hours.
    if (isAudit(grade)) {
      return { ...base, audited: true, ineligibleReason: 'audited (V) — earns no credit and does not count toward the semester’s full-time status (Academic Code §2.4, §4.3; DGS Handbook §3.12)' };
    }
    // An Incomplete (Academic Code §4.4): in progress until 30 + 14 days after
    // the term's grades were due, then "changed permanently to a grade of F"
    // unless the Graduate School extended it — which the app cannot see, so a
    // lapsed I is counted provisionally and sent to the DGS (2026-10-03).
    // Notre Dame's own courses only (policy review round 3, P3-ac-4-1; DGS
    // 2026-10-05: "Apply the suggested handling"): §4.4's clock and the
    // Graduate School's extension govern Notre Dame graduate courses — an
    // Incomplete from another university follows that university's rules, and
    // classifyTransfer holds it for the DGS instead.
    const incompleteDue = grade === 'I' && (c.origin === 'nd' || isNotreDameInstitution(c.institution)) ? incompleteDeadline(c.term) : undefined;
    // Compared as dates, not text: a five-digit year sorts wrongly as text (RT-159).
    const incompleteLapsed = incompleteDue !== undefined && today !== undefined && compareIso(today, incompleteDue) > 0;
    const inGraduationTerm = incompleteDue !== undefined && student.graduationTerm !== undefined && compareTerm(c.term, student.graduationTerm) === 0;
    // The Spring 2020 cohort keeps 30 + 14 days, with Appendix A.1's 60 named
    // for the DGS to confirm (P3-cse-5-6-4 (b)): the Incomplete deadline is the
    // Registrar's and the Graduate School's to administer, not the program's.
    const cohortI = incompleteDue !== undefined && isCovidCohort(student, entry);
    const incompleteNote: Partial<ClassifiedCourse> =
      incompleteDue === undefined
        ? {}
        : { incompleteDue, ...(incompleteLapsed ? { incompleteLapsed: true as const } : {}), ...(inGraduationTerm ? { incompleteInGraduationTerm: true as const } : {}), ...(cohortI ? { incompleteCohortNote: true as const } : {}) };
    // A transfer course's hold, for its line while it is a candidate too
    // (review of the fixes, 2026-10-29: these holds were named only on a `yes`
    // course's line).
    const holding = (cc: ClassifiedCourse, hold: string): { transferHold?: string } =>
      cc.caps.includes('transfer') ? { transferHold: [hold, ...(cc.transferHold !== undefined ? [cc.transferHold] : [])].join('; ') } : {};
    const withIncomplete = (cc: ClassifiedCourse): ClassifiedCourse => {
      if (incompleteDue === undefined || cc.ineligibleReason !== undefined) return { ...cc, ...incompleteNote };
      if (!incompleteLapsed) return { ...cc, ...incompleteNote };
      const hold = `Incomplete (I) past its deadline (about ${incompleteDue}) — it became an F unless the Graduate School extended it (Academic Code §4.4)${cohortI ? `; for students enrolled in Spring 2020, Academic Code Appendix A.1 may give 60 days instead of 30` : ''}; the DGS confirms`;
      return {
        ...cc,
        ...incompleteNote,
        ...holding(cc, hold),
        tier: 'provisional',
        approvalPending: `${hold}${cc.approvalPending ? `; ${cc.approvalPending}` : ''}`,
      };
    };
    // A dual-degree student's course that also counts toward the other
    // program (Academic Code §2.2; DGS Handbook §2.9 — policy review
    // 2026-10-04, P2-ac-1-3-2): at most nine such credits count here, and only
    // once the Graduate School approved the dual plan of study. The row stays
    // a registration for the semester's full-time count (Academic Code §3.5:
    // registering "in either program" meets continuous enrollment).
    const withSharedDegree = (cc: ClassifiedCourse): ClassifiedCourse => {
      if (student.concurrentDegree !== true || c.sharedWithOtherDegree !== true || c.origin !== 'nd' || cc.ineligibleReason !== undefined) return cc;
      if (student.attestations.dualPlanApproved === true) return { ...cc, caps: [...cc.caps, 'otherdegree'] };
      return {
        ...cc,
        caps: [...cc.caps, 'otherdegree'],
        tier: 'provisional',
        ...(cc.approvalPending === undefined ? { dualPlanOnly: true as const } : {}),
        approvalPending: `also counts toward your other degree — the Graduate School must approve your dual-degree plan of study (DGS Handbook §2.9)${cc.approvalPending ? `; ${cc.approvalPending}` : ''}`,
      };
    };
    // The DGS's ruling on a held course, recorded with its tick (P4-ac-2 (a)).
    const ticked = (cc: ClassifiedCourse, note: string): ClassifiedCourse => ({ ...cc, dgsHoldTicked: true, approvedNote: cc.approvedNote ? `${cc.approvedNote}; ${note}` : note });
    // A held course is not approved for processing: its line names the hold,
    // not "send the Grad Admin the credit transfer request" (credit-transfer
    // review 2026-10-28, #7 — as the two-programs hold already does).
    // Only the instruction goes: credit already on the Notre Dame record still
    // says so, which the DGS needs for the ruling (review of the fix, 2026-10-29).
    const held = (cc: ClassifiedCourse): ClassifiedCourse => {
      const { approvedNote: _a, ...rest } = cc;
      if (cc.ndPosting !== undefined) return { ...rest, approvedNote: `transfer credit on your Notre Dame record (posted ${termLabel(cc.ndPosting.term)}) — accepted by the Graduate School` };
      // …and a transfer ticked as recorded, which the DGS's ruling is about
      // (review of the fixes, 2026-10-29).
      return cc.caps.includes('transfer') && transferRecordedFor(student, cc.entry) ? { ...rest, approvedNote: 'recorded by the Grad Admin, as you ticked under Approvals (§5.2)' } : rest;
    };
    const withInterruption = (cc: ClassifiedCourse): ClassifiedCourse => {
      // The hold's own ruling, not a case-by-case approval (round 5, item 29 (b)).
      if (c.dgsHoldApproved === true && cc.ineligibleReason === undefined) {
        if (separatedSince !== undefined && !interruptedCourse(c) && heldWithSeparatedMscse(student, c))
          return ticked(cc, `from your Notre Dame MSCSE, five years or more before the Ph.D. — the DGS and the Graduate School confirmed it counts, as you ticked on the course (Academic Code §5.5)`);
        if (interruptedCourse(c)) return ticked(cc, `taken ${forfeiture!.lengthUnknown ? 'before your readmission' : `${duringInterruption(forfeiture!, c) ? 'during' : 'before'} an interruption of five years or more`} — the DGS and the Graduate School confirmed it stands, as you ticked on the course (Academic Code §5.5)`);
      }
      if (separatedSince !== undefined && !interruptedCourse(c) && heldWithSeparatedMscse(student, c) && cc.ineligibleReason === undefined) {
        const hold = `from your Notre Dame MSCSE, which ended in ${termLabel(separatedSince)}, five years or more before you entered the Ph.D. in ${termLabel(entry)} — a separation that long may forfeit its credit (Academic Code §5.5), so it counts as Ph.D. coursework once the DGS reviews it and the Graduate School approves`;
        return {
          ...held(cc),
          ...holding(cc, hold),
          interrupted: true,
          mscseSeparated: true,
          tier: 'provisional',
          approvalPending: `${hold}${cc.approvalPending ? `; ${cc.approvalPending}` : ''}`,
        };
      }
      if (!interruptedCourse(c) || cc.ineligibleReason !== undefined) return cc;
      const hold = forfeitHold(forfeiture!, c);
      return {
        ...held(cc),
        ...holding(cc, hold),
        interrupted: true,
        tier: 'provisional',
        approvalPending: `${hold}${cc.approvalPending ? `; ${cc.approvalPending}` : ''}`,
      };
    };
    // NON-DEGREE STATUS shown on the record (DGS 2026-12-09: a course the
    // transcript shows registered in "Employee Non-Degree" status counts as
    // non-degree coursework). Academic Code §2.3: "No more than 12 credit
    // hours earned by a student while in non-degree status may be counted
    // toward a degree program." Counted provisionally inside the 12, the DGS
    // decides, as the non-degree coursework from before admission is; the
    // DGS's ruling is the course's tick (P4-ac-2 (a)).
    const withNonDegreeStatus = (cc: ClassifiedCourse): ClassifiedCourse => {
      if (c.origin !== 'nd' || c.ndNonDegreeStatus !== true || cc.ineligibleReason !== undefined) return cc;
      const nonDegree = { nonDegree: true as const, caps: cc.caps.includes('nondegree') ? cc.caps : [...cc.caps, 'nondegree' as CapId] };
      if (c.dgsHoldApproved === true && rule !== undefined) {
        return ticked({ ...cc, ...nonDegree }, `taken at Notre Dame in non-degree status — the DGS ruled it counts, as you ticked on the course; at most ${NON_DEGREE_CREDITS_MAX} such credits count (Academic Code §2.3)`);
      }
      const hold = `taken at Notre Dame in non-degree status (${termLabel(c.term)}, as your transcript shows) — at most ${NON_DEGREE_CREDITS_MAX} such credits may count toward the degree (Academic Code §2.3); the DGS decides`;
      return { ...held(cc), ...holding(cc, hold), ...nonDegree, tier: 'provisional', approvalPending: `${hold}${cc.approvalPending ? `; ${cc.approvalPending}` : ''}` };
    };
    return withSharedDegree(withNonDegreeStatus(withInterruption(withIncomplete(classifyOne(c, rule, grade, base)))));
  };
  // A course a transferred-credit total on the Notre Dame record covers
  // (nd-lump.ts, DGS 2026-12-26) carries it: recorded, nothing to send.
  const classified = settleRetakes(sorted.map(classifyEntry)).map((cc) => {
    const cover = lumps?.get(transferKey(cc.entry));
    return cover !== undefined && cc.entry.origin === 'transfer' && cc.caps.includes('transfer') && cc.ndPosting === undefined ? { ...cc, ndLump: cover } : cc;
  });
  for (const { c, at } of futureFinals) {
    const cc = classified.find((x) => x.entry === c);
    const counts = cc !== undefined && cc.pool !== 'none' && cc.superseded !== true && passesCreditFloor(c.grade) && (cc.effectiveCredits ?? c.credits) > 0;
    warnings[at] = `${courseName(c)} is dated ${termLabel(c.term)}, which is after ${termLabel(termOfDate(today!))} — ${counts ? 'it is still counted, but check the term' : 'check the term'}: a final grade for a semester that has not happened yet is usually a typo.`;
  }

  // TWO EARLIER GRADUATE PROGRAMS (policy review round 3, P3-prior-programs-3;
  // DGS 2026-10-07: option (3), "Detect the case and send it to the DGS").
  // The Academic Code (§4.6) and §5.2 state one allowance after a finished
  // program and one after an unfinished one — "A student transferring from an
  // unfinished master's program may not transfer more than six" — and nothing
  // on how two programs' allowances combine; the earlier-degrees question
  // takes one "finished?" answer. So when the courses drawing on §5.2's
  // allowance come from two programs (two universities, or an earlier Notre
  // Dame program and a school elsewhere), every such course waits for the DGS
  // rather than one answer's cap being applied to both (never guess).
  const programs = earlierTransferPrograms(classified, entry, student);
  if (programs.length < 2) return { classified, warnings, staleInProgress };
  const list = programs.length === 2 ? `${programs[0]} and ${programs[1]}` : `${programs.slice(0, -1).join(', ')} and ${programs[programs.length - 1]}`;
  return {
    classified: classified.map((cc) => {
      // Credit the Notre Dame transcript already shows as accepted stays
      // counted — it is on the record (P3-import-1) — and still names its
      // program above; only what is not yet recorded waits.
      if (!drawsOnTransferAllowance(cc) || cc.ndPosting !== undefined) return cc;
      const { approvedNote: _a, tickApproved: _t, ...rest } = cc;
      return {
        ...rest,
        twoPrograms: true as const,
        tier: 'provisional',
        // The hold, for a candidate's line too (review of the fix, 2026-10-29: it named none).
        transferHold: [`from one of ${programs.length === 2 ? 'two' : programs.length} earlier graduate programs on your record (${list}) — the DGS decides how their allowances combine`, ...(cc.transferHold !== undefined ? [cc.transferHold] : [])].join('; '),
        // The count the §5.2 card names (#59: three programs read "one of two").
        approvalPending: `from one of ${programs.length === 2 ? 'two' : programs.length} earlier graduate programs on your record (${list}) — §5.2 states a transfer allowance after a finished program and one after an unfinished one, but not how two programs’ allowances combine, so the DGS decides${cc.approvalPending ? `; ${cc.approvalPending}` : ''}`,
      };
    }),
    warnings,
    staleInProgress,
  };

  /** The retake rule's second look, once every attempt is classified:
   * (1) an attempt counted over a live retake that its own line refuses — an
   *     earlier Notre Dame program's course graded below B, or ruled not to
   *     transfer (§5.2) — earns nothing here, so the retake counts, as over a
   *     C- (it read "the Fall 2024 attempt of this course is the one counted"
   *     beside that attempt's own "not counted", and a failed retake beside
   *     it the same). An attempt waiting on the student's answer ("not
   *     counted yet") may still count, and is left counted.
   * (2) A Ph.D. retake in progress beside an earlier attempt this degree
   *     counts but §4.2's nine at Notre Dame cannot — a course from an
   *     earlier Notre Dame program, Notre Dame coursework from before
   *     admission — counts in progress toward the nine meanwhile (DGS
   *     2026-11-01, question 14: option (b)). The earlier attempt keeps
   *     counting toward the 24 and the 60 until the retake has a grade, the
   *     retake stays out of them (its credits count once), and the Notre
   *     Dame-only pass counts the retake in its place (`nineMeanwhile`) —
   *     which the MSCSE along the way reads too. Graded, the rule above
   *     decides as before. A retake still waiting for an approval of its own
   *     is left as it was. */
  function settleRetakes(first: ClassifiedCourse[]): ClassifiedCourse[] {
    const byEntry = new Map(first.map((cc) => [cc.entry, cc] as const));
    const refused = (a: CourseEntry): boolean => {
      const cc = byEntry.get(a);
      return cc !== undefined && cc.superseded !== true && cc.pool === 'none' && cc.ineligibleReason !== undefined && !/^not counted yet/.test(cc.ineligibleReason);
    };
    const again = new Set<CourseEntry>();
    // Whether a course's own dated Courses row — the one in effect in its
    // term — says it does not count toward this degree.
    const ownRowRefuses = (a: CourseEntry): boolean => {
      const r = ruleOf(a);
      return r !== undefined && (program === 'mscse' ? r.countsTowardMscse : r.countsTowardPhd) === 'no';
    };
    for (const [id, attempts] of byId) {
      const before = countedOf.get(id);
      if (before === undefined || !refused(before)) continue;
      // A retake its own dated row refuses does not replace an earlier attempt
      // its own row counts (red-team RT-072; DGS 2026-12-11, Q14 (b)): CSE
      // 50502 counts in Fall 2026 and not from Spring 2027 (DGS 2026-10-03),
      // and a Fall 2026 B- retaken in Spring 2027 lost its credit and its core
      // area to a retake that counts toward nothing. The latest earlier
      // attempt with a final passing grade under a row that counts the course
      // is the one counted — it keeps what it earned there, a D its core area
      // — and the refused retake keeps its own "not counted — the course rules
      // say …" line, set aside by nothing. A retake refused by its grade
      // alone (a C-) still replaces, as recorded (DECISIONS 2026-08-31).
      if (ownRowRefuses(before)) {
        const kept = attempts
          .filter((a) => a !== before && compareTerm(a.term, before.term) < 0 && isPassed(a.grade) && !isInProgress(a.grade) && !ownRowRefuses(a))
          .sort((a, b) => compareTerm(a.term, b.term))
          .pop();
        if (kept !== undefined) {
          countedOf.set(id, kept);
          for (const a of attempts) {
            if (a === kept || a === before || !(earnsHere(kept) || isPassed(a.grade) || isInProgress(a.grade))) supersededSet.delete(a);
            else supersededSet.add(a);
            again.add(a);
          }
          continue;
        }
      }
      const { counted, superseded } = pickAttempt(attempts, (a) => earnsHere(a) && !refused(a));
      countedOf.set(id, counted);
      const now = new Set(superseded);
      for (const a of attempts) {
        if (now.has(a)) supersededSet.add(a);
        else supersededSet.delete(a);
        // Every attempt's line names the attempt counted: all are read again.
        again.add(a);
      }
    }
    const settled = again.size === 0 ? first : first.map((cc) => (again.has(cc.entry) ? classifyEntry(cc.entry) : cc));
    if (program !== 'phd') return settled;
    const current = new Map(settled.map((cc) => [cc.entry, cc] as const));
    const meanwhile = new Map<CourseEntry, { live: ClassifiedCourse; replaces: CourseEntry }>();
    for (const [id, attempts] of byId) {
      const counted = countedOf.get(id);
      const countedCc = counted === undefined ? undefined : current.get(counted);
      if (counted === undefined || countedCc === undefined || countedCc.superseded === true) continue;
      // Taken in the program, or in the student's own Notre Dame MSCSE: it
      // counts toward the nine itself.
      if (counted.origin === 'nd' || countedCc.ndMastersCredit === true) continue;
      const retake = attempts.filter((a) => a.origin === 'nd' && isInProgress(a.grade) && supersededSet.has(a) && compareTerm(a.term, counted.term) > 0).pop();
      if (retake === undefined) continue;
      // A what-if: the retake as the attempt counted. Its warnings are not the record's.
      const said = warnings.length;
      liveRun.add(retake);
      const live = classifyEntry(retake);
      liveRun.delete(retake);
      warnings.length = said;
      if (live.pool !== 'regular' || live.tier !== 'in_progress' || live.ineligibleReason !== undefined) continue;
      meanwhile.set(retake, { live, replaces: counted });
    }
    if (meanwhile.size === 0) return settled;
    return settled.map((cc) => {
      const m = meanwhile.get(cc.entry);
      if (m === undefined) return cc;
      return {
        ...cc,
        tier: 'in_progress',
        nineMeanwhile: m,
        ineligibleReason: `in progress — will count toward the regular-course credits taken at Notre Dame (${formatCredits(m.live.effectiveCredits ?? cc.entry.credits)} cr) when passed (§4.2); until then the ${termLabel(m.replaces.term)} attempt is the one counted toward regular courses — its credits count once — and this retake replaces it once passed`,
      };
    });
  }

  /** One course, before the Incomplete and readmission overlays above. */
  function classifyOne(c: CourseEntry, rule: RuleCourse | undefined, grade: Grade, base: ClassifiedCourse): ClassifiedCourse {
    // "CSE 6xxxx" is a number the student has not finished typing, not a
    // course: it used to be counted provisionally into the 60000-level pool.
    // Warned about, and counted only once the number is complete (DGS
    // 2026-09-11). Notre Dame's numbers only (red-team RT-049, 2026-12-10):
    // another university's real numbers carry an X beside a digit ("DA 231X",
    // "COMPSCI X479.2", "COMPSCI 4X03") and are courses — unlisted, they wait
    // for the DGS; ruled in ExternalCourses, the ruling applies.
    if ((c.origin === 'nd' || isNotreDameInstitution(c.institution)) && isIncompleteCourseId(c.courseId)) {
      warnings.push(`${courseName(c)}: the course number is incomplete — finish typing it (for example CSE 60641) and the course will be counted.`);
      return { ...base, unrecognizedGrade: true, ineligibleReason: 'not counted — the course number is incomplete; complete it to have the course counted' };
    }
    if (!Number.isFinite(c.credits) || c.credits < 0) {
      warnings.push(`${courseName(c)}: credits '${String(c.credits)}' is not a number — the course is not counted. Fix the entry.`);
      return { ...base, ineligibleReason: 'not counted — the credit value is missing or not a number' };
    }
    // Zero credits is allowed — a transcript's credit-hours column can come
    // through blank, and refusing the row would lose the course — but it is
    // never silent (DGS 2026-09-11: "allow 0 credits for courses with grades,
    // but show a warning message"). Until today the line read a bare "not
    // counted", with no reason, no warning and nothing pointing at the
    // credits field. The course keeps its place in the table and earns
    // nothing, which is what 0 credits means.
    if (c.credits === 0) {
      // A course the course rules list at zero credits (credit_min =
      // credit_max = 0) is right as entered — above all the summer
      // "Independent Summer Research" section every stipend-funded student
      // registers for (Academic Code §3.6: "must register for their
      // program's zero-credit 'Independent Summer Research' section"). No
      // warning, nothing to correct (policy review 2026-10-04, P2-ac-1-3-15).
      if (rule !== undefined && rule.creditMax === 0 && (rule.creditMin ?? 0) === 0) {
        return {
          ...base,
          ineligibleReason:
            c.term.season === 'summer'
              ? 'zero-credit summer registration (Academic Code §3.6) — counts toward nothing, as expected'
              : 'a zero-credit course in the course rules — counts toward nothing, as expected',
        };
      }
      warnings.push(`${courseName(c)} is entered with 0 credits, so it counts toward nothing. Check the credit hours on your transcript and correct the row.`);
      return { ...base, ineligibleReason: 'not counted — entered with 0 credits; check the credit hours on your transcript' };
    }

    if (supersededSet.has(c) && !liveRun.has(c)) {
      const countedAttempt = countedOf.get(retakeKeyOf(c)) ?? byId.get(retakeKeyOf(c))?.find((a) => !supersededSet.has(a));
      const countedIsLater = countedAttempt && compareTerm(countedAttempt.term, c.term) > 0;
      return {
        ...base,
        superseded: true,
        // When the counted attempt is in ANOTHER term, naming that term says
        // which row survived. When it is in the SAME term — what a course
        // typed by hand and then imported again produces — naming the term
        // identifies neither row, so say what actually happened instead
        // (2026-09-11).
        ineligibleReason: countedIsLater && isInProgress(countedAttempt.grade) && c.dgsHoldApproved !== true && interruptedCourse(c)
          ? // Held by a readmission, set aside for the live retake (DGS 2026-10-30, question 3).
            `not counted — the ${termLabel(countedAttempt.term)} retake counts instead: this attempt was taken ${forfeiture!.fromTranscript ? `before your return in ${termLabel(forfeiture!.term)} after five years or more away` : `before your readmission (${termLabel(forfeiture!.term)})`}, so its credit is held (Academic Code §5.5); if the retake is not passed, the DGS is asked about this attempt`
          : countedIsLater
          ? `superseded by the ${termLabel(countedAttempt.term)} retake — its credits count once${program === 'phd' && rule?.categoryGroups && rule.categoryGroups.length > 0 ? ', and for the category specialization the retake grade replaces this one (§4.4.2)' : ''}`
          : countedAttempt && compareTerm(countedAttempt.term, c.term) === 0
            ? `entered twice for ${termLabel(c.term)} — its credits count once, so this duplicate row counts nothing. Remove it if it is not a second registration`
            : `its credits count once — the ${countedAttempt ? termLabel(countedAttempt.term) : 'other'} attempt of this course is the one counted`,
      };
    }

    // DGS decision 2026-08-31: a failed course (F/U) earns no credit at all.
    if (grade === 'F' || grade === 'U') {
      return { ...base, ineligibleReason: 'failed — earns no credit (DGS decision 2026-08-31)' };
    }

    const twin = pairedBlocks.get(c);
    if (twin) {
      return {
        ...base,
        superseded: true,
        ineligibleReason: `not counted here — the same course as ${courseName(twin)} from your ${twin.institution ?? 'other'} transcript, where its acceptance on your Notre Dame record is counted once`,
      };
    }
    if (c.origin === 'transfer') return classifyTransfer(env, c, rule, base);

    const level = levelOf(c, rule);
    const isCse = deptOf(c.courseId) === 'CSE';

    if (!rule) {
      if (!isCse) {
        // Free-text non-CSE course (decision Q6): the level floors
        // (`unlistedNonCseFloor`). They refuse the credit only: §4.4.1 has no
        // level or department rule (DECISIONS 2026-09-09), so the course stays
        // unknown — a core-area title goes to the DGS for the core area, as an
        // unlisted CSE course below 60000 does (red-team RT-267, 2026-12-10);
        // the review request asks nothing about a course that cannot earn one
        // (review.ts).
        const floor = unlistedNonCseFloor(c.courseId, program);
        if (floor !== undefined) return { ...base, unknown: true, ineligibleReason: floor };
        // Not in the Courses tab: no tick can settle it (DGS 2026-09-27) —
        // the review request takes it to the DGS, who enters it in the sheet.
        return {
          ...base,
          pool: 'regular',
          caps: ['noncse'],
          tier: tierFor(grade, true),
          // Not in the Courses tab, same as an unlisted CSE course below
          // (2026-09-09). §4.4.1 core knowledge reads this flag to offer the
          // DGS a course whose TITLE names a core area, and it was set only on
          // the CSE branch — so "EE 60566 Advanced Computer Architecture"
          // could never become a core-knowledge candidate while the same
          // course from another university, and an unlisted CSE course, both
          // could. §4.4.1 puts no department limit on the course.
          unknown: true,
          approvalPending: `${Number.isNaN(level) ? UNREAD_NUMBER : ''}not in the course rules yet — send the review request so the DGS can enter it; a course from outside CSE also needs your advisor’s approval (${program === 'mscse' ? '§3.2' : '§4.2'})`,
        };
      }
      // Unknown CSE course: never silently counted or rejected (CLAUDE.md).
      // A 50000-level course the sheet does not list stays out (decision Q19):
      // the 2026-09-09 rule that lets a 50000-level course count inside §4.2's
      // six-credit cap is about a course the DGS has PERMITTED in the sheet,
      // and an unlisted one carries no such permission.
      // `unknown` is the KNOWLEDGE-side flag, not the credit-side one (red-team
      // 2026-09-13): §4.4.1 core knowledge reads it to offer the DGS a course
      // whose TITLE names a core area, and §4.4.1 has no level rule at all
      // ("either at Notre Dame or at their previous institution"). These two
      // level branches earn no CREDIT, which is what their reason says — but
      // they are still unlisted courses, so leaving the flag off made an
      // unlisted CSE 50999 "Operating Systems Foundations" invisible to the
      // core row while the same title at 60000 or 40000 was offered for review.
      // The degree's own section (DGS 2026-09-11: no §4 on the MSCSE tab):
      // §3.6.1 says CSE 50xxx courses "do not count toward the MSCSE degree
      // requirements"; §4.2's six credits are the Ph.D.'s (policy review 2026-10-03).
      // On the MSCSE tab no listing can make it count (§3.6.1's own guard,
      // DGS 2026-10-03, P1-levels-grades-credits-4), so the line says what
      // the listed course's line says instead of "counts only if listed"
      // (second reconciliation pass, 2026-10-03).
      if (level === 5) {
        return {
          ...base,
          unknown: true,
          ineligibleReason:
            program === 'mscse'
              ? 'not counted — a 50000-level CSE course is preparatory and does not count toward the MSCSE, whatever the course rules say (§3.6.1)'
              : 'not counted — a 50000-level course counts only if the DGS has listed it in the course rules (§4.2)',
        };
      }
      // No course below the 40000 level earns graduate credit (red-team F8,
      // DGS 2026-09-12): §3.2/§4.2 reach down only to "the 40000 level", and
      // an unlisted CSE 30124 or CSE 10101 used to fall through as
      // "counted provisionally". A number the pattern cannot read (NaN) is
      // still an unknown course, not a refused one.
      if (level < 4) {
        // The Graduate School's rule (Academic Code §4.1), as the two listed-row
        // refusals say — P1-page-text-engine-16 left this unlisted one behind
        // (second reconciliation pass, 2026-10-03).
        return { ...base, unknown: true, ineligibleReason: 'not counted — below the 40000 level; no course under 40000 earns graduate credit (Academic Code §4.1)' };
      }
      const caps: CapId[] = level === 4 ? ['fourk'] : [];
      return {
        ...base,
        pool: 'regular',
        caps,
        tier: 'provisional',
        unknown: true,
        approvalPending: `${Number.isNaN(level) ? UNREAD_NUMBER : ''}not in the course rules yet — send the review request so the DGS can enter it`,
      };
    }

    const counts = program === 'mscse' ? rule.countsTowardMscse : rule.countsTowardPhd;
    const programName = program === 'mscse' ? 'MSCSE' : 'Ph.D.';
    if (counts === 'no') {
      return { ...base, ineligibleReason: `the course rules say it does not count toward the ${programName}` };
    }
    // Below the 40000 level nothing earns graduate credit, whatever the verdict
    // cell says (Academic Code §4.1; policy review 2026-10-03 — the guard above
    // covered unlisted courses only, so a level-3 row flipped to `yes` would
    // have counted as a full regular course).
    if (level < 4) {
      return { ...base, ineligibleReason: 'not counted — below the 40000 level; no course under 40000 earns graduate credit (Academic Code §4.1)' };
    }
    // A sheet-listed dgs_approval course is cleared by the matching attestation:
    // BELOW the 60000 level → the "courses below the 60000 level" checkbox;
    // non-CSE → the non-CSE checkbox. A CSE course at 60000 or above flagged
    // dgs_approval has no checkbox — it stays provisional and the approvals
    // row explains.
    //
    // The checkbox covered level 4 alone until 2026-09-09, when the DGS put
    // 40000- and 50000-level courses under one six-credit cap. The cap moved
    // and this did not, so the one bridge course the sheet permits for a Ph.D.
    // (CSE 50502, `dgs_approval`) could never be cleared: it stayed amber and
    // stayed in the review request whatever the student ticked.
    const approvalPending = approvalStatus(counts, c.dgsApproved === true);
    const tier = tierFor(grade, approvalPending !== undefined);

    if (program === 'mscse' && isMsProjectCourse(c.courseId)) {
      const projectTick = c.dgsApproved === true && approvalPending === undefined && approvalStatus(counts, false) !== undefined;
      return { ...base, pool: 'project', caps: [], tier, approvalPending, ...(projectTick ? { tickApproved: true as const } : {}) };
    }

    // Below the 60000 level (DGS 2026-09-09, superseding decision Q19): a
    // 40000- or 50000-level course counts only while the rules sheet says it
    // may, and even then only within §4.2's six-credit cap — "the pre-approval
    // only means they are pre-approved to count toward the Ph.D.; they are
    // still subject to all other constraints". Both levels draw on the SAME six
    // credits — and so does every course TYPE at those levels (Academic Code
    // §4.1 caps "40000 – 59999" as such; DGS 2026-10-03): a research or
    // independent-study row at the 40000 level used to escape the allowance.
    // §3.6.1's own guard for the MSCSE (DGS 2026-10-03, P1-levels-grades-credits-4):
    // "CSE 50xxx courses are preparatory and do not count toward the MSCSE
    // degree requirements in §3.1–3.5" — refused whatever the verdict cell
    // says, so a future sheet edit cannot contradict the handbook (every live
    // 5xxxx row says `no` for the MSCSE today). The Ph.D. is untouched: the
    // sheet decides there, course by course (DGS 2026-09-03).
    if (program === 'mscse' && level === 5 && isCse) {
      return { ...base, ineligibleReason: 'not counted — a 50000-level CSE course is preparatory and does not count toward the MSCSE, whatever the course rules say (§3.6.1)' };
    }
    const belowSixty = level === 4 || level === 5;
    if (belowSixty && !isCse) {
      return {
        ...base,
        ineligibleReason: `not counted — non-CSE ${level}0000-level courses do not count (${program === 'mscse' ? '§3.2' : '§4.2'})`,
      };
    }
    // A `yes` is the pre-approval on both tabs (DGS 2026-10-03); the allowance
    // below still limits it.
    const pending = approvalPending;
    const levelTier = belowSixty ? tierFor(grade, pending !== undefined) : tier;
    // Would the course wait WITHOUT the tick? Then the tick settled it, and
    // the line says so (P1-levels-grades-credits-30, 2026-10-03).
    const tickApproved = c.dgsApproved === true && pending === undefined && approvalStatus(counts, false) !== undefined;
    // §3.2 (September 2026) caps non-CSE credit at nine toward the 30 as well
    // as the 24 — so for the MSCSE a non-CSE seminar or research credit draws
    // the same nine (DGS 2026-10-03). §4.2 scopes the Ph.D.'s nine to "the
    // course requirement", which only regular courses feed.
    const nonCse: CapId[] = !isCse && (program === 'mscse' || rule.courseType === 'regular') ? ['noncse'] : [];
    const caps: CapId[] = [...(belowSixty ? (['fourk'] as CapId[]) : []), ...nonCse];
    const shaped = (pool: Pool): ClassifiedCourse => ({ ...base, pool, caps, tier: levelTier, ...(pending !== undefined ? { approvalPending: pending } : {}), ...(tickApproved ? { tickApproved: true as const } : {}) });
    switch (rule.courseType) {
      case 'regular':
        return shaped('regular');
      case 'project':
        // §3.2 names the project courses by number (the MSCSE's are caught
        // above), and the Ph.D. has no project requirement (#37).
        return shaped('total_only');
      case 'seminar':
        return shaped('seminar');
      case 'research':
      case 'independent':
        return shaped('total_only');
    }
  }
}

/** The record-wide facts classify() reads for every course from before the
 * program — computed once per audit, handed to the two branches below. */
interface ClassifyEnv {
  rules: Rules;
  student: Student;
  program: Program;
  /** The entry term, normalized (a summer entry reads as the following fall). */
  entry: Term;
  transferFloor: string | undefined;
  windowYears: number | undefined;
  cseSubjectCodes: string[] | undefined;
  bsShared: ReadonlySet<CourseEntry>;
  /** Today's date, when the caller has one (audit() does; review.ts does not). */
  today: string | undefined;
  /** The acceptance on the Notre Dame record a transfer course carries, its
   * own or its paired block row's (P3-import-1; see nd-posting.ts). */
  posting: (c: CourseEntry) => NdPosting | undefined;
  /** The counted transfer courses a Notre Dame record's transferred-credit
   * total covers, by transferKey (nd-lump.ts) — given by audit() after its
   * first allocation; absent elsewhere. */
  lumps: ReadonlyMap<string, NdLumpCover> | undefined;
}

/** A course from before the program (origin 'transfer'): §5.2 transfer credit,
 * a Notre Dame course taken as an undergraduate, or an undergraduate course
 * from elsewhere that can only demonstrate §4.4.1 core knowledge. The body of
 * classify()'s transfer branch, moved out whole so the map
 * callback reads in one screen; nothing in it changed. */

/** Why the course rules cannot place a course from another university inside
 * or outside CSE for the degree's nine-credit non-CSE allowance (§3.2/§4.2),
 * in the sheet's words since DGS 2026-12-07 (the `is_cse override`
 * checkbox): no tick on its ExternalCourses row, or no row yet; and a code
 * list that cannot tell — none in the Parameters tab, or no course number to
 * read a subject from. */
function cseUnplacedReason(courseId: string, listed: boolean, cseSubjectCodes: string[] | undefined, program: Program, nonCseMax: number | undefined): string {
  const box = listed ? 'its is_cse override box is not ticked' : 'it has no ExternalCourses row yet';
  const list = cseSubjectCodes === undefined || !hasNoCourseId(courseId) ? 'the Parameters tab has no cse_subject_codes list' : 'with no course number, the cse_subject_codes list cannot tell';
  return `the course rules do not say whether this is a CSE course (${box}, and ${list}) — ${program === 'mscse' ? '§3.2' : '§4.2'}’s ${countWord(nonCseMax, 9)}-credit non-CSE allowance depends on it; the DGS decides`;
}
/** The degree's non-CSE allowance, as its cap row reads it (red-team RT-141). */
function nonCseMaxOf(rules: Rules, program: Program): number | undefined {
  return rules.parameters.number(program === 'mscse' ? 'ms_noncse_credits_max' : 'phd_noncse_6xxxx_credits_max');
}
function classifyTransfer(env: ClassifyEnv, c: CourseEntry, rule: RuleCourse | undefined, base: ClassifiedCourse): ClassifiedCourse {
  const { rules, student, program, entry, transferFloor, windowYears, cseSubjectCodes } = env;
  const grade = c.grade;
  // The DGS's ExternalCourses ruling, when one exists. Attached to every
  // return path so §4.4.1 core knowledge sees it even when no credit counts.
  const external = externalRuling(rules.external, c);
  // Set once per university in the sheet's Universities tab (DGS 2026-10-10;
  // a cell on every ExternalCourses row until then); applies to every course
  // from it. The DGS's row for the university decides the credit system;
  // failing that, what the transcript itself announced at import (2026-09-11).
  const sheetCreditSystem = universityCreditSystem(rules.universityCreditSystems, c.institution);
  const creditSystem = sheetCreditSystem ?? c.creditSystem;
  // The DGS's own factor for the university's credits (DGS 2026-12-05:
  // "multiply 6 to the credit hours", for a transcript that prints a one-term
  // course as 0.5) — the Universities tab's credit_factor. It decides over
  // whatever the transcript announced; the parser refuses it beside a quarter
  // or trimester credit_system.
  const dgsFactor = universityCreditFactor(rules.universities, c.institution);
  // §5.2 pro-rata: the Graduate School's factors, in code (DGS 2026-10-04).
  const conversionFactor = dgsFactor ?? creditSystemFactor(creditSystem);
  // The table that turns the transcript's printed mark into a letter (DGS
  // 2026-12-05, the Universities tab's grade_scale): the import filled the
  // letter in from it; the line says so, or that the letter differs. A course
  // taken as a graduate student reads by the university's graduate table
  // when it has one (DGS 2026-12-07), as the import read it.
  const scaleGrade = c.transcriptMark !== undefined ? gradeFromScale(universityGradeScale(rules.universities, c.institution, c.degreeLevel === 'bachelors' ? 'undergraduate' : 'graduate'), c.transcriptMark) : undefined;
  // The course's Notre Dame credits for display, whatever its level (DGS
  // 2026-12-05): the same figure the graduate path counts.
  const ndEquivalent = ndEquivalentCredits(c.credits, external, conversionFactor);
  const ndEquivalentHow =
    external?.ndCredits !== undefined
      ? 'the DGS’s value for this course'
      : dgsFactor !== undefined
        ? `× ${formatCredits(dgsFactor)}, the DGS’s conversion for this university`
        : conversionFactor !== undefined
          ? `${creditSystem ?? 'quarter'} hours × ${creditSystemFactorLabel(conversionFactor)}`
          : undefined;
  const extBase: ClassifiedCourse = {
    ...base,
    external,
    ...(ndEquivalent !== undefined && Math.abs(ndEquivalent - c.credits) > 1e-9 ? { ndEquivalent, ...(ndEquivalentHow !== undefined ? { ndEquivalentHow } : {}) } : {}),
    ...(scaleGrade !== undefined ? { scaleGrade } : {}),
  };
  // Prior NOTRE DAME coursework (2026-09-05 — an earlier Notre Dame degree
  // on a combined transcript): the Courses tab already says which §4.4.1
  // core area a Notre Dame course covers, whenever it was taken, so no
  // ExternalCourses ruling is needed for that part. Transfer credit still
  // follows §5.2 like any other prior graduate course.
  const ndCoreArea = isNotreDameInstitution(c.institution) ? rule?.coreArea : undefined;
  const areaName = (code: string) => rules.coreAreas.find((a) => a.code === code)?.name ?? code;
  // §5.2 criterion 2: transfers must be "graduate courses … [taken with]
  // graduate student status" — Bachelor's coursework can never transfer.
  // §4.4.1 core knowledge has no such restriction, so the course stays
  // visible to the core check (coreRows reads classified regardless).
  // The per-course line leads with the ONE thing an undergraduate course
  // can do — demonstrate a core-knowledge area (DGS request 2026-09-04;
  // shortened 2026-09-06 so it did not repeat "no transfer credit").
  // DGS 2026-09-07 restores that half, with its REASON: the bar is the
  // student's status when they took the course, not the course's level, so
  // a graduate-numbered course taken before the bachelor's says so on its
  // own line rather than leaving it to the group heading.
  // A row whose satisfies_core_area is blank has not decided the core area
  // (DGS 2026-09-06: `none` decides "no"), so the title still suggests one —
  // the review request asks the DGS about it (credit-transfer review
  // 2026-10-28, #49).
  // A LISTED Notre Dame course is decided by its Courses row, a blank
  // core_area included — no core area (red-team RT-257, 2026-12-10;
  // DECISIONS 2026-09-05, 2026-09-13): only an unlisted one is suggested.
  const listedNd = isNotreDameInstitution(c.institution) && rule !== undefined;
  // What an earlier Notre Dame course IS — its Courses row's reading, or, for a
  // course the tab does not list, the level floors. Read once, before any of the
  // branches below, so none can leave the floors out: the last of them (§5.2
  // credit from an earlier Notre Dame graduate program) read a listed course
  // only until 2026-12-29, so an unlisted EE 40453 of that program waited for
  // the DGS as possible credit, or counted on an ExternalCourses `yes` (DGS:
  // "For 40xxx courses, only those from CSE department may count towards MSCSE";
  // §3.2 and §4.2 admit credit from outside CSE only "at the 60000 level or
  // higher").
  const ndShape = !isNotreDameInstitution(c.institution)
    ? undefined
    : rule !== undefined
      ? priorNdShape(c.courseId, rule, program, c.dgsApproved === true)
      : unlistedPriorNdShape(c.courseId, levelOf(c, rule), program);
  const suggested = (external === undefined || external.satisfiesCoreArea === undefined) && ndCoreArea === undefined && !listedNd ? coreTitleSuggestion(c.title) : undefined;
  // §4.4.1 core knowledge and §4.4.2 specialization are the Ph.D.
  // qualifying examination's, and the MSCSE has no qualifier at all — so
  // an MSCSE student is told nothing about either (DGS 2026-09-11:
  // "anything related to them should not be shown to current MSCSE
  // students"). The note is the one place a core area reached a course
  // line, and it is empty for them.
  const qualifierApplies = program === 'phd';
  // A DGS-confirmed core area is said on the line itself (2026-09-06 —
  // the separate "What the DGS's rules say" block is gone).
  const coreNote = !qualifierApplies
    ? ''
    : external?.satisfiesCoreArea
      ? `; satisfies the ${areaName(external.satisfiesCoreArea)} core-knowledge requirement (§4.4.1) — confirmed by the DGS`
      : ndCoreArea
        ? `; satisfies the ${areaName(ndCoreArea)} core-knowledge requirement (§4.4.1) per the course rules`
        : suggested
          ? `; may still satisfy the ${suggested} core-knowledge requirement (§4.4.1) after DGS review`
          : '';
  // NOTRE DAME COURSEWORK TAKEN AS AN UNDERGRADUATE — the Graduate School's
  // answer, through the DGS (2026-09-10, evening), which settles the
  // question §5.2 criterion 2 raised and goes well past it:
  //
  //   "Any 60000-level and above coursework taken as an undergraduate, not
  //   being used to fulfill undergraduate degree requirements can be used
  //   to satisfy both the master's and the PhD. Notably, such credits are
  //   counted towards the PhD, even those above and beyond the usual 24
  //   allowed for transfer. The only hard constraint is that the same
  //   course's credits cannot count towards three degrees (BS, MSCSE, PhD)
  //   at the same time. … up to two 40000-level courses taken by ND
  //   undergraduates can count towards both BS and MSCSE. … up to 6 credits
  //   from 40xxx courses can count towards PhD."
  //
  // So this coursework is NOT §5.2 transfer credit at all — it never
  // touches the transfer cap. A 6xxxx course counts in full whether or not
  // the B.S. used it (DGS 2026-09-10: uncapped); a course below the 60000
  // level counts inside §4.2's own six-credit allowance, the same six a
  // course taken in the program would use. The one bar is a course already
  // spent on two degrees.
  const awardedTerm = student.bachelorsAwarded;
  // Only coursework that could actually count comes down this path. A
  // 20000-level course, or a non-CSE course below the 60000 level, counts
  // nothing at any answer, so it keeps the line it has always had — which
  // leads with the one thing it CAN do, demonstrate a §4.4.1 core area,
  // and tells the student to send the review request.
  const undergradLevel = levelOf(c, rule);
  if (ndUndergraduateCounting(c, rule, awardedTerm)) {
    // Whatever it earns, it is never §5.2 transfer credit (2026-09-22: an
    // unanswered course used to sit on the transfer row as a "transfer" with
    // nothing to count, and once no real transfer was left the row read Met).
    return { ...classifyPriorNdUndergraduate(env, { c, rule, extBase, coreNote, awardedTerm, undergradLevel }), notTransferCredit: true };
  }
  /** A Notre Dame course from before the program that the DGS rules on: in
   * non-degree status, before admission, or after the Notre Dame MSCSE's award.
   * It is never §5.2 transfer credit, its Courses row (or, unlisted, its level)
   * says what it may count as, and it counts provisionally until the ruling,
   * which the course's own tick records (P4-ac-2 (a)) — a course not in the
   * course rules has no tick: the DGS enters its row first. The four branches
   * below wrote this out one by one until 2026-12-24; they differ only in what
   * they pass: the facts for the review request, the allowance the course
   * draws on, and the sentence once ruled on and while it waits. */
  const heldForRuling = (
    facts: Pick<ClassifiedCourse, 'notTransferCredit' | 'nonDegree' | 'ndBeforeAdmission' | 'afterNdMastersAward'>,
    allowance: CapId[],
    ruled: string,
    waiting: string,
  ): ClassifiedCourse => {
    const unlisted = rule === undefined ? { unknown: true as const } : {};
    const shape = ndShape;
    if (shape && 'ineligibleReason' in shape) return { ...extBase, ...unlisted, ...facts, ineligibleReason: `${shape.ineligibleReason}${coreNote}` };
    const pool = shape?.pool ?? 'regular';
    const caps = [...allowance, ...(shape?.caps ?? [])];
    if (c.dgsHoldApproved === true && rule !== undefined) {
      // A course still in progress stays in progress once ruled on (round 5, item 6).
      return { ...extBase, ...facts, dgsHoldTicked: true, reviewed: true, pool, caps, tier: tierFor(c.grade, false), approvedNote: `${ruled}${coreNote}` };
    }
    if (rule === undefined && deptOf(c.courseId) !== 'CSE') caps.push('noncse');
    const next = rule === undefined ? '; not in the course rules yet — send the review request so the DGS can enter it' : shape?.approvalPending ? `; ${shape.approvalPending}` : '';
    return { ...extBase, ...facts, reviewed: rule !== undefined, ...unlisted, pool, caps, tier: 'provisional', approvalPending: `${waiting}${next}${coreNote}` };
  };
  // A NOTRE DAME graduate course dated before the entry term, for a student
  // whose record shows no prior graduate program (red-team F7, 2026-09-12):
  // §5.2 governs another university's work or another Notre Dame program,
  // and neither is on this record — nearly always the entry term is wrong
  // (it defaults to the coming fall). No transfer row is opened; the line
  // says what to check. §4.4.1/§4.4.2 still see the course (any ND course
  // does, 2026-09-11).
  if (isNotreDameInstitution(c.institution) && c.degreeLevel !== 'bachelors' && student.priorMs === 'none' && student.ndMasters === undefined) {
    // (student.priorMs / student.ndMasters are the record's own facts, not the program.)
    // A Notre Dame bachelor's with no award term yet: the course may be
    // coursework from before the bachelor's — a 4+1's graduate course, which
    // counts toward the MSCSE (DGS 2026-10-07, P3-fourplusone-1), or toward
    // the Ph.D. unless the bachelor's used it (Graduate School, 2026-09-10) —
    // and only the award term tells, so the line asks for it, on either
    // program and before any non-degree reading (credit-transfer review
    // 2026-10-28, #43: on the Ph.D. it was refused as dated before the entry
    // term). It still counts for nothing until then (UI review, 2026-10-08).
    const ndBachelor = student.background?.bachelors === 'nd-cse' || student.background?.bachelors === 'nd-other';
    if (student.bachelorsAwarded === undefined && (program === 'mscse' ? student.integratedBsMs === true : ndBachelor)) {
      return {
        ...extBase,
        notTransferCredit: true,
        ineligibleReason:
          program === 'mscse'
            ? `not counted yet — set the semester your bachelor’s degree was awarded, under Your standing: a 4+1 student’s graduate courses from before the bachelor’s count toward the MSCSE (§3.5), and this page cannot tell which courses those are until it knows when you graduated${coreNote}`
            : `not counted yet — set the semester your bachelor’s degree was awarded, under Your standing: Notre Dame coursework from before the bachelor’s that the bachelor’s did not use can count toward the Ph.D. (the Graduate School’s answer, 2026-09-10), and this page cannot tell which courses those are until it knows when you graduated${coreNote}`,
      };
    }
    // NON-DEGREE STATUS (Academic Code §2.3, policy review 2026-10-03): "No
    // more than 12 credit hours earned by a student while in non-degree status
    // may be counted toward a degree program." The question is asked only when
    // such courses exist (DGS: "ask the question only when such courses are
    // detected based on the admission term"); answered yes, each course counts
    // provisionally inside the 12 and goes to the DGS.
    if (student.ndNonDegree === true) {
      return heldForRuling(
        { notTransferCredit: true, nonDegree: true },
        ['nondegree'],
        `taken at Notre Dame as a non-degree student before you were admitted — the DGS ruled it counts, as you ticked on the course; at most ${NON_DEGREE_CREDITS_MAX} such credits count (Academic Code §2.3)`,
        `taken at Notre Dame as a non-degree student before you were admitted — at most ${NON_DEGREE_CREDITS_MAX} such credits may count toward the degree (Academic Code §2.3); the DGS decides`,
      );
    }
    return {
      ...extBase,
      notTransferCredit: true,
      ineligibleReason: `not counted — dated before your entry term (${termLabel(entry)}) with no earlier graduate program on your record, so it is not §5.2 transfer credit either. To fix: check the entry term under Your standing (it starts out as the coming fall), or change your earlier degrees there; if you took it as a non-degree student before you were admitted, say so under Your standing — up to ${NON_DEGREE_CREDITS_MAX} such credits may count (Academic Code §2.3)${coreNote}`,
    };
  }
  // A NOTRE DAME graduate course dated before the entry term on a record
  // whose earlier graduate program was at ANOTHER university (policy review
  // round 3, P3-dh-3.14-3.20-3; DGS 2026-10-06: "apply the handling with
  // (c). When this really happens, I will need to ask the graduate school how
  // to handle this."). It is not credit from an earlier Notre Dame program,
  // so §5.2's 6 / 24 do not meter it; it may be non-degree coursework, where
  // "No more than 12 credit hours earned by a student while in non-degree
  // status at Notre Dame may be counted toward a degree program" (DGS
  // Handbook §3.14; Academic Code §2.3). Option (c): the non-degree question
  // stays narrowed to records with no earlier program (2026-10-03, item 13);
  // this course waits for the DGS, counted provisionally, with no transfer
  // projection, and the review request names the twelve. A transfer from the
  // Notre Dame MSCSE whose student also held or started a degree elsewhere is
  // the same record (P3-prior-programs-2; DGS 2026-10-07: option (a)).
  const earlierElsewhere = student.background?.graduate === 'elsewhere' || (student.background?.graduate === 'nd-mscse-transfer' && student.background.alsoElsewhere === true);
  if (isNotreDameInstitution(c.institution) && c.degreeLevel !== 'bachelors' && student.ndMasters === undefined && earlierElsewhere) {
    // The DGS rules after asking the Graduate School, as he said he would (2026-10-06).
    return heldForRuling(
      { notTransferCredit: true, ndBeforeAdmission: true },
      [],
      `taken at Notre Dame before you were admitted — the DGS ruled it counts, as you ticked on the course (Academic Code §2.3)`,
      `taken at Notre Dame before you were admitted, while your earlier graduate program was at another university — not credit from an earlier Notre Dame program; if you took it as a non-degree student, at most ${NON_DEGREE_CREDITS_MAX} such credits may count (Academic Code §2.3); the DGS decides, with the Graduate School`,
    );
  }
  // A row of the Notre Dame record's transfer-credit block (P3-import-1): its
  // acceptance, the record it sits on, and the term it was recorded.
  const posting = env.posting(c);
  // (b): credit on the UNDERGRADUATE record of a combined transcript — AP,
  // College Board or community-college credit the University accepted for the
  // bachelor's — is undergraduate coursework, never graduate transfer credit.
  // …but credit the Notre Dame record shows as accepted GRADUATE transfer
  // credit is that, whichever transcript row it rides on: a twin from the
  // bachelor's record (a graduate course taken in the undergraduate years)
  // counts as posted, not "taken as an undergraduate" (credit-transfer review
  // 2026-10-28, #47 — it vanished while the block row's line said it was
  // counted on that twin).
  if ((c.degreeLevel === 'bachelors' && posting?.level !== 'graduate') || posting?.level === 'undergraduate') {
    const confirmedArea = external?.satisfiesCoreArea ? areaName(external.satisfiesCoreArea) : undefined;
    // A `none` in the sheet is the DGS's decision: no title suggestion after it
    // (credit-transfer review 2026-10-28, #48); a blank cell is still open.
    const suggested = external?.satisfiesCoreArea === null ? undefined : coreTitleSuggestion(c.title);
    // Two different reasons (DGS 2026-09-22). Another university's course:
    // the student's STATUS at the time — §5.2 needs graduate student status
    // (DGS 2026-09-07). A Notre Dame course reaches this branch only because
    // its LEVEL cannot count (undergradLevelEligible): Notre Dame coursework
    // is never §5.2 transfer credit (Graduate School, 2026-09-10), so "no
    // transfer credit" named the wrong rule for it.
    const nd = isNotreDameInstitution(c.institution);
    // On the MSCSE no CSE 50000-level course counts, whatever the course rules
    // say (§3.6.1; DGS 2026-10-03, P1-levels-grades-credits-4), so its sentence
    // names none (red-team RT-269, 2026-12-10); the Ph.D.'s is as decided
    // (2026-09-22).
    const levelReason =
      program === 'mscse'
        ? `${undergradLevel}0000-level — only CSE 40000-level courses (up to 6 credits, with approval) and 60000-level courses can count (§3.2, §3.6.1; Academic Code §4.1)`
        : `${undergradLevel}0000-level — only CSE 40000-level courses (up to 6 credits, with approval), 50000-level CSE courses listed in the course rules and 60000-level courses can count (§4.2; Academic Code §4.1)`;
    // The credit verdict FIRST, the core clause after "; " (DGS 2026-09-29:
    // "the credit should be a cross with a note that no transfer credit for
    // courses taken as an undergrad") — the shape buildExplanation() splits
    // into a red credit line and a qualifier line of its own. Until then the
    // core clause led the line, the wrapper left it there, and the same clause
    // showed twice under a green tick once every in-program course got a
    // qualifier line from its feeds (2026-09-28).
    // A number that cannot be read has no level to refuse (red-team RT-047):
    // the line said "at the NaN0000-level". Hand-typed only — an import
    // always reads five digits.
    const credit = nd
      ? Number.isNaN(undergradLevel)
        ? 'not counted yet — the course number could not be read, so this page cannot tell whether its level can count; check it (a Notre Dame course number has five digits)'
        : `not counted — not eligible for degree credit at the ${levelReason}`
      : posting?.level === 'undergraduate'
        ? `not counted — undergraduate credit on your Notre Dame bachelor’s record, accepted for the bachelor’s degree, not as graduate transfer credit (§5.2)`
        : `not counted — taken as an undergraduate (§5.2)`; // the group's intro says such courses bring no transfer credit (UI review, 2026-10-08)
    // For an MSCSE student there is no §4.4.1 to demonstrate: an
    // undergraduate course from another university can do nothing here,
    // and saying so once is the whole line (DGS 2026-09-11).
    if (!qualifierApplies) return { ...extBase, ineligibleReason: credit };
    return {
      ...extBase,
      ineligibleReason: confirmedArea
        ? `${credit}; satisfies the ${confirmedArea} core-knowledge requirement (§4.4.1) — confirmed by the DGS`
        : ndCoreArea
          ? `${credit}; satisfies the ${areaName(ndCoreArea)} core-knowledge requirement (§4.4.1) — a Notre Dame course listed in the course rules`
          : suggested
            ? `${credit}; may still satisfy the ${suggested} core-knowledge requirement (§4.4.1) once the DGS reviews it`
            : `${credit}; not relevant to the core knowledge requirement (§4.4.1)`,
    };
  }
  if (posting !== undefined) {
    // A block row that names Notre Dame itself keeps Notre Dame's floors too.
    if (ndShape && 'ineligibleReason' in ndShape) return { ...extBase, ...(rule === undefined ? { unknown: true as const } : {}), ineligibleReason: `${ndShape.ineligibleReason}${coreNote}` };
    return classifyPosted(env, c, extBase, posting, coreNote);
  }
  // A NOTRE DAME course from before the entry term that the transcript shows
  // in NON-DEGREE STATUS (DGS 2026-12-09: "Yes, non-degree" — such a course
  // "counts as non-degree coursework, whenever it was taken"). Academic Code
  // §2.3: "No more than 12 credit hours earned by a student while in
  // non-degree status may be counted toward a degree program." Counted
  // provisionally inside the twelve, the DGS decides — as the same course
  // after admission is (withNonDegreeStatus) — never as the MSCSE's own
  // coursework, counted in full (red-team RT-045). The DGS's ruling is the
  // course's tick (P4-ac-2 (a)).
  if (isNotreDameInstitution(c.institution) && c.ndNonDegreeStatus === true) {
    return heldForRuling(
      { notTransferCredit: true, nonDegree: true },
      ['nondegree'],
      `taken at Notre Dame in non-degree status — the DGS ruled it counts, as you ticked on the course; at most ${NON_DEGREE_CREDITS_MAX} such credits count (Academic Code §2.3)`,
      `taken at Notre Dame in non-degree status (${termLabel(c.term)}, as your transcript shows) — at most ${NON_DEGREE_CREDITS_MAX} such credits may count toward the degree (Academic Code §2.3); the DGS decides`,
    );
  }
  // A NOTRE DAME course dated after the student's Notre Dame MSCSE was
  // awarded and before the Ph.D. (DGS 2026-10-31, question 7 of the
  // credit-transfer review): the MSCSE ended with its award — after the
  // conferral "the student wasn't enrolled in any ND program" — so the course
  // is not the MSCSE's, which the Graduate School's rule below counts as the
  // courses "taken during MS". The summer just before the Ph.D. is the Ph.D.'s
  // own (isEarlyStartCourse; P3-chg-other-1). Any other such course is handled
  // as a Notre Dame course taken before admission outside any Notre Dame
  // program already is (P3-dh-3.14-3.20-3; DGS 2026-10-06, option (c)): it
  // waits for the DGS, counted provisionally, with no §5.2 projection, and the
  // review request names Academic Code §2.3's twelve. DGS Handbook §3.14's
  // prior approval is for courses taken elsewhere, so it is not asked here.
  const mscseAward = program === 'phd' && isNotreDameInstitution(c.institution) ? student.ndMasters?.term : undefined;
  if (mscseAward !== undefined && compareTerm(c.term, mscseAward) > 0 && compareTerm(c.term, entry) < 0 && !isEarlyStartCourse(c, student)) {
    return heldForRuling(
      { notTransferCredit: true, ndBeforeAdmission: true, afterNdMastersAward: mscseAward },
      [],
      `taken at Notre Dame after your MSCSE was awarded — the DGS ruled it counts, as you ticked on the course (Academic Code §2.3)`,
      `taken at Notre Dame after your MSCSE was awarded (${termLabel(mscseAward)}) and before you entered the Ph.D. — not MSCSE coursework, which ended with the award; if you took it as a non-degree student, at most ${NON_DEGREE_CREDITS_MAX} such credits may count (Academic Code §2.3); the DGS decides, with the Graduate School`,
    );
  }
  // THE STUDENT'S OWN NOTRE DAME MSCSE, on a Ph.D. record — the Graduate
  // School's answer, through the DGS (2026-09-22): "in cases where a
  // graduate student moves from a master's program to a PhD program in the
  // same discipline all the credits are counted towards the PhD, even those
  // above and beyond the usual 24 allowed for transfer." And the DGS's
  // reading of it: "any 60xxx courses taken during MS (whether part of 4+1
  // or not) transfer to PhD without needing any approval, even beyond the
  // 24-credit limit." So this coursework is not §5.2 transfer credit at all
  // — no cap, no window, no grade floor, no recommendation — and the transfer
  // row neither lists nor counts it. What still governs is the Courses tab:
  // what the course IS (regular, thesis, seminar) and §4.2's own level and
  // non-CSE allowances, exactly as for the same course taken in the program.
  // A course the sheet does not list is counted provisionally and sent for
  // review, as any unlisted Notre Dame course is (never guess).
  // …but with a Notre Dame bachelor's and no award term set, a Notre Dame
  // course from before the Ph.D. may be the bachelor's (a 4+1's senior year)
  // as well as the MSCSE's, and only the award term tells — so the line asks
  // for it, as without the MSCSE (review of the fix, 2026-10-29; batch 6 (h)).
  if (
    program === 'phd' &&
    isNotreDameInstitution(c.institution) &&
    student.ndMasters !== undefined &&
    student.bachelorsAwarded === undefined &&
    c.degreeLevel !== 'bachelors' &&
    // A row the student answered is placed by the answer (a final check of
    // the fixes, 2026-10-29: an "MSCSE" row waited, while dating the MSCSE).
    c.countedToward === undefined &&
    (student.background?.bachelors === 'nd-cse' || student.background?.bachelors === 'nd-other' || student.integratedBsMs === true)
  ) {
    return {
      ...extBase,
      notTransferCredit: true,
      ineligibleReason: `not counted yet — set the semester your bachelor’s degree was awarded, under Your standing: your Notre Dame MSCSE’s courses count toward the Ph.D., and coursework from before the bachelor’s counts only if the bachelor’s did not use it, so this page cannot tell which courses those are until it knows when you graduated${coreNote}`,
    };
  }
  if (program === 'phd' && isNotreDameInstitution(c.institution) && student.ndMasters !== undefined) {
    const shape = ndShape;
    const isProject = (shape !== undefined && !('ineligibleReason' in shape) && shape.pool === 'project') || rule?.courseType === 'project' || isMsProjectCourse(c.courseId);
    // A thesis or project row's `no` is about taking it in the Ph.D. (below); a
    // level floor is not, so a course under 60000 is refused whatever its type.
    if (shape && 'ineligibleReason' in shape && !(isProject && !(levelOf(c, rule) < 6))) {
      return { ...extBase, ...(rule === undefined ? { unknown: true as const } : {}), notTransferCredit: true, ndMastersCredit: true, ineligibleReason: `${shape.ineligibleReason}${coreNote}` };
    }
    const shapeCaps = shape !== undefined && !('ineligibleReason' in shape) ? shape.caps : [];
    const shapePool = shape !== undefined && !('ineligibleReason' in shape) ? shape.pool : 'regular';
    // The sheet row's approval is §4.2's own (a 40000-level course's advisor
    // + DGS sign-off), kept; a thesis or project row's verdict is about taking
    // the course IN the Ph.D., and the DGS already ruled that an MSCSE's
    // thesis credits count toward the total (2026-09-22) — no approval.
    const shapeApproval = shape !== undefined && !('ineligibleReason' in shape) && !isProject ? shape.approvalPending : undefined;
    const unlistedNonCse = rule === undefined && deptOf(c.courseId) !== 'CSE';
    return {
      ...extBase,
      notTransferCredit: true,
      ndMastersCredit: true,
      reviewed: rule !== undefined,
      // A master's thesis or project is not a regular course (DGS 2026-09-22):
      // it counts toward the 60, never the 24.
      pool: isProject ? 'total_only' : shapePool,
      caps: [...shapeCaps, ...(unlistedNonCse && !shapeCaps.includes('noncse') ? ['noncse' as CapId] : [])],
      tier: tierFor(grade, rule === undefined || shapeApproval !== undefined),
      ...(rule === undefined
        ? { unknown: true as const, approvalPending: `not in the course rules yet — send the review request so the DGS can enter it${unlistedNonCse ? '; a course from outside CSE also needs your advisor’s approval (§4.2)' : ''}` }
        : shapeApproval !== undefined
          ? { approvalPending: shapeApproval }
          : {}),
    };
  }
  // Graduate courses (2026-09-04): §5.2 transfer credit is not the only
  // thing a prior course can earn — an unreviewed course whose title
  // matches the core keywords may satisfy §4.4.1 core knowledge after the
  // DGS's review, and its line says so. (A DGS-ruled course is decided.)
  const transferable = transferableFor(external, program);
  if (transferable === 'no') {
    return {
      ...extBase,
      // The university as the student's record spells it (DGS 2026-09-06, late evening: no upper-cased sheet spelling in student-facing text).
      ineligibleReason: `not counted — the DGS decided this ${c.institution ?? external?.university} course does not transfer (course rules, §5.2)${coreNote}`,
    };
  }
  // §5.2 (verbatim): "A student may transfer credits earned at another
  // accredited university only if: 1) the student is in degree status at
  // Notre Dame; 2) the courses taken are graduate courses appropriate to
  // the Notre Dame graduate program and the student had graduate student
  // status when they took these courses; 3) the courses were completed
  // within a five-year period prior to admission to a graduate degree
  // program at Notre Dame or while enrolled in a graduate degree program
  // at Notre Dame; 4) grades of "B" (3.0 on 4.0 scale) or better were
  // achieved; and 5) the transfer is recommended by the DGS and approved
  // by the Graduate School."
  // Criterion 2 by the student's own record (DGS 2026-09-06: "Only the
  // courses taken with the graduate student status can count. The
  // graduate-level courses taken before earning the bachelor's degree do
  // not count."): a course dated in or before the term the bachelor's
  // degree was awarded was not taken with graduate student status,
  // whatever its number or the level it was registered at. An unknown
  // award term changes nothing (degreeLevel decides, as before). The
  // award term is absolute (DGS 2026-09-06, later that evening): a
  // transferable=yes ruling in the ExternalCourses tab does NOT restore
  // the credit of a course taken before the bachelor's degree — the
  // ruling is about the course, criterion 2 about the student.
  // A "Before <semester>" estimate (a standalone master's transcript, DGS
  // 2026-09-20) is not the award term: it places only the courses dated from
  // that semester on. A course from another source dated before it cannot be
  // placed, so the line asks for the semester instead of refusing on a term
  // the student never gave (credit-transfer review 2026-10-28, #17).
  const estimateBefore = student.bachelorsAwardedInferred?.before;
  if (estimateBefore !== undefined && compareTerm(c.term, estimateBefore) < 0) {
    return {
      ...extBase,
      ineligibleReason: `not counted yet — dated before ${termLabel(estimateBefore)}, and this record knows only that your bachelor’s degree was awarded before then; set the semester it was awarded, under Your standing (§5.2)${coreNote}`,
    };
  }
  const awarded = student.bachelorsAwarded;
  const beforeBachelors = awarded !== undefined && compareTerm(c.term, awarded) <= 0;
  const whenTaken = awarded !== undefined && compareTerm(c.term, awarded) === 0 ? 'in the term' : 'before';
  // …except where a combined program (a 4+1 or 5+1) gave both degrees together
  // (DGS 2026-12-27, in Korean: the fifth year's graduate courses of a student
  // who received the bachelor's and the master's together at its end become
  // candidates for the DGS to review). All its graduate courses are dated in or
  // before the award, so the date cannot tell which were taken "as a graduate
  // student": each waits for the DGS, whatever its row says. The course was
  // refused until then, with the student's whole master's.
  const degreesTogether = beforeBachelors && combinedDegreesTogether(student, c.institution);
  if (beforeBachelors && !degreesTogether) {
    return {
      ...extBase,
      ineligibleReason: `not counted — taken ${whenTaken} your bachelor’s degree was awarded (${termLabel(awarded!)}), so not as a graduate student (§5.2)${coreNote}`,
    };
  }
  // §5.2: "grades of 'B' (3.0 on 4.0 scale) or better were achieved" and
  // "completed within a five-year period prior to admission … or while
  // enrolled". Every transfer needs DGS + Graduate School approval.
  // Either number missing from the rules sheet: the check cannot be made, so
  // the course is not counted, and its line and the transfer row say why
  // (item 1, review 2026-10-10 — a missing window used to skip the check, so a
  // decade-old course counted; CLAUDE.md: a missing parameter is never a
  // default).
  const unchecked = [transferFloor === undefined ? 'transfer_min_grade' : '', windowYears === undefined ? (program === 'mscse' ? 'ms_transfer_window_years' : 'phd_transfer_window_years') : ''].filter(Boolean);
  if (unchecked.length > 0) {
    return {
      ...extBase,
      ineligibleReason: `not counted — §5.2’s ${transferFloor === undefined ? 'grade' : 'five-year window'}${unchecked.length > 1 ? ' and window' : ''} cannot be checked: the rules sheet is missing ${unchecked.map((k) => `'${k}'`).join(' and ')}${coreNote}`,
    };
  }
  if (transferFloor !== undefined && !meetsGradeFloor(grade, transferFloor as Grade) && !isInProgress(grade)) {
    // The letter kept is the student's own reading when the DGS's table for the
    // university reads the printed mark as the floor or better (DGS 2026-12-05:
    // a letter that differs from the table "is not overwritten; its course line
    // says what the table reads"): the refusal says so, on the line and on the
    // §5.2 card, so the student can correct the letter (red-team RT-264).
    const tableReads =
      c.transcriptMark !== undefined && scaleGrade !== undefined && scaleGrade !== grade && meetsGradeFloor(scaleGrade, transferFloor as Grade)
        ? `; ${grade} is your own reading of the transcript’s mark “${c.transcriptMark}” — the DGS’s table for this university reads it as ${scaleGrade}`
        : '';
    return { ...extBase, ineligibleReason: `not counted — grade below ${transferFloor} (§5.2)${tableReads}${coreNote}` };
  }
  // The window counts back from "admission to a graduate degree program at
  // Notre Dame" (Academic Code §4.6). For a student who finished the Notre
  // Dame MSCSE before the Ph.D., that is the MSCSE admission (policy review
  // round 3, P3-prior-programs-4; DGS 2026-10-07: option (b) — the MSCSE and
  // the Ph.D. are one graduate program, 2026-10-03), read from the earliest
  // MSCSE course on the record. Without one the start is unknown: a course
  // outside the Ph.D.'s window is held for the DGS, never refused.
  const mscseStart = ownMscseStart(student);
  const windowFrom = mscseStart !== undefined && compareTerm(mscseStart, entry) < 0 ? mscseStart : entry;
  // Academic Code §4.6 criterion 3: "within a five-year period prior to
  // admission to a graduate degree program at Notre Dame or while enrolled in
  // a graduate degree program at Notre Dame". From the MSCSE admission the
  // window runs to the MSCSE's end; a course after that and more than five
  // years before the Ph.D. is neither (credit-transfer review 2026-10-28, #6:
  // the window had no upper bound, so such a course counted and was submitted).
  // The end is known from the award term even when no MSCSE course dates the
  // start (review of the fix, 2026-10-29).
  const mscseEnd = program === 'phd' && student.ndMasters !== undefined ? ownMscseEnd(student) : undefined;
  const inPhdWindow = windowYears === undefined || compareTerm(c.term, shiftTermYears(entry, -windowYears)) >= 0;
  const afterMscse = mscseEnd !== undefined && compareTerm(c.term, mscseEnd) > 0 && !inPhdWindow;
  // The MSCSE start unknown: a course outside the Ph.D.'s window — and not
  // after the MSCSE ended — is held for the DGS, never refused (P3-prior-programs-4 (b)).
  const windowStartUnknown = windowYears !== undefined && program === 'phd' && student.ndMasters !== undefined && mscseStart === undefined && !inPhdWindow && !afterMscse;
  if (windowYears !== undefined && !windowStartUnknown && (compareTerm(c.term, shiftTermYears(windowFrom, -windowYears)) < 0 || afterMscse)) {
    return {
      ...extBase,
      ineligibleReason: afterMscse
        ? `not counted — completed after your Notre Dame MSCSE ended (${termLabel(mscseEnd!)}) and more than ${windowYears} years before you entered the Ph.D. (before ${termLabel(shiftTermYears(entry, -windowYears))}), so neither within ${windowYears} years before an admission nor while enrolled (§5.2)${coreNote}`
        : windowFrom === entry
          ? `not counted — completed more than ${windowYears} years before you entered (before ${termLabel(shiftTermYears(entry, -windowYears))}; §5.2)${coreNote}`
          : `not counted — completed more than ${windowYears} years before you entered the Notre Dame MSCSE in ${termLabel(windowFrom)}, your first admission to a Notre Dame graduate program (before ${termLabel(shiftTermYears(windowFrom, -windowYears))}; §5.2)${coreNote}`,
    };
  }
  // An earlier Notre Dame course keeps its own Courses-tab verdict on top
  // of §5.2's (2026-09-09): the §5.2 cap says how MUCH may transfer, the
  // sheet row says what the course IS — regular, project, research — and
  // §4.2's level rules still apply to it, listed or not (ndShape, above).
  const shape = ndShape;
  // A master's project or thesis does not transfer into EITHER degree (DGS
  // 2026-09-11: "Master's project is not a regular course. It cannot be
  // transferred, so it should not count toward PhD." — and §3.2's own
  // "six (6) credits hours of Masters project (CSE 68902) or Masters thesis
  // direction (CSE 68901) earned at Notre Dame", DGS decision 2026-09-12,
  // reads the same way for the MSCSE: it must be earned at Notre Dame, not
  // transferred in from another program. (The clause is §3.2's; §3.4 was
  // cited here until 2026-10-03, P1-page-text-engine-23. A 4+1 student's
  // pre-bachelor's 68901/68902 is not a transfer: it counts toward the MSCSE
  // when the bachelor's did not use it — classifyPriorNdUndergraduate.) Until 2026-09-11 a prior Notre
  // Dame CSE 68902 drew six of the twenty-four and read, on a Ph.D.
  // report, "counts toward the project/thesis requirement". Said before
  // the sheet's own verdict, because it holds whatever the row says.
  const isProject = (shape !== undefined && !('ineligibleReason' in shape) && shape.pool === 'project') || rule?.courseType === 'project' || isMsProjectCourse(c.courseId);
  // For the MSCSE that still holds. For the Ph.D. the DGS reversed it on
  // 2026-09-22: a 60000-level course that is not a regular course does not
  // count toward the 24 regular credits, but it does count toward the 60 —
  // so a prior master's thesis or project course is a transfer candidate
  // like any other, in the total-only pool (the `isProject` pool below).
  if (isProject && program !== 'phd') {
    return {
      ...extBase,
      transferable,
      ineligibleReason: `not counted — a master’s project or thesis is not a regular course and does not transfer into the MSCSE (§3.2, §5.2)${coreNote}`,
    };
  }
  const projectNote = isProject ? '; a master’s project or thesis is not a regular course, so it counts toward the total credits only (§4.2)' : '';
  if (shape && 'ineligibleReason' in shape) {
    return { ...extBase, ...(rule === undefined ? { unknown: true as const } : {}), transferable, ineligibleReason: `${shape.ineligibleReason}${coreNote}` };
  }
  // The student's "transfer approved" checkbox settles a course the DGS
  // has actually looked at — one with an ExternalCourses ruling, or a
  // Notre Dame course the Courses tab lists. A course nobody has reviewed
  // stays pending whatever is ticked (DGS 2026-09-11: "Do not let
  // never-reviewed courses count even with the checkbox checked").
  const reviewed = isNotreDameInstitution(c.institution) ? rule !== undefined : external !== undefined && transferable !== undefined;
  // The course's own tick (DGS 2026-09-27) settles a `dgs_approval` verdict;
  // a `yes` verdict needs no tick and counts outright — the processing
  // request still carries it to the Grad Admin; a course with no verdict is
  // the DGS's to enter, whatever is ticked.
  const attested = needsApproval(transferable) && c.dgsApproved === true;
  const approvedForAll = transferable === 'yes';
  // A `yes` row's record-level hold released by the DGS's ruling, recorded with
  // the course's tick (red-team RT-055): the row needs no tick of its own, so
  // the box records the hold's ruling, as on a case-by-case row.
  const yesHoldRuled = approvedForAll && c.dgsHoldApproved === true;
  // Two things no sheet verdict can settle (policy review 2026-10-03), so the
  // course waits for the DGS whatever the row says:
  // — §5.2 criterion 4 needs "B (3.0 on 4.0 scale) or better", and a pass/fail
  //   mark (S, from a registrar's P / PASS / CR …) cannot show a B (DGS: "Treat
  //   S as 'cannot show a B — needs DGS review'");
  // — a course from ANOTHER university dated at or after the entry term: "The
  //   University requires prior approval of the department and the Graduate
  //   School for formal courses taken elsewhere and applied to the degree
  //   program after the student's admission" (DGS Handbook §3.14; CSE §5.2).
  const fromNd = isNotreDameInstitution(c.institution);
  const passFail = grade === 'S' && transferFloor !== undefined;
  // …and, for a student who held the Notre Dame MSCSE, a course taken
  // elsewhere after the semester of the Ph.D. admission letter and before the
  // Ph.D. began (DGS 2026-10-30, question 5: "It depends on when the student
  // was admitted to the Ph.D., not on when the MSCSE ended"). That replaced
  // #39's reading (credit-transfer review 2026-10-28), which dated it from the
  // MSCSE admission and so held every course taken elsewhere during the
  // MSCSE (DGS: "Yes", 5c).
  const timing: AdmissionTiming = fromNd ? 'before' : admissionTiming(student, entry, c.term);
  const whileEnrolled = !fromNd && takenWhileEnrolled(student, entry, c.term);
  const duringMscse = whileEnrolled && compareTerm(c.term, entry) < 0;
  const beforePhdWhere = duringMscse ? 'while you were enrolled in your Notre Dame MSCSE' : 'after your Notre Dame MSCSE and before you entered the Ph.D.';
  // The semester of the admission letter not given: the student knows it, so
  // the line asks for it, as an award term not given is asked (W-CL590) —
  // unless the DGS's tick already settled the course, holds and all (DGS
  // 2026-10-30, question 2).
  if (timing === 'unknown' && !attested && !yesHoldRuled) {
    return {
      ...extBase,
      transferable,
      phdAdmissionUnknown: true,
      ...(approvedForAll ? { yesRowHeld: true as const } : {}),
      ineligibleReason: `not counted yet — taken ${termLabel(c.term)}, ${beforePhdWhere}: whether it needed the department’s and the Graduate School’s approval in advance depends on whether you took it after your Ph.D. admission (DGS Handbook §3.14) — set the semester of your Ph.D. admission letter, under Your standing${coreNote}`,
    };
  }
  const afterAdmission = timing === 'after';
  const admissionSemester = timing === 'admission-semester';
  // After the Ph.D. admission and before the Ph.D., in no Notre Dame program:
  // outside both of the Code's windows (DGS 2026-10-30: "it wasn’t taken
  // before admission, and the student wasn’t enrolled in any ND program at the
  // time"), so without the approval only a Graduate School exception counts it.
  const afterAdmissionWhere =
    compareTerm(c.term, entry) >= 0
      ? 'after you entered'
      : `after your Ph.D. admission (${termLabel(student.phdAdmittedTerm ?? c.term)}), ${duringMscse ? 'while you were enrolled in your Notre Dame MSCSE' : 'before you entered the Ph.D.'}`;
  const outsideEveryWindow = afterAdmission && compareTerm(c.term, entry) < 0 && !duringMscse;
  // — no earlier graduate program at all (DGS 2026-10-03: "route such courses
  //   to DGS review"): the Code's §4.6 names an allowance for an unfinished
  //   program and for a completed one, and nothing for graduate courses taken
  //   outside any program. The six of the unfinished case is used as the
  //   meter (decision 2026-08-31), but no such course counts until the DGS says.
  // …and a Ph.D. student whose only earlier program is the Notre Dame MSCSE
  // (policy review round 3, P3-prior-programs-6; DGS 2026-10-07: option (a)):
  // a course from another university was taken in no program THERE — the
  // case ruled on 2026-10-03 — so it waits for the DGS too, the 6 as the
  // meter, instead of counting against a 6 no ruling gave it. A student who
  // studied in a program there says so (P3-prior-programs-1), and gets 24 or 6.
  const ndMscseOnly = student.ndMasters !== undefined;
  // A course taken after admission is not "outside any degree program": the
  // student was in one, at Notre Dame (P4-transfer-3) — its own hold says so.
  const noPriorProgram = !fromNd && student.priorMs === 'none' && !afterAdmission;
  // — an Incomplete from another university (policy review round 3,
  //   P3-ac-4-1; DGS 2026-10-05: "an outside I should be held for DGS
  //   review"): no final grade yet, so §5.2's B cannot be shown, and Notre
  //   Dame's §4.4 clock is not its clock — the DGS decides once it is graded.
  const outsideIncomplete = !fromNd && grade === 'I';
  // The tick on a case-by-case course records the DGS's whole answer to the
  // review request, which asked about these holds too (DGS 2026-10-30,
  // question 2: option (a) — the tick changed nothing while a hold stayed
  // open). An Incomplete still waits for its grade, and an is_cse question is
  // the sheet's.
  const ruled = attested || yesHoldRuled;
  // The holds a `yes` row's own box releases (yesRowHeld).
  const heldByFacts = passFail || noPriorProgram || afterAdmission || admissionSemester || windowStartUnknown || degreesTogether || timing === 'unknown';
  const heldForDgs: string[] = [
    ...(outsideIncomplete ? [`${outsideIncompleteNote(c)} — the DGS decides once the grade is final`] : []),
    ...(windowStartUnknown && !ruled
      ? [`completed more than ${windowYears} years before your Ph.D. entry (before ${termLabel(shiftTermYears(entry, -windowYears!))}) — §5.2’s ${countWord(windowYears, 5)} years count back from your admission to the Notre Dame MSCSE, which this record does not date (no MSCSE course on it), so the DGS confirms it falls inside them`]
      : []),
    ...(noPriorProgram && !ruled
      ? [
          ndMscseOnly
            ? 'taken outside any degree program at that university — your earlier graduate program is the Notre Dame MSCSE, one program with the Ph.D., and the Academic Code states a transfer allowance only for an unfinished or a completed program (Academic Code §4.6), so the DGS decides whether, and how much, transfers'
            : 'taken outside any degree program — you have no earlier graduate program on your record, and the Academic Code states a transfer allowance only for an unfinished or a completed program (Academic Code §4.6), so the DGS decides whether, and how much, transfers',
        ]
      : []),
    ...(degreesTogether && !ruled ? [degreesTogetherReason(awarded!)] : []),
    ...(passFail && !ruled ? [`graded S (pass/fail), which cannot show the ${transferFloor} that §5.2 requires — the DGS decides whether it transfers`] : []),
    ...(afterAdmission && !ruled
      ? [`taken ${termLabel(c.term)}, ${afterAdmissionWhere} — a course taken elsewhere after admission needs the department’s and the Graduate School’s approval in advance (§5.2; DGS Handbook §3.14)${outsideEveryWindow ? '; taken while you were enrolled in no Notre Dame program, without that approval it counts only by an exception the Graduate School approves in writing (Academic Code §1)' : ''}; the DGS confirms it was approved`]
      : []),
    ...(admissionSemester && !ruled
      ? [`taken ${termLabel(c.term)}, the semester of your Ph.D. admission letter${duringMscse ? ', while you were enrolled in your Notre Dame MSCSE' : ''} — taken after the admission decision, it needed the department’s and the Graduate School’s approval in advance (§5.2; DGS Handbook §3.14); the DGS confirms which, and that it was approved if it had to be`]
      : []),
  ];
  // A university with no ExternalCourses row has no credit system on
  // record, so its credits are shown as the transcript prints them. Say
  // so while the course is unreviewed — a quarter-system transcript would
  // otherwise read a third too generous until the DGS adds the row
  // (2026-09-11).
  // Since 2026-10-03 (DGS, P1-units-4plus1-c7) the note is a part of the
  // course line whenever the credit system is unknown — row or no row — and
  // nd_credits does not fix the number; see `creditsAsPrinted` and the line
  // builder. (The transcript's own quarter/trimester reading still converts.)
  const creditsAsPrinted = !isNotreDameInstitution(c.institution) && creditSystem === undefined && dgsFactor === undefined && external?.ndCredits === undefined;
  // §4.2 caps credits "taken from a department other than CSE" at nine,
  // wherever they were taken — and a transcript from elsewhere spells the
  // department every way there is (DGS 2026-09-09: "CompSci, CompS, CS,
  // CE, ECE, CSYE etc. all can mean CSE in fact"). The sheet decides: the
  // `cse_subject_codes` list, or a tick in the `is_cse override` box (an
  // `is_cse` cell before 2026-12-07) for a course the code cannot settle. A
  // course the sheet says nothing about is left out of the allowance
  // entirely rather than guessed at, so nothing changes for
  // a student until the DGS has answered. Notre Dame's own earlier
  // courses are decided by their own subject, as they always were.
  const isCse = fromNd ? deptOf(c.courseId) === 'CSE' : isCseCourse(c.courseId, external, cseSubjectCodes, c.institution);
  // §4.2 scopes the Ph.D.'s nine to the course requirement, which only regular
  // courses feed (priorNdShape and classifyOne already read it so): a thesis,
  // research or seminar course reached through §5.2 does not draw it on the
  // Ph.D. — it pushed regular courses out of the 24 while its own refused
  // credit counted toward nothing (credit-transfer review 2026-10-28, #14).
  const transferPool: Pool = isProject ? 'total_only' : (shape?.pool ?? 'regular');
  const nonCseCap: CapId[] = isCse === false && !(shape?.caps ?? []).includes('noncse') && (program === 'mscse' || transferPool === 'regular') ? ['noncse'] : [];
  // A course the sheet cannot place (DGS 2026-10-03, P1-transfer-eligibility-23:
  // "non-CSE courses may draw on the nine-credit allowance, but it needs to
  // follow the sheet's rule"): until the ExternalCourses row's `is_cse
  // override` box or the `cse_subject_codes` list says which side of §4.2's
  // nine it is on,
  // the course is held for the DGS instead of counting as CSE by default.
  const cseUnknown = !fromNd && isCse === undefined;
  // The degree's own nine (§3.2 for the MSCSE; credit-transfer review 2026-10-28, #58).
  if (cseUnknown) heldForDgs.push(cseUnplacedReason(c.courseId, external !== undefined, cseSubjectCodes, program, nonCseMaxOf(rules, program)));
  // An earlier Notre Dame course keeps its Courses-tab verdict on top of the
  // transfer verdict (2026-09-09): a case-by-case row — §4.2's approval for a
  // course below the 60000 level or outside CSE — still needs its tick,
  // whatever ExternalCourses says (credit-transfer review 2026-10-28, #30: it
  // counted outright and was submitted, an unticked box beside "counts").
  const shapeApproval = shape !== undefined && !('ineligibleReason' in shape) ? shape.approvalPending : undefined;
  const settled = (attested || approvedForAll) && heldForDgs.length === 0 && shapeApproval === undefined;
  // The Graduate School considers a transfer request "only after a student has
  // successfully completed one semester" (DGS Handbook §3.14) and the CSE
  // handbook adds "before the semester in which the graduate degree is
  // conferred" (§5.2) — the processing sentence says when (DGS 2026-10-03:
  // the review request may go at any time; the credit-transfer request after
  // the first semester).
  const firstSemesterDone = firstSemesterComplete(student, entry, env.today).done;
  // Once the student ticks that the Graduate School approved the transfer and
  // the Grad Admin recorded it, nothing is left to send — CSE §5.2 makes the
  // Graduate School's approval the last step — and the line says so, as the
  // §5.2 card does (policy review round 3, P3-import-5).
  // The conferral semester named, or the window said closed (P3-import-4 (b)).
  const window = conferralWindow(student, env.today);
  // A course with no final grade yet waits for it before it is sent (credit-
  // transfer review 2026-10-28, #19) — said inside each branch that sends it,
  // never in front of "recorded" (review of the fix, 2026-10-29).
  const noGradeYet = grade === 'IP' ? 'once its final grade (B or better, §5.2) is in, ' : '';
  // A Notre Dame retake of this course in progress (DGS 2026-11-03, question
  // 14's reading (3): option (b) — "Hold that course's transfer request until
  // the retake has a grade"): passed, the retake replaces this attempt and no
  // transfer is needed; not passed, the request goes then. Not once recorded.
  // Credit a transferred-credit total on the Notre Dame record covers
  // (nd-lump.ts, DGS 2026-12-26): accepted and recorded, as the record shows.
  const lump = env.lumps?.get(transferKey(c));
  const retakeHold = fromNd && lump === undefined && !transferRecordedFor(student, c)
    ? student.courses
        .filter((a) => a !== c && a.origin === 'nd' && a.courseId === c.courseId && isInProgress(a.grade) && compareTerm(a.term, c.term) > 0)
        .reduce<Term | undefined>((latest, a) => (latest === undefined || compareTerm(a.term, latest) > 0 ? a.term : latest), undefined)
    : undefined;
  const processWhen = lump !== undefined
    ? `accepted by the Graduate School: your Notre Dame record shows ${formatCredits(lump.credits)} credits transferred from ${lump.institution} (posted ${postedTerms(lump)}), this course among them; nothing to send (§5.2)`
    : transferRecordedFor(student, c)
    ? 'recorded by the Grad Admin, as you ticked under Approvals (§5.2)'
    : retakeHold !== undefined
      ? `its credit transfer request waits for the grade of your ${termLabel(retakeHold)} retake — a passing retake replaces this attempt, and no transfer is needed`
    : window.closed !== undefined
      ? `${grade === 'IP' ? 'no final grade yet (§5.2 needs a B or better); ' : ''}${transferWindowClosedText(window.closed)}`
      : firstSemesterDone
        ? `${noGradeYet}send the Grad Admin the credit transfer request to have it recorded — ${window.before} (§5.2)`
        : `${noGradeYet}send the Grad Admin the credit transfer request once your first semester is complete — the Graduate School considers transfer requests only then, and ${window.before} (§5.2)`;
  return {
    ...extBase,
    reviewed,
    transferable,
    ...(passFail && !ruled ? { passFailGrade: true as const } : {}),
    ...(afterAdmission && !ruled ? { afterAdmission: true as const } : {}),
    ...(admissionSemester && !ruled ? { admissionSemester: true as const } : {}),
    ...(whileEnrolled ? { duringNdEnrollment: true as const } : {}),
    ...(noPriorProgram && !ruled ? { noPriorProgram: true as const } : {}),
    ...(windowStartUnknown && !ruled ? { windowStartUnknown: true as const } : {}),
    ...(degreesTogether && !ruled ? { degreesTogether: true as const } : {}),
    ...(outsideIncomplete ? { outsideIncomplete: true as const } : {}),
    ...(cseUnknown ? { cseUnknown: true as const } : {}),
    ...(creditsAsPrinted ? { creditsAsPrinted: true as const } : {}),
    ...(settled && attested ? { tickApproved: true as const } : {}),
    ...(heldForDgs.length > 0 ? { transferHold: heldForDgs.join('; ') } : {}),
    ...(retakeHold !== undefined ? { retakeHold } : {}),
    ...(!settled && shapeApproval !== undefined && heldForDgs.length === 0 && (attested || approvedForAll) ? { coursesTabApproval: shapeApproval } : {}),
    ...(approvedForAll && heldByFacts ? { yesRowHeld: true as const } : {}),
    pool: transferPool,
    caps: ['transfer', ...(shape?.caps ?? []), ...nonCseCap],
    tier: tierFor(grade, !settled),
    // No final grade yet (IP at the other university): counted as in progress,
    // and sent only once its grade — B or better — is in (credit-transfer
    // review 2026-10-28, #19; the Grad Admin request leaves it out until then).
    ...(settled && approvedForAll && !attested
      ? {
          approvedNote: yesHoldRuled && heldByFacts
            ? `approved in the course rules, and the DGS ruled it transfers, as you ticked on the course (§5.2) — ${processWhen}${coreNote}${projectNote}`
            : `approved by the DGS in the course rules — ${processWhen}${coreNote}${projectNote}`,
        }
      : {}),
    // The tick settled a case-by-case course: say so, and what to do next (2026-10-03).
    ...(settled && attested ? { approvedNote: `approved by the DGS for you, as you ticked on the course (the course rules say case by case; the DGS office holds the record) (§5.2) — ${processWhen}${coreNote}${projectNote}` } : {}),
    // §5.2 "pro-rata" for non-semester systems: the DGS's fixed value for
    // this course wins; otherwise a quarter university's credits are
    // converted from what the transcript prints (DGS 2026-09-08), which is
    // the only thing that works when a course's credits vary by term.
    effectiveCredits: ndEquivalentCredits(c.credits, external, conversionFactor),
    ...(external?.ndCredits === undefined && dgsFactor !== undefined
      ? { creditsConverted: true as const, convertedFrom: 'factor' as const, conversionFactor: dgsFactor, creditSystemSource: 'sheet' as const }
      : external?.ndCredits === undefined && (creditSystem === 'quarter' || creditSystem === 'trimester') && conversionFactor !== undefined
      ? { creditsConverted: true as const, convertedFrom: creditSystem, conversionFactor, creditSystemSource: (sheetCreditSystem !== undefined ? 'sheet' : c.creditSystemChosen ? 'student' : 'transcript') as 'sheet' | 'transcript' | 'student' }
      : {}),
    approvalPending: settled
      ? undefined
      : shapeApproval !== undefined && heldForDgs.length === 0 && (attested || approvedForAll)
        ? `waiting for the DGS — ${shapeApproval} (${program === 'mscse' ? '§3.2' : '§4.2'})${coreNote}${projectNote}`
        : heldForDgs.length > 0
        ? `waiting for the DGS — ${heldForDgs.join('; ')}${attested || approvedForAll ? '' : needsApproval(transferable) ? '; the course rules also say case by case (§5.2)' : external ? '' : fromNd && rule !== undefined ? '; no transfer decision recorded yet — send the review request so the DGS can enter it' : '; not in the course rules yet — send the review request so the DGS can enter it'}${coreNote}${projectNote}`
        : // `dgs_approval` / `adgs_approval` (DGS 2026-09-08, split by
          // program 2026-09-09): the sheet has looked at the course and
          // ruled that this one needs an approval. Unlike a blank cell,
          // that IS a decision; what is open is this student's case.
          needsApproval(transferable)
          ? `waiting for the DGS — this course needs the DGS’s approval, decided case by case (§5.2)${coreNote}${projectNote}`
          : external
            ? `waiting for the DGS — listed in the course rules, decision still open (§5.2)${coreNote}${projectNote}`
            : // An earlier Notre Dame program's course the Courses tab lists
              // has a row — what is missing is its transfer decision (P3-dh-10-2).
              fromNd && rule !== undefined
              ? `waiting for the DGS — no transfer decision recorded yet; send the review request so the DGS can enter it (§5.2)${coreNote}${projectNote}`
              : `waiting for the DGS — not in the course rules yet; send the review request so the DGS can enter it (§5.2)${coreNote.replace('; may still satisfy', '; the same review can confirm').replace(' after DGS review', '')}${projectNote}`,
  };
}

/** What an Incomplete from another university is, said the same way on its
 * line, the transfer card and the review request (P3-ac-4-1, 2026-10-05). */
export function outsideIncompleteNote(c: Pick<CourseEntry, 'institution'>): string {
  return `graded I (Incomplete) at ${c.institution ?? 'your previous university'} — no final grade yet, so it cannot show the B that §5.2 requires`;
}

/** TRANSFER CREDIT ALREADY ON THE NOTRE DAME RECORD — a row of the Notre Dame
 * transcript's "Transfer credit accepted" block, at the graduate level or a
 * level the transcript does not show (policy review round 3, P3-import-1; DGS
 * 2026-10-05: "I want to apply (a), (b), and (c), with Option 1", with the three
 * conditions that make "only approved credit" true).
 *
 * Option 1: graduate credit there has been approved by the Graduate School and
 * recorded (Academic Code §4.6 criterion 5: "the transfer is recommended by the
 * DGS and approved by the Graduate School"; DGS Handbook §3.14: "An official
 * transcript from the institution where the course/s were taken is required
 * before credits will be added to a student's record"), so it counts — inside
 * §5.2's allowance, at the hours Notre Dame recorded, with no ExternalCourses
 * row, no review request and no credit transfer request. §5.2's other criteria (the
 * grade, the window, graduate status, approval before a course taken after
 * admission) were the Graduate School's to check before it approved, and the
 * block's date is the term the credit was RECORDED, not taken (fix (a)), so
 * none of them is applied again — an exception, for this credit alone, to the
 * 2026-09-11 rule that a course nobody has reviewed stays pending.
 *
 * It still waits for the DGS — whose answer for this student is the tick on the
 * course — when the transcript does not show that it is graduate credit
 * (condition 1), or when it was recorded before this program began, so it may
 * have been accepted for an earlier Notre Dame program (condition 3: the
 * Graduate School considers a transfer only after the first semester, DGS
 * Handbook §3.14, so this program's own credit is always recorded after entry).
 * §4.2's nine-credit non-CSE allowance follows the sheet as for any transfer. */
function classifyPosted(env: ClassifyEnv, c: CourseEntry, extBase: ClassifiedCourse, posting: NdPosting, coreNote: string): ClassifiedCourse {
  const { entry, cseSubjectCodes, student } = env;
  // No document states a transfer limit for this record (P4-transfer-2 (a)):
  // no earlier graduate program, or an unfinished Ph.D. — the page's six is a
  // working limit there (P3-cse-5-6-1), and it no longer cuts credit the
  // Graduate School has already approved. An unfinished Ph.D. as the
  // earlier-degrees answer says, or a row filed so (RT-060).
  const noStatedLimit = student.priorMs === 'none' || unfinishedPhdEarlier(student);
  // §4.2 / §3.2: "Research seminar, research credits, independent study, and
  // other similar courses do not count as regular courses" — a posted thesis
  // or independent study counts toward the total only (P4-transfer-8 (a)),
  // and the staff check names it (audit.ts).
  // …but not on a course whose ExternalCourses row says `yes`: the DGS's
  // reviewed verdict decides, recorded or not, so recording a transfer never takes it off the
  // 24 (DGS 2026-10-30, question 1: option (b)). The staff check on the row
  // still names a research-sounding title.
  const nonRegular = !(extBase.external !== undefined && transferableFor(extBase.external, env.program) === 'yes') && looksNonRegularTitle(c.title);
  const section = env.program === 'mscse' ? '§3.2' : '§4.2';
  const poolNote = nonRegular ? `; not a regular course — its title reads as research, independent study or a seminar (${section})` : '';
  const limitNote = noStatedLimit ? '; it counts in full — no document states a transfer limit for your record, so this page’s working limit covers only the courses the DGS still decides' : '';
  const held = [
    ...(posting.level === undefined ? ['the transcript does not show whether it is graduate credit'] : []),
    ...(compareTerm(posting.term, entry) < 0 ? [`it was posted before you entered this program, so it may have been accepted for an earlier program`] : []),
  ];
  const isCse = isCseCourse(c.courseId, extBase.external, cseSubjectCodes, c.institution);
  const cseUnknown = isCse === undefined;
  // Credit on the Notre Dame record: its box has only ever answered this hold,
  // so it stays `dgsApproved` (round 5, item 29 (b) is for the holds a case-by-
  // case tick given earlier could be mistaken for).
  const ticked = held.length > 0 && c.dgsApproved === true;
  const settled = (held.length === 0 || ticked) && !cseUnknown;
  const where = `transfer credit on your Notre Dame record (posted ${termLabel(posting.term)})`;
  return {
    ...extBase,
    reviewed: true,
    ndPosting: posting,
    ...(held.length > 0 ? { ndPostingHeld: held.join('; and ') } : {}),
    ...(cseUnknown ? { cseUnknown: true as const } : {}),
    ...(settled && ticked ? { tickApproved: true as const } : {}),
    pool: nonRegular ? 'total_only' : 'regular',
    // The Ph.D.'s nine is for regular courses only (#14, as classifyTransfer).
    caps: [...(noStatedLimit ? [] : (['transfer'] as CapId[])), ...(isCse === false && (env.program === 'mscse' || !nonRegular) ? (['noncse'] as CapId[]) : [])],
    ...(noStatedLimit ? { transferOutsideCap: true as const } : {}),
    ...(nonRegular ? { postedNonRegular: true as const } : {}),
    tier: settled ? 'definite' : 'provisional',
    effectiveCredits: posting.credits,
    ...(settled
      ? { approvedNote: `${where} — accepted by the Graduate School${ticked ? ', and the DGS confirmed it counts toward this degree, as you ticked on the course' : ''}; nothing to send (Academic Code §4.6)${limitNote}${poolNote}${coreNote}` }
      : {
          // A held thesis or independent study says why it counts toward the
          // total only, as the settled one does (round 5, item 10).
          approvalPending: `${where}${held.length > 0 ? `, but ${held.join(', and ')} — the DGS confirms it counts toward this degree` : ''}${cseUnknown ? `${held.length > 0 ? '; ' : ' — '}${cseUnplacedReason(c.courseId, extBase.external !== undefined, cseSubjectCodes, env.program, nonCseMaxOf(env.rules, env.program))}` : ''}${coreNote}`,
        }),
  };
}

/** NOTRE DAME COURSEWORK TAKEN AS AN UNDERGRADUATE that could count toward the
 * degree — the inner block of the transfer branch, moved out whole.
 * `course` carries what the transfer branch had already worked
 * out for the course before it reached this block. */
function classifyPriorNdUndergraduate(
  env: ClassifyEnv,
  course: {
    c: CourseEntry;
    rule: RuleCourse | undefined;
    extBase: ClassifiedCourse;
    coreNote: string;
    awardedTerm: Term | undefined;
    undergradLevel: number;
  },
): ClassifiedCourse {
  const { student, program, bsShared } = env;
  const { c, rule, extBase, coreNote, awardedTerm, undergradLevel } = course;
  const grade = c.grade;
  // For an MSCSE student the question has TWO answers (DGS 2026-09-11):
  // the course counted only toward the MSCSE, or toward both the
  // bachelor's and the MSCSE — "'count to neither' or no answer are not
  // options". Records saved under the earlier four-way question are
  // read the same way: 'bs' meant the bachelor's used it (→ both), and
  // 'neither' meant it did not (→ MSCSE only).
  // The MSCSE never asks: the app decides which courses are shared with
  // the bachelor's degree (bsShared, above) and says so on the line.
  const bsShare: 'both' | 'mscse' | undefined = program === 'mscse' ? (bsShared.has(c) ? 'both' : 'mscse') : undefined;
  const spent = program === 'mscse' ? bsShare : c.countedToward;
  // Every Ph.D. student is asked (Graduate School through the DGS,
  // 2026-09-22: "Only up to 6 credits may double-count towards two degrees.
  // If 6 credits have double-counted to BS & MS, no more credits can
  // double-count to BS & PhD later when the student pursues PhD."). Until
  // then only a student holding a Notre Dame master's was asked, because the
  // one bar was the three-degree one; now a course the bachelor's degree used
  // draws the same six-credit allowance for the Ph.D., so the answer decides
  // how it counts for everyone. A student without a Notre Dame master's is
  // offered the two answers that can be true of them (app.ts).
  const askedWhichDegrees = program === 'phd';
  const holdsNdMasters = student.ndMasters !== undefined;
  const shape = rule ? priorNdShape(c.courseId, rule, program, c.dgsApproved === true) : undefined;
  // "The DGS approved this course for me" (DGS 2026-10-08): on a course the
  // course rules list WITH a verdict for this program, the tick settles every
  // approval below that is the DGS's to give for this student — as it settles
  // a case-by-case verdict. A course not in the rules, or one whose verdict
  // cell is blank, still goes through the review request first: the DGS
  // enters the row (or fills the cell) before any per-student approval.
  const verdict = rule === undefined ? undefined : program === 'mscse' ? rule.countsTowardMscse : rule.countsTowardPhd;
  const ticked = verdict !== undefined && c.dgsApproved === true;
  if (shape && 'ineligibleReason' in shape) {
    return { ...extBase, ineligibleReason: `${shape.ineligibleReason}${coreNote}` };
  }
  // ONLY A 4+1's graduate coursework earns MSCSE credit (DGS 2026-09-12,
  // red-team F7, backed by §3.5): "If the student was just a BS (not 4+1
  // BS/MS integration), the 60xxx courses taken as an undergrad student do
  // not count toward credits of MSCSE or PhD. They may qualify for the
  // core knowledge and specialization category requirements of PhD
  // students even without credit transfer." The 40000-level allowance
  // (§3.2/§4.2's "up to two") is the degree's own and is not touched.
  // (§5.2's five-year window no longer binds this coursework — DGS
  // 2026-10-03, dropping the 2026-09-14 reading: the Code's window is for
  // transfer credit, and a Notre Dame undergraduate's graduate coursework is
  // not transfer credit.)
  // For the PH.D. the Academic Code's last §4.6 paragraph lets ANY Notre Dame
  // undergraduate's graduate coursework "meet graduate program requirements"
  // with the program's advance approval, and CSE §4.2 says nothing against it
  // — so a non-4+1's 60000-level course is routed to the DGS rather than
  // refused (policy review 2026-10-03, P1-units-4plus1-7).
  const plainBachelorsSixk = undergradLevel >= 6 && student.integratedBsMs !== true;
  if (plainBachelorsSixk && program === 'mscse') {
    return {
      ...extBase,
      notTransferCredit: true,
      ineligibleReason: `not counted — a 60000-level course taken as an undergraduate earns MSCSE credit only for a student who was in the Integrated B.S. + M.S. (4+1) program (§3.5)${student.integratedBsMs === false ? '' : '; if you were, say so in the earlier-degrees questions in the Transcripts card'}`,
    };
  }
  const plainBachelorsApproval = plainBachelorsSixk && !ticked
    ? `taken as an undergraduate outside the Integrated 4+1 program — the Academic Code (§4.6) lets it meet Ph.D. requirements only with the program’s advance approval; the DGS decides${student.integratedBsMs === false ? '' : '. If you were in the 4+1, say so in the earlier-degrees questions in the Transcripts card'}`
    : undefined;
  // A 4+1's pre-bachelor's CSE 68901/68902 DOES satisfy the MSCSE project or
  // thesis requirement (DGS 2026-10-03, P1-units-4plus1-17: "pre-bachelor
  // 68901/68902 can be used to satisfy MSCSE thesis/project requirements"),
  // reversing the 2026-09-12 reading of §3.2's "earned at Notre Dame" as
  // "while enrolled". The condition, in the DGS's words (2026-10-03,
  // P1-page-text-engine-23): "For the 4+1 students, 68901/68902 can be taken
  // before BS is awarded and still count towards MSCSE, given that they have
  // not been applied to BS" — which is why the course is never one of the
  // shared pair (bsShared takes regular courses only) and why it needs the
  // UG→GR move the 4+1 guidance requires of coursework kept off the bachelor's. It flows through the same path as any other 60000-level
  // course taken as an undergraduate — the sheet row's pool ('project') puts
  // it toward the six, never the 24; it is never one of §3.5's shared pair
  // (bsShared takes regular courses only); the UG→GR move is confirmed like
  // any other. A project/thesis course from ANOTHER university still does not
  // transfer (the transfer branch's own rule).
  // The level rules are the degree's, not the transcript's: this
  // coursework counts the way the same course would if it were taken in
  // the program. Below the 60000 level that means §4.2's six-credit
  // allowance and nothing under the 40000 level at all — an
  // undergraduate transcript is full of 1xxxx and 2xxxx courses, and
  // without this they filled that allowance.
  // §3.5's WINDOW, for the MSCSE: "Students in the Integrated B.S. + M.S.
  // program may take one or two 3-credit CSE courses at the 6xxxx level in
  // the second semester of the junior year and the senior year" and "count
  // these both as undergraduate CSE electives/Tech electives and as course
  // requirements for the MSCSE degree". Since 2026-10-07 (DGS, policy review
  // round 3, P3-fourplusone-1) the window limits only the courses SHARED with
  // the bachelor's — the one or two §3.5 describes; bsShared (classify)
  // chooses them inside it. A 4+1's graduate course the bachelor's did not use
  // counts toward the MSCSE from any undergraduate term (DGS: "a grad course
  // taken in the junior year may count towards MS, as long as it's not used
  // towards BS"; asked which terms: "Any undergraduate term"), on the Graduate
  // School's answer by email to the DGS, for 4+1 students only: "Any
  // graduate-level coursework a student may have taken as an undergraduate
  // that was not used to satisfy the bachelor's degree could theoretically be
  // used towards both the master's and the PhD." This replaces the 2026-09-11
  // reading that refused a course from before the junior spring, and drops
  // the ADGS approval an unshared junior-spring course needed (2026-10-03
  // default; DGS 2026-10-07: "Drop it").
  //
  // The award term places a course in the student's academic years, so a
  // course chosen to be shared cannot be checked against the window without
  // it: that one waits for it. The Ph.D. has no window at all.
  /** "CSE" in §3.5 both times, so a non-CSE graduate course taken as an
   * undergraduate is the ADGS's to approve (policy review 2026-10-03): the
   * course is provisional rather than refused. */
  let sectionThreeFiveApproval: string | undefined;
  let sectionThreeFiveAsked = false;
  if (program === 'mscse' && undergradLevel >= 6) {
    if (bsShare === 'both' && awardedTerm === undefined) {
      return {
        ...extBase,
        ineligibleReason:
          'not counted yet — set the semester your bachelor’s degree was awarded, under Your standing. §3.5 lets a course count toward both your bachelor’s degree and the MSCSE only from the second semester of your junior year on, and this page cannot tell which year this course was in until it knows when you graduated',
      };
    }
    if (deptOf(c.courseId) !== 'CSE') {
      sectionThreeFiveAsked = true;
      if (!ticked) sectionThreeFiveApproval = '§3.5 names CSE courses — a graduate course from another department, taken as an undergraduate, counts toward the MSCSE only if the DGS approves it';
    }
  }
  // THE 4+1 ADMISSION TERM. Since 2026-10-07 (DGS, policy review round 3,
  // P3-fourplusone-1) a 4+1's graduate course that the bachelor's degree did not
  // use counts toward the MSCSE whenever it was taken — before the admission
  // term too (4+1 matriculation is in the fall or the spring of the senior
  // year, DGS). This replaces the 2026-10-04 rule (P2-fourplusone-1) that
  // refused such a course before the admission term and held it until the
  // term was entered. What stays: a student who says they were admitted AFTER
  // the bachelor's is not in the 4+1 the guidance describes — "Only six credits
  // can be double-counted if a student starts the graduate program after the
  // bachelor's degree has been awarded" — so beyond the shared six nothing counts.
  //
  // The transcript can contradict that answer (policy review round 3,
  // P3-fourplusone-2; DGS 2026-10-07: option (2)): a row Notre Dame registers
  // GR was moved from UG to GR, which the guidance has approved only "before
  // the students' bachelor's degree is awarded" — so an admission after the
  // bachelor's and a moved course cannot both be right. The app does not pick
  // one: the course counts provisionally, the DGS confirms, and the student is
  // asked to recheck the term (audit.ts). A UG or unlevelled row is refused.
  let admissionTermConflict: string | undefined;
  let admissionConflictAsked = false;
  if (program === 'mscse' && undergradLevel >= 6 && student.integratedBsMs === true && bsShare === 'mscse' && awardedTerm !== undefined) {
    const admitted = student.integratedAdmitted;
    if (admitted !== undefined && compareTerm(admitted, awardedTerm) > 0) {
      if (c.registeredLevel === 'graduate') {
        admissionConflictAsked = true;
        if (!ticked) admissionTermConflict = `your Notre Dame transcript registers it at the graduate level (moved from UG to GR), but the Integrated-program admission you gave, ${termLabel(admitted)}, is after your bachelor’s degree (${termLabel(awardedTerm)}) — check that term under Your standing; the DGS confirms`;
      } else {
        return {
          ...extBase,
          ineligibleReason: `not counted — you were admitted to the Integrated program for ${termLabel(admitted)}, after your bachelor’s degree (${termLabel(awardedTerm)}); the Graduate School counts only six credits — the ones shared with the bachelor’s — for a student who started the graduate program after the bachelor’s was awarded (4+1 guidance)`,
        };
      }
    }
  }
  // THE UG→GR MOVE (Graduate School 4+1 guidance; DGS Handbook §3.21.4): a
  // 4+1's graduate courses "over and above those being used to satisfy the
  // undergraduate degree" count only once "moved from undergraduate level (UG)
  // to graduate level (GR)", approved by the advising dean and the Graduate
  // School "before the students' bachelor's degree is awarded". The transcript
  // is the evidence: a pre-bachelor's 60000-level row the Notre Dame transcript
  // registers GR was moved; one registered UG, or typed in with no level, was
  // not shown to be — so it is counted provisionally and sent to the DGS
  // (policy review 2026-10-03). The shared pair is untouched: the guidance
  // puts the moved credits "in addition to the six".
  const ugToGrAsked = undergradLevel >= 6 && !plainBachelorsSixk && c.registeredLevel !== 'graduate' && !(program === 'mscse' ? bsShare === 'both' : spent === 'bs' || spent === 'both');
  const ugToGrUnverified = ugToGrAsked && !ticked;
  // Only now, when the course could actually count, is the student asked
  // anything: no course may count toward three degrees, so the answer
  // decides it. A 20000-level course counts nothing at any answer, and
  // asking about it would be noise on every undergraduate transcript.
  // The three-degree bar is the PH.D.'s: a course already spent on the
  // bachelor's and the master's cannot be spent a third time. For an
  // MSCSE student "both" is not a bar at all — it describes the
  // double-counting §3.5 allows, and the cap below is what limits it.
  if (spent === 'both' && program === 'phd') {
    return {
      ...extBase,
      ineligibleReason: `not counted — you have told us this course already counted toward your bachelor’s degree AND your master’s, and no course may count toward three degrees${coreNote}`,
    };
  }
  // An MSCSE student is asked the same question about a 40000-level
  // course on their own undergraduate transcript. "Up to two 40000-level
  // courses taken by ND undergraduates can count towards both BS and
  // MSCSE" is a MAY, not a must (DGS 2026-09-11): the answer decides
  // which allowance the course draws on — §3.2's alone if the bachelor's
  // degree never used it, §3.5's shared six credits as well if it did —
  // and the sheet row decides whether it needs an approval on top.
  if (spent === undefined && askedWhichDegrees) {
    // The Ph.D. asks about three degrees; the MSCSE student has only two
    // in play, and what their answer decides is which allowance the
    // course draws on — §3.5's shared six credits, or §3.2's alone.
    return {
      ...extBase,
      ineligibleReason:
        // The Ph.D. alone is asked (askedWhichDegrees): on the MSCSE the app
        // chooses the shared courses itself (bsShared), so the sentence that
        // asked an MSCSE student could never show and was removed (2026-12-24).
        holdsNdMasters
          // The rule itself is said once, under the question next to the
          // course (UI review, 2026-10-08: it was on the line and under it).
          ? `not counted yet — say which degrees this course has already counted toward, next to the course${coreNote}`
          : `not counted yet — say, next to the course, whether your bachelor’s degree used this course${coreNote}`,
    };
  }
  // 60000 and above: in full, and outside every cap the app has — the
  // Graduate School put these beyond §5.2's twenty-four in as many words.
  const belowSixty = undergradLevel < 6;
  // A non-CSE course the sheet does not list — every MATH or EE 60xxx
  // on a non-CSE transcript — is still "from a department other than
  // CSE" (§4.2): it draws the nine-credit non-CSE allowance and needs
  // the same advisor + DGS approval a non-CSE course taken in the
  // program needs, cleared by the same checkbox (DGS 2026-09-11; until
  // then twelve credits of EE 60xxx touched no cap and no checkbox).
  const unlistedNonCse = rule === undefined && deptOf(c.courseId) !== 'CSE';
  const nonCseApproval =
    unlistedNonCse ? `non-CSE course — needs advisor + DGS approval (${program === 'mscse' ? '§3.2' : '§4.2'})` : undefined;
  // Counted, but the DGS is asked: not in the rules sheet at all, or in
  // it with a verdict that names an approval this student has not
  // attested (2026-09-11) — "they may count, subject to all other
  // constraints, so they should be listed for further decisions".
  const shapeApproval = shape !== undefined && !('ineligibleReason' in shape) ? shape.approvalPending : undefined;
  // §3.5 lets an MSCSE student count coursework their bachelor's degree
  // already used, up to six credits in all — "an ND 4+1 student can have
  // up to 6 credits (whether 40xxx or 60xxx courses) counted towards
  // both degrees" (DGS 2026-09-10). The Ph.D. has the same six from the
  // Graduate School (2026-09-22): a course the bachelor's degree used and
  // the MSCSE did not ('bs') would count toward two degrees here, inside
  // whatever the courses counted toward the bachelor's AND the MSCSE left
  // of the allowance (audit.ts builds that cap) — provisionally, since the
  // Academic Code's written exception (§4.6) is for an integrated
  // bachelor's/MASTER'S program and the BS + Ph.D. six rests on the Graduate
  // School's 2026-09-22 answer to the department (policy review 2026-10-03).
  // A course the MSCSE used ('mscse') is MSCSE coursework, and the Graduate
  // School treats the CSE MSCSE and Ph.D. as one graduate program (DGS
  // 2026-10-03), so it counts in full; 'neither' was extra and counts in full.
  const sharedWithBachelors: CapId[] = bsShare === 'both' || (program === 'phd' && spent === 'bs') ? ['sharedbs'] : [];
  // Not once the six are spent on the bachelor's and the MSCSE: no ruling can
  // make it count, so nothing is asked (the course is still refused by the
  // allowance, its line says why; review of the fix, 2026-10-29 — the review
  // request kept an item with nothing to decide).
  const bsPhdAsked = program === 'phd' && spent === 'bs' && spentOnBachelorsAndMasters(student) < BS_SHARED_CREDITS_MAX;
  const bsPhdDoubleCount =
    bsPhdAsked && !ticked
      ? 'the Graduate School’s 2026-09-22 answer to the department allows the sharing, but the Academic Code does not yet state it (Academic Code §4.6 writes the six-credit exception for an integrated bachelor’s/master’s program) — the DGS confirms'
      : undefined;
  const ugToGrApproval = ugToGrUnverified
    ? 'counts only if it was moved from undergraduate (UG) to graduate (GR) registration — approved by your advising dean and the Graduate School before your bachelor’s degree was conferred (Graduate School 4+1 guidance); your Notre Dame transcript does not show the move, so the DGS confirms it'
    : undefined;
  const extraApprovals = [plainBachelorsApproval, sectionThreeFiveApproval, bsPhdDoubleCount, ugToGrApproval, admissionTermConflict].filter((x): x is string => x !== undefined);
  // The approvals the DGS gives for this student (the tick settles them).
  const dgsApprovalAsked = verdict !== undefined && ((plainBachelorsSixk && program === 'phd') || sectionThreeFiveAsked || ugToGrAsked || bsPhdAsked || admissionConflictAsked);
  const dgsTicked = ticked && dgsApprovalAsked && extraApprovals.length === 0;
  const provisional = rule === undefined || shapeApproval !== undefined || extraApprovals.length > 0;
  // The Academic Code lets a Notre Dame undergraduate's graduate coursework
  // meet program requirements "with advanced approval from the graduate
  // program" (§4.6): the Courses tab's `yes` IS that approval (DGS 2026-10-03,
  // P1-transfer-eligibility-24), and a counted 60000-level course says so.
  const tickApproved = rule !== undefined && c.dgsApproved === true && shapeApproval === undefined && (() => { const s = priorNdShape(c.courseId, rule, program, false); return !('ineligibleReason' in s) && s.approvalPending !== undefined; })();
  // Only on the rules' own `yes` for this program (policy review round 3,
  // P3-fourplusone-7): a ticked case-by-case row was approved for this
  // student, and its tick sentence says so — the line used to claim the
  // rules said yes, then that they say case by case.
  const advanceApproval =
    !provisional && undergradLevel >= 6 && student.integratedBsMs === true && verdict === 'yes'
      ? 'counted on the course rules’ yes, which is the program’s advance approval for graduate coursework taken as an undergraduate (Academic Code §4.6)'
      : undefined;
  const approvalText =
    rule === undefined
      ? `not in the course rules — counted provisionally; needs DGS review${nonCseApproval ? `; ${nonCseApproval}` : ''}${extraApprovals.length > 0 ? `; ${extraApprovals.join('; ')}` : ''}`
      : [shapeApproval, ...extraApprovals].filter((x): x is string => x !== undefined).join('; ');
  return {
    ...extBase,
    ...(bsShare !== undefined ? { bsShare } : {}),
    ...(ugToGrUnverified ? { ugToGrUnverified: true as const } : {}),
    ...(admissionTermConflict !== undefined ? { admissionTermConflict: true as const } : {}),
    ...(dgsApprovalAsked ? { dgsApprovalAsked: true as const } : {}),
    ...(dgsTicked && !tickApproved ? { dgsTicked: true as const } : {}),
    pool: shape?.pool ?? 'regular',
    caps: [
      ...sharedWithBachelors,
      ...(belowSixty ? ['fourk' as CapId, ...(shape?.caps ?? []).filter((id) => id !== 'fourk')] : (shape?.caps ?? []).filter((id) => id !== 'fourk')),
      ...(unlistedNonCse ? ['noncse' as CapId] : []),
    ],
    tier: tierFor(grade, provisional),
    ...(rule === undefined ? { unknown: true as const } : {}),
    ...(approvalText !== '' ? { approvalPending: approvalText } : {}),
    ...(advanceApproval !== undefined ? { approvedNote: advanceApproval } : {}),
    ...(tickApproved ? { tickApproved: true as const } : {}),
  };
}

/** Credits of Notre Dame coursework the student says counted toward BOTH the
 * bachelor's degree and the MSCSE — the courses that used up the Graduate
 * School's two-degree allowance before the Ph.D. began (2026-09-22). Read off
 * the record, not the classification: the answer is the fact, whatever else
 * the course's line says. */
/** A Ph.D. student's course the bachelor's degree used, once the six shared
 * credits are spent on the bachelor's and the MSCSE: no ruling can make it
 * count toward the Ph.D. too, so it is neither asked about nor given a box
 * (#44; review of the fixes, 2026-10-29 — another approval on it still sent
 * it to the DGS with nothing to decide). */
export function bachelorsSixSpent(cc: ClassifiedCourse, student: Student): boolean {
  return student.program === 'phd' && cc.caps.includes('sharedbs') && cc.entry.countedToward === 'bs' && spentOnBachelorsAndMasters(student) >= BS_SHARED_CREDITS_MAX;
}
export function spentOnBachelorsAndMasters(student: Student): number {
  // A failed, withdrawn or audited row never counted toward the bachelor's
  // and the master's, whatever its answer says (red-team RT-067): the answer
  // is kept, not read, so a corrected grade brings it back.
  return student.courses
    .filter((c) => c.origin === 'transfer' && c.countedToward === 'both' && !countedTowardNoDegree(c.grade) && isNotreDameInstitution(c.institution))
    .reduce((sum, c) => sum + c.credits, 0);
}

const TIER_ORDER: Tier[] = ['definite', 'in_progress', 'provisional'];

/** Fill the caps. Order-independent by construction: courses are processed in
 * (tier, term, course id) order regardless of entry order, and multi-cap
 * courses get an exact best-permutation search (they are vanishingly rare —
 * after the DGS's Q5 answer every cap signature is a singleton). */
/** Where non-CSE credit the nine-credit allowance refuses goes: into the
 * total for the Ph.D. (§4.2 scopes the nine to "the course requirement" — F1,
 * 2026-09-12), nowhere for the MSCSE (§3.2, September 2026: the nine count
 * "toward both the graduate school's 30-credit requirement and the
 * department's 24-credit regular course requirement" — DGS 2026-10-03). */
export interface AllocateOptions {
  nonCseSpillsToTotal: boolean;
  /** The courses that fill §4.2's research seminar requirement — the
   * Ph.D.'s `phd_seminar_courses`, none on the MSCSE, which has no seminar
   * requirement. Any other seminar-type course counts toward the total only,
   * and its line says so (policy review 2026-10-04, P1-sheet-40: SOC 63270,
   * and on the MSCSE CSE 63801/63802, read "the research seminar requirement"). */
  seminarCourseIds?: readonly string[];
  /** Count §4.2's nine at Notre Dame and the MSCSE along the way from a
   * second pass over the Notre Dame courses alone (the Ph.D.; default on). */
  notreDameCounts?: boolean;
  /** This call is that second pass. */
  notreDameOnly?: boolean;
  /** The minimums the credit requirements need, from the rules sheet: where a
   * semester over Academic Code §3.8's maximum must leave credit uncounted,
   * the courses that complete a requirement keep the room (DGS 2026-10-31,
   * question 12 — keepWhatCompletes). */
  needs?: CreditNeeds;
  /** Courses that wait behind total-only credit for a semester's maximum,
   * chosen by keepWhatCompletes — the same in the Notre Dame-only pass, so
   * both passes refuse the same course. */
  yieldTo?: ReadonlySet<ClassifiedCourse>;
  /** Courses that take a semester's maximum first, ahead of every other course
   * of their tier still to be placed, chosen by keepWhatCompletes when no
   * course's yielding could reach them — the same in the Notre Dame-only pass. */
  firstIn?: ReadonlySet<ClassifiedCourse>;
}

/** The minimums the credit requirements need (a missing parameter leaves its
 * requirement out). */
export interface CreditNeeds {
  /** The regular-course credits: the Ph.D.'s 24, the MSCSE's 24. */
  regular?: number;
  /** The total: the Ph.D.'s 60, the MSCSE's 30. */
  total?: number;
  /** The MSCSE's project or thesis credits. */
  project?: number;
  /** Regular-course credits taken at Notre Dame: §4.2's nine, and the MSCSE
   * along the way's 24 when the student wants that award. */
  ndRegular?: readonly number[];
  /** Research credits taken at Notre Dame: the MSCSE along the way's 6, when
   * the student wants that award. */
  ndResearch?: number;
}

export function allocate(classified: ClassifiedCourse[], caps: CapSpec[], opts: AllocateOptions = { nonCseSpillsToTotal: true }): AllocationResult {
  const first = allocateOnce(classified, caps, opts);
  return opts.needs === undefined || opts.notreDameOnly === true ? first : keepWhatCompletes(classified, caps, opts, first);
}

const isTermCap = (id: CapId): boolean => id.startsWith('term:');
/** The caps whose room keepWhatCompletes gives first to the courses the
 * requirements still need: a semester's maximum (Academic Code §3.8; DGS
 * 2026-10-31, question 12) and the nine shared with another Notre Dame degree
 * (Academic Code §2.2; red-team RT-053, 2026-12-10 — filled in term and
 * course-number order, ticked regular courses beyond the 24 took it and a
 * ticked CSE 68901 read 0 of 6). */
const givesRoomByNeed = (id: CapId): boolean => isTermCap(id) || id === 'otherdegree';

/** Academic Code §3.8's maximum: "Keep the courses that complete
 * requirements" (DGS 2026-10-31, question 12 of the credit-transfer review).
 * Where a semester over its maximum must leave credit uncounted, the
 * allocator's own order — regular courses before research and other
 * total-only credit — could spend the room on a course whose requirements
 * were already complete while one a requirement still needed went uncounted:
 * a regular course beyond the 24 kept, the research the MSCSE along the way
 * needed cut. So a course of such a semester may yield its place: it waits
 * behind total-only credit, in both passes (yieldTo), when that brings more of
 * the requirements' minimums within reach at some certainty — completed,
 * with what is in progress, with what waits for a decision — and less of none.
 * The best such course first, one at a time, until none helps; among equals
 * the one that keeps the most credit, then the one last in the record's order
 * (term, then course number) — the order in which the maximum's room fills
 * (registrationCaps). A semester whose overload the student ticked has no cap,
 * so nothing here applies to it.
 *
 * When no course's yielding helps, a refused course may take the room first
 * instead (firstIn), under the same test (red-team RT-051/052, 2026-12-10): the
 * room one yield frees goes to the next refused course in the order, so a
 * sixth regular course ahead of the seminar (the project), or research no
 * requirement needs taking what a 1-credit seminar leaves, made every yield
 * fail — and adding a passed course turned a Met seminar or project row unmet.
 * A course taking the room first draws it from the courses last in the order.
 * Yields are tried first, so every record a yield already served reads as it
 * did; among equal courses taking the room first, the first in the record's
 * order. */
function keepWhatCompletes(classified: ClassifiedCourse[], caps: CapSpec[], opts: AllocateOptions, first: AllocationResult): AllocationResult {
  const needs = opts.needs!;
  const yieldTo = new Set(opts.yieldTo ?? []);
  const firstIn = new Set(opts.firstIn ?? []);
  let best = first;
  let bestScore = needsCoverage(best, needs, opts.seminarCourseIds ?? []);
  for (;;) {
    const cut = new Set(best.perCourse.filter((p) => p.excluded > 0).flatMap((p) => (p.boundCaps ?? []).filter(givesRoomByNeed)));
    if (cut.size === 0) return best;
    let found: { result: AllocationResult; score: number[]; course: ClassifiedCourse; first: boolean } | undefined;
    const consider = (course: ClassifiedCourse, first: boolean) => {
      const result = allocateOnce(classified, caps, first ? { ...opts, yieldTo, firstIn: new Set(firstIn).add(course) } : { ...opts, firstIn, yieldTo: new Set(yieldTo).add(course) });
      const score = needsCoverage(result, needs, opts.seminarCourseIds ?? []);
      if (!score.every((v, i) => v >= bestScore[i]! - 1e-6) || !score.some((v, i) => v > bestScore[i]! + 1e-6)) return;
      if (found === undefined || compareVectors([gain(score), ...kept(result)], [gain(found.score), ...kept(found.result)]) > 0) found = { result, score, course, first };
    };
    const placed = (c: ClassifiedCourse): boolean => yieldTo.has(c) || firstIn.has(c);
    for (const p of [...best.perCourse].reverse()) {
      if (placed(p.course) || p.countedRegular + p.countedOther <= 0 || !p.course.caps.some((id) => cut.has(id))) continue;
      consider(p.course, false);
    }
    if (found === undefined) {
      for (const p of best.perCourse) {
        if (placed(p.course) || p.excluded <= 0 || !(p.boundCaps ?? []).some((id) => cut.has(id))) continue;
        consider(p.course, true);
      }
    }
    if (found === undefined) return best;
    (found.first ? firstIn : yieldTo).add(found.course);
    best = found.result;
    bestScore = found.score;
  }
}

const gain = (score: number[]): number => score.reduce((sum, v) => sum + v, 0);
/** The credit an allocation keeps, beyond the minimums: the total, then the
 * regular-course credits, then those at Notre Dame, the research, the project. */
const kept = (r: AllocationResult): number[] => [r.total, r.regular, r.ndRegular, r.ndResearch, r.project].map((s) => s.definite + s.in_progress + s.provisional);
/** Lexicographic, on the credits' grid: positive when `a` is ahead. */
function compareVectors(a: number[], b: number[]): number {
  for (const [i, v] of a.entries()) if (Math.abs(v - b[i]!) > 1e-6) return v - b[i]!;
  return 0;
}

/** How much of each requirement's minimum an allocation reaches, at three
 * certainties — completed; with what is in progress; with what waits for a
 * decision too — one number per requirement and certainty, so two allocations
 * compare requirement by requirement. The research seminars count by course:
 * each listed seminar counted is one (§4.2 asks for each). */
function needsCoverage(r: AllocationResult, needs: CreditNeeds, seminarCourseIds: readonly string[]): number[] {
  const levels: ((s: TierSums) => number)[] = [(s) => s.definite, (s) => s.definite + s.in_progress, (s) => s.definite + s.in_progress + s.provisional];
  const tiersAt: Tier[][] = [['definite'], ['definite', 'in_progress'], ['definite', 'in_progress', 'provisional']];
  const buckets: [TierSums, number | undefined][] = [
    [r.regular, needs.regular],
    [r.total, needs.total],
    [r.project, needs.project],
    ...(needs.ndRegular ?? []).map((n): [TierSums, number] => [r.ndRegular, n]),
    [r.ndResearch, needs.ndResearch],
  ];
  const seminars = new Set(seminarCourseIds.map(canonicalCourseId));
  const out: number[] = [];
  for (const [i, level] of levels.entries()) {
    for (const [sums, need] of buckets) if (need !== undefined) out.push(Math.min(level(sums), need));
    if (seminars.size > 0) {
      const counted = new Set(
        r.perCourse
          .filter((p) => tiersAt[i]!.includes(p.course.tier) && p.countedRegular + p.countedOther > 0)
          .map((p) => canonicalCourseId(p.course.entry.courseId))
          .filter((id) => seminars.has(id)),
      );
      out.push(counted.size);
    }
  }
  return out;
}

function allocateOnce(classified: ClassifiedCourse[], caps: CapSpec[], opts: AllocateOptions): AllocationResult {
  const capRoom = new Map<CapId, number>();
  const capUsage: AllocationResult['capUsage'] = new Map();
  const capById = new Map<CapId, CapSpec>();
  for (const cap of caps) {
    capRoom.set(cap.id, cap.limit ?? 0);
    capUsage.set(cap.id, { used: 0, limit: cap.limit, excluded: [] });
    if (!capById.has(cap.id)) capById.set(cap.id, cap); // first spec wins, as the scans it replaces did
  }
  const capLabel = (id: CapId) => capById.get(id)?.label ?? id;

  const sums = {
    regular: { ...ZERO_SUMS },
    project: { ...ZERO_SUMS },
    seminar: { ...ZERO_SUMS },
    totalOnly: { ...ZERO_SUMS },
    total: { ...ZERO_SUMS },
    ndRegular: { ...ZERO_SUMS },
    ndResearch: { ...ZERO_SUMS },
    transfer: { ...ZERO_SUMS },
  };

  const allocations = new Map<ClassifiedCourse, CourseAllocation>();

  /** A cap the Parameters tab does not give a limit for. Its courses are not
   * counted — nothing may be granted on a guess — but they are not "over the
   * cap" either: the app cannot tell, and says so (CLAUDE.md: "A missing
   * parameter renders 'cannot evaluate', never a default"). Before this the
   * room was `limit ?? 0`, so a missing cap silently read as zero and painted
   * every affected course red (2026-09-09). */
  const missingLimitCap = (cc: ClassifiedCourse): CapId | undefined =>
    cc.caps.find((id) => capById.get(id)?.limit === undefined);

  /** An UNREVIEWED §5.2 candidate has no standing in any total yet (DGS
   * 2026-09-06: "every graduate course here is a candidate … until the DGS
   * has ruled", and the allocator "never ranks the candidates"). F1 is about
   * a settled credit the allowance refuses, not about a course whose place in
   * the record is still an open question — spilling a candidate's over-cap
   * credits into the total made the report contradict itself (red-team
   * 2026-09-13): the course's own line said "counts only if the DGS picks it"
   * while the 60-credit row had already counted it as pending. */
  const unreviewedCandidateOf = (cc: ClassifiedCourse): boolean =>
    cc.caps.includes('transfer') && cc.tier === 'provisional' && cc.entry.origin === 'transfer' && cc.transferable !== 'yes' && cc.ndPosting === undefined;
  /** A `yes` course a hold keeps waiting for the DGS (an S grade, after
   * admission, an interruption, …): the DGS decides it for this student, so
   * when the cap has no room for it, it is a candidate too — never ranked out
   * in red while an undecided course holds the room (credit-transfer review
   * 2026-10-28, #60). */
  const heldYesOf = (cc: ClassifiedCourse): boolean =>
    cc.caps.includes('transfer') && cc.tier === 'provisional' && cc.entry.origin === 'transfer' && cc.transferable === 'yes' && cc.ndPosting === undefined;
  /** …nor ANY §5.2 transfer credit, decided or not (DGS 2026-10-27: "Only 17
   * credits can be transferred now … If credits cannot be transferred because
   * of the non-CSE limit or others, only those credits should be
   * transferred"). Credit from another program reaches a Notre Dame degree
   * only by transfer, so the part the allowance refuses is not transferred and
   * counts toward nothing — the 60-credit row counted it while the §5.2 row
   * did not, and it never drew on §5.2's own cap. F1 stays for Notre Dame's
   * own courses; credit the Graduate School already posted (`ndPosting`) was
   * transferred, and keeps it. */
  const untransferredOf = (cc: ClassifiedCourse): boolean => unreviewedCandidateOf(cc) || (cc.caps.includes('transfer') && cc.ndPosting === undefined);

  /** What a course takes from the caps' rooms as they stand — pure, so the
   * order search (bestMultiOrder) and take() compute exactly the same thing.
   *
   * §4.2 / §3.2 scope the non-CSE allowance to "the course requirement": "Up
   * to nine (9) credits … may be used to satisfy the course requirement." A
   * credit that allowance refuses is still a passed graduate credit toward
   * the Graduate School's total of courses and research (F1, 2026-09-12 —
   * superseding the 2026-08-31 default for this one cap; the below-60000
   * allowance still refuses outright). That `spill` is still a credit of the
   * course, so the course's other caps limit it and are charged for it as
   * for a counted credit (credit-transfer review 2026-10-28, #3): a semester's
   * maximum, the non-degree twelve, the dual-degree nine, the two-degree six
   * and §5.2's own cap for posted credit — the 60 read past every one of them. */
  /** The nine shared with another Notre Dame degree goes to the courses the
   * Notre Dame-only pass gave it (red-team RT-272; DGS 2026-12-11, question
   * 23, option 2). A transfer outside CSE takes room in the non-CSE allowance
   * in this pass alone, so the order search here could give the nine's last
   * credits to another shared course: the course the other pass counted read
   * "over the 9-credit allowance" while it counted toward §4.2's nine at
   * Notre Dame — twelve shared credits serving a limit of nine. So a course
   * the nine refused there takes no more of it here than it took there; the
   * nine's room is the same in both passes, so every other course still finds
   * what it took there. Set below, once the Notre Dame-only pass has run;
   * undefined in that pass and on the MSCSE. */
  let nineShareOf: ((cc: ClassifiedCourse) => number | undefined) | undefined;
  const plan = (cc: ClassifiedCourse, roomOfCap: (id: CapId) => number): CapPlan => {
    const share = nineShareOf !== undefined && cc.caps.includes('otherdegree') ? nineShareOf(cc) : undefined;
    const roomOf = share === undefined ? roomOfCap : (id: CapId) => (id === 'otherdegree' ? Math.min(roomOfCap(id), share) : roomOfCap(id));
    const credits = cc.effectiveCredits ?? cc.entry.credits;
    const unknownCap = missingLimitCap(cc);
    const spillable = opts.nonCseSpillsToTotal && !untransferredOf(cc) && cc.pool === 'regular';
    const others = cc.caps.filter((id) => id !== 'noncse');
    const roomAfter = (taken: number) => (others.length === 0 ? Infinity : Math.min(...others.map((id) => Math.max(0, roomOf(id) - taken))));
    if (unknownCap !== undefined) {
      // A missing limit: nothing may be granted on a guess (2026-09-09). On
      // the Ph.D. a credit the non-CSE nine governs counts toward the total
      // whichever way the nine would have gone (F1), so it still does — only
      // the 24 and the nine at Notre Dame wait for the number (#42).
      const missing = cc.caps.filter((id) => capById.get(id)?.limit === undefined);
      // A missing limit reads as no room, so it is among the caps that bound.
      const noRoom = cc.caps.filter((id) => roomOf(id) <= 0);
      if (spillable && missing.every((id) => id === 'noncse')) {
        const spill = exactCredits(Math.min(credits, roomAfter(0)));
        const excluded = exactCredits(credits - spill);
        return { counted: 0, spill, excluded, boundCaps: [...new Set([...noRoom, ...(excluded > 0 ? others.filter((id) => roomOf(id) - spill <= 0) : [])])], unknownCap };
      }
      return { counted: 0, spill: 0, excluded: credits, boundCaps: noRoom, unknownCap };
    }
    const room = cc.caps.length === 0 ? Infinity : Math.min(...cc.caps.map((id) => Math.max(0, roomOf(id))));
    const counted = exactCredits(Math.min(credits, room));
    let excluded = exactCredits(credits - counted);
    let boundCaps = excluded > 0 ? cc.caps.filter((id) => roomOf(id) - counted <= 0) : [];
    let spill = 0;
    if (spillable && excluded > 0 && boundCaps.length > 0 && boundCaps.every((id) => id === 'noncse')) {
      spill = exactCredits(Math.min(excluded, roomAfter(counted)));
      excluded = exactCredits(excluded - spill);
      if (excluded > 0) boundCaps = [...boundCaps, ...others.filter((id) => roomOf(id) - counted - spill <= 0)];
    }
    return { counted, spill, excluded, boundCaps };
  };

  /** "over the 9-credit non-CSE cap and 15-credit semester maximum for Fall
   * 2026 (§4.2; Academic Code §3.8)" — each cap's own source (#71). */
  const overCaps = (ids: CapId[]): string => {
    const sections = [...new Set(ids.map((id) => capById.get(id)?.section ?? '').filter((x) => x !== ''))];
    // A CSE section after a Graduate School one names its document — bare, the
    // page reads it as the Code's (citations.ts; "Academic Code §4.4; CSE
    // §5.1" — review of the fixes, 2026-10-29).
    const named = sections.map((s, i) => (i > 0 && s.startsWith('§') && !sections[i - 1]!.startsWith('§') ? `CSE ${s}` : s));
    return `over the ${ids.map(capLabel).join(' and ')} (${named.join('; ')})`;
  };

  /** The semesters whose room a course of firstIn has taken (keepWhatCompletes). */
  const roomTakenFirst = new Set<CapId>();
  /** The courses that hold each cap's room so far, so a §5.2 candidate another
   * cap refused can say whether a pick could change it (red-team RT-054). */
  const capHolders = new Map<CapId, ClassifiedCourse[]>();
  const take = (cc: ClassifiedCourse) => {
    const { counted, spill, excluded, boundCaps, unknownCap } = plan(cc, (id) => capRoom.get(id) ?? 0);
    if (opts.firstIn?.has(cc) === true && counted + spill > 0) for (const id of cc.caps.filter(givesRoomByNeed)) roomTakenFirst.add(id);
    // On exactCredits' grid throughout, so a cap's last course takes the exact
    // remainder and a sum of exactly 24 is 24 (credit-transfer review 2026-10-28).
    const add = (t: TierSums, n: number) => {
      t[cc.tier] = exactCredits(t[cc.tier] + n);
    };
    for (const capId of cc.caps) {
      // The non-CSE allowance is charged what it admitted; every other cap the
      // whole credit that counts anywhere, the spill included (#3).
      const charge = capId === 'noncse' ? counted : exactCredits(counted + spill);
      capRoom.set(capId, exactCredits((capRoom.get(capId) ?? 0) - charge));
      if (charge > 0) capHolders.set(capId, [...(capHolders.get(capId) ?? []), cc]);
      const usage = capUsage.get(capId)!;
      usage.used = exactCredits(usage.used + charge);
      // Listed under the caps that refused it, not every cap it draws on (#11).
      if (boundCaps.includes(capId)) usage.excluded.push(cc.entry.courseId);
    }
    const isRegular = cc.pool === 'regular';
    const target =
      cc.pool === 'regular' ? sums.regular : cc.pool === 'project' ? sums.project : cc.pool === 'seminar' ? sums.seminar : sums.totalOnly;
    add(target, counted);
    add(sums.total, counted);
    if (spill > 0) {
      add(sums.totalOnly, spill);
      add(sums.total, spill);
    }
    // §4.2's nine at Notre Dame: courses taken in the program, and (DGS
    // 2026-09-22) the regular courses of the student's own Notre Dame MSCSE —
    // not a 4+1's undergraduate coursework (DGS 2026-09-13). Read from the
    // Notre Dame-only pass below; this pass's own count is that pass's.
    if (isRegular && (cc.entry.origin === 'nd' || cc.ndMastersCredit)) add(sums.ndRegular, counted);
    if (cc.entry.origin === 'nd' && (cc.rule?.courseType === 'research' || cc.rule?.courseType === 'project')) {
      add(sums.ndResearch, counted); // §4.5 along-the-way (DGS 2026-09-04)
    }
    // §5.2's running total counts only what §5.2's cap governs. Notre Dame
    // coursework taken as an undergraduate is filed as 'transfer' (it is not
    // this program's coursework) but is NOT transfer credit: the Graduate
    // School put it "above and beyond the usual 24" (2026-09-10). Counting it
    // here made the §5.2 row read "6 of 6 transfer credits counted" for a
    // student with no transfer credit at all. Posted credit's spill is
    // transferred credit too (#3).
    if (cc.entry.origin === 'transfer' && (cc.caps.includes('transfer') || cc.transferOutsideCap === true)) add(sums.transfer, exactCredits(counted + spill));

    const section = (id: CapId) => capById.get(id)?.section ?? '';
    // Name the cap that actually ran out, not every cap the course draws on
    // (2026-09-11): an all-non-CSE master's read "over the transfer-credit cap
    // and 9-credit non-CSE cap" with 15 of the 24 transfer credits still free.
    // A refused part beside a spill names the caps that refused it.
    const refusedBy = spill > 0 ? boundCaps.filter((id) => id !== 'noncse') : boundCaps;
    const spillReason = spill > 0 && unknownCap === undefined ? overCaps(['noncse']) : undefined;
    const excludedReason = unknownCap
      ? spill > 0
        ? `the rules sheet does not say what the ${capLabel(unknownCap)} is, so whether it counts toward regular courses cannot be checked yet — ask the DGS to fill it in (${section(unknownCap)})`
        : `the rules sheet does not say what the ${capLabel(unknownCap)} is, so this course cannot be counted yet — ask the DGS to fill it in (${section(unknownCap)})`
      : excluded > 0 && cc.caps.length > 0
        ? `${overCaps(refusedBy.length > 0 ? refusedBy : cc.caps)}${(() => {
            // The course gave way to one a requirement still needs (keepWhatCompletes):
            // a semester's room (W-CL641), or the nine shared with the other degree.
            const gaveWay = refusedBy.filter((id) => givesRoomByNeed(id) && ((opts.yieldTo?.has(cc) === true) || (opts.firstIn?.has(cc) !== true && roomTakenFirst.has(id))));
            if (gaveWay.length === 0) return '';
            return gaveWay.some(isTermCap) ? ' — the room went first to the courses your requirements still need' : ' — the allowance went first to the courses your requirements still need';
          })()}`
        : spillReason;
    // An UNREVIEWED transfer course is a candidate, whatever the cap did with
    // it here (DGS 2026-09-06): the DGS decides which courses transfer, so
    // the allocator's choice of which candidates fill the cap is not a
    // verdict — its line says "candidate", never "over the cap". The cap that
    // limits it is named (#32).
    const transferCandidate =
      unreviewedCandidateOf(cc) || (heldYesOf(cc) && excluded > 0 && unknownCap === undefined)
        ? (() => {
            const limiting = boundCaps.filter((id) => id !== 'transfer');
            // The line cites the cap it names beside §5.2 — the nine is §4.2's
            // (§3.2's) (review of the fixes, 2026-10-29): CSE sections first, so
            // a bare one is not read as the Code's (citations.ts).
            const named = [...limiting, ...(counted === 0 && cc.caps.includes('noncse') ? ['noncse' as CapId] : [])].map(section).filter((x) => x !== '');
            const cites = [...new Set([...named.filter((x) => x.startsWith('§')), '§5.2', ...named.filter((x) => !x.startsWith('§'))])];
            // A candidate that counts nothing because a cap other than §5.2's and
            // the nine is full — in practice §4.2's six below the 60000 level, for
            // a 40000-level course of an earlier Notre Dame program (red-team
            // RT-054): its line names that cap, and says no pick can add a credit
            // when none of the cap's room is held by another candidate.
            const other = counted === 0 ? limiting.filter((id) => id !== 'noncse') : [];
            const otherCap =
              other.length > 0
                ? { otherCap: other.map(capLabel).join(' and '), noPickHelps: !other.some((id) => (capHolders.get(id) ?? []).some((h) => unreviewedCandidateOf(h) || heldYesOf(h))) }
                : {};
            return { capLimit: capById.get('transfer')?.limit, ...(limiting.length > 0 ? { limitedBy: limiting.map(capLabel).join(' and ') } : {}), ...otherCap, cites };
          })()
        : undefined;
    allocations.set(cc, {
      course: cc,
      countedRegular: isRegular ? counted : 0,
      countedOther: (isRegular ? 0 : counted) + spill,
      excluded,
      ...(spill > 0 ? { overCapToTotal: spill } : {}),
      ...(boundCaps.length > 0 ? { boundCaps } : {}),
      ...(transferCandidate !== undefined ? { candidate: true as const } : {}),
      excludedReason,
      ndRegularCredits: 0,
      ...buildExplanation(
        cc,
        counted,
        excluded,
        excludedReason,
        transferCandidate,
        unknownCap !== undefined,
        capById.get('fourk'),
        spill,
        isSeminarCourse(cc.entry.courseId, opts.seminarCourseIds),
        spillReason,
      ),
    });
  };

  /** Which course takes a shared cap first when the counts tie (bestMultiOrder
   * keeps the first best order; singles go in this order): credit already
   * posted on the Notre Dame record — it has been transferred, so it takes its
   * share of §5.2's allowance before any course still to be requested (#4);
   * then transfer courses (DGS 2026-10-28: "Fill the transfer courses first");
   * then the program's own Notre Dame courses before earlier coursework, whose
   * place in the six or the nine changes nothing in the 24 or the 60 but
   * pushed a course of the program out of §4.2's nine at Notre Dame (#25);
   * then the classified order (tier, term, course). */
  const precedence = (a: ClassifiedCourse, b: ClassifiedCourse): number =>
    Number(a.ndPosting === undefined) - Number(b.ndPosting === undefined) ||
    Number(!a.caps.includes('transfer')) - Number(!b.caps.includes('transfer')) ||
    Number(a.entry.origin !== 'nd') - Number(b.entry.origin !== 'nd');

  // The Notre Dame-only pass first (the Ph.D.; see below): a non-CSE course it
  // counts as regular credit gains something there, so the main pass does not
  // set it behind total-only credit, and both passes give a semester's
  // maximum to the same course (a final check of the fixes, 2026-10-29: the
  // passes disagreed when transfers spent the nine in the main pass only; and
  // deferring it in both cost the nine at Notre Dame in 1,562 of 28,000
  // generated records).
  // A retake counting toward the nine meanwhile takes the place of the
  // attempt counted for everything else (DGS 2026-11-01, question 14): its
  // own classification, with the semester maximum its term's other courses
  // carry, and the attempt it replaces left out — one attempt per course
  // here too.
  const replaced = new Set(classified.flatMap((c) => (c.nineMeanwhile !== undefined ? [c.nineMeanwhile.replaces] : [])));
  const ndSource = new Map<ClassifiedCourse, ClassifiedCourse>();
  const ndPass =
    opts.notreDameOnly === true || opts.notreDameCounts === false
      ? undefined
      : allocateOnce(
          classified
            .filter((c) => (c.entry.origin === 'nd' || c.ndMastersCredit === true || c.notTransferCredit === true) && !replaced.has(c.entry))
            .map((c) => {
              if (c.nineMeanwhile === undefined) return c;
              const term: CapId = `term:${termIndex(c.entry.term)}`;
              const live = c.nineMeanwhile.live;
              const counted = caps.some((spec) => spec.id === term) && !live.caps.includes(term) ? { ...live, caps: [...live.caps, term] } : live;
              ndSource.set(counted, c);
              return counted;
            }),
          caps,
          { ...opts, notreDameOnly: true },
        );
  const regularAtNd = new Set(ndPass?.perCourse.filter((p) => p.countedRegular > 0).map((p) => p.course) ?? []);
  if (ndPass !== undefined && classified.some((c) => c.caps.includes('otherdegree'))) {
    // What the nine gave each course the Notre Dame-only pass refused part of
    // it (RT-272): the credit it counted anywhere there, the spill included —
    // what take() charges a cap other than the non-CSE allowance. A course
    // the nine did not limit there is not limited here: no other cap has more
    // room here than there, so it cannot take more of the nine. A retake
    // counting toward the nine meanwhile stands there for the attempt it
    // replaces, which is the one counted here (DGS 2026-11-01, question 14).
    const byEntry = new Map(classified.map((c) => [c.entry, c]));
    const shares = new Map<ClassifiedCourse, number>();
    for (const p of ndPass.perCourse) {
      if (!p.course.caps.includes('otherdegree')) continue;
      const source = ndSource.get(p.course) ?? p.course;
      const here = source.nineMeanwhile !== undefined ? byEntry.get(source.nineMeanwhile.replaces) : source;
      if (here === undefined) continue;
      shares.set(here, p.boundCaps?.includes('otherdegree') === true ? exactCredits(p.countedRegular + p.countedOther) : Infinity);
    }
    // A shared attempt that pass did not see (an attempt a retake replaces
    // there, the retake not shared) takes only what the nine left unused there.
    const unused = Math.max(0, exactCredits((capById.get('otherdegree')?.limit ?? 0) - (ndPass.capUsage.get('otherdegree')?.used ?? 0)));
    nineShareOf = (cc) => {
      const share = shares.get(cc) ?? unused;
      return share === Infinity ? undefined : share;
    };
  }
  for (const tier of TIER_ORDER) {
    // A passed grade below C never fills a cap or counts toward a sum
    // (passesCreditFloor — DGS decision 2026-09-12, Academic Code §4.3): such
    // a course still falls through to the "ineligible courses" loop below.
    const inTier = classified.filter((c) => c.tier === tier && c.pool !== 'none' && passesCreditFloor(c.entry.grade));
    // The courses the app chose to apply to both degrees fill their caps
    // first (2026-09-11): the choice is "best grade first", and the term
    // order below would otherwise hand §3.2's six credits to a weaker course
    // taken earlier, leaving the chosen one "over the cap".
    for (const cc of inTier.filter((c) => c.bsShare === 'both')) take(cc);
    // Credit toward a requirement of its own — regular courses, the project,
    // the research seminar — before credit toward the total only (#12, #28):
    // where the two compete for one allowance or a semester's maximum, the
    // first counts toward the 24 (30) and the total, the second toward the
    // total alone, so a research, seminar or independent-study course taking
    // the room first cost the 24 and gained nothing.
    // Credit already posted on the Notre Dame record has been transferred: it
    // takes its caps — §5.2's share above all — before any course still to be
    // requested, whatever its pool or its number of caps (credit-transfer
    // review 2026-10-28, #4; the review of the fix found a posted course
    // outside CSE, or a posted thesis, still losing its room).
    for (const cc of inTier.filter((c) => c.bsShare !== 'both' && c.ndPosting !== undefined)) take(cc);
    // A course keepWhatCompletes chose to take a semester's maximum first
    // (red-team RT-051/052): ahead of every other course still to be placed.
    for (const cc of inTier.filter((c) => c.bsShare !== 'both' && c.ndPosting === undefined && opts.firstIn?.has(c) === true).sort(precedence)) take(cc);
    const rest = inTier.filter((c) => c.bsShare !== 'both' && c.ndPosting === undefined && opts.firstIn?.has(c) !== true);
    // …ranked by the credit, not the pool: on the Ph.D. a regular course
    // outside CSE whose nine is already spent can only spill into the total,
    // so it is total-only credit and does not take a semester's room ahead of
    // a research course, whose credit also feeds the MSCSE along the way
    // (review of the fix, 2026-10-29).
    const spillOnly = (c: ClassifiedCourse): boolean => opts.nonCseSpillsToTotal === true && c.caps.includes('noncse') && (capRoom.get('noncse') ?? 0) <= 0;
    // A course the Notre Dame-only pass counts as regular credit keeps its place
    // whatever the nine's room here (red-team RT-050, 2026-12-10): transfer
    // credit of an earlier tier, or credit posted on the Notre Dame record,
    // spent the nine in this pass only, so the course went behind the research
    // and was refused here while that pass counted it and cut the research.
    const feedsRequirement = (c: ClassifiedCourse): boolean =>
      (!spillOnly(c) || regularAtNd.has(c)) && (c.pool === 'regular' || c.pool === 'project' || (c.pool === 'seminar' && isSeminarCourse(c.entry.courseId, opts.seminarCourseIds)));
    // A non-CSE course the nine has no room left for adds to the 60 alone, so
    // it waits behind total-only credit — the research course that also feeds
    // the MSCSE along the way — for a semester's maximum. Read when it is
    // taken: the nine is often spent by the same tier's courses (review of the
    // fixes, 2026-10-29: spillOnly, read at the tier's start, missed them).
    const waitsAsTotalOnly: ClassifiedCourse[] = [];
    const nowSpillOnly = (c: ClassifiedCourse): boolean => opts.nonCseSpillsToTotal === true && c.caps.includes('noncse') && c.caps.some((id) => id !== 'noncse') && (capRoom.get('noncse') ?? 0) <= 0;
    for (const [g, group] of [rest.filter(feedsRequirement), rest.filter((c) => !feedsRequirement(c))].entries()) {
      // Transfer courses fill the non-CSE allowance first (DGS 2026-10-28:
      // "Fill the transfer courses first … strictly better for the
      // students"): a transfer credit the allowance refuses counts toward
      // nothing, while a Notre Dame credit it refuses still counts toward the
      // 60 (F1), so a Notre Dame course whose only cap is that allowance joins
      // the order search, which counts the most credits — the 60 included —
      // and on a tie keeps `precedence`. §4.2's nine at Notre Dame does not
      // depend on this order: the Notre Dame-only pass below counts it.
      const yieldsToTransfer = (c: ClassifiedCourse): boolean => opts.nonCseSpillsToTotal === true && c.caps.length === 1 && c.caps[0] === 'noncse';
      // A course keepWhatCompletes chose to yield a semester's maximum waits
      // behind total-only credit too (DGS 2026-10-31, question 12).
      const yields = group.filter((c) => opts.yieldTo?.has(c) === true);
      const inOrder = group.filter((c) => opts.yieldTo?.has(c) !== true);
      const singles = inOrder.filter((c) => c.caps.length <= 1 && !yieldsToTransfer(c)).sort(precedence);
      const multis = inOrder.filter((c) => c.caps.length > 1 || yieldsToTransfer(c)).sort(precedence);
      for (const cc of singles) take(cc);
      for (const cc of bestMultiOrder(multis, new Map(capRoom), plan)) {
        if (g === 0 && nowSpillOnly(cc) && !regularAtNd.has(cc)) waitsAsTotalOnly.push(cc);
        else take(cc);
      }
      waitsAsTotalOnly.push(...yields);
    }
    for (const cc of waitsAsTotalOnly) take(cc);
  }

  // Ineligible courses still get a line — pool === 'none', or a passed grade
  // below the credit floor (DGS decision 2026-09-12, Academic Code §4.3): the
  // course still satisfies §4.4.1 core knowledge via isPassed() (unaffected,
  // read straight off ctx.classified), just no credit-hour requirement.
  for (const cc of classified) {
    if (cc.pool !== 'none' && passesCreditFloor(cc.entry.grade)) continue;
    // A retake counting toward the nine meanwhile (question 14): nothing in
    // this pass — the attempt it will replace counts here — and in progress
    // toward the nine, which the Notre Dame-only pass gives it below.
    if (cc.nineMeanwhile !== undefined) {
      allocations.set(cc, { course: cc, countedRegular: 0, countedOther: 0, excluded: 0, ndRegularCredits: 0, explanation: cc.ineligibleReason ?? '', mark: markForTier(cc.tier) });
      continue;
    }
    const belowCreditFloor = cc.pool !== 'none';
    const reason = belowCreditFloor
      ? 'a passed grade below C does not count toward any credit-hour requirement (Academic Code §4.3)'
      : cc.ineligibleReason;
    allocations.set(cc, {
      course: cc,
      countedRegular: 0,
      countedOther: 0,
      excluded: cc.entry.credits,
      excludedReason: reason,
      ndRegularCredits: 0,
      ...buildExplanation(cc, 0, cc.entry.credits, reason),
    });
  }

  const perCourse = classified.map((cc) => allocations.get(cc)!);
  // §4.2: "Regardless of any credits transferred, all Ph.D. students must take
  // at least nine (9) credits of regular courses at Notre Dame"; and §4.5's
  // MSCSE along the way counts only "credits … earned at Notre Dame", which
  // transferred credit never joins (DGS 2026-10-03). Both are counted as if
  // the courses taken here were the whole record — a second pass over them
  // alone — so transfer credit filling a shared allowance first (DGS
  // 2026-10-28) never costs them (credit-transfer review 2026-10-28, #2): the
  // award fell from 24 to 15 Notre Dame credits when three approved transfers
  // were added, and the nine from 15 to 6 for a student whose specialization
  // came from the Notre Dame bachelor's.
  if (opts.notreDameOnly === true || opts.notreDameCounts === false) return { perCourse, ...sums, capUsage };
  // Everything but transfer credit takes part: Notre Dame coursework from
  // before the program that is not transfer credit (undergraduate,
  // non-degree, before admission) shares the six and the nine with the
  // program's courses whatever is transferred, so it competes here too — left
  // out, a course it pushed out of the six "still counted" toward the nine
  // with no transfer on the record (review of the fix, 2026-10-29). Only the
  // courses taken here count toward the nine and the award.
  const atNd = ndPass!;
  const ndCredits = new Map(atNd.perCourse.map((p) => [ndSource.get(p.course) ?? p.course, p.countedRegular]));
  for (const p of perCourse) {
    const atNotreDame = p.course.entry.origin === 'nd' || p.course.ndMastersCredit === true;
    const nd = (p.course.nineMeanwhile?.live.pool ?? p.course.pool) === 'regular' && atNotreDame ? (ndCredits.get(p.course) ?? 0) : 0;
    p.ndRegularCredits = nd;
    // A course a transfer pushed out of the allowance says it still counts
    // here: refused here by the non-CSE allowance or §5.2's share, which
    // transfer credit fills first — never by the nine shared with another
    // degree, which both passes give to the same courses (red-team RT-272;
    // DGS 2026-12-11, question 23).
    const byTransfer = (p.boundCaps ?? []).some((id) => id === 'noncse' || id === 'transfer');
    if (nd > p.countedRegular && p.course.nineMeanwhile === undefined && byTransfer) {
      const whole = nd >= (p.course.effectiveCredits ?? p.course.entry.credits);
      p.explanation += `; ${whole ? 'it still counts' : `${formatCredits(nd)} of its credits still count`} toward the regular-course credits taken at Notre Dame — §4.2 counts those “regardless of any credits transferred”`;
    }
  }
  return { perCourse, ...sums, ndRegular: atNd.ndRegular, ndResearch: atNd.ndResearch, capUsage };
}

/** What a course takes from the caps (allocate's plan()). `spill` is the
 * part the non-CSE allowance refused that still counts toward the total (F1);
 * `excluded` what counts toward nothing. */
export interface CapPlan {
  counted: number;
  spill: number;
  excluded: number;
  boundCaps: CapId[];
  unknownCap?: CapId;
}

/** The processing order for the multi-cap courses that counts the most credits.
 *
 * Every order is still considered and the FIRST best one still wins, so the
 * answer is exactly what enumerating the permutations gave — but the search is
 * a depth-first walk with memoing and a bound instead of a materialised list of
 * n! orders. The old version built every permutation up front: 10 courses is
 * 3.6 million arrays, 11 is 40 million, and a student with eleven unreviewed
 * prior-program courses (a transfer candidate that is also non-CSE draws on two
 * caps, so it lands here) froze the page at load for minutes on end while the
 * browser allocated them — a renderer pinned at ~200% CPU and Chrome's "Page
 * Unresponsive" (DGS report 2026-09-16). The walk below visits each remaining
 * set × cap-room state once.
 *
 * Why the result is unchanged: the credits a course takes depend only on the
 * room left when its turn comes, so what an order is worth from here on depends
 * only on (which courses are left, how much room each cap has) — never on how
 * the prefix got there. Children are visited in array order, which is
 * lexicographic permutation order, and a candidate replaces the best only when
 * it counts STRICTLY more, so the first best order is the one that survives —
 * and a branch whose optimistic bound cannot beat the best is skipped, which
 * can never discard a strictly better order. */
export function bestMultiOrder(
  multis: ClassifiedCourse[],
  roomSnapshot: Map<CapId, number>,
  /** allocate's own plan(), so the search counts exactly what take() will —
   * the spill into the total and its charge to the other caps included. */
  plan: (cc: ClassifiedCourse, roomOf: (id: CapId) => number) => CapPlan,
): ClassifiedCourse[] {
  const n = multis.length;
  if (n <= 1) return multis;
  // Only the caps these courses actually draw on take part in the state.
  const capIds = [...new Set(multis.flatMap((c) => c.caps))];
  const startRooms = capIds.map((id) => roomSnapshot.get(id) ?? 0);
  const capIndex = new Map(capIds.map((id, k) => [id, k]));
  /** What an order is worth: the credits the caps admit, then — on a tie —
   * everything that counts anywhere, the non-CSE allowance's spill into the
   * total (F1) included. That second figure is why a transfer course takes
   * the allowance before a Notre Dame course (DGS 2026-10-28): either admits
   * the same credits, but the Notre Dame course's refused credit still counts
   * toward the 60 and the transfer's does not. */
  type Score = { counted: number; total: number };
  const beats = (a: Score, b: Score): boolean => a.counted > b.counted || (a.counted === b.counted && a.total > b.total);
  // Courses plan() cannot tell apart — the same caps and credits, and the
  // same spill behaviour (probed with no room left in the nine) — are one TYPE:
  // a state is how many of each type remain, and of two of one type the first
  // in the list goes first, as the full search would choose on a tie (final
  // check of the fixes, 2026-10-29: twenty one-credit transfers outside CSE
  // took five seconds as twenty different courses).
  const roomsOf = (rooms: number[]) => (id: CapId): number => rooms[capIndex.get(id)!]!;
  const probe = (cc: ClassifiedCourse): string => {
    const t = plan(cc, (id) => (id === 'noncse' ? 0 : 1e9));
    return `${[...cc.caps].sort().join('+')}|${cc.effectiveCredits ?? cc.entry.credits}|${t.counted}|${t.spill}|${t.excluded}`;
  };
  const typeKeys = new Map<string, number>();
  const typeOf = multis.map((cc) => {
    const key = probe(cc);
    if (!typeKeys.has(key)) typeKeys.set(key, typeKeys.size);
    return typeKeys.get(key)!;
  });
  const sample = [...typeKeys.values()].map((t) => multis[typeOf.indexOf(t)]!);
  const drawsOn = sample.map((cc) => capIds.map((id) => cc.caps.includes(id)));
  // Spill never draws on the nine, so a type that cannot spill is bounded by it.
  const spills = sample.map((cc) => plan(cc, (id) => (id === 'noncse' ? 0 : 1e9)).spill > 0);
  const memo = new Map<string, { score: Score; order: number[] }>();
  // A bound on the work, whatever the record (review of the fixes, 2026-10-29:
  // an over-maximum semester with Notre Dame courses outside CSE beside many
  // non-CSE transfers ran the browser out of memory). Past it, the rest of the
  // search takes the courses in their order — the same verdict every time.
  let work = 0;
  const WORK_LIMIT = 20_000;
  const charge = (r: number[], cc: ClassifiedCourse, t: CapPlan): void => {
    for (const id of cc.caps) r[capIndex.get(id)!] = exactCredits(r[capIndex.get(id)!]! - (id === 'noncse' ? t.counted : t.counted + t.spill));
  };
  const inOrder = (remaining: number[], rooms: number[]): { score: Score; order: number[] } => {
    let counted = 0;
    let total = 0;
    const r = rooms.slice();
    for (const i of remaining) {
      const t = plan(multis[i]!, roomsOf(r));
      charge(r, multis[i]!, t);
      counted = exactCredits(counted + t.counted);
      total = exactCredits(total + t.counted + t.spill);
    }
    return { score: { counted, total }, order: [...remaining] };
  };
  /** The best score obtainable from `all`, and the first order that gets
   * there. `rooms` is this state's room per cap, in capIds order. */
  const solve = (all: number[], rooms: number[]): { score: Score; order: number[] } => {
    if (all.length === 0) return { score: { counted: 0, total: 0 }, order: [] };
    // What each type would take at the rooms as they stand. Rooms only fall
    // as courses are taken, and what a course counts — and counts anywhere,
    // its spill included — never rises as they fall: a course that takes
    // nothing now takes nothing later, so it goes last and out of the state.
    const nowByType = sample.map((cc) => plan(cc, roomsOf(rooms)));
    const takes = (i: number): boolean => nowByType[typeOf[i]!]!.counted + nowByType[typeOf[i]!]!.spill > 0;
    const remaining = all.filter(takes);
    const idle = all.filter((i) => !takes(i));
    if (remaining.length === 0) return { score: { counted: 0, total: 0 }, order: idle };
    const count = sample.map(() => 0);
    for (const i of remaining) count[typeOf[i]!]! += 1;
    const key = count.join(',') + '|' + rooms.join(',');
    const hit = memo.get(key);
    // The memo holds an order of TYPES; this state's courses of each type go
    // in their list order.
    const realise = (types: number[]): number[] => {
      const queue = sample.map(() => [] as number[]);
      for (const i of remaining) queue[typeOf[i]!]!.push(i);
      return types.map((t) => queue[t]!.shift()!);
    };
    if (hit) return { score: hit.score, order: [...realise(hit.order), ...idle] };
    if (++work > WORK_LIMIT) return (({ score, order }) => ({ score, order: [...order, ...idle] }))(inOrder(remaining, rooms));
    // An optimistic ceiling for the whole state: no order beats the sum of
    // what each course takes now — nor, cap by cap, a cap's room plus what the
    // courses NOT drawing on it take (a semester's maximum shared by every
    // course was counted once per course, and the search never pruned —
    // review of the fixes, 2026-10-29); for the nine, the total of the
    // courses that cannot spill is bounded by it too.
    let counted = 0;
    let total = 0;
    count.forEach((c, t) => {
      counted += c * nowByType[t]!.counted;
      total += c * (nowByType[t]!.counted + nowByType[t]!.spill);
    });
    capIds.forEach((id, k) => {
      let outCounted = 0;
      let outTotal = 0;
      let unbounded = 0;
      count.forEach((c, t) => {
        if (!drawsOn[t]![k]) {
          outCounted += c * nowByType[t]!.counted;
          outTotal += c * (nowByType[t]!.counted + nowByType[t]!.spill);
        } else if (spills[t]) unbounded += c * (nowByType[t]!.counted + nowByType[t]!.spill);
      });
      counted = Math.min(counted, rooms[k]! + outCounted);
      total = Math.min(total, rooms[k]! + outTotal + (id === 'noncse' ? unbounded : 0));
    });
    // …and the semesters' maximums together (red-team RT-160, 2026-12-10): a
    // course draws on one semester's maximum at most, so the courses of each
    // semester take no more than its room, and the rest what they take now.
    // Cap by cap, each semester's bound counted every other semester in full,
    // so with two or three over-maximum semesters of courses of differing
    // credits the search hardly pruned — a three-semester record ran for a
    // minute at every change.
    {
      const termCounted = capIds.map(() => 0);
      const termTotal = capIds.map(() => 0);
      let freeCounted = 0;
      let freeTotal = 0;
      count.forEach((c, t) => {
        const k = capIds.findIndex((id, j) => isTermCap(id) && drawsOn[t]![j]);
        const takesCounted = c * nowByType[t]!.counted;
        const takesTotal = c * (nowByType[t]!.counted + nowByType[t]!.spill);
        if (k < 0) {
          freeCounted += takesCounted;
          freeTotal += takesTotal;
        } else {
          termCounted[k] = termCounted[k]! + takesCounted;
          termTotal[k] = termTotal[k]! + takesTotal;
        }
      });
      capIds.forEach((id, k) => {
        if (!isTermCap(id)) return;
        freeCounted += Math.min(rooms[k]!, termCounted[k]!);
        freeTotal += Math.min(rooms[k]!, termTotal[k]!);
      });
      counted = Math.min(counted, freeCounted);
      total = Math.min(total, freeTotal);
    }
    const ceiling: Score = { counted: exactCredits(counted), total: exactCredits(total) };
    let best: { score: Score; order: number[] } | undefined;
    const tried = new Set<number>();
    for (const i of remaining) {
      if (best && !beats(ceiling, best.score)) break; // no child can strictly beat it
      if (tried.has(typeOf[i]!)) continue; // the first of each type stands for the rest
      tried.add(typeOf[i]!);
      const cc = multis[i]!;
      const taken = nowByType[typeOf[i]!]!;
      const nextRooms = rooms.slice();
      charge(nextRooms, cc, taken);
      const sub = solve(remaining.filter((x) => x !== i), nextRooms);
      // On the same grid as take(), so two equally good orders tie exactly
      // and the first one wins, as it should.
      const score: Score = { counted: exactCredits(taken.counted + sub.score.counted), total: exactCredits(taken.counted + taken.spill + sub.score.total) };
      if (!best || beats(score, best.score)) best = { score, order: [i, ...sub.order] };
    }
    // No room anywhere: every remaining course counts zero, in array order.
    const result = best ?? { score: { counted: 0, total: 0 }, order: [...remaining] };
    memo.set(key, { score: result.score, order: result.order.filter((i) => remaining.includes(i)).map((i) => typeOf[i]!) });
    return { score: result.score, order: [...result.order.filter((i) => remaining.includes(i)), ...idle] };
  };
  const { order } = solve(
    multis.map((_, i) => i),
    startRooms,
  );
  return order.map((i) => multis[i]!);
}

/** The three live states a counted course can be in (DGS 2026-09-13): earned,
 * being taken now, or waiting on an approval. They were one amber mark until
 * then. */
const markForTier = (tier: Tier): CourseMark =>
  tier === 'definite' ? 'counts' : tier === 'in_progress' ? 'in_progress' : 'pending';

/** The per-course line and its colour (DGS request 2026-09-06). A credit that
 * is only counted PROVISIONALLY — until an advisor/DGS approval — is not
 * presented as counting: its line leads with "pending DGS review — would
 * count …", amber; an in-progress credit leads with "in progress — will
 * count … when passed", amber; a definite credit "counts toward …", green;
 * a credit that earns nothing "not counted — …", red. The mark is what the
 * page paints; the words carry the same fact for print and copies. */
/** The line as two: what the course does for CREDIT, and — for a Ph.D.
 * student's course that also serves §4.4.1 — what it does for the QUALIFIER,
 * each with its own mark (DGS 2026-09-27: "2 is fine"). Until then one line
 * carried both, and a red ✕ sat beside "satisfies the … core-knowledge
 * requirement" while the §4.4.1 card read Met from the same course. The core
 * clause the classifier appends ("; satisfies the … core-knowledge requirement
 * (§4.4.1) …") moves to the second line; a line that consists of that clause
 * alone (an undergraduate course that never claimed credit) stays as it was,
 * and so does the 2026-09-11 rule that a "not counted" credit line is never
 * green — the qualifier line is where the green goes. */
function buildExplanation(...args: Parameters<typeof buildExplanationText>): Pick<CourseAllocation, 'explanation' | 'mark' | 'also' | 'qualifier'> {
  const r = buildExplanationText(...args);
  const m = /; ((?:the same review can confirm|satisfies|may still satisfy) [^;]*core-knowledge requirement[^;]*)/.exec(r.explanation);
  if (!m) return r;
  const text = (r.explanation.slice(0, m.index) + r.explanation.slice(m.index + m[0].length)).trim();
  if (text === '') return r;
  const clause = m[1]!;
  const qualifierMark: CourseMark = /^satisfies/.test(clause) ? 'counts' : 'pending';
  const mark: CourseMark = /^not counted yet/.test(text) ? 'pending' : /^not counted/.test(text) ? 'excluded' : r.mark;
  return { ...r, explanation: text, mark, qualifier: { mark: qualifierMark, text: clause } };
}

/** What a transfer course's line says of its printed mark: a letter the DGS's
 * table for the university gave the mark is the DGS's reading; another letter
 * is the student's own, and the line says what the table reads (DGS
 * 2026-12-05: the Universities tab's grade_scale); with no table, the letter
 * is the student's own reading, for the DGS to check against §5.2's B (policy
 * review 2026-10-03, P1-transfer-eligibility-7). On every line that counts or
 * waits, not only a fully counted one (red-team RT-264, 2026-12-10). A waiting
 * line leaves out the agreeing clause (`agreeing` false): it has nothing to
 * correct, and its words stay as they were. */
function markSentence(cc: ClassifiedCourse, agreeing = true): string | undefined {
  if (!(cc.entry.origin === 'transfer' && cc.entry.transcriptMark && GRADES.includes(cc.entry.grade))) return undefined;
  const entered = cc.entry.grade === 'IP' ? 'in progress' : cc.entry.grade;
  if (cc.scaleGrade === cc.entry.grade) return agreeing ? `the transcript’s mark “${cc.entry.transcriptMark}” reads as ${cc.entry.grade} by the DGS’s table for this university` : undefined;
  if (cc.scaleGrade !== undefined) return `${entered} is your own reading of the transcript’s mark “${cc.entry.transcriptMark}” — the DGS’s table for this university reads it as ${cc.scaleGrade}; the DGS checks it against the B that §5.2 requires`;
  return `${entered} is your own reading of the transcript’s mark “${cc.entry.transcriptMark}” — the DGS checks it against the B that §5.2 requires`;
}

function buildExplanationText(
  cc: ClassifiedCourse,
  counted: number,
  excluded: number,
  excludedReason?: string,
  transferCandidate?: { capLimit: number | undefined; limitedBy?: string; otherCap?: string; noPickHelps?: boolean; cites?: string[] },
  /** A cap this course draws on whose limit the Parameters tab is missing:
   * amber and honest, never the red "over the cap" (2026-09-09). */
  capLimitMissing?: boolean,
  /** The cap on courses below the 60000 level, so the line can name its own
   * degree's § and credit limit (§3.2's for the MSCSE, §4.2's for the
   * Ph.D. — 2026-09-11). */
  fourkCap?: CapSpec,
  /** Credits the non-CSE cap refused that still count toward the total (F1);
   * `excluded` is then what counts toward nothing. */
  spilled = 0,
  /** The course fills the Ph.D.'s research seminar requirement (one of
   * `phd_seminar_courses`); any other seminar-type course feeds the total only. */
  fillsSeminar = false,
  /** Why the spilled credits are not regular-course credit ("over the
   * 9-credit non-CSE cap (§4.2)"). */
  spillReason?: string,
): Pick<CourseAllocation, 'explanation' | 'mark' | 'also'> {
  const parts: string[] = [];
  if (capLimitMissing && spilled === 0) return { explanation: excludedReason ?? 'cannot be counted yet — a cap is missing from the rules sheet', mark: 'pending' };
  const poolName =
    cc.pool === 'regular'
      ? 'regular courses'
      : cc.pool === 'project'
        ? 'the project/thesis requirement'
        : cc.pool === 'seminar' && fillsSeminar
          ? 'the research seminar requirement'
          : 'the total-credit requirement only';
  const total = cc.effectiveCredits ?? cc.entry.credits;
  // What a cap refused beside what it let count: a ✕ line of its own (DGS
  // 2026-12-22) — not on a §5.2 candidate, which no cap has refused yet (2026-09-06).
  const refused = counted + spilled > 0 && excluded > 0 ? { also: [{ mark: 'excluded' as const, text: `${formatCredits(excluded)} of ${formatCredits(total)} credits not counted — ${excludedReason ?? ''}` }] } : {};
  if (transferCandidate) {
    // Every unreviewed graduate course from a prior program is a CANDIDATE
    // for transfer credit until the DGS rules (DGS 2026-09-06: only
    // CSE-related courses transfer, the DGS decides which, up to the cap) —
    // amber, and never "over the cap", whichever candidates the allocator
    // happened to fit under the cap for the running totals.
    // The general rule (CSE-related only, the DGS decides, the cap) is said
    // once above the transcript's group in the coursework card; each line
    // carries only what is specific to the course.
    const capWord = transferCandidate.capLimit !== undefined ? `${transferCandidate.capLimit}-credit ` : '';
    const fate =
      counted > 0 && excluded === 0
        ? `would count toward ${poolName} (${formatCredits(counted)} cr) if approved`
        : counted > 0
          ? `would count ${formatCredits(counted)} of ${formatCredits(total)} credits toward ${poolName} if approved (the ${transferCandidate.limitedBy ?? `${capWord}transfer allowance`} limits the rest)`
          : transferCandidate.otherCap !== undefined
            ? transferCandidate.noPickHelps === true
              ? `would add no credit even if approved — your other courses fill the ${transferCandidate.otherCap}, so it could only take the place of one of them`
              : `counts only if the DGS picks it — together the candidates exceed the ${transferCandidate.otherCap}`
            : `counts only if the DGS picks it — together the candidates exceed the ${cc.caps.includes('noncse') ? 'non-CSE allowance or the ' : ''}${capWord}transfer allowance`;
    const coreNote = /; (the same review can confirm|satisfies) [^;]*core-knowledge requirement[^;]*/.exec(cc.approvalPending ?? '')?.[0] ?? '';
    // The two facts the pending text carries that the student must see on the
    // line itself (2026-09-11): a ticked checkbox that cannot apply to an
    // unreviewed course, and credits printed in a system the sheet does not
    // know yet.
    // Since 2026-10-03 the flag, not the pending text, says so (P1-units-4plus1-c7).
    const creditNote = cc.creditsAsPrinted ? `; ${'credits as your transcript prints them — the DGS converts quarter, trimester or other units (§5.2 pro-rata)'}` : '';
    // An Incomplete from another university says so on its own line (P3-ac-4-1, 2026-10-05).
    const incompleteNote = cc.outsideIncomplete ? `; ${outsideIncompleteNote(cc.entry)} — the DGS decides once the grade is final` : '';
    // Any other §5.2 hold, said as the transfer card and the review request
    // say it (#72): a ticked box beside "if approved" was left unexplained. A
    // held `yes` course (#60) says its whole pending reason, which carries
    // every hold on it.
    const heldYes = cc.transferable === 'yes' && cc.approvalPending !== undefined;
    const holdNote = heldYes ? `; ${cc.approvalPending!.replace(/^waiting for the DGS — /, '')}` : cc.transferHold !== undefined ? `; ${cc.transferHold}` : '';
    // A letter the student chose for the printed mark (red-team RT-264).
    const markNote = ((m) => (m !== undefined ? `; ${m}` : ''))(markSentence(cc, false));
    return {
      // A Notre Dame course here is one from the student's EARLIER Notre Dame
      // program (red-team wording table, 2026-09-12): say so, since its
      // "Where" cell reads Taken at Notre Dame.
      // The status first, in the words the Approvals row and the emails use
      // (clarity review 2026-09-26): what is being waited for, then what the
      // course would do. "Candidate" is the DGS's word for it; the §5.2
      // paragraph above the group says it once.
      explanation: `waiting for the DGS — ${fate}${isNotreDameInstitution(cc.entry.institution) ? ' — a course from your earlier Notre Dame program' : ''} (${(transferCandidate.cites ?? ['§5.2']).join('; ')})${heldYes || cc.transferHold !== undefined ? '' : incompleteNote}${holdNote}${creditNote}${markNote}${heldYes ? '' : coreNote}`,
      mark: 'pending',
    };
  }
  // A transfer the DGS has ALREADY ruled transferable (ExternalCourses tab)
  // is not "pending DGS review": it is pre-approved and waits only for the
  // Grad Admin's processing (DGS 2026-09-07 — until then one line said both
  // "would count … once approved" and "pre-approved").
  const preApproved = cc.tier === 'provisional' && /^approved by the DGS/.test(cc.approvalPending ?? '');
  // A dual-degree course whose only wait is the Graduate School's approval of
  // the plan of study (DGS Handbook §2.9; 2026-10-04) names the Graduate
  // School, not the DGS, as the one it waits for.
  const graduateSchoolOnly = cc.tier === 'provisional' && /^also counts toward your other degree/.test(cc.approvalPending ?? '') && !(cc.approvalPending ?? '').includes('; ');
  const lead = preApproved
    ? 'approved by the DGS — will count'
    : graduateSchoolOnly
      ? 'waiting for the Graduate School — would count'
      : cc.tier === 'provisional'
        ? 'waiting for the DGS — would count'
        : cc.tier === 'in_progress'
          ? 'in progress — will count'
          : 'counts';
  const unlisted = /^not in the course rules yet/.test(cc.approvalPending ?? '');
  const tail = preApproved
    ? ' as transfer credit once the Grad Admin has recorded it'
    : cc.tier === 'provisional'
      ? unlisted
        ? ' once the DGS has added it to the course rules'
        : ' once approved'
      : cc.tier === 'in_progress'
        ? ' when passed'
        : '';
  let mark: CourseMark;
  // The non-CSE cap's limit is missing, but on the Ph.D. the course counts
  // toward the total either way (F1; credit-transfer review 2026-10-28, #42).
  if (capLimitMissing) return { explanation: `${lead} toward the total-credit requirement (${formatCredits(spilled)} cr)${tail}; ${excludedReason ?? ''}`, mark: 'pending' };
  if (spilled > 0) {
    mark = markForTier(cc.tier);
    const how = counted > 0 ? `${lead} ${formatCredits(counted)} of ${formatCredits(total)} credits toward ${poolName} and ${formatCredits(spilled)} toward the total-credit requirement only${tail}` : `${lead} toward the total-credit requirement only (${formatCredits(spilled)} cr)${tail}`;
    parts.push(`${how} — ${spillReason ?? 'beyond the non-CSE allowance'} — the allowance limits regular-course credit, not the total`);
    const spilledMark = markSentence(cc);
    if (spilledMark !== undefined) parts.push(spilledMark);
    return { explanation: parts.join('; '), mark, ...refused };
  }
  if (counted > 0 && excluded > 0) {
    mark = markForTier(cc.tier);
    // Every conditional lead already ends in the bare "count" ("would count",
    // "will count"); only the definite lead is "counts", and the rewrite that
    // used to sit here hit exactly that one, so a passed course partly over a
    // cap read "count 1 of 4 credits toward regular courses" (2026-09-09).
    parts.push(`${lead} ${formatCredits(counted)} of ${formatCredits(total)} credits toward ${poolName}${tail}`);
    // The part that counts still has to be sent: the approved note stays, as
    // on a whole course (credit-transfer review 2026-10-28, #54).
    if (cc.approvedNote) parts.push(cc.approvedNote);
    const partMark = markSentence(cc);
    if (partMark !== undefined) parts.push(partMark);
  } else if (counted > 0) {
    mark = markForTier(cc.tier);
    parts.push(`${lead} toward ${poolName} (${formatCredits(counted)} cr)${tail}`);
    if (cc.ndPosting !== undefined && cc.effectiveCredits !== undefined && cc.effectiveCredits !== cc.entry.credits) {
      parts.push(`counted as ${formatCredits(cc.effectiveCredits)} ND ${cc.effectiveCredits === 1 ? 'credit' : 'credits'}, as your Notre Dame record shows them (the ${cc.entry.institution ?? 'other'} transcript shows ${formatCredits(cc.entry.credits)})`);
    } else if (cc.effectiveCredits !== undefined && cc.effectiveCredits !== cc.entry.credits) {
      // How the number came about: the DGS's fixed value for the course, the
      // DGS's credit_factor for the university (DGS 2026-12-05), or the
      // Graduate School's factor for a quarter or trimester system.
      const how = !cc.creditsConverted
        ? 'per the DGS’s value for this course'
        : cc.convertedFrom === 'factor'
          ? `at × ${formatCredits(cc.conversionFactor ?? 1)}, the DGS’s conversion for this university`
          : `converted from the ${cc.convertedFrom ?? 'quarter'} system at ${creditSystemFactorLabel(cc.conversionFactor ?? 1)}${cc.creditSystemSource === 'transcript' ? ` — your transcript says ${cc.convertedFrom ?? 'quarter'} terms; the DGS’s decision for the university can correct this` : cc.creditSystemSource === 'student' ? ` — you chose ${cc.convertedFrom ?? 'quarter'} terms when importing; the DGS’s decision for the university can correct this` : ''}`;
      parts.push(`counted as ${formatCredits(cc.effectiveCredits)} ND ${cc.effectiveCredits === 1 ? 'credit' : 'credits'} ${how} (transcript shows ${formatCredits(cc.entry.credits)}; §5.2)`);
    }
    // The cap covers both levels below 60000 since 2026-09-09, so the line
    // must name the course's OWN level: a 50000-level bridge course was
    // telling the student it "uses the 40000-level allowance".
    if (cc.caps.includes('fourk')) {
      const level = levelOf(cc.entry, cc.rule);
      // The § is the degree's: §3.2 for the MSCSE, §4.2 for the Ph.D. Both it
      // and the number of credits come from the cap the audit built, so the
      // line cannot drift from the Parameters tab (2026-09-11).
      const limit = fourkCap?.limit !== undefined ? `${formatCredits(fourkCap.limit)} credits, ` : '';
      parts.push(
        `uses the ${Number.isFinite(level) ? `${level}0000-level` : 'below-60000'} allowance (${limit}${fourkCap?.section ?? '§4.2'})`,
      );
    }
    if (cc.caps.includes('noncse')) parts.push('uses the non-CSE allowance');
    if (cc.approvedNote) parts.push(cc.approvedNote);
    if (cc.dgsTicked) parts.push('approved by the DGS for you, as you ticked on the course (the DGS office holds the record)');
    // Not on credit from the Notre Dame record: its own note already says the
    // DGS confirmed it, as ticked (round 5, item 9; DGS 2026-10-14).
    // …and not while a record-level hold waits for its own ruling: the box then
    // reads unticked (round 5 verification; 29 (b)).
    if (cc.tickApproved && !cc.caps.includes('transfer') && cc.ndPosting === undefined && !holdAwaitsRuling(cc)) parts.push('approved by the DGS for you, as you ticked on the course (the course rules say case by case; the DGS office holds the record)');
    // The credit system is unknown (no row, a blank or rejected credit_system) and
    // nd_credits does not fix the number (DGS 2026-10-03, P1-units-4plus1-c7).
    if (cc.creditsAsPrinted) parts.push('credits as your transcript prints them — the DGS converts quarter, trimester or other units (§5.2 pro-rata)');
    // A letter the student chose for a mark the app could not map (policy
    // review 2026-10-03, P1-transfer-eligibility-7): said on the line, so the
    // DGS checks the conversion against §5.2's B rather than taking it as read.
    // A letter the DGS's table for the university gave the mark (DGS
    // 2026-12-05: the Universities tab's grade_scale) is the DGS's reading,
    // not the student's; a letter that differs from the table — entered by
    // hand, or the table changed since the import — says what the table reads.
    const countedMark = markSentence(cc);
    if (countedMark !== undefined) parts.push(countedMark);
    // What the course WILL apply to — said in those words (DGS 2026-09-11:
    // "clear enough for students to know that courses WILL apply to both BS &
    // MSCSE or WILL apply to only MSCSE, instead of 'already counted'").
    if (cc.bsShare === 'both') parts.push(`will apply to both your bachelor’s degree and your MSCSE — one of the courses chosen for the six credits shared with your bachelor’s degree (${levelOf(cc.entry, cc.rule) >= 6 ? '§3.5' : 'the Graduate School’s written answer, 2026-09-10'})`);
    else if (cc.bsShare === 'mscse') parts.push('will apply to your MSCSE only');
    // The Ph.D.'s answers (Graduate School through the DGS, 2026-09-22): the
    // course's second degree is said on the line, with the rule that lets it.
    else if (cc.caps.includes('sharedbs')) parts.push('counts toward both your bachelor’s degree and the Ph.D. — inside the 6 credits that may count toward two degrees (Graduate School)');
    else if (cc.entry.countedToward === 'mscse' && cc.entry.origin === 'transfer')
      // Separated by five years or more (DGS 2026-10-06): the pending reason
      // says why it waits, so the line names only the degree.
      // The reason is said once, in the group's intro (UI review, 2026-10-08).
      parts.push(cc.mscseSeparated ? 'counted toward your MSCSE' : `counted toward your MSCSE — ${cc.approvalPending !== undefined || cc.interrupted ? '' : 'counts in full as '}Ph.D. coursework`);
    // "counts in full" only when nothing is still to be approved: a plain
    // bachelor's course or an unverified UG→GR move says why it waits instead
    // (policy review 2026-10-03) — on the MSCSE lines above too, a lapsed
    // Incomplete or any other hold (review of the fixes, 2026-10-29).
    else if (cc.entry.countedToward === 'neither' && cc.entry.origin === 'transfer') parts.push(cc.approvalPending ? 'not used by an earlier degree' : 'not used by an earlier degree — counts in full');
    // Separated by five years or more (DGS 2026-10-06): the pending reason
    // carries the MSCSE and the rule; only a project or thesis adds its pool.
    if (cc.ndMastersCredit && cc.mscseSeparated) {
      if (cc.pool === 'total_only') parts.push('a master’s project or thesis is not a regular course, so it counts toward the total credits only (§4.2)');
    }
    // The fact on every row; the reason (one graduate program, DGS 2026-10-03)
    // once, in the group's intro above the rows (UI review, 2026-10-08).
    // Held by an interruption of five years or more, the line never promises
    // full credit beside "§5.5 forfeits it" (credit-transfer review 2026-10-28, #40).
    else if (cc.ndMastersCredit) parts.push(`from your Notre Dame MSCSE — ${cc.approvalPending !== undefined || cc.interrupted ? '' : 'counts in full as '}Ph.D. coursework (not transfer credit)${cc.pool === 'total_only' ? '; a master’s project or thesis is not a regular course, so it counts toward the total credits only (§4.2)' : ''}`);
    // The rule, not a computed date (policy review round 3, P3-cross-doc-4; DGS
    // 2026-10-06: "Apply the suggested handling"): the 30 days are the
    // student's and the 14 after them the instructor's (Academic Code §4.4:
    // "30 calendar days from when grades were due … to complete the
    // coursework. The instructor of record then has 14 calendar days to report
    // the grade"; CSE §5.1). The app does not know when grades were due, and
    // its stand-in, the term's nominal end, falls after it — so no date is
    // given. `incompleteDue` (44 days) still decides when the line lapses.
    if (cc.incompleteDue !== undefined && !cc.incompleteLapsed)
      parts.push(
        `Incomplete (I): finish the work within 30 calendar days of the date grades were due for that semester, or the I becomes an F; the instructor then has 14 days to report the grade (Academic Code §4.4; CSE §5.1)${cc.incompleteCohortNote ? '. For students enrolled in Spring 2020, Academic Code Appendix A.1 may give 60 days — confirm with the DGS' : ''}`,
      );
    // The semester the student graduates (P3-dh-3.1-3.13-3; DGS 2026-10-06, the optional (3)).
    if (cc.incompleteInGraduationTerm) parts.push(`${termLabel(cc.entry.term)} is your graduation semester, and the degree is conferred only with no I grades in it (DGS Handbook §3.23.1)`);
    // The pending note already says "transfer — …(§5.2)" (and the pre-approved
    // lead says "as transfer credit"); say it once.
    if (cc.caps.includes('transfer') && !preApproved && !cc.approvedNote && !/^transfer|§5\.2/.test(cc.approvalPending ?? '')) parts.push('transfer credit (§5.2)');
  } else {
    const reason = excludedReason ?? 'not counted';
    // An undergraduate course that satisfies (green) or may satisfy (amber) a
    // §4.4.1 core area earns no credit but is not "excluded" either.
    // …and so does a graduate course excluded for §5.2 reasons (the award
    // term, the window, the grade floor, a DGS "no") whose line carries a
    // core note: confirmed → green, keyword → amber (2026-09-06 evening).
    // A course whose fate waits on the student's own answer is amber, whatever
    // else its line says: green would tell them it is settled (2026-09-10).
    // …but a line that says "not counted" is never painted green, whatever
    // else it carries (DGS 2026-09-11): the core area it earns is reported on
    // its own §4.4.1 row, and a green tick beside "not counted" read as a
    // contradiction. Undergraduate lines that LEAD with the core area keep
    // their colour — they never claim credit.
    mark = /^not counted yet/.test(reason)
      ? 'pending'
      : /^not counted/.test(reason)
        ? 'excluded'
        : /^satisfies/.test(reason)
          ? 'counts'
          : /^may satisfy|; may still satisfy /.test(reason)
            ? 'pending'
            : 'excluded';
    parts.push(/not counted|not relevant|superseded|failed|^satisfies|^may satisfy/.test(reason) ? reason : `not counted — ${reason}`);
    // A course that earns nothing anyway does not need the approval note —
    // the review request still lists it (DGS 2026-09-06: the old suffix read
    // as if a review could make it count).
    return { explanation: parts.join('; '), mark };
  }
  // The pre-approved note's opening repeats the lead: keep its instruction.
  // Likewise a held course's reason after the lead "waiting for the DGS — …"
  // (2026-10-05: the line said it twice).
  if (cc.approvalPending)
    parts.push(
      preApproved
        ? cc.approvalPending.replace(/^approved by the DGS in the course rules — send/, 'send')
        : lead.startsWith('waiting for the DGS')
          ? cc.approvalPending.replace(/^waiting for the DGS — /, '')
          : cc.approvalPending,
    );
  // A held posted course whose title reads as research, independent study or
  // a seminar says why it counts toward the total only (round 5, item 10) —
  // on its line, not in the hold's reason: the review request already carries
  // that reason once, as a staff check (audit.ts; verification, transfer-2).
  if (cc.approvalPending && cc.postedNonRegular) parts.push(`not a regular course — its title reads as research, independent study or a seminar (${fourkCap?.section ?? '§4.2'})`);
  return { explanation: parts.join('; '), mark, ...refused };
}
