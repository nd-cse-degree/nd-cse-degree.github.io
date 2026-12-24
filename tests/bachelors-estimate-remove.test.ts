// The bachelor's "Before <semester>" estimate goes with the transcript that set
// it (red-team RT-127; DGS 2026-12-11, question 15: option 1). Remove recomputes
// it from the master's and Ph.D. transcripts still on the record — the earliest
// first semester — or withdraws it with none left; Undo puts it back. A term
// read from a conferral date or set by hand is not an estimate and stays
// (2026-09-06: "Remove leaves it alone"). Invented records.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { CourseEntry, Student, Term } from '../src/engine/types.ts';
import { bachelorsEstimateAfterRemove } from '../src/ui/external-rows.ts';
import { phdStudent } from './helpers/student.ts';

const t = (season: Term['season'], year: number): Term => ({ season, year });
const row = (courseId: string, term: Term, transcript: 'masters' | 'phd', institution: string): CourseEntry => ({
  courseId, credits: 3, term, grade: 'A', origin: 'transfer', institution, degreeLevel: transcript, imported: { transcript, on: '2026-12-11', app: 'test' },
});
const withEstimate = (courses: CourseEntry[]): Student =>
  phdStudent({ entryTerm: t('fall', 2025), courses, bachelorsAwarded: t('summer', 2021), bachelorsAwardedInferred: { how: 'the first semester on your master’s transcript from Example Polytechnic University', before: t('fall', 2021) } });

describe('the bachelor’s estimate after a Remove (RT-127, Q15 option 1)', () => {
  it('no master’s or Ph.D. transcript left: withdrawn', () => {
    assert.deepEqual(bachelorsEstimateAfterRemove(withEstimate([])), { awarded: undefined, inferred: undefined });
  });
  it('another transcript left: “Before” its first semester, named', () => {
    const next = bachelorsEstimateAfterRemove(withEstimate([row('CS 5100', t('spring', 2024), 'masters', 'Invented State University'), row('CS 5000', t('fall', 2023), 'masters', 'Invented State University')]));
    assert.deepEqual(next, { awarded: t('summer', 2023), inferred: { how: 'the first semester on your master’s transcript from Invented State University', before: t('fall', 2023) } });
  });
  it('a Ph.D. transcript left names the Ph.D. transcript', () => {
    const next = bachelorsEstimateAfterRemove(withEstimate([row('CS 7000', t('spring', 2022), 'phd', 'Invented Tech')]));
    assert.equal(next?.inferred?.how, 'the first semester on your Ph.D. transcript from Invented Tech');
    assert.deepEqual(next?.awarded, t('fall', 2021));
  });
  it('a hand-typed graduate row (no level) is no transcript', () => {
    const typed: CourseEntry = { courseId: 'CS 5200', credits: 3, term: t('fall', 2022), grade: 'A', origin: 'transfer', institution: 'Invented State University' };
    assert.deepEqual(bachelorsEstimateAfterRemove(withEstimate([typed])), { awarded: undefined, inferred: undefined });
  });
  it('a term read from a conferral date, or set by hand, stays', () => {
    const conferred = { ...withEstimate([]), bachelorsAwardedInferred: { how: 'the bachelor’s degree conferred 2021-05-15 on your transcript from Invented State University' } };
    assert.equal(bachelorsEstimateAfterRemove(conferred), undefined);
    const byHand = { ...withEstimate([]), bachelorsAwardedInferred: undefined };
    assert.equal(bachelorsEstimateAfterRemove(byHand), undefined);
  });
});
