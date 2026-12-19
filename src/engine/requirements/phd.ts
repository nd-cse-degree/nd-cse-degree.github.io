// §4 — Requirements for the Doctor of Philosophy Degree.
// Every builder quotes the handbook sentence it implements.
import { exactCredits, formatCredits } from '../credits.ts';
import { canonicalCourseId } from '../../data/course-id.ts';
import { PHD_TOTAL_CREDITS_FLOOR } from '../../data/params.ts';
import { courseName, courseNameWithTitle, isNotreDameInstitution } from '../../data/external.ts';
import type { ClassifiedCourse } from '../allocate.ts';
import { coreTitleMatchesArea } from '../core-title.ts';
import { isInProgress, isPassed, meetsGradeFloor, passesCreditFloor } from '../grades.ts';
import { matchDistinctGroups, type GroupCandidate } from '../matching.ts';
import { usableGpa } from '../ranges.ts';
import { shortName } from '../short-names.ts';
import { combineAll, deadlineStatus, openDeadline } from '../status.ts';
import { addMonthsIso, compareIso, deadlinePoint, deadlineTermLabel, dueByPhrase, endOfNextSemester, endOfTerm, maxConsecutiveFullTime, normalizeEntryTerm, nthSemester, pastDeadline, semesterNumber, semesterSeq, shiftFallSpringSemesters, startOfTerm, termIndex, termLabel, termOfDate, compareTerm } from '../term.ts';
import type { ConditionMark, CourseEntry, DetailPart, Grade, RequirementResult, Status, Student, Term, DeadlineInfo } from '../types.ts';
import type { Ctx } from './context.ts';
import { noteOf, capRow, heldForMissingParams, beforeForfeiture, priorRulesQualifierHeld, clockShiftNote, forfeitFact, forfeitNote, defenseRegistrationNote, courseContributions, graduateSchoolCondition, courseFeeds, creditsReachedAt, defendGpaNote, joinedDetail, lastCompletion, missingParamDetail, monthsWord, provisionalCourseIds, thresholdRow, timeLimitDate, timeLimitRow, countedCourseIds, pendingCourseIds, titleCount, titleCountWord, countWord, ordinalWord, gpaMinText } from './context.ts';
import { fullTimeTermRecords, graduateLevelParts, longestFullTimeRun, ongoingFullTimeRun, sameTermDuplicate } from './residency.ts';
import { advisorTttState, BASIC_GROUP, defendedBelowGpaNote, gpaText, msCandidacyApplicationRow, otherDegreeCapRow } from './shared.ts';
import { transferRow } from './transfer.ts';
import { BS_SHARED_CREDITS_MAX, lastNotreDameTermBefore, spentOnBachelorsAndMasters } from '../allocate.ts';

/** How many additional semesters the DGS granted under §4.4 (DGS 2026-10-03:
 * any number; the older tick box reads as one). */
export function qualifierExtensionSemesters(ctx: Ctx): number {
  const a = ctx.student.attestations;
  const n = a.qualifierExtensionSemesters;
  if (n !== undefined && Number.isFinite(n) && n > 0) return Math.floor(n);
  return a.qualifierExtensionGranted ? 1 : 0;
}

/** Admission to candidacy needs the Graduate School's own form by its calendar
 * deadline (Academic Code §6.1.6 / §6.2.9: "It is the student's responsibility
 * to apply for admission by submitting the appropriate form"). The dates
 * change every year and are not in the rules sheet; a display-only
 * `candidacy_form_deadlines` row may carry this year's (policy review 2026-10-03). */
export function candidacyFormSentence(ctx: Ctx, degree: 'doctoral' | 'master’s'): string {
  const dates = ctx.rules.parameters.raw.get('candidacy_form_deadlines')?.value.trim();
  return `Admission to ${degree} candidacy also needs the Graduate School’s application form, submitted through the Grad Admin by the Graduate School calendar’s deadline for that semester${dates ? ` (${dates})` : ''} (Academic Code ${degree === 'doctoral' ? '§6.2.9' : '§6.1.6'})`;
}

// The allowances sit under Coursework (DGS 2026-10-27: "Fold these unless
// they become relevant. Then, include it under 'Coursework'") — still meters,
// not verdicts (2026-09-27); the residency sits under Basic requirements and
// the eight-year limit last under Dissertation and defense (DGS 2026-10-27),
// so there is no "Residence and time" group.
const COURSEWORK = 'Coursework — §4.2';
const QUALIFIER = 'Qualifying examination — §4.4';
// The DGS's name for the §4.5 examination (2026-09-06); the handbook quotes
// below stay verbatim. "and candidacy" since admission to candidacy became a
// row of its own (DGS 2026-10-04).
const CANDIDACY = 'Oral Candidacy Exam (OCE) and candidacy — §4.5';
const DISSERTATION = 'Dissertation and defense — §4.7';

/** The Ph.D.'s total credits (§4.2's 60, from the sheet), held at the
 * Graduate School's sixty for a student without a previously awarded master's
 * (policy review round 4, P4-data-1; DGS 2026-10-11: option (a)). Academic Code
 * §6.2.1: "At least sixty (60) credit hours, or a minimum of 30 credit hours
 * beyond a previously awarded master's degree, are required for the Ph.D." —
 * so a lower row stands for a student who holds a master's, and the sheet check
 * warns about it either way. */
export function phdTotalRequired(ctx: Ctx): number | undefined {
  return phdTotalFor(ctx.params, ctx.student);
}
/** The same, from the sheet and the record alone — the page's coursework key
 * reads it too, so it states the total the card holds (round 5, item 15). */
export function phdTotalFor(params: Ctx['params'], student: Ctx['student']): number | undefined {
  const n = params.number('phd_total_credits_min');
  if (n === undefined) return undefined;
  const heldMasters = student.priorMs === 'completed' || student.ndMasters !== undefined;
  return heldMasters ? n : Math.max(n, PHD_TOTAL_CREDITS_FLOOR);
}

/** Taken at Notre Dame for §4.2's nine: in this program, or in the student's
 * own Notre Dame MSCSE (DGS 2026-09-22). */
const atNotreDame = (c: { entry: { origin: string }; ndMastersCredit?: true }): boolean => c.entry.origin === 'nd' || c.ndMastersCredit === true;

export function phdRows(ctx: Ctx): RequirementResult[] {
  const rows: RequirementResult[] = [];

  // §4.2: "The graduate school requires a total of sixty (60) credits of
  // courses and research for the Ph.D." Only passed courses count toward the
  // total (DGS decision 2026-08-31).
  rows.push(
    thresholdRow({
      id: 'phd.credits.total',
      group: COURSEWORK,
      title: `${titleCount(phdTotalRequired(ctx), 60)} total credits of courses and research`,
      shortTitle: `${titleCount(phdTotalRequired(ctx), 60)} total credits`,
      sums: ctx.alloc.total,
      ...courseFeeds(ctx, (p) => p.countedRegular + p.countedOther),
      contributions: courseContributions(ctx, (p) => p.countedRegular + p.countedOther),
      graduateSchool: graduateSchoolCondition(ctx, (p) => p.countedRegular + p.countedOther, (a) => a.total),
      required: phdTotalRequired(ctx),
      requiredKey: 'phd_total_credits_min',
      section: '§4.2',
      quote: 'The graduate school requires a total of sixty (60) credits of courses and research for the Ph.D.',
      provisionalCourses: provisionalCourseIds(ctx, (p) => p.countedRegular + p.countedOther),
    }),
  );

  // §4.2: "The CSE department requires a minimum of twenty-four (24) credit
  // hours of regular courses at the 60000 level or higher." Up to 6 CSE-4xxxx
  // credits count inside the 24 (DGS answer to Q4, 2026-08-31).
  rows.push(
    thresholdRow({
      id: 'phd.credits.regular',
      group: COURSEWORK,
      // The title names the allowance the department reads into the next
      // sentence (red-team wording table, DGS 2026-09-12): a student planning
      // from the title alone should not plan against a floor the app does not
      // enforce.
      // The allowance left the title on 2026-09-27 (DGS: it wrapped to three
      // lines everywhere) for a sentence on every unmet card; the cap card
      // states it permanently.
      title: `At least ${titleCount(ctx.params.number('phd_regular_credits_min'), 24)} credits of regular courses at the 60000 level or higher`,
      shortTitle: `${titleCount(ctx.params.number('phd_regular_credits_min'), 24)} regular-course credits`,
      extraDetail: [`Up to ${ctx.params.number('phd_4xxxx_cse_credits_max') ?? 'a limited number of'} approved CSE 4xxxx credits may count inside these (§4.2)`],
      sums: ctx.alloc.regular,
      ...courseFeeds(ctx, (p) => p.countedRegular),
      contributions: courseContributions(ctx, (p) => p.countedRegular),
      graduateSchool: graduateSchoolCondition(ctx, (p) => p.countedRegular, (a) => a.regular),
      required: ctx.params.number('phd_regular_credits_min'),
      requiredKey: 'phd_regular_credits_min',
      section: '§4.2',
      quote:
        'The CSE department requires a minimum of twenty-four (24) credit hours of regular courses at the 60000 level or higher.',
      provisionalCourses: provisionalCourseIds(ctx, (p) => p.countedRegular),
    }),
  );

  rows.push(seminarRow(ctx));

  // §4.2 (September 2026 edition): "Up to six (6) credits from CSE 4xxxx may
  // count toward both the graduate school's 60-credit requirement and the
  // department's 24-credit regular course requirement, subject to approval of
  // the student's advisor and DGS." The handbook's allowance names the 40000
  // level; the DGS applies the SAME six credits to any CSE course below the
  // 60000 level the rules sheet permits, 50000-level bridge courses included
  // (2026-09-09): a sheet cell saying a course may count toward the degree is
  // a permission, not an exemption from §4.2's other limits.
  rows.push(
    capRow({
      id: 'phd.cap.fourk',
      group: COURSEWORK,
      title: `At most ${titleCount(ctx.params.number('phd_4xxxx_cse_credits_max'), 6)} credits from CSE courses below the 60000 level`,
      capId: 'fourk',
      capLabel: 'credits below the 60000 level',
      limitKey: 'phd_4xxxx_cse_credits_max',
      section: '§4.2',
      quote:
        "Up to six (6) credits from CSE 4xxxx may count toward both the graduate school’s 60-credit requirement and the department’s 24-credit regular course requirement, subject to approval of the student’s advisor and DGS.",
      ctx,
      // "subject to approval of the student's advisor and DGS" — the sentence
      // this row quotes to the student. The row used to read Met while naming
      // the very courses awaiting that approval (interface review R3,
      // 2026-09-18); it now reads as conditionally satisfied until they have
      // it, exactly as the non-CSE cap below already did.
      approvalDriven: true,
    }),
  );

  // §4.2 (September 2026 edition): "Up to nine (9) credits at the 60000 level
  // or higher taken from a department other than CSE may be used to satisfy
  // the course requirement, subject to approval of the student's advisor and
  // DGS."
  rows.push(
    capRow({
      id: 'phd.cap.noncse',
      group: COURSEWORK,
      title: `At most ${titleCount(ctx.params.number('phd_noncse_6xxxx_credits_max'), 9)} credits from outside CSE (60000 level or higher)`,
      capId: 'noncse',
      capLabel: 'non-CSE allowance credits',
      limitKey: 'phd_noncse_6xxxx_credits_max',
      section: '§4.2',
      quote:
        "Up to nine (9) credits at the 60000 level or higher taken from a department other than CSE may be used to satisfy the course requirement, subject to approval of the student’s advisor and DGS.",
      ctx,
      approvalDriven: true,
    }),
  );

  // §4.2 (September 2026 edition): "Regardless of any credits transferred, all
  // Ph.D. students must take at least nine (9) credits of regular courses at
  // Notre Dame in order to satisfy the qualifying examination described in
  // section 4.4." (The July text lacked "of regular courses"; the DGS's
  // 2026-09-11 reading is now the handbook's own — P1-page-text-engine-3.)
  rows.push(
    thresholdRow({
      id: 'phd.credits.nd',
      group: COURSEWORK,
      // Regular-course credits only (DGS 2026-09-11: "the 9 credits at ND
      // should be regular classes") — research and seminar credits taken at
      // Notre Dame do not satisfy this, and the title says so.
      title: `At least ${titleCount(ctx.params.number('phd_nd_credits_min'), 9)} credits of regular courses taken at Notre Dame`,
      shortTitle: `${titleCount(ctx.params.number('phd_nd_credits_min'), 9)} regular credits at ND`,
      sums: ctx.alloc.ndRegular,
      ...courseFeeds(ctx, (p) => p.ndRegularCredits ?? 0),
      contributions: courseContributions(ctx, (p) => p.ndRegularCredits ?? 0),
      required: ctx.params.number('phd_nd_credits_min'),
      requiredKey: 'phd_nd_credits_min',
      section: '§4.2',
      quote:
        'Regardless of any credits transferred, all Ph.D. students must take at least nine (9) credits of regular courses at Notre Dame in order to satisfy the qualifying examination described in section 4.4.',
      // Notre Dame coursework from BEFORE this program: a 4+1's undergraduate
      // 60000-level courses count toward the 60 and the 24 but not toward
      // these nine (DGS 2026-09-13: "it does not count towards the nine new
      // credits that need to be earned at Notre Dame during the degree
      // program"); the regular courses of the student's own Notre Dame MSCSE
      // DO count here (DGS 2026-09-22: "The regular courses taken at ND during
      // the MSCSE should count"). Said out loud only when the student actually
      // has undergraduate coursework of that kind, so a shortfall does not
      // read as a data-entry problem they could fix.
      // Only Notre Dame coursework taken as an undergraduate — not non-degree
      // or before-admission coursework, nor an earlier program's §5.2
      // transfer credit (credit-transfer review 2026-10-28, #38).
      extraDetail: ctx.classified.some(
        (c) =>
          c.entry.origin === 'transfer' &&
          isNotreDameInstitution(c.entry.institution) &&
          c.notTransferCredit === true &&
          !c.ndMastersCredit &&
          !c.nonDegree &&
          !c.ndBeforeAdmission &&
          c.pool === 'regular' &&
          c.ineligibleReason === undefined,
      )
        ? ['Notre Dame coursework you took as an undergraduate counts toward the 60 and the 24, but not here: these nine are graduate credits earned at Notre Dame — in the Ph.D., or in your Notre Dame MSCSE, which the Graduate School treats as the same graduate program (§4.2)']
        : undefined,
    }),
  );

  // The Graduate School, through the DGS (2026-09-22): "Only up to 6 credits
  // may double-count towards two degrees. If 6 credits have double-counted to
  // BS & MS, no more credits can double-count to BS & PhD later when the
  // student pursues PhD." The row appears only for a student with a course
  // that draws on it — Notre Dame coursework their bachelor's degree used.
  if (ctx.classified.some((c) => c.caps.includes('sharedbs'))) {
    const spent = spentOnBachelorsAndMasters(ctx.student);
    const base = BS_SHARED_CREDITS_MAX;
    rows.push(
      capRow({
        id: 'phd.cap.sharedbs',
        group: COURSEWORK,
        title: `At most ${BS_SHARED_CREDITS_MAX} credits counted toward two degrees (your bachelor’s and the Ph.D.)`,
        capId: 'sharedbs',
        capLabel: 'credits that may still count toward both your bachelor’s degree and the Ph.D.',
        section: 'Graduate School (2026-09-22 answer)',
        quote:
          'Only up to 6 credits may double-count towards two degrees. If 6 credits have double-counted to BS & MS, no more credits can double-count to BS & PhD later when the student pursues PhD.',
        ctx,
        approvalDriven: true,
        // The source and the app's reading, out of the quote (policy review
        // round 3, P3-text-engine-5), after the spent-credits sentence.
        extraDetail: [
          ...(spent > 0 && base !== undefined
            ? [
                base - spent <= 0
                  ? `All ${formatCredits(base)} shared credits were used by the courses you said counted toward both your bachelor’s degree and your MSCSE, so none can also count toward the Ph.D.`
                  : `${formatCredits(spent)} of the ${formatCredits(base)} credits were used by the courses you said counted toward both your bachelor’s degree and your MSCSE, so ${formatCredits(base - spent)} ${base - spent === 1 ? 'credit' : 'credits'} can still count toward both your bachelor’s degree and the Ph.D.`,
              ]
            : []),
          // Once the six are spent, nothing waits for a confirmation (review of the fixes, 2026-10-29).
          base - spent <= 0
            ? 'The Graduate School’s answer to the department, through the DGS, 2026-09-22 — Academic Code §4.6 writes the six-credit exception for an integrated bachelor’s/master’s program only'
            : 'The Graduate School’s answer to the department, through the DGS, 2026-09-22 — Academic Code §4.6 writes the six-credit exception for an integrated bachelor’s/master’s program only, so each such course waits for the DGS’s confirmation',
        ],
      }),
    );
  }

  // Academic Code §2.2's nine credits shared with a second Notre Dame
  // degree the student is enrolled in at the same time (policy review
  // 2026-10-04, P2-ac-1-3-2) — shown only when a course draws on it.
  const otherDegree = otherDegreeCapRow(ctx, { id: 'phd.cap.otherdegree', group: COURSEWORK });
  if (otherDegree) rows.push(otherDegree);

  rows.push(transferRow(ctx, { id: 'phd.transfer', group: COURSEWORK, capKeyCompleted: 'phd_transfer_completed_ms_credits_max', section: '§4.2, §5.2' }));
  rows.push(residencyRow(ctx));

  // The five rows carry their own pills but the umbrella is what the
  // headline counts (DGS 2026-09-27: it counted the qualifier six times).
  const qualifierChildren = [...coreRows(ctx), categoriesRow(ctx), researchQualifierRow(ctx)].map((c) => ({ ...c, unscored: true as const }));
  // §4.4's four semesters bind EVERY component (DGS 2026-09-29: a core area
  // still open after the umbrella's deadline read "In progress" while the
  // umbrella read "Overdue"): each open component carries the umbrella's
  // deadline, and reads Overdue once it has passed. The research component
  // keeps its own, earlier, §4.4.3 deadline.
  const qualifierDue = qualifierDeadline(ctx);
  // §4.2 conditions the qualifier on nine regular credits at Notre Dame (F3,
  // 2026-09-12): the umbrella cannot read "met" while that row is not.
  if (qualifierPassedUnderPriorRules(ctx)) {
    // The qualifier rule changed several times in four years (DGS
    // 2026-09-21): a student in their third year or later may attest that
    // they passed the examination under the requirements in force at the
    // time. The examination is then complete — the Grad Admin's record is
    // what counts — and the current rule's three components do not apply.
    rows.push(...qualifierRowsPassedUnderPriorRules(ctx, qualifierChildren));
  } else {
    const dated = qualifierChildren.map((c) => withQualifierDeadline(ctx, c, qualifierDue));
    rows.push(qualifierUmbrellaRow(ctx, dated, rows.find((r) => r.id === 'phd.credits.nd'), qualifierDue));
    rows.push(...dated);
  }
  // One card for the three (DGS 2026-10-04: "These seem to overlap. Can they
  // be merged into one card?"): admission to candidacy lists the OCE and the
  // RCR training among its conditions, so their rows are kept — the emails
  // and the milestone dates read them — but shown inside the admission card
  // and not counted on their own.
  // The OCE waits for the coursework (CSE §4.5; DGS 2026-10-05: the 24
  // regular-course credits and the qualifier's core-knowledge and
  // specialization courses, completed or finishing this semester). Until then
  // the OCE and admission read Not started (DGS 2026-10-04).
  const ready = oceReadiness(ctx, rows);
  const rcr = rcrRow(ctx);
  // A missing sheet number never lets a dated row read Met (item 1, review
  // 2026-10-10): a dated OCE is read against the regular-course credits (§4.5),
  // a dated admission against §2.2's GPA bar, the award along the way against
  // both the GPA bar and the master's five years. The dated OCE is read against
  // the specialization at the exam too (P3-cse-4b-1), so its three numbers hold
  // it as well — unless the qualifier was passed under the earlier
  // requirements, which the exam's check then skips (policy review round 4,
  // P4-phd-4, 2026-10-11: with category_courses_required gone, an exam short of
  // its specialization read Met and the admission card said "apply now").
  const m = ctx.student.milestones;
  const oceRow = candidacyRow(ctx, ready);
  const oceKeys = ['phd_regular_credits_min', ...(qualifierPassedUnderPriorRules(ctx) ? [] : ['category_courses_required', 'category_distinct_groups_required', 'category_min_grade'])];
  const oce = m.candidacyPassed ? heldForMissingParams(oceRow, ctx, oceKeys) : oceRow;
  rows.push({ ...rcr, unscored: true, mergedInto: 'phd.candidacyAdmission' });
  rows.push({ ...oce, unscored: true, mergedInto: 'phd.candidacyAdmission' });
  const admission = candidacyAdmissionRow(ctx, { oce, rcr, coursework: ready });
  rows.push(m.candidacyAdmitted ? heldForMissingParams(admission, ctx, ['gpa_min']) : admission);
  rows.push(...dissertationRows(ctx));
  // §4.5's MSCSE cannot be earned twice. A Ph.D. student who already holds the
  // Notre Dame MSCSE (their master's before this program) has no along-the-way
  // row at all — showing it would offer them a degree they hold and count
  // their credits from zero toward it (DGS 2026-09-09).
  if (ctx.student.ndMasters === undefined) {
    const alongRow = msAlongTheWayRow(ctx);
    // …and, since the award waits with its exam (P4-phd-5), on the numbers the
    // exam's coursework check reads at the exam (oceKeys) — all of them: the
    // regular-credit number was left out, so with it missing the award read
    // Met beside an OCE that could not be evaluated (policy review round 5;
    // DGS 2026-10-14).
    const heldAlong = m.candidacyPassed ? heldForMissingParams(alongRow, ctx, ['gpa_min', 'ms_time_limit_years', ...oceKeys]) : alongRow;
    // Held for a missing number, the met branch's notes no longer hold: its
    // request to the Grad Admin is not ready, the candidacy form is not due, and the
    // tick box is not on the page (round 5 verification; DGS 2026-10-14).
    const along =
      heldAlong.status === 'cannot_evaluate' && alongRow.status === 'met' && heldAlong.detailParts
        ? {
            ...heldAlong,
            ...joinedDetail([
              ...heldAlong.detailParts.filter((p) => !(typeof p === 'object' && 'note' in p && /MSCSE along the way request|To receive it, tick|candidacy also needs the Graduate School’s application form/.test(p.note))),
              ...(alongRow.statusLabel === 'Qualifies' ? [{ note: 'You may qualify for the MSCSE along the way; once the rules sheet is complete, the page asks whether you want it (§3.1, §4.5)' }] : []),
            ]),
          }
        : heldAlong;
    rows.push(along);
    // The MSCSE along the way needs the master's candidacy application too
    // (DGS Handbook §3.21.1; 2026-10-04): shown once the award's
    // requirements are met, or once dated.
    const candidacy = msCandidacyApplicationRow(ctx, { group: CANDIDACY, ready: along.status === 'met' && alongTheWayWanted(ctx.student), alongTheWay: true });
    if (candidacy) rows.push(candidacy);
  }
  return rows;
}

/** The term the department's qualifier clocks count from (DGS 2026-10-03:
 * "qualifier clock runs from the transfer"): for a student who moved from the
 * unfinished Notre Dame MSCSE into the Ph.D., the semester of the move once it
 * is entered (a summer move counts from the fall, as a summer entry does); for
 * everyone else, and until that semester is entered (red-team RT-134), the
 * entry term. §4.3's eight years and §4.5's eighth semester keep the entry term
 * (DGS 2026-09-26). audit.ts puts it in the context as `qualifierEntry`; the
 * page asks it whether to offer the earlier-requirements box. */
export function qualifierClockStart(student: Pick<Student, 'entryTerm' | 'background'>): Term {
  const entry = normalizeEntryTerm(student.entryTerm).term;
  const moved = student.background?.graduate === 'nd-mscse-transfer' ? student.background.transferredTerm : undefined;
  return moved !== undefined && compareTerm(moved, entry) > 0 ? normalizeEntryTerm(moved).term : entry;
}

/** The attestation stands only for a student in their third year or later
 * (DGS 2026-09-21): the fifth semester has begun, counted on the qualifier
 * clock from `start` (`qualifierClockStart`) — so from the transfer for a
 * student who moved from the MSCSE, as the qualifier's own four semesters are
 * (red-team RT-261, question Q22; DGS 2026-12-11: "From the transfer (1)").
 * A ticked box on an earlier record is ignored (and audit() warns). */
export function qualifierPriorRulesEligible(start: Term, todayIso: string): boolean {
  return compareTerm(termOfDate(todayIso), nthSemester(start, 5)) >= 0;
}
export function qualifierPassedUnderPriorRules(ctx: Ctx): boolean {
  return ctx.student.attestations.qualifierPassedUnderPriorRules === true && qualifierPriorRulesEligible(ctx.qualifierEntry, ctx.today);
}
function qualifierRowsPassedUnderPriorRules(ctx: Ctx, children: RequirementResult[]): RequirementResult[] {
  // No quote (DGS 2026-10-03, P1-page-text-engine-7: "Do not quote anything.
  // Just state that those who passed the qualifier under earlier rules are not
  // subject to the new rules."). The card used to show a paraphrase as if it
  // were §4.4's own sentence; the exemption is the DGS's (2026-09-21), so it
  // is stated as a note that names the section, and the citation carries no
  // quote (report.ts then prints none).
  // After a readmission following five years or more away, an examination
  // from before it waits for the DGS (Academic Code §5.5; P3-ac-5a-3, DGS
  // 2026-10-05) — the attestation carries no date, so the DGS is asked.
  const forfeit = priorRulesQualifierHeld(ctx);
  // The DGS ruled that the examinations stand (the Approvals tick): said on
  // the card, as a released dated examination says it.
  const ruledToStand = ctx.forfeitBefore !== undefined && !forfeit;
  const umbrella: RequirementResult = {
    id: 'phd.qualifier',
    group: QUALIFIER,
    title: 'Qualifying examination — all components',
    status: forfeit ? 'needs_dgs_review' : 'met',
    ...(forfeit ? { forfeitReview: true as const } : {}),
    ...joinedDetail([
      'Passed under the earlier qualifier requirements, as you attested under “Approvals you already have”',
      // The third year it needs is counted from the MSCSE start while the
      // semester of a move into the Ph.D. is not entered (RT-134, RT-261).
      ...transferTermNotEnteredNote(ctx, 'The third year your attestation needs is'),
      ...(forfeit ? [{ note: `If you passed it before your readmission in ${termLabel(ctx.forfeitBefore!)}, after ${ctx.forfeitLengthUnknown ? 'a time away your record does not date' : 'an interruption of five years or more'}: ${forfeitNote(ctx)}` }] : []),
      ...(ruledToStand ? [{ note: `The DGS and the Graduate School ruled that your examinations from before your readmission in ${termLabel(ctx.forfeitBefore!)} stand, as you ticked under Approvals (Academic Code §5.5)` }] : []),
      { note: 'Students who passed the qualifying examination under the earlier rules are not subject to the current requirements of §4.4 (DGS 2026-09-21)' },
      { note: 'The Grad Admin’s record of the examination is what counts' },
      ...(ctx.student.milestones.qualifierFormFiled ? [] : [{ note: `If the completion is not recorded yet, ${ASK_TO_RECORD_QUALIFIER} it (§4.4)` }]),
    ]),
    deadline: { date: ctx.today, approx: true, state: 'done', label: 'Complete' },
    citation: { section: '§4.4', quote: '' },
  };
  const components = children.map((c) => ({
    ...c,
    status: 'not_applicable' as const,
    detail: 'Not required: the qualifying examination was passed under the earlier requirements (your attestation).',
    deadline: undefined,
  }));
  return [umbrella, ...components];
}

/** §4.2: "Two credits of Research Seminar (CSE 63801 and CSE 63802) are
 * required and expected to be taken during the ﬁrst year of the program."
 *
 * The first year is a requirement, not only an expectation (DGS 2026-10-04,
 * P1-sheet-9: "Make this a requirement."): both seminars are due by the end of
 * the program's second semester — counted from the Ph.D.'s own start, the
 * transfer term for a student who came from the MSCSE (DGS 2026-10-03, with
 * the §4.4 qualifier clocks). "The first year" is the handbook's own phrase,
 * so its two semesters are written here, not on the sheet. A seminar passed
 * after that goes to the DGS; a missing one reads Overdue once it is past. */
/** A move from the unfinished Notre Dame MSCSE with its semester not entered
 * (red-team RT-134, 2026-12-10): audit.ts counts the qualifier clocks and the
 * first-year seminars from the entry term — the MSCSE start — until it is
 * (`qualifierEntry`, DGS 2026-10-03), and each such row says so beside the
 * date it gives. Wording only: no status or date moves. `what` opens the
 * sentence ("The four semesters are"); `cite` closes it. */
function transferTermNotEnteredNote(ctx: Ctx, what: string, cite = ''): DetailPart[] {
  const b = ctx.student.background;
  if (ctx.student.program !== 'phd' || b?.graduate !== 'nd-mscse-transfer' || b.transferredTerm !== undefined) return [];
  return [{ note: `${what} counted from ${termLabel(ctx.entry)}, the semester you started the MSCSE, because the semester you transferred into the Ph.D. is not entered — enter it with “Change” beside your earlier degrees in the Transcripts card${cite}` }];
}

function seminarRow(ctx: Ctx): RequirementResult {
  const quote =
    'Two credits of Research Seminar (CSE 63801 and CSE 63802) are required and expected to be taken during the first year of the program.';
  const wanted = ctx.params.courseList('phd_seminar_courses');
  let status: Status;
  const parts: DetailPart[] = [];
  const satisfied: string[] = [];
  const seminarInProgress: string[] = [];
  let deadline: DeadlineInfo | undefined;
  // Passed after the first year and nothing else in question: done late, as a
  // late OCE or a late qualifier component is — the row keeps its question for
  // the DGS, and the eight-year row counts it complete (policy review round 4,
  // P4-phd-2; DGS 2026-10-12: "apply the suggested handling").
  let completedLate = false;
  if (wanted === undefined) {
    status = 'cannot_evaluate';
    parts.push(missingParamDetail('phd_seminar_courses'));
  } else {
    // Two semesters of enrollment: a placed medical leave inside the first
    // year moves it (red-team RT-032; DGS 2026-12-11, Q12 (a)).
    const firstYear = enrolledSemesterFrom(ctx, ctx.qualifierEntry, 2);
    const dueTerm = firstYear.term;
    const dueDate = endOfTerm(dueTerm).date;
    const dueLabel = `the end of ${termLabel(dueTerm)} — the first year${firstYear.leaves > 0 ? `, extended by ${leaveSemestersPhrase(firstYear.leaves)}` : ''}`;
    const passedIn: Term[] = [];
    // A seminar passed only before a readmission after five years or more
    // (Academic Code §5.5; P3-ac-5a-3, DGS 2026-10-05) waits for the DGS, as
    // its credits do on the credit rows.
    const fromBeforeGap: string[] = [];
    // A passed seminar whose credit waits for a ruling (red-team RT-007,
    // 2026-12-10) — taken in non-degree status (DGS 2026-12-09), non-degree
    // coursework from before admission (2026-10-03), shared with another degree
    // before the Graduate School approves the plan (DGS Handbook §2.9): the
    // allocator counts it provisionally, so the credit requirement is not met
    // until the ruling — its tick (dgsHoldApproved, dualPlanApproved) makes the
    // tier definite, and "done" returns by itself. Named on the row, as the
    // readmission hold above is.
    const held: { id: string; course: (typeof ctx.classified)[number] }[] = [];
    const refused: (typeof ctx.classified)[number][] = [];
    // An Incomplete past its deadline: an F unless the Graduate School
    // extended it, which the review request asks the DGS (2026-10-03) — said
    // as such, never "not yet" (red-team RT-260).
    const lapsed: (typeof ctx.classified)[number][] = [];
    const byMaximum = (c: (typeof ctx.classified)[number]): boolean => (ctx.alloc.perCourse.find((p) => p.course === c)?.boundCaps ?? []).some((id) => id.startsWith('term:'));
    const states = wanted.map((id) => {
      // The record's id as every lookup reads it ("cse 63802" is CSE 63802 — RT-006).
      const entries = ctx.classified.filter((c) => !c.superseded && canonicalCourseId(c.entry.courseId) === id);
      // §4.2 names this a credit requirement (2 credits), so a passed grade
      // below C does not satisfy it either (Academic Code §4.3, DGS decision
      // 2026-09-12) — unlike §4.4.1 core knowledge, which only asks "passed".
      // A seminar entry the allocator refused (an unrecognised duplicate, a
      // lapsed Incomplete) does not satisfy it either (policy review 2026-10-03).
      // A seminar is a credit requirement ("two credits"): a registration whose
      // credit a cap refused — the semester's maximum — has not met it, though
      // it passed (credit-transfer review 2026-10-28, #69: its line read "not
      // counted" beside "done").
      const counts = (c: (typeof entries)[number]): boolean => {
        const a = ctx.alloc.perCourse.find((p) => p.course === c);
        return a === undefined || a.countedRegular + a.countedOther > 0;
      };
      const passing = (c: (typeof entries)[number]): boolean => passesCreditFloor(c.entry.grade) && isPassed(c.entry.grade) && c.ineligibleReason === undefined && counts(c);
      // A pass after a readmission before one the Academic Code holds from
      // before it (§5.5): seminar attempts are never superseded, so both stay,
      // and the earliest was the held one (red-team RT-258). The core-area
      // rows skip a held pass the same way.
      const passedEntry = entries.find((c) => passing(c) && !c.interrupted) ?? entries.find(passing);
      const ip = entries.some((c) => isInProgress(c.entry.grade) && !c.incompleteLapsed && counts(c));
      // In progress and not yet passed: a seminar the row may count, on its
      // line (red-team RT-070).
      if (ip && !passedEntry) seminarInProgress.push(id);
      if (passedEntry) {
        satisfied.push(id);
        passedIn.push(passedEntry.entry.term);
        if (passedEntry.interrupted) fromBeforeGap.push(id);
        else if (passedEntry.tier === 'provisional') held.push({ id, course: passedEntry });
      }
      const heldHere = passedEntry !== undefined && held.some((h) => h.course === passedEntry);
      // The semester it was taken (DGS 2026-09-22, for the advisor summary):
      // "CSE 63801: done (Fall 2026)".
      const taken = passedEntry ?? entries.find((c) => isInProgress(c.entry.grade) && counts(c));
      // Taken — passed or in progress — but its credit refused by a cap (the
      // semester's maximum): said as such, never "not yet", and the remedy is
      // that cap's, not retaking it (review of the fix, 2026-10-29).
      const refusedEntry =
        passedEntry || ip
          ? undefined
          : entries.find((c) => passesCreditFloor(c.entry.grade) && (isPassed(c.entry.grade) || (isInProgress(c.entry.grade) && !c.incompleteLapsed)) && c.ineligibleReason === undefined && !counts(c));
      const lapsedEntry = passedEntry || ip || refusedEntry ? undefined : entries.find((c) => isInProgress(c.entry.grade) && c.incompleteLapsed);
      if (refusedEntry) {
        const reason = ctx.alloc.perCourse.find((p) => p.course === refusedEntry)?.excludedReason;
        refused.push(refusedEntry);
        parts.push(`${id}: taken ${termLabel(refusedEntry.entry.term)}, not counted${reason ? ` — ${reason}` : ''}`);
      } else if (lapsedEntry) {
        lapsed.push(lapsedEntry);
        parts.push(`${id}: Incomplete past its deadline (${termLabel(lapsedEntry.entry.term)})`);
      } else
        parts.push(
          `${id}: ${passedEntry ? (heldHere ? 'passed' : 'done') : ip ? 'in progress' : 'not yet'}${taken ? ` (${termLabel(taken.entry.term)})` : ''}${
            heldHere ? ` — its credit waits for ${passedEntry.dualPlanOnly ? 'the Graduate School’s approval of your dual-degree plan' : 'the DGS'}` : ''
          }`,
        );
      return passedEntry ? 'met' : ip ? 'in_progress' : 'unmet';
    });
    const transferNote: DetailPart[] =
      compareTerm(ctx.qualifierEntry, ctx.entry) !== 0
        ? [{ note: `The first year is counted from your transfer into the Ph.D. in ${termLabel(ctx.qualifierEntry)}` }]
        : transferTermNotEnteredNote(ctx, 'The first year is');
    const lapsedAsk = (): string =>
      `the review request asks the DGS whether the Graduate School extended your Incomplete in ${lapsed.map((c) => courseName(c.entry)).join(' and ')} (Academic Code §4.4)`;
    if (states.every((x) => x === 'met')) {
      // Done: on time when the later of the two was passed by the end of the
      // first year; after it, the DGS confirms.
      const last = passedIn.reduce((a, b) => (compareTerm(a, b) >= 0 ? a : b));
      if (compareTerm(last, dueTerm) <= 0) {
        status = 'met';
        deadline = { date: dueDate, approx: true, state: 'done', label: `Done ${termLabel(last)}` };
      } else {
        status = 'needs_dgs_review';
        deadline = { date: dueDate, approx: true, state: 'done', label: `Done ${termLabel(last)} — after ${dueLabel}` };
        parts.push({ note: `Taken after ${dueLabel} (approximate) — §4.2 requires both seminars in the first year of the program; confirm with the DGS` }, ...transferNote);
        // Lateness is the only question unless a seminar also predates a
        // readmission after five years or more, which the DGS rules on too.
        if (fromBeforeGap.length > 0) parts.push(`${fromBeforeGap.join(', ')} taken ${forfeitFact(ctx)}`, { note: forfeitNote(ctx) });
        else if (held.length === 0) completedLate = true;
      }
    } else if (ctx.today > dueDate) {
      status = 'unmet';
      deadline = { date: dueDate, approx: true, state: 'overdue', label: `Overdue — was due by ${dueLabel} (approximate)` };
      // What each missing seminar needs (a final check of the fixes,
      // 2026-10-29: one refused and one never taken read only "talk to the DGS
      // about taking the missing one", while the email named the overload):
      // the overload only when a semester's maximum refused it — not the
      // non-degree twelve or another cap — and for each such semester. A
      // seminar still in progress needs neither, so with no clause the note is
      // the rule alone — it read "…of the program; ." (red-team RT-016).
      const clauses = [
        ...(states.filter((x) => x === 'unmet').length > refused.length + lapsed.length ? ['talk to the DGS about taking the missing one'] : []),
        ...(lapsed.length > 0 ? [lapsedAsk()] : []),
        ...(refused.length > 0
          ? [
              `${refused.map((c) => courseName(c.entry)).join(' and ')} ${refused.length === 1 ? 'was' : 'were'} taken but not counted — ${
                refused.every(byMaximum)
                  ? `if a credit overload was approved for you in ${[...new Set(refused.map((c) => termLabel(c.entry.term)))].join(' and ')}, tick it under Approvals you already have; otherwise check ${new Set(refused.map((c) => termLabel(c.entry.term))).size === 1 ? 'that semester' : 'those semesters'} for a duplicate row or a wrong credit value (Academic Code §3.8)`
                  : 'talk to the DGS about it'
              }`,
            ]
          : []),
      ];
      parts.push({ note: ['§4.2 requires both seminars in the first year of the program', ...clauses].join('; ') }, ...transferNote);
    } else {
      status = states.every((x) => x !== 'unmet') ? 'in_progress' : 'unmet';
      deadline = openDeadline(dueDate, ctx.today, `Due by ${dueLabel} (approximate)`);
      if (lapsed.length > 0) parts.push({ note: `${lapsedAsk().charAt(0).toUpperCase()}${lapsedAsk().slice(1)}` });
      parts.push(...transferNote);
    }
    if (status === 'met' && fromBeforeGap.length > 0) {
      status = 'needs_dgs_review';
      parts.push(`${fromBeforeGap.join(', ')} taken ${forfeitFact(ctx)}`, { note: forfeitNote(ctx) });
    }
    if (status === 'met' && held.length > 0) status = 'needs_dgs_review';
    // What each held seminar waits for, in the allocator's words (they carry
    // the citation, so they are notes).
    for (const h of held) if (h.course.approvalPending) parts.push({ note: `${h.id}: ${h.course.approvalPending}` });
  }
  return {
    id: 'phd.seminar',
    group: COURSEWORK,
    title: '2 credits of Research Seminar in year one',
    shortTitle: 'Research seminar (2 cr)',
    status,
    ...(completedLate ? { completedLate: true as const } : {}),
    ...joinedDetail(parts),
    ...(deadline ? { deadline } : {}),
    ...(satisfied.length > 0 ? { satisfiedBy: satisfied } : {}),
    ...(seminarInProgress.length > 0 ? { pendingBy: seminarInProgress } : {}),
    citation: { section: '§4.2', quote },
  };
}

/** §4.3: "The minimum residence requirement for the Ph.D. degree is full-time
 * status for four (4) consecutive semesters (not including the summer session)." */
function residencyRow(ctx: Ctx): RequirementResult {
  const quote =
    'The minimum residence requirement for the Ph.D. degree is full-time status for four (4) consecutive semesters (not including the summer session).';
  const required = ctx.params.number('phd_residency_semesters');
  const floor = ctx.params.number('fulltime_credits_min');
  let status: Status;
  // The semesters of the run are the fact; how a run counts and restarts is a
  // note (DGS 2026-10-03).
  const parts: DetailPart[] = [];
  let satisfied: string[] = [];
  let consecutiveRun: RequirementResult['consecutiveRun'];
  if (required === undefined || floor === undefined) {
    status = 'cannot_evaluate';
    parts.push(missingParamDetail(required === undefined ? 'phd_residency_semesters' : 'fulltime_credits_min'));
  } else {
    const records = fullTimeTermRecords(ctx);
    const run = maxConsecutiveFullTime(records);
    const runTerms = longestFullTimeRun(records).map((t) => termLabel(t));
    if (run >= required) {
      status = 'met';
      parts.push(`${run} consecutive full-time semesters: ${runTerms.join(', ')}`, { note: 'Summer sessions do not count toward the run (§4.3)' });
      satisfied = runTerms;
    } else {
      status = 'in_progress';
      parts.push(`Longest consecutive full-time run so far: ${run} of ${required} semesters${run > 0 ? ` (${runTerms.join(', ')})` : ''}`);
      consecutiveRun = { ongoing: ongoingFullTimeRun(records, ctx.today), need: required };
      // A semester registered for (or ticked) that has not begun is named,
      // not counted (red-team RT-002, residency.ts `notBegun`): §4.3 asks for
      // full-time status held. Only one that would count once it begins — a
      // part-time registration ahead is promised nothing.
      const ahead = records.filter((r) => r.notBegun && r.term.season !== 'summer' && !r.fullTime && (r.tickedAhead || r.credits + (r.registeredAhead ?? 0) >= floor));
      if (ahead.length > 0)
        parts.push(`Not begun yet: ${ahead.map((r) => `${termLabel(r.term)} (${r.tickedAhead ? 'ticked full-time' : `${r.credits + (r.registeredAhead ?? 0)} credits registered`})`).join(', ')}`, { note: 'A semester counts toward the run once it begins' });
    }
    // A semester of nothing but withdrawals is a full withdrawal, not a
    // semester of residence — and a missed fall or spring needs readmission
    // (Academic Code §3.1/§3.5; DGS Handbook §3.3: the program "may require the
    // student to reapply … and reject some or all past credits"). Said, since
    // the run restarts silently otherwise (policy review 2026-10-03).
    const withdrawnOnly = records.filter((r) => r.withdrawnOnly).map((r) => termLabel(r.term));
    if (withdrawnOnly.length > 0) parts.push(`${withdrawnOnly.join(', ')}: every course withdrawn — not counted as residence`, { note: 'If you were registered full-time at census, tick the semester under Full-time terms; if you withdrew from the University and returned, enter your readmission under Your standing (Academic Code §5.5); otherwise ask the DGS' });
    // Academic Code §4.1's three graduate-level credits a semester (policy
    // review 2026-10-03, P1-residency-enrollment-c5): the semester still
    // counts, the row goes to the DGS.
    const belowGraduate = graduateLevelParts(records, floor);
    if (belowGraduate.length > 0) {
      parts.push(...belowGraduate);
      if (status === 'met') status = 'needs_dgs_review';
    }
    if (status === 'in_progress' && run > 0 && records.some((r) => r.term.season !== 'summer' && !r.fullTime && !r.notBegun)) {
      parts.push({ note: 'A fall or spring semester that was not full-time restarts the run; a semester not registered at all needs readmission through the department and the Graduate School (Academic Code §3.1), which may reject earlier credits (DGS Handbook §3.3) — ask the DGS' });
      // The Graduate School's own residency rule is "normally full-time status
      // for four semesters" (Academic Code §6.2.2) — consecutiveness comes from
      // §4.3 and the DGS Handbook's candidacy list (§3.22.3) — so a broken run
      // is where an exception can matter (DGS 2026-10-03, P1-residency-enrollment-7:
      // "the row could note that the Graduate School's rule says 'normally'").
      parts.push({ note: 'The Graduate School’s own rule asks for four full-time semesters “normally” (Academic Code §6.2.2), so an exception is possible — ask the DGS' });
    }
    // A leave (policy review 2026-10-04, P2-ac-5a-3; DECISIONS 2026-08-31:
    // "An approved leave currently breaks the run and the report says so").
    // The row says what a leave does, from the counts, and the review request
    // asks the DGS about a medical one. The run's length is the sheet's, as
    // the run line above reads it (red-team RT-141).
    const runWord = titleCountWord(required, 4).toLowerCase();
    const leaves = ctx.student.leaveSemesters ?? 0;
    if (status === 'in_progress' && leaves > 0) {
      parts.push({
        note: `You were on approved medical leave for ${leaves} ${leaves === 1 ? 'semester' : 'semesters'}: a leave ends the consecutive run, and the ${runWord} consecutive full-time semesters restart after it. The Graduate School says a leave “stops the student’s eligibility clock” (DGS Handbook §3.7.2), so whether the run may continue across it is the DGS’s call — this is in the review request`,
      });
    }
    // An approved leave for another reason (P4-ac-3, 2026-10-11) ends the run
    // too, and was the one leave the row did not mention (red-team RT-025,
    // 2026-12-10). It moves no clock, so no eligibility-clock clause and no
    // review line.
    const otherLeaves = ctx.student.otherLeaveSemesters ?? 0;
    if (status === 'in_progress' && otherLeaves > 0) {
      parts.push({
        note: `You were on an approved leave for ${otherLeaves} ${otherLeaves === 1 ? 'semester' : 'semesters'}: a leave ends the consecutive run, and the ${runWord} consecutive full-time semesters restart after it (§4.3)`,
      });
    }
  }
  return {
    id: 'phd.residency',
    group: BASIC_GROUP,
    title: `${titleCountWord(ctx.params.number('phd_residency_semesters'), 4)} consecutive full-time semesters of residence`,
    status,
    ...joinedDetail(parts),
    ...(satisfied.length > 0 ? { satisfiedBy: satisfied } : {}),
    ...(consecutiveRun ? { consecutiveRun } : {}),
    citation: { section: '§4.3', quote },
  };
}

/** §4.3: "Failure to complete all requirements for the Ph.D. degree within
 * eight (8) years results in forfeiture of degree eligibility." */
export function phdTimeLimitRow(ctx: Ctx, others: { allMet: boolean; onlyBlanksLeft: boolean; mastersApplicationOpen?: boolean }): RequirementResult {
  const quote =
    'Failure to complete all requirements for the Ph.D. degree within eight (8) years results in forfeiture of degree eligibility.';
  // The last requirement is the OFFICIAL SUBMISSION (Academic Code §6.2.6:
  // "including the dissertation, its defense, and the official submission
  // within eight years") — the defense alone no longer closes the row
  // (policy review 2026-10-03). Coursework counts too, as on the MSCSE
  // (policy review round 3, P3-cse-3-1; DGS 2026-10-06: "Apply the same
  // change on PhD for symmetry"): the term in which the 60 total, the 24
  // regular-course or the 9 Notre Dame regular-course credits were first
  // reached — normally long before the submission, so this matters only when
  // a course was finished after the limit.
  const m = ctx.student.milestones;
  const p = ctx.params;
  const total = phdTotalRequired(ctx);
  const regular = p.number('phd_regular_credits_min');
  const nd = p.number('phd_nd_credits_min');
  const completed = lastCompletion([
    ...[m.dissertationSubmitted, m.defensePassed].filter((d): d is string => d !== undefined).map((date) => ({ date })),
    creditsReachedAt(ctx, (a) => a.countedRegular + a.countedOther, total, `the ${total} total credits`),
    creditsReachedAt(ctx, (a) => a.countedRegular, regular, `the ${regular} regular-course credits`),
    creditsReachedAt(ctx, (a) => a.ndRegularCredits ?? 0, nd, `the ${nd} regular-course credits taken at Notre Dame`),
  ]);
  return timeLimitRow(ctx, others, {
    id: 'phd.timeLimit',
    group: DISSERTATION,
    title: `All requirements complete within ${titleCount(ctx.params.number('phd_time_limit_years'), 8)} years`,
    yearsKey: 'phd_time_limit_years',
    section: '§4.3',
    quote,
    completed,
    // DGS Handbook §4.1 (policy review 2026-10-04, P2-dh-4-5-1; DGS: "Apply
    // the suggested handling" — with "whether the MSCSE years count is not the
    // DGS's call. It's the graduate school's call"): University funding needs
    // "academic good standing (i.e., GPA of 3.0 or higher, a dissertation
    // proposal approved within eight semesters, graduate enrollment at Notre
    // Dame fewer than eight years)". Notes only — the app gives no funding
    // verdict: it cannot see registration, probation letters or the Graduate
    // School's own counting.
    funding: {
      whenDue: { note: 'The Graduate School also ties University funding to academic good standing, which includes graduate enrollment at Notre Dame of fewer than eight years (DGS Handbook §4.1)' },
      // After a Notre Dame master's (policy review 2026-10-04, P2-dh-4-5-3;
      // DGS: "Apply the suggested handling"). DGS Handbook §4.1: "Students
      // progressing from a master's degree to a Ph.D. degree within the same
      // program will not have their funding eligibility reset. Students who
      // complete a master's degree at Notre Dame and then enroll in a separate
      // Ph.D. program are eligible for full support in the Ph.D. program."
      // Whether the CSE Ph.D. is "separate" from the CSE MSCSE is the Graduate
      // School's call (DGS 2026-10-04, on P2-dh-4-5-1), so the note says so.
      ...(ctx.student.background?.graduate === 'nd-mscse-transfer'
        ? {
            always: {
              note: `For funding, a move from the master’s to the Ph.D. within the same program does not reset funding eligibility (DGS Handbook §4.1), so your funding years count from ${termLabel(ctx.entry)}, when you started the MSCSE — as the degree’s clocks do`,
            },
          }
        : ctx.student.ndMasters !== undefined
          ? {
              always: {
                note: `For funding, the Graduate School counts your total graduate enrollment at Notre Dame — “fewer than eight years” (DGS Handbook §4.1) — so the years of your Notre Dame MSCSE may count toward the eight. A student who finishes a master’s at Notre Dame and then enrolls in a separate Ph.D. program is eligible for full support (DGS Handbook §4.1); whether the CSE Ph.D. is separate from the CSE MSCSE, and so whether those years count, is the Graduate School’s call. The degree’s own ${countWord(ctx.params.number('phd_time_limit_years'), 8)} years count from your Ph.D. entry`,
              },
            }
          : {}),
    },
  });
}

/** The medical-leave semesters the record places, as fall/spring semester
 * numbers counted from `start` (1 = `start`): each once, none before `start`
 * (so after a transfer from the MSCSE, only leaves from the transfer on). A
 * leave whose semester is not given is not counted — the earlier deadline is
 * the safe mistake, as for the eighth semester (DGS 2026-10-05). */
function placedLeaveSeqsFrom(ctx: Ctx, start: Term): number[] {
  const s = ctx.student;
  const count = Math.max(0, Math.floor(s.leaveSemesters ?? 0));
  const seqs = new Set<number>();
  for (const t of (s.leaveTerms ?? []).slice(0, count)) {
    if (t === null || t === undefined || t.season === 'summer') continue;
    const seq = semesterNumber(start, t);
    if (seq >= 1) seqs.add(seq);
  }
  return [...seqs].sort((a, b) => a - b);
}

/** The `n`-th semester of enrollment counted from `start`, past each placed
 * medical leave at or before it, and how many leaves moved it.
 *
 * Red-team RT-032 (DGS 2026-12-11, Q12 (a)): "a leave semester is not a
 * semester of enrollment" (DGS 2026-10-05) holds for §4.4's "within four (4)
 * semesters of starting" and §4.2's first year as it does for the eighth
 * semester — the handbook is silent, and the leave input used to move only
 * the eight-year limit and the eighth semester, so a student back from a
 * first-year leave read Overdue on the qualifier with "talk to the DGS". */
export function enrolledSemesterFrom(ctx: Ctx, start: Term, n: number): { term: Term; leaves: number } {
  let at = n;
  for (const seq of placedLeaveSeqsFrom(ctx, start)) if (seq <= at) at += 1;
  return { term: nthSemester(start, at), leaves: at - n };
}

/** §4.4.3's months from the Ph.D.'s start, moved one fall/spring semester —
 * keeping its place in the term — for each placed medical leave that begins
 * before the (moved) mark, and how many leaves moved it (red-team RT-032; DGS
 * 2026-12-11, Q12 (a)). "Mid-Spring 2027" past a Fall 2026 leave is
 * "mid-Fall 2027": the student has had as much of the program by then. The
 * research row and the Milestones box both read it. */
export function researchQualifierDate(ctx: Ctx, months: number): { date: string; leaves: number } {
  const mark = addMonthsIso(startOfTerm(ctx.qualifierEntry).date, months);
  let leaves = 0;
  for (const seq of placedLeaveSeqsFrom(ctx, ctx.qualifierEntry)) {
    if (compareIso(startOfTerm(nthSemester(ctx.qualifierEntry, seq)).date, shiftFallSpringSemesters(mark, leaves)) >= 0) break;
    leaves += 1;
  }
  return { date: shiftFallSpringSemesters(mark, leaves), leaves };
}

/** "1 semester on approved medical leave" — what moved a clock (RT-032). */
export function leaveSemestersPhrase(leaves: number): string {
  return `${leaves} ${leaves === 1 ? 'semester' : 'semesters'} on approved medical leave`;
}

/** §4.4: "Students must complete all three components of the qualiﬁer
 * requirement within four (4) semesters of starting; the DGS may extend the
 * deadline on a case-by-case basis." */
/** The §4.4 deadline — "within four (4) semesters of starting", plus the
 * DGS's ONE-semester extension (2026-09-13) — computed once for the umbrella
 * and its components. Undefined while the rules sheet lacks the parameter. */
export interface QualifierDeadline {
  term: Term;
  extendedTerm?: Term;
  effectiveDate: string;
  passed: boolean;
  /** The chip: overdue once passed, else open (due soon / upcoming). */
  deadline: DeadlineInfo;
  /** Placed medical-leave semesters that moved it (red-team RT-032). */
  leaves: number;
}
export function qualifierDeadline(ctx: Ctx): QualifierDeadline | undefined {
  const semesters = ctx.params.number('qualifier_deadline_semesters');
  if (semesters === undefined) return undefined;
  // "Within four (4) semesters of starting" — the Ph.D.'s start, which for a
  // transfer from the MSCSE is the term of the transfer (DGS 2026-10-03).
  // Counted in semesters of enrollment: a placed medical leave inside them
  // moves them past it (red-team RT-032; DGS 2026-12-11, Q12 (a)).
  const base = enrolledSemesterFrom(ctx, ctx.qualifierEntry, semesters);
  const term = base.term;
  const date = endOfTerm(term).date;
  // §4.4's extension is a number of additional semesters (DGS 2026-09-13: one
  // at a time; 2026-10-03: "any number") — the terms after the four, not an
  // open-ended waiver. Once the last of them is over the row goes overdue
  // like any other.
  const extra = qualifierExtensionSemesters(ctx);
  const extended = extra > 0 ? enrolledSemesterFrom(ctx, ctx.qualifierEntry, semesters + extra) : undefined;
  const extendedTerm = extended?.term;
  const leaves = extended?.leaves ?? base.leaves;
  const effectiveDate = extendedTerm ? endOfTerm(extendedTerm).date : date;
  const passed = ctx.today > effectiveDate;
  const extensionWord = extra === 1 ? 'one-semester' : `${extra}-semester`;
  const leave = leaves > 0 ? leaveSemestersPhrase(leaves) : '';
  const deadline: DeadlineInfo = passed
    ? {
        date: effectiveDate,
        approx: true,
        state: 'overdue',
        label: extendedTerm
          ? `Overdue — the DGS’s ${extensionWord} extension${leave ? ` and ${leave}` : ''} ran out at the end of ${termLabel(extendedTerm)} (approximate)`
          : `Overdue — was due by the end of ${termLabel(term)}${leave ? `, extended by ${leave}` : ''} (approximate)`,
      }
    : extendedTerm
      ? openDeadline(effectiveDate, ctx.today, `Due by the end of ${termLabel(extendedTerm)} — the DGS’s ${extensionWord} extension${leave ? ` and ${leave}` : ''} (approximate)`)
      : openDeadline(date, ctx.today, `Due by the end of ${termLabel(term)}${leave ? ` — extended by ${leave}` : ''} (approximate)`);
  return { term, extendedTerm, effectiveDate, passed, deadline, leaves };
}

/** A component of the qualifier under the umbrella's deadline (DGS
 * 2026-09-29): an open core-knowledge or specialization row carries the same
 * chip as the umbrella and, once the deadline has passed, reads Overdue —
 * decision Q17b as for the umbrella: in progress is not done. A conditionally
 * met or unevaluable row is left alone, and so is the research component,
 * whose own §4.4.3 deadline comes first.
 *
 * A MET row is read against the deadline too (policy review round 3,
 * P3-cse-4a-2; DGS 2026-10-06: "Apply the handling with option A"), as a late
 * research pass (2026-09-13) and a late seminar (2026-10-04) are. §4.4:
 * "Students must complete all three components of the qualifier requirement
 * within four (4) semesters of starting; the DGS may extend the deadline on a
 * case-by-case basis." The semester the component was FIRST complete
 * (`completedIn` — the earliest courses that satisfy it, so a later retake or
 * an extra course never makes an on-time student late; a course from before
 * the Ph.D. began is on time) is compared with the four semesters: inside
 * them, unchanged; inside the DGS's extension, Met and says so; after both,
 * Conditionally met until the DGS confirms an extension. This supersedes
 * DECISIONS 2026-09-29's "a met … component is left alone" for met rows. */
function withQualifierDeadline(ctx: Ctx, c: RequirementResult, due: QualifierDeadline | undefined): RequirementResult {
  if (c.id === 'phd.qualifier.research') return c;
  // With qualifier_deadline_semesters missing from the sheet, a component first
  // complete after the Ph.D. began cannot be shown to be on time, so it cannot
  // read Met (item 1, review 2026-10-10: it did, the lateness check skipped).
  // One complete before the start is on time whatever the number is.
  if (due === undefined) {
    return c.completedIn !== undefined && compareTerm(c.completedIn, ctx.qualifierEntry) > 0
      ? heldForMissingParams(c, ctx, ['qualifier_deadline_semesters'])
      : c;
  }
  if (c.status === 'met' && c.completedIn !== undefined && c.forfeitReview !== true) {
    const t = c.completedIn;
    if (compareTerm(t, due.term) <= 0) return c;
    const extra = qualifierExtensionSemesters(ctx);
    const extensionWord = extra === 1 ? 'one-semester' : `${extra}-semester`;
    if (due.extendedTerm && compareTerm(t, due.extendedTerm) <= 0) {
      return withNote(
        { ...c, deadline: { date: due.effectiveDate, approx: true, state: 'done', label: `Done ${termLabel(t)} — within the DGS’s ${extensionWord} extension` } },
        `Completed in ${termLabel(t)}, within the DGS’s ${extensionWord} extension (§4.4)`,
      );
    }
    // `due` exists only when the sheet gives the number (qualifierDeadline).
    const semesters = ctx.params.number('qualifier_deadline_semesters')!;
    const n = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight'][semesters] ?? String(semesters);
    return withNote(
      {
        ...c,
        status: 'needs_dgs_review',
        completedLate: true,
        deadline: { date: due.effectiveDate, approx: true, state: 'done', label: `Done ${termLabel(t)} — after ${due.extendedTerm ? `the DGS’s extension, the end of ${termLabel(due.extendedTerm)}` : `the end of ${termLabel(due.term)}`}` },
      },
      due.extendedTerm
        ? `Completed in ${termLabel(t)}, after the DGS’s ${extensionWord} extension ran out at the end of ${termLabel(due.extendedTerm)} (§4.4) — confirm with the DGS`
        : `Completed in ${termLabel(t)}, after the ${n} semesters (§4.4) — confirm the DGS extended the deadline`,
    );
  }
  if (c.status !== 'unmet' && c.status !== 'in_progress') return c;
  // In progress, with the courses that would complete it ending after the
  // four semesters (or the DGS's extension): said while there is time to ask
  // (red-team RT-256, 2026-12-10) — after the deadline the row reads Overdue.
  // The status is unchanged; whether it should change before the deadline is
  // the DGS's to say.
  const limit = due.extendedTerm ?? due.term;
  if (!due.passed && c.status === 'in_progress' && c.completesIn !== undefined && compareTerm(c.completesIn, limit) > 0) {
    const names = c.completingCourses ?? [];
    const lead =
      names.length === 1
        ? `${names[0]} ends in ${termLabel(c.completesIn)}`
        : names.length > 1
          ? `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}: the last ends in ${termLabel(c.completesIn)}`
          : `The courses in progress end in ${termLabel(c.completesIn)}`;
    const fact = `${lead}, after the qualifier deadline (the end of ${termLabel(limit)})`;
    const parts: DetailPart[] = [...(c.detailParts ?? [c.detail.replace(/\.$/, '')])];
    const firstNote = parts.findIndex((p) => typeof p !== 'string');
    parts.splice(firstNote < 0 ? parts.length : firstNote, 0, fact);
    parts.push({ note: 'Ask the DGS about extending the deadline now (§4.4)' });
    return { ...c, ...joinedDetail(parts), deadline: due.deadline, endsAfterDeadline: c.completesIn };
  }
  return { ...c, ...(due.passed ? { status: 'unmet' as const } : {}), deadline: due.deadline };
}

/** A row with one more note (behind "Relevant Policies"), on both its full
 * and its short detail. */
function withNote(c: RequirementResult, note: string): RequirementResult {
  const part: DetailPart = { note };
  return { ...c, ...joinedDetail([...(c.detailParts ?? [c.detail.replace(/\.$/, '')]), part]), ...(c.shortDetailParts ? { shortDetailParts: [...c.shortDetailParts, part] } : {}) };
}

function qualifierUmbrellaRow(ctx: Ctx, children: RequirementResult[], ndCredits: RequirementResult | undefined, due: QualifierDeadline | undefined): RequirementResult {
  const quote =
    'Students must complete all three components of the qualifier requirement within four (4) semesters of starting; the DGS may extend the deadline on a case-by-case basis.';
  let status = combineAll([...children.map((c) => c.status), ...(ndCredits ? [ndCredits.status] : [])]);
  // The standing first (DGS 2026-09-27): how many parts are done and which
  // are still open — the first sentence used to describe the page layout.
  const coreArea = (c: RequirementResult): string => c.title.replace(/^Core knowledge:\s*/, '');
  const andList = (xs: string[]): string => (xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);
  // One name per row, for the late note: each area has its own term.
  const rowName = (c: RequirementResult): string =>
    c.id === 'phd.qualifier.categories' ? 'specialization (§4.4.2)' : c.id === 'phd.qualifier.research' ? 'the research component (§4.4.3)' : `${coreArea(c)} core knowledge (§4.4.1)`;
  // Parts done before a readmission after five years or more wait for the
  // DGS (Academic Code §5.5; P3-ac-5a-3, DGS 2026-10-05) — done, not reset.
  const forfeited = children.filter((c) => c.forfeitReview === true);
  // Parts completed after their deadline wait for the DGS (P3-cse-4a-2, DGS
  // 2026-10-06, option A; the research component's own 18 months, 2026-09-13)
  // — done, not open.
  const late = children.filter((c) => c.completedLate === true);
  const isOpen = (c: RequirementResult): boolean => c.status !== 'met' && c.forfeitReview !== true && c.completedLate !== true;
  const open = children.filter(isOpen);
  // The count is §4.4's three components (DGS 2026-10-27: "Qualifying Exam
  // has 3 parts: Core knowledge, specialization, and research component"):
  // the core areas make one part, done when every area is, and an open one
  // names its open areas when only some are.
  const isCore = (c: RequirementResult): boolean => c.id.startsWith('phd.qualifier.core.');
  const core = children.filter(isCore);
  const qualifierParts = [...(core.length > 0 ? [core] : []), ...children.filter((c) => !isCore(c)).map((c) => [c])];
  const openParts = qualifierParts.filter((p) => p.some(isOpen));
  const doneParts = qualifierParts.filter((p) => !p.some(isOpen));
  const forfeitedParts = doneParts.filter((p) => p.some((c) => c.forfeitReview === true));
  const lateParts = doneParts.filter((p) => p.some((c) => c.completedLate === true));
  const partName = (p: RequirementResult[]): string => {
    if (!isCore(p[0]!)) return rowName(p[0]!);
    const areas = p.filter(isOpen).map(coreArea);
    return areas.length < p.length ? `core knowledge (${andList(areas)}; §4.4.1)` : 'core knowledge (§4.4.1)';
  };
  // §4.4.3's eighteen months end before §4.4's four semesters, so for a few
  // months the research component is Overdue on its own card while the
  // qualifier is still open (red-team RT-009, 2026-12-10; Q27, default (a)).
  // The "still open" list — the sentence Next steps prints — then names that
  // part as overdue, from the part's own deadline. The umbrella's status,
  // deadline and counts stay as they were: the parts are unscored (DGS
  // 2026-09-27 (f)). Once §4.4's own deadline has passed the whole card reads
  // Overdue, and the clause would only repeat it.
  // A part whose courses in progress end after §4.4's deadline says so too
  // (red-team RT-256): the area, when only some of a core part's open areas do.
  const openPartName = (p: RequirementResult[]): string => {
    const overdue = due !== undefined && !due.passed ? p.find((c) => isOpen(c) && c.deadline?.state === 'overdue') : undefined;
    if (overdue?.deadline) return `${partName(p)} — overdue, it was due ${dueByPhrase(overdue.deadline.date)}`;
    const late = p.filter((c) => isOpen(c) && c.endsAfterDeadline !== undefined);
    if (late.length === 0) return partName(p);
    const sameTerm = late.every((c) => compareTerm(c.endsAfterDeadline!, late[0]!.endsAfterDeadline!) === 0);
    if (late.length === p.filter(isOpen).length && sameTerm) return `${partName(p)} — ends ${termLabel(late[0]!.endsAfterDeadline!)}, after the deadline`;
    return `${partName(p)} — ${andList(late.map((c) => `${coreArea(c)} ends ${termLabel(c.endsAfterDeadline!)}`))}, after the deadline`;
  };
  // §4.4's "qualifier course requirement" is the course components — core
  // knowledge and specialization, with §4.2's nine Notre Dame credits (policy
  // review round 3, P3-cse-4a-3; DGS 2026-10-07: option (a)); the research
  // component has its own form, which the advisor files (§4.4.3). Each part
  // met: one completed late waits for the DGS's extension first (2026-10-06).
  const courseParts = children.filter((c) => c.id !== 'phd.qualifier.research');
  const courseComponentsDone = courseParts.length > 0 && courseParts.every((c) => c.status === 'met') && (!ndCredits || ndCredits.status === 'met');
  // The standing is the fact; everything else is a note (DGS 2026-10-03).
  const parts: DetailPart[] = [
    `${doneParts.length} of ${qualifierParts.length} parts done${forfeitedParts.length > 0 ? ` — ${forfeitedParts.length === doneParts.length ? 'all' : forfeitedParts.length} ${forfeitFact(ctx)}, waiting for the DGS` : ''}${lateParts.length > 0 ? ` — ${lateParts.length === doneParts.length ? 'all' : lateParts.length} after the deadline, waiting for the DGS` : ''}${openParts.length > 0 ? ` — still open: ${openParts.map(openPartName).join(', ')}` : ''}`,
    // The page describing its own cards: the emails have none (trim review
    // P-40; red-team RT-315, 2026-12-10).
    { note: 'One card per part below', pageOnly: true },
  ];
  if (ndCredits && ndCredits.status !== 'met') {
    // §4.2: "all Ph.D. students must take at least nine (9) credits of regular
    // courses at Notre Dame in order to satisfy the qualifying examination". Said once (trim
    // review 2026-09-18, P-24); the tail is the credits row's own first sentence.
    // The number is the credits row's own (red-team RT-141).
    parts.push({ note: `§4.2 also requires at least ${countWord(ctx.params.number('phd_nd_credits_min'), 9)} credits of regular courses taken at Notre Dame before the examination — ${ndCredits.detail.split('.')[0]}` });
  }
  let deadline: RequirementResult['deadline'];
  if (due === undefined) {
    status = 'cannot_evaluate';
    parts.push(missingParamDetail('qualifier_deadline_semesters'));
  } else {
    const { term, extendedTerm, effectiveDate, passed } = due;
    if (status === 'met') {
      deadline = { date: effectiveDate, approx: true, state: 'done', label: 'Complete' };
      if (!ctx.student.milestones.qualifierFormFiled) {
        parts.push({ note: `Remember to ${ASK_TO_RECORD_QUALIFIER} the qualifier’s completion (§4.4)` });
      }
    } else if (passed) {
      // Decision Q17b: a deadline past with the work incomplete is unmet, even
      // when a component is still in progress (matching deadlineStatus()).
      // A deadline cannot make a MISSING PARAMETER into a missed requirement,
      // though (red-team 2026-09-13): "cannot evaluate" survives the override,
      // so a blank rules-sheet cell never reads as "overdue — forfeiture".
      // A research component whose date is missing beside a dated
      // dissertation (P4-phd-3, DGS 2026-10-11) is not late either: the card
      // asks for the date, with no Overdue chip.
      const researchDateMissing = children.some((c) => c.id === 'phd.qualifier.research' && c.status === 'cannot_evaluate' && c.detailParts?.[0] === RESEARCH_DATE_MISSING);
      if (status === 'cannot_evaluate' && researchDateMissing) {
        parts.push({ note: 'Enter the research component’s date under Milestones — the dissertation comes after the qualifier, so it was passed (§4.6)' });
      } else if (status === 'cannot_evaluate') {
        parts.push(`The deadline (${extendedTerm ? `the DGS’s extension, the end of ${termLabel(extendedTerm)}` : `the end of ${termLabel(term)}`}) has passed, but a component above cannot be evaluated until the rules sheet is complete — so this row cannot be judged either`);
      } else {
        status = 'unmet';
        // The deadline chip carries the when (2026-09-03).
        parts.push({ note: 'Overdue — talk to the DGS' });
        // Overdue only because the transfer's semester is blank, perhaps (red-team RT-134).
        parts.push(...transferTermNotEnteredNote(ctx, `The ${countWord(ctx.params.number('qualifier_deadline_semesters'), 4)} semesters are`, ' (§4.4 “of starting”; DGS 2026-10-03)'));
      }
      deadline = status === 'cannot_evaluate' && researchDateMissing ? undefined : due.deadline;
    } else {
      deadline = due.deadline;
      if (extendedTerm) {
        const extra = qualifierExtensionSemesters(ctx);
        parts.push({ note: `Deadline extended by ${extra === 1 ? 'one semester' : `${extra} semesters`} by the DGS — now the end of ${termLabel(extendedTerm)}; a further extension is the DGS’s to grant` });
      }
      if (compareTerm(ctx.qualifierEntry, ctx.entry) !== 0) parts.push({ note: `The ${countWord(ctx.params.number('qualifier_deadline_semesters'), 4)} semesters are counted from your transfer into the Ph.D. in ${termLabel(ctx.qualifierEntry)} (§4.4 “of starting”; DGS 2026-10-03)` });
      else parts.push(...transferTermNotEnteredNote(ctx, `The ${countWord(ctx.params.number('qualifier_deadline_semesters'), 4)} semesters are`, ' (§4.4 “of starting”; DGS 2026-10-03)'));
    }
  }
  // Every part done, some after their deadline: the DGS confirms the
  // extension — never Overdue, and never "Complete" with the completion-form
  // reminder until then (P3-cse-4a-2, DGS 2026-10-06, option A).
  let completedLate = false;
  if (open.length === 0 && late.length > 0 && forfeited.length === 0 && (!ndCredits || ndCredits.status === 'met') && status !== 'cannot_evaluate' && due !== undefined) {
    status = 'needs_dgs_review';
    completedLate = true;
    deadline = { date: due.effectiveDate, approx: true, state: 'done', label: 'Completed after the deadline — waiting for the DGS' };
    for (let i = parts.length - 1; i >= 0; i--) {
      const p = parts[i];
      if (typeof p === 'object' && 'note' in p && /^Overdue — talk to the DGS$/.test(p.note)) parts.splice(i, 1);
    }
    const which = late.map((c) => `${rowName(c)}${c.completedIn ? ` in ${termLabel(c.completedIn)}` : ''}`);
    // The completion form follows the course components (P3-cse-4a-3 (a)): it
    // waits for the extension only when a course component is among the late
    // parts; with only the research late, the note below already says "file
    // it now" (policy review round 4, P4-phd-7; DGS 2026-10-12).
    const formWaits = !courseComponentsDone && !ctx.student.milestones.qualifierFormFiled;
    parts.push({ note: `Completed after the deadline: ${andList(which)} — the DGS confirms the extension${formWaits ? `; then ${ASK_TO_RECORD_QUALIFIER} the qualifier’s completion (§4.4)` : ''}` });
  }
  // Every part done, some before the gap: the DGS rules — never Overdue.
  if (open.length === 0 && forfeited.length > 0 && status !== 'cannot_evaluate') {
    status = 'needs_dgs_review';
    // Labelled by its cause (policy review round 4, P4-phd-8; DGS 2026-10-12):
    // a readmission after five years or more, or the student's own Notre Dame
    // MSCSE ending five years or more before the Ph.D. — no readmission there.
    deadline = {
      date: due?.effectiveDate ?? ctx.today,
      approx: true,
      state: 'done',
      label: ctx.forfeitBefore !== undefined ? 'Done before your readmission — waiting for the DGS' : 'Done in your Notre Dame MSCSE, five years or more before the Ph.D. — waiting for the DGS',
    };
    for (let i = parts.length - 1; i >= 0; i--) {
      const p = parts[i];
      if (typeof p === 'object' && 'note' in p && /^Overdue — talk to the DGS$/.test(p.note)) parts.splice(i, 1);
    }
    parts.push({ note: forfeitNote(ctx) });
  }
  // The course components done, the research still open: the request to
  // record them is due now, not when the advisor's research decision arrives
  // (P3-cse-4a-3 (a)) — the Grad Admin card's "Request recording of qualifier
  // requirement completion" (DGS 2026-12-19; until then "file the qualifier
  // completion form with the Grad Admin").
  if (courseComponentsDone && status !== 'met' && !ctx.student.milestones.qualifierFormFiled) {
    parts.push({ note: `The qualifier’s course components are complete — ${ASK_TO_RECORD_QUALIFIER} them now (§4.4); the research component has its own form, which your advisor files (§4.4.3)` });
  }
  // The research component waiting for the DGS with nothing satisfied
  // (red-team RT-011) is what makes the card needs_dgs_review when no other
  // part, and not §4.2's credits, is: the card then carries the part's label
  // rather than "Conditionally met" — only while §4.4's own deadline is open,
  // since a label would hide "Overdue" after it (statusWord prefers it).
  const research = children.find((c) => c.id === 'phd.qualifier.research');
  const labelFromResearch =
    status === 'needs_dgs_review' && due !== undefined && !due.passed && research?.statusLabel !== undefined &&
    children.every((c) => c === research || c.status !== 'needs_dgs_review') && ndCredits?.status !== 'needs_dgs_review'
      ? research.statusLabel
      : undefined;
  return {
    id: 'phd.qualifier',
    group: QUALIFIER,
    title: 'Qualifying examination — all components', // "all components", not "all three": five rows sit under it (DGS 2026-09-06) — three cards since core knowledge's three areas share one (DGS 2026-10-27)
    status,
    ...(labelFromResearch ? { statusLabel: labelFromResearch } : {}),
    ...(completedLate ? { completedLate: true as const } : {}),
    ...(courseComponentsDone ? { qualifierCourseComponentsDone: true as const } : {}),
    ...joinedDetail(parts),
    deadline,
    citation: { section: '§4.4', quote },
  };
}

/** §4.4.1: "All PhD students are required to pass (or have previously passed)
 * an Operating Systems course, an Algorithms course, and a Computer
 * Architecture course, either at Notre Dame or at their previous institution." */
function coreRows(ctx: Ctx): RequirementResult[] {
  const quote =
    'All PhD students are required to pass (or have previously passed) an Operating Systems course, an Algorithms course, and a Computer Architecture course, either at Notre Dame or at their previous institution.';
  return ctx.rules.coreAreas.map((area) => {
    // A course satisfies a core area when its rules row tags it (core_area) and
    // it passed — any passing grade (decision Q9). An EXTERNAL course passes
    // this row outright when the DGS's ExternalCourses tab confirms the area
    // (2026-09-01). The old student-claimed area and "previously passed
    // elsewhere" attestation paths were RETIRED 2026-09-03 (they predated the
    // ExternalCourses tab and duplicated it; Q12 superseded) — a course from a
    // previous institution counts only via the DGS's ruling in that tab. The
    // §5.2 window/floor/degree-level rules do not apply here ("or have
    // previously passed" is about knowledge, not credit — an undergraduate
    // course counts).
    let done: string | undefined;
    let confirmed: string | undefined;
    let ip: string | undefined;
    let pending: string | undefined;
    // Passed only before a readmission after five years or more (Academic
    // Code §5.5; P3-ac-5a-3, DGS 2026-10-05): the DGS rules on it.
    let forfeited: string | undefined;
    // The semester the area was FIRST satisfied — the earliest passing course,
    // not the one the row names (a later retake or extra course) — read
    // against §4.4's four semesters (P3-cse-4a-2, DGS 2026-10-06, option A).
    let firstDone: Term | undefined;
    const doneIn = (t: Term): void => {
      if (firstDone === undefined || compareTerm(t, firstDone) < 0) firstDone = t;
    };
    // The course the row names, by its name (`courseName`: its title when it
    // has no course number, DGS 2026-12-07), and the id the course's own
    // "Counts toward" line keys on.
    const keyOf = new Map<string, string>();
    const nameOf = new Map<string, string>(); // the name alone, for a sentence (RT-177)
    const named = (c: ClassifiedCourse, where = ''): string => {
      const s = `${courseName(c.entry)}${where}`;
      keyOf.set(s, c.entry.courseId);
      nameOf.set(s, courseName(c.entry));
      return s;
    };
    // Met by a row of the Notre Dame record's transfer-credit block, whose
    // only term is the one the credit was POSTED (DECISIONS 2026-10-05,
    // P3-import-1 (a)): the course was passed before, so the area is never
    // dated by that posting (red-team RT-008), nor late by a later course of
    // the same area.
    let byBlockRow = false;
    // The course in progress that would complete the area FIRST — the
    // earliest term, not the first row met (red-team RT-256): read against
    // §4.4's deadline.
    let ipTerm: Term | undefined;
    const inProgressHere = (c: ClassifiedCourse): void => {
      if (ipTerm === undefined || compareTerm(c.entry.term, ipTerm) < 0) {
        ip = named(c);
        ipTerm = c.entry.term;
      }
    };
    for (const c of ctx.classified) {
      if (c.superseded) {
        // An earlier passing attempt of this area's Notre Dame course, since
        // retaken: the area was FIRST complete then, and "a later retake …
        // never makes an on-time student late" (DECISIONS 2026-10-06,
        // option A; red-team RT-001). Only its date: the attempt the row
        // names and counts stays the last passing one (DECISIONS 2026-08-31),
        // and a date alone sets no status — a live retake still decides the
        // area (DECISIONS 2026-10-31, q. 10).
        if (!c.interrupted && isPassed(c.entry.grade) && (c.entry.origin === 'nd' || isNotreDameInstitution(c.entry.institution)) && c.rule?.coreArea === area.code) doneIn(c.entry.term);
        continue;
      }
      // …from another university too, by its ExternalCourses core area (review
      // of the fixes, 2026-10-29: the row read Met).
      const elsewhere = c.entry.origin !== 'nd' && !isNotreDameInstitution(c.entry.institution);
      if (c.interrupted && (isPassed(c.entry.grade) || (elsewhere && c.ndPosting !== undefined)) && (elsewhere ? c.external?.satisfiesCoreArea : c.rule?.coreArea) === area.code) {
        forfeited ??= elsewhere ? named(c, ` (${c.entry.institution ?? c.external?.university})`) : named(c);
        continue;
      }
      if (c.entry.origin === 'nd') {
        if (c.rule?.coreArea === area.code) {
          if (isPassed(c.entry.grade)) {
            done = named(c);
            doneIn(c.entry.term);
          } else if (isInProgress(c.entry.grade) && !c.incompleteLapsed) inProgressHere(c); // a lapsed Incomplete is an F until the Graduate School says otherwise (2026-10-03)
          continue;
        }
        // An ND course the rules sheet does not know yet, whose title matches
        // this area's keyword, may be confirmed once the DGS reviews it
        // (2026-09-04) — the row says "pending review", not "not yet".
        if (c.unknown === true && isPassed(c.entry.grade) && coreTitleMatchesArea(c.entry.title, area.code)) {
          pending ??= named(c);
        }
      } else if (c.external?.satisfiesCoreArea === area.code && (isPassed(c.entry.grade) || c.ndPosting !== undefined)) {
        // (Credit the Notre Dame record shows as accepted was passed, whatever
        // grade cell the transcript printed for it — P3-import-1, 2026-10-05.)
        // The record's own spelling of the school, not the sheet's capitals (#50).
        confirmed ??= named(c, ` (${c.entry.institution ?? c.external.university})`);
        if (c.entry.fromNdTranscript === true && c.entry.origin === 'transfer') byBlockRow = true;
        else doneIn(c.entry.term);
      } else if (isNotreDameInstitution(c.entry.institution) && c.rule?.coreArea === area.code) {
        // Prior Notre Dame coursework (2026-09-05): the Courses tab's core
        // area applies to a Notre Dame course whenever it was taken — an
        // earlier degree's course needs no ExternalCourses ruling.
        if (isPassed(c.entry.grade)) {
          done ??= named(c, ' (Notre Dame, before entering the program)');
          doneIn(c.entry.term);
        } else if (isInProgress(c.entry.grade)) inProgressHere(c);
      } else if ((c.external === undefined || c.external.satisfiesCoreArea === undefined) && !(isNotreDameInstitution(c.entry.institution) && c.rule !== undefined) && (isPassed(c.entry.grade) || c.ndPosting !== undefined) && coreTitleMatchesArea(c.entry.title, area.code)) {
        // (Not a LISTED Notre Dame course: its Courses row decides §4.4.1 —
        // a blank core_area is "no core area", as for a course taken in the
        // program; red-team RT-257, 2026-12-10.)
        // Unreviewed course from a previous institution (any level — §4.4.1
        // has no §5.2 restrictions) whose title suggests this area: the DGS's
        // ruling is what decides, so the row shows "pending review"
        // (2026-09-04). A course the DGS has already ruled on for its core
        // area — `none` included — is decided, never pending; a row whose
        // core cell is blank is not (DGS 2026-09-06; credit-transfer review
        // 2026-10-28, #49: it read "No … course yet" while the review request
        // asked).
        pending ??= named(c, c.entry.institution ? ` (${c.entry.institution})` : '');
      }
    }
    const status: Status = done || confirmed ? 'met' : ip ? 'in_progress' : forfeited || pending ? 'needs_dgs_review' : 'unmet';
    // The course id alone (the detail may add "(Purdue University)" etc.).
    const bareId = (s: string) => keyOf.get(s) ?? s.replace(/ \(.*\)$/, '');
    // Which course satisfies it is the fact; why it may is a note (DGS 2026-10-03).
    const detailParts: DetailPart[] = done
      ? [`Satisfied by ${done}`]
      : confirmed
        ? [`Satisfied by ${confirmed} — confirmed in the DGS’s course rules`, { note: '§4.4.1 allows a course from a previous institution' }]
        : ip
          ? [`${ip} is in progress`]
          : forfeited
            ? [`Satisfied by ${forfeited} — taken ${forfeitFact(ctx)}`, { note: forfeitNote(ctx) }]
            : pending
              ? [`Pending review: ${pending}`, { note: `Its title suggests ${area.name}, and the DGS can confirm it (§4.4.1) via the review request` }]
              : [`No ${area.name} course yet`];
    return {
      id: `phd.qualifier.core.${area.code}`,
      group: QUALIFIER,
      title: `Core knowledge: ${area.name}`,
      shortTitle: `Core: ${shortName(area.name)}`,
      status,
      ...joinedDetail(detailParts),
      citation: { section: '§4.4.1', quote },
      ...(status === 'met' ? { satisfiedBy: [bareId((done ?? confirmed)!)] } : {}),
      ...(status === 'met' && firstDone && !byBlockRow ? { completedIn: firstDone } : {}),
      // In progress, or waiting on the DGS: it will satisfy this area, and the
      // course's own line says so (2026-09-08).
      ...(status !== 'met' && (ip ?? forfeited ?? pending) ? { pendingBy: [bareId((ip ?? forfeited ?? pending)!)], pendingNames: [nameOf.get((ip ?? forfeited ?? pending)!) ?? bareId((ip ?? forfeited ?? pending)!)] } : {}),
      ...(status === 'needs_dgs_review' && forfeited ? { forfeitReview: true as const } : {}),
      ...(status === 'in_progress' && ip ? { completingCourses: [ip] } : {}),
      ...(status === 'in_progress' && ipTerm ? { completesIn: ipTerm } : {}),
    };
  });
}

/** The specialization card's title and short title from its three numbers
 * (round 5, item 30 (b)): "Three specialization courses from three distinct
 * groups, each B or higher" with today's sheet. */
export function categoriesTitle(coursesReq: number | undefined, groupsReq: number | undefined, floor: string | undefined): { title: string; shortTitle: string } {
  const courses = coursesReq ?? 3;
  const groups = groupsReq ?? 3;
  return {
    // One course or one group reads as such (round 5 verification).
    title: `${titleCountWord(courses, 3)} specialization ${courses === 1 ? 'course' : 'courses'} from ${titleCountWord(groups, 3).toLowerCase()} ${groups === 1 ? 'group' : 'distinct groups'}, ${courses === 1 ? 'with' : 'each'} ${floor ?? 'B'} or higher`,
    shortTitle: `Specialization (${titleCount(groups, 3)} ${groups === 1 ? 'group' : 'groups'})`,
  };
}

/** §4.4.2: "Students are required to take three category specialization courses
 * from three distinct groups and pass them with a grade of B or higher."
 * ("Core Knowledge courses and Category Specialization courses may overlap.") */
/** Notre Dame retakes in progress of a specialization course whose counted
 * attempt passed below §4.4.2's floor — retake entry → the attempt it would
 * replace (red-team RT-029; DGS 2026-12-11, Q4 option 1). §4.4.2: "they may
 * choose to retake that same course to replace the grade or take another
 * course"; §4.5: "All coursework for the Ph.D. must be completed (or in
 * progress the same semester) before the candidacy exam can be taken". A
 * B-, C+ or C earns Ph.D. credit, so the allocator keeps that attempt counted
 * and sets the live retake aside (DECISIONS 2026-08-31) — credit stays so;
 * the specialization, the OCE's coursework gate and the retake's own line
 * count the retake in progress, as a retake in progress counts toward the
 * nine (DGS 2026-11-01, option (b)). Only a retake in a LATER term (not a
 * same-term duplicate), not a lapsed Incomplete, not held by a readmission. */
export function specializationRetakesInProgress(ctx: Ctx): Map<CourseEntry, CourseEntry> {
  const out = new Map<CourseEntry, CourseEntry>();
  const floor = ctx.params.gradeLetter('category_min_grade');
  if (floor === undefined || ctx.student.program !== 'phd') return out;
  const groupCodes = new Set(ctx.rules.categoryGroups.map((g) => g.code));
  const inGroup = (c: ClassifiedCourse): boolean => (c.rule?.categoryGroups ?? []).some((g) => groupCodes.has(g));
  const countedBelow = new Map<string, ClassifiedCourse>();
  for (const c of ctx.classified) {
    if (c.superseded || !inGroup(c)) continue;
    if (c.entry.origin !== 'nd' && !isNotreDameInstitution(c.entry.institution)) continue;
    if (isInProgress(c.entry.grade) || !isPassed(c.entry.grade) || meetsGradeFloor(c.entry.grade, floor as Grade)) continue;
    countedBelow.set(canonicalCourseId(c.entry.courseId), c);
  }
  if (countedBelow.size === 0) return out;
  const seen = new Set<string>();
  for (const c of ctx.classified) {
    if (!c.superseded || c.entry.origin !== 'nd' || !isInProgress(c.entry.grade) || c.incompleteLapsed || c.interrupted || !inGroup(c)) continue;
    const id = canonicalCourseId(c.entry.courseId);
    const counted = countedBelow.get(id);
    if (counted === undefined || seen.has(id) || compareTerm(c.entry.term, counted.entry.term) <= 0) continue;
    seen.add(id);
    out.set(c.entry, counted.entry);
  }
  return out;
}

function categoriesRow(ctx: Ctx): RequirementResult {
  const quote =
    'Students are required to take three category specialization courses from three distinct groups and pass them with a grade of B or higher.';
  const coursesReq = ctx.params.number('category_courses_required');
  const groupsReq = ctx.params.number('category_distinct_groups_required');
  const floor = ctx.params.gradeLetter('category_min_grade');
  // The title reads the three numbers the row checks (round 5, item 30; DGS
  // 2026-10-14: option (b) — "Three … three … B" stayed when the sheet's
  // numbers changed), keeping the handbook's where a key is missing.
  const { title, shortTitle } = categoriesTitle(coursesReq, groupsReq, floor);
  if (coursesReq === undefined || groupsReq === undefined || floor === undefined) {
    const missing =
      coursesReq === undefined
        ? 'category_courses_required'
        : groupsReq === undefined
          ? 'category_distinct_groups_required'
          : 'category_min_grade';
    return {
      id: 'phd.qualifier.categories',
      group: QUALIFIER,
      title,
      shortTitle,
      status: 'cannot_evaluate',
      detail: missingParamDetail(missing),
      citation: { section: '§4.4.2', quote },
    };
  }

  const allGroups = ctx.rules.categoryGroups.map((g) => g.code);
  const groupName = (code: string) => ctx.rules.categoryGroups.find((g) => g.code === code)?.name ?? code;
  const qualifying: GroupCandidate[] = [];
  const inProgress: GroupCandidate[] = [];
  const belowFloor: { id: string; text: string }[] = [];
  // A course counted below the floor whose retake is in progress: the retake's
  // semester (red-team RT-029, RT-012).
  const retakeTerm = new Map<string, Term>();
  // Each candidate's semester, for when the requirement was first met (P3-cse-4a-2).
  const termOfCand = new Map<GroupCandidate, Term>();
  // The earliest semester each course was passed at the floor, retaken
  // attempts included (red-team RT-001): a course passed with a B on time and
  // retaken later was FIRST complete then (DECISIONS 2026-10-06, option A).
  // It dates the course only while the attempt counted still meets the floor
  // (a B retaken to a B- loses the course, as before), and an attempt below
  // the floor never dates it (a B- then an A is dated by the A).
  const firstAtFloor = new Map<string, Term>();
  for (const c of ctx.classified) {
    if (!c.superseded || c.interrupted || isInProgress(c.entry.grade) || !meetsGradeFloor(c.entry.grade, floor as Grade)) continue;
    if (c.entry.origin !== 'nd' && !isNotreDameInstitution(c.entry.institution)) continue;
    if (!(c.rule?.categoryGroups ?? []).some((g) => allGroups.includes(g))) continue;
    const seen = firstAtFloor.get(c.entry.courseId);
    if (seen === undefined || compareTerm(c.entry.term, seen) < 0) firstAtFloor.set(c.entry.courseId, c.entry.term);
  }
  // One course taken twice is one §4.4.2 course in one group, and the later
  // taking's grade stands (red-team RT-012; DGS 2026-12-11, Q25 (a)): a row
  // counted toward the bachelor's stays out of the retake grouping for credit
  // (DECISIONS 2026-10-29 batch 5 (a)), so neither taking is superseded and
  // the matcher gave each its own group — Met on two courses. As the retake
  // rule decides a pair the allocator does group (DECISIONS 2026-08-31: the
  // last passing attempt; "the retake grade replaces this one"): the last
  // passed taking stands; a taking in progress after it stands instead only
  // when that grade is below the floor, as a retake (RT-029), and with no
  // passed taking the last one in progress does.
  const skipTaking = new Set<ClassifiedCourse>();
  {
    const takings = new Map<string, ClassifiedCourse[]>();
    for (const c of ctx.classified) {
      if (c.superseded || !(c.rule?.categoryGroups ?? []).some((g) => allGroups.includes(g))) continue;
      if (c.entry.origin !== 'nd' && !isNotreDameInstitution(c.entry.institution)) continue;
      const id = canonicalCourseId(c.entry.courseId);
      takings.set(id, [...(takings.get(id) ?? []), c]);
    }
    for (const [id, list] of takings) {
      if (list.length < 2) continue;
      const byTerm = [...list].sort((a, b) => compareTerm(a.entry.term, b.entry.term));
      const passed = byTerm.filter((c) => !isInProgress(c.entry.grade) && isPassed(c.entry.grade));
      const last = passed[passed.length - 1];
      const live = byTerm.filter((c) => isInProgress(c.entry.grade) && !c.incompleteLapsed && (last === undefined || compareTerm(c.entry.term, last.entry.term) > 0)).pop();
      const keep = new Set<ClassifiedCourse>();
      if (last !== undefined) keep.add(last);
      if (live !== undefined && (last === undefined || !meetsGradeFloor(last.entry.grade, floor as Grade))) {
        keep.add(live);
        if (last !== undefined) retakeTerm.set(id, live.entry.term);
      }
      if (keep.size === 0) keep.add(byTerm[byTerm.length - 1]!);
      for (const c of list) if (!keep.has(c)) skipTaking.add(c);
    }
  }
  for (const c of ctx.classified) {
    if (c.superseded || skipTaking.has(c)) continue;
    // §4.4.2 names no institution and no term — unlike §4.4.1's "or have
    // previously passed", it says only that the student must "take three
    // category specialization courses … and pass them with a grade of B or
    // higher". A course from an earlier Notre Dame program therefore counts
    // once its credit actually transfers into the Ph.D. under §5.2, because
    // the DGS's recommendation and the Graduate School's approval are what
    // make it part of this degree (DGS 2026-09-09). Coursework from another
    // university cannot reach this row at all: only the Courses tab carries
    // §4.4.2 group tags, and it lists Notre Dame's courses.
    if (c.entry.origin !== 'nd') {
      if (!isNotreDameInstitution(c.entry.institution)) continue;
      // A course taken BEFORE the bachelor's degree — §3.5's junior/senior-year
      // 6xxxx courses — brings no credit into the Ph.D. while §5.2 criterion 2
      // is read strictly, but it still counts here (DGS 2026-09-10, evening:
      // "they can still be used to satisfy the core knowledge and
      // specialization category requirements in the qualifying exam
      // requirement"). §4.4.2 asks the student to have taken and passed the
      // course, and neither component of the qualifier is credit.
      // …and since 2026-09-11 that reading covers ALL Notre Dame coursework,
      // whenever it was taken (DGS: "4.4.2 is satisfied by the courses taken
      // at ND (whether during BS, MSCSE, or PhD) even though the courses do
      // not count towards the credit requirements of PhD"). A prior Notre
      // Dame course no longer waits for its §5.2 transfer, is not dropped for
      // falling over the §5.2 cap, and is not dropped for being outside the
      // five-year window or below the transfer grade floor — §4.4.2 has its
      // own grade floor, applied below like everyone else's.
    }
    // The sheet may name one group, several, or `any` (DGS 2026-09-08).
    // 'ineligible' and a blank cell are both "not a candidate"; a code the
    // Categories tab does not list is dropped defensively, so a stale sheet
    // value can never inflate the count.
    const listed = c.rule?.categoryGroups;
    if (!listed || listed.length === 0) continue;
    const groups = listed.filter((g) => allGroups.includes(g));
    if (groups.length === 0) continue;
    const cand: GroupCandidate = {
      courseId: c.entry.courseId,
      title: c.rule?.title ?? c.entry.title ?? '',
      groups,
      // The student's own choice applies whenever the course leaves one open
      // — and only a group the course lists (red-team RT-152: a saved pick
      // outside them, or no group code at all, counted as a group filled).
      pinned: groups.length > 1 && c.entry.assignedGroup !== undefined && groups.includes(c.entry.assignedGroup) ? c.entry.assignedGroup : undefined,
      sortKey: `${termIndex(c.entry.term)}|${c.entry.courseId}`,
    };
    const earlier = !isInProgress(c.entry.grade) && meetsGradeFloor(c.entry.grade, floor as Grade) ? firstAtFloor.get(c.entry.courseId) : undefined;
    termOfCand.set(cand, earlier !== undefined && compareTerm(earlier, c.entry.term) < 0 ? earlier : c.entry.term);
    if (isInProgress(c.entry.grade)) {
      if (!c.incompleteLapsed) inProgress.push(cand); // a lapsed Incomplete is an F until the Graduate School says otherwise (2026-10-03)
    } else if (meetsGradeFloor(c.entry.grade, floor as Grade)) qualifying.push(cand);
    else if (isPassed(c.entry.grade)) belowFloor.push({ id: canonicalCourseId(c.entry.courseId), text: `${courseName(c.entry)} (${c.entry.grade})` });
  }
  // A retake in progress of a course counted below the floor counts in
  // progress here (red-team RT-029; DGS 2026-12-11, Q4 option 1).
  for (const [entry] of specializationRetakesInProgress(ctx)) {
    const c = ctx.classified.find((x) => x.entry === entry);
    const groups = (c?.rule?.categoryGroups ?? []).filter((g) => allGroups.includes(g));
    if (c === undefined || groups.length === 0) continue;
    const cand: GroupCandidate = {
      courseId: c.entry.courseId,
      title: c.rule?.title ?? c.entry.title ?? '',
      groups,
      pinned: groups.length > 1 && c.entry.assignedGroup !== undefined && groups.includes(c.entry.assignedGroup) ? c.entry.assignedGroup : undefined,
      sortKey: `${termIndex(c.entry.term)}|${c.entry.courseId}`,
    };
    termOfCand.set(cand, c.entry.term);
    inProgress.push(cand);
    retakeTerm.set(canonicalCourseId(c.entry.courseId), c.entry.term);
  }

  const flexible = new Set([...qualifying, ...inProgress].filter((c) => c.groups.length > 1).map((c) => c.courseId));
  const def = matchDistinctGroups(qualifying, allGroups);
  const combined = matchDistinctGroups([...qualifying, ...inProgress], allGroups);

  let status: Status;
  // Two versions of the same statements (DGS 2026-09-08): `parts` spells the
  // group names out and is what the copied messages re-voice; `shortParts` is
  // what the page shows. `add` keeps them in step — pass a short variant only
  // where a group NAME appears, never for a course title.
  const parts: DetailPart[] = [];
  const shortParts: DetailPart[] = [];
  const add = (full: DetailPart, short?: DetailPart) => {
    parts.push(full);
    shortParts.push(short ?? full);
  };
  // A flexible course's group: the student's own pick, or one the page or the
  // matcher chose (2026-10-02, W-CL89). A pick that would cost a group is set
  // aside for the count and never overwritten (DGS 2026-09-12) — said as such,
  // never "your assignment" or "the page set it for you", while the picker
  // still shows the pick (red-team RT-022, 2026-12-10).
  const setAside = (cand: GroupCandidate | undefined, g: string | undefined): boolean => cand?.pinned !== undefined && g !== undefined && cand.pinned !== g;
  const flexSuffix = (cand: GroupCandidate | undefined, g: string | undefined): string =>
    setAside(cand, g) ? ' (flexible course — counted here to cover the most groups)' : ' (flexible course — your assignment)';
  const setAsideNotes = (assignment: Map<string, string>, cands: GroupCandidate[]) => {
    for (const cand of cands) {
      const g = assignment.get(cand.courseId);
      if (!setAside(cand, g)) continue;
      const note = (nameOf: (code: string) => string): DetailPart => ({
        note: `${cand.courseId} is counted as ${nameOf(g!)}, chosen to cover the most groups — with your pick, ${nameOf(cand.pinned!)}, your courses would cover fewer; change the pick next to the course to match`,
      });
      add(note(groupName), note((code) => shortName(groupName(code))));
    }
  };
  // The courses in progress the in-progress verdict counts on (the OCE gate, 2026-10-05).
  let completing: string[] = [];
  let placedInProgress: string[] = [];
  // The semester they would complete it: the last of them (red-team RT-256).
  let completesIn: Term | undefined;
  // The semester the requirement was FIRST met: the earliest term by which the
  // passed courses up to it reach the groups and the count — not the term of
  // the last course on the list (P3-cse-4a-2, DGS 2026-10-06, option A).
  let completedIn: Term | undefined;
  if (def.distinctCount >= groupsReq && qualifying.length >= coursesReq) {
    status = 'met';
    const byTerm = [...qualifying].sort((a, b) => compareTerm(termOfCand.get(a)!, termOfCand.get(b)!));
    for (const q of byTerm) {
      const t = termOfCand.get(q)!;
      const upTo = qualifying.filter((x) => compareTerm(termOfCand.get(x)!, t) <= 0);
      if (upTo.length >= coursesReq && matchDistinctGroups(upTo, allGroups).distinctCount >= groupsReq) {
        completedIn = t;
        break;
      }
    }
    const assignmentLine = (short: boolean) => ([courseId, g]: [string, string]) => {
      const cand = qualifying.find((q) => q.courseId === courseId);
      const isAny = (cand?.groups.length ?? 0) > 1;
      const name = short ? shortName(groupName(g)) : groupName(g);
      return `${courseNameWithTitle({ courseId, title: cand?.title })} → ${name}${isAny ? flexSuffix(cand, g) : ''}`;
    };
    const lead = `${qualifying.length} qualifying courses covering ${def.distinctCount} distinct groups`;
    const entries = [...def.assignment.entries()];
    add({ lead, items: entries.map(assignmentLine(false)) }, { lead, items: entries.map(assignmentLine(true)) });
    setAsideNotes(def.assignment, qualifying);
  } else {
    // Which course fills which group — and which course in progress may fill
    // which (DGS 2026-10-02: "show which courses satisfy which categories, and
    // which in-progress courses may satisfy which categories"). One matching
    // over both, the passed courses placed FIRST: an augmenting-path matching
    // never unmatches a course once matched, so every group a passed course
    // holds today is the group it is shown under, and the courses in progress
    // fill what is left.
    const display = matchDistinctGroups(
      [...qualifying.map((c) => ({ ...c, sortKey: `0|${c.sortKey}` })), ...inProgress.map((c) => ({ ...c, sortKey: `1|${c.sortKey}` }))],
      allGroups,
    );
    // The courses in progress the card places under a group are ones the row
    // may count, so their lines say so (red-team RT-070); one whose group is
    // already covered is not.
    placedInProgress = inProgress.filter((c) => display.assignment.has(c.courseId)).map((c) => c.courseId);
    const item = (short: boolean, cand: GroupCandidate, done: boolean): string => {
      const nameOf = (g: string) => (short ? shortName(groupName(g)) : groupName(g));
      const g = display.assignment.get(cand.courseId);
      const head = `${courseNameWithTitle(cand)} → ${g ? nameOf(g) : cand.groups.map(nameOf).join(' or ')}`;
      const flex = g && cand.groups.length > 1 ? flexSuffix(cand, g) : '';
      if (done) return g ? `${head}${flex}` : `${head} — that group is already covered`;
      return g ? `${head}${flex} — in progress; counts with a ${floor} or higher` : `${head} — in progress; that group is already covered`;
    };
    const items = (short: boolean) => [...qualifying.map((c) => item(short, c, true)), ...inProgress.map((c) => item(short, c, false))];
    // The course-by-course list behind a selector on the card (DGS
    // 2026-10-04: "hide these details with a selector"); the lead stays.
    const fold = `Which course fills which group (${qualifying.length + inProgress.length})`;
    const withItems = (lead: string) => (qualifying.length + inProgress.length > 0 ? add({ lead, items: items(false), fold }, { lead, items: items(true), fold }) : add(lead));
    if (combined.distinctCount >= groupsReq && qualifying.length + inProgress.length >= coursesReq) {
      status = 'in_progress';
      // How many of the courses in progress are NEEDED, not how many there
      // are (2026-10-02) — and which, for the OCE gate (2026-10-05: it reads
      // "the specialization courses the group matching relies on"). The
      // display matching above places every course it can, up to all five
      // groups, so a course opening a fourth group used to count as needed,
      // and a next-semester registration of that kind held the OCE back a
      // semester (policy review round 3, P3-cse-4a-1; DGS 2026-10-06: "Apply
      // the suggested handling"). Now: the courses in progress in term order,
      // each kept only when it adds a distinct group to the best matching of
      // the passed courses plus those already kept, until the requirement is
      // reached. The matching is re-run at each step, so a flexible course is
      // never held to a group a later course needs — the matching's coverage
      // is a matroid rank, for which picking in a fixed order is exact; the
      // earliest semester that completes the requirement is the one found.
      const ordered = [...inProgress].sort((a, b) => a.sortKey.localeCompare(b.sortKey));
      const neededCourses: GroupCandidate[] = [];
      let covered = def.distinctCount;
      for (const c of ordered) {
        if (covered >= groupsReq) break;
        const m = matchDistinctGroups([...qualifying, ...neededCourses, c], allGroups);
        if (m.distinctCount > covered) {
          neededCourses.push(c);
          covered = m.distinctCount;
        }
      }
      // A sheet asking for more courses than groups: the earliest others.
      for (const c of ordered) {
        if (qualifying.length + neededCourses.length >= coursesReq) break;
        if (!neededCourses.includes(c)) neededCourses.push(c);
      }
      completing = neededCourses.map((c) => courseName(c));
      completesIn = neededCourses.map((c) => termOfCand.get(c)!).sort(compareTerm).pop();
      const needed = completing.length;
      // Groups covered, not courses passed (policy review round 3,
      // P3-cse-4a-5): two passed courses in one group are one group toward
      // the three — "3 of 3 done, in 2 different groups" read as done.
      withItems(
        `${Math.min(def.distinctCount, groupsReq)} of ${groupsReq} groups covered (${qualifying.length} ${qualifying.length === 1 ? 'course' : 'courses'} passed); ${needed === inProgress.length ? `the ${inProgress.length === 1 ? 'course' : `${inProgress.length} courses`} in progress would complete it` : `${needed} of the ${inProgress.length} courses in progress would complete it`}`,
      );
    } else {
      status = 'unmet';
      // What is covered, and which groups are still open, are the facts; the
      // rule is a note (DGS 2026-10-03).
      // "No qualifying course yet", not "0 qualifying courses covering 0
      // distinct groups"; "Still open" starts its own sentence (2026-10-07,
      // shortened without losing meaning).
      withItems(qualifying.length === 0 ? 'No qualifying course yet' : `${qualifying.length} qualifying course${qualifying.length === 1 ? '' : 's'} covering ${def.distinctCount} distinct group${def.distinctCount === 1 ? '' : 's'}`);
      if (def.missingGroups.length > 0) {
        add(
          `Still open: ${def.missingGroups.map(groupName).join(', ')}`,
          `Still open: ${def.missingGroups.map((g) => shortName(groupName(g))).join(', ')}`,
        );
      }
      add({ note: `${groupsReq} distinct groups and ${coursesReq} courses with a grade of ${floor} or higher are required (§4.4.2)` });
    }
    setAsideNotes(display.assignment, [...qualifying, ...inProgress]);
  }
  // Only while the requirement is open (policy review round 3, P3-cse-4a-4):
  // on a Met card the retake advice was moot; the course's own line still
  // says it is below the floor.
  if (belowFloor.length > 0 && status !== 'met') {
    const open = belowFloor.filter((b) => !retakeTerm.has(b.id));
    const retaking = belowFloor.filter((b) => retakeTerm.has(b.id));
    if (open.length > 0) add({ note: `${open.map((b) => b.text).join(', ')} ${open.length === 1 ? 'is' : 'are'} below the ${floor} floor — retake ${open.length === 1 ? 'it' : 'them'} or take another course (§4.4.2)` });
    // A retake already on the record (red-team RT-029).
    for (const b of retaking) add({ note: `${b.text} is below the ${floor} floor — your retake in ${termLabel(retakeTerm.get(b.id)!)} is in progress (§4.4.2)` });
  }
  // "The approved course list is on the course rules page" left the row on
  // 2026-09-26 (clarity review): the "See the specialization categories →"
  // link directly above the detail is that pointer (2026-09-04).
  // Which group each flexible course should be set to (DGS request
  // 2026-09-08): the ones no OTHER course of theirs already covers. Read off
  // the best matching over everything they have, so a suggestion is never one
  // that another course is already filling.
  const groupChoices: Record<string, string[]> = {};
  for (const cand of [...qualifying, ...inProgress]) {
    if (cand.groups.length <= 1) continue; // the sheet fixes this course's group
    const coveredByOthers = new Set(
      [...combined.assignment.entries()].filter(([courseId]) => courseId !== cand.courseId).map(([, g]) => g),
    );
    // Only the groups this course is actually listed under (2026-09-08): a
    // course named for two groups must never be offered the other three.
    groupChoices[cand.courseId] = cand.groups.filter((g) => !coveredByOthers.has(g));
  }

  // Met only with courses taken before a readmission after five years or more
  // (Academic Code §5.5; P3-ac-5a-3, DGS 2026-10-05): the DGS rules on them.
  const fromBeforeGap = new Set(ctx.classified.filter((c) => c.interrupted).map((c) => c.entry.courseId));
  let forfeitReview = false;
  if (status === 'met' && fromBeforeGap.size > 0) {
    const clean = qualifying.filter((q) => !fromBeforeGap.has(q.courseId));
    const cleanMatch = matchDistinctGroups(clean, allGroups);
    if (!(cleanMatch.distinctCount >= groupsReq && clean.length >= coursesReq)) {
      status = 'needs_dgs_review';
      forfeitReview = true;
      const used = [...def.assignment.keys()].filter((id) => fromBeforeGap.has(id));
      add(`Met only with ${used.join(', ')}, taken ${forfeitFact(ctx)}`);
      add({ note: forfeitNote(ctx) });
    }
  }
  // Which courses the row counts now and which it may count, for their lines
  // (2026-09-08). A Notre Dame course counts toward §4.4.2 whenever it was
  // taken, credit or not (DGS 2026-09-11, 9a), so the row's courses count now
  // whatever their credit waits for — the credit-tier split left over from
  // the superseded 2026-09-09 reading made a course the Met card names read
  // "pending approval" (red-team RT-069, 2026-12-10). Only a course from
  // before a readmission after five years or more waits, while the DGS rules
  // on it (forfeitReview, Academic Code §5.5); a course in progress the card
  // places may count (RT-070).
  const assigned = [...def.assignment.keys()];
  const assignedDone = assigned.filter((id) => !(forfeitReview && fromBeforeGap.has(id)));
  // A retake of a course counted below the floor is named on its own line by
  // audit.ts (the course id would mark the counted attempt's line too, RT-029).
  const assignedPending = [...assigned.filter((id) => forfeitReview && fromBeforeGap.has(id)), ...placedInProgress.filter((id) => !assigned.includes(id) && !retakeTerm.has(canonicalCourseId(id)))];
  return {
    id: 'phd.qualifier.categories',
    group: QUALIFIER,
    title,
    shortTitle,
    status,
    ...(forfeitReview ? { forfeitReview: true as const } : {}),
    ...joinedDetail(parts),
    // Only when the two actually differ, so a row with no group name in it
    // carries nothing extra.
    ...(shortParts.some((p, i) => p !== parts[i]) ? { shortDetailParts: shortParts } : {}),
    // The assigned courses, whether or not the row is complete (2026-09-08):
    // each course's own line names this requirement, and a course that is
    // passed contributes now even while the requirement as a whole is not met.
    ...(Object.keys(groupChoices).length > 0 ? { groupChoices } : {}),
    // The coverage-maximising pick per flexible course (F2, 2026-09-12) — the
    // page pre-fills an unset group from it and tells the student.
    // Read off the matching over passed AND in-progress courses (like
    // `groupChoices`), so a course still being taken is placed too.
    ...(flexible.size > 0 ? { groupAssignments: Object.fromEntries([...combined.bestAssignment].filter(([id]) => flexible.has(id))) } : {}),
    ...(assignedDone.length > 0 ? { satisfiedBy: assignedDone } : {}),
    ...(assignedPending.length > 0 ? { pendingBy: assignedPending } : {}),
    ...(status === 'in_progress' && completing.length > 0 ? { completingCourses: completing } : {}),
    ...(status === 'in_progress' && completesIn ? { completesIn } : {}),
    ...(status === 'met' && completedIn ? { completedIn } : {}),
    citation: { section: '§4.4.2', quote },
  };
}

/** §4.4.3: "Within 18 months of the student entering the program, the research
 * advisor must determine whether the student has passed or failed the research
 * component of the qualiﬁer." */
/** The research row's first fact when its date is missing beside a dated
 * dissertation (P4-phd-3); the qualifier card reads it. */
const RESEARCH_DATE_MISSING = 'Date not entered';

function researchQualifierRow(ctx: Ctx): RequirementResult {
  const quote =
    'Within 18 months of the student entering the program, the research advisor must determine whether the student has passed or failed the research component of the qualifier.';
  const months = ctx.params.number('research_qualifier_deadline_months');
  if (months === undefined) {
    return {
      id: 'phd.qualifier.research',
      group: QUALIFIER,
      title: 'Research component: a significant research contribution',
      status: 'cannot_evaluate',
      detail: missingParamDetail('research_qualifier_deadline_months'),
      citation: { section: '§4.4.3', quote },
    };
  }
  const m0 = ctx.student.milestones;
  // A dated defense or submission with no research-component date (policy
  // review round 4, P4-phd-3; DGS 2026-10-11: option (a)): §4.6, "After
  // satisfying the above requirements … the Ph.D. student can start writing
  // the dissertation" — the qualifier, research component included, comes
  // first, so its date is missing, not late. The OCE's rule (P3-cse-4b-3)
  // applied to §4.4.3: no Overdue, no extension asked of the DGS.
  if ((m0.defensePassed || m0.dissertationSubmitted) && !m0.researchQualifierPassed && !m0.researchQualifierFailed && !qualifierPassedUnderPriorRules(ctx)) {
    return {
      id: 'phd.qualifier.research',
      group: QUALIFIER,
      title: 'Research component: a significant research contribution',
      status: 'cannot_evaluate',
      ...joinedDetail([
        RESEARCH_DATE_MISSING,
        { note: 'Enter the date your advisor filed the Research-Qualifier form under Milestones — the dissertation comes after the qualifier (§4.6)' },
      ]),
      citation: { section: '§4.4.3', quote },
    };
  }
  // "Of the student entering the program" — the Ph.D.'s start, which for a
  // transfer from the MSCSE is the term of the transfer (DGS 2026-10-03).
  // A placed medical leave before the mark moves it six months (red-team
  // RT-032; DGS 2026-12-11, Q12 (a)).
  const { date, leaves } = researchQualifierDate(ctx, months);
  // §4.4's extension, in semesters (DGS 2026-09-13: one at a time; 2026-10-03:
  // any number) — here, the end of the Nth fall/spring term after the one the
  // 18-month mark falls in.
  const extra = qualifierExtensionSemesters(ctx);
  const extendedDate = extra > 0 ? endOfNextSemester(date, extra) : undefined;
  const m = ctx.student.milestones;
  const r = deadlineStatus({
    doneOn: m.researchQualifierPassed,
    deadline: { date, approx: true },
    today: ctx.today,
    // A semester, not a date (DGS request 2026-09-05): 18 months after a fall
    // entry lands in the middle of the second spring — "mid-Spring 2028".
    // From the transfer when the student moved in from the MSCSE (policy
    // review round 3, P3-text-ui-8), as the Milestones box says.
    deadlineLabel: `${deadlinePoint(date)} — ${months} months after ${compareTerm(ctx.qualifierEntry, ctx.entry) !== 0 ? 'your transfer into the Ph.D.' : 'entry'}${leaves > 0 ? `, extended by ${leaveSemestersPhrase(leaves)}` : ''}`,
    extension: extendedDate ? { date: extendedDate, label: deadlineTermLabel(extendedDate), semesters: extra } : undefined,
  });
  // A FAIL inside the 18 months satisfies §4.4.3's timing — "the research
  // advisor must determine whether the student has passed or failed" — and
  // starts the DGS committee's clock: "forming a final judgement on the case
  // within 6 months" (policy review 2026-10-03). While that window is open
  // the row is in progress against the committee's date; past it with no
  // pass recorded, the DGS is asked rather than a bare Overdue.
  const failedOn = m.researchQualifierFailed;
  // The committee's window is the Parameters row research_qualifier_
  // remediation_months (red-team RT-250; DGS 2026-12-11, Q21 option 2),
  // needed only once a fail is recorded: missing then, the row cannot be
  // evaluated, never a default six.
  const remediationMonths = ctx.params.number('research_qualifier_remediation_months');
  if (failedOn !== undefined && remediationMonths === undefined) {
    return {
      id: 'phd.qualifier.research',
      group: QUALIFIER,
      title: 'Research component: a significant research contribution',
      status: 'cannot_evaluate',
      detail: missingParamDetail('research_qualifier_remediation_months'),
      citation: { section: '§4.4.3', quote },
    };
  }
  const remediationDue = failedOn !== undefined && remediationMonths !== undefined ? addMonthsIso(failedOn, remediationMonths) : undefined;
  /** "six months" — the committee's window as the sentences say it. */
  const committeeWindow = monthsWord(remediationMonths ?? 0);
  // Only a fail that itself met §4.4.3's timing starts the committee's six
  // months for a later pass (red-team RT-010, 2026-12-10): a fail after the
  // 18 months — or after the DGS's extension — missed the advisor's deadline
  // exactly as a late pass does, so it moves nothing. A pass after it is
  // measured against the 18 months, as the pass alone is; with no pass yet
  // the committee's six months still run (§4.4.3: "within 6 months"), and the
  // card says the determination came late. The 2026-10-04 reading assumed an
  // on-time fail.
  const failLate = failedOn !== undefined && pastDeadline(failedOn, extendedDate ?? date);
  const failLimit = extendedDate ? `the DGS’s extension to ${deadlineTermLabel(extendedDate)}` : `the ${months} months`;
  let status = r.status;
  let statusLabel: string | undefined;
  let deadline = r.deadline;
  // Passed, but after the deadline (or the DGS's extension): done late — the
  // qualifier card counts it as a done part waiting for the DGS, not an open
  // one (P3-cse-4a-2, DGS 2026-10-06: the umbrella follows the component).
  let doneLate = r.status === 'needs_dgs_review';
  // Passed, failed or not yet filed is the fact; why late and what to do are
  // notes (DGS 2026-10-03).
  const upper = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
  let parts: DetailPart[] =
    r.status === 'met'
      ? // A pass inside the DGS's extension is met, and says so: the record
        // keeps how late it was rather than reading like an on-time pass
        // (DGS 2026-09-13).
        [`Research qualifier passed ${m.researchQualifierPassed}${r.lateNote ? ` — ${r.lateNote}` : ''}`]
      : r.status === 'needs_dgs_review'
        ? [`Passed ${m.researchQualifierPassed}`, ...(r.lateNote ? [{ note: upper(r.lateNote) }] : [])]
        : r.status === 'unmet'
          ? // The deadline chip carries the when; the pill says Overdue.
            [{ note: 'Overdue — talk to your advisor and the DGS' }]
          : ['The advisor’s Research-Qualifier form is not filed yet'];
  // A pass recorded AFTER a fail is measured against the committee's six
  // months, not the 18: the fail met §4.4.3's timing and started the
  // committee's clock (2026-10-03), so a pass inside those six months is on
  // time — it used to go to the DGS asking to "confirm the DGS extended the
  // deadline", an extension the student never needed (review of the
  // Milestones deadlines, 2026-10-04). A pass dated before the fail, or one
  // the 18 months (or the DGS's extension) already covers, is unchanged.
  if (m.researchQualifierPassed && failedOn && remediationDue && failedOn <= m.researchQualifierPassed && r.status !== 'met' && !failLate) {
    const afterFail = deadlineStatus({
      doneOn: m.researchQualifierPassed,
      deadline: { date: remediationDue, approx: true },
      today: ctx.today,
      deadlineLabel: `${deadlinePoint(remediationDue)} — ${committeeWindow} after the fail`,
      lateWording: `after the DGS’s committee’s ${committeeWindow}; confirm the outcome with the DGS (§4.4.3)`,
    });
    status = afterFail.status;
    deadline = afterFail.deadline;
    doneLate = afterFail.status === 'needs_dgs_review';
    parts =
      afterFail.status === 'met'
        ? [`Research qualifier passed ${m.researchQualifierPassed} — after a fail on ${failedOn}, within the DGS’s committee’s ${committeeWindow}`]
        : [`Passed ${m.researchQualifierPassed}`, ...(afterFail.lateNote ? [{ note: upper(afterFail.lateNote) }] : [])];
  } else if (m.researchQualifierPassed && failedOn && failLate && failedOn <= m.researchQualifierPassed && r.status !== 'met') {
    parts.push({ note: `The fail on ${failedOn} also came after ${failLimit}, so it does not move the deadline (§4.4.3)` });
  }
  if (m.researchQualifierPassed === undefined && failedOn !== undefined && remediationDue !== undefined) {
    const inWindow = ctx.today <= remediationDue;
    if (inWindow) {
      status = 'in_progress';
      parts = [
        `Research component failed ${failedOn} — remediation under way`,
        { note: `The DGS’s committee decides within ${committeeWindow}, by ${deadlinePoint(remediationDue)} (§4.4.3)` },
      ];
      deadline = openDeadline(remediationDue, ctx.today, `Committee’s judgement due by ${deadlinePoint(remediationDue)} — ${committeeWindow} after the fail (approximate)`);
    } else {
      status = 'needs_dgs_review';
      doneLate = false;
      parts = [
        `Research component failed ${failedOn}, and the committee’s ${committeeWindow} ran out at ${deadlinePoint(remediationDue)} (approximate) with no pass recorded`,
        { note: 'Confirm the outcome with the DGS (§4.4.3)' },
      ];
      deadline = { date: remediationDue, approx: true, state: 'overdue', label: `The committee’s ${committeeWindow} ran out at ${deadlinePoint(remediationDue)}` };
      // Nothing here is satisfied and no approval is pending, so the pill
      // does not say "Conditionally met" (red-team RT-011, 2026-12-10): the
      // per-row label of W-CS2 (DECISIONS 2026-09-18), in the transfer row's
      // words (2026-09-27 (a)) — the status and every count are unchanged.
      statusLabel = 'Waiting for the DGS';
    }
    if (failLate) parts.push({ note: `The fail on ${failedOn} came after ${failLimit} — confirm with the DGS that the deadline was extended (§4.4.3)` });
  }
  if (status !== 'met' && compareTerm(ctx.qualifierEntry, ctx.entry) !== 0) parts.push({ note: `The ${months} months are counted from your transfer into the Ph.D. in ${termLabel(ctx.qualifierEntry)} (DGS 2026-10-03)` });
  else if (status !== 'met') parts.push(...transferTermNotEnteredNote(ctx, `The ${months} months are`, ' (DGS 2026-10-03)'));
  // Passed before a readmission after five years or more (Academic Code §5.5;
  // P3-ac-5a-3, DGS 2026-10-05): the DGS rules on it.
  const forfeited = beforeForfeiture(ctx, m.researchQualifierPassed);
  if (forfeited) {
    status = 'needs_dgs_review';
    doneLate = false;
    statusLabel = undefined;
    parts = [`Research qualifier passed ${m.researchQualifierPassed} — ${forfeitFact(ctx)}`, { note: forfeitNote(ctx) }];
  }
  return {
    id: 'phd.qualifier.research',
    group: QUALIFIER,
    title: 'Research component: a significant research contribution',
    status,
    ...(statusLabel ? { statusLabel } : {}),
    ...(forfeited ? { forfeitReview: true as const } : {}),
    ...(doneLate && status === 'needs_dgs_review' ? { completedLate: true as const } : {}),
    ...joinedDetail(parts),
    deadline,
    citation: { section: '§4.4.3', quote },
  };
}

/** Academic Code §6.2.4: "the Graduate School requires all Ph.D. students to
 * complete any and all training modules for the Responsible Conduct of Research
 * and Ethics requirements." The DGS Handbook (§3.22.3) lists them among the
 * conditions for admission to candidacy. Not in the CSE handbook — the
 * citation is the Code's (policy review 2026-10-03). */
function rcrRow(ctx: Ctx): RequirementResult {
  const quote =
    'As part of its holistic approach to graduate education, the Graduate School requires all Ph.D. students to complete any and all training modules for the Responsible Conduct of Research and Ethics requirements.';
  const done = ctx.student.milestones.rcrTrainingCompleted;
  // A dated admission to candidacy means the Graduate School saw the training
  // (DGS Handbook §3.22.3): a blank date then is missing from the record, not
  // work still to do — the eight-year row cannot judge until it is entered
  // (policy review round 3, P3-ac-6.2-app-4).
  const admitted = !!ctx.student.milestones.candidacyAdmitted;
  if (!done && admitted)
    return {
      id: 'phd.rcr',
      group: CANDIDACY,
      title: 'Responsible Conduct of Research and ethics training complete',
      shortTitle: 'RCR training',
      status: 'cannot_evaluate',
      ...joinedDetail(['Date not entered', { note: 'Admission to candidacy requires the training (DGS Handbook §3.22.3), so your dated admission says it is done — enter the date you completed it under Milestones' }]),
      citation: { section: 'Academic Code §6.2.4', quote },
    };
  return {
    id: 'phd.rcr',
    group: CANDIDACY,
    title: 'Responsible Conduct of Research and ethics training complete',
    shortTitle: 'RCR training',
    status: done ? 'met' : 'in_progress',
    // The date is the fact; the instruction is a note (DGS 2026-10-03).
    ...joinedDetail(done ? [`Completed ${done}`] : [{
            // The workshop named (policy review round 3, P3-dh-6-9-1): DGS
            // Handbook §6.3.1, "a three-hour ethics training requirement …
            // satisfied by completion of an … ethics workshop offered by the
            // Graduate School", in "two sessions of 90 minutes each".
            note: 'Complete the Graduate School’s 3-hour ethics workshop (two 90-minute sessions, best taken in your first year; DGS Handbook §6.3.1), plus any Responsible Conduct of Research training your funding requires, such as CITI modules — CITI modules do not replace the workshop. A condition of admission to candidacy (DGS Handbook §3.22.3); enter the date under Milestones once all are done',
          }]),
    citation: { section: 'Academic Code §6.2.4', quote },
  };
}

/** What moved the eighth semester, and what did not (policy review round 3,
 * P3-ac-5a-1; DGS 2026-10-05). */
export interface EighthSemesterShift {
  /** Leave semesters before it: not semesters of enrollment, so it comes later. */
  leavesBefore: number;
  /** Leave semesters entered after it — they do not move it. */
  leavesAfter: number;
  /** Leave semesters whose semester is not given yet — not counted until it is. */
  leavesUnplaced: number;
  /** Leave semesters given but not usable — before the entry term, or a
   * repeat of an earlier leave's semester (red-team RT-014): named on the
   * card, not counted here. Every leave lands in exactly one bucket:
   * before + after + unplaced + rejected = the number of leaves. */
  leavesRejected: { term: Term; why: 'before entry' | 'twice' }[];
  /** Accommodations for a birth or adoption in or before it — one semester each. */
  accommodationsBy: number;
  /** Accommodations for a birth or adoption after it — they do not move it. */
  accommodationsAfter: number;
  /** Accommodations whose birth or adoption semester is not given yet. */
  accommodationsUnplaced: number;
}

/** The eighth semester of enrollment, as both candidacy rows count it
 * (Academic Code §6.2.8: "by no later than the student's eighth semester of
 * enrollment"; CSE §4.5).
 *
 * DGS 2026-10-05 (policy review round 3, P3-ac-5a-1, option (a)), refining
 * 2026-10-03 Item 17: only a leave or an accommodation BEFORE the end of the
 * eighth semester moves it. A leave semester is not a semester of enrollment,
 * so the eighth is counted past it; a leave after the eighth cannot change
 * which semester that was. An accommodation adds a semester when its birth or
 * adoption is in or before the eighth semester — even when the student takes
 * the accommodation in the semester right after, as DGS Handbook §3.7.2 lets
 * them ("during or immediately following the semester in which the birth or
 * adoption occurs … The choice of the semester is the student's"; DGS: option
 * 1). A leave or accommodation whose semester is not given yet is not counted
 * (the earlier deadline is the safe mistake); the rows ask for it. The COVID
 * cohort adds one more (DGS 2026-10-03, Item 15; Appendix A.4 extends the exam
 * "by the end of the ninth semester"). A semester an accommodation or the
 * cohort adds is a semester of enrollment, so a medical leave inside it moves
 * the deadline past it too (red-team RT-028; DGS 2026-12-11, Q3 (a): "a leave
 * semester is not a semester of enrollment"); a leave after the deadline's
 * semester still does not. The eight-year limit still moves for every leave
 * and accommodation semester (context.ts timeLimitDate).
 *
 * A READMISSION does not move it (policy review round 3, P3-ac-6.2-app-1; DGS
 * 2026-10-06: "The clock counts by calendar semesters regardless of the gap.
 * However, exceptions can be approved by the graduate school when requested
 * by the DGS."). The fall and spring semesters a student was withdrawn or
 * unregistered before the readmission are counted, as the 2026-10-03 and
 * 2026-10-04 rulings kept every clock on the original matriculation; only an
 * approved leave is skipped. The exception is the Graduate School's — the
 * Academic Code's preamble: "No exceptions to the following policies and
 * procedures will be valid without the formal written approval of the
 * Graduate School" — and the DGS requests it (readmissionGapCounted). */
export function eighthSemester(ctx: Ctx, sem: number): { effectiveSem: number; term: Term; date: string; shift: EighthSemesterShift } {
  const s = ctx.student;
  const leaveCount = Math.max(0, Math.floor(s.leaveSemesters ?? 0));
  const placedLeaves = (s.leaveTerms ?? []).slice(0, leaveCount).filter((t): t is Term => t !== null && t !== undefined && t.season !== 'summer');
  // A semester before the entry term, or one already given for another
  // leave, is not a usable semester: it is named on the card rather than
  // dropped without a word (red-team RT-014, 2026-12-10).
  const leaveSeqs = new Set<number>();
  const leavesRejected: EighthSemesterShift['leavesRejected'] = [];
  for (const t of placedLeaves) {
    const seq = semesterNumber(ctx.entry, t);
    if (seq < 1) leavesRejected.push({ term: t, why: 'before entry' });
    else if (leaveSeqs.has(seq)) leavesRejected.push({ term: t, why: 'twice' });
    else leaveSeqs.add(seq);
  }
  // The fall and spring semesters from entry, the leaves skipped, to the
  // `sem`-th enrolled one: each leave at or before it moves it one later.
  // Counted, not walked one semester at a time, so the work does not grow
  // with the sheet's number (red-team RT-057: 1e9 walked a billion steps).
  const sortedLeaves = [...leaveSeqs].sort((a, b) => a - b);
  /** The calendar semester (1 = the entry term) holding the `enrolled`-th
   * semester of enrollment: each leave at or before it moves it one later. */
  const pastLeaves = (enrolled: number): number => {
    let at = enrolled;
    for (const seq of sortedLeaves) if (seq <= at) at += 1;
    return at;
  };
  // Which accommodations count is decided against the eighth semester of
  // enrollment itself (DGS 2026-10-05, option 1: a birth or adoption in or
  // before it).
  const eighth = nthSemester(ctx.entry, pastLeaves(sem));
  const accommodationCount = Math.max(0, Math.floor(s.accommodationSemesters ?? 0));
  const events = (s.accommodationEventTerms ?? []).slice(0, accommodationCount).filter((t): t is Term => t !== null && t !== undefined);
  const accommodationsBy = events.filter((t) => compareTerm(t, eighth) <= 0).length;
  // The semesters an accommodation or Appendix A.4 adds are semesters of
  // enrollment too, so a medical leave inside them is skipped like any
  // other leave before the deadline (red-team RT-028; DGS 2026-12-11, Q3 (a)).
  // Before, they were added as calendar semesters: a leave in the added
  // semester used it up, and the card read Overdue on the student's return.
  const enrolled = sem + accommodationsBy + (ctx.covidCohort ? 1 : 0);
  const effectiveSem = pastLeaves(enrolled);
  const term = nthSemester(ctx.entry, effectiveSem);
  return {
    effectiveSem,
    term,
    date: endOfTerm(term).date,
    shift: {
      leavesBefore: effectiveSem - enrolled,
      leavesAfter: leaveSeqs.size - (effectiveSem - enrolled),
      leavesUnplaced: leaveCount - placedLeaves.length,
      leavesRejected,
      accommodationsBy,
      accommodationsAfter: events.length - accommodationsBy,
      accommodationsUnplaced: accommodationCount - events.length,
    },
  };
}

/** Whether a readmission's time away lies at or before semester `sem` of the
 * eighth-semester count — the only case where counting calendar semesters,
 * the time away included (DGS 2026-10-06), differs from counting semesters of
 * enrollment (red-team RT-254, 2026-12-10). The time away begins at the first
 * fall or spring semester after the last Notre Dame course before the
 * readmission; away only after the deadline's semester, the deadline had
 * passed before the student left. With no Notre Dame course before the
 * readmission the start is unknown, and the gap is taken to count — never
 * guessed away. Leaves, accommodations and the Spring 2020 shift are in
 * eighthSemester's term. */
function timeAwayBefore(ctx: Ctx, re: Term, sem: number): boolean {
  const last = lastNotreDameTermBefore(ctx.student, re);
  if (last === undefined) return true;
  const seq = semesterSeq(last) + 1; // a summer maps to the spring before it, so this is the next fall or spring
  const firstAway: Term = { season: seq % 2 === 1 ? 'fall' : 'spring', year: Math.floor(seq / 2) };
  return compareTerm(firstAway, eighthSemester(ctx, sem).term) <= 0;
}

/** The readmission whose gap the eighth semester `sem` counts, while the Oral
 * Candidacy Exam or admission to candidacy is still to come — the review
 * request then asks the DGS whether to request the Graduate School's
 * exception (P3-ac-6.2-app-1; DGS 2026-10-06). Ph.D. only; a readmission term
 * not after the entry term says nothing about a gap, and neither does time
 * away that began after the deadline's semester (red-team RT-254). */
export function readmissionGapCounted(ctx: Ctx, sem: number): Term | undefined {
  const s = ctx.student;
  const re = s.readmittedTerm;
  if (s.program !== 'phd' || re === undefined || compareTerm(re, ctx.entry) <= 0) return undefined;
  if (s.milestones.candidacyPassed && s.milestones.candidacyAdmitted) return undefined;
  return timeAwayBefore(ctx, re, sem) ? re : undefined;
}

/** Whose eighth semester, and what moved it — the notes both candidacy rows
 * carry while they are open. */
function eighthSemesterNotes(ctx: Ctx, sem: number, effectiveSem: number, open: boolean, row: 'oce' | 'admission'): DetailPart[] {
  const parts: DetailPart[] = [];
  // Whose eighth semester (DGS 2026-09-26): "when someone has a completed MS
  // degree at CSE@ND, their OCE clock starts when they enter the PhD program.
  // However, when someone initially started as an MS in our department but
  // has transferred into PhD program in the middle, the OCE clock starts when
  // they started the MS program." Both are the record's entry term — the
  // opening dialog's answer says which — and the line names the start so a
  // wrong entry term is noticed. The Graduate School's admission deadline
  // keeps the same clock (2026-10-04, a default: one entry term counts both
  // eighth semesters), and says so without the §4.4 qualifier clause.
  if (ctx.student.background?.graduate === 'nd-mscse-transfer')
    parts.push({
      note:
        row === 'oce'
          ? `Semesters are counted from ${termLabel(ctx.entry)}, when you started the MSCSE — a transfer into the Ph.D. keeps that clock (§4.5); the §4.4 qualifier clocks count from the transfer`
          : `Semesters are counted from ${termLabel(ctx.entry)}, when you started the MSCSE — as for the Oral Candidacy Exam (OCE), a transfer into the Ph.D. keeps that clock`,
    });
  else if (ctx.student.ndMasters !== undefined)
    parts.push({
      note:
        row === 'oce'
          ? `Semesters are counted from ${termLabel(ctx.entry)}, your Ph.D. entry — the MSCSE you finished before it does not count toward the ${countWord(sem, 8)} (§4.5)`
          : `Semesters are counted from ${termLabel(ctx.entry)}, your Ph.D. entry — as for the Oral Candidacy Exam (OCE), the MSCSE you finished before it is not counted`,
    });
  if (!open) return parts;
  // A readmission's gap is counted (P3-ac-6.2-app-1; DGS 2026-10-06).
  // Only time away at or before this deadline's semester (red-team RT-254).
  const re = ctx.student.readmittedTerm;
  if (re !== undefined && compareTerm(re, ctx.entry) > 0 && timeAwayBefore(ctx, re, sem)) {
    parts.push({
      note: `Counted in calendar semesters from ${termLabel(ctx.entry)}, the semesters you were away before your readmission in ${termLabel(re)} included (DGS 2026-10-06); the Graduate School can approve an exception when the DGS requests one (Academic Code §1)${readmissionGapCounted(ctx, sem) ? ', and your review request asks' : ''}`,
    });
  }
  // What moved it, what did not, and what is still to be said (P3-ac-5a-1, DGS 2026-10-05).
  const { shift } = eighthSemester(ctx, sem);
  const many = (n: number, one: string, more: string) => `${n} ${n === 1 ? one : more}`;
  const moved = [
    ...(shift.leavesBefore > 0 ? [`${many(shift.leavesBefore, 'semester', 'semesters')} on approved medical leave before it`] : []),
    ...(shift.accommodationsBy > 0 ? [`${many(shift.accommodationsBy, 'childbirth/adoption accommodation', 'childbirth/adoption accommodations')} for a birth or adoption in or before it`] : []),
    // One SEMESTER here (policy review round 3, P3-ac-6.2-app-3 (b); DGS
    // 2026-10-07: option 2): Appendix A.4 moves the candidacy deadline to the
    // ninth semester. "One year" stays on the time-limit and dissertation
    // rows, where Appendix A.5's nine years make it right (clockShiftNote).
    ...(ctx.covidCohort ? ['one semester for students enrolled in Spring 2020 (Academic Code Appendix A.4)'] : []),
  ];
  if (moved.length > 0) parts.push({ note: `Semester ${sem} is counted as semester ${effectiveSem} — extended by ${moved.join(' and ')}` });
  const after = [
    ...(shift.leavesAfter > 0 ? [`the ${many(shift.leavesAfter, 'medical leave semester', 'medical leave semesters')} after it`] : []),
    ...(shift.accommodationsAfter > 0 ? [`the ${many(shift.accommodationsAfter, 'accommodation', 'accommodations')} for a birth or adoption after it`] : []),
  ];
  if (after.length > 0) {
    parts.push({
      note: `Not moved by ${after.join(' or ')}: only a medical leave before the end of your ${ordinalWord(sem)} semester of enrollment, or an accommodation for a birth or adoption in or before it, moves this deadline (DGS 2026-10-05); every one still extends the ${countWord(ctx.params.number('phd_time_limit_years'), 8)}-year limit`,
    });
  }
  const unplaced = [
    ...(shift.leavesUnplaced > 0 ? [`which semester ${shift.leavesUnplaced === 1 ? 'your medical leave was' : `each of ${shift.leavesUnplaced} medical leave semesters was`}`] : []),
    ...(shift.accommodationsUnplaced > 0 ? [`the semester of the birth or adoption for ${shift.accommodationsUnplaced === 1 ? 'your accommodation' : `each of ${shift.accommodationsUnplaced} accommodations`}`] : []),
  ];
  if (unplaced.length > 0) {
    parts.push({
      note: `Enter ${unplaced.join(', and ')} under Your standing: only a medical leave before the end of your ${ordinalWord(sem)} semester, or an accommodation for a birth or adoption in or before it, moves this deadline, so until then ${shift.leavesUnplaced + shift.accommodationsUnplaced === 1 ? 'it is' : 'they are'} not counted here`,
    });
  }
  // A leave semester that cannot be one (red-team RT-014).
  const andList = (xs: string[]): string => (xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);
  const early = shift.leavesRejected.filter((r) => r.why === 'before entry').map((r) => termLabel(r.term));
  if (early.length > 0)
    parts.push({
      note: `${early.length === 1 ? `Your medical leave semester ${early[0]} is` : `Your medical leave semesters ${andList(early)} are`} before your entry term (${termLabel(ctx.entry)}) — correct ${early.length === 1 ? 'it' : 'them'} under Your standing; until then ${early.length === 1 ? 'it is' : 'they are'} not counted here`,
    });
  const twice = [...new Set(shift.leavesRejected.filter((r) => r.why === 'twice').map((r) => termLabel(r.term)))];
  if (twice.length > 0)
    parts.push({
      note: `${andList(twice)} ${twice.length === 1 ? 'is' : 'are'} entered for two of your medical leaves — correct ${twice.length === 1 ? 'it' : 'them'} under Your standing; until then ${twice.length === 1 ? 'it counts' : 'each counts'} once here`,
    });
  return parts;
}

/** Whether the Oral Candidacy Exam can be scheduled yet, and if not, why.
 * CSE §4.5: "All coursework for the Ph.D. must be completed (or in progress
 * the same semester) before the candidacy exam can be taken." The DGS
 * (2026-10-05): "both 24 credits of regular courses and course components of
 * the qualifier examination are needed (either completed or expected to
 * complete in the same semester) for OCE to start."
 *
 * Each piece of coursework is complete, or expected to complete in the
 * semester of the LAST in-progress course it needs:
 *   - the regular-course credits: the earliest in-progress courses that bring
 *     complete + in progress to the minimum (transferred credits count —
 *     they are in the regular pool; credits waiting for a DGS decision do not);
 *   - each core-knowledge area: its course in progress;
 *   - the specialization: the in-progress courses the group matching relies on.
 * Ready when nothing is missing and that semester is this one or earlier.
 * Only the courses the coursework needs are read (2026-10-05: a research
 * registration entered for next semester blocked the OCE before). A qualifier
 * passed under the earlier requirements covers the course components. */
export interface OceReadiness {
  ready: boolean;
  /** What is still to take, as nouns for the card ("an Algorithms core-knowledge course"). */
  missing: string[];
  /** The semester the coursework is expected to be complete, when later than now. */
  earliest?: Term;
  /** What the advisor condition still needs, when it is not met (DGS
   * 2026-10-05: "When there is no TTT advisor, it also makes OCE/candidacy
   * not started"). */
  advisorMissing?: string;
  /** Where each piece of the OCE's coursework stands, one line each — the
   * conditions that put candidacy in progress (DGS 2026-10-05: "describe what
   * conditions need to be satisfied to make it in-progress"). */
  items: string[];
  /** Each item's mark, parallel to `items` (DGS 2026-10-06). */
  marks: ConditionMark[];
}

/** "an Algorithms core-knowledge course", "a Computer Architecture core-knowledge course". */
function coreCourseNoun(r: RequirementResult): string {
  const area = r.title.replace(/^Core knowledge:\s*/, '');
  return `${/^[AEIOU]/i.test(area) ? 'an' : 'a'} ${area} core-knowledge course`;
}

function oceReadiness(ctx: Ctx, rows: RequirementResult[]): OceReadiness {
  const now = termOfDate(ctx.today);
  const missing: string[] = [];
  const completes: Term[] = [];
  const items: string[] = [];
  // Each line's mark, for the page (DGS 2026-10-06: "it's hard to see what are met and what are not met").
  const marks: ConditionMark[] = [];
  const item = (mark: ConditionMark, text: string): void => {
    items.push(text);
    marks.push(mark);
  };
  // …a retake of a specialization course counted below the floor included
  // (red-team RT-029): it is the course in progress the row counts on.
  const retakes = specializationRetakesInProgress(ctx);
  const inProgressTerm = (courseId: string): Term | undefined =>
    ctx.classified
      .filter((c) => ((!c.superseded && c.tier === 'in_progress') || retakes.has(c.entry)) && (c.entry.courseId === courseId || courseName(c.entry) === courseId))
      .map((c) => c.entry.term)
      .sort(compareTerm)
      .pop();
  const regularMin = ctx.params.number('phd_regular_credits_min');
  if (regularMin === undefined) {
    missing.push('the regular-course credits (the rules sheet is missing phd_regular_credits_min)');
    item('not_yet', 'Regular-course credits: cannot be checked — the rules sheet is missing phd_regular_credits_min');
  } else {
    const definite = ctx.alloc.regular.definite;
    // On the credits' own grid (review of the fix, 2026-10-29: batch 1 left
    // these sums raw, and 8.999999999999998 read short of 9).
    const need = exactCredits(regularMin - definite);
    if (need <= 0) item('met', `Regular-course credits: ${formatCredits(definite)} of ${regularMin} complete (transferred regular-course credits count)`);
    else {
      const inProgress = ctx.alloc.perCourse
        .filter((p) => !p.course.superseded && p.course.tier === 'in_progress' && p.countedRegular > 0)
        .sort((a, b) => compareTerm(a.course.entry.term, b.course.entry.term));
      let counted = 0;
      let last: Term | undefined;
      for (const p of inProgress) {
        if (counted >= need) break;
        counted = exactCredits(counted + p.countedRegular);
        last = p.course.entry.term;
      }
      const ipText = counted > 0 ? `, ${formatCredits(counted)} in progress` : '';
      // Credits waiting for the DGS's decision (policy review round 3,
      // P3-chg-phd-1; DGS 2026-10-06): they do not open the gate (2026-10-05),
      // but they are not credits to take either — the card used to say "3 more
      // needed" beside a Coursework card reading "3 pending review/approval".
      // The shortfall is still counted without them (a "no" would leave it);
      // the card names the decision first.
      const waitingRegular = pendingRegular(ctx.alloc);
      const pending = waitingRegular.credits;
      const credits = (n: number) => `${formatCredits(n)} more regular-course ${n === 1 ? 'credit' : 'credits'}`;
      if (counted < need) {
        const more = exactCredits(need - counted);
        if (pending > 0 && pending >= more) {
          missing.push(`${credits(more)} (${waitingRegular.satisfiable(more)})`);
          item(waitingRegular.mark, `Regular-course credits: ${formatCredits(definite)} of ${regularMin} complete${ipText}, ${waitingRegular.waiting} — ${formatCredits(more)} more needed unless ${waitingRegular.unless} (transferred regular-course credits count)`);
        } else if (pending > 0) {
          missing.push(`${credits(more)} (${waitingRegular.satisfiable(more)})`);
          item('not_yet', `Regular-course credits: ${formatCredits(definite)} of ${regularMin} complete${ipText}, ${waitingRegular.waiting} — ${formatCredits(more)} more needed, ${formatCredits(exactCredits(more - pending))} if ${waitingRegular.unless} (transferred regular-course credits count)`);
        } else {
          missing.push(credits(more));
          item('not_yet', `Regular-course credits: ${formatCredits(definite)} of ${regularMin} complete${ipText} — ${formatCredits(more)} more needed (transferred regular-course credits count)`);
        }
      } else {
        completes.push(last!);
        item('in_progress', `Regular-course credits: ${formatCredits(definite)} of ${regularMin} complete${ipText} — complete at the end of ${termLabel(last!)} (transferred regular-course credits count)`);
      }
    }
  }
  if (qualifierPassedUnderPriorRules(ctx)) {
    item('met', 'Qualifying examination courses: done — passed under the earlier requirements');
  } else {
    // Waiting for the DGS is not done (policy review round 3, P3-chg-phd-1's
    // question; DGS 2026-10-06: "Treat both as not done"). A core area or the
    // specialization met only by a course the DGS has still to rule on used to
    // count as done here, while regular credits awaiting a decision did not —
    // the 2026-10-05 rule reads "every core area and the specialization row is
    // met or In progress". Now both keep the gate closed until the DGS decides,
    // and the card names the decision rather than a course to take.
    const waitingForDgs = (r: RequirementResult): boolean => r.status === 'needs_dgs_review' && r.statusLabel === undefined;
    // The specialization row's pendingBy also names courses in progress it
    // may count (red-team RT-070): only the others wait for the DGS.
    const waitingOnDgs = (r: RequirementResult): string[] => (r.pendingBy ?? []).filter((id) => r.id !== 'phd.qualifier.categories' || !inProgressIds(ctx).has(id));
    // §4.4.1's areas are ONE condition here, as the specialization is (DGS
    // 2026-10-27: "fold these … into one core knowledge requirement, just
    // like the specialization"): one line, marked by the area furthest
    // behind, naming the areas still open. What each area still needs is
    // kept for the sentences below (missing, completes). In progress is
    // further behind than waiting for the DGS (red-team RT-030; DGS
    // 2026-12-11, question 5: option 1 — status.ts COMBINE_ORDER), as on the
    // core card; 2026-10-27 had them the other way round here.
    const RANK: Record<ConditionMark, number> = { not_yet: 0, in_progress: 1, waiting: 2, waiting_graduate_school: 2, waiting_both: 2, met: 3 };
    const areas: { mark: ConditionMark; open?: string }[] = [];
    for (const r of rows.filter((x) => x.id.startsWith('phd.qualifier.core.'))) {
      const area = r.title.replace(/^Core knowledge:\s*/, '');
      // Completed after §4.4's deadline is still completed coursework for
      // §4.5 (P3-cse-4a-2): the lateness is the qualifier card's question.
      if (r.status === 'met' || r.completedLate === true) {
        areas.push({ mark: 'met' });
        continue;
      }
      if (waitingForDgs(r)) {
        // Named, not keyed: a course with no number by its title (RT-177).
        const pendingNames = r.pendingNames ?? r.pendingBy;
        const which = pendingNames && pendingNames.length > 0 ? pendingNames.join(', ') : undefined;
        // Said once when the regular-credit line already names the same decision.
        const named = which !== undefined && missing.some((m) => /the DGS’s decision on|if the DGS approves/.test(m) && which.split(', ').every((id) => m.includes(id)));
        if (!named) missing.push(`the DGS’s decision on ${which ?? coreCourseNoun(r).replace(/^an? /, 'the ')}`);
        areas.push({ mark: 'waiting', open: `${area}: waiting for the DGS${which ? ` (${which})` : ''}` });
        continue;
      }
      if (r.status === 'in_progress') {
        const terms = (r.completingCourses ?? []).map(inProgressTerm).filter((t): t is Term => t !== undefined).sort(compareTerm);
        completes.push(...terms);
        const lastTerm = terms[terms.length - 1];
        areas.push({ mark: 'in_progress', open: `${area}: in progress${r.completingCourses?.[0] ? ` (${r.completingCourses[0]}${lastTerm ? `, ${termLabel(lastTerm)}` : ''})` : ''}` });
        continue;
      }
      missing.push(coreCourseNoun(r));
      // Past §4.4's deadline a course still in progress is not "no course"
      // (withQualifierDeadline keeps it, marked unmet): it is late.
      const lateCourse = r.status === 'unmet' ? r.completingCourses?.[0] : undefined;
      const lateTerm = lateCourse !== undefined ? inProgressTerm(lateCourse) : undefined;
      const late = lateCourse !== undefined ? `${lateCourse}${lateTerm ? `, ${termLabel(lateTerm)}` : ''}` : undefined;
      areas.push({
        mark: 'not_yet',
        open: r.status === 'cannot_evaluate' ? `${area}: cannot be checked — ${r.detail.replace(/\.$/, '')}` : late !== undefined ? `${area}: in progress (${late}) after the qualifier deadline` : `${area}: no course yet`,
      });
    }
    if (areas.length > 0) {
      const mark = areas.reduce((a, b) => (RANK[b.mark] < RANK[a.mark] ? b : a)).mark;
      const open = areas.flatMap((a) => (a.open !== undefined ? [a.open] : []));
      const done = areas.length - open.length;
      item(mark, open.length === 0 ? 'Core knowledge: done' : `Core knowledge: ${done} of ${areas.length} areas done — ${open.join(', ')}`);
    }
    for (const r of rows.filter((x) => x.id === 'phd.qualifier.categories')) {
      const name = 'Specialization courses';
      if (r.status === 'met' || r.completedLate === true) {
        item('met', `${name}: done`);
        continue;
      }
      if (waitingForDgs(r)) {
        const waiting = waitingOnDgs(r);
        const which = waiting.length > 0 ? waiting.join(', ') : undefined;
        const named = which !== undefined && missing.some((m) => /the DGS’s decision on|if the DGS approves/.test(m) && which.split(', ').every((id) => m.includes(id)));
        if (!named) missing.push(`the DGS’s decision on ${which ?? 'the specialization courses'}`);
        item('waiting', `${name}: waiting for the DGS${which ? ` (${which})` : ''}`);
        continue;
      }
      if (r.status === 'in_progress') {
        const terms = (r.completingCourses ?? []).map(inProgressTerm).filter((t): t is Term => t !== undefined).sort(compareTerm);
        completes.push(...terms);
        const lastTerm = terms[terms.length - 1];
        item('in_progress', `${name}: in progress${lastTerm ? ` — complete at the end of ${termLabel(lastTerm)}` : ''}`);
        continue;
      }
      if (r.status === 'cannot_evaluate') {
        missing.push('the specialization courses');
        item('not_yet', `${name}: cannot be checked — ${r.detail.replace(/\.$/, '')}`);
        continue;
      }
      missing.push('the specialization courses');
      const lead = (r.detailParts ?? []).map((p) => (typeof p === 'string' ? p : 'lead' in p ? p.lead : '')).filter((t) => t !== '');
      item('not_yet', `${name}: ${lead.length > 0 ? lead.join('; ') : 'not complete yet'}`);
    }
  }
  // A tenured or tenure-track advisor (DGS 2026-10-05: "When there is no TTT
  // advisor, it also makes OCE/candidacy not started"; §2.3: "A research
  // advisor must be a Tenure and Tenure Track (TTT) faculty member of the
  // department"). The advisor or a co-advisor answered "yes" under Milestones;
  // a name with the question blank cannot be judged, so it waits for the answer.
  const m = ctx.student.milestones;
  const anyAdvisor = !!(m.advisorName || m.advisorName2 || m.advisorIdentified);
  const ttt = advisorTttState(ctx);
  let advisorMissing: string | undefined;
  if (!anyAdvisor) {
    advisorMissing = 'an advisor who is tenured or tenure-track CSE faculty';
    item('not_yet', 'Tenured or tenure-track advisor: no advisor entered');
  } else if (ttt === 'no') {
    advisorMissing = 'a tenured or tenure-track advisor or co-advisor';
    item('waiting', 'Tenured or tenure-track advisor: no or not sure (see the advisor card)');
  } else if (ttt === 'unanswered') {
    advisorMissing = 'your advisor’s faculty status, answered under Milestones';
    item('not_yet', 'Tenured or tenure-track advisor: not answered (Milestones)');
  } else item('met', 'Tenured or tenure-track advisor: yes');
  const latest = completes.sort(compareTerm).pop();
  const earliest = latest !== undefined && compareTerm(latest, now) > 0 ? latest : undefined;
  return {
    ready: missing.length === 0 && earliest === undefined && advisorMissing === undefined,
    missing,
    items,
    marks,
    ...(earliest ? { earliest } : {}),
    ...(advisorMissing ? { advisorMissing } : {}),
  };
}

/** What the Not-started OCE and admission cards show (DGS 2026-10-05: "When
 * Admitted to doctoral candidacy is not started, describe what conditions need
 * to be satisfied to make it in-progress as well as when OCE can be
 * scheduled/started"): where each piece of the OCE's coursework stands, then
 * when the OCE can be scheduled. Facts — the rule behind them is a note. */
function oceWaitFact(r: OceReadiness): DetailPart[] {
  const when = oceWhenSentence(r);
  return [{ lead: 'Becomes In progress once your coursework is complete or completing this semester, with a tenured or tenure-track advisor', items: r.items, marks: r.marks }, ...(when ? [when] : [])];
}

/** "a", "a and b", "a, b and c". */
function listAnd(xs: readonly string[]): string {
  return xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`;
}

/** When the OCE can be scheduled, and what is still needed — the Not-started
 * card's closing line, and the overdue card's note (P3-cse-4b-1). '' when
 * nothing is missing. */
function oceWhenSentence(r: OceReadiness): string {
  const list = listAnd;
  const needed = [...r.missing, ...(r.advisorMissing ? [r.advisorMissing] : [])];
  return (
    r.missing.length > 0
      ? `The OCE can be scheduled in the semester your coursework is complete or in its last semester — still needed: ${list(needed)}`
      : r.earliest
        ? `The OCE can be scheduled in ${termLabel(r.earliest)} at the earliest, the semester your coursework is expected to be complete${r.advisorMissing ? ` — still needed: ${r.advisorMissing}` : ''}`
        : r.advisorMissing
          ? `The OCE can be scheduled once you have ${r.advisorMissing === 'your advisor’s faculty status, answered under Milestones' ? 'answered your advisor’s faculty status under Milestones' : r.advisorMissing}`
          : ''
  );
}

/** Provisional regular-course credits, split by who they wait for (policy
 * review round 4, P4-ac-5; DGS 2026-10-11: "apply the suggested handling"):
 * a dual-degree shared course waits only for the Graduate School's approval
 * of the plan of study (`dualPlanOnly`; DGS Handbook §2.9: "The plan must
 * then be approved by the Graduate School"), every other one for the DGS.
 * `waiting` is the count phrase, `unless` who approves, `satisfiable` the
 * missing-list phrase. `withIds` names the courses. */
function pendingRegular(alloc: Ctx['alloc'], withIds = true): { credits: number; waiting: string; unless: string; mark: ConditionMark; satisfiable: (more: number) => string } {
  const pend = alloc.perCourse.filter((p) => !p.course.superseded && p.course.tier === 'provisional' && p.countedRegular > 0);
  const split = (list: typeof pend) => {
    const idList = [...new Set(list.map((p) => courseName(p.course.entry)))];
    return { credits: exactCredits(list.reduce((n, p) => n + p.countedRegular, 0)), ids: idList.join(', '), idList };
  };
  const dgs = split(pend.filter((p) => p.course.dualPlanOnly !== true));
  const plan = split(pend.filter((p) => p.course.dualPlanOnly === true));
  const ids = (x: { ids: string }) => (withIds ? ` (${x.ids})` : '');
  const waiting = [
    ...(dgs.credits > 0 ? [`${formatCredits(dgs.credits)} waiting for a DGS decision${ids(dgs)}`] : []),
    ...(plan.credits > 0 ? [`${formatCredits(plan.credits)} waiting for the Graduate School’s approval of your dual-degree plan of study${ids(plan)}`] : []),
  ].join(', ');
  const unless = dgs.credits > 0 && plan.credits > 0 ? 'the DGS and the Graduate School approve them' : plan.credits > 0 ? 'the Graduate School approves your dual-degree plan' : 'the DGS approves them';
  // The mark names the same deciders (red-team RT-173).
  const mark: ConditionMark = dgs.credits > 0 && plan.credits > 0 ? 'waiting_both' : plan.credits > 0 ? 'waiting_graduate_school' : 'waiting';
  // The total first, then what the waiting courses could cover of it (policy
  // review round 4, P4-phd-10; DGS 2026-10-12: "make it clear how many total
  // credits are needed … something like '21 more credits are needed; 6 of
  // them can be satisfied by two courses XXX YYY if DGS approve'"). It used to
  // read "15 more regular-course credits, and the DGS's decision on CSE 60641,
  // CSE 60111 or 6 more", whose "or" ran into the next item of the list.
  const by = (x: { idList: string[] }, approver: string) => `${listAnd(x.idList)} if ${approver}`;
  const dgsBy = by(dgs, `the DGS approves ${dgs.idList.length === 1 ? 'it' : 'them'}`);
  const planBy = by(plan, 'the Graduate School approves your dual-degree plan of study');
  const satisfiable = (more: number): string => {
    const both = dgs.credits > 0 && plan.credits > 0;
    if (exactCredits(dgs.credits + plan.credits) >= more)
      // One credit is "it" (round 5, item 22; DGS 2026-10-14).
      return `${Math.abs(more - 1) < 1e-9 ? 'it' : 'all of them'} can be satisfied by ${both ? `${dgsBy}, and by ${planBy}` : dgs.credits > 0 ? dgsBy : planBy}`;
    return both
      ? `${formatCredits(dgs.credits)} of them can be satisfied by ${dgsBy}, and ${formatCredits(plan.credits)} by ${planBy}`
      : `${formatCredits(dgs.credits + plan.credits)} of them can be satisfied by ${dgs.credits > 0 ? dgsBy : planBy}`;
  };
  return { credits: exactCredits(dgs.credits + plan.credits), waiting, unless, mark, satisfiable };
}

/** "; a course shared with your other degree …" — the policy sentence's
 * second approver, said only when such a course waits (P4-ac-5). */
function dualPlanClause(ctx: Ctx): string {
  return ctx.alloc.perCourse.some((p) => !p.course.superseded && p.course.dualPlanOnly === true && p.countedRegular > 0)
    ? '; a course shared with your other degree counts once the Graduate School approves your dual-degree plan of study (DGS Handbook §2.9)'
    : '';
}

/** What the coursework lacked at a dated OCE (policy review round 3,
 * P3-cse-4b-1; DGS 2026-10-06). CSE §4.5: "All coursework for the Ph.D. must
 * be completed (or in progress the same semester) before the candidacy exam
 * can be taken" — the 24 regular-course credits and the qualifier's
 * core-knowledge and specialization courses (DGS 2026-10-05), as of the
 * exam's semester (Decision 1: "The exam's semester"), read off the record as
 * it stood then (`ctx.atOce`) by the same rows the undated gate reads, before
 * any deadline. A part waiting for the DGS is named as the decision ("Treat
 * both as not done", 2026-10-06). A qualifier passed under the earlier
 * requirements covers the components. Empty when nothing was missing. */
function courseworkAtExam(ctx: Ctx): string[] {
  const at = ctx.atOce;
  if (at === undefined) return [];
  const out: string[] = [];
  const min = ctx.params.number('phd_regular_credits_min');
  if (min !== undefined) {
    const done = at.alloc.regular.definite + at.alloc.regular.in_progress;
    if (done < min) {
      const pending = pendingRegular(at.alloc, false);
      out.push(`${formatCredits(done)} of ${min} regular-course credits${pending.credits > 0 ? ` (${pending.waiting.replace(/^([\d.]+) /, '$1 more ')})` : ''}`);
    }
  }
  if (!qualifierPassedUnderPriorRules(ctx)) {
    for (const r of [...coreRows(at), categoriesRow(at)]) {
      if (r.status === 'met' || r.status === 'in_progress' || r.status === 'cannot_evaluate' || r.forfeitReview) continue;
      const core = r.id !== 'phd.qualifier.categories';
      const area = r.title.replace(/^Core knowledge:\s*/, '');
      // The specialization's pendingBy also names courses in progress it may
      // count (red-team RT-070): only the others wait for the DGS.
      const waiting = core ? (r.pendingNames ?? r.pendingBy ?? []) : (r.pendingBy ?? []).filter((id) => !inProgressIds(at).has(id));
      if (r.status === 'needs_dgs_review' && r.statusLabel === undefined)
        out.push(`${core ? `the ${area} core area` : 'the specialization'} waiting for the DGS’s decision${waiting.length > 0 ? ` on ${waiting.join(', ')}` : ''}`);
      else out.push(core ? `no ${area} core-knowledge course` : 'the specialization courses not complete');
    }
  }
  return out;
}

/** §4.5: "The candidacy exam must be taken before the end of the eighth
 * semester in the program."
 *
 * The EXAM only (DGS 2026-10-04, P2-dh-3.21-3.24-16: "OCE and doctoral
 * candidacy are two different things. One can pass OCE first and then enter
 * the doctoral candidacy later. Passing OCE is one of the requirements of
 * doctoral candidacy."). Admission to candidacy — with the GPA, the four
 * full-time semesters, the RCR training and the Graduate School's form — is
 * the next row. */
function candidacyRow(ctx: Ctx, coursework: OceReadiness): RequirementResult {
  const quote = 'The candidacy exam must be taken before the end of the eighth semester in the program.';
  const sem = ctx.params.number('candidacy_deadline_semester');
  if (sem === undefined) {
    return {
      id: 'phd.candidacy',
      group: CANDIDACY,
      title: 'Oral Candidacy Exam (OCE) passed',
      status: 'cannot_evaluate',
      detail: missingParamDetail('candidacy_deadline_semester'),
      citation: { section: '§4.5', quote },
    };
  }
  const m = ctx.student.milestones;
  // An admission dated with no exam date: the record says the exam was
  // passed (admission requires it) but not when — a missing input, never an
  // overdue exam (review of the split, 2026-10-04). So is a dated defense or
  // submission (policy review round 3, P3-cse-4b-3; DGS 2026-10-06: "Apply
  // the suggested handling"): §4.6, "After satisfying the above requirements,
  // and upon approval of the dissertation director, the Ph.D. student can
  // start writing the dissertation" — the OCE comes first, so its date is
  // missing, not late: no Overdue, no probation, no "Take the OCE".
  if ((m.candidacyAdmitted || m.defensePassed || m.dissertationSubmitted) && !m.candidacyPassed) {
    return {
      id: 'phd.candidacy',
      group: CANDIDACY,
      title: 'Oral Candidacy Exam (OCE) passed',
      status: 'cannot_evaluate',
      ...joinedDetail(
        m.candidacyAdmitted
          ? [`Admitted to doctoral candidacy ${m.candidacyAdmitted}`, { note: 'Enter the date you passed the Oral Candidacy Exam (OCE) under Milestones — admission to candidacy requires it (Academic Code §6.2.9)' }]
          : [
              m.defensePassed ? `Dissertation defense passed ${m.defensePassed}` : `Final dissertation submitted ${m.dissertationSubmitted}`,
              { note: 'Enter the date you passed the Oral Candidacy Exam (OCE) under Milestones — the dissertation comes after it (§4.6)' },
            ],
      ),
      citation: { section: '§4.5', quote },
    };
  }
  const { effectiveSem, term, date } = eighthSemester(ctx, sem);
  const passed = m.candidacyPassed || undefined;
  const r = deadlineStatus({
    doneOn: passed,
    deadline: { date, approx: true },
    today: ctx.today,
    deadlineLabel: `the end of ${termLabel(term)} — semester ${effectiveSem}`,
    // §4.5 gives the DGS no extension to grant (that is §4.4's); a late pass
    // is still a pass, and the Graduate School's consequence is probation and
    // discontinued funding (Academic Code §6.2.8; policy review 2026-10-03).
    // "you" as the subject, so the emails' "I" reads right (2026-10-04).
    lateWording: 'you may have been placed on probation and lost University funding (Academic Code §6.2.8); confirm your standing with the DGS',
  });
  // Not started until the coursework is complete or finishing this semester
  // (§4.5; DGS 2026-10-05) — an Overdue eighth semester still reads Overdue.
  if (passed === undefined && !coursework.ready && r.status !== 'unmet') {
    return {
      id: 'phd.candidacy',
      group: CANDIDACY,
      title: 'Oral Candidacy Exam (OCE) passed',
      status: 'unmet',
      ...joinedDetail([
        'Not started',
        ...oceWaitFact(coursework),
        { note: `The Oral Candidacy Exam (OCE) can be taken once your coursework is complete or in progress the same semester — the ${formatCredits(ctx.params.number('phd_regular_credits_min') ?? 24)} regular-course credits (transferred regular-course credits count) and the qualifying examination’s core-knowledge and specialization courses (§4.5) — and you have a tenured or tenure-track advisor (§2.3). A course waiting for the DGS’s decision counts once the DGS approves it${dualPlanClause(ctx)}` },
        ...eighthSemesterNotes(ctx, sem, effectiveSem, true, 'oce'),
      ]),
      deadline: r.deadline,
      citation: { section: '§4.5', quote },
    };
  }
  // The pass is the fact; every other sentence is a note (DGS 2026-10-03).
  const parts: DetailPart[] = [];
  if (r.status === 'met') parts.push(`Oral Candidacy Exam (OCE) passed ${passed}`);
  else if (r.status === 'needs_dgs_review') parts.push(`Passed ${passed}`, ...(r.lateNote ? [{ note: r.lateNote.charAt(0).toUpperCase() + r.lateNote.slice(1) }] : []));
  else if (r.status === 'unmet')
    // The deadline chip carries the when; policy (coursework-before-exam,
    // committee make-up) lives behind the § chip (2026-09-03). What a missed
    // eighth semester means at the Graduate School: probation and the end of
    // University funding, not forfeiture (Academic Code §6.2.8/§5.7.3) — for
    // the EXAM here; the admission row says the same of admission.
    // The Spring 2020 cohort's semester word and Appendix A.4, as the
    // admission row says (policy review round 3, P3-ac-6.2-app-3 (a); DGS
    // 2026-10-04 option C: "ninth for both"). §6.2.8 stays cited: it carries
    // the funding sentence, which Appendix A does not amend.
    parts.push({
      note: `Overdue — the Graduate School places a student who has not passed the candidacy exam by the end of the ${ctx.covidCohort ? 'ninth' : 'eighth'} semester on probation and discontinues University funding (Academic Code §6.2.8${ctx.covidCohort ? ', Appendix A.4' : ''}); talk to the DGS`,
    });
  parts.push(...eighthSemesterNotes(ctx, sem, effectiveSem, r.status !== 'met', 'oce'));
  // The exam's one condition (red-team F8, DGS 2026-09-12). §4.5: "All
  // coursework for the Ph.D. must be completed (or in progress the same
  // semester) before the candidacy exam can be taken." A date entered while it
  // is unmet is not a met row: it goes to the DGS. §2.2's 3.0 GPA gates
  // ADMISSION to candidacy, not sitting the exam (P1-gpa-8, DGS 2026-10-03),
  // so it is the admission row's since the split (DGS 2026-10-04).
  const regularMin = ctx.params.number('phd_regular_credits_min');
  let status = r.status;
  // Dated: the coursework as it stood at the exam — the credits AND the
  // qualifier's components, as of the exam's semester (policy review round 3,
  // P3-cse-4b-1; DGS 2026-10-06). Today's credits used to be counted alone, so
  // a course registered after a short exam hid it, a later W flagged a
  // legitimate one, and a missing core course was never asked about. A
  // shortfall goes to the DGS, never Not met: the Graduate School has
  // recorded the pass.
  let courseworkReview: string | undefined;
  if (passed !== undefined) {
    const short = courseworkAtExam(ctx);
    if (short.length > 0 && ctx.student.attestations.oceConfirmedByDgs === true) {
      // The DGS's confirmation, ticked under Approvals (P4-phd-5 (a)).
      parts.push({ note: `At the exam (${termLabel(termOfDate(passed))}) you showed ${listAnd(short)} — the DGS confirmed the exam could be taken, as you ticked under Approvals (§4.5)` });
    } else if (short.length > 0) {
      status = status === 'met' ? 'needs_dgs_review' : status;
      courseworkReview = listAnd(short);
      parts.push({ note: `At the exam (${termLabel(termOfDate(passed))}) you show ${courseworkReview} — §4.5 requires the coursework complete, or in progress that semester, before the exam; confirm with the DGS that it could be taken — once the DGS has, tick “The DGS confirmed my Oral Candidacy Exam” under Approvals` });
    }
  } else if (!coursework.ready) {
    // Not taken, and not ready — only the overdue card reaches here (the
    // others are Not started above): the whole list the Not-started card
    // gives, not the credits alone (P3-cse-4b-1).
    const when = oceWhenSentence(coursework);
    if (when) parts.push({ note: `${when} (§4.5)` });
  }
  // Passing is not admission (DGS 2026-10-04): say so while the next row is open.
  if (passed !== undefined && !m.candidacyAdmitted)
    parts.push({ note: 'Passing the Oral Candidacy Exam (OCE) is one of the conditions for admission to doctoral candidacy, a separate step with the Graduate School — the next row' });
  // Passed before a readmission after five years or more (Academic Code §5.5;
  // P3-ac-5a-3, DGS 2026-10-05): the DGS rules on it, whatever else is true.
  const forfeited = beforeForfeiture(ctx, passed);
  if (forfeited) {
    status = 'needs_dgs_review';
    const first = parts.findIndex((p) => typeof p === 'string');
    const fact = `Oral Candidacy Exam (OCE) passed ${passed} — ${forfeitFact(ctx)}`;
    if (first >= 0) parts[first] = fact;
    else parts.unshift(fact);
    parts.splice(first >= 0 ? first + 1 : 1, 0, { note: forfeitNote(ctx) });
  }
  return {
    id: 'phd.candidacy',
    group: CANDIDACY,
    title: 'Oral Candidacy Exam (OCE) passed',
    status,
    ...(forfeited ? { forfeitReview: true as const } : {}),
    // Late is the only question: done, for the eight-year row (2026-10-04).
    ...(status === 'needs_dgs_review' && r.status === 'needs_dgs_review' && courseworkReview === undefined && !forfeited ? { completedLate: true as const } : {}),
    ...(courseworkReview !== undefined ? { courseworkReview } : {}),
    // Passed after the eighth semester, whatever else the DGS is asked (policy
    // review round 3, P3-text-ui-3): the advisor email asks about each.
    ...(passed !== undefined && r.status === 'needs_dgs_review' ? { passedLate: true as const } : {}),
    ...(parts.length > 0 ? joinedDetail(parts) : { detail: '' }),
    deadline: r.deadline,
    citation: { section: '§4.5', quote },
  };
}

/** The Graduate School's own numbers for admission to doctoral candidacy (DGS
 * Handbook §3.22.3), kept in code like the Academic Code's other numbers
 * (SEMESTER_GRADUATE_CREDITS_MAX, NON_DEGREE_CREDITS_MAX): the rules sheet
 * carries the department's policy, and these are not the department's. */
export const ADMISSION_DEADLINE_SEMESTER = 8;
const ADMISSION_FULL_TIME_SEMESTERS = 4;

/** Every condition for admission to doctoral candidacy, as Relevant Policies
 * (DGS 2026-10-05: "Doctoral candidacy has more conditions than this. Double
 * check … Check all the policies and include them in this card."). Gathered
 * from the Academic Code (§3.1, §3.3, §5.7.3, §6.2.2, §6.2.4, §6.2.7, §6.2.8,
 * §6.2.9), the DGS Handbook (§2.10.6, §3.22.3, §6.3.1, §10.3.1 — the
 * application's own fields) and the CSE handbook (§2.2, §2.3, §4.2, §4.3,
 * §4.5, §5.3); every quote verified against the texts. Page-only: the emails
 * carry the facts, not the rulebook. */
function admissionPolicyNotes(ctx: Ctx, args: { semesterWord: string; probationCite: string; form: string }): DetailPart[] {
  const regularMin = ctx.params.number('phd_regular_credits_min');
  const gpaMin = ctx.params.number('gpa_min');
  const floor = ctx.params.number('fulltime_credits_min');
  const policy = (note: string): DetailPart => ({ note, pageOnly: true });
  return [
    policy('Admission to doctoral candidacy follows the Oral Candidacy Exam (OCE) and requires every condition below; the Graduate School admits you on the program’s application (Academic Code §6.2.9; DGS Handbook §3.22.3)'),
    policy('Enrolled in the Ph.D. program and registered — the application records “Enrolled and registered” (Academic Code §3.1, §6.2.9; DGS Handbook §3.22.3, §10.3.1)'),
    policy(`Four consecutive semesters at full-time status in the program — at least ${floor ?? 9} credit hours each fall and spring, counted from your entry term; summers do not count (§2.1.2, §4.3; Academic Code §3.3, §6.2.2; DGS Handbook §3.22.3)`),
    policy(`The department’s coursework: the ${regularMin ?? 24} regular-course credits (§4.2) — transferred regular-course credits count, and approved CSE 4xxxx credits count within §4.2’s allowance (Academic Code §6.2.9; DGS Handbook §3.22.3)`),
    policy(`A cumulative GPA of ${gpaMinText(gpaMin ?? 3)} or better (§2.2; Academic Code §6.2.9; DGS Handbook §3.22.3)`),
    policy('All training modules for the Responsible Conduct of Research and ethics: the Graduate School’s 3-hour ethics workshop for every Ph.D. student, and any training your role or your research funding requires (Academic Code §6.2.4; DGS Handbook §3.22.3, §6.3.1)'),
    policy(`The doctoral candidacy examination passed, its written and oral parts: in CSE the written part is the dissertation proposal, so passing the Oral Candidacy Exam (OCE) normally also approves the proposal. The OCE can be taken once your coursework is complete or in progress the same semester — the regular-course credits and the qualifying examination’s core-knowledge and specialization courses — and you have a tenured or tenure-track advisor (§2.3, §4.5; Academic Code §6.2.8, §6.2.9). A course waiting for the DGS’s decision counts once the DGS approves it${dualPlanClause(ctx)}`),
    policy('Before the OCE: send the DGS a written request naming your committee — your advisor and at least three voting members, with CVs for members from outside Notre Dame — and give the committee your written proposal at least two weeks before the exam, which is held on campus (§4.5)'),
    // P3-cross-doc-2 (DGS 2026-10-07, department policy): the DGS's exception
    // is for a tenured or tenure-track advisor from another department only.
    policy('At least one dissertation advisor who is tenured or tenure-track Notre Dame faculty, or a co-advisor who is; the application confirms it. CSE asks for tenured or tenure-track CSE faculty: the DGS may approve one who is tenured or tenure-track in another Notre Dame department, and an advisor who is not tenured or tenure-track cannot advise alone — a tenured or tenure-track co-advisor is required (§2.3; department policy; Academic Code §6.2.7; DGS Handbook §10.3.1)'),
    policy('CSE has no language requirement (§5.3)'),
    policy('The application also records whether the Graduate School holds your official undergraduate transcript (or diploma) showing your bachelor’s degree conferred — if you are not sure it arrived, ask the Grad Admin (DGS Handbook §2.10.6, §10.3.1)'),
    policy(`Be admitted by the end of your ${args.semesterWord} semester: a student not admitted by then may be placed on probation and risks the loss of Graduate School funding (${args.probationCite}; DGS Handbook §3.22.3). Once every condition is met, ${args.form}`),
  ];
}

/** Admission to doctoral candidacy — a step of its own after the OCE (DGS
 * 2026-10-04, P2-dh-3.21-3.24-16: "OCE and doctoral candidacy are two
 * different things. One can pass OCE first and then enter the doctoral
 * candidacy later. Passing OCE is one of the requirements of doctoral
 * candidacy."). The CSE handbook names it only in §2.2 ("admission to degree
 * candidacy … require[s] … at least a 3.0 (B) cumulative GPA"); the conditions
 * are the Graduate School's.
 *
 * Academic Code §6.2.9: "To qualify for admission to doctoral candidacy, a
 * student must: be in a doctoral program, complete the program coursework and
 * language requirements with a cumulative G.P.A. of 3.0 or better, pass the
 * written and oral parts of the doctoral candidacy examination, and have the
 * dissertation proposal approved (if this is not part of the candidacy exam)."
 * The DGS Handbook's list (§3.22.3) adds "Have been enrolled in the program
 * for at least four consecutive semesters at full-time status" and "Completed
 * all training modules for the Responsible Conduct of Research and Ethics
 * requirements", and: "Students must be admitted to degree candidacy by the
 * end of their eighth semester or risk the loss of Graduate School funding."
 * Academic Code §5.7.3 adds probation for "a failure to … be admitted to
 * doctoral degree candidacy by the end of the eighth semester". For students
 * enrolled in Spring 2020, Appendix A.4 gives "a failure to pass candidacy
 * exams by the end of the ninth semester" and does not mention admission; the
 * DGS reads that silence as an oversight (2026-10-04: "ninth for both, and
 * also mention probation"), so their row counts the ninth semester and names
 * the probation too.
 *
 * CSE has no language requirement (§5.3), and its written candidacy exam IS
 * the dissertation proposal (§4.5), so the OCE covers the proposal. The
 * coursework is the OCE row's own measure — the regular-course credits
 * (2026-09-12) — here COMPLETED, not in progress ("complete the program
 * coursework"). A dated admission is the Graduate School's decision: the row
 * reads Met, except that §2.2's GPA keeps its gate (2026-09-12 seventh,
 * P1-gpa-8: a date entered while the GPA is short goes to the DGS) and a date
 * before the OCE's goes to the DGS. A record whose dissertation milestones
 * are dated but whose admission is not is missing a date — no "apply now",
 * no probation (review of the split, 2026-10-04). */
function candidacyAdmissionRow(ctx: Ctx, merged: { oce: RequirementResult; rcr: RequirementResult; coursework: OceReadiness }): RequirementResult {
  const quote =
    'To qualify for admission to doctoral candidacy, a student must: be in a doctoral program, complete the program coursework and language requirements with a cumulative G.P.A. of 3.0 or better, pass the written and oral parts of the doctoral candidacy examination, and have the dissertation proposal approved (if this is not part of the candidacy exam).';
  const citation = { section: 'Academic Code §6.2.9', quote };
  const base = { id: 'phd.candidacyAdmission', group: CANDIDACY, title: 'Admitted to doctoral candidacy', shortTitle: 'Admission to candidacy' };
  const m = ctx.student.milestones;
  const sem = ADMISSION_DEADLINE_SEMESTER;
  const { effectiveSem, term, date } = eighthSemester(ctx, sem);
  const admitted = m.candidacyAdmitted || undefined;
  if (!admitted && (m.defensePassed || m.dissertationSubmitted)) {
    // The OCE's date may be missing too (P3-cse-4b-3): this card is the OCE's
    // as well, so it asks for both.
    const noOce = !m.candidacyPassed;
    return {
      ...base,
      status: 'cannot_evaluate',
      ...joinedDetail([
        ...(noOce ? ['Oral Candidacy Exam (OCE) date not entered'] : []),
        'Admission date not entered',
        { note: `Your dissertation milestones are dated, so enter ${noOce ? 'the dates you passed the Oral Candidacy Exam (OCE) and were' : 'the date you were'} admitted to doctoral candidacy under Milestones` },
      ]),
      citation,
    };
  }
  // The Spring 2020 cohort: the ninth semester and Appendix A.4, read as
  // covering admission too (DGS 2026-10-04, option C).
  const semesterWord = ctx.covidCohort ? 'ninth' : 'eighth';
  const probationCite = ctx.covidCohort ? 'Academic Code §5.7.3, Appendix A.4' : 'Academic Code §5.7.3';
  const r = deadlineStatus({
    doneOn: admitted,
    deadline: { date, approx: true },
    today: ctx.today,
    deadlineLabel: `the end of ${termLabel(term)} — semester ${effectiveSem}`,
    lateWording: `you may have been placed on probation (${probationCite}), and admission after the ${semesterWord} semester risks the loss of Graduate School funding (DGS Handbook §3.22.3); confirm your standing with the DGS`,
  });
  const dates = ctx.rules.parameters.raw.get('candidacy_form_deadlines')?.value.trim();
  const form = `the Grad Admin submits the Graduate School’s Application for Admission to Doctoral Candidacy by the Graduate School calendar’s deadline for the semester${dates ? ` (${dates})` : ''} (Academic Code §6.2.9; DGS Handbook §3.22.3)`;
  const policies = admissionPolicyNotes(ctx, { semesterWord, probationCite, form });
  // Not started while the OCE is (DGS 2026-10-04): admission follows the OCE,
  // which waits for the coursework (DGS 2026-10-05). An Overdue eighth
  // semester still reads so. Every condition is listed under Relevant
  // Policies (DGS 2026-10-05).
  if (!admitted && !m.candidacyPassed && !merged.coursework.ready && r.status !== 'unmet' && merged.oce.status !== 'cannot_evaluate') {
    return {
      ...base,
      status: 'unmet',
      ...joinedDetail([
        'Not started',
        ...oceWaitFact(merged.coursework),
        ...policies,
        ...eighthSemesterNotes(ctx, sem, effectiveSem, true, 'admission'),
      ]),
      deadline: r.deadline,
      citation,
    };
  }
  const parts: DetailPart[] = [];
  let status = r.status;
  let completedLate = false;
  let waitsForOce = false;
  const gpaMin = ctx.params.number('gpa_min');
  // Through usableGpa: a figure off the 0.00–4.00 scale is quoted nowhere
  // (R1, 2026-09-18) — the §2.2 row has already said it cannot be checked.
  const gpa = usableGpa(ctx.student.gpa);
  if (admitted) {
    parts.push(`Admitted to doctoral candidacy ${admitted}`);
    if (r.lateNote) parts.push({ note: r.lateNote.charAt(0).toUpperCase() + r.lateNote.slice(1) });
    completedLate = r.status === 'needs_dgs_review';
    if (m.candidacyPassed && m.candidacyPassed > admitted) {
      status = 'needs_dgs_review';
      completedLate = false;
      parts.push({ note: `The admission date is before the Oral Candidacy Exam (OCE) date (${m.candidacyPassed}) — passing the OCE comes first (Academic Code §6.2.9); check both dates, and confirm with the DGS if both are right` });
    }
    // §2.2's gate on a dated candidacy (2026-09-12 seventh; P1-gpa-8's wording).
    if (gpaMin !== undefined && gpa !== undefined && gpa < gpaMin) {
      status = 'needs_dgs_review';
      completedLate = false;
      parts.push({ note: `You show a ${gpaText(gpa)} GPA — §2.2 requires a ${gpaMinText(gpaMin)} for admission to candidacy; confirm your admission with the DGS` });
    }
    // An OCE dated while the coursework was short waits for the DGS (CSE §4.5:
    // the coursework complete, or in progress that semester, before the exam;
    // P3-cse-4b-1) until the student ticks that the DGS confirmed it — and the
    // tick releases "the exam …, the admission card and the award" (DGS
    // 2026-10-11, P4-phd-5), so admission on it waits too. Said as a fact,
    // beside the admission, where the student reads it: under a dated
    // admission the card read Met with the question in its closed fold, and
    // only the eight-year row stayed open, naming nothing (red-team RT-005,
    // 2026-12-10). Waiting, not late: the eight-year row does not count it done.
    if (merged.oce.courseworkReview !== undefined && m.candidacyPassed) {
      // Nothing of its own to ask (on time, after the OCE, the GPA met): the
      // email's OCE item is the one question.
      waitsForOce = status !== 'needs_dgs_review';
      status = 'needs_dgs_review';
      completedLate = false;
      parts.splice(1, 0, `Oral Candidacy Exam (OCE): passed ${m.candidacyPassed} — but the DGS has to confirm your coursework at the exam`);
    }
  } else {
    // The conditions, each with where the record stands (the facts), in the
    // order a student meets them.
    // Each condition carries its mark for the page (DGS 2026-10-06: "it's
    // hard to see what are met and what are not met"): met, in progress,
    // waiting for the DGS, or not yet.
    const conditions: { text: string; mark: ConditionMark }[] = [];
    // The OCE's own deadline (§4.5, the sheet's semester) beside it when it is
    // not the admission's — the card is the OCE's too since 2026-10-04.
    const oceDue = !m.candidacyPassed && merged.oce.deadline && merged.oce.deadline.date !== date ? ` — ${merged.oce.deadline.label.charAt(0).toLowerCase()}${merged.oce.deadline.label.slice(1)}` : '';
    // A dated OCE whose coursework the DGS must confirm (P3-cse-4b-1) waits,
    // so "Every condition is met: apply now" is held until the DGS settles it
    // (DGS 2026-10-06: "Decision 2: (a)").
    conditions.push({
      text: `Oral Candidacy Exam (OCE): ${m.candidacyPassed ? `passed ${m.candidacyPassed}${merged.oce.forfeitReview ? ` — ${forfeitFact(ctx)}` : merged.oce.courseworkReview ? ' — but the DGS has to confirm your coursework at the exam' : ''}` : `not yet${oceDue}`}`,
      mark: m.candidacyPassed ? (merged.oce.forfeitReview || merged.oce.courseworkReview ? 'waiting' : 'met') : 'not_yet',
    });
    const floor = ctx.params.number('fulltime_credits_min');
    if (floor === undefined) conditions.push({ text: `${ADMISSION_FULL_TIME_SEMESTERS} consecutive full-time semesters: cannot be checked — the rules sheet is missing 'fulltime_credits_min'`, mark: 'not_yet' });
    else {
      const records = fullTimeTermRecords(ctx);
      const run = maxConsecutiveFullTime(records);
      const runTerms = longestFullTimeRun(records);
      const span = runTerms.length > 0 ? ` (${termLabel(runTerms[0]!)}${runTerms.length > 1 ? `–${termLabel(runTerms[runTerms.length - 1]!)}` : ''})` : '';
      conditions.push({
        text: `${ADMISSION_FULL_TIME_SEMESTERS} consecutive full-time semesters: ${run >= ADMISSION_FULL_TIME_SEMESTERS ? `done${span}` : `${run} so far${span}`}`,
        mark: run >= ADMISSION_FULL_TIME_SEMESTERS ? 'met' : 'not_yet',
      });
    }
    const regularMin = ctx.params.number('phd_regular_credits_min');
    if (regularMin === undefined) conditions.push({ text: `Coursework: cannot be checked — the rules sheet is missing 'phd_regular_credits_min'`, mark: 'not_yet' });
    else {
      const definite = ctx.alloc.regular.definite;
      const ip = ctx.alloc.regular.in_progress;
      const waitingRegular = pendingRegular(ctx.alloc, false);
      const pending = waitingRegular.credits;
      conditions.push({
        // Transferred regular-course credits are in this count (DGS 2026-10-05:
        // "somehow state that … can be satisfied with the transferred
        // regular-course credits").
        text: `Coursework: ${formatCredits(definite)} of ${regularMin} regular-course credits complete${ip > 0 && definite < regularMin ? `, ${formatCredits(ip)} in progress` : ''}${pending > 0 && definite < regularMin ? `, ${waitingRegular.waiting}` : ''} (transferred regular-course credits count)`,
        mark: definite >= regularMin ? 'met' : exactCredits(definite + ip) >= regularMin ? 'in_progress' : exactCredits(definite + ip + pending) >= regularMin ? 'waiting' : 'not_yet',
      });
    }
    if (gpaMin === undefined) conditions.push({ text: `Cumulative GPA: cannot be checked — the rules sheet is missing 'gpa_min'`, mark: 'not_yet' });
    else
      conditions.push({
        text: `Cumulative GPA of ${gpaMinText(gpaMin)} or better: ${gpa === undefined ? (ctx.student.gpa === undefined ? 'not entered' : 'cannot be checked — see the GPA row') : gpa >= gpaMin ? gpaText(gpa) : `${gpaText(gpa)} — below it`}`,
        mark: gpa !== undefined && gpa >= gpaMin ? 'met' : 'not_yet',
      });
    conditions.push({ text: `Responsible Conduct of Research and ethics training: ${m.rcrTrainingCompleted ? `done ${m.rcrTrainingCompleted}` : 'not yet'}`, mark: m.rcrTrainingCompleted ? 'met' : 'not_yet' });
    // The application's own fields (DGS Handbook §10.3.1; DGS 2026-10-05: "Check
    // all the policies and include them in this card"): the adviser criteria
    // (the advisor card asks it, CSE §2.3) and "Enrolled and registered".
    const ttt = advisorTttState(ctx);
    const anyAdvisor = !!(m.advisorName || m.advisorName2 || m.advisorIdentified);
    conditions.push({
      text: `Tenured or tenure-track dissertation advisor: ${!anyAdvisor ? 'no advisor entered' : ttt === 'yes' ? 'yes' : ttt === 'no' ? 'no or not sure — a tenured or tenure-track co-advisor is needed, or the DGS’s approval for one tenured or tenure-track in another department (see the advisor card)' : 'not answered (Milestones)'}`,
      mark: anyAdvisor && ttt === 'yes' ? 'met' : anyAdvisor && ttt === 'no' ? 'waiting' : 'not_yet',
    });
    parts.push(...conditions.map((c): DetailPart => ({ check: c.text, mark: c.mark })));
    // Registered this semester — the application's "Enrolled and registered"
    // (DGS Handbook §10.3.1). Said, not counted as a condition: a missing row
    // is not proof (research registrations are often not typed in), and a
    // continuing student need not register in summer (DGS Handbook §3.3), so
    // no line then.
    // A retake counts as entered whichever attempt counts; only a same-term
    // duplicate is dropped (P3-chg-other-2, DGS 2026-10-06; residency.ts).
    const now = termOfDate(ctx.today);
    if (now.season !== 'summer') {
      const key = termIndex(now);
      const credits = ctx.classified.filter((c) => c.entry.origin === 'nd' && !sameTermDuplicate(c, ctx.classified) && !c.audited && termIndex(c.entry.term) === key).reduce((n, c) => n + c.entry.credits, 0);
      const ticked = (ctx.student.fullTimeTermOverrides ?? []).some((t) => termIndex(t) === key);
      parts.push(`Registered this semester (${termLabel(now)}): ${credits > 0 ? `${formatCredits(credits)} credits entered` : ticked ? 'full-time, as you ticked' : 'no Notre Dame course entered'}`);
    }
    // "a student" rather than "you" as an object, so the emails' first person
    // reads right; the page-only instruction is its own note, which the emails
    // drop (2026-10-04).
    if (conditions.every((c) => c.mark === 'met')) parts.push({ note: `Every condition is met: apply now — ${form}` }, { note: 'Enter the date under Milestones once you are admitted' });
    else parts.push({ note: `The Graduate School admits a student to doctoral candidacy once every condition above is met — the Oral Candidacy Exam (OCE) is one of them; then ${form}` });
    parts.push(...policies);
    // §5.7.3: the Graduate School "may" place a student on probation.
    if (r.status === 'unmet')
      parts.push({
        note: `Overdue — the Graduate School may place a student not admitted to doctoral candidacy by the end of the ${semesterWord} semester on probation (${probationCite}), and the student risks the loss of Graduate School funding (DGS Handbook §3.22.3); talk to the DGS`,
      });
  }
  parts.push(...eighthSemesterNotes(ctx, sem, effectiveSem, r.status !== 'met', 'admission'));
  // The merged card (DGS 2026-10-04): the OCE's and the RCR training's own
  // facts and notes, where they add something. Their status shows here only
  // when the OCE needs attention the admission row would not show: overdue
  // against its own (sheet) deadline, or a missing date or parameter.
  const isNote = (p: DetailPart): p is { note: string } => typeof p === 'object' && 'note' in p;
  const oceParts = merged.oce.detailParts ?? (merged.oce.detail ? [merged.oce.detail] : []);
  // (The eighth semester's own notes — what moved it, what did not, what is still to be entered, P3-ac-5a-1, and
  // that a readmission's gap is counted, P3-ac-6.2-app-1 — are the admission row's too.)
  const oceNotes = oceParts.filter(isNote).filter((p) => !/^(Passing the Oral Candidacy Exam \(OCE\) is one of the conditions|Semesters are counted from|Semester \d+ is counted as|Not moved by |Enter (which semester|the semester of the birth)|Counted in calendar semesters from)/.test(p.note));
  const rcrNotes = (merged.rcr.detailParts ?? []).filter(isNote);
  let deadline = r.deadline;
  if (merged.oce.status === 'cannot_evaluate') {
    // With a dated admission the OCE row's fact is the admission itself; the
    // card names what is missing instead (it read "Oral Candidacy Exam (OCE):
    // Admitted to doctoral candidacy …" — P3-ac-6.2-app-4).
    // The OCE row's own fact without its name ("Oral Candidacy Exam (OCE):
    // Oral Candidacy Exam (OCE) passed …" read twice), and the sheet's missing
    // number it cannot be evaluated for, so the card and the emails name it —
    // and the advisor summary does not take it for a date the student must
    // enter (found by the full suite on RT-005, 2026-12-11).
    const oceFacts = oceParts.filter((p): p is string => typeof p === 'string');
    parts.push(
      admitted && !m.candidacyPassed
        ? 'Oral Candidacy Exam (OCE): date not entered'
        : `Oral Candidacy Exam (OCE): ${(oceFacts[0] ?? merged.oce.detail).replace(/\.$/, '').replace(/^Oral Candidacy Exam \(OCE\) /, '')}`,
      ...oceFacts.slice(1).filter((f) => /^Cannot evaluate — the rules sheet is missing/.test(f)).map((f) => f.replace(/\.$/, '')),
    );
    // A dated OCE cannot be evaluated only for a missing rules value (its
    // semester, or a number its coursework check reads). A dated admission
    // on it is then unjudged too: whether the exam waits for the DGS cannot
    // be told, and the tick that releases the exam releases the admission
    // card (P4-phd-5) — a missing number never passes a requirement (DGS
    // 2026-10-11, item 1; red-team RT-005, 2026-12-10).
    if (!admitted || m.candidacyPassed) {
      status = 'cannot_evaluate';
      completedLate = false;
      waitsForOce = false;
    }
  } else if (!admitted && merged.oce.status === 'unmet' && merged.oce.deadline?.state === 'overdue' && status !== 'unmet') {
    status = 'unmet';
    deadline = merged.oce.deadline;
  }
  if (!admitted || merged.oce.status !== 'met') parts.push(...oceNotes.map((n) => ({ note: `Oral Candidacy Exam (OCE): ${n.note}` })));
  // An OCE passed before a readmission after five years or more waits for the
  // DGS (Academic Code §5.5; P3-ac-5a-3), and so does admission on it.
  if (merged.oce.forfeitReview && status !== 'unmet' && status !== 'cannot_evaluate') {
    status = 'needs_dgs_review';
    completedLate = false;
  }
  if (!admitted) parts.push(...rcrNotes);
  // Admitted with the training's date blank (P3-ac-6.2-app-4): said on the card.
  else if (merged.rcr.status === 'cannot_evaluate') parts.push('Responsible Conduct of Research and ethics training: date not entered', ...rcrNotes);
  return {
    ...base,
    status,
    // Late is the only question: done, for the eight-year row (2026-10-04).
    ...(completedLate ? { completedLate: true as const } : {}),
    ...(waitsForOce ? { waitsForOce: true as const } : {}),
    ...joinedDetail(parts),
    deadline,
    citation,
  };
}

/** The ids of the record's courses still in progress — a specialization row's
 * pendingBy names them beside the ones that wait for the DGS (RT-070). */
function inProgressIds(ctx: Ctx): Set<string> {
  return new Set(ctx.classified.filter((c) => !c.superseded && isInProgress(c.entry.grade) && !c.incompleteLapsed).map((c) => c.entry.courseId));
}

function dissertationRows(ctx: Ctx): RequirementResult[] {
  const m = ctx.student.milestones;
  const gpaGate = defendGpaNote(ctx);
  // §4.3: "Failure to complete all requirements for the Ph.D. degree within
  // eight (8) years results in forfeiture of degree eligibility." The defense
  // is the last of those requirements, so a defense dated after the limit
  // cannot simply read "met" (red-team 2026-09-13): these two rows were plain
  // booleans with no date logic at all, unlike every other milestone row in
  // this file, so a dissertation defended years past the limit reported "met"
  // — and, because the time-limit row asks only whether the other rows are
  // met, it agreed: "All requirements are complete within the 8-year limit."
  const years = ctx.params.number('phd_time_limit_years');
  const limitDate = years === undefined ? undefined : timeLimitDate(ctx, years);
  const lateDefense = limitDate !== undefined && m.defensePassed !== undefined && pastDeadline(m.defensePassed, limitDate);
  const lateSubmission = limitDate !== undefined && m.dissertationSubmitted !== undefined && pastDeadline(m.dissertationSubmitted, limitDate);
  // §2.2 for a defense already dated (policy review 2026-10-03, P1-gpa-10):
  // passed while the cumulative GPA was below the minimum is not Met — it goes
  // to the DGS, as the candidacy row does for the same GPA.
  const gpaAtDefense = m.defensePassed ? defendedBelowGpaNote(ctx) : '';
  // The order of the dates (P3-cse-4b-3; DGS 2026-10-06: "Apply the suggested
  // handling"; Claude's reading of §4.6/§4.7 and Academic Code §6.2.12, as the
  // admission row already checks admission against the OCE): the OCE before
  // the defense, the defense before the submission. A conflict goes to the
  // DGS with "check both dates" — one of them is likely mistyped.
  const defenseBeforeOce = !!(m.defensePassed && m.candidacyPassed && m.defensePassed < m.candidacyPassed);
  const submittedBeforeDefense = !!(m.dissertationSubmitted && m.defensePassed && m.dissertationSubmitted < m.defensePassed);
  // And the admission to candidacy before the defense (red-team RT-031; DGS
  // 2026-12-11, Q11 (a)): §4.7 has "the doctoral candidate" defend, and a
  // mistyped year in the admission box passed silently where the same slip in
  // any other box was caught. Said once: on the defense, unless its OCE note
  // already says it; on the submission only when no defense is dated (with
  // one, the submission is caught against the defense).
  const defenseBeforeAdmission = !defenseBeforeOce && !!(m.defensePassed && m.candidacyAdmitted && m.defensePassed < m.candidacyAdmitted);
  const submittedBeforeAdmission = !m.defensePassed && !!(m.dissertationSubmitted && m.candidacyAdmitted && m.dissertationSubmitted < m.candidacyAdmitted);
  const orderNote = (what: string, other: string, otherDate: string, cite: string, otherShort = other): DetailPart => ({
    note: `The ${what} date is before the ${other} date (${otherDate}) — the ${otherShort} comes first (${cite}); check both dates, and confirm with the DGS if both are right`,
  });
  const admissionOrderNote = (what: 'defense' | 'submission'): DetailPart => orderNote(what, 'admission to candidacy', m.candidacyAdmitted!, '§4.7; Academic Code §6.2.9', 'admission');
  const submittedRow: RequirementResult = {
    // Academic Code §6.2.12: "To receive the degree at the next graduation, the
    // doctoral candidate who has successfully defended his or her dissertation
    // must submit it to the Graduate School on or before the deadline published
    // in the Graduate School calendar." — and §6.2.6 counts "the official
    // submission" inside the eight years (policy review 2026-10-03).
    id: 'phd.dissertation.submitted',
    group: DISSERTATION,
    title: 'Final dissertation submitted to the Graduate School',
    shortTitle: 'Dissertation submitted',
    status: m.dissertationSubmitted ? (lateSubmission || submittedBeforeDefense || submittedBeforeAdmission ? 'needs_dgs_review' : 'met') : m.defensePassed ? 'in_progress' : 'unmet',
    ...(m.dissertationSubmitted && lateSubmission ? { statusLabel: 'Eligibility at risk' } : {}),
    // The date is the fact; the rule and the next step are notes (DGS 2026-10-03).
    ...joinedDetail(
      m.dissertationSubmitted
        ? lateSubmission
          ? [
              `Submitted ${m.dissertationSubmitted} — after the ${years}-year limit, which passed at ${deadlineTermLabel(limitDate!)} (approximate)`,
              { note: 'The Academic Code counts the official submission inside the limit (Academic Code §6.2.6), so confirm with the DGS that the Graduate School granted an extension or dissertation completion status' },
              // Late or not, dates out of order say so — a mistyped year is
              // most likely why such a date reads late (red-team RT-015).
              ...(submittedBeforeDefense ? [orderNote('submission', 'defense', m.defensePassed!, '§4.7; Academic Code §6.2.12')] : []),
              ...(submittedBeforeAdmission ? [admissionOrderNote('submission')] : []),
            ]
          : [
              `Submitted ${m.dissertationSubmitted}`,
              ...(submittedBeforeDefense ? [orderNote('submission', 'defense', m.defensePassed!, '§4.7; Academic Code §6.2.12')] : []),
              ...(submittedBeforeAdmission ? [admissionOrderNote('submission')] : []),
            ]
        : m.defensePassed
          ? [{ note: 'Submit the final, revised dissertation electronically through the Graduate School’s portal by the Graduate School calendar’s deadline for the graduation you want — the degree is conferred at the next graduation after an on-time submission (Academic Code §6.2.12)' }]
          : ['Not started', { note: 'The submission comes after the defense (§4.7)' }],
    ),
    citation: {
      section: 'Academic Code §6.2.12',
      quote: 'To receive the degree at the next graduation, the doctoral candidate who has successfully defended his or her dissertation must submit it to the Graduate School on or before the deadline published in the Graduate School calendar.',
    },
  };
  const rows: RequirementResult[] = [
    // §4.6: "Only a dissertation, which has been unanimously approved for
    // defense by the readers, may be defended." Not a row of its own since
    // 2026-10-04 (DGS: "Practically, the committee approve the dissertation
    // and pass the defense at the same time. Only the 'dissertation defense
    // passed' is needed."): the defense row stands for both, and the readers'
    // approval has no date of its own in the record.
    // §4.7: the dissertation defense. Before the Oral Candidacy Exam the
    // dissertation stage has not begun (DGS 2026-09-22: "Dissertation does
    // not start before OCE is passed"); the leading "Not started" is what the
    // page and the advisor summary read to show the grey pill, so keep it as
    // the first words.
    {
      id: 'phd.dissertation.defense',
      group: DISSERTATION,
      title: 'Dissertation defense passed',
      // A submission dated with no defense date: the defense's date is
      // missing, not "not yet passed" (P3-cse-4b-3).
      status: m.defensePassed ? (lateDefense || gpaAtDefense !== '' || defenseBeforeOce || defenseBeforeAdmission ? 'needs_dgs_review' : 'met') : m.dissertationSubmitted ? 'cannot_evaluate' : 'unmet',
      // The one row that must NOT read "Conditionally met" (W-CS2, DGS
      // 2026-09-18): §4.3 makes a defense past the limit a forfeiture of
      // eligibility unless the Graduate School granted an extension, and the
      // pill is what a student reads first. The status is unchanged, so the row
      // still counts with the conditional ones on the dashboard.
      ...(m.defensePassed && lateDefense ? { statusLabel: 'Eligibility at risk' } : {}),
      ...joinedDetail(
        m.defensePassed
          ? lateDefense
            ? [
                `Defense passed ${m.defensePassed} — after the ${years}-year limit, which passed at ${deadlineTermLabel(limitDate!)} (approximate)`,
                { note: '§4.3 makes that a forfeiture of degree eligibility unless the Graduate School granted an extension, so confirm it with the DGS' },
                // The order note shows late or not (red-team RT-015).
                ...(defenseBeforeOce ? [orderNote('defense', 'Oral Candidacy Exam (OCE)', m.candidacyPassed!, '§4.5, §4.6', 'OCE')] : []),
                ...(defenseBeforeAdmission ? [admissionOrderNote('defense')] : []),
                ...noteOf(gpaAtDefense),
                ...defenseRegistrationNote(ctx, m.defensePassed),
                // Only until the submission is dated (found building the whole-degree
                // scenarios, 2026-10-11: a finished record still read "Then submit").
                ...(m.dissertationSubmitted ? [] : [{ note: 'Then submit the final dissertation electronically by the Graduate School calendar’s deadline (§4.7; Academic Code §6.2.12) — the next row' }]),
              ]
            : [
                `Defense passed ${m.defensePassed}`,
                ...(defenseBeforeOce ? [orderNote('defense', 'Oral Candidacy Exam (OCE)', m.candidacyPassed!, '§4.5, §4.6', 'OCE')] : []),
                ...(defenseBeforeAdmission ? [admissionOrderNote('defense')] : []),
                ...noteOf(gpaAtDefense),
                ...defenseRegistrationNote(ctx, m.defensePassed),
                ...(m.dissertationSubmitted ? [] : [{ note: 'Next: submit the final dissertation electronically by the Graduate School calendar’s deadline (§4.7; Academic Code §6.2.12) — the next row' }]),
              ]
          : m.dissertationSubmitted
            ? ['Defense date not entered', { note: `Your final dissertation is submitted (${m.dissertationSubmitted}), so enter the date you passed the defense under Milestones — the submission comes after it (§4.7; Academic Code §6.2.12)` }]
          : m.candidacyPassed === undefined
            ? ['Not started', { note: 'The defense comes after the Oral Candidacy Exam (§4.5)' }, ...noteOf(gpaGate)]
            : ['Not yet passed', { note: 'Three votes of four (or four of five) are required to pass (§4.7)' }, ...noteOf(gpaGate)],
      ),
      citation: {
        section: '§4.7',
        quote: 'In defending the dissertation, the doctoral candidate supports its claims, procedures and results.',
      },
    },
    submittedRow,
  ];
  // A dated defense is read against §2.2's GPA bar and the eight-year limit, a
  // dated submission against the limit — with a number missing from the sheet
  // neither can read Met (item 1).
  return rows.map((r) =>
    r.id === 'phd.dissertation.defense' && m.defensePassed
      ? heldForMissingParams(r, ctx, ['gpa_min', 'phd_time_limit_years'])
      : r.id === 'phd.dissertation.submitted' && m.dissertationSubmitted
        ? heldForMissingParams(r, ctx, ['phd_time_limit_years'])
        : r,
  );
}

/** §4.5: "The Ph.D. candidacy exam can be used by Ph.D. students to satisfy
 * both the M.S. thesis requirement and the Ph.D. candidacy exam simultaneously,
 * thus earning the MSCSE degree on successfully passing the candidacy exam,
 * given that all the credits used to satisfy the requirements were earned at
 * Notre Dame."
 *
 * Who can earn it (DGS 2026-10-03, P1-deadlines-20, reversing the 2026-09-27
 * (b) "does not apply" for a student who already holds a master's from
 * another university): "Let's allow MSCSE along the way IF the student earned
 * enough credits at Notre Dame ... the student who had MS and transferred
 * credits cannot get MSCSE since they will likely not have enough credits
 * earned at ND. If they did so, even after the transfer, they can still earn
 * MSCSE along the way." So the earlier master's decides nothing: the credits
 * earned here do, and transferred credits never count toward them. The card
 * shows those credits in every state; the rule sits in its Details. */
/** §4.4's notification, as every note that asks for it says it: "When the
 * student has completed the qualifier course requirement, they must notify the
 * CSE DGS office by filing the appropriate form." The handbook names no form,
 * so the student asks the Grad Admin to record the completion — the Grad
 * Admin card's "Request recording of qualifier requirement completion" (DGS
 * 2026-12-19; until then the notes said "file the qualifier completion form
 * with the Grad Admin"). The advisor summary finds the open ask by this phrase. */
export const ASK_TO_RECORD_QUALIFIER = 'ask the Grad Admin to record';

/** Whether a Ph.D. student wants the MSCSE along the way (DGS 2026-10-11,
 * question 3a: option (b)): the tick under Milestones, or a dated
 * Application for Admission to Master's Degree Candidacy — "A doctoral
 * student who wishes to receive a master's degree must also apply"
 * (DGS Handbook §3.21.1). Read by the master’s request and the emails. */
export function alongTheWayWanted(student: Ctx['student']): boolean {
  // (Read by the Grad Admin card's third button and the emails.)
  return student.attestations.wantsMsAlongTheWay === true || student.milestones.msCandidacyApplied !== undefined;
}

function msAlongTheWayRow(ctx: Ctx): RequirementResult {
  const quote =
    'The Ph.D. candidacy exam can be used by Ph.D. students to satisfy both the M.S. thesis requirement and the Ph.D. candidacy exam simultaneously, thus earning the MSCSE degree on successfully passing the candidacy exam, given that all the credits used to satisfy the requirements were earned at Notre Dame.';
  const passed = ctx.student.milestones.candidacyPassed;
  // DGS policy (2026-09-03; research credits added 2026-09-04): the
  // along-the-way MSCSE needs the M.S. coursework done AT NOTRE DAME — the
  // MSCSE's regular-course credits (ms_regular_credits_min) AND its research
  // credits (ms_project_credits_min; here research means courses the rules
  // sheet types 'research' or 'project', i.e. research/dissertation and
  // thesis-project direction — independent study does not count).
  const reqReg = ctx.params.number('ms_regular_credits_min');
  const reqRes = ctx.params.number('ms_project_credits_min');
  const doneReg = ctx.alloc.ndRegular.definite;
  const doneRes = ctx.alloc.ndResearch.definite;
  let status: Status;
  // The credits and the exam are the facts; the conditions, the Grad Admin's
  // step and the Graduate School form are notes (DGS 2026-10-03).
  let parts: DetailPart[];
  // "Earned at Notre Dame: 9 of 24 regular-course credits and 0 of 6 research
  // credits" — a count that has reached its number drops the "of 24".
  const countOf = (done: number, req: number, unit: string): string => (done >= req ? `${done} ${unit}` : `${done} of ${req} ${unit}`);
  const earnedLine =
    reqReg === undefined || reqRes === undefined
      ? ''
      : `Earned at Notre Dame: ${countOf(doneReg, reqReg, 'regular-course credits')} and ${countOf(doneRes, reqRes, 'research credits')}`;
  // The rule behind the count, and — for a student with a master's from
  // another university or credits transferred in — why those do not help.
  const whatCounts: DetailPart = {
    note: `Only credits earned at Notre Dame count toward this award: ${reqReg} regular-course credits and ${reqRes} research credits — research and dissertation, thesis direction or project courses, not independent study (§4.5)`,
  };
  // The 24 may include the 40000-level allowance (DGS 2026-10-03: "the 40xxx
  // allowance can be used to satisfy the 24 regular course credits
  // requirement"). The count is the Ph.D.'s own Notre Dame regular credits,
  // so it is §4.2's allowance — approved CSE courses below the 60000 level,
  // capped by phd_4xxxx_cse_credits_max — and only graded courses are earned.
  const fourkMax = ctx.params.number('phd_4xxxx_cse_credits_max');
  const countNotes: DetailPart[] = [
    ...(fourkMax !== undefined && fourkMax > 0
      ? [{ note: `Up to ${fourkMax} of the ${reqReg} regular-course credits may be approved CSE courses below the 60000 level — the same allowance as the Ph.D.’s (§4.2)` }]
      : []),
    // Said only where it explains a gap: a course in progress at Notre Dame
    // while a count is still short.
    ...(reqReg !== undefined && reqRes !== undefined && (doneReg < reqReg || doneRes < reqRes) && ctx.alloc.ndRegular.in_progress + ctx.alloc.ndResearch.in_progress > 0
      ? [{ note: 'A course in progress joins the count once it is graded' }]
      : []),
  ];
  const transferred = ctx.alloc.transfer.definite + ctx.alloc.transfer.in_progress + ctx.alloc.transfer.provisional;
  const heldMasters = ctx.student.priorMs === 'completed';
  const transferNotes: DetailPart[] =
    heldMasters && transferred > 0
      ? [{ note: 'A master’s degree from another university does not rule this award out, but the credits transferred from it count toward the Ph.D., not toward this award (DGS 2026-10-03)' }]
      : heldMasters
        ? [{ note: 'A master’s degree from another university does not rule this award out (DGS 2026-10-03)' }]
        : transferred > 0
          ? [{ note: 'Credits transferred from another university count toward the Ph.D., not toward this award' }]
          : [];
  let statusLabel: string | undefined;
  // The award is a degree conferral, so it needs what every degree needs
  // (policy review 2026-10-03): the 3.0 cumulative GPA (§2.2; Academic Code
  // §6.1.6 for master's candidacy), and — through the master's candidacy the
  // DGS Handbook (§3.21.1) routes it by — the master's five-year limit may
  // bind an OCE passed late, which the Code leaves to the Graduate School.
  const gpaMin = ctx.params.number('gpa_min');
  const gpa = usableGpa(ctx.student.gpa);
  const gpaShort = gpaMin !== undefined && (gpa === undefined || gpa < gpaMin);
  // The master's years on the MSCSE's own clock (policy review round 3,
  // P3-dh-3.21-3.24-2; DGS 2026-10-07: "apply the suggested handling"):
  // approved medical leave and childbirth accommodation semesters move it, as
  // they move the MSCSE's row (DGS 2026-10-03, Item 17). Appendix A's year
  // (A.5) is the doctorate's alone, and dissertation completion status is the
  // Ph.D.'s, so neither moves it.
  const msYears = ctx.params.number('ms_time_limit_years');
  const msLimit = msYears === undefined ? undefined : addMonthsIso(startOfTerm(ctx.entry).date, msYears * 12 + ctx.clockShift * 6);
  const msShift = clockShiftNote({ ...ctx, covidCohort: false });
  const afterMsLimit = passed !== undefined && msLimit !== undefined && pastDeadline(passed, msLimit);
  // The award's own Notre Dame credits are among "all requirements for the
  // master's degree" too (DGS Handbook §3.21.1: "All requirements for the
  // master's degree must be completed within five years"; Academic Code
  // §6.1.4), dated as P3-cse-3-1 dates the MSCSE's coursework — the term in
  // which each count first reached its number. Credits finished after the
  // five years hold the award for the DGS, as a late OCE does (policy review
  // round 4, P4-mscse-3; DGS 2026-10-11: "apply the suggested handling").
  const lateCredits =
    msLimit === undefined
      ? undefined
      : lastCompletion([
          creditsReachedAt(ctx, (a) => a.ndRegularCredits ?? 0, reqReg, `the ${reqReg} regular-course credits at Notre Dame`),
          creditsReachedAt(
            ctx,
            (a) => (a.course.entry.origin === 'nd' && (a.course.rule?.courseType === 'research' || a.course.rule?.courseType === 'project') ? a.countedOther - (a.overCapToTotal ?? 0) : 0),
            reqRes,
            `the ${reqRes} research credits at Notre Dame`,
          ),
        ]);
  const creditsAfterMsLimit = lateCredits !== undefined && msLimit !== undefined && pastDeadline(lateCredits.date, msLimit) ? lateCredits : undefined;
  // The award is earned "on successfully passing the candidacy exam" (§4.5):
  // while that exam waits for the DGS — its coursework short at the exam
  // (P3-cse-4b-1) or dated before an interruption of five years or more
  // (P3-ac-5a-3) — the award waits with it, and leaves the master’s request
  // (policy review round 4, P4-phd-5 and P4-ac-4; DGS 2026-10-11: option (a)).
  const oceWaiting = passed !== undefined && ((courseworkAtExam(ctx).length > 0 && ctx.student.attestations.oceConfirmedByDgs !== true) || beforeForfeiture(ctx, passed));
  if (reqReg === undefined || reqRes === undefined) {
    status = 'cannot_evaluate';
    parts = [missingParamDetail(reqReg === undefined ? 'ms_regular_credits_min' : 'ms_project_credits_min')];
  } else if (passed && doneReg >= reqReg && doneRes >= reqRes && (gpaShort || afterMsLimit || creditsAfterMsLimit !== undefined || oceWaiting)) {
    status = 'needs_dgs_review';
    const why = [
        // The sheet's minimum, as the GPA card prints it (round 5 verification, item 14).
        ...(gpaShort ? [gpa === undefined ? `no cumulative GPA is entered, and the award needs at least the ${gpaMinText(gpaMin!)} minimum (§2.2)` : `your cumulative GPA is ${gpaText(gpa)}, below the ${gpaMinText(gpaMin!)} the award needs (§2.2)`] : []),
        ...(afterMsLimit ? [`the exam came more than ${msYears} years after you entered${msShift}, and the master’s five-year limit may apply to the award (Academic Code §6.1.4; DGS Handbook §3.21.1)`] : []),
        ...(creditsAfterMsLimit?.course
          ? [`${creditsAfterMsLimit.course.requirement} were completed in ${termLabel(creditsAfterMsLimit.course.term)} (${courseName(creditsAfterMsLimit.course)}), more than ${msYears} years after you entered${msShift}, and the master’s five-year limit may apply to the award (Academic Code §6.1.4; DGS Handbook §3.21.1)`]
          : []),
        ...(oceWaiting ? [`the award rests on your Oral Candidacy Exam (OCE), which waits for the DGS — ${beforeForfeiture(ctx, passed) ? `it came ${forfeitFact(ctx)} (Academic Code §5.5)` : 'its coursework was short at the exam (§4.5)'}`] : []),
      ].join(', and ');
    parts = [
      `Oral Candidacy Exam (OCE) passed ${passed}`,
      earnedLine,
      { note: `${why.charAt(0).toUpperCase()}${why.slice(1)} — confirm with the DGS before the award is requested` },
      whatCounts,
      ...countNotes,
      ...transferNotes,
    ];
  } else if (passed && doneReg >= reqReg && doneRes >= reqRes && !alongTheWayWanted(ctx.student)) {
    // The record qualifies, but the student has not asked for the master's
    // (DGS 2026-10-11, question 3a: option (b)): the row says so, and nothing
    // goes to the Grad Admin until the tick under Milestones (or a dated
    // master's candidacy application) says the student wants it.
    status = 'met';
    statusLabel = 'Qualifies';
    parts = [
      `Oral Candidacy Exam (OCE) passed ${passed}`,
      earnedLine,
      { note: 'You qualify for the MSCSE along the way, which is awarded only if you want it (§3.1: Ph.D. students “may also be awarded” an MSCSE; DGS Handbook §3.21.1). To receive it, tick “I want the MSCSE awarded along the way” under Milestones — it then goes to the Grad Admin with no further DGS step' },
      whatCounts,
      ...countNotes,
      ...transferNotes,
    ];
  } else if (passed && doneReg >= reqReg && doneRes >= reqRes) {
    status = 'met';
    parts = [
      `Oral Candidacy Exam (OCE) passed ${passed}`,
      earnedLine,
      // §3.1 (September 2026): eligibility and satisfaction "will be reviewed and
      // decided by the DGS" — and this self-check IS that review (DGS 2026-10-07,
      // policy review round 3, P3-cse-3-2: "This app's checking is equivalent to
      // the DGS review … If the rules/policies say the student is eligible for
      // MSCSE along the way, the DGS does not need to be further involved. The
      // processing request can be sent to the Grad Admin directly.").
      { note: 'This self-check is the DGS’s review of the award (§3.1), so with every requirement met the Grad Admin processes it with no further DGS step: send the MSCSE along the way request (§4.5)' },
      { note: candidacyFormSentence(ctx, 'master’s') },
      whatCounts,
      ...countNotes,
      ...transferNotes,
    ];
  } else if (passed) {
    status = 'in_progress';
    parts = [`Oral Candidacy Exam (OCE) passed ${passed}`, earnedLine, whatCounts, ...countNotes, ...transferNotes];
  } else {
    // Before the OCE, for every student the row covers — a master's from
    // another university included since 2026-10-03 (above).
    status = 'not_applicable';
    statusLabel = 'Not started';
    parts = [earnedLine, { note: 'Pass the Oral Candidacy Exam (OCE) and you can also receive the MSCSE (§4.5)' }, whatCounts, ...countNotes, ...transferNotes];
  }
  return {
    id: 'phd.msAlongTheWay',
    ...(statusLabel ? { statusLabel } : {}),
    group: CANDIDACY,
    title: 'MSCSE awarded along the way',
    status,
    informational: true,
    ...joinedDetail(parts),
    citation: { section: '§4.5', quote },
  };
}
