// The two request cards: "Ask the DGS to review" (one review request,
// 2026-09-03) and "Ask the Grad Admin" (2026-09-06 evening; one button per
// request since 2026-12-19). Moved
// out of src/ui/app.ts on 2026-10-22 (blue-team review 2026-10-17, W11) with
// their bodies unchanged: neither calls update, render or persist — the copy
// dialogs do the work — so each takes what it reads in one args object, built
// by render() per call (the handoff's 2026-09-20 rule: never captured).
import { normalizeUniversity, universityCreditFactor, universityCreditSystem } from '../data/external.ts';
import type { Rules } from '../data/types.ts';
import { deciderTitle } from '../engine/decider.ts';
import { termLabel } from '../engine/term.ts';
import { alongTheWayWanted } from '../engine/requirements/phd.ts';
import { reviewRequestSummary, type PendingDgsReview } from '../engine/review.ts';
import type { AuditReport, Student } from '../engine/types.ts';
import { GRAD_ADMIN, deciderContact, mailto } from './contacts.ts';
import { copyDialog } from './copy-dialog.ts';
import { el, inactiveButton, simulationSendNote } from './dom.ts';
import { FILL_IN_STEP, NEXT_LABEL, OFFICIAL_TRANSCRIPT_STEP, attachAllTranscriptsStep, plural, unofficialTranscriptNote, unofficialTranscriptSlots } from './email-html.ts';
import { DEGREE_SLOTS } from './external-rows.ts';
import { formatYmdLong } from './handbook.ts';
import { type GradAdminRequests } from './grad-admin-request.ts';
import { priorStudyLabel, programHistory } from './program-history.ts';
import { qualifierCourseComponents, reviewCardLine, type GradAdminRequestKind } from './request-items.ts';
import { buildCombinedReviewRequest, reviewRequestCourses } from './review-request.ts'; // the DGS review request's builder — its own small module since W3 (2026-10-22), no longer the transcript parser's tail
import { type ResultStamp, checkedWithLine } from './stamp.ts';

/** What both cards read from the page: the record and the rules, the toast
 * (the inactive buttons' explanation), whether simulation mode is on, the
 * result stamp and the Simulation chip builder (null outside the mode). */
export interface RequestCardArgs {
  student: Student;
  rules: Rules;
  toast: (msg: string) => void;
  inSimulation: boolean;
  stamp: ResultStamp;
  simulationChip: () => HTMLElement | null;
  /** True (and said) when the page was opened on an earlier day: the request
   * would carry that date (red-team RT-013). */
  refusedAsNewDay?: () => boolean;
}

// ---------- ask the DGS (ONE review request, 2026-09-03) ----------

// Everything that still needs a DGS decision, in one card with one copy
// button and one email: Notre Dame courses that are not in the rules sheet
// (typical for non-CSE), dgs_approval and not yet approved, or blank-verdict
// — plus external courses the ExternalCourses tab has not ruled on. The
// student MUST email the request to the DGS and the Graduate Program
// Administrator; the page itself sends nothing.
export function askDgsCard(args: RequestCardArgs, pending: readonly PendingDgsReview[], report: AuditReport): HTMLElement {
  const { student, rules, toast, stamp, simulationChip } = args;
  const simulation = args.inSimulation; // the mode flag, under the name app.ts's state has, so the body below reads as it did there
  // Which courses need a DGS decision, and why, is the engine's call
  // (src/engine/review.ts, 2026-09-06 evening — with the test matrix that
  // pins it); this card only lists them and builds the copy-ready request.
  // The list comes from render(), computed once per render from the same
  // classification — dated — that the report and the Grad Admin request
  // read (blue-team review 2026-10-17, W6: the card's own classify() had no
  // date, so an Incomplete past its deadline never reached this request).
  const n = pending.length;
  // Notes that are not about one course: the audit's review flags (a 4+1
  // with many undergraduate graduate-level courses counted, 2026-09-12; a
  // full-time semester without three graduate-level credits, Academic Code
  // §4.1, 2026-10-03 — whose warning says it is in this request) and the
  // checks on a `yes` the DGS may not have meant (2026-10-04, P1-sheet-48 /
  // -c2). Read from the report, so the page and the request say the same.
  const notes = [...(report.reviewFlags ?? []), ...(report.staffChecks ?? [])];
  // Shown all the time, its button inactive until a course needs a decision
  // or a note needs the DGS (DGS 2026-10-16: "Apply it similarly to
  // 'Initiate Review' for ADGS/DGS. Show it all the time, but the button is
  // inactive until needed." — as the Grad Admin card, 2026-10-15).
  const idle = n === 0 && notes.length === 0;
  const what = idle ? '0 courses' : reviewRequestSummary(n, notes.length > 0);
  const label = idle ? 'Initiate the review request' : `Initiate the review request for ${what}`;
  const who = deciderTitle(student.program);
  const decider = deciderContact(student.program);
  // The two course lists — Courses-tab rows and ExternalCourses rows
  // (review-request.ts reviewRequestCourses — in transcript/external.ts until W3, 2026-10-22; P3-dh-10-2).
  const slotOf = (p: PendingDgsReview): string | undefined =>
    p.course.entry.degreeLevel ? (DEGREE_SLOTS.find((sl) => sl.level === p.course.entry.degreeLevel)?.label ?? p.course.entry.degreeLevel) : undefined;
  const where = (p: PendingDgsReview): string =>
    p.kind === 'nd' ? 'Notre Dame' : p.kind === 'priorNd' ? 'Notre Dame, before entry' : (p.course.entry.institution ?? 'other university');
  // One line per course: its number and its title (DGS 2026-12-07), where it
  // was taken and why it waits; "— no title entered" on a Notre Dame course
  // with no title to show (U14) — review-request.ts `reviewCardLine`.
  const line = (p: PendingDgsReview) => {
    const l = reviewCardLine(p, where(p));
    return el('div', { class: 'review-line', 'data-keep-dgs': '' }, el('span', { class: 'cid' }, l.courseId), ...(l.title !== undefined ? [' ', el('span', { class: 'ctitle' }, l.title)] : []), l.rest);
  };
  return el(
    'div',
    { class: `card dgs-review${idle ? ' is-idle' : ''}`, id: 'dgs-review' },
    el('h2', {}, `Ask the ${deciderTitle(student.program)} to review `, el('span', { class: 'chip-note' }, what), simulationChip()), // the mode repeated on the card (D9; in every mode since the review fix of 2026-10-09)
    // Earlier coursework waits on the earlier-degrees answer (UI review,
    // 2026-10-08): said first; the request itself stays (DGS 2026-09-03).
    student.background === undefined && pending.some((p) => p.kind !== 'nd')
      ? el('p', { class: 'hint warn', 'data-key': 'review.answer-first' }, 'Answer the ', el('a', { href: '#earlier-degrees' }, 'earlier-degrees questions in the Transcripts card'), ' first — the answers can change which of these courses need review.')
      : '',
    // In simulation mode (D7) the two instruction paragraphs — the email
    // app, the address, the attach reminder, the process — become one
    // sentence: nothing is sent from a plan. The course list stays.
    ...(simulation
      ? [
          el(
            'p',
            { class: 'hint simulation-hint' },
            idle
              ? `In simulation mode nothing is sent — and nothing in this plan needs the ${who}’s review yet.`
              : `In simulation mode nothing is sent: these are the courses this plan would put before the ${deciderTitle(student.program)} — exit the simulation to send the review request from your record.`,
          ),
        ]
      : idle
        ? // Nothing to review: one line, as the Grad Admin card's (the two
          // instruction paragraphs return with the first course).
          [
            el(
              'p',
              { class: 'hint' },
              `Nothing to review yet — a request is needed only when a course needs the ${who}’s decision: one not in the course rules yet, one decided case by case, or one from another university not yet ruled on. The ${who} (`,
              mailto(decider.email),
              ') decides by email.',
            ),
          ]
        : [
          el(
            'p',
            { class: 'hint' },
            // Shortened in place (UI review item 3; DGS 2026-10-09: option (b)).
            el('strong', {}, 'Decisions are made only by email: '),
            `the button below opens the review request in your own email app, for you to check and send to the ${deciderTitle(student.program)} (`,
            mailto(decider.email),
            // The DGS's own sentence (2026-09-15) and the attach reminder
            // (2026-09-03); the email's format and the two-roles statement are
            // said by the dialog and the Grad Admin card (trim review 2026-09-18, P-5).
            // ALL of them, each time (DGS 2026-12-19) — until then "Attach
            // your transcript PDFs (whichever apply) to the same email."
            '). ',
            el('strong', {}, 'Attach ALL your transcripts as PDFs to the same email'),
            ' — your current Notre Dame transcript and every earlier one, even if you have sent them before.',
          ),
          // The process (DGS 2026-09-27): a course not in the course rules is
          // entered by the DGS after this request — yes, no, or case by case —
          // and the page reads the updated rules on its next visit; a
          // case-by-case course needs the DGS's answer for this student,
          // recorded by the tick on the course. Not on a request of notes
          // alone, which holds no course (red-team RT-186).
          pending.length > 0
            ? el(
                'p',
                { class: 'hint process-note' },
                `A course not in the course rules yet reaches the ${deciderTitle(student.program)} through this request; the ${deciderTitle(student.program)} enters it — yes, no, or case by case — and this page reads the updated rules on your next visit. A case-by-case course needs the ${deciderTitle(student.program)}’s answer for you: once it is given, tick the box next to the course.`,
              )
            : '',
        ]),
    ...pending.map(line),
    ...notes.map((t) => el('div', { class: 'review-line review-note', 'data-keep-dgs': '' }, el('span', { class: 'cid' }, 'Note'), ` — ${t}`)),
    el(
      'div',
      { class: 'save-buttons' },
      // In the mode the button is inactive with its reason (D7): no request
      // leaves a plan — `inactiveButton`, so the reason can be shown.
      simulation
        ? inactiveButton({ class: 'btn', 'data-key': 'review.copy' }, simulationSendNote('the review request'), toast, label)
        : idle
          ? inactiveButton(
              { class: 'btn', 'data-key': 'review.copy' },
              `Nothing for the ${who} to review yet. This becomes active when a course needs the ${who}’s decision — one not in the course rules yet, one decided case by case, or one from another university not yet ruled on — or something on your record needs the ${who} to check.`,
              toast,
              label,
            )
          : el(
        'button',
        {
          // Filled while there is something to ask: the one action the card is
          // about, as "Save to a file" is its card's (2026-12-22).
          class: 'btn primary',
          'data-key': 'review.copy',
          onclick: () => {
            if (args.refusedAsNewDay?.()) return; // RT-013
            // Copy, then the check-before-you-send dialog (DGS request 2026-09-06 evening).
            // (A plain call since W3, 2026-10-22: the builder is src/ui/review-request.ts,
            // in the first load; the `import()` this replaced had resolved to code that
            // was already loaded, because the parser it named was in the first load too.)
            const { nd: ndReq, external: extReq } = reviewRequestCourses(pending, slotOf);
            const built = buildCombinedReviewRequest({ priorStudy: priorStudyLabel(student), nd: ndReq, external: extReq, notes, history: programHistory(student), unofficial: unofficialTranscriptNote(student.courses, 'review'), decider: deciderTitle(student.program), stamp: checkedWithLine(stamp), transfers: pending.some((p) => p.decidesTransfer === true), universityRow: (u) => (universityCreditSystem(rules.universityCreditSystems, u) !== undefined || universityCreditFactor(rules.universities, u) !== undefined ? 'set' : rules.universities.some((r) => r.universityKey === normalizeUniversity(u)) ? 'blank' : 'absent') });
            void copyDialog({
              what: 'Review request',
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
              returnFocusKey: 'review.copy',
            });
          },
        },
        `Initiate the review request for ${what}`,
      ),
    ),
  );
}

// "Ask the Grad Admin" (DGS request 2026-09-06 evening): the other half of the
// two roles. The DGS decides eligibility (the review request above); the Grad
// Admin processes what has been decided and keeps the official record. Placed
// after the milestones, where the student records each request's outcome.
//
// One button per request since 2026-12-19 (DGS: "For the Grad Admin request
// button, separate them into several buttons. It's not always possible from
// the transcript to infer whether credit has been transferred or the qualifier
// completion has been recorded."): the credit transfer, the qualifier's
// completion (Ph.D.), and the master's degree — the MSCSE along the way once a
// Ph.D. student asked for it, the master's candidacy application on the MSCSE
// tab. Each opens its own email (grad-admin-request.ts). A button is shown
// all the time and inactive, with its reason, until the record has something
// for it (DGS 2026-10-15); the student, who knows what is already on the
// Notre Dame record, sends only the ones still needed.
export function askGradAdminCard(args: RequestCardArgs, built: GradAdminRequests, report: AuditReport): HTMLElement {
  const { student, toast, simulationChip } = args;
  const simulation = args.inSimulation; // as in askDgsCard
  const { items, requests } = built;
  const n = items.count;
  const decider = deciderContact(student.program);
  // A tooltip and a toast leave the render root the MSCSE tab's "DGS → ADGS"
  // rewrite covers, and so does the dialog: those name the decider themselves
  // (red-team RT-144).
  const who = deciderTitle(student.program);
  const phd = student.program === 'phd';
  // Transfer credit to submit from a transcript marked unofficial waits for
  // the official one (DGS 2026-10-16: "an unofficial transcript will not be
  // accepted for official processing"). Per transfer since #31 (2026-10-28).
  const toSubmit = items.transfers.filter((t) => t.recorded !== true);
  const unofficialSlots = toSubmit.length > 0 ? unofficialTranscriptSlots(student.courses.filter((c) => toSubmit.some((t) => t.unofficial === true && t.courseId === c.courseId && t.institution === c.institution))) : undefined;
  const m = student.milestones;
  // The credit transfer waits for the first semester (DGS 2026-12-20: "Credit
  // transfer can be requested after the student finish the first semester. Do
  // not enable the credit transfer request button until then."): the semester,
  // and the day its button becomes active (grad-admin-request.ts
  // `firstSemester`).
  const held = items.firstSemester;
  const opensOn = held !== undefined ? (formatYmdLong(held.opens) ?? held.opens) : '';

  // What each request is, on the page: its heading, its button, the name the
  // dialog and the simulation note give it, what happens after it is sent (in
  // the student's second person — the email says the same in the first), and
  // why its button is inactive while the record has nothing for it.
  interface Block {
    kind: GradAdminRequestKind;
    heading: string;
    label: string;
    what: string;
    next: string;
    idle: string;
  }
  const blocks: Block[] = [
    {
      kind: 'transfer',
      heading: 'Credit transfer',
      label: 'Request credit transfer',
      what: 'Credit transfer request',
      next:
        report.transferRequestWindowClosed !== undefined
          ? 'the Grad Admin tells you whether the request reached the Graduate School in time. If it did not, ask the DGS what can still be done.'
          : 'the Grad Admin submits the Transfer of Credits request to the Graduate School, which decides. Once the credit is on your Notre Dame record, tick “The Graduate School approved my transfer credit and the Grad Admin recorded it” under Approvals.',
      idle:
        held !== undefined && toSubmit.length > 0
          ? // Courses to submit, and the first semester not over (DGS 2026-12-20).
            `Not yet — the Graduate School considers a credit transfer request only after you have completed your first semester in the program (${termLabel(held.term)}). This becomes active on ${opensOn}.`
          : items.transfers.length > 0
            ? 'Nothing to transfer now: every course recommended for transfer is ticked as recorded on your Notre Dame record.'
            : items.transfersOverCap.length > 0
              ? // Only courses a cap leaves out (shown above the button, never submitted).
                `Nothing to transfer now: ${items.transfersOverCap.length === 1 ? 'the course listed here is not submitted, for the reason beside it' : 'the courses listed here are not submitted, for the reason beside each'}.`
              : `No course is ready to transfer yet. This becomes active once the ${who} has recommended a course from your earlier graduate study for transfer — ask with the review request — and its final grade is on your transcript${held !== undefined ? `, and not before ${opensOn}, after your first semester (${termLabel(held.term)})` : ''}.`,
    },
    // The MSCSE has no qualifier.
    ...(phd
      ? [
          {
            kind: 'qualifier' as const,
            heading: 'Qualifier completion',
            label: 'Request recording of qualifier requirement completion',
            what: 'Qualifier completion request',
            next: 'the Grad Admin checks your courses against your record and records the completion — and tells you if a form is needed. Then enter the date under Milestones (“Qualifier completion recorded by the Grad Admin”).',
            idle: m.qualifierFormFiled
              ? `Already recorded: you entered ${m.qualifierFormFiled} under Milestones as the date the Grad Admin recorded your qualifier’s completion.`
              : student.attestations.qualifierPassedUnderPriorRules === true
                ? 'Not needed: you passed the qualifier under the earlier rules, and it was recorded then.'
                : `Your qualifier’s course components are not complete yet. This becomes active once the self-check shows them complete: ${qualifierCourseComponents(report)}.`,
          },
        ]
      : []),
    // The master's degree: on the Ph.D. tab only once the student asked for
    // the MSCSE along the way (DGS 2026-10-11, question 3a: option (b) — the
    // tick under Milestones, or a dated application).
    // …and never to a student who already holds the Notre Dame MSCSE, whose
    // record has no along-the-way row (§4.5's MSCSE cannot be earned twice).
    ...(phd
      ? alongTheWayWanted(student) && report.requirements.some((r) => r.id === 'phd.msAlongTheWay')
        ? [
            {
              kind: 'masters' as const,
              heading: 'MSCSE along the way',
              label: 'Request the MSCSE along the way',
              what: 'MSCSE along the way request',
              next: items.msCandidacyDue
                ? 'the Grad Admin starts your Application for Admission to Master’s Degree Candidacy with the Graduate School and processes the award. Enter the application’s date under Milestones once it is submitted.'
                : 'the Grad Admin processes the award and tells you if anything else is needed.',
              idle: 'The MSCSE along the way is not ready to request yet. This becomes active once you have entered the date you passed the Oral Candidacy Exam (OCE) under Milestones and the self-check shows the M.S. coursework completed at Notre Dame.',
            },
          ]
        : []
      : [
          {
            kind: 'masters' as const,
            heading: 'Master’s candidacy application',
            label: 'Request the master’s candidacy application',
            what: 'Master’s candidacy application request',
            next: 'the Grad Admin submits your Application for Admission to Master’s Degree Candidacy to the Graduate School by its deadline for the semester you graduate in. Enter its date under Milestones once it is submitted.',
            idle: m.msCandidacyApplied
              ? `Already submitted: you entered ${m.msCandidacyApplied} under Milestones as the date of your master’s candidacy application.`
              : 'Not ready yet. This becomes active once the self-check shows a cumulative GPA of 3.0 or better and 30 credits, counting this semester’s.',
          },
        ]),
  ];

  const block = (b: Block): HTMLElement => {
    const request = requests[b.kind];
    const key = `gradadmin.${b.kind}`;
    const attrs = { class: 'btn', 'data-key': key };
    const button = simulation
      ? // In the mode nothing is sent (D7): inactive with its reason, ready or not.
        // ("the credit transfer request"; a name that opens with an acronym keeps it — "the MSCSE along the way request".)
        inactiveButton(attrs, simulationSendNote(`the ${/^[A-Z]{2}/.test(b.what) ? b.what : b.what.charAt(0).toLowerCase() + b.what.slice(1)}`), toast, b.label)
      : request === undefined
        ? inactiveButton(attrs, b.idle, toast, b.label)
        : el(
            'button',
            {
              ...attrs,
              class: 'btn primary', // ready to send, as the review request's
              onclick: () => {
                if (args.refusedAsNewDay?.()) return; // RT-013
                void copyDialog({
                  what: b.what,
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
                    ...(b.kind === 'transfer' ? [{ text: OFFICIAL_TRANSCRIPT_STEP }] : []), // DGS 2026-10-04, P1-page-text-ui-5
                  ],
                  attachTranscripts: true,
                  returnFocusKey: key,
                });
              },
            },
            b.label,
          );
    const ready = request !== undefined;
    return el(
      'div',
      { class: `ga-request${ready ? ' is-ready' : ''}`, 'data-request': b.kind },
      el('h3', {}, b.heading),
      // What the request asks for (the over-cap courses under the transfer
      // button are shown, never submitted).
      ...items.lines[b.kind].map((text) => el('div', { class: 'review-line', 'data-keep-dgs': '' }, text)),
      ...(b.kind === 'transfer' && ready && unofficialSlots !== undefined
        ? [
            el(
              'p',
              { class: 'hint warn', 'data-key': 'gradadmin.unofficial' },
              unofficialSlots.one
                ? `The ${unofficialSlots.list} transcript you imported appears to be an unofficial copy (this may be a false alarm). If so, the Grad Admin can process its transfer credit only once the university’s registrar has sent the official transcript to the Graduate School.`
                : `The ${unofficialSlots.list} transcripts you imported appear to be unofficial copies (this may be a false alarm). If so, the Grad Admin can process their transfer credit only once each university’s registrar has sent the official transcript to the Graduate School.`,
            ),
          ]
        : []),
      ready
        ? // "What happens next" (DGS 2026-12-19: "Explain what will happen with these requests").
          el('p', { class: 'hint ga-next' }, el('strong', {}, `${NEXT_LABEL}: `), b.next)
        : // Why the button is inactive, in sight — the tooltip and the click say the same.
          simulation
          ? ''
          : el('p', { class: 'hint ga-idle' }, b.idle),
      el('div', { class: 'save-buttons' }, button),
    );
  };

  return el(
    'section',
    { class: 'card grad-admin-request', id: 'grad-admin' },
    el('h2', {}, 'Ask the Grad Admin ', el('span', { class: 'chip-note' }, n === 0 ? 'nothing to request yet' : `${plural(n, 'request')} ready`), simulationChip()), // the mode repeated on the card (D9; in every mode since the review fix of 2026-10-09)
    // Two people, two jobs (DGS 2026-09-06), in a new student's words since
    // 2026-12-19: who the Grad Admin is, what a button does, and that the
    // page cannot see the Notre Dame record — the reason for one button per
    // request. In simulation mode (D7) one sentence: nothing is sent from a plan.
    simulation
      ? el(
          'p',
          { class: 'hint simulation-hint' },
          n === 0
            ? 'In simulation mode nothing is sent — and nothing in this plan is ready for the Grad Admin yet.'
            : `In simulation mode nothing is sent: ${n === 1 ? 'this is the request' : `these are the ${plural(n, 'request')}`} this plan would put before the Grad Admin — exit the simulation to send ${n === 1 ? 'it' : 'them'} from your record.`,
        )
      : el(
          'p',
          { class: 'hint' },
          'The Grad Admin (',
          `${GRAD_ADMIN.name}, `,
          mailto(GRAD_ADMIN.email),
          ') keeps your official record and handles your paperwork with the Graduate School. Each button opens one email to the Grad Admin, with the DGS in cc. This page cannot see what is already on your Notre Dame record — send only the requests you still need. ',
          el('strong', {}, 'Attach ALL your transcripts as PDFs to each email'),
          ' — your current Notre Dame transcript and every earlier one, even if you have sent them before.',
        ),
    ...blocks.map(block),
  );
}
