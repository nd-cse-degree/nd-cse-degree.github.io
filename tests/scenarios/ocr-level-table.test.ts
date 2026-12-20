import assert from 'node:assert/strict';
import { it } from 'node:test';
import { alignedValues } from '../../src/transcript/ocr-level-table.ts';

it('rejects a shifted column without a closed table, matching counts and earned credits', () => {
  const credit = ['2.00', '[+ 1.00]', '1.50', '2.50'];
  const grade = ['B', 'C', 'B-'];
  const points = ['3.00', '2.00', '2.75'];
  const evidence = { count: 3, bounded: true, total: 7, credit, grade, points };
  assert.equal(alignedValues(evidence)?.at(-1)?.grade, 'B-');
  assert.equal(alignedValues({ ...evidence, bounded: false }), undefined);
  assert.equal(alignedValues({ ...evidence, total: 6 }), undefined);
  assert.equal(alignedValues({ ...evidence, count: 4 }), undefined);
  assert.equal(alignedValues({ ...evidence, grade: grade.slice(1) }), undefined);
  assert.equal(alignedValues({ ...evidence, points: ['3.00', '2.00', '3.00'] }), undefined);
  assert.equal(alignedValues({ ...evidence, grade: ['B', 'C', 'B'] }), undefined);
  assert.equal(alignedValues({ ...evidence, credit: ['2.00', '1.50', '[+ 1.00]', '2.50'] }), undefined);
  assert.equal(alignedValues({ ...evidence, credit: ['2.00', '1.00', '1.50', '2.50'] }), undefined);
});
