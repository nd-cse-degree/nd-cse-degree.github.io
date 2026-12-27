---
name: transcript-sweep
description: Sweep the DGS's folder of real transcript PDFs (iCloud Drive › Downloads › CSE Degree Audit) — rename each new PDF to the student's name and degree, import every new or affected one with the app's own readers (node, the browser, the browser's OCR), check each row against the page images, fix the readers where they misread, look up each university's grade scale and credit system online and fill them in on the rules sheet when they are missing, log the results in the folder's VERIFICATION-LOG.md and rename the correct ones `-verified`. Use when the DGS says there are new PDFs to verify, asks to rename the transcripts by name, or asks to check transcripts against the simulation tool.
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
  session, another tool, a web search or a connector. (Step 6 searches the web for a university's
  published rules; it says how little may go into the query.)
- **Nothing from a transcript goes to GitHub**: no line, title, name, grade, term, university
  wording, screenshot or count in code, tests, docs or commit messages. A misread is pinned with
  **invented lines written fresh in its shape** (never a real line edited); docs and commits
  describe the shape in general words. Before each commit, compare the diff against the record's
  dump for shared strings beyond generic column headers, and reword anything that matches.
  The rules sheet is public and copied to GitHub, so the same holds for it: only the university's
  name goes there, as the import reads it.
- The folder's log may name files (they are students' names) because it stays in the folder.
- University names already in the rules sheet's ExternalCourses tab are never altered (CLAUDE.md).

## 1. Take stock

1. Read `VERIFICATION-LOG.md` (sections: Verified, Not verified yet, Sweeps).
2. The work list:
   - **new**: every `*.pdf` the log does not name;
   - **exact copy**: a new file whose bytes are those of another PDF in the folder (same size,
     then `cmp -s`); step 2 replaces the older file with it, and it is not read again;
   - **updated transcript**: a new file holding the same student's record from the same school
     and level as a file already in the folder, with different bytes; step 2 keeps the newer of
     the two and moves the older to the Trash;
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

**Exact copies first** (DGS 2026-12-26: "If an exact copy is detected, remove the old one and
rename the new one so that the exact copy shows at the top when I sort files by 'date added'").
For each new file that is an exact copy:
1. The **older** file is the one the log names; between two files the log does not name, the
   one Finder shows as added first (read with `scripts/date-added.js`, as in 3).
2. Move the older file to the Trash through Finder, so the DGS can put it back:
   `osascript -e 'tell application "Finder" to delete POSIX file "<absolute path>"'`. Never `rm`.
3. Rename the new file to the older one's name: `mv -n "<new>.pdf" "<older name>"`, in the
   folder itself. A rename in its own folder keeps Finder's Date Added, so the copy the DGS just
   added sorts at the top by Date Added under the name the log already uses (never move it out
   of the folder and back). Check it with
   `osascript -l JavaScript .claude/skills/transcript-sweep/scripts/date-added.js "<folder>"/*.pdf | head`.
4. The log row stays as it is: the same bytes read the same way, so a verified file stays
   verified, and a file on the re-check list stays on it. Step 7 notes the replacement.

Two new files that are exact copies of each other: keep the one added later, move the other to
the Trash, and name the kept one as below.

**Then updated transcripts** (DGS 2026-12-26: "If there is an updated transcript for someone,
delete the old one and keep the newer one."). A new file is an updated transcript when it is the
same student's record from the same school and level as a file already in the folder (the same
name and level by the rules below; for Notre Dame, the same program) and not an exact copy.
1. Read both (step 3) and decide which is newer **from the records**: the later printed or issued
   date; else the later last term with courses; else more grades posted in the same terms.
   Finder's Date Added alone never decides it.
2. The newer one must hold every course of the older one; a grade posted where the older showed
   the course in progress, or a changed grade, is fine. If it drops a course, or the records do
   not settle which is newer, keep both, name the new file with `-updated`, and ask the DGS.
3. Otherwise move the **older** file to the Trash through Finder (as above; never `rm`). The
   DGS's word is "delete": the Trash is how, so he can put it back. Give the newer file the plain
   name, without `-updated`, by `mv -n` in the folder, so it keeps its Date Added. When the new
   download turns out to be the older record (an old copy downloaded again), it is the one moved
   to the Trash, and the file already logged keeps its name and row.
4. The newer file is read and checked like any new file (steps 3–4): its bytes are new, so the
   older file's `-verified` does not carry over. Step 7 says how its log row replaces the older's.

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
  another school gets a short school tag (`-CSU`); `-updated` only while the DGS decides between
  two copies of one record (updated transcripts, above).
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

A file with no discrepancy → step 6, then step 7 as verified. Rows flagged ⚠ for the student are fine only if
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

## 6. Fill in the university's grade scale and credit system

DGS 2026-12-24: when needed, "search online to find grade scale and credit system … Leave values
blank only when uncertain." Do it after step 5 (a fix may change the name the import reads), for
each university other than Notre Dame that this sweep read. The cells are in the rules sheet's
**Universities** tab; `data/README.md` ("`Universities` tab") has their formats.

**Is it needed?** Read `Universities!A1:G` (Google Sheets connector). Look something up only when
- the university has no row, or its `credit_system` is blank; or
- the transcript covers a bachelor's and a master's, and the university's `course_numbers` is blank; or
- the import left a printed result for the student to choose: a mark, a word or a letter the app
  does not have, which the table for that level does not cover. Letters the app has need no table.

**Search.** The query holds the university's name, its country, the degree level and general words
("grading system", "credit system", "academic regulations"). Nothing else from the record goes in:
no name, number, year, course, grade, mark or wording of its key. A search leaves this account.
1. First the university's own regulations, catalog or registrar page, on its own domain. Choose the
   edition for the degree level and the student's years on the page, not in the query.
2. Then, or for the U.S. letters a university abroad seldom gives, a published table: a credential
   evaluator, a national authority, another university's registrar.
3. Read the document itself; a search's summary can misstate it (on 2026-12-24 one doubled the
   credit of a tutorial). For a PDF, the `web-fetch` agent only saves the file; read that file with
   `read-node.mts <saved file> --head 9999`.

**Is it certain?** Yes when the university's own document says it, or when a second-hand table
agrees with another independent one or with the transcript's own terms and key. No when sources
disagree, when the only source is for another level or edition, or when you would have to work the
value out yourself.

**What to fill in**
- `university`, only for a new row: the name the import reads after step 5, pasted. A name already
  in the tab is never altered.
- `credit_system`: the university's own word for its terms; two main terms a year are semesters,
  with or without a summer. Fill in `semester` only when one printed credit is about one weekly hour
  over the term: `semester` counts credits as printed and takes away the note that the DGS converts
  them. Other units (ECTS, UK credits, a course as 0.5 or 1, hours) stay blank, and the report
  proposes a `credit_factor`, which is the DGS's own number.
- `grade_scale`, or `graduate_grade_scale` when the graduate table differs: marks as ranges, a word
  or symbol in quotes (`A+ "O"`), each letter from a published table.
- `course_numbers`, for a university in the United States or any that numbers its courses by level: which
  numbers are undergraduate, shared and graduate, from the university's own catalog or registrar.
- `notes`: what each value rests on, with the clause and the link.
- A cell stays blank **only when its value is uncertain**. The report then says what was found and
  which value you would pick. Never overwrite a filled cell: a source that contradicts one is a
  question for the DGS.

**Write it and check it**
1. Try the row on the app's own parser first; `issues` must be empty:
   ```bash
   node --experimental-strip-types -e 'import("./src/data/parse.ts").then(({ parseUniversitiesTab }) => { const issues = []; const rows = parseUniversitiesTab(`university,credit_system,credit_factor,grade_scale,graduate_grade_scale,course_numbers,notes
   EXAMPLE UNIVERSITY,semester,,"A+ ""O""; B 60-69.9",,undergraduate 1-499; graduate 500-999,`, issues); console.log(JSON.stringify({ rows, issues }, null, 1)); })'
   ```
2. Read the row again right before writing, write only the cells you fill in, and read them back.
   A new row goes under the last one, with that row's format.
3. When the tab's published CSV (`universities` in `data/sheet-urls.json`) shows the change, run
   `gh workflow run sync-sheet.yml --ref main`. Its log must report no error; merge the snapshot it
   commits.
4. After a new grade table, import the transcript again in the built app with the live rules: each
   row has its letter, with the printed result beside it.
5. The sheet's Changelog tab takes a row for every edit (README § A6): draft it in the report, and
   enter it on the DGS's word.

## 7. Log and rename

In `VERIFICATION-LOG.md` (keep its format):
- **Verified**: a row `| <file>-verified.pdf | <was> | <reader: slot (files)>, text layer/OCR |
  <commit> | <date> | <checks done> | <note: what was fixed> |`, then
  `mv -n "<file>.pdf" "<file>-verified.pdf"`.
- **Not verified yet**: `| <file> | <reader> | <why not, since which commit> |`.
- A re-checked verified file that still reads right: update its commit and date; one that no
  longer does: move it to Not verified yet and rename it back without `-verified`.
- An exact copy (step 2): the row of the file it replaced keeps its name, commit and date; its
  note gains "replaced <date> by an exact copy downloaded as `<download name>`; the older copy
  is in the Trash".
- An updated transcript (step 2): the older file's row is removed; the newer file gets its own
  row (verified or not, as checked), whose note says "replaces `<older file name>` (`<was>`,
  `<commit>`), now in the Trash".
- **Sweeps**: one line for this sweep — date, app commit(s), files read, what was fixed,
  what was verified.
- Update the counts in the two section headings.

## 8. Finish

- Delete every scratch copy (`$SP` dumps, page images, browser JSON).
- Report to the DGS: each file by its new name — verified, or not and why; each exact copy and
  each updated transcript, the file it replaced and that the older copy is in the Trash (an
  updated transcript kept beside the older one, and why); the fixes (commit,
  deployed); each Universities cell filled in, with its source, and each left blank, with the
  reason; the checks run, and any skipped with the reason; new wording numbered; questions with a
  recommended answer.

## Known limits (so they are not re-litigated)

Read `docs/DECISIONS.md` rows from 2026-12-09 on before proposing a reader change: among them,
OCR-software visible text is read as printed (2026-12-17), a table whose values print a line
above their courses stays flagged (2026-12-10), the 1-credit cells of one scan stay unread by
decision (2026-12-07), and a one-course memo line is placed only by evidence.
