// src/transcript/ocr-gaps.ts on invented lines and pixels: which gaps of a
// scanned page are read again, and which line of such a reading is a term
// heading that joins the page's.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { gapsOf, hasPrint, headingLines, headingShaped, withHeadingLines } from '../src/transcript/ocr-gaps.ts';
import { ocrPageLayout, type OcrBlockLike } from '../src/transcript/ocr-lines.ts';

const line = (text: string, y0: number, x0 = 40) => ({ text, confidence: 90, bbox: { x0, y0, x1: x0 + 600, y1: y0 + 30 }, words: [{ text, confidence: 90, bbox: { x0, y0, x1: x0 + 600, y1: y0 + 30 } }] });
const page = (...ys: number[]): OcrBlockLike[] => [{ paragraphs: [{ lines: ys.map((y, k) => line(`QRS 10${k}0 Ornithology`, y)) }] }];

describe('the gaps read again', () => {
  it('a gap much taller than a line, between rows and next to the first and last', () => {
    // Rows 40 px apart, then a hole of 120 px, then rows again.
    const gaps = gapsOf(page(300, 340, 380, 530, 570), 1000, 2000);
    assert.deepEqual(gaps.map((g) => [g.box.y0, g.box.y1]), [[152, 298], [412, 528], [602, 748]]);
    assert.equal(gaps[1]!.box.x1, 1000);
    assert.equal(gaps[1]!.ink, 900);
  });
  it('none between rows a space apart, or on a page with under three lines', () => {
    assert.equal(gapsOf(page(0, 40, 80), 1000, 120).length, 0);
    assert.equal(gapsOf(page(300, 900), 1000, 2000).length, 0);
  });
});

describe('print in a gap', () => {
  const paper = (w: number, h: number) => new Uint8ClampedArray(w * h * 4).fill(255);
  const dark = (d: Uint8ClampedArray, w: number, x0: number, y0: number, dx: number, dy: number) => {
    for (let y = y0; y < y0 + dy; y++) for (let x = x0; x < x0 + dx; x++) d.set([30, 30, 30, 255], (y * w + x) * 4);
  };
  it('counts dark pixels, a rule across the gap aside', () => {
    const d = paper(200, 60);
    dark(d, 200, 0, 10, 200, 3); // a rule
    assert.equal(hasPrint(d, 200, 60, 400), false);
    dark(d, 200, 20, 30, 40, 12); // letters
    assert.equal(hasPrint(d, 200, 60, 400), true);
  });
});

describe('a term heading among a gap’s lines', () => {
  it('is a term or season word with a year', () => {
    assert.equal(headingShaped('Term 2, Academic Session 2031 (Mar. - Aug.)'), true);
    assert.equal(headingShaped('Autumn Quarter 2031'), true);
    assert.equal(headingShaped('The following are elective courses'), false);
    assert.equal(headingShaped('Printed 14 May 2031'), false);
    assert.equal(headingShaped('Summer Field Studies 3 B'), false);
  });
  it('joins the page’s lines where the gap lies, in reading order', () => {
    const found = headingLines([{ paragraphs: [{ lines: [line('Autumn Term 2031', 8, 8), line('junk', 50, 8)] }] }], 100, 420);
    assert.equal(found.length, 1);
    assert.deepEqual(found[0]!.bbox, { x0: 108, y0: 428, x1: 708, y1: 458 });
    const blocks = withHeadingLines(page(300, 340, 380, 530, 570), found);
    const text = ocrPageLayout(blocks, 1000, 2000, 3).lines.map((l) => l.text);
    assert.equal(text.indexOf('Autumn Term 2031'), 3);
    assert.equal(withHeadingLines(blocks, []), blocks);
  });
});
