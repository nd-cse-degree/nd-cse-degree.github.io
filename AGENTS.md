# Instructions for AI coding agents (Codex, Claude Code, and others)

This repository's agent instructions live in **`CLAUDE.md`** — read it in full before doing
anything. Then read `docs/CLAUDE-HANDOFF.md` (design decisions, invariants, recipes),
`docs/STATE.md` (where things stand, open items — keep it current) and
`docs/DECISIONS.md` (every policy interpretation already made). The guide for the humans you are
working with is `README.md`; its Track B describes the workflow they expect from you.

The non-negotiables, spelled out in `CLAUDE.md`:

- No backend, database, login, analytics, or runtime network call other than the read-only fetch
  of the rules sheet. Student data — including uploaded transcript PDFs — never leaves the browser.
- Policy lives in the Google Sheet, structure lives in code. Never hard-code a course number or a
  threshold the department sets; a number set above the department (the Graduate School's
  Academic Code or DGS Handbook) lives in code beside its quoted sentence, never as a Parameters
  key (README § A5b lists them). Quote the handbook sentence and its § above every requirement.
- Never guess: unknown course, missing parameter, or unapproved item ⇒ "needs DGS review" or
  "cannot evaluate", never a silent default.
- The page checks the course-relevant requirements only (DGS 2026-12-19). The steps after the
  coursework — the research component, the Oral Candidacy Exam, admission to candidacy, the defense
  and dissertation, the MSCSE's thesis or project report, both time limits — are date lines: shown,
  never checked, with no status, date box, Next step, review item or to-do (only the day the OCE
  was passed is still entered, as a plain fact). Do not turn one back into a checked row without
  asking the DGS. The advisor stays fully checked.
- Plan before non-trivial changes and ask the DGS every policy question you cannot settle from the
  handbook; record each answer in `docs/DECISIONS.md` (date, question, decision, who).
- Ask before changing the sheet schema (column names, allowed values, parameter keys).
- FERPA (DGS 2026-12-04): a student record — a real transcript included — is opened only inside
  FERPA-approved tools and never sent outside them. Two are approved: Claude on Notre Dame's enterprise
  plan (the DGS's personal subscription and team plan, on the same address, are not: DGS 2026-12-27), and
  Codex on the DGS's Mac, in the account it was signed in to when the DGS named it (DGS 2026-12-28). No
  other agent, machine or account is unless the DGS says so: there, use `npm run diagnose`, which prints
  shapes only. Nothing read from a record enters the repo:
  on GitHub only synthetic records may appear, in code, tests, docs and commit messages alike —
  and nothing from a transcript at all (DGS 2026-12-04): no line, title, name, date or key wording.
  A clone from before the history rewrites (2026-12-04; 2026-12-19, a student's given name in a quoted
  request) is never pushed from or merged back — re-clone
  (`tests/no-pre-purge-history.test.ts` fails in one).
- Never alter a university name in the ExternalCourses tab: each is what the import read from an
  official transcript, and future transcripts must read the same name (DGS 2026-10-07). The
  transcript reader must keep reading the names the sheet already lists.
- The app's repository is https://github.com/nd-cse-degree/nd-cse-degree.github.io since
  the move of 2026-12-21. A clone whose `origin` is still the old one (`tjungND/ND-CSE-…`, read-only now)
  is pointed at it before anything else: `git remote set-url origin
  https://github.com/nd-cse-degree/nd-cse-degree.github.io.git`.
- Never turn on GitHub Pages for another repository of the organization `nd-cse-degree`, nor of
  the old account `tjungND` (which serves only the page of `old-address/`): the sites of an account
  share the origin whose browser storage holds students' saved records (DGS 2026-12-11, 2026-12-21).
  Never transfer or rename the repository or the organization: the address is their name. Other
  department pages belong to the organization `nd-cse`, which only links to the app; never serve the app from it.
- `npm test` and `npm run build` must pass before you call anything done; run `npm run e2e` for
  UI-visible changes (and `E2E_BROWSER=webkit npm run e2e` — Safari's engine — and
  `E2E_BROWSER=firefox npm run e2e` when layout changed; `E2E_BROWSER=safari npm run e2e` runs
  real Safari when the Mac is unlocked, `E2E_BROWSER=opera npm run e2e` Opera) and look at the screenshots. Add a scenario in `tests/scenarios/` for every bug fixed. `tests/verdicts.json` pins every row of every scenario: an engine change that moves one fails `npm test` with the list — show it to the DGS, then `npm run verdicts -- --update` and commit the file with the change.
