// The Notre Dame row of the Transcripts card as the page draws it before any
// file is chosen: Import, what is on file with its Remove, the Skip, and the
// message of an import that failed. Composed into the card by app.ts, which
// passes everything — the record, the rules, the toasts, the render — in
// `NdUploadArgs` on every call, so nothing here captures the reassignable
// `student`.
//
// What exists only once a file was chosen — the reading, the preview, the Add —
// is nd-upload.ts, which loads as the PDF reader does: started by the Import
// click, waited for in the file's change handler (2026-12-24; external-rows.ts
// says why, and is the same for the other universities' rows). A preview exists
// only after that load.
import type { Rules } from '../data/types.ts';
import type { CourseEntry, LeftOutCourse, Student, Term } from '../engine/types.ts';
import { earlierDegreesState, forgetReadings, restoreEarlierDegrees, restorePriorMs } from './background-read.ts';
import { el, inactiveButton, SIMULATION_IMPORT_NOTE } from './dom.ts';
import { abandonReads, busyNote, endRead, readIsCurrent, startRead } from './reads-in-flight.ts';
import { plural } from './words.ts';
import { ndRowLabel, ndTranscriptSkippable } from './external-rows.ts';
import { stripNdPostings } from './nd-posted.ts';
import { addLeftOut, forgetLeftOut } from './left-out.ts';
import { BROWSER_TOO_OLD_FOR_PDFS, PASSWORD_PROTECTED_PDF, READ_BUT_NOT_SHOWN, browserTooOldForPdfs, isPasswordProtected } from './pdf-support.ts';
import { APP_UPDATED_MESSAGE, appWasReplaced } from './app-updated.ts';
import type { RefusedValues } from './refusals.ts';

/** What app.ts hands every call — the same shape external-rows.ts takes,
 * plus the focus keeper's `setFocusAfterRender` and the form's refused
 * values (an import answers a box, so its refusal goes). */
export interface NdUploadArgs {
  student: Student;
  rules: Rules;
  /** `quiet`: a change that finishes no step of the student's — a removal (next-step.ts). */
  update: (fn: (s: Student) => void, opts?: { quiet?: boolean }) => void;
  toast: (msg: string) => void;
  /** Takes the plain toast down (toasts.ts `dismiss`): the "Reading the
   * transcript…" message ends with the preview or the refusal (U8). */
  dismissToast?: () => void;
  toastWithAction: (msg: string, actionLabel: string, action: () => void, opts?: { ttlMs?: number; focusKey?: string }) => () => void;
  render: () => void;
  /** One transcript at a time (2026-09-03): true while ANY preview is open. */
  blocked: boolean;
  /** Whether an import is under way NOW — a preview open, a scan waiting, a
   * transcript being read (red-team RT-129): `blocked` is the render's, and a
   * file can be delivered after it. */
  busyNow?: () => boolean;
  /** Simulation mode (DGS 2026-10-09, D6): true while the mode is on — the
   * Import button is inactive with its own reason (SIMULATION_IMPORT_NOTE: a
   * transcript is real data; it is imported outside the mode). Remove stays
   * active: it edits the planning copy, never the record. */
  simulation?: boolean;
  setFocusAfterRender: (key: string) => void;
  refusedValues: RefusedValues;
  /** Today at Notre Dame (YYYY-MM-DD): the date each imported row records
   * (`CourseEntry.imported`; DGS 2026-10-11, item 6). */
  todayIso?: string;
  /** "Checked with: …" (src/ui/stamp.ts) for the reader-problem email (item 18). */
  checkedWith?: string;
}

/** nd-upload.ts, once an Import loaded it. */
let importer: typeof import('./nd-upload.ts') | undefined;
async function loadImporter(): Promise<typeof import('./nd-upload.ts')> {
  importer ??= await import('./nd-upload.ts');
  return importer;
}

/** True while the Notre Dame preview is open — app.ts combines it with
 * external-rows.ts's `importsBusy()` to block every import button. */
export function ndPreviewOpen(): boolean {
  return importer?.ndPreviewOpen() === true;
}

/** The open preview, drawn under the row by app.ts — only while
 * `ndPreviewOpen()`, so nd-upload.ts is there. */
export function ndTranscriptPreviewBlock(args: NdUploadArgs): HTMLElement {
  return importer!.ndTranscriptPreviewBlock(args);
}

/** An import that failed (usability review 2026-09-05, item 6): shown as a
 * persistent message under the Notre Dame row — a 4-second toast was easy
 * to miss and impossible to re-read. Cleared by the next import or Dismiss. */
let ndImportError: string | undefined;
/** The message offers "Reload the page": a newer version replaced this page
 * and its reader could not load (DGS 2026-12-05, app-updated.ts). */
let ndImportReload = false;

/** What an earlier Notre Dame import put on the record, taken back: the rows
 * with their positions (Undo puts each back where it was, 2026-09-06
 * evening), the GPA figures, an inferred prior study, what it read into the
 * earlier-degrees draft, the acceptances it marked on other transcripts' rows
 * (P3-import-1) — and, for a replacement, the standing-card facts the new
 * import may overwrite. Used by Remove and, since 2026-10-09 (UI review item
 * 13; DGS: option (b)), by "Import again", which replaces the earlier import
 * — what the row's hint told students to do by hand — with one Undo. */
export interface NdImportSnapshot {
  removed: { c: CourseEntry; i: number }[];
  before: {
    gpa: Student['gpa'];
    gpaSource: Student['gpaSource'];
    termGpas: Student['termGpas'];
    priorMs: Student['priorMs'];
    inferred: Student['priorMsInferred'];
    earlier: ReturnType<typeof earlierDegreesState>;
    entryTerm: Term;
    entryTermInferred: Student['entryTermInferred'];
    bachelorsAwarded: Student['bachelorsAwarded'];
    bachelorsAwardedInferred: Student['bachelorsAwardedInferred'];
    ndDegrees: Student['ndDegrees'];
    ndTransferLumps: Student['ndTransferLumps'];
  };
  unmarked: ReturnType<typeof stripNdPostings>;
  /** What the student had left out of it (left-out.ts). */
  leftOut: LeftOutCourse[];
}
export function takeNdImport(s: Student): NdImportSnapshot {
  const removed = s.courses.map((c, i) => ({ c, i })).filter(({ c }) => c.fromNdTranscript === true);
  const before: NdImportSnapshot['before'] = {
    gpa: s.gpa,
    gpaSource: s.gpaSource,
    termGpas: s.termGpas,
    priorMs: s.priorMs,
    inferred: s.priorMsInferred,
    earlier: earlierDegreesState(s),
    entryTerm: { ...s.entryTerm },
    entryTermInferred: s.entryTermInferred,
    bachelorsAwarded: s.bachelorsAwarded,
    bachelorsAwardedInferred: s.bachelorsAwardedInferred,
    ndDegrees: s.ndDegrees,
    ndTransferLumps: s.ndTransferLumps,
  };
  const unmarked = stripNdPostings(s);
  s.courses = s.courses.filter((c) => c.fromNdTranscript !== true);
  if (s.gpaSource !== undefined) {
    s.gpa = undefined; // the transcript's figure — a hand-typed GPA has no gpaSource and stays
    s.gpaSource = undefined;
  }
  s.termGpas = undefined; // the transcript's own figures go with it (2026-10-04)
  // …and its transferred-credit totals, which nothing but the transcript
  // states (DGS 2026-12-26).
  s.ndTransferLumps = undefined;
  if (s.priorMsInferred === true && !s.courses.some((c) => c.origin === 'transfer' && (c.degreeLevel === 'masters' || c.degreeLevel === 'phd'))) {
    s.priorMs = 'none';
    s.priorMsInferred = undefined;
  }
  // What it read into a draft answer goes with it (review of Option 1,
  // 2026-10-08): a replacement is read afresh.
  forgetReadings(s, 'nd');
  return { removed, before, unmarked, leftOut: forgetLeftOut(s, 'nd') };
}
/** Undo: the earlier import back as it was; `standing` too for a replacement. */
export function putBackNdImport(s: Student, snap: NdImportSnapshot, standing = false): void {
  for (const { c, i } of snap.removed) s.courses.splice(Math.min(i, s.courses.length), 0, c);
  for (const { index, posting } of snap.unmarked) {
    const row = s.courses[index];
    if (row && row.origin === 'transfer') row.ndPosted = posting;
  }
  forgetLeftOut(s, 'nd'); // a replacement's own, for the earlier import's
  addLeftOut(s, snap.leftOut);
  s.gpa = snap.before.gpa;
  s.gpaSource = snap.before.gpaSource;
  s.termGpas = snap.before.termGpas;
  s.ndTransferLumps = snap.before.ndTransferLumps;
  restorePriorMs(s, snap.before); // not over an answer given since (red-team RT-128)
  // …and what it had read into the earlier-degrees draft (Remove forgot it;
  // coverage review, 2026-10-08).
  restoreEarlierDegrees(s, snap.before.earlier);
  if (standing) {
    s.entryTerm = { ...snap.before.entryTerm };
    s.entryTermInferred = snap.before.entryTermInferred;
    s.bachelorsAwarded = snap.before.bachelorsAwarded;
    s.bachelorsAwardedInferred = snap.before.bachelorsAwardedInferred;
    s.ndDegrees = snap.before.ndDegrees;
  }
}

/** Takes down the Undo of the last Remove of a Notre Dame import, once a new
 * import makes it stale (red-team RT-103). */
let retireRemovalUndo: (() => void) | undefined;
export function retireNdRemovalUndo(): void {
  retireRemovalUndo?.();
  retireRemovalUndo = undefined;
}

/** Reset, a loaded file, simulation mode entered or left: an open preview
 * belonged to the old record (review of Option 1, 2026-10-08), and a read
 * still in flight writes nothing when it ends (red-team RT-114). */
export function resetNdImport(): void {
  abandonReads();
  importer?.closeNdPreview();
  ndImportError = undefined;
  ndImportReload = false;
}

export function ndTranscriptUpload(args: NdUploadArgs): HTMLElement {
  const fileInput = el('input', { type: 'file', accept: '.pdf,application/pdf', class: 'hidden', 'aria-label': 'ND unofficial transcript PDF' });
  const fail = (message: string, reload = false): void => {
    importer?.closeNdPreview();
    ndImportError = message;
    ndImportReload = reload;
    args.dismissToast?.(); // "Reading the transcript…" ends with the refusal (U8)
    args.setFocusAfterRender('import.nd.error');
    args.render();
  };
  fileInput.addEventListener('change', async () => {
    const file = (fileInput as HTMLInputElement).files?.[0];
    if (!file) return;
    // One transcript at a time, read in flight included (red-team RT-129):
    // a file delivered while another import is under way is not read.
    if (args.busyNow?.()) {
      (fileInput as HTMLInputElement).value = '';
      args.toast(busyNote());
      return;
    }
    // The read holds the imports until the PDF is read; one that ends after
    // a Reset, a loaded file or simulation mode writes nothing (RT-114).
    const read = startRead();
    ndImportError = undefined;
    ndImportReload = false;
    args.render(); // every Import and Simulate waits for this read, and says so
    args.toast('Reading the transcript… (it never leaves this browser)');
    // Set once the PDF is read and the page is drawing the preview: a throw
    // after it is the page's, never the PDF's (red-team RT-133). The preview is
    // the read's outcome: the "Reading the transcript…" toast goes with it, not
    // four seconds later (blue-team review 2026-10-17, U8).
    let showing = false;
    const show = (): void => {
      args.dismissToast?.();
      showing = true;
      args.render();
    };
    try {
      const { readNdTranscript } = await loadImporter();
      await readNdTranscript(file, read, args, fail, show);
    } catch (err) {
      endRead(read);
      if (!readIsCurrent(read)) {
        args.render(); // the page moved on: only its buttons are drawn again (RT-114)
        return;
      }
      // The PDF was read, and drawing what it holds failed: said so, with
      // the reload, and the error kept for the console (RT-133).
      if (showing) {
        console.error(err);
        fail(READ_BUT_NOT_SHOWN, true);
        return;
      }
      // A reader that could not load because a newer version replaced this
      // page is no fault of the PDF (DGS 2026-12-05, app-updated.ts): the row
      // says so and offers the reload.
      if (browserTooOldForPdfs()) fail(BROWSER_TOO_OLD_FOR_PDFS);
      else {
        const replaced = await appWasReplaced();
        if (!readIsCurrent(read)) {
          args.render();
          return;
        }
        if (replaced) fail(APP_UPDATED_MESSAGE, true);
        else if (isPasswordProtected(err)) fail(PASSWORD_PROTECTED_PDF); // RT-118
        else fail('That PDF could not be read (a scanned image, or not a PDF?). Add your courses manually.');
      }
    } finally {
      (fileInput as HTMLInputElement).value = '';
    }
  });
  const errorBox = ndImportError
    ? el(
        'div',
        { class: 'import-error', role: 'alert', tabindex: '-1', 'data-key': 'import.nd.error' },
        el('span', {}, ndImportError),
        ' ',
        ...(ndImportReload ? [el('button', { class: 'btn tiny', type: 'button', 'data-key': 'import.nd.reload', onclick: () => location.reload() }, 'Reload the page'), ' '] : []),
        el(
          'button',
          {
            class: 'btn tiny',
            'aria-label': 'Dismiss this message',
            onclick: () => {
              ndImportError = undefined;
              ndImportReload = false;
              args.setFocusAfterRender('import.nd');
              args.render();
            },
          },
          'Dismiss',
        ),
      )
    : null;
  // Everything the transcript import added can be taken back in one click,
  // like a previous-university transcript (DGS request 2026-09-06): the
  // rows it added (program courses, pre-entry prior coursework and the
  // transcript's transfer-credit block — all flagged `fromNdTranscript`),
  // the GPA it filled in, and a "Prior graduate study" it inferred. Rows
  // typed by hand stay; so does the entry term, which the student can
  // still change under Your standing. Undo instead of a confirm dialog.
  const imported = args.student.courses.filter((c) => c.fromNdTranscript === true);
  // While a preview is open (this row's or a previous-university one), the
  // Import and Remove buttons are inactive and say why on hover / click
  // (DGS request 2026-09-06) — `inactiveButton`, not `disabled`, so the
  // reason can be shown.
  const button = (attrs: Record<string, string | boolean | ((ev: Event) => void)>, label: string): HTMLButtonElement =>
    args.blocked ? inactiveButton(attrs, busyNote(), args.toast, label) : el('button', attrs, label);
  // In simulation mode the import itself is inactive with its own reason
  // (D6) — a transcript is real data; the mode holds a plan.
  const importButtonOf = (attrs: Record<string, string | boolean | ((ev: Event) => void)>, label: string): HTMLButtonElement =>
    args.simulation ? inactiveButton(attrs, SIMULATION_IMPORT_NOTE, args.toast, label) : button(attrs, label);
  const firstImport =
    !args.blocked &&
    !args.simulation &&
    args.student.skippedSteps?.includes('import.nd') !== true &&
    !args.student.courses.some((c) => c.fromNdTranscript === true || (c.origin === 'transfer' && c.degreeLevel !== undefined));
  const importButton = importButtonOf(
    {
      // The card's one filled button until a transcript is on the record (DGS
      // 2026-12-22), as its "Start here" badge is shown until then (app.ts
      // transcriptsCard) — not on a row the student skipped, nor where the
      // import is inactive.
      class: firstImport ? 'btn primary' : 'btn',
      'data-key': 'import.nd',
      // B7 (2026-09-18): four buttons on this card read "Import from PDF".
      // The visible label stays short; the accessible name says which row.
      // The visible words, then the row (red-team RT-230, WCAG 2.5.3: the name
      // holds the label as it reads).
      'aria-label': `${imported.length > 0 ? 'Import again' : 'Import from PDF'} — ${ndRowLabel(args.student)}`,
      onclick: () => {
        // The pdfjs chunk and its worker download while the picker is open
        // (W8, 2026-10-22). pdf-warm.ts is loaded here, not at the top: its
        // worker-URL import is Vite's, which Node's test runner cannot read.
        void import('./pdf-warm.ts').then((m) => m.warmTranscriptReader()).catch(() => undefined); // a failure is the change handler's to report
        void loadImporter().catch(() => undefined); // …and so is this one's
        (fileInput as HTMLInputElement).click();
      },
    },
    imported.length > 0 ? 'Import again' : 'Import from PDF',
  );
  const parts: (Node | string)[] = [
    // Named for the program the student picked at the top (DGS 2026-09-11):
    // an ND 4+1 student has several Notre Dame transcripts, and "ND
    // Unofficial Transcript" did not say which one this row wants.
    el('span', { class: 'slot-label' }, ndRowLabel(args.student)),
    el('span', { class: 'slot-sep', 'aria-hidden': 'true' }, ' — '),
  ];
  if (imported.length > 0) {
    const n = imported.length;
    const removeButton = button(
      {
        class: 'btn tiny',
        'aria-label': `Remove the ${plural(n, 'course')} imported from your ND transcript`,
        'data-key': 'import.nd.remove',
        onclick: () => {
          // Index-preserving (2026-09-06 evening): Undo puts every row
          // back where it was, so the table order and the course.N.remove
          // keys are exactly as before the Remove.
          let snap: NdImportSnapshot | undefined;
          args.setFocusAfterRender('import.nd');
          // A removal, and its Undo, finish no step (next-step.ts).
          args.update((s) => {
            snap = takeNdImport(s);
          }, { quiet: true });
          // A later import retires this Undo (applyNdPreview), and it puts
          // nothing back beside rows a later import added (red-team
          // RT-103: every course was on the record twice).
          retireRemovalUndo = args.toastWithAction(
            `${plural(snap!.removed.length, 'course')} from your ND transcript removed${snap!.before.gpaSource !== undefined ? ', and the GPA it filled in' : ''}.`,
            'Undo',
            () =>
              args.update((s) => {
                if (s.courses.some((c) => c.fromNdTranscript === true)) return;
                putBackNdImport(s, snap!);
              }, { quiet: true }),
            { ttlMs: 20000, focusKey: 'import.nd.remove' },
          );
        },
      },
      'Remove',
    );
    parts.push(
      // One group, so a narrow row wraps it whole and "Import again" is not left
      // alone under the title (design review 2026-12-22).
      el('span', { class: 'slot-actions' }, el('span', {}, `${plural(n, 'course')} from your transcript`), removeButton, importButton),
      // "Import again" replaces these (UI review item 13; DGS 2026-10-09).
      el('span', { class: 'hint-inline' }, 'After new grades post, import the updated PDF: it replaces these; courses you typed in by hand are kept.'),
    );
  } else {
    // With no Previous row on the page (a Notre Dame bachelor's and no
    // graduate degree before this program) this is the one transcript: the
    // hint points at no rows that are not there, and there is no Skip (DGS
    // 2026-12-08: "it cannot be skipped").
    const skippable = ndTranscriptSkippable(args.student);
    parts.push(
      importButton,
      // The card hint above already says every field is checked before it
      // is added, and the preview is that check (trim review 2026-09-18, P-29).
      el('span', { class: 'hint-inline' }, `The system-generated PDF from insideND. It fills in your courses, GPA and entry term, and any earlier Notre Dame degree on it${skippable ? '; transcripts from other universities go in the Previous rows' : ''}.`),
    );
    // Skip (DGS 2026-12-08: "Allow students to skip the ND Unofficial PhD
    // transcript. They may want to just check the BS or MS transcripts."), as
    // the Undergraduate row's Skip (DGS 2026-11-07): saved on the record, the
    // row is never the highlighted "Next step" again, the earlier-degrees
    // questions open in its place (external-rows.ts) and are highlighted
    // next (next-step.ts `nextOrder`). The Import stays. Not in simulation
    // mode, where the Import is inactive and nothing is highlighted. Only
    // while a Previous row is on the page (`ndTranscriptSkippable`).
    if (!args.simulation && skippable) {
      const skipped = args.student.skippedSteps?.includes('import.nd') === true;
      parts.push(
        skipped
          ? el('p', { class: 'hint slot-note', 'data-key': 'import.nd.skipped' }, el('strong', {}, 'Skipped'), ' — you can still import it.')
          : el(
              'p',
              { class: 'hint slot-note', 'data-key': 'import.nd.optional' },
              'Only checking a transcript from another university? You can skip this one. ',
              button(
                {
                  class: 'btn tiny skip',
                  'data-key': 'import.nd.skip',
                  'aria-label': `Skip the ${ndRowLabel(args.student)}`,
                  onclick: () => {
                    // The button goes with this render: focus the row's Import
                    // unless the next step takes it.
                    args.setFocusAfterRender('import.nd');
                    args.update((s) => {
                      s.skippedSteps = [...(s.skippedSteps ?? []).filter((id) => id !== 'import.nd'), 'import.nd'];
                    });
                  },
                },
                'Skip',
              ),
            ),
      );
    }
  }
  return el('div', { class: 'transcript-upload external-slot' }, ...parts, fileInput, errorBox);
}
