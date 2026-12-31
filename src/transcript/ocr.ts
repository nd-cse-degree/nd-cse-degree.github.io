// Opt-in OCR for scanned transcripts (DGS decision 2026-09-02): approximate,
// ENGLISH-LANGUAGE TRANSCRIPTS ONLY, and entirely in the student's browser.
// The worker, the WASM engine and the English model ship with the app
// (public/ocr/, ~6 MB) and load only when a student explicitly chooses OCR —
// or, since DGS 2026-12-07, to read a university's name from the logo of a
// transcript whose text names none (`ocrFirstPageTop`, the top of page 1
// only) — same-origin asset fetches, so nothing about the student leaves the
// browser and the app still makes no external network calls. System-generated PDFs
// remain the encouraged, exact path; this is the fallback for students whose
// university only issues paper.
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs'; // the build pdf.ts uses, whose worker it configures
import './pdf.ts'; // configures pdfjs's bundled worker (side effect)
import { pageContext } from './ocr-canvas.ts';
import { cleanScanImage, RULED_PAGE_MIN_RULES, withoutRuleMarks } from './ocr-clean.ts';
import { maskOutsideKeep, meanWordConfidence, type OcrBox, OCR_CLEAN_PART_MARGIN, OCR_CLEAN_RETRY_BELOW, OCR_DARK_INK_RETRY_BELOW, OCR_ENGINE_PARAMETERS, OCR_ORIENTATION_TRIAL_MARGIN, OCR_ORIENTATION_TRIAL_SKIP_ABOVE, OCR_TARGET_DPI, OCR_TRIAL_TURNS, ocrPageLayout, ocrRegionsLayout, ocrRenderScale, ocrScaleReduced, paintedImageSizes, ruledPanelRegions, scanResolution, type ColumnHint, type OcrBlockLike, type OcrLine, type OcrRegion, startupProgress } from './ocr-lines.ts';
import { forgetCachedOcrModel, ocrDownloadError, wasmSimdSupported } from './ocr-start.ts';
import { ocrWorkerUrl } from './ocr-worker.ts';
import { GRID_BLACK_BELOW, GRID_CELL_MARGIN, GRID_LINE_PSM, gridLines, gridScore, gridWorthReading, pageScore, readGrid, ruledTables, withGridLines, type GridEngine, type RuledTable } from './ocr-grid.ts';
import { columnTables, headedBlocks, headedTables, paintPieces, PIECE_PSM, type PieceReader, type Print, printOf, readColumnTables, readHeadedTables, readsCourses } from './ocr-columns.ts';
import type { OcrReducedPage } from './preview-layout.ts';
import { stripPageSize } from './scan-strip.ts';
import { needsTranslationReview, reviewedTranslation } from './ocr-translation.ts';
import { cropOptions, paintTableCrop, reviewPageTables, reviewTable, tableHeading } from './ocr-table-review.ts';
import { eraseCrossingRules, REREAD_PSM, rereadBox, rereadTasks, rereadWords, withRereadWords, type RereadWord } from './ocr-reread.ts';
import { GAP_PSM, gapsOf, hasPrint, headingLines, withHeadingLines } from './ocr-gaps.ts';

export type { OcrLine } from './ocr-lines.ts';
export { lineGeometry } from './ocr-lines.ts';
export type { OcrReducedPage } from './preview-layout.ts';

// pdf.js v6's page renderer uses Map.getOrInsertComputed / getOrInsert — 2025
// JavaScript builtins that Safari and slightly older Chrome/Firefox lack. The
// text-only ND path never renders pages, so only OCR needs these. Guarded
// polyfills, applied once.
/* eslint-disable no-extend-native */
const mapProto = Map.prototype as unknown as Record<string, unknown>;
if (typeof mapProto['getOrInsertComputed'] !== 'function') {
  mapProto['getOrInsertComputed'] = function (this: Map<unknown, unknown>, key: unknown, compute: (k: unknown) => unknown) {
    if (!this.has(key)) this.set(key, compute(key));
    return this.get(key);
  };
}
if (typeof mapProto['getOrInsert'] !== 'function') {
  mapProto['getOrInsert'] = function (this: Map<unknown, unknown>, key: unknown, value: unknown) {
    if (!this.has(key)) this.set(key, value);
    return this.get(key);
  };
}

export interface OcrProgress {
  label: string;
  /** 0–100 within the current phase. */
  percent: number;
}

/** Keep runaway uploads bounded — a transcript is not a dissertation. */
const MAX_PAGES = 10;
// The render scale is chosen PER PAGE by ocrRenderScale (ocr-lines.ts): the
// scan's own resolution — the image the page paints over the page's inches,
// read from pdfjs's operator list — between 216 dpi (the scale 3.0 the app used
// before OCR step 12, 2026-10-09) and 300 (measured better on 300-dpi scans,
// worse past the scan's own resolution; the bench's A/B is in
// docs/OCR-BENCHMARK.md), lowered only for a page so large that its canvas
// would pass iOS Safari's 4096-px / 16-megapixel limits, where nothing is drawn
// at all. The pages that had to be lowered under 216 dpi come back in
// `reducedPages` for the preview to say so.

/** What `ocrPdfToLines` returns besides the lines: how many pages were read
 * of how many, the pages read below the usual resolution, and the quarter
 * turn (degrees clockwise) the orientation trial applied — 0 when the scan
 * was the right way up. */
export interface OcrReadResult {
  lines: OcrLine[];
  pagesRead: number;
  pagesTotal: number;
  reducedPages: OcrReducedPage[];
  turned: 0 | 90 | 180 | 270;
  /** A small copy of every page read, by page number, for the preview's
   * scanned-line strips (Batch C answer (5), DGS 2026-10-09): `scale` is the
   * copy's size against the page the engine read, whose pixels the lines'
   * boxes are in. IN MEMORY ONLY — the preview holds them beside its rows,
   * never on a row, in the record, its export or localStorage, and empties
   * them when it closes (src/ui/scan-strips.ts). */
  pageImages: Map<number, OcrPageImage>;
}

/** One kept page copy (`OcrReadResult.pageImages`). */
export interface OcrPageImage {
  canvas: HTMLCanvasElement;
  scale: number;
}

/** A canvas's pixels released at once: WebKit counts a canvas's memory
 * against its page-wide cap until it is collected, and a 216-dpi page is
 * 17 MB — so a page the engine has read, and every orientation-trial reading
 * not kept, is emptied as soon as it is done with. */
function releaseCanvas(canvas: HTMLCanvasElement): void {
  canvas.width = 0;
  canvas.height = 0;
}

/** The kept copy of a page the engine read (`stripPageSize`: at most 1,700 px
 * on its longer side), drawn from the engine's canvas before it is released. */
function keepPageCopy(source: HTMLCanvasElement): OcrPageImage | undefined {
  const size = stripPageSize(source.width, source.height);
  if (size.scale === 0) return undefined;
  const canvas = document.createElement('canvas');
  canvas.width = size.width;
  canvas.height = size.height;
  const ctx = pageContext(canvas);
  if (!ctx) return undefined;
  ctx.drawImage(source, 0, 0, size.width, size.height);
  return { canvas, scale: size.scale };
}

/** The engine, from the app's own files (public/ocr/) — never another
 * host. Throws when the browser cannot run it (very old browsers without WASM
 * SIMD), or when the page may not compile WebAssembly at all; once the browser
 * is found able to, a start that fails throws `ocrDownloadError` — one of the
 * engine's files did not arrive, and trying again may work (red-team RT-120). */
async function startOcrWorker(onProgress?: (p: OcrProgress) => void) {
  // A host that serves the page under a Content-Security-Policy without
  // 'wasm-unsafe-eval' forbids the engine; its worker then never answers, and
  // the import sat at "Starting the text reader… 0%" for good, blocking every
  // other import (cross-browser review, 2026-10-10). The worker inherits the
  // page's policy, so compiling the smallest module here asks the same
  // question and fails at once, into the caller's plain message.
  try {
    new WebAssembly.Module(new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0]));
  } catch {
    throw new Error('WebAssembly cannot run on this page');
  }
  // The core is the SIMD build: a browser without SIMD cannot run it, however
  // often it tries (red-team RT-120 — before, that failure and a file that did
  // not download said the same thing).
  if (!wasmSimdSupported()) throw new Error('WebAssembly SIMD is not available in this browser');
  // From here on the browser can run the engine, so a start that fails is a
  // file that did not arrive: this chunk, the worker, the core or the model.
  const { createWorker, OEM } = await import('tesseract.js').catch((e: unknown) => {
    throw ocrDownloadError(e);
  });
  const asset = (name: string) => new URL(`ocr/${name}`, document.baseURI).href;
  onProgress?.({ label: 'Starting the text reader (first time downloads ~7 MB)', percent: 0 });
  // A language file that fails to download (refused, 404, cut off) rejected
  // nothing: tesseract.js swallows the failed load step and, with no
  // errorHandler, throws it uncaught inside its own message handler — the
  // start never ended and every import stayed blocked (red-team RT-105,
  // 2026-12-11). Its errorHandler reports a failed job here instead (a later
  // job's failure still rejects that job's own promise); the worker it
  // spawned for a start that failed is not handed back to be terminated.
  type Worker = Awaited<ReturnType<typeof createWorker>>;
  forgetCachedOcrModel(); // the copy an earlier build kept (RT-294)
  let started = false;
  const worker = await new Promise<Worker>((resolve, reject) => {
    createWorker('eng', OEM.LSTM_ONLY, {
      workerPath: ocrWorkerUrl(asset), // the engine with it (ocr-worker.ts)
      workerBlobURL: false,
      langPath: new URL('ocr', document.baseURI).href,
      gzip: true,
      // The model through the browser's HTTP cache, as the worker and the core
      // come: a re-published model reaches every browser's next run. Kept in
      // IndexedDB under a key with no version, it never did (red-team RT-294).
      cacheMethod: 'none',
      logger: startupProgress(onProgress, () => started),
      errorHandler: (e: unknown) => reject(ocrDownloadError(e)),
    }).then((w) => {
      started = true;
      resolve(w);
    }, (e: unknown) => reject(ocrDownloadError(e)));
  });
  try {
    // The engine parameters the app has adopted (none today — ocr-lines.ts
    // records what OCR step 10 measured and rejected); set only when there are any.
    if (Object.keys(OCR_ENGINE_PARAMETERS).length > 0) await worker.setParameters({ ...OCR_ENGINE_PARAMETERS });
  } catch (e) {
    await worker.terminate();
    throw e;
  }
  return worker;
}

/** How much of a page, from its top, `ocrFirstPageTop` reads: where a
 * transcript prints its letterhead. */
export const LOGO_BAND = 0.25;

/** The top of a PDF's first page read by the engine (DGS 2026-12-07: "Like
 * many other transcripts, the university name is shown in the left top corner
 * as an image. When a transcript's university name is not found, can you
 * attempt the OCR additionally to infer the university name?") — the
 * letterhead whose logo the text layer does not carry, for
 * `universityFromLogoLines` (external.ts). The top quarter of the page in its
 * reading orientation, rendered at 300 dpi (a logo's lettering is small: a
 * 7-point line is 29 px tall there), or at the largest scale the canvas limits
 * allow. In memory only: the canvas is emptied at once, and the caller keeps
 * nothing of the lines but the name. Throws as `ocrPdfToLines` does when the
 * engine cannot run. */
export async function ocrFirstPageTop(data: ArrayBuffer): Promise<OcrLine[]> {
  const worker = await startOcrWorker();
  // isEvalSupported: false — the page's Content-Security-Policy allows no eval,
  // so pdf.js must not try it (red-team RT-225; scripts/csp.ts).
  const loadingTask = pdfjs.getDocument({ data, isEvalSupported: false });
  try {
    const doc = await loadingTask.promise;
    if (doc.numPages < 1) return [];
    const page = await doc.getPage(1);
    const base = page.getViewport({ scale: 1 });
    const scale = ocrRenderScale(base.width, base.height * LOGO_BAND, OCR_TARGET_DPI);
    const viewport = page.getViewport({ scale });
    const canvas = document.createElement('canvas');
    canvas.width = Math.ceil(viewport.width);
    canvas.height = Math.ceil(viewport.height * LOGO_BAND); // the rest of the page falls outside it
    const ctx = pageContext(canvas);
    if (!ctx) throw new Error('no canvas 2d context');
    try {
      await page.render({ canvasContext: ctx, viewport }).promise;
      const { data: out } = await worker.recognize(canvas, {}, { blocks: true });
      return ocrPageLayout(out.blocks, canvas.width, canvas.height, scale).lines;
    } finally {
      releaseCanvas(canvas);
    }
  } finally {
    await loadingTask.destroy();
    await worker.terminate();
  }
}

type OcrWorker = Awaited<ReturnType<typeof startOcrWorker>>;

/** A page's ruled tables read cell by cell (ocr-grid.ts; DGS 2026-12-09):
 * each cell cropped from the page as rendered — inside its rules, so none of
 * them is in the crop — and read as ocr-grid.ts says. The crops are released
 * as soon as they are read. */
async function readRuledGrid(worker: OcrWorker, page: HTMLCanvasElement, tables: readonly RuledTable[], onCell: (done: number, total: number) => void): Promise<{ tables: { box: OcrBox; lines: OcrLine[] }[]; score: number }> {
  const pageCtx = pageContext(page);
  if (!pageCtx) throw new Error('no canvas 2d context');
  const crop = (box: OcrBox, scale: number, blackAndWhite: boolean, threshold = GRID_BLACK_BELOW): HTMLCanvasElement => {
    const w = box.x1 - box.x0;
    const h = box.y1 - box.y0;
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(w * scale) + 2 * GRID_CELL_MARGIN;
    canvas.height = Math.round(h * scale) + 2 * GRID_CELL_MARGIN;
    const c = pageContext(canvas);
    if (!c) throw new Error('no canvas 2d context');
    c.fillStyle = '#fff';
    c.fillRect(0, 0, canvas.width, canvas.height);
    c.drawImage(page, box.x0, box.y0, w, h, GRID_CELL_MARGIN, GRID_CELL_MARGIN, Math.round(w * scale), Math.round(h * scale));
    if (blackAndWhite) {
      const px = c.getImageData(0, 0, canvas.width, canvas.height);
      for (let i = 0; i < px.data.length; i += 4) {
        const v = 0.299 * px.data[i]! + 0.587 * px.data[i + 1]! + 0.114 * px.data[i + 2]! < threshold ? 0 : 255;
        px.data[i] = px.data[i + 1] = px.data[i + 2] = v;
      }
      c.putImageData(px, 0, 0);
    }
    return canvas;
  };
  const engine: GridEngine = {
    async strip(box) {
      const canvas = crop(box, 1, false);
      try {
        const { data } = await worker.recognize(canvas, {}, { blocks: true });
        const lines: { text: string; confidence: number; y: number }[] = [];
        for (const block of (data.blocks ?? []) as OcrBlockLike[]) {
          for (const paragraph of block.paragraphs ?? []) {
            for (const line of paragraph.lines ?? []) if (line.bbox) lines.push({ text: line.text, confidence: line.confidence, y: box.y0 + (line.bbox.y0 + line.bbox.y1) / 2 - GRID_CELL_MARGIN });
          }
        }
        return lines;
      } finally {
        releaseCanvas(canvas);
      }
    },
    async line(box, scale, mode) {
      const canvas = crop(box, scale, !mode || mode === 'light', mode === 'light' ? 180 : GRID_BLACK_BELOW);
      try {
        // A Tesseract parameter for this call only (tesseract.js sets it and
        // restores it after).
        const { data } = await worker.recognize(canvas, { tessedit_pageseg_mode: mode === 'block' ? '6' : GRID_LINE_PSM } as Parameters<OcrWorker['recognize']>[1], { text: true });
        return { text: data.text ?? '', confidence: data.confidence ?? 0 };
      } finally {
        releaseCanvas(canvas);
      }
    },
    ink(box) {
      const px = pageCtx.getImageData(box.x0, box.y0, Math.max(1, box.x1 - box.x0), Math.max(1, box.y1 - box.y0)).data;
      let dark = 0;
      for (let i = 0; i < px.length; i += 4) if (0.299 * px[i]! + 0.587 * px[i + 1]! + 0.114 * px[i + 2]! < GRID_BLACK_BELOW) dark += 1;
      return dark;
    },
  };
  const readings = await readGrid(tables, engine, onCell);
  return { tables: readings.map((r) => ({ box: r.table.box, lines: gridLines(r) })), score: gridScore(readings) };
}

/** A page's two equal tables side by side, ruled only between their columns,
 * read cell by cell (ocr-columns.ts; transcript sweep 2026-12-23); undefined
 * on a page without them, or where that reading finds no courses. */
async function readColumnPair(worker: OcrWorker, page: HTMLCanvasElement, image: Uint8ClampedArray, onCell: (done: number, total: number) => void): Promise<Awaited<ReturnType<typeof readRuledGrid>> | undefined> {
  const print = printOf(image, page.width, page.height);
  const pair = columnTables(image, page.width, page.height, print);
  if (pair.length === 0) return undefined;
  const canvas = document.createElement('canvas');
  try {
    const readings = await readColumnTables(pair, print, pieceReader(worker, page, canvas, print), onCell);
    return readsCourses(readings) ? { tables: readings.map((r) => ({ box: r.table.box, lines: gridLines(r) })), score: gridScore(readings) } : undefined;
  } finally {
    releaseCanvas(canvas);
  }
}

/** The engine on the pieces of a page painted onto `canvas`. */
function pieceReader(worker: OcrWorker, page: HTMLCanvasElement, canvas: HTMLCanvasElement, print: Print): PieceReader {
  return async (boxes, scale, as) => {
    const texts = paintPieces(page, canvas, boxes, scale, print);
    const { data } = await worker.recognize(canvas, { tessedit_pageseg_mode: PIECE_PSM[as] } as Parameters<OcrWorker['recognize']>[1], { text: true, blocks: true });
    return texts(data as Parameters<typeof texts>[0]);
  };
}

/** A page of two tables, each under its own printed column words and ruled
 * only between its columns (ocr-columns.ts, `headedTables`), read cell by
 * cell. Undefined where the page has no such tables or they read as no
 * courses. */
async function readHeadedPage(worker: OcrWorker, page: HTMLCanvasElement, onCell: (done: number, total: number) => void): Promise<Awaited<ReturnType<typeof readRuledGrid>> | undefined> {
  const ctx = pageContext(page);
  if (!ctx) return undefined;
  const image = ctx.getImageData(0, 0, page.width, page.height).data;
  const print = printOf(image, page.width, page.height);
  const headed = headedTables(image, page.width, page.height, print);
  if (headed.length === 0) return undefined;
  const canvas = document.createElement('canvas');
  try {
    const readings = await readHeadedTables(headed, print, pieceReader(worker, page, canvas, print), onCell);
    return readings ? { tables: headedBlocks(readings), score: gridScore(readings) } : undefined;
  } finally {
    releaseCanvas(canvas);
  }
}

/** White round a re-read crop, in pixels. */
const REREAD_PAD = 8;

/** A word box of a page read again on its own (ocr-reread.ts): cropped from
 * the page as rendered (`page`; the box is `offset` from its pixels when it
 * comes from a part of the page), the rules crossing the crop whitened, the
 * crop narrowed to `widthScale` of its width and recognised as one text
 * line (or as `psm` says). Its words come back in the box's pixels. */
async function rereadCrop(worker: OcrWorker, page: HTMLCanvasElement, box: OcrBox, offset: { x: number; y: number }, widthScale: number, psm: string = REREAD_PSM): Promise<RereadWord[]> {
  const crop = rereadBox({ x0: box.x0 + offset.x, y0: box.y0 + offset.y, x1: box.x1 + offset.x, y1: box.y1 + offset.y }, page.width, page.height);
  const w = crop.x1 - crop.x0;
  const h = crop.y1 - crop.y0;
  if (w < 4 || h < 4) return [];
  const source = document.createElement('canvas');
  source.width = w;
  source.height = h;
  const narrowed = document.createElement('canvas');
  const nw = Math.max(1, Math.round(w * widthScale));
  narrowed.width = nw + 2 * REREAD_PAD;
  narrowed.height = h + 2 * REREAD_PAD;
  try {
    const sctx = pageContext(source);
    const nctx = pageContext(narrowed);
    if (!sctx || !nctx) throw new Error('no canvas 2d context');
    sctx.drawImage(page, crop.x0, crop.y0, w, h, 0, 0, w, h);
    const px = sctx.getImageData(0, 0, w, h);
    eraseCrossingRules(px.data, w, h);
    sctx.putImageData(px, 0, 0);
    nctx.fillStyle = '#fff';
    nctx.fillRect(0, 0, narrowed.width, narrowed.height);
    nctx.imageSmoothingEnabled = true;
    nctx.imageSmoothingQuality = 'high';
    nctx.drawImage(source, 0, 0, w, h, REREAD_PAD, REREAD_PAD, nw, h);
    // A Tesseract parameter for this call only (tesseract.js sets it and
    // restores it after), as the grid reader's cells are read.
    const { data } = await worker.recognize(narrowed, { tessedit_pageseg_mode: psm } as Parameters<OcrWorker['recognize']>[1], { blocks: true });
    return rereadWords(data.blocks as OcrBlockLike[] | null, { x0: crop.x0 - offset.x, y0: crop.y0 - offset.y, x1: crop.x1 - offset.x, y1: crop.y1 - offset.y }, widthScale, REREAD_PAD);
  } finally {
    releaseCanvas(source);
    releaseCanvas(narrowed);
  }
}

/** Recheck weak words on the original image. A possible watermark needs
 * only its pixels. For a code or a merged grade cell, the readings of the
 * crop must agree (ocr-reread.ts). */
async function rereadWeakWords(worker: OcrWorker, page: HTMLCanvasElement, blocks: OcrBlockLike[] | null, offset: { x: number; y: number }, context?: OcrBlockLike[] | null): Promise<OcrBlockLike[] | null> {
  const replace = new Map<RereadWord, readonly RereadWord[]>();
  for (const task of rereadTasks(blocks)) {
    const { word } = task;
    if (task.kind === 'pixels') {
      const { x0, y0, x1, y1 } = word.bbox;
      const image = pageContext(page)?.getImageData(x0 + offset.x, y0 + offset.y, x1 - x0, y1 - y0);
      const chosen = image && task.choose(image.data);
      if (chosen) replace.set(word, chosen);
      continue;
    }
    const readings: RereadWord[][] = [];
    for (const scale of task.widths) readings.push(await rereadCrop(worker, page, task.box ?? word.bbox, offset, scale, task.psm));
    const chosen = task.choose(readings);
    if (chosen !== undefined) replace.set(word, chosen);
  }
  const words = replace.size > 0 ? withRereadWords(blocks, replace) : blocks;
  return reviewTable(words, async (...args) => {
    const canvas = document.createElement('canvas');
    try {
      paintTableCrop(canvas, page, offset, ...args);
      const { data } = await worker.recognize(canvas, { tessedit_pageseg_mode: REREAD_PSM, ...cropOptions(args[4]) } as Parameters<OcrWorker['recognize']>[1], { blocks: true });
      return (data.blocks ?? []).flatMap(b => b.paragraphs.flatMap(p => p.lines.flatMap(l => l.words)));
    } finally {
      releaseCanvas(canvas);
    }
  }, context);
}

/** A page's, or a part's, gaps read again for a term heading the page
 * reading passed over (ocr-gaps.ts); `size` is its pixels, `offset` where it
 * lies on the page. */
async function readGaps(worker: OcrWorker, page: HTMLCanvasElement, blocks: OcrBlockLike[] | null, offset: { x: number; y: number }, size: { width: number; height: number }): Promise<OcrBlockLike[] | null> {
  const found: ReturnType<typeof headingLines> = [];
  for (const { box, ink } of gapsOf(blocks, size.width, size.height)) {
    const w = box.x1 - box.x0;
    const h = box.y1 - box.y0;
    const strip = document.createElement('canvas');
    strip.width = w + 2 * REREAD_PAD;
    strip.height = h + 2 * REREAD_PAD;
    try {
      const ctx = pageContext(strip);
      if (!ctx) throw new Error('no canvas 2d context');
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, strip.width, strip.height);
      ctx.drawImage(page, box.x0 + offset.x, box.y0 + offset.y, w, h, REREAD_PAD, REREAD_PAD, w, h);
      if (!hasPrint(ctx.getImageData(0, 0, strip.width, strip.height).data, strip.width, strip.height, ink)) continue;
      const { data } = await worker.recognize(strip, { tessedit_pageseg_mode: GAP_PSM } as Parameters<OcrWorker['recognize']>[1], { blocks: true });
      found.push(...headingLines(data.blocks as OcrBlockLike[] | null, box.x0 - REREAD_PAD, box.y0 - REREAD_PAD));
    } finally {
      releaseCanvas(strip);
    }
  }
  return withHeadingLines(blocks, found);
}

/** OCR a scanned PDF into text lines with per-line confidence. Throws when the
 * browser cannot run the engine (very old browsers without WASM SIMD), or when
 * the page may not compile WebAssembly at all. */
export async function ocrPdfToLines(data: ArrayBuffer, onProgress: (p: OcrProgress) => void, layer?: string[]): Promise<OcrReadResult> {
  const worker = await startOcrWorker(onProgress);
  const loadingTask = pdfjs.getDocument({ data, isEvalSupported: false });
  try {
    const doc = await loadingTask.promise;
    const pagesTotal = doc.numPages;
    const pagesRead = Math.min(pagesTotal, MAX_PAGES);
    const lines: OcrLine[] = [];
    const mixed = layer !== undefined && needsTranslationReview(layer);
    const reducedPages: OcrReducedPage[] = [];
    const pageImages = new Map<number, OcrPageImage>();
    // The previous page's column layout, handed on as pdf.ts hands a text
    // PDF's (a short last page may split by it — F4, 2026-10-09).
    let hint: ColumnHint | undefined;
    // The quarter turn page 1's orientation trial chose (ocr-lines.ts,
    // OCR_TRIAL_TURNS); every later page is read turned the same way.
    let turned: OcrReadResult['turned'] = 0;
    for (let p = 1; p <= pagesRead; p++) {
      onProgress({ label: `Reading page ${p} of ${pagesRead}`, percent: Math.round(((p - 1) / pagesRead) * 100) });
      const page = await doc.getPage(p);
      const base = page.getViewport({ scale: 1 }); // the page's size in PDF units, in its own rotation
      const scanDpi = scanResolution(await paintedImageSizes(page, pdfjs.OPS), base.width, base.height);
      const scale = ocrRenderScale(base.width, base.height, scanDpi);
      if (ocrScaleReduced(scale)) reducedPages.push({ page: p, dpi: Math.round(scale * 72) });
      // The page rendered turned `turn` degrees clockwise from its own
      // rotation and recognised; the engine's mean word confidence says how
      // well it read (a page the wrong way round scores far lower). A page
      // that ruled lines cut into tables side by side is recognised part by
      // part, each part copied onto a canvas of its own (`ruledPanelRegions`,
      // DGS 2026-12-07); `parts` then holds what each part read.
      // Each part copied from `from` onto a canvas of its own and recognised.
      const recognizeParts = async (from: HTMLCanvasElement, regions: readonly OcrRegion[]) => {
        const parts: { region: OcrRegion; blocks: OcrBlockLike[] | null }[] = [];
        for (const region of regions) {
          const part = document.createElement('canvas');
          part.width = region.x1 - region.x0;
          part.height = region.y1 - region.y0;
          const partCtx = pageContext(part);
          if (!partCtx) throw new Error('no canvas 2d context');
          try {
            partCtx.drawImage(from, region.x0, region.y0, part.width, part.height, 0, 0, part.width, part.height);
            // A photographed page's table: what lies outside its own slanted
            // lines, and a pen's marks, painted paper (`OcrRegion.keep`).
            if (region.keep !== undefined) {
              const image = partCtx.getImageData(0, 0, part.width, part.height);
              maskOutsideKeep(image.data, part.width, part.height, region.keep);
              partCtx.putImageData(image, 0, 0);
            }
            const { data: out } = await worker.recognize(part, {}, { blocks: true });
            parts.push({ region, blocks: out.blocks });
          } finally {
            releaseCanvas(part);
          }
        }
        const blocks = parts.flatMap((r) => r.blocks ?? []);
        return { blocks, parts, confidence: meanWordConfidence(blocks) };
      };
      const readTurned = async (turn: number) => {
        const viewport = page.getViewport({ scale, rotation: (base.rotation + turn) % 360 });
        const canvas = document.createElement('canvas');
        canvas.width = Math.ceil(viewport.width);
        canvas.height = Math.ceil(viewport.height);
        const ctx = pageContext(canvas);
        if (!ctx) throw new Error('no canvas 2d context');
        await page.render({ canvasContext: ctx, viewport }).promise;
        const regions = ruledPanelRegions(ctx.getImageData(0, 0, canvas.width, canvas.height).data, canvas.width, canvas.height);
        if (regions === undefined) {
          const { data: out } = await worker.recognize(canvas, {}, { blocks: true });
          return { blocks: out.blocks as OcrBlockLike[] | null, width: canvas.width, height: canvas.height, confidence: meanWordConfidence(out.blocks), canvas };
        }
        return { ...(await recognizeParts(canvas, regions)), width: canvas.width, height: canvas.height, canvas };
      };
      let best = await readTurned(turned);
      if (p === 1 && best.confidence < OCR_ORIENTATION_TRIAL_SKIP_ABOVE) {
        // The orientation trial (OCR step 12): page 1 read poorly as it came —
        // try it turned, and keep the turn that reads clearly better (by the
        // margin) for every page.
        onProgress({ label: 'Checking which way up the scan is', percent: 0 });
        const asItCame = best.confidence;
        for (const turn of OCR_TRIAL_TURNS) {
          const other = await readTurned(turn);
          if (other.confidence > best.confidence && other.confidence >= asItCame + OCR_ORIENTATION_TRIAL_MARGIN) {
            releaseCanvas(best.canvas);
            best = other;
            turned = turn;
          } else releaseCanvas(other.canvas);
        }
      }
      // A page that read poorly is read again from a cleaned copy, and the
      // clearer reading kept (OCR_CLEAN_RETRY_BELOW, ocr-clean.ts); the
      // strips below keep the page as it was.
      let ruledPage = false;
      // On a page read part by part, the parts whose cleaned reading was
      // kept from a copy the cleaning took the ruling out of: only their
      // lines lose rule marks (a table kept as it came reads a Roman "I" as a
      // lone stroke that is the cell's own; red-team RT-286).
      let ruledParts: OcrRegion[] = [];
      const readCleaned = async (options: { darkInkOnly?: true }): Promise<void> => {
        const source = pageContext(best.canvas);
        const copy = document.createElement('canvas');
        copy.width = best.width;
        copy.height = best.height;
        const copyCtx = pageContext(copy);
        if (!source || !copyCtx) return;
        try {
          const image = source.getImageData(0, 0, best.width, best.height);
          const cleaned = cleanScanImage(image.data, best.width, best.height, options);
          copyCtx.putImageData(image, 0, 0);
          // A page read part by part is read again part by part, in the same
          // regions — found on the page as it came: the cleaning erases the
          // ruled lines that mark them — and a part takes its cleaned reading
          // only when that reads clearly better (OCR_CLEAN_PART_MARGIN). Read
          // whole, the engine strings each row across the tables side by side
          // (DGS 2026-12-07); and a seal on the heading or the foot is no
          // reason to give up a table's own reading, which the cleaning can
          // thin (red-team RT-286: a cleaner score from the heading and the
          // foot alone put the whole cleaned page in place of the parts,
          // three of ten rows lost).
          const was = 'parts' in best ? best.parts : undefined;
          if (was !== undefined) {
            const again = await recognizeParts(copy, was.map((part) => part.region));
            const parts = was.map((part, k) => {
              const now = again.parts[k]!;
              return meanWordConfidence(now.blocks) >= meanWordConfidence(part.blocks) + OCR_CLEAN_PART_MARGIN ? now : part;
            });
            if (parts.some((part, k) => part !== was[k])) {
              const blocks = parts.flatMap((r) => r.blocks ?? []);
              best = { blocks, parts, width: best.width, height: best.height, confidence: meanWordConfidence(blocks), canvas: best.canvas };
              if (cleaned.horizontalRules + cleaned.verticalRules >= RULED_PAGE_MIN_RULES) ruledParts = [...ruledParts, ...parts.filter((part, k) => part !== was[k]).map((part) => part.region)];
            }
            return;
          }
          const { data: out } = await worker.recognize(copy, {}, { blocks: true });
          const confidence = meanWordConfidence(out.blocks);
          if (confidence > best.confidence) {
            best = { blocks: out.blocks as OcrBlockLike[] | null, width: best.width, height: best.height, confidence, canvas: best.canvas };
            ruledPage = cleaned.horizontalRules + cleaned.verticalRules >= RULED_PAGE_MIN_RULES;
          }
        } finally {
          releaseCanvas(copy);
        }
      };
      if (best.confidence < OCR_CLEAN_RETRY_BELOW) await readCleaned({});
      if (best.confidence < OCR_DARK_INK_RETRY_BELOW) await readCleaned({ darkInkOnly: true });
      // A page holding a ruled grid that its reading read poorly, or passed
      // over, is read again cell by cell (ocr-grid.ts, DGS 2026-12-09); kept
      // when it reads more of the table, more surely, than the page reading
      // did there.
      let grid: Awaited<ReturnType<typeof readRuledGrid>> | undefined;
      const pixels = 'parts' in best && best.parts !== undefined ? undefined : pageContext(best.canvas);
      const onCell = (done: number, total: number) => onProgress({ label: `Reading page ${p} of ${pagesRead}`, percent: Math.round(((p - 1 + done / total) / pagesRead) * 100) });
      if (pixels) {
        const image = pixels.getImageData(0, 0, best.width, best.height).data;
        const tables = ruledTables(image, best.width, best.height);
        if (gridWorthReading(tables, best.blocks, best.confidence)) {
          grid = await readRuledGrid(worker, best.canvas, tables, onCell);
          if (grid.score <= pageScore(best.blocks, grid.tables.map((t) => t.box))) grid = undefined;
        } else if (tables.length === 0 && !mixed && !ocrPageLayout(best.blocks, best.width, best.height, scale, { hint }).lines.some(tableHeading)) {
          // Two equal tables ruled only between their columns (ocr-columns.ts,
          // 2026-12-23) — but for the layouts `reviewPageTables` below reads.
          grid = await readColumnPair(worker, best.canvas, image, onCell);
        }
      }
      // Two tables headed by their column words, read part by part or whole.
      if (grid === undefined && !mixed) grid = await readHeadedPage(worker, best.canvas, onCell);
      // Recheck weak words on the original page (ocr-reread.ts) and read the
      // gaps for a passed-over term heading (ocr-gaps.ts), except where the
      // grid's cell-by-cell reading won.
      if (grid === undefined) {
        if ('parts' in best && best.parts !== undefined) {
          const parts: typeof best.parts = [];
          for (const part of best.parts) {
            const { x0, y0, x1, y1 } = part.region;
            const reread = await rereadWeakWords(worker, best.canvas, part.blocks, { x: x0, y: y0 }, best.blocks);
            parts.push({ ...part, blocks: await readGaps(worker, best.canvas, reread, { x: x0, y: y0 }, { width: x1 - x0, height: y1 - y0 }) });
          }
          best = { ...best, parts, blocks: parts.flatMap((r) => r.blocks ?? []) };
        } else {
          const reread = await rereadWeakWords(worker, best.canvas, best.blocks, { x: 0, y: 0 });
          best = { ...best, blocks: await readGaps(worker, best.canvas, reread, { x: 0, y: 0 }, { width: best.width, height: best.height }) };
        }
      }
      // The page as it was read, kept small for the preview's scanned-line
      // strips; the engine's canvas goes.
      const kept = keepPageCopy(best.canvas);
      if (kept) pageImages.set(p, kept);
      // The pure stage (ocr-lines.ts): word boxes → layout.ts → the parser's
      // lines, in the canvas's pixels over the page's scale = PDF units — a
      // page read part by part, part by part.
      const read: { lines: OcrLine[]; hint?: ColumnHint } = 'parts' in best && best.parts !== undefined ? ocrRegionsLayout(best.parts, scale) : ocrPageLayout(best.blocks, best.width, best.height, scale, { hint });
      hint = read.hint;
      const inRuledPart = (line: OcrLine): boolean => {
        const box = line.box;
        if (box === undefined) return false;
        const x = (box.x0 + box.x1) / 2;
        const y = (box.y0 + box.y1) / 2;
        return ruledParts.some((r) => x >= r.x0 && x < r.x1 && y >= r.y0 && y < r.y1);
      };
      const pageLines = ruledPage || ruledParts.length > 0 ? read.lines.map((line) => (ruledPage || inRuledPart(line) ? { ...line, text: withoutRuleMarks(line.text) } : line)) : read.lines;
      if (!grid && pixels && (mixed || pageLines.some(tableHeading))) {
        const image = pixels.getImageData(0, 0, best.width, best.height);
        const crop = document.createElement('canvas');
        try {
          await reviewPageTables(pageLines, image.data, best.width, best.canvas, crop, async psm => {
            const { data } = await worker.recognize(crop, { tessedit_pageseg_mode: psm } as Parameters<OcrWorker['recognize']>[1], { blocks: true });
            return (data.blocks ?? []).flatMap(b => b.paragraphs.flatMap(p => p.lines));
          }, mixed);
        } finally {
          releaseCanvas(crop);
        }
      }
      releaseCanvas(best.canvas);
      for (const line of grid !== undefined ? withGridLines(pageLines, grid.tables) : pageLines) lines.push({ ...line, page: p });
      lines.push({ text: '', confidence: 100 }); // page break, like pdfToLines
    }
    return { lines: mixed ? reviewedTranslation(layer, lines) : lines, pagesRead, pagesTotal, reducedPages, turned, pageImages };
  } finally {
    await loadingTask.destroy();
    await worker.terminate();
  }
}
