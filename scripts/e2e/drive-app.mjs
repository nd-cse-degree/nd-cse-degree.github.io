import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { parseCsv, serializeCsv } from '../../src/data/csv.ts';
import { SHEET_TABS } from '../../src/data/types.ts';
import { semesterSeq, termLabel, termOfDate } from '../../src/engine/term.ts';
import { afterTeachingTerm, sameTeachingTerm, teachingTermOf } from '../../src/ui/schedule-terms.ts';
import { applyPatch, fixtureCsvTexts } from '../../tests/helpers.ts';
import { REQUEST_END_RE, STAMP_RE, WITHOUT_KEY, copiedMessage, goOnWithout, recordCopies } from './session-common.mjs';
import { exampleRecord, loadExampleRecord, localToday, runFile } from './example-record.mjs';
import { checkAxe } from './drive-a11y.mjs';

/** The links of an embedded page that would load another page of this app
 * INSIDE the frame: same origin, another path, and neither the top window nor
 * a new tab (DGS 2026-12-09). An in-page anchor is fine. */
// (Between the three lists of course rules the frame keeps its place, and its embed=1:
// they are one page's tabs, DGS 2026-12-22.)
const inFrameLinks = `JSON.stringify([...document.querySelectorAll('a[href]')].filter((a) => { const u = new URL(a.href, location.href); return u.origin === location.origin && u.pathname !== location.pathname && a.target !== '_top' && a.target !== '_blank' && !(/\\/courses-non-(cse|nd)\\.html$/.test(u.pathname) && u.searchParams.get('embed') === '1'); }).map((a) => ({ text: a.textContent.trim().slice(0, 40), href: a.getAttribute('href') })))`;


/** The WordPress-side listener, read out of the file the DGS copies and pastes
 * (docs/wordpress-footer-snippet.html) so the tested text and the pasted text
 * cannot drift apart. The prose above it mentions `<script>` as well — hence
 * the LAST occurrence, and the sanity check. */
function wordPressSnippetScript() {
  const file = readFileSync(new URL('../../docs/wordpress-footer-snippet.html', import.meta.url), 'utf8');
  const open = file.lastIndexOf('<script>');
  const close = file.indexOf('</script>', open);
  if (open < 0 || close < 0) throw new Error('docs/wordpress-footer-snippet.html has no <script> block');
  const js = file.slice(open + '<script>'.length, close);
  if (!js.includes('APP_ORIGIN') || js.includes('KSES')) throw new Error('extracted the wrong part of the WordPress snippet');
  return js;
}

/** A real click at the middle of the element — the pointer events a person's
 * click makes, which a scripted .click() does not. */
async function clickAt(s, selector) {
  const { x, y } = await s.evalJs(`(() => { const e = document.querySelector(${JSON.stringify(selector)}); e.scrollIntoView({ block: 'center' }); const r = e.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
  await s.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
  await s.send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', buttons: 1, clickCount: 1 });
  await s.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', buttons: 0, clickCount: 1 });
}

// E2E: a tab left open never writes its older copy over a record another tab
// changed (RT-158). Two tabs of one browser on one record: when B changes it,
// A — not reloaded — says so above everything, takes no change and saves
// nothing, and its Reload shows B's record; when B then resets, A does not put
// its copy back.
async function checkStaleTab(s, baseUrl, openSessionFor) {
  const KEY = 'cse-degree-audit/v1/student';
  const stored = (t) => t.evalJs(`localStorage.getItem('${KEY}')`);
  const rows = (t) => t.evalJs(`document.querySelectorAll('table.courses .cid').length`);
  // A scripted change in A: a script still reaches a control the page put out
  // of reach, so this tries the refusal behind it.
  const typeGpaIn = (t, value) => t.evalJs(`(() => { const g = document.querySelector('[data-key="courses.gpa"]'); g.value = ${JSON.stringify(value)}; g.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  const toasts = (t) => t.evalJs(`[...document.querySelectorAll('.toast-stack .toast')].map((e) => e.textContent).join(' | ')`);
  const NOT_SAVED = 'Not saved — your record was changed in another tab or window. Reload this page to see it as it is now.';
  // The tab acted on is brought to the front first: a page in a background
  // tab draws no frames (the harness's settle() waits for one), and WebDriver
  // sends every command to the window in front. Waits here are the driver's own.
  const front = (t) => t.send('Page.bringToFront');
  const pause = (ms) => new Promise((r) => setTimeout(r, ms));
  await s.evalJs(`localStorage.clear()`);
  await s.open(baseUrl);
  await loadExampleRecord(s, 'phd');
  const loaded = await stored(s);
  const n = await rows(s);
  const b = await openSessionFor();
  try {
    await front(b);
    await b.open(baseUrl);
    await b.waitFor(`document.querySelectorAll('table.courses .cid').length === ${n}`);
    await pause(400);
    await front(s);
    // Opening the page again and passing its notice changes nothing: A carries on.
    const quiet = JSON.parse(await s.evalJs(`JSON.stringify({ banner: !!document.querySelector('.stale-banner'), same: localStorage.getItem('${KEY}') === ${JSON.stringify(loaded)} })`));
    if (quiet.banner || !quiet.same) throw new Error('opening a second tab must not change the record or put the first out of date (RT-158): ' + JSON.stringify(quiet));

    // B removes a course; A is told, and its own copy is no longer saved.
    await front(b);
    await b.evalJs(`document.querySelector('[data-key="course.0.remove"]').click()`);
    await b.waitFor(`JSON.parse(localStorage.getItem('${KEY}')).courses.length === ${n - 1}`);
    const afterB = await stored(b);
    await front(s);
    await s.waitFor(`!!document.querySelector('.stale-banner')`, 10000);
    const stale = JSON.parse(await s.evalJs(`JSON.stringify((() => {
      const banner = document.querySelector('.stale-banner');
      const root = banner.parentElement;
      return {
        text: banner.textContent,
        first: root.firstElementChild === banner,
        outOfReach: [...root.children].filter((c) => c !== banner).every((c) => c.inert),
        rows: document.querySelectorAll('table.courses .cid').length,
      };
    })())`));
    console.log('  a tab whose record another tab changed:', JSON.stringify({ ...stale, text: stale.text.slice(0, 60) + '…' }));
    if (stale.text !== 'This page is out of date. Your record was changed in another tab or window of this browser, so this page shows an older copy and saves nothing more. Reload it to see your record as it is now.Reload this page') throw new Error('the out-of-date banner (W-CL750, W-CL751): ' + stale.text);
    if (!stale.first || !stale.outOfReach) throw new Error('the banner comes first and the rest of the page is out of reach (RT-158): ' + JSON.stringify(stale));
    if (stale.rows !== n) throw new Error(`the out-of-date tab still shows the copy it had (${n} rows): ${stale.rows}`);
    await s.shot('stale-tab');
    await typeGpaIn(s, '3.10');
    await pause(200);
    const refused = JSON.parse(await s.evalJs(`JSON.stringify({ gpa: document.querySelector('[data-key="courses.gpa"]').value, same: localStorage.getItem('${KEY}') === ${JSON.stringify(afterB)} })`));
    const said = await toasts(s);
    if (!refused.same) throw new Error('an out-of-date tab must not save its copy over the other tab\'s change (RT-158)');
    if (refused.gpa === '3.10') throw new Error('a refused change must not stay in its box: ' + refused.gpa);
    if (!said.includes(NOT_SAVED)) throw new Error('a refused change says why (W-CL752): ' + said);
    // A person's click anywhere on the page goes to the banner's Reload.
    await clickAt(s, '[data-key="course.1.remove"]');
    await pause(200);
    const clicked = JSON.parse(await s.evalJs(`JSON.stringify({ focus: document.activeElement?.dataset?.key ?? document.activeElement?.tagName, rows: document.querySelectorAll('table.courses .cid').length, same: localStorage.getItem('${KEY}') === ${JSON.stringify(afterB)} })`));
    if (clicked.focus !== 'stale.reload' || clicked.rows !== n || !clicked.same) throw new Error('a click on an out-of-date page changes nothing and goes to Reload: ' + JSON.stringify(clicked));
    // Reload shows the record as B left it.
    await s.evalJs(`window.__beforeReload = true; document.querySelector('[data-key="stale.reload"]').click()`);
    await s.waitFor(`!window.__beforeReload && !!document.querySelector('.masthead h1, .load-card')`, 60000);
    await s.open(baseUrl); // past the loading card and the notice, as every page here
    await s.waitFor(`document.querySelectorAll('table.courses .cid').length > 0`);
    if ((await rows(s)) !== n - 1 || (await s.evalJs(`!!document.querySelector('.stale-banner')`))) throw new Error('after Reload the page shows the record as the other tab left it');

    // B resets: A, out of date again, does not put its copy back.
    await front(b);
    await b.evalJs(`window.confirm = () => true; document.querySelector('[data-key="tools.reset"]').click()`);
    await b.waitFor(`document.querySelector('.consent-overlay')`);
    if ((await stored(b)) !== null) throw new Error('Reset empties the stored record');
    await front(s);
    await s.waitFor(`!!document.querySelector('.stale-banner')`, 10000);
    await typeGpaIn(s, '3.20');
    await pause(200);
    if ((await stored(s)) !== null) throw new Error('an out-of-date tab must not write its copy back after another tab\'s Reset (RT-158)');
    console.log(`  two tabs: B's change and B's Reset both kept; A said so, refused its own change and wrote nothing`);
  } finally {
    await b.close();
    await front(s);
  }
  await s.evalJs(`localStorage.clear()`);
  await s.open(baseUrl);
  await s.waitFor(`document.querySelectorAll('.req').length > 5`);
}

// E2E: a tab left open past midnight (red-team RT-013). The page's clock is
// moved a day on (Date.now, as the page reads it) and the tab comes back into
// view: a banner says it was opened on an earlier day and offers a reload,
// the page stays usable, and Save to a file refuses — what it saved would
// carry the old date. The clock is put back and the page reloaded after.
async function checkNewDay(s, baseUrl) {
  await s.evalJs(`localStorage.clear()`);
  await s.open(baseUrl);
  await loadExampleRecord(s, 'phd');
  if (await s.evalJs(`!!document.querySelector('.new-day-banner')`)) throw new Error('no new-day banner on the day the page was opened (RT-013)');
  await s.evalJs(`(() => { window.__realNow = Date.now; const shift = 86400000; Date.now = () => window.__realNow.call(Date) + shift; document.dispatchEvent(new Event('visibilitychange')); })()`);
  await s.waitFor(`!!document.querySelector('.new-day-banner [data-key="newday.reload"]')`, 10000);
  const seen = JSON.parse(await s.evalJs(`JSON.stringify((() => {
    const banner = document.querySelector('.new-day-banner');
    return { text: banner.textContent, first: document.querySelector('#app, main, body').querySelector('.card') === banner || banner.parentElement.firstElementChild === banner, usable: !document.querySelector('[data-key="courses.gpa"]')?.closest('[inert]') };
  })())`));
  if (!/^This page was opened on .+\. It is now a new day at Notre Dame/.test(seen.text) || !seen.first || !seen.usable) throw new Error('the new-day banner leads the page, which stays usable (RT-013): ' + JSON.stringify(seen));
  await s.evalJs(`(() => { window.__downloads = 0; const orig = HTMLAnchorElement.prototype.click; HTMLAnchorElement.prototype.click = function () { if (this.download) window.__downloads++; else orig.call(this); }; document.querySelector('[data-key="save.file"]').click(); })()`);
  await new Promise((r) => setTimeout(r, 300));
  const refused = JSON.parse(await s.evalJs(`JSON.stringify({ downloads: window.__downloads, toast: [...document.querySelectorAll('.toast-stack .toast')].map((e) => e.textContent).join(' | '), focus: document.activeElement?.dataset?.key })`));
  if (refused.downloads !== 0 || !/Reload this page first — it was opened on /.test(refused.toast) || refused.focus !== 'newday.reload') throw new Error('Save to a file refuses on a new day and points at Reload (RT-013): ' + JSON.stringify(refused));
  console.log(`  a day later in the same tab: the banner leads the page, which stays usable; Save to a file refused and focus went to Reload`);
  await s.shot('app-new-day');
  await s.evalJs(`Date.now = window.__realNow`);
  await s.evalJs(`localStorage.clear()`);
  await s.open(baseUrl);
  await s.waitFor(`document.querySelectorAll('.req').length > 5`);
}

// Today's date from this device's clock is said for as long as the page shows
// (red-team RT-024, 2026-12-10), as the course-rules page already did: the
// page's own server's one answer (data/snapshot-meta.json, src/data/clock.ts) is
// passed on with no Date header, as by a server that sends none. Chrome's
// DevTools only (an init script, which runs before the page's <head> asks); the
// banner is the one the course-rules page draws in every engine.
async function checkDeviceClock(s, baseUrl) {
  if (!['chrome', 'opera'].includes((process.env.E2E_BROWSER ?? 'chrome').toLowerCase())) return;
  const { identifier } = await s.send('Page.addScriptToEvaluateOnNewDocument', {
    source: `(() => { const real = window.fetch.bind(window); window.fetch = (input, init) => (/snapshot-meta\\.json$/.test(String(input)) ? real(input, init).then(async (r) => new Response(await r.text(), { status: r.status, headers: { 'Content-Type': 'application/json' } })) : real(input, init)); })();`,
  });
  try {
    await s.evalJs(`localStorage.clear()`);
    await s.open(baseUrl);
    await loadExampleRecord(s, 'phd');
    const seen = JSON.parse(await s.evalJs(`JSON.stringify({ text: document.querySelector('.banner.clock')?.textContent ?? '', day: new Intl.DateTimeFormat('en-US', { timeZone: 'America/Indiana/Indianapolis', month: 'long', day: 'numeric', year: 'numeric' }).format(new Date()) })`));
    if (seen.text !== `Today’s date came from this device. This site’s own server did not answer when the page asked what time it is, so this device’s clock was used. The page is reading today as ${seen.day}. If that is wrong, the current semester and every deadline on this page are wrong too — check the device’s date and reload.`) throw new Error('the self-check page says its date came from this device (RT-024): ' + JSON.stringify(seen));
    await s.shotElement('app-device-clock', '.banner.clock');
    console.log('  no date from the server: the self-check page says the date came from this device, and names it');
  } finally {
    await s.send('Page.removeScriptToEvaluateOnNewDocument', { identifier });
  }
  await s.evalJs(`localStorage.clear()`);
  await s.open(baseUrl);
  await s.waitFor(`document.querySelectorAll('.req').length > 5`);
  if (await s.evalJs(`!!document.querySelector('.banner.clock')`)) throw new Error('no device-clock notice when the server gave the date (RT-024)');
}

/** A fresh record's assumed entry is the fall of Notre Dame's year, not the
 * device's (red-team RT-309, 2026-12-10): with the device clock a year ahead
 * and the server's date as it is, the page assumed the device's fall. Chrome's
 * DevTools only (an init script moves the clock). */
async function checkFreshRecordYear(s, baseUrl) {
  if (!['chrome', 'opera'].includes((process.env.E2E_BROWSER ?? 'chrome').toLowerCase())) return;
  const { identifier } = await s.send('Page.addScriptToEvaluateOnNewDocument', {
    source: `(() => { const Real = Date; const shift = 366 * 86400000; window.__realNow = () => Real.now(); function D(...a) { if (!new.target) return Real(); return a.length === 0 ? new Real(Real.now() + shift) : new Real(...a); } D.prototype = Real.prototype; D.now = () => Real.now() + shift; D.UTC = Real.UTC; D.parse = Real.parse; window.Date = D; })();`,
  });
  try {
    await s.evalJs(`localStorage.clear()`);
    await s.open(baseUrl);
    const seen = JSON.parse(await s.evalJs(`JSON.stringify({ note: document.querySelector('.entry-note')?.textContent ?? '', device: new Date().getFullYear(), nd: Number(new Intl.DateTimeFormat('en-US', { timeZone: 'America/Indiana/Indianapolis', year: 'numeric' }).format(window.__realNow())) })`));
    if (seen.device === seen.nd) throw new Error('the init script did not move the device clock: ' + JSON.stringify(seen));
    if (!seen.note.startsWith(`Fall ${seen.nd} is assumed — set the semester you entered the program.`)) throw new Error('a fresh record assumes the fall of Notre Dame’s year, not the device’s (RT-309): ' + JSON.stringify(seen));
    console.log(`  device clock a year ahead (${seen.device}): a fresh record still assumes Fall ${seen.nd}`);
  } finally {
    await s.send('Page.removeScriptToEvaluateOnNewDocument', { identifier });
  }
  await s.evalJs(`localStorage.clear()`);
  await s.open(baseUrl);
}

// E2E: the basic app flow — initial Ph.D. report, a mid-degree record (the old example student, loaded from a file), M.S. tab.
/** A 3-credit CSE 4xxxx course that the rules the page read gate on the
 * DGS's approval for the Ph.D. — CSE 40243 while they still do, else the first
 * one still offered, else the first retired one (`active` no: the engine reads
 * the ruling all the same, and a student may hold one from an earlier term) —
 * and that the record does not already hold. The rules are the DGS's to
 * change: on 2026-12-08 the live sheet pre-approved fifty such courses for the
 * Ph.D., CSE 40243 among them, leaving only retired ones gated, and the check
 * that named it failed on a page that was right. Read from where the page read
 * them (its footer stamp says): the live Courses tab, or the copy saved in the
 * app. */
async function approvalGatedCourse(s, exclude = []) {
  const live = await s.evalJs(`(document.querySelector('footer.legal .legal-stamp')?.textContent ?? '').includes('read live')`);
  const root = new URL('../../', import.meta.url);
  const csv = live
    ? await (await fetch(JSON.parse(readFileSync(new URL('data/sheet-urls.json', root), 'utf8')).courses)).text()
    : JSON.parse(readFileSync(new URL('data/snapshot.json', root), 'utf8')).csv.courses;
  const [head, ...rows] = parseCsv(csv);
  const at = (r, name) => (r[head.indexOf(name)] ?? '').trim();
  const held = new Set(JSON.parse(await s.evalJs(`JSON.stringify([...document.querySelectorAll('table.courses .cid')].map((e) => e.textContent))`)));
  const gated = rows
    .filter((r) => /^CSE 4\d{4}$/.test(at(r, 'course_id')) && at(r, 'counts_toward_phd') === 'dgs_approval' && at(r, 'course_type') === 'regular' && at(r, 'credits_default') === '3')
    .filter((r) => !exclude.includes(at(r, 'course_id')) && !held.has(at(r, 'course_id')));
  const offered = gated.filter((r) => at(r, 'active') !== 'no');
  if (offered.some((r) => at(r, 'course_id') === 'CSE 40243')) return 'CSE 40243';
  return at(offered[0] ?? gated[0] ?? [], 'course_id') || undefined;
}

// A change the page cannot draw is not saved (red-team RT-156, 2026-12-10).
// An Incomplete dated in year 20276 used to throw while the page was rebuilt:
// the record was already saved, the page went stale, and the next visit's only
// way out deleted the record. Now the change is drawn before it is saved, and
// one that cannot be drawn puts the record back and says so. Since the year
// has four digits at most (RT-145, DGS 2026-12-11) the form refuses 20276 in
// place, so the check first pins that refusal, then makes one rebuild fail on
// purpose — the first table the page builds after Add throws once — to test
// the put-back itself, whatever bug might cause it.
/** Courses a transcript printed without a number (saved as N/A) each show
 * their own "Counts toward" line (red-team RT-137, 2026-12-10): the table used
 * to pair rows and lines by course id and term, which every no-number course
 * of one semester shares, so a shown row took a hidden row's line or one from
 * another table. Invented courses at an invented university. */
async function checkNoNumberLines(s, baseUrl) {
  const row = (title, credits, term, grade, degreeLevel) => ({ courseId: 'N/A', title, credits, term, grade, origin: 'transfer', institution: 'Fictional Tech University', degreeLevel });
  const spring23 = { season: 'spring', year: 2023 };
  const fall23 = { season: 'fall', year: 2023 };
  const nd = { courseId: 'CSE 60641', title: 'Graduate Operating Systems', credits: 3, term: { season: 'fall', year: 2025 }, grade: 'A', origin: 'nd' };
  const base = { schemaVersion: 1, program: 'phd', entryTerm: { season: 'fall', year: 2025 }, gpa: 3.7, milestones: {}, attestations: {} };
  const cells = (titles) =>
    s.evalJs(`JSON.stringify(Object.fromEntries(${JSON.stringify(titles)}.map((t) => { const tr = [...document.querySelectorAll('table.courses tr')].find((r) => r.querySelector('.cell-course')?.textContent.includes(t)); return [t, tr?.querySelector('td.counts')?.textContent ?? null]; })))`).then(JSON.parse);
  // (A) Five no-number bachelor's courses of one semester, two of them hidden
  // (no core-area title).
  await loadExampleRecord(s, 'phd', {
    ...base,
    bachelorsAwarded: { season: 'spring', year: 2025 },
    priorMs: 'none',
    background: { bachelors: 'elsewhere', graduate: 'none' },
    courses: [nd, row('Discrete Mathematics', 4, spring23, 'A', 'bachelors'), row('Computer Organization', 4, spring23, 'B+', 'bachelors'), row('World History', 4, spring23, 'A', 'bachelors'), row('Operating Systems Principles', 4, spring23, 'A-', 'bachelors'), row('Algorithms and Data Structures', 4, spring23, 'B', 'bachelors')],
  });
  const a = await cells(['Computer Organization', 'Operating Systems Principles', 'Algorithms and Data Structures']);
  console.log('  no-number courses of one semester, some hidden:', JSON.stringify(a));
  for (const [title, area] of [['Computer Organization', 'Computer Architecture'], ['Operating Systems Principles', 'Operating Systems'], ['Algorithms and Data Structures', 'Algorithms']]) {
    if (!a[title]?.includes(`may still satisfy the ${area} core-knowledge requirement`)) throw new Error(`a no-number course must show its own line — ${title}: ${a[title]}`);
  }
  // (B) A bachelor's and two master's no-number courses of one semester, in
  // two tables.
  await loadExampleRecord(s, 'phd', {
    ...base,
    bachelorsAwarded: { season: 'spring', year: 2023 },
    priorMs: 'completed',
    background: { bachelors: 'elsewhere', graduate: 'elsewhere', samePlace: true, combinedProgram: true, oneTranscript: true, finished: true },
    courses: [nd, row('Operating Systems Principles', 3, fall23, 'A', 'bachelors'), row('Network Security', 3, fall23, 'C', 'masters'), row('Probabilistic Models', 3, fall23, 'A', 'masters')],
  });
  const b = await cells(['Operating Systems Principles', 'Network Security', 'Probabilistic Models']);
  console.log('  no-number courses of one semester, in two tables:', JSON.stringify(b));
  if (!b['Network Security']?.includes('grade below B') || b['Probabilistic Models']?.includes('grade below B') || !b['Operating Systems Principles']?.includes('Operating Systems core-knowledge')) throw new Error('a no-number course in another table must show its own line: ' + JSON.stringify(b));
  // Back to an empty record for the checks after this one.
  await s.evalJs(`localStorage.clear()`);
  await s.open(baseUrl);
}

/** A readmission semester before the entry term (red-team RT-296,
 * 2026-12-10) is refused in its box — a readmission is a return to the
 * program (CSE §2.1.1) — unless an earlier Notre Dame graduate program is on
 * the record; the entry semester itself is kept, with a question under it. */
async function checkReadmissionBeforeEntry(s, baseUrl) {
  const nd = (courseId, season, year) => ({ courseId, credits: 3, term: { season, year }, grade: 'A', origin: 'nd' });
  const record = (graduate) => ({ schemaVersion: 1, program: 'phd', entryTerm: { season: 'fall', year: 2023 }, priorMs: 'none', bachelorsAwarded: { season: 'spring', year: 2016 }, background: { bachelors: 'nd-cse', graduate }, milestones: {}, attestations: {}, courses: [nd('CSE 60321', 'fall', 2023), nd('CSE 60535', 'fall', 2023), nd('CSE 60424', 'spring', 2024)] });
  const typeReadmission = (season, year) =>
    s.evalJs(`(() => { const se = document.querySelector('[data-key="standing.readmitted.season"]'); se.value = '${season}'; se.dispatchEvent(new Event('change')); const y = document.querySelector('[data-key="standing.readmitted.year"]'); y.value = '${year}'; y.dispatchEvent(new Event('change')); })()`);
  const state = () =>
    s.evalJs(`JSON.stringify((() => { const y = document.querySelector('[data-key="standing.readmitted.year"]'); const e = document.getElementById('standing-readmitted-year-error'); const r = JSON.parse(localStorage.getItem('cse-degree-audit/v1/student') || '{}'); return { value: y?.value ?? null, invalid: y?.getAttribute('aria-invalid') ?? null, message: e && !e.classList.contains('hidden') ? e.textContent : '', stored: r.readmittedTerm ?? null, same: document.querySelector('[data-key="standing.readmitted.same"]')?.textContent ?? '' }; })())`).then(JSON.parse);
  await loadExampleRecord(s, 'phd', record('none'));
  await typeReadmission('spring', '2022');
  const refused = await state();
  console.log('  a readmission before entry, no earlier Notre Dame graduate program:', JSON.stringify(refused));
  if (refused.value !== '2022' || refused.invalid !== 'true' || refused.stored !== null || refused.message !== 'A readmission is a return to this program after time away — Spring 2022 is before Fall 2023, the semester you entered it, so it was not saved. If you left Notre Dame before this program, leave this blank.') throw new Error('a readmission before entry must be refused in its box: ' + JSON.stringify(refused));
  await typeReadmission('fall', '2023');
  const same = await state();
  console.log('  a readmission in the entry semester:', JSON.stringify(same));
  if (JSON.stringify(same.stored) !== JSON.stringify({ season: 'fall', year: 2023 }) || same.invalid !== null || same.same !== 'Fall 2023 is also the semester you entered the program. A readmission is a return after time away from it — if you first enrolled in Fall 2023, leave this blank.') throw new Error('a readmission in the entry semester is kept, with a question under it: ' + JSON.stringify(same));
  await loadExampleRecord(s, 'phd', record('nd-mscse'));
  // The second file must be the record on the page before the box is typed
  // in: loadExampleRecord's own wait (a course table, the Ph.D. tab) is
  // already true of the first record, so it says nothing about the second.
  await s.waitFor(`JSON.parse(localStorage.getItem('cse-degree-audit/v1/student') || '{}').background?.graduate === 'nd-mscse'`);
  await s.settle?.(150);
  await typeReadmission('fall', '2020');
  const kept = await state();
  console.log('  a readmission before entry, with the Notre Dame MSCSE before the Ph.D.:', JSON.stringify(kept));
  if (JSON.stringify(kept.stored) !== JSON.stringify({ season: 'fall', year: 2020 }) || kept.invalid !== null) throw new Error('with the Notre Dame MSCSE on record, a readmission before the Ph.D. is kept: ' + JSON.stringify(kept));
  await s.evalJs(`localStorage.clear()`);
  await s.open(baseUrl);
}

/** A semester picked before its year stays picked (red-team RT-146,
 * 2026-12-10): every re-render rebuilt the select from the record with its
 * default, so the year typed after another change was saved with a semester
 * the student had not chosen. The bachelor's award, two medical-leave slots
 * and the readmission, each picked off its default; then a fresh record shows
 * the defaults again. */
async function checkSemesterBeforeYear(s, baseUrl) {
  const KEY = 'cse-degree-audit/v1/student';
  const nd = (courseId, season, year) => ({ courseId, credits: 3, term: { season, year }, grade: 'A', origin: 'nd' });
  await loadExampleRecord(s, 'phd', { schemaVersion: 1, program: 'phd', entryTerm: { season: 'fall', year: 2023 }, priorMs: 'none', background: { bachelors: 'elsewhere', graduate: 'none' }, milestones: {}, attestations: {}, courses: [nd('CSE 60321', 'fall', 2023), nd('CSE 60535', 'fall', 2023), nd('CSE 60424', 'spring', 2024)] });
  const set = (key, value) => s.evalJs(`(() => { const e = document.querySelector('[data-key="${key}"]'); e.value = '${value}'; e.dispatchEvent(new Event('change', { bubbles: true })); })()`).then(() => s.settle());
  const shown = (key) => s.evalJs(`document.querySelector('[data-key="${key}"]')?.value ?? null`);
  const stored = (field) => s.evalJs(`JSON.stringify(JSON.parse(localStorage.getItem('${KEY}') || '{}').${field} ?? null)`);
  const problems = [];
  // The bachelor's award: Fall, then the GPA, then the year.
  await set('standing.bachelors.season', 'fall');
  await set('courses.gpa', '3.5');
  if ((await shown('standing.bachelors.season')) !== 'fall') problems.push(`the bachelor’s semester went back to ${await shown('standing.bachelors.season')} after another change`);
  await set('standing.bachelors.year', '2019');
  if ((await stored('bachelorsAwarded')) !== JSON.stringify({ season: 'fall', year: 2019 })) problems.push('bachelor’s award stored as ' + (await stored('bachelorsAwarded')));
  // Two medical-leave semesters: both Spring, then both years.
  await set('standing.leaveSemesters', '2');
  await set('standing.leaveTerms.0.season', 'spring');
  await set('standing.leaveTerms.1.season', 'spring');
  await set('standing.leaveTerms.0.year', '2024');
  if ((await shown('standing.leaveTerms.1.season')) !== 'spring') problems.push(`the second leave’s semester went back to ${await shown('standing.leaveTerms.1.season')} after the first leave’s year`);
  await set('standing.leaveTerms.1.year', '2025');
  if ((await stored('leaveTerms')) !== JSON.stringify([{ season: 'spring', year: 2024 }, { season: 'spring', year: 2025 }])) problems.push('leave semesters stored as ' + (await stored('leaveTerms')));
  // The readmission: Spring, then another change, then the year.
  await set('standing.readmitted.season', 'spring');
  await set('standing.otherLeaveSemesters', '1');
  if ((await shown('standing.readmitted.season')) !== 'spring') problems.push(`the readmission semester went back to ${await shown('standing.readmitted.season')} after another change`);
  await set('standing.readmitted.year', '2025');
  if ((await stored('readmittedTerm')) !== JSON.stringify({ season: 'spring', year: 2025 })) problems.push('readmission stored as ' + (await stored('readmittedTerm')));
  // A pick left without its year does not outlive the record.
  await set('standing.readmitted.year', '');
  await set('standing.readmitted.season', 'spring');
  await set('standing.bachelors.year', '');
  await set('standing.bachelors.season', 'fall');
  await loadExampleRecord(s, 'phd', { schemaVersion: 1, program: 'phd', entryTerm: { season: 'fall', year: 2023 }, priorMs: 'none', background: { bachelors: 'elsewhere', graduate: 'none' }, milestones: {}, attestations: {}, courses: [nd('CSE 60321', 'fall', 2023), nd('CSE 60535', 'fall', 2023), nd('CSE 60424', 'spring', 2024)] });
  const fresh = [await shown('standing.bachelors.season'), await shown('standing.readmitted.season')];
  if (JSON.stringify(fresh) !== JSON.stringify(['spring', 'fall'])) problems.push('after Load a file the selects show the defaults again, not ' + JSON.stringify(fresh));
  if (problems.length > 0) throw new Error('a semester picked before its year (RT-146): ' + problems.join('; '));
  console.log('  a semester picked before its year stays picked through other changes, and is saved with the year; a new record shows the defaults');
  await s.evalJs(`localStorage.clear()`);
  await s.open(baseUrl);
}

/** A number box refuses what it cannot keep, and keeps what is on file
 * (red-team RT-147, RT-148, 2026-12-10). Text a box cannot read as a number
 * ("2022e", typed with real keys — WebKit drops a "-" or "." typed there, but
 * keeps an "e") reached the page as an empty string, and an
 * optional box took it for an emptied one and erased its answer; the three
 * semester-count boxes erased the count and its semesters on 1.5 and stored
 * 99 as 20. */
async function checkNumberBoxRefusals(s, baseUrl) {
  const KEY = 'cse-degree-audit/v1/student';
  const nd = (courseId, season, year) => ({ courseId, credits: 3, term: { season, year }, grade: 'A', origin: 'nd' });
  const leaveTerms = [{ season: 'spring', year: 2027 }, { season: 'fall', year: 2027 }, { season: 'spring', year: 2028 }];
  await loadExampleRecord(s, 'phd', { schemaVersion: 1, program: 'phd', entryTerm: { season: 'fall', year: 2024 }, bachelorsAwarded: { season: 'fall', year: 2022 }, priorMs: 'none', gpa: 3.5, leaveSemesters: 3, leaveTerms, background: { bachelors: 'elsewhere', graduate: 'none' }, milestones: {}, attestations: {}, courses: [nd('CSE 60321', 'fall', 2024), nd('CSE 60535', 'fall', 2024), nd('CSE 60424', 'spring', 2025)] });
  const stored = () => s.evalJs(`localStorage.getItem('${KEY}')`).then((t) => JSON.parse(t || '{}'));
  const box = (key) => s.evalJs(`JSON.stringify((() => { const i = document.querySelector('[data-key="${key}"]'); const e = i && document.getElementById(i.getAttribute('aria-describedby')?.split(' ').find((id) => id.endsWith('-error')) ?? ''); return { value: i?.value ?? null, invalid: i?.getAttribute('aria-invalid') ?? null, message: e && !e.classList.contains('hidden') ? e.textContent : '' }; })())`).then(JSON.parse);
  const typeAtEnd = async (key, ch) => {
    await s.evalJs(`document.querySelector('[data-key="${key}"]').focus()`);
    await s.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'End', code: 'End', windowsVirtualKeyCode: 35 });
    await s.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'End', code: 'End', windowsVirtualKeyCode: 35 });
    await s.send('Input.dispatchKeyEvent', { type: 'char', text: ch, key: ch, unmodifiedText: ch });
    await s.evalJs(`document.activeElement.blur()`);
    await s.settle();
  };
  const set = (key, value) => s.evalJs(`(() => { const e = document.querySelector('[data-key="${key}"]'); e.value = '${value}'; e.dispatchEvent(new Event('change', { bubbles: true })); })()`).then(() => s.settle());
  const problems = [];
  // RT-148: "2022" then "e" in the bachelor's year, "3.5" then "e" in the GPA.
  await typeAtEnd('standing.bachelors.year', 'e');
  const bs = await box('standing.bachelors.year');
  if (JSON.stringify((await stored()).bachelorsAwarded) !== JSON.stringify({ season: 'fall', year: 2022 })) problems.push('the bachelor’s award was erased by unreadable text');
  if (bs.invalid !== 'true' || bs.message !== 'That is not a number, so it was not saved — the year a bachelor’s degree was awarded must be 2000 or later. Enter the four-digit year your degree was conferred.') problems.push('the bachelor’s year box says it was not a number: ' + JSON.stringify(bs));
  await typeAtEnd('courses.gpa', 'e');
  if ((await stored()).gpa !== 3.5) problems.push('the GPA was erased by unreadable text');
  if ((await box('courses.gpa')).invalid !== 'true') problems.push('the GPA box is marked invalid');
  // RT-147: the medical-leave count.
  for (const bad of ['1.5', '-2', '99']) {
    await set('standing.leaveSemesters', bad);
    const r = await stored();
    const b = await box('standing.leaveSemesters');
    if (r.leaveSemesters !== 3 || r.leaveTerms?.length !== 3) problems.push(`${bad} in the leave count changed the record: ${JSON.stringify([r.leaveSemesters, r.leaveTerms])}`);
    if (b.invalid !== 'true' || !b.message.startsWith('A number of semesters must be ')) problems.push(`${bad} in the leave count is refused in its box: ${JSON.stringify(b)}`);
  }
  await set('standing.leaveSemesters', '2');
  const two = await stored();
  if (two.leaveSemesters !== 2 || JSON.stringify(two.leaveTerms) !== JSON.stringify(leaveTerms.slice(0, 2)) || (await box('standing.leaveSemesters')).invalid === 'true') problems.push('2 in the leave count is kept and cuts the semesters to two: ' + JSON.stringify([two.leaveSemesters, two.leaveTerms]));
  // After that change the page is drawn again: the bachelor's year shows what
  // is on file, not an empty invalid box.
  const bsAfter = await box('standing.bachelors.year');
  if (bsAfter.value !== '2022' || bsAfter.invalid === 'true') problems.push('after another change the bachelor’s year shows 2022 again: ' + JSON.stringify(bsAfter));
  await set('standing.leaveSemesters', '');
  const none = await stored();
  if (none.leaveSemesters !== undefined || none.leaveTerms !== undefined) problems.push('an emptied leave count clears it and its semesters: ' + JSON.stringify([none.leaveSemesters, none.leaveTerms]));
  // RT-155: the qualifier-extension box, the same way.
  const ext = 'attest.qualifier-extension-semesters';
  await set(ext, '2');
  if ((await stored()).attestations?.qualifierExtensionSemesters !== 2) problems.push('2 in the qualifier extension is kept');
  for (const bad of ['1.5', '-1', '25']) {
    await set(ext, bad);
    const b = await box(ext);
    if ((await stored()).attestations?.qualifierExtensionSemesters !== 2) problems.push(`${bad} in the qualifier extension changed the record`);
    if (b.invalid !== 'true' || !b.message.startsWith('A number of semesters must be ')) problems.push(`${bad} in the qualifier extension is refused in its box: ${JSON.stringify(b)}`);
  }
  for (const none of ['0', '']) {
    await set(ext, '3');
    await set(ext, none);
    if ((await stored()).attestations?.qualifierExtensionSemesters !== undefined) problems.push(`${JSON.stringify(none)} in the qualifier extension removes it`);
  }
  if (problems.length > 0) throw new Error('number boxes (RT-147, RT-148, RT-155): ' + problems.join('; '));
  console.log('  unreadable text and out-of-range counts are refused in their boxes; the record keeps its values; 2 cuts the leave semesters, empty clears them; the qualifier extension likewise');
  await s.evalJs(`localStorage.clear()`);
  await s.open(baseUrl);
}

/** An advisor name of only spaces is no name (red-team RT-151, 2026-12-10):
 * it was stored as typed and the MSCSE advisor row read Met, "Advisor:.". */
async function checkBlankAdvisorName(s, baseUrl) {
  const KEY = 'cse-degree-audit/v1/student';
  const nd = (courseId, season, year) => ({ courseId, credits: 3, term: { season, year }, grade: 'A', origin: 'nd' });
  await loadExampleRecord(s, 'mscse', { schemaVersion: 1, program: 'mscse', msOption: 'project', entryTerm: { season: 'fall', year: 2025 }, bachelorsAwarded: { season: 'spring', year: 2025 }, priorMs: 'none', background: { bachelors: 'elsewhere', graduate: 'none' }, gpa: 3.7, milestones: {}, attestations: {}, courses: [nd('CSE 60641', 'fall', 2025), nd('CSE 60111', 'spring', 2026), nd('CSE 60321', 'spring', 2026)] });
  const pill = () => s.evalJs(`document.querySelector('#req-shared-advisor .req-head .pill')?.textContent.trim() ?? null`);
  const before = await pill();
  await s.evalJs(`document.querySelector('[data-key="milestone.advisorName"]').focus()`);
  for (let i = 0; i < 2; i++) await s.send('Input.dispatchKeyEvent', { type: 'char', text: ' ', key: ' ', unmodifiedText: ' ' });
  await s.evalJs(`document.activeElement.blur()`);
  await s.settle();
  const after = { pill: await pill(), stored: await s.evalJs(`JSON.parse(localStorage.getItem('${KEY}') || '{}').milestones?.advisorName ?? null`) };
  if (after.stored !== null || after.pill !== before || after.pill === 'Met') throw new Error('an advisor name of only spaces is no name (RT-151): ' + JSON.stringify({ before, ...after }));
  console.log(`  an advisor name of two spaces: nothing stored, the advisor row still reads ${after.pill}`);
  await s.evalJs(`localStorage.clear()`);
  await s.open(baseUrl);
}

/** A stored record the page cannot read is set aside, not lost (red-team
 * RT-179, 2026-12-10): it used to be dropped without a word, and the page's
 * first save wrote over the only copy. Invented record, cut off part-way. */
async function checkUnreadableSetAside(s, baseUrl) {
  const KEY = 'cse-degree-audit/v1/student';
  const ASIDE = 'cse-degree-audit/v1/unreadable';
  const cut = JSON.stringify(exampleRecord('phd')).slice(0, 300);
  await s.open(baseUrl);
  await s.evalJs(`localStorage.clear(); localStorage.setItem('${KEY}', ${JSON.stringify(cut)})`);
  await s.open(baseUrl); // the opening notice, as for a new student, answered
  const seen = JSON.parse(await s.evalJs(`JSON.stringify({ banner: document.querySelector('[data-key="setAside.banner"]')?.textContent ?? null, aside: localStorage.getItem('${ASIDE}'), buttons: [...document.querySelectorAll('[data-key="setAside.banner"] button')].map((b) => b.textContent) })`));
  if (seen.banner !== 'The record saved in this browser could not be read, so this page started without it. It is kept aside, not deleted.Save it to a fileDelete it' || seen.aside !== cut)
    throw new Error('an unreadable stored record is kept aside and said (RT-179): ' + JSON.stringify({ ...seen, aside: seen.aside === cut ? 'same' : seen.aside }));
  await s.shotElement('set-aside-banner', '[data-key="setAside.banner"]');
  await s.evalJs(`window.confirm = () => true; document.querySelector('[data-key="setAside.delete"]').click()`);
  await s.waitFor(`!document.querySelector('[data-key="setAside.banner"]')`);
  if ((await s.evalJs(`localStorage.getItem('${ASIDE}')`)) !== null) throw new Error('“Delete it” removes the record set aside (RT-179)');
  console.log('  an unreadable stored record is kept aside, said above the page, and deleted on request');
  await s.evalJs(`localStorage.clear()`);
  await s.open(baseUrl);
}

/** A stored record's refused values come back with the record when the
 * simulation ends (red-team RT-303, 2026-12-10). With a plan stored, only the
 * plan's refusals were reported: Exit brought the record back with its GPA
 * box empty and unmarked, said nothing, and the next change saved the record
 * without the values — though the Exit dialog promises the record "exactly
 * as it was when you entered". Simulate then Exit, without a reload, emptied
 * a GPA box shown refused the same way. Invented record. */
async function checkRefusalsAcrossSimulation(s, baseUrl) {
  const KEY = 'cse-degree-audit/v1/student';
  const SIM = 'cse-degree-audit/v1/simulation';
  const record = { ...exampleRecord('mscse'), gpa: 4.6 };
  record.milestones = { ...record.milestones, advisorIdentified: '2026-02-30' };
  const term = { season: 'fall', year: new Date().getFullYear() + 1 };
  await s.open(baseUrl);
  await s.evalJs(`sessionStorage.clear(); localStorage.clear(); localStorage.setItem('${KEY}', ${JSON.stringify(JSON.stringify(record))}); localStorage.setItem('${SIM}', ${JSON.stringify(JSON.stringify({ term, student: exampleRecord('mscse') }))})`);
  await s.open(baseUrl);
  await s.waitFor(`document.querySelector('.simulation-banner')`);
  const GPA = 'A cumulative GPA must be between 0.00 and 4.00 \u2014 4.60 was not loaded. Check the figure on your transcript and enter it again.';
  const DATE = 'Advisor identified: \u201c2026-02-30\u201d in the file is not a date (YYYY-MM-DD), so it was not loaded \u2014 enter it again under Milestones.';
  const read = () =>
    s.evalJs(`JSON.stringify((() => {
      const g = document.querySelector('[data-key="courses.gpa"]');
      const d = document.querySelector('[data-key="milestone.advisorIdentified"]');
      return {
        mode: !!document.querySelector('.simulation-banner'),
        lines: [...document.querySelectorAll('[data-key="openingNotes.card"] li')].map((li) => li.textContent),
        gpa: g ? { value: g.value, invalid: g.getAttribute('aria-invalid'), said: document.body.textContent.includes(${JSON.stringify(GPA)}) } : null,
        date: d ? d.getAttribute('aria-invalid') : null,
        stored: JSON.parse(localStorage.getItem('${KEY}')),
      };
    })())`).then(JSON.parse);
  const inMode = await read();
  if (inMode.lines.length !== 1 || !inMode.lines[0].startsWith('Simulation mode is still on')) throw new Error('reopened in the mode, the note says the mode is on and nothing of the plan (RT-180): ' + JSON.stringify(inMode.lines));
  const exit = async () => {
    await s.evalJs(`document.querySelector('[data-key="tools.simulate.exit"]').click()`);
    await s.waitFor(`document.querySelector('dialog.confirm-check[open]')`);
    await s.evalJs(`document.querySelector('[data-key="confirm.yes"]').click()`);
    await s.waitFor(`!document.querySelector('dialog.confirm-check') && !document.querySelector('.simulation-banner')`);
    await s.settle();
  };
  await exit();
  const back = await read();
  if (!back.gpa || back.gpa.value !== '4.6' || back.gpa.invalid !== 'true' || !back.gpa.said || back.date !== 'true') throw new Error('Exit brings the record back with its refused values in their boxes (RT-303): ' + JSON.stringify({ ...back, stored: undefined }));
  if (back.lines.length !== 2 || !back.lines.includes(GPA) || !back.lines.includes(DATE)) throw new Error('Exit says the record\u2019s refusals the page had not said, and the mode line goes (RT-303): ' + JSON.stringify(back.lines));
  if (back.stored?.gpa !== 4.6) throw new Error('Exit does not re-save the record (D2): ' + JSON.stringify(back.stored?.gpa));
  // Without a reload: Simulate, then Exit.
  await s.evalJs(`document.querySelector('[data-key="tools.simulate"]').click()`);
  await s.waitFor(`document.querySelector('.simulation-banner')`);
  await s.settle();
  await exit();
  const again = await read();
  if (!again.gpa || again.gpa.value !== '4.6' || again.gpa.invalid !== 'true' || again.date !== 'true') throw new Error('Simulate then Exit keeps the refused values in their boxes (RT-303): ' + JSON.stringify({ ...again, stored: undefined }));
  console.log('  a stored record\u2019s refused GPA and date come back in their boxes at Exit, and are said once');
  await s.evalJs(`localStorage.clear()`);
  await s.open(baseUrl);
}

/** A saved file's wrong-typed values are said in plain sentences (red-team
 * RT-181, 2026-12-10): a number for a title broke the first render and the
 * toast was the exception's own words ("r.trim is not a function"); a text
 * file showed JSON.parse's; a number for the advisor's name loaded and both
 * "Send summary to advisor" buttons threw. Invented records. */
async function checkWrongTypedFiles(s, baseUrl) {
  const KEY = 'cse-degree-audit/v1/student';
  await s.open(baseUrl);
  await loadExampleRecord(s, 'phd');
  const before = await s.evalJs(`localStorage.getItem('${KEY}')`);
  const tryFile = async (name, text) => {
    const path = runFile(name);
    writeFileSync(path, text);
    await s.evalJs(`document.querySelectorAll('.toast-stack .toast').forEach((t) => t.remove())`);
    await s.setFileInput('[data-key="save.fileinput"]', path);
    await s.waitFor(`document.querySelector('.toast-stack .toast')`);
    await s.settle();
    return s.evalJs(`[...document.querySelectorAll('.toast-stack .toast')].map((t) => t.textContent).join(' | ')`);
  };
  const notJson = await tryFile('cse-degree-audit-e2e-not-json.json', 'CSE 60111 Complexity and Algorithms A-');
  if (notJson !== 'This file is not a saved audit (not JSON).') throw new Error('a file that is not JSON is refused in a plain sentence (RT-181): ' + notJson);
  const titled = exampleRecord('phd');
  titled.courses[0].title = 60111;
  const titleSaid = await tryFile('cse-degree-audit-e2e-numeric-title.json', JSON.stringify(titled));
  if (titleSaid !== `Course 1 in the file (${titled.courses[0].courseId}) has no valid title.`) throw new Error('a number for a title is refused in the loader\u2019s sentence (RT-181): ' + titleSaid);
  if ((await s.evalJs(`localStorage.getItem('${KEY}')`)) !== before) throw new Error('a refused file leaves the record on the device as it was (RT-181)');
  const named = exampleRecord('phd');
  named.milestones = { ...named.milestones, advisorName: 4242 };
  const nameSaid = await tryFile('cse-degree-audit-e2e-numeric-advisor.json', JSON.stringify(named));
  if (!nameSaid.includes('Advisor name: \u201c4242\u201d in the file is not a name, so it was not loaded \u2014 enter it again under Milestones.')) throw new Error('a number for the advisor\u2019s name is dropped and said (RT-181): ' + nameSaid);
  await s.evalJs(`document.querySelector('[data-key="save.summary"]').click()`);
  await s.waitFor(`document.querySelector('dialog.copy-check[open]')`);
  await s.evalJs(`document.querySelector('dialog.copy-check').close()`);
  console.log('  wrong-typed files: plain sentences for a text file and a numeric title; a numeric advisor name dropped and said, and the summary opens');
  await s.evalJs(`localStorage.clear()`);
  await s.open(baseUrl);
}

/** A stand-in for the clipboard, which takes the message or refuses it. A
 * headless Chrome or Firefox refuses its own to a script's click, and the copy
 * window then has other words. */
export const clipboard = (ok) => `(() => {
  window.__copied = {};
  window.ClipboardItem = class { constructor(d) { this.d = d; } };
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { write: async (items) => { if (!${ok}) throw new Error('refused'); for (const t of Object.keys(items[0].d)) window.__copied[t] = await items[0].d[t].text(); }, writeText: async () => { throw new Error('refused'); } } });
  document.execCommand = () => false;
})()`;

/** Two advisors: step 1 of the advisor summary's dialog asks for both
 * addresses in the plural possessive (red-team RT-192, 2026-12-10: it read
 * "type your advisors’s email address"). Invented record. */
async function checkTwoAdvisorsStep(s, baseUrl) {
  const nd = (courseId, credits, season, year, grade) => ({ courseId, credits, term: { season, year }, grade, origin: 'nd' });
  const record = { schemaVersion: 1, program: 'phd', entryTerm: { season: 'fall', year: 2025 }, bachelorsAwarded: { season: 'spring', year: 2025 }, priorMs: 'none', background: { bachelors: 'elsewhere', graduate: 'none' }, gpa: 3.7, attestations: {}, milestones: { advisorIdentified: '2025-10-01', advisorName: 'Prof. Invented One', advisorTtt: 'yes', advisorName2: 'Prof. Invented Two', advisorTtt2: 'yes' }, courses: [nd('CSE 60641', 3, 'fall', 2025, 'A'), nd('CSE 63801', 1, 'fall', 2025, 'S'), nd('CSE 60111', 3, 'spring', 2026, 'A-'), nd('CSE 60321', 3, 'spring', 2026, 'A'), nd('CSE 63802', 1, 'spring', 2026, 'S')] };
  await s.open(baseUrl);
  await loadExampleRecord(s, 'phd', record);
  await s.evalJs(clipboard(true));
  await s.evalJs(`document.querySelector('[data-key="save.copy"]').click()`);
  await s.waitFor(`document.querySelector('dialog.copy-check[open]')`);
  const step1 = await s.evalJs(`document.querySelector('dialog.copy-check ol.copy-steps li')?.textContent ?? ''`);
  await s.evalJs(`document.querySelector('dialog.copy-check').close()`);
  if (!/type your advisors’ email addresses in the To field/.test(step1) || !/then add the subject above and your advisors’ email addresses\.$/.test(step1) || /advisors’s/.test(step1)) throw new Error('two advisors: step 1 asks for both addresses (RT-192): ' + step1);
  console.log('  two advisors: step 1 —', step1.slice(0, 110));
  await s.evalJs(`localStorage.clear()`);
  await s.open(baseUrl);
}

/** A review request of notes alone asks for what it carries (red-team
 * RT-186, 2026-12-10): it asked the DGS to "review these courses", printed
 * "Course details:" over nothing, and its attach step and the card's process
 * note spoke of courses. Here the note is the advisor's faculty status.
 * Invented record. */
async function checkNoteOnlyReviewRequest(s, baseUrl) {
  const nd = (courseId, title, credits, season, year, grade) => ({ courseId, title, credits, term: { season, year }, grade, origin: 'nd' });
  const record = { schemaVersion: 1, program: 'phd', entryTerm: { season: 'fall', year: 2025 }, bachelorsAwarded: { season: 'spring', year: 2025 }, priorMs: 'none', background: { bachelors: 'elsewhere', graduate: 'none' }, gpa: 3.8, attestations: { advisorApprovedPlan: true }, milestones: { advisorIdentified: '2025-10-01', advisorName: 'Prof. Invented', advisorTtt: 'no' }, courses: [nd('CSE 60641', 'Graduate Operating Systems', 3, 'fall', 2025, 'A'), nd('CSE 60111', 'Complexity and Algorithms', 3, 'fall', 2025, 'A'), nd('CSE 63801', 'Research Seminar I', 1, 'fall', 2025, 'S'), nd('CSE 60321', 'Advanced Computer Architecture', 3, 'spring', 2026, 'A'), nd('CSE 63802', 'Research Seminar II', 1, 'spring', 2026, 'S')] };
  await s.open(baseUrl);
  await loadExampleRecord(s, 'phd', record);
  const card = JSON.parse(await s.evalJs(`JSON.stringify({ head: document.querySelector('.dgs-review h2')?.textContent ?? '', processNote: !!document.querySelector('.dgs-review .process-note') })`));
  if (!card.head.startsWith('Ask the DGS to review a note') || card.processNote) throw new Error('a note-only review card: “a note”, and no process note about courses (RT-186): ' + JSON.stringify(card));
  await recordCopies(s);
  await s.evalJs(`document.querySelector('[data-key="review.copy"]').click()`);
  await s.waitFor(`document.querySelector('dialog.copy-check[open]')`);
  const sent = await copiedMessage(s);
  const dlg = JSON.parse(await s.evalJs(`JSON.stringify({ subject: document.querySelector('dialog.copy-check .copy-subject')?.textContent ?? '', steps: [...document.querySelectorAll('dialog.copy-check ol.copy-steps li')].map((li) => li.textContent), must: [...document.querySelectorAll('dialog.copy-check ol.copy-steps li.copy-must')].map((li) => li.textContent), mail: decodeURIComponent(document.querySelector('dialog.copy-check [data-key="copy.email"]')?.getAttribute('href') ?? '') })`));
  dlg.text = sent.text;
  await s.evalJs(`document.querySelector('dialog.copy-check').close()`);
  // Every transcript with every request, the marked step (DGS 2026-12-19) —
  // "Attach copies of your transcripts …" and "My transcripts are attached." until then.
  const attach = dlg.steps.find((t) => t.startsWith('Attach ALL your transcripts as PDFs')) ?? '';
  const ATTACHED = /Attached: all my transcripts \(PDF\)\./;
  // Without tables, the message itself fills the draft while it fits the
  // link (contacts.ts MAILTO_BODY_LIMIT); a longer one — the opening says
  // why and what happens next since 2026-12-19 — is pasted, and the
  // placeholder then asks for every transcript. Either way they are asked for.
  const filled = ATTACHED.test(dlg.mail);
  const pasted = /body=\[DELETE THIS LINE AND PASTE/.test(dlg.mail) && /Then attach ALL your transcript PDFs — your current Notre Dame transcript and every earlier one — and send\.\]/.test(dlg.mail);
  console.log(`  a note-only review request: ${encodeURIComponent(dlg.text).length} characters in a link — the email app ${filled ? 'gets the message itself' : 'asks for a paste'}`);
  if (!filled && !pasted) throw new Error('a note-only review request reaches the email app as the message itself, or as the paste reminder that asks for the transcripts: ' + dlg.mail.slice(-200));
  if (!dlg.subject.startsWith('Subject: Review request (degree self-check)') || /these courses|Course details/.test(dlg.text) || !ATTACHED.test(dlg.text) || /the courses/.test(attach) || !attach) throw new Error('a note-only review request asks for what it carries (RT-186): ' + JSON.stringify({ subject: dlg.subject, attach, courses: /these courses|Course details/.test(dlg.text) }));
  if (dlg.must.length !== 1 || dlg.must[0] !== attach || !/even if you have sent them before: the DGS reviews this request against them\.$/.test(attach)) throw new Error('the review dialog marks ONE step, the transcripts (DGS 2026-12-19): ' + JSON.stringify(dlg.must));
  // In a new student's words (DGS 2026-12-19): what is asked, why, what happens next.
  if (!/\n\nI am asking you to check the item below on my record\.\n\nAttached: /.test(dlg.text) || /Why I am asking|What happens next/.test(dlg.text)) throw new Error('a note-only review request opens with the ask alone (DGS 2026-12-26): ' + dlg.text.slice(0, 500));
  console.log('  a review request of notes alone: “Review request”, no course wording, all transcripts attached (the marked step)');
  await s.evalJs(`localStorage.clear()`);
  await s.open(baseUrl);
}

/** A saved record whose course title ends in half a character — a title the
 * other-university reader cut inside a character outside the Basic
 * Multilingual Plane, or a hand-edited file (red-team RT-288): "Initiate the
 * review request" opened no dialog, its email link's encodeURIComponent threw
 * "URI malformed". The title loads made whole and the dialog opens. Invented
 * record. */
async function checkHalfCharacterReviewRequest(s, baseUrl) {
  const nd = (courseId, title, season, year) => ({ courseId, title, credits: 3, term: { season, year }, grade: 'A', origin: 'nd' });
  const record = { schemaVersion: 1, program: 'phd', entryTerm: { season: 'fall', year: 2025 }, priorMs: 'completed', background: { bachelors: 'elsewhere', graduate: 'elsewhere-finished' }, courses: [{ courseId: 'CS 59100', title: 'Special Topics in Computer Systems \ud835', credits: 3, term: { season: 'fall', year: 2023 }, grade: 'A', origin: 'transfer', institution: 'Invented State University', degreeLevel: 'masters' }, nd('CSE 60641', 'Graduate Operating Systems', 'fall', 2025), nd('CSE 60111', 'Complexity and Algorithms', 'fall', 2025)] };
  await s.evalJs(`localStorage.clear()`);
  await s.open(baseUrl);
  await loadExampleRecord(s, 'phd', record);
  await s.evalJs(`window.__uriErrors = []; window.addEventListener('unhandledrejection', (e) => window.__uriErrors.push(String(e.reason)));`);
  await recordCopies(s);
  await s.evalJs(`document.querySelector('[data-key="review.copy"]').click()`);
  await s.waitFor(`document.querySelector('dialog.copy-check[open]') || window.__uriErrors.length > 0`);
  const dlg = JSON.parse(await s.evalJs(`JSON.stringify({ errors: window.__uriErrors, open: !!document.querySelector('dialog.copy-check[open]'), mail: document.querySelector('dialog.copy-check [data-key="copy.email"]')?.getAttribute('href') ?? '' })`));
  dlg.text = dlg.open ? (await copiedMessage(s)).text : '';
  if (!dlg.open || dlg.errors.length > 0 || !dlg.text.includes('Special Topics in Computer Systems \uFFFD') || !dlg.mail.startsWith('mailto:')) throw new Error('a title ending in half a character must not stop the review request (RT-288): ' + JSON.stringify({ ...dlg, text: dlg.text.slice(0, 200) }));
  await s.evalJs(`document.querySelector('dialog.copy-check').close()`);
  console.log('  a title ending in half a character: loaded made whole (U+FFFD), the review request opens');
  await s.evalJs(`localStorage.clear()`);
  await s.open(baseUrl);
}

/** The date an advisor was identified is asked on the MSCSE tab only (DGS
 * 2026-12-28, of its box on the other: "Let's get rid of this for PhD tab. It's
 * important for MS, but not for PhD"). A Ph.D. record has no such box, and no
 * line about dates while its Milestones card holds none; the name and the
 * tenure question stay, and a date an older record holds identifies nobody —
 * the page asks for the name. On the MSCSE tab the box keeps its deadline. The
 * date after today is checked there too (blue-team review 2026-10-17, U12):
 * outside simulation mode the box stops at today (`max`), and a stored later
 * date — loaded from a file, or typed past the picker — gets an error-style
 * line under the box, the date kept (DGS 2026-09-13: the student's word, with a
 * warning). Invented records. */
async function checkAdvisorDate(s, baseUrl) {
  const read = () => s.evalJs(`JSON.stringify((() => {
    const card = document.getElementById('milestones');
    const row = document.getElementById('req-shared-advisor');
    return {
      box: !!card.querySelector('[data-key="milestone.advisorIdentified"]'),
      note: document.getElementById('deadline-advisorIdentified')?.textContent ?? null,
      dates: card.querySelectorAll('input[type="date"]').length,
      hint: [...card.querySelectorAll('p.hint')].filter((p) => p.textContent === 'Every date here is optional \u2014 enter a date once it has happened.').length,
      name: !!card.querySelector('[data-key="milestone.advisorName"]'),
      tenure: card.querySelectorAll('[data-key^="milestone.advisorTtt."]').length,
      pill: row.querySelector('.pill').textContent.trim(),
      row: row.textContent,
      asksForTheName: !!document.querySelector('[data-key="report.nextsteps"] li[data-step="advisor.name"]'),
    };
  })())`).then(JSON.parse);
  const problems = [];
  const same = (what, got, want) => { if (JSON.stringify(got) !== JSON.stringify(want)) problems.push(`${what}: ${JSON.stringify(got)}`); };
  await s.open(baseUrl);
  const { milestones, ...rest } = exampleRecord('phd');
  await loadExampleRecord(s, 'phd', { ...rest, milestones });
  const phd = await read();
  same('Ph.D.', [phd.box, phd.dates, phd.hint, phd.name, phd.tenure, phd.pill, phd.asksForTheName], [false, 0, 0, true, 3, 'Met', false]);
  if (/since|\d{4}-\d{2}-\d{2}/.test(phd.row)) problems.push('the Ph.D. advisor card says a date: ' + phd.row);
  await s.shotElement('phd-milestones', '#milestones');
  await loadExampleRecord(s, 'phd', { ...rest, milestones: { advisorIdentified: milestones.advisorIdentified } });
  const dateOnly = await read();
  same('Ph.D., an older record with the date and no name', [dateOnly.box, dateOnly.pill, dateOnly.row.includes('No advisor entered yet'), dateOnly.asksForTheName], [false, 'Not met', true, true]);
  // The line about dates comes with the first date box: the exam's, here.
  await loadExampleRecord(s, 'phd', { ...rest, milestones: { ...milestones, candidacyPassed: '2026-10-01' } });
  const later = await read();
  same('Ph.D., with the exam dated', [later.box, later.dates > 0, later.hint], [false, true, 1]);
  await loadExampleRecord(s, 'mscse');
  const ms = await read();
  same('MSCSE', [ms.box, ms.dates > 0, ms.hint, /your first semester/.test(ms.note ?? ''), ms.pill], [true, true, 1, true, 'Met']);
  await s.shotElement('mscse-milestones', '#milestones');
  if (problems.length > 0) throw new Error('the advisor’s date is the MSCSE tab’s only: ' + problems.join('; '));
  console.log('  the advisor’s date: a box with its deadline on the MSCSE tab, none on the Ph.D. tab, where an older record’s date alone asks for the name');
  const DATE = '[data-key="milestone.advisorIdentified"]';
  const dateBefore = await s.evalJs(`document.querySelector('${DATE}').value`);
  const futureDate = `${new Date().getFullYear() + 2}-01-15`;
  const dateState = () => s.evalJs(`JSON.stringify((() => { const d = document.querySelector('${DATE}'); const line = document.getElementById('after-today-advisorIdentified'); return { max: d.getAttribute('max') ?? '', value: d.value, invalid: d.getAttribute('aria-invalid'), described: d.getAttribute('aria-describedby') ?? '', line: line ? line.textContent : null, stored: JSON.parse(localStorage.getItem('cse-degree-audit/v1/student') || '{}').milestones?.advisorIdentified ?? null }; })())`);
  await s.evalJs(`(() => { const d = document.querySelector('${DATE}'); d.value = '${futureDate}'; d.dispatchEvent(new Event('change')); })()`);
  await s.settle();
  const future = JSON.parse(await dateState());
  console.log('  advisor date after today:', JSON.stringify(future));
  if (!/^\d{4}-\d{2}-\d{2}$/.test(future.max) || future.max >= futureDate) throw new Error('outside simulation mode a milestone date box must stop at today: ' + JSON.stringify(future));
  if (future.value !== futureDate || future.stored !== futureDate) throw new Error('a date after today is still kept (DGS 2026-09-13): ' + JSON.stringify(future));
  if (future.invalid !== 'true' || !future.described.split(' ').includes('after-today-advisorIdentified') || !/^Advisor identified on \((?:CSE )?§2\.3\) is dated after today — the page counts it as done\. Enter it once it has happened, or use Simulate a future semester to plan it\.$/.test(future.line ?? '')) throw new Error('a date after today must get its line, tied to the box: ' + JSON.stringify(future));
  await s.shotElement('milestone-after-today', '#milestones');
  await s.evalJs(`(() => { const d = document.querySelector('${DATE}'); d.value = ${JSON.stringify(dateBefore)}; d.dispatchEvent(new Event('change')); })()`);
  await s.settle();
  const dated = JSON.parse(await dateState());
  if (dated.value !== dateBefore || dated.invalid !== null || dated.line !== null) throw new Error('the line goes with the date: ' + JSON.stringify(dated));
  console.log('  a milestone date after today: the box stops at today, the date is kept under an error-style line, gone once the date is back');
  await s.evalJs(`localStorage.clear()`);
  await s.open(baseUrl);
}

/** The MSCSE Grad Admin card's inactive reason names the ADGS (red-team
 * RT-144, 2026-12-10): a tooltip and a toast are outside the render root the
 * tab's DGS→ADGS rewrite covers, and this one said "transfer credit the DGS
 * approved for you". The example MSCSE record has nothing to process. */
async function checkMscseGradAdminReason(s, baseUrl) {
  await s.open(baseUrl);
  await loadExampleRecord(s, 'mscse');
  // One button per request since 2026-12-19: the credit transfer button's
  // reason is the one that names who recommends a transfer. The MSCSE has no
  // qualifier button, and its third is the master's candidacy application.
  const title = await s.evalJs(`(() => { const b = document.querySelector('[data-key="gradadmin.transfer"]'); return b?.getAttribute('aria-disabled') === 'true' ? (b.getAttribute('title') ?? '') : 'ACTIVE'; })()`);
  await s.evalJs(`document.querySelector('[data-key="gradadmin.transfer"]').click()`);
  await s.waitFor(`[...document.querySelectorAll('.toast-stack .toast')].some((t) => t.textContent.startsWith('No course is ready to transfer yet'))`);
  const toastText = await s.evalJs(`[...document.querySelectorAll('.toast-stack .toast')].map((t) => t.textContent).find((t) => t.startsWith('No course is ready to transfer yet')) ?? ''`);
  const standalone = (t) => /\bDGS\b(?! Handbook)/.test(t);
  if (!title.includes('once the ADGS has recommended a course') || standalone(title) || !toastText.includes('once the ADGS has recommended a course') || standalone(toastText)) throw new Error('the MSCSE Grad Admin card’s inactive reason names the ADGS in its tooltip and toast (RT-144): ' + JSON.stringify({ title, toastText }));
  const msButtons = JSON.parse(await s.evalJs(`JSON.stringify([...document.querySelectorAll('#grad-admin .ga-request')].map((b) => [b.dataset.request, b.querySelector('.btn')?.textContent ?? '']))`));
  if (JSON.stringify(msButtons) !== JSON.stringify([['transfer', 'Request credit transfer'], ['masters', 'Request the master’s candidacy application']])) throw new Error('the MSCSE tab’s Grad Admin card: credit transfer and the master’s candidacy application, no qualifier: ' + JSON.stringify(msButtons));
  console.log('  MSCSE: the Grad Admin card’s inactive reason names the ADGS, in its tooltip and its toast; two buttons, no qualifier');
  await s.evalJs(`localStorage.clear()`);
  await s.open(baseUrl);
}

/** The advisor summary names a course the review request holds (red-team
 * RT-185, 2026-12-10): an unlisted Notre Dame 50000-level course counts toward
 * nothing, so no requirement row lists it, and the summary — which took its
 * courses from the approvals row — said "Nothing is pending with the DGS"
 * beside the page's request for it. Invented record and course number. */
async function checkSummaryNamesReviewCourses(s, baseUrl) {
  const nd = (courseId, credits, grade, title) => ({ courseId, ...(title ? { title } : {}), credits, term: { season: 'fall', year: 2025 }, grade, origin: 'nd' });
  const record = { schemaVersion: 1, program: 'phd', entryTerm: { season: 'fall', year: 2025 }, bachelorsAwarded: { season: 'spring', year: 2025 }, priorMs: 'none', background: { bachelors: 'elsewhere', graduate: 'none' }, gpa: 3.7, milestones: { advisorIdentified: '2025-09-10', advisorName: 'Prof. Invented', advisorTtt: 'yes' }, attestations: { advisorApprovedPlan: true }, courses: [nd('CSE 60641', 3, 'A'), nd('CSE 60111', 3, 'A'), nd('CSE 63801', 1, 'S'), nd('CSE 59997', 3, 'A', 'Invented Bridge Course')] };
  await s.open(baseUrl);
  await loadExampleRecord(s, 'phd', record);
  const step = await s.evalJs(`[...document.querySelectorAll('.next-steps li')].map((li) => li.textContent).find((t) => /review request/.test(t)) ?? ''`);
  if (!step) throw new Error('the record’s unlisted 50000-level course is in the page’s review request (RT-185 setup)');
  await recordCopies(s);
  await s.evalJs(`document.querySelector('[data-key="save.summary"]').click()`);
  await s.waitFor(`document.querySelector('dialog.copy-check[open]')`);
  const { text } = await copiedMessage(s);
  await s.evalJs(`document.querySelector('dialog.copy-check').close()`);
  if (!text.includes('- Send the DGS the review request for CSE 59997.') || !text.includes('Enter CSE 59997 in the course rules') || /Nothing is pending with the DGS/.test(text)) throw new Error('the summary names the review request’s course for the student and the DGS (RT-185): ' + JSON.stringify({ step, send: text.split('\n').filter((l) => /review request|CSE 59997|Nothing is pending/.test(l)) }));
  console.log('  the advisor summary names the review request’s unlisted 50000-level course, and the DGS has it to do');
  await s.evalJs(`localStorage.clear()`);
  await s.open(baseUrl);
}

/** Whether the page takes the device for one with a touch screen and no mouse. */
const touchScreen = (s, on) => s.evalJs(`(() => { const real = (window.__matchMedia ??= window.matchMedia.bind(window)); window.matchMedia = (q) => (q === '(hover: none) and (pointer: coarse)' ? { matches: ${on}, media: q } : real(q)); })()`);

/** The box "already copied" of the copy window that stands open: the largest text there, in
 * sight as the window opens, with the keys to paste with — or, on a touch screen, how to paste
 * without keys (DGS 2026-12-27: "highlight … even bigger", "Ctrl + V in Windows or Command + V
 * in Mac"; then, in Korean: the same for the Grad Admin's windows). Throws where it is not. */
async function checkCopiedBox(s, touch, where) {
  const LEAD = '✓ The message has already been copied to your clipboard.You don’t need to copy anything yourself. Just open your email and paste it: ';
  const want = LEAD + (touch ? 'touch and hold in the new email, then tap “Paste”.' : 'Ctrl + V on Windows, Command + V on a Mac.');
  const box = JSON.parse(await s.evalJs(`JSON.stringify((() => {
    const d = document.querySelector('dialog.copy-check');
    const lead = d.querySelector('.copy-lead');
    const r = lead.getBoundingClientRect();
    const size = (q) => parseFloat(getComputedStyle(d.querySelector(q)).fontSize);
    return { text: lead.textContent, size: size('.copy-lead strong'), title: size('h2'), step: size('ol.copy-steps li'), seen: d.scrollTop === 0 && r.top >= 0 && r.bottom <= window.innerHeight };
  })())`));
  if (box.text !== want || box.size <= box.title || box.size < 1.4 * box.step || !box.seen) throw new Error(`${where}: “already copied” is the largest text of the window, in sight as it opens: ` + JSON.stringify(box));
  return box;
}

/** The window behind a copy button: who the message is for, its subject and what
 * to do next, never the message itself (DGS 2026-12-27: "don't show the HTML text
 * either. Don't let students check. Just let them open the mail app or go to their
 * email (e.g., on a browser) to paste the message") — inside the window at every
 * width, by day and by night. Both flavours are on the clipboard all the same.
 * Only where the browser refuses the clipboard does the message's plain text
 * stand there, selected: the student would have nothing to paste. The clipboard
 * and the kind of pointer are stand-ins, so every engine answers alike. */
async function checkCopyWindow(s, baseUrl) {
  const open = async () => {
    await s.evalJs(`document.querySelector('[data-key="save.copy"]').click()`);
    await s.waitFor(`document.querySelector('dialog.copy-check[open]')`);
    await s.settle(150);
    return JSON.parse(await s.evalJs(`JSON.stringify((() => {
      const d = document.querySelector('dialog.copy-check');
      const box = d.querySelector('textarea');
      const frame = d.querySelector('.consent-box').getBoundingClientRect();
      return {
        title: d.querySelector('h2').textContent, lead: d.querySelector('.copy-lead').textContent, step1: d.querySelector('ol.copy-steps li').textContent,
        shown: /Dear |As plain text|\\[MET\\]/.test(d.textContent) || d.querySelector('table, details') !== null,
        copied: { text: (window.__copied['text/plain'] ?? '').slice(0, 40), tables: ((window.__copied['text/html'] ?? '').match(/<table\\b/g) ?? []).length },
        box: box && { shown: box.getClientRects().length > 0, text: box.value.slice(0, 40), selected: box.selectionEnd - box.selectionStart === box.value.length },
        focus: document.activeElement?.dataset?.key ?? '',
        within: d.scrollWidth <= document.documentElement.clientWidth, left: frame.left, right: document.documentElement.clientWidth - frame.right, whole: frame.top >= 0 && frame.bottom <= window.innerHeight,
      };
    })())`));
  };
  const close = async () => {
    await s.evalJs(`document.querySelector('dialog.copy-check').close()`);
    await s.waitFor(`!document.querySelector('dialog.copy-check')`); // a click before it is gone is ignored (RT-154)
  };
  const STEP = 'Click “Open in my email app” and type your advisor’s email address in the To field, then paste the message there. Or open your email in a browser, paste the message into a new email, then add the subject above and your advisor’s email address.';
  const good = (d) => d.title === 'Summary for your advisor copied' && d.step1 === STEP && !d.shown && d.box === null && d.focus === 'copy.email' && d.copied.text.startsWith('Subject: Degree self-check') && d.copied.tables > 5 && d.within && d.left >= 0 && d.right >= 0;
  await s.setViewport({ width: 1200, height: 900 });
  await s.open(baseUrl);
  await loadExampleRecord(s, 'phd');
  await s.evalJs(clipboard(true));
  await touchScreen(s, false);
  const wide = await open();
  if (!good(wide) || !wide.whole) throw new Error('the copy window says what to do next and does not show the message: ' + JSON.stringify(wide));
  const box = await checkCopiedBox(s, false, 'the advisor’s window');
  await s.shot('copy-window');
  await close();
  await touchScreen(s, true);
  for (const [width, height] of [[390, 844], [360, 640], [320, 568]]) {
    await s.setViewport({ width, height, mobile: true });
    const phone = await open();
    if (!good(phone) || (width === 390 && !phone.whole)) throw new Error(`on a phone of ${width} px too: ` + JSON.stringify(phone));
    await checkCopiedBox(s, true, `the advisor’s window on a phone of ${width} px`);
    if (width === 390) await s.shot('copy-window-phone');
    await close();
  }
  await touchScreen(s, false);
  await s.setViewport({ width: 1200, height: 900 });
  await s.evalJs(`document.documentElement.dataset.theme = 'dark'`);
  const night = await open();
  if (!good(night) || !night.whole) throw new Error('at night too: ' + JSON.stringify(night));
  await checkCopiedBox(s, false, 'the advisor’s window at night');
  await s.shot('copy-window-dark');
  await close();
  await s.evalJs(`document.documentElement.dataset.theme = 'light'`);
  await s.evalJs(clipboard(false));
  const refused = await open();
  if (!refused.box?.shown || !refused.box.selected || !refused.box.text.startsWith('Subject: Degree self-check') || !/ — copy it yourself \(the clipboard was blocked\)$/.test(refused.title) || !/^The following message was NOT copied/.test(refused.lead)) throw new Error('with the clipboard refused the plain text stands there, selected: ' + JSON.stringify(refused));
  await s.shot('copy-window-refused');
  await close();
  console.log(`  the copy window says what to do next and does not show the message (day, night and phone; ${wide.copied.tables} tables on the clipboard), “already copied” at ${box.size} px over steps of ${box.step}; refused, the plain text, selected`);
  await s.evalJs(`localStorage.clear()`);
  await s.open(baseUrl);
}

/** A course numbered "constructor" (red-team RT-218, 2026-12-10): looked up
 * in a plain object, the number read an Object member as its specialization
 * group and every Ph.D. render threw. An MSCSE record holding such a course
 * loaded; choosing Ph.D. in the opening notice then froze it, and every later
 * visit showed only the crash card. Invented record. */
async function checkPrototypeNamedCourse(s, baseUrl) {
  const KEY = 'cse-degree-audit/v1/student';
  const record = exampleRecord('mscse');
  record.courses.push({ courseId: 'constructor', title: 'Invented Course', credits: 3, term: record.courses[0].term, grade: 'A', origin: 'nd' });
  await s.open(baseUrl);
  await s.evalJs(`sessionStorage.clear(); localStorage.clear(); localStorage.setItem('${KEY}', ${JSON.stringify(JSON.stringify(record))}); ${goOnWithout()}`); // a new visit, so the notice opens
  await s.send('Page.navigate', { url: baseUrl });
  await s.waitFor(`document.querySelector('.masthead h1') || document.querySelector('.load-card.failed')`, 60000);
  if (await s.evalJs(`!!document.querySelector('.load-card.failed')`)) {
    await s.evalJs(`document.querySelector('.load-card.failed button.use-saved').click()`);
    await s.waitFor(`document.querySelector('.masthead h1')`);
  }
  await s.waitFor(`document.querySelector('dialog.consent[open]')`);
  await s.evalJs(`(() => { const ack = document.querySelector('[data-key="consent.ack"]'); if (ack && !ack.checked) ack.click(); document.querySelector('[data-key="consent.program.phd"]').click(); })()`);
  await s.settle();
  if (await s.evalJs(`document.querySelector('.consent-overlay button.btn').hasAttribute('disabled')`)) {
    for (const k of ['consent.bachelors.elsewhere', 'consent.graduate.elsewhere', 'consent.elsewheredegree.both', 'consent.finished.yes']) await s.evalJs(`document.querySelector('[data-key="${k}"]')?.click()`);
  }
  await s.evalJs(`document.querySelector('.consent-overlay button.btn').click()`);
  await s.waitFor(`!document.querySelector('.consent-overlay')`, 10000);
  await s.settle();
  const shown = () => s.evalJs(`JSON.stringify({ program: JSON.parse(localStorage.getItem('${KEY}')).program, crash: document.body.textContent.includes('Something went wrong'), row: [...document.querySelectorAll('table.courses .cid')].some((e) => e.textContent === 'constructor') })`).then(JSON.parse);
  const first = await shown();
  if (first.program !== 'phd' || first.crash || !first.row) throw new Error('an MSCSE record with a course numbered “constructor” opens as a Ph.D. (RT-218): ' + JSON.stringify(first));
  await s.open(baseUrl);
  const again = await shown();
  if (again.program !== 'phd' || again.crash || !again.row) throw new Error('…and opens again at the next visit (RT-218): ' + JSON.stringify(again));
  console.log('  a course numbered “constructor”: the record opens as a Ph.D., now and at the next visit');
  await s.evalJs(`localStorage.clear()`);
  await s.open(baseUrl);
}

/** A saved probation-letter deadline must be a calendar date (red-team
 * RT-305, 2026-12-10): "2027-13-45" was kept, printed on the cards and
 * compared with today as text, while the date box stayed blank. Now it is
 * dropped and said, and shown back at its box, its folds open. Invented record. */
async function checkImpossibleProbationDate(s, baseUrl) {
  await s.open(baseUrl);
  await loadExampleRecord(s, 'phd', { ...exampleRecord('phd'), probationLetterDeadline: '2027-13-45' });
  const SAID = 'Deadline in your probation letter: \u201c2027-13-45\u201d in the file is not a date (YYYY-MM-DD), so it was not loaded \u2014 enter it again under Your standing.';
  const seen = JSON.parse(await s.evalJs(`JSON.stringify((() => {
    const box = document.querySelector('[data-key="standing.probation"]');
    const error = document.getElementById('standing-probation-error');
    return {
      invalid: box?.getAttribute('aria-invalid') ?? null,
      message: error && !error.classList.contains('hidden') ? error.textContent : '',
      open: [...document.querySelectorAll('[data-key="rare.special"], [data-key="rare.probation"]')].map((d) => d.open),
      onCards: [...document.querySelectorAll('#report')].some((r) => r.textContent.includes('2027-13-45')),
      stored: JSON.parse(localStorage.getItem('cse-degree-audit/v1/student')).probationLetterDeadline ?? null,
    };
  })())`));
  if (seen.invalid !== 'true' || seen.message !== SAID || seen.open.join() !== 'true,true' || seen.onCards || seen.stored !== null) throw new Error('an impossible probation deadline is dropped, said at its box with its folds open, and on no card (RT-305): ' + JSON.stringify(seen));
  console.log('  an impossible probation-letter deadline in a file: dropped, said at its box, on no card');
  await s.evalJs(`localStorage.clear()`);
  await s.open(baseUrl);
}

/** The course table never runs wider than its card, or its last column — the
 * Remove buttons — is out of sight behind a sideways scroll nothing announces
 * (design review 2026-12-22): on a tablet between two columns and one, with the
 * example and with a 4+1 student, whose rows hold the longest drop-downs.
 * Invented records. */
async function checkCourseTableFits(s, baseUrl) {
  const fourPlusOne = JSON.parse(readFileSync(new URL('../../tests/scenarios/phd-four-plus-one.json', import.meta.url), 'utf8')).student;
  const widths = [901, 920, 1024, 1140, 1400];
  await s.open(baseUrl);
  for (const [who, record] of [['the example', exampleRecord('phd')], ['a 4+1 student', fourPlusOne]]) {
    await s.setViewport({ width: 1400, height: 1900 });
    await loadExampleRecord(s, 'phd', record);
    for (const width of widths) {
      await s.setViewport({ width, height: 900, settleMs: 200 });
      const over = JSON.parse(await s.evalJs(`JSON.stringify([...document.querySelectorAll('#coursework .table-scroll')].map((t) => t.scrollWidth - t.clientWidth))`));
      if (over.length === 0 || over.some((px) => px > 0)) throw new Error(`the course table of ${who} runs past its card at ${width} px: ` + JSON.stringify(over));
    }
  }
  await s.setViewport({ width: 1400, height: 1900 });
  console.log(`  the course table fits its card at ${widths.join(', ')} px, a 4+1 student's drop-downs included`);
  await s.evalJs(`localStorage.clear()`);
  await s.open(baseUrl);
}

/** A year typed into a saved file cannot walk the Full-time terms list into
 * a freeze (red-team RT-168, 2026-12-10): an entry term of Fall -10000 listed
 * 14,055 semesters and took seconds (-100000 took minutes, then was saved).
 * The list stops a century back. Invented record. */
async function checkFarEarlyEntryYear(s, baseUrl) {
  await s.open(baseUrl);
  const started = Date.now();
  await loadExampleRecord(s, 'phd', { ...exampleRecord('phd'), entryTerm: { season: 'fall', year: -10000 } });
  const seconds = (Date.now() - started) / 1000;
  const rows = await s.evalJs(`document.querySelectorAll('.ft-terms [data-key^="standing.fullTime."], .ft-terms .ft-auto').length`);
  if (rows > 202) throw new Error(`the Full-time terms list must stop a century back (RT-168): ${rows} rows`);
  console.log(`  an entry year of -10000 lists ${rows} Full-time semesters (loaded in ${seconds.toFixed(1)} s)`);
  await s.evalJs(`localStorage.clear()`);
  await s.open(baseUrl);
}

/** The MSCSE tab's explanations use MSCSE examples (red-team RT-042,
 * 2026-12-10): the glossary's "Not started" and the probation hint named the
 * candidacy exam and the dissertation, which an M.S. student does not have.
 * "Not started" is gone since 2026-12-24 (DGS: what has not started is "not
 * met"); both tabs define "In progress" and "Not met". Invented records. */
async function checkMscseExamples(s, baseUrl) {
  const text = () => s.evalJs(`document.body.textContent`);
  await s.open(baseUrl);
  await loadExampleRecord(s, 'mscse');
  const ms = await text();
  const problems = [];
  const WORDS = ['something under way counts toward it, such as a course you are taking now', 'nothing under way counts toward it; a course registered for a later semester has not started. The row says what is needed.'];
  for (const w of WORDS) if (!ms.includes(w)) problems.push('the MSCSE glossary must define its word: ' + w);
  if (!ms.includes('(the five-year limit, say)')) problems.push('the MSCSE probation hint gives an MSCSE deadline');
  for (const phd of ['the dissertation after the candidacy exam', 'the candidacy exam by the end of next semester, say', 'after the Oral Candidacy Exam']) if (ms.includes(phd)) problems.push('the MSCSE tab names a Ph.D. stage: ' + phd);
  await loadExampleRecord(s, 'phd');
  const phdText = await text();
  if (phdText.includes('Not started') || ms.includes('Not started')) problems.push('“Not started” is “Not met” since 2026-12-24');
  for (const phd of [...WORDS, '(the candidacy exam by the end of next semester, say)']) if (!phdText.includes(phd)) problems.push('the Ph.D. tab keeps its example: ' + phd);
  // …and names no stage the page stopped checking as its example of one.
  for (const gone of ['such as the dissertation after the candidacy exam', 'such as the final thesis submission after the thesis defense']) if (phdText.includes(gone) || ms.includes(gone)) problems.push('an example names a row the page no longer has: ' + gone);
  if (problems.length > 0) throw new Error('each tab’s own examples (RT-042): ' + problems.join('; '));
  console.log('  the MSCSE glossary and probation hint give MSCSE examples; the Ph.D. tab keeps its own');
  await s.evalJs(`localStorage.clear()`);
  await s.open(baseUrl);
}

/** The all-met line under the dial names a request to the Grad Admin only
 * while one is ready (red-team RT-040, 2026-12-10): a finished MSCSE record
 * whose candidacy application is dated has nothing to send, and the line
 * said "send the processing request before you file" beside a card of 0
 * items. Without the date, the application's request is the one ready
 * (one request per errand since 2026-12-19). The record's project-report
 * date is one the page stopped reading that day: it changes nothing here.
 * Invented record. */
async function checkAllMetRequest(s, baseUrl) {
  const nd = (courseId, season, year, grade) => ({ courseId, credits: 3, term: { season, year }, grade, origin: 'nd' });
  const courses = [nd('CSE 60130', 'fall', 2025, 'A'), nd('CSE 60166', 'fall', 2025, 'A-'), nd('CSE 60171', 'fall', 2025, 'B+'), nd('CSE 60243', 'fall', 2025, 'A'), nd('CSE 60326', 'spring', 2026, 'A'), nd('CSE 60427', 'spring', 2026, 'B+'), nd('CSE 60431', 'spring', 2026, 'A-'), nd('CSE 60445', 'spring', 2026, 'A'), nd('CSE 68902', 'spring', 2026, 'S'), nd('CSE 68902', 'summer', 2026, 'S')];
  const record = (milestones) => ({ schemaVersion: 1, program: 'mscse', msOption: 'project', entryTerm: { season: 'fall', year: 2025 }, priorMs: 'none', bachelorsAwarded: { season: 'spring', year: 2025 }, background: { bachelors: 'elsewhere', graduate: 'none' }, gpa: 3.5, milestones: { advisorName: 'Prof. Invented', advisorTtt: 'yes', advisorIdentified: '2025-11-02', projectReportAccepted: '2026-08-05', ...milestones }, attestations: { advisorApprovedPlan: true }, courses });
  const seen = () => s.evalJs(`JSON.stringify({ headline: document.querySelector('.audit .scorehead .headline')?.textContent ?? null, subline: document.querySelector('.audit .scorehead .subline:not(.not-checked-line)')?.textContent ?? null, notChecked: document.querySelector('.audit .scorehead .not-checked-line')?.textContent ?? null })`).then(JSON.parse);
  await s.open(baseUrl);
  await loadExampleRecord(s, 'mscse', record({ msCandidacyApplied: '2026-05-20' }));
  const none = await seen();
  await loadExampleRecord(s, 'mscse', record({}));
  const one = await seen();
  await s.shotElement('all-met-application-open', '.audit .scorehead');
  await s.setViewport({ width: 390, height: 900, mobile: true });
  const phone = await s.evalJs(`(() => { for (const t of document.querySelectorAll('.toast-stack .toast')) t.remove(); return document.querySelector('.summary-mobile .headline')?.textContent ?? null; })()`);
  await s.shotElement('phone-all-met-application-open', '.summary-mobile');
  await s.setViewport({ width: 1400, height: 1900 });
  if (phone !== one.headline) throw new Error('the phone summary reuses the dial’s headline (RT-307): ' + JSON.stringify(phone));
  // No sentence about the courses beside the score (DGS 2026-12-28): this
  // record has courses, and the card holds its headline and two lines only —
  // in the report and in the phone's copy.
  const heads = JSON.parse(await s.evalJs(`JSON.stringify([...document.querySelectorAll('.scorehead')].map((h) => ({ lines: h.querySelectorAll('.subline').length, coursework: /Your coursework/.test(h.textContent) })))`));
  if (JSON.stringify(heads) !== JSON.stringify([{ lines: 2, coursework: false }, { lines: 2, coursework: false }])) throw new Error('the results card says nothing of the courses beside the score: ' + JSON.stringify(heads));
  console.log('  all met, nothing to process / the candidacy application to process:', JSON.stringify([none.subline, one.subline]));
  if (none.headline !== 'Every requirement this page checks is currently satisfied' || none.subline !== 'All automatic checks pass — the ADGS still confirms eligibility.') throw new Error('all met with nothing to process: no request named under the dial (RT-040): ' + JSON.stringify(none));
  // What "every requirement this page checks" leaves out is said under it
  // (DGS 2026-12-19: the steps after the coursework are dates the page shows
  // and does not check) — in both states.
  const NOT_CHECKED = 'The thesis or project report is not checked here — see “Dates to keep in mind”.';
  if (none.notChecked !== NOT_CHECKED || one.notChecked !== NOT_CHECKED) throw new Error('the all-met headline says what the page does not check: ' + JSON.stringify([none.notChecked, one.notChecked]));
  // The application is open in `one`: not counted, so the dial reads every
  // counted row met, and the headline and its line say so (red-team RT-307).
  if (one.headline !== 'All counted requirements are currently satisfied — the Application for Admission to Master’s Degree Candidacy is still open') throw new Error('only the master’s candidacy application open: the headline names it (RT-307): ' + JSON.stringify(one));
  if (one.subline !== 'Every counted check passes — the ADGS still confirms eligibility, and a request to the Grad Admin is ready: send it before you file.') throw new Error('all counted rows met with the candidacy application to request: the request is named (RT-040), every counted check (RT-307): ' + JSON.stringify(one));
  // …and it is the master's candidacy application's button that is active.
  const msReady = JSON.parse(await s.evalJs(`JSON.stringify({ chip: document.querySelector('#grad-admin .chip-note')?.textContent ?? '', masters: document.querySelector('[data-key="gradadmin.masters"]')?.getAttribute('aria-disabled') ?? 'active', transfer: document.querySelector('[data-key="gradadmin.transfer"]')?.getAttribute('aria-disabled') ?? 'active' })`));
  if (msReady.chip !== '1 request ready' || msReady.masters !== 'active' || msReady.transfer !== 'true') throw new Error('the open application makes its own button the one ready: ' + JSON.stringify(msReady));
  await s.evalJs(`localStorage.clear()`);
  await s.open(baseUrl);
}

/** A Ph.D. record with every checked requirement met (DGS 2026-12-19: the
 * steps after the coursework are dates the page shows and does not check):
 * the dial says so, the line under it says what it leaves out, and that line
 * names the exam in full — in the report's dial AND in its copy in the
 * summary a phone shows at the top of the page. One of the two is hidden at
 * any width, and the copy comes first in the document: counted in document
 * order, it took the full name, and the dial on a desktop screen read "the
 * OCE, candidacy and the dissertation are not checked here" (seen in Chrome,
 * 2026-12-19). So the reader's side is checked at both widths: the first
 * mention ON SCREEN gives the full name with its acronym. The record is the
 * invented one of the scenario "life-phd-finished"; its dates for the steps
 * the page stopped reading (a defense, a submission) change nothing. */
async function checkAllMetPhd(s, baseUrl) {
  const student = JSON.parse(readFileSync(new URL('../../tests/scenarios/life-phd-finished.json', import.meta.url), 'utf8')).student;
  await s.open(baseUrl);
  await loadExampleRecord(s, 'phd', student);
  const LINE = 'The research component, the Oral Candidacy Exam (OCE), candidacy and the dissertation are not checked here — see “Dates to keep in mind”.';
  const read = () => s.evalJs(`JSON.stringify((() => {
    const t = (sel) => document.querySelector(sel)?.textContent ?? null;
    // The first mention of the exam a reader meets: text that is laid out
    // (a hidden copy has no boxes), in document order, outside the glossary.
    let first = null;
    const w = document.createTreeWalker(document.querySelector('#app'), 4);
    for (let n = w.nextNode(); n && first === null; n = w.nextNode()) {
      const e = n.parentElement;
      if (!e || e.closest('details.glossary, .print-header, select, textarea, script, style') || e.getClientRects().length === 0) continue;
      const m = /Oral Candidacy Exam(?: \\(OCE\\))?|\\bOCE\\b/.exec(n.nodeValue);
      if (m) first = { said: m[0], where: e.closest('[id], section, .scorehead')?.id || e.className || e.tagName, text: n.nodeValue.slice(0, 90) };
    }
    const box = document.querySelector('[data-key="milestone.candidacyPassed"]');
    return {
      headline: t('.audit .scorehead .headline'),
      line: t('.audit .scorehead .not-checked-line'),
      copy: t('.summary-mobile .not-checked-line'),
      title: t('#req-phd-candidacy .req-title'),
      box: (box?.labels?.[0] ?? box?.closest('label'))?.textContent ?? null,
      first,
    };
  })())`).then(JSON.parse);
  const wide = await read();
  await s.shotElement('all-met-phd', '.audit .scorehead');
  await s.setViewport({ width: 390, height: 900, mobile: true });
  await s.evalJs(`for (const t of document.querySelectorAll('.toast-stack .toast')) t.remove()`);
  const phone = await read();
  await s.shotElement('phone-all-met-phd', '.summary-mobile');
  await s.setViewport({ width: 1400, height: 1900 });
  console.log('  all met, Ph.D.:', JSON.stringify({ headline: wide.headline, line: wide.line, title: wide.title, box: wide.box, firstOnScreen: wide.first, firstOnAPhone: phone.first }));
  if (wide.headline !== 'Every requirement this page checks is currently satisfied') throw new Error('the finished Ph.D. record must read every checked requirement met (it is read with the live course rules — has a course of the record changed in the sheet?): ' + JSON.stringify(wide.headline));
  if (wide.line !== LINE || wide.copy !== LINE) throw new Error('the line under the dial says what the page does not check, the exam named in full, in the dial and in its phone copy: ' + JSON.stringify([wide.line, wide.copy]));
  if (wide.title !== 'Oral Candidacy Exam (OCE)') throw new Error('the exam’s date line is titled in full: ' + JSON.stringify(wide.title));
  for (const [width, got] of [['a wide screen', wide], ['a phone', phone]]) {
    if (got.first?.said !== 'Oral Candidacy Exam (OCE)') throw new Error(`on ${width} the first mention of the exam on screen gives its name and its acronym: ` + JSON.stringify(got.first));
  }
  await s.evalJs(`localStorage.clear()`);
  await s.open(baseUrl);
}

/** All three requests to the Grad Admin ready at once, each button opening its
 * own email (DGS 2026-12-19: "separate them into several buttons"). The record
 * is the invented one of the scenario "phd-along-the-way-noncse-transfers":
 * three courses from an earlier program recommended for transfer, the
 * qualifier complete, and the MSCSE along the way asked for after the OCE.
 * The page is served that scenario's test rules (the fixture sheet plus its
 * three invented transferable courses) and its day (serveSheetTabs). Chrome only. */
async function checkThreeGradAdminRequests(s, baseUrl) {
  if (typeof s.serveSheetTabs !== 'function' || typeof s.pageDate !== 'function') return;
  const scenario = JSON.parse(readFileSync(new URL('../../tests/scenarios/phd-along-the-way-noncse-transfers.json', import.meta.url), 'utf8'));
  const urls = JSON.parse(readFileSync(new URL('../../data/sheet-urls.json', import.meta.url), 'utf8'));
  const gidOf = (tab) => /gid=([0-9]+)/.exec(urls[tab] ?? '')?.[1];
  const tabs = applyPatch(fixtureCsvTexts(), scenario.rules.patch);
  const byGid = Object.fromEntries(Object.entries(tabs).filter(([tab]) => gidOf(tab)).map(([tab, csv]) => [gidOf(tab), csv]));
  if (Object.keys(byGid).length !== SHEET_TABS.length) throw new Error('every tab of the test rules must have a published gid: ' + Object.keys(byGid).join(', '));
  const restore = await s.serveSheetTabs(byGid, `${scenario.today}T17:00:00Z`);
  try {
    await s.evalJs(`localStorage.clear()`);
    await s.open(baseUrl);
    await loadExampleRecord(s, 'phd', scenario.student);
    await s.waitFor(`document.querySelector('[data-key="gradadmin.masters"]') && !document.querySelector('.grad-admin-request [aria-disabled="true"]')`);
    const card = JSON.parse(await s.evalJs(`JSON.stringify((() => { const c = document.querySelector('.grad-admin-request'); return { chip: c.querySelector('.chip-note')?.textContent ?? '', blocks: [...c.querySelectorAll('.ga-request')].map((b) => { const btn = b.querySelector('.btn'); return { kind: b.dataset.request, ready: b.classList.contains('is-ready'), heading: b.querySelector('h3')?.textContent ?? '', label: btn?.textContent ?? '', inactive: btn?.getAttribute('aria-disabled'), lines: [...b.querySelectorAll('.review-line')].map((l) => l.textContent), next: b.querySelector('.ga-next')?.textContent ?? '' }; }) }; })())`));
    console.log('  three requests ready (the test rules, on ' + scenario.today + '):', JSON.stringify({ chip: card.chip, blocks: card.blocks.map((b) => [b.kind, b.label, b.lines.length + ' line(s)']) }));
    const WANT = [['transfer', 'Credit transfer', 'Request credit transfer'], ['qualifier', 'Qualifier completion', 'Request recording of qualifier requirement completion'], ['masters', 'MSCSE along the way', 'Request the MSCSE along the way']];
    if (card.chip !== '3 requests ready' || JSON.stringify(card.blocks.map((b) => [b.kind, b.heading, b.label])) !== JSON.stringify(WANT) || card.blocks.some((b) => !b.ready || b.inactive === 'true' || !b.next.startsWith('What happens next: '))) throw new Error('three errands on the record: three active buttons, each saying what happens next: ' + JSON.stringify(card));
    const [transfer, , masters] = card.blocks;
    if (transfer.lines.length !== 3 || transfer.lines.some((l) => !/^INFO \d{4} \(Northeastern University\) — transfer 3 credits, recommended by the DGS in the course rules, to be submitted to the Graduate School \((?:CSE )?§5\.2\)$/.test(l))) throw new Error('the credit transfer block lists its three courses: ' + JSON.stringify(transfer.lines));
    if (masters.lines.length !== 2 || !masters.lines[0].startsWith('MSCSE along the way — ') || !masters.lines[1].startsWith('Application for Admission to Master’s Degree Candidacy')) throw new Error('the MSCSE along the way block lists the award and its application: ' + JSON.stringify(masters.lines));
    await s.shotElement('grad-admin-card-three-ready', '.grad-admin-request');
    // …and on a phone the three blocks stack, each button inside the screen
    // (the qualifier's label is the long one).
    await s.setViewport({ width: 390, height: 900, mobile: true });
    const phone = JSON.parse(await s.evalJs(`JSON.stringify((() => { for (const t of document.querySelectorAll('.toast-stack .toast')) t.remove(); const c = document.querySelector('.grad-admin-request'); return { screen: window.innerWidth, page: document.documentElement.scrollWidth, card: Math.round(c.getBoundingClientRect().width), buttons: [...c.querySelectorAll('.ga-request .btn')].map((b) => { const r = b.getBoundingClientRect(); return [Math.round(r.left), Math.round(r.right)]; }) }; })())`));
    await s.shotElement('phone-grad-admin-three-ready', '.grad-admin-request');
    await s.setViewport({ width: 1400, height: 1900 });
    if (phone.page > phone.screen || phone.card < 250 || phone.buttons.length !== 3 || phone.buttons.some(([left, right]) => left < 0 || right > phone.screen)) throw new Error('on a phone the Grad Admin card and its three buttons fit the screen: ' + JSON.stringify(phone));
    // Each button: its own dialog, its own email, nothing of the other two.
    const ATTACH = 'Attach ALL your transcripts as PDFs — your current Notre Dame transcript and every earlier one, undergraduate and graduate — even if you have sent them before: the Grad Admin and the DGS review this request against them.';
    const OFFICIAL = 'The official transcript is separate: each university’s registrar must send it directly to the Graduate School, which cannot officially approve anything without it.';
    const DIALOGS = {
      transfer: { title: 'Credit transfer request', subject: 'Credit transfer request (degree self-check) — Ph.D., entered Fall 2025', mail: 'Credit%20transfer%20request', steps: 5, has: [/\nI am asking you to start the transfer of 9 credits from the courses listed below to my Notre Dame record, so that they count toward my Ph\.D\.\n/, /\nTRANSFER CREDIT TO SUBMIT TO THE GRADUATE SCHOOL — RECOMMENDED BY THE DGS IN THE COURSE RULES\n/], not: /qualifying examination|along the way|Master’s Degree Candidacy|COURSES THAT COMPLETE/ },
      qualifier: { title: 'Qualifier completion request', subject: 'Qualifier completion to record (degree self-check) — Ph.D., entered Fall 2025', mail: 'Qualifier%20completion%20to%20record', steps: 4, has: [/\nI am asking you to record that I have completed the course components of the Ph\.D\. qualifying examination\.\n/, /\nCOURSES THAT COMPLETE THE QUALIFIER’S COURSE COMPONENTS\n/], not: /Transfer of Credits|TRANSFER CREDIT|along the way|Master’s Degree Candidacy/ },
      masters: { title: 'MSCSE along the way request', subject: 'MSCSE along the way (degree self-check) — Ph.D., entered Fall 2025', mail: 'MSCSE%20along%20the%20way', steps: 4, has: [/\nI would like to receive the MSCSE that Ph\.D\. students can be awarded along the way, and I am asking you to start my Application for Admission to Master’s Degree Candidacy and process the award\.\n/, /\n\[MET\] MSCSE awarded along the way\n    Evidence: [^\n]+\n    The degree self-check is the DGS’s review of this award\.\n/], not: /Transfer of Credits|TRANSFER CREDIT|qualifying examination|COURSES THAT COMPLETE/ },
    };
    for (const [kind, want] of Object.entries(DIALOGS)) {
      await recordCopies(s);
      await s.evalJs(`document.querySelector('[data-key="gradadmin.${kind}"]').click()`);
      await s.waitFor(`document.querySelector('dialog.copy-check[open]')`);
      const dlg = JSON.parse(await s.evalJs(`JSON.stringify((() => { const d = document.querySelector('dialog.copy-check'); return { title: d.querySelector('h2').textContent, to: [...d.querySelectorAll('.copy-to')].map((e) => e.textContent), subject: d.querySelector('.copy-subject').textContent, steps: [...d.querySelectorAll('ol.copy-steps li')].map((li) => ({ must: li.classList.contains('copy-must'), text: li.textContent })), mail: d.querySelector('[data-key="copy.email"]')?.getAttribute('href') ?? '' }; })())`));
      const copied = await copiedMessage(s);
      dlg.text = copied.text;
      const problems = [];
      // No list of what to do in any of the three (DGS 2026-12-28: "Grad Admin knows what to do anyway").
      if (/action requested|^\d+\. /im.test(copied.text) || /action requested|<ol/i.test(copied.html)) problems.push('a list of actions in the email');
      if (!dlg.title.startsWith(want.title + ' ')) problems.push('title ' + JSON.stringify(dlg.title));
      if (dlg.subject !== 'Subject: ' + want.subject) problems.push('subject ' + JSON.stringify(dlg.subject));
      if (!dlg.to[0]?.startsWith('To: Graduate Program Administrator') || !dlg.to[1]?.startsWith('Cc: Director of Graduate Studies')) problems.push('to and cc ' + JSON.stringify(dlg.to));
      if (!new RegExp(`^mailto:[^?]+\\?cc=[^&]+&subject=${want.mail}`).test(dlg.mail)) problems.push('the email-app link ' + dlg.mail.slice(0, 120));
      // The ONE marked step, all transcripts, in every dialog (DGS 2026-12-19);
      // only the credit transfer adds the official transcript's own route.
      if (dlg.steps.length !== want.steps || dlg.steps.filter((t) => t.must).length !== 1 || !dlg.steps[2].must || dlg.steps[2].text !== ATTACH) problems.push('steps ' + JSON.stringify(dlg.steps.map((t) => (t.must ? '*' : '') + t.text.slice(0, 50))));
      if ((kind === 'transfer') !== dlg.steps.some((t) => t.text === OFFICIAL)) problems.push('the official-transcript step belongs to the credit transfer only');
      for (const re of want.has) if (!re.test(dlg.text)) problems.push('missing ' + re.source.slice(0, 70));
      const other = want.not.exec(dlg.text);
      if (other) problems.push('another errand in it: ' + other[0]);
      if (/§/.test(dlg.text) || /\baudit/i.test(dlg.text) || /Doctoral Candidacy/.test(dlg.text)) problems.push('a section sign, the word audit or the doctoral candidacy application');
      if (!/\nAttached: all my transcripts \(PDF\)[.;]/.test(dlg.text)) problems.push('the transcripts line of the email');
      // The reminder to the student, first (DGS 2026-12-27).
      if (!dlg.text.startsWith('[BEFORE YOU SEND: attach ALL your transcripts as PDFs — previous undergraduate, previous graduate, and current Notre Dame — even if you have sent them before. Then delete this line.]\n\nSubject: ' + want.subject + '\n')) problems.push('the reminder to attach every transcript opens the message: ' + JSON.stringify(dlg.text.slice(0, 120)));
      if (problems.length) throw new Error(`the ${kind} request’s own dialog and email: ` + problems.join('; '));
      if (kind !== 'qualifier') await s.shot(`grad-admin-dialog-${kind}`);
      await s.evalJs(`document.querySelector('[data-key="copy.ok"]').click()`);
      await s.waitFor(`!document.querySelector('dialog.copy-check')`);
      if ((await s.evalJs(`document.activeElement?.dataset?.key ?? ''`)) !== `gradadmin.${kind}`) throw new Error(`focus must return to the ${kind} request’s own button after OK`);
    }
    console.log('  each of the three buttons opens its own dialog and email: one marked transcripts step in each, the official-transcript step in the credit transfer’s only, nothing of another errand');
    // The same box in each (DGS 2026-12-27), on a computer and on a phone.
    await s.evalJs(clipboard(true));
    for (const [width, height, touch] of [[1200, 900, false], [390, 844, true]]) {
      await s.setViewport({ width, height, mobile: touch });
      await touchScreen(s, touch);
      for (const kind of Object.keys(DIALOGS)) {
        await s.evalJs(`document.querySelector('[data-key="gradadmin.${kind}"]').click()`);
        await s.waitFor(`document.querySelector('dialog.copy-check[open]')`);
        await checkCopiedBox(s, touch, `the ${kind} request’s window at ${width} px`);
        await s.shot(`grad-admin-window-${kind}${touch ? '-phone' : ''}`);
        await s.evalJs(`document.querySelector('[data-key="copy.ok"]').click()`);
        await s.waitFor(`!document.querySelector('dialog.copy-check')`);
      }
    }
    await touchScreen(s, false);
    await s.setViewport({ width: 1400, height: 1900 });
    console.log('  “already copied” is the largest text of the credit transfer’s, the qualifier’s and the MSCSE’s windows, on a computer and on a phone');
  } finally {
    await restore();
  }
  await s.evalJs(`localStorage.clear()`);
  await s.open(baseUrl);
}

/** The credit transfer request waits for the first semester (DGS 2026-12-20:
 * "Credit transfer can be requested after the student finish the first
 * semester. Do not enable the credit transfer request button until then.").
 * An invented Ph.D. record that entered in Fall 2026 with the three
 * Northeastern courses the scenario "phd-along-the-way-noncse-transfers"
 * recommends for transfer, on that scenario's test rules: on 2026-12-20 the
 * button is inactive and says why and when it opens, the courses are listed,
 * the chip counts nothing and Next steps waits; from 2027-01-01 the button is
 * active. The day and the rules are served as in checkThreeGradAdminRequests.
 * Chrome only. */
async function checkTransferWaitsForFirstSemester(s, baseUrl) {
  if (typeof s.serveSheetTabs !== 'function' || typeof s.pageDate !== 'function') return;
  const scenario = JSON.parse(readFileSync(new URL('../../tests/scenarios/phd-along-the-way-noncse-transfers.json', import.meta.url), 'utf8'));
  const urls = JSON.parse(readFileSync(new URL('../../data/sheet-urls.json', import.meta.url), 'utf8'));
  const gidOf = (tab) => /gid=([0-9]+)/.exec(urls[tab] ?? '')?.[1];
  const tabs = applyPatch(fixtureCsvTexts(), scenario.rules.patch);
  const byGid = Object.fromEntries(Object.entries(tabs).filter(([tab]) => gidOf(tab)).map(([tab, csv]) => [gidOf(tab), csv]));
  if (Object.keys(byGid).length !== SHEET_TABS.length) throw new Error('every tab of the test rules must have a published gid: ' + Object.keys(byGid).join(', '));
  let restore;
  const record = {
    schemaVersion: 1,
    program: 'phd',
    entryTerm: { season: 'fall', year: 2026 },
    priorMs: 'completed',
    bachelorsAwarded: { season: 'spring', year: 2023 },
    background: { bachelors: 'elsewhere', graduate: 'elsewhere', samePlace: false, finished: true },
    milestones: {},
    attestations: {},
    courses: scenario.student.courses.filter((c) => c.origin === 'transfer'),
  };
  if (record.courses.length !== 3) throw new Error('the scenario’s three Northeastern courses: ' + JSON.stringify(record.courses.map((c) => c.courseId)));
  const readCard = `JSON.stringify((() => { const c = document.querySelector('.grad-admin-request'); const b = c.querySelector('.ga-request[data-request="transfer"]'); const btn = b.querySelector('.btn'); return { chip: c.querySelector('.chip-note')?.textContent ?? '', ready: b.classList.contains('is-ready'), inactive: btn?.getAttribute('aria-disabled'), title: btn?.getAttribute('title') ?? '', idle: b.querySelector('.ga-idle')?.textContent ?? '', next: b.querySelector('.ga-next')?.textContent ?? '', lines: [...b.querySelectorAll('.review-line')].map((l) => l.textContent), step: [...document.querySelectorAll('.next-steps li')].map((li) => li.textContent).find((t) => t.includes('credit transfer request')) ?? '' }; })())`;
  restore = await s.serveSheetTabs(byGid, '2026-12-20T17:00:00Z');
  try {
    await s.evalJs(`localStorage.clear()`);
    await s.open(baseUrl);
    await loadExampleRecord(s, 'phd', record);
    await s.waitFor(`document.querySelector('[data-key="gradadmin.transfer"]')`);
    const held = JSON.parse(await s.evalJs(readCard));
    console.log('  the first semester not over (2026-12-20):', JSON.stringify({ ...held, lines: held.lines.length + ' line(s)' }));
    const WAIT = 'Not yet — the Graduate School considers a credit transfer request only after you have completed your first semester in the program (Fall 2026). This becomes active by January 1, 2027.';
    if (held.ready || held.inactive !== 'true' || held.idle !== WAIT || held.title !== WAIT || held.next !== '') throw new Error('in the first semester the credit transfer button is inactive and says when it opens (DGS 2026-12-20): ' + JSON.stringify(held));
    if (held.lines.length !== 3 || held.lines.some((l) => !/^INFO \d{4} \(Northeastern University\) — transfer 3 credits, recommended by the DGS in the course rules, to be submitted to the Graduate School \((?:CSE )?§5\.2\)$/.test(l))) throw new Error('the courses it will submit are listed under the inactive button: ' + JSON.stringify(held.lines));
    if (held.chip !== 'nothing to request yet') throw new Error('the chip counts no request while the credit transfer waits: ' + JSON.stringify(held.chip));
    if (!held.step.startsWith('Send the credit transfer request (3 courses) once your first semester is complete — the Graduate School considers a transfer request only then')) throw new Error('Next steps keeps the waiting step: ' + JSON.stringify(held.step));
    // A click explains, and opens nothing.
    await s.evalJs(`document.querySelector('[data-key="gradadmin.transfer"]').click()`);
    await s.waitFor(`[...document.querySelectorAll('.toast-stack .toast')].some((t) => t.textContent.startsWith('Not yet — '))`);
    if (await s.evalJs(`!!document.querySelector('dialog.copy-check[open]')`)) throw new Error('the inactive credit transfer button must open no email');
    await s.evalJs(`for (const t of document.querySelectorAll('.toast-stack .toast')) t.remove()`);
    await s.shotElement('grad-admin-card-first-semester', '.grad-admin-request');
    // From the day after Fall 2026 ends, as the engine dates it (December 31).
    await restore();
    restore = await s.serveSheetTabs(byGid, '2027-01-01T17:00:00Z');
    await s.open(baseUrl);
    await s.waitFor(`document.querySelector('[data-key="gradadmin.transfer"]') && document.querySelector('[data-key="gradadmin.transfer"]').getAttribute('aria-disabled') !== 'true'`);
    const open = JSON.parse(await s.evalJs(readCard));
    console.log('  the day after (2027-01-01):', JSON.stringify({ ...open, lines: open.lines.length + ' line(s)' }));
    if (!open.ready || open.inactive !== null || open.idle !== '' || !open.next.startsWith('What happens next: the Grad Admin submits the Transfer of Credits request') || open.chip !== '1 request ready' || !open.step.startsWith('Send the credit transfer request (3 courses) — the Grad Admin submits it to the Graduate School')) throw new Error('from the day after the first semester the credit transfer button is active: ' + JSON.stringify(open));
    console.log('  the credit transfer button waits for the first semester, says when it opens, and opens then');
  } finally {
    await restore();
  }
  await s.evalJs(`localStorage.clear()`);
  await s.open(baseUrl);
}

/** The self-check's current semester is the course pages' (DGS 2026-12-26), and stands
 * beside its title as theirs does. In every browser: the two pages name the same one now,
 * unless the list is on a semester still to come. In Chrome, with a sheet and a day of its
 * own (the Fetch domain): the sheet on Spring 2027 on December 26 — the page counts from it:
 * the fall's courses are asked for their grades and the spring's are in progress — while what it prints and the
 * file it saves keep the day; the same sheet on December 10, when Fall 2026 is not over; and
 * a sheet nobody has moved on, in February. Then simulation mode, and the page in a frame. */
async function checkCurrentSemester(s, baseUrl) {
  const page = (file) => new URL(file, baseUrl).href;
  const LINE = `[...document.querySelectorAll('.semester-line')].filter((e) => e.getBoundingClientRect().width > 100).map((e) => e.textContent).join(' | ')`;
  const both = async () => {
    await s.open(page('courses.html?view=all'), '.all-courses table.course-rules');
    const list = await s.evalJs(LINE);
    await s.open(baseUrl);
    return { list, app: await s.evalJs(LINE) };
  };
  const now = await both();
  if (!/^Current semester: (Spring|Summer|Fall) \d{4}$/.test(now.app)) throw new Error('the self-check must name its semester beside the title, once: ' + JSON.stringify(now));
  if (now.app !== now.list && !/^Coming semester: /.test(now.list)) throw new Error('the self-check’s current semester must be the course pages’: ' + JSON.stringify(now));
  const beside = JSON.parse(await s.evalJs(`JSON.stringify((() => { const box = (q) => { const r = document.querySelector(q).getBoundingClientRect(); return { top: r.top, bottom: r.bottom, left: r.left, right: r.right }; }; return { title: box('.masthead h1'), line: box('.masthead .semester-line'), width: innerWidth }; })())`));
  if (beside.width >= 1240 && !(beside.line.left > beside.title.right && beside.line.top < beside.title.bottom && beside.line.bottom > beside.title.top)) throw new Error('on a computer the semester stands beside the title: ' + JSON.stringify(beside));
  console.log(`  current semester: “${now.app}” beside the self-check’s title, “${now.list}” on the course list`);
  if (typeof s.serveSheetTabs !== 'function') return;

  const urls = JSON.parse(readFileSync(new URL('../../data/sheet-urls.json', import.meta.url), 'utf8'));
  const gidOf = (tab) => /gid=([0-9]+)/.exec(urls[tab] ?? '')?.[1];
  // The test rules, with every course the sheet marks as running dated the semester.
  const sheetOn = (semester) => {
    const tabs = { ...fixtureCsvTexts() };
    for (const tab of ['courses', 'noncse']) {
      const [head, ...rows] = parseCsv(tabs[tab]);
      const [NOW, LAST] = [head.indexOf('offered_now'), head.indexOf('last_offered')];
      if (NOW < 0 || LAST < 0) throw new Error(`the ${tab} tab of the test rules has no offered_now or last_offered`);
      for (const r of rows) if (r[NOW] === 'yes') r[LAST] = semester;
      tabs[tab] = serializeCsv([head, ...rows]);
    }
    return Object.fromEntries(Object.entries(tabs).filter(([tab]) => gidOf(tab)).map(([tab, csv]) => [gidOf(tab), csv]));
  };
  const fall = { season: 'fall', year: 2026 };
  const spring = { season: 'spring', year: 2027 };
  const nd = (courseId, credits, term) => ({ courseId, credits, term, grade: 'IP', origin: 'nd' });
  const record = {
    schemaVersion: 1,
    program: 'phd',
    entryTerm: fall,
    bachelorsAwarded: { season: 'spring', year: 2026 },
    priorMs: 'none',
    background: { bachelors: 'elsewhere', graduate: 'none' },
    milestones: { advisorIdentified: '2026-09-10', advisorName: 'Prof. Example', advisorTtt: 'yes' },
    attestations: {},
    courses: [nd('CSE 60641', 3, fall), nd('CSE 63801', 1, fall), nd('CSE 60111', 3, spring)],
  };
  // Hand the page a saved file and read back what one click makes: the record's file.
  const savedFile = `(async () => {
    let blob;
    const files = [];
    const click = HTMLAnchorElement.prototype.click;
    const make = URL.createObjectURL;
    HTMLAnchorElement.prototype.click = function () { if (this.download) { files.push(this.download); return; } return click.call(this); };
    URL.createObjectURL = function (b) { blob = b; return make.call(URL, b); };
    try {
      document.querySelector('[data-key="save.file"]').click();
      const file = blob ? JSON.parse(await blob.text()) : null;
      return JSON.stringify({ name: files.join(), counted: file?.stamp?.auditDate ?? '' });
    } finally {
      HTMLAnchorElement.prototype.click = click;
      URL.createObjectURL = make;
    }
  })()`;
  const read = `JSON.stringify({
    chip: (document.body.textContent.match(/current semester: (Spring|Summer|Fall) \\d{4}/) ?? [''])[0],
    ended: [...document.querySelectorAll('.warnings .warning-line')].map((e) => e.textContent.replace(/^⚠ /, '')).filter((l) => /has ended and/.test(l)),
    algorithms: ((r) => (r ? r.querySelector('.pill').textContent + (/Registered for Spring 2027: CSE 60111/.test(r.textContent) ? ', registered' : '') : 'no such row'))(document.getElementById('req-phd-qualifier-core-algorithms')),
    form: ['season', 'year'].map((k) => { const e = document.querySelector('[data-key="course.new.' + k + '"]'); return e.selectedOptions ? e.selectedOptions[0].textContent : e.value; }).join(' '),
    printed: document.querySelector('.print-header')?.textContent.match(/printed on (\\d{4}-\\d{2}-\\d{2})/)?.[1] ?? '',
  })`;
  const on = async (semester, day, want) => {
    const restore = await s.serveSheetTabs(sheetOn(semester), `${day}T17:00:00Z`);
    try {
      await s.evalJs(`localStorage.clear()`);
      const lines = await both();
      if (JSON.stringify(lines) !== JSON.stringify({ list: want.list, app: want.app })) throw new Error(`the sheet on ${semester}, ${day}: ` + JSON.stringify({ got: lines, want }));
      await loadExampleRecord(s, 'phd', record);
      const got = { ...JSON.parse(await s.evalJs(read)), saved: JSON.parse(await s.evalJs(savedFile)) };
      if (got.chip !== want.app.replace('Current', 'current')) throw new Error(`${day}: the Your standing chip names the same semester: ` + JSON.stringify(got));
      if (got.form !== want.app.replace('Current semester: ', '')) throw new Error(`${day}: Add a course starts on the current semester: ` + JSON.stringify(got));
      if ((got.ended.length > 0) !== want.fallOver || (want.fallOver && !got.ended[0].startsWith('Fall 2026 has ended and CSE 60641, CSE 63801 still read In progress'))) throw new Error(`${day}: Fall 2026 is ${want.fallOver ? '' : 'not '}over on the page: ` + JSON.stringify(got));
      if (want.fallOver ? !/^In progress\b/.test(got.algorithms) || /registered/.test(got.algorithms) : !/^Not met\b.*, registered$/.test(got.algorithms)) throw new Error(`${day}: a Spring 2027 course is ${want.fallOver ? 'in progress' : 'registered for, and nothing is under way'}: ` + JSON.stringify(got));
      if (got.printed !== day || got.saved.name !== `cse-degree-audit-phd-${day}.json` || got.saved.counted !== want.counted) throw new Error(`${day}: what the page prints and names a file with is the day, whatever it counts from: ` + JSON.stringify(got));
      await want.more?.();
    } finally {
      await restore();
    }
  };
  await on('Spring 2027', '2026-12-26', {
    list: 'Current semester: Spring 2027',
    app: 'Current semester: Spring 2027',
    fallOver: true,
    counted: '2027-01-01',
    more: async () => {
      await s.shot('current-semester-app');
      await s.evalJs(`document.querySelector('[data-key="tools.simulate"]').click()`);
      await s.waitFor(`document.querySelector('.simulation-banner')`);
      const simulated = await s.evalJs(LINE);
      if (simulated !== 'Simulated current semester: Fall 2027') throw new Error('a simulation starts at the semester after the current one, and the line says it is simulated: ' + JSON.stringify(simulated));
      await s.shot('current-semester-simulated');
      await s.evalJs(`document.querySelector('[data-key="simulation.exit"]').click()`);
      await s.waitFor(`document.querySelector('dialog.confirm-check[open] [data-key="confirm.yes"]')`);
      await s.evalJs(`document.querySelector('[data-key="confirm.yes"]').click()`);
      await s.waitFor(`!document.querySelector('.simulation-banner')`);
      if ((await s.evalJs(LINE)) !== 'Current semester: Spring 2027') throw new Error('leaving the simulation brings the page’s own semester back');
      await s.open(page('?embed=1'));
      const framed = JSON.parse(await s.evalJs(`JSON.stringify({ lines: ${LINE}, first: document.querySelector('main')?.firstElementChild?.className ?? '' })`));
      if (framed.lines !== 'Current semester: Spring 2027') throw new Error('in a frame, which has no title, the line stands above the page, once: ' + JSON.stringify(framed));
      await s.shot('current-semester-framed');
      console.log('  December 26, the sheet on Spring 2027: ' + JSON.stringify({ simulated, framed }));
    },
  });
  await on('Spring 2027', '2026-12-10', { list: 'Coming semester: Spring 2027', app: 'Current semester: Fall 2026', fallOver: false, counted: '2026-12-10' });
  await on('Fall 2026', '2027-02-15', { list: 'Current semester: Spring 2027', app: 'Current semester: Spring 2027', fallOver: true, counted: '2027-02-15' });
  console.log('  the self-check’s semester follows the course list: the sheet’s from December 20, the calendar’s before it and once it has passed the sheet; printed dates and file names keep the day');
  await s.evalJs(`localStorage.clear()`);
  await s.open(baseUrl);
}

/** The opening notice once a visit (DGS 2026-12-22: “in the same visit, ask only
 * once”): not at the way to the course rules and back by the tabs, nor at a reload;
 * again after Reset, in a new visit (a tab's own storage gone) and on another day.
 * A page reopened in simulation mode does not repeat its note within the visit. */
async function checkNoticeOncePerVisit(s, baseUrl) {
  const NOTICE = 'cse-degree-audit/v1/notice-seen';
  const loaded = async () => {
    await s.waitFor(`!window.__leaving && (document.querySelector('.masthead h1') || document.querySelector('.load-card.failed'))`, 60000);
    if (await s.evalJs(`!!document.querySelector('.load-card.failed')`)) {
      await s.evalJs(`document.querySelector('.load-card.failed button.use-saved').click()`);
      await s.waitFor(`document.querySelector('.masthead h1')`);
    }
    await s.settle(200);
  };
  const go = async (script) => {
    await s.evalJs(`window.__leaving = true; ${script}`);
    await loaded();
  };
  const notice = () => s.evalJs(`!!document.querySelector('dialog.consent[open]')`);
  const state = () => s.evalJs(`JSON.stringify({ notice: !!document.querySelector('dialog.consent[open]'), hidden: document.documentElement.classList.contains('opening-dialog'), courses: document.querySelectorAll('table.courses .cid').length, top: window.scrollY, note: document.querySelector('[data-key="openingNotes.card"]')?.textContent ?? '' })`).then(JSON.parse);
  await s.evalJs(`sessionStorage.clear(); localStorage.clear()`);
  await s.open(baseUrl);
  await loadExampleRecord(s, 'phd');
  const kept = await s.evalJs(`sessionStorage.getItem('${NOTICE}')`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(kept ?? '')) throw new Error('Continue keeps the day, and only the day: ' + kept);
  await go(`document.querySelector('.site-nav a').click()`);
  if (!(await s.evalJs(`!!document.querySelector('.courses-page')`))) throw new Error('the tab leads to the course rules');
  await go(`document.querySelector('.site-nav a').click()`);
  const back = await state();
  if (back.notice || back.hidden || back.courses < 5 || back.top !== 0) throw new Error('coming back by the tab must show the record, not the notice again: ' + JSON.stringify(back));
  await go(`location.reload()`);
  if (await notice()) throw new Error('a reload is the same visit');
  // A new record with nothing on it: its first step is highlighted again (DGS 2026-10-17, 2026-11-05).
  const held = await s.evalJs(`localStorage.getItem('cse-degree-audit/v1/student')`);
  await go(`localStorage.setItem('cse-degree-audit/v1/student', JSON.stringify({ ...JSON.parse(localStorage.getItem('cse-degree-audit/v1/student')), courses: [], milestones: {}, gpa: undefined, attestations: {} })); location.reload()`);
  await s.settle(400);
  const start = JSON.parse(await s.evalJs(`JSON.stringify({ notice: !!document.querySelector('dialog.consent[open]'), ring: document.querySelectorAll('.next-step-ring').length, focus: document.activeElement?.dataset?.key ?? null })`));
  if (start.notice || start.ring === 0 || start.focus !== 'import.nd') throw new Error('back in the same visit, a new record still starts at its transcript: ' + JSON.stringify(start));
  await go(`localStorage.setItem('cse-degree-audit/v1/student', ${JSON.stringify(held)}); location.reload()`);
  // In simulation mode: its note is said when a visit opens in the mode, not at each return.
  await s.evalJs(`document.querySelector('[data-key="tools.simulate"]').click()`);
  await s.waitFor(`document.querySelector('.simulation-banner')`);
  await go(`location.reload()`);
  const planned = await state();
  if (planned.notice || planned.note !== '' || !(await s.evalJs(`!!document.querySelector('.simulation-banner')`))) throw new Error('a reload in simulation mode stays in it and says nothing twice: ' + JSON.stringify(planned));
  await go(`sessionStorage.clear(); location.reload()`);
  if (!(await notice())) throw new Error('a new visit asks again');
  await s.open(baseUrl);
  if (!(await state()).note.includes('Simulation mode is still on')) throw new Error('a visit that opens in simulation mode says so once');
  await go(`sessionStorage.setItem('${NOTICE}', '2026-01-01'); location.reload()`);
  if (!(await notice())) throw new Error('another day asks again');
  await s.evalJs(`localStorage.removeItem('cse-degree-audit/v1/simulation')`);
  await s.open(baseUrl);
  // Reset: the next person starts from the notice, also after a reload.
  await s.evalJs(`(() => { window.confirm = () => true; document.querySelector('[data-key="tools.reset"]').click(); })()`);
  await s.waitFor(`document.querySelector('dialog.consent[open]')`);
  if ((await s.evalJs(`sessionStorage.getItem('${NOTICE}')`)) !== null) throw new Error('Reset must forget that the notice was answered');
  await go(`location.reload()`);
  if (!(await notice())) throw new Error('after Reset the notice stays until it is answered');
  console.log('  the opening notice: once a visit — not back from the course rules nor at a reload; again after Reset, in a new visit and on another day');
  await s.evalJs(`sessionStorage.clear(); localStorage.clear()`);
  await s.open(baseUrl);
}

/** Reset leaves nothing of the record on the device (red-team RT-212,
 * 2026-12-10): it removed the record's key only, so a simulation copy the
 * page outside the mode did not show — one it cannot read, or one another tab
 * made — kept the courses, grades and advisor for the next person on the
 * machine. Here the copy is unreadable (a "winter" semester). */
async function checkResetClearsSimulation(s, baseUrl) {
  const LS = 'cse-degree-audit/v1/student';
  const SIM = 'cse-degree-audit/v1/simulation';
  await s.open(baseUrl);
  await loadExampleRecord(s, 'phd');
  await s.evalJs(`localStorage.setItem('${SIM}', JSON.stringify({ term: { season: 'winter', year: 2027 }, student: JSON.parse(localStorage.getItem('${LS}')) }))`);
  await s.open(baseUrl);
  if (await s.evalJs(`!!document.querySelector('.simulation-banner')`)) throw new Error('an unreadable simulation copy opens the page outside the mode');
  await s.evalJs(`(() => { window.__confirm = window.confirm; window.confirm = () => true; document.querySelector('[data-key="tools.reset"]').click(); })()`);
  await s.waitFor(`document.querySelector('.consent-overlay')`);
  const left = await s.evalJs(`JSON.stringify({ record: localStorage.getItem('${LS}'), simulation: localStorage.getItem('${SIM}') })`).then(JSON.parse);
  await s.evalJs(`(() => { window.confirm = window.__confirm; })()`);
  if (left.record !== null || left.simulation !== null) throw new Error('Reset leaves neither the record nor a simulation copy of it on the device (RT-212): ' + JSON.stringify({ record: left.record !== null, simulation: left.simulation !== null }));
  console.log('  Reset outside the mode removes a simulation copy the page could not show');
  await s.evalJs(`localStorage.clear()`);
  await s.open(baseUrl);
}

/** A browser that does not store the record (red-team RT-164, 2026-12-10):
 * the saves swallowed the refusal and the page went on saying "Your record
 * stays in this browser" — the entries were gone at the next visit. Now a
 * note at the top of the page says so, with the way out, and the save card's
 * heading changes while it holds: after a change, on entering the simulation,
 * and from the start where site data is blocked (Chrome and Opera: a script
 * that runs before the page's own). A write that works again takes it away. */
async function checkStorageRefused(s, baseUrl) {
  const KEY = 'cse-degree-audit/v1/student';
  const NOTE = 'This browser is not saving your record. Your entries will not be here when you come back. Use “Save to a file” before you close this page.';
  const read = () => s.evalJs(`JSON.stringify({ note: document.querySelector('[data-key="storage.failed"]')?.textContent ?? null, heading: document.querySelector('.save-card h2')?.textContent ?? null, status: document.querySelector('.visually-hidden[role="status"]')?.textContent ?? '' })`).then(JSON.parse);
  const refuseWrites = () => s.evalJs(`(() => { window.__setItem = Storage.prototype.setItem; Storage.prototype.setItem = function () { throw new DOMException('Quota exceeded.', 'QuotaExceededError'); }; })()`);
  const allowWrites = () => s.evalJs(`(() => { if (window.__setItem) { Storage.prototype.setItem = window.__setItem; delete window.__setItem; } })()`);
  const gpa = (v) => s.evalJs(`(() => { const g = document.querySelector('[data-key="courses.gpa"]'); g.value = '${v}'; g.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  await s.open(baseUrl);
  await loadExampleRecord(s, 'phd');
  const fine = await read();
  if (fine.note !== null || fine.heading !== 'Your record stays in this browser') throw new Error('a browser that stores the record shows no storage note (RT-164): ' + JSON.stringify(fine));
  const before = await s.evalJs(`localStorage.getItem('${KEY}')`);
  // Every write refused, as when the origin's storage is full.
  await refuseWrites();
  try {
    await gpa('3.61');
    await s.waitFor(`!!document.querySelector('[data-key="storage.failed"]')`);
    await s.settle(200);
    const refused = await read();
    if (refused.note !== NOTE || refused.heading !== 'This browser is not saving your record' || refused.status !== NOTE) throw new Error('a refused write is shown and said at once (RT-164): ' + JSON.stringify(refused));
    if ((await s.evalJs(`localStorage.getItem('${KEY}')`)) !== before) throw new Error('the refused write stored nothing — the check must not pass by accident');
    await s.shotElement('storage-refused', '[data-key="storage.failed"]');
  } finally {
    await allowWrites();
  }
  await gpa('3.62');
  await s.waitFor(`!document.querySelector('[data-key="storage.failed"]')`);
  const again = await read();
  if (again.heading !== 'Your record stays in this browser') throw new Error('a write that works again takes the note away (RT-164): ' + JSON.stringify(again));
  // The simulation's way in stores the plan itself.
  await refuseWrites();
  try {
    await s.evalJs(`document.querySelector('[data-key="tools.simulate"]').click()`);
    await s.waitFor(`!!document.querySelector('.simulation-banner') && !!document.querySelector('[data-key="storage.failed"]')`);
  } finally {
    await allowWrites();
  }
  await s.evalJs(`localStorage.clear()`);
  await s.open(baseUrl);
  if (process.env.E2E_BROWSER && process.env.E2E_BROWSER !== 'chrome' && process.env.E2E_BROWSER !== 'opera') {
    console.log('  a browser that refuses to store the record: the note and heading say so, after a change and on entering the simulation; a working write takes them away');
    return;
  }
  // Site data blocked: reading localStorage throws from the start.
  const { identifier } = await s.send('Page.addScriptToEvaluateOnNewDocument', { source: `Object.defineProperty(window, 'localStorage', { configurable: true, get() { throw new DOMException('The operation is insecure.', 'SecurityError'); } });` });
  try {
    await s.open(baseUrl);
    await s.settle(200);
    const blocked = await read();
    if (blocked.note !== NOTE || blocked.heading !== 'This browser is not saving your record') throw new Error('site data blocked: the note is on the page once the opening dialog closes (RT-164): ' + JSON.stringify(blocked));
  } finally {
    await s.send('Page.removeScriptToEvaluateOnNewDocument', { identifier });
  }
  await s.open(baseUrl);
  console.log('  a browser that refuses to store the record: the note and heading say so, after a change, on entering the simulation and with site data blocked; a working write takes them away');
}

/** Print, "Send summary to advisor" and a request's button (2026-12-24) load a
 * file at the click (red-team RT-161, 2026-12-10). After a deploy those files are gone, and offline none
 * loads: the click did nothing at all. Now a toast says why, with a Reload
 * button — "could not load a file it needs" when the page is still the
 * served one, "This page was updated" when a newer one replaced it. The
 * files are blocked through DevTools (Chrome and Opera only). */
async function checkClickLoadFailure(s, baseUrl) {
  if (process.env.E2E_BROWSER && process.env.E2E_BROWSER !== 'chrome' && process.env.E2E_BROWSER !== 'opera') return;
  await s.open(baseUrl);
  // …with a course that is in no course rules, so that the review request is ready to send.
  // Blocked before the record is there: with a request to offer, the page fetches its files while idle.
  await s.send('Network.enable');
  await s.send('Network.setBlockedURLs', { urls: ['*results-page-*', '*advisor-summary-*', '*request-emails-*'] });
  await s.evalJs(`window.__rejections = []; window.addEventListener('unhandledrejection', (e) => window.__rejections.push(String(e.reason)))`);
  const record = exampleRecord('phd');
  await loadExampleRecord(s, 'phd', { ...record, courses: [...record.courses, { courseId: 'CSE 69999', title: 'A Course the Rules Do Not List', credits: 3, term: record.courses[0].term, grade: 'A', origin: 'nd' }] });
  const toastFor = async (lead) => {
    await s.waitFor(`[...document.querySelectorAll('.toast.has-action')].some((t) => t.textContent.startsWith(${JSON.stringify(lead)}))`);
    return s.evalJs(`(() => { const t = [...document.querySelectorAll('.toast.has-action')].find((t) => t.textContent.startsWith(${JSON.stringify(lead)})); return { text: t.firstChild.textContent.trim(), button: t.querySelector('.toast-action').textContent }; })()`);
  };
  try {
    await s.evalJs(`document.querySelector('[data-key="tools.print"]').click()`);
    const print = await toastFor('Print could not start');
    if (print.text !== 'Print could not start — the page could not load a file it needs. Check your connection, then reload the page — your record stays in this browser.' || print.button !== 'Reload the page') throw new Error('Print whose file cannot load says so (RT-161): ' + JSON.stringify(print));
    await s.shotElement('print-cannot-load', '.toast.has-action');
    const requestKey = await s.evalJs(`document.querySelector('[data-key="review.copy"].primary, [data-key^="gradadmin."].primary')?.dataset.key ?? ''`);
    if (requestKey === '') throw new Error('the example record has no request ready to send');
    await s.evalJs(`document.querySelector('[data-key="${requestKey}"]').click()`);
    const request = await toastFor('The email for this request');
    if (request.text !== 'The email for this request could not be made — the page could not load a file it needs. Check your connection, then reload the page — your record stays in this browser.' || request.button !== 'Reload the page') throw new Error('a request whose files cannot load must say so with a reload: ' + JSON.stringify(request));
    // A newer version replaced the page: the page's own address now starts another script.
    await s.evalJs(`(() => {
      window.__e2eFetch = window.fetch;
      window.fetch = function (input, init) {
        const url = new URL(typeof input === 'string' ? input : input.url, location.href);
        if (init && init.cache === 'no-store' && url.origin === location.origin && url.pathname === location.pathname) {
          return Promise.resolve(new Response('<!doctype html><script type="module" crossorigin src="./assets/index-NEWBUILD.js"></script>', { status: 200, headers: { 'Content-Type': 'text/html' } }));
        }
        return window.__e2eFetch.apply(this, arguments);
      };
    })()`);
    await s.evalJs(`document.querySelector('[data-key="${requestKey}"]').click()`);
    const requestLater = await toastFor('This page was updated since you opened it, so the email');
    if (requestLater.text !== 'This page was updated since you opened it, so the email for this request could not be made. Reload the page — your record stays in this browser — and click the button again.' || requestLater.button !== 'Reload the page') throw new Error('a request after a new version must say the page was updated: ' + JSON.stringify(requestLater));
    await s.evalJs(`document.querySelector('[data-key="save.copy"]').click()`);
    const summary = await toastFor('This page was updated since you opened it, so the summary');
    if (summary.text !== 'This page was updated since you opened it, so the summary for your advisor could not be made. Reload the page — your record stays in this browser — and send it again.' || summary.button !== 'Reload the page') throw new Error('the summary whose file is gone after an update says so (RT-161): ' + JSON.stringify(summary));
    const rejections = await s.evalJs(`window.__rejections`);
    if (rejections.length > 0) throw new Error('a failed load at a click must be handled (RT-161): ' + rejections.join(' | '));
    console.log('  Print, a request and the advisor summary whose files cannot load: each says why, with Reload the page');
  } finally {
    await s.send('Network.setBlockedURLs', { urls: [] });
    await s.evalJs(`(() => { if (window.__e2eFetch) { window.fetch = window.__e2eFetch; delete window.__e2eFetch; } })()`);
  }
  await s.evalJs(`localStorage.clear()`);
  await s.open(baseUrl);
}

/** “Why?” (DGS 2026-12-24: "Use the course rule site as the explanation to the verdicts given in
 * the app"): each course of the table and each card the course rules decide says in a few words
 * what they say, stays open across a redraw, and leads to the course's own row there — a retired
 * course's too, which its list hides, and another university's. No address the click leaves names
 * the course before the "#". Read with the accessibility test, by day and by night. */
async function checkWhy(s, baseUrl) {
  await s.open(baseUrl);
  await loadExampleRecord(s, 'phd');
  const read = () => s.evalJs(`JSON.stringify({
    rows: document.querySelectorAll('table.courses tr td.cell-course').length,
    courses: [...document.querySelectorAll('table.courses details.why')].map((d) => ({ open: d.open, last: d === d.parentElement.lastElementChild, text: [...d.children].slice(1).map((n) => n.tagName === 'UL' ? [...n.children].map((li) => li.textContent).join(' | ') : n.textContent).join(' || ').replace(/\\u00a0/g, ' '), href: d.querySelector('a')?.getAttribute('href') ?? '' })),
    cards: [...document.querySelectorAll('#report details.req-why')].map((d) => ({ key: d.dataset.key, open: d.open, items: [...d.querySelectorAll('li')].map((li) => li.textContent), links: [...d.querySelectorAll('li a')].map((a) => a.getAttribute('href')) })),
  })`).then(JSON.parse);
  const first = await read();
  if (first.courses.length !== first.rows || first.rows < 8 || !first.courses.every((c) => c.last)) throw new Error('every course the rules list has its “Why?”, last in its cell: ' + JSON.stringify({ rows: first.rows, whys: first.courses.length }));
  const os = first.courses[0];
  if (os.text !== 'The course rules say: || Ph.D. credit: Yes · regular course | Core knowledge: Yes · Operating Systems | Specialization: Yes · Systems and Software || See it in the course rules → CSE 60641' || os.href !== './courses.html?view=phd#CSE-60641') throw new Error('what “Why?” says of CSE 60641: ' + JSON.stringify(os));
  const keys = first.cards.map((c) => c.key).join(' ');
  if (keys !== 'why.phd.credits.regular why.phd.qualifier.core why.phd.qualifier.categories') throw new Error('the cards with a “Why?”: ' + keys);
  const [typed, core] = first.cards;
  if (!/^Regular course: CSE 60641, /.test(typed.items[0]) || !typed.items[1].startsWith('Not a regular course: CSE 63801 (seminar), CSE 63802 (seminar)')) throw new Error('the regular-credit card’s “Why?”: ' + JSON.stringify(typed.items));
  if (core.items[0] !== 'Operating Systems: CSE 60641' || core.links[0] !== './courses.html?view=phd#CSE-60641') throw new Error('the core card’s “Why?”: ' + JSON.stringify(core));
  // While an area or a category is open, it says where its courses are.
  const example = exampleRecord('phd');
  await loadExampleRecord(s, 'phd', { ...example, courses: example.courses.slice(0, 3) });
  const begun = (await read()).cards;
  for (const [key, line, href] of [
    ['why.phd.qualifier.core', /^Computer Architecture: none yet — see its courses/, './courses.html?core=architecture&view=phd#all-courses'],
    ['why.phd.qualifier.categories', /^Human Centered Computing: none yet — see its courses/, './courses.html?category=hcc&view=phd#all-courses'],
  ]) {
    const card = begun.find((c) => c.key === key);
    if (!card?.items.some((t) => line.test(t)) || !card.links.includes(href)) throw new Error('an open part of a card must lead to its courses: ' + JSON.stringify(card ?? begun.map((c) => c.key)));
  }
  await s.open(baseUrl);
  await loadExampleRecord(s, 'phd');
  // Open, and still open once the page has redrawn itself; read by the accessibility test with every one open.
  await s.evalJs(`(() => { for (const d of document.querySelectorAll('details.why, details.req-why')) d.open = true; const g = document.querySelector('[data-key="courses.gpa"]'); g.value = '3.6'; g.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  await s.waitFor(`document.querySelector('[data-key="courses.gpa"]').value === '3.60' || document.querySelector('[data-key="courses.gpa"]').value === '3.6'`);
  await s.settle(300);
  const again = await read();
  if (![...again.courses, ...again.cards].every((d) => d.open)) throw new Error('an open “Why?” must stay open when the page redraws: ' + JSON.stringify([...again.courses, ...again.cards].map((d) => d.open)));
  await checkAxe(s, 'self-check page, every “Why?” open');
  await s.evalJs(`document.documentElement.dataset.theme = 'dark'`);
  await checkAxe(s, 'self-check page, every “Why?” open, night mode');
  await s.evalJs(`document.documentElement.dataset.theme = 'light'`);
  await s.shotElement('why-courses', 'table.courses');
  await s.shotElement('why-cards', '#report');
  // A thumb's width on a phone, with nothing past the edge.
  await s.setViewport({ width: 390, height: 844, mobile: true, settleMs: 300 });
  const phone = JSON.parse(await s.evalJs(`JSON.stringify({ small: [...document.querySelectorAll('details.why > summary, details.req-why > summary, details.why > a, details.req-why > a')].filter((e) => e.getClientRects().length > 0 && e.getBoundingClientRect().height < 40).length, over: document.documentElement.scrollWidth - innerWidth })`));
  if (phone.small > 0 || phone.over > 0) throw new Error('“Why?” on a phone: ' + JSON.stringify(phone));
  await s.setViewport({ width: 1400, height: 1900, settleMs: 200 });
  // A “Why?” belongs to its course: a row removed above it leaves the same one open.
  await s.evalJs(`(() => { for (const d of document.querySelectorAll('details.why')) d.open = false; document.querySelectorAll('details.why')[2].open = true; document.querySelector('[data-key="course.0.remove"]').click(); })()`);
  await s.waitFor(`document.querySelectorAll('table.courses details.why').length === ${first.rows - 1}`);
  const kept = JSON.parse(await s.evalJs(`JSON.stringify([...document.querySelectorAll('details.why[open]')].map((d) => d.closest('tr').querySelector('.cid').textContent))`));
  if (kept.join() !== first.courses[2].text.split(' ').slice(-2).join(' ')) throw new Error('the “Why?” that was open must be the one still open: ' + JSON.stringify(kept));
  // Each link lands on the course's own row, marked — a retired course's and another university's as well,
  // whichever course the sheet rules on today.
  await s.open(new URL('courses-non-nd.html?view=all', baseUrl).href, 'details.university');
  const ruled = JSON.parse(await s.evalJs(`JSON.stringify((() => {
    // The last course of the longest list: its table's top is out of view.
    const lists = [...document.querySelectorAll('details.university')].map((u) => [...u.querySelectorAll('tbody tr')].filter((r) => !r.querySelector('.no-number')));
    const row = lists.sort((a, b) => b.length - a.length)[0].at(-1);
    const title = row.querySelector('.cell-title').cloneNode(true);
    title.querySelectorAll('.row-note').forEach((n) => n.remove());
    return { id: row.id, courseId: row.querySelector('.course-id').textContent, title: title.textContent, institution: row.closest('details').querySelector('.university-name').textContent };
  })())`));
  const elsewhere = { ...exampleRecord('phd'), priorMs: 'completed', background: { bachelors: 'elsewhere', graduate: 'elsewhere', samePlace: false, finished: true, oneTranscript: false, elsewhereDegree: 'masters' }, bachelorsAwarded: { season: 'spring', year: 2020 } };
  await s.open(baseUrl);
  await loadExampleRecord(s, 'phd', { ...elsewhere, courses: [...elsewhere.courses, { courseId: ruled.courseId, title: ruled.title, credits: 3, term: { season: 'fall', year: 2022 }, grade: 'A', origin: 'transfer', institution: ruled.institution, degreeLevel: 'masters' }] });
  const hrefs = (await read()).courses.map((c) => c.href);
  for (const [id, table] of [['CSE-60641', '.all-courses table.course-rules'], ['CSE-98900', '.all-courses table.course-rules'], [ruled.id, 'details.university']]) {
    const href = hrefs.find((h) => h.endsWith(`#${id}`));
    if (href === undefined) throw new Error('no link to ' + id + ' among ' + JSON.stringify(hrefs));
    let address = new URL(href, baseUrl).href;
    // The link, and then the address the page has made of it, as a reload or a bookmark asks for it.
    for (const load of ['the link', 'the address it leaves']) {
      await s.open(baseUrl); // from the self-check, as the link does: a real load of the other page
      await s.open(address, table);
      await s.waitFor(`document.querySelector('.deep-linked')?.id === ${JSON.stringify(id)}`);
      await s.settle(400); // the page writes its filters into its address a quarter second later
      const row = JSON.parse(await s.evalJs(`JSON.stringify((() => { const d = document.querySelector('.deep-linked'); const r = d.getBoundingClientRect(); const heads = d.closest('table').querySelector('thead tr:last-child th').getBoundingClientRect(); return { tag: d.tagName, top: Math.round(r.top), heads: Math.round(heads.bottom), h: innerHeight, hash: decodeURIComponent(location.hash), search: location.search }; })())`));
      if (row.tag !== 'TR' || row.top < 0 || row.top > row.h || row.hash !== `#${id}`) throw new Error(`${load} of ${id} must bring its row into view: ` + JSON.stringify(row));
      if (row.heads < 0 || row.heads > row.top + 1) throw new Error(`${load} of ${id}: the headings must stand over the row, or its answers cannot be told apart: ` + JSON.stringify(row));
      address = await s.evalJs(`location.href`);
      if (/\d{4}/.test(row.search)) throw new Error(`the address must not name a student’s course before the “#”, where a reload would send it to the server: ` + JSON.stringify(row));
    }
  }
  await s.open(baseUrl);
  await loadExampleRecord(s, 'mscse');
  const ms = await read();
  if (!/^The course rules say: \|\| MSCSE credit: Yes · regular course \|\| /.test(ms.courses[0].text) || ms.cards.map((c) => c.key).join(' ') !== 'why.ms.credits.regular') throw new Error('“Why?” on the MSCSE: ' + JSON.stringify({ first: ms.courses[0], cards: ms.cards.map((c) => c.key) }));
  console.log(`  “Why?”: ${first.rows} courses and ${first.cards.length} cards say what the course rules say, stay open across a redraw, and lead to the course's row (a retired course's and another university's too), its number only after the “#”`);
  await s.evalJs(`localStorage.clear()`);
  await s.open(baseUrl);
}

/** Runs `work` with the connection gone (through DevTools: Chrome and Opera only). */
async function offline(s, work) {
  const line = (gone) => s.send('Network.emulateNetworkConditions', { offline: gone, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
  await s.send('Network.enable');
  await line(true);
  try {
    await work();
  } finally {
    await line(false);
  }
}
/** Waits until the page has fetched a script whose name matches. */
const fetched = (s, name) => s.waitFor(`performance.getEntriesByType('resource').some((e) => ${name}.test(e.name))`);

/** A request's files do not come with the page since 2026-12-24 but while it is idle, once the
 * record offers a request. So a person's own click still copies the email — some browsers allow
 * that only during the click — and it needs no connection, as when the page brought them along. */
async function checkRequestWithoutConnection(s, baseUrl) {
  if (process.env.E2E_BROWSER && process.env.E2E_BROWSER !== 'chrome' && process.env.E2E_BROWSER !== 'opera') return;
  await s.open(baseUrl);
  const record = exampleRecord('phd');
  await loadExampleRecord(s, 'phd', { ...record, courses: [...record.courses, { courseId: 'CSE 69999', title: 'A Course the Rules Do Not List', credits: 3, term: record.courses[0].term, grade: 'A', origin: 'nd' }] });
  await fetched(s, '/request-emails-/');
  await fetched(s, '/copy-dialog-/');
  await offline(s, async () => {
    await clickAt(s, '[data-key="review.copy"]');
    await s.waitFor(`document.querySelector('dialog.copy-check')`);
    const title = await s.evalJs(`document.querySelector('dialog.copy-check h2')?.textContent ?? ''`);
    if (title !== 'Review request copied') throw new Error('a request clicked with the connection gone must open its email, copied: ' + title);
    await s.evalJs(`document.querySelector('[data-key="copy.ok"]').click()`);
    await s.waitFor(`!document.querySelector('dialog.copy-check')`);
  });
  console.log('  a request clicked with the connection gone: its email, copied by the click itself');
  await s.evalJs(`localStorage.clear()`);
  await s.open(baseUrl);
}

/** The other lists' code comes once a page of course rules is idle (2026-12-24): a tab then draws
 * its list with the connection gone, as when each page brought all three lists. */
async function checkTabsWithoutConnection(s, baseUrl) {
  if (process.env.E2E_BROWSER && process.env.E2E_BROWSER !== 'chrome' && process.env.E2E_BROWSER !== 'opera') return;
  for (const [file, other, tabs] of [
    ['courses.html', '/\\/courses-reviewed-[^/]*\\.js$/', ['non-nd', 'non-cse', 'cse']],
    ['courses-non-nd.html', '/\\/courses-(?!reviewed)[^/]*\\.js$/', ['cse', 'non-nd']],
  ]) {
    await s.open(new URL(`${file}?view=phd`, baseUrl).href, '.list-tab');
    await fetched(s, other);
    await offline(s, async () => {
      for (const list of tabs) {
        await s.evalJs(`document.querySelector('[data-key="list.${list}"]').click()`);
        await s.waitFor(`document.querySelector('.list-tab[aria-current]')?.dataset.key === 'list.here' && location.pathname.endsWith(${JSON.stringify({ cse: '/courses.html', 'non-cse': '/courses-non-cse.html', 'non-nd': '/courses-non-nd.html' }[list])}) && document.querySelector('table.course-rules')`);
      }
    });
  }
  console.log('  the course lists with the connection gone: every tab still draws its list, from either script’s page');
}

/** Part of the rules did not load (red-team RT-074, 2026-12-11): with the
 * ExternalCourses tab blocked the page still loads, and a banner tells the
 * student that courses from other universities wait for the DGS — reload to
 * try again — and the footer's stamp says what the result was checked
 * without. The tab is blocked through DevTools (Chrome and Opera only); a run
 * without the network reads the saved copy, where nothing is missing. */
/** One REQUIRED tab refused while the other tabs arrive (red-team RT-077/078/080, 2026-12-11): the
 * card names the tab and offers Reload first — not the blocked-network text, which is for a load
 * where nothing came from Google — the connection step keeps its ✓, and nothing on the card moves
 * once it has failed (no spinner left, no step rewritten). Chrome and Opera: it blocks one tab's
 * URL through DevTools. */
async function checkOneTabRefused(s, baseUrl) {
  if (process.env.E2E_BROWSER && process.env.E2E_BROWSER !== 'chrome' && process.env.E2E_BROWSER !== 'opera') return;
  const courses = JSON.parse(readFileSync(new URL('../../data/sheet-urls.json', import.meta.url), 'utf8')).courses;
  const gid = /gid=(\d+)/.exec(courses)[1];
  const read = () =>
    s.evalJs(`JSON.stringify({
      failed: !!document.querySelector('.load-card.failed'),
      lead: (document.querySelector('.load-fail strong')?.textContent ?? '').trim(),
      text: document.querySelector('.load-fail')?.textContent ?? '',
      first: document.querySelector('.load-actions button')?.textContent ?? '',
      steps: [...document.querySelectorAll('.load-card li')].map((li) => li.className + ' ' + li.textContent.trim()),
      spinning: document.querySelectorAll('.load-card li .spin, .load-card li.active').length,
    })`).then(JSON.parse);
  await s.send('Network.enable');
  await s.send('Network.setBlockedURLs', { urls: [`*gid=${gid}*`] });
  let first;
  let later;
  try {
    await s.evalJs(`window.__e2eLeft = true`);
    await s.send('Page.navigate', { url: baseUrl });
    await s.waitFor(`!window.__e2eLeft && document.querySelector('.load-card.failed .load-fail')`, 60000);
    first = await read();
    if (/Google did not send the course list/.test(first.lead)) await s.shotElement('one-tab-refused', '.load-card');
    await new Promise((r) => setTimeout(r, 4000));
    later = await read();
  } finally {
    await s.send('Network.setBlockedURLs', { urls: [] });
  }
  if (!first.steps.some((t) => / rows\)/.test(t))) {
    console.log('  one required tab refused: skipped — no other tab arrived either (no network)');
  } else {
    const ok =
      first.lead === 'Google did not send the course list, though the rest of the course rules arrived.' &&
      first.first === 'Reload the page' &&
      !/block Google Sheets/.test(first.text) &&
      first.steps.some((t) => /^done\b.*Connecting to the spreadsheet/.test(t)) &&
      later.spinning === 0 &&
      JSON.stringify(later.steps) === JSON.stringify(first.steps);
    if (!ok) throw new Error('one required tab refused while the others arrived: the tab named, Reload first, no blocked-network text, nothing moving afterwards (red-team RT-077/078): ' + JSON.stringify({ first, later }));
    console.log('  one required tab refused: “Google did not send the course list, though the rest … arrived”, Reload first, the card still 4 s later');
  }
  await s.open(baseUrl);
}

/** The loading card is in each page's own HTML (2026-12-29, src/ui/loading-card.ts), so a slow
 * connection shows it while the script is still on its way: in the device's typefaces, its bar
 * empty, its head saying what the band at the top of the page will. Without JavaScript the page's
 * own text stands instead. In every engine the card is read from the file and put into the page;
 * Chrome and Opera also open each page with its scripts blocked, through DevTools. */
async function checkFirstCard(s, baseUrl) {
  const read = `((card) => {
    const shown = (e) => !!e && e.getClientRects().length > 0;
    const face = (q) => getComputedStyle(card.querySelector(q)).fontFamily.split(',')[0].replace(/["']/g, '');
    return {
      shown: shown(card), first: card.classList.contains('first'), steps: card.querySelectorAll('.steps li').length,
      tool: shown(card.querySelector('.card-tool')) ? card.querySelector('.card-tool').textContent : '',
      faces: [face('.load-head strong'), face('.steps li'), face('.eyebrow-dept')].join(', '), bar: card.querySelector('.load-bar i').getBoundingClientRect().width,
    };
  })`;
  const right = (c, tool) => c.shown && c.first && c.steps === 9 && c.tool === tool && c.bar === 0 && c.faces === 'Lora Wait, Libre Franklin Wait, Libre Franklin Wait';
  const inPage = JSON.parse(
    await s.evalJs(`fetch(location.pathname).then((r) => r.text()).then((html) => {
      const root = document.documentElement;
      const card = document.importNode(new DOMParser().parseFromString(html, 'text/html').querySelector('.load-card'), true);
      document.body.append(card);
      const out = { ...${read}(card), head: card.querySelector('.eyebrow').textContent, band: document.querySelector('.masthead .eyebrow').textContent };
      const theme = root.getAttribute('data-theme');
      root.removeAttribute('data-theme');
      out.withoutScript = getComputedStyle(card).display;
      root.setAttribute('data-theme', theme);
      card.remove();
      return JSON.stringify(out);
    })`),
  );
  if (!right(inPage, 'Graduate Degree Simulation') || inPage.head !== inPage.band || inPage.withoutScript !== 'none') throw new Error('the loading card as the page’s HTML holds it: ' + JSON.stringify(inPage));
  const devTools = !process.env.E2E_BROWSER || process.env.E2E_BROWSER === 'chrome' || process.env.E2E_BROWSER === 'opera';
  if (devTools) {
    const leave = async (path) => {
      await s.evalJs(`window.__e2eLeft = true`);
      await s.send('Page.navigate', { url: new URL(path, baseUrl).href });
      await s.waitFor(`!window.__e2eLeft && document.readyState === 'complete' && document.querySelector('.load-card')`);
    };
    await s.send('Network.enable');
    await s.send('Network.setBlockedURLs', { urls: ['*/assets/*.js'] });
    try {
      for (const [path, tool] of [['', 'Graduate Degree Simulation'], ['courses.html', 'Graduate Course Rules'], ['courses-non-cse.html', 'Graduate Course Rules'], ['courses-non-nd.html', 'Graduate Course Rules'], ['check.html', 'Request Check'], ['?embed=1', '']]) {
        await leave(path);
        const c = JSON.parse(await s.evalJs(`JSON.stringify(${read}(document.querySelector('.load-card')))`));
        if (!right(c, tool)) throw new Error(`${path || 'index.html'} with its script still on the way shows the loading card: ` + JSON.stringify(c));
        if (!path) await s.shot('first-card');
      }
    } finally {
      await s.send('Network.setBlockedURLs', { urls: [] });
    }
    await s.send('Emulation.setScriptExecutionDisabled', { value: true });
    try {
      await leave('');
      const text = await s.evalJs(`document.body.innerText`);
      if (/Loading the current course rules/.test(text) || !/This tool needs JavaScript/.test(text)) throw new Error('without JavaScript the page shows its own text and no loading card: ' + text.slice(0, 200));
    } finally {
      await s.send('Emulation.setScriptExecutionDisabled', { value: false });
    }
    await s.open(baseUrl);
  }
  console.log(`  the loading card stands in the page's own HTML, in the device's typefaces${devTools ? '; five pages and a frame show it with their scripts held back, and none of it shows without JavaScript' : ''}`);
}

/** The saved copy chosen, on the MSCSE tab (red-team RT-039, RT-140, RT-171,
 * 2026-12-11): the banner names the day the loading card's button named (Notre
 * Dame's, not the UTC day), and the MSCSE tab's DGS→ADGS rewrite leaves the
 * DGS's own things alone — the rules sheet (the footer, the banner's "recent DGS
 * edits") and the feedback address in the alpha notice. */
async function checkSavedCopyOnMscse(s, baseUrl) {
  if (process.env.E2E_BROWSER && process.env.E2E_BROWSER !== 'chrome' && process.env.E2E_BROWSER !== 'opera') return;
  const courses = JSON.parse(readFileSync(new URL('../../data/sheet-urls.json', import.meta.url), 'utf8')).courses;
  const gid = /gid=(\d+)/.exec(courses)[1];
  await s.evalJs(`localStorage.clear()`);
  await s.send('Network.enable');
  await s.send('Network.setBlockedURLs', { urls: [`*gid=${gid}*`] });
  let seen;
  try {
    await s.evalJs(`window.__e2eLeft = true`);
    await s.send('Page.navigate', { url: baseUrl });
    await s.waitFor(`!window.__e2eLeft && [...document.querySelectorAll('.load-card.failed .load-actions button')].some((b) => /^Continue with the copy saved on/.test(b.textContent))`, 60000);
    const button = await s.evalJs(`[...document.querySelectorAll('.load-actions button')].find((b) => /^Continue with the copy saved on/.test(b.textContent)).textContent`);
    await s.evalJs(`[...document.querySelectorAll('.load-actions button')].find((b) => /^Continue with the copy saved on/.test(b.textContent)).click()`);
    await s.waitFor(`document.querySelector('.consent-overlay [data-key="consent.program.mscse"]')`, 20000);
    await s.evalJs(`document.querySelector('[data-key="consent.program.mscse"]').click()`);
    for (const k of ['consent.ack', 'consent.bachelors.elsewhere', 'consent.graduate.none']) await s.evalJs(`document.querySelector('[data-key="${k}"]')?.click()`);
    await s.evalJs(`document.querySelector('.consent-overlay button.btn').click()`);
    await s.waitFor(`!document.querySelector('.consent-overlay') && document.querySelector('.program-name')?.textContent.includes('M.S.')`, 20000);
    seen = JSON.parse(await s.evalJs(`JSON.stringify({
      banner: [...document.querySelectorAll('.banner')].map((b) => b.textContent).find((t) => t.startsWith('You chose to continue')) ?? null,
      footer: document.querySelector('[data-key="legal.source"]')?.textContent ?? null,
      feedback: document.querySelector('.notice-full.beta')?.textContent ?? null,
      adgsOwner: (document.body.textContent.match(/.{0,30}ADGS(’s rules| edits| [(]tjung).{0,20}/g) ?? []),
    })`));
    seen.button = button;
  } finally {
    await s.send('Network.setBlockedURLs', { urls: [] });
  }
  const day = (/saved on (\d{4}-\d{2}-\d{2})/.exec(seen.button) ?? [])[1];
  const problems = [];
  if (!day || !seen.banner?.includes(`saved on ${day} because`)) problems.push('the banner must name the button’s day (RT-171)');
  if (!seen.banner?.includes('recent DGS edits may be missing')) problems.push('the banner’s edits are the DGS’s (RT-140)');
  if (!seen.footer?.includes('The data come from the DGS’s rules spreadsheet')) problems.push('the footer names the DGS’s rules spreadsheet (RT-140)');
  if (!/please email the DGS \(tjung@nd\.edu\)\./.test(seen.feedback ?? '')) problems.push('feedback goes to the DGS (RT-039)');
  if (seen.adgsOwner.length) problems.push('the ADGS named as the sheet’s keeper or the feedback address');
  if (problems.length) throw new Error('the saved copy on the MSCSE tab: ' + problems.join('; ') + ' — ' + JSON.stringify(seen));
  console.log(`  the saved copy on the MSCSE tab: the banner names ${day} as the button did; the sheet and the feedback address stay the DGS’s`);
  await s.evalJs(`localStorage.clear()`);
  await s.open(baseUrl);
}

/** An optional tab of the sheet that does not load is said to the student, in the result's
 * stamp and on the page that lists its courses (red-team RT-074, 2026-12-11; NonCSECourses,
 * DGS 2026-12-26). Its requests are blocked, so Chrome only. */
async function checkTabsNotLoaded(s, baseUrl) {
  if (process.env.E2E_BROWSER && process.env.E2E_BROWSER !== 'chrome' && process.env.E2E_BROWSER !== 'opera') return;
  const urls = JSON.parse(readFileSync(new URL('../../data/sheet-urls.json', import.meta.url), 'utf8'));
  const read = () => s.evalJs(`JSON.stringify({ banner: document.querySelector('[data-key="rules.tabsNotLoaded"]')?.textContent ?? null, stamp: document.querySelector('.legal-stamp')?.textContent ?? '', saved: [...document.querySelectorAll('.banner')].some((b) => b.textContent.startsWith('You chose to continue with the copy')) })`).then(JSON.parse);
  await s.send('Network.enable');
  // Each tab of rulings, and the page that lists them (DGS 2026-12-22): never “0 courses”, on it or on its tab.
  for (const { tab, name, page, list: listName, courses, rulings } of [
    { tab: 'external', name: 'ExternalCourses', page: 'courses-non-nd.html', list: 'Non-ND courses', courses: 'courses from other universities', rulings: 'courses of other universities' },
    { tab: 'noncse', name: 'NonCSECourses', page: 'courses-non-cse.html', list: 'ND non-CSE courses', courses: 'Notre Dame courses outside CSE', rulings: 'Notre Dame courses outside CSE' },
  ]) {
    await s.send('Network.setBlockedURLs', { urls: [`*gid=${/gid=(\d+)/.exec(urls[tab])[1]}*`] });
    let seen;
    let list;
    try {
      await s.open(baseUrl);
      seen = await read();
      if (!seen.saved) await s.shotElement(`tabs-not-loaded-${tab}`, '[data-key="rules.tabsNotLoaded"]');
      await s.open(new URL(`${page}?view=all`, baseUrl).href, '.list-tab');
      list = JSON.parse(await s.evalJs(`JSON.stringify({ says: document.querySelector('.reviewed .tabs-not-loaded')?.textContent ?? null, tab: document.querySelector('.list-tab[aria-current] .tab-count').textContent, count: document.querySelector('.count').textContent, others: document.querySelector('[data-key="list.cse"] .tab-count').firstChild.textContent, key: document.querySelectorAll('.legend-block').length, saved: [...document.querySelectorAll('.banner')].some((b) => b.textContent.startsWith('You chose to continue with the copy')) })`));
      if (!list.saved) await s.shot(`tabs-not-loaded-${tab}-list`);
    } finally {
      await s.send('Network.setBlockedURLs', { urls: [] });
    }
    if (seen.saved) {
      console.log(`  part of the rules not loaded (${name}): skipped — the page is on the saved copy (no network)`);
    } else {
      const want = `Part of the course rules did not load. The DGS’s rulings on ${courses} could not be loaded just now, so those courses show as waiting for the DGS and count no credits yet. Reload the page to try again.`;
      if (seen.banner !== want || !seen.stamp.includes(`(read live without the ${name} tab`)) throw new Error('a tab that did not load is said to the student and in the stamp (red-team RT-074): ' + JSON.stringify(seen));
      if (!list.saved && (list.says !== `The DGS’s rulings on ${rulings} could not be loaded just now. Reload the page to try again.` || list.tab !== '– not loaded' || list.count !== '' || list.key !== 0 || !(Number(list.others) > 0))) throw new Error(`“${listName}” without its tab of the sheet says so: ` + JSON.stringify(list));
      console.log(`  part of the rules not loaded: the banner, and the stamp “read live without the ${name} tab”; “${listName}” says so too`);
    }
  }
  await s.open(baseUrl);
  const after = await read();
  if (after.banner !== null || after.stamp.includes('without the')) throw new Error('every tab loaded: no banner, the stamp as before (red-team RT-074): ' + JSON.stringify(after));
}

/** Two course removals undone in either order put the rows back as they
 * were (red-team RT-300, 2026-12-10): each Undo put its row back at the index
 * it had when it was removed, so undoing the older removal first left the
 * other row one place off and the table's semesters out of order. Focus lands
 * on the restored row's Remove button. Invented record. */
async function checkUndoOrder(s, baseUrl) {
  const KEY = 'cse-degree-audit/v1/student';
  const nd = (courseId, credits, season, year, grade) => ({ courseId, credits, term: { season, year }, grade, origin: 'nd' });
  const courses = [nd('CSE 60641', 3, 'fall', 2024, 'A'), nd('CSE 60111', 3, 'spring', 2025, 'A-'), nd('CSE 60321', 3, 'fall', 2025, 'B+'), nd('CSE 60535', 3, 'spring', 2026, 'A'), nd('CSE 60770', 3, 'fall', 2026, 'A'), nd('CSE 98900', 6, 'spring', 2027, 'IP')];
  const original = courses.map((c) => `${c.courseId} ${c.term.season} ${c.term.year}`);
  const stored = () => s.evalJs(`(() => { const r = JSON.parse(localStorage.getItem('${KEY}')); return (r.student ?? r).courses.map((c) => c.courseId + ' ' + c.term.season + ' ' + c.term.year); })()`);
  const remove = async (id) => {
    await s.evalJs(`(() => { const r = JSON.parse(localStorage.getItem('${KEY}')); const i = (r.student ?? r).courses.findIndex((c) => c.courseId === '${id}'); document.querySelector('[data-key="course.' + i + '.remove"]').click(); })()`);
    await s.settle(200);
  };
  const undo = async (id) => {
    await s.evalJs(`[...document.querySelectorAll('.toast.has-action')].find((t) => t.textContent.startsWith('${id} removed.')).querySelector('.toast-action').click()`);
    await s.settle(300);
  };
  for (const [first, second, undoFirst] of [['CSE 60641', 'CSE 60770', 'CSE 60641'], ['CSE 60770', 'CSE 60111', 'CSE 60770'], ['CSE 60535', 'CSE 60321', 'CSE 60535'], ['CSE 60641', 'CSE 60770', 'CSE 60770']]) {
    await loadExampleRecord(s, 'phd', { schemaVersion: 1, program: 'phd', entryTerm: { season: 'fall', year: 2024 }, bachelorsAwarded: { season: 'spring', year: 2024 }, priorMs: 'none', background: { bachelors: 'elsewhere', graduate: 'none' }, milestones: {}, attestations: {}, courses });
    await remove(first);
    await remove(second);
    const undoSecond = undoFirst === first ? second : first;
    await undo(undoFirst);
    await undo(undoSecond);
    const now = await stored();
    const focus = await s.evalJs(`document.activeElement?.dataset?.key ?? document.activeElement?.tagName`);
    const where = `course.${original.findIndex((r) => r.startsWith(undoSecond + ' '))}.remove`;
    if (JSON.stringify(now) !== JSON.stringify(original) || focus !== where) throw new Error(`remove ${first} then ${second}, undo ${undoFirst} first: the rows come back as they were, focus on the last one's Remove (RT-300): ` + JSON.stringify({ now, focus, where }));
  }
  console.log('  two removals undone in either order: the rows come back as they were, focus on the restored row');
  await s.evalJs(`localStorage.clear()`);
  await s.open(baseUrl);
}

/** A Ph.D. student who finished the Notre Dame MSCSE, with a transcript that
 * shows a degree awarded mid-record (red-team RT-297, 2026-12-10): the entry
 * note and its next step name the term that degree suggests, hedged, in view
 * and not behind the click (DGS 2026-12-27), and the note does not also say
 * that the transcript "does not show" the Ph.D.'s start. The state an import leaves; invented terms. */
async function checkHeldMscseSuggestion(s, baseUrl) {
  const nd = (courseId, credits, season, year, grade) => ({ courseId, credits, term: { season, year }, grade, origin: 'nd' });
  const why = 'your transcript also shows a Master of Science awarded 2024-05-12. If that was a separate degree finished before this program (a prior Notre Dame degree, or a 4+1 program), the entry term is Fall 2024 — the earlier term is the safe assumption, so Fall 2022 is set until you change it';
  await loadExampleRecord(s, 'phd', { schemaVersion: 1, program: 'phd', entryTerm: { season: 'fall', year: 2022 }, entryTermInferred: { how: 'the first graduate-level term on your transcript', alternative: { term: { season: 'fall', year: 2024 }, why } }, background: { bachelors: 'nd-cse', graduate: 'nd-mscse' }, milestones: {}, attestations: {}, courses: [nd('CSE 60111', 3, 'fall', 2022, 'A'), nd('CSE 60641', 3, 'fall', 2022, 'A'), nd('CSE 63801', 1, 'fall', 2024, 'S'), nd('CSE 63802', 1, 'spring', 2025, 'S')] });
  const seen = JSON.parse(await s.evalJs(`JSON.stringify({ line: document.querySelector('.entry-note .note-line')?.textContent.trim() ?? null, note: document.querySelector('.entry-note')?.textContent ?? '', step: [...document.querySelectorAll('[data-key="report.nextsteps"] ol.next-steps li')].map((li) => li.textContent).find((t) => t.startsWith('Set the semester you entered the Ph.D.')) ?? null })`));
  console.log('  held MSCSE with a degree mid-record:', JSON.stringify(seen));
  if (seen.line !== 'Fall 2022 is your MSCSE’s first semester. Set the semester you entered the Ph.D.: your transcript suggests Fall 2024.' || !seen.note.includes('Fall 2024 is the first graduate semester after a degree your transcript shows awarded.') || seen.note.includes('does not show it')) throw new Error('the entry note names the suggested Ph.D. start once, without "does not show it" (RT-297): ' + JSON.stringify(seen));
  if (!seen.step?.includes('is your MSCSE’s first semester; your transcript suggests Fall 2024.')) throw new Error('the next step names the suggested Ph.D. start (RT-297): ' + JSON.stringify(seen));
  await s.evalJs(`localStorage.clear()`);
  await s.open(baseUrl);
}

/** A half-filled add-a-course form survives other changes (red-team RT-153,
 * 2026-12-10): the page is rebuilt on every change and the form was rebuilt
 * from its defaults, so ticking "Show which requirements each course feeds"
 * or correcting the GPA emptied it. Then Add still adds once, and the next
 * form starts from the course just added (U11). Invented course, invented
 * university. */
async function checkCourseFormKept(s, baseUrl) {
  const KEY = 'cse-degree-audit/v1/student';
  const nd = (courseId, season, year) => ({ courseId, credits: 3, term: { season, year }, grade: 'A', origin: 'nd' });
  await loadExampleRecord(s, 'mscse', { schemaVersion: 1, program: 'mscse', msOption: 'project', entryTerm: { season: 'fall', year: 2025 }, bachelorsAwarded: { season: 'spring', year: 2025 }, priorMs: 'none', background: { bachelors: 'elsewhere', graduate: 'none' }, gpa: 3.4, milestones: {}, attestations: {}, courses: [nd('CSE 60641', 'fall', 2025), nd('CSE 40113', 'fall', 2025), nd('CSE 60770', 'spring', 2026)] });
  const typed = { origin: 'transfer', id: 'EE 60555', title: 'Invented Topics in Circuits', credits: '4', season: 'summer', year: '2025', grade: 'A-', institution: 'Invented State University' };
  for (const [k, v] of Object.entries(typed)) {
    await s.evalJs(`(() => { const e = document.querySelector('[data-key="course.new.${k}"]'); e.value = ${JSON.stringify(v)}; e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  }
  await s.settle();
  const form = () => s.evalJs(`JSON.stringify((() => { const v = (k) => document.querySelector('[data-key="course.new.' + k + '"]')?.value ?? null; return { origin: v('origin'), id: v('id'), title: v('title'), credits: v('credits'), season: v('season'), year: v('year'), grade: v('grade'), institution: v('institution'), universityShown: !document.querySelector('[data-key="course.new.institution"]')?.closest('label, .field')?.classList.contains('hidden') }; })())`).then(JSON.parse);
  const want = JSON.stringify({ ...typed, universityShown: true });
  const problems = [];
  // The link toggle changes presentation only. It must work in both directions
  // without replacing the form, and its choice must survive a real edit.
  const toggled = await s.evalJs(`(() => {
    const box = document.querySelector('[data-key="courses.feeds"]');
    const form = document.querySelector('[data-key="course.new.id"]');
    const links = [...document.querySelectorAll('.feeds-hidden .counts-toward.now')];
    const shown = () => links.filter((n) => getComputedStyle(n).display !== 'none').length;
    if (!links.length || shown()) return false;
    box.click();
    if (shown() !== links.length) return false;
    box.click();
    if (shown()) return false;
    box.click();
    return box.isConnected && form.isConnected && box.checked && shown() === links.length;
  })()`);
  if (!toggled) problems.push('the course links did not open and close in place');
  await s.settle();
  const afterTick = await form();
  if (JSON.stringify(afterTick) !== want) problems.push('after ticking “Show which requirements each course feeds”: ' + JSON.stringify(afterTick));
  await s.evalJs(`(() => { const e = document.querySelector('[data-key="courses.gpa"]'); e.value = '3.55'; e.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  await s.settle();
  const afterGpa = await form();
  if (JSON.stringify(afterGpa) !== want) problems.push('after correcting the GPA: ' + JSON.stringify(afterGpa));
  if (!(await s.evalJs(`document.querySelector('[data-key="courses.feeds"]').checked && !document.querySelector('.feeds-hidden .counts-toward.now') && JSON.parse(localStorage.getItem('${KEY}')).gpa === 3.55`))) problems.push('the GPA edit did not save with the course links still open');
  // Add still adds it once, and the next form starts from it (U11) — not from the draft.
  await s.evalJs(`document.querySelector('[data-key="course.new.add"]').click()`);
  await s.settle(400);
  const added = await s.evalJs(`JSON.stringify((JSON.parse(localStorage.getItem('${KEY}') || '{}').courses ?? []).filter((c) => c.courseId === 'EE 60555').map((c) => [c.institution, c.credits, c.grade]))`).then(JSON.parse);
  if (JSON.stringify(added) !== JSON.stringify([['Invented State University', 4, 'A-']])) problems.push('Add adds the course once: ' + JSON.stringify(added));
  const next = await form();
  if (next.id !== '' || next.title !== '' || next.grade !== 'IP' || next.origin !== 'transfer' || next.season !== 'summer' || next.year !== '2025' || next.institution !== 'Invented State University') problems.push('the next form starts from the course just added (U11): ' + JSON.stringify(next));
  if (problems.length > 0) throw new Error('the add-a-course form (RT-153): ' + problems.join('; '));
  console.log('  a half-filled course form survives a tick and a GPA correction; Add adds it once and the next form starts from it');
  await s.evalJs(`localStorage.clear()`);
  await s.open(baseUrl);
}

/** A double activation does what one does (red-team RT-154, 2026-12-10):
 * two quick Adds added the course once but the second said "Enter a course
 * number" beside the toast; two quick clicks on a copy button stacked two
 * identical dialogs. Invented advisor; CSE 69777 is an invented unlisted
 * number, so the review request is active. */
async function checkDoubleActivation(s, baseUrl) {
  const KEY = 'cse-degree-audit/v1/student';
  const nd = (courseId, credits, season, year, grade, title) => ({ courseId, title, credits, term: { season, year }, grade, origin: 'nd' });
  await loadExampleRecord(s, 'phd', { schemaVersion: 1, program: 'phd', entryTerm: { season: 'fall', year: 2025 }, bachelorsAwarded: { season: 'spring', year: 2025 }, priorMs: 'none', background: { bachelors: 'elsewhere', graduate: 'none' }, gpa: 3.4, milestones: { advisorIdentified: '2025-10-02', advisorName: 'Prof. Invented Verifier', advisorTtt: 'yes' }, attestations: { advisorApprovedPlan: true }, courses: [nd('CSE 60111', 3, 'fall', 2025, 'A-'), nd('CSE 63801', 1, 'fall', 2025, 'S'), nd('CSE 60641', 3, 'spring', 2026, 'B+'), nd('CSE 69777', 3, 'spring', 2026, 'A', 'Invented Unlisted Seminar')] });
  const problems = [];
  // The Add-a-course form keeps nothing in the browser's form history, which
  // Reset cannot clear, and its number box still offers the sheet's courses
  // (red-team RT-214).
  const history = JSON.parse(await s.evalJs(`JSON.stringify((() => { const e = document.querySelector('[data-key="course.new.id"]'); return { input: e.getAttribute('autocomplete'), form: e.form?.getAttribute('autocomplete') ?? null, options: e.list?.options.length ?? 0 }; })())`));
  if (history.input !== 'off' || history.form !== 'off' || history.options < 10) problems.push('the course-number box must be autocomplete="off" in an autocomplete="off" form and keep its datalist (red-team RT-214): ' + JSON.stringify(history));
  else console.log(`  Add a course: autocomplete="off" on the box and its form; the datalist still offers ${history.options} courses`);
  // (a) Two Adds in a row: one course, no error.
  await s.evalJs(`(() => { const e = document.querySelector('[data-key="course.new.id"]'); e.value = 'CSE 60321'; e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  await s.settle();
  await s.evalJs(`(() => { document.querySelector('[data-key="course.new.add"]').click(); document.querySelector('[data-key="course.new.add"]').click(); })()`);
  await s.settle(300);
  const twice = await s.evalJs(`JSON.stringify({ rows: (JSON.parse(localStorage.getItem('${KEY}') || '{}').courses ?? []).filter((c) => c.courseId === 'CSE 60321').length, error: (() => { const e = document.getElementById('new-course-id-error'); return e && !e.classList.contains('hidden') ? e.textContent : ''; })(), invalid: document.querySelector('[data-key="course.new.id"]').getAttribute('aria-invalid') })`).then(JSON.parse);
  if (twice.rows !== 1 || twice.error !== '' || twice.invalid === 'true') problems.push('two quick Adds add one course and say nothing wrong: ' + JSON.stringify(twice));
  await new Promise((r) => setTimeout(r, 900));
  await s.evalJs(`document.querySelector('[data-key="course.new.add"]').click()`);
  await s.settle();
  if (!(await s.evalJs(`document.getElementById('new-course-id-error')?.textContent ?? ''`)).startsWith('Enter a course number')) problems.push('an empty Add a moment later still says what is missing');
  // (b) Two clicks on each copy button: one dialog, and the button works again after OK.
  for (const key of ['save.copy', 'save.summary', 'review.copy']) {
    await s.evalJs(`(() => { const b = document.querySelector('[data-key="${key}"]'); b.click(); b.click(); })()`);
    await s.waitFor(`document.querySelectorAll('dialog.copy-check[open]').length > 0`, 10000);
    await s.settle(400);
    const open = await s.evalJs(`document.querySelectorAll('dialog.copy-check').length`);
    if (open !== 1) problems.push(`two clicks on ${key} open ${open} dialogs`);
    for (let i = 0; i < 3 && (await s.evalJs(`!!document.querySelector('dialog.copy-check [data-key="copy.ok"]')`)); i++) await s.evalJs(`document.querySelector('dialog.copy-check [data-key="copy.ok"]').click()`);
    await s.evalJs(`document.querySelector('[data-key="${key}"]').click()`);
    await s.waitFor(`document.querySelectorAll('dialog.copy-check[open]').length === 1`, 10000);
    await s.evalJs(`document.querySelector('dialog.copy-check [data-key="copy.ok"]').click()`);
    await s.settle();
  }
  if (problems.length > 0) throw new Error('a double activation (RT-154): ' + problems.join('; '));
  console.log('  two quick Adds add one course with no error; two clicks on each copy button open one dialog, and the button works again');
  await s.evalJs(`localStorage.clear()`);
  await s.open(baseUrl);
}

async function checkUndrawableChange(s, baseUrl) {
  const KEY = 'cse-degree-audit/v1/student';
  const before = await s.evalJs(`localStorage.getItem('${KEY}')`);
  const fill = (year) => `(() => {
    const set = (k, v, ev = 'change') => { const d = document.querySelector('[data-key="' + k + '"]'); d.value = v; d.dispatchEvent(new Event(ev)); };
    set('course.new.id', 'CSE 60746');
    set('course.new.grade', 'I');
    set('course.new.season', 'fall');
    set('course.new.year', '${year}', 'input');
  })()`;
  const state = async () => JSON.parse(await s.evalJs(`JSON.stringify({
    up: !!document.querySelector('.masthead h1') && document.querySelectorAll('.req').length > 5,
    drawn: [...document.querySelectorAll('table.courses .cid')].some((e) => e.textContent === 'CSE 60746'),
    stored: (JSON.parse(localStorage.getItem('${KEY}') || '{}').courses || []).some((c) => c.courseId === 'CSE 60746'),
    unchanged: localStorage.getItem('${KEY}') === ${JSON.stringify(before)},
    yearError: document.getElementById('new-course-year-error')?.textContent ?? '',
    toast: [...document.querySelectorAll('.toast')].map((t) => t.textContent).find((t) => /not saved/.test(t)) ?? '',
  })`));
  // (a) A five-digit year is refused in place (RT-145): nothing drawn or stored.
  await s.evalJs(fill(20276));
  await s.evalJs(`document.querySelector('[data-key="course.new.add"]').click()`);
  await s.settle(500);
  const refused = await state();
  console.log('  a five-digit year at Add:', JSON.stringify(refused));
  if (!refused.up || refused.drawn || refused.stored || !refused.unchanged || !refused.yearError.startsWith('A term year must have four digits — 20276 was not added.')) {
    throw new Error('the course form must refuse year 20276 in place, with nothing drawn or stored: ' + JSON.stringify(refused));
  }
  await s.shotElement('refused-five-digit-year', 'form.course-form');
  // (b) One rebuild made to fail: the first table built after Add throws once.
  await s.evalJs(fill(2026));
  await s.evalJs(`(() => {
    const original = Document.prototype.createElement;
    Document.prototype.createElement = function (tag, ...rest) {
      if (String(tag).toLowerCase() === 'table') {
        Document.prototype.createElement = original;
        throw new Error('e2e: one rebuild made to fail (RT-156)');
      }
      return original.call(this, tag, ...rest);
    };
    document.querySelector('[data-key="course.new.add"]').click();
  })()`);
  await s.settle(500);
  const r = await state();
  console.log('  a change the page cannot draw:', JSON.stringify(r));
  if (!r.up) throw new Error('a rebuild that threw took the page down');
  if (r.drawn || r.stored || !r.unchanged || !r.toast) throw new Error('a change that could not be drawn must leave the record as it was and say so: ' + JSON.stringify(r));
  // The record left behind opens: no crash fallback on the next visit.
  await s.open(baseUrl);
  await s.waitFor(`document.querySelectorAll('.req').length > 5`);
}

export async function driveApp(s, baseUrl, openSessionFor) {
  await s.open(baseUrl);
  await checkHeadStart(s, 'self-check page, first load');
  await s.evalJs(`localStorage.clear()`);
  await s.open(baseUrl);
  await s.waitFor(`document.querySelectorAll('.req').length > 5`);
  await checkHeadStart(s, 'self-check page, reloaded');
  // A first visit describes the DEGREE, not a student who has failed thirteen
  // checks they have not been asked about (2026-09-08): the headline says so
  // and the "needs your attention" list is folded away, not gone.
  const firstVisit = JSON.parse(await s.evalJs(`JSON.stringify((() => {
    const fold = document.querySelector('details.attention-fold');
    return {
      headline: document.querySelector('.scorehead .headline, .summary-mobile .headline')?.textContent ?? document.querySelector('.audit .headline')?.textContent ?? '',
      folded: !!fold, open: fold ? fold.open : null,
      summary: fold?.querySelector('summary')?.textContent ?? '',
      attentionInside: !!fold?.querySelector('.attention'),
      // By class, not nth-of-type: since 2026-09-18 the ring carries a SECOND
      // arc for conditionally-met rows, drawn before this one.
      dialStroke: document.querySelector('.dial .dial-arc-overdue')?.getAttribute('stroke') ?? '',
    };
  })())`));
  console.log('  first visit:', JSON.stringify(firstVisit));
  if (!/^Getting started/.test(firstVisit.headline)) throw new Error('an untouched record must not lead with "0 of N met": ' + firstVisit.headline);
  if (!firstVisit.folded || firstVisit.open !== false || !firstVisit.attentionInside) throw new Error('the attention list must be folded on a first visit: ' + JSON.stringify(firstVisit));
  if (!/checks(, plus \d+ allowances?)?$/.test(firstVisit.summary)) throw new Error('the fold must name what it holds: ' + firstVisit.summary);
  if (firstVisit.dialStroke === 'var(--bad)') throw new Error('an empty record must not paint the dial red');
  await checkNotMetRed(s, 'nothing entered yet', { least: 10, overdue: false });
  await s.shot('app-initial-phd');
  await checkFormControls(s);
  await checkUndrawableChange(s, baseUrl);
  await checkSheetLink(s, 'app');
  await checkStaleTab(s, baseUrl, openSessionFor);
  await checkNewDay(s, baseUrl);
  await checkDeviceClock(s, baseUrl);
  await checkFreshRecordYear(s, baseUrl);
  await checkNoNumberLines(s, baseUrl);
  await checkReadmissionBeforeEntry(s, baseUrl);
  await checkSemesterBeforeYear(s, baseUrl);
  await checkNumberBoxRefusals(s, baseUrl);
  await checkBlankAdvisorName(s, baseUrl);
  await checkCourseFormKept(s, baseUrl);
  await checkDoubleActivation(s, baseUrl);
  await checkHeldMscseSuggestion(s, baseUrl);
  await checkUndoOrder(s, baseUrl);
  await checkWhy(s, baseUrl);
  await checkClickLoadFailure(s, baseUrl);
  await checkRequestWithoutConnection(s, baseUrl);
  await checkTabsNotLoaded(s, baseUrl);
  await checkOneTabRefused(s, baseUrl);
  await checkFirstCard(s, baseUrl);
  await checkSavedCopyOnMscse(s, baseUrl);
  await checkStorageRefused(s, baseUrl);
  await checkResetClearsSimulation(s, baseUrl);
  await checkNoticeOncePerVisit(s, baseUrl);
  await checkAllMetRequest(s, baseUrl);
  await checkAllMetPhd(s, baseUrl);
  await checkThreeGradAdminRequests(s, baseUrl);
  await checkTransferWaitsForFirstSemester(s, baseUrl);
  await checkCurrentSemester(s, baseUrl);
  await checkNotMetNearDeadline(s, baseUrl);
  await checkSummaryNamesReviewCourses(s, baseUrl);
  await checkCopyWindow(s, baseUrl);
  await checkMscseGradAdminReason(s, baseUrl);
  await checkNoteOnlyReviewRequest(s, baseUrl);
  await checkHalfCharacterReviewRequest(s, baseUrl);
  await checkTwoAdvisorsStep(s, baseUrl);
  await checkMscseExamples(s, baseUrl);
  await checkAdvisorDate(s, baseUrl);
  await checkFarEarlyEntryYear(s, baseUrl);
  await checkCourseTableFits(s, baseUrl);
  await checkUnreadableSetAside(s, baseUrl);
  await checkRefusalsAcrossSimulation(s, baseUrl);
  await checkWrongTypedFiles(s, baseUrl);
  await checkPrototypeNamedCourse(s, baseUrl);
  await checkImpossibleProbationDate(s, baseUrl);

  // The mid-degree Ph.D. record the checks below were written against — the
  // old "Load example" student, loaded as a saved file since the button went
  // (DGS 2026-10-17; scripts/e2e/example-record.mjs).
  await loadExampleRecord(s, 'phd');
  // The load toast says what the file says about itself — the day it was
  // saved and its course count (blue-team review 2026-10-17, U24) — and, the
  // device's record having held nothing, carries no Undo (U23).
  const firstLoad = JSON.parse(await s.evalJs(`JSON.stringify({ toasts: [...document.querySelectorAll('.toast')].map((t) => t.textContent), undo: !!document.querySelector('.toast .toast-action') })`));
  console.log('  first load:', JSON.stringify(firstLoad));
  if (firstLoad.undo || !firstLoad.toasts.some((t) => /^File loaded — saved [A-Z][a-z]+ \d{1,2}, \d{4} \(8 courses\)\.$/.test(t))) throw new Error('loading over an empty record must say when the file was saved, with no Undo: ' + JSON.stringify(firstLoad));
  await checkBand(s, 'app');
  await checkMark(s, 'app');
  await checkDockedBoxes(s);
  // Toasts keep clear of the floating boxes (blue-team review 2026-10-17,
  // U16): at desk width the stack sits LEFT of the boxes — the load toast's
  // right edge short of their left edge — while <html> carries `has-floats`.
  const toastClear = JSON.parse(await s.evalJs(`JSON.stringify((() => {
    const t = document.querySelector('.toast');
    const boxes = [...document.querySelectorAll('.attention.floating, .warnings.floating')].map((b) => b.getBoundingClientRect());
    const r = t?.getBoundingClientRect();
    return { width: window.innerWidth, hasFloats: document.documentElement.classList.contains('has-floats'), boxes: boxes.length, toastRight: r ? Math.round(r.right) : null, boxesLeft: boxes.length ? Math.round(Math.min(...boxes.map((b) => b.left))) : null };
  })())`));
  console.log('  toast vs floating boxes:', JSON.stringify(toastClear));
  if (!toastClear.hasFloats || toastClear.boxes === 0 || toastClear.toastRight === null) throw new Error('expected the load toast and a floating box after the load: ' + JSON.stringify(toastClear));
  if (toastClear.toastRight > toastClear.boxesLeft) throw new Error('at desk width the toast must sit left of the floating boxes: ' + JSON.stringify(toastClear));
  // Loading a record over one that holds entries carries Undo for 20 s (U23):
  // the M.S. example replaces the Ph.D. one, the toast says what went, and
  // Undo puts the Ph.D. record back — the same key, the same rows — with
  // focus on "Load a file". The drive then goes on with the Ph.D. record.
  const phdKey = await s.evalJs(`localStorage.getItem('cse-degree-audit/v1/student')`);
  const phdIds = await s.evalJs(`JSON.stringify([...document.querySelectorAll('table.courses .cid')].map((e) => e.textContent))`);
  await loadExampleRecord(s, 'mscse');
  const overwrote = JSON.parse(await s.evalJs(`JSON.stringify((() => { const t = document.querySelector('.toast.has-action'); return { text: t?.textContent ?? '', program: JSON.parse(localStorage.getItem('cse-degree-audit/v1/student') ?? '{}').program ?? '' }; })())`));
  console.log('  load over a record:', JSON.stringify(overwrote));
  if (overwrote.program !== 'mscse' || !/^File loaded — saved [A-Z][a-z]+ \d{1,2}, \d{4} \(8 courses\)\. It replaced the 8 courses that were on this device\. Undo$/.test(overwrote.text)) throw new Error('loading over a record must say what it replaced and offer Undo: ' + JSON.stringify(overwrote));
  await s.shotElement('load-undo-toast', '.toast.has-action');
  // An Undo made on the loaded file goes with it (red-team RT-150): a course
  // removed from the file, then the load undone, leaves no course Undo that
  // would splice the file's row into the record put back.
  await s.evalJs(`document.querySelector('[data-key="course.1.remove"]').click()`);
  await s.waitFor(`[...document.querySelectorAll('.toast.has-action')].some((t) => / removed\./.test(t.textContent))`);
  await s.evalJs(`[...document.querySelectorAll('.toast.has-action')].find((t) => t.textContent.startsWith('File loaded')).querySelector('.toast-action').click()`);
  await s.waitFor(`document.querySelector('.program-name')?.textContent.includes('Ph.D.')`);
  await s.settle(300);
  const leftover = await s.evalJs(`JSON.stringify([...document.querySelectorAll('.toast.has-action')].map((t) => t.textContent))`);
  if (leftover !== '[]') throw new Error('undoing the load must drop every Undo made on the loaded file (RT-150): ' + leftover);
  console.log('  undoing the load dropped the Undo of a course removed from the loaded file');
  const undone = JSON.parse(await s.evalJs(`JSON.stringify({ key: localStorage.getItem('cse-degree-audit/v1/student'), ids: [...document.querySelectorAll('table.courses .cid')].map((e) => e.textContent), focus: document.activeElement?.dataset?.key ?? '', rings: document.querySelectorAll('.next-step-ring').length })`));
  if (undone.key !== phdKey || JSON.stringify(undone.ids) !== phdIds || undone.focus !== 'tools.load' || undone.rings > 0) throw new Error('Undo must put the replaced record back exactly, focus "Load a file" and highlight nothing: ' + JSON.stringify({ ...undone, key: undone.key === phdKey ? 'same' : 'DIFFERENT' }));
  console.log('  Undo put the Ph.D. record back (same key, same rows), focus on Load a file');
  if (await s.evalJs(`!!document.querySelector('.dial .dial-arc-overdue')`)) {
    throw new Error('a student who is simply not finished must not see a red dial');
  }
  // No "Does not apply" card, and no group heading left without a card (DGS
  // 2026-10-05: "When something is 'does not apply', hide it and do not show
  // it"). The example has no transfer course, so its transfer row is one.
  const hidden = JSON.parse(await s.evalJs(`JSON.stringify({
    pills: [...document.querySelectorAll('.req .pill')].filter((p) => p.textContent.trim() === 'Does not apply').length,
    emptyHeads: [...document.querySelectorAll('h3.group-head')].filter((h) => { let n = h.nextElementSibling; if (n?.classList.contains('group-intro')) n = n.nextElementSibling; /* the dates group's one sentence, 2026-12-19 */ return !(n && n.classList.contains('req')); }).map((h) => h.textContent),
    transferCard: !!document.getElementById('req-phd-transfer'),
  })`));
  if (hidden.pills > 0 || hidden.emptyHeads.length > 0 || hidden.transferCard) throw new Error('a row that does not apply must not be shown: ' + JSON.stringify(hidden));
  // The steps after the coursework (DGS 2026-12-19): one group, last, under
  // its heading and its one sentence — four cards on the Ph.D. tab, each with
  // a title and a date, none with a pill, a state colour or a deadline alert.
  const dates = JSON.parse(await s.evalJs(`JSON.stringify((() => {
    const heads = [...document.querySelectorAll('h3.group-head')];
    const head = heads.find((h) => h.textContent.trim() === 'Dates to keep in mind — not checked on this page');
    const cards = [...document.querySelectorAll('.req.req-date')];
    return {
      last: !!head && heads[heads.length - 1] === head,
      intro: head?.nextElementSibling?.classList.contains('group-intro') ? head.nextElementSibling.textContent : '',
      cards: cards.map((c) => ({ id: c.id, title: c.querySelector('.req-title')?.textContent ?? '', due: c.querySelector('.chip.d-dateline')?.textContent ?? '', pills: c.querySelectorAll('.pill').length, alerts: c.querySelectorAll('.chip.deadline:not(.d-dateline)').length, states: [...c.classList].filter((k) => /^s-|^req-(overdue|duesoon|notstarted)/.test(k)) })),
      afterAll: cards.length > 0 && [...document.querySelectorAll('.req')].slice(-cards.length).every((c) => c.classList.contains('req-date')),
    };
  })())`));
  console.log('  dates to keep in mind:', JSON.stringify(dates.cards.map((c) => [c.title, c.due])));
  const WANT_DATES = ['req-phd-qualifier-research', 'req-phd-candidacy', 'req-phd-candidacyAdmission', 'req-phd-timeLimit'];
  if (!dates.last || !dates.afterAll || dates.intro !== 'This page checks your courses. The steps below are tracked by you, your advisor and the Grad Admin — the page shows when each is due and does not know whether it is done.') throw new Error('the date lines are one group, last, under their heading and its sentence: ' + JSON.stringify({ last: dates.last, afterAll: dates.afterAll, intro: dates.intro }));
  if (JSON.stringify(dates.cards.map((c) => c.id)) !== JSON.stringify(WANT_DATES) || dates.cards.some((c) => !/^Due (by|before) /.test(c.due) || !/ \(approximate\)$/.test(c.due) || c.pills !== 0 || c.alerts !== 0 || c.states.length !== 0)) throw new Error('each date line shows a title and when it is due — no pill, state or alert: ' + JSON.stringify(dates.cards));
  for (const gone of ['req-phd-rcr', 'req-phd-dissertation-defense', 'req-phd-dissertation-submitted']) if (await s.evalJs(`!!document.getElementById('${gone}')`)) throw new Error('a row the page no longer has is on it: ' + gone);
  // …and the boxes that went with the checks are not under Milestones.
  const goneBoxes = await s.evalJs(`JSON.stringify(['researchQualifierPassed', 'researchQualifierFailed', 'rcrTrainingCompleted', 'candidacyAdmitted', 'defensePassed', 'dissertationSubmitted'].filter((k) => document.querySelector('[data-key="milestone.' + k + '"]')))`);
  if (goneBoxes !== '[]') throw new Error('Milestones still has a box for a step the page does not check: ' + goneBoxes);
  await s.evalJs(`[...document.querySelectorAll('h3.group-head')].pop()?.scrollIntoView({ block: 'start' })`);
  await s.settle(200);
  await s.shot('app-dates-to-keep-in-mind');
  await s.evalJs(`window.scrollTo(0, 0)`);
  console.log('  no "Does not apply" card and no empty group heading');
  // The review card is shown all the time, its button inactive until a course
  // needs a decision (DGS 2026-10-16): the example has nothing to review.
  const reviewIdle = JSON.parse(await s.evalJs(`JSON.stringify((() => { const card = document.querySelector('#dgs-review'); const b = card?.querySelector('[data-key="review.copy"]'); return { shown: !!card, idle: !!card?.classList.contains('is-idle'), head: card?.querySelector('h2')?.textContent ?? '', inactive: b?.getAttribute('aria-disabled') ?? null, label: b?.textContent ?? '', reason: b?.getAttribute('title') ?? '', hint: card?.querySelector('p.hint')?.textContent ?? '', lines: card?.querySelectorAll('.review-line').length ?? -1 }; })())`));
  console.log('  review card, nothing to review:', JSON.stringify({ ...reviewIdle, reason: reviewIdle.reason.slice(0, 70) }));
  if (!reviewIdle.shown || !reviewIdle.idle || reviewIdle.head !== 'Ask the DGS to review 0 courses' || reviewIdle.inactive !== 'true' || reviewIdle.label !== 'Initiate the review request' || !/^Nothing for the DGS to review yet\. This becomes active when a course needs the DGS’s decision — /.test(reviewIdle.reason) || !/^Nothing to review yet — a request is needed only when a course needs the DGS’s decision: /.test(reviewIdle.hint) || reviewIdle.lines !== 0) throw new Error('the review card must be shown, inactive, saying why: ' + JSON.stringify(reviewIdle));
  await s.shotElement('dgs-review-idle', '#dgs-review');
  await checkSectionChip(s, '[data-key="secref.coursework"]', 'Course Requirements.*twenty-four \\(24\\) credit hours of regular courses', 'Coursework card, CSE §4.2');
  // The deadline alert (DGS 2026-09-28): the example entered last fall, so
  // its qualifier's four semesters end next semester — the pill says so in
  // words, in its own colour, and the chip under it carries the same state.
  const dueSoon = JSON.parse(await s.evalJs(`JSON.stringify([...document.querySelectorAll('.req:has(.pill.s-duesoon)')].map((req) => ({
    title: req.querySelector('.req-title')?.textContent.trim().slice(0, 40), pill: req.querySelector('.pill').textContent, chip: req.querySelector('.chip.deadline')?.className,
  })))`));
  console.log('  due-soon rows:', JSON.stringify(dueSoon));
  if (dueSoon.length === 0 || !dueSoon.every((r) => /^(In progress|Not met) · due (this|next) semester$/.test(r.pill) && /d-due_soon/.test(r.chip ?? ''))) throw new Error('the example must show the deadline alert on its qualifier row: ' + JSON.stringify(dueSoon));
  if (!(await s.evalJs(`!!document.querySelector('.pill.s-duesoon.s-in_progress, .pill.s-duesoon.s-unmet')`))) throw new Error('the alert colours the pill on top of its status class');
  await s.evalJs(`document.querySelector('.req:has(.pill.s-duesoon)').id = 'shot-due-soon'`);
  await s.shotElement('due-soon-row', '#shot-due-soon');
  // Every requirement a course feeds, under its credit sentence (2026-09-08):
  // one course routinely serves several, and the sentence names only the pool.
  const feeds = JSON.parse(await s.evalJs(`JSON.stringify((() => {
    const rows = [...document.querySelectorAll('table.courses tr')].map((tr) => ({
      id: tr.querySelector('.cid')?.textContent ?? '',
      now: [...tr.querySelectorAll('.counts-toward.now .req-link')].map((a) => ({ t: a.textContent, href: a.getAttribute('href') })),
      later: [...tr.querySelectorAll('.counts-toward.later .req-link')].map((a) => a.textContent),
    })).filter((r) => r.id);
    const targets = rows.flatMap((r) => r.now.map((n) => n.href)).filter((h) => !!document.querySelector(h));
    return { rows, linksResolve: targets.length, linkCount: rows.reduce((n, r) => n + r.now.length, 0) };
  })())`));
  const richest = feeds.rows.reduce((best, r) => (r.now.length > best.now.length ? r : best), { now: [], id: '' });
  console.log('  counts toward:', richest.id, JSON.stringify(richest.now.map((n) => n.t)));
  if (richest.now.length < 3) throw new Error('a course must name every requirement it feeds: ' + JSON.stringify(feeds.rows));
  if (!richest.now.some((n) => /^Core: /.test(n.t))) throw new Error('the §4.4.1 area a course covers must be named: ' + JSON.stringify(richest.now));
  // Short names (DGS 2026-09-08): the full requirement title is the tooltip.
  const longest = Math.max(...richest.now.map((n) => n.t.length));
  if (longest > 32) throw new Error('a requirement name in the list is too long for the cell: ' + JSON.stringify(richest.now.map((n) => n.t)));
  if (feeds.linksResolve !== feeds.linkCount) throw new Error(`${feeds.linkCount - feeds.linksResolve} requirement links do not resolve`);
  if (!feeds.rows.some((r) => r.later.length > 0)) throw new Error('an in-progress course must say what it WILL count toward');

  // A course that can count for ANY specialization group says which group is
  // worth choosing, from what the student's other courses already cover.
  const groups = JSON.parse(await s.evalJs(`JSON.stringify((() => {
    const sel = document.querySelector('table.courses select[data-key$=".group"]');
    if (!sel) return null;
    const tr = sel.closest('tr');
    return {
      labels: [...sel.querySelectorAll('optgroup')].map((g) => g.label),
      needed: [...(sel.querySelector('optgroup')?.children ?? [])].map((o) => o.textContent),
      covered: [...(sel.querySelectorAll('optgroup')[1]?.children ?? [])].map((o) => o.textContent),
      hint: tr?.querySelector('.group-hint')?.textContent ?? null,
    };
  })())`));
  console.log('  specialization choice:', JSON.stringify(groups));
  if (!groups || groups.labels[0] !== 'Groups you still need' || groups.labels[1] !== 'Already covered by another course') {
    throw new Error('a flexible course must sort its groups by what is still needed: ' + JSON.stringify(groups));
  }
  if (groups.needed.length === 0 || groups.covered.length === 0) throw new Error('the example should have both kinds: ' + JSON.stringify(groups));

  // A disclosure the student opened survives the next edit (2026-09-08):
  // render() rebuilds the DOM. Since 2026-10-03 the disclosure is a card's
  // "Relevant Policies" (was "Details" until 2026-10-04; the rule, the reasons, the next steps — DGS: the card shows
  // only what is satisfied by what). The edit is a harmless full-time-term
  // tick, put back straight afterwards.
  await s.evalJs(`document.querySelector('details.req-more > summary')?.click()`);
  await s.waitFor(`document.querySelector('details.req-more[open]')`);
  const moreKey = await s.evalJs(`document.querySelector('details.req-more[open]')?.dataset?.key ?? ''`);
  await s.evalJs(`document.querySelector('.ft-terms input[type="checkbox"]')?.click()`);
  await s.waitFor(`document.querySelectorAll('.req').length > 5`);
  const reopened = await s.evalJs(`document.querySelector('details.req-more[data-key="${moreKey}"]')?.open === true`);
  console.log('  disclosure after an edit: still open =', reopened, '(opened:', moreKey + ')');
  if (reopened !== true) throw new Error('an opened card Details must survive the next edit: ' + moreKey);
  // "Does this look wrong? Tell the DGS" (DGS 2026-10-11, item 18): last in
  // every card's fold, a mailto naming the requirement and the stamp.
  const problem = JSON.parse(await s.evalJs(`JSON.stringify({
    href: document.querySelector('details.req-more[data-key="${moreKey}"] .req-problem a[href^="mailto:"]')?.getAttribute('href') ?? '',
    links: document.querySelectorAll('.req .req-more .req-problem a[href^="mailto:"]').length,
    cards: document.querySelectorAll('.req .req-more').length,
  })`));
  const problemBody = problem.href ? (new URL(problem.href).searchParams.get('body') ?? '') : '';
  if (problem.links !== problem.cards || !/^Requirement: .+ — [a-z]+\.[A-Za-z.]+$/m.test(problemBody) || !/^The page shows: .+\nResult code, for the DGS: (met|unmet|in_progress|needs_dgs_review|cannot_evaluate|not_applicable)\b/m.test(problemBody) || !/^Checked with: course rules [0-9a-f]{8} /m.test(problemBody)) throw new Error('every card fold must end with the "Does this look wrong?" mailto, naming the requirement and the stamp: ' + JSON.stringify({ ...problem, problemBody }));
  console.log(`  "Does this look wrong?": a mailto in each of ${problem.cards} card folds — ${problemBody.split('\n').find((l) => l.startsWith('Requirement:'))}`);
  // An allowance card shows a meter in the pill's place, and its email names
  // that meter, not "Met" (red-team RT-308).
  const allowances = JSON.parse(await s.evalJs(`JSON.stringify([...document.querySelectorAll('.req')].filter((c) => c.querySelector('.allowance-meter .bar')).map((c) => ({ meter: c.querySelector('.allowance-meter').textContent, body: new URL(c.querySelector('.req-problem a[href^="mailto:"]')?.getAttribute('href') ?? 'mailto:x').searchParams.get('body') ?? '' })))`));
  const misnamed = allowances.filter((a) => !a.body.includes('\nThe page shows: ' + a.meter + '\nResult code, for the DGS: '));
  if (allowances.length === 0 || misnamed.length > 0) throw new Error('an allowance card’s email names its meter (RT-308): ' + JSON.stringify({ allowances: allowances.length, misnamed: misnamed.map((a) => [a.meter, a.body.split('\n').find((l) => l.startsWith('The page shows:'))]) }));
  console.log(`  allowance emails name their meter: ${allowances.map((a) => a.meter).join(', ')}`);
  await s.evalJs(`document.querySelector('.ft-terms input[type="checkbox"]')?.click()`); // put it back
  await s.waitFor(`document.querySelectorAll('.req').length > 5`);
  await s.evalJs(`document.querySelector('details.req-more[data-key="${moreKey}"] > summary')?.click()`); // and close it again
  await s.waitFor(`!document.querySelector('details.req-more[data-key="${moreKey}"]')?.open`);
  await s.shot('app-example-phd');
  await checkCardStripes(s, ['due']);
  await checkNotMetRed(s, 'the example', { least: 1 });

  // The exam's coursework carries marks (DGS 2026-10-06: "it's hard to
  // see what are met and what are not met"): a met one ✓ and an open one, each
  // with its mark in the bullet's place and a word for screen readers. They
  // sat on the admission card until 2026-12-19; the exam's line under "Dates
  // to keep in mind" keeps them — its coursework is still the page's to
  // check — and the admission's line lists its conditions without judging one.
  const checks = JSON.parse(await s.evalJs(`JSON.stringify([...document.querySelectorAll('#req-phd-candidacy li.check')].map((li) => ({ cls: li.className, glyph: li.querySelector('.mark [aria-hidden]')?.textContent ?? '', word: li.querySelector('.mark .visually-hidden')?.textContent ?? '' })))`));
  console.log('  the exam’s coursework conditions:', checks.map((c) => c.glyph + ' ' + c.word.trim()).join(' · '));
  // Three: regular credits, core knowledge (its three areas one line since
  // 2026-10-27), specialization. (The advisor's was the fourth until
  // 2026-12-19: the advisor card checks that.)
  if (checks.length !== 3 || !checks.some((c) => c.cls.includes('check-met') && c.glyph === '✓') || !checks.some((c) => !c.cls.includes('check-met'))) throw new Error('the exam’s coursework marks: ' + JSON.stringify(checks));
  const admissionMarks = await s.evalJs(`document.querySelectorAll('#req-phd-candidacyAdmission li.check, #req-phd-candidacyAdmission .mark').length`);
  if (admissionMarks !== 0) throw new Error('the admission’s line judges no condition: ' + admissionMarks + ' mark(s)');
  await s.evalJs(`document.getElementById('req-phd-candidacy')?.scrollIntoView({ block: 'start' })`);
  await s.shot('app-condition-marks');

  // "Oral Candidacy Exam (OCE)" in full once on the page (plus the glossary,
  // which keeps the full term), then "OCE" (DGS 2026-09-06 evening). No group
  // heading names the exam since 2026-12-19: the candidacy cards' own group
  // went with their checks, and the exam's line sits under "Dates to keep in
  // mind" (a heading would still keep the full name — DGS 2026-10-06). The
  // line's own title is the label over the exam now, so it is spelled out as
  // that heading was and is not the page's "first mention" either. So is the
  // fact on the MSCSE along the way's card, which says what the row waits for
  // (2026-12-24): it is spelled out there, once, whatever stands above it.
  const oce = JSON.parse(await s.evalJs(`JSON.stringify((() => {
    const all = document.querySelector('#app').textContent;
    const gl = document.querySelector('details.glossary')?.textContent ?? '';
    const heads = [...document.querySelectorAll('h3.group-head')].map((h) => h.textContent).join(' ');
    const titles = [...document.querySelectorAll('.req-date .req-title')].map((h) => h.textContent).join(' | ');
    const waits = document.querySelector('#req-phd-msAlongTheWay .req-detail')?.textContent ?? '';
    const count = (t) => t.split('Oral Candidacy Exam (OCE)').length - 1;
    return { page: count(all) - count(gl) - count(heads) - count(titles) - count(waits), alongTheWay: count(waits), glossary: count(gl), heading: count(heads), title: document.querySelector('#req-phd-candidacy .req-title')?.textContent ?? '', short: (all.match(/\\bOCE\\b/g) ?? []).length };
  })())`));
  console.log('  OCE mentions — page (outside the glossary, headings, the date line’s title and the along-the-way card’s fact):', oce.page, '| along the way:', oce.alongTheWay, '| glossary:', oce.glossary, '| group heading:', oce.heading, '| the line’s title:', oce.title, '| short "OCE":', oce.short);
  if (oce.page !== 1 || oce.alongTheWay > 1 || oce.glossary !== 1 || oce.heading !== 0 || oce.title !== 'Oral Candidacy Exam (OCE)' || oce.short < 3) throw new Error('OCE first-mention rule: ' + JSON.stringify(oce));
  // The acronym is given where the name first appears: no bare "Oral
  // Candidacy Exam" comes before it outside the glossary (the line under the
  // dial names the exam too, and can be the first mention).
  const bareFirst = await s.evalJs(`(() => { const gl = document.querySelector('details.glossary'); const w = document.createTreeWalker(document.querySelector('#app'), 4); for (let n = w.nextNode(); n; n = w.nextNode()) { if (gl?.contains(n) || n.parentElement?.closest('.print-header, select, textarea, script, style')) continue; const i = n.nodeValue.indexOf('Oral Candidacy Exam'); if (i >= 0) return n.nodeValue.slice(i, i + 25).startsWith('Oral Candidacy Exam (OCE)') ? '' : n.nodeValue.slice(Math.max(0, i - 40), i + 60); } return ''; })()`);
  if (bareFirst) throw new Error('the exam’s first mention gives its acronym: ' + bareFirst);

  // Seminar, research and project credits count toward the total "but not
  // toward the regular-course credits" — never "toward the total only": the
  // project credits and the first-year seminars are required in their own
  // right (policy review round 4, P4-text-5; DGS 2026-10-12).
  const regularWords = JSON.parse(await s.evalJs(`JSON.stringify({
    key: document.querySelector('.course-key')?.textContent ?? '',
    glossary: [...document.querySelectorAll('details.glossary dt, details.glossary dd, details.glossary li, details.glossary p')].map((e) => e.textContent).join(' '),
  })`));
  console.log('  coursework key:', regularWords.key.replace(/^.*?Regular courses/, 'Regular courses'));
  if (/total only/.test(regularWords.key) || !/total but not toward the regular-course credits/.test(regularWords.key)) throw new Error('the coursework key must not say "total only": ' + regularWords.key);
  if (/count toward the total only/.test(regularWords.glossary) || !/required in their own right: the first-year research seminars \((?:CSE )?§4\.2\)/.test(regularWords.glossary)) throw new Error('the glossary’s Regular course entry (Ph.D.): ' + (/Regular course.{0,300}/.exec(regularWords.glossary)?.[0] ?? regularWords.glossary.slice(0, 400)));

  // A Ph.D. student who already holds Notre Dame's own master's (DGS
  // 2026-09-09): §4.5 cannot award a degree twice. Since 2026-09-22 that fact
  // is an answer in the earlier-degrees questions (Change, on the standing
  // card): answering "the MSCSE at Notre Dame" takes the along-the-way row out
  // of the report, answering "No" brings it back.
  const msRow = () => `!!document.getElementById('req-phd-msAlongTheWay')`;
  if ((await s.evalJs(msRow())) !== true) throw new Error('the §4.5 along-the-way row should be in the report for the example');
  // What the award needs is on the card itself, right above what is earned so
  // far, both at Notre Dame (DGS 2026-12-28), and not only behind Relevant Policies.
  const awardCard = JSON.parse(await s.evalJs(`JSON.stringify((() => { const row = document.querySelector('#req-phd-msAlongTheWay'); const box = row.querySelector('.req-detail'); return { shown: box.offsetParent !== null && !box.closest('details:not([open])'), facts: [...(box.matches('ul') ? box.children : [box])].map((n) => n.textContent) }; })())`));
  console.log('  along the way, on the card:', JSON.stringify(awardCard.facts));
  if (!awardCard.shown || awardCard.facts[0] !== 'Must be taken at Notre Dame: 24 credits of regular courses and 6 credits of research.' || !/^Earned at Notre Dame so far: [\d.]+ credits? of regular courses and [\d.]+ credits? of research\.$/.test(awardCard.facts[1] ?? '')) throw new Error('the along-the-way card must say what the award needs, then what is earned: ' + JSON.stringify(awardCard));
  const answerGraduate = async (value) => {
    await s.evalJs(`document.querySelector('[data-key="standing.background.change"]').click()`);
    await s.waitFor(`document.querySelector('dialog.background-dialog[open]')`);
    // The Notre Dame MSCSE answers ask about a degree elsewhere too
    // (P3-prior-programs-1/-2, 2026-10-07): "No" here, so Save is enabled.
    if (value.startsWith('nd-')) await s.evalJs(`document.querySelector('[data-key="background.graduate.nd"]').click()`);
    await s.evalJs(`(() => { document.querySelector('[data-key="background.graduate.${value}"]').click(); const no = document.querySelector('[data-key="background.alsoelsewhere.no"]'); if (no && !no.closest('fieldset').hidden) no.click(); document.querySelector('[data-key="background.save"]').click(); })()`);
    await s.waitFor(`!document.querySelector('dialog.background-dialog')`);
  };
  // Only the graduate answers the other answers leave possible are offered,
  // most probable first (DGS 2026-10-08): the example's bachelor's is from
  // another university, so "the MSCSE through the Integrated 4+1" is not;
  // under "Notre Dame — CSE" a "Yes" to the 4+1 hides the regular-master's
  // MSCSE and puts the finished 4+1 first, a "No" hides the 4+1 one; an answer
  // a later click rules out is dropped, and Save waits. The order checked is
  // the rows' order on the page, not the options' order in the code. Since
  // 2026-12-27 the four at Notre Dame are one “Yes, at Notre Dame”, with
  // “Which one?” just under it.
  await s.evalJs(`document.querySelector('[data-key="standing.background.change"]').click()`);
  await s.waitFor(`document.querySelector('dialog.background-dialog[open]')`);
  const shownGraduate = async () => JSON.parse(await s.evalJs(`JSON.stringify([...document.querySelectorAll('dialog.background-dialog [data-key^="background.graduate."]')].filter((i) => i.closest('label').offsetParent !== null).map((i) => i.dataset.key.slice('background.graduate.'.length)))`));
  const expectGraduate = async (want, after) => {
    const got = await shownGraduate();
    if (JSON.stringify(got) !== JSON.stringify(want)) throw new Error(`graduate options ${after}: ${JSON.stringify(got)}, expected ${JSON.stringify(want)}`);
  };
  const pressed = async () => JSON.parse(await s.evalJs(`JSON.stringify({ chosen: [...document.querySelectorAll('dialog.background-dialog [data-key^="background.graduate."]:checked')].map((i) => i.dataset.key.slice('background.graduate.'.length)), saveDisabled: document.querySelector('[data-key="background.save"]').disabled })`));
  await expectGraduate(['none', 'elsewhere', 'nd'], 'with a bachelor’s from another university');
  await s.evalJs(`document.querySelector('[data-key="background.graduate.nd"]').click()`);
  await expectGraduate(['none', 'elsewhere', 'nd', 'nd-mscse', 'nd-mscse-transfer', 'nd-other'], 'after “Yes, at Notre Dame”');
  const half = await pressed();
  if (JSON.stringify(half) !== JSON.stringify({ chosen: ['nd'], saveDisabled: true })) throw new Error('“Yes, at Notre Dame” alone is no answer yet: Save waits for “Which one?” — ' + JSON.stringify(half));
  await s.evalJs(`document.querySelector('[data-key="background.bachelors.nd-cse"]').click()`);
  await expectGraduate(['none', 'nd', 'nd-4plus1', 'nd-mscse', 'nd-mscse-transfer', 'nd-other', 'elsewhere'], 'with Notre Dame CSE and the 4+1 still open');
  await s.evalJs(`document.querySelector('[data-key="background.graduate.nd-mscse"]').click()`);
  await s.evalJs(`document.querySelector('[data-key="background.ndintegrated.yes"]').click()`);
  await expectGraduate(['nd', 'nd-4plus1', 'nd-mscse-transfer', 'nd-other', 'elsewhere'], 'after Yes to the 4+1 (no "No": the 4+1 is a graduate program started)');
  const dropped = await pressed();
  if (JSON.stringify(dropped) !== JSON.stringify({ chosen: ['nd'], saveDisabled: true })) throw new Error('a graduate answer the 4+1 answer rules out must be dropped, with Save waiting: ' + JSON.stringify(dropped));
  // Choosing the MSCSE through the 4+1 keeps the order (DGS 2026-10-08: it
  // went back to the open-4+1 order) and the 4+1 follow-up, answered Yes.
  await s.evalJs(`document.querySelector('[data-key="background.graduate.nd-4plus1"]').click()`);
  await expectGraduate(['nd', 'nd-4plus1', 'nd-mscse-transfer', 'nd-other', 'elsewhere'], 'after choosing the MSCSE through the 4+1');
  const stay = JSON.parse(await s.evalJs(`JSON.stringify((() => { const y = document.querySelector('[data-key="background.ndintegrated.yes"]'); return { yes: y.checked, shown: !y.closest('fieldset').hidden, chosen: document.querySelector('[data-key="background.graduate.nd-4plus1"]').checked }; })())`));
  if (!stay.yes || !stay.shown || !stay.chosen) throw new Error('choosing the MSCSE through the 4+1 keeps the 4+1 follow-up shown and at Yes: ' + JSON.stringify(stay));
  await s.evalJs(`document.querySelector('[data-key="background.ndintegrated.no"]').click()`);
  await expectGraduate(['none', 'nd', 'nd-mscse', 'nd-mscse-transfer', 'nd-other', 'elsewhere'], 'after No to the 4+1');
  if (JSON.stringify((await pressed()).chosen) !== JSON.stringify(['nd'])) throw new Error('No to the 4+1 must drop the MSCSE-through-the-4+1 answer');
  await s.evalJs(`document.querySelector('[data-key="background.cancel"]').click()`);
  await s.waitFor(`!document.querySelector('dialog.background-dialog')`);
  console.log('  earlier degrees: the graduate options follow the bachelor’s and 4+1 answers; an answer they rule out is dropped');
  await answerGraduate('nd-mscse');
  await s.waitFor(`!document.getElementById('req-phd-msAlongTheWay')`);
  console.log('  already holds the MSCSE (earlier-degrees answer) → the §4.5 along-the-way row is gone');
  await answerGraduate('none'); // put it back
  await s.waitFor(`!!document.getElementById('req-phd-msAlongTheWay')`);
  // A transfer from the MSCSE into the Ph.D. asks WHEN (DGS 2026-09-28): the
  // term goes on the emails' subject lines; the entry term is untouched.
  await s.evalJs(`document.querySelector('[data-key="standing.background.change"]').click()`);
  await s.waitFor(`document.querySelector('dialog.background-dialog[open]')`);
  await s.evalJs(`document.querySelector('[data-key="background.graduate.nd"]').click()`);
  await s.evalJs(`document.querySelector('[data-key="background.graduate.nd-mscse-transfer"]').click()`);
  const transferAsk = JSON.parse(await s.evalJs(`JSON.stringify((() => { const y = document.querySelector('[data-key="background.transferred.year"]'); const box = y?.closest('fieldset'); return { shown: !!box && !box.hidden, legend: box?.querySelector('legend')?.textContent.slice(0, 40) }; })())`));
  console.log('  transfer question:', JSON.stringify(transferAsk));
  if (!transferAsk.shown || !/^When did you transfer into the Ph\.D\./.test(transferAsk.legend)) throw new Error('choosing "transferred into the Ph.D." must ask for the transfer term: ' + JSON.stringify(transferAsk));
  await s.evalJs(`(() => { const se = document.querySelector('[data-key="background.transferred.season"]'); se.value = 'spring'; se.dispatchEvent(new Event('change')); const y = document.querySelector('[data-key="background.transferred.year"]'); y.value = '2027'; y.dispatchEvent(new Event('change')); })()`);
  // …and whether a degree elsewhere came too (policy review round 3,
  // P3-prior-programs-2; DGS 2026-10-07: option (a)): Save waits for the
  // answer, and a yes asks which degree and whether it was finished.
  const alsoAsk = JSON.parse(await s.evalJs(`JSON.stringify((() => { const box = document.querySelector('[data-key="background.alsoelsewhere.yes"]')?.closest('fieldset'); return { shown: !!box && !box.hidden, legend: box?.querySelector('legend')?.textContent ?? '', saveDisabled: document.querySelector('[data-key="background.save"]').disabled }; })())`));
  console.log('  degree-elsewhere question:', JSON.stringify(alsoAsk));
  if (!alsoAsk.shown || alsoAsk.legend !== 'Did you also start a graduate degree at another university, finished or not?' || !alsoAsk.saveDisabled) throw new Error('the transfer answer must ask about a degree elsewhere before Save: ' + JSON.stringify(alsoAsk));
  await s.evalJs(`document.querySelector('[data-key="background.alsoelsewhere.yes"]').click()`);
  const finishedAsk = await s.evalJs(`(() => { const box = document.querySelector('[data-key="background.finished.yes"]')?.closest('fieldset'); return !!box && !box.hidden && document.querySelector('[data-key="background.save"]').disabled; })()`);
  if (finishedAsk !== true) throw new Error('a yes must ask whether the degree was finished before Save');
  await s.evalJs(`document.querySelector('[data-key="background.finished.yes"]').click()`);
  // …and which degree it was (DGS 2026-12-08): Save waits for it too.
  if (!(await s.evalJs(`document.querySelector('[data-key="background.save"]').disabled && !document.querySelector('[data-key="background.elsewheredegree.masters"]').closest('fieldset').hidden`))) throw new Error('a degree elsewhere must ask "Which degree was it?" before Save');
  await s.evalJs(`document.querySelector('[data-key="background.elsewheredegree.masters"]').click()`);
  await s.shot('background-transfer-also-elsewhere');
  await s.evalJs(`document.querySelector('[data-key="background.save"]').click()`);
  await s.waitFor(`!document.querySelector('dialog.background-dialog')`);
  const bgLine = await s.evalJs(`document.querySelector('[data-key="standing.background"]')?.textContent ?? ''`);
  if (!/finished, at another university; and transferred into the Ph\.D\. from the Notre Dame MSCSE in Spring 2027/.test(bgLine)) throw new Error('the standing line must name the degree elsewhere and the transfer term: ' + bgLine);
  console.log('  standing line:', bgLine.slice(0, 160));
  // The dialog opens after the clipboard write: wait for it.
  await s.evalJs(`document.querySelector('[data-key="save.copy"]').click()`);
  await s.waitFor(`!!document.querySelector('dialog.copy-check')`);
  const advSubject = await s.evalJs(`document.querySelector('dialog.copy-check .copy-subject')?.textContent ?? ''`);
  const advMail = decodeURIComponent(await s.evalJs(`document.querySelector('dialog.copy-check [data-key="copy.email"]')?.getAttribute('href') ?? ''`));
  if (/attach your transcript/.test(advMail) || !/Then send\.\]/.test(advMail)) throw new Error('the advisor summary has no attach step: its email-app placeholder ends “Then send.” (RT-191): ' + advMail.slice(-160));
  await s.evalJs(`document.querySelector('[data-key="copy.ok"]').click()`);
  await s.waitFor(`!document.querySelector('dialog.copy-check')`);
  console.log('  advisor subject with the transfer:', advSubject);
  if (!/^Subject: Degree self-check — Ph\.D\. \(transferred Spring 2027 from the Notre Dame MSCSE, entered Fall \d{4}\) — /.test(advSubject)) throw new Error('the subject must carry the transfer (DGS 2026-09-28): ' + advSubject);
  await answerGraduate('none'); // put it back
  await s.waitFor(`!!document.getElementById('req-phd-msAlongTheWay')`);

  // Manual course from another university (2026-09-06 evening): the University
  // box offers the ExternalCourses tab's universities and Title-Cases what is
  // typed; Level has two choices; the course lands under its heading.
  const form = JSON.parse(await s.evalJs(`JSON.stringify((() => {
    const origin = document.querySelector('[data-key="course.new.origin"]'); origin.value = 'transfer'; origin.dispatchEvent(new Event('change'));
    const uni = document.querySelector('[data-key="course.new.institution"]');
    const options = [...document.querySelectorAll('#known-universities option')].map(o => o.value);
    uni.value = 'example institute of technology'; uni.dispatchEvent(new Event('change'));
    const typed = uni.value;
    if (options.length > 0) { uni.value = options[0].toLowerCase(); uni.dispatchEvent(new Event('change')); }
    const known = uni.value;
    return { list: uni.getAttribute('list'), options, typed, known, levels: [...document.querySelector('[data-key="course.new.level"]').options].map(o => o.value + '=' + o.textContent) };
  })())`));
  console.log('  university box:', form.list, '|', form.options.length, 'known |', JSON.stringify(form.typed), JSON.stringify(form.known), '| levels:', JSON.stringify(form.levels));
  if (form.list !== 'known-universities' || form.typed !== 'Example Institute of Technology') throw new Error('university box: ' + JSON.stringify(form));
  if (form.options.length > 0 && form.known !== form.options[0]) throw new Error('a known university typed in lower case must come back in its list spelling: ' + JSON.stringify(form));
  if (form.levels.length !== 2 || !form.levels[0].startsWith('=Grad student — after') || !form.levels[1].startsWith('bachelors=UG student — before')) throw new Error('level options: ' + JSON.stringify(form.levels));
  await s.evalJs(`(() => { const uni = document.querySelector('[data-key="course.new.institution"]'); uni.value = 'example institute of technology'; uni.dispatchEvent(new Event('change')); const id = document.querySelector('[data-key="course.new.id"]'); id.value = 'CS 53000'; id.dispatchEvent(new Event('change')); document.querySelector('[data-key="course.new.add"]').click(); })()`);
  // Sections carry their document since 2026-10-03 ("CSE §5.2").
  await s.waitFor(`[...document.querySelectorAll('h3.subhead')].some(h => h.textContent === 'Example Institute of Technology — graduate coursework (CSE §5.2)')`);
  console.log('  a hand-typed course from another university lands under its Title-Cased heading');
  await s.evalJs(`(() => { const c = [...document.querySelectorAll('.card')].find(c => c.querySelector('h2')?.textContent.includes('Coursework')); c.id = 'shot-coursework'; })()`);
  await s.shotElement('manual-transfer-course', '#shot-coursework');
  // The next course form starts from the last entry (blue-team review
  // 2026-10-17, U11): Where, University and Taken as stay as they were, so a
  // batch from one university is not re-picked row by row; number and title
  // are empty and the grade is In progress again, so nothing is added by
  // accident.
  const seeded = JSON.parse(await s.evalJs(`JSON.stringify((() => { const v = (k) => document.querySelector('[data-key="course.new.' + k + '"]'); const shown = (k) => v(k).getClientRects().length > 0; return { origin: v('origin').value, institution: v('institution').value, institutionShown: shown('institution'), level: v('level').value, levelShown: shown('level'), id: v('id').value, title: v('title').value, grade: v('grade').value }; })())`));
  console.log('  the form after Add:', JSON.stringify(seeded));
  if (seeded.origin !== 'transfer' || seeded.institution !== 'Example Institute of Technology' || !seeded.institutionShown || !seeded.levelShown || seeded.level !== '' || seeded.id !== '' || seeded.title !== '' || seeded.grade !== 'IP') throw new Error('after Add the form must start from the last entry’s Where, University and Taken as, the rest empty: ' + JSON.stringify(seeded));
  await s.evalJs(`[...document.querySelectorAll('table.courses tr')].find(tr => tr.querySelector('.cid')?.textContent === 'CS 53000').querySelector('button.remove').click()`);
  await s.waitFor(`![...document.querySelectorAll('table.courses .cid')].some(e => e.textContent === 'CS 53000')`);

  // The Ph.D. tab cites §3 only where it must (DGS 2026-09-11): the §3.5 track
  // note, and the MSCSE-along-the-way row, which is §3.2's degree. Anything
  // else citing §3 on this page is a leak.
  {
    const tabs = JSON.parse(await s.evalJs(`JSON.stringify([...document.querySelectorAll('.tabs button')].map(b => b.textContent.trim()))`));
    // A citation of the Graduate School's Academic Code or the DGS Handbook is
    // not the CSE handbook's §3 (policy review 2026-10-03): strip those first.
    const cse = (l) => l.replace(/(?:Academic Code|DGS Handbook) §\d+(?:\.\d+)*/g, '');
    const lines = (await s.evalJs(`document.querySelector('#app').innerText`)).split('\n').map((l) => l.trim()).filter((l) => /§3(\.\d)*\b/.test(cse(l)) && !tabs.includes(l));
    const allowed = (l) => /§3\.5/.test(l) || /along the way/i.test(l) || /Sections 3 and 4|Section 3 of the/.test(l) === false && /MSCSE/.test(l) && /§3\.2/.test(l);
    const leaks = lines.filter((l) => !allowed(l));
    if (leaks.length) throw new Error('the Ph.D. tab cites §3 where it need not:\n  ' + leaks.slice(0, 6).join('\n  '));
    console.log('  Ph.D. tab: §3 appears only where necessary (' + lines.length + ' line(s), all allowed)');
    // …and the decider is the DGS: "ADGS" appears only in the contact card (DGS 2026-09-11).
    const adgs = (await s.evalJs(`(() => { const c = document.querySelector('#app').cloneNode(true); c.querySelectorAll('.contact-card, details.glossary').forEach(e => e.remove()); return c.textContent; })()`));
    if (/ADGS/.test(adgs)) throw new Error('the Ph.D. tab must not send the student to the ADGS');
    const reviewHead = await s.evalJs(`document.querySelector('.dgs-review h2')?.textContent ?? ''`);
    if (!/^Ask the DGS to review/.test(reviewHead)) throw new Error('the review card (always shown since 2026-10-16) must address the DGS on the Ph.D. tab: ' + reviewHead);
    console.log('  Ph.D. tab: every decision goes to the DGS');
  }

  // A choice the page can make for the student, it makes (DGS 2026-09-12,
  // red-team F2): un-assign the example's flexible course and the page
  // re-assigns it to the group that covers the most, saying so in a toast.
  {
    const rowIndex = await s.evalJs(`[...document.querySelectorAll('table.courses tr')].findIndex(tr => tr.querySelector('.cid')?.textContent === 'CSE 60876') - 1`);
    await s.evalJs(`(() => { const sel = document.querySelector('[data-key="course.${rowIndex}.group"]'); sel.value = ''; sel.dispatchEvent(new Event('change')); })()`);
    await s.waitFor(`document.querySelector('[data-key="course.${rowIndex}.group"]')?.value !== ''`);
    const refilled = await s.evalJs(`document.querySelector('[data-key="course.${rowIndex}.group"]').value`);
    const autoToast = await s.evalJs(`document.querySelector('.toast.auto-notice')?.textContent ?? ''`);
    if (!/chosen automatically to cover the most distinct groups/.test(autoToast)) throw new Error('un-assigning a flexible course must be re-filled with a notice: ' + autoToast);
    if (!/CSE 60876 →/.test(autoToast)) throw new Error('the notice must name the course and group: ' + autoToast);
    console.log('  flexible course re-assigned automatically → ' + refilled + ' (toast shown)');
  }

  // Course ids are read case- and space-insensitively (DGS 2026-09-11): a
  // hand-typed "cse60641" is the sheet's CSE 60641, not a non-CSE course.
  await s.evalJs(`(() => { const o = document.querySelector('[data-key="course.new.origin"]'); o.value = 'nd'; o.dispatchEvent(new Event('change')); const id = document.querySelector('[data-key="course.new.id"]'); id.value = 'cse60641'; id.dispatchEvent(new Event('change')); })()`);
  const canon = await s.evalJs(`document.querySelector('[data-key="course.new.id"]').value + ' | ' + document.querySelector('[data-key="course.new.title"]').value`);
  console.log('  “cse60641” typed →', canon);
  if (!/^CSE 60641 \| .+/.test(canon)) throw new Error('a lower-case, unspaced id must resolve to the sheet row: ' + canon);
  await s.evalJs(`(() => { const id = document.querySelector('[data-key="course.new.id"]'); id.value = ''; id.dispatchEvent(new Event('change')); })()`);

  // Enter adds the course (blue-team review 2026-10-17, U9): the add-course
  // form is a <form>, so the keyboard's return key submits it — once, after
  // the number box's change handler has filled the title. Typed as a student
  // types: the browser fires change on Enter only for a user edit, not for a
  // value set by script. The keyDown carries text '\r' so Chrome raises the
  // keypress that submits (the WebKit and Firefox wrappers press Enter).
  const ENTER_ID = 'CSE 60772'; // listed, not in the example record
  const rowsWith = (id) => `[...document.querySelectorAll('table.courses .cid')].filter((e) => e.textContent === ${JSON.stringify(id)}).length`;
  const enterBefore = Number(await s.evalJs(rowsWith(ENTER_ID)));
  await s.evalJs(`document.querySelector('[data-key="course.new.id"]').focus()`);
  for (const ch of ENTER_ID) await s.send('Input.dispatchKeyEvent', { type: 'char', text: ch, key: ch, unmodifiedText: ch });
  // WebKit shows the datalist's suggestions as the number is typed and, while
  // they show, its picker swallows Enter (TextFieldInputType::handleKeydownEvent
  // — no keypress, so no implicit submission): in Safari the student's first
  // Enter closes the list and the second adds the course. Headless WebKit has
  // no picker UI to close, so the list is closed the other way Safari closes
  // it — leaving the box — and the box is focused again. Chrome and Firefox
  // pass Enter through when no suggestion is highlighted, and here prove that
  // Enter alone fires the change (the title) before the submit.
  if (process.env.E2E_BROWSER === 'webkit' || process.env.E2E_BROWSER === 'safari') await s.evalJs(`(() => { const i = document.querySelector('[data-key="course.new.id"]'); i.blur(); i.focus(); })()`);
  await s.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: '\r', unmodifiedText: '\r' });
  await s.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
  await s.waitFor(`${rowsWith(ENTER_ID)} === ${enterBefore + 1}`);
  await s.settle(300); // long enough for a second submit to have shown up
  const entered = JSON.parse(await s.evalJs(`JSON.stringify({ rows: ${rowsWith(ENTER_ID)}, title: (JSON.parse(localStorage.getItem('cse-degree-audit/v1/student') || '{}').courses || []).filter((c) => c.courseId === ${JSON.stringify(ENTER_ID)}).map((c) => c.title ?? '').pop() ?? '', formId: document.querySelector('[data-key="course.new.id"]').value, formTag: document.querySelector('.course-form').tagName, addType: document.querySelector('[data-key="course.new.add"]').type })`));
  console.log('  Enter in the number box:', JSON.stringify(entered));
  if (entered.rows !== enterBefore + 1) throw new Error(`Enter must add the course exactly once: ${enterBefore} → ${entered.rows}`);
  if (!entered.title) throw new Error('Enter must run the number box’s change handler first, so the listed course carries its title');
  if (entered.formId !== '' || entered.formTag !== 'FORM' || entered.addType !== 'submit') throw new Error('the add-course form is a <form> whose Add button submits it, empty after Add: ' + JSON.stringify(entered));
  await s.evalJs(`[...document.querySelectorAll('table.courses tr')].filter((tr) => tr.querySelector('.cid')?.textContent === ${JSON.stringify(ENTER_ID)}).pop().querySelector('button.remove').click()`);
  await s.waitFor(`${rowsWith(ENTER_ID)} === ${enterBefore}`);

  // Before Add, an unlisted Notre Dame number is said under its box (U10) and
  // the Title box asks for a title (U14); a title typed clears the Title hint;
  // a listed number clears both and fills the title; a course from another
  // university gets neither line — it is matched after Add.
  const hints = () => s.evalJs(`JSON.stringify((() => { const n = document.getElementById('new-course-id-note'); const h = document.getElementById('new-course-title-hint'); return { note: n && !n.classList.contains('hidden') ? n.textContent : '', hint: h && !h.classList.contains('hidden') ? h.textContent : '', title: document.querySelector('[data-key="course.new.title"]').value, label: document.getElementById('new-course-id-hint')?.textContent ?? '' }; })())`);
  const setId = (id) => s.evalJs(`(() => { const i = document.querySelector('[data-key="course.new.id"]'); i.value = ${JSON.stringify(id)}; i.dispatchEvent(new Event('input')); i.dispatchEvent(new Event('change')); })()`);
  await setId('MATH 60610');
  const unlisted = JSON.parse(await hints());
  console.log('  an unlisted number, before Add:', JSON.stringify(unlisted));
  if (unlisted.note !== 'MATH 60610 is not in the course rules yet — add it anyway; it goes to the DGS in the review request below.' || unlisted.hint !== 'Not in the course rules yet — enter its title so the DGS can identify it in your review request' || unlisted.title !== '') throw new Error('an unlisted Notre Dame number must be said at once, its Title box asking for a title: ' + JSON.stringify(unlisted));
  if (unlisted.label !== '(e.g. CSE 60641; type to search)') throw new Error('the number box’s hint must say typing searches (W-CL545, DGS 2026-11-03): ' + unlisted.label);
  await s.evalJs(`(() => { const t = document.querySelector('[data-key="course.new.title"]'); t.value = 'Topics in Mathematics'; t.dispatchEvent(new Event('input')); })()`);
  const titled = JSON.parse(await hints());
  if (titled.hint !== '' || titled.note === '') throw new Error('a title typed clears the Title hint and keeps the number’s note: ' + JSON.stringify(titled));
  await setId(ENTER_ID);
  const listed = JSON.parse(await hints());
  if (listed.note !== '' || listed.hint !== '' || listed.title === '') throw new Error('a listed number clears both lines and fills the title: ' + JSON.stringify(listed));
  // A course from outside CSE below the 60000 level counts nothing: the note
  // says so instead of promising a review, and the Title box asks for no
  // title (red-team RT-302, 2026-12-10).
  await setId('MATH 30530');
  const floored = JSON.parse(await hints());
  if (floored.note !== 'MATH 30530 is not in the course rules — a course from outside CSE below the 60000 level earns no credit toward the degree (CSE §4.2); it goes to the DGS in the review request only if its title names a core area (CSE §4.4.1).' || floored.hint !== '') throw new Error('an unlisted non-CSE number below 60000 is told it counts nothing (RT-302): ' + JSON.stringify(floored));
  await setId(ENTER_ID);
  await s.evalJs(`(() => { const o = document.querySelector('[data-key="course.new.origin"]'); o.value = 'transfer'; o.dispatchEvent(new Event('change')); })()`);
  await setId('MATH 60610');
  const transfer = JSON.parse(await hints());
  if (transfer.note !== '' || transfer.hint !== '') throw new Error('a course from another university gets neither line: ' + JSON.stringify(transfer));
  console.log('  unlisted-number lines: shown for Notre Dame, cleared by a title / a listed number, never for another university');
  await s.evalJs(`(() => { const o = document.querySelector('[data-key="course.new.origin"]'); o.value = 'nd'; o.dispatchEvent(new Event('change')); const t = document.querySelector('[data-key="course.new.title"]'); t.value = ''; t.dispatchEvent(new Event('input')); })()`);
  await setId('');

  // A course entered with 0 credits (DGS 2026-09-11): allowed, because a
  // transcript's credit-hours column can come through blank and refusing the
  // row would lose the course — but never silently. The student is asked
  // first, the safe answer has focus, and Escape cancels.
  await s.evalJs(`(() => {
    const o = document.querySelector('[data-key="course.new.origin"]'); o.value = 'nd'; o.dispatchEvent(new Event('change'));
    const id = document.querySelector('[data-key="course.new.id"]'); id.value = 'CSE 60567'; id.dispatchEvent(new Event('change'));
    const cr = document.querySelector('[data-key="course.new.credits"]'); cr.value = '0'; cr.dispatchEvent(new Event('change'));
    document.querySelector('[data-key="course.new.add"]').click();
  })()`);
  await s.waitFor(`!!document.querySelector('dialog.confirm-check')`);
  const zero = JSON.parse(await s.evalJs(`JSON.stringify((() => {
    const d = document.querySelector('dialog.confirm-check');
    return { title: d.querySelector('h2').textContent, body: d.querySelector('p').textContent,
      buttons: [...d.querySelectorAll('button')].map(b => b.textContent),
      focused: document.activeElement?.dataset?.key ?? '' };
  })())`));
  console.log('  0-credit check:', JSON.stringify(zero.title), '| focus on', zero.focused, '|', JSON.stringify(zero.buttons));
  if (!/CSE 60567 is entered with 0 credits/.test(zero.title)) throw new Error('the 0-credit dialog must name the course: ' + zero.title);
  if (!/counts toward nothing/.test(zero.body)) throw new Error('the 0-credit dialog must say what 0 credits means: ' + zero.body);
  if (zero.focused !== 'confirm.no') throw new Error('the safe answer must have focus, not the one that adds the course: ' + zero.focused);
  await s.shotElement('zero-credit-check', 'dialog.confirm-check .consent-box');
  await s.evalJs(`document.querySelector('[data-key="confirm.no"]').click()`);
  await s.waitFor(`!document.querySelector('dialog.confirm-check')`);
  if (await s.evalJs(`[...document.querySelectorAll('table.courses .cid')].some(e => e.textContent === 'CSE 60567')`)) {
    throw new Error('cancelling the 0-credit check must not add the course');
  }
  // …and confirming adds it, with a line and a warning that say why it counts nothing.
  await s.evalJs(`document.querySelector('[data-key="course.new.add"]').click()`);
  await s.waitFor(`!!document.querySelector('dialog.confirm-check')`);
  await s.evalJs(`document.querySelector('[data-key="confirm.yes"]').click()`);
  await s.waitFor(`[...document.querySelectorAll('table.courses .cid')].some(e => e.textContent === 'CSE 60567')`);
  const zeroLine = await s.evalJs(`[...document.querySelectorAll('table.courses tr')].find(tr => tr.querySelector('.cid')?.textContent === 'CSE 60567')?.textContent ?? ''`);
  const zeroWarn = await s.evalJs(`document.querySelector('.warnings')?.textContent ?? ''`);
  if (!/entered with 0 credits; check the credit hours on your transcript/.test(zeroLine)) throw new Error('the 0-credit line must say why: ' + zeroLine.slice(0, 160));
  if (!/CSE 60567 is entered with 0 credits/.test(zeroWarn)) throw new Error('a 0-credit course must also raise a warning: ' + zeroWarn.slice(0, 200));
  console.log('  0-credit course added after confirming — line and warning both explain it');
  // The warning follows the screen (DGS 2026-10-05): fixed in the window's
  // corner, open, still in view at the bottom of the page; folded by its
  // Hide button — the same button as Next steps (DGS 2026-10-08), no
  // disclosure triangle — it stays folded through the next re-render.
  const warnState = async () => JSON.parse(await s.evalJs(`JSON.stringify((() => {
    const box = document.querySelector('.warnings');
    const r = box.getBoundingClientRect();
    const t = box.querySelector('[data-key="report.warnings.toggle"]');
    return { floating: box.classList.contains('floating'), position: getComputedStyle(box).position, details: box.tagName === 'DETAILS' || !!box.querySelector('summary'), folded: box.classList.contains('folded'), bodyShown: getComputedStyle(box.querySelector('.warnings-body')).display !== 'none', button: t ? t.textContent : null, expanded: t?.getAttribute('aria-expanded'), inView: r.top >= 0 && r.bottom <= window.innerHeight && r.height > 20 };
  })())`));
  await s.evalJs(`window.scrollTo(0, document.documentElement.scrollHeight)`);
  await s.settle(300);
  const floatCheck = await warnState();
  if (!floatCheck.floating || floatCheck.position !== 'fixed' || floatCheck.details || floatCheck.folded || !floatCheck.bodyShown || floatCheck.button !== 'Hide' || floatCheck.expanded !== 'true' || !floatCheck.inView) throw new Error('the warning must float in view when the page is scrolled, open, with a Hide button: ' + JSON.stringify(floatCheck));
  // Both boxes open at once are capped as a pair (blue-team review
  // 2026-10-17, U15): <html> carries `two-floats`, Next steps is at most
  // 25vh and the warnings 20vh; a box folded to its bar lifts the pair cap.
  const pairState = async () => JSON.parse(await s.evalJs(`JSON.stringify((() => {
    const h = window.innerHeight;
    const a = document.querySelector('.attention.floating')?.getBoundingClientRect().height ?? 0;
    const w = document.querySelector('.warnings.floating')?.getBoundingClientRect().height ?? 0;
    return { two: document.documentElement.classList.contains('two-floats'), steps: Math.round(a), stepsCap: Math.round(h * 0.25), warnings: Math.round(w), warningsCap: Math.round(h * 0.2) };
  })())`));
  const pair = await pairState();
  if (!pair.two || pair.steps > pair.stepsCap + 1 || pair.warnings > pair.warningsCap + 1) throw new Error('both boxes open must be capped together (25vh + 20vh): ' + JSON.stringify(pair));
  await s.evalJs(`document.querySelector('[data-key="report.warnings.toggle"]').click()`);
  await s.evalJs(`(() => { const d = document.querySelector('[data-key="milestone.advisorName"]'); d.dispatchEvent(new Event('change')); })()`);
  await s.settle();
  const warnHidden = await warnState();
  if (!warnHidden.folded || warnHidden.bodyShown || warnHidden.button !== 'Show' || warnHidden.expanded !== 'false') throw new Error('a folded warning box must stay folded after a re-render, its button saying Show: ' + JSON.stringify(warnHidden));
  const pairFolded = await pairState();
  if (pairFolded.two) throw new Error('a folded box must lift the pair cap: ' + JSON.stringify(pairFolded));
  await s.evalJs(`document.querySelector('[data-key="report.warnings.toggle"]').click(); window.scrollTo(0, 0)`);
  await s.settle(300);
  const warnShown = await warnState();
  if (warnShown.folded || !warnShown.bodyShown || warnShown.button !== 'Hide') throw new Error('Show must open the warning box again: ' + JSON.stringify(warnShown));
  if (!(await pairState()).two) throw new Error('both boxes open again must be capped as a pair again');
  console.log(`  both boxes open are capped together: Next steps ${pair.steps}/${pair.stepsCap} px, warnings ${pair.warnings}/${pair.warningsCap} px; folding one lifts the cap`);
  await checkBoxesApartOnPhone(s);
  await checkPoliciesStayPut(s);
  console.log('  the warning floats in view when the page is scrolled down; its Hide button folds it (Show opens it), and folded stays folded');
  // Next steps floats like the warnings (DGS 2026-10-08): fixed in the corner
  // above the warnings box at any scroll position, foldable to its heading
  // (remembered across a re-render).
  const floatNext = async () => JSON.parse(await s.evalJs(`JSON.stringify((() => { const box = document.querySelector('.attention'); const r = box?.getBoundingClientRect(); const w = document.querySelector('.warnings.floating')?.getBoundingClientRect(); return { floating: !!box?.classList.contains('floating'), position: box ? getComputedStyle(box).position : '', folded: !!box?.classList.contains('folded'), inView: !!r && r.top >= 0 && r.bottom <= window.innerHeight && r.height > 20, aboveWarnings: !!r && !!w && r.bottom <= w.top + 1, bodyShown: !!box?.querySelector('.attention-body') && getComputedStyle(box.querySelector('.attention-body')).display !== 'none' }; })())`));
  for (const y of ['0', 'document.documentElement.scrollHeight']) {
    await s.evalJs(`window.scrollTo(0, ${y})`);
    await s.settle(300);
    const afloat = await floatNext();
    if (!afloat.floating || afloat.position !== 'fixed' || !afloat.inView || afloat.folded || !afloat.bodyShown || !afloat.aboveWarnings) throw new Error(`Next steps must float in view above the warnings (scroll ${y}): ` + JSON.stringify(afloat));
  }
  await s.evalJs(`document.querySelector('[data-key="report.nextsteps.toggle"]').click()`);
  await s.settle();
  await s.evalJs(`(() => { const d = document.querySelector('[data-key="milestone.advisorName"]'); d.dispatchEvent(new Event('change')); })()`);
  await s.settle(300);
  const folded = await floatNext();
  if (!folded.floating || !folded.folded || folded.bodyShown) throw new Error('folded Next steps must stay folded through a re-render: ' + JSON.stringify(folded));
  await s.evalJs(`document.querySelector('[data-key="report.nextsteps.toggle"]').click(); window.scrollTo(0, 0)`);
  await s.settle(300);
  const back = await floatNext();
  if (!back.floating || back.folded) throw new Error('unfolded again, Next steps shows its list: ' + JSON.stringify(back));
  console.log('  Next steps floats above the warnings at any scroll position; folded, it stays folded through a re-render');

  await s.evalJs(`[...document.querySelectorAll('table.courses tr')].find(tr => tr.querySelector('.cid')?.textContent === 'CSE 60567').querySelector('button.remove').click()`);
  await s.waitFor(`![...document.querySelectorAll('table.courses .cid')].some(e => e.textContent === 'CSE 60567')`);
  await s.evalJs(`(() => { const cr = document.querySelector('[data-key="course.new.credits"]'); cr.value = '3'; cr.dispatchEvent(new Event('change')); })()`);

  // Numbers the form refuses (interface review R1, 2026-09-18). Before this,
  // `min`/`max` were decorative: a GPA of 35 was stored and the §2.2 row read
  // "Cumulative GPA 35.00 meets the 3.0 minimum" under a green Met pill, and a
  // course at 999 credits (box max 15) was accepted.
  const gpaBefore = await s.evalJs(`document.querySelector('[data-key="courses.gpa"]').value`);
  const badGpa = JSON.parse(await s.evalJs(`JSON.stringify((() => {
    const g = document.querySelector('[data-key="courses.gpa"]');
    g.value = '35';
    g.dispatchEvent(new Event('change'));
    const row = [...document.querySelectorAll('.req')].find((r) => /Cumulative GPA/.test(r.querySelector('.req-title')?.textContent ?? ''));
    return {
      kept: g.value,
      invalid: g.getAttribute('aria-invalid'),
      describedBy: g.getAttribute('aria-describedby'),
      message: document.querySelector('#courses-gpa-error')?.textContent ?? '',
      hidden: document.querySelector('#courses-gpa-error')?.classList.contains('hidden'),
      stored: (JSON.parse(localStorage.getItem('cse-degree-audit/v1/student') || '{}')).gpa ?? null,
      rowStatus: [...(row?.classList ?? [])].find((c) => c.startsWith('s-')) ?? '',
      rowText: row?.textContent ?? '',
    };
  })())`));
  console.log('  GPA 35 refused:', JSON.stringify({ ...badGpa, rowText: badGpa.rowText.slice(0, 90) }));
  if (badGpa.kept !== '35') throw new Error('the refused value must stay in the box to be corrected: ' + badGpa.kept);
  if (badGpa.invalid !== 'true' || badGpa.hidden !== false) throw new Error('a refused box must be marked invalid and show its message: ' + JSON.stringify(badGpa));
  if (!/between 0.00 and 4.00/.test(badGpa.message)) throw new Error('the message must name the range: ' + badGpa.message);
  if (badGpa.describedBy !== 'courses-gpa-error') throw new Error('the message must be the box’s description: ' + badGpa.describedBy);
  if (badGpa.stored === 35) throw new Error('a refused value must never reach localStorage');
  // The record keeps the last figure the app accepted, so §2.2 still reads
  // against THAT one — what must never happen is 35 reaching the verdict.
  if (/\b35\b/.test(badGpa.rowText.split('Handbook §')[0])) throw new Error('§2.2 must never carry the refused figure: ' + badGpa.rowText.slice(0, 160));
  await s.evalJs(`(() => { document.querySelector('[data-key="courses.gpa"]').closest('.card').id = 'shot-gpa'; })()`);
  await s.shotElement('gpa-refused', '#shot-gpa');
  // …and a figure on the scale is accepted, clearing the mark and the message.
  const goodGpa = JSON.parse(await s.evalJs(`JSON.stringify((() => {
    const g = document.querySelector('[data-key="courses.gpa"]');
    g.value = '3.5';
    g.dispatchEvent(new Event('change'));
    const g2 = document.querySelector('[data-key="courses.gpa"]');
    const row = [...document.querySelectorAll('.req')].find((r) => /Cumulative GPA/.test(r.querySelector('.req-title')?.textContent ?? ''));
    return {
      invalid: g2.getAttribute('aria-invalid'),
      shown: !document.querySelector('#courses-gpa-error')?.classList.contains('hidden'),
      stored: (JSON.parse(localStorage.getItem('cse-degree-audit/v1/student') || '{}')).gpa ?? null,
      rowStatus: [...(row?.classList ?? [])].find((c) => c.startsWith('s-')) ?? '',
    };
  })())`));
  console.log('  GPA 3.5 accepted:', JSON.stringify(goodGpa));
  if (goodGpa.invalid !== null || goodGpa.shown) throw new Error('a corrected box must lose the mark and the message: ' + JSON.stringify(goodGpa));
  if (goodGpa.stored !== 3.5 || goodGpa.rowStatus !== 's-met') throw new Error('a GPA on the scale must be stored and met: ' + JSON.stringify(goodGpa));
  // A course at 999 credits is refused at entry, not counted.
  const badCredits = JSON.parse(await s.evalJs(`JSON.stringify((() => {
    const id = document.querySelector('[data-key="course.new.id"]');
    id.value = 'CSE 60772';
    id.dispatchEvent(new Event('change'));
    const cr = document.querySelector('[data-key="course.new.credits"]');
    cr.value = '999';
    document.querySelector('[data-key="course.new.add"]').click();
    return {
      added: [...document.querySelectorAll('table.courses .cid')].some((e) => e.textContent === 'CSE 60772'),
      invalid: document.querySelector('[data-key="course.new.credits"]')?.getAttribute('aria-invalid'),
      message: document.querySelector('#new-course-credits-error')?.textContent ?? '',
    };
  })())`));
  console.log('  999 credits refused:', JSON.stringify(badCredits));
  if (badCredits.added) throw new Error('a course at 999 credits must not be added');
  if (badCredits.invalid !== 'true' || !/between 0 and 15/.test(badCredits.message)) throw new Error('the credits box must say why: ' + JSON.stringify(badCredits));
  await s.evalJs(`(() => {
    const cr = document.querySelector('[data-key="course.new.credits"]');
    cr.value = '3';
    cr.dispatchEvent(new Event('input'));
    const id = document.querySelector('[data-key="course.new.id"]');
    id.value = '';
    const g = document.querySelector('[data-key="courses.gpa"]');
    g.value = ${JSON.stringify(gpaBefore ?? '')};
    g.dispatchEvent(new Event('change'));
  })()`);
  // A year that is not whole (red-team RT-145, 2026-12-10): 2025.5 named no
  // semester and the page printed "Fall NaN". It is refused like 1999.
  const halfYear = JSON.parse(await s.evalJs(`JSON.stringify((() => {
    const stored = () => JSON.stringify((JSON.parse(localStorage.getItem('cse-degree-audit/v1/student') || '{}')).entryTerm ?? null);
    const before = stored();
    const y = document.querySelector('[data-key="standing.year"]');
    const was = y.value;
    y.value = '2025.5';
    y.dispatchEvent(new Event('change'));
    const y2 = document.querySelector('[data-key="standing.year"]');
    const out = { was, kept: y2.value, invalid: y2.getAttribute('aria-invalid'), message: document.querySelector('#standing-year-error')?.textContent ?? '', same: stored() === before, nan: /NaN/.test(document.body.textContent) };
    y2.value = was;
    y2.dispatchEvent(new Event('change'));
    return out;
  })())`));
  console.log('  entry year 2025.5 refused:', JSON.stringify(halfYear));
  if (halfYear.kept !== '2025.5' || halfYear.invalid !== 'true' || !/whole number/.test(halfYear.message)) throw new Error('a year that is not whole must be refused in its box, with the reason: ' + JSON.stringify(halfYear));
  if (!halfYear.same || halfYear.nan) throw new Error('a refused year must not reach the record or the page: ' + JSON.stringify(halfYear));

  // Conditional satisfaction (interface review R2/W-CS1, 2026-09-18). A CSE
  // 4xxxx course the LIVE rules sheet gates on the DGS's approval: the cap row
  // must read "Conditionally met" rather than "Met", the ring must carry its
  // own band, and the headline and the sticky bar must count it apart from
  // "not yet" instead of burying it in a parenthetical.
  const gated = await approvalGatedCourse(s, ['CSE 40567', 'CSE 40437']);
  if (!gated) throw new Error('the rules in use gate no 3-credit CSE 4xxxx course on the DGS’s approval for the Ph.D. — the conditional-satisfaction check has nothing to add');
  const cond = JSON.parse(await s.evalJs(`JSON.stringify((() => {
    const id = document.querySelector('[data-key="course.new.id"]');
    id.value = ${JSON.stringify(gated)};
    id.dispatchEvent(new Event('change'));
    document.querySelector('[data-key="course.new.add"]').click();
    const row = [...document.querySelectorAll('.req')].find((r) => /below the 60000 level/.test(r.querySelector('.req-title')?.textContent ?? ''));
    return {
      pill: row?.querySelector('.pill')?.textContent ?? '',
      meter: row?.querySelector('.allowance-meter')?.textContent ?? '',
      detail: row?.textContent ?? '',
      status: [...(row?.classList ?? [])].find((c) => c.startsWith('s-')) ?? '',
      headline: document.querySelector('.audit .headline, .scorehead .headline')?.textContent ?? '',
      sticky: document.querySelector('.sticky-score')?.textContent ?? '',
      keyItems: [...document.querySelectorAll('.audit .headline .key-item')].map((k) => k.textContent),
      condBand: document.querySelector('.dial .dial-arc-conditional')?.getAttribute('stroke-dasharray') ?? '',
    };
  })())`));
  console.log(`  conditional satisfaction (${gated}):`, JSON.stringify({ ...cond, headline: cond.headline.slice(0, 80) }));
  // Since 2026-09-27 (DGS, clarity proposal 4f) an allowance is a meter, not
  // a verdict: no pill, never in the headline count. The row still carries
  // its status class and names the course waiting for approval; the
  // dashboard's conditional count is pinned by tests/conditional-satisfaction.test.ts.
  if (cond.pill !== '') throw new Error('an allowance row has no pill: ' + cond.pill);
  if (!/\d+(\.\d+)? of \d+ used/.test(cond.meter)) throw new Error('the allowance row must show its meter: ' + cond.meter);
  if (cond.status !== 's-needs_dgs_review') throw new Error('…without changing the underlying status: ' + cond.status);
  if (!cond.detail.includes(`Needs approval: ${gated}`)) throw new Error(`the allowance row must name the course waiting for approval (${gated}): ` + cond.detail.slice(0, 200));
  // The mobile summary is display:none at this width — take the visible one.
  await s.evalJs(`(() => {
    const n = [...document.querySelectorAll('.scorehead')].find((e) => e.getBoundingClientRect().width > 0);
    if (n) n.id = 'shot-dash';
  })()`);
  await s.shotElement('dashboard-conditional', '#shot-dash');
  // The over-cap warning is its own line, not grey prose under a green pill.
  await s.evalJs(`(() => {
    for (const [id, cr] of [['CSE 40567', '3'], ['CSE 40437', '3']]) {
      const i = document.querySelector('[data-key="course.new.id"]');
      i.value = id; i.dispatchEvent(new Event('change'));
      const c = document.querySelector('[data-key="course.new.credits"]');
      c.value = cr; c.dispatchEvent(new Event('change'));
      document.querySelector('[data-key="course.new.add"]').click();
    }
  })()`);
  const overCap = JSON.parse(await s.evalJs(`JSON.stringify((() => {
    const row = [...document.querySelectorAll('.req')].find((r) => /below the 60000 level/.test(r.querySelector('.req-title')?.textContent ?? ''));
    if (row) row.id = 'shot-overcap';
    return {
      warn: [...(row?.querySelectorAll('.detail-warn') ?? [])].map((n) => n.textContent),
      pill: row?.querySelector('.pill')?.textContent ?? '',
    };
  })())`));
  console.log('  over-cap warning:', JSON.stringify(overCap));
  if (overCap.warn.length === 0 || !/beyond the allowance/.test(overCap.warn.join(' '))) {
    throw new Error('credits the cap discards must be a warning line: ' + JSON.stringify(overCap));
  }
  await s.shotElement('over-cap-warning', '#shot-overcap');
  for (const id of [gated, 'CSE 40567', 'CSE 40437']) {
    await s.evalJs(`(() => {
      const tr = [...document.querySelectorAll('table.courses tr')].find((tr) => tr.querySelector('.cid')?.textContent === ${JSON.stringify(id)});
      tr?.querySelector('button.remove')?.click();
    })()`);
  }

  // §3.6 Transition to Computing (2026-09-10, promised 2026-08-31): a student
  // who enters a 50000-level bridge course is told the audit does not model
  // their track and sent to the DGS — a closed fold under the meters since
  // 2026-09-27 (it stood above the dial before), and NOT in the amber
  // warnings box, because nothing is wrong.
  if (await s.evalJs(`document.querySelectorAll('.track-note').length > 0`)) throw new Error('the example student is on no special track — no note should show');
  await s.evalJs(`(() => { const o = document.querySelector('[data-key="course.new.origin"]'); o.value = 'nd'; o.dispatchEvent(new Event('change')); const id = document.querySelector('[data-key="course.new.id"]'); id.value = 'CSE 50501'; id.dispatchEvent(new Event('change')); document.querySelector('[data-key="course.new.add"]').click(); })()`);
  await s.waitFor(`document.querySelectorAll('.track-note').length === 1`);
  const track = JSON.parse(await s.evalJs(`JSON.stringify((() => {
    const n = document.querySelector('.track-note');
    const dial = document.querySelector('.audit .dial') ?? document.querySelector('.audit .scorehead'); // the REPORT's dial — renderSummary draws one higher up the page
    return { text: n.textContent, beforeDial: !!(dial && (n.compareDocumentPosition(dial) & Node.DOCUMENT_POSITION_FOLLOWING)), inWarnings: !!n.closest('.warnings') };
  })())`));
  console.log('  §3.6 note:', JSON.stringify(track.text.slice(0, 96)));
  // The section moved into the note itself on 2026-10-03 (DGS: citations behind a selector in the report column).
  if (!/Transition to Computing — how your courses are counted here[\s\S]*Source: CSE Graduate Handbook §3\.6/.test(track.text)) throw new Error('the §3.6 note must name the track and its section: ' + track.text);
  if (!/DGS/.test(track.text)) throw new Error('the §3.6 note must send the student to the DGS: ' + track.text);
  if (track.beforeDial) throw new Error('the track note sits below the dial since 2026-09-27 (DGS: the score first, the explanation folded)');
  if (track.inWarnings) throw new Error('the track note is not a warning: nothing is wrong with the record');
  await s.evalJs(`(() => { const c = [...document.querySelectorAll('.card, .audit')].find(c => c.querySelector('.track-note')); c.id = 'shot-track'; })()`);
  await s.shotElement('track-note', '#shot-track');
  await s.evalJs(`[...document.querySelectorAll('table.courses tr')].find(tr => tr.querySelector('.cid')?.textContent === 'CSE 50501').querySelector('button.remove').click()`);
  await s.waitFor(`document.querySelectorAll('.track-note').length === 0`);

  // Coursework table: the term cell shows the short form with the full name as its tooltip (DGS 2026-09-07).
  const termCell = await s.evalJs(`(() => { const a = document.querySelector('table.courses td[data-label="Term"] abbr.term'); return a ? a.textContent + '|' + a.title : ''; })()`);
  console.log('  coursework term cell:', termCell);
  if (!/^(FA|SP|SU)\d{2}\|(Fall|Spring|Summer) \d{4}$/.test(termCell)) throw new Error('coursework term cell must read e.g. "FA26" with the full name as tooltip: ' + termCell);

  // The Grad Admin card (2026-09-06 evening): one button per request since
  // 2026-12-19 (DGS: "separate them into several buttons. It's not always
  // possible from the transcript to infer whether credit has been transferred
  // or the qualifier completion has been recorded") — credit transfer and the
  // qualifier's completion on the Ph.D. tab; the MSCSE along the way joins
  // them once the student asked for it. The example — an advisor identified,
  // requirements met — has no errand, so each button is inactive and says why…
  const gaCard = `JSON.stringify((() => { const card = document.querySelector('.grad-admin-request'); const blocks = [...(card?.querySelectorAll('.ga-request') ?? [])].map((b) => { const btn = b.querySelector('.btn'); return { kind: b.dataset.request, ready: b.classList.contains('is-ready'), heading: b.querySelector('h3')?.textContent ?? '', label: btn?.textContent ?? '', key: btn?.dataset.key ?? '', inactive: btn?.getAttribute('aria-disabled') ?? null, reason: btn?.getAttribute('title') ?? '', lines: [...b.querySelectorAll('.review-line')].map((e) => e.textContent), next: b.querySelector('.ga-next')?.textContent ?? '', idle: b.querySelector('.ga-idle')?.textContent ?? '' }; }); return { heading: card?.querySelector('h2')?.textContent ?? '', chip: card?.querySelector('.chip-note')?.textContent ?? '', intro: card?.querySelector('p.hint')?.textContent ?? '', blocks }; })())`;
  const gaIdle = JSON.parse(await s.evalJs(gaCard));
  console.log('  Grad Admin card, the example (advisor identified):', JSON.stringify({ ...gaIdle, intro: gaIdle.intro.slice(0, 60), blocks: gaIdle.blocks.map((b) => ({ ...b, reason: b.reason.slice(0, 50), idle: b.idle.slice(0, 50) })) }));
  const GA_BUTTONS = [['transfer', 'gradadmin.transfer', 'Credit transfer', 'Request credit transfer'], ['qualifier', 'gradadmin.qualifier', 'Qualifier completion', 'Request recording of qualifier requirement completion']];
  if (JSON.stringify(gaIdle.blocks.map((b) => [b.kind, b.key, b.heading, b.label])) !== JSON.stringify(GA_BUTTONS)) throw new Error('the Ph.D. tab’s Grad Admin card: one button for credit transfer, one for the qualifier (no MSCSE along the way until asked for): ' + JSON.stringify(gaIdle.blocks.map((b) => [b.kind, b.key, b.heading, b.label])));
  if (!gaIdle.heading.startsWith('Ask the Grad Admin ') || gaIdle.chip !== 'nothing to request yet' || gaIdle.blocks.some((b) => b.inactive !== 'true' || b.ready || b.lines.length !== 0 || b.next !== '' || b.idle !== b.reason)) throw new Error('an advisor date and met requirements must leave every Grad Admin button inactive, its reason in sight: ' + JSON.stringify(gaIdle));
  if (!/^No course is ready to transfer yet\. This becomes active once the DGS has recommended a course from your earlier graduate study for transfer — ask with the review request — and its final grade is on your transcript\.$/.test(gaIdle.blocks[0].reason) || !/^Your qualifier’s course components are not complete yet\. This becomes active once the self-check shows them complete: core knowledge, specialization and nine credits of regular courses at Notre Dame\.$/.test(gaIdle.blocks[1].reason)) throw new Error('each inactive Grad Admin button says what would make it active: ' + JSON.stringify(gaIdle.blocks.map((b) => b.reason)));
  // Who the Grad Admin is, what a button does, that the page cannot see the
  // Notre Dame record, and every transcript with every email (DGS 2026-12-19).
  if (!/^The Grad Admin \(.+\) keeps your official record and handles your paperwork with the Graduate School\. Each button opens one email to the Grad Admin, with the DGS in cc\. This page cannot see what is already on your Notre Dame record — send only the requests you still need\. Attach ALL your transcripts as PDFs to each email — your current Notre Dame transcript and every earlier one, even if you have sent them before\.$/.test(gaIdle.intro)) throw new Error('the Grad Admin card’s opening paragraph: ' + JSON.stringify(gaIdle.intro));
  await s.shotElement('grad-admin-card-idle', '.grad-admin-request');
  // …until one happens: two finished courses complete the qualifier's
  // specialization, so its course components are complete (§4.4).
  await s.evalJs(`(() => {
    const entryYear = String(new Date().getFullYear() - 1); // the example entered last fall, a finished term
    const set = (key, value) => { const e = document.querySelector('[data-key="course.new.' + key + '"]'); e.value = value; e.dispatchEvent(new Event('change')); };
    set('origin', 'nd');
    for (const id of ['CSE 60463', 'CSE 60535']) {
      set('id', id); set('credits', '3'); set('season', 'fall'); set('year', entryYear); set('grade', 'A');
      document.querySelector('[data-key="course.new.add"]').click();
    }
  })()`);
  await s.waitFor(`document.querySelector('[data-key="gradadmin.qualifier"]')?.getAttribute('aria-disabled') !== 'true'`);
  const gaBusy = JSON.parse(await s.evalJs(gaCard));
  console.log('  Grad Admin card with the qualifier’s course components complete:', JSON.stringify({ chip: gaBusy.chip, blocks: gaBusy.blocks.map((b) => ({ kind: b.kind, ready: b.ready, inactive: b.inactive, lines: b.lines, next: b.next })) }));
  const [gaTransfer, gaQualifier] = gaBusy.blocks;
  if (gaBusy.chip !== '1 request ready' || gaBusy.blocks.length !== 2 || !gaQualifier.ready || gaQualifier.inactive !== null || gaQualifier.lines.length !== 1 || !/^The qualifier’s course components are complete — core knowledge, specialization and nine credits of regular courses at Notre Dame \((?:CSE )?§4\.4\)$/.test(gaQualifier.lines[0])) throw new Error('the complete course components make the qualifier button active, and only it: ' + JSON.stringify(gaBusy));
  // What happens after it is sent, under the button's own request (DGS
  // 2026-12-19: "Explain what will happen with these requests").
  if (gaQualifier.next !== 'What happens next: the Grad Admin checks your courses against your record and records the completion — and tells you if a form is needed. Then enter the date under Milestones (“Qualifier completion recorded by the Grad Admin”).') throw new Error('the qualifier request says what happens next: ' + JSON.stringify(gaQualifier.next));
  // The other request stays its own: nothing to transfer, so its button is still inactive.
  if (gaTransfer.ready || gaTransfer.inactive !== 'true' || gaTransfer.lines.length !== 0) throw new Error('one request ready leaves the other button inactive: ' + JSON.stringify(gaTransfer));
  await s.shotElement('grad-admin-card', '.grad-admin-request');
  await recordCopies(s);
  await s.evalJs(`document.querySelector('[data-key="gradadmin.qualifier"]').click()`);
  await s.waitFor(`document.querySelector('dialog.copy-check[open]')`);
  const gaDlg = JSON.parse(await s.evalJs(`JSON.stringify((() => { const d = document.querySelector('dialog.copy-check'); return { title: d.querySelector('h2').textContent, to: [...d.querySelectorAll('.copy-to')].map(p => p.textContent), subject: d.querySelector('.copy-subject').textContent }; })())`));
  gaDlg.full = (await copiedMessage(s)).text;
  gaDlg.text = gaDlg.full.slice(0, 400);
  console.log('  Grad Admin dialog:', gaDlg.title, '|', JSON.stringify(gaDlg.to), '|', gaDlg.subject);
  // What the request was checked with (DGS 2026-10-11, item 8), then its check code.
  if (!REQUEST_END_RE.test(gaDlg.full)) throw new Error('the qualifier request must end with its "Checked with" line and its check code: ' + JSON.stringify(gaDlg.full.slice(-260)));
  console.log('  qualifier request ends with:', gaDlg.full.trimEnd().split('\n').pop());
  if (!gaDlg.title.startsWith('Qualifier completion request') || !gaDlg.to[0].startsWith('To: Graduate Program Administrator') || !(gaDlg.to[1] ?? '').startsWith('Cc: Director of Graduate Studies') || !/^Subject: Qualifier completion to record \(degree self-check\) — Ph\.D\., entered Fall \d{4}$/.test(gaDlg.subject) || !/^\[BEFORE YOU SEND: attach ALL your transcripts as PDFs [^\n]+\]\n\nSubject: Qualifier completion to record [^\n]+\n\nDear Grad Admin,\n/.test(gaDlg.text)) throw new Error('Grad Admin dialog: ' + JSON.stringify(gaDlg));
  // The steps (DGS 2026-12-19: "In all the popup after clicking the button,
  // highlight that the students must submit all transcripts … whether or not
  // they have submitted these transcripts before"): open/paste, fill in the
  // Student line, attach ALL the transcripts — the one marked step — send.
  // (Until then the attach step came only with transfer credit, P-45.)
  const gaSteps = JSON.parse(await s.evalJs(`JSON.stringify([...document.querySelectorAll('dialog.copy-check ol.copy-steps li')].map((li) => ({ must: li.classList.contains('copy-must'), bold: !!li.querySelector('strong'), text: li.textContent, background: getComputedStyle(li).backgroundColor })))`));
  console.log('  Grad Admin dialog steps:', JSON.stringify(gaSteps.map((t) => (t.must ? '*' : '') + t.text.slice(0, 70))));
  if (gaSteps.length !== 4 || !/^Fill in your name, netID and NDID/.test(gaSteps[1].text) || !/^Send it\./.test(gaSteps[3].text)) throw new Error('Grad Admin dialog steps: ' + JSON.stringify(gaSteps));
  if (gaSteps.filter((t) => t.must).length !== 1 || !gaSteps[2].must || !gaSteps[2].bold || gaSteps[2].text !== 'Attach ALL your transcripts as PDFs — your current Notre Dame transcript and every earlier one, undergraduate and graduate — even if you have sent them before: the Grad Admin and the DGS review this request against them.') throw new Error('the dialog marks ONE step, the transcripts, word for word (DGS 2026-12-19): ' + JSON.stringify(gaSteps));
  // Marked for the eye too: a filled box, unlike its neighbours.
  if (gaSteps[2].background === gaSteps[1].background || /rgba\(0, 0, 0, 0\)|transparent/.test(gaSteps[2].background)) throw new Error('the transcripts step must stand out from the other steps: ' + JSON.stringify(gaSteps.map((t) => t.background)));
  // "Open in my email app" (DGS 2026-09-13): a mailto: to the Grad Admin with
  // the DGS in cc and the subject; the body is the message itself only while
  // the address stays short enough for every client.
  const gaMail = await s.evalJs(`document.querySelector('dialog.copy-check [data-key="copy.email"]')?.getAttribute('href') ?? ''`);
  if (!/^mailto:csalmons%40nd\.edu\?cc=tjung%40nd\.edu&subject=Qualifier%20completion%20to%20record/.test(gaMail)) throw new Error('the Grad Admin dialog must open the email app with To, Cc and Subject: ' + gaMail.slice(0, 120));
  if (!/&body=/.test(gaMail)) throw new Error('the mailto must carry a body');
  // The request has tables, so the email app gets the paste reminder — which
  // repeats the transcripts step (red-team RT-191; all of them since 2026-12-19).
  if (!/Then attach ALL your transcript PDFs — your current Notre Dame transcript and every earlier one — and send\.\]/.test(decodeURIComponent(gaMail))) throw new Error('the email-app placeholder asks for every transcript (RT-191, DGS 2026-12-19): ' + decodeURIComponent(gaMail).slice(-200));
  console.log('  Grad Admin dialog: "Open in my email app" → ' + decodeURIComponent(gaMail).slice(0, 80) + '…'); // decoded before it is cut: a cut inside a %-escape threw
  const gaLead = await s.evalJs(`document.querySelector('dialog.copy-check .copy-lead strong')?.textContent ?? ''`);
  if (!/copied to your clipboard\.$|blocked the clipboard\.$/.test(gaLead)) throw new Error('Grad Admin dialog must lead with the copied-to-clipboard line: ' + gaLead);
  const gaText = gaDlg.full;
  if (!gaText.includes('(You may edit anything above this line)') || !gaText.includes('(DO NOT MODIFY ANYTHING BELOW THIS LINE)')) throw new Error('Grad Admin text must carry the markers: ' + gaText.slice(0, 300));
  // No handbook sections in it (DGS 2026-10-28: "Grad Admin is familiar with the handbook").
  // (The "Checked with" stamp still names the handbook edition: that is no citation.)
  if (/§/.test(gaText)) throw new Error('the Grad Admin text must cite no section: ' + gaText.slice(Math.max(0, gaText.indexOf('§') - 80), gaText.indexOf('§') + 40));
  // What is asked, alone (DGS 2026-12-26: the Grad Admin knows the process),
  // what is attached, the sign-off — no "Action requested" list (DGS 2026-12-28).
  if (!/\n\nI am asking you to record that I have completed the course components of the Ph\.D\. qualifying examination\.\n\nAttached: all my transcripts \(PDF\)\.\n\nThank you!\n\n\(You may edit anything above this line\)\n/.test(gaText)) throw new Error('the qualifier request says what is asked and what is attached, then signs off: ' + gaText.slice(0, 1500));
  // Below the line, its own evidence only (DGS 2026-12-19; the whole
  // standing and the milestone dates went along until then): the courses
  // that complete the components, the qualifier's rows with their tags, and
  // the record's facts. The qualifier's own row reads Met — it counts the
  // course components only since 2026-12-19 (it read In progress with its
  // deadline highlighted until then, the research component still open) —
  // and no line of the request names the research component's date.
  if (!/\nCOURSES THAT COMPLETE THE QUALIFIER’S COURSE COMPONENTS\nCourse\tTitle\tCredits\tGrade\tTerm\tWhere\tCounts toward\tSource\n/.test(gaText) || !/\n\[MET\] Qualifying examination — course components\n    Evidence: 2 of 2 parts done\.\n/.test(gaText) || !/\nABOUT THIS RECORD\n- Program: Ph\.D\., entered Fall \d{4}\n/.test(gaText)) throw new Error('the qualifier request carries its own evidence, tagged: ' + gaText.slice(gaText.indexOf('(DO NOT MODIFY'), gaText.indexOf('(DO NOT MODIFY') + 900));
  // The specialization a line per group with its course, as the core knowledge
  // per area (DGS 2026-12-28), in both flavours of the copy.
  const partsOf = (name) => [...gaText.matchAll(new RegExp(`\\n\\[MET\\] ${name}: ([^\\n]+)\\n    Evidence: (CSE \\d{5}) \\(in the course table above\\)\\.\\n`, 'g'))].map((m) => `${m[1]} — ${m[2]}`);
  const byGroup = partsOf('Specialization');
  if (partsOf('Core knowledge').length !== 3 || byGroup.length !== 3 || new Set(byGroup).size !== 3 || /distinct groups/.test(gaText)) throw new Error('the qualifier request lists the three core areas and the three specialization groups, each with its course: ' + JSON.stringify({ core: partsOf('Core knowledge'), byGroup }));
  console.log('  the qualifier request, group by group:', byGroup.join('; '));
  if (/MY STANDING, REQUIREMENT BY REQUIREMENT|MILESTONE DATES, FOR THE RECORD|Dissertation defense|Doctoral Candidacy|Transfer of Credits|Cumulative GPA of at least|DEADLINE|Dates to keep in mind|Oral Candidacy|18 months/i.test(gaText)) throw new Error('the qualifier request carries nothing of another errand, nor the whole standing, nor a date the page only shows: ' + (gaText.match(/MY STANDING[^\n]*|MILESTONE DATES[^\n]*|Dissertation defense[^\n]*|Doctoral Candidacy[^\n]*|Transfer of Credits[^\n]*|Cumulative GPA[^\n]*|[^\n]*DEADLINE[^\n]*|[^\n]*Dates to keep in mind[^\n]*|[^\n]*Oral Candidacy[^\n]*|[^\n]*18 months[^\n]*/i) ?? [''])[0]);
  await s.shot('grad-admin-dialog');
  await s.shotElement('grad-admin-dialog-steps', 'dialog.copy-check ol.copy-steps');
  await s.evalJs(`document.querySelector('[data-key="copy.ok"]').click()`);
  await s.waitFor(`!document.querySelector('dialog.copy-check')`);
  if ((await s.evalJs(`document.activeElement?.dataset?.key ?? ''`)) !== 'gradadmin.qualifier') throw new Error('focus must return to the request’s own button after OK');

  // The rule on the output side (2026-09-03): since 2026-10-03 it sits in each
  // card's Details, and names its document in full (DGS: CSE handbook,
  // Academic Code or DGS Handbook).
  await s.evalJs(`document.querySelector('details.req-more > summary').click()`);
  const quote = await s.evalJs(`document.querySelector('details.req-more[open] .rule-quote')?.textContent ?? ''`);
  if (!/^(?:CSE Graduate Handbook|Graduate School Academic Code|Graduate School DGS Handbook) §/.test(quote)) throw new Error('a card’s Details must give the rule with its document named: ' + quote.slice(0, 80));
  console.log('  a card’s Details gives the rule:', quote.slice(0, 60));
  await s.shot('rule-quote');
  await s.evalJs(`document.querySelector('details.req-more[open] > summary').click()`); // close it again

  // Courses still "In progress" after their semester ended (blue-team review
  // 2026-10-17, U21). Reset follows, so the record this loads is not kept.
  await checkStaleGrades(s);
  await checkGradeInTable(s);

  // The program is chosen in the opening dialog; Reset brings it back (DGS
  // 2026-09-22). Reset empties the record; the MSCSE record below is then
  // loaded from a file over the fresh MSCSE one.
  await s.evalJs(`(() => { window.__confirm = window.confirm; window.confirm = () => true; document.querySelector('[data-key="tools.reset"]').click(); })()`);
  await s.waitFor(`document.querySelector('.consent-overlay')`);
  if (await s.evalJs(`sessionStorage.getItem('${WITHOUT_KEY}') !== null`)) throw new Error('Reset must forget “Continue without them for now” (the next person has not pressed it)');
  await s.evalJs(goOnWithout()); // and this check looks at results
  // The earlier degrees are the notice's again (DGS 2026-12-08), under the program.
  await s.evalJs(`document.querySelector('[data-key="consent.program.mscse"]').click()`);
  for (const k of ['consent.ack', 'consent.bachelors.elsewhere', 'consent.graduate.none']) await s.evalJs(`document.querySelector('[data-key="${k}"]').click()`);
  await s.evalJs(`document.querySelector('.consent-overlay button.btn').click()`);
  await s.waitFor(`!document.querySelector('.consent-overlay')`);
  await s.evalJs(`(() => { window.confirm = window.__confirm; })()`);
  await s.waitFor(
    `[...document.querySelectorAll('.req-title')].some(e => e.textContent.includes('project'))`,
  );
  await s.shot('app-example-ms');

  // A mid-degree MSCSE record (the old MSCSE example, loaded as a saved file
  // since "Load example" went, 2026-10-17): an MSCSE report must carry no
  // Ph.D. requirement — one example for both once showed an MSCSE student a
  // dissertation and a qualifying examination (DGS 2026-09-18).
  await loadExampleRecord(s, 'mscse');
  const msEx = JSON.parse(await s.evalJs(`JSON.stringify((() => {
    const txt = document.body.innerText;
    return {
      program: JSON.parse(localStorage.getItem('cse-degree-audit/v1/student') ?? '{}').program ?? '',
      courses: [...document.querySelectorAll('table.courses .cid')].map((e) => e.textContent),
      // "candidacy" alone is the MSCSE's own word since 2026-10-04 (the
      // Application for Admission to Master's Degree Candidacy): look for the
      // Ph.D.'s kinds of candidacy instead.
      phdWords: /dissertation|Qualifying Examination|doctoral candidacy|Oral Candidacy Exam/i.test(txt),
      futureGrades: (txt.match(/is still counted, but check the term/g) || []).length,
      rows: [...document.querySelectorAll('.req-title')].map((e) => e.textContent).join(' | '),
    };
  })())`));
  if (msEx.phdWords) throw new Error('the MSCSE example must not put Ph.D. requirements on the page: ' + msEx.rows.slice(0, 200));
  if (!msEx.courses.includes('CSE 68902')) throw new Error('the MSCSE example must carry the §3.4 project course: ' + JSON.stringify(msEx.courses));
  if (msEx.courses.includes('CSE 98900')) throw new Error('the MSCSE example is still the Ph.D. record: ' + JSON.stringify(msEx.courses));
  if (msEx.futureGrades > 0) throw new Error('the example gives a final grade to a semester that has not happened');
  console.log('  an MSCSE record shows an MSCSE report (' + msEx.courses.length + ' courses, project included, no Ph.D. rows)');
  await s.shot('app-example-mscse');

  const summary = await s.evalJs(
    `document.querySelector('.headline')?.textContent + ' | ' + document.querySelector('.dial-text')?.textContent`,
  );
  console.log('  M.S. summary:', summary);
  if (!/\d+\/\d+/.test(summary ?? '')) throw new Error('score dial did not render');

  // Privacy wording against measured behaviour, and Clear where someone who has
  // finished reading actually is (interface review R6/R7, 2026-09-18).
  const privacy = JSON.parse(await s.evalJs(`JSON.stringify((() => {
    const txt = document.body.textContent ?? '';
    return {
      overstated: /only network request|to any third party/.test(txt),
      approved: /Your coursework never leaves this browser/.test(txt),
      ferpa: /FERPA-protected education records remain under your control/.test(txt),
      shared: /On a shared or public computer, clear your record before you walk away — closing the page does not remove it/.test(txt),
      // The browser may clear the record, and Save to a file keeps it
      // (red-team RT-183, DGS 2026-12-11 Q9): never "it never expires".
      browserMayClear: /stays in this browser until you reset it or your browser clears its saved data\. Save it to a file to be sure of keeping it/.test(txt),
      neverExpires: /never expires/.test(txt),
      // The finish card is gone (DGS 2026-09-22): Reset lives in the storage
      // card beside Print and in the tools row; the advisor summary button
      // sits before Reset in that row ("Load example" led it until 2026-10-17).
      finishCard: document.querySelector('.finish-card') ? 'still there' : '',
      clearAtEnd: !!document.querySelector('[data-key="save.reset"]'),
      clearAtTop: !!document.querySelector('[data-key="tools.reset"]'),
      toolsOrder: [...document.querySelectorAll('.masthead-tools .btn')].map((b) => b.getAttribute('data-key')).join(','),
    };
  })())`));
  console.log('  privacy + shared computers:', JSON.stringify({ ...privacy, finishCard: privacy.finishCard.slice(0, 60) }));
  if (privacy.overstated) throw new Error('the overstated privacy claims must be gone');
  if (!privacy.approved || !privacy.ferpa) throw new Error('the approved wording and the FERPA sentence must both be there');
  if (!privacy.shared) throw new Error('the shared-computer line must be in the save card');
  if (!privacy.browserMayClear || privacy.neverExpires) throw new Error('the save card must say the browser may clear the record and Save to a file keeps it, never "never expires" (RT-183): ' + JSON.stringify(privacy));
  if (privacy.finishCard) throw new Error('the finish card must be gone (DGS 2026-09-22)');
  if (!privacy.clearAtEnd || !privacy.clearAtTop) throw new Error('Reset must be in the storage card and the tools row: ' + JSON.stringify(privacy));
  // "Simulate a future semester" sits between the advisor summary and Reset
  // (simulation mode, DGS 2026-10-09; in the mode that slot is a second Exit).
  if (privacy.toolsOrder !== 'tools.save,tools.load,tools.print,save.copy,tools.simulate,tools.reset') throw new Error('tools row order: ' + privacy.toolsOrder);
  if (await s.evalJs(`!![...document.querySelectorAll('button')].find((b) => b.textContent === 'Load example')`)) throw new Error('"Load example" is gone (DGS 2026-10-17)');
  // The who-to-contact card sits top right at desk width, as on the course
  // rules page (DGS 2026-09-30); one card in the document.
  const contactPlace = JSON.parse(await s.evalJs(`JSON.stringify({ inMasthead: !!document.querySelector('.masthead .contact-card'), atEnd: !!document.querySelector('footer .contact-card'), cards: document.querySelectorAll('.contact-card').length, win: innerWidth })`));
  if (!contactPlace.inMasthead || contactPlace.atEnd || contactPlace.cards !== 1) throw new Error('the who-to-contact card belongs top right at desk width, once: ' + JSON.stringify(contactPlace));
  await s.shotElement('masthead-contacts', '.masthead');

  // The example student is gone (DGS 2026-10-17: "remove 'Load example'
  // button and the function"); a record that still holds its rows loses them
  // when it is opened ("Remove automatically"), its advisor and approval
  // tick with them, the student's own course stays, and the page says so
  // once (W-CL528) — in the note it opens with, since red-team RT-180 (it was
  // a notice behind the opening notice). The record is saved without them at once.
  const legacy = exampleRecord('phd');
  legacy.courses = [...legacy.courses.map((c) => ({ ...c, fromExample: true })), { courseId: 'CSE 60772', title: 'Machine Learning', credits: 3, term: legacy.courses[0].term, grade: 'A', origin: 'nd', typedByStudent: true }];
  await s.evalJs(`localStorage.setItem('cse-degree-audit/v1/student', ${JSON.stringify(JSON.stringify(legacy))})`);
  await s.open(baseUrl);
  await s.waitFor(`[...document.querySelectorAll('table.courses .cid')].some((e) => e.textContent === 'CSE 60772')`);
  const after = JSON.parse(await s.evalJs(`JSON.stringify((() => ({
    ids: [...document.querySelectorAll('table.courses .cid')].map((e) => e.textContent),
    stored: (JSON.parse(localStorage.getItem('cse-degree-audit/v1/student') || '{}').courses ?? []).map((c) => c.courseId),
    flags: (JSON.parse(localStorage.getItem('cse-degree-audit/v1/student') || '{}').courses ?? []).filter((c) => 'fromExample' in c).length,
    advisor: JSON.parse(localStorage.getItem('cse-degree-audit/v1/student') || '{}').milestones?.advisorName ?? null,
    note: [...document.querySelectorAll('[data-key="openingNotes.card"] li')].map((t) => t.textContent).find((t) => /example/.test(t)) ?? '',
  }))())`));
  console.log('  an old record with the example’s rows, opened:', JSON.stringify(after));
  if (after.ids.join() !== 'CSE 60772' || after.stored.join() !== 'CSE 60772' || after.flags !== 0) throw new Error('opening a record must take out the example’s rows and keep the student’s own: ' + JSON.stringify(after));
  if (after.advisor !== null) throw new Error('the example’s advisor goes with its rows: ' + after.advisor);
  if (after.note !== '8 example course rows were removed from this record: the example student is no longer part of the app.') throw new Error('the page says so once (W-CL528): ' + after.note);
  // (No storage clear here: the page goes on with this record, and a page
  // whose stored record changed under it takes that for another tab — RT-158.
  // The next check loads its own record over it.)

  // Printing opens the footer's closed disclosure ("Where the rules come
  // from") and closes it again afterwards
  // (trim review 2026-09-18, P-71): a closed <details> prints as a bare
  // heading with nothing under it. The report's folds print as the screen has
  // them (DGS 2026-10-10, item 1: "Let paper match the screen"): printing
  // leaves them alone, and under print media a closed one shows its heading
  // only — Firefox printed every closed fold open until style-app.css said so. The
  // handler listens for beforeprint / afterprint, so dispatching the events
  // stands in for the print dialog headless Chrome cannot show. One report
  // fold is left open beforehand, as a student would leave it.
  await checkStamps(s);
  const printFold = JSON.parse(await s.evalJs(`JSON.stringify((() => {
    const all = () => [...document.querySelectorAll('footer.legal details, #report details')];
    const original = all().map((d) => d.open);
    const kept = all().findIndex((d) => d.matches('#report .req-more'));
    all().forEach((d, i) => { d.open = i === kept; }); // the student's one open fold; the rest closed → opened → closed again
    const before = all().map((d) => d.open);
    window.dispatchEvent(new Event('beforeprint'));
    const during = all().map((d) => d.open);
    window.dispatchEvent(new Event('afterprint'));
    const after = all().map((d) => d.open);
    all().forEach((d, i) => { d.open = original[i]; });
    const footer = all().map((d) => d.matches('footer.legal details'));
    return { n: before.length, kept, footer, report: document.querySelectorAll('#report details').length, before, during, after };
  })())`));
  console.log(`  disclosures around printing (footer and report): ${printFold.before.filter(Boolean).length} open of ${printFold.n} → ${printFold.during.filter(Boolean).length} open while printing (the footer's, and the student's own) → ${printFold.after.filter(Boolean).length} open after`);
  if (printFold.n < 2 || printFold.report < 1 || printFold.kept < 0) throw new Error('expected the footer disclosure and the report\'s folds: ' + JSON.stringify(printFold));
  const wrongWhilePrinting = printFold.during.filter((open, i) => open !== (printFold.footer[i] || printFold.before[i])).length;
  if (wrongWhilePrinting > 0) throw new Error('beforeprint must open the footer\'s disclosure (P-71) and leave every report fold as the student had it (DGS 2026-10-10): ' + JSON.stringify(printFold));
  if (printFold.after.join() !== printFold.before.join()) throw new Error('afterprint must return the disclosures to the state the student had (P-71): ' + JSON.stringify(printFold));
  // Under print media a closed report fold shows only its heading, in every engine.
  await s.send('Emulation.setEmulatedMedia', { media: 'print' });
  await s.settle(100);
  const foldPrint = JSON.parse(await s.evalJs(`JSON.stringify((() => {
    const all = [...document.querySelectorAll('#report details')];
    const shown = all.find((d) => d.getClientRects().length > 0 && d.querySelector('.rule-quote'));
    const folds = shown ? [shown, ...all.filter((d) => d !== shown)] : all;
    folds.forEach((d, i) => { d.open = i === 0; });
    // Firefox prints a closed <details> open whatever the screen does, so the
    // closed folds are judged by the print rule itself (display: none on all
    // but the summary) — and a bare text node, which no rule can hide, fails.
    const inked = (d) => [...d.children].filter((c) => c.tagName !== 'SUMMARY' && getComputedStyle(c).display !== 'none' && c.getClientRects().length > 0).length;
    const unhidden = (d) => [...d.childNodes].filter((c) => (c.nodeType === 3 ? c.textContent.trim() !== '' : c.nodeType === 1 && c.tagName !== 'SUMMARY' && getComputedStyle(c).display !== 'none')).length;
    // Paper ends where the content does: no bottom padding (it printed a blank last sheet).
    const r = { open: inked(folds[0]), closedShowing: folds.slice(1).filter((d) => unhidden(d) > 0).length, closed: folds.length - 1, padBottom: getComputedStyle(document.querySelector('#app')).paddingBottom };
    folds.forEach((d) => { d.open = false; });
    return r;
  })())`));
  await s.send('Emulation.setEmulatedMedia', { media: '' });
  await s.settle(100);
  if (foldPrint.open < 1 || foldPrint.closedShowing > 0) throw new Error('on paper an open report fold prints its text and a closed one its heading only: ' + JSON.stringify(foldPrint));
  if (foldPrint.padBottom !== '0px') throw new Error(`on paper the page must end where the report does (a blank last sheet): #app padding-bottom ${foldPrint.padBottom}`);
  // On paper a card's “Why?” prints its lists, and the line that is only a link
  // stays off it, as every link to the course lists does (red-team RT-170: the
  // Core knowledge card's printed "See the courses for each area: · ·").
  await s.send('Emulation.setEmulatedMedia', { media: 'print' });
  await s.settle(100);
  const courseLinks = JSON.parse(await s.evalJs(`JSON.stringify((() => {
    const seen = (n) => getComputedStyle(n).display !== 'none' && n.getClientRects().length > 0;
    const folds = [...document.querySelectorAll('#report .req-why')];
    const was = folds.map((d) => d.open);
    folds.forEach((d) => { d.open = true; });
    const r = { folds: folds.length, lists: folds.filter((d) => [...d.querySelectorAll('li')].every(seen)).length, links: document.querySelectorAll('#report .req-why .course-link, #report .course-links').length, printed: [...document.querySelectorAll('#report .course-link, #report .course-links')].filter(seen).length };
    folds.forEach((d, i) => { d.open = was[i]; });
    return r;
  })())`));
  await s.send('Emulation.setEmulatedMedia', { media: '' });
  await s.settle(100);
  console.log(`  a card's “Why?” on paper: ${courseLinks.lists} of ${courseLinks.folds} print their lists, ${courseLinks.printed} of ${courseLinks.links} course-list links`);
  if (courseLinks.folds < 1 || courseLinks.lists !== courseLinks.folds || courseLinks.links < 1 || courseLinks.printed > 0) throw new Error('on paper an open “Why?” prints its lists and no link line (RT-170): ' + JSON.stringify(courseLinks));
  console.log(`  report folds on paper: the open one prints its text; ${foldPrint.closed} closed ones print their heading only`);
  // Next steps prints in the page, as the warnings box does (red-team RT-169: a
  // 2026-09-05 print rule hid every .attention, so ⌘P left it off paper) — open,
  // and folded with its own Hide button, whose body paper still shows.
  const nextStepsOnPaper = async () => {
    await s.send('Emulation.setEmulatedMedia', { media: 'print' });
    await s.settle(100);
    const r = JSON.parse(await s.evalJs(NEXT_STEPS_ON_PAPER));
    await s.send('Emulation.setEmulatedMedia', { media: '' });
    await s.settle(100);
    return r;
  };
  const asShown = await nextStepsOnPaper();
  await s.evalJs(`document.querySelector('section.attention .attention-toggle').click()`);
  await s.settle(150);
  const toggled = await nextStepsOnPaper();
  await s.evalJs(`document.querySelector('section.attention .attention-toggle').click()`); // as it was
  await s.settle(150);
  const onPaper = [asShown, toggled];
  if (onPaper.some((r) => !r || r.display === 'none' || r.position !== 'static' || r.height < 20 || r.body === 'none') || asShown.folded === toggled.folded) throw new Error('on paper Next steps prints in the page, open or folded (RT-169): ' + JSON.stringify(onPaper));
  console.log(`  Next steps on paper: in the page, open (${(asShown.folded ? toggled : asShown).height} px) and folded (${(asShown.folded ? asShown : toggled).height} px)`);
  await checkContactWhilePrinting(s, 'index.html');
  await checkResultsPage(s);
  await s.open(baseUrl); // the results file was opened in this tab
  await checkResultsPageGpaAbove(s);

  await driveSimulation(s, baseUrl);
  await driveAppEmbed(s, baseUrl);
  await checkAppAnchorRelay(s, baseUrl);
  await checkRendersLetGo(s, baseUrl);
}

/** Each render of the self-check lets the previous one go (red-team RT-166,
 * 2026-12-11): the theme module kept every masthead's Auto · Light · Dark switch,
 * and with it the whole detached masthead, until a theme was chosen — about 46
 * nodes and 10 listeners per edit. Thirty GPA edits, garbage collected before and
 * after, through DevTools' own counters (Chrome only). */
async function checkRendersLetGo(s, baseUrl) {
  if (process.env.E2E_BROWSER && process.env.E2E_BROWSER !== 'chrome' && process.env.E2E_BROWSER !== 'opera') return;
  await s.evalJs(`localStorage.clear()`);
  await s.open(baseUrl);
  await loadExampleRecord(s, 'phd');
  const counters = async () => {
    await s.send('HeapProfiler.collectGarbage');
    return s.send('Memory.getDOMCounters');
  };
  const before = await counters();
  for (let i = 0; i < 30; i++) {
    await s.evalJs(`(() => { const g = document.querySelector('[data-key="courses.gpa"]'); g.value = '3.${50 + i}'; g.dispatchEvent(new Event('change', { bubbles: true })); })()`);
    await s.settle?.(60);
  }
  const after = await counters();
  const grew = { nodes: after.nodes - before.nodes, listeners: after.jsEventListeners - before.jsEventListeners };
  if (grew.listeners > 60 || grew.nodes > 600) throw new Error('thirty edits must not keep thirty old mastheads alive (red-team RT-166): ' + JSON.stringify({ before, after, grew }));
  console.log(`  thirty GPA edits: ${grew.nodes >= 0 ? '+' : ''}${grew.nodes} nodes, ${grew.listeners >= 0 ? '+' : ''}${grew.listeners} listeners after garbage collection (each render let the last go)`);
  await s.evalJs(`localStorage.clear()`);
  await s.open(baseUrl);
}

/** The self-check framed as on the ND page: its in-page links ask the parent to
 * scroll (red-team RT-199, 2026-12-11). In a frame as tall as the page the
 * browser has nothing to scroll, so a Next steps link or a course's "Counts
 * toward" link was a dead click; the course-rules page already relayed them.
 * Same harness as the course-rules leg: a same-origin parent whose postMessage
 * records the calls. Invented record: the MSCSE example with no milestones, so
 * Next steps asks for the advisor's name under Milestones. */
async function checkAppAnchorRelay(s, baseUrl) {
  const record = { ...exampleRecord('mscse'), milestones: {}, attestations: {} };
  await s.open(new URL('courses.html?view=all', baseUrl).href, '.all-courses table.course-rules');
  const sent = JSON.parse(
    await s.evalJs(`(async () => {
      localStorage.setItem('cse-degree-audit/v1/student', ${JSON.stringify(JSON.stringify(record))});
      sessionStorage.clear(); // a new visit: this frame shares the tab's
      ${goOnWithout()};
      window.__posted = [];
      const original = window.postMessage;
      window.postMessage = function (msg, origin) { window.__posted.push({ type: msg && msg.type, origin, msg }); };
      const wait = async (test, ms, what) => {
        const until = Date.now() + ms;
        while (!test() && Date.now() < until) await new Promise((r) => setTimeout(r, 100));
        if (!test()) throw new Error('the framed self-check: ' + what + ' within ' + ms / 1000 + ' s');
      };
      try {
        const frame = document.createElement('iframe');
        frame.style.cssText = 'width:1082px;height:900px;border:0';
        frame.src = 'index.html?embed=1';
        document.body.append(frame);
        const doc = () => frame.contentDocument;
        await wait(() => !!doc()?.querySelector('.consent-overlay button.btn'), 30000, 'no opening notice');
        const ack = doc().querySelector('[data-key="consent.ack"]');
        if (ack && !ack.checked) ack.click();
        doc().querySelector('.consent-overlay button.btn').click();
        await wait(() => !doc().querySelector('.consent-overlay') && !!doc().querySelector('ol.next-steps a[href="#milestones"]') && !!doc().querySelector('a.req-link'), 20000, 'no Next steps link to Milestones or no "Counts toward" link');
        const scrolls = () => window.__posted.filter((p) => p.type === 'nd-cse-audit:scrollto');
        const clickAndWait = async (link, before) => {
          link.click();
          await wait(() => scrolls().length >= before + 3, 2000, 'no scroll request for ' + link.getAttribute('href'));
          return scrolls().slice(before);
        };
        const step = await clickAndWait(doc().querySelector('ol.next-steps a[href="#milestones"]'), scrolls().length);
        const req = doc().querySelector('a.req-link');
        const reqHref = req.getAttribute('href');
        const counts = await clickAndWait(req, scrolls().length);
        const top = (id) => Math.round(doc().getElementById(id).getBoundingClientRect().top + frame.contentWindow.scrollY);
        const out = {
          step: { origins: step.map((p) => p.origin), offsets: [...new Set(step.map((p) => p.msg.offset))], want: top('milestones') },
          counts: { href: reqHref, origins: counts.map((p) => p.origin), offsets: [...new Set(counts.map((p) => p.msg.offset))], want: top(reqHref.slice(1)) },
        };
        frame.remove();
        return JSON.stringify(out);
      } finally {
        window.postMessage = original;
        localStorage.removeItem('cse-degree-audit/v1/student');
      }
    })()`),
  );
  const origins = JSON.stringify(['https://sites.nd.edu', 'https://cse.nd.edu', 'https://www.nd.edu']);
  for (const [what, got] of [['the Next steps link to Milestones', sent.step], ['the “Counts toward” link ' + sent.counts.href, sent.counts]]) {
    if (JSON.stringify(got.origins) !== origins || got.offsets.length !== 1 || Math.abs(got.offsets[0] - got.want) > 2) throw new Error('embedded, ' + what + ' must ask the parent to scroll to its target (red-team RT-199): ' + JSON.stringify(sent));
  }
  console.log(`  embedded self-check: Next steps → #milestones and “Counts toward” → ${sent.counts.href} each ask the three ND origins to scroll (offsets ${sent.step.offsets[0]}, ${sent.counts.offsets[0]})`);
  await s.open(baseUrl);
}

// Every result is stamped (DGS 2026-10-11, item 8): the footer and the print
// header carry the same "Checked with" line, and "Save to a file" writes the
// stamp — the same fingerprint, the date checked and every row's verdict as
// the page shows it — between savedAt and the record. The download is caught
// in the page, as the simulation save's is.
/** The example record with two of its in-progress courses moved to last
 * year's fall (the example's own IP courses sit in the current semester):
 * ONE warning names the ended semester, both courses and both fix paths,
 * and the Next steps list carries the same as a step linked to the
 * Transcripts card (blue-team review 2026-10-17, U21). */
async function checkStaleGrades(s) {
  const record = exampleRecord('phd');
  const lastFall = { season: 'fall', year: Number(localToday().slice(0, 4)) - 1 };
  // …as a Notre Dame import brought them: "Import again" is offered only for
  // such rows, never for a course the student typed (red-team RT-283).
  for (const c of record.courses) if (c.courseId === 'CSE 60770' || c.courseId === 'CSE 60876') Object.assign(c, { term: lastFall, fromNdTranscript: true });
  await loadExampleRecord(s, 'phd', record);
  const want = `Fall ${lastFall.year} has ended and CSE 60770, CSE 60876 still read In progress — import your updated Notre Dame transcript (Import again) or set each course’s grade.`;
  const stale = JSON.parse(await s.evalJs(`JSON.stringify((() => {
    const step = document.querySelector('[data-key="report.nextsteps"] li[data-step="grades.update"]');
    return {
      lines: [...document.querySelectorAll('.warnings .warning-line')].map((e) => e.textContent.replace(/^⚠ /, '')),
      step: step?.textContent ?? '',
      href: step?.querySelector('a')?.getAttribute('href') ?? '',
      card: document.getElementById('transcripts')?.classList.contains('external-card') ?? false,
      importButton: !!document.querySelector('#transcripts [data-key="import.nd"]'),
    };
  })())`));
  if (!stale.lines.includes(want)) throw new Error('an ended semester with In progress courses must be warned about: ' + JSON.stringify(stale.lines));
  if (stale.lines.filter((l) => /has ended and/.test(l)).length !== 1) throw new Error('one warning per ended semester: ' + JSON.stringify(stale.lines));
  if (stale.href !== '#transcripts' || stale.step !== `Fall ${lastFall.year} has ended and CSE 60770, CSE 60876 still read In progress — import your updated Notre Dame transcript (Import again, in the Transcripts card) or set each course’s grade under Coursework.`) throw new Error('the Next steps list must carry the same step, linked to the Transcripts card: ' + JSON.stringify(stale));
  if (!stale.card || !stale.importButton) throw new Error('the Transcripts card must carry the id the step links to, with the import button inside it: ' + JSON.stringify(stale));
  await s.shotElement('stale-grades-warning', '.warnings');
  await s.shotElement('stale-grades-step', '[data-key="report.nextsteps"]');
  console.log('  courses still In progress after their semester ended: one warning, one step — ' + want);
}

/** “Set each course's grade under Coursework” can be done there (DGS 2026-12-22):
 * the grade is a choice in the course's row. With the record of checkStaleGrades on
 * screen: setting both grades finishes the step, the keyboard stays on the box, and
 * a grade an import read is kept beside the student's until it is set back. */
async function checkGradeInTable(s) {
  const rowOf = (id) => s.evalJs(`[...document.querySelectorAll('table.courses .cid')].find((e) => e.textContent === '${id}').closest('tr').querySelector('.grade-select').dataset.key`);
  const set = async (key, grade, byKey = false) => {
    await s.evalJs(`(() => { const g = document.querySelector('[data-key="${key}"]'); g.focus(); ${byKey ? "g.dispatchEvent(new KeyboardEvent('keydown', { key: 'b', bubbles: true }));" : ''} g.value = '${grade}'; g.dispatchEvent(new Event('change', { bubbles: true })); })()`);
    await s.settle(300);
  };
  const read = (key) => s.evalJs(`JSON.stringify((() => {
    const g = document.querySelector('[data-key="${key}"]');
    const c = JSON.parse(localStorage.getItem('cse-degree-audit/v1/student')).courses[Number('${key}'.split('.')[1])];
    return { shown: g.value, label: g.getAttribute('aria-label'), under: g.parentElement.querySelector('.grade-read')?.textContent ?? null, focus: document.activeElement === g, elsewhere: document.activeElement?.dataset?.key ?? null, grade: c.grade, read: c.gradeRead ?? null, changed: c.changedOnImport ?? null, step: !!document.querySelector('li[data-step="grades.update"]') };
  })())`).then(JSON.parse);
  const [a, b] = [await rowOf('CSE 60770'), await rowOf('CSE 60876')];
  if (!(await read(a)).step) throw new Error('the check needs the step that asks for the grades');
  await set(a, 'A-');
  const first = await read(a);
  if (!first.step || !first.focus || first.shown !== 'A-' || first.grade !== 'A-' || !/^Grade for CSE 60770 \(Fall \d{4}\)$/.test(first.label)) throw new Error('one grade of two set: the box keeps the choice and the focus: ' + JSON.stringify(first));
  await set(b, 'B', true);
  const done = await read(b);
  if (done.step || !done.focus || done.grade !== 'B') throw new Error('the last grade, set by keys, finishes the step and keeps the focus: ' + JSON.stringify(done));
  if (done.read !== 'IP' || JSON.stringify(done.changed) !== '["grade"]' || done.under !== 'Transcript: In progress') throw new Error('a changed transcript grade says what the transcript reads: ' + JSON.stringify(done));
  await s.shotElement('grade-in-table', '#coursework');
  await s.setViewport({ width: 390, height: 844, mobile: true, settleMs: 250 });
  const phone = JSON.parse(await s.evalJs(`JSON.stringify((() => { const row = document.querySelector('[data-key="${b}"]').closest('tr'); const mid = (e) => { const r = e.getBoundingClientRect(); return Math.round(r.top + r.height / 2); }; const g = row.querySelector('.grade-select'); return { term: mid(row.querySelector('abbr.term')), grade: mid(g), tall: Math.round(g.getBoundingClientRect().height), font: parseFloat(getComputedStyle(g).fontSize), over: document.documentElement.scrollWidth - innerWidth }; })())`));
  await s.setViewport({ width: 1400, height: 1900, settleMs: 250 });
  if (Math.abs(phone.term - phone.grade) > 14 || phone.font < 16 || phone.tall < 36 || phone.over > 0) throw new Error('on a phone the grade stands on the line of the term and the credits, in a box a finger can hit and letters iOS does not zoom to: ' + JSON.stringify(phone));
  await set(a, 'IP');
  await set(b, 'IP');
  // Typed with real keys, “B-” is B-: drawn at the first letter, the page lost the
  // second one with the old list, and saved B+ (review 2026-12-22). Drawn after a
  // pause with the focus still on the box, or at once when Tab leaves it.
  const typeGrade = async (key, letters) => {
    await s.evalJs(`document.querySelector('[data-key="${key}"]').focus()`);
    for (const [k, code, vk] of letters) {
      await s.send('Input.dispatchKeyEvent', { type: 'keyDown', key: k, code, text: k.length === 1 ? k : undefined, windowsVirtualKeyCode: vk });
      await s.send('Input.dispatchKeyEvent', { type: 'keyUp', key: k, code, windowsVirtualKeyCode: vk });
      await s.settle(120);
    }
  };
  const MINUS = ['-', 'Minus', 189];
  await typeGrade(b, [['b', 'KeyB', 66], MINUS]);
  await s.settle(1300);
  const typedGrade = JSON.parse(await s.evalJs(`JSON.stringify({ box: document.querySelector('[data-key="${b}"]').value, focus: document.activeElement?.dataset?.key ?? null, saved: JSON.parse(localStorage.getItem('cse-degree-audit/v1/student')).courses[Number('${b}'.split('.')[1])].grade })`));
  if (typedGrade.box !== 'B-' || typedGrade.saved !== 'B-' || typedGrade.focus !== b) throw new Error('a grade typed with keys is the grade saved: ' + JSON.stringify(typedGrade));
  await typeGrade(b, [['c', 'KeyC', 67], MINUS, ['Tab', 'Tab', 9]]);
  await s.settle(300);
  const tabbed = JSON.parse(await s.evalJs(`JSON.stringify({ box: document.querySelector('[data-key="${b}"]').value, focus: document.activeElement?.dataset?.key ?? document.activeElement?.tagName, saved: JSON.parse(localStorage.getItem('cse-degree-audit/v1/student')).courses[Number('${b}'.split('.')[1])].grade })`));
  if (tabbed.box !== 'C-' || tabbed.saved !== 'C-' || tabbed.focus === b || tabbed.focus === 'BODY') throw new Error('Tab after a typed grade saves it and goes on: ' + JSON.stringify(tabbed));
  await set(b, 'IP');
  // “In progress” is read in full at every width, and the table stays in its card. What the
  // words and the browser's own arrow need is the width of the same box without limits: a
  // guess at the arrow passed a box that read “In progre” (review 2026-12-22).
  for (const width of [390, 768, 901, 1024, 1240, 1400]) {
    await s.setViewport({ width, height: 900, settleMs: 250 });
    const wide = JSON.parse(await s.evalJs(`JSON.stringify((() => { const g = document.querySelector('[data-key="${b}"]'); const free = g.cloneNode(false); free.removeAttribute('data-key'); const only = document.createElement('option'); only.textContent = g.selectedOptions[0].textContent; free.append(only); free.style.cssText = 'position: absolute; visibility: hidden; width: auto; min-width: 0; max-width: none'; g.parentElement.append(free); const needs = free.getBoundingClientRect().width; free.remove(); const t = g.closest('table'); return { needs, box: g.getBoundingClientRect().width, sideways: t.parentElement.scrollWidth - t.parentElement.clientWidth }; })())`));
    if (wide.box + 1 < wide.needs || wide.sideways > 0) throw new Error(`at ${width} px the grade must be read in full: ` + JSON.stringify(wide));
  }
  await s.setViewport({ width: 1400, height: 1900, settleMs: 250 });
  const back = await read(b);
  if (back.under !== null || back.read !== null || back.changed !== null || !back.step) throw new Error('set back to the transcript’s grade, nothing is left of the change: ' + JSON.stringify(back));
  // Chosen with the mouse, the last grade goes on to the next step, as every finished step does (DGS 2026-10-17).
  await set(a, 'A-');
  await set(b, 'B');
  const on = await read(b);
  if (on.step || on.focus || on.elsewhere === null) throw new Error('the last grade set, the page goes on to the next step: ' + JSON.stringify(on));
  console.log(`  the grade is set in its row: “Transcript: In progress” stands under it until it is set back; the last one finishes the step and goes on to ${on.elsewhere}, unless it was set by keys; one line on a phone`);
}

// What a grade looks like in the file's text — the detector of
// tests/results-page.test.ts, said independently of the rules that remove one.
const GRADE_TOKEN_SRC = String.raw`(?<![\w§.+\-–’'])(A-|B\+|B-|C\+|C-|B|C|D|F|S|U|W|V)(?![\w+\-’'])`;
const RULE_WORDS_SRC = String.raw`\b(?:a|the|of|an)\s+B\b|\bB (?:or (?:higher|better|above)|floor|average|minimum)\b|\(B\)|\bgrade of [A-D]\b|\bAppendix A\b|\bU\.S\.|\bbelow [BC]\b|\bC- (?:and|or) D\b`;
const GRADE_WORDS_SRC = String.raw`\((A|I)\)|\bgraded (A|I)\b|(?<![\w’'])(A|I) is (?:below|your own)|\bwith an? (A|I)\b|\bIncompletes?\b|\bwithdrawn \(W\)|\baudited \(V\)|\bfailed — earns|\bgraded [A-Z]\b|\bA U\b|\bU grades?\b|pass\/fail|mark “`;
// A figure that ends a sentence ("…: 3.70.") is a figure too (red-team RT-157).
const GPA_FIGURE_SRC = String.raw`(?<![\w§.–-])\d{1,3}\.\d{2,3}(?!\d|\.\d|[–-]|\s*(?:cr\b|credit))`;

// "Print" downloads the results as a web page (DGS 2026-11-22: "When 'Print'
// is clicked, can you generate an HTML page instead of a PDF?" — "1. A
// download; 2. the results only."). The download is caught in the page, as
// "Save to a file"'s is; the file is then read against the page — every card,
// every fold and every course row, one fold left open by the student still
// open — and opened on its own, where it is screenshot. Leaves the page on
// the file: the caller opens the app again.
/** Next steps under print media, as an expression in the page: shown in the
 * page (static), with its body (red-team RT-169). */
const NEXT_STEPS_ON_PAPER = `JSON.stringify((() => {
  const box = document.querySelector('section.attention');
  if (!box) return null;
  const body = box.querySelector('.attention-body');
  const cs = getComputedStyle(box);
  return { display: cs.display, position: cs.position, height: Math.round(box.getBoundingClientRect().height), body: body ? getComputedStyle(body).display : null, folded: box.classList.contains('folded') };
})())`;
async function checkResultsPage(s) {
  // The example, with grades worth hiding: a GPA under 3.0, an F and a W
  // beside its B- (which already falls under the specialization floor).
  const record = exampleRecord('phd');
  const lastFall = { season: 'fall', year: Number(localToday().slice(0, 4)) - 1 };
  record.gpa = 2.8;
  record.courses.push({ courseId: 'CSE 60535', title: 'Computer Vision', credits: 3, term: lastFall, grade: 'F', origin: 'nd' }, { courseId: 'CSE 60647', title: 'Data Science', credits: 3, term: lastFall, grade: 'W', origin: 'nd' });
  await loadExampleRecord(s, 'phd', record);
  const got = JSON.parse(await s.evalJs(`(async () => {
    let blob;
    let printed = 0;
    const files = [];
    const click = HTMLAnchorElement.prototype.click;
    const make = URL.createObjectURL;
    const print = window.print;
    HTMLAnchorElement.prototype.click = function () { if (this.download) { files.push(this.download); return; } return click.call(this); };
    URL.createObjectURL = function (b) { blob = b; return make.call(URL, b); };
    window.print = () => { printed += 1; };
    const fold = document.querySelector('#report details.req-more');
    const wasOpen = fold?.open;
    if (fold) fold.open = true;
    try {
      const button = document.querySelector('[data-key="tools.print"]');
      button.click();
      const t0 = Date.now();
      while (files.length === 0 && Date.now() - t0 < 15000) await new Promise((r) => setTimeout(r, 100));
      const page = {
        cards: document.querySelectorAll('#report .req').length,
        folds: document.querySelectorAll('#report details').length,
        rows: document.querySelectorAll('#coursework table.courses tr').length,
        gradeCells: document.querySelectorAll('#coursework table.courses td[data-label="Grade"]').length,
        grades: [...document.querySelectorAll('#coursework table.courses td[data-label="Grade"]')].map((td) => (td.querySelector('select')?.selectedOptions[0]?.textContent ?? td.textContent).trim()), // the choice shown (DGS 2026-12-22)
        gpaShown: /Cumulative GPA 2\.80 is below the 3\.0 minimum/.test(document.querySelector('#report').textContent),
        foldTitle: fold?.closest('.req')?.querySelector('.req-title')?.textContent ?? '',
        label: button.textContent,
        title: button.title,
      };
      return JSON.stringify({ files, printed, page, text: blob ? await blob.text() : null, toast: [...document.querySelectorAll('.toast')].map((t) => t.textContent).join(' | ') });
    } finally {
      HTMLAnchorElement.prototype.click = click;
      URL.createObjectURL = make;
      window.print = print;
      if (fold) fold.open = wasOpen;
    }
  })()`));
  // A copy to open by hand after a run (the example record only — invented data),
  // and the copy the checks below open on its own.
  const resultsFile = runFile('cse-degree-audit-e2e-results-page.html');
  writeFileSync(resultsFile, got.text ?? '');
  if (!got.text) throw new Error('Print must download the results page: ' + JSON.stringify({ files: got.files, printed: got.printed }));
  if (got.printed !== 0) throw new Error('Print must no longer open the browser’s print dialog');
  const today = localToday();
  const named = new RegExp(`^cse-degree-audit-(phd|mscse)-${today}-results\\.html$`).exec(got.files[0] ?? '');
  if (got.files.length !== 1 || !named) throw new Error(`the results page must be named for the program and the day (cse-degree-audit-<program>-${today}-results.html): ` + JSON.stringify(got.files));
  const name = got.files[0];
  if (got.page.label !== 'Print' || got.page.title !== 'Download your results as a web page, without your grades, to share with your advisor') throw new Error('the button keeps its name and says what it does on hover: ' + JSON.stringify(got.page));
  if (!got.toast.includes(`Your results are downloading as ${name} — open it in any browser to read it, print it or keep it.`)) throw new Error('a toast must name the file: ' + got.toast);
  // The semester the page counts from (DGS 2026-12-26), which the file names.
  const pageSemester = await s.evalJs(`document.querySelector('.masthead .semester-line strong')?.textContent ?? ''`);
  if (!/^(Spring|Summer|Fall) \d{4}$/.test(pageSemester)) throw new Error('the page must name its semester beside the title: ' + JSON.stringify(pageSemester));
  // The file, read against the page.
  const file = JSON.parse(await s.evalJs(`JSON.stringify((() => {
    const html = ${JSON.stringify(got.text)};
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const ids = new Set([...doc.querySelectorAll('[id]')].map((n) => n.id));
    const hrefs = [...doc.querySelectorAll('a[href]')].map((a) => a.getAttribute('href'));
    const open = [...doc.querySelectorAll('#app .req')].find((c) => c.querySelector('.req-title')?.textContent === ${JSON.stringify(got.page.foldTitle)})?.querySelector('details.req-more');
    return {
      doctype: html.startsWith('<!doctype html>'),
      bytes: html.length,
      h1: doc.querySelector('h1')?.textContent ?? '',
      standing: doc.querySelector('.results-standing')?.textContent ?? '',
      checked: doc.querySelector('.results-checked')?.textContent ?? '',
      stamp: doc.querySelector('.results-stamp')?.textContent ?? '',
      foot: doc.querySelector('.results-foot')?.textContent ?? '',
      band: [...doc.querySelectorAll('.results-band .results-brand > span')].map((n) => n.textContent).join(' | '),
      program: doc.querySelector('.results-standing > .results-program')?.textContent ?? '',
      faces: [...html.matchAll(/@font-face \\{[^}]*font-family: "?([^";]+)"?;[^}]*url\\("data:font\\/woff2;base64,[A-Za-z0-9+/=]{20000,}"\\)/g)].map((m) => m[1]).sort().join(', '),
      mark: doc.querySelectorAll('.nd-mark, .masthead, .site-nav, .theme-toggle').length,
      cards: doc.querySelectorAll('#app .req').length,
      folds: doc.querySelectorAll('#app .audit details').length,
      rows: doc.querySelectorAll('#app .results-courses table.courses tr').length,
      removeColumn: doc.querySelectorAll('.cell-remove').length,
      gradeColumn: doc.querySelectorAll('td[data-label="Grade"]').length + [...doc.querySelectorAll('table.courses th')].filter((th) => th.textContent.trim() === 'Grade').length,
      headers: [...(doc.querySelector('.results-courses table.courses tr')?.querySelectorAll('th') ?? [])].map((th) => th.textContent.trim()),
      controls: doc.querySelectorAll('button, input, select, textarea, script, link, iframe, img[src], [onclick]').length,
      floating: doc.querySelectorAll('.floating, .folded, .next-step-ring').length,
      deadJumps: hrefs.filter((h) => h.startsWith('#') && !ids.has(decodeURIComponent(h.slice(1)))),
      relative: hrefs.filter((h) => !/^(#|mailto:|https?:)/.test(h)),
      openFold: open?.open ?? null,
      // Every word of the file a reader sees, but the handbook's quotes and the glossary's definitions.
      leaks: (() => {
        const root = doc.querySelector('#app').cloneNode(true);
        root.querySelectorAll('.rule-quote, blockquote, q, details.glossary, .visually-hidden').forEach((n) => n.remove());
        const texts = [...root.querySelectorAll('*')].flatMap((n) => [...n.childNodes].filter((c) => c.nodeType === 3).map((c) => c.nodeValue)).concat([...root.querySelectorAll('[title]')].map((n) => n.getAttribute('title')));
        // A card's “Why?” says why a course does not count, and not that it was failed or withdrawn.
        const out = [...root.querySelectorAll('.req-why')].flatMap((n) => [...n.textContent.matchAll(/not passed|fail\\w*|withdr\\w*|audit\\w*/gi)].map((m) => m[0] + ' in: ' + n.textContent.slice(0, 160)));
        for (const t of texts) {
          const rest = t.replace(${JSON.stringify(RULE_WORDS_SRC)}.length ? new RegExp(${JSON.stringify(RULE_WORDS_SRC)}, 'g') : /$^/, ' ');
          for (const m of rest.matchAll(new RegExp(${JSON.stringify(GRADE_TOKEN_SRC)}, 'g'))) out.push(m[1] + ' in: ' + t.slice(0, 120));
          for (const m of t.matchAll(new RegExp(${JSON.stringify(GRADE_WORDS_SRC)}, 'g'))) out.push(m[0] + ' in: ' + t.slice(0, 120));
          if (/GPA|grade-point|\baverage\b/i.test(t)) for (const m of t.matchAll(new RegExp(${JSON.stringify(GPA_FIGURE_SRC)}, 'g'))) out.push('GPA ' + m[0] + ' in: ' + t.slice(0, 120));
        }
        return out;
      })(),
      groups: [...doc.querySelectorAll('.static-choice')].map((n) => n.textContent).filter((t) => /^Specialization group for /.test(t)),
      darkBlock: /@media \\(prefers-color-scheme: dark\\)[\\s\\S]*:root:not\\(\\[data-theme="light"\\]\\)/.test(html),
    };
  })())`));
  console.log('  results page:', JSON.stringify({ ...file, deadJumps: file.deadJumps.length, relative: file.relative.length }));
  if (!file.doctype || file.h1 !== 'Graduate Degree Simulation — your results') throw new Error('the file must be a whole page with its heading: ' + JSON.stringify(file));
  if ((named[1] === 'phd') !== file.standing.startsWith('Ph.D.')) throw new Error('the file name and the standing must name the same program: ' + JSON.stringify({ name, standing: file.standing }));
  if (!/^(Ph\.D\.|M\.S\.)[^;]*; entered (Fall|Spring) \d{4}; [^;]*\.$/.test(file.standing) || /GPA/.test(file.standing)) throw new Error('the standing sentence, without the GPA: ' + file.standing);
  // No grade in the file (DGS 2026-11-22: "to ensure those HTML files do not show sensitive data like grades … only in the HTML files generated by the 'Print' button"): the page keeps them all.
  if (!got.page.gpaShown || !['F', 'B-'].every((g) => got.page.grades.includes(g)) || !got.page.grades.some((g) => g.startsWith('W'))) throw new Error('the page itself must still show the grades and the GPA: ' + JSON.stringify({ grades: got.page.grades, gpa: got.page.gpaShown }));
  if (file.leaks.length > 0) throw new Error('the file must name no grade, mark or GPA figure: ' + JSON.stringify(file.leaks));
  console.log(`  results page names no grade: the page shows ${got.page.grades.join(' ')} and a 2.80 GPA; the file none of them`);
  if (!new RegExp(`^Checked on [A-Z][a-z]+ \\d{1,2}, \\d{4} \\(current semester: ${pageSemester}\\) — not an official audit; the A?DGS decides eligibility, the Grad Admin processes it\\.$`).test(file.checked)) throw new Error('the checked line, with the semester the page counts from: ' + file.checked);
  if (!new RegExp(`^Checked with: ${STAMP_RE.source}\\.$`).test(file.stamp)) throw new Error('the file must say what it was checked with: ' + file.stamp);
  if (file.cards !== got.page.cards || file.folds !== got.page.folds || file.rows !== got.page.rows) throw new Error('the file must carry every card, fold and course row the page shows: ' + JSON.stringify({ file, page: got.page }));
  if (file.cards < 5 || file.rows < 6) throw new Error('expected the example record’s cards and courses: ' + JSON.stringify(file));
  // No grades in the file (DGS 2026-11-22: "In the 'Print', remove the grades from the html."): the page has the column, the file does not.
  if (got.page.gradeCells < 5 || file.gradeColumn !== 0 || file.headers.join('|') !== 'Course|Term|Cr|Counts toward') throw new Error('the file’s course tables carry no Grade column: ' + JSON.stringify({ page: got.page.gradeCells, file: file.gradeColumn, headers: file.headers }));
  if (file.controls !== 0 || file.removeColumn !== 0 || file.floating !== 0) throw new Error('the file holds results only — no controls, no Remove column, no floating boxes: ' + JSON.stringify(file));
  if (file.deadJumps.length > 0 || file.relative.length > 0) throw new Error('every link in the file must lead somewhere: ' + JSON.stringify({ dead: file.deadJumps, relative: file.relative }));
  if (file.openFold !== true) throw new Error('a fold the student left open stays open in the file: ' + JSON.stringify(got.page.foldTitle));
  if (!file.groups.some((t) => /^Specialization group for CSE \d{5}: \S/.test(t))) throw new Error('a specialization-group dropdown reads as its name and its choice: ' + JSON.stringify(file.groups));
  if (!file.darkBlock) throw new Error('the file must carry the night colours for a dark device');
  // The app's look (DGS 2026-12-23: "did you match the visual style of those with the current one of app?"): its band with both
  // names, the program in its block, its two typefaces in the file — and not the University's mark (DECISIONS 2026-12-22).
  if (file.band !== 'University of Notre Dame | Computer Science and Engineering' || file.mark !== 0) throw new Error('the file opens under the app’s band, the names in plain type: ' + JSON.stringify({ band: file.band, mark: file.mark }));
  if (!/^(Ph\.D\.|M\.S\. in CSE) \(CSE Handbook §[34]\)$/.test(file.program)) throw new Error('the program as the page names it: ' + file.program);
  if (file.faces !== 'Libre Franklin, Lora') throw new Error('the file must carry the app’s two typefaces: ' + file.faces);
  if (!/nothing was sent anywhere/.test(file.foot)) throw new Error('the footer: ' + file.foot);
  // The file on its own, opened from disk as a student opens it. A blob: URL the
  // page makes would inherit the page's Content-Security-Policy (red-team
  // RT-225), which refuses the file's own <style>; a file on disk inherits none.
  await s.send('Page.navigate', { url: pathToFileURL(resultsFile).href });
  await s.waitFor(`document.querySelector('#app.results-file .audit') && document.readyState === 'complete'`);
  const look = JSON.parse(await s.evalJs(`(async () => {
    await document.fonts.ready;
    const css = (q) => getComputedStyle(document.querySelector(q));
    const band = document.querySelector('.results-band').getBoundingClientRect();
    return JSON.stringify({
      bg: getComputedStyle(document.body).backgroundColor, width: document.documentElement.scrollWidth, view: window.innerWidth, policies: [...document.querySelectorAll('details.req-more > summary')].length,
      faces: [...document.fonts].map((f) => f.family.replace(/["']/g, '') + ' ' + f.status).filter((f) => !/ Wait |^Half Circle /.test(f)).sort().join(', '), // the stand-ins (“… Wait”) and the ◐ mark's (“Half Circle”) are faces of the device
      band: css('.results-band').backgroundColor, bandWide: band.left <= 0 && band.right >= document.documentElement.clientWidth && band.top === 0,
      title: css('.results-band h1').fontFamily.split(',')[0].replace(/["']/g, ''), text: getComputedStyle(document.body).fontFamily.split(',')[0].replace(/["']/g, ''),
      steps: document.querySelector('.attention h3') ? css('.attention h3').borderTopWidth + ' ' + css('.attention h3').backgroundColor : 'none',
    });
  })()`));
  if (look.faces !== 'Libre Franklin loaded, Lora loaded' || look.title !== 'Lora' || look.text !== 'Libre Franklin') throw new Error('opened on its own, the file must be set in the app’s typefaces: ' + JSON.stringify(look));
  if (look.band !== 'rgb(12, 35, 64)' || !look.bandWide) throw new Error('the file must open under the app’s navy band, edge to edge: ' + JSON.stringify(look));
  if (look.steps !== '3px rgb(225, 232, 242)') throw new Error('Next steps in the file must have the heading of the app’s box: ' + JSON.stringify(look));
  if (look.width > look.view + 1) throw new Error('the file must not scroll sideways: ' + JSON.stringify(look));
  await checkNotMetRed(s, 'the Print file', { least: 1 });
  // The file printed keeps its Next steps (red-team RT-169): it copies the page's
  // stylesheets, whose print rule hid them.
  await s.send('Emulation.setEmulatedMedia', { media: 'print' });
  await s.settle(100);
  const filePaper = JSON.parse(await s.evalJs(NEXT_STEPS_ON_PAPER));
  // Dark words on the sheet, and no requirement cut in two (2026-12-23).
  const sheet = JSON.parse(await s.evalJs(`JSON.stringify((() => { const css = (q) => getComputedStyle(document.querySelector(q)); return { band: css('.results-band').backgroundColor, title: css('.results-band h1').color, row: css('.audit .req').breakInside, line: css('table.courses tr').breakInside,
    key: css('.course-key').breakInside, keep: css('.results-keep').breakInside,
    // Each group's heading in one block with its first row (Safari's engine leaves a heading alone otherwise), and the closing line inside the last card.
    alone: [...document.querySelectorAll('.audit .group-head')].filter((h) => !(h.parentElement.classList.contains('results-keep') && h.parentElement.lastElementChild !== h && !h.parentElement.lastElementChild.classList.contains('group-intro'))).map((h) => h.textContent),
    foot: document.querySelector('.results-courses')?.lastElementChild?.classList.contains('results-foot') === true }; })())`));
  await s.send('Emulation.setEmulatedMedia', { media: '' });
  await s.settle(100);
  if (sheet.band !== 'rgba(0, 0, 0, 0)' || sheet.title !== 'rgb(12, 35, 64)' || sheet.row !== 'avoid' || sheet.line !== 'avoid') throw new Error('the file on paper: dark words, rows kept whole: ' + JSON.stringify(sheet));
  if (sheet.key !== 'avoid' || sheet.keep !== 'avoid' || sheet.alone.length > 0 || !sheet.foot) throw new Error('the file on paper: the course key whole, a heading with its first row, the closing line in the last card: ' + JSON.stringify(sheet));
  if (!filePaper || filePaper.display === 'none' || filePaper.height < 20 || filePaper.body === 'none') throw new Error('on paper the Print file keeps its Next steps (RT-169): ' + JSON.stringify(filePaper));
  console.log(`  results page on paper: Next steps prints (${filePaper.height} px)`);
  await s.shot('results-page');
  await s.shotElement('results-page-courses', '.results-courses');
  await s.setViewport({ width: 390, height: 900, mobile: true });
  await s.evalJs(`window.scrollTo(0, 0)`);
  // The page hides the report's own score on a phone (its summary shows it); the file has no summary, so it keeps it.
  const narrow = JSON.parse(await s.evalJs(`JSON.stringify({ width: document.documentElement.scrollWidth, view: window.innerWidth, score: getComputedStyle(document.querySelector('.audit .scorehead')).display, meters: getComputedStyle(document.querySelector('.audit > .meters')).display })`));
  if (narrow.score === 'none' || narrow.meters === 'none') throw new Error('on a phone the file must still show the score and the meters: ' + JSON.stringify(narrow));
  await s.shot('results-page-phone');
  await s.setViewport({ width: 1400, height: 1900 });
  if (narrow.width > narrow.view + 1) throw new Error('the file must fit a phone: ' + JSON.stringify(narrow));
  // On a dark device the file takes the page's night colours by itself (it has no theme switch to run).
  let dark = 'skipped — this harness engine cannot set the device’s light/dark setting';
  try {
    await s.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'dark' }] });
    await s.settle(150);
    const bg = await s.evalJs(`getComputedStyle(document.body).backgroundColor`);
    if (bg !== 'rgb(9, 27, 52)') throw new Error('on a dark device the file must be the page’s navy night page: ' + bg);
    await s.shot('results-page-dark');
    dark = bg;
  } catch (e) {
    if (!/no translation/.test(String(e?.message ?? e))) throw e;
  } finally {
    await s.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: '' }] }).catch(() => {});
  }
  console.log(`  results page on a dark device: ${dark}`);
  console.log(`  results page opened on its own: ${look.policies} "Relevant Policies" folds, background ${look.bg}, fits a phone (${narrow.width}px)`);
}

// A GPA at or above the minimum (red-team RT-157). The sentence that leaked
// was the candidacy card's checklist — "Cumulative GPA of 3.0 or better:
// 3.55.", whose full stop kept the figure from the rule that reworded it —
// and that checklist left the page on 2026-12-19 (admission to candidacy is a
// date the page shows and does not check; its line states the rule, never the
// student's figure). What is left to prove is the same promise on the
// sentence that still carries the figure, the GPA card's: the file says the
// GPA meets the minimum and names no figure. The record above has a GPA under
// 3.0, whose sentence was always caught.
async function checkResultsPageGpaAbove(s) {
  const record = exampleRecord('phd');
  record.gpa = 3.55;
  await loadExampleRecord(s, 'phd', record);
  const got = JSON.parse(await s.evalJs(`(async () => {
    let blob;
    const click = HTMLAnchorElement.prototype.click;
    const make = URL.createObjectURL;
    HTMLAnchorElement.prototype.click = function () { if (this.download) return; return click.call(this); };
    URL.createObjectURL = function (b) { blob = b; return make.call(URL, b); };
    try {
      const shown = /Cumulative GPA 3\.55 meets the 3\.0 minimum/.test(document.querySelector('#report').textContent);
      document.querySelector('[data-key="tools.print"]').click();
      const t0 = Date.now();
      while (!blob && Date.now() - t0 < 15000) await new Promise((r) => setTimeout(r, 100));
      const doc = new DOMParser().parseFromString(blob ? await blob.text() : '', 'text/html');
      const root = doc.querySelector('#app')?.cloneNode(true);
      root?.querySelectorAll('.rule-quote, blockquote, q, details.glossary, .visually-hidden').forEach((n) => n.remove());
      const texts = root ? [...root.querySelectorAll('*')].flatMap((n) => [...n.childNodes].filter((c) => c.nodeType === 3).map((c) => c.nodeValue)) : [];
      const figure = new RegExp(${JSON.stringify(GPA_FIGURE_SRC)}, 'g');
      return JSON.stringify({
        shown,
        file: !!blob,
        line: texts.find((t) => /Cumulative GPA meets the/.test(t)) ?? '',
        admission: texts.filter((t) => /A cumulative GPA of 3\.0 or better/.test(t)).length,
        leaks: texts.filter((t) => /GPA|grade-point|\baverage\b/i.test(t) && figure.test(t)).map((t) => t.slice(0, 120)),
      });
    } finally {
      HTMLAnchorElement.prototype.click = click;
      URL.createObjectURL = make;
    }
  })()`));
  console.log('  results page, a GPA above the minimum:', JSON.stringify(got));
  if (!got.shown) throw new Error('the GPA card must show the figure on the page — the check proves nothing otherwise: ' + JSON.stringify(got));
  if (!got.file || got.leaks.length > 0 || !/Cumulative GPA meets the 3\.0 minimum/.test(got.line)) throw new Error('the file must say "Cumulative GPA meets the 3.0 minimum" and name no GPA figure: ' + JSON.stringify(got));
}

async function checkStamps(s) {
  const lines = JSON.parse(await s.evalJs(`JSON.stringify({
    footer: document.querySelector('footer.legal .legal-stamp')?.textContent ?? '',
    print: document.querySelector('.print-header .print-stamp')?.textContent ?? '',
  })`));
  console.log('  footer:', lines.footer);
  const m = new RegExp(`^Checked with: ${STAMP_RE.source}\\.$`).exec(lines.footer);
  if (!m) throw new Error('the footer must say what the results were checked with: ' + JSON.stringify(lines.footer));
  if (lines.print !== lines.footer) throw new Error('the print header must carry the footer’s "Checked with" line: ' + JSON.stringify(lines));
  await s.shotElement('footer-stamp', 'footer.legal');
  const saved = JSON.parse(await s.evalJs(`(async () => {
    let blob;
    const click = HTMLAnchorElement.prototype.click;
    const make = URL.createObjectURL;
    const files = [];
    HTMLAnchorElement.prototype.click = function () { if (this.download) { files.push(this.download); return; } return click.call(this); };
    URL.createObjectURL = function (b) { blob = b; return make.call(URL, b); };
    try {
      document.querySelector('[data-key="save.file"]').click();
      return JSON.stringify({ files, text: blob ? await blob.text() : null });
    } finally {
      HTMLAnchorElement.prototype.click = click;
      URL.createObjectURL = make;
    }
  })()`));
  const payload = saved.text ? JSON.parse(saved.text) : null;
  const keys = payload ? Object.keys(payload) : [];
  const st = payload?.stamp;
  console.log('  saved file:', JSON.stringify({ files: saved.files, keys, fingerprint: st?.rules?.fingerprint, app: st?.app?.commit, auditDate: st?.auditDate, verdicts: st ? Object.keys(st.verdicts).length : 0 }));
  if (keys.join() !== 'savedAt,stamp,student') throw new Error('the saved file must hold savedAt, the stamp and the record, in that order: ' + keys.join());
  if (st.rules.fingerprint !== m[1] || !/^\d{4}-\d{2}-\d{2}$/.test(st.auditDate) || !/^[0-9a-f]{7}$/.test(st.app.commit) || st.handbook.edition === '' || Object.keys(st.verdicts).length < 10 || !Object.values(st.verdicts).every((v) => /^(met|unmet|in_progress|needs_dgs_review|cannot_evaluate|not_applicable|date)\b/.test(v))) throw new Error('the saved stamp must carry the footer’s fingerprint, the date, the build, the handbook and every row’s verdict: ' + JSON.stringify(st).slice(0, 400));
  // A date line is stamped with what it showed — "date {Due …}" — never a
  // status word (2026-12-19): `npm run reproduce` then re-checks the date,
  // and a file can never claim that a step the page does not check was met.
  const dated = Object.entries(st.verdicts).filter(([id]) => /^(phd\.(qualifier\.research|candidacy|candidacyAdmission|timeLimit)|ms\.timeLimit)$/.test(id));
  if (dated.length === 0 || !dated.every(([, v]) => /^date \{((Due|Was due) [^}]+|no date)\}$/.test(v))) throw new Error('the saved stamp gives each date line its date, and only that: ' + JSON.stringify(dated));
  const datedElsewhere = Object.entries(st.verdicts).filter(([id, v]) => /^date\b/.test(v) && !dated.some(([d]) => d === id));
  if (datedElsewhere.length > 0) throw new Error('only a date line is stamped as a date: ' + JSON.stringify(datedElsewhere));
  console.log('  saved file, the date lines:', JSON.stringify(Object.fromEntries(dated)));
  // The file is named for the program and the day it is saved, so copies saved
  // on different days are told apart (blue-team review 2026-10-17, U24):
  // cse-degree-audit-phd-2026-10-21.json. The stamp's auditDate is the day the
  // check counted from: the same, but for the last days of December (2026-12-26).
  const expectedName = `cse-degree-audit-${payload.student.program}-${localToday()}.json`;
  if (saved.files.length !== 1 || saved.files[0] !== expectedName) throw new Error(`the record file must be named for the program and the day it is saved (${expectedName}): ` + JSON.stringify(saved.files));
  if (st.auditDate < localToday()) throw new Error('the check counts from today, or from the semester about to begin: ' + st.auditDate);
}

// E2E: simulation mode (DGS 2026-10-09; driven end to end since the review
// fix of 2026-10-09, and through the whole mode since the closing verification
// the same day). The record is the example. The real record's storage key
// must stay byte-identical through entering, moving the semester two years
// on, planning courses in the copy, saving the plan to a file, a reload,
// Start over and Exit, while the simulation's own key holds the plan; the
// mode must be marked on the page — on a phone too, beside the report
// headline, where the sticky bar hides, and in the frame; nothing that sends
// may be active inside it, and Next steps must say so in ONE step; a saved
// plan loaded OUTSIDE the mode reopens the mode and leaves the record alone;
// the course-rules page is not touched by a stored simulation.
async function driveSimulation(s, baseUrl) {
  const LS = 'cse-degree-audit/v1/student';
  const SIM = 'cse-degree-audit/v1/simulation';
  await s.open(baseUrl);
  await s.evalJs(`localStorage.clear()`);
  await s.open(baseUrl);
  await s.waitFor(`document.querySelectorAll('.req').length > 5`);
  // The mid-degree Ph.D. record (scripts/e2e/example-record.mjs) as the record.
  await loadExampleRecord(s, 'phd');
  const realBefore = await s.evalJs(`localStorage.getItem('${LS}')`);
  if (!realBefore) throw new Error('the record must be saved before the simulation starts');
  const outside = JSON.parse(await s.evalJs(`JSON.stringify({
    title: document.title,
    courses: document.querySelectorAll('table.courses .cid').length,
    banner: !!document.querySelector('.simulation-banner'),
    tools: !!document.querySelector('[data-key="tools.simulate"]'),
    coursework: !!document.querySelector('[data-key="coursework.simulate"]'),
    marked: document.documentElement.classList.contains('simulation'),
    chips: document.querySelectorAll('.chip-simulation').length,
    sim: localStorage.getItem('${SIM}'),
  })`));
  if (outside.banner || !outside.tools || !outside.coursework || outside.marked || outside.chips !== 0 || outside.sim !== null) throw new Error('outside the mode: ' + JSON.stringify(outside));
  // The report's pills and deadline chips, row by row: what a semester change must move.
  const reportState = () => s.evalJs(`JSON.stringify([...document.querySelectorAll('.audit .req')].map((r) => [r.id, r.querySelector('.pill')?.textContent ?? '', [...r.querySelectorAll('.chip.deadline')].map((c) => c.textContent).join('|')]))`);
  // Every sending or importing button, by data-key: inactive with a reason
  // (aria-disabled + title), never a bare disabled; 'absent' when not rendered.
  const inertButtons = (keys) => s.evalJs(`JSON.stringify(Object.fromEntries(${JSON.stringify(keys)}.map((k) => { const b = document.querySelector('[data-key="' + k + '"]'); return [k, b ? { disabled: b.getAttribute('aria-disabled'), reason: b.getAttribute('title') ?? '' } : 'absent']; })))`);

  // The way in, from the tools row.
  await s.evalJs(`document.querySelector('[data-key="tools.simulate"]').click()`);
  await s.waitFor(`document.querySelector('.simulation-banner')`);
  await s.settle();
  const entered = JSON.parse(await s.evalJs(`JSON.stringify((() => {
    const sim = JSON.parse(localStorage.getItem('${SIM}') ?? 'null');
    return {
      lead: document.querySelector('.simulation-lead')?.textContent ?? '',
      marked: document.documentElement.classList.contains('simulation'),
      title: document.title,
      focused: document.activeElement?.dataset?.key ?? '',
      picked: document.querySelector('[data-key="simulation.term"]')?.selectedOptions[0]?.textContent ?? '',
      term: sim && sim.term ? sim.term : null,
      simCourses: sim && sim.student ? sim.student.courses.length : -1,
      mastheadChip: !!document.querySelector('.masthead .chip-simulation'),
      headlineChip: !!document.querySelector('.audit .scorehead .headline .chip-simulation'),
      standing: (document.body.textContent.match(/simulated current semester: (Spring|Summer|Fall) \\d{4}/) ?? [''])[0],
      status: document.querySelector('.visually-hidden[role="status"]')?.textContent ?? '',
      exits: ['simulation.exit', 'tools.simulate.exit', 'simulation.strip.exit'].filter((k) => !document.querySelector('[data-key="' + k + '"]')),
      resetLabel: document.querySelector('[data-key="tools.reset"]')?.textContent ?? '',
      wayIn: !!document.querySelector('[data-key="tools.simulate"], [data-key="coursework.simulate"]'),
      real: localStorage.getItem('${LS}'),
    };
  })())`));
  entered.inert = JSON.parse(await inertButtons(['gradadmin.transfer', 'gradadmin.qualifier', 'save.copy', 'save.summary', 'import.nd', 'review.copy'])); // one Grad Admin button per request since 2026-12-19
  console.log('  entered:', JSON.stringify({ ...entered, real: entered.real === realBefore ? 'unchanged' : 'CHANGED' }));
  if (!/^Simulation mode — this page is pretending it is (Spring|Summer|Fall) \d{4}; nothing here is your record\.$/.test(entered.lead)) throw new Error('the banner must name the semester: ' + entered.lead);
  if (!entered.picked || !entered.lead.includes(entered.picked) || !entered.title.startsWith('Simulating ' + entered.picked)) throw new Error('the banner, the picker and the tab title must name the same semester: ' + JSON.stringify([entered.lead, entered.picked, entered.title]));
  if (entered.title !== 'Simulating ' + entered.picked + ' — ' + outside.title) throw new Error('the tab title must be the original title behind the semester: ' + JSON.stringify([entered.title, outside.title]));
  if (!entered.marked || !entered.mastheadChip || !entered.headlineChip) throw new Error('the mode must be marked on the page: ' + JSON.stringify(entered));
  if (entered.standing !== 'simulated current semester: ' + entered.picked) throw new Error('the Your standing chip must name the simulated semester: ' + JSON.stringify([entered.standing, entered.picked]));
  if (entered.focused !== 'simulation.term') throw new Error('entering must focus the semester picker, not ' + entered.focused);
  if (!/^Simulation mode on: this page is pretending it is /.test(entered.status)) throw new Error('entering must be announced: ' + entered.status);
  if (!entered.term || entered.simCourses !== outside.courses) throw new Error('the simulation key must hold the semester and a copy of the record: ' + JSON.stringify(entered));
  for (const [k, v] of Object.entries(entered.inert)) {
    if (v === 'absent' || v.disabled !== 'true' || !/simulation mode/.test(v.reason)) throw new Error(`${k} must be inactive in the mode (aria-disabled="true") with a reason that names the mode, got ${JSON.stringify(v)}`);
  }
  if (entered.exits.length > 0 || !/^Start the simulation over/.test(entered.resetLabel) || entered.wayIn) throw new Error('the three ways out, the renamed Reset, no way in: ' + JSON.stringify(entered));
  if (entered.real !== realBefore) throw new Error('entering the mode must not touch the real record’s key');
  await s.shot('simulation-mode');
  await s.shotElement('simulation-banner', '.simulation-banner');

  // Two years on, same season: the report must move (a deadline comes due or
  // passes, a pill changes), the page must say so, and the record must not.
  const reportAtEntry = await reportState();
  const later = await s.evalJs(`(() => {
    const sel = document.querySelector('[data-key="simulation.term"]');
    const [season, year] = sel.selectedOptions[0].textContent.split(' ');
    const want = season + ' ' + (Number(year) + 2);
    const o = [...sel.options].find((x) => x.textContent === want);
    if (!o) throw new Error('the picker has no option ' + want + ': ' + [...sel.options].map((x) => x.textContent).join(', '));
    sel.value = o.value;
    sel.dispatchEvent(new Event('change'));
    return want;
  })()`);
  await s.waitFor(`(document.querySelector('.simulation-lead')?.textContent ?? '').includes(${JSON.stringify(later)})`);
  await s.settle();
  const reportLater = await reportState();
  const moved = JSON.parse(await s.evalJs(`JSON.stringify({
    title: document.title,
    status: document.querySelector('.visually-hidden[role="status"]')?.textContent ?? '',
    standing: (document.body.textContent.match(/simulated current semester: (Spring|Summer|Fall) \\d{4}/) ?? [''])[0],
    year: document.querySelector('[data-key="course.new.year"]')?.value ?? '',
    real: localStorage.getItem('${LS}'),
  })`));
  const changedRows = JSON.parse(reportLater).filter((row, i) => JSON.stringify(row) !== JSON.stringify(JSON.parse(reportAtEntry)[i]));
  console.log('  moved to ' + later + '; report rows that changed:', JSON.stringify(changedRows));
  if (changedRows.length === 0) throw new Error('moving the simulation two years on must change the report (a pill or a deadline chip): ' + reportLater);
  if (!moved.title.startsWith('Simulating ' + later) || moved.standing !== 'simulated current semester: ' + later) throw new Error('the title and the standing chip must follow the semester: ' + JSON.stringify(moved));
  if (!moved.status.startsWith('Simulated current semester: ' + later)) throw new Error('a semester change must be announced: ' + moved.status);
  if (moved.year !== later.split(' ')[1]) throw new Error('the course form’s year must default to the simulated year: ' + JSON.stringify([moved.year, later]));
  if (moved.real !== realBefore) throw new Error('changing the semester must not touch the real record’s key');
  // Two years on, the example's in-progress courses sit in an ended semester:
  // the warning names them without "Import again", inert in the mode, and
  // the Next steps item links to Coursework (DGS 2026-10-25).
  const simStale = JSON.parse(await s.evalJs(`JSON.stringify({
    lines: [...document.querySelectorAll('.warnings .warning-line')].map((e) => e.textContent.replace(/^⚠ /, '')).filter((l) => /has ended and/.test(l)),
    href: document.querySelector('[data-key="report.nextsteps"] li[data-step="grades.update"] a')?.getAttribute('href') ?? '',
  })`));
  if (simStale.lines.length === 0 || !simStale.lines.every((l) => /^In this simulation, (Spring|Summer|Fall) \d{4} has ended and .* still reads? In progress — give (it|each course) the grade you expect under Coursework\.$/.test(l)) || simStale.href !== '#coursework')
    throw new Error('in simulation mode an ended semester’s In progress courses must be warned about without “Import again”: ' + JSON.stringify(simStale));
  await s.shotElement('simulation-stale-grades', '.warnings');
  console.log('  simulation, ended semester: ' + simStale.lines[0]);
  await checkCardStripes(s, ['bad']); // two years on, the example has overdue cards
  await checkNotMetRed(s, 'overdue cards', { least: 1, overdue: true });
  // …and the ring a band for each count of the headline: met in green, what is
  // overdue in red after it — never the met band itself (2026-12-22).
  const ring = JSON.parse(await s.evalJs(`JSON.stringify((() => {
    const d = document.querySelector('.audit .dial');
    const len = (q) => parseFloat(d.querySelector(q)?.getAttribute('stroke-dasharray') ?? '0');
    return { overdue: len('.dial-arc-overdue'), met: len('.dial-arc:not(.dial-arc-conditional):not(.dial-arc-overdue)'), metStroke: d.querySelector('.dial-arc:not(.dial-arc-conditional):not(.dial-arc-overdue)').getAttribute('stroke'), says: document.querySelector('.audit .headline').textContent };
  })())`));
  if (!(ring.overdue > 0) || ring.metStroke !== 'var(--ok)' || !/overdue/.test(ring.says)) throw new Error('the ring must show what is overdue as a band of its own: ' + JSON.stringify(ring));
  console.log(`  the ring: met ${ring.met.toFixed(0)}, overdue ${ring.overdue.toFixed(0)} of 201 ("${ring.says}")`);

  // Plan two courses in the simulated semester: one the sheet knows, with the
  // grade expected (A) — it must COUNT; and one the sheet does not know — it
  // brings the review card, whose send button must be inert like the others.
  const [laterSeason, laterYear] = later.split(' ');
  const plan = async (id, grade) => {
    await s.evalJs(`(() => {
      const set = (k, v) => { const e = document.querySelector('[data-key="' + k + '"]'); e.value = v; e.dispatchEvent(new Event('input')); e.dispatchEvent(new Event('change')); };
      set('course.new.id', ${JSON.stringify(id)});
      set('course.new.credits', '3');
      set('course.new.season', ${JSON.stringify(laterSeason.toLowerCase())});
      set('course.new.year', ${JSON.stringify(laterYear)});
      set('course.new.grade', ${JSON.stringify(grade)});
      document.querySelector('[data-key="course.new.add"]').click();
    })()`);
    await s.waitFor(`[...document.querySelectorAll('table.courses .cid')].some((e) => e.textContent === ${JSON.stringify(id)})`);
  };
  await plan('CSE 60772', 'A');
  await plan('MATH 60610', 'A');
  await s.waitFor(`document.querySelector('#dgs-review .cid')`); // the card is always shown (2026-10-16); its first course
  await s.settle();
  const planned = JSON.parse(await s.evalJs(`JSON.stringify((() => {
    const sim = JSON.parse(localStorage.getItem('${SIM}') ?? 'null');
    const tr = [...document.querySelectorAll('table.courses tr')].find((tr) => tr.querySelector('.cid')?.textContent === 'CSE 60772');
    return {
      row: sim && sim.student.courses.find((c) => c.courseId === 'CSE 60772'),
      counts: !!tr?.querySelector('td.counts .mark-counts'),
      countsText: tr?.querySelector('td.counts')?.textContent ?? '',
      planNote: tr?.querySelector('td.counts .plan-note')?.textContent ?? null,
      problemLinks: document.querySelectorAll('.req-problem').length,
      reviewed: !!document.querySelector('#dgs-review .cid'),
      reviewSentence: /In simulation mode nothing is sent: these are the courses this plan would put before the DGS/.test(document.querySelector('#dgs-review')?.textContent ?? ''),
      gradAdminSentence: /In simulation mode nothing is sent/.test(document.querySelector('#grad-admin')?.textContent ?? ''),
      cardChips: ['#dgs-review', '#grad-admin'].map((id) => !!document.querySelector(id + ' .chip-simulation')),
      steps: [...document.querySelectorAll('[data-key="report.nextsteps"] ol.next-steps li')].map((li) => ({ text: li.textContent, href: li.querySelector('a')?.getAttribute('href') ?? null })),
      real: localStorage.getItem('${LS}'),
    };
  })())`));
  planned.inert = JSON.parse(await inertButtons(['review.copy', 'gradadmin.transfer', 'gradadmin.qualifier', 'save.copy', 'save.summary']));
  console.log('  planned:', JSON.stringify({ ...planned, real: planned.real === realBefore ? 'unchanged' : 'CHANGED' }));
  if (!planned.row || planned.row.grade !== 'A' || planned.row.term.season !== laterSeason.toLowerCase() || planned.row.term.year !== Number(laterYear)) throw new Error('the planned course must be in the simulation key with its semester and grade: ' + JSON.stringify(planned.row));
  if (!planned.counts) throw new Error('a course planned with the grade expected must count: ' + JSON.stringify(planned.countsText));
  // The course rules' word on a planned course (DGS 2026-10-11, item 19): the
  // live sheet has CSE 60772 typically offered in the fall, so a spring plan
  // says so and a fall plan says nothing.
  if (laterSeason === 'Spring' ? planned.planNote !== `Schedule: typically offered in fall; planned for ${later}.` : planned.planNote !== null) throw new Error(`a ${later} plan of CSE 60772 (typically offered in fall) — wrong schedule note: ` + JSON.stringify(planned.planNote));
  console.log('  schedule note on the planned CSE 60772:', JSON.stringify(planned.planNote));
  if (planned.problemLinks !== 0) throw new Error('a plan sends nothing: no "Does this look wrong?" links in simulation mode, got ' + planned.problemLinks);
  if (planned.planNote) await s.shotElement('simulation-plan-note', 'table.courses tr:has(.plan-note)');
  if (!planned.reviewed || !planned.reviewSentence || !planned.gradAdminSentence || !planned.cardChips.every(Boolean)) throw new Error('the review and Grad Admin cards must keep their lists, say nothing is sent, and carry the chip: ' + JSON.stringify(planned));
  for (const [k, v] of Object.entries(planned.inert)) {
    if (v === 'absent' || v.disabled !== 'true' || !/^Not available in simulation mode — nothing is sent from a plan\./.test(v.reason)) throw new Error(`${k} must be inactive in the mode with the sending reason, got ${JSON.stringify(v)}`);
  }
  const simSteps = planned.steps.filter((st) => /^In simulation mode nothing is sent/.test(st.text));
  if (simSteps.length !== 1 || !/this plan would put 1 (course|item) before the DGS( and \d+ requests? before the Grad Admin)?\.$/.test(simSteps[0].text)) throw new Error('Next steps must carry ONE simulation step with both counts: ' + JSON.stringify(planned.steps));
  const sending = planned.steps.filter((st) => !/^In simulation mode/.test(st.text) && (st.href === '#dgs-review' || st.href === '#grad-admin' || /^Send the summary to your advisor/.test(st.text) || /^Send the credit transfer request|^Ask the Grad Admin to record|^Send the MSCSE along the way request/.test(st.text)));
  if (sending.length > 0) throw new Error('no request step may remain beside the simulation step: ' + JSON.stringify(sending));
  if (planned.real !== realBefore) throw new Error('planning courses in the simulation must not touch the real record’s key');

  // A course planned with a grade for the semester AFTER the simulated one is
  // left out of the report (red-team RT-311, DGS 2026-12-11, Q24 option 2a):
  // one note in the banner, its row says so and is not struck through, and no
  // "usually a typo" warning. Removed again, so the rest of the leg is as before.
  const [afterSeason, afterYear] = laterSeason === 'Spring' ? ['fall', laterYear] : ['spring', String(Number(laterYear) + 1)];
  const afterLabel = `${afterSeason === 'fall' ? 'Fall' : 'Spring'} ${afterYear}`;
  await s.evalJs(`(() => {
    const set = (k, v) => { const e = document.querySelector('[data-key="' + k + '"]'); e.value = v; e.dispatchEvent(new Event('input')); e.dispatchEvent(new Event('change')); };
    set('course.new.id', 'CSE 60884');
    set('course.new.credits', '3');
    set('course.new.season', ${JSON.stringify(afterSeason)});
    set('course.new.year', ${JSON.stringify(afterYear)});
    set('course.new.grade', 'A');
    document.querySelector('[data-key="course.new.add"]').click();
  })()`);
  await s.waitFor(`document.querySelector('[data-key="simulation.setAside"]')`);
  await s.settle();
  const setAside = JSON.parse(await s.evalJs(`JSON.stringify((() => {
    const tr = [...document.querySelectorAll('table.courses tr')].find((tr) => tr.querySelector('.cid')?.textContent === 'CSE 60884');
    return {
      note: document.querySelector('[data-key="simulation.setAside"]')?.textContent ?? '',
      line: tr?.querySelector('td.counts')?.textContent ?? '',
      excluded: !!tr?.querySelector('td.counts .mark-excluded'),
      struck: tr?.classList.contains('dropped') ?? null,
      typo: [...document.querySelectorAll('.warnings .warning-line')].some((e) => /usually a typo/.test(e.textContent)),
    };
  })())`));
  const noteWant = `1 planned course with a grade for a semester after ${later} is left out of this report — pick its semester as the current semester in this simulation to count it.`;
  const lineWant = `Left out of this simulation: graded for ${afterLabel}, after ${later} — pick ${afterLabel} as the current semester in this simulation to count it.`;
  // Behind it, in a season the course does not usually run in, its schedule note (2026-10-11).
  const lineRest = setAside.line.includes(lineWant) ? setAside.line.slice(setAside.line.indexOf(lineWant) + lineWant.length) : 'missing';
  if (setAside.note !== noteWant || (lineRest !== '' && !/^Schedule: typically offered in (fall|spring); planned for (Fall|Spring) \d{4}\.$/.test(lineRest)) || !setAside.excluded || setAside.struck !== false || setAside.typo) throw new Error('a course graded for a semester after the simulated one must be left out, with the banner note and its row line (Q24): ' + JSON.stringify(setAside));
  await s.shotElement('simulation-set-aside', '.simulation-banner');
  const setAsideKey = await s.evalJs(`[...document.querySelectorAll('table.courses tr')].find((tr) => tr.querySelector('.cid')?.textContent === 'CSE 60884').querySelector('button.remove').dataset.key`);
  await s.shotElement('simulation-set-aside-row', `table.courses tr:has([data-key="${setAsideKey}"])`);
  console.log('  planned for ' + afterLabel + ' with a grade: left out — ' + JSON.stringify(setAside.note));
  await s.evalJs(`[...document.querySelectorAll('table.courses tr')].find((tr) => tr.querySelector('.cid')?.textContent === 'CSE 60884').querySelector('button.remove').click()`);
  await s.waitFor(`![...document.querySelectorAll('table.courses .cid')].some((e) => e.textContent === 'CSE 60884') && !document.querySelector('[data-key="simulation.setAside"]')`);
  await s.settle();

  // Save to a file inside the mode: the simulation file, named for the mode
  // and the semester, its note FIRST. The download is caught in the page
  // (no file lands on disk in a headless browser) and kept for the load below.
  const saved = JSON.parse(await s.evalJs(`(async () => {
    const files = [];
    let blob;
    const click = HTMLAnchorElement.prototype.click;
    const make = URL.createObjectURL;
    HTMLAnchorElement.prototype.click = function () { if (this.download) { files.push(this.download); return; } return click.call(this); };
    URL.createObjectURL = function (b) { blob = b; return make.call(URL, b); };
    try {
      document.querySelector('[data-key="simulation.save"]').click();
      return JSON.stringify({ files, text: blob ? await blob.text() : null, code: document.querySelector('[data-key="simulation.term"]').value });
    } finally {
      HTMLAnchorElement.prototype.click = click;
      URL.createObjectURL = make;
    }
  })()`));
  const payload = saved.text ? JSON.parse(saved.text) : null;
  console.log('  saved:', JSON.stringify({ files: saved.files, keys: payload ? Object.keys(payload) : null, note: payload?.note }));
  if (saved.files.length !== 1 || !saved.files[0].includes('-simulation-') || saved.files[0] !== `cse-degree-audit-phd-simulation-${saved.code}.json`) throw new Error('Save to a file in the mode must write the simulation file: ' + JSON.stringify(saved.files));
  if (!payload || Object.keys(payload)[0] !== 'note' || payload.note !== `SIMULATION of ${later} — a planning copy, not this student's record`) throw new Error('the simulation file must open with its note: ' + JSON.stringify(payload && Object.keys(payload)));
  // The plan is stamped too (item 8): checked as of the simulated semester's date.
  if (!payload.stamp?.verdicts || !/^\d{4}-\d{2}-\d{2}$/.test(payload.stamp.auditDate ?? '') || Number(payload.stamp.auditDate.slice(0, 4)) !== Number(laterYear)) throw new Error('the simulation file must carry its stamp, dated in the simulated semester: ' + JSON.stringify(payload.stamp && { auditDate: payload.stamp.auditDate, rows: Object.keys(payload.stamp.verdicts ?? {}).length }));
  if (payload.simulation?.term?.season !== laterSeason.toLowerCase() || payload.simulation?.term?.year !== Number(laterYear) || !payload.student?.courses?.some((c) => c.courseId === 'CSE 60772')) throw new Error('the simulation file must carry the semester and the plan: ' + JSON.stringify({ simulation: payload.simulation, courses: payload.student?.courses?.length }));
  const simFile = runFile('cse-degree-audit-e2e-simulation.json');
  writeFileSync(simFile, saved.text);
  if ((await s.evalJs(`localStorage.getItem('${LS}')`)) !== realBefore) throw new Error('saving the simulation to a file must not touch the real record’s key');

  // A reload reopens IN the mode, with the plan and its semester; the real
  // record is still untouched. (The "still on" toast may have expired by the
  // time the opening notice is answered — logged, not asserted.)
  await s.open(baseUrl);
  await s.waitFor(`document.querySelector('.simulation-banner')`);
  await s.settle();
  const reloaded = JSON.parse(await s.evalJs(`JSON.stringify({
    lead: document.querySelector('.simulation-lead')?.textContent ?? '',
    title: document.title,
    courses: [...document.querySelectorAll('table.courses .cid')].map((e) => e.textContent).filter((t) => t === 'CSE 60772' || t === 'MATH 60610').length,
    toast: /Simulation mode is still on/.test(document.body.textContent),
    real: localStorage.getItem('${LS}'),
  })`));
  console.log('  reloaded in the mode:', JSON.stringify({ ...reloaded, real: reloaded.real === realBefore ? 'unchanged' : 'CHANGED' }));
  if (!reloaded.lead.includes(later) || !reloaded.title.startsWith('Simulating ' + later) || reloaded.courses !== 2) throw new Error('a reload must reopen in the mode with the plan and its semester: ' + JSON.stringify(reloaded));
  if (reloaded.real !== realBefore) throw new Error('reopening in the mode must not touch the real record’s key');

  // On a phone (390 px) the mode must stay in view while the report's own
  // headline is: the sticky score bar hides there (P-66), so the headline
  // carries the chip (review fix 2026-10-09); once the headline scrolls off,
  // the bar carries the mode and the semester.
  // (The headline a phone shows is the summary copy at the top of the page —
  // the report's own scorehead is hidden there — and the bar watches both.)
  await s.setViewport({ width: 390, height: 900, mobile: true });
  await s.evalJs(`document.querySelector('.summary-mobile .headline').scrollIntoView({ block: 'center' })`);
  await s.settle(400);
  const phone = JSON.parse(await s.evalJs(`JSON.stringify((() => {
    const chip = document.querySelector('.summary-mobile .headline .chip-simulation');
    const r = chip?.getBoundingClientRect();
    const ground = (e) => { for (; e; e = e.parentElement) { const c = getComputedStyle(e).backgroundColor; if (!/rgba\(.*, 0\)|transparent/.test(c)) return c; } return ''; };
    const bar = document.querySelector('.sticky-score');
    return { chipText: chip?.textContent ?? '', ink: chip ? getComputedStyle(chip).color : '', ground: ground(chip), inView: !!r && r.width > 0 && r.height > 0 && r.bottom > 0 && r.top < innerHeight, barHidden: !!bar && getComputedStyle(bar).display === 'none', wide: document.documentElement.scrollWidth > innerWidth };
  })())`));
  if (phone.chipText !== 'Simulation' || !phone.inView) throw new Error('on a phone the headline on screen must carry the Simulation chip in view: ' + JSON.stringify(phone));
  if (phone.ink === phone.ground) throw new Error('the Simulation chip must be readable on the score panel (it was white on white): ' + JSON.stringify(phone));
  if (!phone.barHidden) throw new Error('the sticky score bar hides while a headline is on screen (P-66) — the chip is then the marker: ' + JSON.stringify(phone));
  if (phone.wide) throw new Error('the mode must not make a phone scroll sideways');
  await s.shot('simulation-phone-headline');
  await s.evalJs(`document.getElementById('inputs').scrollIntoView()`);
  await s.settle();
  const bar = await s.evalJs(`(() => { const b = document.querySelector('.sticky-score'); return b && getComputedStyle(b).display !== 'none' ? b.textContent : ''; })()`);
  if (!bar.startsWith('Simulation · ' + later)) throw new Error('the phone’s sticky score bar must carry the mode and the semester once the headline is off screen: ' + JSON.stringify(bar));
  // Its words lead to the mode's card, where Exit is; the summary leads to the contacts (design review 2026-12-22).
  const jumps = JSON.parse(await s.evalJs(`(async () => {
    const wait = () => new Promise((r) => setTimeout(r, 400));
    const seen = (e) => { const r = e.getBoundingClientRect(); return r.height > 0 && r.top >= 0 && r.bottom <= innerHeight; };
    document.querySelector('.sticky-score .sticky-sim').click();
    await wait();
    const exit = [...document.querySelectorAll('.simulation-banner button')].some((b) => /^Exit/.test(b.textContent) && seen(b));
    document.querySelector('.summary-mobile a[href="#who-to-contact"]').click();
    await wait();
    return JSON.stringify({ exit, contacts: seen(document.querySelector('.contact-card a')) });
  })()`));
  if (!jumps.exit || !jumps.contacts) throw new Error('on a phone the bar’s mode must lead to Exit and the summary to the contacts: ' + JSON.stringify(jumps));
  await s.evalJs(`document.getElementById('inputs').scrollIntoView()`);
  await s.settle();
  await s.shot('simulation-phone-bar');
  console.log('  on a phone: the headline chip while the bar hides, the bar (' + JSON.stringify(bar) + ') once it shows');
  await s.setViewport({ width: 1400, height: 1900 });

  // The frame (?embed=1) while the mode is on: the chip beside the report
  // headline and on each request card, the banner first; the course-rules
  // page, which holds no student data, is untouched by the stored simulation.
  await s.open(new URL('?embed=1', baseUrl).href, '.masthead h1');
  await s.waitFor(`document.querySelector('.simulation-banner') && document.querySelector('.audit .scorehead .headline')`);
  await s.settle();
  const framed = JSON.parse(await s.evalJs(`JSON.stringify({
    embed: document.documentElement.classList.contains('embed'),
    marked: document.documentElement.classList.contains('simulation'),
    headlineChip: !!document.querySelector('.audit .scorehead .headline .chip-simulation'),
    cardChips: ['#dgs-review', '#grad-admin'].map((id) => !!document.querySelector(id + ' .chip-simulation')),
    bannerFirst: document.querySelector('main')?.querySelector('.card')?.classList.contains('simulation-banner') === true,
    strip: (() => { const e = document.querySelector('.simulation-strip'); return e ? getComputedStyle(e).display : 'absent'; })(),
    real: localStorage.getItem('${LS}'),
  })`));
  console.log('  in the frame:', JSON.stringify({ ...framed, real: framed.real === realBefore ? 'unchanged' : 'CHANGED' }));
  if (!framed.embed || !framed.marked || !framed.headlineChip || !framed.cardChips.every(Boolean) || !framed.bannerFirst) throw new Error('the frame must mark the mode beside the headline, on each request card and in the banner: ' + JSON.stringify(framed));
  if (framed.strip !== 'none' && framed.strip !== 'absent') throw new Error('the sticky strip is for the page outside the frame: ' + JSON.stringify(framed));
  if (framed.real !== realBefore) throw new Error('the frame must not touch the real record’s key');
  await s.shot('simulation-embed');
  await s.open(new URL('courses.html?view=all', baseUrl).href);
  const coursesPage = JSON.parse(await s.evalJs(`JSON.stringify({
    banner: !!document.querySelector('.simulation-banner'),
    marked: document.documentElement.classList.contains('simulation'),
    title: document.title,
    chips: document.querySelectorAll('.chip-simulation').length,
    sim: localStorage.getItem('${SIM}') !== null,
  })`));
  if (coursesPage.banner || coursesPage.marked || /^Simulating/.test(coursesPage.title) || coursesPage.chips !== 0 || !coursesPage.sim) throw new Error('the course-rules page must not be touched by a stored simulation: ' + JSON.stringify(coursesPage));
  console.log('  the course-rules page is not touched by the stored simulation');
  await s.open(baseUrl);
  await s.waitFor(`document.querySelector('.simulation-banner')`);
  await s.settle();

  // Reset inside the mode is "Start the simulation over from my record": it
  // asks, names what goes, then copies the record afresh — the planned
  // courses gone, the semester kept, the real key untouched.
  await s.evalJs(`document.querySelector('[data-key="tools.reset"]').click()`);
  await s.waitFor(`document.querySelector('dialog.confirm-check[open]')`);
  const restartAsk = JSON.parse(await s.evalJs(`JSON.stringify((() => {
    const d = document.querySelector('dialog.confirm-check');
    return { title: d.querySelector('h2').textContent, body: [...d.querySelectorAll('p')].map((p) => p.textContent).join(' '), buttons: [...d.querySelectorAll('button')].map((b) => b.textContent) };
  })())`));
  console.log('  start over asks:', JSON.stringify(restartAsk));
  if (restartAsk.title !== 'Start the simulation over?' || !/This discards the simulation \(2 courses, 0 milestone dates and 0 other changes made since you entered; the simulated semester /.test(restartAsk.body) || !restartAsk.body.includes('still pretending it is ' + later)) throw new Error('Start over must say what it discards and which semester stays: ' + JSON.stringify(restartAsk));
  await s.evalJs(`document.querySelector('[data-key="confirm.yes"]').click()`);
  await s.waitFor(`!document.querySelector('dialog.confirm-check') && ![...document.querySelectorAll('table.courses .cid')].some((e) => e.textContent === 'CSE 60772')`);
  await s.settle();
  const restarted = JSON.parse(await s.evalJs(`JSON.stringify((() => {
    const sim = JSON.parse(localStorage.getItem('${SIM}') ?? 'null');
    return {
      lead: document.querySelector('.simulation-lead')?.textContent ?? '',
      courses: document.querySelectorAll('table.courses .cid').length,
      simCourses: sim ? sim.student.courses.length : -1,
      status: document.querySelector('.visually-hidden[role="status"]')?.textContent ?? '',
      real: localStorage.getItem('${LS}'),
    };
  })())`));
  console.log('  started over:', JSON.stringify({ ...restarted, real: restarted.real === realBefore ? 'unchanged' : 'CHANGED' }));
  if (!restarted.lead.includes(later) || restarted.courses !== outside.courses || restarted.simCourses !== outside.courses) throw new Error('Start over must keep the semester and copy the record afresh: ' + JSON.stringify(restarted));
  if (!/^Simulation started over from your record; still pretending it is /.test(restarted.status)) throw new Error('starting over must be announced: ' + restarted.status);
  if (restarted.real !== realBefore) throw new Error('starting the simulation over must not touch the real record’s key');

  // The way out asks first and says what goes; then the record is back,
  // byte-identical, the plan is gone, the page is itself again, and the
  // sending buttons are live.
  await s.evalJs(`document.querySelector('[data-key="simulation.exit"]').click()`);
  await s.waitFor(`document.querySelector('dialog.confirm-check[open]')`);
  const ask = JSON.parse(await s.evalJs(`JSON.stringify((() => {
    const d = document.querySelector('dialog.confirm-check');
    return { title: d.querySelector('h2').textContent, body: [...d.querySelectorAll('p')].map((p) => p.textContent).join(' '), buttons: [...d.querySelectorAll('button')].map((b) => b.textContent), focused: document.activeElement?.dataset?.key ?? '' };
  })())`));
  console.log('  exit asks:', JSON.stringify(ask));
  if (ask.title !== 'Exit simulation mode?' || !/This discards the simulation: 0 courses, 0 milestone dates and 0 other changes made since you entered; the simulated semester /.test(ask.body) || !ask.body.includes('the simulated semester ' + later)) throw new Error('Exit must say what it discards (nothing since Start over) and the semester: ' + JSON.stringify(ask));
  if (ask.focused !== 'confirm.no') throw new Error('the safe answer must have focus: ' + ask.focused);
  await s.evalJs(`document.querySelector('[data-key="confirm.yes"]').click()`);
  await s.waitFor(`!document.querySelector('.simulation-banner') && !document.querySelector('dialog.confirm-check')`);
  await s.settle();
  const exited = JSON.parse(await s.evalJs(`JSON.stringify({
    sim: localStorage.getItem('${SIM}'),
    real: localStorage.getItem('${LS}'),
    courses: document.querySelectorAll('table.courses .cid').length,
    planned: [...document.querySelectorAll('table.courses .cid')].some((e) => e.textContent === 'CSE 60772' || e.textContent === 'MATH 60610'),
    marked: document.documentElement.classList.contains('simulation'),
    title: document.title,
    chips: document.querySelectorAll('.chip-simulation').length,
    planNotes: document.querySelectorAll('.plan-note').length,
    focused: document.activeElement?.dataset?.key ?? '',
    status: document.querySelector('.visually-hidden[role="status"]')?.textContent ?? '',
    sendActive: document.querySelector('[data-key="save.copy"]')?.getAttribute('aria-disabled') ?? 'none',
    wayIn: !!document.querySelector('[data-key="tools.simulate"]') && !!document.querySelector('[data-key="coursework.simulate"]'),
  })`));
  console.log('  exited:', JSON.stringify({ ...exited, real: exited.real === realBefore ? 'unchanged' : 'CHANGED' }));
  if (exited.sim !== null || exited.planned || exited.marked || exited.chips !== 0 || exited.planNotes !== 0 || !exited.wayIn) throw new Error('Exit must drop the plan and unmark the page: ' + JSON.stringify(exited));
  if (exited.courses !== outside.courses || exited.title !== outside.title) throw new Error('Exit must bring back the record’s courses and the tab title: ' + JSON.stringify([exited.courses, outside.courses, exited.title, outside.title]));
  if (exited.real !== realBefore) throw new Error('the real record must come back byte-identical to what it was before the simulation');
  if (exited.focused !== 'tools.simulate') throw new Error('Exit must return focus to the way in, not ' + exited.focused);
  if (!/^Simulation mode off/.test(exited.status)) throw new Error('exiting must be announced: ' + exited.status);
  if (exited.sendActive !== 'none') throw new Error('the advisor summary must be active again outside the mode');

  // The saved plan, loaded OUTSIDE the mode through "Load a file": the mode
  // comes back with the file's semester and courses, the toast says so, and
  // the real record is untouched — the file is a plan, never a record.
  await s.setFileInput('[data-key="save.fileinput"]', simFile);
  await s.waitFor(`document.querySelector('.simulation-banner')`);
  await s.settle();
  const fromFile = JSON.parse(await s.evalJs(`JSON.stringify((() => {
    const sim = JSON.parse(localStorage.getItem('${SIM}') ?? 'null');
    return {
      lead: document.querySelector('.simulation-lead')?.textContent ?? '',
      title: document.title,
      toast: (document.body.textContent.match(/Simulation file loaded — simulation mode is on for [^;]+; your record is untouched\\./) ?? [''])[0],
      planned: [...document.querySelectorAll('table.courses .cid')].filter((e) => e.textContent === 'CSE 60772' || e.textContent === 'MATH 60610').length,
      simTerm: sim ? sim.term : null,
      real: localStorage.getItem('${LS}'),
    };
  })())`));
  console.log('  loaded the saved plan outside the mode:', JSON.stringify({ ...fromFile, real: fromFile.real === realBefore ? 'unchanged' : 'CHANGED' }));
  if (!fromFile.lead.includes(later) || !fromFile.title.startsWith('Simulating ' + later) || fromFile.planned !== 2 || fromFile.simTerm?.year !== Number(laterYear)) throw new Error('a simulation file loaded outside the mode must enter the mode with its semester and plan: ' + JSON.stringify(fromFile));
  if (fromFile.toast !== `Simulation file loaded — simulation mode is on for ${later}; your record is untouched.`) throw new Error('loading a simulation file outside the mode must say so: ' + JSON.stringify(fromFile.toast));
  if (fromFile.real !== realBefore) throw new Error('loading a simulation file must not touch the real record’s key');
  await s.evalJs(`localStorage.clear()`);
}

// E2E: ?embed=1 on the self-check tool (DGS 2026-09-16). The same chrome trim
// as the course-rules page, plus what is true only here: the student is told
// where their saved work is going, and — since later the same day — the page
// broadcasts its height like the course-rules page, with the opening notice
// placed at the top of the document rather than the middle of a tall frame.
async function driveAppEmbed(s, baseUrl) {
  // `#embed` alone (DECISIONS row 611) survives the page's own in-page links and a
  // reload: the mode is written into the query (red-team RT-210).
  // The page open now is the same document without the fragment, which the
  // browser would not reload: leave it first.
  await s.send('Page.navigate', { url: 'about:blank' });
  await s.waitFor(`location.href === 'about:blank'`, 10000);
  await s.open(new URL('#embed', baseUrl).href, '.masthead h1');
  await s.evalJs(`document.querySelector('.skip-link')?.click()`);
  const hashed = JSON.parse(await s.evalJs(`JSON.stringify({ search: location.search, hash: location.hash })`));
  await s.evalJs(`window.__e2eLeft = true; location.reload()`);
  await s.waitFor(`!window.__e2eLeft && document.querySelector('.masthead h1')`, 30000);
  const reloaded = JSON.parse(await s.evalJs(`JSON.stringify({ embed: document.documentElement.classList.contains('embed'), search: location.search })`));
  if (!/embed=1/.test(hashed.search) || !reloaded.embed) throw new Error('index.html#embed must stay embedded after an in-page link and a reload (red-team RT-210): ' + JSON.stringify({ hashed, reloaded }));
  console.log(`  index.html#embed → ${hashed.search}${hashed.hash} after the skip link; still embedded after a reload`);
  await s.open(new URL('?embed=1', baseUrl).href, '.masthead h1');
  const m = JSON.parse(
    await s.evalJs(`(async () => {
      const heights = [];
      document.addEventListener('nd-cse-audit:height', (e) => heights.push(e.detail.height));
      // The page only reports a CHANGED height, and it finished growing before
      // this listener existed — so change it: open the notice's Details.
      document.querySelector('[data-key="notice.details"]')?.setAttribute('open', '');
      // Poll for the first report rather than sleep (up to 6 s; the check below says if none came).
      const until = Date.now() + 6000;
      while (heights.length === 0 && Date.now() < until) await new Promise((r) => setTimeout(r, 50));
      return JSON.stringify({
        heights: heights.length,
        eyebrow: !!document.querySelector('.masthead .eyebrow'),
        h1Hidden: document.querySelector('.masthead h1')?.classList.contains('visually-hidden') === true,
        embedClass: document.documentElement.classList.contains('embed'),
        contactInMasthead: !!document.querySelector('.masthead .contact-card'),
        contactInFooter: !!document.querySelector('footer.legal .contact-card'),
        storageNote: !!document.querySelector('.banner.embed-storage'),
        privacy: !!document.querySelector('.legal-privacy'),
        exit: document.querySelector('footer.legal .embed-exit')?.getAttribute('target'),
        coursesTarget: document.querySelector('.masthead .sub a[href^="./courses.html"]')?.getAttribute('target'), // the link carries ?view=<program> since U29 (2026-10-17)
        stickyHidden: !document.querySelector('.sticky-score') || getComputedStyle(document.querySelector('.sticky-score')).display === 'none',
      });
    })()`),
  );
  if (m.eyebrow || !m.h1Hidden || !m.embedClass) throw new Error('the self-check tool did not trim its chrome in embed mode: ' + JSON.stringify(m));
  if (m.contactInMasthead || !m.contactInFooter) throw new Error('"Who to contact" should move to the footer in embed mode: ' + JSON.stringify(m));
  if (!m.storageNote) throw new Error('embed mode must tell the student their saved work lives in the frame');
  if (!m.privacy) throw new Error('the FERPA paragraph must survive embed mode — it is the promise the page makes');
  // The masthead's intro (and its course-rules link) is not rendered in embed mode since 2026-09-16 (DGS: no text at the top).
  if (m.exit !== '_top') throw new Error('a link would load a whole page inside the frame: ' + JSON.stringify(m));
  if (m.coursesTarget !== undefined) throw new Error('embed mode must not render the masthead intro: ' + JSON.stringify(m));
  // The report's "See the courses …" links go to the ND course-rules page in
  // the top window when embedded (DGS 2026-09-30), not to the bare app page.
  const courseLinks = JSON.parse(await s.evalJs(`JSON.stringify([...document.querySelectorAll('a.course-link')].map((a) => ({ href: a.getAttribute('href'), target: a.getAttribute('target') })))`));
  if (courseLinks.length === 0 || !courseLinks.every((l) => l.href === 'https://sites.nd.edu/csedept/courses-and-rules/' && l.target === '_top')) throw new Error('embedded course-list links must go to the ND course-rules page: ' + JSON.stringify(courseLinks.slice(0, 2)));
  // …and no link anywhere on the page — a closed disclosure's included — loads
  // the app's other page inside the frame (2026-12-09: the footer's "Where the
  // rules come from" did, found on the ND page itself).
  const intoFrame = JSON.parse(await s.evalJs(inFrameLinks));
  if (intoFrame.length > 0) throw new Error('embedded, a link would load another page inside the frame: ' + JSON.stringify(intoFrame));
  if (m.heights === 0) throw new Error('the self-check tool must broadcast its height in embed mode (DGS 2026-09-16)');
  if (!m.stickyHidden) throw new Error('the bottom score bar must be hidden in embed mode: ' + JSON.stringify(m));
  await s.shot('app-embed');
  console.log('  ?embed=1 on the self-check tool → chrome trimmed, storage note shown, FERPA paragraph kept, height broadcast, score bar hidden');

  await s.open(baseUrl, '.masthead h1');
  const back = JSON.parse(await s.evalJs(`JSON.stringify({ eyebrow: !!document.querySelector('.masthead .eyebrow'), embedClass: document.documentElement.classList.contains('embed'), storageNote: !!document.querySelector('.banner.embed-storage') })`));
  if (!back.eyebrow || back.embedClass || back.storageNote) throw new Error('the self-check tool without ?embed=1 is not the page it was: ' + JSON.stringify(back));
  console.log('  the self-check tool without the parameter is unchanged');
}

// The DGS's rules spreadsheet is named in one place, the self-check's footer
// (2026-09-04), which says that only faculty can open it. The "Source: …" line under
// the dated line of every page went on 2026-12-25 (DGS), the course rules' footer copy
// on 2026-09-18 (trim review P-12): those pages ARE the spreadsheet's public face. The
// link must be the sheet's human address, not a published-CSV one.
async function checkSheetLink(s, page) {
  const found = await s.evalJs(`(() => {
    const sel = 'a[href^="https://docs.google.com/spreadsheets/d/"]';
    const inMast = [...document.querySelectorAll('.masthead ' + sel)];
    const inFoot = [...document.querySelectorAll('footer.legal ' + sel)];
    const text = (a) => a.closest('p, div')?.textContent ?? '';
    return {
      masthead: inMast.length, footer: inFoot.length,
      csv: [...inMast, ...inFoot].some(a => /\\/d\\/e\\/|output=csv/.test(a.href)),
      name: [...inMast, ...inFoot].every(a => a.textContent === 'CSE-Degree-Checking-Rules'),
      facultyOnly: [...inMast, ...inFoot].every(a => /faculty only/.test(text(a))),
      newTab: [...inMast, ...inFoot].every(a => a.target === '_blank' && /noopener/.test(a.rel)),
      sourceLine: /Source:|faculty only|CSE-Degree-Checking-Rules/.exec(document.querySelector('.masthead').textContent)?.[0] ?? null,
      anywhere: /accessible by faculty only|CSE-Degree-Checking-Rules/.test(document.querySelector('#app').textContent) || document.querySelectorAll(sel).length > 0,
    };
  })()`);
  const bad = [];
  if (found.masthead !== 0 || found.sourceLine !== null) bad.push(`the header must not name the spreadsheet: ${found.masthead} links, “${found.sourceLine}”`);
  if (page !== 'app' && found.anywhere) bad.push('the course rules must not name the spreadsheet');
  const wantFooter = page === 'app' ? 1 : 0;
  if (found.footer !== wantFooter) bad.push(`footer links: ${found.footer} (expected ${wantFooter})`);
  if (found.csv) bad.push('a link points at a published-CSV address');
  if (!found.name) bad.push('link text is not the sheet name');
  if (!found.facultyOnly) bad.push('a mention lacks the faculty-only note');
  if (!found.newTab) bad.push('link does not open in a new tab safely');
  if (bad.length) throw new Error(`rules-spreadsheet link on the ${page} page: ${bad.join('; ')}`);
  console.log(`  rules spreadsheet: ${page === 'app' ? 'linked in the footer alone, with its faculty-only note' : 'not named'} (${page})`);
}

// E2E: the public course-rules list (courses.html) — renders the overview and
// the full table from the same rules, filters work, no student data involved.
// A section chip shows the CSE handbook's own text on hover and closes when the
// pointer leaves (DGS 2026-10-05, src/ui/section-ref.ts). The events are sent
// to the elements themselves, as the browser sends them to a mouse.
async function checkSectionChip(s, selector, expected, label) {
  const pause = (ms) => new Promise((r) => setTimeout(r, ms));
  await s.evalJs(`document.querySelector(${JSON.stringify(selector)}).dispatchEvent(new MouseEvent('mouseenter'))`);
  await pause(300);
  const read = async () => JSON.parse(await s.evalJs(`JSON.stringify((() => {
    const chip = document.querySelector(${JSON.stringify(selector)});
    const pop = document.getElementById(chip.getAttribute('aria-controls'));
    return { expanded: chip.getAttribute('aria-expanded'), visible: !!pop && !pop.hidden, text: pop ? pop.textContent : '', inView: pop ? pop.getBoundingClientRect().right <= document.documentElement.clientWidth : false };
  })())`));
  // The words arrive by a same-origin fetch on the first hover (W2, 2026-10-22):
  // the panel says "Loading the handbook’s text…" until then — wait for them.
  let shown = await read();
  for (const t0 = Date.now(); Date.now() - t0 < 5000 && !(shown.visible && new RegExp(expected).test(shown.text)); shown = await read()) await pause(100);
  if (/Loading the handbook|Could not load the handbook/.test(shown.text)) throw new Error(`${label}: the handbook's text did not arrive: ` + shown.text.slice(0, 300));
  if (shown.expanded !== 'true' || !shown.visible || !new RegExp(expected).test(shown.text) || !shown.inView) throw new Error(`${label}: hovering the section chip must show the handbook's text: ` + JSON.stringify({ ...shown, text: shown.text.slice(0, 300) }));
  await s.evalJs(`document.querySelector(${JSON.stringify(selector)}).dispatchEvent(new MouseEvent('mouseleave'))`);
  await pause(450);
  const hidden = await s.evalJs(`(() => { const chip = document.querySelector(${JSON.stringify(selector)}); return document.getElementById(chip.getAttribute('aria-controls')).hidden && chip.getAttribute('aria-expanded') === 'false'; })()`);
  if (!hidden) throw new Error(`${label}: the handbook text must close when the pointer leaves`);
  console.log(`  ${label}: hovering the section chip shows the handbook's text, leaving closes it`);
}

// The rules start downloading from the page's <head>, while the app's script
// does (efficiency round 2026-10-26, src/data/head-start.ts): on the load just
// made, every head request was taken over by the loader (none left waiting),
// the first one started before the app's script had finished loading, and —
// when no request was slow enough for the loader's hedge (2 s) — each tab was
// asked for exactly once. Skipped when Google did not answer (the run then
// drives the saved copy instead).
async function checkHeadStart(s, label) {
  const got = JSON.parse(await s.evalJs(`JSON.stringify((() => {
    const sheet = performance.getEntriesByType('resource').filter((e) => /docs\\.google\\.com\\/spreadsheets/.test(e.name));
    const script = performance.getEntriesByType('resource').find((e) => /\\/assets\\/(index|courses)-[^/]*\\.js$/.test(e.name));
    return {
      live: (document.querySelector('footer.legal .legal-stamp')?.textContent ?? '').includes('read live') && sheet.length > 0, // the footer's stamp says where the rules came from
      left: Object.keys(window.__cseRulesHeadStart ?? { missing: 1 }),
      requests: sheet.length,
      tabs: new Set(sheet.map((e) => e.name)).size,
      firstStart: Math.round(Math.min(...sheet.map((e) => e.startTime))),
      slowest: Math.round(Math.max(...sheet.map((e) => e.duration))),
      scriptEnd: script ? Math.round(script.responseEnd) : null,
      scriptCached: script ? script.transferSize === 0 : true, // from the browser's cache: nothing to start before
      scriptMs: script ? Math.round(script.responseEnd - script.startTime) : 0,
    };
  })())`));
  if (!got.live) {
    console.log(`  rules head start (${label}): skipped — Google did not answer, the saved copy is in use`);
    return;
  }
  if (got.left.length > 0) throw new Error(`${label}: the loader must take over every request the <head> started; left waiting: ${got.left.join(', ')}`);
  // Measurable only when the script took a while to arrive: from the preview
  // server on this machine it can land in 4 ms, the same moment as the requests.
  // Both times are whole milliseconds, so a tie does not say which came first;
  // requests the script itself made would start well after it arrived.
  if (!got.scriptCached && got.scriptMs >= 15 && got.scriptEnd !== null && got.firstStart > got.scriptEnd) throw new Error(`${label}: the rules must start downloading before the app's script has finished loading: ` + JSON.stringify(got));
  if (got.slowest < 1900 && got.requests !== got.tabs) throw new Error(`${label}: with no request slow enough to hedge, each tab must be asked for once (the <head> request, taken over): ` + JSON.stringify(got));
  console.log(`  rules head start (${label}): ${got.tabs} tabs, ${got.requests} requests, the first at ${got.firstStart} ms (the app's script ${got.scriptCached ? 'came from the cache' : `finished at ${got.scriptEnd} ms`}); none left waiting`);
}

export async function driveCourses(s, baseUrl) {
  await s.open(new URL('courses.html?view=all', baseUrl).href);
  await s.waitFor(`document.querySelectorAll('.all-courses table.course-rules tbody tr').length > 10`);
  await checkHeadStart(s, 'course-rules page');
  await s.shot('courses-list');
  await checkBand(s, 'courses');
  await checkMark(s, 'courses');
  await checkSheetLink(s, 'courses');
  const count = await s.evalJs(`document.querySelector('.count')?.textContent`);
  console.log('  course list:', count);
  // Which rules, handbook and build the page shows (item 8, 2026-10-11).
  const version = await s.evalJs(`document.querySelector('footer.legal .legal-stamp')?.textContent ?? ''`);
  if (!new RegExp(`^Version: ${STAMP_RE.source}\\.$`).test(version)) throw new Error('the course-rules footer must carry the Version line: ' + JSON.stringify(version));
  console.log('  footer:', version);
  if (!/\d+ of \d+ courses/.test(count ?? '')) throw new Error('course list did not render');
  await checkSectionChip(s, '[data-key="secref.core"]', 'Core Knowledge Requirement.*All PhD students are required to pass', 'course rules page, CSE §4.4.1');
  // (Note rows — the DGS's notes, opened per course since 2026-09-05 — are tbody rows too; count courses only.)
  const before = await s.evalJs(`document.querySelectorAll('.all-courses table.course-rules tbody tr:not(.note-row)').length`);
  await s.evalJs(
    // The core areas and the specialization categories share one "Ph.D.
    // qualifier area" select since 2026-09-18 (trim review P-22); its values
    // carry a prefix so the two Algorithms entries stay apart.
    `const sel=document.querySelector('[data-key="filter.qualifier"]'); sel.value='core:algorithms'; sel.dispatchEvent(new Event('change'))`,
  );
  await s.waitFor(`document.querySelectorAll('.all-courses table.course-rules tbody tr:not(.note-row)').length < ${before}`);
  const after = await s.evalJs(`document.querySelectorAll('.all-courses table.course-rules tbody tr:not(.note-row)').length`);
  console.log(`  core-area filter: ${before} → ${after} rows`);
  if (!(after > 0 && after < before)) throw new Error('core-area filter did not narrow the table');
  // The table itself: a window-sized shot from the top of the page never
  // reached it, so this picture was the unfiltered page (2026-10-10).
  await s.shotElement('courses-filtered', '.all-courses');

  // The DGS's notes are the DGS's (2026-09-09): no Notes column, no
  // disclosure, and nothing on the page carries them.
  const noNotes = JSON.parse(await s.evalJs(`JSON.stringify({
    button: !!document.querySelector('.all-courses table.course-rules button.notes'),
    column: [...document.querySelectorAll('.all-courses table.course-rules thead th')].some((th) => /notes/i.test(th.textContent ?? '')),
    legend: /the DGS.s notes on a course/.test(document.body.textContent ?? ''),
  })`));
  if (noNotes.button || noNotes.column || noNotes.legend) throw new Error('the DGS notes are still reachable: ' + JSON.stringify(noNotes));
  console.log('  no Notes column, button or legend entry — the DGS notes stay with the DGS');
  // Clear filters (item 26) drops the core-area filter set above…
  await s.evalJs(`document.querySelector('[data-key="filter.clear"]').click()`);
  await s.waitFor(`document.querySelectorAll('.all-courses table.course-rules tbody tr:not(.note-row)').length > 10`);
  console.log('  Clear filters restores the full list');
  // …and search ignores spacing: "cse60641" finds CSE 60641.
  await s.evalJs(`const q = document.querySelector('[data-key="filter.search"]'); q.value = 'cse60641'; q.dispatchEvent(new Event('input'));`);
  await s.waitFor(`document.querySelectorAll('.all-courses table.course-rules tbody tr:not(.note-row)').length === 1`);
  console.log('  search ignores spacing: "cse60641" → 1 row');
  await s.evalJs(`document.querySelector('[data-key="filter.clear"]').click()`);
  await s.waitFor(`document.querySelectorAll('.all-courses table.course-rules tbody tr:not(.note-row)').length > 10`);
  // Blue-team review 2026-10-17, U26: the deep-link spelling, two words in any
  // order, and a core-knowledge area's name all find their courses; the
  // empty-table sentence names what the search looks at. (The search box
  // rebuilds the table 120 ms after the last keystroke since W7, so each
  // step waits for the rows rather than reading them in the same tick.)
  const rowsOf = async (query, want) => {
    await s.evalJs(`(() => { const q = document.querySelector('[data-key="filter.search"]'); q.value = ${JSON.stringify(query)}; q.dispatchEvent(new Event('input')); })()`);
    await s.waitFor(`document.querySelectorAll('.all-courses table.course-rules tbody tr:not(.note-row):not(.empty-row)').length ${want}`, 4000).catch(() => {});
    return JSON.parse(await s.evalJs(`JSON.stringify([...document.querySelectorAll('.all-courses table.course-rules tbody tr:not(.note-row):not(.empty-row)')].map((tr) => tr.id))`));
  };
  const dash = await rowsOf('CSE-60641', '=== 1');
  if (dash.length !== 1 || dash[0] !== 'CSE-60641') throw new Error('the deep-link spelling "CSE-60641" must find CSE 60641: ' + JSON.stringify(dash));
  const twoWords = await rowsOf('60641 operating', '=== 1');
  if (twoWords.length !== 1 || twoWords[0] !== 'CSE-60641') throw new Error('"60641 operating" must find CSE 60641 (every word, any order): ' + JSON.stringify(twoWords));
  const area = await rowsOf('operating systems', '>= 2');
  if (!area.includes('CSE-60641') || !area.includes('CSE-30341')) throw new Error('"operating systems" must find the courses whose core area is Operating Systems, title or not: ' + JSON.stringify(area));
  const none = await rowsOf('zzqx-nothing', '=== 0');
  const emptyText = await s.evalJs(`document.querySelector('.all-courses table.course-rules tbody tr.empty-row')?.textContent ?? ''`);
  if (none.length !== 0 || !/the search matches a course number, a word in the title, or a qualifier area/.test(emptyText)) throw new Error('the empty-table sentence must say what the search looks at: ' + JSON.stringify(emptyText.slice(0, 200)));
  console.log(`  search (U26): "CSE-60641" → 1 row, "60641 operating" → 1 row, "operating systems" → ${area.length} rows (core area included); the empty-table sentence names number, title words and qualifier area`);
  await s.evalJs(`document.querySelector('[data-key="filter.clear"]').click()`);
  await s.waitFor(`document.querySelectorAll('.all-courses table.course-rules tbody tr:not(.note-row)').length > 10`);

  // "Copy link to this list" (U27): the standalone address of the CURRENT
  // filters, read from the filters themselves rather than from the address
  // bar (which follows on a 250 ms timer); the button says "Copied" and the
  // live count line says so too, then both come back. The clipboard itself is
  // stubbed — a headless run has no clipboard to read back — so what is
  // checked is the address the page hands it. Then both routes refused: the
  // address appears in a read-only box, selected, for a hand copy.
  {
    await s.evalJs(`(() => { const sel = document.querySelector('[data-key="filter.qualifier"]'); sel.value = 'core:algorithms'; sel.dispatchEvent(new Event('change')); })()`);
    await s.waitFor(`document.querySelectorAll('.all-courses table.course-rules tbody tr:not(.note-row)').length < 20`);
    const copied = JSON.parse(await s.evalJs(`(async () => {
      window.__copied = [];
      navigator.clipboard.writeText = (t) => { window.__copied.push(t); return Promise.resolve(); };
      const btn = document.querySelector('[data-key="filter.copy-link"]');
      const labelBefore = btn.textContent;
      btn.click();
      await new Promise((r) => setTimeout(r, 150));
      return JSON.stringify({ labelBefore, label: btn.textContent, live: document.querySelector('.count').textContent, copied: window.__copied, fallbackHidden: document.querySelector('.copy-link-fallback').hidden });
    })()`));
    const expected = new URL('courses.html?core=algorithms&view=all#all-courses', baseUrl).href; // the list, not the page's top (2026-12-22)
    if (copied.labelBefore !== 'Copy link to this list' || copied.copied.length !== 1 || copied.copied[0] !== expected) throw new Error('Copy link must copy the full-page address of the current filters: ' + JSON.stringify({ ...copied, expected }));
    if (copied.label !== 'Copied' || copied.live !== 'Link copied.' || !copied.fallbackHidden) throw new Error('Copy link must confirm on the button and the live line: ' + JSON.stringify(copied));
    await s.waitFor(`document.querySelector('[data-key="filter.copy-link"]').textContent === 'Copy link to this list' && /courses shown/.test(document.querySelector('.count').textContent)`, 4000);
    // Pressed twice within the 2 s: the count still comes back (red-team RT-204).
    const twice = JSON.parse(await s.evalJs(`(async () => {
      const btn = document.querySelector('[data-key="filter.copy-link"]');
      btn.click();
      await new Promise((r) => setTimeout(r, 150));
      btn.click();
      await new Promise((r) => setTimeout(r, 2500));
      return JSON.stringify({ label: btn.textContent, live: document.querySelector('.count').textContent });
    })()`));
    if (twice.label !== 'Copy link to this list' || !/courses shown/.test(twice.live)) throw new Error('two Copy link presses within 2 s must still bring the count line back (red-team RT-204): ' + JSON.stringify(twice));
    const refused = JSON.parse(await s.evalJs(`(async () => {
      navigator.clipboard.writeText = () => Promise.reject(new Error('blocked'));
      const cmd = document.execCommand;
      document.execCommand = () => false;
      document.querySelector('[data-key="filter.copy-link"]').click();
      await new Promise((r) => setTimeout(r, 150));
      document.execCommand = cmd;
      const box = document.querySelector('.copy-link-fallback');
      return JSON.stringify({ hidden: box.hidden, value: box.value, focused: document.activeElement === box, selected: box.selectionEnd - box.selectionStart === box.value.length });
    })()`));
    if (refused.hidden || refused.value !== expected || !refused.focused || !refused.selected) throw new Error('with both clipboard routes refused the address must be offered for a hand copy: ' + JSON.stringify(refused));
    // The box follows the filters while it is on the line (red-team RT-208).
    const followed = await s.evalJs(`(() => { const sel = document.querySelector('[data-key="filter.type"]'); sel.value = 'seminar'; sel.dispatchEvent(new Event('change')); return document.querySelector('.copy-link-fallback').value; })()`);
    const expectedAfter = new URL('courses.html?core=algorithms&type=seminar&view=all#all-courses', baseUrl).href;
    if (followed !== expectedAfter) throw new Error('the hand-copy box must offer the list now shown (red-team RT-208): ' + JSON.stringify({ followed, expectedAfter }));
    console.log(`  Copy link to this list → ${copied.copied[0]}; "Copied" + live line, then back; refused clipboard → read-only box, selected`);
    await s.evalJs(`document.querySelector('[data-key="filter.clear"]').click()`);
    await s.waitFor(`document.querySelectorAll('.all-courses table.course-rules tbody tr:not(.note-row)').length > 10`);
  }

  // The bar's search box (DGS 2026-12-22; the link "Find a course ↓" of U25
  // until then): in the first window, standalone only. A search from it clears
  // the rows' filters, keeps the degree, filters the whole list, and brings the
  // answer on screen with the focus on the list — not in a text box, which on a
  // phone would open the keyboard over the rows. The three links beside it lead
  // to parts of the page that exist.
  {
    const find = JSON.parse(await s.evalJs(`(async () => {
      const box = document.querySelector('[data-key="bar.search"]');
      if (!box) return JSON.stringify({ present: false });
      const top = box.getBoundingClientRect().top + window.scrollY;
      const links = [...document.querySelectorAll('.page-nav a')].map((a) => [a.textContent, !!document.querySelector(a.getAttribute('href'))]);
      const pick = (key, v) => { const e = document.querySelector('[data-key="' + key + '"]'); e.value = v; e.dispatchEvent(new Event('change')); };
      pick('filter.type', 'seminar');
      box.value = 'neural';
      document.querySelector('[data-key="bar.find"]').click();
      await new Promise((r) => setTimeout(r, 400));
      const rows = [...document.querySelectorAll('.all-courses table.course-rules tbody tr')].map((r) => r.id);
      const first = document.querySelector('.all-courses table.course-rules tbody tr').getBoundingClientRect();
      const out = { present: true, top, links, rows, own: document.querySelector('[data-key="filter.search"]').value, type: document.querySelector('[data-key="filter.type"]').value, onScreen: first.top >= 0 && first.top < window.innerHeight, focused: document.activeElement?.id ?? '', query: location.search };
      document.querySelector('[data-key="filter.clear"]').click();
      await new Promise((r) => setTimeout(r, 200));
      return JSON.stringify({ ...out, cleared: document.querySelector('[data-key="bar.search"]').value });
    })()`));
    if (!find.present || find.top > 700) throw new Error('the course list must have a search box in its first window: ' + JSON.stringify(find));
    if (find.links.map(([t]) => t).join(',') !== 'Qualifier,Schedule,All courses' || find.links.some(([, there]) => !there)) throw new Error('the bar’s links must lead to the page’s three parts: ' + JSON.stringify(find.links));
    if (!find.rows.includes('CSE-60868') || find.rows.length > 10 || find.own !== 'neural' || !/[?&]q=neural/.test(find.query)) throw new Error('a search from the bar must filter the list: ' + JSON.stringify(find));
    if (find.type !== '' || !/[?&]view=all(&|$)/.test(find.query)) throw new Error('a search from the bar clears the rows’ filters and keeps the degree: ' + JSON.stringify(find));
    if (!find.onScreen || find.focused !== 'all-courses') throw new Error('a search from the bar must bring its answer on screen and the focus to the list: ' + JSON.stringify(find));
    if (find.cleared !== '') throw new Error('Clear filters must empty the bar’s box too: ' + JSON.stringify(find));
    // Back returns to the top of this page, and the address opens at the list;
    // the box emptied takes its search with it; on a phone, where the bar's own
    // Clear is folded away, a wrong number shows the way back under the count
    // (design review 2026-12-22).
    await s.evalJs(`window.scrollTo(0, 0)`);
    await s.evalJs(`history.replaceState(null, '', location.pathname + '?view=all')`);
    const steps = JSON.parse(await s.evalJs(`(async () => {
      const wait = (ms) => new Promise((r) => setTimeout(r, ms));
      const count = () => document.querySelector('.count').textContent;
      const box = () => document.querySelector('[data-key="bar.search"]');
      const here = location.pathname;
      box().value = 'neural';
      document.querySelector('[data-key="bar.find"]').click();
      await wait(450);
      const found = { hash: location.hash, y: scrollY };
      history.back();
      await wait(450);
      const back = { path: location.pathname === here, hash: location.hash, y: scrollY };
      box().focus();
      box().value = '';
      box().dispatchEvent(new Event('input', { bubbles: true }));
      await wait(200);
      return JSON.stringify({ found, back, emptied: count() });
    })()`));
    if (steps.found.hash !== '#all-courses' || !steps.back.path || steps.back.hash !== '' || steps.back.y > 200 || steps.found.y < 1000) throw new Error('Back after a search must return to the top of the course list: ' + JSON.stringify(steps));
    if (!/^(\d+) of \1 courses shown\.$/.test(steps.emptied)) throw new Error('emptying the bar’s box must bring the whole list back: ' + JSON.stringify(steps));
    await s.setViewport({ width: 390, height: 844, mobile: true });
    const wrong = JSON.parse(await s.evalJs(`(async () => {
      const wait = (ms) => new Promise((r) => setTimeout(r, ms));
      document.querySelector('[data-key="bar.search"]').value = '60867';
      document.querySelector('[data-key="bar.find"]').click();
      await wait(450);
      const b = document.querySelector('[data-key="filter.clear.here"]');
      const r = b.getBoundingClientRect();
      const before = document.querySelector('.count').textContent;
      const inView = r.height > 0 && r.top >= 0 && r.bottom <= innerHeight;
      b.click();
      await wait(200);
      return JSON.stringify({ before, inView, after: document.querySelector('.count').textContent, gone: getComputedStyle(document.querySelector('[data-key="filter.clear.here"]')).display === 'none' });
    })()`));
    await s.setViewport({ width: 1400, height: 1900 });
    if (!/^0 of /.test(wrong.before) || !wrong.inView || !/^(\d+) of \1 courses shown\.$/.test(wrong.after) || !wrong.gone) throw new Error('on a phone a search with no answer must show the way back to the whole list: ' + JSON.stringify(wrong));
    console.log('  after a search: Back returns to the top, an emptied box brings the list back, and a phone shows "Clear filters" under the count');
    console.log(`  the bar's search box at ${Math.round(find.top)} px: "neural" → ${find.rows.join(', ')}, on screen, focus on the list; ${find.links.length} links to the page's parts`);
  }

  // The key's "Not yet decided — ask first" entry (U31) only while some row —
  // retired ones included — has a blank verdict, as "Pending" has been since
  // P-18. Whatever today's sheet holds, the key and the table must agree.
  {
    await s.evalJs(`(() => { const c = document.querySelector('[data-key="filter.retired"]'); if (!c.checked) { c.click(); } })()`);
    await s.waitFor(`document.querySelector('[data-key="filter.retired"]').checked && document.querySelectorAll('.all-courses table.course-rules tbody tr.retired').length > 0`, 4000).catch(() => {});
    const undecided = JSON.parse(await s.evalJs(`JSON.stringify({ key: !!document.querySelector('.legend-key .pill.undecided'), table: !!document.querySelector('.all-courses table.course-rules tbody .pill.undecided'), retiredRows: document.querySelectorAll('.all-courses table.course-rules tbody tr.retired').length, keyText: document.querySelector('.legend-key').textContent })`));
    if (undecided.key !== undecided.table) throw new Error('the key must show "Not yet decided" exactly when a row carries it: ' + JSON.stringify(undecided));
    if (!/No does not count( · \d+-credit cap: all CSE courses below 60000 share it)?( · Not yet decided ask first)?( · Pending[^.]*)?\.$/.test(undecided.keyText)) throw new Error('the key line’s separators: ' + JSON.stringify(undecided.keyText));
    console.log(`  key line: "Not yet decided" ${undecided.key ? 'shown — a row carries it' : 'not shown — no row (retired included: ' + undecided.retiredRows + ') carries it'}`);
    await s.evalJs(`document.querySelector('[data-key="filter.clear"]').click()`);
    await s.waitFor(`document.querySelectorAll('.all-courses table.course-rules tbody tr:not(.note-row)').length > 10`);
  }

  await checkDegreeViews(s, baseUrl);
  await checkListAnswers(s, baseUrl);
  await checkThreeLists(s, baseUrl);
  await checkTabsWithoutConnection(s, baseUrl);
  await checkListsLetGo(s, baseUrl);
  await checkAnswerMarks(s, baseUrl);

  // Embedded links (DGS 2026-09-16): with the host page named in the query
  // string, the cross-link goes there in the top window; without it, the
  // sibling file.
  {
    await s.open(new URL('courses.html?view=all&self_check_url=https%3A%2F%2Fcse.nd.edu%2Fgraduate%2Fself-check%2F', baseUrl).href, '.all-courses table.course-rules');
    const link = JSON.parse(await s.evalJs(`JSON.stringify((() => { const a = [...document.querySelectorAll('a')].find(a => /degree simulation tool/.test(a.textContent)); return { href: a?.getAttribute('href'), target: a?.getAttribute('target') }; })())`));
    if (link.href !== 'https://cse.nd.edu/graduate/self-check/' || link.target !== '_top') throw new Error('embedded cross-link must go to the host page in the top window: ' + JSON.stringify(link));
    await s.open(new URL('courses.html?view=all', baseUrl).href, '.all-courses table.course-rules');
    const plain = await s.evalJs(`[...document.querySelectorAll('a')].find(a => /degree simulation tool/.test(a.textContent))?.getAttribute('href')`);
    if (plain !== './index.html') throw new Error('standalone cross-link must be the sibling file: ' + plain);
    // Embedded with nothing named (the live ND page's own iframe src, 2026-09-30):
    // the ND page that frames the self-check, in the top window.
    await s.open(new URL('courses.html?embed=1&view=all', baseUrl).href, '.all-courses table.course-rules');
    const dflt = JSON.parse(await s.evalJs(`JSON.stringify((() => { const a = [...document.querySelectorAll('a')].find(a => /degree simulation tool/.test(a.textContent)); return { href: a?.getAttribute('href'), target: a?.getAttribute('target') }; })())`));
    if (dflt.href !== 'https://sites.nd.edu/csedept/degree-requirement-self-checking/' || dflt.target !== '_top') throw new Error('embedded cross-link must default to the ND page in the top window: ' + JSON.stringify(dflt));
    console.log('  cross-links: host page in the top window when named, the ND page by default when embedded, sibling file standalone');
  }
  // Qualifier-card courses (DGS 2026-09-17): a course offered this semester
  // links to its schedule row; one not offered links to its All-courses row;
  // the hover card names both semesters.
  {
    const q = JSON.parse(await s.evalJs(`JSON.stringify((() => {
      const items = [...document.querySelectorAll('.overview:not(.schedule-overview) a.ov-item')];
      const offered = items.find((a) => a.getAttribute('href').startsWith('#sched-'));
      const other = items.find((a) => !a.getAttribute('href').startsWith('#sched-'));
      const target = (a) => a && (/^\\.\\/courses-non-cse\\.html#/.test(a.getAttribute('href')) || !!document.getElementById(a.getAttribute('href').slice(1))); // another department's course is on its own page (DGS 2026-12-22)
      // Every link, not only the first of each kind (red-team RT-207: a non-CSE
      // course offered this term linked to a schedule row that never exists).
      const dangling = items.filter((a) => !target(a)).map((a) => a.getAttribute('href'));
      return { n: items.length, offeredHref: offered?.getAttribute('href') ?? null, offeredTargetExists: target(offered), otherTargetExists: target(other), dangling };
    })())`));
    if (q.n === 0) throw new Error('no qualifier-card courses rendered');
    if (q.dangling.length) throw new Error('every qualifier-card link must land on a row (red-team RT-207): ' + JSON.stringify(q.dangling));
    if (q.offeredHref && !q.offeredTargetExists) throw new Error('a qualifier link to the schedule must resolve: ' + q.offeredHref);
    if (q.otherTargetExists === false) throw new Error('a qualifier link to All courses must resolve');
    // The offering shows as a tag on the course, not in the hover card (DGS 2026-09-17, second pass).
    const tagged = await s.evalJs(`document.querySelectorAll('.overview:not(.schedule-overview) a.ov-item .pill.sched-now, .overview:not(.schedule-overview) a.ov-item .pill.sched-next').length`);
    if (q.offeredHref && tagged === 0) throw new Error('an offered qualifier course must carry a semester tag');
    const hover = await s.evalJs(`(() => { const a = document.querySelector('.overview:not(.schedule-overview) a.ov-item'); a.dispatchEvent(new Event('mouseenter')); const t = document.querySelector('#course-pop').textContent; a.dispatchEvent(new Event('mouseleave')); return t; })()`);
    if (/Offered (Fall|Spring) \d{4}/.test(hover)) throw new Error('the hover card must not show the offering status: ' + hover.slice(0, 200));
    console.log('  qualifier cards: links → schedule row when offered (' + (q.offeredHref ?? 'none offered') + '), else All courses; ' + tagged + ' semester tag(s)');

    // The review of 2026-09-18, in the browser. Each of these was a defect the
    // page shipped with: the key promising a marker no course carries (R-8),
    // retired courses missing from the cards the engine still counts them for
    // (B-3), the ADGS's approval drawn otherwise in the column guide than in the tables (B-13),
    // the rule-version note written and never shown (B-1), and blanks sorting
    // to the top when a column is reversed (B-8).
    const rv = JSON.parse(await s.evalJs(`JSON.stringify((() => {
      const key = document.querySelector('.sched-key');
      const cards = [...document.querySelectorAll('.overview:not(.schedule-overview) .ov-card')];
      const legend = document.querySelector('details.legend');
      if (legend) legend.open = true;
      const legendPills = [...document.querySelectorAll('details.legend li .pill')].map((p) => p.textContent.trim() + '=' + p.className);
      return {
        keyText: key?.textContent ?? '',
        keyNowPills: key ? key.querySelectorAll('.sched-now').length : 0,
        keyNextPills: key ? key.querySelectorAll('.sched-next').length : 0,
        anyNextTag: document.querySelectorAll('.overview:not(.schedule-overview) .pill.sched-next').length,
        retiredInCards: document.querySelectorAll('.overview:not(.schedule-overview) a.ov-item .pill.retired').length,
        emptyCards: cards.filter((c) => /No current course is listed here/.test(c.textContent)).length,
        cardText: cards.map((c) => c.textContent).join(' '),
        adgsInLegend: legendPills.filter((x) => /^With ADGS approval=/.test(x)),
        // A character class, not a backslash escape: inside this template
        // literal \* would reach the page as a bare *, i.e. "zero or more spaces".
        starMarks: (document.querySelector('.overview:not(.schedule-overview)').textContent.match(/ [*]/g) ?? []).length,
        starContext: (document.querySelector('.overview:not(.schedule-overview)').textContent.match(/.{0,40} [*].{0,10}/g) ?? []).slice(0, 2),
        citeCursor: getComputedStyle(document.querySelector('.courses-page .cite')).cursor,
      };
    })())`));
    // The key must not advertise a semester with no tags anywhere on the page.
    if (rv.keyNextPills > 0 && rv.anyNextTag === 0) throw new Error('the key promises a next-semester tag that no course carries: ' + rv.keyText);
    if (rv.keyNowPills === 0 && rv.keyNextPills === 0 && /offered/.test(rv.keyText)) throw new Error('key line without pills: ' + rv.keyText);
    // Retired courses are NOT in these cards (DGS 2026-09-18, reversing his
    // answer of an hour before), and an empty card must not claim that nothing
    // is assigned when a retired course is.
    if (rv.retiredInCards > 0) throw new Error('a retired course is listed in a qualifying-examination card — the DGS asked for current courses only');
    if (/No course assigned yet/.test(rv.cardText)) throw new Error('an empty qualifier card must not say "No course assigned yet" — a retired course may be assigned');
    if (rv.adgsInLegend.length === 0 || rv.adgsInLegend.some((x) => !/=pill approval$/.test(x))) throw new Error('the column guide draws the ADGS’s approval as the tables do: ' + JSON.stringify(rv.adgsInLegend));
    if (rv.starMarks > 0) throw new Error('the unexplained " *" marker is back in the qualifier cards: ' + JSON.stringify(rv.starContext));
    if (rv.citeCursor === 'pointer') throw new Error('the § citations on this page are labels, not buttons — they must not offer a hand cursor');
    console.log('  review 2026-09-18: key ' + JSON.stringify(rv.keyText.slice(0, 64)) + '; retired in cards ' + rv.retiredInCards + ' (must be 0); ADGS pill ' + JSON.stringify(rv.adgsInLegend));

    // Blanks stay at the END when a column is reversed (B-8).
    const blanks = JSON.parse(await s.evalJs(`JSON.stringify((() => {
      const read = () => [...document.querySelectorAll('.all-courses tbody tr')].map((tr) => tr.cells[5]?.textContent ?? '');
      const press = () => document.querySelector('[data-key="sort.core"]').click();
      press();
      const asc = read();
      press();
      const desc = read();
      press();
      return { ascFirst: asc[0], ascLast: asc[asc.length - 1], descFirst: desc[0], descLast: desc[desc.length - 1] };
    })())`));
    if (blanks.descFirst === '—') throw new Error('descending sort put the blank rows first: ' + JSON.stringify(blanks));
    if (blanks.ascFirst === '—') throw new Error('ascending sort put the blank rows first: ' + JSON.stringify(blanks));
    console.log('  sort: blanks last in both directions (' + blanks.ascFirst + '…' + blanks.ascLast + ' / ' + blanks.descFirst + '…' + blanks.descLast + ')');

    // The rows are CSE's alone since the other departments' courses have a page
    // of their own (DGS 2026-12-22), and the count is theirs.
    const cse = JSON.parse(await s.evalJs(`JSON.stringify({ others: [...document.querySelectorAll('.all-courses tbody .course-id')].map((t) => t.firstChild.textContent).filter((id) => !/^CSE /.test(id)), rows: document.querySelectorAll('.all-courses tbody tr').length, count: document.querySelector('.count').textContent })`));
    if (cse.others.length > 0 || !cse.count.startsWith(`${cse.rows} of ${cse.rows} courses shown.`)) throw new Error('the first page lists the CSE courses, and counts them: ' + JSON.stringify(cse));

    // A link someone was SENT, opened cold — the page has to re-apply the
    // fragment itself, because the browser resolved it while this page was
    // still the loading card (B-7).
    const deep = JSON.parse(await s.evalJs(`JSON.stringify([...document.querySelectorAll('.all-courses tbody tr')].slice(0, 1).map((tr) => tr.id))`));
    if (deep[0]) {
      // Leave this document first, so the fragment navigation is a real load —
      // which is the case that was broken: a link someone was SENT. Opening
      // `courses.html#x` from `courses.html` is a same-document scroll, and
      // `:target` handles that one natively.
      await s.open(baseUrl);
      await s.open(new URL('courses.html?view=all#' + deep[0], baseUrl).href, '.all-courses table.course-rules');
      // The page re-applies the fragment a frame (or 120 ms) after render, so
      // wait for the mark rather than racing it.
      await s.waitFor(`document.querySelector('.deep-linked')`, 5000).catch(() => {});
      const landed = JSON.parse(await s.evalJs(`JSON.stringify((() => {
        const t = document.getElementById(${JSON.stringify(deep[0])});
        return { id: ${JSON.stringify(deep[0])}, scrollY: Math.round(window.scrollY), marked: !!document.querySelector('.deep-linked'), rowExists: !!t, rowTop: t ? Math.round(t.getBoundingClientRect().top + window.scrollY) : null, nav: performance.getEntriesByType('navigation')[0]?.type, href: location.href, rows: document.querySelectorAll('.all-courses tbody tr').length };
      })())`));
      if (!landed.marked) throw new Error('a cold deep link did not mark its row: ' + JSON.stringify(landed));
      console.log('  cold deep link #' + deep[0] + ' → scrollY ' + landed.scrollY + ', row highlighted');
      // The mark goes when the address changes, as :target would (red-team RT-209).
      const after = JSON.parse(await s.evalJs(`(async () => {
        const other = [...document.querySelectorAll('a.ov-item')].find((a) => a.getAttribute('href') !== '#' + ${JSON.stringify(deep[0])});
        other.click();
        await new Promise((r) => setTimeout(r, 200));
        return JSON.stringify({ href: other.getAttribute('href'), marked: document.querySelectorAll('.deep-linked').length });
      })()`));
      if (after.marked !== 0) throw new Error('after another in-page link the cold deep link’s row must not stay highlighted (red-team RT-209): ' + JSON.stringify(after));
      await s.open(new URL('courses.html?view=all', baseUrl).href, '.all-courses table.course-rules');
    }
  }

  // Two schedule cards (DGS 2026-09-09), which say "The rules sheet does not
  // list <semester> yet." (red-team RT-252: "Not released yet." until R-14) while
  // the sheet's offered_now / offered_next are blank rather than showing an
  // empty list that would read as "nothing runs".
  const cards = JSON.parse(await s.evalJs(`JSON.stringify((() => {
    const sec = document.querySelector('.schedule-overview');
    if (!sec) return { present: false };
    const cs = [...sec.querySelectorAll('.ov-card')];
    return {
      present: true,
      headings: cs.map((c) => c.querySelector('h3')?.textContent ?? ''),
      bodies: cs.map((c) => (c.textContent ?? '').replace(c.querySelector('h3')?.textContent ?? '', '').trim().slice(0, 60)),
      // The cards hold a table of courses since 2026-09-09, not a plain list.
      items: cs.map((c) => c.querySelectorAll('tbody tr').length),
    };
  })())`));
  if (!cards.present) throw new Error('the two "On the schedule" cards are missing');
  if (cards.headings.length !== 2) throw new Error('expected two schedule cards: ' + JSON.stringify(cards.headings));
  // Their words: “Offered this semester — Spring 2027”, the semester the page calls current, which is
  // the sheet's — the DGS moves it on when a semester ends, weeks before the calendar does (DGS
  // 2026-12-26). Once the calendar has passed it, “Offered in Fall 2026” (DGS 2026-11-08). The second
  // card is the semester after.
  const date = termOfDate(localToday());
  const cardTerms = cards.headings.map((h) => { const [, season, year] = /(Fall|Spring) ([0-9]{4})$/.exec(h) ?? []; return season && { season: season.toLowerCase(), year: Number(year) }; });
  if (!cardTerms[0] || !cardTerms[1] || !sameTeachingTerm(cardTerms[1], afterTeachingTerm(cardTerms[0]))) throw new Error('the schedule cards must name a semester and the one after it: ' + JSON.stringify(cards.headings));
  const sheetBehind = semesterSeq(cardTerms[0]) < semesterSeq(teachingTermOf(date));
  const headingForm = !sheetBehind ? [/^Offered this (coming )?semester — /, /^Offered (next semester|the semester after) — /] : [/^Offered in (Fall|Spring) [0-9]{4}$/, /^Offered in (Fall|Spring) [0-9]{4}$/];
  if (!cards.headings.every((h, i) => headingForm[i].test(h))) throw new Error('schedule card headings: ' + JSON.stringify(cards.headings));
  // The semester beside the title (DGS 2026-12-26): the cards' own, or the date's once that has passed it.
  const semesterLine = JSON.parse(await s.evalJs(`JSON.stringify((() => { const e = document.querySelector('.masthead .semester-line'); return e && { text: e.textContent, width: e.getBoundingClientRect().width }; })())`));
  const wantLine = `${/^Offered this coming/.test(cards.headings[0]) ? 'Coming' : 'Current'} semester: ${termLabel(sheetBehind ? date : cardTerms[0])}`;
  if (semesterLine?.text !== wantLine || !(semesterLine.width > 100)) throw new Error(`the band must show “${wantLine}”: ` + JSON.stringify(semesterLine));
  console.log(`  beside the title: “${semesterLine.text}”`);
  for (let i = 0; i < 2; i++) {
    // Either the sheet has spoken and the card lists courses (or says none is
    // listed), or it has not and the card says so — never a bare empty card.
    // "Not released yet" became "The rules sheet does not list <term> yet" on
    // 2026-09-18 (review R-14: the old phrasing blamed the registrar for a
    // sheet nobody had filled in), and a card with only a handful of answers
    // says how many rather than "no course is listed" (R-9).
    if (cards.items[i] === 0 && !/does not list .* yet|No course is listed|marked for .* so far/.test(cards.bodies[i])) {
      throw new Error(`schedule card ${i + 1} is empty without saying why: ${JSON.stringify(cards.bodies[i])}`);
    }
  }
  console.log('  schedule cards:', cards.headings.map((h, i) => `${h} (${cards.items[i] > 0 ? cards.items[i] + ' courses' : cards.bodies[i]})`).join(' | '));
  // The next-semester card lists every course marked offered_next, whether or
  // not it runs this semester (DGS 2026-11-08: the schedule's semester is the
  // sheet's own, and offered_next is read on every row).
  await s.evalJs(`document.querySelectorAll('.schedule-overview .ov-card')[1].id = 'e2e-next-card'`);
  await s.shotElement('courses-schedule-next', '#e2e-next-card');
  // A card may only ever list courses under a semester the row itself has
  // dated (DGS 2026-09-09; per row by `last_offered` since 2026-09-14): the
  // headings come from today, the columns do not. Fresh rows are listed;
  // stale or undated ones are left out and COUNTED in a "not shown" line, so
  // the two can coexist — but nothing listed and no reason given never can.
  const dated = JSON.parse(await s.evalJs(`JSON.stringify((() => {
    const sec = document.querySelector('.schedule-overview');
    const text = sec.textContent ?? '';
    return { listed: [...sec.querySelectorAll('.ov-card')].some((c) => c.querySelector('tbody tr')), refused: /not shown/.test(text) };
  })())`));
  if (!dated.listed && !dated.refused && !/does not list .* yet/.test(await s.evalJs(`document.querySelector('.schedule-overview').textContent`))) {
    throw new Error('the schedule cards show nothing and give no reason');
  }

  // The schedule filter (DGS 2026-09-09) appears only once the sheet's
  // offered_now / offered_next columns say something, so the check adapts to
  // whichever the live sheet currently is.
  const sched = JSON.parse(await s.evalJs(`JSON.stringify((() => {
    const sel = document.querySelector('[data-key="filter.offered"]');
    return sel ? { present: true, options: [...sel.options].map((o) => o.value), labels: [...sel.options].map((o) => o.textContent) } : { present: false };
  })())`));
  if (!sched.present) {
    console.log('  schedule filter: not shown — no course in the sheet carries offered_now/offered_next yet');
  } else {
    // A semester the sheet has not recorded is not offered as a choice, so the
    // control may hold "now", "next" or both — never neither, or it would not
    // be on the page at all.
    if (sched.options[0] !== '' || sched.options.length < 2 || sched.options.slice(1).some((o) => o !== 'now' && o !== 'next')) {
      throw new Error('schedule filter options: ' + JSON.stringify(sched.options));
    }
    if (!sched.labels.slice(1).every((l) => (!sheetBehind ? /^Offered (this semester|next semester|this coming semester|the semester after) \((Fall|Spring) [0-9]{4}\)$/ : /^Offered in (Fall|Spring) [0-9]{4}$/).test(l))) {
      throw new Error('the schedule options must name their semesters: ' + JSON.stringify(sched.labels));
    }
    const before = await s.evalJs(`document.querySelectorAll('.all-courses table.course-rules tbody tr:not(.note-row)').length`);
    await s.evalJs(`(() => { const sel = document.querySelector('[data-key="filter.offered"]'); sel.value = 'now'; sel.dispatchEvent(new Event('change')); })()`);
    await s.waitFor(`document.querySelectorAll('.all-courses table.course-rules tbody tr:not(.note-row)').length !== ${before}`);
    const after = await s.evalJs(`document.querySelectorAll('.all-courses table.course-rules tbody tr:not(.note-row)').length`);
    if (!(after > 0 && after < before)) throw new Error(`the schedule filter did not narrow the table (${before} → ${after})`);
    // The address is written on a 250 ms trailing timer since 2026-09-18
    // (review B-33: Safari throttles history writes and stopped following the
    // page altogether), so wait for it rather than reading it in the same tick.
    await s.waitFor(`/offered=now/.test(window.location.search)`, 3000).catch(() => {});
    if (!/offered=now/.test(await s.evalJs(`window.location.search`))) throw new Error('the schedule filter must reach the address bar');
    console.log(`  schedule filter, “${sched.labels[1]}”: ${before} → ${after} rows, and the URL carries it`);
    await s.evalJs(`document.querySelector('[data-key="filter.clear"]').click()`);
    await s.waitFor(`document.querySelectorAll('.all-courses table.course-rules tbody tr:not(.note-row)').length > 10`);
  }

  // Specialization categories (DGS 2026-09-08): "Listed under every category"
  // is gone as a sixth category, a course listed under several categories
  // stands in EACH of their cards, and the note above them says it can fill
  // only one. A blank Specialization cell sorts LAST, not first.
  const spec = JSON.parse(await s.evalJs(`JSON.stringify((() => {
    const sel = document.querySelector('[data-key="filter.qualifier"]');
    const opts = [...sel.options].map((o) => o.value.replace(/^(core|cat):/, ''));
    // The specialization cards are the qualifier section's grid — by class, not by position (the sections were reordered 2026-09-16).
    const cards = [...document.querySelectorAll('.overview:not(.schedule-overview) .ov-grid')].pop();
    const headings = [...cards.querySelectorAll('.ov-card h3')].map((h) => h.textContent.trim());
    const inEvery = headings.every((_, i) => cards.querySelectorAll('.ov-card')[i].textContent.includes('CSE 60876'));
    const note = [...document.querySelectorAll('.overview p')].map((p) => p.textContent).find((t) => /fill only/.test(t)) ?? '';
    return { opts, headings, inEvery, note };
  })())`));
  if (spec.opts.includes('any-listed')) throw new Error('the "Listed under every category" filter value is still offered');
  if (spec.headings.length !== 5) throw new Error('expected the five real specialization cards, got ' + JSON.stringify(spec.headings));
  if (!spec.inEvery) throw new Error('a course listed under every category must appear in every card: ' + JSON.stringify(spec.headings));
  // "never several" restated "only one" and went on 2026-09-18 (trim review
  // P-3); the rule it emphasised is what must still be there.
  if (!/can fill only/.test(spec.note)) throw new Error('the "fills only one category" note is missing: ' + spec.note);
  console.log('  specialization cards:', spec.headings.join(', '), '— the flexible course is in each, with the "only one" note');
  await s.evalJs(`(() => { const sel = document.querySelector('[data-key="filter.sort"]'); sel.value = 'category'; sel.dispatchEvent(new Event('change')); })()`);
  await s.waitFor(`document.querySelectorAll('.all-courses table.course-rules tbody tr:not(.note-row)').length > 10`);
  const firstSpec = await s.evalJs(`document.querySelector('.all-courses table.course-rules tbody tr:not(.note-row) td[data-label^="Specialization"]')?.textContent.trim()`);
  if (!firstSpec || firstSpec === '—') throw new Error('sorting by Specialization must put the rows WITH a category first, got: ' + JSON.stringify(firstSpec));
  console.log('  sort by Specialization → first row is', JSON.stringify(firstSpec) + ', blanks last');
  await s.evalJs(`document.querySelector('[data-key="filter.clear"]').click()`);
  await s.waitFor(`document.querySelectorAll('.all-courses table.course-rules tbody tr:not(.note-row)').length > 10`);

  // Filters live in the URL (2026-09-05, item 29), and the degree the page is for
  // (item 30; DGS 2026-12-29): open a shared link, check what it selected, then
  // change a filter and check the address bar followed.
  // The count line closes "counts toward the Ph.D." with its own full stop,
  // not a second one (red-team RT-206).
  for (const q of ['?program=phd&view=all', '?program=phd&view=phd']) {
    await s.open(new URL('courses.html' + q, baseUrl).href, '.all-courses table.course-rules');
    const line = await s.evalJs(`document.querySelector('p.count').textContent`);
    if (/\.\./.test(line) || !/Filters: counts toward the Ph\.D\.$/.test(line)) throw new Error('the count line for ' + q + ' must end the filter list in one full stop (red-team RT-206): ' + line);
  }
  console.log('  count line: “Filters: counts toward the Ph.D.” ends in one full stop, in the Ph.D.’s view and with both degrees');
  // A course's rule versions and a retired course's standing are printed in its
  // row, not only in the hover card a touch screen never shows (red-team RT-201).
  {
    await s.open(new URL('courses.html?view=all&retired=1', baseUrl).href, '.all-courses table.course-rules');
    const notes = JSON.parse(await s.evalJs(`JSON.stringify((() => {
      const rows = [...document.querySelectorAll('.all-courses table.course-rules tbody tr')];
      const multi = rows.find((tr) => /rule versions/.test(tr.querySelector('.row-note')?.textContent ?? ''));
      const retired = rows.filter((tr) => tr.classList.contains('retired'));
      return { multi: multi ? multi.querySelector('.row-note').textContent : null, retired: retired.length, retiredNoted: retired.filter((tr) => /still recognized for students who took it/.test(tr.textContent)).length };
    })())`));
    if (notes.retired === 0 || notes.retiredNoted !== notes.retired) throw new Error('every retired row must say it is still recognized (red-team RT-201): ' + JSON.stringify(notes));
    console.log(`  in-row notes: ${notes.retired} retired rows say they are still recognized${notes.multi ? '; ' + notes.multi : ' (no course with two rule versions on the sheet today)'}`);
  }
  // A hand-typed ?offered=NOW or ?program=%20PhD%20 is honoured like ?core=OS,
  // not dropped for the unfiltered list (red-team RT-319).
  {
    const read = async (q) => {
      await s.open(new URL('courses.html' + q + '&view=all', baseUrl).href, '.all-courses table.course-rules');
      return JSON.parse(await s.evalJs(`JSON.stringify({ offered: document.querySelector('[data-key="filter.offered"]')?.value ?? null, program: document.querySelector('[data-key="filter.program"]').value, count: document.querySelector('p.count').textContent })`));
    };
    const plain = await read('?offered=now');
    const upper = await read('?offered=NOW');
    // ?offered=now itself is dropped while the sheet answers nothing for this
    // semester (2026-09-09); the two spellings must agree either way.
    if (upper.offered !== plain.offered || upper.count !== plain.count) throw new Error('?offered=NOW must filter like ?offered=now (red-team RT-319): ' + JSON.stringify({ plain, upper }));
    const spaced = await read('?program=%20PhD%20');
    if (spaced.program !== 'phd') throw new Error('?program=%20PhD%20 must select the Ph.D. (red-team RT-319): ' + JSON.stringify(spaced));
    console.log(`  hand-typed spellings honoured: ?offered=NOW → ${upper.count.split('.')[0]}; ?program=%20PhD%20 → Program “${spaced.program}”`);
  }
  // The switch to a degree without the sorted column returns the list to course order, and
  // a link asking for that opens in course order too (red-team RT-320).
  {
    const state = `JSON.stringify({ search: location.search, course: document.querySelector('.all-courses table.course-rules thead [data-key="sort.course"]').closest('th').getAttribute('aria-sort'), sorted: [...document.querySelectorAll('.all-courses table.course-rules thead th')].filter((th) => th.getAttribute('aria-sort') !== 'none').map((th) => th.textContent.trim()) })`;
    await s.open(new URL('courses.html?view=all', baseUrl).href, '.all-courses table.course-rules');
    await s.evalJs(`document.querySelector('.all-courses table.course-rules thead [data-key="sort.phd"]').click()`);
    await s.waitFor(`/sort=phd/.test(location.search)`, 3000);
    await s.evalJs(`document.querySelector('[data-key="view.mscse"]').click()`);
    await s.waitFor(`/view=mscse/.test(location.search) && !/sort=/.test(location.search)`, 3000).catch(() => {});
    const switched = JSON.parse(await s.evalJs(state));
    // Both tables (CSE and non-CSE) have a Course header: every sorted header is a Course one.
    if (/sort=|desc=/.test(switched.search) || switched.course !== 'ascending' || switched.sorted.length === 0 || !switched.sorted.every((t) => t === 'Course ▲')) throw new Error('the MSCSE view must return a Ph.D.-credit sort to course order (red-team RT-320): ' + JSON.stringify(switched));
    for (const q of ['?sort=phd&view=mscse', '?sort=mscse&desc=1&view=qualifier']) {
      await s.open(new URL('courses.html' + q, baseUrl).href, '.all-courses table.course-rules');
      await s.waitFor(`!/sort=/.test(location.search)`, 3000).catch(() => {});
      const opened = JSON.parse(await s.evalJs(state));
      if (/sort=|desc=/.test(opened.search) || opened.course !== 'ascending') throw new Error(q + ' must open in course order (red-team RT-320): ' + JSON.stringify(opened));
    }
    // "DGS reviewed" is drawn only while a row is unconfirmed (trim review P-18).
    await s.open(new URL('courses.html?view=all&sort=reviewed&desc=1', baseUrl).href, '.all-courses table.course-rules');
    await s.waitFor(`!/sort=/.test(location.search) || document.querySelector('[data-key="sort.reviewed"]')`, 3000).catch(() => {});
    const reviewed = JSON.parse(await s.evalJs(`JSON.stringify({ drawn: !!document.querySelector('.all-courses table.course-rules thead [data-key="sort.reviewed"]'), s: ${state} })`));
    const rs = JSON.parse(reviewed.s);
    if (!reviewed.drawn && (/sort=|desc=/.test(rs.search) || rs.course !== 'ascending')) throw new Error('?sort=reviewed with no DGS-reviewed column must open in course order (red-team RT-320): ' + JSON.stringify(rs));
    if (reviewed.drawn && !rs.sorted.some((t) => /DGS reviewed/.test(t))) throw new Error('?sort=reviewed must mark the DGS reviewed header while it is drawn: ' + JSON.stringify(rs));
    console.log(`  a sort on a column the view hides returns to course order (the switch to MSCSE, ?sort=phd&view=mscse, ?sort=mscse&desc=1&view=qualifier${reviewed.drawn ? '' : ', ?sort=reviewed with no reviewed column'})`);
  }
  // Requests from courses.html name only the site, never its address, which
  // holds the search box (red-team RT-216). Chrome only: the Network domain.
  if (typeof s.on === 'function') {
    await s.open(new URL('courses.html?view=all', baseUrl).href, '.all-courses table.course-rules');
    const referers = [];
    const ids = new Set();
    const offs = [
      s.on('Network.requestWillBeSent', (p) => { if (/handbook-text[.]json/.test(p.request.url)) { ids.add(p.requestId); referers.push(p.request.headers.Referer ?? p.request.headers.referer ?? ''); } }),
      s.on('Network.requestWillBeSentExtraInfo', (p) => { if (ids.has(p.requestId)) referers.push(p.headers.Referer ?? p.headers.referer ?? ''); }),
    ];
    await s.send('Network.enable');
    await s.send('Network.setCacheDisabled', { cacheDisabled: true });
    try {
      await s.evalJs(`(() => { const q = document.querySelector('[data-key="filter.search"]'); q.value = 'synthetic probe query'; q.dispatchEvent(new Event('input')); })()`);
      await s.waitFor(`/q=synthetic/.test(location.search)`, 3000);
      await s.evalJs(`document.querySelector('button.sec-ref').dispatchEvent(new Event('mouseenter'))`);
      for (const until = Date.now() + 5000; referers.length === 0 && Date.now() < until; ) await new Promise((r) => setTimeout(r, 50));
      await s.settle(300);
    } finally {
      offs.forEach((off) => off());
      await s.send('Network.setCacheDisabled', { cacheDisabled: false });
      await s.send('Network.disable');
    }
    if (referers.length === 0) throw new Error('hovering a section chip on courses.html fetched no handbook text');
    if (referers.some((r) => r.includes('?') || r.includes('courses.html'))) throw new Error('a request from courses.html carried the page address with its search as Referer (red-team RT-216): ' + JSON.stringify(referers));
    console.log(`  the handbook text's request after a search names only the site (Referer ${JSON.stringify(referers[0])})`);
  }
  await checkRequestHosts(s, baseUrl);
  const read = () => s.evalJs(`JSON.stringify({ core: document.querySelector('[data-key="filter.qualifier"]')?.value ?? null, program: document.querySelector('[data-key="filter.program"]').value, heads: [...document.querySelectorAll('.all-courses table.course-rules thead th')].map((t) => t.querySelector('button').firstChild.textContent.trim()).join('|'), rows: document.querySelectorAll('.all-courses table.course-rules tbody tr:not(.note-row)').length, count: document.querySelector('.count').textContent })`).then(JSON.parse);
  await s.open(new URL('courses.html?view=phd&core=algorithms', baseUrl).href, '.all-courses table.course-rules');
  const shared = await read();
  if (shared.core !== 'core:algorithms' || !/^Course\|Title\|Type\|Ph\.D\.\|Core knowledge\|Specialization\|Typically offered/.test(shared.heads)) throw new Error('shared link did not select the degree and the filters: ' + JSON.stringify(shared));
  // The degree picks the COLUMNS and must not narrow the rows (trim review P-19):
  // a shared link that names only a degree leaves every course in the table.
  if (shared.program !== 'all') throw new Error('the degree must not pre-set the credit filter: ' + JSON.stringify(shared));
  await s.evalJs(`(() => { const q = document.querySelector('[data-key="filter.search"]'); q.value = 'algorithms'; q.dispatchEvent(new Event('input')); })()`);
  await s.waitFor(`/q=algorithms/.test(window.location.search)`, 3000).catch(() => {});
  const search = await s.evalJs(`window.location.search`);
  if (!/q=algorithms/.test(search) || !/core=algorithms/.test(search) || !/view=phd/.test(search)) throw new Error('the address bar did not follow the filters: ' + search);
  // The MSCSE's page has no qualifier area to filter by: a link that names one shows every course.
  await s.open(new URL('courses.html?view=mscse&core=algorithms', baseUrl).href, '.all-courses table.course-rules');
  const ms = await read();
  if (ms.core !== null || !/^Course\|Title\|Type\|MSCSE\|Typically offered(\|DGS reviewed)?$/.test(ms.heads) || !/^(\d+) of \1 courses shown\.$/.test(ms.count)) throw new Error('the MSCSE’s page: its columns, and no filter by a qualifier area: ' + JSON.stringify(ms));
  console.log(`  shared link → degree and filters applied (${shared.rows} rows); filters written back to the URL (${search}); the MSCSE’s page drops a qualifier area`);

  await checkPrintColumns(s, baseUrl, '?view=all');
  await checkPrintColumns(s, baseUrl, '?embed=1&view=all');
  await checkPrintAtPaperWidth(s, baseUrl);
  await checkScheduleVersionNote(s, baseUrl);
  await checkScheduleRowPerCard(s, baseUrl);
  await checkOneDateMovesNothing(s, baseUrl);
  await checkRuleOfThePagesSemester(s, baseUrl);
  await driveCoursesEmbed(s, baseUrl);
}

/** The lists show each course's rule for the semester the page calls current, and the page names
 * that semester (DGS 2026-12-26: CSE 50502 satisfied the Algorithms area in Fall 2026 only, and
 * still stood under it with the sheet on Spring 2027). The page is served the committed snapshot
 * plus an invented course that satisfies Algorithms in the semesters before and after the sheet's,
 * and not in the sheet's own — on a day before that semester, as on 26 December, and on a day after
 * it, with a sheet nobody has moved on. Chrome only (the Fetch domain). */
async function checkRuleOfThePagesSemester(s, baseUrl) {
  if (typeof s.serveSheetTabs !== 'function') return;
  const page = (file) => new URL(file, baseUrl).href;
  const now = JSON.parse(await s.evalJs(`JSON.stringify((document.querySelector('.schedule-overview .ov-card h3').textContent.match(/(Fall|Spring) [0-9]{4}/) ?? [])[0] ?? '')`));
  const [, season, y] = /^(Fall|Spring) ([0-9]{4})$/.exec(now) ?? [];
  if (!season) throw new Error('the first schedule card does not name its semester: ' + JSON.stringify(now));
  const year = Number(y);
  const [before, after] = season === 'Spring' ? [`Fall ${year - 1}`, `Fall ${year}`] : [`Spring ${year}`, `Spring ${year + 1}`];
  const urls = JSON.parse(readFileSync(new URL('../../data/sheet-urls.json', import.meta.url), 'utf8'));
  const snapshot = JSON.parse(readFileSync(new URL('../../data/snapshot.json', import.meta.url), 'utf8')).csv;
  const gidOf = (tab) => /gid=([0-9]+)/.exec(urls[tab] ?? '')?.[1];
  const base = parseCsv(snapshot.courses);
  const head = base[0];
  const ID = 'CSE 69991'; // invented: on no sheet
  const rowOf = (effective, satisfies) => {
    const cells = { course_id: ID, title: 'Invented Bridge Course', level: '6', credit_min: '3', credit_max: '3', credits_default: '3', course_type: 'regular', counts_toward_mscse: 'no', counts_toward_phd: satisfies ? 'yes' : 'no', core_area: satisfies ? 'algorithms' : '', typically_offered: 'fall', active: 'yes', last_offered: before, rules_effective_term: effective, dgs_reviewed: 'yes' };
    return head.map((h) => cells[h] ?? '');
  };
  const tabs = { ...snapshot, courses: serializeCsv([...base, rowOf(before, true), rowOf(now, false), rowOf(after, true)]) };
  const seen = async (instant) => {
    const restore = await s.serveSheetTabs(Object.fromEntries(Object.entries(tabs).filter(([tab]) => gidOf(tab)).map(([tab, csv]) => [gidOf(tab), csv])), instant);
    try {
      await s.open(page('courses.html?view=all'), '.all-courses table.course-rules');
      const cse = JSON.parse(await s.evalJs(`JSON.stringify((() => {
        const card = [...document.querySelectorAll('#qualifier .ov-card')].find((c) => c.querySelector('h3').textContent === 'Algorithms');
        const row = document.getElementById('CSE-69991');
        return {
          headings: [...document.querySelectorAll('.schedule-overview .ov-card h3')].map((h) => h.textContent),
          behind: document.querySelector('.sched-behind')?.textContent ?? '',
          listed: [...card.querySelectorAll('.cid')].some((e) => e.textContent === 'CSE 69991'),
          core: [...row.cells].find((c) => /Core/.test(c.dataset.short ?? ''))?.textContent ?? '',
          note: row.querySelector('.row-note')?.textContent ?? '',
        };
      })())`));
      const lines = {};
      for (const [file, ready] of [['courses.html', '.degree-question'], ['courses.html?view=all', '.all-courses table.course-rules'], ['courses-non-cse.html?view=phd', 'table.course-rules'], ['courses-non-nd.html?view=mscse', 'main h2'], ['courses.html?embed=1&view=all', '.all-courses table.course-rules']]) {
        await s.open(page(file), ready);
        lines[file] = await s.evalJs(`[...document.querySelectorAll('.semester-line')].filter((e) => e.getBoundingClientRect().width > 100).map((e) => e.textContent).join(' | ')`);
      }
      return { ...cse, lines };
    } finally {
      await restore();
    }
  };
  const check = (what, got, want) => {
    const { lines, note, core, ...rest } = got;
    const { line, shown, ...wantRest } = want;
    if (JSON.stringify(rest) !== JSON.stringify(wantRest)) throw new Error(`${what}: ` + JSON.stringify({ got: rest, want: wantRest }));
    if (core !== (want.listed ? 'Yes Algorithms' : 'No')) throw new Error(`${what}: the row's core knowledge must be the rule of ${shown}: ` + JSON.stringify(core));
    if (!note.includes(`the one in effect for ${shown} is shown. If you took it in another semester, that semester’s rule applies to you.`)) throw new Error(`${what}: the row must say whose rule it shows: ` + JSON.stringify(note));
    if (Object.values(lines).some((l) => l !== line)) throw new Error(`${what}: every course page, embedded too, must show “${line}” once: ` + JSON.stringify(lines));
  };
  const spring = season === 'Spring';
  const ahead = await seen(spring ? `${year - 1}-12-26T17:00:00Z` : `${year}-07-15T17:00:00Z`);
  check(`the sheet has moved on to ${now} ahead of the calendar`, ahead, {
    headings: spring ? [`Offered this semester — ${now}`, `Offered next semester — ${after}`] : [`Offered this coming semester — ${now}`, `Offered the semester after — ${after}`],
    behind: '',
    listed: false,
    shown: now,
    line: `${spring ? 'Current' : 'Coming'} semester: ${now}`,
  });
  const late = await seen(spring ? `${year}-10-15T17:00:00Z` : `${year + 1}-02-15T17:00:00Z`);
  check(`the calendar has passed the sheet's ${now}`, late, {
    headings: [`Offered in ${now}`, `Offered in ${after}`],
    behind: `The schedule in the course rules was last updated for ${now}.`,
    listed: true,
    shown: after,
    line: `Current semester: ${after}`,
  });
  console.log(`  each course's rule is the page's semester's: “${ahead.lines['courses.html']}” before the calendar gets there, “${late.lines['courses.html']}” once it has passed the sheet; on all three pages, where the page asks for the degree, and in a frame`);
  await s.open(page('courses.html?view=all'), '.all-courses table.course-rules');
}

/** The date of ONE course does not move the schedule (DGS 2026-12-26): that day two courses dated
 * Spring 2027 ahead of time had left nothing under Spring 2027 and put its courses under Fall
 * 2027. The page is served the committed snapshot on a day in the schedule's own semester, then
 * the same with one course of the current card dated the semester after. The cards keep their
 * semesters and every other course; that one leaves the current card, and the line under the
 * cards counts it. Chrome only (the Fetch domain). */
async function checkOneDateMovesNothing(s, baseUrl) {
  if (typeof s.serveSheetTabs !== 'function') return;
  const url = new URL('courses.html?view=all', baseUrl).href;
  const thisTerm = JSON.parse(await s.evalJs(`JSON.stringify((document.querySelector('.schedule-overview .ov-card h3').textContent.match(/(Fall|Spring) [0-9]{4}/) ?? [])[0] ?? '')`));
  const [, season, year] = /^(Fall|Spring) ([0-9]{4})$/.exec(thisTerm) ?? [];
  if (!season) throw new Error('the first schedule card does not name its semester: ' + JSON.stringify(thisTerm));
  const nextTerm = season === 'Fall' ? `Spring ${Number(year) + 1}` : `Fall ${year}`;
  const inTheSemester = `${year}-${season === 'Fall' ? '10' : '02'}-15T17:00:00Z`;
  const urls = JSON.parse(readFileSync(new URL('../../data/sheet-urls.json', import.meta.url), 'utf8'));
  const snapshot = JSON.parse(readFileSync(new URL('../../data/snapshot.json', import.meta.url), 'utf8')).csv;
  const gidOf = (tab) => /gid=([0-9]+)/.exec(urls[tab] ?? '')?.[1];
  const [head, ...rows] = parseCsv(snapshot.courses);
  const cell = (r, column) => r[head.indexOf(column)];
  const read = async (courses) => {
    const tabs = { ...snapshot, courses: serializeCsv([head, ...courses]) };
    const restore = await s.serveSheetTabs(Object.fromEntries(Object.entries(tabs).filter(([tab]) => gidOf(tab)).map(([tab, csv]) => [gidOf(tab), csv])), inTheSemester);
    try {
      await s.open(url, '.all-courses table.course-rules');
      return JSON.parse(await s.evalJs(`JSON.stringify((() => {
        const cards = [...document.querySelectorAll('.schedule-overview .ov-card')];
        const text = [...document.querySelectorAll('.schedule-overview > p.muted.small')].map((p) => p.textContent).join(' | ');
        return {
          headings: cards.map((c) => c.querySelector('h3').textContent),
          listed: cards.map((c) => [...c.querySelectorAll('tbody th.course-id a')].map((a) => a.textContent.trim())),
          leftOff: Number((text.match(/([0-9]+) courses? marked as offered in [A-Za-z]+ [0-9]{4} ha(?:s|ve) another semester in last_offered/) ?? [])[1] ?? 0),
        };
      })())`));
    } finally {
      await restore();
    }
  };
  const before = await read(rows);
  const want = [`Offered this semester — ${thisTerm}`, `Offered next semester — ${nextTerm}`];
  if (JSON.stringify(before.headings) !== JSON.stringify(want)) throw new Error('on a day in the schedule’s semester the cards must say so: ' + JSON.stringify(before.headings));
  const one = before.listed[0].find((id) => rows.filter((r) => cell(r, 'course_id') === id).length === 1);
  if (!one) throw new Error('the current schedule card lists no course with one row: ' + JSON.stringify(before.listed[0]));
  const after = await read(rows.map((r) => (cell(r, 'course_id') === one ? head.map((h, i) => (h === 'last_offered' ? nextTerm : r[i])) : r)));
  await s.shotElement('schedule-one-course-dated-ahead', '.schedule-overview');
  if (JSON.stringify(after.headings) !== JSON.stringify(want)) throw new Error(`${one} dated ${nextTerm} moved the whole schedule (DGS 2026-12-26): ` + JSON.stringify(after.headings));
  const kept = [before.listed[0].filter((id) => id !== one), before.listed[1]];
  if (JSON.stringify(after.listed) !== JSON.stringify(kept)) throw new Error(`${one} dated ${nextTerm} changed more than its own place on the ${thisTerm} card: ` + JSON.stringify({ before: before.listed.map((l) => l.length), after: after.listed.map((l) => l.length) }));
  if (after.leftOff !== before.leftOff + 1) throw new Error('the line under the cards must count the course left off: ' + JSON.stringify([before.leftOff, after.leftOff]));
  console.log(`  one course dated ahead (${one}, ${nextTerm}): the cards stay ${thisTerm} and ${nextTerm}, with ${after.listed[0].length} of ${before.listed[0].length} and ${after.listed[1].length} of ${before.listed[1].length} courses, and the line under them counts it`);
  await s.open(url, '.all-courses table.course-rules');
}

/** Each schedule card reads a course's row in effect in its own semester
 * (red-team RT-202, the DGS's answer to Q16, 2026-12-11). The page is served the
 * committed snapshot's tabs, its Courses tab plus one invented course with two rule rows —
 * one in effect in each card's semester, both dated the schedule's semester and
 * offered now — and offered_next = yes on one row only: on the next card's row
 * it is listed there; on the other row it is not, the line under the cards
 * counts it, and the sheet warning names both rows. Chrome only (the Fetch domain). */
async function checkScheduleRowPerCard(s, baseUrl) {
  if (typeof s.serveSheetTabs !== 'function') return;
  const url = new URL('courses.html?view=all', baseUrl).href;
  // The cards' semesters, as the page names them on the live sheet.
  const terms = JSON.parse(await s.evalJs(`JSON.stringify([...document.querySelectorAll('.schedule-overview .ov-card h3')].map((h) => (h.textContent.match(/(Fall|Spring) [0-9]{4}/) ?? [])[0]))`));
  if (terms.length !== 2 || !terms[0] || !terms[1]) throw new Error('the schedule cards do not name their two semesters: ' + JSON.stringify(terms));
  const [thisTerm, nextTerm] = terms;
  const urls = JSON.parse(readFileSync(new URL('../../data/sheet-urls.json', import.meta.url), 'utf8'));
  const snapshot = JSON.parse(readFileSync(new URL('../../data/snapshot.json', import.meta.url), 'utf8')).csv;
  const gidOf = (tab) => /gid=([0-9]+)/.exec(urls[tab] ?? '')?.[1];
  const base = parseCsv(snapshot.courses);
  const head = base[0];
  const ID = 'CSE 69990'; // invented: on no sheet
  const rowOf = (effective, offeredNext) => {
    const cells = { course_id: ID, title: 'Invented Schedule Course', level: '6', credit_min: '3', credit_max: '3', credits_default: '3', course_type: 'regular', counts_toward_mscse: 'yes', counts_toward_phd: 'yes', typically_offered: 'fall', active: 'yes', last_offered: thisTerm, rules_effective_term: effective, offered_now: 'yes', offered_next: offeredNext, dgs_reviewed: 'yes' };
    return head.map((h) => cells[h] ?? '');
  };
  const read = async (yesOn) => {
    const tabs = { ...snapshot, courses: serializeCsv([...base, rowOf(thisTerm, yesOn === 'this' ? 'yes' : ''), rowOf(nextTerm, yesOn === 'next' ? 'yes' : '')]) };
    const restore = await s.serveSheetTabs(Object.fromEntries(Object.entries(tabs).filter(([tab]) => gidOf(tab)).map(([tab, csv]) => [gidOf(tab), csv])));
    try {
      await s.open(url, '.all-courses table.course-rules');
      return JSON.parse(await s.evalJs(`JSON.stringify((() => {
        const cards = [...document.querySelectorAll('.schedule-overview .ov-card')];
        const listed = (card) => [...card.querySelectorAll('tbody th.course-id a')].some((a) => a.textContent.trim() === ${JSON.stringify(ID)});
        return {
          onThis: listed(cards[0]),
          onNext: listed(cards[1]),
          notShown: [...document.querySelectorAll('.schedule-overview > p.muted.small')].map((p) => p.textContent).join(' | '),
          warning: [...document.querySelectorAll('.sheet-warning')].map((p) => p.textContent).find((t) => t.includes(${JSON.stringify(`(${ID}) disagree in offered_next`)})) ?? '',
        };
      })())`));
    } finally {
      await restore();
    }
  };
  const onNextRow = await read('next');
  if (!onNextRow.onNext || !onNextRow.onThis) throw new Error(`offered_next = yes on the ${nextTerm} row: the course must be on both cards (red-team RT-202): ` + JSON.stringify(onNextRow));
  const onThisRow = await read('this');
  await s.shotElement('schedule-yes-on-another-row', '.schedule-overview');
  if (onThisRow.onNext) throw new Error(`offered_next = yes on the ${thisTerm} row only: the ${nextTerm} card reads its own semester's row and must leave the course off (Q16): ` + JSON.stringify(onThisRow));
  const clause = `1 course marked as offered in ${nextTerm} only on a row for another rules_effective_term is not shown on the ${nextTerm} card, which reads each course’s row in effect in ${nextTerm}`;
  if (!onThisRow.notShown.includes(clause)) throw new Error('the line under the cards must count the yes on the other row: ' + JSON.stringify(onThisRow.notShown));
  for (const [what, r] of [['next', onNextRow], ['this', onThisRow]]) {
    if (!/^Rules sheet — for the DGS: Courses rows [0-9]+ and [0-9]+ \(CSE 69990\) disagree in offered_next \(row [0-9]+: (yes|blank); row [0-9]+: (yes|blank)\)\./.test(r.warning)) throw new Error(`offered_next = yes on the ${what} card's row only: the page must warn that the rows disagree: ` + JSON.stringify(r.warning));
  }
  console.log(`  a course with two rule rows (Q16): yes on the ${nextTerm} row → on the ${nextTerm} card; yes on the ${thisTerm} row only → left off it, counted under the cards and warned: ${JSON.stringify(onThisRow.warning)}`);
  await s.open(url, '.all-courses table.course-rules');
}

/** A schedule card shows each course as ruled for the card's own semester, so a
 * course with several rule versions says which one is on screen: the card's
 * semester, not today's (red-team RT-197, 2026-12-11). Checked on 15 January
 * 2027, when the live sheet's schedule still has its Fall 2026 card while today
 * is Spring 2027 — the page's date set through its clock's answer (Chrome only).
 * Every course in a schedule card whose hover note counts rule versions is read;
 * with none on the sheet that day, the check says so and passes. */
async function checkScheduleVersionNote(s, baseUrl) {
  if (typeof s.pageDate !== 'function') return;
  const restore = await s.pageDate('2027-01-15T17:00:00Z');
  let seen;
  try {
    await s.open(new URL('courses.html?view=all', baseUrl).href, '.all-courses table.course-rules');
    seen = JSON.parse(await s.evalJs(`JSON.stringify((() => {
      const out = [];
      for (const card of document.querySelectorAll('.schedule-overview .ov-card')) {
        // [0-9], not a backslash-d: this text is a template literal, which drops the backslash.
        const cardTerm = (card.querySelector('h3')?.textContent.match(/(Fall|Spring|Summer) [0-9]{4}/) ?? [])[0];
        for (const link of card.querySelectorAll('a[href^="#"]')) {
          link.dispatchEvent(new Event('mouseenter')); // as the hover check above does: a headless page has no focus to give
          const note = document.querySelector('#course-pop .pop-note')?.textContent ?? '';
          const named = (note.match(/the one in effect for ((Fall|Spring|Summer) [0-9]{4}) is shown/) ?? [])[1];
          if (named) out.push({ course: link.textContent, cardTerm, named });
          link.dispatchEvent(new Event('mouseleave'));
        }
      }
      return { today: /up-to-date as of January 15, 2027/.test(document.body.textContent) ? 'January 15, 2027' : null, out };
    })())`));
  } finally {
    await restore();
  }
  if (!seen.today) throw new Error('the page did not take the date set for it (15 January 2027): ' + JSON.stringify(seen).slice(0, 300));
  const wrong = seen.out.filter((x) => x.named !== x.cardTerm);
  if (wrong.length) throw new Error('a schedule card’s hover note names another semester’s rule version than the card shows (red-team RT-197): ' + JSON.stringify(wrong));
  console.log(seen.out.length ? `  on 15 January 2027 the schedule cards' version notes name the card's own semester (${seen.out.map((x) => x.course + ' in ' + x.cardTerm).join(', ')})` : '  schedule version note: no course with several rule versions on a schedule card on 15 January 2027 — nothing to check');
  await s.open(new URL('courses.html?view=all', baseUrl).href, '.all-courses table.course-rules');
}

// E2E: what a student actually gets when they print the course list
// (2026-09-16). The print block used to carry `th:last-child { display: none }`
// — written when the last column was the DGS's notes, which this page stopped
// showing on 2026-09-09. Unscoped, it went on hiding the last HEADER of every
// table on the page while the cells under it still printed: "DGS reviewed" on
// the main table, "Specialization" on each schedule card. A printed column with
// no heading is the bug this pins.
async function checkPrintColumns(s, baseUrl, query) {
  await s.open(new URL('courses.html' + query, baseUrl).href, '.all-courses table.course-rules');
  await s.send('Emulation.setEmulatedMedia', { media: 'print' });
  await s.settle(200);
  const tables = JSON.parse(
    await s.evalJs(`JSON.stringify([...document.querySelectorAll('table.course-rules')].map((t) => {
      const shown = (e) => getComputedStyle(e).display !== 'none';
      const heads = [...t.querySelectorAll('thead tr:last-child th')];
      const row = t.querySelector('tbody tr:not(.empty-row)');
      const cells = row ? [...row.children] : [];
      const last = heads[heads.length - 1];
      return {
        table: t.classList.contains('schedule-table') ? 'schedule card' : 'all courses',
        visibleHeaders: heads.filter(shown).length,
        visibleCells: cells.filter(shown).length,
        lastHeader: (last ? last.getAttribute('abbr') || last.textContent || '' : '').trim().slice(0, 28),
        lastHeaderShown: last ? shown(last) : null,
      };
    }))`),
  );
  // The card is text on paper, not a boxed aside — on BOTH pages. Embed mode
  // moves it out of the masthead and restyles it, which outranks a print rule
  // scoped to `.masthead`; without the embed selector the framed page printed a
  // bordered card (measured 2026-09-16).
  const card = JSON.parse(
    await s.evalJs(`(() => {
      const c = document.querySelector('.contact-card');
      if (!c) return JSON.stringify({ missing: true });
      const cs = getComputedStyle(c);
      // On paper the sort buttons are plain header text (display: contents —
      // Chrome repeated the header as an empty band on later landscape pages),
      // and the card never splits across two sheets (2026-10-10).
      const sorts = [...document.querySelectorAll('table.course-rules th .sort')].map((b) => getComputedStyle(b).display);
      return JSON.stringify({ border: cs.borderTopWidth, padding: cs.paddingTop, breakInside: cs.breakInside, sorts: sorts.length, sortsNotContents: sorts.filter((d) => d !== 'contents').length, appPadBottom: getComputedStyle(document.querySelector('#app')).paddingBottom });
    })()`),
  );
  await s.send('Emulation.setEmulatedMedia', { media: '' });
  await s.settle();
  if (!tables.length) throw new Error('no course tables found under print media');
  for (const t of tables) {
    if (!t.lastHeaderShown) throw new Error(`printing hides the "${t.lastHeader}" header of the ${t.table} table while its cells still print`);
    if (t.visibleHeaders !== t.visibleCells) {
      throw new Error(`the ${t.table} table prints ${t.visibleCells} columns under ${t.visibleHeaders} headers`);
    }
  }
  if (card.missing) throw new Error('the contact card is not on the page at all');
  if (card.border !== '0px' || card.padding !== '0px') throw new Error(`the contact card prints as a box (border ${card.border}, padding ${card.padding})`);
  if (card.breakInside !== 'avoid') throw new Error(`the contact card may split across two printed sheets (break-inside ${card.breakInside})`);
  if (card.appPadBottom !== '0px') throw new Error(`on paper the page must end where the content does (a blank last sheet): #app padding-bottom ${card.appPadBottom}`);
  if (card.sorts < 1 || card.sortsNotContents > 0) throw new Error(`on paper the sort buttons must be plain header text (${card.sortsNotContents} of ${card.sorts} are not display: contents)`);
  console.log(`  printing courses.html${query || ' (plain)'}: ${tables.length} tables, every column keeps its heading (last: ${[...new Set(tables.map((t) => t.lastHeader))].join(', ')}); contact card unboxed`);
}

// The add-a-course form as each engine draws it (cross-browser review,
// 2026-10-10): Safari ignores a drop-down's vertical padding, so its
// drop-downs were 23 px tall beside 38.5 px boxes until they were given the
// boxes' height; Firefox always draws a number box's spinner, which covered the
// last digit of "2026" in the 72 px year box. Row 3 ("From another
// university": the University box, Taken as, the specialization group, Add)
// is shown for the measurement and hidden again, so nothing on the page
// changes and nothing depends on the sheet.
async function checkFormControls(s) {
  const m = JSON.parse(await s.evalJs(`JSON.stringify((() => {
    const form = document.querySelector('.course-form');
    const hidden = [...form.querySelectorAll('.row3 .hidden')];
    hidden.forEach((e) => e.classList.remove('hidden'));
    const h = (e) => Math.round(e.getBoundingClientRect().height * 2) / 2;
    const box = form.querySelector('.row2 input:not([type="checkbox"])');
    const selects = [...form.querySelectorAll('select')].filter((e) => e.getClientRects().length > 0).map((e) => ({ k: e.dataset.key, h: h(e) }));
    const others = ['course.new.institution', 'course.new.add'].map((k) => form.querySelector('[data-key="' + k + '"]')).filter((e) => e && e.getClientRects().length > 0).map((e) => ({ k: e.dataset.key, h: h(e) }));
    hidden.forEach((e) => e.classList.add('hidden'));
    const year = form.querySelector('[data-key="course.new.year"]');
    const was = year.value;
    year.value = '2026';
    const fit = { scroll: year.scrollWidth, client: year.clientWidth };
    year.value = was;
    return { box: box ? h(box) : 0, selects, others, fit };
  })())`));
  const keys = m.selects.map((x) => x.k);
  if (!['course.new.season', 'course.new.level', 'course.new.group'].every((k) => keys.includes(k))) throw new Error('expected the form\'s drop-downs, row 3\'s included: ' + JSON.stringify(keys));
  const off = [...m.selects, ...m.others].filter((x) => Math.abs(x.h - m.box) > 1);
  if (off.length > 0) throw new Error(`the add-a-course drop-downs, boxes and button must be as tall as its boxes (${m.box} px): ${JSON.stringify([...m.selects, ...m.others])}`);
  if (m.fit.scroll > m.fit.client) throw new Error(`the year box cuts "2026" (${m.fit.scroll} > ${m.fit.client} px)`);
  console.log(`  add-a-course form: ${m.selects.length} drop-downs as tall as the boxes (${m.box} px); "2026" fits the year box (${m.fit.scroll}/${m.fit.client} px)`);
}

// Each row's status mark follows its pill (cross-browser review, 2026-10-10,
// when it was a stripe down the card's left edge; a disc before the title since
// the redesign of 2026-12-22): green met, amber in progress, blue waiting, red
// overdue, the deadline's orange due soon, an empty grey ring not met (DGS
// 2026-12-24; "not started" until then). These
// were :has() rules, which Firefox before 121 drops; they are classes the card
// carries. Keyed on the pill, so a card whose classes drift from its pill fails
// here.
/** The band both pages open with (DGS 2026-12-22): the department's name, the
 * two pages as tabs — this one marked, the other a link that leads there — the
 * switch, a white title on the navy, edge to edge; and the page's own two
 * typefaces loaded, which the policy would refuse from anywhere else. */
async function checkBand(s, page) {
  const m = JSON.parse(await s.evalJs(`(async () => {
    await document.fonts.ready;
    const band = document.querySelector('.masthead-band');
    const r = band.getBoundingClientRect();
    const h1 = document.querySelector('.masthead h1');
    const here = document.querySelector('.site-nav [aria-current="page"]');
    const other = document.querySelector('.site-nav a');
    const loaded = [...document.fonts].filter((f) => f.status === 'loaded').map((f) => f.family.replace(/["']/g, '')).sort();
    return JSON.stringify({ name: document.querySelector('.masthead .eyebrow').textContent, left: r.left, gap: document.documentElement.clientWidth - r.right, top: Math.round(r.top + window.scrollY), ground: getComputedStyle(band).backgroundColor, title: getComputedStyle(h1).color, titleFont: getComputedStyle(h1).fontFamily.split(',')[0].replace(/["']/g, ''), here: here?.textContent, other: other?.textContent, href: other?.getAttribute('href'), loaded: [...new Set(loaded)] });
  })()`));
  const want = page === 'app' ? { here: 'Degree simulation', other: 'Course rules', href: /^\.\/courses\.html\?view=(phd|mscse)$/ } : { here: 'Course rules', other: 'Degree simulation', href: /^\.\/index\.html$/ };
  if (m.name !== 'University of Notre Dame · Computer Science and Engineering' || m.here !== want.here || m.other !== want.other || !want.href.test(m.href ?? '')) throw new Error('the band must name the department and lead to the other page: ' + JSON.stringify(m));
  if (Math.abs(m.left) > 0.5 || Math.abs(m.gap) > 0.5) throw new Error('the band must run from edge to edge: ' + JSON.stringify(m));
  if (m.ground !== 'rgb(12, 35, 64)' || m.title !== 'rgb(255, 255, 255)' || m.titleFont !== 'Lora') throw new Error('the band must be Notre Dame navy with a white serif title: ' + JSON.stringify(m));
  if (!m.loaded.includes('Libre Franklin') || !m.loaded.includes('Lora')) throw new Error('the page must load its own two typefaces: ' + JSON.stringify(m.loaded));
  console.log(`  the band (${page}): edge to edge, "${m.here}" marked, "${m.other}" → ${m.href}; typefaces loaded: ${m.loaded.join(', ')}`);
}

/** The course pages by degree (DGS 2026-12-29): an address that names no view asks which
 * degree the student works toward; the Ph.D.'s page says nothing that is only for the
 * MSCSE, the MSCSE's nothing that is only for the Ph.D. (the qualifier, its columns, the
 * Ph.D.'s credits), on all three lists; “Who to contact” is the same everywhere; and every
 * course stays listed whichever is chosen (trim review P-19). */
async function checkDegreeViews(s, baseUrl) {
  const at = (path) => new URL(path, baseUrl).href;
  const LISTS = [
    ['courses.html', '.all-courses table.course-rules'],
    ['courses-non-cse.html', '.reviewed table.course-rules'],
    ['courses-non-nd.html', '.universities'],
  ];
  const contacts = () => s.evalJs(`[...document.querySelectorAll('.contact-card')].map((c) => c.innerText.replace(/\\s+/g, ' ').trim()).join(' || ')`);
  const place = () =>
    s.evalJs(`JSON.stringify({ path: location.pathname.split('/').pop(), search: location.search, hash: location.hash, title: document.title, asks: !!document.querySelector('.degree-question'), here: document.querySelector('[data-key="view.here"]')?.textContent ?? null, focus: document.activeElement?.dataset?.key ?? null, steps: history.length, same: window.__sameDocument ?? 0, over: document.documentElement.scrollWidth - innerWidth })`).then(JSON.parse);
  await s.setViewport({ width: 1400, height: 900 });

  // --- the question: on each page, and for a view the page does not know
  let card = null;
  for (const path of [...LISTS.map(([file]) => file), 'courses.html?view=masters', 'courses.html?q=60641']) {
    await s.open(at(path), '.degree-question');
    const q = JSON.parse(await s.evalJs(`JSON.stringify({ choices: [...document.querySelectorAll('.degree-question a[data-view]')].map((a) => a.dataset.view + ' ' + a.getAttribute('href').split('/').pop()), says: document.querySelector('.degree-question').innerText.replace(/\\s+/g, ' ').trim(), rest: document.querySelectorAll('.list-tabs, .find-bar, .course-rules, .degree-switch, .overview, .filters').length, line: document.querySelector('.semester-line')?.textContent ?? '', skip: document.querySelector('.skip-link')?.getAttribute('href') })`));
    const [file, query] = path.split('?');
    const link = (view) => `${view} ${file}?${query && !query.startsWith('view=') ? `${query}&` : ''}view=${view}`;
    if (q.choices.join() !== [link('phd'), link('mscse'), link('all')].join()) throw new Error(`${path}: the question's answers lead to this page for that degree: ` + JSON.stringify(q.choices));
    if (q.says !== 'Which degree are you working toward? You will see the course rules for that degree. You can switch at any time. Ph.D. in Computer Science and Engineering Handbook §4 M.S. in Computer Science and Engineering (MSCSE) Handbook §3 Faculty and staff: see the rules for both degrees.') throw new Error(`${path}: the question: ` + q.says);
    if (q.rest !== 0 || q.skip !== '#degree' || !/semester: (Fall|Spring) [0-9]{4}/.test(q.line) || (await place()).title !== 'CSE Graduate Course Rules') throw new Error(`${path}: nothing of a list stands beside the question: ` + JSON.stringify(q));
    const here = await contacts();
    if (!here || (card !== null && here !== card)) throw new Error(`${path}: “Who to contact” is whole on the question's page too: ` + here);
    card = here;
  }
  await s.open(at('courses.html'), '.degree-question');
  await s.shot('courses-question');

  // --- an answer: the list, with the course a link named; Back does not ask again
  const course = 'CSE-60641';
  await s.open(at(`courses.html?q=60641#${course}`), '.degree-question');
  const asked = await place();
  await s.evalJs(`window.__sameDocument = 1; document.querySelector('[data-key="view.phd"]').click()`);
  await s.waitFor(`document.querySelector('.deep-linked')`, 5000).catch(() => {});
  const answered = await place();
  const row = JSON.parse(await s.evalJs(`JSON.stringify({ id: document.querySelector('.deep-linked')?.id ?? null, y: Math.round(document.querySelector('.deep-linked')?.getBoundingClientRect().top ?? -1), h: innerHeight })`));
  if (answered.asks || answered.same !== 1 || answered.search !== '?q=60641&view=phd' || answered.hash !== `#${course}` || answered.steps !== asked.steps || answered.here !== 'Ph.D.' || answered.title !== 'ND CSE courses — CSE Graduate Course Rules') throw new Error('an answer draws the list in the question\'s place, with the rest of the address: ' + JSON.stringify({ asked, answered }));
  if (row.id !== course || row.y < 0 || row.y > row.h) throw new Error('the course a link named is found once the degree is chosen: ' + JSON.stringify(row));

  // --- the switch: a step of its own, Back returns, the focus stays on it
  await s.open(at('courses.html?view=PhD'), LISTS[0][1]); // a hand-typed spelling, as RT-319
  await s.evalJs(`window.__sameDocument = 1; document.querySelector('[data-key="view.mscse"]').click()`);
  await s.settle(400);
  const switched = await place();
  if (switched.here !== 'MSCSE' || switched.search !== '?view=mscse' || switched.focus !== 'view.here' || switched.same !== 1) throw new Error('the switch shows the other degree in place: ' + JSON.stringify(switched));
  await s.evalJs(`history.back()`);
  await s.settle(500);
  const back = await place();
  if (back.here !== 'Ph.D.' || !/view=phd/i.test(back.search) || back.asks) throw new Error('Back returns to the degree before: ' + JSON.stringify(back));
  await s.evalJs(`document.querySelector('[data-key="list.non-nd"]').click()`);
  await s.waitFor(`document.querySelector('.universities')`, 10000);
  if ((await place()).search !== '?view=phd') throw new Error('a tab keeps the degree: ' + JSON.stringify(await place()));

  // --- what each degree's page says: nothing of the other's, on any list. Left out: the
  // course titles, which are the sheet's; the contact card, whole by the DGS's word; the switch.
  const OTHER = { mscse: 'Ph\\\\.?\\\\s?D|qualif|core knowledge|specializ|candidacy|dissertation|first-year|§4|both degrees|either degree', phd: 'MSCSE|M\\\\.S\\\\.|master|thesis|ADGS|§3|both degrees|either degree' };
  const counted = {};
  for (const [file, ready] of LISTS) {
    for (const view of ['all', 'phd', 'mscse']) {
      await s.open(at(`${file}?view=${view}`), ready);
      await s.evalJs(`for (const d of document.querySelectorAll('details')) d.open = true`);
      await s.settle(150);
      const seen = JSON.parse(await s.evalJs(`JSON.stringify((() => {
        const other = ${view === 'all' ? 'null' : `new RegExp('${OTHER[view]}', 'i')`};
        const LEFT_OUT = '.contact-card, .degree-switch, .ctitle, .cell-title, script, style';
        const rows = [...document.querySelectorAll('.all-courses .course-rules tbody tr, .reviewed .course-rules tbody tr:not(.university-row)')];
        const titles = new Set(rows.flatMap((r) => { const t = r.querySelector('.course-id + td'); return t ? [t, ...t.querySelectorAll('*')] : []; }));
        const words = [];
        const walk = document.createTreeWalker(document.querySelector('#app'), NodeFilter.SHOW_TEXT);
        for (let n; (n = walk.nextNode()); ) if (other && !n.parentElement.closest(LEFT_OUT) && !titles.has(n.parentElement) && other.test(n.textContent)) words.push(n.textContent.trim());
        for (const e of document.querySelectorAll('#app [aria-label], #app [placeholder], #app [title], #app option')) if (other && !e.closest(LEFT_OUT)) for (const v of [e.getAttribute('aria-label'), e.getAttribute('placeholder'), e.getAttribute('title')]) if (v && other.test(v)) words.push(v);
        return { rows: rows.length, words: [...new Set(words)].slice(0, 6), qualifier: !!document.getElementById('qualifier'), over: document.documentElement.scrollWidth - innerWidth };
      })())`));
      if (seen.words.length > 0) throw new Error(`${file}?view=${view} says something that is only for the other degree (DGS 2026-12-29): ` + JSON.stringify(seen.words));
      if (seen.qualifier !== (file === 'courses.html' && view !== 'mscse')) throw new Error(`${file}?view=${view}: the qualifier's cards are the Ph.D.'s alone: ` + JSON.stringify(seen));
      if (seen.over > 0) throw new Error(`${file}?view=${view} runs over the window's edge by ${seen.over} px`);
      if (view === 'all') counted[file] = seen.rows;
      // The first list leaves out what is the other degree's alone (below); the other two nothing.
      if (seen.rows === 0 || (file !== 'courses.html' && seen.rows !== counted[file])) throw new Error(`${file}?view=${view}: every course stays listed, ${counted[file]}, not ${seen.rows}`);
      const here = await contacts();
      if (here !== card) throw new Error(`${file}?view=${view}: “Who to contact” is not whole (DGS 2026-12-29): ` + here);
    }
  }
  // The rows: the same answers as with both degrees side by side, less the courses that are
  // in the rules for the other degree alone. Those a search and a link still find.
  await s.open(at('courses.html?view=all'), LISTS[0][1]);
  const answers = `JSON.stringify([...document.querySelectorAll('.all-courses tbody tr')].map((r) => [r.id, ...['MSCSE', 'Ph.D.', 'Core', 'Specialization'].map((c) => r.querySelector('[data-short="' + c + '"]')?.textContent ?? null)]))`;
  const both = JSON.parse(await s.evalJs(answers));
  const scheduled = `JSON.stringify([...document.querySelectorAll('.schedule-overview tbody tr')].map((r) => r.id.replace(/^sched-(this|next)-/, '')))`;
  const bothScheduled = JSON.parse(await s.evalJs(scheduled));
  const forMscse = ([, ms]) => ms !== 'No';
  const forPhd = ([, , phd, core, groups]) => phd !== 'No' || /^Yes/.test(core) || !/^(—|Ineligible)$/.test(groups);
  const leftOut = {};
  for (const [view, columns, mine, others] of [['phd', [2, 3, 4], forPhd, forMscse], ['mscse', [1], forMscse, forPhd]]) {
    await s.open(at(`courses.html?view=${view}`), LISTS[0][1]);
    const own = JSON.parse(await s.evalJs(answers));
    const out = both.filter((r) => others(r) && !mine(r)).map((r) => r[0]);
    const kept = both.filter((r) => !out.includes(r[0]));
    const wrong = kept.filter((r, i) => own[i]?.[0] !== r[0] || [1, 2, 3, 4].some((c) => own[i][c] !== (columns.includes(c) ? r[c] : null)));
    if (wrong.length > 0 || own.length !== kept.length) throw new Error(`the ${view} page must answer as the page with both degrees does, less the other's own courses: ` + JSON.stringify({ own: own.length, kept: kept.length, out, wrong: wrong.slice(0, 3) }));
    const says = JSON.parse(await s.evalJs(`JSON.stringify({ count: document.querySelector('.count').textContent, tab: document.querySelector('.list-tab[aria-current="page"] .tab-count').firstChild.textContent, guide: /only for the other degree/.test(document.querySelector('details.legend').textContent), cards: ${scheduled} })`));
    if (says.count !== `${kept.length} of ${kept.length} courses shown.` || Number(says.tab) !== kept.length || says.guide !== out.length > 0) throw new Error(`the ${view} page's numbers are its list's, and the guide names what is left out: ` + JSON.stringify(says));
    if (says.cards !== JSON.stringify(bothScheduled.filter((id) => !out.includes(id)))) throw new Error(`the ${view} page's schedule leaves out the same courses: ` + says.cards);
    await s.shot(`courses-view-${view}`);
    leftOut[view] = out;
    if (out.length === 0) continue;
    const id = out[0];
    await s.evalJs(`(() => { const b = document.getElementById('bar-search'); b.value = ${JSON.stringify(id.replace('-', ' '))}; b.form.requestSubmit(); })()`);
    await s.settle(300);
    const searched = JSON.parse(await s.evalJs(`JSON.stringify({ rows: ${answers}, count: document.querySelector('.count').textContent })`));
    if (!JSON.parse(searched.rows).some((r) => r[0] === id && r[columns[0]] === 'No') || !searched.count.startsWith('1 of ')) throw new Error(`a search on the ${view} page finds ${id}, which its list leaves out: ` + JSON.stringify(searched));
    await s.open(at(`courses.html?view=${view}#${id}`), LISTS[0][1]);
    await s.waitFor(`document.querySelector('.deep-linked')?.id === '${id}'`, 5000);
    const linked = await s.evalJs(`document.querySelector('.count').textContent`);
    if (linked !== `${kept.length + 1} of ${kept.length + 1} courses shown.`) throw new Error(`a link to ${id} on the ${view} page takes it into the list: ` + linked);
  }

  // --- a phone: both answers on its first screen, a finger wide; the same at night and in a frame
  for (const [name, path, scheme] of [['phone', 'courses.html', 'light'], ['phone-dark', 'courses.html', 'dark'], ['phone-framed', 'courses.html?embed=1', 'light']]) {
    await s.setViewport({ width: 390, height: 844, mobile: true });
    // The page's own Dark, saved, since only Chrome and WebKit can play a dark device.
    await s.evalJs(scheme === 'dark' ? `localStorage.setItem('cse-degree-audit/v1/theme', 'dark')` : `localStorage.removeItem('cse-degree-audit/v1/theme')`);
    await s.open(at(path), '.degree-question');
    await s.settle(200);
    const m = JSON.parse(await s.evalJs(`JSON.stringify({ ends: [...document.querySelectorAll('.degree-choice')].map((a) => Math.round(a.getBoundingClientRect().bottom)), tall: [...document.querySelectorAll('.degree-choice')].map((a) => Math.round(a.getBoundingClientRect().height)), over: document.documentElement.scrollWidth - innerWidth, band: !!document.querySelector('.masthead .eyebrow') })`));
    if (m.ends.length !== 2 || Math.max(...m.ends) > 844 || Math.min(...m.tall) < 44 || m.over > 0 || m.band !== !path.includes('embed')) throw new Error(`the question on a phone (${name}): both answers on the first screen: ` + JSON.stringify(m));
    await s.shot(`courses-question-${name}`);
  }
  // A frame keeps its own parameter through the answer, and the switch stands in it too.
  await s.evalJs(`document.querySelector('[data-key="view.mscse"]').click()`);
  await s.waitFor(`document.querySelector('.all-courses table.course-rules')`, 10000);
  const framed = await place();
  if (framed.search !== '?embed=1&view=mscse' || framed.here !== 'MSCSE' || framed.over > 0 || (await contacts()) !== card) throw new Error('in a frame: ' + JSON.stringify(framed));
  await s.setViewport({ width: 1400, height: 900 });

  // --- on paper: which degree the page was printed for, and no other choice
  await s.open(at('courses.html?view=mscse'), LISTS[0][1]);
  await s.send('Emulation.setEmulatedMedia', { media: 'print' });
  await s.settle(150);
  const paper = await s.evalJs(`document.querySelector('.degree-switch').innerText.replace(/\\s+/g, ' ').trim()`);
  await s.send('Emulation.setEmulatedMedia', { media: '' });
  if (paper !== 'Rules for: MSCSE') throw new Error('printed, the page names the degree it is for: ' + JSON.stringify(paper));
  console.log(`  by degree: an address without a view asks (computer, phone, night, frame); the MSCSE's pages say nothing of the qualifier or the Ph.D., the Ph.D.'s nothing of the MSCSE, on all three lists; “Who to contact” whole everywhere; ${Object.values(counted).join(' + ')} courses with both degrees; left out for the MSCSE ${leftOut.mscse.length ? leftOut.mscse.join(', ') : 'none'}, for the Ph.D. ${leftOut.phd.length ? leftOut.phd.join(', ') : 'none'}; the rest in every view`);
}

/** Three things the course list said by halves (DGS 2026-12-22): the Ph.D.'s page, which
 * the self-check's tab opens, has the qualifier's two columns; a search that finds
 * no current course answers with the retired ones; and a CSE course below 60000 says
 * beside its answer that it shares a credit cap. Read off the page's own rows, so any
 * sheet will do, one with rows awaiting the DGS included. */
async function checkListAnswers(s, baseUrl) {
  const list = '.all-courses table.course-rules';
  await s.open(new URL('courses.html?view=phd', baseUrl).href, list);
  const heads = await s.evalJs(`[...document.querySelector('${list}').querySelectorAll('thead th')].filter((t) => t.getClientRects().length > 0).map((t) => t.querySelector('button').firstChild.textContent.trim()).join('|')`);
  // "DGS reviewed" comes last while a row awaits the DGS (2026-09-18), as the live sheet's
  // rows did on 2026-12-26; the page then offers "Only DGS-confirmed rows" too.
  const pending = await s.evalJs(`[...document.querySelectorAll('label.check')].some((l) => l.textContent.includes('Only DGS-confirmed rows'))`);
  if (heads !== 'Course|Title|Type|Ph.D.|Core knowledge|Specialization|Typically offered' + (pending ? '|DGS reviewed' : '')) throw new Error('the Ph.D. view shows the Ph.D. columns, the qualifier among them: ' + heads);
  await s.open(new URL('courses.html?view=all&retired=1', baseUrl).href, list);
  const rows = JSON.parse(await s.evalJs(`JSON.stringify([...document.querySelectorAll('${list} tbody tr')].map((r) => ({ id: r.querySelector('.course-id').firstChild.textContent, retired: r.classList.contains('retired'), answers: [...r.querySelectorAll('.cell-verdict')].map((c) => ({ pill: c.querySelector('.pill').textContent, cap: c.querySelector('.cap-note')?.textContent ?? null })) })))`));
  // The MSCSE's answer first: CSE 4xxxx shares its cap; for the Ph.D. (§4.2) CSE 5xxxx does too.
  const wrong = rows.filter((r) => r.answers.some((a, i) => ((i === 0 ? /^CSE 4/ : /^CSE [45]/).test(r.id) && !/^(No|Not yet decided)$/.test(a.pill)) !== /^\d+-credit cap$/.test(a.cap ?? '')));
  const capped = rows.filter((r) => r.answers.some((a) => a.cap !== null)).length;
  if (wrong.length > 0 || capped === 0) throw new Error('exactly the CSE courses below 60000 that can count name the cap they share: ' + JSON.stringify({ capped, wrong: wrong.slice(0, 3) }));
  // The switch to the other degree; a sort by a column that one has not goes with it (RT-320).
  await s.open(new URL('courses.html?view=phd&sort=core', baseUrl).href, list);
  await s.evalJs(`document.querySelector('[data-key="view.mscse"]').click()`);
  await s.settle(400);
  const sorted = JSON.parse(await s.evalJs(`JSON.stringify({ view: document.querySelector('[data-key="view.here"]').textContent, search: location.search, by: [...document.querySelector('${list}').querySelectorAll('thead th[aria-sort]:not([aria-sort="none"])')].map((t) => [t.textContent.trim().slice(0, 6), t.getClientRects().length > 0]) })`));
  if (sorted.view !== 'MSCSE' || sorted.search !== '?view=mscse' || JSON.stringify(sorted.by) !== '[["Course",true]]') throw new Error('the MSCSE’s page cannot stay sorted by a column it has not: ' + JSON.stringify(sorted));
  // A retired course by its number, from the search box at the top of the page.
  const current = new Set(rows.filter((r) => !r.retired).map((r) => r.id));
  const gone = rows.find((r) => r.retired && !current.has(r.id) && ![...current].some((id) => id.replace(' ', '').includes(r.id.replace(' ', ''))));
  const find = async (words) => {
    await s.evalJs(`(() => { const b = document.getElementById('bar-search'); b.value = ${JSON.stringify(words)}; b.form.requestSubmit ? b.form.requestSubmit() : b.form.querySelector('button').click(); })()`);
    await s.settle(400); // the address follows a quarter-second later
    return JSON.parse(await s.evalJs(`JSON.stringify({ count: document.querySelector('.count').textContent, ids: [...document.querySelectorAll('${list} tbody .course-id')].map((t) => t.firstChild.textContent), ticked: document.querySelector('[data-key="filter.retired"]').checked, address: location.search, text: document.querySelector('${list} .empty-row')?.textContent ?? '' })`));
  };
  await s.open(new URL('courses.html?view=all', baseUrl).href, list);
  const old = await find(gone.id);
  if (old.count !== `No current course matches, but a retired course does. Filters: search “${gone.id}”.` || old.ids.join() !== gone.id || old.ticked || /retired=/.test(old.address)) throw new Error(`a search for the retired ${gone.id} must show it, without ticking “Include retired courses”: ` + JSON.stringify(old));
  const none = await find('zzzz');
  if (!/^0 of \d+ courses shown\./.test(none.count) || !/Retired courses were searched too\./.test(none.text) || /Retired courses are hidden/.test(none.text)) throw new Error('a search that finds nothing says that the retired courses were searched too: ' + JSON.stringify(none));
  const all = await find('');
  if (all.ids.length < 10) throw new Error('an emptied search brings the whole list back: ' + all.count);
  console.log(`  the Ph.D.’s page has the qualifier's columns; ${capped} courses name the cap they share; ${gone.id}, retired, is found by its number`);
}

/** The three pages of course rules (DGS 2026-12-22): “ND CSE courses”, “ND non-CSE
 * courses” and “Non-ND courses”, each at an address of its own, a tab for each with
 * its number of courses, and one search that says on every page where it finds
 * something. Read off the page's own rows, so any sheet will do. */
async function checkThreeLists(s, baseUrl) {
  const NAMES = ['ND CSE courses', 'ND non-CSE courses', 'Non-ND courses'];
  const read = () => s.evalJs(`JSON.stringify((() => {
    const num = (t) => Number(t.querySelector('.tab-count').firstChild.textContent);
    return {
      path: location.pathname.split('/').pop(), search: location.search, hash: location.hash, title: document.title,
      tabs: [...document.querySelectorAll('.list-tab')].map((t) => t.textContent.replace(/ \\d+ (listed|found)$/, '')), counts: [...document.querySelectorAll('.list-tab')].map(num),
      here: [...document.querySelectorAll('.list-tab[aria-current="page"]')].map((t) => t.textContent.replace(/ \\d+ (listed|found)$/, '')).join('|'),
      heading: document.querySelector('.reviewed h2')?.textContent ?? null, count: document.querySelector('.count')?.textContent ?? '', also: document.querySelector('.also-line')?.textContent ?? '',
      rows: document.querySelectorAll('.all-courses .course-rules tbody tr:not(.empty-row), .reviewed .course-rules tbody tr:not(.university-row)').length, y: Math.round(window.scrollY), focus: document.activeElement?.dataset?.key ?? document.activeElement?.id ?? null,
      over: document.documentElement.scrollWidth - innerWidth, loads: window.__sameDocument ?? 0,
    };
  })())`).then(JSON.parse);
  await s.setViewport({ width: 1400, height: 900 });
  await s.open(new URL('courses.html?view=all', baseUrl).href, '.all-courses table.course-rules');
  const first = await read();
  if (first.tabs.join('|') !== NAMES.join('|') || first.here !== NAMES[0] || first.title !== 'ND CSE courses — CSE Graduate Course Rules') throw new Error('the first page: its tabs, its title: ' + JSON.stringify(first));
  if (first.counts.some((n) => !(n > 0)) || !first.count.startsWith(`${first.counts[0]} of ${first.counts[0]} `)) throw new Error('each tab gives its list\'s number of courses: ' + JSON.stringify(first));

  // To the second list by its tab: another address, no second load of the rules, the
  // tabs where they were, and the browser's Back.
  await s.evalJs(`window.__sameDocument = 1; document.querySelector('[data-key="list.non-cse"]').click()`);
  await s.settle(400);
  const second = await read();
  if (second.path !== 'courses-non-cse.html' || second.loads !== 1 || second.here !== NAMES[1] || second.title !== 'ND non-CSE courses — CSE Graduate Course Rules' || second.y !== first.y || second.focus !== 'list.here') throw new Error('a tab goes to its list\'s own address in place: ' + JSON.stringify(second));
  if (second.heading !== 'These are the courses the DGS has reviewed' || second.rows !== second.counts[1] || second.count !== `${second.rows} of ${second.rows} courses shown.`) throw new Error('the second list: what it is, every course, the count: ' + JSON.stringify(second));
  await checkSheetLink(s, 'the non-CSE courses');
  const ids = JSON.parse(await s.evalJs(`JSON.stringify([...document.querySelectorAll('.reviewed .course-id')].map((t) => t.firstChild.textContent))`));
  if (ids.some((id) => /^CSE /.test(id))) throw new Error('no CSE course on the second list: ' + ids.join(', '));

  await s.evalJs(`document.querySelector('[data-key="list.non-nd"]').click()`);
  await s.settle(400);
  const third = await read();
  if (third.path !== 'courses-non-nd.html' || third.here !== NAMES[2] || third.heading !== second.heading || third.rows !== third.counts[2] || !/^\d+ courses from \d+ universities\.$/.test(third.count)) throw new Error('the third list: ' + JSON.stringify(third));
  await checkSheetLink(s, 'the non-ND courses');
  const universities = JSON.parse(await s.evalJs(`JSON.stringify([...document.querySelectorAll('.university')].map((u) => ({ id: u.id, open: u.open, name: u.querySelector('.university-name').textContent })))`));
  if (universities.length < 2 || universities.some((u) => u.open) || !third.count.includes(`from ${universities.length} universities`)) throw new Error('every university on a line of its own, closed: ' + JSON.stringify(universities.slice(0, 3)));
  await s.evalJs(`window.scrollTo(0, 0)`);
  await s.shot('courses-non-nd');
  await s.evalJs(`document.querySelector('[data-key="universities.open"]').click()`);
  await s.settle(150);
  const opened = JSON.parse(await s.evalJs(`JSON.stringify({ all: [...document.querySelectorAll('.university')].every((u) => u.open), says: document.querySelector('[data-key="universities.open"]').textContent })`));
  if (!opened.all || opened.says !== 'Close all') throw new Error('“Open all” opens every university: ' + JSON.stringify(opened));
  await s.evalJs(`document.querySelector('[data-key="universities.open"]').click()`);

  // A search is one search over the three: the tabs say what each list has, the line
  // under the count leads there, and the words go along. The word: a university's.
  const word = await s.evalJs(`(() => { const words = [...document.querySelectorAll('.university')].map((u) => u.querySelector('.university-name').textContent.split(' ')).flat().filter((w) => /^[A-Za-z]{6,}$/.test(w) && !/^univers/i.test(w)); return words[0]; })()`);
  await s.evalJs(`(() => { const b = document.getElementById('bar-search'); b.focus(); b.value = ${JSON.stringify(word)}; b.dispatchEvent(new Event('input', { bubbles: true })); })()`);
  await s.settle(600);
  const searched = await read();
  const table = JSON.parse(await s.evalJs(`JSON.stringify({ heads: document.querySelectorAll('.reviewed thead').length, names: [...document.querySelectorAll('.university-row .university-name')].map((n) => n.textContent), folded: document.querySelectorAll('.university').length, openAll: document.querySelector('[data-key="universities.open"]').getClientRects().length })`));
  if (searched.rows === 0 || searched.rows !== searched.counts[2] || searched.search !== `?q=${encodeURIComponent(word)}&view=all` || !/^\d+ of \d+ courses shown, from /.test(searched.count) || table.heads !== 1 || !table.names.some((n) => n.includes(word)) || table.folded !== 0 || table.openAll !== 0) throw new Error('what a search finds is one table, each university before its courses: ' + JSON.stringify({ searched, table }));
  await s.evalJs(`document.querySelector('[data-key="filter.clear.here"]').click()`);
  await s.settle(400);
  const cleared = await read();
  if (cleared.search !== '?view=all' || cleared.rows !== cleared.counts[2] || cleared.focus !== 'bar.search' || (await s.evalJs(`[...document.querySelectorAll('.university')].some((u) => u.open)`))) throw new Error('“Clear search” brings the closed list back: ' + JSON.stringify(cleared));
  // A course of the second list, looked for on the first.
  await s.open(new URL('courses.html?view=all', baseUrl).href, '.all-courses table.course-rules');
  await s.evalJs(`(() => { const b = document.getElementById('bar-search'); b.value = ${JSON.stringify(ids[0])}; b.dispatchEvent(new Event('input', { bubbles: true })); })()`);
  await s.settle(150);
  const typed = await read();
  if (typed.counts.join() !== '0,1,0' || !typed.count.includes(' courses shown.')) throw new Error('the tabs answer while the search is typed: ' + JSON.stringify(typed));
  await s.evalJs(`document.querySelector('[data-key="bar.find"]').click()`);
  await s.settle(400);
  const missed = await read();
  const box = JSON.parse(await s.evalJs(`JSON.stringify({ says: document.querySelector('.empty-row')?.textContent ?? null, lineSeen: !document.querySelector('.also-line').classList.contains('visually-hidden') })`));
  if (missed.rows !== 0 || box.says !== `No CSE course matches “${ids[0]}”. Found on another list: 1 in ND non-CSE courses.` || missed.also !== 'Found on another list: 1 in ND non-CSE courses.' || box.lineSeen) throw new Error('a search that finds nothing here says where the course is: ' + JSON.stringify({ missed, box }));
  await s.evalJs(`document.querySelector('[data-key="also.non-cse"]').click()`);
  await s.settle(400);
  const there = await read();
  if (there.path !== 'courses-non-cse.html' || there.search !== `?q=${ids[0].replace(' ', '+')}&view=all` || there.rows !== 1 || there.focus !== 'list') throw new Error('the link leads to the course, with the search: ' + JSON.stringify(there));
  // Back with a search: the first page opens at its list, not at the qualifier cards above it.
  await s.evalJs(`document.querySelector('[data-key="list.cse"]').click()`);
  await s.settle(400);
  const again = await read();
  if (again.path !== 'courses.html' || again.hash !== '#all-courses' || again.focus !== 'all-courses' || again.y < 500) throw new Error('with a search the first tab goes to the list: ' + JSON.stringify(again));
  await s.evalJs(`history.back()`);
  await s.settle(500);
  const back = await read();
  if (back.path !== 'courses-non-cse.html' || back.here !== NAMES[1] || back.rows !== 1) throw new Error('Back returns to the list before: ' + JSON.stringify(back));

  // Addresses that were sent: a course of the second list, a university of the third,
  // and a course's old address on the first page, from before it had a page of its own.
  await s.open(new URL(`courses-non-cse.html?view=all#${ids[0].replace(' ', '-')}`, baseUrl).href, '.reviewed table.course-rules');
  await s.settle(200);
  if (!(await s.evalJs(`document.getElementById('${ids[0].replace(' ', '-')}').classList.contains('deep-linked')`))) throw new Error('a course\'s address must mark its row');
  const last = universities.at(-1);
  await s.open(new URL(`courses-non-nd.html?view=all#${encodeURIComponent(last.id)}`, baseUrl).href, '.universities');
  await s.settle(200);
  const sent = JSON.parse(await s.evalJs(`JSON.stringify((() => { const u = document.getElementById(${JSON.stringify(last.id)}); return { open: u.open, top: Math.round(u.getBoundingClientRect().top), h: innerHeight }; })())`));
  if (!sent.open || sent.top > sent.h) throw new Error('a university\'s address opens it and goes there: ' + JSON.stringify(sent));
  await s.evalJs(`location.href = ${JSON.stringify(new URL(`courses.html?view=all&moved=1#${ids[0].replace(' ', '-')}`, baseUrl).href)}`);
  await s.waitFor(`location.pathname.endsWith('/courses-non-cse.html') && document.querySelector('.reviewed table.course-rules')`, 30000);
  // Nothing of the sheet's working columns: read from the page as a visitor gets it.
  await s.open(new URL('courses-non-nd.html?view=all', baseUrl).href, '.universities');
  const heads = await s.evalJs(`[...new Set([...document.querySelectorAll('.university thead tr:not(.paper-name)')].map((r) => [...r.cells].map((c) => c.firstChild.textContent).join('|')))].join(' // ')`);
  if (heads !== 'Course|Title|MSCSE|Ph.D.|Core knowledge') throw new Error('what the page shows of another university\'s course: ' + heads);
  // On paper every university is open, and the open list is named.
  await s.evalJs(`window.dispatchEvent(new Event('beforeprint'))`);
  await s.setViewport({ width: 717, height: 1200, settleMs: 200 });
  await s.send('Emulation.setEmulatedMedia', { media: 'print' });
  await s.settle(200);
  const paper = JSON.parse(await s.evalJs(`JSON.stringify({ open: [...document.querySelectorAll('.university')].every((u) => u.open), name: [...document.querySelectorAll('.list-tab')].filter((t) => t.getClientRects().length > 0).map((t) => t.innerText.trim()).join('|'), over: Math.max(...[...document.querySelectorAll('.university table')].map((t) => t.scrollWidth - document.documentElement.clientWidth)) })`));
  await s.send('Emulation.setEmulatedMedia', { media: '' });
  await s.evalJs(`window.dispatchEvent(new Event('afterprint'))`);
  await s.setViewport({ width: 1400, height: 1900, settleMs: 200 });
  if (!paper.open || paper.name !== 'Non-ND courses' || paper.over > 0 || (await s.evalJs(`[...document.querySelectorAll('.university')].some((u) => u.open)`))) throw new Error('the third list on paper: ' + JSON.stringify(paper));
  // What nobody needs to review: another department's course below 60000 never counts.
  for (const file of ['courses.html', 'courses-non-cse.html'])
    for (const [view, end] of [['all', 'either degree (CSE §3.2, §4.2).'], ['mscse', 'the MSCSE (CSE §3.2).'], ['phd', 'the Ph.D. (CSE §4.2).']]) {
      await s.open(new URL(`${file}?q=MATH+40999&view=${view}`, baseUrl).href, '.list-tab');
      await s.settle(200);
      const says = await s.evalJs(`document.querySelector('.empty-row, .nothing-found')?.textContent ?? ''`);
      if (!says.endsWith(`A course from outside CSE below the 60000 level earns no credit toward ${end}`)) throw new Error(`${file}, ${view}: a course that can never count must not read as one that waits for a review: ` + says);
    }

  // Pressed with the mouse right after typing in the list's own box: leaving the box
  // redrew the link between press and release, and the press was lost. And the degree
  // goes along to the other lists and back.
  await s.open(new URL('courses.html?view=phd', baseUrl).href, '.all-courses table.course-rules');
  await s.evalJs(`document.querySelector('[data-key="view.mscse"]').click()`);
  await s.evalJs(`document.querySelector('[data-key="filter.search"]').focus()`);
  for (const ch of 'algorithms') await s.send('Input.dispatchKeyEvent', { type: 'char', text: ch, key: ch, unmodifiedText: ch });
  await s.settle(600);
  await clickAt(s, '[data-key="also.non-nd"]');
  await s.settle(500);
  const pressed = await read();
  if (pressed.path !== 'courses-non-nd.html' || pressed.search !== '?q=algorithms&view=mscse' || pressed.rows === 0) throw new Error('one press on “Also found” after typing opens that list, with the search and the degree chosen: ' + JSON.stringify(pressed));
  await s.evalJs(`document.querySelector('[data-key="list.cse"]').click()`);
  await s.settle(400);
  if ((await s.evalJs(`document.querySelector('[data-key="view.here"]').textContent`)) !== 'MSCSE') throw new Error('the way back keeps the degree');
  // The address bar's address of a searched list opens at the list.
  await s.open(new URL('courses.html?view=all&q=60641', baseUrl).href, '.all-courses table.course-rules');
  await s.settle(300);
  const barAddress = await read();
  if (barAddress.rows !== 1 || barAddress.y < 500) throw new Error('a searched list opens at the list: ' + JSON.stringify(barAddress));

  console.log(`  three pages of course rules: ${first.counts.join(' + ')} courses; a tab changes the list in place, at its own address, and Back returns; "${word}" and ${ids[0]} are found from any of them; ${universities.length} universities`);
}

/** Every answer is one style, a round mark and its words without a box (DGS 2026-12-23:
 * "Let no follow the style of yes"; the approvals with the amber question mark), and the
 * core-knowledge column answers in it too: Yes and the area, No, or — another university's
 * course the DGS has not ruled on — not yet decided, with the reason under it. */
async function checkAnswerMarks(s, baseUrl) {
  // What each answer is by day: its class, the words' colour, the mark's, and the mark's drawing.
  const AMBER = ['rgb(142, 81, 8)', 'rgb(187, 116, 16)', 'M6.9 7.2'];
  const ANSWERS = {
    Yes: ['yes', 'rgb(16, 105, 63)', 'rgb(16, 105, 63)', 'M4.8 10.6'],
    No: ['no', 'rgb(168, 30, 20)', 'rgb(168, 30, 20)', 'M6 6l8 8'],
    'Not yet decided': ['undecided', ...AMBER],
    'With DGS approval': ['approval', ...AMBER],
    'With ADGS approval': ['approval', ...AMBER],
  };
  const SHAPE = 'rgba(0, 0, 0, 0) | 600 | 15px | 15px | 50%';
  // Only the answers' own cells (data-short): the DGS-reviewed column's "Confirmed" shares a class.
  const read = async (page, ready, width) => {
    await s.setViewport({ width, height: 900, mobile: width < 600 });
    await s.open(new URL(`${page}?view=all`, baseUrl).href, ready);
    await s.evalJs(`document.querySelector('[data-key="universities.open"]')?.click()`);
    await s.settle(300);
    return JSON.parse(
      await s.evalJs(`JSON.stringify((() => {
        const text = (e) => e.textContent.replace(/\\s+/g, ' ').trim();
        const PILL = '.pill.yes, .pill.no, .pill.undecided, .pill.approval';
        const looks = {};
        for (const cell of document.querySelectorAll('.course-rules tbody td[data-short]')) for (const p of cell.querySelectorAll(PILL)) {
          const [box, mark] = [getComputedStyle(p), getComputedStyle(p, '::before')];
          const drawing = ['M4.8 10.6', 'M6 6l8 8', 'M6.9 7.2'].find((d) => mark.backgroundImage.includes(d)) ?? 'no drawing';
          (looks[text(p)] ??= new Set()).add([p.classList[1], box.color, mark.backgroundColor, drawing, box.backgroundColor, box.fontWeight, mark.width, mark.height, mark.borderTopLeftRadius].join(' | '));
        }
        const core = [...document.querySelectorAll('.course-rules tbody td[data-short="Core"]')].map((td) => (td.firstElementChild?.matches(PILL) && getComputedStyle(td).display !== 'none' ? '' : 'no mark: ') + text(td));
        // The card a pointer opens on a course of the qualifier's lists.
        document.querySelector('.overview:not(.schedule-overview) a.ov-item')?.dispatchEvent(new Event('mouseenter'));
        const row = [...document.querySelectorAll('#course-pop .pop-row')].find((r) => /^Core knowledge/.test(text(r)));
        const card = row && (row.querySelector('.pop-value')?.querySelector(PILL) ? '' : 'no mark: ') + text(row.querySelector('.pop-value') ?? row);
        const key = text(document.querySelector('.legend-key'));
        return { looks: Object.fromEntries(Object.entries(looks).map(([k, v]) => [k, [...v]])), core, card, key };
      })())`),
    );
  };
  const seen = [];
  for (const [page, ready, core, answers] of [
    ['courses.html', '.all-courses table.course-rules', /^(Yes \S.*|No)$/, ['Yes', 'No', 'With DGS approval', 'With ADGS approval']],
    ['courses-non-cse.html', '.reviewed table.course-rules', /^(Yes \S.*|No)$/, []],
    ['courses-non-nd.html', '.universities', /^(Yes \S.*|No|Not yet decided ?The DGS needs more information from students\.)$/, ['Yes', 'No', 'With ADGS approval']],
  ]) {
    for (const width of [1400, 390]) {
      const { looks, core: cells, card, key } = await read(page, ready, width);
      const where = `${page} at ${width} px`;
      // What the credits over the nine count toward stands in the key of Notre Dame's
      // courses only: another university's do not transfer beyond it (DGS 2026-12-23).
      const beyond = /all courses from outside CSE share it; beyond [a-z]+, they count only toward the Ph\.D\.’s \d+ credits\.$/.test(key);
      if (beyond !== (page === 'courses-non-cse.html') || (!beyond && /beyond/.test(key))) throw new Error(`${where}: the key says what credits over the cap count toward, on ND non-CSE courses alone: ` + key);
      for (const a of answers) if (!looks[a]) throw new Error(`${where}: no “${a}” on the list`);
      for (const [a, found] of Object.entries(looks)) if (found.join() !== `${ANSWERS[a]?.join(' | ')} | ${SHAPE}`) throw new Error(`${where}: “${a}” is a round mark and the words, like the other answers: ` + JSON.stringify(found));
      const odd = cells.filter((c) => !core.test(c));
      if (odd.length > 0) throw new Error(`${where}: the core-knowledge column answers yes and the area, no, or not yet decided, each with its mark: ` + JSON.stringify(odd.slice(0, 5)));
      if (page === 'courses.html' && !/^(Yes \S.*|No)$/.test(card ?? '')) throw new Error(`${where}: the course card answers core knowledge as the table does: ` + JSON.stringify(card));
      if (width === 1400) seen.push(`${page} ${cells.filter((c) => c.startsWith('Yes')).length} yes, ${cells.filter((c) => c === 'No').length} no, ${cells.filter((c) => c.startsWith('Not')).length} undecided`);
    }
  }
  // “Not yet decided” may take a second line: on one it was cut off just above the phone layout (2026-12-23).
  for (const width of [861, 1024]) {
    await s.setViewport({ width, height: 900 });
    await s.open(new URL('courses-non-nd.html?view=all', baseUrl).href, '.universities');
    await s.evalJs(`document.querySelector('[data-key="universities.open"]')?.click()`);
    await s.settle(300);
    const out = JSON.parse(await s.evalJs(`JSON.stringify([...document.querySelectorAll('.course-rules tbody td .pill')].filter((p) => p.getBoundingClientRect().right > p.closest('td').getBoundingClientRect().right - 2).map((p) => p.textContent))`));
    if (out.length > 0) throw new Error(`courses-non-nd.html at ${width} px: an answer runs out of its column: ` + JSON.stringify([...new Set(out)]));
  }
  await s.setViewport({ width: 1400, height: 900 });
  console.log(`  answers: Yes, No, the approvals and “Not yet decided” in one style, on a phone and in the course card too; core knowledge — ${seen.join('; ')}`);
}

/** A list lets the one before go (DGS 2026-12-22; as red-team RT-166 for the
 * self-check's renders): its listeners on the window held its ten thousand
 * elements, one list more at every change of tab. Chrome's own counters. */
async function checkListsLetGo(s, baseUrl) {
  if (process.env.E2E_BROWSER && process.env.E2E_BROWSER !== 'chrome' && process.env.E2E_BROWSER !== 'opera') return;
  await s.open(new URL('courses.html?view=all', baseUrl).href, '.all-courses table.course-rules');
  const round = async () => {
    for (const list of ['non-cse', 'non-nd', 'cse']) {
      await s.evalJs(`document.querySelector('[data-key="list.${list}"]').click()`);
      await s.settle(300);
    }
  };
  const counters = async () => {
    await s.send('HeapProfiler.collectGarbage');
    return s.send('Memory.getDOMCounters');
  };
  await round(); // whatever a first visit to each list sets up once
  const before = await counters();
  for (let i = 0; i < 4; i++) await round();
  const after = await counters();
  const grew = { nodes: after.nodes - before.nodes, listeners: after.jsEventListeners - before.jsEventListeners };
  if (grew.nodes > 6000 || grew.listeners > 200) throw new Error('twelve changes of list must not keep the lists before alive: ' + JSON.stringify({ before, after, grew }));
  console.log(`  twelve changes of list: ${grew.nodes >= 0 ? '+' : ''}${grew.nodes} nodes, ${grew.listeners >= 0 ? '+' : ''}${grew.listeners} listeners after garbage collection`);
}

/** The University's mark on the band (DGS 2026-12-22), by the University's own
 * rules (onmessage.nd.edu, “Header and Favicon Requirements”): 200 px wide with a
 * shield's width (38 px) clear to the left, above and below, from 768 px; under
 * that its wordmark, centred in the first 50 px of the page and never nearer than
 * 5 % to an edge; a link to the University. On paper its name is text. */
async function checkMark(s, page) {
  const seen = [];
  for (const width of [1440, 961, 960, 768, 767, 390, 320]) {
    await s.setViewport({ width, height: 900, mobile: width < 600, settleMs: 250 });
    const m = JSON.parse(await s.evalJs(`(async () => {
      window.scrollTo(0, 0);
      const mark = document.querySelector('.masthead-band .nd-mark');
      const r = mark.getBoundingClientRect();
      const cs = getComputedStyle(mark);
      const url = cs.backgroundImage.match(/url\\(["']?([^"')]+)["']?\\)/)?.[1] ?? '';
      const got = await fetch(url);
      const drawn = await new Promise((res) => { const i = new Image(); i.onload = () => res(i.naturalWidth > 0); i.onerror = () => res(false); i.src = url; });
      // The words nearest under it: the tabs' where they have a line of their own, else the title's.
      const words = [...document.querySelectorAll('.site-nav a, .masthead h1')].map((e) => { const g = document.createRange(); g.selectNodeContents(e); return g.getBoundingClientRect(); }).filter((w) => w.top >= r.bottom);
      // How many lines the department's name takes beside it: three in Safari's engine and Firefox (2026-12-22).
      const dept = document.createRange(); dept.selectNodeContents(document.querySelector('.masthead-band .eyebrow-dept'));
      const lines = new Set([...dept.getClientRects()].map((q) => Math.round(q.top))).size;
      return JSON.stringify({ lines, file: url.split('/').pop().replace(/-[\\w-]{8}\\.svg$/, ''), served: got.ok && (got.headers.get('content-type') ?? '').startsWith('image/svg+xml'), drawn, size: cs.backgroundSize, box: [r.left, r.top, r.width, r.height].map(Math.round), gold: parseFloat(getComputedStyle(document.querySelector('.masthead-band')).borderTopWidth), under: Math.round(Math.min(...words.map((w) => w.top)) - r.bottom), href: mark.getAttribute('href'), target: mark.target, name: mark.textContent });
    })()`));
    const [left, top, w, h] = m.box;
    const bar = left + w / 2;
    const ok = width >= 768 ? m.file === 'nd-mark-white' && w === 200 && h === 47 && left >= 38 && top - m.gold >= 38 && m.under >= 38 && m.lines <= (width === 1440 ? 1 : 2) : m.file === 'nd-wordmark-white' && top === m.gold && h === 50 && Math.abs(bar - width / 2) <= 8 && Math.abs(parseFloat(m.size) - Math.min(301, 0.9 * width)) <= 1;
    if (!ok || !m.served || !m.drawn || m.href !== 'https://www.nd.edu/' || m.target !== '_blank' || m.name !== 'University of Notre Dame') throw new Error(`the University's mark at ${width} px (${page}): ` + JSON.stringify(m));
    seen.push(`${width}: ${m.file} ${w}×${h}, ${m.under} px clear below`);
  }
  await s.setViewport({ width: 717, height: 1200, settleMs: 200 });
  await s.send('Emulation.setEmulatedMedia', { media: 'print' });
  await s.settle(200);
  const paper = JSON.parse(await s.evalJs(`JSON.stringify((() => { const mark = document.querySelector('.masthead-band .nd-mark'); const n = mark.querySelector('.nd-mark-name').getBoundingClientRect(); const d = document.querySelector('.masthead-band .eyebrow-dept').getBoundingClientRect(); return { picture: getComputedStyle(mark).backgroundImage, name: [Math.round(n.width), Math.round(n.height)], overTheDepartment: n.bottom <= d.top + 1 }; })())`));
  await s.send('Emulation.setEmulatedMedia', { media: '' });
  await s.setViewport({ width: 1400, height: 1900, settleMs: 200 });
  if (paper.picture !== 'none' || paper.name[0] < 100 || paper.name[1] < 8 || !paper.overTheDepartment) throw new Error("on paper the University's name must be text, not a white picture: " + JSON.stringify(paper));
  console.log(`  the University's mark (${page}): ${seen.join('; ')}; text on paper`);
}

/** The floating boxes dock on the report column, edge to edge with it (DGS
 * 2026-12-22, D9): a 440 px box over a wider column left slivers of the rows
 * beneath showing at its side. */
async function checkDockedBoxes(s) {
  const m = JSON.parse(await s.evalJs(`JSON.stringify((() => {
    const c = document.querySelector('.audit-col').getBoundingClientRect();
    return { width: window.innerWidth, column: [c.left, c.right], boxes: [...document.querySelectorAll('.attention.floating, .warnings.floating')].map((b) => { const r = b.getBoundingClientRect(); return [r.left, r.right]; }) };
  })())`));
  if (m.boxes.length === 0 || m.boxes.some(([l, r]) => Math.abs(l - m.column[0]) > 1.5 || Math.abs(r - m.column[1]) > 1.5)) throw new Error('the floating boxes must dock on the report column: ' + JSON.stringify(m));
  console.log(`  ${m.boxes.length} floating box(es) as wide as the report column (${Math.round(m.column[1] - m.column[0])} px)`);
}

/** On a phone and a tablet the two floating boxes never cover one another: with
 * the score on screen its bar is away and Next steps moves down to the window's
 * edge — the warnings must move with it, or its heading and Hide button lie
 * under Next steps (design review 2026-12-22). Open and folded, at the top of
 * the page and further down; each Hide button is what a tap on it reaches. */
async function checkBoxesApartOnPhone(s) {
  const seen = [];
  for (const [width, height] of [[390, 844], [820, 1180]]) {
    await s.setViewport({ width, height, mobile: width < 600, settleMs: 300 });
    for (const place of ['top', 'inputs']) {
      await s.evalJs(place === 'top' ? `window.scrollTo(0, 0)` : `document.getElementById('coursework').scrollIntoView()`);
      await s.settle(350);
      for (const state of ['open', 'folded']) {
        const m = JSON.parse(await s.evalJs(`(async () => {
          const boxes = ['.attention.floating', '.warnings.floating'].map((q) => document.querySelector(q));
          for (const b of boxes) if (b.classList.contains('folded') !== ${state === 'folded'}) b.querySelector('.attention-toggle, .warnings-toggle').click();
          await new Promise((r) => setTimeout(r, 200));
          const now = ['.attention.floating', '.warnings.floating'].map((q) => document.querySelector(q));
          const reach = now.map((b) => { const t = b.querySelector('.attention-toggle, .warnings-toggle'); const r = t.getBoundingClientRect(); return document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2) === t; });
          const [a, w] = now.map((b) => b.getBoundingClientRect());
          return JSON.stringify({ score: document.documentElement.classList.contains('score-visible'), steps: [Math.round(a.top), Math.round(a.bottom)], warnings: [Math.round(w.top), Math.round(w.bottom)], reach });
        })()`));
        if (m.steps[1] > m.warnings[0] + 1 || m.reach.includes(false)) throw new Error(`at ${width} px, ${place} of the page, ${state}: Next steps and the warnings must not cover one another: ` + JSON.stringify(m));
        seen.push(`${width} ${place} ${state}${m.score ? ' (score on screen)' : ''}`);
      }
    }
  }
  if (!seen.some((t) => t.includes('score on screen'))) throw new Error('expected the score on screen at the top of a phone: ' + seen.join('; '));
  await s.evalJs(`document.querySelectorAll('.attention.floating.folded .attention-toggle, .warnings.floating.folded .warnings-toggle').forEach((t) => t.click())`);
  await s.setViewport({ width: 1400, height: 1900 });
  await s.evalJs(`window.scrollTo(0, 0)`);
  await s.settle(300);
  console.log(`  the two floating boxes stay apart and their buttons in reach: ${seen.length} states at 390 and 820 px`);
}

/** "Relevant Policies" opens where it was pressed (design review 2026-12-22): on
 * every card, on a desk, a tablet and a phone, the point that opened it still
 * lies on it, at the card's right edge, so a second press there closes it. */
async function checkPoliciesStayPut(s) {
  let folds = 0;
  for (const width of [1400, 1000, 390]) {
    await s.setViewport(width < 600 ? { width, height: 844, mobile: true, settleMs: 250 } : { width, height: 1900, settleMs: 250 });
    const m = JSON.parse(await s.evalJs(`JSON.stringify((() => {
      const moved = [];
      const fold = document.querySelector('#report details.allowance-fold'); // its rows are measured open: Firefox does not lay a closed fold out
      if (fold) fold.open = true;
      const all = [...document.querySelectorAll('#report .req > .req-more, #report .req > .req-why')]; // the one at the right, “Why?” at the left
      for (const more of all) {
        const line = more.querySelector('summary');
        more.open = false;
        const a = line.getBoundingClientRect();
        more.open = true;
        const b = line.getBoundingClientRect();
        more.open = false;
        const [x, y] = [a.left + a.width / 2, a.top + a.height / 2];
        if (x < b.left || x > b.right || y < b.top || y > b.bottom || (more.classList.contains('req-why') ? Math.abs(a.left - b.left) : Math.abs(a.right - b.right)) > 1) moved.push(more.closest('.req').id + ' ' + more.className);
      }
      if (fold) fold.open = false;
      return { folds: all.length, moved };
    })())`));
    if (m.folds < 10 || m.moved.length > 0) throw new Error(`at ${width} px "Relevant Policies" and “Why?” must open where they were pressed: ` + JSON.stringify(m));
    folds = m.folds;
  }
  await s.setViewport({ width: 1400, height: 1900 });
  console.log(`  "Relevant Policies" and “Why?” stay under the pointer when they open: ${folds} folds at 1400, 1000 and 390 px`);
}

async function checkCardStripes(s, need) {
  const m = JSON.parse(await s.evalJs(`JSON.stringify((() => {
    const probe = document.createElement('div');
    document.body.append(probe);
    const token = (t) => { probe.style.color = 'var(' + t + ')'; return getComputedStyle(probe).color; };
    const want = { bad: token('--bad'), due: token('--due-mark'), line: token('--control-line'), met: token('--ok'), progress: token('--warn-mark'), waiting: token('--info') };
    probe.remove();
    const cards = [...document.querySelectorAll('#report .req')].flatMap((req) => {
      const pill = req.querySelector('.req-head .pill');
      if (!pill) return [];
      const has = (c) => pill.classList.contains(c);
      const unmet = req.classList.contains('s-unmet');
      const kind = unmet && has('s-overdue') ? 'bad' : has('s-duesoon') ? 'due' : has('s-notmet') ? 'line' : has('s-met') ? 'met' : has('s-needs_dgs_review') ? 'waiting' : has('s-in_progress') || has('s-unmet') ? 'progress' : null;
      const mark = getComputedStyle(req, '::before');
      return kind ? [{ id: req.id, kind, ok: mark.content !== 'none' && mark.borderTopColor === want[kind] }] : [];
    });
    return { cards, wrong: cards.filter((c) => !c.ok) };
  })())`));
  const missing = need.filter((k) => !m.cards.some((c) => c.kind === k));
  if (missing.length > 0) throw new Error(`expected ${missing.join(' and ')} cards here: ` + JSON.stringify(m.cards));
  if (m.wrong.length > 0) throw new Error('a row\'s status mark does not follow its pill: ' + JSON.stringify(m.wrong));
  const n = (k) => m.cards.filter((c) => c.kind === k).length;
  console.log(`  status marks follow the pill: ${n('met')} met, ${n('progress')} in progress, ${n('waiting')} waiting, ${n('due')} due soon, ${n('line')} not met, ${n('bad')} overdue`);
}

/** “Not met” is in red wherever it is a status (DGS 2026-12-25: “Use red font for
 * ‘Not Met’”): on a card, a part of one, the optional MSCSE's row and the Next steps
 * list; the deadline's words beside it keep their own colour, and no other status is
 * red but Overdue. `least`: how many the page must show; `due`, `overdue`: whether one
 * near its deadline and an overdue one are (or are not) among them. */
async function checkNotMetRed(s, where, { least, due, overdue }) {
  const m = JSON.parse(await s.evalJs(`JSON.stringify((() => {
    const probe = document.createElement('div');
    document.body.append(probe);
    probe.style.color = 'var(--bad)';
    const red = getComputedStyle(probe).color;
    probe.remove();
    return [...document.querySelectorAll('.pill')].map((p) => {
      const word = p.querySelector('.not-met');
      return { text: p.textContent, pill: getComputedStyle(p).color === red, word: word === null ? null : { text: word.textContent, red: getComputedStyle(word).color === red } };
    });
  })())`));
  const notMet = m.filter((p) => /^Not met\b/.test(p.text));
  const wrong = m.filter((p) => (/^Not met( · due (this|next) semester)?$/.test(p.text) ? p.pill || p.word?.text !== 'Not met' || !p.word.red : p.word !== null || p.pill !== (p.text === 'Overdue')));
  if (wrong.length > 0) throw new Error(`${where}: “Not met” is red, its words alone, and no other status but Overdue: ` + JSON.stringify(wrong.slice(0, 5)));
  const near = notMet.filter((p) => / · due /.test(p.text)).length;
  const late = m.filter((p) => p.text === 'Overdue').length;
  if (notMet.length < least || (due && near === 0) || (overdue !== undefined && overdue !== late > 0)) throw new Error(`${where}: expected other statuses to read “Not met” in red: ` + JSON.stringify(m.map((p) => p.text)));
  console.log(`  “Not met” in red (${where}): ${notMet.length}, ${near} of them near a deadline; ${late} overdue`);
}

/** “Not met · due this semester” (or next): a first-year Ph.D. student with nothing but
 * finished courses, in the academic year the page is in — the research seminar is due by
 * its spring, and nothing under way counts toward it. */
async function checkNotMetNearDeadline(s, baseUrl) {
  await s.evalJs(`localStorage.clear()`);
  await s.open(baseUrl);
  const [, season, year] = /^(Spring|Summer|Fall) ([0-9]{4})$/.exec(await s.evalJs(`document.querySelector('.masthead .semester-line strong').textContent`)) ?? [];
  if (!season) throw new Error('the page must name its semester beside the title');
  const entry = { season: 'fall', year: Number(year) - (season === 'Fall' ? 0 : 1) };
  const done = (courseId) => ({ courseId, credits: 3, term: { season: 'fall', year: entry.year - 1 }, grade: 'A', origin: 'nd' });
  await loadExampleRecord(s, 'phd', { schemaVersion: 1, program: 'phd', entryTerm: entry, bachelorsAwarded: { season: 'spring', year: entry.year }, priorMs: 'none', background: { bachelors: 'elsewhere', graduate: 'none' }, milestones: {}, attestations: {}, courses: ['CSE 60641', 'CSE 60770', 'CSE 60535'].map(done) });
  await checkNotMetRed(s, `a first year, ${season} ${year}`, { least: 3, due: true });
  await s.evalJs(`localStorage.clear()`);
  await s.open(baseUrl);
}

// E2E: printing from a desk-width window (cross-browser review, 2026-10-10).
// Chrome — so Edge and Opera too — lays a printout out at the paper's width,
// about 740 px on portrait Letter or A4, which is under the schedule cards'
// 861 px breakpoint. The cards' width listener then closed the "Offered this
// semester" card that beforeprint had just opened, and it printed as a bare
// heading. Emulating print media alone never narrows the page, so this check
// fires beforeprint, narrows the window as the paper does, and looks.
async function checkPrintAtPaperWidth(s, baseUrl) {
  await s.setViewport({ width: 1400, height: 1900 });
  await s.open(new URL('courses.html?view=all', baseUrl).href, '.all-courses table.course-rules');
  await checkContactWhilePrinting(s, 'courses.html');
  const opens = () => s.evalJs(`JSON.stringify([...document.querySelectorAll('.sched-details')].map((d) => d.open))`).then(JSON.parse);
  const before = await opens();
  await s.evalJs(`window.dispatchEvent(new Event('beforeprint'))`);
  await s.setViewport({ width: 740, height: 1900, settleMs: 250 });
  const during = await opens();
  await s.evalJs(`window.dispatchEvent(new Event('afterprint'))`);
  await s.setViewport({ width: 1400, height: 1900, settleMs: 250 });
  const after = await opens();
  if (before.length < 1) throw new Error('expected the schedule cards on courses.html');
  if (!during.every(Boolean)) throw new Error(`a schedule card closed while printing at paper width (${JSON.stringify({ before, during, after })})`);
  if (!after.every(Boolean)) throw new Error(`the schedule cards must be open again at desk width after printing (${JSON.stringify(after)})`);
  console.log(`  printing at paper width (740 px): ${during.length} schedule card(s) stay open, and open at 1400 px after`);

  // On paper the course list is a TABLE at every size (DGS 2026-10-10,
  // "Tables"): the phone cards are screen-only, where they printed 36 pages on
  // portrait paper. And the table fits the sheet: at A4 portrait's 717 px the
  // All courses table needed 870 px and its right-hand columns were cut off.
  // As a real print does it: beforeprint (which opens the schedules), then the
  // paper's width, then print media.
  await s.evalJs(`window.dispatchEvent(new Event('beforeprint'))`);
  await s.setViewport({ width: 717, height: 1900, settleMs: 250 });
  await s.send('Emulation.setEmulatedMedia', { media: 'print' });
  await s.settle(200);
  const paper = JSON.parse(await s.evalJs(`JSON.stringify((() => {
    const tables = [...document.querySelectorAll('table.course-rules')].map((t) => {
      const row = t.querySelector('tbody tr:not(.empty-row)');
      const r = t.getBoundingClientRect();
      return { schedule: t.classList.contains('schedule-table'), row: row ? getComputedStyle(row).display : null, head: getComputedStyle(t.querySelector('thead')).position, right: Math.round(r.right), scroll: t.parentElement.scrollWidth - t.parentElement.clientWidth };
    });
    const open = [...document.querySelectorAll('.sched-details')].map((d) => d.open);
    return { width: innerWidth, page: document.documentElement.scrollWidth, open, tables };
  })())`));
  await s.send('Emulation.setEmulatedMedia', { media: '' });
  await s.evalJs(`window.dispatchEvent(new Event('afterprint'))`);
  await s.setViewport({ width: 1400, height: 1900, settleMs: 250 });
  if (!paper.open.length || !paper.open.every(Boolean)) throw new Error('the schedules must be open while printing on portrait paper: ' + JSON.stringify(paper.open));
  const cards = paper.tables.filter((t) => t.row !== 'table-row' || t.head === 'absolute');
  if (paper.tables.length < 2 || cards.length > 0) throw new Error('on paper every course table must print as a table, not as cards: ' + JSON.stringify(paper));
  const cut = paper.tables.filter((t) => t.right > paper.width || t.scroll > 0);
  if (paper.page > paper.width || cut.length > 0) throw new Error(`the course tables must fit portrait paper (${paper.width} px) or their right-hand columns are cut off: ` + JSON.stringify(paper));
  console.log(`  printing on portrait paper (${paper.width} px): ${paper.tables.length} course tables print as tables and fit (widest ends at ${Math.max(...paper.tables.map((t) => t.right))} px)`);
}

// The contact card while printing, on either page (cross-browser review,
// 2026-10-10). It sits in the masthead from 900 px up and at the end of the
// page below. Chrome lays a printout out at the paper's width (~740 px on
// portrait paper) and fired the width listener mid-print: the card moved after
// pagination — printed on the last page, or leaving a blank last sheet. It now
// stays put until afterprint, then takes the place the window wants, and a
// print never drops keyboard focus from a link inside it.
async function checkContactWhilePrinting(s, page) {
  const where = () => s.evalJs(`(() => { const c = document.querySelector('.contact-card'); return !c ? 'none' : c.closest('.masthead') ? 'masthead' : 'end'; })()`);
  await s.setViewport({ width: 1400, height: 1900, settleMs: 200 });
  const before = await where();
  await s.evalJs(`window.dispatchEvent(new Event('beforeprint'))`);
  await s.setViewport({ width: 740, height: 1900, settleMs: 250 });
  const during = await where();
  // The band prints as dark text on the sheet (2026-12-22): a browser drops the
  // navy ground and prints white letters white. 4.5:1 on white, every word of it.
  await s.send('Emulation.setEmulatedMedia', { media: 'print' });
  const pale = JSON.parse(await s.evalJs(`JSON.stringify((() => {
    const lum = (rgb) => { const [r, g, b] = rgb.map((v) => { const c = v / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
    const out = new Set();
    const walker = document.createTreeWalker(document.querySelector('.masthead-band'), NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const e = n.parentElement;
      if (!n.nodeValue.trim() || e.getClientRects().length === 0) continue;
      const rgb = getComputedStyle(e).color.match(/[\\d.]+/g).slice(0, 3).map(Number);
      if (1.05 / (lum(rgb) + 0.05) < 4.5) out.add(n.nodeValue.trim().slice(0, 30) + ' rgb(' + rgb.join(',') + ')');
    }
    return [...out];
  })())`));
  await s.send('Emulation.setEmulatedMedia', { media: '' });
  if (pale.length > 0) throw new Error(`${page}: the band prints too pale to read on white paper: ${pale.join('; ')}`);
  await s.evalJs(`window.dispatchEvent(new Event('afterprint'))`);
  await s.settle(150);
  const afterNarrow = await where();
  await s.setViewport({ width: 1400, height: 1900, settleMs: 250 });
  const afterWide = await where();
  const steps = { before, during, afterNarrow, afterWide };
  if (before !== 'masthead' || during !== 'masthead' || afterNarrow !== 'end' || afterWide !== 'masthead') {
    throw new Error(`${page}: the contact card must stay put while printing and then follow the window: ${JSON.stringify(steps)}`);
  }
  const focus = await s.evalJs(`(() => {
    const a = document.querySelector('.contact-card a');
    if (!a) return 'no link';
    a.focus();
    window.dispatchEvent(new Event('beforeprint'));
    window.dispatchEvent(new Event('afterprint'));
    const kept = document.activeElement === a;
    a.blur();
    return kept ? 'kept' : 'lost to ' + (document.activeElement?.tagName ?? 'nothing');
  })()`);
  if (focus !== 'kept') throw new Error(`${page}: printing must leave keyboard focus on the contact card's link (${focus})`);
  console.log(`  ${page}: the contact card stays in the masthead while printing at paper width, goes to the end at 740 px after, back at 1400; focus kept; the band's words are dark on paper`);
}

// E2E: ?embed=1 — the course-rules page inside someone else's page
// (sites.nd.edu WordPress, DGS 2026-09-16). Four things have to hold: the
// chrome the host already supplies is gone, the flag survives the page's own
// URL rewriting, the height the page broadcasts tracks the content both up and
// down, and a parent origin that is not on the allowlist is told nothing.
async function driveCoursesEmbed(s, baseUrl) {
  await s.open(new URL('courses.html?embed=1&view=all', baseUrl).href, '.all-courses table.course-rules');
  const trimmed = JSON.parse(
    await s.evalJs(`JSON.stringify({
      eyebrow: !!document.querySelector('.masthead .eyebrow'),
      h1Hidden: document.querySelector('.masthead h1')?.classList.contains('visually-hidden') === true,
      h1Text: document.querySelector('.masthead h1')?.textContent,
      embedClass: document.documentElement.classList.contains('embed'),
      contactInMasthead: !!document.querySelector('.masthead .contact-card'),
      contactAtEnd: !!document.querySelector('main .contact-card'),
      exit: document.querySelector('.embed-exit')?.getAttribute('target'),
      exitHref: document.querySelector('.embed-exit')?.getAttribute('href'),
      selfCheckTarget: document.querySelector('.masthead .sub a[href="./index.html"]')?.getAttribute('target'),
      rulesDate: /last updated|updated after|effective/i.test(document.querySelector('.masthead .effective')?.textContent ?? ''),
      search: window.location.search,
    })`),
  );
  if (trimmed.eyebrow) throw new Error('embed mode still renders the ND eyebrow — the host page already has one');
  if (!trimmed.h1Hidden) throw new Error('embed mode should hide the <h1> visually, not keep it on screen');
  if (!trimmed.h1Text) throw new Error('embed mode dropped the <h1> entirely — screen readers still need it');
  if (!trimmed.embedClass) throw new Error('<html> did not get the `embed` class');
  if (trimmed.contactInMasthead || !trimmed.contactAtEnd) throw new Error('"Who to contact" should move from the masthead to the end of the page: ' + JSON.stringify(trimmed));
  if (trimmed.exit !== '_top') throw new Error('"Open the full page" must leave the frame (target="_top"), got ' + trimmed.exit);
  if (/embed=1/.test(trimmed.exitHref ?? '')) throw new Error('"Open the full page" still carries embed=1: ' + trimmed.exitHref);
  const coursesIntoFrame = JSON.parse(await s.evalJs(inFrameLinks));
  if (coursesIntoFrame.length > 0) throw new Error('embedded, a course-rules link would load another page inside the frame: ' + JSON.stringify(coursesIntoFrame));
  // The masthead's intro, its self-check link and the dated line are not rendered in embed mode since 2026-09-16 (DGS: no text at the top).
  if (trimmed.selfCheckTarget !== undefined) throw new Error('embed mode must not render the masthead intro: ' + JSON.stringify(trimmed));
  if (trimmed.rulesDate) throw new Error('embed mode must not render the dated line either (DGS 2026-09-16: no text at the top)');
  // The qualifier cards in the frame (DGS 2026-11-08: "the area/category boxes
  // are not aligned nicely … E.g., by showing only the course codes?"): course
  // numbers and tags only, every card in a grid the same width, the two grids
  // on one column track, nothing spilling out of a card — at a WordPress
  // column's widths and a phone's. The title is still in the link.
  for (const width of [1000, 760, 390]) {
    await s.setViewport({ width, height: 1400 });
    await s.settle();
    const grid = JSON.parse(await s.evalJs(`JSON.stringify((() => {
      const grids = [...document.querySelectorAll('.overview:not(.schedule-overview) .ov-grid')];
      const cards = grids.map((g) => [...g.querySelectorAll(':scope > .ov-card')].map((c) => { const r = c.getBoundingClientRect(); return { left: Math.round(r.left), width: Math.round(r.width), spill: c.scrollWidth - c.clientWidth }; }));
      const item = document.querySelector('.overview:not(.schedule-overview) a.ov-item');
      const title = item?.querySelector('.ctitle');
      // Every course on one line: its last tag level with its number.
      const wrapped = [...document.querySelectorAll('.overview:not(.schedule-overview) a.ov-item')].filter((a) => { const pills = a.querySelectorAll('.pill'); return pills.length > 0 && Math.abs(pills[pills.length - 1].getBoundingClientRect().top - a.querySelector('.cid').getBoundingClientRect().top) > 6; }).map((a) => a.querySelector('.cid').textContent);
      return { cards, wrapped, titleShown: title ? title.getBoundingClientRect().width > 1 : null, name: item?.textContent.trim() ?? '', pageSpill: document.documentElement.scrollWidth - document.documentElement.clientWidth };
    })())`));
    const widths = grid.cards.flat().map((c) => c.width);
    const lefts = grid.cards.map((g) => g.map((c) => c.left));
    const firstRowShared = lefts.length === 2 && lefts[0].slice(0, Math.min(lefts[0].length, lefts[1].length)).every((x, i) => Math.abs(x - lefts[1][i]) <= 1);
    if (grid.titleShown !== false || !/^CSE \d{5}/.test(grid.name)) throw new Error(`embed at ${width} px: the qualifier cards must show course numbers only, the title kept in the link — ` + JSON.stringify(grid));
    if (Math.max(...widths) - Math.min(...widths) > 1) throw new Error(`embed at ${width} px: every qualifier card must be the same width — ` + JSON.stringify(widths));
    if (!firstRowShared) throw new Error(`embed at ${width} px: the Core knowledge and Specialization cards must share one column track — ` + JSON.stringify(lefts));
    if (grid.cards.flat().some((c) => c.spill > 0) || grid.pageSpill > 0) throw new Error(`embed at ${width} px: nothing may spill out of a card or the page — ` + JSON.stringify(grid));
    if (grid.wrapped.length > 0) throw new Error(`embed at ${width} px: a course's tags wrapped under its number — ` + JSON.stringify(grid.wrapped));
    console.log(`  embed at ${width} px: qualifier cards ${widths[0]} px wide, ${lefts[0].length} + ${lefts[1].length} on one column track, numbers only (“${grid.name.slice(0, 40)}”)`);
    if (width === 1000) {
      await s.evalJs(`document.querySelector('.overview:not(.schedule-overview)').id = 'e2e-embed-qualifier'`);
      await s.shotElement('courses-embed-qualifier', '#e2e-embed-qualifier');
    }
  }
  await s.setViewport({ width: 1400, height: 1900 });
  await s.settle();
  // The page rewrites its own URL from the filters on first render; embed=1 is
  // not a filter and used to be dropped, which lost the mode on any reload.
  if (!/embed=1/.test(trimmed.search)) throw new Error('embed=1 did not survive the filter URL rewrite: ' + trimmed.search);
  console.log('  ?embed=1 → no ND eyebrow, <h1> for screen readers only, contacts at the end, exit link leaves the frame, flag kept in the URL');

  // The height message, watched through the DOM event the sender also fires
  // (src/ui/embed.ts) — same numbers the parent receives, observable without a
  // parent frame. It must FALL when the table is filtered down: sizing a frame
  // from scrollHeight instead would leave white space nothing could reclaim.
  await s.evalJs(`(() => { window.__heights = []; document.addEventListener('nd-cse-audit:height', (e) => window.__heights.push(e.detail.height)); })()`);
  await s.evalJs(`(() => { const q = document.querySelector('[data-key="filter.search"]'); q.value = 'cse60641'; q.dispatchEvent(new Event('input')); })()`);
  await s.waitFor(`window.__heights.length > 0`);
  const shrunk = JSON.parse(await s.evalJs(`JSON.stringify({ heights: window.__heights, docH: Math.ceil(document.documentElement.getBoundingClientRect().height) })`));
  const reported = shrunk.heights[shrunk.heights.length - 1];
  if (Math.abs(reported - shrunk.docH) > 8) throw new Error(`the broadcast height (${reported}) does not match the document (${shrunk.docH})`);
  console.log(`  filtering to one row shrank the broadcast height to ${reported} px, matching the document`);
  // Copy link inside the frame (U27): the FULL page's address — a WordPress
  // page cannot take a query (DGS 2026-09-30) — with the current filters and
  // without embed=1, and no "Find a course" link on the frame's text-free top.
  const framed = JSON.parse(await s.evalJs(`(async () => {
    window.__copied = [];
    navigator.clipboard.writeText = (t) => { window.__copied.push(t); return Promise.resolve(); };
    document.querySelector('[data-key="filter.copy-link"]').click();
    await new Promise((r) => setTimeout(r, 150));
    return JSON.stringify({ copied: window.__copied, find: !!document.querySelector('[data-key="bar.search"], .site-nav') });
  })()`));
  const framedWant = new URL('courses.html?q=cse60641&view=all#all-courses', baseUrl).href;
  if (framed.copied.length !== 1 || framed.copied[0] !== framedWant) throw new Error('embedded, Copy link must copy the full page’s address without embed=1: ' + JSON.stringify({ ...framed, framedWant }));
  if (framed.find) throw new Error('embed mode must not add the search bar or the pages’ tabs to its text-free top (DGS 2026-09-16)');
  console.log(`  embedded Copy link → ${framed.copied[0]} (no embed=1); no bar and no tabs at the top`);

  // The allowlist is the whole access control: a page framed by an origin that
  // is not one of the three ND hosts is told nothing at all. The preview server
  // (http://localhost:4273) is not on it, so framing the page from here must
  // produce silence — if this ever starts passing messages, the targetOrigin
  // has been loosened to '*'.
  await s.open(new URL('courses.html?view=all', baseUrl).href, '.all-courses table.course-rules');
  const heard = JSON.parse(
    await s.evalJs(`(async () => {
      const got = [];
      window.addEventListener('message', (e) => { if (e.data && typeof e.data === 'object' && String(e.data.type ?? '').startsWith('nd-cse-audit:')) got.push(e.data.type); });
      const frame = document.createElement('iframe');
      frame.style.cssText = 'width:700px;height:900px;border:0';
      frame.src = 'courses.html?embed=1&view=all';
      document.body.append(frame);
      await new Promise((r) => frame.addEventListener('load', r, { once: true }));
      // Wait for the framed page to actually render rather than for a fixed
      // four seconds: the inner page fetches the live sheet from Google, which
      // occasionally takes longer than that and failed this check for reasons
      // having nothing to do with what it tests (2026-09-18). Poll up to 25 s,
      // then wait until the framed page has stopped growing (its height unchanged
      // across two samples, up to 7.5 s) — that is when its broadcasts settle.
      const deadline = Date.now() + 25000;
      const rows = () => frame.contentDocument?.querySelectorAll('.all-courses table.course-rules tbody tr').length ?? 0;
      while (rows() < 10 && Date.now() < deadline) await new Promise((r) => setTimeout(r, 250));
      const quiet = Date.now() + 7500;
      let last = -1;
      while (Date.now() < quiet) {
        await new Promise((r) => setTimeout(r, 250));
        const h = frame.contentDocument?.documentElement.scrollHeight ?? -1;
        if (h === last) break;
        last = h;
      }
      const inner = frame.contentDocument;
      const out = { got, framedRows: inner.querySelectorAll('.all-courses table.course-rules tbody tr').length, framedEyebrow: !!inner.querySelector('.masthead .eyebrow') };
      frame.remove();
      return JSON.stringify(out);
    })()`),
  );
  if (heard.framedRows < 10) throw new Error('the framed page did not render (' + heard.framedRows + ' rows) — the silence below would prove nothing');
  if (heard.framedEyebrow) throw new Error('the framed page rendered the full-page chrome');
  if (heard.got.length > 0) throw new Error('an origin that is NOT on the allowlist received ' + heard.got.join(', ') + ' — targetOrigin has been loosened');
  console.log(`  a parent on an origin outside the allowlist receives nothing (frame rendered ${heard.framedRows} rows, 0 messages)`);

  // What it WOULD have sent, and to whom. The frame is same-origin here, so its
  // `window.parent` is this page: replacing this page's postMessage records
  // every call the sender makes, targetOrigin and all, without the browser's
  // origin check in the way. That is the only way to see the payloads — and it
  // also pins the three ND origins at the point of the call, not just in the
  // exported constant.
  const sent = JSON.parse(
    await s.evalJs(`(async () => {
      window.__posted = [];
      const original = window.postMessage;
      window.postMessage = function (msg, origin) { window.__posted.push({ type: msg && msg.type, origin, msg }); };
      try {
        const frame = document.createElement('iframe');
        frame.style.cssText = 'width:700px;height:900px;border:0';
        frame.src = 'courses.html?embed=1&view=all';
        document.body.append(frame);
        await new Promise((r) => frame.addEventListener('load', r, { once: true }));
        // Poll (up to 25 s, as above) for what the checks below need: the framed
        // page rendered, its overview chip present, and a first height reported.
        const ready = () => {
          const doc = frame.contentDocument;
          return !!doc && doc.querySelectorAll('.all-courses table.course-rules tbody tr').length >= 10
            && !!doc.querySelector('.ov-item[href^="#"]') && window.__posted.some((p) => p.type === 'nd-cse-audit:height');
        };
        const deadline = Date.now() + 25000;
        while (!ready() && Date.now() < deadline) await new Promise((r) => setTimeout(r, 250));
        if (!ready()) throw new Error('the framed page did not render, show an overview chip and report a height within 25 s');
        const inner = frame.contentDocument;
        const chip = inner.querySelector('.ov-item[href^="#"]');
        const chipHref = chip ? chip.getAttribute('href') : null;
        if (chip) chip.click();
        // The click asks each allowed origin in turn; poll for the three (up to 2 s).
        const scrollsIn = () => window.__posted.filter((p) => p.type === 'nd-cse-audit:scrollto').length;
        const clicked = Date.now() + 2000;
        while (scrollsIn() < 3 && Date.now() < clicked) await new Promise((r) => setTimeout(r, 50));
        if (scrollsIn() === 0) throw new Error('clicking ' + chipHref + ' sent no scroll request within 2 s');
        const out = {
          chipHref,
          heightOrigins: [...new Set(window.__posted.filter((p) => p.type === 'nd-cse-audit:height').map((p) => p.origin))],
          heights: window.__posted.filter((p) => p.type === 'nd-cse-audit:height').map((p) => p.msg.height),
          scrolls: window.__posted.filter((p) => p.type === 'nd-cse-audit:scrollto').map((p) => p.msg.offset),
          scrollOrigins: [...new Set(window.__posted.filter((p) => p.type === 'nd-cse-audit:scrollto').map((p) => p.origin))],
          otherTypes: [...new Set(window.__posted.map((p) => p.type))].filter((t) => t !== 'nd-cse-audit:height' && t !== 'nd-cse-audit:scrollto'),
        };
        frame.remove();
        return JSON.stringify(out);
      } finally {
        window.postMessage = original;
      }
    })()`),
  );
  const expected = ['https://sites.nd.edu', 'https://cse.nd.edu', 'https://www.nd.edu'];
  if (JSON.stringify(sent.heightOrigins) !== JSON.stringify(expected)) throw new Error('height went to the wrong origins: ' + JSON.stringify(sent.heightOrigins));
  if (!sent.heights.length) throw new Error('the framed page never reported a height');
  if (sent.otherTypes.length) throw new Error('an unexpected message type was sent: ' + sent.otherTypes.join(', '));
  // A frame sized to its own content cannot scroll, so the page's own
  // "jump to CSE 60641" chips ask the parent to scroll instead.
  if (!sent.chipHref) throw new Error('no overview chip to click — the scroll relay is untested');
  // One click, one offset — addressed to each allowed origin in turn, exactly
  // as the height is, because only the matching one is ever delivered.
  if (sent.scrolls.length !== expected.length || new Set(sent.scrolls).size !== 1 || !(sent.scrolls[0] > 0)) {
    throw new Error(`clicking ${sent.chipHref} should ask each allowed parent to scroll to one offset, got ${JSON.stringify(sent.scrolls)}`);
  }
  if (JSON.stringify(sent.scrollOrigins) !== JSON.stringify(expected)) throw new Error('the scroll request went to the wrong origins: ' + JSON.stringify(sent.scrollOrigins));
  console.log(`  every message goes only to ${expected.join(', ')}; clicking ${sent.chipHref} asks the parent to scroll to ${sent.scrolls[0]} px`);

  await driveWordPressSnippet(s, baseUrl);

  // …and the plain page is unchanged (acceptance criterion 2). Waited for:
  // under Firefox 160 (2026-11-22) the page was found still on its loading
  // card at this point, failing the check on code that had passed before.
  await s.waitFor(`!!document.querySelector('.masthead h1') && !!document.querySelector('.all-courses table.course-rules')`, 30000);
  const plain = JSON.parse(await s.evalJs(`JSON.stringify({ eyebrow: !!document.querySelector('.masthead .eyebrow'), h1Hidden: document.querySelector('.masthead h1')?.classList.contains('visually-hidden') === true, contactInMasthead: !!document.querySelector('.masthead .contact-card'), embedClass: document.documentElement.classList.contains('embed'), exit: !!document.querySelector('.embed-exit'), href: location.href, body: (document.body?.innerText ?? '').slice(0, 160) })`));
  if (!plain.eyebrow || plain.h1Hidden || !plain.contactInMasthead || plain.embedClass || plain.exit) {
    throw new Error('courses.html without ?embed=1 is not the page it was: ' + JSON.stringify(plain));
  }
  console.log('  courses.html without the parameter is unchanged');
}

// E2E: the WordPress half — docs/wordpress-footer-snippet.html, the text the
// DGS pastes into the "Head, Footer and Post Injections" footer field. Nothing
// else tests it, and a mistake there is invisible (the frame just never
// resizes). The script is run here with its APP_ORIGIN pointed at the preview
// server, and then fed hand-made MessageEvents: one good, and four that must be
// ignored. `new MessageEvent(...)` is the only way to control `origin` and
// `source`, which is exactly what the two security checks read.
async function driveWordPressSnippet(s, baseUrl) {
  const origin = new URL(baseUrl).origin;
  const script = wordPressSnippetScript().replace('https://nd-cse-degree.github.io', origin);
  await s.open(new URL('courses.html?view=all', baseUrl).href, '.all-courses table.course-rules');
  const r = JSON.parse(
    await s.evalJs(`(async () => {
      ${script}
      const frame = document.createElement('iframe');
      // The snippet finds its frames by the app's host name in the src, which
      // the preview server's address has not got; the parameter puts it there
      // (the page ignores parameters it does not know).
      frame.src = 'courses.html?embed=1&view=all&e2e=nd-cse-degree.github.io';
      frame.style.cssText = 'width:700px;height:900px;border:0';
      document.body.append(frame);
      await new Promise((r) => frame.addEventListener('load', r, { once: true }));
      const other = document.createElement('iframe');
      other.src = 'about:blank';
      document.body.append(other);
      // Poll (up to 1 s) for the blank frame to have a window to impersonate.
      const blankBy = Date.now() + 1000;
      while (!(other.contentWindow && other.contentDocument?.readyState === 'complete') && Date.now() < blankBy) await new Promise((r) => setTimeout(r, 25));
      if (!other.contentWindow) throw new Error('the about:blank frame did not load within 1 s');

      const fire = (data, o, src) => window.dispatchEvent(new MessageEvent('message', { data: data, origin: o, source: src }));
      const height = (h) => ({ type: 'nd-cse-audit:height', height: h });
      const reset = () => { frame.style.height = '900px'; };
      const out = {};

      reset(); fire(height(4321), ${JSON.stringify(origin)}, frame.contentWindow);
      out.accepted = frame.style.height;
      reset(); fire(height(4321), 'https://evil.example', frame.contentWindow);
      out.wrongOrigin = frame.style.height;
      reset(); fire(height(4321), ${JSON.stringify(origin)}, window);
      out.wrongSource = frame.style.height;
      reset(); fire(height(4321), ${JSON.stringify(origin)}, other.contentWindow);
      out.otherFrame = frame.style.height;
      // A height between the snippet's old 100,000 limit and the page's own
      // 250,000 cap is a real one: the list with retired courses on an enlarged
      // phone (red-team RT-318).
      reset(); fire(height(150000), ${JSON.stringify(origin)}, frame.contentWindow);
      out.tall = frame.style.height;
      reset(); fire(height(999999), ${JSON.stringify(origin)}, frame.contentWindow);
      out.tooTall = frame.style.height;
      reset(); fire(height(12), ${JSON.stringify(origin)}, frame.contentWindow);
      out.tooShort = frame.style.height;
      reset(); fire({ type: 'nd-cse-audit:somethingelse', height: 4321 }, ${JSON.stringify(origin)}, frame.contentWindow);
      out.unknownType = frame.style.height;
      reset(); fire('a plain string', ${JSON.stringify(origin)}, frame.contentWindow);
      out.notAnObject = frame.style.height;

      // …and the scroll request, which moves the window rather than the frame.
      const realScrollTo = window.scrollTo;
      const scrolls = [];
      window.scrollTo = (opts) => { scrolls.push(Math.round(opts && opts.top)); };
      fire({ type: 'nd-cse-audit:scrollto', offset: 500 }, ${JSON.stringify(origin)}, frame.contentWindow);
      fire({ type: 'nd-cse-audit:scrollto', offset: 500 }, 'https://evil.example', frame.contentWindow);
      fire({ type: 'nd-cse-audit:scrollto', offset: -5 }, ${JSON.stringify(origin)}, frame.contentWindow);
      fire({ type: 'nd-cse-audit:scrollto', offset: 120000 }, ${JSON.stringify(origin)}, frame.contentWindow);
      fire({ type: 'nd-cse-audit:scrollto', offset: 999999 }, ${JSON.stringify(origin)}, frame.contentWindow);
      window.scrollTo = realScrollTo;
      out.scrolls = scrolls;

      frame.remove(); other.remove();
      return JSON.stringify(out);
    })()`),
  );
  if (r.accepted !== '4321px') throw new Error('the WordPress snippet ignored a valid height message: ' + JSON.stringify(r));
  if (r.tall !== '150000px') throw new Error('the WordPress snippet ignored a height under the page’s own cap (red-team RT-318): ' + JSON.stringify(r));
  const mustIgnore = ['wrongOrigin', 'wrongSource', 'otherFrame', 'tooTall', 'tooShort', 'unknownType', 'notAnObject'];
  for (const k of mustIgnore) {
    if (r[k] !== '900px') throw new Error(`the WordPress snippet acted on a message it must ignore (${k} → ${r[k]})`);
  }
  // Two scrolls: offset 500 and offset 120000 (RT-318); the wrong origin, -5 and 999999 are ignored.
  if (r.scrolls.length !== 2 || r.scrolls[1] - r.scrolls[0] !== 119500) throw new Error('the snippet must scroll for offsets 500 and 120000 and nothing else: ' + JSON.stringify(r.scrolls));
  console.log(`  the WordPress snippet, run verbatim from docs/: accepts a good height (${r.accepted}) and a tall one (${r.tall}), ignores ${mustIgnore.join(', ')}, scrolls for offsets 500 and 120000 only`);
}

/** Every request a load of either page starts goes to the page's own host or to
 * Google's sheet hosts, is a GET, and carries no body — what the W-P1 sentence
 * promises (red-team RT-215, 2026-12-11) — and the page asks its own server for the
 * date and the rules' date together, once (2026-12-29). Chrome only: the Network domain. */
async function checkRequestHosts(s, baseUrl) {
  if (typeof s.on !== 'function') return;
  const page = new URL(baseUrl).host;
  const seen = [];
  const off = s.on('Network.requestWillBeSent', (p) => {
    const u = new URL(p.request.url);
    if (u.protocol === 'data:' || u.protocol === 'blob:') return;
    seen.push({ host: u.host, method: p.request.method, body: Boolean(p.request.hasPostData || p.request.postData), at: u.origin + u.pathname });
  });
  const counts = {};
  await s.send('Network.enable');
  try {
    for (const [path, ready] of [['index.html', undefined], ['courses.html', '.all-courses table.course-rules'], ['courses-non-cse.html', '.reviewed table.course-rules'], ['courses-non-nd.html', '.universities']]) {
      const before = seen.length;
      await s.open(new URL(path === 'index.html' ? path : `${path}?view=phd`, baseUrl).href, ready);
      await s.settle(1500);
      counts[path] = seen.length - before;
    }
  } finally {
    off();
    await s.send('Network.disable');
  }
  const allowed = (h) => h === page || h === 'docs.google.com' || h.endsWith('.googleusercontent.com');
  const bad = seen.filter((r) => !allowed(r.host) || r.method !== 'GET' || r.body);
  if (bad.length) throw new Error('a page load made a request W-P1 does not cover (red-team RT-215): ' + JSON.stringify(bad));
  const asked = seen.filter((r) => r.at.endsWith('/data/snapshot-meta.json')).length;
  if (asked !== Object.keys(counts).length) throw new Error(`each page asks its own server for the date once: ${asked} requests for ${Object.keys(counts).length} pages`);
  const google = seen.filter((r) => r.host !== page).length;
  console.log(`  every request a load starts is a GET with no body, to this site or Google's sheet hosts, its own server asked for the date once (index.html ${counts['index.html']}, courses.html ${counts['courses.html']}; ${google} to Google)`);
}
