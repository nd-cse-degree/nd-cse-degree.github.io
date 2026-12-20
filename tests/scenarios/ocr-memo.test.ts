import assert from 'node:assert/strict';
import { it } from 'node:test';
import { memoRules, matchingCell } from '../../src/transcript/ocr-memo.ts';

it('locates the paired title and credit columns from long rules, ignoring a short stain', () => {
  const width = 600;
  const pixels = new Uint8ClampedArray(width * 200 * 4).fill(255);
  const bars = [8, 32, 227, 245, 259, 302, 329, 514, 535, 553, 591];
  for (let y = 0; y < 200; y++) {
    for (const x of y < 80 ? [...bars, 102] : bars) {
      const pos = (y * width + x) * 4;
      pixels.fill(0, pos, pos + 3);
    }
  }
  const rules = memoRules(pixels, width, 0, 200);
  assert.equal(rules?.length, 2);
  assert.ok(rules![1]!.title.x0 > 329 && rules![1]!.title.x1 < 514);
  assert.ok(rules![0]!.credit.x0 > 259 && rules![0]!.credit.x1 < 302);
  assert.equal(memoRules(pixels.fill(255), width, 0, 200), undefined);
});

it('requires repeated readings on this row, never taking the line above or below', () => {
  const a = { text: 'GLAZING', y: 52 };
  const b = { text: 'KILNS', y: 78 };
  assert.equal(matchingCell([[a, b], [a, b]], 51, 11), a.text);
  assert.equal(matchingCell([[a], [b]], 51, 11), undefined);
  assert.equal(matchingCell([[a, b], [a, b]], 66, 18), undefined);
  assert.equal(matchingCell([[a], [{ ...a, text: 'PAINTING' }]], 51, 11), undefined);
});
