// Prior-university transcript slots (feature decisions 2026-09-01; since
// 2026-09-03 part of the single "Transcripts" card composed in app.ts): up to
// three uploads — undergraduate, Master's, Ph.D., all optional — parsed
// entirely in the browser (system-generated PDFs read exactly; scans via the
// explicit opt-in English-only OCR), previewed for correction, then added as
// origin:'transfer' courses tagged with their degree level. The DGS's rulings
// from the ExternalCourses rules show on each course's line in the coursework
// table and in the report's §4.4.1 / §5.2 rows (the separate "What the DGS's
// rules say" block was removed as redundant, 2026-09-06); anything unruled is
// picked up by app.ts's single "Ask the DGS to review" card (the page itself
// transmits nothing — FERPA).
import { checkTotals, doubtedTerms, type CheckedRow, type PrintedTotals, type TotalsMismatch } from '../transcript/totals-check.ts';
import { deciderContact, type Contact } from './contacts.ts';
import { deciderTitle } from '../engine/decider.ts';
import { transcriptProblemHref, type TranscriptProblem } from './report-problem.ts';
import { APP_BUILD } from './build-info.ts';
import { bachelorsPrefill, ocrReducedPagesNote, ocrTurnedNote, rowIsCompact, type OcrReducedPage } from '../transcript/preview-layout.ts';
import { canonicalCourseId, resolveRuleRow } from '../data/assemble.ts';
import { courseName, creditSystemFactor, findExternalRule, isNotreDameInstitution, normalizeUniversity, universityCreditFactor, universityGradeScale, universityGradeScaleByLevel } from '../data/external.ts';
import { gradeFromScale, gradeScaleText, type GradeScale } from '../data/grade-scale.ts';
import { exactCredits, formatCredits } from '../engine/credits.ts';
import { describeBackground, openBackgroundDialog, priorSlotsFor, priorSlotsForDraft, samePlaceOf } from './background.ts';
import { earlierDegreesState, forgetReadings, mergeReading, readBackgroundFromPriorBachelors, readBackgroundFromPriorGraduate, type ReadingResult, restoreEarlierDegrees, restorePriorMs } from './background-read.ts';
import { sameUniversity } from '../engine/nd-posting.ts';
import { CORE_TITLE_RE } from '../engine/core-title.ts';
import { priorNdUndergraduateCanCount } from '../engine/allocate.ts';
import type { Rules } from '../data/types.ts';
import { GRADES } from '../engine/grades.ts';
import { BACHELORS_YEAR_RANGE, COURSE_CREDITS_RANGE, LAST_YEAR, PRINTED_CREDITS_RANGE, TERM_YEAR_RANGE, inRange, inputRefusal, type NumberRange } from '../engine/ranges.ts';
import { compareTerm, seasonName, termBefore, termIndex, termLabel, termOfDate, termShort } from '../engine/term.ts'; // seasonName and compareTerm: the engine's own, since W9 (2026-10-22) — this file had copies
import { SEASONS } from './state.ts';
import { FIELD_WORD } from './provenance.ts'; // the one field-word map (W9)
import type { CourseEntry, Grade, ImportedField, Program, Season, Student, Term } from '../engine/types.ts';
import type { ExternalCourseCandidate, ExternalParseResult } from '../transcript/external.ts';
import { prefillLevelsByTerm } from '../transcript/level-prefill.ts';
import { absorbBlockRow, blockRowBack, blockRowFor, pairBlockRows } from './nd-posted.ts';
import { isOcrDownloadError, ocrDownloadError } from '../transcript/ocr-start.ts';
import { BROWSER_TOO_OLD_FOR_PDFS, PASSWORD_PROTECTED_PDF, READ_BUT_NOT_SHOWN, browserTooOldForPdfs, isPasswordProtected } from './pdf-support.ts';
import { APP_UPDATED_MESSAGE, appWasReplaced } from './app-updated.ts';
import { reclassifyNotreDameCourses } from './prior-nd.ts';
import { unfinishedPriorLabel } from './program-history.ts';
import { canonicalUniversityName } from './university-name.ts';
import { confirmDialog } from './copy-dialog.ts';
import { EARLIER_DEGREES_FIRST_NOTE, el, inactiveButton, option, SIMULATION_IMPORT_NOTE } from './dom.ts';
import { abandonReads, busyNote, endRead, readingTranscript, readIsCurrent, startRead } from './reads-in-flight.ts';
import { rareFold } from './form-helpers.ts';
import { campusQuestion, MULTI_CAMPUS_SYSTEMS } from '../transcript/campus.ts';
import { stripRegion, type StripRegion } from '../transcript/scan-strip.ts';
import { SCANNER_LAYER_CONFIDENCE } from '../transcript/scanner-layer.ts';
import { emptyPageImages, holdScanStrips, holdsScanStrips, releaseScanStrips, scanStripFor } from './scan-strips.ts';

type DegreeLevel = NonNullable<CourseEntry['degreeLevel']>;
/** What the Notre Dame row is called, which depends on the program the student
 * picked at the top (DGS 2026-09-11). A 4+1 student holds several Notre Dame
 * transcripts; the row wants the one for the program they are in now. */

/** The "Before <semester>" estimate of the bachelor's award after one more
 * graduate transcript (DGS 2026-09-20): the bachelor's preceded the EARLIEST
 * first semester, so a later transcript never moves it later — that refiled
 * the first transcript's courses as taken before the bachelor's (credit-
 * transfer review 2026-10-28, #8). The new estimate, or undefined when the
 * current one stands. */
export function estimateAfterImport(current: Term | undefined, first: Term): Term | undefined {
  return current === undefined || compareTerm(first, current) < 0 ? first : undefined;
}
/** The same estimate once a transcript is removed (red-team RT-127; DGS
 * 2026-12-11, question 15: option 1): it goes with the transcript that set
 * it. From the master's and Ph.D. transcripts still on the record, the
 * earliest first semester, named; with none left, withdrawn (both fields
 * undefined). Undefined: the record's term is no estimate — read from a
 * conferral date, or set by hand — and Remove leaves it alone (2026-09-06).
 * Only an import files a row in those rows: the Add form's graduate rows carry
 * no level, so a typed row never becomes "your master's transcript". */
export function bachelorsEstimateAfterRemove(student: Student): { awarded: Term | undefined; inferred: Student['bachelorsAwardedInferred'] } | undefined {
  if (student.bachelorsAwardedInferred?.before === undefined) return undefined;
  const first = student.courses.filter((c) => inSlot(c, 'masters') || inSlot(c, 'phd')).sort((a, b) => compareTerm(a.term, b.term))[0];
  if (first === undefined) return { awarded: undefined, inferred: undefined };
  return {
    awarded: termBefore(first.term),
    inferred: { how: `the first semester on your ${inSlot(first, 'phd') ? 'Ph.D.' : 'master’s'} transcript from ${first.institution || 'another university'}`, before: { season: first.term.season, year: first.term.year } },
  };
}
export function ndRowLabel(student: Student): string {
  // "Current" (DGS 2026-09-11): this row is for the program the student is in
  // now — and, since 2026-09-22, for the earlier Notre Dame degrees too: they
  // are on the same insideND transcript, which is imported here once.
  return student.program === 'mscse' ? 'Current ND Unofficial MSCSE Transcript' : 'Current ND Unofficial Ph.D. Transcript';
}

export const DEGREE_SLOTS: { level: DegreeLevel; label: string }[] = [
  { level: 'bachelors', label: 'Previous Undergraduate Transcript' },
  { level: 'masters', label: 'Previous Master’s Transcript' },
  { level: 'phd', label: 'Previous Ph.D. Transcript' },
];

interface PreviewRow {
  include: boolean;
  /** The transcript gave the row no season the reader could read — an exam
   * month a scan misread, which "names no season" (DGS 2026-12-07): `season`
   * then holds only the menu's first choice, the menu asks for one, and the
   * row is not added until it is chosen (2026-12-09: the preview had dated
   * such rows Fall silently). */
  seasonUnread?: true;
  courseId: string;
  title: string;
  credits: number | undefined;
  grade: Grade | '';
  rawGrade?: string;
  season: Season;
  year: number | undefined;
  /** OCR read this row's line poorly — the preview marks it for checking. */
  lowConfidence?: boolean;
  /** Why a confidently read row is flagged all the same (item 13, 2026-10-11). */
  evidence?: 'credits' | 'mark' | 'totals' | 'code';
  /** OCR only (Batch C answer (4), DGS 2026-10-09): what the scan showed in a
   * credits or grade cell the parser corrected ("3.O", "Bt") — shown beside
   * the value, never saved (the Add builds each course field by field,
   * `courseEntryOf`). */
  ocrRead?: { credits?: string; grade?: string };
  /** A scan's course number with its digit look-alikes put back ("PHYS 1O1"
   * → "PHYS 101"), offered beside the id box; used only when the student
   * clicks it (DGS 2026-10-12). Never saved. */
  codeSuggestion?: string;
  /** The level the student was registered at for this row (2026-09-05 —
   * combined B.S.+M.S. / 4+1 transcripts): from the transcript when it says,
   * else the slot's level. Undergraduate rows can only satisfy §4.4.1 core
   * knowledge; graduate rows are §5.2 transfer candidates. */
  level: 'undergraduate' | 'graduate';
  /** Where the level came from (2026-09-06, so the preview can say):
   * `transcript` — a UG/GR cell, a level block or the bachelor's conferral
   * date on the transcript; `term` — the two-year rule below (a combined
   * transcript without markers); `slot` — nothing said, the row's level is
   * the slot's; `award` — re-filled by the bachelor's award term set in the
   * preview; `student` — chosen by hand in the row's "Taken as" (red-team
   * RT-126: it was counted as the slot's, and the note said so). */
  levelSource: 'transcript' | 'term' | 'slot' | 'award' | 'student';
  /** The level the TRANSCRIPT registers the row at, when it says — kept
   * apart from `level`, which the bachelor's award date may re-set (the
   * student's status at the time): a registrar's printed totals follow its
   * own levels, so the totals check reads this one (DGS 2026-12-05 — a 4+1
   * record prints each level's totals, and its graduate courses taken before
   * the award re-set to "UG student" made the graduate total fail). */
  registeredLevel?: 'undergraduate' | 'graduate';
  /** Left out by the relevance filter (an undergraduate row that cannot
   * matter) but kept visible, unticked, on a MIXED-level transcript so the
   * student can still tick it or change its level (2026-09-05). */
  irrelevant?: boolean;
  /** Typed by the student ("+ Add a row by hand"): every field stays
   * editable. Imported rows keep the course id and title the transcript
   * printed (2026-09-06 — text-layer imports only; OCR rows stay editable). */
  manual?: boolean;
  /** CC15 (DGS 2026-10-09, Batch C): the transcript prints no course number
   * for this course. Its Course id box stays open, even on a text-layer
   * import. Since 2026-12-05 the box is optional (DGS: "In case some
   * university doesn't list course numbers … can you allow empty course
   * numbers?"): the row is ticked and added like any other, and an empty box
   * is saved as "N/A" — the spelling every rule reads as "no number", so the
   * DGS rules on the course by its university and title (2026-11-22). `''`
   * still never reaches canonicalCourseId or the saved record. */
  codeMissing?: true;
  /** What the reader read, as the preview first showed it (DGS 2026-10-11,
   * item 6): the Add compares the row with it and records the fields the
   * student changed (`CourseEntry.changedOnImport`). Absent on a typed row. */
  read?: ImportReading;
  /** The letter came from the DGS's table for the university, from the mark
   * the transcript printed (`rawGrade`; DGS 2026-12-05, the Universities tab's
   * grade_scale) — the row shows the mark beside it. Cleared when the student
   * picks another letter. */
  gradeFromScale?: true;
}

/** The table a preview row reads by: one for every row, or one per level —
 * the university's `grade_scale` and `graduate_grade_scale` (DGS 2026-12-07:
 * "Treat XJTU's BS and MS differently. They should take different letter
 * grades."), picked by the row's "Taken as". */
export type RowGradeScales = GradeScale | undefined | ((level: PreviewRow['level']) => GradeScale | undefined);

/** The university's tables, by level, for `applyGradeScale`. */
function gradeScalesFor(rules: Rules, university: string | undefined): (level: PreviewRow['level']) => GradeScale | undefined {
  return (level) => universityGradeScale(rules.universities, university, level);
}

/** Fill in each row's letter from the DGS's mark-to-letter table for the
 * transcript's university (DGS 2026-12-05: "use this table to convert from the
 * mark to the letter grade"): a row whose printed mark falls in one of the
 * table's ranges gets that range's letter — the table of the row's level when
 * the university has one per level (DGS 2026-12-07). A row the table filled
 * before — its university or its level has since changed — is emptied first,
 * so it follows the new table, or none. A mark in no range, or a result that
 * is not a number, is left for the student, as without a table. */
export function applyGradeScale(rows: PreviewRow[], scales: RowGradeScales): void {
  for (const r of rows) {
    if (r.gradeFromScale) {
      r.grade = '';
      r.gradeFromScale = undefined;
    }
    if (r.grade !== '' || r.rawGrade === undefined) continue;
    const letter = gradeFromScale(typeof scales === 'function' ? scales(r.level) : scales, r.rawGrade);
    if (letter === undefined) continue;
    r.grade = letter;
    r.gradeFromScale = true;
  }
}

/** One preview row's reading, for the comparison on Add. */
interface ImportReading {
  course: string;
  title: string;
  credits: number | undefined;
  season: Season;
  year: number | undefined;
  grade: Grade | '';
  level: 'undergraduate' | 'graduate';
  /** Where that level came from — what an emptied award box goes back to
   * (red-team RT-107). Not compared on Add. */
  levelSource?: PreviewRow['levelSource'];
  /** The season was not read, and the letter came from the DGS's table — so
   * a text-layer row locks only what the transcript printed (red-team
   * RT-282). Not compared on Add. */
  seasonUnread?: true;
  gradeFromScale?: true;
}

/** What a preview row's Credits box keeps from what was typed (red-team
 * RT-123, 2026-12-11): a number within the bound one course may carry, 0
 * included — a 0-credit course is allowed, asked about at Add (DGS
 * 2026-09-11) — and nothing for a blank box, which is "not filled in yet" and
 * holds Add up (U1). Before, `v > 0` refused a typed 0 as "must be between 0
 * and 15". */
/** Whether a row's credits are shown as the transcript printed them — locked
 * text, not a box: a text-layer row (not OCR, not typed by hand) whose credits
 * were read at import and are still set (DGS request 2026-09-06; by the
 * reading taken at import, red-team RT-282). The 0-credit dialog's advice
 * follows it (RT-124). */
function creditsAsPrinted(p: { fromOcr?: boolean }, r: PreviewRow): boolean {
  return !p.fromOcr && !r.manual && (r.read ?? readingOf(r)).credits !== undefined && r.credits !== undefined;
}

/** The bound on a preview row's credits: a previous university's printed
 * figure up to the reader's ceiling, Notre Dame credits up to fifteen (red-team
 * RT-310, Q2; DGS 2026-12-11) — the same bound the loader applies, so Add never
 * stores what the next page load would set to 0. */
export function previewCreditsRange(university: string | undefined): NumberRange {
  return university !== undefined && !isNotreDameInstitution(university) ? PRINTED_CREDITS_RANGE : COURSE_CREDITS_RANGE;
}

export function previewCreditsKept(text: string, university?: string): number | undefined {
  if (text.trim() === '') return undefined;
  const v = Number(text);
  return inRange(v, previewCreditsRange(university)) ? v + 0 : undefined; // + 0: a typed -0 is kept as 0
}

function readingOf(r: PreviewRow): ImportReading {
  return {
    course: r.courseId,
    title: r.title,
    credits: r.credits,
    season: r.season,
    year: r.year,
    grade: r.grade,
    level: r.level,
    levelSource: r.levelSource,
    ...(r.seasonUnread ? { seasonUnread: true as const } : {}),
    ...(r.gradeFromScale ? { gradeFromScale: true as const } : {}),
  };
}

/** The fields of a row the student changed from the reader's reading. */
export function changedFields(r: Pick<PreviewRow, 'courseId' | 'title' | 'credits' | 'season' | 'year' | 'grade' | 'level' | 'read' | 'gradeFromScale'>): ImportedField[] {
  const was = r.read;
  if (was === undefined) return [];
  const out: ImportedField[] = [];
  if (canonicalCourseId(r.courseId) !== canonicalCourseId(was.course)) out.push('course');
  if (r.title.trim() !== was.title.trim()) out.push('title');
  if (r.credits !== was.credits) out.push('credits');
  if (r.season !== was.season || r.year !== was.year) out.push('term');
  // A letter the DGS's table gave is the import's whenever the table was
  // applied — a university name typed or read from the logo, a "Taken as"
  // flipped, an award term set — not only as the preview opened (red-team
  // RT-108: it was saved as "then changed by me (grade)"). A letter the
  // student picks clears the mark, so theirs is still reported.
  if (r.grade !== was.grade && r.gradeFromScale !== true) out.push('grade');
  if (r.level !== was.level) out.push('level');
  return out;
}

interface ExternalPreview {
  slot: DegreeLevel;
  university: string;
  rows: PreviewRow[];
  /** The transcript's own totals lines (item 11, 2026-10-11), and every row
   * read — the shown ones are the same objects as in `rows`, so a correction
   * reaches the check — index-aligned with the lines' `rows`. */
  printedTotals?: PrintedTotals[];
  allRows?: PreviewRow[];
  /** Rows came from OCR of a scan — approximate; the preview says so. */
  fromOcr?: boolean;
  /** …from the text a SCANNER embedded in the scan, read OCR-grade (Batch C
   * answer (6), DGS 2026-10-09; `fromOcr` is set too: rows editable, every
   * one flagged). The banner and the ⚠ say whose reading it is. */
  scannerLayer?: true;
  /** OCR pages read below the usual resolution (OCR step 12, 2026-10-09:
   * a much larger than letter-size page, squeezed under the canvas limits) —
   * the banner names them (W-CL373). */
  ocrReducedPages?: OcrReducedPage[];
  /** The quarter turn the orientation trial applied before reading (OCR step
   * 12): a sideways or upside-down scan — the banner says so (W-CL374). */
  ocrTurned?: 90 | 180 | 270;
  /** The transcript is marked unofficial (2026-09-17): accepted, with a warning
   * that the reviewers will require the official one. */
  unofficial?: boolean;
  /** The transcript carries a graduate-degree conferral line (2026-09-03) —
   * used to set "Prior graduate study" when the student has not chosen. */
  conferred?: boolean;
  /** A single-level undergraduate transcript (2026-09-04): the rows that
   * neither the core-title keywords nor a DGS ruling made relevant are kept
   * — unticked, locked, greyed, the reason on hover, as the mixed case's —
   * behind a "Show the N courses that were left out" toggle (blue-team review
   * 2026-10-17, U3; they were dropped with only a count, so a core course
   * under another title vanished unseen). Unset on a mixed-level transcript,
   * whose locked rows stay in view (2026-09-05). */
  tuckIrrelevant?: true;
  /** The toggle's state: the left-out rows shown. */
  showOmitted?: boolean;
  /** Add was refused for ticked rows missing a grade, credits, a semester or
   * a year (U1): their empty boxes are marked until filled. */
  markIncomplete?: true;
  /** Rows under Banner's "Transfer credit accepted by the institution" block —
   * courses from a THIRD school — left out by the parser (2026-09-05). */
  transferSkipped?: number;
  /** Rows of a second copy of the record — its pages printed again, in
   * another language say — left out by the parser (DGS 2026-12-07). */
  copySkipped?: number;
  /** The transcript has Cyrillic text, which the reader does not read (DGS
   * 2026-10-12: out of scope): the preview asks for those courses by hand. */
  nonLatinScript?: true;
  /** Rows of both levels were read (2026-09-05): the Taken-as column matters. */
  mixedLevels?: boolean;
  /** The two-year rule was applied (2026-09-06): rows in the last two years
   * of the record — from `graduateFrom` to `latest` — were marked Graduate,
   * earlier ones Undergraduate. The preview explains this and asks for a check. */
  termPrefill?: { graduateFrom: Term; latest: Term };
  /** A dated bachelor's conferral on the transcript (2026-09-06): pre-fills
   * the preview's "Bachelor's degree awarded" control. */
  bachelorsConferredOn?: string;
  /** The bachelor's award term shown in the preview (DGS 2026-09-06 evening):
   * pre-filled from the conferral date, editable, REQUIRED for a combined
   * bachelor's + master's record in the Master's row (`bachelorsRequired`).
   * Written to the student record on add; `bachelorsSource` says whether the
   * student touched it. */
  bachelorsAwarded?: Term;
  bachelorsRequired?: boolean;
  bachelorsSource?: 'transcript' | 'student';
  /** The university name came from the transcript (2026-09-06): shown, not
   * editable — the DGS's rules key on the name the transcript prints. */
  universityFromTranscript?: boolean;
  /** The name was recovered from an acronym, not read as text (2026-09-08). */
  universityGuessed?: true;
  /** The text reader is reading the name from the transcript's logo (DGS
   * 2026-12-07): the preview is open meanwhile, its name box empty. */
  logoNameReading?: true;
  /** The name was read from the transcript's logo by the text reader (DGS
   * 2026-12-07) — pre-filled and editable, like an acronym's guess. */
  universityFromLogo?: true;
  /** The import's "every row was left out" message, while it is the one shown:
   * a name read from the logo afterwards may make rows relevant. */
  leftOutNote?: string;
  /** A multi-campus system (DGS 2026-09-12): the campus must be chosen before
   * the courses are added; pre-filled when the record named it. */
  campusSystem?: string;
  campus?: string;
  campusFromTranscript?: boolean;
  /** The credit system the transcript announced (quarter 2026-09-11,
   * trimester 2026-09-12); the student can correct it in the preview.
   * `undefined` = semester / not stated. */
  creditSystem?: 'quarter' | 'trimester' | 'semester';
  /** What the parser read, kept when the student changes `creditSystem`, so
   * the note says who chose it (DGS 2026-10-10, item 3: a hand-picked system
   * was still "read from how the transcript names its terms"). */
  creditSystemRead?: 'quarter' | 'trimester';
}

/** The preview's "Bachelor's degree awarded" (DGS 2026-09-06 evening): in the
 * Master's row a COMBINED record — rows of both levels, a bachelor's conferral
 * line, or the two-year rule firing — makes the term required; the conferral
 * date pre-fills it. Other rows: pre-filled when the transcript dates the
 * degree, never required. */
function bachelorsForPreview(
  slot: DegreeLevel,
  mixed: boolean,
  conferredOn: string | undefined,
  twoYearRule: boolean,
  /** What the student has already set under Your standing BY HAND. It wins:
   * importing a second transcript must not silently move a term the student
   * chose (DGS bug 2026-09-07 — a Master's import reset the year entered after
   * an undergraduate import). A term merely inferred from an earlier
   * transcript does not win; this transcript's own conferral date may replace
   * that, as before. */
  handSet?: Term,
): Pick<ExternalPreview, 'bachelorsAwarded' | 'bachelorsRequired' | 'bachelorsSource'> {
  const chosen = bachelorsPrefill(handSet, conferredOn !== undefined ? termOfDate(conferredOn) : undefined);
  const combined = slot === 'masters' && (mixed || conferredOn !== undefined || twoYearRule);
  return {
    ...(chosen ? { bachelorsAwarded: chosen.term, bachelorsSource: chosen.source } : {}),
    ...(combined ? { bachelorsRequired: true } : {}),
  };
}

/** The bachelor's term the student set themselves, if any — undefined when it
 * is unset or was only inferred from a transcript. */
function handSetBachelors(student: Student): Term | undefined {
  return student.bachelorsAwarded !== undefined && student.bachelorsAwardedInferred === undefined ? student.bachelorsAwarded : undefined;
}

/** Re-fill every dated row's level by the bachelor's award term the student
 * set (2026-09-06 evening): in or before it → undergraduate, later →
 * graduate; the relevance filter then decides the ticks as on import.
 * Emptying the box undoes it (red-team RT-107: the rows stayed "UG student"
 * and were saved as bachelor's coursework while the award read "Before
 * <first semester>"): a row the award re-filled goes back to the level it
 * opened with — a row added by hand, which has no reading, to the slot's —
 * and its tick is decided again. A row whose "Taken as" the student chose
 * after the award keeps it. */
export function relevelByAward(p: ExternalPreview, rules: Rules, program: Program): void {
  const award = p.bachelorsAwarded;
  for (const r of p.rows) {
    if (award === undefined) {
      if (r.levelSource !== 'award') continue;
      r.level = r.read?.level ?? slotDefaultLevel(p.slot);
      r.levelSource = r.read?.levelSource ?? 'slot';
    } else {
      if (r.year === undefined) continue;
      r.level = termIndex({ season: r.season, year: r.year }) <= termIndex(award) ? 'undergraduate' : 'graduate';
      r.levelSource = 'award';
    }
    r.include = !isBlockedRow(p, rules, r, program);
    r.irrelevant = isBlockedRow(p, rules, r, program) ? true : undefined;
  }
  p.mixedLevels = new Set(p.rows.map((r) => r.level)).size > 1 || undefined;
  // A letter from a level's table follows the row's new level (DGS 2026-12-07).
  applyGradeScale(p.rows, gradeScalesFor(rules, p.university));
}

/** A combined record that does not label its rows, imported after the student
 * set the bachelor's award term by hand under Your standing (red-team RT-289,
 * 2026-12-11): the two-year rule only guesses when no award term is known
 * (2026-09-08), and that term pre-fills the preview's box (DGS bug
 * 2026-09-07), so the rows the rule guessed are re-filled by it — as typing
 * the same term into the box does (2026-09-06 evening). Rows the transcript
 * labelled, or that sit at their row's level, are left alone; emptying the
 * box gives each re-filled row the rule's guess back (its reading). */
export function relevelGuessedByAward(p: ExternalPreview, rules: Rules, program: Program): void {
  const award = p.bachelorsAwarded;
  if (award === undefined || p.bachelorsSource !== 'student') return;
  if (!p.rows.some((r) => r.levelSource === 'term')) return;
  for (const r of p.rows) {
    if (r.levelSource !== 'term' || r.year === undefined) continue;
    r.level = termIndex({ season: r.season, year: r.year }) <= termIndex(award) ? 'undergraduate' : 'graduate';
    r.levelSource = 'award';
    r.include = !isBlockedRow(p, rules, r, program);
    r.irrelevant = isBlockedRow(p, rules, r, program) ? true : undefined;
  }
  p.mixedLevels = new Set(p.rows.map((r) => r.level)).size > 1 || undefined;
  applyGradeScale(p.rows, gradeScalesFor(rules, p.university));
}

/** The level a slot's rows take when the transcript does not say: undergraduate in the bachelor's row, graduate elsewhere. */
function slotDefaultLevel(slot: DegreeLevel): PreviewRow['level'] {
  return slot === 'bachelors' ? 'undergraduate' : 'graduate';
}


/** A row's degree level on add (2026-09-05): undergraduate rows are
 * Bachelor's coursework whatever the slot; graduate rows take the slot's
 * degree (Master's, or Ph.D. in the Ph.D. slot; a graduate row on an
 * undergraduate transcript — a 4+1's fifth year — is Master's coursework). */
function degreeLevelFor(slot: DegreeLevel, level: PreviewRow['level']): DegreeLevel {
  if (level === 'undergraduate') return 'bachelors';
  return slot === 'phd' ? 'phd' : 'masters';
}

let preview: ExternalPreview | undefined;
/** An import that failed, or a preview-level problem (usability review
 * 2026-09-05, item 6): a persistent message under the slot row / inside the
 * preview instead of a 4-second toast. Cleared by the next import, Dismiss,
 * or (preview errors) the next attempt to add. */
/** `reload`: the message offers "Reload the page" — a newer version replaced
 * this page and its reader could not load (DGS 2026-12-05, app-updated.ts). */
let importError: { slot: DegreeLevel; message: string; reload?: boolean } | undefined;
let previewError: string | undefined;
/** An import that failed: the message under the slot row, focused (item 6). */
/** Why a Notre Dame transcript is refused in a previous-degree row (DGS 2026-09-22). */
function ndInPreviousRow(student: Student): string {
  return `This is a Notre Dame transcript. It belongs in the “${ndRowLabel(student)}” row above, once: insideND prints one transcript for every degree you took here, and that row reads your earlier Notre Dame degrees, their courses and your entry term from it. Adding it here too would list every earlier course twice.`;
}
function failSlot(slot: DegreeLevel, message: string, args: Pick<ExternalCardArgs, 'render' | 'dismissToast'>, reload = false): void {
  importError = { slot, message, ...(reload ? { reload: true } : {}) };
  args.dismissToast?.(); // "Reading the transcript…" ends with the refusal (U8)
  args.render();
  document.querySelector<HTMLElement>(`[data-key="ext.error.${slot}"]`)?.focus();
}
/** A scan was uploaded and awaits the student's explicit OCR opt-in
 * (DGS decision 2026-09-02: never OCR without asking; English only). */
/** `reason` 'no-lines' (DGS 2026-09-16): a text-layer PDF from which no
 * course line could be read is offered OCR too, the same opt-in. */
/** `reason` 'scanner-layer' (Batch C answer (6), DGS 2026-10-09): a scan whose
 * scanner embedded its own text — its rows are previewed OCR-grade and OCR is
 * offered BESIDE that preview; choosing OCR replaces the preview, adding or
 * cancelling the preview withdraws the offer. */
let pendingScan: { slot: DegreeLevel; buffer: ArrayBuffer; filename: string; reason?: 'scan' | 'no-lines' | 'scanner-layer'; layer?: string[] } | undefined;
/** The OCR offer beside a scanner-layer preview belongs to that preview: once
 * it is added or cancelled the offer goes too — OCR would read the same
 * courses in again (Batch C answer (6)). */
function withdrawScannerLayerOffer(): void {
  if (pendingScan?.reason === 'scanner-layer') pendingScan = undefined;
}
/** OCR in flight — drives the progress line; `slot` is the row it reads
 * into, which stays on the page meanwhile (red-team RT-122). */
let ocrBusy: { label: string; percent: number; slot: DegreeLevel } | undefined;
/** Bumped by every reset of the import state (`resetPriorImports`: a new
 * record, a loaded file). An OCR run compares it when it fails: a scan's offer
 * or a preview from before the reset must not come back into the new record
 * (red-team RT-121). */
let importGeneration = 0;

/** What the OCR rows say when the engine cannot start (red-team RT-120,
 * 2026-12-11). The browser cannot run it — WebAssembly refused on the page,
 * or no WebAssembly SIMD: */
export const OCR_CANNOT_RUN = 'The text reader could not run in this browser — please use a system-generated PDF instead.';
/** The browser can run it, but one of its files did not arrive (W-CL894); the
 * scan's offer is put back beside the message. */
export const OCR_NOT_DOWNLOADED = 'The text reader could not be downloaded — check your connection and try again.';

export interface ExternalCardArgs {
  student: Student;
  rules: Rules;
  /** `quiet`: a change that finishes no step of the student's — a removal (next-step.ts). */
  update: (fn: (s: Student) => void, opts?: { quiet?: boolean; canFinish?: readonly string[] }) => void;
  toast: (msg: string) => void;
  /** Takes the plain toast down (toasts.ts `dismiss`): the "Reading the
   * transcript…" message ends with the preview, the OCR offer or the refusal
   * (blue-team review 2026-10-17, U8). */
  dismissToast?: () => void;
  /** A toast with one action button (Undo) — app.ts supplies it; `ttlMs`
   * lengthens the window (20 s for a transcript-wide removal), `focusKey`
   * names the control to focus after the Undo's render. */
  toastWithAction?: (msg: string, actionLabel: string, action: () => void, opts?: { ttlMs?: number; focusKey?: string }) => void;
  render: () => void;
  /** One transcript at a time (2026-09-03): true while ANY preview is open,
   * disabling every import button until it is confirmed or cancelled. */
  blocked: boolean;
  /** Whether an import is under way NOW — a preview open, a scan waiting, a
   * transcript being read (red-team RT-129): `blocked` is the render's, and a
   * file can be delivered after it. */
  busyNow?: () => boolean;
  /** Simulation mode (DGS 2026-10-09, D6): true while the mode is on — the
   * three Import buttons and the OCR opt-in are inactive with their own
   * reason (SIMULATION_IMPORT_NOTE: a transcript is real data; it is imported
   * outside the mode). Remove, Change and the scan's Cancel stay active: they
   * edit the planning copy or clear a pending scan, never the record. */
  simulation?: boolean;
  /** Focus this data-key after the next render (app.ts's focus keeper). */
  setFocusAfterRender?: (key: string) => void;
  /** Today at Notre Dame (YYYY-MM-DD): the date each imported row records
   * (`CourseEntry.imported`; DGS 2026-10-11, item 6). */
  todayIso?: string;
  /** "Checked with: …" (src/ui/stamp.ts) for the reader-problem email (item 18). */
  checkedWith?: string;
}

/** Reset (a new record, review of Option 1, 2026-10-08): an open preview or a
 * scan awaiting the OCR choice belonged to the old record — its Add would file
 * courses and readings into the new one — and the answering-on-the-page state
 * goes too. An OCR run already under way finishes into a preview the student
 * can cancel. */
export function resetPriorImports(): void {
  abandonReads(); // a read still in flight writes nothing when it ends (red-team RT-114, RT-129)
  importGeneration++; // an OCR run that fails brings nothing back into the new record (red-team RT-121)
  preview = undefined;
  releaseScanStrips();
  importError = undefined;
  previewError = undefined;
  pendingScan = undefined;
}

/** True while an import is under way — an open preview, a scan awaiting the
 * OCR opt-in, OCR in flight, or a transcript PDF being read in either import
 * row (red-team RT-129). app.ts combines it with its own ND-preview state to
 * block all import buttons. */
export function importsBusy(): boolean {
  return preview !== undefined || pendingScan !== undefined || ocrBusy !== undefined || readingTranscript();
}

/** Can this row matter? Graduate rows always (§5.2 transfer candidates);
 * undergraduate rows only for §4.4.1 core knowledge — a core-keyword title, a
 * DGS ruling, or (Notre Dame) a Courses-tab core area. Re-evaluated whenever
 * the student changes a row's "Taken as" (2026-09-06). */
function isRelevantRow(university: string, rules: Rules, r: PreviewRow, program: Program): boolean {
  if (r.level === 'graduate') return true;
  // Everything else an undergraduate row could do is the Ph.D. qualifying
  // examination's §4.4.1, which the MSCSE does not have (DGS 2026-09-11).
  const qualifier = program === 'phd';
  if (qualifier && (CORE_TITLE_RE.test(r.title) || findExternalRule(rules.external, university, r.courseId, r.title) !== undefined)) return true;
  if (!isNotreDameInstitution(university) || r.year === undefined || r.courseId.trim() === '') return false;
  const rule = resolveRuleRow(rules, r.courseId, { season: r.season, year: r.year });
  // Notre Dame's own undergraduate coursework can do more than demonstrate a
  // core area: 60000-level courses count in full, and a CSE course below that
  // may count inside §3.2's / §4.2's allowance (DGS 2026-09-11 — "they may
  // count, subject to all other constraints, so they should be listed"). The
  // engine decides which, so the row is offered and the report rules on it.
  return (qualifier && rule?.coreArea !== undefined) || priorNdUndergraduateCanCount({ courseId: r.courseId, credits: r.credits ?? 0, term: { season: r.season, year: r.year }, grade: 'A' } as CourseEntry, rule, program);
}

/** An undergraduate row that cannot matter: unticked and locked in the
 * preview, and never added. */
function isBlockedRow(p: ExternalPreview, rules: Rules, r: PreviewRow, program: Program): boolean {
  return r.level === 'undergraduate' && !isRelevantRow(p.university, rules, r, program);
}

/** A row the READING left out (U3): blocked, and not typed by the student —
 * the rows behind "Show the N courses that were left out" and counted in
 * "(N other courses were read and left out)". A row typed by hand is never
 * tucked away, blocked or not: it stays in sight, with focus in its id box,
 * locked until its title or id makes it relevant (red-team RT-109: "+ Add a
 * row by hand" added a hidden row and raised the left-out count). */
function leftOutRow(p: ExternalPreview, rules: Rules, r: PreviewRow, program: Program): boolean {
  return r.manual !== true && isBlockedRow(p, rules, r, program);
}

/** Why an undergraduate row that cannot matter is not selectable (DGS
 * request 2026-09-06): shown on hover and read to screen readers. */
/** Whether a row still needs its course id typed: a row whose transcript
 * prints the number has it, and a code-less row (CC15) needs none since
 * 2026-12-05 (DGS) — its empty box is saved as "N/A" (`courseEntryOf`). Only
 * a row typed by hand still needs one. */
export function needsCourseId(r: Pick<PreviewRow, 'courseId'> & { codeMissing?: true }): boolean {
  return r.codeMissing !== true && r.courseId.trim() === '';
}
/** The rows "Add N selected" adds: ticked, with a course id (or none printed
 * on the transcript), credits, a grade, a semester and a year — a row missing
 * any of them is skipped, as it always was. */
export function readyToAdd(r: Pick<PreviewRow, 'include' | 'courseId' | 'grade' | 'credits' | 'year'> & { codeMissing?: true; seasonUnread?: true }): boolean {
  return r.include && !needsCourseId(r) && r.grade !== '' && r.credits !== undefined && r.year !== undefined && r.seasonUnread !== true;
}
/** The id a code-less row is saved under when its box is left empty (DGS
 * 2026-12-05): "N/A", which the matching, the review request and the
 * duplicate checks read as "no number" (DGS 2026-11-22). */
export const NO_COURSE_NUMBER_ID = 'N/A';
/** The optional Course id box of a code-less row (W-CL682) and why it is
 * empty, on the box (W-CL683; DGS 2026-12-05 — W-CL407 and W-CL661 before). */
export const CODE_MISSING_PLACEHOLDER = 'optional';
export const CODE_MISSING_NOTE =
  'This transcript prints no course number for this course. You can add it as it is: the DGS rules on a course without a number by its title. If the university’s course catalog or your syllabus gives it a number, you can type it here.';
/** "Is this a transcript at all?" (DGS 2026-10-10, answer 4a; W-CL421): a
 * text PDF with one course-like line, no university named and no GPA or
 * totals — nothing is imported, and the course is typed by hand. */
export function notATranscriptMessage(filename: string): string {
  return `“${filename}” does not look like a transcript: it names no university, prints no GPA or credit totals, and only one line in it reads like a course. Nothing was imported. If it is your transcript, add the course by hand below.`;
}
/** A scan whose scanner embedded its own text (Batch C answer (6), DGS
 * 2026-10-09): the OCR offer beside its preview — the lead (W-CL416), the
 * sentence (W-CL417), the button that keeps the previewed rows and withdraws
 * the offer (W-CL418) — the preview's banner (W-CL419) and each row's ⚠
 * (W-CL420: hover text · screen-reader name). */
export function scannerLayerLead(filename: string): string {
  return `“${filename}” is a scan that carries its scanner’s own reading of the text. `;
}
export const SCANNER_LAYER_OFFER =
  'The rows below were read from that reading — approximate, so every row can be edited and is marked ⚠. You can instead read the page images with the built-in text recognition (OCR), which replaces those rows: ';
export const SCANNER_LAYER_KEEP = 'Keep the rows below';
export const SCANNER_LAYER_BANNER_LEAD = 'Read from the text your scanner embedded in this scan — approximate. ';
export const SCANNER_LAYER_BANNER = 'That text is the scanner’s own recognition, so every row is marked ⚠: check every field against your transcript before adding.';
export const SCANNER_LAYER_ROW_FLAG = 'Read from the scanner’s embedded text — check it carefully';
export const SCANNER_LAYER_ROW_FLAG_NAME = 'read from the scanner’s text';

/** Beside a credits or grade value the OCR numeric correction filled (Batch C
 * answer (4), DGS 2026-10-09): what the scan itself shows (W-CL411), and on
 * hover / to a screen reader what the app made of it (W-CL412). */
export function ocrRawNote(raw: string): string {
  return `scan shows “${raw}”`;
}
export function ocrRawTitle(raw: string): string {
  return `The scan shows “${raw}” here — a letter where a digit or a plus sign belongs — so the box was filled in with what it stands for. Check it against your transcript.`;
}

/** The preview's one line when any row has no course number (W-CL684; DGS
 * 2026-12-05 — W-CL409 and W-CL662 before). */
export function codeMissingHint(n: number): string {
  return `${n === 1 ? 'One course on this transcript has' : `${n} courses on this transcript have`} no course number printed. ${n === 1 ? 'It can' : 'They can'} be added as printed: the DGS rules on a course without a number by its title. If the university’s course catalog or your syllabus gives a number, you can type it in the “Course id” box.`;
}

const BLOCKED_ROW_NOTE =
  'Not selectable: this course is not related to the core-knowledge areas (Alg, OS, Comp Arch — §4.4.1), and undergraduate credits do not transfer (§5.2), so there is nothing to add. If you took it as a graduate student, change “Taken as” to Graduate and it becomes selectable.';

/** Notre Dame's own undergraduate coursework is blocked for a different
 * reason: it is not the transfer rule that stops it but the level (2026-09-11).
 * And an MSCSE student is told nothing about §4.4.1 core knowledge, which
 * belongs to the Ph.D. qualifying examination (DGS 2026-09-11). */

const BLOCKED_MS_ROW_NOTE =
  'Not selectable: undergraduate credits do not transfer (§5.2), so there is nothing this course can count toward in the MSCSE. If you took it as a graduate student, change “Taken as” to Graduate and it becomes selectable.';


/** Which "why is this row locked?" note the preview shows, by transcript and
 * by degree. */
function blockedRowNote(program: Program): string {
  return program === 'mscse' ? BLOCKED_MS_ROW_NOTE : BLOCKED_ROW_NOTE;
}

/** Undergraduate rows (DGS request 2026-09-04): undergraduate credits never
 * transfer (§5.2), so only rows that can matter are offered in the preview —
 * a title matching the §4.4.1 core keywords (algorithms, operating systems,
 * architecture), a course the DGS has already ruled on for this university,
 * or (Notre Dame) a course the Courses tab tags with a core area. Every row
 * is kept: on a MIXED-level transcript (2026-09-05) the others stay visible
 * but unticked, since the student may need to change a level; on a
 * single-level undergraduate transcript they used to be dropped with only a
 * count, and since the blue-team review (2026-10-17, U3) they are kept the
 * same way and tucked behind a toggle in the preview (`tuckIrrelevant`), so
 * a core course under an unusual title can be found — `omitted` counts them
 * for the "all of them were left out" message. */
function keepRelevantRows(
  university: string,
  rules: Rules,
  rows: PreviewRow[],
  mixed: boolean,
  program: Program,
): { rows: PreviewRow[]; omitted: number } {
  const relevant = (r: PreviewRow) => isRelevantRow(university, rules, r, program);
  let omitted = 0;
  for (const r of rows) {
    if (!relevant(r)) {
      r.include = false;
      r.irrelevant = true;
      if (!mixed) omitted += 1;
    }
  }
  return { rows, omitted };
}

/** The prior-university slot rows, previews and per-course verdicts. Since
 * 2026-09-03 these are composed into the single "Transcripts" card by app.ts
 * (one upload home for all four transcripts) and the copy-ready review
 * request lives in app.ts's "Ask the DGS to review" card — ONE button for ND
 * and external courses together. */
export function priorTranscriptSection(args: ExternalCardArgs): (HTMLElement | null)[] {
  const background = args.student.background;
  const slots = previousRowsShown(args.student);
  const changeKey = 'transcripts.background.change';
  const readNote = background && args.student.backgroundRead ? ' (partly read from your transcripts — check it)' : '';
  // The earlier-degrees questions are answered in the opening dialog (DGS
  // 2026-12-08: "complete the question on the 'Before you continue' page
  // without showing the app, and show only the relevant import functions
  // after student 'continue'"): here, the answer on one line with "Change",
  // the rows it needs below, active at once. A record with no answer (a file
  // loaded, an answer a new question left incomplete) says so, and "Answer"
  // asks the questions in a dialog; its rows wait for the answer.
  const backgroundLine = background
    ? el(
        'p',
        { class: 'hint background-line', id: 'earlier-degrees', 'data-key': 'transcripts.background' },
        describeBackground(background) + readNote + ' — ',
        el('span', { class: 'keep-together' }, el('button', { class: 'btn tiny link', 'data-key': changeKey, onclick: () => openBackgroundDialog(args.student, args.update, changeKey) }, 'Change'), '.'),
      )
    : el(
        'p',
        { class: 'hint background-line warn', id: 'earlier-degrees', 'data-key': 'transcripts.background' },
        el('strong', {}, 'Your earlier degrees'),
        ' — not answered yet. They decide which earlier transcripts to add here and how CSE §5.2 applies to them. ',
        el('button', { class: 'btn tiny', 'data-key': 'earlier.answer', onclick: () => openBackgroundDialog(args.student, args.update, 'earlier.answer') }, 'Answer'),
      );
  return [
    backgroundLine,
    // Each Import waits for an earlier-degrees answer (DGS 2026-10-14) —
    // given in the opening dialog since 2026-12-08, so it is there at once.
    ...DEGREE_SLOTS.filter((slot) => slots.includes(slot.level)).map((slot) => slotRow({ ...slot, label: slotLabelFor(slot.level, args.student) }, args, background === undefined)),
    pendingScan ? scanOptInBlock(args) : null,
    ocrBusy ? ocrProgressBlock() : null,
    preview ? previewBlock(args) : null,
  ];
}

/** The Previous rows on the page, in no set order (DEGREE_SLOTS orders
 * them). Which rows this student needs comes from the earlier-degrees answer
 * (DGS 2026-09-22); while it is incomplete, from what is known so far
 * (priorSlotsForDraft, 2026-10-08) — every row until an answer rules it out.
 * A row also stays while its preview is open, and a graduate row while its
 * courses are on file: an answer given meanwhile must not hide a transcript
 * being added, or one added — and its Remove (review of Option 1, 2026-10-08).
 * The MSCSE's undergraduate rows already imported stay in the coursework
 * table, each with its own remove button. */
export function previousRowsShown(student: Student): DegreeLevel[] {
  const held = [preview?.slot, pendingScan?.slot, ocrBusy?.slot, importError?.slot].filter((l): l is DegreeLevel => l !== undefined);
  return previousRowsShownWith(student, held);
}

/** `previousRowsShown` with the rows an import under way holds on the page
 * given (`held`): an open preview's, a scan's awaiting the OCR choice, the
 * row OCR reads into, and a row whose import failed until its message is
 * dismissed (red-team RT-122, 2026-12-11) — an answer given meanwhile must not
 * hide the offer, the reading or its failure (before, the offer stayed under
 * another row, and a failure was filed under a row not drawn). */
export function previousRowsShownWith(student: Student, held: readonly DegreeLevel[]): DegreeLevel[] {
  const answered: DegreeLevel[] = student.background ? priorSlotsFor(student.background, student.program) : priorSlotsForDraft(student.backgroundDraft, student.program);
  return answered.concat(
    (['bachelors', 'masters', 'phd'] as const).filter((l) => !answered.includes(l) && (held.includes(l) || ((l !== 'bachelors' || student.program === 'phd') && coursesInSlot(student, l).length > 0))),
  );
}

/** Whether the Notre Dame transcript can be skipped (DGS 2026-12-08: "Allow
 * students to skip the ND Unofficial PhD transcript. They may want to just
 * check the BS or MS transcripts."): only while a Previous row is on the page.
 * With none — a Notre Dame bachelor's and no graduate degree before this
 * program — it is the one transcript there is, and "Only checking a
 * transcript from another university?" asks about nothing (DGS 2026-12-08:
 * "it cannot be skipped, and it doesn't make sense"). A Skip saved before
 * the answer changed counts for nothing then (app.ts `skipsOf`). */
export function ndTranscriptSkippable(student: Student): boolean {
  return previousRowsShown(student).length > 0;
}

/** One transcript for a 4+1 or 5+1's two degrees, on the Ph.D. (DGS
 * 2026-12-08): the answer says so. */
function oneTranscriptRow(student: Student): boolean {
  const b = student.background ?? student.backgroundDraft;
  return student.program === 'phd' && b?.graduate === 'elsewhere' && samePlaceOf(b) === true && b.oneTranscript === true;
}

/** A row's name (DGS 2026-12-08, "Rename the row"): the Master's row is the
 * 4+1 or 5+1's one transcript when that is what the student has; else the
 * row's own. */
export function slotLabelFor(level: DegreeLevel, student: Student): string {
  if (level === 'masters' && oneTranscriptRow(student)) return 'Previous Bachelor’s and Master’s Transcript (4+1 or 5+1)';
  return DEGREE_SLOTS.find((s) => s.level === level)!.label;
}

/** The Master's row's word on a 4+1 or 5+1 (DGS 2026-12-08): on the Ph.D.,
 * when one transcript covers both degrees — the row named for it, the note
 * says what goes there; on the MSCSE, which has no Undergraduate row,
 * whenever the master's is from the bachelor's university. Undefined
 * otherwise. */
export function combinedTranscriptNote(student: Student): string | undefined {
  const b = student.background ?? student.backgroundDraft;
  if (b?.graduate !== 'elsewhere' || samePlaceOf(b) !== true) return undefined;
  if (student.program === 'phd') {
    return oneTranscriptRow(student)
      ? 'Import the one transcript that covers both degrees. Whether you took each course as an undergraduate or a graduate student is read from it, for you to check.'
      : undefined;
  }
  return 'From the same university as your bachelor’s: import your master’s transcript here — or the one transcript covering both degrees. An undergraduate course counts toward nothing in the MSCSE (CSE §5.2).';
}

function coursesInSlot(student: Student, level: DegreeLevel): CourseEntry[] {
  return student.courses.filter((c) => inSlot(c, level));
}
/** A row this slot's import brought — not the Notre Dame transcript's own
 * transfer-block rows, which an undergraduate block files as bachelor's
 * coursework too (P3-import-1 (b), 2026-10-05) but which that import owns.
 * A course is in the row it was IMPORTED into (DGS 2026-12-08: each
 * transcript one line in its row): a 4+1 transcript's undergraduate rows stay
 * with it in the Master's row — they showed in an Undergraduate row of their
 * own, beside the row named for the one transcript — and its Remove takes
 * them. A row typed in by hand, or saved before imports were marked
 * (2026-10-11), is in the row of its degree level. */
function inSlot(c: CourseEntry, level: DegreeLevel): boolean {
  // Not the Notre Dame transcript's own rows — its transfer block, nor its
  // pre-entry coursework re-filed as prior coursework: the Notre Dame row owns
  // them, and a previous row showing them (with a Remove that deleted them)
  // kept a student's real bachelor's transcript out (review of Option 1,
  // 2026-10-08).
  if (c.origin !== 'transfer' || c.fromNdTranscript === true) return false;
  const into = c.imported?.transcript;
  if (into === 'nd') return false;
  return (into ?? c.degreeLevel) === level;
}

/** One transcript in a row: a university's courses there. */
export interface SlotTranscript {
  /** The name as the import read it (or the student typed it); '' if none. */
  university: string;
  courses: CourseEntry[];
}

/** A row's transcripts, one per university, in the order they were added
 * (DGS 2026-12-08: "Students may submit multiple MS and multiple Undergrad
 * transcripts … I don't want those rare cases to bother other vast majority
 * of the students"). Two spellings are one university when they fold to the
 * same name (normalizeUniversity, the fold the DGS's rules match by) — not
 * by sameUniversity's "one name inside the other", which would make
 * "Purdue University Fort Wayne" a copy of "Purdue University" and an
 * import of one replace the other. */
/** The heading of an open preview, where a preview just opened takes the
 * focus (red-team RT-231, WCAG 2.4.3 and 4.1.3): the Import button that
 * opened it is held while it is open, and nothing else told a screen-reader
 * user the preview was there. */
export const PREVIEW_HEADING_KEY = 'ext.preview.heading';

/** The Import button a row draws, where a closed preview puts the focus back
 * (red-team RT-231): `ext.import.<slot>` while the row is empty, else the one
 * in its "Another … transcript?" fold (slotRow). */
export function slotImportKey(student: Pick<Student, 'courses'>, level: DegreeLevel): string {
  return transcriptsInSlot(student, level).length > 0 ? `ext.another.import.${level}` : `ext.import.${level}`;
}

export function transcriptsInSlot(student: Pick<Student, 'courses'>, level: DegreeLevel): SlotTranscript[] {
  const out = new Map<string, SlotTranscript>();
  for (const c of student.courses) {
    if (!inSlot(c, level)) continue;
    const key = normalizeUniversity(c.institution ?? '');
    const t = out.get(key);
    if (t) t.courses.push(c);
    else out.set(key, { university: c.institution ?? '', courses: [c] });
  }
  return [...out.values()];
}

/** The rows an import from `university` into the `slot` row replaces (DGS
 * 2026-12-08): what an earlier import of the same university brought into
 * that row — a 4+1 transcript's undergraduate rows included — so an updated
 * copy never doubles its courses, as the Notre Dame row's "Import again"
 * replaces its earlier import. Rows typed in by hand stay, as they do there.
 * A row saved before imports were marked (2026-10-11) is the row's by its
 * degree level. Another university's transcript in the row replaces nothing. */
export function replacedByImport(courses: readonly CourseEntry[], slot: DegreeLevel, university: string): CourseEntry[] {
  const key = normalizeUniversity(university);
  if (key === '') return [];
  return courses.filter((c) => inSlot(c, slot) && c.typedByStudent !== true && normalizeUniversity(c.institution ?? '') === key);
}

/** What Add will replace, said in the preview before it (DGS 2026-12-08):
 * the count and the name as the row shows them. */
export function replaceNoteText(student: Pick<Student, 'courses'>, slot: DegreeLevel, university: string): string | undefined {
  const replaced = replacedByImport(student.courses, slot, university);
  if (replaced.length === 0) return undefined;
  const key = normalizeUniversity(university);
  const typedKept = student.courses.some((c) => inSlot(c, slot) && c.typedByStudent === true && normalizeUniversity(c.institution ?? '') === key);
  const n = replaced.length;
  return `Adding replaces the ${n} course${n === 1 ? '' : 's'} imported earlier from ${replaced[0]!.institution}${typedKept ? '; courses you typed in by hand are kept' : ''}.`;
}
function replaceNoteFor(student: Student, p: ExternalPreview): HTMLElement[] {
  const text = replaceNoteText(student, p.slot, p.university.trim());
  return text ? [el('p', { class: 'hint warn replace-note', 'data-key': 'ext.preview.replaces' }, text)] : [];
}

/** The whole record put back as it was (a replacing import's Undo). */
function restoreRecord(s: Student, was: Student): void {
  for (const k of Object.keys(s)) delete (s as unknown as Record<string, unknown>)[k];
  Object.assign(s, structuredClone(was));
}

/** A previous-degree transcript must be OFFICIAL (DGS 2026-09-15: "If the
 * imported transcript has 'unofficial' anywhere, deem it unofficial and
 * reject it"). Only the Notre Dame row takes the unofficial self-service PDF. */
/** Accepted with a warning since 2026-09-17 (DGS): an unofficial transcript
 * lets a student check and simulate their requirements and is accepted for
 * the DGS's or the ADGS's informal review, never for official processing
 * (DGS 2026-10-16: "an unofficial transcript will not be accepted for official
 * processing. It will be accepted for informal review only (by ADGS or
 * DGS)"). Shown on the preview; `unofficialSlotNote` stays on the row after Add. */
export function unofficialWarning(program: Program): string {
  // "May be a false alarm" (DGS 2026-12-05): the reading is the self-check's.
  return `This transcript appears to be marked “unofficial” — the self-check reads that from its wording, so this may be a false alarm. You can use it here to check your requirements and to simulate, and the ${deciderTitle(program)} can review it informally, but an unofficial copy will not be accepted for official processing — transfer credit is processed only on the official transcript, which that university’s registrar sends directly to the Graduate School.`;
}
/** The row's lasting warning while its courses come from an unofficial copy
 * (DGS 2026-10-16) — gone with the rows. */
export function unofficialSlotNote(program: Program): string {
  return `Read as an unofficial copy (this may be a false alarm) — for the ${deciderTitle(program)}’s informal review only; an unofficial copy will not be accepted for official processing until the registrar sends the official transcript to the Graduate School.`;
}
/** "Unofficial" as a description of the TRANSCRIPT — a heading, a watermark
 * word, "this is not an official transcript" — never a grade legend's "UW
 * Unofficial Withdraw" (DGS 2026-09-16: a false rejection). */
export function isUnofficial(lines: readonly string[]): boolean {
  return lines.some((l) => {
    const flat = l.replace(/\s+/g, ' ').trim();
    if (/\bunofficial(ly)?\s+withdr/i.test(flat) || /\bwithdr/i.test(flat)) return false;
    if (/\bnot\s+an?\s+official\s+(transcript|record|copy|document)/i.test(flat)) return true;
    if (/\bunofficial\s+(academic\s+|student\s+|web\s+|copy\s+of\s+(the\s+)?)?(transcripts?|records?|copy|document)\b/i.test(flat)) return true;
    // A bare "UNOFFICIAL" on its own line or as a stamp ("UNOFFICIAL University at Buffalo Transcript").
    return /^\W*unofficial\W*$/i.test(flat) || /^\W*unofficial\b.*\btranscript\b/i.test(flat);
  });
}
/* A bachelor's transcript is read whether or not it says the degree was
 * awarded (DGS 2026-12-05: "Looks like some undergrad transcripts does not
 * list whether and when the degree was awarded … From now on, accept and
 * process any transcripts, whether they say the degree is awarded or not").
 * From 2026-09-11 until then a record listing a course without a final grade
 * was refused as "still in progress" unless it stated the conferral. A row
 * still without a grade is filled in in the preview, or added in progress. */

/** The note beside "Credit system on this transcript" (DGS 2026-10-10, item 3:
 * a system the student picked by hand still said it was "read from how the
 * transcript names its terms"). `read` is what the transcript reader found
 * (W-CL424 keeps its sentence when the menu still says that); a choice the
 * student made says so and what the reader found (W-CL427: quarter or
 * trimester picked by hand; W-CL428: semester picked over a system the reader
 * found). The reader can miss a system, so a choice over "nothing found" says
 * the reader found none, not that the transcript names none. Any non-semester
 * system, or any choice against the reader, is a warning: credits change. */
export function creditSystemNote(read: 'quarter' | 'trimester' | undefined, selected: 'quarter' | 'trimester' | 'semester' | undefined): { text: string; warn: boolean } {
  const chosen = selected === 'quarter' || selected === 'trimester' ? selected : undefined;
  const example = (sys: 'quarter' | 'trimester') => `a 4-credit course counts ${(4 * (creditSystemFactor(sys) ?? 1)).toFixed(2)} Notre Dame credits`;
  if (chosen !== undefined && chosen === read) {
    return { text: ` — read from how the transcript names its terms. Its credits will be converted (${example(chosen)}, §5.2 pro-rata). Change this if the parser misread; the DGS’s ruling for the university overrides it either way.`, warn: true };
  }
  const found = read ? `the parser read ${read} hours` : 'the parser found none on the transcript';
  if (chosen !== undefined) {
    return { text: ` — chosen by you; ${found}. Its credits will be converted (${example(chosen)}, §5.2 pro-rata); the DGS’s ruling for the university overrides your choice.`, warn: true };
  }
  if (read !== undefined) {
    return { text: ` — chosen by you; ${found}. Its credits will be counted as printed; the DGS’s ruling for the university overrides your choice.`, warn: true };
  }
  return { text: ' — change this if your university counts in quarter or trimester hours and the parser did not notice; credits are then converted pro-rata (§5.2).', warn: false };
}

/** The preview's line for a university the DGS gave a credit_factor (DGS
 * 2026-12-05) — W-CL690: what each printed credit is worth, with one of the
 * transcript's own figures worked out ("a 0.5-credit course is 3 Notre Dame
 * credits"). */
export function creditFactorNote(university: string, factor: number, example: number | undefined): string {
  // The worked example is one of the transcript's own non-zero figures, else 1.
  const printed = example !== undefined && example > 0 ? example : 1;
  const nd = exactCredits(printed * factor);
  return `Each credit on this transcript is ${formatCredits(factor)} Notre Dame ${factor === 1 ? 'credit' : 'credits'} — the DGS’s conversion for ${university}: a ${formatCredits(printed)}-credit course is ${formatCredits(nd)} Notre Dame ${nd === 1 ? 'credit' : 'credits'}.`;
}

/** The preview's line for a university the DGS gave a grade_scale (DGS
 * 2026-12-05) — W-CL691: the letters beside the marks are the DGS's table's. */
export function gradeScaleNote(university: string, scale: GradeScale): string {
  return `Each mark is read as a letter by the DGS’s table for ${university} (${gradeScaleText(scale)}); the mark is shown beside its letter. A mark the table does not cover is left for you to choose.`;
}

/** The preview's line for a university whose graduate courses read by a table
 * of their own (`graduate_grade_scale`, DGS 2026-12-07: "Treat XJTU's BS and
 * MS differently. They should take different letter grades."): each table
 * with the level it is for — only the levels of the rows a table filled in
 * (W-CL707, W-CL708). */
export function levelGradeScaleNote(university: string, tables: { graduate?: GradeScale; undergraduate?: GradeScale }): string {
  const { graduate, undergraduate } = tables;
  if (graduate !== undefined && undergraduate !== undefined) {
    return `Each mark is read as a letter by the DGS’s tables for ${university}: for courses taken as a graduate student, ${gradeScaleText(graduate)}; as an undergraduate, ${gradeScaleText(undergraduate)}. The mark is shown beside its letter, and the letter follows “Taken as” if you change it. A mark a table does not cover is left for you to choose.`;
  }
  const one = graduate ?? undergraduate;
  if (one === undefined) return '';
  return `Each mark is read as a letter by the DGS’s table for courses taken as ${graduate !== undefined ? 'a graduate student' : 'an undergraduate'} at ${university} (${gradeScaleText(one)}); the mark is shown beside its letter, and the letter follows “Taken as” if you change it. A mark the table does not cover is left for you to choose.`;
}

/** The note under the preview's name box once a table filled in letters. */
function gradeScaleNoteFor(p: ExternalPreview, rules: Rules): HTMLElement[] {
  const filled = p.rows.filter((r) => r.gradeFromScale);
  if (filled.length === 0) return [];
  const note = (text: string): HTMLElement[] => (text === '' ? [] : [el('p', { class: 'hint', 'data-key': 'ext.preview.gradescale' }, text)]);
  if (!universityGradeScaleByLevel(rules.universities, p.university)) {
    // One table for every row, as before 2026-12-07.
    const scale = universityGradeScale(rules.universities, p.university, 'undergraduate');
    return scale === undefined ? [] : note(gradeScaleNote(p.university, scale));
  }
  const at = (level: PreviewRow['level']) => (filled.some((r) => r.level === level) ? universityGradeScale(rules.universities, p.university, level) : undefined);
  const graduate = at('graduate');
  const undergraduate = at('undergraduate');
  return note(levelGradeScaleNote(p.university, { ...(graduate ? { graduate } : {}), ...(undergraduate ? { undergraduate } : {}) }));
}

/** The course one ready preview row becomes on Add — built field by field
 * from the values the student checked, never by copying the row, so nothing
 * the preview holds besides them reaches the record, its JSON export or its
 * localStorage copy: not the scan's raw readings (`ocrRead`, Batch C answer
 * (4)), and not the scanned-line images, which are not on the row at all
 * (src/ui/scan-strips.ts, answer (5) — tests/scan-strip.test.ts asserts it). */
export function courseEntryOf(r: PreviewRow, p: Pick<ExternalPreview, 'slot' | 'unofficial' | 'creditSystem' | 'creditSystemRead'>, university: string, imported?: { on: string; app: string }): CourseEntry {
  // Where the row came from (DGS 2026-10-11, item 6): typed in the preview,
  // or read from this transcript — with the fields the student changed.
  const changed = changedFields(r);
  const source = r.manual
    ? { typedByStudent: true as const }
    : imported
      ? { imported: { transcript: p.slot, on: imported.on, app: imported.app }, ...(changed.length > 0 ? { changedOnImport: changed } : {}) }
      : {};
  return {
    ...source,
    courseId: canonicalCourseId(r.codeMissing && r.courseId.trim() === '' ? NO_COURSE_NUMBER_ID : r.courseId),
    title: r.title.trim() || undefined,
    credits: r.credits!,
    term: { season: r.season, year: r.year! },
    grade: r.grade as Grade,
    origin: 'transfer',
    institution: university,
    degreeLevel: degreeLevelFor(p.slot, r.level),
    // Notre Dame rows keep their registered level so a later
    // entry-term change can re-file them (prior-nd.ts).
    registeredLevel: isNotreDameInstitution(university) ? r.level : undefined,
    // The emails warn which transcripts were unofficial (DGS 2026-10-03).
    ...(p.unofficial ? { fromUnofficialTranscript: true as const } : {}),
    // The mark as printed, when the student mapped it to a letter (2026-10-03).
    ...(r.rawGrade ? { transcriptMark: r.rawGrade } : {}),
    ...((p.creditSystem === 'quarter' || p.creditSystem === 'trimester') && !isNotreDameInstitution(university)
      ? // Who chose it (DGS 2026-10-10, item 3): the report says "you chose …"
        // rather than "your transcript says …" for a system picked by hand.
        { creditSystem: p.creditSystem, ...(p.creditSystem !== p.creditSystemRead ? { creditSystemChosen: true as const } : {}) }
      : {}),
  };
}

/** One parsed course as a preview row: ticked, the transcript's level or the
 * slot's — or, for a course printed without a number (CC15, DGS 2026-10-09),
 * unticked with an empty id box until the student types one. */
export function previewRowOf(c: ExternalCourseCandidate, slot: DegreeLevel): PreviewRow {
  return {
    include: true,
    courseId: c.courseId,
    title: c.title ?? '',
    credits: c.credits,
    grade: (c.grade ?? '') as Grade | '',
    rawGrade: c.rawGrade,
    season: c.season ?? ('fall' as Season),
    ...(c.season === undefined ? { seasonUnread: true as const } : {}),
    year: c.year,
    lowConfidence: c.lowConfidence,
    ...(c.evidence ? { evidence: c.evidence } : {}),
    ...(c.ocrRead ? { ocrRead: { ...c.ocrRead } } : {}),
    ...(c.codeSuggestion ? { codeSuggestion: c.codeSuggestion } : {}),
    level: c.level ?? slotDefaultLevel(slot),
    levelSource: (c.level ? 'transcript' : 'slot') as PreviewRow['levelSource'],
    ...(c.level ? { registeredLevel: c.level } : {}),
    ...(c.codeMissing ? { codeMissing: true as const } : {}),
  };
}

/** The half of an external import both routes share — the text layer
 * (slotRow) and the OCR opt-in (scanOptInBlock): the parsed rows as preview
 * rows, the "Taken as" pre-fill, the relevance filter and the preview
 * itself. Returns the rows read and kept. (A bachelor's record with a
 * course not yet graded was refused here until DGS 2026-12-05.) */
function previewFromParsed(
  parsed: ExternalParseResult,
  slot: DegreeLevel,
  args: ExternalCardArgs,
  flags: { unofficial: boolean; fromOcr: boolean; scannerLayer?: boolean; ocrReducedPages?: OcrReducedPage[]; ocrTurned?: 0 | 90 | 180 | 270 },
): { mapped: PreviewRow[]; kept: { rows: PreviewRow[]; omitted: number } } {
  const mapped: PreviewRow[] = parsed.courses.map((c) => previewRowOf(c, slot));
  const termPrefill = prefillLevelsByTerm(mapped, slot, parsed.bachelorsNamed === true);
  // The DGS's mark-to-letter table for the university (DGS 2026-12-05) — the
  // table of each row's level (DGS 2026-12-07), so after the levels are set —
  // before the reading is taken, so a letter it gives is the import's, not a change.
  applyGradeScale(mapped, gradeScalesFor(args.rules, parsed.university));
  const mixed = parsed.mixedLevels === true || new Set(mapped.map((r) => r.level)).size > 1;
  const kept = keepRelevantRows(parsed.university ?? '', args.rules, mapped, mixed, args.student.program);
  // What the reader read, as the preview first shows it (item 6, 2026-10-11).
  for (const r of [...mapped, ...kept.rows]) r.read ??= readingOf(r);
  const bachelors = bachelorsForPreview(slot, mixed, parsed.bachelorsConferredOn, termPrefill !== undefined, handSetBachelors(args.student));
  releaseScanStrips(); // an earlier preview's scanned lines go with it (Batch C answer (5))
  preview = {
    ...(flags.unofficial ? { unofficial: true } : {}),
    slot,
    university: parsed.university ?? '',
    ...(flags.fromOcr
      ? // OCR misreads names too — the field stays editable (2026-09-06).
        { fromOcr: true, ...(flags.scannerLayer ? { scannerLayer: true as const } : {}), ...(flags.ocrReducedPages?.length ? { ocrReducedPages: flags.ocrReducedPages } : {}), ...(flags.ocrTurned ? { ocrTurned: flags.ocrTurned } : {}) }
      : {
          // A name read from the transcript is locked; one recovered from an
          // acronym is pre-filled and editable (2026-09-08).
          universityFromTranscript: (parsed.university ?? '') !== '' && parsed.universityGuessed !== true,
          universityGuessed: parsed.universityGuessed,
        }),
    campusSystem: parsed.campusSystem,
    campus: parsed.campus,
    campusFromTranscript: parsed.campus !== undefined,
    conferred: parsed.degreeConferred,
    creditSystem: parsed.quarterSystem ? 'quarter' : parsed.trimesterSystem ? 'trimester' : undefined,
    creditSystemRead: parsed.quarterSystem ? 'quarter' : parsed.trimesterSystem ? 'trimester' : undefined,
    bachelorsConferredOn: parsed.bachelorsConferredOn,
    ...bachelors,
    rows: kept.rows,
    // A single-level transcript's locked rows go behind the toggle (U3).
    ...(mixed ? {} : { tuckIrrelevant: true as const }),
    transferSkipped: parsed.transferRowsSkipped,
    ...(parsed.copyRowsDropped ? { copySkipped: parsed.copyRowsDropped } : {}),
    ...(parsed.nonLatinScript ? { nonLatinScript: true as const } : {}),
    mixedLevels: mixed || undefined,
    termPrefill,
    ...(parsed.printedTotals ? { printedTotals: parsed.printedTotals, allRows: mapped } : {}),
  };
  // The student's own award term re-fills the rows the two-year rule guessed (red-team RT-289).
  relevelGuessedByAward(preview, args.rules, args.student.program);
  return { mapped, kept };
}

/** A transcript with Cyrillic text from which no course could be read
 * (round 5, item 20; DGS 2026-10-14). */
export function nonLatinNoRowsMessage(filename: string): string {
  return `No course could be read from “${filename}”: it has Cyrillic text, and the reader reads Latin-letter course codes only. Add each course by hand in the Coursework card: the code as printed (or in Latin letters) and the English title.`;
}

/** What a text-layer import that read no course does (round 5, item 20;
 * verification, reader-1 to reader-4, 2026-10-14): Cyrillic course codes get
 * their own message — the English OCR would read them no better — and
 * anything else is offered OCR, as before. A Cyrillic letterhead beside
 * Latin codes is not Cyrillic codes. A scanner's own text layer keeps the
 * OCR offer: that layer is another engine's reading, which may have read
 * Latin letters as Cyrillic. */
export function noRowsRoute(parsed: { cyrillicCodes?: true }, scannedTextLayer: boolean): 'cyrillic-codes' | 'offer-ocr' {
  return parsed.cyrillicCodes && !scannedTextLayer ? 'cyrillic-codes' : 'offer-ocr';
}

/** The preview's note on a second copy of the record left out (DGS
 * 2026-12-07; W-CL713): the parser takes a copy only from three repeated rows
 * up, so the count is never one. */
export const copySkippedNote = (n: number): string =>
  `${n} row${n === 1 ? '' : 's'} repeating courses read earlier in this transcript — a second copy of the record, such as its pages printed again in another language — ${n === 1 ? 'was' : 'were'} left out.`;

/** The preview's note on a transcript with Cyrillic text (DGS 2026-10-12). */
export const NON_LATIN_NOTE =
  'This transcript has Cyrillic text. The reader reads Latin-letter course codes only, so courses with Cyrillic codes may be missing below — add each one with “+ Add a row by hand”: the code as printed (or in Latin letters) and the English title.';

/** Read the university's name from the transcript's logo (DGS 2026-12-07:
 * "Like many other transcripts, the university name is shown in the left top
 * corner as an image. When a transcript's university name is not found, can
 * you attempt the OCR additionally to infer the university name?"). Started
 * once the preview of a text-layer import that names no university is on
 * screen, so the preview never waits for it: the text reader (the app's own
 * OCR engine, in this browser) reads the top of page 1, and
 * `universityFromLogoLines` finds the name there. It is filled in only while
 * that preview is still open and its name box still empty — a name the
 * student typed meanwhile is theirs — and then counts as a name typed there
 * would: the DGS's table and rulings for the university apply, and a row a
 * ruling makes relevant is offered ticked. Nothing found, or a browser that
 * cannot run the engine: the box stays for the student, as before. */
function readNameFromLogo(data: ArrayBuffer, p: ExternalPreview, args: ExternalCardArgs): void {
  p.logoNameReading = true;
  void (async () => {
    let name: string | undefined;
    try {
      const { ocrFirstPageTop } = await import('../transcript/ocr.ts');
      const lines = await ocrFirstPageTop(data);
      const { universityFromLogoLines } = await import('../transcript/external.ts');
      name = universityFromLogoLines(
        lines.map((l) => l.text),
        [...args.rules.external, ...args.rules.universities].map((r) => r.university),
      );
    } catch {
      name = undefined;
    }
    p.logoNameReading = undefined;
    if (preview !== p) return; // closed, or another transcript's preview is open
    const box = document.querySelector<HTMLInputElement>('[data-key="ext.preview.university"]');
    if (name === undefined || p.university !== '' || (box !== null && box.value.trim() !== '')) {
      // Nothing to fill in: only the "reading" line goes — a re-render would
      // take the text the student may be typing in the box.
      document.querySelector('[data-key="ext.preview.logoName"]')?.remove();
      return;
    }
    p.university = name;
    p.universityFromLogo = true;
    applyGradeScale(p.rows, gradeScalesFor(args.rules, name));
    // A row the DGS ruled on for this university is relevant now (the
    // import's relevance filter ran without a name).
    let offered = false;
    for (const r of p.rows) {
      if (r.irrelevant && isRelevantRow(name, args.rules, r, args.student.program)) {
        r.include = true;
        r.irrelevant = undefined;
        offered = true;
      }
    }
    if (offered && previewError !== undefined && previewError === p.leftOutNote) previewError = undefined;
    args.render();
  })();
}

function slotRow(slot: { level: DegreeLevel; label: string }, args: ExternalCardArgs, earlierOpen = false): HTMLElement {
  const { student, update, toast, render } = args;
  const have = coursesInSlot(student, slot.level);
  const fileInput = el('input', { type: 'file', accept: '.pdf,application/pdf', class: `hidden external-file-${slot.level}`, 'aria-label': `${slot.label} PDF` });
  const fail = (message: string): void => failSlot(slot.level, message, args);
  // The read's outcome on screen — the preview or the OCR offer — takes the
  // "Reading the transcript…" toast down with it (blue-team review 2026-10-17,
  // U8); a refusal does the same through failSlot.
  // Set as the page starts drawing a read's outcome: a throw after it is
  // the page's, never the PDF's (red-team RT-133).
  let showing = false;
  const show = (): void => {
    args.dismissToast?.();
    showing = true;
    render();
  };
  fileInput.addEventListener('change', async () => {
    const file = (fileInput as HTMLInputElement).files?.[0];
    if (!file) return;
    // One transcript at a time, read in flight included (red-team RT-129):
    // a file delivered while another import is under way is not read.
    if (args.busyNow?.()) {
      (fileInput as HTMLInputElement).value = '';
      toast(busyNote());
      return;
    }
    // The read holds the imports until the PDF is read; one that ends after
    // a Reset, a loaded file or simulation mode writes nothing (RT-114).
    const read = startRead();
    importError = undefined;
    showing = false;
    render(); // every Import and Simulate waits for this read, and says so
    toast('Reading the transcript… (it never leaves this browser)');
    try {
      const { pdfToLinesForImport } = await import('../transcript/pdf.ts'); // pdfjs loads lazily
      // Keep the original bytes: pdfjs consumes the buffer it is given, and a
      // scan goes on to OCR (the student deciding) with the same file.
      const buffer = await file.arrayBuffer();
      const { lines, scannedTextLayer } = await pdfToLinesForImport(buffer.slice(0));
      const unofficial = isUnofficial(lines); // accepted with a warning on the preview (DGS 2026-09-17)
      const { parseExternalTranscript } = await import('../transcript/external.ts');
      // A NOTRE DAME transcript never belongs in a previous-degree row (DGS
      // 2026-09-22, superseding 2026-09-05): insideND prints ONE transcript
      // for every degree the student took here, and the Notre Dame row reads
      // the earlier degrees, their courses and the entry term from it.
      // Accepting it here too listed every earlier course twice.
      const { parseTranscript } = await import('../transcript/parse.ts'); // loads at the click since 2026-10-26
      // Read: the imports are free again, and the outcome below — from here
      // to the preview nothing waits — is drawn only on the page it was read for.
      endRead(read);
      if (!readIsCurrent(read)) {
        render();
        return;
      }
      if (parseTranscript(lines).isNotreDame) return fail(ndInPreviousRow(student));
      // A scan whose scanner embedded its own text (every page one image
      // covering the page, the text invisible over it — Batch C answer (6),
      // DGS 2026-10-09, reversing the 2026-09-06 lock for this case only):
      // that text is another engine's reading, so it is read OCR-grade —
      // every line at SCANNER_LAYER_CONFIDENCE, every row editable and
      // flagged — and OCR is offered beside the preview. The junk-code guard
      // of our own engine's poor lines does not read it (review fix
      // 2026-10-10): it dropped real rows there, which the answer wanted kept.
      const parsed = scannedTextLayer ? parseExternalTranscript(lines, lines.map(() => SCANNER_LAYER_CONFIDENCE), { scannerLayer: true }) : parseExternalTranscript(lines);
      // A course outline or syllabus, not a record (DGS 2026-10-10, answer
      // 4a): said so, nothing imported — and no OCR offer, which would read
      // the same one line.
      if (parsed.notATranscript) return fail(notATranscriptMessage(file.name));
      if (!parsed.hasTextLayer) {
        // A scan or photo: never OCR silently — offer it (DGS decision 2026-09-02).
        pendingScan = { slot: slot.level, buffer, filename: file.name };
        show();
        return;
      }
      const made = previewFromParsed(parsed, slot.level, args, { unofficial, fromOcr: scannedTextLayer, ...(scannedTextLayer ? { scannerLayer: true } : {}) });
      const { mapped, kept } = made;
      if (mapped.length === 0) {
        // No course line in the text layer (DGS 2026-09-16): offer OCR — the
        // text layer may be an image's stray caption, or a layout the parser
        // cannot read that the OCR path can. Same opt-in as a scan — and a
        // scanned PDF whose embedded text gave no course is offered it as the
        // scan it is. Cyrillic course codes are out of scope (DGS 2026-10-12):
        // said so, with where to add the courses (round 5, item 20) — after
        // the empty preview is closed (verification, reader-1).
        preview = undefined;
        releaseScanStrips();
        if (noRowsRoute(parsed, scannedTextLayer) === 'cyrillic-codes') return fail(nonLatinNoRowsMessage(file.name));
        pendingScan = { slot: slot.level, buffer, filename: file.name, reason: scannedTextLayer ? 'scan' : 'no-lines' };
        show();
        return;
      }
      // The scanner's reading is previewed, and OCR offered beside it.
      if (scannedTextLayer) pendingScan = { slot: slot.level, buffer, filename: file.name, reason: 'scanner-layer', layer: lines };
      // Every row left out (the rows themselves stay, behind the toggle — U3).
      if (kept.omitted > 0 && kept.omitted === kept.rows.length) {
        previewError =
          args.student.program === 'phd'
            ? `All ${mapped.length} courses read from this transcript were left out — none matched the Alg / OS / Comp Arch core keywords, and none are in the DGS’s course rules. Courses taken as an undergraduate student do not transfer, whether or not the course itself is a graduate course (§5.2); if a course belongs to a core area under a different title, add it by hand below.`
            : `All ${mapped.length} courses read from this transcript were left out: every one of them was taken as an undergraduate student, and undergraduate credits do not transfer (§5.2), whether or not the course itself is a graduate course. If you took any of them after your bachelor’s degree was awarded, add it by hand below and set “Taken as” to Grad student.`;
        if (preview) preview.leftOutNote = previewError;
      }
      // A university named only in the transcript's logo (DGS 2026-12-07):
      // the text reader reads the top of page 1 for it, with the preview up.
      if (preview && preview.university === '') readNameFromLogo(buffer.slice(0), preview, args);
      args.setFocusAfterRender?.(PREVIEW_HEADING_KEY); // the preview is announced by its heading (RT-231)
      show();
    } catch (err) {
      endRead(read);
      if (!readIsCurrent(read)) {
        render(); // the page moved on: only its buttons are drawn again (RT-114)
        return;
      }
      // The PDF was read, and drawing what it holds failed: said so, with
      // the reload, and the error kept for the console (RT-133).
      if (showing) {
        console.error(err);
        preview = undefined;
        releaseScanStrips();
        pendingScan = undefined;
        failSlot(slot.level, READ_BUT_NOT_SHOWN, args, true);
        return;
      }
      // A reader that could not load because a newer version replaced this
      // page is no fault of the PDF (DGS 2026-12-05, app-updated.ts).
      if (browserTooOldForPdfs()) fail(BROWSER_TOO_OLD_FOR_PDFS);
      else {
        const replaced = await appWasReplaced();
        if (!readIsCurrent(read)) {
          render();
          return;
        }
        if (replaced) failSlot(slot.level, APP_UPDATED_MESSAGE, args, true);
        else if (isPasswordProtected(err)) fail(PASSWORD_PROTECTED_PDF); // RT-118
        else fail('That PDF could not be read (is it a PDF?). Only system-generated PDFs are accepted.');
      }
    } finally {
      (fileInput as HTMLInputElement).value = '';
    }
  });

  // While any preview is open, Import and Remove are inactive and say why on
  // hover / click (DGS request 2026-09-06) — `inactiveButton`, not `disabled`,
  // so the reason can be shown.
  const button = (attrs: Record<string, string | boolean | ((ev: Event) => void)>, label: string): HTMLButtonElement =>
    args.blocked ? inactiveButton(attrs, busyNote(), toast, label) : el('button', attrs, label);
  // The row's Import, in the empty row and in the "Another … transcript?"
  // fold alike. Named for its own row (blue-team B7, 2026-09-18): all four
  // import buttons on this card had the accessible name "Import from PDF",
  // with no aria-label and no enclosing group label, so a screen-reader user
  // reached four identical controls and could not tell which transcript each
  // one wanted. The file inputs behind them were already named. In
  // simulation mode the import is inactive with its own reason (D6), and so
  // it is until the earlier degrees are answered.
  type Attrs = Record<string, string | boolean | ((ev: Event) => void)>;
  const importButton = (attrs: Attrs, label: string): HTMLButtonElement =>
    args.simulation ? inactiveButton(attrs, SIMULATION_IMPORT_NOTE, toast, label) : earlierOpen ? inactiveButton(attrs, EARLIER_DEGREES_FIRST_NOTE, toast, label) : button(attrs, label);
  const pickFile = (): void => {
    // The pdfjs chunk and its worker download while the picker is open
    // (W8, 2026-10-22); pdf-warm.ts is loaded here, not at the top — see
    // the Notre Dame row's button (nd-upload.ts).
    void import('./pdf-warm.ts').then((m) => m.warmTranscriptReader()).catch(() => undefined); // a failure is the change handler's to report
    (fileInput as HTMLInputElement).click();
  };
  // Undo instead of a confirm dialog (usability review 2026-09-05, item 25):
  // everything removed can be put back with one click. Index-preserving
  // (2026-09-06 evening): Undo puts every row back where it was. One
  // transcript at a time (DGS 2026-12-08): the row's other universities stay.
  const removeTranscript = (t: SlotTranscript, focusKey: string, several: boolean): void => {
    const key = normalizeUniversity(t.university);
    const isIt = (c: CourseEntry): boolean => inSlot(c, slot.level) && normalizeUniversity(c.institution ?? '') === key;
    const removed = student.courses.map((c, i) => ({ c, i })).filter(({ c }) => isIt(c));
    const priorBefore = { priorMs: student.priorMs, inferred: student.priorMsInferred, earlier: earlierDegreesState(student) };
    // The bachelor's "Before <semester>" estimate, for Undo (RT-127): put
    // back only over what Remove left, never over a term set since.
    const estimateBefore = { awarded: student.bachelorsAwarded, inferred: student.bachelorsAwardedInferred };
    let estimateLeft: typeof estimateBefore | undefined;
    const sameEstimate = (s: Student, e: typeof estimateBefore): boolean =>
      (s.bachelorsAwarded === undefined ? e.awarded === undefined : e.awarded !== undefined && termIndex(s.bachelorsAwarded) === termIndex(e.awarded)) &&
      JSON.stringify(s.bachelorsAwardedInferred ?? null) === JSON.stringify(e.inferred ?? null);
    // A course that also carried the Notre Dame record's acceptance
    // stays on the record as that transcript's block row (P3-import-1 (c)).
    const restored = removed.map(({ c }) => blockRowBack(c)).filter((c): c is CourseEntry => c !== undefined);
    update((s) => {
      s.courses = [...s.courses.filter((c) => !isIt(c)), ...restored];
      // The estimate goes with the transcript that set it (red-team RT-127;
      // DGS 2026-12-11, question 15: option 1).
      const estimate = bachelorsEstimateAfterRemove(s);
      if (estimate !== undefined) {
        s.bachelorsAwarded = estimate.awarded;
        s.bachelorsAwardedInferred = estimate.inferred;
        estimateLeft = { awarded: estimate.awarded, inferred: estimate.inferred };
      }
      // If "Prior graduate study" was auto-set from a transcript and no
      // graduate transcript remains, undo the inference (2026-09-04).
      if (
        s.priorMsInferred === true &&
        !s.courses.some((c) => c.origin === 'transfer' && (c.degreeLevel === 'masters' || c.degreeLevel === 'phd'))
      ) {
        s.priorMs = 'none';
        s.priorMsInferred = undefined;
      }
      // What this row's transcripts read into a draft answer goes with the
      // last of them (review of Option 1, 2026-10-08).
      if (!s.courses.some((c) => inSlot(c, slot.level))) forgetReadings(s, slot.level);
    }, { quiet: true }); // a removal, and its Undo, finish no step (next-step.ts)
    args.toastWithAction?.(
      // Which university, when the row held several (DGS 2026-12-08).
      `${removed.length} ${slot.label} course${removed.length === 1 ? '' : 's'}${several ? ` from ${t.university || 'another university'}` : ''} removed.`,
      'Undo',
      () =>
        update((s) => {
          s.courses = s.courses.filter((c) => !restored.includes(c));
          for (const { c, i } of removed) s.courses.splice(Math.min(i, s.courses.length), 0, c);
          restorePriorMs(s, priorBefore); // not over an answer given since (red-team RT-128)
          restoreEarlierDegrees(s, priorBefore.earlier); // what Remove forgot (coverage review, 2026-10-08)
          if (estimateLeft !== undefined && sameEstimate(s, estimateLeft)) {
            s.bachelorsAwarded = estimateBefore.awarded;
            s.bachelorsAwardedInferred = estimateBefore.inferred;
          }
        }, { quiet: true }),
      { ttlMs: 20000, focusKey },
    );
  };
  const parts: (Node | string)[] = [el('span', { class: 'slot-label' }, slot.label)];
  const transcripts = transcriptsInSlot(student, slot.level);
  if (transcripts.length > 0) {
    // One line per transcript (DGS 2026-12-08): a single one sits beside the
    // row's name, as it always has; several take a line each under it.
    const several = transcripts.length > 1;
    transcripts.forEach((t, i) => {
      const uni = t.university || 'another university';
      const n = t.courses.length;
      const removeKey = i === 0 ? `ext.remove.${slot.level}` : `ext.another.remove.${slot.level}.${i + 1}`;
      const line: (Node | string)[] = [
        el('span', {}, `${n} course${n === 1 ? '' : 's'} from ${uni} `),
        button(
          {
            class: 'btn tiny',
            'aria-label': `Remove the ${n} ${slot.label} course${n === 1 ? '' : 's'} from ${uni}`,
            'data-key': removeKey,
            onclick: () => removeTranscript(t, removeKey, several),
          },
          'Remove',
        ),
      ];
      if (several) parts.push(el('div', { class: 'slot-line' }, ...line));
      else parts.push(el('span', { class: 'slot-sep', 'aria-hidden': 'true' }, ' — '), el('span', { class: 'slot-actions' }, ...line)); // one group: "Remove" stays with what it removes
      // Not for official processing while the rows come from an unofficial copy (DGS 2026-10-16).
      if (t.courses.some((c) => c.fromUnofficialTranscript === true)) {
        parts.push(el('p', { class: 'hint warn unofficial-note', 'data-key': i === 0 ? `ext.unofficial.${slot.level}` : `ext.another.unofficial.${slot.level}.${i + 1}` }, unofficialSlotNote(student.program)));
      }
    });
    // A second university's transcript — a transfer, a term abroad printed
    // on its own — behind a closed selector (DGS 2026-12-08: the rare case
    // must not bother the students with one transcript per level), open once
    // the row holds two. Its Import is never a Next step: its key does not
    // start "ext.import." (next-step.ts reads the rows by that prefix).
    const noun = slot.level === 'bachelors' ? 'undergraduate' : slot.level === 'phd' ? 'Ph.D.' : oneTranscriptRow(student) ? 'bachelor’s or master’s' : 'master’s';
    parts.push(
      rareFold(
        `ext.another.${slot.level}`,
        `Another ${noun} transcript?`,
        several,
        el(
          'p',
          { class: 'hint another-note' },
          'For a second university — a transfer, or a term abroad printed on its own transcript. An updated copy of a transcript already here replaces it. ',
          importButton({ class: 'btn tiny', 'data-key': `ext.another.import.${slot.level}`, 'aria-label': `Import from PDF — another ${noun} transcript`, /* label first (red-team RT-321, WCAG 2.5.3) */ onclick: pickFile }, 'Import from PDF'),
          fileInput,
        ),
      ),
    );
  } else {
    parts.push(
      el('span', { class: 'slot-sep', 'aria-hidden': 'true' }, ' — '),
      importButton({ class: 'btn', 'data-key': `ext.import.${slot.level}`, 'aria-label': `Import from PDF — ${slot.label}`, /* label first (RT-321) */ onclick: pickFile }, 'Import from PDF'),
      fileInput,
    );
    // The Undergraduate row may be one to skip (DGS 2026-10-27): on the Ph.D.
    // an undergraduate course counts only toward §4.4.1's core knowledge — its
    // credits do not transfer (§5.2), and the preview offers only the rows
    // that can serve an area (keepRelevantRows). The areas are the sheet's.
    if (slot.level === 'bachelors' && student.program === 'phd') {
      const areas = args.rules.coreAreas.map((a) => a.name);
      const named = areas.length <= 1 ? areas.join('') : `${areas.slice(0, -1).join(', ')} or ${areas[areas.length - 1]}`;
      // Skip (DGS 2026-11-07: "Keep pulsing, but allow students to skip the
      // step and move on to the next"): saved on the record, the row is never
      // the highlighted "Next step" again, and the next one is highlighted
      // (next-step.ts `skippedBetween`). The Import stays. Not in simulation
      // mode, where the row's Import is inactive and nothing is highlighted.
      const skipped = student.skippedSteps?.includes('import:bachelors') === true;
      const skip = args.simulation
        ? []
        : skipped
          ? [' ', el('span', { class: 'slot-skipped', 'data-key': 'ext.skipped.bachelors' }, el('strong', {}, 'Skipped'), ' — you can still import it.')]
          : [
              ' ',
              // The row's own `button`: inactive, saying why, while a preview is open.
              button(
                {
                  class: 'btn tiny skip',
                  'data-key': 'ext.skip.bachelors',
                  'aria-label': `Skip the ${slot.label}`,
                  onclick: () => {
                    // The button goes with this render: focus the row's Import
                    // unless the next step takes it.
                    args.setFocusAfterRender?.(`ext.import.${slot.level}`);
                    update((s) => {
                      s.skippedSteps = [...(s.skippedSteps ?? []).filter((id) => id !== 'import:bachelors'), 'import:bachelors'];
                    });
                  },
                },
                'Skip',
              ),
            ];
      parts.push(
        el(
          'p',
          { class: 'hint slot-note', 'data-key': 'ext.optional.bachelors' },
          `You may not need this one: an undergraduate course counts only toward core knowledge (§4.4.1)${named ? ` — ${named}` : ''}. If your bachelor’s had no such course, skip it.`,
          ...skip,
        ),
      );
    }
  }
  // Where the one transcript for a 4+1 or 5+1 goes (DGS 2026-12-08): said on
  // the Master's row while it is still empty.
  const combined = slot.level === 'masters' && have.length === 0 ? combinedTranscriptNote(student) : undefined;
  if (combined) parts.push(el('p', { class: 'hint slot-note', 'data-key': 'ext.combined.masters' }, combined));
  if (importError?.slot === slot.level) {
    parts.push(
      el(
        'div',
        { class: 'import-error', role: 'alert', tabindex: '-1', 'data-key': `ext.error.${slot.level}` },
        el('span', {}, importError.message),
        ' ',
        ...(importError.reload ? [el('button', { class: 'btn tiny', type: 'button', 'data-key': `ext.reload.${slot.level}`, onclick: () => location.reload() }, 'Reload the page'), ' '] : []),
        el(
          'button',
          {
            class: 'btn tiny',
            'aria-label': 'Dismiss this message',
            onclick: () => {
              importError = undefined;
              render();
              document.querySelector<HTMLElement>(`[data-key="ext.import.${slot.level}"]`)?.focus();
            },
          },
          'Dismiss',
        ),
      ),
    );
  }
  return el('div', { class: 'external-slot' }, ...parts);
}

/** The explicit OCR opt-in for a scanned PDF (DGS decision 2026-09-02):
 * system-generated PDFs stay the encouraged path; OCR is approximate,
 * ENGLISH-ONLY, and never runs without the student choosing it. */
function scanOptInBlock(args: ExternalCardArgs): HTMLElement {
  const { render, student } = args;
  const scan = pendingScan!;
  return el(
    'div',
    { class: 'ocr-optin', role: 'note' },
    el(
      'p',
      {},
      scan.reason === 'no-lines'
        ? el('strong', {}, `No course-like lines could be read from “${scan.filename}” — its layout is new to the parser. `)
        : scan.reason === 'scanner-layer'
          ? el('strong', {}, scannerLayerLead(scan.filename))
          : el('strong', {}, `“${scan.filename}” looks like a scanned or photographed transcript. `),
      scan.reason === 'no-lines'
        ? 'You can try the built-in text recognition (OCR) on it instead, which reads the page as an image, or add the courses by hand below (and please tell the DGS which university, so parsing can be improved). OCR: '
        : scan.reason === 'scanner-layer'
          ? SCANNER_LAYER_OFFER
          : 'A scan cannot be read exactly — the reliable route is a system-generated PDF from your university’s portal. You can instead try the built-in text recognition (OCR): ',
      el('strong', {}, 'English-language transcripts only'),
      // "check every field" and "never leaves your browser" are said by the
      // card hint above and the preview heading (trim review 2026-09-18, P-89).
      ', and the result is approximate.',
    ),
    el(
      'div',
      { class: 'save-buttons' },
      // In simulation mode the opt-in is inactive with the imports' reason
      // (D6): the scan was uploaded before the mode (a simulation file loaded
      // over a waiting scan), and OCR would read real data into a plan. Cancel
      // stays active so the waiting scan can be cleared.
      (args.simulation ? (attrs: Record<string, string | boolean | ((ev: Event) => void)>, label: string) => inactiveButton(attrs, SIMULATION_IMPORT_NOTE, args.toast, label) : (attrs: Record<string, string | boolean | ((ev: Event) => void)>, label: string) => el('button', attrs, label))(
        {
          class: 'btn primary',
          'data-key': 'ext.scan.ocr',
          onclick: () => {
            const { slot, buffer } = scan;
            // What a failed attempt gives back (red-team RT-121): the preview
            // of the scanner's own text, with every edit the student made on
            // its rows (they live on the rows), and its message.
            const before = scan.reason === 'scanner-layer' ? { preview, previewError } : undefined;
            const generation = importGeneration;
            pendingScan = undefined;
            // A message from the attempt before goes with this one (the offer
            // comes back beside it when the engine did not download, RT-120).
            if (importError?.slot === slot) importError = undefined;
            // OCR replaces the preview of the scanner's own text (Batch C
            // answer (6)): its rows must not be added beside OCR's.
            if (scan.reason === 'scanner-layer') {
              preview = undefined;
              releaseScanStrips();
              previewError = undefined;
            }
            ocrBusy = { label: 'Starting the text reader', percent: 0, slot };
            render();
            void (async () => {
              try {
                // A chunk that does not load, on a page no deploy replaced, did not download (RT-120).
                const { ocrPdfToLines, lineGeometry } = await import('../transcript/ocr.ts').catch((e: unknown) => {
                  throw ocrDownloadError(e);
                });
                // A copy: the reader may hand its buffer to pdf.js's worker, and
                // the scan is offered again if the engine does not start (RT-120).
                const { lines, pagesRead, pagesTotal, reducedPages, turned, pageImages } = await ocrPdfToLines(buffer.slice(0), (progress) => {
                  ocrBusy = { ...progress, slot };
                  render();
                }, scan.layer);
                const { parseExternalTranscript } = await import('../transcript/external.ts').catch((e: unknown) => {
                  throw ocrDownloadError(e);
                });
                // The words' places across the page go to the reader with the lines, for this reading only (DGS 2026-12-09).
                const parsed = parseExternalTranscript(lines.map((l) => l.text), lines.map((l) => l.confidence), { geometry: lineGeometry(lines) });
                ocrBusy = undefined;
                const unofficial = isUnofficial(lines.map((l) => l.text)); // warned on the preview (DGS 2026-09-17)
                // The page copies are held only beside an open preview (Batch C answer (5)).
                const dropPages = () => emptyPageImages(pageImages);
                if (parsed.looksLikeNotreDame) {
                  dropPages();
                  failSlot(slot, `${ndInPreviousRow(student)} Use the digital PDF from insideND there, not a scan.`, args);
                  return;
                }
                const made = previewFromParsed(parsed, slot, args, { unofficial, fromOcr: true, ocrReducedPages: reducedPages, ocrTurned: turned });
                if (!preview) return; // (previewFromParsed always opens one)
                // The scanned line of each row (Batch C answer (5), DGS
                // 2026-10-09): the part of the page its source lines sit on,
                // held beside the preview's rows — never on them.
                const pageSize = (page: number) => {
                  const img = pageImages.get(page);
                  return img && img.scale > 0 ? { width: img.canvas.width / img.scale, height: img.canvas.height / img.scale } : undefined;
                };
                const regions = new Map<object, StripRegion>();
                parsed.courses.forEach((c, k) => {
                  const region = stripRegion(lines, c.sourceLines, pageSize);
                  const row = made.mapped[k];
                  if (region && row) regions.set(row, region);
                });
                holdScanStrips(preview, pageImages, regions);
                if (parsed.courses.length === 0) {
                  previewError = `OCR finished but found no course-like lines (${pagesRead} of ${pagesTotal} pages read). You can add the courses by hand below.`;
                } else if (pagesTotal > pagesRead) {
                  previewError = `Read the first ${pagesRead} of ${pagesTotal} pages (the reader stops at ${pagesRead}) — later pages must be added by hand.`;
                }
                args.dismissToast?.(); // a plain toast still up ends with the OCR preview (U8)
                args.setFocusAfterRender?.(PREVIEW_HEADING_KEY); // the preview is announced by its heading (RT-231)
                render();
              } catch (e) {
                // Leave a breadcrumb for debugging without surfacing internals.
                console.error('OCR failed:', e);
                ocrBusy = undefined;
                // The OCR engine's files, after an update (DGS 2026-12-05, app-updated.ts).
                const replaced = await appWasReplaced();
                const notDownloaded = !replaced && isOcrDownloadError(e);
                // The student is put back where they were (red-team RT-121): the
                // scanner-layer preview and its edits always — there is no
                // reading to replace them — and the offer when trying again may
                // work (RT-120). Not after a reset of the import state (a new
                // record, a loaded file), nor over anything opened meanwhile.
                if (generation === importGeneration && preview === undefined && pendingScan === undefined) {
                  if (before?.preview) {
                    preview = before.preview;
                    previewError = before.previewError;
                  }
                  if (notDownloaded) pendingScan = scan;
                }
                if (replaced) failSlot(slot, APP_UPDATED_MESSAGE, args, true);
                else if (notDownloaded) failSlot(slot, OCR_NOT_DOWNLOADED, args);
                else failSlot(slot, OCR_CANNOT_RUN, args);
              }
            })();
          },
        },
        'Try OCR (English only)',
      ),
      el('button', { class: 'btn', 'data-key': 'ext.scan.cancel', onclick: () => { pendingScan = undefined; render(); } }, scan.reason === 'scanner-layer' ? SCANNER_LAYER_KEEP : 'Cancel'),
    ),
  );
}

/** Progress line while OCR runs (model load, then page by page). */
function ocrProgressBlock(): HTMLElement {
  const busy = ocrBusy!;
  return el(
    'div',
    { class: 'ocr-progress', role: 'status', 'aria-live': 'polite' },
    el('span', { class: 'spin sm', 'aria-hidden': 'true' }),
    ` ${busy.label}… ${busy.percent}%`,
  );
}

/** One sentence on where the "Taken as" values came from (DGS request
 * 2026-09-06: say how Graduate/Undergraduate were pre-filled, and ask for a
 * check). Three sources, most specific first: the transcript's own markers,
 * the two-year rule (which runs only when the transcript states no level at
 * all — DGS 2026-09-06 evening), the slot. */
export function levelNote(p: Pick<ExternalPreview, 'rows' | 'slot' | 'termPrefill' | 'bachelorsAwarded'>): string {
  const fromTranscript = p.rows.filter((r) => r.levelSource === 'transcript').length;
  const byTerm = p.rows.filter((r) => r.levelSource === 'term').length;
  const byAward = p.rows.filter((r) => r.levelSource === 'award').length;
  const byStudent = p.rows.filter((r) => r.levelSource === 'student').length;
  const parts: string[] = [];
  if (fromTranscript > 0) {
    parts.push(
      `${fromTranscript === p.rows.length ? 'every row' : `${fromTranscript} row${fromTranscript === 1 ? '' : 's'}`} from the level the transcript itself states (a UG/GR column, a “Level” block, or the date your bachelor’s degree was awarded)`,
    );
  }
  if (byTerm > 0 && p.termPrefill) {
    parts.push(
      `${byTerm === p.rows.length ? 'every row' : `${byTerm} row${byTerm === 1 ? '' : 's'}`} by the two-year rule — the transcript does not label them, so courses from ${termLabel(p.termPrefill.graduateFrom)} on (the last two years of the record, ending ${termLabel(p.termPrefill.latest)}) are marked “Grad student” and earlier ones “UG student”`,
    );
  }
  if (byAward > 0 && p.bachelorsAwarded) {
    parts.push(
      `${byAward === p.rows.length ? 'every row' : `${byAward} row${byAward === 1 ? '' : 's'}`} by the bachelor’s award term you set (${termLabel(p.bachelorsAwarded)}) — dated in or before it → “UG student”, later → “Grad student”`,
    );
  }
  // A level the student chose is theirs, not the slot's (red-team RT-126).
  if (byStudent > 0) {
    parts.push(`${byStudent === p.rows.length ? 'every row' : `${byStudent} row${byStudent === 1 ? '' : 's'}`} set by you`);
  }
  const bySlot = p.rows.length - fromTranscript - byTerm - byAward - byStudent;
  if (bySlot > 0) {
    parts.push(`${bySlot === p.rows.length ? 'every row' : `${bySlot} row${bySlot === 1 ? '' : 's'}`} as “${p.slot === 'bachelors' ? 'UG student' : 'Grad student'}” because this is the ${DEGREE_SLOTS.find((sl) => sl.level === p.slot)!.label} row`);
  }
  // No row to describe: no sentence (it was a bare "." — red-team RT-107).
  if (parts.length === 0) return '';
  const text = parts.join('; ');
  return `${text.charAt(0).toUpperCase()}${text.slice(1)}.`;
}

/** "How “Taken as” was filled in: …" and a space before the note's next
 * sentence — nothing when there is no row to describe (red-team RT-107). */
function howFilledIn(p: ExternalPreview): (HTMLElement | string)[] {
  const note = levelNote(p);
  return note === '' ? [] : [el('strong', {}, 'How “Taken as” was filled in: '), note, ' '];
}

/** One row of the preview table. Every control in a row names its row
 * (usability review 2026-09-05, item 5): a screen reader says "Credits for
 * CS 25100", not just "spin button". */
function previewRow(
  p: ExternalPreview,
  r: PreviewRow,
  i: number,
  ctx: { rules: Rules; student: Student; toast: (msg: string) => void; render: () => void; blockedNote: string },
): HTMLElement {
  const { rules, student, toast, render, blockedNote } = ctx;
  // A code-less row (CC15) is named by its title until it has an id.
  const who = () => (r.courseId.trim() ? r.courseId.trim() : r.codeMissing && r.title.trim() ? `“${r.title.trim()}”` : `row ${i + 1}`);
  // An undergraduate row that cannot matter is not selectable (DGS request
  // 2026-09-06): the box is disabled and the row explains why on hover; a
  // change of "Taken as" re-renders, so the box follows the level.
  const blocked = isBlockedRow(p, rules, r, student.program);
  if (blocked) r.include = false;
  // A single-level undergraduate transcript's locked row is behind the
  // "Show the N courses that were left out" toggle (U3).
  const tucked = p.tuckIrrelevant === true && leftOutRow(p, rules, r, student.program) && !p.showOmitted;
  // After a refused Add (U1), a ticked row's empty box is marked until filled.
  const mark = p.markIncomplete === true && r.include;
  const noteId = `ext-row-${i}-note`;
  const idNoteId = `ext-row-${i}-idnote`;
  const cb = el('input', {
    type: 'checkbox',
    'aria-label': `Add ${who()}`,
    'data-key': `ext.row.${i}.include`,
    ...(blocked ? { disabled: 'disabled', 'aria-describedby': noteId, title: blockedNote } : {}),
    onchange: (e) => {
      r.include = (e.target as HTMLInputElement).checked;
      render(); // the Add button's count follows (item 13)
    },
  });
  cb.checked = r.include;
  // The note a locked box's aria-describedby names (DGS 2026-09-06).
  let noteSpan: HTMLElement | null = blocked ? el('span', { id: noteId, class: 'visually-hidden' }, blockedNote) : null;
  // A row is judged again as its id or title is typed (red-team RT-109): it was
  // judged only when something else re-rendered the table, so a core title
  // left a typed row locked and a retitled one stayed ticked. In place — the
  // preview does not re-render on a typed value, so Tab still moves on: a row
  // that stops being blocked is offered ticked, as after "Taken as"; one that
  // becomes blocked is unticked and locked.
  let shownBlocked = blocked;
  const rejudge = (): void => {
    const now = isBlockedRow(p, rules, r, student.program);
    if (now !== shownBlocked) {
      shownBlocked = now;
      r.include = !now;
      const box = cb as HTMLInputElement;
      box.checked = !now;
      box.disabled = now;
      if (now) {
        box.setAttribute('aria-describedby', noteId);
        box.title = blockedNote;
        tr.title = blockedNote;
        tr.classList.add('prior-row', 'blocked-row');
        noteSpan ??= el('span', { id: noteId, class: 'visually-hidden' }, blockedNote);
        box.after(noteSpan);
      } else {
        box.removeAttribute('aria-describedby');
        box.removeAttribute('title');
        tr.removeAttribute('title');
        tr.classList.remove('prior-row', 'blocked-row');
        noteSpan?.remove();
      }
    }
    refreshAddLabels(p);
  };
  // Course number and title as the transcript printed them (DGS request
  // 2026-09-06): fixed for a text-layer import; editable for OCR rows (the
  // reader misreads) and rows typed by hand.
  const locked = !p.fromOcr && !r.manual;
  // …except the id of a course the transcript printed no number for (CC15):
  // an open box, editable for as long as the preview is open — optional since
  // 2026-12-05 (DGS), the row added as "N/A" when it stays empty.
  const idOpen = !locked || r.codeMissing === true;
  const idIn = !idOpen
    ? el('span', { class: 'course-id locked', 'data-key': `ext.row.${i}.id` }, r.courseId)
    : el('input', {
        value: r.courseId,
        class: 'course-id',
        'aria-label': `Course id, ${who()}`,
        'data-key': `ext.row.${i}.id`,
        ...(r.codeMissing ? { placeholder: CODE_MISSING_PLACEHOLDER, title: CODE_MISSING_NOTE, 'aria-describedby': idNoteId } : {}),
        ...(mark && !r.codeMissing && r.courseId.trim() === '' ? { 'aria-invalid': 'true' } : {}), // a hand-typed row ticked without an id (U1)
      });
  if (idOpen) {
    idIn.addEventListener('change', () => {
      r.courseId = (idIn as HTMLInputElement).value;
      if (r.courseId.trim() !== '') idIn.removeAttribute('aria-invalid');
      rejudge(); // the DGS may have ruled on the number (and the Add labels follow)
    });
  }
  // The scan may have printed a letter for a digit in the course number
  // (DGS 2026-10-12, the middle way): the corrected number is offered, not
  // applied — one click puts it in the box; the row stays flagged.
  const suggestion =
    idOpen && r.codeSuggestion !== undefined && r.courseId.trim() !== r.codeSuggestion
      ? el(
          'button',
          {
            type: 'button',
            class: 'btn tiny code-suggestion',
            'data-key': `ext.row.${i}.id.suggestion`,
            title: `The scan may have printed a letter for a digit in “${r.courseId}” — check it against the paper`,
            onclick: () => {
              r.courseId = r.codeSuggestion!;
              render();
              // The button is gone after the render: focus the box it filled.
              document.querySelector<HTMLInputElement>(`[data-key="ext.row.${i}.id"]`)?.focus();
            },
          },
          `Use ${r.codeSuggestion}?`,
        )
      : null;
  const titleIn = locked
    ? el('span', { class: 'course-title locked', 'data-key': `ext.row.${i}.title` }, r.title)
    : el('input', { value: r.title, class: 'course-title', 'aria-label': `Title for ${who()}`, 'data-key': `ext.row.${i}.title` });
  if (!locked)
    titleIn.addEventListener('change', () => {
      r.title = (titleIn as HTMLInputElement).value;
      rejudge();
    });
  // Credits, grade and term are locked too for a text-layer import (DGS
  // request 2026-09-06, second pass) — as printed on the transcript. A value
  // the parser could not read stays an input, or the row could never be
  // completed; OCR and hand-typed rows stay fully editable.
  const lockedText = (cls: string, key: string, text: string | HTMLElement): HTMLElement => el('span', { class: `${cls} locked`, 'data-key': `ext.row.${i}.${key}` }, text);
  // Locked is what the transcript PRINTED, by the reading taken at import —
  // not whatever the cell holds now: a value the student supplied stays a
  // control for as long as the preview is open, as the code-less id box does
  // (red-team RT-282: a chosen letter or typed credits turned to locked text at
  // the next re-render, and the mark the letter was chosen for vanished). A
  // letter from the DGS's table is the table's, locked whenever it was given.
  const was = r.read ?? readingOf(r);
  const creditsLocked = creditsAsPrinted(p, r);
  const gradeLocked = locked && r.grade !== '' && (r.gradeFromScale === true || (was.grade !== '' && was.gradeFromScale !== true));
  let crIn: HTMLElement;
  if (creditsLocked) crIn = lockedText('course-credits', 'credits', `${r.credits} cr`);
  else {
    // The box takes the loader's bound (`previewCreditsRange`): Notre Dame
    // credits up to fifteen (DGS 2026-09-18), a previous university's printed
    // figure up to the reader's ceiling (red-team RT-310, Q2). A value outside
    // it leaves the row incomplete (so it cannot be added) and says why,
    // instead of blanking itself without a word.
    const creditsRange = previewCreditsRange(p.university);
    crIn = el('input', {
      type: 'number',
      min: String(creditsRange.min),
      max: String(creditsRange.max),
      step: '0.5',
      'aria-label': `Credits for ${who()}`,
      'data-key': `ext.row.${i}.credits`,
      value: r.credits !== undefined ? String(r.credits) : '',
      ...(mark && r.credits === undefined ? { 'aria-invalid': 'true' } : {}),
    });
    crIn.addEventListener('change', () => {
      const text = (crIn as HTMLInputElement).value;
      const kept = previewCreditsKept(text, p.university);
      r.credits = kept;
      // A blank box is "not filled in yet", as it always was — only a value
      // the app will not keep is refused out loud.
      if (text.trim() !== '' && kept === undefined) {
        crIn.setAttribute('aria-invalid', 'true');
        toast(inputRefusal(text, creditsRange, 'added'));
      } else {
        crIn.removeAttribute('aria-invalid');
      }
      refreshAddLabels(p); // the Add buttons count complete rows (U1)
    });
  }
  let gradeSel: HTMLElement;
  // A letter from the DGS's table (DGS 2026-12-05) shows the mark it was read
  // from: "A (87)".
  const scaleMark = r.gradeFromScale && r.rawGrade !== undefined ? r.rawGrade : undefined;
  if (gradeLocked) gradeSel = lockedText('course-grade', 'grade', r.grade === 'IP' ? 'In progress' : scaleMark !== undefined ? `${r.grade} (${scaleMark})` : r.grade);
  else {
    gradeSel = el('select', { 'aria-label': `Grade for ${who()}`, 'data-key': `ext.row.${i}.grade`, ...(mark && r.grade === '' ? { 'aria-invalid': 'true' } : {}) });
    gradeSel.append(option('', r.rawGrade ? `choose… (transcript says “${r.rawGrade}”)` : 'choose…', r.grade === ''));
    for (const g of GRADES) gradeSel.append(option(g, g === 'IP' ? 'In progress' : g, r.grade === g));
    gradeSel.addEventListener('change', () => {
      r.grade = (gradeSel as HTMLSelectElement).value as Grade | '';
      // Another letter is the student's own reading of the mark now.
      r.gradeFromScale = undefined;
      if (r.grade !== '') gradeSel.removeAttribute('aria-invalid');
      refreshAddLabels(p);
    });
  }
  if (scaleMark !== undefined) gradeSel.setAttribute('title', `The transcript’s mark ${scaleMark}, read as ${r.grade} by the DGS’s table for this university`);
  // What the scan showed in a credits or grade cell the OCR numeric
  // correction filled (Batch C answer (4), DGS 2026-10-09): beside the value,
  // and named by the box for a screen reader.
  const rawNote = (field: 'credits' | 'grade', box: HTMLElement): HTMLElement | null => {
    const raw = r.ocrRead?.[field];
    if (raw === undefined) return null;
    const id = `ext-row-${i}-${field}-raw`;
    box.setAttribute('aria-describedby', [box.getAttribute('aria-describedby'), id].filter(Boolean).join(' '));
    return el('span', { class: 'ocr-raw', id, title: ocrRawTitle(raw), 'data-key': `ext.row.${i}.${field}.raw` }, ocrRawNote(raw));
  };
  const creditsRaw = rawNote('credits', crIn);
  const gradeRaw = rawNote('grade', gradeSel);
  // On an editable row (OCR, or a letter still to choose) the mark a table
  // letter came from is said under the menu, as the scan's own reading is.
  const scaleNote = scaleMark !== undefined && !gradeLocked ? el('span', { class: 'ocr-raw', 'data-key': `ext.row.${i}.grade.mark` }, `mark ${scaleMark}`) : null;
  // The term: one locked "Fall 2023" when the transcript gave both parts.
  const termLocked = locked && was.year !== undefined && was.seasonUnread !== true && r.year !== undefined && r.seasonUnread !== true;
  // One line only when nothing is left to fill in (DGS bug 2026-09-07): a
  // text-layer row whose credits, grade or year the parser missed renders
  // full-size controls, and the one-line form cannot wrap around them.
  const compactRow = rowIsCompact({ locked, credits: creditsLocked ? r.credits : undefined, grade: gradeLocked ? r.grade : '', year: termLocked ? r.year : undefined, codeMissing: r.codeMissing === true });
  let seasonSel: HTMLElement;
  let yearIn: HTMLElement | null;
  if (termLocked) {
    // The short form in the cell, the full name as the tooltip (DGS 2026-09-07).
    seasonSel = lockedText('course-term', 'season', el('abbr', { class: 'term', title: termLabel({ season: r.season, year: r.year! }) }, termShort({ season: r.season, year: r.year! })));
    yearIn = null;
  } else {
    seasonSel = el('select', { 'aria-label': `Semester for ${who()}`, 'data-key': `ext.row.${i}.season`, ...(r.seasonUnread ? { 'aria-invalid': 'true' } : {}) });
    if (r.seasonUnread) seasonSel.append(option('', 'choose…', true));
    for (const se of SEASONS) seasonSel.append(option(se, seasonName(se), r.seasonUnread !== true && r.season === se));
    seasonSel.addEventListener('change', () => {
      const value = (seasonSel as HTMLSelectElement).value;
      if (value === '') return;
      r.season = value as Season;
      delete r.seasonUnread;
      render();
    });
    // The same floor as every other term year, and no ceiling (DGS
    // 2026-09-18). The old `v > 1900` accepted 1950 and 9999 alike.
    yearIn = el('input', {
      type: 'number',
      min: String(TERM_YEAR_RANGE.min),
      max: String(LAST_YEAR),
      'aria-label': `Year for ${who()}`,
      'data-key': `ext.row.${i}.year`,
      value: r.year !== undefined ? String(r.year) : '',
      ...(mark && r.year === undefined ? { 'aria-invalid': 'true' } : {}),
    });
    yearIn.addEventListener('change', () => {
      const text = (yearIn as HTMLInputElement).value;
      const v = Number(text);
      const keep = inRange(v, TERM_YEAR_RANGE);
      r.year = keep ? v : undefined;
      if (text !== '' && !keep) {
        yearIn!.setAttribute('aria-invalid', 'true');
        toast(inputRefusal(text, TERM_YEAR_RANGE, 'added'));
      } else {
        yearIn!.removeAttribute('aria-invalid');
      }
      refreshAddLabels(p);
    });
  }
  // Taken as (2026-09-05): the level decides Bachelor's vs graduate coursework on add.
  const levelSel = el('select', {
    class: 'row-level',
    'aria-label': `Taken as (level) for ${who()}`,
    title: `Taken as — your status when you took the course, not the course’s level: a graduate-level course taken before your bachelor’s degree was awarded counts as undergraduate coursework${student.program === 'phd' ? ' (§4.4.1 core knowledge only, no transfer credit — §5.2)' : ' (no transfer credit — §5.2)'}`,
    'data-key': `ext.row.${i}.level`,
  });
  // "UG student" / "Grad student" (DGS 2026-09-06 late evening, shortened
  // 2026-09-07): a bare "Undergraduate" next to a 500-level course read as
  // the course's level and confused students; the word "student" says whose
  // status it is.
  levelSel.append(option('undergraduate', 'UG student', r.level === 'undergraduate'), option('graduate', 'Grad student', r.level === 'graduate'));
  levelSel.addEventListener('change', () => {
    r.level = (levelSel as HTMLSelectElement).value as PreviewRow['level'];
    r.levelSource = 'student'; // the student decided — no longer "by the rule"
    // A letter from the DGS's table follows the level's table (DGS 2026-12-07:
    // a university's graduate and undergraduate keys may differ).
    applyGradeScale([r], gradeScalesFor(rules, p.university));
    // A row that becomes relevant is offered ticked, like every other
    // relevant row; one that becomes irrelevant is unticked and locked.
    if (!isBlockedRow(p, rules, r, student.program)) r.include = true;
    render();
  });
  // A locked (text-layer) row is COMPACT (DGS request 2026-09-06, second
  // pass): two lines — tick, number and title; then "4 cr · A · Fall 2023 ·
  // Taken as [level]" — no field labels (the values speak for themselves).
  // Editable rows (OCR, typed by hand) keep their labelled inputs.
  const tr = el(
    'tr',
    {
      class: [r.lowConfidence ? 'ocr-low' : '', blocked ? 'prior-row blocked-row' : '', compactRow ? 'compact' : 'editable'].join(' ').trim(),
      ...(blocked ? { title: blockedNote } : {}),
      ...(tucked ? { hidden: '' } : {}),
    },
    el(
      'td',
      { class: 'cell-check' },
      r.lowConfidence
        ? p.scannerLayer
          ? el('span', { title: SCANNER_LAYER_ROW_FLAG, 'aria-label': SCANNER_LAYER_ROW_FLAG_NAME }, '⚠')
          : el('span', { title: OCR_FLAG_TITLE[r.evidence ?? 'confidence'], 'aria-label': r.evidence ? 'check this row' : 'low OCR confidence' }, '⚠')
        : null,
      cb,
      noteSpan,
      r.codeMissing ? el('span', { id: idNoteId, class: 'visually-hidden' }, CODE_MISSING_NOTE) : null,
    ),
    el('td', { class: 'cell-course', 'data-label': 'Course id' }, idIn, suggestion),
    // (The greyed row + disabled box are the visible cue; the reason is the
    // hover text and the box's aria-describedby — DGS 2026-09-06: no tag.)
    el('td', { class: 'cell-title', 'data-label': 'Title' }, titleIn),
    el('td', { class: `cell-meta${creditsLocked ? ' locked-cell' : ''}`, 'data-label': 'Credits' }, crIn, creditsRaw),
    el('td', { class: `cell-meta${gradeLocked ? ' locked-cell' : ''}`, 'data-label': 'Grade' }, gradeSel, gradeRaw, scaleNote),
    el('td', { class: `cell-meta${termLocked ? ' locked-cell' : ''}`, 'data-label': 'Term' }, seasonSel),
    termLocked ? el('td', { class: 'cell-meta cell-empty', 'data-label': 'Year' }) : el('td', { class: 'cell-meta', 'data-label': 'Year' }, yearIn),
    el('td', { class: 'cell-meta level-cell', 'data-label': 'Taken as' }, levelSel),
    // The scanned line this row was read from (Batch C answer (5), DGS
    // 2026-10-09): at once on a flagged row, behind "show the scanned line"
    // on the others — OCR previews only, and only while the preview is open.
    ((strip) => (strip ? el('td', { class: 'cell-scan', 'data-label': 'Scanned line' }, strip) : null))(scanStripFor(p, r, i, r.lowConfidence === true)),
  );
  return tr;
}

/** "Add N selected courses" counts the rows Add will file (blue-team review
 * 2026-10-17, U1): ticked AND complete. A ticked row still missing a grade,
 * credits, a semester or a year is said beside the count, and Add waits for it instead
 * of dropping it with a four-second toast — the common OCR case, where a
 * number the reader missed left the row out of the record unseen. */
function addLabelOf(p: ExternalPreview): string {
  const ready = p.rows.filter(readyToAdd).length;
  const incomplete = p.rows.filter((r) => r.include && !readyToAdd(r)).length;
  // 'selected' — the word Select all / Select none and the ND preview use (trim review 2026-09-18, P-58).
  return `Add ${ready} selected course${ready === 1 ? '' : 's'}${incomplete > 0 ? ` — ${incomplete} ticked row${incomplete === 1 ? '' : 's'} still need${incomplete === 1 ? 's' : ''} a grade, credits, a semester or a year` : ''}`;
}
/** A field change does not re-render the preview, so the two Add buttons'
 * label is refreshed by hand. */
function refreshAddLabels(p: ExternalPreview): void {
  const label = addLabelOf(p);
  for (const key of ['ext.preview.add', 'ext.preview.add.top']) {
    const b = document.querySelector<HTMLElement>(`[data-key="${key}"]`);
    if (b) b.textContent = label;
  }
}
/** What a ticked row still lacks, for the message that refuses Add (U1) —
 * the semester too, when the reader could not read its season (2026-12-09;
 * red-team RT-106: the message named nothing for such a row). */
export function missingOf(r: Pick<PreviewRow, 'courseId' | 'credits' | 'grade' | 'year'> & { codeMissing?: true; seasonUnread?: true }): string[] {
  return [
    ...(needsCourseId(r) ? ['a course id'] : []),
    ...(r.credits === undefined ? ['credits'] : []),
    ...(r.grade === '' ? ['a grade'] : []),
    ...(r.seasonUnread === true ? ['a semester'] : []),
    ...(r.year === undefined ? ['a year'] : []),
  ];
}

function previewBlock(args: ExternalCardArgs): HTMLElement {
  const { rules, update, toast, render, student } = args;
  const p = preview!;
  const slotLabel = slotLabelFor(p.slot, student);
  const box = el('div', { class: 'transcript-preview' });
  // The rows a single-level undergraduate transcript leaves out (U3): locked
  // rows, kept behind the toggle below the table; the count is live, so a
  // row flipped to "Grad student" leaves it.
  const leftOut = p.tuckIrrelevant ? p.rows.filter((r) => leftOutRow(p, rules, r, student.program)).length : 0;
  // The university name is locked when the transcript supplied it (DGS
  // request 2026-09-06): the DGS's rules key on the name as printed. Only a
  // name the parser could not find (or an OCR guess) is typed by the student.
  const uniLocked = p.universityFromTranscript === true && !p.fromOcr;
  // The Universities tab's row for the name (DGS 2026-12-05).
  const creditFactor = universityCreditFactor(rules.universities, p.university);
  const uniInput = el('input', { value: p.university, list: 'known-universities', 'data-key': 'ext.preview.university', 'aria-describedby': 'ext-university-hint', ...(uniLocked ? { readonly: 'readonly', class: 'locked' } : {}) });
  if (!uniLocked) {
    uniInput.addEventListener('change', () => {
      // Title-Cased on leaving the box (DGS 2026-09-06 evening); matching ignores case.
      const v = canonicalUniversityName((uniInput as HTMLInputElement).value);
      (uniInput as HTMLInputElement).value = v;
      // The DGS's table and credit factor follow the name (DGS 2026-12-05): a
      // name typed or corrected here may be one the Universities tab lists.
      const conversions = (name: string) => [universityGradeScale(rules.universities, name, 'undergraduate'), universityGradeScale(rules.universities, name, 'graduate'), universityCreditFactor(rules.universities, name)];
      const before = conversions(p.university);
      // …and so does what Add would replace (DGS 2026-12-08).
      const replacedBefore = replaceNoteText(student, p.slot, p.university);
      p.university = v;
      const converts = conversions(v).some((c, i) => c !== before[i]);
      if (converts) applyGradeScale(p.rows, gradeScalesFor(rules, v));
      if (converts || replaceNoteText(student, p.slot, v) !== replacedBefore) render();
    });
    uniInput.addEventListener('input', () => {
      if (previewError) {
        previewError = undefined;
        box.querySelector('.import-error')?.remove();
      }
    });
  }
  box.append(
    el('h3', { tabindex: '-1', 'data-key': PREVIEW_HEADING_KEY }, `${slotLabel} — check every line, fix what the parser got wrong, then add`),
    ...(previewError ? [el('div', { class: 'import-error', role: 'alert', tabindex: '-1', 'data-key': 'ext.preview.error' }, previewError)] : []),
    ...(p.fromOcr && p.scannerLayer
      ? [el('div', { class: 'ocr-banner', role: 'note', 'data-key': 'ext.preview.scannerLayer' }, el('strong', {}, SCANNER_LAYER_BANNER_LEAD), SCANNER_LAYER_BANNER)]
      : p.fromOcr
      ? [
          el(
            'div',
            { class: 'ocr-banner', role: 'note' },
            el('strong', {}, 'Read by OCR from a scan — approximate. English transcripts only. '),
            'Check every field against your transcript before adding; rows marked ⚠ were hard to read.',
            ...(p.ocrTurned ? [' ', ocrTurnedNote(p.ocrTurned)] : []),
            ...(p.ocrReducedPages?.length ? [' ', ocrReducedPagesNote(p.ocrReducedPages)] : []),
          ),
        ]
      : []),
    // An updated copy of a transcript already in this row replaces it (DGS
    // 2026-12-08): said before Add, with the count, as the row shows it.
    ...replaceNoteFor(student, p),
    // The DGS's own factor for this university's credits (DGS 2026-12-05,
    // the Universities tab's credit_factor) stands in for the credit-system
    // menu: the sheet has decided, so there is nothing to choose.
    ...(creditFactor !== undefined
      ? [el('p', { class: 'hint quarter-note', 'data-key': 'ext.preview.creditfactor' }, creditFactorNote(p.university, creditFactor, p.rows.find((r) => r.credits !== undefined && r.credits > 0)?.credits))]
      : p.creditSystem !== undefined || !p.fromOcr
      ? [
          (() => {
            // The credit system, read from the transcript and correctable
            // here (quarter 2026-09-11, trimester 2026-09-12 — §5.2:
            // "Credits not earned on the semester system, such as trimester
            // and quarter-hour credits, will be transferred on a pro-rata
            // basis"). A quarter transcript's 4 credits are 2.64 Notre Dame
            // credits, a trimester's 3.52; the DGS's row for the university
            // overrides whatever is chosen.
            // The Graduate School's factors (DGS Handbook §3.14), in code
            // since 2026-10-04 — they were sheet rows from 2026-09-12.
            const factorOf = (sys: 'quarter' | 'trimester') => creditSystemFactor(sys) ?? 1;
            // Short enough to show whole on a 320 px phone (cross-browser
            // review, 2026-10-10: "— counted as printed" / "— converted at
            // 0.66" were cut there); the sentence after the menu gives the
            // effect in credits.
            const at = (sys: 'quarter' | 'trimester') => `(× ${factorOf(sys).toFixed(2)})`;
            const sel = el('select', { 'data-key': 'ext.preview.creditsystem' });
            for (const [value, label] of [
              ['semester', 'Semester hours (as printed)'],
              ['quarter', `Quarter hours ${at('quarter')}`],
              ['trimester', `Trimester hours ${at('trimester')}`],
            ] as const) {
              const o = el('option', { value }, label);
              if ((p.creditSystem ?? 'semester') === value) o.setAttribute('selected', 'selected');
              sel.append(o);
            }
            sel.addEventListener('change', () => {
              const v = (sel as HTMLSelectElement).value;
              p.creditSystem = v === 'quarter' || v === 'trimester' ? v : 'semester';
              render();
            });
            const { text: note, warn } = creditSystemNote(p.creditSystemRead, p.creditSystem);
            return el(
              'p',
              { class: `hint ${warn ? 'warn' : ''} quarter-note` },
              el('label', {}, 'Credit system on this transcript: ', sel),
              note,
            );
          })(),
        ]
      : []),
    // The DGS's mark-to-letter table (DGS 2026-12-05), when it gave a letter.
    ...gradeScaleNoteFor(p, rules),
    ...(p.unofficial ? [el('p', { class: 'hint warn unofficial-note', 'data-key': 'ext.preview.unofficial' }, unofficialWarning(student.program))] : []),
    ...(p.mixedLevels
      ? [
          el(
            'p',
            { class: 'hint warn mixed-note' },
            ...howFilledIn(p),
            '“Taken as” is your status when you took the course, not the course’s level: a graduate-level course (a 500- or 600-level one, say) taken before your bachelor’s degree was awarded still counts as undergraduate coursework. Check every row before adding. ',
            student.program === 'phd'
                ? 'Undergraduate rows: no transfer credit (§5.2); they can only satisfy a core-knowledge area (§4.4.1), and the ones that cannot start unticked. Graduate rows: transfer candidates (§5.2).'
                : 'Undergraduate rows: no transfer credit (§5.2) and nothing else in the MSCSE, so they are not offered. Graduate rows: transfer candidates (§5.2).',
          ),
        ]
      : p.slot === 'bachelors'
        ? [
            el(
              'p',
              { class: 'hint warn' },
              `Courses taken as an undergraduate student do not transfer, whether or not the course itself is a graduate course (§5.2), so ${
                student.program === 'phd'
                  ? 'only courses relevant to the Alg, OS, and Comp Arch core-knowledge areas (§4.4.1) — or already reviewed by the DGS — are shown and added'
                  : 'only Notre Dame coursework that can still count toward the MSCSE is shown and added'
              }${leftOut ? ` (${leftOut} other course${leftOut === 1 ? ' was' : 's were'} read and left out)` : ''}.`,
            ),
          ]
        : // The preview's own heading already says "check every line" (trim review 2026-09-18, P-93).
          [el('p', { class: 'hint level-note' }, ...howFilledIn(p), '“Taken as” is your status at the time, not the course’s level.')]),
    // Cyrillic course codes are out of scope (DGS 2026-10-12): the reader may
    // miss those rows, and the student adds them by hand.
    ...(p.nonLatinScript ? [el('p', { class: 'hint warn', 'data-key': 'ext.nonlatin' }, NON_LATIN_NOTE)] : []),
    ...(p.transferSkipped
      ? [
          el(
            'p',
            { class: 'hint warn' },
            // Since F5 (2026-10-09) the skipped rows may also come from a
            // "Credits/Exemptions" block (Minerva), so the heading is named
            // generically (W-CL372) — and since DGS 2026-12-07 from a term
            // the record says was spent at another school (W-CL720).
            `${p.transferSkipped} row${p.transferSkipped === 1 ? '' : 's'} listed under a transfer-credit or credits/exemptions heading, or in a term taken at another school, ${p.transferSkipped === 1 ? 'was' : 'were'} left out — those courses were taken at another school and belong on that school’s own transcript.`,
          ),
        ]
      : []),
    // A second copy of the record (DGS 2026-12-07; W-CL713): the same
    // courses again, after the first copy — left out, never offered twice.
    ...(p.copySkipped
      ? [el('p', { class: 'hint warn', 'data-key': 'ext.preview.copySkipped' }, copySkippedNote(p.copySkipped))]
      : []),
    // Courses already on the Notre Dame transcript as accepted transfer credit
    // (P3-import-1 (c), 2026-10-05): adding keeps each as one course.
    ...(() => {
      // (A row with no id yet — CC15 — is no course to compare.)
      const onRecord = p.rows.filter((r) => r.courseId.trim() !== '' && blockRowFor(student, { courseId: r.courseId, institution: p.university, origin: 'transfer' } as CourseEntry) !== undefined).map((r) => r.courseId.trim());
      return onRecord.length > 0
        ? [el('p', { class: 'hint on-record-note' }, `${onRecord.join(', ')} ${onRecord.length === 1 ? 'is' : 'are'} already on your Notre Dame transcript as accepted transfer credit — adding keeps each as one course, with that acceptance.`)]
        : [];
    })(),
    // The rows checked against the transcript's own totals (item 11, 2026-10-11).
    ...(() => {
      const m = previewTotalsCheck(p);
      return m.length > 0
        ? [el('div', { class: 'import-warnings totals-check', role: 'note', 'data-key': 'ext.preview.totals' }, el('strong', {}, 'These do not add up — check the rows against your PDF: '), el('ul', {}, ...m.map((x) => el('li', {}, x.message))))]
        : [];
    })(),
    // Courses printed without a number (CC15, DGS 2026-10-09).
    ...(() => {
      const codeless = p.rows.filter((r) => r.codeMissing).length;
      return codeless > 0 ? [el('p', { class: 'hint code-missing-note', 'data-key': 'ext.preview.codeMissing' }, codeMissingHint(codeless))] : [];
    })(),
    el(
      'p',
      { class: 'hint', id: 'ext-university-hint' },
      uniLocked
        ? // Shortened (trim review 2026-09-18, P-88): the locked values show in the rows themselves.
          // "rows missing … cannot be added until you fill them in" (U1): Add
          // waits for a ticked row instead of dropping it.
          'The university name and each course are shown as your transcript prints them and cannot be edited here; only “Taken as” can be changed. Fill in anything the parser could not read (a grade, credits, a semester or a year) — rows missing a grade, credits, a semester or a year cannot be added until you fill them in.'
        : p.universityFromLogo
          ? // Read from the logo by the text reader (DGS 2026-12-07), which
            // misreads letters at times — the student is the one who can tell.
            'This transcript prints its university’s name only in its logo, so the name above was read from the logo by the text reader — check it, and correct it if it is wrong. Grades the parser could not read must be chosen by hand (rows missing a grade, credits, a semester or a year cannot be added until you fill them in).'
          : p.universityGuessed
          ? // The name is nowhere in this transcript's text — it was worked out
            // from an abbreviation (2026-09-08). Say so, since the student is
            // the only one who can tell whether it is right.
            'This transcript does not print its university’s name as text, so the name above was worked out from an abbreviation in it — check it, and correct it if it is wrong. Grades the parser could not read must be chosen by hand (rows missing a grade, credits, a semester or a year cannot be added until you fill them in).'
          : 'The university name is how the DGS’s rules find your courses — use the name as your transcript prints it (pick it from the list if it is there). Grades the parser could not read must be chosen by hand (rows missing a grade, credits, a semester or a year cannot be added until you fill them in).',
    ),
    el('label', { class: 'field' }, el('span', { class: 'label' }, 'University'), uniInput),
    // The name being read from the logo (DGS 2026-12-07); gone when it is in.
    ...(p.logoNameReading ? [el('p', { class: 'hint', role: 'status', 'data-key': 'ext.preview.logoName' }, 'Reading the university’s name from the transcript’s logo… (in this browser — the transcript never leaves it)')] : []),
    // A multi-campus system (DGS 2026-09-12): "University of California" is
    // ten schools, and the rules are keyed on the campus. Required — the
    // Add button refuses until it is chosen; pre-filled when the record
    // named the campus, and always correctable.
    ...(() => {
      const system = p.campusSystem ? MULTI_CAMPUS_SYSTEMS.find((s) => s.system === p.campusSystem) : undefined;
      if (!system) return [];
      const sel = el('select', { 'data-key': 'ext.preview.campus', 'aria-describedby': 'ext-campus-hint', required: 'required' });
      sel.append(option('', 'Choose the campus…', p.campus === undefined));
      for (const cp of system.campuses) sel.append(option(cp.name, cp.full, p.campus === cp.name));
      sel.addEventListener('change', () => {
        const chosen = system.campuses.find((cp) => cp.name === (sel as HTMLSelectElement).value);
        p.campus = chosen?.name;
        p.university = chosen ? chosen.full : system.system;
        p.campusFromTranscript = false;
        if (previewError) previewError = undefined;
        render();
      });
      return [
        el('label', { class: 'field campus-field' }, el('span', { class: 'label' }, `${campusQuestion(system)} (required)`), sel),
        el(
          'p',
          { class: `hint ${p.campus === undefined ? 'warn' : ''} campus-note`, id: 'ext-campus-hint' },
          p.campus === undefined
            ? `Your transcript names only the ${system.system} system, and the course rules are keyed on the campus — choose yours before adding. It becomes the university name above.`
            : p.campusFromTranscript
              ? `Campus read from your transcript. Change it if that is wrong — the university name above follows it.`
              : `The university name above follows this choice.`,
        ),
      ];
    })(),
    // On every graduate-slot preview, whether or not this transcript says
    // anything about the bachelor's (DGS 2026-09-09: also on the prior Ph.D.
    // upload). The term decides which of these courses were taken with
    // graduate student status, so §5.2 needs it here as much as on a Master's
    // transcript; the bachelor's slot is the degree itself and reads its own
    // conferral date.
    ...(p.slot !== 'bachelors'
      ? [
          bachelorsField(p, rules, render, student.program, (term) =>
            // Kept in step with "Your standing" as the student types (DGS
            // 2026-09-13): the record used to change only on Add, which
            // looked like the entry had not taken.
            update((s) => {
              s.bachelorsAwarded = term;
              s.bachelorsAwardedInferred = undefined;
            }),
          ),
        ]
      : []),
  );
  const table = el('table', { class: 'courses stack edit', id: 'ext-preview-rows' });
  table.append(
    el(
      'tr',
      {},
      el('th', { scope: 'col' }, el('span', { class: 'visually-hidden' }, 'Add')),
      el('th', { scope: 'col' }, 'Course id'),
      el('th', { scope: 'col' }, 'Title'),
      el('th', { scope: 'col', abbr: 'Credits' }, 'Cr'),
      el('th', { scope: 'col' }, 'Grade'),
      el('th', { scope: 'col' }, 'Term'),
      el('th', { scope: 'col' }, 'Year'),
      // .level-head: the one header the compact preview shows (DGS 2026-09-07).
      el('th', { scope: 'col', class: 'level-head', title: `Your status when you took the course — not the course’s level. A graduate-level course taken before your bachelor’s degree was awarded still counts as undergraduate coursework${student.program === 'phd' ? ': §4.4.1 core knowledge only, no transfer credit (§5.2).' : ', which brings no transfer credit (§5.2).'}` }, 'Taken as'),
      // The scanned lines' column (Batch C answer (5)) — OCR previews only.
      holdsScanStrips(p) ? el('th', { scope: 'col', class: 'scan-head' }, el('span', { class: 'visually-hidden' }, 'Scanned line')) : null,
    ),
  );
  const blockedNote = blockedRowNote(student.program);
  // A row of a term that does not add up (item 11): marked, and said.
  const doubted = new Set(doubtedTerms(previewTotalsCheck(p)).map((t) => termIndex(t)));
  const rowEls = p.rows.map((r, i) => {
    const row = previewRow(p, r, i, { rules, student, toast, render, blockedNote });
    if (r.year !== undefined && doubted.has(termIndex({ season: r.season, year: r.year }))) {
      row.classList.add('totals-doubt');
      row.querySelector('td:nth-child(2)')?.append(el('span', { class: 'totals-doubt-note' }, `⚠ ${termLabel({ season: r.season, year: r.year })} does not add up: check this row`));
    }
    return row;
  });
  table.append(...rowEls);
  const selectAll = (on: boolean) => {
    for (const r of p.rows) r.include = on && !isBlockedRow(p, rules, r, student.program);
    render();
  };
  const addLabel = addLabelOf(p);
  // One handler for the two Add buttons (U2: Add / Cancel at the top of the
  // preview too, as the Notre Dame preview has had since 2026-10-08 — an OCR
  // preview's rows are ~170 px each, and the only buttons sat under them
  // all). `fromKey` is the button clicked, where the 0-credit dialog returns
  // focus.
  const addSelected = async (fromKey: 'ext.preview.add' | 'ext.preview.add.top'): Promise<void> => {
    const university = p.university.trim();
    // Problems stay on screen, next to what needs fixing (item 6).
    const problem = (message: string, focusKey: string): void => {
      previewError = message;
      render();
      document.querySelector<HTMLElement>(`[data-key="${focusKey}"]`)?.focus();
    };
    if (university === '') {
      problem('Enter the university name — the DGS’s rules match courses by university + course id.', 'ext.preview.university');
      return;
    }
    if (p.campusSystem !== undefined && p.campus === undefined) {
      problem(`Choose the ${p.campusSystem} campus — the course rules are keyed on it, and “${p.campusSystem}” alone names several schools.`, 'ext.preview.campus');
      return;
    }
    // A combined bachelor's + master's record needs the award term (DGS 2026-09-06 evening).
    if (p.bachelorsRequired && p.bachelorsAwarded === undefined) {
      problem('Enter the semester your bachelor’s degree was awarded — required for a combined bachelor’s + master’s transcript: courses dated in or before it count as undergraduate coursework (§5.2).', 'ext.preview.bachelors.year');
      return;
    }
    // A row that cannot matter is never added, however it came to be ticked
    // (DGS 2026-09-06; red-team RT-109: a typed row retitled after it was
    // ticked kept its tick and was saved as undergraduate coursework).
    for (const r of p.rows) if (r.include && isBlockedRow(p, rules, r, student.program)) r.include = false;
    // A ticked row that is not complete holds Add up (blue-team review
    // 2026-10-17, U1) — it used to be skipped, said only in the
    // four-second toast after the preview had closed, so a student who
    // ticked it and read "Add 2" lost it unseen. Its empty boxes are
    // marked, the first is focused, and the rows are named. (A row
    // the student unticks is still simply not added — 2026-09-06.)
    const incomplete = p.rows.map((r, i) => ({ r, i })).filter(({ r }) => r.include && !readyToAdd(r));
    if (incomplete.length > 0) {
      p.markIncomplete = true;
      const name = ({ r, i }: { r: PreviewRow; i: number }) => r.courseId.trim() || (r.title.trim() ? `“${r.title.trim()}”` : `row ${i + 1}`);
      const list = (items: string[]) => (items.length <= 1 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`);
      const details = incomplete.map((x) => `${name(x)} needs ${list(missingOf(x.r))}`).join('; ');
      const first = incomplete[0]!;
      const firstBox = needsCourseId(first.r) ? 'id' : first.r.credits === undefined ? 'credits' : first.r.grade === '' ? 'grade' : first.r.seasonUnread === true ? 'season' : 'year';
      problem(`Fill in what is missing before adding — ${details} — or untick ${incomplete.length === 1 ? 'the row' : 'those rows'}.`, `ext.row.${first.i}.${firstBox}`);
      return;
    }
    const ready = p.rows.filter(readyToAdd);
    if (ready.length === 0) {
      problem('No rows are complete yet — every added row needs credits, a grade, a semester and a year, and a course id unless the transcript prints none.', 'ext.preview.error');
      return;
    }
    previewError = undefined;
    // A row with 0 credits counts toward nothing. The student is asked
    // before it is added, naming the rows (DGS 2026-09-11) — allowed, never
    // silent. It is a 0 the transcript printed (a text-layer row, locked as
    // printed), or one OCR read or the student typed into an editable box (a
    // blank box holds Add up instead — U1). Each is named as the app names a
    // course in words, a course with no number by its title (DGS 2026-12-07),
    // and the advice fits the rows: a printed 0 cannot be retyped, so it is
    // added or unticked (red-team RT-124, 2026-12-11).
    const zeroRows = ready.filter((r) => r.credits === 0);
    if (zeroRows.length > 0) {
      const which = zeroRows.map((r) => courseName({ courseId: r.courseId.trim(), title: r.title })).join(', ');
      const one = zeroRows.length === 1;
      const allPrinted = zeroRows.every((r) => creditsAsPrinted(p, r));
      const yes = await confirmDialog({
        title: `${one ? 'One course has' : `${zeroRows.length} courses have`} 0 credits`,
        body: [
          `${which} ${one ? 'is' : 'are'} about to be added with 0 credits, which counts toward nothing — not the total credits, not the regular-course credits, not any cap.`,
          allPrinted
            ? `Your transcript prints 0 credit hours for ${one ? 'it' : 'them'}. Add ${one ? 'it' : 'them'} anyway, or go back and untick ${one ? 'it' : 'them'}.`
            : 'That usually means the credit-hours column could not be read. Cancel, type the credits from your transcript into those rows, and add them again.',
        ],
        confirmLabel: one ? 'Add it anyway' : 'Add them anyway',
        cancelLabel: allPrinted ? 'Go back' : 'Go back and fix the credits',
        returnFocusKey: fromKey,
      });
      if (!yes) return;
    }
    // (initializer cast: the assignment happens inside the update()
    // closure, which TS's flow analysis can't see from the use below)
    let priorAutoSet = false as 'completed' | 'unfinished' | false;
    let unfinishedLabel = '';
    let merged = 0;
    let refiledToProgram = 0;
    let graduateRows = 0;
    let bachelorsSet: Term | undefined;
    let bachelorsFromTranscript = false;
    let bachelorsBefore: Term | undefined;
    let earlierRead = false as ReadingResult;
    // An updated copy of a transcript already in this row replaces it (DGS
    // 2026-12-08); the record as it was, for the toast's Undo.
    const recordBefore = replacedByImport(student.courses, p.slot, university).length > 0 ? structuredClone(student) : undefined;
    let replacedCount = 0;
    update((s) => {
      const replaced = replacedByImport(s.courses, p.slot, university);
      // The new rows take the earlier ones' place, so the transcript keeps
      // its line in the row; else they go at the end, as always.
      let insertAt = -1;
      if (replaced.length > 0) {
        insertAt = s.courses.findIndex((c) => replaced.includes(c));
        // A course that also carried the Notre Dame record's acceptance goes
        // back to being that transcript's block row, for the new row to take
        // it over below (P3-import-1 (c)), as a Remove does.
        const blocksBack = replaced.map((c) => blockRowBack(c)).filter((c): c is CourseEntry => c !== undefined);
        s.courses = [...s.courses.filter((c) => !replaced.includes(c)), ...blocksBack];
        replacedCount = replaced.length;
      }
      // The bachelor's university, for "same university?" (Option 1):
      // only a university with undergraduate rows and no graduate rows
      // on file from before this import — a master's transcript's own
      // undergraduate rows are no bachelor's transcript, and neither
      // is transfer credit on the Notre Dame record — and only one
      // (review of Option 1, 2026-10-08).
      const earlier = s.courses.filter((c) => c.origin === 'transfer' && !c.fromNdTranscript && !isNotreDameInstitution(c.institution) && c.institution);
      const bachelorsCandidates = [...new Set(earlier.filter((c) => c.degreeLevel === 'bachelors').map((c) => c.institution!))].filter((u) => !earlier.some((c) => c.institution === u && c.degreeLevel !== 'bachelors'));
      const bachelorsAt = s.backgroundDraft?.bachelors === 'elsewhere' && bachelorsCandidates.length === 1 ? bachelorsCandidates[0] : undefined;
      // …and the one graduate university on file, for a bachelor's
      // transcript added after the master's.
      const graduateCandidates = [...new Set(earlier.filter((c) => c.degreeLevel === 'masters' || c.degreeLevel === 'phd').map((c) => c.institution!))];
      const graduateAt = graduateCandidates.length === 1 ? graduateCandidates[0] : undefined;
      const added: CourseEntry[] = [];
      for (const r of ready) {
        const row = courseEntryOf(r, p, university, args.todayIso ? { on: args.todayIso, app: APP_BUILD.commit } : undefined);
        if (row.degreeLevel !== 'bachelors') graduateRows += 1;
        if (insertAt >= 0) s.courses.splice(insertAt++, 0, row);
        else s.courses.push(row);
        added.push(row);
      }
      // The same course already on the record as the Notre Dame
      // transcript's accepted transfer credit: one course, this row,
      // carrying that acceptance (P3-import-1 (c), 2026-10-05) — the attempt
      // the Graduate School could have accepted when this transcript lists
      // the course twice (credit-transfer review 2026-10-28, #22).
      // One row per posting (review of the fixes, 2026-10-29).
      const blocks = s.courses.filter((c) => c.fromNdTranscript === true && c.origin === 'transfer');
      for (const [block, row] of pairBlockRows(added, blocks)) if (absorbBlockRow(s, row, block)) merged += 1;
      // What this transcript settles of the earlier-degrees answer
      // (DGS 2026-10-08, Option 1): a bachelor's there, or a graduate
      // degree there — finished when it says it was conferred, at the
      // bachelor's university when that is known (a bachelor's at Notre
      // Dame, one bachelor's transcript on file, or this transcript's
      // own undergraduate record with its bachelor's conferral).
      if (!isNotreDameInstitution(university)) {
        if (p.slot === 'bachelors') earlierRead = mergeReading(s, readBackgroundFromPriorBachelors(university, graduateAt));
        else {
          const ndBachelors = s.backgroundDraft?.bachelors === 'nd-cse' || s.backgroundDraft?.bachelors === 'nd-other';
          earlierRead = mergeReading(
            s,
            readBackgroundFromPriorGraduate({
              slot: p.slot,
              university,
              ...(p.conferred !== undefined ? { conferred: p.conferred } : {}),
              ...(bachelorsAt ? { bachelorsUniversity: bachelorsAt } : {}),
              ...(ndBachelors ? { bachelorsAtNotreDame: true } : {}),
              ...(p.bachelorsConferredOn !== undefined && p.mixedLevels ? { bachelorsOnThisTranscript: true } : {}),
            }),
          );
        }
      }
      // "Prior graduate study" from the transcript (2026-09-03): a
      // graduate-degree conferral line → completed; a graduate
      // transcript WITHOUT one → "Prior M.S., not completed" plus the
      // standing card's warning (the transcript alone cannot prove
      // completion). Only the untouched default is upgraded — never a
      // student's own choice; touching the dropdown clears the flag.
      // Since 2026-09-05 any GRADUATE row triggers this, whatever the
      // slot (a 4+1's fifth year on an undergraduate transcript).
      if (graduateRows > 0 && s.priorMs === 'none' && s.background === undefined) {
        s.priorMs = p.conferred === true ? 'completed' : 'unfinished';
        s.priorMsInferred = true;
        priorAutoSet = s.priorMs;
      }
      // The bachelor's award term: a value the student gave — here or
      // under Your standing — always applies; one read from this
      // transcript fills the field only while the student has not set
      // it by hand (2026-09-06). Since 2026-09-07 the preview is itself
      // pre-filled from a hand-set term, so this usually writes back
      // the same value: only a REAL change is announced, and only a
      // term that truly came from the transcript is described that way.
      if (p.bachelorsAwarded !== undefined && (p.bachelorsSource === 'student' || s.bachelorsAwarded === undefined || s.bachelorsAwardedInferred !== undefined)) {
        const changed = s.bachelorsAwarded === undefined || termIndex(s.bachelorsAwarded) !== termIndex(p.bachelorsAwarded);
        s.bachelorsAwarded = { ...p.bachelorsAwarded };
        // "…on your transcript from <university>" (DGS 2026-12-05): a name that
        // begins "The" read "on your The University of … transcript".
        s.bachelorsAwardedInferred = p.bachelorsSource === 'student' ? undefined : { how: `the bachelor’s degree conferred ${p.bachelorsConferredOn} on your transcript from ${university}` };
        if (changed) {
          bachelorsSet = s.bachelorsAwarded;
          bachelorsFromTranscript = p.bachelorsSource === 'transcript';
        }
      }
      // A standalone master's transcript says nothing about the
      // bachelor's degree, and the student is not asked (DGS
      // 2026-09-20): it was awarded BEFORE the master's first
      // semester, which is all §5.2 needs — every course on the
      // transcript is dated after it. The record holds the term just
      // before that semester; the page shows "Before <semester>".
      // A term the student set by hand is left alone, and so is one
      // read from a conferral date — a bachelor's transcript's, or the
      // Notre Dame record's: only an earlier "before" estimate gives
      // way (blue/red-team review of Option 1, 2026-10-08).
      // A standalone Ph.D. transcript says the same (coverage review,
      // 2026-10-08: the Ph.D. row left the field empty and "required").
      if (p.slot !== 'bachelors' && !p.bachelorsRequired && p.bachelorsAwarded === undefined && (s.bachelorsAwarded === undefined || s.bachelorsAwardedInferred?.before !== undefined)) {
        const dated = ready.filter((r) => r.year !== undefined).map((r) => ({ season: r.season, year: r.year! }));
        const first = dated.sort(compareTerm)[0];
        const wasBefore = s.bachelorsAwardedInferred?.before;
        // The bachelor's preceded the EARLIEST graduate transcript: a second
        // transcript never moves the estimate later, refiling the first one's
        // courses as taken before the bachelor's (credit-transfer review
        // 2026-10-28, #8 — the import order decided the credit).
        if (first !== undefined && estimateAfterImport(wasBefore, first) !== undefined) {
          s.bachelorsAwarded = termBefore(first);
          s.bachelorsAwardedInferred = { how: `the first semester on your ${p.slot === 'phd' ? 'Ph.D.' : 'master’s'} transcript from ${university}`, before: { ...first } };
          if (wasBefore === undefined || termIndex(wasBefore) !== termIndex(first)) bachelorsBefore = first;
        }
      }
      // A Notre Dame transcript can land in one of these slots as the
      // record of an EARLIER Notre Dame degree (2026-09-05), and such a
      // transcript often carries the current program too. The entry
      // term is what separates the two, so re-file by it here as the
      // Notre Dame slot does — otherwise the student's in-program
      // courses sit as §5.2 transfer candidates until they happen to
      // touch a term field (2026-09-09).
      if (isNotreDameInstitution(university)) {
        refiledToProgram = reclassifyNotreDameCourses(s).toProgram;
      }
      // Read from the record once every row is filed, as the emails
      // read it (verification, transfer-3).
      unfinishedLabel = unfinishedPriorLabel(s);
    });
    const matched = ready.filter((r) => findExternalRule(rules.external, university, r.courseId, r.title)).length;
    const undergraduateRows = ready.length - graduateRows;
    preview = undefined;
    releaseScanStrips();
    withdrawScannerLayerOffer();
    previewError = undefined;
    render();
    const message =
      `Added ${ready.length} course${ready.length === 1 ? '' : 's'} from ${university}` +
        (p.mixedLevels ? ` (${undergraduateRows} undergraduate, ${graduateRows} graduate${ready.some((r) => r.levelSource === 'term') ? ', by the two-year rule where the transcript did not say' : ''})` : '') +
        (matched > 0 ? ` — ${matched} already in the DGS’s course rules` : '') +
        (refiledToProgram > 0
          ? `; ${refiledToProgram} of them are dated from your entry term on, so they are filed as this program's coursework, not as transfer credit`
          : '') +
        (merged > 0 ? `; ${merged === 1 ? '1 of them was' : `${merged} of them were`} already on your Notre Dame transcript as accepted transfer credit, so each is kept as one course` : '') +
        '.' +
        (priorAutoSet === 'completed'
          ? ' Prior graduate study was set to “Completed prior M.S. or Ph.D.” from the conferral line on your transcript — if that’s wrong, change it in the earlier-degrees questions in the Transcripts card.'
          : priorAutoSet === 'unfinished'
            ? // The label the emails print (program-history.ts): a Ph.D. transcript
              // is an unfinished Ph.D., not "Prior M.S." (round 5, item 13).
              ` Prior graduate study was set to “${unfinishedLabel}” — no degree-conferral line was found on your transcript; if you did earn the degree, say so in the earlier-degrees questions in the Transcripts card.`
            : '') +
        (bachelorsSet
          ? ` “Bachelor’s degree awarded” was set to ${termLabel(bachelorsSet)}${bachelorsFromTranscript ? ' from the conferral date on your transcript' : ''} — check it under Your standing.`
          : bachelorsBefore
            ? ` “Bachelor’s degree awarded” reads “Before ${termLabel(bachelorsBefore)}”, the first semester on this transcript — set the exact semester under Your standing if you know it.`
            : '') +
        // Option 1 (DGS 2026-10-08): the earlier-degrees answers it filled in.
        (earlierRead === 'disagree' ? ' Your transcripts disagree about your earlier degrees — answer those questions in the Transcripts card.' : earlierRead ? ' Your earlier degrees were partly filled in from it — check them in the Transcripts card.' : '');
    if (replacedCount > 0 && recordBefore !== undefined && args.toastWithAction) {
      const was = recordBefore;
      args.toastWithAction(
        `${message} The ${replacedCount} course${replacedCount === 1 ? '' : 's'} imported earlier from ${university} ${replacedCount === 1 ? 'was' : 'were'} replaced.`,
        'Undo',
        // The record as it was before this Add — the earlier import back,
        // and whatever this one set from it (Undo instead of a confirm
        // dialog, usability review 2026-09-05, item 25; the whole record, as
        // a file load's Undo puts it back, U23).
        () => update((s) => restoreRecord(s, was), { quiet: true }),
        { ttlMs: 20000, focusKey: `ext.remove.${p.slot}` },
      );
    } else toast(message);
  };
  const cancel = (): void => {
    // The Cancel button goes with the preview: the focus goes back to the
    // row's Import (red-team RT-231), not to the page's top — or to its
    // fold's summary, when the student closed the fold meanwhile.
    const opener = slotImportKey(student, p.slot);
    const fold = document.querySelector<HTMLDetailsElement>(`details[data-key="rare.ext.another.${p.slot}"]`);
    args.setFocusAfterRender?.(opener.startsWith('ext.another.') && fold?.open === false ? `rare.ext.another.${p.slot}.summary` : opener);
    preview = undefined;
    releaseScanStrips();
    withdrawScannerLayerOffer();
    previewError = undefined;
    render();
  };
  box.append(
    // Add / Cancel at the top too (U2) — the same actions as at the foot.
    el(
      'div',
      { class: 'save-buttons preview-top-actions' },
      el('button', { class: 'btn primary', 'data-key': 'ext.preview.add.top', onclick: () => void addSelected('ext.preview.add.top') }, addLabel),
      el('button', { class: 'btn', 'data-key': 'ext.preview.cancel.top', onclick: cancel }, 'Cancel'),
    ),
    el(
      'p',
      { class: 'select-links' },
      el('button', { class: 'btn tiny', 'data-key': 'ext.preview.all', onclick: () => selectAll(true) }, 'Select all'),
      ' ',
      el('button', { class: 'btn tiny', 'data-key': 'ext.preview.none', onclick: () => selectAll(false) }, 'Select none'),
    ),
    table,
    // The rows a single-level undergraduate transcript left out (U3), behind
    // the toggle the Notre Dame preview uses for its unticked rows.
    leftOut > 0
      ? el(
          'p',
          { class: 'select-links' },
          el(
            'button',
            {
              class: 'btn tiny',
              'data-key': 'ext.preview.omitted.toggle',
              'data-own-expanded': '',
              'aria-expanded': p.showOmitted ? 'true' : 'false',
              'aria-controls': 'ext-preview-rows',
              onclick: () => {
                p.showOmitted = !p.showOmitted;
                args.setFocusAfterRender?.('ext.preview.omitted.toggle');
                render();
              },
            },
            `${p.showOmitted ? 'Hide' : 'Show'} the ${leftOut === 1 ? '1 course' : `${leftOut} courses`} that ${leftOut === 1 ? 'was' : 'were'} left out`,
          ),
        )
      : '',
  );
  box.append(
    el('button', {
      class: 'btn tiny',
      'data-key': 'ext.preview.addRow',
      onclick: () => {
        p.rows.push({ include: true, courseId: '', title: '', credits: 3, grade: '', season: 'fall', year: undefined, level: slotDefaultLevel(p.slot), levelSource: 'slot', manual: true });
        render();
        document.querySelector<HTMLElement>(`[data-key="ext.row.${p.rows.length - 1}.id"]`)?.focus();
      },
    }, '+ Add a row by hand'),
  );
  box.append(
    el(
      'div',
      { class: 'save-buttons' },
      el('button', { class: 'btn primary', 'data-key': 'ext.preview.add', onclick: () => void addSelected('ext.preview.add') }, addLabel),
      el('button', { class: 'btn', 'data-key': 'ext.preview.cancel', onclick: cancel }, 'Cancel'),
    ),
    // "Does this look wrong?" for the reader (DGS 2026-10-11, item 18): the
    // message is built when clicked, so it carries the edits made so far.
    ...readerProblemLink('ext.preview.problem', () => ({
      which: slotLabelFor(p.slot, student),
      university: p.university.trim(),
      readBy: p.fromOcr ? (p.scannerLayer ? 'the scanner’s own text layer' : 'text recognition (OCR) of a scan') : 'the PDF’s text',
      rowsRead: p.rows.filter((r) => !r.manual).length,
      rowsTicked: p.rows.filter((r) => r.include).length,
      rowsTyped: p.rows.filter((r) => r.manual).length,
      changed: p.rows
        .filter((r) => !r.manual && changedFields(r).length > 0)
        .map((r) => ({ read: [r.read!.course, r.read!.title, String(r.read!.credits ?? ''), `${seasonName(r.read!.season)} ${r.read!.year ?? ''}`, r.read!.grade || '(none)'], fields: changedFields(r).map((f) => FIELD_WORD[f]) })),
    }), args.checkedWith, deciderContact(student.program)),
  );
  return box;
}

/** The preview checked against the transcript's own totals (DGS 2026-10-11,
 * item 11): every row read, with the student's corrections, and the rows they
 * typed for a term. */
function previewTotalsCheck(p: ExternalPreview): TotalsMismatch[] {
  if (!p.printedTotals) return [];
  // The level the transcript registers the row at (registeredLevel), as the
  // registrar's totals count it; else the row's own.
  const toRow = (r: PreviewRow): CheckedRow | undefined => (r.year !== undefined && r.credits !== undefined ? { term: { season: r.season, year: r.year }, credits: r.credits, grade: r.grade, level: r.registeredLevel ?? r.level } : undefined);
  const typed = p.rows.filter((r) => r.manual).map((r) => {
    const c = toRow(r);
    return c ? { ...c, typed: true } : undefined;
  });
  return checkTotals([...(p.allRows ?? []).map(toRow), ...typed], p.printedTotals);
}

/** The ⚠'s words on a scanned row, by why it is flagged (item 13, 2026-10-11). */
const OCR_FLAG_TITLE: Record<'confidence' | 'credits' | 'mark' | 'totals' | 'code', string> = {
  confidence: 'OCR read this line poorly — check it carefully',
  credits: 'No other row of this transcript has this credit value — check it against the scan',
  mark: 'The grade cell holds a number or a stray sign, not a grade — check it against the scan',
  totals: 'This term’s rows do not add up to the transcript’s own totals — check it against the scan',
  code: 'The course number may have a letter where the scan meant a digit — check it against the scan',
};

/** The preview's "Did the reader get this transcript wrong?" link — a mailto
 * to the DGS (src/ui/report-problem.ts), its message built at the click.
 * Shared with the Notre Dame preview. Nothing when the DGS's address in the
 * rules sheet is unusable. */
export function readerProblemLink(key: string, problem: () => TranscriptProblem, checkedWith: string | undefined, to: Contact, editable = true): HTMLElement[] {
  if (transcriptProblemHref(problem(), checkedWith ?? '', to) === undefined) return [];
  const a = el(
    'a',
    {
      href: '#',
      'data-key': key,
      // Built when clicked: the rows may have been corrected since the render.
      onclick: () => {
        a.setAttribute('href', transcriptProblemHref(problem(), checkedWith ?? '', to) ?? '#');
      },
    },
    editable ? 'tell the DGS' : 'Tell the DGS',
  );
  return [
    editable
      ? el('p', { class: 'hint reader-problem' }, 'Did the reader get this transcript wrong? Correct the rows above, then ', a, ' — the email names the university and the shape of each row you changed, never your courses or grades.')
      : el('p', { class: 'hint reader-problem' }, 'Did the reader get this transcript wrong? ', a, ' — the email gives the counts of rows read and ticked, never your courses or grades.'),
  ];
}


/** The preview's "Bachelor's degree awarded" control (DGS 2026-09-06 evening):
 * season + year, pre-filled from the transcript's conferral date, required for
 * a combined record. A change re-fills every row's "Taken as" by the term. */
function bachelorsField(p: ExternalPreview, rules: Rules, render: () => void, program: Program, sync?: (term: Term | undefined) => void): HTMLElement {
  const yearInput = el('input', {
    type: 'number',
    min: String(BACHELORS_YEAR_RANGE.min),
    max: String(LAST_YEAR),
    'aria-label': 'Bachelor’s degree awarded — year',
    'aria-describedby': 'ext-bachelors-hint',
    'data-key': 'ext.preview.bachelors.year',
    value: p.bachelorsAwarded ? String(p.bachelorsAwarded.year) : '',
    ...(p.bachelorsRequired ? { required: 'required', 'aria-required': 'true' } : {}),
  });
  const seasonSel = el('select', { 'aria-label': 'Bachelor’s degree awarded — semester', 'data-key': 'ext.preview.bachelors.season' });
  for (const se of SEASONS) seasonSel.append(option(se, seasonName(se), (p.bachelorsAwarded?.season ?? 'spring') === se));
  const apply = (): void => {
    const raw = (yearInput as HTMLInputElement).value;
    const year = Number(raw);
    // This is the SECOND "Bachelor's degree awarded — year" box (the other is
    // on the standing card) and it writes the same field of the record through
    // `sync`, so it takes the same range (interface review R1, 2026-09-18).
    // The guard here was `>= 1970` with no upper bound, which accepted 9999 —
    // and 9999 dates every row of the transcript "before the award", so every
    // imported course was re-levelled to undergraduate.
    const keep = raw !== '' && inRange(year, BACHELORS_YEAR_RANGE);
    if (raw !== '' && !keep) {
      previewError = inputRefusal(raw, BACHELORS_YEAR_RANGE);
      yearInput.setAttribute('aria-invalid', 'true');
      render();
      return;
    }
    yearInput.removeAttribute('aria-invalid');
    p.bachelorsAwarded = keep ? { season: (seasonSel as HTMLSelectElement).value as Season, year } : undefined;
    p.bachelorsSource = 'student';
    relevelByAward(p, rules, program);
    previewError = undefined;
    // `sync` writes the record and renders the whole page (the preview with it).
    if (sync) sync(p.bachelorsAwarded);
    else render();
  };
  yearInput.addEventListener('change', apply);
  seasonSel.addEventListener('change', () => {
    if ((yearInput as HTMLInputElement).value !== '') apply();
  });
  // What undergraduate coursework can still do, by degree: for a Ph.D.
  // student §4.4.1 core knowledge; for an MSCSE student nothing at all,
  // because the qualifying examination is not theirs (DGS 2026-09-11).
  const ugTail = program === 'phd' ? ': no transfer credit, core knowledge only (§5.2, §4.4.1).' : ', which brings no transfer credit (§5.2).';
  const hint =
    p.bachelorsAwarded && p.bachelorsSource === 'student'
      ? `The same value as “Bachelor’s degree awarded” under Your standing — changing it here changes it there.${p.bachelorsConferredOn ? ` This transcript says a bachelor’s degree was conferred ${p.bachelorsConferredOn}; correct it here only if that is the right term.` : ''} Courses dated in or before it count as undergraduate coursework${ugTail}`
      : p.bachelorsAwarded && p.bachelorsSource === 'transcript'
      ? `Read from your transcript (bachelor’s degree conferred ${p.bachelorsConferredOn}) — check it. Courses dated in or before this term count as undergraduate coursework${ugTail}`
      : p.bachelorsRequired
        ? `Required for a combined bachelor’s + master’s record: enter the semester your bachelor’s degree was awarded. Courses dated in or before it count as undergraduate coursework${ugTail.replace(/\.$/, '')}; changing it re-fills “Taken as” for every row.`
        : p.slot === 'masters'
          // A standalone master's transcript (DGS 2026-09-20): not required —
          // left blank, the award reads "Before <first semester on it>".
          ? 'Optional — left blank, your bachelor’s degree counts as awarded before the first semester on this transcript, which is all §5.2 needs; set the exact semester if you know it.'
          : 'Required — the semester your bachelor’s degree was awarded; courses dated in or before it count as undergraduate coursework (§5.2).';
  return el(
    'div',
    { class: 'field bachelors-field' },
    // Required everywhere since 2026-09-07 (DGS); only the Add-blocking is
    // specific to a combined bachelor's + master's record.
    el('span', { class: 'label' }, p.slot === 'masters' && !p.bachelorsRequired ? 'Bachelor’s degree awarded' : 'Bachelor’s degree awarded (required)'),
    el('div', { class: 'pair' }, seasonSel, yearInput),
    el('p', { class: 'hint', id: 'ext-bachelors-hint' }, hint),
  );
}
