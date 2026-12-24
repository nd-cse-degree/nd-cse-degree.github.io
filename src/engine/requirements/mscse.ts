// §3 — Requirements for the Master of Science Degree (MSCSE).
// Every builder quotes the handbook sentence it implements.
import { isNotreDameInstitution } from '../../data/external.ts';
import { BS_SHARED_CREDITS_MAX } from '../allocate.ts';
import { isInProgress, isPassed } from '../grades.ts';
import { compareTerm, termLabel, termOfDate } from '../term.ts';
import { exactCredits, formatCredits } from '../credits.ts';
import type { DetailPart, RequirementResult, Status } from '../types.ts';
import type { Ctx } from './context.ts';
import { BASIC_GROUP, msCandidacyApplicationRow, otherDegreeCapRow } from './shared.ts';
import { usableGpa } from '../ranges.ts';
import { joinedDetail, capRow, courseContributions, graduateSchoolCondition, courseFeeds, missingParamDetail, provisionalCourseIds, registeredLead, thresholdRow, titleCount, timeLimitLine, DATES_GROUP, defenseConditionNotes } from './context.ts';
import { fullTimeTermRecords, graduateLevelParts } from './residency.ts';
import { transferRow } from './transfer.ts';

// The allowances sit under Coursework (DGS 2026-10-27: "Fold these unless
// they become relevant. Then, include it under 'Coursework'") — still meters,
// not verdicts (2026-09-27); the residency sits under Basic requirements and
// the five-year limit is a date line, last (DGS 2026-12-19), so there is no
// "Residence and time" group.
const COURSEWORK = 'Coursework — §3.2';
// The master's candidacy application's own group since 2026-12-19: until
// then it sat under "M.S. project or thesis — §3.4" with the thesis and
// project rows, which the page no longer has (the time-limit line names them).
const CANDIDACY_APPLICATION = 'Master’s degree candidacy — Academic Code §6.1.6';

// The whole §3.2 sentence, "earned at Notre Dame" included — the clause the
// engine applies to a transferred project/thesis course (policy review
// 2026-10-03, P1-page-text-engine-5: the quote used to stop at "(CSE 68901).").
const REGULAR_QUOTE =
  'The MSCSE degree requires a minimum of twenty-four (24) credit hours of regular courses and six (6) credits hours of Masters project (CSE 68902) or Masters thesis direction (CSE 68901) earned at Notre Dame.';

export function mscseRows(ctx: Ctx): RequirementResult[] {
  const rows: RequirementResult[] = [];

  // §3.2: "The graduate school requires a total of thirty (30) credits of
  // courses and research for the M.S. degree." Only passed courses count
  // toward the total (DGS decision 2026-08-31).
  rows.push(
    thresholdRow({
      id: 'ms.credits.total',
      group: COURSEWORK,
      title: `${titleCount(ctx.params.number('ms_total_credits_min'), 30)} total credits of courses and research`,
      shortTitle: `${titleCount(ctx.params.number('ms_total_credits_min'), 30)} total credits`,
      sums: ctx.alloc.total,
      ...courseFeeds(ctx, (p) => p.countedRegular + p.countedOther),
      contributions: courseContributions(ctx, (p) => p.countedRegular + p.countedOther),
      graduateSchool: graduateSchoolCondition(ctx, (p) => p.countedRegular + p.countedOther, (a) => a.total),
      required: ctx.params.number('ms_total_credits_min'),
      requiredKey: 'ms_total_credits_min',
      section: '§3.2',
      quote:
        'The graduate school requires a total of thirty (30) credits of courses and research for the M.S. degree.',
      provisionalCourses: provisionalCourseIds(ctx, (p) => p.countedRegular + p.countedOther),
    }),
  );

  // §3.2: 24 regular-course credits. "Regular courses are defined as classes
  // with a regular meeting time, assigned readings, graded assignments, and a
  // final exam. Research seminar, research credits, independent study, and
  // other similar courses do not count as regular courses."
  rows.push(
    thresholdRow({
      id: 'ms.credits.regular',
      group: COURSEWORK,
      title: `${titleCount(ctx.params.number('ms_regular_credits_min'), 24)} credit hours of regular courses`,
      shortTitle: `${titleCount(ctx.params.number('ms_regular_credits_min'), 24)} regular-course credits`,
      sums: ctx.alloc.regular,
      ...courseFeeds(ctx, (p) => p.countedRegular),
      contributions: courseContributions(ctx, (p) => p.countedRegular),
      graduateSchool: graduateSchoolCondition(ctx, (p) => p.countedRegular, (a) => a.regular),
      required: ctx.params.number('ms_regular_credits_min'),
      requiredKey: 'ms_regular_credits_min',
      section: '§3.2',
      quote: REGULAR_QUOTE,
      provisionalCourses: provisionalCourseIds(ctx, (p) => p.countedRegular),
    }),
  );

  // §3.2: 6 credits of CSE 68902 (project) or CSE 68901 (thesis direction).
  // §3.4(i) says 68901 for the project — a handbook typo; either id is
  // accepted so a mis-registration never costs a student credit (decision Q3).
  rows.push(
    thresholdRow({
      id: 'ms.credits.project',
      group: COURSEWORK,
      title: `${titleCount(ctx.params.number('ms_project_credits_min'), 6)} credit hours of M.S. project or thesis direction`,
      shortTitle: `Project/thesis (${titleCount(ctx.params.number('ms_project_credits_min'), 6)} cr)`,
      sums: ctx.alloc.project,
      ...courseFeeds(ctx, (p) => (p.course.pool === 'project' ? p.countedOther : 0)),
      contributions: courseContributions(ctx, (p) => (p.course.pool === 'project' ? p.countedOther : 0)),
      required: ctx.params.number('ms_project_credits_min'),
      requiredKey: 'ms_project_credits_min',
      section: '§3.2',
      quote: REGULAR_QUOTE,
      extraDetail: ['Register for CSE 68902 (project) or CSE 68901 (thesis direction)'],
      extraDetailWhenShort: true,
    }),
  );

  // §5.2's cap on credit brought in from an earlier program — nine credits
  // with a completed master's, six with one that was not finished. The cap was
  // always enforced; this row is what says so (DGS 2026-09-11), and it is the
  // Ph.D.'s own row with the master's parameter key.
  rows.push(
    transferRow(ctx, {
      id: 'ms.transfer',
      group: COURSEWORK,
      capKeyCompleted: 'ms_transfer_completed_ms_credits_max',
      section: '§3.2, §5.2',
    }),
  );

  // §3.2 (September 2026 edition): "Up to six (6) credits at the 40000 level
  // may count toward both the graduate school's 30-credit requirement and the
  // department's 24-credit regular course requirement, subject to approval by
  // the advisor and the ADGS." Per the DGS (2026-08-31): CSE 4xxxx only,
  // counted inside the 24; non-CSE 40000-level courses do not count at all.
  // No CSE 50000-level course counts toward the MSCSE, whatever the sheet
  // says (§3.6.1; DGS 2026-10-03, P1-levels-grades-credits-4 — superseding
  // DGS 2026-09-09, which let the sheet put one on these six; see
  // allocate.ts). The approval clause is new (2026-10-02): the row reads
  // Conditionally met while a course it admits still waits for it.
  rows.push(
    capRow({
      id: 'ms.cap.fourk',
      group: COURSEWORK,
      title: `At most ${titleCount(ctx.params.number('ms_4xxxx_credits_max'), 6)} credits from CSE courses below the 60000 level`,
      capId: 'fourk',
      capLabel: 'credits below the 60000 level',
      limitKey: 'ms_4xxxx_credits_max',
      section: '§3.2',
      quote:
        'Up to six (6) credits at the 40000 level may count toward both the graduate school’s 30-credit requirement and the department’s 24-credit regular course requirement, subject to approval by the advisor and the ADGS.',
      ctx,
      approvalDriven: true,
    }),
  );

  // §3.5, through the DGS (2026-09-10): "an ND 4+1 student can have up to 6
  // credits (whether 40xxx or 60xxx courses) counted towards both degrees."
  // The 40000-level sharing is not in §3.5's text nor the Academic Code's: it
  // is the Graduate School's written answer to the DGS (email, Maureen
  // Collins, 2026-09-10; DGS 2026-10-03, P1-units-4plus1-12), for ANY Notre
  // Dame undergraduate, subject to the Courses tab's verdict on each course —
  // so the row says where the rule comes from. The row appears only for a
  // student who has such a course.
  if (ctx.classified.some((c) => c.caps.includes('sharedbs'))) {
    rows.push(
      capRow({
        id: 'ms.cap.sharedbs',
        group: COURSEWORK,
        title: `At most ${BS_SHARED_CREDITS_MAX} credits shared with your bachelor\u2019s degree`,
        capId: 'sharedbs',
        capLabel: 'credits shared with your bachelor\u2019s degree',
        section: '\u00a73.5',
        quote:
          'With approval of the instructor and DGS, students in the integrated B.S. + M.S. program may, over the second semester of their junior year and their senior year, take one or two 3-credit CSE regular courses at the 60000 level or higher, and count these both as undergraduate CSE electives/Tech electives and as course requirements for the MSCSE degree.',
        // The app's own reading, out of the quote (policy review round 3,
        // P3-text-engine-5): a note on the card, as P1-units-4plus1-12 asks.
        extraDetail: ['§3.5 names 60000-level courses; that up to six credits of 40000-level CSE courses may count toward both degrees too, subject to the course rules, is the Graduate School’s written answer (email, 2026-09-10)'],
        ctx,
        // "With approval of the instructor and DGS" — §3.5's own first words,
        // quoted on this card. A shared course still waiting on an approval no
        // longer leaves the row reading Met (interface review R3, 2026-09-18).
        approvalDriven: true,
      }),
    );
  }

  // §3.2 (September 2026 edition): "Up to nine (9) credits at the 60000 level
  // or higher taken from a department other than CSE may count toward both the
  // graduate school's 30-credit requirement and the department's 24-credit
  // regular course requirement, subject to approval by the advisor and the
  // ADGS." The level floor is new in the text (2026-10-02) but not in the
  // engine: non-CSE courses below the 60000 level have never counted for the
  // MSCSE (DGS 2026-08-31, allocate.ts).
  rows.push(
    capRow({
      id: 'ms.cap.noncse',
      group: COURSEWORK,
      title: `At most ${titleCount(ctx.params.number('ms_noncse_credits_max'), 9)} credits from outside CSE (60000 level or higher)`,
      capId: 'noncse',
      capLabel: 'non-CSE allowance credits',
      limitKey: 'ms_noncse_credits_max',
      section: '§3.2',
      quote:
        'Up to nine (9) credits at the 60000 level or higher taken from a department other than CSE may count toward both the graduate school’s 30-credit requirement and the department’s 24-credit regular course requirement, subject to approval by the advisor and the ADGS.',
      ctx,
      approvalDriven: true,
    }),
  );

  // Academic Code §2.2's nine credits shared with a second Notre Dame
  // degree the student is enrolled in at the same time (policy review
  // 2026-10-04, P2-ac-1-3-2) — shown only when a course draws on it.
  const otherDegree = otherDegreeCapRow(ctx, { id: 'ms.cap.otherdegree', group: COURSEWORK });
  if (otherDegree) rows.push(otherDegree);

  rows.push(residencyRow(ctx));
  // The Application for Admission to Master's Degree Candidacy (Academic Code
  // §6.1.6; 2026-10-04): shown once a cumulative GPA at the minimum and 30
  // credits, counting those in progress, are in hand — or once dated.
  const gpaMin = ctx.params.number('gpa_min');
  const gpa = usableGpa(ctx.student.gpa);
  const totalMin = ctx.params.number('ms_total_credits_min');
  // In hand: passed, or in progress this semester or earlier — the form is
  // filed in the semester of graduation, before its grades (2026-10-04), and
  // its sentence says "counting this semester's"; a later semester's
  // registration is not in hand yet (red-team RT-033). The simulated date in
  // simulation mode, so planned semesters still open it there.
  const now = termOfDate(ctx.today);
  const inHand = exactCredits(
    ctx.alloc.perCourse.reduce((n, p) => (p.course.tier === 'definite' || (p.course.tier === 'in_progress' && compareTerm(p.course.entry.term, now) <= 0) ? n + p.countedRegular + p.countedOther : n), 0),
  );
  const ready = gpaMin !== undefined && gpa !== undefined && gpa >= gpaMin && totalMin !== undefined && inHand >= totalMin - 1e-6;
  const candidacy = msCandidacyApplicationRow(ctx, { group: CANDIDACY_APPLICATION, ready, alongTheWay: false, thesis: msRoute(ctx) === 'thesis' });
  if (candidacy) rows.push(candidacy);
  return rows;
}

/** §3.3: "The minimum residency requirement for the M.S. degree is registration
 * in full-time status for one semester during the academic year or for one
 * summer session." */
function residencyRow(ctx: Ctx): RequirementResult {
  const quote =
    'The minimum residency requirement for the M.S. degree is registration in full-time status for one semester during the academic year or for one summer session.';
  const records = fullTimeTermRecords(ctx);
  const fullTime = records.filter((r) => r.fullTime);
  const floor = ctx.params.number('fulltime_credits_min');
  // A summer session on its own counts at `summer_fulltime_credits_min`
  // registered credits (DGS Handbook §10.3.2: "may include summer session if
  // the student is registered for six or more credits"; DGS 2026-10-04,
  // P1-page-text-ui-9) — residency.ts summerFullTimeFloor.
  const summerFloor = ctx.params.number('summer_fulltime_credits_min');
  const summerNote: DetailPart = {
    note:
      summerFloor === undefined
        ? 'A summer session counts with any registration beside a full-time spring or fall of the same year (Academic Code §3.6)'
        : `A summer session counts with ${summerFloor} or more registered credits (DGS Handbook §10.3.2), or with any registration beside a full-time spring or fall of the same year (Academic Code §3.6)`,
  };
  let status: Status;
  // The semesters are the fact; how they are counted is a note (DGS 2026-10-03).
  const parts: DetailPart[] = [];
  let satisfied: string[] = [];
  if (floor === undefined) {
    status = 'cannot_evaluate';
    parts.push(missingParamDetail('fulltime_credits_min'));
  } else if (fullTime.length > 0) {
    status = 'met';
    parts.push(`Full-time in ${fullTime.map((r) => termLabel(r.term)).join(', ')}`, { note: `Full-time means ${floor} or more registered credits in the semester (§2.1.2)` });
    if (fullTime.some((r) => r.term.season === 'summer')) parts.push(summerNote);
    satisfied = fullTime.map((r) => termLabel(r.term));
  } else if (summerFloor === undefined && records.some((r) => r.term.season === 'summer' && r.credits > 0)) {
    // A summer with registration that only the summer floor could count, and
    // no floor in the rules sheet: never a default (CLAUDE.md "Never guess").
    status = 'cannot_evaluate';
    parts.push(missingParamDetail('summer_fulltime_credits_min'), summerNote);
  } else {
    status = 'in_progress';
    // A summer session counts too (§3.3 "or for one summer session"): the
    // Academic Code (§3.6) treats a student who was full-time in the academic
    // year as full-time in the summer with any registration, and the DGS
    // Handbook (§10.3.2) a summer of six or more credits — the engine applies
    // both; the nine credits are "per semester" (policy review 2026-10-03).
    parts.push(
      'No full-time semester yet',
      { note: `A semester counts once the courses you entered for it add up to ${floor} credits (§2.1.2); if you were full-time on research, tick that semester under Your standing (Full-time terms)` },
      summerNote,
    );
    // A semester registered for (or ticked) that has not begun is named, not
    // counted (red-team RT-034, Q1; DGS 2026-12-11 — as RT-002 for the Ph.D.):
    // §3.3 asks for full-time status held. Only one that would count once it
    // begins: nine credits, a tick, or — for a summer — the summer floor or any
    // registration beside a full-time spring or fall of that year (§3.6).
    const ahead = records.filter((r) => {
      if (!r.notBegun || r.fullTime) return false;
      const registered = r.credits + (r.registeredAhead ?? 0);
      if (r.tickedAhead) return true;
      if (r.term.season !== 'summer') return registered >= floor;
      return (summerFloor !== undefined && registered >= summerFloor) || (registered > 0 && records.some((o) => o.term.year === r.term.year && o.term.season !== 'summer' && o.fullTime));
    });
    if (ahead.length > 0)
      parts.push(ahead.map((r) => (r.tickedAhead ? `${termLabel(r.term)}: ticked full-time, not begun yet` : `${registeredLead(r.term)}${formatCredits(r.credits + (r.registeredAhead ?? 0))} credits`)).join('. '), { note: 'A semester counts toward residence once it begins' });
  }
  const withdrawnOnly = records.filter((r) => r.withdrawnOnly).map((r) => termLabel(r.term));
  if (withdrawnOnly.length > 0) parts.push(`${withdrawnOnly.join(', ')}: every course withdrawn — not counted`, { note: 'If you were registered full-time at census, tick the semester under Full-time terms; if you withdrew from the University and returned, enter your readmission under Your standing (Academic Code §5.5); otherwise ask the DGS' });
  // Academic Code §4.1 (policy review 2026-10-03, P1-residency-enrollment-c5).
  const belowGraduate = graduateLevelParts(records, floor);
  if (belowGraduate.length > 0) {
    parts.push(...belowGraduate);
    if (status === 'met') status = 'needs_dgs_review';
  }
  return {
    id: 'ms.residency',
    group: BASIC_GROUP,
    title: 'One semester of full-time status (or one summer session)',
    status,
    ...joinedDetail(parts),
    ...(satisfied.length > 0 ? { satisfiedBy: satisfied } : {}),
    citation: { section: '§3.3', quote },
  };
}

/** Academic Code §6.1.4 (also DGS Handbook §3.19 and §3.21.1): "A student
 * attending summer session only must complete all requirements within seven
 * years." The Graduate School's number, so it lives here and not in the
 * rules sheet (README § A5b). */
export const SUMMER_ONLY_MS_TIME_LIMIT_YEARS = 7;

/** Does every Notre Dame term on the record fall in a summer session — the
 * attendance pattern of a student "attending summer session only" (policy
 * review 2026-10-04, P2-dh-3.21-3.24-3; DGS: "Apply suggested handling")?
 * The engine sees the pattern; whether the student is in that category is
 * the DGS's to confirm, so the time-limit line states the seven years and
 * never decides (it sent the record to the ADGS until 2026-12-19). The
 * program's own courses (origin 'nd' — prior Notre Dame coursework is
 * 'transfer') and any semester ticked full-time under Your standing. */
export function summerSessionOnly(ctx: Ctx): boolean {
  const terms = [...ctx.student.courses.filter((c) => c.origin === 'nd').map((c) => c.term), ...(ctx.student.fullTimeTermOverrides ?? [])];
  return terms.length > 0 && terms.every((t) => t.season === 'summer');
}

/** The seven years as the time-limit line says them. */
const SUMMER_ONLY_LIMIT = {
  years: SUMMER_ONLY_MS_TIME_LIMIT_YEARS,
  why: 'Every Notre Dame term on your record is a summer session',
  rule: 'a student attending summer session only has seven years (Academic Code §6.1.4)',
};

/** §3.3: "Failure to complete all requirements for the M.S. degree within
 * 5 years results in forfeiture of degree eligibility." A date line since
 * 2026-12-19 (DGS, rows 11–12 of the after-OCE review: what is not
 * course-relevant "can remain on the app to show the deadline, but no active
 * checking/monitoring are needed"): the date, what moved it, and what the
 * limit covers — §3.4's thesis or project, whose topic, readers, defense,
 * submission and report had rows, a question and date boxes of their own
 * until then. Nothing is read against it: no Complete, no Overdue, no
 * "Eligibility at risk", no question for the DGS about the seven years of a
 * summer-session-only student (Academic Code §6.1.4) — the line states them. */
export function msTimeLimitLine(ctx: Ctx): RequirementResult {
  const quote =
    'Failure to complete all requirements for the M.S. degree within 5 years results in forfeiture of degree eligibility.';
  const route = msRoute(ctx);
  const thesis: DetailPart[] = [
    { note: 'Thesis option: with your advisor’s approval you propose a thesis topic for the program’s approval (§3.4; Academic Code §6.1.7)' },
    { note: READERS_RULE },
    { note: 'Upon acceptance of the thesis by the thesis defense examination committee — your advisor and two readers — you must pass the oral thesis defense examination (§3.4); after a failed attempt, one retake if the program recommends it, by the end of the following semester (Academic Code §6.1.5)' },
    ...defenseConditionNotes(ctx),
    { note: 'After the defense, make the changes the committee asked for, then submit the final thesis electronically, in the Graduate School’s format, by the Graduate School calendar’s deadline for the graduation you want (Academic Code §6.1.8; CSE §3.4; DGS Handbook §3.21.3)' },
  ];
  const project: DetailPart[] = [{ note: 'Project option: the written project report and deliverables must be accepted and approved by your advisor (§3.4)' }];
  return timeLimitLine(ctx, {
    id: 'ms.timeLimit',
    group: DATES_GROUP,
    title:
      route === 'thesis'
        ? 'Thesis defended and submitted — all MSCSE requirements complete'
        : route === 'project'
          ? 'Project report accepted — all MSCSE requirements complete'
          : 'Thesis defended and submitted, or project report accepted — all MSCSE requirements complete',
    shortTitle: 'Time limit',
    yearsKey: 'ms_time_limit_years',
    section: '§3.3',
    quote,
    notes: [
      { note: 'The limit covers every requirement for the degree: the coursework, and the M.S. thesis or the M.S. project (§3.4; Academic Code §6.1.4)' },
      ...(route === 'project' ? project : route === 'thesis' ? thesis : [...project, ...thesis]),
      { note: 'Academic Code §6.1.5 expects the master’s examination — for CSE, the project report or the thesis defense — by the end of the term after your coursework' },
      { note: 'After the limit, talk to the DGS about an eligibility extension from the Graduate School' },
    ],
    // The Graduate School's seven years, when the record shows summer
    // sessions only — stated; the DGS confirms whether they apply (2026-10-04).
    ...(summerSessionOnly(ctx) ? { longer: SUMMER_ONLY_LIMIT } : {}),
  });
}

/** The MSCSE route the rows are built for: the student's choice, else the
 * one the record shows (inferMsOption), else undecided. */
function msRoute(ctx: Ctx): 'project' | 'thesis' | 'undecided' {
  const chosen = ctx.student.msOption ?? 'undecided';
  return chosen === 'undecided' ? (inferMsOption(ctx.student) ?? 'undecided') : chosen;
}

/** The thesis readers (CSE §3.4: "Such readers are selected from among the
 * Tenure and Tenure Track (TTT) faculty of the department. The appointment of
 * a non-TTT faculty member from CSE or a faculty member from outside the
 * department as a reader must have prior approval. The approval process must
 * be initiated by the research advisor and the student by submitting a
 * written request to the DGS. The research advisor may not be one of the two
 * official readers."; DGS Handbook §10.3.8: "The appointment of a reader from
 * outside the student's program must have the Graduate School's prior
 * approval."). A sentence on the time-limit line since 2026-12-19; until then
 * the page asked the student about the readers and sent a "no" or "not sure"
 * to the DGS (policy review 2026-10-04, P2-dh-10-19). */
const READERS_RULE =
  'Thesis readers come from the department’s tenured and tenure-track faculty, and your advisor may not be one of the two (§3.4): a non-TTT CSE reader or one from outside the department needs prior approval — you and your advisor send the DGS a written request — and a reader from outside the program needs the Graduate School’s prior approval too (DGS Handbook §10.3.8)';

/** Which §3.4 route the record itself shows (2026-09-12): a Master's project
 * course → project; thesis direction → thesis; both or neither → undefined.
 * The page pre-fills "Project or thesis option" from this and says so; the
 * student's own choice always wins. Courses only since 2026-12-19: the thesis
 * and project milestone dates are no longer entered or read. */
export function inferMsOption(student: Ctx['student']): 'project' | 'thesis' | undefined {
  // Only rows that can count toward this MSCSE are evidence (red-team RT-262,
  // 2026-12-10): Notre Dame's — a Notre Dame row, or one from an earlier
  // Notre Dame enrollment entered as a transfer row — passed or in progress.
  // A CSE 68901 graded W, F, U or V earns nothing, and another university's is
  // refused (§3.2, §5.2): neither says which route this program takes.
  const evidence = student.courses.filter(
    (c) => (c.origin === 'nd' || isNotreDameInstitution(c.institution)) && (isPassed(c.grade) || isInProgress(c.grade)),
  );
  const ids = new Set(evidence.map((c) => c.courseId.toUpperCase().replace(/\s+/g, ' ')));
  const project = ids.has('CSE 68902');
  const thesis = ids.has('CSE 68901');
  if (project && !thesis) return 'project';
  if (thesis && !project) return 'thesis';
  return undefined;
}
