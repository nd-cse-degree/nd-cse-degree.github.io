// The deadline beside every date in the Milestones card (DGS 2026-10-04: "In
// the Milestones, next to all the dates, specify the deadlines."). Each one is
// the date the matching requirement row counts against — computed by the same
// helpers, so the card and the report cannot disagree — said without the
// row's state words. Nothing here changes a verdict. A deadline the record no
// longer has to meet (a form whose qualifier is complete) carries no state, so
// it is never shown as late or overdue. Since 2026-12-19 (DGS) the card holds
// the boxes of what the page checks, plus the Oral Candidacy Exam's date as a
// plain fact: its hint is the exam line's date, with no state at all.
import { deadlineHorizon, deadlinePoint as pointPhrase, dueByPhrase as duePhrase, endOfTerm, pastDeadline, compareTerm, termLabel } from '../term.ts';
import type { MilestoneDateKey, MilestoneDeadline, RequirementResult } from '../types.ts';
import { ordinalWord } from './context.ts';
import type { Ctx } from './context.ts';
import { eighthSemester, qualifierDeadline, qualifierExtensionClause, qualifierExtensionSemesters, qualifierPassedUnderPriorRules } from './phd.ts';

type Deadlines = Partial<Record<MilestoneDateKey, MilestoneDeadline>>;
type StateRule = MilestoneDeadline['state'] | false | 'auto';

/** A deadline and where a milestone dated `doneOn` (or not) stands against
 * it. `state: false` leaves the state out — for a deadline that is someone
 * else's to meet, one the record no longer has to meet, or one the record
 * cannot judge. `also` is a clause said while the deadline is still to be
 * met or was met, and left out once it has passed. */
function at(ctx: Ctx, iso: string, basis: string, doneOn: string | undefined, state: StateRule = 'auto', also?: string): MilestoneDeadline {
  const out: MilestoneDeadline = { due: duePhrase(iso), point: pointPhrase(iso), basis, date: iso, ...(also ? { also } : {}) };
  if (state === false) return out;
  if (state !== 'auto') return { ...out, state };
  // A deadline on a term's first day is already past on that day (RT-004).
  if (doneOn) return { ...out, state: pastDeadline(doneOn, iso) ? 'late' : 'done' };
  if (pastDeadline(ctx.today, iso)) return { ...out, state: 'overdue' };
  const horizon = deadlineHorizon(iso, ctx.today);
  return horizon ? { ...out, state: 'due_soon', horizon } : { ...out, state: 'open' };
}

/** The master's candidacy application has no date of its own (Academic Code
 * §6.1.6: "The applicable deadline is published in the Graduate School
 * calendar") — 2026-10-04. */
const MS_CANDIDACY_BASIS = 'No date of its own — by the Graduate School calendar’s deadline for the semester you graduate in (Academic Code §6.1.6)';

/** The Ph.D.'s milestones: the advisor, the qualifier's recorded completion,
 * the Oral Candidacy Exam and the master's candidacy application. The other
 * boxes left the card on 2026-12-19 (DGS: the page checks the course-relevant
 * requirements; what comes after shows its date only, under "Dates to keep in
 * mind") — the research component's pass and fail, the RCR training, the
 * admission to candidacy, the defense and the dissertation's submission. */
export function phdMilestoneDeadlines(ctx: Ctx, rows: readonly RequirementResult[]): Deadlines {
  const m = ctx.student.milestones;
  const out: Deadlines = {};
  // §2.3 sets no date for a Ph.D. advisor: "Continuous advisor supervision is
  // required throughout the duration of the Ph.D. program."
  out.advisorIdentified = { basis: 'No deadline of its own — continuous advisor supervision is required throughout the Ph.D. (§2.3)' };
  // The MSCSE along the way's candidacy application (2026-10-04).
  out.msCandidacyApplied = { basis: MS_CANDIDACY_BASIS };

  const fromTransfer = compareTerm(ctx.qualifierEntry, ctx.entry) !== 0;
  const qualifier = rows.find((r) => r.id === 'phd.qualifier');
  // Every part done, some after the deadline (P3-cse-4a-2, DGS 2026-10-06):
  // the request waits for the DGS's confirmation, and the box says so.
  const qualifierLate = qualifier?.completedLate === true;
  // The qualifier card counts the course components only since 2026-12-19, so
  // Met and "course components complete" are one state.
  const courseComponentsDone = qualifier?.status === 'met' || qualifier?.qualifierCourseComponentsDone === true;
  if (qualifierPassedUnderPriorRules(ctx)) {
    // The record is still asked for (the qualifier row: "If the completion is
    // not recorded yet, ask the Grad Admin to record it"); only its date is not.
    out.qualifierFormFiled = {
      basis: `No deadline of its own — you passed the qualifying examination under the earlier requirements${m.qualifierFormFiled ? '' : '; if the completion is not recorded yet, ask the Grad Admin to record it (§4.4)'}`,
    };
  } else {
    // §4.4: "Students must complete all three components of the qualifier
    // requirement within four (4) semesters of starting". The recorded
    // completion ("When the student has completed the qualifier course
    // requirement, they must notify the CSE DGS office by filing the
    // appropriate form") has no date of its own: once the qualifier's COURSE
    // components are complete — core knowledge, specialization and the nine
    // Notre Dame credits (policy review round 3, P3-cse-4a-3; DGS 2026-10-07:
    // option (a)) — the box says so instead of a date.
    const due = qualifierDeadline(ctx);
    const semesters = ctx.params.number('qualifier_deadline_semesters');
    if (courseComponentsDone) {
      out.qualifierFormFiled = { basis: `No deadline of its own — the qualifier’s course components are complete${m.qualifierFormFiled ? '' : '; ask the Grad Admin to record them'} (§4.4)` };
    } else if (qualifierLate) {
      out.qualifierFormFiled = { basis: `No deadline of its own — every part is done, some after the deadline${m.qualifierFormFiled ? '' : '; once the DGS confirms the extension, ask the Grad Admin to record the completion'} (§4.4)` };
    } else if (due !== undefined && semesters !== undefined) {
      const basis = `the qualifier’s ${semesters} semesters${fromTransfer ? ', counted from your transfer' : ''}${qualifierExtensionClause(qualifierExtensionSemesters(ctx), due.leaves)} (§4.4)`;
      out.qualifierFormFiled = at(ctx, due.effectiveDate, basis, m.qualifierFormFiled);
    }
  }
  // §4.5: "The candidacy exam must be taken before the end of the eighth
  // semester in the program." The exam's date is a plain fact since
  // 2026-12-19 — it opens the MSCSE along the way and the semester of
  // graduation — so the box carries the exam line's own date and no state:
  // nothing is late or overdue here ("Was due" once the semester has passed,
  // dated or not: the page does not judge the date against it).
  const oceSem = ctx.params.number('candidacy_deadline_semester');
  const oce = rows.find((r) => r.id === 'phd.candidacy')?.dueLine;
  if (oce && oceSem !== undefined) {
    const { effectiveSem, term } = eighthSemester(ctx, oceSem);
    const semester = effectiveSem !== oceSem ? `semester ${effectiveSem} — the ${ordinalWord(oceSem)}, extended; §4.5` : `semester ${effectiveSem}, §4.5`;
    out.candidacyPassed = { basis: `${oce.passed ? 'Was due' : 'Due'} by the end of ${termLabel(term)} (${semester}) — for your planning; the page does not check this date`, date: oce.date };
  }
  return out;
}

/** The MSCSE's milestones: the advisor and the master's candidacy
 * application. The thesis and project boxes left the card on 2026-12-19 (DGS)
 * — their date is the time-limit line's, under "Dates to keep in mind". */
export function msMilestoneDeadlines(ctx: Ctx): Deadlines {
  const m = ctx.student.milestones;
  const out: Deadlines = {};
  // §2.3: "M.S. students … are expected to identify a thesis or project
  // advisor by the end of their first semester, unless an exception is
  // granted by the ADGS." An advisor on record — dated or only named — is
  // done, as the advisor row reads it (an identification after the first
  // semester may be the ADGS's exception; the card does not call it late).
  const onRecord = !!(m.advisorIdentified || m.advisorName || m.advisorName2);
  out.advisorIdentified = at(ctx, endOfTerm(ctx.entry).date, 'your first semester (§2.3)', m.advisorIdentified, onRecord ? 'done' : 'auto');
  // Academic Code §6.1.6 dates the master's candidacy application by the
  // Graduate School calendar only (2026-10-04).
  out.msCandidacyApplied = { basis: MS_CANDIDACY_BASIS };
  return out;
}
