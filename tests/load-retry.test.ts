// The rules loader hedges and retries (2026-09-06): Google's publish-to-web
// endpoint stalls a fair share of requests outright, so a tab is asked for a
// second time after a short wait (the first answer wins) and afresh after a
// whole attempt is abandoned. `fetch` is stubbed here with a script that
// honours the abort signal; waits are milliseconds so the tests run fast.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { afterEach, describe, it } from 'node:test';
import type { CsvTexts } from '../src/data/assemble.ts';
import { notreDameNow } from '../src/data/clock.ts';
import { HEAD_START_KEY, SITE_KEY, SNAPSHOT_META_PATH } from '../src/data/head-start.ts';
import { fetchCsv, fetchCsvOnce, forgetSiteAnswer, loadLiveRules, RulesLoadError, siteAnswer, snapshotMeta, snapshotSavedOn, worthRetrying, type LoadProgress } from '../src/data/load.ts';
import { snapshotMetaOf } from '../src/data/snapshot-meta.ts';
import { tabsNotLoadedNotice } from '../src/ui/sheet-warnings.ts';
import { resultStamp, stampLine } from '../src/ui/stamp.ts';

const CSV = 'course_id,title\r\nCSE 60641,Graduate Operating Systems\r\n';
const realFetch = globalThis.fetch;
const noPause = async () => {};
type Step = 'stall' | 'network' | number | string;

/** A fetch stub answering from a script, one entry per request in order (the
 * last entry repeats): 'stall' never answers until aborted; 'network' throws
 * like a dropped connection; a number answers with that HTTP status; any other
 * string is a 200 body. Records how many requests were made and aborted. */
function stubFetch(script: Step[]): { calls: () => number; aborted: () => number } {
  let calls = 0;
  let aborted = 0;
  globalThis.fetch = ((_url: string, init?: RequestInit) => {
    const step = script[Math.min(calls, script.length - 1)]!;
    calls += 1;
    const signal = init?.signal as AbortSignal | undefined;
    return new Promise<Response>((resolve, reject) => {
      let answered = false; // an abort after the answer is a no-op, as in a real fetch
      signal?.addEventListener('abort', () => {
        if (answered) return;
        aborted += 1;
        reject(new DOMException('The operation was aborted', 'AbortError'));
      });
      if (step === 'stall') return;
      answered = true;
      if (step === 'network') return reject(new TypeError('Failed to fetch'));
      if (typeof step === 'number') return resolve(new Response('', { status: step }));
      resolve(new Response(step, { status: 200 }));
    });
  }) as typeof fetch;
  return { calls: () => calls, aborted: () => aborted };
}
const trace = (events: LoadProgress[]) =>
  events.map((e) => (e.step === 'retry' ? (e.hedged ? `hedge ${e.attempt}/${e.of}` : `attempt ${e.attempt}/${e.of}`) : e.step === 'tab' ? `tab ${e.tab} ${e.rows} rows` : e.step));

describe('rules loader: hedged attempts and retries', () => {
  afterEach(() => {
    globalThis.fetch = realFetch;
  });

  it('a stalled request is joined by a second one, whose answer wins; the stalled one is dropped', async () => {
    const f = stubFetch(['stall', CSV]);
    const events: LoadProgress[] = [];
    const text = await fetchCsvOnce('courses', 'https://example.test/courses', (p) => events.push(p), 500, 20);
    assert.equal(text, CSV);
    assert.equal(f.calls(), 2);
    assert.equal(f.aborted(), 1, 'the stalled request is aborted once the hedge has answered');
    assert.deepEqual(trace(events), ['hedge 1/3', 'tab courses 1 rows']);
  });

  it('a request that fails early is hedged at once, without waiting', async () => {
    const f = stubFetch(['network', CSV]);
    const events: LoadProgress[] = [];
    const started = Date.now();
    assert.equal(await fetchCsvOnce('categories', 'https://example.test/c', (p) => events.push(p), 500, 400), CSV);
    assert.ok(Date.now() - started < 300, 'did not wait for the hedge timer');
    assert.equal(f.calls(), 2);
    assert.deepEqual(trace(events), ['hedge 1/3', 'tab categories 1 rows']);
  });

  it('when both requests stall the attempt is abandoned and a fresh one made', async () => {
    const f = stubFetch(['stall', 'stall', CSV]);
    const events: LoadProgress[] = [];
    const text = await fetchCsv('courses', 'https://example.test/courses', (p) => events.push(p), [20, 30, 40], 5, noPause);
    assert.equal(text, CSV);
    assert.equal(f.calls(), 3);
    assert.equal(f.aborted(), 2);
    assert.deepEqual(trace(events), ['hedge 1/3', 'attempt 2/3', 'tab courses 1 rows']);
  });

  // Red-team RT-277: the message said every attempt went unanswered for the configured 30 s even
  // when the earlier ones were refused at once or answered an error — beside a counter at 14.8 s.
  for (const script of [['network', 'network', 'network', 'network', 'stall'], [503, 503, 'stall']] as Step[][]) {
    it(`a last attempt unanswered after earlier ones failed otherwise is not "all unanswered" (${script.join(', ')})`, async () => {
      stubFetch(script);
      await assert.rejects(
        fetchCsv('courses', 'https://example.test/c', () => {}, [20, 30, 40], 5, noPause),
        (e: unknown) =>
          e instanceof RulesLoadError &&
          e.kind === 'timeout' &&
          e.retryable &&
          !/seconds in all/.test(e.message) &&
          e.message === 'Google did not send the course list — the last of 3 attempts went unanswered, and the earlier ones failed.',
      );
    });
  }
  it('gives up after the last attempt with a message that counts the attempts', async () => {
    const f = stubFetch(['stall']);
    await assert.rejects(
      fetchCsv('parameters', 'https://example.test/p', () => {}, [20, 20, 20], 5, noPause),
      (e: unknown) => e instanceof RulesLoadError && e.kind === 'timeout' && e.retryable && /3 attempts, 0.06 seconds in all/.test(e.message),
    );
    assert.equal(f.calls(), 6, 'two requests per attempt, three attempts');
  });

  it('a 5xx is hedged and retried; a 4xx or an unpublished sheet ends the attempt at once', async () => {
    let f = stubFetch([503, CSV]);
    assert.equal(await fetchCsv('categories', 'https://example.test/c', () => {}, [500], 400, noPause), CSV);
    assert.equal(f.calls(), 2);

    f = stubFetch([404, CSV]);
    await assert.rejects(fetchCsv('courses', 'https://example.test/x', () => {}, [500], 20, noPause), (e: unknown) => e instanceof RulesLoadError && e.kind === 'http' && e.status === 404);
    assert.equal(f.calls(), 1, 'a 404 is not asked again');

    f = stubFetch(['<!DOCTYPE html><html>Sign in</html>', CSV]);
    await assert.rejects(fetchCsv('courses', 'https://example.test/y', () => {}, [500], 20, noPause), (e: unknown) => e instanceof RulesLoadError && e.kind === 'unpublished' && !e.retryable);
    assert.equal(f.calls(), 1, 'an unpublished sheet is not asked again');
  });

  it('worthRetrying: only stalls, dropped connections and server errors', () => {
    assert.equal(worthRetrying(new RulesLoadError('timeout', 'courses', 'x', true)), true);
    assert.equal(worthRetrying(new RulesLoadError('unreachable', 'courses', 'x', true)), true);
    assert.equal(worthRetrying(new RulesLoadError('http', 'courses', 'x', true, 502)), true);
    assert.equal(worthRetrying(new RulesLoadError('http', 'courses', 'x', true, 404)), false);
    assert.equal(worthRetrying(new RulesLoadError('unpublished', 'courses', 'x', false)), false);
    assert.equal(worthRetrying(new Error('x')), false);
  });
});

/** The committed saved copy, read from disk (W1, 2026-10-22: the loader no longer imports the
 * file), with every tab the loader asks for: a tab the sheet has only just got is in it from the
 * next sync on, and until then stands here with no rows. */
function savedCopy(): { syncedAt: string; csv: CsvTexts & Record<string, string | undefined> } {
  const snap = JSON.parse(readFileSync(new URL('../data/snapshot.json', import.meta.url), 'utf8')) as { syncedAt: string; csv: CsvTexts };
  const [header] = snap.csv.courses.split(/\r?\n/);
  return { ...snap, csv: { ...snap.csv, noncse: snap.csv.noncse ?? `${header}\r\n` } };
}

// The Universities tab alone fails (a 404 ends its attempt at once): the page
// loads, and the warning says what it does without the tab — credits count as
// printed, each such line saying the DGS converts — not the deleted
// ExternalCourses column (policy review round 4, P4-data-4; DGS 2026-10-12).
describe('the Universities tab alone fails (P4-data-4)', () => {
  afterEach(() => {
    globalThis.fetch = realFetch;
    forgetSiteAnswer(); // a page asks for the meta once; each test here is its own page
  });
  it('the warning says credits count as printed', async () => {
    const urls = (await import('../data/sheet-urls.json', { with: { type: 'json' } })).default as Record<string, string>;
    const snap = savedCopy();
    // The saved copy's meta is asked for beside the tabs (W1); here it answers
    // too, so the rules are dated — and the failed optional tab counts as
    // matching (review 2026-10-10), so they are dated `known`.
    const meta = JSON.stringify(snapshotMetaOf({ syncedAt: snap.syncedAt, csv: snap.csv }));
    globalThis.fetch = ((url: string) => {
      if (url === SNAPSHOT_META_PATH) return Promise.resolve(new Response(meta, { status: 200 }));
      const tab = Object.keys(urls).find((k) => urls[k] === url);
      if (tab === undefined || tab === 'universities' || snap.csv[tab] === undefined) return Promise.resolve(new Response('', { status: 404 }));
      return Promise.resolve(new Response(snap.csv[tab], { status: 200 }));
    }) as typeof fetch;
    const rules = await loadLiveRules('2026-10-12T12:00:00Z');
    const issue = rules.issues.find((i) => i.tab === 'Universities');
    assert.ok(issue, JSON.stringify(rules.issues));
    assert.match(issue.message, /credit system is unknown until it is reachable again: a course whose transcript reading \(or the student's choice at import\) says quarter or trimester units is still converted; the others count their credits as the transcript prints them/);
    assert.doesNotMatch(issue.message, /credit_system/);
    assert.deepEqual(rules.rulesDate, { kind: 'known', at: snap.syncedAt }, 'a failed optional tab is dated as matching the saved copy');
  });
});

// An optional tab that fails is said to the STUDENT (red-team RT-074,
// 2026-12-11): its warning was the DGS's alone, shown only beside a sheet
// error, so a student read "Waiting for the DGS" for courses the DGS had
// approved — or quarter units counted as semester ones — with no word on the
// page. The rules record which tabs did not load; the banner and the stamp say so.
describe('an optional tab that fails is said to the student (RT-074)', () => {
  afterEach(() => {
    globalThis.fetch = realFetch;
    forgetSiteAnswer();
  });
  const load = async (failing: string[]) => {
    const urls = (await import('../data/sheet-urls.json', { with: { type: 'json' } })).default as Record<string, string>;
    const snap = savedCopy();
    const meta = JSON.stringify(snapshotMetaOf({ syncedAt: snap.syncedAt, csv: snap.csv }));
    globalThis.fetch = ((url: string) => {
      if (url === SNAPSHOT_META_PATH) return Promise.resolve(new Response(meta, { status: 200 }));
      const tab = Object.keys(urls).find((k) => urls[k] === url);
      if (tab === undefined || failing.includes(tab) || snap.csv[tab] === undefined) return Promise.resolve(new Response('', { status: 404 }));
      return Promise.resolve(new Response(snap.csv[tab], { status: 200 }));
    }) as typeof fetch;
    return loadLiveRules('2026-12-11T12:00:00Z');
  };
  it('ExternalCourses: the courses from other universities wait for the DGS — reload to try again', async () => {
    const rules = await load(['external']);
    assert.deepEqual(rules.tabsNotLoaded, ['external']);
    assert.deepEqual(tabsNotLoadedNotice(rules), {
      lead: 'Part of the course rules did not load.',
      text: 'The DGS’s rulings on courses from other universities could not be loaded just now, so those courses show as waiting for the DGS and count no credits yet. Reload the page to try again.',
    });
    assert.match(stampLine(resultStamp(rules)), /\(read live without the ExternalCourses tab, last updated on /);
  });
  it('Universities: credits count as printed', async () => {
    const rules = await load(['universities']);
    assert.deepEqual(rules.tabsNotLoaded, ['universities']);
    assert.equal(
      tabsNotLoadedNotice(rules)?.text,
      'The list of universities’ credit systems could not be loaded just now, so a course from another university counts its credits as its transcript prints them, unless your import recorded quarter or trimester units. Reload the page to try again.',
    );
    assert.match(stampLine(resultStamp(rules)), /\(read live without the Universities tab, /);
  });
  it('NonCSECourses: Notre Dame’s courses outside CSE wait for the DGS (DGS 2026-12-26)', async () => {
    const rules = await load(['noncse']);
    assert.deepEqual(rules.tabsNotLoaded, ['noncse']);
    assert.equal(
      tabsNotLoadedNotice(rules)?.text,
      'The DGS’s rulings on Notre Dame courses outside CSE could not be loaded just now, so those courses show as waiting for the DGS and count no credits yet. Reload the page to try again.',
    );
    assert.match(stampLine(resultStamp(rules)), /\(read live without the NonCSECourses tab, last updated on /);
    const issue = rules.issues.find((i) => i.tab === 'NonCSECourses');
    assert.match(issue?.message ?? '', /^The NonCSECourses tab could not be loaded \(.+\) — courses of Notre Dame's other departments show as not in the course rules until it is reachable again\.$/);
    assert.ok(rules.courses.size > 100, 'the CSE courses are there');
  });
  it('all three: one notice, the stamp names them', async () => {
    const rules = await load(['external', 'universities', 'noncse']);
    assert.deepEqual(rules.tabsNotLoaded, ['external', 'universities', 'noncse']);
    const text = tabsNotLoadedNotice(rules)!.text;
    assert.match(text, /^The DGS’s rulings on courses from other universities could not be loaded just now, so .+ yet\. The DGS’s rulings on Notre Dame courses outside CSE could not be loaded either, so .+ yet\. The list of universities’ credit systems could not be loaded either, so /);
    assert.equal(text.split('Reload the page to try again.').length, 2, 'said once');
    assert.match(stampLine(resultStamp(rules)), /\(read live without the ExternalCourses, Universities and NonCSECourses tabs, /);
  });
  it('both: one notice, both said; the stamp names both tabs', async () => {
    const rules = await load(['external', 'universities']);
    assert.deepEqual(rules.tabsNotLoaded, ['external', 'universities']);
    const text = tabsNotLoadedNotice(rules)!.text;
    assert.match(text, /^The DGS’s rulings on courses from other universities could not be loaded just now, so those courses show as waiting for the DGS and count no credits yet\. The list of universities’ credit systems could not be loaded either/);
    assert.equal(text.split('Reload the page to try again.').length, 2, 'said once');
    assert.match(stampLine(resultStamp(rules)), /\(read live without the ExternalCourses and Universities tabs, /);
  });
  it('every tab loaded: no notice, the stamp as before', async () => {
    const rules = await load([]);
    assert.equal(rules.tabsNotLoaded, undefined);
    assert.equal(tabsNotLoadedNotice(rules), null);
    assert.match(stampLine(resultStamp(rules)), /\(read live, last updated on /);
  });
});

// The page's own server is asked once (2026-12-29, DGS: "perform code optimization to make the
// app, sites, etc. more lightweight"): one answer says what time it is, in its Date header, and
// when the rules last changed, in its text. Until then the clock sent a HEAD of its own, and
// neither request began before the script ran.
describe('the page asks its own server once', () => {
  const g = globalThis as Record<string, unknown>;
  const snap = savedCopy();
  const meta = JSON.stringify(snapshotMetaOf({ syncedAt: snap.syncedAt, csv: snap.csv }));
  const answer = (status = 200) => new Response(status === 200 ? meta : 'Not found', { status, headers: { date: 'Fri, 01 Jan 2027 04:53:00 GMT', age: '540' } });
  let asked: { url: string; init: RequestInit | undefined }[] = [];
  /** Answers from `script`, one entry per request; the last repeats. */
  const site = (...script: (() => Promise<Response>)[]): void => {
    asked = [];
    globalThis.fetch = ((url: string, init?: RequestInit) => {
      asked.push({ url, init });
      return script[Math.min(asked.length, script.length) - 1]!();
    }) as typeof fetch;
  };
  afterEach(() => {
    globalThis.fetch = realFetch;
    delete g[HEAD_START_KEY];
    forgetSiteAnswer();
  });

  it('the clock, the rules’ date and the button for the saved copy share one request, never one the browser kept', async () => {
    site(async () => answer());
    const [now, date, day] = await Promise.all([notreDameNow(siteAnswer()), snapshotMeta(), snapshotSavedOn()]);
    assert.deepEqual([now.source, now.iso], ['server', '2026-12-31'], 'the Date header, whatever Age says (RT-223)');
    assert.equal(date?.syncedAt, snap.syncedAt);
    assert.match(day ?? '', /^\d{4}-\d\d-\d\d$/);
    assert.equal(asked.length, 1);
    assert.equal(asked[0]!.url, SNAPSHOT_META_PATH);
    assert.equal(asked[0]!.init?.method, undefined, 'a GET');
    assert.equal(asked[0]!.init?.cache, 'no-store', 'an answer kept from an earlier visit says what time it was then');
    assert.equal(asked[0]!.init?.credentials, 'omit');
  });

  it('the request the page’s <head> made is taken over: no other, and the device’s clock as it was at the answer', async () => {
    site(async () => answer());
    g[HEAD_START_KEY] = { [SITE_KEY]: { url: SNAPSHOT_META_PATH, promise: Promise.resolve(answer()), controller: new AbortController(), at: 987_654 } };
    const now = await notreDameNow(siteAnswer());
    assert.deepEqual([now.source, now.atDeviceMs], ['server', 987_654]);
    assert.equal((await snapshotMeta())?.syncedAt, snap.syncedAt);
    assert.equal(asked.length, 0);
  });

  it('a <head> request that failed is made again', async () => {
    site(async () => answer());
    const failed = Promise.reject(new TypeError('Failed to fetch'));
    failed.catch(() => {});
    g[HEAD_START_KEY] = { [SITE_KEY]: { url: SNAPSHOT_META_PATH, promise: failed, controller: new AbortController() } };
    assert.equal((await notreDameNow(siteAnswer())).source, 'server');
    assert.equal((await snapshotMeta())?.syncedAt, snap.syncedAt);
    assert.equal(asked.length, 1);
  });

  it('a server without the file, or with one that cannot be read, knows the time all the same', async () => {
    site(async () => answer(404));
    assert.equal((await notreDameNow(siteAnswer())).source, 'server');
    assert.equal(await snapshotMeta(), undefined);
    forgetSiteAnswer();
    site(async () => new Response('<html>', { headers: { date: 'Fri, 01 Jan 2027 04:53:00 GMT' } }));
    assert.equal((await notreDameNow(siteAnswer())).source, 'server');
    assert.equal(await snapshotMeta(), undefined);
  });

  it('a server that does not answer: the device’s clock, and no date for the rules', async () => {
    site(async () => {
      throw new TypeError('Failed to fetch');
    });
    assert.equal((await notreDameNow(siteAnswer())).source, 'device');
    assert.equal(await snapshotMeta(), undefined);
  });

  it('a clock that stopped waiting does not cost the rules their date', async () => {
    let send!: (r: Response) => void;
    site(() => new Promise<Response>((resolve) => (send = resolve)));
    const date = snapshotMeta();
    assert.equal((await notreDameNow(siteAnswer(), { timeoutMs: 5 })).source, 'device');
    send(answer());
    assert.equal((await date)?.syncedAt, snap.syncedAt);
  });
});

// The saved copy's date and fingerprints (data/snapshot-meta.json) are fetched
// beside the tabs (W1, 2026-10-22). When that one small file cannot be read
// the page still loads — the rules are simply undated (the masthead then says
// "those in effect for <term>") and the diagnostics panel says why.
describe('the saved copy’s meta cannot be read (W1)', () => {
  afterEach(() => {
    globalThis.fetch = realFetch;
    forgetSiteAnswer();
  });
  it('the rules load undated, with a warning in the diagnostics', async () => {
    const urls = (await import('../data/sheet-urls.json', { with: { type: 'json' } })).default as Record<string, string>;
    const snap = JSON.parse(readFileSync(new URL('../data/snapshot.json', import.meta.url), 'utf8')) as { csv: Record<string, string> };
    globalThis.fetch = ((url: string) => {
      if (url === SNAPSHOT_META_PATH) return Promise.reject(new TypeError('Failed to fetch'));
      const tab = Object.keys(urls).find((k) => urls[k] === url);
      if (tab === undefined || snap.csv[tab] === undefined) return Promise.resolve(new Response('', { status: 404 }));
      return Promise.resolve(new Response(snap.csv[tab], { status: 200 }));
    }) as typeof fetch;
    const rules = await loadLiveRules('2026-10-22T12:00:00Z');
    assert.ok(rules.courses.size > 0);
    assert.equal(rules.rulesDate, undefined);
    const issue = rules.issues.find((i) => /snapshot-meta\.json/.test(i.message));
    assert.ok(issue, JSON.stringify(rules.issues));
    assert.equal(issue.severity, 'warning');
  });
});
