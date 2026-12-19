// No sentence names a request the Grad Admin card does not offer
// (red-team RT-040, 2026-12-10; DECISIONS 2026-10-15: only a major event makes
// a request). The all-met line under the dial said "send the processing
// request before you file" beside a card of 0 items and an inactive button.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { allMetSubline, mastersApplicationOpen } from '../src/ui/report.ts';
import { audit } from '../src/engine/audit.ts';
import { buildRules, loadScenario } from './helpers.ts';

describe('the all-met line asks for a request only when one is ready (RT-040)', () => {
  // One request per errand since 2026-12-19: the line counts requests and no
  // longer names "the processing request".
  it('a request ready: the instruction', () => {
    assert.equal(allMetSubline(1), 'All automatic checks pass — the DGS still confirms eligibility, and a request to the Grad Admin is ready: send it before you file.');
    assert.equal(allMetSubline(2), 'All automatic checks pass — the DGS still confirms eligibility, and requests to the Grad Admin are ready: send them before you file.');
  });
  it('nothing to process, or nothing known: no request named', () => {
    assert.equal(allMetSubline(0), 'All automatic checks pass — the DGS still confirms eligibility.');
    assert.equal(allMetSubline(undefined), 'All automatic checks pass — the DGS still confirms eligibility.');
  });
});

// Only the master's candidacy application open on an MSCSE record (red-team
// RT-307, 2026-12-10): the row is not counted, so the dial read 8/8 and the
// line under it said "All automatic checks pass" beside a card reading "Not
// submitted yet". It says what the 5-year card says in this state: every
// counted check (DECISIONS 2026-10-14, round 5 item 32).
describe('the all-met line while the master’s candidacy application is open (RT-307)', () => {
  it('every counted check, not every check', () => {
    assert.equal(allMetSubline(1, true), 'Every counted check passes — the DGS still confirms eligibility, and a request to the Grad Admin is ready: send it before you file.');
    assert.equal(allMetSubline(0, true), 'Every counted check passes — the DGS still confirms eligibility.');
  });
  it('the open application is read from the MSCSE report only', () => {
    const open = loadScenario('mscse-project-finished-application-open');
    const report = audit(open.student, buildRules(open.rules.patch), open.today);
    assert.equal(report.summary.met, report.summary.scored, 'every counted requirement met');
    assert.equal(mastersApplicationOpen(report), true);
    const done = loadScenario('life-mscse-project-finished');
    assert.equal(mastersApplicationOpen(audit(done.student, buildRules(done.rules.patch), done.today)), false, 'the application dated');
    // On a Ph.D. the open application is the optional MSCSE along the way's (audit.ts mastersApplicationOpen).
    assert.equal(mastersApplicationOpen({ ...report, program: 'phd' }), false);
  });
});
