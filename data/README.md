# Rules data — the DGS-editable Google Sheet

Sheet: **CSE-Degree-Checking-Rules** (named CSE-Degree-Audit-Rules until 2026-09-05). Since
2026-09-21 it lives at the top level of the shared drive **"CSE Department Adminstration: Graduate
Programs"**, which owns it — there is no individual owner, so the sheet does not leave with the
DGS and access follows that drive’s membership; before that it sat in the DGS’s own "DGS things
(CSE)" folder in My Drive. The app reads it read-only at page load through Google's
"Publish to web" CSV links, and a GitHub Action snapshots it into `data/snapshot.json` every six
hours (committing only when the content changed) so the app still works if the sheet is ever
unpublished — and so the pages can say when the rules last changed.

## How the app reads the sheet
In the sheet: **File → Share → Publish to web → Link → choose one tab → Comma-separated values
(.csv)**. Do this once per tab. Each tab gets a URL of the form

    https://docs.google.com/spreadsheets/d/e/<PUBLISHED_ID>/pub?gid=<TAB_GID>&single=true&output=csv

The current URLs are in `data/sheet-urls.json` (Courses gid 922680330, NonCSECourses gid 1226202601,
Parameters gid 1921993253, Categories gid 298683565); the app reads that file. The same file's `sheet_edit_url` is the
spreadsheet's ordinary (edit/view) link — the self-check's footer shows it, labelled as accessible
by faculty only (`src/ui/sheet-source.ts`), so if the sheet is ever replaced, update that entry too. Note that Google serves these CSVs with the
numbers as plain integers (24, not 24.0) and blank cells as empty strings. Publishing makes the tab publicly readable by anyone
with the link — fine for course rules, which are already public policy. Nothing about students is
in the sheet.

Edits appear in the published CSV within about five minutes. Students see them on next page load.

## Tabs

### Tabs `Courses` and `NonCSECourses` — one row per Notre Dame course the app knows about
**CSE courses are in `Courses`, the courses of Notre Dame's other departments in `NonCSECourses`** (DGS
2026-12-26; until then one tab held both). The two tabs have the same columns, so a row can be cut from one
and pasted into the other. The course number decides which kind a course is, and where its row belongs:
- **A row in the other tab is read all the same**, and the sheet sync's log says where it belongs.
- **The same course and `rules_effective_term` in both tabs:** the row in the course's own tab is used. While
  the two rows say the same thing only the sync's log mentions it; when they differ, both web pages warn,
  naming the two rows.
- **`NonCSECourses` alone fails to load:** the app opens without it and tells the student (as for
  `ExternalCourses`); `Courses` is required. A copy of the sheet without the tab is fine: its non-CSE rows are
  then read from `Courses`.

The code's key for the new tab is `noncse` (`data/sheet-urls.json`, `snapshot.json`); sample:
`noncse.sample.csv`. The messages name a row by its tab and number (“NonCSECourses row 5”).

`Courses` was prefilled from the Banner sweep (`cse_courses.csv`, Aug 2026 — removed from the repo 2026-09-14, in git history): every CSE 4xxxx–9xxxx catalog
entry, latest version per course number (371 rows). Informational columns come from Banner;
policy columns are the DGS's.

| column | allowed values | meaning |
|---|---|---|
| `course_id` | e.g. `CSE 60641` | Department code, space, five digits. Primary key. |
| `title` | text | Shown in the autocomplete. |
| `level` | the number's first digit | **Not informational** — it decides whether a course is refused outright (50000-level, unless the row permits it), whether it draws on §4.2's six-credit allowance for courses below the 60000 level, and whether a non-CSE course counts at all. Since 2026-12-11 (red-team RT-076) the app checks it against the course number: a cell that disagrees is reported as an error and the number's first digit is used (a mistyped level used to change the audit silently — CSE 30321 once carried 6). Blank reads the number. |
| `credit_min`, `credit_max` | numbers | Banner credit range. **Not informational**: a 0 / 0 range is what marks the zero-credit Independent Summer Research, which then counts toward nothing as expected instead of asking the student to check the credit hours (2026-10-04). |
| `credits_default` | number or blank | What the app pre-fills; blank for variable-credit courses, the student enters the transcript value. |
| `course_type` | `regular` \| `seminar` \| `research` \| `independent` \| `project` | Only `regular` counts toward the 24 regular-course credits (§3.2, §4.2). Case and separators are forgiven (`Regular`, `INDEPENDENT`), as in the verdict columns (2026-09-18); a different word is not — `Independent Study` is refused and its row skipped, since the type is `independent` (red-team RT-082). |
| `counts_toward_mscse` | `yes` \| `no` \| `dgs_approval` \| `adgs_approval` | The approval values name WHO signs off (2026-09-12): `adgs_approval` → the ADGS, `dgs_approval` → the DGS. Either way the app counts the course provisionally and tells the student to get that person's sign-off. Today MSCSE approvals are the ADGS's, but the cell — not the program — decides, so authority can move back course by course. |
| `counts_toward_phd` | `yes` \| `no` \| `dgs_approval` \| `adgs_approval` | same; today Ph.D. approvals are the DGS's. |
| `core_area` | `os` \| `algorithms` \| `architecture` \| blank | Which §4.4.1 core-knowledge area the course satisfies. |
| `category_group` | one or more of `alg` \| `hcc` \| `arch` \| `dsai` \| `sys`, or `ineligible` \| blank | Which §4.4.2 specialization group(s) the course belongs to. **Several are allowed** (2026-09-08): separate them with a semicolon — `hcc;dsai` means the course may fill EITHER group and the student picks which, so it can be worth a choice of two or three groups and not only one or all five. A course that belongs in EVERY group names all five (`alg, hcc, arch, dsai, sys`) — the old `any` shorthand was retired on 2026-09-18, and a cell that still says it is reported as a code the Categories tab does not define. `ineligible` = it can never satisfy §4.4.2; blank = not decided. Commas, slashes or spaces work as separators too, and the codes are case-insensitive. |
| `offered_now` | `yes` / `no` / blank | Is the course on the schedule in the semester the schedule describes? That semester is **the fall or spring that most rows marked `yes` here have in `last_offered`**, counted over the two tabs (DGS, 2026-11-08 and 2026-12-26) — not the calendar's. So the date of one course does not move the schedule. When two dates stand on equally many rows, the later one counts; with no `yes` at all, the latest date in `last_offered`. A `yes` is shown only on a row whose own `last_offered` names that semester: a course running now was last offered now (DGS, 2026-09-18), so a `yes` beside an earlier date is left over from when it ran; such rows are counted with the reason in the line under the cards. The course-rules page shows the courses as a CARD at the top of the page — “Offered this semester — Spring 2027”, or “Offered in Fall 2026” once the calendar has passed the sheet's semester — and as a filter on the table below. The same semester decides which rule of a course the public pages show (`rules_effective_term`, below), and it is the self-check's current semester, which what is due and what is in progress are counted from (DGS, 2026-12-26). While the semester before it still runs (until December 20 before a spring, until August 15 before a fall) the pages call it the coming semester and the self-check stays in the current one; once the calendar has passed the sheet, both go by the calendar. Blank means the sheet does not say — the course is simply not listed there, which is not a statement that it will not run. No column is added to the table; which courses are marked is read by that page and by the self-check's simulation notes alone. |
| `offered_next` | `yes` / `no` / blank | The same for the fall or spring AFTER the schedule's semester — read on **every** row, whatever its `last_offered` (DGS, 2026-11-08: a Spring 2027 course not running in Fall 2026 was missing from the card). Re-mark the column for every course, in both tabs, in the same sitting as you move the schedule to a new semester: once most of the rows marked `offered_now` are dated it, the page reads this column as the semester after it. Since 2026-10-11 the self-check's simulation mode also reads an explicit `no` here: a course a student plans for that semester says “not on the Spring 2027 schedule in the course rules”. **A course with several rows** (README § A3): each schedule card reads the course's row in effect in its own semester (DGS, 2026-12-11), as the simulation notes do, so keep this column, `offered_now` and `last_offered` the same on each of its rows — the pages warn while the row in effect in the schedule's semester and any later row differ in them, and a `yes` on a row a card does not read is counted in the line under the cards. A row a later one replaced before the schedule's semester is no longer compared. |
| `typically_offered` | `fall` \| `spring` \| `both` \| `varies` \| blank | Informational (planning hints). Any other value is reported and ignored, rather than printed verbatim in the column (2026-09-18). Since 2026-10-11 the self-check's simulation mode uses it as a hint: a course planned outside its usual season says “typically offered in fall; planned for Spring 2028” (`both` = fall and spring; `varies` and blank say nothing). It never changes a requirement. |
| `active` | `yes` \| `no` | `yes` → shown in the student's course picker. `no` → hidden from the picker but still recognised when typed (old courses); since 2026-10-11 a student who PLANS a retired course in simulation mode is told it is “retired in the course rules — ask the DGS whether it will run again”, and one whose `last_offered` is more than two academic years back is told when it last ran. Case does not matter (`No` is `no`, 2026-09-18). A retired course is NOT shown in the qualifying-examination cards or on the schedule cards (DGS, 2026-09-18): those list current courses. It stays in the table under “Include retired courses”, and the audit engine still counts it for a student who took it. A row that is retired AND marked as offered is reported. |
| `last_offered` | a term: `Fall 2026` or `FA26` | **The last term this course was actually offered** (DGS, 2026-09-18) — prefilled from Banner, and **not informational**: on the rows marked `offered_now` = yes it says which semester the schedule describes, the one most of them have (DGS, 2026-11-08 and 2026-12-26), and a row's `offered_now` is shown only when its own date is that semester. A new semester is published by dating its courses and marking them `offered_now` = yes; one course dated ahead moves nothing. A date later than the semester after today's is taken for a typo: it does not move the schedule and the row is not shown. Summer dates never move the schedule (the cards are fall and spring). An `offered_now` = yes on a row whose `last_offered` is blank or unreadable is reported in the diagnostics. |
| `rules_effective_term` | e.g. `Fall 2026` or `FA26` | First term this row's RULES apply (renamed from `effective_term` 2026-09-14; the old header is still read). First term this row applies. Keep old rows; add a new row with a later `rules_effective_term` when a rule changes. For each course a student took, the app applies the newest row whose `rules_effective_term` is not after that course's term; if every row is later than the course (e.g. everything says Fall 2026 and the course was taken in 2024), the **oldest row applies retroactively**, so old coursework still resolves. The three public course-rules pages show **one row per course: the one in effect in the semester they call current** beside their title — the schedule's (`offered_now`, above), or the calendar's own once that has passed it (DGS, 2026-12-26) — and say on a course with several rows that the rule of the semester it was taken in applies. |
| `dgs_reviewed` | `yes` \| `no` | DGS's own checklist. Shown on the public course-rules pages (`courses.html`, `courses-non-cse.html`) as Confirmed (`yes`) or Pending (anything else); the audit engine ignores it. |
| `decided_on` | text | **Filled in automatically** (since 2026-12-08, when the DGS replaced the tab's `notes` column with it): when anything in the row was last written and by whom, `12/28/2026 11:05:12 by netid@nd.edu`. It is kept by the sheet's own script, `data/apps-script/decided-on.gs`, exactly as in ExternalCourses (below). It stamps a row whose `course_id` the app reads as a course id, and leaves a note line alone. For the record only: the app never reads it. |
| `notes` | text | **Removed by the DGS on 2026-12-08.** It held the DGS's own working notes on a course, never shown to students (since 2026-09-09). The app still accepts the column in an older copy and ignores it. |

A blank `counts_toward_*` on an active course makes the app say "needs DGS review" for that
course. The earlier sheets ("CSE Course Catalog" and "CSE Degree Requirement Rules") are
superseded by the Google Sheet CSE-Degree-Checking-Rules (built from the seed spreadsheet `CSE-Degree-Audit-Rules.xlsx`, under its original name — removed from the repo 2026-09-14, in git history).
The `*.sample.csv` files here show this exact schema in miniature (they double as the base rules
for the test suite's fixtures in `tests/fixtures/rules/`).

### Tab `Parameters` — the department's numbers, so a future DGS can change them without code

The CSE handbook's numbers — the department's, which a DGS may tune. A number set above the
department (the Graduate School's Academic Code or DGS Handbook: the 15-credit semester maximum,
the eighth-semester admission to candidacy, …) is deliberately NOT a row here; it lives in the
code beside the sentence it comes from, and changing it is a Track B change (README § A5b lists
them; DGS 2026-09-27, 2026-10-04). Fifteen rows here carry a Graduate School limit themselves, with
no code constant behind them — `ms_time_limit_years`, `ms_total_credits_min`, `gpa_min`,
`fulltime_credits_min`, `summer_fulltime_credits_min`, `phd_time_limit_years`, and since 2026-10-11
the §4.6 transfer caps, windows and B (`transfer_unfinished_ms_credits_max`,
`ms_transfer_completed_ms_credits_max`, `phd_transfer_completed_ms_credits_max`,
`ms_transfer_window_years`, `phd_transfer_window_years`, `transfer_min_grade`) and §4.1's six
(`ms_4xxxx_credits_max`, `phd_4xxxx_cse_credits_max`): they may be tightened, never loosened: a
looser value is warned about in the sheet sync's log (README § A7), and the app uses the Graduate School's value
instead (README § A5b; 2026-10-07, 2026-10-11). `phd_total_credits_min` is warned about below 60
and held at 60 for a student without an earlier master's (Academic Code §6.2.1). A `value` the rule
cannot have — below 0, not plain digits, a fraction in a row counting whole semesters, months,
years, courses or groups, or past the row's bound (200 credits, 20 semesters, 120 months, 15 years,
50 courses or groups, a GPA of 4) — is an error and reads as missing; a 0 is followed, and warned
about where it waives a minimum, closes a window or moves a deadline (red-team RT-057, 2026-12-11;
`NUMBER_KINDS` in `src/data/params.ts`). The quarter and trimester factors of §5.2's pro-rata conversion
(0.66 and 0.88, the DGS Handbook's §3.14 table) were rows here from 2026-09-12 and moved into the
code on 2026-10-04 (DGS). The six credits shared with a bachelor's degree (`ms_bs_double_count_credits_max`) moved into the code on 2026-10-07 (DGS; `BS_SHARED_CREDITS_MAX`). Three more rows were PARKED — kept in the tab, read by nothing:
`ms_thesis_readers_min` (§3.4's two readers; no reader count is checked — and since 2026-12-19 the
thesis is a date the page shows and does not check), `candidacy_committee_additional_members_min` (§4.5's three voting members beyond the
advisor; the committee is not counted — DGS 2026-10-04) and `phd_senior_grad_credits_max` (6, the
allowance §3.5 once sized for a 4+1's junior/senior-year 6xxxx courses transferring into the Ph.D.;
withdrawn 2026-09-10 when the DGS took §5.2 to the Graduate School, whose answer made that coursework
count in full rather than as transfer credit). The DGS had all five rows deleted from the live sheet on
2026-10-04 ("remove any rows that are not needed any more"). A sixth row was retired on 2026-12-19
and deleted from the live sheet the same day (DGS: "Update the sheet"):
`research_qualifier_remediation_months` (its entry in the table below says why). A sheet that carries
one again is told the row is no longer read and why (`RETIRED_PARAMETER_KEYS`, `src/data/types.ts`);
git history keeps the old rows (`data/snapshot.json`).

| `key` | `value` | `handbook_section` | `notes` |
|---|---|---|---|
| `ms_regular_credits_min` | 24 | §3.2 | |
| `ms_project_credits_min` | 6 | §3.2 | CSE 68901 / 68902 |
| `ms_4xxxx_credits_max` | 6 | §3.2 | |
| `ms_noncse_credits_max` | 9 | §3.2 | |
| `ms_time_limit_years` | 5 | §3.3 | |
| `ms_transfer_window_years` | 5 | §5.2 | prior graduate coursework — §5.2's five-year window applies to the MSCSE too (DGS 2026-09-11) |
| `phd_regular_credits_min` | 24 | §4.2 | 60000-level or higher |
| `phd_total_credits_min` | 60 | §4.2 | "The graduate school requires a total of sixty (60) credits of courses and research for the Ph.D." |
| `phd_seminar_courses` | `CSE 63801, CSE 63802` | §4.2 | required in year one. Commas, semicolons, slashes or line breaks separate the ids, and case and the space before the number are forgiven (`CSE63801; cse 63802`); an entry that is not a subject and a number (`CSE 63801 and CSE 63802`) refuses the whole cell — the diagnostics say so and the seminar row reads cannot evaluate (2026-12-10, red-team RT-006) |
| `phd_4xxxx_cse_credits_max` | 6 | §4.2 | |
| `phd_noncse_6xxxx_credits_max` | 9 | §4.2 | |
| `phd_transfer_window_years` | 5 | §4.2 | prior M.S. coursework |
| `phd_residency_semesters` | 4 | §4.3 | consecutive, full-time, excluding summer |
| `phd_time_limit_years` | 8 | §4.3 | |
| `qualifier_deadline_semesters` | 4 | §4.4 | DGS may extend |
| `category_courses_required` | 3 | §4.4.2 | |
| `category_distinct_groups_required` | 3 | §4.4.2 | |
| `category_min_grade` | `B` | §4.4.2 | |
| `research_qualifier_deadline_months` | 18 | §4.4.3 | |
| `research_qualifier_remediation_months` | — | §4.4.3 | **Retired 2026-12-19 and deleted from the live sheet that day — not read if a sheet carries it again; delete the row.** It was the DGS’s committee’s window after a failed research component (“forming a final judgement on the case within 6 months”), read from 2026-12-11 (red-team RT-250) while the page checked the research component. Since 2026-12-19 (DGS) the research component is a date the page shows and does not check: no pass or fail is entered, so nothing reads the window. A sheet that still carries the row gets a warning in the sync’s log (`RETIRED_PARAMETER_KEYS`). |
| `candidacy_deadline_semester` | 8 | §4.5 | before the end of the eighth semester |
| `gpa_min` | 3.0 | §2.2 | |
| `ms_total_credits_min` | 30 | §3.2 | |
| `phd_nd_credits_min` | 9 | §4.2 | at least nine credits of regular courses at Notre Dame |
| `cse_subject_codes` | `CS; CSCI; COMPSCI; CSE; CMSC; EECS; CSYE; ECE; 198; 332; 601; CPSC` | §3.2, §4.2 | the subject codes that mean a CSE course on **another university's** transcript. A **number** is the subject of a course code made of three numbers, school:subject:course — Rutgers' `01:198:344` and `16:198:507` are subject `198`, Computer Science, and `14:332:345` subject `332`, Electrical and Computer Engineering — listed under the ECE ruling (DGS 2026-10-16); a code of digits alone (`30240233`) has no subject, so it counts against the allowance unless its `is_cse override` box is ticked. A college prefix or a level suffix around the department is read too (2026-10-29): Wisconsin `COMP SCI 787` is `COMPSCI`, Boston University `CAS CS 505` is `CS` — and so is `CAS CS505`, the department glued to its number (DGS 2026-11-03) — NYU `CSCI-GA.1170` and Indiana `CSCI-P 556` are `CSCI`, UT Austin `C S 314` is `CS`; Johns Hopkins `EN.601.433` is department `601` (Computer Science there), on the list since 2026-10-30. An entry may be written with its space or dash (`COMP SCI`). §4.2 (and §3.2 for the MSCSE) caps credits from outside CSE at nine wherever they were taken, and other schools spell the department every way there is. `ECE` is listed on purpose: the department reads “a department other than CSE” as “outside computing”, so an ECE course is inside CSE whatever its topic (DGS 2026-10-04; since the `is_cse override` checkbox, no box rules a single listed course outside CSE, DGS 2026-12-07). A code this list does not name counts against the allowance; a tick in the ExternalCourses `is_cse override` box makes one course CSE. Notre Dame's own courses are decided by their own subject, never by this list. With the key missing **or its cell blank**, the app places no transferred course inside or outside CSE: since 2026-10-03 a transferred course whose `is_cse override` box is not ticked is then held for the DGS — “the course rules do not say whether this is a CSE course” — rather than placed on either side of the nine. |
| `ms_transfer_completed_ms_credits_max` | 9 | §5.2 | completed prior M.S./Ph.D. |
| `phd_transfer_completed_ms_credits_max` | 24 | §5.2 | completed prior M.S./Ph.D. |
| `transfer_unfinished_ms_credits_max` | 6 | §5.2 | unfinished prior M.S. |
| `transfer_min_grade` | B | §5.2 | |
| `fulltime_credits_min` | 9 | §2.1.2 | |
| `summer_fulltime_credits_min` | 6 | §3.3 | The MSCSE's residency (§3.3: "or for one summer session"): a summer session counts as full-time **on its own** with at least this many registered credits (DGS 2026-10-04, P1-page-text-ui-9). The Graduate School's figure is six — DGS Handbook §10.3.2: "may include summer session if the student is registered for six or more credits" — so do not set it lower; like `fulltime_credits_min` it is the department's full-time definition. A summer also counts with any registration beside a full-time spring or fall of the same year (Academic Code §3.6). The Ph.D.'s residency never counts a summer (§4.3). Missing: the MSCSE residency row reads "cannot evaluate" for a student whose only countable registration would be a summer. |
| `rules_effective_date` | 2026-09-01 | | **Display only, optional override.** Normally leave it out: the pages print "The course rules here were last updated on <date>, and are up-to-date as of <day of reading>" automatically — the first date is when the six-hourly sync first saw the current sheet content (see `snapshot.json` below). Add this row only when the rules should carry a different date than the last edit — e.g. a change decided today that takes effect next term; then the pages print "Rules effective as of <date>" instead, for as long as the row exists. YYYY-MM-DD preferred (other text is shown as written). |
| `current_semester` | — | | **Deleted from the live sheet 2026-09-14** — each Courses row's `last_offered` dated its schedule columns instead, and since 2026-11-08 that column says which semester the schedule describes (DGS; since 2026-12-26 on the rows marked `offered_now` = yes). Not read if re-added. What follows is the retired key's old description. The semester this sheet as a whole is current for, written as the code the pages print — `FA26`, `SP27` (case and a space or hyphen do not matter, and the old `Fall 2026` form still reads). Fall or spring only: a summer code cannot date the schedule. The course-rules page reads `offered_now` / `offered_next` against it — so **when you move it forward, check those two columns**, or last semester's schedule is republished under this semester's name. A value that is neither is reported in the sheet diagnostics — the self-check page's diagnostics card and `npm run sync-sheet` — so a typo never passes silently. (It was called `offered_semester` for a few hours on 2026-09-09; that name is still read.) The course-rules page's two schedule cards name their semesters from today's date, so this is what tells it whether those columns are still current: the same semester → shown as recorded; the semester BEFORE this one → what was recorded as "next" is shown as this semester, and next reads "Not released yet."; missing, older or ahead → both cards say "Not released yet." Update it in the same edit as the columns. |
| `contact_dgs_name` | Taeho Jung | | **Display only, optional (2026-09-04).** The six `contact_*` rows are how a DGS handoff updates the pages without touching code: they set the names and addresses shown in the "Who to contact" card, the opening notice, and the review-request emails. A missing or blank row keeps the fallback baked into `src/ui/contacts.ts`. |
| `contact_dgs_email` | tjung@nd.edu | | Where error reports, feedback, and course review requests go. |
| `contact_adgs_name` | Aaron Dingler | | The Assistant DGS (MSCSE policies). |
| `contact_adgs_email` | adingler@nd.edu | | |
| `contact_grad_admin_name` | Cari White | | The Graduate Program Administrator ("Grad Admin" on the pages) — review requests are emailed to this person AND the DGS. |
| `contact_grad_admin_email` | csalmons@nd.edu | | |
| `candidacy_form_deadlines` | — | Academic Code §6.2.9 | **Display only, optional (2026-10-03).** This year's Graduate School deadlines for the application-for-candidacy form, as free text (e.g. `fall: Oct 1; spring: Mar 1`). Quoted where the page names the Graduate School calendar's deadline for a candidacy application — the master's candidacy application card (and its sentence on the MSCSE along the way card), and, under Relevant Policies, the "Admission to doctoral candidacy" date line. Missing or blank, the sentence names the calendar without dates. |

Add rows freely; the app ignores a key it does not know (a warning in the sheet sync's log) and
reports a missing engine key as an error in its diagnostics box — the affected requirement then
shows "cannot evaluate" rather than silently passing (a missing display-only key keeps its default).

### Tab `Categories` — two lists side by side
Columns A–B hold the §4.4.1 core-knowledge areas, columns D–E the §4.4.2 specialization groups
(column C is empty). The app reads each pair by its header name. The code
`ineligible` is reserved: valid on Courses rows, but never a real matchable group.
Two words cannot be codes at all, `constructor` and `__proto__` (names every JavaScript object
carries): a row using one is reported and skipped (2026-12-11, red-team RT-219).

| `core_area` | `core_area_name` | | `category_group` | `category_group_name` |
|---|---|---|---|---|
| `os` | Operating Systems | | `alg` | Algorithms |
| `algorithms` | Algorithms | | `hcc` | Human Centered Computing |
| `architecture` | Computer Architecture | | `arch` | Architecture |
| | | | `dsai` | Data Science and Artificial Intelligence |
| | | | `sys` | Systems and Software |
| | | | `ineligible` | Courses ineligible for qualifying examination |

### Tab `Changelog` (optional, human-only) — date, who, what changed. The app does not read it.
Only changes to the engine's logic go here — how a requirement is evaluated, what counts, a cap, a status (DGS 2026-09-23). Visual, layout and wording-only changes do not; they are in `docs/DECISIONS.md` and the git history.

### Note rows
A row whose key cell is a plain-English sentence (and whose other cells are empty) is treated as
a human note and skipped silently — the real tabs end with such notes. Anything else malformed
is reported with its row number: an error in the app's diagnostics box, a warning in the sheet
sync's log (README § A7).

### `snapshot.json`
Written by `npm run sync-sheet` (and the six-hourly Action): `{ schemaVersion, syncedAt, csv:
{ courses, parameters, categories, external, universities, noncse } }` — the **raw CSV text** of the six tabs (`external` = ExternalCourses, `universities` = Universities, `noncse` = NonCSECourses, each kept from the previous snapshot if that tab alone fails), so the app's one
parser handles live and fallback data identically, and each commit diff reads as "what the DGS
changed". The script leaves the file **untouched while the sheet content is unchanged** (line
endings and trailing whitespace ignored), so `syncedAt` is the moment the current rules were first
seen — that is the date the pages print as "The course rules here were last updated on …"; when
the live sheet differs from this file they print "were updated after …" until the next sync. Google sends no
`Last-Modified` header for published CSVs (verified 2026-09-01), which is why the date comes from
here (`src/data/rules-date.ts`).

### `snapshot-meta.json` (built, not committed)
Written by the build (`vite.config.ts`) from `snapshot.json` into `dist/data/`, and served at the
same path by `npm run dev`: `{ syncedAt, tabs: { courses, parameters, categories, external?,
universities?, noncse? } }` — the snapshot's date and an eight-character fingerprint per tab
(`src/data/fingerprint.ts` `tabFingerprint`, the same normalization as `sameCsvContent`). The
pages fetch this 165-byte file on every load to date the live rules, and `snapshot.json` only when
a student chooses the saved copy; neither is compiled into the JavaScript (2026-10-22).

### `ExternalCourses` tab (optional — courses from other universities)
One row per course at ANOTHER university that the DGS has ruled on (feature
2026-09-01; sample: `external.sample.csv`). The app matches a student's uploaded
external courses against it by university + course id (case, punctuation,
diacritics and spacing are ignored). The university's name is the one the
app's import read from the official transcript (decision 2026-09-03: in capital
English, exactly as the transcript prints it) — the review-request emails
students send contain tab-separated rows in this tab's column order, ready to
paste straight into the sheet. **Never edit a `university` cell** (DGS
2026-10-07): not to tidy it, shorten it or fix its case, even when it looks like
a header fragment — Georgia Tech's official transcript reads "GEORGIA INSTITUTE
OF TECHNOLOGY OFFICIAL DOCUMENT INFORMATION", and every future Georgia Tech
transcript will read the same, so the rows must keep it to match. A transcript
that prints the school's name alone finds those rows too (since 2026-12-25): the
app looks past a transcript's heading words (official, transcript, record,
document, information, …) before or after a name. If one course stands under both
names, the row under the name the student's own transcript prints decides it.

| column | values | meaning |
|---|---|---|
| `university` | text | the institution's name as the import read it from the official transcript — paste it, never retype or edit it (DGS 2026-10-07) |
| `course_id` | text | as printed there ("CS 50300", "30240233"); spaces/hyphens don't matter. **`N/A` for a course its transcript prints no number for** (DGS 2026-11-22 — Xi'an Jiaotong University's transcripts, for one): the row then decides the course by its `course_title`, and the review request pastes such courses as `N/A` whatever the student typed ("none", "-"). Since 2026-12-05 the student may also leave the course-id box empty: the course is saved and pasted as `N/A`. An `N/A` row also decides a course of the same title that does print a number; a course with no number takes a numbered row of its title only when one number carries that title |
| `course_title` | text | **part of the match since 2026-11-07** (DGS: one course code under different titles is different courses — Illinois's CS 598 and IIT's CS 595 are topics numbers). A row decides a student's course only when the titles are the same, apart from capitals, spacing and punctuation; paste it from the review request, which copies it from the transcript. Leave it **blank** for a ruling on EVERY course with that code ("every CS 59000 is not transferable"); a titled row for the same code still wins for its own title |
| `satisfies_core_area` | a `core_area` code, `none`, `org` (a label), or blank | §4.4.1 core area the course covers — a match makes the student's core row **met**. `none` = decided, no core area (a core-sounding title then stops appearing in the review request); blank = not decided yet (the course stays in the review request). **`org`** (DGS 2026-12-26) labels a Computer Organization course, in case Organization becomes a core area: the app reads it exactly as `none` until the `Categories` tab lists `org`, and the labeled rows count for that area from then on. List it there only once the requirement is in force: every Ph.D. student owes each area of that tab. The label is for this tab only; in `core_area` of `Courses` or `NonCSECourses` it is reported as an unknown area |
| `transferable_PhD` | `yes` / `no` / `dgs_approval` / `adgs_approval` / blank | §5.2, for a **Ph.D.** student. `yes` = pre-approved, though each student still makes the formal request (DGS recommendation + Graduate School approval). `no` = never transfers. `dgs_approval` / `adgs_approval` = this one needs an approval, so the app keeps it in the review request as an open decision and tells the student "needs DGS approval"; it does not ask them to argue the case, which is between the advisor and the DGS. Blank = not looked at for that program |
| `transferable_MSCSE` | the same four values, or blank | The same question for an **MSCSE** student, answered separately (2026-09-09). The app reads whichever column matches the student's own program. The two approval words mean the same thing for now and both read as "needs DGS approval"; the sheet's own word is kept, so the MSCSE message can name the ADGS later without another sheet change |
| `is_cse override` | checkbox | **Since 2026-12-07** (DGS: “Convert ‘is_cse’ column … to a check box where a check means this course is a CSE course”, then “rename ‘is_cse’ to ‘is_cse override’”). Is this a **CSE course**, for §4.2's nine-credit allowance for courses "taken from a department other than CSE"? **Ticked**: yes, it is, whatever its code; the tick wins over the `cse_subject_codes` parameter. **Unticked**: no override, so the parameter decides (DGS 2026-12-07, asked what an unchecked box means: “The code list decides”); a course with no course number (`N/A`), which the list cannot read, then waits for you until you tick it. A box cannot rule a course outside CSE: a code on the list (since 2026-10-04 `ECE` is on it, as the department reads “a department other than CSE” as “outside computing”) counts as CSE, and an unlisted one counts against the nine. Only a tick goes in the box; anything else in the cell is refused (the diagnostics say so) and read as unticked. The boxes run down the whole column, so a new row already has one; a row with nothing but an unticked box counts as empty. Until 2026-12-07 the column was `is_cse`, `yes` / `no` / blank; the app still reads that header and those words (a `no` there means not CSE), so an older copy of the sheet reads as it did |
| `nd_credits` | number or blank | A **fixed** Notre Dame credit value for this one course (§5.2 pro-rata). It wins over the printed credits and over the university's ×.66 / ×.88 conversion (its `credit_system` in the Universities tab) — so it must be **the figure the Graduate School approved** for the course, not the DGS's own rounding: the DGS Handbook's pro-rata table (quarter ×.66, trimester ×.88) is mandatory and the final number is the Graduate School's (policy review 2026-10-03, P1-units-4plus1-4). Use it only when one number is right every time — it cannot describe a course that is worth 2 credits one term and 4 the next; `credit_system` handles those. Blank = credits as printed, unless the university's `credit_system` (Universities tab) says otherwise |
| `credit_system` | — | **No longer read** (DGS 2026-10-10): each university's credit system is set ONCE in the **Universities** tab (below). While a Universities tab exists the app ignores this column and its diagnostics name any rows still carrying a value, so the column can be deleted. A sheet or saved copy without a Universities tab still reads it, as before. |
| `notes` | text | for the record (since 2026-12-05 this column comes before `decided_on`, DGS) |
| `decided_on` | text | **filled in automatically** (DGS 2026-12-05): when anything in the row was last written and by whom, `12/28/2026 11:05:12 by netid@nd.edu` — `M/d/yyyy H:mm:ss` in the sheet's time zone (Eastern), then the writer's address. Who it was (DGS 2026-12-08: “can you also log who made the change?”) stood in a note on the cell until 2026-12-28 (DGS: “Don't put it in the note. Put it in the value.”). A value is public, as a note was not: the whole sheet is published to the web and this repository copies the tab, so anyone can read who edited a row. The cell is text, so sorting by it does not put the rows in order of time. It is kept by the sheet's own script, `data/apps-script/decided-on.gs`, installed by the DGS as an on-edit trigger (MAINTENANCE.md, "The sheet's script"), so it writes the column even though only the DGS may edit it (the column is protected, DGS 2026-12-08). It stamps a row that has a `university` and a `course_id`, clears the date of a row emptied, and leaves alone a date typed into the cell by itself, adding who typed it. For the record only: the app never reads it. |

**On the public page “Non-ND courses”** (since 2026-12-22): the university, the
course's number and title, the two transfer answers, `satisfies_core_area` and
`nd_credits`. Never `notes`, `decided_on` or the bare `is_cse override` box. A row
with none of its three answers filled is not on it, nor a row of Notre Dame itself
(`UNIVERSITY OF NOTRE DAME`, below), which the self-check still reads.

Anything a student uploads that has NO row here shows "not yet reviewed by the
DGS" (never guessed), and the student gets a copy-ready email request — that is
how this tab grows.

**Notre Dame coursework from an EARLIER Notre Dame degree** (2026-09-05 — a
combined transcript: a Notre Dame B.S. or a prior Notre Dame M.S. before the
current program) is filed under the university name `UNIVERSITY OF NOTRE DAME`.
Its §4.4.1 core area comes from the **Courses or NonCSECourses tab** (the course's `core_area`
applies whenever the course was taken — add the course there if it is missing),
so no row is needed here for core knowledge; a row here is only for
pre-approving the §5.2 transfer of a prior Notre Dame graduate course
(`transferable`), which the handbook treats like any other prior-program transfer.

**Two rows for the same university + course** (say, a decided row pasted below an older blank
one): the **last** row wins — it replaces the earlier one — and the diagnostics warn so the older
row can be deleted (DGS decision 2026-09-06). The same course is the same code **and title**
(2026-11-07): two rows of one code with different titles are two courses, and both stand — so a
corrected row that also changes the title does not replace the old one; delete the old row. Blank verdict cells mean "not decided yet"; the
course stays in the students' review request until `transferable` and, for a core-sounding title,
`satisfies_core_area` (a core area or `none`) are filled in. A `dgs_approval` row is a decision
about the COURSE, not about the student, so it keeps the course in the review request — that is the
point of the value: the DGS wants to see each student's case for it.

**One-time setup:** create the tab, publish it to the web as
CSV (File → Share → Publish to web → ExternalCourses → CSV) and paste the URL
into `sheet-urls.json` as `external`. Until then the app runs without it.

### `Universities` tab (optional — each university's credit system, credit factor, grade tables and course numbers)
One row per university (DGS 2026-10-10: "I want to enter the credit system for
each university" — until then it was a `credit_system` cell on every
ExternalCourses row; sample: `universities.sample.csv`). The app matches a
student's course to its row by university name the same way ExternalCourses
does (case, punctuation, diacritics and spacing ignored, and heading words around
the name looked past, so one row serves both names of such a school).

| column | values | meaning |
|---|---|---|
| `university` | text | the name **exactly as in ExternalCourses** — the import's reading of the official transcript. Paste it; never retype, tidy or shorten it (DGS 2026-10-07) |
| `credit_system` | `quarter` / `trimester` / `semester` / blank | The system this university awards in. `quarter` / `trimester` convert whatever the student's own transcript prints by the Graduate School's factors — × 0.66 / × 0.88, the DGS Handbook's §3.14 pro-rata table, kept in the code (README § A5b) — so a course whose credits vary converts correctly every time. It applies to **every** course from the university: those ruled on in ExternalCourses and those not yet ruled on. Blank, a missing row, or a value the diagnostics reject: the course's credits count as printed and its line says “credits shown as your transcript prints them — the DGS converts …”. A course's own `nd_credits` (ExternalCourses) still wins |
| `credit_factor` | number or blank | **Since 2026-12-05** (DGS: "multiply 6 to the credit hours", for a university whose transcripts print a one-term course as 0.5). Every credit the university's transcript prints counts as this many Notre Dame credits: `6` makes a 0.5-credit course 3 credits and a 1.0 course 6. The DGS's own number — the Graduate School's are quarter and trimester, in `credit_system` — applied at the time of the audit to every course from the university, ruled on or not, so changing it reaches every record. Above 0 and at most 12 (`×6` is read as 6). With `quarter` or `trimester` in `credit_system` it is refused (fill in one of the two); beside `semester` or a blank it applies. A course's own `nd_credits` still wins. Blank or refused: as before (the course line says the credits count as printed) |
| `grade_scale` | text or blank | **Since 2026-12-05** (DGS: "use this table to convert from the mark to the letter grade"). The university's table from a printed mark to a letter, one letter and a range of marks per entry, separated by semicolons: `A 93-100; B 85-92; C 77-84; D 70-76; F below 70` (an invented example). Both ends of a range are included, and it may be written highest first or with a tilde as a key prints it (`A 100~93`); a letter for one mark alone is that mark (`D 70`); `below 70` means every mark under 70. Letters A+ to D- and F; the app has no A+, D+ or D-, so those read as A and D, as a printed one does. **Since 2026-12-07** (DGS: “3.0 is B, 2.0 is C”, for the word grades a university prints) an entry may also give the letter of a **word** the transcript prints as a course's result, the word in quotes — `B "Good"`, `B “Good”` — compared with case and spacing aside; a word with a digit in it is no word, and one word given two letters refuses the cell. **Since 2026-12-28** (DGS, for UW–Madison) a word may also be read as a result that is no letter: S, U, I, W or V, so `W "DR"` is a dropped course; a range of marks still gives letters only. A word that marks credit from another school or an exam is entered as TR, as Notre Dame's own transcript marks it: `TR "T"`. It is no grade, so a row with it is left out of the import and the page says how many were, as it does for rows under a transfer-credit heading. A grade halfway between two of the app's letters is entered as the lower one: 3.5 points as B+, 2.5 as C+ (`B+ "AB"; C+ "BC"`). When a transcript from the university is imported, each row whose mark falls in a range gets that letter, shown with its mark beside it ("A (95)"); a mark in no range, or a result the table does not name (a pass, a withdrawal), is left for the student to choose, as without a table. One raised sign right after a mark ("87*", as some transcripts mark a retaken exam) is ignored by the table and stays beside the mark (DGS 2026-12-20). Two ranges that share a mark, or an entry the app cannot read, make the whole cell refused (the diagnostics say why). The record keeps the letter and the mark; a letter that later differs from the table — typed by hand, or the table changed after the import — is not overwritten, and its course line says what the table reads |
| `graduate_grade_scale` | text or blank | **Since 2026-12-07** (DGS: "Treat XJTU's BS and MS differently. They should take different letter grades."). The table for a course taken as a **graduate** student (“Taken as: Grad student”), for a university whose graduate transcripts print another key than its undergraduate ones; `grade_scale` is then the table for a course taken as an undergraduate. Written as `grade_scale` is. Blank: every course reads by `grade_scale`, as before. When a transcript is imported, each row reads by the table of its “Taken as”, and its letter follows if the student changes “Taken as” in the preview; the course line reads a course by its level's table too. A range may reach up to the next one so that a mark with a decimal reads by the range below it — an invented `A 88-100; B 76-87.9; …` reads 87.5 as B — where whole-number ranges (`B 76-87`) leave 87.5 for the student, as `grade_scale` always does. A cell the app cannot read is refused as `grade_scale`'s is, and graduate courses then read by `grade_scale` |
| `course_numbers` | text or blank | **Since 2026-12-27** (DGS: from a 4+1's fifth year on, whether a course was graduate work has to be judged by its code or number, and every school numbers differently). Which of the university's course numbers are undergraduate, which it gives to both levels and which are graduate, separated by semicolons: `undergraduate 1-499; shared 500-699; graduate 700-999`. Used for one thing: “Taken as” on the one transcript of a student whose bachelor's and master's are both from there, for the courses after the first four years that the transcript itself does not mark UG or GR. A `shared` number, or one the cell does not name, is left for the student to choose; so is every such course while the cell is blank. A level may have several ranges (`graduate 500-999, 5000-9999`) or an open end (`700 and up`, `below 500`). A code that is all figures is written whole (`graduate 60000000-99999999`, where the first of eight says the level); a zero at its front counts for nothing. Where only the end of the number tells, write `undergraduate last two digits 1-79; graduate last two digits 80-99`; where letters in the code do, write them in quotes: `undergraduate "UA"; graduate "GA"`. `shared` is for numbers the university itself opens to undergraduates and graduate students alike, not for a graduate number an undergraduate may take with permission. Put the university's page the ranges come from in `notes`. A cell the app cannot read is reported and ignored |
| `notes` | text | for the record; not shown to students |

A university can be listed here before any of its courses is ruled on. Two rows
for one university: the **last** wins, and the diagnostics warn (the ExternalCourses
rule, 2026-09-06) — on the web pages too, since 2026-10-12 (DGS: the self-check's
diagnostics box and the course-rules page show it until the older row is deleted). A student's review request asks for this tab's row for each university
in the request whose system the sheet does not give yet: a paste-ready new row
(prefilled with `quarter` or `trimester` when their record carries one, and
saying whether the transcript read it or the student chose it), or — for a
university listed with a blank `credit_system` — completing that row. Since
2026-12-27 it asks for `course_numbers` too, when the student's bachelor's and
master's are both from there on one transcript and the cell is blank.

**Setup — DONE 2026-10-10:** the tab sits after ExternalCourses (sheet gid
714661529, a drop-down on `credit_system`); the whole document is published, so
its CSV link is the ExternalCourses link with that gid, in `sheet-urls.json` as
`universities`. It started with the 11 universities the ExternalCourses column
named — UC San Diego on quarters, the other ten on semesters.

## Validation the app must do on load
- unknown value in an enumerated column → row is skipped and reported ("Courses row 14, column
  `course_type`: 'lecture' is not one of regular|seminar|research|independent|project")
- duplicate `course_id` with the same `rules_effective_term` → the **last** row wins, as in
  ExternalCourses and Universities, with a warning both web pages show (the self-check's
  diagnostics box, the course-rules page) until the older row is deleted (DGS 2026-10-13; it used
  to keep the first, as an error)
- the same `course_id` and `rules_effective_term` in both `Courses` and `NonCSECourses` → the row in the
  course's own tab wins, wherever the other stands; a warning on both web pages while the two rows differ,
  in the sync's log only while they say the same (DGS 2026-12-26)
- a non-CSE course in `Courses`, or a CSE course in `NonCSECourses` → read all the same; the sync's log
  names the row and the tab it belongs in (DGS 2026-12-26)
- missing required parameter key → reported, and the requirement that needs it is shown as
  "cannot evaluate — rules sheet is missing `<key>`" rather than silently passing
- a `core_area` or `category_group` value not in the `Categories` tab → reported (`org` in ExternalCourses'
  `satisfies_core_area` is a label, above, and is not)
- **a Courses COLUMN that has been renamed or deleted → reported, naming the column and the headers
  that are there** (2026-09-18; every column the app reads since 2026-12-11, red-team RT-279 —
  `offered_now` and `offered_next` as a pair, so a tab with neither still loads quietly). Before that, renaming `counts_toward_phd` made every course read
  "Not yet decided" and renaming `active` brought every retired course back, both silently. Extra
  columns are still fine and the order still does not matter — only a missing expected name is
  reported.
- **an ExternalCourses column that has been renamed or deleted → an error naming it** (2026-12-11,
  red-team RT-075): `university`, `course_id`, `course_title`, `satisfies_core_area`, `nd_credits`,
  `transferable_PhD` and `transferable_MSCSE` (the old single `transferable` fills both) and the
  `is_cse override` checkbox. Before, deleting `transferable_PhD` turned every DGS ruling into "waiting
  for the DGS" with no word. The Universities tab requires `university` and `credit_system`; its
  `credit_factor`, `grade_scale`, `graduate_grade_scale` and `course_numbers` are optional.
- a column header the ExternalCourses or Universities tab does not read (a renamed `credit factor`,
  a misspelt `transferrable_PhD`) → a warning naming it. A column kept for people is fine.
- a `level` cell that is not the course number's first digit → an error naming both values; the
  number's digit is used (2026-12-11, red-team RT-076)
- an `active` cell other than `yes` / `no` (any case) → an error; the course reads as current until
  it is fixed (2026-12-11, red-team RT-278)
- `category_group` saying `ineligible` AND naming a group → reported (`ineligible` wins)
- a row marked `active = no` whose `offered_now` / `offered_next` says `yes` → reported
- two `core_area` or `category_group` codes sharing a NAME → reported (two identical headings and
  two identical filter choices otherwise)
- a `Categories` tab with no core areas, or no specialization groups, fails the load like an empty
  tab instead of rendering a page whose §4.4.1 section is silently empty (2026-09-18)
- an `ExternalCourses` row ruled `yes` or case by case (either program) whose course number looks
  undergraduate (a 4- or 5-digit number under 5000 / 50000, or a 3-digit number in the 100s, 300s or
  400s — the 200s are the University of California's graduate courses), or a row ruled `yes` whose
  title suggests independent study, research, a thesis or a seminar → a WARNING (2026-10-04, the
  DGS's own corrected mistakes). Only
  graduate courses transfer (Academic Code §4.6), and a transferred `yes` counts toward the
  regular-course credits. A guess from the number and title, so nothing is refused: for a student
  who has such a course — or an undergraduate-numbered course not in the tab yet — the same check is
  copied to the review request (for the DGS/ADGS) and the credit transfer request (for the Grad Admin) —
  `src/data/course-checks.ts`.
