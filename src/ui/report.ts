// Renders an AuditReport: score dial, credit meters, requirement groups with
// status pills + deadline chips + § citations. (The "Copy summary for advisor"
// email lives in advisor-summary.ts — string building only, no DOM.)
import { creditsPhrase, formatCredits, formatCreditsShortOf } from '../engine/credits.ts';
import type { DeadlineAlert, StandingColor } from './email-html.ts';
import type { AuditReport, ConditionMark, Contribution, DetailPart, GlossaryNumbers, RequirementResult, Status } from '../engine/types.ts';
import { NOW_LEAD, countWord, gpaMinText, ordinalWord, semesterOf, titleCount, titleCountWord } from '../engine/requirements/context.ts';
import { sourceName, withoutCitations } from './citations.ts';
import { courseName } from '../data/external.ts';
import { DONE_SEMINAR_RE } from './words.ts';
import { el } from './dom.ts';
import { conditionMark } from './marks.ts';
import { isEmbedded } from './embed.ts';
import { siblingAnchorAttrs } from './sibling-links.ts';
import type { NextStep } from './next-steps.ts';
import { sliceWhole } from '../data/unicode.ts';

/** What the record calls for next (DGS 2026-09-27, clarity proposal 1),
 * handed in by renderReport / renderSummary and read by the dial and the
 * attention list. */
export interface NextInfo {
  steps: NextStep[];
  nearest?: string;
  /** How many requests to the Grad Admin are ready (request-items.ts `count`): the
   * all-met line asks for one only then (red-team RT-040). */
  requestCount?: number;
}

/** The line under the dial when everything checkable is met. It names a
 * request to the Grad Admin only while one is ready: since 2026-10-15 only a
 * major event makes one, and the line sat beside a card with nothing to send
 * and an inactive button (red-team RT-040, 2026-12-10). One request per
 * errand since 2026-12-19, so the line no longer names "the processing request". */
export function allMetSubline(requestCount: number | undefined, applicationOpen = false): string {
  // With the master's candidacy application open, not every check passes —
  // every counted one does (red-team RT-307, below).
  const lead = applicationOpen ? 'Every counted check passes' : 'All automatic checks pass';
  return requestCount !== undefined && requestCount > 0
    ? `${lead} — the DGS still confirms eligibility, and ${requestCount === 1 ? 'a request to the Grad Admin is ready: send it' : 'requests to the Grad Admin are ready: send them'} before you file.`
    : `${lead} — the DGS still confirms eligibility.`;
}

/** The Application for Admission to Master's Degree Candidacy is still open
 * on an MSCSE record (red-team RT-307, 2026-12-10). The row is not counted
 * (DECISIONS 2026-10-04: the headline's count does not jump), so the dial can
 * read 8/8 while it is open — and the headline said "All automatically
 * checkable items are currently satisfied" beside a card reading "Not
 * submitted yet". The headline, its subline and the advisor summary's
 * subject say what the 5-year card says in this state ("every counted
 * requirement", round 5 item 32; Academic Code §6.1.6 makes the application a
 * prerequisite of the degree). The engine's own test (audit.ts,
 * mastersApplicationOpen). */
export function mastersApplicationOpen(report: Pick<AuditReport, 'program' | 'requirements'>): boolean {
  return report.program === 'mscse' && report.requirements.some((r) => r.id === 'shared.msCandidacy' && r.status === 'unmet');
}
let currentNext: NextInfo | undefined;
/** The "Does this look wrong?" link's address for a card (DGS 2026-10-11,
 * item 18; src/ui/report-problem.ts), set by renderReport; none in
 * simulation mode, where nothing is sent from a plan. */
let problemHrefOf: ((r: RequirementResult, pill: string) => string | undefined) | undefined;
/** A card's “Why?” from the course rules (DGS 2026-12-24; course-why.ts), or none. */
type CardWhy = (card: string) => HTMLElement | null;

// Plain words in sentence case (usability review 2026-09-05, item 16): no
// abbreviations — "N/A" became "Does not apply" — and the pill CSS no longer
// upper-cases them.
const STATUS_LABEL: Record<Exclude<Status, 'unmet' | 'in_progress'>, string> = {
  met: 'Met',
  // "Conditionally met", not "Needs DGS review" (W-CS1, DGS 2026-09-18): the
  // student's POSITION, not the errand. The sub-line still names who must
  // approve, so nothing is lost by dropping the actor — and the pill no longer
  // needs first-mention.ts's DGS→ADGS rewrite for an MSCSE student.
  needs_dgs_review: 'Conditionally met',
  cannot_evaluate: 'Cannot evaluate',
  not_applicable: 'Does not apply',
};

/** An open row whose deadline has passed (DGS 2026-09-22): it says so, and
 * neither “In progress” nor “Not met”. */
export function isOverdue(r: RequirementResult): boolean {
  return r.status === 'unmet' && r.deadline?.state === 'overdue';
}
/** An open row is “In progress” only when something that counts toward it has
 * begun, and its facts name it; otherwise it is “Not met” (DGS 2026-12-24:
 * “When something is not started yet, do not name that as ‘in progress’, and
 * change it to ‘not met’ … If something is truly ‘in progress’, I would expect
 * to see what current item (course, or something else) will meet the
 * requirement when complete”). The engine says what has begun (`underWay`).
 * From 2026-09-22 until then every open row that was not late read “In
 * progress”, and a stage waiting for an earlier one “Not started”. */
export function isNotMet(r: RequirementResult): boolean {
  return (r.status === 'unmet' || r.status === 'in_progress') && !isOverdue(r) && r.statusLabel === undefined && r.underWay === undefined;
}
/** An open row whose deadline falls in this semester or the next (DGS
 * 2026-09-28: "students need to see the alert … the deadline is next
 * semester"). The engine sets the horizon (openDeadline in status.ts); the
 * pill carries it in words and in its own colour. */
export function isDueSoon(r: RequirementResult): boolean {
  return r.status !== 'met' && r.deadline?.state === 'due_soon' && r.deadline.horizon !== undefined;
}
/** "due this semester" / "due next semester" — the pill's suffix and the
 * copied messages' highlight (DGS 2026-09-28). */
export function dueWording(r: RequirementResult): string | undefined {
  return isDueSoon(r) ? `due ${r.deadline!.horizon} semester` : undefined;
}
/** The words that stand in red wherever they are a row's status (DGS 2026-12-25:
 * “Use red font for ‘Not Met’”), the optional MSCSE along the way included. */
const NOT_MET = 'Not met';
/** The pill's word: the engine's override, else "Overdue", "Not met" or "In
 * progress" for an open row, else the status word — with " · due next semester" (or "this") appended
 * while the row's deadline is that close (DGS 2026-09-28). */
export function pillLabel(r: RequirementResult): string {
  const due = dueWording(r);
  return due ? `${statusWord(r)} · ${due}` : statusWord(r);
}
/** The pill's word without the deadline suffix — what the copied messages
 * print as the row's standing (DGS 2026-09-28). */
export function statusWord(r: RequirementResult): string {
  if (r.statusLabel !== undefined) return r.statusLabel;
  if (r.status === 'unmet' || r.status === 'in_progress') return isOverdue(r) ? 'Overdue' : isNotMet(r) ? NOT_MET : 'In progress';
  return STATUS_LABEL[r.status];
}
/** The pill's words for the page. “Not met” has a span of its own, so that the
 * words alone are red (style-app.css `.not-met`): a near deadline beside them
 * keeps its orange (DGS 2026-09-28), and the pill's ground and the empty ring
 * stay grey, so a row that is red as a whole is still one that is overdue. */
function pillWords(r: RequirementResult): (HTMLElement | string | null)[] {
  const label = pillLabel(r);
  if (statusWord(r) !== NOT_MET) return [label];
  return [el('span', { class: 'not-met' }, NOT_MET), label.length > NOT_MET.length ? label.slice(NOT_MET.length) : null];
}
/** The pill's colour, named, for the copied messages (style-app.css is the
 * source: overdue red, met green, conditional blue, not met red words on grey,
 * cannot evaluate an outline without a fill, in progress amber). */
export function standingColor(r: RequirementResult): StandingColor {
  if (isOverdue(r)) return 'red';
  if (statusWord(r) === NOT_MET) return 'notmet';
  if (r.status === 'met') return 'green';
  if (r.status === 'needs_dgs_review') return 'blue';
  if (r.status === 'cannot_evaluate') return 'hollow';
  if (r.status === 'not_applicable') return 'grey';
  return 'amber';
}
/** A row's deadline as the copied messages flag it: this semester, next
 * semester, passed, or (undefined) further off; null when there is none to
 * print (no deadline, done, or the row is met). */
export function deadlineAlert(r: RequirementResult): DeadlineAlert | null {
  const d = r.deadline;
  if (!d || d.state === 'done' || r.status === 'met') return null;
  return isOverdue(r) ? 'passed' : isDueSoon(r) ? d.horizon : undefined;
}
/** Extra pill classes for the display-only states: overdue, not met, and
 * the deadline alert (s-duesoon, which colours the pill whatever its word). */
function pillState(r: RequirementResult): string {
  return `${isOverdue(r) ? ' s-overdue' : isNotMet(r) ? ' s-notmet' : ''}${isDueSoon(r) ? ' s-duesoon' : ''}`;
}

/** The rows the headline counts: informational rows (the per-course sign-off
 * list, the along-the-way M.S.) and "does not apply" rows are outside the score. */
/** The allowances (meters, not verdicts — 2026-09-27). */
function allowanceCount(report: AuditReport): number {
  return report.requirements.filter((r) => r.allowance).length;
}
/** A row whose pill would read "Does not apply" (DGS 2026-10-05: "When
 * something is 'does not apply', hide it and do not show it"): no card. An
 * unused allowance draws a meter ("0 of 6 used") and a row with its own label
 * (the MSCSE along the way's "Not met") says something else, so both stay. The headline already
 * leaves these rows out (scoredRows). */
export function doesNotApply(r: RequirementResult): boolean {
  // A date line is `not_applicable` too — never scored — and has a card of
  // its own (dateLineCard, DGS 2026-12-19).
  return r.status === 'not_applicable' && !r.allowance && r.statusLabel === undefined && !r.deadlineOnly;
}

/** The sentence under the "Dates to keep in mind" heading (DGS 2026-12-19:
 * the page checks the course-relevant requirements; the steps after them show
 * their date only). */
export const DATES_INTRO =
  'This page checks your courses. The steps below are tracked by you, your advisor and the Grad Admin — the page shows when each is due and does not know whether it is done.';

/** What the all-met headline leaves out, said under it (DGS 2026-12-19): the
 * dial can read 12/12 before the Oral Candidacy Exam, since the steps after
 * the coursework are dates now, not checks. The exam's name with its acronym,
 * as every string writes it — and the page keeps it so: the first-mention
 * rule leaves `.not-checked-line` alone (first-mention.ts says why — the dial
 * is drawn twice, and the copy a desktop screen hides came first). */
export function notCheckedLine(program: AuditReport['program']): string {
  return program === 'phd'
    ? 'The research component, the Oral Candidacy Exam (OCE), candidacy and the dissertation are not checked here — see “Dates to keep in mind”.'
    : 'The thesis or project report is not checked here — see “Dates to keep in mind”.';
}

/** The warnings the student collapsed (2026-10-05), so a re-render keeps
 * the floating box down until a warning is added or goes away. */
let collapsedWarnings: string | undefined;
/** Next steps, floating: folded to its heading by the student (DGS 2026-10-08;
 * phones start folded). Remembered for the session, whatever the list says. */
let nextStepsFolded: boolean | undefined;

export function scoredRows(report: AuditReport): RequirementResult[] {
  return report.requirements.filter((r) => !r.informational && !r.unscored && !r.allowance && r.status !== 'not_applicable');
}

/** A requirement id as an element-id fragment: `phd.qualifier.core.os` → `phd-qualifier-core-os`. */
function idSlug(id: string): string {
  return id.replace(/[^a-z0-9]+/gi, '-');
}
/** The `id` of a requirement's card on the page — what every link to it targets. */
export function reqAnchorId(id: string): string {
  return `req-${idSlug(id)}`;
}

/** The headline's counts, in its order, each with the class whose colour it
 * has: one account for the page and for the advisor summary's panel
 * (2026-12-23; the summary counted a passed deadline under "in progress" too,
 * so its numbers did not add up to its total).
 *
 * "In progress" and "not met" are two counts since 2026-12-24 (DGS), as the
 * pills are two words; from 2026-09-22 they were one. A passed deadline is
 * counted apart, in red. Conditional satisfaction stands as its own count (R2,
 * 2026-09-18) and so does "cannot evaluate". */
/** The scored rows still open, by the word each pill says. A transfer only the
 * Graduate School has still to approve has a word of its own (“Graduate School
 * approval pending”) and is no longer counted as in progress: no card says it
 * is (review 2026-12-24). */
export function openCounts(report: AuditReport): { inProgress: number; notMet: number; overdue: number; graduateSchool: number } {
  const open = scoredRows(report).filter((r) => r.status === 'unmet' || r.status === 'in_progress');
  const [overdue, notMet] = [open.filter(isOverdue).length, open.filter(isNotMet).length];
  const graduateSchool = open.filter((r) => !isOverdue(r) && r.statusLabel !== undefined).length;
  return { overdue, notMet, graduateSchool, inProgress: open.length - overdue - notMet - graduateSchool };
}
export type HeadlineClass = 's-met' | 's-needs_dgs_review' | 's-in_progress' | 's-notmet' | 's-unmet' | 's-cannot_evaluate';
export function headlineCounts(report: AuditReport): { cls: HeadlineClass; label: string }[] {
  const { met, conditional, scored } = report.summary;
  const { overdue, notMet, inProgress, graduateSchool } = openCounts(report);
  const cannot = scoredRows(report).filter((r) => r.status === 'cannot_evaluate').length;
  return [
    { cls: 's-met', label: `${met} of ${scored} met` },
    ...(conditional > 0 ? [{ cls: 's-needs_dgs_review' as const, label: `${conditional} conditionally met` }] : []),
    ...(graduateSchool > 0 ? [{ cls: 's-needs_dgs_review' as const, label: `${graduateSchool} waiting for the Graduate School` }] : []),
    ...(inProgress > 0 ? [{ cls: 's-in_progress' as const, label: `${inProgress} in progress` }] : []),
    ...(notMet > 0 ? [{ cls: 's-notmet' as const, label: `${notMet} not met` }] : []),
    ...(overdue > 0 ? [{ cls: 's-unmet' as const, label: `${overdue} overdue` }] : []),
    ...(cannot > 0 ? [{ cls: 's-cannot_evaluate' as const, label: `${cannot} cannot be evaluated` }] : []),
  ];
}

function dial(report: AuditReport, untouched = false): HTMLElement {
  const { met, conditional, scored } = report.summary;
  const pct = scored === 0 ? 0 : met / scored;
  // Conditional satisfaction is its own band on the arc (R2, 2026-09-18), drawn
  // from where the met band ends: a student can see at a glance how much of the
  // ring is theirs outright and how much waits on a signature.
  const condPct = scored === 0 ? 0 : conditional / scored;
  // …and so is what is overdue, in red, after both (2026-12-22). Until then the
  // MET band itself turned red with anything overdue, beside a headline that
  // gives "met" a green dot and "overdue" a red one. Red still means something
  // is wrong, never "not finished yet" (2026-09-08).
  const overduePct = scored === 0 ? 0 : scoredRows(report).filter(isOverdue).length / scored;
  const C = 2 * Math.PI * 32;
  const svgNs = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(svgNs, 'svg');
  svg.setAttribute('viewBox', '0 0 80 80');
  svg.setAttribute('class', 'dial');
  svg.setAttribute('aria-hidden', 'true'); // decorative — the headline text carries the numbers (item 17)
  const track = document.createElementNS(svgNs, 'circle');
  const condArc = document.createElementNS(svgNs, 'circle');
  const overdueArc = document.createElementNS(svgNs, 'circle');
  const arc = document.createElementNS(svgNs, 'circle');
  for (const [c, cls] of [
    [track, 'dial-track'],
    [condArc, 'dial-arc dial-arc-conditional'],
    [arc, 'dial-arc'],
    [overdueArc, 'dial-arc dial-arc-overdue'],
  ] as const) {
    c.setAttribute('cx', '40');
    c.setAttribute('cy', '40');
    c.setAttribute('r', '32');
    c.setAttribute('class', cls);
  }
  arc.setAttribute('stroke-dasharray', `${C * pct} ${C}`);
  arc.setAttribute('stroke', 'var(--ok)');
  condArc.setAttribute('stroke-dasharray', `${C * condPct} ${C}`);
  condArc.setAttribute('stroke-dashoffset', `${-C * pct}`);
  condArc.setAttribute('stroke', 'var(--info)');
  overdueArc.setAttribute('stroke-dasharray', `${C * overduePct} ${C}`);
  overdueArc.setAttribute('stroke-dashoffset', `${-C * (pct + condPct)}`);
  overdueArc.setAttribute('stroke', 'var(--bad)');
  const text = document.createElementNS(svgNs, 'text');
  text.setAttribute('x', '40');
  text.setAttribute('y', '45');
  text.setAttribute('text-anchor', 'middle');
  text.setAttribute('class', 'dial-text');
  text.textContent = `${met}/${scored}`;
  svg.append(track, condArc, ...(overduePct > 0 ? [overdueArc] : []), arc, text);

  // The headline counts what is met, in progress and still open instead of
  // "N to go", which read as bad news to a student on track (usability
  // review 2026-09-05, item 17); when everything passes it says what "all"
  // means here — the automatic checks, not the DGS's confirmation.
  const remaining = scored - met;
  // The headline IS the status key (trim review 2026-09-18, P-49; R2's separate
  // key under the meters is gone): each count carries a dot in the colour of
  // the dial band it stands for, so the ring is readable without hovering
  // anything, and the same three numbers are no longer printed twice 180 px
  // apart. The dots are empty elements — the words carry the counts.
  const parts = headlineCounts(report);
  // "0 of 17 met" is a true but useless thing to tell someone who has entered
  // nothing (2026-09-08): every row is open because the page is empty, not
  // because anything is wrong. The old `scored === 0` branch could never fire —
  // an empty Ph.D. record still scores 17 rows. Neither of the two plain-text
  // states carries key dots: a lone "17 not yet" / "17 met" said nothing the
  // sentence does not.
  const headline =
    untouched
      ? el('div', { class: 'headline' }, 'Getting started — add your coursework to see where you stand')
      : scored > 0 && remaining === 0
        ? el('div', { class: 'headline' }, mastersApplicationOpen(report) ? 'All counted requirements are currently satisfied — the Application for Admission to Master’s Degree Candidacy is still open' : 'Every requirement this page checks is currently satisfied')
        : el(
            'div',
            { class: 'headline' },
            ...parts.flatMap(({ cls, label }, i) => [
              i > 0 ? ' · ' : null,
              el('span', { class: `key-item ${cls}` }, el('i', { class: 'key-dot' }), label),
            ]),
          );
  // The subline under the headline survives only in the all-met state —
  // with its instruction, "a request to the Grad Admin is ready: send it
  // before you file", while one is ready (RT-040). The self-check reminder it used
  // to give in every other state is on the notice line above the report, in
  // the footer and in the print header (trim review 2026-09-18, P-10).
  const subline = remaining === 0 && scored > 0 ? el('div', { class: 'subline' }, allMetSubline(currentNext?.requestCount, mastersApplicationOpen(report))) : null;
  // …and what "every requirement this page checks" leaves out (DGS 2026-12-19).
  const notChecked = remaining === 0 && scored > 0 && !untouched ? el('div', { class: 'subline not-checked-line' }, notCheckedLine(report.program)) : null;
  // No sentence about the courses here (DGS 2026-12-28: "let's not show 'Your
  // coursework:'. Just show the rest."): "Your coursework: 5 courses count now,
  // 1 does not count (…)" stood under the headline from 2026-09-27 and grew by
  // a course number at a time. Each course's own line says what it counts toward.
  return el('div', { class: 'scorehead' }, svg, el('div', {}, headline, subline, notChecked));
}

/** The credit bars' numbers, for the page and for the advisor summary's
 * panel (2026-12-23): the threshold rows' own `progress`, not re-parsed out of
 * their prose — B3 reworded the sentence once a minimum is passed, and the old
 * /^(\d+) of (\d+)/ would have quietly dropped the bar for exactly the
 * students who had earned it. */
export function creditMeters(report: AuditReport): { label: string; have: number; need: number; value: string }[] {
  const wanted =
    report.program === 'mscse'
      ? [
          ['ms.credits.regular', 'Regular courses'],
          ['ms.credits.project', 'Project or thesis'],
          ['ms.credits.total', 'Total credits'],
        ]
      : [
          ['phd.credits.regular', 'Regular courses'],
          ['phd.credits.nd', 'Credits at ND'],
          ['phd.credits.total', 'Total credits'],
        ];
  return wanted.flatMap(([id, label]) => {
    const progress = report.requirements.find((r) => r.id === id)?.progress;
    if (!progress) return [];
    const { have, need } = progress;
    // Past the target the bar is full and the label says so ("12 (9 needed) ✓")
    // instead of the odd-looking "12/9" (item 17).
    return [{ label: label!, have, need, value: have >= need ? `${have} (${need} needed) ✓` : `${have} of ${need}` }];
  });
}

function meters(report: AuditReport): HTMLElement {
  const box = el('div', { class: 'meters' });
  for (const { label, have, need, value } of creditMeters(report)) {
    const bar = el('div', { class: 'bar' });
    const fill = el('i', {});
    fill.style.width = `${Math.min(100, (have / need) * 100)}%`;
    if (have >= need) fill.classList.add('done');
    bar.append(fill);
    box.append(el('div', { class: 'meter' }, el('div', { class: 'meter-label' }, `${label} `, el('span', {}, value)), bar));
  }
  return box;
}

/** An allowance's meter text, "3 of 9 used" — the card, the advisor summary
 * and the card's "Tell the DGS" email say it the same way (red-team RT-308).
 * Undefined when the row has no count (a missing limit: cannot evaluate). */
export function meterText(r: RequirementResult): string | undefined {
  return r.progress ? `${Math.round(r.progress.have * 100) / 100} of ${r.progress.need} used` : undefined;
}

/** What a card shows in the pill's place: an allowance's meter text, else its
 * status word. The card's "Tell the DGS" email names it after "The page
 * shows:" (red-team RT-308, 2026-12-10: an allowance's email named "Met" or
 * "Conditionally met", words not on its card). */
export function cardWord(r: RequirementResult): string {
  return (r.allowance ? meterText(r) : undefined) ?? statusWord(r);
}

/** An allowance's standing as a small meter in the pill's place (DGS
 * 2026-09-27): "3 of 9 used". */
function allowanceMeter(r: RequirementResult): HTMLElement {
  const p = r.progress;
  if (!p) return el('span', { class: 'allowance-meter' }, r.statusLabel ?? '');
  const fill = el('i', {});
  fill.style.width = `${Math.min(100, p.need > 0 ? (p.have / p.need) * 100 : 0)}%`;
  const have = Math.round(p.have * 100) / 100;
  return el('span', { class: 'allowance-meter', 'aria-label': `${have} of ${p.need} ${p.unit} used` }, el('span', { class: 'bar', 'aria-hidden': 'true' }, fill), meterText(r));
}

/** A card's status pill — or, for an allowance, its meter: an allowance is a
 * meter, not a verdict (DGS 2026-09-27). */
function statusPill(r: RequirementResult): HTMLElement {
  return r.allowance ? allowanceMeter(r) : el('span', { class: `pill s-${r.status}${r.statusLabel ? ' s-alarm' : ''}${pillState(r)}` }, ...pillWords(r));
}

/** Deadlines in readable body-size type, coloured by state (usability review
 * 2026-09-05, item 15; trim review 2026-09-18, P-50). */
function deadlineChip(d: NonNullable<RequirementResult['deadline']>): HTMLElement {
  return el('span', { class: `chip deadline d-${d.state}` }, d.label);
}

const isNote = (p: DetailPart): p is { note: string } => typeof p === 'object' && 'note' in p;
const sentence = (t: string): string => (/[.!?]$/.test(t) ? t : `${t}.`);
const fact = (t: string): string => sentence(withoutCitations(t));

/** A row's parts as the page shows them: short §4.4.2 group names on the
 * page, full ones in `detailParts` for the copied messages (DGS 2026-09-08).
 * A row with no parts is one fact. */
function pageParts(r: RequirementResult): DetailPart[] {
  return r.shortDetailParts ?? r.detailParts ?? (r.detail ? [r.detail] : []);
}

/** The notes a row folds behind its "Relevant Policies" selector. */
function notesOf(r: RequirementResult): string[] {
  return pageParts(r).filter(isNote).map((p) => p.note);
}

/** What the card shows of a row: its facts, without their citations — prose,
 * or bullets when there are several or one is structured. */
function factsNode(r: RequirementResult): HTMLElement | null {
  const facts = pageParts(r).filter((p) => !isNote(p) && !repeatsPill(r, p));
  // A condition with its mark in the bullet's place (DGS 2026-10-06: "it's
  // hard to see what are met and what are not met") — ✓ met, ◐ in progress,
  // ● waiting for the DGS, ✕ not yet, as in the course table.
  const checkItem = (text: string, mark: ConditionMark): HTMLElement => el('li', { class: `check check-${mark}` }, conditionMark(mark), fact(text));
  // Several statements, or a structured one, read as bullets (DGS request
  // 2026-09-04); one or two short ones stay prose.
  const structured = facts.some((p) => typeof p !== 'string');
  const factText = facts.filter((p): p is string => typeof p === 'string').map(fact);
  return facts.length === 0
    ? null
    : structured || (facts.length > 1 && factText.join(' ').length > 120)
      ? el(
          'ul',
          { class: 'req-detail detail-list' },
          ...facts.map((p) =>
            typeof p === 'string'
              ? el('li', {}, fact(p))
              : 'warn' in p
                // Something the student is LOSING gets its own treatment (R2, 2026-09-18).
                ? el('li', { class: 'detail-warn' }, fact(p.warn))
                : 'note' in p
                  ? null
                  : 'check' in p
                    ? checkItem(p.check, p.mark)
                    : p.fold
                    ? // The items behind a selector (DGS 2026-10-04: the
                      // specialization card's course list); the data-key
                      // keeps it open across re-renders.
                      el(
                        'li',
                        {},
                        fact(p.lead),
                        el(
                          'details',
                          { class: 'detail-fold', 'data-key': `fold.${r.id}` },
                          el('summary', {}, p.fold),
                          el('ul', { class: 'detail-sublist' }, ...p.items.map((i) => el('li', {}, fact(i)))),
                        ),
                      )
                    : el(
                        'li',
                        {},
                        `${withoutCitations(p.lead)}:`,
                        el(
                          'ul',
                          { class: `detail-sublist${p.marks ? ' checklist' : ''}` },
                          ...p.items.map((i, k) => (p.marks?.[k] ? checkItem(i, p.marks[k]!) : el('li', {}, fact(i)))),
                        ),
                      ),
          ),
        )
      : el('div', { class: 'req-detail' }, factText.join(' '));
}

function requirementCard(r: RequirementResult, whyOf?: CardWhy): HTMLElement {
  // A row may override the WORDING without changing its status or its place in
  // the counts (W-CS2): the MSCSE along the way reads "Qualifies" while the
  // student has not asked for it, a transfer "Waiting for the DGS". (The
  // first one, "Eligibility at risk" for a defense past §4.3's limit, went on
  // 2026-12-19 with the defense's row.)
  const pill = statusPill(r);
  // WHAT IS SATISFIED BY WHAT, and nothing else, on the card (DGS 2026-10-03:
  // "In those cards, only need to show what are satisfied by what. Other
  // supplementary explanation all need to be hidden with selectors. Apply
  // this to future changes too."). Visible: the title, the status, the
  // deadline, the row's facts without their citations, and the courses
  // counted. Behind "Relevant Policies" (was "Details" until 2026-10-04): the engine's notes (rule, reason, next step,
  // Graduate School forms), the course-list link and the rule quote with its
  // source. The § chip that used to sit after the title lives there too.
  // A heading under its group's h3, so a screen reader can jump card to card
  // (UI review, 2026-10-08); it looks as the span did.
  const head = el('div', { class: 'req-head' }, el('h4', { class: 'req-title' }, r.title), pill);
  const chips = el('div', { class: 'req-chips' });
  if (r.deadline && r.status !== 'met') chips.append(deadlineChip(r.deadline));
  const detailNode = factsNode(r);
  const notes = notesOf(r);
  // Which courses and credits a credit row is built from (DGS 2026-09-22),
  // folded so the card stays short: "Courses counted (4 · 12 credits)".
  // The data-key keeps a fold the student opened open across re-renders.
  const contrib = r.contributions ?? [];
  const contribNode =
    contrib.length > 0
      ? el(
          'details',
          { class: 'contrib', 'data-key': `contrib.${r.id}` },
          el('summary', {}, contribSummary(contrib, r.progress?.need)),
          el(
            'ul',
            { class: 'contrib-list' },
            ...contrib.map((c) =>
              el('li', { class: c.pending ? 'pending' : '' }, el('span', { class: 'cid' }, courseName(c)), ` · ${formatCredits(c.credits)} ${c.credits === 1 ? 'credit' : 'credits'}`, c.pending ? ' — will count once passed or approved' : ''),
            ),
          ),
        )
      : null;
  // Everything else, one selector per card. The rule quote names its document
  // in full (DGS 2026-10-03: CSE handbook, Academic Code or DGS Handbook) and
  // keeps the handbook's own words: the MSCSE tab's DGS → ADGS rewrite skips
  // `.rule-quote` (first-mention.ts applyDeciderRule; P4-text-6, DGS
  // 2026-10-12), so keep the class on the quote.
  // “Why?” (DGS 2026-12-24): what the course rules say of the student's courses, for the
  // cards they decide. The link to the course lists closes it, unless its open headings
  // have links of their own; without a “Why?” it stays in "Relevant Policies".
  const why = whyOf?.(r.id) ?? null;
  const courseLink = courseListLink(r);
  if (why !== null && courseLink && why.querySelector('.course-links') === null) why.append(courseLink);
  const more = el(
    'details',
    { class: 'req-more', 'data-key': `more.${r.id}` },
    // "Relevant Policies" since 2026-10-04 (DGS: change the wording "Details").
    el('summary', {}, 'Relevant Policies'),
    notes.length > 0 ? el('ul', { class: 'req-notes' }, ...notes.map((n) => el('li', {}, sentence(n)))) : null,
    why === null ? (courseLink ?? null) : null,
    // A row that states its rule in a note carries no quote (phd.ts, the
    // qualifier passed under the earlier rules — DGS 2026-10-03): no empty
    // quotation marks.
    r.citation.quote !== '' ? el('p', { class: 'rule-quote' }, el('span', { class: 'rule-source' }, sourceName(r.citation.section)), `: “${r.citation.quote}”`) : null,
    // "Does this look wrong?" (DGS 2026-10-11, item 18): a mailto to the DGS
    // with the requirement, what the card shows and what it was checked with.
    problemLine(r),
  );
  return el(
    'div',
    // The pill's display state on the card too (req-overdue, req-duesoon,
    // req-notmet), so the mark's colour needs no :has() — which
    // Firefox before 121 (ESR 115) lacks (cross-browser review, 2026-10-10).
    { class: `req s-${r.status}${r.allowance ? ' req-allowance' : pillState(r).replace(/ s-/g, ' req-')}${r.unscored ? ' req-unscored' : ''}`, id: reqAnchorId(r.id) },
    head,
    chips.childElementCount > 0 ? chips : null,
    detailNode,
    // In the order they are drawn (style-app.css), for the keyboard: "Relevant Policies"
    // beside a single fact and “Why?” under it, or both under a list of facts, “Why?" at
    // the left; then "Courses counted".
    ...(detailNode !== null && detailNode.tagName !== 'UL' ? [more, why] : [why, more]),
    contribNode,
  );
}

/** A date the page shows and does not check (DGS 2026-12-19: "Things after
 * OCE, e.g., dissertation, and all other requirements can remain on the app to
 * show the deadline, but no active checking/monitoring are needed"): the
 * title, when it is due, the row's facts, and Relevant Policies. No status
 * pill and no state colour — the page does not know whether the step is done,
 * so it never says Overdue or "due soon"; a passed date reads "Was due …". */
function dateLineCard(r: RequirementResult): HTMLElement {
  const notes = notesOf(r);
  const more = el(
    'details',
    { class: 'req-more', 'data-key': `more.${r.id}` },
    el('summary', {}, 'Relevant Policies'),
    notes.length > 0 ? el('ul', { class: 'req-notes' }, ...notes.map((n) => el('li', {}, sentence(n)))) : null,
    r.citation.quote !== '' ? el('p', { class: 'rule-quote' }, el('span', { class: 'rule-source' }, sourceName(r.citation.section)), `: “${r.citation.quote}”`) : null,
    problemLine(r, r.dueLine?.label ?? 'No date shown'),
  );
  const facts = factsNode(r);
  return el(
    'div',
    { class: 'req req-date', id: reqAnchorId(r.id) },
    el('div', { class: 'req-head' }, el('h4', { class: 'req-title' }, r.title)),
    // With no facts under it, the date shares its line with "Relevant Policies" (style-app.css).
    r.dueLine ? el('div', { class: facts ? 'req-chips' : 'req-chips last-line' }, el('span', { class: 'chip deadline d-dateline' }, r.dueLine.label)) : null,
    facts,
    more,
  );
}

/** The card's "Does this look wrong? Tell the DGS" line — "Tell the ADGS" on
 * the MSCSE tab, by the page's own rewrite, and addressed to the ADGS there
 * (app.ts passes deciderContact). */
function problemLine(r: RequirementResult, pill: string = cardWord(r)): HTMLElement | null {
  const href = problemHrefOf?.(r, pill);
  if (!href) return null;
  return el('p', { class: 'req-problem' }, 'Does this look wrong? ', el('a', { href, 'data-key': `problem.${r.id}` }, 'Tell the DGS'), ' — the email names this requirement and what the page shows, nothing else from your record.');
}

/** The core area a §4.4.1 row names: "Operating Systems". */
export const coreArea = (r: RequirementResult): string => r.title.replace(/^Core knowledge:\s*/, '');

/** How far from done a row's pill says it is, furthest first: overdue, cannot
 * evaluate, not yet, in progress, conditionally met, met. */
function behindRank(r: RequirementResult): number {
  if (isOverdue(r)) return 0;
  const rank: Record<Status, number> = { cannot_evaluate: 1, unmet: 2, in_progress: 3, needs_dgs_review: 4, met: 5, not_applicable: 6 };
  return rank[r.status];
}

/** The row furthest from done — the one whose pill a card speaking for
 * several rows shows (the core-knowledge card, DGS 2026-10-27). The first of
 * equals wins, so the areas' own order breaks ties. What is under way in any
 * of the rows still open is under way for the card: a course being taken for
 * one area makes it “In progress”, though nothing has begun for another (DGS
 * 2026-12-24). */
export function furthestBehind(rows: readonly RequirementResult[]): RequirementResult {
  const lead = rows.reduce((a, b) => (behindRank(b) < behindRank(a) ? b : a));
  const underWay = [...new Set(rows.flatMap((r) => r.underWay ?? []))];
  return underWay.length > 0 && (lead.status === 'unmet' || lead.status === 'in_progress') ? { ...lead, underWay } : lead;
}

/** §4.4.1's areas as ONE card with a sub-row each (DGS 2026-10-27: "Wrap
 * these into one 'Core knowledge' category. Maybe the three can be
 * subcategories under it"; sub-rows with their own pills chosen the same day).
 * The engine keeps a row per area — the counts, the emails and the advisor
 * summary read those — so only the drawing changes. The card's pill is the
 * area furthest behind ("Met" only when all are); the deadline, the same for
 * every open area, shows once; each area keeps its pill, its facts and its
 * anchor, so the Coursework table's "Core: …" links still land on it; and one
 * "Relevant Policies" fold holds the areas' notes, their course links, the
 * quote they share and one "Does this look wrong?" line. */
function coreKnowledgeCard(rows: readonly RequirementResult[], whyOf?: CardWhy): HTMLElement {
  const lead = furthestBehind(rows);
  const open = rows.filter((r) => r.deadline && r.status !== 'met');
  const same = (a: RequirementResult, b: RequirementResult) => a.deadline!.label === b.deadline!.label && a.deadline!.state === b.deadline!.state;
  const shared = open.length > 0 && open.every((r) => same(r, open[0]!)) ? open[0]!.deadline : undefined;
  const areas = rows.map((r) =>
    el(
      'div',
      { class: `req-area s-${r.status}`, id: reqAnchorId(r.id) },
      el('div', { class: 'req-area-head' }, el('h5', { class: 'req-area-title' }, coreArea(r)), statusPill(r)),
      // Areas whose deadlines differ (none do today) keep their own.
      !shared && r.deadline && r.status !== 'met' ? el('div', { class: 'req-chips' }, deadlineChip(r.deadline)) : null,
      factsNode(r),
    ),
  );
  // A note every area carries reads once; any other names its area (W-CL565).
  const noteSets = rows.map(notesOf);
  const common = noteSets[0]!.filter((n) => noteSets.every((s) => s.includes(n)));
  const notes = [...common.map(sentence), ...rows.flatMap((r, i) => noteSets[i]!.filter((n) => !common.includes(n)).map((n) => `${coreArea(r)}: ${sentence(n)}`))];
  const citation = rows[0]!.citation;
  // The mailto names the card and each area's pill (W-CL566).
  const card: RequirementResult = { ...lead, id: 'phd.qualifier.core', title: 'Core knowledge' };
  const why = whyOf?.(card.id) ?? null;
  if (why !== null && why.querySelector('.course-links') === null) why.append(coreCourseLinks(rows)); // an area still open has its own link
  const more = el(
    'details',
    { class: 'req-more', 'data-key': 'more.phd.qualifier.core' },
    el('summary', {}, 'Relevant Policies'),
    notes.length > 0 ? el('ul', { class: 'req-notes' }, ...notes.map((n) => el('li', {}, n))) : null,
    why === null ? coreCourseLinks(rows) : null,
    citation.quote !== '' ? el('p', { class: 'rule-quote' }, el('span', { class: 'rule-source' }, sourceName(citation.section)), `: “${citation.quote}”`) : null,
    problemLine(card, `${statusWord(lead)} — ${rows.map((r) => `${coreArea(r)}: ${statusWord(r)}`).join(', ')}`),
  );
  return el(
    'div',
    { class: `req req-core s-${lead.status}${pillState(lead).replace(/ s-/g, ' req-')}`, id: reqAnchorId(card.id) },
    el('div', { class: 'req-head' }, el('h4', { class: 'req-title' }, 'Core knowledge'), statusPill(lead)),
    shared ? el('div', { class: 'req-chips' }, deadlineChip(shared)) : null,
    ...areas,
    why,
    more,
  );
}

/** The core card's course links, one per area, each opening the course rules
 * filtered to its area (W-CL564). Embedded, the one link to the ND page that
 * frames the course rules, as each area's link was (DGS 2026-09-30). */
function coreCourseLinks(rows: readonly RequirementResult[]): HTMLElement {
  if (isEmbedded()) return el('a', { class: 'course-link', ...siblingAnchorAttrs('course-rules', window.location.search, true) }, 'See the courses for each area →');
  const links = rows.flatMap((r, i) => {
    const code = r.id.replace(/^phd\.qualifier\.core\./, '');
    const link = el('a', { class: 'course-link', href: `./courses.html?core=${encodeURIComponent(code)}&view=phd#all-courses` }, coreArea(r));
    return i === 0 ? [link] : [' · ', link];
  });
  return el('p', { class: 'course-links' }, 'See the courses for each area: ', ...links);
}

/** The allowances not used yet, under Coursework (DGS 2026-10-27: "Fold
 * these unless they become relevant. Then, include it under 'Coursework'"):
 * their cards, unchanged, behind one line. A course that draws on one moves
 * its card above the fold; the data-key keeps an opened fold open. */
function allowanceFold(rows: readonly RequirementResult[], whyOf?: CardWhy): HTMLElement {
  return el(
    'details',
    { class: 'allowance-fold', 'data-key': `report.allowances.${rows[0]!.id.split('.')[0]}` },
    el('summary', {}, `Allowances not used yet (${rows.length})`),
    ...rows.map((r) => requirementCard(r, whyOf)),
  );
}

/** "Courses counted (4 · 12 credits)", plus the pending ones when there are
 * any, named by kind — "2 to come" (being taken or registered for later, as
 * the card's facts say; "2 in progress" until 2026-12-24), "1 waiting for the
 * DGS" (UI review item 6; DGS 2026-10-08: option (b)). */
export function contribSummary(contrib: readonly Contribution[], need?: number): string {
  const counted = contrib.filter((c) => !c.pending);
  // Being taken, or registered for a later semester: the card's facts and the
  // open list say which (DGS 2026-12-24).
  const coming = contrib.filter((c) => c.pending && c.kind !== 'waiting' && c.kind !== 'plan');
  const waiting = contrib.filter((c) => c.pending && c.kind === 'waiting');
  // A dual-degree shared course waits for the Graduate School, not the DGS
  // (policy review round 4, P4-ac-5; DGS 2026-10-11).
  const plan = contrib.filter((c) => c.pending && c.kind === 'plan');
  // "1 credit" in the singular (red-team RT-019).
  const credits = (list: readonly Contribution[]) => creditsPhrase(list.reduce((n, c) => n + c.credits, 0));
  // Short of the card's number, never printed as it (red-team RT-259).
  const countedSum = counted.reduce((n, c) => n + c.credits, 0);
  const countedText = need === undefined ? formatCredits(countedSum) : formatCreditsShortOf(countedSum, need);
  const parts = [counted.length > 0 ? `Courses counted (${counted.length} · ${countedText} ${countedText === '1' ? 'credit' : 'credits'})` : 'Courses counted (none yet)'];
  if (coming.length > 0) parts.push(`${coming.length} to come (${credits(coming)})`);
  if (waiting.length > 0) parts.push(`${waiting.length} waiting for the DGS (${credits(waiting)})`);
  if (plan.length > 0) parts.push(`${plan.length} waiting for the Graduate School (${credits(plan)})`);
  return parts.join(' · ');
}

/** courses.html understands filter query parameters (2026-09-05, item 29),
 * so an unmet row can point at exactly the courses that would satisfy it. */
function courseListLink(r: RequirementResult): HTMLElement | undefined {
  let href: string | undefined;
  let label = 'See the CSE courses that count →'; // the page it opens lists CSE's; the other lists are a tab away (DGS 2026-12-22)
  const core = /^phd\.qualifier\.core\.(.+)$/.exec(r.id);
  if (core) {
    href = `./courses.html?core=${encodeURIComponent(core[1]!)}&view=phd#all-courses`;
    label = 'See the courses for this area →';
  } else if (r.id === 'phd.qualifier.categories') {
    href = './courses.html?view=phd';
    label = 'See the specialization categories →';
  } else if (r.id === 'ms.credits.regular') {
    href = './courses.html?program=mscse&type=regular&view=mscse#all-courses';
  } else if (r.id === 'phd.credits.regular') {
    href = './courses.html?program=phd&type=regular&view=phd#all-courses';
  }
  if (!href) return undefined;
  // Embedded, the link goes to the ND page that frames the course rules, in
  // the top window (DGS 2026-09-30) — the filter is lost, since the ND page
  // cannot pass a query string into its frame, but the student stays on the
  // ND site rather than landing on the bare app page.
  if (isEmbedded()) return el('a', { class: 'course-link', ...siblingAnchorAttrs('course-rules', window.location.search, true) }, label);
  return el('a', { class: 'course-link', href }, label);
}

/** The score dial, headline and credit meters on their own — shown a second
 * time at the TOP of the page on phones and small tablets, where the full
 * report sits below every input card (usability review 2026-09-05, item 2).
 * The links jump between the two halves of the page. */
export function renderSummary(report: AuditReport, next?: NextInfo, notImported: HTMLElement | null = null): HTMLElement {
  currentNext = next;
  // The first step travels with the summary on a phone (2026-09-27) — the
  // missing transcripts are on the line under the score already.
  const first = next?.steps.find((s) => s.key !== 'transcripts');
  return el(
    'section',
    { class: 'summary-mobile', 'aria-label': 'Your result so far' },
    dial(report),
    notImported, // what these results leave out (DGS 2026-12-27)
    meters(report),
    first ? el('p', { class: 'next-first' }, el('strong', {}, 'Next: '), first.href ? el('a', { href: first.href }, first.text) : first.text) : null,
    el('a', { class: 'jump-link', href: '#report' }, 'See the full report ↓'),
    // The contacts are the page's last block on a phone, 13 windows down
    // (2026-09-18, P-21): nothing said they were there (design review 2026-12-22).
    el('a', { class: 'jump-link', href: '#who-to-contact' }, 'Who to contact ↓'),
  );
}

/** One-line score for the sticky bar on narrow screens. */
export function scoreLine(report: AuditReport): string {
  const { met, conditional, scored } = report.summary;
  if (scored === 0) return 'No requirements scored yet';
  // The sticky bar used to read "7 of 17 met" and hide the distinction
  // entirely (R2, 2026-09-18).
  return `${met} of ${scored} met${conditional > 0 ? ` · ${conditional} conditionally met` : ''}`;
}

export function renderReport(report: AuditReport, untouched = false, next?: NextInfo, opts: { problemHref?: (r: RequirementResult, pill: string) => string | undefined; why?: CardWhy; notImported?: HTMLElement | null } = {}): HTMLElement {
  currentNext = next;
  problemHrefOf = opts.problemHref;
  // "Your report", matching the column's own label in app.ts and the page's
  // second-person voice — not "Audit report", the one place a screen reader
  // was told this is the audit the page says three times it is not (trim
  // review 2026-09-18, P-61).
  const panel = el('section', { class: `audit${untouched ? ' untouched' : ''}`, 'aria-label': 'Your report' });
  // On a first visit every row is "Not yet" simply because nothing has been
  // entered — thirteen red rows about a student who has typed nothing read as
  // failure (2026-09-08). The list is still there, folded, and named for what
  // it is: the requirements, not a to-do list.
  const attention = attentionList(report, untouched);
  const attentionBlock =
    attention === null
      ? []
      : untouched
        ? [
            el(
              'details',
              { class: 'attention-fold', 'data-key': 'report.attention' },
              el('summary', {}, `What this degree requires — ${scoredRows(report).length} checks${allowanceCount(report) > 0 ? `, plus ${allowanceCount(report)} allowance${allowanceCount(report) === 1 ? '' : 's'}` : ''}`),
              attention,
            ),
          ]
        : [attention];
  // §3.5 / §3.6 tracks this audit does not model (2026-09-10, promised
  // 2026-08-31). Above the dial, because the number under the dial means
  // something different once you know a required bridge year counts toward
  // almost nothing. Deliberately NOT a warning: nothing is wrong, and the
  // note changes no verdict — it names what the page cannot decide.
  // …folded since 2026-09-27 (DGS: "3 is fine"): the score comes first, and
  // the note opens on demand under the meters, its summary saying what it is
  // about. A closed <details> keeps the text, the role and the data-keep-dgs.
  const trackNotes = report.tracks.map((t) =>
    el(
      'details',
      { class: 'track-note', role: 'note', 'data-keep-dgs': '', 'data-key': `report.track.${t.section}` },
      el('summary', {}, el('strong', {}, t.title), ' — how your courses are counted here'),
      el('p', {}, t.text),
      // The section moved from the summary into the note (DGS 2026-10-03:
      // citations behind a selector in the report column).
      el('p', { class: 'rule-source' }, `Source: ${sourceName(t.section)}`),
    ),
  );
  // The warnings — a course dated after this semester, an award term not
  // before the entry term — were two identical 30-word boxes above the score
  // (2026-09-13: "yes, but get a warning"). Since 2026-09-27 they are one
  // folded line under the meters, the count in the summary, each sentence
  // inside; the box keeps its class, role and data-keep-dgs.
  // Since 2026-10-05 (DGS: "If there is a warning to the student, can you show
  // it as a floating message that follows the screen even when the page is
  // scrolled down?") the box floats in the corner of the window, open, and
  // folds to its heading; folded stays folded until the warnings change. Its
  // place in the document — and so the reading order — is unchanged.
  // Embedded, it stays in the page (a content-height frame has no window
  // corner to follow), open. Since 2026-10-08 (DGS: the two floating boxes
  // "use different buttons/selector to hide the details. Use 'Hide' button
  // for both") it is the same shape as Next steps below — a heading with a
  // Hide/Show button, not a <details> with a disclosure triangle.
  const floating = !isEmbedded();
  const warningsKey = report.warnings.join('\n');
  const warningsFolded = floating && collapsedWarnings === warningsKey;
  const warningsFold =
    report.warnings.length === 0
      ? null
      : el(
          'section',
          { class: `warnings${floating ? ' floating' : ''}${warningsFolded ? ' folded' : ''}`, role: 'note', 'aria-labelledby': 'warnings-title', 'data-keep-dgs': '', 'data-key': 'report.warnings' },
          el(
            'h3',
            { id: 'warnings-title' },
            `⚠ ${report.warnings.length === 1 ? 'One thing' : `${report.warnings.length} things`} to check` +
              (report.warnings.every((w) => /is dated .* which is after /.test(w)) ? ' — a course dated after this semester' : ''),
            ...(floating
              ? [
                  el(
                    'button',
                    {
                      class: 'btn tiny warnings-toggle',
                      type: 'button',
                      'data-key': 'report.warnings.toggle',
                      'aria-expanded': warningsFolded ? 'false' : 'true',
                      'aria-controls': 'warnings-body',
                      onclick: (e: Event) => {
                        const box = (e.currentTarget as HTMLElement).closest('.warnings')!;
                        const folded = !box.classList.contains('folded');
                        collapsedWarnings = folded ? warningsKey : undefined;
                        box.classList.toggle('folded', folded);
                        const t = box.querySelector('.warnings-toggle');
                        t?.setAttribute('aria-expanded', folded ? 'false' : 'true');
                        if (t) t.textContent = folded ? 'Show' : 'Hide';
                      },
                    },
                    warningsFolded ? 'Show' : 'Hide',
                  ),
                ]
              : []),
          ),
          el('div', { id: 'warnings-body', class: 'warnings-body' }, ...report.warnings.map((w) => el('div', { class: 'warning-line' }, `⚠ ${w}`))),
        );

  panel.append(
    el('a', { class: 'jump-link back-link', href: '#main' }, '↑ Back to your inputs'),
    dial(report, untouched),
    // The transcripts these results are without (DGS 2026-12-27): right under
    // the score, and in the panel, so the file Print makes says it too.
    ...(opts.notImported ? [opts.notImported] : []),
    meters(report),
    ...(warningsFold ? [warningsFold] : []),
    ...trackNotes,
    ...attentionBlock,
    // The glossary defines words used a screen later, not nine thousand pixels
    // later (2026-09-08); it is a closed <details>, so it costs about 30 px.
    glossary(report.program, report.summerFullTimeCredits, report.glossaryNumbers),
  );

  const groups = new Map<string, RequirementResult[]>();
  for (const r of report.requirements) {
    const list = groups.get(r.group) ?? [];
    list.push(r);
    groups.set(r.group, list);
  }
  for (const [group, rows] of groups) {
    const sub = rows.filter((r) => r.id.split('.').length > 2 && r.id.startsWith('phd.qualifier.'));
    // No card for a row that does not apply (DGS 2026-10-05), and no heading
    // for a group left empty by it.
    if (!rows.some((r) => !doesNotApply(r))) continue;
    // The section reference after the dash is a citation: it lives in each
    // card's Details now (DGS 2026-10-03). The copied messages keep it.
    panel.append(el('h3', { class: 'group-head' }, group.replace(/ — (?:§|Academic Code|DGS Handbook).*$/, '')));
    // The date lines' group says what it is, once, under its heading (DGS 2026-12-19).
    if (rows.some((r) => r.deadlineOnly)) panel.append(el('p', { class: 'group-intro' }, DATES_INTRO));
    // §4.4.1's areas draw as one card, where the first of them stood (DGS 2026-10-27).
    const core = rows.filter((r) => r.id.startsWith('phd.qualifier.core.') && !doesNotApply(r));
    // The allowances come after the group's requirement cards, and those not
    // used yet wait in a fold at its end (DGS 2026-10-27).
    const unused = rows.filter((r) => r.allowance && r.status === 'not_applicable');
    const ordered = [...rows.filter((r) => !r.allowance), ...rows.filter((r) => r.allowance && !unused.includes(r))];
    for (const r of ordered) {
      if (doesNotApply(r)) continue;
      if (r.deadlineOnly) {
        panel.append(dateLineCard(r));
        continue;
      }
      if (core.includes(r)) {
        if (r === core[0]) {
          const card = coreKnowledgeCard(core, opts.why);
          if (sub.includes(r)) card.classList.add('req-sub');
          panel.append(card);
        }
        continue;
      }
      const card = requirementCard(r, opts.why);
      if (sub.includes(r)) card.classList.add('req-sub');
      panel.append(card);
    }
    if (unused.length > 0) panel.append(allowanceFold(unused, opts.why));
  }
  return panel;
}

/** The requirement rows the Next steps list names, most urgent first — the
 * list's choice, kept pure so tests can pin it (policy review round 3,
 * P3-chg-phd-2: attentionList had no test). `covered` = the rows a numbered
 * step already covers (the advisor, the transfer and approvals rows), which
 * are not listed a second time. */
export function attentionRows(report: AuditReport, covered: ReadonlySet<string> = new Set()): RequirementResult[] {
  // Ranked by URGENCY, not by status (blue-team B5, 2026-09-18). Filtering on
  // status alone put "Dissertation defense passed" — years away — above the
  // research qualifier due in eighteen months, and left the qualifying
  // examination out altogether because it classifies as in_progress.
  const ORDER: Status[] = ['cannot_evaluate', 'needs_dgs_review', 'unmet'];
  /** Rows nothing can be done about yet say so in their own detail — the
   * engine writes "Not yet available: …" wherever a requirement names its own
   * precondition. This is a PRESENTATION judgement about what belongs on a
   * to-do list, not a rule — the rows stay in the report, with their verdicts
   * unchanged. (Until 2026-12-19 the Oral Candidacy Exam, the admission to
   * candidacy, the defenses and the final submissions were named here, each
   * held back until its turn: they are date lines now — `not_applicable`, so
   * never on this list.) */
  const unreachable = (r: RequirementResult): boolean => /^(?:Not yet available:|You can take the exam once)/.test(r.detail);
  const DEADLINE_RANK: Record<string, number> = { overdue: 0, due_soon: 1, upcoming: 3, done: 4 };
  const rank = (r: RequirementResult): number => {
    const byDeadline = r.deadline ? DEADLINE_RANK[r.deadline.state] ?? 3 : undefined;
    // A missing input the student can supply today still comes first: it is the
    // one thing on the page that is entirely theirs to fix.
    if (r.status === 'cannot_evaluate') return -1;
    return byDeadline ?? 2 + ORDER.indexOf(r.status) / 10;
  };
  return report.requirements
    .filter((r) => {
      if (r.informational || r.unscored || unreachable(r) || covered.has(r.id)) return false;
      // Actions, not progress (DGS 2026-09-27): a credit threshold that is
      // simply not reached yet leaves — the meters show it — unless its
      // deadline is close; a missing input, a decision waiting, a passed or
      // near deadline, and anything the page cannot evaluate stay.
      if (r.status === 'unmet' && r.progress && !(r.deadline?.state === 'due_soon' || r.deadline?.state === 'overdue')) return false;
      if (ORDER.includes(r.status)) return true;
      // …and an in_progress row whose deadline is close is exactly what the
      // student needs to see, whatever its status says (B5).
      return r.status === 'in_progress' && (r.deadline?.state === 'due_soon' || r.deadline?.state === 'overdue');
    })
    .sort((a, b) => {
      const d = rank(a) - rank(b);
      if (d !== 0) return d;
      // Same urgency: the nearer date first, then the report's own order.
      const da = a.deadline?.date ?? '';
      const db = b.deadline?.date ?? '';
      if (da && db && da !== db) return da < db ? -1 : 1;
      return ORDER.indexOf(a.status) - ORDER.indexOf(b.status);
    });
}

/** "Needs your attention": the rows a student must act on, first — not met,
 * needing a DGS decision, or missing an input — each linking to its card with
 * the card's first sentence as the next step (usability review 2026-09-05,
 * item 27). The handbook order of the cards below is kept: students look
 * things up by section.
 *
 * On an UNTOUCHED record (trim review 2026-09-18, P-2) the list is something
 * else: the fold above it is named "What this degree requires", so its body is
 * one title per requirement the summary counts — the same 17, in handbook
 * order, each still a link to its row — with no pill, no detail sentence and
 * no "Needs your attention" heading. Eleven "Not yet · 0 of 60" lines about an
 * empty page were the to-do list the 2026-09-08 fold was meant to put away,
 * and each was the first sentence of the row 300 px below, word for word. The
 * full ranked list returns the moment anything is entered. */
function attentionList(report: AuditReport, untouched = false): HTMLElement | null {
  if (untouched) {
    // …and the date lines after them (DGS 2026-12-19): the degree requires
    // those steps too, though the page only shows when each is due.
    const counted = [...scoredRows(report), ...report.requirements.filter((r) => r.deadlineOnly)];
    if (counted.length === 0) return null;
    return el(
      'section',
      { class: 'attention', 'aria-label': 'What this degree requires' },
      el('ul', {}, ...counted.map((r) => el('li', {}, el('a', { href: `#${reqAnchorId(r.id)}` }, r.title)))),
    );
  }
  const rows = attentionRows(report, new Set((currentNext?.steps ?? []).flatMap((s) => s.covers ?? [])));
  const steps = currentNext?.steps ?? [];
  if (rows.length === 0 && steps.length === 0) {
    // Nothing to do: say so, with the nearest deadline (DGS 2026-09-27).
    if (currentNext === undefined || report.courseLines.length === 0) return null;
    return el(
      'section',
      { class: 'attention attention-clear', 'aria-labelledby': 'attention-title' },
      el('h3', { id: 'attention-title' }, 'Next steps'),
      el('p', { class: 'attention-empty' }, `Nothing to do right now${currentNext.nearest ? ` — your next deadline is ${currentNext.nearest}` : ''}.`),
    );
  }
  // Floating like the warnings box (DGS 2026-10-08: "Let the Next Steps
  // float around the screen just like warnings"): fixed in the window's
  // corner, above the warnings, open, foldable to its heading by its button —
  // folded stays folded for the session; phones start folded, and so does a
  // window too low for the box and the score together (800 px, DGS 2026-12-22, D9). Its place in the
  // document, and so the reading order, is unchanged. Embedded, it stays in
  // the page, like the warnings.
  const floating = !isEmbedded();
  const folded = floating && (nextStepsFolded ?? (typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(max-width: 900px), (max-height: 800px)').matches));
  const box = el(
    'section',
    { class: `attention${floating ? ' floating' : ''}${folded ? ' folded' : ''}`, 'aria-labelledby': 'attention-title', 'data-key': 'report.nextsteps' },
    // "Next steps" (DGS 2026-09-27): the record-level steps first, numbered,
    // then the rows that need something from the student.
    el(
      'h3',
      { id: 'attention-title' },
      `Next steps (${steps.length + rows.length})`,
      ...(floating
        ? [
            el(
              'button',
              {
                class: 'btn tiny attention-toggle',
                type: 'button',
                'data-key': 'report.nextsteps.toggle',
                'aria-expanded': folded ? 'false' : 'true',
                'aria-controls': 'attention-body',
                onclick: () => {
                  nextStepsFolded = !box.classList.contains('folded');
                  box.classList.toggle('folded', nextStepsFolded);
                  const t = box.querySelector('.attention-toggle');
                  t?.setAttribute('aria-expanded', nextStepsFolded ? 'false' : 'true');
                  if (t) t.textContent = nextStepsFolded ? 'Show' : 'Hide';
                },
              },
              folded ? 'Show' : 'Hide',
            ),
          ]
        : []),
    ),
    el(
      'div',
      { id: 'attention-body', class: 'attention-body' },
    steps.length > 0
      ? el('ol', { class: 'next-steps' }, ...steps.map((s) => el('li', { 'data-step': s.key, ...(s.waiting ? { class: 'waiting' } : {}) }, s.href ? el('a', { href: s.href }, s.text) : s.text))) // `waiting` is muted (style.css, U18)
      : null,
    el(
      'ul',
      {},
      ...rows.map((r) =>
        el(
          'li',
          {},
          el('a', { href: `#${reqAnchorId(r.id)}` }, r.title),
          // A space, so a narrow line can break before the pill (cross-browser
          // review, 2026-10-10: at 320 px "In progress · due next semester"
          // ran out of the box and the page scrolled sideways).
          ' ',
          el('span', { class: `pill s-${r.status} small${pillState(r)}` }, ...pillWords(r)),
          r.deadline && r.deadline.state === 'overdue' ? el('span', { class: 'attention-overdue' }, ' — deadline passed') : null,
          // The row's first sentence as the card shows it (blue-team review
          // 2026-10-17, U19): without its citations, and not at all when it
          // only repeats the pill beside it — the card under it applies both
          // (DGS 2026-10-03, 2026-10-07), and the same column showed the same
          // sentence two ways. The § stays behind the linked card's Relevant
          // Policies.
          attentionSentence(r),
        ),
      ),
    ),
    ),
  );
  return box;
}

/** An allowance card's meter sentence — "3 of the 9 non-CSE allowance
 * credits used." — which the meter beside it already says (DGS 2026-10-07).
 * A limit that is not a whole number (red-team RT-175, 2026-12-10: a
 * Parameters cap of 7.5) and a label naming the Ph.D. or the M.S. (RT-178:
 * "… both your bachelor’s degree and the Ph.D. used.") are allowed. The card
 * drops the sentence alone (`ALLOWANCE_METER_ONLY`); the advisor email drops
 * it from the front of its Why cell (`ALLOWANCE_METER_LEAD`) — one pattern,
 * so the two stay in step. */
const ALLOWANCE_METER = String.raw`\d+(?:\.\d+)? of the \d+(?:\.\d+)? (?:Ph\.D\.|M\.S\.|[^.])*used`;
export const ALLOWANCE_METER_ONLY = new RegExp(`^${ALLOWANCE_METER}\\.?$`);
export const ALLOWANCE_METER_LEAD = new RegExp(`^${ALLOWANCE_METER}\\.\\s*`);

/** A fact that only repeats the pill, such as an allowance's "0 of the 6 … used." beside its "0 of 6 used" meter, is
 * not shown (DGS 2026-10-07: "see any texts can be shortened without losing
 * its meaning"). The copied emails keep the engine's words; they have no
 * pill beside them, and the advisor email already drops the meter sentence.
 * Module-level since U19, so the attention rows apply the same test. */
function repeatsPill(r: RequirementResult, p: DetailPart): boolean {
  const pillWord = r.allowance ? undefined : statusWord(r).toLowerCase();
  return (
    typeof p === 'string' &&
    ((pillWord !== undefined && p.trim().replace(/\.$/, '').toLowerCase() === pillWord) || (r.allowance === true && ALLOWANCE_METER_ONLY.test(p.trim())))
  );
}

/** Abbreviations whose full stop ends no sentence when the next word starts
 * in lower case — "the Ph.D. used", "your Ph.D. entry" (red-team RT-178,
 * 2026-12-10). "… toward the Ph.D. The …" still ends at the stop. */
const ABBREVIATIONS = ['Ph.D', 'M.S', 'e.g', 'i.e'];

/** Cut at a sentence when there is one inside 110 characters; otherwise at a
 * word, with an ellipsis (2026-09-08 — the qualifier row's only full stops
 * are inside "§4.4.1", so it used to break mid-word with no sign of it). A
 * stop counts when white space or the end follows it, and not after an
 * abbreviation that the sentence runs on from (RT-178) — written out in code:
 * a regex lookbehind throws in Safari 14–16.3 (DECISIONS 2026-10-10). */
export function firstSentence(text: string): string {
  for (let i = 1; i <= 110 && i < text.length; i++) {
    const ch = text[i];
    if (ch !== '.' && ch !== '!' && ch !== '?') continue;
    const next = text[i + 1];
    if (next !== undefined && !/\s/.test(next)) continue;
    if (ch === '.' && next !== undefined && ABBREVIATIONS.some((a) => text.slice(0, i).endsWith(a)) && /^[a-z]/.test(text.slice(i + 1).trimStart())) continue;
    return text.slice(0, i + 1).trim();
  }
  if (text.length <= 110) return text.trim();
  const cut = sliceWhole(text, 110);
  const space = cut.lastIndexOf(' ');
  return `${(space > 40 ? cut.slice(0, space) : cut).trim()}…`;
}

/** An attention row's sentence after its pill, or nothing (U19). The
 * citations go first: firstSentence cuts only at a stop followed by a
 * space, so a "(CSE §4.4.2)" removed before the cut cannot move it. */
function attentionSentence(r: RequirementResult): HTMLElement | null {
  const sentence = attentionText(r);
  return sentence === '' ? null : el('span', { class: 'attention-next', 'data-keep-dgs': '' }, ` ${sentence}`);
}

/** The sentence itself, '' for none (exported for tests). A research seminar
 * already done leads the seminar row's facts — the row writes one sentence per
 * seminar in the sheet's order — so the line showed the finished seminar and
 * never the open one (red-team RT-018, 2026-12-10): such leading sentences are
 * skipped, as the advisor email drops them (DGS 2026-09-23). The card keeps
 * them; every other row is unchanged (U19). */
export function attentionText(r: RequirementResult): string {
  let text = withoutCitations(r.detail);
  for (let done; DONE_SEMINAR_RE.test(text) && (done = /^[^.!?]*[.!?](?:\s+|$)/.exec(text)); ) text = text.slice(done[0].length);
  const sentence = firstSentence(text);
  // A row that reads “In progress” names what is (DGS 2026-12-24): its own
  // sentence for that, where the first one does not.
  if (r.underWay?.length && !r.underWay.some((name) => sentence.includes(name))) {
    const now = (r.detailParts ?? []).find((p): p is string => typeof p === 'string' && p.startsWith(NOW_LEAD));
    if (now !== undefined) return fact(now);
  }
  return sentence === '' || repeatsPill(r, sentence) ? '' : sentence;
}

/** Handbook terms the report uses before it explains them (usability review
 * 2026-09-05, item 28). Each entry cites its section; the wording follows the
 * handbook sentences quoted in the engine, and every number a department sets
 * is the one its card reads (red-team RT-142, 2026-12-10: `numbers`, from the
 * Parameters tab — the handbook's own with a key missing, as the titles fall
 * back). The Graduate School's own numbers stay as written (README § A5b): the
 * admission-to-candidacy entry's four semesters, 3.0 and eighth semester, and
 * Academic Code §5.5's five years. */
export function glossaryEntries(program: 'mscse' | 'phd', summerFullTimeCredits?: number, numbers: GlossaryNumbers = {}): [string, string, string][] {
  const gpa = gpaMinText(numbers.gpaMin ?? 3);
  const regular = titleCount(numbers.regularCredits, 24);
  const fullTime = numbers.fullTimeCredits ?? 9;
  const residency = numbers.residencySemesters ?? 4;
  const qualifier = numbers.qualifierSemesters ?? 4;
  const courses = numbers.categoryCourses ?? 3;
  const groups = numbers.categoryGroups ?? 3;
  const floor = numbers.categoryMinGrade ?? 'B';
  return [
    // The pill words, defined once (clarity review 2026-09-26); no pill is
    // renamed. The decider's title is the tab's own (P-60).
    ['Met', 'Satisfied by what you have entered.', ''],
    // Two words again since 2026-12-24 (DGS): what is under way, and what is not.
    ['In progress', 'Not satisfied yet, but something under way counts toward it, such as a course you are taking now. The row names it.', ''],
    ['Not met', 'Not satisfied yet, and nothing under way counts toward it; a course registered for a later semester has not started. The row says what is needed. It is not late.', ''],
    ['Conditionally met', 'Satisfied once the approval the row names is recorded.', ''],
    ['Overdue', `The handbook’s deadline has passed — talk to the ${program === 'mscse' ? 'ADGS' : 'DGS'}.`, ''],
    // The deadline alert (DGS 2026-09-28): one semester's notice, in the pill's own colour.
    ['Due this semester · Due next semester', 'The handbook’s deadline for that row falls in the current semester or the one after — plan for it now.', ''],
    // "Does not apply" rows are not shown since 2026-10-05 (DGS), so only the allowance's word is left.
    ['Not used yet', 'An allowance you have not drawn on yet.', ''],
    // Which document a section is from (DGS 2026-10-03) — the masthead says
    // it too, but the embedded page has no masthead.
    ['Section references (§)', 'CSE § is the CSE Graduate Handbook. Academic Code § is the Graduate School’s Academic Code, and DGS Handbook § is the Graduate School’s handbook for directors of graduate studies.', ''],
    ['Cumulative GPA', `The grade-point average over all your graduate coursework at Notre Dame, as the registrar computes it; continuation, candidacy and graduation require at least ${gpa}.`, '§2.2'],
    // As the course rules page words it (review B-24, 2026-09-18): the others
    // count toward the total, and some are required in their own right
    // (policy review round 4, P4-text-5; DGS 2026-10-12).
    [
      'Regular course',
      `A lecture-style course. Only regular courses count toward the ${regular} regular-course credits; seminars, research, independent study and project credits count toward the degree total instead, and some are required in their own right: ${program === 'mscse' ? 'the M.S. project or thesis credits (§3.2)' : 'the first-year research seminars (§4.2)'}.`,
      program === 'mscse' ? '§3.2' : '§4.2',
    ],
    // The handbook's own nine (§2.1.2), and the rules the residency count
    // has applied since 2026-10-03 (second reconciliation pass).
    [
      'Full-time',
      // The MSCSE's summer floor too (policy review round 3, P3-text-ui-5): the
      // residency row counts it; the Ph.D. never counts a summer.
      `A semester in which you register for at least ${countWord(fullTime, 9)} ${fullTime === 1 ? 'credit hour' : 'credit hours'} — withdrawn and incomplete courses count as registrations — or one you tick as full-time on research. A summer session with any registration counts when the spring before or the fall after was full-time (Academic Code §3.6)${program === 'mscse' && summerFullTimeCredits !== undefined ? `; on the MSCSE, a summer session with ${summerFullTimeCredits} or more registered credits counts on its own (DGS Handbook §10.3.2)` : ''}.`,
      '§2.1.2',
    ],
    program === 'mscse'
      ? ['Residency', 'Registration in full-time status for one semester during the academic year, or for one summer session.', '§3.3']
      : ['Residency', `Full-time status for ${residency === 1 ? 'one semester' : `${countWord(residency, 4)} consecutive semesters`}, not counting summer sessions, counted from the term you entered the program.`, '§4.3'],
    ...(program === 'phd'
      ? ([
          ['Qualifying examination (qualifier)', `Three components — core knowledge, category specialization and the research component — all to be completed within ${countWord(qualifier, 4)} ${qualifier === 1 ? 'semester' : 'semesters'} of starting; the DGS may extend the deadline case by case.`, '§4.4'],
          ['Core knowledge', 'An Operating Systems course, an Algorithms course and a Computer Architecture course, passed at Notre Dame or at a previous institution (undergraduate or graduate; a previous-institution course counts once the DGS confirms it).', '§4.4.1'],
          [
            'Specialization (category specialization)',
            // Spelled as the card's title spells them (categoriesTitle, phd.ts).
            `${titleCountWord(courses, 3)} ${courses === 1 ? 'course' : 'courses'} from ${countWord(groups, 3)} ${groups === 1 ? 'specialization group' : 'distinct specialization groups'}, ${courses === 1 ? 'passed' : 'each passed'} with ${/^A/.test(floor) ? 'an' : 'a'} ${floor} or higher. A course may count for both core knowledge and specialization.`,
            '§4.4.2',
          ],
          ['Research qualifier', `Within ${titleCount(numbers.researchMonths, 18)} ${numbers.researchMonths === 1 ? 'month' : 'months'} of entering the program, your research advisor determines whether you have passed the research component and files the form.`, '§4.4.3'],
          ['Oral Candidacy Exam (OCE)', `The candidacy examination of §4.5, sometimes called the dissertation proposal: a written proposal and an oral exam before your committee. It must be taken before the end of your ${ordinalWord(numbers.oceSemester ?? 8)} semester in the program.`, '§4.5'],
          // A separate step since DGS 2026-10-04 ("OCE and doctoral candidacy are two different things").
          // Every condition the card lists (policy review round 3, P3-dh-6-9-2).
          ['Admission to doctoral candidacy', 'The Graduate School’s own step after the OCE, applied for through the Grad Admin: it needs the OCE passed, four consecutive full-time semesters, the coursework complete with a cumulative GPA of 3.0 or better, the Responsible Conduct of Research and ethics training, and a tenured or tenure-track dissertation advisor or co-advisor — all by the end of your eighth semester.', 'Academic Code §6.2.9; DGS Handbook §3.22.3'],
          // Policy review round 3, P3-cse-5-6-3: the student's own Notre Dame
          // MSCSE is not transfer credit (DGS 2026-10-03) — unless five years or
          // more separate it from the Ph.D. (DGS 2026-10-06; Academic Code §5.5).
          [
            'Transfer credit',
            `Graduate courses from another program — at another university, or a master’s in another Notre Dame department — may count within §5.2’s caps and ${countWord(numbers.transferWindowYears, 5)}-year window, with the DGS’s recommendation and the Graduate School’s approval. Your own Notre Dame MSCSE coursework (including a 4+1’s) is not transfer credit: the Graduate School treats the CSE MSCSE and Ph.D. as one graduate program, so it counts as Ph.D. coursework — unless five years or more separate the MSCSE from the Ph.D., when the DGS reviews it and the Graduate School must approve it (Academic Code §5.5).`,
            '§5.2',
          ],
        ] as [string, string, string][])
      : ([
          ['Project or thesis', `${titleCountWord(numbers.projectCredits, 6)} ${numbers.projectCredits === 1 ? 'credit' : 'credits'} of Master’s project (CSE 68902) or Master’s thesis direction (CSE 68901), in addition to the ${regular} regular-course credits.`, '§3.2, §3.4'],
          // The MSCSE tab's decider (DGS 2026-09-11): the glossary is exempt
          // from the page's DGS → ADGS rewrite, so it says ADGS itself, as the
          // tab's requests do (policy review round 4, P4-text-6; DGS 2026-10-12).
          ['Transfer credit', 'Graduate courses from another program may count toward the course requirement within the handbook’s caps, with the ADGS’s recommendation and the Graduate School’s approval.', '§5.2'],
        ] as [string, string, string][])),
    // One sentence each and a pointer at the next entry (trim review
    // 2026-09-18, P-17): the example list was the contact card's line again
    // and still said "on this page", which R-16 had already retired there.
    ...(program === 'mscse'
      ? ([['ADGS', 'The Assistant Director of Graduate Studies — the faculty member who decides, by the handbook and the course rules, every requirement for MSCSE students. Processing is the Grad Admin’s job.', '§1']] as [string, string, string][])
      : ([['DGS', 'The Director of Graduate Studies — the faculty member who decides, by the handbook and the course rules, whether each requirement here is satisfied. Processing is the Grad Admin’s job.', '§1']] as [string, string, string][])),
    // A definition only: "Requests go by email; this page sends nothing" is on
    // the request cards and in every dialog's last step (trim review
    // 2026-09-18, P-35). On the M.S. tab the decider is the ADGS, as the entry
    // one line above says (P-60; DGS 2026-09-11) — the glossary is exempt from
    // first-mention.ts's DGS→ADGS rewrite, so it must say so itself.
    [
      'Grad Admin',
      program === 'phd'
        ? 'The Graduate Program Administrator: processes what the DGS has decided and keeps the official record — transfer credit (§5.2), the qualifier’s completion (§4.4), exam and defense forms (§4.5–4.7), the MSCSE along the way (§4.5).'
        : 'The Graduate Program Administrator: processes what the ADGS has decided and keeps the official record — transfer credit (§5.2), and the exam and defense forms (§3.4).',
      '§5.2',
    ],
  ];
}

function glossary(program: 'mscse' | 'phd', summerFullTimeCredits?: number, numbers?: GlossaryNumbers): HTMLElement {
  const entries = glossaryEntries(program, summerFullTimeCredits, numbers);
  return el(
    'details',
    { class: 'glossary', 'data-key': 'report.glossary' },
    el('summary', {}, 'Terms used here'),
    el(
      'dl',
      {},
      ...entries.flatMap(([term, text, section]) => [
        el('dt', {}, term, ...(section ? [' ', el('span', { class: 'chip-note' }, section)] : [])),
        el('dd', {}, text),
      ]),
    ),
    // The glossary's § chips are plain spans, not links; only the rows' §
    // buttons open the handbook text (trim review 2026-09-18, P-32).
    // "Relevant Policies" is the selector's name since 2026-10-04 (blue-team
    // review 2026-10-17, U20: "Details" sent the student to the alpha and
    // privacy strips, the page's two actual "Details" summaries).
    el('p', { class: 'hint' }, 'Paraphrased; each requirement’s Relevant Policies gives the rule in the document’s own words.'),
  );
}

