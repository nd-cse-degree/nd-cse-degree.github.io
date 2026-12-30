---
name: run-app
description: Launch, drive, and screenshot the degree-audit app. Use when asked to run/preview the app, verify a UI change in a real browser (Chrome, Safari's engine or Firefox), take screenshots, or exercise the transcript-upload flow end to end.
---

# Running and driving the degree-audit app

## Quick reference

| Goal | Command |
|---|---|
| Live-reload dev server | `npm run dev` → http://localhost:5173 |
| Serve the production build | `npm run build && npm run preview` → http://localhost:4173 |
| Full browser e2e in Chrome (screenshots + assertions) | `npm run e2e` → screenshots in `.e2e-out/` |
| The same e2e on Safari's engine (WebKit) | `E2E_BROWSER=webkit npm run e2e` (= `npm run e2e:webkit`) → `.e2e-out/webkit/` |
| One-time WebKit setup per Mac | `npx playwright-core install webkit` (≈100 MB, into `~/Library/Caches/ms-playwright/`) |
| The same e2e on Firefox (Gecko) | `E2E_BROWSER=firefox npm run e2e` (= `npm run e2e:firefox`) → `.e2e-out/firefox/` — the installed Firefox, no setup |
| The same e2e in Opera | `E2E_BROWSER=opera npm run e2e` (= `npm run e2e:opera`) → `.e2e-out/opera/` — the installed Opera, headless; `E2E_HEADED=1` for its real window; `E2E_BLINK_PREFS='<json>'` to start it with a setting on (Force dark pages: see `scripts/e2e/run.mjs`) |
| The same e2e in REAL Safari | `E2E_BROWSER=safari npm run e2e` (= `npm run e2e:safari`) → `.e2e-out/safari/` — needs Safari → Settings → Developer → "Allow remote automation" once, an unlocked screen, and its window left alone |
| Two runs side by side | `E2E_PORT=<port>` (preview server, default 4273) and `E2E_DEBUG_PORT=<port>` (Chrome's DevTools port, default 9333) — each in a copy of its own (`git worktree add`, `node_modules` linked) when they run the transcript upload: it takes the OCR worker out of `dist/` for a moment, and the other engine's scan then fails |
| One driver only, while iterating | `E2E_ONLY=<substring of the driver name> npm run e2e` (e.g. `E2E_ONLY=access`) |
| Unit/scenario tests (no browser) | `npm test` |

Run ALL THREE browsers for anything that changes layout (Firefox since 2026-10-10, when its
always-drawn number spinner was found covering the last digit of the year box): on 2026-09-06 Chrome rendered a CSS
subgrid that Safari broke (cells overlapping, a row overflowing its card), and the same evening
the first WebKit run found the one-line preview rows keyed on a 600 px preview when the recorded
decision said 560 — an 1100 px window (preview 582 px) showed two-line rows in both engines.

## The e2e harness (`scripts/e2e/`)

`npm run e2e` builds if `dist/` is missing, serves it with `vite preview` on **port 4273**, then:

- **Chrome (default)** — launches headless Chrome with `--remote-debugging-port=9333` and drives
  it over the raw DevTools Protocol (`scripts/e2e/cdp.mjs` — no Playwright/puppeteer needed;
  node ≥ 22's global WebSocket is enough). Chrome discovery: `CHROME_BIN` env var, else the
  standard macOS/Linux paths (`findChrome()` in `run.mjs`); on CI use `CHROME_BIN=$(which google-chrome)`.
- **WebKit (`E2E_BROWSER=webkit`)** — launches Playwright's WebKit build (Safari's engine)
  through `playwright-core`: a devDependency pinned to an EXACT version (each version maps to one
  WebKit build — bump the pin, then run the install command again) and imported lazily, so the
  Chrome run and CI never load it. `scripts/e2e/webkit.mjs` wraps a Playwright page in the SAME
  session shape the drivers use and translates the few DevTools commands they call directly
  (`Page.navigate`; `Emulation.setDeviceMetricsOverride` → the viewport size only;
  `Emulation.setEmulatedMedia` → print media, or the device's light/dark setting as Playwright's
  `colorScheme` (2026-10-25; the Firefox and Safari wrappers refuse the latter);
  `Input.dispatchKeyEvent` → `page.keyboard`); an untranslated command throws on purpose — add it there.
- **Firefox (`E2E_BROWSER=firefox`, 2026-10-10)** — the INSTALLED Firefox (`FIREFOX_BIN` overrides
  the path), headless, from a throwaway profile in the temp folder (deleted at the end; its
  `user.js` turns off updates, telemetry and first-run pages, keeps downloads inside it and
  reports a light device). `scripts/e2e/firefox.mjs` speaks WebDriver BiDi — Firefox's own remote
  protocol — over Node's built-in WebSocket: no geckodriver, no dependency. Same session shape,
  same translated commands; print media is emulated by swapping `print` and `screen` in the
  page's own media queries through the CSSOM (BiDi has no media emulation), so
  `matchMedia('print')` still answers false. A native alert/confirm is dismissed and logged.
- **Real Safari (`E2E_BROWSER=safari`, 2026-10-10)** — `scripts/e2e/safari.mjs` starts
  `safaridriver` (part of macOS) and drives Safari's automation window over classic WebDriver:
  one session, a tab per driver, `evalJs` as an indirect eval in Execute Async Script, print
  media swapped as for Firefox, a file input given its path by Element Send Keys (a DataTransfer
  fallback). Not headless; the screen must be unlocked and the window visible (the run checks that
  Safari draws frames and stops at once if not); 336 px is Safari's narrowest window; one Safari
  run at a time (default port 4444, `E2E_DEBUG_PORT` moves it).
  Edge, Opera and Brave are Chromium (the Chrome run is their engine); every iOS browser is
  WebKit. Real Safari can be scripted only after `safaridriver --enable` (an admin password,
  once per Mac) — the harness does not use it.

The start-up choreography all three share — `waitFor`, the loading card, the opening notice — lives
in `scripts/e2e/session-common.mjs`; change the page's start-up flow there, once. Five drivers,
each in a fresh tab, in this order:

- `drive-app.mjs` — initial Ph.D. report, a mid-degree record loaded as a saved file (`example-record.mjs`; "Load example" was removed on 2026-10-17), the § chip's handbook quote, the M.S.
  tab, the rules-spreadsheet links; `driveCourses` (same file) — the public course-rules pages:
  filters, that no Notes column, button or legend entry is shown, filters in the URL, and
  (`checkThreeLists`) the three lists, their tabs and the one search over them.
- `drive-transcript.mjs` — uploads `tests/fixtures/other-transcript.pdf` (must be REJECTED with
  the "Only ND's unofficial transcript…" message), then `tests/fixtures/nd-transcript.pdf`
  (a combined B.S.+Ph.D. record: entry term, prior coursework, GPA), then the previous-transcript
  slots: `external-transcript.pdf` (Master's), the scanned `external-transcript-scan.pdf`
  (Bachelor's, real OCR), `banner-transcript.pdf` (Ph.D.: a two-column Banner official transcript
  read column by column; 10 rows, transfer-credit note) and `banner-watermarked-transcript.pdf`
  (the same under a tiled + diagonal text watermark; must read identically),
  `combined-transcript.pdf` (B.S.+M.S. in the Master's slot — where `checkCompactPreview`
  measures the one-line rows at 1400 and 1100 px and crops the preview to
  `combined-preview-1400.png` / `-1100.png`), the ND PDF in the Ph.D. slot, and ND Remove + Undo.
  Since 2026-10-10 the OCR leg also checks the scanned-line strip of each ⚠ row (a drawn canvas,
  gone after Add; crops `external-ocr-strip.png` and `phone-external-ocr-strip.png` at 390 px), and
  a fresh record imports `codeless-transcript.pdf` (no course numbers, DGS 2026-12-05: the rows
  come in ticked with an empty, optional id box; a number typed into the first row is kept, the
  empty boxes are saved as N/A and named by title in the course table and the review card;
  `codeless-preview.png`, `codeless-preview-filled.png`, `codeless-added.png`).
  Since 2026-12-07 a fresh record imports `logo-name-transcript.pdf` (its university named only
  in a logo image): the preview opens with the name box empty and a "Reading the university's
  name…" line (`logo-name-reading.png`), then the real engine fills the box from the logo
  (`logo-name-preview.png`). That fixture is made by `node tests/fixtures/make-logo-fixture.mjs`.
  Since 2026-12-07 too, a fresh record OCRs `panel-scan-transcript.pdf` (three ruled course tables
  side by side, read table by table: its ten rows, the term at another school left out, the winter
  session the next spring; `external-ocr-ruled-tables.png`) and the same page under five red seals
  (`panel-scan-sealed-transcript.pdf`, red-team RT-286: its cleaned copy read part by part too;
  `external-ocr-ruled-tables-sealed.png`), both made by
  `node tests/fixtures/make-panel-scan-fixture.mjs`; since 2026-12-09 `grid-scan-transcript.pdf` (one
  ruled grid, read cell by cell: its rows under their terms; `external-ocr-ruled-grid.png`), made by
  `node tests/fixtures/make-grid-scan-fixture.mjs`; since 2026-12-24 `column-pair-scan-transcript.pdf`
  (two equal tables side by side, no rules under their rows: 19 rows with their terms;
  `external-ocr-two-tables.png`), made by `node tests/fixtures/make-column-pair-scan-fixture.mjs`.
  Since 2026-12-08 its last leg, `checkSeveralTranscripts`, puts two universities' transcripts in the
  Ph.D. row ("Another Ph.D. transcript?"), re-imports one (replaced, with Undo) and removes the
  other line by line (`several-transcripts-one.png`, `several-transcripts.png`, `phone-several-transcripts.png`).
  Fixture PDFs are regenerated by `node tests/fixtures/make-transcript-pdfs.mjs`.
- `drive-a11y.mjs` — the opening dialog's focus trap, focus preserved across re-renders, axe-core
  with zero violations on both pages, phone (390 px) and tablet (820 px) layouts with no sideways
  scrolling (`phone-*.png`, `tablet-*.png`); since red-team file 11 (2026-12-11) also text-box
  edges at 3:1 in both themes, Undo by Ctrl+Z and a focused Undo that waits, forced colours
  (Chrome only; `phone-app-forced-colours.png`), text at 200 % (`phone-app-text-200.png`),
  80-letter words that wrap with nothing past its card, no ordinary word split, and accessible
  names that hold the words a control shows (WCAG 2.5.3).
  Since the design of 2026-12-22 `drive-app.mjs` also checks the navy band and its two tabs on both
  pages with the typefaces loaded (`checkBand`), the floating boxes as wide as the report column
  (`checkDockedBoxes`) and the course list's search bar.
  Since 2026-12-08 `checkWheelBesideDialog` also turns a real mouse wheel beside the opening
  notice's and the Change dialog's cards (the dialog must scroll and the page must not), and the
  Notre Dame-only answers are checked to offer no Skip (`nd-only-transcript.png`).
- `drive-old-address.mjs` — the page the app's old address serves since the move of 2026-12-21
  (`old-address/`), on a second port, so the browser keeps its storage apart from the app's: straight on
  with nothing saved; a record saved there to a file and loaded here as the same record; a simulation, an
  unreadable record, a frame, a phone width and the deletion (`old-address-record.png`,
  `old-address-phone.png`). The new page says nothing of the old address (DGS 2026-12-26).

- `drive-check.mjs` — the request check (`check.html`, 2026-12-29): the app imports the invented
  transcripts and copies its requests, an email file is written around each message and the PDFs, and the
  page must find nothing in an honest one and every change in the others. Also PDFs dropped apart, an email
  forwarded as an attachment, a plain email, files that are none, a scan, its first address, and the look
  (`request-check-*.png`, `phone-request-check-*.png`).
  Alone: `E2E_ONLY="request check"`.

## One-off driving / custom screenshots

Reuse the helpers instead of writing a new driver — the session shape is the same in both browsers:

```js
import { openSession } from './scripts/e2e/cdp.mjs';
const s = await openSession(9333, '.e2e-out');       // Chrome must be up (see run.mjs)
await s.open('http://localhost:4273/');              // past the loading card and the opening notice
await (await import('./scripts/e2e/example-record.mjs')).loadExampleRecord(s, 'phd'); // a mid-degree Ph.D. record, through "Load a file"
await s.shot('my-check');                            // .e2e-out/my-check.png — the whole 1400×1900 frame
await s.shotElement('my-card', '.external-card .transcript-preview'); // one element, cropped
await s.setFileInput('.transcript-upload input[type=file]', '/abs/path/to.pdf');
await s.send('Emulation.setDeviceMetricsOverride', { width: 1100, height: 1900, deviceScaleFactor: 1, mobile: false });
```

On WebKit: `const { launchWebkit, openWebkitSession } = await import('./scripts/e2e/webkit.mjs');`
`const browser = await launchWebkit();` then
`const s = await openWebkitSession(await browser.newContext({ viewport: { width: 1400, height: 1900 } }), '.e2e-out/webkit');`
— and the same calls as above; `await browser.close()` at the end.

Look at the screenshots you take — a blank frame means the page didn't render.

## Gotchas

- `s.open(url)` waits for a NEW page: it marks the page it leaves and refuses a fragment-only
  move from the same page (2026-12-08 — Firefox's navigate can return while the old page still
  answers). To land on `page#x`, open another page first.
- A mouse wheel is `s.send('Input.dispatchMouseEvent', { type: 'mouseWheel', x, y, deltaX, deltaY })`
  in Chrome, WebKit and Firefox; real Safari's wrapper has no translation, so a check catches
  "no translation" and skips there.
- Ports in use: `lsof -ti:<E2E_PORT> -sTCP:LISTEN | xargs kill` frees this run's preview (4273 by
  default; never 4173, the developer's own `npm run preview`); `pkill -f
  cse-audit-e2e-profile-<E2E_DEBUG_PORT>` ends this run's orphaned Chrome (9333 by default; Opera:
  `cse-audit-e2e-profile-opera-9334`). An orphaned Firefox's profile is
  `cse-audit-e2e-firefox-<random>`, which no port identifies: end it only when no other Firefox run
  is going. Never the bare `cse-audit-e2e-profile` or `remote-debugging-port`: they also end a
  side-by-side run's browser, and any other Chrome or Electron app (red-team RT-248).
- "Playwright's WebKit build is not on this machine yet": run `npx playwright-core install webkit`
  once (the harness prints that same line). The build lives outside the repo and is shared by
  every worktree; a fresh `npm ci` installs `playwright-core` but never the browser.
- The WebKit run ignores Chrome's `mobile` emulation flag (Playwright has no per-page
  equivalent); the app's breakpoints are width-only, so the phone/tablet checks measure the same thing.
- The app fetches the LIVE Google Sheet on load; with no network it falls back to
  `data/snapshot.json` — since 2026-09-01 not automatically: the loading card fails and offers
  "Continue with the copy saved on …", which the e2e harness clicks for you (screenshotting it
  as `loading-failed.png` first). That's expected, not a bug.
- Student state persists in localStorage per origin; drivers call `localStorage.clear()` and
  reload to get a clean slate.
- Each browser clears only its own screenshots (`.e2e-out/*.png` vs `.e2e-out/webkit/` and
  `.e2e-out/firefox/`), so the runs can be compared side by side. A Chrome run with `E2E_ONLY`
  still clears ALL the top-level Chrome PNGs — run the full suite again before comparing.
- Firefox picks a free BiDi port itself (`E2E_DEBUG_PORT=0`, its default here) and prints it.
- A run refuses to start when its preview port (or Chrome's DevTools port) already answers —
  another run is using it; set `E2E_PORT` / `E2E_DEBUG_PORT`, or free the port (above).
- Runs side by side do not share files: what a driver hands to the page (a record to load) is
  written through `runFile()` into a temp folder named by the preview port (2026-12-19; before
  that, two engines at once could load each other's record and fail a check for no fault of the page).
- WebKit (Playwright's build) keeps answering `visibility: hidden` from `getComputedStyle` for the page
  behind the opening notice after it closes, though it paints the page normally (found 2026-12-11).
  So `webkit.mjs` clips element shots by the element's box, as the Chrome and Firefox wrappers do,
  rather than using Playwright's `locator.screenshot`, whose visibility check timed out. A check that
  reads computed visibility in WebKit right after the notice reads that stale value.
- `npx` misbehaves if any parent folder name ever contains a colon — see MAINTENANCE.md.
