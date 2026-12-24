// Two equal tables side by side, ruled only between their columns (transcript
// sweep 2026-12-23), read cell by cell (src/transcript/ocr-columns.ts). The
// pages here are drawn: rules, and words set in an invented type — a pattern
// of squares for each character — so nothing depends on a font. The reader is
// a stand-in that gives back what is printed in a box, or the misreading a
// test asks for. No record's text (CLAUDE.md: nothing from a transcript on
// GitHub).
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { columnTables, paintPieces, printOf, readColumnTables, readsCourses, type ColumnTable, type PieceReader } from '../src/transcript/ocr-columns.ts';
import { gridLines, ruledTables, type GridReading } from '../src/transcript/ocr-grid.ts';
import { parseExternalTranscript } from '../src/transcript/external.ts';
import { rowOf } from './helpers/row-of.ts';

const W = 1420;
const H = 760;
/** A character: 5 by 7 squares of this many pixels, and a blank one after it. */
const SQUARE = 2;
const TALL = 7 * SQUARE;
const PITCH = 6 * SQUARE;

/** A character's squares: its left edge filled, so it stands the full height,
 * one at least in each column, so it is one piece, and the others by its code. */
function squares(char: string): boolean[] {
  const code = char.charCodeAt(0);
  let seed = code * 7919 + 17;
  return Array.from({ length: 35 }, (_, i) => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    const [row, column] = [Math.floor(i / 5), i % 5];
    return column === 0 || row === (code * (column + 2)) % 7 || (seed >> 16) % 5 < 2;
  });
}

/** A printed word: where it stands, and its line's height before the tilt. */
interface Word { text: string; x: number; y: number; end: number; line: number }
interface Page { rgba: Uint8ClampedArray; words: Word[] }

const WIDTHS = [50, 90, 250, 100, 80, 100];
const HEADER = ['SEM', 'COURSE\nCODE', 'COURSE NAME', 'CREDITS', 'GRADE', 'YEAR OF\nPASSING'];
const LEFT = [
  ['1', 'LN6710', 'LANTERN THEORY', '3', 'A', 'N30'],
  ['1', 'LN6712', 'HARBOUR METHODS', '4', 'B+', 'N30'],
  ['1', 'LN6719', 'TIDAL STUDIES', '3', 'A', 'N30'],
  ['2', 'LN6813', 'ROPE AND KNOT\nDESIGN', '4', 'B', 'A31'],
  ['2', 'LN6819', 'BEACON WORKSHOP', '2', 'A+', 'A31'],
  ['2', 'LN6816', 'STAR CHARTS', '3', 'B', 'A31'],
];
const RIGHT = [
  ['3', 'KT6919', 'WEATHER ROUTING', '3', 'A', 'N31'],
  ['3', 'KT6912', 'SHIP STABILITY', '4', 'B+', 'N31'],
  ['3', 'KT6910', 'COASTAL MAPPING', '3', 'A+', 'N31'],
  ['4', 'KT6943', 'SIGNAL DRILL', '2', 'A', 'A32'],
  ['4', 'KT6946', 'NIGHT WATCH', '4', 'B', 'A32'],
];

/** A drawn page. `slope`: how the print falls to the right; `lean`: how far
 * the rules lean over their height; `paper`: its shade, `print`: the words';
 * `widths`: the right table's columns; `rows`: the two tables' (the header is
 * added); `caption`: printed in each table close over its header, a thin grey
 * rule that falls to the right between them; `shaded`: the header's ground
 * is fine grey lines. */
function page({ slope = 0, lean = 0, gutter = 14, paper = [255, 255, 255], print = 20, widths = [WIDTHS, WIDTHS], rows = [LEFT, RIGHT], caption = '', shaded = false, extra = (_: (x: number, y: number, shade?: number) => void) => {} } = {}): Page {
  const rgba = new Uint8ClampedArray(W * H * 4);
  for (let i = 0; i < rgba.length; i += 4) rgba.set([...paper, 255], i);
  const ink = (x: number, y: number, shade = 20) => rgba.fill(shade, (y * W + x) * 4, (y * W + x) * 4 + 3);
  const words: Word[] = [];
  const word = (text: string, x: number, y0: number, pitch = PITCH) => {
    [...text].forEach((char, k) => squares(char).forEach((on, i) => {
      if (!on) return;
      const at = x + k * pitch + (i % 5) * SQUARE;
      const down = y0 + Math.round(slope * (at - W / 2)) + Math.floor(i / 5) * SQUARE;
      for (let a = 0; a < SQUARE; a++) for (let b = 0; b < SQUARE; b++) ink(at + a, down + b, print);
    }));
    words.push({ text, x, y: y0 + Math.round(slope * (x - W / 2)), end: x + (text.length - 1) * pitch + 5 * SQUARE, line: y0 });
  };
  const top = caption === '' ? 100 : 80;
  const bottom = 560;
  let left = 40;
  widths.forEach((columns, t) => {
    const edges = columns.reduce((all, w) => [...all, all[all.length - 1]! + w], [left]);
    if (shaded) for (let y = 106; y <= 160; y += 3) for (let x = left; x < edges[edges.length - 1]!; x++) ink(x, y, 170);
    for (const x of edges) for (let y = top; y <= bottom; y++) for (let k = 0; k < 2; k++) ink(x + k + Math.round((lean * (y - top)) / (bottom - top)), y);
    if (caption !== '') {
      caption.split(' ').forEach((w, c) => word(w, edges[c + 1]! + 14, 91));
      const wide = edges[edges.length - 1]! - left;
      for (let x = 0; x < wide; x++) ink(left + x, 108 + Math.round((3 * x) / wide), 170);
    }
    let y = 126;
    for (const [r, row] of [HEADER, ...rows[t]!].entries()) {
      row.forEach((cell, c) => {
        const lines = cell.split('\n');
        // A header's two lines stand above and below the others' one, a
        // title's second line under its first.
        const from = r === 0 && lines.length === 2 ? y - 10 : y;
        lines.forEach((line, l) => {
          let x = edges[c]! + 14;
          // ("A_+": two characters printed with no blank between them.)
          for (const w of line.split(' ')) {
            word(w.replace('_', ''), x, from + 20 * l, w.includes('_') ? 5 * SQUARE : PITCH);
            x += (w.length + 1) * PITCH;
          }
        });
      });
      y += row[2]!.includes('\n') || r === 0 ? 50 : 30;
    }
    left = edges[edges.length - 1]! + gutter;
  });
  extra(ink);
  return { rgba, words };
}

const tablesOf = ({ rgba }: Page) => columnTables(rgba, W, H);

/** The stand-in for the engine: what is printed in each box, as `misread`
 * makes of it at a size of print (in pixels). */
function reader({ words }: Page, misread: (text: string, size: number, word: Word) => string = (text) => text, sure: (text: string) => number = () => 90): PieceReader {
  return async (boxes, scale) =>
    boxes.map((box) => {
      const inside = words.filter((w) => (w.x + w.end) / 2 > box.x0 && (w.x + w.end) / 2 < box.x1 && w.y + TALL / 2 > box.y0 && w.y + TALL / 2 < box.y1);
      const lines = [...new Set(inside.map((w) => w.line))];
      const text = lines.map((line) => inside.filter((w) => w.line === line).map((w) => misread(w.text, Math.round(scale * TALL), w)).join(' ')).join('\n');
      return { text, confidence: sure(text) };
    });
}

async function read(drawn: Page, misread?: Parameters<typeof reader>[1], sure?: Parameters<typeof reader>[2]): Promise<GridReading[]> {
  const print = printOf(drawn.rgba, W, H);
  return readColumnTables(columnTables(drawn.rgba, W, H, print), print, reader(drawn, misread, sure));
}

/** A table as read, its titles put back between the short cells. */
const shown = (reading: GridReading) => reading.cells.map((cells, r) => cells.map((c, i) => (i === reading.titleColumn ? titleAt(reading, r) : (c?.text ?? ''))).join(' | '));
const titleAt = (reading: GridReading, r: number) => {
  const { y0, y1 } = reading.table.rows[r]!;
  return reading.titleLines.find((l) => l.y >= y0 && l.y <= y1)?.text ?? '';
};
const printed = (rows: string[][]) => [HEADER, ...rows].map((r) => r.join(' | ').replace(/\n/g, ' '));

describe('columnTables: two equal tables ruled only between their columns', () => {
  const found = (tables: ColumnTable[]) => tables.map((t) => [t.columns.length, t.rows.length]);
  it('takes its rows from the print, a header’s two lines one row, a title’s second line none', () => {
    const drawn = page();
    assert.deepEqual(ruledTables(drawn.rgba, W, H), [], 'no grid: no rule runs under a row');
    assert.deepEqual(found(tablesOf(drawn)), [[6, 7], [6, 6]]);
  });
  it('finds them where the two share the rule between them, and on tinted paper', () => {
    assert.deepEqual(found(tablesOf(page({ gutter: 0 }))), [[6, 7], [6, 6]]);
    assert.deepEqual(found(tablesOf(page({ paper: [214, 226, 205] }))), [[6, 7], [6, 6]]);
  });
  it('follows a tilted scan’s rows by the print, not by the rules, which can lean on their own', () => {
    const tilted = tablesOf(page({ slope: 0.008 }));
    assert.deepEqual(found(tilted), [[6, 7], [6, 6]]);
    assert.ok(Math.abs(tilted[0]!.slope - 0.008) < 0.0015, String(tilted[0]!.slope));
    const leaning = tablesOf(page({ lean: 5, gutter: 24 }));
    assert.deepEqual(found(leaning), [[6, 7], [6, 6]]);
    assert.ok(Math.abs(leaning[0]!.slope) < 0.001, String(leaning[0]!.slope));
  });
  it('takes the shade of the print from the tables: thin print is scanned grey', () => {
    const drawn = page({ print: 150 });
    const print = printOf(drawn.rgba, W, H);
    assert.deepEqual(found(columnTables(drawn.rgba, W, H, print)), [[6, 7], [6, 6]]);
    assert.equal(print.black, 150);
    assert.ok(print.below > 150 && print.below < 255, String(print.below));
  });
  it('finds none in one table, in two of different columns, on a page without rules', () => {
    assert.deepEqual(tablesOf(page({ widths: [WIDTHS], rows: [LEFT] })), []);
    assert.deepEqual(tablesOf(page({ widths: [WIDTHS, [90, 50, 200, 120, 110, 100]] })), []);
    assert.deepEqual(columnTables(new Uint8ClampedArray(W * H * 4).fill(255), W, H), []);
  });
});

describe('readColumnTables: the cells, each character settled by its shape', () => {
  const sureness = (reading: GridReading, r: number) => reading.cells[r]!.map((c) => c?.confidence ?? 0).filter((_, c) => c !== reading.titleColumn);
  it('reads every cell, a header’s and a title’s two lines whole', async () => {
    for (const drawn of [page(), page({ slope: 0.008 }), page({ slope: -0.006, lean: 5, gutter: 24, paper: [214, 226, 205] })]) {
      const [left, right] = await read(drawn);
      assert.deepEqual(shown(left!), printed(LEFT));
      assert.deepEqual(shown(right!), printed(RIGHT));
      assert.ok(sureness(left!, 2).every((c) => c === 90));
    }
  });
  it('takes the header next over the courses, not what is printed over a thin grey rule above it', async () => {
    const [left, right] = await read(page({ caption: 'STATEMENT OF MARKS' }));
    assert.deepEqual(shown(left!), printed(LEFT));
    assert.deepEqual(shown(right!), printed(RIGHT));
  });
  it('takes a header’s shading of fine lines for no rule, and reads each of its cells drawn in to its letters', async () => {
    const drawn = page({ shaded: true });
    const print = printOf(drawn.rgba, W, H);
    // The engine reads the shading of a wide cell as words of its own.
    const plain = reader(drawn);
    const noisy: PieceReader = async (boxes, scale, as) => (as === 'block' && boxes[0]!.y1 < 170 && boxes[0]!.x1 - boxes[0]!.x0 > 200 ? [{ text: 'EE as ee eae', confidence: 22 }] : plain(boxes, scale, as));
    const [left, right] = await readColumnTables(columnTables(drawn.rgba, W, H, print), print, noisy);
    assert.deepEqual(shown(left!), printed(LEFT));
    assert.deepEqual(shown(right!), printed(RIGHT));
  });
  it('counts two readings of a header’s cell as one where only a word space is lost', async () => {
    // Over the right table the cell's first line is never read; over the left,
    // one size loses the space.
    const readings = await read(page(), (text, size, word) => (text === 'YEAR' ? (word.x > W / 2 ? '' : size === 18 ? 'YEAROF' : text) : text === 'OF' && (word.x > W / 2 || size === 18) ? '' : text), (text) => (text.trim() === 'PASSING' ? 50 : 90));
    for (const reading of readings) assert.equal(shown(reading)[0], printed([])[0]);
  });
  it('reads one header out of the two, misread over one of the tables', async () => {
    for (const side of [0, W / 2]) {
      const readings = await read(page(), (text, _, word) => (text === 'PASSING' && word.x > side && word.x < side + W / 2 ? 'PASSINC' : text), (text) => (text.includes('PASSINC') ? 70 : 90));
      for (const reading of readings) assert.equal(shown(reading)[0], printed([])[0]);
    }
  });
  it('gives a misread figure the text its look-alikes are read as, and flags the row', async () => {
    // One code's 9 is read as 8 at every size; the page's other 9s are not.
    const [left] = await read(page(), (text) => (text === 'LN6719' ? 'LN6718' : text));
    assert.equal(shown(left!)[3], printed(LEFT)[3]);
    assert.equal(sureness(left!, 3)[1], 60);
    assert.ok(sureness(left!, 1).every((c) => c === 90), 'a row without one stays sure');
  });
  it('reads a lone figure the engine gave back as nothing by its look-alikes, flagged', async () => {
    const [left] = await read(page(), (text, _, word) => (text === '4' && word.y < 300 ? '' : text));
    assert.equal(shown(left!)[2], printed(LEFT)[2]);
    assert.equal(sureness(left!, 2)[2], 60);
  });
  it('settles a figure the engine always misreads at one place by its shape at others', async () => {
    // After two letters it takes every 6 for a G.
    const codes = ['LN6690', 'LN6692', 'LN6699', 'LN6963', 'LN6936', 'LN6396'];
    const rows = [LEFT.map((r, i) => [r[0]!, codes[i]!, ...r.slice(2)]), RIGHT];
    const [left, right] = await read(page({ rows }), (text) => text.replace(/^(LN|KT)6/, '$1G'));
    assert.deepEqual(shown(left!), printed(rows[0]!));
    assert.deepEqual(shown(right!), printed(RIGHT));
    assert.equal(sureness(left!, 1)[1], 60);
  });
  it('keeps a letter printed once as it was read, whatever else was misread as it', async () => {
    // The first row's grade is spoiled (a shape of its own) and read as G: the
    // page has no true picture of a G to hold the code's against.
    const rows = [LEFT.map((r, i) => (i === 0 ? [...r.slice(0, 4), '$', r[5]!] : i === 1 ? [r[0]!, 'GN6712', ...r.slice(2)] : r)), RIGHT];
    const [left] = await read(page({ rows }), (text) => text.replace('$', 'G'));
    assert.equal(shown(left!)[2], printed(rows[0]!)[2]);
  });
  it('keeps two look-alikes apart that are each read as their own text', async () => {
    // The engine is right about each most of the time, at the larger sizes.
    const [left, right] = await read(page(), (text, size) => (size < 25 ? text.replace(/9/g, '8').replace(/6/g, '5') : text));
    assert.deepEqual(shown(left!), printed(LEFT));
    assert.deepEqual(shown(right!), printed(RIGHT));
  });
  it('cuts characters that touch, and leaves a pencil tick beside a cell out of it', async () => {
    const rows = [LEFT.map((r) => r.map((c) => (c === 'B+' ? 'B_+' : c))), RIGHT];
    // A tick two heights right of the first row's grade, as tall as the print.
    const tick = (ink: (x: number, y: number) => void) => {
      for (let k = 0; k < TALL; k++) for (let w = 0; w < 4; w++) ink(40 + 490 + 14 + 10 + 2 * TALL + k + w, 176 + TALL - 1 - k);
    };
    // …and its A read as E at every size: only its shape says A.
    const [left] = await read(page({ rows, extra: tick }), (text, _, word) => (text === 'A' && word.x < W / 2 && word.line < 200 ? 'E' : text));
    assert.deepEqual(shown(left!), printed(LEFT));
  });
  it('leaves out a tick right beside a grade, which rises over the line', async () => {
    // It is read as E+ at every size, and as printed on the other rows.
    const tick = (ink: (x: number, y: number) => void) => {
      for (let k = 0; k < 10; k++) for (let w = 0; w < 3; w++) ink(40 + 490 + 14 + 22 + 6 + k + w, 206 + 7 - k);
    };
    const [left] = await read(page({ extra: tick }), (text, _, word) => (text === 'B+' && word.x < W / 2 ? 'E+' : text));
    assert.equal(shown(left!)[2], printed(LEFT)[2]);
    assert.equal(sureness(left!, 2)[3], 60);
  });
  it('flags a cell of another length than its column prints throughout', async () => {
    const rows = [LEFT.map((r, i) => (i === 1 ? [...r.slice(0, 5), 'N300'] : r)), RIGHT];
    const [left] = await read(page({ rows }));
    assert.equal(left!.cells[2]![5]!.text, 'N300');
    assert.equal(left!.cells[2]![5]!.confidence, 60);
  });
  it('gives the parser rows it reads, each with the term of its exam', async () => {
    const readings = await read(page());
    assert.equal(readsCourses(readings), true);
    const lines = readings.flatMap(gridLines);
    const { courses } = parseExternalTranscript(['EXAMPLE LAKESIDE UNIVERSITY', 'STATEMENT OF COURSES AND GRADES', ...lines.map((l) => l.text)], [90, 90, ...lines.map((l) => l.confidence)]);
    assert.deepEqual(courses.map(rowOf), [
      'LN 6710 | LANTERN THEORY | 3 | A | fall 2030',
      'LN 6712 | HARBOUR METHODS | 4 | B+ | fall 2030',
      'LN 6719 | TIDAL STUDIES | 3 | A | fall 2030',
      'LN 6813 | ROPE AND KNOT DESIGN | 4 | B | spring 2031',
      'LN 6819 | BEACON WORKSHOP | 2 | A | spring 2031',
      'LN 6816 | STAR CHARTS | 3 | B | spring 2031',
      'KT 6919 | WEATHER ROUTING | 3 | A | fall 2031',
      'KT 6912 | SHIP STABILITY | 4 | B+ | fall 2031',
      'KT 6910 | COASTAL MAPPING | 3 | A | fall 2031',
      'KT 6943 | SIGNAL DRILL | 2 | A | spring 2032',
      'KT 6946 | NIGHT WATCH | 4 | B | spring 2032',
    ]);
  });
});

describe('paintPieces: the boxes side by side on one canvas', () => {
  /** A canvas whose every pixel is `shade`, and what is put back on it. */
  const canvasOf = (shade: number) => {
    const kept: { put?: Uint8ClampedArray } = {};
    const context = {
      fillRect() {},
      drawImage() {},
      getImageData: (_x: number, _y: number, w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4).fill(shade) }),
      putImageData: (image: { data: Uint8ClampedArray }) => (kept.put = image.data),
    };
    return { canvas: { width: 0, height: 0, getContext: () => context } as unknown as HTMLCanvasElement, kept };
  };
  const boxes = [{ x0: 10, y0: 10, x1: 60, y1: 30 }, { x0: 90, y0: 10, x1: 100, y1: 30 }, { x0: 150, y0: 10, x1: 170, y1: 30 }];
  it('gives a word to the box it begins in, its own box stretched over the next or not', () => {
    const texts = paintPieces({} as CanvasImageSource, canvasOf(255).canvas, boxes, 2, { paper: 255, black: 0 });
    // Painted at 20–120, 160–180 and 220–260.
    const word = (text: string, x0: number, x1: number) => ({ text, confidence: 80, bbox: { x0, y0: 20, x1, y1: 60 } });
    const blocks = [{ paragraphs: [{ lines: [{ words: [word('LN', 22, 60), word('6710', 64, 250), word('3', 162, 176), word('A', 224, 240)] }] }] }];
    assert.deepEqual(texts({ text: null, confidence: 0, blocks } as unknown as Parameters<typeof texts>[0]).map((r) => r.text), ['LN6710', '3', 'A']);
  });
  it('paints the print black and the paper white, whatever their shades', () => {
    const shown = (shade: number) => {
      const { canvas, kept } = canvasOf(shade);
      paintPieces({} as CanvasImageSource, canvas, boxes, 1, { paper: 225, black: 120 });
      return kept.put![0];
    };
    assert.deepEqual([shown(60), shown(106), shown(225), shown(250)], [0, 0, 255, 255]);
  });
});

describe('readsCourses: whether such a pair of tables holds courses at all', () => {
  const readings = (rows: string[][]): GridReading[] => [rows.slice(0, 4), rows.slice(4)].map((part) => ({ table: undefined as never, titleColumn: 1, titleLines: [], headings: [], cells: part.map((r) => r.map((text) => ({ text, confidence: 90 }))) }));
  const many = (row: (i: number) => string[]) => Array.from({ length: 9 }, (_, i) => row(i));
  it('is a course code on most rows', () => {
    assert.equal(readsCourses(readings(many((i) => [`LN 67${i}0`, '', '3', 'A']))), true);
    assert.equal(readsCourses(readings(many((i) => [i % 3 === 0 ? '' : `KTR-${100 + i}`, '', '3', 'A']))), true);
  });
  it('is not names, amounts or dates, nor a handful of rows', () => {
    assert.equal(readsCourses(readings(many((i) => ['LANTERN', '', String(100 + i), '7.50']))), false);
    assert.equal(readsCourses(readings(many((i) => ['', '', `NOV 20${30 + i}`, `MAY-${30 + i}`]))), false);
    assert.equal(readsCourses(readings([['LN 6710'], ['LN 6720'], ['LN 6730'], ['LN 6740']])), false);
  });
});
