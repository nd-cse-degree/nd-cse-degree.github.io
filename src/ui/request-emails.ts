// The email behind each request button, ready for the copy window
// (copy-dialog.ts): who it goes to, its subject, both clipboard flavours, and
// the steps the student follows after pasting it. The review request goes to
// the DGS (review-request.ts builds it), the other three to the Grad Admin with
// the DGS in cc (grad-admin-request.ts).
//
// Loaded at the button's click (app.ts openRequest), as the advisor summary is
// since 2026-10-26: a student copies a request now and then, and every visitor
// downloaded the builders, every render built up to three whole emails (DGS
// 2026-12-24: "make the app and the course site more lightweight"). What the
// cards show of a request at every render is in request-items.ts. Keep it that
// way: nothing the page loads at start may import this file.
import { normalizeUniversity, universityCourseNumbers, universityCreditFactor, universityCreditSystem } from '../data/external.ts';
import type { Rules } from '../data/types.ts';
import type { ClassifiedCourse } from '../engine/allocate.ts';
import { deciderTitle } from '../engine/decider.ts';
import type { PendingDgsReview } from '../engine/review.ts';
import { termLabel } from '../engine/term.ts';
import type { AuditReport, Student } from '../engine/types.ts';
import { isFourPlusOne } from './background.ts';
import { GRAD_ADMIN, deciderContact } from './contacts.ts';
import type { CopyDialogOptions } from './copy-dialog.ts';
import { FILL_IN_STEP, OFFICIAL_TRANSCRIPT_STEP, attachAllTranscriptsStep, unofficialTranscriptNote } from './email-html.ts';
import { DEGREE_SLOTS } from './external-rows.ts';
import { gradAdminRequests } from './grad-admin-request.ts';
import { priorStudyLabel, programHistory } from './program-history.ts';
import { sourcesSentences } from './provenance.ts';
import { reviewNotes, type GradAdminRequestKind, type RequestButton } from './request-items.ts';
import { buildCombinedReviewRequest, reviewRequestCourses } from './review-request.ts'; // the DGS review request's builder — its own small module since W3 (2026-10-22), no longer the transcript parser's tail
import { type ResultStamp, checkedWithLine } from './stamp.ts';

/** What the page shows: the record as it was last drawn, and what the engine
 * made of it in that same render (app.ts renderPage). An email is built from
 * nothing else, so it says what the page says. */
export interface ShownRecord {
  student: Student;
  rules: Rules;
  report: AuditReport;
  classified: readonly ClassifiedCourse[];
  pending: readonly PendingDgsReview[];
  /** The day the page counted semesters from (app.ts `todayIso`)… */
  todayIso: string;
  /** …and the calendar's date, which the emails print. */
  printedIso: string;
  stamp: ResultStamp;
}

/** The copy window's message for a request's button; undefined when the record
 * no longer has anything for it — changed while this file was loading. */
export function requestMessage(button: RequestButton, shown: ShownRecord): CopyDialogOptions | undefined {
  return button.kind === 'review' ? reviewMessage(button, shown) : gradAdminMessage(button.kind, button, shown);
}

function reviewMessage(button: RequestButton, { student, rules, report, pending, stamp }: ShownRecord): CopyDialogOptions | undefined {
  const notes = reviewNotes(report);
  if (pending.length === 0 && notes.length === 0) return undefined;
  const decider = deciderContact(student.program);
  // The two course lists — Courses-tab rows and ExternalCourses rows
  // (review-request.ts reviewRequestCourses — in transcript/external.ts until W3, 2026-10-22; P3-dh-10-2).
  // Credit from another university that Notre Dame's transcript lists was read from that
  // transcript; it stood under "Entered by hand" until 2026-12-29.
  const slotOf = (p: PendingDgsReview): string | undefined =>
    p.course.entry.degreeLevel
      ? (DEGREE_SLOTS.find((sl) => sl.level === p.course.entry.degreeLevel)?.label ?? p.course.entry.degreeLevel)
      : p.course.entry.fromNdTranscript === true
        ? 'Notre Dame Transcript'
        : undefined;
  const { nd: ndReq, external: extReq } = reviewRequestCourses(pending, slotOf);
  const built = buildCombinedReviewRequest({ priorStudy: priorStudyLabel(student), sources: sourcesSentences(student), nd: ndReq, external: extReq, notes, history: programHistory(student), unofficial: unofficialTranscriptNote(student.courses, 'review'), decider: deciderTitle(student.program), stamp: checkedWithLine(stamp), universityRow: (u) => (universityCreditSystem(rules.universityCreditSystems, u) !== undefined || universityCreditFactor(rules.universities, u) !== undefined ? 'set' : rules.universities.some((r) => r.universityKey === normalizeUniversity(u)) ? 'blank' : 'absent'), asksCourseNumbers: (u) => asksCourseNumbers(student, rules, u) });
  return {
    what: button.what,
    // Step 1's short name for an unusable address (red-team RT-193).
    recipient: { role: decider.role, name: decider.name, email: decider.email, addressPhrase: `the ${deciderTitle(student.program)}’s email address` },
    subject: built.subject,
    text: built.text,
    html: built.html,
    steps: [
      { text: FILL_IN_STEP },
      // Every transcript, each time — the marked step (DGS
      // 2026-12-19); until then "Attach copies of your transcripts
      // as PDFs (Bachelor’s / Master’s / Ph.D. — whichever apply) …".
      { text: attachAllTranscriptsStep(`the ${deciderTitle(student.program)} reviews`), highlight: true },
      { text: OFFICIAL_TRANSCRIPT_STEP }, // DGS 2026-10-04, P1-page-text-ui-5
    ],
    attachTranscripts: true, // RT-191: step 3 always asks for them
    verbatim: built.verbatim, // the sheet rows stay as they are (RT-194)
    returnFocusKey: button.key,
  };
}

/** Whether the DGS is asked for a university's `course_numbers` (DGS 2026-12-27): the sheet does not have
 * them, and one transcript from there covers the student's bachelor's and master's, so its later courses
 * were filled in without them (four-plus-one.ts). */
export function asksCourseNumbers(student: Pick<Student, 'background' | 'backgroundDraft' | 'courses'>, rules: Pick<Rules, 'universities'>, university: string): boolean {
  const answers = student.background ?? student.backgroundDraft;
  if (answers === undefined || !isFourPlusOne(answers) || answers.oneTranscript === false || universityCourseNumbers(rules.universities, university) !== undefined) return false;
  const key = normalizeUniversity(university);
  return student.courses.some((c) => c.origin === 'transfer' && c.degreeLevel === 'masters' && normalizeUniversity(c.institution ?? '') === key);
}

function gradAdminMessage(kind: GradAdminRequestKind, button: RequestButton, { student, rules, report, classified, todayIso, printedIso, stamp }: ShownRecord): CopyDialogOptions | undefined {
  const { requests } = gradAdminRequests(report, student, rules, { todayIso, printedIso, entryTerm: termLabel(student.entryTerm), priorStudy: priorStudyLabel(student), gpa: student.gpa, history: programHistory(student), stamp: checkedWithLine(stamp) }, classified);
  const request = requests[kind];
  if (request === undefined) return undefined;
  const decider = deciderContact(student.program);
  // The dialog is outside the render root the MSCSE tab's "DGS → ADGS" rewrite
  // covers: it names the decider itself (red-team RT-144).
  const who = deciderTitle(student.program);
  return {
    what: button.what,
    recipient: {
      role: GRAD_ADMIN.role,
      name: GRAD_ADMIN.name,
      email: GRAD_ADMIN.email,
      addressPhrase: 'the Grad Admin’s email address', // RT-193
      cc: { role: decider.role, name: decider.name, email: decider.email, addressPhrase: `the ${who}’s address` },
    },
    subject: request.subject,
    text: request.text,
    html: request.html,
    steps: [
      { text: FILL_IN_STEP },
      // Every transcript with every request (DGS 2026-12-19) —
      // until then only with transfer credit (P-45, RT-191).
      { text: attachAllTranscriptsStep(`the Grad Admin and the ${who} review`), highlight: true },
      ...(kind === 'transfer' ? [{ text: OFFICIAL_TRANSCRIPT_STEP }] : []), // DGS 2026-10-04, P1-page-text-ui-5
    ],
    attachTranscripts: true,
    returnFocusKey: button.key,
  };
}
