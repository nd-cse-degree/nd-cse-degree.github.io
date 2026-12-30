// E2E: accessibility and phone-layout guard rails (usability review
// 2026-09-05, Phase 0 — item 22). Each check pins a defect that was measured
// and fixed that day, so it cannot come back quietly:
//   1. the opening notice is a real modal — focus starts inside it, Tab never
//      reaches the page behind it, Escape never closes it (DGS 2026-09-23),
//      Continue does, and focus returns to the page;
//   2. changing a control (the page re-renders) keeps keyboard focus on the
//      same control, and pressing Tab continues from there;
//   3. at a phone width nothing scrolls sideways (WCAG 1.4.10 reflow);
//   4. axe-core finds no WCAG 2.x A/AA violation on either page (colour
//      contrast, labels, names, landmarks…);
//   5. what axe does not cover (red-team file 11, 2026-12-11): text boxes'
//      edges at 3:1 in both themes, Undo from the keyboard, forced colours,
//      text at 200 % on a phone, long words that wrap without splitting
//      ordinary ones, and names that hold the words a control shows.
import { readFileSync } from 'node:fs';
import { parseCsv, serializeCsv } from '../../src/data/csv.ts';
import { createRequire } from 'node:module';
import { exampleRecord, loadExampleRecord } from './example-record.mjs';
import { copiedMessage, goOnWithout, hideForShot, recordCopies, showAfterShot } from './session-common.mjs';

const require = createRequire(import.meta.url);
const AXE_SOURCE = readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8');

const key = (s, k, code, vk) =>
  s.send('Input.dispatchKeyEvent', { type: 'keyDown', key: k, code, windowsVirtualKeyCode: vk }).then(() =>
    s.send('Input.dispatchKeyEvent', { type: 'keyUp', key: k, code, windowsVirtualKeyCode: vk }),
  );

/** Real key presses for each character of `text` (digits, letters, '.'), as
 * a person types them — never `el.value = …` (red-team RT-130, RT-131, RT-136:
 * the drivers' one programmatic change hid what typing does). */
async function typeKeys(s, text) {
  for (const ch of text) {
    const digit = /[0-9]/.test(ch);
    const code = digit ? `Digit${ch}` : ch === '.' ? 'Period' : ch === '/' ? 'Slash' : ch === ' ' ? 'Space' : `Key${ch.toUpperCase()}`;
    const vk = digit ? 48 + Number(ch) : ch === '.' ? 190 : ch === '/' ? 191 : ch === ' ' ? 32 : ch.toUpperCase().charCodeAt(0);
    await s.send('Input.dispatchKeyEvent', { type: 'keyDown', key: ch, code, text: ch, windowsVirtualKeyCode: vk });
    await s.send('Input.dispatchKeyEvent', { type: 'keyUp', key: ch, code, windowsVirtualKeyCode: vk });
  }
}

/** One real mouse click (press and release) at the middle of `selector`. */
async function clickAt(s, selector) {
  const { x, y } = await s.evalJs(`(() => { const r = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
  await s.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
  await s.send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', buttons: 1, clickCount: 1 });
  await s.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', buttons: 0, clickCount: 1 });
}

/** Tab until focus leaves the control `fromKey` — a date box takes a Tab
 * per part, and Chrome one more after a typed year — and return where it went. */
async function tabOut(s, fromKey) {
  for (let i = 0; i < 6; i++) {
    await key(s, 'Tab', 'Tab', 9);
    await s.settle(150);
    const now = await s.evalJs(`document.activeElement?.dataset?.key ?? document.activeElement?.tagName`);
    if (now !== fromKey) return now;
  }
  throw new Error(`six Tabs did not leave ${fromKey}`);
}

/** The record as the page saved it. */
const storedRecord = (s) => s.evalJs(`(() => { const r = JSON.parse(localStorage.getItem('cse-degree-audit/v1/student') ?? 'null'); return r && (r.student ?? r); })()`);

export async function driveA11y(s, baseUrl) {
  // Typing first, while the page has the window's focus: in Firefox the
  // dialog checks below leave the document without it (document.hasFocus()
  // false), and a date box then ignores typed digits, a button Enter and a
  // radio group its arrow keys — a state of the harness, not of the page.
  await s.open(baseUrl);
  await loadExampleRecord(s, 'mscse'); // its Milestones card has a date box: the advisor's (none on a new Ph.D. record since 2026-12-28)
  await checkRealTyping(s);
  await checkImpossibleDate(s);
  await checkLongYear(s);
  await s.open(baseUrl); // out of the simulation checkLongYear left on
  await checkSetExactSemester(s);
  await checkNonDegreeUnanswered(s);
  await loadExampleRecord(s, 'phd');
  await checkUndoKeys(s); // here, while the page still has the window's focus (the Firefox note above)
  await s.evalJs(`localStorage.clear()`); // as checkLongYear leaves it
  await checkRefusedTermYears(s, baseUrl);
  await checkOpeningNotes(s, baseUrl);
  await checkNoticeFocus(s, baseUrl);
  await checkDialog(s, baseUrl);
  await s.open(baseUrl); // agrees, so the page beneath is usable
  // Start from an empty record, then put the mid-degree Ph.D. record on the
  // page as a saved file (the old "Load example" student — the button went on
  // 2026-10-17; scripts/e2e/example-record.mjs).
  await s.evalJs(`localStorage.clear()`);
  await s.open(baseUrl);
  await checkFirstScreen(s, baseUrl);
  await checkNamesHoldLabels(s, 'self-check page (a new record)');
  await loadExampleRecord(s, 'phd');
  await checkFocusPreserved(s);
  await checkNextStepAfterAnswers(s);
  await checkQuietChanges(s, baseUrl);
  await checkRingedQuestion(s);
  await checkMissingTranscripts(s, baseUrl);
  await loadExampleRecord(s, 'phd'); // the record the checks below were written against
  await checkNamesHoldLabels(s, 'self-check page (example student)');
  await checkAxe(s, 'self-check page (example student)');
  await checkNightMode(s, 'app', 'self-check page (example student)');
  await checkCopyDialog(s);
  await checkMobilePieces(s, 'app');
  await checkPhone(s, 'app', `document.querySelectorAll('table.courses tr').length > 3`, 390);
  await checkPhone(s, 'app', `document.querySelectorAll('table.courses tr').length > 3`, 820);
  await checkNarrowestPhone(s, baseUrl);
  await checkDeskFloats(s);
  await checkForcedColours(s);
  await checkEnlargedText(s);
  await checkWordsKeptWhole(s, 'self-check page (example student)', 'app');
  // …and with core areas due next semester, whose long status word stood beside
  // the area's name and left it 7 px of a 320 px phone (design review 2026-12-22).
  {
    const due = exampleRecord('phd');
    due.courses = due.courses.filter((c) => !['CSE 60641', 'CSE 60321'].includes(c.courseId));
    await loadExampleRecord(s, 'phd', due);
    await checkWordsKeptWhole(s, 'self-check page (core areas due next semester)', 'app-due', [1000, 390, 320]);
    await loadExampleRecord(s, 'phd');
  }
  await checkLongWords(s, baseUrl);
  await s.open(new URL('courses.html?view=all', baseUrl).href, '.all-courses table.course-rules');
  await checkNamesHoldLabels(s, 'course-rules page');
  await checkWordsKeptWhole(s, 'course-rules page', 'courses');
  await checkAxe(s, 'course-rules page');
  await checkNightMode(s, 'courses', 'course-rules page');
  await checkMobilePieces(s, 'courses');
  await checkPhone(s, 'courses', `document.querySelectorAll('.all-courses table.course-rules tbody tr').length > 10`, 390);
  await checkPhone(s, 'courses', `document.querySelectorAll('.all-courses table.course-rules tbody tr').length > 10`, 820);
  await checkWide(s, 'courses', `document.querySelectorAll('.all-courses table.course-rules tbody tr').length > 10`);
  // The other two lists (DGS 2026-12-22), every university open, so that its rows are
  // measured; and what a search finds among the universities, one table of them all.
  for (const [file, name, ready] of [
    ['courses-non-cse.html?view=all&', 'courses-non-cse', `document.querySelectorAll('.reviewed table.course-rules tbody tr').length > 0`],
    ['courses-non-nd.html?view=all&', 'courses-non-nd', `document.querySelectorAll('.university').length > 0`],
    ['courses-non-nd.html?view=all&q=university&', 'courses-non-nd-found', `document.querySelectorAll('.university-row').length > 1`],
  ]) {
    await s.setViewport({ width: 1400, height: 1900 });
    const openAll = async () => {
      await s.waitFor(ready);
      if (name === 'courses-non-nd') await s.evalJs(`(() => { const b = document.querySelector('[data-key="universities.open"]'); if (b.textContent === 'Open all') b.click(); })()`);
      await s.settle(150);
    };
    await s.open(new URL(file, baseUrl).href, '.list-tab');
    await openAll();
    await checkNamesHoldLabels(s, `${name} page`);
    await checkWordsKeptWhole(s, `${name} page`, name, [1000, 390, 320]);
    await checkAxe(s, `${name} page`);
    await checkNightMode(s, name, `${name} page`);
    for (const width of [320, 390, 820, 1000]) await checkPhone(s, `${name}-${width}`, ready, width);
    await checkWide(s, name, ready);
    await s.setViewport({ width: 1400, height: 1900 });
    await s.open(new URL(`${file}embed=1`, baseUrl).href, '.list-tab');
    await openAll();
    await checkAxe(s, `${name} page, embed mode`);
    for (const width of [360, 700, 1100]) await checkPhone(s, `${name}-embed-${width}`, ready, width);
  }
  await checkByDegree(s, baseUrl);
  await checkTabletTap(s, baseUrl);
  await checkNineColumns(s, baseUrl);
  // Embed mode (?embed=1, DGS 2026-09-16) at the three widths a WordPress
  // content column actually takes: a phone, a laptop, and the widest the
  // sites.nd.edu theme gives us (measured 1082 px on a 1568 px viewport).
  // 700 px is the one that matters — it sits in the 601-860 px band where the
  // overview cards used to overflow.
  const coursesReady = `document.querySelectorAll('.all-courses table.course-rules tbody tr').length > 10`;
  await s.open(new URL('courses.html?embed=1&view=all', baseUrl).href, '.all-courses table.course-rules');
  await checkAxe(s, 'course-rules page, embed mode');
  await checkNightMode(s, 'courses-embed', 'course-rules page, embed mode', { frame: true });
  for (const width of [360, 700, 1100]) await checkPhone(s, `courses-embed-${width}`, coursesReady, width);
  await checkFrameFollowsDevice(s, new URL('courses.html?embed=1&view=all', baseUrl).href, '.all-courses table.course-rules');
  await s.open(new URL('?embed=1', baseUrl).href, '.masthead h1');
  await checkAxe(s, 'self-check page, embed mode');
  await checkNightMode(s, 'app-embed', 'self-check page, embed mode', { frame: true });
  // …and with a record on it, so the result cards, pills, meters and Next steps
  // are measured in the frame's navy palette too (DGS 2026-10-25).
  await loadExampleRecord(s, 'phd');
  await checkNightMode(s, 'app-embed-example', 'self-check page, embed mode (example student)', { frame: true });
  await s.open(baseUrl, '.masthead h1');
  await checkWide(s, 'app', `document.querySelector('.layout')`);
  await s.setViewport({ width: 1400, height: 1900 });
  await checkAssumedEntry(s, baseUrl);
}

/** An ASSUMED entry term — a fresh record's — carries "Looks right" right
 * after the sentence it confirms, as a term read from a transcript does (DGS
 * 2026-12-08: "I don't see a button to confirm this. Add a button for
 * students to confirm."). The box is that one line: what counts from the term
 * is behind "Relevant Policies" until it is clicked (DGS 2026-12-27), and one
 * click opens it, on a phone too. "Looks right" keeps the term as it is and
 * takes the yellow box away, the explanation still a click away; the step is
 * done, so the next one is ringed and focused (DGS 2026-10-17) — on this record
 * the first earlier transcript, the step ranked after the entry term. */
async function checkAssumedEntry(s, baseUrl) {
  await s.evalJs(`localStorage.clear()`);
  await s.open(baseUrl);
  await s.waitFor(`!!document.querySelector('.entry-note [data-key="standing.entry.confirm"]')`);
  const read = `JSON.stringify((() => {
    const note = document.querySelector('.entry-note');
    const btn = note?.querySelector('[data-key="standing.entry.confirm"]');
    const fold = note?.querySelector('details.policy-fold');
    return {
      waiting: note?.classList.contains('warn') ?? null,
      text: note?.querySelector('.note-line')?.firstChild.textContent ?? '',
      button: btn?.textContent ?? null,
      label: btn?.getAttribute('aria-label') ?? null,
      fold: fold?.querySelector('summary').textContent ?? null,
      open: fold?.open ?? null,
      explained: [...(fold?.querySelectorAll('p') ?? [])].some((p) => p.checkVisibility()), // a closed fold's text still has a size
      height: Math.round(note?.getBoundingClientRect().height ?? 0),
      year: document.querySelector('[data-key="standing.year"]')?.value ?? null,
      season: document.querySelector('[data-key="standing.season"]')?.value ?? null,
    };
  })())`;
  const before = JSON.parse(await s.evalJs(read));
  console.log('  assumed entry term:', JSON.stringify(before));
  if (!/^(Fall|Spring|Summer) \d{4} is assumed — set the semester you entered the program\. $/.test(before.text)) throw new Error('a fresh record must say its entry term is assumed: ' + JSON.stringify(before));
  if (before.button !== 'Looks right' || !before.waiting) throw new Error('"Looks right" must follow the assumed term: ' + JSON.stringify(before));
  // Its words first, then the term (red-team RT-230, WCAG 2.5.3 — W-CL921).
  if (before.label !== `Looks right — ${before.text.split(' is assumed')[0]}`) throw new Error('"Looks right" must name the term it confirms: ' + JSON.stringify(before));
  if (before.fold !== 'Relevant Policies' || before.open || before.explained || before.height > 80) throw new Error('the box is one line, its explanation behind a click (DGS 2026-12-27): ' + JSON.stringify(before));
  await s.shotElement('entry-assumed', '.entry-note');
  // The bachelor's box is the same: one line, no explanation until it is clicked.
  const bachelors = JSON.parse(await s.evalJs(`JSON.stringify((() => { const n = document.querySelector('.bachelors-note'); return { line: n.querySelector('.note-line').textContent.trim(), waiting: n.classList.contains('warn'), open: n.querySelector('details.policy-fold').open, height: Math.round(n.getBoundingClientRect().height) }; })())`));
  if (bachelors.line !== 'Enter the semester your bachelor’s degree was awarded.' || !bachelors.waiting || bachelors.open || bachelors.height > 80) throw new Error('the bachelor’s box is one line too: ' + JSON.stringify(bachelors));
  // One click opens it, on a phone too, where it is a full-size target and nothing is wider than the page.
  for (const [where, size] of [['a phone', { width: 390, height: 844, mobile: true, deviceScaleFactor: 2 }], ['a computer', { width: 1280, height: 900 }]]) {
    await s.setViewport(size);
    await s.settle(200);
    const target = await s.evalJs(`document.querySelector('.entry-note summary').getBoundingClientRect().height`);
    await s.evalJs(`document.querySelector('.entry-note summary').click()`);
    await s.settle(200);
    const opened = JSON.parse(await s.evalJs(read));
    const rule = await s.evalJs(`document.querySelector('.entry-note details p').textContent`);
    const wide = await s.evalJs(`document.documentElement.scrollWidth`);
    if (!opened.open || !opened.explained || !rule.startsWith('The residency count (CSE §4.3) and every deadline') || wide > size.width) throw new Error(`a click shows what counts from the term, on ${where}: ` + JSON.stringify({ opened, rule, wide }));
    if (size.mobile && target < 40) throw new Error('on a phone the selector is a full-size target: ' + target);
    await s.evalJs(`document.querySelector('.entry-note summary').click()`);
    await s.settle(200);
  }
  await s.evalJs(`document.querySelector('[data-key="standing.entry.confirm"]').click()`);
  await s.waitFor(`!document.querySelector('.entry-note.warn')`);
  const after = JSON.parse(await s.evalJs(read));
  if (after.year !== before.year || after.season !== before.season) throw new Error('"Looks right" must keep the term as it is: ' + JSON.stringify({ before, after }));
  if (after.text !== '' || after.button !== null || after.fold !== 'Relevant Policies' || after.explained) throw new Error('once confirmed, only the selector stays: ' + JSON.stringify(after));
  const next = await nextStepShown(s);
  console.log('  after "Looks right": the term kept; the next step:', JSON.stringify(next));
  if (next.focused !== 'ext.import.bachelors') throw new Error('after "Looks right" the next step is the first earlier transcript: ' + JSON.stringify(next));
}

// 3b. The phone/tablet layout pieces (2026-09-05, review items 2, 13, 30):
// hidden on wide screens, present on narrow ones — the summary-first block
// and sticky score bar on the self-check page, stacked course rows; on the
// course-rules page the table becomes cards with a Sort control.
async function checkMobilePieces(s, page) {
  const visible = (sel) => s.evalJs(`(() => { const e = document.querySelector('${sel}'); return !!e && getComputedStyle(e).display !== 'none' && e.getClientRects().length > 0; })()`);
  const at = (width, mobile) => s.setViewport({ width, height: 900, mobile });
  if (page === 'app') {
    await at(1400, false);
    if ((await visible('.summary-mobile')) || (await visible('.sticky-score'))) throw new Error('summary block / sticky bar must be hidden on wide screens');
    await at(390, true);
    if (!(await visible('.summary-mobile')) || !(await visible('.audit .back-link'))) throw new Error('summary block and back link must show on phones');
    // The sticky bar duplicates the score headline, so it is display:none
    // (`.score-on-screen`, one IntersectionObserver in app.ts) while either
    // score headline is in the viewport and back as soon as the score scrolls
    // off (trim review 2026-09-18, P-66): assert both states, not just "shown".
    const settle = () => s.settle();
    await s.evalJs(`document.querySelector('.summary-mobile .headline').scrollIntoView({ block: 'center' })`);
    await settle();
    if (await visible('.sticky-score')) throw new Error('the sticky score bar must hide while the summary headline is on screen (P-66)');
    await s.evalJs(`document.getElementById('inputs').scrollIntoView()`);
    await settle();
    if (!(await visible('.sticky-score'))) throw new Error('the sticky score bar must show once the score headline has scrolled off (P-66)');
    await s.evalJs('window.scrollTo(0, 0)');
    await settle();
    const stacked = await s.evalJs(`getComputedStyle(document.querySelector('table.courses.stack tr:nth-child(2)')).display`);
    if (stacked !== 'flex') throw new Error('course rows must stack on phones (got display: ' + stacked + ')');
    console.log('  phone pieces on the self-check page: summary first, sticky score bar, back link, stacked course rows');
  } else {
    await at(1400, false);
    if (await visible('[data-key="filter.sort"]')) throw new Error('the Sort control must be hidden on wide screens (headers sort there)');
    await at(390, true);
    // On a phone the sort control lives behind "More filters" (mobile review
    // 2026-09-19): closed by default, open when a filter in it is set.
    // `visible()` is not enough here: WebKit lays out a closed <details>'
    // content (content-visibility: hidden — boxes with sizes, nothing drawn),
    // so the sort control has client rects while unseen. checkVisibility()
    // answers the real question in both engines.
    const shown = (sel) => s.evalJs(`document.querySelector('${sel}')?.checkVisibility() === true`);
    if (await shown('[data-key="filter.sort"]')) throw new Error('the "More filters" fold must start closed on a phone with nothing set');
    if (!(await visible('.filters details.more-filters > summary'))) throw new Error('the "More filters" summary must show on phones');
    await s.evalJs(`document.querySelector('.filters details.more-filters').open = true`);
    if (!(await shown('[data-key="filter.sort"]'))) throw new Error('the Sort control must show on phones once More filters is open');
    const card = await s.evalJs(`getComputedStyle(document.querySelector('.all-courses table.course-rules tbody tr')).display`);
    if (card !== 'flex') throw new Error('course rows must render as short rows, not a table, on phones (got display: ' + card + ')');
    await s.evalJs(`(() => { const sel = document.querySelector('[data-key="filter.sort"]'); sel.value = 'title'; sel.dispatchEvent(new Event('change')); })()`);
    const first = await s.evalJs(`document.querySelector('.all-courses table.course-rules tbody tr th.course-id')?.textContent`);
    const firstTitle = await s.evalJs(`document.querySelector('.all-courses table.course-rules tbody tr td.cell-title')?.textContent`);
    await s.evalJs(`(() => { const sel = document.querySelector('[data-key="filter.sort"]'); sel.value = 'course'; sel.dispatchEvent(new Event('change')); })()`);
    // The fold's count follows a filter set or cleared inside it, and the fold
    // stays as the reader left it (red-team RT-205).
    const summary = () => s.evalJs(`JSON.stringify({ text: document.querySelector('.filters details.more-filters > summary').textContent, open: document.querySelector('.filters details.more-filters').open })`).then(JSON.parse);
    await s.evalJs(`(() => { const sel = document.querySelector('[data-key="filter.type"]'); sel.value = 'seminar'; sel.dispatchEvent(new Event('change')); })()`);
    const set = await summary();
    await s.evalJs(`(() => { const sel = document.querySelector('[data-key="filter.type"]'); sel.value = ''; sel.dispatchEvent(new Event('change')); })()`);
    const cleared = await summary();
    if (set.text !== 'More filters (1 set)' || cleared.text !== 'More filters' || !set.open || !cleared.open) throw new Error('the phone fold’s count must follow its controls (red-team RT-205): ' + JSON.stringify({ set, cleared }));
    console.log(`  phone pieces on the course-rules page: cards, Sort control (by title → first card ${first} "${firstTitle}"), “More filters (1 set)” and back as a type is set and cleared`);
  }
  await at(1400, false);
}

// 2b. The dialog behind the copy buttons (2026-09-06
// evening): axe-clean, names the advisor, Escape closes it, focus returns.
async function checkCopyDialog(s) {
  await s.evalJs(`document.querySelector('[data-key="save.copy"]').click()`);
  await s.waitFor(`document.querySelector('dialog.copy-check[open]')`);
  const to = await s.evalJs(`document.querySelector('dialog.copy-check .copy-to')?.textContent ?? ''`);
  if (!to.includes('Your advisor, Prof. Example')) throw new Error('copy dialog: the advisor by name — ' + to);
  // The advisor has no address on file: the email-app link opens with To empty (DGS 2026-09-15).
  const advMail = await s.evalJs(`document.querySelector('dialog.copy-check [data-key="copy.email"]')?.getAttribute('href') ?? ''`);
  if (!/^mailto:\?subject=/.test(advMail)) throw new Error('the advisor dialog must open the email app with To left empty: ' + advMail.slice(0, 60));
  await s.evalJs(AXE_SOURCE + '; true');
  const result = JSON.parse(
    await s.evalJs(`axe.run(document.querySelector('dialog.copy-check'), { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'] } }).then(r => JSON.stringify(r.violations.map(v => ({ id: v.id, impact: v.impact, count: v.nodes.length, first: v.nodes[0]?.target.join(' ') }))))`),
  );
  if (result.length > 0) throw new Error(`axe-core found ${result.length} violation type(s) in the copy dialog: ` + result.map((v) => `${v.id} [${v.impact}] ×${v.count} (first: ${v.first})`).join('; '));
  await key(s, 'Escape', 'Escape', 27);
  await s.waitFor(`!document.querySelector('dialog.copy-check')`);
  const focused = await s.evalJs(`document.activeElement?.dataset?.key ?? ''`);
  if (focused !== 'save.copy') throw new Error('copy dialog: focus must return to the copy button after Escape — ' + focused);
  console.log('  copy dialog: axe-clean, names the advisor, Escape closes it, focus returns to the button');
}

// 1. The opening notice as a modal dialog.
// The next step after a finished one (next-step.ts; DGS 2026-10-16 and
// 2026-10-17): exactly one ring, its "Next step" tag (drawn by CSS), pulsing
// with no end (DGS 2026-11-05: "keep blinking until students perform that
// step"), focus on the step's control, on screen once the smooth scroll
// lands, and the message in its own slot. Returns what it found, for the
// caller's checks.
export async function nextStepShown(s) {
  await s.waitFor(`document.querySelectorAll('.next-step-ring').length === 1 && (() => { const r = document.activeElement?.getBoundingClientRect(); return !!r && r.bottom > 0 && r.top < window.innerHeight; })()`, 5000);
  const found = JSON.parse(await s.evalJs(`JSON.stringify((() => {
    const ring = document.querySelector('.next-step-ring');
    return {
      ringed: ring ? ring.tagName.toLowerCase() + '.' + [...ring.classList].join('.') : '',
      label: ring?.querySelector('.slot-label')?.textContent ?? '',
      tag: ring ? getComputedStyle(ring, '::after').content : '',
      pulses: ring ? getComputedStyle(ring).animationIterationCount : '',
      focused: document.activeElement?.dataset?.key ?? document.activeElement?.tagName ?? '',
      focusInRing: !!ring && ring.contains(document.activeElement),
      note: document.querySelector('.toast.next-step-note')?.textContent ?? '',
    };
  })())`));
  if (!/Next step/.test(found.tag)) throw new Error('the ring must carry its "Next step" tag: ' + JSON.stringify(found));
  if (found.pulses !== 'infinite') throw new Error('the ring must keep pulsing until its step is done: ' + JSON.stringify(found));
  if (!found.focusInRing) throw new Error('focus must be on the highlighted step: ' + JSON.stringify(found));
  await ringedButtonsStandOut(s);
  return found;
}

/** Every button in the highlight stands out from the ground the highlight
 * lays under it, by day and at night (DGS 2026-12-27: in dark mode “Import from
 * PDF” was all but the ground's own blue, 1.07:1): its fill or its edge reaches
 * 3:1, and the transcript row's own Import is the filled one. The other theme is
 * set for the reading alone, within one task, so nothing is painted with it. */
async function ringedButtonsStandOut(s) {
  const r = JSON.parse(await s.evalJs(`JSON.stringify((() => { ${COLOUR_JS}
    const ring = document.querySelector('.next-step-ring');
    const root = document.documentElement;
    const was = root.dataset.theme;
    const out = {};
    for (const theme of ['light', 'dark']) {
      root.dataset.theme = theme;
      out[theme] = [...ring.querySelectorAll('.btn:not(.link, .inactive, [disabled])')].filter((b) => b.checkVisibility()).map((b) => {
        const cs = getComputedStyle(b);
        const seat = ground(b.parentElement);
        const fill = ratio(over(rgba(cs.backgroundColor), seat), seat);
        const edge = parseFloat(cs.borderTopWidth) > 0 && cs.borderTopStyle !== 'none' ? ratio(over(rgba(cs.borderTopColor), seat), seat) : 1;
        return { key: b.dataset.key ?? b.textContent, fill: Math.round(fill * 100) / 100, edge: Math.round(edge * 100) / 100 };
      });
    }
    root.dataset.theme = was;
    return out;
  })())`));
  for (const [theme, buttons] of Object.entries(r)) {
    for (const b of buttons) {
      const least = /^(ext\.import\.|import\.nd$)/.test(b.key) ? b.fill : Math.max(b.fill, b.edge);
      if (!(least >= 3)) throw new Error(`the highlighted step's button must stand out from the highlight, ${theme}: ` + JSON.stringify(b));
    }
  }
}

/** A transfer or 4+1 admission year the app cannot keep (red-team RT-135,
 * 2026-12-10): refused in its box — the typed text stays, marked invalid, with
 * the sentence beside it — and never put on the answer, so a saved term is
 * kept; Continue and Save wait and say why; Enter in the box does nothing; an
 * emptied box clears the term. The years are typed with real keys. */
/** What opening the page has to say waits for the opening notice (red-team
 * RT-180, 2026-12-10). A stored record's refused values were toasts raised
 * behind the notice's backdrop — four seconds each, each replacing the last —
 * so a returning student who read the notice saw none, and a refused
 * milestone date left no trace. Now they are listed together in one note at
 * the top of <main> once the notice closes, until dismissed, and a refused
 * date is marked at its box. The notice is held open longer than a toast
 * lived. Invented record. */
async function checkOpeningNotes(s, baseUrl) {
  const KEY = 'cse-degree-audit/v1/student';
  const record = exampleRecord('mscse');
  record.courses[0].credits = 44;
  // Two dates the MSCSE tab reads — the advisor's box is always there (the
  // Ph.D. tab has none since 2026-12-28) — and one the page stopped reading on
  // 2026-12-19 (the defense's), which has no box and is dropped without a word.
  record.milestones = { ...record.milestones, msCandidacyApplied: '2029-02-31', advisorIdentified: '0002-03-09', defensePassed: '2029-02-31' };
  const first = record.courses[0].courseId;
  await s.open(baseUrl);
  await s.evalJs(`sessionStorage.clear(); localStorage.clear(); localStorage.setItem('${KEY}', ${JSON.stringify(JSON.stringify(record))}); ${goOnWithout()}`); // a new visit, so the notice opens
  await s.send('Page.navigate', { url: baseUrl });
  await s.waitFor(`document.querySelector('.masthead h1') || document.querySelector('.load-card.failed')`, 60000);
  if (await s.evalJs(`!!document.querySelector('.load-card.failed')`)) {
    await s.evalJs(`document.querySelector('.load-card.failed button.use-saved').click()`);
    await s.waitFor(`document.querySelector('.masthead h1')`);
  }
  await s.waitFor(`document.querySelector('dialog.consent[open]')`);
  await s.settle(4500); // longer than a toast lived, the notice open
  await s.evalJs(`(() => { const ack = document.querySelector('[data-key="consent.ack"]'); if (ack && !ack.checked) ack.click(); })()`);
  await s.settle();
  await s.evalJs(`document.querySelector('.consent-overlay button.btn').click()`);
  await s.waitFor(`!document.querySelector('.consent-overlay')`);
  await s.settle(300);
  const read = () =>
    s.evalJs(`JSON.stringify((() => {
      const card = document.querySelector('[data-key="openingNotes.card"]');
      const box = document.querySelector('[data-key="milestone.advisorIdentified"]');
      const error = document.getElementById('milestone-advisorIdentified-error');
      return {
        lines: card ? [...card.querySelectorAll('li')].map((li) => li.textContent) : null,
        inMain: !!card?.closest('main'),
        box: box ? { invalid: box.getAttribute('aria-invalid'), message: error && !error.classList.contains('hidden') ? error.textContent : '' } : null,
      };
    })())`).then(JSON.parse);
  const seen = await read();
  const credits = new RegExp('^' + first.replace(/ /g, '\\s') + ': The credits for one course must be between 0 and 15 \u2014 44 was not loaded');
  const application = 'Master\u2019s candidacy application submitted: \u201c2029-02-31\u201d in the file is not a date (YYYY-MM-DD), so it was not loaded \u2014 enter it again under Milestones.';
  const advisor = 'Advisor identified: \u201c0002-03-09\u201d in the file is not a date (YYYY-MM-DD), so it was not loaded \u2014 enter it again under Milestones.';
  const listsAll = (lines) => Array.isArray(lines) && lines.length === 3 && credits.test(lines[0]) && lines.includes(application) && lines.includes(advisor) && !lines.some((l) => /defense/i.test(l));
  if (!listsAll(seen.lines) || !seen.inMain) throw new Error('what opening the page had to say is listed in one note in <main> once the notice closes (RT-180): ' + JSON.stringify(seen));
  if (!seen.box || seen.box.invalid !== 'true' || seen.box.message !== advisor) throw new Error('a stored milestone date refused at load is marked at its box (RT-180): ' + JSON.stringify(seen.box));
  // A change re-renders the page: the note stays until dismissed.
  await s.evalJs(`(() => { const i = document.querySelector('[data-key="milestone.advisorName"]'); i.value = 'Prof. Changed'; i.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  await s.settle(300);
  const after = await read();
  if (!listsAll(after.lines)) throw new Error('the opening note stays through a change until dismissed (RT-180): ' + JSON.stringify(after.lines));
  await checkAxe(s, 'self-check page with the note it opened with');
  await s.shotElement('opening-notes', '[data-key="openingNotes.card"]');
  await s.evalJs(`document.querySelector('[data-key="openingNotes.dismiss"]').focus(); document.querySelector('[data-key="openingNotes.dismiss"]').click()`);
  await s.waitFor(`!document.querySelector('[data-key="openingNotes.card"]')`);
  await s.settle();
  const focus = JSON.parse(await s.evalJs(`JSON.stringify({ key: document.activeElement?.dataset?.key ?? null, inMain: !!document.activeElement?.closest('main') })`));
  if (!focus.key || !focus.inMain) throw new Error('Dismiss sends focus on to what followed the note (RT-180): ' + JSON.stringify(focus));
  console.log(`  a stored record's refusals wait for the opening notice and stay in one note until dismissed (focus then on ${focus.key}); a refused date is marked at its box`);
  await s.evalJs(`localStorage.clear()`);
  await s.open(baseUrl);
}

async function checkRefusedTermYears(s, baseUrl) {
  const fresh = async () => {
    await s.send('Page.navigate', { url: baseUrl });
    await s.waitFor(`document.querySelector('.masthead h1') || document.querySelector('.load-card.failed')`);
    await s.evalJs(`localStorage.clear()`);
    await s.send('Page.navigate', { url: baseUrl });
    await s.waitFor(`document.querySelector('.masthead h1') || document.querySelector('.load-card.failed')`);
    if (await s.evalJs(`!!document.querySelector('.load-card.failed')`)) {
      await s.evalJs(`document.querySelector('.load-card.failed button.use-saved').click()`);
      await s.waitFor(`document.querySelector('.masthead h1')`);
    }
    await s.waitFor(`document.querySelector('dialog.consent[open]')`);
    await s.settle();
  };
  const click = async (k) => {
    if (!(await s.evalJs(`!!document.querySelector('[data-key="${k}"]')`))) throw new Error(`refused years: no ${k} to click`);
    await s.evalJs(`document.querySelector('[data-key="${k}"]').click()`);
    await s.settle();
  };
  /** Empty the box, type `text` with real keys and Tab out (the commit). */
  const typeInto = async (k, text) => {
    await s.evalJs(`(() => { const i = document.querySelector('[data-key="${k}"]'); i.value = ''; i.focus(); })()`);
    await typeKeys(s, text);
    await key(s, 'Tab', 'Tab', 9);
    await s.settle(150);
  };
  const emptyBox = (k) => s.evalJs(`(() => { const i = document.querySelector('[data-key="${k}"]'); i.value = ''; i.dispatchEvent(new Event('change')); })()`);
  const boxState = (k, errorId, button, hint) =>
    s.evalJs(`JSON.stringify((() => { const i = document.querySelector('[data-key="${k}"]'); const e = document.getElementById('${errorId}'); const h = document.querySelector('${hint}'); const r = JSON.parse(localStorage.getItem('cse-degree-audit/v1/student') ?? 'null'); return { value: i?.value ?? null, invalid: i?.getAttribute('aria-invalid') ?? null, describedBy: i?.getAttribute('aria-describedby') ?? null, message: e && !e.classList.contains('hidden') ? e.textContent : '', role: e?.getAttribute('role') ?? null, held: document.querySelector('${button}')?.hasAttribute('disabled') ?? null, hint: h && !h.hidden ? h.textContent : '', stored: (r?.student ?? r)?.background?.transferredTerm ?? null }; })())`).then(JSON.parse);
  // (a) The opening notice: a transfer year of 26.
  await fresh();
  for (const k of ['consent.program.phd', 'consent.ack', 'consent.bachelors.elsewhere', 'consent.graduate.nd', 'consent.graduate.nd-mscse-transfer', 'consent.alsoelsewhere.no']) await click(k);
  await typeInto('consent.transferred.year', '26');
  const notice = await boxState('consent.transferred.year', 'consent-transferred-year-error', 'dialog.consent .btn.primary', '.consent-hint');
  console.log('  the notice, transfer year 26:', JSON.stringify(notice));
  if (notice.value !== '26' || notice.invalid !== 'true' || notice.describedBy !== 'consent-transferred-year-error' || notice.role !== 'alert' || !/^A term year must be 2000 or later — 26 was not saved\./.test(notice.message)) throw new Error('the notice: a transfer year of 26 must be refused in its box, with the sentence beside it: ' + JSON.stringify(notice));
  if (!notice.held || notice.hint !== 'Correct the year of the transfer above, or empty its box, to continue.') throw new Error('the notice: Continue must wait while the year is refused, and say why: ' + JSON.stringify(notice));
  await s.evalJs(`document.querySelector('[data-key="consent.transferred.year"]').closest('fieldset').id = 'shot-refused-transfer'`);
  await s.shotElement('refused-transfer-year', '#shot-refused-transfer');
  await s.evalJs(`document.querySelector('[data-key="consent.transferred.year"]').focus()`);
  await key(s, 'Enter', 'Enter', 13);
  await s.settle();
  const afterEnter = await s.evalJs(`JSON.stringify({ open: !!document.querySelector('dialog.consent[open]'), focus: document.activeElement?.dataset?.key ?? null })`).then(JSON.parse);
  if (!afterEnter.open || afterEnter.focus !== 'consent.transferred.year') throw new Error('the notice: Enter in a refused year box must do nothing: ' + JSON.stringify(afterEnter));
  await emptyBox('consent.transferred.year');
  await s.settle();
  const emptied = await boxState('consent.transferred.year', 'consent-transferred-year-error', 'dialog.consent .btn.primary', '.consent-hint');
  if (emptied.invalid !== null || emptied.message !== '' || emptied.held) throw new Error('the notice: an emptied year box clears the refusal, and Continue goes on: ' + JSON.stringify(emptied));
  // A five-digit year (red-team RT-145, DGS 2026-12-11): refused in place,
  // the sentence naming four digits, never 9999 — the box's max attribute.
  await typeInto('consent.transferred.year', '20255');
  const long = await boxState('consent.transferred.year', 'consent-transferred-year-error', 'dialog.consent .btn.primary', '.consent-hint');
  const longMax = await s.evalJs(`document.querySelector('[data-key="consent.transferred.year"]').max`);
  console.log('  the notice, transfer year 20255:', JSON.stringify(long), 'max', longMax);
  if (long.invalid !== 'true' || !long.held || longMax !== '9999' || !/^A term year must have four digits — 20255 was not saved\. Enter the four-digit year of the semester\.$/.test(long.message)) throw new Error('the notice: a five-digit year is refused in place, without naming 9999: ' + JSON.stringify({ long, longMax }));
  await emptyBox('consent.transferred.year');
  await s.settle();
  await typeInto('consent.transferred.year', '2026');
  await s.evalJs(`document.querySelector('dialog.consent .btn.primary').click()`);
  await s.waitFor(`!document.querySelector('dialog.consent')`);
  const kept = await storedRecord(s);
  if (JSON.stringify(kept?.background?.transferredTerm) !== JSON.stringify({ season: 'fall', year: 2026 })) throw new Error('the notice: a whole year of 2000 or later is kept: ' + JSON.stringify(kept?.background));
  // (b) The Change dialog: 27 and 2026.5 refused, the saved term kept; an
  // emptied box clears it.
  await click('transcripts.background.change');
  await s.waitFor(`!!document.querySelector('dialog.background-dialog[open]')`);
  await typeInto('background.transferred.year', '27');
  const change = await boxState('background.transferred.year', 'background-transferred-year-error', '[data-key="background.save"]', '[data-key="background.save.hint"]');
  console.log('  the Change dialog, transfer year 27:', JSON.stringify(change));
  if (change.value !== '27' || change.invalid !== 'true' || !/27 was not saved/.test(change.message) || !change.held || change.hint !== 'Correct the year of the transfer above, or empty its box, to save.') throw new Error('the Change dialog: a transfer year of 27 must be refused, with Save held: ' + JSON.stringify(change));
  if (JSON.stringify(change.stored) !== JSON.stringify({ season: 'fall', year: 2026 })) throw new Error('the Change dialog: a refused year must not touch the saved term: ' + JSON.stringify(change.stored));
  await typeInto('background.transferred.year', '2026.5');
  const half = await boxState('background.transferred.year', 'background-transferred-year-error', '[data-key="background.save"]', '[data-key="background.save.hint"]');
  if (half.invalid !== 'true' || !/whole number/.test(half.message) || !half.held) throw new Error('the Change dialog: 2026.5 must be refused as not whole: ' + JSON.stringify(half));
  await emptyBox('background.transferred.year');
  await s.settle();
  const cleared = await boxState('background.transferred.year', 'background-transferred-year-error', '[data-key="background.save"]', '[data-key="background.save.hint"]');
  if (cleared.invalid !== null || cleared.held || cleared.hint !== '') throw new Error('the Change dialog: an emptied box leaves Save live: ' + JSON.stringify(cleared));
  await click('background.save');
  await s.waitFor(`!document.querySelector('dialog.background-dialog')`);
  const after = await storedRecord(s);
  if (after?.background?.transferredTerm !== undefined || after?.background?.graduate !== 'nd-mscse-transfer') throw new Error('the Change dialog: an emptied year box clears the term on Save: ' + JSON.stringify(after?.background));
  // (c) The 4+1 admission year in the notice: 203 refused the same way.
  await fresh();
  for (const k of ['consent.program.mscse', 'consent.ack', 'consent.bachelors.nd-cse', 'consent.ndintegrated.yes']) await click(k);
  await typeInto('consent.admitted.year', '203');
  // In the 4+1 now, no graduate degree came before this program: not asked (2026-12-27), so only the year holds Continue.
  if (await s.evalJs(`document.querySelector('[data-key="consent.graduate.none"]').closest('fieldset').offsetParent !== null`)) throw new Error('the notice: an MSCSE student in the 4+1 is not asked about an earlier graduate degree');
  const admitted = await boxState('consent.admitted.year', 'consent-admitted-year-error', 'dialog.consent .btn.primary', '.consent-hint');
  console.log('  the notice, 4+1 admission year 203:', JSON.stringify(admitted));
  if (admitted.value !== '203' || admitted.invalid !== 'true' || !/203 was not saved/.test(admitted.message) || !admitted.held || admitted.hint !== 'Correct the year you were admitted to the Integrated program above, or empty its box, to continue.') throw new Error('the notice: a 4+1 admission year of 203 must be refused, with Continue held: ' + JSON.stringify(admitted));
  await emptyBox('consent.admitted.year');
  await s.settle();
  if (await s.evalJs(`document.querySelector('dialog.consent .btn.primary').hasAttribute('disabled')`)) throw new Error('the notice: an emptied admission year lets Continue go on');
  console.log('  refused years: the transfer and 4+1 boxes refuse 26, 27, 2026.5 and 203 in place, keep the saved term, hold Continue and Save with a reason, and ignore Enter; an emptied box clears the term');
}

/** The opening notice focuses the first thing still to answer (red-team
 * RT-227, 2026-12-10): the acknowledgement, unticked at each opening — not the
 * first radio, which for a returning MSCSE student was the unchosen Ph.D.,
 * one Space from changing the degree. Space then ticks it and Enter
 * continues with the degree on file. */
async function checkNoticeFocus(s, baseUrl) {
  const openNotice = async (record) => {
    await s.send('Page.navigate', { url: baseUrl });
    await s.waitFor(`document.querySelector('.masthead h1') || document.querySelector('.load-card.failed')`);
    await s.evalJs(`sessionStorage.clear(); localStorage.clear(); ${record ? `localStorage.setItem('cse-degree-audit/v1/student', ${JSON.stringify(JSON.stringify(record))});` : ''}`);
    await s.send('Page.navigate', { url: baseUrl });
    await s.waitFor(`document.querySelector('.masthead h1') || document.querySelector('.load-card.failed')`);
    if (await s.evalJs(`!!document.querySelector('.load-card.failed')`)) {
      await s.evalJs(`document.querySelector('.load-card.failed button.use-saved').click()`);
      await s.waitFor(`document.querySelector('.masthead h1')`);
    }
    await s.waitFor(`document.querySelector('dialog.consent[open]')`);
    await s.settle();
    return s.evalJs(`document.activeElement?.dataset?.key ?? document.activeElement?.tagName`);
  };
  const fresh = await openNotice(undefined);
  if (fresh !== 'consent.ack') throw new Error('the notice on a new record must open on the acknowledgement: ' + fresh);
  const mscse = { schemaVersion: 1, program: 'mscse', msOption: 'coursework', entryTerm: { season: 'fall', year: 2025 }, bachelorsAwarded: { season: 'spring', year: 2025 }, priorMs: 'none', background: { bachelors: 'elsewhere', graduate: 'none' }, gpa: 3.4, milestones: {}, attestations: {}, courses: [{ courseId: 'CSE 60641', title: 'Graduate Operating Systems', credits: 3, term: { season: 'fall', year: 2025 }, grade: 'B+', origin: 'nd' }] };
  const returning = await openNotice(mscse);
  if (returning !== 'consent.ack') throw new Error('the notice for a returning MSCSE student must open on the acknowledgement, not a degree: ' + returning);
  await s.send('Input.dispatchKeyEvent', { type: 'keyDown', key: ' ', code: 'Space', windowsVirtualKeyCode: 32, text: ' ' });
  await s.send('Input.dispatchKeyEvent', { type: 'keyUp', key: ' ', code: 'Space', windowsVirtualKeyCode: 32 });
  await s.settle();
  const spaced = JSON.parse(await s.evalJs(`JSON.stringify({ ack: document.querySelector('[data-key="consent.ack"]').checked, mscse: document.querySelector('[data-key="consent.program.mscse"]').checked })`));
  if (!spaced.ack || !spaced.mscse) throw new Error('Space must tick the acknowledgement and leave the MSCSE chosen: ' + JSON.stringify(spaced));
  await key(s, 'Enter', 'Enter', 13);
  await s.waitFor(`!document.querySelector('dialog.consent')`);
  const program = await s.evalJs(`(() => { const r = JSON.parse(localStorage.getItem('cse-degree-audit/v1/student') ?? 'null'); return (r?.student ?? r)?.program ?? null; })()`);
  if (program !== 'mscse') throw new Error('Space and Enter must continue with the MSCSE on file: ' + program);
  console.log('  the notice opens on the acknowledgement, new or returning; Space ticks it and Enter keeps the MSCSE');
}

async function checkDialog(s, baseUrl) {
  // A fresh record: the earlier steps' saved answers would make the dialog
  // ready at once (every family must be answered since 2026-09-23).
  await s.send('Page.navigate', { url: baseUrl });
  await s.waitFor(`document.querySelector('.masthead h1') || document.querySelector('.load-card.failed')`);
  await s.evalJs(`localStorage.clear()`);
  await s.send('Page.navigate', { url: baseUrl });
  await s.waitFor(`document.querySelector('.masthead h1') || document.querySelector('.load-card.failed')`);
  if (await s.evalJs(`!!document.querySelector('.load-card.failed')`)) {
    await s.evalJs(`document.querySelector('.load-card.failed button.use-saved').click()`);
    await s.waitFor(`document.querySelector('.masthead h1')`);
  }
  await s.waitFor(`document.querySelector('dialog.consent[open]')`);
  await s.settle();
  const inside = () => s.evalJs(`!!document.activeElement?.closest('dialog.consent')`);
  if (!(await inside())) throw new Error('opening dialog: focus did not move into the dialog');
  for (let i = 0; i < 4; i++) {
    await key(s, 'Tab', 'Tab', 9);
    const where = await s.evalJs(`document.activeElement === document.body ? 'body' : (document.activeElement?.closest('dialog.consent') ? 'dialog' : 'PAGE:' + document.activeElement?.textContent?.slice(0, 40))`);
    if (where.startsWith('PAGE:')) throw new Error('opening dialog: Tab reached the page behind it — ' + where);
  }
  const labelled = await s.evalJs(`document.getElementById(document.querySelector('dialog.consent')?.getAttribute('aria-labelledby') ?? '')?.textContent ?? ''`);
  if (labelled !== 'Before you continue') throw new Error('opening dialog: not labelled by its visible title (' + labelled + ')');
  // Escape never closes it (DGS 2026-09-23) — twice in a row, because Chrome
  // lets a second Escape through a refused `cancel` — and the button waits
  // for every family.
  const stillOpen = () => s.evalJs(`!!document.querySelector('dialog.consent[open]')`);
  await key(s, 'Escape', 'Escape', 27);
  await key(s, 'Escape', 'Escape', 27);
  await s.settle();
  if (!(await stillOpen())) throw new Error('opening dialog: Escape must not close it');
  if (!(await s.evalJs(`document.querySelector('dialog.consent .btn.primary')?.hasAttribute('disabled')`))) throw new Error('opening dialog: the button must wait for the answers');
  // The earlier-degrees questions are the notice's again (DGS 2026-12-08):
  // none before the program is chosen, then one family at a time under it,
  // each follow-up just below the answer that asks it, each answer keeping
  // its focus as a keyboard user's would; the button waits for them all.
  if (await s.evalJs(`!!document.querySelector('dialog.consent [data-key^="consent.bachelors."]')`)) throw new Error('opening dialog: the earlier-degrees questions come after the program');
  await s.evalJs(`document.querySelector('[data-key="consent.program.phd"]').click()`);
  await s.settle();
  const askedNow = () => s.evalJs(`JSON.stringify([...document.querySelectorAll('dialog.consent legend.step-title, dialog.consent legend.followup-title')].filter((l) => l.closest('fieldset') && !l.closest('fieldset').hidden && l.closest('fieldset').offsetParent !== null).map((l) => l.textContent.slice(0, 40)))`).then(JSON.parse);
  const first = await askedNow();
  if (JSON.stringify(first) !== JSON.stringify(['Which degree are you working toward?', 'Where is your bachelor’s degree from?'])) throw new Error('opening dialog: after the program, its first earlier-degrees question alone — ' + JSON.stringify(first));
  if ((await s.evalJs(`document.querySelector('.consent-hint')?.textContent ?? ''`)) !== 'To continue, acknowledge the notice at the top by checking its box, and answer the questions about your earlier degrees.') throw new Error('opening dialog: the hint must name the questions');
  for (const k of ['consent.bachelors.elsewhere', 'consent.graduate.elsewhere', 'consent.elsewheredegree.masters']) {
    await s.evalJs(`(() => { const i = document.querySelector('[data-key="${k}"]'); i.focus(); i.click(); })()`);
    await s.settle();
    const at = await s.evalJs(`document.activeElement?.dataset?.key ?? document.activeElement?.tagName`);
    if (at !== k) throw new Error(`opening dialog: answering ${k} must keep its focus, not move it to ${at}`);
  }
  const under = await s.evalJs(`(() => { const row = document.querySelector('[data-key="consent.graduate.elsewhere"]').closest('label'); const next = row?.nextElementSibling; return !!next && next.matches('fieldset') && !next.hidden && !!next.querySelector('[data-key="consent.elsewheredegree.combined"]'); })()`);
  if (!under) throw new Error('opening dialog: "Which degree was it?" must sit just below "Yes, at another university"');
  // A Notre Dame bachelor's (red-team RT-125, 2026-12-10): a degree at another university is not at the
  // bachelor's, so the answers there name the degree alone, and "a master's" stays chosen. Back to another
  // university, where a master's may be at the bachelor's, the question is open again: nothing is taken for
  // the student's answer that they did not give.
  const degreeAnswers = () => s.evalJs(`JSON.stringify([...document.querySelectorAll('[data-key^="consent.elsewheredegree."]')].filter((i) => i.closest('label').offsetParent !== null).map((i) => i.dataset.key.split('.').pop() + (i.checked ? ' (chosen)' : '')))`).then(JSON.parse);
  await s.evalJs(`document.querySelector('[data-key="consent.bachelors.nd-other"]').click()`);
  await s.settle();
  const besideNd = await degreeAnswers();
  if (JSON.stringify(besideNd) !== JSON.stringify(['masters (chosen)', 'phd', 'both'])) throw new Error('opening dialog: beside a Notre Dame bachelor’s only the degree is asked (RT-125): ' + JSON.stringify(besideNd));
  await s.evalJs(`document.querySelector('[data-key="consent.bachelors.elsewhere"]').click()`);
  await s.settle();
  const besideOther = await degreeAnswers();
  if (JSON.stringify(besideOther) !== JSON.stringify(['masters', 'combined', 'same', 'phd', 'both'])) throw new Error('opening dialog: back to another university, "Which degree was it?" is asked again, with nothing chosen (RT-125): ' + JSON.stringify(besideOther));
  if (await s.evalJs(`document.querySelector('[data-key="consent.finished.yes"]').closest('fieldset').offsetParent !== null`)) throw new Error('opening dialog: "Did you finish …?" waits until the degree is named');
  await s.evalJs(`document.querySelector('[data-key="consent.elsewheredegree.masters"]').click()`);
  await s.settle();
  const finishAsked = await s.evalJs(`(() => { const f = document.querySelector('[data-key="consent.finished.yes"]').closest('fieldset'); return f.offsetParent === null ? '' : f.querySelector('legend').textContent; })()`);
  if (finishAsked !== 'Did you finish the master’s?') throw new Error('opening dialog: the finish question names the degree: ' + JSON.stringify(finishAsked));
  console.log('  a Notre Dame bachelor’s: the degree alone is asked; back to another university, asked again with the 4+1 and the separate program; then “Did you finish the master’s?”');
  if (!(await s.evalJs(`document.querySelector('dialog.consent .btn.primary')?.hasAttribute('disabled')`))) throw new Error('opening dialog: the button must wait for "Did you finish the master’s?"');
  await s.evalJs(`(() => { const i = document.querySelector('[data-key="consent.finished.yes"]'); i.focus(); i.click(); })()`);
  await s.settle();
  // The program unnumbered; the earlier-degrees questions numbered from 1 (DGS 2026-12-08).
  const numbers = JSON.parse(await s.evalJs(`JSON.stringify([...document.querySelectorAll('dialog.consent legend.step-title')].filter((l) => l.closest('fieldset') && !l.closest('fieldset').hidden).map((l) => getComputedStyle(l, '::before').content))`));
  if (numbers.length !== 3 || !(numbers[0] === 'none' || numbers[0] === 'normal') || numbers.slice(1).some((c) => c === 'none' || c === 'normal')) throw new Error('opening dialog: the program unnumbered, two numbered questions — ' + JSON.stringify(numbers));
  await s.shot('consent-answered');
  await checkWheelBesideDialog(s, 'dialog.consent-overlay', 'opening dialog');
  // Enter does nothing while the button waits (2026-10-04): the notice is not ticked yet.
  await s.evalJs(`document.querySelector('[data-key="consent.program.phd"]').focus()`);
  await key(s, 'Enter', 'Enter', 13);
  await s.settle();
  if (!(await stillOpen())) throw new Error('opening dialog: Enter must not continue while the button is inactive');
  // The program chosen, the notice not yet acknowledged (2026-09-29): the
  // button waits for the tick INSIDE the notice, and the hint says so.
  if (!(await s.evalJs(`document.querySelector('dialog.consent .btn.primary')?.hasAttribute('disabled')`))) throw new Error('opening dialog: the button must wait for the acknowledgement tick');
  const hintText = await s.evalJs(`document.querySelector('.consent-hint')?.textContent ?? ''`);
  if (hintText !== 'To continue, acknowledge the notice at the top by checking its box.') throw new Error('opening dialog: the hint must say the notice at the top needs acknowledging: ' + hintText);
  if (!(await s.evalJs(`!!document.querySelector('.consent-warning [data-key="consent.ack"]')`))) throw new Error('opening dialog: the acknowledgement must sit inside the notice');
  await s.evalJs(`document.querySelector('[data-key="consent.ack"]').click()`);
  await s.settle();
  if (await s.evalJs(`document.querySelector('dialog.consent .btn.primary')?.hasAttribute('disabled')`)) throw new Error('opening dialog: the button must be live once the program is chosen and the notice ticked');
  if (!(await s.evalJs(`document.querySelector('.consent-hint')?.hidden === true`))) throw new Error('opening dialog: the hint must go once the button is live');
  if ((await s.evalJs(`document.querySelector('dialog.consent .btn.primary')?.textContent`)) !== 'Continue') throw new Error('opening dialog: the button reads "Continue" since 2026-09-29');
  await key(s, 'Escape', 'Escape', 27);
  await key(s, 'Escape', 'Escape', 27);
  await s.settle();
  if (!(await stillOpen())) throw new Error('opening dialog: Escape must not close it even once everything is answered');
  // Enter on the tick box just ticked continues, as the button would (DGS
  // 2026-10-04: "let an Enter key pressed by the user click the Continue button").
  await s.evalJs(`document.querySelector('[data-key="consent.ack"]').focus()`);
  await key(s, 'Enter', 'Enter', 13);
  await s.waitFor(`!document.querySelector('dialog.consent')`);
  // A new record starts at its Notre Dame transcript (DGS 2026-10-17: after
  // the notice, "New record only"): the "Start here" row is ringed, its
  // Import focused and on screen, and the step said (W-CL525). A returning
  // record keeps focus on the heading (checked at the end of this driver).
  const started = await nextStepShown(s);
  console.log('  after the notice, a new record:', JSON.stringify(started));
  if (started.focused !== 'import.nd' || !started.ringed.includes('transcript-upload') || started.note !== `Next step: import your ${started.label} (highlighted).`) throw new Error('after the notice a new record must highlight the Notre Dame import: ' + JSON.stringify(started));
  await s.shot('next-step-start-here');
  // After the notice (DGS 2026-12-08): the answer on one line with
  // "Change", and only the rows it needs — a bachelor's and a master's
  // elsewhere: the Undergraduate and Master's rows — active at once.
  const rowsShown = await s.evalJs(`JSON.stringify({ line: document.querySelector('[data-key="transcripts.background"]')?.textContent ?? '', rows: [...document.querySelectorAll('.external-slot .slot-label')].map((e) => e.textContent).filter((t) => t.startsWith('Previous')), inactive: [...document.querySelectorAll('[data-key^="ext.import."]')].map((b) => b.getAttribute('aria-disabled')) })`).then(JSON.parse);
  if (!/Graduate degree before this program: a master’s, finished, at another university — Change\.$/.test(rowsShown.line) || JSON.stringify(rowsShown.rows) !== JSON.stringify(['Previous Undergraduate Transcript', 'Previous Master’s Transcript']) || rowsShown.inactive.some((d) => d === 'true')) throw new Error('after the notice: the answer line and only its rows, active — ' + JSON.stringify(rowsShown));
  // Skip the Notre Dame transcript (DGS 2026-12-08: "Allow students to skip
  // the ND Unofficial PhD transcript. They may want to just check the BS or
  // MS transcripts."): the first earlier transcript's row is the next step,
  // and the row says it was skipped, its Import still there.
  await s.evalJs(`(() => { const b = document.querySelector('[data-key="import.nd.skip"]'); b.focus(); b.click(); })()`);
  const next = await nextStepShown(s);
  console.log('  the Notre Dame transcript skipped, the next step:', JSON.stringify(next));
  if (next.focused !== 'ext.import.bachelors' || !next.ringed.includes('external-slot') || next.note !== `Next step: import your ${next.label} (highlighted).`) throw new Error('after Skip the first earlier transcript must be the next step, ringed, tagged, focused and said: ' + JSON.stringify(next));
  const skippedNd = await s.evalJs(`JSON.stringify({ note: document.querySelector('[data-key="import.nd.skipped"]')?.textContent ?? '', importStays: !!document.querySelector('[data-key="import.nd"]'), skip: !!document.querySelector('[data-key="import.nd.skip"]'), saved: JSON.parse(localStorage.getItem('cse-degree-audit/v1/student')).skippedSteps })`);
  if (skippedNd !== JSON.stringify({ note: 'Skipped — you can still import it.', importStays: true, skip: false, saved: ['import.nd'] })) throw new Error('the skipped Notre Dame row: ' + skippedNd);
  await s.shot('nd-skipped');
  // The Change dialog, over a page that shows through: the same wheel check.
  await s.evalJs(`document.querySelector('[data-key="transcripts.background.change"]').click()`);
  await s.waitFor(`!!document.querySelector('dialog.background-dialog[open]')`);
  await checkWheelBesideDialog(s, 'dialog.background-dialog', 'the Change dialog');
  // A Notre Dame bachelor's and no graduate degree before this program (DGS
  // 2026-12-08: "it cannot be skipped, and it doesn't make sense to 'only
  // check a transcript from another university.'"): no Previous row, so the
  // Notre Dame row offers no Skip, shows no "Skipped" for the Skip saved
  // above, and its hint points at no Previous rows.
  for (const k of ['background.bachelors.nd-cse', 'background.ndintegrated.no', 'background.graduate.none']) {
    if (!(await s.evalJs(`!!document.querySelector('[data-key="${k}"]')`))) throw new Error(`the Change dialog has no ${k} to answer`);
    await s.evalJs(`document.querySelector('[data-key="${k}"]').click()`);
    await s.settle();
  }
  if (await s.evalJs(`document.querySelector('[data-key="background.save"]').hasAttribute('disabled')`)) throw new Error('the Change dialog: Save must be live once Notre Dame CSE, not Integrated, and no graduate degree are answered');
  await s.evalJs(`document.querySelector('[data-key="background.save"]').click()`);
  await s.waitFor(`!document.querySelector('dialog.background-dialog')`);
  await s.settle();
  const ndOnly = JSON.parse(await s.evalJs(`JSON.stringify({
    line: document.querySelector('[data-key="transcripts.background"]')?.textContent ?? '',
    rows: [...document.querySelectorAll('.external-slot .slot-label')].map((e) => e.textContent).filter((t) => t.startsWith('Previous')),
    skip: !!document.querySelector('[data-key="import.nd.optional"], [data-key="import.nd.skip"]'),
    skipped: !!document.querySelector('[data-key="import.nd.skipped"]'),
    hint: document.querySelector('[data-key="import.nd"]')?.closest('.transcript-upload')?.querySelector('.hint-inline')?.textContent ?? '',
  })`));
  if (!/^Bachelor’s: Notre Dame CSE · Graduate degree before this program: none/.test(ndOnly.line) || ndOnly.rows.length > 0 || ndOnly.skip || ndOnly.skipped || / Previous rows/.test(ndOnly.hint) || !/earlier Notre Dame degree on it\.$/.test(ndOnly.hint)) {
    throw new Error('a Notre Dame bachelor’s and no earlier graduate degree: the Notre Dame row is the one transcript — no Skip, no "Skipped", no Previous rows named: ' + JSON.stringify(ndOnly));
  }
  await s.shotElement('nd-only-transcript', '#transcripts');
  console.log('  a Notre Dame bachelor’s and no earlier graduate degree: no Previous row, and the Notre Dame row offers no Skip (the saved one ignored)');
  console.log('  opening notice: focus inside, Tab contained, Escape never closes it, the earlier-degrees questions one family at a time, focus kept, Enter does nothing until the button is live and then continues like it; on a new record the Notre Dame import is the next step; after Skip, the first earlier transcript; the earlier-degrees questions are on the page, the completing answer makes Done the next step, Done gives way to a summary and makes the first empty row the next step; the previous-transcript Imports wait for Done');
}

// A turn of the mouse wheel BESIDE a dialog's card scrolls the dialog, and
// never the page beneath (DGS 2026-12-08: "I must place my mouse cursor inside
// the 'Before you continue' box to scroll. If outside, the whole invisible page
// in the background is scrolling. This is confusing. Fix it."). In a window
// 700 px high, where the dialog is taller than the window, the wheel 40 px
// from the window's left edge moves the dialog and leaves the page where it
// was; turned again at the dialog's end, the page still stays put. A real
// wheel through the browser's own input (Input.dispatchMouseEvent and its
// WebKit and Firefox translations), not a scroll set by script: the bug was
// in where the browser sends the wheel. Skipped where the driver has no wheel
// (real Safari).
async function checkWheelBesideDialog(s, selector, label) {
  const sel = JSON.stringify(selector);
  const read = () => s.evalJs(`JSON.stringify((() => { const d = document.querySelector(${sel}); return { pageY: Math.round(window.scrollY), dialogY: Math.round(d.scrollTop), room: d.scrollHeight - d.clientHeight, cardLeft: Math.round(d.querySelector('.consent-box').getBoundingClientRect().left) }; })())`).then(JSON.parse);
  const wheel = (deltaY) => s.send('Input.dispatchMouseEvent', { type: 'mouseWheel', x: 40, y: 350, deltaX: 0, deltaY });
  await s.setViewport({ width: 1400, height: 700 });
  try {
    await s.evalJs(`document.querySelector(${sel}).scrollTop = 0`);
    await s.settle();
    const before = await read();
    if (before.room < 100 || before.cardLeft < 80) throw new Error(`${label}: at 1400×700 the dialog should be taller than the window, its card clear of the point the wheel turns at — the check would prove nothing: ` + JSON.stringify(before));
    try {
      await wheel(240);
    } catch (e) {
      if (!/no translation/.test(String(e?.message ?? e))) throw e;
      console.log(`  ${label}: the wheel beside the card — skipped, this engine's driver turns no wheel`);
      return;
    }
    // A wheel may scroll smoothly: wait for the dialog to move (up to 3 s).
    await s.waitFor(`document.querySelector(${sel}).scrollTop > 0 || Math.round(window.scrollY) !== ${before.pageY}`, 3000).catch(() => {});
    await s.settle(300);
    const after = await read();
    if (after.dialogY <= 0 || after.pageY !== before.pageY) throw new Error(`${label}: the wheel beside the card must scroll the dialog and leave the page where it was: ` + JSON.stringify({ before, after }));
    await s.evalJs(`document.querySelector(${sel}).scrollTop = 1e6`);
    await s.settle();
    await wheel(600);
    await s.settle(600);
    const end = await read();
    if (end.pageY !== before.pageY) throw new Error(`${label}: the wheel at the dialog's end scrolled the page beneath: ` + JSON.stringify({ before, end }));
    console.log(`  ${label}: the wheel beside the card scrolls the dialog (${after.dialogY} px), the page stays at ${before.pageY} px, even past the dialog's end`);
  } finally {
    await s.setViewport({ width: 1400, height: 1900 });
  }
}

// 1b. The first screen belongs to the work, not the preamble (blue-team B1,
// 2026-09-18). At 708×937 the "1. Transcripts — START HERE" heading sat at
// y=944 and the first Import button at y=1104, and the first nineteen
// interactive elements included no data-entry control at all.
async function checkFirstScreen(s, baseUrl) {
  await s.setViewport({ width: 708, height: 937 });
  // A FIRST visit is what B1 measured: no record, so nothing to summarise.
  await s.open(baseUrl, '.transcript-upload');
  // B1 measured the page as it opens, at the top: the harness's answers
  // (the notice, the earlier degrees) each highlight a next step, which
  // scrolls (DGS 2026-10-17) — back to the top for the measurement.
  await s.evalJs('window.scrollTo(0, 0)');
  await s.settle();
  const first = JSON.parse(await s.evalJs(`JSON.stringify((() => {
    const start = [...document.querySelectorAll('h2')].find((h) => /START HERE/.test(h.textContent ?? ''));
    const importBtn = document.querySelector('[data-key="import.nd"]');
    const focusable = [...document.querySelectorAll('a[href], button, input, select, textarea')]
      .filter((n) => n.offsetParent !== null && !n.closest('.skip-link') && n.tabIndex >= 0); // a radio group's unchosen buttons are not tab stops
    const firstEntry = focusable.findIndex((n) => /^(import\.|course\.new\.|standing\.|courses\.|program\.)/.test(n.dataset?.key ?? ''));
    return {
      startHereTop: Math.round(start?.getBoundingClientRect().top ?? -1),
      importTop: Math.round(importBtn?.getBoundingClientRect().top ?? -1),
      firstEntryIndex: firstEntry,
      contactAtEnd: !!document.querySelector('footer .contact-card'),
      contactInMasthead: !!document.querySelector('.masthead .contact-card'),
      noticeLines: document.querySelectorAll('.notice-strip .notice-line').length,
    };
  })())`));
  console.log('  first screen at 708×937:', JSON.stringify(first));
  if (first.importTop < 0 || first.importTop > 937) throw new Error('the first import control must be on the first screen: ' + first.importTop);
  // Seven focusables preceded the first import control once the program tabs
  // left the masthead (DGS 2026-09-22): three masthead links, Load example
  // (gone since 2026-10-17, so one fewer now), Reset, and the two notice
  // strips' Details. The tools row has since gained
  // Send summary (DGS 2026-09-22) and Save / Load / Print (DGS 2026-09-24),
  // at the DGS's request; the skip link still jumps straight to the inputs.
  // The Auto · Light · Dark switch (night mode, DGS 2026-10-04) is one more —
  // one tab stop, an ARIA radio group, so 12. "Simulate a future semester"
  // in the tools row (simulation mode, DGS 2026-10-09) makes it 13, and the
  // University's mark, a link to nd.edu by its rules (DGS 2026-12-22), 14.
  if (first.firstEntryIndex < 0 || first.firstEntryIndex > 14) {
    throw new Error('a data-entry control must come early in the tab order, not 20th: ' + first.firstEntryIndex);
  }
  if (first.contactInMasthead || !first.contactAtEnd) throw new Error('the who-to-contact card belongs at the end: ' + JSON.stringify(first));
  // Two strips since 2026-09-19 (DGS: red for alpha, green for privacy), one line each.
  if (first.noticeLines !== 2) throw new Error('the notices collapse to one line each above the fold: ' + first.noticeLines);
  await s.shot('first-screen-708');
  await s.setViewport({ width: 1400, height: 1900 });
}

// 2. Focus survives the re-render that every change triggers.
async function checkFocusPreserved(s) {
  // The standing card's radio groups left with the earlier-degrees questions
  // (DGS 2026-09-22); the §3.4 option radios exist only for the MSCSE, so the
  // radio half of this check uses the report's attestation checkboxes below
  // and the milestones' date fields: focus then type, re-render, focus stays.
  await s.evalJs(`(() => { const d = document.querySelector('[data-key="milestone.advisorName"]'); d.focus(); d.value = 'Prof. Focus'; d.dispatchEvent(new Event('change')); })()`);
  await s.settle();
  const nameKey = await s.evalJs(`document.activeElement?.dataset?.key ?? ''`);
  if (nameKey !== 'milestone.advisorName') throw new Error('focus check: focus left the text field after the change — now on ' + nameKey);
  await key(s, 'Tab', 'Tab', 9);
  const next = await s.evalJs(`document.activeElement?.dataset?.key ?? document.activeElement?.tagName`);
  if (next === 'milestone.advisorName' || next === 'BODY') throw new Error('focus check: Tab after the change did not move on — ' + next);
  // Put the example's advisor back: the copy-dialog check later names them.
  await s.evalJs(`(() => { const d = document.querySelector('[data-key="milestone.advisorName"]'); d.value = 'Prof. Example'; d.dispatchEvent(new Event('change')); })()`);
  await s.settle();
  // A checkbox: focus then click (the page re-renders), focus must stay put.
  // (The click itself is synchronous through evalJs, so there is nothing to
  // wait FOR here — unlike the radio above, whose key event arrives
  // asynchronously. The wait stays.)
  await s.evalJs(`const cb = document.querySelector('[data-key^="attest."]'); cb.focus(); cb.click();`);
  await s.settle();
  const cbKey = await s.evalJs(`document.activeElement?.dataset?.key ?? ''`);
  if (!cbKey.startsWith('attest.')) throw new Error('focus check: focus left the checkbox after the change — now on ' + cbKey);
  console.log('  focus is preserved across re-renders (text field, checkbox); Tab continues from the same control');
}

// 2b. Typing with real key presses (red-team RT-130, RT-131, RT-136). A date
// box is typed part by part, and Chrome fires change at every valid date on
// the way (the first year digit makes 0002-…): the page saved and rebuilt the
// box under the caret, so the next digits landed in the month and a date
// nobody typed was stored. A box that commits on its way out (Tab, a click)
// rebuilt the page while focus was moving, which dropped focus to <body> or
// swallowed the click. Now a typed date waits in its box and is drawn, and
// saved, when the box is left or Enter is pressed; a box left with Tab hands
// focus to the next control; a click that leaves a box lands; nothing throws.
async function checkRealTyping(s) {
  // A date's parts as a person types them: Chrome and Firefox move on to the
  // next part by themselves; Safari's engine waits for a separator.
  const separators = process.env.E2E_BROWSER === 'webkit' || process.env.E2E_BROWSER === 'safari';
  const date = (mm, dd, yyyy) => (separators ? `${mm}/${dd}/${yyyy}` : `${mm}${dd}${yyyy}`);
  await s.evalJs(`window.__typingErrors = []; window.addEventListener('error', (e) => window.__typingErrors.push(String(e.message)))`);
  const focused = () => s.evalJs(`document.activeElement?.dataset?.key ?? document.activeElement?.tagName`);
  const BOX = '[data-key="milestone.advisorIdentified"]';
  const was = await s.evalJs(`document.querySelector('${BOX}').value`);
  await s.evalJs(`(() => { const b = document.querySelector('${BOX}'); b.blur(); b.focus(); })()`);
  await typeKeys(s, date('10', '15', '2025')); // the en-US order of the box's parts
  await s.settle();
  if ((await focused()) !== 'milestone.advisorIdentified') throw new Error('focus left the date box while it was typed — now on ' + (await focused()));
  const inTheBox = await s.evalJs(`document.querySelector('${BOX}').value`);
  if (inTheBox !== '2025-10-15') throw new Error(`typing 10/15/2025 into a milestone date box left ${JSON.stringify(inTheBox)} in it`);
  const after = await tabOut(s, 'milestone.advisorIdentified');
  const stored = (await storedRecord(s))?.milestones?.advisorIdentified;
  if (stored !== '2025-10-15') throw new Error(`typing 10/15/2025 into a milestone date box stored ${JSON.stringify(stored)}`);
  const onward = await s.evalJs(`(() => { const a = document.activeElement; return a !== document.body && !!(document.querySelector('${BOX}').compareDocumentPosition(a) & Node.DOCUMENT_POSITION_FOLLOWING); })()`);
  if (!onward) throw new Error('Tab out of the typed date box did not reach the next control — now on ' + after);
  if (!(await s.evalJs(`document.querySelector('${BOX}').value === '2025-10-15'`))) throw new Error('the page drawn after the date box was left does not show the typed date');
  // The probation letter's date (RT-130), a rare case behind two selectors:
  // typed, then Enter draws it with focus kept in the box.
  const PROBATION = '[data-key="standing.probation"]';
  await s.evalJs(`(() => { for (const k of ['rare.special', 'rare.probation']) { const d = document.querySelector('[data-key="' + k + '"]'); if (d) d.open = true; } document.querySelector('${PROBATION}').focus(); })()`);
  await typeKeys(s, date('06', '01', '2027'));
  await key(s, 'Enter', 'Enter', 13);
  await s.settle(300);
  const probation = (await storedRecord(s))?.probationLetterDeadline;
  if (probation !== '2027-06-01') throw new Error(`typing 06/01/2027 and Enter in the probation letter's date stored ${JSON.stringify(probation)}`);
  if ((await focused()) !== 'standing.probation') throw new Error('Enter in the typed date box moved focus — now on ' + (await focused()));
  // One part of a stored date edited (RT-130: 2 8 into the day of 2027-06-01
  // stored 2027-08-02): the day becomes 28 and nothing else moves.
  await key(s, 'ArrowRight', 'ArrowRight', 39); // month → day
  await typeKeys(s, '28');
  await tabOut(s, 'standing.probation');
  const edited = (await storedRecord(s))?.probationLetterDeadline;
  if (edited !== '2027-06-28') throw new Error(`typing 28 into the day of 2027-06-01 stored ${JSON.stringify(edited)}`);
  // A text box left with Tab (RT-136): the value saved, and focus on the
  // control Tab goes to — the one it reaches when nothing was typed.
  const GPA = '[data-key="courses.gpa"]';
  await s.evalJs(`document.querySelector('${GPA}').focus()`);
  await key(s, 'Tab', 'Tab', 9);
  const nextAfterGpa = await focused();
  const gpaWas = await s.evalJs(`document.querySelector('${GPA}').value`);
  await s.evalJs(`(() => { const g = document.querySelector('${GPA}'); g.focus(); g.select(); })()`);
  await typeKeys(s, '3.64');
  await key(s, 'Tab', 'Tab', 9);
  await s.settle(300);
  const gpaNext = await focused();
  if ((await storedRecord(s))?.gpa !== 3.64) throw new Error('the GPA typed and left with Tab was not saved');
  if (gpaNext !== nextAfterGpa) throw new Error(`Tab out of the typed GPA box went to ${gpaNext}, not ${nextAfterGpa}`);
  // A text box left by clicking a tick (RT-136): the name is saved AND the
  // click lands — one click, not two.
  const NAME = '[data-key="milestone.advisorName"]';
  const TICK = '[data-key^="attest."]';
  const nameWas = await s.evalJs(`document.querySelector('${NAME}').value`);
  const tickWas = await s.evalJs(`document.querySelector('${TICK}').checked`);
  await s.evalJs(`(() => { const d = document.querySelector('${NAME}'); d.scrollIntoView({ block: 'center' }); d.focus(); d.select(); })()`);
  await typeKeys(s, 'Prof Typed');
  await clickAt(s, TICK);
  await s.settle(300);
  if ((await storedRecord(s))?.milestones?.advisorName !== 'Prof Typed') throw new Error('the advisor name typed before a click elsewhere was not saved');
  if ((await s.evalJs(`document.querySelector('${TICK}').checked`)) === tickWas) throw new Error('the click that left the typed name box did not tick the box it landed on');
  const errors = await s.evalJs(`window.__typingErrors`);
  if (errors.length > 0) throw new Error('typing threw: ' + errors.join(' | '));
  // Put the record back as the later checks expect it (one programmatic change each).
  await s.evalJs(`(() => {
    const set = (sel, v) => { const d = document.querySelector(sel); d.focus(); d.value = v; d.dispatchEvent(new Event('change')); };
    set('${BOX}', '${was}');
    set('${PROBATION}', '');
    set('${GPA}', '${gpaWas}');
    set('${NAME}', ${JSON.stringify(nameWas)});
    const t = document.querySelector('${TICK}'); if (t.checked !== ${tickWas}) t.click();
  })()`);
  await s.settle();
  console.log('  typed with real key presses: a date box keeps the date typed until it is left or Enter is pressed, Tab out of a typed box reaches the next control, and a click out of one lands');
}

/** "Not answered" on a kept non-degree answer (red-team RT-299, 2026-12-10):
 * the Academic Code §2.3 question stays on the page while an answer is on
 * file, though no course depends on it; "Not answered" takes it away, and
 * focus fell to the page — the next Tab went to "Skip to the report" at the
 * top. Now focus lands on "Special situations?", the control before it: by a
 * real arrow key from Yes and from No (which wraps), and by a click.
 * Invented record. */
async function checkNonDegreeUnanswered(s) {
  // WebKit's arrow keys stop at a radio group's ends (its own radio code has
  // no wrap; Chrome and Firefox wrap): there ArrowDown from No, the last
  // button, must leave everything as it was.
  const wraps = process.env.E2E_BROWSER !== 'webkit' && process.env.E2E_BROWSER !== 'safari';
  const nd = (courseId, season, year, grade) => ({ courseId, credits: 3, term: { season, year }, grade, origin: 'nd' });
  const record = (answer) => ({ schemaVersion: 1, program: 'phd', entryTerm: { season: 'spring', year: 2025 }, priorMs: 'none', bachelorsAwarded: { season: 'fall', year: 2024 }, background: { bachelors: 'elsewhere', graduate: 'none' }, gpa: 3.7, milestones: {}, attestations: {}, ndNonDegree: answer, courses: [nd('CSE 60641', 'spring', 2025, 'A'), nd('CSE 60111', 'fall', 2025, 'B+'), nd('CSE 60321', 'spring', 2026, 'A-')] });
  const after = () => s.evalJs(`JSON.stringify({ focus: document.activeElement?.dataset?.key ?? document.activeElement?.tagName, question: !!document.querySelector('[data-key="standing.ndNonDegree.yes"]'), stored: (() => { const r = JSON.parse(localStorage.getItem('cse-degree-audit/v1/student') ?? 'null'); return (r && (r.student ?? r))?.ndNonDegree ?? null; })() })`).then(JSON.parse);
  for (const [answer, from, how] of [[true, 'yes', 'ArrowUp'], [false, 'no', 'ArrowDown'], [true, 'yes', 'click']]) {
    await loadExampleRecord(s, 'phd', record(answer));
    await s.evalJs(`(() => { const r = document.querySelector('[data-key="standing.ndNonDegree.${from}"]'); r.scrollIntoView({ block: 'center' }); r.focus(); })()`);
    if (how === 'click') await clickAt(s, '[data-key="standing.ndNonDegree."]');
    else await key(s, how, how, how === 'ArrowUp' ? 38 : 40);
    await s.settle(300);
    const seen = await after();
    console.log(`  "Not answered" by ${how} from ${from}:`, JSON.stringify(seen));
    if (!wraps && how === 'ArrowDown') {
      if (seen.stored !== false || !seen.question || seen.focus !== 'standing.ndNonDegree.no') throw new Error('ArrowDown from No, the last radio, changes nothing where a radio group does not wrap: ' + JSON.stringify(seen));
      continue;
    }
    if (seen.stored !== null || seen.question || seen.focus !== 'rare.special.summary') throw new Error(`"Not answered" (${how}) takes the kept question away and leaves focus on "Special situations?" (RT-299): ` + JSON.stringify(seen));
  }
}

/** A date box that holds no date — an impossible one or one typed only in
 * part — is refused, never read as emptied (red-team RT-298, 2026-12-10).
 * One ArrowUp on the month of 2026-05-31 makes 06/31/2026, which the browser
 * reports as an empty value: the stored date was deleted and the research
 * qualifier row turned from Met to In progress (the box the finding used —
 * gone since 2026-12-19; the check drives the advisor's date box, whose card
 * reads Met on the date alone). Now the record keeps the date
 * and an error line under the box says so; a box emptied part by part still
 * removes the date; an impossible date typed into an empty box gets the line
 * too. Chrome reports these dates as impossible; another browser may move the
 * day itself to a real date, which is then saved as any date is. Invented
 * record; the example record goes back on the page at the end. */
async function checkImpossibleDate(s) {
  const separators = process.env.E2E_BROWSER === 'webkit' || process.env.E2E_BROWSER === 'safari';
  // WebKit fires no change for an arrow key's step — only on Enter or on
  // leaving the box (measured 2026-12-10) — so there the refusal comes as the
  // box is left; until then the record still holds its date.
  const refusedOnLeaving = (seen) => separators && seen.bad && seen.line === null;
  const chromium = !process.env.E2E_BROWSER || process.env.E2E_BROWSER === 'chrome' || process.env.E2E_BROWSER === 'opera';
  const nd = (courseId, credits, season, year, grade) => ({ courseId, credits, term: { season, year }, grade, origin: 'nd' });
  await loadExampleRecord(s, 'mscse', { schemaVersion: 1, program: 'mscse', msOption: 'project', entryTerm: { season: 'fall', year: 2025 }, bachelorsAwarded: { season: 'spring', year: 2025 }, priorMs: 'none', background: { bachelors: 'elsewhere', graduate: 'none' }, probationLetterDeadline: '2028-02-29', milestones: { advisorIdentified: '2026-05-31', advisorTtt: 'yes' }, attestations: {}, courses: [nd('CSE 60641', 3, 'fall', 2025, 'A'), nd('CSE 63801', 1, 'fall', 2025, 'S'), nd('CSE 60321', 3, 'spring', 2026, 'A-'), nd('CSE 63802', 1, 'spring', 2026, 'S')] });
  await s.evalJs(`window.__dateErrors = []; window.addEventListener('error', (e) => window.__dateErrors.push(String(e.message)))`);
  const BOX = '[data-key="milestone.advisorIdentified"]';
  const state = (sel, field) => s.evalJs(`JSON.stringify((() => {
    const b = document.querySelector('${sel}');
    const line = document.getElementById(b.dataset.key.replace(/[^\\w-]+/g, '-') + '-error');
    const r = JSON.parse(localStorage.getItem('cse-degree-audit/v1/student') ?? 'null');
    const rec = r && (r.student ?? r);
    return { value: b.value, bad: b.validity.badInput, invalid: b.getAttribute('aria-invalid'), line: line && !line.classList.contains('hidden') ? line.textContent : null, stored: ${field}, pill: document.getElementById('req-shared-advisor')?.querySelector('.pill')?.textContent.trim() ?? null };
  })())`).then(JSON.parse);
  const refusedOrMoved = (seen, onFile, where) => {
    if (seen.bad) {
      const line = onFile ? `That is not a date, so it was not saved — the date on file stays ${onFile}. Correct it, or empty the box to remove that date.` : 'That is not a date, so it was not saved — nothing is on file for this box. Correct it, or empty the box.';
      if (seen.stored !== (onFile || null) || seen.invalid !== 'true' || seen.line !== line) throw new Error(`${where}: an impossible date is refused, the record keeping ${onFile || 'nothing'} (RT-298): ` + JSON.stringify(seen));
    } else if (chromium) throw new Error(`${where}: Chrome reports this date as impossible: ` + JSON.stringify(seen));
    else if (seen.stored !== (seen.value || null)) throw new Error(`${where}: the date the box shows must be the one saved: ` + JSON.stringify(seen));
  };
  // (a) One ArrowUp on the month of a stored date.
  await s.evalJs(`(() => { const b = document.querySelector('${BOX}'); b.scrollIntoView({ block: 'center' }); b.focus(); })()`);
  await key(s, 'ArrowUp', 'ArrowUp', 38);
  await s.settle(200);
  const stored = `rec?.milestones?.advisorIdentified ?? null`;
  const up = await state(BOX, stored);
  console.log('  ArrowUp on the month of 2026-05-31:', JSON.stringify(up));
  if (!refusedOnLeaving(up)) refusedOrMoved(up, '2026-05-31', 'ArrowUp on 05/31');
  else if (up.stored !== '2026-05-31') throw new Error('ArrowUp on 05/31: the record keeps its date while the box is changed (RT-298): ' + JSON.stringify(up));
  if (up.bad && up.pill !== 'Met') throw new Error('the advisor row stays Met while its date is kept (RT-298): ' + JSON.stringify(up));
  if (up.bad && !refusedOnLeaving(up)) await s.shotElement('date-refused', `.field.dated:has(${BOX})`);
  await tabOut(s, 'milestone.advisorIdentified');
  await s.settle(200);
  const left = await state(BOX, stored);
  refusedOrMoved(left, up.bad ? '2026-05-31' : up.stored, 'leaving the box');
  if (refusedOnLeaving(up)) await s.shotElement('date-refused', `.field.dated:has(${BOX})`);
  // (b) Emptied part by part: the date is removed (no change fires from an
  // impossible date to an empty box; leaving it does the work).
  await s.evalJs(`document.querySelector('${BOX}').focus()`);
  for (let i = 0; i < 3; i++) {
    await key(s, 'Backspace', 'Backspace', 8);
    await key(s, 'ArrowRight', 'ArrowRight', 39);
  }
  await tabOut(s, 'milestone.advisorIdentified');
  await s.settle(300);
  const emptied = await state(BOX, stored);
  console.log('  the box emptied part by part:', JSON.stringify(emptied));
  if (emptied.stored !== null || emptied.value !== '' || emptied.bad || emptied.line !== null) throw new Error('a box emptied part by part removes its date, with no error line (RT-298): ' + JSON.stringify(emptied));
  // (c) An impossible date typed into the empty box, then Tab.
  await s.evalJs(`document.querySelector('${BOX}').focus()`);
  await typeKeys(s, separators ? '04/31/2026' : '04312026');
  await tabOut(s, 'milestone.advisorIdentified');
  await s.settle(200);
  const typed = await state(BOX, stored);
  console.log('  04/31/2026 typed into the empty box, then Tab:', JSON.stringify(typed));
  refusedOrMoved(typed, '', 'typed 04/31/2026');
  // (d) The probation letter's 2028-02-29 stepped to 2029.
  const PROBATION = '[data-key="standing.probation"]';
  await s.evalJs(`(() => { for (const k of ['rare.special', 'rare.probation']) { const d = document.querySelector('[data-key="' + k + '"]'); if (d) d.open = true; } const b = document.querySelector('${PROBATION}'); b.scrollIntoView({ block: 'center' }); b.focus(); })()`);
  await key(s, 'ArrowRight', 'ArrowRight', 39);
  await key(s, 'ArrowRight', 'ArrowRight', 39);
  await key(s, 'ArrowUp', 'ArrowUp', 38);
  await s.settle(200);
  let probation = await state(PROBATION, `rec?.probationLetterDeadline ?? null`);
  console.log('  the probation deadline 2028-02-29 stepped to 2029:', JSON.stringify(probation));
  if (refusedOnLeaving(probation)) {
    if (probation.stored !== '2028-02-29') throw new Error('probation 02/29 to 2029: the record keeps its date while the box is changed (RT-298): ' + JSON.stringify(probation));
    await tabOut(s, 'standing.probation');
    await s.settle(200);
    probation = await state(PROBATION, `rec?.probationLetterDeadline ?? null`);
  }
  refusedOrMoved(probation, '2028-02-29', 'probation 02/29 to 2029');
  const errors = await s.evalJs(`window.__dateErrors`);
  if (errors.length > 0) throw new Error('an impossible date threw: ' + errors.join(' | '));
  await loadExampleRecord(s, 'phd'); // the record the next checks expect
  console.log('  an impossible date is refused with the date on file kept; a box emptied part by part removes it');
}

/** In simulation mode a milestone box has no latest date, and Chrome takes a
 * year of up to six digits (red-team RT-301, 2026-12-10): 202704-10-05 was
 * stored, the research deadlines read "Due by mid-Fall NaN" (in the research
 * component's failed-result box — gone since 2026-12-19; the check drives the
 * advisor's date box, left empty in this record), and a saved
 * plan was refused on load. Now a year of more than four digits is refused —
 * nothing reaches the plan, the text stays in its box with a line under it,
 * and it is still there after another change rebuilds the page. Typed with
 * real keys as the finding did. Another browser may stop the year at four
 * digits; then the four-digit date is saved as any date is. Invented record;
 * the next check starts from an empty page. */
async function checkLongYear(s) {
  const separators = process.env.E2E_BROWSER === 'webkit' || process.env.E2E_BROWSER === 'safari';
  const chromium = !process.env.E2E_BROWSER || process.env.E2E_BROWSER === 'chrome' || process.env.E2E_BROWSER === 'opera';
  const nd = (courseId, title, season, year, grade) => ({ courseId, title, credits: 3, term: { season, year }, grade, origin: 'nd' });
  await loadExampleRecord(s, 'mscse', { schemaVersion: 1, program: 'mscse', msOption: 'project', entryTerm: { season: 'fall', year: 2025 }, bachelorsAwarded: { season: 'spring', year: 2025 }, priorMs: 'none', background: { bachelors: 'elsewhere', graduate: 'none' }, gpa: 3.8, milestones: { advisorName: 'Prof. Invented', advisorTtt: 'yes' }, attestations: {}, courses: [nd('CSE 60641', 'Graduate Operating Systems', 'fall', 2025, 'A'), nd('CSE 60111', 'Complexity and Algorithms', 'fall', 2025, 'A-'), nd('CSE 60321', 'Advanced Computer Architecture', 'spring', 2026, 'A'), nd('CSE 60535', 'Computer Vision', 'spring', 2026, 'B+'), nd('CSE 60770', 'Secure Software Engineering', 'fall', 2026, 'IP')] });
  await s.evalJs(`document.querySelector('[data-key="tools.simulate"]').click()`);
  await s.waitFor(`document.querySelector('.simulation-banner')`);
  await s.settle();
  const BOX = '[data-key="milestone.advisorIdentified"]';
  // In the mode a milestone date box has no `max` (U12): a plan is forward-looking (2026-10-09).
  if (await s.evalJs(`document.querySelector('${BOX}').hasAttribute('max')`)) throw new Error('in simulation mode a milestone date box must not stop at today');
  await s.evalJs(`(() => { const b = document.querySelector('${BOX}'); b.scrollIntoView({ block: 'center' }); b.focus(); })()`);
  await key(s, 'ArrowRight', 'ArrowRight', 39);
  await key(s, 'ArrowRight', 'ArrowRight', 39);
  await typeKeys(s, '202704');
  await key(s, 'ArrowLeft', 'ArrowLeft', 37);
  await key(s, 'ArrowLeft', 'ArrowLeft', 37);
  await typeKeys(s, '105');
  await tabOut(s, 'milestone.advisorIdentified');
  await s.settle(300);
  const read = () => s.evalJs(`JSON.stringify((() => {
    const b = document.querySelector('${BOX}');
    const line = document.getElementById('milestone-advisorIdentified-error');
    const sim = JSON.parse(localStorage.getItem('cse-degree-audit/v1/simulation') ?? 'null');
    return { value: b.value, bad: b.validity.badInput, invalid: b.getAttribute('aria-invalid'), line: line && !line.classList.contains('hidden') ? line.textContent : null, stored: sim?.student?.milestones?.advisorIdentified ?? null, nan: document.body.textContent.includes('NaN') };
  })())`).then(JSON.parse);
  const typed = await read();
  console.log('  a six-digit year typed in simulation mode:', JSON.stringify(typed));
  const line = 'That year has more than four digits, so the date was not saved — nothing is on file for this box. Correct the year, or empty the box.';
  const early = 'That year is too early, so the date was not saved — nothing is on file for this box. Correct the year, or empty the box.';
  if (typed.nan) throw new Error('no deadline reads NaN (RT-301): ' + JSON.stringify(typed));
  if (typed.value.length > 10 || chromium) {
    if (typed.value !== '202704-10-05' || typed.stored !== null || typed.invalid !== 'true' || typed.line !== line) throw new Error('a year of more than four digits is refused, kept in its box with its line (RT-301): ' + JSON.stringify(typed));
    // Another change rebuilds the page: the refused text and its line stay.
    await s.evalJs(`(() => { const g = document.querySelector('[data-key="courses.gpa"]'); g.value = '3.7'; g.dispatchEvent(new Event('change')); })()`);
    await s.settle(300);
    const rebuilt = await read();
    if (rebuilt.value !== '202704-10-05' || rebuilt.stored !== null || rebuilt.line !== line || rebuilt.nan) throw new Error('the refused year survives a rebuild (RT-301): ' + JSON.stringify(rebuilt));
  } else if (/^00\d\d-/.test(typed.value)) {
    // Firefox starts the year over past four digits: 202704 reads 0004.
    if (typed.stored !== null || typed.invalid !== 'true' || typed.line !== early) throw new Error('a year a browser started over past four digits is refused as too early (RT-301): ' + JSON.stringify(typed));
  } else if (typed.stored !== (typed.value || null)) throw new Error('the date the box shows must be the one saved: ' + JSON.stringify(typed));
  console.log('  a year of more than four digits is refused and kept in its box across a rebuild; nothing reads NaN');
  // A year typed as one digit reads 0004: refused as too early — the long
  // year's sentence said it had more than four digits (found in Firefox,
  // 2026-12-10). The box is emptied part by part first.
  await s.evalJs(`document.querySelector('${BOX}').focus()`);
  for (let i = 0; i < 3; i++) {
    await key(s, 'Backspace', 'Backspace', 8);
    await key(s, 'ArrowRight', 'ArrowRight', 39);
  }
  await tabOut(s, 'milestone.advisorIdentified');
  await s.settle(300);
  await s.evalJs(`document.querySelector('${BOX}').focus()`);
  await typeKeys(s, separators ? '10/05/4' : '10054');
  await tabOut(s, 'milestone.advisorIdentified');
  await s.settle(300);
  const short = await read();
  console.log('  a one-digit year typed in simulation mode:', JSON.stringify(short));
  if (short.value === '0004-10-05' || chromium) {
    if (short.value !== '0004-10-05' || short.stored !== null || short.invalid !== 'true' || short.line !== early) throw new Error('a year before 100 is refused as too early, not as more than four digits (RT-301): ' + JSON.stringify(short));
  } else if (short.bad) {
    if (short.stored !== null || short.line !== 'That is not a date, so it was not saved — nothing is on file for this box. Correct it, or empty the box.') throw new Error('a year typed only in part is refused (RT-298): ' + JSON.stringify(short));
  } else if (short.stored !== (short.value || null)) throw new Error('the date the box shows must be the one saved: ' + JSON.stringify(short));
  console.log('  a year before 100 is refused as too early');
  await s.evalJs(`localStorage.clear()`);
}

// 2c. An answer in a field that finishes a step highlights the next one, as
// a button does (DGS 2026-10-17: "after student completes each step, highlight
// the next things to do"; field answers "Scroll and focus too"): the advisor
// named → the approval tick is next — ringed, focused, said; the tick given,
// with nothing after it on the page, → the first step still open, the empty
// Previous Undergraduate row this record's earlier degrees opened. The record
// ends as it began.
/** Changes that only take a step off the page leave focus where the student
 * is working (red-team RT-138, 2026-12-10; DECISIONS 2026-12-05: a step a
 * change takes off the page is dropped, not done): the first course typed on
 * a new record keeps the add-course form's focus, ready for the next course;
 * the "Also counts toward my other degree" tick keeps its focus ticked and
 * unticked. (The emptied advisor name is checked in checkNextStepAfterAnswers.) */
/** "Set the exact semester" removes itself: Enter on it puts focus on the
 * semester it reveals, not on the page (red-team RT-149, 2026-12-10). A
 * bachelor's award known only as before a master's transcript's first
 * semester; invented courses at an invented university. */
async function checkSetExactSemester(s) {
  await loadExampleRecord(s, 'phd', {
    schemaVersion: 1,
    program: 'phd',
    entryTerm: { season: 'fall', year: 2025 },
    priorMs: 'completed',
    bachelorsAwarded: { season: 'summer', year: 2021 },
    bachelorsAwardedInferred: { how: 'the first semester on your master’s transcript from Example State University', before: { season: 'fall', year: 2021 } },
    background: { bachelors: 'elsewhere', graduate: 'elsewhere', samePlace: false, finished: true, elsewhereDegree: 'masters' },
    milestones: {},
    attestations: {},
    courses: [
      { courseId: 'CS 6110', title: 'Invented Systems', credits: 3, term: { season: 'fall', year: 2021 }, grade: 'A', origin: 'transfer', institution: 'Example State University', degreeLevel: 'masters' },
      { courseId: 'CS 6220', title: 'Invented Theory', credits: 3, term: { season: 'spring', year: 2022 }, grade: 'A-', origin: 'transfer', institution: 'Example State University', degreeLevel: 'masters' },
      { courseId: 'CSE 60641', title: 'Graduate Operating Systems', credits: 3, term: { season: 'fall', year: 2025 }, grade: 'A', origin: 'nd' },
      { courseId: 'CSE 60111', title: 'Complexity and Algorithms', credits: 3, term: { season: 'spring', year: 2026 }, grade: 'B+', origin: 'nd' },
    ],
  });
  await s.evalJs(`document.querySelector('[data-key="standing.bachelors.exact"]').focus()`);
  await s.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: '\r', unmodifiedText: '\r' });
  await s.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
  await s.settle();
  const at = await s.evalJs(`JSON.stringify({ key: document.activeElement?.dataset?.key ?? document.activeElement?.tagName, gone: !document.querySelector('[data-key="standing.bachelors.exact"]') })`).then(JSON.parse);
  if (!at.gone || at.key !== 'standing.bachelors.season') throw new Error('“Set the exact semester” puts focus on the semester it reveals (RT-149): ' + JSON.stringify(at));
  console.log('  “Set the exact semester”: Enter puts focus on the semester select it reveals');
}

async function checkQuietChanges(s, baseUrl) {
  await s.evalJs(`localStorage.clear()`);
  await s.open(baseUrl);
  const ENTER_ID = 'CSE 60772';
  await s.evalJs(`document.querySelector('[data-key="course.new.id"]').focus()`);
  for (const ch of ENTER_ID) await s.send('Input.dispatchKeyEvent', { type: 'char', text: ch, key: ch, unmodifiedText: ch });
  if (process.env.E2E_BROWSER === 'webkit' || process.env.E2E_BROWSER === 'safari') await s.evalJs(`(() => { const i = document.querySelector('[data-key="course.new.id"]'); i.blur(); i.focus(); })()`);
  await s.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: '\r', unmodifiedText: '\r' });
  await s.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
  await s.waitFor(`[...document.querySelectorAll('table.courses .cid')].some((e) => e.textContent === ${JSON.stringify(ENTER_ID)})`);
  await s.settle(300);
  const first = JSON.parse(await s.evalJs(`JSON.stringify({ focus: document.activeElement?.dataset?.key ?? null, seasonRinged: !!document.querySelector('[data-key="standing.season"]')?.closest('.next-step-ring') || !!document.querySelector('.next-step-ring [data-key="standing.season"]'), entry: JSON.parse(localStorage.getItem('cse-degree-audit/v1/student') || '{}').entryTermInferred ?? null })`));
  console.log('  the first course typed on a new record:', JSON.stringify(first));
  const problems = [];
  if (first.focus !== 'course.new.id' || first.seasonRinged) problems.push('the first typed course finishes no step: focus stays in the add-course form, and the entry semester is not ringed: ' + JSON.stringify(first));
  const record = exampleRecord('phd');
  await loadExampleRecord(s, 'phd', { ...record, concurrentDegree: true, attestations: {} });
  const SHARED = '[data-key$=".sharedWithOtherDegree"]';
  const sharedKey = await s.evalJs(`document.querySelector('${SHARED}')?.dataset.key ?? null`);
  if (!sharedKey) throw new Error('a record with a concurrent degree must offer "Also counts toward my other degree"');
  for (const step of ['ticked', 'unticked']) {
    await s.evalJs(`(() => { const t = document.querySelector('[data-key="${sharedKey}"]'); t.focus(); t.click(); })()`);
    await s.settle(300);
    const now = JSON.parse(await s.evalJs(`JSON.stringify({ focus: document.activeElement?.dataset?.key ?? null, checked: document.querySelector('[data-key="${sharedKey}"]')?.checked ?? null, rings: document.querySelectorAll('.next-step-ring').length, attestations: JSON.parse(localStorage.getItem('cse-degree-audit/v1/student') || '{}').attestations ?? null })`));
    console.log(`  "Also counts toward my other degree" ${step}:`, JSON.stringify(now));
    if (now.focus !== sharedKey || now.checked !== (step === 'ticked') || now.rings !== 0 || JSON.stringify(now.attestations) !== '{}') problems.push(`the other-degree tick ${step} finishes no step: focus stays on it, nothing is ringed or ticked elsewhere: ` + JSON.stringify(now));
  }
  // An advisor named, the tenure question not answered: emptying the name
  // drops that question, which is not answering it.
  await loadExampleRecord(s, 'phd', { ...record, milestones: { advisorName: 'Prof. Invented Person' }, attestations: {} });
  await s.evalJs(`(() => { const d = document.querySelector('[data-key="milestone.advisorName"]'); d.focus(); d.value = ''; d.dispatchEvent(new Event('change')); })()`);
  await s.settle(300);
  const unnamed = JSON.parse(await s.evalJs(`JSON.stringify({ focus: document.activeElement?.dataset?.key ?? null, rings: document.querySelectorAll('.next-step-ring').length, steps: [...document.querySelectorAll('[data-key="report.nextsteps"] li[data-step]')].map((l) => l.dataset.step).slice(0, 3) })`));
  console.log('  the advisor name emptied, its tenure question unanswered:', JSON.stringify(unnamed));
  if (unnamed.focus !== 'milestone.advisorName' || unnamed.rings !== 0) problems.push('emptying the advisor name finishes no step: focus stays in the box, nothing is ringed: ' + JSON.stringify(unnamed));
  if (problems.length > 0) throw new Error(problems.join('\n'));
  console.log('  quiet changes: the first typed course, the other-degree tick and an emptied advisor name leave focus where the student is working');
}

/** The tenure question as the next step is ringed whole — its legend and all
 * three answers — not its first answer alone (red-team RT-176, 2026-12-10);
 * focus is on that first answer. */
async function checkRingedQuestion(s) {
  const record = exampleRecord('phd');
  record.milestones = {};
  await loadExampleRecord(s, 'phd', record);
  await s.evalJs(`(() => { const d = document.querySelector('[data-key="milestone.advisorName"]'); d.focus(); d.value = 'Prof. Invented'; d.dispatchEvent(new Event('change')); })()`);
  const shown = await nextStepShown(s);
  const ring = JSON.parse(await s.evalJs(`JSON.stringify((() => { const r = document.querySelector('.next-step-ring'); return { tag: r?.tagName ?? '', legend: r?.querySelector('legend')?.textContent ?? '', answers: r ? r.querySelectorAll('[data-key^="milestone.advisorTtt."]').length : 0 }; })())`));
  if (ring.tag !== 'FIELDSET' || !ring.legend.startsWith('Is your advisor tenured or tenure-track CSE faculty?') || ring.answers !== 3 || shown.focused !== 'milestone.advisorTtt.yes') throw new Error('the tenure question is ringed whole, focus on its first answer (RT-176): ' + JSON.stringify({ ...ring, focused: shown.focused }));
  console.log('  the tenure question as the next step: the whole question ringed, focus on its first answer');
  await s.shotElement('next-step-question-ringed', '.next-step-ring');
}

/** The list of missing transcripts, in the place of the results (DGS
 * 2026-12-27; src/ui/missing-transcripts.ts): students imported their Notre
 * Dame transcript and did not know that the earlier ones belong on the page.
 * Every other check goes on past it as `open` does; this one takes that back.
 * The record is invented and has its Notre Dame courses only. The transcripts
 * themselves are imported in drive-transcript.mjs (checkListUntilAllIn). */
async function checkMissingTranscripts(s, baseUrl) {
  const UG = 'Previous Undergraduate Transcript';
  const MS = 'Previous Master’s Transcript';
  const ND = 'Current ND Unofficial Ph.D. Transcript';
  const same = (what, got, want) => {
    if (JSON.stringify(got) !== JSON.stringify(want)) throw new Error(`the missing transcripts: ${what}\n   got ${JSON.stringify(got)}\n  want ${JSON.stringify(want)}`);
  };
  /** The page drawn again in the same visit; with `forgotten`, as a visit that has not gone on. */
  const again = async (forgotten) => {
    await s.evalJs(`${forgotten ? goOnWithout(true) + ';' : ''} window.__leaving = true; location.reload()`);
    await s.waitFor(`!window.__leaving && (document.querySelector('.masthead h1') || document.querySelector('.load-card.failed'))`, 60000);
    if (await s.evalJs(`!!document.querySelector('.load-card.failed')`)) {
      await s.evalJs(`document.querySelector('.load-card.failed button.use-saved').click()`);
      await s.waitFor(`document.querySelector('.masthead h1')`);
    }
    await s.settle(300);
  };
  const read = async (panel = '#report .audit') =>
    JSON.parse(await s.evalJs(`JSON.stringify((() => {
      const box = document.querySelector('${panel}');
      const text = (sel) => box?.querySelector(sel)?.textContent.trim() ?? null;
      return {
        head: text('.headline'),
        count: text('.subline'),
        rows: [...(box?.querySelectorAll('.transcript') ?? [])].map((li) => [li.querySelector('.transcript-name').textContent, li.querySelector('.transcript-word').textContent, li.querySelector('button')?.textContent ?? '']),
        go: text('.go-on .btn'),
        note: text('.not-imported'),
        cards: document.querySelectorAll('#report .req').length,
        waits: [...document.querySelectorAll('.btn.inactive[aria-disabled="true"]')].filter((b) => ['tools.print', 'save.copy', 'save.print', 'save.summary'].includes(b.dataset.key)).length,
        focus: document.activeElement?.dataset?.key ?? document.activeElement?.id ?? '',
      };
    })())`));
  const record = exampleRecord('phd');
  record.courses = record.courses.filter((c) => c.origin === 'nd');
  record.background = { bachelors: 'elsewhere', graduate: 'elsewhere', elsewhereDegree: 'masters', samePlace: false, finished: true };
  const added = `Added · ${record.courses.length} courses`;
  await loadExampleRecord(s, 'phd', record);
  await again(true);
  // On a computer: the list where the results would be, and nothing of them.
  const list = await read();
  same('the list stands where the results would', list, {
    head: 'Import all your transcripts to see your results',
    count: '2 of 3 are still missing.',
    rows: [[ND, added, ''], [UG, 'Missing', 'Import'], [MS, 'Missing', 'Import']],
    go: 'Continue without them for now',
    note: null,
    cards: 0,
    waits: 4,
    focus: list.focus,
  });
  await checkNamesHoldLabels(s, 'self-check page with transcripts missing');
  await checkAxe(s, 'self-check page with transcripts missing');
  await s.shot('app-first');
  await checkNightMode(s, 'app-first', 'self-check page with transcripts missing');
  // Each request card says what that means for its requests (DGS 2026-12-27).
  const onRequests = () => s.evalJs(`JSON.stringify(['#dgs-review', '#grad-admin'].map((card) => document.querySelector(card + ' .not-imported')?.textContent ?? null))`).then(JSON.parse);
  const lacks = (facts, button) => ['this request', 'a request'].map((r) => `⚠ ${facts}, this page does not see all your coursework, so ${r} may be incomplete or its button inactive. ${button}`);
  same('the request cards', await onRequests(), lacks(`Not imported yet: ${UG} and ${MS}. Until they are in`, 'Import them'));
  await s.shotElement('dgs-review-missing', '#dgs-review');
  await s.shotElement('grad-admin-missing', '#grad-admin');
  await s.evalJs(`document.querySelector('[data-key="tools.print"]').click()`);
  await s.waitFor(`[...document.querySelectorAll('.toast')].some((t) => t.textContent.includes('Your results are not shown yet: 2 transcripts missing. Import them, or press “Continue without them for now” first.'))`);
  // Its Import is the row's own (the file chooser itself is the browser's).
  same('Import presses the row’s own', await s.evalJs(`(() => {
    let pressed = null;
    const hold = (e) => { const b = e.target.closest?.('[data-key^="ext.import."], [data-key="import.nd"]'); if (b) { pressed = b.dataset.key; e.preventDefault(); e.stopImmediatePropagation(); } };
    window.addEventListener('click', hold, true);
    document.querySelector('#report [data-key="transcripts.import:masters"]').click();
    window.removeEventListener('click', hold, true);
    return pressed;
  })()`), 'ext.import.masters');
  // A row skipped is not waited for.
  await s.evalJs(`document.querySelector('[data-key="ext.skip.bachelors"]').click()`);
  await s.settle(300);
  const skipped = await read();
  same('the request cards, with one skipped', await onRequests(), lacks(`Not imported yet: ${MS}. Until it is in`, 'Import it'));
  same('a skipped row', [skipped.count, skipped.rows, skipped.go], ['1 of 3 is still missing.', [[ND, added, ''], [UG, 'Skipped', ''], [MS, 'Missing', 'Import']], 'Continue without it for now']);
  // On a phone it is at the top too, on the navy panel, and in the bar.
  await s.setViewport({ width: 390, height: 844, mobile: true, deviceScaleFactor: 2 });
  await s.settle(300);
  const top = await read('.summary-mobile');
  same('the top of a phone', [top.head, top.count, top.rows, top.go], [skipped.head, skipped.count, skipped.rows, skipped.go]);
  const phone = JSON.parse(await s.evalJs(`JSON.stringify((() => {
    const box = document.querySelector('.summary-mobile');
    return { shown: box.getBoundingClientRect().height > 0, wide: document.documentElement.scrollWidth, small: [...document.querySelectorAll('.transcripts-first button')].filter((b) => b.getBoundingClientRect().height < 40).map((b) => b.textContent), bar: document.querySelector('.sticky-text').textContent };
  })())`));
  same('on a phone', phone, { shown: true, wide: 390, small: [], bar: '1 transcript missing' });
  await s.shotElement('app-first-phone', '.summary-mobile');
  await s.evalJs(`document.querySelector('[data-key="transcripts.top.without"]').click()`);
  await s.settle(300);
  const onPhone = await read('.summary-mobile');
  const NOTE = `⚠ Not imported yet: ${MS}. Its courses are not in these results. Import itSkipped: ${UG}.`;
  same('Continue on a phone shows the score, with what is not in it', [onPhone.rows, /\d+ of \d+ met/.test(onPhone.head), onPhone.note, await s.evalJs(`document.activeElement?.classList.contains('summary-mobile')`)], [[], true, NOTE, true]);
  if (await s.evalJs(`[...document.querySelectorAll('.toast')].some((t) => t.textContent.includes('not shown yet'))`)) throw new Error('missing transcripts: the results are on the page, and a message still says they are not shown yet');
  await s.shotElement('app-first-phone-continued', '.summary-mobile');
  await s.setViewport({ width: 1280, height: 900 });
  // The results, for the rest of the visit, with the mark that stays.
  await again(true);
  await s.evalJs(`document.querySelector('[data-key="transcripts.without"]').click()`);
  await s.settle(300);
  const on = await read();
  same('Continue shows the results, focus on them', [on.rows, on.cards > 5, on.note, on.waits, on.focus], [[], true, NOTE, 0, 'report']);
  // On a computer the Next steps box floats over the report and may cover that line: it says so first.
  same('the first of the Next steps', await s.evalJs(`document.querySelector('[data-key="report.nextsteps"].floating .next-steps li')?.textContent ?? null`), 'Import your missing transcript — its courses are not in these results.');
  await checkAxe(s, 'self-check page gone on without a transcript');
  await s.shot('app-first-continued');
  await again(false);
  const later = await read();
  same('a reload is the same visit', [later.rows, later.note], [[], NOTE]);
  // What leaves the page says it too: the Print file and the advisor's email.
  const printed = await s.evalJs(`(async () => {
    const make = URL.createObjectURL, click = HTMLAnchorElement.prototype.click;
    let blob;
    URL.createObjectURL = (b) => { blob = b; return make.call(URL, b); };
    HTMLAnchorElement.prototype.click = function () { if (!this.download) click.call(this); };
    try {
      document.querySelector('[data-key="tools.print"]').click();
      for (let i = 0; i < 100 && !blob; i++) await new Promise((r) => setTimeout(r, 100));
      const page = new DOMParser().parseFromString(await blob.text(), 'text/html');
      return page.querySelector('.not-imported')?.textContent ?? null;
    } finally { URL.createObjectURL = make; HTMLAnchorElement.prototype.click = click; }
  })()`);
  same('the Print file', printed, NOTE.replace('Import it', ''));
  await recordCopies(s);
  await s.evalJs(`document.querySelector('[data-key="save.copy"]').click()`);
  await s.waitFor(`document.querySelector('dialog.copy-check[open]')`);
  const email = await copiedMessage(s);
  if (!JSON.stringify(email).includes(`Not imported: ${MS} and ${UG} (I skipped it). Their courses are not in these results.`)) throw new Error('the advisor’s summary must say what is not in it: ' + JSON.stringify(email).slice(0, 900));
  await s.evalJs(`document.querySelector('dialog.copy-check').close()`);
  await s.settle();
  await s.evalJs(`document.querySelector('[data-key="report.notImported.import"]').click()`);
  const led = await nextStepShown(s);
  if (led.focused !== 'ext.import.masters' || led.note !== `Next step: import your ${MS} (highlighted).`) throw new Error('“Import it” leads to the row: ' + JSON.stringify(led));
  for (const card of ['review', 'gradadmin']) {
    await s.evalJs(`document.activeElement?.blur(); document.querySelector('[data-key="${card}.notImported.import"]').click()`);
    const ledFromCard = await nextStepShown(s);
    if (ledFromCard.focused !== 'ext.import.masters') throw new Error(`“Import it” on a request card (${card}) leads to the row too: ` + JSON.stringify(ledFromCard));
  }
  // Nothing missing — no graduate degree before, and the undergraduate one skipped: no warning on either card.
  await loadExampleRecord(s, 'phd', { ...record, background: { bachelors: 'elsewhere', graduate: 'none' } });
  same('the request cards, one missing', await onRequests(), lacks(`Not imported yet: ${UG}. Until it is in`, 'Import it'));
  await s.evalJs(`document.querySelector('[data-key="ext.skip.bachelors"]').click()`);
  await s.settle(300);
  same('the request cards once nothing is missing', await onRequests(), [null, null]);
  // A file whose earlier degrees are not answered, with a course from elsewhere
  // on the review request: one warning there, which says the answers decide
  // about such courses too (UI review, 2026-10-08).
  const elsewhere = { courseId: 'HBR 5200', title: 'Principles of Harbors', credits: 3, term: { season: 'fall', year: 2023 }, grade: 'A', origin: 'transfer', institution: 'Invented State University' };
  await loadExampleRecord(s, 'phd', { ...record, background: undefined, bachelorsAwarded: { season: 'spring', year: 2021 }, courses: [...record.courses, elsewhere] });
  const [forReview, forGradAdmin] = lacks('Your earlier degrees are not answered yet. Until then', 'Answer');
  same('the request cards, the earlier degrees not answered', await onRequests(), [forReview.replace('its button inactive', 'list courses that need no review'), forGradAdmin]);
  same('…the review card says it once', await s.evalJs(`document.querySelectorAll('#dgs-review .not-imported, #dgs-review .hint.warn').length`), 1);
  await s.evalJs(`document.querySelector('[data-key="review.notImported.import"]').click()`);
  const asked = await nextStepShown(s);
  if (asked.focused !== 'earlier.answer') throw new Error('“Answer” on the review card leads to the question: ' + JSON.stringify(asked));
  // A new record: what there is to do, in the report's place; on a phone the
  // Transcripts card comes first, with no list above it (blue-team B1).
  await s.evalJs(`localStorage.clear()`);
  await s.open(baseUrl);
  await again(true);
  const fresh = await read();
  same('a new record', [fresh.count, fresh.rows.map((r) => r[1]), fresh.cards, fresh.focus, await s.evalJs(`!!document.querySelector('.summary-mobile')`)], ['All 4 are still missing.', ['Missing', 'Missing', 'Missing', 'Missing'], 0, 'import.nd', false]);
  await s.evalJs(goOnWithout());
  console.log('  missing transcripts: the list first, on a computer and a phone; Skip, Continue, a reload; the mark on the results, in the Print file and in the advisor’s email');
}

async function checkNextStepAfterAnswers(s) {
  const TICK = '[data-key^="attest.my-advisor-approved-my-coursework"]';
  const wasTicked = await s.evalJs(`document.querySelector('${TICK}').checked`);
  if (wasTicked) await s.evalJs(`document.querySelector('${TICK}').click()`);
  await s.settle();
  // No advisor on record: the name emptied. The date this record still holds
  // identifies nobody on the Ph.D. tab, and has no box there (DGS 2026-12-28).
  if (!(await storedRecord(s))?.milestones?.advisorIdentified || (await s.evalJs(`!!document.querySelector('[data-key="milestone.advisorIdentified"]')`))) throw new Error('the example Ph.D. record holds an advisor date, and its page has no box for one');
  await s.evalJs(`(() => { const d = document.querySelector('[data-key="milestone.advisorName"]'); d.focus(); d.value = ''; d.dispatchEvent(new Event('change')); })()`);
  await s.settle();
  // Emptying the name finishes nothing (red-team RT-138): the tenure question
  // it drops was withdrawn, so focus stays in the box and nothing is ringed.
  const emptied = JSON.parse(await s.evalJs(`JSON.stringify({ focus: document.activeElement?.dataset?.key ?? null, rings: document.querySelectorAll('.next-step-ring').length })`));
  if (emptied.focus !== 'milestone.advisorName' || emptied.rings !== 0) throw new Error('emptying the advisor name must leave focus in the box, ringing nothing: ' + JSON.stringify(emptied));
  if (!(await s.evalJs(`!!document.querySelector('[data-key="report.nextsteps"] li[data-step="advisor.name"]')`))) throw new Error('with no advisor on record, the step to name one must be listed: ' + (await s.evalJs(`JSON.stringify([...document.querySelectorAll('[data-step]')].map((l) => l.dataset.step))`)));
  await s.evalJs(`(() => { const d = document.querySelector('[data-key="milestone.advisorName"]'); d.focus(); d.value = 'Prof. Example'; d.dispatchEvent(new Event('change')); })()`);
  const named = await nextStepShown(s);
  console.log('  the advisor named, the next step:', JSON.stringify(named));
  if (!named.focused.startsWith('attest.my-advisor-approved-my-coursework') || named.note !== 'Next step: Confirm your advisor approved your coursework and tick the box under Approvals.') throw new Error('naming the advisor must make the approval tick the next step: ' + JSON.stringify(named));
  await s.shot('next-step-after-an-answer');
  await s.evalJs(`(() => { const t = document.querySelector('${TICK}'); t.focus(); t.click(); })()`);
  const wrapped = await nextStepShown(s);
  console.log('  the tick given, the next step:', JSON.stringify(wrapped));
  if (wrapped.focused !== 'ext.import.bachelors' || wrapped.note !== 'Next step: import your Previous Undergraduate Transcript (highlighted).') throw new Error('with nothing after the tick, the first step still open is next: ' + JSON.stringify(wrapped));
  if (!wasTicked) await s.evalJs(`document.querySelector('${TICK}').click()`);
  await s.settle();
  console.log('  a field answer that finishes a step: the next one is ringed, focused and said; with nothing after it, the first still open');
}

/** The course pages by degree (DGS 2026-12-29): the page that asks, and each degree's own,
 * whose tables have fewer columns than the one with both. */
async function checkByDegree(s, baseUrl) {
  const listed = '.course-rules tbody tr';
  for (const [path, name, shows] of [
    ['courses.html?', 'courses-question', '.degree-question'],
    ['courses.html?view=phd&', 'courses-phd', listed],
    ['courses.html?view=mscse&', 'courses-mscse', listed],
    ['courses-non-cse.html?view=mscse&', 'courses-non-cse-mscse', listed],
    ['courses-non-nd.html?view=phd&q=university&', 'courses-non-nd-phd', listed],
    ['courses-non-nd.html?view=mscse&q=university&', 'courses-non-nd-mscse', listed],
  ]) {
    const ready = `!!document.querySelector('${shows}')`;
    await s.setViewport({ width: 1400, height: 1900 });
    await s.open(new URL(path, baseUrl).href, shows);
    await checkNamesHoldLabels(s, `${name} page`);
    await checkWordsKeptWhole(s, `${name} page`, name, [1000, 390, 320]);
    await checkAxe(s, `${name} page`);
    await checkNightMode(s, name, `${name} page`);
    for (const width of [320, 390, 820]) await checkPhone(s, `${name}-${width}`, ready, width);
    await s.setViewport({ width: 1400, height: 1900 });
    await s.open(new URL(`${path}embed=1`, baseUrl).href, shows);
    await checkAxe(s, `${name} page, embed mode`);
    for (const width of [360, 700]) await checkPhone(s, `${name}-embed-${width}`, ready, width);
  }
}

// 3. No sideways scrolling at a phone (390) or tablet-portrait (820) width.
// 3b. The page FILLS a wide window (DGS 2026-09-09): it used to stop at
// 1240 px and centre, leaving a monitor half empty. Both columns grow with it.
export async function checkWide(s, page, readyExpr, width = 2200) {
  await s.setViewport({ width, height: 1200 });
  await s.waitFor(readyExpr);
  await s.settle(250);
  const m = JSON.parse(await s.evalJs(`JSON.stringify((() => {
    const app = document.getElementById('app');
    const lay = document.querySelector('.layout');
    return {
      app: Math.round(app.getBoundingClientRect().width),
      cols: lay ? getComputedStyle(lay).gridTemplateColumns.split(' ').map((c) => Math.round(parseFloat(c))) : [],
      overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    };
  })())`));
  // Padding is 20 px a side, so a fluid page is within 40 px of the window.
  if (m.app < width - 44) throw new Error(`${page} at ${width} px does not fill the window: #app is ${m.app} px`);
  if (m.overflow > 0) throw new Error(`${page} at ${width} px scrolls sideways`);
  if (page === 'app' && !(m.cols.length === 2 && m.cols[1] > 480)) {
    throw new Error('the inputs column must grow with the window, not stay at its minimum: ' + JSON.stringify(m.cols));
  }
  console.log(`  ${page} fills a ${width} px window (#app ${m.app} px${m.cols.length === 2 ? `, columns ${m.cols.join(' + ')}` : ''})`);
}

export async function checkPhone(s, page, readyExpr, width = 390) {
  const height = width < 600 ? 844 : 1180;
  await s.setViewport({ width, height, mobile: true });
  await s.waitFor(readyExpr);
  await s.settle(250);
  const m = JSON.parse(
    await s.evalJs(`JSON.stringify({ scrollW: document.documentElement.scrollWidth, clientW: document.documentElement.clientWidth, wide: [...document.querySelectorAll('body *')].filter(e => e.getBoundingClientRect().right > ${width + 1} && getComputedStyle(e).position !== 'fixed').slice(0, 5).map(e => e.tagName + '.' + String(e.className).slice(0, 30)) })`),
  );
  await s.shot(`${width < 600 ? 'phone' : 'tablet'}-${page}`);
  if (m.scrollW > m.clientW) throw new Error(`${page} at ${width} px scrolls sideways (${m.scrollW} > ${m.clientW}); widest: ${m.wide.join(', ')}`);
  // Toasts sit above the floating boxes (blue-team review 2026-10-17, U16 and
  // forms-5): below 1121 px the stack is lifted by the boxes' measured
  // heights — on a phone that is the folded Next steps bar and the warnings
  // box above the score bar. A toast is put in the stack for the measurement
  // and taken out again: whether one of the page's own is still up depends
  // on timing.
  if (page === 'app') {
    const lift = JSON.parse(await s.evalJs(`JSON.stringify((() => {
      const stack = document.querySelector('.toast-stack');
      const t = document.createElement('div');
      t.className = 'toast show';
      t.textContent = 'Next step: a toast as long as the longest note the page shows on a phone, for the measurement.';
      stack.append(t);
      const r = t.getBoundingClientRect();
      t.remove();
      const tops = [...document.querySelectorAll('.attention.floating, .warnings.floating')].map((b) => Math.round(b.getBoundingClientRect().top));
      return { bottom: Math.round(r.bottom), boxesTop: tops.length ? Math.min(...tops) : null, boxes: tops.length, hasFloats: document.documentElement.classList.contains('has-floats') };
    })())`));
    if (lift.boxes === 0 || !lift.hasFloats) throw new Error(`expected the floating boxes on the ${width} px page: ` + JSON.stringify(lift));
    if (lift.bottom > lift.boxesTop) throw new Error(`at ${width} px a toast must sit above the floating boxes: ` + JSON.stringify(lift));
    console.log(`  toasts clear of the floating boxes at ${width} px: toast bottom ${lift.bottom}, boxes from ${lift.boxesTop}`);
  }
  // The schedule tables keep a course on one line at desk widths. On a phone
  // the same table is a stack of cards, and a title that cannot wrap runs past
  // the card and drags the page sideways (DGS 2026-09-09, iPhone 14 Pro).
  // Only below the 860 px card breakpoint: above it the table is a real table
  // inside a horizontal scroller, where running past the card is what the
  // scroller is FOR (2026-09-16).
  if (page.startsWith('courses') && width <= 860) {
    // tbody only: the header row is visually hidden with the clip() pattern, so
    // it keeps a wide geometry that nobody can see.
    const spill = await s.evalJs(`JSON.stringify([...document.querySelectorAll('.schedule-table tbody td, .schedule-table tbody th')]
      .filter((c) => { const card = c.closest('.ov-card'); return card && c.getBoundingClientRect().right > card.getBoundingClientRect().right + 1; })
      .slice(0, 3).map((c) => (c.textContent || '').trim().slice(0, 40)))`);
    const out = JSON.parse(spill);
    if (out.length > 0) throw new Error(`a schedule cell runs past its card at ${width} px: ${out.join(' | ')}`);
  } else if (page.startsWith('courses')) {
    // Above the card breakpoint the schedule tables fit their card with every
    // column in view — no sideways scroll, as in All courses (DGS 2026-09-29).
    // The 980 px floor and the one-line titles used to overflow a 1,030 px card.
    const scrollers = JSON.parse(await s.evalJs(`JSON.stringify([...document.querySelectorAll('.schedule-overview .table-scroll')].map((d) => ({ client: d.clientWidth, scroll: d.scrollWidth })))`));
    const wide = scrollers.filter((d) => d.scroll > d.client);
    if (wide.length > 0) throw new Error(`a schedule table scrolls sideways at ${width} px: ${JSON.stringify(wide)}`);
    if (scrollers.length > 0) console.log(`  schedule tables fit their cards at ${width} px (${scrollers.map((d) => d.scroll + '/' + d.client).join(', ')})`);
  }
  if (width < 600 && page === 'app') {
    // Usability pass 2026-09-08: one field per line in the add-a-course form,
    // a real touch target on every control that changes the record, and the
    // status word on ONE edge down the report instead of five.
    const phone = JSON.parse(await s.evalJs(`JSON.stringify((() => {
      const round = (n) => Math.round(n);
      const small = [...document.querySelectorAll('[data-key^="import."], [data-key^="ext.import."], .radios .radio, .attest')]
        .map((e) => ({ k: e.dataset.key ?? e.className, h: round(e.getBoundingClientRect().height) }))
        .filter((x) => x.h > 0 && x.h < 40);
      const row1 = document.querySelector('.course-form .row1');
      return {
        row1Tracks: row1 ? getComputedStyle(row1).gridTemplateColumns.split(' ').length : 0,
        cardPad: getComputedStyle(document.querySelector('.card')).paddingLeft,
        small,
        // The status word sits under its title, on the title's own left edge (DGS 2026-12-22, D4).
        pills: [...document.querySelectorAll('.req-head .pill')].map((p) => { const t = p.closest('.req-head').querySelector('.req-title').getBoundingClientRect(); const b = p.getBoundingClientRect(); return { x: round(b.left - t.left), under: b.top >= t.bottom - 1 }; }),
      };
    })())`));
    console.log('  phone ergonomics:', JSON.stringify({ ...phone, pills: phone.pills.length }));
    if (phone.row1Tracks !== 1) throw new Error(`the add-a-course form must be one field per line on a phone (${phone.row1Tracks} tracks)`);
    if (phone.cardPad !== '12px') throw new Error('the phone card padding rule is dead again: ' + phone.cardPad);
    if (phone.small.length > 0) throw new Error('touch targets under 40 px: ' + JSON.stringify(phone.small));
    if (phone.pills.length < 3 || phone.pills.some((p) => p.x !== 0 || !p.under)) throw new Error('the status word must sit under its title, on the same left edge: ' + JSON.stringify(phone.pills));
    // The folds' one-line summaries are 40 px tall on a phone, like every
    // other control (blue-team review 2026-10-17, U13), and the Milestones
    // card — where most of them are — is seen at phone width each run.
    const folds = JSON.parse(await s.evalJs(`JSON.stringify((() => { const all = [...document.querySelectorAll('details.rare > summary, details.policy-fold > summary, .req .req-more > summary')].filter((e) => e.getClientRects().length > 0); return { n: all.length, short: all.map((e) => [e.textContent.trim().slice(0, 40), Math.round(e.getBoundingClientRect().height)]).filter(([, h]) => h < 40), marker: all.length > 0 ? getComputedStyle(all[0]).display : '' }; })())`));
    if (folds.n < 3) throw new Error('expected the rare, policy and more folds on the phone page: ' + JSON.stringify(folds));
    if (folds.short.length > 0) throw new Error('fold summaries under 40 px on a phone: ' + JSON.stringify(folds.short));
    if (folds.marker === 'flex') throw new Error('a fold summary keeps its ▶ marker: display: flex on a <summary> drops it');
    await s.shotElement('phone-milestones', '#milestones');
    console.log(`  ${folds.n} fold summaries at 40 px or more on the phone page; Milestones card shot`);
  }
  console.log(`  ${width < 600 ? 'phone' : 'tablet'} width (${width} px), ${page} page: no horizontal scrolling`);
  await s.setViewport({ width: 1400, height: 1900 });
}

/** The course list's nine columns where eight still fit (2026-12-26): "DGS
 * reviewed" comes back while a row awaits the DGS's confirmation (2026-09-18),
 * and the design of 2026-12-22 measured eight — on 2026-12-25 a row of the live
 * sheet was left unconfirmed and the framed list scrolled sideways at 1100 px
 * (1153 > 1100). The page is served the snapshot with one CSE row pending, so
 * this does not wait for the live sheet to have one. From 1100 px, where the
 * heading pins to the page and so the table must fit, to the wide window's
 * 1280 px, framed (as checkPhone measures it) and full page with a scroll bar:
 * nothing scrolls sideways and the table stays inside its box. Chrome serves
 * its own sheet (the Fetch domain); WebKit and Firefox measure the live sheet's
 * list when it has a row awaiting the DGS, and say so when it has none. */
async function checkNineColumns(s, baseUrl) {
  const serving = typeof s.serveSheetTabs === 'function';
  let restore = async () => {};
  if (serving) {
    const urls = JSON.parse(readFileSync(new URL('../../data/sheet-urls.json', import.meta.url), 'utf8'));
    const snapshot = JSON.parse(readFileSync(new URL('../../data/snapshot.json', import.meta.url), 'utf8')).csv;
    const gidOf = (tab) => /gid=([0-9]+)/.exec(urls[tab] ?? '')?.[1];
    const [head, ...rows] = parseCsv(snapshot.courses);
    const ID = head.indexOf('course_id'), REVIEWED = head.indexOf('dgs_reviewed');
    const pending = rows.find((r) => /^CSE [0-9]{5}$/.test(r[ID] ?? ''));
    if (ID < 0 || REVIEWED < 0 || !pending) throw new Error('the snapshot has no CSE course row with a dgs_reviewed cell to leave pending');
    pending[REVIEWED] = 'no';
    const tabs = { ...snapshot, courses: serializeCsv([head, ...rows]) };
    restore = await s.serveSheetTabs(Object.fromEntries(Object.entries(tabs).filter(([tab]) => gidOf(tab)).map(([tab, csv]) => [gidOf(tab), csv])));
  }
  try {
    for (const framed of [true, false]) {
      await s.setViewport({ width: 1400, height: 1900 });
      await s.open(new URL(`courses.html?view=all${framed ? '&embed=1' : ''}`, baseUrl).href, '.all-courses table.course-rules');
      for (const width of [1100, 1140, 1180, 1240, 1279, 1280]) {
        await s.setViewport({ width, height: 1180, mobile: framed });
        await s.waitFor(`document.querySelectorAll('.all-courses table.course-rules tbody tr').length > 10`);
        await s.settle(250);
        const m = JSON.parse(await s.evalJs(`JSON.stringify((() => {
          const t = document.querySelector('.all-courses table.course-rules');
          return { cols: t.querySelectorAll('thead th').length, table: t.getBoundingClientRect().width, box: t.closest('.table-scroll').clientWidth, page: document.documentElement.scrollWidth, client: document.documentElement.clientWidth };
        })())`));
        const where = `${framed ? 'framed' : 'on its own page'} at ${width} px`;
        if (!serving && m.cols !== 9) {
          console.log('  nine columns: not measured in this browser, the live sheet has no row awaiting the DGS (Chrome serves one)');
          return;
        }
        if (m.cols !== 9) throw new Error(`with a row awaiting the DGS the course list has nine columns, not ${m.cols} (${where})`);
        if (m.page > m.client) throw new Error(`the nine-column course list scrolls sideways ${where} (${m.page} > ${m.client})`);
        if (m.table > m.box + 1) throw new Error(`the nine-column course list is wider than its box ${where} (${Math.round(m.table)} > ${m.box})`);
        if (framed && width === 1100) {
          await s.evalJs(`document.querySelector('.all-courses table.course-rules').scrollIntoView({ block: 'start' })`);
          await s.settle(150);
          await s.shot('tablet-courses-nine-columns-1100');
        }
      }
    }
    console.log(`  nine columns (a row awaiting the DGS${serving ? '' : ', on the live sheet'}): the course list fits framed and on its own page from 1100 to 1280 px`);
  } finally {
    await restore();
    await s.setViewport({ width: 1400, height: 1900 });
  }
}

// 3b'. A tap on a tablet (blue-team review 2026-10-17, U28). An iPad is wider
// than the 600 px that hides the hover card by CSS, and Safari sends
// mouseenter on a tap — then withholds the click when the handler changed the
// page, so the first tap opened the card and only a second followed the link.
// The page registers the pointer pair only where `(hover: hover)` matches.
// Chrome's touch emulation turns that query off, as an iPad reports it; the
// WebKit and Firefox wrappers have no translation for it and say so, and the
// check is skipped there (the guard is one media query, the same in every
// engine). The page is loaded UNDER the emulation, as an iPad loads it.
async function checkTabletTap(s, baseUrl) {
  try {
    await s.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
  } catch (e) {
    if (!/no translation/.test(String(e?.message ?? e))) throw e;
    console.log('  tablet tap (U28): skipped — this harness engine has no touch emulation; the Chrome run drives it');
    return;
  }
  try {
    await s.setViewport({ width: 820, height: 1180, mobile: true });
    await s.open(new URL('courses.html?view=all', baseUrl).href, '.all-courses table.course-rules');
    const hover = await s.evalJs(`matchMedia('(hover: hover)').matches`);
    if (hover) throw new Error('touch emulation left (hover: hover) on — the tap check cannot tell a finger from a pointer');
    // The hover event a tap sends first: on a touch device it must not open the card.
    const link = JSON.parse(await s.evalJs(`JSON.stringify((() => {
      const a = document.querySelector('.overview:not(.schedule-overview) a.ov-item');
      a.scrollIntoView({ block: 'center' });
      a.dispatchEvent(new MouseEvent('mouseenter'));
      const b = a.getBoundingClientRect();
      return { href: a.getAttribute('href'), x: Math.round(b.left + 10), y: Math.round(b.top + b.height / 2), popHidden: document.getElementById('course-pop').hidden };
    })())`));
    if (!link.popHidden) throw new Error('on a touch device mouseenter opened the hover card — the first tap would open the card instead of following the link');
    await s.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: link.x, y: link.y }] });
    await s.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await s.settle(300);
    const after = JSON.parse(await s.evalJs(`JSON.stringify({ hash: decodeURIComponent(location.hash), popHidden: document.getElementById('course-pop').hidden, focusedLink: document.activeElement?.classList.contains('ov-item') ?? false })`));
    if (after.hash !== link.href) throw new Error(`the FIRST tap must follow the link: landed on ${JSON.stringify(after.hash)}, link ${link.href}`);
    await s.shot('tablet-courses-tap');
    console.log(`  tablet tap (U28): (hover: hover) off → mouseenter opens no card; one tap follows ${link.href}${after.popHidden ? '' : ' (the card then shows for the focused link — the keyboard path, kept)'}`);
  } finally {
    await s.send('Emulation.setTouchEmulationEnabled', { enabled: false });
    await s.setViewport({ width: 1400, height: 1900 });
    await s.open(new URL('courses.html?view=all', baseUrl).href, '.all-courses table.course-rules');
  }
}

// 3c. The narrowest phone, 320 px — also a 1280 px window at 400 % zoom (WCAG
// 1.4.10) — with the example record (cross-browser review, 2026-10-10, the
// same in Chrome, Safari's engine and Firefox): the Next steps pill ran out of
// its line, scrolling the unfolded box and the embedded page sideways; and at
// the end of the page the folded Next steps bar sat over the footer's last
// links (WCAG 2.4.11). The page is loaded AT 320 px, as a phone loads it: the
// box folds when the report renders, not when a window is resized. The end of
// the page is measured folded and unfolded — the room the page leaves follows
// the box (layoutFloats re-measures on Show / Hide).
async function checkNarrowestPhone(s, baseUrl) {
  await s.setViewport({ width: 320, height: 640, mobile: true });
  await s.open(baseUrl, '.masthead h1');
  await s.waitFor(`document.querySelectorAll('table.courses tr').length > 3`);
  await s.settle(250);
  const frame = `new Promise((r) => requestAnimationFrame(() => setTimeout(r, 150)))`;
  const toggle = () => s.evalJs(`(async () => { document.querySelector('.attention.floating .attention-toggle').click(); await ${frame}; return true; })()`);
  const box = JSON.parse(await s.evalJs(`(async () => {
    const b = document.querySelector('.attention.floating');
    if (!b) return JSON.stringify({ missing: true });
    const folded = b.classList.contains('folded');
    if (folded) { b.querySelector('.attention-toggle').click(); await ${frame}; }
    const m = { folded, scroll: b.scrollWidth, client: b.clientWidth };
    if (folded) { b.querySelector('.attention-toggle').click(); await ${frame}; }
    return JSON.stringify(m);
  })()`));
  if (box.missing) throw new Error('expected the floating Next steps box with the example record');
  if (!box.folded) throw new Error('at 320 px the Next steps box must load folded');
  if (box.scroll > box.client) throw new Error(`the unfolded Next steps box scrolls sideways at 320 px (${box.scroll} > ${box.client})`);
  // A focused control stops clear of the bar and the boxes: 24 px more than
  // them at the bottom, 24 px at the top — Firefox does not scroll a control
  // whose top is already inside the padded window (2026-10-10).
  const pad = JSON.parse(await s.evalJs(`JSON.stringify((() => {
    const root = document.documentElement;
    const v = (k) => parseFloat(root.style.getPropertyValue(k)) || 0;
    const cs = getComputedStyle(root);
    return { bottom: parseFloat(cs.scrollPaddingBottom), top: parseFloat(cs.scrollPaddingTop), boxes: v('--float-warnings') + v('--float-steps') };
  })())`));
  if (Math.abs(pad.bottom - (88 + pad.boxes)) > 0.5 || pad.top !== 24) throw new Error('at 320 px a focused control can stop under the bar or the boxes: ' + JSON.stringify(pad));
  // Row 3 ("From another university"): its long "Taken as" choices ran the
  // phone page sideways until its fields could shrink (2026-10-10).
  const row3 = JSON.parse(await s.evalJs(`(async () => {
    const origin = document.querySelector('[data-key="course.new.origin"]');
    const was = origin.value;
    origin.value = 'transfer';
    origin.dispatchEvent(new Event('change', { bubbles: true }));
    await ${frame};
    const shown = [...document.querySelectorAll('.course-form .row3 select')].filter((e) => e.getClientRects().length > 0).length;
    const m = { shown, scroll: document.documentElement.scrollWidth, client: document.documentElement.clientWidth };
    const o = document.querySelector('[data-key="course.new.origin"]');
    o.value = was;
    o.dispatchEvent(new Event('change', { bubbles: true }));
    await ${frame};
    return JSON.stringify(m);
  })()`));
  if (row3.shown < 1) throw new Error('expected row 3 of the add-a-course form with Where = another university');
  if (row3.scroll > row3.client) throw new Error(`with Where = another university the page scrolls sideways at 320 px (${row3.scroll} > ${row3.client})`);
  // Scrolled to the end; every footer link not in a closed fold (Chrome still
  // gives those a box) must be the topmost thing at its own position.
  const atEnd = async (state) => {
    const m = JSON.parse(await s.evalJs(`(async () => {
      window.scrollTo(0, document.documentElement.scrollHeight);
      await ${frame};
      const links = [...document.querySelectorAll('footer.legal a')].filter((a) => a.getClientRects().length > 0 && !a.closest('details:not([open])'));
      const covered = links.filter((a) => {
        const r = a.getClientRects()[a.getClientRects().length - 1];
        if (r.bottom <= 0) return false; // scrolled past, above the screen
        const top = document.elementFromPoint(r.left + Math.min(r.width / 2, 8), Math.max(0, Math.min(r.top + r.height / 2, innerHeight - 1)));
        a.dataset.e2eCoveredBy = top ? String(top.className || top.tagName).slice(0, 40) : 'nothing';
        return !(top && (top === a || a.contains(top)));
      }).map((a) => (a.textContent || '').trim().slice(0, 30) + ' under ' + a.dataset.e2eCoveredBy);
      return JSON.stringify({ links: links.length, covered, steps: getComputedStyle(document.documentElement).getPropertyValue('--float-steps').trim() });
    })()`));
    if (m.links < 1) throw new Error('expected the footer\'s links');
    if (m.covered.length > 0) throw new Error(`at the end of the page (${state}) a floating box covers footer links at 320 px: ${m.covered.join(' | ')}`);
    return m;
  };
  const folded = await atEnd('Next steps folded');
  await s.shot('phone-320-app'); // the end of the page, folded: the footer's last lines clear of the bar
  await toggle();
  const unfolded = await atEnd('Next steps unfolded');
  await toggle();
  await s.evalJs(`window.scrollTo(0, 0)`);
  await s.open(new URL('?embed=1', baseUrl).href, '.masthead h1');
  await s.waitFor(`document.querySelectorAll('table.courses tr').length > 3`);
  await s.settle(250);
  const embed = JSON.parse(await s.evalJs(`JSON.stringify({ scrollW: document.documentElement.scrollWidth, clientW: document.documentElement.clientWidth, pills: document.querySelectorAll('.attention li .pill').length })`));
  await s.shot('phone-320-embed');
  if (embed.pills < 1) throw new Error('expected the Next steps list in the embedded page');
  if (embed.scrollW > embed.clientW) throw new Error(`the embedded page scrolls sideways at 320 px (${embed.scrollW} > ${embed.clientW})`);
  console.log(`  narrowest phone (320 px): Next steps box loads folded, ${box.scroll}/${box.client} px unfolded; footer's ${folded.links} link(s) clear of the floating boxes at the end, folded (room ${folded.steps}) and unfolded (room ${unfolded.steps}); embedded page ${embed.scrollW}/${embed.clientW} px`);
  await s.setViewport({ width: 1400, height: 1900 });
  await s.open(baseUrl, '.masthead h1');
}

// 3d. The floating boxes at desk width (cross-browser review, 2026-10-10): a
// focused control never stops under them (scroll-padding-bottom = 18 px + the
// boxes, measured by layoutFloats), and from 1121 px, where the 440 px boxes
// sit over the report column alone, their room is under that column, not
// under the whole page (it had left up to 355 px of blank after the footer).
async function checkDeskFloats(s) {
  const read = () => s.evalJs(`JSON.stringify((() => {
    const root = document.documentElement;
    const v = (k) => parseFloat(root.style.getPropertyValue(k)) || 0;
    const px = (e, k) => parseFloat(getComputedStyle(e)[k]);
    return {
      boxes: v('--float-warnings') + v('--float-steps'),
      folded: document.querySelector('.attention.floating')?.classList.contains('folded') ?? null,
      scrollPad: px(root, 'scrollPaddingBottom'),
      app: px(document.getElementById('app'), 'paddingBottom'),
      report: px(document.getElementById('report'), 'paddingBottom'),
    };
  })())`).then(JSON.parse);
  const toggle = () => s.evalJs(`(async () => { document.querySelector('.attention.floating .attention-toggle').click(); await new Promise((r) => requestAnimationFrame(() => setTimeout(r, 150))); return true; })()`);
  const seen = [];
  for (const width of [1024, 1440]) {
    await s.setViewport({ width, height: 900, settleMs: 250 });
    for (const state of ['as loaded', 'toggled']) {
      if (state === 'toggled') await toggle();
      const m = await read();
      seen.push(`${width} ${m.folded ? 'folded' : 'open'}: boxes ${m.boxes}, scroll-padding ${m.scrollPad}, #app ${m.app}, #report ${m.report}`);
      if (m.folded === null || m.boxes <= 0) throw new Error(`expected the floating Next steps box at ${width} px: ` + JSON.stringify(m));
      if (Math.abs(m.scrollPad - (18 + m.boxes)) > 0.5) throw new Error(`at ${width} px a focused control can stop under the floating boxes: scroll-padding-bottom ${m.scrollPad}, boxes ${m.boxes}`);
      const wantApp = width >= 1121 ? 60 : 60 + m.boxes;
      const wantReport = width >= 1121 ? m.boxes : 0;
      if (Math.abs(m.app - wantApp) > 0.5 || Math.abs(m.report - wantReport) > 0.5) throw new Error(`at ${width} px the boxes' room is in the wrong place: #app ${m.app} (want ${wantApp}), #report ${m.report} (want ${wantReport})`);
    }
    await toggle(); // as loaded again
  }
  console.log('  desk widths, the floating boxes\' room and focus padding: ' + seen.join('; '));
  await s.setViewport({ width: 1400, height: 1900 });
}

// 4. axe-core: WCAG 2.x A/AA rules plus the landmark best practices.
// Night mode (DGS 2026-10-04, src/ui/theme.ts): the Dark choice turns the
// page dark — <html data-theme="dark">, a dark ground — with every visible
// text still meeting WCAG contrast (axe's color-contrast rule); Auto then puts
// it back (headless browsers report a light device). The choice is saved, so
// a reload stays dark until Auto is picked.
// The dark page is the csedept host theme's navy one (DGS 2026-10-25 — first
// in the WordPress frame, then the full pages too; style-base.css): its page
// colour, a plain link in its gold, a heading in its white — checked on every
// page, full and framed, so a token edit that drifts from the host shows up.
async function checkNightMode(s, page, label, { frame = false } = {}) {
  await s.evalJs(`document.querySelector('[data-key="theme.dark"]').click()`);
  await s.settle();
  const state = JSON.parse(
    await s.evalJs(`JSON.stringify((() => {
      // A link that sets no colour of its own: the host theme's gold in the frame.
      const plain = [...document.querySelectorAll('a[href]')].find((a) => !a.className && a.offsetParent && !a.closest('.contact-card, .masthead .sub, .legal, .banner, .load-note'));
      return {
        theme: document.documentElement.dataset.theme,
        pressed: document.querySelector('[data-key="theme.dark"]').getAttribute('aria-checked'),
        bg: getComputedStyle(document.body).backgroundColor,
        html: getComputedStyle(document.documentElement).backgroundColor,
        link: plain ? getComputedStyle(plain).color : '',
        linkText: plain?.textContent.trim().slice(0, 40) ?? '',
        h2: getComputedStyle(document.querySelector('.masthead h1') ?? document.body).color, // the heading colour (--navy) on both pages, full and framed
      };
    })())`),
  );
  const rgb = (state.bg.match(/\d+/g) ?? []).slice(0, 3).map(Number);
  if (state.theme !== 'dark' || state.pressed !== 'true' || !(rgb.length === 3 && Math.max(...rgb) < 60)) {
    throw new Error('night mode: Dark did not turn the page dark — ' + JSON.stringify(state));
  }
  const where = frame ? 'in the frame' : 'on the full page';
  // On the full page <html> has no background of its own — the body's fills
  // the whole window — so only the frame, which sets both, is checked for it.
  if (state.bg !== 'rgb(9, 27, 52)' || (frame && state.html !== 'rgb(9, 27, 52)')) throw new Error(`night mode ${where}: the page must be the host theme’s navy, rgb(9, 27, 52) — ` + JSON.stringify(state));
  if (state.link !== 'rgb(221, 194, 120)') throw new Error(`night mode ${where}: a plain link must be the host theme’s gold, rgb(221, 194, 120) — ` + JSON.stringify(state));
  if (state.h2 !== 'rgb(255, 255, 255)') throw new Error(`night mode ${where}: headings must be the host theme’s white — ` + JSON.stringify(state));
  console.log(`  night mode ${where}: the host theme’s navy page, white headings, gold links (“${state.linkText}”)`);
  // The course-rules page's next-semester tag (DGS 2026-11-08: "'Spring'27'
  // aren't quite visible in the dark mode"): a lighter blue than the card it
  // sits on, with near-white text — not the card's own navy, which hid it.
  const tag = JSON.parse(await s.evalJs(`JSON.stringify((() => {
    const t = document.querySelector('.pill.sched-next');
    if (!t) return null;
    const card = t.closest('.ov-card') ?? document.body;
    return { bg: getComputedStyle(t).backgroundColor, ink: getComputedStyle(t).color, card: getComputedStyle(card).backgroundColor };
  })())`));
  if (tag) {
    if (tag.bg !== 'rgb(31, 74, 128)' || tag.ink !== 'rgb(216, 231, 252)' || tag.bg === tag.card) throw new Error(`night mode ${where}: the next-semester tag must stand out from its card — ` + JSON.stringify(tag));
    console.log(`  night mode ${where}: the next-semester tag is ${tag.bg} on a ${tag.card} card, its text ${tag.ink}`);
    if (!frame) {
      await s.evalJs(`document.querySelector('.pill.sched-next').closest('.overview').id = 'e2e-qualifier-cards'`);
      await s.shotElement(`${page}-qualifier-dark`, '#e2e-qualifier-cards');
    }
  }
  await s.shot(`${page}-dark`);
  await checkControlEdges(s, `${label}, night mode`);
  if (page === 'app') await checkDarkToast(s);
  await checkAxe(s, `${label}, night mode`);
  await s.evalJs(`document.querySelector('[data-key="theme.auto"]').click()`);
  await s.settle();
  const back = await s.evalJs(`document.documentElement.dataset.theme`);
  // Auto is dark only where the browser forces pages dark (Opera's "Force dark
  // pages", DGS 2026-10-10 — a run with E2E_BLINK_PREFS turning it on): the
  // same probe as src/ui/theme.ts, so a normal run of any engine still expects
  // light, and the forced-dark run expects the page's own dark theme.
  const forced = await s.evalJs(`(() => { const a = document.createElement('a'); a.href = '#'; a.style.cssText = 'position:absolute;left:-9999px;color-scheme:light;color:revert'; document.documentElement.append(a); const c = getComputedStyle(a).color; a.remove(); return c === 'rgb(158, 158, 255)'; })()`);
  if (back !== (forced ? 'dark' : 'light')) throw new Error(`night mode: Auto on a light device ${forced ? 'whose browser forces pages dark must be the page’s own dark theme' : 'must return the page to light'} — ` + back);
  if (forced) console.log('  the browser forces pages dark: Auto shows the page’s own dark theme');
  else await checkControlEdges(s, label);
  console.log(`  night mode: Dark turns the ${label} dark with no contrast violations; Auto returns it to light`);
}

// The frame's Auto follows the device, as the csedept host theme does (DGS
// 2026-10-25; until then it stayed light in the frame). Driven where the
// harness can set the device's light/dark setting — Chrome and WebKit; the
// Firefox and Safari wrappers say they cannot, and the check is skipped there.
// The page is loaded UNDER the setting, as a reader's device loads it, so the
// first-paint script in <head> is what is checked, then a switch while open.
async function checkFrameFollowsDevice(s, url, ready) {
  try {
    await s.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'dark' }] });
  } catch (e) {
    if (!/no translation/.test(String(e?.message ?? e))) throw e;
    console.log('  the frame’s Auto follows the device: skipped — this harness engine cannot set the device’s light/dark setting; the Chrome and WebKit runs drive it');
    return;
  }
  try {
    await s.open(url, ready);
    const first = JSON.parse(await s.evalJs(`JSON.stringify({ theme: document.documentElement.dataset.theme, embed: document.documentElement.classList.contains('embed'), auto: document.querySelector('[data-key="theme.auto"]')?.getAttribute('aria-checked'), bg: getComputedStyle(document.body).backgroundColor })`));
    if (first.theme !== 'dark' || !first.embed || first.auto !== 'true' || first.bg !== 'rgb(9, 27, 52)') throw new Error('on a dark device the frame’s Auto must be the host theme’s navy night page: ' + JSON.stringify(first));
    await s.shot('courses-embed-dark-device');
    await s.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }] });
    await s.settle();
    const back = await s.evalJs(`document.documentElement.dataset.theme`);
    if (back !== 'light') throw new Error('the frame’s Auto must follow the device back to light while open: ' + back);
    console.log('  the frame’s Auto follows the device: dark device → the host theme’s navy page; back to light while open');
  } finally {
    await s.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: '' }] });
  }
}

// ---------- red-team file 11 (accessibility and layout, 2026-12-11) ----------

/** The Remove toast (its text ends "… removed."), as an expression in the page. */
const TOAST_REMOVED = `[...document.querySelectorAll('.toast.has-action')].find((t) => t.textContent.includes(' removed.'))`;
const COURSE_REMOVES = `document.querySelectorAll('table.courses button.remove[data-key^="course."]').length`;
/** Enter on a focused button: Chrome presses it on the key's character (a
 * carriage return), which the plain key() above does not send. */
const pressEnter = (s) =>
  s.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: '\r' }).then(() =>
    s.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 }),
  );

/** In-page colour arithmetic (WCAG relative luminance), for the checks below. */
const COLOUR_JS = `
  const rgba = (c) => { const p = c.slice(c.indexOf('(') + 1, c.indexOf(')')).split(',').map((x) => parseFloat(x)); return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 }; };
  const over = (top, under) => ({ r: top.r * top.a + under.r * (1 - top.a), g: top.g * top.a + under.g * (1 - top.a), b: top.b * top.a + under.b * (1 - top.a), a: 1 });
  const lin = (v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
  const lum = (c) => 0.2126 * lin(c.r) + 0.7152 * lin(c.g) + 0.0722 * lin(c.b);
  const ratio = (x, y) => { const a = lum(x), b = lum(y); return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05); };
  /* The colour an element sits on: its ancestors' backgrounds, composited down to the first opaque one. */
  const ground = (el) => { const stack = []; for (let n = el; n; n = n.parentElement) { const c = rgba(getComputedStyle(n).backgroundColor); if (c.a > 0) { stack.push(c); if (c.a >= 1) break; } } return stack.reverse().reduce((under, top) => over(top, under), { r: 255, g: 255, b: 255, a: 1 }); };
`;

/** Undo from the keyboard (red-team RT-139; WCAG 2.1.1, 2.2.1). The Undo toasts
 * are the page's last tab stops, dozens of Tabs from the row a Remove leaves
 * focus on, and one went in 12 s: Ctrl+Z (⌘Z) outside a text box now presses
 * the newest, and its time stops while focus (or the pointer) is in it. The
 * shortcut is sent as a KeyboardEvent on the focused control — the engines' key
 * translations here carry no modifier — so the page's own handler is what runs;
 * each Remove and the last Undo are real Enter presses. */
async function checkUndoKeys(s) {
  const ctrlZ = `(() => { (document.activeElement ?? document.body).dispatchEvent(new KeyboardEvent('keydown', { key: 'z', code: 'KeyZ', ctrlKey: true, bubbles: true, cancelable: true })); return true; })()`;
  const n0 = await s.evalJs(COURSE_REMOVES);
  const name = await s.evalJs(`document.querySelector('[data-key="course.1.remove"]').getAttribute('aria-label')`);
  const removeByEnter = async () => {
    await s.evalJs(`document.querySelector('[data-key="course.1.remove"]').focus()`);
    await pressEnter(s);
    await s.waitFor(`${COURSE_REMOVES} === ${n0 - 1} && !!(${TOAST_REMOVED})`);
  };
  await removeByEnter();
  const shortcut = await s.evalJs(`${TOAST_REMOVED}.querySelector('.toast-action').getAttribute('aria-keyshortcuts') ?? ''`);
  if (shortcut !== 'Control+Z Meta+Z') throw new Error('the Undo button must name its shortcut (aria-keyshortcuts): ' + shortcut);
  // In a text box Ctrl+Z is the box's own undo: the toast stays.
  await s.evalJs(`document.querySelector('[data-key="course.new.id"]').focus()`);
  await s.evalJs(ctrlZ);
  await s.settle(200);
  const inBox = JSON.parse(await s.evalJs(`JSON.stringify({ n: ${COURSE_REMOVES}, toast: !!(${TOAST_REMOVED}) })`));
  if (inBox.n !== n0 - 1 || !inBox.toast) throw new Error('Ctrl+Z in a text box must leave the Undo alone: ' + JSON.stringify(inBox));
  // On a button it presses the newest Undo: the row is back, focus on its own Remove.
  await s.evalJs(`document.querySelector('[data-key="course.1.remove"]').focus()`);
  await s.evalJs(ctrlZ);
  await s.waitFor(`${COURSE_REMOVES} === ${n0} && !(${TOAST_REMOVED})`);
  await s.settle(150);
  const back = await s.evalJs(`document.activeElement?.getAttribute('aria-label') ?? ''`);
  if (back !== name) throw new Error(`after Ctrl+Z focus must be on the restored row's own Remove (${name}): ${back}`);
  // Focused, an Undo outlasts its 12 s; Enter on it brings the row back.
  await removeByEnter();
  await s.evalJs(`${TOAST_REMOVED}.querySelector('.toast-action').focus()`);
  await new Promise((r) => setTimeout(r, 13000));
  const held = await s.evalJs(`!!(${TOAST_REMOVED}) && document.activeElement === ${TOAST_REMOVED}.querySelector('.toast-action')`);
  if (!held) throw new Error('an Undo with focus in it must not time out (RT-139)');
  await pressEnter(s);
  await s.waitFor(`${COURSE_REMOVES} === ${n0} && !(${TOAST_REMOVED})`);
  await s.settle(150);
  const again = await s.evalJs(`document.activeElement?.getAttribute('aria-label') ?? ''`);
  if (again !== name) throw new Error(`after Undo focus must be on the restored row's own Remove (${name}): ${again}`);
  console.log(`  Undo from the keyboard: Ctrl+Z on a button brings back ${name.replace(/^Remove /, '')}, focus on its Remove; in a text box it is the box's own undo; a focused Undo outlasts its 12 s`);
}

/** Text, number, date and search boxes are found by their edge (red-team
 * RT-228; WCAG 1.4.11): the border against the box's fill, or the fill against
 * what it sits on, reaches 3:1 — in the theme the page is in. So are the two answers of
 * the course rules' question, on a page with no text box (2026-12-29). */
async function checkControlEdges(s, label) {
  const r = JSON.parse(await s.evalJs(`JSON.stringify((() => { ${COLOUR_JS}
    const kinds = ['text', 'number', 'date', 'search', 'email', 'tel', 'url', ''];
    const boxes = [...document.querySelectorAll('input, .degree-choice')].filter((i) => (i.matches('.degree-choice') || kinds.includes((i.getAttribute('type') ?? '').toLowerCase())) && !i.disabled && i.getClientRects().length > 0 && getComputedStyle(i).visibility !== 'hidden' && i.getBoundingClientRect().width > 4);
    const weak = [];
    let worst = 99;
    for (const i of boxes) {
      const cs = getComputedStyle(i);
      const seat = ground(i.parentElement);
      const fill = over(rgba(cs.backgroundColor), seat);
      const edged = cs.borderTopStyle !== 'none' && parseFloat(cs.borderTopWidth) > 0;
      const edge = edged ? ratio(over(rgba(cs.borderTopColor), fill), fill) : 1;
      const best = Math.max(edge, ratio(fill, seat));
      worst = Math.min(worst, best);
      if (best < 3) weak.push((i.dataset.key || i.name || i.type) + ' ' + edge.toFixed(2) + ':1 edge, ' + ratio(fill, seat).toFixed(2) + ':1 fill');
    }
    return { n: boxes.length, worst: Math.round(worst * 100) / 100, weak: weak.slice(0, 6) };
  })())`));
  if (r.n === 0) throw new Error(`expected text boxes, or the question's answers, on the ${label}`);
  if (r.weak.length > 0) throw new Error(`on the ${label} a text box's edge must reach 3:1 against its fill, or its fill against the page (RT-228): ${r.weak.join('; ')}`);
  console.log(`  text boxes' edges on the ${label}: ${r.n} boxes, the weakest ${r.worst}:1`);
}

/** In night mode the Undo button's edge reaches 3:1 on its toast (red-team
 * RT-233): it was a fixed white, near-invisible on the night toast's white. */
async function checkDarkToast(s) {
  await s.evalJs(`document.querySelector('[data-key="course.1.remove"]').click()`);
  await s.waitFor(`!!(${TOAST_REMOVED})`);
  const r = JSON.parse(await s.evalJs(`JSON.stringify((() => { ${COLOUR_JS}
    const t = ${TOAST_REMOVED};
    const b = t.querySelector('.toast-action');
    const bg = over(rgba(getComputedStyle(t).backgroundColor), ground(t.parentElement));
    return { ratio: Math.round(ratio(over(rgba(getComputedStyle(b).borderTopColor), bg), bg) * 100) / 100, border: getComputedStyle(b).borderTopColor, toast: getComputedStyle(t).backgroundColor };
  })())`));
  await s.evalJs(`${TOAST_REMOVED}.querySelector('.toast-action').click()`);
  await s.waitFor(`!(${TOAST_REMOVED})`);
  if (!(r.ratio >= 3)) throw new Error('in night mode the Undo button’s edge must reach 3:1 on its toast (RT-233): ' + JSON.stringify(r));
  console.log(`  night mode: the Undo button’s edge ${r.border} on the ${r.toast} toast, ${r.ratio}:1`);
}

/** Forced colours (Windows high contrast; red-team RT-234) paint every
 * background with the system's Canvas: a meter's fill took its track's colour,
 * so a full bar read empty, and the toasts and the phone's score bar lost their
 * edge. Chrome emulates the mode; the other harness engines cannot, and say so. */
async function checkForcedColours(s) {
  let on = false;
  try {
    await s.send('Emulation.setEmulatedMedia', { features: [{ name: 'forced-colors', value: 'active' }] });
    on = await s.evalJs(`matchMedia('(forced-colors: active)').matches`);
  } catch (e) {
    if (!/no translation/.test(String(e?.message ?? e))) throw e;
  }
  if (!on) {
    await s.send('Emulation.setEmulatedMedia', { media: '' }).catch(() => {});
    console.log('  forced colours: skipped — this harness engine cannot emulate them; the Chrome run drives it');
    return;
  }
  try {
    await s.settle(150);
    const bars = JSON.parse(await s.evalJs(`JSON.stringify([...document.querySelectorAll('.bar')].filter((b) => b.getClientRects().length > 0).flatMap((b) => [...b.querySelectorAll('i')].filter((i) => i.getBoundingClientRect().width > 0).map((i) => ({ fill: getComputedStyle(i).backgroundColor, track: getComputedStyle(b).backgroundColor, done: i.classList.contains('done') }))))`));
    const same = bars.filter((f) => f.fill === f.track);
    if (bars.length === 0) throw new Error('expected a meter with a fill on the page');
    if (same.length > 0) throw new Error(`under forced colours a meter's fill must differ from its track (RT-234): ${JSON.stringify(same.slice(0, 3))}`);
    await s.evalJs(`document.querySelector('[data-key="course.1.remove"]').click()`);
    await s.waitFor(`!!(${TOAST_REMOVED})`);
    const toastEdge = await s.evalJs(`(() => { const cs = getComputedStyle(${TOAST_REMOVED}); return cs.borderTopStyle === 'none' ? 0 : parseFloat(cs.borderTopWidth); })()`);
    await s.evalJs(`${TOAST_REMOVED}.querySelector('.toast-action').click()`);
    await s.waitFor(`!(${TOAST_REMOVED})`);
    if (!(toastEdge > 0)) throw new Error('under forced colours a toast must keep an edge (RT-234): border ' + toastEdge);
    // The phone's score bar shows once the summary's score has scrolled away.
    await s.setViewport({ width: 390, height: 844, mobile: true, settleMs: 250 });
    await s.evalJs(`window.scrollTo(0, Math.round(document.documentElement.scrollHeight / 2))`);
    await s.waitFor(`!!document.querySelector('.sticky-score:not(.score-on-screen)')`);
    await s.settle(200);
    const sticky = JSON.parse(await s.evalJs(`JSON.stringify((() => { const cs = getComputedStyle(document.querySelector('.sticky-score')); return { style: cs.borderTopStyle, width: parseFloat(cs.borderTopWidth) }; })())`));
    await s.shot('phone-app-forced-colours');
    if (sticky.style === 'none' || !(sticky.width > 0)) throw new Error('under forced colours the phone’s score bar must keep its top edge (RT-234): ' + JSON.stringify(sticky));
    console.log(`  forced colours: ${bars.length} meter fills stand out from their tracks (${bars.filter((f) => f.done).length} done); a toast and the phone’s score bar keep an edge`);
  } finally {
    await s.send('Emulation.setEmulatedMedia', { features: [{ name: 'forced-colors', value: '' }] });
    await s.evalJs(`window.scrollTo(0, 0)`);
    await s.setViewport({ width: 1400, height: 1900 });
  }
}

/** Text enlarged on its own (red-team RT-235): an in-app browser on a phone with
 * a large system font scales the text, not the page. At 200 % nothing may push
 * a 390 px page sideways — the card pills, the tool buttons and the course
 * form's "Where" select kept a one-line width. Hardening, not the WCAG 1.4.10
 * check (checkNarrowestPhone is that). Chrome's phone emulation applies
 * text-size-adjust; desktop WebKit and Firefox ignore it. */
async function checkEnlargedText(s) {
  await s.setViewport({ width: 390, height: 844, mobile: true, settleMs: 250 });
  try {
    await s.evalJs(hideForShot('text-200', 'html { text-size-adjust: 200%; -webkit-text-size-adjust: 200%; }'));
    await s.settle(300);
    const m = JSON.parse(await s.evalJs(`JSON.stringify({ scrollW: document.documentElement.scrollWidth, clientW: document.documentElement.clientWidth, wide: [...document.querySelectorAll('body *')].filter((e) => e.getBoundingClientRect().right > 391 && getComputedStyle(e).position !== 'fixed').slice(0, 5).map((e) => e.tagName + '.' + String(e.className).slice(0, 30)) })`));
    await s.shot('phone-app-text-200');
    if (m.scrollW > m.clientW) throw new Error(`with its text at 200 % the 390 px page scrolls sideways (${m.scrollW} > ${m.clientW}; RT-235); widest: ${m.wide.join(', ')}`);
    console.log(`  text at 200 % on a 390 px phone: no sideways scroll (${m.scrollW} px)`);
  } finally {
    await s.evalJs(showAfterShot('text-200'));
    await s.setViewport({ width: 1400, height: 1900 });
  }
}

/** A control's name starts from the words it shows (red-team RT-230, RT-321;
 * WCAG 2.5.3): speech input says what is on the button. Every visible button
 * or link whose aria-label stands in for its text must contain that text —
 * letters and digits compared, case aside. A button showing only a symbol (the
 * course table's ✕) shows no words and is exempt. Closed folds holding such
 * buttons are opened for the count and closed again. */
export async function checkNamesHoldLabels(s, label) {
  const r = JSON.parse(await s.evalJs(`JSON.stringify((() => {
    const opened = [...document.querySelectorAll('details:not([open])')].filter((d) => d.querySelector('[aria-label]'));
    opened.forEach((d) => { d.open = true; });
    const words = (t) => (t ?? '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
    const bad = [];
    let n = 0;
    for (const e of document.querySelectorAll('button[aria-label], a[aria-label], [role="button"][aria-label], [role="link"][aria-label], summary[aria-label]')) {
      if (e.getClientRects().length === 0 || e.closest('[hidden], [aria-hidden="true"]')) continue;
      const shown = words(e.innerText);
      if (shown === '') continue;
      n += 1;
      if (!words(e.getAttribute('aria-label')).includes(shown)) bad.push(JSON.stringify(e.innerText.split(String.fromCharCode(10)).map((x) => x.trim()).filter(Boolean).join(' / ').slice(0, 50)) + ' is named ' + JSON.stringify(e.getAttribute('aria-label').slice(0, 90)));
    }
    opened.forEach((d) => { d.open = false; });
    return { n, opened: opened.length, bad };
  })())`));
  if (r.bad.length > 0) throw new Error(`on the ${label} a control's name must contain the words it shows (RT-230, RT-321): ${r.bad.slice(0, 6).join('; ')}`);
  console.log(`  names hold their labels on the ${label}: ${r.n} controls named apart from their text (${r.opened} closed folds opened to count them)`);
}

/** Words stay whole (red-team RT-229): the page wraps a word only when it cannot
 * fit its line. A body-wide overflow-wrap: anywhere would fix a long file name
 * but split ordinary words in narrow table cells ("GRAD|E", "In progre|ss") —
 * none may be split at a desk width or on a phone. Every fold is opened for the
 * measure and closed again: a closed one may share its line with other text
 * (2026-12-22), and Chrome lays its unseen contents out in that narrow place. */
export async function checkWordsKeptWhole(s, label, page, widths = [1000, 390]) {
  const split = `JSON.stringify((() => {
    const out = [];
    const closed = [...document.querySelectorAll('details:not([open])')];
    for (const d of closed) d.open = true;
    const range = document.createRange();
    const walker = document.createTreeWalker(document.querySelector('#app') ?? document.body, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const el = n.parentElement;
      if (!el || el.closest('script, style, [hidden], .visually-hidden') || el.getBoundingClientRect().width <= 2) continue;
      for (const m of n.nodeValue.matchAll(/[A-Za-z0-9]{3,}/g)) {
        range.setStart(n, m.index);
        range.setEnd(n, m.index + m[0].length);
        const tops = new Set([...range.getClientRects()].filter((r) => r.width > 0).map((r) => Math.round(r.top)));
        if (tops.size > 1) out.push(m[0]);
      }
    }
    for (const d of closed) d.open = false;
    return out;
  })())`;
  const seen = [];
  for (const width of widths) {
    await s.setViewport(width < 600 ? { width, height: 844, mobile: true, settleMs: 250 } : { width, height: 1400, settleMs: 250 });
    const words = JSON.parse(await s.evalJs(split));
    if (words.length > 0) {
      await s.shot(`split-words-${page}-${width}`);
      await s.setViewport({ width: 1400, height: 1900 });
      throw new Error(`on the ${label} at ${width} px ${words.length} word(s) are split across two lines (RT-229): ${words.slice(0, 8).join(', ')}`);
    }
    seen.push(width);
  }
  await s.setViewport({ width: 1400, height: 1900 });
  console.log(`  no word split across two lines on the ${label} at ${seen.join(' and ')} px`);
}

/** Long words wrap instead of pushing the page sideways or running past their
 * card (red-team RT-229): an advisor, a course title and number and a
 * university, each one 80-letter token, on a 390 px phone and at three desk
 * widths (1000 and 1121 px are where the previous-transcript line and the course
 * table ran 75–523 px past their cards); then the course-rules filter holding 80
 * letters, which its "nothing matches" line repeats, at 320 and 390 px. An
 * element inside a scroller, or placed absolutely, is the scroller's business. */
async function checkLongWords(s, baseUrl) {
  const record = exampleRecord('phd');
  const long = (c) => c.repeat(80);
  record.milestones.advisorName = long('a');
  record.courses[0].title = long('t');
  const lastFall = record.courses[0].term;
  record.courses.push(
    { courseId: 'CSE ' + long('6'), title: 'Topics', credits: 3, term: lastFall, grade: 'A', origin: 'nd' },
    { courseId: 'CS 501', title: 'Algorithms', credits: 3, term: { season: 'fall', year: lastFall.year - 3 }, grade: 'A', origin: 'transfer', institution: long('u'), degreeLevel: 'masters' },
  );
  await loadExampleRecord(s, 'phd', record);
  const fits = async (label) => {
    const m = JSON.parse(await s.evalJs(`JSON.stringify({ scrollW: document.documentElement.scrollWidth, clientW: document.documentElement.clientWidth, wide: [...document.querySelectorAll('body *')].filter((e) => e.getBoundingClientRect().right > document.documentElement.clientWidth + 1 && getComputedStyle(e).position !== 'fixed').slice(0, 5).map((e) => e.tagName + '.' + String(e.className).slice(0, 30) + ' ' + (e.textContent ?? '').trim().slice(0, 20)),
      spill: (() => {
        const out = [];
        for (const e of document.querySelectorAll('#app *')) {
          if (e.getClientRects().length === 0 || ['fixed', 'absolute'].includes(getComputedStyle(e).position)) continue;
          const box = e.parentElement?.closest('section, .card, .audit, .req');
          if (!box) continue;
          let scroller = false;
          for (let a = e.parentElement; a && a !== box; a = a.parentElement) if (getComputedStyle(a).overflowX !== 'visible') scroller = true;
          const past = Math.round(e.getBoundingClientRect().right - box.getBoundingClientRect().right);
          if (!scroller && past > 1) out.push(e.tagName + '.' + String(e.className).slice(0, 25) + ' ' + past + ' px past ' + box.tagName + '.' + String(box.className).slice(0, 25));
        }
        return out.slice(0, 5);
      })() })`));
    if (m.scrollW > m.clientW) throw new Error(`${label}: 80-letter words push the page sideways (${m.scrollW} > ${m.clientW}; RT-229); widest: ${m.wide.join(', ')}`);
    if (m.spill.length > 0) throw new Error(`${label}: 80-letter words run past their card (RT-229): ${m.spill.join('; ')}`);
    return m.scrollW;
  };
  const shown = await s.evalJs(`document.body.textContent.includes(${JSON.stringify(long('a'))}) && document.body.textContent.includes(${JSON.stringify(long('u'))})`);
  if (!shown) throw new Error('expected the long advisor name and university on the page');
  try {
    await s.setViewport({ width: 390, height: 844, mobile: true, settleMs: 300 });
    await s.shot('phone-app-long-words');
    await fits('the self-check page at 390 px');
    for (const width of [1000, 1121, 1400]) {
      await s.setViewport({ width, height: 1900, settleMs: 300 });
      await fits(`the self-check page at ${width} px`);
    }
    await s.open(new URL(`courses.html?view=all&q=${long('q')}`, baseUrl).href, '.all-courses table.course-rules');
    for (const width of [320, 390]) {
      await s.setViewport({ width, height: 700, mobile: true, settleMs: 300 });
      await fits(`the course-rules page at ${width} px, its filter holding 80 letters`);
    }
    console.log('  80-letter words wrap: the self-check page fits 390, 1000, 1121 and 1400 px with nothing past its card; the course-rules page 320 and 390 px with them in its filter');
  } finally {
    await s.setViewport({ width: 1400, height: 1900 });
    await s.open(baseUrl);
    await loadExampleRecord(s, 'phd');
  }
}

export async function checkAxe(s, label) {
  await s.evalJs(AXE_SOURCE + '; true');
  const result = JSON.parse(
    await s.evalJs(`axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'] } }).then(r => JSON.stringify(r.violations.map(v => ({ id: v.id, impact: v.impact, count: v.nodes.length, first: v.nodes[0]?.target.join(' '), why: (v.nodes[0]?.failureSummary ?? '').replace(/\\s+/g, ' ').slice(0, 300) }))))`),
  );
  if (result.length > 0) {
    throw new Error(
      `axe-core found ${result.length} violation type(s) on the ${label}: ` +
        result.map((v) => `${v.id} [${v.impact}] ×${v.count} (first: ${v.first}${v.why ? ` — ${v.why}` : ''})`).join('; '),
    );
  }
  console.log(`  axe-core: no WCAG 2.x A/AA or landmark violations on the ${label}`);
}
