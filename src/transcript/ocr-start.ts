// Why the OCR engine did not start (red-team RT-120, 2026-12-11). No DOM and
// no engine here, so the import rows ask it without loading the OCR code, and
// node tests it.
//
// Two causes need different sentences. A browser that cannot run the engine
// (WebAssembly refused on the page, or no WebAssembly SIMD) is told to use a
// system-generated PDF: trying again changes nothing. A browser that can run
// it, but whose engine files did not arrive (a dropped connection on first
// use, a refused or missing file), is told to try again: the same scan reads
// once the files arrive. Telling them apart by the error's text would depend
// on each browser's wording; ocr.ts tests the browser first, so whatever fails
// after that, while the engine starts, is a file that did not arrive.

/** The name a start failure carries once the browser was found able to run
 * the engine. A name, not a class: it survives minification and a module
 * loaded twice. */
export const OCR_DOWNLOAD_ERROR = 'OcrDownloadError';

/** `cause`, marked as an engine file that did not arrive. */
export function ocrDownloadError(cause: unknown): Error {
  const err = new Error(`The text reader could not be downloaded: ${cause instanceof Error ? cause.message : String(cause)}`);
  err.name = OCR_DOWNLOAD_ERROR;
  return err;
}

export function isOcrDownloadError(err: unknown): boolean {
  return typeof err === 'object' && err !== null && (err as { name?: unknown }).name === OCR_DOWNLOAD_ERROR;
}

/** The engine's core is its SIMD build (public/ocr/tesseract-core-simd-lstm.wasm;
 * browsers from 2021 on). This is the smallest module that uses a SIMD
 * instruction, the probe tesseract.js itself makes (wasm-feature-detect): it
 * validates only where that core can run. */
const SIMD_PROBE = new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11]);

export function wasmSimdSupported(): boolean {
  try {
    return typeof WebAssembly === 'object' && WebAssembly.validate(SIMD_PROBE);
  } catch {
    return false;
  }
}

/** Where tesseract.js kept the English model before red-team RT-294
 * (2026-12-11): idb-keyval's database for the whole origin, under a key that
 * names no version — so a model the maintainer re-published never reached a
 * browser that had run OCR once. The engine now starts with `cacheMethod:
 * 'none'` (the model comes through the browser's HTTP cache, revalidated like
 * the worker and the core); the copy an earlier build left is deleted when the
 * engine starts and at Reset. The key alone, never the database: other pages
 * of the origin may keep their own entries in it. */
export const OCR_MODEL_CACHE = { database: 'keyval-store', store: 'keyval', key: './eng.traineddata' } as const;

/** Deletes that copy, if there is one; creates nothing, waits for nothing,
 * and never throws (a browser with no IndexedDB, or one that refuses it, has
 * nothing to forget). */
export function forgetCachedOcrModel(): void {
  try {
    if (typeof indexedDB === 'undefined') return;
    const open = indexedDB.open(OCR_MODEL_CACHE.database);
    // No such database yet: it is not made here (the request then fails, quietly).
    open.onupgradeneeded = () => open.transaction?.abort();
    open.onerror = (e) => e.preventDefault();
    open.onsuccess = () => {
      const db = open.result;
      try {
        if (db.objectStoreNames.contains(OCR_MODEL_CACHE.store)) db.transaction(OCR_MODEL_CACHE.store, 'readwrite').objectStore(OCR_MODEL_CACHE.store).delete(OCR_MODEL_CACHE.key);
      } catch {
        // nothing to forget
      } finally {
        db.close();
      }
    };
  } catch {
    // nothing to forget
  }
}
