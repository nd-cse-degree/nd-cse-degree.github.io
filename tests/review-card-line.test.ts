// The "Ask the DGS to review" card lists each course by its number AND its
// title (DGS 2026-12-07: "When course numbers are empty, the card of 'Ask DGS'
// looks weird. Can you list both course number and title?"): courses whose
// transcript prints no number, each "N/A", are told apart by their titles.
// Invented courses and universities throughout.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import type { PendingDgsReview } from '../src/engine/review.ts';
import { reviewCardLine } from '../src/ui/request-items.ts';

const UNI = 'Example Lakeside University';
/** A pending course, only the parts the line reads. */
const pending = (kind: PendingDgsReview['kind'], entry: { courseId: string; title?: string }, ruleTitle?: string): PendingDgsReview =>
  ({ kind, reason: 'not yet reviewed by the DGS', unlisted: true, ask: {}, course: { entry: { ...entry, institution: kind === 'external' ? UNI : undefined }, ...(ruleTitle !== undefined ? { rule: { title: ruleTitle } } : {}) } }) as never;
const text = (l: ReturnType<typeof reviewCardLine>): string => `${l.courseId}${l.title !== undefined ? ` ${l.title}` : ''}${l.rest}`;

describe('the review card lists a course by its number and its title (DGS 2026-12-07)', () => {
  it('two courses with no number read apart, each by its title', () => {
    const a = reviewCardLine(pending('external', { courseId: 'N/A', title: 'Selected Topics in Lanterns' }), UNI);
    const b = reviewCardLine(pending('external', { courseId: 'N/A', title: 'Principles of Harbours' }), UNI);
    // By its title alone, in the number's place (DGS 2026-12-07: "listed with
    // the titles instead of course numbers if the course numbers are 'N/A'").
    assert.equal(text(a), `“Selected Topics in Lanterns” (${UNI}) — not yet reviewed by the DGS`);
    assert.equal(text(b), `“Principles of Harbours” (${UNI}) — not yet reviewed by the DGS`);
    assert.deepEqual([a.courseId, a.title], ['“Selected Topics in Lanterns”', undefined]);
  });

  it('a numbered course shows its title too', () => {
    assert.equal(text(reviewCardLine(pending('external', { courseId: 'LAN 50100', title: 'Lantern Theory' }), UNI)), `LAN 50100 Lantern Theory (${UNI}) — not yet reviewed by the DGS`);
  });

  it('the title is the one the request prints: the course rules’ when the record’s is its cut-off start', () => {
    const l = reviewCardLine(pending('nd', { courseId: 'CSE 60999', title: 'Design/Analysis of' }, 'Design/Analysis of Harbours'), 'Notre Dame');
    assert.equal(l.title, 'Design/Analysis of Harbours');
  });

  it('a Notre Dame course with no title to show still says so (U14, 2026-10-17); one whose rules give a title does not', () => {
    assert.equal(text(reviewCardLine(pending('nd', { courseId: 'MATH 60999' }), 'Notre Dame')), 'MATH 60999 (Notre Dame) — not yet reviewed by the DGS — no title entered');
    assert.equal(text(reviewCardLine(pending('nd', { courseId: 'MATH 60999', title: '  ' }), 'Notre Dame')), 'MATH 60999 (Notre Dame) — not yet reviewed by the DGS — no title entered');
    assert.equal(text(reviewCardLine(pending('nd', { courseId: 'CSE 60998' }, 'Topics in Lanterns'), 'Notre Dame')), 'CSE 60998 Topics in Lanterns (Notre Dame) — not yet reviewed by the DGS');
  });

  it('the card renders the line it builds: number, then the title, then the rest', () => {
    const src = readFileSync(new URL('../src/ui/request-cards.ts', import.meta.url), 'utf8');
    assert.match(src, /const l = reviewCardLine\(p, where\(p\)\);/);
    assert.match(src, /el\('span', \{ class: 'cid' \}, l\.courseId\), \.\.\.\(l\.title !== undefined \? \[' ', el\('span', \{ class: 'ctitle' \}, l\.title\)\] : \[\]\), l\.rest\)/);
    assert.match(src, /\.\.\.pending\.map\(line\),/);
  });
});
