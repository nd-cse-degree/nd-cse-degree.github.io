// Files fetched before the click that needs them (src/ui/idle.ts, 2026-12-24).
import assert from 'node:assert/strict';
import { afterEach, describe, it } from 'node:test';
import { whenIdle } from '../src/ui/idle.ts';

const page = (onLine: boolean, idle?: (run: () => void) => void): void => {
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { onLine } });
  Object.defineProperty(globalThis, 'window', { configurable: true, value: { ...(idle ? { requestIdleCallback: idle } : {}), setTimeout: (run: () => void) => run() } });
};

describe('files fetched while the page is idle', () => {
  afterEach(() => {
    delete (globalThis as { window?: unknown }).window;
  });
  it('are asked for once the browser says it is idle — or, in Safari, a little later', () => {
    let asked = 0;
    let run: (() => void) | undefined;
    page(true, (r) => (run = r));
    assert.equal(whenIdle(() => Promise.resolve((asked += 1))), true);
    assert.equal(asked, 0, 'not during the draw');
    run!();
    assert.equal(asked, 1);
    page(true);
    whenIdle(() => Promise.resolve((asked += 1)));
    assert.equal(asked, 2);
  });
  it('are not asked for offline, and the caller is told: Safari would remember the failure', () => {
    page(false);
    assert.equal(whenIdle(() => assert.fail('asked for')), false);
  });
  it('a file that does not come is the click’s to report, not an unhandled error', async () => {
    const unhandled: unknown[] = [];
    const note = (e: unknown): void => void unhandled.push(e);
    process.on('unhandledRejection', note);
    page(true);
    assert.equal(whenIdle(() => Promise.reject(new TypeError('Failed to fetch'))), true);
    await new Promise((r) => setTimeout(r, 5));
    process.off('unhandledRejection', note);
    assert.deepEqual(unhandled, []);
  });
});
