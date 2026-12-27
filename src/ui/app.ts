// The student-facing app: standing form, course table with sheet-driven
// autocomplete, milestone dates, attestations, and the live report.
// All rule logic lives in src/engine/ — this file only collects input and renders.
import { dayHasChanged, type NotreDameNow } from '../data/clock.ts';
import { canonicalCourseId, resolveRuleRow } from '../data/assemble.ts';
import { courseName, findExternalRule, hasNoCourseId, isNotreDameInstitution } from '../data/external.ts';
import { CORE_TITLE_RE } from '../engine/core-title.ts';
import { asksWhichDegrees, BS_SHARED_CREDITS_MAX, type ClassifiedCourse, classify, combinedDegreesTogether, conferralWindow, firstSemesterComplete, mscseSeparation, ndUndergraduateCounting, NON_DEGREE_CREDITS_MAX, overMaxTerms, priorNdUndergraduateCanCount, staleInProgressTerms } from '../engine/allocate.ts';
import { ndPostingOf } from '../engine/nd-posting.ts';
import { lumpCoverOf } from '../engine/nd-lump.ts';
import { fullTimeRecordsFrom, residencyToday, summerFullTimeFloor } from '../engine/requirements/residency.ts';
import { compareTerm, fallSpringSemesters, normalizeEntryTerm, seasonName, semesterNumber, termIndex, termLabel, termOfDate, termShort } from '../engine/term.ts';
import type { Rules } from '../data/types.ts';
import { coursesNeedingDgsReviewFor } from '../engine/review.ts';
import { shortName } from '../engine/short-names.ts';
import { audit } from '../engine/audit.ts';
import { GRADES } from '../engine/grades.ts';
import { formatCredits } from '../engine/credits.ts';
import { transcriptGapSemesters, withdrawalQuestion, withdrawalSemesters } from './withdrawals.ts';
import { uncoveredRegistrationGaps } from '../engine/registration-gaps.ts';
import type { AuditReport, CourseEntry, CourseLine, Grade, MilestoneDateKey, MilestoneDeadline, Program, Season, Student, Term } from '../engine/types.ts';
import { deadlineText } from './milestone-deadline.ts';
import { SOFTWARE_NAME, TOOL_NAME, cardBrand } from './brand.ts';
import { setGrade } from './course-grade.ts';
import { el, inactiveButton, longRun, option, simulationSendNote } from './dom.ts';
import {
  type Simulation,
  changesSentence,
  clampSimulationTerm,
  clearSimulation,
  countChangesSince,
  defaultSimulationTerm,
  loadSimulation,
  parseSimulationTermCode,
  routeLoadedFile,
  SIM_KEY,
  SIMULATION_FILE_PREVIEW_NOTE,
  SIMULATION_FILE_READING_NOTE,
  saveSimulation,
  simulationFileName,
  simulationFilePayload,
  simulationTermCode,
  simulationTerms,
  planCourseLines,
  setAsideNote,
  simulatedPlan,
  simulationToday,
  simulationWarnings,
} from './simulation.ts';
import { checkedWithLine, resultStamp, savedStamp } from './stamp.ts';
import { sourcesLine } from './provenance.ts';
import { formatYmdLong } from './handbook.ts';
import { planNotes } from './plan-notes.ts';
import { requirementProblemHref } from './report-problem.ts';
import { DGS, applyContactOverrides, contactCard, mailto, deciderContact } from './contacts.ts';
import { isEmbedded, placeInFrame, postScrollTo } from './embed.ts';
import { deciderTitle, decisionWording } from '../engine/decider.ts';
import {
  BACHELORS_YEAR_RANGE,
  COURSE_CREDITS_RANGE,
  GPA_RANGE,
  SEMESTER_COUNT_RANGE,
  TERM_YEAR_RANGE,
  LAST_YEAR,
  inRange,
  inputRefusal,
} from '../engine/ranges.ts';
import { inferMsOption } from '../engine/requirements/mscse.ts';
import { qualifierClockStart, qualifierPriorRulesEligible } from '../engine/requirements/phd.ts';
import { candidacySemesters, candidacySemestersPhrase, candidacyShiftClause, nonCseWord, timeLimitYearsWord, transferWindowWord } from './sheet-numbers.ts';
import { applyBackground, backgroundQuestions, choiceRow, completeBackground, describeBackground, isFourPlusOne, openBackgroundDialog, TOGETHER_EXCEPTION, transferClocksClause, type Background } from './background.ts';
import { draftForProgram, mergeReading } from './background-read.ts';
import { DEGREE_SLOTS, importsBusy, priorTranscriptSection, resetPriorImports } from './external-rows.ts';
import { EARLIER_OPEN, askedTranscripts, listComesFirst, listHeading, missingCount, missingForSummary, missingInBar, resultsWaitNote, skipsOf, transcriptsState, waitingFor } from './missing-transcripts.ts';
import { notImportedNote, transcriptsFirst, transcriptsFirstSummary, type ListActions } from './transcripts-first.ts';
import { statusMark } from './marks.ts';
import { courseCellLines } from '../engine/course-lines.ts';
import { hasBegun } from '../engine/requirements/context.ts';
import { type NdUploadArgs, ndPreviewOpen, ndTranscriptPreviewBlock, ndTranscriptUpload, resetNdImport } from './nd-row.ts';
import { forgetCachedOcrModel } from '../transcript/ocr-start.ts';
import { abandonReads, busyNote, readingTranscript } from './reads-in-flight.ts';
import { deriveNdMasters, derivePriorMs, isNotreDameCourse, reclassifyNotreDameCourses } from './prior-nd.ts';
import { isEarlyStartCourse } from '../engine/early-start.ts';
import { applyDeciderRule, applyFirstMentionRule } from './first-mention.ts';
import { labelCitations, labelCitationsIn } from './citations.ts';
import { canonicalUniversityName, knownUniversities } from './university-name.ts';
import { confirmDialog, openModal, returnFocusTo } from './dialogs.ts'; // not copy-dialog.ts, which loads at a click (2026-12-24)
import { plural } from './words.ts';
import { policyFold, rareFold, clearInvalid, errorLine, field, fieldset, labelWrap, markInvalid, radios } from './form-helpers.ts';
import { sectionRef } from './section-ref.ts';
import { createFocusKeeper } from './focus-keeper.ts';
import { type RefusedValues, applyRefusals, earlyYearRefusal, longYearRefusal, notADateRefusal, rangedNumber } from './refusals.ts';
import { ownValue } from './own.ts';
import { createToasts } from './toasts.ts';
import type { ShownRecord } from './request-emails.ts'; // a type: the emails themselves load at a request's click (openRequest)
import { advisorTransferList, requestItems, reviewNotes, type RequestButton } from './request-items.ts';
import { whenIdle } from './idle.ts';
import { cardWhy, whyFold } from './course-why.ts';
import { priorStudyLabel, programHistory } from './program-history.ts';
import { ndUndergraduateClause, notFinishedSentence, totalCreditsWord, transferRuleText } from './coursework-text.ts';
import { alongTheWayBox, applyCourseTick, examsTickOffered, mscseInterruptionTickOffered } from './page-decisions.ts';
import { clockBanner, semesterLine } from './page-band.ts';
import { dayInCurrentSemester } from './schedule-terms.ts';
import { diagnosticsCard, footer, masthead, noticeStrip, snapshotBanner, tabsNotLoadedBanner } from './page-frame.ts';
import { type RequestCardArgs, askDgsCard, askGradAdminCard } from './request-cards.ts';
import { renderReport, renderSummary, reqAnchorId, scoreLine } from './report.ts';
import { courseworkSentence, nearestDeadline, nextSteps, type NextStep } from './next-steps.ts';
import { finishedIn, importKey, keepRing, nextAfter, pendingOn, showNextStep, skippedBetween, stillToDo, targetOf, type PendingId } from './next-step.ts';
import { pageSheetIssues } from './sheet-warnings.ts'; // + a last_offered too late to be true (DGS 2026-11-08) and rows that disagree on the schedule (Q16, 2026-12-11)
import { mergeOrder, undoPosition } from './undo-order.ts';
import { unlistedNumberNote } from './unlisted-note.ts';
import { clickLoadMessage, loadAtClick } from './app-updated.ts';
import {
  type LoadCleanup,
  type Refusal,
  FileRefusal,
  LS_KEY,
  SEASONS,
  clearLocal,
  clearSetAside,
  continuedWithout,
  downloadJson,
  downloadText,
  emptyStudent,
  exampleRowsRemovedNote,
  exportFile,
  forgetContinued,
  forgetNotice,
  isIsoDate,
  loadLocal,
  loadedRecordToast,
  noticeSeen,
  parseSavedFile,
  recordHoldsEntries,
  rememberContinued,
  rememberNotice,
  saveLocal,
  setAsideRecord,
  storageWorks,
} from './state.ts';

/** Nothing entered yet: no course, milestone or GPA. */
const nothingEntered = (s: Student): boolean => s.courses.length === 0 && Object.keys(s.milestones).length === 0 && s.gpa === undefined;

// (The §4.4.1 core-title keywords moved to src/engine/core-title.ts on
// 2026-09-04 so the classifier and the import preview share them.)


/** What both Print buttons do since 2026-11-22 (results-page.ts), on hover. */
const PRINT_TITLE = 'Download your results as a web page, without your grades, to share with your advisor';

/** The three semesters as <option>s for a season dropdown, `selected` marked. */
function seasonOptions(selected?: Season): HTMLOptionElement[] {
  return SEASONS.map((se) => option(se, seasonName(se), selected === se));
}
/** The ENTRY term's seasons: fall and spring only (DGS 2026-10-03 — "Admissions
 * happen in Spring and Fall only"); a summer start is an early start whose
 * official matriculation is that fall, and state.ts reads a stored summer as
 * the fall. */
function entrySeasonOptions(selected?: Season): HTMLOptionElement[] {
  return (['fall', 'spring'] as const).map((se) => option(se, seasonName(se), (selected === 'summer' ? 'fall' : selected) === se));
}
/** How a grade reads in the dropdown and the table (I and W since 2026-10-03). */
function gradeLabel(g: string): string {
  return g === 'IP' ? 'In progress' : g === 'I' ? 'I (incomplete)' : g === 'W' ? 'W (withdrawn)' : g === 'V' ? 'V (audit)' : g;
}

// Simulation mode (DGS 2026-10-09; D6/D7): the reasons the inactive buttons
// give on hover and click are dom.ts's — SIMULATION_IMPORT_NOTE for the
// imports, simulationSendNote for the three things that send (moved there
// with the request cards on 2026-10-22, W11).

/** A §4.4.2 group's short name (short-names.ts) from its code, or the code
 * itself when the Categories tab does not define it. */
function groupShortName(rules: Rules, code: string): string {
  return shortName(rules.categoryGroups.find((x) => x.code === code)?.name ?? code);
}


/** The §4.4.2 groups a course may satisfy, in the Categories tab's own order
 * (DGS 2026-09-08 — a sheet cell may name one group, several, or `any`).
 * Empty when the course is ineligible or the DGS has not said. */
function groupsOf(rule: { categoryGroups?: string[] }, rules: Rules): string[] {
  const listed = rule.categoryGroups;
  if (!listed || listed.length === 0) return [];
  // In the Categories tab's own order, and only groups it actually defines —
  // a course listed everywhere names all five (the `any` keyword was retired
  // on 2026-09-18).
  const all = rules.categoryGroups.map((g) => g.code);
  return all.filter((g) => listed.includes(g));
}


/** Whether every course shows its "Counts toward" links (session-only, 2026-09-27). */
let showFeeds = false;
/** What the last hand-typed course was entered with — season, year, Where,
 * University and Taken as — so the next course form starts from it instead
 * of the defaults: a student typing a semester's courses from one university
 * re-picked five boxes per row (blue-team review 2026-10-17, U11). Never the
 * grade: it differs per row, and a copied grade would be a silent slip —
 * planned courses keep In progress anyway. Session-only, never saved; cleared
 * by Reset, by Load a file and when simulation mode is entered or left. */
let lastEntry: { season: Season; year: number; origin: CourseEntry['origin']; institution?: string; degreeLevel?: CourseEntry['degreeLevel'] } | undefined;
/** What is typed into the add-a-course form and not yet added (red-team
 * RT-153, 2026-12-10). The page is rebuilt on every change, and the form was
 * rebuilt from its defaults: ticking a box, correcting the GPA or a transcript
 * preview arriving emptied a half-filled course without a word. The form is
 * seeded from this; it is cleared when the course is added and wherever
 * `lastEntry` is. Session-only, never saved. `described`: the number box was
 * left since it was last typed in, so its note and group picker are showing. */
type CourseDraft = { id: string; title: string; credits: string; season: string; year: string; grade: string; origin: string; institution: string; level: string; group: string; described: boolean };
let courseDraft: CourseDraft | undefined;
/** When the add-a-course form last added a course (red-team RT-154,
 * 2026-12-10): a second Add or Enter a moment later reaches the emptied form,
 * and said "Enter a course number" beside the toast for the course just
 * added. Outside the form, which every render rebuilds. */
let lastAddedAt = 0;
/** The coursework rows in record order, with each removed row whose Undo may
 * still be pressed kept in its place, until its Undo is gone (red-team
 * RT-300, 2026-12-10; undo-order.ts; since RT-139 the toast's own dismiss
 * says when, as it holds while hovered or focused): undone in any order,
 * the rows come back as they were. Outside the table, which every render
 * rebuilds. */
let courseOrder: CourseEntry[] = [];
const heldRows = new Map<CourseEntry, number>();

export function startApp(root: HTMLElement, rules: Rules, today: NotreDameNow): void {
  // Sheet-driven contacts (2026-09-04): must run before ANYTHING renders —
  // the consent notice below already shows the DGS's name and address.
  applyContactOverrides(rules.parameters);
  /** What a saved record on this device carried that the app will not keep
   * (R1, 2026-09-18) — shown once the page is up, and put back in the field
   * it came from, so a figure that vanished is never unexplained. */
  const loadRefusals: Refusal[] = [];
  /** What opening the records on this device took out of them — the rows
   * "Load example" left (2026-10-17) — said once the page is up. */
  const loadCleanup: LoadCleanup = {};
  const saved = loadLocal(loadRefusals, loadCleanup);
  /** The day the page counts from: today, or the first day of the spring from
   * the day the course pages call it the current semester, in the last days of
   * December (DGS 2026-12-26: the self-check's current semester follows
   * theirs). Simulation mode starts from it too. */
  const currentIso = dayInCurrentSemester(rules, today.iso);
  // Simulation mode (DGS 2026-10-09; src/ui/simulation.ts): a stored
  // simulation means the student left the page in the mode, so it reopens in
  // it — the planning copy is the page's record, the real record stays in
  // memory (realStudent) and in its own storage key, untouched. A simulated
  // semester that has since become the past is lifted to the current one.
  const simulationRefusals: Refusal[] = [];
  let simulation: Simulation | undefined = loadSimulation(simulationRefusals, loadCleanup);
  if (simulation) simulation.term = clampSimulationTerm(simulation.term, currentIso);
  // Another tab or window of this browser can change the record after this
  // page read it (RT-158, red-team 2026-12-10): every change is saved whole,
  // so this page's next save would put its older copy back over the other
  // tab's work, without a word. What this page last read or wrote under the
  // record's two keys is kept, to tell a change made elsewhere (staleTab).
  const readStored = (key: string): string | null => {
    try {
      return localStorage.getItem(key);
    } catch {
      return null;
    }
  };
  let knownRecord = readStored(LS_KEY);
  let knownSimulation = readStored(SIM_KEY);
  /** The real record while the mode is on — what Exit puts back. Undefined
   * when no record was ever saved on this device. */
  let realStudent: Student | undefined = saved;
  /** Notre Dame's current year, for a fresh record's assumed entry (red-team
   * RT-309): the page's today, never the device's calendar. */
  const ndYear = Number(today.iso.slice(0, 4));
  let student: Student = simulation?.student ?? saved ?? emptyStudent(ndYear);
  /** The refusals of the record the page shows: the simulation's own when the
   * page opens in the mode (D11). */
  const activeRefusals = simulation ? simulationRefusals : loadRefusals;
  /** What opening the page has to say — the refusals of the record it shows,
   * the example rows taken out, "Simulation mode is still on" (red-team
   * RT-180, 2026-12-10). They were toasts raised while the opening notice was
   * open: behind its backdrop, four seconds each, each replacing the last, so
   * a returning student who read the notice saw none. They are held until the
   * notice closes (closeConsent), then listed together in one note at the top
   * of the page (openingNotesCard) until the student dismisses it. */
  let heldNotes: OpeningNote[] = [];
  let openingNotes: OpeningNote[] = [];
  /** The record's own refusals while the page shows a simulation (red-team
   * RT-303, 2026-12-10): the boxes they belong in, and the sentences not yet
   * said — the record's, when the page opened in the mode, where only the
   * plan's were shown. Exit puts both back with the record ("Your record
   * comes back exactly as it was when you entered"). */
  const recordRefused: RefusedValues = new Map();
  let recordNotesUnsaid: string[] = [];
  if (simulation) {
    applyRefusals(recordRefused, loadRefusals);
    recordNotesUnsaid = loadRefusals.map((r) => r.message);
  }
  // Department-approval gate (DGS request, 2026-09-03): shown at every visit
  // until the student clicks Continue — the tool is under testing and not yet
  // approved by the department. Once a visit since 2026-12-22 (DGS; noticeSeen,
  // state.ts): it came up again at every return from the course rules.
  // A native <dialog> shown with showModal() (usability review 2026-09-05,
  // item 3): focus moves into it, Tab stays inside, the page behind is inert,
  // Escape never closes it (DGS 2026-09-23; the handlers below), and focus
  // returns to the page when it closes — the ARIA dialog pattern, which the
  // old overlay div did not follow.
  // "I understand — continue" rather than "Agree" (usability review 2026-09-05,
  // item 9): the notice is informational, not a consent; only the day it was
  // answered is kept, for the visit.
  // The dialog is built by a function (2026-09-22) so that Reset can show it
  // again for the emptied record: program and earlier degrees are chosen
  // there and nowhere else.
  /** A new record starts at its Notre Dame transcript (DGS 2026-10-17: after
   * the notice, "New record only"): the "Start here" row is highlighted, and
   * focus goes to its Import. A returning student's page stays at the top. Also
   * when the page opens without the notice, so that the highlight is still there
   * after a look at the course rules (DGS 2026-11-05: “keep blinking until
   * students perform that step”). */
  const startAtImport = (): void =>
    showNextStep(nothingEntered(student) && stillToDo(askedFor, skipsOf(student)).has('import.nd') ? targetOf(document, 'import.nd', stepsShown, student.program) : undefined, nextStepNote, student);
  const openOpeningDialog = (prefill: Student | undefined): void => {
  // "Continue" (DGS 2026-09-29): the acknowledgement is a tick box INSIDE the
  // notice it acknowledges — "I understand — continue" at the foot of the
  // dialog read as the answer to the questions, not to the warning above them.
  const agreeButton = el('button', { class: 'btn primary', autofocus: true }, 'Continue');
  const ack = el('input', { type: 'checkbox', 'data-key': 'consent.ack', onchange: () => gate() }) as HTMLInputElement;
  // The program choice lives here (blue-team B2, 2026-09-18). It used to be a
  // SILENT default — emptyStudent() says `program: 'phd'` and nothing asked —
  // so an MSCSE student who missed the segmented control at the top read
  // seventeen Ph.D. checks (dissertation readers, the OCE, the eight-year
  // limit) and a footer saying 0 of 17 met. This dialog is already a forced
  // interaction at every visit; asking here removes the whole failure class.
  // A returning student's answer is pre-selected, so it stays one click.
  // Option rows like the questions below them (DGS 2026-09-29): a bold head
  // and the handbook chapter as the lighter line.
  const programRadios = el('div', { class: 'choices consent-program' });
  let chosenProgram: Program | undefined = prefill?.program;
  for (const [value, head, sub] of [
    ['phd', 'Ph.D. in Computer Science and Engineering', 'Handbook §4'],
    ['mscse', 'M.S. in Computer Science and Engineering (MSCSE)', 'Handbook §3'],
  ] as [Program, string, string][]) {
    programRadios.append(
      choiceRow({
        name: 'consent-program',
        value,
        head,
        sub,
        dataKey: `consent.program.${value}`,
        checked: prefill?.program === value,
        onChange: () => {
          chosenProgram = value;
          // The questions are the program's own (the MSCSE cannot already
          // hold the MSCSE): asked again for it, keeping what still applies.
          if (earlier !== undefined) earlier = draftForProgram(earlier, value);
          renderEarlier();
          gate();
        },
      }),
    );
  }
  // Nothing is pre-selected for a student with no record on this device, and
  // the button stays inactive until they answer — the report must not render
  // against a program nobody chose.
  // The earlier-degrees questions are asked here again (DGS 2026-12-08: "Now
  // that this initial question is becoming more complex, shall we complete
  // the question on the 'Before you continue' page without showing the app,
  // and show only the relevant import functions after student 'continue'?" —
  // reversing 2026-10-08's Option 1, which asked only the program here and
  // the rest on the page): under the program, one family at a time, each
  // follow-up under the answer that asks it, and Continue waits for a
  // complete answer. A returning student's answer is pre-selected; one that a
  // question added since leaves incomplete asks just that question.
  let earlier: Partial<Background> | undefined = prefill?.background ?? prefill?.backgroundDraft;
  if (earlier !== undefined && chosenProgram !== undefined) earlier = draftForProgram(earlier, chosenProgram);
  const earlierBox = el('div', { class: 'consent-earlier' });
  // A year refused in the transfer or 4+1 box (red-team RT-135): the box it
  // sits in; Continue waits until it is corrected or emptied.
  let refusedYear: string | undefined;
  const renderEarlier = (): void => {
    refusedYear = undefined; // the questions are built afresh, with no refused box
    earlierBox.hidden = chosenProgram === undefined;
    if (chosenProgram === undefined) {
      earlierBox.replaceChildren();
      return;
    }
    earlierBox.replaceChildren(
      el('p', { class: 'consent-earlier-title' }, 'Your earlier degrees'),
      el('p', { class: 'hint' }, 'Your answers decide which transcripts to import. You can change them later on the Transcripts card.'),
      backgroundQuestions(
        earlier,
        'consent',
        chosenProgram,
        (b, refused) => {
          earlier = { ...b };
          refusedYear = refused;
          gate();
        },
        true,
      ),
    );
    labelCitationsIn(earlierBox);
  };
  const answered = (): boolean => chosenProgram !== undefined && completeBackground(earlier, chosenProgram) !== undefined && refusedYear === undefined;
  const isReady = (): boolean => ack.checked && answered();
  // Why the button waits, said beside it (DGS 2026-09-29: a grey button with
  // no reason was the dialog's last line) — the tick, the questions, or both.
  const hint = el('span', { class: 'consent-hint' });
  const gate = (): void => {
    if (isReady()) agreeButton.removeAttribute('disabled');
    else agreeButton.setAttribute('disabled', 'disabled');
    // DGS 2026-09-30: say that the notice at the top must be acknowledged.
    const what = chosenProgram === undefined ? 'choose your degree' : 'answer the questions about your earlier degrees';
    hint.textContent =
      !ack.checked && !answered()
        ? `To continue, acknowledge the notice at the top by checking its box, and ${what}.`
        : !ack.checked
          ? 'To continue, acknowledge the notice at the top by checking its box.'
          : chosenProgram === undefined
            ? 'Choose your degree above to continue.'
            : refusedYear !== undefined
              ? `Correct ${refusedYear} above, or empty its box, to continue.`
              : 'Answer the questions about your earlier degrees above to continue.';
    hint.hidden = isReady();
  };
  renderEarlier();
  gate();
  const consentDialog = el(
    'dialog',
    { class: 'consent consent-overlay', 'aria-labelledby': 'consent-title' },
    el(
      'div',
      { class: 'consent-box' },
      cardBrand(TOOL_NAME),
      el('h2', { id: 'consent-title' }, 'Before you continue'),
      // In red (DGS 2026-09-22): the one sentence a tester must not miss —
      // with the acknowledgement it asks for right under it (DGS 2026-09-29).
      el(
        'div',
        { class: 'consent-warning' },
        el('p', {}, 'This tool has not been approved by the department yet. It is for testing and informational purposes only.'),
        el('label', { class: 'consent-ack' }, ack, el('span', {}, 'I understand — this tool is under testing and not yet approved by the department.')),
      ),
      // Open invitation for feedback (DGS wording, 2026-09-05). The coverage
      // caveat (COVERAGE_NOTICE) was shown here from 2026-09-05 until the DGS had
      // it removed from this notice later the same day; it still ends the alpha
      // banner, the footer and the copied summary via BETA_SCOPE_NOTICE.
      el(
        'p',
        {},
        `Any error report, suggestion, or feedback is welcome — please contact the DGS (Prof. ${DGS.name}, `,
        mailto(DGS.email),
        ').',
      ),
      el('fieldset', { class: 'field group step consent-program-group' }, el('legend', { class: 'step-title' }, 'Which degree are you working toward?'), programRadios),
      earlierBox,
      el('div', { class: 'consent-actions' }, agreeButton, hint),
    ),
  );
  // The page behind the opening dialog is hidden until it closes (DGS
  // 2026-09-23): a half-read report under a modal invited reading the wrong
  // program's results. The class goes on <html> so the backdrop still covers
  // the viewport.
  document.documentElement.classList.add('opening-dialog');
  // Only the button closes the notice (DGS 2026-09-23: Escape must not). Set
  // once the button has done its work, so the `close` event that follows is
  // not mistaken for an attempt to dismiss it.
  let finished = false;
  const closeConsent = (): void => {
    if (finished) return;
    finished = true;
    document.documentElement.classList.remove('opening-dialog');
    // What opening the page had to say waited for the notice (RT-180): drawn
    // with the page the answer gives, and said once the notice is gone. Reset
    // and the mode's own returns to the notice hold nothing.
    const notes = heldNotes;
    heldNotes = [];
    if (notes.length > 0) openingNotes = notes;
    // The answer takes effect BEFORE the dialog goes, so that by the time
    // anything can observe the notice gone, the page behind it already shows
    // the chosen program — otherwise a script (or a fast reader) can act on a
    // page that is about to re-render underneath them.
    const programChanged = chosenProgram !== undefined && chosenProgram !== student.program;
    // The earlier-degrees answer given here (DGS 2026-12-08) — the record's
    // own, as the Change dialog saves it: nothing in it is "read" any more.
    const answer = completeBackground(earlier, chosenProgram ?? student.program);
    const answerChanged = answer !== undefined && JSON.stringify(answer) !== JSON.stringify(student.background);
    const applyAnswer = (s: Student): void => {
      if (programChanged) {
        s.program = chosenProgram!;
        courseDraft = undefined; // the other program's form (RT-153)
      }
      if (answer !== undefined) {
        applyBackground(s, answer);
        s.backgroundDraft = undefined;
        s.backgroundRead = undefined;
        s.backgroundReadFrom = undefined;
      }
    };
    if (programChanged || answerChanged) {
      // The program chosen and the earlier degrees answered, not a step
      // finished: nothing is highlighted for them. A page that cannot be
      // drawn with the answer (red-team RT-218: a record that breaks the
      // other program's render) gets its record back from draw(), and the
      // notice stays with Continue live — it froze, `finished` already set.
      try {
        update(applyAnswer, { quiet: true });
      } catch (err) {
        finished = false;
        document.documentElement.classList.add('opening-dialog');
        heldNotes = notes;
        openingNotes = [];
        throw err;
      }
    } else if (notes.length > 0) render();
    rememberNotice(today.iso);
    if (consentDialog.open) consentDialog.close();
    consentDialog.remove();
    returnFocusTo();
    startAtImport();
    if (notes.length > 0) window.setTimeout(() => void (srStatus.textContent = openingNotesSaid(notes)), 0);
  };
  agreeButton.addEventListener('click', closeConsent);
  // Escape never closes it (DGS 2026-09-23; until then it closed the notice
  // once every family was answered). Three layers, because browsers differ:
  // the keydown is cancelled, which stops the close request where the HTML
  // spec's close-watcher rules apply; the `cancel` event is cancelled; and
  // Chrome, which lets a second Escape close a dialog whose `cancel` was
  // refused, finds the notice opened again straight away.
  consentDialog.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') e.preventDefault();
    // Enter continues once the button is live (DGS 2026-10-04: "let an Enter
    // key pressed by the user click the Continue button"), wherever the focus
    // is in the notice — the tick box just ticked, a choice — except where
    // Enter already does something of its own: a link (the DGS's address), a
    // button (Continue itself clicks natively), a drop-down or a text area.
    // Not while an input method is composing, nor with a modifier held.
    if (e.key !== 'Enter' || e.isComposing || e.shiftKey || e.ctrlKey || e.metaKey || e.altKey) return;
    const target = e.target as HTMLElement;
    if (target.closest('a, button, select, textarea, summary')) return;
    // A typed value (the year of a transfer) is taken first: leaving the box
    // fires its change, which records the answer — so Continue never goes
    // on with the value from before the edit, and goes on only if every
    // answer is still complete.
    if (target instanceof HTMLInputElement && target.type !== 'checkbox' && target.type !== 'radio') {
      target.blur();
      if (!isReady()) {
        target.focus();
        return;
      }
    }
    if (!isReady()) return;
    e.preventDefault();
    agreeButton.click();
  });
  consentDialog.addEventListener('cancel', (e) => e.preventDefault());
  consentDialog.addEventListener('close', () => {
    if (finished || !consentDialog.isConnected) return;
    if (openModal(consentDialog)) (consentDialog.querySelector<HTMLElement>('input:checked') ?? agreeButton).focus();
  });
  labelCitationsIn(consentDialog); // outside the root: "CSE Handbook §4" on the program choices (DGS 2026-10-03)
  document.body.append(consentDialog);
  placeInFrame(consentDialog); // embed mode: at the top of the frame, not the middle of a tall page (DGS 2026-09-16)
  // Focus the first thing still to answer (it used to fall through to the
  // DGS's email link): the acknowledgement while it is unticked — on every
  // visit — then the first question shown with nothing chosen, then the
  // choice already made, then Continue. Not the first radio in the page's
  // order (red-team RT-227, 2026-12-10): for a returning MSCSE student that
  // was the unchosen Ph.D., one Space from changing their degree.
  const firstToAnswer = (): HTMLElement => {
    if (!ack.checked) return ack;
    const groups = new Map<string, HTMLInputElement[]>();
    for (const r of consentDialog.querySelectorAll<HTMLInputElement>('input[type=radio]')) {
      if (r.closest('[hidden]')) continue;
      groups.set(r.name, [...(groups.get(r.name) ?? []), r]);
    }
    for (const group of groups.values()) if (!group.some((r) => r.checked)) return group[0]!;
    return consentDialog.querySelector<HTMLElement>('input:checked') ?? agreeButton;
  };
  if (openModal(consentDialog)) firstToAnswer().focus();
  };
  // Prefilled from the ACTIVE record — the simulation's when the page opens in
  // the mode (D11), the saved record otherwise.
  // Not asked again in the same visit (DGS 2026-12-22) while there is a record
  // that answers everything the notice asks: its degree and earlier degrees.
  const returning = simulation?.student ?? saved;
  const askedThisVisit = returning !== undefined && completeBackground(returning.background, returning.program) !== undefined && noticeSeen(today.iso);
  if (!askedThisVisit) openOpeningDialog(returning);

  // Established on the loading card (DGS 2026-09-07): the date at Notre Dame,
  // from the server this page came from when it answers, and read in Notre
  // Dame's own zone either way — never the device's idea of the calendar.
  const realTodayIso = today.iso;
  /** The date the AUDIT runs against, and every semester on the page is counted
   * from: `currentIso`, or in simulation mode the simulated semester's
   * (simulationToday — `currentIso` while the simulated semester is the current
   * one, else its first day). The transcript's empty semesters
   * (transcriptGapSemesters — a question about the transcript) are counted to
   * `currentIso` in the mode too. What the page prints, stamps or names a file
   * with — "printed on", the emails' "as of", savedAt, the rules' date — and
   * the bounds of a date box keep the real date, `realTodayIso`. The
   * registration-gap question (uncoveredRegistrationGaps) follows the engine:
   * in the mode a plan that leaves a fall or spring unregistered is warned
   * about, and the fold the warning points at opens off the same date (review
   * fix 2026-10-09). */
  const todayIso = (): string => (simulation ? simulationToday(simulation.term, currentIso) : currentIso);
  /** The check, on that date. Outside the mode the one date a student types
   * from a letter (probation) is still held against the calendar. */
  const check = (record: Student): AuditReport => audit(record, rules, todayIso(), simulation ? undefined : realTodayIso);
  // No default (policy review 2026-10-03, P1-residency-enrollment-c7): with
  // the Parameters row missing the residency rows cannot be evaluated, and
  // the Full-time terms list says so instead of counting from a built-in 9.
  const fullTimeFloor = rules.parameters.number('fulltime_credits_min');
  // The universities the ExternalCourses and Universities tabs know, for both University
  // boxes (manual course form, previous-transcript preview) — one
  // datalist per page (2026-09-06 evening). Built once, like the course list
  // below: both depend on the rules alone, and render() re-attaches the same
  // nodes on every rebuild.
  // What every result on this page was checked with (DGS 2026-10-11, item 8):
  // the rules' fingerprint, live or saved copy and date, the handbook's
  // edition and this build. The rules are read once, so it is made once.
  const stamp = resultStamp(rules);
  const knownUniversitiesList = el('datalist', { id: 'known-universities' }, ...knownUniversities(rules.external, rules.universities).map((u) => el('option', { value: u })));
  const knownCoursesList = el('datalist', { id: 'known-courses' });
  for (const [id, rows] of rules.courses) {
    const row = rows[rows.length - 1]!;
    if (!row.active) continue;
    const opt = el('option', { value: id });
    opt.label = `${id} — ${row.title}`;
    knownCoursesList.append(opt);
  }
  /** §4.4.2 group suggestions for this render (2026-09-08): course id → the
   * groups the student's other courses do not cover. Set in render(), read by
   * the coursework table, which is built later in the same pass. */
  let groupChoices: Record<string, string[]> = {};
  /** The plan's rows the simulation leaves out of this render's report (Q24,
   * simulation.ts `simulatedPlan`): set in render(), read by the coursework
   * table, which does not strike them through — they count once their
   * semester is simulated. */
  let setAsideRows = new Set<number>();

  /** Set once another tab or window changed the stored record after this
   * page last read or wrote it (RT-158). The page then shows an older copy:
   * it saves nothing more, says so above everything else, and offers a
   * reload — which shows the record as it is now. */
  let staleTab = false;
  const goStale = (): void => {
    if (staleTab) return;
    staleTab = true;
    cancelUndo(); // an open Undo would put the older record back
    window.setTimeout(() => render(), 0); // drawn after any rebuild in progress
  };
  /** Whether this page may still write: not once either key holds something
   * other than what this page last read or wrote there. */
  const mayWrite = (): boolean => {
    if (!staleTab && (readStored(LS_KEY) !== knownRecord || readStored(SIM_KEY) !== knownSimulation)) goStale();
    return !staleTab;
  };
  /** After this page writes: what it wrote is what is stored. */
  const rememberStored = (): void => {
    knownRecord = readStored(LS_KEY);
    knownSimulation = readStored(SIM_KEY);
  };
  // A browser that does not store the record (red-team RT-164, 2026-12-10):
  // site data blocked, the origin's storage full, a record too large. The
  // page kept saying "Your record stays in this browser" and the entries were
  // gone at the next visit. Now a lasting note says so at once, with the way
  // out, and the save card's heading changes while it holds. The embedded
  // page always says its entries may not be kept (DGS 2026-09-16), so the
  // note is the full page's.
  const STORAGE_FAILED_SAID = 'This browser is not saving your record. Your entries will not be here when you come back. Use “Save to a file” before you close this page.';
  let storageFailed = !isEmbedded() && !storageWorks();
  if (storageFailed) window.setTimeout(() => void (srStatus.textContent = STORAGE_FAILED_SAID), 0); // once the page is up
  // A stored record this page could not read, set aside by loadLocal rather
  // than lost (red-team RT-179, 2026-12-10): said above everything, with a
  // way to keep it, until the student deletes it or resets this device.
  let setAside = setAsideRecord();
  /** After a write: a refusal, or a write that works again, is shown — and
   * said, after the change's own announcement. */
  const noteStored = (stored: boolean): void => {
    if (isEmbedded() || stored === !storageFailed) return;
    storageFailed = !stored;
    window.setTimeout(() => {
      render();
      if (storageFailed) srStatus.textContent = STORAGE_FAILED_SAID;
    }, 0);
  };
  const STALE_NOT_SAVED = 'Not saved — your record was changed in another tab or window. Reload this page to see it as it is now.';
  /** A change refused because the record was changed elsewhere (RT-158). */
  const refusedAsStale = (): boolean => {
    if (mayWrite()) return false;
    toast(STALE_NOT_SAVED);
    return true;
  };

  /** Set once Notre Dame's calendar has moved past the day this page runs
   * against — a tab left open over midnight (red-team RT-013, 2026-12-10).
   * The page keeps working, but a banner says so and offers a reload, and
   * nothing is saved to a file, printed or sent with the old date: the date
   * comes with the rules (loading.ts), and a reload settles both again. */
  let newDay = false;
  const checkNewDay = (): boolean => {
    if (!newDay && dayHasChanged(today, Date.now())) {
      newDay = true;
      window.setTimeout(() => render(), 0); // drawn after any rebuild in progress
    }
    return newDay;
  };
  /** Save to a file, Print and the three emails refuse once the day moved. */
  const refusedAsNewDay = (): boolean => {
    if (!checkNewDay()) return false;
    toast(`Reload this page first — it was opened on ${formatYmdLong(realTodayIso) ?? realTodayIso}, and what you save, print or send would carry that date.`);
    window.setTimeout(() => document.querySelector<HTMLElement>('[data-key="newday.reload"]')?.focus(), 0);
    return true;
  };
  for (const ev of ['focus', 'pageshow'] as const) window.addEventListener(ev, () => void checkNewDay());
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') checkNewDay();
  });
  window.setInterval(() => {
    if (document.visibilityState === 'visible') checkNewDay();
  }, 60_000); // arithmetic only: no request

  /** The ONE place the record is saved (D1): in simulation mode the planning
   * copy goes under its own key and the real record is never written; outside
   * it, the record itself. Every save in this file goes through here — this
   * is the only call to state.ts's saver — so no path can turn a plan into
   * the real record (D2). Nothing is saved over a record another tab changed
   * since this page read it (RT-158). */
  const persist = (): void => {
    if (!mayWrite()) return;
    if (simulation) {
      simulation.student = student;
      noteStored(saveSimulation(simulation));
    } else {
      noteStored(saveLocal(student));
    }
    rememberStored();
  };

  /** What the page shows, set at every render: a request's email is built from
   * it when its button is clicked (openRequest, 2026-12-24) — the same report,
   * record and classification the cards were drawn from. The advisor's summary
   * and Print read it too. */
  let shown: ShownRecord | undefined;
  /** A request's two files. Fetched while the page is idle, once per page, when
   * the record first offers a request (below, in renderPage); its click finds
   * them here, or asks for them then. */
  const requestFiles = () => Promise.all([import('./request-emails.ts'), import('./copy-dialog.ts')]);
  let requestFilesAsked = false;

  /** What the page asks the student for, read after every render, and the
   * Next steps list it was read with (next-step.ts) — what a change is
   * measured against. */
  let askedFor: Set<PendingId> = new Set();
  let stepsShown: NextStep[] = [];
  /** A change's pending check: what was asked for before it, whether it is
   * one that finishes nothing (`quiet`), and the only steps it can finish
   * (`canFinish`, next-step.ts `finishedIn`). */
  type StepCheck = { before: Set<PendingId>; skipped: Set<PendingId>; quiet: boolean; canFinish?: readonly PendingId[] };
  let stepCheck: StepCheck | undefined;
  /** Measures a change once its page is drawn: a step it finished highlights
   * the next one (next-step.ts). */
  const runStepCheck = (check: StepCheck): void => {
    // A Skip is finished like the step (DGS 2026-11-07), and a skipped
    // step is never the next one.
    const skipped = skipsOf(student);
    const finished = finishedIn(check.before, askedFor, check.skipped, skipped, check.canFinish);
    if (finished.length > 0) showNextStep(nextAfter(document, finished, stillToDo(askedFor, skipped), stepsShown, student.program, skippedBetween(check.skipped, skipped, check.before)), nextStepNote, student);
  };

  // ---------- the render loop (red-team review 2026-12-10) ----------
  //
  // A change is drawn first and saved after (RT-156): the page used to save
  // every edit and then rebuild, with nothing to catch a rebuild that threw —
  // the edit stayed stored, the page went stale or blank, and at the next
  // visit the only way out deleted the whole record. Now update() keeps a
  // copy of the record as last drawn (`undrawn`), draws, and saves only a
  // record that was drawn; when the rebuild throws, the copy comes back, is
  // drawn, and the toast says the change was not saved — as "Load a file" and
  // the simulated semester have done since 2026-10-09.
  //
  // render() never runs inside itself (RT-133): removing a focused box that
  // holds typed text makes the browser fire its change in the middle of the
  // rebuild, and that change's own rebuild threw the outer one off. A change
  // that arrives mid-rebuild only changes the record and asks for one more
  // pass.
  //
  // A box committed on the way out is drawn a moment later (RT-136): its
  // change fires while focus is moving to the next control, and a rebuild
  // right then left focus on <body> after Tab, or swallowed the click that
  // moved it. The rebuild waits for the next task, and for the end of a
  // pointer press, so the click lands on the live control and focus is
  // restored to where Tab took it.
  //
  // A date box typed part by part is drawn when it is left or Enter is
  // pressed (RT-130, RT-131; dateBox below): browsers fire change at every
  // valid date on the way (the first year digit makes 0002-…), and a rebuild
  // under the caret sent the next digits into the wrong part.
  let rendering = false;
  let renderAgain = false;
  let changedDuringRender = false;
  /** The record as last drawn, while a change to it waits to be drawn — and
   * the course form's memory, which a change can move (add()). `of`: the
   * record it is a copy of; a record replaced since (a file loaded, Reset,
   * the simulation's way in or out) is never put back. */
  let undrawn: { record: string; lastEntry: typeof lastEntry; courseDraft: typeof courseDraft; of: Student } | undefined;
  /** A rebuild deferred to the next task (RT-136). */
  let renderTimer: number | undefined;
  /** A pointer is pressed: a deferred rebuild waits for its release. */
  let pointerDown = false;
  let heldForPointer = false;
  let heldTimer: number | undefined;
  /** A date typed part by part waits for its box to be left (RT-130); so does a
   * choice made by keys, for a pause at most (`chosenByKeys`). */
  let waitingForBlur = false;
  /** A step check that fired before its change was drawn. */
  let parkedCheck: StepCheck | undefined;
  const renderPending = (): boolean => renderTimer !== undefined || heldForPointer || waitingForBlur;

  /** Draws the record, then saves it; a rebuild that throws puts the record
   * back as it was last drawn (RT-156). */
  const draw = (): void => {
    if (renderTimer !== undefined) window.clearTimeout(renderTimer);
    if (heldTimer !== undefined) window.clearTimeout(heldTimer);
    renderTimer = heldTimer = undefined;
    heldForPointer = waitingForBlur = false;
    const before = undrawn?.of === student ? undrawn : undefined;
    undrawn = undefined;
    try {
      render();
    } catch (err) {
      parkedCheck = undefined;
      if (before !== undefined) {
        student = JSON.parse(before.record) as Student;
        lastEntry = before.lastEntry;
        courseDraft = before.courseDraft; // the course typed into the form comes back with it (RT-153)
        persist(); // in simulation mode this links the plan to the restored copy again
        render();
        toast('Something went wrong showing that change, so it was not saved — your record is as it was before it.');
      }
      throw err;
    }
    persist();
    const parked = parkedCheck;
    parkedCheck = undefined;
    if (parked === undefined) return;
    // A check still to come (this handler's own) measures from the earlier
    // "before"; otherwise the parked one runs now that its change is drawn.
    if (stepCheck !== undefined) {
      stepCheck.before = parked.before;
      stepCheck.skipped = parked.skipped;
    } else runStepCheck(parked);
  };

  /** A rebuild in the next task — after a pointer press ends, while one is
   * held (RT-136). Skipped when the change was drawn meanwhile, or when the
   * record it belongs to was replaced. */
  const scheduleRender = (): void => {
    if (renderTimer !== undefined || heldForPointer) return;
    if (pointerDown) {
      heldForPointer = true;
      // A release the page never sees (the pointer let go outside the
      // window) must not leave the change undrawn.
      heldTimer = window.setTimeout(releaseHeld, 1500);
      return;
    }
    renderTimer = window.setTimeout(() => {
      renderTimer = undefined;
      if (undrawn?.of !== student) {
        waitingForBlur = false;
        parkedCheck = undefined;
        return;
      }
      draw();
    }, 0);
  };
  function releaseHeld(): void {
    pointerDown = false;
    if (heldTimer !== undefined) window.clearTimeout(heldTimer);
    heldTimer = undefined;
    if (!heldForPointer) return;
    heldForPointer = false;
    scheduleRender(); // the click that follows the release runs first
  }
  document.addEventListener('pointerdown', () => void (pointerDown = true), true);
  document.addEventListener('pointerup', releaseHeld, true);
  document.addEventListener('pointercancel', releaseHeld, true);

  // A change to the record in another tab (RT-158): said at once — the storage
  // event fires only in the OTHER pages of this browser, never in the one that
  // wrote — and looked for again when this page comes back into view, or out
  // of the back/forward cache, which delivers no storage event. A click on the
  // page, once it is out of date, goes to the banner's Reload: everything else
  // is out of reach, and in a frame the banner may be scrolled away. (On the
  // click, not the press: the press's own focus change would undo it.)
  const checkStored = (): void => void mayWrite();
  window.addEventListener('storage', (e) => {
    if (e.key === null || e.key === LS_KEY || e.key === SIM_KEY) checkStored();
  });
  window.addEventListener('pageshow', (e) => {
    if (e.persisted) checkStored();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') checkStored();
  });
  document.addEventListener(
    'click',
    (e) => {
      if (!staleTab) return;
      const banner = root.querySelector<HTMLElement>('.stale-banner');
      if (!banner || banner.contains(e.target as Node)) return;
      banner.querySelector<HTMLElement>('button')?.focus({ preventScroll: true });
      postScrollTo(banner); // embedded only: the parent scrolls to it
    },
    true,
  );

  /** Boxes whose change is not typed text. */
  const NOT_TYPED = new Set(['checkbox', 'radio', 'file', 'button', 'submit', 'reset', 'range', 'color', 'image', 'hidden']);
  /** A change that commits a typed box as focus leaves it — Tab, or a click
   * on another control (RT-136): the box is no longer the focused element
   * when its change arrives. A change the page dispatched itself, or one
   * fired while the box keeps focus (Enter), is drawn at once. */
  const committedOnTheWayOut = (): boolean => {
    const e = window.event;
    if (e === undefined || !e.isTrusted || e.type !== 'change') return false;
    const t = e.target;
    const typed = t instanceof HTMLTextAreaElement || (t instanceof HTMLInputElement && !NOT_TYPED.has(t.type));
    return typed && t !== document.activeElement;
  };

  // A closed list takes letters, and fires change at each one: “B”, then “B-”.
  // Drawn at the first, the page put a new list in the old one's place, and the
  // browser's memory of the letters went with the old one: “B-” was saved as B+,
  // “su” as Spring, in every browser (review 2026-12-22). A choice made by keys is
  // drawn when the keys pause — the browsers forget the letters after a second —
  // or when the list is left.
  const KEYS_PAUSE_MS = 900;
  let keyed: { list: HTMLSelectElement; at: number } | undefined;
  let keysTimer: number | undefined;
  document.addEventListener('keydown', (e) => void (keyed = e.target instanceof HTMLSelectElement ? { list: e.target, at: e.timeStamp } : undefined), true);
  document.addEventListener('pointerdown', () => void (keyed = undefined), true);
  const chosenByKeys = (): boolean => {
    const e = window.event;
    return e !== undefined && e.isTrusted && e.type === 'change' && keyed !== undefined && e.target === keyed.list && e.timeStamp - keyed.at < KEYS_PAUSE_MS;
  };
  const drawKeyed = (now: boolean): void => {
    if (keysTimer === undefined) return;
    window.clearTimeout(keysTimer);
    keysTimer = undefined;
    if (!waitingForBlur) return; // drawn meanwhile, with another change
    if (now) draw();
    else scheduleRender();
  };
  document.addEventListener('focusout', (e) => {
    if (e.target instanceof HTMLSelectElement) drawKeyed(false);
  }, true);
  window.addEventListener('pagehide', () => drawKeyed(true)); // drawn, and so saved

  /** The student's own change: drawn, then saved (RT-156). A change that
   * finishes a step — the page no longer asks for something it asked for —
   * highlights the next one (DGS 2026-10-17, next-step.ts): measured once
   * the handler's last render is done (some actions render twice), against
   * what the page asked for before its first change. `quiet`: a change that
   * finishes nothing of the student's (a removal, the opening dialog, the
   * simulated semester) — the page re-renders and nothing is highlighted.
   * `canFinish`: the only steps the change can finish — an earlier-degrees
   * answer finishes the earlier-degrees step, never a step it took off the
   * page (DGS 2026-12-05; next-step.ts `finishedIn`). `deferRender`: a date
   * typed part by part, drawn when its box is left (dateBox, RT-130). */
  const update = (mutate: (s: Student) => void, opts: { quiet?: boolean; canFinish?: readonly PendingId[]; deferRender?: true } = {}): void => {
    // Refused, not made, once another tab changed the record (RT-158): the
    // control is drawn back as the record has it.
    if (!rendering && refusedAsStale()) {
      render();
      return;
    }
    if (stepCheck === undefined) {
      stepCheck = { before: askedFor, skipped: skipsOf(student), quiet: false };
      window.setTimeout(() => {
        const check = stepCheck;
        stepCheck = undefined;
        if (!check || check.quiet) return;
        // Its change not drawn yet: measured when it is (draw), from the
        // earliest "before".
        if (renderPending()) {
          parkedCheck ??= check;
          return;
        }
        runStepCheck(check);
      }, 0);
    }
    if (opts.quiet) stepCheck.quiet = true;
    if (opts.canFinish) stepCheck.canFinish = opts.canFinish;
    if (rendering) {
      // Fired by the rebuild itself (RT-133): the record changes, and
      // render() makes one more pass and saves it.
      mutate(student);
      changedDuringRender = renderAgain = true;
      return;
    }
    if (undrawn?.of !== student) undrawn = { record: JSON.stringify(student), lastEntry, courseDraft, of: student };
    mutate(student);
    if (opts.deferRender) {
      waitingForBlur = true;
      return;
    }
    if (chosenByKeys()) {
      waitingForBlur = true;
      window.clearTimeout(keysTimer);
      keysTimer = window.setTimeout(() => drawKeyed(false), KEYS_PAUSE_MS);
      return;
    }
    if (committedOnTheWayOut()) {
      scheduleRender();
      return;
    }
    draw();
  };

  // Numbers the form refuses (interface review R1, 2026-09-18) — refusals.ts.
  // The map lives here because render() rebuilds the page from the record on
  // every change: the refused text and its sentence are put back by `data-key`.
  const refusedValues: RefusedValues = new Map();
  // A semester picked while its year box is empty (red-team RT-146,
  // 2026-12-10). It is not part of the record — a semester without a year is
  // not stored (DECISIONS 2026-09-07, the award term may be unknown) — but its
  // select keeps showing it across re-renders, by `data-key`, until the year
  // arrives, the year box is emptied or the record is replaced. Every render
  // used to rebuild the select from the record with its default, and the year
  // typed afterwards was saved with a semester the student had not chosen.
  const pendingSeasons = new Map<string, Season>();
  /** What a semester select shows: the record's term, else the semester picked
   * before its year, else the default. */
  const seasonShown = (key: string, recorded: Season | undefined, fallback: Season): Season => recorded ?? pendingSeasons.get(key) ?? fallback;

  // The focus keeper (focus-keeper.ts): render() rebuilds the whole root, so
  // it remembers which control had focus before and restores it after.
  const { remember: rememberFocus, restore: restoreFocus, setFocusAfterRender } = createFocusKeeper(root);
  // The toast stack (toasts.ts), created once outside the root.
  const { toast, dismiss: dismissToast, notice, nextStepNote, cancelUndo, toastWithAction } = createToasts(setFocusAfterRender);
  let lastHeadline = '';
  /** Watches the two score headlines for the sticky bar (P-66); one per render. */
  let scoreObserver: IntersectionObserver | undefined;
  /** A visually hidden polite live region, created once OUTSIDE the root so
   * the rebuild never re-creates it (a re-created region is not announced):
   * screen-reader users hear the new headline after each change. */
  const srStatus = el('div', { class: 'visually-hidden', role: 'status', 'aria-live': 'polite', 'aria-atomic': 'true' });
  document.body.append(srStatus);

  /** The footer's disclosure ("Where the rules come from"; "What is still
   * being tested" went with P-3, 2026-09-19) prints OPEN and return to what the student had (trim
   * review 2026-09-18, P-71): closed, they printed as two bare headings.
   * The report's folds ("Relevant Policies", "Courses counted", the track
   * notes) print as the student left them on screen (DGS 2026-10-10: "Let
   * paper match the screen") — a closed one as its heading only, in every
   * browser; style-app.css keeps Firefox, which printed them open, to that.
   * Only the ones this handler opened are closed again; restoreFocus reads
   * the open state from the DOM, so a later re-render keeps the screen state. */
  window.addEventListener('beforeprint', () => {
    document.querySelectorAll<HTMLDetailsElement>('footer.legal details:not([open])').forEach((d) => {
      d.dataset.printOpened = '';
      d.open = true;
    });
  });
  window.addEventListener('afterprint', () => {
    document.querySelectorAll<HTMLDetailsElement>('details[data-print-opened]').forEach((d) => {
      d.open = false;
      delete d.dataset.printOpened;
    });
  });

  /** The sticky score bar (phones, ≤900 px) says what the score headline
   * says; while either headline — the phone summary's at the top or the
   * report's — is on screen, the bar is hidden (`.score-on-screen`,
   * style-app.css) and it returns as soon as the score scrolls off (trim review
   * 2026-09-18, P-66). The HEADLINES are watched, not the blocks: the summary
   * block's meters and jump link are often on screen after its score line
   * has gone. The previous render's observer is dropped with its nodes. */
  function watchScoreHeadlines(): void {
    scoreObserver?.disconnect();
    scoreObserver = undefined;
    const bar = root.querySelector<HTMLElement>('.sticky-score');
    const headlines = [...root.querySelectorAll<HTMLElement>('.summary-mobile .headline, .audit .scorehead .headline')];
    if (!bar || headlines.length === 0 || typeof IntersectionObserver === 'undefined') return;
    const onScreen = new Set<Element>();
    scoreObserver = new IntersectionObserver((entries) => {
      for (const e of entries) {
        if (e.isIntersecting) onScreen.add(e.target);
        else onScreen.delete(e.target);
      }
      bar.classList.toggle('score-on-screen', onScreen.size > 0);
      // …and on <html>: with the bar away, the floating boxes take its place at
      // the window's edge (style-app.css, ≤900 px).
      document.documentElement.classList.toggle('score-visible', onScreen.size > 0);
    });
    for (const h of headlines) scoreObserver.observe(h);
  }

  /** The two floating boxes stack: Next steps sits above the warnings box
   * (DGS 2026-10-08), so the warnings box's height — folded or open — is a
   * CSS variable the Next steps box offsets by. The Next steps box's own
   * height is one too: the page leaves room for both at its end, so they
   * never sit over the footer's last lines (cross-browser review,
   * 2026-10-10).
   *
   * The heights are reported by a ResizeObserver (efficiency round,
   * 2026-10-26): the browser measures the boxes in the layout it does anyway
   * before painting, and a variable is written only when its value changes.
   * Until then render() read `offsetHeight` itself, which forced the whole
   * new page to be laid out on the spot — about a quarter of every re-render
   * — and then laid out again once the variables were written. The observer
   * also follows a box folding, unfolding or reflowing in a resized window.
   * Called after every render (the boxes are new elements each time) and
   * when either box is folded or unfolded (the two classes below). */
  const floatVars = new Map<string, string>();
  const setFloatVar = (name: '--float-warnings' | '--float-steps' | '--report-w', value: string): void => {
    if (floatVars.get(name) === value) return;
    floatVars.set(name, value);
    document.documentElement.style.setProperty(name, value);
  };
  const floatHeight = (box: Element): string => `${(box as HTMLElement).offsetHeight + 8}px`;
  const floatObserver =
    typeof ResizeObserver === 'function'
      ? new ResizeObserver((entries) => {
          for (const e of entries) {
            if (e.target.classList.contains('audit-col')) setFloatVar('--report-w', `${Math.floor((e.target as HTMLElement).offsetWidth)}px`);
            else setFloatVar(e.target.classList.contains('warnings') ? '--float-warnings' : '--float-steps', floatHeight(e.target));
          }
        })
      : undefined;
  function layoutFloats(): void {
    const warnings = root.querySelector<HTMLElement>('.warnings.floating');
    const steps = root.querySelector<HTMLElement>('.attention.floating');
    // Two classes on <html> for style-app.css (blue-team review 2026-10-17):
    // `has-floats` while either box is on the page, so the toast stack keeps
    // clear of them (U16); `two-floats` while BOTH are open, so the pair is
    // capped together and the report keeps most of the window (U15). Set
    // before the heights are measured — the cap changes them.
    const open = (box: HTMLElement | null): boolean => box !== null && !box.classList.contains('folded');
    document.documentElement.classList.toggle('has-floats', warnings !== null || steps !== null);
    document.documentElement.classList.toggle('two-floats', open(warnings) && open(steps));
    if (!warnings) setFloatVar('--float-warnings', '0px');
    if (!steps) setFloatVar('--float-steps', '0px');
    // The boxes dock on the report column, edge to edge with it (DGS 2026-12-22,
    // D9): `--report-w` is the column's width, read by the same observer.
    const column = root.querySelector<HTMLElement>('.audit-col');
    if (floatObserver) {
      floatObserver.disconnect();
      if (column) floatObserver.observe(column);
      if (warnings) floatObserver.observe(warnings);
      if (steps) floatObserver.observe(steps);
    } else {
      // A browser without ResizeObserver (older than this page's floor): read
      // the heights now, as before 2026-10-26.
      if (warnings) setFloatVar('--float-warnings', floatHeight(warnings));
      if (steps) setFloatVar('--float-steps', floatHeight(steps));
    }
  }
  if (!floatObserver) window.addEventListener('resize', layoutFloats);

  /** Choices the page makes for the student (DGS 2026-09-12): whenever the
   * record itself shows the best answer, fill it in, say so in a toast, and
   * leave the control for the student to change. Only an UNSET choice is
   * filled, so a student's own pick is never overwritten. Returns the notices
   * to show — a non-empty list means the record changed and must be re-audited. */
  function autoSelect(report: ReturnType<typeof audit>): string[] {
    const notices: string[] = [];
    if (student.program === 'mscse' && (student.msOption ?? 'undecided') === 'undecided') {
      const inferred = inferMsOption(student);
      if (inferred) {
        student.msOption = inferred;
        notices.push(
          inferred === 'project'
            ? // The courses alone since 2026-12-19 (mscse.ts inferMsOption): no project-report or defense date is entered any more.
              'Project or thesis option set to “M.S. project” from your record (a Master’s project course). Change it under Milestones if that is wrong.'
            : 'Project or thesis option set to “M.S. thesis” from your record (thesis direction). Change it under Milestones if that is wrong.',
        );
      }
    }
    // 4+1 read off the transcript (F7, 2026-09-12): Notre Dame coursework
    // registered at the GRADUATE level yet dated inside the bachelor's degree
    // is the Integrated program's signature — a regular bachelor's registers
    // its 60000-level electives as undergraduate rows.
    // Not against a partial answer that already settles it (2026-10-08): a
    // "No" to the 4+1, or a bachelor's that is not Notre Dame CSE's.
    const draft = student.backgroundDraft;
    const draftSettles4plus1 = draft?.ndIntegrated !== undefined || (draft?.bachelors !== undefined && draft.bachelors !== 'nd-cse');
    if (student.background === undefined && !draftSettles4plus1 && student.integratedBsMs === undefined && student.bachelorsAwarded !== undefined) {
      const signature = student.courses.find(
        (c) => isNotreDameCourse(c) && c.registeredLevel === 'graduate' && termIndex(c.term) <= termIndex(student.bachelorsAwarded!),
      );
      if (signature) {
        student.integratedBsMs = true;
        student.integratedBsMsInferred = { how: `your Notre Dame transcript, which registers ${signature.courseId} at the graduate level inside your bachelor’s degree` };
        // …and the 4+1 question on the page shows it, read and marked (UI
        // review, 2026-10-08: the record said Yes while the question showed
        // neither answer).
        mergeReading(student, { answer: { ndIntegrated: true }, how: { ndIntegrated: `your Notre Dame transcript registers ${signature.courseId} at the graduate level inside your bachelor’s degree` }, source: 'nd' });
        notices.push('Your transcript shows the Integrated B.S. + M.S. (4+1): it registers graduate-level coursework inside your bachelor’s degree. Check the answer in the earlier-degrees questions in the Transcripts card.');
      }
    }
    if (student.program === 'phd') {
      const best = report.requirements.find((r) => r.id === 'phd.qualifier.categories')?.groupAssignments ?? {};
      const filled: string[] = [];
      for (const c of student.courses) {
        // Own text values only (red-team RT-218, own.ts): a course numbered
        // "constructor" read the Object function as its group.
        const own = ownValue(best, c.courseId);
        const group = typeof own === 'string' ? own : undefined;
        // A pick the course does not list is no pick (red-team RT-152): the
        // engine ignores it, so the row shows the group it actually used.
        const ownPick = c.assignedGroup !== undefined && groupsOf(resolveRuleRow(rules, c.courseId, c.term) ?? {}, rules).includes(c.assignedGroup);
        if (!group || ownPick) continue;
        c.assignedGroup = group as CourseEntry['assignedGroup'];
        filled.push(`${courseName(c)} → ${groupShortName(rules, group)}`);
      }
      if (filled.length > 0) {
        notices.push(
          `Specialization group chosen automatically to cover the most distinct groups (§4.4.2): ${filled.join('; ')}. You can change it next to the course.`,
        );
      }
    }
    return notices;
  }

  // The Who-to-contact card lives in one of two places by width, as on the
  // course rules page (DGS 2026-09-30: "move the contacts to the top right
  // corner, just like in the course rule page"): the masthead's right-hand
  // column from 900 px up, the end of the page below that and in the frame.
  // Two empty hosts, one node moved between them — one card in the document,
  // no duplicate heading. (B1 of 2026-09-18 had put it at the end in every
  // mode; the DGS wants it back at the top on a desk.)
  const contactHost = el('div', { class: 'contact-host' });
  const mainContactHost = el('div', { class: 'contact-host' });
  const contactNode = contactCard();
  // Moved only when its host changes: re-inserting the card drops keyboard
  // focus from a link inside it (which every print did, review 2026-10-10).
  const placeContact = (wide: boolean): void => {
    const host = wide && !isEmbedded() ? contactHost : mainContactHost;
    if (contactNode.parentElement !== host) host.append(contactNode);
  };
  const wideEnough = typeof window.matchMedia === 'function' ? window.matchMedia('(min-width: 900px)') : undefined;
  placeContact(wideEnough ? wideEnough.matches : true);
  // While printing the card stays where the screen had it (cross-browser
  // review, 2026-10-10): Chrome lays a printout out at the paper's width and
  // fired this change mid-print, so the card moved after the pages were laid
  // out — a blank last sheet on landscape paper from a narrow window.
  let printingNow = false;
  wideEnough?.addEventListener?.('change', (ev) => {
    if (!printingNow) placeContact((ev as MediaQueryListEvent).matches);
  });
  window.addEventListener('beforeprint', () => {
    printingNow = true;
  });
  window.addEventListener('afterprint', () => {
    printingNow = false;
    placeContact(wideEnough ? wideEnough.matches : true);
  });

  /** Rebuilds the page from the record — never inside itself (RT-133): a
   * call or a change that arrives while the page is being rebuilt asks for
   * one more pass, made when this one is done. A change made during the
   * rebuild is saved once the page that shows it is drawn. */
  function render(): void {
    if (rendering) {
      renderAgain = true;
      return;
    }
    rendering = true;
    try {
      // Three passes at most: a pass whose own rebuild keeps changing the
      // record would otherwise never end.
      for (let pass = 0; pass === 0 || (renderAgain && pass < 3); pass++) {
        renderAgain = false;
        renderPage();
      }
      if (changedDuringRender) persist();
    } finally {
      rendering = renderAgain = changedDuringRender = false;
    }
  }

  function renderPage(): void {
    const memo = rememberFocus();
    markSimulationMode(); // the <html> class and the tab title follow the mode and its semester
    // Simulation mode audits the plan without the courses graded for a
    // semester after the simulated one (red-team RT-311, DGS 2026-12-11, Q24
    // option 2a: simulation.ts `simulatedPlan`); everything the page computes
    // from the record below reads that copy, and the coursework table, which
    // shows every row of the plan, maps the lines back (`planCourseLines`).
    let plan = simulation ? simulatedPlan(student, todayIso()) : undefined;
    let audited = plan?.student ?? student;
    let report = check(audited);
    // What autoSelect picks is saved, and said, once the page that shows it
    // is built (RT-156) — below.
    const autoNotices = autoSelect(report);
    if (autoNotices.length > 0) {
      plan = simulation ? simulatedPlan(student, todayIso()) : undefined;
      audited = plan?.student ?? student;
      report = check(audited);
    }
    // In simulation mode a course "still In progress" after its semester ended
    // is warned about without "Import again", inert there (DGS 2026-10-25).
    if (simulation) report = simulationWarnings(report);
    // Nothing entered yet: the report describes the degree, not the student
    // (2026-09-08). Every row would otherwise read "Not yet" as if the student
    // had failed thirteen checks they have not been asked about.
    const untouched = nothingEntered(student);
    // The transcripts this record waits for (DGS 2026-12-27): while one is
    // missing, the list of them stands where the results would, until every one
    // is in or the student continues without it — and then the results say what
    // is not in them (missing-transcripts.ts). Not in simulation mode, where
    // nothing can be imported: a plan always shows its results, with that line.
    const transcripts = transcriptsState(student);
    const listFirst = !simulation && listComesFirst(transcripts, continuedWithout(realTodayIso), untouched);
    resultsWait = listFirst ? resultsWaitNote(transcripts) : undefined;
    const notImported = (key: string): HTMLElement | null => (untouched ? null : notImportedNote(transcripts, key, simulation ? undefined : toFirstMissing));
    groupChoices = report.requirements.find((r) => r.id === 'phd.qualifier.categories')?.groupChoices ?? {};
    setAsideRows = new Set(plan?.setAside.map((x) => x.index) ?? []);
    // The engine's classification of the record, once per render: the review
    // card, the milestones card and the Grad Admin request all read it — with
    // the date the audit runs against (todayIso(): the simulated one in
    // simulation mode), as audit() classifies. Until 2026-10-22 this call
    // passed no date (blue-team review 2026-10-17, W6), so an Incomplete past
    // its deadline was provisional in the report but missing from the review
    // request and the Grad Admin request beside it.
    // …and the courses the Notre Dame record's transferred-credit totals cover,
    // which audit() read from its allocation (nd-lump.ts, DGS 2026-12-26).
    const { classified } = classify(audited, rules, todayIso(), lumpCoverOf(report));
    // The courses waiting for a DGS decision, computed once from it (W6): the
    // next-steps counts and the review card list the same courses.
    const pending = coursesNeedingDgsReviewFor(classified, audited, rules.parameters);
    // What the record has for the Grad Admin, read once per render (efficiency,
    // 2026-10-07): the next-steps list reads which requests are ready, and the
    // Grad Admin card shows them. One per errand since 2026-12-19. The emails
    // were built here too until 2026-12-24; now each is built at its click.
    const gaRequest = requestItems(report, audited, rules, classified, todayIso());
    shown = { student: audited, rules, report, classified, pending, todayIso: todayIso(), printedIso: realTodayIso, stamp };
    if (!requestFilesAsked && !simulation && (gaRequest.count > 0 || pending.length > 0 || reviewNotes(report).length > 0)) requestFilesAsked = whenIdle(requestFiles);
    // What the record calls for next (DGS 2026-09-27): read once here, drawn
    // under the dial, in the phone summary and as the numbered list.
    // The courses waiting for the STUDENT's answer, not the DGS (UI review,
    // 2026-10-08): which degrees they already counted toward.
    const needsAnswer = audited.courses.filter((c) => c.countedToward === undefined && asksWhichDegrees(c, audited, rules)).map((c) => c.courseId);
    const next = {
      sentence: courseworkSentence(report, needsAnswer, todayIso()),
      steps: nextSteps({
        report,
        student: audited,
        ...(simulation || untouched ? {} : { missingTranscripts: transcripts.missing.length }),
        needsAnswer,
        review: { unlisted: pending.filter((p) => p.unlisted).length, caseByCase: pending.filter((p) => !p.unlisted).length, earlierOnly: pending.length > 0 && pending.every((p) => p.kind !== 'nd'), transfers: pending.filter((p) => p.decidesTransfer === true).length },
        // A credit transfer held for the first semester (DGS 2026-12-20) is
        // still a step: it waits, and says when (`firstSemesterDone` below).
        requests: { transfer: gaRequest.ready.transfer || gaRequest.firstSemester !== undefined ? gaRequest.transfers.filter((t) => t.recorded !== true).length : 0, qualifier: gaRequest.ready.qualifier, masters: gaRequest.ready.masters },
        ...(conferralWindow(audited, todayIso()).closed !== undefined ? { transferWindowClosed: conferralWindow(audited, todayIso()).closed } : {}),
        // §5.2's opening side, as the transfer row and the advisor summary read it (RT-036).
        firstSemesterDone: firstSemesterComplete(audited, normalizeEntryTerm(student.entryTerm).term, todayIso()).done,
        simulation: simulation !== undefined, // the sending steps fold into one "nothing is sent" step (D7)
      }),
      nearest: nearestDeadline(report),
      requestCount: gaRequest.count, // the all-met line names a request only then (RT-040)
    };
    root.replaceChildren(); // one call, not a removal per child: a change fired by a removed box cannot unsettle it (RT-133)
    root.append(
      // Landmarks + a skip link (usability review 2026-09-05, item 7): header
      // → main (notices, inputs, report, footer); the skip link jumps a
      // keyboard user straight to the report.
      el('a', { class: 'skip-link', href: '#report' }, 'Skip to the report'),
      masthead({
        program: student.program,
        rules,
        realTodayIso,
        semester: thisSemester(),
        contactHost,
        simulationChip: simulationChip(),
        tools: mastheadTools(report),
      }),
      el(
        'main',
        { id: 'main' },
        el(
          'p',
          { class: 'print-header' },
          // In simulation mode the printed page says so first, with the real
          // date it was printed on and the semester it pretends to be in (D10).
          simulation
            ? `SIMULATION — not your real record. Printed on ${realTodayIso}; the current semester in this simulation is ${termLabel(simulation.term)} — ${student.program === 'mscse' ? 'M.S. in CSE (§3)' : 'Ph.D. (§4)'}, entered ${termLabel(student.entryTerm)} — not an official audit; the DGS decides eligibility, the Grad Admin processes it.`
            : `Self-check printed on ${realTodayIso} — ${student.program === 'mscse' ? 'M.S. in CSE (§3)' : 'Ph.D. (§4)'}, entered ${termLabel(student.entryTerm)} — not an official audit; the DGS decides eligibility, the Grad Admin processes it.`, // "decides", as everywhere else (trim review 2026-09-18, P-60); the real date even in simulation mode (D5)
          // What the printout was checked with (item 8, 2026-10-11) — its own line.
          el('span', { class: 'print-stamp' }, checkedWithLine(stamp)),
        ),
        // Simulation mode's banner (DGS 2026-10-09): first thing in <main>, so
        // that nothing on the page can be read as the student's record while
        // the mode is on.
        simulationBanner(plan?.setAside.length ?? 0),
        simulationStrip(),
        // What opening the page had to say (red-team RT-180): the first notice
        // in <main> after the mode's own banner, until dismissed.
        openingNotes.length > 0 ? openingNotesCard() : null,
        // In a frame, which has no title for it to stand beside.
        isEmbedded() ? thisSemester() : null,
        noticeStrip(student.program),
        knownUniversitiesList,
        rules.source === 'snapshot' ? snapshotBanner(rules.syncedAt) : null,
        tabsNotLoadedBanner(rules),
        // Today's date from this device's clock, said for as long as the page
        // shows (red-team RT-024, 2026-12-10): the loading card said so and was
        // then wiped, and here the date decides the semester and Overdue. The
        // real date, in simulation mode too.
        clockBanner(today, realTodayIso, 'the current semester and every deadline on this page are wrong too'),
        // Phones and small tablets (2026-09-05, review item 2): the result
        // first, then the inputs, then the full report — plus a sticky score
        // bar with jump links (both hidden on wide screens by CSS).
        // On a narrow screen the report's summary sits ABOVE the inputs, which
        // is right once there is something to summarise — and 252 px of
        // "Getting started" between the student and the first control when
        // there is not (blue-team B1, 2026-09-18). An untouched record shows it
        // at the bottom with the rest of the report instead.
        untouched ? null : listFirst ? transcriptsFirstSummary(transcripts, transcriptActions) : renderSummary(report, next, notImported('summary.notImported')),
        el(
          'div',
          { class: 'layout' },
          el(
            'div',
            { class: 'inputs', id: 'inputs' },
            transcriptsCard(),
            standingCard(classified),
            coursesCard(plan && simulation ? planCourseLines(report.courseLines, plan, simulation.term) : report.courseLines),
            milestonesCard(classified, report),
            // After the four numbered cards, beside the Grad Admin's (DGS 2026-12-22,
            // D5): it stood between 3 and 4 and broke the count.
            askDgsCard(requestCardArgs(), pending, report),
            askGradAdminCard(requestCardArgs(), gaRequest, report),
            saveCard(report),
            // …with a last_offered too late to be true (DGS 2026-11-08), dated by today.
            diagnosticsCard(pageSheetIssues(rules, termOfDate(realTodayIso))),
          ),
          el(
            'div',
            { class: 'audit-col', id: 'report', tabindex: '-1', 'aria-label': 'Your report' },
            // The report's own heading, for screen readers (UI review, 2026-10-08).
            // Shown at 900 px and below, where the report is not beside the inputs (style-app.css).
            el('h2', { class: 'visually-hidden report-title' }, 'Your report'),
            // The warnings live inside the report since 2026-09-27, folded
            // under the meters (report.ts).
            // "Does this look wrong?" on every card (item 18), except in a plan.
            listFirst
              ? transcriptsFirst(transcripts, transcriptActions, untouched)
              : renderReport(report, untouched, next, {
                  ...(simulation ? {} : { problemHref: (r, pill) => requirementProblemHref(r, pill, checkedWithLine(stamp), deciderContact(student.program)) }),
                  why: (card) => cardWhy(card, audited, rules, report),
                  notImported: notImported('report.notImported'),
                }),
            // The finish card that stood here (R7, 2026-09-18: Reset at the
            // end for a shared machine) repeated the storage card's sentence
            // and its Save button; the DGS removed it on 2026-09-22 — Reset
            // sits in the storage card next to Print, and the advisor summary
            // button in the tools row at the top.
          ),
          // The footer is the layout grid's third child (DGS 2026-09-19): on a
          // wide screen it sits under the inputs column, in the space the
          // longer report column used to leave empty; on a phone the single
          // column keeps it last. Inside <main> it is no longer a contentinfo
          // landmark — a deliberate trade for the placement.
          footer({ program: student.program, stamp, contactHost: mainContactHost }),
        ),
        el(
          'nav',
          { class: 'sticky-score', 'aria-label': 'Your score, and jumps between inputs and report' },
          // On a phone the mode is said HERE, in the one fixed bar the page
          // already has (D9) — a second fixed strip would eat the small screen. It leads
          // to the mode's own card, where Exit is (design review 2026-12-22).
          el('span', { class: 'sticky-text' }, simulation ? el('a', { class: 'sticky-sim', href: '#simulation-lead' }, `Simulation · ${termLabel(simulation.term)}`) : null, simulation ? ' — ' : null, listFirst ? missingInBar(transcripts) : scoreLine(report)),
          el('a', { href: '#inputs' }, 'Inputs ↑'),
          el('a', { href: '#report' }, 'Report ↓'),
        ),
      ),
    );
    // Changed in another tab (RT-158): the banner above everything, and the
    // rest of the page out of reach — a copy that can no longer be saved is
    // read, not edited.
    if (storageFailed) root.prepend(storageBanner()); // RT-164: under the two banners below
    if (setAside !== null) root.prepend(setAsideBanner(setAside)); // RT-179
    if (staleTab) {
      const banner = staleBanner();
      root.prepend(banner);
      for (const child of Array.from(root.children)) if (child !== banner) (child as HTMLElement).inert = true;
    } else if (newDay) root.prepend(newDayBanner()); // RT-013: the page stays usable
    // The mode is repeated beside the report's headline (and in each request
    // card, where those are built) in every mode (review fix 2026-10-09): on a
    // phone the sticky score bar — the one marker that follows the student —
    // hides while a score headline is on screen, so the headline itself must
    // carry the mode; in the frame, which has no strip and no bar, likewise.
    // The headline is report.ts's; the chip is added here, after the fact,
    // like the first-mention rule — on EVERY headline the bar watches
    // (watchScoreHeadlines' selector): on a phone the report's own scorehead
    // is hidden (style-app.css) and the summary copy at the top of the page is the
    // headline on screen, so the chip on the report's alone left the phone
    // without a marker (closing e2e, 2026-10-09).
    if (simulation) for (const h of root.querySelectorAll('.summary-mobile .headline, .audit .scorehead .headline')) h.append(' ', simulationChip()!);
    // "Oral Candidacy Exam (OCE)" in full once, then "OCE" (DGS 2026-09-06
    // evening) — text nodes only, in document order, before focus is restored.
    applyFirstMentionRule(root);
    applyDeciderRule(root, student.program); // DGS → ADGS for an MSCSE student (2026-09-11)
    labelCitationsIn(root); // "CSE §4.2" — which document a section is from (DGS 2026-10-03)
    watchScoreHeadlines();
    layoutFloats();
    root.querySelector('.warnings.floating .warnings-toggle')?.addEventListener('click', () => requestAnimationFrame(layoutFloats));
    root.querySelector('.attention.floating .attention-toggle')?.addEventListener('click', () => requestAnimationFrame(layoutFloats));
    restoreFocus(memo);
    // What the page asks for now — a later change is measured against it (next-step.ts).
    askedFor = pendingOn(root, next.steps, askedTranscripts(student));
    stepsShown = next.steps;
    // The next step stays ringed until it is done (DGS 2026-11-05) — or skipped (2026-11-07).
    keepRing(document, stillToDo(askedFor, skipsOf(student)), stepsShown, student.program, student);
    // Announce the recomputed result to screen readers — only when it changed,
    // so a keystroke in a title field does not chatter.
    const headline = listFirst ? [`${listHeading(transcripts)}.`, missingCount(transcripts)].filter(Boolean).join(' ') : (root.querySelector('.scorehead .headline')?.textContent?.trim() ?? '');
    if (headline && headline !== lastHeadline) {
      if (lastHeadline !== '') srStatus.textContent = listFirst ? headline : `Report updated: ${headline}.`;
      lastHeadline = headline;
    }
    if (autoNotices.length > 0) {
      persist();
      notice(autoNotices.join(' '));
    }
  }

  // ---------- masthead, notice strips, snapshot banner ----------

  // masthead, noticeStrip and snapshotBanner live in src/ui/page-frame.ts
  // (blue-team review 2026-10-17, W11): they read only values and prebuilt
  // nodes, all passed in from render(); the tools row's six controls are
  // built here (mastheadTools), where their closures live.

  /** The masthead's tools row (page-frame.ts masthead), in order. */
  function mastheadTools(report: ReturnType<typeof audit>): HTMLElement[] {
    return [
      // The storage card's three buttons, here too (DGS 2026-09-24), first
      // in the row ("Load example" stood before them until 2026-10-17).
      // "Load a file" opens the storage card's own file input, so there is
      // one import path.
      el('button', { class: 'btn', 'data-key': 'tools.save', onclick: saveActiveToFile }, 'Save to a file'),
      el('button', { class: 'btn', 'data-key': 'tools.load', onclick: () => document.querySelector<HTMLInputElement>('[data-key="save.fileinput"]')?.click() }, 'Load a file'),
      printButton('tools.print'),
      // Before Reset (DGS 2026-09-22); it was at the end of the report from
      // the trim review (P-72) until then.
      advisorSummaryButton(),
      // Simulation mode (DGS 2026-10-09): the way in, between the advisor
      // summary and Reset; in the mode the same slot holds a second way out.
      simulation ? exitSimulationButton('tools.simulate.exit') : simulateButton('tools.simulate'),
      resetButton('tools.reset'),
    ];
  }

  // ---------- the missing transcripts (DGS 2026-12-27; missing-transcripts.ts) ----------

  /** Why Print and the advisor summary wait, while the list of missing
   * transcripts stands where the results would; undefined while the results
   * show. Set by each render, before the cards are built. */
  let resultsWait: string | undefined;

  /** The list's buttons. An Import presses the row's own, so that the card's
   * rules — one transcript at a time, the preview, the Add — are the same from
   * here; while that one is inactive, so is this. */
  const transcriptActions: ListActions = {
    importButton: (t, key) => {
      const attrs = { class: 'btn', type: 'button', 'data-key': key, 'aria-label': `Import — ${t.label}` };
      return ndPreviewOpen() || importsBusy()
        ? inactiveButton(attrs, busyNote(), toast, 'Import')
        : el('button', { ...attrs, onclick: () => root.querySelector<HTMLElement>(`[data-key="${importKey(t.id)}"]`)?.click() }, 'Import');
    },
    answerButton: (key) => el('button', { class: 'btn', type: 'button', 'data-key': key, onclick: () => openBackgroundDialog(student, update, key) }, 'Answer'),
    goOn: (key) => {
      rememberContinued(realTodayIso, { ids: waitingFor(transcriptsState(student)), newRecord: nothingEntered(student) });
      dismissToast(); // “Your results are not shown yet”, if Print had just said so
      render();
      // The button went with the list: focus is on what took its place.
      const results = key.startsWith('transcripts.top.') ? root.querySelector<HTMLElement>('.summary-mobile') : document.getElementById('report');
      if (!results) return;
      results.tabIndex = -1;
      results.focus({ preventScroll: true });
      if (results.getBoundingClientRect().top < 0) results.scrollIntoView({ block: 'start' });
    },
  };

  /** From the line on the results: the first missing transcript's row, ringed
   * as a next step is. */
  const toFirstMissing = (): void => {
    const [first] = waitingFor(transcriptsState(student));
    const target = first === undefined ? undefined : targetOf(document, first, stepsShown, student.program);
    if (target) showNextStep(target, nextStepNote, student);
    else if (ndPreviewOpen() || importsBusy()) toast(busyNote());
    else document.getElementById(first === EARLIER_OPEN ? 'earlier-degrees' : 'transcripts')?.scrollIntoView({ block: 'center' });
  };

  /** What the two request cards (request-cards.ts) read, built per call —
   * the record as it is now, never captured. */
  function requestCardArgs(): RequestCardArgs {
    return { student, toast, inSimulation: simulation !== undefined, simulationChip, openRequest: (button) => void openRequest(button) };
  }

  /** A request's button: its email's builder and the copy window do not come
   * with the page (DGS 2026-12-24; nor the advisor summary's since 2026-10-26)
   * but once it is idle, or at this click. The email is built from what the
   * page shows then: a change made meanwhile, or by the click itself as it left
   * a box, is drawn first, so the email and the page behind it cannot differ. */
  async function openRequest(button: RequestButton): Promise<void> {
    if (refusedAsNewDay()) return; // RT-013
    const loaded = await loadAtClick(requestFiles, (replaced) => cannotLoad('request', replaced)); // RT-161
    if (loaded === undefined) return;
    if (renderPending()) draw();
    if (simulation || shown === undefined) return; // no request leaves a plan (D7)
    const [{ requestMessage }, { copyDialog }] = loaded;
    const message = requestMessage(button, shown);
    if (message !== undefined) void copyDialog(message);
  }

  // ---------- standing ----------

  /** A Ph.D. student's own Notre Dame MSCSE (DGS 2026-10-03: "Within CSE, the
   * graduate school treats MS and PhD the same graduate program"): its
   * coursework is Ph.D. coursework, not transfer credit — said on the standing
   * card and above the MSCSE's courses (policy review round 3, P3-cse-5-6-3,
   * where the §5.2 paragraph used to stand). Unless five years or more
   * separate the two (DGS 2026-10-06, with P3-cse-5-6-3; Academic Code §5.5):
   * then every MSCSE course waits for the DGS and the Graduate School. */
  function ownMscseSentence(): string {
    const fourPlusOne = student.background?.graduate === 'nd-4plus1';
    // The rows below state only the fact; the reason and the "no approval,
    // no §5.2 cap" are said here once (UI review, 2026-10-08).
    const base = `Your Notre Dame MSCSE coursework is not transfer credit: the Graduate School treats the CSE MSCSE and Ph.D. as one graduate program, so each MSCSE course not applied to your bachelor’s degree counts in full as Ph.D. coursework, with no transfer approval and no §5.2 cap — its own line says how${fourPlusOne ? ', and courses shared with your bachelor’s degree follow §3.5' : ''}.`;
    const separated = mscseSeparation(student);
    return separated === undefined
      ? base
      : `${base} But your MSCSE ended in ${termLabel(separated)}, five years or more before you entered the Ph.D. in ${termLabel(normalizeEntryTerm(student.entryTerm).term)}: a separation that long from the graduate program may forfeit its credit and coursework (Academic Code §5.5), so every MSCSE course counts only once the DGS reviews it and the Graduate School approves — the review request asks.`;
  }
  /** An unfinished program in another Notre Dame department (policy review
   * round 3, P3-dh-3.14-3.20-1; DGS 2026-10-06: "Apply the handling"). A move
   * into CSE from it is a program transfer: the Graduate School does not reset
   * the clock and may require a plan of study naming the prior courses it
   * accepts (DGS Handbook §3.15) — the import keeps the first admission as the
   * entry term (2026-10-03, item 16), so those courses are this program's
   * coursework, not §5.2 transfer credit. §5.2's six stays only for courses
   * from a separate earlier admission: Notre Dame graduate courses dated
   * before the entry term. */
  function ndOtherUnfinishedSentence(unfinished: string, finished: string): string {
    const separateEarlier = student.courses.some((c) => c.origin === 'transfer' && isNotreDameInstitution(c.institution) && c.degreeLevel !== 'bachelors');
    if (separateEarlier) return ` Your earlier Notre Dame program in another department was not finished — another graduate program under §5.2, so up to ${unfinished} credits from it may transfer; it would be ${finished} after a finished degree.`;
    const nonCse = `${student.program === 'mscse' ? '§3.2' : '§4.2'}’s ${nonCseWord(rules, student.program)}-credit allowance`;
    return ` You moved into CSE from an unfinished Notre Dame program in another department: the Graduate School treats that as a program transfer, which does not reset your clock (DGS Handbook §3.15). Its courses are on your Notre Dame record from your first admission, ${termLabel(normalizeEntryTerm(student.entryTerm).term)}, and count under the course rules — a course outside CSE within ${nonCse}, and a course not in the rules waits for the DGS. The DGS confirms which earlier courses are accepted (the Graduate School’s plan of study, DGS Handbook §3.15).`;
  }
  /** Whether a prior Notre Dame course group holds the student's own MSCSE. */
  function holdsOwnMscse(): boolean {
    const g = student.background?.graduate;
    return student.program === 'phd' && (student.ndMasters !== undefined || g === 'nd-mscse' || g === 'nd-4plus1' || g === 'nd-mscse-transfer');
  }
  /** What the earlier-degrees answer means for THIS student, one sentence
   * with the numbers from the Parameters tab (clarity review 2026-09-26) —
   * in place of "(§5.2 transfer caps, the MSCSE already held and the
   * Integrated 4+1 follow from this.)", which named the rules and not the
   * consequence. */
  function backgroundConsequence(b: Background): string {
    const n = (key: string): string => {
      const v = rules.parameters.number(key);
      return v === undefined ? 'a number of' : String(v);
    };
    const finished = n(student.program === 'mscse' ? 'ms_transfer_completed_ms_credits_max' : 'phd_transfer_completed_ms_credits_max');
    const unfinished = n('transfer_unfinished_ms_credits_max');
    // An unfinished Ph.D. has no stated limit (Academic Code §4.6 states six
    // for an unfinished master's only): the six is this page's working limit,
    // as the transfer card says (policy review round 4, P4-transfer-4; DGS
    // 2026-10-12). `who` opens the sentence; `tail` follows the number.
    const notFinished = (who: string, tail = ''): string => notFinishedSentence(student, who, unfinished, finished, tail);
    if (b.graduate === 'elsewhere') {
      return b.finished
        ? ` You finished a graduate degree elsewhere, so up to ${finished} credits from it may transfer (§5.2); it would be ${unfinished} if that program were unfinished.`
        : ` ${notFinished('Your earlier graduate program')}.`;
    }
    // A degree elsewhere beside the MSCSE held (P3-prior-programs-1; DGS
    // 2026-10-07: option (a)), with its own §5.2 allowance; the five years
    // count back from the MSCSE admission (P3-prior-programs-4 (b)).
    if (b.graduate === 'nd-mscse' || b.graduate === 'nd-4plus1') {
      const outside = b.alsoElsewhere
        ? b.finished
          ? ` You also finished a graduate degree at another university, so up to ${finished} credits from it may transfer (§5.2), counted back ${transferWindowWord(rules, student.program)} years from your admission to the MSCSE; it would be ${unfinished} if that program were unfinished.`
          : ` ${notFinished('Your graduate program at another university', `, counted back ${transferWindowWord(rules, student.program)} years from your admission to the MSCSE`)}.`
        : '';
      // One line here (UI review item 1; DGS 2026-10-08: option (c)) — the
      // reason sits once above the MSCSE's courses; unless five years or more
      // separate the two, when the full sentence is the warning itself.
      const own = mscseSeparation(student) === undefined ? 'Your MSCSE courses count as Ph.D. coursework, not transfer credit — see Coursework.' : ownMscseSentence();
      return ` ${own}${outside}`;
    }
    // No stated limit without an earlier program (policy review round 3,
    // P3-cse-5-6-1; DGS 2026-10-06): §5.2 caps only what comes from an
    // unfinished or a completed program, so the DGS decides — "may transfer"
    // with a number read as an allowance no document gives.
    const noStatedLimit = `the DGS decides whether a course from another university transfers, and how much (§5.2 sets a limit only after a graduate program); this page holds it to ${unfinished} until then`;
    if (b.graduate === 'nd-mscse-transfer') {
      // A degree elsewhere beside the transfer (P3-prior-programs-2; DGS
      // 2026-10-07: option (a)) is a prior program under §5.2.
      const outside = b.alsoElsewhere
        ? b.finished
          ? `You finished a graduate degree at another university, so up to ${finished} credits from it may transfer (§5.2); it would be ${unfinished} if that program were unfinished`
          : notFinished('Your graduate program at another university')
        : `No earlier degree: ${noStatedLimit}`;
      return ` ${outside}; your MSCSE coursework counts as Ph.D. coursework (one graduate program). The §4.3 ${timeLimitYearsWord(rules, 'phd')} years and ${candidacySemestersPhrase(rules)} count from the semester you started the MSCSE; the §4.4 qualifier clocks and the first-year seminars (§4.2) ${transferClocksClause(b.transferredTerm, { your: true, start: 'the semester you started the MSCSE' })}.`;
    }
    if (b.graduate === 'nd-other') {
      // Another Notre Dame department is "another graduate program at Notre
      // Dame" (Academic Code §4.6; DGS 2026-10-03) — the §5.2 caps apply.
      return b.finished
        ? ` You finished a graduate degree at Notre Dame in another department — another graduate program under §5.2, so up to ${finished} credits from it may transfer; it would be ${unfinished} if that program were unfinished.`
        : ndOtherUnfinishedSentence(unfinished, finished);
    }
    return ` No graduate degree before this program: ${noStatedLimit}.`;
  }
  /** The whose-semester sentence, only for a student who came through the
   * Notre Dame MSCSE (DGS 2026-09-27, clarity proposal 5); it stood on every
   * Ph.D. record before. */
  function mscseClockSentence(): string {
    const cameThroughMscse = student.program === 'phd' && (student.background?.graduate === 'nd-mscse-transfer' || student.ndMasters !== undefined);
    if (!cameThroughMscse) return '';
    // Only the case the earlier-degrees answer names, once it names one (UI
    // review, 2026-10-08; extends clarity proposal 5); both while unanswered.
    const g = (student.background ?? student.backgroundDraft)?.graduate;
    const unfinished = ` You came into the Ph.D. from an unfinished Notre Dame MSCSE, so this is the semester you started the MSCSE (§4.3, §4.5 and admission to candidacy count from it; the §4.4 qualifier clocks and the first-year seminars ${transferClocksClause((student.background ?? student.backgroundDraft)?.transferredTerm, { your: true, start: 'this semester' })}).`;
    const finished = ' You finished the MSCSE first, so this is the semester you started the Ph.D. (§4.5).';
    if (g === 'nd-mscse-transfer') return unfinished;
    if (g === 'nd-mscse' || g === 'nd-4plus1') return finished;
    return ' Came into the Ph.D. from an unfinished Notre Dame MSCSE? Then this is the semester you started the MSCSE (§4.3, §4.5 and admission to candidacy count from it; the §4.4 qualifier clocks and the first-year seminars from your transfer). Finished the MSCSE first? Then it is the semester you started the Ph.D. (§4.5).';
  }
  function standingCard(classified: readonly ClassifiedCourse[]): HTMLElement {
    // The entry term drives the §4.3 residency count and every deadline. When
    // the student sets it, the "inferred/assumed" flag clears and every Notre
    // Dame course is re-filed as program or prior coursework (2026-09-05).
    const setEntry = (mutate: (s: Student) => void) =>
      update((s) => {
        mutate(s);
        s.entryTermInferred = undefined;
        const moved = reclassifyNotreDameCourses(s);
        // Re-filing can turn program coursework into an earlier degree's
        // coursework, which changes the §5.2 cap: a student who corrects the
        // entry term to their Ph.D. start has just told the app about a prior
        // graduate program (2026-09-09 — the cap was staying at 6).
        // Whether their Notre Dame master's was earned BEFORE this program or
        // along the way turns on the same term, so it is re-read first and the
        // cap follows it (2026-09-10 — a 4+1 correcting the term got 6).
        // …unless the earlier-degrees questions are answered: the answer
        // settles both facts, and re-deriving them from ANY Notre Dame
        // conferral let a master's from another department flip a Ph.D. record
        // into the own-MSCSE path (policy review 2026-10-03; the import path
        // has had this guard since 2026-09-22).
        if (s.background === undefined) {
          deriveNdMasters(s);
          derivePriorMs(s);
        }
        if (moved.toPrior + moved.toProgram > 0) {
          window.setTimeout(
            () =>
              toast(
                // Plain words (UI review, 2026-10-08): not "re-filed" or "prior coursework".
                `Entry term changed: ${moved.toPrior + moved.toProgram} Notre Dame course${moved.toPrior + moved.toProgram === 1 ? ' is' : 's are'} listed again` +
                  (moved.toPrior > 0 ? ` — ${moved.toPrior} now as taken before you entered (before ${termLabel(s.entryTerm)})` : '') +
                  (moved.toProgram > 0 ? ` — ${moved.toProgram} now as taken in this program` : '') +
                  '.',
              ),
            0,
          );
        }
      });
    const seasonSel = el('select', {
      'aria-label': 'Entered the program — semester',
      'data-key': 'standing.season',
      onchange: (e) => setEntry((s) => void (s.entryTerm.season = (e.target as HTMLSelectElement).value as Season)),
    });
    seasonSel.append(...entrySeasonOptions(student.entryTerm.season));
    // The entry term is the hinge of every deadline in §4 (and §3.3's five
    // years), so a year outside 2000–2040 is refused rather than ignored: the
    // old handler fell back to the stored year and said nothing (R1).
    const { input: yearInput, error: yearError } = rangedNumber({
      key: 'standing.year',
      range: TERM_YEAR_RANGE,
      value: String(student.entryTerm.year),
      allowEmpty: false, // a record always has an entry term
      attrs: { 'aria-label': 'Entered the program — year' },
      commit: (value) => setEntry((s) => void (s.entryTerm.year = value!)),
    }, refusedValues, toast);
    // While the term is a guess (fresh record) or a transcript reading, say so
    // — a wrong entry term silently shifts every deadline (bug report 2026-09-05).
    const inferred = student.entryTermInferred;
    // A Notre Dame MSCSE finished before the Ph.D. (blue/red-team review of
    // Option 1, 2026-10-08): the Ph.D.'s clocks start at the Ph.D. admission
    // (DGS 2026-09-10, 2026-09-26), which insideND's transcript does not show —
    // its first graduate term is the MSCSE's. The action comes right after the
    // reading (UI review, 2026-10-08).
    const heldMscseReading = student.program === 'phd' && inferred !== undefined && inferred.how !== 'assumed' && !/admit-term|admission/.test(inferred.how) && heldNdMscse(student.background ?? student.backgroundDraft);
    // A move into CSE from an unfinished program in another Notre Dame
    // department (UI review item 11; DGS 2026-10-09: option (b)): the term read
    // is the first CSE term; the transfer keeps the earlier clock (DGS Handbook
    // §3.15), so the note asks for that program's first term, which the
    // transcript shows.
    const earlierAnswer = student.background ?? student.backgroundDraft;
    const unfinishedOtherReading = inferred?.alternative?.otherProgram === true && earlierAnswer?.graduate === 'nd-other' && earlierAnswer.finished === false;
    const entryNote = inferred
      ? el(
          'p',
          { class: 'hint warn entry-note' },
          inferred.how === 'assumed'
            ? `${termLabel(student.entryTerm)} is assumed — set the semester you entered the program. `
            : unfinishedOtherReading && inferred.alternative
              ? `${termLabel(student.entryTerm)} was read from your transcript (${inferred.how}). Your earlier degrees say you moved into CSE from an unfinished program in another Notre Dame department — a program transfer, which keeps that program’s clock (DGS Handbook §3.15): set the semester you entered it, ${termLabel(inferred.alternative.term)} on your transcript. `
            : heldMscseReading
              ? // A transcript that shows a degree awarded mid-record suggests the
                // Ph.D.'s start (red-team RT-297, 2026-12-10): said here, hedged —
                // the degree need not be the MSCSE — and not again as a Note below.
                `${termLabel(student.entryTerm)} was read from your transcript (${inferred.how}). That is your MSCSE’s first semester: your earlier degrees say you finished the Notre Dame MSCSE before the Ph.D., so set the semester you entered the Ph.D. here — ${inferred.alternative ? `your transcript suggests ${termLabel(inferred.alternative.term)}, the first graduate semester after a degree it shows awarded` : 'your transcript does not show it'}. `
              : `${termLabel(student.entryTerm)} was read from your transcript (${inferred.how}). Check it. `,
          // "Looks right" sits right after the fact it confirms (blue-team
          // review 2026-10-17, U5): it was the last token of a six-line box,
          // after the W-CL103 sentence, the Note and the non-degree sentence,
          // and the next-step ring circled the whole box. Every sentence
          // stays as approved; the explanation follows on a second line.
          // Confirming the reading as it is (UI review, 2026-10-08) — the same
          // as re-picking the term; not offered where the term read is known
          // to be the MSCSE's.
          // A Ph.D. reading that may be the MSCSE's start waits for the
          // earlier-degrees answer, which says whether it is (verification of
          // the UI review, 2026-10-08).
          // …and an ASSUMED term too (DGS 2026-12-08: "I don't see a button to
          // confirm this. Add a button for students to confirm.").
          inferred.how === 'assumed' || (!heldMscseReading && !unfinishedOtherReading && (student.program === 'mscse' || student.background !== undefined || /admit-term|admission/.test(inferred.how)))
            ? el(
                'button',
                {
                  class: 'btn tiny confirm-reading',
                  'data-key': 'standing.entry.confirm',
                  'aria-label': `Looks right — ${termLabel(student.entryTerm)}`, // the visible words first (red-team RT-230, WCAG 2.5.3)
                  onclick: () => {
                    setFocusAfterRender(student.bachelorsAwardedInferred?.before ? 'standing.bachelors.exact' : 'standing.bachelors.season');
                    setEntry(() => undefined);
                  },
                },
                'Looks right',
              )
            : '',
          el('br'),
          student.program === 'phd'
            // The four deadlines are each a report row with a Deadline chip;
            // the §s stay (trim review 2026-09-18, P-11); the approved wording
            // (W-CL103) — "a transfer" is a move before finishing, which keeps
            // the clock.
            ? `The residency count (§4.3) and every deadline (§4.2’s first-year seminars, §4.3, §4.4, §4.4.3, §4.5 and admission to candidacy) are counted from this term — your matriculation at the Graduate School, which a transfer from another Notre Dame program does not reset.${heldMscseReading ? '' : mscseClockSentence()}`
            : `The residency count and the ${timeLimitYearsWord(rules, 'mscse')}-year limit on completing the degree (§3.3) are counted from this term.`,
          inferred.alternative && !unfinishedOtherReading && !heldMscseReading ? ` Note: ${inferred.alternative.why}.` : '',
          // A non-degree semester read as the program's start (policy review
          // round 3, P3-dh-front-1-2-3, part (1)): said where the import picked
          // an earlier admission or the first graduate-level term. The import
          // keeps the earlier term as its default, and this sentence is how a
          // non-degree student corrects it (DGS 2026-10-07, option (a)).
          inferred.how !== 'assumed' && (inferred.alternative !== undefined || /first graduate-level term|earlier of the admit-term lines/.test(inferred.how))
            ? ` If you were a non-degree (unclassified or departmental non-degree) student at Notre Dame before your degree admission, set the entry term to that admission; up to ${NON_DEGREE_CREDITS_MAX} non-degree credits may count (Academic Code §2.3).`
            : '',
        )
      : null;
    // The prior-degree controls — "Prior graduate study", "I already hold the
    // MSCSE", the Integrated 4+1 question — left this card on 2026-09-22 (DGS):
    // the opening dialog's earlier-degrees questions settle all three
    // (applyBackground), and this line says what they settled, with the way
    // to change it. A record from before the questions shows the way to answer.
    // Unanswered, the questions are in the Transcripts card (DGS 2026-10-08,
    // Option 1), partly answered from the transcripts imported there.
    const changeKey = 'standing.background.change';
    const readNote = student.background && student.backgroundRead ? ' (partly read from your transcripts — check it)' : '';
    const earlierDegreesLine = el(
      'p',
      { class: 'hint background-line', 'data-key': 'standing.background' },
      el('strong', {}, 'Earlier degrees: '),
      ...(student.background
        ? [describeBackground(student.background) + readNote + ' — ', el('span', { class: 'keep-together' }, el('button', { class: 'btn tiny link', 'data-key': changeKey, onclick: () => openBackgroundDialog(student, update, changeKey) }, 'Change'), '.'), backgroundConsequence(student.background)]
        : ['not answered yet — ', el('a', { href: '#earlier-degrees', 'data-key': 'standing.background.goto' }, 'answer them in the Transcripts card'), '.']),
    );
    // Bachelor's degree awarded (DGS 2026-09-06): graduate-level courses dated
    // in or before this term earn no transfer credit — §5.2 needs graduate
    // student status (allocate.ts). Required since 2026-09-07 (DGS), though
    // the year is still the switch for the stored value (empty = unknown) and
    // the semester defaults to spring (May commencement). A
    // transcript import fills it in when it finds a dated bachelor's award;
    // the note says so until the student touches either control.
    const awarded = student.bachelorsAwarded;
    const bsSeason = el('select', { 'aria-label': 'Bachelor’s degree awarded — semester', 'data-key': 'standing.bachelors.season' });
    bsSeason.append(...seasonOptions(seasonShown('standing.bachelors.season', awarded?.season, 'spring')));
    const setBachelors = (year: number | undefined): void => {
      pendingSeasons.delete('standing.bachelors.season'); // the term is the record's now, or gone with its year
      update((s) => {
        s.bachelorsAwarded = year === undefined ? undefined : { season: (bsSeason as HTMLSelectElement).value as Season, year };
        s.bachelorsAwardedInferred = undefined; // the student decided
        reclassifyNotreDameCourses(s); // prior Notre Dame rows without a registered level follow the award term
        derivePriorMs(s); // a senior-year graduate course is not a prior master's (2026-09-09)
      });
    };
    // Empty still means "unknown" (2026-09-07); a year outside 1970–2040 no
    // longer quietly means the same thing, since the old guard (`>= 1970`,
    // no upper bound) accepted 9999 and dropped 1899 without a word (R1).
    const { input: bsYear, error: bsYearError } = rangedNumber({
      key: 'standing.bachelors.year',
      range: BACHELORS_YEAR_RANGE,
      value: awarded ? String(awarded.year) : '',
      allowEmpty: true,
      attrs: {
        'aria-label': 'Bachelor’s degree awarded — year',
        ...(awarded === undefined ? { required: 'required', 'aria-required': 'true' } : {}),
      },
      commit: setBachelors,
    }, refusedValues, toast);
    bsSeason.addEventListener('change', () => {
      const text = (bsYear as HTMLInputElement).value;
      const year = Number(text);
      if (text !== '' && inRange(year, BACHELORS_YEAR_RANGE)) {
        setBachelors(year);
        return;
      }
      // Not recorded without a year the app keeps, but kept on the select
      // for the year to come (RT-146).
      pendingSeasons.set('standing.bachelors.season', (bsSeason as HTMLSelectElement).value as Season);
      if (text === '') return; // no year yet: the award term stays unknown, as it always has
      // The semester cannot be recorded without a year the app will keep, and
      // a silent no-op would leave the select showing a term the record does
      // not hold (R1, 2026-09-18): say which box is in the way.
      const refused = refusedValues.get('standing.bachelors.year');
      toast(refused ? refused.message : inputRefusal(text, BACHELORS_YEAR_RANGE));
    });
    const hasGraduateTransfers = student.courses.some((c) => c.origin === 'transfer' && c.degreeLevel !== 'bachelors');
    // A combined program that gave both degrees together (DGS 2026-12-27): all
    // its graduate courses are dated by then, and the DGS decides them (W-CL1201).
    const togetherException = student.background !== undefined && isFourPlusOne(student.background) ? TOGETHER_EXCEPTION : '';
    const degreesTogether = student.courses.some((c) => c.origin === 'transfer' && c.degreeLevel !== 'bachelors' && combinedDegreesTogether(student, c.institution));
    const awardRule = degreesTogether
      ? 'Every graduate course of your combined program was taken by then, so the DGS decides which of them you took as a graduate student (§5.2).'
      : 'Courses taken in or before this term, even graduate-level ones, are not counted as transfer credit (§5.2: graduate student status).';
    const bsInferred = student.bachelorsAwardedInferred;
    // A standalone master's transcript (DGS 2026-09-20): the award is only
    // known to be BEFORE the master's first semester, and that is what the
    // field says — no season, no year, nothing required — until the student
    // chooses to set the exact term.
    const bsBefore = bsInferred?.before;
    const bsBeforeLine = bsBefore
      ? el(
          'div',
          { class: 'pair bachelors-before' },
          el('span', { class: 'bachelors-before-text', 'data-key': 'standing.bachelors.before' }, `Before ${termLabel(bsBefore)}`),
          el(
            'button',
            {
              class: 'btn tiny',
              'data-key': 'standing.bachelors.exact',
              onclick: () => {
                // The button goes with the reading: focus moves to the semester
                // it reveals, not to the page (red-team RT-149, 2026-12-10).
                setFocusAfterRender('standing.bachelors.season');
                update((s) => {
                  // Keep the value; drop the "before" reading so the season and year show, pre-filled.
                  if (s.bachelorsAwardedInferred) s.bachelorsAwardedInferred = { how: s.bachelorsAwardedInferred.how };
                });
              },
            },
            'Set the exact semester',
          ),
        )
      : undefined;
    const bsNote = el(
      'p',
      // Required since 2026-09-07 (DGS): every student has a bachelor's
      // degree, and §5.2 counts a course as transfer credit only if it was
      // taken after that degree — so the term is needed whether or not the
      // student also holds a graduate degree. An unset field always warns.
      { class: `hint${(bsInferred && !bsBefore) || awarded === undefined ? ' warn' : ''} field-hint bachelors-note` },
      awarded && bsBefore
        ? // The transcript that set it: a master's or, since 2026-10-08, a Ph.D. (RT-127).
          `Your ${/your Ph\.D\. transcript/.test(bsInferred?.how ?? '') ? 'Ph.D.' : 'master’s'} transcript starts in ${termLabel(bsBefore)}, so your bachelor’s degree counts as awarded before then — which is all §5.2 needs for the courses on it. Set the exact semester only if you also have coursework from before your ${/your Ph\.D\. transcript/.test(bsInferred?.how ?? '') ? 'Ph.D.' : 'master’s'}.`
        : awarded && bsInferred
        ? // The fact and "Looks right" on the first line, the rule on the
          // second (blue-team review 2026-10-17, U5) — the one approved
          // sentence split at "Check it".
          `${termLabel(awarded)} was read from your transcript (${bsInferred.how}). Check it. `
        : awarded
          ? awardRule
          : hasGraduateTransfers
            ? `Required, and you already have coursework from before Notre Dame: enter the semester your bachelor’s degree was awarded. Courses taken in or before it, even graduate-level ones, cannot transfer (§5.2)${togetherException === '' ? '; until' : `${togetherException}. Until`} it is set, every graduate-level course from before Notre Dame is taken as graduate coursework.`
            // The legend above already names the field (trim review 2026-09-18, P-23).
            : `§5.2 counts a course as transfer credit only if it was taken after the bachelor’s degree${togetherException}.`,
      // Confirming the reading as it is (UI review, 2026-10-08), as touching
      // the field does.
      ...(awarded && bsInferred && !bsBefore
        ? [
            el(
              'button',
              {
                class: 'btn tiny confirm-reading',
                'data-key': 'standing.bachelors.confirm',
                'aria-label': `Looks right — ${termLabel(awarded)}`, // the visible words first (RT-230)
                onclick: () => {
                  setFocusAfterRender(student.background ? 'standing.background.change' : 'standing.background.goto');
                  update((s) => void (s.bachelorsAwardedInferred = undefined));
                },
              },
              'Looks right',
            ),
            el('br'),
            awardRule,
          ]
        : []),
    );
    const card = el(
      'section',
      { class: 'card', id: 'standing' },
      el('h2', {}, el('span', { class: 'step-no' }, '2. '), 'Your standing ', el('span', { class: 'chip-note' }, currentSemesterChip())),
      // A fieldset with a legend (item 5): the two controls share one question.
      fieldset(enteredProgramLabel(), el('div', { class: 'pair' }, seasonSel, yearInput)),
      yearError,
      // What this field drives (item 11) — the longer note takes over while
      // the term is inferred or assumed.
      entryNote ??
        el(
          'p',
          { class: 'hint field-hint' },
          'Every deadline and the residency count are counted from this term.' +
            // Whose semester 1 (DGS 2026-09-26): the MSCSE start for a transfer
            // into the Ph.D., the Ph.D. start after a finished MSCSE.
            (student.program === 'phd'
              ? mscseClockSentence()
              : ''),
        ),
      bsBeforeLine ? fieldset('Bachelor’s degree awarded', bsBeforeLine) : fieldset('Bachelor’s degree awarded (required)', el('div', { class: 'pair' }, bsSeason, bsYear)),
      bsBeforeLine ? null : bsYearError,
      bsNote,
      earlierDegreesLine,
    );
    // The MSCSE project/thesis option moved to the top of the MSCSE part of
    // Milestones (UI review item 7; DGS 2026-10-09: option (b)): its effect —
    // which milestone fields show — is visible where the choice is made.

    const admission = phdAdmissionField(classified);
    if (admission) card.append(admission);
    const ftTerms = fullTimeTerms(classified);
    if (ftTerms) card.append(ftTerms);
    card.append(specialSituations());
    const nonDegree = nonDegreeQuestion(classified);
    if (nonDegree) card.append(nonDegree);
    return card;
  }

  /** The facts that move a clock, or send a record to the DGS (policy review
   * 2026-10-03): semesters on an approved leave of absence and childbirth/
   * adoption accommodations (each pushes the §4.3 limit and §4.5's eighth
   * semester out by a semester — Academic Code §6.2.6, §5.4; DGS Handbook §3.4,
   * §3.7.2), and a readmission after a withdrawal or a missed semester
   * (Academic Code §5.5; DGS Handbook §3.1, §3.3). */
  /** The semester of the Ph.D. admission letter (DGS 2026-10-30, question 5 of
   * the credit-transfer review): asked only of a Notre Dame MSCSE holder with a
   * course from another university taken after the MSCSE began and before the
   * Ph.D. began. It says whether the course was taken "after the student’s
   * admission" and so needed approval in advance (DGS Handbook §3.14). Open
   * while a course waits for it; once answered, closed with the answer in its
   * summary line (DGS 2026-10-04). */
  function phdAdmissionField(classified: readonly ClassifiedCourse[]): HTMLElement | null {
    // Only when it decides something: a course whose line asks for it, or an
    // answer on file (so it can be changed).
    const waiting = classified.some((c) => c.phdAdmissionUnknown === true && !c.superseded);
    const onFile = student.phdAdmittedTerm;
    if (student.program !== 'phd' || (!waiting && onFile === undefined)) return null;
    return rareFold(
      'phd-admission',
      onFile !== undefined ? `When were you admitted to the Ph.D.? — on file: ${termLabel(onFile)}` : 'When were you admitted to the Ph.D.?',
      waiting,
      termPicker('standing.phdAdmitted', 'Semester of your Ph.D. admission letter', onFile, ['spring', 'summer', 'fall'], (t) => update((s) => void (s.phdAdmittedTerm = t))),
      policyFold(
        'phd-admission',
        el(
          'p',
          { class: 'hint field-hint' },
          'A course you took at another university after your Ph.D. admission needed the department’s and the Graduate School’s approval before you took it, even before the Ph.D. began (DGS Handbook §3.14). One you took before the admission decision is an ordinary transfer (§5.2). The semester of your admission letter says which; a course from that same semester goes to the DGS.',
        ),
      ),
    );
  }

  /** The rare cases of Your standing under one selector (DGS 2026-11-05:
   * "Hide them under one 'Special situations?'"): a medical leave, an
   * accommodation or a readmission (`clockFields`), probation
   * (`probationField`) and a second degree program (`dualDegreeField`), each
   * still its own selector inside. Closed unless one of them needs attention —
   * the leave question while a transcript gap waits for an answer opens both —
   * and what is on file is said in its summary line (DGS 2026-10-04). */
  function specialSituations(): HTMLElement {
    const clocks = clockFields();
    const onFile = [
      ...clockOnFile(),
      ...(student.probationLetterDeadline !== undefined ? [`a probation-letter deadline, ${student.probationLetterDeadline}`] : []),
      ...(student.concurrentDegree === true ? ['a second Notre Dame degree program'] : []),
    ];
    const probation = probationField();
    const fold = rareFold('special', onFile.length > 0 ? `Special situations? — on file: ${onFile.join(', ')}` : 'Special situations?', (clocks as HTMLDetailsElement).open || (probation as HTMLDetailsElement).open, clocks, probation, dualDegreeField());
    fold.classList.add('special-situations');
    return fold;
  }

  /** What `clockFields` has on file, as its summary line and the Special
   * situations line say it. */
  function clockOnFile(): string[] {
    return [
      ...((student.leaveSemesters ?? 0) > 0 ? [`${student.leaveSemesters} medical leave ${student.leaveSemesters === 1 ? 'semester' : 'semesters'}`] : []),
      ...((student.otherLeaveSemesters ?? 0) > 0 ? [`${student.otherLeaveSemesters} ${student.otherLeaveSemesters === 1 ? 'semester' : 'semesters'} of other approved leave`] : []),
      ...((student.accommodationSemesters ?? 0) > 0 ? [`${student.accommodationSemesters} accommodation ${student.accommodationSemesters === 1 ? 'semester' : 'semesters'}`] : []),
      ...(student.readmittedTerm ? [`readmitted ${termLabel(student.readmittedTerm)}`] : []),
    ];
  }

  /** On probation, with a deadline in the letter (Academic Code §5.7.2) — a
   * rare case (DGS 2026-10-04, policy review P2-ac-5b-6.1-3), behind a
   * selector that is open once a date is on file. The report says at the top
   * that the letter's date governs; nothing is recomputed. */
  function probationField(): HTMLElement {
    const { input, error } = dateBox(
      { value: student.probationLetterDeadline ?? '', 'data-key': 'standing.probation', 'aria-label': 'Deadline in your probation letter' },
      (v) => (s) => void (s.probationLetterDeadline = /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : undefined),
    );
    return rareFold(
      'probation',
      // Closed by default (DGS 2026-10-04); a date on file is in the summary.
      student.probationLetterDeadline !== undefined ? `On probation, with a deadline in the letter? — on file: ${student.probationLetterDeadline}` : 'On probation, with a deadline in the letter?',
      // …open while its box holds a refused date (red-team RT-305): it needs attention.
      refusedValues.has('standing.probation'),
      el(
        'div',
        { class: 'field' },
        el('label', { class: 'label' }, 'Deadline in your probation letter (Academic Code §5.7.2)', input),
        error,
        policyFold(
          'probation',
          el(
          'p',
          { class: 'hint field-hint' },
          // An MSCSE deadline on the MSCSE tab, which has no candidacy exam (red-team RT-042, 2026-12-10);
          // its years are the sheet's, as every sentence's are (RT-141).
          `Only if you are on probation. The letter’s stipulations and its deadline govern — they can come before the deadlines on this page (${student.program === 'mscse' ? `the ${timeLimitYearsWord(rules, 'mscse')}-year limit, say` : 'the candidacy exam by the end of next semester, say'}), and missing them can lead to dismissal (Academic Code §5.8). Leave blank otherwise.`,
          ),
        ),
      ),
    );
  }

  /** Enrolled in a second Notre Dame degree program at the same time (Academic
   * Code §2.2; DGS Handbook §2.9 — policy review 2026-10-04, P2-ac-1-3-2): a
   * rare case, behind a selector open once answered. A yes offers each Notre
   * Dame course the "Also counts toward my other degree" tick. */
  function dualDegreeField(): HTMLElement {
    // Its own key, not an `attest.` one: a fact about the student, not an
    // approval (and the a11y driver's focus check takes the first `attest.`).
    const cb = el('input', {
      type: 'checkbox',
      'data-key': 'standing.concurrentDegree',
      onchange: (e) => update((s) => void (s.concurrentDegree = (e.target as HTMLInputElement).checked ? true : undefined)),
    }) as HTMLInputElement;
    cb.checked = student.concurrentDegree === true;
    return rareFold(
      'dual-degree',
      // Closed by default (DGS 2026-10-04); a yes on file is in the summary.
      student.concurrentDegree === true ? 'Enrolled in a second Notre Dame degree program at the same time? — on file: yes' : 'Enrolled in a second Notre Dame degree program at the same time?',
      false,
      el('label', { class: 'attest' }, cb, ' I am enrolled in a second Notre Dame degree program at the same time — a dual degree (Academic Code §2.2)'),
      policyFold(
        'dual-degree',
        el(
          'p',
          { class: 'hint field-hint' },
          'Then tick “Also counts toward my other degree” on each course in Your coursework that the other program counts too. At most nine credits of those courses count toward this degree (Academic Code §2.2), once the Graduate School has approved your dual-degree plan of study (DGS Handbook §2.9).',
        ),
      ),
    );
  }

  /** The empty falls and springs on the Notre Dame transcript (withdrawals.ts
   * transcriptGapSemesters; through the current semester since P3-dh-3.1-3.13-2). */
  function transcriptGaps(): Term[] | undefined {
    return transcriptGapSemesters(student, currentIso); // a question about the transcript: never the simulated date (D5)
  }

  function clockFields(): HTMLElement {
    const phd = student.program === 'phd';
    // The OCE's semester and admission's, for the leave sentences (red-team RT-141).
    const cs = candidacySemesters(rules);
    const count = (key: 'leaveSemesters' | 'otherLeaveSemesters' | 'accommodationSemesters', label: string, hint: string): HTMLElement => {
      // Each leave's semester, each accommodation's birth or adoption semester:
      // one slot per semester counted. (A leave for another reason moves no
      // clock, so its semesters are not asked.)
      const slotOf = key === 'leaveSemesters' ? 'leaveTerms' : key === 'accommodationSemesters' ? 'accommodationEventTerms' : undefined;
      // Refused like every number box (red-team RT-147, 2026-12-10): 1.5, -2
      // and 99 used to erase the count and the semesters entered for it, or
      // store 20. Only an accepted count cuts the slots; an emptied box clears
      // the count and its semesters.
      const { input, error } = rangedNumber({
        key: `standing.${key}`,
        range: SEMESTER_COUNT_RANGE,
        value: student[key] === undefined ? '' : String(student[key]),
        allowEmpty: true,
        attrs: { step: '1', 'aria-label': label },
        commit: (n) => {
          // A slot the new count removes takes its half-entered semester with
          // it, so a stale pick never lands on a slot asked again (RT-146).
          if (slotOf) {
            const prefix = `standing.${slotOf}.`;
            for (const k of [...pendingSeasons.keys()]) if (k.startsWith(prefix) && Number(k.slice(prefix.length).split('.')[0]) >= (n ?? 0)) pendingSeasons.delete(k);
          }
          update((s) => {
            s[key] = n;
            if (!slotOf) return;
            const kept = (s[slotOf] ?? []).slice(0, n ?? 0);
            s[slotOf] = kept.some((t) => t !== null) ? kept : undefined;
          });
        },
      }, refusedValues, toast);
      return el('div', { class: 'field' }, el('label', { class: 'label' }, label, input), error, policyFold(`clocks.${key}`, el('p', { class: 'hint field-hint' }, hint)));
    };
    // Ph.D.: which semester each leave was, and the semester of each birth or
    // adoption (policy review round 3, P3-ac-5a-1; DGS 2026-10-05: option (a),
    // and option 1 for an accommodation taken the semester after) — only those
    // before the end of the eighth semester move the candidacy deadline.
    const slotPickers = (slots: 'leaveTerms' | 'accommodationEventTerms', count: number, label: (i: number) => string, seasons: readonly Season[]): HTMLElement | null => {
      if (!phd || count === 0) return null;
      return el(
        'div',
        { class: 'clock-slots' },
        ...Array.from({ length: Math.min(count, 20) }, (_, i) =>
          termPicker(`standing.${slots}.${i}`, label(i), student[slots]?.[i] ?? undefined, seasons, (t) =>
            update((s) => {
              const arr = Array.from({ length: Math.min(count, 20) }, (_, j) => s[slots]?.[j] ?? null);
              arr[i] = t ?? null;
              s[slots] = arr.some((x) => x !== null) ? arr : undefined;
            }),
          ),
        ),
      );
    };
    const leaveCount = student.leaveSemesters ?? 0;
    const accommodationCount = student.accommodationSemesters ?? 0;
    // …or a leave semester the candidacy deadline cannot use — before the
    // entry term, or given for two leaves (red-team RT-014): the card names it.
    const leaveSlots = Array.from({ length: leaveCount }, (_, i) => student.leaveTerms?.[i] ?? null);
    const leaveSlotUnusable = leaveSlots.some((t, i) => t !== null && t.season !== 'summer' && (semesterNumber(student.entryTerm, t) < 1 || leaveSlots.slice(0, i).some((u) => u !== null && semesterNumber(student.entryTerm, u) === semesterNumber(student.entryTerm, t))));
    const unplacedSlots =
      phd &&
      ((leaveCount > 0 && (leaveSlots.some((t) => t === null) || leaveSlotUnusable)) ||
        (accommodationCount > 0 && Array.from({ length: accommodationCount }, (_, i) => student.accommodationEventTerms?.[i] ?? null).some((t) => t === null)));
    const readmitted = student.readmittedTerm;
    const reSeason = el('select', { 'aria-label': 'Readmitted — semester', 'data-key': 'standing.readmitted.season' });
    reSeason.append(...entrySeasonOptions(seasonShown('standing.readmitted.season', readmitted?.season, 'fall')));
    // A readmission is a return after matriculation (CSE §2.1.1: "Any
    // admitted student who fails to enroll for one semester or more must apply
    // for readmission upon return"). A semester before the entry term is
    // refused in its box, like every refused value (red-team RT-296,
    // 2026-12-10), unless the record holds an earlier Notre Dame graduate
    // program (the MSCSE, finished or through the 4+1) — a readmission into it
    // before this one. The entry semester itself is kept, with a question
    // under the box: an admitted student who did not enrol at once may record it.
    const readmissionBeforeEntryKept = student.background?.graduate === 'nd-mscse' || student.background?.graduate === 'nd-4plus1';
    const setReadmitted = (year: number | undefined): void => {
      const term = year === undefined ? undefined : { season: (reSeason as HTMLSelectElement).value as Season, year };
      if (term !== undefined && compareTerm(term, student.entryTerm) < 0 && !readmissionBeforeEntryKept) {
        const message = `A readmission is a return to this program after time away — ${termLabel(term)} is before ${termLabel(student.entryTerm)}, the semester you entered it, so it was not saved. If you left Notre Dame before this program, leave this blank.`;
        refusedValues.set('standing.readmitted.year', { text: String(year), message });
        pendingSeasons.set('standing.readmitted.season', term.season); // the select keeps the refused term's semester (RT-146)
        markInvalid(reYear, reYearError, message);
        toast(message);
        return; // NOT written to the record
      }
      refusedValues.delete('standing.readmitted.year'); // a season change can make a refused year good
      pendingSeasons.delete('standing.readmitted.season');
      update((s) => void (s.readmittedTerm = term));
    };
    const { input: reYear, error: reYearError } = rangedNumber({
      key: 'standing.readmitted.year',
      range: TERM_YEAR_RANGE,
      value: readmitted ? String(readmitted.year) : '',
      allowEmpty: true,
      attrs: { 'aria-label': 'Readmitted — year', placeholder: 'year' },
      commit: setReadmitted,
    }, refusedValues, toast);
    reSeason.addEventListener('change', () => {
      const text = (reYear as HTMLInputElement).value;
      if (text !== '' && inRange(Number(text), TERM_YEAR_RANGE)) setReadmitted(Number(text));
      else pendingSeasons.set('standing.readmitted.season', (reSeason as HTMLSelectElement).value as Season); // kept for the year (RT-146)
    });
    // Uncommon: behind a selector (DGS 2026-10-03), closed unless a transcript
    // gap needs an answer (DGS 2026-10-04, below).
    // Read from the Notre Dame transcript (DGS 2026-10-04: shown "only when
    // they are applicable according to the transcript"): a leave or a missed
    // semester leaves a fall or spring with no registration between the first
    // and the last semester on it. A withdrawal may not: after the
    // course-discontinuance date every course stays on the transcript as W,
    // and leaving without the Separation form leaves an F in every course —
    // so a fall or spring all W (or all F) with a later semester after it
    // asks too (policy review round 3, P3-dh-3.1-3.13-1; DGS 2026-10-06:
    // "Apply the suggested handling"; withdrawals.ts). An empty current
    // semester after the last registered one counts as a gap too, and with
    // none of these the medical leave and the accommodation are still asked —
    // a transcript shows neither a leave approved for a coming semester nor an
    // accommodation (P3-dh-3.1-3.13-2; DGS 2026-10-06: "Apply the handling
    // with option (b)"); only the readmission waits for a transcript sign.
    // Without a transcript, or with an answer on file, everything is asked.
    const gaps = transcriptGaps();
    const withdrawals = withdrawalSemesters(student) ?? [];
    const leaveAsked = gaps === undefined || gaps.length > 0 || withdrawals.length > 0 || (student.leaveSemesters ?? 0) > 0 || (student.otherLeaveSemesters ?? 0) > 0 || student.readmittedTerm !== undefined;
    const summary =
      gaps !== undefined && gaps.length > 0
        ? `Your transcript shows no registration in ${gaps.map(termLabel).join(', ')} — a leave of absence, a withdrawal or a missed semester?${withdrawals.length > 0 ? ` ${withdrawalQuestion(withdrawals, termLabel)}` : ''}`
        : withdrawals.length > 0
          ? withdrawalQuestion(withdrawals, termLabel)
          : leaveAsked
          ? 'A medical leave, a childbirth or adoption accommodation, or a readmission?'
          : // A medical leave approved for a coming semester shows on no
            // transcript (P3-dh-3.1-3.13-2; DGS 2026-10-06: "option (b)"), so
            // its count is always offered, as the accommodation's is.
            'A medical leave, or a childbirth or adoption accommodation?';
    // Closed by default; open only when a transcript gap is waiting for an
    // answer (DGS 2026-10-04: "Open one if an attention is needed there (e.g.,
    // found a gap semester)"). What is on file is said in the summary line.
    const onFile = clockOnFile();
    // An all-W or all-F semester is answered by a readmission only: a leave is
    // requested before the first class day (Academic Code §5.1), so it is not one.
    // …and while the answer does not cover the gaps (policy review round 3,
    // P3-ac-5a-5; DGS 2026-10-07: option (a), "open it while the mismatch
    // stands"): more unregistered semesters than the leave count, no
    // readmission term — the warning asks for the readmission semester, which
    // is entered here — or a run the readmission on file does not cover
    // (red-team RT-265: it answers only the run just before it).
    const gapUnanswered =
      (gaps !== undefined && gaps.length > 0 && (student.leaveSemesters ?? 0) + (student.otherLeaveSemesters ?? 0) === 0 && student.readmittedTerm === undefined) ||
      (withdrawals.length > 0 && student.readmittedTerm === undefined) ||
      uncoveredRegistrationGaps(student, todayIso()) !== undefined; // the SAME date the engine's warning reads (audit.ts) — in simulation mode the simulated one, so the fold the warning points at is open (review fix 2026-10-09; DECISIONS)
    return rareFold(
      'clocks',
      onFile.length > 0 ? `${summary} — on file: ${onFile.join(', ')}` : summary,
      gapUnanswered || unplacedSlots,
      el(
      'fieldset',
      { class: 'ft-terms clock-fields' },
      el('legend', { class: 'label' }, `${leaveAsked ? 'Medical leave, accommodations and readmission' : 'Medical leave and childbirth or adoption accommodation'} (${phd ? '§4.3, §4.5' : '§3.3'}; Graduate School)`),
      // Always offered (P3-dh-3.1-3.13-2, option (b)); the readmission below
      // still waits for a transcript sign or an answer on file.
      count(
        'leaveSemesters',
        // Medical leave only (policy review round 3, P3-cross-doc-1; DGS
        // 2026-10-06: "I choose option A and rename the input 'Semesters on
        // approved medical leave'"). Academic Code §6.2.6, which governs:
        // "within eight years from the time of matriculation, unless
        // interrupted by approved medical leave(s) and/or approved childbirth
        // accommodation(s)" — the DGS Handbook's "Only a leave of absence will
        // stop the clock" (§3.4) names any leave. A leave for another reason
        // is not entered, so it moves no clock.
        'Semesters on approved medical leave',
        phd
          ? `Fall or spring semesters the Graduate School approved as a medical leave of absence (at most two in a row, §5.7). An approved medical leave stops the clock (Academic Code §6.2.6: “unless interrupted by approved medical leave(s) and/or approved childbirth accommodation(s)”): each semester here moves the ${timeLimitYearsWord(rules, 'phd')}-year limit (§4.3) out by a semester, and ${candidacyShiftClause(rules, 'before the end of', 'moves', { oce: 'the Oral Candidacy Exam (OCE) (§4.5)', admission: 'admission to doctoral candidacy (DGS Handbook §3.22.3)' })} — a later one cannot change which semester was the ${cs.same ? cs.oceWord : `${cs.oceWord} or the ${cs.admissionWord}`} (DGS 2026-10-05). One inside the first year, the qualifier’s semesters or the research component’s months moves those deadlines too (§4.2, §4.4, §4.4.3; DGS 2026-12-11). A leave for another reason — study, athletic training, military, mission work or personal — goes in the next box: it does not stop the clock (DGS 2026-10-06). A six-week medical or crisis separation is not a leave and does not count (DGS Handbook §3.5, §3.6).`
          : `Fall or spring semesters the Graduate School approved as a medical leave of absence (at most two in a row, §5.7). Each moves the ${timeLimitYearsWord(rules, 'mscse')}-year limit (§3.3) out by a semester: the Graduate School stops the doctoral clock only for approved medical leave and childbirth accommodation (Academic Code §6.2.6), and the ${timeLimitYearsWord(rules, 'mscse')} years follow it (DGS 2026-10-03, 2026-10-06). A leave for another reason — study, athletic training, military, mission work or personal — goes in the next box: it does not stop the clock (DGS 2026-10-06). A six-week medical or crisis separation is not a leave and does not count (DGS Handbook §3.5, §3.6).`,
      ),
      slotPickers('leaveTerms', leaveCount, (i) => `Medical leave semester${leaveCount > 1 ? ` ${i + 1}` : ''} — which semester`, ['fall', 'spring']),
      // An approved leave that is not medical (policy review round 4, P4-ac-3;
      // DGS 2026-10-11: option (a)): it answers the transcript-gap question,
      // so no readmission is asked for it, and it moves no clock.
      count(
        'otherLeaveSemesters',
        'Semesters on an approved leave for another reason',
        `Fall or spring semesters the Graduate School approved as a leave of absence for study, athletic training, military, mission work or personal reasons (Academic Code §5.1; at most two in a row, §5.7). Such a leave explains a semester with no registration, so no readmission is asked for it, but it moves no deadline (${phd ? `the ${timeLimitYearsWord(rules, 'phd')}-year limit and ${cs.same ? `the ${cs.oceWord} semester` : `the ${cs.oceWord} and ${cs.admissionWord} semesters`} move` : `the ${timeLimitYearsWord(rules, 'mscse')}-year limit moves`} only for medical leave and accommodations, DGS 2026-10-06).`,
      ),
      count(
        'accommodationSemesters',
        'Childbirth or adoption accommodation semesters',
        phd
          ? `Semesters of the Graduate School’s childbirth and adoption accommodation (Academic Code §5.4): each extends the ${timeLimitYearsWord(rules, 'phd')}-year limit by a semester, and ${candidacyShiftClause(rules, 'for a birth or adoption in or before', 'extends', { oce: 'the OCE', admission: 'admission to candidacy' })} — even when you take it in the semester right after, as the policy lets you (DGS Handbook §3.7.2; DGS 2026-10-05).`
          : `Semesters of the Graduate School’s childbirth and adoption accommodation (Academic Code §5.4): each extends the ${timeLimitYearsWord(rules, 'mscse')}-year limit by a semester (DGS Handbook §3.7.2).`,
      ),
      slotPickers('accommodationEventTerms', accommodationCount, (i) => `Accommodation${accommodationCount > 1 ? ` ${i + 1}` : ''} — semester of the birth or adoption`, ['spring', 'summer', 'fall']),
      !leaveAsked ? null : el(
        'div',
        { class: 'field' },
        el('span', { class: 'label' }, 'Readmitted after a withdrawal or a missed semester — semester (leave blank if it does not apply)'),
        el('div', { class: 'pair' }, reSeason, reYear),
        reYearError,
        readmitted !== undefined && !refusedValues.has('standing.readmitted.year') && compareTerm(readmitted, student.entryTerm) === 0
          ? el('p', { class: 'hint warn', 'data-key': 'standing.readmitted.same' }, `${termLabel(readmitted)} is also the semester you entered the program. A readmission is a return after time away from it — if you first enrolled in ${termLabel(readmitted)}, leave this blank.`)
          : null,
        policyFold(
          'clocks.readmitted',
          el(
          'p',
          { class: 'hint field-hint' },
          // A missed fall or spring semester needs readmission too (policy
          // review 2026-10-04, P2-dh-3.1-3.13-3; DGS Handbook §3.1). An empty
          // semester is never read as one: research-only semesters are empty.
          `If you withdrew from the University, or missed a fall or spring semester (no Roll Call and registration) without an approved leave, you had to be readmitted (DGS Handbook §3.1, §3.3): enter the readmission semester. ${
            // The MSCSE's five years and its own sections (P3-dh-3.1-3.13-4).
            phd
              ? 'Every clock still counts from your original entry term, in calendar semesters with the time away included (Academic Code §6.2.6: “from the time of matriculation”; DGS 2026-10-06)'
              : `The ${timeLimitYearsWord(rules, 'mscse')}-year limit still counts from your original entry term, in calendar semesters with the time away included (§3.3; Academic Code §6.1.4; DGS 2026-10-06)`
          } — the Graduate School can approve an exception when the DGS requests one (Academic Code §1). Your courses from before it count if you were away less than five years (DGS Handbook §3.3; DGS 2026-11-03); after an interruption of five years or more they wait for the DGS, since the Code forfeits them (Academic Code §5.5).`,
          ),
        ),
      ),
      ),
    );
  }

  /** Academic Code §2.3's non-degree coursework: asked only when the record
   * holds Notre Dame graduate courses from before the entry term with no
   * earlier graduate program to explain them (DGS 2026-10-03: "Ask the
   * question only when such courses are detected based on the admission term"). */
  function nonDegreeQuestion(classified: readonly ClassifiedCourse[]): HTMLElement | null {
    const detected = classified.filter(
      (c) =>
        c.entry.origin === 'transfer' &&
        isNotreDameInstitution(c.entry.institution) &&
        c.entry.degreeLevel !== 'bachelors' &&
        termIndex(c.entry.term) < termIndex(student.entryTerm) &&
        student.priorMs === 'none' &&
        student.ndMasters === undefined &&
        student.background?.graduate !== 'nd-mscse-transfer' &&
        // Not a course taken as an undergraduate that counts as such (a 4+1's
        // senior-year course): the answer cannot change it (UI review,
        // 2026-10-08; refines 2026-10-03 item 13).
        !ndUndergraduateCounting(c.entry, resolveRuleRow(rules, c.entry.courseId, c.entry.term), student.bachelorsAwarded),
    );
    if (detected.length === 0 && student.ndNonDegree === undefined) return null;
    const radiosEl = radios(
      'standing.ndNonDegree',
      [
        ['', 'Not answered'],
        // Both kinds of non-degree status (Academic Code §2.3; policy review
        // round 3, P3-dh-front-1-2-4, finishing P2-dh-front-1-2-6).
        ['yes', 'Yes — I was a non-degree student then'],
        ['no', 'No'],
      ],
      student.ndNonDegree === undefined ? '' : student.ndNonDegree ? 'yes' : 'no',
      (value) => {
        // "Not answered" on an answer no course depends on takes the question
        // off the page (2026-10-03: asked only while such a course is on the
        // record): focus goes to the control before it, "Special
        // situations?", not to the page (red-team RT-299, 2026-12-10).
        if (value === '' && detected.length === 0) setFocusAfterRender('rare.special.summary');
        update((s) => void (s.ndNonDegree = value === '' ? undefined : value === 'yes'));
      },
    );
    return el(
      'fieldset',
      { class: 'ft-terms nondegree' },
      el('legend', { class: 'label' }, 'Notre Dame graduate courses before you were admitted (Academic Code §2.3)'),
      el(
        'p',
        { class: 'hint' },
        // Both kinds of status still named in the question (P3-dh-front-1-2-4).
        detected.length === 0
          ? 'No course on your record depends on this answer now; your earlier answer is kept (Academic Code §2.3).'
          : `${listIds(detected.map((c) => courseName(c.entry)))} ${detected.length === 1 ? 'is' : 'are'} dated before your entry term, with no earlier graduate program to explain ${detected.length === 1 ? 'it' : 'them'}. Were you a non-degree student at Notre Dame then (unclassified or departmental non-degree)? If so, up to 12 such credits may count toward the degree (Academic Code §2.3) — the DGS decides, and the review request asks.`,
      ),
      radiosEl,
    );
  }

  // The chip beside "2. Your standing" is the semester we are in TODAY, not
  // anything the student entered — it was a bare "Fall 2026" and read like the
  // entry term (DGS 2026-09-07), so it now says what it is.
  function currentSemesterChip(): string {
    // In simulation mode the chip says the semester is the pretended one (D5).
    return `${simulation ? 'simulated ' : ''}current semester: ${termLabel(termOfDate(todayIso()))}`;
  }

  /** The same, beside the page's title as on the course pages (DGS 2026-12-26). */
  function thisSemester(): HTMLElement {
    return semesterLine(simulation ? 'Simulated current semester' : 'Current semester', termOfDate(todayIso()));
  }

  /** The entry-term question names the actual program and where it is (DGS
   * 2026-09-07: "Entered the program" said neither). */
  function enteredProgramLabel(): string {
    return student.program === 'mscse'
      ? 'Entered the M.S. in CSE program at Notre Dame in'
      : 'Entered the Ph.D. program at Notre Dame CSE in';
  }

  /** The full-time-terms fieldset, or null while the record has no term to list. */
  function fullTimeTerms(classified: readonly ClassifiedCourse[]): HTMLElement | null {
    // The MSCSE's summer floor (DGS Handbook §10.3.2; DGS 2026-10-04), the same
    // one the residency row reads; undefined on the Ph.D. tab. Read here, not
    // once at start: the program can change under Reset.
    const summerFloor = summerFullTimeFloor(student.program, (k) => rules.parameters.number(k));
    // Residency (decision Q8): ≥9 entered credits marks a term full-time
    // automatically; these checkboxes cover research-heavy terms that aren't.
    // Only terms from the entry term on: residence is counted in THIS program
    // (2026-09-05 — the engine's residency.ts applies the same guard).
    // EVERY fall and spring from the entry term to the current semester is
    // listed (policy review 2026-10-03; DGS: "List every fall/spring … so a
    // research-only term can be ticked") — a semester with no course row was
    // never shown, so a research-only semester could not be ticked and the
    // Ph.D. run broke there. Summers appear on the MSCSE tab only (§3.3's "one
    // summer session"); on the Ph.D. tab a summer tick changes nothing (§4.3).
    const entry = normalizeEntryTerm(student.entryTerm).term;
    const now = termOfDate(todayIso()); // through the simulated semester in simulation mode, so a planned research-only term can be ticked
    const terms = new Map<number, Term>();
    for (const t of fallSpringSemesters(entry, now)) terms.set(termIndex(t), t); // at most a century back (RT-168)
    const withSummers = student.program === 'mscse';
    for (const c of student.courses) if (c.origin === 'nd' && termIndex(c.term) >= termIndex(entry) && (withSummers || c.term.season !== 'summer')) terms.set(termIndex(c.term), c.term);
    for (const t of student.fullTimeTermOverrides ?? []) if (termIndex(t) >= termIndex(entry) && (withSummers || t.season !== 'summer')) terms.set(termIndex(t), t);
    if (withSummers) {
      for (const t of [...terms.values()]) if (t.season === 'spring' && termIndex({ season: 'summer', year: t.year }) <= termIndex(now)) terms.set(termIndex({ season: 'summer', year: t.year }), { season: 'summer', year: t.year });
    }
    if (terms.size === 0) return null;
    // A fieldset whose legend is the question (item 5); a term counted
    // automatically is stated as text, not as a disabled ticked box (item 11).
    const box = el(
      'fieldset',
      { class: 'ft-terms' },
      el('legend', { class: 'label' }, `Full-time terms (for residency, ${student.program === 'mscse' ? '§3.3' : '§4.3'})`),
      // What a tick means stays in view (blue-team review 2026-10-17, U6): the
      // fold opens itself with ⚠ boxes for a part-time semester, and the one
      // sentence that says what the box does was the last line inside the
      // closed policy fold. The control's own instruction is not a policy
      // detail (DGS 2026-10-05: "The questions, the inputs and the semester
      // list stay in view"); the rule itself stays behind the selector.
      el(
        'p',
        { class: 'hint ft-instruction' },
        fullTimeFloor === undefined ? 'Tick each semester you were registered full-time.' : 'Tick a semester you were registered full-time on research or in courses not entered here.',
      ),
      // The rule behind a selector (DGS 2026-10-04); the semesters stay in view.
      policyFold(
        'fulltime',
        el(
        'p',
        { class: 'hint' },
        fullTimeFloor === undefined
          ? 'The course rules do not give the full-time credit floor (fulltime_credits_min), so no semester is counted from your courses until the DGS adds it.'
          : `A semester counts automatically once the courses entered for it add up to ${fullTimeFloor} registered credits (§2.1.2; withdrawn and incomplete courses are registrations too)${summerFloor !== undefined ? `; a summer session at ${summerFloor} (DGS Handbook §10.3.2)` : ''}.`,
        ),
      ),
    );
    // What the ENGINE counts, so the card and the report agree (2026-10-03):
    // superseded same-term duplicates and unrecognised grades are out, a W
    // or an I is in; on the Ph.D. tab a semester not begun yet counts once it
    // begins (red-team RT-002) — by the simulated date in simulation mode.
    const records = new Map(fullTimeRecordsFrom(classified, student, fullTimeFloor, summerFloor, residencyToday(student.program, todayIso())).map((r) => [termIndex(r.term), r] as const));
    let autoCount = 0;
    let tickedCount = 0;
    // Semesters with courses that did not reach full-time (DGS 2026-10-04:
    // "do not hide them. Show those semesters with warning highlights") —
    // they break a residency run, so they are shown, highlighted, and open the
    // selector by themselves.
    let partTimeCount = 0;
    // With a Notre Dame transcript imported (DGS 2026-10-04: "If any of these
    // can be inferred from the transcripts, can they be shown only when they
    // are applicable according to the transcript?"), a semester the record has
    // no Notre Dame course for was not registered — research shows on the
    // transcript as a course — so it is not offered for a full-time tick; the
    // leave and readmission question names it instead (clockFields).
    const ndImported = student.courses.some((c) => c.fromNdTranscript);
    let listed = 0;
    let emptyUnticked = 0;
    for (const [key, t] of [...terms.entries()].sort((a, b) => a[0] - b[0])) {
      const rec = records.get(key);
      const overridden = (student.fullTimeTermOverrides ?? []).some((o) => termIndex(o) === key);
      if (ndImported && rec === undefined && !overridden) continue;
      listed += 1;
      if (rec === undefined && !overridden) emptyUnticked += 1;
      const auto = rec !== undefined && rec.fullTime && !overridden;
      if (overridden) tickedCount += 1;
      if (auto) {
        autoCount += 1;
        // Why it counted, in the engine's order (residency.ts): the semester
        // floor, a summer's own floor (DGS Handbook §10.3.2, MSCSE), or a
        // summer beside a full-time spring or fall (Academic Code §3.6).
        const why =
          rec.term.season !== 'summer' || (fullTimeFloor !== undefined && rec.credits >= fullTimeFloor)
            ? `${fullTimeFloor}+ registered credits entered`
            : summerFloor !== undefined && rec.credits >= summerFloor
              ? `${summerFloor}+ registered credits in a summer session, DGS Handbook §10.3.2`
              : 'a summer session beside a full-time semester, Academic Code §3.6';
        box.append(el('span', { class: 'ft-term ft-auto' }, el('span', { class: 'ft-check', 'aria-hidden': 'true' }, '✓'), ` ${termLabel(t)} — counted automatically (${why})`));
        continue;
      }
      const cb = el('input', {
        type: 'checkbox',
        'data-key': `standing.fullTime.${key}`,
        onchange: (e) => {
          const on = (e.target as HTMLInputElement).checked;
          update((s) => {
            const list = (s.fullTimeTermOverrides ?? []).filter((o) => termIndex(o) !== key);
            if (on) list.push(t);
            s.fullTimeTermOverrides = list;
          });
        },
      });
      cb.checked = overridden;
      // A semester not begun yet (RT-002) is registration, not a part-time
      // semester: named, never warned about (red-team Q26, default (a)).
      const ahead = rec?.notBegun === true;
      const partTime = !overridden && !ahead && fullTimeFloor !== undefined && rec !== undefined && rec.credits > 0;
      if (partTime) partTimeCount += 1;
      const partTimeText = !partTime
        ? ''
        : rec!.withdrawnOnly
          ? ' — every course withdrawn; tick only if you were registered full-time at census — a withdrawal from the University goes under readmission, below'
          : t.season === 'summer'
            ? ` — not full-time: ${summerFloor !== undefined ? `${rec!.credits} of ${summerFloor}` : rec!.credits} registered credits entered, and neither that spring nor that fall was full-time`
            : ` — not full-time: ${rec!.credits} of ${fullTimeFloor} registered credits entered`;
      box.append(
        el(
          'label',
          { class: partTime ? 'ft-term ft-warn' : 'ft-term' },
          cb,
          partTime
            ? ` ⚠ ${termLabel(t)}${partTimeText}`
            : ahead
              ? ` ${termLabel(t)} — not begun yet${rec.credits + (rec.registeredAhead ?? 0) > 0 ? ` (${rec.credits + (rec.registeredAhead ?? 0)} registered credits entered)` : ''}`
              : ` ${termLabel(t)}${rec?.withdrawnOnly ? ' — every course withdrawn; tick only if you were registered full-time at census — a withdrawal from the University goes under readmission, below' : rec !== undefined && rec.credits > 0 && !overridden ? ` (${rec.credits} registered credits entered)` : ''}`,
        ),
      );
    }
    // The common case is every semester counted from the courses entered; the
    // list, and its ticks for a research-only semester, sit behind a selector
    // that says how many counted (DGS 2026-10-03). Open once a tick is on file.
    // Shown only when there is something to act on (DGS 2026-10-04): a
    // semester not full-time, a tick on file, or an empty semester that may
    // have been research only. Every semester counted from the courses needs
    // nothing here — the residency row says so.
    if (listed === 0 || (partTimeCount === 0 && tickedCount === 0 && emptyUnticked === 0)) return null;
    return rareFold(
      'fulltime',
      `Full-time semesters for residency: ${autoCount} of ${listed} counted from your courses${tickedCount > 0 ? `, ${tickedCount} ticked by you` : ''}${partTimeCount > 0 ? `, ${partTimeCount} not full-time` : ''}`,
      // Closed by default; open only while a semester shows a warning (DGS
      // 2026-10-04: "Keep … hidden by default … Open it if a warning is shown
      // there"). A tick on file is in the summary line.
      partTimeCount > 0,
      box,
    );
  }

  // ---------- coursework ----------

  function fourkCreditsWord(): string {
    const v = rules.parameters.number(student.program === 'mscse' ? 'ms_4xxxx_credits_max' : 'phd_4xxxx_cse_credits_max');
    return v === undefined ? 'a limited number of' : String(v);
  }
  // Academic Code §4.6's six, in code since 2026-10-07 (P3-sheet-5 (a)).
  function sharedCreditsWord(): string {
    return String(BS_SHARED_CREDITS_MAX);
  }
  // transferLimitStated / transferCapLimit / the §5.2 paragraph: src/ui/coursework-text.ts
  // (round 5, item 36 — DOM-free, so tests read them).

  function coursesCard(courseLines: CourseLine[]): HTMLElement {
    // The GPA lives here, next to the transcript import that prefills it
    // (moved from the standing card — DGS request, 2026-09-03).
    const { input: gpaInput, error: gpaError } = rangedNumber({
      key: 'courses.gpa',
      range: GPA_RANGE,
      value: student.gpa === undefined ? '' : String(student.gpa),
      allowEmpty: true, // the GPA is optional until it is entered; §2.2 then says so
      attrs: { step: '0.01' },
      commit: (value) =>
        update((s) => {
          s.gpa = value;
          s.gpaSource = undefined; // typed by hand — no longer the transcript's figure
        }),
    }, refusedValues, toast);
    // Which figure the GPA is (combined-transcript bug report 2026-09-05): a
    // Notre Dame transcript carries one cumulative GPA per level, and the
    // graduate one can include an earlier graduate program at Notre Dame.
    const gs = student.gpaSource;
    const gpaNote =
      gs === undefined || student.gpa === undefined
        ? null
        : el(
            'p',
            { class: 'hint gpa-note' },
            // §2.2 reads the registrar's cumulative GPA (Academic Code §4.5);
            // this program's own average is information, and the §2.2 row
            // asks the DGS when the two straddle the minimum (policy review 2026-10-03).
            gs.basis === 'transcript-graduate'
              ? `From your transcript's graduate-level cumulative GPA — the registrar's figure, which §2.2 reads (Academic Code §4.5)${gs.programGpa !== undefined ? `; for information, this program's courses alone average ${gs.programGpa.toFixed(2)}` : ''}${gs.undergraduateGpa !== undefined ? `; the undergraduate GPA (${gs.undergraduateGpa.toFixed(2)}) is not used` : ''}.`
              : `Computed from this program's graded courses only — a figure from an older import${gs.transcriptGpa !== undefined ? `; §2.2 reads the registrar's cumulative GPA, ${gs.transcriptGpa.toFixed(2)} on your transcript (Academic Code §4.5), so re-import the transcript or type that figure` : ''}.`,
          );
    // No earlier Notre Dame program on the record (its earlier one was at
    // another university, P3-dh-3.14-3.20-3): "graduate", never "master's".
    // A transfer from the MSCSE beside a degree elsewhere too (P3-prior-programs-2).
    const bg = student.background;
    const noEarlierNdProgram = student.ndMasters === undefined && (bg?.graduate === 'elsewhere' || (bg?.graduate === 'nd-mscse-transfer' && bg.alsoElsewhere === true));
    // An MSCSE student's Notre Dame course taken in or before the bachelor's
    // term is undergraduate coursework whatever its registered level (the
    // engine's own test, allocate.ts): it is listed with the §3.5 intro, not
    // §5.2's transfer paragraph (UI review, 2026-10-08). Ph.D. records are
    // unchanged (P3-cse-5-6-3).
    const takenAsUndergraduate = (c: CourseEntry): boolean =>
      c.degreeLevel === 'bachelors' ||
      (student.program === 'mscse' && isNotreDameInstitution(c.institution) && student.bachelorsAwarded !== undefined && termIndex(c.term) <= termIndex(student.bachelorsAwarded));
    const priorNdCourseworkWord = (c: CourseEntry): string =>
      takenAsUndergraduate(c)
        ? 'undergraduate'
        : noEarlierNdProgram
          ? 'graduate'
          : c.degreeLevel === 'phd'
            ? 'Ph.D.'
            : student.ndMasters !== undefined
              ? 'MSCSE'
              : c.degreeLevel === 'masters'
                ? 'master’s'
                : 'graduate';
    // Group the list by university + degree (2026-09-03): Notre Dame first,
    // then one section per (university, transcript) in first-seen order.
    const all = student.courses.map((c, index) => ({ c, index }));
    const nd = all.filter(({ c }) => c.origin === 'nd');
    const groups: { heading: string; bachelors: boolean; nd: boolean; entries: { c: CourseEntry; index: number }[]; hidden: number }[] = [];
    for (const e of all.filter(({ c }) => c.origin === 'transfer')) {
      const slot = e.c.degreeLevel
        ? (DEGREE_SLOTS.find((sl) => sl.level === e.c.degreeLevel)?.label ?? e.c.degreeLevel)
        : 'graduate coursework (§5.2)';
      // Prior Notre Dame coursework (2026-09-05): an earlier Notre Dame degree
      // read from the same transcript — named for what it is.
      const priorNd = isNotreDameInstitution(e.c.institution);
      // Which earlier Notre Dame degree (DGS 2026-09-22: "clarify whether that
      // is MS or PhD"): the MSCSE when the student holds one, else the row's
      // own level; "graduate" only when neither says.
      const heading = priorNd
        ? `ND, before entering the program — ${priorNdCourseworkWord(e.c)} coursework`
        : `${e.c.institution ?? 'University not set'} — ${slot}`;
      let g = groups.find((x) => x.heading === heading);
      if (!g) {
        g = { heading, bachelors: priorNd ? takenAsUndergraduate(e.c) : e.c.degreeLevel === 'bachelors', nd: priorNd, entries: [], hidden: 0 };
        groups.push(g);
      }
      // Undergraduate courses (DGS request 2026-09-04): only the ones that can
      // matter are listed — a title suggesting a §4.4.1 core area, a course
      // the DGS has already ruled on, or (Notre Dame) a course the rules sheet
      // tags with a core area. The rest stay in the saved data but out of the
      // way (undergraduate credits never transfer, §5.2).
      //
      // Notre Dame's own undergraduate coursework can do more than demonstrate
      // a core area (2026-09-11): 60000-level courses count in full and CSE
      // courses below that may count inside the degree's allowance, so those
      // rows are listed too — hiding one hid a course the report was counting.
      // §4.4.1 is the Ph.D. qualifier's; an MSCSE student has no core-knowledge
      // requirement, so a core-sounding title is not a reason to list an
      // undergraduate course for them (DGS 2026-09-11).
      const qualifierApplies = student.program === 'phd';
      const rule = resolveRuleRow(rules, e.c.courseId, e.c.term);
      if (
        g.bachelors &&
        !(qualifierApplies && CORE_TITLE_RE.test(e.c.title ?? '')) &&
        !(qualifierApplies && findExternalRule(rules.external, e.c.institution ?? '', e.c.courseId, e.c.title)) &&
        !(qualifierApplies && priorNd && rule?.coreArea) &&
        !(priorNd && priorNdUndergraduateCanCount(e.c, rule, student.program))
      ) {
        g.hidden += 1;
        continue;
      }
      g.entries.push(e);
    }
    const transferRule = (fromNotreDame: boolean): string => transferRuleText(student, rules, todayIso(), fromNotreDame);
    const card = el(
      'section',
      { class: 'card', id: 'coursework' },
      // The section chip shows the handbook's text on hover (DGS 2026-10-05).
      el('h2', {}, el('span', { class: 'step-no' }, '3. '), 'Coursework ', sectionRef(student.program === 'mscse' ? '§3.2' : '§4.2', { className: 'chip-note', dataKey: 'secref.coursework' })),
      // "Graduate-level" (P1-gpa-c4, DGS 2026-10-03): a 4+1 or combined-transcript student
      // typing by hand must not enter the undergraduate or all-levels figure.
      field('Graduate-level cumulative GPA (from your transcript, §2.2)', gpaInput),
      gpaError,
      gpaNote,
      // In the mode (D10): a planned course needs the grade the student
      // expects — the form's default, In progress, never counts as complete.
      simulation ? el('p', { class: 'hint simulation-hint' }, 'In this simulation, give each course you plan to take the grade you expect — a course left “In progress” never counts as complete.') : null,
      courseForm(),
      el('h3', { class: 'subhead', id: 'nd-courses' }, 'ND'),
      // The marks defined once, above the first table, and the one handbook
      // term that decides most of the credits (clarity review 2026-09-26).
      // One toggle for the "Counts toward" link rows (DGS 2026-09-27, "3 is
      // fine"): a plain ✓ course hides its list until asked — 35 links stood
      // on the first screen — while a conditional line ("May count toward")
      // always shows its own. Session-only, never saved; print shows them all.
      el(
        'label',
        { class: 'check feeds-toggle' },
        (() => {
          const cb = el('input', { type: 'checkbox', 'data-key': 'courses.feeds', onchange: (e) => { showFeeds = (e.target as HTMLInputElement).checked; update(() => {}); } }) as HTMLInputElement;
          cb.checked = showFeeds;
          return cb;
        })(),
        ' Show which requirements each course feeds',
      ),
      el(
        'p',
        { class: 'hint course-key' },
        // Each mark in its own colour, as the table draws it (design review 2026-12-22).
        'Key: ',
        el('span', { class: 'mark-counts' }, '✓'),
        ' counts · ',
        el('span', { class: 'mark-in_progress' }, '◐'),
        ' counts once passed · ', // …being taken, or registered for later: the line says which (DGS 2026-12-24)
        el('span', { class: 'mark-pending' }, '●'),
        ' pending approval · ',
        el('span', { class: 'x-glyph mark-excluded' }, '✕'), // the table's own ✕ (style-app.css)
        // "toward the total only" was untrue of the project credits and the
        // first-year seminars, each required in its own right (policy review
        // round 4, P4-text-5; DGS 2026-10-12) — the 2026-09-18 wording again.
        ` does not count. Regular courses are the lecture courses the course rules list as regular; seminar, research and project credits count toward the ${totalCreditsWord(student, rules)} total but not toward the regular-course credits (${student.program === 'mscse' ? '§3.2' : '§4.2'}).`,
      ),
      nd.length > 0
        ? courseTable(courseLines, nd)
        : el('p', { class: 'empty' }, 'No ND courses yet. Import your transcript above, or add one here.'),
      ...groups.flatMap((g) => [
        el('h3', { class: 'subhead' }, g.heading),
        g.bachelors
          ? el(
              'p',
              { class: 'hint' },
              (g.nd
                ? student.program === 'phd'
                  ? `Notre Dame courses you took as an undergraduate appear here when they can do something for the Ph.D.: earn credit (60000-level courses in full; up to ${fourkCreditsWord()} credits of CSE courses below that, §4.2), or show you already know a core area — Algorithms, Operating Systems, Computer Architecture (§4.4.1). Where a course could earn credit, say next to it whether your bachelor’s degree already used it — no course may count toward three degrees.`
                  : // The 60000-level clause follows the 4+1 answer (policy review
                    // round 3, P3-fourplusone-6 / P3-text-ui-1): only an Integrated
                    // B.S. + M.S. student counts them — those the bachelor's did
                    // not use, from any undergraduate term (DGS 2026-10-07).
                    `Notre Dame courses you took as an undergraduate appear here when they can count toward the MSCSE: ${
                      // By the 4+1 answer and admission term (coursework-text.ts; P4-transfer-7).
                      ndUndergraduateClause(student)
                    }. Up to ${sharedCreditsWord()} credits may apply to both your bachelor’s degree and your MSCSE (§3.5). This page chose them for you — your 40000-level CSE courses first, best grade first, then your 60000-level CSE courses from the second semester of your junior year on, those not moved to graduate (GR) registration first, earliest first — and each course’s line says whether it will apply to both degrees, to your MSCSE only, or why it does not count.`
                : student.program === 'phd'
                  ? `Courses taken as an undergraduate student do not transfer, whether or not the course itself is a graduate course (§5.2). Only courses relevant to the Algorithms, Operating Systems, and Computer Architecture core-knowledge areas (§4.4.1) are listed here`
                  : `Courses taken as an undergraduate student do not transfer, whether or not the course itself is a graduate course (§5.2), and they satisfy nothing else in the MSCSE — so none of them is listed here`) +
              `${g.hidden > 0 ? ` ${plural(g.hidden, 'other course')} from this transcript ${g.hidden === 1 ? 'is' : 'are'} not shown.` : ''}`,
            )
          : // A group that is all accepted credit on the Notre Dame record
            // (P3-import-1, Option 1; DGS 2026-10-05): the candidate rule
            // does not apply to it.
            g.entries.length > 0 && g.entries.every(({ c }) => ndPostingOf(c) !== undefined)
            ? el('p', { class: 'hint' }, `Accepted transfer credit on your Notre Dame transcript: the Graduate School approved these courses and recorded them (Academic Code §4.6), so they count at the hours your record shows, with no review or credit transfer request. Credit posted before you entered this program, or whose level the transcript does not show, waits for the DGS to confirm it counts toward this degree.`)
            : // The student's own MSCSE is not transfer credit (P3-cse-5-6-3):
              // the standing card's sentence, not §5.2's paragraph.
              g.nd && holdsOwnMscse()
              ? el('p', { class: 'hint' }, ownMscseSentence())
              : // Notre Dame courses from before admission, the earlier program
                // being at another university (P3-dh-3.14-3.20-3, option (c)).
                g.nd && noEarlierNdProgram
                ? el('p', { class: 'hint' }, `Notre Dame graduate courses from before you were admitted, while your earlier graduate program was at another university: they are not credit from an earlier Notre Dame program, so §5.2’s transfer allowance does not apply to them. If you took them as a non-degree student, at most ${NON_DEGREE_CREDITS_MAX} such credits may count (Academic Code §2.3); the DGS decides each course, with the Graduate School — send the review request.`)
                : // Earlier Notre Dame graduate coursework while the earlier
                  // degrees are unanswered (UI review, 2026-10-08): the answer
                  // decides how it counts, so the pointer comes before §5.2.
                  g.nd && student.background === undefined
                  ? el('p', { class: 'hint' }, 'How these courses count depends on your earlier degrees — answer the ', el('a', { href: '#earlier-degrees' }, 'questions in the Transcripts card'), ' first.')
                  : el('p', { class: 'hint' }, transferRule(g.nd)),
        g.entries.length > 0
          ? courseTable(courseLines, g.entries)
          : el('p', { class: 'empty' }, student.program === 'phd' ? 'No core-area-relevant courses on this transcript.' : 'No courses from this transcript can count toward the MSCSE.'),
      ]),
    );
    // The way into simulation mode, where a student planning courses is
    // looking (D8; DGS 2026-10-09: "make something to let students see and
    // know they can enter the simulation mode") — outside the mode only.
    if (!simulation) {
      card.append(
        el(
          'div',
          { class: 'simulate-foot' },
          el('p', { class: 'hint' }, 'Planning ahead? Simulate a future semester: pick the semester, add the courses and milestones you expect, and see how the report would read then — your record stays as it is.'),
          el('div', { class: 'save-buttons' }, simulateButton('coursework.simulate')),
        ),
      );
    }
    return card;
  }

  // ---------- transcripts (one upload home, 2026-09-03) ----------

  // All four transcript imports in one card, FIRST on the page (2026-09-03):
  // the Notre Dame unofficial transcript (fills the coursework table and GPA
  // below) and the three prior-university slots from external-rows.ts. While
  // a preview is open, every import button is blocked until the student
  // confirms (or cancels) it — one transcript at a time.
  function transcriptsCard(): HTMLElement {
    const busy = ndPreviewOpen() || importsBusy();
    // In simulation mode every import is inactive with its reason (D6): a
    // transcript is real data; the mode holds a plan.
    const inSimulation = simulation !== undefined;
    // The live answer, for a file delivered after this render (red-team RT-129).
    const busyNow = (): boolean => ndPreviewOpen() || importsBusy();
    const ndArgs: NdUploadArgs = { student, rules, update, toast, dismissToast, toastWithAction, render, blocked: busy, busyNow, simulation: inSimulation, setFocusAfterRender, refusedValues, todayIso: realTodayIso, checkedWith: checkedWithLine(stamp) };
    // "Start here" made prominent (DGS 2026-09-15): a filled badge in the
    // heading and a bold callout line above the hint — until a transcript is
    // on the record (UI review item 4; DGS 2026-10-08: option (b)): a prompt
    // to start above "18 courses from your transcript" read oddly. A row from
    // an uploaded transcript is flagged (Notre Dame) or carries its slot's
    // degree level (another university; hand-typed rows have none).
    const fresh = !student.courses.some((c) => c.fromNdTranscript === true || (c.origin === 'transfer' && c.degreeLevel !== undefined));
    return el(
      'div',
      // The id is the "grades.update" step's link (blue-team review
      // 2026-10-17, U21): the card next-step.ts rings when "Import again"
      // itself cannot be.
      { class: 'card external-card', id: 'transcripts' },
      el('h2', {}, el('span', { class: 'step-no' }, '1. '), 'Transcripts ', ...(fresh ? [el('span', { class: 'chip-start' }, 'Start here')] : [])),
      ...(fresh ? [el('p', { class: 'start-callout' }, 'Import all your transcripts here. Most of the page below then fills itself in.')] : []), // the badge beside the title already says START HERE (DGS 2026-09-19, P-52)
      // Shorter sentences (usability review 2026-09-05, item 10): the same
      // facts, none over 25 words. "Nothing is uploaded" is the strip line
      // above, the toast during the read and the OCR opt-in; the card keeps
      // what is specific to it (trim review 2026-09-18, P-20).
      el(
        'p',
        { class: 'hint' },
        // Shortened 2026-10-07 (DGS: "see any texts can be shortened without
        // losing its meaning").
        el('strong', {}, 'System-generated PDFs are read exactly;'),
        ' scans and photos are read by text recognition (OCR, English only) if you agree. You check every row before it is added.',
      ),
      // Unofficial transcripts read best (DGS observation 2026-09-05): the web /
      // self-service PDF is single-column and carries no watermark; official
      // ones (two columns, security bands) are read too, less reliably.
      busy
        ? el(
            'p',
            { class: 'hint warn' },
            // While a PDF is still being read there is no preview yet to confirm (red-team RT-129; W-CL890).
            readingTranscript()
              ? 'One transcript at a time: wait for the transcript being read, then confirm its preview (“Add …”) or cancel it before importing another PDF.'
              : 'One transcript at a time: confirm the open preview below (“Add …”) or cancel it before importing another PDF.',
          )
        : null,
      // Said once above the four inactive buttons, so the card does not read
      // as broken; each button repeats the reason on hover and click.
      inSimulation ? el('p', { class: 'hint simulation-hint' }, 'In simulation mode the imports are off — a transcript is real data; exit the simulation to import it into your record.') : null,
      ndTranscriptUpload(ndArgs),
      ndPreviewOpen() ? ndTranscriptPreviewBlock(ndArgs) : null,
      ...priorTranscriptSection({ student, rules, update, toast, dismissToast, toastWithAction, render, blocked: busy, busyNow, simulation: inSimulation, setFocusAfterRender, todayIso: realTodayIso, checkedWith: checkedWithLine(stamp) }),
    );
  }

  // ---------- ask the DGS (ONE review request, 2026-09-03) ----------

  // askDgsCard lives in src/ui/request-cards.ts (blue-team review 2026-10-17,
  // W11), called from render() with the pending list computed there (W6).

  function courseForm(): HTMLElement {
    // Visible labels instead of placeholders (usability review 2026-09-05,
    // item 5): a placeholder vanishes as soon as the student types.
    // autocomplete="off": the form is a real <form> (U9), and a browser keeps
    // each submitted value of a box with an id in the profile's form history,
    // where Reset cannot reach it — a course number left for the next person on
    // a shared computer (red-team RT-214). The datalist below still suggests.
    const idInput = el('input', { list: 'known-courses', class: 'course-id', id: 'new-course-id', autocomplete: 'off', 'data-key': 'course.new.id', 'aria-describedby': 'new-course-id-hint' });
    const idError = errorLine('new-course-id-error');
    // An unlisted Notre Dame number says so at once, under the box (blue-team
    // review 2026-10-17, U10): the change handler fills the title for a listed
    // course and used to say nothing for an unlisted one, so the empty title
    // read as a typo. Nothing for a course from another university — its
    // match is the ExternalCourses tab, decided after Add.
    const idNote = el('p', { class: 'hint id-note hidden', id: 'new-course-id-note' });
    const titleInput = el('input', { class: 'course-title', 'data-key': 'course.new.title' });
    // The Title box asks for a title when the number is not in the course
    // rules (blue-team review 2026-10-17, U14): an unlisted hand-typed course
    // otherwise reaches the DGS as a bare number, and the request's paste-ready
    // row needs a Banner lookup before it can be decided. Add still works
    // without one; the review card then says "no title entered".
    const titleHint = el('span', { class: 'hidden', id: 'new-course-title-hint' }, `Not in the course rules yet — enter its title so the ${deciderTitle(student.program)} can identify it in your review request`);
    titleInput.addEventListener('input', () => titleHint.classList.add('hidden'));
    const creditsInput = el('input', {
      type: 'number',
      min: String(COURSE_CREDITS_RANGE.min),
      max: String(COURSE_CREDITS_RANGE.max),
      step: '0.5',
      value: '3',
      'data-key': 'course.new.credits',
      id: 'new-course-credits',
    });
    const creditsError = errorLine('new-course-credits-error');
    // The semester the form starts on: the last entry's (U11), else the page's current
    // one, simulated in simulation mode (DGS 2026-12-26) — never the device's. Until then
    // only the year was the current one's and the season always the fall, so from January
    // to August the form started on a fall still to come.
    const current = termOfDate(todayIso());
    const seasonSel = el('select', { 'aria-label': 'Term — semester', 'data-key': 'course.new.season' });
    seasonSel.append(...seasonOptions(lastEntry?.season ?? current.season));
    const yearInput = el('input', {
      type: 'number',
      min: String(TERM_YEAR_RANGE.min),
      max: String(LAST_YEAR),
      'aria-label': 'Term — year',
      'data-key': 'course.new.year',
      value: String(lastEntry?.year ?? current.year),
    });
    const termYearError = errorLine('new-course-year-error');
    const gradeSel = el('select', { 'data-key': 'course.new.grade' });
    for (const g of GRADES) gradeSel.append(option(g, gradeLabel(g), g === 'IP'));
    const originSel = el('select', { 'data-key': 'course.new.origin' });
    const seededTransfer = lastEntry?.origin === 'transfer'; // Where, University and Taken as follow the last entry (U11)
    originSel.append(option('nd', 'Taken at Notre Dame', !seededTransfer), option('transfer', 'From another university', seededTransfer));
    // University: offered from the ExternalCourses tab, Title-Cased on leaving
    // the box (DGS 2026-09-06 evening); matching ignores case anyway.
    const institutionInput = el('input', { list: 'known-universities', 'data-key': 'course.new.institution', value: lastEntry?.institution ?? '' });
    institutionInput.addEventListener('change', () => {
      (institutionInput as HTMLInputElement).value = canonicalUniversityName((institutionInput as HTMLInputElement).value);
    });
    // Level for a course from another university — two choices since
    // 2026-09-06 (DGS: the generic "graduate coursework" overlapped with
    // "from a previous Master's / Ph.D."): Graduate (after the bachelor's; a
    // §5.2 transfer candidate; saved with NO degree level, so the row belongs
    // to no transcript slot and groups under "graduate coursework (§5.2)") or
    // Undergraduate (before it; earns no transfer credit but can satisfy
    // §4.4.1 core knowledge once the DGS confirms it). The Master's/Ph.D.
    // distinction stays with the transcript slots and the earlier-degrees
    // answer ("Which degree was it?", which decides — RT-060).
    const levelSel = el('select', { 'data-key': 'course.new.level' });
    // "… student" (DGS 2026-09-06, late evening): the choice is the student's
    // status at the time, never the course's level.
    // A combined program's years part the two, as on its transcript (DGS 2026-12-27; W-CL1206).
    const [asGraduate, asUndergraduate] =
      student.background !== undefined && isFourPlusOne(student.background)
        ? ['after the first four years of your combined program', 'in the first four years of your combined program']
        : ['after your bachelor’s degree was awarded', 'before your bachelor’s degree was awarded'];
    levelSel.append(option('', `Grad student — ${asGraduate} (can transfer, §5.2)`, lastEntry?.degreeLevel !== 'bachelors'));
    levelSel.append(option('bachelors', `UG student — ${asUndergraduate} (${student.program === 'phd' ? 'core knowledge only, no transfer credit' : 'no transfer credit'})`, lastEntry?.degreeLevel === 'bachelors'));
    const groupSel = el('select', { 'data-key': 'course.new.group' });
    // Only the course's own groups (DGS 2026-09-08: the picker "offers ONLY
    // that course's groups"; red-team RT-152: it offered all five, and a pick
    // outside the course's groups counted as a group filled). Refilled whenever
    // the course's row is read again — its number, or its semester, since a
    // course's row may change from one semester to the next.
    const fillGroups = (choices: string[]) => {
      const kept = (groupSel as HTMLSelectElement).value;
      groupSel.replaceChildren(option('', 'Assign a specialization group…'));
      for (const g of rules.categoryGroups) if (choices.includes(g.code)) groupSel.append(option(g.code, `Count as: ${g.name}`, g.code === kept));
    };
    fillGroups(rules.categoryGroups.map((g) => g.code));
    // The optional controls are shown/hidden with their labels.
    const institutionField = labelWrap('University', institutionInput, '(as your transcript prints it — pick it from the list if it is there)');
    const levelField = labelWrap('Taken as', levelSel, '(your status when you took it — not the course’s level)');
    const groupField = labelWrap('Specialization group (§4.4.2)', groupSel);
    institutionField.classList.toggle('hidden', !seededTransfer); // open when the last entry was from another university (U11)
    levelField.classList.toggle('hidden', !seededTransfer);
    groupField.classList.add('hidden');

    originSel.addEventListener('change', () => {
      const transfer = (originSel as HTMLSelectElement).value === 'transfer';
      institutionField.classList.toggle('hidden', !transfer);
      levelField.classList.toggle('hidden', !transfer);
      // The two Notre Dame-only lines go when Where becomes another
      // university (U10, U14): that course is matched after Add.
      if (transfer) {
        idNote.classList.add('hidden');
        titleHint.classList.add('hidden');
      }
    });

    let numberDescribed = false; // the number box was left since it was last typed in (RT-153)
    idInput.addEventListener('input', () => {
      clearInvalid(idInput, idError, 'new-course-id-hint');
      idNote.classList.add('hidden'); // said again at the next change, if still unlisted (U10)
      numberDescribed = false;
    });
    /** What the number says: a listed course's title and credits (`fill`) and
     * groups; an unlisted Notre Dame one's note and Title hint (U10, U14).
     * `fill` is false when the form is seeded from what was typed (RT-153):
     * the title and credits are the student's, and the toast was said. */
    const describeNumber = (fill: boolean): void => {
      const id = canonicalCourseId(idInput.value);
      const term: Term = { season: (seasonSel as HTMLSelectElement).value as Season, year: Number(yearInput.value) };
      const rule = resolveRuleRow(rules, id, term);
      if (rule) {
        if (fill) {
          titleInput.value = rule.title;
          creditsInput.value = String(rule.creditsDefault ?? rule.creditMin ?? 3);
        }
        // A course may be listed under one group, several, or every group
        // (DGS 2026-09-08): the picker appears whenever there is a choice.
        const choices = groupsOf(rule, rules);
        const choosable = choices.length > 1 && student.program === 'phd';
        fillGroups(choices);
        groupField.classList.toggle('hidden', !choosable);
        if (choosable && fill) {
          toast(
            choices.length === rules.categoryGroups.length
              ? `${id} is listed under every specialization group (§4.4.2) — pick whichever group you still need.`
              : `${id} is listed under ${choices.length} specialization groups (§4.4.2) — pick whichever you still need.`,
          );
        }
        idNote.classList.add('hidden'); // listed: no note (U10), and the title just filled itself (U14)
        titleHint.classList.add('hidden');
      } else {
        groupField.classList.add('hidden');
        // In neither course tab (resolveRuleRow falls back to the earliest
        // row, so no row at all means the number is absent): say so for a
        // Notre Dame course, under the number box (U10) and — while the
        // title is empty — on the Title box (U14). A course from another
        // university is matched against the ExternalCourses tab after Add.
        // A course from outside CSE below the 60000 level is told it counts
        // nothing, not promised a review (red-team RT-302, unlisted-note.ts).
        const unlistedNd = id !== '' && (originSel as HTMLSelectElement).value === 'nd';
        const said = unlistedNd ? unlistedNumberNote(id, student.program) : undefined;
        idNote.textContent = said?.note ?? '';
        idNote.classList.toggle('hidden', !unlistedNd);
        titleHint.classList.toggle('hidden', !(said?.askTitle === true && titleInput.value === ''));
      }
    };
    idInput.addEventListener('change', () => {
      idInput.value = canonicalCourseId(idInput.value);
      numberDescribed = true;
      describeNumber(true);
    });

    /** Refuse one out-of-range box in this form, the same way the course
     * number is refused: the message stays beside the field, the course is not
     * added, and nothing typed is lost (R1, 2026-09-18 — a course entered at
     * 999 credits, in a box whose `max` is 15, used to be accepted and to put
     * "1005 pending review/approval" on the 60-credit row). */
    const refuseEntry = (input: HTMLElement, error: HTMLElement, message: string): void => {
      markInvalid(input, error, message);
      toast(message); // heard as well as seen (the polite live region)
      input.focus();
    };
    creditsInput.addEventListener('input', () => clearInvalid(creditsInput, creditsError));
    yearInput.addEventListener('input', () => clearInvalid(yearInput, termYearError));
    // A course's row may change from one semester to the next, and its groups
    // with it (red-team RT-152): the picker follows the semester too.
    const regroup = () => {
      const id = canonicalCourseId(idInput.value);
      if (id === '') return;
      const rule = resolveRuleRow(rules, id, { season: (seasonSel as HTMLSelectElement).value as Season, year: Number(yearInput.value) });
      const choices = rule ? groupsOf(rule, rules) : [];
      fillGroups(choices);
      groupField.classList.toggle('hidden', !(choices.length > 1 && student.program === 'phd'));
    };
    seasonSel.addEventListener('change', regroup);
    yearInput.addEventListener('change', regroup);

    const add = async () => {
      const id = canonicalCourseId(idInput.value);
      // The second of two quick Adds (or Enters) reaches the form the first
      // emptied: it does nothing, as one Add would (RT-154). A deliberate
      // empty submit later still says what is missing.
      if (!id && Date.now() - lastAddedAt < 600) return;
      if (!id) {
        // A persistent error next to the field, not a vanishing toast (item 6).
        markInvalid(idInput, idError, 'Enter a course number, such as CSE 60641.', 'new-course-id-hint');
        idInput.focus();
        return;
      }
      const credits = Number((creditsInput as HTMLInputElement).value);
      if (!inRange(credits, COURSE_CREDITS_RANGE)) {
        refuseEntry(creditsInput, creditsError, inputRefusal((creditsInput as HTMLInputElement).value, COURSE_CREDITS_RANGE, 'added'));
        return;
      }
      const termYear = Number((yearInput as HTMLInputElement).value);
      if (!inRange(termYear, TERM_YEAR_RANGE)) {
        refuseEntry(yearInput, termYearError, inputRefusal((yearInput as HTMLInputElement).value, TERM_YEAR_RANGE, 'added'));
        return;
      }
      const entry: CourseEntry = {
        courseId: id,
        title: titleInput.value || undefined,
        credits,
        term: { season: (seasonSel as HTMLSelectElement).value as Season, year: termYear },
        grade: (gradeSel as HTMLSelectElement).value as CourseEntry['grade'],
        origin: (originSel as HTMLSelectElement).value as CourseEntry['origin'],
        typedByStudent: true, // where it came from (DGS 2026-10-11, item 6)
      };
      if (entry.origin === 'transfer') {
        const institution = canonicalUniversityName((institutionInput as HTMLInputElement).value);
      if (institution) entry.institution = institution;
        const level = (levelSel as HTMLSelectElement).value;
        if (level) entry.degreeLevel = level as CourseEntry['degreeLevel'];
      }
      const group = (groupSel as HTMLSelectElement).value;
      // Kept only when the course's row for that semester lists the group (red-team RT-152).
      const listedGroups = groupsOf(resolveRuleRow(rules, id, entry.term) ?? {}, rules);
      if (group && !groupField.classList.contains('hidden') && listedGroups.includes(group)) entry.assignedGroup = group as CourseEntry['assignedGroup'];
      // A course worth no credits counts toward nothing, and a 0 in this box is
      // nearly always a slip or a blank credit-hours column on a transcript. It
      // is allowed — losing the course would be worse — but not without being
      // asked (DGS 2026-09-11).
      if (entry.credits === 0) {
        const yes = await confirmDialog({
          title: `${id} is entered with 0 credits`,
          body: [
            // No number: 30 is the MSCSE total, and this dialog opens on both
            // tabs (trim review 2026-09-18, P-86).
            'A course with no credits counts toward nothing — not the total credits, not the regular-course credits, not any cap. It will appear in your coursework with a line saying so.',
            'Your transcript prints the credit hours beside each course. If this one has a value, cancel and type it in the Credits box.',
          ],
          confirmLabel: 'Add it with 0 credits',
          cancelLabel: 'Go back and fix the credits',
          returnFocusKey: 'course.new.credits',
        });
        if (!yes) return;
      }
      setFocusAfterRender('course.new.id'); // ready for the next course
      // A Notre Dame course dated before the entry term is coursework from an
      // earlier Notre Dame degree, whoever typed it (2026-09-09). The import
      // path has always re-filed those; a hand-typed one used to stay program
      // coursework for good, earning §4.2 credits, §4.3 residence and §4.4.2
      // specialization it cannot earn. The early-start summer just before a
      // fall entry is the exception — its courses are the program's own
      // (P3-chg-other-1; DGS 2026-10-05) — and the toast says which happened.
      let refiled = false;
      let earlyStart = false;
      update((s) => {
        // …and the next course's form starts from this one's semester and
        // Where (U11): set inside the change, before its render rebuilds the
        // form — so a change that cannot be drawn puts the form's memory back
        // with the record (RT-156), and the form does not reopen on it.
        lastEntry = { season: entry.term.season, year: entry.term.year, origin: entry.origin, ...(entry.institution ? { institution: entry.institution } : {}), ...(entry.degreeLevel ? { degreeLevel: entry.degreeLevel } : {}) };
        courseDraft = undefined; // added: the next form starts from lastEntry (RT-153)
        lastAddedAt = Date.now(); // RT-154
        s.courses.push(entry);
        refiled = reclassifyNotreDameCourses(s).toPrior > 0;
        if (refiled) derivePriorMs(s); // a no-op once the earlier-degrees question is answered
        earlyStart = isNotreDameCourse(entry) && isEarlyStartCourse(entry, s);
        // Quiet (red-team RT-138, 2026-12-10): a typed course finishes no step
        // — the Notre Dame import it takes off a new record was bypassed, not
        // done (DECISIONS 2026-12-05) — so the form keeps the focus it asks
        // for above, ready for the next course, and nothing is ringed.
      }, { quiet: true });
      // The form empties itself and the report headline often does not change,
      // so without this the click had no visible effect at all (2026-09-08).
      toast(
        `${id} added to your coursework` +
          (refiled
            ? ` — dated before ${termLabel(student.entryTerm)}, so it is filed as coursework from before you entered the program`
            : earlyStart
              ? ` — your early start, the summer before ${termLabel(student.entryTerm)}, so it counts as this program’s coursework`
              : '') +
          '.',
      );
    };

    // What was typed before the page was rebuilt (red-team RT-153): every box
    // back as it was, with what it shows — the University and Taken as boxes
    // for another university, the number's note and group picker — but no
    // toast said again and no title or credits refilled over the student's.
    if (courseDraft !== undefined) {
      const d = courseDraft;
      idInput.value = d.id;
      titleInput.value = d.title;
      (creditsInput as HTMLInputElement).value = d.credits;
      (seasonSel as HTMLSelectElement).value = d.season;
      (yearInput as HTMLInputElement).value = d.year;
      (gradeSel as HTMLSelectElement).value = d.grade;
      (originSel as HTMLSelectElement).value = d.origin;
      (institutionInput as HTMLInputElement).value = d.institution;
      (levelSel as HTMLSelectElement).value = d.level;
      institutionField.classList.toggle('hidden', d.origin !== 'transfer');
      levelField.classList.toggle('hidden', d.origin !== 'transfer');
      numberDescribed = d.described;
      if (d.described) describeNumber(false);
      if ([...(groupSel as HTMLSelectElement).options].some((o) => o.value === d.group)) (groupSel as HTMLSelectElement).value = d.group;
    }
    const keepDraft = (): void => {
      courseDraft = {
        id: idInput.value,
        title: titleInput.value,
        credits: (creditsInput as HTMLInputElement).value,
        season: (seasonSel as HTMLSelectElement).value,
        year: (yearInput as HTMLInputElement).value,
        grade: (gradeSel as HTMLSelectElement).value,
        origin: (originSel as HTMLSelectElement).value,
        institution: (institutionInput as HTMLInputElement).value,
        level: (levelSel as HTMLSelectElement).value,
        group: (groupSel as HTMLSelectElement).value,
        described: numberDescribed,
      };
    };

    // A <form>, so Enter adds the course (blue-team review 2026-10-17, U9): the
    // browser's implicit submission fires the number box's change event first
    // (the title fills itself), then submit. The datalist's list comes first
    // when it is showing: Chrome and Firefox pass Enter through unless a
    // suggestion is highlighted; Safari's first Enter closes the list and the
    // second adds. `novalidate`: the refusals are the page's own lines, not
    // the browser's bubbles. The Add button is the
    // form's submit button and has NO click handler of its own — one path, so
    // a click cannot add the course twice.
    const form = el(
      'form',
      {
        class: 'course-form',
        novalidate: true,
        autocomplete: 'off', // nothing typed here is kept by the browser (RT-214)
        'aria-label': 'Add a course',
        onsubmit: (e) => {
          e.preventDefault();
          void add();
        },
      },
      knownCoursesList,
      el(
        'div',
        { class: 'row1' },
        el(
          'div',
          { class: 'field inline' },
          // The hint says what typing offers (U10), shortened to two lines of
          // the 210 px label column from three (DGS 2026-11-03: W-CL545, option (b)).
          el('label', { class: 'label', for: 'new-course-id' }, 'Course number ', el('span', { class: 'label-hint', id: 'new-course-id-hint' }, '(e.g. CSE 60641; type to search)')),
          idInput,
          idError,
          idNote,
        ),
        labelWrap('Title', titleInput, titleHint), // the box fills itself for a listed course — the student sees it (trim review 2026-09-18, P-44); the hint shows for an unlisted one (U14)
      ),
      el(
        'div',
        { class: 'row2' },
        labelWrap('Credits', creditsInput),
        fieldset('Term', el('div', { class: 'pair' }, seasonSel, yearInput), 'inline'),
        labelWrap('Grade', gradeSel),
        labelWrap('Where', originSel),
      ),
      // Full width, under the row they belong to: the boxes in row2 are 72 px
      // wide and a refusal sentence is not (R1, 2026-09-18).
      creditsError,
      termYearError,
      // The §4.4.2 group picker exists only for the Ph.D. (2026-09-11: the
      // hidden field still put "§4.4.2" on the MSCSE page).
      el('div', { class: 'row3' }, institutionField, levelField, student.program === 'phd' ? groupField : null, el('button', { class: 'btn primary', type: 'submit', 'data-key': 'course.new.add' }, 'Add course')),
    );
    // After each box's own listeners (they run first; these hear the event as
    // it bubbles), so the kept draft holds what those listeners filled in.
    form.addEventListener('input', keepDraft);
    form.addEventListener('change', keepDraft);
    return form;
  }

  // One table per (university, degree) group (2026-09-03) — the group heading
  // above each table carries the university and transcript, so the rows stay
  // uniform. The original index is kept so the delete/assign controls edit
  // the right entry.
  function courseTable(courseLines: CourseLine[], entries: { c: CourseEntry; index: number }[]): HTMLElement {
    const table = el('table', { class: 'courses stack' });
    table.append(
      el(
        'tr',
        {},
        el('th', { scope: 'col' }, 'Course'),
        el('th', { scope: 'col' }, 'Term'),
        el('th', { scope: 'col', abbr: 'Credits' }, 'Cr'),
        el('th', { scope: 'col' }, 'Grade'),
        el('th', { scope: 'col' }, 'Counts toward'),
        el('th', { scope: 'col' }, el('span', { class: 'visually-hidden' }, 'Remove')),
      ),
    );
    // Each row takes the line the engine wrote for it: audit() numbers its
    // lines by the row of student.courses (`entryIndex`), the same index the
    // table holds (red-team RT-137, 2026-12-10). Matching by course id and
    // term gave every no-number (N/A) course of one semester the same key,
    // so a shown row took a hidden row's line, or one from another table.
    // A line without an index falls back to that match; lines are consumed as
    // they are matched, so two entries of the same course in the same term
    // each get their own line (e.g. a duplicate-entry pair). Both are
    // lookups, not a scan of the lines per row (red-team RT-167, 2026-12-10).
    type Line = (typeof courseLines)[number];
    const lineOfEntry = new Map<number, Line>();
    const unindexed = new Map<string, Line[]>();
    for (const l of courseLines) {
      if (l.entryIndex !== undefined) {
        if (!lineOfEntry.has(l.entryIndex)) lineOfEntry.set(l.entryIndex, l);
        continue;
      }
      const key = `${l.courseId}|${termIndex(l.term)}`;
      const queue = unindexed.get(key);
      if (queue) queue.push(l);
      else unindexed.set(key, [l]);
    }
    const whyKeys = new Map<string, number>();
    entries.forEach(({ c, index }) => {
      let line = lineOfEntry.get(index);
      if (line) lineOfEntry.delete(index);
      else line = unindexed.get(`${c.courseId}|${termIndex(c.term)}`)?.shift();
      const rule = resolveRuleRow(rules, c.courseId, c.term);
      // A course with no number (N/A) is named by its title, in the number's
      // place (DGS 2026-12-07: "listed with the titles instead of course
      // numbers if the course numbers are 'N/A'").
      const titleOnly = hasNoCourseId(c.courseId) && (c.title ?? '').trim() !== '';
      const nameCell = el(
        'td',
        { class: 'cell-course' },
        ...(titleOnly
          ? [el('div', { class: 'cid' + longRun(c.title!) }, c.title!.trim())]
          : [el('div', { class: 'cid' + longRun(c.courseId) }, c.courseId), el('div', { class: 'ctitle' + longRun(c.title ?? rule?.title ?? '') }, c.title ?? rule?.title ?? '')]),
      );
      // The sheet's `notes` are the DGS's working notes and students do not
      // see them (DGS 2026-09-09) — the course-rules page dropped them that
      // day, and this tooltip was missed. It was the more misleading of the
      // two: a Ph.D. student hovering a bridge course was shown a note about
      // the MSCSE ("§3.6 — transition (bridge) courses do not count toward the
      // MSCSE"), which is true and about someone else's degree (2026-09-10).
      // The line's colour (DGS request 2026-09-06): green = earns credit or a
      // core area now, amber = in progress or counted only until an approval,
      // red = earns nothing. A shape per colour, and a spoken word, so the
      // meaning does not rest on colour alone (WCAG 1.4.1).
      const countsCell = el('td', { class: `counts cell-note${line?.mark === 'counts' && !showFeeds ? ' feeds-hidden' : ''}`, 'data-keep-dgs': '' });
      // Credit and qualifier on labelled lines (DGS 2026-09-27): the handbook
      // keeps the two apart, so one course is routinely ✕ for credit and ✓ or ●
      // for §4.4.1. One mark to a line (DGS 2026-12-22): what does not count
      // has a ✕ line of its own under what does.
      const cellLines = line ? courseCellLines(line) : [];
      if (cellLines.length === 1) countsCell.append(statusMark(cellLines[0]!.mark), cellLines[0]!.text);
      else for (const x of cellLines) countsCell.append(el('div', { class: x.of === 'Credit' ? 'credit-line' : 'qualifier-line' }, statusMark(x.mark), line?.qualifier ? el('span', { class: 'line-label' }, `${x.of}: `) : null, x.text));
      // One course routinely serves several requirements, and the sentence
      // above names only the credit pool (DGS request 2026-09-08). List the
      // rest, each linking to its card, and say which are still conditional.
      for (const when of ['now', 'later'] as const) {
        const rows = (line?.counts ?? []).filter((x) => x.when === when);
        if (rows.length === 0) continue;
        // "May count toward" (DGS 2026-12-05; "Will count toward" until then):
        // a course still in progress or waiting for a ruling may not count.
        const list = el('div', { class: `counts-toward ${when}` }, el('span', { class: 'counts-toward-label' }, when === 'now' ? 'Counts toward: ' : 'May count toward: '));
        rows.forEach((r, i) => {
          if (i > 0) list.append(el('span', { class: 'sep', 'aria-hidden': 'true' }, ' · '));
          // The short name in the list, the full requirement title on hover.
          // While the missing transcripts are listed in the results' place, there is no card to go to.
          list.append(el('a', { class: 'req-link', href: resultsWait === undefined ? `#${reqAnchorId(r.id)}` : '#report', title: r.long }, r.title));
        });
        countsCell.append(list);
      }
      // Simulation mode: what the course rules say about running a planned
      // course (DGS 2026-10-11, item 19) — retired, last offered long ago,
      // off next semester's schedule, or outside its usual season.
      if (simulation) {
        const notes = planNotes(c, rules, termOfDate(currentIso));
        if (notes.length > 0) countsCell.append(el('div', { class: 'plan-note' }, el('span', { class: 'line-label' }, 'Schedule: '), `${notes.join('; ')}.`));
      }
      // The DGS's case-by-case approval, recorded on the course it concerns
      // (DGS 2026-09-27): only a course the sheet marks dgs_approval /
      // adgs_approval carries the box; a course not in the sheet goes to the
      // DGS through the review request first, and a `yes` needs no tick — unless
      // a record-level §5.2 hold sent it to the DGS, whose ruling the box then
      // records (red-team RT-055; the engine sets approvable either way).
      if (line?.approvable) {
        const cb = el('input', {
          type: 'checkbox',
          'data-key': `course.${index}.approved`,
          onchange: (e) =>
            update((s) => {
              const entry = s.courses[index];
              // The hold's ruling or the case-by-case approval (page-decisions.ts).
              if (entry) applyCourseTick(entry, line, (e.target as HTMLInputElement).checked);
            }),
        }) as HTMLInputElement;
        cb.checked = line.approved === true;
        // The cell keeps "DGS" verbatim (its lines are already worded by
        // the engine), so the label names the decider itself.
        countsCell.append(el('label', { class: 'attest course-approval' }, cb, ` The ${deciderTitle(student.program)} approved this course for me`));
      }
      // A dual-degree student's course that also counts toward the other
      // program (Academic Code §2.2; policy review 2026-10-04, P2-ac-1-3-2):
      // offered only once the student said, under Your standing, that they are
      // enrolled in two Notre Dame programs at the same time.
      if (student.concurrentDegree === true && c.origin === 'nd') {
        const shared = el('input', {
          type: 'checkbox',
          'data-key': `course.${index}.sharedWithOtherDegree`,
          onchange: (e) =>
            update((s) => {
              const entry = s.courses[index];
              if (!entry) return;
              if ((e.target as HTMLInputElement).checked) entry.sharedWithOtherDegree = true;
              else delete entry.sharedWithOtherDegree;
              // Ticking or unticking finishes no step: the dual-degree plan
              // step an untick withdraws was dropped, not done (red-team RT-138).
            }, { quiet: true }),
        }) as HTMLInputElement;
        shared.checked = c.sharedWithOtherDegree === true;
        countsCell.append(el('label', { class: 'attest course-approval' }, shared, ' Also counts toward my other degree'));
      }
      const rowChoices = rule ? groupsOf(rule, rules) : [];
      if (rowChoices.length > 1 && student.program === 'phd') {
        const sel = el('select', {
          'aria-label': `Specialization group for ${courseName(c)}`,
          'data-key': `course.${index}.group`,
          onchange: (e) =>
            update((s) => {
              const v = (e.target as HTMLSelectElement).value;
              s.courses[index]!.assignedGroup = (v || undefined) as CourseEntry['assignedGroup'];
            }),
        });
        // Which group is worth picking depends on what the student's OTHER
        // courses already cover (DGS request 2026-09-08): the engine works
        // that out, and the options say so rather than leaving a bare list.
        // Only the groups this course is listed under (2026-09-08) — a course
        // named for two groups must not offer the other three.
        const offered = ownValue(groupChoices, c.courseId); // own lists only (RT-218)
        const helpful = new Set((Array.isArray(offered) ? (offered as string[]) : []).filter((g) => rowChoices.includes(g)));
        // Short forms in this column (DGS 2026-09-08): the full names do not
        // fit a dropdown beside a course, and the glossary keeps them in full.
        const groupName = (g: string) => groupShortName(rules, g);
        sel.append(option('', 'Assign group…', !c.assignedGroup));
        // Two headings rather than a note on each option: the closed dropdown
        // then shows the plain group name, and opening it shows which choices
        // would actually help (2026-09-08).
        const needed = rowChoices.filter((g) => helpful.has(g));
        const covered = rowChoices.filter((g) => !helpful.has(g));
        if (needed.length > 0 && covered.length > 0) {
          const box = (label: string, codes: readonly string[]): HTMLElement => {
            const grp = el('optgroup', { label });
            for (const g of codes) grp.append(option(g, groupName(g), c.assignedGroup === g));
            return grp;
          };
          sel.append(box('Groups you still need', needed), box('Already covered by another course', covered));
        } else {
          for (const g of rowChoices) sel.append(option(g, groupName(g), c.assignedGroup === g));
        }
        countsCell.append(el('div', {}, sel));
        const names = [...helpful].map(groupName);
        if (names.length > 0 && !(c.assignedGroup && helpful.has(c.assignedGroup))) {
          countsCell.append(
            el(
              'div',
              { class: 'group-hint' },
              `This course can count for any group (§4.4.2). ${
                names.length === 1
                  ? `Choose ${names[0]} — it is the group your other courses do not cover.`
                  : `Choose one your other courses do not cover: ${names.join(', ')}.`
              }`,
            ),
          );
        }
      }
      // Which degrees this course has already been counted toward (Graduate
      // School via the DGS, 2026-09-10 evening). Asked only where the answer
      // can change anything: Notre Dame coursework the student took as an
      // undergraduate, and only when they could already have spent it on two
      // degrees — a Ph.D. student with no Notre Dame master's is never asked,
      // because with two degrees in play nothing can have counted toward two.
      // The MSCSE is never asked (DGS 2026-09-11): the app chooses which courses
      // apply to both degrees and each line says so. Every Ph.D. student is
      // (Graduate School 2026-09-22: at most 6 credits may count toward two
      // degrees, and the bachelor's-and-MSCSE courses use them up first) —
      // and only about a course that COULD count toward this degree (DGS
      // 2026-09-22): a 30000-level or lower course counts toward the
      // bachelor's alone whatever the answer (asksWhichDegrees).
      const holdsNdMasters = student.ndMasters !== undefined;
      if (asksWhichDegrees(c, student, rules)) {
        const selId = `counted-toward-${index}`;
        const sel = el('select', {
          id: selId,
          'aria-label': `Which degrees ${courseName(c)} has already counted toward`,
          'data-key': `course.${index}.countedToward`,
          onchange: (e) =>
            update((s) => {
              const v = (e.target as HTMLSelectElement).value;
              s.courses[index]!.countedToward = (v || undefined) as CourseEntry['countedToward'];
            }),
        });
        // "Both" is the only answer that stops the course counting here: no
        // course may count toward three degrees.
        const choices = holdsNdMasters
          ? ([
              ['', 'Already counted toward…'],
              ['neither', 'Neither — it was extra'],
              ['bs', 'My bachelor’s degree'],
              ['mscse', 'My MSCSE'],
              ['both', 'Both my bachelor’s and my MSCSE'],
            ] as const)
          : // No Notre Dame master's: the only degree that can have used
            // the course is the bachelor's (2026-09-22).
            ([
              ['', 'Already counted toward…'],
              ['neither', 'Nothing — it was extra'],
              ['bs', 'My bachelor’s degree'],
            ] as const);
        for (const [value, label] of choices) {
          sel.append(option(value, label, (c.countedToward ?? '') === value));
        }
        // The question in words above it (UI review, 2026-10-08): the select's
        // first option was the only place it was asked.
        countsCell.append(el('label', { class: 'counted-toward-label', for: selId }, 'Which degrees has this course already counted toward?'), el('div', {}, sel));
        if (c.countedToward === undefined) {
          countsCell.append(
            el(
              'div',
              { class: 'group-hint' },
              // The rule said once per row (UI review, 2026-10-08; the
              // three-degrees sentence as the DGS kept it, P1-units-4plus1-18).
              holdsNdMasters
                ? 'It can count here — 60000-level in full, and up to 6 credits below it. No course may count toward three degrees, and at most 6 credits may count toward two (Graduate School); courses your bachelor’s and your MSCSE shared use those 6 first.'
                : 'It can count here — 60000-level in full for a 4+1 student (with the DGS’s approval otherwise, Academic Code §4.6), and up to 6 credits below it. At most 6 credits may count toward two degrees (Graduate School).',
              // Which degrees used a course is the Registrar's record: a
              // student who does not know asks the DGS (DGS 2026-10-08).
              ' If you are not sure which degrees it counted toward, ask the DGS (',
              mailto(deciderContact(student.program).email),
              ').',
            ),
          );
        }
      }
      // What the course rules say of it (DGS 2026-12-24), under what the student has to
      // answer. Its key names the course: a row removed above it left the next one open.
      const whyKey = `why.${c.institution ?? 'ND'}.${courseName(c)}.${termIndex(c.term)}`;
      const nth = whyKeys.get(whyKey) ?? 0;
      whyKeys.set(whyKey, nth + 1);
      // Not on a course the simulation leaves out (Q24): no rule decided that.
      const why = setAsideRows.has(index) ? null : whyFold(c, nth === 0 ? whyKey : `${whyKey}.${nth}`, student.program, rules, line);
      if (why) countsCell.append(why);
      // Strike through only courses that count NOTHING — a course partly over
      // a cap still counts its allowed credits.
      // …and a course with a qualifier line of its own is not struck through:
      // it still does something for the degree (2026-09-27).
      // A planned course the simulation leaves out (Q24) is not struck through either.
      const countsNothing = line?.mark === 'excluded' && line.qualifier === undefined && !setAsideRows.has(index);
      // Remove: a named button, and an Undo instead of a confirm dialog
      // (usability review 2026-09-05, item 25) — the row comes back in place.
      const removeButton = el(
        'button',
        {
          class: 'btn tiny remove',
          'aria-label': `Remove ${courseName(c)} (${termLabel(c.term)})`,
          title: `Remove ${courseName(c)}`,
          'data-key': `course.${index}.remove`,
          onclick: () => {
            const removed = c;
            // Focus moves to the row that takes this one's place (the next
            // course slides into this index), else the previous row, else the form.
            const last = index === student.courses.length - 1;
            setFocusAfterRender(last ? (index > 0 ? `course.${index - 1}.remove` : 'course.new.id') : `course.${index}.remove`);
            // The order it is removed from, kept for its Undo (RT-300): an
            // Undo pressed after another row came back or went would put it
            // back one place off at the index it had.
            const now = Date.now();
            for (const [row, until] of heldRows) if (until <= now) heldRows.delete(row);
            courseOrder = mergeOrder(courseOrder, student.courses, new Set(heldRows.keys()));
            heldRows.set(removed, Infinity); // until its Undo is gone: the toast holds while hovered or focused (RT-139)
            // A removal, and its Undo, finish no step (next-step.ts).
            update((s) => void s.courses.splice(index, 1), { quiet: true });
            toastWithAction(`${courseName(removed)} removed.`, 'Undo', () => {
              // Back among the rows still on the record, in their order; focus
              // on its own Remove button, wherever it lands.
              courseOrder = mergeOrder(courseOrder, student.courses, new Set(heldRows.keys()));
              heldRows.delete(removed);
              const at = undoPosition(courseOrder, student.courses, removed);
              setFocusAfterRender(`course.${at}.remove`);
              update((s) => void s.courses.splice(Math.min(at, s.courses.length), 0, removed), { quiet: true });
            }, { onDismiss: () => void heldRows.delete(removed) });
          },
        },
        '✕',
      );
      const row = el(
        'tr',
        { class: countsNothing ? 'dropped' : '' },
        nameCell,
        // Short form in the cell, full name as the tooltip (DGS 2026-09-07).
        el('td', { class: 'cell-meta', 'data-label': 'Term' }, el('abbr', { class: 'term', title: termLabel(c.term) }, termShort(c.term))),
        // The Notre Dame credits beside the printed ones when they differ
        // (DGS 2026-12-05: "Need to show the equivalent ND's credits next to
        // the original credits") — W-CL698.
        el(
          'td',
          { class: 'cell-meta', 'data-label': 'Credits' },
          String(c.credits),
          ...(line?.ndCredits !== undefined
            ? [el('span', { class: 'nd-credits', 'data-key': `course.${index}.ndCredits`, title: `${formatCredits(line.ndCredits)} Notre Dame ${line.ndCredits === 1 ? 'credit' : 'credits'}${line.ndCreditsHow ? ` — ${line.ndCreditsHow}` : ''}` }, ` (${formatCredits(line.ndCredits)} ND)`)]
            : []),
        ),
        // Transfer credit the Notre Dame record shows as accepted prints hours
        // only: no grade, not "in progress" (P3-import-1, 2026-10-05). The
        // record's own row of it stays text; the other university's row can be set.
        // Posted on the Notre Dame record: a word, under its label on a phone too.
        c.fromNdTranscript === true && ndPostingOf(c) !== undefined
          ? el('td', { class: 'cell-meta', 'data-label': 'Grade' }, c.grade === 'IP' ? '—' : gradeLabel(c.grade))
          : el('td', { class: 'cell-meta cell-grade', 'data-label': 'Grade' }, ...gradeCell(c, index)),
        countsCell,
        el('td', { class: 'cell-remove' }, removeButton),
      );
      table.append(row);
    });
    // The table scrolls inside its card on narrow screens instead of widening
    // the whole column (usability review 2026-09-05, item 1); the wrapper is
    // focusable so a keyboard user can scroll it (WCAG 2.1.1).
    return el('div', { class: 'table-scroll plain', tabindex: '0', role: 'region', 'aria-label': `${entries[0]?.c.institution ?? 'ND'} course table (scrolls sideways on narrow screens)` }, table);
  }

  /** A course's grade, set in its row (DGS 2026-12-22; course-grade.ts) — and, on
   * a row read from a transcript whose grade the student set, what it read.
   * Setting the last grade a semester was missing finishes that step and goes on
   * to the next one; an F that takes another question off the page finishes
   * nothing. A closed box changes at each key, so a choice made by keys keeps the
   * focus: the next key would act on the next step's button. */
  function gradeCell(c: CourseEntry, index: number): HTMLElement[] {
    let byKey = false;
    const sel = el('select', {
      class: 'grade-select',
      'data-key': `course.${index}.grade`,
      'aria-label': `Grade for ${courseName(c)} (${termLabel(c.term)})`,
      // Its semester has ended: the step that asks for the grade leads here (next-step.ts).
      ...(staleInProgressTerms([c], todayIso()).length > 0 ? { 'data-stale': '' } : {}),
      onkeydown: () => {
        byKey = true;
      },
      onchange: (e) => update((s) => setGrade(s.courses[index]!, (e.target as HTMLSelectElement).value as Grade), byKey ? { quiet: true } : { canFinish: ['step:grades.update'] }),
    });
    // A grade this page does not know (a hand-edited file) stays what the row says.
    if (!GRADES.includes(c.grade)) sel.append(option(c.grade, c.grade, true));
    // Credit on the Notre Dame record has no grade there, and is not in progress;
    // nor is a course whose semester has not begun (DGS 2026-12-24).
    for (const g of GRADES) sel.append(option(g, g === 'IP' ? (ndPostingOf(c) !== undefined ? '—' : hasBegun(c.term, todayIso()) ? gradeLabel(g) : 'Registered') : gradeLabel(g), g === c.grade));
    // The mark as printed, where the DGS's table or the student read a letter from it.
    return [sel, ...(c.gradeRead !== undefined ? [el('div', { class: 'grade-read' }, `Transcript: ${c.transcriptMark ?? gradeLabel(c.gradeRead)}`)] : [])];
  }

  // ---------- milestones + attestations ----------

  // askGradAdminCard lives in src/ui/request-cards.ts (blue-team review
  // 2026-10-17, W11), called from render() with what the record has for it
  // (`requestItems`); its emails are built at the click (2026-12-24).

  /** An optional term as a semester and a year (2026-10-04: the semester of
   * graduation, the Graduate School's extension). The year box refuses an
   * out-of-range value like every other year box; empty clears the term. */
  function termPicker(key: string, label: string, current: Term | undefined, seasons: readonly Season[], set: (t: Term | undefined) => void): HTMLElement {
    const seasonKey = `${key}.season`;
    const season = el('select', { 'aria-label': `${label} — semester`, 'data-key': seasonKey });
    const shown = seasonShown(seasonKey, current?.season, seasons[0]!);
    season.append(...seasons.map((se) => option(se, seasonName(se), shown === se)));
    const commit = (year: number | undefined): void => {
      pendingSeasons.delete(seasonKey); // the term is the record's now, or gone with its year
      set(year === undefined ? undefined : { season: (season as HTMLSelectElement).value as Season, year });
    };
    const { input: year, error } = rangedNumber(
      { key: `${key}.year`, range: TERM_YEAR_RANGE, value: current ? String(current.year) : '', allowEmpty: true, attrs: { 'aria-label': `${label} — year`, placeholder: 'year' }, commit },
      refusedValues,
      toast,
    );
    season.addEventListener('change', () => {
      const text = (year as HTMLInputElement).value;
      if (text !== '' && inRange(Number(text), TERM_YEAR_RANGE)) commit(Number(text));
      else pendingSeasons.set(seasonKey, (season as HTMLSelectElement).value as Season); // kept for the year (RT-146)
    });
    return el('div', { class: 'field' }, el('span', { class: 'label' }, label), el('div', { class: 'pair' }, season, year), error);
  }

  function milestonesCard(classified: readonly ClassifiedCourse[], report: AuditReport): HTMLElement {
    const m = student.milestones;
    // Every date with its deadline beside it (DGS 2026-10-04: "In the
    // Milestones, next to all the dates, specify the deadlines.") — the
    // engine's own date for the matching row (report.milestoneDeadlines).
    const dateField = (label: string, key: MilestoneDateKey): HTMLElement => datedField(label, key, report.milestoneDeadlines?.[key]);
    const a = student.attestations;
    const card = el(
      'section',
      { class: 'card', id: 'milestones' },
      el('h2', {}, el('span', { class: 'step-no' }, '4. '), 'Milestones ', sectionRef(student.program === 'mscse' ? '§2.3, §3.4' : '§2.3, §4.4–4.7', { className: 'chip-note', dataKey: 'secref.milestones' })),
      // "Optional" once, leading (2026-09-05 item 11; trim review 2026-09-18, P-41).
      el('p', { class: 'hint' }, 'Every date here is optional — enter a date once it has happened.'),
    );

    // Is the advisor tenured or tenure-track CSE faculty? (CSE §2.3; Academic
    // Code §6.2.7 — policy review 2026-10-04, P2-ac-6.2-app-8.) The app cannot
    // see faculty status, so the student answers it; "no" or "not sure" goes to
    // the DGS. Asked of every Ph.D. student and, since P2-dh-10-5 (DGS Handbook
    // §10.3.2, §10.3.8), of an MSCSE student on the thesis option — under the name.
    const thesisMs = student.program === 'mscse' && student.msOption === 'thesis';
    const tttQuestion = (which: 'advisorTtt' | 'advisorTtt2', legend: string): HTMLElement | null =>
      student.program === 'phd' || thesisMs
        ? fieldset(
            legend,
            radios(`milestone.${which}`, [['yes', 'Yes'], ['no', 'No'], ['unsure', 'Not sure']], m[which] ?? '', (v) =>
              update((s) => void (s.milestones[which] = v as 'yes' | 'no' | 'unsure')),
            ),
            'inline',
          )
        : null;
    card.append(
      field(
        'Advisor name (§2.3)',
        el('input', {
          value: m.advisorName ?? '',
          'data-key': 'milestone.advisorName',
          onchange: (e) => {
            // A name of only spaces is no name (red-team RT-151, 2026-12-10):
            // it read "Advisor:." under a Met pill.
            const name = (e.target as HTMLInputElement).value.trim() || undefined;
            // An emptied name finishes nothing — the tenure question it drops
            // was withdrawn, not answered (red-team RT-138); a name entered
            // still finishes the advisor-name step.
            update((s) => void (s.milestones.advisorName = name), name === undefined ? { quiet: true } : {});
          },
        }),
      ),
      ...[tttQuestion('advisorTtt', thesisMs ? 'Is your thesis advisor tenured or tenure-track CSE faculty? (§2.3)' : 'Is your advisor tenured or tenure-track CSE faculty? (§2.3)')].filter((q): q is HTMLElement => q !== null),
      // A student may have two advisors (DGS 2026-09-22); the second box is
      // optional and the two names read as one supervision everywhere.
      // Uncommon: behind a selector unless a second name is on file (DGS 2026-10-03).
      rareFold(
        'coadvisor',
        'A second advisor (co-advisor)?',
        !!m.advisorName2,
        field(
          'Second advisor (co-advisor)',
          el('input', {
            value: m.advisorName2 ?? '',
            'data-key': 'milestone.advisorName2',
            onchange: (e) => update((s) => void (s.milestones.advisorName2 = (e.target as HTMLInputElement).value.trim() || undefined)), // trimmed (RT-151)
          }),
        ),
        tttQuestion('advisorTtt2', 'Is your co-advisor tenured or tenure-track CSE faculty?'),
      ),
      dateField('Advisor identified on (§2.3)', 'advisorIdentified'),
    );

    if (student.program === 'mscse') {
      const opt = student.msOption ?? 'undecided';
      // The project/thesis option, at the top of the MSCSE part (UI review
      // item 7; DGS 2026-10-09: option (b)) — it was under Your standing. The
      // data-key keeps its old name: the drivers and a remembered focus use it.
      card.append(
        fieldset(
          'Project or thesis option (§3.4)',
          radios(
            'standing.msOption',
            [
              ['undecided', 'Undecided'],
              ['project', 'M.S. project (§3.4 i)'],
              ['thesis', 'M.S. thesis (§3.4 ii)'],
            ],
            opt,
            (value) => update((s) => void (s.msOption = value as Student['msOption'])),
          ),
        ),
      );
      // No thesis or project date boxes since 2026-12-19 (DGS: the page
      // checks the course-relevant requirements; what comes after shows its
      // date only): the thesis topic, the readers question, the defense's
      // pass and fail, the final thesis and the project report are named on
      // the "Dates to keep in mind" line instead. A saved file keeps the dates.
      // The master's candidacy application (Academic Code §6.1.6; policy
      // review 2026-10-04) — every MSCSE student files it in the end.
      // Shown once the application is due (the row appears) or dated (DGS
      // 2026-10-04: "Show the entries only when they are in progress").
      if (m.msCandidacyApplied || report.requirements.some((r) => r.id === 'shared.msCandidacy')) {
        card.append(dateField('Application for Admission to Master’s Degree Candidacy submitted to the Graduate School (Academic Code §6.1.6)', 'msCandidacyApplied'));
      }
    } else {
      // Two dates remain for the Ph.D. (DGS 2026-12-19: the page checks the
      // course-relevant requirements; what comes after shows its date only).
      // The Oral Candidacy Exam's is a plain fact — it opens the MSCSE along
      // the way and the semester of graduation — offered once the exam's
      // coursework is complete or completing (the exam line's courseworkReady;
      // DGS 2026-10-05: the OCE waits for its coursework) or once a date is on
      // file, and the date the qualifier's completion was recorded appears
      // with it or once the qualifier is met. The research component's pass
      // and fail, the RCR training, the admission to candidacy, the defense
      // and the dissertation's submission have no box any more: each is named
      // under "Dates to keep in mind". A saved file keeps those dates.
      const oceOpen = report.requirements.some((r) => r.id === 'phd.candidacy' && r.courseworkReady === true);
      const qualifierDone = report.requirements.some((r) => r.id === 'phd.qualifier' && r.status === 'met');
      card.append(
        // "(DGS office)" dropped (trim review 2026-09-18, P-51): the handbook's
        // phrase for the desk the page calls the Grad Admin, one card above
        // "two people, two jobs"; phd.ts and the advisor summary already read this way.
        ...(m.qualifierFormFiled || qualifierDone || oceOpen ? [dateField('Qualifier completion recorded by the Grad Admin (§4.4)', 'qualifierFormFiled')] : []),
        ...(m.candidacyPassed || oceOpen ? [dateField('Oral Candidacy Exam (OCE) passed (§4.5)', 'candidacyPassed')] : []),
      );
      // Whether the student wants the MSCSE along the way (DGS 2026-10-11,
      // question 3a: option (b)) — asked once the record qualifies, or once
      // ticked; then its candidacy application (DGS Handbook §3.21.1;
      // 2026-10-04): once the award is met and wanted, or once dated.
      const along = report.requirements.find((r) => r.id === 'phd.msAlongTheWay');
      // The box shows what the engine reads (round 5, item 28; DGS
      // 2026-10-14) — page-decisions.ts.
      const box = alongTheWayBox(report, student);
      if (box) {
        card.append(attestation('I want the MSCSE awarded along the way (§3.1, §4.5)', box.checked, (v, s) => (s.attestations.wantsMsAlongTheWay = v)));
        if (box.hint) card.append(el('p', { class: 'hint field-hint' }, box.hint));
      }
      // A date kept from an earlier MSCSE record of a student who holds the
      // Notre Dame MSCSE is not the award along the way (verification,
      // sheet-pages-2): it shows under the plain label, so it can be cleared.
      if (m.msCandidacyApplied || (along?.status === 'met' && along.statusLabel !== 'Qualifies')) {
        card.append(dateField(`Application for Admission to Master’s Degree Candidacy submitted${along ? ' — the MSCSE along the way' : ''} (DGS Handbook §3.21.1)`, 'msCandidacyApplied'));
      }
    }
    // The semester of graduation (DGS Handbook §3.23.1; Academic Code §3.7 —
    // policy review 2026-10-04, P2-dh-3.21-3.24-24): optional; the report
    // checks that a course of at least one credit is entered for it. Asked
    // once graduation is in sight (DGS 2026-10-05: "Let's show it only when it
    // matters"), or when a semester is already on file.
    if (report.graduationInSight || student.graduationTerm) {
      card.append(
        termPicker('milestone.graduationTerm', 'Semester you plan to graduate in (optional)', student.graduationTerm, ['fall', 'spring', 'summer'], (t) => update((s) => void (s.graduationTerm = t))),
        // The conferral month is not the semester's name (policy review round
        // 4, P4-ac-9; DGS 2026-10-12): a January graduate who picked Spring
        // was told to register in the wrong semester.
        el('p', { class: 'hint field-hint' }, 'A January graduation is the fall semester before it (the Graduate School calendar’s “Fall 2026 (January graduation)”); May is spring, and August is summer.'),
      );
    }

    // A sub-heading of the Milestones card (UI review, 2026-10-08: was an h2).
    card.append(el('h3', { class: 'mt' }, 'Approvals you already have'));
    card.append(
      // The two-roles sentence is the next card's opening (trim review 2026-09-18, P-16).
      el('p', { class: 'hint' }, 'Tick only what has actually been approved.'),
      // "coursework", not "plan of study" (DGS 2026-10-08) — the field keeps its name.
      attestation('My advisor approved my coursework (' + (student.program === 'mscse' ? '§3.2' : '§4.2') + ')', a.advisorApprovedPlan, (v, s) => (s.attestations.advisorApprovedPlan = v)),
    );
    // The Graduate School's extension of the time limit (policy review
    // 2026-10-04, P2-ac-6.2-app-7, P2-dh-3.14-3.20-27, P2-dh-10-10) — rare, so
    // behind a selector, open once a term is on file.
    card.append(
      rareFold(
        'time-extension',
        `Did the Graduate School extend your ${student.program === 'phd' ? 'eight' : 'five'}-year time limit?`,
        a.timeLimitExtendedThrough !== undefined,
        termPicker(
          'attest.timeLimitExtendedThrough',
          student.program === 'phd'
            ? 'The Graduate School extended my time limit — dissertation completion status or an eligibility extension (Academic Code §6.2.6.1; DGS Handbook §3.19) — through the end of:'
            : 'The Graduate School extended my time limit — an eligibility extension (DGS Handbook §10.3.5) — through the end of:',
          a.timeLimitExtendedThrough,
          ['fall', 'spring', 'summer'],
          (t) => update((s) => void (s.attestations.timeLimitExtendedThrough = t)),
        ),
      ),
    );
    // The Graduate School's approval of a dual-degree plan of study (DGS
    // Handbook §2.9; policy review 2026-10-04, P2-ac-1-3-2) — shown only to a
    // student who said they are in two programs at once.
    if (student.concurrentDegree === true || a.dualPlanApproved === true) {
      card.append(attestation('The Graduate School approved my dual-degree plan of study (DGS Handbook §2.9)', a.dualPlanApproved, (v, s) => (s.attestations.dualPlanApproved = v)));
    }
    // The DGS's answers that belong to no one course (policy review round 4;
    // DGS 2026-10-11: option (a) of P4-ac-2 and P4-phd-5) — each shown only
    // while it is the question, or once ticked: the examinations held before
    // an interruption of five years or more (Academic Code §5.5). Offered
    // while the engine has an examination from before the interruption to
    // release — since 2026-12-19 only a qualifier passed under the earlier
    // rules; the dated exams are not checked any more (policy review round 5;
    // DGS 2026-10-14). The tick "The DGS confirmed my Oral Candidacy Exam —
    // the coursework short at the exam" left with the exam's checking.
    if (examsTickOffered(report, student)) {
      card.append(attestation('The DGS and the Graduate School ruled that my examinations from before the interruption stand (Academic Code §5.5)', a.examsBeforeInterruptionStand, (v, s) => (s.attestations.examsBeforeInterruptionStand = v)));
    }
    // The courses of the student's own Notre Dame MSCSE from before an
    // interruption of five years or more inside it (red-team RT-271; DGS
    // 2026-12-11, question 10): they count either way; the tick ends the question.
    if (mscseInterruptionTickOffered(report, student)) {
      card.append(attestation('The DGS ruled that my Notre Dame MSCSE courses from before the interruption inside it stand (Academic Code §5.5)', a.mscseBeforeInterruptionStand, (v, s) => (s.attestations.mscseBeforeInterruptionStand = v)));
    }
    // §5.2 criterion 5 — the Graduate School's approval — recorded here once
    // the Grad Admin has processed the transfer (policy review 2026-10-03);
    // shown only while the record has transfer courses.
    if (classified.some((c) => c.entry.origin === 'transfer' && c.caps.includes('transfer'))) {
      // The tick covers the transfers the credit transfer request asks to submit
      // now; one decided later is still to submit (credit-transfer review
      // 2026-10-28, #31).
      card.append(
        attestation('The Graduate School approved my transfer credit and the Grad Admin recorded it (§5.2)', a.transferRecorded, (v, s) => {
          s.attestations.transferRecorded = v;
          if (v) {
            const covered = new Set(s.attestations.transferRecordedCourses ?? []);
            // Each item's key comes from its own record row (red-team RT-046).
            for (const t of requestItems(report, student, rules, classified).transfers) covered.add(t.key);
            s.attestations.transferRecordedCourses = [...covered];
          } else delete s.attestations.transferRecordedCourses;
        }),
      );
    }
    // Academic Code §3.8's semester maximum (2026-10-03): a semester over it —
    // or one already ticked — offers the overload tick, behind a selector that
    // is open once a tick is on file (an uncommon case, DGS 2026-10-03).
    const overloadTicked = student.creditOverloadTerms ?? [];
    const overloadTerms = new Map<number, Term>();
    for (const o of overMaxTerms(classified, student, normalizeEntryTerm(student.entryTerm).term)) overloadTerms.set(termIndex(o.term), o.term);
    for (const t of overloadTicked) overloadTerms.set(termIndex(t), t);
    if (overloadTerms.size > 0) {
      const ticks = [...overloadTerms.entries()]
        .sort((x, y) => x[0] - y[0])
        .map(([key, t]) =>
          attestation(`A credit overload was approved for me in ${termLabel(t)} (Academic Code §3.8)`, overloadTicked.some((o) => termIndex(o) === key), (v, s) => {
            const list = (s.creditOverloadTerms ?? []).filter((o) => termIndex(o) !== key);
            if (v) list.push(t);
            s.creditOverloadTerms = list.length > 0 ? list : undefined;
          }),
        );
      card.append(rareFold('overload', 'Was a credit overload approved for you?', overloadTicked.length > 0, ...ticks));
    }
    // The DGS's course approvals left this card on 2026-09-27: each is a tick
    // on the course it concerns, shown only where the sheet decides the
    // course case by case (the coursework table).
    if (student.program === 'phd') {
      // A NUMBER of semesters since 2026-10-03 (DGS: "DGS may give any number
      // of semesters as extensions"); the old tick box read as one.
      // Refused like every number box (red-team RT-155, 2026-12-10): 1.5 or -1
      // used to erase the extension and 25 to store 20, without a word. A
      // whole number of semesters, 0 to 20 — the bound a saved file is read
      // with; empty or 0 is no extension.
      const { input: extension, error: extensionError } = rangedNumber({
        key: 'attest.qualifier-extension-semesters',
        range: SEMESTER_COUNT_RANGE,
        value: a.qualifierExtensionSemesters === undefined ? (a.qualifierExtensionGranted ? '1' : '') : String(a.qualifierExtensionSemesters),
        allowEmpty: true,
        attrs: { step: '1', 'aria-label': 'Semesters by which the DGS extended my qualifier deadline (§4.4)' },
        commit: (n) =>
          update((s) => {
            s.attestations.qualifierExtensionSemesters = n === undefined || n === 0 ? undefined : n;
            s.attestations.qualifierExtensionGranted = undefined;
          }),
      }, refusedValues, toast);
      card.append(
        rareFold(
          'q-extension',
          'Did the DGS extend your qualifier deadline?',
          a.qualifierExtensionSemesters !== undefined || a.qualifierExtensionGranted === true,
          el('label', { class: 'attest attest-number' }, 'The DGS extended my qualifier deadline (§4.4) by this many semesters: ', extension),
          extensionError,
        ),
      );
      // The qualifier rule changed several times in four years (DGS
      // 2026-09-21): from the third year on, a student may attest that they
      // passed the examination under the requirements in force at the time.
      // Hidden before then — a ticked box on an earlier record is ignored by
      // the engine, which says so in a warning. The years count on the
      // qualifier clock: from the transfer after a move from the MSCSE
      // (red-team RT-261, Q22; DGS 2026-12-11).
      if (qualifierPriorRulesEligible(qualifierClockStart(student), todayIso()) || a.qualifierPassedUnderPriorRules) {
        card.append(
          rareFold(
            'prior-rules',
            'Passed the qualifying examination under the earlier requirements?',
            a.qualifierPassedUnderPriorRules === true,
            attestation('I passed the qualifying examination under the earlier requirements (§4.4, third year or later)', a.qualifierPassedUnderPriorRules, (v, s) => (s.attestations.qualifierPassedUnderPriorRules = v)),
          ),
        );
      }
    }
    return card;
  }

  function attestation(label: string, checked: boolean | undefined, set: (v: boolean, s: Student) => void): HTMLElement {
    const cb = el('input', {
      type: 'checkbox',
      'data-key': `attest.${label.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}`,
      onchange: (e) => update((s) => set((e.target as HTMLInputElement).checked, s)),
    });
    cb.checked = checked === true;
    return el('label', { class: 'attest' }, cb, ` ${label}`);
  }

  /** A date box (red-team RT-130, RT-131, 2026-12-10). Browsers fire change
   * while a date is typed part by part, at every valid date on the way —
   * typing 06/01/2027 passes 0002-06-01 — and a page rebuilt under the caret
   * sent the next digits into the wrong part, so a date nobody typed was
   * stored. A change typed into the focused box changes the record and waits
   * (update's `deferRender`): the page is drawn, and the record saved, when
   * the box is left or Enter is pressed. A date picked from the calendar, or
   * set by a change the box did not type, is drawn at once. Safari's engine
   * fires no change while a date is typed, only when the box is left — that
   * change is drawn a moment later, like any box left with Tab; Enter commits
   * the box's value in every browser. `commit` turns the box's value into the
   * change.
   *
   * A box that holds no date — an impossible one (06/31) or one typed only in
   * part — is refused, never read as emptied (red-team RT-298, 2026-12-10):
   * the browser reports it as an empty value with `validity.badInput`, and
   * one arrow key on a stored date deleted it. The record keeps its date and
   * the box says so in an error line under it (the number boxes' pattern,
   * RT-148), until the box holds a date again or is emptied; the next rebuild
   * shows the date on file. Moving from an impossible date to an empty box
   * fires no change, nor does typing an impossible date into an empty box, so
   * leaving the box checks both.
   *
   * A year of more than four digits is refused the same way (red-team RT-301,
   * 2026-12-10): with no `max` — simulation mode, the probation letter's box —
   * a browser takes up to six, which no deadline is counted from ("Fall NaN")
   * and a saved file is refused for. That text can be put back into a box, so
   * it is kept for the next rebuild in `refusedValues`, as a refused number's
   * is. The box comes with its error line, which the caller places. */
  function dateBox(attrs: Record<string, string>, commit: (value: string) => (s: Student) => void): { input: HTMLInputElement; error: HTMLElement } {
    let typed = false; // a key was pressed in the box since the pointer last touched it
    // Whether focus is in the box, from its own focus and blur: Chrome fires
    // the change as the caret moves on to the next part, a moment when the
    // document reports no focused element at all, so document.activeElement
    // cannot say it (red-team RT-131, measured 2026-12-10).
    let inBox = false;
    // The date the record holds for this box, as far as the box knows: its
    // value when built, then each value it commits (RT-298).
    let committed = attrs['value'] ?? '';
    const describedBy = attrs['aria-describedby'];
    const key = attrs['data-key'] ?? 'date';
    const error = errorLine(`${key.replace(/[^\w-]+/g, '-')}-error`);
    const kept = refusedValues.get(key); // a long year refused before this rebuild (RT-301)
    let refusedWith: string | undefined;
    const show = (message: string, heard: boolean): void => {
      markInvalid(input, error, message, describedBy);
      if (heard && refusedWith !== message) toast(message); // heard once, not at every key
      refusedWith = message;
    };
    /** Why the record cannot take what the box holds, if it cannot. A box's
     * value is a real date or empty, so one a saved file could not hold has a
     * year of more than four digits — or one before 100, which Firefox makes
     * of a year typed past four digits (0004 from 202704). */
    const refusal = (): string | undefined => {
      if (input.validity.badInput) return notADateRefusal(committed);
      if (input.value === '' || isIsoDate(input.value)) return undefined;
      return /^\d{5,}-/.test(input.value) ? longYearRefusal(committed) : earlyYearRefusal(committed);
    };
    const refuse = (message: string): void => {
      if (input.validity.badInput) refusedValues.delete(key); // nothing a box can be given back
      else refusedValues.set(key, { text: input.value, message });
      show(message, true);
    };
    const accept = (): void => {
      refusedValues.delete(key);
      if (refusedWith === undefined) return;
      refusedWith = undefined;
      clearInvalid(input, error, describedBy);
      // A box marked for another reason (a date after today, U12) stays marked.
      if (attrs['aria-invalid'] !== undefined) input.setAttribute('aria-invalid', attrs['aria-invalid']);
    };
    const input: HTMLInputElement = el('input', {
      ...attrs,
      ...(kept ? { value: kept.text } : {}),
      type: 'date',
      onkeydown: (e) => {
        const k = (e as KeyboardEvent).key;
        if (!e.isTrusted) return;
        if (k === 'Enter') {
          const no = refusal();
          if (no !== undefined) return refuse(no);
          // The value as typed, whether or not the browser has fired change.
          if (waitingForBlur || input.value !== committed) {
            accept();
            committed = input.value;
            update(commit(input.value));
          }
          return;
        }
        if (!['Tab', 'Escape', 'Shift', 'Control', 'Alt', 'Meta'].includes(k)) typed = true;
      },
      onpointerdown: () => void (typed = false),
      onchange: () => {
        const no = refusal();
        if (no !== undefined) return refuse(no); // NOT written to the record
        accept();
        committed = input.value;
        const change = commit(input.value);
        if (typed && inBox) update(change, { deferRender: true });
        else update(change);
      },
      onfocus: () => void (inBox = true),
      onblur: () => {
        inBox = typed = false;
        const no = refusal();
        if (no !== undefined) refuse(no);
        else {
          accept();
          // Emptied after an impossible date: no change fired for it.
          if (input.value === '' && committed !== '') {
            committed = '';
            update(commit(''));
          }
        }
        if (waitingForBlur) scheduleRender();
      },
    });
    if (kept) show(kept.message, false);
    return { input, error };
  }

  /** A milestone date box with its deadline beside it (DGS 2026-10-04): the
   * label on its own line, then the box and the deadline side by side, so
   * every deadline starts at the same place (a wrapping <label> pushed each
   * one past its own label's width). The label names the box through `for`;
   * the deadline is tied to it by aria-describedby, so the box's accessible
   * name stays the label. */
  function datedField(label: string, key: MilestoneDateKey, deadline: MilestoneDeadline | undefined): HTMLElement {
    const value = (student.milestones[key] as string | undefined) ?? '';
    const inputId = `milestone-${key}`;
    const noteId = `deadline-${key}`;
    const note = deadlineNote(deadline, noteId);
    // A date that has not happened yet (blue-team review 2026-10-17, U12): the
    // engine reads every milestone date as "done", so a scheduled exam typed
    // in flips its row to Met. Outside simulation mode the picker stops at
    // today (`max`), and a stored later date — typed past the picker, or
    // loaded from a file — gets an error-style line under the box, derived
    // from the record at render time (no refusal map, no engine change). The
    // date is still saved: the student's word, with a warning — the call made
    // for a final grade dated after today (DGS 2026-09-13). In the mode no
    // max and no line: a plan is forward-looking, and the engine's today is
    // the semester's first day there (2026-10-09). Not an errorLine (its
    // role=alert would be announced again at every re-render); the line
    // describes the box through aria-describedby instead.
    const afterToday = !simulation && value > realTodayIso; // ISO dates compare as text
    const afterId = `after-today-${key}`;
    const describedBy = [afterToday ? afterId : '', note ? noteId : ''].filter((id) => id !== '').join(' ');
    const { input, error } = dateBox(
      {
        id: inputId,
        value,
        'data-key': `milestone.${key}`,
        ...(simulation ? {} : { max: realTodayIso }),
        ...(afterToday ? { 'aria-invalid': 'true' } : {}),
        ...(describedBy ? { 'aria-describedby': describedBy } : {}),
      },
      (v) => (s) => void ((s.milestones as Record<string, string | undefined>)[key] = v || undefined),
    );
    return el(
      'div',
      { class: 'field dated' },
      el('label', { class: 'label', for: inputId }, label),
      input,
      note,
      afterToday ? el('p', { class: 'field-error after-today', id: afterId }, `${label} is dated after today — the page counts it as done. Enter it once it has happened, or use Simulate a future semester to plan it.`) : null,
      error,
    );
  }

  // ---------- save / load ----------

  /** "Send summary to advisor" (DGS 2026-09-15): the dialog with the
   * advisor summary. Rendered at the end of the report since the trim review
   * (2026-09-18, P-72); it was the third button of the storage card. */
  // The term the qualifying exam's clocks count from when it is not the entry
  // term: a Ph.D. transfer from the unfinished MSCSE (as audit.ts reads it).
  function qualifierTransferTerm(): string | undefined {
    const b = student.background;
    if (student.program !== 'phd' || b?.graduate !== 'nd-mscse-transfer' || b.transferredTerm === undefined) return undefined;
    const entry = normalizeEntryTerm(student.entryTerm).term;
    return compareTerm(b.transferredTerm, entry) > 0 ? termLabel(normalizeEntryTerm(b.transferredTerm).term) : undefined;
  }

  function advisorSummaryButton(key = 'save.copy'): HTMLElement {
    // In simulation mode the summary is not sent (D7): inactive with its reason.
    if (simulation) return inactiveButton({ class: 'btn', 'data-key': key }, simulationSendNote('the summary to your advisor'), toast, 'Send summary to advisor');
    if (resultsWait !== undefined) return inactiveButton({ class: 'btn', 'data-key': key }, resultsWait, toast, 'Send summary to advisor');
    return el(
      'button',
      {
        class: 'btn',
        'data-key': key,
        onclick: async () => {
          if (refusedAsNewDay()) return; // RT-013
          // The summary's builder loads at this click, not with the page
          // (efficiency round, 2026-10-26): ~20 KB nobody needs until now —
          // and since 2026-12-24 the copy window with it.
          const loaded = await loadAtClick(() => Promise.all([import('./advisor-summary.ts'), import('./copy-dialog.ts')]), (replaced) => cannotLoad('summary', replaced)); // RT-161
          if (loaded === undefined) return;
          // As a request's email is: a change the click itself made, as it left
          // a box, is drawn first — the summary paired the new record with the
          // results from before it, an overdue item missing (review 2026-12-24).
          if (renderPending()) draw();
          if (simulation || shown === undefined) return;
          const { report, classified, pending } = shown;
          const [{ FILL_IN_STEP, advisorSummary, reviewForSummary, unofficialTranscriptNote }, { copyDialog }] = loaded;
          const advisors = [student.milestones.advisorName, student.milestones.advisorName2].filter((n): n is string => typeof n === 'string' && n !== ''); // text only (RT-181)
          // The credit transfer request's list (P3-emails-1), with the part
          // of a course that transfers when a cap cut the rest (DGS 2026-10-27).
          // Read with the render's own classification, dated (credit-transfer
          // review 2026-10-28, #53: a lapsed Incomplete was listed).
          const toProcess = advisorTransferList(requestItems(report, student, rules, classified));
          // The review request's courses, as the review card and Next steps
          // list them (red-team RT-185).
          const review = reviewForSummary(pending, student, report);
          const built = advisorSummary(report, {
            todayIso: todayIso(),
            printedIso: realTodayIso,
            entryTerm: termLabel(student.entryTerm),
            priorStudy: priorStudyLabel(student),
            gpa: student.gpa,
            advisors,
            history: programHistory(student),
            unofficialNote: unofficialTranscriptNote(student.courses, 'advisor', deciderTitle(student.program)),
            transfers: { ...toProcess, firstSemesterDone: firstSemesterComplete(student, normalizeEntryTerm(student.entryTerm).term, todayIso()).done },
            review,
            qualifierFrom: qualifierTransferTerm(),
            stamp: checkedWithLine(stamp),
            sources: sourcesLine(student),
            notImported: missingForSummary(transcriptsState(student)),
          });
          void copyDialog({
            what: 'Summary for your advisor',
            recipient: {
              role: advisors.length > 1 ? 'Your advisors' : 'Your advisor',
              name: advisors.length > 0 ? advisors.join(' and ') : 'name not entered under Milestones',
              // Two advisors: two addresses, in the plural possessive (red-team RT-192).
              ...(advisors.length > 1 ? { addressPhrase: 'your advisors’ email addresses' } : {}),
            },
            subject: built.subject,
            text: built.text,
            html: built.html,
            steps: [{ text: FILL_IN_STEP }],
            attachTranscripts: false, // no attach step (red-team RT-191)
            returnFocusKey: key,
          });
        },
      },
      'Send summary to advisor',
    );
  }

  function saveCard(report: ReturnType<typeof audit>): HTMLElement {
    const fileInput = el('input', { type: 'file', accept: '.json,application/json', class: 'hidden', 'aria-label': 'Saved file', 'data-key': 'save.fileinput' }); // (P-62); the tools row's "Load a file" opens it too
    fileInput.addEventListener('change', async () => {
      const file = (fileInput as HTMLInputElement).files?.[0];
      if (!file) return;
      try {
        const refusals: Refusal[] = [];
        const raw = parseSavedFile(await file.text()); // not JSON: the loader's sentence (RT-181)
        // Where the file goes (D3, routeLoadedFile — pure, tested): outside
        // the mode a record replaces the record and a SIMULATION file enters
        // the mode with its semester, the real record untouched; inside the
        // mode any file loads into the simulation, never into the real
        // record (D2). validateStudent's errors are thrown from inside it —
        // and so is the refusal of a simulation file while a transcript
        // preview or scan is open (review fix 2026-10-09): the same guard the
        // Simulate button has, since the preview's Add would otherwise file
        // the real transcript's rows into the plan and Exit would drop them.
        const cleanup: LoadCleanup = {};
        if (refusedAsStale()) return; // RT-158
        const route = routeLoadedFile(raw, { student, simulation, realStudent, previewOpen: ndPreviewOpen() || importsBusy() }, currentIso, refusals, cleanup);
        cancelUndo();
        if (route.outcome === 'entered') keepRecordRefusals(); // RT-303: the record's, put back at Exit
        if (route.outcome === 'record') openingNotes = []; // RT-180: they spoke of the record replaced
        refusedValues.clear(); // this file's own refusals replace the page's
        pendingSeasons.clear();
        lastEntry = undefined; // the loaded record is another starting point (U11)
        courseDraft = undefined; // and so is its course form (RT-153)
        const previous = { student, simulation, realStudent };
        const previousSimulation = simulation;
        ({ student, simulation, realStudent } = route);
        try {
          render(); // render BEFORE persisting, so a file that crashes rendering is never saved
        } catch (renderErr) {
          ({ student, simulation, realStudent } = previous);
          render();
          throw renderErr;
        }
        abandonReads(); // a transcript still being read was for the record this file replaced (RT-114)
        persist();
        // A number the file carried that the app would not keep goes back into
        // its own field, refused, rather than disappearing (R1, 2026-09-18).
        if (refusals.length > 0) {
          applyRefusals(refusedValues, refusals);
          render();
        }
        // "File", as the buttons say (trim review 2026-09-18, P-62).
        // A simulation file loaded inside the mode brings its semester: the
        // toast names it when it differs from the one the page was in.
        const movedTo = simulation && previousSimulation && compareTerm(previousSimulation.term, simulation.term) !== 0 ? simulation.term : undefined;
        // A record file replaces the record on this device at once. When that
        // record held entries, the toast says what went and carries Undo for
        // 20 s — the one action that can drop a semester's entries asked
        // nothing before, while removing one course had an Undo (blue-team
        // review 2026-10-17, U23; Undo in the toast rather than a confirm
        // dialog, DGS 2026-09-05). `previous` is the whole triple, so Undo
        // puts back exactly what was on the page. A file loaded over an empty
        // record, or into the simulation, replaces nothing worth undoing.
        const replaced = route.outcome === 'record' && recordHoldsEntries(previous.student) ? previous : undefined;
        const loaded =
          route.outcome === 'entered' && simulation
            ? `Simulation file loaded — simulation mode is on for ${termLabel(simulation.term)}; your record is untouched.`
            : route.outcome === 'into-simulation'
              ? movedTo
                ? `Simulation file loaded into the simulation — now pretending it is ${termLabel(movedTo)}; your record is untouched.`
                : `File loaded into the simulation — your record is untouched.`
              : loadedRecordToast(raw, student, replaced?.student); // the day the file was saved and its courses (U24), what it replaced (U23)
        const message = refusals.length > 0 ? `${loaded} ${refusals.map((r) => r.message).join(' ')}` : loaded;
        if (replaced) {
          toastWithAction(
            message,
            'Undo',
            () => {
              ({ student, simulation, realStudent } = replaced);
              // Every Undo made on the file goes with it: a course removed from
              // it would otherwise be spliced into the record put back (red-team
              // RT-150, 2026-12-10). This toast's own Undo is already gone.
              cancelUndo();
              lastEntry = undefined; // the record put back is another starting point (U11)
              refusedValues.clear(); // the file's refused numbers go with the file
              pendingSeasons.clear();
              persist();
              render(); // not update(): putting a record back finishes no step (next-step.ts)
            },
            { ttlMs: 20000, focusKey: 'tools.load' },
          );
        } else toast(message);
        if (cleanup.exampleRowsRemoved) notice(exampleRowsRemovedNote(cleanup.exampleRowsRemoved));
        if (route.outcome === 'entered' && simulation) {
          setFocusAfterRender('simulation.term');
          render();
          srStatus.textContent = `Simulation mode on: this page is pretending it is ${termLabel(simulation.term)}. Nothing here is your record.`;
        }
      } catch (err) {
        // Only the loader's own sentences reach the student (red-team RT-181,
        // 2026-12-10): anything else — a value the checks missed, breaking the
        // render — is said plainly and kept for the console, never as the
        // exception's own words ("r.trim is not a function").
        // A transcript still being read has no preview yet to add or cancel (RT-129).
        if (err instanceof FileRefusal) toast(err.message === SIMULATION_FILE_PREVIEW_NOTE && readingTranscript() ? SIMULATION_FILE_READING_NOTE : err.message);
        else {
          console.error(err);
          toast('That file could not be read.');
        }
      }
    });
    return el(
      'section',
      { class: 'card save-card' },
      // "record", the page's word for what localStorage holds (R7; trim review
      // 2026-09-18, P-56) — not while the browser refuses to store it (RT-164).
      el('h2', { 'data-key': 'save.heading' }, storageFailed ? 'This browser is not saving your record' : 'Your record stays in this browser'),
      el(
        'p',
        { class: 'hint' },
        // The privacy statement belongs where the file controls are, not only
        // in the footer (B9, 2026-09-18). The GitHub/Google Sheets sentence
        // (W-P1) stays in the footer and the notice Details; here only the
        // claim and the instruction (trim review 2026-09-18, P-8; "import"
        // for what the student does, P-53).
        // The browser may clear it (red-team RT-183; DGS 2026-12-11, question
        // 9: option 2) — a browser set to clear site data, or one that removes
        // a site's storage after days without a visit — so Save to a file is
        // how to be sure of keeping it. No browser or number of days is named.
        'Everything you enter, transcript PDFs included, stays in this browser until you reset it or your browser clears its saved data. Save it to a file to be sure of keeping it, or to move to another device.',
      ),
      // The other side of "it stays in this browser" (interface review R7,
      // 2026-09-18): on a lab or library machine the record has no expiry, so
      // the next person to open this page sees it. The page framed browser
      // storage purely as a benefit.
      el(
        'p',
        { class: 'hint warn' },
        // Both R7 facts in fewer words (trim review 2026-09-18, P-36). Not
        // "it never expires" (RT-183, Q9: the browser may clear it): what
        // matters here is that closing the page does not.
        'On a shared or public computer, clear your record before you walk away — closing the page does not remove it, and the next person on this machine would see it.',
      ),
      el(
        'div',
        { class: 'save-buttons' },
        el('button', { class: 'btn primary', 'data-key': 'save.file', onclick: saveActiveToFile }, 'Save to a file'),
        el('button', { class: 'btn', 'data-key': 'save.load', onclick: () => (fileInput as HTMLInputElement).click() }, 'Load a file'),
        printButton('save.print'),
        // Reset beside Print (DGS 2026-09-22) — the card whose sentence tells a
        // student on a shared machine to clear the record holds the button.
        // Also here (DGS 2026-09-23), with its own key so focus returns to
        // the right one of the two buttons.
        advisorSummaryButton('save.summary'),
        resetButton('save.reset'),
      ),
      fileInput,
    );
  }

  // ---------- simulation mode (DGS 2026-10-09; src/ui/simulation.ts) ----------

  /** The mode on the document: `html.simulation` (the top rule, the strip,
   * the print treatment — style-app.css) and the tab title naming the semester.
   * Called by every render, so a semester change reaches the title too. */
  const baseTitle = document.title;
  function markSimulationMode(): void {
    document.documentElement.classList.toggle('simulation', simulation !== undefined);
    document.title = simulation ? `Simulating ${termLabel(simulation.term)} — ${baseTitle}` : baseTitle;
  }

  /** The "Simulation" chip — after the program name in the masthead, beside
   * the report headline and in each request card (everywhere since the review
   * fix of 2026-10-09; it was the frame's alone). Null outside the mode. */
  function simulationChip(): HTMLElement | null {
    return simulation ? el('span', { class: 'chip-start chip-simulation' }, 'Simulation') : null;
  }

  /** "Save to a file" — the record's file outside the mode, the simulation's
   * (D3: the note first, the semester, then the planning copy) inside it. */
  function saveActiveToFile(): void {
    if (refusedAsNewDay()) return; // RT-013
    // The stamp and every row's verdict as the page shows them now (item 8):
    // `npm run reproduce` re-runs the file and compares.
    const auditDate = todayIso();
    // In the mode, the plan as the report audits it (Q24: simulatedPlan).
    const saved = savedStamp(stamp, auditDate, check(simulation ? simulatedPlan(student, auditDate).student : student).requirements);
    if (simulation) downloadJson(simulationFileName(student.program, simulation.term), simulationFilePayload(student, simulation.term, new Date().toISOString(), saved));
    else exportFile(student, realTodayIso, saved); // the file is named for the day (U24)
  }

  /** A file a button loads at its click could not load (red-team RT-161):
   * said, with a way to reload — a toast that stays a while, as an Undo does. */
  function cannotLoad(action: 'print' | 'summary' | 'request', replaced: boolean): void {
    // A browser that is not storing the record (RT-164) would lose it at a
    // reload: the file first (review 2026-12-24).
    if (storageFailed) toastWithAction(clickLoadMessage(action, replaced, false), 'Save to a file', saveActiveToFile, { ttlMs: 20000 });
    else toastWithAction(clickLoadMessage(action, replaced), 'Reload the page', () => location.reload(), { ttlMs: 20000 });
  }

  /** Print, in the tools row and the storage card: inactive while the list of
   * missing transcripts stands where the results would (DGS 2026-12-27). */
  function printButton(key: string): HTMLElement {
    if (resultsWait !== undefined) return inactiveButton({ class: 'btn', 'data-key': key }, resultsWait, toast, 'Print');
    return el('button', { class: 'btn', 'data-key': key, title: PRINT_TITLE, onclick: () => void printResults() }, 'Print');
  }

  /** "Print" (DGS 2026-11-22): the results as a web page, downloaded —
   * results-page.ts. Copied from the page as it is at the click, so the file
   * reads what the student sees; the date is the real one even in the mode
   * (D5), and a plan says it is one first (D10). */
  async function printResults(): Promise<void> {
    if (refusedAsNewDay()) return; // RT-013
    const loaded = await loadAtClick(() => Promise.all([import('./results-page.ts'), import('./advisor-summary.ts')]), (replaced) => cannotLoad('print', replaced)); // RT-161
    if (loaded === undefined) return;
    if (renderPending()) draw(); // the page as it stands, with a change the click itself made (review 2026-12-24)
    if (shown === undefined) return;
    const { report } = shown;
    const [{ downloadResultsPage, resultsFileName }, { standingSentence }] = loaded;
    const on = formatYmdLong(realTodayIso) ?? realTodayIso;
    const sources = sourcesLine(student);
    const name = await downloadResultsPage(
      document,
      {
        title: `${SOFTWARE_NAME} — results, ${on}`,
        heading: `${TOOL_NAME} — your results`,
        ...(simulation ? { simulation: `SIMULATION — not your real record. Saved on ${on}; the current semester in this simulation is ${termLabel(simulation.term)}.` } : {}),
        // No grade in the file — not even the GPA (DGS 2026-11-22: "to ensure those HTML files do not show sensitive data like grades").
        standing: labelCitations(standingSentence(report, { entryTerm: termLabel(student.entryTerm), priorStudy: priorStudyLabel(student), withoutGpa: true })), // "CSE Handbook §4", as the page names it
        earlier: [programHistory(student).earlier, sources].filter((x): x is string => !!x).join(' '),
        // With the semester the page counts from; a plan's own is in its line above.
        checked: decisionWording(student.program, `Checked on ${on}${simulation ? '' : ` (current semester: ${termLabel(termOfDate(todayIso()))})`} — not an official audit; the DGS decides eligibility, the Grad Admin processes it.`),
        stamp: checkedWithLine(stamp),
        coursesHeading: 'Your courses',
        footer: 'Made in your browser from your record — nothing was sent anywhere. Your grades and GPA are left out, so you can share this page with your advisor.',
      },
      resultsFileName(student.program, realTodayIso, simulation?.term),
    );
    toast(`Your results are downloading as ${name} — open it in any browser to read it, print it or keep it.`);
  }

  /** The way in. Inactive while a transcript preview is open: the preview's
   * rows belong to the real record, and the mode must start from a settled one. */
  function simulateButton(key: string): HTMLElement {
    if (ndPreviewOpen() || importsBusy()) return inactiveButton({ class: 'btn', 'data-key': key }, busyNote(), toast, 'Simulate a future semester');
    return el('button', { class: 'btn', 'data-key': key, onclick: enterSimulation }, 'Simulate a future semester');
  }

  function exitSimulationButton(key: string): HTMLElement {
    return el('button', { class: 'btn', 'data-key': key, onclick: () => void exitSimulation(key) }, 'Exit simulation mode');
  }

  /** Reset — or, in the mode, a fresh copy of the real record (D6): the
   * real record is never cleared from inside the simulation. */
  function resetButton(key: string): HTMLElement {
    if (simulation) return el('button', { class: 'btn', 'data-key': key, onclick: () => void restartSimulation(key) }, 'Start the simulation over from my record');
    return el('button', { class: 'btn', 'data-key': key, onclick: resetAll }, 'Reset');
  }

  /** Enter the mode: the record stays as it is (in memory and in its own
   * storage key); a deep copy of it becomes the page's record, dated to the
   * next fall or spring (defaultSimulationTerm). */
  function enterSimulation(): void {
    if (simulation || ndPreviewOpen() || importsBusy()) return;
    if (refusedAsStale()) return; // RT-158
    cancelUndo(); // an Undo would splice real rows into the copy
    keepRecordRefusals(); // RT-303: put back at Exit
    refusedValues.clear();
    pendingSeasons.clear(); // a semester picked before its year belongs to the record it was picked on (RT-146)
    lastEntry = undefined; // a plan's courses start from the simulated semester, not the last real entry (U11)
    courseDraft = undefined; // RT-153
    realStudent = student;
    abandonReads(); // a transcript still being read is the real record's (RT-114)
    const term = defaultSimulationTerm(currentIso);
    simulation = { term, student: JSON.parse(JSON.stringify(student)) as Student };
    student = simulation.student;
    noteStored(saveSimulation(simulation));
    rememberStored();
    setFocusAfterRender('simulation.term');
    render();
    // After render(), which announces a changed headline itself: the mode is
    // the news here.
    srStatus.textContent = `Simulation mode on: this page is pretending it is ${termLabel(term)}. Nothing here is your record.`;
  }

  /** The semester picker's change. The page is rendered BEFORE the semester
   * is saved — as the file path does — so a semester that crashes rendering
   * is never stored and re-thrown on every reload (review fix 2026-10-09):
   * the previous semester comes back, and the error reaches the console. */
  function setSimulationTerm(term: Term): void {
    if (!simulation) return;
    const previous = simulation.term;
    simulation.term = term;
    try {
      render();
    } catch (err) {
      simulation.term = previous;
      render();
      throw err;
    }
    persist();
    srStatus.textContent = `Simulated current semester: ${termLabel(term)}. Report updated.`;
  }

  /** Leave the mode, after saying what goes: the planning copy is discarded
   * and the real record comes back from memory — it is never re-saved, since
   * nothing in the mode could have changed it. With no real record on this
   * device (the page was reloaded with only a simulation stored, and nothing
   * was ever saved outside it), the opening dialog returns as after Reset. */
  async function exitSimulation(returnFocusKey: string): Promise<void> {
    if (!simulation) return;
    const term = simulation.term;
    const changes = countChangesSince(realStudent ?? emptyStudent(ndYear), student);
    const ok = await confirmDialog({
      title: 'Exit simulation mode?',
      body: [
        `This discards the simulation: ${changesSentence(changes, term)}. Save it to a file first if you want to keep the plan.`,
        'Your record comes back exactly as it was when you entered.',
      ],
      confirmLabel: 'Exit and discard the simulation',
      cancelLabel: 'Stay in the simulation',
      returnFocusKey,
    });
    if (!ok || refusedAsStale()) return; // RT-158
    cancelUndo();
    refusedValues.clear();
    pendingSeasons.clear(); // a semester picked before its year belongs to the record it was picked on (RT-146)
    lastEntry = undefined; // the plan's last entry is not the record's (U11)
    courseDraft = undefined; // RT-153
    resetPriorImports();
    resetNdImport();
    simulation = undefined;
    clearSimulation();
    rememberStored();
    // "Simulation mode is still on" no longer holds (RT-180).
    openingNotes = openingNotes.filter((n) => !n.simulation);
    // The record's refused values back in their boxes, and its sentences the
    // page has not said yet — the record's, when the page opened in the mode
    // (RT-303). The next change saves the record without them (R1 (b)).
    const unsaid = recordNotesUnsaid;
    if (realStudent) {
      student = realStudent;
      for (const [key, refused] of recordRefused) refusedValues.set(key, refused);
      if (unsaid.length > 0) openingNotes = [...openingNotes, ...unsaid.map((text) => ({ text }))];
    }
    recordRefused.clear();
    recordNotesUnsaid = [];
    if (realStudent) {
      setFocusAfterRender('tools.simulate');
      render();
    } else {
      student = emptyStudent(ndYear);
      render();
      openOpeningDialog(undefined);
    }
    srStatus.textContent = realStudent && unsaid.length > 0 ? `Simulation mode off. This is your record again. ${openingNotesSaid(unsaid.map((text) => ({ text })))}` : 'Simulation mode off. This is your record again.';
  }

  /** On entering the mode, the record's refused values — a GPA a saved
   * record carried that the page would not keep, shown back in its box — are
   * kept for Exit, which brings the record back as it was (RT-303). */
  function keepRecordRefusals(): void {
    recordRefused.clear();
    for (const [key, refused] of refusedValues) recordRefused.set(key, refused);
    recordNotesUnsaid = []; // the page that showed the record has said them
  }

  /** Start over inside the mode: a fresh copy of the real record, the same
   * simulated semester (D6). */
  async function restartSimulation(returnFocusKey: string): Promise<void> {
    if (!simulation) return;
    const ok = await confirmDialog({
      title: 'Start the simulation over?',
      body: [`This discards the simulation (${changesSentence(countChangesSince(realStudent ?? emptyStudent(ndYear), student), simulation.term)}) and starts again from a fresh copy of your record, still pretending it is ${termLabel(simulation.term)}.`],
      confirmLabel: 'Start over from my record',
      cancelLabel: 'Keep the simulation',
      returnFocusKey,
    });
    if (!ok || refusedAsStale()) return; // RT-158
    cancelUndo();
    refusedValues.clear();
    pendingSeasons.clear(); // a semester picked before its year belongs to the record it was picked on (RT-146)
    resetPriorImports();
    resetNdImport();
    simulation.student = JSON.parse(JSON.stringify(realStudent ?? emptyStudent(ndYear))) as Student;
    student = simulation.student;
    noteStored(saveSimulation(simulation));
    rememberStored();
    render();
    if (!realStudent) openOpeningDialog(undefined); // no record to copy: the degree is chosen as after Reset
    srStatus.textContent = `Simulation started over from your record; still pretending it is ${termLabel(simulation.term)}.`;
  }

  /** The banner (D9): first in <main>, navy, the semester named in its lead;
   * the semester picker, Exit, Save to a file, and the explanation behind a
   * selector. Null outside the mode. */
  /** What a page left open past midnight says (red-team RT-013). */
  function newDayBanner(): HTMLElement {
    return el(
      'section',
      { class: 'card stale-banner new-day-banner', role: 'alert' },
      el('p', {}, el('strong', {}, `This page was opened on ${formatYmdLong(realTodayIso) ?? realTodayIso}.`), ' It is now a new day at Notre Dame, and the self-check still reads the day it was opened. Reload the page to check your record against today’s date — your record stays in this browser.'),
      el('button', { class: 'btn primary', 'data-key': 'newday.reload', onclick: () => window.location.reload() }, 'Reload this page'),
    );
  }

  /** What the full page says while the browser does not store the record
   * (RT-164) — the embedded page's storage note is its model. */
  function storageBanner(): HTMLElement {
    return el(
      'p',
      { class: 'banner storage-failed', role: 'note', 'data-key': 'storage.failed' },
      el('strong', {}, 'This browser is not saving your record.'),
      ' Your entries will not be here when you come back. Use ',
      el('strong', {}, '“Save to a file”'),
      ' before you close this page.',
    );
  }

  /** The record set aside because this page could not read it (RT-179). */
  function setAsideBanner(raw: string): HTMLElement {
    return el(
      'section',
      { class: 'card set-aside-banner', role: 'note', 'data-key': 'setAside.banner' },
      el('p', {}, el('strong', {}, 'The record saved in this browser could not be read,'), ' so this page started without it. It is kept aside, not deleted.'),
      el(
        'div',
        { class: 'set-aside-actions' },
        el('button', { class: 'btn', 'data-key': 'setAside.save', onclick: () => downloadText('cse-degree-audit-unreadable-record.json', raw) }, 'Save it to a file'),
        el(
          'button',
          {
            class: 'btn',
            'data-key': 'setAside.delete',
            onclick: () => {
              if (!window.confirm('Delete the record that could not be read? It cannot be recovered.')) return;
              clearSetAside();
              setAside = null;
              render();
            },
          },
          'Delete it',
        ),
      ),
    );
  }

  /** The note the page opens with (red-team RT-180, RT-303): every message
   * opening the page had, together, until the student dismisses it. Not a
   * live region — render() rebuilds it at every change, and a region rebuilt
   * is announced again; it is said once, through srStatus, when the opening
   * notice closes or Exit brings the record back. */
  function openingNotesCard(): HTMLElement {
    return el(
      'section',
      { class: 'card opening-notes', 'aria-labelledby': 'opening-notes-lead', 'data-key': 'openingNotes.card' },
      el('p', { class: 'opening-notes-lead', id: 'opening-notes-lead' }, el('strong', {}, 'When this page opened:')),
      el('ul', {}, ...openingNotes.map((n) => el('li', {}, n.text))),
      el(
        'button',
        {
          class: 'btn',
          'data-key': 'openingNotes.dismiss',
          'aria-label': 'Dismiss this message',
          onclick: (e: Event) => {
            // Focus goes on to what followed the note, not to the page's start.
            const card = (e.currentTarget as HTMLElement).closest('.opening-notes');
            const next = card ? keyedControlAfter(card) : undefined;
            openingNotes = [];
            if (next !== undefined) setFocusAfterRender(next);
            render();
          },
        },
        'Dismiss',
      ),
    );
  }

  /** What a page whose record was changed in another tab says (RT-158). */
  function staleBanner(): HTMLElement {
    return el(
      'section',
      { class: 'card stale-banner', role: 'alert' },
      el('p', {}, el('strong', {}, 'This page is out of date.'), ' Your record was changed in another tab or window of this browser, so this page shows an older copy and saves nothing more. Reload it to see your record as it is now.'),
      el('button', { class: 'btn primary', 'data-key': 'stale.reload', onclick: () => window.location.reload() }, 'Reload this page'),
    );
  }

  function simulationBanner(setAside: number): HTMLElement | null {
    if (!simulation) return null;
    const term = simulation.term;
    const select = el('select', {
      'data-key': 'simulation.term',
      id: 'simulation-term',
      onchange: (e) => {
        const picked = parseSimulationTermCode((e.target as HTMLSelectElement).value);
        if (picked) setSimulationTerm(picked);
      },
    });
    for (const t of simulationTerms(currentIso)) select.append(option(simulationTermCode(t), termLabel(t), compareTerm(t, term) === 0));
    return el(
      'section',
      { class: 'card simulation-banner', role: 'note', 'aria-labelledby': 'simulation-lead' },
      el('p', { class: 'simulation-lead', id: 'simulation-lead' }, el('strong', {}, 'Simulation mode'), ` — this page is pretending it is ${termLabel(term)}; nothing here is your record.`),
      // The one note for the planned courses left out of the report (Q24, option 2a).
      ...(setAsideNote(setAside, term) !== undefined ? [el('p', { class: 'simulation-set-aside', 'data-key': 'simulation.setAside' }, setAsideNote(setAside, term)!)] : []),
      el(
        'div',
        { class: 'simulation-controls' },
        el('label', { class: 'field inline simulation-term' }, el('span', { class: 'label' }, 'Current semester in this simulation'), select),
        el('div', { class: 'save-buttons' }, exitSimulationButton('simulation.exit'), el('button', { class: 'btn', 'data-key': 'simulation.save', onclick: saveActiveToFile }, 'Save to a file')),
      ),
      rareFold(
        'simulation.about',
        'What simulation mode does',
        false,
        el('p', {}, `The page audits a copy of your record as if today were in ${termLabel(term)}: add the courses you plan to take with the grades you expect, enter the milestone dates you aim for, and the report shows how you would stand then. Change the semester above to look further ahead.`),
        el('p', {}, 'Your real record is set aside, untouched, and comes back when you exit; nothing you do here changes it. Transcripts are imported outside the mode, and no request or summary can be sent from here — this is a plan, not a record. You can save the plan to a file or print it; loading that file later reopens it in simulation mode.'),
      ),
    );
  }

  /** The sticky strip at desk width (≥ 901 px, style-app.css): one line, the
   * semester, Exit. On phones the sticky score bar carries the mode instead. */
  function simulationStrip(): HTMLElement | null {
    if (!simulation) return null;
    return el('div', { class: 'simulation-strip' }, el('span', {}, `Simulation — ${termLabel(simulation.term)}`), el('button', { class: 'btn tiny', 'data-key': 'simulation.strip.exit', onclick: () => void exitSimulation('simulation.strip.exit') }, 'Exit'));
  }

  // ---------- diagnostics, footer ----------

  // diagnosticsCard and footer live in src/ui/page-frame.ts (blue-team review
  // 2026-10-17, W11): they read only the rules' issues, the program, the stamp
  // and the contact host node, all passed in from render().

  // ---------- clear ----------

  function resetAll(): void {
    if (!window.confirm('Reset everything you have entered on this device and start over?')) return;
    if (refusedAsStale()) return; // RT-158: another tab's record is not this page's to erase
    cancelUndo();
    refusedValues.clear();
    pendingSeasons.clear(); // a semester picked before its year belongs to the record it was picked on (RT-146)
    lastEntry = undefined; // the next course form starts from the defaults again (U11)
    courseDraft = undefined; // RT-153
    resetPriorImports();
    resetNdImport();
    student = emptyStudent(ndYear);
    clearLocal();
    forgetNotice();
    forgetContinued();
    forgetCachedOcrModel(); // the text reader's model an earlier build kept in this browser (red-team RT-294)
    // …and any simulation copy of it this page is not showing — one it cannot
    // read, or one another tab made — which the next visit would open with
    // the courses, grades and advisor (red-team RT-212, 2026-12-10). Reset is
    // never reached inside the mode, where it starts the plan over instead.
    clearSimulation();
    rememberStored();
    clearSetAside(); // …and a record set aside as unreadable (RT-179): Reset clears this device
    setAside = null;
    openingNotes = []; // RT-180: they spoke of the record reset
    recordRefused.clear(); // RT-303 (never set outside the mode; cleared for certain)
    recordNotesUnsaid = [];
    render();
    // A reset record is a new student (DGS 2026-09-22): back to the opening
    // dialog — the degree and the earlier degrees are chosen there.
    openOpeningDialog(undefined);
  }

  // A record already on this device may carry a number an older build let
  // through (R1, 2026-09-18): it is refused now, shown back in its field, and
  // said out loud once the page is up — never dropped in silence.
  if (activeRefusals.length > 0) applyRefusals(refusedValues, activeRefusals);
  render();
  // Said in the note the page opens with, once the opening notice closes
  // (red-team RT-180, 2026-12-10) — no longer toasts behind it.
  heldNotes = activeRefusals.map((r) => ({ text: r.message }));
  // A record that still held the example's rows has lost them (2026-10-17):
  // saved without them at once, and said once. Through persist() — the one
  // save (D2) — so a page reopened in simulation mode saves the plan, and
  // the real record is saved without them at its next change.
  if (loadCleanup.exampleRowsRemoved) {
    persist();
    heldNotes.push({ text: exampleRowsRemovedNote(loadCleanup.exampleRowsRemoved) });
  }
  // Reopened in simulation mode (the student left the page in it): said
  // beyond the banner — a returning student may not expect it.
  // Not at each return within one visit, which the banner alone reminds.
  if (simulation && !askedThisVisit) heldNotes.push({ text: `Simulation mode is still on — this page is pretending it is ${termLabel(simulation.term)}. Exit it to see your record.`, simulation: true });
  // With no notice to wait for, what is left to say is said now.
  if (askedThisVisit && heldNotes.length > 0) {
    openingNotes = heldNotes;
    heldNotes = [];
    render();
    window.setTimeout(() => void (srStatus.textContent = openingNotesSaid(openingNotes)), 0);
  }
  if (askedThisVisit) startAtImport();
}

/** One line of the note the page opens with (red-team RT-180); `simulation`
 * marks the line that holds only while the mode is on. */
interface OpeningNote {
  text: string;
  simulation?: true;
}

/** The `data-key` of the first control after `node` that can take focus —
 * where focus goes when `node` is taken away (the opening note's Dismiss). */
function keyedControlAfter(node: Element): string | undefined {
  for (const c of document.querySelectorAll<HTMLElement>('a[href][data-key], button[data-key], input[data-key], select[data-key], textarea[data-key], summary[data-key]')) {
    if (node.contains(c) || !(node.compareDocumentPosition(c) & Node.DOCUMENT_POSITION_FOLLOWING)) continue;
    if ((c as HTMLButtonElement).disabled || c.getClientRects().length === 0 || c.closest('[inert]')) continue;
    return c.dataset['key'];
  }
  return undefined;
}

/** The note as the screen reader hears it, once. */
function openingNotesSaid(notes: readonly OpeningNote[]): string {
  return `When this page opened: ${notes.map((n) => n.text).join(' ')}`;
}

/** "CSE 60111", "CSE 60111 and CSE 60321", "A, B and C". */
function listIds(ids: readonly string[]): string {
  return ids.length <= 1 ? (ids[0] ?? '') : `${ids.slice(0, -1).join(', ')} and ${ids[ids.length - 1]!}`;
}

/** The earlier-degrees answer (or draft) says the Notre Dame MSCSE was
 * finished before this program: held as a regular master's student or
 * through the 4+1. */
function heldNdMscse(b: Partial<Background> | undefined): boolean {
  return b?.graduate === 'nd-mscse' || b?.graduate === 'nd-4plus1';
}

function deadlineNote(d: MilestoneDeadline | undefined, id: string): HTMLElement | null {
  if (!d) return null;
  return el('span', { class: `ms-deadline${d.state ? ` ms-${d.state}` : ''}`, id }, deadlineText(d));
}
