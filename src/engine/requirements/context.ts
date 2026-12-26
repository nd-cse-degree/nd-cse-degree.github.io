// Shared context handed to every requirement builder, plus small helpers used
// across the §3 and §4 modules.
import { creditsLacking, creditsPhrase, formatCredits, formatCreditsShortOf } from '../credits.ts';
export { countWord, titleCountWord } from '../credits.ts';
import { courseName, hasNoCourseId, isNotreDameInstitution } from '../../data/external.ts';
import { readParameter } from '../../data/params.ts';
import type { Parameters, Rules } from '../../data/types.ts';
import type { AllocationResult, CapId, ClassifiedCourse, CourseAllocation } from '../allocate.ts';
import { holdAwaitsRuling } from '../allocate.ts';
import type { TierSums } from '../status.ts';
import { thresholdStatus } from '../status.ts';
import { transferRecordedFor } from '../transfer-recorded.ts';
import type { NdLumpReading } from '../nd-lump.ts';
import { addMonthsIso, compareTerm, conferralTerm, deadlineTermLabel, dueByPhrase, endOfTerm, pastDeadline, startOfTerm, termLabel, termOfDate } from '../term.ts';
import type { Contribution, DetailPart, RequirementResult, Status, Student, Term } from '../types.ts';

export interface Ctx {
  student: Student;
  rules: Rules;
  /** The day semesters and deadlines are counted from. */
  today: string;
  /** The calendar's date (audit.ts `audit`): `today`, except in the last days
   * of December once the page counts from the spring. */
  calendarDay: string;
  /** Entry term normalized (summer entry → the following fall, decision Q17c). */
  entry: Term;
  /** The term the DEPARTMENT's qualifier clocks run from — §4.4's four
   * semesters, §4.4.3's eighteen months, §4.2's first-year seminars. The entry
   * term, except for a student who transferred into the Ph.D. from the
   * unfinished Notre Dame MSCSE: then the term of the transfer (DGS
   * 2026-10-03: "qualifier clock runs from the transfer"), while the Graduate
   * School's clocks (§4.3 eight years, §4.5 eighth semester) keep the MSCSE
   * start (DGS 2026-09-26). */
  qualifierEntry: Term;
  /** Semesters added to the §4.3 limit and §4.5's eighth semester for approved
   * leaves of absence and childbirth/adoption accommodations (DGS 2026-10-03). */
  clockShift: number;
  /** The readmission term after an interruption of five years or more
   * (Academic Code §5.5): what is dated before it waits for the DGS. */
  forfeitBefore?: Term;
  /** The record does not date the time away before that readmission, which
   * may have been five years or more (red-team RT-266): the same holds, other
   * words (forfeitFact, forfeitNote). */
  forfeitLengthUnknown?: true;
  /** Academic Code Appendix A: a Ph.D. student enrolled in Spring 2020 has nine
   * years (A.5) and a ninth-semester candidacy deadline (A.4) — applied from
   * the record, never a tick box (DGS 2026-10-03: "Just read the admission
   * term"; 2026-10-07: a Notre Dame graduate enrollment in Spring 2020 too). */
  covidCohort: boolean;
  alloc: AllocationResult;
  classified: ClassifiedCourse[];
  params: Parameters;
  /** The same allocation without the §5.2 transfer credit the Graduate School
   * has not approved yet (`awaitsGraduateSchool`; DGS 2026-12-17) — present
   * only when the record holds some. A credit row met with that credit but
   * not without it reads “Met if the Graduate School approves”. Allocated
   * again rather than subtracted: a transfer that filled a shared allowance
   * (§4.2's non-CSE nine, transfer first — DGS 2026-10-28) pushed Notre Dame
   * courses out of it, and they come back into it without the transfer. */
  withoutWaitingTransfer?: AllocationResult;
  /** What the Notre Dame record's transferred-credit totals settle (nd-lump.ts,
   * DGS 2026-12-26): the §5.2 row names a total that covers nothing. */
  ndLumps?: NdLumpReading;
}

/** The last day a Ph.D. student enrolled in Spring 2020 could have been
 * admitted by: an entry term on or before Spring 2020. */
export const COVID_COHORT_LAST_ENTRY: Term = { season: 'spring', year: 2020 };
/** Appendix A covers "Students enrolled during the spring 2020 semester". The
 * Ph.D. entry term on or before it shows that (Item 15, DGS 2026-10-03). So,
 * since 2026-10-07 (policy review round 3, P3-ac-6.2-app-2; DGS: option (a),
 * "Yes, automatically, from the record"), does a Notre Dame graduate
 * enrollment IN Spring 2020 before the Ph.D. — a student who was in the
 * MSCSE, or a master's in another Notre Dame department, then:
 *   - a Notre Dame graduate-level course dated Spring 2020, or
 *   - a Notre Dame master's conferred in Spring 2020 or later, with Notre Dame
 *     graduate coursework dated before Spring 2020.
 * "In Spring 2020", not "in or before": a master's conferred in Spring 2019
 * does not qualify. A conferral term comes only from a transcript import, so
 * a record typed by hand is caught through its dated courses. */
export function isCovidCohort(student: Student, entry: Term): boolean {
  if (student.program !== 'phd') return false;
  if (compareTerm(entry, COVID_COHORT_LAST_ENTRY) <= 0) return true;
  // Graduate rows only: the program's own, or earlier Notre Dame rows the
  // record files at the master's or Ph.D. level (an unlevelled row may be an
  // undergraduate course, and an undergraduate's enrollment is not the Ph.D.'s).
  const ndGraduate = student.courses.filter((c) => c.origin === 'nd' || (isNotreDameInstitution(c.institution) && (c.degreeLevel === 'masters' || c.degreeLevel === 'phd')));
  if (ndGraduate.some((c) => compareTerm(c.term, COVID_COHORT_LAST_ENTRY) === 0)) return true;
  const conferrals = [
    ...(student.ndMasters?.term ? [student.ndMasters.term] : []),
    ...(student.ndDegrees ?? []).filter((d) => d.level === 'masters').map((d) => conferralTerm(d.date)),
  ];
  return conferrals.some((t) => compareTerm(t, COVID_COHORT_LAST_ENTRY) >= 0) && ndGraduate.some((c) => compareTerm(c.term, COVID_COHORT_LAST_ENTRY) < 0);
}

/** A qualifier passed under the earlier requirements, after a readmission
 * following five years or more: its attestation has no date, so it waits for
 * the DGS (P3-ac-5a-3) — until the examinations tick records the DGS's and the
 * Graduate School's ruling that the examinations stand (policy review round
 * 5; DGS 2026-10-14: "Apply 1–28"). Academic Code §5.5: "Credit for any course
 * or examination will be forfeited if the student interrupts his or her
 * program of study for five years or more." Since 2026-12-19 it is the one
 * examination the page still tracks — the dated ones are not checked. */
export function priorRulesQualifierHeld(ctx: Ctx): boolean {
  return ctx.forfeitBefore !== undefined && ctx.student.attestations.examsBeforeInterruptionStand !== true;
}
/** The fact such an examination or course carries on its card, and the rule. */
export const FORFEIT_FACT = 'before an interruption of five years or more';
export const FORFEIT_NOTE = 'Academic Code §5.5 forfeits it unless the DGS and the Graduate School rule otherwise; the review request asks';
/** The same, worded for a readmission whose time away the record does not
 * date (red-team RT-266). */
export function forfeitFact(ctx: Ctx): string {
  return ctx.forfeitLengthUnknown ? 'before your readmission, after a time away your record does not date' : FORFEIT_FACT;
}
export function forfeitNote(ctx: Ctx): string {
  return ctx.forfeitLengthUnknown ? 'Academic Code §5.5 forfeits it if you were away five years or more, unless the DGS and the Graduate School rule otherwise; the review request asks' : FORFEIT_NOTE;
}

/** That sentence as a row's note, after a `lead` of its own: the row waits
 * for this ruling, so the advisor summary keeps it, without the request the
 * student sends. */
export function forfeitPart(ctx: Ctx, lead = ''): DetailPart {
  const note = `${lead}${forfeitNote(ctx)}`;
  return { note, summary: note.replace(/; the review request asks$/, '') };
}

/** An explanation under a row's facts: a sentence, or one with the part of it
 * the advisor summary keeps (DetailPart `summary`). */
export type ExtraDetail = string | { note: string; summary?: true | string };
const extraParts = (extra: readonly ExtraDetail[] | undefined): DetailPart[] => (extra ?? []).map((x) => (typeof x === 'string' ? { note: x } : x));

/** The sentence a shifted clock carries, or '' when nothing moved it. */
export function clockShiftNote(ctx: Ctx): string {
  const parts: string[] = [];
  const leave = ctx.student.leaveSemesters ?? 0;
  const accommodation = ctx.student.accommodationSemesters ?? 0;
  if (leave > 0) parts.push(`${leave} semester${leave === 1 ? '' : 's'} on approved medical leave`);
  if (accommodation > 0) parts.push(`${accommodation} childbirth/adoption accommodation semester${accommodation === 1 ? '' : 's'}`);
  if (ctx.covidCohort) parts.push(`one year for students enrolled in Spring 2020 (Academic Code Appendix A)`);
  return parts.length > 0 ? ` — extended by ${parts.join(' and ')}` : '';
}

export function missingParamDetail(key: string): string {
  return `Cannot evaluate — the rules sheet is missing '${key}'. Ask the DGS to add it to the Parameters tab`;
}

/** A row whose verdict passed through a check that needs a sheet number the
 * Parameters tab lacks: held at "cannot evaluate", with one sentence per
 * missing key (CLAUDE.md: "A missing parameter renders 'cannot evaluate',
 * never a default"). The 2026-10-10 review found eight keys whose absence
 * skipped a check instead — with gpa_min gone, a student below the 3.0 floor
 * read Met for admission to candidacy, the defense and the MSCSE along the
 * way, which goes straight into a request to the Grad Admin. Only a
 * row that would claim something (Met, or Conditionally met) is held; one
 * that is not done keeps its own status. The pill's own wording goes with the
 * status it described. */
export function heldForMissingParams(row: RequirementResult, ctx: Ctx, keys: readonly string[]): RequirementResult {
  if (row.status !== 'met' && row.status !== 'needs_dgs_review') return row;
  // A key is missing when ITS OWN reader finds no value (policy review round
  // 4, P4-data-2, 2026-10-11): a mistyped "3.0 (B)" in gpa_min is no number —
  // the GPA check is skipped, exactly as for a deleted row — though any text
  // reads as a code list, which is how the first version of this test let 18
  // rows read Met. params.ts promises a malformed value reads as a missing one.
  // A held key is checked with the reader the engine uses for it (P4-data-2;
  // params.ts PARAMETER_READERS).
  const missing = keys.filter((k) => readParameter(ctx.params, k) === undefined);
  if (missing.length === 0) return row;
  const base: DetailPart[] = row.detailParts ?? (row.detail ? [row.detail.replace(/\.$/, '')] : []);
  const { statusLabel: _label, completedLate: _late, ...rest } = row;
  return {
    ...rest,
    status: 'cannot_evaluate',
    ...joinedDetail([...base, ...missing.map(missingParamDetail)]),
    ...(row.shortDetailParts ? { shortDetailParts: [...row.shortDetailParts, ...missing.map(missingParamDetail)] } : {}),
  };
}

/** A registration a row may name: not superseded by another attempt of the
 * course — or a retake counting toward §4.2's nine meanwhile, whose only
 * credit is the nine's (DGS 2026-11-01, question 14). */
const countsHere = (c: CourseAllocation['course']): boolean => c.superseded !== true || c.nineMeanwhile !== undefined;

/** The courses a credit row counts only provisionally — named on the row
 * whenever its verdict leans on them. Read from the row's own allocation
 * (`pick`), not the pool (credit-transfer review 2026-10-28, #35): a pending
 * course a cap refused changes no count, and a pending total-only course
 * does count toward the total. */
export function provisionalCourseIds(ctx: Ctx, pick: (p: CourseAllocation) => number): string[] {
  return [...new Set(ctx.alloc.perCourse.filter((p) => pick(p) > 0 && p.course.tier === 'provisional' && countsHere(p.course)).map((p) => p.course.entry.courseId))];
}

/** What a defense needs besides its committee, as notes on the time-limit
 * lines (DGS 2026-12-19: the defense rows went; their rules stay as
 * sentences). DGS Handbook §8.2.5: "Notre Dame requires students to be
 * enrolled and registered for the term in which they defend their theses or
 * dissertations"; CSE §2.2: "A student whose cumulative GPA is below 3.0 may
 * not defend their thesis or dissertation." The minimum is the sheet's
 * gpa_min — with the row missing the sentence names no number. */
export function defenseConditionNotes(ctx: Ctx): DetailPart[] {
  const min = ctx.params.number('gpa_min');
  return [
    { note: 'You must be enrolled and registered for the term in which you defend (DGS Handbook §8.2.5)' },
    { note: `A student whose cumulative GPA is below ${min !== undefined ? gpaMinText(min) : 'the program’s minimum'} may not defend (§2.2)` },
  ];
}

/** The degree's time-limit date: `years` from the entry term's nominal start,
 * plus six months per semester of approved MEDICAL leave or childbirth/adoption
 * accommodation, plus a year for the COVID cohort (Academic Code §6.2.6 "unless
 * interrupted by approved medical leave(s) and/or approved childbirth
 * accommodation(s)"; Appendix A.5). The leave count is medical leave only since
 * policy review round 3, P3-cross-doc-1 (DGS 2026-10-06: option A, the input
 * renamed "Semesters on approved medical leave") — a leave for another reason
 * is not entered and moves no clock. The MSCSE's five years follow the same
 * count (DGS 2026-10-03, item 17). */
export function timeLimitDate(ctx: Ctx, years: number): string {
  const extension = graduateSchoolExtension(ctx, years);
  return extension !== undefined ? endOfTerm(extension).date : baseTimeLimitDate(ctx, years);
}

/** The limit before any Graduate School extension. */
export function baseTimeLimitDate(ctx: Ctx, years: number): string {
  return addMonthsIso(startOfTerm(ctx.entry).date, years * 12 + ctx.clockShift * 6 + (ctx.covidCohort ? 12 : 0));
}

/** The Graduate School's extension of the limit — dissertation completion
 * status after the eighth year (Academic Code §6.2.6.1: "may apply for
 * dissertation completion status for up to two semesters"; DGS Handbook
 * §3.19: "a one-year dissertation completion status … the one-year extension
 * may be renewed one time") or an eligibility extension (DGS Handbook §10.3.5)
 * — through the end of the term the student entered (policy review
 * 2026-10-04, P2-ac-6.2-app-7, P2-dh-3.14-3.20-27, P2-dh-10-10; DGS: "apply
 * the suggested fix"). Only when it ends after the limit it extends; the DGS
 * confirms it. Not a clock shift: the eighth semester (§4.5) does not move. */
export function graduateSchoolExtension(ctx: Ctx, years: number): Term | undefined {
  const t = ctx.student.attestations.timeLimitExtendedThrough;
  return t !== undefined && endOfTerm(t).date > baseTimeLimitDate(ctx, years) ? t : undefined;
}

/** ", extended by the Graduate School through the end of Spring 2027", or ''. */
export function graduateSchoolExtensionClause(ctx: Ctx, years: number): string {
  const t = graduateSchoolExtension(ctx, years);
  return t === undefined ? '' : `, extended by the Graduate School through the end of ${termLabel(t)}`;
}

/** What the time-limit row says about an extension the student entered: what
 * it is, that the DGS confirms it, and — for dissertation completion status —
 * how far the Graduate School goes. */
function extensionNotes(ctx: Ctx, years: number): DetailPart[] {
  const t = ctx.student.attestations.timeLimitExtendedThrough;
  if (t === undefined) return [];
  const base = baseTimeLimitDate(ctx, years);
  const end = endOfTerm(t).date;
  if (end <= base) return [{ note: `The Graduate School extension you entered (through the end of ${termLabel(t)}) ends before your ${years}-year limit, so it changes nothing — check it under Approvals` }];
  if (ctx.student.program !== 'phd') return [{ note: 'An eligibility extension from the Graduate School (DGS Handbook §10.3.5) — you entered it yourself; the DGS confirms it' }];
  return [
    {
      note: 'Dissertation completion status lasts up to two semesters (Academic Code §6.2.6.1); the DGS Handbook (§3.19) grants one year, renewable once in extremely rare circumstances, and a student in it is part-time and pays one credit hour of resident tuition each semester. You entered the extension yourself — the DGS confirms it',
    },
    ...(end > addMonthsIso(base, 24)
      ? [{ note: 'That is longer than the Graduate School grants — one year of dissertation completion status, renewed once at most (DGS Handbook §3.19); confirm it with the DGS' }]
      : end > addMonthsIso(base, 12)
        ? [{ note: 'Beyond one year: the Graduate School renews dissertation completion status once, in extremely rare circumstances (DGS Handbook §3.19)' }]
        : []),
  ];
}

/** DGS Handbook §4.2.6, Academic-Year Tuition Scholarships: "All doctoral
 * students in good standing are eligible for tuition scholarships through the
 * 8th year. … Master's students in good standing are eligible through the 5th
 * year." The Graduate School's numbers, so they live here and not in the
 * rules sheet (README § A5b). Said beside the degree's time limit, which the
 * sheet sets — a note only; the app does not model funding (policy review
 * 2026-10-04, P2-dh-4-5-4; DGS: "Apply suggested handling"). */
export const TUITION_SCHOLARSHIP_LAST_YEAR = { phd: 8, mscse: 5 } as const;

/** "5th", "8th", "21st". */
function ordinal(n: number): string {
  const tens = n % 100;
  return `${n}${tens >= 11 && tens <= 13 ? 'th' : (['th', 'st', 'nd', 'rd'][n % 10] ?? 'th')}`;
}

/** The tuition-scholarship sentence the time-limit row carries. */
export function tuitionScholarshipNote(ctx: Ctx): DetailPart {
  const phd = ctx.student.program === 'phd';
  return { note: `${phd ? 'Doctoral' : 'Master’s'} students in good standing are eligible for Graduate School tuition scholarships through the ${ordinal(TUITION_SCHOLARSHIP_LAST_YEAR[ctx.student.program])} year (DGS Handbook §4.2.6)` };
}

/** The group the date lines sit in, last on both tabs (DGS 2026-12-19). */
export const DATES_GROUP = 'Dates to keep in mind — not checked on this page';

/** A date the page shows and does not check (DGS 2026-12-19: "I'd like to
 * simplify this app and reduce its checking to course-relevant requirements.
 * Things after OCE, e.g., dissertation, and all other requirements can remain
 * on the app to show the deadline, but no active checking/monitoring are
 * needed."). The row is `not_applicable` — never scored, never open, never
 * asked about — and carries the date in `dueLine`, which reads "Due by …" until
 * the date passes and "Was due by …" after: the page does not know whether the
 * step is done, so it never says Overdue. `facts` show on the card; `notes`
 * (the rule, what moved the date) sit behind Relevant Policies. With a number
 * missing from the rules sheet the line names the key and shows no date. */
export function dateLine(
  ctx: Ctx,
  args: {
    id: string;
    group: string;
    title: string;
    shortTitle?: string;
    /** The date, "by the end of Spring 2029" and what it is counted from. */
    due?: { date: string; approx: boolean; by: string; basis: string };
    /** The Parameters keys the date needs and the sheet lacks. */
    missing?: readonly string[];
    facts?: DetailPart[];
    notes?: DetailPart[];
    citation: { section: string; quote: string };
  },
): RequirementResult {
  const missing = args.missing ?? [];
  const passed = args.due !== undefined && pastDeadline(ctx.today, args.due.date);
  const dueLine =
    args.due === undefined || missing.length > 0
      ? undefined
      : {
          date: args.due.date,
          approx: args.due.approx,
          // "(approximate)" closes the label, as on every dated card: the
          // Graduate School calendar sets the real day (term.ts).
          label: `${passed ? 'Was due' : 'Due'} ${args.due.by} — ${args.due.basis}${args.due.approx ? ' (approximate)' : ''}`,
          passed,
        };
  return {
    id: args.id,
    group: args.group,
    title: args.title,
    ...(args.shortTitle ? { shortTitle: args.shortTitle } : {}),
    status: 'not_applicable',
    deadlineOnly: true,
    ...(dueLine ? { dueLine } : {}),
    ...joinedDetail([...missing.map((key): DetailPart => ({ warn: missingDateDetail(key) })), ...(args.facts ?? []), ...(args.notes ?? [])]),
    citation: args.citation,
  };
}

/** A date line whose date cannot be computed: the sheet's missing number,
 * named (CLAUDE.md: "A missing parameter renders 'cannot evaluate', never a
 * default"). */
export function missingDateDetail(key: string): string {
  return `This date cannot be shown — the rules sheet is missing '${key}'. Ask the DGS to add it to the Parameters tab`;
}

/** The degree's time limit as a date line (DGS 2026-12-19; a checked row
 * until then, `timeLimitRow`): the date, what moved it — leaves,
 * accommodations, Academic Code Appendix A, the Graduate School's extension —
 * and the rule. Nothing is read against it: no "Complete", no "Overdue", no
 * "Eligibility at risk". */
export function timeLimitLine(
  ctx: Ctx,
  args: {
    id: string;
    group: string;
    title: string;
    shortTitle: string;
    yearsKey: string;
    section: string;
    quote: string;
    /** What the limit covers and what follows it, as Relevant Policies. */
    notes: DetailPart[];
    /** A longer limit that may apply instead — the DGS confirms whether it
     * does: the Graduate School's seven years for a master's student
     * attending summer session only (Academic Code §6.1.4; policy review
     * 2026-10-04, P2-dh-3.21-3.24-3). `why` is the fact on the record that
     * raises it, `rule` the sentence with its citation. A fact on the line:
     * nothing is decided by it and nothing is asked of the DGS (the review
     * request's item went with the row's checking, 2026-12-19). */
    longer?: { years: number; why: string; rule: string };
  },
): RequirementResult {
  const base = { id: args.id, group: args.group, title: args.title, shortTitle: args.shortTitle, citation: { section: args.section, quote: args.quote } };
  const years = ctx.params.number(args.yearsKey);
  if (years === undefined) return dateLine(ctx, { ...base, missing: [args.yearsKey] });
  // Shown as a semester, never a date (DGS request 2026-09-05): the years
  // from the entry term's start end at the start of a term.
  const date = timeLimitDate(ctx, years);
  // Leaves, accommodations and Appendix A shift the clock; the Graduate
  // School's extension (2026-10-04) replaces the date — both are said.
  const shiftNote = `${clockShiftNote(ctx)}${graduateSchoolExtensionClause(ctx, years)}`;
  const extended = graduateSchoolExtension(ctx, years) !== undefined;
  const longerDate = args.longer ? timeLimitDate(ctx, args.longer.years) : undefined;
  return dateLine(ctx, {
    ...base,
    due: { date, approx: true, by: dueByPhrase(date), basis: extended ? 'extended by the Graduate School' : `the ${years}-year limit${shiftNote !== '' ? ', extended' : ''}` },
    // A second date that may be the student's own is part of "when it is
    // due", so it shows on the line's face, not behind Relevant Policies.
    facts: args.longer && longerDate ? [`${args.longer.why}: ${args.longer.rule}, until ${deadlineTermLabel(longerDate)} (approximate) — whether it applies to you is for the DGS to confirm`] : [],
    notes: [
      ...(shiftNote !== '' ? [{ note: `The limit counts ${years} years from ${termLabel(ctx.entry)}${shiftNote}` }] : []),
      ...extensionNotes(ctx, years),
      ...args.notes,
      tuitionScholarshipNote(ctx),
    ],
  });
}

/** Join independent detail statements into the prose `detail`, keeping the
 * pieces as `detailParts` so the report can bullet a long detail (DGS request
 * 2026-09-04). A part may be {lead, items} — flattened to "lead: a; b; c" in
 * the prose and rendered as a nested list by the report. Single plain
 * statements stay plain text. */
export function joinedDetail(parts: DetailPart[]): { detail: string; detailParts?: DetailPart[] } {
  const flat = (p: DetailPart): string =>
    typeof p === 'string' ? p : 'warn' in p ? p.warn : 'note' in p ? p.note : 'check' in p ? p.check : `${p.lead}: ${p.items.join('; ')}`;
  const structured = parts.some((p) => typeof p !== 'string');
  return {
    // A closing period only where the last part has none (a part ending in
    // "the Ph.D." used to reach the emails as "the Ph.D..", 2026-09-26).
    // …and no period after a middle part that already ends in one ("the
    // Ph.D.. The Graduate School’s answer …", credit-transfer review 2026-10-28, #46).
    detail:
      parts.map(flat).map((t, i, all) => (i === all.length - 1 ? t : /[.!?]$/.test(t) ? `${t} ` : `${t}. `)).join('') +
      (parts.length > 0 && !/[.!?]$/.test(flat(parts[parts.length - 1]!)) ? '.' : ''),
    detailParts: parts.length > 1 || structured ? parts : undefined,
  };
}

/** The pill of a credit row whose minimum is reached only with transfer
 * credit the Graduate School has not approved yet (DGS 2026-12-17). */
export const GRADUATE_SCHOOL_CONDITION_LABEL = 'Met if the Graduate School approves';

/** A §5.2 transfer the Graduate School has not approved yet: counted as the
 * DGS decided (2026-09-27), but final only once the Graduate School approves
 * the transfer and the Grad Admin records it (§5.2 criterion 5, policy review
 * 2026-10-03) — the same test as the §5.2 row's “Graduate School approval
 * pending” (transfer.ts `recorded`). Credit the Notre Dame record shows as
 * accepted is recorded by definition (P3-import-1), and so is a course a
 * transferred-credit total on that record covers (nd-lump.ts, DGS
 * 2026-12-26); a course still waiting
 * for the DGS (provisional) counts toward no minimum yet anyway; and the
 * student's own Notre Dame courses carry no transfer cap. */
export function awaitsGraduateSchool(student: Student, c: ClassifiedCourse): boolean {
  return c.tier === 'definite' && c.caps.includes('transfer') && c.ndPosting === undefined && c.ndLump === undefined && !transferRecordedFor(student, c.entry);
}

/** The credits a row counts by `pick` from transfers `awaitsGraduateSchool`. */
export function awaitingGraduateSchool(ctx: Ctx, pick: (p: CourseAllocation) => number): number {
  let sum = 0;
  for (const p of ctx.alloc.perCourse) if (pick(p) > 0 && awaitsGraduateSchool(ctx.student, p.course)) sum += pick(p);
  return sum;
}

/** What a credit row needs to tell a minimum met only with transfer credit the
 * Graduate School has not approved yet (DGS 2026-12-17): the credits it counts
 * from that transfer (`pick`) and its definite credits without it (`sumsOf`
 * the allocation made without it). Undefined when the row counts none. */
export function graduateSchoolCondition(ctx: Ctx, pick: (p: CourseAllocation) => number, sumsOf: (a: AllocationResult) => TierSums): { awaiting: number; definiteWithout: number } | undefined {
  if (ctx.withoutWaitingTransfer === undefined) return undefined;
  const awaiting = awaitingGraduateSchool(ctx, pick);
  return awaiting > 0 ? { awaiting, definiteWithout: sumsOf(ctx.withoutWaitingTransfer).definite } : undefined;
}

/** Whether a semester has begun — this one has (DGS 2026-12-24: “Only when
 * something is started but not met yet, name that as ‘in progress’”). A course
 * registered for a later semester is not under way, as the residency rows
 * count it (residency.ts `notBegun`; red-team RT-002, RT-034). */
export function hasBegun(term: Term, today: string): boolean {
  return compareTerm(term, termOfDate(today)) <= 0;
}

/** The lead of every sentence that names what a row waits for: “In progress:
 * CSE 60770”, and for a later semester “Registered for Spring 2027: …”. (Not
 * “now”: a course whose semester has ended keeps the grade until the student
 * enters the final one.) */
export const NOW_LEAD = 'In progress: ';
export const registeredLead = (term: Term): string => `Registered for ${termLabel(term)}: `;

/** “Spring 2027”, or “later semesters” when courses not begun are in several. */
export function semesterOf(terms: readonly Term[]): string {
  return terms.every((t) => compareTerm(t, terms[0]!) === 0) ? termLabel(terms[0]!) : 'later semesters';
}

/** What an open credit row says of the courses that will count toward it once
 * passed (DGS 2026-12-24): the ones being taken now, how far they get, and the
 * ones registered for a later semester. `underWay` names the first. */
function comingCredits(have: number, required: number, contributions: readonly Contribution[]): { parts: string[]; underWay: string[] } {
  const coming = contributions.filter((c) => c.pending && c.kind === 'in_progress');
  const parts: string[] = [];
  let sum = have;
  const say = (lead: string, list: readonly Contribution[]): string[] => {
    const names = [...new Set(list.map((c) => c.title ?? c.courseId))];
    const credits = list.reduce((n, c) => n + c.credits, 0);
    const before = sum;
    sum += credits;
    // A course at another university transfers with a B or better (§5.2).
    const passed = `once passed${list.some((c) => c.needsB) ? ' with a B or higher' : ''}`;
    const reach = sum >= required - 1e-6 ? (before >= required - 1e-6 ? '' : ` — enough to meet this ${passed}`) : ` — ${formatCreditsShortOf(sum, required)} of ${formatCredits(required)} ${passed}`;
    parts.push(`${lead}${names.join(', ')} (${creditsPhrase(credits)})${reach}`);
    return names;
  };
  const now = coming.filter((c) => c.startsIn === undefined);
  const underWay = now.length > 0 ? say(NOW_LEAD, now) : [];
  const later = coming.filter((c) => c.startsIn !== undefined).sort((a, b) => compareTerm(a.startsIn!, b.startsIn!));
  for (const term of later.map((c) => c.startsIn!).filter((t, i, all) => i === 0 || compareTerm(t, all[i - 1]!) !== 0))
    say(registeredLead(term), later.filter((c) => compareTerm(c.startsIn!, term) === 0));
  return { parts, underWay };
}

/** Standard credit-threshold row: "X of N credits complete", with in-progress
 * and pending-approval credits called out, and the provisional courses named
 * whenever the verdict leans on them. */
export function thresholdRow(args: {
  id: string;
  group: string;
  title: string;
  /** Short name for lists that reference this row (2026-09-08). */
  shortTitle?: string;
  sums: TierSums;
  required: number | undefined;
  requiredKey: string;
  section: string;
  quote: string;
  unit?: string;
  provisionalCourses?: string[];
  extraDetail?: ExtraDetail[];
  /** Advice about what to register for: shown only while the definite and
   * in-progress credits together are still short of the minimum (a student
   * with the six project credits in progress was told to register for them,
   * clarity review 2026-09-26). */
  extraDetailWhenShort?: true;
  /** The courses whose definite credits count here (the requests to the Grad Admin, 2026-09-06). */
  satisfiedBy?: string[];
  /** The courses whose credits will count here once passed/approved (2026-09-08). */
  pendingBy?: string[];
  /** The same two lists by registration — `courseFeeds`. */
  satisfiedByEntries?: number[];
  pendingByEntries?: number[];
  /** Which courses contribute, and how much (2026-09-22) — `courseContributions`. */
  contributions: Contribution[];
  /** The transfer credit on this row the Graduate School has not approved
   * yet, and the row's definite credits without it — `graduateSchoolCondition`. */
  graduateSchool?: { awaiting: number; definiteWithout: number } | undefined;
}): RequirementResult {
  const { sums, required } = args;
  const counted = thresholdStatus(sums, required);
  // A minimum reached only with transfer credit the Graduate School has not
  // approved yet is not plainly met (DGS 2026-12-17: “It should be something
  // like ‘Met if Graduate School approves’. Otherwise, students will forget to
  // request credit transfer.”): the credits still count as the DGS decided
  // (2026-09-27), but the row is Conditionally met — satisfied once the
  // approval it names is recorded — and Next steps lists it, until the
  // student ticks that the Grad Admin recorded the transfer.
  const awaiting = args.graduateSchool?.awaiting ?? 0;
  const onGraduateSchool = counted === 'met' && required !== undefined && args.graduateSchool !== undefined && awaiting > 0 && args.graduateSchool.definiteWithout < required - 1e-6;
  const status: Status = onGraduateSchool ? 'needs_dgs_review' : counted;
  const unit = args.unit ?? 'credits';
  const parts: DetailPart[] = [];
  let underWay: string[] = [];
  // An open row names what is under way and what is still needed (DGS 2026-12-24).
  const open = status === 'unmet' || status === 'in_progress';
  if (required === undefined) {
    parts.push(missingParamDetail(args.requiredKey));
  } else {
    // Credits can be fractional since quarter-system conversion (2026-09-08).
    const n = (v: number) => (unit === 'credits' ? formatCredits(v) : String(v));
    // "15 of 9 credits complete" is not a sentence (blue-team B3, 2026-09-18):
    // past the minimum the row says what the student HAS and that the floor is
    // behind them, instead of counting toward a number they have overshot.
    // Met as the status counts it — within a millionth — and a short sum is
    // never printed as the minimum it is short of (red-team RT-259).
    parts.push(
      sums.definite >= required - 1e-6
        ? `${n(sums.definite)} ${unit} — the ${n(required)}-${unit.replace(/s$/, '')} minimum is met${onGraduateSchool ? ' if the Graduate School approves your transfer credit' : ''}`
        : `${unit === 'credits' ? formatCreditsShortOf(sums.definite, required) : String(sums.definite)} of ${required} ${unit} complete`,
    );
    // A row whose own credits reach the minimum needs none of the courses still
    // to come (DGS 2026-12-24): the page's fold lists them, and the emails, which
    // have none, say them after the fact.
    const coming = comingCredits(sums.definite, required, args.contributions);
    if (counted === 'met') parts.push(...coming.parts.map((note): DetailPart => ({ note, summary: true })));
    if (open) {
      underWay = coming.underWay;
      if (coming.parts.length === 0) parts[0] = `${parts[0] as string} — ${creditsLacking(sums.definite, required)} more needed`;
    }
    if (onGraduateSchool) {
      parts.push(`${awaiting >= sums.definite - 1e-6 ? `All ${n(awaiting)}` : `${n(awaiting)} of them`} are transfer credit the Graduate School has not approved yet`);
      parts.push({ note: 'Transfer credit is final only once the Graduate School has approved it and the Grad Admin has recorded it (§5.2, criterion 5): send the Grad Admin the credit transfer request when Next steps offers it, then tick “The Graduate School approved my transfer credit” under Approvals' });
    }
    if (counted !== 'met') parts.push(...coming.parts);
    const reached = (v: number) => v >= required - 1e-6;
    // The courses that wait, by name — unless the sentence after names them.
    const waitingNeeded = !reached(sums.definite + sums.in_progress) && reached(sums.definite + sums.in_progress + sums.provisional);
    const dependsOn = (status === 'needs_dgs_review' || waitingNeeded) && args.provisionalCourses?.length ? args.provisionalCourses : undefined;
    const waiting = [...new Set(args.contributions.filter((x) => x.pending && x.kind !== 'in_progress').map((x) => x.title ?? x.courseId))];
    if (sums.provisional > 0) parts.push(`${n(sums.provisional)} pending review/approval${dependsOn === undefined && waiting.length > 0 ? `: ${waiting.join(', ')}` : ''}`);
    // Said on a Conditionally met row, and on an In progress one whose
    // waiting credits are needed as well as its in-progress ones (red-team
    // RT-059, 2026-12-10).
    if (dependsOn !== undefined) parts.push(`Meeting this depends on courses that still need review: ${dependsOn.join(', ')}`);
  }
  // Advice about what to register for belongs to a row that is not yet met:
  // a finished student was still being told "Register for CSE 68902 (project)
  // or CSE 68901 (thesis direction)" beside their own completed six credits
  // (2026-09-11).
  const stillShort = required === undefined || sums.definite + sums.in_progress < required;
  // Advice and rule sentences are explanation: behind the card's Details
  // (DGS 2026-10-03), plain text in `detail`.
  // (A row met only by the Graduate School's pending approval has its
  // credits: the advice is not for it.)
  if (counted !== 'met' && (!args.extraDetailWhenShort || stillShort)) parts.push(...extraParts(args.extraDetail));
  return {
    id: args.id,
    group: args.group,
    title: args.title,
    ...(args.shortTitle ? { shortTitle: args.shortTitle } : {}),
    status,
    ...(onGraduateSchool ? { statusLabel: GRADUATE_SCHOOL_CONDITION_LABEL } : {}),
    ...(underWay.length > 0 ? { underWay } : {}),
    ...joinedDetail(parts),
    ...(required === undefined ? {} : { progress: { have: sums.definite, need: required, unit } }),
    citation: { section: args.section, quote: args.quote },
    ...(args.satisfiedBy && args.satisfiedBy.length > 0 ? { satisfiedBy: args.satisfiedBy } : {}),
    ...(args.pendingBy && args.pendingBy.length > 0 ? { pendingBy: args.pendingBy } : {}),
    ...(args.satisfiedByEntries !== undefined ? { satisfiedByEntries: args.satisfiedByEntries } : {}),
    ...(args.pendingByEntries !== undefined ? { pendingByEntries: args.pendingByEntries } : {}),
    ...(args.contributions && args.contributions.length > 0 ? { contributions: args.contributions } : {}),
  };
}

/** The ids of the courses whose DEFINITE credits (passed, no approval
 * pending) count toward a pool, by `pick` (e.g. the regular-pool credits) —
 * what a request to the Grad Admin tables as "which courses meet this
 * requirement" (DGS request 2026-09-06 evening). */
export function countedCourseIds(ctx: Ctx, pick: (p: CourseAllocation) => number): string[] {
  return ctx.alloc.perCourse
    .filter((p) => pick(p) > 0 && p.course.tier === 'definite' && !p.course.superseded)
    .map((p) => p.course.entry.courseId);
}

/** A credit row's courses both ways (`satisfiedBy`/`pendingBy` and their
 * `…Entries`): by course id, which the request and the emails name, and by
 * registration, which each course line reads (review of the fixes,
 * 2026-10-29). The registrations are left out when one is not a row of the
 * record — the course lines then read the ids, as before. */
export function courseFeeds(ctx: Ctx, pick: (p: CourseAllocation) => number): { satisfiedBy: string[]; pendingBy: string[]; satisfiedByEntries?: number[]; pendingByEntries?: number[] } {
  const live = ctx.alloc.perCourse.filter((p) => pick(p) > 0 && countsHere(p.course));
  const done = live.filter((p) => p.course.tier === 'definite');
  const waiting = live.filter((p) => p.course.tier !== 'definite');
  const index = (p: CourseAllocation): number => ctx.student.courses.indexOf(p.course.entry);
  const ids = { satisfiedBy: done.map((p) => p.course.entry.courseId), pendingBy: waiting.map((p) => p.course.entry.courseId) };
  return live.every((p) => index(p) >= 0) ? { ...ids, satisfiedByEntries: done.map(index), pendingByEntries: waiting.map(index) } : ids;
}

/** Every course that contributes to a row by `pick`, with the credits it
 * contributes; a course still to be passed or approved is `pending` (DGS
 * 2026-09-22: the report folds these behind "Courses counted"). */
export function courseContributions(ctx: Ctx, pick: (p: CourseAllocation) => number): Contribution[] {
  return ctx.alloc.perCourse
    .filter((p) => pick(p) > 0 && countsHere(p.course))
    .map((p) => ({ courseId: p.course.entry.courseId, ...(hasNoCourseId(p.course.entry.courseId) && p.course.entry.title?.trim() ? { title: p.course.entry.title.trim() } : {}), ...(ctx.student.courses.indexOf(p.course.entry) >= 0 ? { entryIndex: ctx.student.courses.indexOf(p.course.entry) } : {}), credits: pick(p), ...(p.course.tier === 'definite' ? {} : { pending: true as const, kind: p.course.tier === 'in_progress' ? ('in_progress' as const) : p.course.dualPlanOnly ? ('plan' as const) : ('waiting' as const) }), ...(p.course.tier === 'in_progress' && p.course.entry.origin !== 'nd' && !isNotreDameInstitution(p.course.entry.institution) ? { needsB: true as const } : {}), ...(p.course.tier === 'in_progress' && !hasBegun(p.course.entry.term, ctx.today) ? { startsIn: p.course.entry.term } : {}) }));
}

/** The last requirement completed, for the time-limit rows: its date, and —
 * when a course completed it — the course, its term and the requirement it
 * completed (policy review round 3, P3-cse-3-1; DGS 2026-10-06). */
export interface Completion {
  date: string;
  course?: { courseId: string; title?: string; term: Term; requirement: string };
}

/** When a credit requirement was first met: the counted courses in term
 * order, and the term in which their credits first reached `min` — the end of
 * that term is the completion date (term.ts `endOfTerm`). Surplus courses
 * taken after it do not move it: a student who kept taking courses after the
 * limit is not flagged. Completed (definite) credit only; undefined while the
 * minimum is not reached or the sheet has no minimum. Transfer credit is
 * dated by its own term, which is before entry, so it never makes a
 * completion late. (P3-cse-3-1: CSE §3.3 and Academic Code §6.1.4 / §6.2.6
 * count coursework among "all requirements".) */
export function creditsReachedAt(
  ctx: Ctx,
  pick: (p: CourseAllocation) => number,
  min: number | undefined,
  requirement: string,
): Completion | undefined {
  if (min === undefined || min <= 0) return undefined;
  const counted = ctx.alloc.perCourse
    .filter((p) => pick(p) > 0 && p.course.tier === 'definite' && !p.course.superseded)
    .map((p) => ({ courseId: p.course.entry.courseId, title: p.course.entry.title, term: p.course.entry.term, credits: pick(p) }))
    .sort((a, b) => compareTerm(a.term, b.term));
  let sum = 0;
  for (const c of counted) {
    sum += c.credits;
    if (sum >= min - 1e-9) return { date: endOfTerm(c.term).date, course: { courseId: c.courseId, ...(c.title ? { title: c.title } : {}), term: c.term, requirement } };
  }
  return undefined;
}

/** The sheet's GPA minimum as the page prints it: at least one decimal and
 * never rounded — 3 → "3.0", 3.25 → "3.25" (round 5, item 14; DGS
 * 2026-10-14): toFixed(1) showed 3.25 as "3.3" while the check used 3.25. */
export function gpaMinText(n: number): string {
  const s = String(+n.toFixed(3));
  return s.includes('.') ? s : n.toFixed(1);
}

/** A card title's number (policy review round 4, P4-data-5; DGS 2026-10-12:
 * "apply the suggested handling"): the value its row already reads — the
 * Parameters value, held at the Graduate School's where the sheet would loosen
 * it — so editing a number in the sheet changes the title with the count.
 * With the key missing, the handbook's own number, as the title always read;
 * the row itself then reads Cannot evaluate. */
export function titleCount(n: number | undefined, handbook: number): string {
  return formatCredits(n ?? handbook);
}

/** "eighth" for 8; "11th" past ten (red-team RT-141). */
export function ordinalWord(n: number): string {
  return ['first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth', 'tenth'][n - 1] ?? ordinal(n);
}

/** The latest of several completions (milestone dates and credit requirements). */
export function lastCompletion(list: readonly (Completion | undefined)[]): Completion | undefined {
  return list.filter((c): c is Completion => c !== undefined).sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0)).pop();
}

/** Cap row: caps are enforced by the engine, so the row reports usage and names
 * every excluded credit; it is n/a when nothing touches the cap. */
/** The credits an allowance admitted of a course, as allocate.ts take()
 * charges them: the non-CSE nine what it counted, any other cap the spill
 * into the total as well. */
function admittedBy(p: Ctx['alloc']['perCourse'][number] | undefined, capId: CapId): number {
  if (p === undefined) return 0;
  return p.countedRegular + p.countedOther - (capId === 'noncse' ? (p.overCapToTotal ?? 0) : 0);
}

export function capRow(args: {
  id: string;
  group: string;
  title: string;
  capId: CapId;
  capLabel: string;
  /** The Parameters key the limit comes from, named when it is missing.
   * Absent for a limit held in code (BS_SHARED_CREDITS_MAX, 2026-10-07). */
  limitKey?: string;
  section: string;
  quote: string;
  ctx: Ctx;
  /** Cap rows whose own handbook sentence makes the credit conditional on an
   * approval go needs_dgs_review while any of their courses is still waiting
   * for it, rather than met. Set it exactly where the quote on the card says
   * so — §4.2's two allowances ("subject to approval of the student's advisor
   * and DGS"), §3.2's non-CSE allowance ("subject to approval by the advisor
   * and the DGS") and §3.5's shared credits ("With approval of the instructor
   * and DGS").
   *
   * Not on `ms.cap.fourk`: §3.2's "Up to six (6) credits at the 40000 level
   * may be used to satisfy the course requirement" names no approval, so its
   * absence there is the handbook's, not an oversight (interface review R3,
   * 2026-09-18 — the other two were oversights and are fixed). */
  approvalDriven?: boolean;
  /** Plain sentences after the usage line — what the cap's number does not
   * say on its own (the Ph.D.'s two-degree allowance names what an earlier
   * degree already used, 2026-09-22). */
  extraDetail?: ExtraDetail[];
}): RequirementResult {
  const usage = args.ctx.alloc.capUsage.get(args.capId);
  const relevant = args.ctx.classified.filter((c) => !c.superseded && c.caps.includes(args.capId));
  // Credits the cap DISCARDS. A row that loses a student credit must never
  // present as an unqualified pass (interface review R2, 2026-09-18): these are
  // emitted as warning parts, so the report gives them their own treatment
  // instead of the grey prose they used to share with everything else.
  // Only what THIS cap refused (credit-transfer review 2026-10-28, #11): a
  // course another cap cut is named, with that cap, on its own line and on
  // the §5.2 card — listed here too, it read "beyond the allowance" beside a
  // meter with room left. Nor a §5.2 candidate: which candidates fill a cap is
  // the DGS's choice, not a refusal (DGS 2026-09-06).
  // A credit the non-CSE nine refused that spilled into the total is that
  // card's "count toward the total-credit requirement only"; a part another
  // cap then refused (a semester's maximum) is that cap's, not the nine's
  // (review of the fix, 2026-10-29).
  const refusedHere = (p: CourseAllocation): boolean =>
    p.excluded > 0 && (p.boundCaps ?? []).includes(args.capId) && !(args.capId === 'noncse' && (p.overCapToTotal ?? 0) > 0);
  const excludedLines: DetailPart[] = args.ctx.alloc.perCourse
    .filter((p) => p.course.caps.includes(args.capId) && p.candidate !== true)
    .filter((p) => refusedHere(p) || ((p.overCapToTotal ?? 0) > 0 && args.capId === 'noncse'))
    // Every number a student reads goes through formatCredits (credits.ts:
    // "never scientific notation, never '2.6666666666666665'"). These three
    // were raw (red-team 2026-09-13): one ordinary quarter-system transfer
    // course, converted by the sheet's own pro-rata factor, printed
    // "2.666666668 of the 9 non-CSE allowance credits used".
    .map((p) => ({
      warn:
        refusedHere(p)
          ? `${courseName(p.course.entry)}: ${creditsPhrase(p.excluded)} not counted — beyond the allowance`
          : // The non-CSE allowance limits regular-course credit only (F1,
            // 2026-09-12): what it refuses still counts toward the total.
            // "1 credit … counts", "3 credits … count" (red-team RT-019).
            `${courseName(p.course.entry)}: ${creditsPhrase(p.overCapToTotal ?? 0)} beyond the allowance — ${formatCredits(p.overCapToTotal ?? 0) === '1' ? 'counts' : 'count'} toward the total-credit requirement only`,
    }));

  let status: Status;
  let label: string | undefined;
  const parts: DetailPart[] = [];
  if (usage?.limit === undefined) {
    status = 'cannot_evaluate';
    parts.push(args.limitKey !== undefined ? missingParamDetail(args.limitKey) : 'Cannot evaluate — the limit is unknown');
  } else if (relevant.length === 0) {
    // "Does not apply — No courses touch this cap" read as an EXEMPTION from
    // §4.2's limit (blue-team B4, 2026-09-18). The allowance applies; it is
    // simply unused, and the row says so in the same shape as when it is used.
    // The status stays not_applicable — an unused allowance is not a
    // requirement to meet, so it must not join the score — and only the pill's
    // wording changes, through the same override as W-CS2.
    status = 'not_applicable';
    label = 'Not used yet';
    parts.push(`${formatCredits(0)} of the ${formatCredits(usage.limit)} ${args.capLabel} used`);
  } else {
    // Only a course the allowance actually admits is worth an approval: one
    // refused as beyond it is told so on its own line, not sent to seek an
    // approval that cannot help (clarity review 2026-09-26).
    // Any credit the allowance admits, toward the 24 or toward the total only
    // — a seminar, research or independent-study course drawing on it waits
    // for its approval like a regular one (credit-transfer review 2026-10-28, #13).
    const admitted = (c: (typeof relevant)[number]): boolean => admittedBy(args.ctx.alloc.perCourse.find((p) => p.course === c), args.capId) > 0;
    const pending = relevant.filter((c) => c.approvalPending && admitted(c));
    status = args.approvalDriven && pending.length > 0 ? 'needs_dgs_review' : 'met';
    parts.push(`${formatCredits(usage.used)} of the ${formatCredits(usage.limit)} ${args.capLabel} used`);
    if (pending.length > 0) {
      parts.push(`Needs approval: ${pending.map((c) => courseName(c.entry)).join(', ')}`);
    }
    // A tick is what cleared these (P1-levels-grades-credits-30, 2026-10-03):
    // the row stays Met, and says the approval is the student's own word.
    const ticked = relevant.filter((c) => c.tickApproved && admitted(c) && !holdAwaitsRuling(c));
    if (ticked.length > 0) {
      parts.push(`Approved by the DGS, as you ticked: ${ticked.map((c) => courseName(c.entry)).join(', ')} — the DGS office holds the record`);
    }
    parts.push(...excludedLines);
  }
  // What the number does not say on its own is explanation (DGS 2026-10-03).
  if (usage?.limit !== undefined) parts.push(...extraParts(args.extraDetail));
  // What each course draws on this allowance (2026-09-22): the regular-course
  // credits it counts, or every counted credit for a transfer cap and for the
  // credits shared with another degree (2026-10-04).
  // What the allowance admitted of each course, so the list adds up to the
  // meter: the non-CSE nine is charged what it counted, every other cap the
  // credit that counts anywhere (allocate.ts take(); #13).
  const contributions = courseContributions(args.ctx, (p) => (p.course.caps.includes(args.capId) ? admittedBy(p, args.capId) : 0));
  return {
    id: args.id,
    group: args.group,
    title: args.title,
    status,
    ...(label ? { statusLabel: label } : {}),
    // An allowance, drawn as a meter (DGS 2026-09-27).
    allowance: true,
    ...(usage?.limit !== undefined ? { progress: { have: usage.used, need: usage.limit, unit: 'credits' } } : {}),
    ...joinedDetail(parts),
    citation: { section: args.section, quote: args.quote },
    ...(contributions.length > 0 ? { contributions } : {}),
  };
}
