// Which transcripts a record still waits for (DGS 2026-12-27). Students
// imported their Notre Dame transcript and did not know that the earlier ones
// belong on the page too. So while one is missing, the list of them stands
// where the results would, until every one is in or the student presses
// "Continue without them for now" — and then the results say what is missing
// (DGS, in Korean, choosing this over a page that shows no result at all until
// every transcript is in: some students cannot get one at once).
//
// This module says which transcripts are wanted and how each stands; it draws
// nothing. The list (transcripts-first.ts), the line on the results, the bar of
// a phone, the two request cards, the advisor summary and the next step
// (next-step.ts) all read it, so they cannot disagree.
import { isNotreDameInstitution } from '../data/external.ts';
import type { CourseEntry, Student } from '../engine/types.ts';
import { DEGREE_SLOTS, inSlot, ndRowLabel, ndTranscriptSkippable, previousRowsShownWith, slotLabelFor, type DegreeLevel } from './external-rows.ts';
import { skippedOf, type PendingId } from './next-step.ts';
import { andList, plural } from './words.ts';

export interface WantedTranscript {
  /** The step next-step.ts knows it by: `import.nd`, or `import:<row>`. */
  id: PendingId;
  /** Its row's name in the Transcripts card. */
  label: string;
  /** `in`: courses of it are on the record, imported or typed by hand.
   * `skipped`: the student pressed its Skip. */
  state: 'in' | 'skipped' | 'missing';
  /** How many courses of it are on the record. */
  courses: number;
  /** What it is needed for: a clause, read after “Missing — ”. */
  why: string;
}

/** The step the earlier-degrees questions stand for among the missing ones:
 * until they are answered, which other transcripts are wanted is not known. */
export const EARLIER_OPEN: PendingId = 'step:earlier-degrees';

/** The steps this record skipped, as the page counts them: the Notre Dame
 * transcript's Skip only while a Previous row is on the page — with none it is
 * the one transcript, so a Skip saved before the earlier-degrees answer changed
 * no longer keeps it from being the next step (DGS 2026-12-08: "it cannot be
 * skipped"). */
export function skipsOf(s: Student): Set<PendingId> {
  const out = skippedOf(s);
  if (!ndTranscriptSkippable(s)) out.delete('import.nd');
  return out;
}

/** A graduate course from another university typed in by hand. The form asks
 * whether it was taken as a graduate student, not in which program, so it
 * stands for whichever graduate transcript is wanted: a student who types the
 * courses is not asked for the PDF. */
const typedGraduate = (c: CourseEntry): boolean =>
  c.origin === 'transfer' && c.fromNdTranscript !== true && c.imported === undefined && c.degreeLevel === undefined && !isNotreDameInstitution(c.institution);

/** The transcripts this student's answers ask for, in the card's order: the
 * Notre Dame one always, and the Previous rows on the page — not a row only an
 * import under way keeps there. Of the two graduate
 * rows, an empty one beside one that holds courses is wanted only where the
 * student said they have one of each; otherwise the answer names one graduate
 * degree, and its transcript is in (DGS 2026-10-27). */
export function wantedTranscripts(student: Student): WantedTranscript[] {
  const skipped = skipsOf(student);
  const rows = previousRowsShownWith(student, []);
  const typed = student.courses.filter(typedGraduate).length;
  const held = (level: DegreeLevel): number => student.courses.filter((c) => inSlot(c, level)).length;
  const oneOfEach = (student.background ?? student.backgroundDraft)?.elsewhereDegree === 'both';
  const entry = (id: PendingId, label: string, courses: number, why: string): WantedTranscript => ({ id, label, courses, why, state: courses > 0 ? 'in' : skipped.has(id) ? 'skipped' : 'missing' });
  const graduateIn = held('masters') + held('phd') > 0;
  return [
    entry('import.nd', ndRowLabel(student), student.courses.filter((c) => c.origin === 'nd' || c.fromNdTranscript === true).length, 'it has your Notre Dame courses, grades and GPA.'),
    ...DEGREE_SLOTS.filter(({ level }) => rows.includes(level))
      .map(({ level }) => ({ level, courses: held(level) || (level === 'bachelors' ? 0 : typed) }))
      .filter(({ level, courses }) => level === 'bachelors' || courses > 0 || oneOfEach || !graduateIn)
      .map(({ level, courses }) =>
        entry(
          `import:${level}`,
          slotLabelFor(level, student),
          courses,
          level === 'bachelors'
            ? 'an undergraduate course can satisfy core knowledge (§4.4.1).'
            : `its courses can transfer (§5.2)${student.program === 'phd' ? ' and satisfy core knowledge (§4.4.1)' : ''}.`,
        ),
      ),
  ];
}

export interface TranscriptsState {
  wanted: WantedTranscript[];
  /** Wanted, not on the record, not skipped. */
  missing: WantedTranscript[];
  skipped: WantedTranscript[];
  /** The earlier degrees are not answered (a file saved before they were asked). */
  earlierOpen: boolean;
}

export function transcriptsState(student: Student): TranscriptsState {
  const earlierOpen = student.background === undefined;
  // Unanswered, the Previous rows cannot be imported into yet, nor are they
  // known to be needed: the question stands for them.
  const wanted = wantedTranscripts(student).filter((t) => !earlierOpen || t.id === 'import.nd' || t.state === 'in');
  return { wanted, missing: wanted.filter((t) => t.state === 'missing'), skipped: wanted.filter((t) => t.state === 'skipped'), earlierOpen };
}

/** What the results wait for. */
export function waitingFor(state: TranscriptsState): PendingId[] {
  return [...state.missing.map((t) => t.id), ...(state.earlierOpen ? [EARLIER_OPEN] : [])];
}

/** The transcripts the page still asks for, for the next step: the missing ones
 * and the skipped ones, whose Import stays (next-step.ts `stillToDo` leaves the
 * skipped out). */
export function askedTranscripts(student: Student): PendingId[] {
  return wantedTranscripts(student).filter((t) => t.state !== 'in').map((t) => t.id);
}

/** What "Continue without them for now" was pressed for (state.ts keeps it for
 * the visit). */
export interface ContinuedWithout {
  /** What the results waited for then. */
  ids: PendingId[];
  /** Nothing was entered yet: the student went on to look at what the degree
   * asks for, not at results. */
  newRecord: boolean;
}

/** Whether the list stands where the results would. Continue lasts for what was
 * missing when it was pressed: a transcript asked for since — another answer, a
 * Remove — brings the list back. So does the first entry on a record it was
 * pressed on while empty: that is when a student with only the Notre Dame
 * transcript in has to learn of the others. */
export function listComesFirst(state: TranscriptsState, continued: ContinuedWithout | undefined, newRecord: boolean): boolean {
  const waiting = waitingFor(state);
  if (waiting.length === 0) return false;
  if (continued === undefined || (continued.newRecord && !newRecord)) return true;
  return waiting.some((id) => !continued.ids.includes(id));
}

// ---------- the words (W-CL1208 and after; docs/WORDING-REVIEW.md) ----------

const them = (n: number): string => (n === 1 ? 'it' : 'them');

/** The list's heading. */
export function listHeading(state: TranscriptsState): string {
  return state.wanted.length === 1 && !state.earlierOpen ? 'Import your transcript to see your results' : 'Import all your transcripts to see your results';
}

/** How many are missing, under the heading; nothing where the heading says it
 * (one transcript, or only the question about the earlier degrees). */
export function missingCount(state: TranscriptsState): string | undefined {
  const { wanted, missing } = state;
  if (missing.length === 0 || wanted.length === 1) return undefined;
  if (missing.length === wanted.length) return `${wanted.length === 2 ? 'Both' : `All ${wanted.length}`} are still missing.`;
  return `${missing.length} of ${wanted.length} ${missing.length === 1 ? 'is' : 'are'} still missing.`;
}

/** The bar at the foot of a phone, where the score stands otherwise. */
export function missingInBar(state: TranscriptsState): string {
  return state.missing.length === 0 ? 'Your earlier degrees are not answered' : `${plural(state.missing.length, 'transcript')} missing`;
}

/** The button that shows the results all the same. */
export function continueLabel(state: TranscriptsState): string {
  return state.missing.length === 0 ? 'Continue without answering for now' : `Continue without ${them(state.missing.length)} for now`;
}

/** What that means for the results. */
export function continueNote(state: TranscriptsState): string {
  return state.missing.length === 0 ? 'Your results may leave out courses from another university.' : `Your results will leave out the courses on ${them(state.missing.length)}.`;
}

/** Why Print and "Send summary to advisor" wait. */
export function resultsWaitNote(state: TranscriptsState): string {
  return `Your results are not shown yet: ${missingInBar(state).replace(/^Your/, 'your')}. ${state.missing.length === 0 ? 'Answer them' : `Import ${them(state.missing.length)}`}, or press “${continueLabel(state)}” first.`;
}

/** On the results, while something is missing: what, and what that means. */
export function notImportedLine(state: TranscriptsState): string | undefined {
  const { missing, earlierOpen } = state;
  const parts = [
    ...(missing.length > 0 ? [`Not imported yet: ${andList(missing.map((t) => t.label))}. ${missing.length === 1 ? 'Its' : 'Their'} courses are not in these results.`] : []),
    ...(earlierOpen ? ['Your earlier degrees are not answered yet, so courses from another university may be missing here.'] : []),
  ];
  return parts.length > 0 ? parts.join(' ') : undefined;
}

/** …and what the student skipped, said without an alarm. */
export function skippedLine(state: TranscriptsState): string | undefined {
  return state.skipped.length > 0 ? `Skipped: ${andList(state.skipped.map((t) => t.label))}.` : undefined;
}

/** The card a warning stands on: the review request's, which has one request, or
 * the Grad Admin's, which has several. */
export type RequestCard = 'review' | 'gradadmin';

/** On a request card, while something is missing (DGS 2026-12-27, in Korean: the
 * app does not know all the coursework then, so a request may be incomplete or
 * disabled — asked for the Grad Admin's card, then for the review request's).
 * The buttons work as they did: this says why one may be inactive, or what an
 * email may lack. `answersDecide`: the review request already lists courses the
 * earlier degrees decide about, and those are not answered (UI review,
 * 2026-10-08) — it may list too much as well. */
export function requestsLackLine(state: TranscriptsState, card: RequestCard, answersDecide = false): string | undefined {
  const { missing, earlierOpen } = state;
  if (missing.length === 0 && !earlierOpen) return undefined;
  const facts = [
    ...(missing.length > 0 ? [`Not imported yet: ${andList(missing.map((t) => t.label))}.`] : []),
    ...(earlierOpen ? ['Your earlier degrees are not answered yet.'] : []),
  ].join(' ');
  const until = earlierOpen ? 'Until then' : `Until ${missing.length === 1 ? 'it is' : 'they are'} in`;
  return `${facts} ${until}, this page does not see all your coursework, so ${card === 'review' ? 'this' : 'a'} request may be incomplete or ${answersDecide ? 'list courses that need no review' : 'its button inactive'}.`;
}

/** The advisor summary's account of both, after where the courses came from. */
export function missingForSummary(state: TranscriptsState): string | undefined {
  const names = [...state.missing.map((t) => t.label), ...state.skipped.map((t) => `${t.label} (I skipped it)`)];
  return names.length > 0 ? `Not imported: ${andList(names)}. ${names.length === 1 ? 'Its' : 'Their'} courses are not in these results.` : undefined;
}
