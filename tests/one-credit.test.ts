// One credit reads in the singular (red-team RT-019, 2026-12-10; DECISIONS
// 2026-10-14: a count of one reads in the singular): the fold line said
// "Courses counted (1 · 1 credits)" above "CSE 63801 · 1 credit", and a
// one-credit overflow "1 credit beyond the allowance — count toward …". The
// noun is decided on the printed figure, so a pro-rata 0.999 that prints "1"
// is singular too.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { audit } from '../src/engine/audit.ts';
import { creditsPhrase } from '../src/engine/credits.ts';
import type { Contribution, Student, Term } from '../src/engine/types.ts';
import { contribSummary } from '../src/ui/report.ts';
import { buildRules } from './helpers.ts';

const c = (courseId: string, credits: number, extra: Partial<Contribution> = {}): Contribution => ({ courseId, credits, ...extra });

describe('one credit is “1 credit” (RT-019)', () => {
  it('the phrase is decided on the printed figure', () => {
    assert.equal(creditsPhrase(1), '1 credit');
    assert.equal(creditsPhrase(0.999), '1 credit');
    assert.equal(creditsPhrase(3), '3 credits');
    assert.equal(creditsPhrase(2.6666), '2.67 credits');
    assert.equal(creditsPhrase(0), '0 credits');
  });
  it('the fold line: counted, to come, waiting for the DGS, waiting for the Graduate School', () => {
    assert.equal(contribSummary([c('CSE 63801', 1)]), 'Courses counted (1 · 1 credit)');
    assert.equal(
      contribSummary([c('CSE 60641', 3), c('CSE 63801', 1), c('CSE 63802', 1, { pending: true, kind: 'in_progress' })]),
      'Courses counted (2 · 4 credits) · 1 to come (1 credit)',
    );
    assert.equal(contribSummary([c('CSE 60641', 3), c('CSE 63801', 1, { pending: true, kind: 'waiting' })]), 'Courses counted (1 · 3 credits) · 1 waiting for the DGS (1 credit)');
    assert.equal(contribSummary([c('CSE 60641', 3), c('CSE 63801', 1, { pending: true, kind: 'plan' })]), 'Courses counted (1 · 3 credits) · 1 waiting for the Graduate School (1 credit)');
    assert.equal(contribSummary([c('CSE 60641', 3), c('CSE 60111', 3, { pending: true, kind: 'in_progress' })]), 'Courses counted (1 · 3 credits) · 1 to come (3 credits)');
  });
  it('a one-credit overflow of the non-CSE allowance “counts toward” the total', () => {
    const T = (season: Term['season'], year: number): Term => ({ season, year });
    const nd = (courseId: string, credits: number, term: Term) => ({ courseId, credits, term, grade: 'A', origin: 'nd' });
    const s = {
      schemaVersion: 1,
      program: 'phd',
      entryTerm: T('fall', 2026),
      gpa: 3.8,
      priorMs: 'none',
      background: { bachelors: 'elsewhere', graduate: 'none' },
      milestones: {},
      attestations: {},
      courses: [nd('EE 67062', 3, T('fall', 2026)), nd('MATH 60210', 3, T('fall', 2026)), nd('MATH 60510', 3, T('fall', 2026)), nd('EG 60501', 1, T('spring', 2027)), nd('CSE 60641', 3, T('spring', 2027))],
    } as unknown as Student;
    const row = audit(s, buildRules(), '2027-10-05').requirements.find((r) => r.id === 'phd.cap.noncse')!;
    assert.match(row.detail ?? '', /EG 60501: 1 credit beyond the allowance — counts toward the total-credit requirement only/, row.detail);
  });
});
