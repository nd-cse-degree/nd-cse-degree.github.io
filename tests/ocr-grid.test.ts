// The ruled-grid reading (DGS 2026-12-09, "Yes, try it"): a scanned record
// printed as one ruled table, read cell by cell (src/transcript/ocr-grid.ts).
// The pages here are drawn: rules on white, no record's text; the cell
// readings and lines are invented.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { cellBox, gridLines, gridScore, gridWorthReading, pageScore, readGrid, ruledTables, withGridLines, type GridEngine, type GridReading } from '../src/transcript/ocr-grid.ts';
import type { OcrBox, OcrLine } from '../src/transcript/ocr-lines.ts';
import { parseExternalTranscript } from '../src/transcript/external.ts';
import { rowOf } from './helpers/row-of.ts';

const W = 800;
const H = 1200;

/** A white page with a ruled table drawn on it: vertical rules at `xs`
 * (each drifting one pixel to the right every 300 rows, as a skewed scan
 * does), a horizontal rule every `rowEvery` pixels from `top` to `bottom`,
 * and the inner rules left out of the rows in `heading` (rows printed across
 * the table). */
function page({ xs = [50, 400, 500, 580, 650], top = 100, bottom = 1000, rowEvery = 30, heading = [] as number[] } = {}): Uint8ClampedArray {
  const px = new Uint8ClampedArray(W * H * 4).fill(255);
  const ink = (x: number, y: number) => px.fill(0, (y * W + x) * 4, (y * W + x) * 4 + 3);
  for (let y = top; y <= bottom; y += rowEvery) for (let x = xs[0]!; x <= xs[xs.length - 1]! + 3; x++) ink(x, y);
  xs.forEach((x0, k) => {
    for (let y = top; y <= bottom; y++) {
      const row = Math.floor((y - top) / rowEvery);
      const inner = k > 0 && k < xs.length - 1;
      if (inner && heading.includes(row) && (y - top) % rowEvery !== 0) continue;
      ink(x0 + Math.floor((y - top) / 300), y);
    }
  });
  return px;
}

describe('ruledTables: a ruled table found in a page’s pixels', () => {
  it('reads its columns, its rows and the rows printed across it, a skewed scan’s drift followed', () => {
    const tables = ruledTables(page({ heading: [1, 12] }), W, H);
    assert.equal(tables.length, 1);
    const [table] = tables;
    assert.equal(table!.columns.length, 4);
    assert.equal(table!.rows.length, 30);
    assert.deepEqual(table!.rows.map((r, k) => (r.merged ? k : -1)).filter((k) => k >= 0), [1, 12]);
    // A cell's box follows its rules down the page.
    const near = cellBox(table!, table!.rows[2]!, 1);
    const far = cellBox(table!, table!.rows[28]!, 1);
    assert.equal(far.x0 - near.x0, 2);
  });
  it('carries a rule through one row between two headings, so that row is read cell by cell', () => {
    // Row 0 (a header) sits above heading row 1: the inner rules there are
    // one row long, shorter than a rule's piece, yet in line with the rule.
    const [table] = ruledTables(page({ heading: [1] }), W, H);
    assert.equal(table!.rows[0]!.merged, false);
    assert.equal(table!.box.y0, 100);
  });
  it('finds none on a page without rules, or where the rows are blocks of several lines', () => {
    assert.deepEqual(ruledTables(new Uint8ClampedArray(W * H * 4).fill(255), W, H), []);
    assert.deepEqual(ruledTables(page({ rowEvery: 240 }), W, H), []);
  });
  it('finds none with fewer than three columns', () => {
    assert.deepEqual(ruledTables(page({ xs: [50, 400, 650] }), W, H), []);
  });
});

describe('readGrid and gridLines: the cells read, the lines rebuilt', () => {
  const [table] = ruledTables(page({ heading: [1] }), W, H);
  /** A fake engine: the strip reads one title per plain row; each cell reads
   * the text the test gives it, more confidently at one size than another. */
  const engine = (cell: (box: OcrBox, scale: number) => { text: string; confidence: number }): GridEngine & { strips: OcrBox[] } => {
    const strips: OcrBox[] = [];
    return {
      strips,
      async strip(box) {
        strips.push(box);
        return table!.rows.flatMap((row, k) => (row.merged || k > 4 ? [] : [{ text: k === 0 ? 'Course' : `Sample Lantern Course ${k}`, confidence: 93, y: (row.y0 + row.y1) / 2 }]));
      },
      async line(box, scale) {
        return cell(box, scale);
      },
      ink: () => 100,
    };
  };
  it('reads the title column as one strip inside its rules all the way down, every other cell at both sizes, and keeps the more confident', async () => {
    const e = engine((box, scale) => ({ text: scale === 3 ? 'QC' : 'QE', confidence: scale === 3 ? 91 : 60 }));
    const [reading] = await readGrid([table!], e);
    assert.equal(e.strips.length, 1);
    const titles = table!.rows.map((row) => cellBox(table!, row, 0));
    assert.equal(e.strips[0]!.x0, Math.max(...titles.map((b) => b.x0)));
    assert.equal(e.strips[0]!.x1, Math.min(...titles.map((b) => b.x1)));
    assert.equal(reading!.cells[2]![1]!.text, 'QC');
    assert.equal(reading!.headings[1]!.text, 'QC');
  });
  it('prints a row as its cells three spaces apart; an unread cell as "—", the row flagged; a heading as it reads; an empty row not at all', () => {
    const reading: GridReading = {
      table: table!,
      titleColumn: 0,
      titleLines: [
        { text: 'Course', confidence: 95, y: 115 },
        { text: '| Harbour Signals and the', confidence: 90, y: 170 },
        { text: 'Old Codes', confidence: 88, y: 180 },
        { text: 'Rope Work', confidence: 92, y: 205 },
      ],
      cells: table!.rows.map((_, k) =>
        k === 0 ? [undefined, { text: 'Category', confidence: 94 }, { text: 'Credit', confidence: 95 }, { text: 'Score', confidence: 96 }]
        : k === 2 ? [undefined, { text: 'QC', confidence: 96 }, { text: '3', confidence: 96 }, { text: '64]', confidence: 90 }]
        : k === 3 ? [undefined, { text: 'QE', confidence: 95 }, { text: '', confidence: 0 }, { text: 'B', confidence: 92 }]
        : [undefined, undefined, undefined, undefined],
      ),
      headings: table!.rows.map((_, k) => (k === 1 ? { text: 'Academic Year 2030-2031 1 Term', confidence: 94 } : undefined)),
    };
    const lines = gridLines(reading);
    assert.deepEqual(
      lines.map((l) => [l.text, l.confidence]),
      [
        ['Course   Category   Credit   Score', 94],
        ['Academic Year 2030-2031 1 Term', 94],
        ['Harbour Signals and the Old Codes   QC   3   64', 88],
        ['Rope Work   QE   —   B', 0],
      ],
    );
    // Each line's runs are its cells, where they sit across the page.
    assert.deepEqual(lines[2]!.runs!.map((r) => r.text), ['Harbour Signals and the Old Codes', 'QC', '3', '64']);
    // Every word read, by its confidence (the unread cell adds nothing; the
    // strip's "| Harbour Signals and the" is four words once its rule mark goes).
    assert.equal(gridScore([reading]), 95 + 4 * 90 + 2 * 88 + 2 * 92 + 94 + 95 + 96 + 96 + 96 + 90 + 95 + 92 + 5 * 94);
  });
});

describe('pageScore: what the page reading read inside a table', () => {
  it('adds up the confidence of its words whose middles lie inside the boxes', () => {
    const word = (text: string, confidence: number, x0: number, y0: number) => ({ text, confidence, bbox: { x0, y0, x1: x0 + 40, y1: y0 + 20 } });
    const blocks = [{ paragraphs: [{ lines: [{ text: 'x', confidence: 80, words: [word('Rope', 80, 60, 140), word('QC', 70, 420, 140), word('Name', 95, 60, 40), word(' ', 99, 100, 140)] }] }] }];
    assert.equal(pageScore(blocks, [{ x0: 50, y0: 100, x1: 650, y1: 1000 }]), 150);
  });
});

describe('gridWorthReading and blank cells', () => {
  const [table] = ruledTables(page({ heading: [1] }), W, H);
  const word = (x0: number, y0: number) => ({ text: 'Word', confidence: 95, bbox: { x0, y0, x1: x0 + 40, y1: y0 + 20 } });
  const blocks = (n: number) => [{ paragraphs: [{ lines: [{ text: 'x', confidence: 95, words: Array.from({ length: n }, (_, k) => word(60 + (k % 10) * 50, 110 + Math.floor(k / 10) * 30)) }] }] }];
  it('is worth reading where the page read poorly, or read fewer words inside the table than it has cells', () => {
    const cells = table!.rows.reduce((n, r) => n + (r.merged ? 1 : 4), 0);
    assert.equal(gridWorthReading([table!], blocks(0), 70), true);
    assert.equal(gridWorthReading([table!], blocks(cells - 1), 95), true);
    assert.equal(gridWorthReading([table!], blocks(cells), 95), false);
    assert.equal(gridWorthReading([], blocks(0), 50), false);
  });
  it('reads a blank cell as nothing without the engine', async () => {
    let lines = 0;
    const engine: GridEngine = { strip: async () => [], line: async () => ((lines += 1), { text: 'QC', confidence: 90 }), ink: () => 3 };
    const [reading] = await readGrid([table!], engine);
    assert.equal(lines, 0);
    assert.deepEqual(reading!.cells[2]![1], { text: '', confidence: 0 });
  });
});

describe('withGridLines: the page reading and the tables together', () => {
  const box = (x0: number, y0: number, x1: number, y1: number): OcrBox => ({ x0, y0, x1, y1 });
  const line = (text: string, b: OcrBox, runs?: { text: string; x0: number; x1: number }[]): OcrLine => ({ text, confidence: 50, box: b, ...(runs ? { runs } : {}) });
  it('drops the page’s lines inside a table, keeps what lies beside it (after the table, as a column is read after the one before), and puts each table in where it begins', () => {
    const table = { box: box(50, 100, 650, 1000), lines: [line('Course   Category   Credit   Score', box(50, 100, 650, 130)), line('Rope Work   QC   2   61', box(50, 130, 650, 160))] };
    const merged = withGridLines(
      [
        { text: 'SAMPLE INSTITUTE', confidence: 0 },
        line('Name: Sample Student', box(60, 40, 400, 60)),
        line('Rope Wrk   QC 2  6l', box(55, 135, 640, 155)),
        line('R0pe   QC   oo', box(55, 135, 760, 155), [{ text: 'R0pe', x0: 55, x1: 140 }, { text: 'QC', x0: 410, x1: 440 }, { text: 'oo', x0: 700, x1: 760 }]),
        line('Issued by the registrar', box(60, 1050, 500, 1070)),
      ],
      [table],
    );
    assert.deepEqual(merged.map((l) => l.text), ['SAMPLE INSTITUTE', 'Name: Sample Student', 'Course   Category   Credit   Score', 'Rope Work   QC   2   61', 'oo', 'Issued by the registrar']);
  });
});

describe('the reader on a grid’s lines (DGS 2026-12-09)', () => {
  // As gridLines prints a scanned grid: a header, a term heading, rows.
  const LINES = [
    'SAMPLE INSTITUTE OF NAVIGATION',
    'Record of Undergraduate Studies',
    'Course   Category   Credit   Score',
    'Academic Year 2030-2031 1 Term',
    'Harbour Signals   QC   3   64',
    'Rope Work   QE   l   B',
    'Tide Tables   QC   2   57°',
    'Academic Year 2030-2031 2 Term',
    'Star Charts   QC   2   69',
    ...Array<string>(6).fill('Issued by the registrar of the institute.'),
  ];
  it('reads every row; a credit of 1 read as "l" is 1, the scan’s reading shown; a mark with a raised sign stays as read', () => {
    const parsed = parseExternalTranscript(LINES, LINES.map(() => 90));
    assert.deepEqual(parsed.courses.map(rowOf), [
      ' | Harbour Signals | 3 | 64 | fall 2030',
      ' | Rope Work | 1 | B | fall 2030',
      ' | Tide Tables | 2 | 57° | fall 2030',
      ' | Star Charts | 2 | 69 | spring 2031',
    ]);
    assert.deepEqual(parsed.courses[1]!.ocrRead, { credits: 'l' });
  });
  it('a text layer’s "l" in a credits cell is not a number', () => {
    assert.equal(parseExternalTranscript(LINES).courses.some((c) => c.title === 'Rope Work'), false);
  });
});

it('checks weak scores and a wrapped title against repeated native cell readings', async () => {
  const [table] = ruledTables(page({ heading: [1] }), W, H);
  const row = table!.rows[2]!;
  const engine: GridEngine = {
    ink: () => 55,
    async strip() { return [{ text: 'Twne Ryy', confidence: 24, y: (row.y0 + row.y1) / 2 }]; },
    async line(box, scale, mode) {
      if (mode === 'block') return { text: 'Twine Work\nin Miniature', confidence: 91 };
      if (scale === 1) return { text: '58', confidence: 96 };
      return { text: '38', confidence: 72 };
    },
  };
  const [read] = await readGrid([table!], engine);
  const result = gridLines(read!).find(l => l.box!.y0 === row.y0);
  assert.match(result!.text, /^Twine Work in Miniature   58/);
  assert.ok(result!.confidence < 80);
});

it('requires both a series and a crop reading before revising a part label', async () => {
  const [table] = ruledTables(page(), W, H);
  const titles = ['Woodcut Ql (I)', 'Woodcut Ql (IT)', 'Care of IT (IT)', 'Colour (I)', 'Colour (II)', 'Colour (IIT)', 'Colour (IV)'];
  const engine: GridEngine = {
    ink: () => 98,
    async strip() { return titles.map((text, i) => ({ text, confidence: 89, y: table!.rows[i]!.y0 + 6 })); },
    async line(box, scale, mode) {
      const i = table!.rows.findIndex(r => r.y1 > box.y0);
      const text = mode && titles[i] ? titles[i]!.replace('Ql', 'Q1').replace('(IT)', '(II)').replace('(IIT)', '(III)') : '81';
      return { text, confidence: 95 };
    },
  };
  const [read] = await readGrid([table!], engine);
  assert.deepEqual(read!.titleLines.map(l => l.text), ['Woodcut Q1 (I)', 'Woodcut Q1 (II)', 'Care of IT (IT)', 'Colour (I)', 'Colour (II)', 'Colour (III)', 'Colour (IV)']);
});
