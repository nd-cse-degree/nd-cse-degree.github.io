// On probation (Academic Code §5.7.2) — a rare case asked under Your standing
// behind a selector (DGS 2026-10-04, policy review P2-ac-5b-6.1-3). The
// letter's deadline is said at the top of the report; no row is recomputed.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { audit } from '../src/engine/audit.ts';
import { validateStudent } from '../src/ui/state.ts';
import { buildRules, loadScenario } from './helpers.ts';
import { phdStudent } from './helpers/student.ts';

const rules = buildRules();

describe('a probation letter’s deadline', () => {
  it('ahead: the letter governs, the page’s deadlines do not extend it', () => {
    const r = audit(phdStudent({ probationLetterDeadline: '2026-12-15' }), rules, '2026-10-04');
    assert.ok(
      r.warnings.includes('On probation: the deadline in your probation letter is 2026-12-15. The letter’s stipulations and that date govern — the deadlines on this page do not extend them, and missing them can lead to dismissal (Academic Code §5.7.2, §5.8).'),
      r.warnings.join('\n'),
    );
  });

  it('passed: confirm the standing with the DGS (the ADGS on the MSCSE tab)', () => {
    const phd = audit(phdStudent({ probationLetterDeadline: '2026-05-01' }), rules, '2026-10-04');
    assert.ok(phd.warnings.some((w) => /^On probation: the deadline in your probation letter, 2026-05-01, has passed\. Confirm your standing with the DGS/.test(w)), phd.warnings.join('\n'));
    const ms = audit(phdStudent({ program: 'mscse', probationLetterDeadline: '2026-05-01' }), rules, '2026-10-04');
    assert.ok(ms.warnings.some((w) => /Confirm your standing with the ADGS/.test(w)), ms.warnings.join('\n'));
  });

  it('changes no other requirement row', () => {
    const plain = audit(phdStudent(), rules, '2026-10-04').requirements.map((q) => `${q.id}:${q.status}:${q.deadline?.label ?? ''}`);
    const onProbation = audit(phdStudent({ probationLetterDeadline: '2026-12-15' }), rules, '2026-10-04')
      .requirements.filter((q) => q.id !== 'shared.goodStanding')
      .map((q) => `${q.id}:${q.status}:${q.deadline?.label ?? ''}`);
    assert.deepEqual(onProbation, plain);
  });

  // Academic Code §5.7.1 (policy review 2026-10-04, P2-ac-5b-6.1-2): "Students
  // must be in good standing to receive a graduate degree" — a scored row while
  // the letter is on the record, so an otherwise complete record does not read
  // as all satisfied.
  // Good standing has its own card (red-team RT-255, 2026-12-10: a finished
  // record on probation had its time-limit row read In progress, and past the
  // limit Overdue). The time limit is a date the page shows and does not check
  // since 2026-12-19 (DGS), so the letter can move nothing on it: the line
  // reads the same with and without the letter, before the limit and after.
  for (const [name, id] of [['life-phd-finished', 'phd.timeLimit'], ['life-mscse-project-finished', 'ms.timeLimit']] as const) {
    it(`a finished record (${name}): the time-limit line is a date with or without the letter, before and after the limit, and no other row moves`, () => {
      const sc = loadScenario(name);
      for (const today of ['2026-06-01', '2029-10-15']) {
        const rows = (probation: boolean) =>
          audit({ ...sc.student, ...(probation ? { probationLetterDeadline: '2026-09-15' } : {}) }, rules, today).requirements.filter((q) => q.id !== 'shared.goodStanding');
        const onProbation = rows(true);
        const limit = onProbation.find((q) => q.id === id)!;
        assert.equal(limit.deadlineOnly, true, `${id} at ${today}`);
        assert.equal(limit.deadline, undefined);
        assert.match(limit.dueLine!.label, /^(?:Due|Was due) before Fall 20\d\d — the \d-year limit \(approximate\)$/);
        assert.deepEqual(onProbation, rows(false), today);
      }
    });
  }

  it('adds a good-standing row, In progress, with the letter’s deadline', () => {
    const row = (today: string) => audit(phdStudent({ probationLetterDeadline: '2026-12-15' }), rules, today).requirements.find((q) => q.id === 'shared.goodStanding')!;
    assert.equal(row('2026-10-04').status, 'in_progress');
    assert.match(row('2026-10-04').detail, /^On probation — the letter’s deadline is 2026-12-15\. A degree is conferred only to a student in good standing \(Academic Code §5\.7\.1\)/);
    assert.equal(row('2027-01-10').deadline!.state, 'overdue');
    assert.ok(!audit(phdStudent(), rules, '2026-10-04').requirements.some((q) => q.id === 'shared.goodStanding'));
  });

  it('a saved record keeps a well-formed date and drops anything else', () => {
    const base = { ...phdStudent() } as Record<string, unknown>;
    assert.equal(validateStudent({ ...base, probationLetterDeadline: '2026-12-15' }).probationLetterDeadline, '2026-12-15');
    assert.equal(validateStudent({ ...base, probationLetterDeadline: 'next spring' }).probationLetterDeadline, undefined);
  });
  // A calendar date, not only its shape (red-team RT-305, 2026-12-10):
  // "2027-13-45" was printed on the cards and compared with today as text,
  // while the date box, which cannot hold it, stayed blank.
  it('an impossible date is dropped and said, naming the field; a real one is kept', () => {
    const base = { ...phdStudent() } as Record<string, unknown>;
    for (const bad of ['2027-13-45', '2027-02-30', '2026-00-00']) {
      const refusals: { key: string; text: string; message: string }[] = [];
      assert.equal(validateStudent({ ...base, probationLetterDeadline: bad }, refusals).probationLetterDeadline, undefined, bad);
      assert.deepEqual(refusals, [{ key: 'standing.probation', text: bad, message: `Deadline in your probation letter: “${bad}” in the file is not a date (YYYY-MM-DD), so it was not loaded — enter it again under Your standing.` }]);
    }
    const kept: unknown[] = [];
    assert.equal(validateStudent({ ...base, probationLetterDeadline: '2027-02-28' }, kept as never).probationLetterDeadline, '2027-02-28');
    assert.deepEqual(kept, []);
  });
  it('a Notre Dame degree’s award date must be a calendar date too', () => {
    const base = { ...phdStudent() } as Record<string, unknown>;
    assert.equal(validateStudent({ ...base, ndDegrees: [{ level: 'bachelors', date: '2024-13-45' }] }).ndDegrees, undefined);
    assert.deepEqual(validateStudent({ ...base, ndDegrees: [{ level: 'bachelors', date: '2024-05-19' }] }).ndDegrees, [{ level: 'bachelors', date: '2024-05-19' }]);
  });
});
