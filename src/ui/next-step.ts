// The next step, highlighted after every step the student finishes (DGS
// 2026-10-16, for the earlier-degrees Done: "Highlight the next step on the
// page"; 2026-10-17, for every step: "after student completes each step,
// highlight the next things to do. Just like how transcript upload was
// highlighted after clicking 'Done' in the standing choices").
//
// What the page asks for is read off the page after every render
// (`pendingOn`), in the order a student takes it (`ORDER`): the Notre Dame
// import while the record is new (the card's "Start here"); what the
// transcript set (Your standing); the earlier-degrees questions and their
// Done; each earlier-transcript row still without its courses; then the
// Next steps list, item by item (next-steps.ts STEP_KEYS). When a change the
// student made (app.ts `update`) leaves one of them no longer asked for, that
// step is finished (`finishedBetween`), and the next one (`nextAfter`) — the
// first still asked for AFTER it, else the first still asked for; after an
// earlier transcript, the rows the earlier degrees still ask for first — is
// scrolled into view, focused, ringed with a pulsing "Next step" tag and said
// in a message (`showNextStep`), for a button and for an answer in a field
// alike (DGS 2026-10-17: "Scroll and focus too"). A step that waits on
// someone else, or has no place on the page, is never next. The ring stays,
// pulsing, until that step is done (DGS 2026-11-05: "let it keep blinking
// until students perform that step"): render() rebuilds the page on every
// change, so `keepRing` puts it back in the step's new place after each
// render while the page still asks for it; a record put in the record's
// place (a file loaded, its Undo, simulation mode, Reset) ends it.
import { applyDeciderRule } from './first-mention.ts';
import { STEP_KEYS, type NextStep, type StepKey } from './next-steps.ts';

/** One thing the page asks for: `import.nd`, `earlier.done`,
 * `import:<slot>` (an earlier-transcript row) or `step:<key>`. */
export type PendingId = string;

const SLOTS = ['bachelors', 'masters', 'phd'] as const;
const BEFORE_TRANSCRIPTS: readonly StepKey[] = ['standing.entry', 'standing.check', 'earlier-degrees', 'transfer-term'];
/** The order a student takes them in: the transcripts and what they set
 * first, then the Next steps list in its own order. */
export const ORDER: readonly PendingId[] = [
  'import.nd',
  ...BEFORE_TRANSCRIPTS.map((k) => `step:${k}`),
  'earlier.done',
  ...SLOTS.map((s) => `import:${s}`),
  ...STEP_KEYS.filter((k) => !BEFORE_TRANSCRIPTS.includes(k)).map((k) => `step:${k}`),
];
const rank = (id: PendingId): number => {
  const i = ORDER.indexOf(id);
  return i < 0 ? ORDER.length : i;
};

/** What the page asks for now. `newRecord`: nothing entered yet — no
 * course, milestone or GPA (app.ts `untouched`). */
export function pendingOn(doc: ParentNode, steps: readonly NextStep[], newRecord = false): Set<PendingId> {
  const out = new Set<PendingId>();
  // The Notre Dame import, while the record is new (the card's "Start here";
  // DGS 2026-10-17, "New record only"): a record with courses typed or loaded
  // is not sent back to it.
  if (newRecord && doc.querySelector('[data-key="import.nd"]') && !doc.querySelector('[data-key="import.nd.remove"]')) out.add('import.nd');
  if (doc.querySelector('[data-key="earlier.done"]')) out.add('earlier.done');
  // An earlier-transcript row offers Import while it has no courses (Remove once it has).
  const slotsWith = (prefix: string): string[] => [...doc.querySelectorAll<HTMLElement>(`.external-slot [data-key^="${prefix}"]`)].map((b) => b.getAttribute('data-key')!.slice(prefix.length));
  for (const slot of importsAsked(slotsWith('ext.import.'), slotsWith('ext.remove.'))) out.add(`import:${slot}`);
  for (const s of steps) out.add(`step:${s.key}`);
  return out;
}

/** The earlier-transcript rows still asked for: those offering Import
 * (`offering`), less the second graduate row once one holds courses
 * (`holding`). The earlier-degrees answer says "a graduate degree at another
 * university", not which, so its transcript goes in the Master's row or the
 * Ph.D. row, once (DGS 2026-10-27: after a Master's transcript, the Ph.D.
 * row was highlighted next). The other row stays on the page. */
export function importsAsked(offering: readonly string[], holding: readonly string[]): string[] {
  const graduateIn = holding.some((slot) => slot !== 'bachelors');
  return offering.filter((slot) => slot === 'bachelors' || !graduateIn);
}

/** What was asked for before and is not any more: the steps just finished. */
export function finishedBetween(before: ReadonlySet<PendingId>, now: ReadonlySet<PendingId>): PendingId[] {
  return [...before].filter((id) => !now.has(id));
}

// Skipping a step (DGS 2026-11-07: "Keep pulsing, but allow students to skip
// the step and move on to the next"). The optional Undergraduate row on the
// Ph.D. tab offers Skip (external-upload.ts); its id is saved on the record
// (`Student.skippedSteps`). The page still asks for the step — its Import
// stays, and importing into it later is a finished step like any other — but
// it is never highlighted again: `stillToDo` leaves it out of what the next
// step is chosen from and what keeps the ring, and the Skip itself is
// finished like the step (`skippedBetween`), so the next one is highlighted.

/** The steps a change finished, for choosing the next one: those it left no
 * longer asked for (`finishedBetween`) and those it skipped (`skippedBetween`)
 * — and, when the change names the only steps it can finish (`canFinish`),
 * just those. An earlier-degrees answer finishes the earlier-degrees step
 * alone (`EARLIER_ANSWER_FINISHES`: the answer that completes the questions,
 * after which Done is next). The other steps an answer takes off the page —
 * the Undergraduate row after “Notre Dame — …”, the graduate rows after “No”,
 * Done itself when a changed answer leaves the questions incomplete again —
 * are dropped, not done: counted as finished, they sent the page to the step
 * after them (the advisor box, 2,000 px down) in the middle of the questions
 * (DGS 2026-12-05: “Yes, fix it”). A dropped step that was ringed loses its
 * ring (`keepRing`), and nothing else is ringed for it. */
export function finishedIn(
  before: ReadonlySet<PendingId>,
  now: ReadonlySet<PendingId>,
  skippedBefore: ReadonlySet<PendingId>,
  skippedNow: ReadonlySet<PendingId>,
  canFinish?: readonly PendingId[],
): PendingId[] {
  const finished = [...finishedBetween(before, now), ...skippedBetween(skippedBefore, skippedNow, before)];
  return canFinish ? finished.filter((id) => canFinish.includes(id)) : finished;
}

/** What an earlier-degrees answer can finish (`finishedIn`). */
export const EARLIER_ANSWER_FINISHES: readonly PendingId[] = ['step:earlier-degrees'];

/** The steps a record skipped. */
export function skippedOf(record: { skippedSteps?: readonly string[] }): Set<PendingId> {
  return new Set(record.skippedSteps ?? []);
}

/** What the page asks for (`now`), less what the student skipped. */
export function stillToDo(now: ReadonlySet<PendingId>, skipped: ReadonlySet<PendingId>): Set<PendingId> {
  return new Set([...now].filter((id) => !skipped.has(id)));
}

/** The steps skipped by a change: skipped now, not before, and asked for
 * before it — finished, for choosing the next step. */
export function skippedBetween(before: ReadonlySet<PendingId>, now: ReadonlySet<PendingId>, askedBefore: ReadonlySet<PendingId>): PendingId[] {
  return [...now].filter((id) => !before.has(id) && askedBefore.has(id));
}

/** The order to look for the next step in, after `finished` was done: what
 * is still asked for after the earliest of them, then from the start. After
 * an earlier transcript, the rows the earlier degrees still ask for come
 * first, in their order — the bachelor's, then the graduate degree (DGS
 * 2026-10-27: "The order of highlights should match the prior study
 * selection"; a Master's transcript imported first left the Undergraduate
 * row behind it, reached only once the Next steps list was done). */
export function nextOrder(finished: readonly PendingId[], now: ReadonlySet<PendingId>, skipped: readonly PendingId[] = []): PendingId[] {
  const from = Math.min(...finished.map(rank));
  const open = [...now].sort((a, b) => rank(a) - rank(b));
  const isRow = (id: PendingId): boolean => id.startsWith('import:');
  // The Notre Dame transcript skipped (DGS 2026-12-08: "They may want to just
  // check the BS or MS transcripts"): the earlier transcripts' rows come
  // first — what the student came for — after the earlier-degrees answer
  // when a record still lacks one.
  const earlier: PendingId[] = skipped.includes('import.nd') ? open.filter((id) => id === 'step:earlier-degrees' || id === 'earlier.done' || id.startsWith('import:')) : [];
  const rows = finished.some(isRow) ? open.filter(isRow) : [];
  const rest = open.filter((id) => !rows.includes(id) && !earlier.includes(id));
  return [...earlier, ...rows, ...rest.filter((id) => rank(id) > from), ...rest.filter((id) => rank(id) <= from)];
}

export interface NextStepTarget {
  /** What is ringed: the control's row or field, or a card. */
  box: HTMLElement;
  /** What takes focus: the control, or the card's heading. */
  focus: HTMLElement;
  /** What the message says (W-CL525–W-CL527). */
  message: string;
  /** The step it is (`keepRing` finds it again after a render). */
  id: PendingId;
}

/** A control the student can use now (not one shown inactive with a reason). */
const usable = (e: Element | null | undefined): e is HTMLElement => e instanceof HTMLElement && e.getAttribute('aria-disabled') !== 'true' && !(e as HTMLButtonElement).disabled;

/** The control's own row or field, where the ring goes. A radio's is its
 * question — the fieldset round the legend and every answer (red-team RT-176,
 * 2026-12-10): `closest` takes the NEAREST match, so the label round the
 * first answer won, and the ring singled out "Yes" with its stroke over the
 * question's text. Focus still goes to the first answer. */
const boxOf = (control: HTMLElement): HTMLElement =>
  (control instanceof HTMLInputElement && control.type === 'radio' ? control.closest<HTMLElement>('fieldset') : null) ??
  (control.closest('.external-slot, .earlier-done, fieldset, .field, label, td, li, .save-buttons, p') as HTMLElement | null) ??
  control.parentElement ??
  control;

/** The first question in `root` with no answer picked: its first option. */
function firstUnanswered(root: Element | null): HTMLElement | null {
  if (!root) return null;
  const groups = new Map<string, HTMLInputElement[]>();
  for (const r of root.querySelectorAll<HTMLInputElement>('input[type="radio"]')) groups.set(r.name, [...(groups.get(r.name) ?? []), r]);
  for (const options of groups.values()) if (!options.some((o) => o.checked)) return options[0] ?? null;
  return null;
}

/** Where each Next steps item is done, when the page has a control for it.
 * `step` is the item as listed, for a key whose place depends on its text. */
const CONTROL: Partial<Record<StepKey, (doc: Document, step: NextStep) => Element | null | undefined>> = {
  'standing.entry': (d) => d.querySelector('[data-key="standing.season"]'),
  // Ended-semester courses still In progress (blue-team review 2026-10-17,
  // U21): the Transcripts card's "Import again" when the step offers it (its
  // link says so); otherwise the first such course's grade box (DGS
  // 2026-12-22; app.ts gradeCell marks it). An inactive button (a preview
  // open, simulation mode) is not usable, so the card is ringed instead.
  'grades.update': (d, step) => d.querySelector(step.href === '#transcripts' ? '[data-key="import.nd"]' : '#coursework select[data-stale]'),
  // No fallback to "Set the exact semester" (blue-team review 2026-10-17, U4):
  // that button is optional, and the step never lists a "before" reading.
  'standing.check': (d) => d.querySelector('[data-key="standing.entry.confirm"]') ?? d.querySelector('[data-key="standing.bachelors.confirm"]'),
  'earlier-degrees': (d) => d.querySelector('[data-key="earlier.answer"]') ?? firstUnanswered(d.getElementById('earlier-degrees')),
  // The transfer's semester (red-team RT-134): asked in the Change dialog
  // beside the earlier-degrees line.
  'transfer-term': (d) => d.querySelector('[data-key="transcripts.background.change"]'),
  'coursework.degrees': (d) => [...d.querySelectorAll<HTMLSelectElement>('select[data-key$=".countedToward"]')].find((s) => s.value === ''),
  'review.send': (d) => d.querySelector('[data-key="review.copy"]'),
  'advisor.name': (d) => d.querySelector('[data-key="milestone.advisorName"]'),
  'advisor.tenure': (d) => firstUnanswered(d.querySelector('[data-key^="milestone.advisorTtt."]')?.closest('fieldset') ?? null),
  'advisor.approved': (d) => d.querySelector('[data-key^="attest.my-advisor-approved-my-coursework"]'),
  // Each request has its own button since 2026-12-19.
  'transfer.send': (d) => d.querySelector('[data-key="gradadmin.transfer"]'),
  'qualifier.send': (d) => d.querySelector('[data-key="gradadmin.qualifier"]'),
  'ms-candidacy': (d) => d.querySelector('[data-key="gradadmin.masters"]'),
  'masters.send': (d) => d.querySelector('[data-key="gradadmin.masters"]'),
};

/** A transcript row's Import, ringed with its row (W-CL525). */
function importTarget(button: Element | null): Omit<NextStepTarget, 'id'> | undefined {
  if (!usable(button)) return undefined;
  const row = (button.closest('.external-slot, .transcript-upload') as HTMLElement | null) ?? boxOf(button);
  const label = row.querySelector('.slot-label')?.textContent?.trim() || 'transcript';
  return { box: row, focus: button, message: `Next step: import your ${label} (highlighted).` };
}

/** Where `id` is done on the page, if it can be done now. */
export function targetOf(doc: Document, id: PendingId, steps: readonly NextStep[], program: 'mscse' | 'phd'): NextStepTarget | undefined {
  const found = placeOf(doc, id, steps, program);
  return found ? { ...found, id } : undefined;
}

function placeOf(doc: Document, id: PendingId, steps: readonly NextStep[], program: 'mscse' | 'phd'): Omit<NextStepTarget, 'id'> | undefined {
  if (id === 'import.nd') return importTarget(doc.querySelector('[data-key="import.nd"]'));
  if (id.startsWith('import:')) return importTarget(doc.querySelector(`[data-key="ext.import.${id.slice('import:'.length)}"]`));
  if (id === 'earlier.done') {
    const done = doc.querySelector('[data-key="earlier.done"]');
    return usable(done) ? { box: boxOf(done), focus: done, message: 'Next step: click Done to save your answers about your earlier degrees (highlighted).' } : undefined;
  }
  const key = id.slice('step:'.length) as StepKey;
  const step = steps.find((s) => s.key === key);
  if (!step || step.waiting || !step.href) return undefined;
  // The step as the page lists it (its DGS already the ADGS on the MSCSE
  // tab); a list not shown (a new record) — its text, with the same rule.
  let text = doc.querySelector(`[data-key="report.nextsteps"] li[data-step="${key}"]`)?.textContent?.trim();
  if (!text) {
    const words = doc.createElement('span');
    words.textContent = step.text;
    applyDeciderRule(words, program);
    text = words.textContent ?? step.text;
  }
  const message = `Next step: ${text}`;
  const control = CONTROL[key]?.(doc, step);
  if (usable(control)) return { box: boxOf(control), focus: control, message };
  const card = doc.getElementById(step.href.slice(1));
  if (!card) return undefined;
  return { box: card, focus: card.querySelector<HTMLElement>('h2, h3, legend') ?? card, message };
}

/** The next step after `finished`, or undefined when nothing on the page is left to do. */
export function nextAfter(doc: Document, finished: readonly PendingId[], now: ReadonlySet<PendingId>, steps: readonly NextStep[], program: 'mscse' | 'phd', skipped: readonly PendingId[] = []): NextStepTarget | undefined {
  for (const id of nextOrder(finished, now, skipped)) {
    const target = targetOf(doc, id, steps, program);
    if (target) return target;
  }
  return undefined;
}

/** The element ringed now, and the step it is for with the record it was
 * shown on — the student object, which a loaded file, its Undo, simulation
 * mode and Reset replace (app.ts). */
let ringed: HTMLElement | undefined;
let ringedStep: { id: PendingId; record: object } | undefined;

/** One ring at a time: a step finished while the last ring is on moves it. */
function ringOnly(box: HTMLElement | undefined): void {
  if (ringed !== box) ringed?.classList.remove('next-step-ring');
  box?.classList.add('next-step-ring');
  ringed = box;
}

/** Scroll to the next step, focus it, ring it and say it. `record`: the
 * student record it is shown on. */
export function showNextStep(target: NextStepTarget | undefined, say: (message: string) => void, record: object): void {
  if (!target) return;
  const { box, focus, message, id } = target;
  const reduce = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  ringOnly(box);
  ringedStep = { id, record };
  // A heading takes focus only with a tabindex.
  if (focus.tabIndex < 0 && !focus.hasAttribute('tabindex')) focus.setAttribute('tabindex', '-1');
  focus.focus({ preventScroll: true });
  box.scrollIntoView({ block: 'center', behavior: reduce ? 'auto' : 'smooth' });
  say(message);
}

/** After every render (app.ts): the ringed step, while the page still asks
 * for it (`now`) on the same record, ringed again in its new place — no
 * scroll, no focus, no message. A step that cannot be done just now (its
 * Import inactive while a preview is open) has no ring until it can; a step
 * done, or another record, ends it. */
export function keepRing(doc: Document, now: ReadonlySet<PendingId>, steps: readonly NextStep[], program: 'mscse' | 'phd', record: object): void {
  if (!ringedStep) return;
  if (ringedStep.record !== record || !now.has(ringedStep.id)) {
    ringedStep = undefined;
    ringOnly(undefined);
    return;
  }
  ringOnly(targetOf(doc, ringedStep.id, steps, program)?.box);
}
