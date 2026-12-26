// ---------- the add-a-course form's note for a number the sheet does not list ----------
//
// Said under the number box before Add (U10, 2026-10-22). It promised the DGS's
// review for every Notre Dame number absent from the rules sheet, but a course
// from outside CSE below the 60000 level counts nothing whatever the sheet
// says (DGS 2026-08-31, 2026-10-03), and the review request leaves it out
// unless — on the Ph.D. — its title names a core area (red-team RT-267). The
// note now says what will happen (red-team RT-302, 2026-12-10), from the same
// floor the classifier refuses the course on.
import { unlistedNonCseFloor } from '../engine/allocate.ts';
import { deciderTitle } from '../engine/decider.ts';
import type { Program } from '../engine/types.ts';
import { labelCitations } from './citations.ts';

/** The note for Notre Dame number `id`, which neither course tab lists,
 * and whether the Title box should still ask for a title (U14) — a title the
 * DGS identifies the course by in the review request. */
export function unlistedNumberNote(id: string, program: Program): { note: string; askTitle: boolean } {
  if (unlistedNonCseFloor(id, program) === undefined) {
    return { note: `${id} is not in the course rules yet — add it anyway; it goes to the ${deciderTitle(program)} in the review request below.`, askTitle: true };
  }
  return {
    note: labelCitations(
      program === 'mscse'
        ? `${id} is not in the course rules — a course from outside CSE below the 60000 level does not count toward the degree (§3.2).`
        : `${id} is not in the course rules — a course from outside CSE below the 60000 level earns no credit toward the degree (§4.2); it goes to the DGS in the review request only if its title names a core area (§4.4.1).`,
    ),
    askTitle: false,
  };
}
