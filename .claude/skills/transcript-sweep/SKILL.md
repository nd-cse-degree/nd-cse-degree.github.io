---
name: transcript-sweep
description: Sweep the DGS's folder of real transcript PDFs (iCloud Drive › Downloads › CSE Degree Audit) — rename each new PDF to the student's name and degree, import every new or affected one with the app's own readers (node, the browser, the browser's OCR), check each row against the page images, fix the readers where they misread, log the results in the folder's VERIFICATION-LOG.md and rename the correct ones `-verified`. Use when the DGS says there are new PDFs to verify, asks to rename the transcripts by name, or asks to check transcripts against the simulation tool.
---

# Transcript sweep: rename, verify, fix

The DGS drops real transcripts into a folder on his Mac and asks for them to be named
consistently and checked against the app (DGS 2026-12-09: "once a transcript is known to be
correct, change the file name … and keep a log about it so that you don't re-verify them";
2026-12-16: "There are more PDFs here to verify. Try to import them and fix any errors you
observe."). This skill is that whole job, start to finish.

The folder: `~/Library/Mobile Documents/com~apple~CloudDocs/Downloads/CSE Degree Audit/`.
Its log: `VERIFICATION-LOG.md` in that folder — never in the repo.

## Records rules (read first; they override convenience)

- A real transcript is opened only in this Claude account (FERPA-approved, CLAUDE.md, DGS
  2026-12-04). Working copies, dumps, page images and browser output go to the **session
  scratchpad** and are deleted when the sweep ends. Never to the repo, an artifact, a cloud
  session, another tool, a web search or a connector.
- **Nothing from a transcript goes to GitHub**: no line, title, name, grade, term, university
  wording, screenshot or count in code, tests, docs or commit messages. A misread is pinned with
  **invented lines written fresh in its shape** (never a real line edited); docs and commits
  describe the shape in general words. Before each commit, compare the diff against the record's
  dump for shared strings beyond generic column headers, and reword anything that matches.
- The folder's log may name files (they are students' names) because it stays in the folder.
- University names already in the rules sheet's ExternalCourses tab are never altered (CLAUDE.md).

## 1. Take stock

1. Read `VERIFICATION-LOG.md` (sections: Verified, Not verified yet, Sweeps).
2. The work list:
   - **new**: every `*.pdf` the log does not name;
   - **re-check**: a `-verified` file whose reader changed after the commit its row gives —
     `git log <commit>..HEAD -- src/transcript/` in the repo shows any change (`parse.ts` and
     `nd-markers.ts` read Notre Dame; `external.ts`, `layout.ts`, `ocr*.ts`, `marks-memo.ts`
     read the rest). Re-check it **against that commit**, not only against today's code: check
     the commit out in a scratchpad worktree (`git worktree add --detach <dir> <commit>`, then
     symlink `node_modules`), read the file there and at HEAD with the same rows-only script
     (`pdfToLinesNode` + `parseTranscript` / `parseExternalTranscript`, imported from the root
     given), and compare. A difference is a regression until the page images say otherwise
     (2026-12-17: two had gone unnoticed since 2026-12-09). Remove the worktrees afterwards;
   - **not verified yet** files only when the DGS asks, or when a fix in this sweep touches
     their reader (they are read again in step 5 anyway).
   Skip everything else. Say what is on the list before starting.
3. `git status` clean on the session branch, `git fetch origin && git merge origin/main`.

## 2. Rename new files by name

The folder's convention is `<Given>-<Family>-<Level>[-<tag>].pdf`, e.g. `Jane-Doe-PhD.pdf`
(shape only — never copy a real name into the repo).

- **Name**: the student's name as the transcript prints it, in Latin letters, given name first
  and family name last (a transcript printing `DOE, JANE Q` is `Jane-Doe`); capitalised words;
  middle names and initials dropped; accents dropped (`José` → `Jose`); a hyphenated given or
  family name keeps its hyphen only if that is unambiguous, else join the parts (`MaryJane`).
  Read the name from the text (`read-node.mts <file> --head 40`), or from page 1's image for a
  scan (`--pages`).
- **Level**: the degree the transcript records, not the program the student is in now:
  `BS` (any bachelor's printed as B.S., B.Sc., B.A., B.S.E.), `BEng` / `BTech` when printed so,
  `MS` (M.S., M.Sc., M.A.), `MEng`, `PhD`; `4+1` for one record holding a bachelor's and a
  master's of a combined program. A Notre Dame graduate transcript is named by its graduate
  program (Ph.D. → `PhD`, MSCSE → `MS`).
- **Tag**, only when needed to tell two files apart: a second transcript of the same level from
  another school gets a short school tag (`-CSU`); a newer copy of a logged file gets
  `-updated`.
- Never overwrite: check the target does not exist, then `mv -n`. Record the old name in the
  log row's "was" column (the original download name is fine there — the log stays local).
- If the name or level cannot be read with confidence, leave the file named as it is, say so,
  and ask the DGS.

## 3. Import each file with the app's readers

All commands from the repo root; all output to the scratchpad (`$SP` below).

```bash
node --experimental-strip-types .claude/skills/transcript-sweep/scripts/read-node.mts "<folder>/<file>.pdf" --pages "$SP/<file>-pages" > "$SP/<file>.node.txt"
```
```bash
node .claude/skills/transcript-sweep/scripts/read-browser.mjs "<folder>/<file>.pdf" "$SP/<file>.browser.json" --ocr
```

- `read-node.mts`: the reader that claims the file (Notre Dame `parse.ts` or another
  university's `external.ts`), every row, the printed-totals check, entry term / GPA / degrees
  (Notre Dame) or university / conferral (others); `--pages` renders every page at ~150 dpi.
- `read-browser.mjs`: the same modules in headless Chrome on a local dev server; with `--ocr`
  the browser's own OCR (the bundled engine), which is what a student gets for a scan. **A scan
  is judged on the browser's OCR reading only** — the node OCR bench reads differently. Use
  `--ocr` for a file with no text layer or a scanner's invisible layer (node says which). OCR
  takes about a minute a page. Run two at once only with different `--port` / `--debug-port`.
- Which slot a student would use: a Notre Dame transcript goes in "Current ND Unofficial …
  Transcript"; another school's in "Previous Undergraduate / Master's / Ph.D. Transcript" by its
  degree. The reader is the same; the slot only changes how the rows are filed.

## 4. Check every row against the page

Automatic checks (they found most bugs so far):
- every course line on the page is a row, and no course-like line was left unread;
- every printed term / cumulative / overall total matches the rows (Notre Dame:
  `totalsMismatchesOf`; others: `printedTotals` against the rows);
- each row's code, title, credits, grade and term on its own printed line; each term against
  the nearest term heading; titles whole (not cut, not carrying the next column);
- university name as printed (or read from the logo); entry term and GPA as printed (Notre Dame).

Then the **page-image check**: Read every page PNG and compare it row by row with the dump. It
catches what the automatic checks cannot (a word dropped as a watermark, titles centred over
their row, OCR numeral glyphs). For a long record, a subagent may do it — give it the PNG paths
and the dump path in the scratchpad, ask for a list of discrepancies, and verify its claims
yourself on the image.

A file with no discrepancy → step 6 as verified. Rows flagged ⚠ for the student are fine only if
their values are right; a flag does not excuse a wrong value.

## 5. Fix what misreads

Follow CLAUDE.md's working rules and the handoff's transcript notes (`docs/CLAUDE-HANDOFF.md`,
bullet "The DGS's transcript folder and its log", and the reader invariants beside it).

1. **Before changing anything**, save every folder file's current reading as a baseline in the
   scratchpad: `read-node.mts` for each text-layer file, `read-browser.mjs --ocr` for each scan
   whose reader you will touch.
2. Find the cause in the reader. Never guess: a value the page does not settle stays unread
   or flagged for the student (DGS 2026-12-10: "leave it flagged"); a reading that is a policy
   choice is a question for the DGS, with a recommendation.
3. Pin it first with a failing test of **invented** lines in the misread's shape
   (`tests/*.test.ts`), then fix.
4. Verify: `npx tsc --noEmit`, `npm test`, `npm run replay` (0 regressions on the three
   corpora), `npm run build`, `npm run e2e`; `npm run ocr-bench` when OCR code changed
   (docs/OCR-BENCHMARK.md says how to compare). Then re-read **every** folder file against its
   baseline: only the intended rows may change; a verified file that reads differently is
   re-checked against its pages before anything ships.
5. Record: a `docs/DECISIONS.md` row for a new reading choice, a `docs/STATE.md` paragraph,
   the handoff's reader invariants when a new one exists, `docs/WORDING-REVIEW.md` for any new
   student-facing sentence. Commit and push per CLAUDE.md's session protocol, the message
   describing shapes only.

## 6. Log and rename

In `VERIFICATION-LOG.md` (keep its format):
- **Verified**: a row `| <file>-verified.pdf | <was> | <reader: slot (files)>, text layer/OCR |
  <commit> | <date> | <checks done> | <note: what was fixed> |`, then
  `mv -n "<file>.pdf" "<file>-verified.pdf"`.
- **Not verified yet**: `| <file> | <reader> | <why not, since which commit> |`.
- A re-checked verified file that still reads right: update its commit and date; one that no
  longer does: move it to Not verified yet and rename it back without `-verified`.
- **Sweeps**: one line for this sweep — date, app commit(s), files read, what was fixed,
  what was verified.
- Update the counts in the two section headings.

## 7. Finish

- Delete every scratch copy (`$SP` dumps, page images, browser JSON).
- Report to the DGS: each file by its new name — verified, or not and why; the fixes (commit,
  deployed); the checks run, and any skipped with the reason; new wording numbered; questions
  with a recommended answer.

## Known limits (so they are not re-litigated)

Read `docs/DECISIONS.md` rows from 2026-12-09 on before proposing a reader change: among them,
OCR-software visible text is read as printed (2026-12-17), a table whose values print a line
above their courses stays flagged (2026-12-10), the 1-credit cells of one scan stay unread by
decision (2026-12-07), and a one-course memo line is placed only by evidence.
