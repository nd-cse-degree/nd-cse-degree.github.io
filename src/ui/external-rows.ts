// The Previous rows of the Transcripts card — undergraduate, Master's, Ph.D. —
// as the page draws them before any file is chosen: the earlier-degrees line,
// and per row its Import, what is on file with its Remove, the Skip, and the
// message of an import that failed. Composed into the card by app.ts.
//
// What exists only once a file was chosen — the reading, the offer to read a
// scan, the preview, the Add — is external-upload.ts (2026-12-24, DGS: “make
// the app and the course site more lightweight”). It loads as the PDF reader
// does: started by the Import click, while the file picker is open, and waited
// for in the file's change handler. So a file of it that cannot load is one
// more reader that could not, and the row says so in the words it already had.
// A preview, a scan waiting for the OCR choice and OCR in flight exist only
// after that load: a page without `importer` has none to draw.
import { deciderTitle } from '../engine/decider.ts';
import { normalizeUniversity } from '../data/external.ts';
import { compareTerm, termBefore, termIndex } from '../engine/term.ts';
import type { Rules } from '../data/types.ts';
import type { CourseEntry, LeftOutCourse, Program, Student, Term } from '../engine/types.ts';
import { asksOneTranscript, describeBackground, isFourPlusOne, mastersAtBachelors, openBackgroundDialog, priorSlotsFor, priorSlotsForDraft } from './background.ts';
import { earlierDegreesState, forgetReadings, restoreEarlierDegrees, restorePriorMs } from './background-read.ts';
import { blockRowBack } from './nd-posted.ts';
import { addLeftOut, forgetLeftOut } from './left-out.ts';
import { BROWSER_TOO_OLD_FOR_PDFS, PASSWORD_PROTECTED_PDF, READ_BUT_NOT_SHOWN, browserTooOldForPdfs, isPasswordProtected } from './pdf-support.ts';
import { APP_UPDATED_MESSAGE, appWasReplaced } from './app-updated.ts';
import { EARLIER_DEGREES_FIRST_NOTE, el, inactiveButton, SIMULATION_IMPORT_NOTE } from './dom.ts';
import { abandonReads, busyNote, endRead, readingTranscript, readIsCurrent, startRead } from './reads-in-flight.ts';
import { rareFold } from './form-helpers.ts';

export type DegreeLevel = NonNullable<CourseEntry['degreeLevel']>;
/** external-upload.ts, once an Import loaded it. */
let importer: typeof import('./external-upload.ts') | undefined;
async function loadImporter(): Promise<typeof import('./external-upload.ts')> {
  importer ??= await import('./external-upload.ts');
  return importer;
}

/** What the Notre Dame row is called, which depends on the program the student
 * picked at the top (DGS 2026-09-11). A 4+1 student holds several Notre Dame
 * transcripts; the row wants the one for the program they are in now. */
export function ndRowLabel(student: Student): string {
  // "Current" (DGS 2026-09-11): this row is for the program the student is in
  // now — and, since 2026-09-22, for the earlier Notre Dame degrees too: they
  // are on the same insideND transcript, which is imported here once.
  return student.program === 'mscse' ? 'Current ND Unofficial MSCSE Transcript' : 'Current ND Unofficial Ph.D. Transcript';
}

export const DEGREE_SLOTS: { level: DegreeLevel; label: string }[] = [
  { level: 'bachelors', label: 'Previous Undergraduate Transcript' },
  { level: 'masters', label: 'Previous Master’s Transcript' },
  { level: 'phd', label: 'Previous Ph.D. Transcript' },
];

/** An import that failed (usability review 2026-09-05, item 6): a persistent
 * message under the slot row instead of a 4-second toast. Cleared by the next
 * import or Dismiss.
 * `reload`: the message offers "Reload the page" — a newer version replaced
 * this page and its reader could not load (DGS 2026-12-05, app-updated.ts). */
let importError: { slot: DegreeLevel; message: string; reload?: boolean } | undefined;
/** An import that failed: the message under the slot row, focused (item 6). */
export function failSlot(slot: DegreeLevel, message: string, args: Pick<ExternalCardArgs, 'render' | 'dismissToast'>, reload = false): void {
  importError = { slot, message, ...(reload ? { reload: true } : {}) };
  args.dismissToast?.(); // "Reading the transcript…" ends with the refusal (U8)
  args.render();
  document.querySelector<HTMLElement>(`[data-key="ext.error.${slot}"]`)?.focus();
}
/** The row's message goes: OCR is tried again (external-upload.ts). */
export function clearSlotError(slot: DegreeLevel): void {
  if (importError?.slot === slot) importError = undefined;
}

export interface ExternalCardArgs {
  student: Student;
  rules: Rules;
  /** `quiet`: a change that finishes no step of the student's — a removal (next-step.ts). */
  update: (fn: (s: Student) => void, opts?: { quiet?: boolean; canFinish?: readonly string[] }) => void;
  toast: (msg: string) => void;
  /** Takes the plain toast down (toasts.ts `dismiss`): the "Reading the
   * transcript…" message ends with the preview, the OCR offer or the refusal
   * (blue-team review 2026-10-17, U8). */
  dismissToast?: () => void;
  /** A toast with one action button (Undo) — app.ts supplies it; `ttlMs`
   * lengthens the window (20 s for a transcript-wide removal), `focusKey`
   * names the control to focus after the Undo's render. */
  toastWithAction?: (msg: string, actionLabel: string, action: () => void, opts?: { ttlMs?: number; focusKey?: string }) => void;
  render: () => void;
  /** One transcript at a time (2026-09-03): true while ANY preview is open,
   * disabling every import button until it is confirmed or cancelled. */
  blocked: boolean;
  /** Whether an import is under way NOW — a preview open, a scan waiting, a
   * transcript being read (red-team RT-129): `blocked` is the render's, and a
   * file can be delivered after it. */
  busyNow?: () => boolean;
  /** Simulation mode (DGS 2026-10-09, D6): true while the mode is on — the
   * three Import buttons and the OCR opt-in are inactive with their own
   * reason (SIMULATION_IMPORT_NOTE: a transcript is real data; it is imported
   * outside the mode). Remove, Change and the scan's Cancel stay active: they
   * edit the planning copy or clear a pending scan, never the record. */
  simulation?: boolean;
  /** Focus this data-key after the next render (app.ts's focus keeper). */
  setFocusAfterRender?: (key: string) => void;
  /** Today at Notre Dame (YYYY-MM-DD): the date each imported row records
   * (`CourseEntry.imported`; DGS 2026-10-11, item 6). */
  todayIso?: string;
  /** "Checked with: …" (src/ui/stamp.ts) for the reader-problem email (item 18). */
  checkedWith?: string;
}

/** Reset (a new record, review of Option 1, 2026-10-08): an open preview or a
 * scan awaiting the OCR choice belonged to the old record — its Add would file
 * courses and readings into the new one — and the answering-on-the-page state
 * goes too. An OCR run already under way finishes into a preview the student
 * can cancel. */
export function resetPriorImports(): void {
  abandonReads(); // a read still in flight writes nothing when it ends (red-team RT-114, RT-129)
  importer?.resetImport();
  importError = undefined;
}

/** True while an import is under way — an open preview, a scan awaiting the
 * OCR opt-in, OCR in flight, or a transcript PDF being read in either import
 * row (red-team RT-129). app.ts combines it with its own ND-preview state to
 * block all import buttons. */
export function importsBusy(): boolean {
  return importer?.importOpen() === true || readingTranscript();
}

/** The prior-university slot rows, previews and per-course verdicts. Since
 * 2026-09-03 these are composed into the single "Transcripts" card by app.ts
 * (one upload home for all four transcripts) and the copy-ready review
 * request lives in app.ts's "Ask the DGS to review" card — ONE button for ND
 * and external courses together. */
export function priorTranscriptSection(args: ExternalCardArgs): (HTMLElement | null)[] {
  const background = args.student.background;
  const slots = previousRowsShown(args.student);
  const changeKey = 'transcripts.background.change';
  const readNote = background && args.student.backgroundRead ? ' (partly read from your transcripts — check it)' : '';
  // The earlier-degrees questions are answered in the opening dialog (DGS
  // 2026-12-08: "complete the question on the 'Before you continue' page
  // without showing the app, and show only the relevant import functions
  // after student 'continue'"): here, the answer on one line with "Change",
  // the rows it needs below, active at once. A record with no answer (a file
  // loaded, an answer a new question left incomplete) says so, and "Answer"
  // asks the questions in a dialog; its rows wait for the answer.
  const backgroundLine = background
    ? el(
        'p',
        { class: 'hint background-line', id: 'earlier-degrees', 'data-key': 'transcripts.background' },
        describeBackground(background) + readNote + ' — ',
        el('span', { class: 'keep-together' }, el('button', { class: 'btn tiny link', 'data-key': changeKey, onclick: () => openBackgroundDialog(args.student, args.update, changeKey) }, 'Change'), '.'),
      )
    : el(
        'p',
        { class: 'hint background-line warn', id: 'earlier-degrees', 'data-key': 'transcripts.background' },
        el('strong', {}, 'Your earlier degrees'),
        ' — not answered yet. They decide which earlier transcripts to add here and how CSE §5.2 applies to them. ',
        el('button', { class: 'btn tiny', 'data-key': 'earlier.answer', onclick: () => openBackgroundDialog(args.student, args.update, 'earlier.answer') }, 'Answer'),
      );
  return [
    backgroundLine,
    // Each Import waits for an earlier-degrees answer (DGS 2026-10-14) —
    // given in the opening dialog since 2026-12-08, so it is there at once.
    ...DEGREE_SLOTS.filter((slot) => slots.includes(slot.level)).map((slot) => slotRow({ ...slot, label: slotLabelFor(slot.level, args.student) }, args, background === undefined)),
    ...(importer?.importBlocks(args) ?? []),
  ];
}

/** The Previous rows on the page, in no set order (DEGREE_SLOTS orders
 * them). Which rows this student needs comes from the earlier-degrees answer
 * (DGS 2026-09-22); while it is incomplete, from what is known so far
 * (priorSlotsForDraft, 2026-10-08) — every row until an answer rules it out.
 * A row also stays while its preview is open, and a graduate row while its
 * courses are on file: an answer given meanwhile must not hide a transcript
 * being added, or one added — and its Remove (review of Option 1, 2026-10-08).
 * The MSCSE's undergraduate rows already imported stay in the coursework
 * table, each with its own remove button. */
export function previousRowsShown(student: Student): DegreeLevel[] {
  return previousRowsShownWith(student, [...(importer?.slotsHeld() ?? []), ...(importError ? [importError.slot] : [])]);
}

/** `previousRowsShown` with the rows an import under way holds on the page
 * given (`held`): an open preview's, a scan's awaiting the OCR choice, the
 * row OCR reads into, and a row whose import failed until its message is
 * dismissed (red-team RT-122, 2026-12-11) — an answer given meanwhile must not
 * hide the offer, the reading or its failure (before, the offer stayed under
 * another row, and a failure was filed under a row not drawn). */
export function previousRowsShownWith(student: Student, held: readonly DegreeLevel[]): DegreeLevel[] {
  const answered: DegreeLevel[] = student.background ? priorSlotsFor(student.background, student.program) : priorSlotsForDraft(student.backgroundDraft, student.program);
  return answered.concat(
    (['bachelors', 'masters', 'phd'] as const).filter((l) => !answered.includes(l) && (held.includes(l) || ((l !== 'bachelors' || student.program === 'phd') && coursesInSlot(student, l).length > 0))),
  );
}

/** Whether the Notre Dame transcript can be skipped (DGS 2026-12-08: "Allow
 * students to skip the ND Unofficial PhD transcript. They may want to just
 * check the BS or MS transcripts."): only while a Previous row is on the page.
 * With none — a Notre Dame bachelor's and no graduate degree before this
 * program — it is the one transcript there is, and "Only checking a
 * transcript from another university?" asks about nothing (DGS 2026-12-08:
 * "it cannot be skipped, and it doesn't make sense"). A Skip saved before
 * the answer changed counts for nothing then (app.ts `skipsOf`). */
export function ndTranscriptSkippable(student: Student): boolean {
  return previousRowsShown(student).length > 0;
}

/** One transcript for a bachelor's and a master's from one university, on the
 * Ph.D. (DGS 2026-12-08): the answer says so. A 4+1 or 5+1, or two separate
 * programs (DGS 2026-12-27). */
function oneTranscriptRow(student: Student): boolean {
  const b = student.background ?? student.backgroundDraft;
  return b !== undefined && asksOneTranscript(b, student.program) && b.oneTranscript === true;
}

/** A row's name (DGS 2026-12-08, "Rename the row"): the Master's row is the
 * one transcript for both degrees when that is what the student has, a 4+1's
 * named so; else the row's own. */
export function slotLabelFor(level: DegreeLevel, student: Student): string {
  if (level === 'masters' && oneTranscriptRow(student)) return `Previous Bachelor’s and Master’s Transcript${isFourPlusOne(student.background ?? student.backgroundDraft!) ? ' (4+1 or 5+1)' : ''}`;
  return DEGREE_SLOTS.find((s) => s.level === level)!.label;
}

/** The Master's row's word on a master's from the bachelor's university (DGS
 * 2026-12-08): on the Ph.D., when one transcript covers both degrees — the row
 * named for it, the note says what goes there; on the MSCSE, which has no
 * Undergraduate row, always. Undefined otherwise. */
export function combinedTranscriptNote(student: Student): string | undefined {
  const b = student.background ?? student.backgroundDraft;
  if (b === undefined || !mastersAtBachelors(b)) return undefined;
  if (student.program === 'phd') {
    return oneTranscriptRow(student)
      ? 'Import the one transcript that covers both degrees. Whether you took each course as an undergraduate or a graduate student is read from it, for you to check.'
      : undefined;
  }
  return 'From the same university as your bachelor’s: import your master’s transcript here — or the one transcript covering both degrees. An undergraduate course counts toward nothing in the MSCSE (CSE §5.2).';
}

function coursesInSlot(student: Student, level: DegreeLevel): CourseEntry[] {
  return student.courses.filter((c) => inSlot(c, level));
}
/** A row this slot's import brought — not the Notre Dame transcript's own
 * transfer-block rows, which an undergraduate block files as bachelor's
 * coursework too (P3-import-1 (b), 2026-10-05) but which that import owns.
 * A course is in the row it was IMPORTED into (DGS 2026-12-08: each
 * transcript one line in its row): a 4+1 transcript's undergraduate rows stay
 * with it in the Master's row — they showed in an Undergraduate row of their
 * own, beside the row named for the one transcript — and its Remove takes
 * them. A row typed in by hand, or saved before imports were marked
 * (2026-10-11), is in the row of its degree level. */
export function inSlot(c: CourseEntry, level: DegreeLevel): boolean {
  // Not the Notre Dame transcript's own rows — its transfer block, nor its
  // pre-entry coursework re-filed as prior coursework: the Notre Dame row owns
  // them, and a previous row showing them (with a Remove that deleted them)
  // kept a student's real bachelor's transcript out (review of Option 1,
  // 2026-10-08).
  if (c.origin !== 'transfer' || c.fromNdTranscript === true) return false;
  const into = c.imported?.transcript;
  if (into === 'nd') return false;
  return (into ?? c.degreeLevel) === level;
}

/** One transcript in a row: a university's courses there. */
export interface SlotTranscript {
  /** The name as the import read it (or the student typed it); '' if none. */
  university: string;
  courses: CourseEntry[];
}

/** A row's transcripts, one per university, in the order they were added
 * (DGS 2026-12-08: "Students may submit multiple MS and multiple Undergrad
 * transcripts … I don't want those rare cases to bother other vast majority
 * of the students"). Two spellings are one university when they fold to the
 * same name (normalizeUniversity) — not by sameUniversity's "one name inside
 * the other", which would make "Purdue University Fort Wayne" a copy of
 * "Purdue University" and an import of one replace the other. Nor by schoolKey,
 * which finds a school's rulings under its other name (DGS 2026-12-25): here a
 * wrong "same" would take a transcript's courses away. */
export function transcriptsInSlot(student: Pick<Student, 'courses'>, level: DegreeLevel): SlotTranscript[] {
  const out = new Map<string, SlotTranscript>();
  for (const c of student.courses) {
    if (!inSlot(c, level)) continue;
    const key = normalizeUniversity(c.institution ?? '');
    const t = out.get(key);
    if (t) t.courses.push(c);
    else out.set(key, { university: c.institution ?? '', courses: [c] });
  }
  return [...out.values()];
}

/** The "Before <semester>" estimate of the bachelor's award (external-upload.ts
 * `estimateAfterImport`) once a transcript is removed (red-team RT-127; DGS
 * 2026-12-11, question 15: option 1): it goes with the transcript that set
 * it. From the master's and Ph.D. transcripts still on the record, the
 * earliest first semester, named; with none left, withdrawn (both fields
 * undefined). Undefined: the record's term is no estimate — read from a
 * conferral date, or set by hand — and Remove leaves it alone (2026-09-06).
 * Only an import files a row in those rows: the Add form's graduate rows carry
 * no level, so a typed row never becomes "your master's transcript". */
export function bachelorsEstimateAfterRemove(student: Student): BachelorsEstimate | undefined {
  return student.bachelorsAwardedInferred?.before === undefined ? undefined : bachelorsEstimate(student);
}

interface BachelorsEstimate {
  awarded: Term | undefined;
  inferred: Student['bachelorsAwardedInferred'];
}

/** The estimate itself, from the master's and Ph.D. transcripts on the record. */
export function bachelorsEstimate(student: Pick<Student, 'courses'>): BachelorsEstimate {
  const first = student.courses.filter((c) => inSlot(c, 'masters') || inSlot(c, 'phd')).sort((a, b) => compareTerm(a.term, b.term))[0];
  if (first === undefined) return { awarded: undefined, inferred: undefined };
  return {
    awarded: termBefore(first.term),
    inferred: { how: `the first semester on your ${inSlot(first, 'phd') ? 'Ph.D.' : 'master’s'} transcript from ${first.institution || 'another university'}`, before: { season: first.term.season, year: first.term.year } },
  };
}

/** The row's lasting warning while its courses come from an unofficial copy
 * (DGS 2026-10-16) — gone with the rows. */
export function unofficialSlotNote(program: Program): string {
  return `Read as an unofficial copy (this may be a false alarm) — for the ${deciderTitle(program)}’s informal review only; an unofficial copy will not be accepted for official processing until the registrar sends the official transcript to the Graduate School.`;
}

function slotRow(slot: { level: DegreeLevel; label: string }, args: ExternalCardArgs, earlierOpen = false): HTMLElement {
  const { student, update, toast, render } = args;
  const have = coursesInSlot(student, slot.level);
  const fileInput = el('input', { type: 'file', accept: '.pdf,application/pdf', class: `hidden external-file-${slot.level}`, 'aria-label': `${slot.label} PDF` });
  const fail = (message: string): void => failSlot(slot.level, message, args);
  // The read's outcome on screen — the preview or the OCR offer — takes the
  // "Reading the transcript…" toast down with it (blue-team review 2026-10-17,
  // U8); a refusal does the same through failSlot.
  // Set as the page starts drawing a read's outcome: a throw after it is
  // the page's, never the PDF's (red-team RT-133).
  let showing = false;
  const show = (): void => {
    args.dismissToast?.();
    showing = true;
    render();
  };
  fileInput.addEventListener('change', async () => {
    const file = (fileInput as HTMLInputElement).files?.[0];
    if (!file) return;
    // One transcript at a time, read in flight included (red-team RT-129):
    // a file delivered while another import is under way is not read.
    if (args.busyNow?.()) {
      (fileInput as HTMLInputElement).value = '';
      toast(busyNote());
      return;
    }
    // The read holds the imports until the PDF is read; one that ends after
    // a Reset, a loaded file or simulation mode writes nothing (RT-114).
    const read = startRead();
    importError = undefined;
    showing = false;
    render(); // every Import and Simulate waits for this read, and says so
    toast('Reading the transcript… (it never leaves this browser)');
    try {
      const { readPreviousTranscript } = await loadImporter();
      await readPreviousTranscript(file, read, slot, args, show);
    } catch (err) {
      endRead(read);
      if (!readIsCurrent(read)) {
        render(); // the page moved on: only its buttons are drawn again (RT-114)
        return;
      }
      // The PDF was read, and drawing what it holds failed: said so, with
      // the reload, and the error kept for the console (RT-133).
      if (showing) {
        console.error(err);
        importer?.dropPreview();
        failSlot(slot.level, READ_BUT_NOT_SHOWN, args, true);
        return;
      }
      // A reader that could not load because a newer version replaced this
      // page is no fault of the PDF (DGS 2026-12-05, app-updated.ts).
      if (browserTooOldForPdfs()) fail(BROWSER_TOO_OLD_FOR_PDFS);
      else {
        const replaced = await appWasReplaced();
        if (!readIsCurrent(read)) {
          render();
          return;
        }
        if (replaced) failSlot(slot.level, APP_UPDATED_MESSAGE, args, true);
        else if (isPasswordProtected(err)) fail(PASSWORD_PROTECTED_PDF); // RT-118
        else fail('That PDF could not be read (is it a PDF?). Only system-generated PDFs are accepted.');
      }
    } finally {
      (fileInput as HTMLInputElement).value = '';
    }
  });

  // While any preview is open, Import and Remove are inactive and say why on
  // hover / click (DGS request 2026-09-06) — `inactiveButton`, not `disabled`,
  // so the reason can be shown.
  const button = (attrs: Record<string, string | boolean | ((ev: Event) => void)>, label: string): HTMLButtonElement =>
    args.blocked ? inactiveButton(attrs, busyNote(), toast, label) : el('button', attrs, label);
  // The row's Import, in the empty row and in the "Another … transcript?"
  // fold alike. Named for its own row (blue-team B7, 2026-09-18): all four
  // import buttons on this card had the accessible name "Import from PDF",
  // with no aria-label and no enclosing group label, so a screen-reader user
  // reached four identical controls and could not tell which transcript each
  // one wanted. The file inputs behind them were already named. In
  // simulation mode the import is inactive with its own reason (D6), and so
  // it is until the earlier degrees are answered.
  type Attrs = Record<string, string | boolean | ((ev: Event) => void)>;
  const importButton = (attrs: Attrs, label: string): HTMLButtonElement =>
    args.simulation ? inactiveButton(attrs, SIMULATION_IMPORT_NOTE, toast, label) : earlierOpen ? inactiveButton(attrs, EARLIER_DEGREES_FIRST_NOTE, toast, label) : button(attrs, label);
  const pickFile = (): void => {
    // The pdfjs chunk and its worker download while the picker is open
    // (W8, 2026-10-22); pdf-warm.ts is loaded here, not at the top — see
    // the Notre Dame row's button (nd-row.ts).
    void import('./pdf-warm.ts').then((m) => m.warmTranscriptReader()).catch(() => undefined); // a failure is the change handler's to report
    void loadImporter().catch(() => undefined); // …and so is this one's
    (fileInput as HTMLInputElement).click();
  };
  // Undo instead of a confirm dialog (usability review 2026-09-05, item 25):
  // everything removed can be put back with one click. Index-preserving
  // (2026-09-06 evening): Undo puts every row back where it was. One
  // transcript at a time (DGS 2026-12-08): the row's other universities stay.
  const removeTranscript = (t: SlotTranscript, focusKey: string, several: boolean): void => {
    const key = normalizeUniversity(t.university);
    const isIt = (c: CourseEntry): boolean => inSlot(c, slot.level) && normalizeUniversity(c.institution ?? '') === key;
    const removed = student.courses.map((c, i) => ({ c, i })).filter(({ c }) => isIt(c));
    const priorBefore = { priorMs: student.priorMs, inferred: student.priorMsInferred, earlier: earlierDegreesState(student) };
    // The bachelor's "Before <semester>" estimate, for Undo (RT-127): put
    // back only over what Remove left, never over a term set since.
    const estimateBefore = { awarded: student.bachelorsAwarded, inferred: student.bachelorsAwardedInferred };
    let estimateLeft: typeof estimateBefore | undefined;
    const sameEstimate = (s: Student, e: typeof estimateBefore): boolean =>
      (s.bachelorsAwarded === undefined ? e.awarded === undefined : e.awarded !== undefined && termIndex(s.bachelorsAwarded) === termIndex(e.awarded)) &&
      JSON.stringify(s.bachelorsAwardedInferred ?? null) === JSON.stringify(e.inferred ?? null);
    // A course that also carried the Notre Dame record's acceptance
    // stays on the record as that transcript's block row (P3-import-1 (c)).
    const restored = removed.map(({ c }) => blockRowBack(c)).filter((c): c is CourseEntry => c !== undefined);
    let leftOut: LeftOutCourse[] = []; // what the student had left out of it
    update((s) => {
      s.courses = [...s.courses.filter((c) => !isIt(c)), ...restored];
      leftOut = forgetLeftOut(s, slot.level, t.university);
      // The estimate goes with the transcript that set it (red-team RT-127;
      // DGS 2026-12-11, question 15: option 1).
      const estimate = bachelorsEstimateAfterRemove(s);
      if (estimate !== undefined) {
        s.bachelorsAwarded = estimate.awarded;
        s.bachelorsAwardedInferred = estimate.inferred;
        estimateLeft = { awarded: estimate.awarded, inferred: estimate.inferred };
      }
      // If "Prior graduate study" was auto-set from a transcript and no
      // graduate transcript remains, undo the inference (2026-09-04).
      if (
        s.priorMsInferred === true &&
        !s.courses.some((c) => c.origin === 'transfer' && (c.degreeLevel === 'masters' || c.degreeLevel === 'phd'))
      ) {
        s.priorMs = 'none';
        s.priorMsInferred = undefined;
      }
      // What this row's transcripts read into a draft answer goes with the
      // last of them (review of Option 1, 2026-10-08).
      if (!s.courses.some((c) => inSlot(c, slot.level))) forgetReadings(s, slot.level);
    }, { quiet: true }); // a removal, and its Undo, finish no step (next-step.ts)
    args.toastWithAction?.(
      // Which university, when the row held several (DGS 2026-12-08).
      `${removed.length} ${slot.label} course${removed.length === 1 ? '' : 's'}${several ? ` from ${t.university || 'another university'}` : ''} removed.`,
      'Undo',
      () =>
        update((s) => {
          s.courses = s.courses.filter((c) => !restored.includes(c));
          for (const { c, i } of removed) s.courses.splice(Math.min(i, s.courses.length), 0, c);
          addLeftOut(s, leftOut);
          restorePriorMs(s, priorBefore); // not over an answer given since (red-team RT-128)
          restoreEarlierDegrees(s, priorBefore.earlier); // what Remove forgot (coverage review, 2026-10-08)
          if (estimateLeft !== undefined && sameEstimate(s, estimateLeft)) {
            s.bachelorsAwarded = estimateBefore.awarded;
            s.bachelorsAwardedInferred = estimateBefore.inferred;
          }
        }, { quiet: true }),
      { ttlMs: 20000, focusKey },
    );
  };
  const parts: (Node | string)[] = [el('span', { class: 'slot-label' }, slot.label)];
  const transcripts = transcriptsInSlot(student, slot.level);
  if (transcripts.length > 0) {
    // One line per transcript (DGS 2026-12-08): a single one sits beside the
    // row's name, as it always has; several take a line each under it.
    const several = transcripts.length > 1;
    transcripts.forEach((t, i) => {
      const uni = t.university || 'another university';
      const n = t.courses.length;
      const removeKey = i === 0 ? `ext.remove.${slot.level}` : `ext.another.remove.${slot.level}.${i + 1}`;
      const line: (Node | string)[] = [
        el('span', {}, `${n} course${n === 1 ? '' : 's'} from ${uni} `),
        button(
          {
            class: 'btn tiny',
            'aria-label': `Remove the ${n} ${slot.label} course${n === 1 ? '' : 's'} from ${uni}`,
            'data-key': removeKey,
            onclick: () => removeTranscript(t, removeKey, several),
          },
          'Remove',
        ),
      ];
      if (several) parts.push(el('div', { class: 'slot-line' }, ...line));
      else parts.push(el('span', { class: 'slot-sep', 'aria-hidden': 'true' }, ' — '), el('span', { class: 'slot-actions' }, ...line)); // one group: "Remove" stays with what it removes
      // Not for official processing while the rows come from an unofficial copy (DGS 2026-10-16).
      if (t.courses.some((c) => c.fromUnofficialTranscript === true)) {
        parts.push(el('p', { class: 'hint warn unofficial-note', 'data-key': i === 0 ? `ext.unofficial.${slot.level}` : `ext.another.unofficial.${slot.level}.${i + 1}` }, unofficialSlotNote(student.program)));
      }
    });
    // A second university's transcript — a transfer, a term abroad printed
    // on its own — behind a closed selector (DGS 2026-12-08: the rare case
    // must not bother the students with one transcript per level), open once
    // the row holds two. Its Import is never a Next step: its key does not
    // start "ext.import." (next-step.ts reads the rows by that prefix).
    const noun = slot.level === 'bachelors' ? 'undergraduate' : slot.level === 'phd' ? 'Ph.D.' : oneTranscriptRow(student) ? 'bachelor’s or master’s' : 'master’s';
    parts.push(
      rareFold(
        `ext.another.${slot.level}`,
        `Another ${noun} transcript?`,
        several,
        el(
          'p',
          { class: 'hint another-note' },
          'For a second university — a transfer, or a term abroad printed on its own transcript. An updated copy of a transcript already here replaces it. ',
          importButton({ class: 'btn tiny', 'data-key': `ext.another.import.${slot.level}`, 'aria-label': `Import from PDF — another ${noun} transcript`, /* label first (red-team RT-321, WCAG 2.5.3) */ onclick: pickFile }, 'Import from PDF'),
          fileInput,
        ),
      ),
    );
  } else {
    parts.push(
      el('span', { class: 'slot-sep', 'aria-hidden': 'true' }, ' — '),
      importButton({ class: 'btn', 'data-key': `ext.import.${slot.level}`, 'aria-label': `Import from PDF — ${slot.label}`, /* label first (RT-321) */ onclick: pickFile }, 'Import from PDF'),
      fileInput,
    );
    // Skip (DGS 2026-11-07: "Keep pulsing, but allow students to skip the
    // step and move on to the next"): saved on the record, the row is never
    // the highlighted "Next step" again, and the next one is highlighted
    // (next-step.ts `skippedBetween`); nor do the results wait for it
    // (missing-transcripts.ts). The Import stays. Not in simulation mode,
    // where the row's Import is inactive and nothing is highlighted.
    const step = `import:${slot.level}`;
    const skipped = student.skippedSteps?.includes(step) === true;
    const skip = (): (Node | string)[] =>
      args.simulation
        ? []
        : skipped
          ? [' ', el('span', { class: 'slot-skipped', 'data-key': `ext.skipped.${slot.level}` }, el('strong', {}, 'Skipped'), ' — you can still import it.')]
          : [
              ' ',
              // The row's own `button`: inactive, saying why, while a preview is open.
              button(
                {
                  class: 'btn tiny skip',
                  'data-key': `ext.skip.${slot.level}`,
                  'aria-label': `Skip the ${slot.label}`,
                  onclick: () => {
                    // The button goes with this render: focus the row's Import
                    // unless the next step takes it.
                    args.setFocusAfterRender?.(`ext.import.${slot.level}`);
                    update((s) => {
                      s.skippedSteps = [...(s.skippedSteps ?? []).filter((id) => id !== step), step];
                    });
                  },
                },
                'Skip',
              ),
            ];
    // The Undergraduate row says what it is for (DGS 2026-10-27): on the Ph.D.
    // an undergraduate course counts only toward §4.4.1's core knowledge — its
    // credits do not transfer (§5.2), and the preview offers only the rows
    // that can serve an area (keepRelevantRows). The areas are the sheet's.
    // "You may not need this one" until 2026-12-27, when the DGS found that
    // students import only their Notre Dame transcript.
    if (slot.level === 'bachelors' && student.program === 'phd') {
      const areas = args.rules.coreAreas.map((a) => a.name);
      const named = areas.length <= 1 ? areas.join('') : `${areas.slice(0, -1).join(', ')} or ${areas[areas.length - 1]}`;
      parts.push(
        el(
          'p',
          { class: 'hint slot-note', 'data-key': 'ext.optional.bachelors' },
          `Import this one too: an undergraduate course can satisfy core knowledge (§4.4.1)${named ? ` — ${named}. Skip it only if your bachelor’s had no such course.` : '.'}`,
          ...skip(),
        ),
      );
    }
    // One of each degree (DGS 2026-12-27: every transcript is asked for): a
    // university may print both on one, and then the other row has none coming.
    if (slot.level !== 'bachelors' && (student.background ?? student.backgroundDraft)?.elsewhereDegree === 'both' && (skipped || coursesInSlot(student, slot.level === 'phd' ? 'masters' : 'phd').length > 0)) {
      parts.push(el('p', { class: 'hint slot-note', 'data-key': `ext.optional.${slot.level}` }, `Is your ${slot.level === 'phd' ? 'Ph.D.' : 'master’s'} on a transcript you already imported? Then skip this one.`, ...skip()));
    }
  }
  // Where the one transcript for both degrees goes (DGS 2026-12-08): said on
  // the Master's row while it is still empty.
  const combined = slot.level === 'masters' && have.length === 0 ? combinedTranscriptNote(student) : undefined;
  if (combined) parts.push(el('p', { class: 'hint slot-note', 'data-key': 'ext.combined.masters' }, combined));
  if (importError?.slot === slot.level) {
    parts.push(
      el(
        'div',
        { class: 'import-error', role: 'alert', tabindex: '-1', 'data-key': `ext.error.${slot.level}` },
        el('span', {}, importError.message),
        ' ',
        ...(importError.reload ? [el('button', { class: 'btn tiny', type: 'button', 'data-key': `ext.reload.${slot.level}`, onclick: () => location.reload() }, 'Reload the page'), ' '] : []),
        el(
          'button',
          {
            class: 'btn tiny',
            'aria-label': 'Dismiss this message',
            onclick: () => {
              importError = undefined;
              render();
              document.querySelector<HTMLElement>(`[data-key="ext.import.${slot.level}"]`)?.focus();
            },
          },
          'Dismiss',
        ),
      ),
    );
  }
  return el('div', { class: 'external-slot' }, ...parts);
}
