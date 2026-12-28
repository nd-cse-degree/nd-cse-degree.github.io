// A weak course-code word read again on its own: the page reading's word box
// cropped from the page as rendered, the table rules that cross the crop
// erased, the crop narrowed, and recognised alone as one text line — three
// times, at three widths. A text two of the readings agree on replaces the
// word only when the engine itself is more confident in it than in the page
// reading's word: an independent engine reading, never a substitution by
// rule (DGS 2026-10-12). A scan can also put a word on blank paper before
// the title, or join two printed cells (rereadTasks below). Pure helpers
// here, with the canvas work in ocr.ts and the Node benchmark.
import { LIGHT_PAPER_ABOVE } from './ocr-clean.ts';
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

/** At most this many words of a page are checked again. Weak codes go first
 * (three engine calls of about 13 ms each a word: the bachelor's record this
 * was measured on read 38 on its fullest page, about 1.5 s). A scan read so
 * badly that it holds more weak codes than this keeps the rest as read,
 * rather than keep the student waiting. */
export const REREAD_MAX_PER_PAGE = 80;

/** A word of the engine's blocks. */
export type RereadWord = {
  text: string;
  confidence: number;
  bbox: OcrBox;
  /** Present on original page words, absent on replacements and older fixtures. */
  symbols?: { text: string; bbox: OcrBox }[];
};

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

type Readings = readonly (readonly RereadWord[])[];
type RereadTask =
  | { kind: 'pixels'; word: RereadWord; choose: (pixels: Uint8ClampedArray) => RereadWord[] | undefined }
  | { kind: 'code' | 'grade'; word: RereadWord; widths: readonly number[]; choose: (readings: Readings) => readonly RereadWord[] | undefined; box?: OcrBox; psm?: string };

/** A watermark can make the engine see a word in the gap after a code.
 * Inspect the original box without padding: even one ink pixel keeps it. */
function paperOnly(pixels: Uint8ClampedArray): boolean {
  for (let i = 0; i < pixels.length; i += 4) {
    if (0.299 * pixels[i]! + 0.587 * pixels[i + 1]! + 0.114 * pixels[i + 2]! <= LIGHT_PAPER_ABOVE) return false;
  }
  return pixels.length > 0;
}

/**
 * A short parenthesized part beside a class rank can end in what the
 * engine takes for a lowercase n. Check the crop for four separate bands
 * of ink, with two tall, narrow strokes between the parentheses. A single
 * stroke, three strokes, or joined ink leaves the reading alone.
 */
function secondPart(word: RereadWord, pixels: Uint8ClampedArray): RereadWord[] | undefined {
  const width = word.bbox.x1 - word.bbox.x0;
  const h = word.bbox.y1 - word.bbox.y0;
  const bands: { start: number; end: number; peak: number }[] = [];
  for (let x = 0; x < width; x++) {
    let ink = 0;
    for (let y = 0; y < h; y++) {
      const i = (y * width + x) * 4;
      if (Math.max(pixels[i]!, pixels[i + 1]!, pixels[i + 2]!) < 180) ink++;
    }
    if (ink < h / 4) continue;
    const last = bands.at(-1);
    if (!last || last.end !== x) bands.push({ start: x, end: x + 1, peak: ink });
    else {
      last.end++;
      last.peak = Math.max(last.peak, ink);
    }
    if (bands.length > 4) return undefined;
  }
  if (bands.length !== 4 || bands.slice(1, 3).some(b => b.peak < h * 0.65 || b.end - b.start > h / 3)) return undefined;
  return [{ ...word, text: '(II)' }];
}

type GradePair = { letter: RereadWord; point: RereadWord };
const height = (w: RereadWord) => w.bbox.y1 - w.bbox.y0;
const pointDigits = (w: RereadWord) => w.text.replace(/[.,]/, '');

/** A stray mark that spans two lines between a course code and a title.
 * A normal-height word, even a very short one, stays in the title. */
function possibleWatermark(prev: RereadWord, word: RereadWord, next: RereadWord): boolean {
  return (
    word.confidence === 0 && /^[a-z]{1,3}$/.test(word.text) &&
    codeLikeWord(prev) && /^[A-Z]{3}/.test(next.text) &&
    word.bbox.x1 > word.bbox.x0 && word.bbox.x0 >= prev.bbox.x1 && word.bbox.x1 <= next.bbox.x0 &&
    height(word) > 0 && height(word) >= 2 * Math.max(height(prev), height(next))
  );
}

/** A grade and its point must be two separate cells. As in external.ts
 * gradePointTail, the scan can have lost the point's decimal separator. */
function gradePair(letter: RereadWord, point: RereadWord): boolean {
  return /^[A-F][+-]?$/.test(letter.text) && /^[0-4][.,]?\d$/.test(point.text) && point.bbox.x0 - letter.bbox.x1 >= height(letter);
}

/** Allow half a character height for the different widths of the glyphs. */
function spansPair(word: RereadWord, letter: RereadWord, point: RereadWord): boolean {
  const tolerance = height(word) / 2;
  return Math.abs(letter.bbox.x0 - word.bbox.x0) <= tolerance && Math.abs(point.bbox.x1 - word.bbox.x1) <= tolerance;
}

/** Require two clear readings of the crop itself, including the sign and
 * point, with no confident dissent. Other rows can confirm a pair, never
 * supply it. The parser still checks the transcript's key. Keep the first
 * reading's low confidence so the preview asks the student to check it. */
function agreedGrade(word: RereadWord, peers: GradePair[], readings: Readings): RereadWord[] | undefined {
  const clear = readings.filter((r) => r.length > 0 && r.every((w) => w.confidence >= REREAD_BELOW));
  if (clear.length < REREAD_AGREE) return undefined;
  const [letter, point] = clear[0]!;
  if (!letter || !point) return undefined;
  for (const [a, b, extra] of clear) {
    if (!a || !b || extra || !gradePair(a, b) || !spansPair(word, a, b)) return undefined;
    if (a.text !== letter.text || pointDigits(b) !== pointDigits(point)) return undefined;
  }
  const sameLetter = peers.filter((p) => p.letter.text === letter.text);
  if (sameLetter.length < 2 || sameLetter.some((p) => pointDigits(p.point) !== pointDigits(point))) return undefined;
  return [{ ...letter, confidence: word.confidence }, point];
}

/** A grade cell as a record prints it: a letter and its sign, after the
 * key's course marks — "#", "$", "§", or the "H" and "S" the engine reads
 * them as (external.ts `plusFix`). */
const GRADE_CELL_RE = /^[#$§HS]{0,3}[A-F][+-]?$/;
/** A grade cell whose plus the engine read as "t", "*" or "H" (invented
 * shapes "Bt", "#Ct", "HBH"): no grade of its own. */
const GARBLED_PLUS_RE = /^(?:[A-D][Ht*]|[#$§HS]{1,3}[A-D][Ht*])$/;
/** …or a course mark with a digit in the letter's place ("#8"). */
const MARK_DIGIT_RE = /^[#$§]\d$/;
/** The widths a grade cell is read at: close to full width, as a merged
 * grade cell is — a narrower crop can turn a plus into a minus. */
const GRADE_WIDTH_SCALES = [1, 0.95, 0.9] as const;

/** The one text the clear readings (every word at least `REREAD_BELOW`)
 * agree on, when at least `REREAD_AGREE` of them give it and none gives
 * another. */
function agreedClear(readings: Readings, accept: RegExp): string | undefined {
  const clear = readings.filter((r) => r.length > 0 && r.every((w) => w.confidence >= REREAD_BELOW)).map((r) => r.map((w) => w.text).join(''));
  const text = clear[0];
  return text !== undefined && clear.length >= REREAD_AGREE && accept.test(text) && clear.every((t) => t === text) ? text : undefined;
}

/** A grade cell's symbols after its first one, as a box: the letter a
 * course mark stands before. */
function afterMark(word: RereadWord): OcrBox | undefined {
  const rest = word.symbols?.slice(1);
  return rest && rest.length > 0 ? { x0: Math.min(...rest.map((c) => c.bbox.x0)), y0: word.bbox.y0, x1: word.bbox.x1, y1: word.bbox.y1 } : undefined;
}

/** A garbled grade cell read again (the NTHU record's cells, transcript
 * sweep 2026-12-28): a misread plus on the whole cell, a mark with a digit
 * on the letter alone, as a raw line. The page's low confidence stays, so
 * the preview still asks the student to check the row. */
function gradeCellTask(word: RereadWord): RereadTask | undefined {
  const keep = (text: string | undefined): RereadWord[] | undefined => (text === undefined ? undefined : [{ ...word, text }]);
  if (GARBLED_PLUS_RE.test(word.text)) return { kind: 'grade', word, widths: GRADE_WIDTH_SCALES, choose: (readings) => keep(agreedClear(readings, GRADE_CELL_RE)) };
  const box = MARK_DIGIT_RE.test(word.text) ? afterMark(word) : undefined;
  if (box === undefined) return undefined;
  return {
    kind: 'grade', word, box, psm: '13', widths: GRADE_WIDTH_SCALES,
    choose: (readings) => {
      const letter = agreedClear(readings, /^[A-F][+-]?$/);
      return keep(letter === undefined ? undefined : word.text[0] + letter);
    },
  };
}

/** The browser and the benchmark use the same bounded list. Only consider
 * a wide, weak word after a credit value when other rows print separate
 * grade and point cells at its two ends. Read at close to full width: the
 * narrower code crops can turn a plus into a minus. */
export function rereadTasks(blocks: readonly OcrBlockLike[] | null | undefined): RereadTask[] {
  const tasks: RereadTask[] = rereadCandidates(blocks).map((word) => ({
    kind: 'code', word, widths: REREAD_WIDTH_SCALES, choose: (readings) => agreedReread(word, readings),
  }));
  const pairs: GradePair[] = [];
  const wide: RereadWord[] = [];
  // Words right after a credit value: the grade column's cells, and those of
  // them that are no grade but read like one (`gradeCellTask`).
  const grades: RereadWord[] = [];
  const garbled: RereadWord[] = [];
  for (const block of blocks ?? []) for (const paragraph of block.paragraphs ?? []) for (const line of paragraph.lines ?? []) {
    const words = line.words ?? [];
    const [part, rank] = words;
    if (words.length === 2 && part && rank && part.confidence < REREAD_BELOW &&
        /^\([Il1]n$/.test(part.text) && /^\d{1,3}\/\d{1,4}$/.test(rank.text) &&
        height(part) > 0 && part.bbox.x1 > part.bbox.x0 && rank.bbox.x0 - part.bbox.x1 > height(part)) {
      tasks.push({ kind: 'pixels', word: part, choose: pixels => secondPart(part, pixels) });
    }
    for (let i = 1; i < words.length; i++) {
      const prev = words[i - 1]!;
      const word = words[i]!;
      const next = words[i + 1];
      if (next && possibleWatermark(prev, word, next)) {
        tasks.push({ kind: 'pixels', word, choose: pixels => paperOnly(pixels) ? [] : undefined });
      }
      if (!/^\d{1,2}(?:[.,]\d{1,2})?$/.test(prev.text)) continue;
      if (GRADE_CELL_RE.test(word.text)) grades.push(word);
      if (GARBLED_PLUS_RE.test(word.text) || MARK_DIGIT_RE.test(word.text)) garbled.push(word);
      if (next && gradePair(word, next)) pairs.push({ letter: word, point: next });
      if (word.confidence < REREAD_BELOW && /^[a-zA-Z]{2,3}$/.test(word.text) && height(word) > 0 && word.bbox.x1 - word.bbox.x0 >= 4 * height(word)) wide.push(word);
    }
  }
  for (const word of wide.slice(0, REREAD_MAX_PER_PAGE)) {
    const peers = pairs.filter((p) => Math.abs(p.letter.bbox.y0 - word.bbox.y0) >= height(word) && spansPair(word, p.letter, p.point));
    if (peers.length >= 3) tasks.push({ kind: 'grade', word, widths: [1, 0.95, 0.9], choose: (readings) => agreedGrade(word, peers, readings) });
  }
  // A garbled cell only in a column where two other rows print a grade (a
  // term's short table holds few).
  for (const word of garbled) {
    const column = grades.filter((g) => g !== word && g.bbox.x0 < word.bbox.x1 && g.bbox.x1 > word.bbox.x0 && Math.abs(g.bbox.y0 - word.bbox.y0) >= height(word));
    const task = column.length >= 2 ? gradeCellTask(word) : undefined;
    if (task) tasks.push(task);
  }
  return tasks.slice(0, REREAD_MAX_PER_PAGE);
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
