# Handoff for future Claude Code sessions

You are working on a built, tested, deployed app — not a greenfield project. This file is the
context capsule from the session that built it (Aug 2026, with DGS Taeho Jung answering the
policy questions). Read `CLAUDE.md` first (constraints), then this, before changing rule logic.
The git log is narrative — commit messages explain each step's reasoning.

## State of the world

Where things stand — what is done, what is open, the newest decisions — is `docs/STATE.md`,
kept current by every session. (This section used to hold a 2026-09-01 snapshot and went stale:
the loader now hedges a stalled request after `HEDGE_AFTER_MS` and tries three times within about 30
seconds — `src/data/load.ts` — and `npm test` runs several hundred tests, not 70.) The app's
**Rules-sheet diagnostics** panel is the live truth about the sheet; working copies are ordinary
git clones OUTSIDE any Drive/OneDrive/Dropbox folder (`MAINTENANCE.md` § repo peculiarities).

## Non-obvious engineering decisions (and why — don't undo these casually)

- **Dates in separate award cells** (2026-12-28). If a degree header prints a separate award-date
  label, read from that label onwards. An earlier date in a different cell cannot determine the
  course level. A distance-learning marker shaped like a letter is recognized only when the key
  defines it. The reader still accepts the same letter as a stand-alone grade.

- **Scanned subjects and wrapped part numbers** (2026-12-28). Keep the original symbol boxes
  for `reviewSubject` in `ocr-table-review.ts`. The other rows establish column positions only.
  The browser and benchmark use the same `cropOptions`. A weak parenthesized part beside a rank
  gets a pixel check in `ocr-reread.ts`. In `external.ts`, `takeTitleLines` extends the row's scan
  strip to include the continuation, so the student can inspect both printed lines.
- **A table re-read uses the original page** (2026-12-20). Keep the browser and benchmark
  adapters on the same `reviewTable` and `reviewPageTables` paths in `ocr-table-review.ts`.
  The panel reader requires complete bands. Memo cells stay attached to their own semester
  through `lineGeometry`. Shifted columns require table boundaries, matching counts and a
  balanced total. A second exam table must repeat the unique code sequence. Never interpret a
  bare stroke as a credit or infer a grade from a neighbouring row.
- **Mixed originals and translations** (2026-12-20). Keep the embedded lines in memory with
  the pending OCR offer. Only after opt-in may `ocr-translation.ts` compare them with the
  rendered pages. Check the original term, unique course, row values, visible translated grade
  and the printed key before repairing a grade. A lone status is no grade. Keep the preview
  editable and local. See the exceptions in `docs/DECISIONS.md` and the invented scenarios in
  `tests/scenarios/ocr-*.test.ts`.

- **OCR can join a grade to its point or read a watermark as a word** (2026-12-20).
  Check these before layout, while the original pixels and individual word boxes are
  available. `rereadTasks` in `src/transcript/ocr-reread.ts` supplies both `ocr.ts` and
  the Node benchmark. A title gap has to be free of ink. A grade needs two clear
  readings of its own crop and confirmation from the same columns of the table.
  Keep the row flagged and leave the parser's grade-scale checks in place.
  `tests/scenarios/ocr-split-grade.test.ts` takes invented word boxes through the parser.

- **A garbled grade cell is read again, and so is a passed-over term heading** (2026-12-28).
  `gradeCellTask` (`ocr-reread.ts`) takes only a word after a credit value that is no grade but
  looks like one (a plus read as a letter or a star, course marks read as letters, a mark with a
  digit), in a column where two other rows print a grade. Two clear readings must agree with no
  clear dissent; the page's own confidence stays, so the row stays flagged. For a mark with a
  digit, the letter alone is read as a raw line. `ocr-gaps.ts` reads a gap 1.5 line heights tall
  that holds print, and only a line with a term or season word and a year joins the page: never
  add a course row from a gap. `ocr.ts` (`readGaps`) and the benchmark share both.

- **Two equal tables side by side are read cell by cell** (`src/transcript/ocr-columns.ts`,
  2026-12-24): rules between the columns, none under the rows. `ocr.ts` (`readColumnPair`) tries it
  only where `ruledTables` found no grid, on no page with a second language or a `tableHeading`,
  and keeps it only when `readsCourses` holds (a course number on five rows and two thirds of
  them). The bench runs the same code (`gridRead` in `ocr-run.mjs`; `paintPieces` paints the cells
  for both). Rows come from the print (`printedRows`), so never pass it a table ruled under its
  rows. `byShape` settles look-alike characters by the average of their kind on the page; one whose
  own readings disagree keeps `lowConfidence`. Do not raise a score to clear a flag.
- **Two tables headed by their column words are read cell by cell too** (`headedTables`,
  `src/transcript/ocr-columns.ts`, 2026-12-31): a second-script name over each English one, rules
  between the columns at the header only. `ocr.ts` (`readHeadedPage`) tries it after the grid and
  `readColumnPair` read nothing, never on a translation-review page. Keep its refusals (a code or
  number column, names that begin with codes, under two thirds of the rows with a credit figure and
  a mark): they leave other layouts to their own readers. A short cell whose readings disagree stays
  blank (compared as figures: among digits an I or L is a 1 and an O a 0). On a page read this way `external.ts` takes a line outside the tables for a course only
  with a letter grade (totals lines came through as courses). The tests’ stand-in engine reads one
  line in `'line'` mode, so a box of two lines needs `'block'`. The node OCR bench
  (`scripts/dev/ocr-bench/ocr-run.mjs`) mirrors this path: change both.
- **Every canvas of the text reader goes through `pageContext`** (`src/transcript/ocr-canvas.ts`,
  2026-12-24). `willReadFrequently` keeps the drawing off the graphics card, which Chrome otherwise
  turns to or not by what the tab drew before; the two differ by a shade, and the same scan read
  differently after another one. Safari's engine (every browser on an iPhone or iPad) must NOT get
  it: its processor enlarges print more coarsely, and rows are lost. After a change to how a canvas
  is made or drawn, run the transcript e2e in all three engines. When comparing readings from
  before that date, give each file a browser of its own.

- **Every number box has a range and it is enforced** (src/engine/ranges.ts, 2026-09-18). The table is
  the single source for the form, `validateStudent()`, the transcript preview and the engine — add a
  number field and give it a range here, or it will be as decorative as the `min`/`max` attributes were
  before R1. A refused value is NOT written to `Student`: it stays in its box (`aria-invalid` + a
  `.field-error` message) and in `refusedValues`, a map in `initApp()` keyed by the field's `data-key`,
  because `render()` rebuilds the page from the record and would otherwise put the last good value back
  without a word. Clear that map wherever the record is replaced wholesale (Clear, Load a file;
  Load example until 2026-10-17) — a stale refusal marks a box the new record never filled. The engine checks the GPA again in
  `gpaRow`: the form cannot be the only guard, since a save file is hand-editable, and every row that
  compares the GPA to §2.2's minimum (§4.5 candidacy, §4.7 defense, §3.4's M.S. defense) reads it
  through `usableGpa()` — one report may not say both "cannot be checked" and "yours is -2.00".
  Remember there are TWO "Bachelor's degree awarded — year" boxes, the standing card's and the
  transcript preview's (`external-upload.ts`), writing the same field; a guard added to one belongs
  on the other.

- **Course ids go through `canonicalCourseId()`** (src/data/assemble.ts, 2026-09-11) before every
  sheet lookup and every department test, and on entry in the manual form and the preview — so
  "cse60641" is CSE 60641. `isIncompleteCourseId()` catches placeholder numbers ("CSE 6xxxx"): a
  warning, never a count. If you add a new place that reads `courseId`, canonicalise first.
- **"Reviewed" is the gate the transfer checkbox opens** (2026-09-11): an ExternalCourses row with
  `transferable` set, or a Notre Dame course the Courses tab lists. `attestations.transferApproved`
  clears nothing else — the DGS ruled that a student's own checkbox must not make a never-reviewed
  course count. The same notion decides whether review.ts stops asking.
- **§4.4.2 no longer waits for §5.2** (2026-09-11): every Notre Dame course counts toward the
  specialization row whatever happened to its credit. The `awaitingTransfer` machinery in
  `categoriesRow` is now unreachable for prior ND courses and can be removed when convenient.
- **Residency reads `ctx.classified`, not `student.courses`** (2026-09-11) — superseded duplicates
  and rows with an unrecognised grade are not registrations.

- **§3.2's two project courses are decided by ID, not by `course_type`** (2026-09-11).
  `MS_PROJECT_COURSE_IDS` in allocate.ts puts CSE 68901 and CSE 68902 in the `project` pool for an
  MSCSE student whatever the Courses tab says, because §3.2's own sentence names both numbers. The
  live sheet types CSE 68901 as `research`, which meant every thesis-option student read "0 of 6"
  beside a row telling them to register for it — and no test caught it, because the fixture typed
  the same course `project`. **The fixture now mirrors the sheet on that cell**, so
  `mscse-thesis-complete.json` and `mscse-thesis-direction.json` pass only while this rule holds.
  If you ever make the id list a Parameters key, keep the two ids as the fallback.
- **A fixture that disagrees with the live sheet hides bugs.** That is how the CSE 68901 defect
  survived. When a scenario turns on a sheet CELL (a `course_type`, a `counts_toward_*`, a level),
  check `data/snapshot.json` and make `tests/fixtures/rules/courses.csv` say the same thing, or the
  suite is testing a sheet nobody has. **`npm run fixture-drift`** lists every difference (red-team
  RT-247, 2026-12-11: by then seven real courses and `cse_subject_codes` had drifted). It is on demand,
  never in `npm test` — the sync runs the suite after rewriting the snapshot, so a check there would
  stop the sync after any sheet edit. Run it before rule work and after the DGS edits a fixture course;
  a test that needs a cell no live row has gets it from a patch (`phdCaseByCase(ids)` in
  `tests/helpers.ts` makes a Fall 2026 row case by case for the Ph.D.), never from the fixture.

- **§4.4 is the Ph.D.'s, and the MSCSE must never hear about it** (DGS 2026-09-11). Core knowledge
  (§4.4.1) and category specialization (§4.4.2) are components of the qualifying examination, which
  the MSCSE does not have. Every surface that mentions either is gated on `student.program === 'phd'`
  — `coreNote` in allocate.ts, `coreTitle` in review.ts, `isRelevantRow` in external-upload.ts, the
  coursework table's hide rule and `irrelevantPrior` in app.ts, and a dozen notes and tooltips. The
  rule is easy to break by adding one string, so it is pinned TWICE: `tests/mscse-no-qualifier.test.ts`
  greps every requirement field, course line, warning, track note, review-request reason and both
  e-mails for `/§4.4|core.knowledge|core area|specialization|qualifying examination|qualifier/i`, and
  step 11 of the transcript e2e greps the rendered page and a preview. Both also assert the Ph.D.
  still matches, so the guard cannot pass by hiding everything. When you add a student-facing string,
  ask which degree it is true of.

- **One predicate decides whether a prior Notre Dame undergraduate course is worth showing**
  (2026-09-11). `priorNdUndergraduateCanCount(course, rule, program)` is exported from
  `src/engine/allocate.ts` and used by the transcript preview (`isRelevantRow`), the coursework
  table's hide rule in `src/ui/app.ts`, and — through the engine's own classification — the report.
  Before it, each surface carried its own "only a §4.4.1 core-keyword title matters" test, written
  when undergraduate coursework could do nothing else. After the Graduate School's 2026-09-10 answer
  it can count, and the copies silently dropped courses the engine was counting: a 40000-level CSE
  course read from the transcript never reached the preview, and one added by hand was counted by
  the report while invisible in the table. If you add a fourth surface, ask the predicate.
- **`dgs_approval` means the same thing wherever the course was taken** (2026-09-11).
  `priorNdShape()` reads `counts_toward_mscse` / `counts_toward_phd` for prior Notre Dame coursework
  exactly as `classify()` does for a course taken in the program: `dgs_approval` → counted
  provisionally with `approvalPending`, cleared by the same attestation checkbox, and listed by
  `coursesNeedingDgsReview` (which now also lists an undergraduate row carrying `approvalPending`,
  not just a core-keyword title). This is what makes the DGS's "they MAY count, subject to all other
  constraints" true of an MSCSE student's 40000-level undergraduate coursework — nearly every such
  row in the live sheet says `dgs_approval` for the MSCSE.

- **The DGS batch of 2026-09-06 (evening): items 1–6 plus the OCE short form.** Mechanics, file by
  file, with the decisions in DECISIONS rows of that evening:
  - `src/engine/review.ts` `coursesNeedingDgsReview(student, rules)` is THE rule for which courses
    the review request asks about (kind nd / priorNd / external, reason, unlisted = needs a new sheet
    row — a Courses-tab row for any unlisted Notre Dame course, CSE or not). An ExternalCourses row
    is a decision only where its cells say something: `transferable` for §5.2, `satisfies_core_area`
    for §4.4.1 (`none` parses to `null` = decided, no core area — so does the DGS's label `org`, until
    the Categories tab lists it: `CORE_AREA_LABELS` in parse.ts, 2026-12-26; blank = undefined =
    undecided, and the course stays in the request). `askDgsCard` (src/ui/request-cards.ts since W11, 2026-10-22) only formats. Matrix: tests/review-pending.test.ts.
  - Toasts: `.toast-stack` created once in startApp OUTSIDE the root (render() no longer holds a
    toast element); `toast()` = one plain slot, 4 s; `toastWithAction(msg, label, action, { ttlMs,
    focusKey, onDismiss })` = one element per Undo (12 s default, 20 s for the ND / slot Removes), never
    replaced by a plain toast, ≤ 3 live; `cancelUndo()` on Clear / Load a file. Since red-team
    RT-139 (2026-12-11) an Undo's timer stops while it is hovered or focused and restarts in full
    when both have left, and Ctrl+Z / ⌘Z outside a text box (no dialog open) presses the newest
    live Undo (`aria-keyshortcuts` on the button); `onDismiss` runs on every way out but its own
    press — the course Remove uses it to stop holding the row's place (heldRows, RT-300). Every
    Undo re-inserts rows at their original indexes (`{ c, i }` pairs recorded at removal) and sets
    `focusAfterRender` from `focusKey` (the button lives outside the root, so the rebuild has
    nothing to remember). The e2e reads `.toast` = the newest (prepended).
  - `src/ui/first-mention.ts`: `shortenAfterFirst(text)` (case-insensitive regex, first match kept)
    is applied by `advisorSummary`, `gradAdminRequest` and `buildReviewRequest` to text AND html;
    `applyFirstMentionRule(root)` runs in render() between `root.append` and `restoreFocus`
    (TreeWalker, nodeValue only; skips `details.glossary`, `.print-header`, `select`, `textarea`).
    The engine keeps writing "Oral Candidacy Exam (OCE)"; surfaces shorten repeats. The e2e counts
    exactly one full mention outside the glossary.
  - Graduate student status (§5.2 criterion 2): `Student.bachelorsAwarded?: Term` +
    `bachelorsAwardedInferred?: { how }` (state.ts validates both leniently). classify():
    after the DGS "no" ruling and before the grade floor, a transfer course with
    `compareTerm(term, bachelorsAwarded) <= 0` ⇒ "not counted — taken before / in the term your
    bachelor's degree was awarded (…), so not as a graduate student (§5.2)" + coreNote — absolute
    since the DGS's second pass that evening: a `transferable: yes` ruling does NOT restore it (one
    exception since 2026-12-27, `combinedDegreesTogether`: see “Taken as on the one transcript of a 4+1”). `buildExplanation`'s mark regex: `; satisfies the` ⇒ counts, `; may still satisfy` ⇒
    pending (so excluded lines with a confirmed core area are green, not struck). audit.ts warns when
    the award term is not before the entry term. prior-nd.ts: registered level → award term → number.
    UI: the standing card's second fieldset (data-keys `standing.bachelors.season/year`, blank year =
    unknown, `.bachelors-note` from standing-notes.ts since 2026-12-27); `bachelorsAwardFrom()` / `bachelorsMayBeSet()` /
    `bachelorsTermFor()` in app.ts fill it from the ND transcript's `degreesAwarded` (preview
    `.bachelors-line`, toast fragment) and `ExternalPreview.bachelorsConferredOn` from the external
    parser; an import replaces only an inferred value; Remove/Undo leave it alone. The Master's-row
    preview of a COMBINED record (`bachelorsForPreview`: mixed levels, a conferral line, or the
    two-year rule) shows a REQUIRED `bachelorsField` (data-keys `ext.preview.bachelors.season/year`),
    pre-filled from the conferral date; a student's edit re-fills every dated row's level
    (`relevelByAward`, levelSource `award`) and is written to the record as chosen; emptying the
    box gives each `award` row back its opening level and source (`r.read.levelSource`; a typed
    row, the slot's) and re-decides its tick (red-team RT-107, 2026-12-11). Scenarios:
    phd-transfer-before-bachelors, phd-nd-grad-before-bachelors. The e2e ND fixture's B.S. is dated
    2021 (UG terms 2020–21) so the Purdue fixtures (2023–24) stay candidates; step 3c flips the term
    to 2024 (all three Purdue rows excluded, request 6 → 5) and back.
  - Manual form: `src/ui/university-name.ts` (`titleCaseUniversity`, `canonicalUniversityName`,
    `knownUniversities`); one `<datalist id="known-universities">` appended in render(); both
    University boxes (form, editable preview) Title-Case on change. Level = '' (graduate, NO
    degreeLevel — the row belongs to no transcript slot, groups under "graduate coursework (§5.2)")
    or 'bachelors'.
  - Roles: `src/ui/grad-admin-request.ts` (`processingItems`, `gradAdminRequest` → { subject,
    text, html, items }; `MILESTONE_FIELDS` mirrors the milestones card's labels — keep them in
    step; since the second pass the text carries the review request's markers — exported from
    src/transcript/external.ts as `EDITABLE_MARKER` / `DO_NOT_MODIFY_MARKER` / `MARKER_DIVIDER` —
    an "Attached: …" line naming `selfCheckFileName(program)`, and one "Met — …" table per met
    requirement built from `RequirementResult.satisfiedBy` (course ids from `countedCourseIds` in
    context.ts for the threshold rows, the seminar, the transfer row, the core rows and the
    specialization row; the semesters of `longestFullTimeRun` for residency; milestone dates and
    the GPA figure looked up in the student record). The Grad Admin button also calls
    `exportFile(student)` before the dialog; `askGradAdminCard(args, items, report)` (src/ui/request-cards.ts since 2026-10-22) after milestonesCard (always shown; `inactiveButton` when
    nothing is processable); advisor-summary.ts `ActionItems.gradAdmin` + fourth list; a
    "pre-approved" reason routes to the Grad Admin, never to the DGS list. The DGS card's intro
    must not say "Grad Admin" (e2e pin).
  - `src/ui/copy-dialog.ts`: `copyDialog(opts)` writes the clipboard (`writeClipboard`, which
    external-upload's `copyReviewRequest` now delegates to) then shows `<dialog class="consent
    copy-check">` on document.body — never `consent-overlay` (the e2e auto-dismisses that);
    OK/Escape remove it and refocus `returnFocusKey`. The three builders return `subject`. Numbered
    `steps` (paste — or select-and-copy when blocked — then the caller's steps, then "Send it"):
    the DGS and Grad Admin requests emphasise attaching the ORIGINAL transcripts, the Grad Admin one
    also the saved self-check file. The `.copy-lead` box above the steps says that the message has
    already been copied (or that the clipboard was blocked) — DGS request 2026-09-06, late evening;
    the largest text of the window since 2026-12-27; e2e pins it in both dialogs.
    Headless clipboards are usually refused: the dialog then shows the "copy it yourself" variant
    with the textarea selected — the e2e accepts either heading.
- **Late-evening items** (2026-09-06, four more DGS requests; DECISIONS rows of that night):
  `processingItems().count` includes `met.length`, so the Grad Admin button is active on met
  requirements alone and the card carries a "N requirements met so far — …" line (e2e: after the ND
  import the button is not `aria-disabled`). "Taken as" values read "Undergraduate student" /
  "Graduate student" (`select.row-level` max-width 158 px; the manual form's label is "Taken as"
  too) — the values `undergraduate`/`graduate` and `degreeLevel` are unchanged; the column
  tooltip and the mixed/level notes say the value is the student's status, not the course's level.
  The review request no longer upper-cases institutions (`buildCombinedReviewRequest` heading and
  ExternalCourses paste rows), and allocate.ts's "ruled this … course non-transferable" line uses
  `c.institution` — the sheet's spelling appears nowhere student-facing; hand-typed names keep
  Title Case. The bachelor's date: `DEGREE_DATE_LINE_RE` / `NOT_YET_RE` in external.ts — a
  bachelor's-naming line takes a date from itself (with a conferral word or in a degrees block),
  from a labelled line within the next six (stopping at a course row or the next degree's name), or
  from a dated line up to two lines before (`recentDegreeDate`); `dateOnLine` also reads
  "05/2024"; the ND parser's `AWARD_WORD_RE` accepts "Conferral", "(Degree) Completion Date".
  Shortened 2026-09-07 on the DGS's request: the options read "UG student" / "Grad student"
  (`select.row-level` back to 118 px) and semesters in table cells use `termShort` ("FA26",
  "SP25", "SU25") inside `<abbr class="term" title="Fall 2026">` — the preview's locked term cell,
  the ND preview and the coursework table; everything else (prose, toasts, aria-labels, emails)
  keeps `termLabel`. e2e pins the short form and its tooltip in both tables. Same day: in the
  560–860 px compact preview the header row (`tr:first-child`, clipped for screen readers) is shown
  again for tables `:has(tr.compact)`, with only `th.level-head` ("Taken as") visible, 118 px like
  the dropdown; `checkCompactPreview` asserts exactly that header, aligned over the dropdown.
- **§4.4.2 groups are a LIST** (2026-09-08). `RuleCourse.categoryGroups` holds every group a course
  may fill (`any` kept verbatim and expanded where it is read); `categoryIneligible` distinguishes
  "not eligible" from "not decided"; `categoryGroupRaw` keeps the cell for diagnostics.
  `categoryGroupsOf` in data/parse.ts does the splitting. Both pages resolve the list through their
  own small `groupsOf` helper, which orders it by the Categories tab — use it rather than reading
  `categoryGroups` directly, or a course listed under two groups will be offered all five.
- **Short names for referenced rows** (2026-09-08): `RequirementResult.shortTitle`, used by the
  per-course "Counts toward" list and nothing else. A new row that can appear there wants one.
- **Short forms of the category names** (2026-09-08): `src/engine/short-names.ts` `shortName()` is a
  DISPLAY map (OS, Alg, Comp Arch, HCC, Arch, DS/AI, Sys/Soft), applied at exactly four call sites —
  the §4.4.1 chip in `phd.ts`, the §4.4.2 row's two lists, and the group picker in `app.ts`. Do NOT
  widen it: the DGS drew the line at course titles, requirement titles, handbook quotes, the
  glossary, the course-rules page and the copied e-mails, all of which keep the full names. Its list
  runs longest-first ("Computer Architecture" before "Architecture") and a name it does not know
  passes through, so a category the DGS adds later is readable but not abbreviated. "Notre Dame" →
  "ND" is NOT done by this function — those are hand-edited literals in `app.ts`, `report.ts`,
  `external-upload.ts` and one `shortTitle` in `requirements/phd.ts`, because each one needed its article and its e2e pin moved with it, and
  the masthead, the footer and the emails keep "Notre Dame" deliberately.
- **The schedule cards' dating** (2026-09-09; per row 2026-09-14; by the sheet since 2026-11-08, DGS: “The
  latest semester there is the current semester.”; by most of its marked rows since 2026-12-26):
  `src/ui/schedule-terms.ts` is the whole of it — DOM-free, with a test matrix. `sheetSemester(rows, today)` =
  the FALL/SPRING `last_offered` that most rows marked `offered_now` = yes carry, both tabs counted together (a
  tie → the later; no marked row → the latest date of any row, the rule until 2026-12-26; summer skipped; a date
  past `latestDatable(today)` — the semester after today's — skipped as a typo; no date → the date's own
  semester, `fromSheet: false`). Do not go back to “the latest” among the marked rows: a course that runs in
  both semesters is marked already, and dating it ahead would move the page again. drive-app's
  `checkOneDateMovesNothing` dates one course ahead on the real page. `rowSchedule(semester, today, row)`: `offered_next` on every row;
  `offered_now` only on a row dated `semester` (`current`), else `other` / `undated`; a row dated past
  `latestDatable` → `ahead`, nothing. courses-page.ts `scheduleLabel` says “this/next semester” unless
  `semester.behind`, then “Offered in <term>”, with “The schedule in the course rules was last
  updated for <term>.”; `leftOutCounts` feeds the “not shown” line. plan-notes.ts reads the same way.
  **`pageSemester(rules, todayIso)`** (DGS 2026-12-26) is the one semester the three course pages are for:
  `term` = the schedule's, or the calendar's once that has passed it (`behind`); `coming` = the sheet is on a
  semester while the one before it still runs: a fall before August 15, a spring before `FALL_IS_OVER`
  (December 20). Everything a page lists or counts asks for that term
  (`ndCourses`, `courseLists`, `rowNotes`, `hoverText`), and `titleLine` / `semesterLine` (page-band.ts,
  shared with the self-check) print it beside the title (in a frame above the notices). Until then the rules followed the calendar and the
  schedule followed the sheet, so in the last week of December one page showed two semesters. Only the typo
  guard and printed dates use Notre Dame's date there. The ENGINE never calls it: a verdict reads the rule of
  the semester the course was taken in. **The self-check counts from the same semester**
  (`dayInCurrentSemester(rules, todayIso)`, DGS 2026-12-26: “The self-check's current semester”, below). drive-app's `checkRuleOfThePagesSemester` serves an invented course
  whose rule changes with the sheet's semester, before and after the calendar gets there. A typo'd date
  (past `latestDatable`) is also an on-page sheet warning on both pages — sheet-warnings.ts
  `lastOfferedTypoIssues(rules, today)`, added at render (courses-page.ts `pageIssues`, app.ts's
  `diagnosticsCard` call) because parse/validate know no date. The tags' night colours are the tokens
  `--sched-next-bg` / `--sched-next-ink` (style-base.css); drive-a11y pins them. In the frame (`html.embed`) the qualifier `.ov-grid:not(.two)` is a CSS grid of 250 px-minimum tracks with `.ctitle` visually hidden and `.ov-item` unwrapped (DGS 2026-11-08); drive-app's driveCoursesEmbed measures it at 1000/760/390 px.
- **The code was tidied for readers and agents on 2026-09-20** (four review passes, behaviour
  preserved; verified by the 535 unit tests and the e2e suite in both engines). What moved:
  `src/ui/app.ts` 3,141 → 2,185 lines — the ND transcript import is `src/ui/nd-upload.ts`
  (same argument shape as `external-upload.ts`: `student` is passed per call, never captured),
  toasts/undo are `toasts.ts`, focus memory is `focus-keeper.ts`, refused numbers are
  `refusals.ts` (the example student, `example.ts`, was removed on 2026-10-17), field/label/error builders are
  `form-helpers.ts`, and `email-html.ts` holds `esc`/`plural`/program names for the three email
  builders. In the engine, `classify()` is split into `classifyTransfer` /
  `classifyPriorNdUndergraduate` over a `ClassifyEnv` (pure move), each course's rule row is
  resolved once, `coursesNeedingDgsReviewFor(classified, …)` lets the UI reuse the audit's
  classification instead of re-running it, `timeLimitRow` / `provisionalRegularIds` /
  `defendGpaNote` in context.ts serve both programs, and the ExternalCourses tab is indexed once
  per rules object. On the course-rules page the per-row schedule, search text and group list are
  computed once per render. The one behavioural nuance: the add-a-course year box now defaults to
  the Notre Dame date's year, like every other date on the page, not the device clock. The three items the
  reviews left for the DGS were decided the same day (DECISIONS 2026-09-20): `isMsProjectCourse`
  matches the canonical id everywhere; test.yml skips pushes to main (deploy.yml tests there);
  the sync workflow keeps its test step as the scheduled clean-machine check.
- **The page is fluid** (2026-09-09). `#app` has NO max-width — do not re-add one. `.layout` is
  `minmax(0, 1fr) minmax(480px, 30%)`, so both columns grow. There is NO reading measure on prose
  either (DGS 2026-09-19: the 100ch, then 70ch, cap on `.card > p` etc. read as stray line breaks
  because a paragraph stopped short of its card's edge) — the inputs column is its own grid column,
  so text cannot run under the report cards. `checkWide` in scripts/e2e/drive-a11y.mjs fails if
  either page stops filling a 2200 px window. The self-check's `<footer class="legal">` is the
  `.layout` grid's THIRD child (DGS 2026-09-19): `grid-row: 2` under the inputs column while
  `.audit-col` spans both rows; below 900 px both reset and the footer is simply last. It is inside
  `<main>`, so not a contentinfo landmark — deliberate. courses.html's footer is untouched.
- **The course-rules filter bar has two shapes** (mobile review 2026-09-19): above 860 px every
  control sits in the `.filters` grid as before; below, `filterBar()` wraps everything but the view
  and the search in `<details class="more-filters">`, open when any of those is set. `display:
  contents` on a `<details>` is ignored by browsers, so the shape is chosen at build time from
  `wideFilters` (a `matchMedia('not all and (max-width: 860px)')`, `{ matches: true }` under node) and the bar is
  rebuilt on its `change` event — the values live in `filters`, not in the controls. In e2e, use
  `checkVisibility()` for anything inside a closed details: WebKit gives its content boxes.
- **The opening dialog asks the program AND the earlier degrees** (DGS 2026-12-08: "complete the
  question on the 'Before you continue' page without showing the app, and show only the relevant
  import functions after student 'continue'" — reversing 2026-10-08's Option 1, which asked only the
  program; the earlier degrees were asked there 2026-09-22 to 2026-10-07 too). Under the program,
  `backgroundQuestions(earlier, 'consent', program, onChange, true)` — one family at a time
  (`sequential`), each follow-up under the answer that asks it, numbered from 1
  (`.consent-earlier { counter-reset }`); Continue waits for the tick, the program and a complete
  answer (`completeBackground`). A returning record's answer is pre-selected (`draftForProgram` for a
  program changed in the dialog); one that a question added since left incomplete asks just that
  question. `closeConsent` applies the program and the answer (`applyBackground`, quiet; the draft and
  read marks cleared). `applyBackground` writes `priorMs`, `ndMasters` and `integratedBsMs` from a
  COMPLETE answer; the standing card's controls for those are gone, the program tabs are gone
  (`.program-name` shows the choice), and imports skip their inference of those facts while
  `student.background` exists. Reset (`resetAll`) empties the record and calls
  `openOpeningDialog(undefined)` — the dialog is a function for that reason.
- **The earlier-degrees questions** (DGS 2026-09-22): `src/ui/background.ts` owns them
  (`backgroundQuestions(current, prefix, program, onChange, sequential, read)`), used in the opening
  dialog (prefix `consent`) and the "Change" dialog `openBackgroundDialog` (prefix `background`) —
  which also asks a record with no answer (a file loaded; the Transcripts card's line "Your earlier
  degrees — not answered yet … Answer", `earlier.answer`), starting from its draft. On the page there
  are no questions any more (since 2026-12-08): the card's `#earlier-degrees` line is the answer with
  "Change", the rows below it are the ones the answer needs and active at once; a record with no
  answer shows its rows inactive with EARLIER_DEGREES_FIRST_NOTE. Since 2026-12-27 (DGS: a bachelor's and a
  master's at one university need not be a 4+1; simpler) “Yes, at another university” asks ONE
  question, “Which degree was it?” (`degreeOptions`; `degreeChoiceOf` reads the answer from the record
  and `chooseDegree` puts it there, over the three stored facts `samePlace`, `combinedProgram` and
  `elsewhereDegree`). `combined` (a 4+1 or 5+1, `isFourPlusOne`) and `same` (a separate master's at the
  bachelor's university) are both `mastersAtBachelors`: they ask (Ph.D. only) one transcript or two
  (`oneTranscript`; one: no Undergraduate row, the Master's row renamed “Previous Bachelor’s and
  Master’s Transcript”, with “(4+1 or 5+1)” for those alone — `slotLabelFor` — and
  `combinedTranscriptNote`, also the MSCSE's line for any master's from the bachelor's university).
  Beside a Notre Dame bachelor's or MSCSE the question offers the degree alone. A record saved before
  has `samePlace: true` and no `combinedProgram`: `completeBackground` leaves it open, so the opening
  dialog asks once, and everything else takes it for a 4+1 until then. No reading of a transcript fills
  `combinedProgram`: it cannot tell. The Ph.D.'s four answers at Notre Dame are a second step, “Which
  one?”, under “Yes, at Notre Dame” (`graduateSteps`; the first step alone is not on the record and
  Save waits); an MSCSE student in the 4+1 is not asked the graduate question (`graduateImplied`).
  Row rules: `priorSlotsFor(background, program)` for an answer, `priorSlotsForDraft` while
  unanswered (both graduate rows until the kind is known); the MSCSE never has the Undergraduate row
  (DGS 2026-10-27); a row holding courses stays (the Ph.D.'s Undergraduate row too since 2026-12-08).
  The Notre Dame row's Skip (DGS 2026-12-08, nd-upload.ts, `skippedSteps` `import.nd`): `nextOrder`
  makes the earlier transcripts' rows the next step after it. The e2e consent helper
  (session-common.mjs) answers the questions in the notice — “elsewhere / elsewhere / both a
  master’s and a Ph.D. / finished” — so every previous row exists for the transcript driver (on the
  Ph.D. tab; its MSCSE block checks the Undergraduate row is absent); drive-a11y.mjs checks the
  dialog's questions (one family at a time, focus kept, numbered from 1) and the Skip;
  drive-transcript.mjs's `checkQuestionsDecideRows` changes the answer from the card and checks the
  rows each answer shows.
- **Several transcripts in one row (DGS 2026-12-08: "Students may submit multiple MS and multiple
  Undergrad transcripts … I don't want those rare cases to bother" — "Yes, build it").** A course is
  in the row it was IMPORTED into — `inSlot` reads `imported.transcript`, else (typed by hand, or
  saved before 2026-10-11) the degree level — so a 4+1 transcript's undergraduate rows stay in its
  one row and go with its Remove. A row's transcripts are `transcriptsInSlot`: its courses grouped by
  `normalizeUniversity(institution)` (deliberately not `sameUniversity`, whose "one name inside the
  other" would merge two campuses, nor `schoolKey`, which is for finding a rule: an import REPLACES rows). One sits beside the row's name; several take a `.slot-line` each.
  Each has its own Remove (`ext.remove.<level>` first, then `ext.another.remove.<level>.<n>`), with
  Undo; the last one gone also forgets the row's readings. Under a row with a transcript:
  `rareFold('ext.another.<level>', 'Another … transcript?')`, open once the row holds two, holding
  the row's file input and `ext.another.import.<level>`. **Keep the new keys out of the `ext.import.`
  and `ext.remove.` prefixes**: next-step.ts `pendingOn` reads the rows by those prefixes, and a
  suffix would become a step. The same university imported again into the same row replaces
  `replacedByImport` (what its import brought there; rows typed by hand stay), said in the preview
  (`replaceNoteText`, `ext.preview.replaces`). The new rows take the old ones' place, and the toast's
  Undo restores a `structuredClone` of the whole record (`restoreRecord`). An Add that replaces
  nothing keeps its plain toast. e2e: `checkSeveralTranscripts`; unit: tests/several-transcripts.test.ts.
- **The Notre Dame row's Skip needs a Previous row (DGS 2026-12-08).** external-upload.ts
  `previousRowsShown(student)` is the one list of rows priorTranscriptSection draws: the answer's
  rows, plus a row kept by an open preview or by courses on file — and, since red-team RT-122
  (2026-12-11), by a scan awaiting the OCR choice, by the run reading into it (`ocrBusy.slot`) and by its
  failure message until dismissed (`previousRowsShownWith(student, held)` is the testable form). `ndTranscriptSkippable` is “at
  least one”. nd-upload.ts draws the Skip, and the hint's “Previous rows” clause, only then. app.ts
  counts skips through `skipsOf(student)`, never `skippedOf` directly: it drops a saved `import.nd`
  while no Previous row shows, so the Next step and the ring treat the row as not skipped. A new
  place that reads the skips must use `skipsOf` too.
- **Modal dialogs fill the window (DGS 2026-12-08).** `dialog.consent[open]:not(.in-frame)` is
  fixed at `inset: 0` and is a scrolling flex column; the `.consent-box` card is centred by auto
  margins (top-aligned for `.consent-overlay`) and carries the width the dialog used to: 560 px for
  the opening notice, 760 px for the copy check, 540 px for the rest. The dialog's own box is now
  the window, so a check that measures a dialog's size must measure its `.consent-box`.
  `html:not(.embed):has(> body > dialog.consent[open])` locks the page. A new modal dialog gets
  all of this by taking the `consent` class, a `.consent-box` child, and `document.body` as its
  parent. e2e: drive-a11y.mjs `checkWheelBesideDialog`, a real wheel via
  `Input.dispatchMouseEvent` `mouseWheel`, which webkit.mjs and firefox.mjs translate.
- **e2e `open()` waits for a NEW page (2026-12-08).** session-common.mjs marks the page it leaves
  (`window.__e2eLeft`) and waits for a page without the mark. Firefox's navigate can return while
  the old page still answers, just after a frame was removed (2 loads in 12 in a replay), and the
  old page's elements then pass the ready check. `open()` refuses a fragment-only move from the
  same page (no new page would load); open another page first, as drive-app.mjs's cold deep link
  does.
- **The sheet's script (`data/apps-script/decided-on.gs`, rewritten 2026-12-08 and 2026-12-28).** `stampDecidedOn` is
  an INSTALLABLE on-edit trigger, owned by the DGS's account. The `decided_on` columns are protected for
  the DGS alone, and a simple `onEdit` runs as the editor, so never rename it back to `onEdit`. It stamps
  every tab whose header has `decided_on`; `REAL_ROW` says which rows are real per tab. Since 2026-12-28 the
  editor stands in the VALUE (“12/28/2026 11:05:12 by netid@nd.edu”; DGS: “Don't put it in the note.”), as the
  whole address: the DGS chose it over the NetID, told that the published sheet and this public repo then show who
  edits. Still, no page or email may show it. The
  cells are plain text (“@”), and the script sets that format before it writes, or Sheets would read a date back
  out of a value typed by hand. A change you make through the Sheets API is not stamped: write the value
  yourself, in the same form, with the address of the person who asked. Two traps when many rows are changed at
  once: `Utilities.formatDate` drops the fraction of a second that the sheet rounds up, and `setNumberFormat`,
  `clearNote` and the API's `repeatCell` skip the rows a filter hides (Courses hides `active` = no), while
  `setValues`, `findReplace` and `updateCells` write them. Read every cell back. Courses'
  real rows mirror src/data/parse.ts `COURSE_ID_RE` and its case and space folding — keep the two in
  step. tests/decided-on-script.test.ts runs the file in node:vm against a stand-in sheet that turns a
  text that looks like a date into one, as Google does.
- **e2e checks that need a particular ruling read it from the rules in use (2026-12-08).** The
  live sheet is the DGS's to edit, and it changes under a run. drive-app.mjs `approvalGatedCourse`
  picks the CSE 4xxxx course the conditional-satisfaction check adds: from the live Courses tab
  when the footer stamp says "read live", else from `data/snapshot.json`, parsed by the app's own
  `src/data/csv.ts` (node 26 imports `.ts` directly). Do the same for any new check that depends
  on one course's ruling, rather than naming a course.
- **Answer, draft, reading (Option 1, 2026-10-08; since 2026-12-08 the answer is given in the opening dialog, before any import, so a reading only fills the draft of a record with no answer — a file loaded).** `Student.background` = the complete answer, the
  only one the engine and the inferences read. `Student.backgroundDraft` = a partial answer, never
  read outside the questions; `Student.backgroundRead` = per answer key, where an import read it
  (“Read from your transcripts: … — change it if it is wrong.” under the question).
  src/ui/background-read.ts: `readBackgroundFromNdTerms` (the ND transcript's per-term level and
  major, parse.ts `ParsedTranscript.terms`: undergraduate terms → a Notre Dame bachelor's, the last
  undergraduate major names CSE or another department — none is NOT read as another university,
  since the transcript does not say which levels it covers; non-CSE graduate terms before the CSE
  ones → `nd-other`), `readBackgroundFromPriorBachelors`
  / `readBackgroundFromPriorGraduate` (a previous transcript from another university), `mergeReading`
  (fills gaps only, never over a part already there, nothing once an answer exists; a degree
  elsewhere read beside an MSCSE answer becomes `alsoElsewhere`), `answerBackground` (the student's
  change drops that key's mark), `settleDraft` (a complete draft becomes the answer),
  `withdrawBackground` (an applied answer back to a draft — undoes what `applyBackground` set and
  re-runs the inferences; used when the dialog closes on a program change, or on a saved answer
  `completeBackground` now rejects), `draftForProgram`, and `reconcileInferences` (after every
  draft change: `deriveNdMasters` / `derivePriorMs` in prior-nd.ts now also yield to the draft's
  graduate answer, and an inferred 4+1 to a draft “No”). On the page, `answeringEarlier`
  (external-upload.ts, not saved) keeps the questions open after they complete, until “Done”
  (`earlier.done`, focus to `transcripts.background.change`); “Done” and the Change dialog's Save
  clear `backgroundRead`. A read note's id is `${prefix}-read-${key}` and each choice it concerns
  carries it in `aria-describedby`. The term pickers report a change only when the term changes
  (a semester picked before the year re-rendered the page and snapped back to Fall).
  Since the blue/red-team review (same night): a reading NEVER applies the answer — `mergeReading`
  only fills the draft (with `backgroundReadFrom`, the source of each read part) and `confirmDraft`
  (the inline "Done", shown once every question is filled) applies it; `forgetReadings(s, source)`
  runs when an import is removed; a changed answer or a contradiction drops the follow-ups read for
  it (GRADUATE_FOLLOW_UPS / BACHELORS_FOLLOW_UPS); `derivePriorMs` follows a draft's `finished`;
  `sameUniversityReading` leaves nested names undecided. The major helpers live in
  src/transcript/majors.ts (placeholders read nothing). parse.ts `inferEntryTerm` takes `terms`:
  on insideND the entry term is the first GRADUATE term in CSE (in-progress terms only when every row
  is GR), nothing when no graduate term; nd-upload.ts `bachelorsAwardRead` reads the last undergraduate
  term as the award term when ND graduate terms follow. external.ts `saysConferred` (no level words,
  no forecasts); nd-markers.ts `OTHER_NOTRE_DAMES`; external-upload `inSlot` skips every
  `fromNdTranscript` row; Reset calls `resetPriorImports` / `resetNdImport`.
  `isOtherDepartmentMajor` decides “another department” (a whole major name only); parse.ts reads
  a College / Major value row of two or more cells (a standing value is never the major) and waits across page furniture for it. `mergeReading` returns
  `'filled' | 'disagree' | false` — a reading that contradicts a part READ from another
  transcript clears it. Previous-transcript rows stay while their preview is open (graduate rows
  while their courses are on file) whatever the answer says. What the
  insideND transcript cannot say — the 4+1, the MSCSE, a transfer into the Ph.D., whether a
  program was finished — the student answers. A read value stays if its import is removed.
- **Status words on the page and in the advisor summary** (DGS 2026-09-22): `unmet` and
  `in_progress` display “In progress” or “Not met”, by what is under way (since 2026-12-24:
  “In progress” and “Not met”, below; both read “In progress” until then);
  an unmet row with `deadline.state === 'overdue'` displays "Overdue" (`isOverdue`, class
  `s-overdue`). The headline counts in progress / not met / overdue / cannot be evaluated / conditionally
  met; the engine statuses are unchanged, so tests and the attention list still read `unmet`.
  `advisorSummary` re-voices each row's own detail as the Why (`whyFor`; no course lists, no bullets, the categories row reduced to group names — DGS 2026-09-23) and takes
  `advisors` (the names; a second advisor lives in `milestones.advisorName2`). `ndRegular` (allocate.ts)
  counts `ndMastersCredit` rows as taken at Notre Dame for §4.2's nine.
- **The Graduate School's two rules** (through the DGS, 2026-09-22 — DECISIONS has the verbatim
  answers). (1) `classifyTransfer` has a branch before the §5.2 logic for a Ph.D. student's own
  Notre Dame MSCSE coursework (`program === 'phd' && ND && student.ndMasters`): `ndMastersCredit`
  + `notTransferCredit`, counted by `priorNdShape` alone — no 'transfer' cap, window, floor or
  approval; a thesis/project row is total-only with no approval. `transferRow` names those courses
  as not counted there; `review.ts` words an unlisted one as "counts toward the Ph.D. from your
  Notre Dame MSCSE — …". (2) Every Ph.D. student is asked `countedToward` for eligible prior
  undergraduate Notre Dame courses (two options without an ND master's, app.ts); 'bs' adds the
  `sharedbs` cap, which `audit.ts` builds for the Ph.D. with `limit = BS_SHARED_CREDITS_MAX
  − spentOnBachelorsAndMasters(student)` (the six in code since 2026-10-07, P3-sheet-5) (allocate.ts, the 'both' credits) and a label that says what
  was used; `phd.cap.sharedbs` (phd.ts) appears only when a course draws on it and carries an
  `extraDetail` (new optional `capRow` arg). Prior-undergraduate ND courses now always carry
  `notTransferCredit` — an unanswered one used to sit on the §5.2 row and, with no real transfer
  left, made it read Met. The pre-entry ND heading in the coursework card names the degree
  (`priorNdCourseworkWord` in app.ts: MSCSE / Ph.D. / master's / graduate).
- **A Notre Dame transcript is refused in the three Previous rows** (DGS 2026-09-22): `slotRow` in
  external-upload.ts runs the ND parser's `isNotreDame` test first and fails the slot with
  `ndInPreviousRow()`; the OCR path does the same. The 2026-09-05 path that read such a transcript as
  an earlier Notre Dame degree (the preview's `notreDame` flag, `.nd-prior-note`, the ND blocked-row
  notes) is gone. The Notre Dame row handles the whole insideND record — entry term, degrees awarded,
  pre-entry rows as prior coursework — see nd-upload.ts.
- **The DGS's transcript folder and its log** (2026-12-09; since 2026-12-17 the whole procedure — rename by name, read in node and the browser's OCR, check against the page images, fix, fill in the university's grade table, course numbers and credit system on the rules sheet where they are certain, from the transcript's own key first (step 6, 2026-12-24, 2026-12-27), log, rename `-verified` — is the project skill `.claude/skills/transcript-sweep/`, with its two readers in `scripts/`): the DGS keeps real transcripts in a folder on his Mac (iCloud Drive › Downloads › CSE Degree Audit) and asks for them to be swept with the app's readers. Read them only in Claude on Notre Dame's enterprise plan (DGS 2026-12-27) or Codex on the DGS's Mac (DGS 2026-12-28; the skill's step 0, which also says what Codex uses for Claude's tools), never into the repository; the folder's own `VERIFICATION-LOG.md` (not in the repo — its file names are students' names) records each one: the reader, the commit it was verified at, the checks. An exact copy of a file already there (byte for byte, DGS 2026-12-26) replaces it: the older file goes to the Trash through Finder and the new one takes its name — a rename in its own folder keeps Finder's Date Added, so it sorts at the top — and the log row stands (skill step 2; `scripts/date-added.js` reads the dates). An updated transcript — the same student's record from the same school and level, different bytes (DGS 2026-12-26: “delete the old one and keep the newer one”) — keeps the newer record, judged by the records' own dates and terms, never Date Added: the older goes to the Trash and the newer takes the plain name and is checked as new. If the newer drops a course of the older, or which is newer is unclear, both stay (the new one `-updated`) and the DGS is asked. A transcript read correctly is renamed with `-verified` before `.pdf` (DGS: “once a transcript is known to be correct, change the file name … and keep a log about it so that you don't re-verify them in the future”). On the next sweep read the log first and skip the `-verified` files, unless the reader that read one has changed since its commit (`git log <commit>..HEAD -- src/transcript/`) — then re-check it. The sweep's tools were throwaway scripts in the scratchpad: the app's node readers (`scripts/dev/pdf-lines-node.mts`, `parseTranscript`, `parseExternalTranscript`, `previewRowOf`, `checkTotals`) and the built app in headless Chrome through `scripts/e2e/cdp.mjs`'s `openSession`. The automatic checks that found the 2026-12-09 bugs: every Notre Dame course line read as a row; every printed total matched; every external row's code, title, credits and grade on its own printed line; no course-like line left unread; each row's term against the nearest term header. OCR's second and third readings (DGS 2026-12-09): ocr.ts reads a page under OCR_CLEAN_RETRY_BELOW (90) again from a copy cleaned by src/transcript/ocr-clean.ts, one still under OCR_DARK_INK_RETRY_BELOW (60) a third time from its dark ink alone, and keeps the highest mean confidence; invariants — the copy is only read (the strips keep the page as scanned), `withoutRuleMarks` runs only on a ruled page whose cleaned reading won, and scripts/dev/ocr-bench/ocr-run.mjs `recognizePage` mirrors the whole of it (config `cleanRetry`). The second look (DGS 2026-12-09): render a record's pages (`pdfToPagePngsAt`, about 150 dpi) and have a local agent read every row from the images against a dump of the reader's rows — it found what the automatic checks could not (a word dropped as a watermark, titles centred over their row, OCR's numeral glyphs). Non-degree status on the record (DGS 2026-12-09): parse.ts marks `nonDegree` on the rows of a term whose totals name a non-degree level, the Notre Dame import keeps it as `CourseEntry.ndNonDegreeStatus`, and allocate.ts `withNonDegreeStatus` holds such a course inside Academic Code §2.3's 12 credits for the DGS — the record's own fact, beside the student's answer `ndNonDegree` for coursework from before admission. The marks memo (DGS 2026-12-09): src/transcript/marks-memo.ts `readMarksMemo` recognises the layout (two band lines “… SEMESTER … YEAR … SEMESTER” and the doubled SUBJECT TITLE header or “MEMO OF MARKS”) and owns the rows of such a document — external.ts pushes them as code-less rows and skips `readCourseRow` for every line; invariants — a row's term comes from the admission year and its band (`memoRowTerm`), a one-course line is placed only by evidence (never by guess) — the other column's cells; on a scan, where its title begins against the two-course lines' column starts (`columnStarts`, `titleX`; the geometry is `ExternalParseOptions.geometry` = ocr-lines.ts `lineGeometry`: each OCR line's runs with their x in the engine image's pixels, in memory only; ocr.ts, external-upload.ts and the bench's `parseLines` all pass it); then a serial number continuing one count. One ruled grid read cell by cell (DGS 2026-12-09): src/transcript/ocr-grid.ts is pure — `ruledTables` (rules from long thin dark runs: thinness measured every 3 px along a piece, since crossing rules fall at every row; pieces within 8 px across are one skewed rule; short pieces only lengthen a rule they line up with; a table needs ≥ 3 columns and ≥ 5 regular rows of ≤ 4 % of the page height), `readGrid` with a `GridEngine` (`strip`, `line`) that ocr.ts and the runner each implement (crop from the page as rendered, inside each rule's full thickness; cells black and white at GRID_BLACK_BELOW, grown by each of GRID_CELL_SCALES, PSM 7 as a per-call option), `gridLines`, `withGridLines` (page lines level with a table lose their runs inside it), `gridConfidence`; invariants — looked for on every page not split into panels, after the cleaned readings, and read when `gridWorthReading` says (the page under OCR_CLEAN_RETRY_BELOW, or fewer of its words inside the table than the table's cells), kept only when `gridScore` beats `pageScore` (confident words in the table, counted word by word), a blank cell (`ink` under GRID_BLANK_BELOW_PX) never sent to the engine, an unread cell printed “—” with the line's confidence 0, and the runner's `gridRead` mirrors ocr.ts's `readRuledGrid` (the e2e's `grid-scan-transcript.pdf` drives the browser path). A weak code read again (DGS 2026-12-17): src/transcript/ocr-reread.ts is pure (`rereadCandidates` — letters and digits, four characters or more, engine confidence under REREAD_BELOW = 80, the least sure REREAD_MAX_PER_PAGE = 80 of a page; `rereadBox`; `eraseCrossingRules`; `rereadWords`; `agreedReread`; `withRereadWords`), and ocr.ts `rereadWeakCodes` runs it after the grid decision on every OCR'd page — whole or part by part — whose grid reading was not kept, cropping from `best.canvas` (the page as rendered, never the cleaned copy) and reading each crop at REREAD_WIDTH_SCALES with PSM 7 as a per-call option; invariants — a word is replaced only by a text two of the three narrowed readings give, only when that reading's least word confidence is above the page word's (an engine reading, never a rewrite by rule: DGS 2026-10-12), only when its marks inside (`innerMarks`: the characters between its first and last letter or digit that are neither, rule marks aside) are the word's own, and only when it still holds a letter and a digit (a Master's scan's hyphens came back as "=" and a heading lost its number before those two), the replaced words keep their own boxes and confidences (so a row's flag still follows its least sure word), PSM 7 only (a PSM 13 crop once hung the worker), and the runner's `rereadBlocks` mirrors it (`--no-reread`). The narrowing is what works — at full width the same crop repeats the glyph — and it was measured on one serif face; DECISIONS 2026-12-17 lists what was tried and not adopted. The browser's OCR lines differ from the runner's on a scan: check a scan fix in the browser before quoting a figure, a dashed 0.0-credit course is no row, and the printed credits earned become an `overall` PrintedTotals line (dropped when under half the rows' sum: a misread figure). The browser's OCR lines are not the node bench's (on that scan: fewer rule marks, two-space cells, other misreads), so a scan reader is fitted to the browser's own lines too: serve the app with `vite` (dev) and, in headless Chrome, `await import('/src/transcript/ocr.ts')` and call `ocrPdfToLines` on the file's bytes — in the scratchpad only, for a real record. A bilingual block's split cells (DGS 2026-12-09): external.ts `readSplitBilingual`, anchored on the line between a Chinese title and its English title, reads a row whose values are not all on that line — reached from `readWrappedCodeless` when the line is no full values line, and from `readCourseRow` for a line under six characters (a lone value is short, so it never reached the row readers before); invariants — a pass/fail result split over the title lines needs both words and their agreement (`HAN_PASS_FAIL` against `mapGrade` of the English word); a lone value is a score only above 30 on a record whose every credit read so far is 30 or under, never the grade points; anything else on such a line is no row. A remark after a title (DGS 2026-12-09): external.ts `remarkAfterTitle`, applied in `readCourseRow` just before a coded row is pushed (never when the title came from the line above or below), cuts the last cell of a values-first row's tail (`valuesFirstTail`: a code cell, value cells, then one or two wordy cells) when the record's own values-first rows mostly print one tail cell (`valuesFirstShape`, counted once over every line), the title cell ends on no joining word and the extra cell matches `REMARK_CELL_RE`; a text layer only, and only when the row's title is exactly the two cells joined. A ruled scan's cells by their place (DGS 2026-12-10): external.ts `ocrCellPlacesScan` runs before `ocrCorrectedScan` in `readCourseRow` (OCR lines, not title-first): scanning a row's cells from the end, rule marks skipped, it takes the first number followed by a grade-like cell as the credits and grade cells; a three-digit credits cell becomes d.dd only when `pointedCreditValues` (two-decimal values printed right before a letter grade on coded lines, three cells at least over the record) holds that value, and a grade's “t” or “*” becomes “+” (the “*” only for a letter `plusLettersOnRecord` finds printed with a plus); the fixed reading is kept only when its credits and grade come from those cells, the raw reading's credits came from after the grade, from that cell or nowhere, its grade was no letter (or that very cell kept raw), and the title loses only those cells and rule marks — otherwise the raw reading stands. `titleRuleMarkOff` runs on every OCR row's title just before it is pushed. `farBelow(a, b)` needs `LineGeometry.top`/`bottom` (ocr-lines.ts `lineGeometry`, from each line's box) and guards the two-line continuation; without geometry it never fires. `valuesUnread` keeps an OCR row only right under the previous course's line in the same `termBlock`, with two wordy title words. `TermRead.dateLost` (a `LEVEL_TERM_RE` header without dates on a record whose `datedLevelHeaders()` is two or more) clears `currentYear` and `currentSeason`, so the preview asks for both. Credits, grades and grade points on a scan (DGS 2026-12-18): `pointedCreditValues` also counts one-decimal cells, and `ocrCellPlacesScan` makes a two-digit cell d.d when the record prints one-decimal credits three times at least and no two-decimal ones (the format is the evidence; the two-decimal rule still needs the value); `ocrRunTogetherHeaderCells` (OCR lines, in `readColumnHeader`) cuts a header cell of run-together names only by the fewest-piece cut whose pieces are all names (whole, or a two-word name led by a whole one) and only when every such cut names the same kinds; the grade-point pass runs after the row loop (OCR, not a memo) on each row whose own line (`sourceLines.from`) ends “credits, grade cell, point” (`gradePointTail`), needs three such rows with a plain letter, and builds its scale with `recordGradePoints` (key lines first — a non-row line ending “letter d.d” —, then whole rows; dropped when not monotone in `LETTER_ORDER`); invariants — a contradicted letter gives NO grade (never the point's letter), a misread cell takes a letter only when one app grade holds the point and the cell begins with that letter, and every change goes into `ocrRead` with the row flagged. A scan's lost or misread term header (2026-12-18) gives its rows the term between the trusted headers around them only when exactly one fits (a misread header: only with the season it reads), else no term — never the header above, never at the record's ends, never on a record whose headers do not run oldest first — since 2026-12-25 judged run by run: the trusted headers are cut wherever one reads earlier than the one before, and a header is judged only between two of the same run, in a run of three headers at least (a file holding a master's record and then a bachelor's). A photographed page (2026-12-25): ocr-lines.ts `ruledPanelRegions` falls back to `photographedPanelRegions` only where its strict test finds no panels (too few rules, one too wide, or `panelRegions` refusing them), so a scanned page splits as before; invariants — ink is judged against the page's own paper (darker than OCR_PHOTO_INK_SHARE of the median pixel; colour at OCR_PHOTO_INK_TINT or more only continues its own column's run, so a pen never makes a line), the slant search tries straight down first, a rule's extent is its own longest run, the panels pass the same `panelRegions` checks, a dividing line broken by stacked tables (`bandRun` above or below the panels at OCR_PANEL_STACKED_SHARE of the height) reads the page whole, and each region's `keep` ranges are painted with `maskOutsideKeep` (outside the row's lines, and coloured ink at OCR_PEN_TINT) by ocr.ts `recognizeParts` and the bench's `readPartsOf` alike. A key's course marks (2026-12-25, external.ts `LegendHints.courseMarks`): stripped before a grade only when the record's own key line defines `#` or `$` as a course taught in another language or at a distance; their OCR lookalikes (H, S, §) only on OCR lines, flagged, with the scanned cell in `ocrRead`. A subtotal line (“Subtotal of Credits Earned … Cumulative Credits …”) makes `bannerTotalsRecord` true; `rankLineRecord` (a “Relative Grade” header) lets a wrapped title's next line drop a trailing rank “n/m”; a title the joining-word rule carried down may go on to the next plain title line (`joinedBelow`).
- **Public-transcript fixtures and the column-mapped parser** (2026-09-26). `tests/fixtures/public-transcripts/<name>.json` are 93 line lists composed from PUBLIC registrar samples, keys and templates (never a real record; `sources.json` says where each came from, `expected.json` what it must read, `public-transcripts-known-failing.json` the ones waiting on a DGS decision — a fixture on that list must still fail, so the list stays honest; take it off when its change lands). `tests/public-transcripts.test.ts` pins them; `tests/public-transcript-rules.test.ts` pins the reasoning on minimal documents. Tools: `node --experimental-strip-types scripts/dev/parse-lines.mts <lines.json>` prints one parse; `scripts/dev/public-status.mts [name]` prints pass/fail with diffs. In `src/transcript/external.ts` the row reader now tries `scanWithMap` first — `readColumnHeader` turns the table's header line into column kinds (`COLUMN_KIND_RES`; a cell no pattern knows is a flag; "Note" is the grade only without another grade column; "Points" before the grade with no credits column is the credits; Theoretical/Practical and Créditos Aula/Trabalho sum to the credits) and the row's tail is matched against the kinds after the title, longest title with fewest blank columns wins, one-letter flags and the rest of a type cell may trail — and falls back to the position-free `scanTokens` when the row does not fit (a decimal or trailing integer left in the title with no credits found is the tell). `readLegend` gives `mapGrade` its `LegendHints`; `CODED_*_TOKENS` map only in grade position (after the credits or right before them), so "CS Trends" stays a title. `readTermLine` replaces the old term regex (ordinals via `ordinalOf`, `academicRange` for BUET-style Level/Term lines, `explicit` marks a header that named a season so a row's own date cannot override it, `ubcStyle` gates "Winter Session"). `rowTermOf` reads per-row term cells; `isoOrEuropeanDate` (day-first, ISO, Romance months) complements parse.ts's US `dateOnLine`, and `dateAfterLabel` takes the date after "Graduation Date:" on a two-date line. Degree abbreviations are case-sensitive (`BACHELORS_ABBR_RE`, `GRAD_ABBR_RE`). The research plan with every gap, sample lines and the needs-download list is in the session scratchpad only (`transcripts/final/PLAN.md`); DECISIONS.md carries the readings and the seven open questions. (2026-10-09, Batch A step 5: 20 more `pdf-*` fixtures from public specimens — each PDF opened as text first to confirm its placeholder name, stored under its fixture name in `~/degree-audit-samples/public-pdfs/` so `npm run replay -- --verify` scores and hash-checks it; expectations are the truth and the known-failing list now also names the Batch B parser family each waits on, so a new fixture that reads wrong is pinned right and listed there, never pinned wrong.)
- **The deadline alert** (2026-09-28; DGS). `deadlineHorizon(date, today)` in term.ts says whether an open deadline falls in this semester or the next (fall/spring slots via `semesterSeq`, a summer date with the spring before it); `openDeadline(date, today, label)` in status.ts is the ONE builder for every open deadline (`deadlineStatus`, the qualifier's four semesters, the years limit, the MSCSE advisor row) and sets `state: 'due_soon'` + `DeadlineInfo.horizon` — the 120-day rule is gone. report.ts: `isDueSoon`, `dueWording` (" · due next semester"), `statusWord` (the pill's word without the suffix, for the copied messages), `pillLabel` = word + suffix, class `s-duesoon` on top of the status class; style.css `.pill.s-duesoon` / `.chip.deadline.d-due_soon` share the orange. Keep the words on the pill — colour alone is not an alert.
- **The September 2026 handbook's three rule changes** (2026-10-02; DGS). shared.ts `advisorRow`: the MSCSE deadline is `endOfTerm(ctx.entry)`. allocate.ts `msBelowSixtyApproval(program, counts, approved)` adds the §3.2 approval to a `yes` MSCSE row below the 60000 level (both the in-program `regular` branch and `classifyPriorNdUndergraduate`'s shape); `decidedCaseByCase` returns true for such a course so the tick shows; review.ts recognises "approval per §3.2" as the allowance ask; mscse.ts `ms.cap.fourk` is `approvalDriven`. The non-CSE floor was already in allocate.ts — only the quote/title moved. The handbook file is `policy-sources/CSE-Graduate-Handbook-live.pdf`, replaced in place; diff a new edition with `pdftotext` and the sentence-level script in the 2026-10-02 session (README B4).
- **Embedded cross-links go to the ND pages** (2026-09-30; DGS). sibling-links.ts `DEFAULT_HOST_PAGES` names the two sites.nd.edu pages; `siblingLink(page, search, embedded)` / `siblingAnchorAttrs(page, search, embedded)` return a named host page (query parameter, allowlisted), else the default when embedded (target `_top`), else the sibling file. Callers pass `isEmbedded()`; report.ts `courseListLink` uses the same rule in embed mode (the filter query is dropped — a frame cannot receive one). The footer's “Where the rules come from” note takes its link from the caller too (sheet-source.ts `sheetSourceNote(courseRules)`, page-frame.ts passing `siblingAnchorAttrs`; DGS 2026-12-09: on the ND page it had loaded the app's own course list inside the frame), and the e2e (drive-app.mjs `inFrameLinks`) now fails on any link of an embedded page that would load another page of the app inside the frame. drive-app.mjs checks the default on both pages. If the ND site moves a page, edit the map or the iframe src.
- **The self-check layout's rows and the contact card's two hosts** (2026-09-30; DGS). `.layout` is `grid-template-rows: auto 1fr` from 901 px up: the report column spans both rows, and a flexible second row takes its overflow, so the footer (row 2, column 1) sits right under the last input card — with two auto rows the overflow was split between the rows and a blank band opened under the inputs whenever the report was longer. The Who-to-contact card on the self-check page follows courses.html: `contactHost` (the right column of the band's `.masthead-body`, desk) and `mainContactHost` (end of the footer, narrow and embed), one `contactNode` moved by `placeContact()` on `(min-width: 900px)`; that grid is one column below 900 px. Keep the two hosts in step with the media query, or the card doubles or vanishes.
- **The opening dialog's option rows** (2026-09-29; DGS: "ugly and not quite intuitive"). background.ts `choiceRow({name, value, head, sub?, dataKey, checked, onChange})` renders one `label.choice` (input + `.choice-text` with `.choice-head` / `.choice-sub`); `radios()` there takes a notes map (`GRADUATE_NOTES`) and an `inline` flag for yes/no pairs; the program choice in app.ts uses the same helper. Steps are `fieldset.field.group.step` with `legend.step-title` (CSS counter on `.consent-box`; hidden fieldsets make no box, so the numbering follows what is shown); follow-ups are `fieldset.background-followup` with `legend.followup-title`. `.consent-actions` holds the button ("Continue") and `.consent-hint` (its text names what is missing; hidden once `isReady()`); the acknowledgement is `input[data-key=consent.ack]` inside `.consent-warning` (a `div` since 2026-09-29: the red sentence in a `p`, the tick in `label.consent-ack`), and `isReady()` = tick + every family answered — the drivers tick it before clicking (session-common.mjs, drive-app.mjs, drive-transcript.mjs, drive-a11y.mjs). Any pick that decides what shows next must call `renderFollowUps()` — the same-place answer did not, and "finished?" never appeared (fixed the same day; drive-a11y.mjs walks the elsewhere path and checks visibility, and shoots `consent-answered.png`).
- **Credit first, core clause after "; "** (2026-09-29; DGS bug report). `buildExplanation()` in allocate.ts splits a line into the credit line and the qualifier line only at "; satisfies / may still satisfy / the same review can confirm … core-knowledge requirement …"; a line that STARTS with the core clause is left whole. Every classifier branch must therefore lead with the credit verdict and append the core clause — the bachelor's-level branch (`classifyExternal`, `degreeLevel === 'bachelors'`) does so since this fix ("not counted — taken as an undergraduate student, so it brings no transfer credit (§5.2); satisfies …"). Put a new core note in the same shape, or it prints twice: `qualifierFromFeeds()` (audit.ts) adds a qualifier line from the rows a course feeds whenever the classifier gave none.
- **The qualifier's components share the umbrella's deadline** (2026-09-29; DGS bug report). phd.ts `qualifierDeadline(ctx)` → `{term, extendedTerm, effectiveDate, passed, deadline}` once per audit; `withQualifierDeadline(c, due)` puts that chip on every open core/specialization row and flips it to unmet when passed (Q17b); the umbrella row takes the same object. The research row keeps its §4.4.3 deadline; the prior-rules path resets children's deadlines to undefined. The scenario runner accepts `deadlineState` per row since this fix.
- **One block per requirement in both emails** (2026-09-28, night, later; DGS: "hard to see which text is for which requirement"), **drawn as a row of the app's list since 2026-12-23**. email-html.ts `htmlRequirementBlock({word, color, title, section, lines?, deadline?, part?, meter?, inner?})` is one layout table: the mark (`htmlMark`), the title with its section, the pill at the row's end — under the title when its word is longer than `PILL_AT_END`, or a phone leaves the title no room; a `part` (the qualifier's components) stands one mark in, its status a coloured word without a fill, and a `meter` (an allowance, “3 of 9 used”) is grey words, so the filled pills count what the score counts, as on the page — then the deadline chip, the lines and `inner` (a request's table, the core areas) under the title. `textRequirementBlock(opts, indent)` is its plain text: the `[WORD] title (§)` line, then the deadline and each line at `indent + 4 spaces`. Keep the deadline ABOVE the explanation in both flavours. Tests pin the block through the helper itself (`html.includes(htmlRequirementBlock({...}))`), and a message's order and words through `tests/helpers/bare-html.ts`.
- **The formatted emails wear the app's look** (DGS 2026-12-23: "did you match the visual style of those with the current one of app?"). email-html.ts holds the pieces: `htmlMessage` (the wrapper: ink AND ground, so a dark mail page never stands behind dark words), `htmlPanel` (the navy panel: counts with their dots, the next deadline, the credit bars from report.ts `creditMeters`), `htmlHeading` (over the gold line, its section small), `htmlCallout` (what the reader is asked), `htmlDateBlock` (calendar mark, no pill), `htmlParts`, `htmlDataTable`, `htmlSmallPrint`. `LOOK` and `BADGE_STYLE` are style-base.css's day tokens written out, since a mail program keeps no stylesheet: `tests/email-look.test.ts` fails when one of the two is changed alone. Only inline styles and layout tables: Gmail drops `<svg>` and Outlook sizes nothing but table cells, so a mark is a letter or a bordered box, and the navy ground is on its cell twice (`bgcolor` too). Three things learned from pasting it for real (2026-12-23): a browser's paste drops a style that repeats what surrounds it, so the navy cell names NO text colour and every piece on it says its own — the credit figures came out black on navy in Apple Mail, which shows Gmail's messages in quirks mode, where a table does not inherit a colour; Safari's paste turns the spaces at a text's ends into hard ones, so what must stay together is `inline-block`, never `nowrap`; and printed from a mail program without backgrounds the panel's words come out pale, which no inline style prevents (the Print file is the one for paper); a heading goes with its first row and a row stays whole there (`page-break-after`/`-inside: avoid`, which Gmail and both pastes keep). No picture, no address but the handbook's, and not the University's mark. The DGS review request keeps its plain look: its tables are pasted into the sheet.
- **The advisor summary says what the app's cards show** (DGS 2026-12-23): the facts, not the `{ note }` parts the card folds — except a note about THIS student's record, which the engine marks with `summary` (types.ts DetailPart): `true` keeps the sentence, a string is the part of it that is about them, without the rule or the page's step after it. `summaryWhy(r)` prints the facts and those, in the engine's order. **A new note in the engine needs the question: a rule for everyone, or this student's own case?** An email has no fold to open, so a row that waits (`needs_dgs_review`) or cannot be judged must say why in a fact or a `summary` (tests/advisor-summary.test.ts checks every scenario). A first version guessed the sentence from its words and cut it at “;”: reviewers found eight kinds of record where the wrong half was kept. A next step a folded sentence named goes to the to-do lists (`actionItems`): the overdue seminar, a retake under way, the co-advisor's written request (the advisor's own errand), two GPA figures on either side of the minimum, the tenure question left open. **A to-do that asks the DGS needs its item in `out.dgs` too**, or the email ends “Nothing is pending with the DGS” (the tests check every scenario). A `summary` never ends on the page's step: voiced as the student it tells the reader to act. A reason several courses share is printed once, “Each of A and B: …”, because each was written for one course. The counts line is the page's headline, from the one `headlineCounts` in report.ts; the subject keeps the DGS's words “N requirements in progress, K deadlines passed” (2026-09-22) with the same number (a passed one is not in progress too). The three core areas are one row with its areas beneath (`SummaryRow.areas`), as on the page, unless their deadlines differ.
- **The copy window does not show the message** (DGS 2026-12-27: "don't show the HTML text either. Don't let students check. Just let them open the mail app or go to their email (e.g., on a browser) to paste the message"). copy-dialog.ts draws the To, the Cc, the subject, the line that it is on the clipboard and the steps; message-preview.ts, which drew the message from 2026-12-23, is gone. Later that day the clipboard line became the window's largest text, a filled green box with the keys to paste with (DGS: “highlight … even bigger”); on a touch screen (`(hover: none) and (pointer: coarse)`) it says how to paste without keys. The focus goes to the button at the end, so the window is scrolled back to its top after `showModal` — and once more after a timer, because Safari scrolls to the focus by a timer of its own. Step 1 names both ways, and the browser's comes with its order (`browserClause`): the message first, because copying an address from the window replaces it on the clipboard. When the browser refuses the clipboard, the plain text stands there in a textarea, selected (`byHand`): the one case where it is shown. So a browser check never finds a message in the window: `recordCopies(s)` before the click and `copiedMessage(s)` after it (scripts/e2e/session-common.mjs) give what was copied, or that textarea's text.
- **One skeleton for the three emails** (2026-09-28, night; DGS: "Do all with these"). email-html.ts holds `STUDENT_LINE` / `studentLineHtml()` (the name-netID-NDID placeholder — the app stores none of these), `FILL_IN_STEP` (the copy dialog's first step in all three) and `ACTION_HEADING`; every builder prints subject · salutation · student line · intro · standing (+ `history.earlier`) · numbered actions (not the Grad Admin's requests, since 2026-12-28) · Thank you · markers · evidence. `src/ui/program-history.ts` `programHistory(student)` → `{compact, earlier}` for the subjects and standing lines: the current program and entry term, a transfer from the MSCSE with `background.transferredTerm` (NEW record field, asked as a follow-up in background.ts when `nd-mscse-transfer` is chosen — data-keys `<prefix>.transferred.season/year`; validated in state.ts; optional), an MSCSE / B.S. held at Notre Dame spanned from the prior coursework's terms and the award (`ndMasters.term`, `ndDegrees`, `bachelorsAwarded` unless only "before"). engine/review.ts `ReviewAsk` (`needsRow`, `replyNeeded`, `decide[]`) rides on every `PendingDgsReview` and drives the DGS request's actions and its "Please decide" column — A, what is entered in the sheet, is one line with nothing listed under it since 2026-12-28 (DGS: "I know what to do"), so the tables below the marker line are the only place that says what is open on those courses, and the Universities part there carries its own `notes` (a row to complete, where a prefilled system comes from, `course_numbers`); B, the rulings answered by reply, keeps its numbered questions (`buildCombinedReviewRequest` takes `history` and each course's `ask`; a caller without `ask` still works). grad-admin-request.ts: `items.courses` (`countedCourses()` — ONE table, report order, term order), `StandingTable.lines` (`whyFor`-voiced "Evidence:/Progress:" lines; no filler tables). advisor-summary.ts: actions first (`todo.advisor` numbered), `nextDeadline`, `MY STANDING…`, stacked `htmlRow`, the core row (`collapsedCore`, id `phd.qualifier.core`), `meterWord` for allowances, and `approvalItems(course, reason, program)` — the per-reader wording for the approvals row's items (the "send the review request" voice bug). tests/program-history.test.ts, review-pending (ReviewAsk), external-rules, grad-admin-request, advisor-summary; drive-app.mjs checks the transfer question and the subject.
- **One style for both emails** (2026-09-28; DGS: "Use the same style as in the texts for Grad Admin to format the text summary copied for advisor"). email-html.ts holds `StandingColor`, `BADGE_STYLE` (the page's pill colours, inline), `htmlBadge(word, color, alert?)`, `htmlDeadline(text, alert)` (a chip under the title) and `textDeadline(text, alert)` ("!! DEADLINE NEXT SEMESTER: …"); report.ts holds `standingColor(r)` and `deadlineAlert(r)` (null = nothing to print; 'this' | 'next' | 'passed' | undefined). advisor-summary.ts `tagFor` = `{statusWord, standingColor}` and `deadlineOf` = `{text, alert}`; its `COLORS`/`STATUS_TAG` are gone. Change a colour or a lead word in email-html.ts and both emails follow; tests/advisor-summary.test.ts and tests/grad-admin-request.test.ts pin both. `scripts/dev/ga-sample.mts` prints both emails for a scenario file (for the example record until 2026-10-17).
- **The Grad Admin request's standing list** (2026-09-28; DGS — out of the Grad Admin's emails since 2026-12-19, each of which carries its own evidence only; `standingTable` / `requirementTables` still build the rows). `processingItems().standing` (every scored row but Approvals and the transfer row, sorted red → green → blue → amber → grey, "Not met" before "Cannot evaluate") and `.tally`; `gradAdminRequest` prints them after the processable sections with inline-styled badges (`BADGE` map = the page's pill colours) and a `htmlDeadline` / `textDeadline` line — highlighted for `alert: 'this' | 'next' | 'passed'`, plain otherwise, omitted when done. `met` is still there for the card's count; the button's activation rule is unchanged. `scripts/dev/ga-sample.mts` prints a scenario's request for a given day.
- **Qualifier line for in-program courses** (2026-09-28; DGS). `qualifierFromFeeds()` in audit.ts builds `CourseLine.qualifier` from the rows a course feeds (`phd.qualifier.core.*`, `phd.qualifier.categories`) when the classifier gave none — green if any feed is `now`, blue for an in-progress course, amber otherwise — so a Notre Dame course's core and specialization roles are on its line and not only in the folded link row. One mark to a line since 2026-12-22 (DGS): the roles are grouped by their own mark, the first group in `qualifier`, the others in `qualifier.also`; the credits a cap refuses of a course it admits in part are `CourseLine.also`, a ✕ line under the credit line. `courseCellLines()` (src/engine/course-lines.ts) is the one list of a cell's lines — the table draws it and the tests that sweep every word read it; `part` still carries the numbers for the Grad Admin request. A line that is not ✕ never says “not counted” (tests/course-counts.test.ts).
- **The DGS's approval is on the course** (2026-09-27; DGS, clarity proposal 4g — his own model, quoted in DECISIONS). Four standings: not in the sheet (provisional, `approvalPending` starts `not in the course rules yet — send the review request so the DGS can enter it`; NO tick settles it — the 2026-09-11 non-CSE exception is gone), `yes` (counts outright; a transfer course gets `ClassifiedCourse.approvedNote` instead of `approvalPending`, and `approvedForAll` makes its tier definite), `no`, and `dgs_approval`/`adgs_approval` (case by case: `decidedCaseByCase(c, program)` in allocate.ts; the tick is `CourseEntry.dgsApproved`, read by `approvalStatus(counts, approved)`, `priorNdShape(…, approved)` and the transfer branch's `attested = needsApproval(transferable) && c.dgsApproved`). audit.ts sets `CourseLine.approvable/approved`; app.ts draws the box in the coursework cell (`course.${index}.approved`); the three record-level boxes left the milestones card and `state.ts migrateApprovalBoxes` maps a ticked old box onto every course it covered, then clears it (the `Attestations` fields stay for loading). review.ts: the tick on the course closes a case-by-case transfer; the reasons name the kind. shared.ts approvals row: `pending` also includes courses the review request still asks about (a `yes` transfer with an unrecorded core area), with `reasonOf()`. grad-admin-request.ts: `approvedForMe(c)`. next-steps.ts takes `review: {unlisted, caseByCase}`. Tests: engine-units, external-rules, review-pending, grad-admin-request rewritten to the model; 13 scenarios migrated; drive-transcript.mjs checks no tick is offered on an unlisted course.
- **Next steps under the dial** (2026-09-27; DGS approved clarity proposal 1). `src/ui/next-steps.ts` is DOM-free: `nextSteps({report, student, reviewCount, processingCount})` returns the record-level steps with fragment links (`#standing`, `#dgs-review`, `#milestones`, `#grad-admin`, ids on those cards in app.ts), `nearestDeadline(report)` the empty-state chip. app.ts computes them once per render (after `classify`) and hands them to `renderReport(report, untouched, next)` / `renderSummary(report, next)`; report.ts keeps them in module-level `currentNext`, and `attentionList()` renders “Next steps (N)”: the `ol.next-steps` first, then the rows, filtered by action (an unmet row with `progress` leaves unless its deadline is near or passed; a row a step `covers` — the advisor row, the transfer and approvals rows — is not listed twice), or the “Nothing to do right now” state (once the record has a course). The sentence about the courses that stood under the headline (`courseworkSentence`, with `CourseLine.planOnly`, which only it read) is gone since 2026-12-28 (DGS); `tests/next-steps.test.ts`.
- **Unscored parts, allowances as meters, the transfer pill** (2026-09-27; DGS answers to clarity proposal 4, and 5). `RequirementResult.unscored` (the five qualifier children — pills kept, out of `isScored` in audit.ts, `scoredRows` and the attention list in report.ts) and `RequirementResult.allowance` (set by every `capRow` in context.ts, with `progress {have: used, need: limit}`; report.ts draws `allowanceMeter()` in the pill's place; group `ALLOWANCES` in phd.ts / mscse.ts; the fold summary appends “plus N allowances”). The transfer row sets `statusLabel: 'Waiting for the DGS'` on needs_dgs_review and leads its parts with the unreviewed courses; tests/conditional-satisfaction.test.ts lists the five labels a row may carry. The MSCSE advisor row carries a `deadline` (start of the entry term); `msAlongTheWayRow` sets `statusLabel: 'Not met'` until the exam (“Not started” before 2026-12-24); the umbrella's first part is computed from its children; the 24-credit row's allowance sentence is an `extraDetail`. app.ts `mscseClockSentence()` gates the whose-semester sentence on `background.graduate === 'nd-mscse-transfer' || ndMasters`. The §3.5 note's typed 6 stays in the code by the DGS's ruling (the Graduate School's number) — do not turn it into a Parameters key; the qualifier's group count already reads `category_distinct_groups_required`.
- **Collapse policy and the two-line course cell** (2026-09-27; DGS approved clarity proposals 2 and 3). The rule for the report column: OPEN by default = anything that asks the student to act now, plus each row's verdict sentence and pill; FOLDED = anything explaining how a verdict was reached — § quotes, contributions, the glossary, the §3.5/§3.6 track note (`<details class="track-note">`), the warnings (`<details class="warnings">`, summary with the count), and a plain ✓ course's “Counts toward” links (`.feeds-hidden` on the cell; the `courses.feeds` toggle sets module-level `showFeeds`, session-only; print CSS shows them all). Every fold's summary carries a count or its subject; the notice strips are exempt. Order in `renderReport`: back-link, dial, meters, warnings fold, track notes, attention, glossary, groups — the warnings no longer render in app.ts. The course cell: `CourseAllocation.qualifier` / `CourseLine.qualifier` (`{ mark, text }`) is filled by `buildExplanation` (a wrapper over `buildExplanationText`) whenever the explanation carries the classifier's core clause AND something else; app.ts renders “Credit: ” + “Qualifier: ” lines (`.credit-line`, `.qualifier-line`, `.line-label`), `countsNothing` skips a course with a qualifier line, `decisionWording` is applied to both texts, and the scenario runner matches `expectCourseLines` against both lines joined.
- **The clarity pass** (2026-09-26, late; DGS request). What a student reads after an import now follows three rules — verdict first, one fact per sentence, one word per concept — and the code paths that carry them: `buildExplanation` in allocate.ts leads every provisional line with `waiting for the DGS —` / `approved by the DGS —` (the `approvalPending` texts start the same way; `preApproved` is `/^approved by the DGS/`; `hasTransferCandidate` in app.ts is gone — the §5.2 paragraph `transferRule()` shows above every non-bachelors group, with `ms_/phd_transfer_window_years`, `transfer_min_grade` and the cap from Parameters); the vocabulary is `allowance` (never “cap” in student text), `decided` (never “ruled”), `course rules` (never “external-course rules”), and no decision dates in student text. `shared.ts` groups Approvals-row items by identical reason (`ids.join(', ') (reason)`) and `advisor-summary.ts` splits the list back up; its floor-sentence REWRITE and the `Retake or replace` parser follow the new §4.4.2 sentence. `audit.ts` gives a refused entry no `counts` list while a live entry of the same course number exists. `context.ts`: `extraDetailWhenShort` (the register-for advice), `joinedDetail` adds a period only when the last part has none, the allowance rows list “needs approval” only for admitted courses. `report.ts`: `unreachable()` matches “You can take the exam once”; the glossary’s first six entries are the pill words (section ''). nd-upload.ts and external-upload.ts: the preview strings and the toast (W-CL20–W-CL26). The twelve proposals and the five waiting on the DGS are in the DECISIONS rows; the e2e drivers pin the new strings.
- **Whose eighth semester** (2026-09-26, evening; DGS rule). Every §4 deadline counts from `Student.entryTerm` (`ctx.entry`, summer → the following fall); the rule about a Notre Dame MSCSE is therefore a rule about WHICH term that is: a finished MSCSE → the Ph.D. entry (`ndMasters` set, `background.graduate` = `nd-mscse` / `nd-4plus1`); a transfer into the Ph.D. from an unfinished MSCSE → the MSCSE start (`background.graduate` = `nd-mscse-transfer`, a Ph.D.-only answer in `graduateOptions`; `applyBackground` sets no prior degree for it; `state.ts` accepts it). `candidacyRow` in phd.ts appends the “Semesters are counted from …” sentence for both cases; the standing card's entry-term hints (inferred and plain) state the rule for Ph.D. records; `inferEntryTerm` in parse.ts takes the EARLIER of several admit terms unless a `masters` degree is dated between them (then the later, `how` says so), with the later term as `alternative`. Scenarios `phd-oce-clock-*`; `tests/background.test.ts`, `tests/transcript.test.ts`. The other §4 clocks use the same entry term, and the DGS confirmed that is right for the transfer student (“all clocks start at the MSCSE”) — no per-clock start exists or is needed (HANDBOOK-REVISIONS §10).
- **Registrar PDFs as fixtures, and what real geometry taught** (2026-09-26, later the same day). The DGS said to download the plan's public PDFs: 50 of 60 came down (the rest moved, bot-walled or not PDFs — the DECISIONS row lists them) and each ran through the app's OWN layout stage in node with `node --experimental-strip-types scripts/dev/pdf-to-lines.mts sample.pdf > lines.json` (pdfjs legacy build + `runsFromTextItems` / `runsToLines`, verbosity 0 so pdfjs's console warnings stay out of the JSON; PUBLIC documents only — `scripts/diagnose-transcript.mjs` is the tool for a real transcript, it prints shapes). Image-only PDFs: render pages with PyMuPDF at 200 dpi, then `node scripts/dev/ocr-lines.mjs out.json p1.png …` gives the OCR lines the browser would (tesseract.js + `public/ocr`, whitespace collapsed like `ocrPdfToLines`). The 34 `pdf-*` fixtures in `tests/fixtures/public-transcripts/` are those line lists; `sources.json` carries each PDF's URL, SHA-256, byte size and line count (the PDFs are NOT committed — re-download from the URL, check the hash, regenerate). `expected.json` gained `negative: true`: a key / legend / form / regulation must yield NO course row and its header fields are not compared. Two samples are pinned as read (ANU, the Vaasa template) — the ANU pin keeps two known artefacts, noted in DECISIONS. Parser changes the PDFs forced, all in `src/transcript/external.ts` unless said: `headerStraddles` in layout.ts vetoes a column split when one baseline holds a code/title header left of the gap and a credits/grade header right of it (ANU page 1); `CODE_STOPWORDS_RE` grew the function / document / address / money words, `proseSubject` refuses `in`/`on`/`for`/… only in prose case, digit-led codes need a capital in the title, `\d000-\d999` and a slash after a numeric code are refused; `courseLikeTitle` refuses program lines, e-mail lines, trailing commas and sentences (`PROSE_WORD_RE`, six words with two function words); the two-line continuation takes a numbers line only (≤ 3 wordy tokens); `LegendHints.hdScale` (an HD at a line end or “High Distinction”) makes `mapGrade` leave HD/D/CR/P/N raw, checked BEFORE the letter test; `scanWithMap` keeps the band beside the mark (`band`) and charges a one-digit “mark” after the credits beside an unmapped status one blank (`oneDigitMark`, credits-like column first — JNTU's marks-then-credits order is exempt); `readTermLine` joins “200 3”, knows `full year`, and gives a season-only line the current year. Tests: `tests/public-transcript-rules.test.ts` (four new cases), `tests/layout.test.ts` (the ANU page), `tests/public-transcripts.test.ts` (negatives).
- **Synthetic transcript fixtures** (2026-09-20). `tests/fixtures/ms-transcripts/<school>.json` is the
  exact line list the app's PDF layout step produced for one of the DGS's 48 synthetic master's /
  combined transcripts, and `expected.json` is what `parseExternalTranscript` must return for each;
  `tests/ms-transcripts.test.ts` pins all 48 (647 course rows). The PDFs were never committed, and the
  DGS has since deleted his copies (confirmed 2026-10-27), so these line lists are the only record of
  them; a refresh starts from a new PDF out of his generator. To add or refresh one: run the PDF
  through pdfjs (legacy build, node) → `runsFromTextItems` → `runsToLines`, save the lines with the
  student's name replaced by `SAMPLE, STUDENT` and the student id by zeros of the same length (DGS
  2026-10-27 — the generator's realistic names read as real records; the McGill Minerva set in
  `public-transcripts/` had the same treatment), parse, and write the rows as `id | title | credits | grade | season year[ | level]`; the harness that did this
  lives in the session scratchpad, not the repo — twenty lines, easy to redo. Two layout rules came
  out of this batch: a two-column split needs three DIFFERENT wordy texts at the right edge (one
  repeated header such as "Attempted" is a table, not a column), and the crossing test reads per-word
  runs joined into phrases (some generators emit one run per word).
- **The transcript accuracy program at a glance** (2026-10-09 — the index of the whole program on
  the branch `claude/policy-compliance-degree-engine-44a431`; the plan and research record is
  `docs/TRANSCRIPT-ACCURACY-PLAN.md`, its §5 the numbers per step, STATE.md's paragraphs of the date
  the running account, `docs/OCR-BENCHMARK.md` the OCR method and every measured change). The
  commits, by step, from the plan commit `e34279d`: Batch A — `d124c11` `433a376` `ab2bdff`
  `bbee934` `bcd810a` `26daf0e` (steps 1–3, the harness), `335f0b6` `5d516d0` `ed8861d` `dd3b3cb`
  (step 4, F1–F3 and their review), `2bf3185` `eb9cd8f` (step 5, the specimens), `3b576f2` (the
  closing); Batch B — `ab2d41c` (step 6, the composed fixtures), `bc5f1ba` `a803ef2` `4ca40c7`
  `0af7c3d` (step 8, F6 / F5 + F3 / F4 and their review), `f1ebb50` (the closing; step 7 deferred);
  OCR — `c7cc8c8` (step 9, the bench), `75b4f9a` `dce9b05` (step 10, measured and not adopted),
  `4cdee5f` `689c0e0` `3aa3805` (step 11, word boxes through the layout stage), `350abb9` `c830544`
  `9f0fc49` (step 12, the source-aware scale and the orientation trial), then the closing commit
  "Batch B and OCR steps 1-2.4: verification and records" (this bullet; the step-9 leftovers —
  `MAINTENANCE.md` "Measuring OCR", `tests/ocr-assets.test.ts`, `tests/ocr-bench-score.test.ts`,
  one DECISIONS row — landed in it). The three bullets after this one index Batch A, F1–F3 and
  Batch B; the OCR pipeline is the "`public/ocr/` holds the self-hosted OCR engine" bullet and the
  "OCR step 12" bullet. Rules the program taught, each in DECISIONS: a parser change that moves the
  board needs a fixture explaining why, never a re-baseline; every OCR A/B is measured against a
  run made on the SAME parser code (`ocr-baseline-20261009`, the 11:05 run, predates F4–F6 and is
  history only — the clean before is `ocr-step10-before-20261009`, the ladder in force
  `ocr-step11-after-20261009`), and a worse false-row count on the negatives is a regression
  whatever the rows gained; a student-facing sentence the e2e reads changes in the driver in the
  same commit; a step whose task excludes the e2e says so in STATE, and the closing verification
  runs both engines. Replay files and bench runs live in `~/degree-audit-samples/bench-out/`
  (`text-*.json`; `ocr-*/`), never in the repo. What is next, in order: the full ladder's sign-off
  run `ocr-full-20261009/` (started detached by the closing verification; read with
  `npm run ocr-bench -- --compare <it> --baseline …/ocr-step11-after-20261009`), Batch C once the
  DGS answers (CC15, CC16, TH02, the transcript gate, the CUNY and trimester questions, open
  question (g)), plan steps 2.5–2.7 (2.5 — the header-mapped path's tolerance of OCR noise — is done,
  the "OCR step 2.5" bullet; the 300-dpi render it was to turn on was re-tested and still loses; next
  the two-pass deskew and 2.6–2.7). The engine gate (step 14) was measured offline on
  2026-10-09 and PP-OCRv6_tiny NOT adopted (+7.7 points of row accuracy on L2–L5 against the +10 asked;
  flag recall 64.6 → 21.4 %): the runner, model fetcher and calibration live in
  `scripts/dev/ocr-bench/engine-gate/` with their own `package.json` (never installed by the root
  `npm ci`), the models outside the repo; `docs/OCR-BENCHMARK.md` "Engine gate" has the method, the
  numbers and the re-run commands.
- **Batch C, the text side** (2026-10-09 — the DGS's answers (1)–(3) and CC16; `418f9d1` `33e037f` `300eb52` `3f9a7f3`, plan §5 has
  the numbers). In `src/transcript/external.ts`: “Code-less rows” (`codelessFit` → `readCodelessCells`, `readCreditBreakdown`,
  `readCodelessRow`; a candidate with `codeMissing: true` has `courseId: ''`, and a document with any coded row keeps none of them —
  the filter after the loop); `readMappedValues` (scanWithMap's value reading, shared with the code-less reader; the “Full Mark”
  exception to GT05 lives there); `sideBySide()` / `sideBySideHalves` and `semesterColumns` / `placeSemester` (CC16 — the
  “First Semester   Second Semester” line heads two columns and is no term header); `COUNTRY_CALENDARS` (module level beside
  `institutionHeading` and `headingCountry` since 2026-11-03) and `countryCalendar` / `calendarSemester` / `calendarSummer` beside
  `readTermLine` (TH02 — add a country with its source and an evidence pattern for a cell of the
  institution's heading, `institutionHeading`; the table
  is consulted only for NUMBERED semesters — and, since 2026-11-03, for the summer of a document that numbers them — and
  never when a term prints its months; an entry's `era` makes `inCommonEra` rewrite that era's years, beside a term word
  or in a date only, before the scan reads any line — Thailand's Buddhist Era, minus 543); `adjacentConferral` beside
  `degreeConferred`. In `src/ui/external-upload.ts`: `previewRowOf` (a code-less row starts unticked), `idStillMissing`,
  `readyToAdd`, `CODE_MISSING_NOTE` / `codeMissingHint` (W-CL407–W-CL409); `undergraduateInProgress` treats a printed raw
  result as final when it is a mark or a band word (narrowed by the 2026-10-10 review fix). `sameTransferCourse` refuses two empty ids. The replay scorer pairs code-less rows by title. Pinned by
  `tests/codeless-import.test.ts` and the four Batch C blocks of `tests/public-transcript-rules.test.ts`. A parser change to
  these paths is measured on the OCR side by re-parsing the saved `ocr-lines.json` of a bench run (the OCR agent's
  `--reparse`, or a HEAD-vs-change A/B of the parser on those lines) — no engine run needed.
- **Batch C, the OCR side** (2026-10-10 — the DGS's answers (4)–(6); `21c56f9` `e001129` `2560c53`, plan §5 and
  docs/OCR-BENCHMARK.md "Batch C, the OCR side" have the numbers). (4) `ocrCellCorrection` / `scanLead` /
  `ocrCorrectedScan` in `src/transcript/external.ts` (OCR lines only): a corrected token is used only where it
  FILLS credits or a grade the scan's own reading left empty, the title word for word less only corrected tokens
  a raw reading took into it; `readMappedValues` now records `gradeText` so a mapped grade can be traced to its
  token; the row carries `ocrRead` (preview only — `ocrRawNote` / `ocrRawTitle`). (5) `OcrLine.box` / `.page`
  (`ocrPageLayout`, `ocr.ts`), `ExternalCourseCandidate.sourceLines` (OCR parses only), `src/transcript/scan-strip.ts`
  (pure: `stripRegion`, `stripPageSize`, `scaledRegion`), `ocr.ts` keeps `pageImages` (≤ 1,700 px copies; the
  engine's canvases are emptied once read), `src/ui/scan-strips.ts` holds them for ONE preview in a Map keyed by
  row objects and empties them at every close (`releaseScanStrips` — called wherever `preview` is reset; a new
  close path must call it too); the Add builds courses through `courseEntryOf`, field by field — never spread a
  preview row into a `CourseEntry`, or the OCR extras reach the record (`tests/scan-strip.test.ts` would fail).
  (6) `src/transcript/scanner-layer.ts` (`pageLayerFigures`: the CTM through save/restore/cm/forms, the text
  rendering mode with the graphics state; image-backed = an image over ≥ 90 % of the page and no visible text
  after it), `pdf.ts` `pdfToLinesForImport` (operator lists only for a PDF with text, and only while every page is
  a scan), `SCANNER_LAYER_CONFIDENCE` (0) for every line, `pendingScan.reason` `'scanner-layer'` (the offer beside
  the preview, withdrawn by `withdrawScannerLayerOffer` on Add / Cancel; Try OCR clears the preview — and puts it
  back, edits and all, if the reader then fails, unless `resetPriorImports` bumped `importGeneration` meanwhile:
  red-team RT-121). The bench's
  L7 reads the same way (`--l7 app`; `exact` / `flag-only` for the A/B; `pdfScanPagesNode`).
- **Batch C review fixes** (2026-10-10, one commit; DECISIONS 2026-10-10 has five rows, plan §5 the numbers).
  Invariants a later change must keep: (a) a country calendar reads the country ONLY from `institutionHeading`
  (the institution's line and the two under it, ended by any field line — `PERSON_FIELD_RE` names a person's
  fields printed without a colon); never widen it back to "any header cell"; (b) `labelledCell` takes the next
  cell only when it is no label, and the adjacent conferral needs a `bareDate`; (c) `ocrCellCorrection` never
  corrects a bar, a whole number of strokes (I/l/1) or a whole number led by a letter, and `ocrCorrectedScan`
  lets only a decimal or a grade leave a title; (d) `parseExternalTranscript`'s third argument
  `{ scannerLayer: true }` (`ExternalParseOptions`) turns the junk-code guard OFF for a scanner's own layer —
  every new caller that parses such a layer (the app, the bench's L7, a script) must pass it, or real rows
  vanish (the DGS kept this trade on 2026-10-10, “(a)”: L7's 94 → 100 flagged extras over any real row lost);
  (e) `undergraduateInProgress` counts a raw result as final only as a mark (`FINAL_MARK_RE`), a
  band word (`BAND_WORD_RE`) or — since 2026-10-16 — a withdrawal or an audit (`FINAL_STATUS_RE`:
  W, WD, WF, WP, WU, WX, AU; the official Rutgers record with one own course graded W) — a new band
  system's words go in that list, never "any raw grade"; an incomplete (I, IN, INC) stays unfinished.
- **A record printed twice; exam months; scan-only cells** (DGS 2026-12-07). `secondCopyRows` (external.ts)
  runs after the row loop on EVERY parse (text and scan): a copy needs >= 3 repeated course numbers, their first
  rows in increasing order and all before the first repeat, and 2/3 of them printing the same numbers after the
  course number on their own lines (`rowLineOf`, keyed on the row object so the passes that splice rows need not
  keep it in step). It drops one whole copy, never a mix: per-pair choice kept a garbled copy row whose English
  line the browser's engine read at confidence 0. Do not loosen it to "same code twice" — research and seminar
  courses repeat one code every term, and retakes repeat codes in later terms. Under an exam-date header
  (`EXAM_DATE_HEADER_RE`) a year-month cell is read by `examMonthTerm` BEFORE the Uniandes "2019-10" term code.
  Since 2026-12-24 the headers "Year of Passing" and "Month & Year" count too, and `examCellTerm` reads a month's
  name ("NOV 2030") or first letter ("N30") — a letter whose months fall in two terms ("J31") gives the year alone;
  `danishTerms` keeps DTU's E and F terms.
  The scan-only cell rules in `scanWithMap` (a stroke where the credits sit, letters in a last date cell) cost
  half a blank so the fit that keeps the mark in place wins; they never give a value, so `ocrCellCorrection`'s
  2026-10-10 limits (no bar, no lone stroke as 1) still hold. A word "Example…" on the line above a scan's header
  matches the marks pattern's unanchored "exam" and joins the header — write test lines without it there.
- **Naming a course in words** (DGS 2026-12-07): never print `courseId` in a sentence, list, label or toast — use `courseName(c)` (its title in quotes when `hasNoCourseId`, else the number) or, where a line shows number and title, `courseNameWithTitle(c)`; both in src/data/external.ts. Keys stay ids: matching, sorting, `satisfiedBy` / `pendingBy`, data-keys, the paste-ready sheet rows and a table's Course column. Where a display string doubles as a key (the core-area row's `done` / `pending` → `bareId`), keep the id beside it (`keyOf` in phd.ts).
- **The next stage's verification** (2026-10-10, one commit "Transcript accuracy next stage: verification and
  records"; plan §5 has the numbers and what the screenshots show). The e2e now covers two Batch C answers on
  BOTH engines, in `scripts/e2e/drive-transcript.mjs`: the scanned-line strip in the existing OCR leg (every ⚠
  row's `td.cell-scan .scan-strip > canvas` drawn with ink and named W-CL414; an unflagged row's toggle and no
  canvas; at 390 px no page scroll; after Add no strip and no OCR field in the saved record) and a CC15 leg on
  `tests/fixtures/codeless-transcript.pdf` (a fresh record, Master's row; since 2026-12-05 the id box is optional:
  the rows come in ticked, one typed id is kept and the two empty boxes are saved as N/A — `needsCourseId`,
  `NO_COURSE_NUMBER_ID`, `courseEntryOf` in external-upload.ts). The fixture is made by
  `make-transcript-pdfs.mjs` with cells at fixed x — a code-less table needs the gaps a single text stream
  closes — and it is NOT a bench seed (`GENERATOR_PDFS` in `scripts/dev/ocr-bench/seeds.mts` is an explicit
  list, so adding a fixture PDF never moves the bench). A phone crop of the preview hides the window's floating
  panels first (WebKit's element shot paints them in). The e2e scan's rows are both flagged, so the unflagged
  toggle is still pinned only in node, and no e2e fixture is a scanner-layer PDF yet.
- **The cross-browser review** (2026-10-10; DGS: “verify everything (both app and course page) and
  make sure things are shown correctly in Safari, Firefox, Opera, and other common web browsers”;
  DECISIONS has two rows, MAINTENANCE.md § Browsers the floors). Found by a static audit of `dist/`
  (with fuzz-checked rewrites), a Firefox e2e backend, a 120-load layout matrix (3 engines × 4
  pages × 5 viewports × light/dark) and real print-to-PDF; each finding re-verified by a second
  agent. What changed, and why it must stay: the five regex lookbehinds are written out in code
  (both pages were blank on Safari 14–16.3 — invariant 8); pdf.js's legacy build; `writeClipboard`
  tries the copy command FIRST where `ClipboardItem` is missing (Firefox ESR 115 lost the
  tables), before any `await`, so it is still inside the click; the colours of the cards' marks (a left edge until 2026-12-22) come from
  `req-overdue` / `req-duesoon` / `req-notmet` classes, not `:has()`; the add-a-course year box
  is 84 px (Firefox always draws a spinner); every `.course-form` drop-down and the simulation
  banner's take the text boxes' height, `calc(1.5em + 16px)`, and the transcript preview's
  `calc(1.5em + 10px)` except the compact rows' small "Taken as" (WebKit ignores a drop-down's
  padding but honours a height — `min-height` does nothing there); the preview's credit-system and
  bachelor's-season selects are no longer capped at 74 px, and the credit-system choices are short
  enough for a 320 px phone (W-CL426); row 3's fields may shrink (`min-width: 0` — "Taken as"
  ran the phone page sideways once Where was another university); ✕ names its font, at weight 400
  (Safari drew a small ×, and faux-bolded Zapf Dingbats as Firefox did); a space before each Next
  steps pill so it can wrap at 320 px; `layoutFloats` measures the Next steps box into
  `--float-steps` (and again on Show / Hide), and the page leaves room for both floating boxes at
  its end — under the whole page below 1121 px, under the report column from 1121 px, where the
  440 px boxes cannot reach the footer — plus `scroll-padding-bottom` so a focused control never
  stops under them (the folded bar covered the footer's last links on every phone; a focused link
  sat under the box at 1024 px); at ≤900 px that padding is 24 px more than the bar and boxes,
  with 24 px at the top, because Firefox does not scroll a focused control whose top is already
  inside the padded window (it stopped a third under the box); the report's folds print as the screen has them (DGS, same
  day, reversing Claude's “print them open”: `beforeprint` opens only the footer's disclosure,
  and a print rule hides a closed fold's contents, which Firefox printed); the course list
  prints as the table on every paper (the 860 px card block is `@media screen`; DGS “Tables”),
  fitted to portrait's ~717 px by dropping the page's side padding, tightening cells and letting
  pills wrap; on paper `#app` has no bottom padding (it left a blank last sheet); the course page's schedule cards
  and both pages' contact card ignore the width listeners while printing (Chrome lays a printout
  out at the paper's width: it closed the schedule on portrait paper and moved the card after
  pagination, leaving a blank last sheet), and `placeContact` moves the card only when its host
  changes (re-inserting it dropped keyboard focus on every print); the card never splits across
  sheets (`break-inside: avoid`); on paper the All courses header's sort buttons are
  `display: contents` (Chrome repeated the header as an empty band on later landscape pages);
  `<link rel="icon" href="data:,">` on both pages (no /favicon.ico 404); below the PDF floor a
  failed import says the browser is too old (`src/ui/pdf-support.ts`, W-CL425); OCR compiles an
  empty WebAssembly module before starting its worker, so a host's CSP without
  'wasm-unsafe-eval' fails at once into the plain message instead of hanging at 0 % and blocking
  every import, and the worker is started with tesseract.js's `errorHandler`, so a model that
  fails to download (refused, 404, cut off) ends the start too (red-team RT-105; e2e step 4b
  takes the model out of the served build); the Notre Dame
  refusal check reads only the stretch a match can cover (`endsWithUniversityOf`: the first
  version was quadratic). The e2e pins the print folds (the footer's opened, the report's left as the
  student had them, a closed one's contents hidden under print media), printing at paper width
  and the course tables on portrait paper (`checkPrintAtPaperWidth`), the credit-system note
  when changed by hand (`checkCreditNote`), the narrowest phone loaded at 320 px folded and
  unfolded (`checkNarrowestPhone`), the desk widths' padding (`checkDeskFloats`), the form's
  drop-down heights (row 3's included) and year box (`checkFormControls`), the cards' marks — due
  soon, not met, overdue (`checkCardStripes`), the preview's drop-downs at 1400 and 320 px
  (`checkPreviewSelects`), the contact card while printing and its focus
  (`checkContactWhilePrinting`) and an unreadable file with and without the old-browser message
  (`checkUnreadablePdf`), in all three engines; Chrome's e2e profile is emptied each run, and a run
  refuses ports another run is using. Not
  done, by choice: real Safari (needs `safaridriver --enable`), Opera/Edge (Chromium — the Chrome
  run), iOS (no simulator runtime on the Mac); the opening notice's `:has()` highlight; Firefox's
  smaller ◐; headings left at the foot of a printed page; a two-line sticky score bar reaching
  under the warnings box.
- **Batch A at a glance** (2026-10-09, transcript accuracy program — the index; the two bullets
  after this one carry the reasons, STATE.md's "Batch A done" paragraph and
  `docs/TRANSCRIPT-ACCURACY-PLAN.md` §5 the numbers). The harness:
  `scripts/dev/score.mts:scoreDocument` — the one metric (header fields got/want, rows aligned by
  `normalizeCourseId` + year, cells per field, `exact` = the test's pass), pinned by
  `tests/replay-score.test.ts`; `tests/helpers/row-of.ts:rowOf` — the row string every corpus test
  and script compares; `scripts/dev/pdf-lines-node.mts:pdfToLinesNode` / `pdfToPagePngs` — the one
  Node pdfjs loader (the browser's own line builder; page PNGs through `@napi-rs/canvas`);
  `scripts/dev/replay.mts` (`npm run replay`: `--corpus`, `--pdfs`, `--verify`, `--only`, `--out`,
  `--baseline` — regressions first, exit 1 — and `--quiet`) — the scoreboard per corpus, lens and
  country; `scripts/dev/public-status.mts` — its alias; `tests/external-names.test.ts` — the F5
  precondition (every ExternalCourses name read as printed). The parser, all in
  `src/transcript/external.ts`, each rule pinned in `tests/public-transcript-rules.test.ts`:
  F1 `tailGradeToken` + `RowScan.gradeText` (a code alone, or a wrapped title, takes the next line
  only when it ends in the credits and a grade), `columnKinds` (points vs grade under the header in
  force), `gradelessRow` (the in-progress integer in the title); F2 `TERM_CODE_CELL_RE` /
  `rowTermOf` (compact term-code cells), `bannerTermKey` / `IDENTIFIER_LABEL_RE` / `plausibleYear`
  (six-digit Banner codes only with the document's own key), `PAREN_DATES_RE` / `rangeYear`
  (Workday term headers); F3 `LEAD_CODE_RE` (a one-letter middle, a dash after the number, never a
  term word), `dropSection` (Colleague's section cell). The specimens: 20 `pdf-*` line lists in
  `tests/fixtures/public-transcripts/` (Alberta CR/NC, Evergreen RAA, five negatives, 13 McGill
  Minerva pages), each with a `sources.json` note naming its placeholder, the PDFs under their
  fixture names in `~/degree-audit-samples/public-pdfs/` (`--verify` hashes them), 13 of them on
  `tests/fixtures/public-transcripts-known-failing.json` with the Batch B family each waits on.
  Replay files in `~/degree-audit-samples/bench-out/`: `text-baseline-20261009.json` (before Batch
  A) and `text-batch-a-final.json` (after; identical on the 127 fixtures both hold).
- **Parser fixes F1–F3** (2026-10-09, transcript accuracy program, Batch A step 4; the DECISIONS rows
  of that date quote each rule). Each lives beside its code in `src/transcript/external.ts`:
  `tailGradeToken` (a code alone on its line, or a wrapped title with a four-word continuation,
  takes the next line only when it ENDS in the credits and a grade token, the row's grade is read
  from THAT cell — `RowScan.gradeText` — and the words added to the title hold no `PROSE_WORD_RE`
  word; the 2026-09-26 "numbers line only" rule stays for shorter continuations); the header in
  force, `columnKinds` (a gradeless row's trailing two-decimal number is points only under the
  CURRENT header when it mapped a Points column, or in the credits/earned/points triple — never from
  credits × 4, never from another table's header); `gradelessRow` in `scanTokens` (the integer
  before a trailing decimal joins the title only in an in-progress block or under a header with no
  grade/mark column); `TERM_CODE_CELL_RE`, `rowTermOf` and `bannerTermKey` (compact "2023FA" codes
  decoded from a header-mapped term cell or the first cell before the course code; six-digit Banner
  codes only with the document's own key line, because the convention differs between schools —
  Notre Dame's 202610 is Fall 2026; the key is read from the whole document before the rows, from
  lines that are not course rows, only when the code's year is within one of the named year and the
  number is not labelled as an identifier, and a decoded year is kept only within a year of the
  document's printed years — `plausibleYear`); `PAREN_DATES_RE` and `rangeYear` in `readTermLine`
  (Workday's parenthesised date range stripped — or, when it holds the line's only year, the dates'
  year taken); `LEAD_CODE_RE` (a one-letter middle, "ENG M 612", printed as a capital; a dash after
  the number dropped; a term word of `TERM_WORD_RE` never a subject, so "SEMESTRE I 2019" stays a
  heading) and `dropSection` (Colleague's zero-padded section cell). Every rule is pinned in
  `tests/public-transcript-rules.test.ts`; the replay stayed identical to the baseline (false rows
  on negatives 0/32) through all three commits and the review-fix commit that followed them (the
  2026-10-09 review of F1–F3: six findings, five DECISIONS rows) — a parser change that moves the
  board needs a fixture explaining why, not a re-baseline.
- **Batch B at a glance** (2026-10-09, transcript accuracy program — the index; the bullet after this
  one carries the reasons, STATE.md's "Batch B done" paragraph and `docs/TRANSCRIPT-ACCURACY-PLAN.md`
  §5 the numbers). The fixtures (step 6, `ab2d41c`): 21 composed line lists in
  `tests/fixtures/public-transcripts/`, each `kind: composed` in `sources.json` with the registrar or
  vendor documentation it follows (Workday Student, Colleague, CUNYfirst, Oregon's Banner quarter,
  UCLA's eTranscript, McMaster Mosaic, Western Ontario, Ladok, SNU, Sabanci, the Ukrainian supplement,
  the Algerian relevé, IIT, NIT, HEC, an Iranian translator rendering, North South University,
  Tribhuvan IOE, and the Parchment / NSC / eScrip-Safe wrappers around existing fixtures), the open
  ones on `tests/fixtures/public-transcripts-known-failing.json` with their family. The parser and
  the layout stage (step 8: F6 `bc5f1ba`, F5 + F3's mark `a803ef2`, F4 `4ca40c7`, the review
  `0af7c3d`; pinned in `tests/public-transcript-rules.test.ts`, `tests/layout.test.ts` and
  `tests/campus.test.ts`): `src/transcript/external.ts:cellKinds` / `joinedHeaderKinds` (header
  cells cut at a space, two-line headers joined), the `stat` column kind and the composed fixtures'
  words in `COLUMN_KIND_RES`, `scanWithMap` (`numericFillsRest`, `letterAfterNumericGrade`,
  `statWithoutCredits`, `integerGradeInLetteredTable`), `fits` / `postCells` /
  `TERM_NUMBER_HEADER_RE` / `rowTermOf` (a bare number is a term cell only under a term-numbering
  word, McMaster's ordinal only under "TM"), `creditHoursHeader` / `IBERIAN_HEADER_WORD_RE` ("CH"),
  `transferScope` / `VENDOR_RE` / `FROM_LINE_RE` / `AFFILIATED_RE` / `ACADEMIC_YEAR_LABEL_RE` (what
  never names the university), the `exemptions` block, `MULTI_TERM_MARK_RE`;
  `src/transcript/nd-markers.ts:RECIPIENT_LABEL_RE` / `RECIPIENT_HEADING_RE`;
  `src/transcript/campus.ts:resolveCampus` (a campus under its printed system);
  `src/transcript/layout.ts:dropWatermarks` (tiles only where a word repeats down the page),
  `pageLayout` / `columnLayout` / `ColumnHint` / `courseColumnEvidence` (the short last page split by
  the previous page's gap), `groupLines` / `glyphPage` (the glyph join per line). Not built: step 7's
  positioned PDFs (`tests/fixtures/make-transcript-pdfs.mjs` unchanged — the short two-column last
  page is a run-array case, the Parchment wrapper a composed line list; DECISIONS 2026-10-09). The
  closing commit fixed `scripts/e2e/drive-transcript.mjs`, which still asserted the skipped-rows
  warning's pre-W-CL372 sentence (a student-facing sentence the e2e reads changes in the driver in
  the same commit). Replay files in `~/degree-audit-samples/bench-out/`: `text-after-composed.json`
  (after step 6), `text-after-F6.json`, `text-after-F5.json`, `text-after-F4.json`,
  `text-after-F4F6-review.json`, and `text-batch-b-final.json` (the end of Batch B — against
  `text-batch-a-final.json`: 0 regressions, 22 improvements, public exact 129/147 → 147/168, pdfs
  7/20 → 47/49 as `public-pdfs/` grew to 49 through the OCR benchmark's `--fetch`).
- **Batch B step 8 — parser and layout fixes F4–F6** (2026-10-09, transcript accuracy program; the
  DECISIONS rows of that date quote each rule, STATE.md's "Batch B step 8" paragraph and the plan's §5
  the numbers). Three commits, each with its replay delta in the body — F6 `bc5f1ba`, F5 (+ F3's
  multi-term mark) `a803ef2`, F4 (this one). `src/transcript/external.ts`: `cellKind` / `cellKinds`
  (a header cell's kind with whether the pattern named it whole — a cell no pattern names whole is
  cut at the one space where both parts are header words of different kinds, "Cr. / C.E.U. Grade";
  a cell named only by a word inside it, "Remarks Earned", is cut only when its first part is a
  remarks-type word; a cell the grade pattern names whole is never a mark, "Grade Remark");
  `joinedHeaderKinds` (a two-line header joined column by column when every joined pair is a header
  word — Alberta); the `stat` column kind (class statistics, with McMaster's "(242)" count) and the
  header words of the composed fixtures (`COLUMN_KIND_RES`: Course Listing, Subno, TM, SU CREDIT,
  C.E.U., CH, UNTS, Scope, GPs, Grade Remark, Classification-after-a-grade → flag, FHEQ Level stays
  a flag); in `scanWithMap` four costed fit rules — `numericFillsRest` (the grade column is empty
  when every remaining number has a numeric column of its own), `letterAfterNumericGrade` (the
  2026-09-26 title-digit rule under a header, cost three), `statWithoutCredits` (cost one) and
  `integerGradeInLetteredTable` with `headerGrades` (a registered row under a lettered grade column,
  cost two; the first row of a table has no such evidence — a documented limit); `rowTermOf(cells,
  mapped)` reads a bare TM ordinal only from a mapped cell; `transferScope` (the university guess
  skips a transfer block), `VENDOR_RE` / `FROM_LINE_RE` / `AFFILIATED_RE` / `ACADEMIC_YEAR_LABEL_RE`
  (never the university), the "academic / electronic transcript from" strip, the US-address strip,
  the `exemptions` transfer block (Minerva's "Credits/Exemptions": bare rows skipped and counted until
  the first full row), `MULTI_TERM_MARK_RE` in `dropSection`. `src/transcript/nd-markers.ts`:
  `RECIPIENT_LABEL_RE` / `RECIPIENT_HEADING_RE` (a delivery cover addressed to Notre Dame is not a
  Notre Dame transcript). `src/transcript/campus.ts`: a campus's own name resolves through the
  system printed in the header. `src/transcript/layout.ts`: `dropWatermarks` counts a short word's
  tile positions only where it repeats down the page; `pageLayout` / `columnLayout` / `ColumnHint`
  (a short last page splits at the previous page's gap when ≥ 30% of its baselines hold a run at
  the hinted right edge with two wordy texts there and nothing crosses — `src/transcript/pdf.ts`,
  `scripts/dev/pdf-lines-node.mts` and `scripts/diagnose-transcript.mjs` pass the hint page to
  page; `findColumnGap` keeps its shape for the sanitizer); the glyph join is per line (80% of a
  baseline's runs). Pinned: `tests/public-transcript-rules.test.ts` (F6, F5, F3 blocks),
  `tests/layout.test.ts` (the F4 block, with `banner-transcript.pdf` through the Node loader equal
  to `BANNER_LINES`), `tests/campus.test.ts`. The Alberta fixture's lines were regenerated from its
  PDF (only page 2's header pairs changed) and its CR rows re-checked to S. Off the known-failing
  list: 14 fixtures (Alberta, nine Minerva pages, the eScrip-Safe wrapper, IIT, HEC, and the Minerva
  cegep/transfer/multi-term pages); 21 remain, each entry naming only the families still open (F2,
  F3, F1, CC15/CC16/TH02, the DGS questions, open question (g), the transcript gate). Numbers vs
  `bench-out/text-after-composed.json` (Batch B step 6's baseline): public exact 133 → 147 of 168,
  pdfs exact 36 → 47 of 49, 0 regressions at every step; files `text-after-F6.json`,
  `text-after-F5.json`, `text-after-F4.json`. Not done here (other families, other agents): F2's
  Workday / Nepal term headers, F3's McMaster / SNU / UCLA code shapes, F1's UCLA "IN PROGRESS"
  header, Ladok's module lines and "Date of issue", Western's suffix terms, Oregon's glued symbols,
  CUNY, the Ukrainian / Algerian pages, Bangladesh's trimester evidence; W-CL372 is the one new
  student-facing string (the skipped-rows warning names a transfer-credit OR credits/exemptions
  heading). **The 2026-10-09 review of F4–F6** (one commit, "Batch B F4-F6: review fixes"; four
  confirmed findings, each reproduced on HEAD, fixed and pinned; four DECISIONS rows): in
  `external.ts`, `fits(kind, token, header)` takes the header word over the column (`postCells`,
  from `lastHeaderCells`) — a bare one- or two-digit number is a term cell only under a word that
  numbers terms (`TERM_NUMBER_HEADER_RE`) and is READ as McMaster's ordinal only under "TM"
  (`rowTermOf(cells, ordinal)`; under "Semester" / "Year" the row keeps its header's term); "CH" in
  a Portuguese or Spanish header (`IBERIAN_HEADER_WORD_RE`) is the workload, and under an English
  CH header a value outside the narrow credit-hour range leaves the credits blank
  (`creditHoursHeader`). In `layout.ts`, the hinted split asks both sides for a course column
  (`courseColumnEvidence`: a term header, a Banner total or section title, a course code, a subject
  run followed by its number), so a label/value block is read whole; `groupLines` joins a line at
  50% glyphs when the page is 60% glyphs over 20 runs (`glyphPage`), the 80% line test otherwise.
  Pinned in the "review of F4–F6" block of `tests/public-transcript-rules.test.ts` and the
  "(b, review)" / "(c, review)" cases of `tests/layout.test.ts`; replay
  `bench-out/text-after-F4F6-review.json` identical to `text-after-F4.json` (0 regressions,
  0 improvements).
- **The transcript replay and its scorer** (2026-10-09, transcript accuracy program, Batch A steps
  1–3). `scripts/dev/score.mts` is the ONE scorer: `scoreDocument(parsed, expected)` → header fields
  got/want/ok (skipped on a `negative`), rows aligned by `normalizeCourseId` + year then id alone
  (matched / missing / extra), cell accuracy per field over the matched pairs, and `exact` = the
  corpus test's own pass criterion — `tests/replay-score.test.ts` asserts that equality for every
  fixture of both corpora, so never let the scorer and the tests drift. `rowOf` lives in
  `tests/helpers/row-of.ts` (nothing imports a `*.test.ts` file — that runs its suite).
  `scripts/dev/pdf-lines-node.mts` is the one Node pdfjs loader (`pdfToLinesNode(file, onPage?,
  { standardFonts? })`, the browser's `runsFromTextItems` → `runsToLines` with verbosity 0;
  `pdfToPagePngs(file, dpi, outDir)` through pdfjs + `@napi-rs/canvas`, pdfjs-dist's own optional
  dependency, for the OCR bench) — `pdf-to-lines.mts`, `diagnose-transcript.mjs`, `make-nd-corpus.mts`,
  the OCR bench and the replay call it. **Since 2026-10-15 it opens a PDF as src/transcript/pdf.ts
  does — WITHOUT pdfjs's standard-font folder — by default** (the review of 2026-10-15 ran the app's
  reader in Chrome and WebKit: equal lines; the folder's read kept a glyph outside its font's
  encoding — combined-transcript.pdf's em dash as "\u0014" — which the browser drops). Invariant:
  every line list a dev tool makes is the browser's; `{ standardFonts: true }` is only for
  diagnose's comparison read and for `pdfToPagePngsAt`, which renders WITH the folder because node
  (no font faces) paints no base-14 text without it — a blank page. (2026-10-09 to 10-15 the
  default named the folder; before 10-09 diagnose alone omitted it.) `npm run replay` (`scripts/dev/replay.mts`; `--corpus`,
  `--pdfs`, `--verify`, `--only`, `--out`, `--baseline`, `--quiet`) prints the scoreboard per corpus
  and per sources.json lens/country; `public-status.mts` is its alias and now agrees with the test
  (122/127, 5 known-failing at step 3; 129/147, 18 known-failing at the end of Batch A; 147/168, 21 at the end of Batch B). Sample PDFs live outside the repo in `$TRANSCRIPT_SAMPLES`
  (default `~/degree-audit-samples/`: `public-pdfs/`, `private/`, `bench-out/`); the baseline is
  `bench-out/text-baseline-20261009.json`. `tests/external-names.test.ts` is the F5 precondition:
  every ExternalCourses name (fixture tab + `data/snapshot.json`) must keep reading as printed —
  run it before touching `guessUniversity` / `stripRecordWords` / `normalizeUniversity`.
- **A university named only in an image** (2026-09-08): `NAME_ONLY_IN_IMAGE` in
  src/transcript/external.ts maps an acronym to a school's real name, tried ONLY after every
  text-reading pass in `guessUniversity` has failed. Keep it that way — it is a fallback, not a
  rule — and keep the patterns case-sensitive. Two entries: Johns Hopkins ("JHU", whose dotted code
  "EN.601.433" is the second branch of `LEAD_CODE_RE`, which requires BOTH dots; its two-cell
  reading "EN 601.433" is written back dotted once the transcript names Johns Hopkins, and the
  engine reads department 601 from a spaced code only for a Johns Hopkins course — data/external.ts
  `isJohnsHopkins`, `subjectCodes(id, institution)`, red-team RT-285) and UC San Diego
  ("UCSD"). `guessedUniversity` orders it: strong printed name, then the acronym, then the weak
  "… College" pass — the acronym has to beat the weak pass, or a "DEGREES AWARDED BY OTHER
  INSTITUTIONS" block names the transcript. A name from the table sets `universityGuessed`, which
  leaves the preview's box EDITABLE; a name read as text stays locked. `plausible` also drops a
  cell that is only a generic word ("UNIVERSITY") or that repeats one (a page watermark).
  Since 2026-09-26 the table also holds brand-only headers (KU Leuven, ETH, KTH, TUM, KAIST …),
  and since 2026-09-28 one entry keyed on an ADDRESS rather than an acronym: Rensselaer draws its
  wordmark as vector art, so its ZIP+4 (12180-3590) or registrar phone (518-276-6231) is the only
  text that names it. Prefer a unique ZIP+4 or phone over a city name — Troy, NY has three colleges.
- **`transferable` has four values** (2026-09-08; `adgs_approval` added 2026-09-12): `Transferable = 'yes' | 'no' | 'dgs_approval' | 'adgs_approval'`
  in data/types.ts, replacing the old boolean — the compiler flags every comparison the change
  invalidated (allocate.ts three, phd.ts's transferRow, grad-admin-request.ts); `grep '\.transferable'`
  for the full list, review.ts included. `dgs_approval`
  means the DGS decides that course one student at a time; it must behave as a CANDIDATE
  everywhere, so `=== 'yes'` is the test for "pre-approved" and never `!== 'no'`. review.ts keeps
  such a course in the request (a decision about the course, not about the student), and the Grad
  Admin's credit transfer request must not pick it up without `attestations.transferApproved`. No
  surface explains WHY such a course is decided case by case: the DGS ruled (2026-09-08) that
  whether it serves the student's research is settled between the advisor and the DGS, so every
  string names the open decision and stops. Do not add the reasoning back to the review card, the
  course line, the sign-off row or the §5.2 card.
- **The course-rules page has no "every category" category** (2026-09-08). A course the sheet marks
  `any` is listed in EACH of the five §4.4.2 cards and matches each of them in the filter; the note
  above the cards carries the "it can fill only one" rule, and the numbers in that note and in the
  legend are read from the Parameters tab (`category_courses_required`,
  `category_distinct_groups_required`, `category_min_grade`) — a missing one drops the numbers
  rather than printing a guess. Do not re-add an `any-listed` filter value. While there: the table's
  sort puts a blank cell LAST by returning `undefined` from `key()`; the old `'~'` sentinel did the
  opposite, because `localeCompare` orders punctuation before letters.
- **What a course counts toward** (2026-09-08). `CourseLine.counts` is built in `audit()` from the
  rows' `satisfiedBy` (met) and `pendingBy` (in progress / provisional), read as an inverse index —
  a new requirement row needs only to fill those two fields to appear on its courses' lines, and
  must NOT put non-course ids in them (residency lists semesters; the index drops ids that are not
  in the record). The §4.4.2 row
  also exposes `groupChoices` (course id → groups no other course covers) for the dropdown.
  **By registration since 2026-10-29** (second verification of the credit-transfer review): a
  credit row built with `courseFeeds(ctx, pick)` (context.ts) also carries `satisfiedByEntries` /
  `pendingByEntries` — indices into `student.courses`, in the same order as the ids — and `audit()`
  gives each course line ITS OWN rows from those (`feedsOfEntry`), falling back to the id index only
  for rows without them (core areas, categories, the seminar, §5.2). The Grad Admin request's
  `metTable` reads the same lists, and `Contribution.entryIndex` gives each row's amount per
  registration (“24 regular-course credits: 3 of the 4”). Build any new credit row with
  `courseFeeds`, or a course numbered like another (a bachelor's-only row, a transfer numbered like
  a Notre Dame course) inherits its namesake's rows.
- **Usability pass, 2026-09-08.** `renderReport(report, untouched)` / `renderSummary(report, untouched)`
  and `dial(report, untouched)` carry the empty-state; `untouched` is computed once in `render()`.
  `rememberFocus` now also records open `details[data-key]` and `[aria-expanded="true"][data-key]`
  and `restoreFocus` re-opens them BEFORE focusing — any new disclosure needs a `data-key` to
  survive a re-render. `Student.isExample` marks the demo record (stripped on file import).
  Watch the CSS ordering trap that caused half of this: an `@media (max-width: 600px)` block placed
  ABOVE the base rules it overrides loses at equal specificity — the phone block near the end of
  style.css is the live one. The e2e now pins the first-visit headline, the folded list, the phone
  touch targets, the one-column pill, the one-track course form and the surviving § quote.
- **Credits can be fractional** (DGS 2026-09-08). A university's `credit_system` marks it as
  quarter- or trimester-based — in the **Universities** tab since 2026-10-10 (one row per
  university; `parseUniversitiesTab`, then `universityCreditSystems` in data/assemble.ts builds
  `rules.universityCreditSystems`, reading the old per-course ExternalCourses cells only when a
  sheet has no Universities tab and otherwise warning that they are no longer read);
  `universityCreditSystem` / `ndEquivalentCredits` in data/external.ts resolve it (a fixed `nd_credits` still wins), and `classify` sets `effectiveCredits` plus
  `creditsConverted`. The arithmetic keeps FULL precision — 9 quarter hours must total exactly 6
  against the §5.2 cap — so never round in the engine; print through `formatCredits`
  (src/engine/credits.ts), which is already wired into the threshold rows, the course line and the
  requests to the Grad Admin. A new credit figure shown to a student needs it too.
- **Institution names are spelled out** (2026-09-08): `expandInstitutionAbbreviations` in
  data/external.ts, applied to the parsed name, to hand-typed names, to the sheet's own names in the
  datalist, and inside `normalizeUniversity` so matching is abbreviation-insensitive. Adding an
  abbreviation means adding one row to `ABBREVIATIONS` — keep it conservative: a bare "Tech" is a
  real name ("Georgia Tech"), and "St." is ambiguous.
- **One school under two names** (DGS 2026-12-25): `schoolKey` in data/names.ts is a name's fold without the
  heading words a transcript prints around it (`RECORD_WORDS`: "… OFFICIAL DOCUMENT INFORMATION"). It only ever
  answers “is this the same school?”, in two places: a row of the sheet is looked for under the name as printed and
  under the school's other name (`findExternalRule`, `universityRowFor`, `universityCreditSystem`: the printed name's
  own row first), and `oneSchool` counts a student's earlier programs. `normalizeUniversity` still drops no word: it is
  the key a record keeps (transfer-recorded.ts) and the one an import replaces rows by (`transcriptsInSlot`), so
  neither is asked by `schoolKey`. Never add a place or a campus to `RECORD_WORDS`.
- **Parser fixes of 2026-09-08**: "ID" is a real subject (Georgia Tech industrial design) and is no
  longer a stop-word — only "ID <number>" with no title is refused; the institution pattern accepts
  "Inst. of Technology"; and `prefillLevelsByTerm` takes `bachelorsNamed` and does nothing without
  it, so a three-year Master's is no longer split like a 4+1.
- **Preview row layout and the bachelor's term** (`src/transcript/preview-layout.ts`, DOM-free, 2026-09-08).
  `rowIsCompact` — the one-line row is ONLY for a text-layer row whose credits, grade and year were
  all read; a row holding any input must keep the wrapping labelled layout, or `flex-wrap: nowrap`
  pushes its controls out of the card (the "Taken as" dropdown sliced off, a sideways scrollbar).
  `bachelorsPrefill(handSet, fromTranscript)` — a term the student set by hand beats a new
  transcript's conferral date; an inferred one does not. Both are unit-tested; the e2e's combined
  import now asserts the hand-set term survives, since step 3c sets one before it.
- **Today's date comes from the server, in Notre Dame's zone** (DGS 2026-09-07). `src/data/clock.ts`:
  `notreDameDate/notreDameLabel` format any instant in `America/Indiana/Indianapolis`;
  `serverInstant(answer, timeoutMs)` reads the `Date` header of the page's own server's one answer
  (`load.ts` `siteAnswer()`: `data/snapshot-meta.json`, `no-store`, asked for in `<head>` since
  2026-12-29 — a HEAD of the page before; at most 2 s for the clock, 8 s for the file) and resolves
  `undefined` on any failure; `notreDameNow` prefers it and
  falls back to `deviceNow`. `loadRulesWithCard` runs the probe beside the rules fetch, shows it as
  the first step, and now resolves `{ rules, today }` — `startApp` and `renderCoursesPage` take that
  date instead of calling `new Date()`, so nothing in the app reads the device calendar. Do NOT swap
  this for a public time API: it would break the page's printed promise that nothing goes to a third
  party. The answer is an argument, so `tests/clock.test.ts` never touches the network.
  Standing card and the sign-off row (DGS 2026-09-07): the heading chip reads "current semester: …"
  (`currentSemesterChip`); the entry-term legend comes from `enteredProgramLabel()` and names the
  program, so messages quote "your entry term" rather than the field's name (e2e pins the new
  wording); "Bachelor's degree awarded" is required — legend "(required)", `required` attribute while
  unset, always-amber hint, and an `audit()` warning once any course is entered. `approvalsRow` splits
  its courses with `signOffActors(reason)` (dgs / advisor / gradAdmin, "pre-approved" → gradAdmin) and
  is `needs_dgs_review` only when the DGS still has something to decide, else `in_progress`. The
  groups are MUTUALLY EXCLUSIVE, keyed by the sorted actor list ("advisor,dgs" gets its own lead), so
  no course is printed twice; `coursesNeedingDgsReview` is consulted as a second source, because a
  pre-approved transfer whose §4.4.1 area is still blank is the Grad Admin's AND the DGS's. Splitting
  one detail part into several broke `advisorSummary`, which counts items rather than courses — it
  now de-duplicates before joining, and `tests/external-rules.test.ts` drives that path through a
  real `audit()` (the advisor-summary fixtures are hand-built and did not catch it).
  `reclassifyNotreDameCourses` re-levels rows ALREADY filed as prior on every call (2026-09-07):
  the old `if (c.origin === 'transfer') continue` made the result depend on whether the award term
  was set before or after the import. Keep it order-independent — `tests/prior-nd.test.ts` pins it.
  Undergraduate wording (DGS 2026-09-07): "Undergraduate credits do not transfer" became "Courses
  taken as an undergraduate student do not transfer, whether or not the course itself is a graduate
  course" (app.ts group heading, external-upload.ts preview hint and empty-preview message), and
  `classify`'s `degreeLevel === 'bachelors'` branch appends `ugNote` — "; taken as an undergraduate
  student — no transfer credit (§5.2)" — to all four of its reasons. Keep the core-knowledge term
  FIRST: `buildExplanation`'s mark regex keys on `^satisfies` / `^may satisfy`, so leading with the
  transfer note would repaint those lines red.
  Pre-approved transfers (DGS 2026-09-07): `buildExplanation` detects an `approvalPending` that
  starts "pre-approved" and leads the line with "pre-approved by the DGS — will count … as transfer
  credit once the Grad Admin has processed it" (the note's repeated opening is stripped; the
  `approvalPending` string itself is unchanged — advisor-summary routes on its "pre-approved"
  prefix); `transferRow` is `in_progress` when every pending transfer is ruled transferable.
  Tests: external-transcript.test.ts (wording describe), transcript.test.ts (labels), term.test.ts,
  grad-admin-request.test.ts (count), external-rules.test.ts (casing).
- **The DGS's answers to the open items** (2026-09-06 evening; DECISIONS rows of that evening):
  the wording review is closed and `docs/WORDING-REVIEW.md` removed — a student-facing string Claude
  drafts is now listed, numbered, in the reply that delivers it (CLAUDE.md says so); the two-year
  "Taken as" rule runs only when the transcript states NO level (`prefillLevelsByTerm` returns
  early when any row has `levelSource: 'transcript'` — the transcript's own markers decide,
  unlabelled rows keep the slot's level); the opening notice keeps asking on every visit (no
  30-day memory — don't add one; a visit is one browser tab on one day since 2026-12-22); the §4.5 examination is "Oral Candidacy Exam (OCE)" in every
  string of our own — `CANDIDACY` group label and row title in phd.ts, its details and the
  along-the-way MSCSE row, the milestones `dateField`, the glossary entry in report.ts, the
  standing-card deadline note in app.ts, the advisor summary's to-dos — while the handbook
  quotes behind the § chips stay verbatim ("The candidacy exam must be taken…"); the id
  `phd.candidacy` and the `candidacy_*` parameter keys are unchanged. Tests pin the strings
  (advisor-summary.test.ts, level-prefill.test.ts).
- **Safari's engine in the e2e run** (2026-09-06 evening, DGS request; the subgrid incident that
  afternoon showed Chromium alone is not enough): `E2E_BROWSER=webkit npm run e2e` (also `npm run
  e2e:webkit`) drives the SAME drivers through Playwright's WebKit build; screenshots in
  `.e2e-out/webkit/` (the Chrome run keeps `.e2e-out/*.png`; each run clears only its own).
  Mechanics: `scripts/e2e/webkit.mjs` wraps a Playwright page in the session shape the drivers
  already use (`send` / `evalJs` / `waitFor` / `shot` / `shotElement` / `setFileInput` / `open` /
  `close`); the drivers' few direct DevTools-Protocol calls are translated in one `switch`
  (`Page.navigate` → `page.goto`; `Emulation.setDeviceMetricsOverride` → `page.setViewportSize` —
  the `mobile` flag has no per-page equivalent in Playwright and the app's breakpoints are
  width-only; `Input.dispatchKeyEvent` → `page.keyboard`); anything else throws, on purpose, so a
  new CDP call in a driver is noticed. What both backends share — `waitFor` and the
  loading-card / opening-notice choreography of `open` — moved out of cdp.mjs into
  `scripts/e2e/session-common.mjs`: change the start-up flow there, once. `playwright-core`
  (Apache-2.0) is a devDependency pinned EXACTLY (each version maps to one WebKit build) and is
  imported lazily, so the Chrome run and CI never load it; the browser itself is not in
  node_modules — a one-time `npx playwright-core install webkit` per Mac puts it in
  `~/Library/Caches/ms-playwright/` (shared by every worktree; after bumping the pin run it again;
  the harness prints that command when the build is missing). Verified 2026-09-06 on the DGS's
  Mac: all four drivers pass on WebKit 26.6 — pdfjs, the OCR leg, file inputs, the modal dialog,
  axe-core, the 390 / 820 px layouts; WebKit and Chrome differ by 1–2 px in row heights and
  column x. Found by the first run: the one-line preview rows (`@container (min-width: …)` in
  style.css) were keyed on a 600 px preview while the decision of 2026-09-06 records 560 px, so an
  1100 px window (preview content box 582 px; 642 px at 1400 px) showed two-line rows in both
  engines — the CSS now says 560 px, and drive-transcript.mjs's `checkCompactPreview` measures
  the Master's-slot combined preview at 1400 and 1100 px (every cell on the row's first line, the
  credits / grade / term / level columns at the same x in every row, nothing past the row or
  scrolling the preview sideways) and crops it to `combined-preview-1400.png` / `-1100.png`
  (`shotElement`: Playwright's element screenshot on WebKit, a page-coordinate `clip` on Chrome).
- **Usability review, Phase 0 — accessibility and phone mechanics** (2026-09-05, DGS-approved from
  the merged review in the project doc; the wording items of Phases 1–2 await his approvals):
  `render()` in app.ts now REMEMBERS FOCUS across the full rebuild (`rememberFocus`/`restoreFocus`:
  the focused control's stable `data-key`, else its index path from the root, plus text selection
  and scroll position; `focusAfterRender` names the control to focus when the current one will not
  exist — after Remove, Add course, a closed preview, a dismissed error; since red-team RT-231 a
  preview that opens takes the focus to its heading, `preview.heading` / `ext.preview.heading`, and
  an external preview's Cancel gives it back to the row's Import, `slotImportKey`) and announces the new
  headline through `srStatus`, a visually-hidden polite live region created ONCE outside the root
  (a region re-created by the rebuild is never announced). Give every control that triggers
  `update()` a `data-key` (naming: `standing.prior`, `course.<index>.remove`, `preview.row.<i>`,
  `ext.row.<i>.credits`, `milestone.<key>`, `attest.<slug>`, `sort.<key>`, `filter.<name>`…); the
  path fallback covers the rest. The opening notice is a native `<dialog class="consent
  consent-overlay">` shown with `showModal()` (Tab contained, page inert; focus starts on the first
  thing still to answer — the acknowledgement, then each unanswered question's first choice, then the
  checked choice or Continue (red-team RT-227); Escape never closes it — the keydown and `cancel` are
  cancelled and a close that slips through re-opens it (DGS 2026-09-23) — only Continue does; focus
  then returns to the page, and for a new record goes to the Notre Dame transcript's Import
  (`showNextStep`, DGS 2026-10-17)); cdp.mjs still clicks
  `.consent-overlay button.btn`. Labels: fieldset+legend for the entry term (program-dependent,
  `enteredProgramLabel()`) and the course
  form's Term (`fieldset()` helper), visible "Course number (e.g. CSE 60641)" / "Title" labels
  instead of placeholders, `aria-pressed` on the program tabs (`role=group`), row-specific
  `aria-label`s in both preview tables ("Credits for CS 25100"), the specialization `<select>` in
  the course table named per course, visually-hidden header text for the checkbox/remove columns.
  Remove is `aria-label="Remove CSE 60641 (Fall 2026)"` with an Undo in the toast
  (`toastWithAction`, 8 s, `.toast.has-action` is clickable) — same for a previous-transcript
  slot's Remove. Errors persist inline (`.import-error`, role=alert, tabindex=-1, focused; Dismiss
  button): `ndImportError` in app.ts, `importError`/`previewError` in external-upload.ts, the
  course form's `.field-error` with `aria-invalid`/`aria-describedby`; parser warnings render as
  `.import-warnings` inside the ND preview; toasts remain for confirmations and "Reading…".
  Landmarks: skip link → `<header class="masthead">` → `<main id="main">` (banners, layout, toast)
  → `<footer>`; the report column is `#report` (tabindex=-1); the contact card is a `section`
  region (an `<aside>` inside the header failed axe's complementary-is-top-level). Citation § chips
  are disclosure buttons (`aria-expanded`/`aria-controls`, named "§4.2 — show the handbook rule…").
  CSS: `--gold-text: #7a6220` for every gold TEXT use (`--gold` stays for rules/borders; #ae9142
  measured 2.9:1 at 12 px), one `:focus-visible` rule for all interactive elements, ≥24 px targets
  (`.cite`, `.btn.tiny`), `.visually-hidden`, `.skip-link`, `dialog.consent::backdrop`; phone
  layout: `.layout > * { min-width: 0 }`, course tables wrapped in `.table-scroll.plain`
  (focusable region — `position: relative` on the wrappers so the absolutely positioned hidden
  header labels are clipped with the table instead of widening the page), `@media (max-width:
  600px)` paddings, N/A rows toned by colour not opacity (the faded pill measured 4.3:1). The
  auto-counted full-time term is text ("✓ Spring 2028 — counted automatically"), not a disabled
  ticked box (drive-transcript.mjs strips the prefix/suffix). Course-rules page: visible labels
  above the filters (`labelled()`), a "Clear filters" button shown only while a filter is active
  (`filtersActive()`), the count line is a persistent `role=status` region (`countLine`),
  spacing-insensitive search (`squash()`), `aria-sort` + descriptive names on the sort buttons
  (focus restored after the table rebuild by `data-key`), `<caption>` (visually hidden),
  `<th scope="row">` for the course id (styled back to a body cell), no DGS notes on the page
  (removed 2026-09-09, DECISIONS row 692 — the course hover card on the card sections replaces them;
  the sheet's `notes` column itself went on 2026-12-08) (the `title` tooltip on rows is gone; the
  overview links keep theirs), the legend now BEFORE the table as a one-line pill key plus a
  `<details>` "How to read the columns", the scroll wrapper focusable (`tabindex=0`, region), a
  `<main>` and a skip link. Guard rails: `scripts/e2e/drive-a11y.mjs` (dialog focus/Tab/Escape,
  focus preserved after a dropdown change and a checkbox click, no horizontal scrolling at 390 px
  on both pages with `phone-app.png`/`phone-courses.png`, axe-core WCAG 2.x A/AA + best-practice
  with ZERO violations on both pages) — `axe-core` is a devDependency for this only (MPL-2.0,
  never shipped); `E2E_ONLY=<substring>` runs one driver. The review's findings, evidence and the
  remaining Phases 1–2 live in the project doc `degree-audit-app-usability-review.md`.
- **External parser: long subject codes** (2026-09-06, DGS bug report — UMass "COMPSCI",
  "STATISTC" rows were skipped). In `src/transcript/external.ts` `LEAD_CODE_RE` takes
  `[A-Z]{2,10}` (was 6), `SUBJECT_RE` `{2,10}` (was 7), the security-mark lookahead `{2,10}`;
  the new `subjectCase(original)` guard requires a subject of 7+ letters to be printed in
  CAPITALS in the original text (shorter ones stay case-insensitive per 2026-09-04), and
  `CODE_STOPWORDS_RE` grew by the transcript words that precede numbers (COURSE, SECTION,
  CHAPTER, LEVEL, STUDENT, RECORD, DEGREE, PROGRAM, COLLEGE, MAJOR, DATE, GRADE, CREDIT, …). The
  unused `CODE_RE` constant is gone. Regression check: the 17 sanitized line dumps in the
  session scratchpad — 16 unchanged, t17 +3 rows (all real 8-letter-subject courses). Test:
  external-transcript.test.ts ("reads subjects of seven letters or more…").
- **Course-rules page count line** prints the view label as written: "View: MSCSE degree credit."
  The labels became short noun phrases on 2026-09-18 (trim review P-7); before that every one
  began "Whether a course …" and the line lowered the first letter to sit inside the sentence,
  which would now print "mSCSE". (The rule it replaced in 2026-09-06 was `.toLowerCase()` on the
  whole label, which printed "m.s. (mscse)".)
- **Batch of 2026-09-06 (afternoon): inactive buttons, locked preview values, compact rows.**
  - `src/ui/dom.ts` `inactiveButton(attrs, reason, explain, …children)` + `PREVIEW_OPEN_NOTE`:
    a button with `aria-disabled="true"`, class `inactive` (styled like `[disabled]`), `title` =
    the reason, and a click that calls `explain(reason)` (the toast) instead of the action. Used
    by app.ts `transcriptUpload()` (ND Import / Import again / Remove) and external-upload.ts
    `slotRow()` (Import / Remove) whenever `blocked` — i.e. `transcriptPreview !== undefined ||
    importsBusy()`. Never use the `disabled` attribute for these: the reason must be hoverable.
  - external-upload.ts preview rows: for `locked` rows (`!p.fromOcr && !r.manual`) credits,
    grade and term render as `<span class="… locked" data-key="ext.row.i.credits|grade|season">`
    ("4 cr", "A", "Fall 2023" — the Year cell is then `cell-empty`), each cell classed
    `locked-cell`; a value the parser did not read keeps its input (the row must be completable) —
    decided by the READING taken at import (`r.read`, with its `seasonUnread` / `gradeFromScale`),
    not by the current value, so what the student fills in stays a control for as long as the
    preview is open; a letter from the DGS's table is locked whenever it was given (red-team
    RT-282, 2026-12-11; e2e fixture `unread-cells-transcript.pdf`).
    Row class `compact` (locked) vs `editable` (OCR / manual). The e2e reads compact rows via
    `tr.compact td.locked-cell`.
  - style.css inside the `@container (max-width: 860px)` block: `tr.compact` — no `::before`
    labels on the course/title cells, `.cell-title` flex 1, the meta cells `inline-flex` with a
    "·" `::after` on `.locked-cell`, `.cell-empty` hidden, the level cell keeps its small label
    (the two-line phone form). A second block, `@container (min-width: 560px) and (max-width:
    860px)` (600 px until the Safari-engine run that evening found 1100 px windows on two
    lines — the WebKit bullet at the top of this list), makes it ONE line: `tr.compact` becomes `flex-wrap: nowrap`, the course cell gets
    `min-width: 96px`, the credits / grade / term cells `min-width` 30 / 22 / 82 px (typical
    values fit, so columns line up across rows), the title `flex: 1 1 0` and wraps inside its
    cell; separators and the level label are dropped there (the level `<select>` carries a
    `title`). DO NOT use grid + subgrid for this: a first version did (`table:has(tr.compact)`
    as a 7-column grid, rows as subgrids) and Safari rendered it with overlapping cells and the
    row overflowing the card (DGS screenshots 2026-09-06); Chrome was fine, which is why the
    container's screenshots did not catch it — Safari could not be run in the Cowork container;
    since that evening `E2E_BROWSER=webkit npm run e2e` drives Safari's engine on the DGS's Mac
    (the WebKit bullet at the top of this list), so layout changes are checked there before he
    looks. The visible `.blocked-tag` was
    removed the same day (DGS); the blocked row's cue is the greyed text and disabled box, its
    reason the row `title` + `aria-describedby`.
- **Batch of 2026-09-06 (night): load time, preview layout, blocked rows, transfer candidates, ND
  Remove.** Mechanics:
  - `src/data/load.ts` `loadLiveRules`: ALL tabs at once (a worker queue with `FETCH_CONCURRENCY =
    4` — the constant stays so a future DGS can throttle without touching the logic), each tab via
    `fetchCsv` = up to three HEDGED attempts (`fetchCsvOnce`): one request, joined after
    `HEDGE_AFTER_MS = 2000` without an answer (or at once when the first fails in a retryable
    way) by a second request for the same tab; the first answer wins and the loser is aborted;
    the attempt is abandoned at `ATTEMPT_TIMEOUTS_MS = [6000, 10000, 14000]` and a fresh one made
    after a short pause. `worthRetrying(e)` = timeout / unreachable / HTTP 5xx (never 4xx or an
    unpublished sheet — those end the attempt at once). Why: Google's publish-to-web CSV endpoint
    stalls ~17% of requests outright — hang until aborted — at the SAME rate at any concurrency
    (measured from the DGS's Mac 2026-09-06, 144 requests: 8/48 four-at-once, 9/48 two-at-a-time,
    8/48 one-after-another; no 429s); a single 15 s request per tab therefore failed whenever
    any one stalled — both the original `Promise.all` and the sequential version shipped earlier
    that day. With four requests at ~17% each, over half of page loads see a stall, which is why
    the hedge (2 s) matters more than the retry (6 s+). Progress event `{ step: 'retry', tab,
    attempt, of, hedged }` → the card's "Google is slow; asking again" (hedge) / "still nothing;
    asking again (attempt 2 of 3)" (fresh attempt); `BUDGET_S` (`src/ui/loading-card.ts`) is the
    card's stated upper bound. `RulesLoadError` uses plain fields (node's type-stripping runner rejects
    parameter properties) and carries `status`; the JSON imports carry `with { type: 'json' }`
    so `tests/load-retry.test.ts` can import load.ts and stub `fetch` (the stub honours the abort
    signal). No single-download alternative exists (whole-doc HTML = script shell, xlsx = 400,
    gviz = CORS). Measuring from the Cowork browser pane: it is a HIDDEN tab, so timers
    (`AbortSignal.timeout`, setTimeout) fire late — measure with AbortControllers swept from a
    later call, not with timeouts (the 2026-09-06 numbers were taken that way).
  - `src/style.css`: `.transcript-preview { container-type: inline-size }` and
    `@container (max-width: 860px)` turn `table.courses.stack.edit` into per-course mini-forms
    (line 1: tick + `.cell-course` (flex 0 1 150px) + `.cell-title` (flex 1 1 220px); the
    `tr::before` break at order 2; `.cell-meta` at order 3 with `data-label` ::before labels).
    Every layout of the app page is under 860 px, so the table form only appears when the app is
    embedded in a wider column. The phone `@media (max-width: 600px)` block still styles the
    non-edit coursework tables.
  - `src/ui/external-upload.ts`: `isRelevantRow(university, rules, r)` (graduate, or core title,
    or DGS rule, or ND Courses-tab core area) decides `blocked` per row → `r.include = false`,
    checkbox `disabled` + `aria-describedby` + `title=BLOCKED_ROW_NOTE`, `tr.blocked-row` with the
    same `title`, a visible `.blocked-tag` ("not selectable — hover for why") in the title cell;
    the "Taken as" change handler sets `levelSource = 'student'` (it was `slot`, so the note
    called a hand-set row the slot's — red-team RT-126), ticks a row that became relevant,
    and re-renders; `selectAll` skips blocked rows.
    A typed or OCR row is judged again IN PLACE as its id or title changes (`rejudge` in
    `previewRow`: box, row class, hover text and note — no re-render, so Tab moves on), a row
    typed by hand is never tucked behind "Show the N courses that were left out" (`leftOutRow` —
    the toggle and the "(N other courses were read and left out)" hint count rows READ), and Add
    unticks any blocked row first (red-team RT-109, 2026-12-11).
  - `src/engine/allocate.ts` `take()`: `transferCandidate` = caps include 'transfer' AND tier
    provisional AND origin transfer AND `external?.transferable !== 'yes'` (a string union since
    2026-09-08 — `!== true` would now be ALWAYS true) → `buildExplanation`'s
    candidate branch ("pending DGS review — candidate for transfer credit (§5.2); would count
    toward … if the DGS approves it" / partial / "counts only if the DGS picks it — the candidates
    together exceed the N-credit transfer cap"), mark `pending` even over the cap. Allocation math
    is untouched — only the words changed. app.ts `coursesCard`: `hasTransferCandidate(entries)`
    (looks for that phrase in the group's course lines) gates the group hint, `transferCapLimit()`
    reads the same parameter keys as audit.ts capSpecs for the "at most N credits" figure.
  - `CourseEntry.fromNdTranscript?: true` (types.ts) is set on every row the ND preview's Add
    pushes (app.ts) and validated as a hint in state.ts (malformed → dropped). app.ts
    `transcriptUpload()` renders "N courses from your transcript [Remove] · [Import again]" when
    any row carries it: Remove (`data-key import.nd.remove`) filters those rows out, clears
    `gpa`+`gpaSource` when `gpaSource` is set, resets an inferred `priorMs` when no graduate prior
    transcript remains, and offers Undo via `toastWithAction` (restores rows, GPA, priorMs). The
    entry term is left alone. e2e step 9 in drive-transcript.mjs; unit test in prior-nd.test.ts.
    Import again (applyNdPreview: `takeNdImport`, then add) carries the student's answers —
    `dgsApproved`, `dgsHoldApproved`, `sharedWithOtherDegree`, `assignedGroup`, `countedToward` —
    onto the new row for the same course and term (nd-upload.ts `carryStudentAnswers`, red-team
    RT-284). It runs AFTER `reclassifyNotreDameCourses`, so it never matches on origin (a pre-entry
    row is `transfer` by then); a new answer field a student sets on an imported row belongs in
    its `STUDENT_ANSWERS` list.
- **Batch of 2026-09-06 (evening): transcript preview, per-course marks, review request, advisor
  summary v3.** Mechanics, file by file:
  - `src/transcript/level-prefill.ts` (new, DOM-free): `prefillLevelsByTerm(rows, slot)` — the
    two-year rule for combined BS+MS transcripts (Master's row only, rows spanning > 2 years, NO row labelled by the transcript —
    since the DGS's answer that evening a transcript that states any level decides by itself — rows
    with `levelSource: 'slot'` and a year; returns `{ graduateFrom, latest }` only when it changed
    a row). Called from both import paths in external-upload.ts; `PreviewRow.levelSource`
    (`transcript` | `term` | `slot`; later `award` and `student`) and `PreviewRow.manual` (typed rows) are new;
    `ExternalPreview.termPrefill` / `universityFromTranscript` drive the texts. `levelNote(p)`
    writes the "How “Taken as” was filled in" sentence (transcript markers / two-year rule with the
    window / slot); `mixedLevels` is now also true when the rule produced both levels.
    Locked fields: the university `<input readonly class="locked">` when
    `universityFromTranscript && !fromOcr`; course id/title as `<span class="course-id|course-title
    locked">` when `!fromOcr && !r.manual` (the e2e reads `.cell-course input` OR
    `.cell-course .course-id`). Tests: level-prefill.test.ts.
    Since red-team RT-289 (2026-12-11), `relevelGuessedByAward` in `previewFromParsed` re-levels the
    `term` rows by a bachelor's award term the student set by hand under Your standing
    (`bachelorsSource === 'student'`), as the preview's own box does — the rule guesses only when
    no term is known; the Add toast names it only for an added row still at `levelSource: 'term'`.
  - **Taken as and the answers (DGS 2026-12-27).** `previewFromParsed` calls `fillTakenAs(rows, slot,
    parsed, answers, awardSetByHand, numbers)` (src/ui/taken-as.ts, DOM-free), which uses the two-year rule
    only until the answers say whether one university gave both degrees. `noCombinedRecord(background ??
    backgroundDraft)` is true when the two degrees are at different universities or no graduate degree is
    at another university; false for a 4+1 (`isFourPlusOne`, background.ts; the next item), for an MSCSE
    student with a degree elsewhere at a university not asked about, and until the answers say. Notre Dame's
    own transcript is never touched.
    - True, in the Undergraduate row: every row undergraduate, `levelSource: 'slot'`, `registeredLevel`
      dropped (the check against the printed totals reads it), never `mixedLevels`; `takenAsByAnswer`
      when the reading was otherwise; `awardNotUsed` instead of `bachelorsConferredOn` when a course is
      dated after it.
    - True, in the Master's and Ph.D. rows: the transcript's own levels stay. `maybeUndergraduate` when it
      names a bachelor's over more than two years or holds undergraduate rows, with no graduate degree
      conferred on it and no undergraduate transcript on file. `awardDecides` when the student set the
      award term by hand and courses are dated up to it: `relevelByAward` then fills the rows, so emptying
      the box goes back to the row's own level and never to the rule's guess (RT-289 is the same for a
      combined record, where the guess stands).
    - On Add, an award the record holds from the very date now ruled out gives way to
      `bachelorsEstimate` (external-rows.ts).
    - A new answer that says where a degree was taken belongs in `noCombinedRecord`. Tests:
      taken-as-answers.test.ts; `checkAnswersDecideTakenAs` in drive-transcript.mjs. The drivers' shared
      session answers a fresh record's questions with two universities (session-common.mjs), so a check
      about a 4+1 must seed its own answers.
  - **Taken as on the one transcript of a 4+1 or 5+1 (DGS 2026-12-27).** src/ui/four-plus-one.ts, DOM-free,
    called by `fillTakenAs` when the student answered that one university gave both degrees and the
    transcript covers both (`coversBothDegrees`; the MSCSE page does not ask, so there the years, both
    degrees named or both levels printed say so). `studyYears` numbers the academic years with a course in
    them: a leave is not counted, a summer before the first semester belongs to year 1, and studies begun
    in a spring go by the calendar. `fillByYears`: years 1 to 4 are undergraduate (`levelSource: 'years'`),
    also where the transcript registers the course as a graduate one; later ones go by the row's own UG/GR
    (`levelPrinted`, which the reader sets for a cell, a block or a term's suffix, not for a date, a totals
    line or a numbered level), then by `levelByNumber` of the Universities tab's `course_numbers`
    (src/data/course-numbers.ts); with neither, the row is `levelOpen`: the menu reads “choose…”, `level`
    only holds its place, and `readyToAdd` and `missingOf` wait for it.
    - `ExternalPreview.byYears` marks such a preview. `refillTakenAs` (external-upload.ts) fills it in again
      when something it goes by changes: the university's name, a row's id or semester, the award box. Add
      a new input of that kind there. Rows the student set (`levelSource: 'student'`) are never touched.
    - An award term set by hand ends the undergraduate years early, for a bachelor's finished in three. A
      date read from the transcript never does; inside the first four years it is not used at all
      (`awardNotUsed`).
    - The engine is not part of this, but it meets the same student: a course dated in or before the
      bachelor's award is refused (2026-09-06), and where both degrees were awarded together that was the
      whole master's. Since 2026-12-27 each waits for the DGS instead (`combinedDegreesTogether`,
      `degreesTogether` on the classified course; src/engine/allocate.ts): a combined program by the
      answers (`combinedProgramElsewhere`, which `isFourPlusOne` calls), finished, and no graduate course
      of that university after the award. It is one of the record's holds (`heldByFacts`), so the tick on
      the course releases it. The page's sentences that state the award as the line have the exception
      beside them for such a student (`TOGETHER_EXCEPTION`, src/ui/background.ts).
    - Tests: four-plus-one.test.ts, course-numbers.test.ts; `checkFourPlusOne` in drive-transcript.mjs, which
      serves a Universities tab of its own.
  - **Taken as on one transcript for two separate programs (DGS 2026-12-27).** A master's begun after the
    bachelor's was finished has no course before the award, so the award's semester parts them:
    `fillByAward` (src/ui/taken-as.ts), called by `fillTakenAs` for the Master's row when the answers say
    `combinedProgram: false` and the transcript covers both degrees (`coversBothDegrees`). The award is the
    one the student set by hand, else the transcript's date if it can be one (`endsFirstProgram`: courses
    follow it, none of them printed as undergraduate, and four study years lead up to it or every later
    course is printed as graduate). With no award, a course goes by its own printed UG/GR and otherwise
    waits (`levelOpen`).
    - `ExternalPreview.byAward` marks such a preview; `refillTakenAs` fills it in again as the 4+1's.
      `waitsForAward` makes the Add button and the note ask for the award's semester instead of a choice in
      every row, and leaves the rows unmarked: the box above them is what is missing.
    - With a transcript for each degree, or in the Undergraduate row, `noCombinedRecord` and the row itself
      decide, as for two universities.
    - Tests: separate-programs.test.ts; `checkSeparatePrograms` in drive-transcript.mjs.
  - `src/engine/allocate.ts`: `CourseMark = 'counts' | 'pending' | 'excluded'` on
    `CourseAllocation` and `CourseLine` (types.ts, audit.ts). `buildExplanation` returns
    `{ explanation, mark }`: lead by tier — "pending DGS review — would count …once approved" /
    "in progress — will count … when passed" (audit.ts words it "registered for Spring 2027 — …" while
    that semester has not begun) / "counts …"; an all-excluded row gets no approval
    suffix; undergraduate `ineligibleReason`s are the three §4.4.1 sentences (satisfies / may
    satisfy / not relevant), and `coreNote` on graduate transfer lines now also carries a
    DGS-confirmed core area (`external.satisfiesCoreArea`). The mark for a counted=0 row follows
    the reason prefix (`^satisfies` → counts, `^may satisfy` → pending, else excluded).
  - `src/ui/marks.ts` (new): `statusMark(mark)` = ✓ / ● / ✕ span with a visually-hidden word;
    CSS `.mark-counts/-pending/-excluded` (--ok / --warn / --bad). app.ts `courseTable` prepends it
    to `.cell-note` and strikes through on `mark === 'excluded'` (was a text regex).
    `verdictsBlock` ("What the DGS's rules say") is gone from external-upload.ts, with its CSS.
  - `src/transcript/external.ts` `buildReviewRequest`: greeting "Dear DGS,"; `detailGroups` are
    `{ heading, rows }` with `detailHeaders` — HTML `<table>` per group, text rows joined with
    " | " under a header line. app.ts review card: DGS mailto only; toasts say "email it to the
    DGS". e2e drive-transcript.mjs asserts the card no longer says "Grad Admin".
  - `src/ui/advisor-summary.ts` v3: sections = `report.requirements` grouped by `r.group` in
    first-seen order minus informational / not_applicable / the "Approvals" group; `STATUS_TAG`
    (word + colour) per status; HTML tables Status · Requirement · § · Why (· Deadline); text
    rows `  [TAG] title (§) — why. Deadline.`; `actionItems(report)` → `{ student, advisor, dgs }`
    keyed on REQUIREMENT_IDS with regexes over the detail text (`textOf` joins detailParts):
    remaining credits/semesters from "X of Y", the seminar's "CSE 63802: not yet", the
    categories' "below the B floor: …", the approvals row's `{lead, items}` ("COURSE (reason)" →
    advisor if the reason names the advisor, DGS if it names the DGS/review; the student sends the
    request), plan-of-study statement → advisor, missing parameter → DGS; dissertation items only
    when `phd.candidacy` is met. New engine detail phrasings need matching rules here — the
    tests in advisor-summary.test.ts pin every rule.
- **Advisor summary redesigned for busy advisors** (2026-09-06, DGS: "they include too much
  information … make them more legible to busy advisors who will just wonder what requirements
  are not met and why, and until when the requirements must be met"). `advisorSummary()` moved
  out of report.ts into its own DOM-free module `src/ui/advisor-summary.ts` (app.ts and the test
  import it from there). Shape — inverted pyramid: subject line "Degree self-check — Ph.D.,
  entered Fall 2026 — 6 requirements not yet met, 1 deadline passed"; one standing paragraph
  (date in words via `formatYmdLong`, program, entry term, prior study, GPA, then the counts as
  the page headline counts them — informational and does-not-apply rows outside); NOT YET MET as
  a numbered list (name red-bold/`**…**` per 2026-09-04, §, why, deadline — overdue first, then
  nearest deadline, then handbook order); CONDITIONALLY MET (or the row's `statusLabel` upper-cased,
  e.g. ELIGIBILITY AT RISK — trim review 2026-09-18, P-59); CANNOT EVALUATE (only when any); IN
  PROGRESS (first statement of the detail only, deadline if any); "Met:" names on one line;
  does-not-apply rows, the course list, the separate DEADLINES block, the per-line
  "(approximate)" and the PDF/coverage caveats are GONE (one deadline footnote + alpha notice +
  handbook edition remain). Deadlines read "Due by the end of Spring 2028" / "Deadline passed
  (was due during Spring 2028)" — semesters (2026-09-05), the passed one red bold in HTML.
  `whyFor(r, firstStatementOnly)` re-voices the engine's student-facing detail for the email:
  statements from `detailParts` (or `detail` split at sentence ends, sparing M.S./Ph.D./e.g.)
  minus page instructions (checkbox/attestation/tick/course rules page/self-check page), minus
  "Talk to…"/"Ask the DGS…", minus "Overdue —" when the row's deadline is overdue; `REWRITES`
  restate two page instructions as facts (plan-of-study attestation, "Enter your cumulative
  GPA"); you/your → I/my (the student writes). An unmet row left with nothing says "Not yet."
  When an engine detail gains a new "do this on the page" sentence, add it to the drop regex or
  `REWRITES`. Example Ph.D. record: 766 → ~430 words, HTML 7.5 → 4 KB. Tests:
  `tests/advisor-summary.test.ts` (16 — structure, ordering, both flavors, `whyFor`).
- **"Grad Admin"** (2026-09-06, DGS): the Graduate Program Administrator is "Grad Admin" everywhere
  after the contact card's "Graduate Program Administrator (Grad Admin)" — `GRAD_ADMIN` in
  contacts.ts is found by `role.startsWith('Graduate Program Administrator')`; the email greeting
  is "Dear DGS and Grad Admin,"; the engine's detail strings say "Grad Admin" (the old "Graduate
  Program Coordinator" wording is gone). Never reintroduce "Coordinator".
- **Usability review Phases 1–2** (2026-09-05, DGS asked for all remaining items; the WORDING is
  Claude's draft, listed in the DECISIONS row of the same date for the DGS to edit — change the
  strings in `src/ui/handbook.ts` (`BETA_NOTICE` and its neighbours; `ALPHA_LINE` went with the two-strip notice, 2026-09-19), app.ts (card intros, hints,
  footer), external-upload.ts (combined callout), report.ts (`STATUS_LABEL`, headline, glossary
  entries) and re-run `npm run e2e`). Mechanics worth knowing: `noticeStrip(program)` (src/ui/page-frame.ts since 2026-10-22, app.ts before) replaced
  `betaNotice()` + `privacyNotice()` — one `.banner.beta.notice-strip` with two one-line
  paragraphs and a `<details class="notice-details">` holding the full DGS paragraphs (the footer
  still uses the full constants; the advisor summary dropped them on 2026-09-06). `radios(keyPrefix, options, current,
  onPick)` builds a radio group with per-option `data-key`s (`standing.prior.<value>`,
  `standing.msOption.<value>`) — drive-a11y.mjs's focus check presses ArrowDown on
  `standing.prior.none`. Both previews re-render on every checkbox tick so the Add button's count
  ("Add 4 selected courses" / "Add 3 checked courses") follows; e2e matches those labels by
  regex. `report.ts`: `attentionList()` (rows with status unmet / needs_dgs_review /
  cannot_evaluate, each `#req-<id>` anchor — cards carry `id="req-…"`), `glossary(program)`
  (a `<details class="glossary">` with a `<dl>`; entries paraphrase the handbook sentences the
  engine quotes — keep them in step), `courseListLink(r)` (core rows →
  `courses.html?core=<code>&view=phd`, the categories row → `?view=phd`, the
  regular-course rows → `?program=…&type=regular&view=…`; it closes the card's “Why?” when it has one, else
  “Relevant Policies”, 2026-12-24), the headline maths (`open =
  remaining − inProgress`, needs-review count appended), meters past target ("12 (9 needed) ✓",
  `.bar i.done`), deadline chips `.chip.deadline.d-<state>` (no lead word since P-50). The dial SVG
  is `aria-hidden`. `diagnosticsCard(issues)` (page-frame.ts) renders only when an ERROR exists. `.print-header` is a
  print-only first line in `<main>`. courses-page.ts: `filtersFromUrl()` /
  `filtersToUrl()` (query parameters q, program, core, category, type, retired, confirmed, sort,
  desc, and the page's `view`; unknown values ignored; `history.replaceState` after every `refreshTable()`).
  `view` is no filter since 2026-12-29: see “One degree at a time” under “The three pages of course rules”.
  `docs/USER-TESTING.md` is the student-testing protocol (item 32).
- **Phone and tablet layouts, both pages** (2026-09-05, DGS request; review items 2, 13, 30).
  **One width question per breakpoint (red-team RT-232, 2026-12-11):** the wide side of every
  breakpoint is written `not all and (max-width: N)` — in CSS (nested in `@media screen` where the
  rule is screen-only) and in `matchMedia` — never `(min-width: N+1)`: zoom and display scaling
  give fractional widths between N and N+1, where neither half held (both course-rules schedule
  folds shut, their only control hidden). No range syntax: Safari 14 cannot read it.
  tests/breakpoint-gaps.test.ts fails on a `min-width` one pixel above a `max-width`.
  Breakpoints: two columns down to 901 px (the report column `minmax(340px, 400px)` on tablets
  in landscape); one column at ≤900 px, where app.ts renders `renderSummary(report)` (dial +
  meters + "See the full report ↓", `section.summary-mobile`) ABOVE the inputs and a
  `nav.sticky-score` bar (score line + "Inputs ↑ / Report ↓" links, `#inputs`/`#report`
  targets; `html { scroll-padding-bottom }` keeps focused controls above it, the toast moves up)
  — both hidden on wide screens by CSS, as is the report's "↑ Back to your inputs" link
  (`.jump-link.back-link`). Phones (≤600 px): `table.courses.stack` rows become flex cards —
  cells carry `class` (`cell-check`, `cell-course`, `cell-meta` + `data-label`, `cell-note`,
  `cell-remove`, `cell-title`) and CSS `order`s them (course + Remove on line 1, a `tr::before`
  break, then Term/Credits/Grade with `::before` labels, then the note); the editable external
  preview (`table.courses.stack.edit`) becomes one mini form per course with labels above the
  inputs; the header row is visually hidden (still read by screen readers); the " — " between a
  transcript label and its button is a `span.slot-sep` hidden on phones; tabs and the
  example/clear buttons go full width; every control is 16 px so iOS Safari does not zoom on
  focus; `.btn` ≥40 px. courses.html at ≤860 px (phones + tablets in portrait): the 980 px table
  becomes cards — `thead` visually hidden, `tbody tr` blocks, `th.course-id` the card title,
  `td[data-label]::before` labels —
  and, since the sortable headers are hidden, a "Sort by" select + "Descending" checkbox
  (`.filter.mobile-only`, `filter.sort`/`filter.desc` keys) appears in the filter bar (hidden on
  wide screens: `.filters .filter.mobile-only { display: none }` — mind the specificity).
  drive-a11y.mjs checks all of it: pieces hidden at 1400 and shown at 390, stacked rows, cards,
  the Sort control sorting, and no sideways scrolling at 390 AND 820 px on both pages
  (`phone-*.png`, `tablet-*.png`). Scratch full-page shots: `scratchpad/ux/shots.mjs` (session only).
- **Combined Notre Dame transcript GPA** (2026-09-05, student bug report — his undergraduate GPA
  3.68 was imported): `parseTranscript` files every cumulative figure under the LEVEL of its totals
  block (`totalsLevel` from "Term Totals (Graduate)" / "Transcript Totals - (Undergraduate)", else
  the record's `sectionLevel`; per-term "Cumulative" rows count too) in `cumulativeGpaByLevel`;
  `cumulativeGpa` is the graduate level's figure when levels are labelled (never the undergraduate
  one — undefined if only that exists), else the last figure read. Banner 9 "All Levels" prints
  the levels alphabetically (Graduate BEFORE Undergraduate), which is how "the last Overall row"
  became the undergraduate GPA. The ND preview (app.ts) offers the transcript's graduate figure;
  when graded GRADUATE rows precede the entry term (an earlier graduate program at Notre Dame —
  the student's Theology M.A. case) it also computes `gpaOfProgramCourses()` (credit-weighted
  letter grades from the entry term on, `GRADE_POINTS`) and shows a radio choice, transcript's
  figure by default (DECISIONS 2026-09-05); the choice is kept as `student.gpaSource` (display
  only; cleared when the GPA is typed; validated leniently in state.ts) and explained under the
  GPA field (`.gpa-note`). Tests: "cumulative GPA per level" in tests/transcript.test.ts.
- **Tests run on `node --test`, not vitest.** The repo once lived under a folder named
  `FY26-27 (DGS: Taeho Jung)`; the colon corrupted npm's PATH and broke vite-node's module
  URLs. The folder was renamed, but the dependency-free runner was kept. Node ≥ 24 runs the
  `.ts` files directly — hence the explicit `.ts` extensions on all relative imports
  (`allowImportingTsExtensions`). Vite still does dev/build.
- **`data/snapshot.json` stores raw CSV text**, not parsed JSON: one parse/validate path for
  live and fallback data, and each sync commit diff reads as "what the DGS changed". Since
  2026-09-01 the sync (every 6 hours) leaves the file untouched while the content is unchanged
  — that is what makes `syncedAt` mean "when the current rules were first seen" (next bullet
  but one) — and commits + `gh workflow run deploy.yml` only on a real change (a `GITHUB_TOKEN`
  push never triggers `on: push`; `workflow_dispatch` is GitHub's documented exception). That
  last step is `scripts/sync-commit.sh` since 2026-12-11 (red-team RT-274/RT-081, tested by
  `tests/sync-commit.test.ts` on throwaway repositories with a stub `gh`): a push refused because
  `main` moved after checkout dispatches a fresh `sync-sheet` run and exits 0 (one refused while
  `main` did NOT move exits 1, so it cannot loop); an unchanged snapshot re-dispatches the deploy
  when `scripts/deployed-meta-check.ts` finds the site's `data/snapshot-meta.json` `syncedAt`
  differs (exit 1; 404 counts as different, anything unreadable is exit 2 = do nothing).
- **Status algebra** (`src/engine/status.ts`): every credit has a certainty tier —
  `definite` (passed + sheet says yes/attested) > `in_progress` (IP) > `provisional`
  (dgs_approval / unknown / non-CSE / transfer). A threshold row's status is the certainty of
  the worst credit actually needed; missing parameter ⇒ `cannot_evaluate` via typed accessors
  returning `undefined` (never a guessed default — a blank cell is NOT zero).
- **Cap allocator** (`src/engine/allocate.ts`) works at CREDIT granularity and is
  order-independent (the prototype's worst bug was entry-order-dependent verdicts — pinned by
  a permutation test). Greedy fill is provably optimal while every course touches ≤ 1 cap
  (true since the DGS ruled non-CSE 4xxxx counts nothing); a tiny exact search handles any
  future multi-cap case.
- **§4.4.2 distinct groups** use Kuhn's bipartite matching (`matching.ts`) so a course listed under
  every group (Research Methods) lands on the group the student is missing; a student's pinned
  choice is honored and a suggestion is emitted if suboptimal.
- **`rules_effective_term` resolution**: newest Courses row not after the COURSE'S term; if every
  row is later (all 371 live rows say Fall 2026), the OLDEST row applies retroactively —
  without that fallback every pre-2026 course would resolve to nothing.
- **Reserved `category_group` code**: `ineligible` (`RESERVED_GROUP_CODES` in
  `src/data/types.ts`) is valid on Courses rows but never a matchable group (`any` was retired
  2026-09-18 — a course in every group names all five). The DGS marks all
  40000-level courses `ineligible`. If you see a sixth "group" appear in matching, this broke.
- **Retakes** (§4.4.2): only ND rows dedupe (foreign transfer ids can collide); the counted
  attempt is the last PASSING final, else a live IP retake, else the last failed one (which
  earns nothing — F/U earn zero credit by DGS decision). `pickAttempt(attempts, earns)` decides;
  `countedOf` is the attempt counted, which every superseded line names. Once all rows are
  classified, `settleRetakes()` takes a second look (2026-11-01): a counted attempt its own line
  refuses (pool `none`, not "not counted yet") is re-picked as earning nothing, and on the Ph.D. a
  live Notre Dame retake beside a counted attempt the nine cannot count (not `origin: 'nd'`, not
  `ndMastersCredit`) stays superseded but carries `nineMeanwhile` — its live classification, which
  the Notre Dame-only pass counts in place of that attempt (question 14: (b)). Rows that list a
  course read `countsHere()` in context.ts, which lets such a retake through for the nine only.
  The transferred attempt beside a live Notre Dame retake carries `retakeHold` (classifyTransfer,
  either program; DGS 2026-11-03, question 14's reading (3)): it counts, its credit transfer request
  waits — transfer.ts lists it apart and grad-admin-request.ts `processingItems` leaves it out.
- **Transcript upload** (`src/transcript/`): pdfjs-dist is one of the two lazily-loaded runtime
  dependencies (the other is tesseract.js, the opt-in OCR), loaded as its own chunk (pdf-*.js, 416 KB / 126 KB gz, plus the 1.4 MB worker) so the main bundle does not carry it. Measured 2026-10-22 with `npm run bundle-report` (blue-team review 2026-10-17, W5 — the "~170 KB" this line claimed dated from the first weeks): before batch A the self-check's first load was 925 KB raw / 265 KB gz (index 663 KB + shared chunk 219 KB + CSS 66 KB) and the course-rules page's 309 KB / 75 KB gz; after W1–W3 the self-check loads 709 KB / 212 KB gz (index 584 KB; shared chunk 76 KB) and the course-rules page 171 KB / 50 KB gz, with the previous-university parser (external-*.js, 77 KB / 29 KB gz), the saved rules copy (data/snapshot.json, 97 KB) and the handbook's text (handbook-text.json, 51 KB) fetched only when used. On 2026-12-24: pdf-*.js 385 KB / 118 KB gz, external-*.js 134 / 49; first loads: self-check 696 KB / 212 KB gz, courses.html 186 / 61, the other two course pages 165 / 55. The parser handles Banner 8
  ("INSTITUTION CREDIT") and Banner 9 ("Institutional Credit") wording, ND's official-PDF
  layout (credits BEFORE grade: `BIOS 60574 Title 3.000 B+ 9.999`), Banner term codes
  (YYYY00=Summer, YYYY10=Fall, YYYY20=Spring of YYYY+1), and ND markers that may exist only
  in the browser print footer (an nd.edu URL). Image-only screenshot PDFs (students are
  literally instructed to screenshot by some ND offices) get a "print to PDF instead"
  message, NOT the not-ND rejection. **Never built against a real ND transcript** — parsed
  courses always preview for student confirmation, so format drift degrades safely; with a
  real sample, tighten `parse.ts` + its tests.
- **UI safety**: all user text renders via `textContent` (the old prototype had an innerHTML
  XSS); imports are deep-validated and a failed render never persists (no localStorage brick) —
  since 2026-12-10 for every edit too (red-team RT-156): `update()` keeps `undrawn` (the record as
  last drawn), `draw()` renders, then `persist()`s; a throw puts the record and `lastEntry` back,
  draws them and toasts W-CL748. `render()` never runs inside itself (RT-133: `rendering` /
  `renderAgain`, a nested change mutates and asks for one more pass). A typed box committed as
  focus leaves it (`committedOnTheWayOut`: a trusted change whose target is no longer focused) is
  drawn in the next task, held while a pointer is down (RT-136); a date box (`dateBox`) defers a
  typed change until the box is left or Enter (RT-130/131) — Chrome fires the change while the
  caret moves between the box's parts with NO focused element (`document.activeElement` is
  <body>), so the box tracks its own focus/blur; Safari's engine fires change only on leaving.
  A list chosen from by keys (`chosenByKeys`) waits the same way, for a pause of 0.9 s at most: a closed
  `<select>` fires change at each letter, and drawn at the first one the page lost the browser's memory of
  the letters with the old element — “B-” was saved as B+ (review 2026-12-22, `checkGradeInTable`). A
  scripted change is drawn at once, so only real keys (`Input.dispatchKeyEvent`) test it.
  A step check that fires before its change is drawn is parked (`parkedCheck`) and run by `draw()`.
  Two tabs on one record (RT-158): the page keeps what it last read or wrote under the record's
  two keys (`knownRecord`, `knownSimulation`); every write asks `mayWrite()` first — `persist()`,
  and the four direct writes (enter/exit/restart simulation, Reset) through `refusedAsStale()`,
  each followed by `rememberStored()` — and a key that holds anything else puts the page out of
  date (`staleTab`): it saves nothing more, `update()` refuses with W-CL752, and the next render
  draws the `.stale-banner` (W-CL750/751, Reload) first in the root with every other child
  `inert`. Told by the `storage` event (fired only in OTHER pages) and checked again on
  `pageshow` from the back/forward cache and on `visibilitychange`. The e2e's same-tab storage
  writes are always followed by a reload, which reads them afresh — keep it so: a page that finds
  its keys changed under it treats that as another tab.
  "today" is computed in LOCAL time (UTC audited evening users as tomorrow).
- **Beta disclaimer + handbook link** (2026-09-01, DGS decision): `src/ui/handbook.ts` holds
  the edition, the official PDF URL, `handbookLink()` and the `BETA_NOTICE` wording; rendered as
  the `.banner.beta` under the masthead, the `.legal-beta` footer paragraph, and two lines in
  the copied summary. Remove the banner (not the footer) when the DGS declares the app out of beta (renamed from alpha: DGS, 2026-09-03).
- **The software's name** (DGS 2026-12-26). `TOOL_NAME` (src/ui/brand.ts), “Graduate Degree Simulation”, is
  the page's heading. `SOFTWARE_NAME`, the same with “CSE” before it, is for wherever nothing around it says
  whose it is: LICENSE.md, the README, package.json, the browser tab, the pages at the old address, the
  emails (“… from the CSE Graduate Degree Simulation tool”), the tab of Print's file. In running text it is
  “the degree simulation tool”. “Self-check” is the word for the check, not for the tool, and stays in the
  subjects of the requests and of the advisor's summary, where “simulation” would read as one that is not
  real (the app has a simulation mode). tests/one-name.test.ts refuses the old names, even split over two
  lines; every place outside this repository is listed in MAINTENANCE.md, Repo peculiarities.
- **Contacts, feedback address, license line, "untested upload" note** (2026-09-01, DGS
  decision): `src/ui/contacts.ts` holds the DGS / Assistant DGS / Graduate Program Administrator
  entries, the repo + LICENSE URLs, `reportToDgs()` and `contactCard()`; rendered as the
  "Who to contact" card at the top right of the band on BOTH pages (`.masthead-body` is a
  two-column grid: text | contacts; the tools bar is below; single column under 900px), the footer
  "License" line, the feedback sentence in the beta banner + footer, and the `.untested-note`
  under the transcript-upload button. The beta banner also states in bold that every verdict is
  computed from the published course rules (linking to `courses.html`). Update `contacts.ts` at every DGS handoff;
  the untested note was RETIRED 2026-09-03 (the import buttons carried "(alpha)" from 2026-09-04 to 2026-09-12, when the red-team review found five repeats of one fact; the opening dialog, the banner and the footer say it now — and the
  page-level privacy banner sits right under the beta notice); real-ND-transcript testing is
  still worth doing (by a human, locally — FERPA: a student's transcript goes into no AI tool that is not FERPA-approved;
  Claude on Notre Dame's enterprise plan is, since 2026-12-04, and Codex on the DGS's Mac, since 2026-12-28;
  the DGS's personal and team plans are not).
- **Public course-rules page** (`courses.html`, 2026-09-01, DGS request; the first of three since 2026-12-22,
  see “The three pages of course rules”): `src/ui/courses-page.ts`
  renders the Courses tab's CSE rows for students — overview cards per §4.4.1 core area and §4.4.2 category,
  then a filterable/sortable table (id, title, type, counts toward MSCSE/Ph.D., core area,
  category, typically offered, DGS reviewed). It uses the SAME loader (`loadLiveRules` via
  `loadRulesWithCard`) and shows, per
  course, the row in effect in the semester the page names (`pageSemester`, 2026-12-26); retired rows are
  hidden unless the visitor ticks "Include retired courses" — or a search matches no current course: `foundRows()`
  then shows the retired ones it does match and says so (DGS 2026-12-22) — or a link names a retired course, which
  ticks that box (`applyHash`, 2026-12-24). `dgs_reviewed` is now parsed into
  `RuleCourse.dgsReviewed` for this page only — the engine still ignores it. E2E suite
  "course rules list" screenshots it and checks a filter. Add columns here, never new policy.
  Since 2026-09-16 it also has an EMBED MODE (`?embed=1`) — see the embed bullet below.
  Its banner is the OFFICIAL wording (DGS, 2026-09-01): the mappings are set by the DGS with
  faculty input and are what the DGS and the Graduate Program Administrator use; it is not
  labelled beta (only the self-check tool is). It also says not every listed course is offered.
- **Embed mode (`?embed=1`, 2026-09-16, DGS)** — `src/ui/embed.ts`, one module for both pages,
  every non-obvious choice commented in place. The short version:
  - The mode is an explicit parameter, never `window.self !== window.top`, so it can be linked,
    bookmarked and tested with no frame around it.
  - `filtersToUrl()` in `courses-page.ts` rebuilds the query string from the filters alone and
    dropped `embed=1` on first render — it now re-adds it. Any future URL rewriting must too.
  - **Height is `documentElement.getBoundingClientRect().height`, never `scrollHeight`.** Once
    the parent has sized the frame to H, scrollHeight can never fall below H, so a frame sized
    from it could only ever grow; the requirement is that filtering the table down reclaims the
    space. Do not "fix" this by adding a `Math.max`.
  - The coalescer uses rAF **and** a 100 ms timer. rAF alone sent nothing in a hidden tab and
    latched the `pending` flag so nothing later was sent either — a WordPress page opened in a
    background tab is exactly that case (measured 2026-09-16).
  - `MAX_EMBED_HEIGHT` is 250 000 (review R-13, 2026-09-18). With "Include retired courses"
    ticked, all 321 rows measured about 96 000 px at a 700 px column (card mode), four per cent
    under the 100 000 it replaced, and the sheet grows every year. The parent trusts the number
    and the frame does not scroll, so a cap under the real content hides rows. Re-measure before
    lowering it (red-team RT-211).
  - `EMBED_PARENT_ORIGINS` is the entire access control (`postMessage` targetOrigin, never `'*'`).
    The page listens for NO incoming message, which is why there is no inbound attack surface;
    keep it that way.
  - **`index.html` broadcasts its height too** (DGS 2026-09-16: "remove the scroll just like in the
    course rule page embed", DECISIONS, superseding the fixed frame decided earlier that day). A
    frame stretched to its content height has a viewport the size of the whole document, so
    `position: fixed` stops meaning anything there. That is why, in embed mode, the opening notice
    is placed at the top of the document, the other dialogs beside the control that opened them
    (`placeInFrame`), toasts next to the student's last interaction (`lastInteractionTop`), and
    the sticky score bar is hidden. Since red-team RT-199 (2026-12-11) it also relays in-page
    anchor clicks (`startAnchorScrollRelay`), as the course-rules page does. A new fixed-position
    element on the self-check page needs the same treatment in embed mode (red-team RT-211).
  - The WordPress half is `docs/wordpress-footer-snippet.html` (copied verbatim by the DGS) and
    README § "Embedding these pages in a WordPress page". The e2e extracts the snippet's `<script>`
    from that file, so the tested thing and the pasted thing are the same text. Its two limits (a
    height, a scroll offset) must equal `MAX_EMBED_HEIGHT` — tests/embed.test.ts reads the file and
    fails otherwise; a stale 100,000 there cut the tall list off (red-team RT-318). A change to the
    snippet reaches sites.nd.edu only when the DGS pastes it again.
  - Pinned by `tests/embed.test.ts` (DOM-free, the only CI-enforced half) and the embed legs in
    `driveCourses` / `driveApp` / `driveA11y`, one of which proves a parent on an origin outside
    the allowlist receives nothing.
- **Dated line under each title** (`rulesDateLine()` in `src/ui/handbook.ts`, 2026-09-01):
  precedence (1) optional Parameters row `rules_effective_date` (a `DISPLAY_PARAMETER_KEYS`
  entry: known, optional, silent when missing, never an engine input) → "Rules effective as
  of …"; (2) `Rules.rulesDate` from `src/data/rules-date.ts` — the live CSV texts are compared
  (line endings / trailing whitespace ignored) with the bundled `data/snapshot.json`: identical →
  `{kind:'known', at: snapshot.syncedAt}` → "The course rules here were last updated on <that
  date>, …"; different → `{kind:'after', …}` → "… were updated after <that date>, …" plus a
  diagnostics warning that explains the ~6-hour window and what to check if it persists; the
  snapshot fallback is always `known`; (3) nothing dated (rules built without a snapshot, i.e.
  tests) → "… are those in effect for <term>, …". Every variant ends ", and are up-to-date as of
  <Y>." where Y = today (local calendar date) when `rules.source` is `live`, else the snapshot's
  `syncedAt` day. DGS wording decision 2026-09-01 (final form after two rounds): exactly this
  sentence, no course counts on that line.
- **Loading card + reload-first failure handling** (`src/ui/loading.ts`; the card itself is in each
  page's HTML since 2026-12-29, `src/ui/loading-card.ts`: “What loads when”; DGS decisions
  2026-09-01): while rules load, both pages show a card — step list (connect / course list /
  parameters / categories / dating), each step ticking with its row count, a bar against the
  ~30-second budget (`BUDGET_S` in `src/ui/loading-card.ts`, held to the loader's three attempts by
  tests/loading-card.test.ts; since 2026-09-06 each tab is asked for up to three times, see the night
  batch above) and an elapsed counter. On failure `loadLiveRules` throws `RulesLoadError`
  (kinds: timeout / unreachable / http / unpublished / empty; `retryable` says whether reloading
  can help). The card then explains in plain words and suggests RELOAD first; the saved copy
  (`rulesFromSnapshot`) is a second-choice button, never automatic — the DGS chose "suggest
  reloading instead of showing the saved copy". For non-retryable kinds (unpublished/empty —
  reloading cannot help) the saved-copy button comes first. The snapshot banner now says "You
  chose to continue with the copy saved on …". E2E: the sandbox has no network, so every run
  exercises this path — `cdp.mjs`'s `open()` waits for the masthead OR the failed card, requires
  the card to mention reloading, screenshots it once (`loading-failed.png`) and clicks through.
- **Beta ≠ inaccurate rules** (`RULES_ACCURACY_NOTICE` + `BETA_SCOPE_NOTICE` in
  `src/ui/handbook.ts`, DGS wording 2026-09-01): the notice at the top of the page (app.ts — the
  only place it renders) states in bold that the course rules are accurate — exactly the rules
  the DGS uses to decide requirement satisfaction, which the Grad Admin processes (the two roles
  as the course rules page words them, DGS 2026-10-04; policy review round 3, P3-text-ui-6) —
  and that what is in alpha is the TOOL's application of them. Don't reintroduce wording that
  hedges on the rules themselves, or that makes the Grad Admin a co-decider.
- **Approval gate + detail philosophy + along-the-way gate** (2026-09-03, DGS): `.consent-overlay`
  in `startApp()` shows at every visit until Continue (session-common.mjs `open()` answers it in e2e).
  Since 2026-12-22 (DGS: “in the same visit, ask only once”) Continue is remembered for the visit — one
  browser tab on one Notre Dame day: `noticeSeen` / `rememberNotice` / `forgetNotice` in state.ts keep the
  day alone in `sessionStorage`. It is asked again whenever the record cannot answer what the notice asks
  (`completeBackground`), after Reset, and where storage is refused. A driver that wants the notice back
  clears `sessionStorage` first (`checkNoticeOncePerVisit`). Detail philosophy: MET rows explain how, unsatisfied rows show only progress (rules
  live behind the § chips). `msAlongTheWayRow` needs candidacy passed AND
  `ms_regular_credits_min` regular credits at ND (`alloc.ndRegular.definite`; scenario
  phd-ms-along-the-way). Unreviewed undergrad courses whose titles match `CORE_TITLE_RE` in
  app.ts (algorithm/operating/architect and their abbreviations, and since 2026-12-05 the Computer Organization forms for architecture, src/engine/core-title.ts — DGS keywords) join the review request. A graduate
  conferral line on a Master's/Ph.D. transcript (`degreeConferred` in
  `parseExternalTranscript`, positive evidence only) sets priorMs='none'→'completed' on add.
- **Parser pass over 20 de-identified samples** (2026-09-05, DGS-provided; see the DECISIONS row
  for the full list): `runsFromTextItems(items, viewport)` in layout.ts is now THE way runs are
  made (pdf.ts, diagnose script, the scratch tooling) — it composes each item's transform with the
  viewport's, measures the dominant text direction per page and turns a sideways page upright
  (returns the turned page width); only text at odds with the page keeps `rotated`.
  `repeatedPhrase()` / `isRepeatedPhraseRun()` drop security bands drawn as one run;
  `watermarkInstitution()` feeds the phrase back as a header line (runsToLines prepends it).
  `findColumnGap` takes the right column's edge as the leftmost x with ≥ max(3, 20 % of the
  busiest bucket) runs and rejects candidates with runs in the band before it. external.ts:
  `leadCode` tries a two-cell code at cells 0–1 or 1–2 (`SUBJECT_RE` allows "E E",
  `NUMBER_RE` allows 601.226 / 106LEC and keeps the rest of the number cell as title tokens),
  strips a 1–3-letter security prefix, and the single-cell path allows dotted numbers;
  `scanTokens` handles grade-first rows, H-column flags, integer-in-title, credit echoes and
  builds the title from the wordy tail when nothing preceded the numbers; `plainTitleLine`
  lifts a title from the adjacent line; level markers (`LEVEL_BLOCK_RE`, exact-cell level,
  term-header suffix, `retroLevel` from a closing totals line); `degreeBlock` counts down the
  lines after a "Degrees Awarded" header; `guessUniversity` tries the collapsed whole line
  first and rejects sentences/registrar lines. parse.ts: Campus token before the Level, per-record
  `sectionLevel` from "Course Level:" / the "Transcript Level" table, `UNIVERSITY OF NOTRE DAME
  CREDIT:`, transfer institution on the term line, Roman-numeral I on credit-only rows. Sanitizer:
  neutral output names, /Rotate preserved (`rotate` on PdfPage), more KEEP_WORDS. The sample
  PDFs live only in the session scratchpad — never in the repo; their shapes are pinned by
  invented fixtures. Scratch recipe: extract lines with `runsFromTextItems` + `runsToLines`, dump
  JSON per file, run both parsers over all files in one script, eyeball the lines of the outliers.
- **Semester deadlines** (2026-09-05, DGS): `deadlineTerm` / `deadlineTermLabel` /
  `dueTermPhrase` in term.ts turn an ISO deadline into "before Fall 2034" / "by the end of Spring
  2030" / "during Spring 2028"; every chip, detail and advisor-copy line uses them and no date is
  shown anywhere (tests pin the exact chip strings). `DeadlineInfo.date` is unchanged.
- **Transcripts card notes** (2026-09-05, DGS; the unofficial-note removed 2026-09-15 — previous-degree slots now refuse anything marked unofficial, `isUnofficial` in external-upload.ts): `.unofficial-note` (unofficial transcripts read
  best) and `.combined-note` (a combined BS+MS PDF goes once into the Master's row, replaced by the
  earlier-degrees questions on 2026-12-08) in app.ts / external-upload.ts.
- **Sheet renamed** (2026-09-05, DGS): the rules sheet is CSE-Degree-Checking-Rules —
  `SHEET_NAME` (sheet-source.ts) is the one place the code carries the name; the e2e
  (drive-app.mjs) and tests/sheet-source.test.ts pin it; published-CSV links and the edit URL
  in data/sheet-urls.json are unaffected by a Drive rename.
- **Combined transcripts + Notre Dame as a previous institution** (2026-09-05, the corner cases
  the DGS listed): `parseExternalTranscript` now returns a per-row `level` ('undergraduate' |
  'graduate') from a `UG|UGRD|GR|GRAD` cell right after the code (stripped before tokenizing),
  a level block (`LEVEL_BLOCK_RE`: "Level:", "Term Totals (…)", a bare "(Undergraduate)" line,
  "College: Graduate School" — never a line that merely starts with "Graduate …"), or a DATED
  bachelor's conferral (`bachelorsConferredOn`; rows in terms ≤ that term are undergraduate);
  `mixedLevels` when both appear. `external-upload.ts`: `PreviewRow.level` (default =
  `slotDefaultLevel(slot)`), a "Taken as" `select.row-level` per row, `degreeLevelFor(slot,
  level)` on add (undergraduate → bachelors whatever the slot; graduate → masters, or phd in the
  Ph.D. slot), `registeredLevel` kept on Notre Dame rows, prior-study inference on ANY graduate
  row; `keepRelevantRows(university, rules, rows, mixed)` unticks-but-keeps (`irrelevant`) on a
  mixed transcript and omits on a single-level undergraduate one; a Notre Dame course counts as
  relevant when the Courses tab tags it with a core area. A Notre Dame transcript in a previous
  slot is parsed by `parseTranscript` (university `NOTRE_DAME`, `notreDame: true` → the
  `.nd-prior-note`; the OCR path still redirects). `verdictsBlock` shows the Courses-tab core
  area for prior ND rows ("(course rules)"); app.ts's review request lists prior ND courses under
  Notre Dame ("Notre Dame, before entry") as Courses-tab rows when unlisted. CSS: `.layout`'s
  first column is `minmax(0, 1fr)` and `.transcript-preview` scrolls horizontally, with per-field
  widths so the eight preview columns fit at 1400px. Fixture `combined-transcript.pdf`
  (Purdue B.S. conferred May 2024 + M.S. May 2025); e2e steps 7 (combined into the freed
  Master's slot: levels/ticks, toast "(2 undergraduate, 2 graduate)", prior study completed,
  two Purdue groups) and 8 (the ND fixture in the Ph.D. slot). COVERAGE_NOTICE re-worded.
- **Entry term read from the transcript; prior Notre Dame coursework** (2026-09-05, student
  bug report: a combined ND transcript — eight undergraduate semesters — showed 13 consecutive
  semesters and deadlines 8 years from "this fall"). Root cause: `Student.entryTerm` defaulted
  to the current fall and nothing ever set it; residency counted every `origin:'nd'` term.
  Now `parseTranscript` returns `entryTerm: EntryTermInference` (`inferEntryTerm`, exported:
  stated admit term → latest graduate-level "Student Type: New" term → first graduate-level
  term → after the last awarded degree → earliest; `how` is the plain-English source shown on
  the standing card; `alternative` names the other reading when a degree is awarded between
  graduate-level terms — earlier term kept, earlier deadlines being the safe error),
  `degreesAwarded` (name/level/date; "Sought"/"Current Program" never count) and a per-row
  `level` (UG → undergraduate; GR/PR/LW/EM/GB → graduate; else the term's "Term Totals
  (Graduate)"/"College: Graduate School"/"Level:" block; else the course number, 5xxxx unknown).
  The ND preview offers the term as a ticked checkbox (`.use-entry-term`); on add, app.ts sets
  `entryTerm` + `entryTermInferred: {how, alternative}` (also `{how:'assumed'}` on a fresh
  record — `validateStudent` never lets a saved file inherit it) and the standing card shows
  the yellow `.entry-note` until the dropdown is touched or “Looks right” is pressed (“One line under each of the two semesters” below; `setEntry` clears the flag and calls
  `reclassifyNotreDameCourses`). `src/ui/prior-nd.ts` (pure): a Notre Dame course dated before
  the entry term becomes origin 'transfer' / institution `NOTRE_DAME` ("University of Notre
  Dame", `src/data/external.ts`, with `isNotreDameInstitution`) / `degreeLevel` from
  `registeredLevel` (new CourseEntry field) or the number — and back to 'nd' when the entry
  term moves earlier. Engine: `residency.ts` counts only terms ≥ `student.entryTerm`
  (overrides too); `allocate.ts` + `coreRows` let a prior ND course satisfy §4.4.1 through the
  Courses tab's core_area with no ExternalCourses ruling (line "a Notre Dame course listed in
  the course rules"); prior ND graduate courses are ordinary §5.2 transfers (rulings under
  UNIVERSITY OF NOTRE DAME). The coursework card heads them "ND, before entering the
  program — undergraduate/graduate coursework" (it read "Notre Dame" until 2026-09-08); the Bachelor's/Master's slot rows show and
  Remove them. `advisorSummary` added a DEADLINES block (date order, "counted from <entry
  term>") and "Due by <date>" / "overdue — was due by <date>" per requirement line, with a
  Deadline column in the HTML tables (the block went on 2026-09-06 — each line carries its own
  deadline now). Tests: transcript.test.ts (COMBINED fixture),
  prior-nd.test.ts, scenario phd-nd-undergrad-before-entry, advisor-summary.test.ts,
  engine-units (residency guard); the e2e ND fixture is now a combined transcript (B.S. awarded
  May 2026, two UG terms) and step 2 checks the checkbox, the prior-row ticks, the standing-card
  note and the full-time term list; step 3b removes the prior ND course via the Bachelor's slot.
- **Transcript sanitizers** (2026-09-05, DGS request — he has many sample transcripts to share
  once de-identified): `scripts/sanitize/rules.mjs` is the ONE rule set (deterministic per
  document via a seeded PRNG: same word → same scramble; year offset ±1..8; grades always
  change; credit-like decimals kept unless on a GPA/totals line; subject code + first digit of a
  course number kept; institution runs kept whole — decided PER RUN for PDFs so a watermark tile
  on the same baseline cannot shield a name, per OCR line for scans). `sanitizeRuns(runs,
  pageWidth)` first splits two-column pages with the app's own `findColumnGap` (exported from
  layout.ts; watermarks dropped before locating the gap) so a left row never borrows a
  right-column totals context. `pdf-io.mjs` reads pdfjs runs (`rotated` set like pdf.ts) and
  rebuilds a Courier PDF with each run at its position, horizontally scaled (`Tz`) to the
  measured width, same rotation; `.d.mts` files type both modules for the tests.
  `scripts/sanitize-transcript.mjs` (`npm run sanitize`) is the CLI, also `--words in.json
  out.json` for the scan tool; `scripts/sanitize/ocr-words.mjs` OCRs a page image with
  tesseract.js + public/ocr (cacheMethod none — never writes the model into the repo);
  `scripts/sanitize-scan.py` (Pillow; PyMuPDF for PDF input) paints changed words over the
  local background and redraws them. `tests/sanitize.test.ts` locks the rules and proves
  fidelity: the sanitized watermarked fixture re-reads with the same upright-run geometry
  (pdfjs may split a rebuilt two-word cell — tolerated), same 10 rows, same columns and
  transfer count, shifted years, changed grades. Outputs are git-ignored.
- **Text watermarks** (2026-09-05; UMass Amherst / Western Ontario transcripts repeat the
  university's name across the page and read 6 / 0 courses): `dropWatermarks()` in layout.ts
  runs BEFORE `splitColumns` (tiles also broke the column split). Signals: `Run.rotated` (pdf.ts
  sets it from the transform's b/c) and a ≥6-letter phrase repeated ≥6× on the page at ≥3 x
  buckets (4 units) — dropped only at x buckets where it occurs ≥2×, so a lone genuine header
  with the same words stays. `tests/fixtures/banner-watermarked-transcript.pdf` (tiles at three
  x's every 37 units, gray 0.85, plus a 28pt 30° banner) must extract byte-identically to the
  clean fixture — the e2e asserts the same ids. `npm run diagnose -- file.pdf`
  (`scripts/diagnose-transcript.mjs`) is the FERPA-safe way to see a real transcript's shape.
- **Banner two-column transcripts + Notre Dame markers** (2026-09-05, from the DGS's own IIT
  transcript): `src/transcript/layout.ts` (pure, unit-tested) turns pdfjs runs into lines —
  `splitColumns()` detects a two-text-column page (a ≤2%-crossing vertical band at 40–60% of
  the width, both sides ≥30% of the runs, and a WORDY right edge: ≥5 runs with a four-letter
  word — a one-column table's right half is numbers/grades, so it never qualifies; decorative
  rules and "CONTINUED ON NEXT COLUMN" banners are ignored when counting crossings) and reads
  left column then right; `repairStraddlers()` handles pdfjs merging a left cell with the right
  column's text into ONE run ("PTS R Fall 2018") by handing a trailing term header to the right
  column. `pdf.ts` now passes the page width and calls `runsToLines`. `nd-markers.ts`
  `looksLikeNotreDameTranscript()` is shared by parse.ts (reject) and external.ts (redirect):
  e-mails are stripped first, "Notre Dame, IN" addresses don't count. external.ts: `leadCode`
  joins split SUBJ / NO. cells ("CS   455"), the "TRANSFER CREDIT ACCEPTED BY" block is skipped
  and counted (`transferRowsSkipped` → preview note), `asCredits` accepts 0, connector tokens
  ("&") stay in titles, candidates carry `season`, and `guessUniversity` scans cells of every
  line (header first, strong words first, Banner "College :" labels and "College of …"
  divisions excluded). Fixture `tests/fixtures/banner-transcript.pdf` (positioned runs,
  invented "Example Institute of Technology", an nd.edu e-mail in the header) drives an e2e leg
  (Ph.D. slot: 10 rows, transfer note, institution from the legend page); the same lines are
  locked in `tests/banner-transcript.test.ts`. On the real transcript: 26/26 rows, every term
  right, 7 transfer rows skipped. To extract lines in Node for such a diagnosis, mirror
  `pdfToLines` with `pdfjs-dist/legacy/build/pdf.mjs` (pdf.ts itself has a Vite `?url` import)
  and feed `runsToLines` — never commit the transcript.
- **Advisor summary: unmet names in red bold** (2026-09-04, DGS): in `advisorSummary()`
  (now src/ui/advisor-summary.ts) the HTML `table()` helper now takes cells that are either plain strings (escaped)
  or `{ html }` (pre-escaped markup); `nameCell(r)` (was `titleCell`) wraps a status-`unmet` title in
  `<strong style="color:#a81e14;font-weight:bold">` (inline — email clients drop stylesheets;
  the hex is the page's `--bad`), and the text flavor's `line()` wraps the same titles in `**…**`.
  Only `unmet` qualifies (DGS: needs-review / cannot-evaluate / in-progress are not "not met").
  Locked by `tests/advisor-summary.test.ts` (hand-built AuditReport — advisorSummary is pure
  string building, so no rules or DOM are needed).
- **Rules-spreadsheet link, faculty-only note** (2026-09-04, DGS): `src/ui/sheet-source.ts`
  exports `SHEET_NAME`, `SHEET_EDIT_URL` (read from `data/sheet-urls.json` `sheet_edit_url` via a
  JSON import WITH `with { type: 'json' }` — required because `node --test` also loads the module;
  `src/data/load.ts` imports the same file without the attribute and is only ever bundled by
  Vite) and
  `sheetSourceNote(courseRules)` (the self-check's footer paragraph children — SHORT by DGS decision the same day: the data
  come from the DGS's rules spreadsheet (link), created based on the handbook (`handbookLink()`),
  bold "accessible by faculty only", and a cross-link to the course rules page; the four-tab
  description was dropped — don't bring it back).
  page-frame.ts wraps it in `details.legal-source` ("Where the rules come from"); the course rules
  dropped theirs (trim review P-12). The "Source: the … Google Spreadsheet" line under every page's
  dated line went on 2026-12-25 (DGS): the footer fold is the one place that names the sheet, and it
  stays (DGS the same day: “Keep the footer”).
  `tests/sheet-source.test.ts` pins the URL to the JSON and rejects published-CSV shapes; e2e
  `checkSheetLink()` in drive-app.mjs asserts one footer link in the self-check (sheet-name text,
  "faculty only" nearby, new-tab rel), none in any header, and no mention on the course rules.
- **Sheet-driven contacts + nested detail bullets + PDF caveat** (2026-09-04, DGS): the six
  `contact_*` DISPLAY_PARAMETER_KEYS (data/README.md) feed `applyContactOverrides()` in
  contacts.ts — called at the TOP of startApp() and renderCoursesPage(), before anything renders
  (the consent notice shows `Prof. ${DGS.name}`); it mutates the CONTACTS objects in place so the
  DGS/GRAD_ADMIN references stay valid, and missing/blank keys keep the baked-in fallback (a DGS
  handoff = sheet edit; refresh the fallback occasionally). `DetailPart` may be
  `{lead, items}` — joinedDetail flattens it to "lead: a; b; c" for `detail` (test-stable) and
  report.ts renders it as a two-layer list (`.detail-sublist`, one sub-bullet per item); used by
  approvalsRow and categoriesRow. BETA_SCOPE_NOTICE now carries the "transcript-PDF import …
  highly inaccurate" caveat, and since 2026-09-05 ends with `COVERAGE_NOTICE` ("Not all cases are
  covered yet — for example, …"; the examples were the 5+1 / same-institution cases until those
  were handled later that day — now unseen layouts and combined records that do not tell the
  levels apart). The consent overlay showed COVERAGE_NOTICE as its own paragraph for part of
  2026-09-05; the DGS then had it removed from the overlay (it stays in the banner, footer and
  copied summary through BETA_SCOPE_NOTICE). The feedback line on the self-check page says
  error reports, suggestions and feedback are all welcome. tests/contacts.test.ts locks the key names.
- **Alpha label, undergrad relevance filter, ndResearch gate, bulleted details** (2026-09-04, DGS):
  the banner and import buttons say ALPHA again. `CORE_TITLE_RE` moved to
  `src/engine/core-title.ts` (plus `coreTitleSuggestion` naming the suggested area); the classifier's
  bachelors line now leads with the core-knowledge story ("satisfies the X core-knowledge
  requirement… — confirmed by the DGS" / "title suggests…" / plain "not counted — undergraduate
  credits never transfer"). Undergraduate imports are FILTERED at the preview
  (`keepRelevantRows` in external-upload.ts: core-title match or ExternalCourses ruling; the note
  counts what was left out), and the coursework card hides non-relevant bachelors rows the same
  way (old saved files keep them in data). The transfer card ignores bachelors entirely
  (transferRow filter). `alloc.ndResearch` (rule.courseType research|project, ND origin) feeds the
  along-the-way MSCSE: candidacy + ms_regular_credits_min ND regular + ms_project_credits_min ND
  research credits (research = research/dissertation + thesis-project direction; independent study
  excluded). While the award is open its card states both minimums as a fact, above what is earned, in
  the same words (`neededAndEarned` in phd.ts, DGS 2026-12-28); an earned award keeps them behind
  “Relevant Policies”. `RequirementResult.detailParts` + `joinedDetail()` (context.ts) let report.ts render
  long multi-part details as a bulleted list (>120 chars, >1 part); `detail` stays the joined
  prose for the advisor summary and tests. External parser (2026-09-04): lowercase codes accepted
  (with a term/summary stopword guard), numeric grades (85, 9.5) kept as rawGrade, and two-line
  rows (code+title / numbers) merged; conferral wording also accepts "complet…" with a
  not-completed/incomplete guard.
- **Inferred prior study + deadline dedupe + free-flowing report** (2026-09-04, DGS): a graduate
  transcript WITHOUT a conferral line now sets priorMs='none'→'unfinished' on add (conservative
  §5.2 cap) and flags `Student.priorMsInferred`; the standing card shows a warning while
  inferred-unfinished ("pick Completed if you earned it"), the dropdown's onchange clears the
  flag (student's choice wins), and the slot Remove handler resets priorMs→'none' when the flag
  is set and no masters/phd transfer courses remain. Rows with a deadline chip keep their
  in-progress detail EMPTY (candidacy, qualifier umbrella, both time limits — the chip carries
  the when); overdue says "Overdue — talk to the DGS" with no policy prose. "MSCSE awarded
  along the way" has no "(information)" suffix (still `informational: true`). `.audit-col` is
  plain `min-width: 0` — no sticky/max-height/inner scrollbar; don't reintroduce them. The
  courses page's offered-note says active ≠ currently offered.
- **Rules on the output side + advisor summary** (2026-09-03, DGS): every requirement card's §
  chip is a button revealing `.rule-quote` — the handbook sentence from `citation.quote`; the
  input-card intros stay lean (no policy prose). `advisorSummary()` (then in report.ts, now
  src/ui/advisor-summary.ts) replaced `summaryText()`: {text, html} clipboard flavors via `copyReviewRequest`, subject + greeting,
  standing line (program/entry/prior study/GPA), requirements grouped attention-first with
  details, courses as counted, notices. Button: "Copy summary for your advisor". **Google sends NO Last-Modified (and no ETag) for published CSVs** — verified
  2026-09-01 by fetching all three tabs from the deployed page's own origin (exposed headers:
  cache-control `private, max-age=300`, content-disposition, content-type, date, expires, server)
  — so the sync's own record is the only zero-setup date source; the earlier header-reading
  code was removed. Tests: `tests/rules-date.test.ts`.
- **External transcripts** (2026-09-01; since 2026-09-03 all four imports live in the single
  "Transcripts" card composed by `transcriptsCard()` in app.ts — ND row + the three
  prior-university rows from `priorTranscriptSection()`; the card is FIRST on the page, "start
  here", and imports are one-at-a-time: while any preview is open, `importsBusy()` +
  the ND-preview state disable every import button until it is confirmed or cancelled.
  Since red-team RT-114/RT-129 (2026-12-11) a PDF being read counts too: both rows' handlers
  call `startRead()` / `endRead()` (src/ui/reads-in-flight.ts — `importsBusy()` includes
  `readingTranscript()`, the buttons' note is `busyNote()`), refuse a file delivered while
  `args.busyNow()` is true, and draw nothing when `readIsCurrent(id)` is false — Reset
  (`resetNdImport` / `resetPriorImports`), a loaded file and entering simulation call
  `abandonReads()`. The e2e's `checkReadInFlight` uses two PDFs made slow to read at each run
  (scripts/e2e/slow-pdf.mjs, written into `.e2e-out/`). The
  "Coursework" card (retitled from "Coursework at Notre Dame" 2026-09-03) groups the list by
  university AND degree — "Notre Dame" first, then one `h3.subhead` + table per
  (university — transcript slot); the manual form's "From another university" entries carry a
  degree-level select (graduate §5.2 / undergraduate = core-knowledge-only / Master's / Ph.D.)
  so undergrad courses can be added for §4.4.1; a Previous Master's/Ph.D. import while
  priorMs='none' shows a reconcile warning in the standing card — never an automatic flip): →
  `src/transcript/external.ts`
  (best-effort candidates; no text layer → explicit OCR opt-in, English only — the one
  automatic use of the engine is the university's NAME, read from the top of page 1 when
  the text names none, DGS 2026-12-07: `readNameFromLogo` → `ocrFirstPageTop` →
  `universityFromLogoLines`, filling only a still-empty box of the same preview; never widen
  it to the rows; ND
  detected → redirected to the ND row; unmappable grades kept raw and the student MUST choose)
  → editable preview (`src/ui/external-upload.ts`) → `origin:'transfer'` entries tagged
  `degreeLevel`. The DGS's rulings live in the optional ExternalCourses tab (parse:
  `parseExternalTab`; match: `src/data/external.ts` — the normalized university name alone (aliases retired 2026-09-03; capital-English-as-printed convention), ids ignore
  spaces/hyphens). Engine: Bachelor's never transfers but still satisfies
  §4.4.1; sheet-confirmed core → met; transferable yes / no / dgs_approval / blank → pre-approved
  wording / excluded with the ruling named / candidate decided case by case / "not yet decided"; nd_credits replaces transcript credits (§5.2
  pro-rata) — all in `classify()` (the `external` field rides on ClassifiedCourse so core sees
  DGS rulings even for zero-credit courses). Per-course verdicts render in the Transcripts card
  (`verdictsBlock`); everything still needing a DGS decision — ND courses that are unknown,
  unattested dgs_approval, or blank-verdict, plus external courses without a ruling (or with
  transferability undecided) — feeds ONE combined request in the "Ask the DGS to review" card
  (`askDgsCard` in src/ui/request-cards.ts, app.ts until W11 — + `buildCombinedReviewRequest` in `src/ui/review-request.ts` — in `src/transcript/external.ts` until W3, 2026-10-22;
  consolidation 2026-09-03 — students found two buttons/two emails confusing). The request keeps
  the human half (greeting, prior graduate study, "transcripts are attached", sign-off) above one
  "(You may edit anything above this line)" + divider + "(DO NOT MODIFY ANYTHING BELOW THIS LINE)"
  (the upper marker since 2026-09-06); below it, one tab-separated section per
  sheet tab (Courses: course_id, title; ExternalCourses: UNIVERSITY, course_id, course_title),
  rows only for courses needing a NEW sheet row, then details grouped per transcript;
  engine-ineligible courses (outside the §5.2 window etc.) are excluded as not worth the DGS's
  time. The copy writes text/plain (tabs) AND text/html (real `<table>`s): HTML email flattens
  tabs to spaces, a table survives Gmail and pastes as cells. (A paste while a cell is in EDIT
  mode still lands in one cell — click the target cell once, don't double-click.) All requests
  are addressed to the DGS AND the Graduate Program Administrator (policy 2026-09-03) —
  `GRAD_ADMIN` in `contacts.ts`, clipboard writer `copyReviewRequest` in `external-upload.ts`.
  RETIRED 2026-09-03: the
  per-course core-area claim dropdown and the per-area "previously passed elsewhere"
  attestations (both predated the ExternalCourses tab; Q12 superseded). The type fields
  `claimedCoreArea` / `corePassedElsewhere` remain, deprecated, so old saves still import —
  the engine ignores them. The tab is OPTIONAL at every seam (urls/loader/sync/snapshot/
  rules-date/loading card); its lone failure degrades to "not yet reviewed", never a dead page.
  Tests: `tests/external-rules.test.ts`, `tests/external-transcript.test.ts`, scenario patch key
  `external`; e2e uploads `tests/fixtures/external-transcript.pdf` into the Master's slot.
  (Since 2026-12-26 the optional tabs are one list, `OPTIONAL_TABS` in src/data/types.ts.)
- **Opt-in OCR for scanned external transcripts** (2026-09-02, DGS decision): a PDF with no
  text layer now offers `.ocr-optin` instead of a flat rejection — explicit button, wording
  states ENGLISH-LANGUAGE TRANSCRIPTS ONLY and that results are approximate. Engine:
  `tesseract.js` v7 (`src/transcript/ocr.ts`), entirely in-browser with SELF-HOSTED assets in
  `public/ocr/` (worker.min.js, the SIMD+LSTM core as tesseract-core-simd-lstm.js and its .wasm —
  since 2026-12-24, `src/transcript/ocr-worker.ts`: 380 KB less to download than the single-file
  .wasm.js — and eng.traineddata.gz best_int) — never the CDN defaults, or the no-external-calls rule breaks.
  Requires WASM SIMD (2021+ browsers). Two failures, two messages (red-team RT-120, 2026-12-11):
  `startOcrWorker` probes WebAssembly and SIMD first (`src/transcript/ocr-start.ts`, the probe
  tesseract.js makes) → `OCR_CANNOT_RUN` (“use a system-generated PDF”); anything that fails after
  that while the engine starts — the chunk, the worker, the core, the model — is a file that did not
  arrive, thrown as `ocrDownloadError` (a name, not the browser's wording) → `OCR_NOT_DOWNLOADED`
  (“check your connection and try again”), with the scan's offer put back. e2e step 4a′ takes the
  worker, then the core, out of the served build; `checkOcrStartHeld` holds the start with a stub
  Worker and fails it.
  SAFARI LESSON (2026-09-03): pdfjs-dist is PINNED TO THE v4 LINE (^4.10.38) on purpose — v6
  freely uses 2025 builtins (Map.getOrInsertComputed, Promise.try, URL.parse,
  Uint8Array.fromBase64, Float16Array) in its main AND worker code, which Safari lacks, so on
  Safari every PDF read failed (system-generated ones then looked like scans). Before ever
  upgrading pdfjs, grep the new build + pdf.worker.min.mjs for those identifiers and check
  they are guarded, then test in real Safari. Since 2026-10-10 the app imports the LEGACY build
  (`pdfjs-dist/legacy/build/pdf.mjs` + its worker): the modern v4 build calls
  `Promise.withResolvers` unguarded, failing every import on Safari < 17.4, Chrome < 119, Firefox
  < 121; the legacy one polyfills it and reads identical text (the Node tools already used it).
  Pages render via pdfjs at the per-page scale of OCR step 12 (the scan's own resolution between
  216 and 300 dpi — the step-12 bullet below; a fixed 3.0 = 216 dpi before it), max 10 pages. THE PIPELINE (OCR step 11,
  2026-10-09): render → `worker.recognize(canvas, {}, { blocks: true })` → the pure
  `src/transcript/ocr-lines.ts` → `src/transcript/layout.ts` → the parser. `blocksToRuns(blocks, scale,
  pageHeightPx)` turns the engine's WORD boxes into layout `Run`s (pixels / scale = PDF units, y flipped
  up, every run of a line at its line's baseline middle; words a word space apart — ≤ 0.55 of the line
  height, `WORD_SPACE_SHARE`, measured on the pinned pages, or two TITLE WORDS ≤ 1.1 apart,
  `TITLE_WORD_SPACE_SHARE`, a monospace face's cell — are one phrase run, as pdfjs gives the
  layout "College of Science" as one item; per-word runs made such a word a watermark tile) and
  `ocrPageLayout(blocks, canvasWidth, canvasHeight, scale, { hint, confidence })` reads them through
  `pageLayout` exactly as a text PDF's runs: watermark tiles dropped, a two-column page split and read
  column by column, a gap past 8 units rendered as three spaces (the parser's cell split), the column
  hint handed to the next page. The engine's own lines are NOT the parser's input any more (under its
  default page segmentation it prints a two-column page's two columns as one line each — the splice
  that lost the right column's rows). `layout.ts` gained `groupLineRuns` and `pageLayout().lineRuns`
  (which runs made each line) for the confidence rule: each line's confidence is its least confident
  word's (`OCR_LINE_CONFIDENCE = 'min-word'`; the A/B against the engine's line figure and the floor
  calibration are in DECISIONS). Also in the module: `OCR_ENGINE_PARAMETERS` (empty — the one place a
  step adds an engine parameter, with its measurement), and the step-9/10 builder kept for the bench —
  `linesFromBlocks` (the engine's lines through `ocrLineText`, whitespace collapsed) and `ocrKeepSpaces`
  (the step-10 variant, measured and NOT adopted: `preserve_interword_spaces` + spacing kept lost rows on
  office scans and added false rows on keys — DECISIONS). `ocr.ts` (rendering + worker), the bench's
  `ocr-run.mjs` (knobs `--engine-lines`, `--interword`, `--line-confidence`, `--image-dpi`) and
  `scripts/dev/ocr-lines.mjs` import the module — never a hand copy. `tests/ocr-lines.test.ts` pins the
  stage on hand-made blocks and on the nine pinned pages (`tests/fixtures/ocr-scans/`, the engine's
  `blocks` captured once — `PINNED_READING` is each page's current reading); `tests/layout.test.ts` has
  the OCR-word two-column page. Every OCR change is an A/B on `npm run ocr-bench`
  (docs/OCR-BENCHMARK.md) against a baseline made on the SAME parser code — a stale baseline confounds
  (step 10's lesson); `--compare` diffs two finished runs. Per-line confidences flow through
  `parseExternalTranscript(lines, confidences)` and rows under 80 get `lowConfidence` → ⚠ +
  amber row in the preview (`.ocr-low`), plus the `.ocr-banner` warning (the floor was re-measured by
  step 11 and kept: the flag's precision equals the share of wrong rows at every floor — see the
  floor's comment in `external.ts`). The ND uploader still
  takes NO scans (digital insideND PDF only; OCR'd ND text redirects there). The e2e OCR leg
  runs the real engine in headless Chrome (~15-60 s; 120 s waitFor).
- **OCR step 12 — the render scale and the orientation trial** (2026-10-09, plan steps 2.2–2.4; the
  A/B table is docs/OCR-BENCHMARK.md "OCR step 12", the reasons the DECISIONS rows of that date). The
  page scale is no longer a constant: `ocr.ts` asks `ocrRenderScale(width, height, scanDpi)`
  (ocr-lines.ts) per page — the scan's own resolution from `paintedImageSizes(page, pdfjs.OPS)` +
  `scanResolution` (the operator list's `[id, width, height]`; NEVER `page.objs.get` — pdfjs resolves
  some images only when drawn, and a reader that waited on one hung on a vector page's logo), between
  `OCR_BASE_DPI` 216 and `OCR_TARGET_DPI` 300, stepped down in thousandths until the rounded-up canvas
  fits iOS Safari's caps (`OCR_MAX_CANVAS_SIDE_PX` 4096, `OCR_MAX_CANVAS_AREA_PX` 16 M — above them
  WebKit draws nothing and the engine reads a blank page with no error). Why not a flat 300: on the
  ladder's 150–200-dpi sources it LOST rows (a misread header cell unmaps a table in the parser's
  header-mapped path — step 2.5's job), on 300-dpi sources it won by 4 points of row accuracy at 1.18 ×
  the time. Pages brought under 216 dpi come back as `reducedPages` and the OCR banner names them
  (W-CL373, `ocrReducedPagesNote` in preview-layout.ts). Page 1 also gets the ORIENTATION TRIAL: read
  as it comes and, when `meanWordConfidence` of that reading is under `OCR_ORIENTATION_TRIAL_SKIP_ABOVE`
  (70 (and a turned reading must beat the page as it came by `OCR_ORIENTATION_TRIAL_MARGIN` = 5 points) — measured: every upright page of the medium set scored above it, every page read the
  wrong way round below), rendered turned 90 / 180 / 270° (`page.getViewport({ scale, rotation })`,
  `OCR_TRIAL_TURNS`) and the best reading's turn applied to every later page; the result's `turned` is
  shown on the banner (W-CL374, `ocrTurnedNote`). Sideways and upside-down scans read nothing before
  (0 rows at every L6 level); now they read as their upright selves. The bench mirrors both:
  `ocr-run.mjs` `--scale auto` (the baseline config since this step; `--scale 3` = the app before it)
  and `--rotation-trial` with the same early exit (`--trial-always` forces all four turns — the
  measurement's form); `bench.mjs` keeps each page's dpi, scan dpi, mean confidence, rotation and
  trial figures in `results.json` (`pageFigures`). Measured and NOT adopted, numbers in DECISIONS:
  PSM 3 / 4 / 11, `user_defined_dpi` (a no-op), `rotateAuto` (+17 at L3, −16 at L2 — the two-pass
  form, keeping the deskew only when the engine's own estimate is ≥ 1.5°, is the next candidate),
  `thresholding_method` 1 / 2 (`--binary-dir` proves the parameter reaches the engine),
  `tessedit_do_invert = 0` (false rows up on the medium set), a 10-px border. `OCR_ENGINE_PARAMETERS`
  is still empty. A medium-set run (`--families generator-external,generator-nd,generator-scan,public-pdf
  --levels L2,L5`) takes ~12 min and is the A/B to trust over `--quick` (the flat-300 and invert
  verdicts reversed between the two).
- **OCR step 2.5 — the parser on a scan's noise** (2026-10-09, plan step 2.5; the A/B table is
  docs/OCR-BENCHMARK.md "Plan step 2.5", the reasons four DECISIONS rows of that date; commits `a120c2b`
  `5620628` `ce56a71` `81b038d` `bc36cde`). Three rules in `src/transcript/external.ts`, each gated
  on `ocrLines` (= `confidences !== undefined`) so a text layer never reaches them: (a) a header line's
  cells lose the scan's noise marks (`OCR_HEADER_NOISE_RE`, `headerCellsOf`), and on a line already
  ≥ 60 % header an unknown cell's words of ≥ 4 letters are repaired to the `OCR_HEADER_WORDS` entry one
  letter away (`ocrRepairHeaderCell`, `withinOneEdit`; every entry must be a header cell on its own —
  `tests/ocr-header-noise.test.ts` checks, so a word added to `COLUMN_KIND_RES` that scans misread goes in
  both); a two-line header's lower line run together by the engine is split back into its words
  (`joinedHeaderKinds` → `joinAt`). (d) `dropSection` takes a scan's reading of Minerva's diamond
  (`OCR_MARK_RE`: ≤ 3 characters, no letter, ≤ 1 digit) only before a zero-padded section and a title.
  (b) `ocrJunkCode` (lines under `OCR_CONFIDENCE_FLOOR` only): an all-lower-case subject with a letter
  whose capital differs, a decimal number taken for a code (`leadCode` now returns `printed` — the code
  as printed — and `decimalCell`), a title with no word of four letters. The bench gained `--reparse
  <run>`: every run saves `<seed>/<level>/ocr-lines.json`, and a parser change is A/B'd by re-parsing the
  same lines with HEAD's parser and the change (a HEAD copy via `git archive HEAD src scripts tests
  package.json tsconfig.json | tar -x -C <dir>` with `node_modules`, `public`, `data` symlinked) —
  seconds, not a 45-minute ladder. Check a guard on the synthetic renders of the layouts the public seeds
  lack (`--families synthetic-render --only <fixture> --skins ruled --levels L2,L5`): that is how the two
  stricter forms of (b) were caught costing real rows (Addis Ababa's "Math 1011", CMU / DTU rows whose
  credits the scan misread). (c) re-tested the flat 300 dpi on the new parser
  and did NOT adopt it (`bc36cde`): the medium set's gain was one document's (Evergreen) with new false rows
  on four keys, and the photocopy level collapsed (44.1 → 7.8 % row accuracy) — `OCR_BASE_DPI` stays 216.
- Updating the OCR assets: bump `tesseract.js` in package.json, `npm install`, re-copy
  `node_modules/tesseract.js/dist/worker.min.js` and
  `node_modules/tesseract.js-core/tesseract-core-simd-lstm.js` and `.wasm` into `public/ocr/`, and
  fetch the matching `@tesseract.js-data/eng` best_int `eng.traineddata.gz`; the scan fixture
  regenerates with `python3 tests/fixtures/make-scan-fixture.py`. A browser's next OCR run reads
  the new files: the engine starts with `cacheMethod: 'none'`, so the model comes through the
  browser's HTTP cache like the worker and the core (revalidated, re-downloaded when changed).
  Before red-team RT-294 (2026-12-11) tesseract.js kept it in IndexedDB under a key with no
  version, and a returning browser never fetched a new one; `forgetCachedOcrModel`
  (src/transcript/ocr-start.ts) deletes that copy when the engine starts and at Reset.
- **Ruled tables side by side, read part by part** (DGS 2026-12-07, a 150-dpi scanned bachelor's record
  with three course tables to a page between ruled lines; DECISIONS 2026-12-07 (ruled tables side by
  side)). Read whole, the engine strings each row across the tables, and where their rows do not line up
  it misreads them: the record read no course. `ruledPanelRegions(rgba, width, height)` (ocr-lines.ts,
  pure) finds the parts from the rendered page's pixels — dark columns ≥ `OCR_PANEL_RULE_SHARE` (¼) of
  the height, a few pixels wide, ≥ 3 of them; every table between neighbours ≥ 18 % of the page wide,
  within 1.35× of the others, lined up within 2 % of the height — and returns the strip above, each table
  (3 px inside its lines) and the strip below, or undefined (the page is read whole, exactly as before:
  a grid's ruled columns, one line down the middle, a frame alone, a photocopy's dark band). `ocr.ts`
  copies each part onto a canvas of its own and recognises it — NOT `recognize(canvas, { rectangle })`:
  told to read a rectangle, the engine read the strip above the tables as noise — and
  `ocrRegionsLayout(parts, scale)` lays each out as a page of its own, moves its lines' boxes to the
  page's pixels (the preview's scanned-line strips) and hands no column hint on. The orientation trial
  compares the parts' mean word confidence. The cleaned-copy retry reads a page kept in parts again
  part by part, in the SAME regions (found on the page as it came — the cleaning erases the ruling that
  marks them), and a part takes its cleaned reading only at `OCR_CLEAN_PART_MARGIN` (5) points better;
  `withoutRuleMarks` then runs only on the lines whose box centre lies in such a part (`ruledParts`),
  never page-wide (red-team RT-286: read whole, a copy whose heading and foot alone scored higher
  replaced the parts and lost three of ten rows; a table's cleaned copy scores a little higher with its
  Roman "I"s thinned away, and the parser reads the record whole, so one swapped table cost another its
  wrapped title; the e2e's sealed panel scan, `panel-scan-sealed-transcript.pdf`, pins all of it). The
  bench's `ocr-run.mjs` mirrors it (`panelParts` / `readPartsOf` / `recognizeParts`, its clean retry
  per part too; `--no-panels` reads every page whole, the app before the change). The parser's side
  (external.ts): a code-less table may lead with a TYPE column (`typeColumn`, `TYPE_HEADER_RE`,
  `TYPE_CELL_RE`; a row with its type blank is one cell short), its titles wrap around values centred on
  them (`valuesOnly` / `readWrappedCodeless` with the type cell, a scan's 1–2-character speck in the
  title's place dropped; `titleAroundRow` for a three-line title, only on a record `centredValues` shows
  to be centred), a scan's misread grades on such a row are put right (`ocrGradeCells`, with
  `ocrCellCorrection`'s new A0–C0 zero look-alikes), a term spent at another school is left out
  (transferBlock `away`) and a winter session after its year's fall is the next spring
  (`winterAfterFall`) — DECISIONS 2026-12-07 (a term at another school; a winter session after its
  fall). Tests: tests/ocr-panels.test.ts (drawn pixels), tests/type-column-tables.test.ts (invented
  lines); the e2e reads `tests/fixtures/panel-scan-transcript.pdf` (made by
  `node tests/fixtures/make-panel-scan-fixture.mjs`; read whole it gave 6 of its 10 rows). Read one after
  another, a table's last totals line sits right over the next one's header: `joinedHeaderKinds` no
  longer takes a line with a bare figure for a cell ("Earned Credits   12") as a header's top half.
- **Attestations**: DGS-approval checkboxes upgrade matching courses' certainty tier;
  `advisorApprovedPlan` only feeds the advisory approvals row. A CSE non-4xxxx `dgs_approval`
  course has no clearing checkbox by design (stays provisional).

- **A Ph.D. student with an earlier NOTRE DAME degree** (2026-09-09; the DGS asked for the two
  cases: ND bachelor's → Ph.D., and ND bachelor's → ND MSCSE → Ph.D.). Most of it was already
  built on 2026-09-05 (see the prior-Notre-Dame-coursework entry above); this pass added the
  policy the handbook does not state and fixed six defects that only these students hit.
  - `Student.ndMasters` (`{ term?, inferred? }`, presence = the degree is held): set by the ND
    import from a master's/Ph.D. conferral dated BEFORE the entry term — one dated after it is
    §4.5's along-the-way award — and by the checkbox `standing.ndMasters`. When it is set,
    `phdRows` does not push `msAlongTheWayRow` at all: the report has no §4.5 along-the-way row.
    That is why the scenario runner grew `expectAbsent` (tests/scenarios.test.ts).
  - `categoriesRow` (§4.4.2) now also counts a PRIOR NOTRE DAME course, but only when its §5.2
    credit is actually transferred — `tier === 'definite'`, i.e. the student has recorded the
    approval — and only when the allocator gave it credit (over the cap = no credit = no group).
    Courses still waiting go in `awaitingTransfer`: named on the row, never counted, and the row
    reads `needs_dgs_review` instead of `unmet` where the approval alone would complete it.
  - (2026-12-29) `classifyTransfer` reads what an earlier Notre Dame course is ONCE, as `ndShape`, before any branch that may
    count it: `priorNdShape` for a listed course, the level floors (RT-048) for an unlisted one. A new branch must start
    from it too; the §5.2 branch once read the floors for a listed course only, and an unlisted 40000-level course from
    outside CSE waited there as possible credit (tests/prior-nd-level-floors.test.ts sweeps every kind of record).
  - `priorNdShape` (allocate.ts) gives a prior Notre Dame course its own Courses-tab verdict —
    `course_type` → pool, `level`, `counts_toward_*` — on top of §5.2's `transfer` cap. Applied
    only when `isNotreDameInstitution(c.institution)`: another university's course that happens
    to share a Notre Dame number is not the same course, and the sheet describes ND's catalogue.
  - `derivePriorMs` / `hasPriorGraduateStudy` (prior-nd.ts, pure): "Prior graduate study" now
    follows the coursework instead of being decided once during an import. Called from `setEntry`,
    from the bachelor's-term control and from the ND import. A prior ND graduate course dated in
    or before the bachelor's award term is NOT prior graduate study (a 4+1 senior's §3.5 course).
  - Below the 60000 level (DGS 2026-09-09): 40000- AND 50000-level CSE courses the sheet permits
    share ONE six-credit cap (`fourk`). An unlisted 50000-level course still counts nothing
    (decision Q19) — the permission has to come from the sheet. Cap wording changed accordingly.
  - Two re-filing holes closed: the manual course form and the external-slot import both call
    `reclassifyNotreDameCourses` now, as the ND import always did.

- **Is a transferred course a CSE course?** (2026-09-09; DGS: "CompSci, CompS, CS, CE, ECE, CSYE
  etc. all can mean CSE in fact".) §4.2 caps credits "taken from a department other than CSE" at
  nine wherever they were taken, and the app had no way to tell the department on a transcript it
  did not write, so transfers escaped the cap entirely. Now the SHEET says, in two places:
  `cse_subject_codes` (Parameters) lists the codes that mean CSE, and `is_cse override`
  (ExternalCourses, a checkbox since DGS 2026-12-07) makes one course a CSE course when ticked — it
  WINS over the list; unticked (FALSE, or blank) is no override and the list decides. The column was
  `is_cse`, yes/no/blank, until then; parse.ts still reads that header and its words (`no` = not CSE —
  the only way `isCse` is ever `false`), so the tests' `is_cse` rows keep their meaning. `ECE` is ON
  the list on purpose since 2026-10-04: the department reads "a department other than CSE" as
  "outside computing", so an ECE course is inside CSE whatever its topic; since the checkbox no box
  can rule a single listed course outside CSE (P4-data-6, 2026-10-12; DGS 2026-12-07). The published
  sheet writes an unticked box as FALSE on every row the checkboxes reach, so parseExternalTab skips a
  row whose only content is that FALSE. `isCseCourse()` in
  src/data/external.ts is the only place that decides; `subjectCode()` normalises "CompSci 537" →
  "COMPSCI" (`subjectCodes()` lists every reading: the whole prefix, its first and last part, and,
  last, one or two letters glued to the number after a word — "CAS CS505" → CAS, CS, DGS
  2026-11-03 — which the first reading drops, so "CSC I0400" is CSC), and reads a school:subject:course code's middle number ("16:198:507" → "198", Rutgers'
  Computer Science; the live list carries 198 and 332 (Rutgers ECE) since 2026-10-16 — a code of digits alone has none). A code the list does not name is OUTSIDE CSE (its silence is an answer), but a MISSING
  or BLANK parameter is no answer at all — `codeList` returns undefined for both, and classify()
  then holds every transferred course without a tick in its `is_cse override` box for the DGS (`cseUnknown`, since
  2026-10-03; before that it left the allowance off — corrected here 2026-10-07, P3-sheet-6). Notre
  Dame's own earlier courses keep being decided by `deptOf === 'CSE'`. (On 2026-09-09 the live
  sheet had 88 rows, 18 of them ECE then decided row by row; by 2026-10-14 it has 104, and ECE is
  CSE by code.)

- **§3.5 / §3.6 track notes** (2026-09-10; promised 2026-08-31 and never built). `src/engine/tracks.ts`
  (pure) recognises the two tracks this audit does not model from the coursework itself — §3.6 from a
  50000-level CSE course, §3.5 from a graduate-level Notre Dame course dated in or before
  `bachelorsAwarded` — and returns a program-specific note, since the handbook says different things
  to an MSCSE and a Ph.D. student about the same course. `AuditReport.tracks` carries them;
  `renderReport` put them ABOVE the dial as `.track-note` until 2026-09-27 — now a closed `<details class="track-note">` under the meters (DGS, clarity proposal 3) — deliberately not in the amber `.warnings`
  box: no verdict changes and nothing is wrong with the record. Nothing asks the student which track
  they are on. e2e: drive-app.mjs adds CSE 50501 and asserts the note, its position and its absence
  for the example student.

- **Notre Dame coursework taken as an undergraduate** (Graduate School via the DGS, 2026-09-10
  evening — this supersedes every earlier ruling on the bachelor's award term for ND courses). It is
  NOT §5.2 transfer credit: `classify` takes it down its own branch before the bachelors branch, it
  carries no `transfer` cap, and `sums.transfer` and the §5.2 row both exclude it (they test for the
  cap, not for `origin`). At 60000+ it counts in full; below that it draws on `fourk`, §4.2's six
  credits; below 40000, or non-CSE below 60000, it never enters the branch at all and keeps its old
  line. The one bar is `countedToward === 'both'`, and only for a Ph.D. student — no course counts
  toward three degrees. `CourseEntry.countedToward` ('bs' | 'mscse' | 'both' | 'neither') is asked of
  the student per course, in the coursework table, and only where it can matter: ND undergraduate
  coursework, for a student who holds an ND master's (`ndMasters`). Unanswered = counts nothing, amber
  — `buildExplanation` marks a "not counted yet" line pending even though it carries a satisfied core
  area, because the student, not the DGS, is the one who has to act. MSCSE side: cap `sharedbs`,
  constant `BS_SHARED_CREDITS_MAX` (a Parameters row until 2026-10-07), row `ms.cap.sharedbs`, pushed only when a course draws
  on it.
- **A 4+1's entry term** (DGS 2026-09-10). `inferEntryTerm` gained a rule between the "Student Type:
  New" marker and "the first graduate-level term": when a dated BACHELOR'S award exists and the
  first graduate-level term is at or before it — graduate coursework that began before the student
  was a graduate student, which is the 4+1 signature — the entry term is the first graduate term
  after the LAST dated degree. An along-the-way MSCSE (§4.5) does not match, since its graduate
  terms all start after the bachelor's degree, and its `alternative` is unchanged.
- **Choices the page makes for the student** (DGS 2026-09-12, red-team F1–F4). `autoSelect` in
  `app.ts` runs at the top of every render: an UNSET §4.4.2 group is filled from the categories
  row's `groupAssignments` (the coverage-maximising matching, in-progress courses included), and an
  "Undecided" §3.4 route from `inferMsOption` (mscse.ts); when it changed anything it saves,
  re-audits and toasts once (12 s). Only blanks are filled — a student's pick is never overwritten,
  so there is no render loop. In the engine, `matchDistinctGroups` treats a pin as a preference
  (`pinsIgnored`/`bestAssignment`); the qualifier umbrella takes the `phd.credits.nd` row as a
  condition; `allocate.ts` sends credit refused only by the `noncse` cap to the total
  (`overCapToTotal`), which `capRow` in context.ts reports as "over the cap — count toward the
  total-credit requirement only" — not a §5.2 transfer course's unless already posted (DGS 2026-10-27). Scenarios: phd-group-pin-is-a-preference,
  phd-qualifier-needs-nine-nd-credits, mscse-undecided-project-inferred, mscse-undecided-either-route;
  e2e pins both toasts (drive-app: un-assign CSE 60876; drive-transcript: add CSE 68902 undecided).
  `detailExcludes` in a scenario's `expect` asserts a phrase is absent.
- **The §5.2 box is conditional** (F5, 2026-09-12). `classify()` marks each transfer row
  `reviewed` (an ExternalCourses verdict, or a Courses-tab row for a Notre Dame course); app.ts
  renders the checkbox only when some reviewed transfer course exists and always renders the
  `.attest-note` rule beside it when any transfer course exists. Old saved files with
  `transferApproved` still load; with nothing reviewed the value simply has no control.
- **Credit systems** (F6, 2026-09-12): `CreditSystem` in data/external.ts is
  quarter | semester | trimester; the factors are the Graduate School's, in code since 2026-10-04
  (`QUARTER_CREDIT_FACTOR` / `TRIMESTER_CREDIT_FACTOR`, `creditSystemFactor()`; they were the
  Parameters keys `quarter_credit_factor` / `trimester_credit_factor` from 2026-09-12, now in
  `RETIRED_PARAMETER_KEYS`, which the sheet check reports as no longer read); the parser
  sets `quarterSystem` or `trimesterSystem`; the preview keeps `p.creditSystem` and the select
  `ext.preview.creditsystem`; the classified course carries `convertedFrom` for the line.

- **Only a 4+1's undergraduate graduate-level coursework earns credit** (DGS 2026-09-12, F7).
  `student.integratedBsMs` gates the undergraduate branch of `classify()` for 60000-level courses;
  `autoSelect` in app.ts infers it from a graduate-registered Notre Dame row dated inside the
  bachelor's degree; the radio lives in the standing card. `notTransferCredit` on a classified
  course keeps such rows (and F7's pre-entry course with no prior program) off the §5.2 row.

- **`report.reviewFlags`** (2026-09-12): notes for the DGS that are not about one course. Today one
  source — `undergraduateGraduateCourseworkFlag` (more than two counted undergraduate 6xxxx
  courses). The review card shows them as "Note —" lines and keeps its button active for them;
  `buildCombinedReviewRequest({ notes })` prints each as "Please also check: …" in the context.

- **Multi-campus systems** (2026-09-12): `src/transcript/campus.ts` lists the systems whose bare
  name is ambiguous; `withCampus` in the parser sets `campusSystem`/`campus`; the preview's
  `ext.preview.campus` select is required and writes the campus's full name into `p.university`.
  Do not add a school whose bare name means its flagship — the picker would fire on every
  Purdue transcript (University of Washington is the DGS's deliberate exception, 2026-09-13).
  CUNY (DGS 2026-10-10) lists all 26 colleges; an alias must name ONE college only (test every new
  alias against the other colleges' full names — `tests/campus.test.ts` loops over them), and each alias
  carries its institution word (a surname on a name line is no college). Only CUNY sets `firstNamedWins`
  (the header's first-named campus wins); every other system keeps list order, flagship first — do not
  flip that globally (a student named Martin moved Knoxville to Martin in review). A transfer-credit line
  names no campus (`TRANSFER_FROM_RE`); a name joins a system via the header only when it IS a campus's
  full name (Fordham's School of Law is not CUNY's).
- **The transcript gate** (DGS 2026-10-10, answer 4a): `parseExternalTranscript` returns no course and
  `notATranscript` for a TEXT layer with one course row, no transfer row set aside, no university (read,
  or a short `INSTITUTION_OR_RECORD_RE` line) and no `RECORD_FIGURES_RE` line;
  the upload shows W-CL421 and offers no OCR. Never widen it to scans (answer 2: a scan keeps every row),
  and a new synthetic test document with one row needs a university line, or it is gated.

- **The multi-cap order search is memoized, not factorial** (hotfix 2026-09-16). `bestMultiOrder`
  chooses the processing order for courses that draw on more than one cap; it used to enumerate
  n! permutations and froze the page at ten-plus prior-program courses. It is now a depth-first
  walk memoized on (remaining courses, cap rooms) with an optimistic bound; children in array order
  and strict-improvement replacement keep the first-best order identical (verified over 30,000
  random configurations). `tests/allocator-blowup.test.ts` fails in seconds if anyone brings the
  enumeration back.

- **The allocator since the credit-transfer review (2026-10-29; DECISIONS rows of that date).**
  Read `allocate()` with these in mind. (1) `plan(cc, roomOf)` is the ONE place that decides what a
  course takes — counted credit, the F1 `spill` (non-CSE credit the nine refuses that still counts
  toward the total, now charged to and limited by the course's other caps) and the refused rest —
  and both `take()` and `bestMultiOrder` call it; never compute a take anywhere else. The non-CSE
  cap is charged `counted`, every other cap `counted + spill`. (2) Every credit, room and sum goes
  through `exactCredits` (six decimals); `thresholdStatus` also allows a millionth. (3) Fill order
  per tier: bsShare 'both' first; then courses toward a requirement of their own (regular, the
  MSCSE project, the Ph.D. seminar courses) before total-only ones; within a group singles (sorted by
  `precedence`: posted credit, transfers, the program's own courses, then classify order) and then
  the multis by `bestMultiOrder`, whose objective is (credits the caps admit, then everything that
  counts, spill included) — that second figure is what makes transfer courses take the non-CSE
  nine first (DGS 2026-10-28). (4) §4.2's nine at Notre Dame and the MSCSE along the way are read
  from a SECOND pass over the Notre Dame courses alone (`notreDameOnly`, Ph.D. only), exposed as
  `ndRegular`/`ndResearch` and per course `ndRegularCredits`; a course a transfer pushed out of the
  nine says on its line that it still counts toward the credits at Notre Dame. (5) `candidate`
  on a CourseAllocation marks a §5.2 course the DGS has still to pick (unreviewed, or a held `yes`
  the cap has no room for): no card or request calls it "over the cap". (6) The retake rule reads
  Notre Dame's catalogue wherever a row is filed (`notreDameAttempt`), and same-term duplicates are
  decided by grade. (7) The "transfer recorded" tick covers a list of transfers
  (`transfer-recorded.ts`): use `transferRecordedFor(student, entry)`, never the attestation alone.
  (8) `bestMultiOrder` is exact but bounded (final check, 2026-10-29): courses plan() cannot tell
  apart are one TYPE (a state is how many of each remain; the first of a type goes first), a course
  that takes nothing at a state's rooms leaves the state (rooms only fall), the ceiling bounds every
  shared cap by its room plus what the courses not drawing on it take (and the nine bounds the total
  of the types that cannot spill) and — since red-team RT-160, 2026-12-10 — the semesters' maximums
  together (each semester's courses take no more than its room; a course draws on one semester at
  most), and past 20,000 states the rest go in their order —
  `tests/review-multi-order-blowup.test.ts` has the shapes that ran the page out of memory. Any new
  cap must keep "what a course takes never rises as rooms fall", or the pruning is wrong. (9) In the
  requirement group, a non-CSE course the nine has no room for AT ITS TURN waits for the total-only
  group (`waitsAsTotalOnly`), so research keeps a semester's maximum — unless the Notre Dame-only pass,
  which now runs FIRST (`ndPass`), counts it as regular credit: then it keeps its turn, and both passes
  refuse the same course. Since red-team RT-050 (2026-12-10) `feedsRequirement` keeps such a course in
  the requirement group even when the nine was already spent at the tier's start (transfer credit of an
  earlier tier, or posted credit) — it was put behind the research there and refused. Since red-team
  RT-272 (DGS 2026-12-11, Q23 option 2) the dual-degree nine follows that pass too: `nineShareOf` lets a
  shared course the nine refused there take no more of it in the main pass than it took there (both
  passes keep `firstIn`/`yieldTo`, so RT-053's "the nine goes first to what a requirement needs" decides
  the choice once), and the "still counts toward the regular-course credits taken at Notre Dame" clause
  is written only for a main-pass refusal by `noncse` or `transfer` (`tests/dual-degree-nine-one-choice.test.ts`
  sweeps 400 generated records). (10) A review item that can
  become a submitted transfer carries `decidesTransfer`; Next steps count only those. (11) A semester
  over §3.8's maximum keeps the courses that complete requirements (DGS 2026-10-31, question 12):
  `allocate()` is now a wrapper — `allocateOnce()` is the old body — and, given `opts.needs` (the
  sheet's minimums; audit.ts passes them, the MSCSE along the way's only when `alongTheWayWanted`),
  `keepWhatCompletes()` tries letting each counted course of a semester whose maximum refused credit
  yield (`opts.yieldTo`: it joins `waitsAsTotalOnly`, in both passes) and keeps a yield only when
  `needsCoverage()` — min(sum, minimum) per requirement at three certainties, plus the listed seminars
  counted — rises somewhere and falls nowhere; ties keep the most credit, then the course last in the
  record's order. So no requirement is ever traded for another. The yielded course's line adds
  W-CL641. Callers without `needs` (tests calling `allocate` directly) get the old allocation. When no
  yield helps (red-team RT-051/052, 2026-12-10: the freed room refilled in the usual order, so a sixth
  regular course or unneeded research ahead of the seminar or project took it), a REFUSED course of a
  cut semester is tried taking the room first (`opts.firstIn`, both passes: taken in its tier before
  `rest`'s groups), under the same test; yields are tried first so old records read as before. A course
  a room-first course pushed out gets the same W-CL641 words (`roomTakenFirst`). Since red-team RT-053
  the search also works on the nine shared with another degree (`givesRoomByNeed`: term caps and
  `otherdegree`); a course that gave way there reads W-CL786 ("the allowance went first …").

## The policy-compliance review's changes (2026-10-03) — what a later session must know

The review of 2026-10-02 (workflow; report at the artifact “Policy Compliance Review”, data under
`policy-sources/.review/`, git-excluded) compared the engine with the Graduate School's Academic
Code, the DGS Handbook 2025–26 and the 4+1 guidance. The DGS had the 8 fix-first and 53 conflict
findings applied, with 20 rulings of his own (`docs/DECISIONS.md`, 2026-10-03). The shape of what
changed, so nobody undoes it by accident:

- **Grades.** `Grade` has `'I'` and `'W'` (`grades.ts`: I is in progress until
  `incompleteDeadline(term)` = end of term + 44 days, then `incompleteLapsed` → provisional and a
  review ask; W earns nothing but is a registration). The ND import keeps W and I rows; `SKIP_GRADES`
  is AU/V/NR/X/NG. `isInProgress` is true for IP and I.
- **Classification flags** (`allocate.ts` `ClassifiedCourse`): `passFailGrade`, `afterAdmission` (since 2026-10-30 read by `admissionTiming`: at or after the entry term, or — for a Notre Dame MSCSE holder's course taken after the MSCSE began and before the Ph.D. began — later than the semester of the Ph.D. admission letter, `Student.phdAdmittedTerm`; in that semester `admissionSemester`, none given `phdAdmissionUnknown` = not counted yet and Your standing asks; `duringNdEnrollment` = `takenWhileEnrolled`, which keeps such a course out of `earlierTransferPrograms` whatever its hold), `noPriorProgram` (priorMs 'none' + a course from another university — held for the DGS, P1-transfer-eligibility-11), `cseUnknown` (a transfer the sheet cannot place inside or outside CSE — held, P1-transfer-eligibility-23),
  `nonDegree`, `ugToGrUnverified`, `interrupted`, `withdrawn`, `incompleteDue`, `incompleteLapsed`.
  `classify(student, rules, today?)` — `today` matters (lapsed Incompletes, readmission); the review
  builder takes it too (`coursesNeedingDgsReview(student, rules, today?)`; the UI uses the audit's
  `classified` through `coursesNeedingDgsReviewFor`). Transfer courses with any of the first two
  flags, a lapsed I or `interrupted` are **held for the DGS** whatever the ExternalCourses tab says
  (`heldForDgs` in the transfer branch; the §5.2 row's `held` bucket). The §5.2 row's cap wording (`capFor`) names the two cases no document caps: no prior program, and an unfinished Ph.D. elsewhere (`unfinishedPhd`).
- **Caps.** `CapId` adds `nondegree` (`NON_DEGREE_CREDITS_MAX = 12`, Academic Code §2.3 — a Graduate
  School number in code, like §3.5's six) and, per semester, `term:<termIndex>` (Academic Code §3.8:
  `SEMESTER_GRADUATE_CREDITS_MAX = 15` credits of 60000–90000-level courses in a fall or spring,
  `SUMMER_CREDITS_MAX = 10` of any course in a summer — DGS 2026-10-03, P1-residency-enrollment-c4).
  `overMaxTerms()` is pure (the milestones card reads it for the overload tick, `Student.creditOverloadTerms`);
  `registrationCaps()` attaches a cap to the audit's own classified courses of each semester over the
  maximum that is not ticked, so the courses entered first fill it. Residency's three graduate-level
  credits a semester (`GRADUATE_LEVEL_CREDITS_MIN = 3`, Academic Code §4.1) live in `residency.ts`. `allocate(classified, caps, { nonCseSpillsToTotal })` —
  true for the Ph.D. only (MSCSE non-CSE overflow counts toward nothing, §3.2 September text), and never
  for a course under §5.2's cap that the Graduate School has not posted (`untransferred`, DGS 2026-10-27):
  refused transfer credit is not transferred, so it counts toward nothing. `report.transferCredits[].counted`
  is the part on §5.2's cap (spill excluded); `restOver` names another cap that cut it, and
  grad-admin-request.ts `processingItems` submits only that part (`cappedCredits` + `cutBy`); `transferAmount` says it
  (“4 credits”, “1 of its 4 credits”) and `partReason` why the rest does not transfer (DGS 2026-10-28). The request's text and HTML carry no § at all (DGS 2026-10-28): `bare()` =
  `withoutCitations` on every heading, line, cell and action as they are drawn — add new strings through it. In each tier a
  Ph.D. course whose only cap is `noncse` (`yieldsToTransfer`) waits until the multi-cap courses, listed
  transfer-first, have taken the nine (DGS 2026-10-28: its overflow still counts, a transfer's does not).
  `fourk` is drawn by every level-4/5 course whatever its type; a listed row below level 4 counts
  nothing (`validate.ts` warns the DGS when such a row says it counts).
- **Prior Notre Dame coursework** (`classifyPriorNdUndergraduate`): no five-year window (DGS);
  a non-4+1's 6xxxx on the Ph.D. tab is provisional (`plainBachelorsApproval`, Academic Code §4.6
  last paragraph), still refused on the MSCSE (§3.5); `sectionThreeFiveApproval` (MSCSE: unshared
  junior-spring, or non-CSE); `ugToGrUnverified` (registeredLevel ≠ 'graduate' and not one of the
  shared pair → provisional, Graduate School 4+1 guidance); `bsPhdDoubleCount` (a 'bs' course inside
  the Ph.D.'s six is provisional until the DGS confirms). MSCSE courses on a Ph.D. record are
  Ph.D. coursework — one graduate program (DGS 2026-10-03); another ND department's master's is
  another program (`background.graduate === 'nd-other'` asks `finished`; priorMs completed/unfinished).
  Non-degree: `student.ndNonDegree` (asked only when a pre-entry ND graduate course is detected,
  `nonDegreeQuestion` in app.ts).
- **Ctx** (`context.ts`): `qualifierEntry` (the transfer term for `nd-mscse-transfer`, else entry —
  §4.4, §4.4.3, the seminars and the earlier-requirements box's third year use it, RT-261; one
  definition, `qualifierClockStart` in phd.ts, which the page's box asks too; §4.3/§4.5 use `entry`), `clockShift` (= leaveSemesters +
  accommodationSemesters), `covidCohort` (entry ≤ Spring 2020, from the entry term, no tick box),
  `timeLimitDate(ctx, years)`, `clockShiftNote(ctx)`. `timeLimitRow` takes `completedOn` — a
  completion after the limit → `needs_dgs_review` 'Eligibility at risk' on the row AND the limit
  row (audit.ts `completeOrLate` lets that row count as complete for `allMet`). Past the limit
  the row reads Cannot evaluate only on `others.onlyBlanksLeft` — every other counted row
  `completeOrLate` or `cannot_evaluate` (DGS 2026-11-03, “emails-2”; it was `anyCannotEvaluate`,
  any blank anywhere); otherwise Overdue, with its advice.
- **New rows / ids.** `phd.rcr` (CANDIDACY group; `milestones.rcrTrainingCompleted`) and
  `phd.dissertation.submitted` (`milestones.dissertationSubmitted`; `phdTimeLimitRow`'s
  `completedOn` = submission else defense). `milestones.researchQualifierFailed` (six-month
  remediation, §4.4.3). `attestations.transferRecorded` (the §5.2 row is met only with it; else
  'Graduate School approval pending'; and a credit-minimum row reached only with transfer credit
  it does not cover reads `needs_dgs_review` 'Met if the Graduate School approves' — decided on a
  second allocation without that credit, `Ctx.withoutWaitingTransfer`, never by subtracting it,
  DGS 2026-12-17); `attestations.qualifierExtensionSemesters` (a number;
  `qualifierExtensionGranted` is migrated to 1 by `state.ts`). `student.leaveSemesters`,
  `accommodationSemesters`, `readmittedTerm` (five-year gap → `interrupted` courses + warning).
  Optional display key `candidacy_form_deadlines` (DISPLAY_PARAMETER_KEYS; data/README.md).
- **Entry term.** Fall and spring only (`entrySeasonOptions`); a saved or imported summer entry
  reads as that fall (`state.ts`, `parse.ts` `fallFor`), with an early-start warning. The entry-term
  handler re-infers the MSCSE/other-program facts only while `student.background` is undefined.
- **Residency** (`residency.ts`): `fullTimeRecordsFrom(classified, student, floor)` is what both the
  engine and the standing card's Full-time terms fieldset read (the fieldset lists every fall/spring
  — and summers on the MSCSE — from entry to today). W/I count as registrations; only a SAME-term
  duplicate is dropped; a summer with any registration is full-time when the adjacent fall/spring
  was; a term in which every course was withdrawn (`withdrawnOnly`) is never automatic.
- **4+1 thesis/project credit** (P1-units-4plus1-17, DGS 2026-10-03): no refusal of a pre-bachelor's CSE 68901/68902 on the MSCSE tab any more — it lands in the project pool through `classifyPriorNdUndergraduate` like any 6xxxx course (fixture `mscse-4plus1-thesis-course-counts`).
- **Defense GPA gate** (P1-gpa-10): `defendedBelowGpaNote(ctx)` in `shared.ts` (next to `gpaText`; context.ts would make a cycle) — a dated `phd.dissertation.defense` or `ms.thesis.defense` with the GPA below `gpa_min` is needs_dgs_review with that sentence; `ms.project.report` is not gated.
- **MSCSE `yes` = pre-approval** (P1-levels-grades-credits-8, DGS 2026-10-03, revising 2026-10-02 (2)): `msBelowSixtyApproval` is gone; `approvalStatus` alone decides on both tabs, so a `yes` row below the 60000 level counts outright inside the allowance and only `adgs_approval` / `dgs_approval` rows carry the tick.
- **§3.6.1 guard** (P1-levels-grades-credits-4): the MSCSE refuses a CSE level-5 course in `classify()` and `priorNdShape` whatever the cell says; `validate.ts` warns about a cell that is not `no`.
- **Ticked approvals** (P1-levels-grades-credits-30): `tickApproved` is set wherever the course's own tick settled a case-by-case verdict (ND branch, transfer branch, prior-ND rows); the line builder, `capRow` and `approvalsRow` print the “as you ticked” label from it.
- **Credits as printed** (P1-units-4plus1-c7): `creditsAsPrinted` on a transfer whose effective credit system is unknown and `nd_credits` is unset; the line builder prints the note from the flag (the pending text no longer carries it).
- **Transfer marks** (P1-transfer-eligibility-7): `CourseEntry.transcriptMark` keeps the mark as printed when the student chose the letter; the line says so. A 4+1's counted 6xxxx undergraduate course carries `approvedNote` naming the sheet's yes as the Code's advance approval (P1-transfer-eligibility-24).
- **Unofficial transcripts** (P1-transfer-eligibility-16): `CourseEntry.fromUnofficialTranscript` is set by the external import when the PDF was marked unofficial; `unofficialTranscriptNote(courses)` in `email-html.ts` builds the one sentence the review request (`buildCombinedReviewRequest`'s `unofficial`), the advisor summary (`opts.unofficialNote`) and the Grad Admin request (computed from `student.courses`) carry.
- **Section chips with the handbook’s text** (DGS 2026-10-05): `sectionRef(ref, { className, dataKey })` in src/ui/section-ref.ts makes any “§x.y” chip a button with a hover/click panel. Its text comes from src/ui/handbook-text.ts, GENERATED by `npm run handbook-text` from the handbook PDF (headings are 14–18 pt lines; ligature items join; list items split). Never edit the generated file by hand. Re-run the script after the PDF changes; tests/handbook-text.test.ts compares SHA-256.
- **Admission-to-candidacy conditions** (DGS 2026-10-05): `admissionPolicyNotes` (phd.ts) lists every condition as `{ note, pageOnly: true }`; `whyFor` (advisor-summary.ts) drops page-only notes, so the emails carry the facts only. The verified source list (quotes, line numbers) is in DECISIONS 2026-10-05; re-run the sweep if a handbook edition changes.
- **Input-side "Relevant Policies"** (DGS 2026-10-05): `policyFold(key, …)` in form-helpers.ts wraps an input's policy hint in a closed selector (data-key `policy.<key>`); Your standing's selectors use it.
- **One card for OCE + RCR + admission** (DGS 2026-10-04): `phd.candidacy` and `phd.rcr` carry `mergedInto: 'phd.candidacyAdmission'` and `unscored`; report.ts skips their cards and puts their anchors on the parent; `candidacyAdmissionRow(ctx, { oce, rcr })` folds in their notes and the OCE's attention states. Emails list only the admission line. A card's `{ lead, items, fold }` part folds the items behind a selector (the specialization card).
- **One card for core knowledge; the report's groups** (DGS 2026-10-27). Unlike the OCE merge above,
  the three `phd.qualifier.core.*` rows are NOT merged in the engine: report.ts `coreKnowledgeCard`
  draws them as one card where the first stood, each area a `.req-area` sub-row carrying its own pill,
  facts and old anchor id (`req-phd-qualifier-core-os` …; app.ts's Coursework "Core: …" links and
  drive-app.mjs's link check depend on it). The card's pill and mark are `furthestBehind(rows)`'s
  (overdue → cannot evaluate → not yet → in progress → conditionally met → met; pinned by
  tests/report-layout.test.ts), except that the card is in progress when a course for any open area is under way; the deadline chip shows once while the open areas share it; the one
  fold holds each area's notes (a note all share once), a course link per area, the quote once and one
  "Does this look wrong?" line, whose mailto names `phd.qualifier.core` (the e2e check wants exactly
  one per fold). Sub-row heads are `.req-area-head`, not `.req-head`, so the mark and phone
  pill-column checks see one pill per card. The same day the groups changed in the ENGINE (so the
  emails follow): allowances are in Coursework (report.ts draws them after the group's requirement
  cards and folds those with status `not_applicable` — "Not used yet" — into `details.allowance-fold`;
  the advisor summary sorts them last in the section), the residency is in `BASIC_GROUP`
  (shared.ts), the time limit — pushed last by audit.ts — is the last row of Dissertation and defense
  / M.S. project or thesis, and there is no "Residence and time" group. The qualifier umbrella's
  first sentence counts §4.4's THREE parts (phd.ts `qualifierUmbrellaRow`: `qualifierParts` groups
  the core rows into one part, done when no area is open; an open core part names its open areas
  only when some are done — "core knowledge (Algorithms and Computer Architecture; §4.4.1)", the
  page dropping the "; §4.4.1"). The late note still names each area (`rowName`): each has its term.
- **Transcript-aware standing selectors** (DGS 2026-10-04, app.ts `transcriptGaps`, `fullTimeTerms`): with a `fromNdTranscript` row on file, an empty fall/spring is a gap (named in the leave question), never a research-only semester to tick.
- **Readmission under five years** (P2-dh-3.1-3.13-3/-4/-9, 2026-10-04; reversed DGS 2026-11-03): until 2026-11-03 a gap under five years marked the program's own earlier `nd` rows `beforeReadmission` (provisional, review-request ask, DGS Handbook §3.3). Since then nothing is held under five years — `beforeShortReadmission` and the `beforeReadmission` field are gone, the warning says the courses count — and ≥ five years stays `interrupted` (§5.5, ND and prior-ND rows). Any readmission adds a `Readmission:` review flag; “and which of my earlier credits stand” only after five years or more. An empty semester is never read as a gap.
- **Dual degree** (P2-ac-1-3-2, 2026-10-04): `Student.concurrentDegree` + `CourseEntry.sharedWithOtherDegree` add the cap `otherdegree` (nine, `DUAL_DEGREE_SHARED_CREDITS_MAX` — code, not sheet) in `classify()`'s outermost overlay `withSharedDegree`, ND rows only and only while `concurrentDegree` is true; without `attestations.dualPlanApproved` the course is provisional and its line leads “waiting for the Graduate School”. `otherDegreeCapRow` (shared.ts) builds `ms.cap.otherdegree`/`phd.cap.otherdegree`; `capRow` counts every counted credit for this cap (as for `transfer`). The standing checkbox has the key `standing.concurrentDegree`, not `attest.…` — the a11y driver's focus check clicks the first `attest.` box.
- **Status wording** (`status.ts`): `deadlineStatus` takes `extension.semesters` and `lateWording`
  (the candidacy row's late pass cites Academic Code §6.2.8, not a DGS extension).
- **Tests.** The scenario runner asserts `statusLabel` when a fixture pins it. 17 fixtures from the
  review (`phd-rcr-*`, `phd-transfer-awaits-graduate-school`, `phd-leave-shifts-clocks`,
  `phd-covid-cohort-extension`, `phd-qualifier-extension-semesters`, `phd-incomplete-*`,
  `phd-withdrawn-semester`, `phd-transfer-pass-fail-grade`, `phd-transfer-taken-after-admission`,
  `phd-nd-non-degree-before-admission`, `phd-nd-other-department-masters`,
  `phd-qualifier-clock-from-transfer`, `phd-readmitted-after-five-years`,
  `mscse-thesis-after-the-limit`, `phd-ms-along-the-way-gpa-gate`); `phd-nd-4xxxx-no-window`
  replaced `…-outside-window`. The e2e §3-leak check strips “Academic Code §…” and “DGS Handbook §…”
  citations before looking for the CSE handbook's §3.
- **Re-checking the report.** `policy-sources/.review/render_report.py result.json out.html`
  renders the artifact page from the result JSON; each finding carries `resolution`
  (`{status: fixed | ruled | updated | contradicts | open | out-of-scope, note}` — `updated` = a related change made the row's description stale, `contradicts` = for the DGS) and the page opens on the unaddressed view. The reconciliation inputs/outputs of 2026-10-03 are in the scratchpad's `reconcile/` folder (prompt, slices, outputs).
  Re-publish to the same artifact URL (STATE.md has it) rather than making a new one.
- **Rounds 3 and 4.** The renderer draws each red-team / blue-team round with `round_html(rd, num,
  table_id, …)` — round 4 (`round4`, table `t4`) above round 3 (`round3`, `t0`). A round's inputs and
  outputs are archived beside the data, outside git: `policy-sources/.review/round3-2026-10-05/` and
  `round4-2026-10-11/` (briefing, slices, the live sheet as loaded, `out/red-*.json`, `out/blue-*.json`,
  `out/judge.json`, `merge_r4.py`). When the DGS acts on a P4 id, set that row's
  `round4.confirmed[].resolution` (`fixed` / `ruled`, with a note), re-render and republish; an open row
  that needs a ruling carries `decisions` (question, options, `recommended`, `why`), drawn as a box.
- **The ADGS's MSCSE rule table** (`docs/adgs/`, 2026-10-11): one landscape page — requirement, handbook
  sentence, the app's reading, the DECISIONS rows — from `mscse-rule-table.json` through `make_table.py`
  (its docstring has the rebuild and the one-page check). Change a row there when an MSCSE rule changes.

## What the student sees first (DGS 2026-10-03 — a standing rule)

- **Result cards: facts only.** `requirementCard()` in `src/ui/report.ts` renders the row's FACTS (detail
  parts that are not `{ note }`), passed through `withoutCitations()`, plus "Courses counted"; the notes
  and the rule quote (`sourceName()` names the document) go in one
  `details.req-more` ("Relevant Policies" since 2026-10-04, was "Details"; `data-key="more.<id>"`), and what the
  course rules say in `details.req-why` (“Why?”, 2026-12-24), with the course-list link; a card without a “Why?”
  keeps that link in the first. In the engine, write an explanatory sentence
  as `{ note: '…' }` — `joinedDetail` joins it into `detail` like any part, so the emails and
  `detailIncludes` are unaffected. `noteOf()` (context.ts) turns the older " Note …." strings into parts.
  `tests/citations.test.ts` fails if a visible fact on any fixture still cites a section. Group
  headings drop their " — §…" on the page; the track notes carry a "Source:" line inside.
- **Uncommon inputs: `rareFold(key, question, hasAnswer, …)`** (`src/ui/form-helpers.ts`), open when the
  record already holds an answer (so nothing on file is hidden), `data-key="rare.<key>"`.
- **Citations name their document.** Write a bare `§x.y` only for the CSE handbook; write
  `Academic Code §…` / `DGS Handbook §…` for the Graduate School's (a bracket right after the name —
  "the Academic Code (§4.6)" — counts as named). `labelCitationsIn()` runs in `render()` after the
  first-mention and decider rules, on the course-rules page and on its table refresh; `copyDialog()`
  labels the three emails. Anything appended outside the root misses that pass and labels itself:
  the toasts (`toasts.ts`), the opening dialog (`app.ts`) and the earlier-degrees questions and
  dialog (`background.ts`) — a new dialog or pop-up must do the same. The decider rule spares
  "DGS Handbook" (decider.ts, first-mention.ts).

- **Staff checks (2026-10-04).** `src/data/course-checks.ts` guesses, from the course number and title, a ruling
  the DGS may not have meant: an undergraduate number on any course from another institution that could
  count (`yes`, case by case, or not in the tab yet — DGS, after IIT CS 455), and, on a `yes`, a title
  suggesting independent study, research, a thesis or a seminar. The parser warns on the row (sync log); `audit()` puts the student's own cases in
  `AuditReport.staffChecks`, which the review card adds to its notes beside `reviewFlags` and the
  credit transfer request prints first below the line. Warnings only — never a verdict. The review card reads
  `report.reviewFlags` (it used to recompute the 4+1 flag alone, which left later flags off the email).
- **OCE and admission to candidacy are two rows (2026-10-04, DGS: “two different things”).** `phd.candidacy` (§4.5) is the exam; `phd.candidacyAdmission` (Academic Code §6.2.9; DGS Handbook §3.22.3) lists its conditions as plain-string facts (OCE, four full-time semesters via `fullTimeTermRecords`, regular credits COMPLETE, GPA, RCR) and notes; both use `eighthSemester()` / `eighthSemesterNotes(…, row)` in phd.ts. The Graduate School’s 8 and 4 are code constants (`ADMISSION_DEADLINE_SEMESTER`, `ADMISSION_FULL_TIME_SEMESTERS`). `Milestones.candidacyAdmitted` (date field after the OCE’s; `MILESTONE_FIELDS` / `ROW_MILESTONE` in grad-admin-request.ts). Consumers key on the row ids and on the note “Every condition is met” (advisor-summary `actionItems`, grad-admin-request `candidacyApplicationDue`) — keep that wording or update both. Admission to-dos follow a DATED OCE (status met or needs_dgs_review), the dissertation pair a MET one. `RequirementResult.completedLate` marks a milestone whose only question is lateness against its own deadline; `completeOrLate` in audit.ts counts it done for the eight-year row. Missing dates read cannot_evaluate (admission dated without an OCE date; dissertation milestones dated without an admission), never Overdue/probation. Milestone dates in a loaded file go through `validMilestones` (state.ts). The email re-voicing drops “Enter the date … under Milestones” (`dropsFromEmail`); write engine sentences with “you” as a subject, never an object (“admits a student”, “you may have been placed”), or the emails read “admits I”. The OCE first-mention regex is whole-word (`\bOral Candidacy Exam\b`): the §6.2.9 quote’s “doctoral candidacy examination” matched without it. Tests: `tests/candidacy-admission.test.ts`.
- **Milestone deadlines (2026-10-04).** `AuditReport.milestoneDeadlines` (src/engine/requirements/milestone-deadlines.ts) gives each milestone date key its deadline — `due`/`point` phrases, `basis` with the §, ISO `date`, `state` — computed with the rows’ own helpers (`eighthSemester`, `qualifierDeadline`, `timeLimitDate`, exported for it). The Milestones card prints `deadlineText()` (src/ui/milestone-deadline.ts) beside each box (`datedField` in app.ts: label `for` the box, the deadline tied by aria-describedby). A new dated milestone needs an entry there and in the test’s key lists. Graduate School numbers live in code, never as Parameters keys (DGS 2026-10-04); README § A5b lists them — add a new one there.
- **Standing grounds and per-term GPAs (2026-10-04).** `Student.termGpas` (each graduate term’s “Current Term” / “Cumulative” GPA) is set ONLY by the Notre Dame import (parse.ts reads the “Term Totals (Graduate)” rows; nd-upload stores, Remove/Undo restore) and read by audit.ts for Academic Code §5.7.3/§5.8 top lines; research U grades come from `classified` (course_type research/project). The Graduate School’s numbers are the constants in audit.ts (README § A5b). The Ph.D. advisor’s `advisorTtt`/`advisorTtt2` answers live in Milestones (excluded from `MilestoneDateKey`); `advisorTttState` / `advisorReviewFlag` in shared.ts. The MSCSE thesis has `thesisDefenseFailed` (one retake by the end of the following semester, `endOfNextSemester`). A zero-credit row is quiet only when its Courses row says credit_min = credit_max = 0.
- **Routing an UNFINISHED requirement to the DGS (2026-10-04).** `needs_dgs_review` renders as “Conditionally met” (report.ts `STATUS_LABEL`) and counts in the headline’s conditional number, so it belongs only on a row that would otherwise be met — for a credit row, one the passed and waiting credits alone reach (`thresholdStatus`, red-team RT-059, 2026-12-10) — (or on a completion after a limit, with `statusLabel: 'Eligibility at risk'`). To send an unfinished case to the DGS, keep the row’s own status and add a note plus a `reviewFlags` line (audit.ts; pass it through `decisionWording` so the MSCSE says ADGS). Two cases do this: the MSCSE thesis readers (`Milestones.thesisReadersTtt`, `thesisReadersRouted` / `thesisReadersReviewFlag` in mscse.ts — a passed defense with “no”/“not sure” is Conditionally met, an unheld one stays In progress; asked on the thesis route only, behind the rareFold “Have your two thesis readers been nominated?”; unanswered changes nothing) and the summer-session-only seven years (`summerSessionOnly`, `SUMMER_ONLY_MS_TIME_LIMIT_YEARS`, `timeLimitRow`’s `longer` argument, `summerOnlyReviewFlag`; past five and inside seven the row is In progress against the seven; `msMilestoneDeadlines` counts an open route box against the seven too). `tuitionScholarshipNote` (context.ts, `TUITION_SCHOLARSHIP_LAST_YEAR`) is on the time-limit row only when the limit is due this or next semester or has passed — not earlier, or every email carries it. Tests: `tests/readers-summer-tuition.test.ts`.
- **Parameters cleanup (2026-10-04, DGS: “remove any rows that are not needed any more”).** There is no parked list any more: `PARKED_PARAMETER_KEYS` is gone, and the three keys it held (`ms_thesis_readers_min`, `candidacy_committee_additional_members_min`, `phd_senior_grad_credits_max`) joined the two credit factors in `RETIRED_PARAMETER_KEYS` (src/data/types.ts) — all five rows are deleted from the live sheet, and one that comes back draws “no longer read — <reason>; delete it”. To stop reading a key: move it from `KNOWN_PARAMETER_KEYS` to `RETIRED_PARAMETER_KEYS` with its reason, deploy, THEN delete the row (a required key missing from the sheet is an error in the deployed app until the new code is live). Tests: `tests/retired-parameter-keys.test.ts`.
- **Summer residency and seminar lines (2026-10-04, DGS).** `summer_fulltime_credits_min` (KNOWN, 6): `summerFullTimeFloor(program, number)` in residency.ts returns it for the MSCSE only, and `fullTimeRecordsFrom(…, floor, summerFloor)` counts a summer of that many registered credits on its own (not a withdrawals-only one) beside §3.6's `summerContinuing`; app.ts `fullTimeTerms` reads the same floor per render (the program can change under Reset). The MSCSE residency row reads cannot_evaluate without the key only when a summer with credits is the term that could count. Seminar lines: `allocate(…, { seminarCourseIds })` — audit.ts passes `phd_seminar_courses` on the Ph.D., none on the MSCSE — and `buildExplanationText`'s `fillsSeminar` decides “the research seminar requirement” vs “the total-credit requirement only”. Tests: `tests/summer-residency-and-seminars.test.ts`.
- **Graduate School steps (2026-10-04, DGS).** Grade `V` (grades.ts `isAudit`; allocate.ts sets `audited`, residency.ts and the credit sums skip it; parse.ts keeps V/AU as V). `shared.msCandidacy` (shared.ts `msCandidacyApplicationRow`, pushed by mscseRows and, after the along-the-way row, by phdRows; uncounted; `Milestones.msCandidacyApplied`; grad-admin-request `msCandidacyDue`; next-steps and advisor-summary key on the row's `unmet`). `Student.graduationTerm` → `AuditReport.graduation` (audit.ts; next-steps, grad-admin-request). The Milestones card asks it only when `AuditReport.graduationInSight` (audit.ts: Ph.D. once the OCE or a later milestone is dated; MSCSE once the definite + in-progress total reaches `ms_total_credits_min`) or a semester is already on file (DGS 2026-10-05). `attestations.timeLimitExtendedThrough` → context.ts `graduateSchoolExtension` / `timeLimitDate` (every reader of the limit gets it; `baseTimeLimitDate` is the unextended date; NOT folded into `clockShiftNote`, which also describes the eighth semester). `Student.integratedAdmitted` (background.ts asks it of an MSCSE 4+1; allocate.ts gates `bsShare === 'mscse'` extras on it). Tests: `tests/graduate-school-steps.test.ts`.

## Transfer credit already on the Notre Dame record (policy review round 3, P3-import-1 — DGS 2026-10-05, Option 1)

- **The data.** `CourseEntry.ndPosted = { term, credits, level?, institution? }` (types.ts `NdPosting`): the Notre Dame transcript's "Transfer credit accepted" block row — `term` is when the credit was POSTED (not taken), `credits` the hours Notre Dame recorded, `level` the record the block sits on (parse.ts now keeps a transfer row's level: the row's UG/GR column, else `courseSectionLevel` — never `levelFromNumber`). The ND import (nd-upload.ts) sets it on each block row it adds (undergraduate rows also get `degreeLevel: 'bachelors'`), or — when the other university's transcript already brought the course — on that row instead. `ndPostingOf()` (src/engine/nd-posting.ts) also reads a pre-2026-10-05 block row (`fromNdTranscript` + non-ND institution, no mark) as posted in its own term, level unknown.
- **The engine.** classifyTransfer: `posting?.level === 'undergraduate'` joins the bachelors branch (refused, own reason); any other posting goes to `classifyPosted` (allocate.ts) BEFORE the sheet verdict, the bachelor's-term, grade-floor and window checks and the after-admission / no-prior-program holds — none applies. Counted (`tier` definite, `effectiveCredits` = posted hours, `approvedNote`) unless held: level unknown or posted before `env.entry` (`ndPostingHeld`), or `cseUnknown`. A held row is `decidedCaseByCase` (the course tick) and settles on `dgsApproved`. `unreviewedCandidate` excludes postings (so held rows show their reason, not the candidate wording). transfer.ts: `recorded` is true when every counted transfer course is posted; posted rows are listed as a fact and never in `approvedForAll`. review.ts: counted postings ask only an open §4.4.1 core area; held ones ask the confirmation. grad-admin-request.ts never submits a posted course. phd.ts core knowledge treats a posting as passed (the block prints no grade: the row's grade is 'IP').
- **One course, one row** (src/ui/nd-posted.ts, pure). Since 2026-10-29 both imports pair through
  `pairBlockRows(rows, blocks)` — in src/engine/nd-posting.ts since 2026-12-10 (red-team RT-056),
  where the engine's `pairedBlockRows` (a stored or hand-typed record holding both rows) now calls it
  too, so a posting under a shared topics number goes to the row with its own title whatever the
  order of the terms or of entry; nd-posted.ts re-exports it: ONE row of the other transcript per posting (two postings of one
  course number — two topics courses — take two rows, the same title first, then the same credits,
  then `preferredTwin`); a posting with no free row keeps its block row; a row already carrying a
  posting is taken (the ND preview pairs as if the earlier import's marks were gone, as Add does).
  The engine does not warn rows that each carry their own posting as duplicates. Older notes:
  `twinOfBlockRow` (ND import: the block row is "already entered", its posting goes onto the twin at Add, ticked or not; a ticked twin is still not added), `absorbBlockRow` (other-transcript import: the new row takes the block row's posting, the block row goes), `blockRowBack` (removing that transcript turns a marked row back into the block row), `stripNdPostings` (removing the ND import takes its marks back; Undo restores them by index). Matching is `sameTransferCourse`: normalized course id + `sameUniversity` (folded names equal or one inside the other, word for word). External slots exclude ND block rows (`inSlot`). For records already holding both rows, classify() pairs them (`pairedBlockRows`): the other row carries the posting, the block row is `superseded` with "the same course as …".
- **Tests:** tests/nd-posted-transfer.test.ts; scenario phd-transfer-on-nd-record.json; e2e drive-transcript.mjs (the ND fixture's block row is Michigan EECS 58200, Banner 202620 = Spring 2027, counted as posted).
- **Notre Dame's official transcript as Parchment delivers it, a new student (2026-10-14; read structure-only with scripts/diagnose-transcript.mjs on the DGS's machine):** a portrait delivery cover ("How to Authenticate This Official Transcript"), then landscape record and legend pages read as one column. The university letterhead is an image, so the Notre Dame markers are "UNIVERSITY OF NOTRE DAME CREDIT:" and "NOTRE DAME Ehrs:". The record opens with label lines (name and "Date Issued", "Student ID", "Course Level: Graduate", "Program: PhD - … & …", "College:", "Major:"); under "Fall Semester 2026" an "IN PROGRESS WORK" heading, then rows `CSE   60111 X   Title   3.000 IN PROGRESS` — a one-letter cell beside each number (meaning not published; dropped), the mark in the grade column — an "In Progress Credits" line, a totals block of 0.000s and "**** END OF TRANSCRIPT ****" before the legend. parse.ts reads the mark (`IN_PROGRESS_TAIL_RE`, also "IP", and "IP" between credits and points), drops the letter cell only when the raw line shows a column gap after it, tests section headings only on lines that are not course rows, and skips everything after `END_OF_TRANSCRIPT_RE` until `RECORD_START_RE`. A "&amp;" in a shape the DGS pastes is the chat's escaping (bash-mode output arrives XML-escaped): the script masks a printed "&amp;" to "&aaa;". Fixture: tests/fixtures/nd-parchment-new-student-transcript.pdf (invented values, `ndParchmentNewStudentPages` in make-transcript-pdfs.mjs; `makePositionedPdf` takes `{ runs, width, height }` for a landscape page); ND replay corpus 8/8; e2e step in drive-transcript.mjs. The diagnose script prints the Notre Dame reader's verdict (rows by kind, levels, GPA read, degrees) and its warnings as counts — ask the DGS to run it when an import reads nothing.
- **Title-first numeric codes — Rutgers' undergraduate layout (2026-10-14; shape from the DGS's diagnose run):** rows `TITLE   SS   DDD   CCC   [SEC]   CR   [GRADE]   [FLAG]`. external.ts `titleFirstNumericRow` (module level) runs first in `leadCode`, on the cells BEFORE the stray-mark strip (which took a short title such as "LAB II" for a subject), and the lead carries the row's cells (`lead.titleFirst`): `titleFirstScan` fills title, credits and grade from them — never the loose-token scan ("TOPICS IN CS … B+" read grade S) — and the row takes no year from its line (a merged box's "MAY 2022"). Course id `SS:DDD:CCC` (the form `COLON_SUBJECT_RE` gives the official "16:198:507"). `namedTransferStarts` finds a block of another school's credit by its SHAPE only — a school line (`NAMES_SOURCE_SCHOOL_RE`), a bare term line, a title-first row with neither section nor grade; the reader's `'named'` block holds only rows of that shape, coded electives (`CODED_TRANSFER_ROW_RE`) and bare terms, and ends at the usual closers, a term line naming the record's own division (`termLineNamesOwnDivision`) or any other row. Never open it from a heading: two reviews (2026-10-14) showed heading-opened blocks hiding whole records of other layouts; PeopleSoft's "Transfer Credit(s)" keeps its `'table'` block. `transferScope` follows the named block; `guessUniversity` skips title-first rows. Pinned with an invented line list and the review's cases in tests/external-transcript.test.ts. **Then (2026-10-15)** the same record was refused in the DGS's browser as “still in progress” for its transferred rows, which the shapes cannot explain (a replica in the exact masked shapes reads cleanly in node and Chromium — DECISIONS 2026-10-15). `sectionedTitleFirstRecord` (three or more title-first rows with a section) makes the equivalent shape — and a coded elective ending in its credits (`codedTransferRow(flat, true)`, never a totals title) — a transferred row WHEREVER it stands, and `transferSourceLines` keeps the school named just above such rows out of `guessUniversity` (a name read from the transcript is LOCKED in the preview — external-upload.ts `uniLocked` — so a wrong guess is worse than none). `closingBachelorsDate` reads the record's closing line of only the bachelor's name and a month and year (cells, not a free-text match — the first version matched header lines such as “Bachelor of Science   Admission   August 2019” and master's lines) as the conferral, applied AFTER the loop: only past the last course row (`lastCodedRowLine` / `lastCodelessRowLine`) and before `legendStart`, only when `bachelorsConferredOn` is still unset, only on a finished record (no IP row, a final result in the latest term) and dated in that term or the next (`termIndex`), the latest date of the candidates (`closingBachelors`), none if one sat beside a forecast or status (`besideNotAwarded` → `closingVoided`); August is dated the 1st so `termOfDate` keeps it in the summer. `transferSourceLines` tests every cell with `NAMES_SOURCE_SCHOOL_RE` or `INSTITUTION_NAME_RE` (the guess's strong words, hoisted from `guessUniversity`), counts only lines with a number (bare terms passed over), and stops at a transfer heading (`TRANSFER_HEADING_RE`) so the issuer above one keeps its name; `transferScope`'s named block still holds a totals-shaped line (`CODED_TRANSFER_ROW_RE`, not `codedTransferRow`), as before. The diagnose script's main read is the app's own (`pdfToLinesNode(file, onPage, { standardFonts: false })` — the review ran pdf.ts in Chrome and WebKit and got exactly those lines; the default read keeps pdfjs's standard-font folder and with it glyphs the browser drops); it compares the dev tools' read aligned (a longest common subsequence), masks every script (anything else outside ASCII as ?), says when pdfjs cannot open the file, follows `slotRow`'s checks in order and prints the line index of each row without a final grade (whole-cell title, code at its boundaries, one match per occurrence): when an import fails in the browser but the shapes read cleanly, those lines say where. The official copy (2026-10-16) adds three shapes: a lone “.” in a cell of its own before a title (`titleFirstNumericRow` skips leading cells with no letter and no digit — never one with a letter or digit); a credit-hour prefix between the credits and the grade, “4.0   E   PA” (`CREDIT_PREFIX_RE`, the legend's E N G PN R J K M, skipped only when a grade follows — read as the grade, the E refused the record); and no closing degree line, so ANY own row without a final grade refuses it (a withdrawal counts as final since that day, `FINAL_STATUS_RE` in external-upload.ts). The fixture's titles, numbers and YEARS are invented — the diagnosis masks every digit — so never quote its “Fall 2019” or “MAY 2022” as the student's (a reply of 2026-10-16 did).
- **insideND’s current unofficial layout (2026-10-08, from the DGS’s redacted transcripts):** per term a “College   Major   Academic Standing” table, courses with a Level column, “Term Totals (Undergraduate|Graduate)”; a closing TRANSCRIPT TOTALS block with “( Graduate )” / “( Undergraduate )” lines; no degrees awarded, no program, no student type. A re-saved or redacted copy can carry one text item per glyph — `groupLines` joins touching single-character runs when they dominate a column. `ParsedTranscript.terms` holds each term’s level, college and major. Never read a real transcript except structure-only on the DGS’s machine (scripts/diagnose-transcript.mjs, scripts/sanitize-transcript.mjs).
- **UI review answers, group 3 (DGS 2026-10-09).** parse.ts `inferEntryTerm` (insideND path): with
  other-department graduate terms before the first CSE one, `alternative = { term, why, otherProgram: true }`;
  next-steps.ts and app.ts (`unfinishedOtherReading`) act on it once the earlier-degrees answer is
  `nd-other` + `finished: false`. nd-upload.ts: `takeNdImport(s)` / `putBackNdImport(s, snap, standing?)`
  are the one remove/restore; `applyNdPreview` calls `takeNdImport` first when an earlier import exists
  and its toast then carries Undo; the preview's duplicate check ignores `fromNdTranscript` rows.
- **UI review answers, group 2 (DGS 2026-10-09).** external-upload.ts `freshRecord` renders the one-line
  earlier-degrees fold (`earlier.answer` sets the module flag `answeringEarlier` and re-renders); every
  driver that answers the questions on a fresh record clicks `earlier.answer` first. The MSCSE
  project/thesis radios live in `milestonesCard` (data-key still `standing.msOption`). style.css phone
  block: `.req-head { flex-wrap: wrap }` + pill `margin-left: auto`; `.audit .scorehead, .audit > .meters`
  hidden (the `.summary-mobile` copy and the sticky bar carry the score).
- **UI review answers, group 1 (DGS 2026-10-09).** report.ts `contribSummary` reads `Contribution.kind`
  (`in_progress` | `waiting`, set in requirements/context.ts from the tier). app.ts `transcriptsCard`
  shows the Start-here badge/callout only while `fresh` (no imported row); `backgroundConsequence`
  gives the own-MSCSE one-liner unless `mscseSeparation` applies. external-upload.ts `shapeSamePlace`
  gates the one-university fold's auto-open. nd-markers.ts `headerOf` (text before the first course
  line) scopes the Notre Dame mentions; the issuer's own labels and URLs count anywhere.
- **Graduate answers the other answers rule out are hidden (DGS 2026-10-08).** background.ts
  `graduatePossible(v, partial, program)` is the one rule (4+1 option only for nd-cse without a "No";
  no regular-master's MSCSE after a "Yes"; MSCSE tab + "Yes" → only "No"); `graduateOptionsFor`
  filters the list in `graduateOrder`'s most-probable-first order for the situation (DGS, later
  that day; `wasInFourPlusOne` = the follow-up's Yes OR the `nd-4plus1` answer, which now sets the
  follow-up to Yes instead of clearing it — the follow-up is asked for every nd-cse answer, and
  `completeBackground` reads an old `nd-4plus1` record without it as Yes; "No" is ruled out after a
  Yes on the Ph.D. tab), `completeBackground` refuses a ruled-out answer, and `backgroundQuestions` builds every
  row (the drivers' data-keys stay) and `syncGraduateRows` hides/unhides them, moves them into that
  order and drops a ruled-out chosen answer on each re-render of the follow-ups. `.choice[hidden]`
  is the CSS.
- **The approval tick on undergraduate-time Notre Dame coursework (DGS 2026-10-08).** allocate.ts
  `classifyPriorNdUndergraduate`: `ticked = rule !== undefined && c.dgsApproved === true` clears the
  per-student approvals (plainBachelorsApproval, sectionThreeFiveApproval, admissionTermConflict,
  ugToGrUnverified, bsPhdDoubleCount); `dgsApprovalAsked` marks a course where any of them applies
  (before the tick) so `decidedCaseByCase` offers the tick (audit.ts `approvable`); `dgsTicked`
  puts the "approved by the DGS for you, as you ticked…" sentence on the line when the tick settled
  one and no case-by-case verdict is involved. review.ts drops the "count toward both" ask for a
  ticked course; the other asks come from the cleared flags. An unlisted course keeps no tick.
- **Next steps floats (DGS 2026-10-08).** report.ts `attentionList`: the section is `.attention.floating`
  (not when embedded) with a Hide/Show button (`report.nextsteps.toggle`, `nextStepsFolded` session
  memory; phones start folded) and its list in `#attention-body`; style.css fixes it bottom-right
  above the warnings box by `--float-warnings`, which app.ts `layoutFloats` sets from the warnings
  box's height after every render, on its Hide/Show click and on resize. Always fixed, like the
  warnings (an e942afe version that floated only once scrolled past was reverted with that commit).
  The warnings box has the same shape since later that day (DGS: "Use 'Hide' button for both"):
  `section.warnings[.floating][.folded]` > `h3#warnings-title` (+ `report.warnings.toggle` when
  floating) + `div#warnings-body`; `collapsedWarnings` (the warnings' text) remembers a fold.
- **UI review (2026-10-08).** focus-keeper.ts: a `setFocusAfterRender` target off screen is scrolled into view (ordinary renders keep the scroll); background.ts `renderFollowUps` re-focuses by data-key after rebuilding its boxes. Report card titles are `h4.req-title` (CSS keeps the old look). app.ts `asksWhichDegrees` is the one test for the which-degrees select and the Next-steps item (`needsAnswer` → next-steps.ts; any "not counted yet —" line also "needs your answer"). engine allocate.ts `ndUndergraduateCounting` is shared by classifyTransfer and the non-degree question. nd-upload.ts preview: `startUnticked` (taken at the first render) + `showUnticked` toggle; `preview.add.top` mirrors `preview.add`. report.ts `MS_FINAL` keeps the MSCSE thesis defense / project report off Next steps while their deadline is "upcoming". The contact card's phone/embed host is the footer's first child. Ten proposals that would reverse recorded UI decisions were put to the DGS, not done.
- **Earlier-degrees follow-ups sit under their answers (DGS 2026-10-07):** `placeFollowUps` (background.ts) moves each follow-up fieldset after the chosen option’s label inside the option list on every render; the boxes are built once, parked at the end of the questions, and only moved. A new follow-up needs a line there saying which answer asks it.
- **Two earlier programs; transcript gaps (DGS 2026-10-07, P3-prior-programs-3 (3), P3-ac-5a-5):** after classification, `earlierTransferPrograms` (allocate.ts) counts the programs the §5.2 courses come from; with two or more, each un-posted one is held (`twoPrograms`) — if the DGS later rules how the allowances combine, replace the hold with the rule there. The empty-semester reader now lives in the engine (src/engine/registration-gaps.ts; src/ui/withdrawals.ts re-exports it): `uncoveredRegistrationGaps` drives the audit’s warning and review line and the page’s selector, so the three cannot disagree.
- **A degree elsewhere beside the MSCSE transfer (DGS 2026-10-07, P3-prior-programs-2):** `background.alsoElsewhere` (with `finished`) exists only beside `graduate: 'nd-mscse-transfer'`. Every place that asks “was the earlier program at another university?” must read it too: `priorMsOfBackground` (prior-nd.ts), `priorSlotsFor` and `describeBackground` (background.ts), the standing sentence and `noEarlierNdProgram` (app.ts), and allocate.ts’s before-entry Notre Dame branch (`earlierElsewhere`). The engine’s caps follow `priorMs`, so they need nothing. Since P3-prior-programs-1 (a) the same question sits under `nd-mscse` and `nd-4plus1` too: `asksAlsoElsewhere` and `priorProgramElsewhere` (prior-nd.ts) are the one place that says which answers ask it. §5.2’s window for a student who finished the Notre Dame MSCSE counts back from the MSCSE’s first course (`ownMscseStart`, P3-prior-programs-4 (b)); with no MSCSE course on the record, a course outside the Ph.D.’s window is `windowStartUnknown` — held, never refused.
- **Two “keep as is” rulings (DGS 2026-10-07):** P3-hidden-inputs-1 (3) — the OCE date field in Milestones follows the OCE gate (`notStarted('phd.candidacy')` in app.ts), and anything waiting for the DGS keeps that gate closed; do not add an “Already passed the OCE?” selector or let waiting credits open it without a new ruling (the DGS weighed both and chose neither). P3-import-2 (a) — duplicate transfer rows are warned about, never held or dropped.
- **4+1 pre-bachelor’s graduate courses (DGS 2026-10-07, P3-fourplusone-1):** for a 4+1 MSCSE student, §3.5’s window (`semesterNumber(awarded, term) >= -1`) is applied in ONE place — the `sixk` filter of the bsShared selection in `classify` — so it limits only the courses shared with the bachelor’s; `classifyPriorNdUndergraduate` no longer refuses or holds an unshared course by term, by admission term, or for a junior-spring approval. It still holds a SHARED course while the award term is missing, asks the DGS about a non-CSE course, and refuses an unshared course when the student says they were admitted after the bachelor’s (“THE 4+1 ADMISSION TERM”). The three-degree warning is in audit.ts beside the UG→GR one. Do not put a term window back on unshared courses without a new ruling — the DGS reversed the 2026-09-11 one for them, and the 2026-10-04 admission-term one. The after-the-bachelor’s refusal has one exception (P3-fourplusone-2, option (2)): a row registered GR is not refused but carries `admissionTermConflict` — counted provisionally with its own approvalPending sentence, a warning in audit.ts, an ask in review.ts — because the GR registration and the answer cannot both be right.
- **Efficiency pass (2026-10-07):** three module caches — `normalizeUniversity` (data/names.ts since 2026-12-24), `canonicalCourseId` (data/assemble.ts), and the long-date formatters (ui/handbook.ts `LONG_DATE_UTC`, data/rules-date.ts `ndLongDate`). Each is safe only because its function reads nothing but its argument; if one ever takes a second input (a sheet value, a setting), drop or re-key the cache. The Grad Admin request is built once per render and passed to the card. **Tried and reverted — do not retry naively** (and then done differently on 2026-10-22, W1 + W3: reason (2) below is gone — a sheet sync renames no chunk since the snapshot is fetched, not imported — and reason (1) is respected: the parser is loaded only by click-time `import()`s, never warmed in the background; since 2026-12-24 the imports' own files load that way too, and the requests' emails once the page is idle or at the click: “What loads when”)**:** making the previous-university transcript reader (src/transcript/external.ts) a lazy chunk saves 45 KB of startup JavaScript, but a dynamic import that fails once (a network blip during a background warm-up) is cached by the browser for the life of the page, so every later PDF read fails; and the chunk’s file name changes with every sheet-sync redeploy (it imports the chunk that bundles data/snapshot.json), so a tab left open across a redeploy needs it fetched early. The reader in the startup bundle has neither failure. Render-loop cost is mostly the forced layout in `restoreFocus` after the full rebuild; cutting it means not rebuilding the page, which is out of scope for a pass that must not change the UI.
- **The stylesheet is four files (three on 2026-10-22, W4 — DECISIONS 2026-10-22; `style-preview.css` since 2026-12-24).** `src/style-base.css` = everything BOTH pages use (the `:root` tokens and the `@media screen { :root[data-theme="dark"] }` night-mode block, reset/base, masthead + theme switch, `.btn`, `.banner`, `.hint`, focus style, `.load-card`, `.contact-card`, `html.embed`, `.pill` + `.pill.small`, `.issue`, `.legal`, the print lists that name both pages' classes). `src/style-app.css` = the self-check page only (`.layout`, `.card`, `.req`/pills/dial/meters, `.warnings`/`.attention` floats, transcripts/`table.courses`, dialogs, toasts, `.next-step-ring`, simulation, the `#milestones` container query). `src/style-courses.css` = courses.html only (`.courses-page`, `.filters`, `.ov-*`, `table.course-rules`, `.sched-*`, `.course-pop`, `.legend`, `.cite` — the self-check's § chips are `button.chip-note`, not `.cite`). `main.ts` imports base then app; `courses.ts` and `courses-reviewed.ts` base then courses; Vite emits one sheet per chunk, so each page links the shared `citations-*.css` first and its own second — a page sheet's rule always comes later in the cascade than a base rule of equal specificity. **Where a new rule goes:** used by both pages, or unsure → base; self-check only → app; course-rules only → courses — and when a page-only rule must LOSE to a base rule of equal specificity (or vice versa), keep the order the way the three order-sensitive rules do (commented in place): `.courses-page h2` sits in base before the rule that must win; the ≤600 px 16-px input list is divided between base and preview, the print `padding-bottom: 0` list between base and app, with the same body, each half commented with the other. Proof recipe for any reshuffle: compare `npm run e2e` screenshots pixel for pixel against a run of the UNCHANGED build on the same machine (two runs of the same commit already differ by a 2–32 px scroll offset on several shots, the ring's animation frame, toasts, scrollbar thumbs and the stamp's "with local changes" when the tree is dirty) — a grep-settled placement is not proof: `.pill.small` is built as `pill s-${status} small…` and only the pixel check caught it. Dead rule noticed, left in place: `.req-title .cite` (the `.tabs` ones went on 2026-12-22). **A fourth sheet since 2026-12-24:** `src/style-preview.css` holds what only a transcript preview uses (`.transcript-preview …`, `table.courses.stack.edit …`, `.ocr-*`, `.import-warnings`, `.totals-doubt*`) and is not in the first load: `src/ui/preview-styles.ts` `previewStyles()` brings it, and both change handlers wait for it in the same `Promise.all` as `transcript/pdf.ts`, inside the same `try` — so a sheet that cannot load says what a reader that cannot load says. It comes after the app's sheet in the cascade (a preview's rule wins ties), also in the Print file, which copies the sheets the page has. A new way to open a preview must wait for `previewStyles()` too (tests/preview-styles.test.ts).
- **Batches E and B of the blue-team review (2026-10-22; DECISIONS 2026-10-22).** E — app.ts layoutFloats sets two classes on <html> BEFORE reading the heights into --float-warnings/--float-steps: `has-floats` (either box on the page) and `two-floats` (both open); style.css keys the toast stack's place (≥1121 px left of the boxes; below, lifted by the two variables) and the pair cap (25vh + 20vh, `@media screen` only) on them; embedded pages never get either class. `AuditReport.staleInProgress` (optional, `{ term, courseIds, nd }[]`) is set by audit() from classify()'s third field; allocate.ts exports `staleInProgressTerms` / `staleInProgressSentence` — the engine's warning text lives there and the step's in next-steps.ts: change both together; the UI builds the `grades.update` step from the groups, never by parsing the warning. next-step.ts CONTROL functions receive `(doc, step)`: 'grades.update' reads step.href to choose the Import button (#transcripts — the Transcripts card's new id) or the Coursework card. report.ts `repeatsPill(r, p)`, `firstSentence` and `attentionSentence(r)` are module-level, so the attention rows and the cards apply the same pill/citation rules. loading.ts: the card is aria-atomic=false with its counter and bar aria-hidden — keep any new timer-driven text inside it aria-hidden. e2e: drive-app.mjs `checkStaleGrades` (the example with two IP courses moved to last year's fall; stale-grades-warning/step.png), the toast-vs-boxes and pair-cap measurements; drive-a11y measures a synthetic toast against the boxes at 390 and 820 px; the simulation-embed shot now shows the warning (the simulated date is a later semester). B — render() calls `classify(student, rules, todayIso())` ONCE and computes `pending` once (W6); `requestCardArgs()` builds the cards' args per call; `mastheadTools(report)` builds the six tool controls whose closures live in app.ts and passes them as nodes to page-frame.ts `masthead(MastheadArgs)`; page-frame.ts also holds noticeStrip, snapshotBanner, diagnosticsCard, footer; request-cards.ts holds askDgsCard(args, pending, report) and askGradAdminCard(args, items, report) — all bodies unchanged, the args-object rule (passed per call, never captured) held; tests/simulation.test.ts pins request-cards.ts too (chip in both headings, no isEmbedded gate) and the two render() call sites. `src/ui/pdf-warm.ts` must stay a dynamic import at the Import click (its `?url` import is Vite's; Node's test runner imports the upload modules directly and cannot resolve it); it imports pdf.ts statically so the worker URL stays in the pdf chunk (one worker file in dist). Three pre-existing unused imports were noticed and left: app.ts backgroundQuestions, external-upload.ts sameUniversity, nd-upload.ts termOfDate. Merge note: B's worktree was cut from main, so its moved functions were re-fitted with A's, D's and G's edits by hand (commit e1a541b) — a worktree agent must `git reset --hard` to the session branch's HEAD before starting. Since 2026-10-25 (DGS) the stale-grades warning has a simulation variant (`staleInProgressSentence(g, true)`, no “Import again”); app.ts swaps it in after the audit through simulation.ts `simulationWarnings`, so the engine never knows the mode. Never pass `staleInProgressSentence` straight to `.map` — the index would land in the flag.
- **Efficiency round (DGS 2026-10-25, built 2026-10-26; DECISIONS 2026-10-26).** E1 — the rules start downloading from `<head>`: `src/data/head-start.ts` writes, at build, a few lines into both pages at the `<!-- rules-head-start -->` marker (vite.config.ts `rulesHeadStart`; the build fails if a page loses the marker — keep it ABOVE every stylesheet, a classic script after one waits for it to download). They start the five tab requests with the loader's exact options (`SHEET_FETCH_INIT`) and park `{ url, promise, controller }` per tab on `window.__cseRulesHeadStart`; `load.ts` `requestOnce` takes a tab's entry over once (`takeHeadStart` deletes it), forwarding the attempt's abort, so a hedge, a retry and "Try again" always ask afresh and nothing about hedging, deadlines or error reports changed. Only the five tab keys of sheet-urls.json are read (`RULES_TABS`; the file also holds the edit link). Measured, first screen median of five cold loads: 4G-like 714 → 407 ms, slow phone 2055 → 1879 ms (there the 200 KB script is the long pole). (Since 2026-12-29 the same lines also ask the page's own server, once: “What loads when”.) The e2e `checkHeadStart` (drive-app) asserts none left waiting, the first request before the app's script finished, and one request per tab when nothing was slow enough to hedge. E2 — no height reads in render(): app.ts `layoutFloats` keeps only the `has-floats` / `two-floats` class toggles and re-points a ResizeObserver at the two floating boxes (new elements each render); the observer writes `--float-warnings` / `--float-steps` only when a value changes (`setFloatVar`), so a re-render costs one layout, not two (re-render median 12.4 → 11.3 ms on the example record). The one layout the browser still needs now happens where the focus keeper restores focus — `focus()` tops the profile; that is expected, not a regression. Without ResizeObserver (older than the page's floor) it reads the heights as before. E3 — two click-only modules left the self-check's first download (213.2 → 202.3 KB gz; `npm run bundle-report` lists `parse-*.js` 6.0 KB gz and `advisor-summary-*.js` 7.4 KB gz): the Notre Dame transcript reader `src/transcript/parse.ts` is `await import`ed at the Import click beside pdf.ts (nd-upload.ts, and external-upload.ts's "this is a Notre Dame transcript" refusal), and Notre Dame's course-number rule `levelFromNumber` moved to `src/transcript/level.ts` (prior-nd.ts needs it every render; parse.ts re-exports it); the advisor summary loads at its button's click (app.ts `advisorSummaryButton`), and the two helpers the Grad Admin request needs every render — `whyFor`, `msLimitPassedClause` and their private helpers — moved verbatim to `src/ui/email-why.ts` (since 2026-12-24 a request's email is not built at every render either; `msLimitPassedClause`, which every render does need, is in `src/ui/words.ts`) (advisor-summary.ts imports them back and re-exports `whyFor` / `msLimitPassedClause`, so tests and scripts keep their imports). Keep it that way: a STATIC import of parse.ts or advisor-summary.ts from anything the page loads at start puts it back in the first download — check `npm run bundle-report` after touching either. `npm run replay` was identical.
- **Batches C, D, F, G of the blue-team review (2026-10-22; DECISIONS 2026-10-22, one row per batch).** C — toasts.ts `dismiss()` is the plain slot's take-down; app.ts passes it as `dismissToast` into NdUploadArgs and ExternalCardArgs; external-upload's `failSlot(slot, message, args)` takes the args. ExternalPreview lost `omitted` and gained `tuckIrrelevant` (set at creation when the transcript is single-level), `showOmitted` (the toggle) and `markIncomplete` (set by a refused Add; a new preview clears it); `keepRelevantRows` keeps every row and returns `omitted` only as a count for the "all left out" message; `previewBlock` computes `leftOut` live from `isBlockedRow`. The Add label is `addLabelOf(p)` and `refreshAddLabels(p)` rewrites both buttons on field change (the preview does not re-render on credits/grade/year/id changes). The earlier-transcript preview's Add handler is the local `addSelected(fromKey)` shared by `ext.preview.add` and `ext.preview.add.top`; the table has id `ext-preview-rows`. next-steps.ts `entryWithheld` mirrors app.ts's condition for the entry "Looks right" (phd, background undefined, how not admit-term) — change both together; next-step.ts CONTROL['standing.check'] has no `standing.bachelors.exact` fallback. e2e: drive-transcript.mjs `checkNoReadingToast`, the top-actions check, the OCR leg's left-out toggle and blank-credits refusal (shots external-ocr-left-out.png, external-ocr-incomplete.png); row counts there use `tr:not([hidden])`. D — the add-course form is a `<form>`: any new button inside `.course-form` must be `type: 'button'` or it submits; `add()` runs only from submit. The e2e types with `char` key events and sends Enter as keyDown with text '\r'; WebKit's datalist picker swallows Enter while its list shows, so drive-app.mjs blurs/refocuses the box on webkit/safari only. `lastEntry` (app.ts, beside `showFeeds`) is module state cleared in FOUR places — resetAll, the save.fileinput handler, enterSimulation, exitSimulation; a new path that replaces the record must clear it too. `datedField()`'s after-today line is derived at render time (id `after-today-<key>`, class `field-error after-today`, aria-describedby) — deliberately not an errorLine (role=alert would re-announce on every re-render). `labelWrap(label, control, hint)` accepts an HTMLElement hint. New shots: milestone-after-today.png, phone-milestones.png; drive-a11y's phone check fails if a visible fold summary is under 40 px. F — state.ts `recordHoldsEntries(student)` and `loadedRecordToast(raw, loaded, replaced)` (pinned in tests/load-file.test.ts; savedAt formatted with rules-date.ts `formatDateLong`); `selfCheckFileName(program, auditDate)`, `exportFile(student, auditDate, stamp?)`; the file input's Undo closes over the `previous` triple, clears refusedValues, then persist() + render() — not update(), so nothing is ringed; for outcome 'record' simulation is always undefined, so the Undo never touches the simulation key. e2e: the Undo assertion sits right after the first Ph.D. load in drive-app.mjs (the later M.S. load is over a reset record and can never show one); checkStamps asserts the dated file name. G — courses-page.ts `filterParams(f, defaults)` is the one filter→query mapping (filtersToUrl and the copy button); `listHref()` builds the copied address; `copyText()` is the clipboard chain; `canHover` is read ONCE at render from `matchMedia('(hover: hover)')`, so the e2e opens the page under Chrome's touch emulation (`Emulation.setTouchEmulationEnabled` — `mobile: true` alone does not turn hover off); `searchTimer` (W7) is cleared at the top of refreshTable; the search haystack includes the core-area CODE. sibling-links.ts `query?` is appended on the relative branch only; the app's embed e2e selector is `a[href^="./courses.html"]`. drive-a11y `checkTabletTap` skips on an engine whose wrapper throws the 'no translation' error. Residual: Chrome on Android focuses a tapped link, so the focus path can still open the card there.
- **Batch A of the blue-team review (2026-10-22; W1, W2, W3, W5 — DECISIONS 2026-10-22):** the two pages' first loads. (1) The rules' saved copy is fetched, never imported: vite.config.ts's `rulesSnapshotFiles` plugin emits `data/snapshot.json` (as committed) and `data/snapshot-meta.json` (src/data/snapshot-meta.ts `snapshotMetaOf`: `syncedAt` + `tabFingerprint` per tab, src/data/fingerprint.ts) at fixed names in `generateBundle`, and serves both in `configureServer` so dev, preview and dist agree; load.ts `snapshotMeta()` fetches the meta beside the tabs (8 s AbortController timeout; with the clock's answer since 2026-12-29, `siteAnswer()`) and `dateLiveRules` compares fingerprints (a failed optional tab counts as matching); `rulesFromSnapshot()` is async and runs only from the loading card's saved-copy button (loading.ts), whose failure line is W-CL529 and whose label is W-CL530 until the meta arrives. Invariant: the two files are fetched relative to `document.baseURI`, never imported — the sync Action commits only `data/snapshot.json`, and a snapshot-only change no longer renames a chunk (proved by rebuilding with one cell changed). Node consumers read the file from disk (tests/load-retry.test.ts, scripts/dev/ga-sample.mts, audit-impact, reproduce). The e2e drives the saved-copy path only when Google does not answer; `scratchpad`-style verification blocked Google with CDP `Network.setBlockedURLs` — a harness flag would make CI do it deliberately. (2) scripts/handbook-text.mjs writes `src/ui/handbook-text.ts` (HANDBOOK_SOURCE + HANDBOOK_INDEX, ids and titles) AND `public/handbook-text.json` (the sections); section-ref.ts `handbookText()` is one module-level promise started on the first chip mouseenter/focus/click, forgotten on failure so the next hover retries, and refused when the JSON's sha256 is not the bundle's; W-CL532/W-CL533 are the panel's loading and failure lines. The "new handbook year" recipe commits BOTH generated files (CLAUDE.md item 1, README B4). (3) `src/ui/review-request.ts` holds the builder (moved verbatim from external.ts's tail; `esc` from email-html.ts), `src/ui/email-html.ts` the three markers; app.ts imported the builder statically until 2026-12-24 (now `request-emails.ts` brings it: “What loads when”), while external.ts is reached only by the click-time `import()`s in external-upload.ts and is its own chunk `external-*.js`. (4) `npm run bundle-report` (scripts/dev/bundle-report.mts: raw + gzip per chunk, each page's first load from dist/*.html, per-source attribution decoded from the .map files; `--top N`, a chunk-name filter). Run it after a change that moves code and paste the two first-load totals into the commit message.
- **Banner’s wrapped titles, exam-credit terms and grade prefixes (DGS 2026-12-04).** external.ts:
  `titleContinuation` / `takeTitleLines` at readCourseRow’s end, and `openTitleRow` + `BANNER_RESUMED_RE`
  in the main loop for a title a page break cut — only where `bannerTotalsRecord` (an “Ehrs:” line):
  unrestricted, the replay read headings and notes into titles on eight other layouts. The
  trailing-comma refusal of 2026-09-26 yields to `wraps` there. `NAMES_EXAM_CREDIT_RE` /
  `namesTransferSource` keep Banner’s block open (the reader and `transferScope` alike).
  `LegendHints.gradePrefixes` comes from the key’s “X*   meaning” entries (`GRADE_PREFIX_ENTRY_RE`, letters
  that are no grade): `mark` → `mapGrade` reads the rest, `transfer` → `transferMarked` leaves the row out.
  Titles cap at 150 characters (was 90) — UTF-16 code units, cut with `sliceWhole` (src/data/unicode.ts) so
  no cut splits a character; a half character in a saved file is made whole on load, and every mailto
  link encodes `wellFormed` text (red-team RT-288: encodeURIComponent threw on half of one).
- **A course with no number is its university and title (DGS 2026-11-22).** src/data/external.ts `hasNoCourseId` (N/A, none, -, TBD, '' …) and `courseIdKey` (every “no number” is `''`). `findExternalRule`: no-number course → the index's `byTitle` (an unnumbered row first, else a numbered one when one number carries the title); numbered course with no row of its own → an unnumbered row of its title. `sameTransferCourse` (nd-posting.ts) compares titles for no-number rows (probes in nd-posted.ts carry the title); allocate.ts `differentCourses` skips the duplicate warnings for groups whose titles all differ; `isCseCourse` → undefined; review-request.ts pastes `N/A`; parse.ts repeats compare `courseIdKey`.
- **A course of another university is its id AND title (DGS 2026-11-07).** `findExternalRule(rules, university, courseId, title)` — the title is REQUIRED so every caller decides (pass `undefined` only where no title exists). Rows of one id are indexed together (`externalIndex` byCourse → ExternalRule[]); the row whose `normalizeCourseTitle(title)` equals the course's wins, else a blank-title row, else (no course title) a lone row. parse.ts's “repeats … last row wins” compares id AND title. review-request.ts `externalCourseKey` (university|id|title) keys the ExternalCourses rows and the A/B items; Notre Dame's own courses stay keyed by id (the Courses tab's key). Test rules that meant “a row for this course” use `course_title: ''`.
- **The next step after every finished step (DGS 2026-10-16 for the earlier-degrees Done; 2026-10-17 for every step):** src/ui/next-step.ts.
  - `pendingOn(root, steps, transcripts)` runs after every render (app.ts `render()` → `askedFor`). It lists what the page asks for: `import.nd` and `import:<slot>` (the transcripts still missing or skipped, `askedTranscripts` in missing-transcripts.ts since 2026-12-27 — less the second graduate row once the Master's or the Ph.D. row holds courses, unless the student said one of each; DGS 2026-10-27), `earlier.done` and `step:<key>` (each Next steps item by its `NextStep.key`, next-steps.ts `STEP_KEYS`, in list order).
  - app.ts `update(fn, { quiet, canFinish })` snapshots `askedFor` at a handler's first change. A `setTimeout 0` measures again after the handler's last render (the imports render twice) and calls `finishedIn` (`finishedBetween` + the skips, limited by `canFinish`). When something finished, `nextAfter` picks the first item still asked for after the earliest finished one in `ORDER`, else the first still open, and `showNextStep` runs. When an earlier-transcript row finished, the rows still asked for come first, in `ORDER`, then the Notre Dame transcript if it is still missing (`nextOrder`; DGS 2026-10-27: a Master's transcript imported first sent the student to the Ph.D. row, the Undergraduate row reached only after the Next steps list).
  - Items marked `waiting`, items with no `href` and inactive controls are never targets. `CONTROL` maps each key to its exact control (the earlier-degrees answers, "Looks right", the first unanswered `.countedToward`, `milestone.advisorName`, the faculty radios, the `attest.my-advisor-approved…` tick, `review.copy`, and each request step's own Grad Admin button — `gradadmin.transfer`, `gradadmin.qualifier`, `gradadmin.masters` since 2026-12-19); otherwise the card heading.
  - `showNextStep` scrolls, focuses, rings (`.next-step-ring`; the "Next step" tag is its CSS `::after`, alt text empty) and writes the message to toasts.ts `nextStepNote`, its own slot appended BELOW the action's own toast (the e2e reads the first `.toast`). One ring at a time. Since 2026-11-05 (DGS: "keep blinking until students perform that step") the ring pulses without end (`animation … infinite`; steady under reduced motion) and has no timer: `showNextStep` remembers the step and the student object it was shown on, and `keepRing`, called at the end of every `render()`, rings that step's new place again (no scroll, focus or message) while `askedFor` still has it — none while its control is inactive (a preview open) — and ends it once the step is done or `student` is another object (a file loaded, its Undo, simulation mode, Reset). e2e: `nextStepShown` checks `animationIterationCount === 'infinite'`; drive-transcript checks "Looks right" stays ringed through Import again and its Undo.
  - **Skip (DGS 2026-11-07).** A step the student skipped is saved on the record as its PendingId (`Student.skippedSteps`, UI only; state.ts `validSkippedSteps`). `pendingOn` still lists it — the page still asks, and importing into the row is a finished step — but app.ts passes `stillToDo(askedFor, skippedOf(student))` to `nextAfter` and `keepRing`, and `update()`'s check adds `skippedBetween(before, now, askedBefore)` to the finished steps, so the Skip click itself highlights the next one. Three rows offer Skip, inactive during a preview: the Ph.D. Undergraduate row and the empty graduate row beside one with courses, for a student with one of each (2026-12-27: one transcript may hold both) — external-rows.ts `skip()`, `ext.skip.<level>` / `ext.skipped.<level>`; and the Notre Dame row while a Previous row is on the page — nd-row.ts, `import.nd.skip` / `import.nd.skipped`. To offer Skip on another step: a button whose `update` adds that step's id.
  - **Plain `render()` never highlights.** Mark a change `quiet` when it finishes nothing of the student's: removals and their Undos (course, Notre Dame, earlier row) the program chosen in the opening notice, and the “Change” dialog's Save (DGS 2026-12-05).
  - **What a change can finish (DGS 2026-12-05).** The step check counts `finishedIn(before, now, skippedBefore, skippedNow, canFinish?)`; `update(fn, { canFinish })` limits it to the listed steps. The inline earlier-degrees answers pass `EARLIER_ANSWER_FINISHES` (`step:earlier-degrees` only): the completing answer still rings Done, but a row or Done an answer takes off the page is dropped, not done — counted as finished, it scrolled the page from the questions to the advisor box. A dropped step that was ringed just loses its ring (`keepRing`).
  - The opening notice calls `targetOf(document, 'import.nd', …)` itself.
  - e2e: drive-a11y's `nextStepShown(s)` (exported) after the notice (new record), the completing earlier-degrees answer (→ Done), Done (→ first row), the advisor named (→ the tick) and the tick (→ wraps to the empty undergraduate row); drive-transcript after the Notre Dame Add (→ "Looks right"), the first Master's Add (→ the empty Undergraduate row, its W-CL1217 notice inside the ring) and the combined Add (→ the review request, not the empty Ph.D. row); no ring after a file load (example-record.mjs) or an Undo.
- **"Load example" removed (DGS 2026-10-17).** state.ts `dropExampleRows` runs in `validateStudent` (`LoadCleanup.exampleRowsRemoved`; loadLocal and simulation.ts `routeLoadedFile`/`loadSimulation` pass it through — `importFile` was deleted as dead on 2026-10-22, W10). It takes out rows flagged `fromExample` and, only then, the example's advisor (2026-09-10, "Prof. Example", faculty "yes") and approval tick where they still hold those values. It always strips `fromExample` / `isExample`, which are no longer in types.ts. app.ts shows W-CL528 (`exampleRowsRemovedNote`) once, via `notice`, and saves through `persist()` (the D2 invariant: `saveLocal` only there). The e2e's mid-degree record is scripts/e2e/example-record.mjs (`exampleRecord`, `loadExampleRecord` through `save.fileinput`); scripts/dev/ga-sample.mts takes a scenario file.
- **Unofficial transcripts — informal review only (DGS 2026-10-16):** `unofficialTranscriptNote(courses, audience, decider)` words the emails' note per reader ('review' | 'gradAdmin' | 'advisor'); `unofficialTranscriptSlots` names the transcripts; external-upload.ts `unofficialWarning(program)` (the preview) and `unofficialSlotNote(program)` (the row, `ext.unofficial.<slot>`); `ProcessingTransfer.unofficial` drives the Grad Admin card's hint (`gradadmin.unofficial`). Never a block: an unofficial row counts and transfers as before. Fixture tests/fixtures/external-unofficial-transcript.pdf (make-transcript-pdfs.mjs) — the e2e's own Purdue fixture is OFFICIAL.
- **Review card always shown (DGS 2026-10-16):** `askDgsCard` no longer returns null; `idle` (no pending course, no review flag, no staff check) gives the “0 courses” chip, the one-line hint, the `.is-idle` neutral accent and an `inactiveButton` with the reason. e2e: drive-app checks the idle card right after “Load example”; the waits that used the card's appearance as a signal wait for `#dgs-review .cid` instead.
- **Grad Admin request — major events only (DGS 2026-10-15; superseded 2026-12-19 by “The Grad Admin's three requests” below — `count` now counts ready requests, `candidacyApplicationDue` and `forTheRecord` are gone):** `processingItems(...).count` counts the major events alone — transfers still to submit (`toProcess`, empty once `transferRecorded` is ticked), `qualifierFormDue`, `msAlongTheWay`, `candidacyApplicationDue`, `msCandidacyDue` — and the card's button is active only when it is above zero; `lines` lists exactly those (over-cap courses shown, uncounted, as before), `forTheRecord` is the one hint line for what goes along (milestone dates, recorded transfer credit, the standing tally). `actions` (the email's numbered list) is the major events only; `gradAdminRequest` lists every entered milestone under “Milestone dates, for the record” because rows such as `shared.msCandidacy` are not in the standing list. A new milestone field is minor by default; a new Grad Admin action must be added to `count`, `lines` and `actions` together (and to the advisor email's `gradAdmin` list, which already holds exactly the five). Tests: tests/grad-admin-major-events.test.ts; e2e drive-app (the example: inactive, then the qualifier form) and drive-transcript (the ND import makes the qualifier form due).
- **Round 3 no-decision batch D2 (2026-10-07):** the processing request’s transfers come from `processingItems`, which now drops anything with `approvalPending` and reads the allocator’s counted credits from `report.transferCredits` — never list a transfer from the classification alone, or a held or over-cap course is submitted again. A university name read from an official transcript stays as printed: Georgia Tech’s “GEORGIA INSTITUTE OF TECHNOLOGY OFFICIAL DOCUMENT INFORMATION” is its name on the sheet too (DGS 2026-10-07, reverting P3-sheet-1). The DGS made it a rule the same day (CLAUDE.md hard constraint): no ExternalCourses `university` cell is ever altered, by an agent or the DGS, and the reader must keep reading the names the sheet lists — before changing `guessUniversity` / `stripRecordWords` / `normalizeUniversity`, check that every name in data/snapshot.json’s ExternalCourses tab still reads and matches the same; tests/external-transcript.test.ts pins Georgia Tech’s.
- **Round 3 no-decision batch D1 (2026-10-07, engine):** rows merged into another card (`mergedInto`) are hidden from the headline but still requirements — the time-limit check reads them; never filter them out of a completeness test. A Notre Dame row the engine files as pre-bachelor’s coursework (`notTransferCredit` without `nonDegree`/`ndBeforeAdmission`/`ndMastersCredit`) is the undergraduate career in review.ts and never reaches the processing request’s transfers, whatever `degreeLevel` the import gave it (a GR row reads `masters`). A Parameters row whose number is also the Graduate School’s minimum is listed in `GRADUATE_SCHOOL_FLOORS` (params.ts) — add a row there when one is added. A missing cap limit is `undefined`, never `?? 0`.
- **Round 3 no-decision batch C (2026-10-07, emails):** an email to-do that depends on WHY a row needs review reads a structured flag (`courseworkReview`, `passedLate`, `forfeitReview`, `completedLate`), never the note’s words. Engine notes may end in a page instruction (“…; enter the date under Milestones once …”): `whyFor` cuts it via `withoutPageForm` and drops any statement still naming Milestones — tests/email-page-form.test.ts runs every scenario’s advisor email. The review request takes its greeting’s title as `decider`; do not run the built email through `decisionWording` again (a course’s deliberate “DGS” would become “ADGS”). The emails’ prior-study line is `priorStudyLabel(student)`, not `PRIOR_LABELS[priorMs]`.
- **Round 3 no-decision batch B (2026-10-07):** the MSCSE tab’s DGS→ADGS rewrite skips the DGS’s own dated rulings — one regex, `DECIDER_DGS` in decider.ts, used by the engine’s `decisionWording` and the page’s `applyDeciderRule`; change it in one place or the two rewrites disagree (tests/mscse-no-qualifier.test.ts guards the page). The time-limit row’s Met sentence takes `mastersApplicationOpen` from audit.ts, set on MSCSE records only. The glossary reads the summer floor from `AuditReport.summerFullTimeCredits`, never a literal 6. A two-semester leave maximum is cited to CSE §5.7, not Academic Code §5.1 (Appendix A.2 gives the Spring 2020 cohort three).
- **Round 3 no-decision batch A (2026-10-06):** capitals headings in copied emails go through `upperHeading` (email-html.ts) — never `.toUpperCase()` a heading that may carry “Academic Code” or “DGS Handbook”, or the label check (case-sensitive by design) adds “CSE”. A CSE section written after a Graduate School section must say “CSE §…”: `CONTINUATION_BEFORE` reads “Academic Code §6.1.8; §3.4” as two Code sections.
- **P3-emails-2 (DGS 2026-10-06):** `coursesNeedingDgsReviewFor` tags each ask on the way out (`tagged`): `rulings` = `decide` minus `SHEET_QUESTIONS` (COUNTS, CORE, GROUP, TRANSFERABLE, their “row is blank” forms, IS_CSE); `replyNeeded` = rulings present. A new sheet column’s question must be added to `SHEET_QUESTIONS`, or it will be asked as a ruling. buildCombinedReviewRequest reads `rulings` (falling back to the old “for me” match for an ask without them).
- **P3-emails-1 (DGS 2026-10-06):** `actionItems(report, transfers?)` / `AdvisorSummaryOptions.transfers` = `{ courses, recorded, firstSemesterDone }`; app.ts fills it from `processingItems(...).transfers` and `firstSemesterComplete`. The “approved by the DGS” reason branches (advisor-summary loop, `signOffActors`) are gone — a decided course has no pending reason.
- **P3-dh-front-1-2-2 (DGS 2026-10-06):** `SignOffActor` gained `graduateSchool`; `signOffActors` first matches `DUAL_PLAN_REASON` (the dual-plan prefix, then any real ask after “; ”, routed on its own). allocate.ts `dualPlanOnly` (set when the dual overlay is the only wait) keeps the course out of review.ts. The Approvals row’s DGS-answer note is gated on `anyDgs`.
- **P3-dh-front-1-2-1 (DGS 2026-10-06):** `conferralTerm(iso)` (term.ts) is for Notre Dame DEGREE dates only — January → previous fall. Every Notre Dame conferral date goes through it (parse.ts inferEntryTerm ×5, prior-nd.ts ×2, nd-upload.ts bachelorsAwardFrom, program-history.ts awarded); `termOfDate` stays for today, course dates and external transcripts. A new reader of a Notre Dame degree date must use `conferralTerm`.
- **P3-dh-3.14-3.20-4 (DGS 2026-10-06, (b)):** `firstSemesterComplete(student, entry, todayIso)` → `{ done, byEarlierProgram }` (allocate.ts) replaces `semesterNumber(...) >= 2` in classifyTransfer and transfer.ts; “finished earlier ND program” = `ndMasters` set, or `background.graduate === 'nd-other' && finished`.
- **P3-dh-3.14-3.20-3 (DGS 2026-10-06, option (c)):** classifyTransfer’s branch right after the no-earlier-program one: Notre Dame, not bachelor’s, no `ndMasters`, `background.graduate === 'elsewhere'` → `notTransferCredit` + `ndBeforeAdmission` + provisional with the reason; review.ts adds the twelve to `policyAsks`; app.ts `noEarlierNdProgram` drives the group word and paragraph. The 2026-10-03 non-degree question (`ndNonDegree`) is unchanged.
- **P3-dh-3.14-3.20-2 (DGS 2026-10-06):** audit.ts `gpaTerms` filters `compareTerm(t.term, entry) >= 0`. Scenario fixtures can now pin report warnings: `expectWarnings` (substrings some warning contains) and `expectNoWarnings` (tests/helpers.ts, tests/scenarios.test.ts).
- **P3-dh-3.14-3.20-1 (DGS 2026-10-06):** app.ts `backgroundConsequence` → `ndOtherUnfinishedSentence(unfinished, finished)`: §5.2 wording only when a transfer-origin Notre Dame non-bachelor’s course exists (a separate earlier admission); otherwise the program-transfer sentence. background.ts’s finished-question legend branches on `state.graduate === 'nd-other'`. Text only.
- **P3-dh-3.1-3.13-3 (DGS 2026-10-06):** `AuditReport.graduation.incompletes` = Notre Dame courses graded I in `graduationTerm` (audit.ts, beside the registration check), with a warning; next-steps.ts puts the “made final” step first and drops the Roll Call “you are registered for it” step while any exist; grad-admin-request.ts words the semester line around them; classify’s Incomplete overlay sets `incompleteInGraduationTerm` for the course line.
- **P3-dh-3.1-3.13-2 (DGS 2026-10-06, option (b)):** `transcriptGapSemesters(student, todayIso)` (withdrawals.ts) loops `first + 1 … max(last − 1, now)`; app.ts `transcriptGaps()` calls it. In `clockFields` the medical-leave count and its slot pickers are no longer gated by `leaveAsked` — only the readmission field is; the no-sign summary and legend name the medical leave. Since 2026-11-05 `clockFields`, `probationField` and `dualDegreeField` sit inside one `specialSituations()` selector ("Special situations?", `rare.special`, class `special-situations` — the inner ones indented 18 px): open when the clocks fold is (a transcript gap or a leave semester to place), its summary listing what the three have on file (`clockOnFile()` shared with the clocks fold's own line).
- **P3-dh-10-2 (DGS 2026-10-06):** review.ts’s prior-ND unreviewed branch sets `transferRow` (no policy asks, not bachelor’s, not own-MSCSE, eligible, a `transfer` cap, no ExternalCourses row) and drops the emailed recommendation; transcript/external.ts `reviewRequestCourses(pending, slotLabel)` (was inline in app.ts) adds those courses to the ExternalCourses rows under `NOTRE_DAME_ROW_UNIVERSITY` and keeps them in the Courses-tab list only while that tab lacks them. allocate.ts: `decidedCaseByCase` returns true for a transfer-origin course with a `transfer` cap and a case-by-case verdict (the Notre Dame one now included); `classifyTransfer` falls back to the UNIVERSITY OF NOTRE DAME row for any Notre Dame spelling.
- **P3-dh-3.1-3.13-1 (DGS 2026-10-06):** src/ui/withdrawals.ts — `withdrawalSemesters(student)` (ND transcript records only; from the entry term on; every non-audit ND row W → 'W', every row F → 'F'; only when a later ND fall/spring exists) and `withdrawalQuestion`. app.ts `clockFields`: `leaveAsked` and the open-by-default `gapUnanswered` include them (a readmission answers it, a leave count does not). Engine residency notes (mscse.ts, phd.ts) mention the readmission.
- **P3-cse-5-6-3 + the DGS’s five-year caveat (2026-10-06):** allocate.ts `mscseSeparation(student)` (Ph.D., `ndMasters` set; last MSCSE term = the award term when set, else the latest `isOwnMscseCoursework` course — since 2026-10-31 (question 7) a Notre Dame course dated after the award is not `isOwnMscseCoursework`, and `classifyTransfer` holds it as `ndBeforeAdmission` + `afterNdMastersAward` (its line, its review ask) before the own-MSCSE path; five years by `ACADEMIC_CODE_FORFEIT_YEARS`, measured like `forfeitureBoundary`). The classify overlay `withInterruption` sets `interrupted` + `mscseSeparated` + provisional on each own-MSCSE course (a readmission gap wins if both apply), so every `interrupted` reader (core rows’ forfeit path, categories’ `fromBeforeGap`, transfer held reasons, review.ts) handles it; `mscseSeparated` only changes the words (review.ts asks, the course line drops “counts in full”). audit.ts adds the warning and a review flag. app.ts: `ownMscseSentence()` on the standing card and above a prior-ND group when `holdsOwnMscse()`.
- **RT-271 (DGS 2026-12-11, Q10 (c)):** allocate.ts `mscseInterruption(student)` finds five years or more between two consecutive terms of the own MSCSE’s coursework, both read from the Notre Dame transcript (`fromNdTranscript`); a hand-entered row between them breaks it and a hand-entered record infers nothing. Nothing is held: audit.ts adds a warning and a review flag unless `mscseSeparation` applies or a `forfeitureBoundary` after it already holds those courses, and reports `mscseInterruption` so the Approvals card offers the `mscseBeforeInterruptionStand` tick (page-decisions.ts `mscseInterruptionTickOffered`), which ends the review flag.
- **RT-116 (DGS 2026-12-11, picks):** in classify’s retake rule a Notre Dame number whose rows ALL carry a title, one term holding two different ones, is a topics number (`topicNumbers`): `byId` keys it by number and normalised title and `retakeKeyOf` finds a row’s key, so two topics in one term both count and a later row of one title is that topic’s retake. One untitled row keeps the number one course.
- **RT-060 (DGS 2026-12-11, Q6 (a)):** whether an unfinished earlier program was a Ph.D. is ONE engine test, allocate.ts `unfinishedPhdEarlier` — the earlier-degrees answer where the page asks it (`asksElsewhereDegree`, now the engine's; background.ts delegates), else a transfer row filed at the Ph.D. level (unanswered, or “Both a master’s and a Ph.D.”). It feeds classifyPosted's `noStatedLimit` (posted credit in full), the transfer card's `unfinishedPhd` and program-history.ts `unfinishedPhdElsewhere` (the standing card, the emails). The engine reads `elsewhereDegree` for this and nothing else.
- **RT-061 (DGS 2026-12-11, Q7 (a)):** `earlierTransferPrograms` keeps the levels it sees per university; one whose §5.2 courses are filed at both `masters` and `phd` is two programs (“a master’s at X”, “a Ph.D. at X”), so the twoPrograms hold applies; a row with no level makes no third, and Notre Dame stays one. background.ts `finishQuestion` asks “Did you finish both?” (`finishHint`: No if either one was left) after “Both a master’s and a Ph.D.” (“One of each” until 2026-12-27); `describeBackground` prints “(not both finished)” / “(both finished)”.
- **RT-030 (DGS 2026-12-11, Q5 option 1):** status.ts `COMBINE_ORDER` is unmet, cannot evaluate, in progress, waiting for the DGS, met — in progress outranks waiting wherever parts combine (the qualifier card), as thresholdStatus does for credit rows (RT-059), report.ts `behindRank` for the core card and phd.ts's core-line `RANK` (not yet, in progress, waiting).
- **RT-043 (DGS 2026-12-11, Q13 (c)):** shared.ts `nonTttCoAdvisor` (both advisors on record, one Yes and the other No/Not sure, either way round, where `advisorTttAsked`) adds a note to the Met advisor row and audit.ts pushes `coAdvisorReviewFlag` (“Co-advisor’s approval: …”) — deliberately not matching next-steps.ts `ADVISOR_FLAG`.
- **RT-183 (DGS 2026-12-11, Q9 option 2):** app.ts's save card says the browser may clear the record (W-CL946); drive-app.mjs's privacy check fails on “never expires” or a missing “your browser clears its saved data”.
- **RT-127 (DGS 2026-12-11, Q15 option 1):** external-upload.ts `bachelorsEstimateAfterRemove(student)` recomputes the inferred “Before <semester>” from the graduate slots left after a Remove (the earliest one's first term, or nothing); `removeTranscript` applies it and Undo restores the old estimate only while the record still holds the recomputed one (`sameEstimate`). An exact award term the student typed is never touched (no `inferred`).
- **RT-202 (DGS 2026-12-11, Q16 option 2):** schedule-terms.ts `cardReading(versions, card, semester, today)` — the course's row in effect in the card's semester (assemble.ts `ruleRowIn`, resolveRuleRow's body), what it says, and `yesOnAnotherRow`. courses-page.ts reads every schedule question through `readingOf(r, card)` (cached by course id): `listedOn` (card membership: yes, that row active, CSE), `taggedFor` (qualifier tags; non-CSE keep theirs, RT-207), the filter, `saidThis/Next`, the empty card's `answered`, `drawnUnfiltered` and `leftOutCounts` (new `elsewhereThis/Next` clauses, W-CL948). sheet-warnings.ts `pageSheetIssues` is the one issue list both pages show: the sheet's own + `lastOfferedTypoIssues` + `scheduleRowsDisagree` (W-CL949; compares the row in effect in the schedule's semester and every later row only). e2e: drive-app.mjs `checkScheduleRowPerCard` serves the snapshot's tabs plus an invented two-row course through cdp.mjs `serveSheetTabs` (Chrome only).
- **RT-311 (DGS 2026-12-11, Q24 option 2a):** app.ts `renderPage` audits `plan.student` in the mode (simulation.ts `simulatedPlan`: the plan without the rows allocate.ts `finalGradeAfter` picks) and passes that copy to classify, the review list, the Grad Admin request, needsAnswer and nextSteps; `saveActiveToFile`'s stamp and reproduce.mts re-run the same copy. The coursework table gets `planCourseLines` (the copy's `entryIndex` mapped back by `recordIndex`, plus an 'excluded' line per left-out row) and `setAsideRows` keeps those rows from the 'dropped' strike-through; the banner shows `setAsideNote`. The engine and the real page are unchanged.
- **RT-145 step 2 (DGS 2026-12-11, the 9999 ceiling):** ranges.ts `LAST_YEAR` is the `max` of `TERM_YEAR_RANGE` and `BACHELORS_YEAR_RANGE`, and every year box built outside `numberInput` sets it as its `max` attribute by hand (background.ts, app.ts's add-course year, external-upload.ts's two). `tooHigh` makes `rangeRefusal` say “must have four digits” above it and keeps “2000 or later” in every other sentence (`statedMax`) — a new year range takes both fields. The loaders test a stored year with `isUsableYear` (whole, ≤ 9999, no floor): state.ts `validTerm` and the course-term check, simulation.ts `simulationTermOfFile`. Reason: every date is compared as YYYY-MM-DD text.
- **RT-250 (DGS 2026-12-11, Q21 option 2):** §4.4.3's committee window is the Parameters row `research_qualifier_remediation_months`. phd.ts `researchQualifierRow` and milestone-deadlines.ts read it only when `researchQualifierFailed` is set: missing then, the row returns `missingParamDetail` and the two boxes get no date. context.ts `monthsWord(n)` spells it (“six months”, “12 months”), so a 6 keeps every pinned sentence. tests/parameter-values.test.ts “the snapshot’s own tabs: no error” fails until data/snapshot.json holds the row — which is why the change waits for the DGS's sheet edit and the sync.
- **P3-cse-5-6-1 (DGS 2026-10-06):** transfer.ts builds `capNote` — “§5.2’s allowance” only for a completed degree or an unfinished master’s; “this page’s working limit” otherwise, with the no-earlier-program sentence only when a transfer course carries `noPriorProgram` (allocate.ts sets it for priorMs 'none' without `ndMasters`). app.ts: `backgroundConsequence`’s `noStatedLimit` sentence for “none” and “nd-mscse-transfer”; `transferLimitStated()` picks the Transcripts hint’s wording.
- **P3-cse-4b-3 (DGS 2026-10-06):** `candidacyRow`’s missing-date guard is `(candidacyAdmitted || defensePassed || dissertationSubmitted) && !candidacyPassed`; `candidacyAdmissionRow`’s early return for a dated dissertation adds “Oral Candidacy Exam (OCE) date not entered” (the merged OCE notes never reach that branch). `dissertationRows`: `defenseBeforeOce` / `submittedBeforeDefense` → `needs_dgs_review` with `orderNote(...)`; a submission with no defense → the defense row `cannot_evaluate`. milestone-deadlines’ `candidacyPassed` box uses `dissertationDated` too.
- **P3-cse-4a-2 (DGS 2026-10-06, option A):** `coreRows` and `categoriesRow` set `completedIn` on a met row — the earliest term a passing course satisfied the area, or the earliest term by which the passed courses reach the groups and the count (re-running `matchDistinctGroups` per term). `withQualifierDeadline(ctx, …)` now also reads MET rows: `completedIn` after `due.term` → inside `due.extendedTerm` stays met with a note and a done chip; otherwise `needs_dgs_review` + `completedLate`. `withNote` appends a `{ note }` to both detail and short detail. `qualifierUmbrellaRow` counts `completedLate` children as done (`late`), and when nothing is open and nothing forfeited it is `needs_dgs_review` + `completedLate` (time-limit row: counts as done). `researchQualifierRow` sets `completedLate` on a late pass (not on a lapsed fail or a forfeit). `oceReadiness` treats `completedLate` as done. Readers: milestone-deadlines `qualifierLate`, advisor-summary’s umbrella branch (and its core-row line skips `completedLate`).
- **P3-cse-4b-2 (DGS 2026-10-06):** no code — `oceReadiness`’s `waitingForDgs` (d953ca2) already treats a pending core area as not done; scenario phd-oce-gate-core-pending-undergrad pins the finding’s undergraduate-course case.
- **P3-cse-4b-1 (DGS 2026-10-06, “Decision 1: The exam’s semester; Decision 2: (a)”):** `audit()` builds `ctx.atOce` when a Ph.D. record has `candidacyPassed`: the student with the courses up to `termOfDate(oceDate)`, that term’s non-audit grades set to `IP`, re-classified with today = the exam date and re-allocated with the base caps plus that record’s own registration caps — a full Ctx, so the same `coreRows` / `categoriesRow` the undated gate reads answer “as of the exam” (their statuses come before any deadline; `withQualifierDeadline` adds those separately). `candidacyRow` reads `courseworkAtExam(ctx)` (the regular credits, then each core row and the categories row not met / in progress / cannot evaluate / forfeited; the components skipped for `qualifierPassedUnderPriorRules`) and sets `courseworkReview` on the row; `candidacyAdmissionRow` marks the OCE condition waiting on it; `advisor-summary.ts` words the DGS line from it; `completedLate` excludes it, so the time-limit row does not count it as done. An overdue undated OCE’s note is `oceWhenSentence(coursework)`, the Not-started card’s sentence. A fixture with a dated OCE must have its coursework at or before the exam’s semester, or it reads Needs DGS review.
- **P3-cross-doc-1 (DGS 2026-10-06, option A):** `leaveSemesters` / `leaveTerms` keep their names but mean approved MEDICAL leave only (types.ts); the input, its slot pickers, the fold’s summary and every engine sentence say so. No logic changed: the count already fed `clockShift` (time limits, both degrees) and the eighth-semester walk. A non-medical leave has no input, so its semesters count on the calendar like a gap. If the DGS later wants other leaves to move only the eighth-semester deadlines (Academic Code §6.2.8’s “of enrollment”), that is a second count feeding `eighthSemester()` but not `clockShift`.
- **P3-cse-4a-1 (DGS 2026-10-06):** in `categoriesRow`’s in-progress branch, `completing` is no longer “every in-progress course the display matching places” but the courses kept by a pass over the in-progress candidates in `sortKey` (term, then id) order, each kept when `matchDistinctGroups(qualifying + kept + it)` covers more groups — a transversal-matroid rank, so the fixed-order pick is exact and flexible courses are re-placed each step. The display matching still drives the per-course lines. `oceReadiness` reads `completingCourses` for the OCE’s earliest semester.
- **Condition marks (DGS 2026-10-06):** `DetailPart` gained `{ check, mark }` (one marked statement) and an optional `marks` array parallel to a lead’s `items`; `ConditionMark` = met / in_progress / waiting / not_yet. Every reader handles `check` (joinedDetail, the advisor summary’s flatten, the approvals loop; tests/citations.test.ts and tests/short-names.test.ts helpers) — add the case to any new switch over DetailPart. report.ts draws a marked line as `li.check` with marks.ts `conditionMark`, the mark absolutely placed in the bullet’s gutter (style.css). To mark another card’s conditions, emit `{ check, mark }` or a lead with `marks` from the engine — never infer a mark from the text.
- **P3-chg-phd-1 (2026-10-06):** `oceReadiness`’s regular-credit item reads the provisional (waiting-for-a-DGS-decision) regular credits from `alloc.perCourse` and names them; `missing` gets “the DGS’s decision on X, or N more …” (or, when they cannot close the gap, “M more …, and the DGS’s decision on X or N more”). A core/specialization row waiting on the same course does not add a second decision phrase.
- **Core knowledge, one line on the candidacy card (DGS 2026-10-27):** `oceReadiness` folds the `phd.qualifier.core.*` rows into one item, “Core knowledge: done” or “Core knowledge: N of 3 areas done — <area>: <state>, …”, marked by the area furthest behind (`RANK`: not yet < waiting < in progress < met); `missing` and `completes` are still filled per area. An area past §4.4's deadline whose course has no grade yet reads “in progress (…) after the qualifier deadline”, or “registered (…) …” while its semester has not begun, not “no course yet”. tests/condition-marks.test.ts pins it.
- **The OCE gate and pending decisions (DGS 2026-10-06, “Treat both as not done”):** in `oceReadiness`, a core or categories row with `needs_dgs_review` and no `statusLabel` (`waitingForDgs`) pushes “the DGS’s decision on <pendingBy>” onto `missing`, so `ready` is false; regular credits awaiting a decision were already outside `definite + in_progress`. Readiness gates only an undated OCE. Tests: tests/oce-gate-pending.test.ts.
- **P3-cse-3-1 (DGS 2026-10-06; Ph.D. by symmetry):** `timeLimitRow` takes `completed?: Completion` (date, and the course/term/requirement when a course made it) instead of `completedOn`. mscse.ts `lastMsCompletion` and phd.ts `phdTimeLimitRow` build it with `lastCompletion([...milestone dates, creditsReachedAt(ctx, pick, min, label) …])`, the picks being the credit rows’ own (`countedRegular + countedOther`, `countedRegular`, the project pool, the Notre Dame regular pool). Definite, non-superseded credit in term order; the crossing course’s `endOfTerm` is the date. `summerOnlyReviewFlag` reads the same completion. Tests: tests/time-limit-coursework.test.ts; scenario mscse-last-course-after-the-limit.
- **P3-cse-1-2-2 (DGS 2026-10-06):** next-steps.ts step 2 is built from four parts — unlisted courses, case-by-case courses, the advisor (when `shared.advisor` is `needs_dgs_review`), and `report.reviewFlags` minus the advisor’s own flag (`ADVISOR_FLAG`, the prefix of shared.ts `advisorReviewFlag`; keep the two in step if that text changes). Courses alone keep the old three sentences. Step 3 switches on the advisor card’s status (`unmet` → enter the name, `cannot_evaluate` → answer the question). Covers: the transfer/approvals rows only with courses, the advisor card with whichever step names it. Step 4 (“tick the box next to each course”) still counts courses only. Tests: tests/next-steps.test.ts (hand-built reports plus one engine run).
- **P3-cse-1-2-1 (DGS 2026-10-06):** every GPA that §2.2 reads is printed with shared.ts `gpaText` — the card, both emails (advisor-summary.ts and grad-admin-request.ts standing lines, the `shared.gpa` evidence row) and the import preview’s graduate cumulative labels. Only information-only figures (undergraduate, program-only, an old record’s transcript figure in app.ts) keep `toFixed(2)`. Tests: tests/email-gpa.test.ts (2.996 in text and HTML).
- **P3-chg-phd-2 (DGS 2026-10-06):** report.ts `attentionRows(report, covered)` is the Next steps list’s pure row choice (attentionList renders it). `oceDue` lets the unscored, merged `phd.candidacy` row through when its deadline is `due_soon` or `overdue` (its anchor is the merged card’s `merged-anchor` span); `AFTER_DEFENSE` holds back `phd.dissertation.submitted` and `ms.thesis.submitted` while their status is `unmet` (= defense undated, by the engine’s construction). Admission stays hidden while the OCE is open. Tests: tests/next-steps-attention.test.ts.
- **P3-chg-other-2 (DGS 2026-10-06):** residency.ts `sameTermDuplicate(cc, classified)` is the one registration test for a superseded row (dropped only when the attempt that counts is in the same term); `fullTimeRecordsFrom`, audit.ts’s semester-of-graduation check and phd.ts’s “Registered this semester” line call it. Withdrawn/audited handling still differs by surface on purpose (a W is a registration for full-time status, Academic Code §3.3, but not for graduation). Scenarios can now pin `expectGraduation` (tests/helpers.ts, scenarios.test.ts).
- **P3-cross-doc-4 (DGS 2026-10-06):** the open-Incomplete course line (allocate.ts, course-line builder) carries the §4.4 rule with no date — the app’s grade-due stand-in (`endOfTerm`) falls after the real date, so any computed “finish by” would be late. `incompleteDue` / `INCOMPLETE_GRACE_DAYS` (30 + 14) still decides the lapse and the held “past its deadline (about …)” reason. Tests: tests/outside-incomplete.test.ts; fixture phd-incomplete-open.
- **P3-ac-6.2-app-1 (DGS 2026-10-06):** no count changed — `eighthSemester()` still walks calendar fall/spring semesters from `ctx.entry`, skipping only placed leaves; a readmission's gap is counted by ruling. phd.ts `readmissionGapCounted(ctx)` (Ph.D., `readmittedTerm` after entry, OCE or admission still undated) drives the review-request line in audit.ts (“Candidacy deadline after my readmission: …”, the open deadlines named from `eighthSemester`) and the “, and your review request asks” tail of the rows’ note, which `eighthSemesterNotes` adds while a row is open; the merged admission card filters the OCE’s copy (`Counted in calendar semesters from` in the oceNotes regex). Tests: tests/readmission-candidacy-clock.test.ts; scenario phd-readmitted-candidacy-calendar.
- **P3-chg-other-1 (option (a), 2026-10-05):** `src/engine/early-start.ts` is the one test — `isEarlyStartSummer(t, entry)` (the summer just before a FALL entry), `isEarlyStartCourse(c, facts)` (that summer, unless the record ties it to an earlier Notre Dame degree: `registeredLevel` undergraduate, `bachelorsAwarded` ≥ that summer, an `ndDegrees` date in it, a held `ndMasters` with no term or that term), `beforeProgramStart` (before the entry term and not early start). `EarlyStartFacts` is a Student slice, so the import preview passes the transcript’s own facts (nd-upload.ts `startFactsFor`; the import now sets `ndDegrees` BEFORE `reclassifyNotreDameCourses`). Callers: prior-nd.ts `isPriorNd(c, student)` (signature changed from `(c, entry)`), the preview’s prior/irrelevant/GPA tests and its early-start note, app.ts’s hand-add toast, audit.ts’s “entered as coursework of this program but dated before your entry term” warning, allocate.ts `overMaxTerms` (the summer is a graduate registration). Residency, the full-time term lists and every clock deliberately keep the fall. state.ts `validateStudent` runs `refileEarlyStartCourses` (only Notre Dame prior rows in that summer move; never a block row) and `settleAnsweredPriorMs`. `derivePriorMs` returns at once when `background` is answered — the hand-add and bachelor’s-term paths had no guard. Tests: tests/early-start.test.ts; scenario mscse-early-start-summer.
- **P3-ac-5a-3 (same day):** `forfeitureBoundary(student)` (allocate.ts) is the one test — since 2026-12-10 (red-team RT-265) it also reads, with a readmission on file, an interruption of five years or more between two consecutive Notre Dame terms of an imported transcript (`fromTranscript`; the warning, the review item and the course line then name it, `interruptionWhen`), and `uncoveredRegistrationGaps` lets a readmission term answer only the run just before it; with no Notre Dame course of the program before the readmission, the entry term dates the time away, and five years or more from its end gives `lengthUnknown` (red-team RT-266): `ctx.forfeitLengthUnknown`, the same holds, the words from `forfeitFact(ctx)` / `forfeitNote(ctx)` / `forfeitHold(f)`; audit.ts puts its term in `ctx.forfeitBefore`; `beforeForfeiture(ctx, date)`, `FORFEIT_FACT`, `FORFEIT_NOTE` (context.ts). Rows that check it: research qualifier, OCE (`forfeitReview`; admission reads it), prior-rules umbrella, core rows and categories (courses with `interrupted`), seminars, MSCSE thesis defense and project report. The qualifier umbrella counts `forfeitReview` children as done and reads Needs DGS review, never Overdue. audit.ts adds the examinations review flag.
- **P3-ac-5a-2 (same day):** allocate.ts `longInterruption` = `startOfTerm(readmitted) >= addYearsIso(endOfTerm(lastBeforeReadmission), ACADEMIC_CODE_FORFEIT_YEARS)` — time away, end of the last Notre Dame term to the start of the readmission term (a Claude default the DGS may reverse; DECISIONS 2026-10-05). Tests in graduate-school-steps.test.ts; fixtures phd-readmitted-after-four-years, phd-readmitted-after-five-years-to-the-semester.
- **P3-ac-5a-1 (same day):** phd.ts `eighthSemester()` walks the fall/spring semesters from entry, skipping the placed leave semesters (`Student.leaveTerms`, by position, null = not given), to the eighth enrolled one; it adds one semester per accommodation whose `accommodationEventTerms` (birth or adoption) is on or before that term (`compareTerm`, so a summer after a spring eighth is after it), plus the COVID year; it returns `shift` (`EighthSemesterShift`) for `eighthSemesterNotes` (what moved it, what did not, what to enter). Unplaced leaves/accommodations do not move it. The time limit keeps `ctx.clockShift` (all of them). app.ts `clockFields` shows a term picker per counted leave / accommodation for a Ph.D. student (`slotPickers`), truncates the slots when a count shrinks, and opens the fold while one is empty; state.ts `validTermSlots`. The merged candidacy card drops the OCE's copies of these notes (regex in candidacyAdmissionRow).
- **P3-ac-4-1 (same day):** allocate.ts computes `incompleteDue` only for a Notre Dame course (`origin === 'nd'` or a Notre Dame institution); classifyTransfer holds another university's I (`outsideIncomplete`, `outsideIncompleteNote()`), whatever the sheet says — transfer.ts lists it in `held`, review.ts asks “decide this course once its final grade is posted”, advisor-summary words it, and the candidate line carries the note. A W from another university drops the full-time clause (residency.ts counts `origin === 'nd'` only). Tests: tests/outside-incomplete.test.ts; scenario phd-outside-incomplete.json.
- **P3-ac-5b-6.1-1 (same day):** parse.ts `noGpaHours()` — a totals row whose GPA hours (4th figure, or labelled GPA-Hrs) are 0 gives no GPA; the official PDF's "OVERALL Ehrs … QPts" line is never read as a GPA. audit.ts drops saved 0.00 figures for a semester with no Notre Dame course graded into the GPA (`GRADE_POINTS`). Tests in tests/graduate-school-grounds.test.ts.

## Transfer credit the Notre Dame record shows only as a total (DGS 2026-12-26)

- **The data.** A TR row of the Notre Dame transcript's transfer block (credits from a school, no grade; a total names no course) is kept by parse.ts as `transferLumps` (`NdTransferLump = { institution, term, credits, level? }`, types.ts): the school as Notre Dame prints it, the term the block's Banner code gives (posted, not taken), the record's level as for a block row. Its credits still go to `skippedTransferCredits` for the totals check, and the preview warns W-CL1143. nd-upload.ts Add stores them on the record (`Student.ndTransferLumps`); nd-row.ts Remove clears them and Undo puts them back; state.ts `validNdTransferLumps` loads a saved file.
- **The engine** (src/engine/nd-lump.ts). `programLumps` keeps the totals this program reads, one per school (not an undergraduate one, not one posted before the entry term — P3-import-1 conditions 1 and 3). `readNdLumps` runs after the FIRST allocation: per school, the decided transfer courses (`origin` transfer, `lumpSchool`, caps include 'transfer', no `ndPosting`, not superseded, no `ineligibleReason`, no `approvalPending`, tier definite, admitted > 0) and the credits the caps admitted them; covered when the total ≥ those credits, else `uncovered` (short, or no course entered from the school). audit() then classifies AGAIN with the coverage map (`classify(…, lumps)`, keyed by `transferKey`) and allocates again — coverage changes only notes, the retake hold and the waiting-transfer set, never what counts.
- **What covered changes.** `ClassifiedCourse.ndLump`: the course's process note (W-CL1146), recorded in transfer.ts (W-CL1144/1145; not in the DGS-approved lists or the to-send list), not awaiting the Graduate School (context.ts `awaitsGraduateSchool`, so the 24 is no longer “Met if the Graduate School approves”), no staff check, not an unrecorded transfer. The report carries `ndLumpCovered`; every classify() outside audit() — app.ts, request-items.ts, grad-admin-request.ts — passes `lumpCoverOf(report)`, or the Grad Admin request would list the covered courses again.
- **Invariants.** A total never changes a DGS decision (a refused course, one waiting for the DGS, the part over a cap count as before). Short of the counted credits covers nothing (never guess which). The school must be ONE school by name (`lumpSchool` → `oneSchool`, after spelling out a mixed-case name's state postal code and dropping “at”): a near name matches nothing, and the §5.2 row names the total (W-CL1149/1150).
- **Tests:** tests/nd-transfer-lump.test.ts; scenarios phd-nd-transfer-total-covers-approved-courses, -short-of-counted, -from-an-earlier-program-not-read, -no-courses-entered.

## Night mode (DGS 2026-10-04)

- `src/ui/theme.ts`: Auto / Light / Dark. Auto = the device's `prefers-color-scheme`, followed live (Claude Desktop's behaviour; no clock). Saved per device under `cse-degree-audit/v1/theme` (absent = Auto). Embedded, Auto follows the device too since 2026-10-25 (it resolved to light from 2026-10-04: the host page was light then; `resolveTheme(pref, deviceDark, forcedDark)` no longer takes the frame). The resolved theme is `data-theme` on `<html>`.
- `index.html` and `courses.html` repeat the resolution inline in `<head>` so the first paint is right; keep the key in step with theme.ts (`tests/theme.test.ts` checks the key). Since 2026-10-25 the same script also puts `embed` on `<html>` (before the storage read, which can throw), so a framed page's first paint already has the frame's palette; `markEmbedMode` still does it for the record.
- **The night palette is the csedept host theme's, on both pages, full and framed** (DGS 2026-10-25: first the frame, then "Change the colors of the full pages as well"). The pages sit in iframes on sites.nd.edu/csedept, whose Notre Dame theme (ndt 4.0 from conductor.nd.edu: `body[data-theme]`, colours as CSS `light-dark()` pairs, preference from the device unless the reader flips its toggle, which a cookie on nd.edu remembers) is navy at night. `:root[data-theme="dark"]` in `src/style-base.css` (inside `@media screen`) holds the theme's values for the surface, text, line, accent and blue-tint tokens, each commented with the theme colour it copies; the status colours and their tints are the app's own (from the charcoal palette of 2026-10-04 to 2026-10-25). Links at night are the theme's gold through two `:where()` rules (weight of a bare `a`, so any link with its own colour keeps it); light mode keeps the browser's link colours. What a framed page can know of the host's choice, measured 2026-10-25: Chrome and WebKit report the DEVICE's setting to the frame; Firefox reports the host page's own `color-scheme` (the iframe element's). Nothing crosses origins, and the page listens for no message — keep it so. A reader whose theme toggle disagrees with their device uses the frame's own switch.
- **The dial's conditional band** is full width in night mode at `opacity: 0.5` (style-app.css), as in light mode at 0.75. From 2026-10-10 to 2026-10-25 it was half width (Opera review: the met and conditional blues were 1.5:1 apart in the charcoal palette; in the navy one the met band is white); the DGS read the pinch as a glitch. Do not reintroduce a width change on the ring.
- **Every colour in the three stylesheets is a token** (`src/style.css` until W4, 2026-10-22; now `src/style-base.css`, `style-app.css`, `style-courses.css` — `tests/theme.test.ts` reads all three) (`tests/theme.test.ts` fails on a literal outside `:root` and `@media print`). Add a new colour as a token with BOTH values: the light one in `:root`, the dark one in `:root[data-theme="dark"]` (inside `@media screen`, so printouts stay light). `--navy` is text and rules; a filled control uses `--navy-fill` with `--on-fill` text — one colour in light, two in dark.
- **A button on a tinted ground needs more than `--btn`** (DGS 2026-12-27, of dark mode). The “Next step” ring's ground, `--navy-tint`, is within 1.4:1 of a plain button in both themes, so style-app.css gives every button in the ring a `--control-line` edge and fills a transcript row's Import (`.external-slot.next-step-ring .btn`). A new button in a place that can be ringed needs nothing; a new tinted ground does. `tests/theme.test.ts` holds the tokens to it, and `nextStepShown` in drive-a11y reads every ringed step's buttons in both themes.
- The e2e (drive-a11y `checkNightMode`) switches each page to Dark, runs axe (contrast), screenshots `app-dark.png` / `courses-dark.png`, and switches back to Auto. Since 2026-10-25 it asserts the host theme's navy page, the white masthead title and a gold plain link on every page it checks, and it also runs on both embedded pages (the self-check empty and with the example record; `{ frame: true }` also checks `<html>`'s background, which only the frame paints), and `checkFrameFollowsDevice` loads the embedded course list under an emulated dark device (Chrome and WebKit — webkit.mjs translates `prefers-color-scheme` to Playwright's `colorScheme`; the Firefox and Safari wrappers refuse it and the check is skipped there).

## The self-check's current semester (DGS 2026-12-26)

It is the one the course pages call current, and `thisSemester()` in app.ts prints it beside the title as
they do (`semesterLine`, page-band.ts; in a frame above the notices; “Simulated current semester: …” in
simulation mode). What a later session must not undo:

- **Two days, never mixed.** `currentIso` = `dayInCurrentSemester(rules, today.iso)` (schedule-terms.ts) is
  the day every count starts from: today, or January 1 from December 20 on once the sheet is on the spring.
  `realTodayIso` is the day itself. A semester, a deadline, “in progress”, an empty semester → `todayIso()`
  (or `currentIso`, where the simulation must not count). A date printed, stamped, put in a file's name, or
  held against one the student types (a date box's `max`, a probation letter) → `realTodayIso`.
  `tests/schedule-terms.test.ts` reads app.ts and fails when it takes a semester from `realTodayIso`;
  the one exception is `pageSheetIssues`, the typo guard on `last_offered`.
- **`audit(student, rules, today, calendarDay = today)`**: only the probation letter's deadline reads
  `calendarDay`. `tests/current-semester.test.ts` runs every scenario with another one to keep it so.
- **The emails take both**: `todayIso` counts, `printedIso` is printed (advisor-summary.ts,
  grad-admin-request.ts, request-emails.ts). A saved file's `stamp.auditDate` is the counting day and
  `savedAt` the instant; `npm run reproduce` passes both to the engine.
- **A “coming” semester is not current.** Without `FALL_IS_OVER`, a sheet moved on in November would tell
  every student that the fall's deadlines have passed while they sit its examinations.
- **E2E:** `checkCurrentSemester` (drive-app.mjs) serves the test rules on three days. The example record of
  the drivers is dated against today, so a check that depends on the semester reads it from the page
  (`.masthead .semester-line strong`), never from the date.

## Simulation mode (DGS 2026-10-09) — the sandboxed record

The DGS asked for a planning mode: a student changes the "current term", adds the courses and
milestones they expect, and sees how the report would read then — with no request, Grad Admin
request or advisor report possible, and the record untouched. `src/ui/simulation.ts` is the
pure half (tests: `tests/simulation.test.ts`); the plumbing is in `src/ui/app.ts` under
"simulation mode". What a later session must not undo:

- **Two storage keys, one `student` variable.** The real record stays under state.ts's
  `LS_KEY`. The simulation is a deep copy under `SIM_KEY` (`cse-degree-audit/v1/simulation`,
  `{ term, student }`), swapped into `let student`, with the real one kept in `realStudent`.
  `persist()` is the ONLY call to `saveLocal`/`saveSimulation` in app.ts — every save in the
  file goes through it, and in the mode it writes the simulation, never the real key. If you
  add a save, call `persist()`; a bare `saveLocal(student)` would re-create the path that
  turns a plan into the record.
- **Exit restores from memory** (`realStudent`) and never re-saves it; `clearSimulation()`
  drops the copy. No real record on the device → the opening dialog, as after Reset. Reset in
  the mode is `restartSimulation` (a fresh copy, same semester); the real record cannot be
  cleared from inside the mode.
- **`todayIso` is a function** — `todayIso()` is the simulated date (`simulationToday`:
  `currentIso` while the semester is the page's current one, else the semester's first day);
  `currentIso` is the day the page counts from outside the mode (the section above) and `realTodayIso` the day itself. The transcript's empty semesters
  (`transcriptGapSemesters`, the standing fold's summary line, "(D5)" in app.ts) are counted to
  `currentIso` in the mode too; the rules' date line and the print header's date are
  `realTodayIso`. The registration-gap
  question (`uncoveredRegistrationGaps`, which opens the `clocks` fold) reads `todayIso()`
  — the engine's date, since the engine gets one `today` and is not changed; the review
  fix of 2026-10-09 (DECISIONS) ended a split where the report warned about the plan's
  empty semesters while the fold it pointed at stayed closed. Do not move it back.
- **The picker** lists `simulationTerms(currentIso)` (the page's current term → same season ten
  years on, summers included); `defaultSimulationTerm` is the next fall/spring on fall/spring
  slots; a stored or loaded semester is `clampSimulationTerm`ed on load so time never runs
  backwards. Option values are the `termShort` codes, parsed back with `parseTermCode`.
- **The saved file** in the mode is `simulationFilePayload` — `note` FIRST, then
  `simulation.term`, `savedAt`, `student` — named `cse-degree-audit-<program>-simulation-<SP28>.json`.
  `validateStudent` ignores the two extra keys, so an older build loads it as a record;
  `simulationTermOfFile` is how this build tells the two apart: loaded outside the mode it
  enters the mode with that semester (the real record untouched); inside the mode any file
  loads into the simulation.
- **The mode on the page**: `markSimulationMode()` (run by every render) sets `html.simulation`
  and the tab title; the banner is first in `<main>` after the print header; the strip
  (`.simulation-strip`) shows only at ≥ 901 px outside the frame, the phone's sticky score bar
  carries the mode below that; a "Simulation" chip is repeated beside EVERY score headline the
  bar watches — `root.querySelectorAll('.summary-mobile .headline, .audit .scorehead .headline')`,
  the selector `watchScoreHeadlines` uses (appended after `renderReport`, like the first-mention
  rule) — and in each request card, in EVERY mode since the review fix of 2026-10-09 (it was the
  frame's alone, and on a phone the sticky bar hides while a score headline is on screen, leaving
  no marker in view). The closing e2e the same day found the review fix had chipped the report's
  headline alone, which a phone HIDES (style.css: `.audit .scorehead { display: none }` under the
  phone query) in favour of the `.summary-mobile` copy at the top of the page: the chip must follow
  the observer's list, and tests/simulation.test.ts pins the two selectors to each other. Enter
  focuses the picker, Exit focuses `tools.simulate`; the three `srStatus` announcements are
  set AFTER `render()`, which otherwise overwrites them with "Report updated".
- `confirmDialog` (dialogs.ts since 2026-12-24) now closes once: its queued `close` event used to call
  `returnFocusTo` a second time, after the caller had re-rendered the page without the
  opening control, and the heading fallback stole the focus Exit had just placed.
- The e2e drives the whole mode on both engines (closing verification 2026-10-09):
  `driveSimulation` in drive-app.mjs loads the example, enters from `tools.simulate` (banner,
  tab title = "Simulating <term> — " + the page's title, masthead and headline chips, the
  standing chip, focus, announcement, the inert buttons WITH their reasons), moves the picker
  two years on (same season) and asserts the report moved (pills / deadline chips row by row —
  the Ph.D. example's qualifier rows go Overdue and candidacy comes due), plans CSE 60772 with
  grade A in the simulated semester (it must COUNT: `td.counts .mark-counts`) and MATH 60610
  (unknown to the sheet, so the review card and `review.copy` appear), checks the two cards'
  one-sentence texts and chips and that Next steps carries ONE simulation step and no sending
  step, saves to a file (the download is caught in the page by patching `HTMLAnchorElement.
  prototype.click` and `URL.createObjectURL` — nothing lands on disk headless; the name is
  `cse-degree-audit-phd-simulation-<code>.json`, the note first), reloads (reopens in the
  mode), checks the phone at 390 px (the `.summary-mobile` headline chip in view while the
  bar is hidden, then the bar's "Simulation · <term> — …" once the headline is off), the
  frame (`?embed=1`: headline and card chips, the banner first, no strip) and the course-rules
  page (untouched by the stored simulation), Starts over (the dialog names "2 courses"; the
  copy is fresh, the semester kept), Exits (the dialog names "0 courses"; the record's course
  count and the tab title back), then feeds the saved plan through `save.fileinput`
  (`setFileInput` on the hidden input works in both engines) and asserts the mode re-entered
  with the file's semester and plan and the toast — the REAL key
  (`cse-degree-audit/v1/student`) byte-identical at every one of these steps while
  `cse-degree-audit/v1/simulation` holds the plan and is gone after Exit. Screenshots
  `simulation-mode`, `simulation-banner`, `simulation-phone-headline`, `simulation-phone-bar`,
  `simulation-embed`. Iterating on it: `E2E_ONLY="app basics" npm run e2e` (about 25 s). drive-app.mjs's tools-row order includes
  `tools.simulate`; drive-a11y.mjs's first-screen tab-stop threshold is 13. The DOM-free
  invariants (one `saveLocal(` inside `persist()`, render-before-persist in
  `setSimulationTerm`, the preview flag on `routeLoadedFile`, the gap date, the ungated
  chips) are read from the source by tests/simulation.test.ts — a refactor that renames
  those lines must update the test, not drop it.
- **The crash fallback** (main.ts, review fix 2026-10-09): `crashRecovery(simulationStored(),
  reason)` decides what the one button clears. With a simulation stored the page opened in the
  mode and drew the copy, so the button discards the simulation and keeps the record; without
  one it clears both keys. Never clear the record's key alone — that was the data-loss bug.
  `setSimulationTerm` renders before `persist()` for the same reason the file handler does.
- **Nothing is sent from the mode (D6/D7).** In the mode `review.copy`, the Grad Admin card's buttons
  (`gradadmin.transfer` / `.qualifier` / `.masters`, ready or not), `save.copy` / `save.summary`, `tools.example`, `import.nd`, the three
  `ext.import.<level>` buttons and `ext.scan.ocr` are `inactiveButton`s with a reason —
  `simulationSendNote(what)` (in dom.ts since 2026-10-22, W11; app.ts before) and `SIMULATION_EXAMPLE_NOTE` (gone with Load example, 2026-10-17), `SIMULATION_IMPORT_NOTE`
  in dom.ts, which reaches the two upload modules through the `simulation` flag on
  `NdUploadArgs` / `ExternalCardArgs` (set beside `blocked` in `transcriptsCard`). Remove,
  Change and a waiting scan's Cancel stay active: they edit the copy or clear the scan. If you
  add a control that sends, emails or imports, gate it on `simulation` the same way; a bare
  `disabled` would hide the reason. The review and Grad Admin cards keep their lists and show
  one sentence in place of their instruction paragraphs; `nextSteps({ simulation: true })`
  folds every sending step (href `#dgs-review` / `#grad-admin`, plus `ADVISOR_SUMMARY_STEP`)
  into one step carrying the union of their `covers` (`foldSentSteps`), so `attentionRows` is
  the same in and out of the mode — a new sending step must use one of those two hrefs or it
  will survive the fold.
- **Where "Load a file" puts a file** is `routeLoadedFile` (simulation.ts, pure, tested):
  outside the mode a record replaces the record and a simulation file enters the mode with its
  semester (the page's record becomes `realStudent`); inside the mode any file loads into the
  simulation (a simulation file brings its semester). The handler destructures its result
  into `student` / `simulation` / `realStudent` and restores all three if the render throws.
  It passes `previewOpen: ndPreviewOpen() || importsBusy()`, and the router refuses a
  simulation file that would enter the mode under an open preview or scan
  (`SIMULATION_FILE_PREVIEW_NOTE`, review fix 2026-10-09) — the same guard `enterSimulation`
  has; otherwise the preview's Add filed the real transcript's rows into the plan.
- **D10 on the page**: the Coursework card's hint in the mode (a planned course needs its
  expected grade — In progress never counts) and the print header's "SIMULATION — not your
  real record. Printed on <real date>; the current semester in this simulation is <term> — …".

## Print downloads the results as a web page (DGS 2026-11-22)

- `src/ui/results-page.ts`, imported at the click (`printResults` in app.ts), like the advisor
  summary. It COPIES the live DOM — `#report .audit` and the Coursework card's
  `h3.subhead, p.course-key, table.courses, p.empty` — rather than rendering again: a second
  `renderReport` call would reset report.ts's module state (`problemHrefOf`, `currentNext`), and
  the copy is exactly what the student sees, folds included.
- `staticCopy(original, copy)` reads dropdowns and boxes off the ORIGINAL (a clone keeps a choice
  set by script only when it is in the markup), zipped in document order. A new control in the
  report or the course table needs nothing: it becomes its words. A new floating or live-only
  element does: add its class to the removal list, and `checkResultsPage` (drive-app.mjs) fails
  on any button, input, select, textarea, script or dead `#` link in the file.
- Dark mode: the page's night tokens hang on `:root[data-theme="dark"]` (theme.ts sets it). The
  file has no script, so `fileCss` copies every such rule under `@media (prefers-color-scheme:
  dark)` with the selector re-keyed to `:not([data-theme="light"])`. A new dark rule is picked up
  by itself; a new LIGHT-only rule keyed on `data-theme` would need the same treatment.
- **The file names no grade** (DGS 2026-11-22 — it is shared with advisors; the pages keep every
  grade). `staticCopy` drops the course tables' Grade column; `leaveOutGrades` runs `withoutGrades`
  over every text node and tooltip except handbook quotes (`.rule-quote`) and the glossary.
  `GRADE_RULES` rewrites the engine's grade sentences one by one, each rule naming its source;
  `gradeNets` then blanks a GPA-like figure in any GPA sentence and a bracketed grade after a
  course or after "graded". **A new engine sentence, or a new word of a card's “Why?”, that prints a grade,
  a mark or a GPA needs a rule here** — tests/results-page.test.ts fails on it if any scenario or the every-grade record
  reaches it (add the sentence to that record if none does).
- The page hides the report's score on a phone (style-app.css, the summary shows it); the file
  un-hides it in `RESULTS_PAGE_CSS`. ⌘P still prints the live page with the print header.
- **It wears the app's look** (DGS 2026-12-23). The report column brings its own (the copied stylesheets);
  what stands around it is `RESULTS_PAGE_CSS`: the band (`.results-band`), the program's block on the white
  bar (`.results-standing`, the standing sentence split at its first “; ” — its text is still the whole
  sentence), a plan's SIMULATION notice right under the title (D10), the notice as the app's red strip (`.results-checked`), Next steps under the floating box's
  heading, and the paper rules: no row cut in two; a group's heading in one block (`.results-keep`) with its
  first row, because Safari's engine ignores `break-after`; the course key whole; the closing line inside the
  last card, or it takes a sheet of its own. Measured on 339 printed files (2026-12-23): in Chrome no heading is
  left alone; in Safari's engine the course table's own heading still can be. The status marks' half disc ends in
  `var(--card)`, never `transparent`, which Safari's engine prints black. Colours are the app's tokens only, so the copied night
  palette repaints them (tests/results-page.test.ts refuses a literal one outside `@media print`). A change to
  the app's band, bar or notice is made here too.
- **The two typefaces are written into the file**: `embeddedFaces` reads the `@font-face` rules of the page's
  own stylesheets, fetches each file from this site (`connect-src 'self'`; the browser has them already) and
  puts it in as `data:`. When they do not come within four seconds the file is made without them and shows
  Georgia and the device's sans. The page is copied before that wait, so the file is what the click saw.
- **Not the University's mark** (DECISIONS 2026-12-22): its name and the department's stand in the band in plain
  type (`UNIVERSITY`, `DEPARTMENT` in brand.ts). `checkResultsPage` fails if the mark gets in.

## Page steps stay out of the emails (P3-emails-4, 2026-10-07; emails-6, DGS 2026-12-04)

- `withoutPageForm` (src/ui/email-why.ts) cuts “do this on the page” from every engine sentence an
  email re-voices (`whyFor`, and the review items’ reasons in advisor-summary.ts); `dropsFromEmail`
  drops a statement that still names a section. The sections are listed in `PAGE_SECTION` /
  `OTHER_SECTION` — **a new page section an engine sentence says “under …” about goes in both**,
  and tests/email-page-form.test.ts scans every scenario’s advisor email and Grad Admin request for
  them. Milestones keeps its narrower 2026-10-07 rules on purpose (a wider cut kept fragments like
  “Either route satisfies §3.4.”). `firstPerson` never re-voices the name “Your standing”.

## The Grad Admin's three requests (DGS 2026-12-19) — one button and one email per errand

Supersedes the single “processing request” (2026-09-06, 2026-09-28, 2026-10-15) wherever an older
note in this file still describes it. DECISIONS 2026-12-19 has the six rows.

- **Why.** The page cannot tell from a transcript whether transfer credit is already on the Notre
  Dame record, or the qualifier's completion already recorded, so one mixed request pushed students
  to send what they might only half need. Each errand is now the student's own choice to send.
- **The three** (`GradAdminRequestKind`, src/ui/request-items.ts): `transfer` (§5.2),
  `qualifier` (§4.4, Ph.D. only), `masters` (the MSCSE along the way on the Ph.D. tab, the
  Application for Admission to Master's Degree Candidacy on the MSCSE tab). **Nothing after the OCE
  is processed through the app** — no doctoral candidacy application, defense or dissertation in
  any request, card line, Next step or advisor-summary Grad Admin to-do. Do not add one back.
- **One place decides readiness:** `requestItems(report, student, rules, classified, todayIso)`
  (request-items.ts), read at every render → `ready`, `lines` (each keyed by kind), `transfers`,
  `firstSemester` and `count` (the number of READY requests — the card's chip, the all-met subline, the
  simulation step). `processingItems` (grad-admin-request.ts) adds what only an email prints: `actions`,
  `evidence`, `courses`. The rules are the old ones, split:
  transfers not ticked as recorded; `qualifierCourseComponentsDone` with no `qualifierFormFiled`
  date and no pass under the earlier rules; `phd.msAlongTheWay` met and asked for, or
  `shared.msCandidacy` unmet. **A new Grad Admin errand is a new kind**: add it to
  `GRAD_ADMIN_REQUEST_KINDS`, `ready` and `lines` in request-items.ts; to `actions`, `evidence`,
  `courses` and a builder in `gradAdminRequests` in grad-admin-request.ts; its copy-window steps in
  request-emails.ts `gradAdminMessage`; a block in request-cards.ts `askGradAdminCard`; a step in
  next-steps.ts with its `CONTROL` entry in next-step.ts; and the advisor summary's lists — together.
  A card's line and the email's action say one thing in two files: change both.
- **The credit transfer waits for the first semester** (DGS 2026-12-20: “Do not enable the credit
  transfer request button until then”). `requestItems(..., todayIso)` sets `firstSemester`
  (`{ term, opens }`) and keeps `ready.transfer` false while allocate.ts `firstSemesterComplete` is
  not done — the same test as the §5.2 row, Next steps and the advisor summary. `gradAdminRequests`
  always passes the date; a caller that only reads what a request lists may omit it (nothing is
  held). The card's `.ga-idle` gives the reason and the day (`opens`), the lines still list the
  courses, and app.ts still counts them for Next steps' waiting step (`requests.transfer` when
  `ready.transfer || firstSemester`). The request's “GPA: none yet” bullet (2026-10-28) can no
  longer be reached in a transfer request: the request opens only once a GPA is asked for.
  tests/transfer-first-semester-button.test.ts; e2e `checkTransferWaitsForFirstSemester` (Chrome).
- **`gradAdminRequests(...)` builds only what is ready** (`requests.transfer?` / `.qualifier?` /
  `.masters?`): a record with no errand has no Grad Admin email. Tests use
  `tests/helpers/grad-admin.ts` — `gradAdminAll` (the ready requests joined, in button order),
  `editablePart`, and `allTables` for a requirement's table when no request would print it.
- **One skeleton** (`assemble`): the reminder to the student (below), Subject, greeting, the Student
  line, what is asked — one sentence
  (`GradAdminOpening`) since DGS 2026-12-26 (“Grad Admin knows what they need to do and the
  process”); the “Why I am writing to you:” and “What happens next:” paragraphs of 2026-12-19 are
  gone, and the DGS review request dropped its own the same day (`RequestOpening` removed; its
  prior graduate study is the first line below the marker) — the “Attached: all my transcripts …” line,
  the sign-off, the markers, then **the request's own evidence only** and “About this
  record”. No handbook section anywhere in it (`withoutCitations`, 2026-10-28). The whole standing
  lives in the advisor summary only; `requirementTables(report, student, rules, ids)` is how a
  request (or a test) gets the rows for given ids. **No “Action requested” list** (DGS 2026-12-28:
  “Grad Admin knows what to do anyway”; `items.actions` is gone — a test reads `items.lines`, the
  card's own, or the email's table). The transfer's sentence states the total
  (`creditsToTransfer`: the sum of the table's ND credits); the award's row says the self-check is
  the DGS's review; a passed MSCSE time limit is a “Note: …” line after what is attached.
  **The specialization is a line per group** (DGS 2026-12-28), as the core knowledge is per area. The
  engine says which (`RequirementResult.groupsMet`: once the courses meet §4.4.2, as many groups as the
  sheet asks for, the courses completed first), and `linesOf` makes rows `phd.qualifier.categories.<group>`
  of it for this email alone — the page, the score and the advisor summary read the one row.
  `placedIn` is something else: the flexible courses only, over all the groups covered (course-why.ts).
  tests/specialization-by-group.test.ts.
- **The card** (request-cards.ts `askGradAdminCard(args, items, report)`): one `.ga-request` block
  per kind with `data-request`, its button `data-key="gradadmin.<kind>"`, the request's lines, and
  either “What happens next: …” (ready) or the reason it is inactive (`.ga-idle`, also the tooltip
  and the toast). The Ph.D. tab's master's block exists only once `alongTheWayWanted(student)`.
  In simulation mode every button is inert with `simulationSendNote`.
- **All transcripts, every time.** Every dialog of a request to the DGS or the Grad Admin passes
  `{ text: attachAllTranscriptsStep(...), highlight: true }` — the one marked step (`li.copy-must`)
  — and `attachTranscripts: true`, so the email-app placeholder ends with `ATTACH_ALL_THEN`. The
  advisor summary's dialog passes neither (W-CL878). A new request's dialog must pass both.
- **…and in the message itself** (DGS 2026-12-27: students forget). Every message to the DGS, the
  ADGS or the Grad Admin starts with `ATTACH_REMINDER` (`attachReminderHtml()` in the HTML flavour,
  marked on the words, so the mark goes when they delete the line). It is the one line that speaks
  to the student; `ALL_TRANSCRIPTS_ATTACHED` is the one to the reader. A new request prints both;
  the advisor summary neither. tests/grad-admin-split.test.ts holds the place and the words.
- **Strings outside the render root** (tooltips, toasts, the dialog) name the decider through
  `deciderTitle(student.program)` — the MSCSE tab's DGS→ADGS rewrite does not reach them (RT-144).
- **§4.4's “appropriate form”** is asked for as “ask the Grad Admin to record …”
  (`ASK_TO_RECORD_QUALIFIER`, phd.ts): the advisor summary finds the open ask by that phrase, so
  change the phrase in one place only. The saved field is still `qualifierFormFiled`.
- **Checks:** tests/grad-admin-split.test.ts runs every scenario (each request its own subject,
  opening, actions and evidence; no § and never “audit”; no doctoral candidacy item anywhere);
  the e2e drives the Ph.D. example idle → qualifier ready → its dialog (drive-app), the MSCSE card,
  and the import that completes the qualifier (drive-transcript). All three ready at once is
  `checkThreeGradAdminRequests` (drive-app, Chrome only): the live sheet recommends no invented
  course for transfer, so the page is served the TEST rules of the scenario
  `phd-along-the-way-noncse-transfers` and that scenario's day — both through ONE Fetch handler,
  because the session's `pageDate` and `serveSheetTabs` each answer every request and cannot be on
  together — and each button's dialog and email are read. `scripts/dev/ga-sample.mts` prints a
  scenario's ready requests (on the saved copy of the live rules, where that scenario has only the
  qualifier ready).

## The request check (DGS 2026-12-29) — the page for whoever receives a request

`check.html` (`request-check.html` on its first night: `public/request-check.html` sends that address on)
answers one question for the DGS, the ADGS and the Grad Admin: does this email say what its transcripts say? The marks of 2026-12-29 (typed, changed, left out) are kept in the student's own
browser; this page does not rely on them. DECISIONS 2026-12-29 (a page that checks a request email);
README, “Check a request email”, is the reader's guide.

- **Dropping or pasting a message** (2026-12-31; paste 2027-01-01). Files take precedence. Without files,
  only a complete MIME source (`message/rfc822` or `text/plain`) can be checked, dropped or pasted anywhere
  on the page; the “raw source” box is where to do it, and stays empty. A link gets instructions and clears
  the earlier verdict. Mimestream offers View Raw Source (⌥⌘U) and Save (⌘S); dragging a message out of its
  list does nothing (the DGS, 2027-01-01), so the page does not suggest it. Keep the interaction local to
  the page: no automatic lookup, no reading of the clipboard (a paste gives the page what was pasted) and no
  URL payload. `readEmailSource` and `readEmailFile` share the parser.
  The native base64 reader has a fallback for older engines and damaged mail. After parsing, hold only
  the fields for the result and the bytes needed by “Read the scan”. Clear check advances the read counter
  so an earlier read cannot put the result back.
- **The way of an email.** `mime.ts` takes the .eml apart (MIME, no dependency) → `email-text.ts` turns
  the HTML copy, or else the plain one, into lines and course tables → `read-request.ts` reads the courses,
  the record's account of itself, GPA and program start below the marker → `read-transcript.ts` reads each
  PDF with the import's own readers → `compare.ts` (pure) → `page.ts` draws it. Only `email-text.ts` and
  `page.ts` need a DOM.
- **The check code** (`src/ui/check-code.ts`, W-CL1278) is FNV-1a over the text between the marker and the
  code, without spaces and list bullets and with quotes and hyphens made alike: what Outlook, Gmail and Word
  change by themselves (all 264 requests of the scenarios were tried in four such shapes, 2026-12-29). `copyDialog` adds it as the LAST step, after
  `labelCitations`: nothing may touch the words after it. The HTML and the plain copy have a code each,
  because their words differ. The advisor summary has no marker and gets none.
  - **Never change `canonicalText` or the hash**: every email sent before would look changed (a pinned
    code in the test).
  - The line is the code alone since 2026-12-30 (DGS). In an HTML message the next block, a signature,
    follows it without a space, so `CODE_LINE` takes eight characters and asks for no end of word.
  - `wordsOf` decodes the signs our builders write by name (`SIGNS`). A new one, say `&rarr;`, must be
    added there, or an untouched email looks changed; the test finds it.
- **A changed email layout must stay readable, and the old one too.** `HEADINGS`, `listedCourse` and the
  regular expressions of `readRequest` are the emails' words. `tests/request-check.test.ts` reads every
  request of every scenario; it cannot know the layouts of last year. Add new words beside the old.
  On 2026-12-29 the requests of nine older versions were read too, each built by its own code from a
  `git archive` of its commit: all of them since October 28 in HTML, since October 30 in plain text (the
  plain copy before that drew its columns with “|” and is said to be unread).
- **It never says “No differences found” over something it did not read**: `unread` (a row without all its
  cells, a table without its headings) is a finding of its own, and so is a PDF that is locked, broken or a
  picture (`notRead`; a syllabus, which has text and no courses, is not). That was a real trap: a space dropped at a
  quoted-printable line end lost a whole table, and the page called the rest fine.
- **Fair to an honest student.** What only a scan shows, a missing PDF, the counts, the program start
  (the app infers it, and asks the student to correct it) and a university's name (read from a logo or a
  letterhead, then corrected) are “to check by eye”, never wrong. A campus and its system's bare name are
  one university (`MULTI_CAMPUS_SYSTEMS`: the app had the student choose). Credit that Notre Dame's transcript lists too, a second copy of a transcript, a 4+1
  and rows from before the record kept a source (2026-10-11) are no gap. What the email itself declares is
  repeated beside a difference and never hides it.
- **Nor lenient where nothing contradicts the email** (an independent review, 2026-12-29, found five such
  silences): by eye, too, are a title shorter than the transcript's, or longer unless the course rules have
  it so (`RulesTitles`); a course under a master's or Ph.D. transcript that prints it as undergraduate, and a
  level the student changed; a grade for credit that Notre Dame only posted; a GPA that is the
  transcript's, rounded; a course list outside the protected part; GPA and start without Notre Dame's transcript.
- **No result outlives its email.** The last one is taken off before the next file is read, and a file that
  breaks the reading says so. Loops, not patterns, trim spaces: one long run of them once held the page.
- **It keeps nothing**: no storage but the shared theme key, no network but the rules sheet (for the
  universities' grade tables). Parse email HTML in an inert template. Never mount its nodes or copy them
  into the page. Only the text is used. Blink checks even a template's inline styles against the page's
  content security policy. Encode the first character of a style attribute before parsing. In the
  message's words it decodes to the original letter. Keep the policy in place.
- **Built apart**: the second Vite pass of `npm run build` (`--mode request-check`). In one pass Rollup cut
  the shared code into more files, and the app's first download grew from 4 files to 8.
- Checks: the unit test above; e2e `drive-check.mjs` in the three browsers. A real request has not been
  opened by a session: it holds student records. The DGS tried one on 2026-12-30: “it worked”.
- **An email inside an email** (forwarded as an attachment) is opened whether its part is called
  `message/rfc822` or a plain file named .eml. `readEmailFile` is told what text to look for, so that the
  subject, the sender and the date shown are the request's own.

## What the page checks and what it only dates (DGS 2026-12-19) — the date lines

Supersedes, wherever an older note in this file still describes them: the research component's
row and its pass/fail dates, the RCR row, the Oral Candidacy Exam's and the admission's statuses
(the “candidacy split”), the defense and dissertation rows and their date order, the time-limit
rows' Complete / “Eligibility at risk” / Overdue, the MSCSE's thesis and project rows and the
readers question, `ctx.atOce` (the coursework re-counted at the exam's date) and the review items
those checks wrote. DECISIONS 2026-12-19 has the six rows (from “the steps after the coursework
are dates only”).

- **The rule.** The DGS: “reduce its checking to course-relevant requirements. Things after OCE …
  can remain on the app to show the deadline, but no active checking/monitoring are needed.” The
  page checks courses, credits, the GPA, the advisor (with the tenured/tenure-track questions —
  the DGS kept that row on purpose), residency, good standing, the qualifier's COURSE components,
  transfer credit, the MSCSE along the way's own conditions and the master's candidacy
  application. Everything after is a date the page shows. **Do not add a status, a date box or a
  to-do back for one of those steps without the DGS.**
- **A date line** is built by `dateLine(ctx, { id, group, title, due, missing, facts, notes,
  citation })` (src/engine/requirements/context.ts): `status: 'not_applicable'`,
  `deadlineOnly: true`, and the date in **`dueLine: { date, approx, label, passed }` — never in
  `deadline`**. That one choice is what keeps every reader of `r.deadline` (the pill's Overdue,
  “due soon”, the next-deadline line, the deadline chips in the emails, Next steps) from alerting on
  a step the page cannot see. The label is “Due <by> — <basis>” and, once `pastDeadline(today,
  date)`, “Was due …”; it ends with “(approximate)” as every dated card does. The group is
  `DATES_GROUP`, drawn last. Verdict: `date {<label>}` (src/engine/verdict.ts), so every computed
  date stays pinned in tests/verdicts.json.
- **The five:** `researchComponentLine`, `oceLine`, `admissionLine`, `phdTimeLimitLine` (phd.ts) and
  `msTimeLimitLine` (mscse.ts); the two limits share `timeLimitLine` (context.ts), which still does
  all the arithmetic — `timeLimitDate`, the leave/accommodation/cohort shifts and their notes, the
  Graduate School's extension, the summer-session-only seven years as a stated fact. The exam's and
  the admission's share `eighthSemester` and `eighthSemesterNotes`. **The arithmetic was not
  simplified**: a leave, an accommodation, the Spring 2020 cohort, a transfer from the MSCSE, a
  readmission and an extension move these dates exactly as they moved the checked rows.
- **What is still read from the record:** `milestones.candidacyPassed` only — a plain fact shown on
  the exam's line (“Passed on …, as you entered it”), read by the MSCSE along the way
  (`msAlongTheWayRow`) and by `graduationInSight`. The exam's line also carries the coursework the
  exam waits for (`oceReadiness`: regular credits, core knowledge, specialization — condition marks,
  and `courseworkReady`, which is what offers the date box). Nothing else on a line is judged: the
  admission's conditions are `{ note, pageOnly }` sentences.
- **The advisor's date is the MSCSE's** (DGS 2026-12-28: “important for MS, but not for PhD”).
  `milestoneIsRead(program, key)` (src/engine/types.ts) is the one place that says which milestone a
  record of a program is read for: not the `UNREAD_MILESTONE_KEYS`, and not `advisorIdentified` on a
  Ph.D. record. The engine (`advisorDate`, `firstAdvisorEntered` in shared.ts), the Milestones card,
  the Grad Admin's evidence, `hasOwnStatements` and `validMilestones` all ask it. A Ph.D. advisor is
  on the record by name only; the date is kept in the file and counts again on the MSCSE tab. The
  Milestones card's line about dates is added last, only if the card holds a date box. Browser checks
  that need a date box on a new record load the MSCSE example (`checkRealTyping`,
  `checkImpossibleDate`, `checkLongYear`, `checkOpeningNotes`, `checkAdvisorDate`).
- **Missing sheet number:** `missing: [key]` → no `dueLine`, a `{ warn }` part naming the key, and
  one DGS to-do in the advisor summary (only when no date can be shown). A sentence on a line never
  types a number the sheet does not give (`regularCreditsPhrase`; “the program's minimum”).
- **On the page** (src/ui/report.ts): `dateLineCard` — title, the label as a plain chip
  (`.d-dateline`), `factsNode`, the Relevant Policies fold with the “Does this look wrong?” line
  (which names it “Date: …”, report-problem.ts). `doesNotApply` lets `deadlineOnly` rows through;
  `scoredRows`, `attentionRows`, `nextSteps`, `actionItems`, the review request and the Grad Admin
  requests all skip them — `tests/dates-only.test.ts` proves it over every scenario by comparing
  each with the same report minus its date lines. The dial's all-met headline
  is “Every requirement this page checks is currently satisfied”, with `notCheckedLine(program)`
  under it. The advisor summary lists the lines once, untagged, under “DATES TO KEEP IN MIND (NOT
  CHECKED BY THE DEGREE SELF-CHECK)”.
- **The one exception, kept on purpose:** `msLimitPassedClause(report)` (src/ui/words.ts) reads
  `ms.timeLimit`'s `dueLine.passed` to say, beside the master's candidacy application, that the
  MSCSE's limit has passed (DGS 2026-10-11, P4-mscse-2 option (b)). The application is a checked
  row; the clause is the only reader of a line's date. Do not add a second without a decision.
- **The qualifier card** (`qualifierUmbrellaRow`): children are the core areas and the
  specialization row, plus the nine-credits row; the research component is not a child. Title
  “Qualifying examination — course components”; `qualifierCourseComponentsDone` is what makes the
  Grad Admin's qualifier request ready, and that request always says “course components”
  (grad-admin-request.ts) — it must never claim the whole examination.
- **Saved files:** the twelve dates and answers the page stopped reading are
  `UNREAD_MILESTONE_KEYS` (src/engine/types.ts); `validateStudent` keeps a real one on the record
  (it is saved back) and drops one that is no date without a notice. `oceConfirmedByDgs` is unread
  too. Never delete these fields from a record on load. `npm run reproduce` on a file saved before
  2026-12-19 lists “rows the page no longer checks” apart from real differences
  (`ROWS_REMOVED_2026_12_19`, `splitDifferences`, scripts/dev/reproduce-version.mts).
- **Retired key:** `research_qualifier_remediation_months` (`RETIRED_PARAMETER_KEYS`,
  src/data/types.ts): ignored, with a warning in the sheet sync's log telling the DGS the row can be
  deleted (students see the diagnostics box only when the sheet has an error). The row was deleted
  from the live sheet on 2026-12-19, and the Changelog tab's first row dated 2026-12-19 records the change
  and the deletion (cite a Changelog row by its date, never its number, which moves whenever rows go
  in above it; the tab gets its row with the change it records, not later: it fell behind twice); before
  that, the test suite was run against a copy of `data/snapshot.json` without the row and with a
  new sync time, as the sync will leave it, and passed in full.
- **A sheet text a line still quotes:** the optional, display-only `candidacy_form_deadlines` row —
  this year's Graduate School dates for the candidacy application — in the last sentence of the
  admission line's Relevant Policies (`admissionLine`), as the card did, and on the master's
  candidacy application card. It dropped out of the line while the card was being taken apart and
  was put back (tests/dates-only.test.ts pins it): when a card becomes a date line, carry every
  sheet-driven sentence across and diff the old and new `detail` of one scenario per row.
- **What a removed card said that a student still needs:** the RCR training's card is gone, and its
  practical guidance — two 90-minute sessions, best taken in the first year; CITI modules do not
  replace the workshop (DGS Handbook §6.3.1) — is the sentence after the one that names the training
  among the admission line's Relevant Policies (`admissionPolicyNotes`; pinned in
  tests/candidacy-admission.test.ts). Found by dumping every scenario's rows before and after and
  reading what text had no home any more; do the same when another card goes.
- **The exam's title on the page:** the engine titles its line “Oral Candidacy Exam (OCE)”, and the
  page's first-mention rule would shorten that to “OCE” whenever the dial or a card above names the
  exam first. `applyFirstMentionRule` (src/ui/first-mention.ts) therefore skips
  `.req-date .req-title`, as it skips `.group-head` (DGS 2026-10-06, “Spell out OCE here” — said of
  the group heading that stood over the exam's card until its group went): a date line's title is
  read on its own, keeps the full name and is not counted as the first mention. The DOM walker has
  no unit test (no DOM in node); tests/dates-only.test.ts pins the selector and the card's two
  classes, and drive-app.mjs reads the title in each browser.
- **The line under an all-met dial, and why the rule skips it too (`.not-checked-line`):** the dial
  is drawn TWICE — `renderSummary` (`.summary-mobile`, first in the document, shown on a phone,
  `display: none` on a wide screen) and the report's own scorehead (hidden on a phone). The
  first-mention rule walks text nodes in document order whether or not they are laid out, so a
  sentence in the dial that names the exam gave the full name to the copy nobody sees on a desktop
  and “the OCE” to the dial on screen (seen in Chrome, 2026-12-19, the day the line arrived — the
  dial had never named the exam before). The line keeps the full name in both and is not counted.
  **Anything else added to `dial()`, `meters()` or the summary's first Next step that names the
  exam needs the same care**; `checkAllMetPhd` (drive-app.mjs) reads what a reader meets first on
  screen — text that is laid out, in document order — at a wide and at a phone width.
- **“Not started” is gone** (DGS 2026-12-24): the MSCSE along the way, the last row that read it, says
  “Not met” through `statusLabel` on its `not_applicable` row until the exam's date is entered.
- **Adding a date line** (the DGS asks to show another deadline): a builder returning
  `dateLine(...)` in the program's row list, the id in `REQUIREMENT_IDS` (audit.ts) and in the list
  at the top of tests/dates-only.test.ts, a scenario, and the wording numbered for the DGS. **Turning
  a checked row into a date line:** run `npm run verdicts` first and show the DGS every move on a row
  that stays checked — the 2026-12-19 change moved 82 of them through rows that depended on the
  removed checks.

## The move to the organization (DGS 2026-12-21) — one address, and a page at the old one

- **Where things are.** Repository `nd-cse-degree/nd-cse-degree.github.io`; a repository with
  that name is served at the address itself, without a path. `REPO_URL` (contacts.ts) is the one place the
  app names it; tests derive the site's address from it (`pagesMetaUrl`, which knows the no-path case), so
  the WordPress snippet's `APP_ORIGIN`/`MATCH` and `old-address/` cannot drift from it unnoticed.
- **Copied, not transferred.** A record is in the browser storage of the origin it was saved at, and
  GitHub does not forward a Pages address. The old repository therefore still serves the old address —
  only `old-address/` (and `LICENSE.md`).
- **`old-address/moved.js`** is plain JavaScript served as it is: `savedHere(read)` finds the record, a
  simulation left on and any record the app could not read; `recordFile` / `simulationFile` /
  `unreadableFile` build the files (the shapes of `exportFile` and `simulationFilePayload`, without the
  stamp: that page checks nothing). A stored record with no entry counts as nothing (`holdsEntries` =
  state.ts `recordHoldsEntries`), because the app stores one at the first visit. Nothing saved →
  `location.replace` to the same page at the new address, query and fragment kept. `?my-record=1` (the link
  to give a student who asks for an earlier record) makes it stay and answer even when nothing is there. Deleting asks twice
  and removes the three keys only. **Rename a storage key or change the file's shape in the app and this
  page must keep the OLD one**: it reads what the app stored before the move, so its test then needs the
  old values written out, not a change to moved.js.
- **In a frame, moved.js never moves on by itself** (DGS 2026-12-22). A browser keeps a frame's storage
  apart from the same address opened on its own, so a record saved in the department page's frame can be
  read there only (checked in Chrome on the live pages). The two pages of sites.nd.edu/csedept therefore keep
  their frames: moved.js draws where the page went, links with `target="_top"`, and tells its height to
  `HOST` with embed.ts's message (that site's footer snippet still names the old origin, and must). A
  script that redirected the two pages, asking the frame first, was written and dropped: the site's
  firewall (Wordfence) refuses it from a site administrator, and the DGS finds the notice good enough. It is
  in git history (`4cb0493`, docs/wordpress-head-redirect.html). Never work around that firewall.
- **The new page says nothing of the old address** (DGS 2026-12-26). A line under its tools row pointed
  there from 2026-12-21 on, while the page held no record; it was `src/ui/moved-note.ts`.
- **Tests:** tests/old-address.test.ts (every scenario's record through the file and the app's loader; the
  policy and the network-free source); e2e `drive-old-address.mjs` serves the folder on a second port, so
  the browser keeps the two storages apart, and walks a record, a simulation, an unreadable record, the
  frame, a phone and the deletion, in every engine.

## The three pages of course rules (DGS 2026-12-22)

“ND CSE courses” (`courses.html`), “ND non-CSE courses” (`courses-non-cse.html`), “Non-ND courses”
(`courses-non-nd.html`): three files, three addresses, two scripts: `src/courses.ts` for the first,
`src/courses-reviewed.ts` for the other two.

- **Each page downloads its own list's code** (2026-12-24; `src/ui/course-rules.ts`, which draws the lists and
  goes between them). Each script hands its lists to `startCourseRules`; the first to run starts the page. The
  first press on a tab whose list is not there fetches the other script by `import()`; if that fails, the link is
  followed as an ordinary page load, so there is no failure message. Keep both `import()`s dynamic and the two
  lists out of each other's static imports (`tests/course-pages-download.test.ts`).
- **What a row answers** is in `src/ui/course-answers.ts` (in course-lists.ts until 2026-12-24; “Why?” reads it
  too): `asAnswered` gives the answers the self-check gives (a cell cannot admit what the handbook refuses), and
  `sharedCap` and `sharedCapExternal` the credit cap beside an answer; `beyondOutsideCap` (course-lists.ts) is what
  the key says of credits over the nine. `tests/course-lists.test.ts`
  compares them with `classify()` and `audit()` over every level, type and answer; a change to the caps or the level
  floors in allocate.ts fails there until the pages follow. Import nothing from `src/engine/requirements/` or
  allocate.ts into these pages: one helper taken from there made their script 100 KB larger.
- **Which course is on which page:** `src/ui/course-lists.ts`, no DOM. Notre Dame's by their own number
  (`isCseNumber`, in src/data/course-id.ts since 2026-12-26), whichever tab of the sheet the row stands in, never by the Parameters list `cse_subject_codes`, which is about other universities' codes;
  the others are the ExternalCourses tab's ruled rows by university (`universityCourses`). The one search over
  the three is there too. `courseLists` builds search text on first use, prepares the query once in `found`,
  and shares the latest matches and tab counts within one degree view. A word of up to
  three letters is found only where a word begins (“uc” is in “Introduction”); names are compared folded, as
  `normalizeUniversity` folds them, so a comma, a hyphen or a curly apostrophe makes no difference; and a
  university is found by its initials (“UIUC”, “UC San Diego”), not by “UMass”.
- **Every answer has one style** (DGS 2026-12-23): a round mark and the words, drawn by `.pill.yes`, `.pill.no`,
  `.pill.undecided` and `.pill.approval` in style-courses.css from the tokens `--i-check`, `--i-cross`, `--i-query`. The
  two approvals share the last mark with “Not yet decided”; the words tell them apart. Make them with `countsPill` / `verdictOf`, and core knowledge with `coreAnswer(coreAreaOf(row))` (Yes
  and the area, No for `null`, not yet decided for `undefined`) — never a dash there, and never No for a cell that could
  not be read (`coreAreaUnread`). On paper a mark is not printed, so each word has a border instead. `checkAnswerMarks`
  in drive-app.mjs measures all of it, on a phone and in the course card too.
- **One degree at a time** (DGS 2026-12-29; `src/ui/degree-view.ts`, `DegreeView` in course-answers.ts). The address
  says it and nothing is stored: `?view=phd`, `mscse` or `all` (`degreeViewOf`; an old `qualifier` is `phd`). Without one,
  `askDegree` (course-rules.ts) draws the question in the lists' place; every answer and every switch is a real link that a
  plain click follows in place, an answer replacing the question's step in the history, a switch adding one. Every link
  between the lists must carry the view (`listHref` in course-frame.ts does), or the reader is asked again.
  - A page is drawn for its `view`: ask `shows(view, 'phd')` or `shows(view, 'mscse')` before drawing a column, a
    sentence, a filter or a section, and never hide it with CSS. `COLUMN_OF` (courses-page.ts) says whose a column is.
    New text that names a degree, §3, §4, the DGS or the ADGS needs a wording for each view. `checkDegreeViews`
    (drive-app.mjs) reads every word of the six one-degree pages for the other degree's.
  - `onlyOtherDegree` (course-lists.ts) leaves out of “ND CSE courses”, its schedule and its tab's number a course that is
    in the rules for the other degree alone; a search and a link to the course (`linkedCourse`) bring it back, answering
    “No”. The other two lists leave out nothing: “a course that is not here has not been reviewed yet”.
  - “Who to contact” is whole in every view and beside the question (DGS).
- **What the three share:** `src/ui/course-frame.ts` (the codes in words are in course-answers.ts) — the band, the tabs (`listTabs`), “Also
  found” (`showAlsoFound`), what an empty search says (`nothingFound`), the notices, the contacts, the footer. `courses-page.ts` draws the first page,
  `reviewed-courses-page.ts` the other two (`renderList` is their common body).
- **A tab does not load the page again:** `go` in src/ui/course-rules.ts puts the other list's address in the history and
  draws it into a new box; the tab stays a real link, for a new tab or where history is refused. `popstate`
  draws the list the address names. Whatever a list leaves running must check that it is still on screen (the
  two address timers do). A listener on the window, the document or a media query goes through `whileShown`
  (course-frame.ts), which `leaveList` takes off: bare ones held every list drawn before, 40,000 elements after
  twelve changes of tab (`checkListsLetGo`).
- **The tabs' place:** `.list-tabs` stands on the white bar's upper edge, so the band of these three pages is
  44 px taller (`.courses-page .masthead-band`); on a phone the word “courses” is for screen readers only.
- **Never on the page:** the ExternalCourses tab's `notes`, `decided_on`, bare box and row order
  (tests/course-lists.test.ts reads the source for the first three). A university's name is printed as it stands
  in the sheet (DGS 2026-10-07).
- **In a frame** the tabs are the only way between the lists, so they show there too, keep `embed=1`, and change
  the list inside the frame.
- **“Non-ND courses” has two shapes:** a closed `<details>` for each university, and, while a search is on, one table of
  what it finds (`foundTable`, a `tbody` for each university). As sections, sixteen answers were sixteen tables with
  the same five headings.
- **A table's box is a keyboard stop only while it scrolls** (`reachScrollers`): 25 open universities were 25 stops on
  tables that never scroll. On a phone a row's answers start a line of their own (`tr::after` in style-courses.css),
  whatever the number and the title leave.
- **Checks:** `checkThreeLists` in drive-app.mjs; both new pages in drive-a11y.mjs, every university open, and the
  search's table.

## The two tabs of Notre Dame courses (DGS 2026-12-26)

The sheet's Courses tab holds the CSE courses, and **NonCSECourses** (key `noncse`, gid 1226202601) those of
the other departments, with the same columns. The engine does not know: `rulesFromCsvTexts` parses both with
`parseCoursesTab(text, issues, tabName)` into the one `rules.courses`, and each `RuleCourse` keeps its `tab`
beside its `sheetRow` for the messages only.

- **The number decides, not the tab.** `isCseNumber` says what a course is; a row in the wrong tab is read all
  the same (`validateCourses`, `homeOf`), with a warning only the sync's log carries. That is what let the rows
  move with no student seeing a gap: new tab with copies, then the app, then the old rows deleted. The same
  order, backwards, undoes it. Never make the app refuse a row for its tab.
- **One course and term in both tabs:** the row in the course's own tab wins, whichever is read last. While the
  two say the same (`sameRule`) only the log says so; when they differ both pages warn (`onPage`).
- **Optional, like ExternalCourses** (`OPTIONAL_TABS`, types.ts — the one list the loader, the snapshot, the
  fingerprint, the head start and the sync read): alone it fails to a page that says so (`tabsNotLoaded`: the
  banner, the stamp, the list's own page, the search, “Why?”), and its courses wait for the DGS. A saved copy
  from before it existed has no `noncse` key: its non-CSE rows are in `courses`, and nothing is called misplaced
  (`apart` in `validateCourses`).
- **`SHEET_TABS` is an order:** the rules' fingerprint is made in it, so a new tab goes LAST; every saved copy in
  git history then keeps the fingerprint its students' files carry.
- **The schedule's semester** is counted over the rows of both tabs (“The schedule cards' dating”, above).
- **The review request** gives its paste-ready rows per tab (`ndSection` in review-request.ts).
- **Tests:** `tests/two-course-tabs.test.ts` runs every scenario and the course pages with the rules in one tab,
  in two, and with rows in the wrong one; `checkTabsNotLoaded` in drive-app.mjs blocks each tab in turn.

## The design (DGS 2026-12-22) — the look, and where each part lives

DECISIONS 2026-12-22 (four rows) says what was decided; this is how it is built.

- **The band** is `.masthead-band` inside `header.masthead` on both pages: `mastheadTop(page, program)`
  (src/ui/page-band.ts since 2026-12-24) draws its first line — the University's mark and the department (`brandLockup()`,
  src/ui/brand.ts), the two pages as tabs (`nav.site-nav`; the page you are on is a `span` with `aria-current`, so it adds no tab
  stop) and the theme switch — and `.masthead-body` holds the title, the introduction and the contacts.
  It runs edge to edge by a negative margin over `#app`'s gutter, never `100vw`, which counts the scroll
  bar. In a frame (`html.embed`) it is only a wrapper: no ground, no name, no tabs. On paper it is dark
  text on white, because browsers drop backgrounds. `cardBrand(tool)` repeats the name at the head of the
  opening dialog, and the loading card has the same head, written as HTML (`src/ui/loading-card.ts`).
- **The University's mark** is two of its own files, byte for byte (`src/images/`, `tests/brand-mark.test.ts`):
  the white academic mark, and under 768 px the white wordmark, in the first 50 px of the page. Its rules
  (onmessage.nd.edu, “Header and Favicon Requirements” and “Academic Mark”) fix the size, 200 px, and a clear
  space of a shield's width, 38 px, which is where the band's paddings and margins come from: `checkMark`
  measures them at seven widths, so a band made lower fails. It stands at the left end by the DGS's word
  (DECISIONS 2026-12-23), though those rules name the upper right corner. Never recolour, crop, redraw or animate it. It is
  drawn as a CSS background so that a redraw of the page never makes it blink; the University's name is text
  in the same element, which paper and forced colours show instead (white on white otherwise). The text and
  the cards under the band start 40 px in, like the white bar's own.
- **The white bar on its lower edge** is `.masthead-tools` on the self-check (program, tools) and
  `.page-bar` on the course list (`pageBar()` in courses-page.ts: links to `#qualifier`, `#schedule`,
  `#all-courses`, and the search). The bar's search clears the row filters, keeps the view and the sort,
  adds a step to the browser's history (`#all-courses`: Back returns to the top, a reload to the list), scrolls
  to the list (on a phone to the count line, past the filters) and focuses the section, not a box
  — a focused box opens a phone's keyboard over the answer. The list's own box is the same filter:
  `refreshTable` keeps the bar's in step, and an emptied bar takes its search away. A phone has “Clear
  filters” under the count (`clearHere`), because the bar's own is folded there.
- **Typefaces**: two files in `src/fonts/`, Latin letters only — Libre Franklin in every weight, Lora in the
  one weight the headings use, 600 (22 KB; the file of every weight, 38 KB, until 2026-12-24) — `font-display: swap`; Vite
  gives them hashed names. They must stay above 4 KB (Vite would inline them as `data:`, which the
  page's policy refuses) and must never come from another host (`tests/typefaces.test.ts`). Lora is for
  headings and the score line (`var(--serif)`), Libre Franklin for the rest (`var(--font)`). The Print
  file carries both inside it since 2026-12-23 (`embeddedFaces`, results-page.ts). Until the files arrive, the
  device's Arial and Georgia stand in, scaled to the same width (`… Wait`, `size-adjust`), so on a slow
  connection the lines keep their breaks; a new typeface needs its own three percentages, and a heading in
  another weight needs another file first.
- **The ring** has a band for each count of the headline beside it, in that count's colour: met, conditionally
  met, and — only when there is any — overdue (`dial()` in report.ts).
- **On the panel `--navy` is white.** Anything placed in the score panel with a ground of its own (the
  simulation's chip had `--card`) turns white on white: give it no ground.
- **Qualifier cards** are equal columns of at least 428 px, what today's longest course line needs (390 px below
  1,348 px, where a few titles wrap so that three columns stay); a longer title from the sheet wraps. Libre Franklin's figures are not of one width: a course number has a `min-width`.
- **The course list's widths** (2026-12-26): eight columns fit from 1100 px with a wide window's air (10 px a side, Type and Typically offered on one line), so there the wrapper stops scrolling and the heading pins to the page (`style-courses.css`, “Above 1100 px the table fits”). Nine — “DGS reviewed” comes back while a row awaits the DGS (2026-09-18) — need 1,153 px that way, so `table.course-rules.nine-columns` (set by `table()` when that column shows and no view hides one) takes the narrower band's 6 px and lets those two cells wrap up to 1279 px; on portrait paper its cells keep 3 px a side, where eight keep the print rules' 5 (A4's 717 px: nine needed 726 with 5, 690 with 3). A new column, or a cell made unbreakable, is measured at 1100 px framed and on its own page: the e2e's `checkNineColumns` (Chrome is served a pending row; Safari's engine and Firefox measure the live sheet's list when it has one) and `checkPhone`. A check that names the list's columns allows for “DGS reviewed” (`checkListAnswers`, since 2026-12-26).
- **Colours** are tokens as before. New ones: `--band*` (the band and its inks), `--panel-*` (the status
  inks on the navy panel), `--btn*`, `--link`, `--badge`, the three shadows, `--warn-mark` / `--due-mark`
  (shapes, which need 3:1, not text) and `--i-*`, the four status drawings as `data:` images. The score
  panel (`.audit > .scorehead`, `.audit > .meters`, `.summary-mobile`) does not have rules of its own for
  each colour: it sets the ordinary tokens to the panel's inks, so whatever is drawn in it reads.
- **The status mark** is `.req::before`, drawn by CSS from the card's `s-…` / `req-overdue` / `req-duesoon`
  classes, the ones that coloured the left edge until 2026-12-22. It adds no text: the pill says the status
  in words, and tests compare headings by their exact text. A part of a requirement (`.req-sub`) has a
  smaller mark and an unfilled pill, so the filled pills count what the score counts. `.audit.untouched`
  (nothing entered) greys marks and pills.
- **A card's lines** are a wrapping flex row: title and pill, facts, “Relevant Policies” at the right of the
  facts' last line (under a list of facts, which has the whole row), “Why?” at the left on that line or the next
  (2026-12-24), “Courses counted” under them. The open
  fold is pulled up to the line it stood on (a negative margin the height of its line; on a phone its line
  reaches up instead), so the point that opened it closes it (`checkPoliciesStayPut`). At 600 px and below `.req-head` is `display: contents`,
  so the pill goes under the title with “Relevant Policies” closing its line. A closed fold's unseen contents are
  still laid out in Chrome, in that narrow place: `checkWordsKeptWhole` opens every fold to measure.
- **The floating boxes** are as wide as the report column: app.ts writes its width to `--report-w` from the
  ResizeObserver that measures the boxes. `html.score-visible` (the phone's score is on screen, so its bar is
  away) lets them stand at the window's edge — both rules, `.attention.floating` and `.warnings.floating`, or
  Next steps covers the warnings (`checkBoxesApartOnPhone`). On a phone the warnings box is at most 26vh
  tall, and `two-floats` still caps the open pair (25vh + 20vh).
- **Phone rows of the course list** are the same table: each `tr` is a wrapping flex row, `data-short` is the
  short name printed before a value (`data-label` stays the column's own), `.is-regular` hides the usual type.
  On paper they are tables again.
- **Checks:** `checkBand`, `checkMark` (and `checkContactWhilePrinting`: its words are dark on paper), `checkDockedBoxes`,
  `checkCardStripes` (the marks' colours) and the bar's search in drive-app.mjs; the status word's place on a phone in drive-a11y.mjs. A visual change is judged in all
  three engines: Firefox and Safari keep an input at its default 20 letters unless its width is set
  (`.bar-find input`), which pushed a 320 px page sideways while Chrome passed.

## The missing transcripts first (DGS 2026-12-27)

- **While a wanted transcript is missing, the list of them stands where the results would.**
  `src/ui/missing-transcripts.ts` (DOM-free) is the one answer to which transcripts a record waits for:
  `transcriptsState(student)` gives `wanted`, `missing`, `skipped` and `earlierOpen`. The list, the line on the
  results, the phone's bar, the first of the Next steps, the two request cards, the advisor summary and
  next-step.ts all read it. Never
  work out “is a transcript missing” anywhere else.
- **Wanted:** the Notre Dame transcript always; the Previous rows the answers put on the page
  (`previousRowsShownWith(student, [])` — not a row only an import under way keeps there). **In** = a course of
  it is on the record, typed ones too: a graduate course typed by hand says no program, so it stands for
  whichever graduate transcript is wanted. An empty graduate row beside one with courses is wanted only for
  `elsewhereDegree: 'both'`.
- **`listComesFirst`** decides. “Continue without them for now” is kept by state.ts `rememberContinued` in
  sessionStorage (`cse-degree-audit/v1/without-transcripts`: the day, the ids that were missing, whether the
  record was empty), never on the record, so a saved file does not carry it. It lasts for the tab and the Notre
  Dame day; a transcript missing now that was not then brings the list back; pressed on an empty record, it
  ends with the first entry. Reset forgets it (`forgetContinued`). Where storage refuses, the page's memory
  holds it.
- **app.ts `render()`** puts `transcriptsFirst` (`src/ui/transcripts-first.ts`) in `renderReport`'s place, and
  `transcriptsFirstSummary` in the phone's top block. The report is still computed; only its drawing waits.
  `resultsWait` holds the reason while the list stands: `printButton` and `advisorSummaryButton` are inactive
  with it, and the links that go to a result card (`.req-link`) go to `#report`. Anything new that shows or
  sends results asks `resultsWait` too. Not touched: the review request and the Grad Admin's requests; both
  cards say what they may lack (`requestsLackNote`, RequestCardArgs `transcriptsNote`), and stop none. On the review
  card that box also says when open earlier-degree answers decide about courses it lists (`answersDecide`); the
  `review.answer-first` line says it only in simulation mode, where the box does not stand.
- **The list's Import presses the row's own** (`importKey(id)`), so the preview, the one-at-a-time rule and the
  Add are the card's. While a preview is open both are inactive.
- **On the results** `notImportedNote` stands right under the score, in the report and in the phone's top block;
  a computer's floating Next steps box may cover it, so the first step says it too (`transcripts` in
  `STEP_KEYS`, never a target of the ring: `pendingOn` asks for each transcript by its own id). results-page.ts
  copies the line with the report, without its button.
- **Simulation mode** never shows the list: nothing can be imported there. The line stands without its button.
- **Checks.** session-common.mjs `open()` goes on past the list as a student would (`goOnWithout()`), because
  nearly every check looks at results. A check that presses Reset, clears sessionStorage or loads the page
  without `open` needs `goOnWithout()` again, or it finds the list. The list itself: tests/missing-transcripts.test.ts,
  `checkMissingTranscripts` (drive-a11y.mjs) and `checkListUntilAllIn` (drive-transcript.mjs, real imports).

## One line under each of the two semesters (DGS 2026-12-27)

- **`src/ui/standing-notes.ts` (DOM-free) has every word** under the entry semester (`entryTermNote`) and the
  bachelor's award (`bachelorsNote`): `line` (in view), `confirm` (“Looks right” after it), `waiting` (the yellow
  box) and `more` (a paragraph each, behind “Relevant Policies”). app.ts `standingNote` draws one; the box is a
  `div.standing-note` with the class `entry-note` or `bachelors-note`, and stands there in every state. **What
  waits for the student has the class `warn`** — a check for “is it settled” looks for that, not for the box.
- **A line has no “§” and no reason.** But what the student needs in order to answer is never only behind the
  selector: whose semester it is, and when the transcript's second semester is the right one.
- **The second semester's condition** (`whenTheOther`) is read off `entryTermInferred.alternative.why`, the
  sentence parse.ts `inferEntryTerm` writes and a saved record keeps. Reword one of the three there and the line
  falls back to “Fall 2024 is also possible”; tests/standing-notes.test.ts runs the reader itself, so it fails.
- next-steps.ts asks for the same semesters with its own sentences and conditions; change both together.
- next-step.ts `boxOf` rings the whole `.standing-note`, not the line.

## “In progress” and “Not met” (DGS 2026-12-24)

- **The engine says what is under way, the page picks the word.** `RequirementResult.underWay` names what
  has begun and will count toward an open row. report.ts `statusWord` reads “Overdue” first, then “In
  progress” when `underWay` is there, else “Not met” (`isNotMet`). The statuses did not change:
  `in_progress` still means that what is coming would be enough, `unmet` that it would not. Never take a
  status for the pill's word.
- **Begun** means the course's semester is this one or an earlier one (context.ts `hasBegun`; residency.ts
  `notBegun` asks the same). A course of a later semester keeps its grade IP and its tier;
  `Contribution.startsIn` holds its semester, and it is worded “registered for Spring 2027”. A course whose
  semester has ended without a grade stays “in progress”: the record is taken at its word, and a warning
  asks for the grade.
- **Who sets it:** `thresholdRow` through `comingCredits`, `seminarRow`, `residencyRow` (this semester while
  a course of it has no grade, else the run itself), `gpaRow` (the first semester), `coreRows` (a course at
  another university too), `categoriesRow` (`comingLine`: only courses that add a group), the qualifier card
  (courses for its open parts; those for the nine credits only once the parts are done), `msAlongTheWayRow`,
  `approvalsRow`, and the transfer row while only a retake holds the request. `furthestBehind` gives the core
  card what any open area has.
- **“Not met” is in red, the words alone** (DGS 2026-12-25). report.ts `pillWords` puts them in a span of
  their own, `.not-met`, and style-app.css colours it with `--bad` on every ground: the grey pill, a near
  deadline's orange, a part's word without a fill, a page with nothing entered yet. The pill and the empty
  ring keep their grey, since red as a whole means “Overdue”. In the emails the colour is `notmet`
  (email-html.ts): the grey ground, or the deadline's orange, with red words and the empty ring. A status
  row that says “Not met” by its own label (the MSCSE along the way) is red too: both ask `statusWord`.
  Checked by `checkNotMetRed` in drive-app.mjs and tests/email-look.test.ts.
- **A new row that can be open sets `underWay`, or it reads “Not met”.** Its facts name the same items, and
  start with `NOW_LEAD` (“In progress: ”) or `registeredLead`; tests/under-way.test.ts checks every row of
  every scenario, the Next steps box and the headline's counts (`openCounts`).
- **Do not read these sentences back.** The emails' to-dos take credits from `contributions` and “the courses
  would complete it” from `completingCourses`. A pattern on the old sentence broke one to-do in the first
  version of this change; one pattern is left, on the below-the-floor note with its retake.
- **A met credit row** names what is still being taken in a `{ note, summary }`: the page has it in “Courses
  counted (… · 2 to come)”, the emails say it.
- `tests/verdicts.json` does not hold the two words, only the status and a row's own label.

## “Why?” — the course rules as the explanation (DGS 2026-12-24)

- **Two places** (src/ui/course-why.ts). `whyFold` under a course of the coursework table draws what
  `courseWhy` says. `cardWhy` shares `listingsFor` across cards in one render and is handed to report.ts as `renderReport`'s
  `why`, so report.ts still knows nothing of the rules or the record. What is said is apart from how it is
  drawn, so the tests read it without a page.
- **What a course's row answers** comes from src/ui/course-answers.ts (`asAnswered`, `coreAreaOf`, `sharedCap`,
  `capNote`, the labels, and where the row stands), which the public lists draw with: change it there and both
  sites say it. The words for core knowledge and specialization are here and on the lists apart: keep them alike.
  Which row decides is the engine's own choice: `resolveRuleRow`, and `externalRuling` (src/data/external.ts),
  which the engine calls too.
- **What a card makes of a course comes from the report, never from the rules again:** a credit card's own
  `contributions`, for the areas and categories the cards a course's line names (`counts`), and the category a
  flexible course is counted for (`placedIn`, which the specialization row says; not the student's pick, which
  the row may set aside). The first version worked it out from the rules and left out the courses of an earlier
  Notre Dame degree and the ones taken as an undergraduate. tests/course-why.test.ts compares the two over
  every scenario: a course the card counts is on the list, and one it does not count, or that waits, has a word.
- **What is read from a line's text** is what no field holds: the limit that stopped a course (`overLimit`), a
  grade below the floor, a passed grade that earns nothing, an Incomplete past its deadline, an attempt another
  replaced, and credit accepted on the Notre Dame record. A test lists those phrases and fails when the engine
  no longer writes one. No word may stand for a grade, since the Print file copies the cards (`withoutGrades`;
  a test runs every word through it).
- **A link names the course after the “#”.** Never in a query: the query of a page's address is sent to the
  server, and the page promises that nothing about the student is. The page it opens must not write one
  either: `applyHash` (courses-page.ts) shows a course its list hides by ticking “Include retired courses”,
  not by searching for its number, because the page writes a search into its address. In a frame the link
  goes to the ND page that frames the course rules, which cannot be sent to a row, and says so (“Open the
  course rules”).
- **Another university's course** has a row of its own to land on: `externalAnchor`, its number and its title.
  On a wide window the headings of its table stay over it (style-courses.css, `.universities`). A ruling on a
  course of an earlier Notre Dame program is on no list, so its “Why?” has no link.
- **On the card** “Why?” stands at the left under the facts and “Relevant Policies” at the right; report.ts
  orders the two as they are drawn, for the keyboard. Both open where they were pressed (e2e
  `checkPoliciesStayPut`); `checkWhy` walks the rest. In the table it is the last thing in the cell, under what
  the student has to answer, and its `data-key` names the course: keyed by row, it jumped to the next course
  when one above it was removed.

## What loads when (DGS 2026-12-24: “make the app and the course site more lightweight”)

A page's first download holds what it draws before anyone clicks. The rest comes later, and what a
click asks for says so when it cannot load.

**Before the script has arrived** (2026-12-29; the script is the largest file, 1.5 s on a slow phone
connection) a page's own HTML already does two things:

- **It asks for what the script will need**: the sheet's six tabs, and `data/snapshot-meta.json` from its
  own server, once — the answer's `Date` header is the clock, its body the rules' date (`<head>`,
  `src/data/head-start.ts`; taken over by `load.ts` `takeHeadStart` and `siteAnswer`). GitHub's cache
  sends a fresh `Date` with every answer (measured 2026-12-29). A second request to our own server at
  the start needs a reason.
- **It shows the loading card.** The build writes it where the HTML says `<!-- loading-card: the page's
  name -->` (vite.config.ts `firstCard`), from the one function that knows what the card looks like
  (`src/ui/loading-card.ts`: no DOM, no import that needs the bundler); `loading.ts` finds its parts by
  class and `data-step`, and only ticks and fills them. Until the script is there the card has the class
  `first`: the device's own faces (`--font-wait`, `--serif-wait`), because a web face asked for then
  arrives ahead of the script and holds it up. Without JavaScript nothing marks `<html data-theme>`, so the
  card is not shown and the `<noscript>` text stands. In a frame its head is hidden. A page whose script
  never arrives shows the card and no more, where it was blank before. Held by
  tests/loading-card.test.ts and drive-app `checkFirstCard`.

| when | what loads | asked for by | when it cannot load |
|---|---|---|---|
| Import is clicked | pdf.js and its worker (`pdf-warm.ts`); `nd-upload.ts` or `external-upload.ts` | `nd-row.ts`, `external-rows.ts`, while the file picker is open | the row's message, once a file is chosen |
| a file is chosen | `transcript/parse.ts` or `external.ts`, `style-preview.css` | the row's change handler | the row's message |
| “Try OCR” | `transcript/ocr.ts`, tesseract.js, the four files of `public/ocr/` | `external-upload.ts` | the row's message, the offer kept |
| the page is idle and the record offers a request (or at a request's click, if that comes first) | `request-emails.ts` with both builders, `email-html.ts`, `email-why.ts`; `copy-dialog.ts` | app.ts `requestFiles`, through `idle.ts` or `openRequest` | nothing while idle; at the click a toast with Reload (`loadAtClick`, `cannotLoad`) |
| Send summary to advisor | `advisor-summary.ts`, `copy-dialog.ts` | app.ts `advisorSummaryButton` | the same toast |
| Print | `results-page.ts`, `advisor-summary.ts` | app.ts `printResults` | the same toast |
| a page of course rules is idle (or a tab is pressed first) | the other script: `courses.ts` or `courses-reviewed.ts` | `course-rules.ts` `bring` | the link is followed as a page load |
| a PDF is dropped on the request check (“Read the scan”: the text recognition too) | pdf.js and its worker, `transcript/parse.ts`, `transcript/external.ts` (`transcript/ocr.ts`) | `check/read-transcript.ts` | the file's own line, “could not be read”, which counts as something to look at |

- **Why while idle and not only at the click.** Some browsers let a page copy only during the click
  itself, and every one refuses about five seconds after it; a click that first has to load the email's
  builder copies nothing there. Offline, or after a deploy, it had no email and no list at all, where
  the page had always given both. Idle, the files cost the first draw nothing. Not while the browser is
  offline (`whenIdle` is false then): Safari's engine remembers an `import()` that failed until the page
  is reloaded; Chrome and Firefox ask again.
- **A transcript's readers are never fetched ahead** (the rule of 2026-10-07 stands): they are half a
  megabyte that most visits never use.
- One static import of such a file, from anything a page loads at start, brings all of it back into every
  visitor's first download. tests/first-download.test.ts, request-emails.test.ts,
  course-pages-download.test.ts (one walker, tests/helpers/first-download.ts) and preview-styles.test.ts
  keep that out. After moving code: `npm run build && npm run bundle-report`.
- What the click makes reads `shown` (app.ts), the record and the report of the last draw, after drawing a
  change the click itself made as it left a box: an email, the summary, Print and the page behind them
  cannot differ.
- vite.config.ts keeps the course lists' scripts out of the build's preload links (`modulePreload`): each is
  also the script one of the pages starts with, and in Safari's engine a preload that failed once left that
  page blank, reload after reload.
- Older notes in this file name the old home of what moved:

| was in | now in |
|---|---|
| external-upload.ts | external-rows.ts: the rows (`slotRow`, `previousRowsShown`, `ndTranscriptSkippable`, `importsBusy`, `resetPriorImports`, `importError`, `failSlot`, `inSlot`, `transcriptsInSlot`, `unofficialSlotNote`, `bachelorsEstimateAfterRemove`, `ndRowLabel`, `ExternalCardArgs`). The change handler's body is `readPreviousTranscript`, still in external-upload.ts |
| external-upload.ts, report-problem.ts | reader-problem.ts: `readerProblemLink`, `transcriptProblemHref`, `maskShape` |
| nd-upload.ts | nd-row.ts: `ndTranscriptUpload`, `takeNdImport`, `putBackNdImport`, `resetNdImport`, `ndImportError`, `ndImportReload`, `NdUploadArgs` |
| background-read.ts | background-from-transcript.ts: `readBackgroundFrom…`, `sameUniversityReading` |
| grad-admin-request.ts, review-request.ts | request-items.ts: `requestItems`, `transferAmount`, `partReason`, `advisorTransferList`, `capFor`, `qualifierCourseComponents`, `GradAdminRequestKind`, `reviewCardLine` |
| copy-dialog.ts | dialogs.ts: `openModal`, `returnFocusTo`, `confirmDialog`; contacts.ts: `MAILTO_BODY_LIMIT` |
| email-html.ts, email-why.ts | words.ts: `plural`, `programShort`, `fullerTitle`, `unofficialTranscriptSlots`, `NEXT_LABEL`, `firstPerson`, `msLimitPassedClause`, `DONE_SEMINAR_RE` |
| page-frame.ts | page-band.ts: `mastheadTop`, `clockBanner` |
| data/external.ts | data/names.ts: `normalizeUniversity` and its cache, `isNotreDameInstitution`, `isCseCourse`, `subjectCodes`, `isJohnsHopkins`, `hasNoCourseId`, `courseName`, `courseIdKey`, `normalizeCourseId`, `normalizeCourseTitle`, `expandInstitutionAbbreviations`, `schoolKey` |
| engine/term.ts | engine/term-name.ts: a semester's name, order and date |
| transcript/nd-markers.ts | data/other-notre-dames.ts: `otherNotreDameSpans`, `namesOtherNotreDame` |

- **The heading typeface** is one weight, and the ◐ of a row in progress has a named font of its own
  (`@font-face 'Half Circle'`, style-app.css): without a name the browser went through the device's fonts
  for that one character at the first layout.
- **The build's commit** is in each page's `<head>` and never in a script (`src/ui/build-info.ts`), so a
  deploy that changes no code renames none.

## Invariants — keep these true

1. `npm test` and `npm run build` green before anything merges; `npm run e2e` for UI changes.
2. No network calls at runtime except the sheet fetch. No analytics ever. Student data —
   including uploaded PDFs — never leaves the browser (the page PROMISES this for FERPA;
   see the footer and MAINTENANCE.md).
3. Engine purity: no DOM/fetch/`Date.now()` in `src/engine/` — "today" is an argument.
4. Never guess: unknown course / missing parameter / unapproved thing ⇒ needs-review or
   cannot-evaluate, with the sheet problem named in plain English.
5. Every requirement function keeps its handbook sentence quoted above it; the requirement-id
   registry and fixtures must stay in sync (a meta-test enforces both directions).
6. Sheet schema is a human contract: changes need DGS sign-off + `data/README.md` +
   `MAINTENANCE.md` + fixtures/samples updated together.
7. Handbook beats code; DGS decisions live in `docs/DECISIONS.md` — read before overruling,
   append when a new call is made (date, question, decision, who).
8. No regex lookbehind in `src/` (2026-10-10): esbuild silently turns one into a run-time
   `new RegExp`, which Safari before 16.4 cannot compile — two of them blanked both pages there.
   `tests/browser-support.test.ts` enforces it; write the check out in code instead
   (`otherNotreDameSpans`, `campusNamedAt`, `splitStatements` are the patterns). pdf.js stays on
   its LEGACY build (same test). Since 2026-12-24 the build keeps private and static class members and
   `?.` as written: `src/` holds none of the first and no spread argument after a `?.` (same test).
9. Only synthetic records on GitHub (DGS 2026-12-04): a fixture, test, comment, doc or commit message
   never carries a line, grade, term, course list, identifier or figure from a real record (a student's
   or the DGS's own). Pin a real misread with lines invented fresh in its shape. The history was
   rewritten on 2026-12-04; anything copied from a record before then was replaced. Since then,
   nothing from a transcript at all (DGS 2026-12-04): no line, title, name, date or key wording —
   tests imitate a layout in invented words; only the generic layout vocabulary the reader must
   recognize (headers, section headings, totals labels) appears in code. Write a test’s lines fresh, never by
   swapping words in a record’s line (2026-12-06: five tests made that way were rewritten). Before
   committing a fix found on a real record, compare the diff’s added lines and the commit message
   with the record’s text in the scratchpad — its cells, quoted strings and three-word phrases. Only
   layout vocabulary, generic English and university names the sheet already lists may match. The history was rewritten a second time on 2026-12-19
   (a student's given name in a request quoted in STATE.md — a quoted request is read for a name before it is committed; DECISIONS 2026-12-19). A clone from before the
   later rewrite is never pushed from or merged back: `tests/no-pre-purge-history.test.ts` fails when HEAD's
   history holds a pre-purge commit (GitHub's “recontamination” warning), so the merge-test-push
   routine stops there — re-clone instead. The production build ships source maps (`vite.config.ts`
   `sourcemap: true`; `npm run bundle-report` reads them), so a comment in `src/` also reaches the
   public site and its Pages build artifacts; the four builds made before the purge were deleted on
   2026-12-05 for that reason.
10. A number the department sets is read, never typed (red-team RT-141, 2026-12-10): a card title
   (`titleCount`/`titleCountWord`) and every sentence that repeats its number (`countWord`/
   `ordinalWord` in context.ts; on the page `src/ui/sheet-numbers.ts`) read the Parameters value the
   row reads, so a Parameters edit stays the whole change. Only the Graduate School's own numbers
   (README § A5b) and quoted handbook sentences are literal. `tests/sheet-numbers-in-sentences.test.ts`
   runs every scenario under a tightened sheet and fails on a typed handbook number.
11. A step the page does not check is a date line and nothing else (DGS 2026-12-19): no status, no
   deadline alert, no date box, no Next step, no review item, no to-do, no place in a request to the
   Grad Admin — its date lives in `dueLine`, never in `deadline`. `tests/dates-only.test.ts` runs
   every scenario and fails on any of these. A saved file keeps the dates the page stopped reading.

## How to verify like the original session did

- `npm test` — scenario fixtures in `tests/scenarios/*.json` (schema: student + pinned
  `today` + rules patch + expected status/detail substrings per requirement id). Add one per
  bug, forever.
  `tests/verdicts.json` (2026-10-11, item 3) pins EVERY row of every scenario — status, statusLabel,
  `progress.have/need`, deadline state (`tests/verdict-table.ts` `verdictOf`); `tests/verdicts.test.ts`
  lists each change. An engine change that moves a verdict: put the list in the reply for the DGS,
  then `npm run verdicts -- --update` and commit the file with the change. The `life-*` scenarios
  are whole degrees with every row pinned; `tests/missing-parameter-never-passes.test.ts` (item 1)
  re-runs every scenario with each engine key removed, and (round 4, P4-data-2) with each number or
  grade cell mistyped. `heldForMissingParams` (context.ts) reads each key with ITS reader
  (`PARAMETER_READERS`: grade / codes / courses, else number) — any text is a code list, so the
  first version let a mistyped number pass; a dated OCE is held for the three specialization keys
  too (P4-phd-4). A new hold on a non-number key needs its entry in `PARAMETER_READERS` (in
  `src/data/params.ts` since red-team RT-251, where `makeParameters` reads every known key once so a
  value error reaches `npm run sync-sheet`'s printout). A new NUMBER key needs its kind in
  `NUMBER_KINDS` (RT-057: below 0, not plain digits, a fraction where whole, or past the kind's
  bound is refused; `tests/parameter-values.test.ts` fails on a key without one).
- **Stamps** (2026-10-11, item 8): `Rules.fingerprint` is set in `rulesFromCsvTexts` from the texts
  it was given (`rulesFingerprint`, FNV-1a over `normalizeCsvText` of each tab, a fixed tab order,
  a name separator; an absent optional tab is skipped — and since red-team RT-074 `Rules.tabsNotLoaded`
  names a live load's missing optional tab, which the stamp's source says, "read live without the
  ExternalCourses tab", beside the student's banner `tabsNotLoadedBanner`). `src/ui/stamp.ts` `resultStamp(rules)` +
  `stampLine` / `checkedWithLine` is the ONE wording — footers (`.legal-stamp`), print header
  (`.print-stamp`), the three emails' `stamp` option, and `savedStamp(stamp, auditDate, rows)` in
  the saved and simulation files (`stamp` between `savedAt` and `student`; `validateStudent` reads
  only `student`). `src/ui/build-info.ts` reads the page's `<meta name="app-build">`, which the build
  writes (since 2026-12-24; it was Vite's `__APP_BUILD__`, compiled into the script both pages share,
  and every deploy renamed every script), with a `typeof` guard so node runs. `src/engine/verdict.ts` `verdictOf` is shared by the saved file and the approved
  verdicts. `npm run reproduce` (`scripts/dev/reproduce.mts`) is tested end to end in
  `tests/stamp.test.ts`; the e2e checks the footer, print header, saved file, simulation file,
  the qualifier request and the review request.
- **Course sources** (2026-10-11, item 6): `CourseEntry.imported` {transcript 'nd'|slot, on, app},
  `changedOnImport` (ImportedField[]) and `typedByStudent` are set at Add — nd-upload.ts (Notre Dame
  rows cannot be edited in its preview), external-upload.ts `courseEntryOf(r, p, university,
  imported?)` (the preview row's `read` is snapshotted when the preview is built, after the
  app's own level prefill; `changedFields` compares with canonical course ids), app.ts's
  Add-a-course form. Since 2026-12-22 (DGS) a grade is also set in the course table (`setGrade`,
  src/ui/course-grade.ts): on a row read from a transcript it adds 'grade' to `changedOnImport` and keeps the
  transcript's grade in `gradeRead`, both gone when it is set back; “Import again” replaces the row, so its
  grade too (it is not one of `STUDENT_ANSWERS`). A change made with the mouse can finish the step
  `grades.update` and moves on; one made by keys is `quiet`, or the next key would act on the next step's
  button. state.ts drops a malformed mark. `src/ui/provenance.ts` `sourceOf` /
  `sourcesLine` word them; the engine never reads them. grad-admin-request.ts: `ProcessingTransfer.source`,
  `CountedCourse.source`, a Source column in both tables, “as I entered it” / “as I ticked”; the
  course table is one row per REGISTRATION (`StandingTable.courseEntries`, the k-th listing of an
  id = the k-th definite, non-superseded classified entry). The alpha notice is BETA_NOTICE on both tabs,
  with no along-the-way exception (DGS 2026-11-05; `betaNotice` / `ALONG_THE_WAY_NOTICE` of 2026-10-11 are gone
  — the strip, its Details, the footer, the advisor summary and the processing request's closing read alike);
  BETA_NOTICE itself is the DGS's wording — never edit it.
  The review request has a Source column too since 2026-12-29 (`sourceOf(...).short`: its tables' headings name
  the transcript), and `sourcesSentences` below its line.
- **Left-out courses** (DGS 2026-12-29, “Mark them”): `Student.leftOut` (`LeftOutCourse[]`, UI only; state.ts
  `validLeftOut`), src/ui/left-out.ts, worded by provenance.ts `leftOutLines`. A note accuses a student, so it is
  made only for the student's own act: app.ts's ✕ (`leftOutOf`), nd-upload.ts `untickedByStudent` (not
  `startUnticked`, not `duplicate`) and external-upload.ts `leftOutByStudent` (not a row the page set aside —
  `irrelevant` — whatever set it aside: the reading, `relevelByAward`, `refillTakenAs`; not an answer to an open
  “Taken as”). **A new way to take a course off the record must add its note, and its Undo drop it**
  (`addLeftOut` / `dropLeftOut`); whatever removes or replaces a whole transcript calls `forgetLeftOut` and gives
  the notes back in its Undo (nd-row.ts's snapshot, external-rows.ts). A new way for the PAGE to untick a preview
  row must set `irrelevant`, or the row reads as the student's. `leftOutCourses` hides a note whose course is on
  the list again as the transcript has it. Simulation mode notes nothing.
- **Plan notes** (2026-10-11, item 19): `src/ui/plan-notes.ts` `planNotesFor(rules, realTerm)` returns a
  function for each course. The page reads the schedule semester once on first use. It also computes
  sheet diagnostics once on startup. The course links switch changes cell visibility without redoing
  the audit or saving the record. Plan notes apply to Notre Dame
  courses in a semester after the REAL current one, only in simulation mode (app.ts course cell,
  `.plan-note`). `offered_next` goes through schedule-terms.ts `sheetSemester` + `rowSchedule` so it
  means what the course-rules page means. `LAST_OFFERED_RECENT_SEMESTERS = 4`. The `clock-*` scenarios cross each
  deadline the day before and after; regenerate any of them only with the DGS's approval of the
  verdict list.
- **Problem links** (2026-10-11, item 18): `src/ui/report-problem.ts` builds both mailtos (to
  `deciderContact(program)` — the ADGS on the MSCSE tab, whose DOM rewrite turns “Tell the DGS”
  into “Tell the ADGS”; undefined when `looksLikeEmail` fails). report.ts `renderReport(…, {
  problemHref })` sets the card line (`.req-problem`); app.ts passes none in simulation mode. The previews
  use external-upload.ts `readerProblemLink(key, problem, checkedWith, editable)`, whose href is
  rebuilt in the click handler (the rows change without a re-render). `maskShape` is
  diagnose-transcript.mjs's mask, character for character (2026-10-15 — keep the two identical): every
  letter of every script to A/a by case in ONE callback pass (`\p{Lu}` then `\p{L}` would turn every A
  into a), `\p{N}` to 9, control/format characters to ¤, anything else outside printable ASCII to ?;
  printable ASCII is kept, so a plain-ASCII email is pinned word for word in tests/report-problem.test.ts,
  and `shapeLegend` names ? and ¤ only when a row shown has one (W-CL521). Reports are logged in
  docs/ACCURACY-LOG.md.
- **Notre Dame corpus** (2026-10-11, item 12): `tests/fixtures/nd-transcripts/` + `scripts/dev/score-nd.mts`
  (`ndRowOf` — a transfer-block row's institution rides in the title cell; `scoreNdDocument`) +
  replay's `nd` lane and its `isNotreDame` PDF expectations; rebuild with
  scripts/dev/make-nd-corpus.mts. Sanitizer `finish()` (rules.mjs): called by pdf-io.mjs and the
  `--words` path; recomputes row points and totals, randomizes on any mismatch; tests/sanitize.test.ts
  checks the Notre Dame fixtures' GPA after sanitizing.
- **Totals self-check** (2026-10-11, item 11): `src/transcript/totals-check.ts` `checkTotals(aligned rows,
  PrintedTotals[])` — rows index-aligned with the reader's rows (a line's `rows` are indices; external.ts
  keeps a parallel `rowBlocks` with `rowLevels`, spliced together). parse.ts records six-figure lines
  (`recordTotals`) and exports `totalsMismatchesOf`; external.ts `readPrintedTotals` records Banner's
  labelled term line (since 2026-12-24 also without colons and with "Pts"; a line that names a level,
  `LEVEL_EHRS_RE`, is not the term's) and TOTAL INSTITUTION only. `gpaOf` gives a range: a D counts from
  a D− to a D+, because the app has one grade for the three. nd-upload.ts stores `totalsCheck` on the preview;
  external-upload.ts computes `previewTotalsCheck(p)` at render from `allRows` (the same objects as
  the shown rows). Any new recorded shape needs the corpus guard to stay silent first.
- **Reading fixes by impact** (2026-10-11, item 14): scripts/dev/audit-impact.mts (true vs read rows → two
  audits; unmapped marks left out alike, `rawMarksOf`). external.ts: LEAD_CODE_RE's first branches
  (McMaster, SNU) and last (a one-digit number alone in its cell, `(?=$)` — on OCR lines only with the
  row's credits and a grade or an in-progress block, item 13's full-ladder check); DIGIT_LED_CODE_RE's SNU
  shapes; `inProgressByTermLine`; the winter-range rule in readTermLine; TR rows → transferRowsSkipped;
  `numericFillsRest` with a term column; `fallWinterSession` + the [BGST] suffix; the semester-parity
  rule; the Ladok module filter after CC15; `issuedDegree`; tokensOf strips Oregon's `>N` and P/N `*`;
  the present-tense quarter-hours key. Every one was replayed against the corpora with zero regressions.
- **OCR cell evidence** (2026-10-11, item 13): external.ts sets `evidence` ('credits' | 'mark' | 'totals')
  with `lowConfidence` after the rows are read, on OCR lines only and never on a not-a-transcript document;
  `totals` re-uses item 11's `checkTotals` on `totalsRead`. external-upload.ts titles the ⚠ with
  `OCR_FLAG_TITLE[r.evidence ?? 'confidence']`. tests/ocr-evidence.test.ts. The bench's flag recall counts the
  Notre Dame seeds, which are never flagged (the Notre Dame import refuses a scan): OCR-BENCHMARK.md gives
  both counts. e2e: the `scanClean` and `scannerLayer` fixtures in scripts/e2e/run.mjs.
- `npm run e2e` — real headless-Chrome pass (see `.claude/skills/run-app/SKILL.md`); since
  2026-09-05 it ends with the accessibility/phone driver (axe-core zero-violation gate, dialog and
  focus-preservation keyboard checks, 390 px no-sideways-scroll check on both pages). `E2E_ONLY=`
  a substring of a driver name runs just that driver while iterating.
- `E2E_BROWSER=webkit npm run e2e` (or `npm run e2e:webkit`) — the same drivers on Safari's engine
  (Playwright's WebKit build; one-time `npx playwright-core install webkit` per Mac), screenshots
  in `.e2e-out/webkit/`. Run it too whenever layout changed — Chrome alone missed a Safari-only
  bug on 2026-09-06.
- `E2E_BROWSER=firefox npm run e2e` (or `npm run e2e:firefox`, 2026-10-10) — the same drivers on
  the installed Firefox, headless, over WebDriver BiDi (`scripts/e2e/firefox.mjs`; no dependency,
  a throwaway profile), screenshots in `.e2e-out/firefox/`. Run it with WebKit's whenever layout
  changed: Firefox alone draws a number box's spinner at all times, and alone printed the
  report's folds open. `E2E_PORT` / `E2E_DEBUG_PORT` move the ports. Runs side by side are
  independent since 2026-12-19: the files a driver hands to the page (a record to load, a file of
  the wrong type) go through `runFile()` (`scripts/e2e/example-record.mjs`), a folder per preview
  port in the temp folder. Until then every run wrote the same "…-example-phd.json", and a browser
  now and then loaded the record the other engine's run had just written — a check failing on a
  record that was never its own is that, not the page. A new driver file goes through `runFile()`.
- `E2E_BROWSER=opera npm run e2e` (or `npm run e2e:opera`, 2026-10-10) — the installed Opera
  through `cdp.mjs`, exactly as Chrome (Opera is Blink). `E2E_HEADED=1`: Chrome or Opera in a real
  window (`Runtime.evaluate` then runs as a user gesture — a script click is no gesture, and Opera
  held the clipboard write open). `E2E_BLINK_PREFS`: browser preferences in the fresh profile —
  Opera's “Force dark pages” is `ui.webkit.force_dark_mode_enabled_proxy` +
  `webkit.webprefs.force_dark_mode_enabled` + content setting `force_dark_mode: 1`. Opera's
  repaint ignores `color-scheme` (`only light` too), so the page detects it instead
  (invariant: `FORCED_DARK_LINK` in `src/ui/theme.ts` and both pages' first-paint scripts agree —
  `tests/theme.test.ts`), and Auto shows the page's own dark theme.
- `E2E_BROWSER=safari npm run e2e` (or `npm run e2e:safari`, 2026-10-10) — REAL Safari over
  classic WebDriver through `safaridriver` (`scripts/e2e/safari.mjs`; one session, a tab per
  driver; print media emulated as in Firefox; evalJs is an indirect eval inside Execute Async
  Script). Needs "Allow remote automation" (Safari → Settings → Developer) once per Mac, an
  unlocked screen and the automation window left visible (it stops at once if Safari draws no
  frames); the window's 336 px minimum makes the 320 px checks measure 336 px. First full run
  2026-10-10, Safari 26.6.2: all four drivers pass.
- `npm run sync-sheet` — fetches the live sheet, prints its diagnostics, and rewrites the
  snapshot only if the sheet content changed (it says which tabs).
- Read screenshots you take. A wrong verdict is easier to spot in the rendered report than in
  JSON.

## Recipes for the asks you'll probably get

- **"New handbook year"**: the DGS replaces `policy-sources/CSE-Graduate-Handbook-live.pdf` in
  place (2026-10-02; git keeps the old edition), then `npm run handbook-text` and commit
  `src/ui/handbook-text.ts` and `public/handbook-text.json` (tests/handbook-text.test.ts fails
  until both match the PDF). Diff §3/§4 against the previous edition in git history, route
  numbers→Parameters tab, course lists→Courses and NonCSECourses tabs, structure→code (quote the new sentence), log
  decisions. Nothing in `src/ui/handbook.ts` changes for a new edition (`HANDBOOK_URL` is the
  DGS's permanent Google Drive link since 2026-09-30 — new editions are new versions of the same
  file — and the title names no edition, DGS the same day; the same address is written into
  index.html and courses.html). Red-team RT-242 (2026-12-11) removed the pre-2026-10-02 steps
  (a new PDF in `docs/`, a renamed path in CLAUDE.md, a grep for the old edition string).
- **"Course X should count for Y"**: that's a SHEET edit, not code. Say so.
- **"Add a checkable requirement"**: implement in `src/engine/requirements/{shared,mscse,phd}.ts`
  with the quoted sentence; register the id in `audit.ts` REQUIREMENT_IDS; add a scenario
  asserting it (the registry meta-test fails until you do); wire any new number through a
  Parameters key (add to `KNOWN_PARAMETER_KEYS`, `data/README.md`, samples, fixtures, and tell
  the DGS the row to paste).
- **"Transcript parsing broke"**: ask the DGS for the PDF itself (DGS 2026-12-04: “I will always share
  files.”) — since 2026-12-04 the DGS may give a session on Notre Dame's enterprise plan the PDF itself (FERPA-approved — CLAUDE.md; the personal and team plans are not, DGS 2026-12-27) or, since 2026-12-28, Codex on the DGS's Mac: read it from his path outside the
  repo, with any working copy in the scratchpad, deleted after; nothing read from it goes into the
  repo, a fixture, a doc or a commit message, nor to any tool outside that plan. Otherwise
  (or from any other tool) have him run
  `npm run diagnose -- file.pdf` and paste the output: per-page counts (runs, rotated, dropped
  as watermark, columns) and every line's shape (letters→a/A, digits→9, `|` = column gap).
  From the shapes adjust `src/transcript/layout.ts` (columns, watermarks) or the row patterns in
  `external.ts` / `parse.ts`, then add invented lines of the same shape to the tests and, for a
  new layout, a positioned-run fixture in `tests/fixtures/make-transcript-pdfs.mjs` plus an e2e
  leg.
- **Two-level Banner records and wrapped titles (DGS 2026-12-05, evening).** layout.ts `columnLayout`: with the previous page's hint, a page of 40+ runs splits when its right side names Banner's closing banners (`BANNER_CLOSING_RE`) and its left is a course column; `dropWatermarks` also drops, on a dropped tile's baseline, the band's separator runs and its outermost runs that are a piece of the tiled phrase. external.ts: `LEVEL_BLOCK_RE`/`levelWord` know "Undergrad"; `readTermLine` refuses an honour "for academic year"; `DEGREE_AWARDED_BACHELORS_RE` in `bachelorsIn`; `LegendHints.honorsSuffix` (UIUC's heading or key URL) lets `mapGrade` read "B-H" as B-; Banner's TOTAL INSTITUTION carries `level: blockLevel`; `bannerTotalsRecord` (the title-join gate) also takes PeopleSoft's "Term GPA" lines; a "Topic:" line under a row joins its title. external-upload.ts `PreviewRow.registeredLevel` (the transcript's level) feeds `previewTotalsCheck`; `level` stays the "Taken as". Tests: banner-two-levels, peoplesoft-wrapped-titles, layout (two).
- **Code-less academic-year layout (DGS 2026-12-05).** external.ts reads a code-less table whose header joins "Credits Score" (`cellKinds`: a credits word + "Score"/"Marks" alone is two columns), whose term cells are an academic year and its semester (`academicYearTermCell`, used by `fits('term')` and `rowTermOf`: 1 = fall of the first year, 2 = spring of the second, 3 = no term), whose long titles wrap around their values (`readWrappedCodeless` after `readCodelessCells` fails: fragment above + values-only line + fragment below, the below one refused when a values line follows it), and whose titles may start "."; `guessUniversity` skips code-less rows (`CODELESS_ROW_TAIL_RE`) and strips "(Under/Post)graduate School of" before "X University". Tests: tests/codeless-academic-year-term.test.ts; fixture codeless-academic-year-transcript.pdf (e2e, Undergraduate row).
- **A page opened before a deploy (DGS 2026-12-05).** What loads at a click (the imports and their readers, the emails, Print) comes from hashed files that a deploy which changed the code replaces; every catch on a transcript-import path asks `appWasReplaced()` (`src/ui/app-updated.ts`) before blaming the file — after `browserTooOldForPdfs()`, before the file’s own message — and shows `APP_UPDATED_MESSAGE` with a “Reload the page” button (nd-row.ts `ndImportReload`; external-rows.ts `importError.reload`, `failSlot(…, reload)`). A new lazily-loaded reader path gets the same check. The e2e `checkUnreadablePdf` fakes the update by answering the page’s own uncached load with another main script; a real one is reproduced by renaming the reader files in dist/ under an open page (and pointing dist/index.html at a copy of the main chunk).
- **Four-column pages and bilingual code-less blocks (DGS 2026-12-05).** `columnLayout` asks `repeatedHeaderColumns` first: a heading printed three or more times on one baseline at an even spacing makes that many columns (measured from the leftmost heading and the commonest left edge under it), the block above the header read first. In external.ts, `headerCellsOf` closes up a letter-spaced header word, `readWrappedCodeless` takes a bilingual block's English title from under its values when the line above is its Chinese title, `readCodelessRow` lets an English title go on one line before the next Chinese line, `readTermLine` places a year of study's third semester in its summer, and every title has kerning-split capitals closed up (F T V W Y Z) after the loop. A Han university name must end in 大学 (`INSTITUTION_NAME_RE`).
- **Year-banded grids and three-line bilingual rows (DGS 2026-12-05).** `pageLayout` asks `yearBands(leftLines, rightLines)` of every two-column page: left-column year headers with nothing beside them, no year in the right column, shared baselines → band-by-band order; `columnLayout` also splits a following page at the hint's gap when that split passes the same test. In external.ts's coded-row reader, a Chinese title (`hanTitle`) takes the English line under the row (`titleLineTaken` keeps the next row from taking it as its line above), `continuationWords` keeps a continuation's English words, and `underChinese` lets a code alone under a Chinese line take a long English title with its values.
- **The layout stage's two tolerances (DGS 2026-12-05).** `runsFromTextItems` keeps a horizontal run slanted up to ~20° upright (`axisAligned`: the up vector's cosine against the text direction under 0.35 — an italic drawn with a shear transform; it was 0.01, and a record's oblique term headers were dropped as a watermark), and returns `withoutOverprints(runs)`: a run repeating an earlier run's text within half a unit of its place is dropped (a PDF that draws everything twice). A bachelor's transcript is never refused for an ungraded row any more (the `undergraduateInProgress` refusal was removed).
- **Side-by-side code-less tables, the text side (DGS 2026-12-05).** Beyond CC16's “First Semester   Second Semester” columns: `termOverTable` lets a term line read after the header head both halves (cleared by a header whose cells differ — compared with `headerInForce`, this document's own, never the module-level `lastHeaderCells`, which outlives a parse), and `readWrappedHalf` reads a line of one column's whole row plus the other's values alone, titling the wrapped one from `halfTitleFragment` lines above and below. `cellKinds` returns THREE kinds for “Credits Score Attribute” — `readColumnHeader` then splits the cell one word per column.
- **Signs raised after a figure (2026-12-23), src/transcript/raised-signs.ts.** `parseExternalTranscript` reads a record
  that has one twice: `readLines` on the lines as printed, then on the lines with the signs off their values
  (`withoutSigns`); `withSignedFigures` pairs the rows by the line they were read from and keeps the first reading unless
  the second accounts for a figure the first one lost. What it goes by is in the row (what is missing, what the title took
  in) and in the rows around it (how much they print, where their mark stands): keep it to such evidence, and where there
  is none keep the first reading. Do not fold this into one pass. The first version took the signs off
  every line, with exceptions, and each round of review found more rows it spoiled (“Taller 1º” became a course number, “2º
  SEM” lost its semester, a “60*” dissertation its credits, a lone “3*” became a mark). To test a change, compare the
  reader before and after it on tables whose every value is known, with a sign put after each figure in turn: a row that
  read right may never read differently. tests/raised-signs.test.ts keeps the cases, and tries every pinned layout.
- **Checking the letter in an import (2026-12-20).** Compare the rendered preview with the original page, including omitted rows. A correct raw mark can still leave the grade selector blank. Check the university and degree level against the published Universities tab, then check the selected letter and the retained mark. A single raised resit sign after a number stays in the record and is ignored only during grade lookup. Never infer a letter from a transfer status alone.
- **A university’s own credit factor and grade table (DGS 2026-12-05).** The Universities tab’s optional `credit_factor` and `grade_scale` (`UniversityRow.creditFactor` / `.gradeScale`, read through `universityCreditFactor` / `universityGradeScale` in data/external.ts — never for a Notre Dame row). The factor is an AUDIT-time conversion beside the quarter/trimester ones (`classifyTransfer`: `dgsFactor ?? creditSystemFactor(…)`, `convertedFrom: 'factor'`, `creditFactor` on every row from the university so the review request can show an undergraduate row converted); the parser refuses it beside quarter/trimester. The table is an IMPORT-time conversion: `applyGradeScale` (external-upload.ts) fills each preview row’s letter before the reading is taken (so it is not a student change), `gradeFromScale` (src/data/grade-scale.ts) does the lookup, and the engine only DESCRIBES (`scaleGrade` on the classified course: a stored letter equal to the table’s reads “reads as A by the DGS’s table”, another one is “your own reading … the DGS’s table … reads it as B”). Do not make the engine overwrite stored letters: every other view (course table, emails, processing request) reads the record. A new line naming a grade or mark needs its rule in results-page.ts `GRADE_RULES` (the printed file names none). Since 2026-12-07 a second table, `graduate_grade_scale` (`UniversityRow.graduateGradeScale`, DGS: "Treat XJTU's BS and MS differently"): `universityGradeScale(universities, name, level)` takes the course's level — a graduate course reads by it when the row has one, everything else by `grade_scale`; `applyGradeScale(rows, scales)` takes a per-level picker (`gradeScalesFor`) and runs AFTER `prefillLevelsByTerm`, again on a "Taken as" change and in `relevelByAward`; allocate.ts picks by `degreeLevel === 'bachelors'`. The preview's note (`gradeScaleNoteFor`) names the level only for a university that has both. Since the same day an entry may give a printed WORD its letter, the word in quotes (`B "Good"`; `GradeBand.word`, its `low`/`high` NaN — skip word bands in any range arithmetic); `gradeFromScale` looks a word up only when the result is no mark, case and spacing aside. Since 2026-12-28 (DGS, for UW–Madison) a word's entry may also give S, U, I, W or V (`WORD_RESULTS`: `W "DR"`), which a range may not. The table reaches only a result the reader left unread, so it cannot change a P or CR the reader already took for S. A word may also stand for another school's credit (`TR "T"`, the same day; `GradeBand.transfer`, no `letter`): `setTransferRowsAside` moves its rows from `rows` to `transferRows` before "Taken as" and the letters are filled in, and the preview counts them. `allRows` keeps every row read, in order, apart from `rows`: with one list for both, a row typed by hand counted twice against the printed totals. Every handler that sets `p.university` calls `followUniversity`, which does the three things that go by the name: those rows, the grade table, "Taken as" (the campus menu forgot the table until that day; `checkCampusGradeTable` in drive-transcript.mjs). The coursework table's Cr column prints `CourseLine.ndCredits` beside the printed figure ("0.5 (3 ND)", DGS 2026-12-05) — from `effectiveCredits ?? ndEquivalent`, the latter worked out for EVERY row from another university (undergraduate ones too) and never counted. The tab's fourth optional column, `course_numbers` (DGS 2026-12-27, `UniversityRow.courseNumbers`, read through `universityCourseNumbers`), is for the preview of a 4+1's transcript alone; the engine does not read it.
- **"Grandfather a parameter change"**: Parameters have no rules_effective_term — that's a real code
  change (mirror the Courses-row versioning); warn the DGS it's nontrivial.
- **"Embed the course list in a WordPress page"**: it already works — point the DGS at README
  § "Embedding these pages in a WordPress page" rather than writing code. `?embed=1` on either
  page, the `iframe` shortcode (ND's multisite strips raw `<iframe>`/`<script>` from post
  content, so never suggest a Custom HTML block), and `docs/wordpress-footer-snippet.html` in
  the "Head, Footer and Post Injections" footer field for auto-resize. To allow a NEW host,
  add its origin to `EMBED_PARENT_ORIGINS` in `src/ui/embed.ts` and to the assertion in
  `tests/embed.test.ts` and the e2e's `expected` list — three places, on purpose. To change what
  the embed hides, look for `isEmbedded()` in `courses-page.ts` / `app.ts` and the
  `html.embed …` block at the end of `src/style-base.css` (the end of `src/style.css` until W4, 2026-10-22); re-run `npm run e2e` in BOTH engines and
  look at `phone-courses-embed-360` / `tablet-courses-embed-700` / `-1100`.
