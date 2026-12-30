// Browser-side rules loading: fetch the published sheet CSVs, reporting progress
// so the page can show what it is waiting for (src/ui/loading.ts). On failure
// the loader THROWS a RulesLoadError — it does NOT fall back to the bundled
// snapshot by itself (DGS decision 2026-09-01: when Google does not answer,
// suggest reloading rather than quietly showing an older copy). The page offers
// the saved copy as a second choice (rulesFromSnapshot) so the tool still works
// if the sheet is ever unpublished. Either way the rules are dated against that
// snapshot (src/data/rules-date.ts explains how).
//
// The saved copy is NOT compiled into the page since W1 (blue-team review
// 2026-10-17, done 2026-10-22; src/data/snapshot-meta.ts explains): the build
// puts data/snapshot.json and its ~300-byte data/snapshot-meta.json beside the
// pages, a load fetches the meta alongside the tabs to date them, and the
// snapshot itself is fetched only when the student presses "Continue with the
// copy saved on …". One consequence the DGS accepted: the saved copy now needs
// one request to this site (a page opened from file:// cannot make it).
import sheetUrls from '../../data/sheet-urls.json' with { type: 'json' }; // the attribute lets node's test runner import this file too
import { rulesFromCsvTexts, type CsvTexts } from './assemble.ts';
import { ndDateOnly } from './rules-date.ts';
import { dateLiveRules, readRulesSnapshot, readSnapshotMeta, type SnapshotMeta } from './snapshot-meta.ts';
import { SHEET_FETCH_INIT, SITE_FETCH_INIT, SITE_KEY, SNAPSHOT_META_PATH, takeHeadStart, type HeadStarted } from './head-start.ts';
import { OPTIONAL_TABS, type OptionalTab, type Rules } from './types.ts';

/** Google's publish-to-web endpoint answers a tab in well under a second most
 * of the time, but a fair share of requests simply stall — hang until they are
 * abandoned (measured from the DGS's Mac on 2026-09-06, 144 requests: 17% of
 * them stalled past 4 s, at the same rate whether the four tabs were fetched
 * together, two at a time or one after another; the next request for the same
 * tab answered in ~0.3 s). Waiting on a stalled request does not help; asking
 * again does — and the sooner, the better.
 *
 * So each attempt for a tab is HEDGED: when the first request has not answered
 * after HEDGE_AFTER_MS, a second request for the same tab is sent alongside it
 * and whichever answers first wins (the other is dropped). A stall then costs
 * about two seconds, not the whole attempt. */
export const HEDGE_AFTER_MS = 2_000;
/** How long a whole attempt (both requests) may take before the tab is asked
 * for afresh — one entry per attempt. The first is short; the later ones are
 * longer so a slow but working connection still gets through. */
export const ATTEMPT_TIMEOUTS_MS: readonly number[] = [6_000, 10_000, 14_000];
/** Attempts per tab before the load is reported as failed. */
const MAX_ATTEMPTS = ATTEMPT_TIMEOUTS_MS.length;
/** Tabs fetched at the same time: all of them (DGS 2026-09-06, after the
 * measurement above showed no rate limiting and no extra stalls from
 * simultaneous requests) — six since the NonCSECourses tab (2026-12-26).
 * Lower it here if Google ever changes that. */
export const FETCH_CONCURRENCY = 6;

export type TabName = keyof CsvTexts;
/** The tabs in words a student understands ("the course list", not "Courses"). */
export const TAB_LABELS: Record<TabName, string> = {
  courses: 'the course list',
  noncse: 'the non-CSE course list',
  parameters: 'the parameters',
  categories: 'the categories',
  external: 'the course rules',
  universities: 'the university list',
};

/** The published-CSV URL of each tab (data/sheet-urls.json), typed once. */
const SHEET_URLS = sheetUrls as { courses: string; parameters: string; categories: string } & { [tab in OptionalTab]?: string };

/** Is the ExternalCourses tab published and configured? Until the DGS creates
 * the tab and pastes its published-CSV URL into data/sheet-urls.json, the app
 * runs without it and every external course shows as "not yet reviewed". */
const EXTERNAL_TAB_CONFIGURED: boolean = typeof SHEET_URLS.external === 'string' && SHEET_URLS.external !== '';
/** Is the Universities tab (DGS 2026-10-10: each university's credit system)
 * published and configured? Optional like ExternalCourses: without it the old
 * per-course credit_system cells are read (assemble.ts). */
const UNIVERSITIES_TAB_CONFIGURED: boolean = typeof SHEET_URLS.universities === 'string' && SHEET_URLS.universities !== '';
/** Is the NonCSECourses tab (DGS 2026-12-26) published and configured? Without it, the courses
 * of Notre Dame's other departments are read from the Courses tab, as before it existed. */
const NONCSE_TAB_CONFIGURED: boolean = typeof SHEET_URLS.noncse === 'string' && SHEET_URLS.noncse !== '';
const isOptional = (tab: TabName): tab is OptionalTab => (OPTIONAL_TABS as readonly TabName[]).includes(tab);

/** What the loader reports while it works (drives the loading card). */
export type LoadProgress =
  | { step: 'connect' }
  /** A request stalled and the tab is being asked for again: `hedged` for a
   * second request sent alongside the first, otherwise a fresh attempt. */
  | { step: 'retry'; tab: TabName; attempt: number; of: number; hedged: boolean }
  | { step: 'tab'; tab: TabName; rows: number; ms: number }
  | { step: 'check' };

export type LoadFailureKind = 'timeout' | 'unreachable' | 'http' | 'unpublished' | 'empty';

/** Why a live load failed, in words a student can act on. `retryable` says
 * whether reloading the page is likely to help (a hung or failed connection:
 * yes; a sheet that is unpublished or empty: no — that needs the DGS). */
export class RulesLoadError extends Error {
  readonly kind: LoadFailureKind;
  readonly tab: TabName | undefined;
  readonly retryable: boolean;
  /** The HTTP status for kind 'http' (a 5xx is worth asking again; a 4xx is not). */
  readonly status: number | undefined;
  // Plain fields rather than constructor parameter properties: node's
  // type-stripping test runner does not support the latter (tests/load-retry.test.ts).
  constructor(kind: LoadFailureKind, tab: TabName | undefined, message: string, retryable: boolean, status?: number) {
    super(message);
    this.name = 'RulesLoadError';
    this.kind = kind;
    this.tab = tab;
    this.retryable = retryable;
    this.status = status;
  }
}

/** Where the build (vite.config.ts) puts the saved copy of the rules, relative
 * to the page: a fixed name outside the hashed chunk graph, like its small
 * companion data/snapshot-meta.json (SNAPSHOT_META_PATH, src/data/head-start.ts). */
export const SNAPSHOT_PATH = 'data/snapshot.json';

/** A path beside the page, resolved against the page's own address — right
 * under a GitHub Pages project path, on a plain host and inside an iframe. In
 * node (the tests stub `fetch`) the bare path. */
function sameOriginUrl(path: string): string {
  return typeof document !== 'undefined' ? new URL(path, document.baseURI).href : path;
}

/** One same-origin JSON file; rejects on any failure. `cache: 'no-cache'`
 * revalidates, so a redeploy's newer file is seen. An AbortController rather
 * than AbortSignal.timeout — Safari 14, the floor, has no such thing. */
async function fetchSameOriginJson(path: string, timeoutMs: number): Promise<unknown> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(sameOriginUrl(path), { credentials: 'omit', cache: 'no-cache', signal: controller.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status} for ${path}`);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

/** What this page's own server answered, both halves of it. */
export interface SiteAnswer {
  /** The answer's `Date` header, for the clock (src/data/clock.ts); null when
   * the host sends none. Read whatever the answer was: a server that does not
   * have the file knows the time all the same. */
  date: string | null;
  /** The device's clock when the answer came. */
  atDeviceMs: number;
  /** The file, data/snapshot-meta.json; undefined when it cannot be read. */
  meta: SnapshotMeta | undefined;
}

/** How long the file may take, from the first call. */
const SITE_TIMEOUT_MS = 8_000;
let sitePromise: Promise<SiteAnswer> | undefined;

/** Ask this page's own server, once per page: the clock and the rules' date
 * share the one answer. The page's <head> has usually asked already
 * (src/data/head-start.ts); if that request failed, it is made again, as the
 * tabs' are. Rejects when the server does not answer. */
export function siteAnswer(): Promise<SiteAnswer> {
  sitePromise ??= askSite();
  return sitePromise;
}
function askSite(): Promise<SiteAnswer> {
  const early = takeHeadStart(SITE_KEY, SNAPSHOT_META_PATH);
  let controller = early?.controller;
  let late = false;
  const timer = setTimeout(() => {
    late = true;
    controller?.abort();
  }, SITE_TIMEOUT_MS);
  const read = async (asked: Promise<Response>, from?: HeadStarted): Promise<SiteAnswer> => {
    const res = await asked;
    const atDeviceMs = from?.at ?? Date.now();
    return { date: res.headers.get('date'), atDeviceMs, meta: res.ok ? readSnapshotMeta(await res.json().catch(() => undefined)) : undefined };
  };
  const ask = (): Promise<SiteAnswer> => {
    controller = new AbortController();
    return read(fetch(sameOriginUrl(SNAPSHOT_META_PATH), { ...SITE_FETCH_INIT, signal: controller.signal }));
  };
  const answer = early
    ? read(early.promise, early).catch((e: unknown) => {
        if (late) throw e;
        return ask();
      })
    : ask();
  return answer.finally(() => clearTimeout(timer));
}

/** The saved copy's date and per-tab fingerprints (data/snapshot-meta.json),
 * asked for beside the tabs and shared by the loading card's button. Undefined
 * when it cannot be read: the pages then cannot say when the rules last changed
 * (the masthead's "those in effect for <term>" line) and the diagnostics panel
 * says why; nothing else is lost. */
export function snapshotMeta(): Promise<SnapshotMeta | undefined> {
  return siteAnswer().then((a) => a.meta, () => undefined);
}
/** For the tests only, which load the rules several times in one process: a
 * page asks once. */
export function forgetSiteAnswer(): void {
  sitePromise = undefined;
}

/** The day the saved copy was made (YYYY-MM-DD) as the calendar reads at
 * Notre Dame, for the page's messages — the same day the masthead's "last
 * updated on …" names, which it was not while this took the UTC slice of the
 * timestamp (review R-22, 2026-09-18). Undefined while or if the meta cannot
 * be read. */
export async function snapshotSavedOn(): Promise<string | undefined> {
  const meta = await snapshotMeta();
  return meta ? ndDateOnly(meta.syncedAt) : undefined;
}

/** Data rows in a CSV text: non-empty lines (a line of only commas is a blank
 * sheet row) minus the header. Good enough for "371 rows" on the loading card. */
function countCsvRows(csv: string): number {
  let n = 0;
  for (const line of csv.split(/\r?\n/)) if (!/^[\s,]*$/.test(line)) n++;
  return Math.max(0, n - 1);
}

/** One HTTP request for one tab; throws a RulesLoadError. An abort (ours —
 * the hedge that lost, or the attempt's deadline) reads as a timeout. */
async function requestOnce(tab: TabName, url: string, signal: AbortSignal): Promise<string> {
  let res: Response;
  let text: string;
  try {
    // The page's <head> may already have started this request while the
    // script was downloading (src/data/head-start.ts, 2026-10-26): the first
    // request for the tab takes it over — this attempt's abort reaches it —
    // and every later one (a hedge, a retry, "Try again") asks afresh.
    const early = takeHeadStart(tab, url);
    if (early) {
      if (signal.aborted) early.controller?.abort();
      else signal.addEventListener('abort', () => early.controller?.abort(), { once: true });
    }
    res = await (early?.promise ?? fetch(url, { signal, ...SHEET_FETCH_INIT }));
    if (!res.ok) {
      // A 5xx is Google having a bad minute and reloading is worth a try; a
      // 4xx is an answer about this URL that will not change on a reload —
      // the retry logic below already knew that (`isRetryable`), but the card
      // was told every HTTP error was worth retrying (review B-21, 2026-09-18).
      const worthRetrying = res.status >= 500;
      throw new RulesLoadError(
        'http',
        tab,
        worthRetrying
          ? `Google answered with an error (HTTP ${res.status}) for ${TAB_LABELS[tab]}.`
          : `Google refused to send ${TAB_LABELS[tab]} (HTTP ${res.status}) — the link in the app may no longer point at a published tab. Reloading will not help.`,
        worthRetrying,
        res.status,
      );
    }
    text = await res.text();
  } catch (e) {
    if (e instanceof RulesLoadError) throw e;
    if (e instanceof DOMException && (e.name === 'TimeoutError' || e.name === 'AbortError')) {
      throw new RulesLoadError('timeout', tab, `Google did not send ${TAB_LABELS[tab]} in time.`, true);
    }
    throw new RulesLoadError('unreachable', tab, 'The spreadsheet could not be reached — check your internet connection.', true);
  }
  // Google serves an HTML error page (not CSV) for unpublished sheets.
  if (/^\s*</.test(text)) {
    throw new RulesLoadError(
      'unpublished',
      tab,
      'The spreadsheet is no longer published to the web, so no one can load it until the DGS re-publishes it. Reloading will not help.',
      false,
    );
  }
  return text;
}

/** One ATTEMPT for one tab: a request, joined by a second one after
 * `hedgeAfterMs` without an answer (or at once, if the first fails in a way a
 * second request may cure); the first answer wins and the other request is
 * dropped. The whole attempt is abandoned at `timeoutMs`. Exported for the
 * tests, which stub `fetch`. */
export function fetchCsvOnce(
  tab: TabName,
  url: string,
  onProgress: (p: LoadProgress) => void,
  timeoutMs: number,
  hedgeAfterMs = HEDGE_AFTER_MS,
  attempt = 1,
  attempts = MAX_ATTEMPTS,
): Promise<string> {
  return new Promise<string>((resolve, reject) => {
    const started = Date.now();
    const controllers: AbortController[] = [];
    let settled = false;
    let outstanding = 0;
    let hedgeSent = false;
    let firstError: unknown;
    const finish = (err: unknown, text?: string): void => {
      if (settled) return;
      settled = true;
      clearTimeout(deadline);
      clearTimeout(hedgeTimer);
      for (const c of controllers) c.abort();
      if (err === undefined) resolve(text as string);
      else reject(err);
    };
    const send = (): void => {
      const c = new AbortController();
      controllers.push(c);
      outstanding += 1;
      requestOnce(tab, url, c.signal).then(
        (text) => {
          if (settled) return;
          onProgress({ step: 'tab', tab, rows: countCsvRows(text), ms: Date.now() - started });
          finish(undefined, text);
        },
        (e: unknown) => {
          outstanding -= 1;
          if (settled) return;
          firstError ??= e;
          if (!worthRetrying(e)) finish(e); // a definite answer (4xx, unpublished): no point in waiting
          else if (!hedgeSent) hedge(); // the first request failed early: send the second at once
          else if (outstanding === 0) finish(firstError); // both failed
        },
      );
    };
    const hedge = (): void => {
      if (settled || hedgeSent) return;
      hedgeSent = true;
      clearTimeout(hedgeTimer);
      onProgress({ step: 'retry', tab, attempt, of: attempts, hedged: true });
      send();
    };
    const hedgeTimer = setTimeout(hedge, hedgeAfterMs);
    const deadline = setTimeout(
      () => finish(new RulesLoadError('timeout', tab, `Google did not send ${TAB_LABELS[tab]} within ${timeoutMs / 1000} seconds.`, true)),
      timeoutMs,
    );
    send();
  });
}

/** Is this failure the kind that a second request usually cures? A stalled or
 * dropped request, or a server-side error — not an unpublished sheet (an HTML
 * page instead of CSV) or a 4xx, which the DGS has to fix. */
export function worthRetrying(e: unknown): boolean {
  return e instanceof RulesLoadError && (e.kind === 'timeout' || e.kind === 'unreachable' || (e.kind === 'http' && (e.status ?? 0) >= 500));
}

/** Fetch one tab: hedged attempts (fetchCsvOnce), a fresh attempt after each
 * one that is abandoned, up to `timeouts.length` attempts. The pause between
 * attempts is short: a stall is a one-off on Google's side, not a sign that
 * the endpoint is overloaded. */
export async function fetchCsv(
  tab: TabName,
  url: string,
  onProgress: (p: LoadProgress) => void,
  timeouts: readonly number[] = ATTEMPT_TIMEOUTS_MS,
  hedgeAfterMs = HEDGE_AFTER_MS,
  pause: (ms: number) => Promise<void> = (ms) => new Promise((r) => setTimeout(r, ms)),
): Promise<string> {
  const attempts = timeouts.length;
  // Whether every attempt so far ran out its time: only then is the configured sum the real wait.
  let allTimedOut = true;
  for (let attempt = 1; ; attempt++) {
    try {
      return await fetchCsvOnce(tab, url, onProgress, timeouts[attempt - 1]!, hedgeAfterMs, attempt, attempts);
    } catch (e) {
      const timedOut = e instanceof RulesLoadError && e.kind === 'timeout';
      if (!worthRetrying(e) || attempt >= attempts) {
        if (timedOut && attempts > 1) {
          // Earlier attempts refused at once, or answered an error, last milliseconds: saying all
          // of them went unanswered for 30 seconds contradicted the card's own counter (red-team
          // RT-277).
          if (!allTimedOut) {
            throw new RulesLoadError('timeout', tab, `Google did not send ${TAB_LABELS[tab]} — the last of ${attempts} attempts went unanswered, and the earlier ones failed.`, true);
          }
          const total = timeouts.reduce((a, b) => a + b, 0) / 1000;
          throw new RulesLoadError('timeout', tab, `Google did not send ${TAB_LABELS[tab]} — ${attempts} attempts, ${total} seconds in all, went unanswered.`, true);
        }
        throw e;
      }
      if (!timedOut) allTimedOut = false;
      onProgress({ step: 'retry', tab, attempt: attempt + 1, of: attempts, hedged: false });
      await pause(250 * attempt);
    }
  }
}

/** The copy of the rules saved in the app (data/snapshot.json) — fetched from
 * this site, and shown, only when the student chooses it after a failed live
 * load (never automatically, DGS 2026-09-01). Rejects when the file cannot be
 * fetched or is not a snapshot; the loading card then says so and keeps the
 * button, so a second press simply asks again. Its syncedAt is when these
 * rules were first seen by the sync, so they are dated `known`. */
export async function rulesFromSnapshot(): Promise<Rules> {
  const snapshot = readRulesSnapshot(await fetchSameOriginJson(SNAPSHOT_PATH, 20_000));
  if (!snapshot) throw new Error(`${SNAPSHOT_PATH} is not a rules snapshot`);
  return rulesFromCsvTexts(snapshot.csv, {
    source: 'snapshot',
    syncedAt: snapshot.syncedAt,
    rulesDate: { kind: 'known', at: snapshot.syncedAt },
  });
}

/** The live sheet is newer than the deployed copy: fine for a few hours after a
 * DGS edit, worth a look if it persists (the sync Action may have stopped).
 * The copy's day is Notre Dame's, as on the pages (red-team RT-171). Exported
 * for tests. */
export function noteNewerSheet(rules: Rules): Rules {
  if (rules.rulesDate?.kind === 'after') {
    rules.issues.push({
      severity: 'warning',
      tab: 'Courses',
      message:
        `The live sheet differs from the copy saved in the app on ${ndDateOnly(rules.rulesDate.at)}, so the pages can only say the rules were "updated after" that date. ` +
        'This is normal for up to ~6 hours after an edit — the sync-sheet Action then records the date, saves the new copy and redeploys. ' +
        "If it persists for more than a day, check that Action (MAINTENANCE.md, 'Sync, deploy, test').",
    });
  }
  return rules;
}

/** Load the live rules, reporting progress; throws RulesLoadError on failure.
 * The optional tabs are different: if one of them alone fails, the app still
 * runs — the courses it rules on degrade to "not yet reviewed" and the
 * diagnostics panel says why (never a dead page over an optional tab). */
export async function loadLiveRules(nowIso: string, onProgress: (p: LoadProgress) => void = () => {}): Promise<Rules> {
  onProgress({ step: 'connect' });
  // The saved copy's date and fingerprints, asked for alongside the tabs
  // (W1): a tiny same-origin file, awaited only once the tabs are in.
  const meta = snapshotMeta();
  const urls = SHEET_URLS;
  // All tabs at once, each hedged and retried (2026-09-06; the history: a
  // plain Promise.all with one 15 s request per tab, then one tab after
  // another — both failed whenever any single request stalled, because the
  // one request WAS the budget). Stalls are as frequent at any concurrency,
  // so the queue below runs FETCH_CONCURRENCY = all of them; the constant
  // stays so a future DGS can throttle it without touching the logic.
  const got: Partial<Record<TabName, string>> = {};
  const optionalIssues: Partial<Record<OptionalTab, string>> = {};
  let failed = false;
  const queue: TabName[] = [
    'courses',
    'parameters',
    'categories',
    ...(EXTERNAL_TAB_CONFIGURED ? (['external'] as TabName[]) : []),
    ...(UNIVERSITIES_TAB_CONFIGURED ? (['universities'] as TabName[]) : []),
    ...(NONCSE_TAB_CONFIGURED ? (['noncse'] as TabName[]) : []),
  ];
  const worker = async (): Promise<void> => {
    for (let tab = queue.shift(); tab !== undefined && !failed; tab = queue.shift()) {
      try {
        got[tab] = await fetchCsv(tab, urls[tab]!, onProgress);
      } catch (e: unknown) {
        // An optional tab degrades; a required one fails the load (and the
        // other worker stops taking tabs — the card is already reporting).
        if (!isOptional(tab)) {
          failed = true;
          throw e;
        }
        optionalIssues[tab] = e instanceof Error ? e.message : String(e);
      }
    }
  };
  await Promise.all(Array.from({ length: FETCH_CONCURRENCY }, worker));
  onProgress({ step: 'check' });
  const live = got as CsvTexts; // the required tabs are in, or the line above threw
  const { courses, parameters, categories } = live;
  // An optional tab that failed to load is not evidence that the rules changed:
  // it is dated against the saved copy as if it matched (review 2026-10-10 —
  // otherwise the page said the rules were updated after the saved copy).
  const notLoaded = OPTIONAL_TABS.filter((tab) => optionalIssues[tab] !== undefined);
  const savedMeta = await meta;
  const rules = rulesFromCsvTexts(live, { source: 'live', syncedAt: nowIso, ...(savedMeta ? { rulesDate: dateLiveRules(live, savedMeta, notLoaded) } : {}) });
  // Said to the student too (red-team RT-074), not only in the DGS's warnings below.
  if (notLoaded.length > 0) rules.tabsNotLoaded = notLoaded;
  if (!savedMeta) {
    // The page works without it; the date line is what is lost. Said in the
    // diagnostics so the DGS can tell a deploy that went wrong from a blip.
    rules.issues.push({
      severity: 'warning',
      tab: 'Courses',
      message: `The date of the copy saved in the app could not be read (${SNAPSHOT_META_PATH} did not load), so the pages cannot say when the course rules last changed. A reload usually fixes it; if it persists, check that the deploy wrote that file (MAINTENANCE.md, 'Sync, deploy, test').`,
    });
  }
  // A tab that answered but holds no data (cleared by accident, or unpublished
  // on its own) is a failure to report, not "there are no courses".
  // The Categories tab is two lists side by side and BOTH are load-bearing:
  // the §4.4.2 groups and the §4.4.1 core areas. Only the groups were checked
  // until 2026-09-18 (review B-37), so a Categories tab whose core half had
  // been cleared loaded normally and the course-rules page rendered its "Core
  // knowledge areas §4.4.1" heading and paragraph over an empty grid, with
  // every Core cell reading "—": a Ph.D. student would read that no Notre Dame
  // course satisfies any core area.
  const emptyTab: TabName | undefined =
    rules.courses.size === 0
      ? 'courses'
      : rules.parameters.raw.size === 0
        ? 'parameters'
        : rules.categoryGroups.length === 0 || rules.coreAreas.length === 0
          ? 'categories'
          : undefined;
  if (emptyTab) {
    // Which half is missing, when it is one half of the Categories tab — "the
    // categories tab is empty" sends the DGS looking at a tab with rows in it.
    const what =
      emptyTab === 'categories' && rules.categoryGroups.length > 0
        ? 'the categories tab has no core-knowledge areas (its core_area column)'
        : emptyTab === 'categories' && rules.coreAreas.length > 0
          ? 'the categories tab has no specialization groups (its category_group column)'
          : // A tab that answered with rows the parser could not use at all reads
            // differently from one that is genuinely blank (review R-15).
            countCsvRows(emptyTab === 'courses' ? courses : emptyTab === 'parameters' ? parameters : categories) > 0
            ? `${TAB_LABELS[emptyTab]} tab has rows, but not one of them could be read`
            : `${TAB_LABELS[emptyTab]} tab is empty`;
    throw new RulesLoadError('empty', emptyTab, `The spreadsheet answered, but ${what} — the DGS needs to check the sheet. Reloading will not help until then.`, false);
  }
  if (optionalIssues.noncse !== undefined) {
    rules.issues.push({
      severity: 'warning',
      tab: 'NonCSECourses',
      message: `The NonCSECourses tab could not be loaded (${optionalIssues.noncse}) — courses of Notre Dame's other departments show as not in the course rules until it is reachable again.`,
    });
  }
  if (optionalIssues.external !== undefined) {
    rules.issues.push({
      severity: 'warning',
      tab: 'ExternalCourses',
      message: `The ExternalCourses tab could not be loaded (${optionalIssues.external}) — courses from other universities show as "not yet reviewed by the DGS" until it is reachable again.`,
    });
  }
  if (optionalIssues.universities !== undefined) {
    // The old ExternalCourses credit_system column is still read when a sheet
    // has it, but the live sheet's was deleted (2026-10-10), so the warning
    // says what the page actually does without the tab (policy review round
    // 4, P4-data-4; DGS 2026-10-12): credits count as printed, and each such
    // line says the DGS converts them (allocate.ts creditsAsPrinted).
    rules.issues.push({
      severity: 'warning',
      tab: 'Universities',
      // A course whose own record carries a quarter or trimester reading (the
      // transcript's, or the student's choice at import) is still converted
      // (round 5, item 16; DGS 2026-10-14).
      message: `The Universities tab could not be loaded (${optionalIssues.universities}) — each university's credit system is unknown until it is reachable again: a course whose transcript reading (or the student's choice at import) says quarter or trimester units is still converted; the others count their credits as the transcript prints them, and each such line says the DGS converts quarter or trimester units (§5.2 pro-rata).`,
    });
  }
  return noteNewerSheet(rules);
}
