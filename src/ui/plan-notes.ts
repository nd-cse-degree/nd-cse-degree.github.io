// Simulation mode: a planned course the course rules say may not run (DGS
// 2026-10-11, item 19). A plan that counts a course the department no longer
// offers, or puts a fall-only course in a spring, reads as complete and is
// not. The rules sheet already holds three facts about that, and the page
// says what they say — never a guess:
//   `active` = no         the course is retired (README § A4);
//   `last_offered`        the last term it actually ran, when that is more
//                         than two academic years before this semester;
//   `offered_next` = no   explicitly not on next semester's schedule, read
//                         exactly as the course-rules page reads it (the
//                         semester after the schedule's own, schedule-terms.ts
//                         `sheetSemester`; on every row — DGS 2026-11-08 — and
//                         on the course's row in effect in that semester, the
//                         row the page's card reads: red-team Q16, DGS
//                         2026-12-11);
//   `typically_offered`   fall / spring / both — a pattern from past years,
//                         said as a hint when the planned season is not in it
//                         (`varies` and a blank cell say nothing).
// Only a Notre Dame course, in a semester that has not started in REAL time
// (the plan's future, whatever semester the simulation pretends it is), and
// only in simulation mode (app.ts). Nothing here changes a requirement.
import { resolveRuleRow } from '../data/assemble.ts';
import type { Rules } from '../data/types.ts';
import { compareTerm, semesterSeq, termLabel } from '../engine/term.ts';
import type { CourseEntry, Term } from '../engine/types.ts';
import { rowSchedule, scheduleTerms, sheetSemester, teachingTermOf } from './schedule-terms.ts';

/** More than this many fall/spring semesters since a course last ran, and the
 * note names its last offering: two academic years, so a course taught every
 * other year is never flagged. A display threshold, not a policy number. */
export const LAST_OFFERED_RECENT_SEMESTERS = 4;

/** One page has one schedule. Read its semester on the first planned course
 * that needs it, then keep using the rule row for each course's own term. */
export function planNotesFor(rules: Rules, realTerm: Term): (c: CourseEntry) => string[] {
  let semester: Term | undefined;
  return (c) => {
    if (c.origin !== 'nd' || compareTerm(c.term, realTerm) <= 0) return [];
    const row = resolveRuleRow(rules, c.courseId, c.term);
    // Not in the course rules at all: the review request already asks about it.
    if (!row) return [];
    const notes: string[] = [];
    if (!row.active) notes.push('retired in the course rules — ask the DGS whether it will run again');
    else if (row.lastOffered && semesterSeq(teachingTermOf(realTerm)) - semesterSeq(teachingTermOf(row.lastOffered)) > LAST_OFFERED_RECENT_SEMESTERS) {
      notes.push(`last offered in ${termLabel(row.lastOffered)} — check that it will run in ${termLabel(c.term)}`);
    }
    // The schedule's semester is the sheet's own (schedule-terms.ts
    // `sheetSemester`; DGS 2026-11-08, 2026-12-26), and `offered_next` speaks for
    // the one after it on every row. `row` is the planned term's, so when that term is
    // the schedule's next semester it is the row the course-rules page's card
    // reads (Q16, DGS 2026-12-11: each card reads its own semester's row).
    semester ??= sheetSemester([...rules.courses.values()].flat(), realTerm).term;
    const { nextTerm } = scheduleTerms(semester);
    if (rowSchedule(semester, realTerm, row).next === false && compareTerm(c.term, nextTerm) === 0) notes.push(`not on the ${termLabel(nextTerm)} schedule in the course rules`);
    const typical = row.typicallyOffered;
    const seasons = typical === 'fall' ? ['fall'] : typical === 'spring' ? ['spring'] : typical === 'both' ? ['fall', 'spring'] : undefined;
    if (seasons && !seasons.includes(c.term.season)) notes.push(`typically offered in ${typical === 'both' ? 'fall and spring' : typical}; planned for ${termLabel(c.term)}`);
    return notes;
  };
}
