// §5.2 transfer credit — the same row for both degrees (2026-09-11).
//
// The Ph.D. has reported its transfer cap since the app was built; the MSCSE
// enforced the cap but never showed it, so a master's student with a completed
// prior degree could only discover their nine credits by going over them (DGS
// 2026-09-11: "add a row to show how many credits may be transferred if a
// MSCSE student submits a prior transcript"). The caps themselves live in the
// Parameters tab, one key per degree and prior-degree state.
import { courseName, isNotreDameInstitution, needsApproval } from '../../data/external.ts';
import { formatCredits } from '../credits.ts';
import { compareTerm, termLabel } from '../term.ts';
import type { DetailPart, RequirementResult, Status } from '../types.ts';
import type { Ctx } from './context.ts';
import { conferralWindow, degreesTogetherReason, earlierTransferPrograms, firstSemesterComplete, outsideIncompleteNote, transferWindowClosedText, unfinishedPhdEarlier } from '../allocate.ts';
import { countWord, countedCourseIds, hasBegun, joinedDetail, missingParamDetail } from './context.ts';
import { transferRecordedFor } from '../transfer-recorded.ts';
import { postedTerms } from '../nd-lump.ts';

/** The Parameters keys of the sheet-set caps (the non-CSE nine, the
 * below-60000 six) that a transfer course draws on and the sheet does not
 * give. The other caps' limits are the Graduate School's, in code. */
function missingCapKeys(ctx: Ctx, transfers: Ctx['classified']): string[] {
  const keyOf: Partial<Record<string, string>> =
    ctx.student.program === 'mscse'
      ? { noncse: 'ms_noncse_credits_max', fourk: 'ms_4xxxx_credits_max' }
      : { noncse: 'phd_noncse_6xxxx_credits_max', fourk: 'phd_4xxxx_cse_credits_max' };
  const keys = new Set<string>();
  for (const c of transfers) {
    if (c.superseded || c.ineligibleReason !== undefined) continue;
    for (const id of c.caps) {
      const key = keyOf[id];
      if (key !== undefined && ctx.params.number(key) === undefined) keys.add(key);
    }
  }
  return [...keys];
}

/** §4.2 + §5.2 transfer credit: window, B floor, and the 6/24 caps are enforced
 * by the classifier/allocator; this row reports the result. Every transfer is
 * needs-DGS-review until attested (§5.2 requires DGS + Graduate School approval) —
 * except when every pending course is already ruled transferable: then the row
 * is "in progress" until the Grad Admin has processed it (DGS 2026-09-07). */
export function transferRow(ctx: Ctx, opts: { id: string; group: string; capKeyCompleted: string; section: string }): RequirementResult {
  // §5.2's own sentence (clarity review 2026-09-26): the row applies these
  // five conditions, so the § chip shows them; §4.2's summary sentence used
  // to sit here.
  const quote =
    'A student may transfer credits earned at another accredited university only if: 1) the student is in degree status at Notre Dame; 2) the courses taken are graduate courses appropriate to the Notre Dame graduate program and the student had graduate student status when they took these courses; 3) the courses were completed within a five-year period prior to admission to a graduate degree program at Notre Dame or while enrolled in a graduate degree program at Notre Dame; 4) grades of “B” (3.0 on 4.0 scale) or better were achieved; and 5) the transfer is recommended by the DGS and approved by the Graduate School.';
  // Undergraduate courses are invisible here (DGS request 2026-09-04): they
  // can never transfer (§5.2), so this card neither lists nor counts them —
  // their core-knowledge role shows on the coursework list and the core rows.
  // …and neither is Notre Dame coursework taken as an undergraduate, which
  // counts toward the degree without being transfer credit (2026-09-10): it
  // has no 'transfer' cap, and listing it here would ask the DGS to decide a
  // transfer nobody is requesting.
  const transfers = ctx.classified.filter(
    (c) =>
      c.entry.origin === 'transfer' &&
      // …except graduate credit the Notre Dame record posts from a row of the
      // bachelor's transcript, which counts as transfer credit (credit-
      // transfer review 2026-10-28, #47).
      (c.entry.degreeLevel !== 'bachelors' || c.ndPosting?.level === 'graduate') &&
      c.notTransferCredit !== true &&
      (c.caps.includes('transfer') || c.pool === 'none' || c.transferOutsideCap === true),
  );
  const capKey =
    ctx.student.priorMs === 'completed'
      ? opts.capKeyCompleted
      : 'transfer_unfinished_ms_credits_max';
  const cap = ctx.params.number(capKey);
  let status: Status;
  // Every transfer still to send waits for a Notre Dame retake's grade
  // (question 14's reading (3), DGS 2026-11-03): nothing is with the Graduate
  // School yet, so the pill does not say so.
  let onlyRetakesLeft = false;
  let retakesNow: string[] = [];
  // Which courses are counted, waiting or refused, against how much, are the
  // facts; the allowance's basis, the reasons and the instructions are notes
  // (DGS 2026-10-03).
  const parts: DetailPart[] = [];
  if (transfers.length === 0) {
    status = 'not_applicable';
    parts.push('No transfer courses entered');
  } else if (cap === undefined) {
    status = 'cannot_evaluate';
    parts.push(missingParamDetail(capKey));
  } else if (missingCapKeys(ctx, transfers).length > 0) {
    // A transfer course another cap governs whose limit the sheet does not give
    // (the non-CSE nine, the below-60000 six): the course cannot be counted
    // (allocate.ts), so neither can this row — it read "not applicable" when
    // every transfer was such a course (credit-transfer review 2026-10-28).
    status = 'cannot_evaluate';
    for (const key of missingCapKeys(ctx, transfers)) parts.push(missingParamDetail(key));
  } else if (ctx.params.gradeLetter('transfer_min_grade') === undefined || ctx.params.number(ctx.student.program === 'mscse' ? 'ms_transfer_window_years' : 'phd_transfer_window_years') === undefined) {
    // §5.2's grade and window cannot be checked (item 1): no course is counted
    // (allocate.ts), and the row says which number is missing.
    status = 'cannot_evaluate';
    for (const key of ['transfer_min_grade', ctx.student.program === 'mscse' ? 'ms_transfer_window_years' : 'phd_transfer_window_years']) {
      if ((key === 'transfer_min_grade' ? ctx.params.gradeLetter(key) : ctx.params.number(key)) === undefined) parts.push(missingParamDetail(key));
    }
  } else {
    // "Counted" means counted: provisional credit is said separately, so a
    // row whose every course is still pending no longer reads "24 of 24
    // transfer credits counted" (2026-09-11).
    const counted = ctx.alloc.transfer.definite + ctx.alloc.transfer.in_progress;
    const provisional = ctx.alloc.transfer.provisional;
    // Posted credit outside the working limit (P4-transfer-2 (a)) counts, but
    // not against the limit: the meter below says what the limit admitted.
    // Measured as `counted` is (allocate.ts sums.transfer), which since the
    // credit-transfer review (2026-10-28, #3) includes the non-CSE
    // allowance's spill into the total (`overCapToTotal`) — the spill is
    // transferred credit, charged to §5.2's cap; until then both left it out
    // (the meter read "-3 of the 6" when only one did; round 5, DGS 2026-10-14).
    const outsideCap = ctx.alloc.perCourse
      .filter((p) => p.course.transferOutsideCap === true && !p.course.superseded && p.course.tier !== 'provisional')
      .reduce((sum, p) => sum + p.countedRegular + p.countedOther, 0);
    // Split the pending courses by what the DGS's ExternalCourses tab says,
    // so the student knows exactly what to do next (2026-09-01). Ruled
    // transferable already → nothing is left for the DGS to decide: the
    // credit waits for the Grad Admin's processing, so the row is "in
    // progress", not "needs DGS review" (DGS 2026-09-07).
    const pending = transfers.filter((c) => !c.superseded && c.approvalPending);
    // Held for the DGS whatever the sheet says (policy review 2026-10-03): a
    // pass/fail grade, a course taken elsewhere after admission, a lapsed
    // Incomplete, credit from before a readmission after five years or more.
    // The sheet's `yes` does not settle these, so they are never "approved".
    const held = pending.filter((c) => c.passFailGrade || c.afterAdmission || c.admissionSemester || c.noPriorProgram || c.windowStartUnknown || c.degreesTogether || c.twoPrograms || c.cseUnknown || c.incompleteLapsed || c.outsideIncomplete || c.interrupted || c.ndPostingHeld !== undefined);
    const heldReason = (c: (typeof pending)[number]): string =>
      [
        // Credit on the Notre Dame record that still waits (P3-import-1, 2026-10-05).
        ...(c.ndPostingHeld !== undefined ? [`on your Notre Dame record as accepted transfer credit, but ${c.ndPostingHeld.replace('; and ', ', and ')} — the DGS confirms it counts toward this degree`] : []),
        ...(c.passFailGrade ? ['graded pass/fail, which cannot show the B §5.2 requires'] : []),
        ...(c.afterAdmission ? ['taken after admission — the department and the Graduate School must have approved it in advance (DGS Handbook §3.14)'] : []),
        // DGS 2026-10-30, question 5.
        ...(c.admissionSemester ? ['taken in the semester of your Ph.D. admission letter — if after the decision, the department and the Graduate School must have approved it in advance (DGS Handbook §3.14)'] : []),
        // A Notre Dame MSCSE holder's course taken in no program at that university (P3-prior-programs-6 (a), 2026-10-07).
        ...(c.noPriorProgram
          ? [ctx.student.ndMasters !== undefined
              ? 'taken outside any degree program at that university — your earlier program is the Notre Dame MSCSE, and the Academic Code states no transfer allowance for a course taken outside a program (Academic Code §4.6)'
              : 'taken outside any degree program — the Academic Code states no transfer allowance for a student with no earlier graduate program (Academic Code §4.6)']
          : []),
        // P3-prior-programs-3 (3), 2026-10-07: said once, as the row's first fact.
        ...(c.twoPrograms ? ['from one of your earlier graduate programs — the DGS decides how their allowances combine'] : []),
        // P3-prior-programs-4 (b), 2026-10-07.
        // The numbers are the sheet's (red-team RT-141).
        ...(c.windowStartUnknown ? [`more than ${countWord(ctx.params.number('phd_transfer_window_years'), 5)} years before your Ph.D. entry — §5.2 counts back from your Notre Dame MSCSE admission, which this record does not date`] : []),
        // Both degrees of a combined program together (DGS 2026-12-27).
        ...(c.degreesTogether ? [degreesTogetherReason(ctx.student.bachelorsAwarded!)] : []),
        ...(c.cseUnknown ? [`the course rules do not say whether it is a CSE course, so ${ctx.student.program === 'mscse' ? '§3.2' : '§4.2'}’s ${countWord(ctx.params.number(ctx.student.program === 'mscse' ? 'ms_noncse_credits_max' : 'phd_noncse_6xxxx_credits_max'), 9)}-credit non-CSE allowance cannot be applied yet`] : []),
        ...(c.incompleteLapsed ? ['an Incomplete past its deadline (Academic Code §4.4)'] : []),
        // Another university's Incomplete (P3-ac-4-1, 2026-10-05).
        ...(c.outsideIncomplete ? [`${outsideIncompleteNote(c.entry)} — the DGS decides once the grade is final`] : []),
        ...(c.interrupted ? ['taken before a readmission after five years or more (Academic Code §5.5)'] : []),
      ].join('; ');
    // An earlier Notre Dame course whose transfer is settled but whose
    // Courses-tab row still asks for an approval (DECISIONS 2026-10-29, batch
    // 7 (d)): waiting, not "approved" — the DGS still has it to decide, so the
    // row is not "in progress" either (red-team RT-270, 2026-12-10).
    const tabApproval = pending.filter((c) => c.coursesTabApproval !== undefined && !held.includes(c));
    const preApproved = pending.filter((c) => c.transferable === 'yes' && c.coursesTabApproval === undefined && !held.includes(c));
    // Ruled `dgs_approval` / `adgs_approval`: the sheet says this one needs an
    // approval, so it is neither pre-approved nor unreviewed (2026-09-08,
    // split by program 2026-09-09).
    const caseByCase = pending.filter((c) => needsApproval(c.transferable) && c.coursesTabApproval === undefined && !held.includes(c));
    const unreviewed = pending.filter((c) => !c.external && !held.includes(c));
    const listedUndecided = pending.filter((c) => c.external && c.transferable === undefined && !held.includes(c));
    // "Needs DGS review" only while the DGS actually has a course to decide
    // (2026-09-09 — the sibling shared.approvals row already worked this way).
    // With every entered course excluded on its own terms — taken before the
    // bachelor's degree, below the B floor, outside the five-year window, or
    // ruled non-transferable — there is nothing to ask for, and an amber row
    // the student can never clear is worse than no row.
    // The attestation makes the row "met" only when it has settled every
    // course: a never-reviewed course stays pending whatever is ticked
    // (2026-09-11), and the row must say so rather than read met beside it.
    // Every course settled (2026-09-27: by the sheet's `yes`, or by the tick on
    // a case-by-case course) and something counted → met.
    // …and "met" only once the Graduate School has approved and the Grad
    // Admin recorded the transfer (§5.2 criterion 5: "recommended by the DGS
    // and approved by the Graduate School" — policy review 2026-10-03,
    // refining 2026-09-27: the credits still count as the DGS's `yes` or tick
    // decided; this row's pill waits for the Graduate School).
    // Credit the Notre Dame record already shows as accepted is recorded by
    // definition (P3-import-1, Option 1; DGS 2026-10-05): when every counted
    // transfer course is such credit, nothing is left for the tick to confirm.
    // What the caps admitted of a course — the part the request submits.
    const admitted = (c: (typeof transfers)[number]): number => {
      const a = ctx.alloc.perCourse.find((p) => p.course === c);
      return a === undefined ? 0 : a.countedRegular + a.countedOther - (a.overCapToTotal ?? 0);
    };
    // …not a course the caps admitted nothing of: the request never submits
    // it, so the tick never covers it, and the row read "in progress" for good
    // (review of the fixes, 2026-10-29 — as before batch 7).
    const countedTransfers = transfers.filter((c) => !c.superseded && c.approvalPending === undefined && c.ineligibleReason === undefined && (c.ndPosting !== undefined || admitted(c) > 0));
    // …the posted credit the caps let count, as its line says (review of the
    // fixes, 2026-10-29: a posted course over the cap was listed as counting).
    const countsAnywhere = (c: (typeof transfers)[number]): boolean => {
      const a = ctx.alloc.perCourse.find((p) => p.course === c);
      return a !== undefined && a.countedRegular + a.countedOther > 0;
    };
    const onRecord = countedTransfers.filter((c) => c.ndPosting !== undefined && countsAnywhere(c));
    // Each counted transfer on the record or ticked as recorded — a transfer
    // decided after the tick is not (credit-transfer review 2026-10-28, #31).
    const recorded =
      (countedTransfers.length === 0 && ctx.student.attestations.transferRecorded === true) ||
      (countedTransfers.length > 0 && countedTransfers.every((c) => c.ndPosting !== undefined || c.ndLump !== undefined || transferRecordedFor(ctx.student, c.entry)));
    // A course waiting for the semester of the Ph.D. admission letter may
    // still transfer (DGS 2026-10-30, question 5): the row is in progress,
    // never "nothing here", and never met before the answer is in.
    const asked = transfers.filter((c) => !c.superseded && c.phdAdmissionUnknown === true);
    status = pending.length === 0
      ? counted > 0
        ? recorded && asked.length === 0
          ? 'met'
          : 'in_progress'
        : asked.length > 0
          ? 'in_progress'
          : 'not_applicable'
        : preApproved.length === pending.length
          ? 'in_progress'
          : 'needs_dgs_review';
    const first = firstSemesterComplete(ctx.student, ctx.entry, ctx.today);
    // The conferral semester named, or the window said closed (P3-import-4 (b)).
    const window = conferralWindow(ctx.student, ctx.today);
    const processWhen =
      window.closed !== undefined
        ? transferWindowClosedText(window.closed)
        : first.done
          ? `send the Grad Admin the credit transfer request — the Graduate School considers it only after your first semester ${first.byEarlierProgram ? '(met by your finished earlier Notre Dame graduate program)' : '(done)'} and ${window.before} (§5.2)`
          : `send the Grad Admin the credit transfer request once your first semester is complete — the Graduate School considers a transfer request only then, and ${window.before} (§5.2)`;
    // The cap's name says whose cap it is. A student with no prior graduate
    // program at all is under the smaller cap too, but is not "a prior program
    // that was not completed" (2026-09-11).
    // An UNFINISHED PH.D. elsewhere (policy review 2026-10-03, DGS: fix as
    // suggested): the Code's §4.6 and CSE §5.2 state the six for an unfinished
    // MASTER'S and no figure at all for an unfinished Ph.D. — the six stays as
    // the conservative default and the row says so; the question is with the
    // Graduate School (docs/HANDBOOK-REVISIONS.md §10). The earlier-degrees
    // answer decides, else a row filed at the Ph.D. level (RT-060).
    const unfinishedPhd = unfinishedPhdEarlier(ctx.student);
    // Where no document states a figure, the number is this page's working
    // limit and is called that — not "§5.2's allowance" (policy review round
    // 3, P3-cse-5-6-1; DGS 2026-10-06: "apply the suggested handling"; the
    // 2026-10-03 fix left the "§5.2's allowance for" prefix in place). The
    // no-earlier-program wording follows the courses held for that reason,
    // not priorMs 'none' alone: a student who finished the Notre Dame MSCSE
    // also has priorMs 'none', and has an earlier program.
    const noPriorProgram = transfers.some((c) => !c.superseded && c.noPriorProgram === true);
    const capNote =
      ctx.student.priorMs === 'completed'
        ? `The ${cap} is §5.2’s allowance for a completed prior degree`
        : ctx.student.priorMs === 'unfinished'
          ? unfinishedPhd
            ? `The ${cap} is this page’s working limit: the Academic Code states six for an unfinished master’s and no figure for an unfinished Ph.D. (Academic Code §4.6), so the DGS decides each course and may put your case to the Graduate School`
            : `The ${cap} is §5.2’s allowance for a prior program that was not completed`
          : noPriorProgram
            ? ctx.student.ndMasters !== undefined
              ? `The ${cap} is this page’s working limit: your earlier program is the Notre Dame MSCSE, one program with the Ph.D., and no document states a transfer allowance for a course taken outside a program elsewhere, so the DGS decides each course (DGS 2026-10-03, 2026-10-07)`
              : `The ${cap} is this page’s working limit: no document states a transfer allowance for a student with no earlier graduate program, so the DGS decides each course (DGS 2026-10-03)`
            : `The ${cap} is this page’s working limit: no document states a transfer allowance for your record, so the DGS decides each course (DGS 2026-10-03)`;
    // The action first (DGS 2026-09-27): the courses waiting for the DGS and
    // what to do, then the count against the allowance.
    const upper = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
    // Two earlier programs (P3-prior-programs-3; DGS 2026-10-07: option (3)):
    // the case, named once, before its courses.
    const programs = ctx.classified.some((c) => c.twoPrograms === true) ? earlierTransferPrograms(ctx.classified, ctx.entry, ctx.student) : [];
    if (programs.length >= 2)
      parts.push(`Transfer credit from ${programs.length} earlier graduate programs: ${programs.slice(0, -1).join(', ')} and ${programs[programs.length - 1]}`, {
        note: 'The Academic Code and §5.2 state a transfer allowance after a finished program and one after an unfinished one, but not how two programs’ allowances combine, so every course from them waits for the DGS (Academic Code §4.6); the review request asks',
      });
    // The summary says a reason once, after the last course it holds — "Each
    // of …", since every reason is written for one course ("approved it in
    // advance", "from one of your earlier graduate programs").
    const eachOf = (names: readonly string[]): string => (names.length <= 1 ? names.join('') : `Each of ${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`);
    const heldFor = new Map<string, string[]>();
    for (const c of held) {
      const names = heldFor.get(heldReason(c)) ?? [];
      names.push(courseName(c.entry));
      heldFor.set(heldReason(c), names);
    }
    const left = new Map([...heldFor].map(([reason, names]) => [reason, names.length]));
    for (const c of held) {
      const reason = heldReason(c);
      left.set(reason, left.get(reason)! - 1);
      parts.push(`Waiting for the DGS: ${courseName(c.entry)}`, {
        note: `${courseName(c.entry)}: ${upper(reason)}; the review request asks`,
        ...(left.get(reason) === 0 ? { summary: `${eachOf(heldFor.get(reason)!)}: ${upper(reason)}` } : {}),
      });
    }
    if (unreviewed.length > 0) {
      // The credits the meter counts — converted from quarter or trimester
      // hours, or the DGS's nd_credits — not the transcript's figure
      // (credit-transfer review 2026-10-28, #66).
      const credits = unreviewed.reduce((sum, c) => sum + (c.effectiveCredits ?? c.entry.credits ?? 0), 0);
      parts.push(`Waiting for the DGS: ${unreviewed.map((c) => courseName(c.entry)).join(', ')} (${formatCredits(credits)} credits)`, {
        note: 'Send the review request from the Transcripts card',
        // The page's step: the emails leave it out — the advisor summary's
        // to-do already asks the student to send it (red-team RT-188, 2026-12-10).
        pageOnly: true,
      });
    }
    // Credit still in progress elsewhere is not counted yet — it waits for its
    // final grade (credit-transfer review 2026-10-28, #19).
    const inProgress = ctx.alloc.transfer.in_progress;
    // …and what has not begun is registered, not in progress (DGS 2026-12-24).
    const ahead = Math.min(inProgress, ctx.alloc.perCourse.filter((p) => p.course.tier === 'in_progress' && p.course.caps.includes('transfer') && !hasBegun(p.course.entry.term, ctx.today)).reduce((sum, p) => sum + p.countedRegular + p.countedOther, 0));
    parts.push(`${formatCredits(Math.max(0, counted - inProgress - outsideCap))} of the ${cap} credits you may transfer are counted${inProgress - ahead > 1e-9 ? `; ${formatCredits(inProgress - ahead)} in progress` : ''}${ahead > 0 ? `; ${formatCredits(ahead)} registered for a later semester` : ''}${provisional > 0 ? `; ${formatCredits(provisional)} more pending review` : ''}${outsideCap > 0 ? `, besides ${formatCredits(outsideCap)} on your Notre Dame record, counted in full` : ''}`, {
      note: capNote,
      // A number no document states must not read as a rule in the summary either.
      ...(capNote.includes('this page’s working limit') ? { summary: capNote.replace('this page’s working limit', 'the self-check’s working limit').replace(/ \(DGS [^()]*\)$/, '') } : {}),
    });
    // Only courses under §5.2's own cap belong on this row: Notre Dame
    // coursework taken as an undergraduate is filed as 'transfer' but is not
    // transfer credit (2026-09-10), and its lines used to be repeated here.
    const awarded = ctx.student.bachelorsAwarded;
    const excluded = ctx.alloc.perCourse.filter((p) => {
      const e = p.course.entry;
      if (e.origin !== 'transfer' || e.degreeLevel === 'bachelors' || p.excluded <= 0) return false;
      // Notre Dame coursework that is not transfer credit (own MSCSE,
      // non-degree, before admission) is not this card's (credit-transfer
      // review 2026-10-28, #24 — it was listed as a refused transfer, then
      // called "not transfer credit" two lines on).
      if (p.course.notTransferCredit === true) return false;
      // The second row of one course (P3-import-1 (c)): counted on its twin's line.
      if (p.course.superseded) return false;
      // Notre Dame coursework taken in or before the bachelor's award term went
      // down the undergraduate path, not §5.2's.
      if (awarded !== undefined && isNotreDameInstitution(e.institution) && compareTerm(e.term, awarded) <= 0) return false;
      // An unreviewed candidate the allocator happened to leave outside the
      // cap is not "over the cap" — the DGS decides which candidates transfer
      // (2026-09-06); the line already says "candidate", and so does this row.
      if (p.candidate === true) return false;
      return true;
    });
    // A course a cap admits in part says how much is out (DGS 2026-10-27: the
    // non-CSE nine cut INFO 6904 to one of its four credits).
    for (const p of excluded) {
      const whole = p.course.effectiveCredits ?? p.course.entry.credits;
      const part = p.excluded < whole - 1e-9 ? `${formatCredits(p.excluded)} of its ${formatCredits(whole)} ${whole === 1 ? 'credit' : 'credits'} ` : '';
      parts.push(`${courseName(p.course.entry)}: ${part}${p.excludedReason ?? 'not counted'}`);
    }
    if (status === 'not_applicable') {
      parts.push({ note: 'Nothing here needs a decision by the DGS — none of the courses you entered can transfer under §5.2, for the reason on each course’s line' });
    }
    // Accepted and recorded already: said as a fact, nothing to send (P3-import-1).
    if (onRecord.length > 0) {
      parts.push(`On your Notre Dame record as accepted transfer credit: ${onRecord.map((c) => courseName(c.entry)).join(', ')}`, {
        note: `The Graduate School approved this credit and recorded it (Academic Code §4.6), so it counts with no review or credit transfer request${transfers.some((c) => c.transferOutsideCap === true) ? ' — in full: no document states a transfer limit for your record, so this page’s working limit covers only the courses the DGS still decides (DGS 2026-10-11)' : ''}`,
      });
    }
    // A transferred-credit total on the Notre Dame record that covers the
    // courses counted from its school (nd-lump.ts, DGS 2026-12-26): accepted
    // and recorded, said as a fact with the courses it covers.
    const lumpCovered = countedTransfers.filter((c) => c.ndLump !== undefined && countsAnywhere(c));
    for (const cover of new Set(lumpCovered.map((c) => c.ndLump!))) {
      parts.push(
        `On your Notre Dame record as accepted transfer credit: ${formatCredits(cover.credits)} credits from ${cover.institution} (posted ${postedTerms(cover)}) — ${lumpCovered.filter((c) => c.ndLump === cover).map((c) => courseName(c.entry)).join(', ')}`,
        { note: 'The record names no course for these credits, and they cover every course this page counts from that university, so the Graduate School has approved and recorded those courses (Academic Code §4.6) — nothing to send' },
      );
    }
    // A `yes` in the course rules counts outright (2026-09-27); the Grad
    // Admin still records it, so the row says which courses to send — not
    // one a cap left no credit of (DGS 2026-10-27: TELE 5908, over the
    // non-CSE nine, is not submitted; its own line above says why).
    // …nor one whose Notre Dame retake is in progress: its request waits for
    // the retake's grade (DGS 2026-11-03, question 14's reading (3)), below.
    const approvedForAll = transfers.filter((c) => !c.superseded && c.transferable === 'yes' && c.ineligibleReason === undefined && c.approvalPending === undefined && c.ndPosting === undefined && c.ndLump === undefined && c.retakeHold === undefined && admitted(c) > 0);
    // Each course says whether it is recorded, and the processing note goes
    // with a line holding one that is not — the tick covers courses one by one
    // (review of the fixes, 2026-10-29: a ticked course read as still to send).
    const unrecorded = (c: (typeof transfers)[number]): boolean => !transferRecordedFor(ctx.student, c.entry);
    const named = (list: typeof transfers): string =>
      list.map((c) => (recorded || unrecorded(c) ? courseName(c.entry) : `${courseName(c.entry)} (recorded by the Grad Admin, as you ticked)`)).join(', ');
    if (approvedForAll.length > 0) {
      parts.push(`Approved by the DGS in the course rules: ${named(approvedForAll)}${recorded ? ' — recorded by the Grad Admin, as you ticked under Approvals (§5.2)' : ''}`, ...(recorded || !approvedForAll.some(unrecorded) ? [] : [{ note: upper(processWhen) }]));
    }
    // A case-by-case course the student ticked as approved counts and goes in
    // the request too, so the card names it (credit-transfer review
    // 2026-10-28, #51 — it appeared nowhere on the card).
    const approvedForMe = transfers.filter((c) => !c.superseded && needsApproval(c.transferable) && c.tickApproved === true && c.ineligibleReason === undefined && c.approvalPending === undefined && c.ndPosting === undefined && c.ndLump === undefined && c.retakeHold === undefined && admitted(c) > 0);
    if (approvedForMe.length > 0) {
      parts.push(`Approved by the DGS for you, as you ticked: ${named(approvedForMe)}${recorded ? ' — recorded by the Grad Admin, as you ticked under Approvals (§5.2)' : ''}`, ...(recorded || approvedForAll.some(unrecorded) || !approvedForMe.some(unrecorded) ? [] : [{ note: upper(processWhen) }]));
    }
    // A Notre Dame retake of a transferred attempt in progress (DGS
    // 2026-11-03, question 14's reading (3): option (b)): the attempt counts,
    // and its credit transfer request waits for the retake's grade.
    const retakeHeld = transfers.filter((c) => !c.superseded && c.retakeHold !== undefined && c.ineligibleReason === undefined && c.approvalPending === undefined && c.ndPosting === undefined && admitted(c) > 0);
    retakesNow = retakeHeld.filter((c) => hasBegun(c.retakeHold!, ctx.today)).map((c) => courseName(c.entry));
    for (const c of retakeHeld) {
      parts.push(`${courseName(c.entry)}: its credit transfer request waits for your ${termLabel(c.retakeHold!)} retake’s grade`, {
        note: 'A passing retake replaces this attempt, so no transfer is needed; if the retake is not passed, send the credit transfer request then',
      });
    }
    const toSend = countedTransfers.filter((c) => c.ndPosting === undefined && c.ndLump === undefined && unrecorded(c));
    onlyRetakesLeft = !recorded && toSend.length > 0 && toSend.every((c) => c.retakeHold !== undefined);
    if (pending.length === 0 && counted > 0 && !recorded && !onlyRetakesLeft) {
      // With the box already ticked, "then tick" points at a box that is
      // ticked: the tick covers the courses it was given for, and a course
      // ruled or added later is still to record (DECISIONS 2026-10-29, batch 7
      // (a)). Name what it does not cover and how to cover it (red-team
      // RT-066, 2026-12-10); a click on the ticked box never adds a course.
      const uncovered = toSend.filter((c) => c.retakeHold === undefined).map((c) => courseName(c.entry));
      const listed = uncovered.length <= 1 ? uncovered.join('') : `${uncovered.slice(0, -1).join(', ')} and ${uncovered[uncovered.length - 1]}`;
      parts.push({
        note:
          ctx.student.attestations.transferRecorded === true && uncovered.length > 0
            ? `Final once the Graduate School has approved the transfer and the Grad Admin has recorded it (§5.2, criterion 5) — your tick of “The Graduate School approved my transfer credit” under Approvals does not cover ${listed}: once the Grad Admin has recorded ${uncovered.length === 1 ? 'it' : 'them'}, untick that box and tick it again`
            : 'Final once the Graduate School has approved the transfer and the Grad Admin has recorded it (§5.2, criterion 5) — then tick “The Graduate School approved my transfer credit” under Approvals',
      });
    }
    if (status !== 'met') {
      if (preApproved.length > 0) {
        parts.push(`Approved by the DGS: ${preApproved.map((c) => courseName(c.entry)).join(', ')}`, { note: `Final once the Graduate School has approved and the Grad Admin has recorded the transfer; ${processWhen}` });
      }
      for (const asks of new Set(tabApproval.map((c) => c.coursesTabApproval!))) {
        parts.push(`Approved for transfer in the course rules, waiting on the course itself: ${tabApproval.filter((c) => c.coursesTabApproval === asks).map((c) => courseName(c.entry)).join(', ')} — ${asks} (${ctx.student.program === 'mscse' ? '§3.2' : '§4.2'})`);
      }
      if (caseByCase.length > 0) {
        parts.push(
          `Waiting for the DGS’s approval, decided case by case: ${caseByCase.map((c) => courseName(c.entry)).join(', ')}`,
        );
      }
      // A row whose transferable cell is blank is none of the three above, and
      // used to go unnamed here (found reviewing the dgs_approval change).
      if (listedUndecided.length > 0) {
        parts.push(
          `Listed in the course rules, decision still open: ${listedUndecided.map((c) => courseName(c.entry)).join(', ')}`,
        );
      }
    }
  }
  // A transferred-credit total on the Notre Dame record that covers nothing
  // (nd-lump.ts, DGS 2026-12-26): fewer credits than are counted from its
  // school — the record cannot say which courses they are — or a school with
  // no course entered here. Said as a fact; nothing is counted on it.
  for (const { cover, counted, entered } of ctx.ndLumps?.uncovered ?? []) {
    const shown = `On your Notre Dame record: ${formatCredits(cover.credits)} credits transferred from ${cover.institution} (posted ${postedTerms(cover)})`;
    parts.push(
      entered ? `${shown}, fewer than the ${formatCredits(counted)} counted here from there` : `${shown} — no course entered here is from a university by that name`,
      {
        note: entered
          ? 'The record names no course for these credits, so this page cannot tell which of the courses are recorded: the credit transfer request lists them all, and the Grad Admin can tell which are on your record'
          : 'The record names no course for these credits. If that university’s transcript is not imported yet, import it (Transcripts card) so its courses can be counted; if it is, it prints the name differently, so its courses are not read as recorded — the credit transfer request lists them, and the Grad Admin can tell which are on your record',
      },
    );
  }
  // The student's own Notre Dame MSCSE (Graduate School through the DGS,
  // 2026-09-22; DGS 2026-10-03: "the graduate school treats MS and PhD the
  // same graduate program"): its coursework is Ph.D. coursework, not transfer
  // credit, and is not on this row.
  const ndMasters = ctx.classified.filter((c) => c.ndMastersCredit && !c.superseded);
  if (ndMasters.length > 0) {
    parts.push({ note: `Your Notre Dame MSCSE courses (${ndMasters.map((c) => courseName(c.entry)).join(', ')}) are not transfer credit, so they are not counted here: the Graduate School treats the CSE MSCSE and Ph.D. as one graduate program, so MSCSE coursework not applied to your bachelor’s degree counts as Ph.D. coursework — outside this allowance and with no transfer approval. Each course’s own line shows how it counts` });
  }
  // The counted transfer courses (2026-09-06) — the card's own list. The
  // credit transfer request reads the report's `transferCredits` and submits only
  // the decided courses the cap admits (policy review round 3,
  // P3-prior-programs-5); held ones go through the DGS's own recommendation.
  // …and the posted credit outside the working limit (P4-transfer-2), which
  // left this list when it left the cap (round 5, item 8; DGS 2026-10-14).
  const transferSatisfied = countedCourseIds(ctx, (p) => (p.course.caps.includes('transfer') || p.course.transferOutsideCap === true ? p.countedRegular : 0));
  return {
    id: opts.id,
    ...(transferSatisfied.length > 0 ? { satisfiedBy: transferSatisfied } : {}),
    group: opts.group,
    // The same row governs prior Ph.D. coursework (red-team wording table, 2026-09-12).
    title: 'Transfer credit from prior graduate study',
    shortTitle: 'Transfer credit (§5.2)',
    status,
    // An allowance has nothing to "meet": the pill says what is happening
    // (DGS 2026-09-27) — "Waiting for the DGS" while a course is unreviewed,
    // and (2026-10-03) "Graduate School approval pending" once the DGS has
    // decided and only §5.2's criterion 5 is left.
    ...(status === 'needs_dgs_review'
      ? { statusLabel: 'Waiting for the DGS' }
      : status === 'in_progress' && transfers.length > 0 && !transfers.some((c) => !c.superseded && c.approvalPending) && !onlyRetakesLeft
        ? { statusLabel: 'Graduate School approval pending' }
        : {}),
    // A request that waits only for a retake's grade: the retake is what is
    // under way, and the row names it (DGS 2026-12-24).
    ...(status === 'in_progress' && onlyRetakesLeft && retakesNow.length > 0 ? { underWay: retakesNow } : {}),
    ...joinedDetail(parts),
    citation: { section: opts.section, quote },
  };
}
