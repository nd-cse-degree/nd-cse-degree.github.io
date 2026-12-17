// A weak course-code word read again on its own: the page reading's word box
// cropped from the page as rendered, the table rules that cross the crop
// erased, the crop narrowed, and recognised alone as one text line — three
// times, at three widths. A text two of the readings agree on replaces the
// word only when the engine itself is more confident in it than in the page
// reading's word: an independent engine reading, never a substitution by
// rule (DGS 2026-10-12). Pure helpers here; the canvas work is ocr.ts's.
import type { OcrBlockLike, OcrBox } from './ocr-lines.ts';

/** A code word the page reading vouched for under this is read again: the
 * parser's flag floor (external.ts OCR_CONFIDENCE_FLOOR) — a word that flags
 * its row. */
export const REREAD_BELOW = 80;
/** The margin round the word box, as a share of the box's height: room for
 * the glyphs' edges, and enough above and below that a table rule crossing
 * the crop runs its whole height while no glyph of the word does. */
export const REREAD_MARGIN_SHARE = 0.2;
/** The widths the crop is read at, as a share of its own (its height kept).
 * The engine scales a line to a fixed height, so a word of capitals and
 * digits alone — nothing above or below them — comes to it larger and wider
 * than the same word inside a line; read at full width it emitted a glyph
 * twice where a letter meets a digit ("H" then "0" as "HO0") or took a "1"
 * for "I1". Narrowed by a fifth it did so far less often; three widths round
 * that, so that no single resampling decides. */
export const REREAD_WIDTH_SCALES = [0.8, 0.75, 0.85] as const;
/** How many of the readings must give the same text for it to be kept. */
export const REREAD_AGREE = 2;
/** Tesseract's page segmentation for a re-read: one text line (the mode the
 * grid reader's cells use, ocr-grid.ts GRID_LINE_PSM). */
export const REREAD_PSM = '7';
/** Grey under this is ink (ocr-grid.ts GRID_BLACK_BELOW's figure). */
export const REREAD_INK_BELOW = 150;
/** A pixel column inked over at least this share of the crop's height is a
 * rule crossing it: a glyph of the word spans at most its box, which the
 * margins leave at 1 / (1 + 2 × REREAD_MARGIN_SHARE) ≈ 71 % of the crop. */
export const REREAD_RULE_SHARE = 0.9;

/** At most this many words of a page are read again — its least sure ones
 * (three engine calls of about 13 ms each a word: the bachelor's record this
 * was measured on read 38 on its fullest page, about 1.5 s). A scan read so
 * badly that it holds more weak codes than this keeps the rest as read,
 * rather than keep the student waiting. */
export const REREAD_MAX_PER_PAGE = 80;

/** A word of the engine's blocks. */
export type RereadWord = { text: string; confidence: number; bbox: OcrBox };

/** A word that looks like a course code: letters and digits together, four
 * characters or more once a rule mark at either end is set aside. */
export function codeLikeWord(word: RereadWord): boolean {
  const core = word.text.trim().replace(/^[^A-Za-z0-9]+|[^A-Za-z0-9]+$/g, '');
  return core.length >= 4 && /[A-Za-z]/.test(core) && /\d/.test(core);
}

/** A code word the page reading read under `REREAD_BELOW`. */
export function rereadCandidate(word: RereadWord): boolean {
  return word.confidence < REREAD_BELOW && codeLikeWord(word);
}

/** A page's words to read again, in the engine's order: its least sure
 * `max` when it holds more. */
export function rereadCandidates(blocks: readonly OcrBlockLike[] | null | undefined, max: number = REREAD_MAX_PER_PAGE): RereadWord[] {
  const out: RereadWord[] = [];
  for (const block of blocks ?? []) for (const paragraph of block.paragraphs ?? []) for (const line of paragraph.lines ?? []) for (const w of line.words ?? []) if (rereadCandidate(w)) out.push(w);
  if (out.length <= max) return out;
  const kept = new Set([...out].sort((x, y) => x.confidence - y.confidence).slice(0, max));
  return out.filter((w) => kept.has(w));
}

/** The crop of a word box: the box with `REREAD_MARGIN_SHARE` of its height
 * round it, kept on the canvas. */
export function rereadBox(box: OcrBox, canvasWidth: number, canvasHeight: number): OcrBox {
  const m = Math.max(2, Math.round((box.y1 - box.y0) * REREAD_MARGIN_SHARE));
  return { x0: Math.max(0, box.x0 - m), y0: Math.max(0, box.y0 - m), x1: Math.min(canvasWidth, box.x1 + m), y1: Math.min(canvasHeight, box.y1 + m) };
}

/** The rules crossing a crop whitened, in place (RGBA): every pixel column
 * inked over `REREAD_RULE_SHARE` of the height, with the columns beside it
 * inked over half of it (a rule is several pixels wide, its edges greyer).
 * Returns how many columns were whitened. */
export function eraseCrossingRules(rgba: Uint8ClampedArray, width: number, height: number): number {
  const shares: number[] = [];
  for (let x = 0; x < width; x++) {
    let n = 0;
    for (let y = 0; y < height; y++) {
      const i = (y * width + x) * 4;
      if (0.299 * rgba[i]! + 0.587 * rgba[i + 1]! + 0.114 * rgba[i + 2]! < REREAD_INK_BELOW) n += 1;
    }
    shares.push(height > 0 ? n / height : 0);
  }
  const erase = new Set<number>();
  for (let x = 0; x < width; x++) {
    if (shares[x]! < REREAD_RULE_SHARE) continue;
    erase.add(x);
    for (let d = x - 1; d >= 0 && shares[d]! > 0.5; d--) erase.add(d);
    for (let d = x + 1; d < width && shares[d]! > 0.5; d++) erase.add(d);
  }
  for (const x of erase) {
    for (let y = 0; y < height; y++) {
      const i = (y * width + x) * 4;
      rgba[i] = rgba[i + 1] = rgba[i + 2] = 255;
    }
  }
  return erase.size;
}

/** The words a re-read gave, their boxes moved from the re-read's image —
 * the crop narrowed by `widthScale`, `pad` pixels of white round it — back
 * to the pixels the crop's box is in. */
export function rereadWords(blocks: readonly OcrBlockLike[] | null | undefined, crop: OcrBox, widthScale: number, pad: number): RereadWord[] {
  const out: RereadWord[] = [];
  for (const block of blocks ?? []) {
    for (const paragraph of block.paragraphs ?? []) {
      for (const line of paragraph.lines ?? []) {
        for (const w of line.words ?? []) {
          const text = w.text.replace(/\s+/g, ' ').trim();
          if (text === '') continue;
          out.push({
            text,
            confidence: w.confidence,
            bbox: {
              x0: Math.round(crop.x0 + Math.max(0, w.bbox.x0 - pad) / widthScale),
              x1: Math.round(crop.x0 + Math.max(0, w.bbox.x1 - pad) / widthScale),
              y0: Math.round(crop.y0 + Math.max(0, w.bbox.y0 - pad)),
              y1: Math.round(crop.y0 + Math.max(0, w.bbox.y1 - pad)),
            },
          });
        }
      }
    }
  }
  return out;
}

/** The marks inside a text — every character between its first and last
 * letter or digit that is neither, spaces and the strokes a table's rule is
 * read as ("|", "¦", "[", "]", "{", "}", "(", ")", "/", "\\", "!") set aside:
 * "-" in "QRS-1042", "." and "." in "2.50.B", nothing in "17{QRS1042". */
export function innerMarks(text: string): string {
  const chars = [...text.replace(/\s+/g, '')];
  const first = chars.findIndex((ch) => /[\p{L}\d]/u.test(ch));
  if (first < 0) return '';
  let last = chars.length - 1;
  while (!/[\p{L}\d]/u.test(chars[last]!)) last--;
  return chars.slice(first, last + 1).filter((ch) => !/[\p{L}\d|¦[\]{}()/\\!]/u.test(ch)).join('');
}

/** The re-read a word takes from its readings: a text (words joined by a
 * space) that at least `agree` of them gave, its most confident reading —
 * when the least confidence among that reading's words is above the page
 * reading's word; of two such texts the more confident. A text whose marks
 * inside differ from the word's is never taken: the re-read mends letters
 * and digits, and drops a rule at a word's edge, but a code's hyphen read as
 * "=" or a grade's point read as a space is the narrowing's own slip
 * (2026-12-17: "QRS-1042" re-read "QRS=1042", invented, and the row lost);
 * nor a text left with no letter or no digit ("Stage-1" re-read "Stage", invented).
 * Undefined when none is: the word stays as the page reading read it. */
export function agreedReread(word: { text: string; confidence: number }, readings: readonly (readonly RereadWord[])[], agree: number = REREAD_AGREE): readonly RereadWord[] | undefined {
  const marks = innerMarks(word.text);
  const groups = new Map<string, { n: number; best: readonly RereadWord[]; confidence: number }>();
  for (const r of readings) {
    if (r.length === 0) continue;
    const text = r.map((w) => w.text).join(' ');
    const confidence = Math.min(...r.map((w) => w.confidence));
    const g = groups.get(text);
    if (g === undefined) groups.set(text, { n: 1, best: r, confidence });
    else {
      g.n += 1;
      if (confidence > g.confidence) {
        g.best = r;
        g.confidence = confidence;
      }
    }
  }
  let chosen: { best: readonly RereadWord[]; confidence: number } | undefined;
  for (const [text, g] of groups) if (g.n >= agree && g.confidence > word.confidence && innerMarks(text) === marks && /\p{L}/u.test(text) && /\d/.test(text) && (chosen === undefined || g.confidence > chosen.confidence)) chosen = g;
  return chosen?.best;
}

/** The page's blocks with each word in `replace` put in place by the words
 * its re-read gave (the rest kept as read). */
export function withRereadWords(blocks: readonly OcrBlockLike[] | null | undefined, replace: ReadonlyMap<RereadWord, readonly RereadWord[]>): OcrBlockLike[] {
  return (blocks ?? []).map((block) => ({
    ...block,
    paragraphs: (block.paragraphs ?? []).map((paragraph) => ({
      ...paragraph,
      lines: (paragraph.lines ?? []).map((line) => (line.words?.some((w) => replace.has(w)) ? { ...line, words: line.words.flatMap((w) => [...(replace.get(w) ?? [w])]) } : line)),
    })),
  }));
}
