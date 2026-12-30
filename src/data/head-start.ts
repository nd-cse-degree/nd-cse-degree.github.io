// The rules start downloading while the app's script does (efficiency round,
// DGS 2026-10-25: "perform code optimization to make web pages / app more
// efficient").
//
// Every page fetches the published tabs of the rules sheet from Google as
// soon as they open, and Google takes 300–400 ms to answer. Until 2026-10-26
// those requests started only once the app's script had downloaded and run —
// 100–300 ms after the page opened on a fast connection, seconds on a slow
// phone one — and the page waited for both, one after the other. Now a few
// lines in each page's <head>, written at build from data/sheet-urls.json by
// the `rulesHeadStart` plugin in vite.config.ts, start the same requests
// while the browser is still downloading the script, and the loader
// (src/data/load.ts `requestOnce`) takes each one over instead of asking again.
//
// Since 2026-12-29 the page's one request to its OWN server starts here too:
// the small file with the saved copy's date, whose answer also says what time
// it is (SNAPSHOT_META_PATH below).
//
// The SAME requests to the same hosts as before, only earlier: the page's
// promise (W-P1, 2026-09-18) that the services it contacts never see what the
// student enters is unchanged. A head request is taken once — by the first
// request of the first attempt for its tab; a hedge, a retry and "Try again"
// always ask afresh — and the loader's hedging, deadlines and error reports
// are untouched.
//
// This file is imported by vite.config.ts (to write the <head> lines) and by
// the loader (to take them over), so it touches no DOM at import time.
import { SHEET_TABS } from './types.ts';

/** The line in index.html and courses.html the build replaces with the
 * <head> lines — high in <head>, above the stylesheets. */
export const HEAD_START_MARK = '<!-- rules-head-start -->';

/** The window property the <head> lines fill: one entry per tab. */
export const HEAD_START_KEY = '__cseRulesHeadStart';

/** The options of every request for a tab of the rules sheet — the <head>
 * lines and the loader use these same ones, so a head request is the request
 * the loader would have made. The published CSV is public: no credentials, no
 * cookies; `no-cache` revalidates rather than trusting a stale copy. */
export const SHEET_FETCH_INIT = { credentials: 'omit', cache: 'no-cache' } as const satisfies RequestInit;

/** The page's one request to its own server, relative to the page: the saved
 * copy's date and fingerprints (vite.config.ts writes the file;
 * src/data/snapshot-meta.ts). The loader reads two things from the answer
 * (src/data/load.ts `siteAnswer`): the file, and today's date from the
 * answer's `Date` header (src/data/clock.ts). Until 2026-12-29 those were two
 * requests, the second a HEAD of the page itself, and both began only once the
 * script ran: one more round trip, on a slow phone connection a sixth of a
 * second, before any page could show. */
export const SNAPSHOT_META_PATH = 'data/snapshot-meta.json';
/** The name of its entry, beside the tabs' own. */
export const SITE_KEY = 'site';
/** Its options. `no-store`, where the tabs revalidate: an answer the browser
 * kept from an earlier visit says what time it was then. */
export const SITE_FETCH_INIT = { credentials: 'omit', cache: 'no-store' } as const satisfies RequestInit;

/** One request the <head> lines started. */
export interface HeadStarted {
  url: string;
  promise: Promise<Response>;
  controller?: AbortController;
  /** The device's clock when it was answered (Date.now()), once it is. */
  at?: number;
}

/** The <head> lines for the tab URLs in data/sheet-urls.json (an empty or
 * missing URL — a tab not published yet — is skipped, as the loader skips it).
 * Only the tabs' own keys are read: the file also holds the sheet's edit link,
 * which no page ever fetches.
 * Plain old JavaScript, wrapped so a browser that cannot run it simply loads
 * the rules the old way. Each request's rejection is caught here so it never
 * surfaces as an unhandled error; the loader still sees the failure when it
 * takes the request over, and asks again at once (its hedge). */
export function headStartScript(sheetUrls: Readonly<Record<string, unknown>>): string {
  const wanted: Record<string, string> = {};
  for (const tab of SHEET_TABS) {
    const url = sheetUrls[tab];
    if (typeof url === 'string' && /^https:\/\//.test(url)) wanted[tab] = url;
  }
  return [
    'try {',
    '  (function (w) {',
    '    if (typeof w.fetch !== "function") return;',
    `    var urls = ${JSON.stringify(wanted)};`,
    '    var started = {};',
    '    function start(key, url, init) {',
    '      var c = typeof AbortController === "function" ? new AbortController() : undefined;',
    '      init.signal = c ? c.signal : undefined;',
    '      var entry = { url: url, promise: w.fetch(url, init), controller: c };',
    '      entry.promise.then(function () { entry.at = Date.now(); }, function () {});',
    '      started[key] = entry;',
    '    }',
    `    for (var tab in urls) start(tab, urls[tab], ${JSON.stringify(SHEET_FETCH_INIT)});`,
    `    start(${JSON.stringify(SITE_KEY)}, ${JSON.stringify(SNAPSHOT_META_PATH)}, ${JSON.stringify(SITE_FETCH_INIT)});`,
    `    w[${JSON.stringify(HEAD_START_KEY)}] = started;`,
    '  })(window);',
    '} catch (e) {}',
  ].join('\n');
}

/** Take over the request the <head> lines started for this tab (or for the
 * page's own file, SITE_KEY), if there is one for this very URL — once: the
 * entry is removed, so the next request for the tab (a hedge, a retry, "Try
 * again") is a fresh one. */
export function takeHeadStart(tab: string, url: string): HeadStarted | undefined {
  const started = (globalThis as Record<string, unknown>)[HEAD_START_KEY] as Record<string, HeadStarted | undefined> | undefined;
  const entry = started?.[tab];
  if (!entry) return undefined;
  delete started![tab];
  if (entry.url === url) return entry;
  entry.controller?.abort(); // started for another URL (cannot happen while both read the same file): not ours to wait for
  return undefined;
}
