// A page replaced by a newer version while it was open (DGS 2026-12-05: an ND
// import "sometimes shows a red error box and says it's an image … right after
// an update to the app"): the readers' hashed files were gone, and the import
// blamed the PDF. app-updated.ts compares the module scripts the page starts
// now with the ones running.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { APP_UPDATED_MESSAGE, moduleScriptsOf, replacedBy, clickLoadMessage, loadAtClick } from '../src/ui/app-updated.ts';

const BASE = 'https://example.github.io/app/';
const page = (main: string) =>
  `<!doctype html><html><head><script>try { (function () {})(); } catch (e) {}</script>` +
  `<script type="module" crossorigin src="./assets/${main}"></script>` +
  `<link rel="stylesheet" crossorigin href="./assets/index-Css1.css"></head><body><div id="app"></div></body></html>`;

describe('moduleScriptsOf — the module scripts a page starts', () => {
  it('reads the built page’s entry script as an absolute address, never its inline or classic scripts', () => {
    assert.deepEqual(moduleScriptsOf(page('index-Aaaa1111.js'), BASE), ['https://example.github.io/app/assets/index-Aaaa1111.js']);
    assert.deepEqual(moduleScriptsOf('<script src="classic.js"></script><script type="text/javascript" src="x.js"></script>', BASE), []);
  });
  it('reads single-quoted and unquoted attributes, in either order', () => {
    assert.deepEqual(moduleScriptsOf(`<script src='./a.js' type='module'></script><script type=module src=/b.js></script>`, BASE), [
      'https://example.github.io/app/a.js',
      'https://example.github.io/b.js',
    ]);
  });
});

describe('replacedBy — did a newer version replace the running page?', () => {
  const running = ['https://example.github.io/app/assets/index-Aaaa1111.js'];
  it('another entry script: replaced; the same one: not', () => {
    assert.equal(replacedBy(running, page('index-Bbbb2222.js'), BASE), true);
    assert.equal(replacedBy(running, page('index-Aaaa1111.js'), BASE), false);
  });
  it('no answer is "no": a served page without a module script (a host’s error page), or nothing running to compare', () => {
    assert.equal(replacedBy(running, '<html><body>Not Found</body></html>', BASE), false);
    assert.equal(replacedBy([], page('index-Bbbb2222.js'), BASE), false);
  });
  it('the row says so, and what to do (W-CL688)', () => {
    assert.match(APP_UPDATED_MESSAGE, /^This page was updated since you opened it/);
    assert.match(APP_UPDATED_MESSAGE, /Reload the page — your record stays in this browser — and import the transcript again\.$/);
  });
});

// Print and "Send summary to advisor" load a file at the click (red-team
// RT-161, 2026-12-10): after a deploy, or offline, the load failed unhandled
// and the click did nothing. Now the reason is told, by the same check.
describe('a file loaded at a click that cannot load', () => {
  it('gives the files when they load, and tells nothing', async () => {
    const told: boolean[] = [];
    assert.equal(await loadAtClick(async () => 'files', (r) => told.push(r), async () => true), 'files');
    assert.deepEqual(told, []);
  });
  it('tells whether a newer version replaced the page, and gives nothing', async () => {
    for (const replaced of [true, false]) {
      const told: boolean[] = [];
      assert.equal(await loadAtClick(() => Promise.reject(new TypeError('Failed to fetch dynamically imported module')), (r) => told.push(r), async () => replaced), undefined);
      assert.deepEqual(told, [replaced]);
    }
  });
  it('says which: updated (reload), or a file it needs (connection first)', () => {
    assert.equal(clickLoadMessage('print', true), 'This page was updated since you opened it, so Print could not start. Reload the page — your record stays in this browser — and print again.');
    assert.equal(clickLoadMessage('print', false), 'Print could not start — the page could not load a file it needs. Check your connection, then reload the page — your record stays in this browser.');
    assert.equal(clickLoadMessage('summary', true), 'This page was updated since you opened it, so the summary for your advisor could not be made. Reload the page — your record stays in this browser — and send it again.');
    assert.equal(clickLoadMessage('summary', false), 'The summary for your advisor could not be made — the page could not load a file it needs. Check your connection, then reload the page — your record stays in this browser.');
    // The request buttons, whose emails load at the click since 2026-12-24.
    assert.equal(clickLoadMessage('request', true), 'This page was updated since you opened it, so the email for this request could not be made. Reload the page — your record stays in this browser — and click the button again.');
    assert.equal(clickLoadMessage('request', false), 'The email for this request could not be made — the page could not load a file it needs. Check your connection, then reload the page — your record stays in this browser.');
  });
  it('a browser that is not storing the record is asked for the file before a reload (2026-12-24)', () => {
    assert.equal(clickLoadMessage('request', false, false), 'The email for this request could not be made — the page could not load a file it needs. This browser is not saving your record: save it to a file before you reload the page.');
    for (const action of ['print', 'summary', 'request'] as const) for (const replaced of [true, false]) assert.doesNotMatch(clickLoadMessage(action, replaced, false), /stays in this browser/);
  });
});

