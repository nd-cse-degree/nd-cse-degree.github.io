// Two tables side by side whose column words head ruled boxes, no rule under a
// course (transcript sweep 2026-12-31), read cell by cell
// (src/transcript/ocr-columns.ts, `headedTables`). The page is drawn: rules,
// words set in an invented type — a pattern of squares for each character —
// and, before each course name, three characters wider and taller than it, as
// the other script of a name printed in two is. The reader is a stand-in that
// gives back what is printed in a box. No record's text (CLAUDE.md: nothing
// from a transcript on GitHub).
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { headedBlocks, headedTables, printOf, readHeadedTables, type PieceReader } from '../src/transcript/ocr-columns.ts';
import { withGridLines } from '../src/transcript/ocr-grid.ts';
import { lineGeometry, type OcrLine } from '../src/transcript/ocr-lines.ts';
import { parseExternalTranscript } from '../src/transcript/external.ts';
import { rowOf } from './helpers/row-of.ts';

const W = 1420;
const H = 1000;
/** A character: 5 by 7 squares of this many pixels, and a blank one after it. */
const SQUARE = 2;
const TALL = 7 * SQUARE;
const PITCH = 6 * SQUARE;
/** The columns' widths: course, attribute, hours, credits, score. */
const WIDTHS = [420, 60, 60, 60, 70];

/** A character's squares: its left edge filled, so it stands the full height,
 * one at least in each column, so it is one piece, and the others by its code. */
function squares(char: string): boolean[] {
  // A point is small: two squares on the line.
  if (char === '.') return Array.from({ length: 35 }, (_, i) => i === 31 || i === 32);
  const code = char.charCodeAt(0);
  let seed = code * 7919 + 17;
  return Array.from({ length: 35 }, (_, i) => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    const [row, column] = [Math.floor(i / 5), i % 5];
    return column === 0 || row === (code * (column + 2)) % 7 || (seed >> 16) % 5 < 2;
  });
}

interface Word { text: string; x: number; y: number; end: number; line: number }
/** A row: its name's lines (the other script's stands before the first; an
 * empty first line: the English starts on the next), then its other cells. */
type Row = [string[], ...string[]];
type Block = { heading: string | string[] } | { centred: string } | { row: Row };

/** A column's header word; the column headed "Course" holds the names. */
const HEADS = ['Course', 'Attr.', 'Hours', 'Credits', 'Scores'];

interface Drawn {
  widths?: number[][];
  heads?: string[];
  /** How far the right table stands above the left, in pixels. */
  rightUp?: number;
  /** The shade of every rule. */
  rules?: number;
  /** Boxes wiped white once the page is drawn: [x0, y0, x1, y1]. */
  wiped?: [number, number, number, number][];
  /** The whole page turned about its middle, in degrees. */
  turned?: number;
  /** Where each name's first word starts, from the table's left edge; a
   * name's first letter drawn taller and wider than the rest. */
  nameAt?: number;
  tallFirst?: boolean;
}

function page(left: Block[], right: Block[], options: Drawn = {}) {
  const { heads = HEADS, rightUp = 0, rules = 20, wiped = [], turned = 0, nameAt = 80, tallFirst = false } = options;
  const widths = options.widths ?? [WIDTHS, WIDTHS];
  let rgba = new Uint8ClampedArray(W * H * 4).fill(255);
  const ink = (x: number, y: number, shade = 20) => rgba.fill(shade, (y * W + x) * 4, (y * W + x) * 4 + 3);
  const fill = (x: number, y: number, w: number, h: number, shade = 20) => {
    for (let a = 0; a < w; a++) for (let b = 0; b < h; b++) ink(x + a, y + b, shade);
  };
  const words: Word[] = [];
  const word = (text: string, x: number, y: number) => {
    [...text].forEach((char, k) => squares(char).forEach((on, i) => {
      if (on) fill(x + k * PITCH + (i % 5) * SQUARE, y + Math.floor(i / 5) * SQUARE, SQUARE, SQUARE);
    }));
    words.push({ text, x, y, end: x + (text.length - 1) * PITCH + 5 * SQUARE, line: y });
  };
  /** A character of the other script: 14 wide, 17 tall (3 above a capital).
   * Read, it shows as `reads`. */
  const other = (x: number, y: number, reads = 'EE') => {
    words.push({ text: reads, x, y, end: x + 14, line: y });
    for (const dy of [-3, 5, 12]) fill(x, y + dy, 14, 2);
    for (const dx of [0, 6, 12]) fill(x + dx, y - 3, 2, 17);
  };
  const phrase = (text: string, x: number, y: number) => {
    for (const w of text.split(' ')) {
      word(w, x, y);
      x += (w.length + 1) * PITCH;
    }
  };
  const title = heads.indexOf('Course');
  let x0 = 40;
  for (const [t, blocks] of [left, right].entries()) {
    const edges = widths[t]!.reduce((all, w) => [...all, all[all.length - 1]! + w], [x0]);
    const end = edges[edges.length - 1]!;
    const top = 100 - (t === 1 ? rightUp : 0);
    // The frame's sides, the header box and its dividers.
    for (const x of [x0, end]) fill(x, top, 2, 800, rules);
    for (const y of [top, top + 52]) fill(x0, y, end - x0, 2, rules);
    for (const x of edges.slice(1, -1)) fill(x, top + 2, 2, 50, rules);
    heads.forEach((w, c) => {
      other(edges[c]! + 6, top + 10);
      word(w, edges[c]! + 4, top + 30);
    });
    let y = top + 60;
    for (const block of blocks) {
      if ('heading' in block || 'centred' in block) {
        const lines = 'heading' in block ? [block.heading].flat() : [block.centred];
        if (y > top + 60) fill(x0, y - 4, end - x0, 2, rules);
        lines.forEach((line, l) => phrase(line, x0 + ('centred' in block ? 200 : 20), y + 2 + 20 * l));
        fill(x0, y + 4 + 20 * lines.length, end - x0, 2, rules);
        y += 16 + 20 * lines.length;
        continue;
      }
      const [name, ...cells] = block.row;
      for (let k = 0; k < 3; k++) other(edges[title]! + 10 + 16 * k, y);
      if (name[0] !== '') {
        const at = edges[title]! + nameAt;
        // A first letter as tall and wide as a Latin ascender run together.
        if (tallFirst) {
          fill(at, y - 2, 13, 2);
          fill(at, y - 2, 2, 16);
          fill(at + 11, y - 2, 2, 16);
        }
        phrase(name[0]!, at + (tallFirst ? 15 : 0), y);
      }
      name.slice(1).forEach((line, l) => phrase(line, edges[title]! + nameAt, y + 18 * (l + 1)));
      let k = 0;
      for (let c = 0; c < heads.length; c++) {
        if (c === title) continue;
        const cell = cells[k++] ?? '';
        if (cell.startsWith('~')) other(edges[c]! + 8, y, cell.slice(1));
        else if (cell !== '') phrase(cell, edges[c]! + 8, y);
      }
      y += 18 * (name.length - 1) + 30;
    }
    x0 = end;
  }
  for (const [a, b, c, d] of wiped) for (let y = b; y <= d; y++) rgba.fill(255, (y * W + a) * 4, (y * W + c + 1) * 4);
  if (turned !== 0) {
    const [cos, sin] = [Math.cos((turned * Math.PI) / 180), Math.sin((turned * Math.PI) / 180)];
    const flat = rgba;
    rgba = new Uint8ClampedArray(W * H * 4).fill(255);
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const [dx, dy] = [x - W / 2, y - H / 2];
        const [u, v] = [Math.round(W / 2 + dx * cos + dy * sin), Math.round(H / 2 - dx * sin + dy * cos)];
        if (u >= 0 && u < W && v >= 0 && v < H) rgba.set(flat.subarray((v * W + u) * 4, (v * W + u) * 4 + 4), (y * W + x) * 4);
      }
    }
    const at = (x: number, y: number) => [W / 2 + (x - W / 2) * cos - (y - H / 2) * sin, H / 2 + (x - W / 2) * sin + (y - H / 2) * cos] as const;
    for (const w of words) {
      const [a, b] = [at(w.x, w.y + TALL / 2), at(w.end, w.y + TALL / 2)];
      Object.assign(w, { x: a[0], end: b[0], y: (a[1] + b[1]) / 2 - TALL / 2 });
    }
  }
  return { rgba, words };
}

/** The stand-in for the engine: what is printed in each box. Asked for one
 * line, it sees only the first: the engine does not read a second. */
const reader = (words: Word[]): PieceReader => async (boxes, _scale, as) =>
  boxes.map((box) => {
    const inside = words.filter((w) => (w.x + w.end) / 2 > box.x0 && (w.x + w.end) / 2 < box.x1 && w.y + TALL / 2 > box.y0 && w.y + TALL / 2 < box.y1);
    const lines = [...new Set(inside.map((w) => w.line))].slice(0, as === 'line' ? 1 : undefined);
    return { text: lines.map((line) => inside.filter((w) => w.line === line).map((w) => w.text).join(' ')).join('\n'), confidence: 90 };
  });

const LEFT: Block[] = [
  { heading: '2031-2032 Academic Year 1st Term' },
  { row: [['Lantern Theory'], 'GE', '32', '2', '81'] },
  { row: [['Harbour Methods for', 'Tidal Work'], 'MR', '48', '3', '92'] },
  { row: [['Rope and Knot Design'], 'ME', '64', '4', 'B'] },
  { row: [['', 'Beacon Workshop'], 'GR', '16', '1', 'RE 64'] },
  { heading: '2031-2032 Academic Year 2nd Term' },
  { row: [['Star Charts'], 'MR', '32', '2', '77'] },
];
const RIGHT: Block[] = [
  { heading: '2032-2033 Academic Year 1st Term' },
  { row: [['Weather Routing'], 'ME', '48', '3', '88'] },
  { row: [['Ship Stability'], 'GE', '32', '2', '95'] },
  { row: [['Coastal Mapping'], 'MR', '64', '4', '73'] },
];

async function lines(drawn: ReturnType<typeof page>): Promise<OcrLine[] | undefined> {
  const print = printOf(drawn.rgba, W, H);
  const tables = headedTables(drawn.rgba, W, H, print);
  if (tables.length === 0) return undefined;
  const readings = await readHeadedTables(tables, print, reader(drawn.words));
  // As the app puts them on the page.
  return readings && withGridLines([], headedBlocks(readings)).map((l) => ({ ...l, page: 1 }));
}

const parse = (read: OcrLine[]) => parseExternalTranscript(read.map((l) => l.text), read.map((l) => l.confidence), { geometry: lineGeometry(read) });

describe('headedTables: two tables under their column words, read cell by cell', () => {
  it('reads each course from its own cells, its name without the other script, a wrapped one whole', async () => {
    const read = await lines(page(LEFT, RIGHT));
    const r = parse(read!);
    assert.deepEqual(r.courses.map(rowOf), [
      ' | Lantern Theory | 2 | 81 | fall 2031',
      ' | Harbour Methods for Tidal Work | 3 | 92 | fall 2031',
      ' | Rope and Knot Design | 4 | B | fall 2031',
      ' | Beacon Workshop | 1 | RE 64 | fall 2031',
      ' | Star Charts | 2 | 77 | spring 2032',
      ' | Weather Routing | 3 | 88 | fall 2032',
      ' | Ship Stability | 2 | 95 | fall 2032',
      ' | Coastal Mapping | 4 | 73 | fall 2032',
    ]);
  });
  it('reads no course from the other lines of such a page: its totals are no courses', async () => {
    const read = (await lines(page(LEFT, RIGHT)))!;
    const total = (text: string): OcrLine => ({ text, confidence: 50, page: 1, box: { x0: 40, y0: 930, x1: 700, y1: 944 }, runs: [{ text, x0: 40, x1: 700 }] });
    const r = parse([...read, total('QZ 9990 Major Required 120 80 30'), total('QZ 9991 Major Obtained 121 80 31')]);
    assert.equal(r.courses.length, 8);
  });
  it('is not taken where the header boxes name no course, credits and mark', async () => {
    const drawn = page(LEFT, RIGHT);
    const print = printOf(drawn.rgba, W, H);
    const tables = headedTables(drawn.rgba, W, H, print);
    assert.equal(tables.length, 2);
    const nameless = drawn.words.map((w) => (w.text === 'Credits' ? { ...w, text: 'Remarks' } : w));
    assert.equal(await readHeadedTables(tables, print, reader(nameless)), undefined);
  });
  it('finds none on a page of one table, of two whose dividers differ, or with none', async () => {
    assert.deepEqual(headedTables(new Uint8ClampedArray(W * H * 4).fill(255), W, H), []);
    assert.deepEqual(headedTables(page(LEFT, RIGHT, { widths: [WIDTHS, [380, 100, 60, 60, 70]] }).rgba, W, H), []);
    const one = page(LEFT, []);
    const blank = one.rgba.slice();
    // The right table's frame and header wiped: one table is no pair.
    for (let y = 0; y < H; y++) blank.fill(255, (y * W + 712) * 4, (y * W + W) * 4);
    assert.deepEqual(headedTables(blank, W, H), []);
  });
});

// What two reviewers of the reader found (2026-12-31), each drawn.
const TERM = { heading: '2031-2032 Academic Year 1st Term' };
const NEXT = { heading: '2032-2033 Academic Year 1st Term' };
const course = (name: string, credits = '2', score = '81'): Block => ({ row: [[name], 'GE', '32', credits, score] });
/** Five plain rows, so a page has enough for a table. */
const PLAIN = ['Lantern Theory', 'Harbour Methods', 'Rope Design', 'Beacon Workshop', 'Star Charts'].map((n) => course(n));
const PLAIN_RIGHT = ['Weather Routing', 'Ship Stability', 'Coastal Mapping'].map((n) => course(n, '3', '88'));

const read = async (left: Block[], right: Block[], options: Drawn = {}, misread: Record<string, string> = {}) => {
  const drawn = page(left, right, options);
  return lines({ rgba: drawn.rgba, words: drawn.words.map((w) => (w.text in misread ? { ...w, text: misread[w.text]! } : w)) });
};
const rows = async (left: Block[], right: Block[], options: Drawn = {}, misread: Record<string, string> = {}) => {
  const got = await read(left, right, options, misread);
  return got === undefined ? [] : parse(got).courses.map(rowOf);
};

describe('headedTables: never a value the print does not settle', () => {
  it('leaves credits blank when no reading kept the point printed in them', async () => {
    const got = await rows([TERM, ...PLAIN, course('Knot Work', '2.5')], [NEXT, ...PLAIN_RIGHT], {}, { '2.5': '25' });
    assert.ok(got.includes(' | Knot Work | ? | 81 | fall 2031'), got.join('\n'));
  });
  it('leaves a cell blank where its shapes and most readings of it disagree', async () => {
    const seven = ['A7', 'B7', 'C7', 'D7', 'E7'].map((n) => course(`Survey ${n[0]}`, '7'));
    const got = await read([TERM, ...seven, course('Knot Work', '7')], [NEXT, ...PLAIN_RIGHT]);
    const words = page([TERM, ...seven, course('Knot Work', '7')], [NEXT, ...PLAIN_RIGHT]);
    const last = words.words.filter((w) => w.text === '7').pop()!;
    const one = await lines({ rgba: words.rgba, words: words.words.map((w) => (w === last ? { ...w, text: '1' } : w)) });
    assert.ok(got !== undefined && one !== undefined);
    assert.ok(parse(one).courses.map(rowOf).includes(' | Knot Work | ? | 81 | fall 2031'), parse(one).courses.map(rowOf).join('\n'));
  });
  it('takes a 1 or a 0 the readings take for a letter as the figure the shapes give', async () => {
    const marks = [course('Knot Work', '2', '61'), course('Tide Tables', '2', '70'), course('Sail Trim', '2', '60')];
    const got = await rows([TERM, ...PLAIN, ...marks], [NEXT, ...PLAIN_RIGHT], {}, { '61': '6I', '60': '6O' });
    assert.ok(got.includes(' | Knot Work | 2 | 61 | fall 2031'), got.join('\n'));
    assert.ok(got.includes(' | Sail Trim | 2 | 60 | fall 2031'), got.join('\n'));
  });
  it('leaves a mark of letters run into figures blank', async () => {
    const got = await rows([TERM, ...PLAIN, course('Knot Work', '2', '86')], [NEXT, ...PLAIN_RIGHT], {}, { '86': '8B' });
    assert.ok(got.includes(' | Knot Work | 2 | ? | fall 2031'), got.join('\n'));
  });
  it('leaves a word of the other script in the score column blank, never a grade', async () => {
    const got = await rows([TERM, ...PLAIN, course('Knot Work', '2', '~S')], [NEXT, ...PLAIN_RIGHT]);
    assert.ok(got.includes(' | Knot Work | 2 | ? | fall 2031'), got.join('\n'));
  });
});

describe('headedTables: nothing of a name, a row or a term lost', () => {
  it('keeps a name whose first letter is as tall and wide as the other script', async () => {
    const got = await rows([TERM, ...PLAIN], [NEXT, ...PLAIN_RIGHT], { tallFirst: true });
    assert.ok(got.includes(' | Harbour Methods | 2 | 81 | fall 2031'), got.join('\n'));
  });
  it('keeps a one-word name printed close after the other script', async () => {
    const one = ['Cartography', 'Hydrography', 'Meteorology', 'Seamanship', 'Astronomy'].map((n) => course(n));
    const got = await rows([TERM, ...one], [NEXT, ...PLAIN_RIGHT], { nameAt: 62 });
    assert.ok(got.includes(' | Cartography | 2 | 81 | fall 2031'), got.join('\n'));
  });
  it('reads a row that has only one value beside its name', async () => {
    const got = await rows([TERM, ...PLAIN.slice(0, 3), { row: [['Pilot Practicum'], '', '', '', '84'] }, ...PLAIN.slice(3)], [NEXT, ...PLAIN_RIGHT]);
    assert.ok(got.includes(' | Pilot Practicum | ? | 84 | fall 2031'), got.join('\n'));
    assert.ok(got.includes(' | Rope Design | 2 | 81 | fall 2031'), got.join('\n'));
  });
  it('reads a numeral in brackets that closes a name as the numeral, and leaves digits', async () => {
    const got = await rows([TERM, ...PLAIN, course('Knot Work(1I)'), course('Tide Seminar(11)')], [NEXT, ...PLAIN_RIGHT]);
    assert.ok(got.includes(' | Knot Work(II) | 2 | 81 | fall 2031'), got.join('\n'));
    assert.ok(got.includes(' | Tide Seminar(11) | 2 | 81 | fall 2031'), got.join('\n'));
  });
  it('reads a term heading of two lines, and one centred across the columns', async () => {
    const two = await rows([TERM, ...PLAIN, { heading: ['2031-2032 Academic Year', '2nd Term'] }, course('Knot Work')], [NEXT, ...PLAIN_RIGHT]);
    assert.ok(two.includes(' | Knot Work | 2 | 81 | spring 2032'), two.join('\n'));
    const centred = await rows([TERM, ...PLAIN, { centred: '2031-2032 Academic Year 2nd Term' }, course('Knot Work')], [NEXT, ...PLAIN_RIGHT]);
    assert.equal(centred.length, 9, centred.join('\n'));
    assert.ok(centred.includes(' | Knot Work | 2 | 81 | spring 2032'), centred.join('\n'));
  });
  it('reads a term heading whose rule is washed out in part', async () => {
    const left = [TERM, ...PLAIN, { heading: '2031-2032 Academic Year 2nd Term' }, course('Knot Work')];
    // The second heading's rule over the rows' end: 36 + 5 × 30 rows, then it.
    const got = await rows(left, [NEXT, ...PLAIN_RIGHT], { wiped: [[260, 340, 360, 347]] });
    assert.ok(got.includes(' | Knot Work | 2 | 81 | spring 2032'), got.join('\n'));
  });
  const long = (from: number) => Array.from({ length: 14 }, (_, k) => course(`Survey ${'ABCDEFGHIJKLMNOPQRSTUVWXYZ'[from + k]}`));
  it('keeps every row when the middle rule is broken low on the page', async () => {
    const got = await rows([TERM, ...long(0)], [NEXT, ...long(12)], { wiped: [[708, 560, 714, 640]] });
    assert.equal(got.length, 28, got.join('\n'));
  });
  it('orders the left table first where the right one stands higher', async () => {
    const got = await rows([TERM, ...PLAIN, { heading: '2031-2032 Academic Year 2nd Term' }, course('Knot Work')], [course('Carried Work'), NEXT, ...PLAIN_RIGHT], { rightUp: 4 });
    assert.ok(got.includes(' | Carried Work | 2 | 81 | spring 2032'), got.join('\n'));
  });
  for (const turned of [0.6, -0.6]) {
    it(`reads a page turned by ${turned} degrees`, async () => {
      const got = await rows([TERM, ...long(0)], [NEXT, ...long(12)], { turned });
      assert.deepEqual([got.length, got.filter((r) => r.includes(' | 2 | 81 | fall 203')).length, got.filter((r) => r.includes(' Survey ')).length], [28, 28, 28], got.join('\n'));
    });
  }
});

describe('headedTables: found, or left to the other readers', () => {
  it('finds the tables where the frame starts a little under the header', async () => {
    assert.equal((await rows([TERM, ...PLAIN], [NEXT, ...PLAIN_RIGHT], { wiped: [[40, 100, 41, 114]] })).length, 8);
  });
  it('finds the tables on a faded copy', async () => {
    assert.equal((await rows([TERM, ...PLAIN], [NEXT, ...PLAIN_RIGHT], { rules: 170 })).length, 8);
  });
  it('takes a header word read after a stray one', async () => {
    assert.equal((await rows([TERM, ...PLAIN], [NEXT, ...PLAIN_RIGHT], {}, { Credits: 'Nil Credits', Scores: 'Nil Scores', Course: 'Nil Course' })).length, 8);
  });
  it('is not taken for a table with a column of course codes, or with codes in its names', async () => {
    const narrow = [80, 330, 60, 60, 60, 70];
    const coded = (n: string): Block => ({ row: [[n], 'QZ 101', 'GE', '32', '2', '81'] });
    assert.equal(await read([TERM, ...['Lantern', 'Harbour', 'Rope', 'Beacon', 'Star'].map(coded)], [NEXT, coded('Weather')], { widths: [narrow, narrow], heads: ['Code', 'Course', 'Attr.', 'Hours', 'Credits', 'Scores'] }), undefined);
    const inNames = ['QZ 101 Lantern Theory', 'QZ 102 Harbour Methods', 'QZ 103 Rope Design', 'QZ 104 Beacon Work', 'QZ 105 Star Charts'].map((n) => course(n));
    assert.equal(await read([TERM, ...inNames], [NEXT, course('QZ 106 Weather Routing')]), undefined);
  });
  it('reads coded course lines printed outside the tables', async () => {
    const got = (await read([TERM, ...PLAIN], [NEXT, ...PLAIN_RIGHT]))!;
    const extra: OcrLine = { text: 'QZ 501   Signals at Sea   3   A', confidence: 95, page: 1, box: { x0: 40, y0: 930, x1: 700, y1: 944 }, runs: [{ text: 'QZ 501   Signals at Sea   3   A', x0: 40, x1: 700 }] };
    assert.equal(parse([...got, extra]).courses.map(rowOf).filter((r) => r.startsWith('QZ 501 | Signals at Sea | ')).length, 1);
  });
  it('keeps a course named after a total, and lists no total as a course', async () => {
    const got = await rows([TERM, ...PLAIN, course('Total Quality Management', '3', ''), course('Cumulative Damage Mechanics', '3', '')], [NEXT, ...PLAIN_RIGHT, course('Total', '16', '88'), course('Average Score', '', '86')]);
    const names = got.map((r) => r.split(' | ')[1]);
    assert.ok(names.includes('Total Quality Management') && names.includes('Cumulative Damage Mechanics'), got.join('\n'));
    assert.ok(!names.includes('Total') && !names.includes('Average Score'), got.join('\n'));
  });
});
