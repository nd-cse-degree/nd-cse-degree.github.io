// The pure stage of the opt-in OCR path (transcript accuracy program, OCR
// steps 10–11, 2026-10-09): Tesseract's `blocks` output → the lines the parser
// reads. No DOM, no engine, no pdfjs — so the benchmark's engine runner
// (scripts/dev/ocr-bench/ocr-run.mjs) and the fixture tool
// scripts/dev/ocr-lines.mjs import THIS and build lines exactly as the
// browser does; a change here is measured by the bench before it ships
// (docs/OCR-BENCHMARK.md). ocr.ts owns the engine and the canvas.
//
// The pipeline (OCR step 11): render → recognize (`blocks`) → this file turns
// every WORD box into a positioned `Run` (`blocksToRuns`) → layout.ts reads
// the page exactly as it reads a text PDF's runs (`pageLayout`: watermark
// tiles dropped, a two-column page split and read column by column, a wide
// gap rendered as three spaces so the parser's cell split can fire) → the
// parser. The engine's own line text is no longer the parser's input: under
// its default page segmentation the engine prints a two-column page's two
// columns as ONE line each ("Course Level: Graduate   CS 554 Data-Intensive Computing
// 3.00 A 12.00"), and its spacing between words is not column evidence (step
// 10). Word boxes are.
import { pageLayout, type ColumnHint, type Run } from './layout.ts';

export type { ColumnHint } from './layout.ts';

/** One OCR line as the parser receives it. */
export interface OcrLine {
  /** Additional cell reads on a two-column memo, kept in memory only. */
  memoCells?: { semester: number; title?: string; credits?: number }[];
  /** A course row of a table read cell by cell under its printed column words
   * (ocr-columns.ts, `headedTables`): its values each as its own cell read,
   * empty where one was not. Kept in memory only. */
  headed?: { title: string; credits: string; mark: string };
  text: string;
  /** 0–100: the least confident word on the line (`OCR_LINE_CONFIDENCE`);
   * rows read from a line under the parser's floor are flagged. */
  confidence: number;
  /** Where the line sits on the page image the engine read, in that image's
   * pixels (the union of its words' boxes; Batch C answer (5), DGS
   * 2026-10-09): the preview crops the scanned line from it. Absent on a
   * line no engine word made (a page break, a watermark's institution line). */
  box?: OcrBox;
  /** The 1-based page the line was read from (ocr.ts sets it). */
  page?: number;
  /** The line's runs left to right, each with where it sits across the page
   * image (DGS 2026-12-09): the parser's memo reader places a line holding
   * one course of a two-column table by it. Absent where no engine word made
   * the line. */
  runs?: OcrLineRun[];
}

/** One run of an OCR line: its text, and its left and right edges in the
 * pixels of the page image the engine read. */
export interface OcrLineRun {
  text: string;
  x0: number;
  x1: number;
}

/** Where one line's runs sit across its page — what the parser is given of a
 * scan's geometry (`ExternalParseOptions.geometry`, DGS 2026-12-09). Held in
 * memory only, for one reading: never on a row, in the record or its export. */
export interface LineGeometry {
  memoCells?: OcrLine['memoCells'];
  headed?: OcrLine['headed'];
  page?: number;
  runs: readonly OcrLineRun[];
  /** Where the line's box starts and ends down the page image, in its pixels
   * (DGS 2026-12-10): the parser takes no line far under a row as that row's
   * values. */
  top?: number;
  bottom?: number;
}

/** The geometry of OCR lines, one entry per line (undefined for a line with
 * no runs — a page break), for `parseExternalTranscript`'s options. */
export function lineGeometry(lines: readonly OcrLine[]): (LineGeometry | undefined)[] {
  return lines.map((l) =>
    l.runs !== undefined
      ? { ...(l.memoCells ? { memoCells: l.memoCells } : {}), ...(l.headed ? { headed: l.headed } : {}), ...(l.page !== undefined ? { page: l.page } : {}), runs: l.runs, ...(l.box !== undefined ? { top: l.box.y0, bottom: l.box.y1 } : {}) }
      : undefined,
  );
}

/** The engine parameters the app sets once the worker is up — none today.
 * The bench's runner (scripts/dev/ocr-bench/ocr-run.mjs) sets this same
 * object, so node and the browser read alike; a step that adopts a parameter
 * (PSM, user_defined_dpi — plan step 12) adds it here with its measurement.
 *
 * Measured and NOT adopted (OCR step 10, 2026-10-09): `preserve_interword_spaces`
 * = '1', which makes the engine print a wide gap between two words as several
 * spaces (the gap in space widths) so a column gap could reach the parser's
 * three-space cell split. On the bench it was neutral on `--quick`, and on the
 * same code it lost rows on scan-quality pages (Alberta L2: 23 → 21 rows, 13
 * of them mis-celled — at 150 dpi the engine prints the title–grade gap as one
 * space and only the points gap as three, so the header-mapped path reads
 * points as credits and loses the grade), added false rows on a grade key
 * (Duke L0: 3 → 5) and on sideways junk (ANU L6-90: 0 → 1). The engine's space
 * counts are not reliable column evidence; word-box geometry is (step 11,
 * `blocksToRuns` below). `ocr-run.mjs --interword` still runs the variant. */
export const OCR_ENGINE_PARAMETERS: Readonly<Record<string, string>> = Object.freeze({});

/** The resolutions the OCR path renders a page at (OCR step 12, plan step
 * 2.3, 2026-10-09): a scanned page is read at ITS OWN resolution — the pixels
 * of the image the page paints over the page's inches (`scanResolution`) —
 * floored at `OCR_BASE_DPI`, the 216 dpi of the scale 3.0 the app used from
 * 2026-09-02 (a 150-dpi office scan or a phone photo is upsampled to it, as
 * before), and capped at `OCR_TARGET_DPI`, the 300 dpi Tesseract's own
 * documentation names as the engine's sweet spot. Measured on the bench
 * (docs/OCR-BENCHMARK.md; the DECISIONS row of that date): on 300-dpi sources
 * 300 beats 216 (62 seeds: exact 36 → 40, row accuracy 66.3 → 70.0 %, false
 * rows 15 → 9, 1.18 × the time), while on the ladder's 150–200-dpi sources a
 * flat 300 lost rows (L5 58.1 → 52.2 %) — upsampling past 216 blurs the small
 * type and one misread header cell unmaps a table — so a page is never
 * rendered past its scan's resolution unless that is under 216. A page whose
 * resolution cannot be read (no image painted) is read at 216, as before.
 * Re-tested after plan step 2.5 made the parser tolerate a misread header
 * (DECISIONS 2026-10-09, (c)): a flat 300 still loses — the medium set gained
 * rows (L2 63.0 → 67.0 %, L5 67.0 → 69.6 %) almost all from one document, with
 * new false rows on four keys, and the photocopy level collapsed (row accuracy
 * 44.1 → 7.8 %, false rows 15 → 28): upsampling a 200-dpi photocopy's speckle
 * and hard tone curve to 300 is worse than reading it at 216. Keep the floor. */
export const OCR_BASE_DPI = 216;
export const OCR_TARGET_DPI = 300;

/** The pixel size of an image a page paints, as pdfjs reports it. */
export interface PaintedImage {
  width: number;
  height: number;
}

/** The structural slice of a pdfjs `PDFPageProxy` that `paintedImageSizes`
 * reads: the operator list (any pdfjs build — the browser's or the legacy
 * build in node). */
export interface PdfPageLike {
  getOperatorList(): Promise<{ fnArray: number[]; argsArray: unknown[] }>;
}

/** The pdfjs operator codes `paintedImageSizes` looks for (`pdfjs.OPS`). */
export interface PdfOpsLike {
  paintImageXObject: number;
  paintImageXObjectRepeat: number;
  paintInlineImageXObject: number;
  paintImageMaskXObject: number;
}

/** Every image a page paints, with its pixel size (OCR step 12), from the
 * operator list alone: an image XObject's operator carries `[objectId,
 * width, height]` (a scan is one such image, covering the page), an inline
 * image's or an image mask's carries the image itself with its `width` and
 * `height`. The decoded image object is never asked for — pdfjs resolves
 * some only when they are drawn (a logo on a vector page never was, and a
 * reader that waited for it hung the bench) — and nothing is drawn: the
 * operator list is the one `page.render` builds anyway. */
export async function paintedImageSizes(page: PdfPageLike, ops: PdfOpsLike): Promise<PaintedImage[]> {
  const list = await page.getOperatorList();
  const sizes: PaintedImage[] = [];
  const size = (width: unknown, height: unknown): PaintedImage | undefined => (typeof width === 'number' && typeof height === 'number' && width > 0 && height > 0 ? { width, height } : undefined);
  for (let i = 0; i < list.fnArray.length; i++) {
    const fn = list.fnArray[i];
    const args = list.argsArray[i] as unknown[] | undefined;
    let s: PaintedImage | undefined;
    if (fn === ops.paintImageXObject || fn === ops.paintImageXObjectRepeat) s = size(args?.[1], args?.[2]);
    else if (fn === ops.paintInlineImageXObject || fn === ops.paintImageMaskXObject) {
      const img = args?.[0] as { width?: unknown; height?: unknown } | null | undefined;
      s = size(img?.width, img?.height);
    }
    if (s) sizes.push(s);
  }
  return sizes;
}

/** A scanned page's own resolution in dpi, from the largest image it paints
 * over the page's size in PDF units: the image's pixels per inch of page,
 * read in whichever orientation (the image as painted, or turned a quarter
 * — a sideways scan) makes its two axes agree, and then the mean of the two.
 * `undefined` when the page paints no image (a vector-drawn page has no scan
 * resolution) — the caller falls back to `OCR_BASE_DPI`. */
export function scanResolution(images: readonly PaintedImage[], pageWidthPt: number, pageHeightPt: number): number | undefined {
  if (!(pageWidthPt > 0 && pageHeightPt > 0)) return undefined;
  let largest: PaintedImage | undefined;
  for (const img of images) if (largest === undefined || img.width * img.height > largest.width * largest.height) largest = img;
  if (largest === undefined) return undefined;
  const reading = (w: number, h: number) => {
    const dx = w / (pageWidthPt / 72);
    const dy = h / (pageHeightPt / 72);
    return { dpi: (dx + dy) / 2, mismatch: Math.abs(dx - dy) / Math.max(dx, dy) };
  };
  const upright = reading(largest.width, largest.height);
  const turned = reading(largest.height, largest.width);
  const best = turned.mismatch < upright.mismatch ? turned : upright;
  return Math.round(best.dpi);
}

/** iOS Safari draws NOTHING on a canvas wider or taller than 4096 px or
 * larger than 16 megapixels (WebKit's canvas limits — the page comes out
 * blank and the engine reads an empty image, with no error anywhere), so the
 * render scale is capped to keep every canvas inside both. A Letter, A4 or
 * legal page fits at 300 dpi; a poster-sized or double-page scan does not,
 * and is read at the largest scale that fits — the preview says so. */
export const OCR_MAX_CANVAS_SIDE_PX = 4096;
export const OCR_MAX_CANVAS_AREA_PX = 16_000_000;

/** The pdfjs render scale for a page of the given size in PDF units (points,
 * 72 per inch): the scan's own resolution (`scanDpi`, from `scanResolution`;
 * `OCR_BASE_DPI` when unknown) clamped between `OCR_BASE_DPI` and
 * `OCR_TARGET_DPI`, over 72 — then lowered only as far as the canvas caps
 * require. Whole-pixel canvases: ocr.ts rounds the viewport UP, so the scale
 * is stepped down in thousandths until the rounded-up canvas fits. Pure —
 * the unit test covers Letter, A4, legal and an oversized page at each
 * resolution. */
export function ocrRenderScale(pageWidthPt: number, pageHeightPt: number, scanDpi?: number): number {
  if (!(pageWidthPt > 0 && pageHeightPt > 0)) throw new Error(`ocrRenderScale: the page size must be positive (got ${pageWidthPt}×${pageHeightPt})`);
  const dpi = Math.min(OCR_TARGET_DPI, Math.max(OCR_BASE_DPI, scanDpi !== undefined && scanDpi > 0 ? scanDpi : OCR_BASE_DPI));
  const fits = (s: number) => {
    const w = Math.ceil(pageWidthPt * s);
    const h = Math.ceil(pageHeightPt * s);
    return w <= OCR_MAX_CANVAS_SIDE_PX && h <= OCR_MAX_CANVAS_SIDE_PX && w * h <= OCR_MAX_CANVAS_AREA_PX;
  };
  const wanted = Math.min(dpi / 72, OCR_MAX_CANVAS_SIDE_PX / Math.max(pageWidthPt, pageHeightPt), Math.sqrt(OCR_MAX_CANVAS_AREA_PX / (pageWidthPt * pageHeightPt)));
  let thousandths = Math.floor(wanted * 1000);
  while (thousandths > 1 && !fits(thousandths / 1000)) thousandths -= 1;
  return thousandths / 1000;
}

/** Whether a page is read at a REDUCED resolution: below `OCR_BASE_DPI`, the
 * 216 dpi the app always used, because the canvas caps forced
 * `ocrRenderScale` down that far — an oversized scan, read worse than any
 * page was before, and the preview says so (a legal page at 293 dpi or a
 * tabloid at 241 is not reduced). */
export function ocrScaleReduced(scale: number): boolean {
  return scale * 72 < OCR_BASE_DPI;
}

/** A pixel box as the engine reports it (image pixels, y down). */
export interface OcrBox {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** The structural subset of tesseract.js's `Block` this file reads: lines
 * with their confidence, box and baseline, and the words with theirs. */
export interface OcrBlockLike {
  paragraphs?: {
    lines?: {
      text: string;
      confidence: number;
      bbox?: OcrBox;
      /** The line's baseline from its left end (x0, y0) to its right end
       * (x1, y1), in image pixels; a skewed scan's slopes. */
      baseline?: OcrBox;
      words?: { text: string; confidence: number; bbox: OcrBox }[];
    }[];
  }[];
}

/** A word box as a layout run: the `Run` layout.ts reads (x, y in PDF user
 * units, y UP, width in the same units) plus what OCR knows about it — the
 * engine's confidence in the word and in the line it read it on. */
export interface OcrRun extends Run {
  /** The engine's 0–100 confidence in this word. */
  confidence: number;
  /** The engine's confidence in the line the word came from. */
  lineConfidence: number;
  /** The run's words' boxes together, in the engine image's pixels — what
   * an emitted line's `box` is made of (Batch C answer (5)). */
  box: OcrBox;
}

/** Which figure an emitted line's confidence is (the `confidence` option of
 * `ocrLinesFromPage`): the least of its words' own confidences, or the least
 * of the engine lines' confidences those words were read on. */
export type OcrConfidenceRule = 'min-word' | 'engine-line';

/** The rule the app ships (OCR step 11, 2026-10-09; measured on the bench's
 * flag precision / recall — the DECISIONS row of that date has the numbers):
 * a line is as sure as its least sure word, so one misread digit on an
 * otherwise clean row still flags the row. The engine's line figure averages
 * over the words and let such rows through. */
export const OCR_LINE_CONFIDENCE: OcrConfidenceRule = 'min-word';

/** How wide a gap between two words of one engine line may be, as a share
 * of the line's height (ascender to descender), for the two to be one PHRASE
 * run (OCR step 11, 2026-10-09). Measured on the pinned pages
 * (tests/fixtures/ocr-scans/): a word space is 0.2–0.5 of the line height
 * (3–5 units at 8–11 pt — the ink boxes add the letters' side bearings to the
 * space itself), a table's cell gap 0.75 or more (7.2–12 units), nothing in
 * between; 0.55 sits in the gap. A run per PHRASE, not per word, is what a
 * text PDF gives the layout stage (pdfjs emits "College of Science" as one
 * item): `dropWatermarks` keys on a run's whole text, and per-word runs made
 * "Science" — printed in two columns and a header line, twelve times at four
 * x positions on the Banner page — look like a watermark tile and vanish
 * from "Science of Data Models". The phrase's width spans its words, its
 * confidence is its least confident word's, and the cell boundary stays a
 * boundary between runs for the layout's column and spacing tests. */
export const WORD_SPACE_SHARE = 0.55;

/** The wider share two TITLE WORDS may be apart and still be one phrase (OCR
 * step 11, later the same day). In a monospace face — Courier, the face many
 * registrars print official transcripts in; the app's own scan fixture sets
 * its course rows in DejaVu Sans Mono — a word space is a whole character
 * cell, 0.8–0.9 of the line height once the letters' side bearings are added,
 * and two cells (a two-space cell gap) 1.7 or more; `WORD_SPACE_SHARE` alone
 * cut "Operating Systems" into "Operating" and "Systems" there, and a phone
 * photo's perspective stretches a proportional title's spaces the same way
 * (0.76–0.96 on the pinned L5 page). A proportional table's cell gaps measure
 * 0.75–0.96 too, but they sit between a title and a NUMBER, a one-letter
 * grade or a code — so the wider share applies only between two words that
 * are letters alone, each of at least two letters and, when all capitals, at
 * least three ("TR", "CR", "NG", "IP" and a one-letter grade never join a
 * title); the narrowest column gap on the pinned pages is 1.14. */
export const TITLE_WORD_SPACE_SHARE = 1.1;

/** A word that may be part of a title phrase under `TITLE_WORD_SPACE_SHARE`:
 * letters (with an apostrophe, a period, a hyphen or an ampersand inside), at
 * least two of them, three when they are all capitals. */
export function titleWord(text: string): boolean {
  if (!/^[A-Za-z][A-Za-z'’.&-]*$/.test(text)) return false;
  const letters = (text.match(/[A-Za-z]/g) ?? []).length;
  return letters >= (text === text.toUpperCase() ? 3 : 2);
}

/** The engine's blocks → the layout's `Run`s, in the page's reading frame
 * (OCR step 11, 2026-10-09). `scale` is pixels per PDF unit (the pdfjs render
 * scale — 3.0 in ocr.ts — or dpi / 72 for a page image), `pageHeightPx` the
 * image height, so x = x0 / scale, width = (x1 − x0) / scale and y is flipped
 * to point UP as layout.ts expects. Every run takes ITS LINE's baseline y —
 * the engine's baseline at the line's middle, so a skewed line's words still
 * sit within the 2-unit tolerance `groupLines` groups by, and two fragments
 * the engine read as separate lines on one baseline merge again. Words a
 * word space apart (`WORD_SPACE_SHARE`; two title words up to
 * `TITLE_WORD_SPACE_SHARE`, a monospace face's space) are one run; a wider
 * gap — a cell boundary, a column gap — ends the run, and the layout stage
 * measures it in the same units as a text PDF's runs (three spaces past 8
 * units). A word
 * with no text (the engine's spacing artefacts) is skipped; a line with no
 * baseline falls back to the bottom of its box, one with no box to its
 * words' tallest. */
export function blocksToRuns(blocks: readonly OcrBlockLike[] | null | undefined, scale: number, pageHeightPx: number): OcrRun[] {
  const runs: OcrRun[] = [];
  if (!(scale > 0)) throw new Error(`blocksToRuns: scale must be positive (got ${scale})`);
  for (const block of blocks ?? []) {
    for (const paragraph of block.paragraphs ?? []) {
      for (const line of paragraph.lines ?? []) {
        const words = (line.words ?? []).map((w) => ({ ...w, text: w.text.replace(/\s+/g, ' ').trim() })).filter((w) => w.text !== '').sort((a, b) => a.bbox.x0 - b.bbox.x0);
        if (words.length === 0) continue;
        const baselinePx = line.baseline !== undefined ? (line.baseline.y0 + line.baseline.y1) / 2 : line.bbox !== undefined ? line.bbox.y1 : Math.max(...words.map((w) => w.bbox.y1));
        const heightPx = line.bbox !== undefined ? line.bbox.y1 - line.bbox.y0 : Math.max(...words.map((w) => w.bbox.y1 - w.bbox.y0));
        const y = (pageHeightPx - baselinePx) / scale;
        let current: OcrRun | undefined;
        let endPx = 0;
        let previous: string | undefined; // the text of the word before this one
        for (const word of words) {
          const gapPx = word.bbox.x0 - endPx;
          const joins = current !== undefined && (gapPx <= WORD_SPACE_SHARE * heightPx || (gapPx <= TITLE_WORD_SPACE_SHARE * heightPx && previous !== undefined && titleWord(previous) && titleWord(word.text)));
          if (current !== undefined && joins) {
            current.text += ` ${word.text}`;
            current.width = Math.max(current.width, word.bbox.x1 / scale - current.x);
            current.confidence = Math.min(current.confidence, word.confidence);
            current.box = unionBox(current.box, word.bbox);
          } else {
            current = { x: word.bbox.x0 / scale, y, text: word.text, width: Math.max(0, word.bbox.x1 - word.bbox.x0) / scale, confidence: word.confidence, lineConfidence: line.confidence, box: { ...word.bbox } };
            runs.push(current);
          }
          endPx = Math.max(endPx, word.bbox.x1);
          previous = word.text;
        }
      }
    }
  }
  return runs;
}

/** The orientation trial (OCR step 12, plan step 2.4): page 1 of a scan is
 * read the way it comes, and when the engine's mean word confidence in that
 * reading is under `OCR_ORIENTATION_TRIAL_SKIP_ABOVE` the page is read again
 * turned a quarter, a half and three quarters (`OCR_TRIAL_TURNS`, degrees
 * clockwise); a turned reading wins only when it beats the reading as it
 * came by `OCR_ORIENTATION_TRIAL_MARGIN` points, and the winning turn is
 * applied to every later page. A sideways or upside-down scan read nothing
 * before (0 rows at every L6 level of the bench); turned, it reads as its
 * upright self. Both figures are the measurement's (the DECISIONS row of
 * that date, 62 seeds × L2 / L5 / L6-90 / L6-180 with all four turns read):
 * an upright page scores 70 or more nine times in ten (median 89.9) and a
 * page the wrong way round never more than 54.6, so the exit at 70 keeps a
 * 15-point margin and spares nine pages in ten the three extra recognitions;
 * the right turn won by a median of 45.8 points and by 11.3 or more on
 * every page but a form that reads junk every way, while the two upright
 * pages a turn "beat" (both junk, every reading 19–25) won by 1.5 and 3.5 —
 * the margin of 5 sits between. */
export const OCR_TRIAL_TURNS = [90, 180, 270] as const;
export const OCR_ORIENTATION_TRIAL_SKIP_ABOVE = 70;
/** A page whose reading's mean word confidence is under this is read a
 * second time from a cleaned copy (src/transcript/ocr-clean.ts: light grey,
 * colour that is not ink, ruling lines), and the clearer reading — the
 * higher mean confidence — is kept (2026-12-09: a watermarked scan read 3 of
 * its 11 rows, at a mean word confidence of 83 — the figure does not show a
 * watermark's damage, hence the high bar — and all 11 cleaned; a gridded one
 * read none, and rows cleaned; a clean scan that read worse cleaned keeps its
 * first reading). The cleaned copy is only read: the scanned-line strips
 * keep the page as it was. */
export const OCR_CLEAN_RETRY_BELOW = 90;
/** …and one still under this after that is read a third time, from a copy
 * of its dark ink alone (ocr-clean.ts `darkInkOnly`, DARK_INK_BELOW): the
 * clearest of the three readings is kept. */
export const OCR_DARK_INK_RETRY_BELOW = 60;
/** On a page read part by part (ruled tables side by side, `ruledPanelRegions`)
 * the cleaned copy is read part by part too, and a part takes its cleaned
 * reading only when that reads clearly better — by this many points of mean
 * word confidence (red-team RT-286, 2026-12-11). Parts are laid out as pages of
 * their own but the parser reads the record whole, so a table swapped for a
 * reading that is barely "clearer" can still cost rows: on the e2e's panel
 * scan a table read +1.9 cleaned with two of its "I"s thinned away, which
 * also broke another table's three-line title; red seals on the heading and
 * the foot read +11.5 and +14.7 cleaned. The margin is the orientation
 * trial's, which sits between such figures for the same reason. */
export const OCR_CLEAN_PART_MARGIN = 5;
export const OCR_ORIENTATION_TRIAL_MARGIN = 5;

/** The mean of the engine's word confidences over a page's blocks (blank
 * words skipped; 0 for a page with no word): the figure the orientation
 * trial compares (OCR step 12, plan step 2.4) — a page read the right way
 * up scores far above the same page read sideways or upside down. */
export function meanWordConfidence(blocks: readonly OcrBlockLike[] | null | undefined): number {
  let sum = 0;
  let n = 0;
  for (const block of blocks ?? []) {
    for (const paragraph of block.paragraphs ?? []) {
      for (const line of paragraph.lines ?? []) {
        for (const word of line.words ?? []) {
          if (word.text.trim() === '') continue;
          sum += word.confidence;
          n += 1;
        }
      }
    }
  }
  return n === 0 ? 0 : sum / n;
}

// ---------------------------------------------------------------------------
// Ruled panels (DGS 2026-12-07: a 150-dpi scan whose every page prints three
// course tables side by side, each "Type   Course Title   Credits   Grade",
// with ruled lines between them). Read as one page, the engine strings each
// row across all three tables into one line, and where the rows of the
// tables do not line up — a two-line title in one, a term's totals in the
// next — the words it puts on one line stand at different heights and it
// misreads them: the page read no course at all. Each table read on its own
// reads as a one-column page does. So a page whose ruled lines cut it into
// such tables is read in parts: the part above the tables, each table, and
// the part below them, every part as a page of its own (the engine is given
// each part as its own image; told to read a rectangle of the whole page, it
// read the part above the tables as noise), and the parts' lines are put
// together in reading order — the tables left to right, as a two-column page
// is read column by column.
// ---------------------------------------------------------------------------

/** A part of a page image the engine reads on its own, in the image's pixels:
 * x0 ≤ x < x1, y0 ≤ y < y1. */
export interface OcrRegion {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  /** A photographed page's table (`photographedPanelRegions`): for each row of
   * the part, the columns from ≤ x < to (in the part's own pixels) inside the
   * table's slanted lines; every pixel outside them is painted paper before
   * the part is read (`maskOutsideKeep`). Absent: the whole rectangle is read. */
  keep?: readonly (readonly [number, number])[];
}

/** A pixel whose colour channels differ by this much or more, inside a
 * photographed page's table, is a pen's mark drawn over the print (a box
 * drawn round a row in red): painted paper before the part is read, so its
 * strokes are never read as letters. Print is black or grey (DGS 2026-12-25). */
export const OCR_PEN_TINT = 80;

/** A part's pixels (four bytes each, as a canvas's ImageData) outside its
 * keep ranges, and its pen marks (`OCR_PEN_TINT`), painted white. A row with
 * no range is kept whole. */
export function maskOutsideKeep(data: Uint8ClampedArray, width: number, height: number, keep: readonly (readonly [number, number])[]): void {
  for (let y = 0; y < height; y++) {
    const range = keep[y];
    const from = range === undefined ? 0 : Math.max(0, range[0]);
    const to = range === undefined ? width : Math.min(width, range[1]);
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      const r = data[i]!, g = data[i + 1]!, b = data[i + 2]!;
      if (x >= from && x < to && Math.max(r, g, b) - Math.min(r, g, b) < OCR_PEN_TINT) continue;
      data[i] = data[i + 1] = data[i + 2] = 255;
    }
  }
}

/** A ruled line between tables runs down at least this share of the page. */
export const OCR_PANEL_RULE_SHARE = 0.25;
/** Each table is at least this share of the page wide — a grid's ruled
 * columns (a credits column, a grade column) are far narrower — and */
export const OCR_PANEL_MIN_WIDTH_SHARE = 0.18;
/** the widest table at most this many times the narrowest: tables printed
 * side by side are one table repeated, a grid's columns are not. */
export const OCR_PANEL_WIDTH_RATIO = 1.35;

/** The parts of a page image to read one at a time when ruled lines cut it
 * into tables side by side (above), or undefined for a page to read whole.
 * `rgba` is the image's pixels, four bytes each (a canvas's ImageData). A
 * ruled line is a column of dark pixels (under half brightness) running
 * `OCR_PANEL_RULE_SHARE` of the height or more — gaps of a few pixels, a
 * scan's dropouts, bridged — a few pixels wide. Three such lines or more
 * (the outer two the tables' frame) cut the page into tables; each lies
 * between two neighbouring lines, as tall as both run together, and the
 * tables must line up: all of them `OCR_PANEL_MIN_WIDTH_SHARE` of the page
 * wide or more, within `OCR_PANEL_WIDTH_RATIO` of each other, and starting and
 * ending within 2 % of the page's height of each other. A page those lines do
 * not cut so may be a photograph of one (`photographedPanelRegions`). Anything
 * else — a page with no such lines, one line down the middle, a grid's
 * columns, a frame alone — is read whole, as before. The parts come back in
 * reading order: the strip above the tables, each table (a few pixels inside
 * its lines), the strip below — an empty strip left out. */
export function ruledPanelRegions(rgba: ArrayLike<number>, width: number, height: number): OcrRegion[] | undefined {
  if (!(width >= 200 && height >= 200) || rgba.length < width * height * 4) return undefined;
  // The longest dark run down each column, read row by row (memory order).
  const gap = Math.max(2, Math.round(height * 0.003));
  const start = new Int32Array(width).fill(-1);
  const lastDark = new Int32Array(width).fill(-1);
  const bestLen = new Int32Array(width);
  const bestFrom = new Int32Array(width);
  const bestTo = new Int32Array(width);
  for (let y = 0; y < height; y++) {
    let i = y * width * 4;
    for (let x = 0; x < width; x++, i += 4) {
      if (rgba[i]! + rgba[i + 1]! + rgba[i + 2]! >= 384) continue;
      if (start[x]! < 0 || y - lastDark[x]! > gap + 1) start[x] = y;
      lastDark[x] = y;
      const len = y - start[x]! + 1;
      if (len > bestLen[x]!) {
        bestLen[x] = len;
        bestFrom[x] = start[x]!;
        bestTo[x] = y;
      }
    }
  }
  // Neighbouring columns of such runs are one ruled line.
  const minLen = height * OCR_PANEL_RULE_SHARE;
  const maxRuleWidth = Math.max(6, Math.round(width * 0.008));
  const rules: { x0: number; x1: number; top: number; bottom: number }[] = [];
  for (let x = 0; x < width; x++) {
    if (bestLen[x]! < minLen) continue;
    const last = rules[rules.length - 1];
    if (last !== undefined && x - last.x1 <= 2) {
      last.x1 = x;
      last.top = Math.min(last.top, bestFrom[x]!);
      last.bottom = Math.max(last.bottom, bestTo[x]!);
    } else rules.push({ x0: x, x1: x, top: bestFrom[x]!, bottom: bestTo[x]! });
  }
  if (rules.length < 3 || rules.some((r) => r.x1 - r.x0 + 1 > maxRuleWidth)) return photographedPanelRegions(rgba, width, height);
  const panels = rules.slice(1).map((r, k) => {
    const left = rules[k]!;
    return { x0: left.x1 + 1, x1: r.x0, top: Math.max(left.top, r.top), bottom: Math.min(left.bottom, r.bottom) };
  });
  return panelRegions(panels, width, height) ?? photographedPanelRegions(rgba, width, height);
}

// ---------------------------------------------------------------------------
// A photographed page (DGS 2026-12-25: a phone's photographs of a record
// printing each page's courses in two tables side by side, read as one
// table, most rows lost). On a photograph the paper is grey, not white, so
// its ruled lines are often lighter than the scan's half brightness; the
// page is turned a little, so a line drifts sideways down its length; the
// photo's own edges are lines too; and a pen's box drawn round a row in red
// crosses a line. So, where `ruledPanelRegions` finds no tables, the lines are
// looked for again against the photograph's own paper:
//  - ink is a pixel darker than `OCR_PHOTO_INK_SHARE` of the paper (the
//    median of the page's pixels), and neutral — its channels within
//    `OCR_PHOTO_INK_TINT` of each other; a coloured pixel (the pen) carries a
//    line's run across it, never starts one;
//  - a line may move one column per row, and in all at most 2 % of its
//    length sideways (a page turned under about a degree);
//  - lines outside the tables (the photo's edges, a margin) may be left over
//    only beside the outermost table's frame line, near the page's edge;
//  - the tables then line up as on a scan (`panelRegions`), and a dividing
//    line may not go on above or below them (`OCR_PANEL_STACKED_SHARE`): a
//    line ruling one of several tables stacked down the page (a memo's year
//    blocks) divides no page into panels.
// Each table is read as the rectangle around it with every pixel outside its
// own lines, row by row, painted paper (`OcrRegion.keep`): a turned page's
// line would otherwise cut into the first letters of the column beside it.
// ---------------------------------------------------------------------------

/** On a photographed page, a pixel darker than this share of the paper's
 * brightness is ink. */
export const OCR_PHOTO_INK_SHARE = 0.7;
/** Ink whose colour channels differ by less than this is print (black or
 * grey); more, a pen's colour. */
export const OCR_PHOTO_INK_TINT = 48;
/** A dividing line that goes on, above or below its tables, for this share of
 * the page's height rules a table stacked on them: the page is read whole. */
export const OCR_PANEL_STACKED_SHARE = 0.08;

/** The tables side by side of a photographed page (above), each with its
 * keep ranges, or undefined. */
function photographedPanelRegions(rgba: ArrayLike<number>, width: number, height: number): OcrRegion[] | undefined {
  const gap = Math.max(2, Math.round(height * 0.003));
  // The paper's brightness: the median of a sample of the page's pixels.
  const sample: number[] = [];
  for (let k = 0; k < width * height; k += 97) sample.push(rgba[k * 4]! + rgba[k * 4 + 1]! + rgba[k * 4 + 2]!);
  sample.sort((p, q) => p - q);
  const paper = sample[sample.length >> 1] ?? 765;
  const darkBelow = paper * OCR_PHOTO_INK_SHARE;
  // The longest run down the page through each column, a run passing from a
  // column to its neighbour as a turned line does: each ink pixel carries on
  // the earliest-started run of the three columns above it (within the gap).
  const last = new Int32Array(width).fill(-(1 << 30));
  const runStart = new Int32Array(width);
  const runStartX = new Int32Array(width);
  const nextStart = new Int32Array(width);
  const nextStartX = new Int32Array(width);
  const kind = new Uint8Array(width); // 0 paper, 1 print, 2 a pen's colour carrying a run
  const bestLen = new Int32Array(width);
  const bestFrom = new Int32Array(width);
  const bestTo = new Int32Array(width);
  const bestX0 = new Int32Array(width);
  for (let y = 0; y < height; y++) {
    let i = y * width * 4;
    for (let x = 0; x < width; x++, i += 4) {
      const r = rgba[i]!, g = rgba[i + 1]!, b = rgba[i + 2]!;
      kind[x] = 0;
      if (r + g + b >= darkBelow) continue;
      if (Math.max(r, g, b) - Math.min(r, g, b) >= OCR_PHOTO_INK_TINT) {
        // A pen's stroke across a line carries on that column's own run only.
        if (y - last[x]! <= gap + 1) {
          kind[x] = 2;
          nextStart[x] = runStart[x]!;
          nextStartX[x] = runStartX[x]!;
        }
        continue;
      }
      kind[x] = 1;
      let s = y;
      let sx = x;
      // Straight down first: a wide band of ink (a photocopy's dark edge)
      // carries each column's own run, and drifts nowhere.
      for (const c of [x, x - 1, x + 1]) {
        if (c < 0 || c >= width || y - last[c]! > gap + 1) continue;
        if (runStart[c]! < s) {
          s = runStart[c]!;
          sx = runStartX[c]!;
        }
      }
      nextStart[x] = s;
      nextStartX[x] = sx;
    }
    for (let x = 0; x < width; x++) {
      if (kind[x] === 0) continue;
      runStart[x] = nextStart[x]!;
      runStartX[x] = nextStartX[x]!;
      last[x] = y;
      if (kind[x] === 2) continue;
      const len = y - runStart[x]! + 1;
      if (len > bestLen[x]!) {
        bestLen[x] = len;
        bestFrom[x] = runStart[x]!;
        bestTo[x] = y;
        bestX0[x] = runStartX[x]!;
      }
    }
  }
  // Neighbouring columns of such runs are one line; how far it drifts
  // sideways is part of how wide it may be.
  const minLen = height * OCR_PANEL_RULE_SHARE;
  const maxRuleWidth = Math.max(6, Math.round(width * 0.008));
  const rules: { x0: number; x1: number; minX: number; maxX: number; drift: number; top: number; bottom: number; best: number }[] = [];
  for (let x = 0; x < width; x++) {
    const len = bestLen[x]!;
    const drift = Math.abs(x - bestX0[x]!);
    if (len < minLen || drift > len * 0.02) continue;
    const r = rules[rules.length - 1];
    if (r !== undefined && x - r.x1 <= 2) {
      // The line runs where its longest run does: a second run beside it
      // (the line going on after a break, a little aside) is not its extent.
      if (len > bestLen[r.best]!) {
        r.best = x;
        r.top = bestFrom[x]!;
        r.bottom = bestTo[x]!;
      }
      r.x1 = x;
      r.minX = Math.min(r.minX, x, bestX0[x]!);
      r.maxX = Math.max(r.maxX, x, bestX0[x]!);
      r.drift = Math.max(r.drift, drift);
    } else rules.push({ x0: x, x1: x, minX: Math.min(x, bestX0[x]!), maxX: Math.max(x, bestX0[x]!), drift, top: bestFrom[x]!, bottom: bestTo[x]!, best: x });
  }
  // The widest run of neighbouring lines that cuts the page into tables.
  const n = rules.length;
  for (let span = n - 1; span >= 2; span--) {
    for (let i = 0; i + span < n; i++) {
      const j = i + span;
      const chosen = rules.slice(i, j + 1);
      if (chosen.some((r) => r.x1 - r.x0 + 1 > maxRuleWidth + r.drift)) continue;
      // Lines left over only beside the frame, near the page's edge.
      if (i > 0 && chosen[0]!.minX >= width * OCR_PANEL_MIN_WIDTH_SHARE) continue;
      if (j < n - 1 && width - chosen[span]!.maxX >= width * OCR_PANEL_MIN_WIDTH_SHARE) continue;
      const panels = chosen.slice(1).map((r, k) => {
        const left = chosen[k]!;
        return { x0: left.maxX + 1, x1: r.minX, top: Math.max(left.top, r.top), bottom: Math.min(left.bottom, r.bottom) };
      });
      const out = panelRegions(panels, width, height);
      if (out === undefined) continue;
      const tablesTop = out.find((r) => r.x0 > 0)!.y0;
      const tablesEnd = out.find((r) => r.x0 > 0)!.y1;
      const stacked = chosen.slice(1, -1).some((r) => {
        const above = bandRun(rgba, width, darkBelow, gap, r.minX - 4, r.maxX + 4, 0, Math.max(0, tablesTop - 4 * gap));
        const below = bandRun(rgba, width, darkBelow, gap, r.minX - 4, r.maxX + 4, Math.min(height, tablesEnd + 4 * gap), height);
        return Math.max(above, below) >= height * OCR_PANEL_STACKED_SHARE;
      });
      if (stacked) continue;
      // Each table between its two lines as they lie on each row.
      const paths = chosen.map((r) => linePath(rgba, width, height, darkBelow, r.minX - 4, r.maxX + 4, tablesTop, tablesEnd));
      const rows = tablesEnd - tablesTop;
      const tables: OcrRegion[] = [];
      for (let k = 0; k + 1 < paths.length; k++) {
        const left = paths[k]!;
        const right = paths[k + 1]!;
        let x0 = width;
        let x1 = 0;
        for (let y = 0; y < rows; y++) {
          x0 = Math.min(x0, left.right[y]! + 1);
          x1 = Math.max(x1, right.left[y]!);
        }
        const keep: [number, number][] = [];
        for (let y = 0; y < rows; y++) keep.push([left.right[y]! + 1 - x0, right.left[y]! - x0]);
        tables.push({ x0, y0: tablesTop, x1, y1: tablesEnd, keep });
      }
      const above = out.find((r) => r.x0 === 0 && r.y1 === tablesTop);
      const below = out.find((r) => r.x0 === 0 && r.y0 === tablesEnd);
      return [...(above ? [above] : []), ...tables, ...(below ? [below] : [])];
    }
  }
  return undefined;
}

/** The longest line of print (`photographedPanelRegions`' ink, neutral) down
 * the band x0 ≤ x ≤ x1, y0 ≤ y < y1 — moving a column a row at most, breaks
 * of `gap` rows bridged. Text makes no such line longer than a few of its
 * own rows. */
function bandRun(rgba: ArrayLike<number>, width: number, darkBelow: number, gap: number, x0: number, x1: number, y0: number, y1: number): number {
  const lo = Math.max(0, x0);
  const hi = Math.min(width - 1, x1);
  if (hi < lo || y1 <= y0) return 0;
  const n = hi - lo + 1;
  const last = new Int32Array(n).fill(-(1 << 30));
  const runStart = new Int32Array(n);
  const nextStart = new Int32Array(n);
  const ink = new Uint8Array(n);
  let best = 0;
  for (let y = y0; y < y1; y++) {
    for (let k = 0; k < n; k++) {
      const i = (y * width + lo + k) * 4;
      const r = rgba[i]!, g = rgba[i + 1]!, b = rgba[i + 2]!;
      ink[k] = r + g + b < darkBelow && Math.max(r, g, b) - Math.min(r, g, b) < OCR_PHOTO_INK_TINT ? 1 : 0;
      if (!ink[k]) continue;
      let s = y;
      for (let c = k - 1; c <= k + 1; c++) if (c >= 0 && c < n && y - last[c]! <= gap + 1 && runStart[c]! < s) s = runStart[c]!;
      nextStart[k] = s;
    }
    for (let k = 0; k < n; k++) {
      if (!ink[k]) continue;
      runStart[k] = nextStart[k]!;
      last[k] = y;
      best = Math.max(best, y - runStart[k]! + 1);
    }
  }
  return best;
}

/** A photographed page's line, followed down its band bandX0 ≤ x ≤ bandX1:
 * its left and right edge on each row y0 ≤ y < y1 (indexed from y0), two
 * pixels of margin each side. The line's longest run is traced back pixel by
 * pixel; rows where it is not seen (a break, a pen's box over it) take its
 * column in between, rows past its ends the nearest end's; its edges are the
 * ink around that column where that ink is no wider than the line (its
 * median width), else the line's width centred there. */
function linePath(rgba: ArrayLike<number>, width: number, height: number, darkBelow: number, bandX0: number, bandX1: number, y0: number, y1: number): { left: Int32Array; right: Int32Array } {
  const gap = Math.max(2, Math.round(height * 0.003));
  const bx0 = Math.max(0, bandX0);
  const bx1 = Math.min(width - 1, bandX1);
  const bw = bx1 - bx0 + 1;
  /** 0 paper, 1 print, 2 a pen's colour. */
  const kindOf = (x: number, y: number): number => {
    const i = (y * width + x) * 4;
    const r = rgba[i]!, g = rgba[i + 1]!, b = rgba[i + 2]!;
    if (r + g + b >= darkBelow) return 0;
    return Math.max(r, g, b) - Math.min(r, g, b) < OCR_PHOTO_INK_TINT ? 1 : 2;
  };
  // The run each pixel carries on: the column and row it came from.
  const fromCol = new Int8Array(height * bw);
  const fromRow = new Int32Array(height * bw).fill(-1);
  const runStart = new Int32Array(bw);
  const last = new Int32Array(bw).fill(-(1 << 30));
  const nextStart = new Int32Array(bw);
  const kind = new Uint8Array(bw);
  let bestLen = 0;
  let bestEnd = -1;
  for (let y = 0; y < height; y++) {
    for (let c = 0; c < bw; c++) {
      const k = kindOf(bx0 + c, y);
      kind[c] = 0;
      if (k === 0) continue;
      let s = y;
      let pc = 0;
      let pr = -1;
      // A pen's pixel carries on its own column's run only.
      for (const d of k === 1 ? [0, -1, 1] : [0]) {
        const cc = c + d;
        if (cc < 0 || cc >= bw || y - last[cc]! > gap + 1) continue;
        if (runStart[cc]! < s) {
          s = runStart[cc]!;
          pc = d;
          pr = last[cc]!;
        }
      }
      if (k === 2 && pr < 0) continue;
      kind[c] = k;
      nextStart[c] = s;
      fromCol[y * bw + c] = pc;
      fromRow[y * bw + c] = pr;
    }
    for (let c = 0; c < bw; c++) {
      if (kind[c] === 0) continue;
      runStart[c] = nextStart[c]!;
      last[c] = y;
      if (kind[c] === 1 && y - runStart[c]! + 1 > bestLen) {
        bestLen = y - runStart[c]! + 1;
        bestEnd = y * bw + c;
      }
    }
  }
  // Back along the longest run: the line's column on each row it was seen.
  const at = new Float64Array(height).fill(NaN);
  for (let cell = bestEnd; cell >= 0; ) {
    const y = Math.floor(cell / bw);
    const c = cell % bw;
    at[y] = bx0 + c;
    const pr = fromRow[cell]!;
    if (pr < 0) break;
    cell = pr * bw + c + fromCol[cell]!;
  }
  let prevY = -1;
  for (let y = 0; y < height; y++) {
    if (Number.isNaN(at[y]!)) continue;
    if (prevY < 0) for (let q = 0; q < y; q++) at[q] = at[y]!;
    else for (let q = prevY + 1; q < y; q++) at[q] = at[prevY]! + ((at[y]! - at[prevY]!) * (q - prevY)) / (y - prevY);
    prevY = y;
  }
  if (prevY < 0) at.fill((bx0 + bx1) / 2);
  else for (let q = prevY + 1; q < height; q++) at[q] = at[prevY]!;
  // The ink around the line on each row, and the line's own width.
  const rows = y1 - y0;
  const runL = new Int32Array(rows);
  const runR = new Int32Array(rows);
  const widths: number[] = [];
  for (let k = 0; k < rows; k++) {
    const y = y0 + k;
    const x = Math.round(at[y]!);
    if (kindOf(x, y) !== 1) {
      runL[k] = -1;
      continue;
    }
    let l = x;
    let r = x;
    while (l - 1 >= 0 && kindOf(l - 1, y) === 1 && x - l < 60) l--;
    while (r + 1 < width && kindOf(r + 1, y) === 1 && r - x < 60) r++;
    runL[k] = l;
    runR[k] = r;
    widths.push(r - l + 1);
  }
  widths.sort((p, q) => p - q);
  const thick = widths[widths.length >> 1] ?? 3;
  const left = new Int32Array(rows);
  const right = new Int32Array(rows);
  for (let k = 0; k < rows; k++) {
    const own = runL[k]! >= 0 && runR[k]! - runL[k]! + 1 <= thick + 3;
    left[k] = (own ? runL[k]! : Math.floor(at[y0 + k]! - thick / 2)) - 2;
    right[k] = (own ? runR[k]! : Math.ceil(at[y0 + k]! + thick / 2)) + 2;
  }
  return { left, right };
}

/** Tables between ruled lines (`ruledPanelRegions`, `photographedPanelRegions`)
 * → the parts to read, or undefined when they do not line up: each table
 * `OCR_PANEL_MIN_WIDTH_SHARE` of the page wide or more, within
 * `OCR_PANEL_WIDTH_RATIO` of each other, `OCR_PANEL_RULE_SHARE` of the height
 * tall, starting and ending within 2 % of the height of each other. */
function panelRegions(panels: { x0: number; x1: number; top: number; bottom: number }[], width: number, height: number): OcrRegion[] | undefined {
  const minLen = height * OCR_PANEL_RULE_SHARE;
  const widths = panels.map((p) => p.x1 - p.x0);
  if (Math.min(...widths) < width * OCR_PANEL_MIN_WIDTH_SHARE || Math.max(...widths) > Math.min(...widths) * OCR_PANEL_WIDTH_RATIO) return undefined;
  const top = Math.max(...panels.map((p) => p.top));
  const bottom = Math.min(...panels.map((p) => p.bottom));
  const slack = height * 0.02;
  if (bottom - top < minLen || panels.some((p) => p.top < top - slack || p.bottom > bottom + slack)) return undefined;
  // A few pixels inside each ruled line, so no line is read as an "l" or a "|".
  const inset = 3;
  const out: OcrRegion[] = [];
  if (top > inset) out.push({ x0: 0, y0: 0, x1: width, y1: top });
  for (const p of panels) out.push({ x0: p.x0 + inset, y0: top, x1: p.x1 - inset, y1: bottom + 1 });
  if (height - (bottom + 1) > inset) out.push({ x0: 0, y0: bottom + 1, x1: width, y1: height });
  return out;
}

/** A page read part by part (`ruledPanelRegions`) → its lines: each part laid
 * out as a page of its own (`ocrPageLayout`, or the caller's `layout` — the
 * bench's other line builders), each line's box moved from the part's pixels
 * to the page's (the preview crops the scanned line from the page), the
 * parts in the order given. No column layout is handed to the next page: a
 * part is no column of it. */
export function ocrRegionsLayout(
  reads: readonly { region: OcrRegion; blocks: readonly OcrBlockLike[] | null | undefined }[],
  scale: number,
  options: { confidence?: OcrConfidenceRule; layout?: (blocks: readonly OcrBlockLike[] | null | undefined, width: number, height: number) => { lines: OcrLine[] } } = {},
): { lines: OcrLine[] } {
  const layout = options.layout ?? ((blocks, width, height) => ocrPageLayout(blocks, width, height, scale, options.confidence !== undefined ? { confidence: options.confidence } : {}));
  const lines: OcrLine[] = [];
  for (const { region, blocks } of reads) {
    for (const line of layout(blocks, region.x1 - region.x0, region.y1 - region.y0).lines) {
      const box = line.box;
      const moved = line.runs?.map((r) => ({ ...r, x0: r.x0 + region.x0, x1: r.x1 + region.x0 }));
      lines.push({ ...line, ...(box !== undefined ? { box: { x0: box.x0 + region.x0, y0: box.y0 + region.y0, x1: box.x1 + region.x0, y1: box.y1 + region.y0 } } : {}), ...(moved !== undefined ? { runs: moved } : {}) });
    }
  }
  return { lines };
}

/** A page's blocks → the lines the parser reads, with the column layout the
 * page was read by (handed to the NEXT page, as src/transcript/pdf.ts hands a
 * text PDF's — a short last page may split by it; F4, 2026-10-09). The page
 * break between pages (an empty line) is the caller's, like pdfToLines. */
export function ocrPageLayout(
  blocks: readonly OcrBlockLike[] | null | undefined,
  canvasWidth: number,
  canvasHeight: number,
  scale: number,
  options: { hint?: ColumnHint; confidence?: OcrConfidenceRule } = {},
): { lines: OcrLine[]; hint?: ColumnHint } {
  const rule = options.confidence ?? OCR_LINE_CONFIDENCE;
  const runs = blocksToRuns(blocks, scale, canvasHeight);
  const read = pageLayout(runs, canvasWidth / scale, options.hint);
  const lines: OcrLine[] = [];
  for (let i = 0; i < read.lines.length; i++) {
    const text = read.lines[i]!;
    if (text === '') continue;
    const lineRuns = read.lineRuns[i] ?? [];
    const box = lineBox(lineRuns);
    const runs = lineRuns.filter((r): r is OcrRun => isOcrRun(r) && r.box !== undefined).map((r) => ({ text: r.text, x0: r.box.x0, x1: r.box.x1 })).sort((a, b) => a.x0 - b.x0);
    lines.push({ text, confidence: lineConfidence(lineRuns, rule), ...(box !== undefined ? { box } : {}), ...(runs.length > 0 ? { runs } : {}) });
  }
  return { lines, ...(read.hint !== undefined ? { hint: read.hint } : {}) };
}

/** The smallest box holding both. */
function unionBox(a: OcrBox, b: OcrBox): OcrBox {
  return { x0: Math.min(a.x0, b.x0), y0: Math.min(a.y0, b.y0), x1: Math.max(a.x1, b.x1), y1: Math.max(a.y1, b.y1) };
}

/** The pixel box of an emitted line: its engine runs' boxes together, or
 * undefined when no run of it came from the engine. */
function lineBox(runs: readonly Run[]): OcrBox | undefined {
  let box: OcrBox | undefined;
  for (const r of runs) if (isOcrRun(r) && r.box !== undefined) box = box === undefined ? { ...r.box } : unionBox(box, r.box);
  return box;
}

/** `ocrPageLayout` for a single page read on its own: just the lines. */
export function ocrLinesFromPage(blocks: readonly OcrBlockLike[] | null | undefined, canvasWidth: number, canvasHeight: number, scale: number, confidence?: OcrConfidenceRule): OcrLine[] {
  return ocrPageLayout(blocks, canvasWidth, canvasHeight, scale, confidence !== undefined ? { confidence } : {}).lines;
}

/** The confidence of an emitted line from the runs that made it. The runs
 * are the very objects `blocksToRuns` built (layout.ts never copies them),
 * so each still carries its word's figures; a line none of whose runs does —
 * only the institution line a watermark contributes, which the engine never
 * reads anyway — gets 0: a line the engine did not vouch for is flagged,
 * never trusted ("never guess"). */
function lineConfidence(runs: readonly Run[], rule: OcrConfidenceRule): number {
  let least: number | undefined;
  for (const r of runs) {
    if (!isOcrRun(r)) continue;
    const c = rule === 'min-word' ? r.confidence : r.lineConfidence;
    if (least === undefined || c < least) least = c;
  }
  return least ?? 0;
}

function isOcrRun(r: Run): r is OcrRun {
  return typeof (r as OcrRun).confidence === 'number' && typeof (r as OcrRun).lineConfidence === 'number';
}

/** A line's text as OCR steps 9–10 shipped it: the ENGINE's line, every run
 * of whitespace (its line break included) collapsed to one space, both ends
 * trimmed. Kept for the bench's `--engine-lines` knob (the step-10 builder,
 * `linesFromBlocks`), so a later A/B against the engine's own lines needs no
 * git archaeology; the app reads word boxes (`ocrPageLayout`). */
export function ocrLineText(raw: string): string {
  return raw.replace(/\s+/g, ' ').trim();
}

/** The variant OCR step 10 measured and did not adopt: the engine's line
 * break removed, the ends trimmed, every INNER space kept. The bench's
 * runner uses it under `--interword`; the app does not. */
export function ocrKeepSpaces(raw: string): string {
  return raw.replace(/[\r\n]+/g, ' ').trim();
}

/** The line builder OCR steps 9–10 shipped and step 11 replaced: the engine's
 * own lines in its own order, each through `ocrLineText`, with the LINE's
 * confidence. The bench runs it under `--engine-lines` (and `--interword`,
 * through `ocrKeepSpaces`); nothing in the app calls it. */
export function linesFromBlocks(blocks: readonly OcrBlockLike[] | null | undefined, lineText: (raw: string) => string = ocrLineText): OcrLine[] {
  const lines: OcrLine[] = [];
  for (const block of blocks ?? []) {
    for (const paragraph of block.paragraphs ?? []) {
      for (const line of paragraph.lines ?? []) {
        const text = lineText(line.text);
        if (text !== '') lines.push({ text, confidence: line.confidence });
      }
    }
  }
  return lines;
}

/** The engine's progress messages while it starts — the worker, the core and
 * the English model loading — shown as the start (red-team RT-119,
 * 2026-12-11). The engine sends them for its whole life, "recognizing text"
 * through every page read: those said "Starting the text reader (first time
 * downloads ~7 MB)… 67%" over the line's "Reading page 1 of 1", a download
 * that seemed to fail and start again. Once the engine has started, the page
 * labels the reader sets stand. */
export function startupProgress(onProgress: ((p: { label: string; percent: number }) => void) | undefined, started: () => boolean): (m: { status?: string; progress?: number }) => void {
  return (m) => {
    if (!onProgress || started() || m.status === undefined || m.status === 'recognizing text') return;
    if (m.progress !== undefined && m.progress < 1) onProgress({ label: 'Starting the text reader (first time downloads ~7 MB)', percent: Math.round(m.progress * 100) });
  };
}
