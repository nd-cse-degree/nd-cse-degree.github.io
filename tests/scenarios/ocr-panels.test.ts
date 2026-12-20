import assert from 'node:assert/strict';
import { it } from 'node:test';
import { panelCourse, panelHeading } from '../../src/transcript/ocr-panels.ts';

const reading = (id = 'JK846', grade = 'D+', title = 'CERAMIC COATINGS') =>
  [id, title, '2.0', grade, '1.3'].map((text, i) => ({ text, x: [0.02, 0.14, 0.78, 0.90, 0.96][i]! }));

it('requires the repeated headings and independent readings of each column', () => {
  const label = 'Course No Course Title   Credits Earned Grade Grade Points';
  assert.equal(panelHeading({ text: label, confidence: 46 }), false);
  assert.equal(panelHeading({ text: label + '   ' + label, confidence: 46 }), true);
  assert.equal(panelCourse([reading(), reading(), reading('JK848')]), 'JK846   CERAMIC COATINGS   2.0   D+   1.3');
  assert.equal(panelCourse([reading(), reading('JK848')]), undefined);
  assert.equal(panelCourse([reading(), reading('JK846', 'D')]), undefined);
  assert.equal(panelCourse([reading(), reading(), reading('JK846', 'D'), reading('JK846', 'D')]), undefined);
  assert.equal(panelCourse([reading(), reading().slice(0, 4)]), undefined);
});

it('keeps a Roman part in the title and rejects a number outside the credit column', () => {
  const row = reading('JK840', 'D+', 'POTTERY |');
  assert.match(panelCourse([row, row])!, /POTTERY I   2\.0/);
  row[2]!.x = 0.55;
  assert.equal(panelCourse([row, row]), undefined);
});

it('rebuilds a split table from dark pixels and leaves a partly read panel intact', async () => {
  const { reviewPanels } = await import('../../src/transcript/ocr-panels.ts');
  const w = 1600;
  const data = new Uint8ClampedArray(w * 820 * 4).fill(255);
  const ink = (x: number, y: number, width: number, height: number) => {
    for (let j = y; j < y + height; j++) data.fill(0, (j * w + x) * 4, (j * w + x + width) * 4);
  };
  ink(140, 91, 665, 2);
  ink(812, 91, 665, 2);
  ink(325, 112, 115, 10);
  for (const top of [145, 175, 205, 235]) {
    ink(149, top, 40, 10);
    ink(232, top, 129, 10);
  }
  ink(232, 248, 115, 10);
  const head = 'Course No Course Title   Credits Earned Grade Grade Points';
  const run = async (miss: boolean) => {
    const lines = [
      { text: head + '   ' + head, box: { x0: 140, x1: 1477, y0: 69, y1: 94 }, confidence: 60 },
      { text: 'blurred', box: { x0: 147, x1: 740, y0: 139, y1: 152 }, confidence: 35 },
      { text: 'summary', box: { x0: 855, x1: 1455, y0: 145, y1: 168 }, confidence: 90 },
    ];
    await reviewPanels(lines, data, w, async b => {
      if (b.y0 < 120) return [{ x: 0.25, text: b.x0 > 400 ? '2037' : 'SEMESTER : FALL' }];
      if (b.y0 > 240) return [{ x: 0.12, text: 'AND FIRING' }];
      return miss && b.y0 > 230 ? [] : reading('JK' + b.y0);
    });
    return lines;
  };
  const ok = await run(false);
  assert.equal(ok.length, 7);
  assert.match(ok[1]!.text, /FALL.*2037/);
  assert.match(ok[5]!.text, /CERAMIC COATINGS AND FIRING   2\.0   D\+   1\.3/);
  assert.equal(ok[6]!.text, 'summary');
  assert.equal((await run(true))[1]!.text, 'blurred');
});
