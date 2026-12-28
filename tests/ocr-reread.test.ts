// src/transcript/ocr-reread.ts on invented words and pixel crops: which page
// words are read again, what a crop loses before it is, and which re-read
// takes a word's place.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { agreedReread, codeLikeWord, eraseCrossingRules, innerMarks, REREAD_BELOW, rereadBox, rereadCandidates, rereadTasks, rereadWords, withRereadWords, type RereadWord } from '../src/transcript/ocr-reread.ts';
import type { OcrBlockLike } from '../src/transcript/ocr-lines.ts';

const word = (text: string, confidence: number, x0 = 0): RereadWord => ({ text, confidence, bbox: { x0, y0: 100, x1: x0 + 200, y1: 132 } });
const blocks = (...words: RereadWord[]): OcrBlockLike[] => [{ paragraphs: [{ lines: [{ text: words.map((w) => w.text).join(' '), confidence: 50, words }] }] }];

describe('which words are read again', () => {
  it('a code-like word of letters and digits under the floor, a rule mark at its end set aside', () => {
    assert.equal(codeLikeWord(word('|QRS10042', 40)), true);
    assert.equal(codeLikeWord(word('ZQ7', 40)), false, 'three characters');
    assert.equal(codeLikeWord(word('Ornithology', 40)), false, 'no digit');
    assert.equal(codeLikeWord(word('2031-2035', 40)), false, 'no letter');
    const weak = word('QRSO10042', REREAD_BELOW - 1);
    const sure = word('QRS10043', REREAD_BELOW);
    assert.deepEqual(rereadCandidates(blocks(word('12', 10), weak, sure, word('Botany', 20))), [weak]);
  });
  it('reads a page’s least sure words when it holds more than the cap, in the engine’s order', () => {
    const a = word('QRS10041', 50);
    const b = word('QRS10042', 10);
    const c = word('QRS10043', 30);
    assert.deepEqual(rereadCandidates(blocks(a, b, c), 2), [b, c]);
  });
});

describe('rereadBox', () => {
  it('adds a fifth of the box height round it, kept on the canvas', () => {
    assert.deepEqual(rereadBox({ x0: 10, y0: 100, x1: 210, y1: 130 }, 1000, 1000), { x0: 4, y0: 94, x1: 216, y1: 136 });
    assert.deepEqual(rereadBox({ x0: 2, y0: 1, x1: 210, y1: 31 }, 212, 33), { x0: 0, y0: 0, x1: 212, y1: 33 });
  });
});

describe('eraseCrossingRules', () => {
  const W = 60;
  const H = 40;
  const crop = () => new Uint8ClampedArray(W * H * 4).fill(255);
  const paint = (d: Uint8ClampedArray, x0: number, y0: number, w: number, h: number) => {
    for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) d.set([20, 20, 20, 255], (y * W + x) * 4);
  };
  const ink = (d: Uint8ClampedArray, x: number, y: number) => d[(y * W + x) * 4]! < 128;
  it('whitens a rule crossing the whole crop, keeps a glyph stroke of the text’s height', () => {
    const d = crop();
    paint(d, 3, 0, 3, H); // a rule, top to bottom
    paint(d, 30, 6, 3, 28); // a "1" or an "I": the text's height, inside the margins
    assert.equal(eraseCrossingRules(d, W, H), 3);
    assert.equal(ink(d, 4, 20), false, 'the rule');
    assert.equal(ink(d, 31, 20), true, 'the glyph');
  });
});

describe('rereadWords', () => {
  it('moves the words back from the narrowed, padded crop to the page', () => {
    const out = rereadWords([{ paragraphs: [{ lines: [{ text: 'QRS10042', confidence: 90, words: [{ text: ' QRS10042 ', confidence: 90, bbox: { x0: 8, y0: 8, x1: 168, y1: 40 } }] }] }] }], { x0: 100, y0: 200, x1: 300, y1: 244 }, 0.8, 8);
    assert.deepEqual(out, [{ text: 'QRS10042', confidence: 90, bbox: { x0: 100, x1: 300, y0: 200, y1: 232 } }]);
  });
});

describe('agreedReread', () => {
  const r = (text: string, confidence: number) => [word(text, confidence)];
  it('takes a text two readings agree on, when the engine is surer of it than of the page word', () => {
    assert.equal(agreedReread({ text: 'QRSO10042', confidence: 40 }, [r('QRS10042', 70), r('QRS10042', 82), r('QRSO10042', 90)])?.[0]?.confidence, 82);
  });
  it('keeps the page word when no two readings agree', () => {
    assert.equal(agreedReread({ text: 'QRSO10042', confidence: 40 }, [r('QRS10042', 70), r('QRSO10042', 82), r('QRS1O042', 90)]), undefined);
  });
  it('keeps the page word when the agreed reading is no surer than it', () => {
    assert.equal(agreedReread({ text: 'QRSO10042', confidence: 77 }, [r('QRS10042', 76), r('QRS10042', 60), []]), undefined);
  });
  it('never takes a text whose marks inside differ from the word’s — a rule at the edge may go', () => {
    assert.equal(innerMarks('|QRS-1042]'), '-');
    assert.equal(innerMarks('2.50.B'), '..');
    assert.equal(innerMarks('17 QRS1042'), '');
    assert.equal(innerMarks('17{QRS1042'), '', 'a rule read as a brace between the serial and the code');
    assert.equal(innerMarks('17/QRS1042'), '');
    assert.equal(agreedReread({ text: 'QRS-1042', confidence: 40 }, [r('QRS=1042', 90), r('QRS=1042', 88), r('QRS-1042', 30)]), undefined);
    assert.equal(agreedReread({ text: '2.50.B', confidence: 40 }, [r('2.50 b', 90), r('2.50 b', 88)]), undefined);
    assert.equal(agreedReread({ text: '|QRS-1O42', confidence: 40 }, [r('QRS-1042', 90), r('QRS-1042', 88)])?.[0]?.text, 'QRS-1042');
    assert.equal(agreedReread({ text: 'Stage1', confidence: 40 }, [r('Stage', 90), r('Stage', 88)]), undefined, 'a code re-read with no digit left');
  });
  it('weighs a reading of several words by its least sure word', () => {
    assert.equal(agreedReread({ text: 'QRSO10042', confidence: 40 }, [[word('17', 90), word('QRS10042', 30)], [word('17', 92), word('QRS10042', 35)]]), undefined);
  });
});

describe('withRereadWords', () => {
  it('puts the re-read words in the page word’s place and leaves the rest', () => {
    const weak = word('|QRSO10042', 30, 200);
    const page = blocks(word('7', 90, 100), weak, word('Zoology', 95, 500));
    const out = withRereadWords(page, new Map([[weak, [word('QRS10042', 85, 210)]]]));
    assert.deepEqual(out[0]!.paragraphs![0]!.lines![0]!.words!.map((w) => w.text), ['7', 'QRS10042', 'Zoology']);
    assert.equal(page[0]!.paragraphs![0]!.lines![0]!.words![1], weak, 'the page reading is not changed in place');
  });
});

describe('a garbled grade cell', () => {
  // Invented rows of a table: a number of credits, then the grade cell at one
  // place across the column.
  const at = (text: string, confidence: number, x0: number, y0: number, x1 = x0 + 40): RereadWord => ({ text, confidence, bbox: { x0, y0, x1, y1: y0 + 28 } });
  const table = (cells: RereadWord[]): OcrBlockLike[] => [{ paragraphs: [{ lines: cells.map((c) => ({ text: `2 ${c.text}`, confidence: 60, words: [at('2', 95, 900, c.bbox.y0, 915), c] })) }] }];
  const read = (text: string, confidence = 90): RereadWord[] => [at(text, confidence, 0, 0)];
  const gradeTasks = (cells: RereadWord[]) => rereadTasks(table(cells)).filter((t) => t.kind === 'grade');

  it('reads a plus misread as a letter again where two other rows print a grade in the column', () => {
    const garbled = at('Bt', 92, 1000, 200);
    const [task, ...rest] = gradeTasks([at('A', 95, 1004, 100), garbled, at('#C-', 40, 996, 300)]);
    assert.equal(rest.length, 0);
    assert.ok(task && task.kind === 'grade');
    assert.equal(task.box, undefined);
    assert.deepEqual(task.choose([read('B+', 91), read('B+', 87), read('Bt', 70)]), [{ ...garbled, text: 'B+' }], 'the page’s own confidence stays');
    assert.equal(task.choose([read('B+', 91), read('B-', 88), read('B+', 82)]), undefined, 'a clear dissent');
    assert.equal(task.choose([read('B+', 91), read('B+', 61), read('B+', 62)]), undefined, 'one clear reading is not enough');
    assert.equal(task.choose([read('Bt', 91), read('Bt', 88), read('Bt', 85)]), undefined, 'no grade');
  });
  it('asks for nothing in a column with one grade, or for a word that is no garbled cell', () => {
    assert.equal(gradeTasks([at('A', 95, 1000, 100), at('Bt', 20, 1000, 200)]).length, 0);
    assert.equal(gradeTasks([at('A', 95, 1000, 100), at('B', 95, 1000, 150), at('Cat', 20, 1000, 200), at('SAT', 20, 1000, 250), at('BC', 20, 1000, 300), at('SB-', 20, 1000, 350)]).length, 0);
  });
  it('reads the letter after a course mark on its own where a digit stands in its place', () => {
    const marked: RereadWord = { ...at('#8', 60, 1000, 200, 1042), symbols: [{ text: '#', bbox: { x0: 1000, y0: 200, x1: 1016, y1: 228 } }, { text: '8', bbox: { x0: 1021, y0: 200, x1: 1042, y1: 228 } }] };
    const [task] = gradeTasks([at('A', 95, 1004, 100), marked, at('A-', 90, 1000, 300)]);
    assert.ok(task && task.kind === 'grade');
    assert.deepEqual(task.box, { x0: 1021, y0: 200, x1: 1042, y1: 228 });
    assert.equal(task.psm, '13');
    assert.deepEqual(task.choose([read('C', 86), read('C', 81), read('C', 84)]), [{ ...marked, text: '#C' }]);
    assert.equal(task.choose([read('8', 91), read('8', 90), read('8', 90)]), undefined);
  });
});
