// A credit sum just under a minimum never prints as the minimum (red-team
// RT-259): formatCredits rounds to two decimals, so 23.996 read "24 of 24
// credits complete" beside a status that is not Met, and the card's count line
// "Courses counted (8 · 24 credits)". A short figure is cut at the second
// decimal instead ("23.99"), as a GPA is never rounded up to its minimum
// (RT-017). Two decimals stay (DECISIONS: pro-rata products). Scenario
// phd-regular-credits-just-short.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { formatCredits, formatCreditsShortOf } from '../src/engine/credits.ts';
import { thresholdRow } from '../src/engine/requirements/context.ts';

const row = (definite: number) =>
  thresholdRow({ id: 'phd.credits.regular', group: 'Credits', title: 't', section: '§4.2', quote: '', sums: { definite, in_progress: 0, provisional: 0 }, required: 24, requiredKey: 'phd_regular_credits_min', contributions: [] });

describe('a credit sum just under its minimum (red-team RT-259)', () => {
  it('is cut, not rounded up to the minimum', () => {
    assert.equal(formatCreditsShortOf(23.996, 24), '23.99');
    assert.equal(formatCreditsShortOf(23.9951, 24), '23.99');
    assert.equal(formatCreditsShortOf(23.99, 24), '23.99');
    assert.equal(formatCreditsShortOf(23.5, 24), '23.5');
    assert.equal(formatCreditsShortOf(22 + 2 / 3, 24), formatCredits(22 + 2 / 3), 'a figure that rounds below the minimum is printed as always');
    assert.equal(formatCreditsShortOf(24, 24), '24');
  });
  it('the row says “23.99 of 24”, and a sum a float’s width below the minimum is met', () => {
    const short = row(23.996);
    assert.match(short.detail, /^23\.99 of 24 credits complete/);
    assert.doesNotMatch(short.detail, /24 of 24/);
    const met = row(24 - 1e-7);
    assert.equal(met.status, 'met');
    assert.match(met.detail, /the 24-credit minimum is met/);
  });
});
