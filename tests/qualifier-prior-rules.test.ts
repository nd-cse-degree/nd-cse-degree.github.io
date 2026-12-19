// The prior-rules qualifier attestation (DGS 2026-09-21): third year or later.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { audit } from '../src/engine/audit.ts';
import { qualifierClockStart, qualifierPriorRulesEligible } from '../src/engine/requirements/phd.ts';
import { buildRules } from './helpers.ts';
import { phdStudent } from './helpers/student.ts';

describe('qualifier passed under the earlier requirements (DGS 2026-09-21)', () => {
  it('is eligible from the fifth semester after entry', () => {
    assert.equal(qualifierPriorRulesEligible({ season: 'fall', year: 2024 }, '2026-09-21'), true); // Fall 2026 = semester 5
    assert.equal(qualifierPriorRulesEligible({ season: 'fall', year: 2024 }, '2026-04-01'), false); // Spring 2026 = semester 4
    assert.equal(qualifierPriorRulesEligible({ season: 'spring', year: 2025 }, '2027-02-01'), true); // Spring 2027 = semester 5
  });
  it('a ticked box on a second-year record is ignored and warned about', () => {
    const rules = buildRules();
    const report = audit(phdStudent({ entryTerm: { season: 'fall', year: 2025 }, attestations: { qualifierPassedUnderPriorRules: true } }), rules, '2026-09-21');
    assert.ok(report.warnings.some((w) => /not yet in your third year/.test(w)), report.warnings.join('\n'));
    assert.notEqual(report.requirements.find((r) => r.id === 'phd.qualifier')?.status, 'met');
  });
  it('a third-year record with the box ticked has the qualifier met and its components not applicable', () => {
    const rules = buildRules();
    const report = audit(phdStudent({ entryTerm: { season: 'fall', year: 2023 }, attestations: { qualifierPassedUnderPriorRules: true } }), rules, '2026-09-21');
    assert.equal(report.warnings.filter((w) => /third year/.test(w)).length, 0);
    assert.equal(report.requirements.find((r) => r.id === 'phd.qualifier')?.status, 'met');
    for (const r of report.requirements.filter((r) => r.id.startsWith('phd.qualifier.'))) assert.equal(r.status, 'not_applicable', r.id);
  });

  // Red-team RT-261, Q22 (DGS 2026-12-11: "From the transfer (1)"): for a
  // student who moved from the unfinished MSCSE, the third year is counted on
  // the qualifier clock, from the transfer (DGS 2026-10-03).
  const moved = (transferredTerm?: { season: 'fall' | 'spring' | 'summer'; year: number }) =>
    phdStudent({
      entryTerm: { season: 'fall', year: 2024 },
      background: { bachelors: 'elsewhere', graduate: 'nd-mscse-transfer', ...(transferredTerm ? { transferredTerm } : {}) },
      bachelorsAwarded: { season: 'spring', year: 2024 },
      attestations: { qualifierPassedUnderPriorRules: true },
    });
  it('after a move from the MSCSE, the third year counts from the transfer', () => {
    assert.deepEqual(qualifierClockStart(moved({ season: 'fall', year: 2026 })), { season: 'fall', year: 2026 });
    assert.deepEqual(qualifierClockStart(moved({ season: 'summer', year: 2026 })), { season: 'fall', year: 2026 }); // a summer move counts from the fall, as an entry does
    assert.deepEqual(qualifierClockStart(moved()), { season: 'fall', year: 2024 }); // semester not entered: the MSCSE start (RT-134)
    assert.deepEqual(qualifierClockStart(phdStudent({ entryTerm: { season: 'spring', year: 2025 } })), { season: 'spring', year: 2025 });
    const start = qualifierClockStart(moved({ season: 'fall', year: 2026 }));
    assert.equal(qualifierPriorRulesEligible(start, '2026-12-11'), false); // Fall 2026 = semester 1 after the transfer
    assert.equal(qualifierPriorRulesEligible(start, '2028-04-01'), false); // Spring 2028 = semester 4
    assert.equal(qualifierPriorRulesEligible(start, '2028-09-01'), true); // Fall 2028 = semester 5
  });
  it('a box ticked in the first semester after the move is ignored, with a warning naming the transfer', () => {
    const report = audit(moved({ season: 'fall', year: 2026 }), buildRules(), '2026-12-11');
    assert.ok(report.warnings.some((w) => w.includes('you transferred into the Ph.D. in Fall 2026 and are not yet in your third year of it')), report.warnings.join('\n'));
    assert.notEqual(report.requirements.find((r) => r.id === 'phd.qualifier')?.status, 'met');
    // The parts the page checks all still apply; the research component is a
    // date the page shows and does not check (DGS 2026-12-19), and with the
    // box ignored its date is shown, counted from the transfer.
    for (const r of report.requirements.filter((r) => r.id.startsWith('phd.qualifier.') && !r.deadlineOnly)) assert.notEqual(r.status, 'not_applicable', r.id);
    assert.equal(report.requirements.find((r) => r.id === 'phd.qualifier.research')?.dueLine?.label, 'Due by mid-Spring 2028 — 18 months after your transfer into the Ph.D. (approximate)');
  });
  it('from the fifth semester after the move the box stands', () => {
    const report = audit(moved({ season: 'fall', year: 2026 }), buildRules(), '2028-09-15');
    assert.equal(report.warnings.filter((w) => /third year/.test(w)).length, 0);
    assert.equal(report.requirements.find((r) => r.id === 'phd.qualifier')?.status, 'met');
    // Passed under the earlier requirements: no date is left to keep in mind for the research component.
    assert.equal(report.requirements.find((r) => r.id === 'phd.qualifier.research'), undefined);
  });
  it('with the semester of the move not entered, the box counts from the MSCSE start and the card says so', () => {
    const report = audit(moved(), buildRules(), '2026-12-11');
    const umbrella = report.requirements.find((r) => r.id === 'phd.qualifier');
    assert.equal(umbrella?.status, 'met');
    assert.ok(umbrella?.detail.includes('The third year your attestation needs is counted from Fall 2024, the semester you started the MSCSE, because the semester you transferred into the Ph.D. is not entered'), umbrella?.detail);
  });
});
