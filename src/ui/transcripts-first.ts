// The list of transcripts that stands where the results would while one is
// missing, and the line on the results once the student went on without it (DGS
// 2026-12-27; missing-transcripts.ts says which, when and why).
//
// The list is the report's panel (the navy head, the ruled rows, a mark for
// each), so it reads as "your results, once these are in". Its Import buttons
// press the Transcripts card's own, so a file is read, previewed and added in
// one place, with that card's rules.
import { el } from './dom.ts';
import { continueLabel, continueNote, listHeading, missingCount, notImportedLine, requestsLackLine, skippedLine, type RequestCard, type TranscriptsState, type WantedTranscript } from './missing-transcripts.ts';
import { plural } from './words.ts';

export interface ListActions {
  /** The Import of a row, as the Transcripts card has it now: active, or
   * inactive with its reason (another transcript open, being read). `key` is
   * the button's, here and below. */
  importButton: (t: WantedTranscript, key: string) => HTMLElement;
  /** The Answer button of the earlier-degrees line. */
  answerButton: (key: string) => HTMLElement;
  /** "Continue without them for now". */
  goOn: (key: string) => void;
}

/** One line of the list: its mark (style-app.css), the transcript's name as its
 * row in the card has it, and how it stands. One that is on the record says how
 * much of it is — “Added” is true of an import and of courses typed by hand; a
 * missing one has its button, and under it what it is for. */
function line(name: string, state: WantedTranscript['state'], standing: Node | string, why?: string, open = 'Missing'): HTMLElement {
  const missing = state === 'missing';
  const word = (text: string): HTMLElement => el('span', { class: 'transcript-word' }, text);
  return el(
    'li',
    { class: `transcript is-${state}` },
    el('span', { class: 'transcript-name' }, name),
    typeof standing === 'string' ? word(standing) : standing,
    missing ? el('span', { class: 'transcript-why' }, word(open), why ? ` — ${why}` : '') : null,
  );
}

/** The head, the lines and Continue: the same at the top of a phone's page
 * (`top`), where the score would be, without what each is for — the
 * Transcripts card comes right after it. */
function listOf(state: TranscriptsState, actions: ListActions, top: boolean): HTMLElement[] {
  const count = missingCount(state);
  const key = (id: string): string => `transcripts.${top ? 'top.' : ''}${id}`;
  const lines = state.wanted.map((t) =>
    line(t.label, t.state, t.state === 'missing' ? actions.importButton(t, key(t.id)) : t.state === 'skipped' ? 'Skipped' : `Added · ${plural(t.courses, 'course')}`, top ? undefined : t.why),
  );
  if (state.earlierOpen) lines.push(line('Your earlier degrees', 'missing', actions.answerButton(key('answer')), top ? undefined : 'they decide which other transcripts you need.', 'Not answered'));
  return [
    el('div', { class: 'scorehead' }, el('div', {}, el('div', { class: 'headline' }, listHeading(state)), count ? el('div', { class: 'subline' }, count) : null)),
    el('ul', { class: 'transcript-list' }, ...lines),
    el(
      'div',
      { class: 'go-on' },
      el('button', { class: 'btn', type: 'button', 'data-key': key('without'), onclick: () => actions.goOn(key('without')) }, continueLabel(state)),
      el('p', { class: 'hint' }, continueNote(state)),
    ),
  ];
}

/** The list in the report's place. `newRecord`: nothing entered yet, so
 * “Missing” is what there is to do, not something forgotten. */
export function transcriptsFirst(state: TranscriptsState, actions: ListActions, newRecord: boolean): HTMLElement {
  return el(
    'section',
    { class: `audit transcripts-first${newRecord ? ' new-record' : ''}`, 'aria-label': 'Transcripts to import' },
    el('a', { class: 'jump-link back-link', href: '#main' }, '↑ Back to your inputs'),
    ...listOf(state, actions, false),
  );
}

/** …and at the top of a phone's page. */
export function transcriptsFirstSummary(state: TranscriptsState, actions: ListActions): HTMLElement {
  return el('section', { class: 'summary-mobile transcripts-first', 'aria-label': 'Transcripts to import' }, ...listOf(state, actions, true));
}

/** What is missing, in amber, and the way to it. `importThem`, absent where
 * nothing can be imported (simulation mode), leads to the first missing one's
 * row. */
function missingBox(state: TranscriptsState, text: string, key: string, importThem?: () => void): HTMLElement {
  const label = state.missing.length === 0 ? 'Answer' : state.missing.length === 1 ? 'Import it' : 'Import them';
  return el('p', { class: 'not-imported-box' }, `⚠ ${text} `, importThem ? el('button', { class: 'btn tiny', type: 'button', 'data-key': `${key}.import`, onclick: importThem }, label) : null);
}

/** On the results: what is not in them, right under the score. */
export function notImportedNote(state: TranscriptsState, key: string, importThem?: () => void): HTMLElement | null {
  const missing = notImportedLine(state);
  const skipped = skippedLine(state);
  if (missing === undefined && skipped === undefined) return null;
  return el(
    'div',
    { class: 'not-imported', role: 'note', 'data-key': key },
    missing === undefined ? null : missingBox(state, missing, key, importThem),
    skipped === undefined ? null : el('p', { class: 'not-imported-skipped' }, skipped),
  );
}

/** On a request card: what that means for its request. */
export function requestsLackNote(state: TranscriptsState, card: RequestCard, answersDecide: boolean, importThem: () => void): HTMLElement | null {
  const line = requestsLackLine(state, card, answersDecide);
  const key = `${card}.notImported`;
  return line === undefined ? null : el('div', { class: 'not-imported', role: 'note', 'data-key': key }, missingBox(state, line, key, importThem));
}
