// The choreography every e2e session shares, whatever the browser behind it:
// cdp.mjs (headless Chrome over the DevTools Protocol), webkit.mjs
// (Playwright's WebKit — Safari's engine, E2E_BROWSER=webkit) and firefox.mjs
// (Firefox over WebDriver BiDi, E2E_BROWSER=firefox) each supply the
// primitives (navigate / evalJs / shot) and get the same waitFor and open back,
// so the drivers see the loading card and the opening notice handled
// identically in every browser. Change the page's start-up flow here, once.

/** Let the page paint: one animation frame, then `ms` more for whatever the
 * frame kicked off (a ResizeObserver, a scroll handler). Both backends build
 * their `settle` from this and expose it on the session as `s.settle(ms)`. */
/** "Checked with: course rules 3f9a2c1b (read live, …) · CSE Graduate Studies
 * Handbook (…) · app version fe64bda of …." — the stamp every result carries
 * (DGS 2026-10-11, item 8; src/ui/stamp.ts). The e2e runs a fresh build, so
 * the version is a real commit, possibly "with local changes". */
export const STAMP_RE = /course rules ([0-9a-f]{8}) \((?:read live|the copy saved in the app)[^)]*\) · CSE Graduate Studies Handbook \([^)]+\) · app version [0-9a-f]{7}(?: of [A-Z][a-z]+ \d{1,2}, \d{4})?(?: with local changes)?/;

/** How a request's plain text ends: that stamp, then the check code of what stands
 * below the “do not modify” line (DGS 2026-12-29; src/ui/check-code.ts). */
export const REQUEST_END_RE = new RegExp(`\\nChecked with: ${STAMP_RE.source}\\.\\nCheck code: [0-9a-f]{8} \\(shows whether this part was changed\\)\\n?$`);

export const settleIn = (evalJs) => (ms = 150) => evalJs(`new Promise(r => requestAnimationFrame(() => setTimeout(r, ${ms})))`);

// Once per RUN, not per session: every driver opens its own session, and the
// loading-failed and consent-gate screenshots are the same picture each time.
let failureShotTaken = false;
let consentShotTaken = false;

/** Where the page keeps "Continue without them for now" for the visit
 * (src/ui/state.ts `rememberContinued`). */
export const WITHOUT_KEY = 'cse-degree-audit/v1/without-transcripts';

/** The checks look at results, and since DGS 2026-12-27 the list of missing
 * transcripts stands in their place until every one is in or the student goes
 * on without it. So `open` below goes on, as a student would for this visit:
 * for whichever transcript is missing, now or after a later change. The check
 * of the list itself (drive-a11y.mjs checkMissingTranscripts) takes this back
 * with `forget`. Run in the page: its own clock says which Notre Dame day it is. */
const EVERY_TRANSCRIPT = JSON.stringify(['import.nd', 'import:bachelors', 'import:masters', 'import:phd', 'step:earlier-degrees']);
export const goOnWithout = (forget = false) => `(() => {
  try {
    ${forget
      ? `sessionStorage.removeItem('${WITHOUT_KEY}');`
      : `sessionStorage.setItem('${WITHOUT_KEY}', JSON.stringify({ day: new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Indiana/Indianapolis', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date()), ids: ${EVERY_TRANSCRIPT}, newRecord: false }));`}
  } catch { /* a page that may store nothing */ }
})()`;

/** The list still there — a check that serves the page another day, which the
 * line above cannot know: its button, and what the page then keeps, under its
 * own day, made to last as above. */
const pressContinue = `(() => {
  const go = document.querySelector('[data-key="transcripts.without"]');
  if (!go) return;
  go.click();
  try {
    const kept = JSON.parse(sessionStorage.getItem('${WITHOUT_KEY}'));
    if (kept) sessionStorage.setItem('${WITHOUT_KEY}', JSON.stringify({ ...kept, ids: ${EVERY_TRANSCRIPT}, newRecord: false }));
  } catch { /* a page that may store nothing */ }
})()`;

export function sessionHelpers({ navigate, evalJs, shot }) {
  const waitFor = async (expression, timeoutMs = 20000) => {
    const t0 = Date.now();
    while (Date.now() - t0 < timeoutMs) {
      // Asked just as the page is being replaced, the question dies with the
      // old page (Chrome: "Inspected target navigated or closed", seen
      // 2026-12-23 on a busy Mac): it is asked again of the new one.
      const met = await evalJs(`!!(${expression})`).catch((e) => {
        if (/navigated or closed|Execution context was destroyed/.test(e.message)) return false;
        throw e;
      });
      if (met) return;
      await new Promise((r) => setTimeout(r, 250));
    }
    throw new Error('timeout waiting for: ' + expression);
  };

  // Navigate and get past the loading card. In a sandbox without network the
  // live fetch fails at once and the card offers "Continue with the copy saved
  // on …" — the harness screenshots that card (once) and clicks it, so the
  // failure path is exercised on every run. With network, the live rules load
  // and the masthead appears by itself.
  const open = async (url, readySelector = '.masthead h1') => {
    // The page being left carries a mark, and the wait below is for a page
    // without it. Firefox's navigate, just after a frame of the embedded page
    // was removed, can report the load done while the OLD page still answers
    // (reproduced 2026-12-08: 2 loads in 12): the old page's own table passed
    // for the new one, and the driver's next script ran in the new page before
    // it had a <body> ("document.body is null" in the course-rules driver,
    // 2026-12-08) — or a check after it found the new page still on its
    // loading card (2026-11-22). Only a new document drops the mark, so a
    // same-document (fragment-only) move is refused here rather than waited
    // out for a minute. Not on the tab's first page (about:blank).
    const leaving = JSON.parse(await evalJs(`JSON.stringify((() => { if (!/^https?:$/.test(location.protocol)) return null; window.__e2eLeft = true; return location.href; })())`));
    if (leaving !== null) {
      const target = new URL(url, leaving);
      if (target.hash !== '' && target.href.split('#')[0] === leaving.split('#')[0]) {
        throw new Error(`open(${url}): only the fragment differs from the page already open, so the browser would not load a new page — open another page first`);
      }
    }
    await navigate(url);
    // The live rules come from Google at start-up: allow a slow network a full
    // minute before calling the load a failure (two drivers timed out at 20 s on
    // 2026-09-06 with nothing wrong in the page).
    await waitFor(`!window.__e2eLeft && (document.querySelector('${readySelector}') || document.querySelector('.load-card.failed'))`, 60000);
    if (await evalJs(`!!document.querySelector('.load-card.failed')`)) {
      const text = await evalJs(`document.querySelector('.load-fail')?.textContent`);
      if (!/[Rr]eload the page/.test(text ?? '')) throw new Error('failure card must suggest reloading: ' + text);
      if (!failureShotTaken) {
        await shot('loading-failed');
        failureShotTaken = true;
      }
      await evalJs(`document.querySelector('.load-card.failed button.use-saved').click()`);
      await waitFor(`document.querySelector('${readySelector}')`);
    }
    await evalJs(goOnWithout()); // before the notice's Continue, which draws the page
    // Department-approval gate (2026-09-03): screenshot the first one, then
    // Agree so the scripts can click the page beneath.
    if (await evalJs(`!!document.querySelector('.consent-overlay')`)) {
      if (!consentShotTaken) {
        await shot('consent-gate');
        consentShotTaken = true;
      }
      // The notice carries the program choice since 2026-09-18 (blue-team B2):
      // for a record this browser has never seen, nothing is pre-selected and
      // "Continue" stays inactive until the student answers and ticks the
      // acknowledgement inside the notice (2026-09-29), so
      // the drivers answer it the way a Ph.D. student would. A returning record
      // arrives pre-selected and the button is live from the start.
      // The earlier-degrees questions are the notice's again since DGS
      // 2026-12-08, under the program: answered the way the transcript driver
      // needs — a bachelor's elsewhere and a finished master's AND Ph.D. at
      // another university, so every previous row shows — one click per
      // answer (each reveals the next question). A returning record arrives
      // with its answers pre-selected, and the button is live as soon as the
      // notice is ticked; answering again would REPLACE them.
      await evalJs(`(() => {
        // The acknowledgement first (2026-09-29): a returning record arrives
        // with its answers pre-selected, and the button is live as soon as the
        // notice is ticked — answering the questions again here would REPLACE
        // the saved program with the Ph.D. (which is how the MSCSE checks broke
        // the day the tick arrived).
        const ack = document.querySelector('[data-key="consent.ack"]');
        if (ack && !ack.checked) ack.click();
        if (!document.querySelector('.consent-overlay input[name="consent-program"]:checked')) document.querySelector('[data-key="consent.program.phd"]').click();
      })()`);
      if (await evalJs(`document.querySelector('.consent-overlay button.btn').hasAttribute('disabled')`)) {
        for (const k of ['consent.bachelors.elsewhere', 'consent.graduate.elsewhere', 'consent.elsewheredegree.both', 'consent.finished.yes']) {
          await evalJs(`document.querySelector('[data-key="${k}"]')?.click()`);
        }
      }
      await evalJs(`document.querySelector('.consent-overlay button.btn').click()`);
      await waitFor(`!document.querySelector('.consent-overlay')`);
    }
    await evalJs(pressContinue); // a record already here was drawn before this tab had gone on
  };

  return { waitFor, open };
}

/** What a copy button puts on the clipboard. Its window does not show the message
 * (DGS 2026-12-27), so a check of a message's words asks for it here:
 * `recordCopies(s)` before the click, `copiedMessage(s)` once the window is open.
 * The page's own call goes through, within the click that made it; where the
 * browser refuses the clipboard, the window's text box holds the message. */
export const recordCopies = (s) =>
  s.evalJs(`(() => {
    window.__copied = null;
    if (window.__copiesRecorded) return;
    window.__copiesRecorded = true;
    window.addEventListener('copy', (e) => { const d = e.clipboardData; if (d) window.__copied = { text: d.getData('text/plain'), html: d.getData('text/html') }; });
    const board = navigator.clipboard;
    if (!board) return;
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: {
      write: async (items) => {
        await board.write(items);
        const flavour = async (type) => (items[0].types.includes(type) ? (await items[0].getType(type)).text() : '');
        window.__copied = { text: await flavour('text/plain'), html: await flavour('text/html') };
      },
      writeText: async (text) => { await board.writeText(text); window.__copied = { text, html: '' }; },
    } });
  })()`);
export const copiedMessage = async (s) => {
  const m = JSON.parse(await s.evalJs(`JSON.stringify((() => { const box = document.querySelector('dialog.copy-check textarea'); return box ? { text: box.value, html: '', refused: true } : { text: window.__copied?.text ?? '', html: window.__copied?.html ?? '', refused: false }; })())`));
  if (m.text === '') throw new Error('the window says the message was copied, and nothing was');
  return m;
};

/** Script that hides page elements for a screenshot crop, and the script that
 * shows them again. A constructed stylesheet, not a <style> element: the built
 * pages' Content-Security-Policy refuses a <style> the test adds (red-team
 * RT-225) — so it would not hide anything, and the refusal fails the run — while
 * a constructed sheet is the CSSOM, which the policy does not govern. */
export const hideForShot = (key, css) =>
  `(() => { const sh = new CSSStyleSheet(); sh.replaceSync(${JSON.stringify(css)}); document.adoptedStyleSheets = [...document.adoptedStyleSheets, sh]; (window.__e2eSheets ??= {})[${JSON.stringify(key)}] = sh; })()`;
export const showAfterShot = (key) =>
  `(() => { const sh = window.__e2eSheets?.[${JSON.stringify(key)}]; if (sh) document.adoptedStyleSheets = document.adoptedStyleSheets.filter((x) => x !== sh); })()`;
