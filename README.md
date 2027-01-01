# CSE Graduate Degree Simulation

A web page where Notre Dame CSE graduate students self-check, requirement by requirement, where
they stand against the Graduate Studies Handbook (§3 MSCSE, §4 Ph.D.), with the handbook section
cited on every line. It is a self-check, not an official audit.

- **Live app (simulation tool):** https://nd-cse-degree.github.io/
  (its address since December 2026, when the app moved from a DGS's personal GitHub account to its own
  organization; https://tjungnd.github.io/ND-CSE-Degree-Requirement-Progress-Simulation/ is the old one
  and hands over a student's record — see the handoff checklist, step 2)
- **Short links to give students:** https://nd-cse.github.io/degree-check (the app) and
  https://nd-cse.github.io/courses (the course rules). They belong to the department's organization,
  **nd-cse**, and only send the browser on to the addresses above and below (MAINTENANCE.md, Repo
  peculiarities)
- **Public course-rules list:** https://nd-cse-degree.github.io/courses.html
  — which courses count toward each degree, their core area and specialization category, when
  they are typically offered, and whether the DGS has confirmed the row. Generated live from the
  same sheet; safe to link from cse.nd.edu and to send to students, and embeddable in an ND
  WordPress page with `?embed=1` (see below). **It asks “Ph.D. or MSCSE?” first** (December 2026) and
  then shows that degree's rules only. A link can answer for the student: `…/courses.html?view=phd` or
  `…/courses.html?view=mscse`. `…/courses.html?view=all` shows both degrees side by side. Since December 2026 it is the first of three pages, with a
  tab for each: **ND CSE courses** (this address),
  **ND non-CSE courses** (https://nd-cse-degree.github.io/courses-non-cse.html, the NonCSECourses tab: Notre
  Dame courses whose number does not start with CSE) and **Non-ND courses**
  (https://nd-cse-degree.github.io/courses-non-nd.html, the ExternalCourses tab by university). A row you add
  to the sheet appears on its page by itself — but not an ExternalCourses row with none of its three answers
  filled, nor one of Notre Dame itself. The ExternalCourses `notes` and `decided_on` are never shown.
- **Rules sheet (the DGS edits this):** Google Sheet **CSE-Degree-Checking-Rules** (renamed from CSE-Degree-Audit-Rules on 2026-09-05) —
  https://docs.google.com/spreadsheets/d/1C8zYQvLN3gsOpjQHR1RMKdekB1VC_nv9rwSJ_RQCxVA/edit
  — in the **CSE Department Adminstration: Graduate Programs** shared drive (moved there on
  2026-09-21; the drive owns it, so it stays behind when a DGS hands over)
- **Code:** this repository, https://github.com/nd-cse-degree/nd-cse-degree.github.io

The app was built so that a Director of Graduate Studies (DGS) can run it **without being a
programmer**. Everything that changes from year to year — which courses count, their
core/specialization tags, every numeric threshold — lives in the Google Sheet. The code encodes
only the handbook's *structure* and changes only when the handbook does.

**What the page checks, and what it only dates (DGS 2026-12-19).** The page checks the
course-relevant requirements: the credits and their allowances, transfer credit, the qualifier's
course components (core knowledge, specialization, nine Notre Dame credits), the GPA, the
residency, the advisor, the MSCSE along the way and the master's candidacy application. The steps
after the coursework are **dates it shows and does not check** — one group at the end of the
results, "Dates to keep in mind": the research component of the qualifier, the Oral Candidacy
Exam, admission to doctoral candidacy and the eight-year limit (which names the defense and the
dissertation's submission) on the Ph.D. tab; the five-year limit (which names the thesis or the
project report) on the MSCSE tab. A date line has a title, when it is due and its policies — no
status, no "Overdue", no Next step, no review item — and the student enters no date for it. The
one exception is the date the Oral Candidacy Exam was passed, kept under Milestones as a plain
fact because the MSCSE along the way and the semester of graduation start from it.

```
Google Sheet (you edit)  ──publish-to-web CSV──►  static web page (student's browser)
         │                                                ▲
         └── 6-hourly GitHub Action ─► data/snapshot.json ┘  (fallback if the fetch fails; also dates the rules)
```

## Which instructions do you need?

| You want to… | Read | Needs |
|---|---|---|
| Change which courses count, their tags, or a number the **department** sets (the CSE handbook's) | **[Track A](#track-a--updating-the-rules-no-programming)** | Edit access to the Google Sheet. Nothing else — no GitHub, no code. |
| Change what the app *does* (a new requirement, new handbook structure, UI, transcript parsing, a re-published sheet) — or a number set **above the department**, by the Graduate School ([list](#a5b-numbers-the-sheet-does-not-hold)) | **[Track B](#track-b--changing-the-app-with-claude-code-or-codex)** | Access to this repository, Node.js, and an AI coding agent (Claude Code or Codex). |

To compare a student's request email with the transcripts attached to it, open the
[request check](#check-a-request-email--for-whoever-receives-one-dgs-2026-12-29); it needs no access to anything.

Both tracks share the [yearly routine](#the-yearly-routine-both-tracks), [embedding the pages
in a WordPress page](#embedding-these-pages-in-a-wordpress-page), [where things
live](#where-things-live), the [handoff checklist](#handoff-checklist) and the three properties
below.

## Three properties to never break

1. **No student data ever leaves the student's browser.** No server, no accounts; even uploaded
   transcript PDFs are parsed on the student's own computer. This is the FERPA story, and the page
   promises it to students.
2. **Policy lives in the sheet, structure lives in code.** Never hard-code a course number or a
   threshold the department sets. The sheet holds **only what the department controls**: which
   courses count, their tags, and the CSE handbook's numbers. A number set above the department —
   by the Graduate School's Academic Code or its DGS Handbook — is not the DGS's to tune, so it
   lives in the code beside the sentence it comes from, and changing it is a Track B change
   ([A5b](#a5b-numbers-the-sheet-does-not-hold) lists them).
3. **The app never guesses.** Anything the sheet does not settle shows "needs DGS review"; a
   missing number shows "cannot evaluate", never a silent pass.

---

## Track A — Updating the rules (no programming)

Everything in this track happens in the Google Sheet. Students see your edits on their next page
load, about five minutes after you make them. Nothing needs to be deployed.

### A0. One-time: get edit access to the sheet

1. Ask the previous DGS to open the sheet, click **Share**, and either add you as an **Editor** or
   (better) **transfer ownership** to you or move the sheet into a departmental **Shared Drive** so
   it never depends on one person's account. The app's links are tied to the sheet itself, not to
   its owner, so they should survive either change — verify with A7 afterwards.
2. Open the sheet and read its **README** tab once. It explains every column and the color coding
   (light-yellow cells are yours to decide; grey columns are informational copies from Banner).
3. The app reads six tabs — **Courses** (CSE courses), **NonCSECourses** (Notre Dame courses of other departments, since 2026-12-26), **Parameters**, **Categories**, **ExternalCourses**, **Universities** (each other university's credit system, one row per university, since 2026-10-10) — and ignores the rest.
   **Changelog** is for humans: log every edit there.

### A1. Know the columns you will touch (Courses and NonCSECourses tabs)

**Two tabs hold Notre Dame's courses, with the same columns** (DGS 2026-12-26): **Courses** has the
CSE courses, **NonCSECourses** those of every other department (MATH, ACMS, EE, …). The course
number decides which tab a row belongs in. A row in the other tab still counts, and the sheet
sync's log says where it belongs. Everything below holds for both tabs.

One row per course. Choose values from the dropdowns; anything outside the allowed set makes the
app skip that row and report it.

| Column | Allowed values | What it means |
|---|---|---|
| `course_id` | e.g. `CSE 60641` | Department code, one space, five digits. The key. |
| `course_type` | `regular` / `seminar` / `research` / `independent` / `project` | Only `regular` counts toward the 24 regular-course credits (§3.2, §4.2). Watch for research or thesis courses mistyped `regular`. |
| `counts_toward_mscse`, `counts_toward_phd` | `yes` / `no` / `dgs_approval` / `adgs_approval` | `dgs_approval` / `adgs_approval` count provisionally and tell the student to get the advisor's sign-off and the DGS's or the ADGS's — the cell names who, not the program (today MSCSE approvals are the ADGS's). **Blank** makes the app say "needs DGS review". |
| `core_area` | `os` / `algorithms` / `architecture` / blank | Which §4.4.1 core-knowledge area the course satisfies. |
| `category_group` | one or more of `alg` / `hcc` / `arch` / `dsai` / `sys`, or `ineligible` / blank | Which §4.4.2 specialization group(s) it belongs to; with several, the student picks one. A course in every group names all five (Research Methods) — the old `any` was retired on 2026-09-18. `ineligible` = can never satisfy the category requirement — all 40000-level courses are marked this way. |
| `active` | `yes` / `no` | `no` hides a retired course from the student's picker but keeps it recognized for students who took it. |
| `rules_effective_term` | e.g. `Fall 2026` | First term this row applies. See A3. |
| `dgs_reviewed` | `yes` / `no` | `yes` shows the row as **Confirmed** on the public course-rules page; anything else shows **Pending**. The audit engine ignores it — an unreviewed `yes` in `counts_toward_*` still counts. |
| `decided_on` | when, by whom | Filled in by the sheet's own script whenever anything in the row is written: the date, the time and the address of who wrote it, `12/28/2026 11:05:12 by netid@nd.edu`; leave it alone. The app never reads it and no page shows it, but like every cell of this sheet it can be read by anyone who has the published link (A8). |

`offered_now` and `offered_next` (`yes` / `no` / blank) say whether a course is on the schedule
this semester and next; the course-rules page turns them into two cards at the top of the page.
**The schedule's semester comes from the sheet** (DGS, 2026-11-08): it is the fall or spring that
most rows marked `offered_now` = yes have in `last_offered` (the last term the course was actually
offered; DGS, 2026-09-18), counted over both tabs, and the next-semester card is the one after it.
So the date of one course never moves the schedule (DGS, 2026-12-26). The course-rules pages name
that semester beside their title (“Current semester: Spring 2027”) and show each course's rule for it
(A3). The self-check names the same one, and counts what is due and what is in progress from it (DGS,
2026-12-26). `offered_next` = yes lists a
course on the next card whatever its own `last_offered` (a course not running now is still listed for
next semester); `offered_now` = yes lists it on the current card only when its `last_offered` names
that semester, since a course running now was last offered now.

**To roll the schedule over**, once the semester's examinations are over, do three things in one
sitting, in both tabs:

1. On each course running in the new semester, put that semester in `last_offered` and `yes` in
   `offered_now`.
2. Blank `offered_now` on the courses that are not running.
3. Mark `offered_next` again on every course, for the semester after the new one.

The page moves to the new semester once most of the marked rows are dated it, and from then on it
reads every `offered_next` as the semester after. Until then, a course already dated the new semester
is off the current card. Anything the page leaves out is counted, with the reason, in a "not shown"
line under the cards. If you roll it over while a semester still runs (before December 20 for a
spring, before August 15 for a fall), the course-rules pages say “Coming semester: …” and the
self-check stays in the current one. If you forget, both go by the calendar from January 1 or
August 15.

A course with two rows (A3) has these three columns on each, and each card reads the course's row
in effect in **its own** semester (DGS, 2026-12-11): the Spring 2027 card reads the row that starts
in Spring 2027, whatever the Fall 2026 row says. So mark `offered_now`, `offered_next` and
`last_offered` the same on all of a course's rows; both web pages warn, naming the rows, while they
differ, and a `yes` on the row a card does not read is counted in the "not shown" line.

The other columns (`title`, `credits_default`, `typically_offered`) are informational — `level`,
`credit_min` / `credit_max` and `last_offered` are not. A 0 / 0 credit range marks the zero-credit
Independent Summer Research, which then counts toward nothing without a warning. `level` must be the first digit of the course
number: it decides, among other things, the six-credit allowance below the 60000 level (§3.2, §4.2),
so the app checks it against the number, reports a cell that disagrees and uses the number's digit
(2026-12-11). `last_offered` dates the schedule, as above. `credits_default` is what the app
pre-fills; leave it blank for variable-credit courses. Full schema: `data/README.md`.

### A2. Add a new course

1. Confirm the exact number and title in Banner / class search.
2. In the **Courses** tab — **NonCSECourses** for a course of another department — right-click the
   row number of a similar course → **Insert 1 row below**,
   then copy the similar row into it (or simply add a row at the bottom — order does not matter).
3. Fill in: `course_id` in the exact `CSE 60641` format; `title`; `level` (first digit of the
   number); `credit_min` / `credit_max` / `credits_default` (3 / 3 / 3 for a normal course);
   `course_type`; `counts_toward_mscse` and `counts_toward_phd`; `core_area` and `category_group`
   if it qualifies, otherwise blank (`ineligible` for any 40000-level course); `active` = `yes`;
   `rules_effective_term` = the term this row starts to apply (for example `Fall 2026`). A course
   with a single row is judged by that row in every term, earlier ones included; to count a course
   only from some term, add an older row that says `no` (A3);
   `dgs_reviewed` = `yes`. (`decided_on` fills itself in; the § goes in the Changelog entry, A6.)
4. Log it (A6) and verify (A7).

### A3. Change how an existing course counts

Rules change from a term onward, and students who took the course earlier keep the old rule. So:

1. **Do not edit the old row.** Copy it and paste the copy directly below.
2. In the copy, **first** set `rules_effective_term` to the first term the new rule applies, written
   `Fall 2027` or `FA27` (`Spring 2028` or `SP28`, `Summer 2028`); only then change the policy
   columns. The app cannot read `Fall 27`, `Spring2027` or `2027 Fall`, and a copy whose term it
   cannot read, or whose cell is blank, counts as undated: it then applies to courses taken
   **before** the old row's term, the opposite of what you meant, and only the sheet sync's log
   warns about it (A7). Until the copy has its own term, the app sees two rows for the
   same course and term, uses the copy (the last row wins) for every student, and both web pages
   show a warning naming the two rows — so do not delete either row because of that warning while
   you are still editing the copy.
3. The app picks, for each course a student took, the newest row whose `rules_effective_term` is not
   after the term the student took it. If every row is later than the student's term, the oldest
   row applies. The public course-rules pages show one row per course: the one for the semester they
   call current (A2). So a rule that ends with the fall leaves those pages when you roll the
   schedule over to the spring, not on 1 January, and students who took the course in the fall keep
   it (DGS, 2026-12-26).
4. From then on, mark the schedule columns (`offered_now`, `offered_next`, `last_offered`) on both
   rows alike: each schedule card reads the row in effect in its own semester (A2).

Exception: a plain mistake (a typo, a tag that was never right) is fixed in place — the wrong
value was never policy.

### A4. Retire a course

Set `active` to `no`. Never delete rows — students who took the course years ago must still be
recognized.

### A5. Change a number from the handbook

1. Open the **Parameters** tab and find the key (for example `phd_regular_credits_min`).
2. Change `value`; update `handbook_section` to the § that states the new number.
3. Keep the key names exactly as they are — the app reads them by name. A missing or blank key
   makes its requirement show "cannot evaluate", never a silent pass.
   So does a value the rule cannot have (since 2026-12-11): one below 0, one written other than
   as plain digits (`1e9`, `-1`), a fraction in a row that counts whole semesters, months, years,
   courses or groups, or one past the most such a row could be — 200 credits, 20 semesters,
   120 months, 15 years, 50 courses or groups, a GPA of 4. The self-check's diagnostics and
   `npm run sync-sheet` name the key. A **0** is followed: in a `_max` row it means none; in a
   minimum, a time limit, a transfer window or a deadline the diagnostics also warn by name.
4. **Caution:** a Parameters change applies to **every student immediately**; there is no
   per-cohort grandfathering. If a new number must apply only to new students, that is a code
   change — Track B.
5. The Parameters tab holds the **department's** numbers only. If the number you want to change
   is not there, it is probably the Graduate School's — see A5b.
6. The result cards' titles follow the value ("At least 24 credits of regular courses …" becomes
   "At least 27 …"), since 2026-10-12. The handbook sentence quoted under each card's Relevant
   Policies does not: it is the handbook's own words, and changes when the handbook PDF does.

### A5b. Numbers the sheet does not hold

The sheet governs only what can be controlled and adjusted **at the department level**. Numbers
set at a higher level — the Graduate School's Academic Code and its DGS Handbook — are kept in
the code, each beside the sentence it comes from, and are deliberately **not** Parameters rows:
a DGS cannot change them, and a sheet row would suggest otherwise (DGS rulings 2026-09-27 and
2026-10-04). To change one — when the Graduate School revises its rules — use
**[Track B — Changing the app with Claude Code or Codex](#track-b--changing-the-app-with-claude-code-or-codex)**.

| Number | Where it comes from | Where it lives in the code |
|---|---|---|
| Admission to doctoral candidacy by the end of the **8th** semester — the date of the "Admission to doctoral candidacy" date line (shown, not checked, since 2026-12-19) | DGS Handbook §3.22.3; Academic Code §5.7.3 | `ADMISSION_DEADLINE_SEMESTER`, `src/engine/requirements/phd.ts` |
| **Four** consecutive full-time semesters before admission to candidacy — a sentence among that line's Relevant Policies since 2026-12-19; nothing counts them there (the residency card counts §4.3's own four from the sheet) | DGS Handbook §3.22.3 | `admissionPolicyNotes`, `src/engine/requirements/phd.ts` |
| At most **15** credits of graduate courses in a fall or spring, **10** in a summer | Academic Code §3.8; DGS Handbook §3.9 | `SEMESTER_GRADUATE_CREDITS_MAX`, `SUMMER_CREDITS_MAX`, `src/engine/allocate.ts` |
| At least **3** graduate-level credits in a full-time semester | Academic Code §4.1 | `GRADUATE_LEVEL_CREDITS_MIN`, `src/engine/requirements/residency.ts` |
| At most **12** credits earned in non-degree status | Academic Code §2.3 | `NON_DEGREE_CREDITS_MAX`, `src/engine/allocate.ts` |
| At most **9** credits shared with another degree the student is enrolled in at the same time | Academic Code §2.2; DGS Handbook §2.9 | `DUAL_DEGREE_SHARED_CREDITS_MAX`, `src/engine/allocate.ts` |
| An Incomplete becomes an F **30 + 14** days after grades are due | Academic Code §4.4 | `INCOMPLETE_GRACE_DAYS`, `src/engine/allocate.ts` |
| A grade of **C** or better for credit | Academic Code §4.3 | `passesCreditFloor`, `src/engine/grades.ts` |
| At most **6** credits shared with a bachelor's degree — §3.5's allowance, and the Ph.D.'s six counted toward two degrees (the `ms_bs_double_count_credits_max` row until 2026-10-07; a sheet that still has it is told it can be deleted) | Academic Code §4.6 | `BS_SHARED_CREDITS_MAX`, `src/engine/allocate.ts` |
| Quarter credit hours × **0.66**, trimester credit hours × **0.88** (§5.2's pro-rata conversion) | DGS Handbook §3.14 | `QUARTER_CREDIT_FACTOR`, `TRIMESTER_CREDIT_FACTOR`, `src/data/external.ts` |
| One more year and a 9th semester for students enrolled in **Spring 2020** or earlier | Academic Code Appendix A | `COVID_COHORT_LAST_ENTRY`, `src/engine/requirements/context.ts` |
| Credit from before an interruption of **five years** or more is forfeited — counted from the end of the last Notre Dame term to the start of the readmission term (2026-10-05) | Academic Code §5.5 | `ACADEMIC_CODE_FORFEIT_YEARS`, `src/engine/allocate.ts` (readmission) |
| Probation: a cumulative GPA below **3.0** in any two semesters, or a **U** in research in two consecutive semesters; dismissal grounds: a semester GPA below **2.5**, below **3.0** in two consecutive semesters, or **three** consecutive U grades in research | Academic Code §5.7.3, §5.8 | `PROBATION_CUMULATIVE_GPA`, `DISMISSAL_TERM_GPA`, `DISMISSAL_TWO_TERMS_GPA`, `PROBATION_RESEARCH_U`, `DISMISSAL_RESEARCH_U`, `src/engine/audit.ts` |
| The master's examination by the end of the term after the coursework; after a fail, **one** retake by the end of the following semester — sentences among the MSCSE time-limit line's Relevant Policies since 2026-12-19; no defense date is entered or checked | Academic Code §6.1.5 | `msTimeLimitLine`, `src/engine/requirements/mscse.ts` |
| Dissertation completion status: up to **two semesters** after the eighth year (Academic Code), **one year**, renewable **once** (DGS Handbook) — an extension the student enters moves the time-limit line's date; it is noted beyond one year, and beyond two the note says to confirm it with the DGS (a review item until 2026-12-19) | Academic Code §6.2.6.1; DGS Handbook §3.19 | `extensionNotes`, `src/engine/requirements/context.ts` |
| **Seven** years for a master's student attending summer session only — stated as a fact on the MSCSE time-limit line of a record whose every Notre Dame term is a summer session; whether it applies is the ADGS's to confirm (a review item until 2026-12-19) | Academic Code §6.1.4; DGS Handbook §3.19, §3.21.1 | `SUMMER_ONLY_MS_TIME_LIMIT_YEARS`, `src/engine/requirements/mscse.ts` |
| Tuition scholarships through the **8th** year (doctoral) and the **5th** year (master's) — a note on the time-limit line | DGS Handbook §4.2.6 | `TUITION_SCHOLARSHIP_LAST_YEAR`, `src/engine/requirements/context.ts` |

(The two credit factors were Parameters rows from 2026-09-12 until the DGS moved them into the code
on 2026-10-04; both rows were deleted from the live sheet the same day, and a sheet that has a
`quarter_credit_factor` or `trimester_credit_factor` row again is told in the diagnostics that the row is
no longer read and can be deleted.)

The department's own numbers — the CSE handbook's credit totals, caps, deadlines, the qualifier,
the GPA minimum, the full-time credit floor — stay in the **Parameters** tab (A5). When a CSE
handbook number and a Graduate School number say the same thing **and the code holds the
Graduate School's** (the four semesters of §4.3's residency, the eighth semester of §4.5's exam),
the sheet row is the department's and the code constant is the Graduate School's: changing the
sheet changes only the department's rule.

Some rows are different: they carry the Graduate School's limit **themselves**, with no constant
in the code behind them — `ms_time_limit_years` (5 years, Academic Code §6.1.4),
`ms_total_credits_min` (30, §6.1.1), `gpa_min` (3.0, §4.5), `fulltime_credits_min` (9, §3.3),
`summer_fulltime_credits_min` (6, DGS Handbook §10.3.2 — a sheet row by the DGS's choice,
2026-10-04), `phd_time_limit_years` (8, §6.2.6); and since 2026-10-11 the transfer caps
`transfer_unfinished_ms_credits_max` (6), `ms_transfer_completed_ms_credits_max` (9) and
`phd_transfer_completed_ms_credits_max` (24), the windows `ms_transfer_window_years` and
`phd_transfer_window_years` (5) and `transfer_min_grade` (B), all §4.6, and the allowances below
60000, `ms_4xxxx_credits_max` and `phd_4xxxx_cse_credits_max` (6, §4.1). The Academic Code calls its
figures "minimum standards": a program may set higher ones, never lower. So these rows may be
**tightened, never loosened**: a stricter value is followed; a looser one is warned about in the
sheet sync's log (A7) and the app uses the Graduate School's value instead (2026-10-07, 2026-10-11).
`phd_total_credits_min` (60) is warned about below sixty, and the app holds 60 for a student
without an earlier master's — §6.2.1 allows "30 credit hours beyond a previously awarded master's
degree", so a lower row stands for one with it.

### A6. Log the change and date it

Add a row to the **Changelog** tab: date, your name, what changed, why (handbook §, faculty
decision, correction). The next DGS will thank you. Both pages date the rules automatically, so
nothing else is needed: a GitHub Action checks the published sheet every six hours, and when its
content has changed it records the date, saves the new copy in the repository, and redeploys —
within a few hours of your edit the pages say "The course rules here were last updated on <date
of your edit>, and are up-to-date as of <the day the student opened the page>" (until then the
first half says "were updated after <previous date>"). Only if the rules should carry a different
date than the last edit (a change decided today that takes effect next term, say) add a
**Parameters** row `rules_effective_date` with that date (`2026-09-01` format); the first half
then reads "are effective as of <date>" instead — and keeps doing so until you remove the row.

### A6b. A student asks about a course from another university

Students import prior coursework (Previous Undergraduate — Ph.D. tab only — / Master's / Ph.D. transcripts) and the app
checks them against the **ExternalCourses** tab. While a transcript their answers call for is
missing, a list of the missing ones stands where the results would; “Continue without them for now”
shows the results, which then name what is not in them (DGS 2026-12-27). When a student emails you a
review request (the app writes ONE request covering their Notre Dame and
external courses together), the email names the student (a line they fill in
with their name, netID and NDID), their Notre Dame programs and entry terms in
the subject, their prior-graduate-study choice (§5.2 caps), notes that their
transcript PDFs are attached, and opens with **Action requested**
in two parts (since 2026-09-28): **A** — rows to enter or complete in the
sheet, which need no reply because the page reads the sheet on its next visit.
It is one line (DGS 2026-12-28): the courses, and what is open on each, are in
the tables below the divider. **B** — decisions for that student
(`dgs_approval` courses, §5.2 recommendations), which do need a reply, as
numbered questions. Everything
below its "(DO NOT MODIFY ANYTHING BELOW THIS LINE)" divider is
machine-readable — one tab-separated table per sheet tab, plus course details
grouped per transcript. Paste the ExternalCourses table straight into that tab
at a new row's `university` cell — and leave that name exactly as pasted: it is
what the import read from the official transcript, and the next student's
transcript from that school must match it, so it is never retyped or tidied
(DGS 2026-10-07; a transcript that prints only the school's name, without such
words as "Official Transcript", finds the same rows) — then fill in your
rulings: which core area each satisfies (`satisfies_core_area`, if any), whether
its credits can transfer (`transferable` — `yes` for a course any student may transfer, `no` for one that
never transfers, `dgs_approval` for one you want to decide student by student,
which keeps it in their review request as an open decision; you and the
advisor settle whether it serves their research, and the page does not ask
them to argue it), and — only where one fixed number is right every time — the
ND-equivalent `nd_credits` (§5.2 pro-rata). A university on quarters or
trimesters is set ONCE in the **Universities** tab (since 2026-10-10): one row,
the name exactly as in ExternalCourses, `credit_system` = `quarter`,
`trimester` or `semester`; every course from it then converts from what the
student's transcript prints. When the request includes a university the sheet
gives no system for, its Universities part asks for it: a paste-ready row
(prefilled when the student's record carries quarter or trimester hours), or,
if the university is listed with a blank system, a line to complete that row. When the
student's bachelor's and master's are both from there, on one transcript, it also
asks which of its course numbers are graduate ones (`course_numbers`). The student's page
updates within minutes; anything without a row honestly shows "not yet reviewed
by the DGS". Bachelor's-level courses can satisfy core knowledge (§4.4.1) but
never transfer credit (§5.2). Schema and one-time setup: `data/README.md`.

### A6c. A student asks about a Notre Dame course the sheet hasn't decided

Notre Dame courses that are in neither the **Courses** nor the **NonCSECourses** tab, are
marked `dgs_approval`, or have blank verdicts show "needs DGS review", and the
"Ask the DGS to review" card writes ONE review request for the student —
covering their Notre Dame and external courses together — which they must
email to you (since 2026-09-06 the review goes to you alone: you decide eligibility; what has
been decided is then processed by the Grad Admin through the separate requests the page also
writes — since 2026-12-19 one button and one email per request in the "Ask the Grad Admin" card:
a credit transfer, the recording of the qualifier's completion, and the master's degree; the
doctoral candidacy application, the defense and the dissertation are not processed through the
page). Each of the three is one sentence of what is asked — the credit transfer's says how many
credits — with its evidence below the line, and no list of actions (DGS 2026-12-28).
Every one of these emails asks the student to attach ALL their transcripts, each time.
For courses that are not
in the sheet at all, the email contains paste-ready rows (`course_id`,
`title`), one table per tab — paste each into the tab its heading names (**Courses** for CSE
courses, **NonCSECourses** for the others) at a new row's `course_id`
cell, fill in the remaining columns, and the student's page updates within
minutes. For `dgs_approval` courses your decision is by email; the student
then ticks the matching box under "Approvals you already have".

### A6d. A student says the page showed something wrong

Every result names what it was checked with — the last line of both pages' footers, of the
results page that **Print** downloads (since 2026-11-22; a browser printout's header carries it
too) and of every email the page writes (since 2026-10-11):

> Checked with: course rules 3f9a2c1b (read live, last updated on October 9, 2026) · CSE Graduate
> Studies Handbook (Updated September 2026) · app version fe64bda of October 11, 2026.

`3f9a2c1b` names the exact content of the rules sheet the student's page read; `fe64bda` names
the code. Students can also report from the page itself: every result card's “Relevant Policies”
ends with “Does this look wrong? Tell the DGS”, and each transcript preview with “Did the reader
get this transcript wrong?” — both open the student's email app addressed to you, with that line
filled in. Record each report in `docs/ACCURACY-LOG.md` (no names). Ask the student for their saved file ("Save to a file" — it holds the same line, the
date it was checked and how every row read; the file is named for the day it was saved —
`cse-degree-audit-phd-2026-10-12.json` — so ask for the one from the day the report was made). With a
working copy of the repository (Track B1), re-run it:

```
npm run reproduce -- ~/Downloads/cse-degree-audit-phd-2026-10-12.json
```

It finds the saved copy of the sheet with that fingerprint, re-runs the check on the date the
student saved, prints every row and lists any row that now reads differently. A row that differs
was changed by an edit to the code since then (the output says how to re-run with the student's
exact version — except for a file saved before 2026-12-04, or from 2026-12-17 to 2026-12-19: the history was rewritten on 2026-12-04 and 2026-12-19,
so its version may name no commit here, and the output then lists that day's commits instead); a row that reads the same but is wrong is a bug to fix — add the case as a
scenario (Track B). The file is the student's record: keep it on your own Mac, never in the
repository.

### A7. Verify in the app (five minutes later)

1. Wait about five minutes for Google to republish, then open the live app and reload it.
2. Check the sheet's own messages; each names its row and column in plain English, and your rows
   should not appear (if one does, the message says why — usually a value outside the dropdown set).
   - **Errors** show on the page: a box **"Rules-sheet diagnostics (N errors, M warnings)"** at the
     bottom of the input column, listing every problem while the sheet has an error.
   - **Warnings** mostly do not. Only a row or a university listed twice, or a mistyped
     `last_offered`, shows on its own (**"Rules-sheet warning — for the DGS"**). Every other warning
     is in the sheet sync's log: repo → Actions → sync-sheet → the latest run → the step
     "Run npm run sync-sheet" (Run workflow starts one now), or the output of `npm run sync-sheet`.
     An unreadable `rules_effective_term` is one of these log-only warnings, and it changes
     verdicts (A3, red-team RT-236).
3. Type the course you added into the course table (it autocompletes
   when `active` = `yes`), and read the report as a student would. Open `courses.html?view=all` too — the
   public course-rules list should show your row with the right core area, category, and
   Confirmed/Pending mark (a course of another department or university: under that page's other two tabs).
4. If the page cannot load the rules, a card explains why and suggests reloading; a visitor can
   also choose to continue with the app's saved copy (a banner then says so). If the card says
   the spreadsheet is not published, check in the sheet that **File → Share → Publish to web**
   is still on for the six tabs (Courses, NonCSECourses, Parameters, Categories, ExternalCourses,
   Universities).
   If the sheet was replaced by a new file, see A9.

Nothing you enter in the app is stored anywhere but that browser.

### A8. Things never to do in the sheet

- Do not rename tabs, column headers, or Parameters keys; do not delete rows; do not unpublish.
- Do not type a value that is not in the dropdown.
- Do not put anything about individual students in the sheet — it is public by design.
- Do not "fix" the app by making a second sheet; the app knows only this one.

### A9. If the sheet is ever re-created, replaced, or its publishing is reset

The published-CSV links change, and the links in `data/sheet-urls.json` in this repository
must be updated — the published-CSV ones the app reads and `sheet_edit_url`, the spreadsheet's
own link, shown in the self-check's footer as "accessible by faculty only" (so keep the new sheet
shared with faculty) — that is a ten-minute Track B job (recipe in B4). Until then the app tells
visitors the sheet has a problem and offers its last saved copy; it recovers by itself once the
links are fixed.

---

## Track B — Changing the app with Claude Code or Codex

This track is for a DGS who wants to change what the app *does*: a new or changed requirement
after a handbook revision, new UI text, a transcript-format change, a re-published sheet, or a bug
a student found. You do not need to write code yourself: an AI coding agent does the coding, the
repository teaches it this project's rules, and the test suite plus GitHub Actions keep it honest.
Your job is to describe the change, answer policy questions, review, and approve.

Two agents are supported and the workflow is identical: **Claude Code** (Anthropic) reads
`CLAUDE.md` automatically; **Codex** (OpenAI, part of ChatGPT) reads `AGENTS.md`, which points to
the same instructions.

### B0. What you need

1. **A GitHub account that owns the organization.** Ask the previous DGS to make you an **owner** of
   the GitHub organization **nd-cse-degree** (https://github.com/orgs/nd-cse-degree/people →
   *Invite member* → *Owner*; handoff checklist, step 2). Never have the repository transferred to
   your own account: the live address would change, and every student's saved record would stay behind.
2. **A computer with Git and Node.js 24 or newer.** Install Node.js from https://nodejs.org (the
   LTS installer includes `npm`); `git` comes with Xcode command-line tools on macOS or from
   https://git-scm.com. Check with `node --version` and `git --version` in a terminal.
3. **An AI coding agent account**, one of:
   - **Claude Code** — a paid Claude plan or Anthropic API key. Install:
     `npm install -g @anthropic-ai/claude-code` (docs: https://docs.claude.com/en/docs/claude-code).
   - **Codex** — a ChatGPT plan that includes Codex, or an OpenAI API key. Install the CLI:
     `npm install -g @openai/codex` (docs: https://developers.openai.com/codex).
   Both also run inside VS Code and as desktop apps; the prompts below are the same there.
4. About an hour the first time; fifteen minutes for a typical change afterwards.

### B1. One-time: get a working copy that runs

Open a terminal and run, one line at a time:

```bash
cd ~/Documents            # any folder that is NOT inside Google Drive / OneDrive / Dropbox sync
                          # and has no ":" (colon) anywhere in its path — both break the tooling
git clone https://github.com/nd-cse-degree/nd-cse-degree.github.io.git degree-check
cd degree-check
npm install               # installs the packages the app needs (about a minute)
npm test                  # expect: every test passes — the summary ends with "fail 0"
npm run dev               # local copy of the app at http://localhost:5173 — Ctrl+C to stop
```

If `npm test` fails on a fresh clone, the usual cause is an old Node.js (`node --version` must
be 24 or newer). If the dev server shows the "rules last synced" banner, your network blocked the
Google fetch; that is fine for development.

### B2. Start your agent inside the repository folder

**Claude Code**

```bash
cd degree-check
claude                    # first run: log in with your Claude account in the browser window it opens
```

Claude Code reads `CLAUDE.md` on its own. Press **Shift+Tab** twice to enter *plan mode*, which
makes it propose a plan before touching files — use it for every non-trivial change.

**Codex**

```bash
cd degree-check
codex                     # first run: choose "Sign in with ChatGPT"
```

Codex reads `AGENTS.md` on its own. Start every session with:
*"Read AGENTS.md and every file it points to before doing anything, then tell me you are ready."*
Approve the commands it proposes (`npm test`, `npm run build`, …) when it asks.

### B3. The change loop — one change at a time

1. **Start from the latest code:** in the terminal, `git pull`.
2. **Describe the change in plain English, cite the handbook, and ask for a plan first.** For
   example:

   > The July 2027 handbook changed §4.4.2: students now need four category courses instead of
   > three, and "Human Centered Computing" was renamed "Human-Computer Interaction". Plan the
   > change before writing any code. Tell me which parts are sheet edits (Parameters/Categories)
   > and which are code, list every policy question you cannot decide from the handbook, and do
   > not resolve those yourself.

3. **Read the plan and answer its questions.** The agent must ask about anything the handbook
   leaves ambiguous rather than guess. Your answers *are* the policy: tell it to record each one
   in `docs/DECISIONS.md` (date, question, decision, who). Read `docs/DECISIONS.md` yourself before
   overruling an earlier interpretation — that file is the memory of every judgment call made.
4. **Let it implement.** The repository's rules (in `CLAUDE.md`) require it to: quote the handbook
   sentence and § above every requirement it touches; add or update a scenario in
   `tests/scenarios/` for the case; keep `npm test` and `npm run build` green; run `npm run e2e`
   and look at the screenshots in `.e2e-out/` for anything visible. If it skips one of these, ask
   for it.
5. **Check it yourself.** Run `npm run dev`, open http://localhost:5173, enter a record (type a
   few courses, or **Load a file** you saved earlier) and read the report as a student would; exercise the case you changed. A wrong verdict is far
   easier to spot in the rendered report than in code.
6. **Commit and push.** Either tell the agent *"commit with a message that explains why, then
   push"*, or do it yourself:

   ```bash
   git add -A
   git commit -m "§4.4.2: four category courses required from Fall 2027 (DGS decision 2027-08-01)"
   git push
   ```

7. **Watch it go live.** On GitHub, open the **Actions** tab: `deploy` should turn green within a
   few minutes (it runs the tests before it publishes), and the live page updates automatically. Reload the live app and
   repeat step 5 there.
8. **Tell the sheet side of the story.** If the change added a Parameters key or a Categories
   row, paste it into the sheet now (the agent tells you the exact row); until you do, the new
   requirement honestly shows "cannot evaluate".

### B4. Prompts for the asks you will actually get

- **New handbook year.** Replace `policy-sources/CSE-Graduate-Handbook-live.pdf` with the new
  edition (git keeps the old one) and say so. Then run `npm run handbook-text` (it copies the new
  edition's text into the hover text of the "CSE §" chips — two generated files to commit,
  `src/ui/handbook-text.ts` and `public/handbook-text.json`; the tests fail until you do). Then: *"Diff §2.3, §3, §4 and §5.2 of
  policy-sources/CSE-Graduate-Handbook-live.pdf against the previous edition in git history
  (git show HEAD~1:policy-sources/CSE-Graduate-Handbook-live.pdf). List every rule that changed. Propose Parameters/Courses/Categories edits for
  the numbers and lists, and code changes only for changed structure."* Nothing in
  `src/ui/handbook.ts` changes for a new edition: the link is the DGS's permanent Google Drive
  file (upload the new PDF as a new version of that file) and the title names no edition
  (2026-09-30).
- **"Course X should count for Y."** That is a sheet edit (Track A), not code. Any agent that
  proposes to hard-code a course number is wrong; say so.
- **A student reports a wrong verdict.** *"Here is the student's situation: … The correct verdict
  per §… is …. Add a scenario JSON in tests/scenarios/ that reproduces it, then fix the engine
  until it passes. If this is a policy ambiguity rather than a bug, stop and ask me first."* Keep
  the scenario forever.
- **Add a checkable requirement.** *"Implement the new §… requirement: quote the sentence, add it
  to the requirement registry, wire its number through a Parameters key, add a scenario, and tell
  me the exact Parameters row to paste into the sheet."*
- **Transcript upload stopped recognizing courses.** Get one fresh unofficial transcript PDF from a
  volunteer student. *"The Registrar changed the transcript layout; here is a fresh sample.
  Update src/transcript/parse.ts and its tests so this file parses, without breaking the existing
  fixtures. Do not commit the sample."*
- **The sheet was re-published or replaced.** In the sheet, *File → Share → Publish to web →
  Link*, pick Courses, NonCSECourses, Parameters, Categories, ExternalCourses, Universities in turn as *Comma-separated values*, copy the six
  URLs. Then: *"Replace the six URLs in data/sheet-urls.json with these, run npm run
  sync-sheet, and confirm the diagnostics are clean."*
- **A number should apply only to new students.** *"Parameters have no rules_effective_term. Plan how
  to grandfather `<key>` by entry term, mirroring the Courses-row versioning, and tell me the
  sheet-schema change before implementing."* This one is nontrivial — expect a real discussion.
- **Wording on the page.** *"Change the footer text to … . UI change only; run npm run e2e and
  show me the screenshot."*

### B5. What you are checking for as the reviewer

- The three properties above still hold — no new network calls, no analytics, no data leaving the
  browser, no hard-coded course numbers or thresholds, no silent defaults.
- Every new interpretation is in `docs/DECISIONS.md`, and none of the existing rows were changed
  without your say-so.
- The agent did not change the **sheet schema** (column names, allowed values, key names) without
  asking. A schema change is a contract with the humans editing the sheet and must be made in the
  sheet, `data/README.md`, `MAINTENANCE.md`, the sample CSVs and the test fixtures together.
- `npm test` and `npm run build` pass; for anything visible, you looked at the `.e2e-out/`
  screenshots.

### B6. If a deploy goes wrong

Undo the last commit and push; GitHub Pages redeploys the previous version in a few minutes:

```bash
git revert HEAD
git push
```

Or tell the agent: *"Revert the last commit and push; then explain what went wrong."* The
`sync-sheet` Action never changes code, only `data/snapshot.json`.

### B7. Without an agent

Everything above also works by hand: the code is plain TypeScript with a comment quoting the
handbook above each rule, `npm test` runs the scenarios, and `MAINTENANCE.md` plus
`docs/CLAUDE-HANDOFF.md` explain every design decision. Any student developer or IT colleague can
follow them.

---

## The yearly routine (both tracks)

1. **New handbook.** Numbers → **Parameters** tab (Track A). New or retired courses → **Courses** and
   **NonCSECourses** tabs (Track A). Changed *structure* of a requirement → Track B, recipe "New handbook year".
   **New Academic Code or DGS Handbook** from the Graduate School → Track B: its numbers live in
   the code ([A5b](#a5b-numbers-the-sheet-does-not-hold)), not in the sheet.
2. **Let the app check your work** (A7): errors in the app's **Rules-sheet diagnostics** box,
   warnings in the sheet sync's log.
3. **Log it** on the sheet's Changelog tab.
4. Nothing else — the app picks the sheet up automatically.

## Embedding these pages in a WordPress page

Both pages can be dropped into a page on ND's WordPress (`sites.nd.edu`, and any other
`nd.edu` site) so the course rules appear *inside* a departmental page instead of as a link
away from it. Nothing is copied: the embedded page is the live page, still generated from the
rules sheet, so a Track A edit reaches it within five minutes like everywhere else.

Night mode (2026-10-04): both pages have an Auto · Light · Dark switch at the top, and Auto
follows the reader's device — inside a WordPress frame too since 2026-10-25, as the csedept
site's Notre Dame theme does. At night both pages, framed or not, use that theme's own colours
(navy page, white headings, gold links; 2026-10-25), so a frame reads as part of the host page.
If the theme's colours ever change, the values are one block in `src/style-base.css`
(`:root[data-theme="dark"]`), each named after the theme colour it copies. A reader who flipped the theme's own Light/Dark
toggle against their device's setting can match the frame with its switch; Firefox matches it
by itself.

**Never paste the app's HTML into a WordPress page.** It would freeze at the day you pasted it.

### E1. The one thing to know about ND's WordPress

A site Administrator on ND's multisite does **not** have the `unfiltered_html` permission, so
WordPress strips `<iframe>`, `<script>` and `<style>` out of page content when you save. Tested
on `sites.nd.edu`, 2026-09-16. That is why the page uses a **shortcode**, and why the resizing
script goes in a plugin field rather than on the page. Do not ask ND to grant `unfiltered_html`
— it is a security setting for the whole multisite, not for one page.

### E2. Put the course rules on a page (2 minutes)

Add a **Shortcode block** containing exactly this — the `?embed=1` is what matters:

```
[iframe src="https://nd-cse-degree.github.io/courses.html?embed=1" width="100%" height="1200" scrolling="yes" allow="clipboard-write"]
```

This needs the **`iframe` plugin by webvitaly**, which is already active on `sites.nd.edu`.

`?embed=1` tells the page it is a guest: it drops its own ND masthead and page title (your
WordPress page already has both), moves "Who to contact" to the bottom, removes its outer
margins, and adds an "Open the full course-rules page ↗" link that escapes the frame. Without
the parameter you get the whole standalone page inside your page, ND header and all. The page asks
which degree the student is working toward; to frame one degree's rules without the question, write
`?embed=1&view=phd` or `?embed=1&view=mscse`.

Stop here if you like — this already works. The `height="1200"` is a guess, so you get one
inner scrollbar. E3 removes it.

### E3. Make the frame size itself (5 minutes, optional but recommended)

1. Activate the **"Head, Footer and Post Injections"** plugin (Plugins → Installed Plugins).
2. Go to **Settings → Header and Footer**, find the field **"Before the closing `</body>`
   tag"**, and paste the whole contents of
   [`docs/wordpress-footer-snippet.html`](docs/wordpress-footer-snippet.html) into it. Leave the
   field's **Mobile** checkbox unticked — ticking it means "use *separate* code on phones", and
   the main field would then stop applying to them; the snippet is the same for every device.
   Save.
3. Change the shortcode's `scrolling="yes"` to `scrolling="no"`.

The embedded page now reports its own height as it changes — when the rules finish loading,
and every time a reader filters the table — and the snippet grows and shrinks the frame to
match. No inner scrollbar, no trailing white space. It also makes the page's own "jump to
CSE 60641" links work, by scrolling *your* page instead.

The snippet ignores any message that does not come from
`https://nd-cse-degree.github.io` and from the frame that sent it, so no other site can resize
or scroll your page. **If the page's address ever changes**, `APP_ORIGIN` and `MATCH` at the top of the
snippet must change with it, and so must the shortcode — otherwise the frame silently stops resizing.
(It changed once, in December 2026. A snippet pasted before then must be replaced by today's — but not on
sites.nd.edu/csedept, see E7.)

### E4. On phones

At a phone width the course table becomes one card per course, so the embedded page is very
long — around 17 000 px at a phone width (measured 2026-12-22; about 54 000 px if a reader
ticks “Include retired courses”) — and it becomes part of your page's scroll. If that
bothers you, hide the frame on small screens and show a link instead. This is CSS only, which
*is* allowed on the page: **Appearance → Customize → Additional CSS** — on a site where that panel is
yours to use. (On sites.nd.edu/csedept it is empty for a site administrator, seen 2026-12-22: only the
University's web team can add CSS there.)

```css
@media (max-width: 700px) {
  .iframe-class { display: none; }
  .course-rules-link { display: block; }
}
@media (min-width: 701px) { .course-rules-link { display: none; } }
```

`.iframe-class` is the class the `iframe` plugin puts on every frame it makes; add a paragraph
with the CSS class `course-rules-link` holding an ordinary link to the page.

### E5. The degree simulation tool

The same `?embed=1` works on the degree simulation tool, with this shortcode:

```
[iframe src="https://nd-cse-degree.github.io/?embed=1" width="100%" height="1400" scrolling="yes" allow="clipboard-write"]
```

Since 2026-09-16 it resizes its frame just like the course-rules page. The E3 snippet in the
site's footer sizes this frame too (no second copy is needed): change `scrolling="yes"` to
`scrolling="no"` as in E3 step 3, and the frame grows to fit the tool (`height` is only its size
while the tool loads). There is no inner scrollbar: the opening notice appears at
the top of the frame, pop-up messages appear beside whatever the student just clicked, and the
floating score bar is not shown.

`allow="clipboard-write"` is what lets the tool's copy buttons write to the clipboard from
inside a frame: without it Chrome blocks the modern clipboard for a cross-origin frame and the
tool falls back to a plain-text copy (the formatted tables are lost) or, failing that, asks the
student to copy by hand (2026-09-16). If the iframe plugin drops the attribute, the fallbacks
still work.

One caveat worth knowing before you link students to an embedded copy: a page inside a frame
saves into the *frame's* storage, and Safari blocks that storage for embedded pages entirely.
A student's entries may not come back. The embedded tool says so at the top and points at
"Save my progress to a file" and at the full page — but linking students straight to the full
page is the kinder option.

### E6. The two WordPress pages link to each other (nothing to do, unless a page moves)

Each page links to the other ("See the course rules page", "The degree simulation tool applies
them to your coursework", the report's "See the courses …" links, and the links behind each "Why?"). In `?embed=1` mode those links
leave the frame and go to the ND page that frames the sibling, in the top window — by default
the two pages on sites.nd.edu (`DEFAULT_HOST_PAGES` in `src/ui/sibling-links.ts`, DGS
2026-09-30): `…/csedept/courses-and-rules/` and `…/csedept/degree-requirement-self-checking/`.
If a page moves, either update that map (Track B) or name the new page in the shortcode's
`src`, which wins over the default:

```
[iframe src="…/index.html?embed=1&course_rules_url=https://sites.nd.edu/csedept/<new-course-rules-page>/" …]
[iframe src="…/courses.html?embed=1&self_check_url=https://sites.nd.edu/csedept/<new-self-check-page>/" …]
```

Only `https` URLs on an nd.edu host are accepted; anything else in the query string is ignored
(2026-09-16, tightened 2026-09-18). One limit: a WordPress page cannot pass a query string or
anchor into its frame, so a cross-link lands at the top of the ND page — a "Why?" link, which opens
the course's own row on the full page, says "Open the course rules" there, and the report's "See the
courses …" links cannot filter the list.

### E7. The department's two pages (sites.nd.edu/csedept, DGS 2026-12-22)

The menu there (*Student Information → CSE Graduate*) and the graduate page link to the app and the
course rules at their own address. The two old pages, `/csedept/courses-and-rules/` and
`/csedept/degree-requirement-self-checking/`, **still hold the app's old address in a frame, on purpose**:
it shows where the page went, with a button that opens it in the whole window, and it gives a student a
record they saved inside that frame — the browser keeps such a record for that frame alone, so nothing
else can reach it. The DGS chose this notice over an automatic redirect. So on that site:

- **Do not change the two shortcodes, or delete the pages.**
- **Leave the footer snippet as it is.** It names the old address, and sizes these frames.

## Print — the results as a web page (DGS 2026-11-22)

Both **Print** buttons (the tools row at the top and the storage card) download the student's
results as one web page, `cse-degree-audit-<program>-<date>-results.html`, instead of opening the
browser's print dialog. The page is built in the browser from what the screen shows at the click
— nothing is sent anywhere — and holds the standing in one sentence, the "Checked with" line, the
whole report column (score, warnings, Next steps, every requirement card) and the Coursework
card's course tables. So whatever the app stops checking, the file stops checking too: since
2026-12-19 the steps after the coursework are dates in both. It opens as the app does (DGS
2026-12-23): the navy band with the University's and the department's names, the program in its
blue block, the red notice that it is not an official audit, and the app's two typefaces, which
are written into the file. The University's mark is left out on purpose: a file a student hands
on could pass for a record of the University's. It has no buttons or form fields: a tick box
reads ☑ or ☐ and a dropdown the choice it shows. **It names no grade** (DGS 2026-11-22: the files are for sharing with
advisors): no letter grade, transcript mark or GPA figure — the course tables have no Grade
column, and a sentence that explained a result by its grade says "its grade" instead ("CSE
60111's grade is below the B floor", "Cumulative GPA is below the 3.0 minimum"). What the grade
decided — Met or not, counts or not — stays. The app's own pages still show every grade. Each card's "Why?" and "Relevant Policies" folds still open and close (on paper a
closed fold printed as its heading only), a fold the student left open is open in the file, and
the page follows the reader's device into dark mode. It opens offline, in any browser; a student
can print it from there (no requirement or course is cut in two by the end of a sheet), keep it,
or send it to their advisor.
The browser's own print command (⌘P / Ctrl+P) still prints the page as before.

## Send summary to advisor — what the email says and how it looks

The button copies an email and opens a window with its subject and the steps to send it: paste it
into the student's email app, or into a new email in the browser. The window does not show the email
(DGS 2026-12-27); only where the browser refuses to copy does its plain text stand there, to be
copied by hand. The requests to the DGS and the Grad Admin work the same way. The email has
the score and the credit bars on the app's navy panel, what the advisor is asked, then one row per
requirement: the status mark, the title with its section, the status word, the deadline, and why
the requirement stands as it does. That "why" is what the app's card shows (DGS 2026-12-23); the
policies the card folds away stay in the app. Of the folded sentences the email keeps those about
the student's own record: what a requirement waits for, what broke a run of semesters, what was
refused and why. The steps after the coursework are listed once, under "Dates to keep in mind", with
their dates and no status. Last come the to-do lists: the student's, and the DGS's and the Grad
Admin's when they hold something. The three requests to the Grad Admin have the same look (DGS
2026-09-28); their words are their own.

## Check a request email — for whoever receives one (DGS 2026-12-29)

**https://nd-cse-degree.github.io/check.html** compares a student's request email with the
transcripts attached to it. It is for the DGS, the ADGS and the Grad Admin. No page links to it, so
bookmark it.

- **Mimestream** — Open the email and press ⌥⌘U (**View Raw Source**). In that window, select all
   (⌘A) and copy (⌘C), then click the page's **raw source** box and paste (⌘V). Dragging the selected
   text onto the page works too, and so does
   [saving the original](https://mimestream.com/help/support/exporting-raw-source) (⌘S) in an approved
   local folder and dropping the .eml file. Dragging a message out of Mimestream's list does not work.
   You can skip forwarding.
- **Gmail** — Choose **⋮ More → Download message** and drop the .eml file on the page.

The page reads the email and the PDFs inside it. You can also use **Choose files**. If the PDFs
were sent separately, drop them too. When done, choose **Clear check** and delete any saved
copies of the student's records.

| the page says | what it means |
|---|---|
| **“Do not modify” part**: Not changed / Changed after the app copied it | Every request ends with a check code, eight characters computed from what stands below the “do not modify” line. The page computes them again. A changed word, number or name there gives other characters; spaces, line breaks and curly quotes do not. |
| … Cannot tell | The email carries no code (it was copied before the app added one), or it came as plain text and a mail program rewrote it. The courses are compared all the same. |
| **Courses**, and the table “Courses to look at” | Each course of the email against its transcript: number, title, credits, grade, semester, university. What the email itself says the student typed or changed is repeated beside it. |
| **Left out** | The email says how many courses were imported and which the student left out. This line appears when that does not account for a transcript's courses. |
| **GPA**, **Program start** | Compared where the email states them: the three requests to the Grad Admin. The request to the DGS does not. |
| **Another course list** | The email holds more courses above or below the “do not modify” part, a second request for example. Only the part between the “do not modify” line and its check code is compared. |
| **to check by eye** | The page is not sure, or the transcript says less than the email: a scan it may have misread, a mark it does not know, a shortened title, a course that the transcript calls undergraduate, a transcript that is not there, a PDF it could not open, or another program start than the transcript's semesters suggest. |

**It shows where to look; it proves nothing.** It cannot see that a PDF was altered before it was
sent: the official transcripts, which each university sends to the Graduate School, decide. It can
misread a transcript, as the app can. The date of the Oral Candidacy Exam, the approvals and the
advisor are the student's own entries, and no transcript shows them. The code is not a lock either:
the app's source is public, so someone who studies it could compute a matching one.

The files are read in the browser and forgotten when the check is cleared or the page is closed. Nothing is uploaded or
saved, and a student's record in the same browser is not touched.

## Simulation mode — what a student sees when planning ahead (DGS 2026-10-09)

"Simulate a future semester" (in the tools row at the top, and at the foot of the Coursework
card) puts the page into **simulation mode**: a navy banner first on the page says which
semester it is pretending to be in, a picker changes that semester (the current one up to ten
years ahead, summers included; it starts at the next fall or spring), and the student adds the
courses and milestone dates they expect — the report then shows how they would stand then.
A planned course graded for a semester AFTER the simulated one is left out of the report until
that semester is picked: the banner says how many, and the course's row says why (DGS,
2026-12-11). The plan keeps the row, and milestone dates count whatever their date.
"Exit simulation mode" (the banner, the tools row, and the strip pinned to the top on a wide
screen) asks first, says what would be discarded, and brings the real record back untouched.

What the mode cannot do, on purpose: nothing done in it ever reaches the real record (the
simulation is a separate copy in the browser's storage, and the real record is never written
while the mode is on); transcripts are imported outside the mode; the review request, the Grad
Admin request and the advisor summary cannot be sent from it. The student can still download the
results page (Print), and
can **save the plan to a file**: `cse-degree-audit-<program>-simulation-<SP28>.json`, whose
first line is a note (`"SIMULATION of Spring 2028 — a planning copy, not this student's
record"`), then `simulation.term`, `savedAt` and the planning copy under `student`. Loading that
file later reopens it in simulation mode with that semester, leaving the real record alone; an
**older build** of the app, which does not know the two extra keys, would load it as an ordinary
record — so a student who opened a plan on an old copy of the page should check the first line
of the file before trusting what they see. Reloading the page keeps the mode on (a toast says so).

A saved plan cannot be loaded while a transcript preview is still open on the page: the page
asks for the preview to be added to the record or cancelled first (the preview's rows belong to the
record, not to a plan). Inside the mode, "Load a file" loads any file — a saved record or a saved plan — into the
simulation, never into the real record (a plan brings its own semester with it; a record keeps the
semester the page is in), and the toast says which happened. The buttons that would send something
(the review request, the requests to the Grad Admin, the advisor summary), the four
transcript imports and the OCR opt-in are greyed, and say why on hover or click (a transcript is
real data — it is imported outside the mode); the two request cards still list what the plan
would put before the DGS and the Grad Admin, and the Next steps list says so in one line instead
of "Send …". A "Simulation" chip sits after the program name, beside the report's headline (on a phone, beside
the score summary at the top of the page — the headline a phone shows) and on both request cards,
so the mode stays in view on a phone too. A plan's results page (Print, named
`cse-degree-audit-<program>-simulation-<SP28>-results.html`) opens with "SIMULATION — not your
real record", the real date it was saved on and the semester it pretends to be in; a browser
printout of the page says the same in its header. If a stored plan ever fails to show (a page that cannot draw it), the page offers to
discard the simulation alone and show the record — the record is never cleared to recover from a
plan.

A planned Notre Dame course carries a **Schedule** line when its row in the sheet says it may not run
then (since 2026-10-11): retired (`active` = no), last offered more than two academic years ago
(`last_offered`), explicitly not on next semester's schedule (`offered_next` = no, dated as the
course-rules page dates it), or outside its usual season (`typically_offered` fall / spring /
both). These are the sheet's own facts, so keep those columns current; a blank cell says nothing,
and no note changes a requirement.

## Where things live

`src/engine/` — rule engine, one pure function per requirement with the handbook sentence quoted
above it · `src/data/` — sheet fetch, parse, validate · `src/ui/` — the pages (`app.ts` the
degree simulation tool, `courses-page.ts` and `reviewed-courses-page.ts` the three public pages of course rules) ·
`src/check/` — the request check, for whoever receives a request email ·
`src/style-*.css` and `src/fonts/` — the look (cse.nd.edu's, December 2026) and its two typefaces · `src/transcript/` —
in-browser PDF parsing · `tests/scenarios/*.json` — one student case per file, the safety net ·
`data/sheet-urls.json` — the published-CSV links plus the sheet's own link shown on the pages (edit only if the sheet is re-published or replaced) ·
`data/README.md` — the sheet schema, column by column · `docs/DECISIONS.md` — every policy
interpretation ever made · `docs/CLAUDE-HANDOFF.md` — engineering decisions and recipes for AI
sessions · `MAINTENANCE.md` — deeper technical notes · `docs/STATE.md` — where things stand and the open items ·
`src/ui/handbook.ts` — handbook edition + PDF link · the six `contact_*` rows of the Parameters tab — who to contact (`src/ui/contacts.ts` is only the fallback) ·
`CLAUDE.md` / `AGENTS.md` — the instructions AI agents read. (The build-time starter kit —
`START-HERE.md`, `KICKOFF-PROMPT.md`, `reference/`, the seed spreadsheet and the Banner sweep — was
removed on 2026-09-14 and lives in git history only.)

Automation: every push to `main` runs the tests and redeploys GitHub Pages (`deploy` Action); every
push to another branch, and every pull request, runs `test`; every six hours `sync-sheet` checks the sheet and, when its
content has changed, commits the new `data/snapshot.json` and redeploys — that commit is also how
the pages know when the rules were last updated (run it by hand from the Actions tab or with
`npm run sync-sheet`). GitHub pauses scheduled Actions after 60 days without repository activity
and emails you; re-enable it from the Actions tab.
One quirk: **never put a `:` (colon) in any folder name above the repository** — it breaks Node
tooling (details in `MAINTENANCE.md`).

## Handoff checklist

1. **Sheet:** done on 2026-09-21 — CSE-Degree-Checking-Rules lives in the shared drive **"CSE
   Department Adminstration: Graduate Programs"**, which owns it, so nothing to transfer. Two things
   to check instead: the next DGS is a **Manager** of that drive (a Manager can re-publish tabs; a
   Contributor cannot), and the **CSE Faculty** group keeps at least Viewer access, since both pages
   link the sheet as faculty-readable. If the sheet is ever moved again, confirm *File → Share →
   Publish to web* is still on for the six tabs (Courses, NonCSECourses, Parameters, Categories,
   ExternalCourses, Universities) — a move does not change any of the addresses in
   `data/sheet-urls.json`, but a drive whose sharing settings forbid publishing would break them.
2. **Repository:** make the next DGS an **owner** of the GitHub organization
   **nd-cse-degree** (https://github.com/orgs/nd-cse-degree/people → *Invite member* →
   *Owner*), and leave it only once they have accepted. Nothing else changes: the address, the
   students' saved records, the deploys and the sheet sync all stay as they are. Keep **two owners**
   at all times, so that nobody is locked out when one leaves. (Until December 2026 the repository
   belonged to a DGS's personal account. GitHub gives such a repository one owner and no other admin,
   which is why it moved: DECISIONS 2026-12-21.)
   - **Do not transfer the repository, and do not rename it or the organization.** Its name is the
     page's address, and **a student's saved record (and simulation) lives in their browser under
     that address**: a page at another address cannot read it. If the address ever must change, do it
     as in December 2026 — copy the repository, and leave at the old address the page of the folder
     `old-address/`, which saves the record to a file and points to the new page (red-team RT-213).
     Then update the shortcode of any WordPress page **and** the footer snippet (see
     [Embedding these pages in a WordPress page](#embedding-these-pages-in-a-wordpress-page)), the
     links on cse.nd.edu, and the addresses at the top of this file.
   - **Publish no other website from the organization.** Every GitHub Pages site of an account shares
     the origin the saved records live under, so such a page could read and change them (red-team
     RT-222). Other department pages go to the organization **nd-cse**, which is for them; for the
     same reason the app is never moved there. Its short links to the app are in its repository
     `nd-cse/nd-cse.github.io`: only people you trust should be able to change that one.
   - **The old address** (https://tjungnd.github.io/ND-CSE-Degree-Requirement-Progress-Simulation/)
     belongs to the account of the DGS of 2026. Its repository serves the `old-address/` page and
     nothing else, and that account publishes no other site, for the same reason. Leave it up: once
     it is gone, a record still in a student's browser there can no longer be saved to a file.
3. **Update the people on the page:** names and e-mail addresses of the DGS, Assistant DGS and
   Graduate Program Administrator are the six `contact_*` rows of the sheet's Parameters tab
   (`contact_dgs_name` … `contact_grad_admin_email`; the footer, the feedback notes and the
   error-report address all read from them) — Track A, no code. `src/ui/contacts.ts` is only the
   fallback used when a row is missing. Two lines HTML cannot read from the sheet: the `<noscript>`
   blocks of `index.html` and `courses.html` name the DGS's address (2026-10-22) — change them too
   (the two newer pages name the role only).
4. **Walk through one live edit together:** change a Parameters value, wait five minutes, watch the
   app pick it up, change it back, log both in the Changelog.
5. **Point them at this file.** Everything else follows from it.
6. Nothing else — student data was never yours to hand over.

## Status and open items

See `docs/STATE.md` for where things stand and the open items;
for the rules sheet, the app's **Rules-sheet diagnostics** box (shown while the sheet has an error)
and the sheet sync's log (every warning, A7) are the live truth.

## License

Copyright © 2026 University of Notre Dame du Lac.

**CSE Graduate Degree Simulation** is freely available without a fee for
non-commercial use (academic and research use), and may be redistributed under these conditions.
For commercial use, a non-exclusive commercial license is required, which carries a
non-refundable annual fee. For commercial use queries, please contact Notre Dame's IDEA Center at
softwarelicensing@nd.edu. Full terms: [`LICENSE.md`](LICENSE.md).
