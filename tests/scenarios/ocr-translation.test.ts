import assert from 'node:assert/strict';
import { it } from 'node:test';
import { needsTranslationReview, reviewedTranslation } from '../../src/transcript/ocr-translation.ts';

const heading = 'Translation into English';
const layer = ['Original in Italian', '', heading, 'CRED.   Hours   Course   Mark   Status',
  'Term: 2038/2', '2   48   NV493   INK M IX ING   VLL   OK', '2   48   NV495   INK ROLLING   VBL   OK',
  '2   48   NV499   DRYING   VBL   OK', 'VBL - Merit', 'QNR - Credit'];
const row = '2   48   NV493   INK MIXING   VBL   OK';
function check(original: string, translated: string, term = '2038/2') {
  return reviewedTranslation(layer, ['Periodo: ' + term, original, heading, 'Term: 2038/2', translated]
    .map(text => ({ text, confidence: 74, page: 3 })))[5]!;
}

it('compares the translation with the page on request and checks a unique matching original before using its mark', () => {
  assert.ok(needsTranslationReview(layer));
  const original = '2   48   NV493   MISCELAZIONE   VBL   OK';
  assert.equal(check(original, row).text, row);
  assert.equal(check(original, row).page, 3);
  assert.match(check(original, row, '2037/2').text, / VLL /);
  assert.match(check(original, row.replace('48', '44')).text, / VLL /);
  assert.match(check(original.replace('VBL', 'QNR'), row).text, / VLL /);
  assert.match(check(original, row.replace('MIXING', 'MAKING')).text, /M IX ING/);
  assert.equal(needsTranslationReview(layer.slice(2)), false);
});

it('leaves an unconfirmed term, a repeated code or a different period for review', () => {
  const source = '2   48   NV493   MISCELAZIONE   VBL   OK';
  const scan = [source, heading, 'Term: 2038/2', row].map(text => ({ text, confidence: 73, page: 1 }));
  assert.match(reviewedTranslation(layer, scan)[5]!.text, / VLL /);
  const period = { text: 'Periodo: 2038/2', confidence: 92, page: 1 };
  assert.match(reviewedTranslation(layer, [period, scan[0]!, ...scan])[5]!.text, / VLL /);
  assert.match(reviewedTranslation(layer, [period, ...scan, scan[3]!])[5]!.text, / VLL /);
});

it('recovers only a repeated date from inside a box on an original page', async () => {
  const { reviewPeriodCells } = await import('../../src/transcript/ocr-translation.ts');
  const w = 1000;
  const data = new Uint8ClampedArray(w * 300 * 4).fill(255);
  for (const y of [85, 107]) data.fill(0, (y * w + 51) * 4, (y * w + 203) * 4);
  const run = async (values: string[]) => {
    const lines = ['Disciplina', row].map((text, i) => ({ text, confidence: 85, box: { x0: 60, x1: 900, y0: 115 + i * 32, y1: 130 + i * 32 } }));
    await reviewPeriodCells(lines, data, w, async () => [{ text: values.shift()!, y: 95 }]);
    return lines[1]!.text;
  };
  assert.equal(await run(['2038/2', '20382', '2038/2']), 'Term: 2038/2');
  assert.equal(await run(['2038/2', '2038/2', '2038/1']), 'Term: ?');
});

it('checks the printed total before restoring a lost credit and never turns a status into a grade', () => {
  const page = ['Periodo: 2038/2', row, heading, 'Term: 2038/2', row, '3   70   NV501   MOSAICS   OK']
    .map(text => ({ text, confidence: 70, page: 2 }));
  const input = [...layer, '3   70   NV501   MOSAICS   OK', 'OK (COMPLETED)   IP (OPEN)   WD (LEFT)', 'Total credits: 9'];
  input[5] = row.slice(4);
  input[6] = input[6]!.replace('VBL', 'VLL');
  const result = reviewedTranslation(input, page);
  assert.equal(result[5]!.text, row);
  assert.equal(result[10]!.text, '3   70   NV501   MOSAICS');
  input[12] = 'Total credits: 11';
  assert.equal(reviewedTranslation(input, page)[5]!.text, row.slice(4));
});
