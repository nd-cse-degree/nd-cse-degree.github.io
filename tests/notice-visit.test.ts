// The opening notice once a visit (DGS 2026-12-22: “in the same visit, ask only
// once”): one browser tab on one Notre Dame day. The way through the two pages is
// checked in the browser (scripts/e2e/drive-app.mjs, checkNoticeOncePerVisit).
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { forgetNotice, noticeSeen, rememberNotice } from '../src/ui/state.ts';

const g = globalThis as { sessionStorage?: unknown };
const had = Object.getOwnPropertyDescriptor(globalThis, 'sessionStorage');
afterEach(() => {
  if (had) Object.defineProperty(globalThis, 'sessionStorage', had);
  else delete g.sessionStorage;
});
const give = (value: unknown): void => void Object.defineProperty(globalThis, 'sessionStorage', { value, configurable: true });

test('answered in this tab today; asked again on another day and after Reset', () => {
  const kept = new Map<string, string>();
  give({ getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v), removeItem: (k: string) => void kept.delete(k) });
  assert.equal(noticeSeen('2026-12-22'), false);
  rememberNotice('2026-12-22');
  assert.equal(noticeSeen('2026-12-22'), true);
  assert.equal(noticeSeen('2026-12-23'), false);
  assert.deepEqual([...kept.values()], ['2026-12-22'], 'the day alone is kept, nothing about the student');
  forgetNotice();
  assert.equal(noticeSeen('2026-12-22'), false);
  assert.equal(kept.size, 0);
});

test('a browser that refuses storage is asked at every load, without an error', () => {
  give({
    getItem: () => { throw new Error('SecurityError'); },
    setItem: () => { throw new Error('SecurityError'); },
    removeItem: () => { throw new Error('SecurityError'); },
  });
  rememberNotice('2026-12-22');
  forgetNotice();
  assert.equal(noticeSeen('2026-12-22'), false);
});
