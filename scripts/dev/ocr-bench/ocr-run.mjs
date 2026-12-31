// The OCR benchmark's engine runner (2026-10-09, transcript accuracy program,
// OCR step 9), grown from scripts/dev/ocr-lines.mjs: the SAME tesseract.js,
// the SAME bundled core and English model (public/ocr, cacheMethod 'none' so
// nothing is written into the tree), run in node on a page image or on an
// image-only PDF rendered the way the browser renders it. With no knob set it
// reproduces src/transcript/ocr.ts as SHIPPED — that is the bench's `baseline`
// config, and results.json's `meta.config` records its knob values, so a run
// from before an OCR step and one after are told apart by those values:
//
//   ocr.ts     ocrRenderScale(width, height, scanDpi) per page → --scale auto (the scan's own
//              resolution between 216 and 300 dpi under the canvas caps — OCR step 12; --scale 3
//              is the fixed 216 dpi the app used before it)
//   ocr.ts     MAX_PAGES = 10                → --max-pages 10
//   ocr.ts     createWorker('eng', OEM.LSTM_ONLY, …), then worker.setParameters(
//              OCR_ENGINE_PARAMETERS) when that set is non-empty — it is empty today, so
//              the engine keeps its defaults: PSM 6 (SINGLE_BLOCK), no user_defined_dpi,
//              preserve_interword_spaces 0, tessedit_do_invert on
//   ocr.ts     worker.recognize(canvas, {}, { blocks: true }) — no rotateAuto, no rectangle
//   ocr.ts     the orientation trial on page 1 (OCR step 12: read as it comes; under
//              OCR_ORIENTATION_TRIAL_SKIP_ABOVE mean word confidence, read turned 90/180/270° too and
//              keep the best turn for every page) → --rotation-trial (the default; --no-rotation-trial
//              is the app before step 12)
//   ocr.ts     a page that ruled lines cut into tables side by side (ruledPanelRegions,
//              DGS 2026-12-07) read part by part — the strip above, each table, the strip
//              below, each copied onto an image of its own — and laid out part by part
//              (ocrRegionsLayout) → --panels (the default); --no-panels reads every page whole,
//              the app before that change. A photographed page's tables (DGS 2026-12-25) come
//              with keep ranges: each part's pixels outside its own slanted lines, and a pen's
//              marks, painted paper before it is read (maskOutsideKeep), as ocr.ts does
//   ocr.ts     a page that is a ruled grid and still read poorly (ocr-grid.ts, DGS
//              2026-12-09) read again cell by cell — the title column as a strip, every
//              other cell grown, turned black and white and read as one line — kept when
//              it reads clearer (`gridRead`) → the default; --no-grid reads such a page as
//              before
//   ocr.ts     a weak course-code word read again on its own (ocr-reread.ts, DGS 2026-12-17):
//              its box cropped from the page as rendered, a rule crossing it whitened, read
//              as one line at three narrowed widths, and a text two readings agree on kept
//              when the engine is surer of it. Also checks the pixels of a possible watermark
//              and re-reads a merged grade and point (`rereadBlocks`, 2026-12-20).
//   ocr-lines.ts  ocrPageLayout: the engine's word boxes → layout runs (scale = pixels per
//              PDF unit: the render scale for a PDF, dpi / 72 for a page image) → layout.ts
//              (watermarks, columns, cell gaps) → lines, each with the least confidence of
//              its words (OCR_LINE_CONFIDENCE), the previous page's column hint handed on
//              — imported from src/transcript/ocr-lines.ts, never copied by hand
//   ocr.ts     an empty line after every page (the page break the parser expects)
//   (not mirrored: ocr.ts tags each line with its page and keeps a small copy of each page for
//   the preview's scanned-line strips — Batch C answer (5), 2026-10-09; neither reaches the parser)
//
// Knobs (each one an experiment the plan's steps 10–12 measure before it
// touches src/):
//   --scale 3.0          pdfjs render scale for a PDF (72 × scale dpi); `auto` = the app's
//                        ocrRenderScale(width, height, scanDpi) per page — the scan's own
//                        resolution between 216 and 300 dpi, under the canvas caps (OCR step 12,
//                        plan step 2.3; the app as shipped since that step)
//   --psm 6              tessedit_pageseg_mode (api.md; 4 = single column, 11 = sparse)
//   --dpi 300            user_defined_dpi (the engine assumes 70 when the image says nothing);
//                        `auto` = each page's own dpi, set per recognize call
//   --border N           N px of white added around the page before the engine sees it; the
//                        word boxes are shifted back so the lines read as the page's own
//   --rotation-trial     the app's orientation trial (plan step 2.4, the default): page 1 read as it
//                        comes and, when its mean word confidence is under
//                        OCR_ORIENTATION_TRIAL_SKIP_ABOVE, turned 90°, 180° and 270° too; the best
//                        reading's turn is kept for every page; --no-rotation-trial switches it off
//   --trial-always       with --rotation-trial: all four turns regardless (the measurement's form)
//   --no-clean           skip the app's second reading of a poorly read page from a cleaned
//                        copy (ocr.ts, OCR_CLEAN_RETRY_BELOW; src/transcript/ocr-clean.ts)
//   --no-grid            skip the app's cell-by-cell reading of a poorly read ruled grid
//                        (ocr.ts, src/transcript/ocr-grid.ts)
//   --no-reread          skip the app's second look at weak codes, title gaps and merged
//                        grade cells (ocr.ts, src/transcript/ocr-reread.ts)
//   --binary-dir <dir>   write the engine's own binarised page (imageBinary) per page — the
//                        proof that a thresholding_method parameter took effect
//   --engine-lines       the line builder OCR steps 9–10 shipped (ocr-lines.ts linesFromBlocks:
//                        the engine's own lines, whitespace collapsed, the LINE's confidence)
//                        instead of the word-box layout of step 11
//   --interword          preserve_interword_spaces=1 AND the engine's lines with their runs of
//                        spaces kept (ocrKeepSpaces; implies --engine-lines) — measured by OCR
//                        step 10 and not adopted; --no-interword is the default, spelled out
//   --line-confidence min-word|engine-line   the figure a built line carries (step 11's A/B:
//                        the least confident word, or the engine's line confidence)
//   --image-dpi N        the dpi of a page IMAGE given directly (a PDF's pages are rendered at
//                        72 × scale); default 72 × scale
//   --threshold N        binarise at gray N (0–255) in node before the engine sees the page
//   --panels / --no-panels   read a page that ruled lines cut into tables side by side part by
//                        part, as the app does (the default), or whole
//   --invert 0|1         tessedit_do_invert
//   --rotate-auto        recognize option rotateAuto (the engine's own skew estimate)
//   --words              keep word boxes + confidences per line in the output JSON
//   --max-pages N        pages read per PDF
//   --config file.json   any of the above as JSON keys {scale, psm, dpi, engineLines, interword,
//                        lineConfidence, imageDpi, threshold, invert, rotateAuto, border,
//                        rotationTrial, trialAlways, binaryDir, words, maxPages, panels, params:{…}}; command-line
//                        knobs override the file
//   --out out.json       write { config, documents: [{ file, pages: [...], lines }] }
//
//   node --experimental-strip-types scripts/dev/ocr-bench/ocr-run.mjs [knobs] scan.pdf page.png …
//
// Exports (bench.mjs and pin-pages.mjs import these; the CLI is below):
//   BASELINE_CONFIG, mergeConfig, createOcrWorker, recognizePage, ocrDocument,
//   linesFromBlocks, trimBlocks
//
// FERPA: prints and writes verbatim OCR text — public and synthetic pages
// only; a private seed's outputs stay outside the repository.
import { createWorker, OEM } from 'tesseract.js';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { pdfToPagePngsAt } from '../pdf-lines-node.mts';
import { cleanScanImage, RULED_PAGE_MIN_RULES, withoutRuleMarks } from '../../../src/transcript/ocr-clean.ts';
import { cropOptions, paintTableCrop, reviewPageTables, reviewTable, tableHeading } from '../../../src/transcript/ocr-table-review.ts';
import { eraseCrossingRules, REREAD_PSM, rereadBox, rereadTasks, rereadWords, withRereadWords } from '../../../src/transcript/ocr-reread.ts';
import { GAP_PSM, gapsOf, hasPrint, headingLines, withHeadingLines } from '../../../src/transcript/ocr-gaps.ts';
import { columnTables, headedBlocks, headedTables, paintPieces, PIECE_PSM, printOf, readColumnTables, readHeadedTables, readsCourses } from '../../../src/transcript/ocr-columns.ts';
import { GRID_BLACK_BELOW, GRID_CELL_MARGIN, GRID_LINE_PSM, gridLines, gridScore, gridWorthReading, pageScore, readGrid, ruledTables, withGridLines } from '../../../src/transcript/ocr-grid.ts';
import { linesFromBlocks as engineLinesFromBlocks, maskOutsideKeep, meanWordConfidence, OCR_CLEAN_PART_MARGIN, OCR_CLEAN_RETRY_BELOW, OCR_DARK_INK_RETRY_BELOW, OCR_ENGINE_PARAMETERS, OCR_LINE_CONFIDENCE, OCR_ORIENTATION_TRIAL_MARGIN, OCR_ORIENTATION_TRIAL_SKIP_ABOVE, OCR_TRIAL_TURNS, ocrKeepSpaces, ocrLineText, ocrPageLayout, ocrRegionsLayout, ocrRenderScale, ruledPanelRegions } from '../../../src/transcript/ocr-lines.ts';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');

/** The app as shipped (see the header for the ocr.ts line each value mirrors). */
export const BASELINE_CONFIG = Object.freeze({
  name: 'baseline',
  scale: 'auto',
  psm: undefined,
  dpi: undefined,
  engineLines: false,
  interword: false,
  lineConfidence: OCR_LINE_CONFIDENCE,
  imageDpi: undefined,
  threshold: undefined,
  invert: undefined,
  rotateAuto: false,
  border: undefined,
  rotationTrial: true,
  trialAlways: false,
  cleanRetry: true,
  binaryDir: undefined,
  words: false,
  maxPages: 10,
  panels: true,
  params: {},
});

/** The dpi a PDF page is rendered at under `config.scale`: a fixed scale, or
 * the app's own `ocrRenderScale` for the page's size and its scan's
 * resolution (`auto` — what ocr.ts does). */
export function pageDpi(config, page) {
  return 72 * (config.scale === 'auto' ? ocrRenderScale(page.widthPt, page.heightPt, page.scanDpi) : config.scale);
}

/** Baseline + a config file + command-line knobs, later ones winning. */
export function mergeConfig(...layers) {
  const out = { ...BASELINE_CONFIG, params: {} };
  for (const layer of layers) {
    if (!layer) continue;
    for (const [k, v] of Object.entries(layer)) {
      if (v === undefined) continue;
      if (k === 'params') Object.assign(out.params, v);
      else out[k] = v;
    }
  }
  return out;
}

/** The engine parameters a config sets (the app's own — none today — for the baseline). */
export function engineParameters(config) {
  const p = { ...OCR_ENGINE_PARAMETERS, ...config.params };
  if (config.psm !== undefined) p.tessedit_pageseg_mode = String(config.psm);
  if (config.dpi !== undefined && config.dpi !== 'auto') p.user_defined_dpi = String(config.dpi);
  if (config.interword) p.preserve_interword_spaces = '1';
  if (config.invert !== undefined) p.tessedit_do_invert = String(config.invert);
  return p;
}

/** The app's worker, in node: same model folder, nothing cached to disk. */
export async function createOcrWorker(config = BASELINE_CONFIG) {
  const worker = await createWorker('eng', OEM.LSTM_ONLY, {
    langPath: join(root, 'public', 'ocr'),
    gzip: true,
    cacheMethod: 'none',
    logger: () => {},
  });
  const params = engineParameters(config);
  if (Object.keys(params).length > 0) await worker.setParameters(params);
  return worker;
}

/** The app's lines from the engine's `blocks` — src/transcript/ocr-lines.ts
 * `ocrPageLayout` (word boxes → layout.ts → lines; `scale` = pixels per PDF
 * unit, `hint` the previous page's column layout, `lineConfidence` the
 * figure each line carries) — or, under `engineLines` / `interword`, the
 * builder OCR steps 9–10 shipped (`linesFromBlocks` there: the engine's own
 * lines through `ocrLineText`, or `ocrKeepSpaces` under `interword`). With
 * `words` set, each line also lists the engine's words (text, confidence,
 * box) — for the engine-line builder, its line's; for the layout builder,
 * nothing (the runs are the lines). Every rule lives in ocr-lines.ts. */
export function linesFromBlocks(blocks, { width, height, scale, hint, engineLines = false, interword = false, lineConfidence = OCR_LINE_CONFIDENCE, words = false } = {}) {
  if (engineLines || interword) {
    const lines = [];
    const engine = engineLinesFromBlocks(blocks, interword ? ocrKeepSpaces : ocrLineText);
    if (!words) return { lines: engine };
    let i = 0;
    for (const block of blocks ?? []) {
      for (const paragraph of block.paragraphs ?? []) {
        for (const line of paragraph.lines ?? []) {
          if ((interword ? ocrKeepSpaces(line.text) : ocrLineText(line.text)) === '') continue;
          lines.push({ ...engine[i++], bbox: line.bbox, words: (line.words ?? []).map((w) => ({ text: w.text, confidence: w.confidence, bbox: w.bbox })) });
        }
      }
    }
    return { lines };
  }
  if (!(width > 0 && height > 0 && scale > 0)) throw new Error(`linesFromBlocks: the page size and scale are needed (got ${width}×${height} at ${scale})`);
  return ocrPageLayout(blocks, width, height, scale, { hint, confidence: lineConfidence });
}

/** The engine's blocks cut down to what a line builder needs — line text,
 * confidence and box, the words with theirs — so a pinned page's capture
 * stays small (symbols and alternative choices dropped). */
export function trimBlocks(blocks) {
  return (blocks ?? []).map((b) => ({
    bbox: b.bbox,
    confidence: b.confidence,
    paragraphs: (b.paragraphs ?? []).map((p) => ({
      bbox: p.bbox,
      confidence: p.confidence,
      lines: (p.lines ?? []).map((l) => ({
        text: l.text,
        confidence: l.confidence,
        bbox: l.bbox,
        baseline: l.baseline,
        words: (l.words ?? []).map((w) => ({ text: w.text, confidence: w.confidence, bbox: w.bbox })),
      })),
    })),
  }));
}

/** A PNG's or JPEG's pixel size from its header (no decoder): the page size
 * the line builder needs — the browser has the canvas, node has only a file.
 * PNG: the IHDR chunk's width and height; JPEG: the first start-of-frame
 * marker's height and width. */
export function imageSize(image) {
  const buf = Buffer.isBuffer(image) ? image : readFileSync(image);
  if (buf.length >= 24 && buf.readUInt32BE(0) === 0x89504e47) return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
  if (buf.length >= 4 && buf[0] === 0xff && buf[1] === 0xd8) {
    let at = 2;
    while (at + 9 < buf.length) {
      if (buf[at] !== 0xff) throw new Error(`imageSize: not a JPEG marker at byte ${at}`);
      const marker = buf[at + 1];
      if (marker === 0xff) { at += 1; continue; } // fill byte
      if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) { at += 2; continue; } // standalone markers
      const sof = marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;
      if (sof) return { height: buf.readUInt16BE(at + 5), width: buf.readUInt16BE(at + 7) };
      at += 2 + buf.readUInt16BE(at + 2);
    }
    throw new Error('imageSize: no start-of-frame marker in the JPEG');
  }
  throw new Error(`imageSize: ${Buffer.isBuffer(image) ? 'the buffer' : image} is neither PNG nor JPEG`);
}

/** Binarise a page in node (the --threshold knob): gray ≥ N → white, else black. */
/** The page cleaned as the app cleans a page it read poorly (ocr.ts,
 * OCR_CLEAN_RETRY_BELOW; src/transcript/ocr-clean.ts), as a PNG buffer. */
async function cleanedImage(file, options = {}) {
  const { createCanvas, loadImage } = await import('@napi-rs/canvas');
  const img = await loadImage(file);
  const canvas = createCanvas(img.width, img.height);
  const ctx = canvas.getContext('2d');
  ctx.drawImage(img, 0, 0);
  const px = ctx.getImageData(0, 0, img.width, img.height);
  const report = cleanScanImage(px.data, img.width, img.height, options);
  ctx.putImageData(px, 0, 0);
  return { buffer: canvas.toBuffer('image/png'), ruled: report.horizontalRules + report.verticalRules >= RULED_PAGE_MIN_RULES };
}

async function thresholdImage(file, level) {
  const { createCanvas, loadImage } = await import('@napi-rs/canvas');
  const img = await loadImage(file);
  const canvas = createCanvas(img.width, img.height);
  const ctx = canvas.getContext('2d');
  ctx.drawImage(img, 0, 0);
  const px = ctx.getImageData(0, 0, img.width, img.height);
  const d = px.data;
  for (let i = 0; i < d.length; i += 4) {
    const gray = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
    const v = gray >= level ? 255 : 0;
    d[i] = d[i + 1] = d[i + 2] = v;
    d[i + 3] = 255;
  }
  ctx.putImageData(px, 0, 0);
  return canvas.toBuffer('image/png');
}

/** Draw a page image onto a fresh canvas: turned by `rotation` degrees
 * clockwise (0, 90, 180, 270) and with `border` px of white around it. */
async function redrawImage(file, { rotation = 0, border = 0 } = {}) {
  const { createCanvas, loadImage } = await import('@napi-rs/canvas');
  const img = await loadImage(file);
  const turned = rotation === 90 || rotation === 270;
  const w = (turned ? img.height : img.width) + 2 * border;
  const h = (turned ? img.width : img.height) + 2 * border;
  const canvas = createCanvas(w, h);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, w, h);
  ctx.translate(w / 2, h / 2);
  ctx.rotate((rotation * Math.PI) / 180);
  ctx.drawImage(img, -img.width / 2, -img.height / 2);
  return canvas.toBuffer('image/png');
}

/** The engine's boxes moved by (dx, dy): what a page read with a white border
 * needs so its words sit where they sit on the page itself. */
export function shiftBlocks(blocks, dx, dy) {
  const box = (b) => (b ? { x0: b.x0 + dx, y0: b.y0 + dy, x1: b.x1 + dx, y1: b.y1 + dy } : b);
  return (blocks ?? []).map((b) => ({
    ...b,
    bbox: box(b.bbox),
    paragraphs: (b.paragraphs ?? []).map((p) => ({
      ...p,
      bbox: box(p.bbox),
      lines: (p.lines ?? []).map((l) => ({ ...l, bbox: box(l.bbox), baseline: box(l.baseline), words: (l.words ?? []).map((w) => ({ ...w, bbox: box(w.bbox) })) })),
    })),
  }));
}

/** The parts of a page image the app reads one at a time (`ruledPanelRegions`
 * on its pixels), or undefined for a page read whole. */
async function panelParts(image) {
  const { createCanvas, loadImage } = await import('@napi-rs/canvas');
  const img = await loadImage(image);
  const canvas = createCanvas(img.width, img.height);
  const ctx = canvas.getContext('2d');
  ctx.drawImage(img, 0, 0);
  return ruledPanelRegions(ctx.getImageData(0, 0, img.width, img.height).data, img.width, img.height);
}

/** `recognizePage` for a page read part by part, as ocr.ts reads it: each part
 * copied onto an image of its own and recognised (`readPartsOf`), the lines
 * laid out part by part (`laidOutParts`: `ocrRegionsLayout`, with the config's
 * line builder), the boxes in the page's pixels (less the config's border). No
 * column hint is handed on. */
async function readPartsOf(worker, input, regions, options, border) {
  const { createCanvas, loadImage } = await import('@napi-rs/canvas');
  const img = await loadImage(input);
  const reads = [];
  let seconds = 0;
  for (const region of regions) {
    const w = region.x1 - region.x0;
    const h = region.y1 - region.y0;
    const part = createCanvas(w, h);
    const partCtx = part.getContext('2d');
    partCtx.drawImage(img, region.x0, region.y0, w, h, 0, 0, w, h);
    if (region.keep !== undefined) {
      const image = partCtx.getImageData(0, 0, w, h);
      maskOutsideKeep(image.data, w, h, region.keep);
      partCtx.putImageData(image, 0, 0);
    }
    const t0 = process.hrtime.bigint();
    const { data } = await worker.recognize(part.toBuffer('image/png'), options, { blocks: true, text: false });
    seconds += Number(process.hrtime.bigint() - t0) / 1e9;
    reads.push({ region: { x0: region.x0 - border, y0: region.y0 - border, x1: region.x1 - border, y1: region.y1 - border }, blocks: data.blocks });
  }
  return { reads, seconds, width: img.width, height: img.height };
}

function laidOutParts(reads, config, { keepBlocks, dpi, rotation, border, width, height, seconds }) {
  const scale = dpi / 72;
  const layout = (blocks, w, h) => linesFromBlocks(blocks, { width: w, height: h, scale, engineLines: config.engineLines, interword: config.interword, lineConfidence: config.lineConfidence, words: config.words });
  const read = ocrRegionsLayout(reads, scale, { layout });
  const allBlocks = reads.flatMap((r) => r.blocks ?? []);
  const out = { lines: read.lines, hint: undefined, seconds, rotateRadians: 0, width: width - 2 * border, height: height - 2 * border, rotation, meanConfidence: meanWordConfidence(allBlocks), parts: reads.length };
  if (keepBlocks) out.blocks = trimBlocks(reads.flatMap((r) => shiftBlocks(r.blocks, r.region.x0, r.region.y0)));
  return out;
}

/** A page read part by part, with the app's cleaned-copy retries (ocr.ts
 * `readCleaned`; red-team RT-286): a page that read poorly is read again from
 * a cleaned copy, part by part in the same regions, and a part takes its
 * cleaned reading only when that reads clearly better (OCR_CLEAN_PART_MARGIN).
 * --no-clean (config.cleanRetry false) measures without it. */
async function recognizeParts(worker, input, regions, config, options, { keepBlocks, dpi, rotation, border }) {
  const first = await readPartsOf(worker, input, regions, options, border);
  let reads = first.reads;
  let seconds = first.seconds;
  // The parts whose cleaned reading was kept from a ruled page's copy: only
  // their lines lose rule marks (ocr.ts `ruledParts`).
  let ruledParts = [];
  let cleanedHow;
  for (const [below, cleanOptions] of [[OCR_CLEAN_RETRY_BELOW, {}], [OCR_DARK_INK_RETRY_BELOW, { darkInkOnly: true }]]) {
    if (config.cleanRetry === false || border !== 0 || meanWordConfidence(reads.flatMap((r) => r.blocks ?? [])) >= below) continue;
    const cleaned = await cleanedImage(input, cleanOptions);
    const again = await readPartsOf(worker, cleaned.buffer, regions, options, border);
    seconds += again.seconds;
    const chosen = reads.map((r, k) => (meanWordConfidence(again.reads[k].blocks) >= meanWordConfidence(r.blocks) + OCR_CLEAN_PART_MARGIN ? again.reads[k] : r));
    if (chosen.some((r, k) => r !== reads[k])) {
      if (cleaned.ruled) ruledParts = [...ruledParts, ...chosen.filter((r, k) => r !== reads[k]).map((r) => r.region)];
      reads = chosen;
      cleanedHow = cleanOptions.darkInkOnly ? 'dark-ink' : true;
    }
  }
  const headed = config.grid !== false && border === 0 ? await headedRead(worker, input, options) : undefined;
  // The app's second look at weak words (ocr.ts `rereadWeakWords`), part by
  // part, from the page as rendered. --no-reread measures without it.
  if (config.reread !== false && border === 0 && headed === undefined) {
    const again = [];
    for (const r of reads) {
      const re = await rereadBlocks(worker, input, r.blocks, { x: r.region.x0, y: r.region.y0 }, options, reads.flatMap(part => part.blocks ?? []), { width: r.region.x1 - r.region.x0, height: r.region.y1 - r.region.y0 });
      seconds += re.seconds;
      again.push(re.blocks === r.blocks ? r : { ...r, blocks: re.blocks });
    }
    reads = again;
  }
  const out = laidOutParts(reads, config, { keepBlocks, dpi, rotation, border, width: first.width, height: first.height, seconds });
  const inRuledPart = (l) => l.box !== undefined && ruledParts.some((r) => (l.box.x0 + l.box.x1) / 2 >= r.x0 && (l.box.x0 + l.box.x1) / 2 < r.x1 && (l.box.y0 + l.box.y1) / 2 >= r.y0 && (l.box.y0 + l.box.y1) / 2 < r.y1);
  if (ruledParts.length > 0) out.lines = out.lines.map((l) => (inRuledPart(l) ? { ...l, text: withoutRuleMarks(l.text) } : l));
  if (cleanedHow !== undefined) out.cleaned = cleanedHow;
  if (headed !== undefined) Object.assign(out, { lines: withGridLines(out.lines, headed.tables), grid: true });
  return out;
}

/** White round a re-read crop, in pixels (ocr.ts REREAD_PAD). */
const REREAD_PAD = 8;

/** The app's second look at weak words (ocr.ts rereadWeakWords) and at the
 * gaps of the page or part (ocr.ts readGaps), in Node. The crop and pixel
 * boxes are relative to the part given by offset, `size` pixels large. */
async function rereadBlocks(worker, image, blocks, offset, options, context, size) {
  const candidates = rereadTasks(blocks);
  if (!blocks?.length) return { blocks, seconds: 0 };
  const { createCanvas, loadImage } = await import('@napi-rs/canvas');
  const img = await loadImage(image);
  const replace = new Map();
  let seconds = 0;
  for (const task of candidates) {
    const { word } = task;
    if (task.kind === 'pixels') {
      const { x0, y0, x1, y1 } = word.bbox;
      const gap = createCanvas(x1 - x0, y1 - y0);
      const ctx = gap.getContext('2d');
      ctx.drawImage(img, x0 + offset.x, y0 + offset.y, gap.width, gap.height, 0, 0, gap.width, gap.height);
      const chosen = task.choose(ctx.getImageData(0, 0, gap.width, gap.height).data);
      if (chosen) replace.set(word, chosen);
      continue;
    }
    const at = task.box ?? word.bbox;
    const crop = rereadBox({ x0: at.x0 + offset.x, y0: at.y0 + offset.y, x1: at.x1 + offset.x, y1: at.y1 + offset.y }, img.width, img.height);
    const w = crop.x1 - crop.x0;
    const h = crop.y1 - crop.y0;
    if (w < 4 || h < 4) continue;
    const source = createCanvas(w, h);
    const sctx = source.getContext('2d');
    sctx.drawImage(img, crop.x0, crop.y0, w, h, 0, 0, w, h);
    const px = sctx.getImageData(0, 0, w, h);
    eraseCrossingRules(px.data, w, h);
    sctx.putImageData(px, 0, 0);
    const readings = [];
    for (const scale of task.widths) {
      const nw = Math.max(1, Math.round(w * scale));
      const narrowed = createCanvas(nw + 2 * REREAD_PAD, h + 2 * REREAD_PAD);
      const nctx = narrowed.getContext('2d');
      nctx.fillStyle = '#fff';
      nctx.fillRect(0, 0, narrowed.width, narrowed.height);
      nctx.imageSmoothingEnabled = true;
      nctx.imageSmoothingQuality = 'high';
      nctx.drawImage(source, 0, 0, w, h, REREAD_PAD, REREAD_PAD, nw, h);
      const t0 = process.hrtime.bigint();
      const { data } = await worker.recognize(narrowed.toBuffer('image/png'), { ...options, tessedit_pageseg_mode: task.psm ?? REREAD_PSM }, { blocks: true, text: false });
      seconds += Number(process.hrtime.bigint() - t0) / 1e9;
      readings.push(rereadWords(data.blocks, { x0: crop.x0 - offset.x, y0: crop.y0 - offset.y, x1: crop.x1 - offset.x, y1: crop.y1 - offset.y }, scale, REREAD_PAD));
    }
    const chosen = task.choose(readings);
    if (chosen !== undefined) replace.set(word, chosen);
  }
  const words = replace.size > 0 ? withRereadWords(blocks, replace) : blocks;
  const reviewed = await reviewTable(words, async (...args) => {
    const canvas = createCanvas(1, 1);
    paintTableCrop(canvas, img, offset, ...args);
    const t0 = process.hrtime.bigint();
    const { data } = await worker.recognize(canvas.toBuffer('image/png'), { ...options, tessedit_pageseg_mode: REREAD_PSM, ...cropOptions(args[4]) }, { blocks: true, text: false });
    seconds += Number(process.hrtime.bigint() - t0) / 1e9;
    return (data.blocks ?? []).flatMap(b => b.paragraphs.flatMap(p => p.lines.flatMap(l => l.words)));
  }, context);
  const found = [];
  for (const { box, ink } of gapsOf(reviewed, size.width, size.height)) {
    const w = box.x1 - box.x0;
    const h = box.y1 - box.y0;
    const strip = createCanvas(w + 2 * REREAD_PAD, h + 2 * REREAD_PAD);
    const ctx = strip.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, strip.width, strip.height);
    ctx.drawImage(img, box.x0 + offset.x, box.y0 + offset.y, w, h, REREAD_PAD, REREAD_PAD, w, h);
    if (!hasPrint(ctx.getImageData(0, 0, strip.width, strip.height).data, strip.width, strip.height, ink)) continue;
    const t0 = process.hrtime.bigint();
    const { data } = await worker.recognize(strip.toBuffer('image/png'), { ...options, tessedit_pageseg_mode: GAP_PSM }, { blocks: true, text: false });
    seconds += Number(process.hrtime.bigint() - t0) / 1e9;
    found.push(...headingLines(data.blocks, box.x0 - REREAD_PAD, box.y0 - REREAD_PAD));
  }
  return { blocks: withHeadingLines(reviewed, found), changed: replace.size + Number(reviewed !== words) + found.length, seconds };
}

/** The app's cell-by-cell reading of a ruled grid (ocr.ts, src/transcript/
 * ocr-grid.ts; DGS 2026-12-09), in node: the tables found on the page
 * image, each crop turned black and white and read as ocr.ts reads it.
 * Two equal tables ruled only between their columns are read as
 * ocr-columns.ts reads them (transcript sweep 2026-12-23).
 * Undefined on a page with no such table, or none worth reading given the
 * page reading kept (`page`: its blocks and mean confidence). */
export async function gridRead(worker, image, options = {}, page = undefined) {
  const { createCanvas, loadImage } = await import('@napi-rs/canvas');
  const img = await loadImage(image);
  const canvas = createCanvas(img.width, img.height);
  const ctx = canvas.getContext('2d');
  ctx.drawImage(img, 0, 0);
  const pixels = ctx.getImageData(0, 0, img.width, img.height).data;
  const tables = ruledTables(pixels, img.width, img.height);
  if (tables.length === 0 && !(page?.lines ?? []).some(tableHeading)) {
    // Two equal tables ruled only between their columns (ocr-columns.ts).
    const print = printOf(pixels, img.width, img.height);
    const pair = columnTables(pixels, img.width, img.height, print);
    if (pair.length === 0) return undefined;
    const readings = await readColumnTables(pair, print, pieceReader(worker, canvas, createCanvas(1, 1), print, options));
    return readsCourses(readings) ? { tables: readings.map((r) => ({ box: r.table.box, lines: gridLines(r) })), score: Infinity } : undefined;
  }
  if (tables.length === 0 || (page !== undefined && !gridWorthReading(tables, page.blocks, page.confidence))) return undefined;
  const crop = (box, scale, blackAndWhite = true, threshold = GRID_BLACK_BELOW) => {
    const w = box.x1 - box.x0;
    const h = box.y1 - box.y0;
    const c = createCanvas(Math.round(w * scale) + 2 * GRID_CELL_MARGIN, Math.round(h * scale) + 2 * GRID_CELL_MARGIN);
    const cx = c.getContext('2d');
    cx.fillStyle = '#fff';
    cx.fillRect(0, 0, c.width, c.height);
    cx.drawImage(canvas, box.x0, box.y0, w, h, GRID_CELL_MARGIN, GRID_CELL_MARGIN, Math.round(w * scale), Math.round(h * scale));
    if (!blackAndWhite) return c.toBuffer('image/png');
    const px = cx.getImageData(0, 0, c.width, c.height);
    for (let i = 0; i < px.data.length; i += 4) {
      const v = 0.299 * px.data[i] + 0.587 * px.data[i + 1] + 0.114 * px.data[i + 2] < threshold ? 0 : 255;
      px.data[i] = px.data[i + 1] = px.data[i + 2] = v;
    }
    cx.putImageData(px, 0, 0);
    return c.toBuffer('image/png');
  };
  const engine = {
    async strip(box) {
      const { data } = await worker.recognize(crop(box, 1, false), options, { blocks: true, text: false });
      const lines = [];
      for (const b of data.blocks ?? []) for (const p of b.paragraphs ?? []) for (const l of p.lines ?? []) lines.push({ text: l.text, confidence: l.confidence, y: box.y0 + (l.bbox.y0 + l.bbox.y1) / 2 - GRID_CELL_MARGIN });
      return lines;
    },
    async line(box, scale, mode) {
      const { data } = await worker.recognize(crop(box, scale, !mode || mode === 'light', mode === 'light' ? 180 : GRID_BLACK_BELOW), { ...options, tessedit_pageseg_mode: mode === 'block' ? '6' : GRID_LINE_PSM }, { text: true });
      return { text: data.text ?? '', confidence: data.confidence ?? 0 };
    },
    ink(box) {
      const px = ctx.getImageData(box.x0, box.y0, Math.max(1, box.x1 - box.x0), Math.max(1, box.y1 - box.y0)).data;
      let dark = 0;
      for (let i = 0; i < px.length; i += 4) if (0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2] < GRID_BLACK_BELOW) dark += 1;
      return dark;
    },
  };
  const readings = await readGrid(tables, engine);
  return { tables: readings.map((r) => ({ box: r.table.box, lines: gridLines(r) })), score: gridScore(readings) };
}

/** The engine on the pieces of a page painted onto `c` (ocr.ts `pieceReader`). */
function pieceReader(worker, page, c, print, options) {
  return async (boxes, scale, as) => {
    const texts = paintPieces(page, c, boxes, scale, print);
    const { data } = await worker.recognize(c.toBuffer('image/png'), { ...options, tessedit_pageseg_mode: PIECE_PSM[as] }, { text: true, blocks: true });
    return texts(data);
  };
}

/** The app's cell-by-cell reading of two tables headed by their column words
 * (ocr.ts `readHeadedPage`, ocr-columns.ts `headedTables`), in node; on a page
 * read whole or part by part, and taken when it is found. */
export async function headedRead(worker, image, options = {}) {
  const { createCanvas, loadImage } = await import('@napi-rs/canvas');
  const img = await loadImage(image);
  const canvas = createCanvas(img.width, img.height);
  const ctx = canvas.getContext('2d');
  ctx.drawImage(img, 0, 0);
  const pixels = ctx.getImageData(0, 0, img.width, img.height).data;
  const print = printOf(pixels, img.width, img.height);
  const headed = headedTables(pixels, img.width, img.height, print);
  if (headed.length === 0) return undefined;
  const readings = await readHeadedTables(headed, print, pieceReader(worker, canvas, createCanvas(1, 1), print, options));
  return readings ? { tables: headedBlocks(readings), score: gridScore(readings) } : undefined;
}

/** One page image (a path or a Buffer) through the engine. Returns the
 * app-shaped lines, the seconds the recognize call took, the engine's
 * rotation estimate when --rotate-auto was on, the image's pixel size, the
 * column hint for the next page, and the trimmed blocks when `keepBlocks` is
 * set (the pin script). `dpi` is the image's own (a page given directly;
 * `--image-dpi`), else the page is taken as rendered at 72 × config.scale;
 * `hint` is the previous page's column layout. */
export async function recognizePage(worker, image, config = BASELINE_CONFIG, { keepBlocks = false, dpi, hint, rotation = 0, label } = {}) {
  let input = config.threshold !== undefined ? await thresholdImage(image, Number(config.threshold)) : image;
  const border = Number(config.border ?? 0);
  if (rotation !== 0 || border > 0) input = await redrawImage(input, { rotation, border });
  const options = config.rotateAuto ? { rotateAuto: true } : {};
  const pageDpiValue = dpi ?? config.imageDpi ?? (config.scale === 'auto' ? undefined : 72 * config.scale);
  if (pageDpiValue === undefined) throw new Error('recognizePage: a page image needs its dpi (--image-dpi) when --scale is auto');
  // A per-page dpi hint (--dpi auto) is a recognize-call parameter: tesseract.js sets any
  // option it does not know as a Tesseract variable for that call and restores it after.
  if (config.dpi === 'auto') options.user_defined_dpi = String(Math.round(pageDpiValue));
  // The app's ruled-table reading (ocr.ts, DGS 2026-12-07): the parts read one at a time.
  const parts = config.panels === false ? undefined : await panelParts(input);
  if (parts !== undefined) return recognizeParts(worker, input, parts, config, options, { keepBlocks, dpi: pageDpiValue, rotation, border });
  const t0 = process.hrtime.bigint();
  const { data } = await worker.recognize(input, options, { blocks: true, text: false, ...(config.binaryDir ? { imageBinary: true } : {}) });
  const seconds = Number(process.hrtime.bigint() - t0) / 1e9;
  if (config.binaryDir && data.imageBinary) {
    mkdirSync(config.binaryDir, { recursive: true });
    const name = `${(label ?? (typeof image === 'string' ? basename(image).replace(/\.[a-z]+$/i, '') : 'page'))}${rotation ? `-r${rotation}` : ''}.binary.png`;
    writeFileSync(join(config.binaryDir, name), Buffer.from(data.imageBinary.replace(/^data:image\/png;base64,/, ''), 'base64'));
  }
  const padded = imageSize(input);
  // With a border, the words are reported in the padded image; the lines are the page's.
  const blocks = border > 0 ? shiftBlocks(data.blocks, -border, -border) : data.blocks;
  const width = padded.width - 2 * border;
  const height = padded.height - 2 * border;
  const scale = pageDpiValue / 72;
  const read = linesFromBlocks(blocks, { width, height, scale, hint, engineLines: config.engineLines, interword: config.interword, lineConfidence: config.lineConfidence, words: config.words });
  const out = { lines: read.lines, hint: read.hint, seconds, rotateRadians: data.rotateRadians ?? 0, width, height, rotation, meanConfidence: meanWordConfidence(data.blocks) };
  // The app's second reading of a poorly read page, from a cleaned copy
  // (ocr.ts, OCR_CLEAN_RETRY_BELOW): kept when it reads clearer. --no-clean
  // (config.cleanRetry false) measures without it.
  // The blocks of the reading kept, for the grid's comparison below.
  let keptBlocks = data.blocks;
  let keptRuled = false;
  for (const [below, cleanOptions] of [[OCR_CLEAN_RETRY_BELOW, {}], [OCR_DARK_INK_RETRY_BELOW, { darkInkOnly: true }]]) {
    if (config.cleanRetry === false || border !== 0 || out.meanConfidence >= below) continue;
    const cleaned = await cleanedImage(input, cleanOptions);
    const t1 = process.hrtime.bigint();
    const { data: again } = await worker.recognize(cleaned.buffer, options, { blocks: true, text: false });
    out.seconds += Number(process.hrtime.bigint() - t1) / 1e9;
    const confidence = meanWordConfidence(again.blocks);
    if (confidence > out.meanConfidence) {
      const reread = linesFromBlocks(again.blocks, { width, height, scale, hint, engineLines: config.engineLines, interword: config.interword, lineConfidence: config.lineConfidence, words: config.words });
      const lines = cleaned.ruled ? reread.lines.map((l) => ({ ...l, text: withoutRuleMarks(l.text) })) : reread.lines;
      Object.assign(out, { lines, hint: reread.hint, meanConfidence: confidence, cleaned: cleanOptions.darkInkOnly ? 'dark-ink' : true });
      keptBlocks = again.blocks;
      keptRuled = cleaned.ruled;
      if (keepBlocks) out.blocks = trimBlocks(again.blocks);
    }
  }
  // The app's cell-by-cell reading of a page holding a ruled grid that its
  // reading read poorly or passed over (ocr.ts, DGS 2026-12-09): kept when it
  // reads more of the table, more surely, than the page reading did there.
  // --no-grid (config.grid false) measures without it.
  if (config.grid !== false && border === 0) {
    const t2 = process.hrtime.bigint();
    const grid = await gridRead(worker, input, options, { blocks: keptBlocks, confidence: out.meanConfidence, lines: out.lines });
    out.seconds += Number(process.hrtime.bigint() - t2) / 1e9;
    if (grid !== undefined && grid.score > pageScore(keptBlocks, grid.tables.map((t) => t.box))) Object.assign(out, { lines: withGridLines(out.lines, grid.tables), grid: true });
    if (!out.grid) {
      const t3 = process.hrtime.bigint();
      const headed = await headedRead(worker, input, options);
      out.seconds += Number(process.hrtime.bigint() - t3) / 1e9;
      if (headed !== undefined) Object.assign(out, { lines: withGridLines(out.lines, headed.tables), grid: true });
    }
  }
  // The app's second look at weak words (ocr.ts `rereadWeakWords`), not where
  // the grid's reading was kept. --no-reread measures without it.
  if (config.reread !== false && border === 0 && !out.grid) {
    const re = await rereadBlocks(worker, input, keptBlocks, { x: 0, y: 0 }, options, undefined, { width, height });
    out.seconds += re.seconds;
    if (re.blocks !== keptBlocks) {
      const relaid = linesFromBlocks(re.blocks, { width, height, scale, hint, engineLines: config.engineLines, interword: config.interword, lineConfidence: config.lineConfidence, words: config.words });
      Object.assign(out, { lines: keptRuled ? relaid.lines.map((l) => ({ ...l, text: withoutRuleMarks(l.text) })) : relaid.lines, hint: relaid.hint, reread: re.changed });
      if (keepBlocks) out.blocks = trimBlocks(re.blocks);
    }
    if (out.lines.some(tableHeading)) {
      const { createCanvas, loadImage } = await import('@napi-rs/canvas');
      const img = await loadImage(input);
      const ctx = createCanvas(width, height).getContext('2d');
      ctx.drawImage(img, 0, 0);
      const canvas = createCanvas(1, 1);
      await reviewPageTables(out.lines, ctx.getImageData(0, 0, width, height).data, width, img, canvas, async psm => {
        const t0 = process.hrtime.bigint();
        const { data } = await worker.recognize(canvas.toBuffer('image/png'), { ...options, tessedit_pageseg_mode: psm }, { blocks: true });
        out.seconds += Number(process.hrtime.bigint() - t0) / 1e9;
        return (data.blocks ?? []).flatMap(b => b.paragraphs.flatMap(p => p.lines));
      });
    }
    if (re.blocks !== keptBlocks) return out;
  }
  if (out.cleaned) return out;
  if (keepBlocks) out.blocks = trimBlocks(blocks);
  return out;
}

/** The four-rotation trial (plan step 2.4): the page read at 0°, 90°, 180°
 * and 270°; the reading with the highest mean word confidence wins and its
 * rotation is handed on for the document's other pages. `seconds` is the
 * whole trial's engine time (about four times one page's). */
export async function rotationTrial(worker, image, config, extra = {}) {
  let best = await recognizePage(worker, image, config, { ...extra, rotation: 0 });
  const trial = { 0: Math.round(best.meanConfidence * 10) / 10 };
  let seconds = best.seconds;
  // The app's early exit (OCR_ORIENTATION_TRIAL_SKIP_ABOVE): a page that reads well as
  // it comes is not tried turned; --trial-always measures all four turns regardless.
  if (config.trialAlways || best.meanConfidence < OCR_ORIENTATION_TRIAL_SKIP_ABOVE) {
    const asItCame = best.meanConfidence;
    for (const rotation of OCR_TRIAL_TURNS) {
      const page = await recognizePage(worker, image, config, { ...extra, rotation });
      trial[rotation] = Math.round(page.meanConfidence * 10) / 10;
      seconds += page.seconds;
      // The app's rule: a turned reading wins only by OCR_ORIENTATION_TRIAL_MARGIN over the page as it came.
      if (page.meanConfidence > best.meanConfidence && page.meanConfidence >= asItCame + OCR_ORIENTATION_TRIAL_MARGIN) best = page;
    }
  }
  return { ...best, seconds, trial };
}

/** A document the way ocr.ts reads one: a PDF rendered by pdfjs at
 * `config.scale` (72 × scale dpi — the browser's canvas), its first
 * `maxPages` pages recognised in order, an empty line after each; or a
 * single page image as is. `workDir` receives the rendered PNGs (the caller
 * cleans up). */
export async function ocrDocument(worker, file, config = BASELINE_CONFIG, workDir, extra = {}) {
  const isPdf = /\.pdf$/i.test(file);
  let pageFiles;
  let pageDpis; // per page, for a PDF (a page image's dpi is the caller's --image-dpi)
  let scanDpis; // per page, for a PDF: the scan's own resolution (undefined when no image is painted)
  if (isPdf) {
    const dir = workDir ?? mkdtempSync(join(tmpdir(), 'ocr-run-'));
    const rendered = await pdfToPagePngsAt(file, (page) => pageDpi(config, page), dir);
    pageFiles = rendered.map((r) => r.path);
    pageDpis = rendered.map((r) => r.dpi);
    scanDpis = rendered.map((r) => r.scanDpi);
  } else {
    pageFiles = [file];
  }
  const pagesTotal = pageFiles.length;
  const pagesRead = Math.min(pagesTotal, config.maxPages);
  const lines = [];
  const pages = [];
  let seconds = 0;
  let hint; // the previous page's column layout, as ocr.ts hands it on
  let rotation = 0; // the rotation the trial on page 1 chose (--rotation-trial)
  for (let p = 0; p < pagesRead; p++) {
    const pageExtra = { ...extra, ...(isPdf ? { dpi: pageDpis[p] } : {}), hint, rotation };
    const page = p === 0 && config.rotationTrial ? await rotationTrial(worker, pageFiles[p], config, pageExtra) : await recognizePage(worker, pageFiles[p], config, pageExtra);
    rotation = page.rotation;
    hint = page.hint;
    lines.push(...page.lines.map((l) => ({ ...l, page: p + 1 }))); // as ocr.ts numbers them
    lines.push({ text: '', confidence: 100 }); // ocr.ts:94 — the page break
    seconds += page.seconds;
    pages.push({ file: pageFiles[p], lines: page.lines.length, seconds: page.seconds, rotateRadians: page.rotateRadians, ...(isPdf ? { dpi: pageDpis[p], scanDpi: scanDpis[p] } : {}), rotation: page.rotation, meanConfidence: Math.round(page.meanConfidence * 10) / 10, ...(page.trial ? { trial: page.trial } : {}), ...(page.blocks ? { blocks: page.blocks } : {}) });
  }
  return { file, lines, pages, pagesRead, pagesTotal, seconds, renderedPages: isPdf ? pageFiles : [] };
}

/** Command-line knobs → a config layer (undefined = not given) + the files. */
export function parseOcrArgs(argv) {
  const knobs = {};
  const files = [];
  let out;
  let configFile;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const next = () => {
      const v = argv[++i];
      if (v === undefined) throw new Error(`${a} needs a value`);
      return v;
    };
    if (a === '--scale') {
      const v = next();
      knobs.scale = v === 'auto' ? 'auto' : Number(v);
    } else if (a === '--psm') knobs.psm = Number(next());
    else if (a === '--dpi') {
      const v = next();
      knobs.dpi = v === 'auto' ? 'auto' : Number(v);
    } else if (a === '--border') knobs.border = Number(next());
    else if (a === '--rotation-trial') knobs.rotationTrial = true;
    else if (a === '--no-rotation-trial') knobs.rotationTrial = false;
    else if (a === '--trial-always') knobs.trialAlways = true;
    else if (a === '--no-clean') knobs.cleanRetry = false;
    else if (a === '--no-grid') knobs.grid = false;
    else if (a === '--no-reread') knobs.reread = false;
    else if (a === '--binary-dir') knobs.binaryDir = resolve(next());
    else if (a === '--engine-lines') knobs.engineLines = true;
    else if (a === '--interword') knobs.interword = true;
    else if (a === '--no-interword') knobs.interword = false;
    else if (a === '--line-confidence') {
      knobs.lineConfidence = next();
      if (knobs.lineConfidence !== 'min-word' && knobs.lineConfidence !== 'engine-line') throw new Error(`--line-confidence takes min-word or engine-line (got ${knobs.lineConfidence})`);
    } else if (a === '--image-dpi') knobs.imageDpi = Number(next());
    else if (a === '--threshold') knobs.threshold = Number(next());
    else if (a === '--invert') knobs.invert = Number(next());
    else if (a === '--rotate-auto') knobs.rotateAuto = true;
    else if (a === '--words') knobs.words = true;
    else if (a === '--panels') knobs.panels = true;
    else if (a === '--no-panels') knobs.panels = false;
    else if (a === '--max-pages') knobs.maxPages = Number(next());
    else if (a === '--config') configFile = resolve(next());
    else if (a === '--out') out = resolve(next());
    else if (a.startsWith('--')) throw new Error(`unknown option ${a} (see the header of scripts/dev/ocr-bench/ocr-run.mjs)`);
    else files.push(resolve(a));
  }
  const fromFile = configFile ? JSON.parse(readFileSync(configFile, 'utf8')) : undefined;
  const config = mergeConfig(fromFile, knobs);
  if (configFile && !knobs.name && fromFile?.name === undefined) config.name = basename(configFile).replace(/\.json$/, '');
  return { config, files, out };
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const { config, files, out } = parseOcrArgs(process.argv.slice(2));
  if (files.length === 0) {
    console.error('usage: node --experimental-strip-types scripts/dev/ocr-bench/ocr-run.mjs [knobs] file.pdf|page.png …  (knobs: see the file header)');
    process.exit(2);
  }
  const worker = await createOcrWorker(config);
  const workDir = mkdtempSync(join(tmpdir(), 'ocr-run-'));
  const documents = [];
  try {
    for (const file of files) {
      const doc = await ocrDocument(worker, file, config, workDir);
      documents.push(doc);
      console.log(`${basename(file)}: ${doc.pagesRead}/${doc.pagesTotal} page(s), ${doc.lines.length} lines, ${doc.seconds.toFixed(2)} s${doc.pages.map((pg) => `${pg.trial ? ` [trial ${Object.entries(pg.trial).map(([r, c]) => `${r}°:${c}`).join(' ')} → ${pg.rotation}°]` : ''}`).join('')}`);
      if (!out) for (const l of doc.lines) console.log(l.text === '' ? '' : `  [${String(Math.round(l.confidence)).padStart(3)}] ${l.text}`);
    }
  } finally {
    await worker.terminate();
    rmSync(workDir, { recursive: true, force: true });
  }
  if (out) {
    writeFileSync(out, JSON.stringify({ config, documents }, null, 1));
    console.log(`wrote ${out}`);
  }
}
