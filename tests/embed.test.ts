// Embed mode (?embed=1) — the DOM-free half of src/ui/embed.ts, which is what
// CI can actually run (the browser half is pinned by the "course rules list"
// e2e driver). Added 2026-09-16 for the WordPress embed on sites.nd.edu.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { REPO_URL } from '../src/ui/contacts.ts';
import { EMBED_PARENT_ORIGINS, MAX_EMBED_HEIGHT, clampEmbedHeight, fullPageHref, isEmbedRequested, withEmbedParam } from '../src/ui/embed.ts';

describe('isEmbedRequested', () => {
  it('accepts the documented spellings and nothing else', () => {
    assert.equal(isEmbedRequested('?embed=1', ''), true);
    assert.equal(isEmbedRequested('?view=mscse&embed=1', ''), true);
    assert.equal(isEmbedRequested('?embed=1&core=algorithms', '#CSE-60641'), true);
    assert.equal(isEmbedRequested('', '#embed'), true);
    // One spelling: a link that looks like it turns embedding on either does or
    // plainly does not, so a typo shows up as the full page rather than as a
    // half-trimmed one nobody can explain.
    assert.equal(isEmbedRequested('?embed=0', ''), false);
    assert.equal(isEmbedRequested('?embed=true', ''), false);
    assert.equal(isEmbedRequested('?embed', ''), false);
    assert.equal(isEmbedRequested('?embedded=1', ''), false);
    assert.equal(isEmbedRequested('', ''), false);
    assert.equal(isEmbedRequested('?view=mscse', '#all-courses'), false);
  });

  it('never throws on a malformed query string', () => {
    assert.equal(isEmbedRequested('?%', ''), false);
    assert.equal(isEmbedRequested('?a=%E0%A4%A', '#embed'), true); // the hash still decides
  });
});

describe('clampEmbedHeight', () => {
  it('rounds up, so a fractional layout never leaves a one-pixel scrollbar', () => {
    assert.equal(clampEmbedHeight(1200.2), 1201);
    assert.equal(clampEmbedHeight(1200), 1200);
  });

  it('caps the height, so a layout bug cannot ask for an absurd frame', () => {
    assert.equal(clampEmbedHeight(999_999), MAX_EMBED_HEIGHT);
    assert.equal(MAX_EMBED_HEIGHT, 250000); // measured: ~96,000 px at a 700 px column with retired courses shown, 321 rows (review R-13, 2026-09-18)
  });
  it('is the limit the WordPress snippet accepts, for a height and for a scroll offset (red-team RT-318)', () => {
    // The snippet in docs/ is pasted into sites.nd.edu by hand; a second copy of
    // the limit there that drifted from this one cut the tall list off at 100,000 px.
    const snippet = readFileSync(new URL('../docs/wordpress-footer-snippet.html', import.meta.url), 'utf8');
    const height = snippet.match(/h > (\d+)\) return;/);
    const offset = snippet.match(/off > (\d+)\) return;/);
    assert.ok(height && offset, 'the snippet\'s two limits were not found');
    assert.equal(Number(height[1]), MAX_EMBED_HEIGHT);
    assert.equal(Number(offset[1]), MAX_EMBED_HEIGHT);
  });
  it('listens to the app’s own address, and finds its frames by it (the move of 2026-12-21)', () => {
    // A stale address is invisible: the frame just never resizes.
    const snippet = readFileSync(new URL('../docs/wordpress-footer-snippet.html', import.meta.url), 'utf8');
    const host = REPO_URL.split('/').at(-1);
    assert.equal(snippet.match(/var APP_ORIGIN = '([^']+)';/)?.[1], `https://${host}`);
    assert.equal(snippet.match(/var MATCH = '([^']+)';/)?.[1], host);
  });
  it('is the number the handoff gives (red-team RT-211)', () => {
    // A maintainer reading 100 000 there would lower the cap below what the page measures.
    const handoff = readFileSync(new URL('../docs/CLAUDE-HANDOFF.md', import.meta.url), 'utf8');
    const said = handoff.match(/`MAX_EMBED_HEIGHT` is ([0-9][0-9 ]*[0-9])/);
    assert.ok(said, 'the handoff no longer names the cap');
    assert.equal(Number(said[1]!.replace(/ /g, '')), MAX_EMBED_HEIGHT);
  });

  it('says nothing rather than something meaningless', () => {
    assert.equal(clampEmbedHeight(0), undefined);
    assert.equal(clampEmbedHeight(-5), undefined);
    assert.equal(clampEmbedHeight(Number.NaN), undefined);
    assert.equal(clampEmbedHeight(Number.POSITIVE_INFINITY), undefined);
  });
});

describe('fullPageHref', () => {
  it('drops only the embed flag, so the reader keeps what they were looking at', () => {
    assert.equal(fullPageHref('/courses.html', '?view=mscse&core=algorithms&embed=1', ''), '/courses.html?view=mscse&core=algorithms');
    assert.equal(fullPageHref('/courses.html', '?embed=1', ''), '/courses.html');
    assert.equal(fullPageHref('/courses.html', '', ''), '/courses.html');
  });

  it('keeps a real fragment and drops the one that turns embed mode on', () => {
    assert.equal(fullPageHref('/courses.html', '?embed=1', '#CSE-60641'), '/courses.html#CSE-60641');
    assert.equal(fullPageHref('/courses.html', '', '#embed'), '/courses.html');
  });

  it('keeps a parameter it does not recognise, re-encoded', () => {
    // URLSearchParams normalises rather than throwing, so an odd parameter
    // survives in canonical form. Harmless: every parameter on this page is
    // one of ours, and filtersFromUrl re-reads them the same way.
    assert.equal(fullPageHref('/courses.html', '?%&embed=1', '#all-courses'), '/courses.html?%25=#all-courses');
  });
});

describe('EMBED_PARENT_ORIGINS', () => {
  // postMessage's targetOrigin is the whole access control here: a page framed
  // by anyone else is told nothing at all. '*' would hand the message to
  // whatever framed us (spec 2026-09-16, "never '*'").
  it('is exactly the three Notre Dame hosts the DGS allowed on 2026-09-16', () => {
    assert.deepEqual([...EMBED_PARENT_ORIGINS], ['https://sites.nd.edu', 'https://cse.nd.edu', 'https://www.nd.edu']);
  });

  it('holds no wildcard and no scheme other than https', () => {
    for (const origin of EMBED_PARENT_ORIGINS) {
      assert.ok(origin.startsWith('https://'), `${origin} is not https`);
      assert.ok(!origin.includes('*'), `${origin} is a wildcard`);
      // An origin is scheme + host + port and nothing else; a trailing path
      // would silently never match and the height would simply stop arriving.
      assert.equal(new URL(origin).origin, origin);
    }
  });
});

describe('withEmbedParam (red-team RT-210)', () => {
  it('writes embed=1 into the query, keeping the other parameters in order', () => {
    assert.equal(withEmbedParam(''), '?embed=1');
    assert.equal(withEmbedParam('?from=https%3A%2F%2Fsites.nd.edu%2Fx&view=phd'), '?from=https%3A%2F%2Fsites.nd.edu%2Fx&view=phd&embed=1');
    assert.equal(withEmbedParam('?embed=0'), '?embed=1');
  });
  it('leaves a query that already asks for it alone', () => {
    assert.equal(withEmbedParam('?embed=1'), null);
    assert.equal(withEmbedParam('?a=b&embed=1'), null);
  });
});
