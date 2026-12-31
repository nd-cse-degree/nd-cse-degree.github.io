# CSE Graduate Degree Simulation — project instructions for Claude Code

## What this is
A static, client-side web app for Notre Dame CSE graduate students. A student enters the
courses they have taken (or are taking), grades, and milestones — or uploads their ND
unofficial transcript PDF, parsed entirely in the browser — and the app reports, requirement
by requirement, whether they currently satisfy the **MSCSE** (Graduate Handbook §3) or **Ph.D.**
(Graduate Handbook §4) degree requirements, with the handbook section cited next to every line.

**It checks the course-relevant requirements only** (DGS 2026-12-19: "reduce its checking to
course-relevant requirements. Things after OCE, e.g., dissertation, and all other requirements can
remain on the app to show the deadline, but no active checking/monitoring are needed"). The steps
after the coursework — the research component of the qualifier, the Oral Candidacy Exam, admission
to candidacy, the defense and the dissertation, the MSCSE's thesis or project report, both time
limits — are **date lines**: a title, when it is due and its policies, in the last group ("Dates to
keep in mind"), with no status, no date box, no Next step, review item or to-do (the one date still
entered is the day the OCE was passed — a plain fact under Milestones that opens the MSCSE along the
way and the semester of graduation). Never turn one back
into a checked row, and never read a date line's date to judge anything, without asking the DGS
(`docs/CLAUDE-HANDOFF.md`, "What the page checks and what it only dates"). The advisor, with its
tenured/tenure-track questions, stays fully checked (DGS: "TTT is important").

**The app is built, tested, and in maintenance.** Before changing rule logic or architecture,
read `docs/CLAUDE-HANDOFF.md` — the context capsule from the session that built it (non-obvious
design decisions, invariants, and recipes for common maintenance asks). The humans' guide is
`README.md` (Track A: sheet edits without code; Track B: changing the app with Claude Code or
Codex); deeper ops notes are in `MAINTENANCE.md`. `AGENTS.md` points Codex and other agents at
this file — keep the two consistent.

The Director of Graduate Studies (DGS) changes every few years. The next DGS must be able to
update which courses count, and the tunable numbers, by editing a Google Sheet — without
touching code and without the original author.

## Hard constraints (do not relax these without asking)
- **No backend, no database, no login.** Student data never leaves the browser (localStorage,
  plus export/import of a JSON file so a student can move between devices; transcript PDFs are
  parsed locally by bundled pdfjs). Nothing is sent to any server other than the read-only
  fetch of the rules sheet. The UI promises this explicitly (FERPA) — keep the promise true.
- **Static deployment.** `npm run build` must produce a `dist/` folder that works on GitHub
  Pages and also works if copied to any plain web host or embedded in an `<iframe>` on
  cse.nd.edu. Use relative asset paths.
- **Policy lives in the sheet, structure lives in code.** Which courses count, their core-area
  and specialization-group tags, and every numeric threshold the DEPARTMENT sets come from the
  Google Sheet. A number set above the department — the Graduate School's Academic Code or DGS
  Handbook — lives in code beside its quoted sentence, never as a Parameters key (DGS 2026-09-27,
  2026-10-04; README § A5b lists them, and a new one is added there). The *shape* of the
  requirements comes from the handbook and is implemented in code with a comment quoting the
  handbook sentence and its § number.
- **Never guess.** If a course is not in the sheet, or the sheet says `dgs_approval`, tell the
  student "needs DGS review" rather than silently counting or rejecting it. A missing
  parameter renders "cannot evaluate", never a default.
- **Cite everything.** Every requirement row carries the § it comes from — behind the card's "Relevant
  Policies" selector since 2026-10-03 (DGS), with its document named: "CSE §" is the CSE handbook, "Academic Code §"
  and "DGS Handbook §" are the Graduate School's (`src/ui/citations.ts` labels bare sections on every surface).
- **Maintainable by a stranger.** Plain, commented code; docs written for a future DGS.

- **University names in the ExternalCourses tab are never altered** (DGS 2026-10-07). Each was read
  from an official transcript by the app's import and pasted from a review request; a future
  transcript from that school must read the same name. Neither an AI agent nor the DGS renames,
  abbreviates, re-cases or "cleans" one — not even a name that looks like a header fragment
  ("GEORGIA INSTITUTE OF TECHNOLOGY OFFICIAL DOCUMENT INFORMATION" is Georgia Tech's) — and a
  change to the transcript reader's name extraction must keep reading the names already listed.

- **The app's GitHub organization publishes no other Pages site** (DGS 2026-12-11, red-team RT-222; the
  organization `nd-cse-degree` since the move of 2026-12-21). Students' saved records live in the
  browser storage of `https://nd-cse-degree.github.io`, an origin every Pages site of the
  organization shares, so a second one could read and change them. Never turn on Pages for another
  repository of it. Other department pages belong to the organization `nd-cse`, which only links here
  (`nd-cse.github.io/degree-check` and `/courses`; MAINTENANCE.md, Repo peculiarities); the app is never
  served from there. The old account, `tjungND`, publishes only the page of `old-address/`, for the same
  reason. Never transfer or rename the repository or the organization: the address is their name, and a
  record saved at one address cannot be read at another.

## Sources of truth (read these before touching rule logic)
1. `policy-sources/CSE-Graduate-Handbook-live.pdf` — the current edition (“Updated September
   2026”; the DGS replaces this file in place when a new edition is adopted, 2026-10-02 — the July
   2026 PDF it replaced is in git history under `docs/`). §3 (MSCSE) and §4 (Ph.D.). When code and
   handbook disagree, the handbook wins; flag the discrepancy instead of silently choosing. After
   replacing it, run `npm run handbook-text` and commit `src/ui/handbook-text.ts` and
   `public/handbook-text.json` — the section chips' hover text (DGS 2026-10-05; fetched on the
   first hover since 2026-10-22); `tests/handbook-text.test.ts` fails until you do.
2. Google Sheet **CSE-Degree-Checking-Rules** (renamed from CSE-Degree-Audit-Rules, 2026-09-05) — the DGS-editable data (tabs Courses — CSE courses —, NonCSECourses — Notre Dame's other departments, DGS 2026-12-26 —, Parameters,
   Categories, ExternalCourses, Universities). Published-CSV URLs: `data/sheet-urls.json`. Schema: `data/README.md`.
3. `docs/DECISIONS.md` — every interpretation decision already made, with dates and reasons.
   Read it before re-deciding anything; append when a new call is made. Its companion
   `docs/HANDBOOK-REVISIONS.md` is the other direction: the questions the audit forced whose
   answer belongs in the HANDBOOK, written for the graduate committee. Add to it whenever a
   decision only papers over a gap in the handbook's own text.
4. `docs/CLAUDE-HANDOFF.md` — engineering decisions, invariants, verification, recipes.

(The build-time starter kit — the pre-build prototype `reference/CSE-Degree-Audit.html`, whose rule
logic was superseded and found buggy, `START-HERE.md`, `KICKOFF-PROMPT.md`, the seed spreadsheet
`CSE-Degree-Audit-Rules.xlsx` and the Banner sweep `cse_courses.csv` — was removed on 2026-09-14;
it lives in git history only. `DGS-READ-THIS.md` was replaced by `README.md` on 2026-09-01.)

## Architecture (as built)
- Vite + TypeScript, vanilla UI, zero runtime dependencies except two lazily-loaded ones:
  `pdfjs-dist` (transcript PDFs) and `tesseract.js` (opt-in OCR of scanned external
  transcripts — self-hosted engine + English model in `public/ocr/`, ~6 MB, 4 MB as downloaded, fetched
  same-origin only when a student explicitly chooses OCR, or — for the university's name
  alone, read from the logo at the top of page 1 — when an external transcript's text names
  no university, DGS 2026-12-07).
- `src/engine/` — pure functions only: `audit(student, rules, today)`. No DOM, no fetch, no
  `Date.now()` ("today" is an argument so tests are deterministic). One function per
  requirement with its handbook sentence quoted above it; stable requirement ids in `audit.ts`.
- `src/data/` — published-CSV fetch → parse → validate → typed `Rules` (the fetch starts in each
  page's `<head>` while the script downloads — `src/data/head-start.ts`, 2026-10-26; the page's HTML also
  holds the loading card, `src/ui/loading-card.ts`, 2026-12-29). Validation reports bad
  rows in plain English (the person who broke it is a DGS editing a spreadsheet). On fetch
  failure: THROW a typed `RulesLoadError` — the loading card (`src/ui/loading.ts`) then suggests
  reloading first and offers `data/snapshot.json` (raw CSV text) as a student-chosen fallback,
  never automatically (DGS decision 2026-09-01). The rules are dated against that snapshot
  (`src/data/rules-date.ts`): Google sends no Last-Modified header, so "when did the rules last
  change" = when the six-hourly sync first saw the current content.
- `src/ui/` — form, course table with sheet-driven autocomplete, transcript upload + preview,
  report. All user-entered text rendered via `textContent`, never innerHTML. `app.ts` is the
  render loop and the cards that read the mutable record; the pieces with a clean interface live
  beside it (refactor 2026-09-20): `nd-row.ts` and `external-rows.ts` (the Transcripts card's rows), `nd-upload.ts` and
  `external-upload.ts` (the reading, the preview and the Add, loaded at the Import click),
  `toasts.ts`, `stamp.ts` (the "Checked with" line every result carries — rules fingerprint,
  handbook edition, build — and the saved file's stamp; `npm run reproduce -- <saved file>` re-runs
  one, 2026-10-11), `focus-keeper.ts` (focus restored by `data-key` across re-renders), `refusals.ts`
  (out-of-range numbers kept in their box), `form-helpers.ts`, `email-html.ts`
  (what the generated emails share; what the page itself reads of a request is in `request-items.ts`), `brand.ts` (the University's mark and the department's name at
  the top of both pages — the University's own files, unmodified, `src/images/`, placed by its rules; DGS
  2026-12-22). The look is cse.nd.edu's since 2026-12-22 (docs/CLAUDE-HANDOFF.md, "The design"); its two
  typefaces are served from `src/fonts/`, never from a font service. The public course rules are three
  pages with two scripts, `src/courses.ts` for the first and `src/courses-reviewed.ts` for the other two,
  over one controller, `src/ui/course-rules.ts` (DGS 2026-12-22, 2026-12-24; read-only, no student data): `courses.html`
  (ND CSE courses, `src/ui/courses-page.ts`), `courses-non-cse.html` and `courses-non-nd.html` (the other
  departments' and other universities' courses the DGS has reviewed, `src/ui/reviewed-courses-page.ts`);
  `src/ui/course-lists.ts` says which course is on which and has their one search; `src/ui/course-answers.ts` says
  what a row answers, for them and for the self-check's “Why?” (`src/ui/course-why.ts`, DGS 2026-12-24). Each asks which
  degree unless its address says so (`?view=phd`, `mscse` or `all`; `src/ui/degree-view.ts`, DGS 2026-12-29), and one degree's
  view shows nothing that is only for the other. All pages are built by
  Vite from `vite.config.ts` `rollupOptions.input`. What comes with a page and what later: docs/CLAUDE-HANDOFF.md, “What loads when”. `src/ui/embed.ts` is the `?embed=1` mode the pages
  share — the page trimmed to sit in an ND WordPress iframe, and (the course rules only) the
  height it broadcasts to the parent so the frame resizes; the allowlist of parent origins lives
  there and nowhere else, and the page never listens for an incoming message.
- `src/transcript/` — ND unofficial-transcript PDF → text → courses, all in-browser
  (`pdf.ts` + `layout.ts`: pdfjs runs → lines, reading two-column Banner pages column by
  column; `nd-markers.ts`: the shared "is this Notre Dame's transcript?" test; `parse.ts` also
  reads the ENTRY TERM, the degrees awarded and each row's UG/GR level, so a combined
  transcript's pre-entry Notre Dame courses become prior coursework — `src/ui/prior-nd.ts`);
  plus
  `external.ts`, the best-effort parser for transcripts from OTHER universities (all four
  transcript imports live in the single "Transcripts" card: Notre Dame + Previous
  Undergraduate (Ph.D. tab only, DGS 2026-10-27)/Master's/Ph.D.; system-generated PDFs are read directly, scanned ones via the
  opt-in in-browser OCR, English-language transcripts only; everything previewed and
  student-corrected before it is added; every course still needing a DGS decision — ND or
  external — feeds ONE combined review request in the "Ask the DGS to review" card). Matched against the sheet's optional
  ExternalCourses tab (`src/data/external.ts`) for §4.4.1 core-knowledge confirmation and §5.2
  transferability — unmatched courses always show "not yet reviewed by the DGS".
- `tests/` — **node's built-in runner** (`node --test`; that's why relative imports carry `.ts`
  extensions). One JSON fixture per student scenario in `tests/scenarios/`; add a scenario for
  every bug fixed. `tests/verdicts.json` pins every row of every scenario (2026-10-11): an engine
  change that moves one fails `npm test` with the list — show the list to the DGS, then
  `npm run verdicts -- --update` and commit the file with the change. `npm run e2e` drives real headless Chrome, `E2E_BROWSER=webkit npm run e2e`
  Safari's engine, `E2E_BROWSER=firefox npm run e2e` Firefox, `E2E_BROWSER=opera npm run e2e`
  Opera and `E2E_BROWSER=safari npm run e2e` real Safari (its window opens; the Mac must be
  unlocked) through the same drivers (see
  `.claude/skills/run-app/`).
- `old-address/` — the page the app's OLD address serves since the move of 2026-12-21 (plain files, no
  build; the old repository holds a copy). It gives a student the record saved in their browser there as
  a file that "Load a file" here reads, so its storage keys and file shapes must stay the app's
  (`tests/old-address.test.ts`, `scripts/e2e/drive-old-address.mjs`). The app itself does not mention it
  (DGS 2026-12-26).
- `check.html`, `src/request-check.ts`, `src/check/` — the request check (DGS 2026-12-29: “Build
  it”; its first address, `public/request-check.html`, sends the browser on): for the DGS, the ADGS and the
  Grad Admin, linked from no page. It reads a downloaded request email and the PDFs inside it, in the
  browser, and lists where they differ; every request email ends with a check code over its “do not
  modify” part (`src/ui/check-code.ts`). It shows where to look and proves nothing, it stores nothing, and
  it is built in a second Vite pass. docs/CLAUDE-HANDOFF.md, “The request check”.
- `scripts/sync-sheet.ts` + `.github/workflows/` — six-hourly sheet snapshot (rewritten, committed
  and redeployed only when the sheet content changed), CI tests, Pages deploy.

## Working rules
- **What the student sees first (DGS 2026-10-03 — "apply this to future changes too").** A result card on
  the right shows what is satisfied by what: the title, the status, the deadline, the facts and the courses
  counted. Every explanation, reason, next step, Graduate School form and citation is written in the engine
  as a `{ note }` detail part, which the card folds behind its "Relevant Policies" selector (what the course rules say
  of the student's courses is behind "Why?", 2026-12-24; plain text in `detail`;
  the emails print the facts, and of a note only the `summary` that marks a sentence about THIS student, DGS
  2026-12-23 — a row that waits for someone needs a fact or a `summary` saying for what). An open row reads “In progress” only
  while something for it is under way, and its facts name it (`underWay`); otherwise it reads “Not met” and says
  what is needed (DGS 2026-12-24). On the input side, anything that is not the common standard case goes behind a
  `rareFold(...)` selector (`src/ui/form-helpers.ts`), open once the record holds an answer in it — except Your standing's selectors, which stay closed unless they need attention (a warning, an unanswered transcript gap) and show what is on file in their summary line (DGS 2026-10-04).
- Start non-trivial work in plan mode; show the plan before writing code.
- Before implementing or changing a requirement, quote the handbook sentence in a comment with
  its §, and check `docs/DECISIONS.md` for an existing interpretation.
- Ask before changing the sheet schema (column names, allowed values, parameter keys). The
  schema is a contract with humans; changes need matching updates to `data/README.md`,
  `MAINTENANCE.md`, `KNOWN_PARAMETER_KEYS` (engine inputs — missing = error) or
  `DISPLAY_PARAMETER_KEYS` (page text only, e.g. `rules_effective_date` — missing = warning),
  the sample CSVs, and the test fixtures.
- Record every new interpretation choice in `docs/DECISIONS.md` (date, question, decision, who).
- `npm test` and `npm run build` must pass before you say something is done; run `npm run e2e`
  for UI-visible changes and look at the screenshots.
- Do not add analytics, tracking, runtime network calls beyond the sheet fetch (same-origin
  loads of the app's own bundled assets, e.g. `public/ocr/`, are fine), or any dependency
  without saying why.
- Never let a `:` (colon) into any parent folder name — it breaks npm's PATH and vite's module
  loader (details in `MAINTENANCE.md`).
- The project is dual-licensed by the University of Notre Dame (free for non-commercial use,
  paid commercial license via the IDEA Center). Do not edit, remove, or add license files or the
  README's License section unless the DGS asks; do not add dependencies whose licenses conflict
  with redistribution.

## Session protocol (how the DGS works with Claude on this repo — Claude Code Desktop, Code tab)
- The DGS keeps ONE long-lived Desktop session for this repo (never archived; a second session would
  mean a second branch to reconcile). Desktop runs the session in its own git worktree under
  `.claude/worktrees/<name>/` on the branch `claude/<name>`; the first command of a new session is
  `npm ci` (a worktree starts without `node_modules`). A session opened on the clone itself
  (`~/ClaudeCode/degree-audit-app`, no worktree) first makes its own `claude/<name>` branch there.
- Start by reading `docs/CLAUDE-HANDOFF.md`, `docs/STATE.md` (where things stand, open items) and
  the newest rows of `docs/DECISIONS.md`. Never re-decide a recorded decision; append a row for
  every new one. Keep `docs/STATE.md` and the handoff current as you go, not at the end.
- The DGS sends numbered lists of changes; answer them by number. Verify EVERY change before
  calling it done — `npx tsc --noEmit`, `npm test`, `npm run build`, `npm run e2e`, and look at the
  screenshots — and check Safari's engine and Firefox too when layout changed (`E2E_BROWSER=webkit
  npm run e2e`, `E2E_BROWSER=firefox npm run e2e`; Chromium alone missed a Safari-only bug on
  2026-09-06 and a Firefox-only one on 2026-10-10). Show the result (screenshot or preview)
  in the reply that delivers it. Since 2026-10-04 (DGS: "From now on, commit and give the line to
  merge and push without my approval") a verified batch is committed at once, and since 2026-10-27
  Claude pushes it too (below); revisions the DGS asks for afterwards are new commits.
- Commit on the session's branch under the DGS's own git identity (Taeho Jung <tjung@nd.edu>, the
  global git config on his Macs) with the change explained in the message. Before each commit that
  ships, run `git fetch origin && git merge origin/main` (the sheet-sync Action commits
  to `main` every six hours) and re-run the checks if anything came in.
- `origin` is `https://github.com/nd-cse-degree/nd-cse-degree.github.io.git` since the move
  of 2026-12-21. A clone whose `origin` is still the old repository (`tjungND/ND-CSE-…`, read-only now)
  is pointed at it first: `git remote set-url origin <that address>`.
- Claude pushes each verified batch itself (DGS 2026-10-27; until then the DGS pasted
  `cd ~/degree-audit-app && git pull --ff-only && git merge --no-edit <branch> && git push`).
  After the commit and the merge above, `git push origin HEAD:main` fast-forwards `main` to the
  session's branch tip. If GitHub refuses it because the sheet-sync Action's snapshot commit landed
  in between, fetch, merge `origin/main` and push again — no re-check needed, since only the Action
  writes `data/snapshot.json` and it cannot conflict (the reason the paste line dropped
  `--ff-only` on 2026-09-28). The reply then says what was deployed (GitHub Pages redeploys `main`
  within a minute or two). Never `--force`, never rewrite history that has been pushed, never push
  a `claude/` branch, open a PR or use "Continue in → Claude Code on the Web". Git signs in with
  the GitHub CLI's login (`gh auth login`, then `gh auth setup-git`, once per Mac — MAINTENANCE.md);
  if a push is refused for credentials, say so and give the DGS that command, never ask for a token.
- FERPA (DGS 2026-12-04, replacing "never open a real transcript"): a student record — a real
  transcript included — is opened and processed only inside FERPA-approved tools, and is never sent
  or transmitted outside them. Claude on **Notre Dame's enterprise plan** is one: a session there may
  read a real transcript the DGS gives it, from a path on the DGS's Mac outside the repo. The DGS signs
  in to two other plans with the same address, a personal subscription and a team plan, and neither is
  approved (DGS 2026-12-27): a session on one of them works from public data only. This file is the same
  on all three, so find out which plan a session is on before opening a record (the transcript-sweep
  skill, step 0). **Codex on the DGS's Mac** is another, in the account it was signed in to when the DGS
  named it (2026-12-28: "that Codex is FERPA-approved"); Codex on another machine or account is not.
  Nothing else counts as approved unless the DGS names it — not git or GitHub (so nothing read
  from a record enters the repo: no fixture, doc or commit message carries a name, id, course list or
  grade from one; fixtures stay invented lines of the same shape), not another AI tool,
  not an artifact, a web search or fetch, a cloud session or task, or a connector to another service (Gmail,
  Drive, Sheets). A working copy stays in the session's scratchpad and is deleted when the work is
  done. `npm run diagnose` (shapes only) remains the way to report a layout from anywhere else.
- **Only synthetic records on GitHub** (DGS 2026-12-04: "Real records should never appear on Github. On
  Github, only synthetic ones can be posted."). Nothing pushed — code, tests, fixtures, docs, commit
  messages — holds a line, row, grade, term, course list, identifier, name or figure read from a real
  record, a student's or the DGS's own. A misread found on a real record is pinned with invented lines
  written fresh in its shape (never a real line edited), and the docs describe the shape, not the
  record. A course's catalog title alone and the rules sheet's own rulings are not records. The history
  was rewritten on 2026-12-04 to take out what had been committed (DECISIONS 2026-12-04), and again on
  2026-12-19 for a student's given name quoted in docs/STATE.md since 2026-12-17 (DECISIONS 2026-12-19;
  a quoted DGS request is checked for a name before it is committed). Each was the DGS's order: a
  session never rewrites pushed history on its own. A clone made
  before the later one is never pushed from or merged back: delete it and clone again
  (`tests/no-pre-purge-history.test.ts` fails in one that merged `origin/main`).
- **Nothing from a transcript on GitHub** (DGS 2026-12-04, later: "starting from now, never store
  anything from transcripts on Github"). Not a line, row, value, course title, name, date, term,
  the wording of its key or legend, a screenshot, a crop or the file — from any real transcript,
  whatever it seems to reveal. Tests imitate a layout with invented lines in invented words; only
  the layout's generic vocabulary the reader must recognize (column headers, section headings such
  as "INSTITUTION CREDIT", the totals labels) may appear in code and tests. Docs and commit messages
  describe a case's shape in general words, never by quoting the transcript. One exception (DGS
  2026-12-27): the values of a university's own printed key — its table from marks to letters, its
  course-number ranges, its credit system — go in the sheet's Universities tab, which is public and
  copied here. They are the university's, not the student's; never the key's sentences, nor whose
  transcript, which year or which file.
- Wording: "Grad Admin" is the Graduate Program Administrator; every student-facing string Claude
  drafts is listed, numbered, in the reply that delivers it, for the DGS to edit (the first round, W1–W47, was approved in full and its
  file removed on 2026-09-06; `docs/WORDING-REVIEW.md` is back as the running wording register).
