// The "Next steps" a record calls for, read off the report and the record
// (DGS 2026-09-27, clarity proposal 1: "1 is fine"). Until then the import's
// outcome existed only as a four-second toast, "Needs your attention" listed
// credit thresholds nobody could act on today, and the one thing waiting —
// the review request — appeared only in the Approvals row at the end of the
// report. String building only, no DOM; report.ts renders the result under
// the dial and in the phone summary. Every "DGS" here is a bare token so the
// page's ADGS rewrite applies on the M.S. tab.
import { termLabel } from '../engine/term.ts';
import { hasBegun, semesterOf } from '../engine/requirements/context.ts';
import type { AuditReport, CourseLine, Student, Term } from '../engine/types.ts';
import { courseName } from '../data/external.ts';
import { plural } from './words.ts'; // the one plural (W9, 2026-10-22): this file had a copy

/** Each step's identity, the same from one render to the next whatever its
 * text says (DGS 2026-10-17: "after student completes each step, highlight
 * the next things to do"): a key that was on the list and is gone is a step
 * the student finished, and next-step.ts highlights the one after it. In the
 * order the steps are listed. */
export const STEP_KEYS = ['transcripts', 'standing.entry', 'standing.check', 'grades.update', 'earlier-degrees', 'transfer-term', 'coursework.degrees', 'review.send', 'advisor.faculty', 'dual-plan', 'advisor.name', 'advisor.tenure', 'advisor.approved', 'review.wait', 'transfer.send', 'qualifier.send', 'ms-candidacy', 'masters.send', 'incomplete', 'graduation', 'advisor-summary', 'simulation'] as const;
export type StepKey = (typeof STEP_KEYS)[number];

export interface NextStep {
  key: StepKey;
  /** Nothing to do on the page until someone else acts (the Graduate
   * School's approval, the DGS's answer) — never highlighted as the next
   * step. */
  waiting?: true;
  text: string;
  /** The place on the page where the step is done, as a fragment link. */
  href?: string;
  /** Requirement rows this step already says everything about — the
   * attention list leaves them out rather than list them twice. */
  covers?: string[];
}

export interface NextStepsInput {
  report: AuditReport;
  student: Student;
  /** Courses the DGS still has to act on — the review card's list, split
   * (DGS 2026-09-27): not in the course rules yet (the DGS enters them),
   * or listed as case by case (the DGS decides for this student). */
  review: { unlisted: number; caseByCase: number; /** Every course in it is earlier coursework (from before this program). */ earlierOnly?: boolean; /** How many of them the DGS's answer makes a transfer the credit transfer request submits (`decidesTransfer`). */ transfers?: number };
  /** Which requests to the Grad Admin the record has something for — one
   * button, one email and one step each since 2026-12-19
   * (request-items.ts `ready`; until then one "processing request" and
   * its item count). `transfer` is the number of courses still to submit —
   * not ticked as recorded; the closed-window question is asked only when
   * there is one (review of the fixes, 2026-10-29). Not given: none is ready. */
  requests?: GradAdminReady;
  /** The semester the student plans to graduate in, once it has begun —
   * §5.2's window for a transfer request has closed (`conferralWindow`). */
  transferWindowClosed?: Term;
  /** False while the student's first semester in a Notre Dame graduate
   * degree program is not complete (`firstSemesterComplete`): CSE §5.2, "A
   * request for credit transfer is considered only after a student has
   * completed one semester in a Notre Dame graduate degree program". The
   * steps then give the transfer row's timing (red-team RT-036, 2026-12-10).
   * Not given: said as before. */
  firstSemesterDone?: boolean;
  /** Courses waiting for the student's answer — which degrees they already
   * counted toward (UI review, 2026-10-08). */
  needsAnswer?: string[];
  /** How many of the student's transcripts these results are without (DGS
   * 2026-12-27; missing-transcripts.ts): the first step, because this box
   * floats over the report on a computer and can cover the line under the
   * score that names them. */
  missingTranscripts?: number;
  /** Simulation mode (DGS 2026-10-09: "no DGS request, grad admin request,
   * or advisor report should be possible"): true while the mode is on. The
   * steps that send something — the review request, the requests to the Grad
   * Admin, what follows the DGS's answer, the candidacy application, the advisor
   * summary — are folded into ONE "nothing is sent" step that carries the
   * union of their `covers`, so the attention list below reads the same. */
  simulation?: boolean;
}

export interface GradAdminReady {
  /** Transfer courses to submit (0: none). Before the first semester is
   * complete the request is not ready yet — its button is inactive (DGS
   * 2026-12-20) — and the step waits (`firstSemesterDone`). */
  transfer: number;
  /** The qualifier's course components are complete and not yet recorded. */
  qualifier: boolean;
  /** The MSCSE along the way, or the master's candidacy application. */
  masters: boolean;
}

/** How many requests are ready — the Grad Admin card's chip. */
export function readyRequestCount(r: GradAdminReady | undefined): number {
  return r === undefined ? 0 : (r.transfer > 0 ? 1 : 0) + (r.qualifier ? 1 : 0) + (r.masters ? 1 : 0);
}

/** The advisor summary's step — a constant so the simulation fold can tell
 * it apart (it is the one step without a place on the page). */
const ADVISOR_SUMMARY_STEP = 'Send the summary to your advisor whenever you like.';

/** The simulation's one step in place of every step that sends something
 * (D7): the first of them keeps its place in the list, the rest go, and the
 * union of their `covers` stays so attentionRows is unchanged. Nothing to
 * fold → the list as it is. */
function foldSentSteps(steps: NextStep[], dgs: { count: number; allCourses: boolean }, requestCount: number): NextStep[] {
  const sends = (s: NextStep): boolean => s.href === '#dgs-review' || s.href === '#grad-admin' || s.text === ADVISOR_SUMMARY_STEP;
  const first = steps.findIndex(sends);
  if (first < 0) return steps;
  const covers = [...new Set(steps.filter(sends).flatMap((s) => s.covers ?? []))];
  const before = dgs.count > 0 ? `${plural(dgs.count, dgs.allCourses ? 'course' : 'item')} before the DGS` : '';
  const toRecord = requestCount > 0 ? `${plural(requestCount, 'request')} before the Grad Admin` : '';
  const text =
    before && toRecord
      ? `In simulation mode nothing is sent: this plan would put ${before} and ${toRecord}.`
      : before || toRecord
        ? `In simulation mode nothing is sent: this plan would put ${before || toRecord}.`
        : 'In simulation mode nothing is sent — no request or summary goes out from a plan.';
  const href = dgs.count > 0 ? '#dgs-review' : requestCount > 0 ? '#grad-admin' : undefined;
  const folded: NextStep = { key: 'simulation', waiting: true, text, ...(href ? { href } : {}), ...(covers.length > 0 ? { covers } : {}) };
  return [...steps.slice(0, first), folded, ...steps.slice(first + 1).filter((s) => !sends(s))];
}

/** The review request's advisor item (shared.ts advisorReviewFlag): the
 * advisor step names it, so the count of other items leaves it out. */
export const ADVISOR_FLAG = /^(?:Thesis advisor|Advisor)’s faculty status:/;

/** Every scored requirement met outright — the moment the semester of
 * graduation is the next thing (the headline's own count). */
export function allRequirementsMet(report: AuditReport): boolean {
  return report.summary.scored > 0 && report.summary.met === report.summary.scored;
}

/** Academic Code §3.7 and DGS Handbook §3.23.1, as a step. */
export const GRADUATION_SEMESTER_STEP =
  'Register for at least one credit hour (a zero-credit course in a summer session) and complete ND Roll Call in the semester you graduate (Academic Code §3.7; DGS Handbook §3.23.1).';

/** What the Graduate School checks in the semester of graduation, which no
 * row shows (policy review 2026-10-03, P1-residency-enrollment-c6). Academic
 * Code §3.7: "Degree students must register and complete the ND Roll Call
 * process during the semester in which they plan to graduate; this includes
 * the summer session." DGS Handbook §3.23.1: "at least one credit hour during
 * the semester of graduation (or for a zero-credit course, during the summer
 * session)". With the semester named (2026-10-04, P2-dh-3.21-3.24-24): no
 * course of at least one credit entered for it is a step at any time;
 * registered, the Roll Call reminder once everything is met. An I in that
 * semester comes first (P3-dh-3.1-3.13-3; DGS Handbook §3.23.1): no "you are
 * registered for it" as if the student were clear. Next steps draw these, and
 * the advisor summary's to-do says them in the first person (red-team RT-312:
 * "The emails follow the page", DECISIONS 2026-10-07). */
export function graduationSemesterSteps(report: AuditReport): { key: 'incomplete' | 'graduation'; text: string }[] {
  const g = report.graduation;
  const gradIncompletes = g?.incompletes ?? [];
  const out: { key: 'incomplete' | 'graduation'; text: string }[] = [];
  if (g !== undefined && gradIncompletes.length > 0)
    out.push({ key: 'incomplete', text: `Have the I in ${gradIncompletes.join(', ')} made final before your degree is conferred — the Graduate School confers it only with no I grades in ${termLabel(g.term)}, the semester you graduate; otherwise move your graduation semester (DGS Handbook §3.23.1).` });
  if (g !== undefined && !g.registered)
    out.push({ key: 'graduation', text: `Register for at least one credit hour in ${termLabel(g.term)}${g.term.season === 'summer' ? ' (a zero-credit course is enough in a summer session)' : ''} and complete ND Roll Call — the Graduate School confers your degree only then (Academic Code §3.7; DGS Handbook §3.23.1).` });
  // With no semester named, the general reminder is the MSCSE's only (DGS
  // 2026-12-19): a Ph.D. record reads all-met once its coursework is — the
  // exam and the dissertation are dates now, not checks — which is years
  // before graduation, so its reminder waits for the semester to be entered.
  else if (allRequirementsMet(report) && gradIncompletes.length === 0 && (g !== undefined || report.program !== 'phd'))
    out.push({ key: 'graduation', text: g !== undefined ? `Complete ND Roll Call in ${termLabel(g.term)}, the semester you graduate — you are registered for it (Academic Code §3.7).` : GRADUATION_SEMESTER_STEP });
  return out;
}

/** The reason after "not counted — ", cut at the first semicolon: the line's
 * own words, never re-summarised. */
function reasonOf(line: CourseLine): string {
  // Up to the first semicolon outside brackets — "(Academic Code §2.3; CSE
  // §4.2)" stays whole (review of the fixes, 2026-10-29).
  const m = /^not counted(?: yet)? — ((?:[^;()]|\([^()]*\))+)/.exec(line.text);
  return m ? m[1]!.trim() : 'see its line';
}

/** "Your coursework: 5 courses count now, 1 is in progress, 4 are waiting for
 * the DGS (…), 1 does not count (…)." — from the course lines' marks. */
export function courseworkSentence(report: AuditReport, needsAnswer: readonly string[], todayIso: string): string | undefined {
  const lines = report.courseLines;
  if (lines.length === 0) return undefined;
  const by = (mark: CourseLine['mark']) => lines.filter((l) => l.mark === mark);
  const parts: string[] = [];
  const counts = by('counts').length;
  if (counts > 0) parts.push(`${plural(counts, 'course')} count${counts === 1 ? 's' : ''} now`);
  // A course registered for a later semester has not begun, so it is not “in
  // progress” here either, as on the cards (DGS 2026-12-24).
  const coming = by('in_progress');
  const later = coming.filter((l) => !hasBegun(l.term, todayIso));
  const inProgress = coming.length - later.length;
  if (inProgress > 0) parts.push(`${inProgress} ${inProgress === 1 ? 'is' : 'are'} in progress`);
  if (later.length > 0) parts.push(`${later.length} ${later.length === 1 ? 'is' : 'are'} registered for ${semesterOf(later.map((l) => l.term))}`);
  // A pending course that waits for the student's answer says so (UI review,
  // 2026-10-08: "waiting for the DGS" left the student waiting).
  const pendingAll = by('pending');
  // A "not counted yet — …" line always waits on the student's own input.
  const waitsOnStudent = (l: CourseLine): boolean => needsAnswer.includes(l.courseId) || /^not counted yet/.test(l.text);
  const yours = pendingAll.filter(waitsOnStudent);
  const pending = pendingAll.filter((l) => !waitsOnStudent(l));
  if (yours.length > 0) parts.push(`${yours.length} need${yours.length === 1 ? 's' : ''} your answer (${yours.map((l) => courseName(l)).join(', ')})`);
  // A dual-degree course whose only wait is the plan of study waits for the
  // Graduate School, as its own line says (red-team RT-173, 2026-12-10).
  const forDgs = pending.filter((l) => l.planOnly !== true);
  const forGraduateSchool = pending.filter((l) => l.planOnly === true);
  if (forDgs.length > 0) parts.push(`${forDgs.length} ${forDgs.length === 1 ? 'is' : 'are'} waiting for the DGS (${forDgs.map((l) => courseName(l)).join(', ')})`);
  if (forGraduateSchool.length > 0) parts.push(`${forGraduateSchool.length} ${forGraduateSchool.length === 1 ? 'is' : 'are'} waiting for the Graduate School (${forGraduateSchool.map((l) => courseName(l)).join(', ')})`);
  const excluded = by('excluded');
  if (excluded.length > 0) {
    // Up to three with their reasons; more than that, the ids alone.
    const what = excluded.length <= 3 ? excluded.map((l) => `${courseName(l)} — ${reasonOf(l)}`).join('; ') : `${excluded.map((l) => courseName(l)).join(', ')} — each line says why`;
    parts.push(`${excluded.length} ${excluded.length === 1 ? 'does' : 'do'} not count (${what})`);
  }
  return `Your coursework: ${parts.join(', ')}.`;
}

/** The steps, each only when it applies, in the order a student takes them. */
/** Only earlier coursework waits for the DGS, and the earlier degrees are not
 * answered yet: the answer comes first and can change the list (UI review,
 * 2026-10-08), so no review step is drawn — Next steps and the advisor
 * summary (red-team RT-185) both ask it here. The advisor has its own step
 * since P4-phd-6, so a "no" there no longer skips the wait (round 5, item 26). */
export function waitsForEarlierDegrees(report: AuditReport, student: Student, earlierOnly: boolean | undefined): boolean {
  const advisorToDgs = report.requirements.find((r) => r.id === 'shared.advisor')?.status === 'needs_dgs_review';
  const otherItems = (report.reviewFlags ?? []).filter((f) => !(advisorToDgs && ADVISOR_FLAG.test(f))).length;
  return student.background === undefined && earlierOnly === true && otherItems === 0;
}

export function nextSteps(input: NextStepsInput): NextStep[] {
  const { report, student, review } = input;
  const requests: GradAdminReady = input.requests ?? { transfer: 0, qualifier: false, masters: false };
  const steps: NextStep[] = [];
  const hasCourses = student.courses.length > 0;
  // 0. The student went on without a transcript the results need.
  const missing = input.missingTranscripts ?? 0;
  if (missing > 0)
    steps.push({ key: 'transcripts', href: '#transcripts', text: missing === 1 ? 'Import your missing transcript — its courses are not in these results.' : `Import your ${missing} missing transcripts — their courses are not in these results.` });
  // 1. What the transcript set and the student has not yet confirmed.
  const settings: string[] = [];
  // A Ph.D. student who finished the Notre Dame MSCSE first: the term read is
  // the MSCSE's, and the step names the action (UI review, 2026-10-08).
  const inferred = student.entryTermInferred;
  const earlierGraduate = (student.background ?? student.backgroundDraft)?.graduate;
  const heldMscseReading = student.program === 'phd' && inferred !== undefined && inferred.how !== 'assumed' && !/admit-term|admission/.test(inferred.how) && (earlierGraduate === 'nd-mscse' || earlierGraduate === 'nd-4plus1');
  // A move into CSE from an UNFINISHED program in another Notre Dame
  // department (UI review item 11; DGS 2026-10-09: option (b)): the term read
  // is the first CSE term; the transfer keeps the earlier program's clock, so
  // the step names its first term, read from the transcript.
  const earlierBackground = student.background ?? student.backgroundDraft;
  const unfinishedOther = inferred?.alternative?.otherProgram === true && earlierBackground?.graduate === 'nd-other' && earlierBackground.finished === false;
  // Only readings the page can confirm go in the check step (blue-team review
  // 2026-10-17, U4): a fresh record's entry term is ASSUMED (state.ts), not
  // read, and the card offers no "Looks right" for it — so it is its own
  // "set it" step; a bachelor's known only to be BEFORE a term (the standalone
  // master's, DGS 2026-09-20) has nothing to confirm, and its "Set the exact
  // semester" is optional; a Ph.D. reading whose "Looks right" waits for the
  // earlier-degrees answer (app.ts, UI review 2026-10-08) is said to wait.
  let entryWithheld = false;
  // …and the term a degree awarded mid-record suggests, when the transcript shows one (red-team RT-297).
  if (heldMscseReading) steps.push({ key: 'standing.entry', text: `Set the semester you entered the Ph.D. (Your standing) — ${termLabel(student.entryTerm)}, read from your transcript, is your MSCSE’s first semester${inferred?.alternative ? `; your transcript suggests ${termLabel(inferred.alternative.term)}` : ''}.`, href: '#standing' });
  else if (unfinishedOther && inferred?.alternative) steps.push({ key: 'standing.entry', text: `Set the semester you entered your earlier Notre Dame program (Your standing) — ${termLabel(student.entryTerm)}, read from your transcript, is your first CSE semester; a move from an unfinished program keeps that program’s clock, and your transcript shows ${termLabel(inferred.alternative.term)} (DGS Handbook §3.15).`, href: '#standing' });
  else if (inferred?.how === 'assumed') steps.push({ key: 'standing.entry', text: `Set the semester you entered the program under Your standing — ${termLabel(student.entryTerm)} is only assumed.`, href: '#standing' });
  else if (inferred) {
    // The same condition app.ts puts on the entry term's "Looks right".
    if (student.program === 'phd' && student.background === undefined && !/admit-term|admission/.test(inferred.how)) entryWithheld = true;
    else settings.push(`first semester ${termLabel(student.entryTerm)}`);
  }
  if (student.bachelorsAwardedInferred && student.bachelorsAwarded && !student.bachelorsAwardedInferred.before) settings.push(`bachelor’s degree ${termLabel(student.bachelorsAwarded)}`);
  if (settings.length > 0) steps.push({ key: 'standing.check', text: `Check what your transcript set — ${settings.join(', ')} (Your standing)${entryWithheld ? ' — the entry term is checked after you answer the earlier-degrees questions' : ''}.`, href: '#standing' });
  // Courses still "In progress" in a semester that has ended (blue-team
  // review 2026-10-17, U21): the engine's warning (allocate.ts
  // staleInProgressSentence), as ONE step with its place on the page — the
  // Transcripts card's "Import again", which next-step.ts rings, or the
  // course's own grade under Coursework. In simulation mode the imports are
  // inert (DGS 2026-10-09), and a group with no Notre Dame course has no
  // transcript to import again: the grade path alone, linked to Coursework.
  const stale = report.staleInProgress ?? [];
  if (stale.length > 0) {
    const ids = stale.flatMap((g) => g.courseIds);
    const terms = stale.map((g) => termLabel(g.term));
    const one = ids.length === 1;
    const importAgain = !input.simulation && stale.some((g) => g.nd);
    const fix = `set ${one ? 'its' : 'each course’s'} grade under Coursework`;
    steps.push({
      key: 'grades.update',
      text: `${terms.length === 1 ? terms[0] : `${terms.slice(0, -1).join(', ')} and ${terms[terms.length - 1]}`} ${terms.length === 1 ? 'has' : 'have'} ended and ${ids.join(', ')} still ${one ? 'reads' : 'read'} In progress — ${importAgain ? `import your updated Notre Dame transcript (Import again, in the Transcripts card) or ${fix}` : fix}.`,
      href: importAgain ? '#transcripts' : '#coursework',
    });
  }
  // The earlier-degrees questions are answered in the opening dialog since
  // DGS 2026-12-08; a record without an answer (a file loaded, an answer a
  // question added since left incomplete) is asked them from the Transcripts
  // card's "Answer".
  if (student.background === undefined)
    steps.push({
      key: 'earlier-degrees',
      text: 'Answer the questions about your earlier degrees — “Answer” in the Transcripts card. They decide which earlier transcripts to add and how §5.2 applies to them.',
      href: '#earlier-degrees',
      // While the review holds only earlier coursework, the transfer and
      // approvals rows wait on this answer too (UI review, 2026-10-08).
      ...(review.earlierOnly ? { covers: ['shared.approvals', 'phd.transfer', 'ms.transfer'] } : {}),
    });
  // A move from the unfinished MSCSE with its semester not entered (red-team
  // RT-134, 2026-12-10): the §4.4 qualifier clocks and the first-year seminars
  // count from the MSCSE start until it is (audit.ts `qualifierEntry`). A
  // step to take, not a requirement the record fails: no row's status moves.
  if (student.program === 'phd' && student.background?.graduate === 'nd-mscse-transfer' && student.background.transferredTerm === undefined)
    steps.push({
      key: 'transfer-term',
      text: 'Enter the semester you transferred into the Ph.D. — “Change” beside your earlier degrees in the Transcripts card. Until you do, the §4.4 qualifier clocks and the first-year seminars count from the semester you started the MSCSE.',
      href: '#earlier-degrees',
    });
  // The courses waiting for the student's own answer (UI review, 2026-10-08;
  // a missing input stays on the list, DGS 2026-09-27).
  const asked = input.needsAnswer ?? [];
  if (asked.length > 0) {
    const ids = asked.length === 1 ? asked[0]! : `${asked.slice(0, -1).join(', ')} and ${asked[asked.length - 1]!}`;
    steps.push({ key: 'coursework.degrees', text: `Say which degrees ${ids} already counted toward — next to ${asked.length === 1 ? 'the course' : 'each course'} under Coursework; if you are not sure, ask the DGS.`, href: '#coursework' });
  }
  // 2. The decisions the DGS has to make — the courses, two kinds (DGS
  // 2026-09-27); since policy review round 3 (P3-cse-1-2-2, DGS 2026-10-06)
  // also an advisor whose faculty status needs the DGS's approval and the
  // review request's other items (report.reviewFlags: a readmission, a
  // medical leave inside the residency run …). Said as one step, so "Send the review
  // request" is never on the list twice. Courses alone keep the 2026-09-27
  // sentences.
  const reviewCount = review.unlisted + review.caseByCase;
  const advisor = report.requirements.find((r) => r.id === 'shared.advisor');
  const thesis = report.program === 'mscse';
  const advisorToDgs = advisor?.status === 'needs_dgs_review';
  const otherItems = (report.reviewFlags ?? []).filter((f) => !(advisorToDgs && ADVISOR_FLAG.test(f))).length;
  // Only earlier coursework, before the earlier degrees are answered: the
  // answer comes first and can change the list (UI review, 2026-10-08) — the
  // "Answer the questions" step is already above.
  // The advisor has its own step since P4-phd-6, so a "no" there no longer
  // skips the wait (round 5, item 26; DGS 2026-10-14).
  const waitsForEarlier = waitsForEarlierDegrees(report, student, review.earlierOnly);
  if ((reviewCount > 0 || otherItems > 0) && !waitsForEarlier) {
    let text: string;
    if (otherItems === 0)
      text =
        review.unlisted > 0 && review.caseByCase > 0
          ? `Send the review request: ${plural(review.unlisted, 'course')} ${review.unlisted === 1 ? 'is' : 'are'} not in the course rules yet, and ${review.caseByCase} need${review.caseByCase === 1 ? 's' : ''} the DGS’s approval for you.`
          : review.unlisted > 0
            ? `Send the review request for ${plural(review.unlisted, 'course')} not in the course rules yet — the DGS enters ${review.unlisted === 1 ? 'it' : 'them'}.`
            : `Send the review request for ${plural(review.caseByCase, 'course')} that need${review.caseByCase === 1 ? 's' : ''} the DGS’s approval for you.`;
    else {
      const parts = [
        ...(review.unlisted > 0 ? [`${plural(review.unlisted, 'course')} ${review.unlisted === 1 ? 'is' : 'are'} not in the course rules yet`] : []),
        ...(review.caseByCase > 0 ? [`${plural(review.caseByCase, 'course')} need${review.caseByCase === 1 ? 's' : ''} the DGS’s approval for you`] : []),
      ];
      parts.push(`${otherItems} ${parts.length > 0 ? 'other ' : ''}item${otherItems === 1 ? ' needs' : 's need'} the DGS’s decision`);
      text = `Send the review request: ${parts.length === 1 ? parts[0] : `${parts.slice(0, -1).join(', ')}, and ${parts[parts.length - 1]}`}.`;
    }
    // The transfer and approvals rows are this step's only while it carries
    // courses.
    const covers = reviewCount > 0 ? ['phd.transfer', 'ms.transfer', 'shared.approvals'] : [];
    steps.push({ key: 'review.send', text, href: '#dgs-review', ...(covers.length > 0 ? { covers } : {}) });
  }
  // An advisor who is not tenured or tenure-track CSE faculty: the card's two
  // cases, each with its own remedy (policy review round 4, P4-phd-6; DGS
  // 2026-10-12: "apply the suggested handling"). The answer "no" cannot tell
  // them apart, so the step gives both: tenured or tenure-track in another
  // Notre Dame department → the DGS's approval, through the review request
  // (§2.3); not tenured or tenure-track → a tenured or tenure-track
  // co-advisor, with no exception (department policy of 2026-10-07). It used
  // to be one review-request step for both, the wrong remedy for the second.
  if (advisorToDgs)
    steps.push({
      key: 'advisor.faculty',
      text: `Your ${thesis ? 'thesis ' : ''}advisor is not tenured or tenure-track CSE faculty (or you are not sure): if they are tenured or tenure-track in another Notre Dame department, ${input.simulation ? 'the DGS approves them' : 'send the review request for the DGS’s approval'}; if not, add a tenured or tenure-track co-advisor under Milestones (§2.3; department policy).`,
      href: '#milestones',
      covers: ['shared.advisor'],
    });
  // The dual-degree plan of study (P3-dh-front-1-2-2; DGS Handbook §2.9): the
  // Graduate School approves it, and the tick under Approvals records it.
  const dualWaiting = report.requirements.some((r) => r.id === 'shared.approvals' && (r.detailParts ?? []).some((p) => typeof p === 'object' && 'lead' in p && /^Waiting for the Graduate School’s approval of your dual-degree plan of study/.test(p.lead)));
  if (dualWaiting) steps.push({ key: 'dual-plan', waiting: true, text: 'Once the Graduate School approves your dual-degree plan of study, tick it under Approvals you already have (DGS Handbook §2.9).', href: '#milestones' });
  // 3. The advisor, and the plan-of-study box — neither waits for the DGS.
  // The step says what the advisor card says (P3-cse-1-2-2): no advisor on
  // file → enter the name; a name on file but the faculty-status question
  // unanswered → answer it (since 2026-10-04 the card is not met then either,
  // and "Enter your advisor’s name" told a student who had done so to do it
  // again); a status the DGS must approve → its own step above (P4-phd-6).
  if (advisor?.status === 'unmet') steps.push({ key: 'advisor.name', text: 'Enter your advisor’s name under Milestones.', href: '#milestones', covers: ['shared.advisor'] });
  else if (advisor?.status === 'cannot_evaluate')
    steps.push({ key: 'advisor.tenure', text: `Answer under Milestones whether your ${thesis ? 'thesis ' : ''}advisor is tenured or tenure-track CSE faculty (§2.3).`, href: '#milestones', covers: ['shared.advisor'] });
  if (hasCourses && !student.attestations.advisorApprovedPlan) steps.push({ key: 'advisor.approved', text: 'Confirm your advisor approved your coursework and tick the box under Approvals.', href: '#milestones' });
  // 4. After the DGS answers; and what the Grad Admin can already record.
  const approvals = report.requirements.find((r) => r.id === 'shared.approvals');
  // Once the semester of graduation has begun, the steps ask what the request,
  // the card, the warning and the email ask (credit-transfer review
  // 2026-10-28, #73; P4-transfer-1) — when the request they point to carries a
  // transfer: one the DGS is still deciding, or one to submit now (review of
  // the fixes, 2026-10-29).
  const askWindow = (term: Term | undefined): string | undefined =>
    term === undefined ? undefined : `it asks the Grad Admin whether your transfer request went to the Graduate School before ${termLabel(term)}; if it did not, ask the DGS.`;
  const reviewWindow = (input.review.transfers ?? 0) > 0 ? askWindow(input.transferWindowClosed) : undefined;
  // …and before the first semester is complete, the opening side of the
  // window: the steps say what the transfer row says (red-team RT-036). The
  // closing side, once the semester of graduation has begun, comes first.
  const beforeFirstSemester = input.firstSemesterDone === false;
  const FIRST_SEMESTER = 'once your first semester is complete — the Graduate School considers a transfer request only then (§5.2).';
  if (!waitsForEarlier && (approvals?.status === 'needs_dgs_review' || reviewCount > 0))
    steps.push({
      key: 'review.wait',
      waiting: true,
      // With no transfer among the courses, an approval may open nothing to
      // send — or the qualifier's request, a master's one: a request is named
      // only as the page asks for it (red-team RT-040). With one, it is the
      // credit transfer request (one request per errand since 2026-12-19).
      text: `When the DGS answers, come back to this page — it reads the latest course rules — and tick the box next to each course approved for you; then send ${
        (input.review.transfers ?? 0) === 0
          ? 'any request the Grad Admin card shows as ready.'
          : `the credit transfer request${reviewWindow !== undefined ? ` — ${reviewWindow}` : beforeFirstSemester ? ` ${FIRST_SEMESTER}` : ', and the Grad Admin submits it to the Graduate School.'}`
      }`,
      href: '#grad-admin',
      covers: ['shared.approvals'],
    });
  // One step per request to the Grad Admin that is ready (DGS 2026-12-19) —
  // until then one "Send the processing request (N items)".
  // The credit transfer (§5.2).
  const transferWindow = requests.transfer > 0 ? askWindow(report.transferRequestWindowClosed) : undefined;
  if (requests.transfer > 0) {
    const courses = plural(requests.transfer, 'course');
    steps.push(
      transferWindow !== undefined
        ? { key: 'transfer.send', text: `Send the credit transfer request (${courses}) — ${transferWindow}`, href: '#grad-admin' }
        : beforeFirstSemester
          ? // Nothing to send yet: the step says when it is considered (RT-036).
            { key: 'transfer.send', waiting: true, text: `Send the credit transfer request (${courses}) ${FIRST_SEMESTER}`, href: '#grad-admin' }
          : { key: 'transfer.send', text: `Send the credit transfer request (${courses}) — the Grad Admin submits it to the Graduate School.`, href: '#grad-admin' },
    );
  }
  // The qualifier's completion (§4.4): "When the student has completed the
  // qualifier course requirement, they must notify the CSE DGS office by
  // filing the appropriate form."
  if (requests.qualifier) steps.push({ key: 'qualifier.send', text: 'Ask the Grad Admin to record your qualifier’s completed course components (§4.4).', href: '#grad-admin' });
  // The master's candidacy application, once its conditions are in hand
  // (Academic Code §6.1.6 — policy review 2026-10-04, P2-dh-front-1-2-2).
  const applicationOpen = report.requirements.some((r) => r.id === 'shared.msCandidacy' && r.status === 'unmet');
  if (applicationOpen)
    steps.push({
      key: 'ms-candidacy',
      text: `Ask the Grad Admin to submit your Application for Admission to Master’s Degree Candidacy by the Graduate School calendar’s deadline for the semester you graduate in — send the ${report.program === 'phd' ? 'MSCSE along the way request' : 'master’s candidacy application request'} (Academic Code §6.1.6).`,
      href: '#grad-admin',
      covers: ['shared.msCandidacy'],
    });
  // …and the MSCSE along the way with its application already dated: the
  // award itself is still the Grad Admin's to process (§4.5).
  else if (requests.masters) steps.push({ key: 'masters.send', text: 'Send the MSCSE along the way request — the Grad Admin processes the award (§4.5).', href: '#grad-admin' });
  // 5. The semester of graduation (graduationSemesterSteps, above).
  steps.push(...graduationSemesterSteps(report));
  // 6. The advisor summary, any time.
  if (hasCourses) steps.push({ key: 'advisor-summary', text: ADVISOR_SUMMARY_STEP });
  // Simulation mode (D7): the sending steps become one "nothing is sent"
  // step naming what the plan would put before the DGS (the review card's
  // courses, plus the advisor and the other items when there are any) and
  // before the Grad Admin (how many requests are ready).
  if (input.simulation) return foldSentSteps(steps, { count: reviewCount + (advisorToDgs ? 1 : 0) + otherItems, allCourses: !advisorToDgs && otherItems === 0 }, readyRequestCount(requests));
  return steps;
}

/** The nearest deadline still ahead, as its own chip label — for the "nothing
 * to do right now" state. */
export function nearestDeadline(report: AuditReport): string | undefined {
  const ahead = report.requirements
    .filter((r) => r.deadline && (r.deadline.state === 'upcoming' || r.deadline.state === 'due_soon'))
    .sort((a, b) => (a.deadline!.date < b.deadline!.date ? -1 : 1));
  const first = ahead[0];
  return first ? `${first.shortTitle ?? first.title}: ${first.deadline!.label}` : undefined;
}
