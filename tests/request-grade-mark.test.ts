// A transfer letter the student chose against the transcript's printed mark
// (red-team RT-314, 2026-12-10): the course line says "B is your own reading of
// the transcript’s mark “72” — the DGS’s table … reads it as B-; the DGS checks
// it", but the review request and the processing request — the messages that
// ask for the check — printed the letter alone. Invented university and courses.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { audit } from '../src/engine/audit.ts';
import { coursesNeedingDgsReview } from '../src/engine/review.ts';
import type { Student } from '../src/engine/types.ts';
import { gradAdminAll } from './helpers/grad-admin.ts';
import { buildCombinedReviewRequest, reviewRequestCourses } from '../src/ui/review-request.ts';
import { buildRules, loadScenario } from './helpers.ts';

const sc = loadScenario('phd-transfer-below-b-names-the-grade-table');
const rules = buildRules(sc.rules.patch);
const opts = { todayIso: sc.today, entryTerm: 'Fall 2026', priorStudy: 'Completed prior M.S. or Ph.D.' };
const withCourse = (courseId: string, grade: string, mark: string): Student => ({
  ...sc.student,
  courses: sc.student.courses.map((c) => (c.courseId === courseId ? { ...c, grade: grade as never, transcriptMark: mark } : c)),
});

describe('the requests carry the printed mark of a letter the student chose (RT-314)', () => {
  it('the review request: the letter, the mark and the table’s letter', () => {
    const { nd, external } = reviewRequestCourses(coursesNeedingDgsReview(sc.student, rules, sc.today), () => 'Master’s');
    const { text, html } = buildCombinedReviewRequest({ priorStudy: opts.priorStudy, nd, external });
    assert.match(text, /- COMP 7303 Example Ledger Systems\n {3}Credits: 3 · Grade: B \(my reading of the mark “72”; the grade table reads it as B-\) · Term: Fall 2023/);
    assert.match(html, /<td>B \(my reading of the mark “72”; the grade table reads it as B-\)<\/td>/);
  });
  it('the processing request: the same, in its transfer table', () => {
    const s = withCourse('COMP 6101', 'B+', '73');
    const { text } = gradAdminAll(audit(s, rules, sc.today), s, rules, opts);
    assert.match(text, /COMP 6101[^\n]*B\+ \(my reading of the mark “73”; the grade table reads it as B-\)/);
  });
  it('a letter the table agrees with stays the plain letter', () => {
    const s = withCourse('COMP 6101', 'B', '76');
    const { text } = gradAdminAll(audit(s, rules, sc.today), s, rules, opts);
    assert.match(text, /COMP 6101[^\n]*\tB\t/);
    assert.doesNotMatch(text, /mark “76”/);
  });
});
