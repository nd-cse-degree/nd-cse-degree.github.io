// The "Copy summary for advisor" email — pure string building over an
// AuditReport (no DOM), in two clipboard flavors: plain text, and HTML that
// pastes cleanly into Gmail/Outlook (layout tables, inline styles only — email
// clients drop stylesheets).
//
// Shape (DGS request 2026-09-06, replacing the attention-first design of the
// same morning): the requirements in HANDBOOK ORDER — one section per group
// (§2.2–2.3, §4.2, §4.3, §4.4, §4.5, §4.7; §3.x for the M.S.), each row
// in the page's own colour — the Grad Admin requests' style, since 2026-09-28
// (DGS: "Use the same style as in the texts for Grad Admin"): a badge in HTML,
// a [WORD] tag in text (green met, amber in progress, grey not met, red
// overdue, blue conditionally met — email-html.ts), with its "why" and its
// deadline (semesters, DGS 2026-09-05) on a line of its own, highlighted when
// it falls in this semester or the next, or has passed; then three TO-DO lists derived from
// the same rows: what the student, the advisor, the DGS (eligibility) and,
// since 2026-09-06, the Grad Admin (processing) each need to do.
//
// Since 2026-12-23 (DGS: the app was simplified and redesigned — "Did you
// update/simplify the 'Print' and advisor summary accordingly? … did you match
// the visual style of those with the current one of app?") each "why" is what
// the app's card shows and, of the sentences it folds behind "Relevant
// Policies", only those about this student (summaryWhy), and the HTML is drawn
// as the app draws its report: the navy
// panel with the counts and the credit bars, headings over a gold line, a
// status mark before each title and its pill after it (email-html.ts).
// Kept from the morning's design: the subject line with the headline facts,
// the one standing paragraph, the deadline footnote and the alpha notice; the
// re-voicing of the engine's student-facing details (`whyFor`, in
// email-why.ts since 2026-10-26: the requests to the Grad Admin need it too,
// while this file loads only when "Send summary to advisor" is
// clicked — app.ts imports it at that click).
import { semesterOf } from '../engine/requirements/context.ts';
import type { AuditReport, DetailPart, RequirementResult, Status, Student } from '../engine/types.ts';
import type { PendingDgsReview } from '../engine/review.ts';
import { exactCredits, formatCredits } from '../engine/credits.ts';
import { deadlineTermLabel, dueTermPhrase, termLabel, termOfDate } from '../engine/term.ts';
import { shortenAfterFirst } from './first-mention.ts';
import { decisionWording } from '../engine/decider.ts';
import { ADVISOR_FLAG, graduationSemesterSteps, waitsForEarlierDegrees } from './next-steps.ts';
import { ASK_TO_RECORD_QUALIFIER } from '../engine/requirements/phd.ts';
import { DUAL_PLAN_REASON, gpaText } from '../engine/requirements/shared.ts';
import { ACTION_HEADING, LOOK, STUDENT_LINE, esc, htmlCallout, htmlDateBlock, htmlHeading, htmlMessage, htmlPanel, htmlParts, htmlRequirementBlock, htmlSmallPrint, plural, programLabel, programShort, studentLineHtml, textRequirementBlock, type DeadlineAlert, type PanelCount, type StandingColor, upperHeading } from './email-html.ts';
import { SOFTWARE_NAME } from './brand.ts';
import { BETA_NOTICE, HANDBOOK_URL, formatYmdLong } from './handbook.ts';
import type { ProgramHistory } from './program-history.ts';
import { ALLOWANCE_METER_LEAD, coreArea, creditMeters, deadlineAlert, furthestBehind, headlineCounts, mastersApplicationOpen, meterText, openCounts, scoredRows, standingColor, statusWord, type HeadlineClass } from './report.ts';
import { msLimitPassedClause, whyFor, flatten, splitStatements, firstPerson, withoutPageForm } from './email-why.ts';
export { msLimitPassedClause, whyFor };
export { FILL_IN_STEP, unofficialTranscriptNote } from './email-html.ts'; // for the button, which loads this file and nothing else of the emails (app.ts advisorSummaryButton)

export interface AdvisorSummaryOptions {
  /** The day the page counts semesters and deadlines from (app.ts `todayIso`):
   * the summary names its semester, which “this semester” means here… */
  todayIso: string;
  /** …and the calendar's date, “as of …”; `todayIso` when left out. */
  printedIso?: string;
  entryTerm: string;
  /** The "Prior graduate study" choice as the page labels it. */
  priorStudy: string;
  gpa?: number;
  /** The Notre Dame programs (DGS 2026-09-28): `compact` for the subject,
   * `earlier` for the standing paragraph. Optional for older callers. */
  history?: ProgramHistory;
  /** The advisors' names from the Milestones card (DGS 2026-09-22): the
   * salutation names them — "Dear Prof. X and Prof. Y," — and the to-do
   * heading says "my advisors" when there are two. Empty = "Dear Advisor,". */
  advisors?: string[];
  /** The unofficial-transcript warning (email-html.ts unofficialTranscriptNote;
   * DGS 2026-10-03), when any imported external transcript was unofficial. */
  unofficialNote?: string;
  /** The transfers the credit transfer request carries (request-items.ts
   * advisorTransferList(requestItems(...)) — policy review round 3, P3-emails-1): the
   * same list, so a course still waiting for the DGS never reaches the Grad
   * Admin (2026-09-08). Optional for older callers. */
  transfers?: AdvisorTransfers;
  /** The courses the page's review request holds (reviewForSummary, red-team
   * RT-185): the approvals row lists only courses that count toward
   * something, and the email took its courses from that row alone. */
  review?: readonly AdvisorReviewCourse[];
  /** A Ph.D. student who transferred from the unfinished MSCSE: the term of the
   * transfer, which the qualifying exam's clocks count from (DGS 2026-10-03)
   * while every other deadline keeps the entry term (policy review round 3,
   * P3-text-ui-8, the optional footer). */
  qualifierFrom?: string;
  /** "Checked with: …" (src/ui/stamp.ts; DGS 2026-10-11, item 8): the
   * summary's last line. Optional for older callers. */
  stamp?: string;
  /** Where the courses came from, and that milestone dates and approval
   * ticks are the student's own (src/ui/provenance.ts sourcesLine; DGS
   * 2026-10-11, item 6): a line under the standing. */
  sources?: string;
  /** The transcripts the results are without (missing-transcripts.ts
   * `missingForSummary`; DGS 2026-12-27): after where the courses came from. */
  notImported?: string;
}

/** P3-emails-1: what the credit transfer request would carry. */
export interface AdvisorTransfers {
  courses: string[];
  /** The student ticked that the Grad Admin recorded the transfer. */
  recorded: boolean;
  /** §5.2: the request is considered only after the first semester (allocate.ts firstSemesterComplete). */
  firstSemesterDone: boolean;
}

/** The one standing sentence — program, entry term, earlier study, GPA — as
 * the advisor summary and the downloaded results page (results-page.ts, DGS
 * 2026-11-22) both say it. */
export function standingSentence(report: Pick<AuditReport, 'program' | 'noGpaYet'>, opts: Pick<AdvisorSummaryOptions, 'entryTerm' | 'priorStudy' | 'gpa'> & { withoutGpa?: boolean }): string {
  // Mid-sentence, lower-cased — not an acronym ("MSCSE at Notre Dame …", P3-prior-programs-6).
  const prior = /^[A-Z]{2}/.test(opts.priorStudy) ? opts.priorStudy : opts.priorStudy.charAt(0).toLowerCase() + opts.priorStudy.slice(1);
  // The results page Print downloads names no grade (DGS 2026-11-22). One
  // stop: the completed degree's label already ends in "Ph.D." (red-team
  // RT-182, 2026-12-10; the review request's guard, DECISIONS 2026-09-06).
  if (opts.withoutGpa) return `${programLabel(report.program)}; entered ${opts.entryTerm}; ${prior}${prior.endsWith('.') ? '' : '.'}`;
  return (
    `${programLabel(report.program)}; entered ${opts.entryTerm}; ${prior}; ` +
    // As the §2.2 card prints it — never rounded up past the minimum (2.996
    // stays 2.996; policy review round 3, P3-cse-1-2-1, DGS 2026-10-06).
    // The first semester, no grade yet: no GPA exists (DGS 2026-10-14).
    `${report.noGpaYet ? 'no GPA yet' : `cumulative GPA ${opts.gpa !== undefined ? gpaText(opts.gpa) : 'not entered yet'}`}.`
  );
}

export function advisorSummary(report: AuditReport, opts: AdvisorSummaryOptions): { text: string; html: string; subject: string } {
  const rows = report.requirements;
  // Counts as the page's headline counts them (scoredRows, report.ts).
  const scored = scoredRows(report);
  const count = (status: Status) => scored.filter((r) => r.status === status).length;
  const n = {
    met: report.summary.met,
    scored: report.summary.scored,
    waiting: count('needs_dgs_review'),
    overdue: scored.filter((r) => r.status === 'unmet' && r.deadline?.state === 'overdue').length,
  };

  // What is still open, by the page's two words (DGS 2026-12-24): under way,
  // or not met; a passed deadline is said apart. The subject's numbers are the
  // ones in the line of counts below it (2026-12-23).
  const { notMet, inProgress: open, graduateSchool } = openCounts(report);
  const headlineFact =
    n.scored > 0 && n.met === n.scored
      ? mastersApplicationOpen(report) // not every requirement while it is open (red-team RT-307)
        ? 'all counted requirements met, master’s candidacy application open'
        : 'all checked requirements met'
      : open > 0 || notMet > 0 || graduateSchool > 0 || n.overdue > 0
        ? [...(open > 0 ? [`${plural(open, 'requirement')} in progress`] : []), ...(notMet > 0 ? [`${open > 0 ? notMet : plural(notMet, 'requirement')} not met`] : []), ...(graduateSchool > 0 ? [`${open + notMet > 0 ? graduateSchool : plural(graduateSchool, 'requirement')} waiting for the Graduate School`] : []), ...(n.overdue > 0 ? [`${plural(n.overdue, 'deadline')} passed`] : [])].join(', ')
        : `${n.met} of ${n.scored} met${n.waiting > 0 ? `, ${n.waiting} conditionally met` : ''}`;
  const subject = `Degree self-check — ${opts.history?.compact ?? `${programShort(report.program)}, entered ${opts.entryTerm}`} — ${headlineFact}`;
  const earlier = opts.history?.earlier ?? '';
  const printed = (opts.printedIso ?? opts.todayIso).slice(0, 10);
  const asOf = formatYmdLong(printed) ?? printed;
  const intro = `Here is my current standing from the ${SOFTWARE_NAME} tool, as of ${asOf} (current semester: ${termLabel(termOfDate(opts.todayIso))}).`;
  const standing = standingSentence(report, opts);
  // A deadline in this semester or the next is counted in the headline too
  // (DGS 2026-09-28), as the Grad Admin request counts it.
  const dueSoon = scored.filter((r) => ['this', 'next'].includes(deadlineAlert(r) ?? '')).length;
  // The app's own headline, count for count, with its dots' colours (HTML
  // only): until 2026-12-23 a passed deadline was counted under "in progress"
  // as well, and the numbers did not add up to their total.
  const counted: PanelCount[] = headlineCounts(report).map((c) => ({ text: c.cls === 's-met' ? c.label.replace(/ met$/, ' requirements met') : c.label, color: DOT[c.cls] }));
  const near = dueSoon > 0 ? `${plural(dueSoon, 'deadline')} in this semester or the next` : '';
  const counts = [...counted.map((c) => c.text), ...(near ? [near] : [])].join(' · ');

  // ---- sections in handbook order ----
  // The report's groups already follow the handbook (§2 → §3/§4 in order);
  // first-seen order keeps it. Informational rows and "does not apply" rows
  // are left out; the per-course sign-off list ("Approvals") feeds the to-do
  // lists instead of standing as a section. The date lines (`deadlineOnly`,
  // DGS 2026-12-19) are `not_applicable` too: they have no standing, and get
  // their own short block after it (dateRows, below).
  const listed = rows.filter((r) => !r.informational && r.status !== 'not_applicable' && r.group !== 'Approvals');
  // The dates the page shows and does not check (DGS 2026-12-19): the title,
  // its section and the line's own words in the student's voice — "Due by the
  // end of Spring 2030 — my semester 8" — with the line's plain
  // facts (an exam date as entered; when the exam can be scheduled). No status
  // word, no deadline alert and no to-do: the page does not know whether the
  // step is done.
  const dateRows = rows.filter((r) => r.deadlineOnly === true);
  const DATES_HEADING = 'Dates to keep in mind (not checked by the degree self-check)';
  const dateLines = (r: RequirementResult): string[] => {
    const parts = r.detailParts ?? [];
    const warns = parts.flatMap((p) => (typeof p === 'object' && 'warn' in p ? [p.warn] : []));
    const facts = parts.filter((p): p is string => typeof p === 'string');
    // "(approximate)" is said once, in the footnote under the lists — as for
    // the deadlines of the rows the page checks (DGS 2026-09-28).
    return [...(r.dueLine ? [r.dueLine.label.replace(/ \(approximate\)$/, '')] : warns.length > 0 ? warns : ['No date shown']), ...facts].map((l) => firstPerson(l.replace(/ \(approximate\)/g, '').replace(/\.$/, '')));
  };
  // Three met core-knowledge rows read as one line (DGS 2026-09-28: "collapse
  // groups of met rows"): the areas and their courses, nothing lost. With an
  // area open they are one row with its areas beneath, as the app's card has
  // had them since 2026-10-27 (DGS: "Wrap these into one 'Core knowledge'
  // category"): the word of the area furthest behind, and the deadline they
  // share said once instead of three times (2026-12-23).
  const core = listed.filter((r) => r.id.startsWith('phd.qualifier.core.'));
  const dated = core.filter((r) => deadlineOf(r) !== undefined);
  const oneDeadline = dated.every((r) => deadlineOf(r)!.text === deadlineOf(dated[0]!)!.text && deadlineOf(r)!.alert === deadlineOf(dated[0]!)!.alert);
  const collapsedCore: SummaryRow | undefined =
    core.length !== 3 || !oneDeadline // areas with different deadlines (none today) keep their rows
      ? undefined
      : core.every((r) => r.status === 'met')
        ? {
            ...core[0]!,
            id: 'phd.qualifier.core',
            title: 'Core knowledge: all three areas',
            detail: core.map((r) => `${coreArea(r)}: ${summaryWhy(r).replace(/^Satisfied by /, '').replace(/\.$/, '')}`).join('; ') + '.',
            detailParts: undefined,
            shortDetailParts: undefined,
          }
        : { ...furthestBehind(core), id: 'phd.qualifier.core', title: 'Core knowledge', deadline: dated[0]?.deadline, detail: '', detailParts: [], shortDetailParts: undefined, areas: core };
  const sectioned: SummaryRow[] = collapsedCore ? listed.flatMap((r) => (r.id === core[0]!.id ? [collapsedCore] : core.includes(r) ? [] : [r])) : listed;
  const sections: { heading: string; rows: SummaryRow[] }[] = [];
  for (const r of sectioned) {
    let s = sections.find((x) => x.heading === r.group);
    if (!s) {
      s = { heading: r.group, rows: [] };
      sections.push(s);
    }
    s.rows.push(r);
  }
  // An allowance follows its group's requirements, as on the page (under
  // Coursework since 2026-10-27).
  for (const s of sections) s.rows.sort((a, b) => Number(a.allowance === true) - Number(b.allowance === true));

  const todo = actionItems(report, opts.transfers, opts.review);
  const deadlineNote = listed.some((r) => deadlineOf(r) !== undefined) || dateRows.some((r) => r.dueLine !== undefined)
    ? // The page footer's words (policy review round 3, P3-text-ui-7): the
      // Graduate School calendar, and — after a transfer from the MSCSE — the
      // term the qualifying exam and the first-year seminars count from (DGS
      // 2026-10-03).
      `Deadlines are counted from ${opts.entryTerm}${opts.qualifierFrom ? ` — the qualifying exam’s and the first-year seminars’ from ${opts.qualifierFrom}, when I transferred into the Ph.D. —` : ''} and given by semester; they are approximate — the Graduate School calendar sets the exact dates.`
    : '';
  const statusNote = `Alpha version under testing. ${BETA_NOTICE} Checked against the CSE Graduate Studies Handbook (${HANDBOOK_URL}), together with the Graduate School’s Academic Code, DGS Handbook and 4+1 guidance.`;

  // The tag: the page's pill word (report.ts statusWord — the engine's
  // per-row label when it set one, e.g. "Qualifies"; else Overdue, Not
  // started, or the status word) in the page's pill colour (standingColor).
  // Since 2026-09-28 the same pair the Grad Admin request prints.
  // An allowance is a meter, not a verdict — as on the page since 2026-09-27
  // (DGS 2026-09-28: "let's use the meter"): "3 of 9 used", grey.
  const meterWord = (r: RequirementResult): string | undefined =>
    r.allowance ? (meterText(r) ?? r.statusLabel ?? 'Not used yet') : undefined;
  const tagFor = (r: RequirementResult): { word: string; color: StandingColor } => {
    const meter = meterWord(r);
    return meter ? { word: meter, color: 'grey' } : { word: statusWord(r), color: standingColor(r) };
  };
  // Met rows carry their Why too (DGS 2026-09-22): a one-line summary of what
  // met them. The "Courses counted" lists (2026-09-22), the bullet lists and
  // the seminar semesters (2026-09-23, morning) were all taken out again the
  // same day — DGS: "Advisors don't need to know the course details. Summary
  // in the why column is enough." The categories row names the groups only.
  const whyCell = (r: RequirementResult): string => (r.allowance ? summaryWhy(r).replace(ALLOWANCE_METER_LEAD, '') : summaryWhy(r));
  // The nearest open deadline (DGS 2026-09-28: the advisor's part first, with
  // the next deadline): the row and its semester phrase.
  // A deadline that has passed is never "next" — a Cannot-evaluate row keeps
  // its passed deadline (red-team RT-195, 2026-12-10), not only an unmet one.
  const nextDue = listed
    .filter((r) => deadlineOf(r) !== undefined && deadlineOf(r)!.alert !== 'passed' && r.deadline!.state !== 'overdue')
    .sort((a, b) => (a.deadline!.date < b.deadline!.date ? -1 : 1))[0];
  const nextDeadline = nextDue
    ? `Next deadline: ${firstPerson(nextDue.title)} (${nextDue.citation.section}) — ${deadlineOf(nextDue)!.text}${deadlineOf(nextDue)!.alert ? ` (${deadlineOf(nextDue)!.alert} semester)` : ''}.`
    : '';
  // The DGS and Grad Admin lists print only when they hold something; two
  // headings announcing that two absent people have nothing to do were filler
  // for the advisor. One sentence keeps all four parties accounted for (trim
  // review 2026-09-18, P-9). The student and advisor lists always print.
  const nothingPending = (): string =>
    todo.dgs.length === 0 && todo.gradAdmin.length === 0
      ? 'Nothing is pending with the DGS or the Grad Admin.'
      : todo.dgs.length === 0
        ? 'Nothing is pending with the DGS.'
        : todo.gradAdmin.length === 0
          ? 'Nothing is pending with the Grad Admin.'
          : '';

  // The salutation names the advisors as the Milestones card has them (DGS
  // 2026-09-22: "Prof. X and Prof. Y"); with no name entered, "Dear Advisor,".
  // "Prof." before a name typed without a title (DGS 2026-09-23): a name that
  // already starts with Prof./Professor/Dr. is left as typed.
  const advisors = (opts.advisors ?? []).map((n) => n.trim()).filter(Boolean).map(withTitle);
  const twoAdvisors = advisors.length > 1;
  const salutation = advisors.length > 0 ? advisors.join(' and ') : 'Advisor';

  // ---- plain text ----
  // The row as a block (DGS 2026-09-28, evening): the [WORD] tag and the
  // title on one line, the deadline and the why indented beneath it — the
  // same block the Grad Admin request prints (email-html.ts).
  const line = (r: SummaryRow): string => {
    const tag = tagFor(r);
    const due = deadlineOf(r);
    const why = whyCell(r);
    const areas = (r.areas ?? []).map((a) => `[${tagFor(a).word.toUpperCase()}] ${coreArea(a)}${whyCell(a) ? `: ${whyCell(a)}` : ''}`);
    // The title in the student's voice too: three cap rows say "your bachelor’s
    // degree" on the page (red-team RT-316, 2026-12-10).
    return textRequirementBlock({ word: tag.word, title: firstPerson(r.title), section: r.citation.section, lines: [...(why ? [`Why: ${why}`] : []), ...areas], deadline: due }, '  ');
  };
  const todoText = (heading: string, items: string[]) =>
    `${heading}\n${items.length > 0 ? items.map((i) => `- ${i}`).join('\n') : '- Nothing at the moment.'}\n\n`;
  const pendingText = nothingPending();
  // The same skeleton as the other two emails (DGS 2026-09-28): the student
  // line, the standing, then the reader's own numbered actions — what I need
  // from my advisor — and the next deadline, BEFORE the standing list; my
  // own to-dos and the other parties' after it. Sign-off before the
  // footnotes (trim review 2026-09-18, P-73).
  const actionsTitle = `${ACTION_HEADING} — what I need from you, my advisor${twoAdvisors ? 's' : ''}`;
  const actionsHeading = actionsTitle.toUpperCase();
  const actionsText = `${actionsHeading}\n${todo.advisor.length > 0 ? todo.advisor.map((i, k) => `${k + 1}. ${i}`).join('\n') : 'Nothing at the moment.'}\n\n`;
  const text =
    `Subject: ${subject}\n\nDear ${salutation},\n\n${STUDENT_LINE}\n\n${intro}\n${standing}\n${opts.sources ? `${opts.sources}\n` : ''}${opts.notImported ? `${opts.notImported}\n` : ''}${earlier ? `${earlier}\n` : ''}${opts.unofficialNote ? `${opts.unofficialNote}\n` : ''}${counts}.\n${nextDeadline ? `${nextDeadline}\n` : ''}\n` +
    actionsText +
    'MY STANDING, REQUIREMENT BY REQUIREMENT\n\n' +
    sections.map((s) => `${upperHeading(s.heading)}\n${s.rows.map(line).join('\n')}\n\n`).join('') +
    (dateRows.length > 0
      ? `${DATES_HEADING.toUpperCase()}\n${dateRows.map((r) => `  ${firstPerson(r.title)} (${r.citation.section})${dateLines(r).map((l) => `\n      ${l}`).join('')}`).join('\n')}\n\n`
      : '') +
    todoText('WHAT I NEED TO DO', todo.student) +
    (todo.dgs.length > 0 ? todoText('WHAT THE DGS NEEDS TO DO', todo.dgs) : '') +
    (todo.gradAdmin.length > 0 ? todoText('WHAT THE GRAD ADMIN NEEDS TO DO', todo.gradAdmin) : '') +
    (pendingText ? `${pendingText}\n\n` : '') +
    `Thank you!\n\n${deadlineNote ? `${deadlineNote}\n` : ''}${statusNote}\n${opts.stamp ? `${opts.stamp}\n` : ''}`;

  // ---- HTML ----
  // The app's report, drawn for a mail program (2026-12-23; email-html.ts):
  // the counts, the nearest deadline and the credit bars on the navy panel;
  // what the advisor is asked, set off; then one row per requirement under its
  // group's heading — the mark, the title, the pill, and the deadline and the
  // why beneath the title — and the dates the page does not check with their
  // calendar mark and no pill. The words and their order are the plain text's.
  const htmlRow = (r: SummaryRow): string => {
    const tag = tagFor(r);
    const due = deadlineOf(r);
    const why = whyCell(r);
    const inner = r.areas ? htmlParts(r.areas.map((a) => ({ title: coreArea(a), ...tagFor(a), line: whyCell(a) }))) : undefined;
    // The title in the student's voice (RT-316). The qualifier's components are its parts, as on the page.
    return htmlRequirementBlock({ word: tag.word, color: tag.color, title: firstPerson(r.title), section: r.citation.section, lines: why ? [why] : [], deadline: due, part: r.id.startsWith('phd.qualifier.'), meter: r.allowance === true, inner });
  };
  const htmlDate = (r: RequirementResult): string => {
    const [due, ...facts] = dateLines(r);
    return htmlDateBlock({ title: firstPerson(r.title), section: r.citation.section, due: due!, lines: facts });
  };
  const listHtml = (tag: 'ol' | 'ul', items: string[]): string => `<${tag} style="margin:8px 0 0;padding-left:24px">${items.map((i) => `<li style="margin:3px 0">${esc(i)}</li>`).join('')}</${tag}>`;
  const todoHtml = (heading: string, items: string[]): string => htmlHeading(heading) + listHtml('ul', items.length > 0 ? items : ['Nothing at the moment.']);
  const panel = htmlPanel({
    counts: counted,
    // One near deadline is the "Next deadline" itself: its line says when.
    lines: [...(dueSoon > 1 ? [`${near}.`] : []), ...(nextDeadline ? [nextDeadline] : [])],
    meters: creditMeters(report).map((m) => ({ label: m.label, value: m.value, share: m.need > 0 ? m.have / m.need : 0, done: m.have >= m.need })),
  });
  const actionsHtml = htmlCallout(actionsTitle, todo.advisor.length > 0 ? listHtml('ol', todo.advisor) : '<br>Nothing at the moment.');
  // The handbook's name is the link, as on the page; plain text prints the address.
  const statusHtml = esc(statusNote).replace(`CSE Graduate Studies Handbook (${esc(HANDBOOK_URL)})`, `<a href="${esc(HANDBOOK_URL)}" style="color:${LOOK.link}">CSE Graduate Studies Handbook</a>`);
  const html = htmlMessage(
    `<p>Subject: ${esc(subject)}</p><p>Dear ${esc(salutation)},</p>${studentLineHtml()}` +
      `<p>${esc(intro)}<br>${esc(standing)}${opts.sources ? `<br>${esc(opts.sources)}` : ''}${opts.notImported ? `<br><strong>${esc(opts.notImported)}</strong>` : ''}${earlier ? `<br>${esc(earlier)}` : ''}${opts.unofficialNote ? `<br><strong>${esc(opts.unofficialNote)}</strong>` : ''}</p>` +
      panel +
      actionsHtml +
      `<p style="margin:26px 0 -10px;page-break-after:avoid"><strong>My standing, requirement by requirement</strong></p>` +
      sections.map((s) => htmlHeading(s.heading) + s.rows.map(htmlRow).join('')).join('') +
      (dateRows.length > 0 ? htmlHeading(DATES_HEADING) + dateRows.map(htmlDate).join('') : '') +
      todoHtml('What I need to do', todo.student) +
      (todo.dgs.length > 0 ? todoHtml('What the DGS needs to do', todo.dgs) : '') +
      (todo.gradAdmin.length > 0 ? todoHtml('What the Grad Admin needs to do', todo.gradAdmin) : '') +
      (pendingText ? `<p>${esc(pendingText)}</p>` : '') +
      `<p>Thank you!</p>` +
      htmlSmallPrint([...(deadlineNote ? [esc(deadlineNote)] : []), statusHtml, ...(opts.stamp ? [esc(opts.stamp)] : [])]),
  );
  // "Oral Candidacy Exam (OCE)" once per flavour, then "OCE" (2026-09-06 evening).
  return { text: decisionWording(report.program, shortenAfterFirst(text)), html: decisionWording(report.program, shortenAfterFirst(html)), subject: decisionWording(report.program, subject) };
}

/** The colour of each count of the headline (“not met” a grey dot, as its ring). */
const DOT: Record<HeadlineClass, StandingColor> = { 's-met': 'green', 's-needs_dgs_review': 'blue', 's-in_progress': 'amber', 's-unmet': 'red', 's-notmet': 'notmet', 's-cannot_evaluate': 'hollow' };

/** A row of the summary: a requirement, or the core-knowledge row with its
 * three areas beneath. */
interface SummaryRow extends RequirementResult {
  areas?: RequirementResult[];
}

/** A row's "why": the facts the app's card shows. The sentences the card
 * folds behind "Relevant Policies" — the rule, its source, the next step —
 * stay on the page (DGS 2026-12-23; the cards since 2026-10-03, the Grad
 * Admin's emails since 2026-10-28); they were over half of the text of the
 * Whys. An email has no fold to open, though, so what a folded sentence says
 * about THIS student is kept: the engine marks it (DetailPart `summary`, with
 * the part that is about them) — why a row waits, what broke a run, what was
 * refused and why. */
export function summaryWhy(r: RequirementResult): string {
  if (r.detailParts === undefined) return whyFor(r, false, true);
  const parts = r.detailParts.flatMap((p): DetailPart[] => (typeof p === 'string' || !('note' in p) ? [p] : p.summary === undefined ? [] : [p.summary === true ? p.note : p.summary]));
  return whyFor({ ...r, detailParts: parts }, false, true);
}

/** "Due by the end of Spring 2028" / "was due during Spring 2028": a
 * SEMESTER, never a date (DGS 2026-09-05); the footnote says once that
 * semesters are approximate, so the lines do not repeat it. The alert
 * (this semester, next semester, passed) is the page's (report.ts). */
function deadlineOf(r: RequirementResult): { text: string; alert: DeadlineAlert } | undefined {
  const alert = deadlineAlert(r);
  if (alert === null) return undefined;
  // The tense from the deadline itself, as the card words it: a Cannot-evaluate
  // row past its deadline "was due" too, without the "!! DEADLINE PASSED"
  // highlight, which stays the unmet row's (red-team RT-195, 2026-12-10).
  return { text: alert === 'passed' || r.deadline!.state === 'overdue' ? `was due ${dueTermPhrase(r.deadline!.date)}` : `Due ${dueTermPhrase(r.deadline!.date)}`, alert };
}

// ---------- the three to-do lists ----------

export interface ActionItems {
  student: string[];
  advisor: string[];
  /** Eligibility decisions only — rulings, extensions, confirmations. */
  dgs: string[];
  /** Processing — what the DGS has already decided (2026-09-06 evening). */
  gradAdmin: string[];
}

/** What each party needs to do, read off the requirement rows (DGS request
 * 2026-09-06). Each rule keys on a stable requirement id (audit.ts
 * REQUIREMENT_IDS) and the numbers in its detail; the per-course sign-off
 * list (shared.approvals) supplies the course-level items — a reason naming
 * the advisor is the advisor's, one naming the DGS (or a review) the DGS's,
 * and the student sends the review request. Nothing comes from a date line
 * (2026-12-19: the steps after the coursework are dates the page shows and
 * does not check) — except the DGS's item for a line whose date cannot be
 * shown because the rules sheet lacks its number. */
/** A course of the page's review request, as the summary names it. */
export interface AdvisorReviewCourse {
  courseId: string;
  /** The request's own reason, read as approvalItems reads a row's. */
  reason: string;
}

/** The review request's courses for the summary (red-team RT-185): the same
 * list the review card and Next steps draw (coursesNeedingDgsReviewFor), and
 * none while Next steps hold the review step back for the earlier degrees'
 * answer. */
export function reviewForSummary(pending: readonly PendingDgsReview[], student: Student, report: AuditReport): AdvisorReviewCourse[] {
  const earlierOnly = pending.length > 0 && pending.every((p) => p.kind !== 'nd');
  if (waitsForEarlierDegrees(report, student, earlierOnly)) return [];
  return pending.map((p) => ({ courseId: p.course.entry.courseId, reason: p.reason }));
}

export function actionItems(report: AuditReport, transfers?: AdvisorTransfers, review?: readonly AdvisorReviewCourse[]): ActionItems {
  const out: ActionItems = { student: [], advisor: [], dgs: [], gradAdmin: [] };
  const byId = new Map(report.requirements.map((r) => [r.id, r]));
  /** The detail as prose — the joined parts when the row carries them. */
  const textOf = (r: RequirementResult) => (r.detailParts ? r.detailParts.map((p) => flatten(p)).join('. ') : r.detail);
  const isOpen = (status: Status) => status === 'unmet' || status === 'in_progress';
  // "by the end of Spring 2030" / "before Fall 2034" / "during Spring 2028" —
  // the engine's semester phrases are complete adverbials; a passed deadline
  // is named as "the end of Spring 2030" / "Spring 2028".
  const due = (r: RequirementResult) =>
    r.deadline && r.deadline.state !== 'done'
      ? r.deadline.state === 'overdue'
        ? ` — the deadline (${deadlineTermLabel(r.deadline.date)}) has passed`
        : ` ${dueTermPhrase(r.deadline.date)}`
      : '';
  const overdue = (r: RequirementResult | undefined) => r?.deadline?.state === 'overdue' && r.status !== 'met';
  /** "14 of 60 credits complete" → 46 remaining, the ones being taken now and
   * the ones registered for a later semester included. Those two come from the
   * row's courses, not from its sentence (DGS 2026-12-24: it names them). */
  interface Remaining {
    left: number;
    total: number;
    inProgress: number;
    registered: number;
    registeredFor: string;
  }
  const remaining = (r: RequirementResult): Remaining | undefined => {
    const d = textOf(r);
    const m = /^(\d+(?:\.\d+)?) of (\d+(?:\.\d+)?) (?:credits|semesters)/.exec(d) ?? /: (\d+(?:\.\d+)?) of (\d+(?:\.\d+)?) semesters/.exec(d);
    if (!m) return undefined;
    const coming = (r.contributions ?? []).filter((c) => c.pending && c.kind === 'in_progress');
    const later = coming.filter((c) => c.startsIn !== undefined);
    const sum = (list: typeof coming): number => exactCredits(list.reduce((n, c) => n + c.credits, 0));
    // The printed figures are decimals: subtract on the credits' own grid
    // ("1.44 more", not "1.4399999999999977 more"; credit-transfer review
    // 2026-10-28).
    return { left: exactCredits(Number(m[2]) - Number(m[1])), total: Number(m[2]), inProgress: sum(coming.filter((c) => c.startsIn === undefined)), registered: sum(later), registeredFor: later.length > 0 ? semesterOf(later.map((c) => c.startsIn!)) : '' };
  };
  const cr = (k: number) => `${formatCredits(k)} more ${k === 1 ? 'credit' : 'credits'}`;
  // In progress covering everything left: "(all in progress)", not "6 more
  // credits (9 of them in progress)" — the row's in-progress sum is not
  // capped at what is left (red-team RT-190, 2026-12-10).
  const ipNote = (x: Remaining): string => {
    if (x.inProgress >= x.left) return ' (all in progress)';
    const rest = exactCredits(x.left - x.inProgress);
    const registered = Math.min(x.registered, rest);
    if (registered > 0 && registered >= x.left) return ` (all registered for ${x.registeredFor})`;
    const said = [...(x.inProgress > 0 ? [`${formatCredits(x.inProgress)} of them in progress`] : []), ...(registered > 0 ? [`${formatCredits(registered)}${x.inProgress > 0 ? '' : ' of them'} registered for ${x.registeredFor}`] : [])];
    return said.length > 0 ? ` (${said.join(', ')})` : '';
  };
  const section = (r: RequirementResult) => `(${r.citation.section})`;

  // Basic requirements.
  const gpa = byId.get('shared.gpa');
  if (gpa?.status === 'cannot_evaluate') out.student.push(`Report my cumulative GPA ${section(gpa)}.`);
  else if (gpa?.status === 'unmet') out.student.push(`Raise my cumulative GPA to the minimum ${section(gpa)}.`);
  else if (gpa?.status === 'needs_dgs_review') {
    // Two figures on either side of the minimum (shared.ts gpaRow): the page
    // sends the student to the DGS, so both lists say so (2026-12-23).
    out.student.push(`Ask the DGS to confirm my standing — my two cumulative GPA figures fall on either side of the minimum ${section(gpa)}.`);
    out.dgs.push(`Confirm whether my cumulative GPA meets the minimum ${section(gpa)}.`);
  }
  const advisor = byId.get('shared.advisor');
  // CSE §2.3 asks an M.S. student to "identify a thesis or project advisor"
  // and requires a Ph.D. student's "continuous advisor supervision" — the
  // card says so per program, and the email follows it (policy review round
  // 3, P3-cse-1-2-3).
  if (advisor && isOpen(advisor.status))
    out.student.push(
      report.program === 'phd'
        ? `Identify my faculty advisor — the Ph.D. requires continuous advisor supervision ${section(advisor)}.`
        : `Identify a thesis or project advisor ${section(advisor)}.`,
    );
  // The page asks it under Next steps too (next-steps.ts advisor.tenure).
  else if (advisor?.status === 'cannot_evaluate') out.student.push(`Answer in the self-check whether my ${report.program === 'mscse' ? 'thesis ' : ''}advisor is tenured or tenure-track CSE faculty ${section(advisor)}.`);
  else if (advisor?.status === 'needs_dgs_review') {
    // Not tenured or tenure-track CSE faculty (or not sure): the card's two
    // cases (shared.ts advisorCasesRule), so "Nothing is pending with the DGS"
    // cannot print beside the advisor row's "ask the DGS" (policy review
    // round 4, P4-phd-6; DGS 2026-10-12).
    const thesis = report.program === 'mscse' ? 'thesis ' : '';
    out.student.push(`If my ${thesis}advisor is tenured or tenure-track in another Notre Dame department, ask the DGS to approve them; if not, add a tenured or tenure-track co-advisor (${advisor.citation.section}; department policy).`);
    out.dgs.push(`Approve my ${thesis}advisor if they are tenured or tenure-track in another Notre Dame department ${section(advisor)}.`);
  }

  // §2.3: a co-advisor who is not tenured or tenure-track CSE faculty needs the
  // research advisor's written request — the reader's own errand, which the
  // list of what is asked of them never held (2026-12-23).
  const coAdvisor = (report.reviewFlags ?? []).map((f) => /^Co-advisor’s approval: (.+?) — /.exec(f)?.[1]).find((name) => name !== undefined);
  if (coAdvisor !== undefined) out.advisor.push(`Send the DGS a written request to approve ${coAdvisor === 'my advisor' ? 'my co-advisor' : `${coAdvisor} as my co-advisor`} (§2.3).`);

  // Credits.
  for (const [id, what] of [
    ['ms.credits.total', 'toward the total-credit requirement'],
    ['phd.credits.total', 'toward the total-credit requirement'],
    ['ms.credits.regular', 'of regular courses'],
    ['phd.credits.regular', 'of regular courses'],
    ['ms.credits.project', 'of project or thesis work'],
    ['phd.credits.nd', 'at Notre Dame'],
  ] as const) {
    const r = byId.get(id);
    if (!r || !isOpen(r.status)) continue;
    const x = remaining(r);
    // Every credit already counted, the row waiting only on how one counts: no
    // "Complete 0 more credits" (the row's own detail says what it waits for).
    if (x && x.left <= 0) continue;
    out.student.push(x ? `Complete ${cr(x.left)} ${what}${ipNote(x)} ${section(r)}.` : `Complete the ${r.title.toLowerCase()} ${section(r)}.`);
  }
  const seminar = byId.get('phd.seminar');
  if (seminar && isOpen(seminar.status)) {
    const notYet = [...textOf(seminar).matchAll(/([A-Z]{2,5} \d{5}): not yet/g)].map((m) => m[1]);
    // A seminar taken but refused by a semester's maximum is not retaken: its
    // remedy is the overload tick or a corrected row (review of the fix, 2026-10-29).
    // Only a semester's maximum has the overload for its remedy, one per
    // semester; another cap's refusal goes to the DGS (review of the fixes, 2026-10-29).
    const refused = [...textOf(seminar).matchAll(/([A-Z]{2,5} \d{5}): taken ([A-Z][a-z]+ \d{4}), not counted( — [^.]*?maximum for [A-Z][a-z]+ \d{4})?/g)].map((m) => ({ id: m[1]!, term: m[2]!, byMaximum: m[3] !== undefined }));
    const overloads = refused.filter((r) => r.byMaximum);
    const others = refused.filter((r) => !r.byMaximum);
    const terms = [...new Set(overloads.map((r) => r.term))];
    if (overloads.length > 0)
      out.student.push(`Tick the credit overload approved for ${terms.join(' and ')}, or correct ${terms.length === 1 ? "that semester's" : "those semesters'"} rows — ${overloads.map((r) => r.id).join(' and ')} ${overloads.length === 1 ? 'is' : 'are'} not counted (Academic Code §3.8).`);
    if (others.length > 0) out.student.push(`Ask the DGS about ${others.map((r) => `${r.id} (taken ${r.term})`).join(' and ')} — taken but not counted, so the research seminar is not met ${section(seminar)}.`);
    if (notYet.length > 0 || refused.length === 0)
      out.student.push(
        notYet.length > 0
          ? `Take ${notYet.join(' and ')} — the research seminar${overdue(seminar) ? `; its deadline has passed, so ask the DGS about taking ${notYet.length === 1 ? 'it' : 'them'} now` : ''} ${section(seminar)}.`
          : `Complete the research seminar credits ${section(seminar)}.`,
      );
    // …and what is asked of the DGS is in the DGS's list, as for the qualifier.
    if (notYet.length > 0 && overdue(seminar)) out.dgs.push(`Decide whether I may take ${notYet.join(' and ')} after the first year ${section(seminar)}.`);
  } else if (seminar?.status === 'needs_dgs_review' && seminar.completedLate) {
    // Passed after the first year: the DGS confirms it (P4-phd-2).
    out.dgs.push(`Confirm my research seminar taken after the first year ${section(seminar)}.`);
  }

  // Residence and time.
  // The Ph.D. run's length as its card title states it — the Parameters value
  // (P4-data-5), never a literal four (red-team RT-141).
  const phdRunWord = (r: RequirementResult) => /^(\S+) consecutive/.exec(r.title)?.[1]?.toLowerCase() ?? 'the required';
  for (const id of ['ms.residency', 'phd.residency'] as const) {
    const r = byId.get(id);
    if (!r || !isOpen(r.status)) continue;
    // The Ph.D.'s run counts from the run still going (red-team RT-184): a
    // part-time fall or spring restarts it, so the longest run on the record
    // the row states can be one that has ended.
    const run = r.consecutiveRun;
    const x = run ? (run.ongoing > 0 ? { left: run.need - run.ongoing } : undefined) : remaining(r);
    // "2 of 4 semesters", then "four consecutive semesters": the run on the
    // row has ended, and a new one starts from its first semester (2026-12-23).
    const ended = run !== undefined && run.ongoing === 0 && Number(/so far: (\d+) of /.exec(textOf(r))?.[1] ?? 0) > 0;
    out.student.push(
      x
        ? `Register full-time for ${x.left} more consecutive semester${x.left === 1 ? '' : 's'} ${section(r)}.`
        : `Register full-time for ${id === 'ms.residency' ? 'one semester (or one summer session)' : `${phdRunWord(r)} consecutive semesters${ended ? ' — my earlier run has ended' : ''}`} ${section(r)}.`,
    );
  }
  // No item for the time limit, the MSCSE's thesis or project, the research
  // component, the Oral Candidacy Exam, the admission to candidacy or the
  // defense since 2026-12-19 (DGS: the page checks the course-relevant
  // requirements; the steps after them show their date only — the summary's
  // "Dates to keep in mind" block). Until then each had its to-dos here.

  // Ph.D. qualifier.
  const qualifier = byId.get('phd.qualifier');
  // The card counts the course components — core knowledge and
  // specialization — since 2026-12-19, so its item names them ("Complete all
  // three qualifier components" until then).
  if (qualifier && isOpen(qualifier.status)) {
    if (overdue(qualifier)) {
      out.student.push(`Complete the remaining qualifier course components${due(qualifier)}; ask the DGS about an extension ${section(qualifier)}.`);
      out.dgs.push(`Decide whether to extend the qualifier deadline ${section(qualifier)}.`);
    } else {
      out.student.push(`Complete the qualifier’s course components (core knowledge and specialization)${due(qualifier)} ${section(qualifier)}.`);
      // Courses in progress that end after the deadline, said while there is
      // time to ask (red-team RT-256, 2026-12-10).
      const late = ['phd.qualifier.core.os', 'phd.qualifier.core.algorithms', 'phd.qualifier.core.architecture', 'phd.qualifier.categories']
        .map((id) => byId.get(id))
        .filter((r): r is RequirementResult => r?.endsAfterDeadline !== undefined);
      if (late.length > 0 && qualifier.deadline) {
        const what = late.map((r) => {
          const names = r.completingCourses ?? [];
          return `${names.length > 0 ? names.join(' and ') : 'the courses in progress'} ${names.length === 1 ? 'ends' : 'end'} in ${termLabel(r.endsAfterDeadline!)}`;
        });
        out.student.push(`Ask the DGS about extending my qualifier deadline: ${what.join('; ')}, after ${deadlineTermLabel(qualifier.deadline.date)} ${section(qualifier)}.`);
        out.dgs.push(`Decide whether to extend my qualifier deadline ${section(qualifier)}.`);
      }
    }
  } else if (qualifier?.status === 'needs_dgs_review' && qualifier.completedLate) {
    // Every part done, one after the four semesters (P3-cse-4a-2, DGS
    // 2026-10-06): the DGS confirms the extension.
    const lateParts = ['phd.qualifier.core.os', 'phd.qualifier.core.algorithms', 'phd.qualifier.core.architecture', 'phd.qualifier.categories']
      .map((id) => byId.get(id))
      .filter((r): r is RequirementResult => r?.completedLate === true)
      .map((r) => `${r.id === 'phd.qualifier.categories' ? 'the specialization courses' : `the ${r.title.replace(/^Core knowledge:\s*/, '')} core-knowledge course`}${r.completedIn ? ` in ${termLabel(r.completedIn)}` : ''}`);
    if (lateParts.length > 0)
      out.dgs.push(`Confirm that you extended my qualifier deadline — I completed ${lateParts.length === 1 ? lateParts[0] : `${lateParts.slice(0, -1).join(', ')} and ${lateParts[lateParts.length - 1]}`} after it ${section(qualifier)}.`);
  }
  for (const [id, area] of [
    ['phd.qualifier.core.os', 'Operating Systems'],
    ['phd.qualifier.core.algorithms', 'Algorithms'],
    ['phd.qualifier.core.architecture', 'Computer Architecture'],
  ] as const) {
    const r = byId.get(id);
    if (!r) continue;
    if (isOpen(r.status)) out.student.push(`Pass a course that covers ${area} — core knowledge ${section(r)}.`);
    // A course done late is the qualifier's question above, not a course to confirm.
    else if (r.status === 'needs_dgs_review' && !r.completedLate) out.dgs.push(`Confirm the ${area} core-knowledge course named in the review request ${section(r)}.`);
  }
  const categories = byId.get('phd.qualifier.categories');
  if (categories && isOpen(categories.status)) {
    // "CSE 60111 (B-) is below the B floor — retake it …" (2026-09-26); the
    // older "below the B floor: CSE 60111 (B-) — …" still parses. A retake
    // under way or registered for later (phd.ts: "… — your retake in Fall 2026
    // is in progress", "… — you are registered to retake it in Spring 2027")
    // is passed, not arranged again (2026-12-23).
    const text = textOf(categories);
    const retakes = [...text.matchAll(/(?:^|\. )([^.(]+?) \([^()]*\) is below the ([A-Z][+-]?) floor — (?:your retake in ([A-Z][a-z]+ \d{4}) is in progress|you are registered to retake it in ([A-Z][a-z]+ \d{4}))/g)];
    for (const m of retakes) out.student.push(`Pass my ${m[3] ?? m[4]} retake of ${m[1]!.trim()} with a ${m[2]} or higher ${section(categories)}.`);
    const below = /(?:^|\. )([^.]+?) (?:is|are) below the [A-Z][+-]? floor — (?!your retake|you are registered)/.exec(text) ?? /below the [A-Z][+-]? floor: ([^—]+)/.exec(text);
    if (below) out.student.push(`Retake or replace ${below[1]!.trim()} — a specialization course below the grade floor ${section(categories)}.`);
    // The card's own title, which reads the sheet's numbers (item 30 (b)) —
    // beside a retake too, unless the courses in progress or registered complete
    // it (`completingCourses`, the row's own answer; its words were read until
    // 2026-12-24).
    else if (retakes.length === 0 || categories.completingCourses === undefined) out.student.push(`Complete ${categories.title.charAt(0).toLowerCase()}${categories.title.slice(1)} ${section(categories)}.`);
  }
  // Processing — the Grad Admin's side (2026-09-06 evening): the MSCSE along
  // the way once its row is met, and the qualifier's completion once its
  // course components are done but no recorded date is entered. Each is its
  // own request since 2026-12-19, named here as the Grad Admin card names it.
  // Only once the student asked for it (DGS 2026-10-11, question 3a: option (b)).
  if (byId.get('phd.msAlongTheWay')?.status === 'met' && byId.get('phd.msAlongTheWay')?.statusLabel !== 'Qualifies') {
    out.gradAdmin.push('Process the MSCSE awarded along the way (§3.1, §4.5).');
    out.student.push('Send the Grad Admin the MSCSE along the way request (§3.1, §4.5).');
  }
  // The master's candidacy application, the MSCSE's or the MSCSE along the
  // way's (Academic Code §6.1.6; 2026-10-04): open while its row is.
  if (byId.get('shared.msCandidacy')?.status === 'unmet') {
    const late = msLimitPassedClause(report);
    out.student.push(`Ask the Grad Admin to submit the Application for Admission to Master’s Degree Candidacy by the Graduate School calendar’s deadline (Academic Code §6.1.6)${late}.`);
    out.gradAdmin.push(`Submit my Application for Admission to Master’s Degree Candidacy to the Graduate School (Academic Code §6.1.6)${late}.`);
  }
  // Once the course components are complete (P3-cse-4a-3; DGS 2026-10-07: option (a)).
  if (qualifier?.qualifierCourseComponentsDone === true && textOf(qualifier).includes(ASK_TO_RECORD_QUALIFIER)) {
    out.student.push('Ask the Grad Admin to record my qualifier’s completed course components (§4.4).');
    // The course components, whatever the card reads (DGS 2026-12-19: the research component is not checked).
    out.gradAdmin.push('Record the qualifier’s completed course components once my request arrives (§4.4).');
  }

  // Course-level approvals — the per-course sign-off list.
  const approvals = byId.get('shared.approvals');
  // Waiting only on the Graduate School's approval of the dual-degree plan
  // (P3-dh-front-1-2-2; DGS Handbook §2.9): the student's errand, not the DGS's.
  const dualPlanCourses: string[] = [];
  const pendingCourses: string[] = [];
  for (const part of approvals?.detailParts ?? []) {
    // A statement — fact or note (the page folds notes, DGS 2026-10-03) — is
    // not a course list; the plan-of-study one still makes an advisor to-do.
    if (typeof part === 'string' || 'note' in part) {
      const statement = typeof part === 'string' ? part : part.note;
      if (/approved your coursework/.test(statement)) out.advisor.push(`Approve my coursework (${report.program === 'mscse' ? '§3.2' : '§4.2'}).`);
      continue;
    }
    if ('warn' in part || 'check' in part) continue; // a warning, or a condition, is not a course to chase
    for (const item of part.items) {
      const m = /^(.+?) \((.+)\)$/.exec(item);
      const reason = m ? m[2]! : '';
      // Several courses may share one reason on the row (2026-09-26); each
      // gets its own to-do here.
      for (const course of (m ? m[1]! : item).split(/,\s*/)) {
      const dual = DUAL_PLAN_REASON.exec(reason);
      if (dual && !dual[1]) {
        dualPlanCourses.push(course);
        continue;
      }
      pendingCourses.push(course);
      // Each list in its reader's own words (DGS 2026-09-28): the page's
      // reason is written for the student ("send the review request", "your
      // advisor"), and used to land verbatim in front of the advisor and the DGS.
      // A dual-degree course with a real DGS question after it: that question.
      const item = approvalItems(course, dual?.[1] ?? reason, report.program);
      if (item.advisor) out.advisor.push(item.advisor);
      if (item.incomplete) out.dgs.push(item.incomplete);
      if (item.dgs) out.dgs.push(item.dgs);
      }
    }
  }
  // The review request's courses the approvals row does not list — one that
  // counts toward nothing yet, such as an unlisted 50000-level course (red-team
  // RT-185, 2026-12-10): the page's request and first Next step name it, and
  // the email said "Nothing is pending with the DGS" beside them. Each list in
  // its reader's words, as above.
  for (const r of review ?? []) {
    if (pendingCourses.includes(r.courseId) || dualPlanCourses.includes(r.courseId)) continue;
    pendingCourses.push(r.courseId);
    const item = approvalItems(r.courseId, r.reason, report.program);
    if (item.advisor) out.advisor.push(item.advisor);
    if (item.incomplete) out.dgs.push(item.incomplete);
    if (item.dgs) out.dgs.push(item.dgs);
  }
  // One name per course: the approvals row lists a course under one lead, but
  // a course can reach here from more than one part, and this sentence is the
  // one the student emails (2026-09-07). The attach-transcripts reminder is
  // the student's own dialog's, not the advisor's (trim review 2026-09-18, P-37).
  const once = (list: string[]) => [...new Set(list)].join(', ');
  // The review request's items that are not a course or the advisor (a
  // readmission, a medical leave inside the residency run, time away on the
  // transcript …): the DGS answers
  // them, and the student sends the request — the email said "Nothing is
  // pending with the DGS" beside rows saying "ask the DGS" (round 5, item 24;
  // DGS 2026-10-14). Each is named by its heading — cut at its first
  // statement, sparing "Ph.D." (verification, emails-4).
  const otherFlags = (report.reviewFlags ?? []).filter((f) => !ADVISOR_FLAG.test(f)).map((f) => splitStatements(f.split(':')[0]!.split(' (')[0]!.trim())[0]!);
  if (pendingCourses.length > 0) {
    out.student.push(`Send the DGS the review request for ${once(pendingCourses)}${otherFlags.length > 0 ? `, with its ${otherFlags.length === 1 ? 'other item' : `${otherFlags.length} other items`}` : ''}.`);
  } else if (otherFlags.length > 0) {
    out.student.push('Send the DGS the review request.');
  }
  if (otherFlags.length > 0) out.dgs.push(`Answer my review request’s ${otherFlags.length === 1 ? 'item' : `${otherFlags.length} items`} besides the courses: ${otherFlags.join('; ')}.`);
  // Transfer credit the DGS has decided (a `yes` in the course rules, or the
  // tick on a case-by-case course) and the Grad Admin has still to submit
  // (policy review round 3, P3-emails-1; DGS 2026-10-06: "apply the suggested
  // handling"): read from the credit transfer request's own list. CSE §5.2: "A
  // student should send the credit transfer request to the Grad Admin and the
  // DGS will approve and make a recommendation to the Graduate School." Gone
  // once the student ticks that the Grad Admin recorded it.
  // Once the semester of graduation has begun, §5.2's window has closed: the
  // email says what the card and the credit transfer request say — was it sent in
  // time? — and before then it names that semester (policy review round 4,
  // P4-transfer-1; DGS 2026-10-12: "apply the suggested handling").
  if (transfers !== undefined && transfers.courses.length > 0 && !transfers.recorded) {
    const courses = once(transfers.courses);
    const closed = report.transferRequestWindowClosed;
    const graduating = report.graduation?.term;
    if (closed !== undefined) {
      out.student.push(`§5.2 considered a transfer request for ${courses} only before ${termLabel(closed)}, the semester I plan to graduate in — if mine was not sent before then, I will ask the DGS.`);
      out.gradAdmin.push(`Check whether the Transfer of Credits request for ${courses} was sent before ${termLabel(closed)}, the semester I plan to graduate in (§5.2).`);
    } else {
      out.student.push(
        `Send the Grad Admin the credit transfer request for ${courses} (§5.2)${transfers.firstSemesterDone ? '' : ' once my first semester is complete'} — before ${graduating !== undefined ? `${termLabel(graduating)}, the semester I plan to graduate in` : 'the semester my degree is conferred'}.`,
      );
      out.gradAdmin.push(`Submit the Transfer of Credits request to the Graduate School for ${courses} — recommended by the DGS (§5.2).`);
    }
  }
  if (dualPlanCourses.length > 0) {
    out.student.push(`Get the Graduate School’s approval of my dual-degree plan of study, which counts ${once(dualPlanCourses)} toward both degrees (DGS Handbook §2.9).`);
  }
  // The semester of graduation, as Next steps say it (red-team RT-312:
  // "The emails follow the page", DECISIONS 2026-10-07): an I that blocks the
  // conferral, the registration and ND Roll Call. A record with every row met
  // read "Nothing at the moment" beside them, and with no request for the Grad
  // Admin the summary is the only message the student sends.
  for (const step of graduationSemesterSteps(report)) out.student.push(firstPerson(step.text));

  // Missing rules-sheet parameters: the DGS's tool to fix.
  for (const r of report.requirements) {
    const m = /the rules sheet is missing '([^']+)'/.exec(textOf(r));
    if (r.status === 'cannot_evaluate' && m) out.dgs.push(`Add the missing parameter '${m[1]}' to the rules sheet so ${r.title.toLowerCase()} can be checked.`);
    // A date line whose number is missing shows no date and says "Ask the DGS
    // to add it" (2026-12-19) — so the DGS's list holds it too, and "Nothing
    // is pending with the DGS" never prints beside that sentence. Only a line
    // WITHOUT its date: the exam's line can show its date and still say that
    // a part of the coursework cannot be checked, and that part's own card
    // (Cannot evaluate, above) already asks for the number.
    else if (r.deadlineOnly && !r.dueLine && m) out.dgs.push(`Add the missing parameter '${m[1]}' to the rules sheet — without it a date under “Dates to keep in mind” cannot be shown.`);
  }
  return {
    student: dedupe(out.student),
    advisor: dedupe(out.advisor),
    dgs: dedupe(out.dgs),
    gradAdmin: dedupe(out.gradAdmin),
  };
}

/** The advisor's and the DGS's to-do for one course still waiting on them,
 * from the approvals row's reason (allocate.ts / review.ts wording). The
 * facts are read off the reason — unlisted, non-CSE, below the 60000 level,
 * case by case, a §5.2 recommendation — and each line is written for its
 * reader (DGS 2026-09-28). */
export function approvalItems(course: string, reason: string, program: 'mscse' | 'phd'): { advisor?: string; dgs?: string; incomplete?: string } {
  // A lapsed Incomplete (allocate.ts): the Graduate School's associate dean
  // extends one, so the DGS can only confirm what is on the record — as the
  // review request asks (review.ts). Its own line, and a second question on
  // the same course keeps its line too, so the Incomplete no longer
  // disappears behind an "Approve …" (policy review round 3, P3-emails-7).
  // A Spring 2020 student's reason carries Appendix A.1's clause between the
  // two (policy review round 4, P4-ac-1; DGS 2026-10-12): the same
  // confirmation, with the clause, never "Decide on".
  const lapsed = /^Incomplete \(I\) past its deadline\b.*?\(Academic Code §4\.4\)(; for students enrolled in Spring 2020[^;]*)?; the A?DGS confirms(?:; (.+))?$/.exec(reason);
  if (lapsed) {
    const incomplete = `Confirm whether the Graduate School extended my Incomplete in ${course}, or the grade was posted (Academic Code §4.4${lapsed[1] ? '; for students enrolled in Spring 2020, Appendix A.1 may give 60 days' : ''}).`;
    return { ...(lapsed[2] ? approvalItems(course, lapsed[2], program) : {}), incomplete };
  }
  const section = /\((§[^)]*)\)\s*$/.exec(reason)?.[1] ?? (program === 'mscse' ? '§3.2' : '§4.2');
  const unlisted = /not in the course rules/i.test(reason);
  // The sheet's case-by-case verdict ("needs advisor + DGS approval per
  // the course rules") says nothing of WHY: the course's own number and
  // subject do — it read "a course below the 60000 level" for every such
  // course, a 60000-level one outside CSE included (credit-transfer review
  // 2026-10-28, #16).
  const courseRulesCaseByCase = /advisor \+ [A-Z]+ approval per the course rules/.test(reason);
  const level = Number(/(\d)\d{4}\b/.exec(course)?.[1]);
  const nonCse = /outside CSE|non-CSE/i.test(reason) || (courseRulesCaseByCase && !/^\s*CSE\b/i.test(course));
  const below = /below the 60000|4xxxx|allowance for courses below/i.test(reason) || (courseRulesCaseByCase && (level === 4 || level === 5));
  const caseByCase = /case by case/i.test(reason) || (courseRulesCaseByCase && !below);
  // Credit already accepted on the Notre Dame record that the DGS confirms for
  // this student (P3-import-1, 2026-10-05) — nothing to recommend.
  const onRecord = /transfer credit on your Notre Dame record/i.test(reason);
  // Another university's Incomplete, held until it is graded (P3-ac-4-1, 2026-10-05).
  const outsideIncomplete = /graded I \(Incomplete\) at /.test(reason);
  const transfer = /§5\.2|transfer/i.test(reason) && !nonCse && !below;
  const what = nonCse ? ' — a course from outside CSE' : below ? ' — a course below the 60000 level' : '';
  const out: { advisor?: string; dgs?: string } = {};
  if (/advisor/i.test(reason)) out.advisor = `Approve ${course}${what ? `${what},` : ''} for my coursework (${section}).`; // "coursework", not "plan of study" (DGS 2026-10-09)
  // An unlisted course is the DGS's to enter, whatever else its reason says —
  // the review request's own reason reads "not in the course rules yet" alone
  // (red-team RT-185).
  if (unlisted || /DGS|review|rules sheet|transfer|case by case/i.test(reason)) {
    out.dgs = unlisted
      ? `Enter ${course} in the course rules — it is not listed yet${nonCse ? '; a course from outside CSE also needs my advisor’s approval' : ''} (${section}).`
      : caseByCase
        ? `Decide on ${course} for me — the course rules say case by case (${section}).`
        : outsideIncomplete
          ? `Decide on ${course} once its final grade is posted — it is graded I (Incomplete) at my previous university (§5.2).`
          : onRecord
            ? `Confirm that ${course}, already accepted as transfer credit on my Notre Dame record, counts toward this degree (§5.2).`
            : transfer
              ? `Recommend the transfer credit for ${course} (§5.2).`
              : /approval/i.test(reason)
                ? `Approve ${course} for me${what} (${section}).`
                : `Decide on ${course} — ${firstPerson(withoutPageForm(reason)).replace(/\.$/, '')}.`;
  }
  return out;
}

/** "Matthew Morrison" → "Prof. Matthew Morrison"; "Dr. Hu" / "Professor Hu" / "Prof. Hu" unchanged. */
export function withTitle(name: string): string {
  return /^(prof\.?|professor|dr\.?)\s/i.test(name) ? name : `Prof. ${name}`;
}

function dedupe(items: string[]): string[] {
  return [...new Set(items)];
}
