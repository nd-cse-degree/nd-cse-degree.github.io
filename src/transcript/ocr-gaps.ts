// A term heading the page reading passed over (transcript sweep 2026-12-28:
// an underlined heading between two terms' tables came back with no line at
// all, and the rows under it had no term). Where a page, or a part of one,
// holds a gap taller than its lines with print in it, the gap is read again
// on its own, and a line of that reading that is a term heading joins the
// page's lines. An independent engine reading of the page itself, never a
// substitution by rule (DGS 2026-10-12). Pure helpers here, with the canvas
// work in ocr.ts and the Node benchmark.
import type { OcrBlockLike, OcrBox } from './ocr-lines.ts';
import { REREAD_INK_BELOW } from './ocr-reread.ts';

/** A gap this many line heights tall can hold a line of its own: one missing
 * row leaves its height and the spaces round it. */
export const GAP_SHARE = 1.5;
/** Above the first line and below the last, at most this many line heights
 * next to the text are read: a heading stands close to its table. */
export const GAP_EDGE_LINES = 5;
/** At most this many gaps of a page or part are read. */
export const GAPS_MAX = 12;
/** Tesseract's page segmentation for a gap: one block of text. */
export const GAP_PSM = '6';
/** A row of pixels inked over this share is a rule, not print. */
const RULE_ROW_SHARE = 0.6;

type BlockLine = NonNullable<NonNullable<OcrBlockLike['paragraphs']>[number]['lines']>[number];

/** A gap to read: its box in the page's (or part's) pixels, and how much ink
 * a line of print in it would hold. */
export type Gap = { box: OcrBox; ink: number };

const linesOf = (blocks: readonly OcrBlockLike[] | null | undefined): BlockLine[] =>
  (blocks ?? []).flatMap((b) => (b.paragraphs ?? []).flatMap((p) => p.lines ?? []));

/** The gaps of a page or part, `width` by `height` pixels, that are tall
 * enough to hold a line; none on a page with under three lines, which shows
 * no line height to compare with. */
export function gapsOf(blocks: readonly OcrBlockLike[] | null | undefined, width: number, height: number): Gap[] {
  const boxes = linesOf(blocks)
    .filter((l) => (l.words ?? []).some((w) => w.text.trim() !== ''))
    .flatMap((l) => (l.bbox ? [l.bbox] : []))
    .sort((a, b) => a.y0 - b.y0);
  if (boxes.length < 3) return [];
  const line = boxes.map((b) => b.y1 - b.y0).sort((a, b) => a - b)[boxes.length >> 1]!;
  const spans: { y0: number; y1: number }[] = [];
  for (const b of boxes) {
    const last = spans.at(-1);
    if (last && b.y0 <= last.y1) last.y1 = Math.max(last.y1, b.y1);
    else spans.push({ y0: b.y0, y1: b.y1 });
  }
  const first = spans[0]!;
  const end = spans.at(-1)!;
  const between: [number, number][] = [
    [Math.max(0, first.y0 - GAP_EDGE_LINES * line), first.y0],
    ...spans.slice(1).map((s, i): [number, number] => [spans[i]!.y1, s.y0]),
    [end.y1, Math.min(height, end.y1 + GAP_EDGE_LINES * line)],
  ];
  return between
    .filter(([y0, y1]) => y1 - y0 >= GAP_SHARE * line)
    .slice(0, GAPS_MAX)
    .map(([y0, y1]) => ({ box: { x0: 0, y0: Math.round(y0) + 2, x1: width, y1: Math.round(y1) - 2 }, ink: line * line }));
}

/** Whether a gap's pixels (RGBA) hold at least `ink` dark ones, rules across
 * it aside. */
export function hasPrint(rgba: ArrayLike<number>, width: number, height: number, ink: number): boolean {
  let total = 0;
  for (let y = 0; y < height && total < ink; y++) {
    let n = 0;
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      if (0.299 * rgba[i]! + 0.587 * rgba[i + 1]! + 0.114 * rgba[i + 2]! < REREAD_INK_BELOW) n += 1;
    }
    if (n <= width * RULE_ROW_SHARE) total += n;
  }
  return total >= ink;
}

/** A line that heads a term: a term or season word and a year (invented:
 * "Term 2, Session 2031", "Autumn Quarter 2031"). The parser decides what it
 * makes of it. */
export function headingShaped(text: string): boolean {
  const t = text.trim();
  return t.length <= 100 && /\b(?:semester|trimester|quarter|term|spring|summer|fall|autumn|winter)\b/i.test(t) && /\b(?:19|20)\d{2}\b/.test(t);
}

const shift = (box: OcrBox, dx: number, dy: number): OcrBox => ({ x0: box.x0 + dx, y0: box.y0 + dy, x1: box.x1 + dx, y1: box.y1 + dy });

/** The term headings among a gap's lines, moved by (dx, dy) from the gap
 * image's pixels to the page's (or part's). */
export function headingLines(blocks: readonly OcrBlockLike[] | null | undefined, dx: number, dy: number): BlockLine[] {
  return linesOf(blocks)
    .filter((l) => headingShaped(l.text))
    .map((l) => ({
      ...l,
      ...(l.bbox ? { bbox: shift(l.bbox, dx, dy) } : {}),
      ...(l.baseline ? { baseline: shift(l.baseline, dx, dy) } : {}),
      words: (l.words ?? []).map((w) => ({ ...w, bbox: shift(w.bbox, dx, dy) })),
    }));
}

/** The page's blocks with the headings found in its gaps. */
export function withHeadingLines(blocks: OcrBlockLike[] | null, lines: BlockLine[]): OcrBlockLike[] | null {
  return lines.length > 0 ? [...(blocks ?? []), { paragraphs: [{ lines }] }] : blocks;
}
