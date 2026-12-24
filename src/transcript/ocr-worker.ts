// How the text reader's worker starts (2026-12-24): tesseract.js's own worker,
// with its engine as two files instead of one.
//
// The engine ships twice in tesseract.js-core: as one script that holds the
// WebAssembly written out as text (3.9 MB, 1.46 MB as downloaded), and as a
// small script beside the .wasm file itself (1.08 MB as downloaded, compiled
// while it arrives). The app used the first until 2026-12-24.
//
// The small script looks for the .wasm beside its own address. The worker has
// none: it starts from a blob: URL, so that it keeps the page's
// Content-Security-Policy — a worker started from the site's own address would
// have no policy at all (scripts/csp.ts). So the lines below say where the file
// is, with the setting the engine has for it (Emscripten's `locateFile`).
// tesseract.js's worker takes the engine from `self.TesseractCore` and loads
// one itself only when there is none; public/ocr/worker.min.js is a copy of
// tesseract.js's file, and e2e step 4a′ and the scans it reads fail if a newer
// copy no longer does.

/** The files of public/ocr/ the worker loads, but for the English model. */
export const OCR_WORKER_FILES = ['tesseract-core-simd-lstm.js', 'tesseract-core-simd-lstm.wasm', 'worker.min.js'] as const;

/** The worker's few lines. `asset` gives a file's full address. */
export function ocrWorkerScript(asset: (name: string) => string): string {
  const [engine, wasm, worker] = OCR_WORKER_FILES.map((name) => JSON.stringify(asset(name)));
  return [
    `importScripts(${engine});`,
    'const engine = self.TesseractCore;',
    `self.TesseractCore = (options) => engine({ ...options, locateFile: () => ${wasm} }).catch((e) => {`,
    // tesseract.js does not hear of an engine that could not start (its .wasm
    // missing or cut off) and would wait for good, every import blocked with it
    // (red-team RT-105). Thrown here, it ends the start as a missing script does.
    '  setTimeout(() => { throw e; });',
    '  return new Promise(() => {});',
    '});',
    `importScripts(${worker});`,
  ].join('\n');
}

/** The worker's address for tesseract.js's `workerPath`, with `workerBlobURL`
 * false: the page makes the blob: URL here, instead of tesseract.js. */
export function ocrWorkerUrl(asset: (name: string) => string): string {
  return URL.createObjectURL(new Blob([ocrWorkerScript(asset)], { type: 'text/javascript' }));
}
