// What the page reads of the requests a student sends, at every render: each
// course's line on the "Ask the DGS to review" card, which requests to the
// Grad Admin are ready, what each asks for, and when a waiting button opens.
// Read by the two request cards (request-cards.ts), Next steps and the counts.
// Pure: no DOM.
//
// The emails themselves — their numbered actions, their tables, both clipboard
// flavours — are built from the same record only when a request's button is
// clicked (request-emails.ts). Until 2026-12-24 every render built up to three
// whole emails for a student who copies one now and then (DGS: "make the app
// and the course site more lightweight"). So nothing here may import
// grad-admin-request.ts, review-request.ts or email-html.ts. What each request
// is for, and the DGS's rulings on them, are told at the top of
// grad-admin-request.ts.
import { courseName, hasNoCourseId } from '../data/external.ts';
import type { Rules } from '../data/types.ts';
import { classify, decidedCaseByCase, firstSemesterComplete, type ClassifiedCourse } from '../engine/allocate.ts';
import { lumpCoverOf } from '../engine/nd-lump.ts';
import { formatCredits } from '../engine/credits.ts';
import { countWord } from '../engine/requirements/context.ts';
import type { PendingDgsReview } from '../engine/review.ts';
import { addDaysIso, compareTerm, endOfTerm, normalizeEntryTerm, termLabel } from '../engine/term.ts';
import { transferKey, transferRecordedFor } from '../engine/transfer-recorded.ts';
import type { AuditReport, CourseEntry, Student, Term } from '../engine/types.ts';
import { withoutCitations } from './citations.ts';
import { sourceOf } from './provenance.ts';
import { requestGradeCell } from './transfer-grade.ts';
import { firstPerson, fullerTitle, msLimitPassedClause } from './words.ts';

// ---------- the review request's card ----------

/** One course's line on the "Ask the DGS to review" card (request-cards.ts):
 * its number, then its title (the title this request prints for it,
 * `fullerTitle`, as `reviewRequestCourses` reads it), so courses whose
 * transcript prints no number, each "N/A", are told apart by their titles
 * (DGS 2026-12-07: "When course numbers are empty, the card of 'Ask DGS' looks
 * weird. Can you list both course number and title?"); then where it was
 * taken and why it waits. "— no title entered" (blue-team review 2026-10-17,
 * U14) stays for a Notre Dame course with no title to show. */
export function reviewCardLine(p: PendingDgsReview, where: string | undefined): { courseId: string; title?: string; rest: string } {
  const title = fullerTitle(p.course.entry.title, p.course.rule?.title ?? p.course.external?.title)?.trim() || undefined;
  const noTitle = p.kind === 'nd' && title === undefined;
  const rest = `${where ? ` (${where})` : ''} — ${p.reason}${noTitle ? ' — no title entered' : ''}`;
  // A course with no number is named by its title alone (DGS 2026-12-07:
  // "listed with the titles instead of course numbers if the course numbers
  // are 'N/A'"), in the number's place.
  if (hasNoCourseId(p.course.entry.courseId) && title !== undefined) return { courseId: courseName({ courseId: p.course.entry.courseId, title }), rest };
  return { courseId: p.course.entry.courseId, ...(title !== undefined ? { title } : {}), rest };
}

/** The review request's notes that are not about one course: the audit's
 * review flags (a 4+1 with many undergraduate graduate-level courses counted,
 * 2026-09-12; a full-time semester without three graduate-level credits,
 * Academic Code §4.1, 2026-10-03 — whose warning says it is in this request)
 * and the checks on a `yes` the DGS may not have meant (2026-10-04,
 * P1-sheet-48 / -c2). Read from the report, so the page and the request say
 * the same. */
export function reviewNotes(report: AuditReport): string[] {
  return [...(report.reviewFlags ?? []), ...(report.staffChecks ?? [])];
}

// ---------- the requests to the Grad Admin ----------

/** The three errands, one request each (DGS 2026-12-19). */
export type GradAdminRequestKind = 'transfer' | 'qualifier' | 'masters';
export const GRAD_ADMIN_REQUEST_KINDS: readonly GradAdminRequestKind[] = ['transfer', 'qualifier', 'masters'];

/** A request's button on a card: which request it opens, the name the copy
 * window gives it, and the button's own data-key (focus returns there). */
export interface RequestButton {
  kind: 'review' | GradAdminRequestKind;
  what: string;
  key: string;
}

export interface ProcessingTransfer {
  courseId: string;
  institution?: string;
  title?: string;
  credits: number;
  ndCredits?: number;
  grade: string;
  termText: string;
  /** `pre-approved`: ruled transferable in the ExternalCourses tab — to be
   * processed; `approved`: the student attests the DGS + Graduate School
   * approval — to be checked against the record. */
  state: 'pre-approved' | 'approved';
  /** The part of the course that transfers, when it is less than the whole:
   * what the §5.2 cap admits (P3-prior-programs-5) — or another cap, `cutBy`. */
  cappedCredits?: number;
  /** The cap that cut the course when it is not §5.2's — the course's own
   * reason, e.g. "over the 9-credit non-CSE cap (§4.2)": only the credits it
   * admits transfer (DGS 2026-10-27, superseding round 5's transfer-1). */
  cutBy?: string;
  /** `cutBy` is a limit missing from the rules sheet: the course cannot be
   * checked yet — not submitted, and not "over" anything. */
  cutUnknown?: true;
  /** The record row's key for the "recorded" tick (transfer-recorded.ts),
   * taken from the row itself: the title shown here may be the fuller sheet
   * title, so re-finding the row by it could miss it (red-team RT-046). */
  key: string;
  /** The student ticked this transfer as recorded by the Grad Admin
   * (transfer-recorded.ts; credit-transfer review 2026-10-28, #31): it goes
   * along for the record, not as an action. */
  recorded?: true;
  /** Where the row came from (src/ui/provenance.ts; DGS 2026-10-11, item 6). */
  source: string;
  /** Read from a transcript marked unofficial: not for official processing
   * until the official transcript reaches the Graduate School (DGS 2026-10-16). */
  unofficial?: true;
}

/** What the page reads of the three requests at every render: the card, Next
 * steps, the counts, the transfer tick. What only the emails print — the
 * actions, the evidence and its courses — is added when one is built
 * (grad-admin-request.ts ProcessingItems). */
export interface RequestItems {
  transfers: ProcessingTransfer[];
  /** Decided courses the §5.2 cap has no room for: not submitted — the
   * allocator fills the cap in term order, which is not a DGS ruling, so the
   * request says which ones and that the DGS may choose (P3-prior-programs-5). */
  transfersOverCap: ProcessingTransfer[];
  transferCap?: number;
  /** The MSCSE along the way is met and the student asked for it (DGS
   * 2026-10-11, question 3a: option (b)). */
  msAlongTheWay: boolean;
  /** The qualifier's course components are complete and the student has not
   * entered the date it was recorded (§4.4; P3-cse-4a-3, DGS 2026-10-07). */
  qualifierFormDue: boolean;
  /** The master's candidacy application is open (2026-10-04): the row
   * `shared.msCandidacy` shows and is not dated. */
  msCandidacyDue: boolean;
  /** Which requests the record has something for — a button is active only
   * then. The things only the student's request starts (the major events of
   * DGS 2026-10-15, less the doctoral candidacy application, which left the
   * app on 2026-12-19): transfer credit to submit (§5.2: "A student should
   * send the credit transfer request to the Grad Admin"), the qualifier's
   * completion to record (§4.4: "they must notify the CSE DGS office by
   * filing the appropriate form"), and the master's degree — the MSCSE along
   * the way (§3.1, §4.5) or the Application for Admission to Master's Degree
   * Candidacy (Academic Code §6.1.6). Each switches off when the student
   * records its outcome: the transfer tick, the recorded date, the
   * application's date. A milestone date or a met requirement never makes
   * one, and is in no request any more. The credit transfer also waits for
   * the first semester (`firstSemester` below; DGS 2026-12-20). */
  ready: Record<GradAdminRequestKind, boolean>;
  /** Set while the student's first semester in the program is not complete
   * on the date given (allocate.ts `firstSemesterComplete`: the entry term
   * has not ended and no finished earlier Notre Dame graduate program meets
   * it — DGS 2026-10-06): that semester, and the day the credit transfer
   * button is active by, the day after the term's end. Meanwhile the
   * credit transfer request is not ready, whatever its lines list (DGS
   * 2026-12-20: "Do not enable the credit transfer request button until
   * then"). Not set when no date is given. */
  firstSemester?: { term: Term; opens: string };
  /** The card's lines under each button — one per thing the request asks
   * for; under the transfer button also the over-cap courses, which are
   * shown, never submitted. */
  lines: Record<GradAdminRequestKind, string[]>;
  /** How many requests are ready — the card's chip. */
  count: number;
}

/** What the caps admitted of this registration (report.transferCredits) —
 * by its row in the record, so two sections of one course in one term each
 * read their own part (credit-transfer review 2026-10-28, #20). */
export function capFor(report: AuditReport, student: Student, c: CourseEntry): NonNullable<AuditReport['transferCredits']>[number] | undefined {
  const index = student.courses.indexOf(c);
  return report.transferCredits?.find((x) =>
    x.entryIndex !== undefined && index >= 0 ? x.entryIndex === index : x.courseId === c.courseId && x.institution === c.institution && compareTerm(x.term, c.term) === 0,
  );
}

/** A decided transfer the §5.2 cap — or another cap, `cutBy` — has no room
 * for (P3-prior-programs-5; DGS 2026-10-27); a limit missing from the sheet
 * leaves it unchecked, with no choice to make yet. */
function overCapText(cap: number | undefined, cutBy?: string, cutUnknown?: true): string {
  if (cutUnknown) return `not submitted: ${cutBy}`;
  return `not submitted: ${cutBy ?? `over the §5.2 transfer cap${cap !== undefined ? ` of ${formatCredits(cap)} credits` : ''}`}; the DGS may choose which courses fill it`;
}
/** Why only part of a course transfers, said beside the amount (DGS
 * 2026-10-28: "When only partial credits are transferred, add a short
 * explanation next to it"): "the rest over the 9-credit non-CSE cap", "the
 * rest over the 24-credit transfer cap". Empty for a whole course. */
export function partReason(t: ProcessingTransfer, transferCap: number | undefined): string {
  if (t.cappedCredits === undefined) return '';
  // The cap's reason in the student's voice ("the courses my requirements still need"; RT-316).
  return withoutCitations(`the rest ${t.cutBy !== undefined ? firstPerson(t.cutBy) : `over the ${transferCap !== undefined ? `${formatCredits(transferCap)}-credit ` : ''}transfer cap`}`);
}
/** The advisor email's transfer list (P3-emails-1): the courses the request
 * still submits — not one ticked as recorded (review of the fixes,
 * 2026-10-29: a recorded course was listed to send) — each with the part a cap
 * admitted when a cap cut the rest (DGS 2026-10-27). */
export function advisorTransferList(items: Pick<RequestItems, 'transfers' | 'transferCap'>): { courses: string[]; recorded: boolean } {
  const unrecorded = items.transfers.filter((t) => t.recorded !== true);
  return {
    courses: unrecorded.map((t) =>
      t.cappedCredits !== undefined ? `${courseName(t)} (${formatCredits(t.cappedCredits)} of its ${formatCredits(t.ndCredits ?? t.credits)} ${(t.ndCredits ?? t.credits) === 1 ? 'credit' : 'credits'}; ${partReason(t, items.transferCap)})` : courseName(t),
    ),
    recorded: items.transfers.length > 0 && unrecorded.length === 0,
  };
}
/** How many credits of a course to transfer, said outright (DGS 2026-10-28:
 * "explicitly state how many credits need to be transferred"): "4 credits",
 * "1 of its 4 credits", "3.3 Notre Dame credits (5 on the transcript)". The
 * cap that cut the rest is named under "Courses counted so far". */
export function transferAmount(t: ProcessingTransfer): string {
  const whole = t.ndCredits ?? t.credits;
  const n = t.cappedCredits ?? whole;
  const converted = t.ndCredits !== undefined && t.ndCredits !== t.credits;
  const unit = (n < whole ? whole : n) === 1 ? 'credit' : 'credits';
  return `${formatCredits(n)}${n < whole ? ` of its ${formatCredits(whole)}` : ''} ${converted ? 'Notre Dame ' : ''}${unit}${converted ? ` (${formatCredits(t.credits)} on the transcript)` : ''}`;
}

/** Who recommended the transfer — the tick is the student's own statement (DGS
 * 2026-10-11, item 6). */
export function recommendedBy(t: ProcessingTransfer): string {
  return t.state === 'approved' ? 'recommended by the DGS for my case, as I ticked' : 'recommended by the DGS in the course rules';
}
/** A part, with why the rest does not transfer (DGS 2026-10-28). */
export function partClause(t: ProcessingTransfer, transferCap: number | undefined): string {
  const reason = partReason(t, transferCap);
  return reason ? ` (${reason})` : '';
}

/** What the record has for the Grad Admin, and which of the three requests is
 * ready. `classified` — the engine's classification of the student's courses, when
 * the caller already has it for this record (app.ts classifies once per
 * render); otherwise it is computed here. */
// `todayIso`: the date the card is drawn for — the credit transfer is held
// until the first semester is complete on it (DGS 2026-12-20). The page always
// passes it (app.ts renderPage); a caller that reads only what a request
// lists (the transfer tick's courses, the advisor summary's list, the tests of
// the lists) may leave it out, and nothing is held.
export function requestItems(report: AuditReport, student: Student, rules: Rules, classified?: readonly ClassifiedCourse[], todayIso?: string): RequestItems {
  classified ??= classify(student, rules, undefined, lumpCoverOf(report)).classified;
  // The DGS's approval for this student is on the course (2026-09-27).
  const approvedForMe = (c: ClassifiedCourse): boolean => c.entry.dgsApproved === true && decidedCaseByCase(c, student.program);
  // What transfers of each course (audit.ts): what every cap admitted, when
  // the report says. Only that part is submitted, whichever cap cut the rest
  // (DGS 2026-10-27: "If credits cannot be transferred because of the non-CSE
  // limit or others, only those credits should be transferred" — reversing
  // round 5's transfer-1, which submitted a course another cap cut whole).
  const capOf = (c: ClassifiedCourse) => capFor(report, student, c.entry);
  const decided: (ProcessingTransfer & { overCap: boolean })[] = classified
    .filter(
      (c) =>
        c.entry.origin === 'transfer' &&
        c.entry.degreeLevel !== 'bachelors' &&
        // Notre Dame coursework that is not §5.2 transfer credit — a 4+1's
        // graduate course from before the bachelor's, even registered GR,
        // counts on the program's advance approval (Academic Code §4.6, last
        // paragraph), with no Transfer of Credits form (policy review round 3,
        // P3-fourplusone-5) — as the transfer card already reads it.
        c.notTransferCredit !== true &&
        !c.superseded &&
        // Already on the Notre Dame record as accepted transfer credit: there
        // is nothing for the Grad Admin to submit (P3-import-1, 2026-10-05).
        c.ndPosting === undefined &&
        // …nor a course a transferred-credit total on that record covers
        // (nd-lump.ts, DGS 2026-12-26).
        c.ndLump === undefined &&
        c.pool !== 'none' && // the §5.2 floors the engine applies (grade, window, the bachelor's award term) are final
        // A course that still needs an approval is NOT processable
        // (2026-09-08). Only `yes` for this student's program, or their
        // attestation that the approval came through, reaches the Grad Admin.
        (c.transferable === 'yes' || approvedForMe(c)) &&
        // …and nothing the §5.2 card holds for the DGS — a pass/fail grade, a
        // course after admission, no earlier program, any later hold: a held
        // course reaches the Graduate School through the DGS's own
        // recommendation, not through this request (policy review round 3,
        // P3-prior-programs-5).
        c.approvalPending === undefined &&
        // …nor a course with no final grade yet: §5.2 needs its B on the
        // record (credit-transfer review 2026-10-28, #19).
        c.entry.grade !== 'IP' &&
        // …nor an attempt whose Notre Dame retake is in progress: a passing
        // retake replaces it, so its request waits for the retake's grade
        // (DGS 2026-11-03, question 14's reading (3): option (b)).
        c.retakeHold === undefined,
    )
    .map((c) => {
      const cap = capOf(c);
      const counted = cap?.counted;
      const whole = c.effectiveCredits ?? c.entry.credits;
      return {
      courseId: c.entry.courseId,
      institution: c.entry.institution,
      title: fullerTitle(c.entry.title, c.external?.title),
      credits: c.entry.credits,
      ndCredits: c.effectiveCredits,
      grade: requestGradeCell(c), // the printed mark of a letter the student chose (red-team RT-314)
      termText: termLabel(c.entry.term),
      state: approvedForMe(c) ? ('approved' as const) : ('pre-approved' as const),
      ...(counted !== undefined && counted > 0 && counted < whole ? { cappedCredits: counted } : {}),
      ...(cap?.restOver !== undefined && counted !== undefined && counted < whole ? { cutBy: cap.restOver, ...(cap.restUnknown ? { cutUnknown: true as const } : {}) } : {}),
      source: sourceOf(c.entry).text,
      ...(c.entry.fromUnofficialTranscript === true ? { unofficial: true as const } : {}),
      ...(transferRecordedFor(student, c.entry) ? { recorded: true as const } : {}),
      key: transferKey(c.entry),
      overCap: counted === 0,
      };
    });
  const transfers: ProcessingTransfer[] = decided.filter((t) => !t.overCap).map(({ overCap: _o, ...t }) => t);
  const transfersOverCap: ProcessingTransfer[] = decided.filter((t) => t.overCap).map(({ overCap: _o, ...t }) => t);
  const byId = new Map(report.requirements.map((r) => [r.id, r]));
  // Met AND requested (DGS 2026-10-11, question 3a: option (b)) — a record
  // that only qualifies ("Qualifies") sends nothing to the Grad Admin.
  const msAlongTheWay = byId.get('phd.msAlongTheWay')?.status === 'met' && byId.get('phd.msAlongTheWay')?.statusLabel !== 'Qualifies';
  // A pass attested under the earlier rules (2026-09-21) was recorded back then; nothing to ask.
  // Once the qualifier's course components are complete (P3-cse-4a-3; DGS
  // 2026-10-07: option (a)) — the research part has the advisor's own form
  // (§4.4.3) and is not checked by the page (DGS 2026-12-19).
  const qualifierFormDue = byId.get('phd.qualifier')?.qualifierCourseComponentsDone === true && !student.milestones.qualifierFormFiled && student.attestations.qualifierPassedUnderPriorRules !== true;
  // The master's candidacy application (Academic Code §6.1.6; 2026-10-04):
  // its row appears once the GPA and credits are in hand and stays open until dated.
  const msCandidacyDue = byId.get('shared.msCandidacy')?.status === 'unmet';
  // (No doctoral candidacy application since 2026-12-19: the OCE and what
  // follows it are not processed in the app.)
  // Once the semester the student graduates in has begun (P3-import-4 (b)):
  // §5.2 considers a request only before it, so the item asks whether it was
  // sent in time rather than asking for it now; the warning sends the student
  // to the DGS if it was not.
  const closedWindow = report.transferRequestWindowClosed;
  // A transfer is asked for until the student ticks it recorded (DGS
  // 2026-10-15); one decided after the tick is still to submit (#31).
  const toProcess = transfers.filter((t) => t.recorded !== true);
  const components = qualifierCourseComponents(report);
  const lines: Record<GradAdminRequestKind, string[]> = {
    transfer: [
      ...toProcess.map(
        (t) =>
          `${courseName(t)}${t.institution ? ` (${t.institution})` : ''} — transfer ${transferAmount(t)}${partClause(t, report.transferCap)}, ${closedWindow !== undefined ? `${recommendedBy(t)} — was the request sent before ${termLabel(closedWindow)}, the semester I plan to graduate in? (§5.2)` : `${recommendedBy(t)}, to be submitted to the Graduate School (§5.2)`}`,
      ),
      ...transfersOverCap.map((t) => `${courseName(t)}${t.institution ? ` (${t.institution})` : ''} — ${overCapText(report.transferCap, t.cutBy, t.cutUnknown)}`),
    ],
    qualifier: qualifierFormDue ? [`The qualifier’s course components are complete — ${components} (§4.4)`] : [],
    masters: [
      ...(msAlongTheWay ? ['MSCSE along the way — the self-check, which is the DGS’s review of the award (§3.1), shows its requirements met (§4.5)'] : []),
      ...(msCandidacyDue ? [`Application for Admission to Master’s Degree Candidacy (Academic Code §6.1.6) — the self-check shows a 3.0 GPA and 30 credits, counting this semester’s (DGS Handbook §3.21.1)${msLimitPassedClause(report)}`] : []),
    ],
  };
  // §5.2: "A request for credit transfer is considered only after a student
  // has completed one semester in a Notre Dame graduate degree program" — the
  // test the transfer row, Next steps and the advisor summary already apply
  // (DGS 2026-10-06). Until it is met the button stays inactive and says when
  // it opens (DGS 2026-12-20: "Credit transfer can be requested after the
  // student finish the first semester. Do not enable the credit transfer
  // request button until then.").
  const entry = normalizeEntryTerm(student.entryTerm).term;
  const firstSemester =
    todayIso !== undefined && !firstSemesterComplete(student, entry, todayIso).done
      ? { term: entry, opens: addDaysIso(endOfTerm(entry).date, 1) ?? endOfTerm(entry).date }
      : undefined;
  const ready: Record<GradAdminRequestKind, boolean> = { transfer: toProcess.length > 0 && firstSemester === undefined, qualifier: qualifierFormDue, masters: msAlongTheWay || msCandidacyDue };
  return {
    transfers,
    transfersOverCap,
    ...(firstSemester !== undefined ? { firstSemester } : {}),
    ...(report.transferCap !== undefined ? { transferCap: report.transferCap } : {}),
    msAlongTheWay,
    qualifierFormDue,
    msCandidacyDue,
    ready,
    lines,
    count: GRAD_ADMIN_REQUEST_KINDS.filter((k) => ready[k]).length,
  };
}

/** "core knowledge, specialization and nine credits of regular courses at
 * Notre Dame" — §4.4's qualifier course requirement, the nine being §4.2's,
 * read from the credits row (the rules sheet's `phd_nd_credits_min`). */
export function qualifierCourseComponents(report: AuditReport): string {
  const need = report.requirements.find((r) => r.id === 'phd.credits.nd')?.progress?.need;
  return `core knowledge, specialization and ${need !== undefined ? `${countWord(need, need)} credits` : 'the credits'} of regular courses at Notre Dame`;
}
