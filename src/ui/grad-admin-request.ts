// The requests a student sends the Grad Admin — pure string building over an
// AuditReport and the student record (no DOM), in the two clipboard flavours
// the advisor summary uses (plain text; HTML with real tables).
//
// Two people, two jobs (DGS 2026-09-06 evening): the DGS determines
// eligibility by the handbook and the course rules — that is what the review
// request asks for; the Graduate Program Administrator (Grad Admin) processes
// what has been decided and keeps the official record. §5.2: "A student
// should send the credit transfer request to the Graduate Program Coordinator
// and the DGS will approve and make a recommendation to the Graduate School."
//
// ONE REQUEST PER ERRAND since 2026-12-19 (DGS: "For the Grad Admin request
// button, separate them into several buttons. It's not always possible from
// the transcript to infer whether credit has been transferred or the qualifier
// completion has been recorded."). Until then one "processing request" carried
// everything processable and ended with every requirement's standing (the
// major events of 2026-10-15, the standing of 2026-09-28). Now each of the
// three has its own button and its own email, with the DGS in cc:
//   transfer  — "Request credit transfer" (§5.2): courses recommended for
//               transfer and not yet on the Notre Dame record;
//   qualifier — "Request recording of qualifier requirement completion"
//               (§4.4), once the qualifier's course components are complete;
//   masters   — the master's degree: the MSCSE along the way (§3.1, §4.5) on
//               the Ph.D. tab, the Application for Admission to Master's
//               Degree Candidacy (Academic Code §6.1.6) on either.
// The Application for Admission to Doctoral Candidacy is no longer processed
// here, and nothing is for the defense or the dissertation (DGS 2026-12-19:
// "OCE and Defense/dissertation do not need to be processed in the app").
// The credit transfer waits for the first semester (DGS 2026-12-20: "Credit
// transfer can be requested after the student finish the first semester. Do
// not enable the credit transfer request button until then."): its button is
// inactive until `firstSemesterComplete` (allocate.ts) — §5.2's "A request for
// credit transfer is considered only after a student has completed one
// semester in a Notre Dame graduate degree program" — and says when it opens.
// Each email opens in plain words — what is asked, why of this reader, what
// happens next (email-html.ts RequestOpening) — and carries below the line
// only the evidence for its own errand (DGS 2026-12-19, superseding the full
// standing of 2026-09-28); the advisor summary keeps the whole standing. Like
// the review request, the student's own words stay above a marker line and
// what is below it is not to be modified. Never the word "audit" (the page is
// a self-check).
import { formatCredits } from '../engine/credits.ts';
import type { Rules } from '../data/types.ts';
import { classify, decidedCaseByCase, firstSemesterComplete, type ClassifiedCourse } from '../engine/allocate.ts';
import { requestGradeCell } from './transfer-grade.ts';
import { addDaysIso, endOfTerm, normalizeEntryTerm, termLabel } from '../engine/term.ts';
import type { AuditReport, CourseEntry, Milestones, RequirementResult, Student, Term } from '../engine/types.ts';
import { shortenAfterFirst } from './first-mention.ts';
import { decisionWording } from '../engine/decider.ts';
import { transferKey, transferRecordedFor } from '../engine/transfer-recorded.ts';
import { gpaText } from '../engine/requirements/shared.ts';
import { countWord } from '../engine/requirements/context.ts';
import { ACTION_HEADING, ALL_TRANSCRIPTS_ATTACHED, DO_NOT_MODIFY_MARKER, EDITABLE_MARKER, MARKER_DIVIDER, STUDENT_LINE, esc, fullerTitle, htmlCallout, htmlDataTable, htmlHeading, htmlMessage, htmlRequirementBlock, htmlSmallPrint, openingHtml, openingText, programShort, studentLineHtml, textRequirementBlock, unofficialTranscriptNote, type RequestOpening, type StandingColor, upperHeading } from './email-html.ts';
import type { ProgramHistory } from './program-history.ts';
import { formatYmdLong } from './handbook.ts';
import { allRequirementsMet } from './next-steps.ts';
import { deadlineAlert, standingColor, statusWord } from './report.ts';
import { firstPerson, msLimitPassedClause, whyFor } from './email-why.ts'; // not advisor-summary.ts, which loads at its button's click (2026-10-26)
import { compareTerm } from '../engine/term.ts';
import { courseSources, hasOwnStatements, sourceOf } from './provenance.ts';
import { withoutCitations } from './citations.ts';
import { ndPostingOf } from '../engine/nd-posting.ts';
import { courseName, courseNameWithTitle } from '../data/external.ts';

export { selfCheckFileName } from './state.ts';

/** Which milestone date a dated requirement row rests on. The rows for the
 * research component, the Oral Candidacy Exam, the admission to candidacy,
 * the defenses, the submissions, the RCR training and the MSCSE's thesis and
 * project were here until 2026-12-19: those are date lines or gone, and no
 * request prints them. */
const ROW_MILESTONE: Record<string, keyof Milestones> = {
  'shared.advisor': 'advisorIdentified',
  'shared.msCandidacy': 'msCandidacyApplied',
};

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

/** One met requirement as a table: what satisfies it. */
export interface MetTable {
  heading: string;
  columns: string[];
  rows: string[][];
}

/** One requirement, met or not, as the Grad Admin request prints it: the
 * page's status word, its colour, what meets it so far, and its deadline —
 * flagged when it falls in this semester or the next, or has passed. */
export interface StandingTable extends MetTable {
  /** The requirement's id (audit.ts REQUIREMENT_IDS): each request picks its
   * own rows by it (2026-12-19). */
  id: string;
  word: string;
  color: StandingColor;
  deadline?: { text: string; alert?: 'this' | 'next' | 'passed' };
  /** What the request prints under the heading (DGS 2026-09-28: no filler
   * tables): "Evidence: …" for a met row, "Progress: …" for an open one,
   * nothing for a row with nothing to say. */
  lines: string[];
  /** The courses this row counts, for the one course table (DGS 2026-09-28:
   * the same courses used to print under three rows). */
  courseIds: string[];
  /** The same courses as the record's rows — one per registration, so a
   * course taken in two semesters (thesis direction, research) is two rows of
   * the course table, each with its own term and source (2026-10-11). */
  courseEntries: CourseEntry[];
}

/** One row of the course table: a course and every requirement it counts toward. */
export interface CountedCourse {
  courseId: string;
  title: string;
  credits: string;
  grade: string;
  term: string;
  where: string;
  countsToward: string[];
  /** Where the row came from (src/ui/provenance.ts; DGS 2026-10-11, item 6). */
  source: string;
}

/** The three errands, one request each (DGS 2026-12-19). */
export type GradAdminRequestKind = 'transfer' | 'qualifier' | 'masters';
export const GRAD_ADMIN_REQUEST_KINDS: readonly GradAdminRequestKind[] = ['transfer', 'qualifier', 'masters'];

export interface ProcessingItems {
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
   * button becomes active, the day after the term's end. Meanwhile the
   * credit transfer request is not ready, whatever its lines list (DGS
   * 2026-12-20: "Do not enable the credit transfer request button until
   * then"). Not set when no date is given. */
  firstSemester?: { term: Term; opens: string };
  /** Each request's numbered "Action requested" list (DGS 2026-09-28). */
  actions: Record<GradAdminRequestKind, string[]>;
  /** The card's lines under each button — one per thing the request asks
   * for; under the transfer button also the over-cap courses, which are
   * shown, never submitted. */
  lines: Record<GradAdminRequestKind, string[]>;
  /** The requirement rows a request shows as its evidence (DGS 2026-12-19:
   * "Only its own evidence"): the qualifier and its parts with the nine
   * Notre Dame credits; the rows the master's degree rests on. The transfer
   * request's evidence is its own tables. Empty while the request is not ready. */
  evidence: Record<GradAdminRequestKind, StandingTable[]>;
  /** Every course an evidence row counts, once, with the rows it feeds. */
  courses: Record<GradAdminRequestKind, CountedCourse[]>;
  /** How many requests are ready — the card's chip. */
  count: number;
}

const COURSE_COLUMNS = ['Course', 'Title', 'Credits', 'Grade', 'Term', 'Where'];

/** The table for one requirement (DGS 2026-09-06 evening): the courses the
 * engine says satisfy it — or, for an open row, the ones counted so far; the
 * semesters for residency; the date for a milestone; the figure for the GPA;
 * otherwise the row's own detail (which, for an open row, says what is still
 * missing). */
function metTable(r: RequirementResult, student: Student, countedEntries?: (courseId: string) => CourseEntry[]): MetTable & { entries?: CourseEntry[] } {
  const heading = `${r.title} (${r.citation.section})`;
  const evidence = r.status === 'met' ? 'Evidence' : 'Progress';
  const byId = new Map<string, CourseEntry>();
  for (const c of student.courses) byId.set(c.courseId, c);
  const ids = r.satisfiedBy ?? [];
  // A credit row names its registrations: each listed row is the one it
  // counted (review of the fixes, 2026-10-29 — a Purdue course numbered like
  // a Notre Dame one printed under "9 regular credits at ND").
  const own = r.satisfiedByEntries?.length === ids.length ? r.satisfiedByEntries.map((i) => student.courses[i]) : undefined;
  if (ids.length > 0 && own !== undefined && own.every((c, k) => c !== undefined && c.courseId === ids[k])) {
    const entries = own as CourseEntry[];
    return {
      heading,
      columns: COURSE_COLUMNS,
      rows: entries.map((c) => [c.courseId, c.title ?? '', formatCredits(c.credits), c.grade, termLabel(c.term), c.origin === 'nd' ? 'Notre Dame' : (c.institution ?? 'another university')]),
      entries,
    };
  }
  if (ids.length > 0 && ids.every((id) => byId.has(id))) {
    // The k-th time an id is listed is the k-th counted registration of it
    // (2026-10-11: CSE 68901 taken in two semesters printed one row twice).
    const seen = new Map<string, number>();
    const entries = ids.map((id) => {
      const k = seen.get(id) ?? 0;
      seen.set(id, k + 1);
      const counted = countedEntries?.(id) ?? [];
      return counted[k] ?? counted[counted.length - 1] ?? byId.get(id)!;
    });
    return {
      heading,
      columns: COURSE_COLUMNS,
      rows: entries.map((c) => [c.courseId, c.title ?? '', formatCredits(c.credits), c.grade, termLabel(c.term), c.origin === 'nd' ? 'Notre Dame' : (c.institution ?? 'another university')]),
      entries,
    };
  }
  if (ids.length > 0) return { heading, columns: ['Semester'], rows: ids.map((s) => [s]) };
  const milestoneKey = ROW_MILESTONE[r.id];
  if (milestoneKey) {
    const date = student.milestones[milestoneKey];
    // The student's own statement (DGS 2026-10-11, item 6): said beside the date.
    const rows: string[][] = [['Date', typeof date === 'string' && date !== '' ? `${date}, as I entered it` : 'not entered']];
    if (r.id === 'shared.advisor') {
      const names = [student.milestones.advisorName, student.milestones.advisorName2].filter((n): n is string => !!n);
      rows.unshift([names.length > 1 ? 'Advisors' : 'Advisor', names.length > 0 ? names.join(' and ') : 'name not entered']);
    }
    return { heading, columns: ['What', evidence], rows };
  }
  // As the §2.2 card prints it: 2.996 is not "3.00" (P3-cse-1-2-1, DGS 2026-10-06).
  // The GPA row is in progress only while no GPA exists yet — the first
  // semester, no grade posted (DGS 2026-10-14): no figure to list, so the
  // request prints the card's own fact ("Progress: No GPA yet.").
  if (r.id === 'shared.gpa') return { heading, columns: ['What', evidence], rows: r.status === 'in_progress' ? [] : [['Cumulative GPA', student.gpa !== undefined ? gpaText(student.gpa) : 'not entered']] };
  return { heading, columns: [evidence], rows: [[r.detail || statusWord(r).toLowerCase()]] };
}

/** A requirement as a request prints it (DGS 2026-09-28) — since 2026-12-19
 * only the rows a request rests on, never the whole standing. */
function standingTable(r: RequirementResult, student: Student, countedEntries?: (courseId: string) => CourseEntry[]): StandingTable {
  // A done deadline is the milestone's own date, already in the table.
  const alert = deadlineAlert(r);
  // The label in the student's voice ("… — confirm my standing with the DGS"; red-team RT-316).
  const deadline = alert === null ? undefined : { text: firstPerson(r.deadline!.label), ...(alert ? { alert } : {}) };
  const { entries: tableEntries, ...table } = metTable(r, student, countedEntries);
  const met = r.status === 'met';
  const lead = met ? 'Evidence' : 'Progress';
  // The lines (DGS 2026-09-28: "drop the filler tables"): a course-based row
  // points at the one course table; a residency row keeps its semesters as
  // a table; a milestone row says its date only when there is one; a row
  // whose only progress would be its status word says nothing.
  // Each by its name (`courseName`: its title when it has no number, DGS
  // 2026-12-07) — the table's own columns keep the number and the title.
  const courseIds = table.columns === COURSE_COLUMNS ? table.rows.map((row) => courseName({ courseId: row[0]!, title: row[1] })) : [];
  // The detail re-voiced for an email from the student (advisor-summary.ts
  // whyFor: "you" → "I", page instructions dropped) — its facts only, as the
  // card shows them first (DGS 2026-10-28: "there are too many texts").
  const why = whyFor(r, false, true);
  const lines: string[] = [];
  if (courseIds.length > 0) lines.push(`${lead}: ${met ? '' : why ? `${why} ` : ''}${courseIds.join(', ')} (in the course table above).`);
  else if (table.columns[0] === 'What') {
    const lower = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);
    const facts = table.rows.filter((row) => row[1] !== 'not entered' && row[1] !== 'name not entered').map((row) => `${lower(row[0]!)} ${row[1]}`);
    if (facts.length > 0) lines.push(`${lead}: ${facts.join('; ')}.`);
    else if (!met && why && !/^Not started\b/.test(why)) lines.push(`${lead}: ${why}`);
  } else if (table.columns[0] === 'Semester') {
    // kept as a table below
  } else if (why && why.toLowerCase() !== `${statusWord(r).toLowerCase()}.` && !/^Not started\b/.test(why)) lines.push(`${lead}: ${why}`);
  const rows = table.columns[0] === 'Semester' ? table.rows : [];
  return { ...table, id: r.id, rows, word: statusWord(r), color: standingColor(r), ...(deadline ? { deadline } : {}), lines, courseIds, courseEntries: courseIds.length > 0 ? (tableEntries ?? []) : [] };
}

/** The one course table: every course a standing row counts, with the rows
 * it feeds (their short titles and §). */
/** The credits a row prints: what the self-check counts — the hours on the
 * Notre Dame record, or the §5.2 pro-rata conversion — with the transcript's
 * own figure in brackets when they differ; and "—" for the grade of credit on
 * the Notre Dame record, which is finished credit, not "in progress", as the
 * coursework table prints it (policy review round 4, P4-transfer-6; DGS
 * 2026-10-12; DGS Handbook §3.14: credits are reported in semester hours). */
function creditsCell(c: CourseEntry, cc: ClassifiedCourse | undefined, capCounted?: { counted: number; restOver?: string }, transferCap?: number): string {
  const whole = cc?.effectiveCredits ?? c.credits;
  // "4 quarter credits on the transcript"; the DGS's credit_factor for the
  // university (DGS 2026-12-05) names the factor instead: "0.5 credits on the
  // transcript, × 6".
  const converted =
    Math.abs(whole - c.credits) >= 1e-9
      ? cc?.convertedFrom === 'factor'
        ? `${formatCredits(c.credits)} credits on the transcript, × ${formatCredits(cc.conversionFactor ?? 1)}`
        : `${formatCredits(c.credits)}${cc?.convertedFrom ? ` ${cc.convertedFrom}` : ''} credits on the transcript`
      : '';
  // A course the §5.2 cap admits only in part prints the part it counts, as
  // the request's own totals do (round 5, item 11; DGS 2026-10-14) — naming
  // the cap that cut it, which is not always §5.2's (verification, transfer-1).
  if (capCounted !== undefined && capCounted.counted < whole - 1e-9)
    return `${formatCredits(capCounted.counted)} of ${formatCredits(whole)} (${converted ? `${converted}; ` : ''}the rest ${capCounted.restOver !== undefined ? firstPerson(capCounted.restOver) : `over the ${transferCap !== undefined ? `${formatCredits(transferCap)}-credit ` : ''}transfer cap`})`;
  return converted ? `${formatCredits(whole)} (${converted})` : formatCredits(c.credits);
}
/** What the caps admitted of this registration (report.transferCredits) —
 * by its row in the record, so two sections of one course in one term each
 * read their own part (credit-transfer review 2026-10-28, #20). */
function capFor(report: AuditReport, student: Student, c: CourseEntry): NonNullable<AuditReport['transferCredits']>[number] | undefined {
  const index = student.courses.indexOf(c);
  return report.transferCredits?.find((x) =>
    x.entryIndex !== undefined && index >= 0 ? x.entryIndex === index : x.courseId === c.courseId && x.institution === c.institution && compareTerm(x.term, c.term) === 0,
  );
}
function gradeCell(c: CourseEntry): string {
  return c.grade === 'IP' && ndPostingOf(c) !== undefined ? '—' : c.grade;
}

function countedCourses(standing: StandingTable[], report: AuditReport, student: Student, classifiedOf: (c: CourseEntry) => ClassifiedCourse | undefined = () => undefined): CountedCourse[] {
  const byId = new Map(report.requirements.map((r) => [`${r.title} (${r.citation.section})`, r]));
  const out = new Map<string, CountedCourse>();
  // In the report's order, so "Counts toward" reads the way the page does.
  const ordered = [...standing].sort((a, b) => report.requirements.findIndex((r) => `${r.title} (${r.citation.section})` === a.heading) - report.requirements.findIndex((r) => `${r.title} (${r.citation.section})` === b.heading));
  // One row per registration (2026-10-11): a course taken in two semesters is two rows.
  const termOf = new Map<string, CourseEntry['term']>();
  for (const t of ordered) {
    const r = byId.get(t.heading);
    const label = r ? `${r.shortTitle ?? r.title} (${r.citation.section})` : t.heading;
    for (const c of t.courseEntries) {
      // One row per registration: two sections of one course in one term are
      // two rows (credit-transfer review 2026-10-28, #20).
      const index = student.courses.indexOf(c);
      const key = index >= 0 ? `#${index}` : `${c.courseId}|${c.institution ?? ''}|${termLabel(c.term)}`;
      // A Notre Dame course a cap admitted in part prints its part too, as a
      // transfer's does (credit-transfer review 2026-10-28, #36).
      const linePart = report.courseLines.find((l) => l.entryIndex !== undefined && l.entryIndex === index)?.part;
      const capCounted = capFor(report, student, c) ?? (linePart !== undefined ? { counted: linePart.counted, restOver: linePart.rest } : undefined);
      const row = out.get(key) ?? { courseId: c.courseId, title: fullerTitle(c.title, classifiedOf(c)?.rule?.title) ?? '', credits: creditsCell(c, classifiedOf(c), capCounted, report.transferCap), grade: gradeCell(c), term: termLabel(c.term), where: c.origin === 'nd' ? 'Notre Dame' : (c.institution ?? 'another university'), countsToward: [], source: sourceOf(c).text };
      // A row the course feeds with less than the credits cell prints — the
      // nine sending the rest of a Notre Dame course to the 60 alone (review
      // of the fixes, 2026-10-29) — says how much.
      const printed = capCounted?.counted ?? classifiedOf(c)?.effectiveCredits ?? c.credits;
      const amount = index >= 0 ? r?.contributions?.find((x) => x.entryIndex === index)?.credits : undefined;
      const named = amount !== undefined && amount < printed - 1e-9 ? `${label}: ${formatCredits(amount)} of the ${formatCredits(printed)}` : label;
      if (!row.countsToward.includes(named)) row.countsToward.push(named);
      out.set(key, row);
      termOf.set(key, c.term);
    }
  }
  // Term order, then id — a transcript's own order.
  const keyOf = (c: CountedCourse) => [...out].find(([, v]) => v === c)![0];
  return [...out.values()].sort((a, b) => compareTerm(termOf.get(keyOf(a))!, termOf.get(keyOf(b))!) || a.courseId.localeCompare(b.courseId));
}

/** A decided transfer the §5.2 cap — or another cap, `cutBy` — has no room
 * for (P3-prior-programs-5; DGS 2026-10-27); a limit missing from the sheet
 * leaves it unchecked, with no choice to make yet. */
function overCapText(cap: number | undefined, cutBy?: string, cutUnknown?: true): string {
  if (cutUnknown) return `not submitted: ${cutBy}`;
  return `not submitted: ${cutBy ?? `over the §5.2 transfer cap${cap !== undefined ? ` of ${formatCredits(cap)} credits` : ''}`}; the DGS may choose which courses fill it`;
}
/** How many credits of a course to transfer, said outright (DGS 2026-10-28:
 * "explicitly state how many credits need to be transferred"): "4 credits",
 * "1 of its 4 credits", "3.3 Notre Dame credits (5 on the transcript)". The
 * cap that cut the rest is named under "Courses counted so far". */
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
export function advisorTransferList(items: Pick<ProcessingItems, 'transfers' | 'transferCap'>): { courses: string[]; recorded: boolean } {
  const unrecorded = items.transfers.filter((t) => t.recorded !== true);
  return {
    courses: unrecorded.map((t) =>
      t.cappedCredits !== undefined ? `${courseName(t)} (${formatCredits(t.cappedCredits)} of its ${formatCredits(t.ndCredits ?? t.credits)} ${(t.ndCredits ?? t.credits) === 1 ? 'credit' : 'credits'}; ${partReason(t, items.transferCap)})` : courseName(t),
    ),
    recorded: items.transfers.length > 0 && unrecorded.length === 0,
  };
}
export function transferAmount(t: ProcessingTransfer): string {
  const whole = t.ndCredits ?? t.credits;
  const n = t.cappedCredits ?? whole;
  const converted = t.ndCredits !== undefined && t.ndCredits !== t.credits;
  const unit = (n < whole ? whole : n) === 1 ? 'credit' : 'credits';
  return `${formatCredits(n)}${n < whole ? ` of its ${formatCredits(whole)}` : ''} ${converted ? 'Notre Dame ' : ''}${unit}${converted ? ` (${formatCredits(t.credits)} on the transcript)` : ''}`;
}

/** `classified` — the engine's classification of the student's courses, when
 * the caller already has it for this record (app.ts classifies once per
 * render); otherwise it is computed here. */
// `todayIso`: the date the card is drawn for — the credit transfer is held
// until the first semester is complete on it (DGS 2026-12-20). The page always
// passes it (gradAdminRequests); a caller that reads only what a request
// lists (the transfer tick's courses, the advisor summary's list, the tests of
// the lists) may leave it out, and nothing is held.
export function processingItems(report: AuditReport, student: Student, rules: Rules, classified?: readonly ClassifiedCourse[], todayIso?: string): ProcessingItems {
  classified ??= classify(student, rules).classified;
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
  // The rows each request shows as its evidence, in the order it prints them
  // (DGS 2026-12-19): the qualifier, its parts, then §4.2's nine Notre Dame
  // credits; for the master's degree, the award's own row — which states the
  // Oral Candidacy Exam's date as the student entered it — and the GPA
  // (Ph.D.), or the GPA and the 30 credits the application rests on (MSCSE).
  // A date line (the research component, the exam itself) is never evidence:
  // the page does not check it.
  const tables = (ids: readonly string[]) => requirementTables(report, student, rules, ids, classified);
  const qualifierIds = ['phd.qualifier', ...report.requirements.filter((r) => r.id.startsWith('phd.qualifier.core.')).map((r) => r.id), 'phd.qualifier.categories', 'phd.credits.nd'];
  const mastersReady = msAlongTheWay || msCandidacyDue;
  const qualifierTables = qualifierFormDue ? tables(qualifierIds) : undefined;
  const evidence: Record<GradAdminRequestKind, StandingTable[]> = {
    transfer: [],
    qualifier: qualifierTables?.rows ?? [],
    masters: mastersReady ? tables(report.program === 'phd' ? ['phd.msAlongTheWay', 'shared.gpa'] : ['shared.gpa', 'ms.credits.total']).rows : [],
  };
  // The master's degree rests on the coursework as a whole, which its own
  // rows do not list (the along-the-way row gives totals): its course table
  // is every course the credit rows count.
  const mastersCourseRows = report.program === 'phd' ? ['phd.credits.total', 'phd.credits.regular'] : ['ms.credits.total', 'ms.credits.regular', 'ms.credits.project'];
  const courses: Record<GradAdminRequestKind, CountedCourse[]> = { transfer: [], qualifier: qualifierTables?.courses ?? [], masters: mastersReady ? tables(mastersCourseRows).courses : [] };
  // The numbered actions (DGS 2026-09-28): one per thing the request asks for.
  // The DGS RECOMMENDS a transfer; the Graduate School approves it (Academic
  // Code §4.6 criterion 5; DGS Handbook §10.3.11, the Transfer of Credits
  // eForm) — policy review 2026-10-04, P1-page-text-ui-3; DGS: "Apply the
  // suggested fix". So the Grad Admin is asked to submit the request.
  // Once the semester the student graduates in has begun (P3-import-4 (b)):
  // §5.2 considers a request only before it, so the item asks whether it was
  // sent in time rather than asking for it now; the warning sends the student
  // to the DGS if it was not.
  const closedWindow = report.transferRequestWindowClosed;
  // The tick is the student's own statement (DGS 2026-10-11, item 6).
  const recommendedBy = (t: ProcessingTransfer): string => (t.state === 'approved' ? 'recommended by the DGS for my case, as I ticked' : 'recommended by the DGS in the course rules');
  // A part, with why the rest does not transfer (DGS 2026-10-28).
  const why = (t: ProcessingTransfer): string => {
    const reason = partReason(t, report.transferCap);
    return reason ? ` (${reason})` : '';
  };
  // A transfer is asked for until the student ticks it recorded (DGS
  // 2026-10-15); one decided after the tick is still to submit (#31).
  const toProcess = transfers.filter((t) => t.recorded !== true);
  const components = qualifierCourseComponents(report);
  const actions: Record<GradAdminRequestKind, string[]> = {
    transfer: toProcess.map(
      (t) =>
        `${closedWindow !== undefined ? 'Check whether the Transfer of Credits request was sent before ' + termLabel(closedWindow) + ', the semester I plan to graduate in, for' : 'Submit the Transfer of Credits request to the Graduate School for'} ${courseNameWithTitle(t)} (${t.institution ?? 'another university'}, ${t.termText}) — transfer ${transferAmount(t)}${why(t)}; ${recommendedBy(t)} (§5.2).`,
    ),
    // Always the course components (DGS 2026-12-19): the page does not check
    // the research component, so it never asks to record "the qualifying
    // examination" as a whole (it did until then, once the research row was met).
    qualifier: qualifierFormDue ? ['Record the completion of my qualifier’s course components — the courses are listed below (§4.4).'] : [],
    masters: [
      ...(msAlongTheWay ? ['Process the MSCSE along the way — the self-check, which is the DGS’s review of the award (§3.1), shows its requirements met (§4.5).'] : []),
      // The 30 credits are DGS Handbook §3.21.1's, the application Academic Code
      // §6.1.6's (P4-mscse-2, with P4-text-2's citation); a passed time limit is
      // named beside it (option (b), DGS 2026-10-11).
      ...(msCandidacyDue ? [`Initiate my Application for Admission to Master’s Degree Candidacy (Academic Code §6.1.6) — the self-check shows a 3.0 GPA and 30 credits, counting this semester’s (DGS Handbook §3.21.1)${msLimitPassedClause(report)}.`] : []),
    ],
  };
  const lines: Record<GradAdminRequestKind, string[]> = {
    transfer: [
      ...toProcess.map(
        (t) =>
          `${courseName(t)}${t.institution ? ` (${t.institution})` : ''} — transfer ${transferAmount(t)}${why(t)}, ${closedWindow !== undefined ? `${recommendedBy(t)} — was the request sent before ${termLabel(closedWindow)}, the semester I plan to graduate in? (§5.2)` : `${recommendedBy(t)}, to be submitted to the Graduate School (§5.2)`}`,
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
  const ready: Record<GradAdminRequestKind, boolean> = { transfer: toProcess.length > 0 && firstSemester === undefined, qualifier: qualifierFormDue, masters: mastersReady };
  return {
    transfers,
    transfersOverCap,
    ...(firstSemester !== undefined ? { firstSemester } : {}),
    ...(report.transferCap !== undefined ? { transferCap: report.transferCap } : {}),
    msAlongTheWay,
    qualifierFormDue,
    msCandidacyDue,
    ready,
    actions,
    lines,
    evidence,
    courses,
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

/** The requirement rows with these ids as a request prints them, in the order
 * given (a row the record does not have, or one that does not apply, is left
 * out), and every course they count, once, with the rows it feeds. Each
 * request takes the rows it rests on (DGS 2026-12-19); until then the one
 * processing request tabled every scored row. */
export function requirementTables(
  report: AuditReport,
  student: Student,
  rules: Rules,
  ids: readonly string[],
  // The page passes the render's own, dated classification (blue-team review
  // 2026-10-17, W6); without one, as processingItems reads it.
  classified: readonly ClassifiedCourse[] = classify(student, rules).classified,
): { rows: StandingTable[]; courses: CountedCourse[] } {
  const byId = new Map(report.requirements.map((r) => [r.id, r]));
  // The counted registrations of each course id, in the classifier's order —
  // what `satisfiedBy` lists (countedCourseIds: definite, not superseded).
  // …and only those the report counts: a registration passed below C or cut
  // to nothing by a cap is not the one to print (credit-transfer review
  // 2026-10-28, #55 — the C- row stood in for the A that counted).
  const refused = new Set(report.courseLines.filter((l) => l.mark === 'excluded' && l.entryIndex !== undefined).map((l) => l.entryIndex!));
  const countedById = new Map<string, CourseEntry[]>();
  for (const c of classified) {
    if (c.superseded || c.tier !== 'definite' || refused.has(student.courses.indexOf(c.entry))) continue;
    countedById.set(c.entry.courseId, [...(countedById.get(c.entry.courseId) ?? []), c.entry]);
  }
  const countedEntries = (id: string): CourseEntry[] => countedById.get(id) ?? [];
  const rows = ids.flatMap((id) => {
    const r = byId.get(id);
    return r === undefined || r.status === 'not_applicable' ? [] : [standingTable(r, student, countedEntries)];
  });
  const classifiedByEntry = new Map(classified.map((c) => [c.entry, c]));
  return { rows, courses: rows.length > 0 ? countedCourses(rows, report, student, (c) => classifiedByEntry.get(c)) : [] };
}

export interface GradAdminRequestOptions {
  todayIso: string;
  entryTerm: string;
  /** The "Prior graduate study" choice as the page labels it. */
  priorStudy: string;
  gpa?: number;
  /** The Notre Dame programs (DGS 2026-09-28): `compact` for the subject,
   * `earlier` for the record block. Optional for older callers. */
  history?: ProgramHistory;
  /** "Checked with: …" — what the request was checked with (src/ui/stamp.ts;
   * DGS 2026-10-11, item 8), the request's last line, below the do-not-modify
   * line. Optional for older callers. */
  stamp?: string;
}

/** One copied request: its subject and the two clipboard flavours. */
export interface BuiltGradAdminRequest {
  kind: GradAdminRequestKind;
  subject: string;
  text: string;
  html: string;
}

/** What the card, Next steps and the advisor summary read: what is ready, and
 * the email built for each request that is. */
export interface GradAdminRequests {
  items: ProcessingItems;
  requests: Partial<Record<GradAdminRequestKind, BuiltGradAdminRequest>>;
}

/** The Grad Admin processes; the DGS decides — so the second paragraph says
 * why the request comes to this reader. */
const WHY_LABEL = 'Why I am writing to you';

export function gradAdminRequests(
  report: AuditReport,
  student: Student,
  rules: Rules,
  opts: GradAdminRequestOptions,
  classified?: readonly ClassifiedCourse[],
): GradAdminRequests {
  const items = processingItems(report, student, rules, classified, opts.todayIso); // dated: the credit transfer waits for the first semester (DGS 2026-12-20)
  // No handbook sections anywhere in a request to the Grad Admin (DGS
  // 2026-10-28: "Grad Admin is familiar with the handbook. No need to refer
  // to handbook sections").
  const bare = (s: string): string => withoutCitations(s);
  const p = student.program;
  // "…toward my Ph.D." — the degree's own full stop ends the sentence.
  const towardDegree = p === 'mscse' ? 'toward my MSCSE.' : 'toward my Ph.D.';
  const history = opts.history?.compact ?? `${programShort(report.program)}, entered ${opts.entryTerm}`;
  const asOf = formatYmdLong(opts.todayIso.slice(0, 10)) ?? opts.todayIso.slice(0, 10);
  // Mid-sentence, lower-cased — not an acronym ("MSCSE at Notre Dame …", P3-prior-programs-6).
  const prior = /^[A-Z]{2}/.test(opts.priorStudy) ? opts.priorStudy : opts.priorStudy.charAt(0).toLowerCase() + opts.priorStudy.slice(1);
  const earlier = opts.history?.earlier ?? '';
  // One closing, with no exception for the MSCSE along the way (DGS
  // 2026-11-05: "let all be informational only").
  const closing = 'Generated by the CSE degree self-check tool (alpha version under testing; informational only — every decision rests with the DGS).';
  // The record's facts, the last block below the line of every request. They
  // opened the request as bullets from 2026-10-28 until 2026-12-19 (DGS:
  // "Simplify the texts … the portion that students can revise"): where the
  // courses came from and whose statements the dates and ticks are (DGS
  // 2026-10-11, item 6) still go to the Grad Admin, below what is asked.
  const sources = courseSources(student);
  const about = [
    `Program: ${programShort(report.program)}, entered ${opts.entryTerm}`,
    ...(earlier ? [earlier.replace(/\.$/, '')] : []),
    `Prior study: ${prior}`,
    // The first semester, no grade yet: no GPA exists (DGS 2026-10-14).
    `GPA: ${report.noGpaYet ? 'none yet' : opts.gpa !== undefined ? gpaText(opts.gpa) : 'not entered yet'}`,
    ...(sources !== undefined ? [`Courses: ${sources}`] : []),
    ...(hasOwnStatements(student) ? ['Milestone dates and ticked approvals: my own entries'] : []),
    `Checked with the CSE degree self-check on ${asOf}`,
  ].map(bare);

  type Section = { heading: string; /** One of the qualifier's components (htmlRequirementBlock `part`). */ part?: boolean; badge?: { word: string; color: StandingColor }; deadline?: StandingTable['deadline']; columns?: string[]; table?: string[][]; lines?: string[]; plain?: string[] };

  // ---- plain text ----
  // Plain text has no colour: the badge is a [WORD] tag before the heading,
  // and a near or passed deadline a "!!" line under it (email-html.ts — the
  // advisor summary prints the same). A requirement is a block (DGS
  // 2026-09-28 evening): the tag and the heading, its deadline and evidence
  // lines indented beneath. The heading is "title (§)"; the block wants them apart.
  const split = (heading: string): { title: string; section: string } => {
    // A section of the Graduate School's documents too — "(Academic Code
    // §6.2.4)" read as no section and printed "()" (2026-10-04).
    const m = /^(.*) \(((?:Academic Code |DGS Handbook )?§[^)]*)\)$/.exec(heading);
    return m ? { title: m[1]!, section: m[2]! } : { title: heading, section: '' };
  };
  const textSection = (s: Section): string =>
    (s.badge
      ? `${textRequirementBlock({ word: s.badge.word, title: split(s.heading).title, section: '', lines: s.plain?.map(bare), deadline: s.deadline ? { text: s.deadline.text, alert: s.deadline.alert } : undefined })}\n`
      : `${upperHeading(bare(s.heading))}\n`) +
    (s.table && s.columns ? `${s.table.length > 0 && s.badge ? '    ' : ''}${s.columns.join('\t')}\n${s.table.map((r) => `${s.badge ? '    ' : ''}${r.map(bare).join('\t')}`).join('\n')}\n` : '') +
    (s.lines && s.lines.length > 0 ? s.lines.map((l) => `- ${bare(l)}`).join('\n') + '\n' : '') +
    '\n';

  // ---- HTML ----
  // The advisor summary's look (DGS 2026-09-28: the same style in both; the
  // app's of 2026-12-22 since 2026-12-23): email-html.ts draws both.
  const htmlTable = (columns: string[], rows: string[][]): string => htmlDataTable(columns, rows.map((r) => r.map(bare)));
  const htmlList = (tag: 'ol' | 'ul', items: string[]): string => `<${tag} style="margin:8px 0 0;padding-left:24px">${items.map((i) => `<li style="margin:3px 0">${esc(bare(i))}</li>`).join('')}</${tag}>`;
  const htmlSection = (s: Section): string =>
    (s.badge
      ? htmlRequirementBlock({ word: s.badge.word, color: s.badge.color, title: split(s.heading).title, section: '', lines: s.plain?.map(bare), deadline: s.deadline ? { text: s.deadline.text, alert: s.deadline.alert } : undefined, part: s.part, inner: s.table && s.columns ? htmlTable(s.columns, s.table) : undefined })
      : htmlHeading(bare(s.heading)) + (s.table && s.columns ? htmlTable(s.columns, s.table) : '')) +
    (s.lines ? htmlList('ul', s.lines) : '');

  // One skeleton for the three (DGS 2026-09-28: the same in every email): the
  // student line, the opening — what is asked, why of this reader, what
  // happens next (DGS 2026-12-19) — what is attached, the numbered actions,
  // the sign-off; the evidence and the record's facts below the line.
  // "Oral Candidacy Exam (OCE)" once per flavour, then "OCE" (2026-09-06 evening).
  const assemble = (kind: GradAdminRequestKind, subject: string, opening: RequestOpening, notes: readonly string[], sections: Section[]): BuiltGradAdminRequest => {
    const actions = items.actions[kind];
    const open: RequestOpening = { ...opening, ask: bare(opening.ask), why: bare(opening.why), next: bare(opening.next) };
    const said = notes.map(bare);
    const all: Section[] = [...sections, { heading: 'About this record', lines: about }];
    const text =
      `Subject: ${subject}\n\nDear Grad Admin,\n\n${STUDENT_LINE}\n\n${openingText(open)}\n${said.map((n) => `${n}\n`).join('')}\n` +
      `${ACTION_HEADING.toUpperCase()}\n${actions.map((a, i) => `${i + 1}. ${bare(a)}`).join('\n')}\n\nThank you!\n\n` +
      `${EDITABLE_MARKER}\n${MARKER_DIVIDER}\n${DO_NOT_MODIFY_MARKER}\n\n` +
      all.map(textSection).join('') +
      `${closing}\n${opts.stamp ? `${opts.stamp}\n` : ''}`;
    const html = htmlMessage(
      `<p>Subject: ${esc(subject)}</p><p>Dear Grad Admin,</p>${studentLineHtml()}${openingHtml(open)}${said.map((n) => `<p><strong>${esc(n)}</strong></p>`).join('')}` +
        htmlCallout(ACTION_HEADING, htmlList('ol', actions)) +
        `<p>Thank you!</p><p><strong>${esc(EDITABLE_MARKER)}</strong></p><hr><p><strong>${esc(DO_NOT_MODIFY_MARKER)}</strong></p>` +
        all.map(htmlSection).join('') +
        htmlSmallPrint([esc(closing), ...(opts.stamp ? [esc(opts.stamp)] : [])]),
    );
    return { kind, subject: decisionWording(p, subject), text: decisionWording(p, shortenAfterFirst(text)), html: decisionWording(p, shortenAfterFirst(html)) };
  };

  // The rows a request rests on, each with what satisfies it: ONE course
  // table (DGS 2026-09-28), then a block per requirement — the page's status
  // word as a coloured badge, and its deadline highlighted when it is this
  // semester, next semester, or already past.
  const evidenceSections = (kind: GradAdminRequestKind, courseHeading: string): Section[] => [
    ...(items.courses[kind].length > 0
      ? [
          {
            heading: courseHeading,
            columns: ['Course', 'Title', 'Credits', 'Grade', 'Term', 'Where', 'Counts toward', 'Source'],
            table: items.courses[kind].map((c) => [c.courseId, c.title, c.credits, c.grade, c.term, c.where, c.countsToward.join('; '), c.source]),
          },
        ]
      : []),
    ...items.evidence[kind].map((t) => ({ heading: t.heading, part: t.id.startsWith('phd.qualifier.'), badge: { word: t.word, color: t.color }, deadline: t.deadline, plain: t.lines, ...(t.rows.length > 0 ? { columns: t.columns, table: t.rows } : {}) })),
  ];

  const requests: GradAdminRequests['requests'] = {};

  // ---------- 1. the credit transfer (§5.2) ----------
  if (items.ready.transfer) {
    const toSubmit = items.transfers.filter((t) => t.recorded !== true);
    const one = toSubmit.length === 1;
    // Once the semester of graduation has begun the window has closed, and the
    // request asks whether it was sent in time (policy review round 4,
    // P4-transfer-1; DGS 2026-10-12).
    const closed = report.transferRequestWindowClosed;
    const opening: RequestOpening =
      closed !== undefined
        ? {
            ask: `I am asking you to check whether my credit transfer request for the ${one ? 'course' : 'courses'} listed below reached the Graduate School before ${termLabel(closed)}, the semester I plan to graduate in.`,
            whyLabel: WHY_LABEL,
            why: `the department asks students to send a credit transfer request to the Grad Admin, and a request is considered only before the semester of graduation. The DGS (in cc) has already recommended ${one ? 'this course' : 'these courses'} for transfer.`,
            next: 'you tell me whether the request was sent in time. If it was not, I will ask the DGS what can still be done.',
          }
        : {
            ask: `I am asking you to start the transfer of the ${one ? 'course' : 'courses'} listed below to my Notre Dame record, so that ${one ? 'it counts' : 'they count'} ${towardDegree}`,
            whyLabel: WHY_LABEL,
            why: `the department asks students to send a credit transfer request to the Grad Admin. The DGS (in cc) has already recommended ${one ? 'this course' : 'these courses'} for transfer; the Graduate School makes the final decision.`,
            next: 'you submit the Transfer of Credits request to the Graduate School. Once it is approved and the credit is on my Notre Dame record, I mark it as recorded in the degree self-check. If any of it is already on my record, please let me know.',
          };
    // The official transcript goes from the registrar straight to the Graduate
    // School (DGS 2026-10-04, P1-page-text-ui-5); the attached PDFs are copies.
    // Which imported transcripts were unofficial copies (DGS 2026-10-03) — not
    // for official processing (DGS 2026-10-16).
    const unofficial = unofficialTranscriptNote(student.courses, 'gradAdmin');
    const notes = [`${ALL_TRANSCRIPTS_ATTACHED}; the official transcripts go directly from each university’s registrar to the Graduate School.`, ...(unofficial ? [unofficial] : [])];
    const sections: Section[] = [];
    // A `yes` in the course rules the DGS may not have meant (DGS 2026-10-04,
    // P1-sheet-48 / -c2: "a warning needs to be shown to ADGS/DGS/Grad Admin"):
    // the first thing below the line, before the transfer tables. Not an item to process.
    if ((report.staffChecks ?? []).length > 0) sections.push({ heading: 'Please check before processing', lines: report.staffChecks! });
    const TRANSFER_COLUMNS = ['University', 'Course', 'Title', 'Credits', 'ND credits', 'Grade', 'Term', 'Source'];
    const transferRow = (t: ProcessingTransfer): string[] => [
      t.institution ?? '',
      t.courseId,
      t.title ?? '',
      String(t.credits),
      // Always the credits to transfer (DGS 2026-10-28: "Do not leave them empty").
      `${formatCredits(t.cappedCredits ?? t.ndCredits ?? t.credits)}${t.cappedCredits !== undefined ? ` (${partReason(t, items.transferCap)})` : ''}`,
      t.grade,
      t.termText,
      t.source,
    ];
    // Recommended by the DGS, approved by the Graduate School (2026-10-04,
    // P1-page-text-ui-3): the sections say which step is asked for.
    const lead = closed !== undefined ? `Transfer credit — was the request sent to the Graduate School before ${termLabel(closed)}, the semester I plan to graduate in? (§5.2)` : 'Transfer credit to submit to the Graduate School (§5.2)';
    const pre = toSubmit.filter((t) => t.state === 'pre-approved');
    const approved = toSubmit.filter((t) => t.state === 'approved');
    if (pre.length > 0) sections.push({ heading: `${lead} — recommended by the DGS in the course rules`, columns: TRANSFER_COLUMNS, table: pre.map(transferRow) });
    if (approved.length > 0) sections.push({ heading: `${lead} — recommended by the DGS for my case, as I ticked`, columns: TRANSFER_COLUMNS, table: approved.map(transferRow) });
    // Nothing to do for those ticked as recorded (DGS 2026-10-15; per transfer
    // since #31): listed so the same credit is not submitted twice.
    const recordedTransfers = items.transfers.filter((t) => t.recorded === true);
    if (recordedTransfers.length > 0)
      sections.push({ heading: 'Transfer credit the Graduate School approved (§5.2) — on my record, as I ticked', columns: TRANSFER_COLUMNS, table: recordedTransfers.map(transferRow) });
    // Over the cap: for the record, not to submit (P3-prior-programs-5) — one
    // section per cap that cut them (DGS 2026-10-27: the non-CSE allowance too).
    const overCapGroups = new Map<string, ProcessingTransfer[]>();
    for (const t of items.transfersOverCap) overCapGroups.set(t.cutBy ?? '', [...(overCapGroups.get(t.cutBy ?? '') ?? []), t]);
    for (const [cutBy, group] of overCapGroups) {
      const named = group.map((t) => `${courseName(t)}${t.institution ? ` (${t.institution}, ${t.termText})` : ''}`).join('; ');
      sections.push(
        cutBy === ''
          ? {
              heading: `Not submitted — over the ${items.transferCap !== undefined ? `${formatCredits(items.transferCap)}-credit ` : ''}transfer cap`,
              // The fill order is the self-check's (posted credit, then CSE
              // courses, then the rest — allocate.ts), not term order (credit-
              // transfer review 2026-10-28, #33): say only that it is its choice.
              lines: [`${named} — which courses fill it is the self-check’s choice, not a ruling; the DGS may choose.`],
            }
          : group[0]!.cutUnknown
            ? { heading: 'Not submitted — cannot be checked yet', lines: [`${named} — ${cutBy}.`] }
            : {
                heading: `Not submitted — ${cutBy}`,
                lines: [`${named} — which courses fill it is the self-check’s choice, not a ruling; the DGS may choose.`],
              },
      );
    }
    requests.transfer = assemble('transfer', `Credit transfer request (degree self-check) — ${history}`, opening, notes, sections);
  }

  // ---------- 2. the qualifier's completion (§4.4) ----------
  // §4.4: "When the student has completed the qualifier course requirement,
  // they must notify the CSE DGS office by filing the appropriate form." The
  // handbook names no form, so the request asks the Grad Admin to record the
  // completion and to say if one is needed (docs/HANDBOOK-REVISIONS.md).
  if (items.ready.qualifier) {
    // Always the course components (DGS 2026-12-19): the page no longer
    // checks the research component, so it never says the whole examination
    // is complete ("…completed the Ph.D. qualifying examination" until then,
    // once the research row was met too).
    const opening: RequestOpening = {
      ask: 'I am asking you to record that I have completed the course components of the Ph.D. qualifying examination.',
      whyLabel: WHY_LABEL,
      why:
        `the department asks students to notify the office when they complete the qualifier’s course requirement, and you keep the official record. The degree self-check shows the course components complete: ${qualifierCourseComponents(report)}. ` +
        // The research component has the advisor's own form (§4.4.3).
        'The research component is separate — my advisor files its own form. The DGS is in cc.',
      next: 'you check the courses listed below against my record and record the completion. If you need a form or anything else from me, please tell me; if it is already recorded, a short reply is enough. I then enter the date in the degree self-check.',
    };
    requests.qualifier = assemble('qualifier', `Qualifier completion to record (degree self-check) — ${history}`, opening, [`${ALL_TRANSCRIPTS_ATTACHED}.`], evidenceSections('qualifier', 'Courses that complete the qualifier’s course components'));
  }

  // ---------- 3. the master's degree (§3.1, §4.5; Academic Code §6.1.6) ----------
  if (items.ready.masters) {
    const phd = report.program === 'phd';
    // What is asked is said once, in the opening and the numbered actions
    // (P3-cse-3-2, DGS 2026-10-07: the self-check is §3.1's DGS review of the
    // award); below the line are the rows it rests on and the courses counted.
    const sections: Section[] = [];
    sections.push(...evidenceSections('masters', 'Courses counted so far'));
    // The Graduate School's last condition in the student's own words, on the
    // MSCSE's request once every requirement is met or the semester is named
    // (Academic Code §3.7; DGS Handbook §3.23.1 — policy review 2026-10-03,
    // P1-residency-enrollment-c6; the named semester 2026-10-04,
    // P2-dh-3.21-3.24-24). A reminder, not an item to process. A Ph.D.
    // student's semester of graduation is the dissertation's, which the app
    // does not process (DGS 2026-12-19).
    const g = report.graduation;
    if (!phd && (g !== undefined || allRequirementsMet(report))) {
      sections.push({
        // Both sources (P3-emails-8): §3.7 is Roll Call and registration, DGS
        // Handbook §3.23.1 the "at least one credit hour".
        heading: 'Semester of graduation (Academic Code §3.7; DGS Handbook §3.23.1)',
        lines: [
          g === undefined
            ? 'I will be registered for at least one credit hour (a zero-credit course in a summer session) and complete ND Roll Call in the semester I graduate.'
            : g.incompletes !== undefined && g.incompletes.length > 0
              ? // An I in that semester (P3-dh-3.1-3.13-3; DGS Handbook §3.23.1).
                `I plan to graduate in ${termLabel(g.term)}, but ${g.incompletes.join(', ')} ${g.incompletes.length === 1 ? 'is' : 'are'} graded I in that semester — the degree is conferred only with no I grades in it, so I will have ${g.incompletes.length === 1 ? 'the grade' : 'the grades'} made final first (DGS Handbook §3.23.1)${g.registered ? '' : `; I will also register for at least one credit hour${g.term.season === 'summer' ? ' (a zero-credit course is enough in a summer session)' : ''} and complete ND Roll Call then`}.`
              : g.registered
                ? `I plan to graduate in ${termLabel(g.term)}; I am registered for it (${formatCredits(g.registeredCredits)} credits entered) and will complete ND Roll Call then.`
                : `I plan to graduate in ${termLabel(g.term)}; I will register for at least one credit hour${g.term.season === 'summer' ? ' (a zero-credit course is enough in a summer session)' : ''} and complete ND Roll Call then.`,
        ],
      });
    }
    const opening: RequestOpening = phd
      ? {
          ask: 'I would like to receive the MSCSE that Ph.D. students can be awarded along the way, and I am asking you to process it.',
          whyLabel: WHY_LABEL,
          // The exam's date is the student's own statement since 2026-12-19
          // (the page does not check the OCE), so the sentence says who says
          // what: the student passed it; the self-check shows the coursework.
          why: 'I have passed the Oral Candidacy Exam (OCE) — the date below is as I entered it — and the degree self-check shows the M.S. coursework for the MSCSE along the way completed at Notre Dame; you process the award. The DGS is in cc.',
          next: items.msCandidacyDue
            ? 'you start my Application for Admission to Master’s Degree Candidacy with the Graduate School, which every master’s degree needs, and process the award. Please tell me the deadline and anything you need from me. I then enter the application’s date in the degree self-check.'
            : 'you process the award; my Application for Admission to Master’s Degree Candidacy is already submitted. Please tell me if you need anything from me.',
        }
      : {
          ask: `I am asking you to start my Application for Admission to Master’s Degree Candidacy${g !== undefined ? ` — I plan to graduate in ${termLabel(g.term)}` : ''}.`,
          whyLabel: WHY_LABEL,
          why: `the Graduate School requires this application before it awards a master’s degree, and it reaches the Graduate School through the department. The degree self-check shows a cumulative GPA of 3.0 or better and 30 credits, counting this semester’s${msLimitPassedClause(report)}. The DGS is in cc.`,
          next: 'you submit the application by the Graduate School calendar’s deadline for the semester I graduate in. Please tell me if you need anything from me. I then enter its date in the degree self-check.',
        };
    requests.masters = assemble('masters', `${phd ? 'MSCSE along the way' : 'Master’s candidacy application'} (degree self-check) — ${history}`, opening, [`${ALL_TRANSCRIPTS_ATTACHED}.`], sections);
  }

  const voiced = (lines: string[]): string[] => lines.map((l) => decisionWording(p, l));
  return { items: { ...items, lines: { transfer: voiced(items.lines.transfer), qualifier: voiced(items.lines.qualifier), masters: voiced(items.lines.masters) } }, requests };
}
