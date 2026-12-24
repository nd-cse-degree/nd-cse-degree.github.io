// The coloured mark that opens a per-course line (DGS request 2026-09-06):
// ✓ green "counts", ◐ amber "counts once passed" ("in progress" until
// 2026-12-24), ● blue "pending approval", ✕ red "does not count" — shared by the coursework table (app.ts) and the
// prior-university verdicts (external-upload.ts). A different shape per
// colour, plus a spoken word, so the meaning does not rest on colour alone
// (WCAG 1.4.1).
//
// "In progress" and "pending approval" were one amber ● until 2026-09-13, when
// the DGS asked for the three live states to be told apart: a course the
// student is TAKING and a course waiting on someone's signature are different
// things, and only one of them is theirs to act on.
import type { ConditionMark, CourseLine } from '../engine/types.ts';
import { el } from './dom.ts';

export type Mark = CourseLine['mark'];

const WORD: Record<Mark, string> = {
  counts: 'counts',
  in_progress: 'counts once passed', // taken now, or registered for a later semester — the line's own words say which (DGS 2026-12-24)
  pending: 'pending approval',
  excluded: 'does not count',
};

const GLYPH: Record<Mark, string> = {
  counts: '✓',
  in_progress: '◐',
  pending: '●',
  excluded: '✕',
};

/** A condition on a result card (DGS 2026-10-06: "In the progress result
 * cards, it's hard to see what are met and what are not met"): the same four
 * shapes and colours as the course table, with the condition's own words. */
// Who a waiting condition waits for (red-team RT-173, 2026-12-10): a
// dual-degree course whose only wait is the plan of study waits for the
// Graduate School, not the DGS (DECISIONS 2026-10-11, P4-ac-5).
const CONDITION_WORD: Record<ConditionMark, string> = {
  met: 'met',
  in_progress: 'counts once passed', // as in the course table: its courses may only be registered (DGS 2026-12-24)
  waiting: 'waiting for the DGS',
  waiting_graduate_school: 'waiting for the Graduate School',
  waiting_both: 'waiting for the DGS and the Graduate School',
  not_yet: 'not met',
};
const CONDITION_AS_MARK: Record<ConditionMark, Mark> = { met: 'counts', in_progress: 'in_progress', waiting: 'pending', waiting_graduate_school: 'pending', waiting_both: 'pending', not_yet: 'excluded' };

/** The words a condition's mark speaks and shows on hover. */
export function conditionWord(mark: ConditionMark): string {
  return CONDITION_WORD[mark];
}

export function conditionMark(mark: ConditionMark): HTMLElement {
  const as = CONDITION_AS_MARK[mark];
  return el(
    'span',
    { class: `mark mark-${as}`, title: CONDITION_WORD[mark] },
    el('span', { 'aria-hidden': 'true' }, GLYPH[as]),
    el('span', { class: 'visually-hidden' }, `${CONDITION_WORD[mark]}: `),
  );
}

export function statusMark(mark: Mark): HTMLElement {
  return el(
    'span',
    { class: `mark mark-${mark}`, title: WORD[mark] },
    el('span', { 'aria-hidden': 'true' }, GLYPH[mark]),
    el('span', { class: 'visually-hidden' }, `${WORD[mark]}: `),
  );
}
