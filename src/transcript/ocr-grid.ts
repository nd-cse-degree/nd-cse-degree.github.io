// The ruled-grid reading (DGS 2026-12-09, "Yes, try it", on a scanned
// bachelor's record printed as one ruled table — a rule between every two
// cells and under every row). Read as a page, the engine takes the table's
// rules for letters and runs a row's cells together ("XC 2  64", "4-771", invented),
// and the header comes back garbled, so the reader finds no table at all.
// Read a cell at a time, the same scan reads cleanly: the title column as
// one strip, every other cell on its own, a heading row that spans the table
// (a term line) as one line.
//
// This file is the pure half (no DOM, no engine): `ruledTables` finds such
// a table in a page's pixels, and `gridLines` turns the readings of its
// cells back into the lines the parser reads — one per row, its cells three
// spaces apart, as layout.ts prints a text PDF's cells. ocr.ts (and the
// bench's runner, scripts/dev/ocr-bench/ocr-run.mjs) crop the cells and run
// the engine.
//
// Only a table that is plainly one: three columns at least, between rules
// that run most of its height, and five rows at least, each a band of one
// line's height between rules that cross most of its width. A table whose
// rows are blocks of several lines (no rule under each row) is no such
// table: its page reading stands.
import { OCR_CLEAN_RETRY_BELOW, type OcrBlockLike, type OcrBox, type OcrLine } from './ocr-lines.ts';

/** A pixel darker than this can be part of a rule (ocr-clean.ts's figure). */
const RULE_DARKER_THAN = 160;
/** A rule's straight piece: this share of the page's extent at least (a
 * skewed rule comes in pieces, one per pixel column it crosses; a faint one
 * in shorter pieces) — far longer than any letter's stroke. */
const PIECE_MIN_FRACTION = 0.04;
/** A gap this short inside a piece is the scan's, not the rule's. */
const PIECE_MAX_GAP = 2;
/** A shorter piece (a rule through one row) — never a letter's stroke, which
 * does not line up with a rule's end — and how far from the end it may be. */
const SHORT_PIECE_PX = 20;
const SHORT_PIECE_REACH_PX = 60;
/** …and at most this thick. */
const RULE_MAX_THICKNESS = 6;
/** How often a piece's thickness is measured along it. */
const THIN_STEP_PX = 3;
/** Pieces this close across are one rule (the drift of a skewed scan). */
const SAME_RULE_PX = 8;

/** A column between two vertical rules: its inside, at the middle of the
 * table (`cellBox` gives a row's own, the scan's skew followed). */
export interface GridColumn {
  x0: number;
  x1: number;
}

/** A row between two horizontal rules: its inside, from under the rule above
 * to over the rule below. `merged`: no rule inside the table crosses it — a
 * heading printed across the table (a term line). */
export interface GridRow {
  y0: number;
  y1: number;
  merged: boolean;
}

/** A vertical rule: its straight pieces, top to bottom. */
export interface VerticalRule {
  pieces: { x: number; y0: number; y1: number }[];
  y0: number;
  y1: number;
}

export interface RuledTable {
  columns: GridColumn[];
  rows: GridRow[];
  box: OcrBox;
  /** The rules between and around the columns, left to right (one more
   * than the columns) — kept to follow a skewed scan's rules row by row. */
  rules: VerticalRule[];
}

/** Where a rule runs at height `y`: its left and right edges there — the
 * pieces that cover that height (a thick rule is several pixel columns
 * wide), or the nearest piece. */
function ruleEdges(rule: VerticalRule, y: number): { left: number; right: number } {
  let left = Infinity;
  let right = -Infinity;
  for (const p of rule.pieces) {
    if (y < p.y0 || y > p.y1) continue;
    left = Math.min(left, p.x);
    right = Math.max(right, p.x);
  }
  if (left <= right) return { left, right };
  let best = rule.pieces[0]!;
  let gap = Infinity;
  for (const p of rule.pieces) {
    const d = y < p.y0 ? p.y0 - y : y - p.y1;
    if (d < gap) {
      gap = d;
      best = p;
    }
  }
  return { left: best.x, right: best.x };
}

/** A rule's place across at height `y` (its middle there). */
export function ruleX(rule: VerticalRule, y: number): number {
  const { left, right } = ruleEdges(rule, y);
  return (left + right) / 2;
}

/** A cell's box inside its rules, at its row: `inset` pixels in from each
 * rule's edge, so no rule is in the crop. */
export function cellBox(table: RuledTable, row: GridRow, column: number, inset = 2): OcrBox {
  const middle = (row.y0 + row.y1) / 2;
  return {
    x0: Math.round(ruleEdges(table.rules[column]!, middle).right + 1 + inset),
    y0: Math.round(row.y0 + inset),
    x1: Math.round(ruleEdges(table.rules[column + 1]!, middle).left - 1 - inset),
    y1: Math.round(row.y1 - inset),
  };
}

/** A row's box across the whole table, inside its outer rules. */
export function rowBox(table: RuledTable, row: GridRow, inset = 2): OcrBox {
  const middle = (row.y0 + row.y1) / 2;
  return {
    x0: Math.round(ruleEdges(table.rules[0]!, middle).right + 1 + inset),
    y0: Math.round(row.y0 + inset),
    x1: Math.round(ruleEdges(table.rules[table.rules.length - 1]!, middle).left - 1 - inset),
    y1: Math.round(row.y1 - inset),
  };
}

/** The total length of a set of intervals, overlaps counted once. */
function unionLength(intervals: { a: number; b: number }[]): number {
  const sorted = [...intervals].sort((p, q) => p.a - q.a);
  let total = 0;
  let end = -Infinity;
  for (const { a, b } of sorted) {
    if (b <= end) continue;
    total += b - Math.max(a, end);
    end = b;
  }
  return total;
}

/** A page's pixels dark enough to be part of a rule. */
function darkPixels(rgba: ArrayLike<number>, width: number, height: number, darkerThan = RULE_DARKER_THAN): Uint8Array {
  const dark = new Uint8Array(width * height);
  for (let p = 0, i = 0; p < width * height; p++, i += 4) {
    if (0.299 * rgba[i]! + 0.587 * rgba[i + 1]! + 0.114 * rgba[i + 2]! < darkerThan) dark[p] = 1;
  }
  return dark;
}

/** The long vertical rules on a page (RGBA pixels), left to right
 * (ocr-columns.ts finds tables ruled only between their columns by them).
 * `paper` is how bright the page's paper is, 255 for white: a rule is dark
 * against it. */
export function longVerticalRules(rgba: ArrayLike<number>, width: number, height: number, paper = 255): VerticalRule[] {
  return verticalRulesIn(darkPixels(rgba, width, height, (RULE_DARKER_THAN * paper) / 255), width, height);
}

function verticalRulesIn(dark: Uint8Array, width: number, height: number): VerticalRule[] {
  // Vertical pieces: long thin runs down a pixel column.
  const minV = Math.max(40, Math.round(height * PIECE_MIN_FRACTION));
  const vPieces: { x: number; y0: number; y1: number }[] = [];
  // Shorter pieces too, which only lengthen a rule they line up with: a
  // rule through one row between two heading rows comes in such pieces.
  const shortPieces: { x: number; y0: number; y1: number }[] = [];
  for (let x = 0; x < width; x++) {
    let y = 0;
    while (y < height) {
      if (!dark[y * width + x]) {
        y += 1;
        continue;
      }
      const start = y;
      let end = y;
      while (y < height && (dark[y * width + x] || (y - end <= PIECE_MAX_GAP && y + 1 < height && dark[(y + 1) * width + x]))) {
        if (dark[y * width + x]) end = y;
        y += 1;
      }
      y = end + 1;
      if (y - start < SHORT_PIECE_PX) continue;
      // Thin: measured across every few pixels down the piece, the thinnest
      // counting — a horizontal rule crosses it at every row (and evenly
      // spaced samples may all fall on one).
      let thinnest = Infinity;
      for (let at = start; at < y && thinnest > 1; at += THIN_STEP_PX) {
        if (!dark[at * width + x]) continue;
        let left = x;
        while (left > 0 && dark[at * width + left - 1]) left -= 1;
        let right = x;
        while (right < width - 1 && dark[at * width + right + 1]) right += 1;
        thinnest = Math.min(thinnest, right - left + 1);
      }
      if (thinnest > RULE_MAX_THICKNESS) continue;
      if (y - start >= minV) vPieces.push({ x, y0: start, y1: y - 1 });
      else shortPieces.push({ x, y0: start, y1: y - 1 });
    }
  }
  // Pieces into rules: a vertical rule's pieces lie within SAME_RULE_PX of
  // each other across (a skewed rule steps one pixel column at a time).
  vPieces.sort((a, b) => a.x - b.x || a.y0 - b.y0);
  const vRules: VerticalRule[] = [];
  for (const p of vPieces) {
    const rule = vRules.find((r) => Math.abs(r.pieces[r.pieces.length - 1]!.x - p.x) <= SAME_RULE_PX && p.y0 <= r.y1 + height * 0.05 && p.y1 >= r.y0 - height * 0.05);
    if (rule) {
      rule.pieces.push(p);
      rule.y0 = Math.min(rule.y0, p.y0);
      rule.y1 = Math.max(rule.y1, p.y1);
    } else vRules.push({ pieces: [p], y0: p.y0, y1: p.y1 });
  }
  // A rule goes on through a short piece in line with its end, a row's
  // height away at most.
  for (const rule of vRules) {
    for (let grew = true; grew; ) {
      grew = false;
      for (const p of shortPieces) {
        const above = p.y1 < rule.y0 && rule.y0 - p.y1 <= SHORT_PIECE_REACH_PX && Math.abs(p.x - ruleX(rule, rule.y0)) <= 3;
        const below = p.y0 > rule.y1 && p.y0 - rule.y1 <= SHORT_PIECE_REACH_PX && Math.abs(p.x - ruleX(rule, rule.y1)) <= 3;
        if (!above && !below) continue;
        rule.pieces.push(p);
        rule.y0 = Math.min(rule.y0, p.y0);
        rule.y1 = Math.max(rule.y1, p.y1);
        grew = true;
      }
    }
  }
  // A rule runs a tenth of the page at least, mostly unbroken (five rows of
  // one line each are some 7 % of a page; a table's other tests follow).
  return vRules
    .filter((r) => r.y1 - r.y0 >= height * 0.1 && unionLength(r.pieces.map((p) => ({ a: p.y0, b: p.y1 + 1 }))) >= 0.6 * (r.y1 - r.y0))
    .map((r) => ({ ...r, pieces: [...r.pieces].sort((a, b) => a.y0 - b.y0) }))
    .sort((a, b) => ruleX(a, (a.y0 + a.y1) / 2) - ruleX(b, (b.y0 + b.y1) / 2));
}

/** The ruled tables on a page (RGBA pixels), top to bottom, left to right —
 * none on a page that holds no such table. */
export function ruledTables(rgba: ArrayLike<number>, width: number, height: number): RuledTable[] {
  const dark = darkPixels(rgba, width, height);
  const rules = verticalRulesIn(dark, width, height);
  // Horizontal pieces: long thin runs along a pixel row.
  const minH = Math.max(40, Math.round(width * PIECE_MIN_FRACTION));
  const hPieces: { y: number; x0: number; x1: number }[] = [];
  for (let y = 0; y < height; y++) {
    let x = 0;
    while (x < width) {
      if (!dark[y * width + x]) {
        x += 1;
        continue;
      }
      const start = x;
      let end = x;
      while (x < width && (dark[y * width + x] || (x - end <= PIECE_MAX_GAP && x + 1 < width && dark[y * width + x + 1]))) {
        if (dark[y * width + x]) end = x;
        x += 1;
      }
      x = end + 1;
      if (x - start < minH) continue;
      // Thin, measured as down a vertical piece: vertical rules cross it.
      let thinnest = Infinity;
      for (let at = start; at < x && thinnest > 1; at += THIN_STEP_PX) {
        if (!dark[y * width + at]) continue;
        let top = y;
        while (top > 0 && dark[(top - 1) * width + at]) top -= 1;
        let bottom = y;
        while (bottom < height - 1 && dark[(bottom + 1) * width + at]) bottom += 1;
        thinnest = Math.min(thinnest, bottom - top + 1);
      }
      if (thinnest <= RULE_MAX_THICKNESS) hPieces.push({ y, x0: start, x1: x - 1 });
    }
  }
  // Horizontal rules: pieces on one pixel row (or a few, a thick or skewed
  // rule) taken together.
  hPieces.sort((a, b) => a.y - b.y || a.x0 - b.x0);
  const hRules: HorizontalRule[] = [];
  for (const p of hPieces) {
    const last = hRules[hRules.length - 1];
    if (last && p.y - last.bottom <= 2 && p.y - last.y <= RULE_MAX_THICKNESS + 2) {
      last.spans.push({ a: p.x0, b: p.x1 + 1 });
      last.bottom = Math.max(last.bottom, p.y);
    } else hRules.push({ y: p.y, bottom: p.y, spans: [{ a: p.x0, b: p.x1 + 1 }] });
  }
  // Tables: runs of neighbouring vertical rules that share most of their
  // height, split where no horizontal rule joins two of them.
  const tables: RuledTable[] = [];
  let k = 0;
  while (k < rules.length) {
    const group: VerticalRule[] = [rules[k]!];
    let j = k + 1;
    while (j < rules.length) {
      const prev = group[group.length - 1]!;
      const next = rules[j]!;
      const overlap = Math.min(prev.y1, next.y1) - Math.max(prev.y0, next.y0);
      if (overlap < 0.6 * Math.min(prev.y1 - prev.y0, next.y1 - next.y0)) break;
      const xa = ruleX(prev, (prev.y0 + prev.y1) / 2);
      const xb = ruleX(next, (next.y0 + next.y1) / 2);
      const joined = hRules.filter((h) => h.y >= Math.max(prev.y0, next.y0) - 5 && h.y <= Math.min(prev.y1, next.y1) + 5 && unionLength(h.spans.map((s) => ({ a: Math.max(s.a, xa), b: Math.min(s.b, xb) })).filter((s) => s.b > s.a)) >= 0.8 * (xb - xa)).length;
      if (joined < 3) break;
      group.push(next);
      j += 1;
    }
    k = j;
    if (group.length < 4) continue;
    const table = tableOf(group, hRules, height);
    if (table) tables.push(table);
  }
  return tables;
}

/** A horizontal rule: its top and bottom pixel rows and what it covers. */
interface HorizontalRule {
  y: number;
  bottom: number;
  spans: { a: number; b: number }[];
}

/** One table from its vertical rules and the page's horizontal ones. */
function tableOf(group: VerticalRule[], hRules: HorizontalRule[], height: number): RuledTable | undefined {
  const y0 = Math.max(...group.map((r) => r.y0));
  const y1 = Math.min(...group.map((r) => r.y1));
  const left = group[0]!;
  const right = group[group.length - 1]!;
  const xLeft = ruleX(left, (y0 + y1) / 2);
  const xRight = ruleX(right, (y0 + y1) / 2);
  // Row boundaries: rules across most of the table's width, inside its height.
  // (A rule's ends may stop short of the rule they meet, by its thickness and a little.)
  const reach = RULE_MAX_THICKNESS + 10;
  const bounds = hRules.filter((h) => h.bottom >= y0 - reach && h.y <= y1 + reach && unionLength(h.spans.map((s) => ({ a: Math.max(s.a, xLeft), b: Math.min(s.b, xRight) })).filter((s) => s.b > s.a)) >= 0.6 * (xRight - xLeft));
  const rows: GridRow[] = [];
  for (let i = 0; i + 1 < bounds.length; i++) {
    const a = bounds[i]!.bottom + 1;
    const b = bounds[i + 1]!.y - 1;
    if (b - a < 12) continue; // a doubled rule
    const middle = (a + b) / 2;
    const third = (b - a) / 6;
    const crossed = group.slice(1, -1).some((r) => r.pieces.some((p) => p.y0 <= middle - third && p.y1 >= middle + third));
    rows.push({ y0: a, y1: b, merged: !crossed });
  }
  // Rows of one line's height, mostly alike: five at least.
  const plain = rows.filter((r) => !r.merged).map((r) => r.y1 - r.y0).sort((p, q) => p - q);
  if (plain.length < 5) return undefined;
  const median = plain[Math.floor(plain.length / 2)]!;
  if (median > height * 0.04 || plain.filter((h) => Math.abs(h - median) <= 0.25 * median).length < 0.6 * plain.length) return undefined;
  const middleY = (y0 + y1) / 2;
  const columns: GridColumn[] = [];
  for (let i = 0; i + 1 < group.length; i++) columns.push({ x0: ruleX(group[i]!, middleY), x1: ruleX(group[i + 1]!, middleY) });
  if (columns.length < 3) return undefined;
  return { columns, rows, box: { x0: xLeft, y0, x1: xRight, y1 }, rules: group };
}

/** A cell's reading: the engine's text and its confidence (0–100). */
export interface CellRead {
  text: string;
  confidence: number;
}

/** Everything read from one table (ocr.ts, the bench): the title column's
 * lines with where they sit (their middles, in the page's pixels), each
 * other cell of every plain row (`cells[row][column]`, undefined for the
 * title column), and each heading row whole (`headings[row]`). */
export interface GridReading {
  table: RuledTable;
  titleColumn: number;
  titleLines: (CellRead & { y: number })[];
  cells: (CellRead | undefined)[][];
  headings: (CellRead | undefined)[];
  /** A table under printed column words (ocr-columns.ts, `headedTables`): its
   * first row is that header, and each row under it is a course whose credits
   * and mark stand in these columns. */
  headed?: { credits: number; mark: number };
}

/** The column a table's titles are in: its widest. */
export function titleColumnOf(table: RuledTable): number {
  let widest = 0;
  table.columns.forEach((c, i) => {
    if (c.x1 - c.x0 > table.columns[widest]!.x1 - table.columns[widest]!.x0) widest = i;
  });
  return widest;
}

/** What a cell reads as, its rules' marks and stray edges taken off. */
export function cellText(raw: string): string {
  return raw
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^[|[\]{}¦_~=:;,.'"‘’“”`-]+/, '')
    .replace(/[|[\]{}¦_~=:;,'"‘’“”`]+$/, '')
    .trim();
}

/** A table's readings → its lines, top to bottom: a heading row as it reads;
 * a plain row as its cells in column order, three spaces apart (a title
 * read on two lines joined), a cell that read as nothing printed as "—" and
 * the row then flagged (confidence 0); a row that read as nothing at all
 * dropped. Each line's box is its row's; its runs are its cells. */
export function gridLines(reading: GridReading): OcrLine[] {
  const { table, titleColumn } = reading;
  const lines: OcrLine[] = [];
  table.rows.forEach((row, r) => {
    const box = rowBox(table, row, 0);
    if (row.merged) {
      const heading = reading.headings[r];
      const text = heading === undefined ? '' : cellText(heading.text);
      if (text !== '') lines.push({ text, confidence: heading!.confidence, box, runs: [{ text, x0: box.x0, x1: box.x1 }] });
      return;
    }
    const titleParts = reading.titleLines.filter((l) => l.y >= row.y0 && l.y < row.y1);
    const title: CellRead | undefined = titleParts.length === 0 ? undefined : { text: titleParts.map((l) => cellText(l.text)).filter((t) => t !== '').join(' '), confidence: Math.min(...titleParts.map((l) => l.confidence)) };
    const cells = table.columns.map((_, c) => (c === titleColumn ? title : reading.cells[r]?.[c]));
    const texts = cells.map((c) => (c === undefined ? '' : cellText(c.text)));
    if (texts.every((t) => t === '')) return;
    const confidence = texts.some((t) => t === '') ? 0 : Math.min(...cells.map((c) => c!.confidence));
    const runs = texts.map((t, c) => {
      const cell = cellBox(table, row, c, 0);
      return { text: t === '' ? '—' : t, x0: cell.x0, x1: cell.x1 };
    });
    const course = reading.headed && r > 0 ? { headed: { title: title === undefined ? '' : cellText(title.text), credits: texts[reading.headed.credits]!, mark: texts[reading.headed.mark]! } } : {};
    lines.push({ text: runs.map((x) => x.text).join('   '), confidence, box, runs, ...course });
  });
  return lines;
}

/** A page's lines with its tables read cell by cell. A line of the page
 * reading level with a table (its middle between the table's top and
 * bottom) loses its runs that lie inside the table — the table's own lines
 * replace them — and goes if nothing is left; each table's lines come in as
 * one block where the table begins, so two tables side by side read one
 * after the other, as layout.ts reads a page's columns. A line with no box
 * keeps its place at the top. */
export function withGridLines(pageLines: readonly OcrLine[], tables: readonly { box: OcrBox; lines: readonly OcrLine[] }[]): OcrLine[] {
  const kept: OcrLine[] = [];
  for (const l of pageLines) {
    if (l.box === undefined) {
      kept.push(l);
      continue;
    }
    const y = (l.box.y0 + l.box.y1) / 2;
    const level = tables.filter((t) => y >= t.box.y0 && y <= t.box.y1);
    if (level.length === 0) {
      kept.push(l);
      continue;
    }
    const outside = (l.runs ?? [{ text: l.text, x0: l.box.x0, x1: l.box.x1 }]).filter((r) => {
      const x = (r.x0 + r.x1) / 2;
      return !level.some((t) => x >= t.box.x0 && x <= t.box.x1);
    });
    if (outside.length === 0) continue;
    if (outside.length === (l.runs ?? []).length) {
      kept.push(l);
      continue;
    }
    kept.push({ ...l, text: outside.map((r) => r.text).join('   '), runs: outside, box: { ...l.box, x0: Math.min(...outside.map((r) => r.x0)), x1: Math.max(...outside.map((r) => r.x1)) } });
  }
  const blocks = [
    ...kept.filter((l) => l.box !== undefined).map((l) => ({ y: l.box!.y0, x: l.box!.x0, lines: [l] })),
    ...tables.map((t) => ({ y: t.box.y0, x: t.box.x0, lines: [...t.lines] })),
  ].sort((a, b) => a.y - b.y || a.x - b.x);
  return [...kept.filter((l) => l.box === undefined), ...blocks.flatMap((b) => b.lines)];
}

/** How a cell is cropped for the engine (ocr.ts and the bench alike),
 * measured on the scan that raised it (its cells read against the page
 * image; docs/OCR-BENCHMARK.md): grown three times and, again, twice — the
 * reading with the higher confidence kept — each turned to black and white at
 * this luminance, inside a white margin this wide. One size alone read 94–95 %
 * of the cells right, the two together 98 %; the page's cleaned copy
 * (ocr-clean.ts) read fewer, its grey-to-paper step thinning a figure's
 * strokes. */
export const GRID_CELL_SCALES = [3, 2] as const;
export const GRID_BLACK_BELOW = 150;
export const GRID_CELL_MARGIN = 20;
/** The engine's page segmentation for one cell or one heading row: a single
 * line of text. */
export const GRID_LINE_PSM = '7';

/** What reads a page's cells: the crop and the engine, the browser's
 * (ocr.ts) or node's (the bench). Boxes are in the page's pixels; every
 * crop sits inside a white GRID_CELL_MARGIN. */
export interface GridEngine {
  /** A strip of the page read as a block, as it is: its lines, each with its
   * middle down the page. */
  strip(box: OcrBox): Promise<(CellRead & { y: number })[]>;
  /** One cell, or one heading row, grown `scale` times, turned black and
   * white at GRID_BLACK_BELOW and read as a single line. */
  line(box: OcrBox, scale: number, mode?: 'block' | 'grayscale' | 'light'): Promise<CellRead>;
  /** How many of the box's pixels are darker than GRID_BLACK_BELOW. */
  ink(box: OcrBox): number;
}

/** A cell with fewer dark pixels than this is blank (a speck is a few; the
 * thinnest figure "1" some seventy) — read as nothing, without the engine. */
export const GRID_BLANK_BELOW_PX = 12;

/** A cell read at every size in GRID_CELL_SCALES, the most confident kept;
 * a blank one read as nothing. */
async function readCell(engine: GridEngine, box: OcrBox): Promise<CellRead> {
  if (engine.ink(box) < GRID_BLANK_BELOW_PX) return { text: '', confidence: 0 };
  let best: CellRead | undefined;
  for (const scale of GRID_CELL_SCALES) {
    const read = await engine.line(box, scale);
    if (best === undefined || read.confidence > best.confidence) best = read;
  }
  return best!;
}

// Magnification can close the openings in a small digit. Check a weak
// number at native size, both with and without the ink threshold. Neither
// reading alone can override the first pass or drop a printed annotation.
async function checkNumber(engine: GridEngine, box: OcrBox, first: CellRead): Promise<CellRead> {
  const old = cellText(first.text);
  if (first.confidence >= 90 || (old && !/^\d{1,3}$/.test(old))) return first;
  const plain = await engine.line(box, 1, 'grayscale');
  const text = cellText(plain.text);
  if (!/^\d{1,3}$/.test(text) || text === old || plain.confidence < 90 || (old && old.length !== text.length)) return first;
  const binary = await engine.line(box, 1);
  if (cellText(binary.text) !== text || binary.confidence < 90) return first;
  return { text, confidence: Math.min(first.confidence, 70) };
}

/** A title strip can run the two lines of a small cell together. Let the
 * engine find the line breaks inside the cell itself at two resolutions. */
async function checkTitle(engine: GridEngine, box: OcrBox, first: CellRead): Promise<CellRead | undefined> {
  if (first.confidence >= 80) return;
  const plain = await engine.line(box, 1, 'block');
  const text = cellText(plain.text);
  if (text === cellText(first.text) || !/\p{L}{3,}/u.test(text) || plain.confidence <= first.confidence) return;
  const enlarged = await engine.line(box, 1.3, 'block');
  if (cellText(enlarged.text) === text && enlarged.confidence > first.confidence) return { text, confidence: first.confidence };
}

// The strip can confuse a small parenthesized part number with an
// acronym. Require other parts of this exact title and fresh readings
// of its own pixels. Keep a genuine stand-alone abbreviation intact.
async function checkPart(engine: GridEngine, box: OcrBox, title: CellRead, series: Set<string>) {
  const m = /^(.+) \((I|IT|IIT)\)$/.exec(cellText(title.text));
  if (!m) return;
  const stem = m[1]!;
  const part = m[2]!;
  const paired = series.has(stem + ' (I)') && (series.has(stem + ' (IT)') || series.has(stem + ' (II)'));
  const label = paired && / [A-Z]l$/.test(stem);
  if (!paired || (part === 'I' && !label)) return;
  const corrected = stem.slice(0, -1) + '1';
  const samples: string[] = [];
  for (const scale of [1.6, 1.7, 1.8, 2, 3]) samples.push(cellText((await engine.line(box, scale, 'block')).text));
  const hasDigit = label && samples.filter(t => t.startsWith(corrected + ' ')).length >= 2;
  let numeral = part;
  if (part === 'IT' && samples.filter(t => t.endsWith(' (II)')).length >= 2) numeral = 'II';
  if (part === 'IIT' && series.has(stem + ' (II)') && series.has(stem + ' (IV)')) {
    const ink = await engine.line(box, 2, 'light');
    if (cellText(ink.text) === stem + ' (III)' || samples.includes(stem + ' (III)')) numeral = 'III';
  }
  if (hasDigit || numeral !== part) {
    title.text = (hasDigit ? corrected : stem) + ' (' + numeral + ')';
    title.confidence = Math.min(title.confidence, 70);
  }
}

/** Every table read: its title column as one strip — inside its rules all
 * the way down, a skewed scan's drift allowed for — each other cell of a
 * plain row on its own, each heading row whole. `onCell` is told how far it
 * is (cells read, cells in all). */
export async function readGrid(tables: readonly RuledTable[], engine: GridEngine, onCell?: (done: number, total: number) => void): Promise<GridReading[]> {
  const total = tables.reduce((n, t) => n + t.rows.reduce((m, r) => m + (r.merged ? 1 : t.columns.length - 1), 0) + 1, 0);
  let done = 0;
  const step = (): void => {
    done += 1;
    onCell?.(done, total);
  };
  const readings: GridReading[] = [];
  for (const table of tables) {
    const titleColumn = titleColumnOf(table);
    const boxes = table.rows.map((row) => cellBox(table, row, titleColumn));
    const x0 = Math.max(...boxes.map((b) => b.x0));
    const x1 = Math.min(...boxes.map((b) => b.x1));
    const strip = { x0, y0: table.box.y0, x1, y1: table.box.y1 };
    const titleLines = x1 - x0 >= 8 && engine.ink(strip) >= GRID_BLANK_BELOW_PX ? await engine.strip(strip) : [];
    step();
    const series = new Set(titleLines.map(t => cellText(t.text)));
    const cells: (CellRead | undefined)[][] = [];
    const headings: (CellRead | undefined)[] = [];
    for (const row of table.rows) {
      const rowCells: (CellRead | undefined)[] = [];
      if (row.merged) {
        headings.push(await readCell(engine, rowBox(table, row)));
        step();
      } else {
        headings.push(undefined);
        for (let c = 0; c < table.columns.length; c++) {
          if (c === titleColumn) {
            const parts = titleLines.filter(l => l.y >= row.y0 && l.y < row.y1);
            if (parts.length === 1) {
              const first = parts[0]!;
              const better = await checkTitle(engine, cellBox(table, row, c, 0), first);
              if (better) first.text = better.text;
              await checkPart(engine, cellBox(table, row, c, 0), first, series);
            }
            rowCells.push(undefined);
            continue;
          }
          const box = cellBox(table, row, c);
          const first = box.x1 - box.x0 >= 4 && box.y1 - box.y0 >= 4 ? await readCell(engine, box) : undefined;
          rowCells.push(first && engine.ink(box) >= GRID_BLANK_BELOW_PX ? await checkNumber(engine, cellBox(table, row, c, 0), first) : first);
          step();
        }
      }
      cells.push(rowCells);
    }
    readings.push({ table, titleColumn, titleLines, cells, headings });
  }
  return readings;
}

/** How much of its tables a reading read, and how surely: the confidence
 * of every word it read there, added up — so a reading that read more of the
 * table, or read it more surely, scores higher. The cells' readings counted
 * word by word (a title of four words is four), as the page reading's words
 * are (`pageScore`). */
export function gridScore(readings: readonly GridReading[]): number {
  return readings
    .flatMap((r) => [...r.titleLines, ...r.cells.flat().filter((c): c is CellRead => c !== undefined), ...r.headings.filter((c): c is CellRead => c !== undefined)])
    .reduce((n, c) => {
      const words = cellText(c.text).split(' ').filter((w) => w !== '').length;
      return n + words * c.confidence;
    }, 0);
}

/** The page reading's words whose middles lie inside the boxes. */
function wordsInside(blocks: readonly OcrBlockLike[] | null | undefined, boxes: readonly OcrBox[]): { confidence: number }[] {
  const inside: { confidence: number }[] = [];
  for (const block of blocks ?? []) {
    for (const paragraph of block.paragraphs ?? []) {
      for (const line of paragraph.lines ?? []) {
        for (const word of line.words ?? []) {
          if (word.text.trim() === '') continue;
          const x = (word.bbox.x0 + word.bbox.x1) / 2;
          const y = (word.bbox.y0 + word.bbox.y1) / 2;
          if (boxes.some((b) => x >= b.x0 && x <= b.x1 && y >= b.y0 && y <= b.y1)) inside.push(word);
        }
      }
    }
  }
  return inside;
}

/** The same figure for the page reading, over its words whose middles lie
 * inside the tables. The cell reading is kept only when it scores higher:
 * a page reading that read the table as surely, and as fully, stands. */
export function pageScore(blocks: readonly OcrBlockLike[] | null | undefined, boxes: readonly OcrBox[]): number {
  return wordsInside(blocks, boxes).reduce((n, w) => n + w.confidence, 0);
}

/** Whether a page's tables are worth reading cell by cell: the page read
 * poorly (under OCR_CLEAN_RETRY_BELOW after its cleaned readings), or its
 * reading holds fewer words inside the tables than they have cells — the
 * engine passed over the table (a hatched security print can make it), and
 * the page's own confidence, high on the words it did read, says nothing of
 * the words it did not. */
export function gridWorthReading(tables: readonly RuledTable[], blocks: readonly OcrBlockLike[] | null | undefined, pageConfidence: number): boolean {
  if (tables.length === 0) return false;
  if (pageConfidence < OCR_CLEAN_RETRY_BELOW) return true;
  const cells = tables.reduce((n, t) => n + t.rows.reduce((m, r) => m + (r.merged ? 1 : t.columns.length), 0), 0);
  return wordsInside(blocks, tables.map((t) => t.box)).length < cells;
}
