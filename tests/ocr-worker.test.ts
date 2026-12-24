// The text reader's worker loads its engine as two files (2026-12-24;
// src/transcript/ocr-worker.ts). These tests run its few lines against a stub
// worker; the engine itself runs in the e2e (drive-transcript.mjs, step 4a′ on).
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { OCR_WORKER_FILES, ocrWorkerScript } from '../src/transcript/ocr-worker.ts';

type Engine = (options: Record<string, unknown>) => Promise<unknown>;
const asset = (name: string): string => `https://example.test/app/ocr/${name}`;

/** Runs the lines as the worker would: what they loaded, the engine they leave for tesseract.js, and what they throw later. */
function run(engine: Engine): { loaded: string[]; core: Engine; thrown: () => unknown[] } {
  const loaded: string[] = [];
  const later: (() => void)[] = [];
  const self: Record<string, unknown> = {};
  const importScripts = (url: string): void => {
    loaded.push(url);
    if (url.endsWith('tesseract-core-simd-lstm.js')) self['TesseractCore'] = engine;
    else assert.notEqual(self['TesseractCore'], engine, 'tesseract.js’s worker must find the engine that knows its file');
  };
  new Function('importScripts', 'self', 'setTimeout', ocrWorkerScript(asset))(importScripts, self, (f: () => void) => later.push(f));
  const thrown = (): unknown[] =>
    later.map((f) => {
      try {
        f();
        return undefined;
      } catch (e) {
        return e;
      }
    });
  return { loaded, core: self['TesseractCore'] as Engine, thrown };
}

describe('the text reader’s worker', () => {
  it('loads the engine, then tesseract.js’s worker, and says where the engine’s .wasm is', async () => {
    const asked: Record<string, unknown>[] = [];
    const { loaded, core } = run((options) => (asked.push(options), Promise.resolve('ready')));
    assert.deepEqual(loaded, [asset('tesseract-core-simd-lstm.js'), asset('worker.min.js')]);
    const progress = (): void => {};
    assert.equal(await core({ TesseractProgress: progress }), 'ready');
    assert.equal(asked[0]!['TesseractProgress'], progress, 'tesseract.js’s own options are passed on');
    assert.equal((asked[0]!['locateFile'] as (f: string, dir: string) => string)('tesseract-core-simd-lstm.wasm', ''), asset('tesseract-core-simd-lstm.wasm'));
  });

  it('an engine that cannot start is thrown where the page hears it, not left waiting (red-team RT-105)', async () => {
    const broken = new Error('Aborted(CompileError)');
    const { core, thrown } = run(() => Promise.reject(broken));
    let settled = false;
    void core({}).then(() => (settled = true), () => (settled = true));
    await new Promise((r) => setImmediate(r));
    assert.deepEqual(thrown(), [broken]);
    assert.equal(settled, false);
  });

  it('every file it loads is in public/ocr', () => {
    for (const name of OCR_WORKER_FILES) assert.ok(existsSync(join(import.meta.dirname, '../public/ocr', name)), name);
  });
});
