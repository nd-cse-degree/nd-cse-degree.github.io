// "Where is my record?" — for a student who used the tool at its old address
// and arrives at this one (the app moved to its own organization, DGS
// 2026-12-21; docs/DECISIONS.md). The record lives in the browser storage of
// the address the page was opened at, so this page starts empty and cannot see
// it. The old address keeps a page that saves it to a file (old-address/), and
// this note says so: one quiet line under the tools row, beside "Load a file",
// only while this page holds nothing of the student's, and only for the first
// year. After MOVED_NOTE_UNTIL it is never drawn: delete this file then.
import { el } from './dom.ts';
import { formatYmdLong } from './handbook.ts';

/** Where the app was until the move. */
export const OLD_ADDRESS = 'https://tjungnd.github.io/ND-CSE-Degree-Requirement-Progress-Simulation/';

/** The old address, opened to look for a record: with `my-record` its page
 * answers a student whose browser holds nothing there, instead of sending them
 * straight back here (old-address/moved.js LOOKING). */
export const LOOK_AT_OLD_ADDRESS = `${OLD_ADDRESS}?my-record=1`;

/** The day the old address became the "this page has moved" page. */
export const MOVED_ON = '2026-12-22';

/** The last day the note is shown. */
export const MOVED_NOTE_UNTIL = '2027-12-31';

/** Whether the note is shown: nothing of the student's is on this page yet,
 * within the first year. Never in the frame (?embed=1): what a frame saved is
 * kept apart from what the full page saved, so the old address opened on its
 * own could not show it either. */
export function movedNoteShown(args: { todayIso: string; holdsEntries: boolean; simulating: boolean; embedded: boolean }): boolean {
  return !args.holdsEntries && !args.simulating && !args.embedded && args.todayIso <= MOVED_NOTE_UNTIL;
}

export function movedNote(): HTMLElement {
  return el(
    'p',
    { class: 'hint moved-note', 'data-key': 'moved.note' },
    `Used this tool before ${formatYmdLong(MOVED_ON) ?? MOVED_ON}? Your record is still in the browser you used, at the old address. `,
    el('a', { href: LOOK_AT_OLD_ADDRESS }, 'Open the old address'),
    ' there, save your record to a file, then choose “Load a file” here.',
  );
}
