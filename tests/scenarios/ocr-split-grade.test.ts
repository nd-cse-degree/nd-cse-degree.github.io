// An invented scan of a boatbuilding school's course table. Exercise the
// word boxes through the real layout and parser, with the crop readings
// supplied in memory. A student JSON scenario starts after all these steps.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { ocrLinesFromPage, type OcrBlockLike } from '../../src/transcript/ocr-lines.ts';
import { parseExternalTranscript } from '../../src/transcript/external.ts';
import { rereadTasks, withRereadWords, type RereadWord } from '../../src/transcript/ocr-reread.ts';

const word = (text: string, x0: number, x1: number, y0: number, confidence = 95, height = 20): RereadWord =>
  ({ text, confidence, bbox: { x0, x1, y0, y1: y0 + height } });
const pair = (y: number, grade = 'C+', point = '23', confidence = 95) =>
  [word(grade, 800, 832, y, confidence), word(point, 900, 940, y, confidence)];
const smear = word('xy', 150, 177, 297, 0, 47);
const merged = word('ZZ', 800, 940, 300, 12);
const reading = () => pair(300);
const table = (gap = smear, gradeBox = merged, otherRows = [pair(100), pair(150, 'C+', '2.3'), pair(200, 'D', '10')]): OcrBlockLike[] => {
  const row = (y: number, id: string, title: string, tail: RereadWord[], extra?: RereadWord) => ({
    text: '', confidence: 71, baseline: { x0: 50, y0: y + 20, x1: 940, y1: y + 20 },
    words: [word(id, 50, 140, y), ...(extra ? [extra] : []), word(title, 195, 390, y), word('2.0', 650, 685, y), ...tail],
  });
  return [{ paragraphs: [{ lines: [
    ...otherRows.map((p, i) => row(100 + i * 50, 'QVX' + (510 + i), ['RIGGING', 'ANCHORAGE', 'PILOTAGE'][i]!, p)),
    row(300, 'QVX518', 'SAILMAKING', [gradeBox], gap),
  ] }] }];
};

const paper = () => new Uint8ClampedArray(25 * 47 * 4).fill(223);
function recover(blocks: OcrBlockLike[], reads = [reading(), [], reading()], pixels = paper()) {
  const replacements = new Map<RereadWord, readonly RereadWord[]>();
  for (const task of rereadTasks(blocks)) {
    const result = task.kind === 'gap' ? task.empty(pixels) ? [] : undefined : task.choose(reads);
    if (result) replacements.set(task.word, result);
  }
  return replacements;
}

describe('a watermark in the code-to-title gap and a single word across grade and points', () => {
  it('recovers the printed title and signed grade while keeping the preview flagged', () => {
    const blocks = table();
    const parse = (b: OcrBlockLike[]) => {
      const lines = ocrLinesFromPage(b, 1100, 500, 2);
      const header = [
        'Bay College of Shipbuilding',
        'Department of Marine Engineering and Coastal Navigation',
        'Academic record for the advanced boatbuilding programme',
        'Course No   Course Title   Credits Earned   Grade   Grade Points',
        'Fall 2035',
      ];
      return parseExternalTranscript([...header, ...lines.map((l) => l.text)], [...header.map(() => 90), ...lines.map((l) => l.confidence)]).courses;
    };
    const before = parse(blocks);
    const after = parse(withRereadWords(blocks, recover(blocks)));
    assert.equal(before.at(-1)?.grade, undefined);
    assert.equal(before.at(-1)?.title, 'xy SAILMAKING');
    assert.equal(after.length, 4);
    assert.deepEqual(after.slice(0, -1), before.slice(0, -1));
    const row = after.at(-1)!;
    assert.equal(row.courseId, 'QVX 518');
    assert.equal(row.title, 'SAILMAKING');
    assert.equal(row.grade, 'C+');
    assert.equal(row.rawGrade, undefined);
    assert.equal(row.credits, 2);
    assert.equal(row.lowConfidence, true);
  });
  it('keeps a real short word and any mark with ink in its box', () => {
    const ink = paper();
    ink.fill(30, 0, 4);
    assert.equal(recover(table(), [], ink).has(smear), false);
    for (const w of [word('of', 150, 177, 300, 0), word('by', 150, 177, 297, 91, 47)]) {
      assert.equal(recover(table(w)).has(w), false);
    }
  });
  it('requires independent confident reads, the same sign and point, and separate boxes', () => {
    const weak = pair(300, 'C+', '23', 42);
    const joined = [word('C+', 800, 872, 300), word('23', 875, 940, 300)];
    const misplaced = [word('C+', 820, 852, 300), word('23', 907, 940, 300)];
    for (const reads of [
      [reading()],
      [weak, weak],
      [reading(), pair(300, 'C-', '23')],
      [reading(), pair(300, 'C+', '27')],
      [joined, joined],
      [misplaced, misplaced],
      [reading(), reading(), pair(300, 'C', '23')],
      [reading(), reading(), [word('C-', 800, 831, 300)]],
    ]) {
      assert.equal(recover(table(), reads).has(merged), false);
    }
  });
  it('takes no grade on a different scale, in different columns, or on too little evidence', () => {
    const other = pair(300, 'C+', '25');
    assert.equal(recover(table(), [other, other]).has(merged), false);
    assert.equal(recover(table(smear, merged, [pair(100)])).has(merged), false);
    assert.equal(recover(table(smear, merged, [pair(100), pair(150), pair(200, 'C+', '25')])).has(merged), false);
    for (const w of [word('ZZ', 805, 841, 300, 8), word('ZZ', 950, 1090, 300, 8), word('ZZ', 800, 940, 300, 92)]) {
      assert.equal(recover(table(smear, w)).has(w), false);
    }
  });
});
