// Two equal tables side by side, ruled between their columns and not under
// their rows (transcript sweep 2026-12-23: a scanned mark sheet).
// Read as a page, the engine strings a row across both tables and takes the
// column rules for letters. `ruledTables` (ocr-grid.ts) does not find such a
// table: it takes its rows from the rules under them. Here the rows come from
// the print itself — the bands where most of the table's columns hold ink at
// one height.
//
// The cells are small: a code, a figure, a letter, a "N30" date. Read alone,
// the engine confuses look-alikes at that size (9 and 8, 6 and 8, S and 5) and
// gives a lone figure back as nothing. The page itself settles most of them:
// it prints the same characters many times in one typeface. So every short cell
// is read several ways, its print is cut into characters, and each character
// takes the text of the characters it looks like, on average (`byShape`). One
// whose own readings said otherwise keeps its row flagged, so the student checks
// it against the scan (never a substitution by rule).
//
// No DOM and no engine of its own: ocr.ts and the bench pass the reader, and
// the canvas its boxes are painted on (`paintPieces`, the same for both).
import { pageContext } from './ocr-canvas.ts';
import type { OcrBlockLike, OcrBox, OcrLine } from './ocr-lines.ts';
import { cellBox, cellText, gridLines, longVerticalRules, rowBox, ruleX, titleColumnOf, type CellRead, type GridReading, type GridRow, type RuledTable, type VerticalRule } from './ocr-grid.ts';

/** A page's brightest channel, pixel by pixel, its paper brought to white. A
 * tinted security paper, a coloured stamp and a watermark are bright in one
 * channel at least; black print is dark in all three. */
export interface Print {
  value: Uint8Array;
  width: number;
  height: number;
  /** How bright the paper was (its commonest shade), 255 for white. */
  paper: number;
  /** Print is darker than this, and mostly this dark (`setShades`, once the
   * tables are found). */
  below: number;
  black: number;
}

export function printOf(rgba: ArrayLike<number>, width: number, height: number): Print {
  const value = new Uint8Array(width * height);
  const shades = new Uint32Array(256);
  for (let p = 0, i = 0; p < value.length; p++, i += 4) {
    value[p] = Math.max(rgba[i]!, rgba[i + 1]!, rgba[i + 2]!);
    shades[value[p]!]! += 1;
  }
  // The middle shade of the page's lighter half and more: paper covers most of
  // a page, print little of it.
  let paper = 255;
  for (let n = 0; paper > 1 && n + shades[paper]! < value.length * 0.4; paper--) n += shades[paper]!;
  for (let p = 0; p < value.length; p++) value[p] = Math.min(255, Math.round((value[p]! * 255) / paper));
  return { value, width, height, paper, below: 128, black: 0 };
}

/** How dark the tables' print is. `below` parts it from the paper best (Otsu's:
 * the two sides' means the farthest apart), `black` is its middle shade: a thin
 * typeface scanned in greys is nowhere near black, and a scan of two shades has
 * nothing between them. */
function setShades(tables: readonly RuledTable[], print: Print): void {
  const shades = new Float64Array(256);
  for (const table of tables) {
    for (let y = Math.ceil(table.box.y0); y <= table.box.y1; y++) {
      for (let c = 0; c < table.columns.length; c++) {
        const { x0, x1 } = cellBox(table, { y0: y, y1: y, merged: false }, c, 4);
        for (let x = x0; x < x1; x++) shades[print.value[y * print.width + x]!]! += 1;
      }
    }
  }
  const all = shades.reduce((sum, n) => sum + n, 0);
  const mass = shades.reduce((sum, n, v) => sum + n * v, 0);
  let [dark, darkMass, best, from, to] = [0, 0, -1, 0, 0];
  for (let v = 0; v < 255; v++) {
    dark += shades[v]!;
    darkMass += shades[v]! * v;
    if (dark === 0 || dark === all) continue;
    const apart = darkMass / dark - (mass - darkMass) / (all - dark);
    const between = dark * (all - dark) * apart * apart;
    if (between > best * 1.000001) [best, from, to] = [between, v, v];
    else if (between >= best * 0.999999) to = v;
  }
  print.below = Math.round((from + to) / 2) + 1;
  const half = shades.reduce((sum, n, v) => (v < print.below ? sum + n : sum), 0) / 2;
  print.black = 0;
  for (let n = shades[0]!; n < half; ) n += shades[++print.black]!;
}

/** Columns a table must have: a code, a title, credits and a grade at least. */
const MIN_COLUMNS = 4;
/** The two tables' columns are the same widths, within this share of the page. */
const SAME_WIDTH_SHARE = 0.004;
/** Two pieces of a leaning rule meet within this many pixels across. */
const SAME_RULE_PX = 8;
/** The rules run beside each other down at least this share of the page. */
const MIN_HEIGHT_SHARE = 0.2;
/** Rows of course print the two tables hold together, at least. */
const MIN_ROWS = 5;

/** A row, with where its line of print stands: the top and foot of its
 * capitals and figures. */
interface PrintedRow extends GridRow {
  top: number;
  foot: number;
}

export interface ColumnTable extends RuledTable {
  rows: PrintedRow[];
  /** How far a row falls for each pixel to the right (a tilted scan): its
   * rows' heights are those at the table's middle. */
  slope: number;
}

function median(values: readonly number[]): number | undefined {
  return [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];
}

/** A cell's box at its row: `cellBox`, moved with the tilt of the scan. */
function cellAt(table: ColumnTable, row: GridRow, column: number, inset: number): OcrBox {
  const box = cellBox(table, row, column, inset);
  const fall = Math.round(fallAt(table, (box.x0 + box.x1) / 2));
  return { x0: box.x0, x1: box.x1, y0: row.y0 + fall, y1: row.y1 + fall };
}

function fallAt(table: ColumnTable, x: number): number {
  return table.slope * (x - (table.box.x0 + table.box.x1) / 2);
}

/** The two equal tables of a page, left then right, or none. */
export function columnTables(rgba: ArrayLike<number>, width: number, height: number, print = printOf(rgba, width, height)): ColumnTable[] {
  const rules = wholeRules(longVerticalRules(rgba, width, height, print.paper), height);
  const pair = equalHalves(rules, width, height);
  if (pair === undefined) return [];
  // A table's rules begin and end together; one of them can be broken near its
  // end, or run on as the page's frame, so the middle one of them all counts.
  const y0 = median(pair.flat().map((r) => r.y0))!;
  const y1 = median(pair.flat().map((r) => r.y1))!;
  const middle = (y0 + y1) / 2;
  const tables = pair.map((group): ColumnTable => {
    const at = group.map((r) => ruleX(r, middle));
    return { rules: group, columns: at.slice(1).map((x1, i) => ({ x0: at[i]!, x1 })), rows: [], slope: 0, box: { x0: at[0]!, y0, x1: at[at.length - 1]!, y1 } };
  });
  setShades(tables, print);
  const slope = slopeOf(tables, print);
  for (const table of tables) {
    table.slope = slope;
    table.rows = printedRows(table, print);
  }
  return tables.reduce((n, t) => n + t.rows.length, 0) >= MIN_ROWS && tables[0]!.rows.length > 1 ? tables : [];
}

/** A leaning rule can come as several, one below the other: those that meet
 * at one place across are one rule. */
function wholeRules(found: readonly VerticalRule[], height: number): VerticalRule[] {
  const whole: VerticalRule[] = [];
  for (const rule of found) {
    const same = whole.find((w) => {
      const meet = (Math.max(w.y0, rule.y0) + Math.min(w.y1, rule.y1)) / 2;
      return Math.abs(ruleX(w, meet) - ruleX(rule, meet)) <= SAME_RULE_PX && rule.y0 - w.y1 <= height * 0.05 && w.y0 - rule.y1 <= height * 0.05;
    });
    if (same === undefined) whole.push({ ...rule, pieces: [...rule.pieces] });
    else {
      same.pieces = [...same.pieces, ...rule.pieces].sort((p, q) => p.y0 - q.y0);
      same.y0 = Math.min(same.y0, rule.y0);
      same.y1 = Math.max(same.y1, rule.y1);
    }
  }
  return whole;
}

/** The rules of two tables with the same column widths, with a gutter between
 * them or one rule shared: the most columns that repeat. */
function equalHalves(rules: readonly VerticalRule[], width: number, height: number): [VerticalRule[], VerticalRule[]] | undefined {
  const tolerance = Math.max(4, width * SAME_WIDTH_SHARE);
  for (let n = Math.floor((rules.length - 1) / 2); n >= MIN_COLUMNS; n--) {
    for (const shared of [1, 0]) {
      for (let s = 0; s + 2 * n + 1 - shared < rules.length; s++) {
        const left = rules.slice(s, s + n + 1);
        const right = rules.slice(s + n + 1 - shared, s + 2 * n + 2 - shared);
        const y0 = Math.max(...left.map((r) => r.y0), ...right.map((r) => r.y0));
        const y1 = Math.min(...left.map((r) => r.y1), ...right.map((r) => r.y1));
        if (y1 - y0 < height * MIN_HEIGHT_SHARE) continue;
        const middle = (y0 + y1) / 2;
        const gaps = (group: VerticalRule[]) => group.slice(1).map((r, i) => ruleX(r, middle) - ruleX(group[i]!, middle));
        const a = gaps(left);
        const b = gaps(right);
        const gutter = ruleX(right[0]!, middle) - ruleX(left[n]!, middle);
        if (a.every((g, i) => Math.abs(g - b[i]!) <= tolerance) && gutter < Math.min(...a) && Math.max(...a) >= 0.35 * a.reduce((p, q) => p + q, 0)) return [left, right];
      }
    }
  }
  return undefined;
}

/** The steepest a scan's rows may fall, 1 in 50 (a bit over a degree). */
const STEEPEST = 0.02;

/** How the rows of print fall across the page: the slope along which the
 * tables' print gathers into the fewest lines. It is measured on the print,
 * not on the rules, which a form can carry at a lean of their own; the strokes
 * of a rule between groups of rows are left out for the same reason. */
function slopeOf(tables: readonly ColumnTable[], print: Print): number {
  const xs: number[] = [];
  const ys: number[] = [];
  for (const table of tables) {
    const middle = (table.box.x0 + table.box.x1) / 2;
    const long = 0.02 * (table.box.x1 - table.box.x0);
    for (let y = Math.ceil(table.box.y0); y <= table.box.y1; y++) {
      for (let c = 0; c < table.columns.length; c++) {
        const { x0, x1 } = cellBox(table, { y0: y, y1: y, merged: false }, c, 4);
        for (let x = x0, from = x0; x <= x1; x++) {
          if (x < x1 && print.value[y * print.width + x]! < print.below) continue;
          if (x - from <= long) for (let k = from; k < x; k++) xs.push(k - middle), ys.push(y);
          from = x + 1;
        }
      }
    }
  }
  const gathered = (slope: number) => {
    const lines = new Float64Array(print.height * 2);
    for (let i = 0; i < xs.length; i++) lines[Math.round(ys[i]! - slope * xs[i]!) + (print.height >> 1)]! += 1;
    return lines.reduce((sum, n) => sum + n * n, 0);
  };
  const steepest = (from: number, to: number, step: number) => {
    let best = { slope: 0, sum: gathered(0) };
    for (let slope = from; slope <= to; slope += step) {
      const sum = gathered(slope);
      if (sum > best.sum) best = { slope, sum };
    }
    return best.slope;
  };
  const near = steepest(-STEEPEST, STEEPEST, STEEPEST / 20);
  return steepest(near - STEEPEST / 20, near + STEEPEST / 20, STEEPEST / 100);
}

/** The lines of the page a table's own reach across, tilted as they are. */
function linesOf(table: ColumnTable): { from: number; to: number } {
  const reach = Math.ceil(Math.abs(table.slope) * (table.box.x1 - table.box.x0) * 0.5);
  return { from: Math.ceil(table.box.y0) + reach, to: Math.floor(table.box.y1) - reach };
}

/** How many of a table's columns hold print on a line of the page; a column
 * the line fills holds a rule, not print. */
function filledAt(table: ColumnTable, print: Print, y: number): number {
  let filled = 0;
  for (let c = 0; c < table.columns.length; c++) {
    const { dark, wide } = lineAcross(table, print, y, c, print.below);
    if (dark >= 2 && dark <= 0.6 * wide) filled += 1;
  }
  return filled;
}

/** A column's pixels on a line of the page darker than `below`: how many, of
 * how many, and the longest stroke of them (a pixel or two may be missing). */
function lineAcross(table: ColumnTable, print: Print, y: number, column: number, below: number): { dark: number; wide: number; stroke: number } {
  const { x0, x1 } = cellBox(table, { y0: y, y1: y, merged: false }, column, 4);
  let dark = 0;
  let stroke = 0;
  for (let x = x0, from = x0, last = x0 - 1; x < x1; x++) {
    if (print.value[(y + Math.round(fallAt(table, x))) * print.width + x]! >= below) continue;
    if (x - last > 3) from = x;
    dark += 1;
    last = x;
    stroke = Math.max(stroke, x - from + 1);
  }
  return { dark, wide: x1 - x0, stroke };
}

/** Whether a rule crosses a table at a line of the page, within `lean` of it: a
 * thin one is scanned grey, and can fall where the print does not. */
function ruledAt(table: ColumnTable, print: Print, y: number, lean: number, tall: number): boolean {
  const grey = (print.below + 255) / 2;
  let ruled = 0;
  for (let c = 0; c < table.columns.length; c++) {
    for (let at = y - lean; at <= y + lean; at++) {
      const { dark, wide } = lineAcross(table, print, at, c, grey);
      if (dark < 0.9 * wide || shading((line) => lineAcross(table, print, line, c, grey).stroke > 1.5 * tall, at, tall)) continue;
      ruled += 1;
      break;
    }
  }
  return ruled > table.columns.length / 2;
}

/** Whether a dark line is one of the fine lines a header's ground is shaded
 * with, not a rule: more of them stand close by on both sides of it (the
 * shading's own edge has them on one). `lined` says whether a stroke longer
 * than a letter runs along a line of the page. */
function shading(lined: (y: number) => boolean, at: number, tall: number): boolean {
  const others = (way: 1 | -1, reach: number) => {
    let lines = 0;
    let blank = false;
    for (let k = 1; k <= reach; k++) {
      const dark = lined(at + way * k);
      if (dark && blank) lines += 1;
      blank = !dark;
    }
    return lines;
  };
  return others(-1, tall / 2) > 0 && others(1, tall / 2) > 0 && (others(-1, tall) >= 3 || others(1, tall) >= 3);
}

/** A table's rows: the bands where most of its columns hold print at one
 * height, each one line of text tall. A line in the title column alone (a
 * stamp, a printed average) is no row. */
function printedRows(table: ColumnTable, print: Print, need = Math.max(3, table.columns.length - 2)): PrintedRow[] {
  const { from, to } = linesOf(table);
  const bands: { y0: number; y1: number }[] = [];
  for (let y = from; y <= to; y++) {
    if (filledAt(table, print, y) < need) continue;
    const last = bands[bands.length - 1];
    if (last && y - last.y1 <= 3) last.y1 = y;
    else bands.push({ y0: y, y1: y });
  }
  const line = median(bands.map((b) => b.y1 - b.y0 + 1).filter((h) => h >= 6));
  if (line === undefined) return [];
  const rows = bands.filter((b) => b.y1 - b.y0 + 1 >= 0.6 * line && b.y1 - b.y0 + 1 <= 1.6 * line);
  return rows.map((b, i) => {
    const above = i === 0 ? line : b.y0 - rows[i - 1]!.y1;
    const below = i === rows.length - 1 ? line : rows[i + 1]!.y0 - b.y1;
    const pad = Math.max(0, Math.floor(Math.min(0.3 * line, above / 2 - 1, below / 2 - 1)));
    return { y0: Math.max(from, b.y0 - pad), y1: b.y1 + pad, merged: false, top: b.y0, foot: b.y1 };
  });
}

/** How the cells are read: the boxes painted side by side on one line, grown
 * `scale` times, in the page's brightest channel with its paper turned white —
 * one text each. "block" reads a box of several lines. */
export type PieceReader = (boxes: readonly OcrBox[], scale: number, as: 'line' | 'block') => Promise<CellRead[]>;

/** The engine's page segmentation for a line, and for a box of several. */
export const PIECE_PSM = { line: '7', block: '6' } as const;
/** White round the painted boxes, and between them: wide enough that the
 * engine never joins two cells' print into one word. */
const PIECE_PAD = 20;
const PIECE_GAP = 40;

/** What the engine gives back of a painted canvas. */
interface PieceRead {
  text: string | null;
  confidence: number;
  blocks: readonly OcrBlockLike[] | null;
}

/** Paints a reading's boxes on `canvas` (see PieceReader), the print's middle
 * shade as black and the paper as white: on thin print in greys that alone took
 * the engine from three characters in four to more than nine in ten. What comes
 * back turns the engine's reading of it into one text for each box. */
export function paintPieces(page: CanvasImageSource, canvas: HTMLCanvasElement, boxes: readonly OcrBox[], scale: number, print: Pick<Print, 'paper' | 'black'>): (read: PieceRead) => CellRead[] {
  const height = Math.round((boxes[0]!.y1 - boxes[0]!.y0) * scale);
  const widths = boxes.map((b) => Math.round((b.x1 - b.x0) * scale));
  canvas.width = widths.reduce((sum, w) => sum + w, 0) + PIECE_GAP * (boxes.length - 1) + 2 * PIECE_PAD;
  canvas.height = height + 2 * PIECE_PAD;
  const ctx = pageContext(canvas);
  if (!ctx) throw new Error('no canvas 2d context');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  let x = PIECE_PAD;
  const slots = boxes.map((b, i) => {
    ctx.drawImage(page, b.x0, b.y0, b.x1 - b.x0, b.y1 - b.y0, x, PIECE_PAD, widths[i]!, height);
    const slot = { from: x - PIECE_GAP / 2, to: x + widths[i]! + PIECE_GAP / 2 };
    x += widths[i]! + PIECE_GAP;
    return slot;
  });
  const image = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const d = image.data;
  for (let i = 0; i < d.length; i += 4) {
    const shade = (Math.max(d[i]!, d[i + 1]!, d[i + 2]!) * 255) / print.paper;
    d[i] = d[i + 1] = d[i + 2] = Math.max(0, Math.min(255, Math.round(((shade - print.black) * 255) / (255 - print.black))));
  }
  ctx.putImageData(image, 0, 0);
  return (read) => {
    if (boxes.length === 1) return [{ text: read.text ?? '', confidence: read.confidence }];
    const words = (read.blocks ?? []).flatMap((b) => (b.paragraphs ?? []).flatMap((p) => (p.lines ?? []).flatMap((l) => l.words ?? [])));
    return slots.map(({ from, to }) => {
      // By where a word begins: the engine can stretch the end of its box over
      // the box beside it.
      const mine = words.filter((w) => w.bbox.x0 >= from && w.bbox.x0 < to);
      return { text: mine.map((w) => w.text).join(''), confidence: mine.length === 0 ? 0 : Math.min(...mine.map((w) => w.confidence)) };
    });
  };
}

/** One printed character of a short cell. */
interface Mark {
  /** Where it stands: the column, the place in the cell and the cell's length
   * (the third of a code's six). */
  place: string;
  box: OcrBox;
  /** What the cell's own readings read here, and how often. */
  own: Map<string, number>;
}

/** A short cell: every one but the title. */
interface ShortCell {
  table: number;
  row: number;
  column: number;
  /** Its print, edge to edge. */
  box: OcrBox;
  runs: Run[];
  texts: string[];
  marks: Mark[];
}

/** Print between two blank pixel columns: a character, or a few that touch. */
interface Run extends OcrBox {
  dark: number;
}

/** A gap this wide, in heights of the print, parts a cell's words — or its
 * text from a pencil tick beside it. */
const WORD_GAP = 0.6;

function runsIn(print: Print, box: OcrBox): Run[] {
  const runs: Run[] = [];
  let open: Run | undefined;
  for (let x = box.x0; x < box.x1; x++) {
    let dark = 0;
    let y0 = Infinity;
    let y1 = -Infinity;
    for (let y = box.y0; y < box.y1; y++) {
      if (print.value[y * print.width + x]! >= print.below) continue;
      dark += 1;
      y0 = Math.min(y0, y);
      y1 = Math.max(y1, y);
    }
    if (dark === 0) {
      open = undefined;
      continue;
    }
    if (open === undefined) runs.push((open = { x0: x, x1: x, y0, y1, dark: 0 }));
    open.x1 = x;
    open.y0 = Math.min(open.y0, y0);
    open.y1 = Math.max(open.y1, y1);
    open.dark += dark;
  }
  return runs;
}

/** Print parted wherever a gap is this wide, in pixels. */
function partedAt(runs: readonly Run[], gap: number): Run[][] {
  const groups: Run[][] = [];
  for (const run of runs) {
    const last = groups[groups.length - 1];
    if (last && run.x0 - last[last.length - 1]!.x1 - 1 < gap) last.push(run);
    else groups.push([run]);
  }
  return groups;
}

/** Where a row's line of print stands: the top and foot of its capitals. */
interface Line {
  y0: number;
  y1: number;
}
const tallOf = (line: Line) => line.y1 - line.y0 + 1;

/** Whether a run stands on the line as a letter or a figure does, `off` pixels
 * out at most. */
function stands(run: Run, line: Line, off = 0.25 * tallOf(line)): boolean {
  const tall = tallOf(line);
  return Math.abs(run.y0 - line.y0) <= off && Math.abs(run.y1 - line.y1) <= off && run.dark >= 0.15 * tall * Math.min(tall, run.x1 - run.x0 + 1);
}

/** The words of a cell that stand on the row's line: those with a character of
 * full height on it. A speck or a rule's edge does not. */
function standing(runs: readonly Run[], line: Line, off?: number): Run[] {
  return partedAt(runs, WORD_GAP * tallOf(line)).filter((word) => word.some((r) => stands(r, line, off))).flat();
}

/** A mark this far from a short cell's print, in heights of the print, is no
 * part of it: a tick beside a grade can stand as tall and as dark… */
const BESIDE = 1.5;
/** …and one this far is a part of it if a character stands there, or a sign: no
 * wider than the print is tall, and inside the line (a tick rises over it). */
const APART = 0.35;

/** A short cell's print: what stands in it, a tick beside it left out. */
function shortPrint(runs: readonly Run[], line: Line): Run[] {
  const tall = tallOf(line);
  const inside = (group: readonly Run[]) =>
    group[group.length - 1]!.x1 - group[0]!.x0 < tall && group.every((r) => r.y0 >= line.y0 - 0.1 * tall && r.y1 <= line.y1 + 0.1 * tall);
  const text = partedAt(standing(runs, line), APART * tall).filter((group) => group.some((r) => stands(r, line)) || inside(group));
  const dark = (group: readonly Run[]) => group.reduce((sum, r) => sum + r.dark, 0);
  return partedAt(text.flat(), BESIDE * tall).sort((a, b) => dark(b) - dark(a))[0] ?? [];
}

/** A run wider than this, in heights of the print, is characters that touch. */
const TOUCHING = 1.15;

/** A cell's characters: its runs, the widest cut where it is thinnest while
 * there are fewer than `goal`, the closest two joined while there are more. */
function characters(print: Print, runs: readonly Run[], goal: number): OcrBox[] {
  const parts: OcrBox[] = runs.map(({ x0, x1, y0, y1 }) => ({ x0, x1, y0, y1 }));
  const wide = (p: OcrBox) => p.x1 - p.x0 + 1;
  while (parts.length > goal && parts.length > 1) {
    let k = 1;
    for (let i = 2; i < parts.length; i++) if (parts[i]!.x0 - parts[i - 1]!.x1 < parts[k]!.x0 - parts[k - 1]!.x1) k = i;
    const [a, b] = [parts[k - 1]!, parts[k]!];
    parts.splice(k - 1, 2, { x0: a.x0, x1: b.x1, y0: Math.min(a.y0, b.y0), y1: Math.max(a.y1, b.y1) });
  }
  while (parts.length < goal) {
    let k = 0;
    parts.forEach((p, i) => {
      if (wide(p) > wide(parts[k]!)) k = i;
    });
    const p = parts[k]!;
    const w = wide(p);
    if (w < 4) break;
    let cut = p.x0 + (w >> 1);
    let least = Infinity;
    for (let x = p.x0 + Math.round(0.3 * w); x <= p.x0 + Math.round(0.7 * w); x++) {
      let ink = 0;
      for (let y = p.y0; y <= p.y1; y++) ink += Math.max(0, 255 - print.value[y * print.width + x]!);
      if (ink < least) {
        least = ink;
        cut = x;
      }
    }
    parts.splice(k, 1, trimmed(print, { ...p, x1: cut - 1 }), trimmed(print, { ...p, x0: cut + 1 }));
  }
  return parts;
}

/** A column holds one length throughout, a code or a date, when this share of
 * its cells' readings do. */
const UNIFORM = 0.75;

/** How many characters each cell holds: as many as its column's do throughout,
 * unless every reading of it and its width say otherwise; else as many as its
 * print is wide for, where a reading of it says so too, or as most of its
 * readings gave. `uniform` false (figures of several lengths
 * in one column): no cell takes its column's. */
function lengthsOf(cells: readonly ShortCell[], tall: number, usual: number, uniform = true): (number | undefined)[] {
  const lengths = (c: ShortCell) => c.texts.filter((t) => t !== '').map((t) => t.length);
  const inColumn = new Map<number, number[]>();
  for (const c of cells) inColumn.set(c.column, [...(inColumn.get(c.column) ?? []), ...lengths(c)]);
  return cells.map((c) => {
    const own = lengths(c);
    const all = inColumn.get(c.column)!;
    const throughout = commonest(all);
    const wide = c.runs.reduce((n, r) => n + charactersIn(r, tall, usual), 0);
    const another = own.length > 0 && own.every((n) => n === wide);
    if (uniform && throughout !== undefined && throughout.count >= UNIFORM * all.length && !another) return throughout.value;
    return own.includes(wide) ? wide : commonest(own)?.value;
  });
}

/** How many characters a run is wide enough for. */
function charactersIn(run: OcrBox, tall: number, usual: number): number {
  const wide = run.x1 - run.x0 + 1;
  return wide <= TOUCHING * tall ? 1 : Math.max(2, Math.round(wide / usual));
}

function trimmed(print: Print, box: OcrBox): OcrBox {
  const inked = (y: number) => {
    for (let x = box.x0; x <= box.x1; x++) if (print.value[y * print.width + x]! < print.below) return true;
    return false;
  };
  let { y0, y1 } = box;
  while (y0 < y1 && !inked(y0)) y0 += 1;
  while (y1 > y0 && !inked(y1)) y1 -= 1;
  return { ...box, y0, y1 };
}

/** The most frequent of a list, and how often; the first of equals. */
function commonest<T>(values: Iterable<T>): { value: T; count: number } | undefined {
  const counts = new Map<T, number>();
  for (const v of values) counts.set(v, (counts.get(v) ?? 0) + 1);
  let best: { value: T; count: number } | undefined;
  for (const [value, count] of counts) if (best === undefined || count > best.count) best = { value, count };
  return best;
}

/** A character's picture: how dark its own box is, in a window as wide as the
 * print is tall and a fifth taller, on the page's own pixels (resampled, a 5, a
 * 6 and an 8 blurred into each other). Its mean is taken off and its length is
 * 1, so two pictures multiplied give how alike they are: 1 for the same. */
function picture(print: Print, box: OcrBox, tall: number, dx: number, dy: number): Float32Array {
  const w = Math.round(tall);
  const h = Math.round(1.2 * tall);
  const x0 = Math.round((box.x0 + box.x1) / 2) - (w >> 1) + dx;
  const y0 = Math.round((box.y0 + box.y1) / 2) - (h >> 1) + dy;
  const out = new Float32Array(w * h);
  for (let j = 0, k = 0; j < h; j++) {
    for (let i = 0; i < w; i++, k++) {
      const x = x0 + i;
      const y = y0 + j;
      // The characters beside it stay out of its picture.
      if (x < box.x0 - 1 || x > box.x1 + 1 || x < 0 || y < 0 || x >= print.width || y >= print.height) continue;
      out[k] = Math.max(0, 230 - print.value[y * print.width + x]!);
    }
  }
  return normal(out);
}

function normal(picture: Float32Array): Float32Array {
  const mean = picture.reduce((sum, v) => sum + v, 0) / picture.length;
  const length = Math.sqrt(picture.reduce((sum, v) => sum + (v - mean) * (v - mean), 0)) || 1;
  return picture.map((v) => (v - mean) / length);
}

function likeness(a: Float32Array, b: Float32Array): number {
  let sum = 0;
  for (let k = 0; k < a.length; k++) sum += a[k]! * b[k]!;
  return sum;
}

/** Each character is held against another at nine placements, a pixel either
 * way; at the fifth it stands as printed. */
const PLACEMENTS = [-1, 0, 1].flatMap((dx) => [-1, 0, 1].map((dy) => [dx, dy] as const));
const AS_PRINTED = 4;

/** The placement at which a character is most like a picture, and how like. */
function closest(placed: readonly Float32Array[], picture: Float32Array): { at: number; near: number } {
  let best = { at: AS_PRINTED, near: -1 };
  placed.forEach((p, at) => {
    const near = likeness(p, picture);
    if (near > best.near) best = { at, near };
  });
  return best;
}

/** How alike the characters of two groups must be, on average, to be one
 * shape. */
const ALIKE = 0.74;

/** Characters joined into groups of look-alikes, the closest two first. */
function lookAlikes(placed: readonly (readonly Float32Array[])[]): number[][] {
  const near = placed.map(() => new Float32Array(placed.length));
  for (let i = 0; i < placed.length; i++) {
    for (let j = i + 1; j < placed.length; j++) near[i]![j] = near[j]![i] = closest(placed[i]!, placed[j]![AS_PRINTED]!).near;
  }
  const groups: (number[] | undefined)[] = placed.map((_, i) => [i]);
  for (;;) {
    let [a, b, best] = [-1, -1, ALIKE];
    for (let i = 0; i < groups.length; i++) {
      if (groups[i] === undefined) continue;
      for (let j = i + 1; j < groups.length; j++) if (groups[j] !== undefined && near[i]![j]! >= best) [a, b, best] = [i, j, near[i]![j]!];
    }
    if (a < 0) return groups.filter((g): g is number[] => g !== undefined);
    const [p, q] = [groups[a]!, groups[b]!];
    for (let k = 0; k < groups.length; k++) {
      if (groups[k] !== undefined && k !== a && k !== b) near[a]![k] = near[k]![a] = (near[a]![k]! * p.length + near[b]![k]! * q.length) / (p.length + q.length);
    }
    groups[a] = [...p, ...q];
    groups[b] = undefined;
  }
}

type Kind = 'letter' | 'figure' | 'sign';
const kindOf = (c: string): Kind => (/[A-Z]/.test(c) ? 'letter' : /\d/.test(c) ? 'figure' : 'sign');

/** The texts of a set of readings that are of one kind. */
const ofKind = (votes: ReadonlyMap<string, number>, kind: Kind | undefined) => new Map([...votes].filter(([text]) => kind === undefined || kindOf(text) === kind));
const mostOf = (votes: ReadonlyMap<string, number>): string | undefined => [...votes].sort((a, b) => b[1] - a[1])[0]?.[0];

/** What each character is taken for at first, and the kind of character its
 * place holds: a column prints one kind at one place (a code's first two are
 * letters, the rest figures). A character is what its own readings gave of that
 * kind, else what its look-alikes were read as. */
function firstTexts(marks: readonly Mark[], placed: readonly (readonly Float32Array[])[]): { text: string; kind: Kind | undefined }[] {
  // The engine errs one way at one place (a 6 after letters as a G), so a shape
  // is asked place by place: one vote for each, half for a lone character's.
  const readAs = new Array<Map<string, number>>(marks.length);
  for (const group of lookAlikes(placed)) {
    const votes = new Map<string, number>();
    for (const place of new Set(group.map((i) => marks[i]!.place))) {
      const here = group.filter((i) => marks[i]!.place === place);
      const all = here.reduce((sum, i) => sum + [...marks[i]!.own.values()].reduce((a, n) => a + n, 0), 0);
      for (const i of here) for (const [text, n] of marks[i]!.own) votes.set(text, (votes.get(text) ?? 0) + (Math.min(2, here.length) / 2) * (n / all));
    }
    for (const i of group) readAs[i] = votes;
  }
  const kinds = new Map<string, Kind | undefined>();
  for (const place of new Set(marks.map((m) => m.place))) {
    const here = marks.flatMap((m, i) => (m.place === place && readAs[i]!.size > 0 ? [kindOf(mostOf(readAs[i]!)!)] : []));
    const kind = commonest(here);
    kinds.set(place, kind !== undefined && here.length >= 4 && kind.count >= 0.7 * here.length ? kind.value : undefined);
  }
  return marks.map((m, i) => {
    const kind = kinds.get(m.place);
    return { kind, text: mostOf(ofKind(m.own, kind)) ?? mostOf(ofKind(readAs[i]!, kind)) ?? mostOf(m.own) ?? mostOf(readAs[i]!) ?? '' };
  });
}

/** What a character's own readings count for beside its shape: this much of a
 * likeness when all of them agree. */
const OWN_READINGS = 0.03;
/** …and what its place holds, on a page with a few there: this much when all
 * the others are taken for one text (a table's codes can all begin "LN6"). */
const ITS_PLACE = 0.05;
const A_FEW = 5;
/** A text that a character was read as, and at most two others on the page are
 * taken for, may have no true picture there: it counts for the usual likeness
 * less a tenth, at least. */
const LONE = 0.9;
const RARE = 2;
/** How often the pictures are made again from what the characters are taken
 * for; most pages stand still sooner. */
const ROUNDS = 6;
/** A character is sure when its text is this much ahead of the next. */
const LEAD = 0.05;

/** What each character is, by its shape. A page prints a letter or a figure
 * many times in one typeface, so the mean of all the characters taken for a 6
 * is a clean 6, whatever blurred one of them. Each character takes the text
 * whose mean picture it is most like — its own readings and its place tip a near
 * tie — and the means are made again. It is sure where its own readings gave
 * that text too and no other comes near. */
function byShape(marks: readonly Mark[], print: Print, tall: number): { text: string; sure: boolean }[] {
  const placed = marks.map((m) => PLACEMENTS.map(([dx, dy]) => picture(print, m.box, tall, dx, dy)));
  const first = firstTexts(marks, placed);
  let texts = first.map((f) => f.text);
  const at = marks.map(() => AS_PRINTED);
  const ahead = marks.map(() => 0);
  for (let round = 0; round < ROUNDS; round++) {
    const members = new Map<string, number[]>();
    texts.forEach((text, i) => {
      if (text !== '') members.set(text, [...(members.get(text) ?? []), i]);
    });
    const sums = new Map<string, Float32Array>();
    for (const [text, list] of members) {
      // Twice: the first mean settles where each of them stands best.
      for (let pass = 0; pass < 2; pass++) {
        const sum = new Float32Array(placed[0]![0]!.length);
        for (const i of list) placed[i]![at[i]!]!.forEach((v, k) => (sum[k]! += v));
        sums.set(text, sum);
        const mean = normal(sum);
        for (const i of list) at[i] = closest(placed[i]!, mean).at;
      }
    }
    const means = new Map([...sums].map(([text, sum]) => [text, normal(sum)]));
    // A character is held against the others taken for a text, itself left out.
    const others = (i: number, text: string) => (members.get(text)?.length ?? 0) - (texts[i] === text ? 1 : 0);
    const nearTo = (i: number, text: string): number | undefined => {
      if (others(i, text) === 0) return undefined;
      if (texts[i] !== text) return closest(placed[i]!, means.get(text)!).near;
      const own = placed[i]![at[i]!]!;
      return closest(placed[i]!, normal(sums.get(text)!.map((v, k) => v - own[k]!))).near;
    };
    const usual = median(marks.flatMap((_, i) => (texts[i] === '' ? [] : [nearTo(i, texts[i]!)])).filter((near) => near !== undefined)) ?? 0.8;
    const held = new Map<string, Map<string, number>>();
    marks.forEach((m, i) => {
      const here = held.get(m.place) ?? new Map<string, number>();
      held.set(m.place, here.set(texts[i]!, (here.get(texts[i]!) ?? 0) + 1));
    });
    const placeShare = (i: number, text: string): number => {
      const here = held.get(marks[i]!.place)!;
      const all = [...here.values()].reduce((sum, n) => sum + n, 0);
      return all < A_FEW ? 0 : ((here.get(text) ?? 0) - (texts[i] === text ? 1 : 0)) / (all - 1);
    };
    const next = marks.map((m, i) => {
      const ranked = [...ofKind(new Map([...members.keys(), ...m.own.keys()].map((text) => [text, m.own.get(text) ?? 0])), first[i]!.kind)]
        .map(([text, n]) => {
          const least = others(i, text) === 0 || (n > 0 && others(i, text) <= RARE) ? LONE * usual : -1;
          return { text, near: Math.max(least, nearTo(i, text) ?? -1) + (OWN_READINGS * n) / ROW_HEIGHTS.length + ITS_PLACE * placeShare(i, text) };
        })
        .sort((a, b) => b.near - a.near);
      ahead[i] = ranked.length > 1 ? ranked[0]!.near - ranked[1]!.near : 1;
      return ranked[0]?.text ?? texts[i]!;
    });
    const still = next.every((text, i) => text === texts[i]);
    texts = next;
    if (still) break;
  }
  return marks.map((m, i) => ({ text: texts[i]!, sure: mostOf(m.own) === texts[i] && ahead[i]! >= LEAD }));
}

/** The heights, in pixels, the print is grown to for the engine: a row's
 * short cells side by side on one line (on a line, a lone figure is read by
 * the size of its neighbours), … */
const ROW_HEIGHTS = [23, 29, 36, 43] as const;
/** …and a title or a header cell. */
const TITLE_HEIGHTS = [18, 29, 23] as const;

/** A title's closing strokes are its number ("POTTERY |", "POTTERY [I"); a
 * lone point after it is a speck. */
function titleText(raw: string): string {
  return cellText(raw.replace(/\s+[.,'-]\s*$/, '').replace(/ [|Il1[\](]{1,3}\s*$/, (m) => ' ' + 'I'.repeat(m.trim().length)));
}

/** One text out of several readings of a cell: the one most of them give, of
 * equals the surest; its row is flagged unless two give it. `same` says which
 * texts count as one. */
function agreed(reads: readonly CellRead[], same = (text: string) => text): CellRead {
  const groups = new Map<string, CellRead[]>();
  for (const read of reads) if (read.text !== '') groups.set(same(read.text), [...(groups.get(same(read.text)) ?? []), read]);
  const surest = (group: readonly CellRead[]) => Math.max(...group.map((r) => r.confidence));
  const most = [...groups.values()].sort((a, b) => b.length - a.length || surest(b) - surest(a))[0];
  if (most === undefined) return { text: '', confidence: 0 };
  return { text: commonest(most.map((r) => r.text))!.value, confidence: most.length >= 2 ? surest(most) : Math.min(surest(most), UNSURE) };
}

/** The confidence of a cell whose readings do not settle it: under the
 * parser's flag floor. */
const UNSURE = 60;
/** …and of a short cell whose characters all were read as they stand. */
const SURE = 90;

/** A table's rows of courses with the print and the readings of their short
 * cells, and the header over them, if it has one. */
interface ReadRows {
  titleColumn: number;
  rows: { row: PrintedRow; cells: ShortCell[] }[];
  header?: { row: PrintedRow; reads: CellRead[][] };
}

/** The tables read: their header cells, their titles, and every short cell
 * character by character (the note at the top). */
export async function readColumnTables(tables: readonly ColumnTable[], print: Print, read: PieceReader, onCell?: (done: number, total: number) => void): Promise<GridReading[]> {
  const total = tables.reduce((n, t) => n + 2 * t.rows.length, 0);
  let done = 0;
  const step = () => onCell?.(++done, total);
  const tall = heightOf(tables);
  const found: ReadRows[] = [];
  for (const [t, table] of tables.entries()) found.push(await readRows(table, t, print, tall, read, step));
  // Two equal tables print one header twice: what most readings of both give.
  // (A word space can be lost: "YEAROF PASSING".)
  const headings = tables[0]!.columns.map((_, c) => agreed(found.flatMap((f) => f.header?.reads[c] ?? []), (text) => text.replace(/ /g, '')));
  const readings: GridReading[] = [];
  for (const [t, { titleColumn, rows, header }] of found.entries()) {
    const table: ColumnTable = { ...tables[t]!, rows: [...(header ? [header.row] : []), ...rows.map((r) => r.row)] };
    const reading: GridReading = { table, titleColumn, titleLines: [], cells: table.rows.map(() => table.columns.map(() => undefined)), headings: table.rows.map(() => undefined) };
    for (const [r, row] of table.rows.entries()) {
      const y = (row.y0 + row.y1) / 2;
      if (row === header?.row) {
        reading.titleLines.push({ ...headings[titleColumn]!, y });
        reading.cells[r] = headings.map((c, i) => (i === titleColumn ? undefined : c));
        continue;
      }
      const title = titleBox(table, r, titleColumn, print);
      if (title !== undefined) {
        const reads: CellRead[] = [];
        for (const height of TITLE_HEIGHTS) {
          const [one] = await read([title], height / tall, title.y1 - title.y0 > 1.8 * (row.y1 - row.y0) ? 'block' : 'line');
          reads.push({ text: titleText(one!.text), confidence: one!.confidence });
        }
        reading.titleLines.push({ ...agreed(reads), y });
      }
      step();
      for (const cell of rows[r - (header ? 1 : 0)]!.cells) cell.row = r;
    }
    readings.push(reading);
  }
  for (const cell of settled(found.flatMap((f) => f.rows.flatMap((r) => r.cells)), print, tall)) readings[cell.table]!.cells[cell.row]![cell.column] = cell.read;
  return readings;
}

async function readRows(table: ColumnTable, t: number, print: Print, tall: number, read: PieceReader, step: () => void): Promise<ReadRows> {
  const titleColumn = titleColumnOf(table);
  const rows: ReadRows['rows'] = [];
  // The rows over the first one with figures in it are its header's lines.
  let first = 0;
  for (const row of table.rows) {
    const cells: ShortCell[] = [];
    for (let c = 0; c < table.columns.length; c++) {
      if (c === titleColumn) continue;
      const cell = cellAt(table, row, c, 3);
      const runs = shortPrint(runsIn(print, cell), lineIn(cell, row));
      if (runs.length > 0) cells.push({ table: t, row: 0, column: c, box: { ...cell, x0: runs[0]!.x0 - 3, x1: runs[runs.length - 1]!.x1 + 4 }, runs, texts: [], marks: [] });
    }
    if (cells.length > 0) {
      for (const height of ROW_HEIGHTS) {
        const texts = await read(cells.map((c) => c.box), height / tall, 'line');
        cells.forEach((c, i) => c.texts.push(texts[i]!.text.toUpperCase().replace(/[^A-Z0-9+./-]/g, '')));
      }
    }
    step();
    const all = cells.flatMap((c) => c.texts).join('');
    if (rows.length > 0 || all.replace(/\D/g, '').length >= FIGURES * Math.max(1, all.length)) rows.push({ row, cells });
    else first += 1;
  }
  const over = headerRow(table, table.rows[first]?.y0 ?? table.box.y1, tall, print);
  const reads = over && (await headerReads(table, over, print, tall, read));
  return { titleColumn, rows, ...(over && reads && { header: { row: over, reads } }) };
}

/** A row of a course is this much figures, at least, its title aside: its
 * semester, code, credits and date. A header's row holds none. */
const FIGURES = 0.25;

/** A course code, read without its space: letters and figures, not a month and
 * its year. */
const CODE_RE = /^(?=.*[A-Z])(?=.*\d)(?!(?:JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC)[A-Z]*[ .-]?\d{2,4}$)[A-Z\d][A-Z\d .-]{3,9}$/;

/** Whether the tables hold courses, as read: a code on most rows, the header
 * aside. The page's own reading stands otherwise. Their confidences are not
 * compared, as a ruled grid's are: the page reading takes the column rules for
 * letters, sure of each, and a clear one still strings a row across both
 * tables. */
export function readsCourses(readings: readonly GridReading[]): boolean {
  const rows = readings.flatMap((r) => r.cells).map((cells) => cells.map((c) => c?.text ?? ''));
  const coded = rows.filter((cells) => cells.some((c) => CODE_RE.test(c))).length;
  return coded >= MIN_ROWS && coded >= (2 / 3) * (rows.length - readings.length);
}

/** How tall the tables' print is: their rows' lines, the header's apart. */
function heightOf(tables: readonly ColumnTable[]): number {
  return median(tables.flatMap((t) => t.rows.map((r) => r.foot - r.top + 1))) ?? 18;
}

/** Where a row's line of print stands in one of its cells. */
function lineIn(cell: OcrBox, row: PrintedRow): Line {
  return { y0: cell.y0 + row.top - row.y0, y1: cell.y0 + row.foot - row.y0 };
}

/** The header of a table: what is printed next over its first row of a course
 * (`until`), some of its cells on two lines or three. A rule parts it from
 * what stands over it, or blank paper a line high. */
function headerRow(table: ColumnTable, until: number, tall: number, print: Print): PrintedRow | undefined {
  const lean = Math.ceil(tall / 4);
  let found: { y0: number; y1: number } | undefined;
  for (let y = until - 1; y >= linesOf(table).from; y--) {
    const whole = found !== undefined && found.y1 - found.y0 >= 0.6 * tall;
    if (ruledAt(table, print, y, lean, tall) || (found !== undefined && found.y0 - y > tall)) {
      if (whole) break;
      found = undefined;
    } else if (filledAt(table, print, y) > 0) found = { y0: y, y1: found?.y1 ?? y };
  }
  return found && { y0: found.y0 - 3, y1: Math.min(found.y1 + 4, until), merged: false, top: found.y0, foot: found.y1 };
}

/** The readings of each of a header's cells — most of them words — a cell
 * printed on two lines whole; undefined for print that is no header. Each cell
 * is drawn in to its letters: a wide one's shading reads as words. */
async function headerReads(table: ColumnTable, row: PrintedRow, print: Print, tall: number, read: PieceReader): Promise<CellRead[][] | undefined> {
  const cells: CellRead[][] = [];
  for (let c = 0; c < table.columns.length; c++) {
    const cell = cellAt(table, row, c, 3);
    const letters = runsIn(print, cell).filter((r) => r.y1 - r.y0 + 1 >= 0.5 * tall);
    if (letters.length > 0) {
      cell.x0 = Math.max(cell.x0, letters[0]!.x0 - 6);
      cell.x1 = Math.min(cell.x1, letters[letters.length - 1]!.x1 + 7);
    }
    const reads: CellRead[] = [];
    for (const height of TITLE_HEIGHTS) {
      const [one] = await read([cell], height / tall, 'block');
      reads.push({ text: one!.text.split('\n').map((l) => cellText(l.replace(/[^\w\s().&/#-]|_/g, ' '))).filter((l) => /\w/.test(l)).join(' '), confidence: one!.confidence });
    }
    cells.push(reads);
  }
  return cells.filter((reads) => /[A-Za-z]{3}/.test(agreed(reads).text)).length >= 0.6 * cells.length ? cells : undefined;
}

/** A row's title, drawn in to its print, with the lines under it that no row
 * prints beside; undefined where the cell is blank. */
function titleBox(table: ColumnTable, r: number, column: number, print: Print): OcrBox | undefined {
  const row = table.rows[r]!;
  const tall = row.foot - row.top + 1;
  const cell = cellAt(table, row, column, 3);
  const lean = Math.round((Math.abs(table.slope) * (cell.x1 - cell.x0)) / 2);
  const words = standing(runsIn(print, cell), lineIn(cell, row), 0.25 * tall + lean);
  if (words.length === 0) return undefined;
  const box = { x0: Math.max(cell.x0, words[0]!.x0 - 4), x1: Math.min(cell.x1, words[words.length - 1]!.x1 + 5), y0: cell.y0 - lean, y1: cell.y1 + lean };
  const next = table.rows[r + 1];
  const end = Math.min(next === undefined ? Math.floor(table.box.y1) : cell.y0 + next.y0 - row.y0, print.height);
  let last = lineIn(cell, row).y1;
  let under: OcrBox | undefined;
  for (let y = cell.y1 + lean; y <= end && y - (under?.y1 ?? last) <= 1.6 * tall; y++) {
    const dark: number[] = [];
    if (y < end) for (let x = cell.x0; x < cell.x1; x++) if (print.value[y * print.width + x]! < print.below) dark.push(x);
    if (dark.length > 0.6 * (cell.x1 - cell.x0)) break; // a rule
    if (dark.length >= 2) {
      under ??= { x0: dark[0]!, x1: dark[0]!, y0: y, y1: y };
      under = { x0: Math.min(under.x0, dark[0]!), x1: Math.max(under.x1, dark[dark.length - 1]!), y0: under.y0, y1: y };
    } else if (under !== undefined && y - under.y1 > 2) {
      if (under.y1 - under.y0 + 1 >= 0.6 * tall) {
        last = under.y1;
        box.y1 = last + 4;
        box.x0 = Math.max(cell.x0, Math.min(box.x0, under.x0 - 4));
        box.x1 = Math.min(cell.x1, Math.max(box.x1, under.x1 + 5));
      }
      under = undefined;
    }
  }
  return box;
}

/** A column prints one length when this share of its cells do. */
const MOSTLY = 0.8;

/** Every short cell's text, its characters found and each settled by its
 * shape (`byShape`). */
function settled(cells: readonly ShortCell[], print: Print, tall: number, uniform = true): (ShortCell & { read: CellRead })[] {
  const usual = median(cells.flatMap((c) => c.runs.map((r) => r.x1 - r.x0 + 1)).filter((w) => w >= 0.5 * tall && w <= TOUCHING * tall)) ?? tall;
  const lengths = lengthsOf(cells, tall, usual, uniform);
  for (const [c, cell] of cells.entries()) {
    const boxes = characters(print, cell.runs, lengths[c] ?? cell.runs.length);
    cell.marks = boxes.map((box, place) => {
      const own = new Map<string, number>();
      for (const x of cell.texts) if (x.length === boxes.length) own.set(x[place]!, (own.get(x[place]!) ?? 0) + 1);
      return { place: `${cell.column} ${place} ${boxes.length}`, box, own };
    });
  }
  const chosen = byShape(cells.flatMap((c) => c.marks), print, tall);
  // Where a column prints one length throughout (a code, a date), a cell of
  // another is print that touches its neighbour, or that the scan broke.
  const inColumn = new Map<number, number[]>();
  for (const c of cells) inColumn.set(c.column, [...(inColumn.get(c.column) ?? []), c.marks.length]);
  const odd = (cell: ShortCell) => {
    const all = inColumn.get(cell.column)!;
    const usually = commonest(all)!;
    return uniform && usually.count >= MOSTLY * all.length && cell.marks.length !== usually.value;
  };
  let k = 0;
  return cells.map((cell) => {
    const mine = cell.marks.map(() => chosen[k++]!);
    const text = mine.map((c) => c.text).join('');
    return { ...cell, read: { text, confidence: mine.every((c) => c.sure) && !odd(cell) ? SURE : UNSURE } };
  });
}

// ---------------------------------------------------------------------------
// Two tables side by side whose columns only their header boxes rule (a
// scanned record, its course names printed in Chinese and then in English:
// transcript sweep 2026-12-31). A rule stands above and below each term's
// heading, none under a row and none between the columns under the header.
// The columns are the header's dividers carried down, the rows the bands of
// print, and each value is read from its own cell.
// ---------------------------------------------------------------------------

export interface HeadedTable extends ColumnTable {
  /** The header box, between the frame's top and the first rule. */
  header: PrintedRow;
  /** The one-line boxes between two rules that hold no course (a term's). */
  headings: PrintedRow[];
  /** The rules across the table, at its middle. */
  across: { y0: number; y1: number }[];
}

/** Halves of a frame this much apart in width are still the same table. */
const SAME_HALF_SHARE = 0.01;
/** A frame's rules run down this share of the page at least. */
const FRAME_SHARE = 0.4;

/** The two halves of such a frame, left then right, or none. */
export function headedTables(rgba: ArrayLike<number>, width: number, height: number, print = printOf(rgba, width, height)): HeadedTable[] {
  // A faded copy's thin rules are paler than a ruled grid's: a second look.
  const found = framedHalves(rgba, width, height, print, print.paper);
  return found.length > 0 ? found : framedHalves(rgba, width, height, print, print.paper * 1.3);
}

function framedHalves(rgba: ArrayLike<number>, width: number, height: number, print: Print, paper: number): HeadedTable[] {
  const rules = wholeRules(longVerticalRules(rgba, width, height, paper), height).filter((r) => {
    const x = ruleX(r, (r.y0 + r.y1) / 2);
    return r.y1 - r.y0 >= FRAME_SHARE * height && x > 0.01 * width && x < 0.99 * width;
  });
  for (let i = 0; i + 2 < rules.length; i++) {
    const [a, b, c] = [rules[i]!, rules[i + 1]!, rules[i + 2]!];
    const y0 = Math.max(a.y0, b.y0, c.y0);
    if (Math.min(a.y1, b.y1, c.y1) - y0 < FRAME_SHARE * height) continue;
    // The second of the three rules' ends: one broken low on the page (a
    // crease) does not cut both tables short.
    const y1 = [a.y1, b.y1, c.y1].sort((p, q) => p - q)[1]!;
    const middle = (y0 + y1) / 2;
    const [xa, xb, xc] = [a, b, c].map((r) => ruleX(r, middle)) as [number, number, number];
    if (Math.abs(xb - xa - (xc - xb)) > SAME_HALF_SHARE * width || xb - xa < 0.25 * width) continue;
    const halves = ([[a, b, xa, xb], [b, c, xb, xc]] as const).map(([l, r, x0, x1]): ColumnTable => ({ rules: [l, r], columns: [{ x0, x1 }], rows: [], slope: 0, box: { x0, y0: Math.min(a.y0, b.y0, c.y0), x1, y1 } }));
    setShades(halves, print);
    const slope = ruleSlope(print, xa, xc, y0, y1);
    const tables = halves.map((h) => headedTable({ ...h, slope }, print));
    const [left, right] = tables;
    if (left === undefined || right === undefined) continue;
    const places = (t: HeadedTable) => t.rules.map((r) => ruleX(r, (t.header.y0 + t.header.y1) / 2) - ruleX(t.rules[0]!, (t.header.y0 + t.header.y1) / 2));
    const [p, q] = [places(left), places(right)];
    if (p.length !== q.length || p.some((v, k) => Math.abs(v - q[k]!) > SAME_HALF_SHARE * width)) continue;
    if (left.rows.length + right.rows.length < MIN_ROWS) continue;
    return [left, right];
  }
  return [];
}

/** The lean of a frame's horizontal rules: the slope along which the long
 * strokes inside it gather into the fewest lines (`slopeOf` leaves rules out,
 * and a lean that measures the print can miss the rules' own). */
function ruleSlope(print: Print, x0: number, x1: number, y0: number, y1: number): number {
  const xs: number[] = [];
  const ys: number[] = [];
  for (let y = Math.max(0, Math.floor(y0) - 10); y <= Math.min(print.height - 1, Math.ceil(y1) + 10); y++) {
    let from = Math.ceil(x0);
    for (let x = from; x <= x1; x++) {
      if (x < x1 && print.value[y * print.width + x]! < print.below) continue;
      // Every fourth pixel places a stroke as well as all of them do.
      if (x - from >= 40) for (let k = from; k < x; k += 4) xs.push(k - (x0 + x1) / 2), ys.push(y);
      from = x + 1;
    }
  }
  const gathered = (slope: number) => {
    const bins = new Float64Array(print.height * 2);
    for (let i = 0; i < xs.length; i++) bins[Math.round(ys[i]! - slope * xs[i]!) + (print.height >> 1)]! += 1;
    return bins.reduce((sum, n) => sum + n * n, 0);
  };
  let best = { slope: 0, sum: gathered(0) };
  for (let k = -100; k <= 100; k++) {
    const slope = (k * STEEPEST) / 100;
    const sum = gathered(slope);
    if (sum > best.sum) best = { slope, sum };
  }
  return best.slope;
}

/** One half: its horizontal rules, the header box between the first two, the
 * dividers in it, and below them the rows and the headings. */
function headedTable(half: ColumnTable, print: Print): HeadedTable | undefined {
  const [left, right] = half.rules as [VerticalRule, VerticalRule];
  const { y0, y1 } = half.box;
  const grey = (print.below + 255) / 2;
  const lines: { y0: number; y1: number }[] = [];
  for (let y = Math.max(8, Math.floor(y0) - 10); y <= Math.min(print.height - 9, Math.ceil(y1) + 10); y++) {
    const { dark, wide } = lineAcross(half, print, y, 0, grey);
    // Not quite whole: a rule washed out for a stretch still parts a term.
    if (dark < 0.8 * wide) continue;
    const last = lines[lines.length - 1];
    if (last && y - last.y1 <= 2) last.y1 = y;
    else lines.push({ y0: y, y1: y });
  }
  const [top, under] = lines;
  if (top === undefined || under === undefined) return undefined;
  const boxHeight = under.y0 - top.y1 - 1;
  if (boxHeight < 20 || boxHeight > 0.06 * print.height) return undefined;
  // The header's dividers: thin strokes down (almost) all of its box.
  const found: { x0: number; x1: number }[] = [];
  const headerY = (top.y1 + under.y0) / 2;
  // Inside the frame's two rules where the header stands, which a leaning
  // page puts elsewhere than where they stand at the table's middle.
  for (let x = Math.round(ruleX(left, headerY)) + 12; x <= Math.round(ruleX(right, headerY)) - 12; x++) {
    let ink = 0;
    let of = 0;
    for (let y = top.y1 + 2; y <= under.y0 - 2; y++, of++) {
      const at = (y + Math.round(fallAt(half, x))) * print.width + x;
      if (print.value[at]! < grey || print.value[at - 1]! < grey || print.value[at + 1]! < grey) ink++;
    }
    if (ink < 0.95 * of) continue;
    const last = found[found.length - 1];
    if (last && x - last.x1 <= 2) last.x1 = x;
    else found.push({ x0: x, x1: x });
  }
  if (found.length < 3 || found.length > 7 || found.some((d) => d.x1 - d.x0 > 6)) return undefined;
  // A divider carried down the table, following the frame's own lean.
  const carried = (x: number): VerticalRule => {
    const pieces: VerticalRule['pieces'] = [];
    for (let y = top.y0; y <= y1; y += 40) pieces.push({ x: Math.round(x + ruleX(left, y + 20) - ruleX(left, headerY)), y0: y, y1: Math.min(y + 39, Math.ceil(y1)) });
    return { pieces, y0: top.y0, y1 };
  };
  const rules = [left, ...found.map((d) => carried((d.x0 + d.x1) / 2)), right];
  const middle = (under.y1 + y1) / 2;
  const xs = rules.map((r) => ruleX(r, middle));
  const table: HeadedTable = {
    rules,
    columns: xs.slice(1).map((x1, i) => ({ x0: xs[i]!, x1 })),
    rows: [],
    slope: half.slope,
    box: { x0: xs[0]!, y0: under.y1 + 1, x1: xs[xs.length - 1]!, y1: Math.ceil(y1) },
    header: { y0: top.y1 + 2, y1: under.y0 - 2, merged: false, top: top.y1 + 2, foot: under.y0 - 2 },
    headings: [],
    across: lines,
  };
  table.rows = printedRows(table, print);
  const tall = median(table.rows.map((r) => r.foot - r.top + 1));
  // A last page's second half may hold no row at all.
  if (tall === undefined) return table;
  for (let i = 1; i + 1 < lines.length; i++) {
    const [a, b] = [lines[i]!.y1 + 1, lines[i + 1]!.y0 - 1];
    // A term's box: its words on one line, or on two.
    if (b - a < tall || b - a > 6 * tall) continue;
    // A box with a course's print in it is a course's, unless it is small and
    // its words run across a column's divider: a heading centred over them.
    const held = table.rows.filter((r) => (r.y0 + r.y1) / 2 > a && (r.y0 + r.y1) / 2 < b);
    if (held.length > 0) {
      if (b - a > 3 * tall || !crossesDivider(table, print, a, b)) continue;
      table.rows = table.rows.filter((r) => !held.includes(r));
    }
    let ink = 0;
    for (let y = a + 3; y <= b - 3; y++) if (filledAt(table, print, y) > 0) ink++;
    if (ink >= tall / 2) table.headings.push({ y0: a + 2, y1: b - 2, merged: true, top: a + 2, foot: b - 2 });
  }
  // A course with one value beside its name (a mark and no credits, say):
  // a line filling two columns where no other row or heading stands.
  const clear = (r: PrintedRow) => !table.rows.some((q) => r.top <= q.foot && r.foot >= q.top) && !table.headings.some((h) => r.top <= h.y1 && r.foot >= h.y0);
  table.rows = [...table.rows, ...printedRows(table, print, 2).filter(clear)].sort((a, b) => a.y0 - b.y0);
  return table;
}

/** Whether print between two heights runs over a divider inside the table, as
 * no row's own does. */
function crossesDivider(table: ColumnTable, print: Print, a: number, b: number): boolean {
  return table.rules.slice(1, -1).some((rule) => {
    for (let y = a + 3; y <= b - 3; y++) {
      const x = Math.round(ruleX(rule, y));
      for (let dx = -1; dx <= 1; dx++) if (print.value[(y + Math.round(fallAt(table, x + dx))) * print.width + x + dx]! < print.below) return true;
    }
    return false;
  });
}

/** The title column's lines of print, top to bottom, at the column's middle:
 * measured along the lean, the rules across the table left out. */
function titlePrint(table: HeadedTable, column: number, print: Print, tall: number): { y0: number; y1: number }[] {
  const bands: { y0: number; y1: number }[] = [];
  for (let y = Math.ceil(table.box.y0); y <= table.box.y1; y++) {
    if (table.across.some((r) => y >= r.y0 - 3 && y <= r.y1 + 3)) continue;
    // The column's sides at this height: a leaning rule stays outside them.
    const cell = cellBox(table, { y0: y, y1: y, merged: false }, column, 4);
    let dark = 0;
    for (let x = cell.x0; x < cell.x1 && dark < 2; x++) if (print.value[(y + Math.round(fallAt(table, x))) * print.width + x]! < print.below) dark++;
    if (dark < 2) continue;
    const last = bands[bands.length - 1];
    if (last && y - last.y1 <= 2) last.y1 = y;
    else bands.push({ y0: y, y1: y });
  }
  return bands.filter((b) => b.y1 - b.y0 + 1 >= 0.6 * tall && b.y1 - b.y0 + 1 <= 2.2 * tall);
}

/** The line of each row's own (the one its short cells stand on), by index in
 * `bands`; -1 where none stands level with it. */
function ownLines(table: HeadedTable, bands: readonly { y0: number; y1: number }[], tall: number): number[] {
  return table.rows.map((row) => {
    const middle = (row.top + row.foot) / 2;
    let best = -1;
    let off = tall;
    bands.forEach((b, i) => {
      const d = Math.abs((b.y0 + b.y1) / 2 - middle);
      if (d < off) [best, off] = [i, d];
    });
    return best;
  });
}

/** A title's print lines: each line's box, the row's own cut after the Chinese
 * it may begin with. The lines under a row's own, up to the next row's or a
 * rule, are the rest of its title. */
function titleLineBoxes(table: HeadedTable, r: number, column: number, print: Print, bands: readonly { y0: number; y1: number }[], own: readonly number[]): OcrBox[] {
  const row = table.rows[r]!;
  const tall = row.foot - row.top + 1;
  const from = own[r]!;
  if (from < 0) return [];
  const until = own.find((i) => i > from) ?? bands.length;
  const stop = table.across.find((rule) => rule.y0 > bands[from]!.y1)?.y0 ?? table.box.y1;
  const cell = cellAt(table, row, column, 3);
  const lines: OcrBox[] = [];
  for (let i = from; i < until && bands[i]!.y1 <= stop && (i === from || bands[i]!.y0 - bands[i - 1]!.y1 <= tall); i++) {
    const band = bands[i]!;
    const inked = (x: number) => {
      const fall = Math.round(fallAt(table, x));
      for (let y = band.y0 + fall; y <= band.y1 + fall; y++) if (print.value[y * print.width + x]! < print.below) return true;
      return false;
    };
    let x0 = cell.x0;
    while (x0 < cell.x1 && !inked(x0)) x0++;
    let x1 = cell.x1 - 1;
    while (x1 > x0 && !inked(x1)) x1--;
    // The Chinese name leads the row's own line, and the next when it fills it.
    if (i === from || lines.length === 0) x0 = englishFrom(print, x0, x1 + 1, band.y0, band.y1, tall, (x) => Math.round(fallAt(table, x)));
    if (x1 - x0 < tall / 2) continue;
    const falls = [Math.round(fallAt(table, x0)), Math.round(fallAt(table, x1))];
    lines.push({ x0: Math.max(cell.x0, x0 - 4), x1: Math.min(cell.x1, x1 + 5), y0: band.y0 + Math.min(...falls) - 3, y1: band.y1 + Math.max(...falls) + 4 });
  }
  return lines;
}

/** Where the English of a line begins: `x0` when no Chinese stands on it,
 * `x1` when nothing follows the Chinese. A Chinese character is about as wide
 * as a capital is tall, or wider, and stands taller; the English begins at the
 * first word-wide gap after the last of those, a part of the Chinese name in
 * full-width brackets passed by. */
function englishFrom(print: Print, x0: number, x1: number, y0: number, y1: number, tall: number, fall: (x: number) => number): number {
  const column = (x: number) => {
    let top = Infinity;
    let foot = -Infinity;
    for (let y = y0; y <= y1; y++) {
      const at = y + fall(x);
      if (at >= 0 && at < print.height && print.value[at * print.width + x]! < print.below) {
        top = Math.min(top, y);
        foot = y;
      }
    }
    return foot >= top ? { top, foot } : undefined;
  };
  // Runs of inked columns.
  const runs: { x0: number; x1: number; top: number; foot: number }[] = [];
  const feet = new Map<number, number>();
  for (let x = x0; x < x1; x++) {
    const c = column(x);
    if (!c) continue;
    feet.set(c.foot, (feet.get(c.foot) ?? 0) + 1);
    const run = runs[runs.length - 1];
    if (run && x === run.x1 + 1) {
      run.x1 = x;
      run.top = Math.min(run.top, c.top);
      run.foot = Math.max(run.foot, c.foot);
    } else runs.push({ x0: x, x1: x, ...c });
  }
  // The baseline: where most columns end.
  const foot = [...feet].map(([y, n]) => [y, n + (feet.get(y - 1) ?? 0) + (feet.get(y + 1) ?? 0)] as const).sort((a, b) => b[1] - a[1])[0]?.[0];
  if (foot === undefined) return x0;
  const capTop = foot - tall + 1;
  // A character's parts stand a hairline apart: put back together.
  const glyphs: typeof runs = [];
  for (const run of runs) {
    const last = glyphs[glyphs.length - 1];
    if (last && run.x0 - last.x1 - 1 <= 0.1 * tall && run.x1 - last.x0 + 1 <= 1.35 * tall) {
      last.x1 = run.x1;
      last.top = Math.min(last.top, run.top);
      last.foot = Math.max(last.foot, run.foot);
    } else glyphs.push({ ...run });
  }
  // Chinese: wide, much taller than a capital and sitting on the line. A Latin
  // piece that wide is an ascender's height at most, or hangs far below it.
  const chinese = (g: (typeof runs)[number]) => g.x1 - g.x0 + 1 >= 0.85 * tall && g.foot - g.top + 1 >= Math.round(1.2 * tall) && g.top < capTop && g.foot >= foot - 1 && g.foot <= foot + Math.round(0.17 * tall);
  // The first stands where the cell begins, the rest within a few characters.
  let last = -1;
  glyphs.forEach((g, i) => {
    if (chinese(g) && g.x0 - (last < 0 ? x0 : glyphs[last]!.x1) <= (last < 0 ? 2.5 : 4) * tall) last = i;
  });
  if (last < 0) return x0;
  const gap = Math.round(0.55 * tall);
  const apart = (i: number) => i >= glyphs.length || glyphs[i]!.x0 - glyphs[i - 1]!.x1 - 1 >= gap;
  let at = last + 1;
  while (!apart(at)) at++;
  // No word's gap anywhere after it: the English starts right after it.
  if (at >= glyphs.length) at = last + 1;
  // A full-width bracket: narrow and tall, its outer column short and in the middle.
  const bracket = (g: (typeof runs)[number], way: 'open' | 'close') => {
    const outer = column(way === 'open' ? g.x0 : g.x1)!;
    const middle = (g.top + g.foot) / 2;
    return g.x1 - g.x0 + 1 <= 0.5 * tall && g.foot - g.top + 1 >= 0.8 * tall && outer.foot - outer.top + 1 <= 0.55 * tall && Math.abs((outer.top + outer.foot) / 2 - middle) <= 0.2 * tall;
  };
  while (at < glyphs.length && bracket(glyphs[at]!, 'open')) {
    const close = glyphs.findIndex((g, i) => i > at && g.x1 - glyphs[at]!.x0 <= 6 * tall && bracket(g, 'close') && apart(i + 1));
    if (close < 0 || close + 1 >= glyphs.length) break;
    at = close + 1;
  }
  return at < glyphs.length ? glyphs[at]!.x0 : x1;
}

/** The text of a header cell's readings: the English line under the Chinese. */
const lastWordLine = (text: string): string => cellText(text.split('\n').map((l) => cellText(l.replace(/[^A-Za-z().\s]/g, ' '))).filter((l) => /[A-Za-z]{3}/.test(l)).pop() ?? '');

/** The tables read, or undefined when their header boxes do not name a course,
 * its credits and its mark, or their rows do not read as such. */
export async function readHeadedTables(tables: readonly HeadedTable[], print: Print, read: PieceReader, onCell?: (done: number, total: number) => void): Promise<GridReading[] | undefined> {
  const total = tables.reduce((n, t) => n + 2 * t.rows.length, 0);
  let done = 0;
  const step = () => onCell?.(++done, total);
  const tall = heightOf(tables);
  // The header is printed twice: what most readings of both give.
  const headerReads: CellRead[][] = tables[0]!.columns.map(() => []);
  for (const table of tables) {
    for (let c = 0; c < table.columns.length; c++) {
      for (const height of TITLE_HEIGHTS) {
        const [one] = await read([cellAt(table, table.header, c, 3)], height / tall, 'block');
        headerReads[c]!.push({ text: lastWordLine(one!.text), confidence: one!.confidence });
      }
    }
  }
  const names = headerReads.map((reads) => agreed(reads, (t) => t.replace(/[^A-Za-z]/g, '').toLowerCase()));
  const named = (re: RegExp) => names.findIndex((n) => re.test(n.text));
  const titleColumn = titleColumnOf(tables[0]!);
  // Wherever the word stands: the other script above it may read as junk.
  const creditsAt = named(/\bcredits?\b/i);
  const markAt = named(/\b(?:scores?|grades?|marks?)\b/i);
  if (named(/\bcourse\b/i) !== titleColumn || creditsAt < 0 || markAt < 0) return undefined;
  // A table with course codes is the other readers': this one keeps none.
  if (named(/\bcode\b|\bnumber\b|\b(?:course|subject)\s*no\b/i) >= 0) return undefined;
  const rows: { table: number; row: number; cells: ShortCell[] }[] = [];
  const titles: CellRead[][] = tables.map(() => []);
  // How far down each row's title runs, at the table's middle: a wrapped
  // title belongs to the row's line on the page.
  const ends: number[][] = tables.map(() => []);
  for (const [t, table] of tables.entries()) {
    const bands = titlePrint(table, titleColumn, print, tall);
    const own = ownLines(table, bands, tall);
    for (const [r, row] of table.rows.entries()) {
      const cells: ShortCell[] = [];
      for (let c = 0; c < table.columns.length; c++) {
        if (c === titleColumn) continue;
        const cell = cellAt(table, row, c, 3);
        const runs = shortPrint(runsIn(print, cell), lineIn(cell, row));
        if (runs.length > 0) cells.push({ table: t, row: r, column: c, box: { ...cell, x0: runs[0]!.x0 - 3, x1: runs[runs.length - 1]!.x1 + 4 }, runs, texts: [], marks: [] });
      }
      if (cells.length > 0) {
        for (const height of ROW_HEIGHTS) {
          const texts = await read(cells.map((c) => c.box), height / tall, 'line');
          cells.forEach((c, i) => c.texts.push(texts[i]!.text.toUpperCase().replace(/[^A-Z0-9+./-]/g, '')));
        }
      }
      rows.push({ table: t, row: r, cells });
      step();
      const parts: CellRead[] = [];
      let end = row.y1;
      for (const box of titleLineBoxes(table, r, titleColumn, print, bands, own)) {
        end = Math.max(end, box.y1 - Math.round(fallAt(table, (box.x0 + box.x1) / 2)));
        const reads: CellRead[] = [];
        for (const height of TITLE_HEIGHTS) {
          const [one] = await read([box], height / tall, 'line');
          reads.push({ text: titleText(one!.text), confidence: one!.confidence });
        }
        parts.push(agreed(reads));
      }
      titles[t]!.push({ text: parts.map((p) => p.text).join(' ').trim(), confidence: parts.length === 0 ? 0 : Math.min(...parts.map((p) => p.confidence)) });
      ends[t]!.push(end);
      step();
    }
  }
  // A column here holds figures of several lengths, so no cell takes its
  // column's.
  const short = settled(rows.flatMap((r) => r.cells), print, tall, false);
  // Cells to leave blank once the tables are taken, so that a page is not
  // given up for them.
  const unsettled: { reading: GridReading; row: number; column: number }[] = [];
  const readings: GridReading[] = [];
  for (const [t, table] of tables.entries()) {
    const courses = table.rows.map((row, i) => ({ ...row, y1: ends[t]![i]! }));
    const all: PrintedRow[] = [table.header, ...[...courses, ...table.headings].sort((a, b) => a.y0 - b.y0)];
    const reading: GridReading = { table: { ...table, rows: all }, titleColumn, titleLines: [], cells: all.map(() => table.columns.map(() => undefined)), headings: all.map(() => undefined), headed: { credits: creditsAt, mark: markAt } };
    for (const [r, row] of all.entries()) {
      const y = (row.y0 + row.y1) / 2;
      if (row === table.header) {
        reading.titleLines.push({ ...names[titleColumn]!, y });
        reading.cells[r] = names.map((n, i) => (i === titleColumn ? undefined : n));
      } else if (row.merged) {
        const box = rowBox(reading.table, row, 4);
        const fall = Math.round(fallAt(table, (box.x0 + box.x1) / 2));
        // A heading may take two lines of print.
        const as = row.y1 - row.y0 > 2.5 * tall ? 'block' : 'line';
        const reads: CellRead[] = [];
        for (const height of TITLE_HEIGHTS) {
          const [one] = await read([{ ...box, y0: box.y0 + fall, y1: box.y1 + fall }], height / tall, as);
          reads.push({ text: cellText(one!.text), confidence: one!.confidence });
        }
        reading.headings[r] = agreed(reads);
      } else {
        const i = courses.indexOf(row);
        reading.titleLines.push({ ...titles[t]![i]!, y });
        for (const cell of short.filter((c) => c.table === t && c.row === i)) {
          const gap = cell.runs.findIndex((run, k) => k > 0 && run.x0 - cell.runs[k - 1]!.x1 - 1 >= 0.3 * tall);
          // A retake's "RE" and its figures, two words the reading ran together.
          const text = gap > 0 && /^RE\d/.test(cell.read.text) ? `RE ${cell.read.text.slice(2)}` : cell.read.text;
          reading.cells[r]![cell.column] = { ...cell.read, text };
          if (doubtful(cell, tall, cell.column === markAt)) unsettled.push({ reading, row: r, column: cell.column });
        }
      }
    }
    readings.push(reading);
  }
  // Most rows hold a credit figure and a mark, as a course's do.
  const courses = readings.flatMap((r) => r.cells.filter((_, i) => i > 0 && !r.table.rows[i]!.merged));
  // Names that begin with course codes: the other readers', as a code column is.
  if (titles.flat().filter((t) => /^[A-Z]{2,5}[ -]?\d{2,5}[A-Z]?\s/.test(t.text)).length >= courses.length / 3) return undefined;
  const good = courses.filter((c) => /^\d{1,2}(\.\d)?$/.test(c[creditsAt]?.text ?? '') && /^(?:RE ?)?(?:\d{1,3}|[A-F][+-]?)$/.test(c[markAt]?.text ?? '')).length;
  if (courses.length < MIN_ROWS || good < (2 / 3) * courses.length) return undefined;
  for (const { reading, row, column } of unsettled) reading.cells[row]![column] = { text: '', confidence: 0 };
  return readings;
}

/** Never a value the print does not settle: a short cell is left blank when
 * fewer characters were read than it has pieces of print (a decimal point
 * lost), when most readings gave a text for every piece and the shapes say
 * another, when a mark reads as letters run into figures, or when its print
 * is a character of the other script's size. */
function doubtful(cell: ShortCell & { read: CellRead }, tall: number, mark: boolean): boolean {
  const pieces = cell.runs.length;
  if (cell.read.text.length < pieces) return true;
  // Among figures, the engine's usual letters for a 1 or a 0 are that figure.
  const figures = (t: string) => (/\d/.test(t) ? t.replace(/[IL]/g, '1').replace(/O/g, '0') : t);
  const most = commonest(cell.texts.filter((t) => t !== '').map(figures));
  if (most !== undefined && most.count > cell.texts.length / 2 && most.value.length === pieces && most.value !== cell.read.text) return true;
  if (mark && /[A-Z]\d|\d[A-Z]/.test(cell.read.text.replace(/^RE(?=\d)/, ''))) return true;
  const high = Math.max(...cell.runs.map((r) => r.y1)) - Math.min(...cell.runs.map((r) => r.y0)) + 1;
  const wide = cell.runs[pieces - 1]!.x1 - cell.runs[0]!.x0 + 1;
  return high >= 1.2 * tall && wide >= 0.85 * tall;
}

/** The tables' lines where each starts on the page: at one height, the higher
 * of the two, so that a leaning page reads its left table first. */
export function headedBlocks(readings: readonly GridReading[]): { box: OcrBox; lines: OcrLine[] }[] {
  const top = Math.min(...readings.map((r) => r.table.box.y0));
  return readings.map((r) => ({ box: { ...r.table.box, y0: top }, lines: gridLines(r) }));
}
