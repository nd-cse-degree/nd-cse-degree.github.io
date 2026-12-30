// The loading card each page's own HTML holds, so that it shows before the script
// has arrived (2026-12-29; src/ui/loading-card.ts). The build writes it, the script
// takes it over (src/ui/loading.ts): these hold the two together.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { ATTEMPT_TIMEOUTS_MS, TAB_LABELS } from '../src/data/load.ts';
import { TOOL_NAME } from '../src/ui/brand.ts';
import { BUDGET_S, LOADING_CARD_MARK, loadingCardHtml } from '../src/ui/loading-card.ts';

const read = (path: string): string => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const sheetUrls = JSON.parse(read('data/sheet-urls.json')) as Record<string, string>;
const card = loadingCardHtml(TOOL_NAME, sheetUrls);
const steps = (html: string): string[] => [...html.matchAll(/data-step="([a-z]+)"/g)].map((m) => m[1]!);

describe('the loading card in the page’s own HTML', () => {
  it('every page says where it goes, inside #app, and the name on it is the page’s own', () => {
    const names: Record<string, string> = {};
    for (const page of ['index.html', 'courses.html', 'courses-non-cse.html', 'courses-non-nd.html', 'request-check.html']) {
      const html = read(page);
      assert.equal(html.split('<!-- loading-card: ').length, 2, `${page}: once`);
      const found = LOADING_CARD_MARK.exec(html)!;
      assert.ok(found.index > html.indexOf('<div id="app">') && found.index < html.indexOf('<noscript>'), page);
      names[page] = found[1]!;
    }
    assert.equal(names['index.html'], TOOL_NAME);
    for (const page of ['courses.html', 'courses-non-cse.html', 'courses-non-nd.html']) assert.ok(read('src/ui/course-frame.ts').includes(`titleLine('${names[page]}',`), page);
    assert.ok(read('src/check/page.ts').includes(`const TITLE = '${names['request-check.html']}';`));
  });

  it('has a step for the date, the connection, each published tab and the last check, the first two under way', () => {
    assert.deepEqual(steps(card), ['clock', 'connect', 'courses', 'noncse', 'parameters', 'categories', 'external', 'universities', 'check']);
    assert.deepEqual([...card.matchAll(/data-step="([a-z]+)" class="active"/g)].map((m) => m[1]), ['clock', 'connect']);
    // Every tab the loader reports has its step, and an optional one only once it is published.
    for (const tab of Object.keys(TAB_LABELS)) assert.ok(steps(card).includes(tab), tab);
    assert.deepEqual(steps(loadingCardHtml(TOOL_NAME, { ...sheetUrls, external: '', noncse: '' })), ['clock', 'connect', 'courses', 'parameters', 'categories', 'universities', 'check']);
  });

  it('names the loader’s own bound: its three attempts end to end', () => {
    assert.equal(BUDGET_S * 1000, ATTEMPT_TIMEOUTS_MS.reduce((a, b) => a + b, 0));
    assert.ok(card.includes(` s elapsed · up to about ${BUDGET_S} s</div>`));
  });

  it('holds every part the script takes over', () => {
    for (const part of [
      '<div class="load-card first" role="status" aria-live="polite" aria-atomic="false">',
      '<div class="load-head"><span class="spin" aria-hidden="true"></span><div><strong>',
      '<div class="load-sub">',
      '<div class="bar load-bar" aria-hidden="true"><i></i></div>',
      '<div class="elapsed" aria-hidden="true"><span>0.0</span>',
    ]) assert.equal(card.split(part).length, 2, part);
    for (const li of card.match(/<li\b.*?<\/li>/g)!) assert.match(li, /^<li data-step="[a-z]+"(?: class="active")?><span class="dot">.*<\/span>[^<]+ <span class="detail"><\/span><\/li>$/);
  });

  // The page's policy (scripts/csp.ts) refuses both, and a tag left open would swallow the page.
  it('has no style or handler of its own, and closes every tag it opens', () => {
    assert.doesNotMatch(card, /\s(?:style|on[a-z]+)=/);
    const open: string[] = [];
    for (const [, slash, tag] of card.matchAll(/<(\/?)([a-z]+)\b[^>]*>/g)) {
      if (slash) assert.equal(open.pop(), tag);
      else open.push(tag!);
    }
    assert.deepEqual(open, []);
  });

  it('asks for no web typeface before the script is there, and is not shown without one', () => {
    const css = read('src/style-base.css');
    assert.match(css, /\.load-card\.first \{ --font: var\(--font-wait\); --serif: var\(--serif-wait\); font-family: var\(--font\); \}/);
    assert.match(css, /html:not\(\[data-theme\]\) \.load-card \{ display: none; \}/);
  });
});
