# Maintenance guide — for the next DGS

> **Start with [`README.md`](README.md)** — the practical guide to running this app (Track A:
> sheet edits without code; Track B: changing the app with Claude Code or Codex). This file holds
> the deeper technical notes it refers to.

You inherited a small static web app that lets CSE graduate students self-check their standing
against the Graduate Handbook (§3 MSCSE, §4 Ph.D.). You should almost never need to touch code:
**policy lives in a Google Sheet you edit; the handbook's structure lives in code.**

```
Google Sheet (you edit)  ──publish-to-web CSV──►  static web app (student's browser)
         │                                                ▲
         └── 6-hourly GitHub Action ─► data/snapshot.json ┘ (offered if the fetch fails; dates the rules)
```

Student data never leaves the student's browser (localStorage + a save-to-file button).
Nothing about students is stored anywhere you can see. There is no server.

## The three things you'll actually do

### 1. A course changes (new course, retired course, counts differently)
Open the Google Sheet **CSE-Degree-Checking-Rules** (named CSE-Degree-Audit-Rules until 2026-09-05) → `Courses` tab
for a CSE course, `NonCSECourses` for a Notre Dame course of another department (two tabs with the same columns
since 2026-12-26; `data/README.md` says what happens to a row in the wrong one, or in both).
- New course: add a row. `counts_toward_mscse` / `counts_toward_phd` ∈ `yes | no | dgs_approval | adgs_approval`
  (`dgs_approval` / `adgs_approval` = counts provisionally, the app tells the student to get sign-off; blank = the
  app says "needs DGS review"). Tag `core_area` (§4.4.1) and `category_group` (§4.4.2) if it
  qualifies; a course that belongs in every group names all five (`alg, hcc, arch, dsai, sys`).
- Retired course: set `active` to `no` (hides it from the picker; still recognized when typed,
  for students who took it years ago). Do not delete rows.
- A rule *changes* from some term: **add a new row** with the later `rules_effective_term` instead of
  editing the old one. The app applies, per course a student took, the newest row whose
  `rules_effective_term` is not after that course's term (the oldest row applies retroactively).
  Set the new row's term **before** editing its policy columns: two rows with the same course and
  term are a duplicate, the last one wins for every student, and both pages warn (README § A3).
Students see edits on their next page load (~5 minutes for Google to republish).

### 2. A number in the handbook changes
`Parameters` tab: edit the value, update `handbook_section`. That's it — the cards' titles read
the value too (since 2026-10-12, policy review round 4, P4-data-5); the quoted handbook sentence
under Relevant Policies stays the handbook's words until the handbook PDF changes.
**Caveat:** the app audits everyone with the current numbers — there is no per-cohort
grandfathering of Parameters. If a change must only apply to new students, that needs a code
change; ask for it.

### 3. A new handbook year
(The same recipe as README § B4; until 2026-12-11 this section still gave the pre-2026-10-02
one — red-team RT-242.)
1. Replace `policy-sources/CSE-Graduate-Handbook-live.pdf` with the new edition (git keeps the
   old one; DGS 2026-10-02 — nothing reads a PDF in `docs/`).
2. Ask Claude Code: *"Diff §3 and §4 of the new handbook against the previous edition in git
   history; list every rule that changed; propose Parameters/Courses edits and any code changes."*
3. Run `npm run handbook-text` and commit `src/ui/handbook-text.ts` and `public/handbook-text.json`:
   the "CSE §" chips on both pages show the handbook's own text on hover, read from that PDF
   (DGS 2026-10-05; the page fetches the JSON on the first hover since 2026-10-22).
   `tests/handbook-text.test.ts` fails while they disagree.
4. Upload the new PDF as a new version of the DGS's Google Drive file. Nothing in
   `src/ui/handbook.ts` changes: its link is permanent and its title names no edition (DGS 2026-09-30).
5. Record any interpretation calls in `docs/DECISIONS.md` (that file is the memory of every
   judgment call ever made — read it before overruling one).

## Sheet items (all clear as of 2026-09-03)

The Parameters row `research_qualifier_remediation_months` (`6`, §4.4.3: the DGS's committee's window
after a failed research component — red-team RT-250) was an engine key from 2026-12-11 to 2026-12-19.
It is retired: since 2026-12-19 (DGS) the page checks the course-relevant requirements only, the
research component is a date it shows and does not check, and nothing reads the window. The row was
deleted from the live sheet on 2026-12-19 (its Changelog tab says so, in the row dated 2026-12-19). A sheet that carries
the row again is not broken by it: the page ignores it, and the sheet sync's log carries one warning
that says so (students never see it).

The one-time setup is done: the seven Parameters rows the engine needs are in the sheet, and the
three mistyped `Courses` rows (`CSE 98900`, `CSE 68900`, `CSE 87701`) are fixed. `CSE 44901` was
decided on 2026-09-03 (dgs_approval for both degrees; kept inactive so students who took it
years ago can still enter it), and the last active rows with blank verdicts were filled the
same day (both verified against the live CSV). The sheet's own README tab was fixed the same
day too (its "How the app reads it" cell now names `data/sheet-urls.json` and includes
ExternalCourses in the publish list) — nothing sheet-side is open. The app's
diagnostics box (bottom of the input column) shows every sheet problem while the sheet has an
error, and otherwise only the warnings marked for the pages (a row or a university listed twice, a
mistyped `last_offered`); every warning is in the sync's log and in `npm run sync-sheet`'s output
(decided 2026-09-05; red-team RT-236).

A course's `category_group` cell may name SEVERAL groups since 2026-09-08 — `hcc;dsai` means
the course may fill either one and the student picks which; a course that belongs in every group
names all five. `ineligible` still means none. A typo in one code is reported and dropped; the
other codes on the row keep working. (`any`, the old shorthand for every group, was retired on
2026-09-18 — a cell that still says it is reported as a code the Categories tab does not define.)

Since 2026-09-09 the Courses tab (and since 2026-12-26 NonCSECourses) has `offered_now` and `offered_next` (`yes` / `no` / blank). They
are the DGS's word on the current and next semester's schedule, where `typically_offered` is a
pattern from past years. The course-rules page shows them as two CARDS at the top, "Offered this semester" and "Offered
next semester", each listing its CSE courses with every attribute the table carries except
"Typically offered" and "DGS reviewed"; there is also a filter on the table itself. No column is
added to the table, and nothing else in the app reads them. A card whose column is entirely blank
says "The rules sheet does not list <semester> yet." instead of showing an empty list
(`emptyScheduleCardText` in `src/ui/schedule-terms.ts`), and the filter appears only once at
least one course carries a value.

**The sheet dates them** (DGS 2026-11-08: “I want to change how ‘current semester’ is calculated.
Use the ‘last_offered’ column to infer that. The latest semester there is the current semester.”).
`last_offered` means **the last term the course was actually offered** (DGS, 2026-09-18). The
FALL or SPRING that **most rows marked `offered_now` = yes** carry in it, counted over both course
tabs, is the semester the schedule describes; the next-semester card is the one after it
(`sheetSemester` in src/ui/schedule-terms.ts). So the date of one course never moves the schedule
(DGS 2026-12-26). As many rows with each of two dates: the later one. No row marked at all: the latest date
in the column. Per row:

| | what the page shows |
|---|---|
| `offered_next` | on every row, whatever its `last_offered` — a course not running now is listed for next semester |
| `offered_now` on a row dated the schedule's semester | as recorded |
| `offered_now` on a row dated another semester, or undated | nothing — a course running now was last offered now, so the `yes` is left over; counted under the cards |
| a row dated later than the semester after today's | nothing — a typo; it does not move the schedule either |

Summer dates never move the schedule (the cards are fall and spring).

**The three pages are for one semester, and name it beside their title** (DGS 2026-12-26;
`pageSemester` in src/ui/schedule-terms.ts): the schedule's, or the calendar's own once that has
passed it. Every list shows each course's rule for it.

| the sheet's schedule is | beside the title | the rule shown for each course | the cards |
|---|---|---|---|
| the calendar's semester; or already the spring, from December 20 | Current semester: Spring 2027 | the schedule's semester's | “Offered this semester — …”, “Offered next semester — …” |
| already the next semester, while the one before it still runs: the spring before December 20, the fall before August 15 | Coming semester: Fall 2027 | the schedule's semester's | “Offered this coming semester — …”, “Offered the semester after — …” |
| behind the calendar | Current semester: the calendar's | the calendar's semester's | “Offered in Fall 2026”, and “The schedule in the course rules was last updated for Fall 2026.” |

December 20, because the fall's examinations end between December 13 and 19 in the Registrar's
calendars for 2025 to 2032 (`FALL_IS_OVER`; the calendar's own fall lasts to December 31).

**The self-check's current semester is the one these pages call current** (DGS 2026-12-26;
`dayInCurrentSemester` in the same file), and it stands beside its title too. A “coming” semester
is not current yet: the self-check stays in the one that still runs. So the sheet moves the
self-check only between December 20 and 31, when it has moved on to the spring: the page then reads
what it would read on January 1.

| what the self-check takes from its current semester | what it does not |
|---|---|
| what is due this semester or next, and what is overdue | the rule a course is judged by: always the one of the semester it was taken in |
| which courses are in progress, and which are asked for a grade | every date it prints, stamps or names a file with: the day |
| when a student who entered that fall can request the credit transfer | the deadline of a probation letter, which the student types: held against the day |
| the empty semesters on a transcript, and the semester a simulation starts from | |

**To roll the schedule over**, once the semester's examinations are over, in
one sitting and in both tabs: date and mark the courses running in the new semester (`last_offered`,
`offered_now` = yes), blank `offered_now` on the rest, and re-mark `offered_next` for every course.
Once most of the marked rows are dated the new semester, every `offered_next` is read as the
semester after it. Each course left out is counted, with its reason, in the line under the cards.

History: 2026-09-09 one Parameters stamp (`current_semester`) dated the sheet; 2026-09-14 each row's
`last_offered` dated its own two columns, read against Notre Dame's date; 2026-09-18 only a row
dated this semester was read — which left every course not running now off the next-semester card
(review R-1's recorded cost, reported by the DGS on 2026-11-08 with 24 of 37 Spring 2027 courses
missing); from then until 2026-12-26 the latest date of ANY row was the schedule's semester, and that
day two courses dated Spring 2027 ahead of time moved the whole page.

Since 2026-09-08 a university whose transcript prints its name only in the letterhead IMAGE can
still be recognised from an acronym in the text: `NAME_ONLY_IN_IMAGE` in
`src/transcript/external.ts` holds one line per school ("JHU" → Johns Hopkins University, "UCSD" →
University of California, San Diego), tried when nothing in the text names a university outright.
The student sees the name pre-filled but editable, with a note saying it was worked out from an
abbreviation, so a wrong guess can be corrected before the courses are added. Add a line there if another school turns up with
the same problem — and write the school's real name, since that is the key the ExternalCourses tab
is matched on (matching ignores case). If the tab already has rows for that school, use the name in
their `university` cell exactly: those names were read from official transcripts and are never
renamed (DGS 2026-10-07), so any change to how the reader extracts a name must keep reading them.

Since 2026-09-09 a student's review request emits ONE paste-ready row per course, not per attempt:
a course taken several times (a master's project, thesis credits) used to become several identical
rows, and since the last row wins, earlier rulings were shadowed by later blank ones. The course
details in the same email still list every attempt. If the tab already holds duplicates, the
diagnostics list them — keep the row you want and delete the rest.

Notre Dame coursework a student took as an UNDERGRADUATE counts toward their graduate degrees
(Graduate School, 2026-09-10): 60000-level and above in full — beyond §5.2's twenty-four, and not
transfer credit at all — and below that up to six credits, inside §4.2's own allowance. Nothing below
the 40000 level counts, and neither does a non-CSE course below 60000. The one hard limit: no course
counts toward three degrees, so a course a student spent on both their B.S. and their MSCSE counts
nothing in the Ph.D.

The app cannot know which degrees a course was spent on, so it asks the student, per course, in the
coursework table — and only where the answer changes something: their own Notre Dame undergraduate
coursework, and only if they hold a Notre Dame master's. Until they answer, the course counts nothing
and says so. Their answers are on the self-check page and in the review request, so you can correct
one that looks wrong. On the MSCSE side, coursework shared with the bachelor's is capped at
the Graduate School's 6 credits (§3.5; Academic Code §4.6) — `BS_SHARED_CREDITS_MAX` in
`src/engine/allocate.ts` since 2026-10-07, no longer a Parameters row.

Since 2026-09-09 the app can tell a CSE course from a non-CSE one on ANOTHER university's
transcript, which is what §4.2's nine-credit limit on courses "taken from a department other than
CSE" needs. Two places say so, and both are yours: the Parameters key `cse_subject_codes` lists the
subject codes that mean CSE (`CS; CSCI; COMPSCI; CSE; CMSC; EECS; CSYE; ECE; 198; 332; 601; CPSC` — a number is the subject
of a school:subject:course code, Rutgers' `16:198:507` → `198`, Computer Science, and `332`, its Electrical and
Computer Engineering, DGS 2026-10-16; `601` is Johns Hopkins' Computer Science, `EN.601.433`, 2026-10-30), and an
ExternalCourses row's `is_cse override` checkbox, ticked, makes one course a CSE course whatever its
code (DGS 2026-12-07; until then an `is_cse` cell, `yes` / `no`, which the app still reads). Unticked,
the list decides, and a course with no course number waits for you until you tick it.
`ECE` is listed on purpose: the department reads "a department other than CSE" as "outside
computing", so an ECE course is inside CSE whatever its topic (DGS 2026-10-04); since the checkbox,
no box can rule a single listed course outside CSE. A code the list does not name counts against the
nine credits. If you delete the parameter (or blank its cell), no transferred course can be placed by
its code, so every transferred course whose `is_cse override` box is not ticked is held for you to
decide instead of counting (since 2026-10-03) — nearly all of them today; the diagnostics box says so.

Since 2026-09-09 the ExternalCourses tab decides §5.2 transferability per PROGRAM: `transferable_PhD`
and `transferable_MSCSE`, each taking `yes` / `no` / `dgs_approval` / `adgs_approval` / blank. The app
reads whichever matches the student's own program, so the same course can be pre-approved for a
Ph.D. student and need an approval for an MSCSE one. A sheet still carrying the single
`transferable` column has it applied to both programs, so nothing breaks mid-rename. The two
approval words are one case for now and both tell the student "needs DGS approval"; the sheet's own
word is preserved in the parsed rule, so the MSCSE message can name the ADGS later without touching
the sheet again.

Since 2026-09-08 the ExternalCourses tab's `transferable` column takes a third value,
`dgs_approval`, beside `yes` and `no`: the course is outside the usual CSE ground but can still
transfer when it is relevant to a particular student's dissertation, so the DGS decides it one
student at a time. The app treats such a course as a transfer CANDIDATE — it stays in the students'
review request as an open decision; it is never pre-approved, and the Grad Admin's processing
request ignores it until the student attests that the approval came through. The page never asks
the student to argue that the course serves their research — that is settled between the advisor
and the DGS (DGS 2026-09-08). Use `yes` for a course any student may transfer; use `dgs_approval`
when the answer depends on the student.

Each other university's credit system (`quarter` / `semester` / blank; `trimester` since
2026-09-12, × 0.88) is set ONCE in the **Universities** tab, one row per university (DGS
2026-10-10; from 2026-09-08 it was a `credit_system` cell on every ExternalCourses row, which the
app reads now only from a sheet or saved copy without a Universities tab, and otherwise reports
as no longer read). Every course from that university, ruled on or not, converts from
the credits printed on the student's transcript (by 0.66 and 0.88, the DGS Handbook's §3.14 pro-rata
table — Parameters rows from 2026-09-12, constants in `src/data/external.ts` since 2026-10-04, as
Graduate School numbers; README § A5b) — the way to handle a
course whose credits vary from term to term. `nd_credits` still means a FIXED value for one course
and overrides the conversion.

Two more Universities columns since 2026-12-05 (DGS, for a university whose transcripts print a
one-term course as 0.5 and a mark where a letter would be: "multiply 6 to the credit hours … use this
table to convert from the mark to the letter grade"), both optional and both the DGS's own policy:
`credit_factor` — a number every credit that university's transcript prints is multiplied by, at the
time of the audit like `credit_system` (so a changed factor reaches every record; it is refused beside
a quarter or trimester `credit_system`) — and `grade_scale` — its mark-to-letter table, one letter and a
range of marks per entry ("A 93-100; B 85-92; …; F below 70" — highest first, a tilde or one mark alone, "D 70", also read; `src/data/grade-scale.ts`). The table is
applied when the transcript is IMPORTED: the preview fills in each letter, shows the mark beside it
("A (95)"), and the record keeps both. A letter that later differs from the table (typed by hand, or
the table changed) is not overwritten; the course line says what the table reads, for the DGS.
A third optional column since 2026-12-07, `graduate_grade_scale` (DGS: "Treat XJTU's BS and MS
differently. They should take different letter grades."): the table for a course taken as a graduate
student, for a university whose graduate transcripts print another key; `grade_scale` is then the
undergraduate one, and with the new cell blank it is every course's, as before. Each imported row reads
by the table of its "Taken as", and follows it when the student changes it. A range written to reach up
to the next one (an invented "B 76-87.9") reads a mark with a decimal by the range below it; whole-number ranges
leave such a mark for the student. Since the same day an entry may also give the letter of a word the
transcript prints as a result, the word in quotes (`B "Good"`); a result that is neither a mark nor one of
the words is still left for the student. Since 2026-12-28 (DGS, for UW–Madison) such a word may also be read
as S, U, I, W or V (`W "DR"` for a dropped course), and a grade halfway between two of the app's letters is
entered as the lower one (`B+ "AB"` for 3.5 points, `C+ "BC"` for 2.5). A word that marks credit from
another school or an exam is entered as TR (`TR "T"`): the import leaves those rows out and says how many.
A fourth optional column since 2026-12-27, `course_numbers` (DGS: every school numbers its courses
differently): which numbers are undergraduate, shared and graduate ("undergraduate 1-499; shared 500-699;
graduate 700-999"; the other ways to write it are in `data/README.md`; `src/data/course-numbers.ts`). It is
read only when the one transcript of a 4+1 or 5+1 is imported, for the courses after the first four years
that the transcript does not mark UG or GR; a shared number, or a blank cell, leaves the choice to the
student. Take the ranges from the university's own catalog or registrar and put the page in `notes`. A
student's review request asks for them when they are missing. Changing a cell changes nothing already
imported.

Since 2026-09-06 the ExternalCourses tab's `satisfies_core_area` also accepts `none` ("decided: no core
area" — it stops a core-sounding title from staying in the review request); blank still means not
decided yet, and a course with a blank-verdict row stays in the request (`data/README.md`). `org` there
(since 2026-12-26) is the DGS's label for a Computer Organization course and reads as `none` until the
Categories tab lists it as a core area. When two
rows name the same university + course, the LAST row wins (DGS 2026-09-06 — a corrected row pasted
below an old one takes effect; the diagnostics still warn so the older row can be deleted). Since
2026-11-07 the course is the code AND the `course_title` (DGS: same code, different titles = different
courses): a row decides only a course of its own title (case, spacing and punctuation aside), a
blank title decides every course with the code, and two rows of one code under different titles both
stand (`findExternalRule` in src/data/external.ts, `normalizeCourseTitle` in src/data/names.ts).

One-time setup for the external-transcripts feature — DONE 2026-09-02: the **ExternalCourses**
tab exists in the rules sheet (header row in `data/README.md`; sample rows in
`data/external.sample.csv`), is published to the web as CSV, and its URL is in
`data/sheet-urls.json` (`external`). The app, sync and snapshot all treat the tab as
optional, so clearing that URL turns the external rulings off without breaking anything (since
2026-12-11 the two tests that read the snapshot's tab skip it when it is absent, so the sync's
`npm test` passes too; red-team RT-244).

**The sheet's script** (DGS 2026-12-05; rewritten 2026-12-08 and 2026-12-28). Every tab with a `decided_on`
column — ExternalCourses, since 2026-12-08 Courses, and since 2026-12-26 NonCSECourses — has it filled in
automatically with when anything in its row was last written, and by whom: `12/28/2026 11:05:12 by netid@nd.edu`.
Until 2026-12-28 the name was a note on the cell, which Google leaves out of published CSVs; the DGS moved it into
the value, as the whole address. The value is public: the whole sheet is published to the web and this repository
copies these tabs, so anyone can read who edited a row. The cell is plain text, so sorting by the column does not
put the rows in order of time. The script is `data/apps-script/decided-on.gs`, bound to the sheet.
Every editor of the sheet can change that bound script (Extensions > Apps Script), and the DGS's trigger then
runs their version as the DGS — so `decided_on` is a convenience, and *File > Version history* is
the record (red-team RT-221). The DGS chose on 2026-12-11 to keep it bound to the sheet on these terms
rather than move it into the DGS's own Drive (DECISIONS 2026-12-11).

Its source says what it stamps: a ruling in ExternalCourses, a row whose `course_id` the app reads as a course
id in Courses and NonCSECourses, the first column filled in any other tab. Note lines are left alone. A newer
version of the file needs only step 1 below. To (re)install it, the DGS:

1. Opens the sheet, chooses Extensions > Apps Script, replaces the editor's contents with that file and clicks
   Save.
2. Opens Triggers (the alarm clock on the left) > Add Trigger, and picks the function `stampDecidedOn`, event
   source “From spreadsheet” and event type “On edit”.
3. Saves, and allows access when Google asks (`@OnlyCurrentDoc` limits it to this spreadsheet).
4. Checks it: changes one cell of a row, sees `decided_on` become now, by them, and changes the cell back. Retyping
   the same value is no test: Sheets does not count it as an edit, so the script does not run.

It must be a trigger the DGS installs, not the simple `onEdit` it was until 2026-12-08. The `decided_on` columns
are protected so that only the DGS may change them (DGS 2026-12-08). A simple trigger runs as the person
editing, so for anyone else its write was refused and the date stayed as it was. An installed trigger runs as
the DGS who installed it, and it is the kind Google tells who made the edit. Google names the editor only for
nd.edu accounts; for anyone else the value reads “by an editor outside nd.edu”.

Checked for other editors on 2026-12-08 (DGS: “Make sure other accounts' updates will change the ‘Last revised’
column”). Google runs an installed on-edit trigger for anyone's edit, as the account that installed it (Apps Script
`Session.getEffectiveUser`), so the protection does not stop it. Google names the editor when they belong to the
installer's own Workspace (`Session.getActiveUser`), and every account that can edit the sheet is an nd.edu one.
The sheet also has no link editing, and should keep none: a signed-out editor's edit is reported to reach a trigger
under the installer's own address, so the value would name the DGS. Because the protection lets no one else
write `decided_on`, Google refuses the whole of someone else's edit that includes that column, such as clearing
or pasting over whole rows. Editing the other cells works and dates the row. The review request's paste-ready rows fill
the first three columns only. Signed in as another editor, Extensions > Apps Script opens the code the
trigger runs, and they can change it (red-team RT-221) — expected, and the reason `decided_on` is not a
record.

The trigger belongs to the DGS's account: a new DGS installs it again under their own account, and adds
themselves to the columns' protection. It sees only edits people make in the sheet — never changes made through
the Sheets API (Claude's included) or by another script, nor whole rows inserted or deleted. Whoever changes a row
through the API writes its `decided_on` too, in the same form, with the address of the person who asked. It finds its columns
by header name, so renaming `decided_on` stops the dating in that tab until the script is told the new name. The app never reads `decided_on`, so the script failing or missing changes nothing
a student sees; its Executions page lists every run. The date and time are in the spreadsheet's time zone (File
> Settings): Eastern since 2026-12-05 (DGS; it was Pacific, which dated an edit made between midnight and 3 AM
Eastern the day before). tests/decided-on-script.test.ts runs the file against a stand-in for a sheet. Claude pasted
and saved it in the DGS's Chrome on 2026-12-08. The trigger was added the same evening, after the DGS authorized it; it is owned by
his account. Its first stamp, from a same-value test edit, carried its note. The version of 2026-12-28 was installed
the same way and tested with a real edit, and the 371 dated rows of the three tabs were changed to the new form that day, their times as they were.

The optional Parameters row `rules_effective_date` (`2026-09-01` format) replaces the automatic
"The course rules here were last updated on <date>" half of the dated line on both pages with
"are effective as of <date>"; add it only when the rules should carry a different date than the
last edit (see "Sync" below).

## Sync, deploy, test

- **Sync (every 6 hours)**: the `sync-sheet` GitHub Action fetches the published sheet and,
  only when its content has changed, rewrites `data/snapshot.json`, commits it, and starts the
  `deploy` workflow (by `workflow_dispatch` — a push made with the Action's own token never
  triggers `on: push`); with the content unchanged it starts the deploy only when the deployed
  copy is not the committed snapshot (a deploy that failed is retried — below). Unchanged content leaves the file untouched on purpose: the snapshot's
  `syncedAt` is therefore the moment the current rules were first seen, and that is the date both
  pages print as "The course rules here were last updated on …" (Google sends no Last-Modified
  header for published CSVs — verified 2026-09-01 — so this is the only zero-setup source); the
  sentence ends ", and are up-to-date as of <the day the page read the sheet>". While the live
  sheet is newer than the deployed copy the first half says "were updated after <date>" (the
  diagnostics box explains it only while the sheet also has an error); that state should last at most ~6 hours, unless the sync fails at
  `npm test` (below). Run the sync by hand: repo → Actions →
  sync-sheet → Run workflow; locally `npm run sync-sheet` (then commit the snapshot if it changed).
  The build writes `dist/data/snapshot.json` (the committed file) and `dist/data/snapshot-meta.json`
  (its date and one fingerprint per tab, computed by `vite.config.ts`) — the pages fetch the meta on
  every load and the snapshot only on the saved-copy button; the sync Action still commits only
  `data/snapshot.json`, and the dev server serves the same two paths (2026-10-22).
- **Size**: after a change that could move a lot of code (a new dependency, a moved module, a lazy
  chunk), run `npm run build && npm run bundle-report` and paste the “first load” totals into the
  commit message — 2026-12-24: self-check 696 KB / 212 KB gz, courses.html 186 / 61, the other two
  course pages 165 / 55 (835 / 253 and 208 / 67 before that round). What comes with a page and what
  later is a table in docs/CLAUDE-HANDOFF.md, “What loads when”.
- **Two builds in one command** (2026-12-29): `npm run build` runs Vite twice. The second pass
  (`--mode request-check` in `vite.config.ts`) adds `check.html` and its files to the same
  `dist/`. In one pass the code that page shares with the students' pages was cut into more files,
  and the app's first download grew. Never run `vite build` alone: the page would be missing.
- **The request check** (`check.html`, `src/check/`, DGS 2026-12-29; how to use it: README,
  “Check a request email”; `public/request-check.html` only sends its first address on). It reads the
  emails in the words the app writes them. After a change to a request email,
  `tests/request-check.test.ts` fails if the page can no longer read it: teach
  `src/check/read-request.ts` the new words **and keep the old ones**, since emails sent before the
  change are still checked. Never change how the check code is computed (`src/ui/check-code.ts`,
  `canonicalText`): every email sent before would look changed. If someone reports a false “changed”,
  ask which mail program wrote the email and try the same steps with an invented record; never ask
  for the student's email in a report.
- **Styles are five sheets** (four, and `src/style-check.css` of the request check): since 2026-10-22 `src/style-base.css` (both pages), `src/style-app.css`
  (the self-check), `src/style-courses.css` (the course rules); since 2026-12-24 `src/style-preview.css`
  (what a transcript preview alone uses), which loads with the transcript readers once a file is chosen
  and comes last. Put a new rule where its page is; when unsure, in base. The look is cse.nd.edu's since 2026-12-22: how it is put together is in
  docs/CLAUDE-HANDOFF.md, “The design”. Its two typefaces are files of this repository (`src/fonts/`, each
  with its open licence beside it); to replace one, put the new `.woff2` and its licence there and change
  the `@font-face` rule at the top of `src/style-base.css` — never a link to a font service, which would
  tell another company who opens the page. After moving a rule between sheets, run `npm run e2e` in all three engines and
  compare the screenshots pixel for pixel with a run of the previous build — the one rule misplaced
  during the split (`.pill.small`) showed only as a pill one size larger in the Next steps box.
- **A stalled e2e run**: the Chrome driver's DevTools `send` has no timeout; once (2026-10-22) a run hung
  at the plain-page reopen after the `?embed=1` check although the tab answered a second connection at
  once. If a run stalls past ~3 minutes with its log stopped, kill `scripts/e2e/run.mjs`, the `vite
  preview` and the headless Chrome on its ports, and rerun. Found on 2026-12-22: the Mac's display had gone
  to sleep, Chrome then calls every page hidden and draws no frame, and a check that waits for one never
  ends. `run.mjs` starts Chrome with `--disable-backgrounding-occluded-windows` since; a browser started
  another way needs it too, or `caffeinate -d` in front of the command.
  **GitHub pauses scheduled workflows in a public repository after 60 days without repository
  activity** and emails the owner — re-enable from the Actions tab (Actions → sync-sheet →
  "Enable workflow"). If a run fails at `npm run sync-sheet` with a timeout: the very first run
  (2026-09-01) did — Google left the runner's request hanging for 30 s — so the script now
  fetches the tabs (five since 2026-10-10) one at a time with three attempts and a 60 s timeout, and the workflow
  logs a `curl` reachability line per tab just before it. Look at those lines: an `HTTP 200` in
  a few seconds means the hang was transient (re-run the workflow: Actions → sync-sheet → Re-run,
  or `gh run rerun <run-id>`); a timeout there too means Google is not answering GitHub's
  runners at all, and the fallback is to run `npm run sync-sheet` on your own Mac and commit
  `data/snapshot.json` (the pages then date the rules from that commit).
  **If a run fails at `npm test`** (red-team RT-224, 2026-12-11; run #272 did on 2026-11-23): the
  workflow writes the freshly fetched sheet into `data/snapshot.json` before the suite runs, and a
  few tests read that file. So a sheet edit can fail the suite: normally
  `tests/external-names.test.ts`, when an ExternalCourses university name does not read back
  through the transcript reader as written (the log names it). Nothing is committed or deployed
  until the suite passes, so every six-hourly run fails the same way and both pages keep saying
  "updated after". For a name the import read from a transcript, the fix is in the reader or the
  test, never the sheet (DECISIONS 2026-10-07, 2026-10-09); a name typed by hand is the DGS's call.
  Do not move `npm test` above the fetch: the snapshot would then be committed untested.
  **The last step's push** (`scripts/sync-commit.sh`, 2026-12-11, red-team RT-274/RT-081): if
  something was pushed to `main` while a run was going, its push is refused ("rejected … fetch
  first"); the run then starts a fresh sync on main's tip by itself and ends green. If a run ever
  fails at that step, start it with **Run workflow**, not Re-run — a re-run checks out the same
  commit and is refused again. And a deploy that failed after a snapshot commit is started again
  by the next sync, which compares the deployed copy's date (`data/snapshot-meta.json` on the
  site) with the committed snapshot; to start it at once: Actions → deploy → Run workflow.
- **Deploy**: every push to `main` rebuilds and redeploys GitHub Pages (`deploy` Action).
  One-time repo setting: Settings → Pages → Source: **GitHub Actions**. A WordPress page embedding
  the course rules points at `…/courses.html?embed=1` and needs no separate deploy — it is the same
  live page (README § "Embedding these pages in a WordPress page"). GitHub Pages sends no
  `X-Frame-Options` or `frame-ancestors`, which is the only reason framing works at all; if a future
  host ever adds either header, every embed breaks at once and the fix is on the host, not here.
  A deploy that changed the code gives the scripts new hashed names, so a page opened BEFORE it cannot
  load afterwards what it loads at a click: a transcript import, the advisor summary, Print, or a
  request's email that the page had not fetched yet. It then says “This page was updated since you
  opened it” with a **Reload the page** button (`src/ui/app-updated.ts`, DGS 2026-12-05); reloading
  loses nothing — the record is saved in the browser. Since 2026-12-24 a deploy that changed no code
  (a document, the sheet's snapshot) renames nothing, and an open page goes on working. Before
  2026-12-05 the import blamed the PDF (“a scanned image, or not a PDF?”). Testing a fresh deploy: reload the page first.
- **Tests**: `npm test` (one JSON scenario per student case in `tests/scenarios/`
  plus engine/loader/transcript units). `npm run build` type-checks and bundles. Both must pass
  before merging anything; `npm run e2e` additionally drives the built app in headless Chrome
  (screenshots land in `.e2e-out/`, including the three public pages of course rules and the request check) — run
  it for UI-visible changes. Since 2026-09-05 the e2e run also gates accessibility: axe-core
  (a devDependency used only by the e2e harness) must report zero WCAG 2.x A/AA violations on
  both pages, the opening notice must behave as a modal dialog, keyboard focus must survive a
  change (the page re-renders), and nothing may scroll sideways at a phone width (390 px). If a
  UI change trips one of these, fix the page rather than the check — each one pins a defect
  students actually hit. `E2E_ONLY=access npm run e2e` runs just that driver. Since 2026-09-06
  `E2E_BROWSER=webkit npm run e2e` runs the same drivers on Safari's engine (Playwright's WebKit
  build — `playwright-core` is a devDependency, the browser a one-time `npx playwright-core
  install webkit` per Mac) with screenshots in `.e2e-out/webkit/`; run it too whenever layout
  changed, since Chrome alone missed a Safari-only bug that day. Since 2026-10-10
  `E2E_BROWSER=firefox npm run e2e` runs them on the installed Firefox too (headless, a
  throwaway profile, WebDriver BiDi — `scripts/e2e/firefox.mjs`, nothing to install), with
  screenshots in `.e2e-out/firefox/`; `E2E_PORT` / `E2E_DEBUG_PORT` move the ports so two
  engines can run at once (each run keeps the files it hands to the page in its own temp folder, by
  preview port, since 2026-12-19). `E2E_BROWSER=opera npm run e2e` (= `npm run e2e:opera`, 2026-10-10) runs them in the installed
  Opera — Blink, Opera's own Chromium build — over the same DevTools Protocol as Chrome (`OPERA_BIN`
  overrides the path), headless, screenshots in `.e2e-out/opera/`. `E2E_HEADED=1` runs Chrome or
  Opera in a real window instead (the drivers' scripts then count as user gestures, or a
  clipboard write waits on a permission); `E2E_BLINK_PREFS='<json>'` starts it with browser
  preferences, e.g. Opera's “Force dark pages” (the JSON is in `scripts/e2e/run.mjs`) — under it
  the page must show its own dark theme on Auto (`src/ui/theme.ts` `browserForcesDark`). Also since 2026-10-10 `E2E_BROWSER=safari npm run e2e` (=
  `npm run e2e:safari`) runs them in REAL Safari through `safaridriver` (classic WebDriver,
  `scripts/e2e/safari.mjs`; nothing to install), screenshots in `.e2e-out/safari/`. One-time per
  Mac: Safari → Settings → Advanced → "Show features for web developers", then Settings →
  Developer → "Allow remote automation". It is not headless: Safari's striped automation window
  opens and must stay visible — a locked or sleeping screen draws nothing, and the run stops at
  once saying so — and clicking into it ends the session. Safari's window is never narrower than
  336 px, so the 320 px phone checks measure 336 px (the run notes it). Safari follows the Mac's
  light/dark setting. One Safari run at a time. Since 2026-10-10 the transcript
  driver also checks, on both engines, the OCR preview's scanned-line strips (drawn at once on a
  ⚠ row, gone after Add, never in the saved record; a crop at 390 px) and a transcript that prints
  no course numbers (`tests/fixtures/codeless-transcript.pdf`: since 2026-12-05 the id box is
  optional — the rows come in ticked and an empty box is saved as N/A); since 2026-12-07 a
  transcript that names its university only in a logo image (`logo-name-transcript.pdf`, made by
  `node tests/fixtures/make-logo-fixture.mjs`: the name box opens empty with a "Reading the
  university's name…" line, then the real engine fills it in from the logo) and a scan of three ruled
  course tables side by side (`panel-scan-transcript.pdf`, made by
  `node tests/fixtures/make-panel-scan-fixture.mjs`: read table by table, its ten rows come back — and
  the same page under red seals, `panel-scan-sealed-transcript.pdf`, whose cleaned copy is read table by
  table too); since
  2026-12-09 a scan printed as one ruled grid (`grid-scan-transcript.pdf`, made by
  `node tests/fixtures/make-grid-scan-fixture.mjs`: read cell by cell, its rows come back under their terms);
  since 2026-12-24 a scan of two equal tables side by side (`column-pair-scan-transcript.pdf`, made by
  `node tests/fixtures/make-column-pair-scan-fixture.mjs`: read cell by cell too);
  since 2026-10-11 (item 13) also a clean scan
  (`external-transcript-scan-clean.pdf`: an unflagged row's strip drawn only when opened, a flagged
  row's ⚠ saying why) and a scanner's own
  text layer (`scanner-layer-transcript.pdf`, the bench's L7 of `external-transcript.pdf`: every row
  flagged as the scanner's reading). Every fixture PDF comes from
  `node tests/fixtures/make-transcript-pdfs.mjs` (the scan from `make-scan-fixture.py`); the
  generator rewrites the others byte for byte, so a new fixture shows up in `git status` alone.
  When a student finds a
  wrong verdict: add a scenario JSON reproducing it, fix, keep the scenario forever.
  Since 2026-10-11 `tests/verdicts.json` pins every row of every scenario (status, a pill's
  own words such as “Qualifies”, credit count, deadline state; whether an open row reads “In progress” or
  “Not met” is checked by `tests/under-way.test.ts`): an engine change that moves any of them fails `npm test`
  with the list of changed rows. Show that list to the DGS; once approved, `npm run verdicts --
  --update` rewrites the file, and it is committed with the change (`tests/scenarios/README.md`).
  The scenarios run on `tests/fixtures/rules/`, whose Courses, Categories and Parameters tabs must
  say what the live sheet says for every real course and key they hold; `npm run fixture-drift`
  lists any difference (red-team RT-247, 2026-12-11). Run it on demand — before rule work, and after
  the DGS edits a course the fixture carries — never inside `npm test`, which the sheet sync runs.
- **Stamps and `npm run reproduce`** (2026-10-11). Every result says what it was checked with:
  the rules' fingerprint (`src/data/fingerprint.ts` — eight hex characters from the six tabs'
  text, normalized as the rules' dating normalizes it; a copy from before NonCSECourses keeps the
  fingerprint it had), live or saved copy, the rules' date, the
  handbook edition (`src/ui/handbook-text.ts`) and the build (`vite.config.ts` writes the git
  commit and its date into each page's `<head>`, `<meta name="app-build">`, never into a script: a
  deploy that changes no code renames none of them, and one that changes the self-check's code renames
  its main script and those that load at a click, which name it; tests and scripts read "dev"). One line,
  `src/ui/stamp.ts`, on both footers, the print header, the three emails and the saved file —
  which also records the date checked and every row's verdict. `npm run reproduce -- <saved
  file>` walks `git log -- data/snapshot.json` for the matching fingerprint (also without an
  optional tab, in case one failed to load for the student), re-runs `audit()` on the saved
  date and exits 1 if any row reads differently. A snapshot's fingerprint changes whenever its
  content does, so nothing has to be kept in step by hand; never rewrite or squash the
  snapshot commits — they ARE the record of which rules a student saw. The rules are matched by
  content, so the 2026-12-04 history rewrite did not break that half; the app version is a commit
  name, and a file saved before the rewrite names one no clone has since: reproduce says so and
  lists the rewritten commits of that date as candidates (red-team RT-245). The second rewrite, of
  2026-12-19, renamed ten commits of 2026-12-17 to 2026-12-19; a file saved in those days is answered
  the same way. A file saved before the page stopped checking the steps after the coursework
  (2026-12-19) holds verdicts for rows that are date lines now, or gone: reproduce lists those
  apart — "N row(s) the page no longer checks", what the page showed then and what it shows now —
  and exits 1 only when a row the page still checks reads differently (`differenceLines`,
  `scripts/dev/reproduce-version.mts`).
- **Browsers** (cross-browser review, 2026-10-10). The pages are built for Vite's default floor —
  no `build.target` in `vite.config.ts`, so Safari 14, Chrome 87, Firefox 78 — and verified in
  Chrome, Safari's engine (WebKit) and Firefox; Edge, Opera, Brave and Samsung Internet are
  Chromium, and every browser on an iPhone or iPad is Safari underneath. Three things the build
  does NOT catch, so keep them out by hand:
  - **No regex lookbehind in `src/`.** esbuild cannot lower one for Safari before 16.4 and,
    instead of failing, rewrites it as `new RegExp("…")`, which throws there at run time. Two
    of them ran as the shared module loaded and left both pages BLANK on Safari 14–16.3
    (iOS 15 and 16.0–16.3 devices included) until 2026-10-10; `tests/browser-support.test.ts`
    fails on one now. Write the check out in code (see `otherNotreDameSpans` in
    `src/data/other-notre-dames.ts`).
  - **No private or static class member, no static block, and no spread argument after a `?.`
    (`f?.(...list)`) in `src/`** (2026-12-24). The build keeps both as written (`PDF_READER_SYNTAX`
    and `OPTIONAL_CHAINING` in `vite.config.ts`): the first leaves a page blank in Safari 14, the
    second passes wrong arguments in Chrome 87 to 90. The same test fails on either.
  - **pdf.js is imported from its LEGACY build** (`pdfjs-dist/legacy/build/pdf.mjs` and its
    worker, in `src/transcript/pdf.ts` and `ocr.ts`). The modern build calls
    `Promise.withResolvers` unguarded, so every transcript import failed — blaming the file — on
    Safari before 17.4, Chrome before 119 and Firefox before 121. The legacy build reads the same
    text and lowers the transcript-import floor to Safari 16.4, Chrome 94, Firefox 93 (OCR needs
    WebAssembly SIMD, which those versions have). The same test pins every pdf.js import in
    `src/`. The build puts that build's own minified file in its place (`resolve.alias` in
    `vite.config.ts`) and keeps its private and static class members as they are
    (`PDF_READER_SYNTAX` there). Below that floor a failed import says the browser is too old to read a PDF and to
    update it or add the courses by hand (`src/ui/pdf-support.ts`), instead of blaming the file.
  Both pages carry their own Content-Security-Policy (red-team RT-225, 2026-12-11): a `<meta>` the
  build writes from `scripts/csp.ts` (the `contentSecurityPolicy()` plugin in `vite.config.ts`;
  `npm run dev` leaves it out). It lets the pages load only their own files, reach only this site and
  the published sheet's two Google hosts, run inline scripts only by their hashes (recomputed at each
  build) and WebAssembly (`'wasm-unsafe-eval'`, for the OCR engine) — no eval, no form submissions, no
  plugins. A change that needs another host, an inline `style="…"` or a `<style>` element is refused
  by the browser; the Chrome e2e fails on any refusal the pages cause, so add the host to
  `scripts/csp.ts` (and say why) rather than loosening the policy. A host that adds a policy of its
  own must allow `'wasm-unsafe-eval'` too; without it OCR says it cannot run here, at once. The
  Print file a student downloads carries no policy and is opened from disk, so its own `<style>`
  works; the e2e opens it from disk too (a `blob:` URL made by the page would inherit the page's
  policy). A model file the
  host fails to serve (`ocr/eng.traineddata.gz`) ends the start in the same message (red-team
  RT-105, 2026-12-11) — check that the four files in `dist/ocr/` are deployed.
  Left as they are, cosmetic only: `:has()`, which Firefox before 121 (ESR 115) lacks, still
  styles the opening notice's answers (the chosen one's highlight and focus ring — the radio dot
  still shows it) and three layout details of the compact transcript preview (its Level header,
  a separator dot, one-line rows that do not wrap). Real Safari can be automated only after
  `safaridriver --enable` (an administrator's password, once per Mac); the harness uses
  Playwright's WebKit build instead, which is Safari's engine but not Safari itself.
- **Transcript replay** (2026-10-09): `npm run replay` scores every pinned transcript fixture (the 168
  public line lists and the 48 synthetic master's ones) and any sample PDFs kept outside the repo
  through the current parser, and prints a scoreboard — fixtures exact (the test's pass), row recall
  and precision, cell accuracy per field, false rows read from keys and legends, the known-failing
  list's status — per corpus and, for the public corpus, per lens and country. Sample PDFs go in
  `~/degree-audit-samples/` (or `$TRANSCRIPT_SAMPLES`): `public-pdfs/` for re-downloaded registrar
  PDFs (`--verify` checks their SHA-256 against `tests/fixtures/public-transcripts/sources.json`),
  `private/` for your own synthetic PDFs and sanitized scans (never named in a committed file),
  `bench-out/` for the numbers. Save the numbers before a parser change (`npm run replay -- --out
  before.json`) and compare after it (`npm run replay -- --baseline before.json`): regressions print
  first and make the exit code 1. `tests/README.md` has the details; the scorer is
  `scripts/dev/score.mts` and the runner `scripts/dev/replay.mts`.
- **For AI coding sessions**: `CLAUDE.md` holds the project rules (Claude Code reads it
  automatically; Codex reads `AGENTS.md`, which points to it); `docs/CLAUDE-HANDOFF.md` is the
  context capsule (design decisions, invariants, recipes); `.claude/skills/run-app/` teaches
  Claude Code to launch and screenshot the app.
- **Published-CSV URLs** live in `data/sheet-urls.json` (the only file to edit if the sheet is
  ever re-published or replaced). Since 2026-10-26 the build also writes the six tab links into
  the top of both pages, so the rules start downloading while the app's script does
  (`src/data/head-start.ts`); every deploy rebuilds, so an edited link reaches both places. Its `sheet_edit_url` is the spreadsheet's own link, shown in the
  self-check's footer with a "faculty only" note (`src/ui/sheet-source.ts`; the "Source" line at the top
  of every page went on 2026-12-25) — the sheet is
  shared with faculty, not students, who see the same rules on `courses.html`. Moving the sheet
  between Drive locations changes none of these addresses: the file id, the published `/d/e/…`
  token and the tab gids all survive a move (verified on 2026-09-21, My Drive → the "CSE Department
  Adminstration: Graduate Programs" shared drive, all four tabs still served anonymously). Only
  unpublishing and re-publishing, or replacing the file, changes them.

## A transcript that will not import

Students (or you) may hit a PDF the parser reads badly — too few courses, none, or a
false "this looks like a Notre Dame transcript". A real transcript may be opened only in a
FERPA-approved tool and never sent outside one (DGS 2026-12-04). Claude on Notre Dame's enterprise
plan is approved, and so is Codex on the DGS's Mac (DGS 2026-12-28), so a session in either can be
given the PDF itself, from a folder outside the repo — never commit it or anything read from it. With
any other tool (Claude on a personal or team plan, Codex on another machine or account, …) the PDF
cannot be sent, but you can share its SHAPE. With the repo
checked out and `npm install` done:

    npm run diagnose -- /path/to/transcript.pdf

prints only structure — per-page run counts, how many runs were dropped as a text
watermark, whether a page was read as two columns, how many course rows the parser
accepted, and every line with letters replaced by a/A and digits by 9 (`AAAAAAA 999 |
Aaaaaa Aaaaaaaa | 9.99 | A`). No name, id, course, title, grade or date survives; a tiled
watermark phrase, and the university the reader guessed, are masked as well and followed by
the institution words they hold (`[names an institution: university]`; until 2026-12-11 that
part was printed as written, and a name run into it went with it). Since 2026-10-15 it
reads the PDF exactly as the app's own pdfjs opens it (and says where a read with pdfjs's
standard-font folder differs — the developer tools' read until that day; since then they read
as the app does too), masks letters of every script, says whether the app would read it as a
scanner's text layer, and says what the Previous Undergraduate row does with it — "the
preview opens…", "REFUSED as still in progress", "no text layer: OCR offered" … — with
the line numbers of the rows it read without a final grade. Paste that output
into your Claude Code / Codex session and describe the university; the layout logic lives
in `src/transcript/layout.ts` (columns, watermarks) and the row patterns in
`src/transcript/external.ts`. Add an invented fixture in the same shape to
`tests/fixtures/make-transcript-pdfs.mjs` with every fix (see `banner-transcript.pdf`).

When shapes are not enough, a **de-identified copy** of the transcript can be shared instead —
it keeps the layout the parsers react to and removes the record:

    node ~/ClaudeCode/degree-audit-app/scripts/sanitize-transcript.mjs "transcript.pdf"   # system-generated (text) PDF
    python3 ~/ClaudeCode/degree-audit-app/scripts/sanitize-scan.py "scan.pdf"             # scanned / photographed PDF or PNG/JPG

Both can be run from the folder that holds the transcripts (they find the repo from their own
location; quote file names with spaces). `npm run sanitize -- "<full path>"` does the same but
only from inside the repo folder, because npm needs its `package.json`. Output lands next to the
input as `sanitized-<seed>.pdf` (the scan tool: `sanitized-scan-<tag>.pdf` plus one PNG per
page) — never under the input's own name, because transcript files are usually named after the
student and a file name travels with the file (2026-09-05; rename older `*.sanitized.pdf`
outputs before sharing them). A whole folder:
`for f in *.pdf; do node ~/ClaudeCode/degree-audit-app/scripts/sanitize-transcript.mjs "$f"; done`.

The text tool rebuilds the PDF with every text run at its original position, width and
rotation, but names, addresses and titles become random letters (same length and case),
student/ID numbers become random digits, every year shifts by one random offset, dates' days
change, e-mail local parts change (domains stay), letter grades become other grades (always on a
common scale — never A+ or D±), and course numbers keep only their first digit. Since
2026-10-11 the copy still ADDS UP: each course row's quality points are its new grade's
(credits × points — the old figure gave the original grade away), and a totals line keeps its
hours (sums of credits the copy keeps anyway) while its quality points and GPA are recomputed
from the rows of its term, its level or the whole record — so the import's own check of credits
and GPA against the printed totals can be tested on the copy. A totals line whose rows do not add
up to its GPA hours (a layout the tool does not read) and any free-standing GPA stay random; the
tool's report counts both. Structural words
(term names, INSTITUTION CREDIT, Ehrs/GPA labels, column headers), subject codes (`CS`,
`COMPSCI`), credit values and lines naming an institution (watermarks included) stay, so the
app reads the copy the way it read the original. Since 2026-12-11 (red-team RT-237) a name
spelled like a kept word (Jun, May, Dean, Ma, An) is scrambled after a name label (`Name:`,
`Record of:`, `Student:`, `Issued To:`) or alone on a line with no number, term or label; a
subject code stays only before a course number (a surname before an id or a date used to pass
for one); and a line holding a person's label is never kept whole for naming an institution. `--keep-titles` leaves course titles readable —
only when you judge that safe. The scan tool OCRs each page with the app's own bundled engine
(no tesseract install; Pillow required, PyMuPDF for PDF input), applies the same rules, paints
over every changed word with the surrounding paper and redraws it at the same size, and leaves
all other pixels — scan noise, rules, stamps — untouched; output is PNGs plus an image-only PDF.

**Both tools print every run they kept verbatim, then every capitalised word kept inside a run
that changed — each must be a subject code or a structural word; a name there means the copy is
not safe to share — and the scan tool cannot see text OCR failed to read.** Look at that list and at every output page before sharing anything; the
outputs are git-ignored (`sanitized-*.pdf`, `sanitized-scan-*.png`, and the older
`*.sanitized.pdf` / `*.sanitized-p*.png` names) so they are never committed by accident. You
remain the judge of what leaves your computer. The tools preserve page rotation, so a landscape
transcript sanitizes to a landscape copy the app reads the same way (2026-09-05).

## Which reading errors matter

`npm run audit-impact` (2026-10-11, DGS item 14) checks, for every document in the line-list
corpora, the degree check twice — once with the transcript's true rows, once with the rows the
reader read — and lists the documents whose misreads change a requirement's verdict or the
transfer credit counted, most impact first; `-- --ocr <bench run>` adds a bench run's saved OCR
reads, `-- --only <name>` prints every changed row. Fix in that order: a misread that moves no
verdict still shows the student a wrong row, but it can wait behind one that changes the check.

## Measuring the Notre Dame import

Since 2026-10-11 (DGS item 12) the Notre Dame transcript reader (`src/transcript/parse.ts`) has a
corpus of its own, `tests/fixtures/nd-transcripts/`: the generator's five Notre Dame PDFs read
through the app's layout stage, plus the invented insideND and Banner line lists from the tests
(rebuilt with `node --experimental-strip-types scripts/dev/make-nd-corpus.mts` after the fixture
PDFs change; `expected.json` is the generator's own data, reviewed by hand). `npm test` pins it
exactly (tests/nd-corpus.test.ts), and the replay scores it field by field — rows, title,
credits, grade, term, UG/GR level, then isNotreDame, the cumulative GPA and each level's, the
entry term and the degrees awarded:

    npm run replay -- --corpus nd

A sanitized REAL Notre Dame transcript can be measured the same way without entering the
repository: put the sanitized PDF in the outside PDF folder (`~/degree-audit-samples/public-pdfs/`
or `--pdfs <dir>`) with an `expected.json` entry carrying `"isNotreDame": true` and the fields
above; the replay then reads it with the Notre Dame parser. The fixture PDFs' printed totals now
add up to their rows (2026-10-11), as a real transcript's do.

## Measuring OCR

The opt-in OCR path (scanned external transcripts, `src/transcript/ocr.ts`) has a benchmark of
its own, `scripts/dev/ocr-bench/` (2026-10-09; dev-only, never part of `npm test`; method and
baseline numbers in `docs/OCR-BENCHMARK.md`). It takes clean documents — the generator PDFs in
`tests/fixtures/`, the public registrar PDFs kept outside the repo in
`~/degree-audit-samples/public-pdfs/` (rebuilt from `sources.json` with `--fetch`, each verified by
SHA-256), optionally line-list fixtures rendered to pages — degrades them down a seeded ladder
(L0 clean raster … L5 phone photo, L6 rotated, L7 a poor scanner text layer; Pillow + numpy. The
bench runs `python3 -I`, which ignores packages installed per user, so they go in a virtual
environment put first on the PATH: once, `python3 -m venv ~/.venvs/ocr-bench &&
~/.venvs/ocr-bench/bin/pip install numpy pillow`; then each run as
`PATH="$HOME/.venvs/ocr-bench/bin:$PATH" npm run ocr-bench -- …`), wraps every level as an image-only PDF, runs the
app's real path on it (pdfjs at the app's own per-page scale — the scan's resolution between
216 and 300 dpi since OCR step 12 — → the bundled Tesseract in `public/ocr/` → the word boxes
through `src/transcript/ocr-lines.ts` and the layout stage → the parser) and scores it with the
replay's scorer plus line CER, flag precision/recall and seconds per page.

    npm run ocr-bench -- --quick                                   # one seed per family × L0/L2/L5, about a minute
    npm run ocr-bench -- --quick --out ~/degree-audit-samples/bench-out/ocr-before-quick     # BEFORE a change, same code
    npm run ocr-bench -- --quick --baseline ~/degree-audit-samples/bench-out/ocr-before-quick # after it: the deltas
    npm run ocr-bench -- --families generator-external,generator-nd,generator-scan,public-pdf --levels L2,L5   # the medium set, ~15 min
    npm run ocr-bench -- --levels L0,L1,L2,L3,L4,L5,L6,L7 --families generator-external,generator-nd,generator-scan,public-pdf --dpi 200   # the full ladder, ~45 min
    npm run ocr-bench -- --full          # adds the synthetic renders; prints the estimate (hours); add --yes to run it, attended
    npm run ocr-bench -- --pinned        # the nine committed pages in tests/fixtures/ocr-scans/
    npm run ocr-bench -- --compare <after-dir> --baseline <before-dir>   # the deltas of two finished runs
    npm run ocr-bench -- --levels L2,L5 --families … --reparse <run-dir> --out <dir>   # a PARSER change: re-score a run's saved OCR lines, no engine, seconds
    npm run ocr-bench -- --levels L7 --l7 exact|app|flag-only --out <dir>   # L7, a scan with its scanner's own text: as the app reads it (app, the default — OCR-grade since Batch C (6)), as before (exact), or flagged only

Every A/B of an OCR change (`--config knobs.json` holds the engine knobs: scale, PSM, dpi,
interword spaces, threshold, invert, rotateAuto, border, rotationTrial) is `--quick` — and, for
a verdict, the medium set: two step-12 verdicts reversed between the two — against a run made
on the SAME parser code just before the change (a stale baseline confounds: the 11:05 run
`ocr-baseline-20261009` predates Batch B's parser fixes, step 10's lesson); `--baseline` prints
the per-level deltas with regressions first and exits 1 on any, and a worse false-row count on
the negatives is a regression whatever the rows gained. Output goes under
`~/degree-audit-samples/bench-out/ocr-<date>/` (`results.csv`, `results.md`, `results.json`,
and every degraded page) — never under the repo. Your own scans go in with `--seeds-dir <dir>`
(PDFs plus an `expected.json` in the corpus shape); they are named `private-NN` in every
output and appear in `results.md` as one aggregate line, and nothing about them belongs in a
committed file. `tests/ocr-assets.test.ts` fails when `public/ocr/` grows past 7.5 MB — the cap
a second engine or a bigger model must clear with you first.

## Repo peculiarities you should know

- **The saved record lives at the hosting account's Pages origin** — `https://nd-cse-degree.github.io`
  since the app moved to its own GitHub organization (DGS 2026-12-21). Every GitHub Pages site of the
  organization would share the origin, so no other repository of it may turn on Pages: such a page
  could read and change every student's saved record (red-team RT-222; CLAUDE.md carries the rule for
  agents). The repository is named after the address (`nd-cse-degree.github.io`), which is what
  makes GitHub serve it without a path; renaming the repository or the organization, or transferring
  the repository, changes the address and leaves every record behind (README § Handoff checklist, step 2).
- **The department's organization is another one, `nd-cse`** (DGS 2026-12-21): its site
  https://nd-cse.github.io/ has a main page and two short links to this app — `/degree-check` and
  `/courses`, each a small page that sends the browser on and keeps the rest of the link
  (`?embed=1`, `#CSE-60641`). Colleagues add pages there. The app itself never moves there: all pages
  under one host name share the browser storage the students' records are in. The short links are in
  `nd-cse/nd-cse.github.io`, not in this repository; if this app's address changes, change them too.
- **The two organizations' logos, profiles and license** (DGS 2026-12-23). GitHub changes a logo or a
  profile only on its website, for a signed-in owner: the organization → Settings → General. `nd-cse`
  shows the University's secondary academic mark, unaltered on a white square with a shield's width
  clear around it: Notre Dame's brand rules allow a department no logo of its own, keep the ND monogram
  for non-academic units, and offer this mark for square spaces (onmessage.nd.edu, "Logos": Secondary
  Mark, Custom Logos). `nd-cse-degree` shows the app's score ring with a check and no University mark;
  its drawing is `docs/organization-logo.svg` (GitHub wants a PNG, about 900 px square). This
  repository and `nd-cse/nd-cse.github.io` carry the same `LICENSE.md`; its text names this app, so the
  README there says that the same terms cover its files. **A colleague's own repository in `nd-cse`
  has whatever license fits its purpose** (DGS 2026-12-23): never add this one to it, nor to the
  instructions for adding a page.
- **The software's name, “CSE Graduate Degree Simulation”, stands in more places than this repository**
  (DGS 2026-12-26). A new name goes into: `src/ui/brand.ts` and `index.html`; `LICENSE.md`, `README.md` and
  `package.json`; `docs/Notre-Dame-Commercial-License-Model.docx`; the two agreements `LICENSE.md` links to,
  Google Docs the DGS owns (once in the non-commercial one, three times in the commercial one);
  `old-address/` and the old repository (next item); `LICENSE.md`, `README.md`, `index.html` and
  `degree-check/index.html` of `nd-cse/nd-cse.github.io`; the README tab of the rules sheet; the menu
  of the department's WordPress site (sites.nd.edu/csedept, *Student Information → CSE Graduate*) and the
  list on its page *Graduate Student Information*; and on GitHub, this repository's description and the
  profile of the organization `nd-cse-degree`.
  `tests/one-name.test.ts` checks the files of this repository. **The addresses do not follow the name:**
  never rename a repository or an organization for it, nor the browser storage's keys or the saved files
  (`cse-degree-audit…`).
- **The old address keeps a page** (`old-address/`, DGS 2026-12-21):
  https://tjungnd.github.io/ND-CSE-Degree-Requirement-Progress-Simulation/ is served by the old
  repository, `tjungND/ND-CSE-Degree-Requirement-Progress-Simulation`, which holds a copy of that folder
  and `LICENSE.md`, and is archived (read-only; an archived repository keeps serving its page). A record
  saved there before the move can be read by that address alone: the page saves it to a file, which
  "Load a file" on the new page reads. To change it: edit `old-address/` here, run the tests and the
  "old address" browser driver, unarchive the old repository, copy the folder's contents to it, push,
  wait for its deploy, archive it again. The account `tjungND` publishes no other site. The new
  page does not mention the old address any more (DGS 2026-12-26). Send a student who asks for a record
  they saved before the move to
  https://tjungnd.github.io/ND-CSE-Degree-Requirement-Progress-Simulation/?my-record=1, in the browser
  they used then.

- **`public/ocr/` holds the self-hosted OCR engine** (tesseract.js v7 worker, SIMD+LSTM WASM
  core, English best_int model — ~6 MB committed on purpose, 4 MB as downloaded): the app promises no external
  network calls, so these may NEVER be swapped for CDN URLs. They load only when a student
  explicitly chooses OCR for a scanned external transcript (English-only, opt-in), and — since
  DGS 2026-12-07 — to read a university's name from the logo of an external transcript whose
  text names none (the top quarter of page 1 only, `ocrFirstPageTop`; the rows are never read
  that way). Update recipe in `docs/CLAUDE-HANDOFF.md`.

- Tests run on **node's built-in runner** (`node --test`; Node ≥ 24 runs the TypeScript
  directly) — no test-framework dependency. `npm run dev` gives a live-reload dev server;
  `npm run build && npm run preview` serves the production build.
- **Never put a `:` (colon) in any parent folder's name.** This repo once lived under
  `FY26-27 (DGS: Taeho Jung)` and the colon silently broke npm's script PATH and vite's module
  loader; the folder was renamed to fix it. The dependency-free test runner was kept.
- **Transcript upload** (`src/transcript/`): students can upload their ND unofficial transcript
  PDF; it is parsed **in the browser** (pdfjs-dist — one of the app's two lazily-loaded runtime dependencies, with tesseract.js for
  opt-in OCR; both bundled, no network) and the parsed courses are shown for confirmation before anything is added.
  The Transcripts card has four slots — Notre Dame, and a previous Undergraduate, Master's and
  Ph.D. transcript from another university (`src/transcript/external.ts`, best-effort; scanned
  PDFs through the opt-in in-browser OCR); every external course not matched in the sheet's
  ExternalCourses tab shows "not yet reviewed by the DGS". ND PDF parsing is
  best-effort against the Banner self-service transcript layout: if the Registrar changes the
  format, collect one fresh transcript PDF (any volunteer student), and ask Claude Code to
  update `src/transcript/parse.ts` and its tests against it. Nothing uploaded ever leaves the
  student's browser — the page says so explicitly next to the upload button, in the save card,
  and in the footer (FERPA: no education records are transmitted or stored anywhere). What the
  page does contact is the W-P1 sentence the DGS approved on 2026-09-18: it loads from GitHub and
  reads the course rules from Google Sheets, so those two services see that someone opened the
  page, never what is entered. A load starts seven requests of its own: the sheet's six tabs to
  Google, and `data/snapshot-meta.json` to the page's own host, whose answer also gives the date
  (one request since 2026-12-29, two before); later actions add only same-origin loads (red-team
  RT-215, 2026-12-11).
- The engine (`src/engine/`) is pure: every requirement function has the handbook sentence
  quoted above it, and `audit(student, rules, today)` takes "today" as an argument. If code and
  handbook disagree, the handbook wins — fix the code.
- Sheet-schema changes (column names, allowed values) are a contract with the humans who edit
  the sheet: update `data/README.md` and this file together with the loader.
- **Never keep a working copy inside Google Drive (or OneDrive/Dropbox).** The repo lived in a
  Drive-synced folder until 2026-09-02, and in two days Drive damaged `.git` four different ways:
  a vanished index (every file shown as deleted), stranded `index.lock` files, `Icon\r` badge
  files dropped into `.git/refs/` ("fatal: bad object refs/Icon?"), and conflict-duplicated
  object directories (`objects/0a 2/`) that made trees unreadable. Since then each machine keeps
  an ordinary clone OUTSIDE any synced folder (e.g. `~/ClaudeCode/degree-audit-app` — still no `:` in the
  path) and GitHub does the syncing: `git push` on one Mac, `git pull` on the other. On a new Mac,
  `gh auth login` then `gh auth setup-git` (once) let git — and Claude, which pushes each verified
  batch since 2026-10-27 — push with the GitHub CLI's login, and `git config --global user.name`
  / `user.email` set the DGS's commit identity. If a repo
  ever shows those symptoms again, everything is on GitHub — `git fetch --refetch origin` repairs
  missing objects (after `find .git -name $'Icon\r' -delete` if refs are poisoned), and a fresh
  clone is always the fastest cure. Drive's own files (`*.gsheet`, `*.gdoc`, `Icon\r`) are
  git-ignored for anyone who ignores this advice.

## Handoff checklist

The canonical checklist is in [`README.md` § Handoff checklist](README.md#handoff-checklist)
(sheet ownership, repository access or transfer — which changes the live URL and leaves every
saved record behind at the old one, so it needs a notice on the page first — one live edit
together, and pointing the next DGS at the README). Nothing else — students keep their own data.

## License

Dual-licensed by the University of Notre Dame: free for non-commercial (academic and research)
use, paid non-exclusive license for commercial use via the IDEA Center (softwarelicensing@nd.edu).
Full text in [`LICENSE.md`](LICENSE.md); summary in the README.
