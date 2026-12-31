// Best-effort parser for transcripts from OTHER universities (feature decision
// 2026-09-01). Layouts vary wildly across institutions, so this extracts
// CANDIDATE course rows for the student to correct and confirm — nothing is
// added without their review, and unmatched grades must be chosen by hand.
// System-generated PDFs are read exactly; a PDF with no text layer is offered
// the opt-in English-only OCR instead (decision 2026-09-02; src/transcript/ocr.ts).
import { checkTotals, type PrintedTotals } from './totals-check.ts';
import { joinSpacedSubject } from '../data/assemble.ts';
import { expandInstitutionAbbreviations, isJohnsHopkins, normalizeUniversity } from '../data/external.ts';
import { sliceWhole } from '../data/unicode.ts';
import { termIndex, termOfDate } from '../engine/term.ts';
import type { Grade, Season } from '../engine/types.ts';
import { looksLikeNotreDameTranscript } from './nd-markers.ts';
import { resolveCampus } from './campus.ts';
import { examCopies } from './ocr-exam.ts';
import { memoRowTerm, readMarksMemo } from './marks-memo.ts';
import type { LineGeometry } from './ocr-lines.ts';
import { MONTHS, dateOnLine } from './parse.ts';
import { type RowsRead, withSignedFigures, withoutSigns } from './raised-signs.ts';

export interface ExternalCourseCandidate {
  /** The course number as printed — `''` when `codeMissing`. */
  courseId: string;
  /** CC15 (DGS 2026-10-09, transcript accuracy program Batch C): the
   * transcript prints course NAMES and no course numbers (Chinese and
   * Egyptian statements, the CHESICC report, Evergreen's credit
   * breakdown). The row is imported with an EMPTY course id the student
   * must type before it can be added; `courseId` is then `''`, never a
   * made-up number, and the course stays "not yet reviewed by the DGS"
   * until an ExternalCourses row matches the id the student typed. */
  codeMissing?: true;
  title?: string;
  credits?: number;
  /** Mapped app grade when the transcript's token is unambiguous; otherwise
   * undefined and `rawGrade` holds what was printed (student must choose). */
  grade?: Grade;
  rawGrade?: string;
  year?: number;
  /** The season of the nearest term header (2026-09-05) — the preview's
   * Term column starts from it instead of always "Fall". */
  season?: Season;
  /** OCR only: the source line read below the confidence floor — the preview
   * marks the row so the student checks it against the paper. Also set on a
   * row whose credits or grade the parser corrected (`ocrRead`), and on the
   * cell evidence below (`evidence`). */
  lowConfidence?: boolean;
  /** OCR only (DGS 2026-10-11, item 13): why a row the engine read with
   * confidence is flagged all the same — `credits`, a credit value no other
   * row of the document has; `mark`, a mark that is not a grade the app
   * reads and has a digit or a stray sign in it; `totals`, a term whose rows
   * do not add up to the transcript's own totals. The engine's confidence misses a confident
   * misread; these facts of the document do not. */
  evidence?: 'credits' | 'mark' | 'totals' | 'code';
  /** OCR only (Batch C answer (4), DGS 2026-10-09): the scan's OWN reading of
   * a cell the parser corrected from an unambiguous letter-for-digit shape —
   * credits "3.O" read as 3.0, a grade "Bt" read as B+ (`ocrCellCorrection`).
   * The preview shows it beside the corrected value and the row stays
   * flagged; it is never saved with the course. */
  ocrRead?: { credits?: string; grade?: string };
  /** OCR or a scanner's layer only (DGS 2026-10-12: "I'll follow your
   * suggestions" — the middle way): the course number as it would read with
   * its digit look-alikes put back ("PHYS 1O1" → "PHYS 101"). Never applied
   * by the reader: the preview offers it beside the code as read, the student
   * accepts it with a click, and the row stays flagged either way. */
  codeSuggestion?: string;
  /** OCR only (Batch C answer (5), DGS 2026-10-09): the lines the row was
   * read from — indices into the lines the parser was given: its own line,
   * and a title or numbers line it took from just above or below — so the
   * preview can show the scanned line beside the row's fields. */
  sourceLines?: { from: number; to: number };
  /** The level the student was registered at for this row, when the
   * transcript says (2026-09-05 — combined B.S.+M.S. and 4+1 transcripts):
   * a UG/GR-style level cell on the row, a "Level: Graduate" / "Term Totals
   * (Undergraduate)" block, or the bachelor's conferral date (rows in terms
   * up to that date are undergraduate, later ones graduate). Undefined when
   * nothing says — the slot's level then applies. */
  level?: 'undergraduate' | 'graduate';
  /** `level` is in the transcript's own words for this row or its block, not
   * worked out from a numbered "Level 7", the bachelor's date or a closing
   * totals line (DGS 2026-12-27: from the fifth year of a 4+1 on, what the
   * transcript prints for a course decides — src/ui/four-plus-one.ts). */
  levelPrinted?: true;
}

export interface ExternalParseResult {
  /** false → no text layer: scanned/photographed, or an image-only export. */
  hasTextLayer: boolean;
  /** The totals lines read in full (DGS 2026-10-11, item 11): what the
   * preview checks its rows against (src/transcript/totals-check.ts). */
  printedTotals?: PrintedTotals[];
  /** Looks like an ND transcript → point the student at the ND upload instead. */
  looksLikeNotreDame: boolean;
  /** Best guess at the institution's name, from the header lines. */
  university?: string;
  /** The name came from an ACRONYM, not from a name printed in the text
   * (2026-09-08). Weaker evidence, so the preview leaves the box editable
   * instead of locking it the way a printed name is locked. */
  universityGuessed?: true;
  /** The printed name is a multi-campus SYSTEM (DGS 2026-09-12): the campus
   * read from the record when it could be (`university` then holds the
   * campus's full name), else `campusSystem` alone — the student must choose. */
  campusSystem?: string;
  campus?: string;
  /** POSITIVE evidence only (2026-09-03): a line that both names a graduate
   * degree and says conferred/awarded/granted. Absence stays undefined — the
   * app never guesses whether a degree was completed. */
  degreeConferred?: true;
  /** A bachelor's degree conferral with a date (2026-09-05): the boundary
   * between undergraduate and graduate rows on a combined transcript. */
  bachelorsConferredOn?: string;
  /** The transcript STATES the bachelor's was conferred ("Graduated on … with
   * the degree of Bachelor …", a dated award line) even when its date could
   * not be read — OCR garbles dates (DGS 2026-09-16). The record is complete;
   * the term is then set by hand. */
  bachelorsConferred?: true;
  /** The transcript says its terms are QUARTERS (2026-09-11): a term header
   * such as "Fall Quarter 2023" / "Autumn Qtr 2023", or a "Quarter Units" /
   * "Quarter Hours" heading. Its credits are then quarter hours, worth a fraction (the DGS Handbook’s §3.14 factor, 0.66 — `QUARTER_CREDIT_FACTOR`, data/external.ts) of
   * a Notre Dame semester hour (§5.2 pro-rata) unless the DGS's row says
   * otherwise. Absent = no such word; nothing is assumed. */
  quarterSystem?: true;
  /** The transcript says its terms are TRIMESTERS (red-team F6, 2026-09-12):
   * the same two tests, with the word trimester. */
  trimesterSystem?: true;
  /** A bachelor's degree is NAMED anywhere on the transcript, with or without
   * a conferral date (2026-09-08). Without this there is no reason to think a
   * record covers an undergraduate degree at all, so the two-year "Taken as"
   * estimate must not run: a Master's that took three years is not a 4+1
   * (DGS bug report — a USC M.S. had its first year marked undergraduate). */
  bachelorsNamed?: true;
  /** True when rows of BOTH levels were found — the preview then shows the
   * per-row level for the student to check (2026-09-05). */
  mixedLevels?: true;
  /** Rows listed under Banner's "TRANSFER CREDIT ACCEPTED BY THE INSTITUTION"
   * (courses this university accepted from ANOTHER school) are not this
   * university's courses — they are left out and counted here so the preview
   * can say so (2026-09-05). */
  transferRowsSkipped?: number;
  /** Rows of a second copy of the record — the same courses again, in the
   * same order, after the first copy, such as the record's pages printed
   * again in another language (DGS 2026-12-07, `secondCopyRows`): left out
   * and counted here so the preview can say so. */
  copyRowsDropped?: number;
  /** "Is this a transcript at all?" (DGS 2026-10-10, answer 4a): a text
   * layer whose ONE course-like line comes with no university named and no
   * GPA or totals line anywhere — a course outline, a syllabus, a class
   * schedule. `courses` is then empty: the upload says the document does not
   * look like a transcript and the student types the course by hand. Never
   * set on OCR or a scanner's layer (every row of a scan is kept, flagged —
   * DGS 2026-10-10, answer 2). */
  notATranscript?: true;
  /** The text has Cyrillic letters (DGS 2026-10-12: reading non-Latin course
   * codes is out of scope — the page reads English-language transcripts — and
   * the preview says so, so the student adds such courses by hand). */
  nonLatinScript?: true;
  /** A line is led by a Cyrillic course code — "ОК 10   Науково-дослідна
   * практика …" — not just a Cyrillic letterhead or address beside Latin
   * codes (round 5 verification, reader-2, 2026-10-14): the no-rows message
   * blames the codes only when they are Cyrillic. */
  cyrillicCodes?: true;
  courses: ExternalCourseCandidate[];
}

/** Conferral wording and graduate-degree names must appear on the SAME line
 * ("Master of Science — Conferred May 2021", "Degree Completed: Master of
 * Science"), so a bachelor's conferral on a graduate transcript does not
 * count as graduate-degree evidence. "complet" added 2026-09-04 — with the
 * negative guard below, so "Not completed"/"Incomplete" never reads as
 * positive evidence. */
// "Graduated on 15 June 2020 with the degree of Bachelor of Science …" (DGS
// 2026-09-16) is a conferral too.
// Widened 2026-09-26 (public templates): "Award:", "Degree obtained", German
// verliehen / erworben, Portuguese formado / colação de grau, Spanish fecha de
// grado / egreso / titulación, Italian conseguito / conferito, Swedish utfärdad.
const CONFER_RE = /conferr|\bconfer\s+date|awarded|\baward\s*:|\bdate\s+of\s+award|granted|complet|graduat|obtained|obtid[oa]|verliehen|erworben|abgeschlossen|délivré|obtenu|conseguito|conferito|obtenido|utfärdad|tildelt|formado|colação\s+de\s+grau|fecha\s+de\s+(?:grado|egreso|titulaci[oó]n)|data\s+da\s+defesa/i;
const NOT_COMPLETE_RE = /incomplete|not\s+complet/i;
/** A status that says the degree is NOT done — "Status: IN PROGRESS - NOT
 * CONFERRED" under "Master of Science" in a degrees-awarded block (DGS's RPI,
 * Pitt and DePaul specimens, 2026-09-20). Tested on the degree line and, when
 * the degree line itself carries no award word, on the line below it. */
const NOT_CONFERRED_STATUS_RE = /\bnot\s+(?:yet\s+)?(?:conferred|awarded|granted|completed)\b|\bin\s+progress\b/i;
/** A line that carries a degree's date (DGS request 2026-09-06, late evening:
 * use the conferral OR completion date to pre-fill "Bachelor's degree
 * awarded"): "Degree Date:", "Degree Completion Date:", "Conferral Date:",
 * "Date Conferred:", "Graduation Date:", "Awarded:", "Completed on". */
const DEGREE_DATE_LINE_RE =
  /degree\s+(?:completion\s+|conferral\s+|award(?:ed)?\s+)?date|\bconfer(?:ral)?\s+date|\bconferr|\bawarded\b|\bgranted\b|completion\s+date|completed\s+on|date\s+(?:of\s+)?(?:completion|conferral|graduation|award)|graduation\s+date|\bgraduated\b|colação\s+de\s+grau|fecha\s+de\s+(?:grado|egreso|titulaci[oó]n)|data\s+da\s+defesa|verliehen\s+am/i;
/** A dated line that is a forecast, never an award. */
const NOT_YET_RE = /expected|anticipated|projected|sought|in\s+progress|pending/i;
/** A line that says a degree WAS conferred: an award word — not the level
 * word "Graduate" / "Undergraduate" / "Postgraduate" (CONFER_RE's "graduat"
 * is for "graduated" and "graduation date"), and not a forecast ("Expected
 * Graduation", "Anticipated Completion", "Degree Sought", "Pending"). Review
 * of Option 1, 2026-10-08: "Program: Master of Science   Level: Graduate" and
 * "Anticipated Completion: Master of Science" read as a finished master's. */
const saysConferred = (line: string): boolean => CONFER_RE.test(line.replace(/\b(?:under|post)?graduate\b/gi, ' ')) && !NOT_YET_RE.test(line);
// Abbreviations from Indian, Bangladeshi and Commonwealth transcripts (2026-09-26).
const GRAD_DEGREE_RE = /master|\bm\.?\s?sc?\.?\b|ph\.?\s?d|doctor of philosophy|integrated\s+m\.?\s?tech|dual\s+degree/i;
const gradDegreeIn = (text: string): boolean => GRAD_DEGREE_RE.test(text) || GRAD_ABBR_RE.test(text) || GRAD_WORDS_RE.test(text);

const LETTER_GRADE_RE = /^(A|A-|B\+|B|B-|C\+|C|C-|D\+?|D-?|F)$/;
const YEAR_RE = /\b(19[5-9]\d|20[0-4]\d)\b/;

/** Words that name an institution outright (guessUniversity has a wider list
 * of its own, with the non-English forms and the weak "college"). */
// Widened 2026-09-26 (public keys): institutes of information technology /
// science / engineering, Indonesia's Institut Teknologi, Italy's Politecnico,
// technical universities, academies of higher education, vidyapeeth.
const STRONG_NAME_RE =
  /universit|\binst(?:itute)?\.?\s+of\s+(?:tech|information\s+technology|science|engineering)|\binstitut\w*\s+(?:of\s+)?(?:science|technology|teknologi)|polytechnic|politecnico|polytechnique|politécnic|technical\s+university|technische\s+universität|hochschule|academy\s+of\s+higher\s+education|vidyapeeth|vishwavidyalaya|viswavidyalaya|universidad|università|universität|universiteit|universitas/i;
// A sentence that merely mentions a university ("This official university
// transcript is certified to be a …") is not a name (2026-09-05).
const SENTENCE_RE = /\b(this|is|are|was|were|has|have|to be|certified|issued|printed|member of|does not|registrar|provost|dean)\b/i;

// Degree lines (named once here; the scan tests them on every line).
// "Degree(s) Awarded" with the parenthesis is UMass Amherst's heading (DGS 2026-09-13).
const DEGREES_AWARDED_HEADING_RE = /^[\s*-]*degree(?:s|\(s\))?\s+(awarded|conferred|earned)\b/i;
// Degree abbreviations are CASE-SENSITIVE and want their dots or a degree
// context ("B.Tech.", "BSc", "BS in …") — "be applied toward a degree" is
// prose, not a B.E. (2026-09-26).
const BACHELORS_ABBR_RE = /\bB\.\s?(?:E|Tech|Sc|S|Eng|Arch|A)\.?(?=[\s.,(]|$)|\b(?:BSc|BEng|BTech|BE|BS|BA)(?:\s*\(Hons\.?\))?(?=\s+(?:in|of|degree|\()|[.,]|$)/;
const GRAD_ABBR_RE = /\bM\.\s?(?:Tech|E|Eng|Sc|S|Phil|CA)\.?(?=[\s.,(]|$)|\b(?:MSc|MEng|MTech|ME|MS)(?=\s+(?:in|of|degree|\()|[.,]|$)/;
const GRAD_WORDS_RE = /\bmestre\b|\bmestrado\b|\bmag[ií]ster\b|\bmaestr[ií]a\b|\bdoutorado\b|\bdoctorado\b/i;
const BACHELORS_WORDS_RE = /\bbachelor|licenciad[oa]|licenciatura|bacharel(?:ado)?|\bt[ií]tulo\s*:\s*ingenier[oa]/i;
/** Banner's degree line names the degree by its abbreviation, then the
 * program and the date: "Degree Awarded BS <program> <date>" (an
 * Illinois record, DGS 2026-12-05) — the abbreviation right after
 * the label is the degree, whatever follows it. */
const DEGREE_AWARDED_BACHELORS_RE = /^degrees?\s+awarded\s*:?\s+(?:BSc|BEng|BTech|BE|BS|BA|B\.\s?S\.|B\.\s?A\.)(?=\s)/i;
const bachelorsIn = (text: string): boolean => BACHELORS_WORDS_RE.test(text) || BACHELORS_ABBR_RE.test(text) || DEGREE_AWARDED_BACHELORS_RE.test(text);
const DEGREE_NAME_RE = /\b(bachelor|master|doctor)/i;
const namesDegreeIn = (text: string): boolean => /\b(bachelor|master|doctor|ph\.?\s?d)\b/i.test(text) || bachelorsIn(text) || GRAD_ABBR_RE.test(text) || GRAD_WORDS_RE.test(text);
const NOT_AWARDED_RE = /\bsought\b|\bexpected\b|\bcandidate\b|\bcurrent program\b/i;
/** The bachelor's degree named alone in its cell, after an optional
 * "Degree:" label — "BACHELOR OF ARTS", "Bachelor of Science in Applied
 * Mathematics", "Bachelor’s Degree in Economics" (2026-10-15); never a
 * thesis or project line ("Bachelor Thesis": no "of" or "in"). */
const BACHELORS_NAME_CELL_RE = /^bachelor(?:'s|’s)?(?:\s+degree)?\s+(?:of|in)\s+[A-Za-z][A-Za-z&.,'’() -]*$/i;
/** A month and a year and nothing else ("MAY   2022", "Aug. 2021"): month
 * names and their abbreviations only — "Marketing   2022" and "University
 * of Maryland   2019" are no dates (review of the fix, 2026-10-15). */
const MONTH_YEAR_CELLS_RE = /^(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\.?\s+((?:19|20)\d{2})\.?$/i;
/** Words in the degree's cell that make its month and year something other
 * than the award — an entry, a status, a forecast, a stage, a thesis or an
 * exam ("Bachelor of Science Admission   August 2019", "Bachelor of
 * Technology Semester VIII   May 2023"; review of the fix, 2026-10-15). */
const NOT_AN_AWARD_WORD_RE = /\b(?:admi(?:t|ss)\w*|enrol\w*|entered|entry|enter|matriculat\w*|commenc\w*|intake|registr\w*|readmit\w*|reinstat\w*|start\w*|began|begin\w*|catalog|since|from|first\s+term|candida\w*|active|continuing|in[-\s]?progress|exp(?:ected)?|anticipated|projected|estimated|tentative|deferred|sought|pending|semester|year|withdr\w*|discontinu\w*|dismiss\w*|suspen\w*|terminat\w*|leave|inactive|lapsed|audit|as\s+of|requirements?|appl(?:y|ication)|applied\s+for|intend\w*|plan(?:ned)?|declared|status|effective|thesis|dissertation|exam\w*)\b/i;
/** A record's closing degree line read as the bachelor's conferral (DGS
 * 2026-10-15: "It also shows the degree and the conferral month year in the
 * end, although it does not explicitly say 'awarded' or 'conferred.' Just
 * the degree name and the month year."): the bachelor's degree's name in its
 * own cell, after an optional "Degree:" label, then the month and the year
 * and nothing else — "DEGREE: BACHELOR OF ARTS   MAY   2022". Returns its
 * date: the 15th, as every month-and-year date is read (only the term
 * matters), but August's 1st — termOfDate starts the fall on August 15th, and
 * an August conferral is a summer one (review of the fix). The caller takes
 * it only after the record's last course row and only when nothing else on
 * the record dated the bachelor's; a master's or doctor's line is never read
 * this way (the DGS spoke of a bachelor's record). */
function closingBachelorsDate(flat: string): string | undefined {
  let cells = flat.trim().split(/\s{2,}/);
  if (cells.length > 1 && /^degree\s*:?$/i.test(cells[0]!)) cells = cells.slice(1);
  if (cells.length < 2) return undefined;
  const name = cells[0]!.replace(/^degree\s*:?\s*/i, '');
  if (!BACHELORS_NAME_CELL_RE.test(name) || NOT_AN_AWARD_WORD_RE.test(name) || gradDegreeNameIn(name)) return undefined;
  const date = MONTH_YEAR_CELLS_RE.exec(cells.slice(1).join(' '));
  if (!date) return undefined;
  const month = MONTHS.indexOf(date[1]!.slice(0, 3).toUpperCase()) + 1;
  return `${date[2]}-${String(month).padStart(2, '0')}-${month === 8 ? '01' : '15'}`;
}
const gradDegreeNameIn = (text: string): boolean => /\b(master|doctor|ph\.?\s?d)\b/i.test(text) || GRAD_ABBR_RE.test(text) || GRAD_WORDS_RE.test(text);
const DEGREE_CONFERRED_HEADER_RE = /degree\b.*\b(conferred|awarded)\b/i;
const DEGREE_CONFERRED_HEADER_ALONE_RE = /^[^:]*\bdegree\b[^:]*\b(conferred|awarded)\b\s*:?\s*$/i;

// Block and term markers the scan tests on every line.
// Banner's heading, "TRANSFER CREDIT ACCEPTED BY THE INSTITUTION" — or the
// heading alone on its line, as Illinois prints it above its Advanced
// Placement credit (DGS 2026-11-07: those rows were read as the record's own
// courses, in the term before them).
const TRANSFER_BANNER_RE = /TRANSFER\s+CREDIT\s+ACCEPTED\s+BY|^\s*TRANSFER\s+CREDIT\s+ACCEPTED\s*:?\s*$/i;
// Inside that block (Illinois, DGS 2026-11-07): the line naming a transfer
// term by Banner's short code and its source ("FA17   Advanced Placement
// Tests"), and a credit-by-examination row at a level rather than a course
// ("HIST 1--   Test-Based Credit   3.00 PS").
const BANNER_SOURCE_LINE_RE = /^\s*(?:FA|SP|SU|WI|AU)\s?\d{2}\s{2,}\S/;
const BANNER_LEVEL_CREDIT_ROW_RE = /^\s*[A-Z]{2,5}\s+\d(?:--|XX)\s{2,}.*\d+[.,]\d{1,3}\s+[A-Z]{1,3}[+-]?\s*$/;
const TRANSFER_TABLE_RE = /^\s*(?:term\s+)?course\s+transfer\s+course\b/i;
const INSTITUTION_CREDIT_RE = /INSTITUTION(?:AL)?\s+CREDIT|UNIVERSITY OF NOTRE DAME CREDIT/i;
/** The same heading under the institution's own name, in capitals ("EVERGREEN
 * CREDIT:", CC15 2026-10-09; "EXAMPLE HARBOR UNIVERSITY CREDIT:", invented,
 * 2026-12-23). Its last words are never part of the university's name. */
const OWN_CREDIT_HEADING_RE = /^\s*(?!TRANSFER\b)[A-Z][A-Z'&.-]+(?:\s+[A-Z][A-Z'&.-]+){0,3}\s+CREDIT\s*:\s*$/;
const CREDIT_HEADING_TAIL_RE = /\s+CREDIT\s*:\s*$/;
// Lines that END a transfer-credit block when no "INSTITUTION CREDIT" line
// does (DGS's synthetic set, 2026-09-20): "Beginning of Graduate Record",
// "***** GRADUATE RECORD *****", "-- GRADUATE --", "Graduate Program of
// Study", and the block's own "Total transfer credits accepted: 6" line.
const TRANSFER_PEOPLESOFT_RE = /^\s*transfer\s+(?:credits?|work|coursework)(?:\s+from\b|\s*:?\s*$)|^\s*transfer\s+credit\s+summary\b|^\s*applied\s+toward\b/i;
// …and "Transfer Course Totals:" (DGS 2026-12-06).
const TRANSFER_TOTALS_RE = /^\s*(?:course\s+trans\s+gpa|transfer\s+(?:course\s+)?totals?)\b/i;
const TRANSFER_END_RE =
  /^\s*(?:\*+\s*)?(?:beginning\s+of\s+)?(?:graduate|undergraduate)\s+(?:academic\s+)?record\b|^\s*(?:graduate|undergraduate)\s+program\s+of\s+study\b|^\s*-+\s*(?:graduate|undergraduate)\s*-+|^\s*total\s+transfer\b/i;
// "Transferred from: University of Florida" names the OTHER school (2026-09-20):
// never the transcript's own name, whether in the header or a degree block.
const TRANSFER_FROM_RE = /^\s*transfer(?:red)?\s+(?:from|credit)\b/i;
// An institution named on a term line ("Fall 2018: Purdue University" inside
// Banner's transfer block) keeps that block open; a bare term header ends it.
const NAMES_INSTITUTION_RE = /universit|college|institute|school|academy/i;
// …and so does a term line naming credit by examination, the block's other
// kind of source: UNC Charlotte prints "Summer 2020   AP - Advanced Placement
// Credit" inside its block, before "INSTITUTION CREDIT:" (DGS 2026-12-04 —
// such rows were read as the record's own courses of that term).
const NAMES_EXAM_CREDIT_RE = /advanced\s+placement|international\s+baccalaureate|\bCLEP\b|credit\s+by\s+exam|\bAP\s*[-–]\s|\b(?:placement|proficiency|challenge)\s+(?:tests?|exams?|examinations?)\b|test[- ]based\s+credit/i;
const namesTransferSource = (line: string): boolean => NAMES_INSTITUTION_RE.test(line) || NAMES_EXAM_CREDIT_RE.test(line);
/** Another school's transferred row coded as an elective of the record
 * ("PROGRAMMING BASICS   TR   T01   EL2   3.0"): a title, three short code
 * cells, the credits and perhaps a grade (2026-10-14). Read so inside a named
 * transfer block — and, printed without a grade (`gradeless`), anywhere on a
 * record whose own rows print a section (sectionedTitleFirstRecord,
 * 2026-10-15). A totals line of that shape ("TERM TOTALS   07   007   025
 * 3.57") is none (review of the fix). */
const CODED_TRANSFER_ROW_RE = /^[^:]*[A-Za-z]{2}[^:]*\s{2,}[A-Z0-9]{1,4}\s{2,}[A-Z0-9]{1,4}\s{2,}[A-Z0-9]{1,4}\s{2,}\d{1,2}\.\d{1,2}(?:\s{2,}[A-Z][+-]?)?$/;
function codedTransferRow(flat: string, gradeless = false): boolean {
  if (!CODED_TRANSFER_ROW_RE.test(flat) || TOTALS_TITLE_RE.test(flat.split(/\s{2,}/)[0]!.trim())) return false;
  return !gradeless || /\d\.\d{1,2}$/.test(flat);
}
/** The line naming a transfer block's source school (2026-10-14): a
 * university, institute, polytechnic or college — not a division ("School of
 * Arts and Sciences", "College of Engineering"). */
const NAMES_SOURCE_SCHOOL_RE = /^(?!.*\b(?:school|college|faculty)\s+of\b).*\b(?:universit\w*|institute|polytechnic|college)\b/i;
// An academic-year term header, "2023-24 Spring Term" (2026-09-20): Fall is
// the first year, Winter / Spring / Summer the second.
// Two-digit or four-digit second year (2026-09-26: Wisconsin "Spring 2023-2024",
// MIT "Spring Term 2022-2023", NUS "2022/2023"); no leading \b so "AY2022/2023" reads.
const ACADEMIC_YEAR_RE = /((?:19|20)\d{2})[-–/]((?:19|20)?\d{2})\b/;
// WPI's seven-week terms, "A Term 2020" … "D Term 2021" (DGS 2026-09-20: a
// quarter calendar). A and B fall in the autumn semester, C and D in spring.
const WPI_TERM_RE = /^\s*([A-D])\s+term\s+((?:19|20)\d{2})\b/i;
// A totals line — "Ehrs: 8.000 GPA-Hrs: 8.000", "Term Totals: 12 credits",
// "Term Units 9" — is never the second line of a two-line course row
// (2026-09-20: a term total was read as the credits of the row above it).
/** A grade a course line printed outside a headed page's tables carries. */
const OUTSIDE_GRADE_RE = /^(?:[A-F][+-]?|P|S|TR|IP|CR)$/;
/** A headed table's total, where the label is the whole name. */
const HEADED_TOTALS_RE = /^(?:(?:grand\s+|sub-?)?totals?|(?:weighted\s+)?average|cumulative|overall)(?:\s+(?:credits?|credit\s+hours|hours|score|grade|mark|gpa))?\s*:?$/i;
const TOTALS_LINE_RE = /^\s*(?:ehrs|gpa-?hrs|qpts|term\s+(?:totals?|units|credits|gpa)|cumulative|totals?)\b|\bgpa\b/i;
// Word-bounded since 2026-09-26 ("Intermediate Writing" + course number 2010 was
// a term header), and widened to the words other registrars print: Monsoon
// (IIIT Hyderabad), Sem/Sem., "Examination(s) held", semestre / semester in
// four languages, the German Wintersemester / Sommersemester and their
// abbreviations, MIT's IAP, a January or winter session, Nepal's Year/Part.
const TERM_WORD_RE =
  /\b(fall|spring|summer|autumn|winter|semester|sem\.?|term|trimester|quarter|session|academic\s+year|monsoon|examinations?\s+held|regular\s+examinations?|semestre|semestr|per[ií]odo|ciclo|wintersemester|sommersemester|iap|january|j-term|midyear|special\s+term|full\s+year|year\/part|h[oọ]c\s+k[yỳ]|学期)\b/i;
const LEVEL_SUFFIX_RE = /\b(undergraduate|graduate|postgraduate)\s*$/i;
const LEVEL_ALONE_RE = /^(undergraduate|graduate)$/i;
// Season words (2026-09-26): Monsoon is the Indian fall semester; the southern
// hemisphere's Otoño / Outono (March–July) sits where Notre Dame's spring does
// and its Primavera (August–December) where the fall does; the German
// Wintersemester (October–March) is the fall term, the Sommersemester
// (April–July) the spring; Swiss HS / FS likewise; MIT's IAP, a January or
// winter session and an intersession precede the spring.
/** A totals line led by its GPA (`readCourseRow`): a figure, then a totals
 * label — "3.250   Term Totals …", "2.75  Cum Totals …". */
const VALUE_FIRST_TOTALS_RE = /^\s*\d{1,2}[.,]\d{1,3}\s{2,}(?:term|cum(?:ulative)?|career|transfer|overall|institution|program)?\s*totals?\b/i;
/** A season written short at a term header's start, then the year (DGS
 * 2026-12-08): what `readTermLine` reads it as. */
const SEASON_ABBREVIATION_RE = /^(\s*)(spr|sprg|sumr|smr|sum|fal|wtr|wint|aut)\.?(\s+(?:19|20)\d{2}\b)/i;
/** A term line that is only PeopleSoft's two-letter season code and the year
 * ("SP 2031"): capitals, nothing else on the line (`readTermLine`). */
const TWO_LETTER_TERM_LINE_RE = /^(\s*)(SP|FA|SU|WI)(\s+(?:19|20)\d{2}\s*)$/;
const TWO_LETTER_SEASONS: Readonly<Record<string, string>> = { SP: 'Spring', FA: 'Fall', SU: 'Summer', WI: 'Winter' };
/** A term line that is a calendar year and its half after "Term:" or
 * "Período:" (DGS 2026-12-16, a Brazilian record and its translation:
 * "Período: 2031/1", "Term: 2031/2") — the first half the spring, the
 * second the fall, as the half-year cell "1 Sem/2031" (DGS 2026-12-15).
 * On a text layer its OCR made, the label may come letter-spaced ("T erm"),
 * its "P" read as a "Y", or the box around it as a mark before it ("I",
 * "!", "\\"): the line holds nothing else (`readTermLine`). */
const YEAR_HALF_TERM_LINE_RE = /^\s*(?:[|!\\/I]\s*)?(?:T\s?erm|[PY]er[ií]odo)\s*:\s*((?:19|20)\d{2})\s*\/\s*([12])\s*$/i;
const SEASON_ABBREVIATIONS: Readonly<Record<string, string>> = { spr: 'Spring', sprg: 'Spring', sumr: 'Summer', smr: 'Summer', sum: 'Summer', fal: 'Fall', wtr: 'Winter', wint: 'Winter', aut: 'Autumn' };
const FALL_RE = /\b(fall|autumn|monsoon|primavera|wintersemester|herbstsemester|otoño\s+boreal)\b/i;
const SPRING_RE = /\b(spring|winter|intersession|otoño|outono|frühjahrssemester|iap|j-term)\b/i;
const SUMMER_RE = /\b(summer|verano|verão|midyear|special\s+(?:term|semester)|sommer|sommersemester)\b/i;
/** The German abbreviations WiSe (Wintersemester, the fall term) and SoSe
 * (Sommersemester) as printed, capitals where they stand, and beside a year
 * (red-team RT-092, 2026-12-10): the English "-wise" ("Semester-wise
 * performance", "Credit wise summary") is no term, and it made every such
 * line a fall header. */
const WISE_RE = /\bWiSe\s*(?:19|20)\d{2}/;
const SOSE_RE = /\bSoSe\s*(?:19|20)\d{2}/;
/** An ordinal semester or term: "Semester I", "First Semester", "Term 2",
 * "Sem-II", "1º Sem", "1S", "Odd Semester", "Semester One", Nepal's
 * "Year/Part: I/II" (the part), Thailand's "1/2022". */
const ORDINAL_AFTER_RE = /\b(?:semester|sem\.?|term|trimestre|semestre|per[ií]odo|ciclo|h[oọ]c\s+k[yỳ]|part)\s*[-:#]?\s*(I{1,3}|IV|[1-4]|one|two|three|four|first|second|third|fourth|1st|2nd|3rd|4th|odd|even)\b(?![-/.]\d)/i;
const ORDINAL_BEFORE_RE = /\b(first|second|third|fourth|1st|2nd|3rd|4th|odd|even|[1-4]\s*[ºª°]|[1-4]S)\s*[-.]?\s*(?:semester|sem\b\.?|term|semestre|trimestre|quarter)/i;
/** …and a bare number right after a year ("Academic Year 2030-2031 2 Term",
 * invented; 2026-12-09: the second term read as the first). */
const ORDINAL_AFTER_YEAR_RE = /\b(?:19|20)\d{2}\s{1,3}([1-4])\s*[-.]?\s*(?:semester|sem\b\.?|term|semestre|trimestre|quarter)\b/i;
/** IIT Kanpur's "2019-20/I": the ordinal after the academic year. */
const RANGE_SLASH_ORDINAL_RE = /(?:19|20)\d{2}[-–/](?:(?:19|20)?\d{2})\s*\/\s*(I{1,3}|[1-3])\b/i;
const YEAR_PART_RE = /year\s*\/\s*part\s*:?\s*(I{1,4}|IV|[1-4])\s*\/\s*(I{1,3}|[1-3])/i;
const SLASH_ORDINAL_RE = /(?:^|\s)([1-3])\s*[ºª°]?\s*(?:S|Sem\.?)?\s*\/\s*((?:19|20)\d{2})(?:\s|$)/i;
/** A month range on a term line (UBC "Term 1   September - December 2019"):
 * the first month names the season. */
const MONTH_RANGE_RE = /\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s*[-–—]\s*(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s*,?\s*((?:19|20)\d{2})\b/i;
/** A level and its term on one line — BUET's "Level-3 Term-1", "Level-2,
 * Term-II", and a scan's "Level-3 Term" whose number it lost. */
const LEVEL_TERM_RE = /\blevel\s*[-:]?\s*[1-6]\b[\s,;-]*(?:term|semester)\b/i;
const MONTH_YEAR_RE = /\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?(?:\s*\/\s*(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?)?,?\s*((?:19|20)\d{2})\b/i;
const SOLAR_HIJRI_YEAR_RE = /\b(13[5-9]\d|14[0-2]\d)\b/;
const GREGORIAN_HINT_RE = /\(\s*((?:19|20)\d{2})(?:\s*[-–/]\s*(?:19|20)?\d{2})?\s*(?:G\.?C\.?|A\.?D\.?)?\s*\)|((?:19|20)\d{2})(?:\s*[-–/]\s*(?:19|20)?\d{2})?\s*(?:G\.?C\.?|A\.?D\.?)/i;

/** The season a term header names, when it names one. */
/** The ordinal a term line names (1–4), or undefined. */
function ordinalOf(text: string): number | undefined {
  const word = (w: string): number => {
    const t = w.toLowerCase().replace(/[ºª°]/g, '').replace(/s$/i, '');
    if (/^(i|1|one|first|1st|odd)$/.test(t)) return 1;
    if (/^(ii|2|two|second|2nd|even)$/.test(t)) return 2;
    if (/^(iii|3|three|third|3rd)$/.test(t)) return 3;
    return 4;
  };
  const yp = YEAR_PART_RE.exec(text);
  if (yp) return word(yp[2]!);
  const rs = RANGE_SLASH_ORDINAL_RE.exec(text);
  if (rs) return word(rs[1]!);
  const after = ORDINAL_AFTER_RE.exec(text);
  if (after) return word(after[1]!);
  const before = ORDINAL_BEFORE_RE.exec(text) ?? ORDINAL_AFTER_YEAR_RE.exec(text);
  if (before) return word(before[1]!);
  const slash = SLASH_ORDINAL_RE.exec(text);
  if (slash) return Number(slash[1]);
  return undefined;
}

/** Otoño / Outono (autumn) and Primavera (spring) name opposite halves of the
 * year in the two hemispheres (red-team RT-091, 2026-12-10): in Chile the
 * Otoño semester runs March–July and the Primavera August–December; in Mexico
 * or Spain Otoño is August–December and Primavera January–May. `seasonOf`
 * keeps the southern reading the 2026-09-26 research set; the reader decides
 * the hemisphere per document (`springAutumnHemisphere`). */
const OTONO_RE = /\b(?:otoño|otono|outono)\b/i;
const PRIMAVERA_RE = /\bprimavera\b/i;
/** A country the institution's own heading names, as a cell of its own or
 * after a comma ("Hermosillo, Sonora, Mexico"; a city alone is no evidence,
 * DGS 2026-10-10): which half of the year its Otoño and Primavera name. */
const NORTHERN_COUNTRY_RE = /(?:^|,\s*)(?:m[ée]xico|espa[ñn]a|spain)\.?$/iu;
const SOUTHERN_COUNTRY_RE = /(?:^|,\s*)(?:chile|argentina|uruguay|per[úu]|paraguay|bolivia|brasil|brazil)\.?$/iu;

function seasonOf(text: string): Season | undefined {
  if (WISE_RE.test(text)) return 'fall';
  if (SOSE_RE.test(text)) return 'summer';
  return FALL_RE.test(text) ? 'fall' : SPRING_RE.test(text) ? 'spring' : SUMMER_RE.test(text) ? 'summer' : undefined;
}

/** Whitespace-split tokens of a row's cells (joined at column gaps). A
 * symbol printed "immediately following the grade" (Oregon's key, item 14,
 * 2026-10-11) is no part of it: a group mark ">1" … ">5" ("B>1", "C+>3"),
 * and the P/N-only star ("P*") — a star after any other letter (Cambridge's
 * "A*") is kept. */
const tokensOf = (parts: string[]): string[] =>
  parts
    .join('  ')
    .split(/\s+/)
    .filter((t) => t !== '')
    .map((t) => t.replace(/^([A-F][+-]?|P|N)>[1-9]$/, '$1').replace(/^([PN])\*$/, '$1')
      // A footnote star on a number ("60*", a workload cell a footnote
      // explains — DGS 2026-12-15) marks the cell, not its value.
      .replace(/^(\d{1,3})\*$/, '$1'));

/** What one row's tokens yield (scanTokens): the title's words, then the
 * credits and the grade — or the printed grade token when it maps to none. */
interface RowScan {
  credits?: number;
  /** The credits as printed ("3.000"), so the Earned column can be told from a
   * grade on the 4.0 scale that happens to equal the credits (2026-09-26). */
  creditsText?: string;
  grade?: Grade;
  rawGrade?: string;
  /** The token the position-free scan read the grade or raw grade from —
   * F1a's continuation check asks whether it was the line's last grade cell
   * (review 2026-10-09). */
  gradeText?: string;
  titleParts: string[];
}

/** What the transcript's OWN legend says about tokens the app would otherwise
 * read wrongly or not at all (public-transcript research, 2026-09-26 — the
 * legend is the only evidence the app may act on; CLAUDE.md: never guess):
 * `eFails` — the failing grade is E (Ohio State, Utah, Arizona State, Florida:
 * "E 0.0 Failure"); `nUnsatisfactory` — N means no credit / not satisfactory
 * (Minnesota); `sIsTop` — S is the top grade of an S/A/B/C/D/E scale worth 10
 * points (IIT Madras, Anna University), NOT the app's satisfactory, so it is
 * left raw for the student to map. */
interface LegendHints {
  eFails?: true;
  nUnsatisfactory?: true;
  sIsTop?: true;
  /** NP means "no grade — pass" here (KFUPM), not the US "no pass". */
  npPasses?: true;
  /** P is a letter grade worth points (India's UGC scale "P 4"), not a pass. */
  pIsLetter?: true;
  /** P means the course is still under way: Sabancı's key, "P Progressing",
   * on a master's thesis carried from term to term (DGS 2026-11-03, question
   * 6 (a): follow the transcript's own key) — in progress, not the pass a
   * bare P means. */
  pInProgress?: true;
  /** X means the course goes on into the next term: a key giving X for a
   * course continued there (DGS 2026-12-10, a record that grades a course
   * spanning two terms in the second) — in progress, as P is under
   * `pInProgress` (the DGS's question 6 (a) of 2026-11-03: follow the
   * transcript's own key). */
  xContinues?: true;
  /** The Australian HD / D / CR / P / N scale (the ANU sample, 2026-09-26):
   * D is a Distinction (70–79), not the app's D, CR a Credit band, P the
   * 50–59 pass — every band is left raw beside its mark for the DGS. */
  hdScale?: true;
  /** "Pass" and "Fail" are BANDS of a percentage scale here — Cairo's
   * "Excellent 85-100%, Very Good 75-84%, Good 65-74%, Pass 60-64%, Fail
   * below 60%" (CC15, Batch C 2026-10-09): Pass is the lowest graded band,
   * not the app's ungraded S, so both words are left raw for the student. */
  passFailBands?: true;
  /** Letters the key prints as a grade's PREFIX, "Q*" — an entry that a
   * letter with a star stands for a grade replaced, forgiven or excluded, or
   * for transfer credit (a Banner key, DGS 2026-12-04: a grade behind such a
   * prefix asked the student for its grade). `mark`: the letters after it are the grade, read as such ("QF" is
   * an F); `transfer`: the row is another school's credit. Only letters that
   * are no grade of their own. */
  gradePrefixes?: Record<string, 'mark' | 'transfer'>;
  /** The marks the key prints before a row's grade to say how the course was
   * given (DGS 2026-12-25: a record whose key gives one mark for a course
   * taught in another language and one for a course taught at a distance —
   * invented: "#: taught in French", "$: online learning"). They say nothing
   * of the grade: "#A-" is an A-. One character each. */
  courseMarks?: string;
  /** The University of Illinois Urbana-Champaign's honors suffix (DGS
   * 2026-12-05): "An H immediately following the letter grade denotes honors
   * credit" (Office of the Registrar, Explanation of grades,
   * registrar.illinois.edu/courses-grades/explanation-of-grades/, read
   * 2026-12-05; the Student Code lists A+H … B-H) — "B-H" is a B- earned
   * with honors credit. Set only on that university's record, whose
   * transcript prints no key of its own beyond the registrar's address. */
  honorsSuffix?: true;
}

/** A grade-prefix entry of a transcript key: a letter that is no grade, a
 * star, then what it means (LegendHints.gradePrefixes). */
const GRADE_PREFIX_ENTRY_RE = /(?:^|\s)([GJKLMOQRTVXYZ])\*\s+([A-Za-z][^*]{0,60})/g;
const GRADE_PREFIX_MARK_RE = /replace|forgiv|exclude|count|progress|repeat|not\s+used/i;

function readLegend(lines: string[]): LegendHints {
  const hints: LegendHints = {};
  for (const raw of lines) {
    const l = raw.replace(/\s+/g, ' ');
    // "E 0.0 Failure", "E = Failure", "E - Failing grade", "E (0.0)". The
    // synthetic legends of the committed fixtures say "F 0.00 Failure" and
    // define no E, so they leave every hint unset.
    if (/(?:^|[\s,;|(])E\s*[=:–-]?\s*\(?\s*(?:0(?:\.0+)?\s*[)\s,]*)?\(?\s*(?:[=:–-]\s*)?(?:fail(?:ure|ing|ed)?|unsatisfactory)\b/i.test(l)) hints.eFails = true;
    // "E 0.00" only where the E opens a legend entry — on a course row ("MATH
    // 1210   Calculus I   4.000   E   0.00") it is a grade and its points.
    if (/^(?:.{0,24}[\s,;|])?E\s*[=:–-]?\s*(?:\()?0\.0+\)?(?:\s|$)/.test(l) && !/^[A-Z]{2,10}\s+\d{2,5}\b/.test(l)) hints.eFails = true;
    if (/(?:^|[\s,;|])N\s*[=:–-]?\s*(?:\()?\s*(?:not\s+satisfactory|no\s+credit|non-?credit|unsatisfactory|no\s+pass)\b/i.test(l)) hints.nUnsatisfactory = true; // "N No Pass" (Oregon, item 14)
    // "S 10", "S = 10", "S (10)", "S – Outstanding (10 points)".
    if (/(?:^|[\s,;|])S\s*(?:[=:–-]|\()?\s*(?:outstanding\s*\(?)?10\b/i.test(l)) hints.sIsTop = true;
    if (/(?:^|[\s,;|])NP\s*[=:–-]?\s*\(?\s*(?:no\s+grade\s*[-–:]?\s*pass|pass(?:ed|ing)?(?:\s*[,;)]|\s+without|\s*$))/i.test(l)) hints.npPasses = true;
    if (/(?:^|[\s,;|])P\s*(?:\(pass\))?\s*[=:–-]?\s*(?:\()?\s*[4-5](?:\.0+)?\b(?!\s*\.\d)/.test(l) && /\b(?:O|A\+?)\s*[=:–-]?\s*\(?\s*(?:10|9)\b/.test(l)) hints.pIsLetter = true;
    // "P Progressing", "P = In Progress", "P (In progress)" — only where the
    // P opens a legend entry: on a course row ("CS 593   P   Progress …") it
    // is a grade, and a title is never a key.
    if (/(?:^|[\s,;|(])P\s*[=:–-]?\s*\(?\s*(?:progressing|in[\s-]+progress)\b/i.test(l) && !/^[A-Z]{2,10}\s+\d{2,5}\b/.test(l)) hints.pInProgress = true;
    // An X opening a key's entry for a continuing course ("X = continuing") —
    // the same.
    if (/(?:^|[\s,;|(])X\s*[=:–-]?\s*\(?\s*continu(?:ation|ing|ed)\b/i.test(l) && !/^[A-Z]{2,10}\s+\d{2,5}\b/.test(l)) hints.xContinues = true;
    // An HD grade on a row, or a legend naming the High Distinction: the
    // Australian scale, where D is a Distinction (the ANU sample, 2026-09-26).
    if (/\bhigh\s+distinction\b/i.test(l) || /(?:^|\s)HD\s*\*?$/.test(l)) hints.hdScale = true;
    // "Pass 60-64%" beside another band word with its own range ("Good
    // 65-74%"): the pass is a band of the scale the legend spells out.
    if (/\bpass\s*[:=–-]?\s*\(?\s*\d{1,3}(?:[.,]\d+)?\s*%?\s*[-–]\s*\d{1,3}(?:[.,]\d+)?\s*%/i.test(l) && /\b(?:excellent|very\s+good|good|fair|distinction|merit)\s*[:=–-]?\s*\(?\s*\d{1,3}(?:[.,]\d+)?\s*%?\s*[-–]\s*\d{1,3}/i.test(l)) hints.passFailBands = true;
    if (/^UNIVERSITY\s+OF\s+ILLINOIS\s+(?:AT\s+)?URBANA\s*-?\s*CHAMPAIGN\b/i.test(l.trim()) || /\bgo\.illinois\.edu\/transcript\b/i.test(l)) hints.honorsSuffix = true;
    // A course mark of the key ("#: taught in French", "$= online learning",
    // invented): a "#" or a "$" said to mean the language a course was taught
    // in, or that it was taught at a distance (`courseMarks`).
    for (const m of l.matchAll(/(?:^|[\s.,;(\d])([#$])\s*[=:]\s*(?:(?:lectured|taught|delivered|given)\s+in\s+\p{L}+|(?:distance|online|remote)\s+(?:learning|education|teaching))/giu)) {
      if (!(hints.courseMarks ?? '').includes(m[1]!)) hints.courseMarks = (hints.courseMarks ?? '') + m[1]!;
    }
    // The key can also show a letter-shaped distance-learning mark.
    // A stand-alone S still uses the ordinary grade mapping.
    if (/(?:^|[\s.,;(])S\s*[=:]\s*(?:distance|online|remote)\s+(?:learning|education|teaching)\b/i.test(l) &&
        !(hints.courseMarks ?? '').includes('S')) hints.courseMarks = (hints.courseMarks ?? '') + 'S';
    // A letter, a star and what it stands for ("Q*   <a grade replaced>",
    // "T*   <transfer credit>") — never on a course row.
    if (!/^[A-Z]{2,10}\s+\d{2,5}\b/.test(l)) {
      for (const m of l.matchAll(GRADE_PREFIX_ENTRY_RE)) {
        const meaning = /transfer/i.test(m[2]!) ? 'transfer' : GRADE_PREFIX_MARK_RE.test(m[2]!) ? 'mark' : undefined;
        if (meaning) (hints.gradePrefixes ??= {})[m[1]!] = meaning;
      }
    }
  }
  return hints;
}

/** Registrar pass/fail spellings and status codes read from public transcript
 * keys (2026-09-26): Penn State SA/UN, Ohio State PA, Illinois PS/PP/PD/PZ,
 * NUS CS/CU, HKUST PP, IIT-style SAT, and the words other languages print in
 * the grade cell (German "bestanden", Italian "idoneo", Spanish "aprobado",
 * Portuguese "aprovado", Swedish "godkänd", Norwegian "bestått"). Tokens that
 * are NOT a pass/fail — a transfer T/TR, a withdrawal W, an incomplete I, an
 * audit AU, a top grade S on an S–E scale — are left raw for the student. */
const PASS_TOKENS = new Set(['P', 'PASS', 'PASSED', 'PASSING', 'CR', 'S', 'BESTANDEN', 'IDONEO', 'IDONEA', 'APROBADO', 'APROBADA', 'APROVADO', 'APROVADA', 'GODKÄND', 'GODKAND', 'BESTÅTT', 'BESTATT', 'APPROVED', 'SUPERATO', 'SUPERATA', 'SATISFACTORY']);
const FAIL_TOKENS = new Set(['NP', 'FAIL', 'FAILED', 'NC', 'U', 'NICHTBESTANDEN', 'REPROBADO', 'REPROBADA', 'REPROVADO', 'REPROVADA', 'NONSUPERATO', 'NONSUPERATA', 'UNSATISFACTORY', 'UNDERKÄND', 'UNDERKAND']);
const IN_PROGRESS_TOKENS = new Set(['IP', 'INPROGRESS', 'ENROLLED']);
/** Registrar codes that are also ordinary words inside a course title ("CS
 * Trends", "Lab for CS 2000", "Course to be …"): read as grades only where a
 * grade sits — after the credits, or right before them — never while the
 * title is still open (2026-09-26, the Binghamton and Northeastern fixtures).
 * Right before the credits only when no grade follows them: there a code
 * ends the title (`codedWordInTitle`, 2026-12-06). */
const CODED_PASS_TOKENS = new Set(['SA', 'SAT', 'PA', 'PS', 'PP', 'PD', 'PZ', 'CS', 'BE', 'SY', 'CPL', 'ACC']);
const CODED_FAIL_TOKENS = new Set(['UN', 'NS', 'NZ', 'CU', 'IB', 'NAC']);
const CODED_IN_PROGRESS_TOKENS = new Set(['IPR', 'INP', 'PR']);
/** One of those codes — a word a title may end in (`codedWordInTitle`). */
const codedToken = (token: string): boolean => {
  const t = token.toUpperCase();
  return CODED_PASS_TOKENS.has(t) || CODED_FAIL_TOKENS.has(t) || CODED_IN_PROGRESS_TOKENS.has(t);
};

/** A plain pass, fail or in-progress word of two letters or more ("IP", "NP",
 * "Passing", "CR"): a grade where a grade sits, but a word inside a title
 * ("Voice over IP", "Message Passing Programming", "Algorithms and NP
 * Completeness" — red-team RT-088, 2026-12-10). */
const resultWord = (token: string): boolean => {
  const t = token.toUpperCase();
  return t.length >= 2 && (PASS_TOKENS.has(t) || FAIL_TOKENS.has(t) || IN_PROGRESS_TOKENS.has(t));
};
/** A grade behind the key's own mark prefix ("RF" where the key's "R*" marks
 * a repeated course) — the same word inside a title ("Introduction to RF"). */
const prefixedMarkToken = (token: string, legend: LegendHints): boolean => {
  const m = legend.gradePrefixes ? /^([A-Z])([A-Z][+-]?)$/.exec(token) : null;
  return m !== null && legend.gradePrefixes![m[1]!] === 'mark' && mapGrade(m[2]!, legend, true) !== undefined;
};
/** A result printed after the credits that the app does not map — a
 * withdrawal, an incomplete, an audit, no grade reported (red-team RT-094):
 * a grade's place all the same, so a letter or code word before the credits
 * is the title's last word. Not R or H, which flag columns print. */
const UNMAPPED_RESULT_RE = /^(?:W[A-Z]?|I|INC?|AU|AUD|NR|NG|E|UW|DR)$/;
/** A letter with a sign or in parentheses ("A+", "B-", "(C)"): a grade where
 * a grade sits, a title word inside a title ("A+ Essentials", "College
 * Physics (B)" — red-team RT-095). */
const SIGNED_OR_PAREN_LETTER_RE = /^(?:[A-F][+-]|\([A-F][+-]?\))$/;
/** A credit unit printed right after the credits value (red-team RT-088,
 * RT-290; Ladok's "hp", F6 2026-10-09). */
const CREDIT_UNIT_WORD_RE = /^(?:ECTS|CFU)$/i;
const CREDIT_UNIT_CODE_RE = /^(?:EC|LP|CP)$/;
const SMALL_CR_RE = /^(?:cr|Cr|crs|Crs)\.?$/;
/** Whether `unit`, printed right after the credits value `value`, is the
 * credits' unit and goes with them — never the grade (red-team RT-088,
 * RT-290, 2026-12-10). "cr" in small letters only ("CR" in capitals is the
 * grade Credit, F6 2026-10-09); "ECTS", "CFU" and Ladok's "hp" — small
 * letters: "HP" is a grade, High Pass, at WashU — always; EC, LP
 * and CP are grade codes too (UNSW, Duke, Sheffield), so only after a whole
 * or one-decimal credit value, with a mark or grade still to come (`next`)
 * and none the record's key maps — "Project   6   EC", the row's last cell,
 * keeps its grade. */
const creditUnitAfter = (value: string | undefined, unit: string, next: string | undefined, legend: LegendHints): boolean =>
  SMALL_CR_RE.test(unit) ||
  unit === 'hp' ||
  (CREDIT_UNIT_WORD_RE.test(unit) && mapGrade(unit, legend) === undefined) ||
  (CREDIT_UNIT_CODE_RE.test(unit) &&
    mapGrade(unit, legend) === undefined &&
    value !== undefined &&
    /^\d{1,2}(?:[.,]\d)?$/.test(value) &&
    next !== undefined &&
    (mapGrade(next, legend) !== undefined || /^\d{1,3}(?:[.,]\d{1,2})?%?$/.test(next)));

function mapGrade(token: string, legend: LegendHints = {}, inGradePosition = true): Grade | undefined {
  const t = token.toUpperCase().replace(/\s+/g, '');
  // A grade behind the key's course marks ("#A-", "$#B+") is that grade.
  if (inGradePosition && legend.courseMarks) {
    let k = 0;
    while (k < t.length - 1 && legend.courseMarks.includes(t[k]!)) k++;
    if (k > 0) return mapGrade(t.slice(k), legend, true);
  }
  // A grade behind the key's own prefix ("QF": an F under the grade
  // replacement policy) is that grade; a transfer prefix's is no grade of
  // this record's (`transferMarked`).
  const prefixed = inGradePosition && legend.gradePrefixes ? /^([A-Z])([A-Z][+-]?)$/.exec(t) : null;
  if (prefixed && legend.gradePrefixes![prefixed[1]!] === 'mark') return mapGrade(prefixed[2]!, legend, true);
  // Illinois's honors credit: the letter grade before the H (honorsSuffix).
  const honors = legend.honorsSuffix ? /^([A-D][+-]?|F)H$/.exec(t) : null;
  if (honors) return mapGrade(honors[1]!, legend, inGradePosition);
  if (inGradePosition) {
    if (CODED_PASS_TOKENS.has(t)) return 'S';
    if (CODED_FAIL_TOKENS.has(t)) return 'U';
    if (CODED_IN_PROGRESS_TOKENS.has(t)) return 'IP';
  }
  if (t === 'A+') return 'A'; // no A+ in the app's grade scale (2026-09-05)
  // On the Australian scale D, CR, P and N are bands of the mark beside them
  // (D = Distinction, 70–79), none of them the app's grades: left raw.
  if (legend.hdScale && /^(?:HD|D|CR|P|N)$/.test(t)) return undefined;
  if (LETTER_GRADE_RE.test(t)) {
    if (t === 'D+' || t === 'D-') return 'D';
    return t as Grade;
  }
  // Korean-style "A0 / B0" (the plain grade, beside A+ and B+): the zero is
  // the absence of a plus (public keys, 2026-09-26). Some write a raised circle
  // for it, "A° / B°" (DGIST's Academic Regulations, art. 46; 2026-12-27).
  if (/^[A-D][0°º]$/.test(t)) return t[0] as Grade;
  // The transcript's legend decides what E, N and S mean (never a guess).
  if (t === 'E' && legend.eFails) return 'F';
  if (t === 'N' && legend.nUnsatisfactory) return 'U';
  if (t === 'S' && legend.sIsTop) return undefined;
  if (t === 'NP' && legend.npPasses) return 'S';
  if (t === 'P' && legend.pIsLetter) return undefined;
  if (t === 'P' && legend.pInProgress) return 'IP';
  if (t === 'X' && legend.xContinues) return 'IP';
  if (legend.passFailBands && /^(?:PASS|FAIL)$/.test(t)) return undefined;
  if (PASS_TOKENS.has(t)) return 'S';
  if (FAIL_TOKENS.has(t)) return 'U';
  if (IN_PROGRESS_TOKENS.has(t)) return 'IP';
  return undefined;
}

/** A scan's row ending in its credits, its grade and the grade's grade point
 * (invented: "…   2.0   C+   2.3", the point often lost: "20   C+   23") — or
 * the grade and the point run together ("2.0   C20"). The grade cell is any
 * short word (a misread letter too: "Cv", ":A"); the point is 0.0 to 4.9. */
type GradePointTail = { credits: string; grade: string; points: number; pointsRaw: string; glued?: string };
const TAIL_CREDITS_RE = /^\d{1,2}(?:\.\d{1,2})?$/;
const TAIL_POINTS_RE = /^([0-4])[.,]?(\d)[,.;:]?$/;
const TAIL_GLUED_RE = /^([A-F][+-]?)([0-4])[.,]?(\d)$/;
const PLAIN_LETTER_RE = /^[A-F][+-]?$/;
function gradePointTail(flat: string): GradePointTail | undefined {
  const t = flat.trim().split(/\s+/).filter((x) => !/^[|[\]¦!]+$/.test(x));
  const n = t.length;
  if (n < 4) return undefined;
  const glued = TAIL_GLUED_RE.exec(t[n - 1]!);
  if (glued) return TAIL_CREDITS_RE.test(t[n - 2]!) ? { credits: t[n - 2]!, grade: glued[1]!, points: Number(`${glued[2]}.${glued[3]}`), pointsRaw: t[n - 1]!.slice(glued[1]!.length), glued: t[n - 1]! } : undefined;
  const p = TAIL_POINTS_RE.exec(t[n - 1]!);
  const g = t[n - 2]!;
  if (!p || !TAIL_CREDITS_RE.test(t[n - 3]!) || /\d/.test(g) || g.length > 3) return undefined;
  return { credits: t[n - 3]!, grade: g, points: Number(`${p[1]}.${p[2]}`), pointsRaw: t[n - 1]!.replace(/[,.;:]$/, '') };
}
/** The letters from best to worst, for the scale's sanity check. */
const LETTER_ORDER = ['A+', 'A', 'A-', 'B+', 'B', 'B-', 'C+', 'C', 'C-', 'D+', 'D', 'D-', 'E', 'F'];
/** The record's own grade points, letter by letter (DGS 2026-12-18): a
 * letter its key prints with one point (invented: "Fair work   B-   2.7"), else one its
 * rows that read whole print with one point, twice at least and never with
 * another. Undefined when the points do not fall as the letters do. */
function recordGradePoints(keyPairs: readonly [string, number][], rowPairs: readonly [string, number][]): Map<string, number> | undefined {
  const valuesOf = (pairs: readonly [string, number][]) => {
    const m = new Map<string, number[]>();
    for (const [l, v] of pairs) m.set(l, [...(m.get(l) ?? []), v]);
    return m;
  };
  const scale = new Map<string, number>();
  for (const [l, vs] of valuesOf(keyPairs)) if (new Set(vs).size === 1) scale.set(l, vs[0]!);
  for (const [l, vs] of valuesOf(rowPairs)) if (!scale.has(l) && vs.length >= 2 && new Set(vs).size === 1) scale.set(l, vs[0]!);
  let last = Infinity;
  for (const l of LETTER_ORDER) {
    const v = scale.get(l);
    if (v === undefined) continue;
    if (v > last) return undefined;
    last = v;
  }
  return scale;
}

/** A grade printed behind the key's transfer prefix ("TA", "TP" where the key
 * says its "T*" is transfer credit): the row is another school's credit. */
const transferMarked = (token: string | undefined, legend: LegendHints): boolean => {
  const m = token === undefined ? null : /^([A-Z])([A-Z][+-]?)$/.exec(token.toUpperCase());
  return m !== null && legend.gradePrefixes?.[m[1]!] === 'transfer' && mapGrade(m[2]!, legend) !== undefined;
};

/** A pass/fail-class token (S/U/IP family), as opposed to a letter grade: a
 * letter grade may replace a numeric guess on the row ("a real grade beats a
 * numeric guess"), a pass/fail token may not — the University of Sydney prints
 * "66   CR" where CR is the 65–74 band and the mark is the grade (2026-09-26). */
const isPassFailToken = (token: string, legend: LegendHints): boolean => {
  const g = mapGrade(token, legend);
  return g === 'S' || g === 'U' || g === 'IP';
};

/** Grade tokens that carry no letter grade but ARE the row's result, kept as
 * printed for the student to map (2026-09-26): a fraction mark (15/20, 28/30,
 * 16.2/20), the Italian 30 with honours ("30L", "30 e lode"), the Chinese
 * five-level words, and a CJK grade character (優 / 良 / 合格 / 及格). */
const FRACTION_MARK_RE = /^\d{1,2}(?:[.,]\d{1,2})?\/(?:10|20|30)$/;
const LODE_RE = /^30\s?(?:L|e lode|cum laude|con lode)$/i;
// "Excellence" beside "Excellent" (DGS 2026-12-07): a distinction-or-pass
// course's result, printed as the noun in a column of marks.
const GRADE_WORD_RE = /^(?:excellen(?:t|ce)|good|medium|fair|qualified|average|poor|distinction|merit|very good|pass with distinction|high pass|low pass|honou?rs)$/i;
const CJK_GRADE_RE = /^[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]{1,3}$/u;
/** Phrases a transcript prints as several words in the grade cell, joined
 * before the token scan so they read as one token. */
const GRADE_PHRASES: readonly (readonly string[])[] = [
  ['30', 'e', 'lode'],
  ['30', 'cum', 'laude'],
  ['30', 'con', 'lode'],
  ['nicht', 'bestanden'],
  ['non', 'superato'],
  ['non', 'superata'],
  ['very', 'good'],
  ['pass', 'with', 'distinction'],
  ['high', 'pass'],
  ['low', 'pass'],
];
const joinGradePhrases = (tokens: string[]): string[] => {
  const out: string[] = [];
  for (let i = 0; i < tokens.length; i++) {
    const phrase = GRADE_PHRASES.find((p) => p.every((w, j) => tokens[i + j]?.toLowerCase() === w));
    if (phrase) {
      out.push(tokens.slice(i, i + phrase.length).join(' '));
      i += phrase.length - 1;
    } else out.push(tokens[i]!);
  }
  return out;
};

/** A cell that reads as a plausible credit value (0 ≤ n ≤ 30, up to 3
 * decimals — Banner and PeopleSoft print "3.000", 2026-09-05). */
/** WPI prints its seven-week-term credits as a fraction, "1/3" (DGS
 * 2026-09-20): read as the number, to three decimals. */
const FRACTION_CREDITS_RE = /^(\d)\/(\d)$/;
/** "3.000" → 3 decimals, "3" → 0 (the credits' printed format, 2026-09-26). */
const decimalsOf = (token: string): number => (/[.,](\d+)$/.exec(token)?.[1] ?? '').length;
const numericLike = (token: string): boolean => /^\d{1,3}(?:[.,]\d{1,2})?$/.test(token);

function asCredits(token: string): number | undefined {
  const fraction = FRACTION_CREDITS_RE.exec(token);
  if (fraction && Number(fraction[2]) > 0) return Math.round((Number(fraction[1]) / Number(fraction[2])) * 1000) / 1000;
  if (!/^\d{1,2}(?:[.,]\d{1,3})?$/.test(token)) return undefined;
  if (/^0\d$/.test(token)) return undefined; // "01" is a section number, not 1 credit
  const n = Number(token.replace(',', '.'));
  // 0 is a real value (zero-credit seminars, internships — "0.00 S"), kept
  // since 2026-09-05 so such rows do not come back with blank credits.
  return n >= 0 && n <= 30 ? n : undefined;
}

/** The credits cell as a COLUMN-MAPPED layout may print it (2026-09-26):
 * parentheses round a value no credit was awarded for (Tulane "(3.000)"), a
 * lecture:lab sum (IISc "3:1"), WPI's fraction, and values up to 120 — UK and
 * Australian credit points (15, 20, 40, 60), UChicago's 100 units — which the
 * position-free scan must keep refusing (a mark of 85 would read as credits). */
function asCreditsWide(token: string): number | undefined {
  const bare = /^\(\d{1,3}(?:[.,]\d{1,3})?\)$/.test(token) ? token.slice(1, -1) : token;
  const lectureLab = /^(\d{1,2}):(\d{1,2})$/.exec(bare);
  if (lectureLab) return Number(lectureLab[1]) + Number(lectureLab[2]);
  const narrow = asCredits(bare);
  if (narrow !== undefined) return narrow;
  if (!/^\d{1,3}(?:[.,]\d{1,3})?$/.test(bare)) return undefined;
  const n = Number(bare.replace(',', '.'));
  return n > 30 && n <= 120 ? n : undefined;
}

/** The kinds of column a course table's header line names — read so the row
 * scan knows WHERE the grade and the credits sit (public-transcript research,
 * 2026-09-26): marks columns before the grade (Indian universities), the
 * grade before the credits (Banner Self-Service), attempted/earned pairs
 * (PeopleSoft), ECTS beside a local grade (Europe), a level or type cell. */
// 'stat' (F6, transcript accuracy program, 2026-10-09): a class statistic
// beside the row — Alberta's "Class Avg" / "Class Enrl", Minerva's "Class
// Avg.", McMaster's "MEDIAN" ("B+ (242)": the median grade and the class
// size) — a number, a grade, a placeholder or a parenthesised count that says
// nothing about the student's own result.
type ColumnKind = 'code' | 'title' | 'credits' | 'ects' | 'attempted' | 'earned' | 'grade' | 'points' | 'mark' | 'level' | 'flag' | 'term' | 'serial' | 'workload' | 'duration' | 'stat';

const COLUMN_KIND_RES: readonly (readonly [ColumnKind, RegExp])[] = [
  ['serial', /^(?:s\.?\s*)?(?:no\.?|sl\.?\s*no\.?|sr\.?\s*no\.?|#|s\.?\s*n\.?)$/i],
  // "TM" (F6, 2026-10-09): McMaster's term-of-session ordinal column.
  ['term', /^(?:term|tm|semester|session|period|periodo|período|date|year|academic\s*year|semester\s*ending\s*date|quarter|exam\s*(?:period|month|date)|date\s*of\s*exam(?:ination)?|(?:month\s*(?:&|and|\/)?\s*)?year\s*(?:of\s*)?(?:passing|exam(?:ination)?)|month\s*(?:&|and|\/)?\s*year|announced\s*on|declared\s*on|date\s*of\s*result|result\s*date|completed|pr[üu]fungsdatum|datum|fecha|data|semestre|per[ií]odo\s*letivo)$/i],
  ['code', /^(?:course|subject|subj\.?|subject\s*code|course\s*(?:code|id|no\.?|number|num\.?|unit\s*code|listing)|subno|sub\.?\s*no\.?|subject\s*no\.?|code|kode(?:\s*\/\s*code)?|no\.?|number|cat\.?\s*no\.?|ref\.?|clave|código|codigo|course\s*unit|crs\.?(?:\s*no\.?)?|crse(?:\s*no\.?)?|dept\s*crs|modulnummer|modul-?nr\.?|modul\s*no\.?|kennung)$/i],
  ['title', /(?:title|name|description|nama|titre|denominaci|disciplina|asignatura|materia|curso|course\s*unit\s*name|subject\s*name|unit\s*of\s*study|modul(?!nummer|-?nr|\s*no)|module|lehrveranstaltung)/i],
  ['flag', /^(?:r|rpt|repeat(?:ed)?|h|flag|notes?|remarks?|type|course\s*type|(?:course\s*)?attributes?|category|status|exam\s*type|tipo(?:\s*de\s*examen)?|mode|comments?|excl\.?|incl\.?|situa[çc][aã]o|section|sec\.?|instructor|room|days|time|campus|component|delivery|part|option|classification\s*code|core\/elective|elective\/core|resit|pass\/fail|p\/f|honor\s*code|notation|code)$/i],
  ['mark', /(?:marks?|mrk|score|internals?|externals?|total|theor(?:y|etical)|practical|term\s*work|assessment|exam(?:ination)?|full|max|obtained|nota\b|média|media\b|promedio|calif|punt|out\s*of)/i],
  ['attempted', /(?:attempt|taken|enrol|registered|inscri)/i],
  ['earned', /(?:earned|passed|aprobad|obtid|erworben)/i],
  // "Quality" alone (DGS 2026-12-06): a Banner header whose "Points" sits on
  // its second line, under it.
  ['points', /^(?:(?:quality|grade|honor|gpa)\s*(?:points?|pts?)|quality|q\.?\s*pts?|g\.?\s*pts?|gps?|pts?|points?|qpts?|gpa\s*hrs?|gpa|c\s*\*\s*g|cxg|credit\s*x\s*grade|credits?\s*\*\s*(?:grade\s*)?points?)$/i],
  // "CH" left this list for the credits (F6, 2026-10-09): HEC / NUST / UET
  // transcripts print credit hours as CH; a second credits cell beside it is
  // handled below (readColumnHeader).
  ['workload', /^(?:carga\s*hor[aá]ria|workload|contact\s*hours|hours\s*per\s*week|lecture\s*hours|l-t-p|ltp|wochenstunden|sws|freq\.?|frequ[êe]ncia|attendance|presença|asistencia)$/i],
  ['duration', /^duration/i],
  ['ects', /^(?:ects(?:\s*credits?)?|ects\s*cr\.?|credit\s*\(?ects\)?)$/i],
  // F6 (2026-10-09): Sabanci's "SU CREDIT", Minerva's "C.E.U." (continuing-
  // education units, printed beside "Cr."), HEC's "CH" (credit hours).
  // Ladok's "Scope" (Swedish omfattning) is the course's credits (F6).
  ['credits', /^(?:credits?|cr\.?|crd|crds|unts|scope|omfattning|su\s*credits?|c\.?e\.?u\.?s?|ch|cr\.?\s*hrs?\.?|hrs?\.?|hours|credit\s*(?:hours?|hrs?|value|units?|points?|weight)|units?|cu|course\s*units?|unit\s*value|sem\.?\s*hrs?|semester\s*(?:hours?|credits?)|quarter\s*(?:units?|hours?|hrs?)|sks(?:\s*\/\s*credits?)?|weight|wgt|units?\s*of\s*credit|cp|cfu|créditos?(?:\s+(?:aula|trabalho))?|creditos?|crédits?|kredit|c)$/i],
  // "Grade Remark" (F6, 2026-10-09): Alberta's grade column, two words.
  // "AGC" (DGS 2026-12-16): a Brazilian record's general assessment, the
  // column its grade word is printed in — "GKA" in the record's English
  // translation; its "CEF" / "FEC" (final-exam concept) is left unnamed.
  // "Record" (DGS 2026-12-07): a scanned bachelor's record heading its marks
  // "Record", a word space after "Credits" ("Credits Record" — two columns,
  // as "Credits Score" is).
  ['grade', /^(?:grade|grd|gr|letter\s*grade|grade\s*remarks?|final\s*grade|results?|outcome|nilai(?:\s*\/\s*grade)?|grado|voto|calificaci[oó]n|betyg|karakter|note|conceito|grade\s*letter|grade\s*\(?letter\)?|local\s*grade|ects\s*grade|honor|honou?rs|classification|record|agc|gka)$/i],
  // ("FHEQ Level" stays a flag column: a framework level 7 module in an
  // integrated master's year is still undergraduate work — F6 review, 2026-10-09.)
  ['level', /^(?:level|lvl|career|academic\s*career|ug\/gr|course\s*level)$/i],
  // Western's "AVG" and "SIZ" (class average and size) beside its "UNTS".
  ['stat', /^(?:class(?:\s*(?:avg\.?|average|enrl\.?|enrol(?:l)?ment|size|rank|median))?|median|avg\.?|average|siz|size|enrl\.?)$/i],
];

/** A header cell in Portuguese or Spanish — the words a Brazilian histórico
 * escolar or a Latin American certificado prints over its columns (F6 review,
 * 2026-10-09). Beside such a cell "CH" is the carga horária (hours), not the
 * credit hours. Anchored: the whole cell, its parenthesis stripped. */
const IBERIAN_HEADER_WORD_RE = /^(?:c[óo]digo|disciplina|asignatura|materia|clave|nota|conceito|calificaci[oó]n|situa[çc][aã]o|cr[ée]ditos?|per[ií]odo(?:\s*letivo)?|semestre|a[ñn]o|turma|carga\s*hor[aá]ria|frequ[êe]ncia|resultado)$/i;
/** An academic year and the number of its semester in one cell (DGS
 * 2026-12-05): "2018-2019-1", "2018-2019(2)", or with two-digit years,
 * "18-19(1)" — a pair of consecutive years, then the semester, 1 to 3,
 * after a hyphen or in parentheses (full-width ones too). A two-digit year
 * is 20xx, or 19xx from 70 up. Anything else, a pair that is not consecutive
 * included, is no such cell. */
export function academicYearTermCell(cell: string): { first: number; semester: number } | undefined {
  const m = /^((?:19|20)?\d{2})\s*[-–]\s*((?:19|20)?\d{2})\s*(?:[(（]\s*([1-3])\s*[)）]|-\s*([1-3]))$/.exec(cell.trim());
  if (!m) return undefined;
  const full = (y: string): number => (y.length === 4 ? Number(y) : Number(y) >= 70 ? 1900 + Number(y) : 2000 + Number(y));
  const first = full(m[1]!);
  const second = full(m[2]!);
  if (second !== first + 1) return undefined;
  return { first, semester: Number(m[3] ?? m[4]) };
}
/** A header word over a TERM column under which a bare one- or two-digit
 * number is the document's own term numbering (F6 review, 2026-10-09): "TM"
 * (McMaster's term-of-session ordinal), "Semester", "Term", "Session",
 * "Period", "Year", "Quarter". Under a date word ("Date", "Announced on",
 * "Datum") a bare number is no term cell at all. */
const TERM_NUMBER_HEADER_RE = /^(?:tm|term|semester|semestre|session|period|periodo|per[ií]odo(?:\s*letivo)?|year|academic\s*year|quarter)$/i;
/** A header word over a column of EXAM dates (DGS 2026-12-07): "Exam Date",
 * "Exam Month", "Date of Exam(ination)", "Examination Date" — and, as Indian
 * mark sheets print it, "Year of Passing", "Month and Year of Passing",
 * "Month & Year" (transcript sweep 2026-12-23). Under it a cell of a month and
 * a year (`examCellTerm`) is the month the course was examined — the term that
 * sat it, by the exam-month rule of 2026-09-26 (`examMonthTerm`). "of" may be
 * missing: a scanned header loses its two-letter words (readColumnHeader). */
const EXAM_DATE_HEADER_RE = /^(?:exam(?:ination)?\s*(?:date|month)|date\s*of\s*exam(?:ination)?|(?:month\s*(?:&|and|\/)?\s*)?year\s*(?:of\s*)?(?:passing|exam(?:ination)?)|month\s*(?:&|and|\/)?\s*year)$/i;
/** A year and a month, "2031-06" — or as a scan misreads the month, "2031-00",
 * "2031-061": the cell is still the exam date, its month unread. */
const EXAM_MONTH_CELL_RE = /^((?:19|20)\d{2})[-./](\d{2,3})$/;
/** A month's name and a year, "NOV 2030", "Nov-30", "April/May 2031", or its
 * first letter alone, "N30" (transcript sweep 2026-12-23). */
const EXAM_NAMED_CELL_RE = /^(?:([a-z]+)\.?\s*[/&-]\s*)?([a-z]+)\.?[\s,/-]*((?:19|20)?\d{2})$/i;
const MONTH_WORDS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
/** The months a word can stand for: a name, a name cut short after three
 * letters or more ("Sept"), or a first letter. */
const monthsNamed = (word: string): number[] => (word.length === 2 ? [] : MONTH_WORDS.flatMap((m, i) => (m.startsWith(word.toLowerCase()) ? [i + 1] : [])));
/** A scan's lone vertical stroke — a bar, a capital I, a small l, a bracket
 * or an exclamation mark — read where a thin digit was printed (DGS
 * 2026-12-07). Only ever a cell left unread, never a value. */
const OCR_STROKE_CELL_RE = /^[|Il![\]¦]$/;
/** The term an exam month names (the rule of 2026-09-26, item 4, for a term
 * line's exam month, applied to a row's exam date — DGS 2026-12-07): the
 * fall for an exam in November to February, else the spring. A January or
 * February exam closes the fall that began the September before, so the year
 * is the one before the exam's. A month that is no month (a misread "00")
 * names the year alone. */
export function examMonthTerm(year: number, month: number): { year: number; season?: Season } {
  if (!(month >= 1 && month <= 12)) return { year };
  if (month <= 2) return { year: year - 1, season: 'fall' };
  return month >= 11 ? { year, season: 'fall' } : { year, season: 'spring' };
}

/** The term an exam-date cell names, or undefined when it is no such cell. Of
 * two months ("Nov/Dec 2030") the one beside the year counts. A first letter
 * can be two or three months: April and August are the same term, so "A31" is
 * the spring; January and June are not, so "J31" names the year alone. */
function examCellTerm(cell: string): { year: number; season?: Season } | undefined {
  const digits = EXAM_MONTH_CELL_RE.exec(cell);
  if (digits) return examMonthTerm(Number(digits[1]), digits[2]!.length === 2 ? Number(digits[2]) : 0);
  const named = EXAM_NAMED_CELL_RE.exec(cell);
  if (!named || (named[1] !== undefined && monthsNamed(named[1]).length === 0)) return undefined;
  const digitsOfYear = named[3]!;
  const year = digitsOfYear.length === 4 ? Number(digitsOfYear) : Number(digitsOfYear) >= 70 ? 1900 + Number(digitsOfYear) : 2000 + Number(digitsOfYear);
  const terms = monthsNamed(named[2]!).map((month) => examMonthTerm(year, month));
  if (terms.length === 0) return undefined;
  return terms.every((t) => t.year === terms[0]!.year && t.season === terms[0]!.season) ? terms[0] : { year };
}

/** A month's name and its year, two words of one exam-date cell ("NOV 2030"),
 * joined again: apart, the name read as the grade (2026-12-23). */
function joinExamDates(tokens: readonly string[]): string[] {
  const joined: string[] = [];
  for (let i = 0; i < tokens.length; i++) {
    const pair = `${tokens[i]} ${tokens[i + 1]}`;
    if (/^[a-z]{3}/i.test(tokens[i]!) && /^(?:19|20)\d{2}$/.test(tokens[i + 1] ?? '') && examCellTerm(pair) !== undefined) {
      joined.push(pair);
      i += 1;
    } else joined.push(tokens[i]!);
  }
  return joined;
}

/** The kinds of a header line, in column order — or undefined when the line
 * is not a course-table header: fewer than three cells, fewer than three of
 * them recognised, no course/title column, or nothing to read (no credits,
 * grade or marks column). A cell no pattern knows is 'flag' (skipped). */
/** The header's cell texts, kept beside the kinds (Sharif "Theoretical /
 * Practical" are credit hours, not marks, when no credits column exists). */
let lastHeaderCells: string[] = [];
/** The kind ONE header cell names, read the way readColumnHeader always has
 * (2026-09-26): "Credits (ECTS)", "Grade (Letter)", "Score (10)" — the
 * parenthesis qualifies the column, it does not rename it; a slash joins two
 * languages ("Kode / Code") and the first half decides — since F6 (2026-10-09)
 * only when every other half is itself a header word, so Minerva's "Cr. /
 * C.E.U. Grade" is not cut at its slash. `anchored` says the pattern named the
 * cell as a whole; the title, mark, attempted and earned patterns match a
 * word inside the cell ("Course Title", "Internal Marks", "Units Taken"). */
function cellKind(cell: string): { kind: ColumnKind; anchored: boolean } | undefined {
  // The parenthesis and everything after it go when the cell ends in ")" —
  // what /\s*\(.*\)\s*$/ removed, in time linear in the cell: that pattern
  // backtracked over every "(" of a long line with no ")" at its end, and the
  // cuts below made one crafted line cost cubic time (red-team RT-112).
  const open = cell.indexOf('(');
  const trimmed = (open >= 0 && cell.trimEnd().endsWith(')') ? cell.slice(0, open) : cell).trim();
  const halves = trimmed.split(/\s*\/\s*/);
  const gradeRe = COLUMN_KIND_RES.find(([kind]) => kind === 'grade')![1];
  const match = (text: string): { kind: ColumnKind; anchored: boolean } | undefined => {
    for (const [kind, re] of COLUMN_KIND_RES) {
      // The unanchored mark pattern finds "mark" inside "Grade Remark"
      // (Alberta's grade column, F6 2026-10-09): a cell the grade pattern
      // names whole is the grade, never a mark.
      if (kind === 'mark' && gradeRe.test(text)) continue;
      if (re.test(text) || (kind === 'title' && re.test(cell)) || (kind === 'mark' && re.test(cell) && !/credit|unit|hour|grade|point/i.test(cell))) {
        return { kind, anchored: re.source.startsWith('^') };
      }
    }
    return undefined;
  };
  const head = halves.length > 1 && halves.slice(1).every((h) => match(h) !== undefined) ? halves[0]! : trimmed;
  return match(head);
}
/** The kinds a header cell names — usually one. Two when the PDF's layout
 * stage joined two header words into one cell with a single space between
 * them (F6, 2026-10-09: Minerva's "Cr. / C.E.U. Grade" and "Remarks Earned"
 * are the credits and the grade, the remarks and the earned units): a cell
 * no pattern names as a whole is cut at the one space where both parts are
 * header words of different kinds; a cell a pattern names only by a word
 * inside it ("Remarks Earned" holds "earned") is cut only when its first part
 * is a remarks-type word — "Units Taken", "Credits Earned", "Course Title",
 * "Marks Obtained" stay one column, as does any cell a pattern names whole
 * ("Grade Points", "Credit Hours"). */
function cellKinds(cell: string): ColumnKind[] {
  const whole = cellKind(cell);
  if (whole?.anchored) return [whole.kind];
  const words = cell.trim().split(/\s+/);
  // No header cell is cut in two past eight words — the longest header words
  // are four ("Credits * Grade Points") — and trying every cut of a long line
  // cost cubic time (red-team RT-112).
  if (words.length > 8) return [whole?.kind ?? 'flag'];
  // "Attempted Earned" and "Attempted Earned Grade", the words a single space
  // apart over their columns (DGS 2026-12-06: a record heading its table
  // "Course   Description   Attempted Earned Grade   Points", and every row's
  // grade read into its title): one column per word — no transcript heads
  // ONE column "Attempted Earned".
  if ((words.length === 2 || words.length === 3) && /^attempted$/i.test(words[0]!) && /^earned$/i.test(words[1]!) && (words.length === 2 || cellKind(words[2]!)?.kind === 'grade')) return words.length === 2 ? ['attempted', 'earned'] : ['attempted', 'earned', 'grade'];
  // "Score GPA", a word space apart (DGS 2026-12-06: the GPA column's name,
  // printed on a line of its own, joined to the score's by the layout): the
  // score and the grade points, two columns.
  if (words.length === 2 && /^(?:scores?|marks?)$/i.test(words[0]!) && cellKind(words[1]!)?.kind === 'points' && cellKind(words[1]!)?.anchored === true) return ['mark', 'points'];
  // A credits word, "Score" or "Marks", and a course-attribute word, each a
  // single space apart (DGS 2026-12-05: a code-less record heading each of
  // its two side-by-side tables "Course   Credits Score Attribute"): three
  // columns, the rule for "Credits Score" below with the attribute after it.
  if (words.length === 3) {
    const [credits, attribute] = [cellKind(words[0]!), cellKind(words[2]!)];
    if (credits?.anchored && credits.kind === 'credits' && /^(?:scores?|marks?)$/i.test(words[1]!) && attribute?.anchored && attribute.kind === 'flag') return ['credits', 'mark', 'flag'];
  }
  for (let cut = words.length - 1; cut >= 1; cut--) {
    const first = cellKind(words.slice(0, cut).join(' '));
    const second = cellKind(words.slice(cut).join(' '));
    // Two class statistics a single space apart (DGS 2026-12-05: a header
    // printing "Unts   Grd   Siz Avg", the class size and the class average
    // over two columns of numbers): two columns, as "Siz   Avg" would be.
    // Only when no pattern names the cell whole — "Class Avg" is one column.
    const twoStats = whole === undefined && first?.kind === 'stat' && second?.kind === 'stat' && first.anchored && second.anchored;
    if (!first || !second || (first.kind === second.kind && !twoStats)) continue;
    if (whole === undefined || (first.anchored && first.kind === 'flag')) return [first.kind, second.kind];
    // A credits word, then "Score" or "Marks" on its own (DGS 2026-12-05: a
    // header printing "Course   Credits Score   Term", the two words a single
    // space apart over two columns): the credits and the score are two
    // columns — no transcript heads ONE column "Credits Score", while
    // "Credits Earned" and "Units Taken" stay one (the earned and attempted
    // credits).
    if (first.anchored && first.kind === 'credits' && second.kind === 'mark' && /^(?:scores?|marks?)$/i.test(words.slice(cut).join(' '))) return [first.kind, second.kind];
  }
  return [whole?.kind ?? 'flag'];
}
/** A cell is "known whole" when a pattern names it as it stands — the test the
 * two-line header join asks of every joined pair (joinedHeaderKinds). */
const knownWhole = (cell: string): boolean => cellKind(cell) !== undefined;

// ---------------------------------------------------------------------------
// A scanned header's OCR noise (OCR plan step 2.5, 2026-10-09). The
// header-mapped row path reads WHERE the grade and the credits sit from the
// header line; on a scan one misread header word left a table unmapped and its
// rows read their grade into the title (the bench: Alberta's sample 19 → 3 rows
// right at office-scan quality; Minerva's "Cr./C.E.U." read "Cr./C.E\U." and
// every grade under it was lost). These repairs — the noise marks, a word
// one letter off, a two-line header's run-together lower line — run ONLY on
// OCR lines (parseExternalTranscript was given confidences); a text layer's
// header is read exactly as before. Measured in docs/OCR-BENCHMARK.md
// ("Plan step 2.5") and DECISIONS 2026-10-09.
// ---------------------------------------------------------------------------

/** Marks a scan prints for specks, stains and table rules — never part of a
 * header word: backslash, tilde, equals, bars, underscores, carets, quotes,
 * guillemets, braces and angle brackets, ¢ © ® ¬ and "!". A header cell is
 * read with them removed ("Cr./C.E\U." is "Cr./C.EU.", "Avg ~~ Enrl" is "Avg
 * Enrl"); a cell of nothing but noise is no cell. The full stop, the slash,
 * the hyphen, "&", "#", "*" and parentheses stay: header words use them
 * ("Cr.", "Kode / Code", "L-T-P", "Month & Year", "#", "C * G", "Grade (Letter)"). */
const OCR_HEADER_NOISE_RE = /[\\~=|_^`"“”‘’«»¢©®¬{}<>!]+/g;
const ocrHeaderCell = (cell: string): string => cell.replace(OCR_HEADER_NOISE_RE, '').replace(/\s+/g, ' ').trim().replace(/[.:]+$/, '');

/** The header words (four letters or more) a scan's misread word may be
 * repaired to — every one a word COLUMN_KIND_RES names on its own, so a
 * repaired cell is read by exactly the patterns a printed one is
 * (tests/ocr-header-noise.test.ts asserts that each one maps). Lower case,
 * compared without case. Add a word here when a header word joins
 * COLUMN_KIND_RES and a scan of it is seen misread. */
const OCR_HEADER_WORDS: readonly string[] = [
  // the course and its title
  'course', 'subject', 'code', 'number', 'title', 'name', 'description', 'module',
  // credits and units
  'credit', 'credits', 'units', 'unit', 'hours', 'scope', 'weight', 'ects', 'unts',
  // grades, marks and points
  'grade', 'result', 'results', 'outcome', 'classification', 'marks', 'mark', 'score', 'total', 'obtained', 'points', 'point', 'qpts',
  // attempted / earned
  'attempted', 'taken', 'enrolled', 'registered', 'earned', 'passed',
  // terms and dates
  'term', 'semester', 'session', 'period', 'year', 'date', 'quarter', 'completed',
  // flags and statistics
  'remark', 'remarks', 'notes', 'type', 'category', 'status', 'section', 'repeat', 'repeated', 'comments', 'instructor', 'class', 'average', 'median', 'enrl',
  // the level
  'level', 'career',
];
/** …and a word that names a column only among others ("Year of Passing",
 * 2026-12-24): alone it may be the marks to pass, and stays unread. */
const OCR_HEADER_PHRASE_WORDS: readonly string[] = ['passing'];
const OCR_HEADER_WORD_SET = new Set([...OCR_HEADER_WORDS, ...OCR_HEADER_PHRASE_WORDS]);

/** True when `a` becomes `b` by at most one inserted, deleted or substituted
 * character (Levenshtein distance ≤ 1) — the misread of a single glyph. */
function withinOneEdit(a: string, b: string): boolean {
  if (a === b) return true;
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i++;
  if (a.length === b.length) return a.slice(i + 1) === b.slice(i + 1);
  return a.length > b.length ? a.slice(i + 1) === b.slice(i) : a.slice(i) === b.slice(i + 1);
}

/** A scanned header cell no pattern names, with each word of four letters
 * or more that is not a header word replaced by the header word a single
 * glyph away ("Gradc" → "grade", "Crcdits" → "credits", "Remaik" →
 * "remark"); undefined when no word could be repaired, when a word's
 * candidates name different kinds of column ("Unite" is one glyph from
 * "unit" and from "units" — both the credits, so either), or when the
 * repaired cell is still no header cell. Words of three letters or fewer
 * are never repaired: "Avy" is one glyph from "Avg" — and from "Any" and
 * "Ave". A word with a digit or a symbol inside is never repaired. */
export function ocrRepairHeaderCell(cell: string): string | undefined {
  let changed = false;
  const words = cell.split(' ').map((word) => {
    const bare = word.replace(/[.:]+$/, '');
    const letters = bare.toLowerCase();
    if (letters.length < 4 || OCR_HEADER_WORD_SET.has(letters) || !/^\p{L}+$/u.test(letters)) return word;
    const candidates = [...OCR_HEADER_WORD_SET].filter((w) => withinOneEdit(letters, w));
    if (candidates.length === 0) return word;
    const kindsOf = (w: string) => JSON.stringify(cellKinds(w));
    if (candidates.some((w) => kindsOf(w) !== kindsOf(candidates[0]!))) return word;
    changed = true;
    return candidates[0]!;
  });
  if (!changed) return undefined;
  const repaired = words.join(' ');
  return knownWhole(repaired) ? repaired : undefined;
}
/** A scanned header cell holding several column names run together, the
 * engine having read the gaps between them as word spaces (DGS 2026-12-18, a
 * two-column bachelor's scan heading each half "Course No   Course Title
 * Credits Earned   Grade   Grade Points" and read as "Course No Course Title"
 * and "Credits Earned Grade Grade Points"): the cell is those names, one cell
 * each, when
 *  - no pattern names the cell whole and no parenthesis qualifies it;
 *  - it is three to eight words, and every way of cutting it is tried;
 *  - each piece is a header name — one its pattern names whole, or two words
 *    whose first a pattern names whole ("Course Title", "Credits Earned"),
 *    a word a single glyph off repaired as `ocrRepairHeaderCell` repairs it;
 *  - two pieces side by side name different kinds of column;
 *  - one cut has the fewest pieces (two at least), and no other cut of as
 *    few pieces names other kinds.
 * Otherwise the cell is left as read. OCR lines only. */
export function ocrRunTogetherHeaderCells(cell: string): string[] {
  if (/\(.*\)/.test(cell) || cellKind(cell)?.anchored === true) return [cell];
  const words = cell.split(' ').map((w) => w.replace(/^[()]+|[()]+$/g, '')).filter((w) => w !== '');
  if (words.length < 3 || words.length > 8) return [cell];
  const nameOf = (piece: string): { text: string; kind: ColumnKind } | undefined => {
    const text = cellKind(piece) !== undefined ? piece : ocrRepairHeaderCell(piece);
    if (text === undefined) return undefined;
    const k = cellKind(text)!;
    const parts = text.split(' ');
    if (k.anchored && parts.length <= 3) return { text, kind: k.kind };
    if (parts.length === 2 && cellKind(parts[0]!)?.anchored === true && k.kind !== 'flag') return { text, kind: k.kind };
    return undefined;
  };
  // best[i]: the fewest-piece cuts of words[0..i), as kinds and texts.
  type Cut = { texts: string[]; kinds: ColumnKind[] };
  const best: (Cut[] | undefined)[] = [[{ texts: [], kinds: [] }]];
  for (let i = 1; i <= words.length; i++) {
    let found: Cut[] | undefined;
    for (let j = Math.max(0, i - 3); j < i; j++) {
      const before = best[j];
      if (!before) continue;
      const name = nameOf(words.slice(j, i).join(' '));
      if (!name) continue;
      for (const b of before) {
        if (b.kinds.length > 0 && b.kinds[b.kinds.length - 1] === name.kind) continue;
        const cut = { texts: [...b.texts, name.text], kinds: [...b.kinds, name.kind] };
        if (!found || cut.texts.length < found[0]!.texts.length) found = [cut];
        else if (cut.texts.length === found[0]!.texts.length) found.push(cut);
      }
    }
    best[i] = found;
  }
  const cuts = best[words.length];
  if (!cuts || cuts[0]!.texts.length < 2) return [cell];
  if (cuts.some((c) => c.kinds.join(' ') !== cuts[0]!.kinds.join(' '))) return [cell];
  return cuts[0]!.texts;
}
/** A cell a column pattern names as it stands (`knownWhole`) — exported for
 * tests/ocr-header-noise.test.ts, which checks every OCR_HEADER_WORDS entry. */
export const isHeaderCell = knownWhole;
export { OCR_HEADER_WORDS };

// ---------------------------------------------------------------------------
// OCR numeric corrections (Batch C, the DGS's answer (4) of 2026-10-09: "OCR-
// only numeric cells: unambiguous letter-for-digit shapes inside credits/grade
// cells are corrected, the ⚠ flag stays and the raw reading is shown beside the
// value; names, titles and the university string are never altered").
// ---------------------------------------------------------------------------

/** The letters a scan prints for a digit and that no number contains: a
 * capital or small O for 0, a small l or a capital I for 1. Nothing
 * else — S, B, Z and G are grades or words as often as they are 5, 8, 2 and 6,
 * and a colon for a decimal point ("3:0") is also a lecture:lab pair ("3:1",
 * IISc), so none of those is ever rewritten. A bar "|" is NOT a letter for 1
 * (review fix 2026-10-10): on a ruled scan it is the table's own rule glued to
 * a value ("3|" is 3 beside a rule, not 31), so a token with a bar is never
 * corrected. */
const OCR_DIGIT_LOOKALIKES: Readonly<Record<string, string>> = { O: '0', o: '0', l: '1', I: '1' };

/** The corrected form of ONE token a scan may have misread inside a credits or
 * grade cell, or undefined when the token is not such a misreading:
 *  - a number of up to three digits, with an optional point or comma and up to
 *    three decimals, written with at least one real digit AND at least one
 *    letter shaped like a digit ("3.O" → "3.0", "l.5" → "1.5", "4,O0" → "4,00",
 *    "8O" → "80"); a token with no real digit ("IO", "I", "l") is a word;
 *  - a letter grade A–D whose plus the engine read as a "t" ("Bt" → "B+");
 *  - a section sign alone, the S grade it was printed as ("§" → "S");
 *  - a plain grade of the Korean scale, A0–D0, whose zero the engine read as
 *    a letter of its shape: an O, a Q, or a D after A–C ("AO", "AQ", "AD" →
 *    "A0"; DGS 2026-12-07, a 150-dpi scan) — "DD" is a grade of its own
 *    (the Turkish scale) and is left alone.
 * Two shapes are ambiguous and never corrected (review fix 2026-10-10): a whole
 * number made only of strokes — I, l and 1 — is a Roman numeral as often as a
 * number ("Calculus I1" is a misread "Calculus II", never 11 credits), and a
 * whole number whose FIRST character is a letter ("IO1", "O5") reads as a word
 * before a number. A decimal ("l.5", "I.0") keeps its letter-first form: no
 * word or numeral has a point inside it.
 * The caller (`readCourseRow`) decides whether the corrected token is used: only
 * where it then fills the row's credits or grade that the scan's own reading
 * left empty, and never when it would change a title word. */
export function ocrCellCorrection(token: string): string | undefined {
  if (/^[\dOoIl]{1,3}(?:[.,][\dOoIl]{1,3})?$/.test(token) && /\d/.test(token) && /[OoIl]/.test(token)) {
    const whole = !/[.,]/.test(token);
    if (whole && (/^[1Il]+$/.test(token) || !/^\d/.test(token))) return undefined;
    return token.replace(/[OoIl]/g, (ch) => OCR_DIGIT_LOOKALIKES[ch]!);
  }
  const plus = /^([A-D])t$/.exec(token);
  if (plus) return `${plus[1]}+`;
  // A section sign is no grade and no number: the S it was printed as (DGS
  // 2026-12-10). Only the whole token — "§.0" is left alone.
  if (token === '§') return 'S';
  const zero = /^([A-D])[OoQ]$|^([A-C])D$/.exec(token);
  return zero ? `${zero[1] ?? zero[2]}0` : undefined;
}

/** A scan's title with the table's rule left at its start taken off (DGS
 * 2026-12-10): a mark alone before the first word ("|   Hive Hygiene") or
 * glued to it ("|Pollination", "[Swarming", "¦Queen Rearing") — a "[" only
 * when the title closes no bracket — and a mark alone after its last word. No
 * word of the title is touched. */
export function titleRuleMarkOff(parts: readonly string[]): string[] {
  let out = [...parts];
  while (out.length > 1 && /^[|[\]¦!]+$/.test(out[0]!)) out = out.slice(1);
  // …and a mark alone at its end — a rule, or the colon or dash a scan read off
  // the line under it ("Field Apiary Survey :").
  while (out.length > 1 && /^[|[\]¦!:;=_\-–—]+$/.test(out[out.length - 1]!)) out = out.slice(0, -1);
  const first = out[0];
  if (first !== undefined && /^[|¦[]+[\p{L}\d(]/u.test(first) && !(first.startsWith('[') && out.join(' ').includes(']'))) out[0] = first.replace(/^[|¦[]+/, '');
  return out;
}

/** The course number a scan may have misread with a letter shaped like a
 * digit — the number token of "PHYS 1O1", "CS 5O00", "MATH 2l0" — corrected
 * by OCR_DIGIT_LOOKALIKES (O and o for 0, l and I for 1), or undefined. Only
 * a token of two to six characters made of digits and those letters, with at
 * least one of each, and not led by a letter (a code like McMaster's "1MD3"
 * or "4G06" has other letters and is left alone). McMaster also prints real
 * numbers whose only letter is an O or an I ("SFWRENG 3O03", "ENGPHYS 4I03"):
 * those DO get a suggestion, which the student declines — it is a suggestion
 * only, never applied by the reader, and the row is checked against the paper
 * either way (DGS 2026-10-12; round 5, item 31: option (a), keep the rule). */
export function codeLookalikeSuggestion(courseId: string): string | undefined {
  const m = /^(.*\s)([\dOoIl]{2,6})$/.exec(courseId);
  if (!m) return undefined;
  const token = m[2]!;
  if (!/^\d/.test(token) || !/[OoIl]/.test(token)) return undefined;
  return `${m[1]}${token.replace(/[OoIl]/g, (ch) => OCR_DIGIT_LOOKALIKES[ch]!)}`;
}

/** A scan's slip in a course code that the record's own codes show (DGS
 * 2026-12-16, a ruled record whose codes are a subject and five digits):
 *  - a letter added to the subject — a table rule read as "I" or "l" before
 *    it ("IXQA 00004"), or an "O" after it ("XQMO 00003") — where three rows
 *    of the record print the subject without it;
 *  - one letter shaped like a digit in the number ("S" for 5, "B" for 8, "Z"
 *    for 2, "G" for 6: "XQA 0000S"), where three rows of that subject print
 *    numbers of digits only, as long.
 * Each is offered to the student as the row's code suggestion, never applied
 * (DGS 2026-10-12); a row that already has one keeps it. Returns the rows
 * with their suggestions. */
export function subjectSlipSuggestions(courses: readonly ExternalCourseCandidate[]): Map<ExternalCourseCandidate, string> {
  const out = new Map<ExternalCourseCandidate, string>();
  const parts = courses.map((c) => /^([A-Z]{2,7}) ([0-9A-Z]{2,7})$/.exec(c.courseId));
  const subjects = new Map<string, number>();
  const digitNumbers = new Map<string, number>();
  for (const m of parts) {
    if (!m) continue;
    subjects.set(m[1]!, (subjects.get(m[1]!) ?? 0) + 1);
    if (/^\d+$/.test(m[2]!)) digitNumbers.set(`${m[1]!} ${m[2]!.length}`, (digitNumbers.get(`${m[1]!} ${m[2]!.length}`) ?? 0) + 1);
  }
  const DIGIT_SHAPES: Readonly<Record<string, string>> = { S: '5', B: '8', Z: '2', G: '6' };
  courses.forEach((c, i) => {
    const m = parts[i];
    if (!m || c.codeSuggestion !== undefined) return;
    let subject = m[1]!;
    let number = m[2]!;
    if (/^[IL]/.test(subject) && (subjects.get(subject.slice(1)) ?? 0) >= 3) subject = subject.slice(1);
    else if (/O$/.test(subject) && (subjects.get(subject.slice(0, -1)) ?? 0) >= 3) subject = subject.slice(0, -1);
    const shaped = /^(\d*)([SBZG])(\d*)$/.exec(number);
    if (shaped && (digitNumbers.get(`${subject} ${number.length}`) ?? 0) >= 3) number = `${shaped[1]!}${DIGIT_SHAPES[shaped[2]!]!}${shaped[3]!}`;
    if (subject !== m[1] || number !== m[2]) out.set(c, `${subject} ${number}`);
  });
  return out;
}

/** The cells of a header line, and — on an OCR line — each cell with the
 * scan's noise removed (`ocrHeaderCell`). */
function headerCellsOf(flat: string, ocr: boolean): string[] {
  const raw = flat
    .split(/\s{2,}/)
    .map((c) => c.trim().replace(/[.:]+$/, ''))
    .filter((c) => c.length > 0)
    // A header word the PDF letter-spaced into pieces ("Co u rse   Cred it
    // Sco re   GP A", DGS 2026-12-05) is the word: closed up only when no
    // pattern knows the cell as printed and one knows it closed up.
    .map((c) => (/ /.test(c) && !knownWhole(c) && cellKinds(c).every((k) => k === 'flag') && knownWhole(c.replace(/ /g, '')) ? c.replace(/ /g, '') : c));
  return ocr ? raw.map(ocrHeaderCell).filter((c) => c.length > 0) : raw;
}

/** On an OCR line the cells of a header that is ALREADY evidenced as one —
 * at least three of its cells, and 60 % of them, named by a pattern exactly —
 * have their unknown cells repaired (`ocrRepairHeaderCell`). A line with less
 * evidence is left as read: a fuzzy match is never what makes a line a header. */
function ocrRepairedCells(cells: string[]): string[] {
  const exact = cells.reduce((n, c) => n + (knownWhole(c) || cellKinds(c).some((k) => k !== 'flag') ? 1 : 0), 0);
  if (exact < 3 || exact < Math.ceil(cells.length * 0.6)) return cells;
  return cells.map((c) => (knownWhole(c) || cellKinds(c).some((k) => k !== 'flag') ? c : (ocrRepairHeaderCell(c) ?? c)));
}

function readColumnHeader(flat: string, ocr = false): ColumnKind[] | undefined {
  // On a read line, a word of noise — no three letters and no header word
  // ("Te", "=,", "EL" read off a grid's rules, 2026-12-09) — is no part of a
  // column's name, and a cell of nothing else is no column.
  const rawCells = ocr
    ? ocrRepairedCells(headerCellsOf(flat, true))
        .map((c) => c.split(/\s+/).filter((w) => /\p{L}{3}/u.test(w) || knownWhole(w)).join(' '))
        .filter((c) => c !== '')
        .flatMap(ocrRunTogetherHeaderCells)
    : headerCellsOf(flat, false);
  // "CRED." opening a header is the credits (DGS 2026-12-16: a Brazilian
  // record, "CRED.   CH.   …", its credits printed before the code). Only
  // there: a Banner header's "C … CRED GRD" reads as it always has.
  if (rawCells.length > 0 && /^creds?$/i.test(rawCells[0]!)) rawCells[0] = 'Credits';
  if (rawCells.length < 3 || rawCells.length > 14) return undefined;
  if (rawCells.some((c) => /\d{3,}/.test(c))) return undefined; // a row, a date, a code
  // A cell that holds two header words is two cells from here on.
  const cells: string[] = [];
  const kinds: ColumnKind[] = [];
  let known = 0;
  for (const cell of rawCells) {
    const ks = cellKinds(cell);
    if (ks.length === 3) cells.push(...cell.trim().split(/\s+/)); // one word per column
    else if (ks.length === 2) {
      const words = cell.trim().split(/\s+/);
      // The cut cellKinds made: the longest tail that is a header word.
      let cut = words.length - 1;
      for (; cut >= 1; cut--) if (cellKind(words.slice(0, cut).join(' '))?.kind === ks[0] && cellKind(words.slice(cut).join(' '))?.kind === ks[1]) break;
      cells.push(words.slice(0, cut).join(' '), words.slice(cut).join(' '));
    } else cells.push(cell);
    for (const k of ks) {
      kinds.push(k);
      if (k !== 'flag' || knownWhole(cell)) known += 1;
    }
  }
  if (cells.length > 14) return undefined;
  if (known < 3 || known < Math.ceil(cells.length * 0.6)) return undefined;
  // A header printed over the value columns only (DGS 2026-12-17: a UK
  // record's "Results   Level   Credits   ECTS", its code and title columns
  // unheaded): three or more value words and nothing else, a grade and a
  // credits column among them — the code and the title are the row's first
  // two cells. A text layer only: on a scan the cells are not that sure.
  if (!ocr && !kinds.includes('code') && !kinds.includes('title') && kinds.length >= 3 && kinds.length === cells.length &&
      kinds.every((k): boolean => ['grade', 'level', 'credits', 'ects', 'points'].includes(k)) &&
      kinds.includes('grade') && (kinds.includes('credits') || kinds.includes('ects'))) {
    cells.unshift('Code', 'Title');
    kinds.unshift('code', 'title');
  }
  if (!kinds.includes('code') && !kinds.includes('title')) return undefined;
  if (!kinds.some((k) => k === 'credits' || k === 'ects' || k === 'grade' || k === 'mark' || k === 'attempted' || k === 'earned')) return undefined;
  // German "Note" is the grade unless another grade column exists (then it is
  // the English "Note", a remark).
  if (!kinds.includes('grade')) cells.forEach((c, i) => { if (/^note$/i.test(c)) kinds[i] = 'grade'; });
  // "Number   Course   ECTS …": two code-like cells and no title — the second
  // is the title. "Unit of Study   Title …": two title-like cells and no code
  // — the first is the code. A lone "Course" cell is the code AND the title.
  // A "Code" / "Notation" cell AFTER the title is a notation column (UCI).
  const firstTitle = kinds.indexOf('title');
  const firstCode = kinds.indexOf('code');
  if (firstTitle < 0 && kinds.filter((k) => k === 'code').length >= 2) kinds[kinds.indexOf('code', firstCode + 1)] = 'title';
  else if (firstTitle < 0) kinds[firstCode] = 'title';
  else if (firstCode < 0 && kinds.filter((k) => k === 'title').length >= 2) kinds[firstTitle] = 'code';
  const titleAt = kinds.indexOf('title');
  for (let i = titleAt + 1; i < kinds.length; i++) if (kinds[i] === 'code' || kinds[i] === 'title' || kinds[i] === 'serial') kinds[i] = 'flag';
  // A second grade column headed "Classification" (SNU, KAIST: "Major
  // Elective" / "Research") is a course-type cell, not a grade — the UK's
  // degree classification keeps the word in the grade list for a transcript
  // that prints no other grade column (F6, 2026-10-09).
  if (kinds.filter((k) => k === 'grade').length >= 2) cells.forEach((c, i) => { if (kinds[i] === 'grade' && /^classification$/i.test(c)) kinds[i] = 'flag'; });
  // "CH" beside a real credits word (a Brazilian carga horária next to
  // Créditos) is the workload; alone it is the credit hours (F6, 2026-10-09).
  // …and so is "Hours" beside "Cred." (DGS 2026-12-16: a Brazilian
  // record's English translation, "CRED.   HOURS   COURSE …").
  if (kinds.filter((k) => k === 'credits').length >= 2 && cells.some((c, i) => kinds[i] === 'credits' && !/^(?:ch|hours|hrs?)$/i.test(c)))
    cells.forEach((c, i) => { if (kinds[i] === 'credits' && /^(?:ch|hours|hrs?)$/i.test(c)) kinds[i] = 'workload'; });
  // "CH" in a header written in Portuguese or Spanish is the carga horária
  // too (F6 review, 2026-10-09): a histórico that prints only CH and no
  // Créditos column read its 60 and 90 HOURS as the credits. The language of
  // the header's other cells is the evidence — "Código", "Disciplina", "Nota",
  // "Conceito", "Situação", "Período" — HEC's English "Course Code / Course
  // Title / CH / Grade / GPs" keeps CH as the credit hours. The hours are
  // never converted to credits: the credits stay blank for the student.
  if (cells.some((c) => IBERIAN_HEADER_WORD_RE.test(c.replace(/\s*\(.*\)\s*$/, '')))) cells.forEach((c, i) => { if (kinds[i] === 'credits' && /^ch$/i.test(c)) kinds[i] = 'workload'; });
  // No credits column: a "Points" column BEFORE the grade is the credits (New
  // Zealand, UK credit points), and Iranian "Theoretical / Practical" cells
  // are credit hours of each kind.
  if (!kinds.includes('credits') && !kinds.includes('attempted')) {
    const gradeAt = kinds.indexOf('grade');
    const pointsAt = kinds.indexOf('points');
    if (pointsAt >= 0 && (gradeAt < 0 || pointsAt < gradeAt)) kinds[pointsAt] = 'credits';
    cells.forEach((c, i) => {
      if (kinds[i] === 'mark' && /^(?:theoretical|practical|theory\s*credits?|lab\s*credits?)$/i.test(c.replace(/\s*\(.*\)\s*$/, ''))) kinds[i] = 'credits';
    });
  }
  lastHeaderCells = cells;
  return kinds;
}

/** A header printed on TWO lines (F6, 2026-10-09 — Alberta's PeopleSoft SQR
 * record: "Grade   Units   Units   Grade   Class   Class" over "Course
 * Description   Remark   Taken   Passed   Points   Avg   Enrl"): the upper
 * line's words are the top halves of the LAST (or the first) columns of the
 * lower line. The two are joined only when neither is a header on its own and
 * every joined pair is a header word as it stands ("Grade Remark", "Units
 * Taken", "Units Passed", "Grade Points", "Class Avg", "Class Enrl") — one
 * pair that is not, and the lines are left as they were. */
function joinedHeaderKinds(upper: string, lower: string, ocr = false): ColumnKind[] | undefined {
  const up = headerCellsOf(upper, ocr);
  // A figure with a decimal point (invented: "Earned Credits 13.5", "GPA 3.15") is a
  // totals line, never half of a header (DGS 2026-12-05: a repeated header's
  // lower line read with the totals line under it).
  if (up.length < 2 || [...up, lower].some((c) => /\d{3,}|\d[.,]\d/.test(c))) return undefined;
  // …nor is a line with a figure for a cell ("Earned Credits   12", DGS
  // 2026-12-07: a table's last totals line right over the next table's header,
  // where a scan's tables are read one after another).
  if (up.some((c) => /^\d+$/.test(c.trim()))) return undefined;
  if (readColumnHeader(upper, ocr) !== undefined) return undefined; // a header of its own
  const asRead = headerCellsOf(lower, ocr);
  const kinds = joinAt(up, asRead, ocr);
  if (kinds !== undefined || !ocr) return kinds;
  // A scan's lower line may come with two or more of its one-word cells run
  // together, the engine having read their gap as a word space ("Remark Taken
  // Passed Points" — OCR plan step 2.5): split back into words when every word
  // is a header word on its own (or one glyph from one: "Avg BEnrl"), then
  // joined by the same rule.
  const word = (w: string) => (knownWhole(w) ? w : ocrRepairHeaderCell(w));
  const split = asRead.flatMap((c) => {
    const words = c.split(' ').map(word);
    return words.length > 1 && words.every((w) => w !== undefined) ? (words as string[]) : [c];
  });
  return split.length > asRead.length ? joinAt(up, split, ocr) : undefined;
}
/** joinedHeaderKinds' join of an upper line's cells over a lower line's. */
function joinAt(up: string[], low: string[], ocr: boolean): ColumnKind[] | undefined {
  if (up.length > low.length || low.length > 14) return undefined;
  for (const offset of [low.length - up.length, 0]) {
    const paired = (i: number) => i >= offset && i < offset + up.length;
    let joined = low.map((c, i) => (paired(i) ? `${up[i - offset]} ${c}` : c));
    if (!joined.every((c, i) => !paired(i) || knownWhole(c))) {
      // A scan (OCR plan step 2.5): a joined pair one glyph off a header word
      // is repaired ("Units Takcn" → "Units taken") — only when 60 % of the
      // pairs, and at least three, are header words exactly as read.
      if (!ocr) continue;
      const exact = joined.filter((c, i) => paired(i) && knownWhole(c)).length;
      if (exact < 3 || exact < Math.ceil(up.length * 0.6)) continue;
      joined = joined.map((c, i) => (paired(i) && !knownWhole(c) ? (ocrRepairHeaderCell(c) ?? c) : c));
      if (!joined.every((c, i) => !paired(i) || knownWhole(c))) continue;
    }
    const kinds = readColumnHeader(joined.join('   '), ocr);
    if (kinds !== undefined) return kinds;
  }
  return undefined;
}

// "TBA" and "NaN" (F6, 2026-10-09): Minerva prints TBA for credits not yet
// set and NaN for the earned units beside them — empty cells, never a grade.
const PLACEHOLDER_TOKEN_RE = /^(?:[-–—_]+|n\/a|\.{2,}|\*+|tba|nan)$/i; // bare "NA" is Illinois Tech's non-attendance grade, not a blank

/** Institutions whose transcript prints its NAME only as an image, but whose
 * text carries an unmistakable acronym (DGS 2026-09-08: Johns Hopkins prints
 * the name in a logo, and the text says "JHU Degree and Date Conferred").
 *
 * This is the last thing tried, so a transcript that spells its name out
 * always wins — the acronym never overrides a name the parser can read. The
 * pattern is CASE-SENSITIVE: transcripts print these acronyms in capitals, and
 * requiring capitals keeps a lower-case look-alike (a surname, a web address
 * inside a course title) from renaming the whole transcript.
 *
 * The value is the institution's real name, because that is what the student,
 * the DGS and the Grad Admin read, and what the ExternalCourses tab is keyed
 * on. Add a row here when another school turns up with the same problem. */
const NAME_ONLY_IN_IMAGE: readonly (readonly [RegExp, string])[] = [
  [/\bJHU\b/, 'Johns Hopkins University'],
  // UC San Diego prints the logo as an image and abbreviates itself in the
  // text ("---UCSD DEGREES AWARDED---", DGS 2026-09-09).
  [/\bUCSD\b/, 'University of California, San Diego'],
  // Schools whose header prints only the brand (public transcript keys and
  // templates, 2026-09-26); each is a weak guess the student can correct.
  [/\bKU\s?LEUVEN\b/i, 'KU Leuven'],
  [/\bETH\s+Z[uü]rich\b/i, 'ETH Zurich'],
  [/\bEPFL\b/, 'École Polytechnique Fédérale de Lausanne'],
  [/\bTU\s?Delft\b/i, 'Delft University of Technology'],
  [/\bTU\/e\b|\bTU\s?Eindhoven\b/i, 'Eindhoven University of Technology'],
  [/\bTU\s?Wien\b/i, 'TU Wien'],
  [/\bKTH\b/, 'KTH Royal Institute of Technology'],
  [/\bDTU\b/, 'Technical University of Denmark'],
  [/\bNTNU\b/, 'Norwegian University of Science and Technology'],
  [/\bUCL\b/, 'University College London'],
  [/\bLSE\b/, 'London School of Economics and Political Science'],
  [/\bKIT\b/, 'Karlsruhe Institute of Technology'],
  [/\bRWTH\b/, 'RWTH Aachen University'],
  [/\bTUM\b/, 'Technical University of Munich'],
  [/\bKAIST\b/, 'Korea Advanced Institute of Science and Technology'],
  [/\bPOSTECH\b/, 'Pohang University of Science and Technology'],
  // DGIST prints its full name only in its seal and its logo, and its text
  // names it by the acronym alone (DGS 2026-12-07).
  [/\bDGIST\b/, 'Daegu Gyeongbuk Institute of Science and Technology'],
  // Rensselaer prints its name only as the red wordmark, drawn as vector art
  // with no text behind it; the only text naming the school is the registrar's
  // address block — "Troy, New York 12180-3590 / Tel: 518-276-6231" — so the
  // ZIP+4 and the registrar's phone stand in for the name (DGS 2026-09-28,
  // from a sanitized transcript).
  [/\b12180-3590\b|\b518[-.\s]276[-.\s]6231\b/, 'Rensselaer Polytechnic Institute'],
];

/** The institution the lines name by one of `NAME_ONLY_IN_IMAGE`'s acronyms
 * — never by a line that names two of them or more: that line is a list of
 * institutions, such as a key naming the institutes whose credit counts as
 * the record's own (DGS 2026-12-07: a record whose key lists several such
 * institutes, its own among them, read as the first of them on the list). */
function imageNameOf(lines: readonly string[]): string | undefined {
  const lone = (line: string) => NAME_ONLY_IN_IMAGE.filter(([re]) => re.test(line)).length === 1;
  return NAME_ONLY_IN_IMAGE.find(([re]) => lines.some((l) => re.test(l) && lone(l)))?.[1];
}

/** The name a WATERMARK spells out (DGS 2026-09-12). UC San Diego tiles
 * "UNIVERSITY OF CALIFORNIA SAN DIEGO • UNIVERSITY OF CALIFORNIA SAN DIEGO •
 * …" across every page; the text layer breaks the tiles at the margins and at
 * column gaps, and a fragment such as "UNIVERSITY OF CALIFORNIA" is itself a
 * perfectly good-looking name — which is what the parser returned. But a
 * phrase repeated on one line with a separator, on several lines, IS the
 * institution's name in full: read it from the tiles rather than from any
 * fragment. Undefined when no line repeats a university-like phrase. */
function watermarkName(lines: string[]): string | undefined {
  const seen = new Map<string, { count: number; text: string }>();
  for (const line of lines) {
    const parts = line.split(/\s*[•·|]\s*/).map((c) => c.replace(/\s+/g, ' ').trim());
    const counts = new Map<string, string>();
    const perLine = new Map<string, number>();
    for (const c of parts) {
      if (c.length < 8 || c.length > 80 || /\d/.test(c) || !STRONG_NAME_RE.test(c)) continue;
      const key = normalizeUniversity(c);
      if (key === '') continue;
      counts.set(key, c);
      perLine.set(key, (perLine.get(key) ?? 0) + 1);
    }
    for (const [key, n] of perLine) {
      if (n < 2) continue; // repeated on the SAME line — the tiling, not a header
      const e = seen.get(key) ?? { count: 0, text: counts.get(key)! };
      e.count += 1;
      seen.set(key, e);
    }
  }
  const best = [...seen.values()].filter((e) => e.count >= 2).sort((a, b) => b.count - a.count)[0];
  if (best === undefined) return undefined;
  // A school this file already knows by its acronym keeps its canonical
  // spelling (the ExternalCourses tab is keyed on it); otherwise Title Case.
  const known = NAME_ONLY_IN_IMAGE.find(([, name]) => normalizeUniversity(name) === normalizeUniversity(best.text));
  if (known) return known[1];
  return best.text
    .toLowerCase()
    .replace(/(^|[\s-])([a-zà-ÿ])/g, (_, sep: string, ch: string) => sep + ch.toUpperCase())
    .replace(/\b(Of|The|And|At|De|Da|Di|Du|Von|Van|Der|Del|La|Le)\b/g, (w) => w.toLowerCase())
    .replace(/^([a-z])/, (ch) => ch.toUpperCase());
}

/** Resolve a multi-campus system's campus (DGS 2026-09-12): the full campus
 * name when the record says which campus, else the system name plus
 * `campusSystem` so the preview asks. */
function withCampus(
  guess: { university?: string; universityGuessed?: true },
  lines: string[],
): { university?: string; universityGuessed?: true; campusSystem?: string; campus?: string } {
  const r = resolveCampus(guess.university, lines);
  if (r.system === undefined) return guess;
  // An acronym-recovered name stays a guess even once the campus is known.
  if (r.campus !== undefined) return { ...guess, university: r.campus.full, campusSystem: r.system.system, campus: r.campus.name };
  return { ...guess, university: r.system.system, campusSystem: r.system.system };
}

/** The institution that AWARDED the degree, when the "Degrees Awarded" block
 * names one (DGS 2026-09-13). Indiana University's registrar prints "Indiana
 * University Bloomington" in the header of every IU transcript — including
 * an IUPUI student's, whose degree block then says "Indiana University Purdue
 * University Indianapolis". The awarding school is the one the rules key on,
 * so a university-like name inside the block (the longest, digit-free one,
 * within ten lines of the heading) beats the header. A block headed "…by
 * other institutions" (UC San Diego) names somebody else and is skipped. */
function awardingInstitution(lines: string[]): string | undefined {
  for (let i = 0; i < lines.length; i++) {
    const flat = lines[i]!.replace(/\s+/g, ' ').trim();
    if (!DEGREES_AWARDED_HEADING_RE.test(flat) || /other\s+institution/i.test(flat)) continue;
    let best: string | undefined;
    for (let k = 1; k <= 10 && i + k < lines.length; k++) {
      const cand = lines[i + k]!
        .replace(/\s+/g, ' ')
        .replace(/\s+degree\s*$/i, '')
        // "Campus: Indiana University Indianapolis" (IU's degree block, 2026-09-26).
        .replace(/^(?:campus|institution|university|school|awarded\s+by|awarding\s+institution|name\s+of\s+institution)\s*:\s*/i, '')
        .replace(CREDIT_HEADING_TAIL_RE, '')
        .trim();
      // The block ends where the transfer-credit block begins (2026-09-20):
      // "Transferred from: University of Florida" names the other school.
      if (TRANSFER_BANNER_RE.test(cand)) break;
      if (TRANSFER_FROM_RE.test(cand)) continue;
      if (cand.length < 8 || cand.length > 90 || /\d/.test(cand) || !STRONG_NAME_RE.test(cand) || SENTENCE_RE.test(cand) || /^(college|school|department|faculty|institute)\s+of\b/i.test(cand)) continue;
      if (best === undefined || cand.length > best.length) best = cand;
    }
    if (best !== undefined) return best;
  }
  return undefined;
}

/** A "YYYY-MM-DD" date that is a real one — year 1950-2049, month 1-12, day
 * 1-31, as `isoOrEuropeanDate` reads — else undefined. dateOnLine (shared with
 * the Notre Dame reader) builds the string from any digits: "25/06/2022" gave
 * month 25 (University of Delhi, 2026-09-26: the day-first reading is then the
 * one), and a placeholder "00/00/0000" gave "0000-00-00" — year 0, every
 * course after it graduate work (red-team RT-110, 2026-12-10). */
const saneDate = (d: string | undefined): string | undefined => {
  if (d === undefined) return undefined;
  const [y, m, day] = d.split('-').map(Number);
  return y! >= 1950 && y! <= 2049 && m! >= 1 && m! <= 12 && day! >= 1 && day! <= 31 ? d : undefined;
};

/** The date that follows the degree-date label on a line — "Date of
 * Registration: 09.09.2019   Graduation Date: 30.06.2023" gives the second
 * (METU, 2026-09-26) — else the line's first date. On a document that prints
 * its slashed dates day-first (`dayFirst`: one date's first number is above
 * 12), "01/12/2020" is 1 December (red-team RT-090, 2026-12-10: it was read
 * as 12 January, and the Fall 2020 course after it as graduate work). */
function dateAfterLabel(line: string, dayFirst = false): string | undefined {
  const at = DEGREE_DATE_LINE_RE.exec(line)?.index;
  const tail = at === undefined ? line : line.slice(at);
  const dayFirstReading = (text: string) => (dayFirst ? isoOrEuropeanDate(gregorianPart(text), true) : undefined);
  const own = dayFirstReading(tail) ?? saneDate(dateOnLine(tail)) ?? isoOrEuropeanDate(gregorianPart(tail)) ?? yearMonthDate(tail) ?? monthDayDotYear(tail);
  if (own !== undefined) return own;
  // The label's own place holds no date: a date earlier on the line is the
  // degree's only when no other date's label owns it (DGS 2026-12-07: "Date
  // of Admission <date>   Date of Graduation <a date the scan misread>" read
  // the admission as the award, and every course after it as graduate work).
  if (at !== undefined && OTHER_DATE_LABEL_RE.test(line.slice(0, at))) return undefined;
  return dayFirstReading(line) ?? saneDate(dateOnLine(line)) ?? isoOrEuropeanDate(gregorianPart(line));
}

/** A label of a date that is not the degree's, on the line before the
 * degree-date label: a birth, an admission, an entry, an enrolment, a
 * matriculation, a registration, an issue or printing, a start. */
const OTHER_DATE_LABEL_RE = /\b(?:birth|born|d\.?o\.?b\b|admi(?:t|ss)\w*|entry|entered|enrol\w*|matriculat\w*|registration|issued?|printed|start\w*|began|begin\w*)/i;

/** A month by name, its day and its year with a full stop or a comma and no
 * space before the year — "June 3.2031", "June 3,2031", as a scan reads
 * "June 3, 2031" (DGS 2026-12-07). */
function monthDayDotYear(text: string): string | undefined {
  const m = /\b(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\.?\s+(\d{1,2})\s*[.,]\s*((?:19|20)\d{2})\b/i.exec(text);
  if (!m) return undefined;
  const month = MONTHS.indexOf(m[1]!.slice(0, 3).toUpperCase()) + 1;
  const day = Number(m[2]);
  if (month === 0 || day < 1 || day > 31) return undefined;
  return `${m[3]}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/** A date printed year first with the month by name (DGS 2026-12-05: a
 * degrees-awarded block's "Awarded: <year>-<month>", as "Awarded: 2032-Mar";
 * with a day, "2031-Sep-09"). No day printed: the 15th, the 1st in August —
 * the convention closingBachelorsDate keeps, so an August award stays in the
 * summer; only the term matters. */
export function yearMonthDate(text: string): string | undefined {
  const m = /\b((?:19|20)\d{2})-([A-Za-z]{3,9})\.?(?:-(\d{1,2}))?\b/.exec(text);
  if (!m || !/^(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)$/i.test(m[2]!)) return undefined;
  const month = MONTHS.indexOf(m[2]!.slice(0, 3).toUpperCase()) + 1;
  const day = m[3] !== undefined ? Number(m[3]) : month === 8 ? 1 : 15;
  const year = Number(m[1]);
  if (day < 1 || day > 31 || year < 1950 || year > 2049) return undefined;
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/** The Gregorian half of a dual-calendar date: "1401/06/30 (2022/09/21)" →
 * "(2022/09/21)"; a line with no parenthesised date is returned whole. */
const gregorianPart = (text: string): string => /\(\s*(?:19|20)\d{2}[-/.]\d{1,2}[-/.]\d{1,2}\s*\)/.exec(text)?.[0] ?? text.replace(/\b1[34]\d{2}[-/.]\d{1,2}[-/.]\d{1,2}\b/g, ' ');

/** An ISO or day-first numeric date on a line (2026-09-26): "2023-10-27",
 * "27-Jun-19", "30.06.2023", "15/07/2023", "25/06/2022" — day-first when the
 * first number exceeds 12 or the separator is a dot or dash; a month above 12
 * is refused rather than written into the record. */
const ROMANCE_MONTHS: readonly (readonly string[])[] = [
  ['enero', 'janeiro', 'janvier', 'gennaio', 'jan'],
  ['febrero', 'fevereiro', 'février', 'fevrier', 'febbraio', 'feb', 'fev'],
  ['marzo', 'março', 'marco', 'mars', 'mar'],
  ['abril', 'avril', 'aprile', 'abr', 'apr'],
  ['mayo', 'maio', 'mai', 'maggio', 'may'],
  ['junio', 'junho', 'juin', 'giugno', 'jun'],
  ['julio', 'julho', 'juillet', 'luglio', 'jul'],
  ['agosto', 'août', 'aout', 'ago', 'aug'],
  ['septiembre', 'setembro', 'setiembre', 'septembre', 'settembre', 'sep', 'set'],
  ['octubre', 'outubro', 'octobre', 'ottobre', 'oct', 'out'],
  ['noviembre', 'novembro', 'novembre', 'nov'],
  ['diciembre', 'dezembro', 'décembre', 'decembre', 'dicembre', 'dic', 'dez', 'dec'],
];
export function isoOrEuropeanDate(text: string, dayFirst = false): string | undefined {
  const pad = (n: number) => String(n).padStart(2, '0');
  const valid = (y: number, m: number, d: number) => (y >= 1950 && y <= 2049 && m >= 1 && m <= 12 && d >= 1 && d <= 31 ? `${y}-${pad(m)}-${pad(d)}` : undefined);
  const iso = /\b((?:19|20)\d{2})[-/.](\d{1,2})[-/.](\d{1,2})\b/.exec(text);
  if (iso) return valid(Number(iso[1]), Number(iso[2]), Number(iso[3]));
  // "18 de marzo de 2023", "15 de dezembro de 2023", "5 luglio 2024", "12 juin 2023".
  const romance = /\b(\d{1,2})\s+(?:de\s+)?([a-zçéû]{3,10})\s+(?:de\s+)?((?:19|20)\d{2})\b/i.exec(text);
  if (romance) {
    const month = ROMANCE_MONTHS.findIndex((names) => names.some((n) => romance[2]!.toLowerCase().startsWith(n))) + 1;
    if (month > 0) return valid(Number(romance[3]), month, Number(romance[1]));
  }
  const mon = /\b(\d{1,2})[-/. ]([A-Za-z]{3})[a-z]*[-/. ,]+(\d{2,4})\b/.exec(text);
  if (mon) {
    const month = MONTHS.indexOf(mon[2]!.toUpperCase()) + 1;
    const y = mon[3]!.length === 2 ? 2000 + Number(mon[3]) : Number(mon[3]);
    return month === 0 ? undefined : valid(y, month, Number(mon[1]));
  }
  const num = /\b(\d{1,2})([-/.])(\d{1,2})\2((?:19|20)\d{2})\b/.exec(text);
  if (num) {
    const a = Number(num[1]);
    const b = Number(num[3]);
    const y = Number(num[4]);
    if (num[2] === '/' && a <= 12 && b > 12) return valid(y, a, b); // US month-first
    if (num[2] !== '/' || a > 12 || dayFirst) return valid(y, b, a); // day-first
    return undefined; // ambiguous "05/06/2023": dateOnLine's US reading stands
  }
  return undefined;
}

/** A date read through OCR noise (DGS 2026-09-16): "Aprill//09, Z2025/l" is
 * April 9, 2025 — the month by its first three letters, up to four stray
 * characters between the parts, a stray letter glued to the year. Only used
 * where a conferral is already established, so the looseness cannot invent
 * a date elsewhere. */
export function looseDateOnLine(line: string): string | undefined {
  const m = /\b([A-Za-z]{3,10})[^A-Za-z0-9]{0,4}(\d{1,2})[^0-9]{0,4}[A-Za-z]?(\d{4})\b/.exec(line);
  if (!m) return undefined;
  const month = MONTHS.indexOf(m[1]!.slice(0, 3).toUpperCase()) + 1;
  const day = Number(m[2]);
  const year = Number(m[3]);
  if (month === 0 || day < 1 || day > 31 || year < 1950 || year > 2049) return undefined;
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${year}-${pad(month)}-${pad(day)}`;
}

/** The institution and how sure we are of it: a name read from the text is
 * taken as printed; a name recovered from an acronym is only a suggestion, so
 * the preview lets the student correct it (2026-09-08). */
function guessedUniversity(lines: string[]): { university?: string; universityGuessed?: true } {
  // The watermark, when there is one, spells the name in full and beats any
  // fragment of itself (DGS 2026-09-12).
  const tiled = watermarkName(lines);
  if (tiled !== undefined) return { university: expandInstitutionAbbreviations(tiled) };
  // The school that awarded the degree beats the registrar's header (DGS
  // 2026-09-13: an IUPUI transcript is issued by IU Bloomington).
  const awarding = awardingInstitution(lines);
  if (awarding !== undefined) return { university: expandInstitutionAbbreviations(awarding) };
  // A name printed in the text wins — but only a STRONG one. The acronym of a
  // school that hides its name in an image beats a weak "… College" match,
  // because that match is as likely to come from a block naming somebody else
  // (UC San Diego lists "DEGREES AWARDED BY OTHER INSTITUTIONS" — DGS
  // 2026-09-09).
  // A lone small letter before a name in capitals is a scan's stray mark (a
  // crest beside the heading read as "z", DGS 2026-12-16), never the name's:
  // no name the rules list begins so.
  const strong = expandName(guessUniversity(lines, false))?.replace(/^\p{Ll}\s+(?=\p{Lu}{2})/u, '');
  if (strong !== undefined) return { university: strong };
  const acronym = imageNameOf(lines);
  if (acronym !== undefined) return { university: acronym, universityGuessed: true };
  const weak = expandName(guessUniversity(lines, true));
  return weak === undefined ? {} : { university: weak };
}

const expandName = (name: string | undefined): string | undefined => (name === undefined ? undefined : expandInstitutionAbbreviations(name));

/** The institution a transcript names only in its LOGO, from the text
 * reader's lines for the top of its first page (DGS 2026-12-07: "Like many
 * other transcripts, the university name is shown in the left top corner as
 * an image. When a transcript's university name is not found, can you attempt
 * the OCR additionally to infer the university name?"). Read as a text
 * layer's header is — `guessUniversity`'s strong words, cells and filters —
 * then a name a logo stacks over two lines ("EXAMPLE HARBOUR" over
 * "UNIVERSITY", "UNIVERSITY OF" over "EXAMPLE"), then a brand a header prints
 * alone (`NAME_ONLY_IN_IMAGE`); never "… College" alone, which a crest's motto
 * or a division may print. The engine's stray marks at either end of a name
 * (a crest read as letters and a "?") are dropped, and what is left must name
 * more than "University". A name the DGS's rules list — compared as the rules
 * compare names, case, punctuation, accents and spacing ignored — comes back
 * in the rules' own spelling, so a logo read "XIAN" or "XI’AN" finds the same
 * rows. Undefined when the lines name no institution: the student types it. */
export function universityFromLogoLines(lines: readonly string[], known: readonly string[] = []): string | undefined {
  // A token holding anything a name does not (a "?", a digit, a bracket the
  // engine made of a crest's edge) is no part of the name at its ends.
  const stray = (t: string) => /[^\p{L}'’.,&()\-]/u.test(t);
  const accept = (candidate: string[]): string | undefined => {
    const named = expandName(guessUniversity(candidate, false));
    if (named === undefined) return undefined;
    const tokens = named.split(/\s+/);
    while (tokens.length > 1 && stray(tokens[0]!)) tokens.shift();
    while (tokens.length > 1 && stray(tokens[tokens.length - 1]!)) tokens.pop();
    const name = tokens.join(' ');
    return name === '' || (tokens.length === 1 && stray(name)) || LOGO_GENERIC_RE.test(name) ? undefined : name;
  };
  let read = accept([...lines]);
  // A name stacked over two lines: one half alone is only the generic word
  // ("UNIVERSITY", "UNIVERSITY OF"), or the lower half goes on with "of" —
  // and the two halves are set alike, both in capitals or neither (a logo's
  // lettering is one type; the text beside it is another). The cells of the
  // two lines are tried in reading order.
  const cellsOf = (line: string) => line.split(/\s{3,}/).map((c) => c.trim()).filter((c) => c !== '');
  const capitals = (c: string) => /\p{Lu}/u.test(c) && !/\p{Ll}/u.test(c);
  const joinable = (a: string, b: string) =>
    capitals(a) === capitals(b) &&
    (LOGO_GENERIC_RE.test(a) || LOGO_GENERIC_RE.test(b) || /\b(?:of|de|di|der|the|and|&)$/i.test(a) || /^(?:of|de|di|der|and|&)\b/i.test(b));
  for (let i = 0; read === undefined && i + 1 < lines.length; i++) {
    for (const a of cellsOf(lines[i]!)) {
      for (const b of cellsOf(lines[i + 1]!)) {
        if (read === undefined && joinable(a, b)) read = accept([`${a} ${b}`]);
      }
    }
  }
  read ??= imageNameOf(lines);
  if (read === undefined) return undefined;
  // The rules' spelling: compared as the rules compare names, and with the
  // spaces the engine loses or adds around an apostrophe or a hyphen left
  // out too ("XI AN" and "XIAN" are one name to it).
  const key = (n: string) => normalizeUniversity(n).replace(/ /g, '');
  return known.find((k) => key(k) === key(read)) ?? read;
}
/** A logo line that names no institution by itself: the generic word alone. */
const LOGO_GENERIC_RE = /^(?:the\s+)?(?:universit(?:y|e|à|ä|ies)|college|institute|school|campus|polytechnic)(?:\s+of)?[.,]?$/i;

/** Which lines sit inside a transfer-credit block (F5, 2026-10-09), for the
 * university guess: opened by Banner's "TRANSFER CREDIT ACCEPTED BY …",
 * PeopleSoft's "Transfer Credits" / "Transfer Credit from …", a bare
 * "TRANSFER CREDIT:" heading (Evergreen) or the transfer table header; closed
 * by "INSTITUTION CREDIT", the block's own totals, a graduate-record banner,
 * another short all-capitals section heading ending in a colon ("EVERGREEN
 * CREDIT:"), a page break, or a short term header that names no institution.
 * The heading line itself counts as inside. */
/** A row whose code follows its title as three number cells — Rutgers'
 * undergraduate layout (DGS 2026-10-14, read structure-only with
 * scripts/diagnose-transcript.mjs): `TITLE   SS   DDD   CCC   [SECTION]
 * CREDITS   [GRADE]   …` — two digits, three, three (school, subject,
 * course); the section one or two letters or digits; the credits a decimal;
 * the grade, when printed, the cell right after them. The code is Rutgers' own
 * "SS:DDD:CCC", as its official transcript prints it (COLON_SUBJECT_RE). The
 * cells are kept as cells (review of the fix, 2026-10-14: re-scanned as loose
 * tokens, a title ending in "CS" read as grade S); anything after the grade —
 * a flag, a summary box's text merged onto the line — is left unread. A title
 * may hold a colon ("LATIN AMER: AN INTRO"), not END in one (a label), and is
 * never a totals word alone ("TERM TOTALS   07   007   025   3.57"). */
export interface TitleFirstRow {
  code: string;
  title: string;
  credits: string;
  grade?: string;
  /** The section cell, when printed: the record's own rows carry one, the
   * equivalents of another school's transferred courses do not. */
  section?: string;
}
const TITLE_FIRST_GRADE_RE = /^(?:[A-F][+-]?|P|S|U|W|NC|NR|IP|TZ|INC|I|PA|NG|TF|AU)$/;
/** Rutgers' credit-hour prefixes, as its official transcript's legend lists
 * them under "CREDIT HOUR PREFIXES" (DGS 2026-10-16, with a screenshot of
 * it): E credits do not count toward degree, N noncredit course, G
 * undergraduate course taken for graduate credit, PN pass/no credit basis, R
 * repeated course, J degree credit not in the CUM GPA, K not degree credit
 * but in the CUM GPA, M counts toward major. The row prints one between the
 * credits and the grade ("4.0   E   PA": the grade is PA, a pass). Read as the
 * grade, the E — a failing grade at some schools, left for the student to map
 * — refused the record's official copy as "still in progress". */
const CREDIT_PREFIX_RE = /^(?:E|N|G|PN|R|J|K|M)$/;
/** Banner's course-table header on its official transcript ("Subj   Crs
 * Title   Crd   Grd   Pts   R"): a Banner record even where it prints no term
 * totals, so a title wrapped under its row is read whole (2026-12-09). */
const BANNER_TABLE_HEADER_RE = /^\s*subj\s+crs\s+title\s+crd\s+grd\s+pts\b/i;
const TOTALS_TITLE_RE = /^(?:(?:term|semester|quarter|session|cum(?:ulative)?|overall|institution(?:al)?|undergraduate|graduate|grand|career|transfer)\s+)*(?:totals?|subtotals?|cumulative|overall|summary)$/i;
function titleFirstNumericRow(printed: readonly string[]): TitleFirstRow | undefined {
  // A cell of marks alone before the title — no letter, no digit — is not
  // part of the row (DGS 2026-10-16: the official copy of a Rutgers record
  // printed a lone "." before one course's title, ".   TITLE   01   640   448
  // …", and the course was lost; its unofficial copy has no dot there).
  let lead = 0;
  while (lead < printed.length - 1 && /^[^\p{L}\p{N}]+$/u.test(printed[lead]!.trim())) lead += 1;
  const cells = printed.slice(lead);
  if (cells.length < 5) return undefined;
  const [title, school, subject, number, ...rest] = cells as [string, string, string, string, ...string[]];
  if (!/^\d{2}$/.test(school) || !/^\d{3}$/.test(subject) || !/^\d{3}$/.test(number)) return undefined;
  if (!/[A-Za-z]{2}/.test(title) || /:\s*$/.test(title) || TOTALS_TITLE_RE.test(title.trim())) return undefined;
  const CREDITS_CELL_RE = /^\d{1,2}\.\d{1,2}$/;
  const sectioned = rest[0] !== undefined && /^[A-Z0-9]{1,2}$/.test(rest[0]) && CREDITS_CELL_RE.test(rest[1] ?? '');
  const k = sectioned ? 1 : 0;
  const credits = rest[k];
  if (credits === undefined || !CREDITS_CELL_RE.test(credits)) return undefined;
  // A credit-hour prefix before the grade is not the grade — only when a
  // grade follows it; a lone "E" is read as before.
  const prefixed = CREDIT_PREFIX_RE.test(rest[k + 1] ?? '') && TITLE_FIRST_GRADE_RE.test(rest[k + 2] ?? '');
  const grade = rest[prefixed ? k + 2 : k + 1];
  return {
    code: `${school}:${subject}:${number}`,
    title: title.trim(),
    credits,
    ...(grade !== undefined && TITLE_FIRST_GRADE_RE.test(grade) ? { grade } : {}),
    ...(sectioned ? { section: rest[0] } : {}),
  };
}

/** The title-first layout with a lettered code (2026-12-09): the title, then
 * the code in a cell of its own, the units, the grade and the points
 * ("Sample Methods Seminar   ABCD 6000   1.0   B   3.00", invented; the table
 * headed "COURSE TITLE   CRSE NR   UNITS GRADE PNTS"). Read only when every
 * cell after the title is exactly that, so a code-first row ("ABCD 6000
 * Sample Methods   1.0   B") or a line of prose is never one. */
const TITLE_FIRST_LETTER_CODE_RE = /^[A-Z]{2,5} \d{3,5}[A-Z]?$/;
function titleFirstLetterCodeRow(printed: readonly string[]): TitleFirstRow | undefined {
  const cells = printed.map((c) => c.trim()).filter((c) => c !== '');
  if (cells.length < 4 || cells.length > 5) return undefined;
  const [title, code, credits, grade, points] = cells as [string, string, string, string, string | undefined];
  if (!TITLE_FIRST_LETTER_CODE_RE.test(code) || !/^\d{1,2}\.\d{1,2}$/.test(credits) || !TITLE_FIRST_GRADE_RE.test(grade)) return undefined;
  if (points !== undefined && !/^\d{1,3}\.\d{2}$/.test(points)) return undefined;
  if (!/[A-Za-z]{3}/.test(title) || /:\s*$/.test(title) || TOTALS_TITLE_RE.test(title) || /^[A-Z]{2,5}\s+\d/.test(title)) return undefined;
  return { code, title, credits, grade };
}

/** A term header and nothing else ("Fall   2017", "Spring 2018"). */
const BARE_TERM_LINE_RE = /^(?:fall|spring|summer|autumn|winter)(?:\s+(?:semester|session|term|quarter))?\s+(?:19|20)\d{2}$/i;
/** Lines that stand between a transfer heading and the school it names
 * without saying anything — a lone "." or a rule. */
const EMPTY_FILLER_RE = /^[\s.\-_*]*$/;

/** Where a block of ANOTHER school's credit begins on a title-first record
 * (the line naming that school), for both the row reader and the university
 * guess (2026-10-14): a line naming a school, then a bare term header, then a
 * title-first row printed with neither a section nor a grade — the shape the
 * record gives the equivalents of another school's courses. Known by that
 * shape, whatever the heading above says; never by a heading alone (review
 * of the fix: on other layouts such a block could swallow the record). */
function namedTransferStarts(lines: readonly string[]): Set<number> {
  const flat = lines.map((l) => l.replace(/\s{2,}/g, ' ').trim());
  const cells = lines.map((l) => l.replace(/\s{2,}/g, '  ').trim().split(/\s{2,}/));
  const out = new Set<number>();
  const nextFilled = (i: number): number => {
    let j = i + 1;
    while (j < flat.length && EMPTY_FILLER_RE.test(flat[j]!)) j += 1;
    return j;
  };
  for (let i = 0; i < flat.length; i++) {
    const line = flat[i]!;
    if (!NAMES_SOURCE_SCHOOL_RE.test(line) || /\d/.test(line)) continue;
    const t = nextFilled(i);
    const r = nextFilled(t);
    const row = r < flat.length ? titleFirstNumericRow(cells[r]!) : undefined;
    const byShape = t < flat.length && BARE_TERM_LINE_RE.test(flat[t]!) && row !== undefined && row.section === undefined && row.grade === undefined;
    if (byShape) out.add(i);
  }
  return out;
}
/** A title-first record whose own rows print a section — at least three such
 * rows (2026-10-15). On it a row printed with neither section nor grade is
 * another school's equivalent wherever it stands (DGS 2026-10-15: "Those
 * courses without grades are the transferred courses"), whether or not the
 * block naming that school was found: the DGS's transcript was refused as
 * "still in progress" in the browser for its transferred rows, by a cause
 * the structure-only diagnosis could not show. */
function sectionedTitleFirstRecord(lines: readonly string[]): boolean {
  let sectioned = 0;
  for (const line of lines) {
    if (titleFirstNumericRow(line.replace(/\s{2,}/g, '  ').trim().split(/\s{2,}/))?.section !== undefined) sectioned += 1;
    if (sectioned >= 3) return true;
  }
  return false;
}
/** A named block's term header that is the record's own: words left besides
 * the season and the year, none of them naming a university ("Fall   2019
 * SCHOOL OF ARTS AND SCIENCES"). */
function termLineNamesOwnDivision(line: string): boolean {
  const beyond = line.replace(/\b(?:fall|spring|summer|autumn|winter)\b|\b(?:19|20)\d{2}\b|\b(?:semester|session|term|quarter)\b/gi, ' ').replace(/[\s:,-]+/g, ' ').trim();
  return /[A-Za-z]{3}/.test(beyond) && !/universit/i.test(beyond);
}

/** A name an institution goes by — the university guess's strong words
 * (guessUniversity), shared with transferSourceLines (2026-10-15). */
/** A line of a course's values alone — credits, a score or grade, grade
 * points — under or over its title. */
const VALUES_ONLY_LINE_RE = /^\s*\d{1,2}(?:\.\d{1,2})?(?:\s{2,}(?:\d{1,3}(?:\.\d{1,2})?|[A-D][+-]?|P))+\s*$/;
const INSTITUTION_NAME_RE =
  /universit|\binst(?:itute)?\.?\s+of\s+(?:tech|information\s+technology|science|engineering)|\binstitut\w*\s+(?:of\s+)?(?:science|technology|teknologi)|polytechnic|politecnico|polytechnique|politécnic|technical\s+university|technische\s+universität|école|hochschule|academy\s+of\s+higher\s+education|vidyapeeth|vishwavidyalaya|viswavidyalaya|universidad|università|universität|universiteit|universitas|대학교|[\u4e00-\u9fff]{2,}大学(?![\u4e00-\u9fff])/i;
/** The line under a term header that names another school and the term's
 * dates in parentheses (DGS 2026-12-07): "(EXU, 2029/07/02~2029/08/09)" — the
 * school an acronym in capitals (case counts: "(Main, …)" names no school) or
 * a name with an institution's word in it, the dates year first or day first,
 * joined by "~" or a dash. */
const AWAY_DATES = String.raw`\s*,\s*(?:\d{4}[./-]\d{1,2}[./-]\d{1,2}|\d{1,2}[./-]\d{1,2}[./-]\d{4})\s*[~–-]\s*(?:\d{4}[./-]\d{1,2}[./-]\d{1,2}|\d{1,2}[./-]\d{1,2}[./-]\d{4})\s*\)\s*$`;
const AWAY_ACRONYM_LINE_RE = new RegExp(String.raw`^\s*\(\s*[A-Z][A-Z&.-]{1,11}` + AWAY_DATES);
const AWAY_NAMED_LINE_RE = new RegExp(String.raw`^\s*\(\s*[^(),]{0,60}\b(?:universit\w*|college|institute|polytechnic|school)\b[^(),]{0,60}` + AWAY_DATES, 'i');
const awayTermLine = (line: string): boolean => AWAY_ACRONYM_LINE_RE.test(line) || AWAY_NAMED_LINE_RE.test(line);
/** A term's totals line, the end of a term at another school's rows. */
const AWAY_TERM_END_RE = /^\s*(?:(?:attempted|earned|total|cumulative)\s+(?:credits?|hours|units)|grade\s+point\s+average|(?:term\s+)?gpa)\b/i;
/** A heading of another school's credit, or of credit by examination. */
const TRANSFER_HEADING_RE = /^\s*(?:transfer|advanced\s+placement|examination|exam|test)\b/i;
/** On a record whose own rows print a section (sectionedTitleFirstRecord),
 * the lines naming the school a block of transferred rows came from, found
 * without the block's own shape (2026-10-15 — review of the fix: where
 * namedTransferStarts missed the block, the reader skipped its rows but the
 * university guess still named that school, and the preview locks a name
 * read from the transcript): a line with a cell that names a school (in the
 * words the guess itself knows) and is not itself a course row, when one of
 * the next three lines that carry a number — bare terms passed over — is an
 * equivalent's row (neither section nor grade) or a coded elective without a
 * grade, before any row of the record's own or a transfer heading. Such a
 * line is never the transcript's university; at worst the box is left for
 * the student (re-review of the fix: a name sharing its line with the term,
 * "Universidad de …", a header line between). */
function transferSourceLines(lines: readonly string[]): Set<number> {
  const out = new Set<number>();
  if (!sectionedTitleFirstRecord(lines)) return out;
  const spacedOf = (l: string): string => l.replace(/\s{2,}/g, '  ').trim();
  const namesSchool = (cell: string): boolean => NAMES_SOURCE_SCHOOL_RE.test(cell) || (INSTITUTION_NAME_RE.test(cell) && !/\b(?:school|college|faculty|department)\s+of\b/i.test(cell));
  for (let i = 0; i < lines.length; i++) {
    const cells = spacedOf(lines[i]!).split(/\s{2,}/);
    if (titleFirstNumericRow(cells) || !cells.some(namesSchool)) continue;
    let counted = 0;
    for (let j = i + 1; j < lines.length && j <= i + 8 && counted < 3; j++) {
      const next = spacedOf(lines[j]!);
      const row = titleFirstNumericRow(next.split(/\s{2,}/));
      if ((row !== undefined && row.section === undefined && row.grade === undefined) || codedTransferRow(next, true)) {
        out.add(i);
        break;
      }
      if (row !== undefined) break; // a row of the record's own
      // A transfer heading below the name: the name is not that block's
      // source — the issuer printed above it (re-review of the fix).
      if (TRANSFER_HEADING_RE.test(next) || TRANSFER_BANNER_RE.test(next) || TRANSFER_TABLE_RE.test(next) || TRANSFER_PEOPLESOFT_RE.test(next)) break;
      // Blank lines, bare terms and lines without a number (a column
      // header, the school's city) are passed over, not counted.
      if (EMPTY_FILLER_RE.test(next) || !/\d/.test(next) || BARE_TERM_LINE_RE.test(next.replace(/\s+/g, ' '))) continue;
      counted += 1;
    }
  }
  return out;
}

function transferScope(lines: readonly string[]): boolean[] {
  const SECTION_HEADING_LINE_RE = /^[A-Z][A-Z &/'-]{2,40}:\s*$/;
  const TERM_LINE_RE = /^(?:fall|spring|summer|autumn|winter|term|semester)\b[^\n]{0,30}\b(?:19|20)\d{2}\b[^\n]{0,20}$/i;
  let inside = false;
  // A block naming the school its credit came from (2026-10-14,
  // namedTransferStarts): it holds that school's own bare terms, rows and any
  // further school's name, and ends as the reader's 'named' block does.
  let named = false;
  const starts = namedTransferStarts(lines);
  const sources = transferSourceLines(lines);
  return lines.map((raw, i) => {
    const line = raw.replace(/\s{2,}/g, ' ').trim();
    if (starts.has(i)) {
      named = true;
      return (inside = true);
    }
    if (sources.has(i)) return true;
    if (named) {
      // Only what the block holds stays in it — bare terms, filler, a school's
      // name, the equivalents' rows and coded electives; anything else (the
      // record's own term or rows, the issuer's name printed below) ends it
      // (re-review of the fix, 2026-10-14).
      const spaced = raw.replace(/\s{2,}/g, '  ').trim();
      const row = titleFirstNumericRow(spaced.split(/\s{2,}/));
      const holds =
        line !== '' &&
        (BARE_TERM_LINE_RE.test(line) ||
          EMPTY_FILLER_RE.test(line) ||
          (row !== undefined && row.section === undefined && row.grade === undefined) ||
          CODED_TRANSFER_ROW_RE.test(spaced) ||
          (NAMES_SOURCE_SCHOOL_RE.test(line) && !/\d/.test(line)));
      if (holds) return true;
      named = false;
      inside = false;
    }
    if (TRANSFER_BANNER_RE.test(line) || TRANSFER_TABLE_RE.test(line) || TRANSFER_PEOPLESOFT_RE.test(line)) return (inside = true);
    if (!inside) return false;
    if (line === '' || INSTITUTION_CREDIT_RE.test(line) || TRANSFER_END_RE.test(line) || TRANSFER_TOTALS_RE.test(line)) return (inside = false);
    if (SECTION_HEADING_LINE_RE.test(line) && !/transfer/i.test(line)) return (inside = false);
    if (TERM_LINE_RE.test(line) && !namesTransferSource(line)) return (inside = false);
    return true;
  });
}

/** Guess the institution from the first page's header lines: the earliest
 * digit-free line that names a university-like body. */
/** The end of a code-less course row: a credit value, then a grade (a letter,
 * P/NP, or a mark), and perhaps one more cell (its term) — no line naming an
 * institution ends so (DGS 2026-12-05). */
const CODELESS_ROW_TAIL_RE = /\S\s{2,}\d{1,2}(?:[.,]\d{1,2})?\s{2,}(?:[A-F][+-]?|P|NP|\d{2,3})(?:\s{2,}\S+)?\s*$/;
/** A course row's cells around a title (red-team RT-089): a code before it —
 * a subject then a number ("ABCD   6100"), or both in one cell — and a credit
 * value after it, then a grade or a figure (Banner's "1.000   A   4.00"). A
 * title cell in such a row is never the university. */
const COURSE_SUBJECT_CELL_RE = /^[A-Z]{2,10}$/;
const COURSE_NUMBER_CELL_RE = /^\d{3,5}[A-Z]?$/;
const COURSE_CODE_CELL_RE = /^[A-Z]{2,10}[ -]?\d{3,5}[A-Z]?$/;
const CREDIT_CELL_RE = /^\d{1,2}(?:[.,]\d{1,3})?$/;
const GRADE_OR_FIGURE_CELL_RE = /^(?:[A-F][+-]?|[PSUW]|NP|IP|\d{1,3}(?:[.,]\d{1,2})?)$/;
function courseRowTitleCell(parts: string[], k: number): boolean {
  const codeBefore = (k >= 2 && COURSE_SUBJECT_CELL_RE.test(parts[k - 2]!) && COURSE_NUMBER_CELL_RE.test(parts[k - 1]!)) || (k >= 1 && COURSE_CODE_CELL_RE.test(parts[k - 1]!));
  return CREDIT_CELL_RE.test(parts[k + 1] ?? '') && (codeBefore || GRADE_OR_FIGURE_CELL_RE.test(parts[k + 2] ?? ''));
}
/** A field of the student's record that holds the word: "University ID:",
 * "University Email", "University No." — and any cell ending in a colon, a
 * label waiting for its value (RT-089). */
const UNIVERSITY_FIELD_CELL_RE = /:\s*$|^universit(?:y|é|à|ät)\s+(?:id|e-?mail|no\.?|number|roll(?:\s+no\.?)?|registration(?:\s+no\.?)?)\b/i;
/** A label of the student's EARLIER education (RT-089): the school after it is
 * not the one issuing the record — "Prior Institution:", "Admitted from:",
 * "Previous Degree: …". Label shapes only, so the record's own "Degrees
 * Awarded" block (read by `awardingInstitution`) is untouched. */
const PRIOR_SCHOOL_LABEL = String.raw`(?:(?:prior|previous|former)\s+(?:institutions?|schools?|colleges?|universit(?:y|ies)|degrees?|education)|admitted\s+from|high\s+school|secondary\s+school)`;
const PRIOR_SCHOOL_LABEL_CELL_RE = new RegExp(`^${PRIOR_SCHOOL_LABEL}\\s*:?\\s*$`, 'i');
const PRIOR_SCHOOL_LABEL_LEAD_RE = new RegExp(`^${PRIOR_SCHOOL_LABEL}\\s*:`, 'i');
function guessUniversity(lines: string[], weak: boolean): string | undefined {
  // Strong words name an institution; "college" alone is weak (it also names a
  // division — "College of Science" — or a Banner field, "College : …").
  // "Inst." is how Georgia Tech's transcript abbreviates it (DGS 2026-09-08).
  const STRONG_RE = INSTITUTION_NAME_RE;
  const WEAK_RE = /college/i;
  const DIVISION_RE = /^(college|school|department|faculty|institute)\s+of\b|\bcollege of\b|^(program|college|major|degree)\s*:/i;
  /** Candidate name cells: each line split at column gaps (a merged two-column
   * line yields the institution's own cell), cleaned, and filtered. */
  // "UNIVERSITY" on its own names nobody. UC San Diego's transcript tiles
  // "UNIVERSITY OF CALIFORNIA, SAN DIEGO •" across the page as a watermark,
  // and the text layer breaks it into fragments — one of which was read as the
  // institution (DGS 2026-09-09).
  const GENERIC_ONLY_RE = /^(the\s+)?(universit(y|e|à|ä|ies)|college|institute|school|campus)(\s+of)?[.,]?$/i;
  // A program name that happens to contain the word ("BACHELOR OF UNIVERSITY",
  // the ANU sample's award list, 2026-09-26) is not the institution.
  const DEGREE_PHRASE_RE = /^(?:bachelor|master|doctor)s?(?:'s)?\s+(?:of|in)\b|^(?:graduate|postgraduate)\s+(?:diploma|certificate)\b/i;
  // The same watermark, unbroken: a university phrase REPEATS on the line
  // ("UNIVERSITY OF CALIFORNIA … UNIVERSITY OF CALIFORNIA"). Two different
  // "University" phrases are a real name — "BINGHAMTON UNIVERSITY, STATE
  // UNIVERSITY OF NEW YORK" (DGS 2026-09-20; the word alone used to refuse it).
  const REPEATED_RE = /\b(universit\w*(?:\s+\w+){1,3})\b[\s\S]*\b\1\b/i;
  const clean = (c: string) =>
    c
      .replace(/\s{2,}/g, ' ')
      .replace(/\s*::\s*[A-Z][A-Za-z .]*?\s*-?\s*\d{3}\s?\d{3}\s*$/, '')
      .replace(/[\s,]+-\s*\d{3}\s?\d{3}\s*$/, '')
      // "The Evergreen State College - Olympia, Washington 98505": a US
      // address after a dash is not part of the name (F5, 2026-10-09).
      .replace(/\s+[-–—]\s+[A-Za-z .']{3,30},\s+[A-Za-z .]{2,30}\s+\d{5}(?:-\d{4})?\s*$/, '')
      .trim();
  // Never the university (F5, 2026-10-09): a transcript-delivery vendor named
  // on a cover or authentication page; Minerva's "From: Dawson College - 24
  // credits" (the source of an exemption); an affiliated or constituent
  // college line ("Affiliated College: Huron University College"); the label
  // of an academic year ("Année Universitaire :", "Año Académico").
  const VENDOR_RE = /\bparchment\b|\bcredentials?\s+solutions?\b|\bnational\s+student\s+clearinghouse\b|\bescrip-?safe\b|\bglobalsign\b|\bmy\s*equals\b|\bdigitary\b/i;
  const FROM_LINE_RE = /^\s*from\s*:/i;
  // …and a marks memo's "Name of the College : …" field (2026-12-09): the
  // affiliated college, never the university that issues the memo.
  const AFFILIATED_RE = /^\s*(?:affiliat\w*|constituent|federated|partner)\s+(?:college|university|institution|school)s?\s*:|^\s*name\s+of\s+(?:the\s+)?(?:college|institution|school)\s*:/i;
  const ACADEMIC_YEAR_LABEL_RE = /\bann[ée]e\s+universitaire\b|\ba[ñn]o\s+(?:universitario|acad[ée]mico|lectivo)\b|\bano\s+(?:letivo|acad[êe]mico)\b|\banno\s+accademico\b|\bacademic\s+year\s*:/i;
  // "Universities" names no one institution (DGS 2026-12-07: a key's
  // sentence about courses at universities abroad, read as the university).
  const PLURAL_ONLY_RE = /\buniversities\b/i;
  const plausible = (c: string) =>
    c.length >= 4 &&
    c.length <= 80 &&
    !(PLURAL_ONLY_RE.test(c) && !/\buniversity\b/i.test(c)) &&
    !/\d{3,}/.test(c) &&
    !DIVISION_RE.test(c) &&
    !SENTENCE_RE.test(c) &&
    !GENERIC_ONLY_RE.test(c) &&
    !DEGREE_PHRASE_RE.test(c) &&
    !REPEATED_RE.test(c) &&
    !TRANSFER_FROM_RE.test(c) &&
    !VENDOR_RE.test(c) &&
    !FROM_LINE_RE.test(c) &&
    !AFFILIATED_RE.test(c) &&
    !ACADEMIC_YEAR_LABEL_RE.test(c);
  /** Candidate name cells: the whole line first when it is a short,
   * digit-free name spaced out across the page ("UNIVERSITY   OF   SOUTHERN
   * CALIFORNIA", 2026-09-05), then each cell at a column gap (a merged
   * two-column line yields the institution's own cell). */
  const cells = (line: string): string[] => {
    const whole = clean(line);
    const parts = line.split(/\s{3,}/).map(clean);
    const wholeFirst = parts.length > 1 && parts.every((c) => /^[A-Za-z.,'&-]+$/.test(c)) && whole.split(' ').length <= 8 ? [whole] : [];
    return [...wholeFirst, ...parts].filter(plausible);
  };
  const stripRecordWords = (cell: string): string => {
    // NEVER change what this reads for a school the ExternalCourses tab lists
    // (DGS 2026-10-07): the tab's university names were read by this import
    // from official transcripts and are never altered, so a future transcript
    // must read the same name — Georgia Tech's is "GEORGIA INSTITUTE OF
    // TECHNOLOGY OFFICIAL DOCUMENT INFORMATION", header words and all.
    // Header lines often append record words ("TSINGHUA UNIVERSITY STUDENT
    // RECORD", "Northeastern University, Office of the Registrar"); strip them
    // so the guess is the institution's name alone.
    const stripped = cell
      // "ANNA UNIVERSITY :: CHENNAI 600 025", "… TIRUCHIRAPPALLI - 620 015" (2026-09-26).
      .replace(/\s*::\s*[A-Z][A-Za-z .]*?\s*-?\s*\d{3}\s?\d{3}\s*$/, '')
      .replace(/[\s,]+-\s*\d{3}\s?\d{3}\s*$/, '')
      // "Official Academic Transcript from Binghamton University" — an
      // eScrip-Safe cover's heading (F5, 2026-10-09): the record words before
      // the name may include "academic" / "electronic".
      // …and a level word before "transcript" (DGS 2026-12-05: "OFFICIAL
      // UNDERGRADUATE TRANSCRIPT OF <name> UNIVERSITY" read as "UNDERGRADUATE
      // TRANSCRIPT OF …"); no school the ExternalCourses tab lists is printed so.
      .replace(/^(unofficial|official)?\s*(?:electronic\s+)?(?:(?:undergraduate|graduate|postgraduate)\s+)?(?:academic\s+)?transcript\s*(of|from)?\s*/i, '')
      // A bare leading "UNOFFICIAL" ("UNOFFICIAL University at Buffalo
      // Transcript", DGS 2026-09-14).
      .replace(/^(unofficial|official)\s+/i, '')
      // The end of a sentence that names the school ("… completed at the
      // University of Example.", invented; 2026-12-09): the name alone — only the
      // sentence's words up to its "the", so a name read by OCR in lower case
      // ("lllinois …") stays exactly as the scan shows it.
      .replace(/^(?:[a-z][\w'’-]*\s+)+the\s+(?=[A-Z])/, '')
      .replace(/^the\s+(?=[A-Z])/, '')
      // "Undergraduate School of Example University" — the school of the
      // university that issues the record (DGS 2026-12-05): the university's
      // name alone, so its graduate school's record reads the same name. Only
      // before a name with no comma ("Graduate School of Business, Stanford
      // University" is left as it was); no school the ExternalCourses tab
      // lists is printed so.
      .replace(/^(?:the\s+)?(?:undergraduate|graduate|postgraduate)\s+school\s+of\s+(?=[^,]*\buniversit)/i, '')
      .replace(/^(the\s+)?office of the (university\s+)?registrar[,\s-]*/i, '')
      .replace(/[,\s—–-]*(the\s+)?office of the (university\s+)?registrar\s*$/i, '')
      // "… GRADE TRANSCRIPTS": the word says what the transcript lists (only
      // right before it, so no other name changes; 2026-12-31).
      .replace(/[\s—–-]*(unofficial|official)?\s*(student|academic)?\s*(?:grades?\s+(?=transcripts?\b))?(records?|transcripts?|copy)\s*$/i, '')
      .replace(/[\s—–-]*(course\s+numbering|grade\s+scale|grading\s+(system|scale)|transcript\s+(guide|key|legend))\s*$/i, '')
      // (a scan's "~~" before a name too, 2026-12-09)
      .replace(/^[\s?•·*|,.~-]+|[\s?•·*|,.~-]+$/g, '')
      .trim();
    return stripped; // empty when the cell was only record words ("Office of the University Registrar")
  };
  // Header first (the first 30 lines), then the rest of the document: Banner
  // official transcripts name the institution only on the legend page
  // (2026-09-05), so the header may hold nothing but divisions and programs.
  // A transfer-credit block names OTHER schools (F5, 2026-10-09 — Evergreen's
  // "TRANSFER CREDIT:" rows read "University of Washington" as the
  // university): its lines are skipped, from the heading to the next section
  // heading, "INSTITUTION CREDIT", a totals line or a term header that names
  // no institution (a transfer term inside Banner's block does name one).
  const inTransfer = transferScope(lines);
  const passes: [string[], RegExp][] = weak
    ? [[lines.slice(0, 30), WEAK_RE]]
    : [
        [lines.slice(0, 30), STRONG_RE],
        [lines, STRONG_RE],
      ];
  for (const [scope, re] of passes) {
    for (const [i, line] of scope.entries()) {
      if (inTransfer[i]) continue;
      // A course row of the title-first layout ("UNIVERSITY PHYSICS   01   750
      // 203   4.0") is never the university (review of the fix, 2026-10-14).
      if (titleFirstNumericRow(line.replace(/\s{2,}/g, '  ').trim().split(/\s{2,}/)) || titleFirstLetterCodeRow(line.replace(/\s{2,}/g, '  ').trim().split(/\s{2,}/))) continue;
      // …nor a code-less course row, its credits and grade after its title
      // ("University Example Laboratory   1.0   A   18-19(2)", DGS 2026-12-05).
      if (CODELESS_ROW_TAIL_RE.test(line)) continue;
      // …nor a course title printed on the line next to its values
      // (an invented "University Lantern Studies II" under "2   76   2.3", DGS 2026-12-05).
      if (VALUES_ONLY_LINE_RE.test(scope[i - 1] ?? '') || VALUES_ONLY_LINE_RE.test(scope[i + 1] ?? '')) continue;
      // …nor a title cell of a code-first course row, a field label, or a
      // school named after a label of the student's earlier education
      // (red-team RT-089: "University Teaching Practicum" was locked in as
      // the university and the logo never read).
      const parts = line.split(/\s{3,}/).map(clean);
      for (const cell of cells(line)) {
        if (!re.test(cell)) continue;
        const k = parts.indexOf(cell);
        if (k >= 0 && (courseRowTitleCell(parts, k) || parts.slice(0, k).some((c) => PRIOR_SCHOOL_LABEL_CELL_RE.test(c) || PRIOR_SCHOOL_LABEL_LEAD_RE.test(c)))) continue;
        // ("EXAMPLE HARBOR UNIVERSITY CREDIT:" ends in a colon and is no field:
        // it heads the institution's own credit, 2026-12-23.)
        const named = OWN_CREDIT_HEADING_RE.test(cell) ? cell.replace(CREDIT_HEADING_TAIL_RE, '') : cell;
        if (UNIVERSITY_FIELD_CELL_RE.test(named) || PRIOR_SCHOOL_LABEL_LEAD_RE.test(named)) continue;
        const name = stripRecordWords(named);
        // Stripping the record words can leave a generic remainder
        // ("University Registrar" → "University"), which names nobody.
        if (name !== '' && !GENERIC_ONLY_RE.test(name) && (re.test(name) || WEAK_RE.test(name))) return name;
      }
    }
  }
  return undefined;
}

/** The lines that are the INSTITUTION's own heading, where a country calendar
 * (TH02, DGS 2026-10-09) may find the institution's country — review fix
 * 2026-10-10: any header cell used to count, so a student's "Nationality
 * Thailand" or "Address   …   Bangkok, Thailand" on a Korean transcript moved
 * every numbered semester onto Thailand's calendar. The heading is the first
 * line of the first 15 that names an institution (a cell with "University",
 * "Institute", "Polytechnic" or "College" in it) and carries no field, and the
 * two lines right under it while they carry no field either — "CHULALONGKORN
 * UNIVERSITY" / "OFFICE OF THE REGISTRAR   Bangkok, Thailand". A line carries a
 * field when a cell is a label ("Name:", "Date of Birth:", "Address:") or its
 * first cell names a person's field without a colon (`PERSON_FIELD_RE`:
 * "Nationality   Thailand"); the heading ends there. Lines above the
 * institution's name (a mailing block printed first) are never its heading.
 * Nothing else is evidence: a country printed only elsewhere, or a heading the
 * test cannot find, leaves the calendar-order rule of 2026-09-26 in force. */
const PERSON_FIELD_RE =
  /^(?:nationality|citizenship|citizen\s+of|(?:mailing|home|permanent|present|current|postal|correspondence|contact)?\s*address|place\s+of\s+birth|birth\s*place|born\b|country(?:\s+of\s+(?:birth|citizenship|origin|residence))?|domicile|residence|home\s+country|native\s+country|passport|name|student|sex|gender|date\s+of\s+birth|dob)\b/i;
// Spanish and Portuguese names too since 2026-12-10 ("Universidad",
// "Universidade", "Instituto", "Politécnico" — red-team RT-091: a Mexican
// heading's country decides its Otoño and Primavera).
const INSTITUTION_WORD_RE = /\buniversit|\buniversidad|\binstitute\b|\binstitut[oa]\b|\bpolytechnic\b|\bpolit[ée]cnic[oa]\b|\bcollege\b/i;

/** A page's student block may print a term word or a date in a field of its
 * own — "Admit Term: Fall 2019", "Date Issued: 02/14/2024", "Name: Summer R.
 * Sample", "Issued on 15 January 2024" — and a page may repeat it at its top,
 * inside a term that runs over the page break. Such a line is no term header
 * (red-team RT-099, 2026-12-11: read as one, it re-dated the rest of the
 * term's rows, in locked cells). The label decides, not a word elsewhere on
 * the line; "Term: Fall 2024" stays a term line, and so does "Term Name:". */
const FIELD_LABEL_RE =
  /\b(?:issued?|issue\s+date|printed|print\s+date|date\s+of\s+(?:birth|issue|printing)|birth\s*(?:date|day)?|dob|admit(?:ted)?|admission|entry|entered|matriculat\w*|graduation|conferr\w*|conferral|awarded|catalog(?:ue)?|last\s+(?:term|semester)\s+attended|record\s+of|name|generated|produced|requested|run\s+date|report\s+date)\b/i;
/** What a label that begins with the term's own word must name to be another
 * field's ("Term of Entry", "Semester of Graduation"). */
const FIELD_OWNER_RE = /\b(?:admit(?:ted)?|admission|entry|entered|matriculat\w*|graduation|conferr\w*|catalog(?:ue)?|birth|attended|issued?|printed)\b/i;
const ISSUED_ON_RE = /^(?:date\s+)?(?:issued|printed|generated|produced|prepared)\s+(?:on|at)\b/i;
const PAGE_CELL_RE = /^page\s+\d+(?:\s+of\s+\d+)?$/i;
/** A document's title ("Academic Session 2023-2024 Transcript", "Academic
 * Year 2021-2022 Catalog"). */
const DOCUMENT_TITLE_CELL_RE = /\b(?:transcript|catalog(?:ue)?|bulletin)\s*$/i;
const TERM_UNIT_RE = /\b(?:session|term|semester|quarter|trimester|year)\b/i;
/** The words that let a line be read as a term header at all (readTermLine's
 * own first test). */
function passesTermGate(line: string): boolean {
  const l = line.replace(SEASON_ABBREVIATION_RE, (_m, lead: string, short: string, rest: string) => `${lead}${SEASON_ABBREVIATIONS[short.toLowerCase()]}${rest}`);
  return TERM_WORD_RE.test(l) || WISE_RE.test(l) || SOSE_RE.test(l) || YEAR_PART_RE.test(l) || SLASH_ORDINAL_RE.test(l) || /\bsession\s*:/i.test(l);
}
/** The line without its labelled fields (above), its page number ("Page 2 of
 * 2" — a term header may share a line with one), a document's title and an
 * institution's name ("Spring Valley University": an institution word, no
 * figure, no "session" or "semester"); undefined when what is left could not
 * be a term header. A line with none of these cells is returned unchanged. */
function withoutFieldCells(line: string): string | undefined {
  const cells = line.split(/\s{2,}/).map((c) => c.trim()).filter((c) => c !== '');
  const kept = cells.filter((cell) => {
    const label = /^([^:]{1,40}):/.exec(cell)?.[1];
    if (label !== undefined && FIELD_LABEL_RE.test(label) && (!/^\s*(?:term|semester|session|quarter|period)\b/i.test(label) || FIELD_OWNER_RE.test(label))) return false;
    if (ISSUED_ON_RE.test(cell) || PAGE_CELL_RE.test(cell) || DOCUMENT_TITLE_CELL_RE.test(cell)) return false;
    return !(INSTITUTION_WORD_RE.test(cell) && !/\d/.test(cell) && !TERM_UNIT_RE.test(cell));
  });
  if (kept.length === cells.length) return line;
  const rest = kept.join('   ');
  return passesTermGate(rest) ? rest : undefined;
}
function institutionHeading(lines: readonly string[]): string[] {
  const cellsOf = (line: string) => line.split(/\s{2,}/).map((c) => c.trim()).filter((c) => c.length > 0);
  const carriesField = (line: string): boolean => {
    const cells = cellsOf(line);
    return cells.some((c) => /^[^:]{1,40}:(?:\s|$)/.test(c)) || (cells.length > 0 && PERSON_FIELD_RE.test(cells[0]!));
  };
  const head = lines.slice(0, 15);
  const at = head.findIndex((l) => !carriesField(l) && cellsOf(l).some((c) => INSTITUTION_WORD_RE.test(c)));
  if (at < 0) return [];
  const heading = [head[at]!];
  for (const l of head.slice(at + 1, at + 3)) {
    if (carriesField(l)) break;
    heading.push(l);
  }
  return heading;
}

// -------------------------------------------------------------------
// TH02 — academic calendars set at COUNTRY level (DGS 2026-10-09,
// transcript accuracy program, Batch C: "a small country-level
// academic-calendar table in code beside readTermLine (Thailand first),
// each entry with its source, used only when the transcript prints no
// month range itself"). A transcript that numbers its semesters within a
// printed year ("First Semester 2022") without their months is placed by
// its country's calendar when the document names the country; without one
// the calendar-order rule below stands (2026-09-26). An entry needs a
// source a future DGS can open, and the country as the document prints it
// — a city or an institution's name is not evidence (a question for the
// DGS before China, whose single-year "2001 Academic Year" SJTU's template
// prints with no country, can be added). The year a semester is numbered
// in is the ACADEMIC year, which opens in the first semester.
// -------------------------------------------------------------------
interface CountryCalendar {
  country: string;
  /** A cell of the institution's heading that names the country: "Bangkok,
   * Thailand", "Bangkok 10330, Thailand", "THAILAND" — never a course title
   * ("History of Thailand" has no comma before the name), and never a
   * person's field (`institutionHeading`). */
  evidence: RegExp;
  /** Each numbered semester: its season, and the years after the academic
   * year it was numbered in. */
  semesters: Partial<Record<1 | 2 | 3, { season: Season; yearOffset: 0 | 1 }>>;
  source: string;
  /** Years the country's documents print in an era of their own, and how
   * far it runs ahead of the Common Era (`inCommonEra`). */
  era?: { name: string; offset: number; source: string };
}
const COUNTRY_CALENDARS: readonly CountryCalendar[] = [
  {
    country: 'Thailand',
    evidence: /^(?:[\p{L}][\p{L}\d .'-]*,\s*(?:\d{5}\s+)?|\d{5}\s+)?(?:kingdom\s+of\s+)?thailand\.?$/iu,
    // First Semester August–December → the fall of the academic year;
    // Second Semester January–May → the spring of the next calendar year;
    // the Summer Session June–July → its summer.
    semesters: { 1: { season: 'fall', yearOffset: 0 }, 2: { season: 'spring', yearOffset: 1 }, 3: { season: 'summer', yearOffset: 1 } },
    source:
      'Chulalongkorn University, Faculty of Science, academic calendar (https://www.sis.sc.chula.ac.th/?p=32, read 2026-10-09): "First Semester: August – December; Second Semester: January – May; Summer Session (Optional): June – July"; the Office of the Registrar dates academic year 2568 (2025) from a first semester opening 4 August 2025 and a second opening 5 January 2026 (Start_EndDates_E-Sem2568.pdf, reg.chula.ac.th).',
    // The Buddhist Era (DGS 2026-11-03, question 6 (c)): "2565" is 2022.
    era: {
      name: 'Buddhist Era',
      offset: 543,
      source: 'The same registrar page: academic year 2568 is 2025 (2568 − 543), its first semester opening 4 August 2025. Thailand counts its years from 1 January since 1941, so the offset is the same all year.',
    },
  },
];

/** The country of `COUNTRY_CALENDARS` the institution's own heading names
 * (`institutionHeading`), if any. */
function headingCountry(lines: readonly string[]): CountryCalendar | undefined {
  const cells = institutionHeading(lines).flatMap((l) => l.split(/\s{2,}/).map((c) => c.trim()));
  return COUNTRY_CALENDARS.find((c) => cells.some((cell) => c.evidence.test(cell)));
}

/** A year printed in the country's own era, read as the Common Era (DGS
 * 2026-11-03, question 6 (c): "Buddhist-era years ('2565' = 2022) … Convert
 * them?" — "Yes"). Only on a document whose institution's heading names a
 * country with an era (`headingCountry`, the evidence TH02's calendar takes),
 * since the same number is a different year elsewhere (Sri Lanka's and
 * Myanmar's Buddhist calendars run 544 years ahead), and only where the
 * number is printed AS a year — a course number, a title or a name is never
 * touched:
 *  - beside a term word: "First Semester 2565", "Summer Session 2565",
 *    "Semester 1/2565", "Academic Year: 2565-2566", "2565 Academic Year";
 *  - Thailand's own term notation, a semester and its year: "1/2565";
 *  - in a date: "30 June 2567", "June 30, 2567", "30/06/2567", "2567-06-30".
 * Converted years are written back into the line, so everything after this
 * reads them as any other year; the lines keep their number and order (the
 * OCR confidences and a row's `sourceLines` still line up). */
/** A record whose rows print the course's enrollment code after its grade,
 * then attempted, completed and GPA units and the grade points — the header
 * "Course   Grade EnrlCd   Points" over "Att Comp GPA … Unit Unit Unit"
 * (DGS 2026-12-17, a quarter-system master's record): "ABC 233 -GRAPH MINING
 * A-   22222   3.0   3.0   3.0 11.10" (invented). A long title wraps around the values:
 * the code and the title's start on one line, the grade, code and figures on
 * the next, the title's end on the line after. Each row is written back as
 * one line — code, title (without the hyphen that separates it from the
 * code), the COMPLETED units and the grade — so the enrollment code is never
 * read as a course number and a course whose units were not completed (a
 * pass printed "2.0   0.0") counts what the record says it earned. The
 * lines keep their number (the joined row on the code's line, the others
 * emptied), so confidences and `sourceLines` still line up. */
const ENRL_HEADER_RE = /\bGrade\s*Enrl\s*Cd\b/i;
const ENRL_VALUES_RE = /^([A-Z][A-Z+-]{0,2})\s+\d{4,6}\s+(\d{1,2}\.\d)\s+(\d{1,2}\.\d)\s+(\d{1,2}\.\d)\s*\d{1,3}\.\d{2}$/;
const ENRL_CODE_RE = /^([A-Z][A-Z&]{1,7}(?: [A-Z&]{1,7})?\s+\d{1,3}[A-Z]{0,3})\s*-\s*(.+)$/;
function enrollmentCodeRows(lines: string[]): string[] {
  if (!lines.some((l) => ENRL_HEADER_RE.test(l))) return lines;
  const out = [...lines];
  const flat = (l: string | undefined): string => (l ?? '').replace(/\s+/g, ' ').trim();
  const title = (t: string): string => t.replace(/\s+'\s+(?=[A-Z]\b)/g, "'").replace(/\s+/g, ' ').trim();
  const row = (code: string, t: string, v: RegExpExecArray): string => `${code}   ${title(t)}   ${v[3]}   ${v[1]}`;
  // The title's end on the line after the values: words only, never a term,
  // a totals line or the next row.
  const titleEnd = (l: string): boolean =>
    /^[A-Z][A-Z0-9&'.,/() -]*$/.test(l) && /[A-Z]{2}/.test(l) && !ENRL_CODE_RE.test(l) && !/^(?:quarter|cumulative|fall|winter|spring|summer|course|unit|att)\b/i.test(l);
  for (let i = 0; i < out.length; i++) {
    const here = flat(out[i]);
    const code = ENRL_CODE_RE.exec(here);
    if (!code) continue;
    // One line: the values at the end of the code's line.
    const tail = /^(.*?)\s+([A-Z][A-Z+-]{0,2}\s+\d{4,6}\s+\d{1,2}\.\d\s+\d{1,2}\.\d\s+\d{1,2}\.\d\s*\d{1,3}\.\d{2})$/.exec(code[2]!);
    const v1 = tail ? ENRL_VALUES_RE.exec(tail[2]!) : null;
    if (tail && v1) {
      out[i] = row(code[1]!, tail[1]!, v1);
      continue;
    }
    // Wrapped: the values alone on the next line, the title's end after them.
    const v2 = ENRL_VALUES_RE.exec(flat(out[i + 1]));
    if (!v2) continue;
    const end = flat(out[i + 2]);
    const more = end !== '' && titleEnd(end);
    out[i] = row(code[1]!, more ? `${code[2]} ${end}` : code[2]!, v2);
    out[i + 1] = '';
    if (more) out[i + 2] = '';
  }
  return out;
}

function inCommonEra(lines: string[]): string[] {
  const era = headingCountry(lines)?.era;
  if (era === undefined) return lines;
  const ce = (year: string): string => String(Number(year) - era.offset);
  /** An era year, with the second year of an academic-year range when one is
   * printed ("2565-2566", "2565/66" — a two-digit year stands for the era
   * year of the same century: "66" is 2566, so 2023). */
  const span = (first: string, sep?: string, second?: string): string =>
    sep === undefined || second === undefined ? ce(first) : `${ce(first)}${sep}${second.length === 4 ? ce(second) : ce(first.slice(0, 2) + second).slice(2)}`;
  return lines.map((line) =>
    line
      // After a term word: "First Semester 2565", "Summer Session 2565",
      // "Semester 1/2565", "Academic Year: 2565-2566".
      .replace(
        /\b(semester|session|term|trimester|academic\s+year)(\s*[:#-]?\s*(?:[1-3]\s*\/\s*)?)(25\d{2})(?:(\s*[-–/]\s*)(25\d{2}|\d{2}))?\b(?!\s*[-–/.]\s*\d)/gi,
        (_m, word: string, gap: string, first: string, sep?: string, second?: string) => word + gap + span(first, sep, second),
      )
      // Before one, on a line that is nothing else: "2565 Academic Year",
      // "2565 First Semester" (a course number before its title is never
      // alone on its line).
      .replace(
        /^(\s*)(25\d{2})(?:(\s*[-–/]\s*)(25\d{2}|\d{2}))?(\s+(?:academic\s+year|(?:first|second|1st|2nd)\s+semester|semester\s*[1-3]?|summer(?:\s+session)?)\s*)$/i,
        (_m, lead: string, first: string, sep: string | undefined, second: string | undefined, words: string) => lead + span(first, sep, second) + words,
      )
      // Thailand's own notation, a semester and its year: "1/2565".
      .replace(/(^|\s)([1-3])\s*\/\s*(25\d{2})(?=\s|$)/g, (_m, lead: string, n: string, y: string) => `${lead}${n}/${ce(y)}`)
      // Dates: "30 June 2567", "June 30, 2567", "30/06/2567", "2567-06-30".
      .replace(/\b((?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+(?:\d{1,2}(?:st|nd|rd|th)?,?\s+)?)(25\d{2})\b/gi, (_m, head: string, y: string) => head + ce(y))
      .replace(/\b(\d{1,2})([/.-])(\d{1,2})\2(25\d{2})\b/g, (_m, d: string, sep: string, mo: string, y: string) => `${d}${sep}${mo}${sep}${ce(y)}`)
      .replace(/\b(25\d{2})([/.-])(\d{1,2})\2(\d{1,2})\b/g, (_m, y: string, sep: string, mo: string, d: string) => `${ce(y)}${sep}${mo}${sep}${d}`),
  );
}

/** OCR lines below this confidence get their rows flagged in the preview.
 * Since OCR step 11 (2026-10-09) a line's confidence is its least confident
 * WORD's (src/transcript/ocr-lines.ts OCR_LINE_CONFIDENCE). The floor was
 * re-measured then on the bench (DECISIONS 2026-10-09): on degraded scans of
 * 32 public and generator documents the flag's precision sits at the share of
 * rows that are wrong whatever the floor (72–75 % from 70 to 88), so the data
 * hold no better number than 80 — which catches 60 % of the wrong rows while
 * flagging 60 % of all rows; the engine's own line figure caught 21 % at the
 * same floor. The engine is confidently wrong on digits ("3.0" read as "30"
 * at 93): a cell-level check, not a floor, is the route to those (plan 2.5). */
const OCR_CONFIDENCE_FLOOR = 80;

/** A line led by a Cyrillic course code: two to six Cyrillic letters, a
 * number, then a space — "ОК 10   …" on the Ukrainian supplement (reader-2). */
const CYRILLIC_CODE_LINE = /^\s*\p{Script=Cyrillic}{2,6}[\s.\-]?\d{1,4}\p{L}?\s/mu;

/** How the lines were made, beyond their confidences. */
export interface ExternalParseOptions {
  /** The lines are a SCANNER's own embedded text (Batch C answer (6), DGS
   * 2026-10-09), read OCR-grade at SCANNER_LAYER_CONFIDENCE: every row flagged
   * and the scan-only repairs on — but the junk-code guard off (review fix
   * 2026-10-10). The guard was measured on our engine's word boxes, where a
   * low confidence means the engine read the line poorly; a scanner's layer
   * carries no confidence at all (0 means "vouched for by nobody"), and on it
   * the guard dropped real rows silently — "Dir Res", "Art", "ee 501", every
   * row of a transcript whose course numbers are decimals ("4190.669"). The
   * DGS's answer asked for those rows editable and flagged, not dropped. */
  scannerLayer?: boolean;
  /** A scan's geometry, one entry per line (`lineGeometry`, DGS 2026-12-09):
   * where each line's runs sit across its page. Only the memo reader uses it
   * — to place a line that holds one course of its two columns. */
  geometry?: readonly (LineGeometry | undefined)[];
}

export function parseExternalTranscript(lines: string[], confidences?: number[], options: ExternalParseOptions = {}): ExternalParseResult {
  if (confidences) ({ lines, confidences } = examCopies(lines, confidences));
  const lineOf = new Map<ExternalCourseCandidate, number>();
  const asPrinted = readLines(lines, confidences, options, lineOf);
  // A figure with a raised sign ("87.5*", "87°") is no figure to the reader below. A record
  // that has one is read once more without its signs, for the rows that lost it (raised-signs.ts).
  const unsigned = lines.map(withoutSigns);
  if (unsigned.every((u) => u.signed.length === 0)) return asPrinted;
  const secondLineOf = new Map<ExternalCourseCandidate, number>();
  const second = readLines(unsigned.map((u) => u.line), confidences, options, secondLineOf);
  const rows: RowsRead = { courses: asPrinted.courses, lineOf };
  const signed = new Map(unsigned.flatMap((u, i) => (u.signed.length > 0 ? [[i, u.signed] as const] : [])));
  const courses = withSignedFigures(rows, { courses: second.courses, lineOf: secondLineOf }, lines, signed, asPrinted.copyRowsDropped !== undefined);
  const read = asPrinted.courses.length === 0 && second.courses.length > 0 ? second : asPrinted;
  if (courses.length === read.courses.length || !read.printedTotals) return { ...read, courses };
  // The totals point at rows by number; with a row added they are matched by their term.
  return { ...read, courses, printedTotals: read.printedTotals.map(({ rows: _, ...total }) => total) };
}

/** One reading of the lines. `lineOf` is given the line each row was read from. */
function readLines(lines: string[], confidences: number[] | undefined, options: ExternalParseOptions, lineOf: Map<ExternalCourseCandidate, number>): ExternalParseResult {
  const allText = lines.join('\n');
  if (allText.replace(/\s+/g, '').length < 200) {
    return { hasTextLayer: false, looksLikeNotreDame: false, courses: [] };
  }
  const looksLikeNotreDame = looksLikeNotreDameTranscript(allText);
  // The lines came from the OCR path (each with the engine's confidence):
  // the scan-only repairs of OCR plan step 2.5 apply — never to a text layer.
  const ocrLines = confidences !== undefined;

  // A year printed in the country's own era is read as the Common Era from
  // here on (DGS 2026-11-03, question 6 (c); `inCommonEra`).
  lines = inCommonEra(lines);
  // A letter grade printed with a full-width minus or plus ("A－", DGS
  // 2026-12-05) is the grade.
  lines = lines.map((l) => (/[－＋]/.test(l) ? l.replace(/\b([A-D])－/g, '$1-').replace(/\b([A-D])＋/g, '$1+') : l));
  // A row printing its enrollment code after the grade, wrapped or not, as
  // one line of code, title, completed units and grade (`enrollmentCodeRows`).
  lines = enrollmentCodeRows(lines);

  const courses: ExternalCourseCandidate[] = [];
  const legend = readLegend(lines);
  // A record printing each course's grade on two scales, a 10-point grade
  // and a 4-point grade, in columns after the credits — its header "Credits
  // 10-Point grade 4-Point grade", or its averages "(Ten-point-scale)" and
  // "(Four-point-scale)", a scan reading "Ten" as "Tem" (DGS 2026-12-16, a
  // Vietnamese bachelor's record): its rows end in those three cells
  // (`dualScaleScan`).
  const dualScaleRecord =
    lines.some((l) => /\b(?:10|ten|tem)[-\s]?point\b/i.test(l)) && lines.some((l) => /\b(?:4|four)[-\s]?point\b/i.test(l));
  // A document with one unambiguously day-first date ("15/02/2023") prints
  // every slashed date day-first (Politecnico di Milano's "12/07/2023" is 12
  // July, not 7 December — 2026-09-26).
  const dayFirstDocument = lines.some((l) => /\b(?:1[3-9]|2\d|3[01])\/\d{1,2}\/(?:19|20)\d{2}\b/.test(l));
  let currentYear: number | undefined;
  let currentSeason: Season | undefined;
  // Course numbers: 2–5 digits, an optional dotted part (Johns Hopkins
  // "601.226"), up to three trailing letters (Buffalo "106LEC", Western
  // "3331A"); or an all-digit id ("30240233").
  // A capital may lead the number — Columbia's "W4111", Drexel's "I699"
  // (DGS 2026-09-20).
  // Widened 2026-09-26 (public keys): six digits (NTHU "542100"), a one- or
  // two-digit dotted part (UC Berkeley Extension "X479.2"), a campus digit after
  // the letter suffix (Toronto "108H1").
  const NUMBER_RE = /^([A-Z]?\d{2,6}(?:\.\d{1,3})?[A-Za-z]{0,3}\d?)\b(.*)$/;
  // Subjects run 2–10 letters: "CS", "COMPSCI", "STATISTC", "ENGLWRIT" (UMass
  // prints 7- and 8-letter subjects, DGS bug report 2026-09-06 — the earlier
  // cap of 6 dropped every such course).
  // The second branch is Johns Hopkins' dotted code, "EN.601.433" — division,
  // department, course (DGS 2026-09-08). Both dots are REQUIRED, so loosening
  // the ordinary separator to a full stop (which would turn "VOL.12" and
  // "MAY.2025" into course codes) is not needed.
  // More shapes from the DGS's 48-transcript set (2026-09-20), each kept as
  // printed: NYU "CSCI-GA.1170" and Indiana "CSCI-P 556" (subject, dash, one
  // or two letters, then dot or space); Wisconsin "COMP SCI 787" and BU "CAS
  // CS 505" (two-word subject); Columbia "COMS W4111" (a capital on the
  // number); CMU "15-513" (digits, dash, digits).
  // More shapes from the public-transcript research (2026-09-26), each gated
  // by the row needing a credit value or a grade after it as before:
  // Toronto "CSC108H1" (a campus digit after the suffix); NTHU "CS 542100"
  // (six digits); UCI "IN4MATX 209" (a digit inside the subject); Berkeley
  // Extension "COMPSCI X479.2" and "EL ENG X404" (a lettered number, dotted
  // section, two-word subject); BITS WILP "SS ZG519" (two letters glued to
  // the number); IISc "E0 251" (letter-digit subject); MIT "6.5840", "6.S898",
  // "6.THG" (department number, dot, subject — a title must follow, so a
  // totals value "12.000" never becomes a course); U Tokyo "4860-1005"; ETH
  // "252-0027-00L"; KU Leuven "H02A5A"; IIIT Hyderabad "CS1.301"; VTU / SRM
  // "18CS51", "18CSC301T" (a scheme year before the letters); UNAM's
  // zero-padded "0001" (any four-digit number outside the year range — a
  // 2000–2049 key is refused as a year, a known limit).
  // F3 (transcript accuracy program, 2026-10-09): a three-token subject with
  // a one-letter middle, "ENG M 612" / "MATH E 101" (the middle letter must
  // be printed as a capital — "Use a 2019 edition" is prose); and Workday's
  // dash after the number, "CS 101 - Title", dropped from the tail so the
  // title's own words and numbers are read as on any other row.
  // Item 14 (DGS 2026-10-11, in order of their effect on the degree check):
  // Seoul National University's "4190.669" and "M1522.001000" (four digits,
  // a dot, three; a letter, four digits, a dot, six — each needing a title,
  // DIGIT_LED_CODE_RE), and McMaster's digit-letter-digit numbers, "COMPSCI
  // 1MD3", "ENGINEER 1P13", "SFWRENG 4G06A/B" (a digit, one or two letters,
  // one or two digits, an optional letter and "/B").
  const LEAD_CODE_RE =
    /^([A-Z]{2,10} \d[A-Z]{1,2}\d{1,2}[A-Z]?(?:\/[A-Z])?|[A-Z]\d{4}\.\d{6}|\d{4}\.\d{3}|(?:[A-Z]{2,10}|[A-Z]{2,4}\d[A-Z]{2,6})[- ]?\d{2,6}(?:\.\d{1,3})?[A-Z]{0,3}\d?|[A-Z]{2,10}-[A-Z]{1,2}[. ]\d{2,5}[A-Z]{0,3}|[A-Z]{2,10} [A-Z]{1,4} \d{2,5}[A-Z]{0,3}|[A-Z]{2,10}(?: [A-Z]{2,4})? [A-Z]{1,2}\d{2,5}(?:\.\d{1,2})?[A-Z]?|[A-Z]\d \d{3,4}|\d{2}-\d{3}|[A-Z]{2,4}\.\d{2,5}\.\d{1,3}[A-Z]{0,3}|[A-Z]{2}\d\.\d{3}|\d{1,2}\.(?:\d{3,4}|[A-Z]{1,3}\d{0,3})[A-Z]?|\d{4}-\d{4}|\d{3}-\d{4}-\d{2}[A-Z]?|[A-Z]\d[A-Z0-9]{3}[A-Z]|\d{2}[A-Z]{2,6}\d{2,4}[A-Z]{0,2}|\d{5,10}|\d{4}|[A-Z]{2,10} \d[A-Z]{0,2}(?=$))\b[.:]?\s*(?:[-–—]\s+)?(.*)$/;
  /** Codes that are digits with a dot or dash, or a four-digit key: taken only
   * when a wordy title follows, so a totals line ("12.000   3.000") or a bare
   * year never starts a row. */
  const DIGIT_LED_CODE_RE = /^(?:\d{1,2}\.|\d{4}$|\d{4}\.\d{3}$|[A-Z]\d{4}\.\d{6}$|\d{4}-\d{4}|\d{3}-\d{4}-\d{2}|[A-Z]\d[A-Z0-9]{3}[A-Z])/;
  // Codes are matched case-insensitively (2026-09-04 — some registrars print
  // "cs 5321"), so common words that would then look like codes are refused:
  // term headers and summary lines such as "Fall 2023  GPA 3.85" — and,
  // since the registrar keys that travel as a transcript's back page were
  // read (2026-09-26), the function words, document-structure words and
  // address words that precede a number in prose ("Since 1998, a scheme…",
  // "Clause 11.", "Suite 200", "Rs. 5000/-"). "OR" (operations research),
  // "ED" (education), "ART" and "LAW" are real subjects and stay allowed, and
  // so are "IN" (TUM's Informatik, UCI's "IN4MATX"), "ON" and "FOR"
  // (forestry) — those are refused only when printed in lowercase or
  // capitalised, the way prose prints them (`proseSubject`).
  // "QTR" (DGS 2026-12-06) opens a quarter's totals line ("QTR   <n>   <n>
  // GPA: …"), never a course.
  const CODE_STOPWORDS_RE =
    /^(JANUARY|FEBRUARY|MARCH|APRIL|MAY|JUNE|JULY|AUGUST|SEPTEMBER|OCTOBER|NOVEMBER|DECEMBER|JAN|FEB|MAR|APR|JUN|JUL|AUG|SEP|SEPT|OCT|NOV|DEC|FALL|SPRING|SUMMER|WINTER|AUTUMN|TERM|SEM|SEMESTER|SESSION|QUARTER|YEAR|PAGE|TOTAL|TOTALS|SUBTOTAL|AVERAGE|GPA|CGPA|SGPA|CUM|ROOM|NO|NUM|NUMBER|CODE|TITLE|OVERALL|REGENTS|CUMULATIVE|INSTITUTION|TRANSFER|EARNED|ATTEMPTED|PASSED|CREDIT|CREDITS|HOUR|HOURS|UNIT|UNITS|POINT|POINTS|GRADE|GRADES|COURSE|SECTION|CHAPTER|LEVEL|CLASS|STUDENT|RECORD|GRADUATE|UNDERGRADUATE|ACADEMIC|DEGREE|PROGRAM|PLAN|COLLEGE|SCHOOL|CAMPUS|CATALOG|MAJOR|MINOR|DATE|PRINTED|ISSUED|STANDING|STATUS|VERSION|SINCE|AT|FROM|THAN|THE|AND|OF|TO|BY|WITH|INTO|UPON|PRE|POST|CLAUSE|ARTICLE|RULE|ITEM|STEP|NOTE|TABLE|FIGURE|FIG|ANNEX|APPENDIX|PART|OPEN|GRAND|AVANT|DEPUIS|BEFORE|AFTER|UNTIL|OVER|UNDER|ABOUT|PER|EACH|EVERY|ONLY|SEE|LINE|ROW|REV|PHONE|TEL|FAX|BOX|SUITE|ZIP|MUST|SHALL|ALSO|ABOVE|BELOW|WITHIN|WITHOUT|THROUGH|BETWEEN|DURING|WHEN|WHERE|WHICH|THAT|THIS|THESE|THOSE|THERE|THEIR|THEY|THEN|BOTH|SUCH|SAME|MORE|MOST|LESS|LEAST|LAST|NEXT|FIRST|SECOND|THIRD|FOURTH|FINAL|MAXIMUM|MINIMUM|APPROXIMATELY|AROUND|NEARLY|JUST|EVEN|STILL|YET|NOW|ALWAYS|NEVER|OFTEN|USUALLY|OUT|OFF|OWN|NOT|NON|YES|VIA|ETC|VS|WWW|HTTP|HTTPS|EMAIL|STREET|AVENUE|ROAD|FLOOR|CALL|VISIT|CONTACT|FEE|FEES|COST|USD|EUR|INR|RS|RUPEES|DOLLARS|AMOUNT|PRICE|COPY|COPIES|STUDENTS|CANDIDATES|EXAMPLE|SUPPOSE|UPPOSE|ROM|SECTIONS|PAGES|LINES|ITEMS|FORM|FORMS|QTR)$/;
  // "ID" was refused as a code until 2026-09-08 (it reads as "identifier"),
  // which dropped every Georgia Tech industrial-design course. It is a real
  // subject, so only the shape that is genuinely an identifier is refused: a
  // record number with no course title after it. A student id is long enough
  // that the code pattern (2-5 digits) does not match it anyway.
  const BARE_IDENTIFIER_RE = /^ID$/;
  /** Function words a subject cell can only be in prose when not set in
   * capitals: "in 2009", "For Y22", "on 24" (2026-09-26). */
  const PROSE_SUBJECT_RE = /^(?:in|on|for|as|or|an|if|is|it|no|so|up|we|he|do|be|my|us|at|to|by|of|the|and|than|since|from|with)$/i;
  const proseSubject = (original: string): boolean => PROSE_SUBJECT_RE.test(original) && original !== original.toUpperCase();
  const looksLikeIdentifierLine = (subject: string, tokens: string[]): boolean =>
    BARE_IDENTIFIER_RE.test(subject) && !tokens.some((tk) => /[A-Za-z]{3}/.test(tk));
  // A subject cell: "CS", "COMPSCI", "STATISTC", or a two-part code with a
  // space ("E E", "A A" at the University of Washington, 2026-09-05 — since
  // 2026-09-20 joinSpacedSubject turns those into "EE", "AA" first, so the
  // second alternative is now the multi-letter case such as "MATH SCI").
  const SUBJECT_RE = /^[A-Za-z]{2,10}$|^[A-Za-z]{1,4} [A-Za-z]{1,4}$|^[A-Za-z]{2,4}\d[A-Za-z]{2,6}$|^[A-Za-z]\d$/;
  // Subject cells with a column artefact (DGS 2026-09-20): RIT prints "CSCI-"
  // (the dash belongs to the code, "CSCI-603", split at the column); Clemson
  // prints a cross-listing, "CPSC (ECE)"; Rutgers' subject is numeric with
  // colons, "16:198:" (its code is "16:198:507", no space).
  const SUBJECT_TRAILING_DASH_RE = /-$/;
  const CROSS_LISTED_SUBJECT_RE = /\s*\([A-Za-z]{2,10}\)$/;
  const COLON_SUBJECT_RE = /^\d{1,2}:\d{3}:$/;
  /** Course subjects are printed in capitals (DGS, 2026-09-06). A short
   * subject may still be lowercase ("cs 5321", 2026-09-04), but a word of
   * seven letters or more counts as a subject only when it IS all capitals —
   * "Chapter 3" and "Building 12" are prose, "COMPSCI 501" is a course. */
  const subjectCase = (original: string): boolean => {
    const letters = original.replace(/[^A-Za-z]/g, '');
    return letters.length <= 6 || letters === letters.toUpperCase();
  };

  /** Scan the tokens after the course code: leading wordy tokens form the
   * title, then credits, a letter/coded grade — or (2026-09-04) a NUMERIC
   * grade (85, 9.5 — common outside the US), kept as rawGrade for the student
   * to map. A later unambiguous letter grade replaces a numeric guess. When
   * the title comes AFTER the numbers ("CSCI-549   B   4.0   Title", USC,
   * 2026-09-05) the wordy tail becomes the title. */
  const leadLetterCounts = new Map<string, number>();
  /** Whether a lone capital letter right after the code is a flag column's
   * (red-team RT-291): the header in force names one there, or the letter
   * heads three rows or more. */
  const flagLetterHere = (letter: string): boolean => {
    const codeAt = columnKinds?.indexOf('code') ?? -1;
    return (codeAt >= 0 && columnKinds![codeAt + 1] === 'flag') || (leadLetterCounts.get(letter) ?? 0) >= 3;
  };
  const scanTokens = (rawTokens: string[], into: RowScan): void => {
    const tokens = joinGradePhrases(rawTokens);
    let titleDone = into.titleParts.length > 0 && (into.credits !== undefined || into.grade !== undefined || into.rawGrade !== undefined);
    const tail: string[] = [];
    let sawEcho = false;
    // Where this scan read the credits: a unit word right after them goes with them.
    let creditsAt = -2;
    /** A grade after the credits from `from` on, past numbers (an earned echo,
     * the points): one the app maps, or an unmapped result it keeps raw (W, I,
     * AU … — red-team RT-094). */
    const gradeFrom = (from: number): boolean => {
      const after = tokens.slice(from).find((t) => !/^-?\d{1,3}(?:[.,]\d{1,3})?$/.test(t));
      return after !== undefined && (mapGrade(after, legend) !== undefined || UNMAPPED_RESULT_RE.test(after));
    };
    /** A word of the title next: letters, one of them small, no grade, no season. */
    const titleWordNext = (next: string | undefined): boolean =>
      next !== undefined && /^[\p{L}]{2,}/u.test(next) && /\p{Ll}/u.test(next) && mapGrade(next, legend) === undefined && !/^(?:spring|summer|fall|autumn|winter)$/i.test(next);
    for (let k = 0; k < tokens.length; k++) {
      const token = tokens[k]!;
      const nextToken = tokens[k + 1];
      if (/^[*#@]$/.test(token) && (titleDone || into.titleParts.length > 0)) continue; // a repeat / exclusion mark beside a value or a title ("&" stays a title connector)
      // A credit unit printed right after the credits value goes with them,
      // never read as the grade (`creditUnitAfter`).
      if (k === creditsAt + 1 && creditUnitAfter(into.creditsText, token, nextToken, legend)) continue;
      // A single letter right after the code (2026-09-05): Georgia Tech's
      // "H" column flag before the title ("CS 8946   B Title …") is dropped
      // when a wordy title follows it; a grade before the credits
      // ("CSCI-549   B   4.0   Title", USC) is read as the grade.
      if (k === 0 && into.titleParts.length === 0 && /^[A-Z]$/.test(token) && nextToken !== undefined) {
        // The flag is dropped only where something says it is a flag column:
        // the header in force names one after the code, or the same letter
        // heads three rows or more. Otherwise the letter is the title's first
        // word — "C Programming", "A Survey of Algorithms" (red-team RT-291,
        // 2026-12-10: the title the DGS's ExternalCourses row is keyed on).
        if (/[\p{L}]{2}/u.test(nextToken) && asCredits(nextToken) === undefined) {
          if (!flagLetterHere(token)) into.titleParts.push(token);
          continue;
        }
      }
      // A bare integer followed by a decimal credit value is part of the
      // title ("College Calculus 1   4.000   4.000   D", 2026-09-05).
      // Narrowed 2026-09-26: a small integer (Calculus 1, Part 2) before a
      // one- or two-decimal value; a larger one ("Master Thesis 15   8.7") is
      // the credits and the decimal a grade. Banner's three-decimal credits
      // ("College Calculus 1   4.000") keep the wider rule.
      // F1c (transcript accuracy program, 2026-10-09): a row that ENDS in a
      // one- or two-decimal value with no grade after it ("Calculus 2   3.0")
      // keeps the integer in the title only where the row is known to print
      // no grade — inside an in-progress block, or under a header that mapped
      // no grade or mark column. Anywhere else "Master Thesis 15   8.7" is
      // credits and a grade, and no bound on the integer alone decides it.
      const gradelessRow = inProgressBlock || (columnKinds !== undefined && !columnKinds.includes('grade') && !columnKinds.includes('mark'));
      const integerInTitle =
        !titleDone &&
        /^\d{1,2}$/.test(token) &&
        nextToken !== undefined &&
        asCredits(nextToken) !== undefined &&
        (/^\d{1,2}[.,]\d{3}$/.test(nextToken) ||
          (/^\d{1,2}[.,]\d{1,2}$/.test(nextToken) && Number(token) <= 3 && tokens[k + 2] !== undefined && mapGrade(tokens[k + 2]!, legend) !== undefined) ||
          (/^\d{1,2}[.,]\d{1,2}$/.test(nextToken) && tokens[k + 2] === undefined && gradelessRow));
      // A lone lowercase letter between title words is a word of the title
      // ("Introducción a la Programación", "Álgebra y Geometría" — 2026-09-26),
      // never the grade A that its capital would be.
      if (!titleDone && into.titleParts.length > 0 && /^[a-zà-ÿ]$/.test(token)) {
        into.titleParts.push(token);
        continue;
      }
      // …and so is one between the words of a title printed AFTER the values
      // ("A   4.0   Writing a Sample Paper", invented; 2026-12-09: the "a"
      // was dropped).
      if (titleDone && tail.length > 0 && /^[a-zà-ÿ]$/.test(token) && nextToken !== undefined && /^[\p{L}]{2}/u.test(nextToken)) {
        tail.push(token);
        continue;
      }
      if (integerInTitle && into.titleParts.length > 0) {
        into.titleParts.push(token);
        continue;
      }
      // "Calculus 1   3   A-" (McGill, NTU — 2026-09-26): a one-digit integer
      // after title words, then INTEGER credits, then a grade-like token — the
      // digit is the title's.
      const integerBeforeIntegerCredits =
        !titleDone &&
        into.titleParts.length > 0 &&
        /^\d$/.test(token) &&
        nextToken !== undefined &&
        /^\d{1,2}$/.test(nextToken) &&
        asCredits(nextToken) !== undefined &&
        tokens[k + 2] !== undefined &&
        (mapGrade(tokens[k + 2]!, legend) !== undefined || /^[A-Z][A-Z+\-/0-9.]{0,3}\*?$/.test(tokens[k + 2]!) || /^\d{1,3}(?:[.,]\d{1,2})?$/.test(tokens[k + 2]!));
      if (integerBeforeIntegerCredits) {
        into.titleParts.push(token);
        continue;
      }
      const prevWord = into.titleParts[into.titleParts.length - 1];
      // "Calculus 1 for Science and Engineering   4.0   A-" (Northeastern,
      // 2026-09-20): a small integer between title words is a title word —
      // the next token is a wordy one that is no grade token.
      const integerBetweenWords =
        !titleDone &&
        prevWord !== undefined &&
        /^\d{1,2}$/.test(token) &&
        nextToken !== undefined &&
        /^[\p{L}]{3,}/u.test(nextToken) &&
        mapGrade(nextToken, legend) === undefined &&
        !/^[A-Z]{1,4}$/.test(nextToken);
      // "Lab for CS 2000   1.0   A" (Northeastern, 2026-09-20): a number that
      // with the capitalised word before it forms a course code stays in the
      // title, and the row's year is never read from it.
      const codeInTitle = !titleDone && prevWord !== undefined && /^[A-Z]{2,10}$/.test(prevWord) && /^\d{3,5}[A-Z]{0,2}$/.test(token) && asCredits(token) === undefined;
      // "Web 2.0 Design   4.000   A" (red-team RT-097, 2026-12-10): a number
      // with one decimal between title words — a word that is no grade after
      // it, the credits still to come — is the title's, never the credits.
      const decimalBetweenWords =
        !titleDone &&
        prevWord !== undefined &&
        /^\d{1,2}\.\d$/.test(token) &&
        nextToken !== undefined &&
        /^[\p{L}]{3,}/u.test(nextToken) &&
        mapGrade(nextToken, legend) === undefined &&
        !/^[A-Z]{1,4}$/.test(nextToken) &&
        tokens.slice(k + 2).some((t) => asCredits(t) !== undefined);
      // "America Since 1968   3.00   A", "Film History 1960-Present",
      // "Linux Server 2016 Administration" (red-team RT-096, 2026-12-10): a
      // year after title words, the credits still to come, is the title's —
      // never the row's term. A year with its own word glued on, or one a
      // title word follows, always; a bare year at the title's end only under
      // a term header, where the row's term is the header's anyway — a row
      // with no term header may print its year in a cell of its own there.
      const yearInTitle =
        !titleDone &&
        prevWord !== undefined &&
        /^\d{4}(?:[-–][\p{L}][\p{L}\d-]*)?$/u.test(token) &&
        tokens.slice(k + 1).some((t) => asCredits(t) !== undefined) &&
        (/\p{L}/u.test(token) || titleWordNext(nextToken) || currentYear !== undefined);
      // "Introduction to Programming, Part A   2.0   B+" (Lehigh, 2026-09-20):
      // a single letter after title words is a title word when the credits
      // AND a grade still follow it.
      // Since 2026-12-10 (red-team RT-094, RT-095) also a letter with a sign
      // or in parentheses ("College Physics (B)   4.00   A-"), and when the
      // token after the credits is a result the app keeps raw ("Programming
      // in C   3.000   W") or, inside an in-progress block, when nothing
      // follows the credits. A number after them never: "Advanced Writing
      // B   3.00   9.00" is a grade before the credits and its points.
      const letterInTitle =
        !titleDone &&
        prevWord !== undefined &&
        (/^[A-F]$/.test(token) || SIGNED_OR_PAREN_LETTER_RE.test(token)) &&
        nextToken !== undefined &&
        asCredits(nextToken) !== undefined &&
        (tokens[k + 2] !== undefined ? mapGrade(tokens[k + 2]!, legend) !== undefined || UNMAPPED_RESULT_RE.test(tokens[k + 2]!) : inProgressBlock);
      // "Text Mining: A New Paradigm   4.00 B   12.00" (an Illinois title,
      // DGS 2026-11-07: the title read as "Text Mining:"): a capital letter
      // between title words — a word follows it, not a value, and the row's
      // credits come later — is the article or an initial, never the grade.
      // The word after it is a title word: one with a small letter
      // ("New", "La"), or three or more capitals ("NEW") the app does not
      // map as a grade.
      const letterBetweenWords =
        !titleDone &&
        prevWord !== undefined &&
        (/^[A-Z]$/.test(token) || SIGNED_OR_PAREN_LETTER_RE.test(token)) &&
        nextToken !== undefined &&
        /^[\p{L}]{2,}/u.test(nextToken) &&
        mapGrade(nextToken, legend) === undefined &&
        (/\p{Ll}/u.test(nextToken) || /^[\p{Lu}]{3,}/u.test(nextToken)) &&
        tokens.slice(k + 2).some((t) => asCredits(t) !== undefined);
      // "Patterns of Weaving for CS   3.00 A   12.000" (invented, in the shape of
      // a record the DGS sent, 2026-12-06: the title lost its last word and the
      // row read as a pass): a registrar code that is also a word (CS, PR, NS —
      // the CODED_* sets) after title words is the title's last word when the
      // credits follow it AND a grade follows the credits, past any number
      // (an earned echo, the points). Where no grade follows ("Asking Questions
      // CS   4.00", the code printed in a grade column before the credits) it
      // is still the grade.
      // Since 2026-12-10 also a plain pass, fail or in-progress word ("Voice
      // over IP   3.00   A", red-team RT-088) or a grade behind the key's
      // mark prefix ("Introduction to RF"); a result the app keeps raw after
      // the credits counts as their grade, and inside an in-progress block a
      // row that ends at its credits keeps the word (red-team RT-094).
      const codedWordInTitle =
        !titleDone &&
        prevWord !== undefined &&
        (codedToken(token) || resultWord(token) || prefixedMarkToken(token, legend)) &&
        nextToken !== undefined &&
        asCredits(nextToken) !== undefined &&
        (tokens[k + 2] === undefined ? inProgressBlock : gradeFrom(k + 2));
      // "IP Networks   3.00   B", "Message Passing Programming   3.00   A-"
      // (red-team RT-088, 2026-12-10): a pass, fail or in-progress word with a
      // title word after it — one with a small letter, no grade, no season —
      // and the credits still to come is a word of the title, its first one
      // too. "NP   ORD" (a result, then the exam type in capitals) stays the grade.
      const resultWordBeforeWords =
        !titleDone &&
        into.credits === undefined &&
        into.grade === undefined &&
        into.rawGrade === undefined &&
        (resultWord(token) || prefixedMarkToken(token, legend)) &&
        titleWordNext(nextToken) &&
        tokens.slice(k + 2).some((t) => asCredits(t) !== undefined);
      // "A+ Essentials   3.00   C+", "B- Trees and Indexes   3.00   A"
      // (red-team RT-095): a letter with a sign or in parentheses as the
      // title's FIRST word — title words after it, then the credits and a
      // grade — is the title's.
      const signedLetterFirst =
        !titleDone &&
        into.titleParts.length === 0 &&
        into.credits === undefined &&
        into.grade === undefined &&
        into.rawGrade === undefined &&
        SIGNED_OR_PAREN_LETTER_RE.test(token) &&
        titleWordNext(nextToken) &&
        ((at) => at > k + 1 && gradeFrom(at + 1))(tokens.findIndex((t, j) => j > k && asCredits(t) !== undefined));
      if (integerBetweenWords || codeInTitle || letterInTitle || letterBetweenWords || codedWordInTitle || decimalBetweenWords || yearInTitle || resultWordBeforeWords || signedLetterFirst) {
        into.titleParts.push(token);
        continue;
      }
      const asCr = asCredits(token);
      // "(P)" / "(F)" — Villanova prints pass/fail results in parentheses
      // (public keys, 2026-09-26); the letters inside are the token.
      const bareToken = /^\([A-Za-z]{1,2}[+-]?\)$/.test(token) ? token.slice(1, -1) : token;
      const creditsFollow = nextToken !== undefined && asCredits(nextToken) !== undefined;
      const asGr = mapGrade(bareToken, legend, titleDone || into.credits !== undefined || creditsFollow);
      const gradeFirst =
        into.titleParts.length === 0 && into.grade === undefined && asGr !== undefined && nextToken !== undefined && asCredits(nextToken) !== undefined;
      if (gradeFirst) {
        into.grade = asGr;
        into.gradeText = token;
        titleDone = true;
        continue;
      }
      // Grade-shaped: a short capitalised token the app cannot map ("W", "T",
      // "ABS", "AA"), kept as printed for the student. Since 2026-09-26 also
      // with one trailing star (BU "P*", Penn "I*", IIT Kanpur "A*"), a zero
      // prefix (Binghamton's excluded first attempt "0F"), a fraction mark,
      // the Italian 30 with honours, a grade word or a CJK grade character.
      const upper = bareToken.toUpperCase();
      const gradeShaped =
        asGr === undefined &&
        // Printed in capitals, as grades are ("to" in a title's tail is not one).
        ((/^[A-Z][A-Z+\-/0-9.]{0,3}\*?$/.test(upper) && bareToken === upper && bareToken.length <= 5) ||
          /^0[A-F][+-]?$/.test(upper) ||
          bareToken === 'Fx' || // KTH's fail-with-resit
          FRACTION_MARK_RE.test(bareToken) ||
          LODE_RE.test(bareToken) ||
          (titleDone && GRADE_WORD_RE.test(bareToken)) ||
          (titleDone && CJK_GRADE_RE.test(bareToken)));
      // A percent sign glued to the mark ("87%") is the same mark (red-team
      // RT-292, 2026-12-10): kept as printed, so the DGS's grade_scale reads it.
      const numericGrade =
        asGr === undefined && /^\d{1,3}(?:[.,]\d{1,2})?%?$/.test(token) && Number(token.replace('%', '').replace(',', '.')) <= 100;
      // A title token is wordy — or a bare connector ("&", "/", "-", ":")
      // between wordy tokens ("Data & Privacy Engineering", 2026-09-05).
      const wordy = /[\p{L}]/u.test(token) && !/^\(?\d/.test(token) && !FRACTION_MARK_RE.test(token) && !LODE_RE.test(token);
      const connector = into.titleParts.length > 0 && /^[&/+:\-–—]$/.test(token);
      if (!titleDone && asCr === undefined && asGr === undefined && (connector || wordy)) {
        into.titleParts.push(token);
        continue;
      }
      // A token that is neither a value nor a word before anything is read —
      // a section glued to the number the code pattern left behind, a
      // registration number — is skipped, so the title words after it go
      // through the title rules (red-team RT-093, 2026-12-10: it closed the
      // title, and a title word such as a letter was taken for the grade).
      if (!titleDone && into.titleParts.length === 0 && into.credits === undefined && into.grade === undefined && into.rawGrade === undefined && asCr === undefined && asGr === undefined && !gradeShaped && !numericGrade) continue;
      titleDone = true;
      if (into.credits === undefined && asCr !== undefined) {
        into.credits = asCr;
        into.creditsText = token;
        creditsAt = k;
        continue;
      }
      if (asGr !== undefined && into.grade === undefined) {
        // A letter grade beats a numeric guess ("3.00   3.00   A"); a pass/fail
        // token does not (Sydney "66   CR": the mark is the grade, CR its
        // band — 2026-09-26), and neither beats a grade-shaped token already
        // read.
        const passFail = isPassFailToken(bareToken, legend);
        if (into.rawGrade === undefined || !passFail) {
          into.grade = asGr;
          into.gradeText = token;
          into.rawGrade = undefined;
        }
        continue;
      }
      if (into.grade === undefined && into.titleParts.length > 0) {
        // The Earned column repeats the credits ("3.00   3.00   A   12.00",
        // 2026-09-05) — but only in the credits' own printed format with
        // another token after it: a lone "3.0" after credits of "3", or the
        // last number of the row, is a grade on the 4.0 scale (Michigan
        // State, Washington) or the Danish 7-step scale (DTU) — 2026-09-26.
        const value = Number(token.replace(',', '.'));
        const sameFormat = into.creditsText !== undefined && decimalsOf(token) === decimalsOf(into.creditsText);
        const echoesCredits = into.credits !== undefined && value === into.credits && sameFormat && nextToken !== undefined;
        // "3.00   0.00   W" (PeopleSoft, a failed / withdrawn / in-progress
        // row): zero earned right after the credits is that column, never a
        // grade, when a grade-like token still follows (2026-09-26).
        const zeroEarned =
          value === 0 && tokens[k - 1] === into.creditsText && tokens.slice(k + 1).some((t) => mapGrade(t, legend) !== undefined || /^[A-Z][A-Z+\-/0-9.]{0,3}\*?$/.test(t));
        // The header in force is the evidence, as in scanWithMap (review
        // 2026-10-09): a document-wide flag let a Points column mapped pages
        // earlier drop a mark under a later header that mapped none.
        const pointsMapped = columnKinds !== undefined && columnKinds.indexOf('points') > columnKinds.indexOf('title');
        const pointsCell = pointsMapped && nextToken === undefined && into.credits !== undefined && /^\d{1,3}[.,]\d{2}$/.test(token);
        if (echoesCredits || zeroEarned) sawEcho = true;
        // A grade-shaped token replaces a numeric guess only when that guess
        // looks like a points value ("12.00   W"); a printed MARK keeps its
        // number and the band beside it is dropped (Sydney "78   DI", 2026-09-26).
        else if (gradeShaped && (into.rawGrade === undefined || decimalsOf(into.rawGrade) >= 2)) {
          into.rawGrade = /^W\d$/.test(bareToken) ? 'W' : bareToken;
          into.gradeText = token;
        }
        // F1b (transcript accuracy program, 2026-10-09): a gradeless row's
        // trailing two-decimal number after the credits ("3.00   12.00") is
        // its quality points only when the table header IN FORCE mapped a
        // Points column after the title (the row fell through the map), or in
        // the credits/earned/points triple (sawEcho). Without that evidence
        // the number stays the printed grade: "4   16.0" is a mark out of 20
        // as often as it is points, and the product test would be a guess.
        else if (into.rawGrade === undefined && numericGrade && !sawEcho && !pointsCell) {
          into.rawGrade = token; // after "earned" comes "points"
          into.gradeText = token;
        }
      }
      if (wordy && !gradeShaped && token.length > 1) tail.push(token);
    }
    if (into.titleParts.length === 0 && tail.length > 0 && (into.credits !== undefined || into.grade !== undefined)) {
      into.titleParts = tail;
    }
  };

  /** The column order of the course table being read, from its header line
   * (readColumnHeader, 2026-09-26). Kept until the next header; the tables of
   * one transcript share a layout, and a legend page that looks like a header
   * is harmless (no course rows follow it).
   * Only the columns AFTER the title are matched against a row's tail; the
   * cells before the code (a serial number, a date) are leadCode's business,
   * and a level or flag cell between the code and the title is consumed
   * first. */
  let columnKinds: ColumnKind[] | undefined;
  /** What the grade column of the header in force has held so far: rows whose
   * mapped grade was a letter (or any non-number) and rows whose was a number
   * — the evidence `integerGradeInLetteredTable` reads (2026-10-09). Reset
   * with every new header. */
  // `letterGrades` (DGS 2026-12-07): rows whose grade cell was a letter grade
  // itself (A to F) — not a word or a code — for `letterAmongMarks`.
  let headerGrades = { letters: 0, numbers: 0, letterGrades: 0 };
  /** Grade words of three or more letters ("QOV", "QAL", invented) read from a cell
   * of their own on a row that prints its credits before the code
   * (`leadCode`), for the record as a whole: such a row whose grade the text
   * layer ran into the title cell gets it back (DGS 2026-12-16). */
  const leadGradeWords = new Set<string>();
  const numericToken = (t: string) => /^-?\d{1,3}(?:[.,]\d{1,3})?$/.test(t);
  const gradeLike = (t: string): boolean => {
    const bare = /^\([A-Za-z]{1,2}[+-]?\)$/.test(t) ? t.slice(1, -1) : t;
    // A Roman numeral above I ends a title ("Physics for Engineering Students
    // II") and is no registrar's grade (F6 review, 2026-10-09); "I" alone
    // stays an Incomplete.
    if (/^(?:II|III|IV)$/.test(bare)) return false;
    if (mapGrade(bare, legend) !== undefined) return true;
    const upper = bare.toUpperCase();
    // A pass or fail word is grade-shaped even where the legend makes it a
    // band left raw (Cairo's "Pass 60-64%" — CC15, Batch C 2026-10-09).
    if (legend.passFailBands && /^(?:PASS|FAIL)$/.test(upper)) return true;
    if (/^[A-Z][A-Z+\-/0-9.]{0,3}\*?$/.test(upper) && bare === upper && bare.length <= 5) return true;
    if (/^0[A-F][+-]?$/.test(upper) || FRACTION_MARK_RE.test(bare) || LODE_RE.test(bare) || GRADE_WORD_RE.test(bare) || CJK_GRADE_RE.test(bare) || bare === 'Fx' || /^(?:Ab|Abs|Absent)$/i.test(bare)) return true;
    // A mark with a raised sign after it (DGS 2026-12-09: a record that marks
    // a resit's mark "*", which a scan may read as "°" or "†") is a mark; the
    // sign stays in what the student is shown.
    const mark = bare.replace(/[*°†]$/, '');
    return numericToken(mark) && Number(mark.replace(',', '.')) <= 100;
  };
  /** A line whose tail is a row's numbers (F1a, 2026-10-09): its last tokens
   * are the credits, then a grade token — with, optionally, the Earned echo
   * between them and one points number or a repeat mark after. Nothing wordy
   * follows the credits but the grade itself, so "carry 3 credits and are
   * graded A" is not such a tail while "… Design   3   A" is. Returns that
   * grade token (the row's grade must be read from IT, review 2026-10-09),
   * or undefined when the line has no such tail. */
  const tailGradeToken = (rawTokens: string[]): string | undefined => {
    const tokens = joinGradePhrases(rawTokens).filter((t) => !/^[*#@]$/.test(t));
    let at = tokens.length - 1;
    // Points after the grade ("3   A   12.00"): one trailing number more.
    if (at >= 2 && numericToken(tokens[at]!) && !numericToken(tokens[at - 1]!)) at -= 1;
    const grade = tokens[at];
    if (at < 1 || grade === undefined || !gradeLike(grade)) return undefined;
    return asCredits(tokens[at - 1]!) !== undefined ? grade : undefined;
  };
  /** Does token `t` belong in a column of kind `kind`? `header` is the word
   * the header printed over that column (F6 review, 2026-10-09), for the
   * kind whose cell shape depends on it: a bare number is a term cell only
   * under a term-numbering word. */
  const fits = (kind: ColumnKind, t: string, header?: string): boolean => {
    if (PLACEHOLDER_TOKEN_RE.test(t)) return true; // an empty cell printed as "-"
    switch (kind) {
      case 'credits':
      case 'ects':
        return asCreditsWide(t) !== undefined;
      case 'attempted':
      case 'earned':
      case 'points':
      case 'duration':
        return numericToken(t);
      case 'workload':
        // …or IIT's lecture-tutorial-practical hours, "3-1-0" (F6, 2026-10-09).
        return numericToken(t) || /^\d{1,2}-\d{1,2}-\d{1,2}$/.test(t);
      case 'stat':
        // A class statistic: a number, a grade, a placeholder ("XXX" where no
        // average is computed), a parenthesised class size (F6, 2026-10-09).
        return numericToken(t) || gradeLike(t) || /^X+$/i.test(t) || /^\(\d+\)$/.test(t) || /^\d{1,3}(?:[.,]\d+)?%$/.test(t);
      case 'mark':
        return numericToken(t) || /^\d{1,3}(?:[.,]\d{1,2})?\/\d{1,3}$/.test(t) || /^[A-Z]{1,3}$/.test(t) || /^\d{1,3}(?:[.,]\d+)?%$/.test(t);
      case 'grade':
        return gradeLike(t);
      case 'level':
        // …or Banner's GS / US, a graduate or undergraduate semester course (DGS 2026-12-06).
        // …or a UK year level 0 to 3 under a header cell "Level" alone (DGS
        // 2026-12-17: foundation year 0, then the degree's years 1–3 — all
        // undergraduate work).
        return /^(?:UG|UGRD|GR|GRAD|GS|US|U|G|L|V|M|[4-8]|undergraduate|graduate|postgraduate|masters?|doctoral)$/i.test(t) || (header !== undefined && /^level$/i.test(header.trim()) && /^[0-3]$/.test(t));
      case 'term':
        // …or a compact / six-digit term code ("2023FA", "202310" — F2, 2026-10-09).
        // …or an ISO date (Ladok's "Date" column, F6 2026-10-09).
        // …or a bare one- or two-digit term number, only under a header word
        // that numbers terms (TERM_NUMBER_HEADER_RE — F6 review, 2026-10-09:
        // "TM", "Semester", "Year", "Session"): the cell is consumed, so the
        // row's title and credits read right, and its MEANING is read only
        // under McMaster's "TM" (rowTermOf); a semester number or a year of
        // study whose calendar the document does not give leaves the row with
        // its header's term. Under a date word a bare number is nothing.
        return (
          /^(?:\d{4}(?:-\d)?|[A-Z]\d{2}|S1S2|A1A2|S[12]|A[12]|(?:fall|spring|summer|autumn|winter)\w*|\d{1,2}[-/.]\w{2,3}[-/.]\d{2,4}|\d{4}-\d{2}-\d{2})$/i.test(t) ||
          // …or a year and its season in Chinese, "2031 秋" (DGS 2026-12-06).
          /^(?:19|20)\d{2}\s*[秋春夏冬]$/.test(t) ||
          TERM_CODE_CELL_RE.test(t) ||
          academicYearTermCell(t) !== undefined ||
          // …or, under an exam-date header, the exam's year and month,
          // "2031-06" (DGS 2026-12-07) — a scan's misread month ("2031-00",
          // "2031-061") still the cell, its year read alone (rowTermOf) — or
          // the month named, "NOV 2030" (2026-12-23).
          (header !== undefined && EXAM_DATE_HEADER_RE.test(header.replace(/\s*\(.*\)\s*$/, '')) && examCellTerm(t) !== undefined) ||
          (header !== undefined && TERM_NUMBER_HEADER_RE.test(header.replace(/\s*\(.*\)\s*$/, '')) && /^\d{1,2}$/.test(t))
        );
      case 'flag':
        // A short mark ("R", "H", "*", "ORD") or a course-type word — never a
        // word that could be part of the title ("IT Risk Management").
        // …or an attempt number, a percentage attendance, a status word.
        return (
          /^[A-Z][A-Z0-9*#&+-]{0,3}$/.test(t) ||
          /^[*#&+-]$/.test(t) ||
          /^\d$/.test(t) ||
          /^\d{1,3}(?:[.,]\d+)?%$/.test(t) ||
          mapGrade(t, legend) !== undefined ||
          /^(?:compulsory|elective|core|lab|theory|practical|honou?rs|regular|repeat|optional|major|minor|general|open|basic|advanced|obligatorio|optativo|opcional|obrigat[oó]ria|optativa|pflicht|wahl|ord|ext|ex|course|matriculado|trancado|cursando|aprovad[oa]|reprovad[oa])$/i.test(t)
        );
      default:
        return false;
    }
  };
  /** Match a row's tokens against the header's columns: the longest title
   * whose remaining tokens all land in a column, preferring the fewest empty
   * columns. Fills `into` and returns the level cell, or undefined when the
   * layout does not fit (the position-free scan then runs as before). */
  const scanWithMap = (rawTokens: string[], into: RowScan): { level?: Level; year?: number; season?: Season } | undefined => {
    if (!columnKinds) return undefined;
    const examDated = lastHeaderCells.some((c) => EXAM_DATE_HEADER_RE.test(c.replace(/\s*\(.*\)\s*$/, '')));
    const tokens = examDated ? joinExamDates(joinGradePhrases(rawTokens)) : joinGradePhrases(rawTokens);
    const titleAt = columnKinds.indexOf('title');
    const codeAt = columnKinds.indexOf('code');
    // Only a level cell may sit between the code and the title (Banner
    // Self-Service); a header with no code column has nothing before the title.
    const pre = codeAt >= 0 ? columnKinds.slice(codeAt + 1, titleAt).filter((k) => k === 'level') : [];
    const post = columnKinds.slice(titleAt + 1).filter((k) => k !== 'code' && k !== 'serial');
    if (post.length === 0) return undefined;
    // The header word over each of those columns (lastHeaderCells is set
    // beside columnKinds, cell for kind), for the fits that depend on it.
    const postCells = lastHeaderCells.slice(titleAt + 1).filter((_, i) => columnKinds![titleAt + 1 + i] !== 'code' && columnKinds![titleAt + 1 + i] !== 'serial');
    // Cells between the code and the title (Banner Self-Service's Level).
    let start = 0;
    const preValues: Partial<Record<ColumnKind, string>> = {};
    // A campus cell before the level (DGS 2026-12-06: a Banner header
    // "Subject   Course   Campus   Level   Title …", the campus's name cut
    // where it wraps onto the next line): its words, as many as come before
    // the level cell, belong to no column the row is read for.
    const between = codeAt >= 0 ? columnKinds.slice(columnKinds.lastIndexOf('code', titleAt) + 1, titleAt) : [];
    if (between.length > 1 && between[between.length - 1] === 'level' && between.slice(0, -1).every((k) => k === 'flag')) {
      const levelAt = tokens.slice(0, 3).findIndex((t) => fits('level', t));
      if (levelAt > 0) start = levelAt;
    }
    for (const kind of pre) {
      const t = tokens[start];
      if (t !== undefined && fits(kind, t) && !/^[\p{L}]{3,}/u.test(t)) {
        preValues[kind] = t;
        start += 1;
      }
    }
    let best: { s: number; values: (string | undefined)[]; blanks: number } | undefined;
    for (let s = tokens.length - 1; s >= start; s--) {
      const tail = tokens.slice(s);
      const values: (string | undefined)[] = [];
      let i = 0;
      let blanks = 0;
      for (let c = 0; c < post.length; c++) {
        const kind = post[c]!;
        // A repeat / exclusion mark beside a value ("C- #", "A *") belongs to
        // no column; step over it.
        while (tail[i] !== undefined && /^[*#@]$/.test(tail[i]!)) i += 1;
        const t = tail[i];
        // A numeric token that would be the grade is the points cell when it
        // is the row's last token and a points column follows (a gradeless
        // row: "3.00   3.00   12.00").
        const lastNumeric = kind === 'grade' && t !== undefined && numericToken(t) && i === tail.length - 1 && post.slice(post.indexOf(kind) + 1).includes('points');
        // The grade column is empty when every token left has a numeric
        // column of its own after it (F6, 2026-10-09 — Workday prints the
        // grade FIRST, "Grade   Units   Earned   Grade Points", and an
        // in-progress row "3.00   0.00   0.00" put its units in the grade).
        // Exactly as many tokens as numeric columns: "3.5   3.00" under
        // "Grade   Units" keeps its numeric grade.
        const numericAfter = post.slice(c + 1).filter((k) => k === 'credits' || k === 'attempted' || k === 'earned' || k === 'points' || k === 'ects' || k === 'mark' || k === 'workload' || k === 'stat').length;
        // …and so it is when a term column follows and the row's last token is
        // its term (Colleague's "Grade   Credits   Term": an ungraded current
        // row "Graduate Project   3.00   2026FA" put its credits in the grade
        // — item 14, 2026-10-11).
        const termAfter = post.slice(c + 1).filter((k) => k === 'term').length;
        const numericFillsRest =
          kind === 'grade' &&
          t !== undefined &&
          numericToken(t) &&
          numericAfter > 0 &&
          (tail.length - i === numericAfter || (termAfter > 0 && tail.length - i === numericAfter + termAfter && fits('term', tail[tail.length - 1]!)));
        // A letter token under a MARK column, with a grade column still to
        // come, is that column's (Toronto "0.50   SDF": the mark is blank).
        const gradeFollows = kind === 'mark' && t !== undefined && /^[A-Za-z]/.test(t) && post.slice(post.indexOf(kind) + 1).includes('grade');
        if (t !== undefined && fits(kind, t, postCells[c]) && !lastNumeric && !numericFillsRest && !gradeFollows) {
          values.push(PLACEHOLDER_TOKEN_RE.test(t) ? undefined : t);
          i += 1;
          // "1 semester", "2 years" — the duration's unit word goes with it.
          if (kind === 'duration' && tail[i] !== undefined && /^(?:semesters?|years?|terms?|weeks?|months?|quarters?)$/i.test(tail[i]!)) i += 1;
          // McMaster's MEDIAN prints the class size after the median grade,
          // "B+ (242)" — the count goes with the statistic (F6, 2026-10-09).
          if (kind === 'stat' && tail[i] !== undefined && /^\(\d+\)$/.test(tail[i]!)) i += 1;
          // Ladok prints the unit after the value, "7.5 hp" (higher-education
          // credits); the unit word goes with its credits (F6, 2026-10-09).
          // "CR" after the earned units is the grade Credit (Marquette, Utah),
          // never a unit word. Since 2026-12-10 also "3 cr", "5 ECTS", "6 LP",
          // "9 CFU", guarded (`creditUnitAfter`; red-team RT-088, RT-290).
          if ((kind === 'credits' || kind === 'ects' || kind === 'attempted' || kind === 'earned') && tail[i] !== undefined && (/^hp$/i.test(tail[i]!) || creditUnitAfter(t, tail[i]!, tail[i + 1], legend))) i += 1;
        } else if (ocrLines && kind === 'credits' && t !== undefined && OCR_STROKE_CELL_RE.test(t) && tail[i + 1] !== undefined && fits(post[c + 1] ?? 'flag', tail[i + 1]!, postCells[c + 1])) {
          // A scan's lone stroke where the credits sit ("|", "I", "l" — a
          // thin "1" the engine could not read, DGS 2026-12-07) is that
          // cell, unread: consumed, so it never joins the title nor pushes
          // the mark into the credits, and its value stays blank for the
          // student — a stroke is never read as 1 (Batch C review fix,
          // 2026-10-10). Half a blank: a cell printed but not read.
          values.push(undefined);
          i += 1;
          blanks += 0.5;
        } else if (ocrLines && kind === 'term' && c === post.length - 1 && t !== undefined && i === tail.length - 1 && !/\d/.test(t)) {
          // A scan's last token where the row's date sits, read as letters
          // (a stamp or seal printed over the date, DGS 2026-12-07): that
          // cell, unread — so the mark before it stays the mark and is not
          // pushed into the credits. Half a blank, as the stroke above.
          values.push(undefined);
          i += 1;
          blanks += 0.5;
        } else {
          values.push(undefined);
          blanks += 1;
        }
      }
      // Every token must land in a column — except a trailing one-letter flag
      // the header does not name (WashU's repeat "R" after the grade).
      const leftover = tail.slice(i);
      // …or the rest of a two-word type cell ("Core Course") when the last
      // column is such a cell.
      const restOfFlag = post[post.length - 1] === 'flag' && leftover.every((t) => /^[\p{L}]+$/u.test(t));
      if (!restOfFlag && (leftover.length > 1 || (leftover.length === 1 && !/^[A-Z*#&@]$/.test(leftover[0]!)))) continue;
      // A status row prints no mark ("CLASS 5   1   ABN *", the ANU sample,
      // 2026-09-26): reading the title's trailing number as the credits and
      // the credits as a one-digit mark beside an unmapped status fills every
      // column, so that fit costs one blank too — and the longer title wins
      // the tie, as it does everywhere else.
      const markAt = post.lastIndexOf('mark');
      const gradeAt = post.indexOf('grade');
      // Only where the mark column FOLLOWS the credits column (units, mark,
      // grade): with the marks before the credits (JNTU "… Lab   0   1.5   Ab")
      // a one-digit mark is the absent student's zero.
      const creditsAt = post.findIndex((k) => k === 'credits' || k === 'attempted' || k === 'earned' || k === 'ects');
      const oneDigitMark = markAt >= 0 && gradeAt >= 0 && creditsAt >= 0 && creditsAt < markAt && values[markAt] !== undefined && /^\d$/.test(values[markAt]!) && values[gradeAt] !== undefined && !numericToken(values[gradeAt]!) && mapGrade(values[gradeAt]!, legend) === undefined;
      // A registered row under a lettered grade column (F1c under a mapped
      // header, 2026-10-09 — Minerva's "RW   ECSE 210   001 Electric Circuits
      // 2   3"): where every row read so far under this header printed a
      // LETTER in the grade column, a bare one-digit integer that ends the
      // row is not its grade — the fit that keeps the digit in the title and
      // reads the last number as the credits wins. Two blanks' worth, so it
      // outweighs the one blank the longer title costs.
      const integerGradeInLetteredTable = gradeAt >= 0 && values[gradeAt] !== undefined && /^\d$/.test(values[gradeAt]!) && headerGrades.letters > 0 && headerGrades.numbers === 0 && tail.length === 2 && /^\d{1,2}$/.test(tail[0]!);
      // A class statistic is printed only beside the row's own cells: a fit
      // that fills a stat column while the credits column stays empty has
      // put the credits in the statistic ("Physics for Engineering Students
      // II   0.50   WDN" read II as the grade and 0.50 as the class average —
      // F6 review, 2026-10-09) and costs one more.
      const statWithoutCredits = creditsAt >= 0 && values[creditsAt] === undefined && post.some((k, i) => k === 'stat' && values[i] !== undefined);
      // "Calculus 1   3   A-   3   B" (Minerva, F6 review 2026-10-09): the
      // position-free scan's 2026-09-26 rule — a small integer after title
      // words, then integer credits, then a grade-like token: the integer is
      // the title's — holds under a header too. A fit that reads the integer
      // as the credits, the credits as a NUMERIC grade and leaves a grade-
      // shaped token of two or more characters ("A-", "WF"; a one-letter
      // repeat flag "R" does not count) in a later column costs three, so the
      // fit with that token as the grade wins even when it leaves more
      // columns empty.
      // Only that shape: the misread "grade" is a bare integer (the real
      // credits) and the token after it is letters only — DTU's "5   10   E23"
      // (grade 10, exam period E23) and TUM's "8   1,7   bestanden" are read
      // as printed.
      const letterAfterNumericGrade =
        creditsAt >= 0 && gradeAt >= 0 && values[creditsAt] !== undefined && /^\d{1,2}$/.test(values[creditsAt]!) && values[gradeAt] !== undefined && /^\d{1,2}$/.test(values[gradeAt]!) && values.slice(gradeAt + 1).some((v) => v !== undefined && /^[A-Z]{1,3}[+-]?$/.test(v) && (v.length >= 2 || mapGrade(v, legend) !== undefined));
      const cost = blanks + (oneDigitMark ? 1 : 0) + (integerGradeInLetteredTable ? 2 : 0) + (statWithoutCredits ? 1 : 0) + (letterAfterNumericGrade ? 3 : 0);
      if (best === undefined || cost < best.blanks) best = { s, values, blanks: cost };
    }
    if (!best) return undefined;
    // A header that names fewer columns than the rows print (a term block
    // whose header dropped CREDITS while its rows still carry "3.0") would
    // leave the credits inside the title: hand such a row to the
    // position-free scan instead.
    const title = tokens.slice(start, best.s);
    const creditsFound = post.some((k, i) => (k === 'credits' || k === 'ects' || k === 'attempted' || k === 'earned') && best!.values[i] !== undefined);
    if (!creditsFound && (title.some((t) => /^\d{1,2}[.,]\d{1,3}$/.test(t)) || (title.length > 1 && /^\d{1,2}$/.test(title[title.length - 1]!)))) return undefined;
    return readMappedValues(post, postCells, best.values, title, preValues, into);
  };
  /** One row's values, matched to the header's columns after the title (by
   * scanWithMap's fit, or cell for cell by the code-less reader — CC15,
   * Batch C 2026-10-09), read into `into`: the credits, the grade (or the
   * mark), the row's term cell, its level cell. Undefined when the row has
   * neither a credit value nor a grade. */
  const readMappedValues = (
    post: ColumnKind[],
    postCells: string[],
    values: (string | undefined)[],
    title: string[],
    preValues: Partial<Record<ColumnKind, string>>,
    into: RowScan,
  ): { level?: Level; year?: number; season?: Season } | undefined => {
    const value = (kind: ColumnKind, nth = 0): string | undefined => {
      let seen = 0;
      for (let i = 0; i < post.length; i++) if (post[i] === kind) { if (seen === nth) return values[i]; seen += 1; }
      return undefined;
    };
    const creditsValues = post.map((k, i) => (k === 'credits' ? values[i] : undefined)).filter((t): t is string => t !== undefined);
    // The local credits first; ECTS only where nothing else is printed (METU
    // "Credit   Grade   ECTS"). Two credits cells are summed only when they are
    // the theoretical and practical hours (Sharif "3   0").
    const theoryPractical = lastHeaderCells.filter((c) => /^(?:theoretical|practical|créditos\s+(?:aula|trabalho))$/i.test(c.replace(/\s*\(.*\)\s*$/, ''))).length >= 2;
    const creditsToken =
      theoryPractical && creditsValues.length > 1 && creditsValues.every((t) => asCreditsWide(t) !== undefined)
        ? String(creditsValues.reduce((sum, t) => sum + (asCreditsWide(t) ?? 0), 0))
        : (value('credits') ?? value('attempted') ?? value('earned') ?? value('ects'));
    const lastMark = post.includes('mark') ? value('mark', post.filter((k) => k === 'mark').length - 1) : undefined;
    let gradeToken = value('grade') ?? (post.includes('grade') ? undefined : lastMark);
    // A pass/fail result or an unmapped band beside a printed mark ("93   P",
    // "66   CR", "78   DI"): the mark is the grade, the band derives from it
    // (GT05, 2026-09-26). A letter grade the app knows (HUST "8.7   B+") wins.
    let band: string | undefined;
    // …except under a "Full Mark" / "Max Marks" column (CC15, Batch C
    // 2026-10-09 — Cairo's "Subject   Full Mark   Marks Obtained   Grade"):
    // the mark is out of a maximum that differs row by row (128 of 150, 64 of
    // 100), on no scale of its own, and the grade column's word is the result.
    const perRowMaximum = postCells.some((c) => /^(?:full|max(?:imum)?\.?)\s+marks?$/i.test(c.replace(/\s*\(.*\)\s*$/, '')));
    if (!perRowMaximum && gradeToken !== undefined && lastMark !== undefined && numericToken(lastMark) && Number(lastMark.replace(',', '.')) > 0 && (isPassFailToken(gradeToken, legend) || mapGrade(gradeToken, legend) === undefined)) {
      // The band stays beside the mark in what the student is shown ("62 CR",
      // "77 D" — the ANU sample, 2026-09-26): the mark alone reads as a
      // grade on an unknown scale.
      if (gradeToken !== lastMark && /^[A-Za-z][A-Za-z+-]{0,3}$/.test(gradeToken)) band = gradeToken;
      gradeToken = lastMark;
    }
    if (creditsToken === undefined && gradeToken === undefined) return undefined;
    // A term cell on the row (U Tokyo "2022   S1S2", DTU "E23", UNAM "2019-1",
    // a result date) — read after the values are known.
    // A bare term NUMBER is read only under McMaster's "TM" (F6 review,
    // 2026-10-09): under "Semester", "Year" or "Session" the cell was consumed
    // (fits) but says nothing the parser can place, so it is not handed on.
    const termCells = post.flatMap((k, i) => (k === 'term' && values[i] !== undefined ? [{ value: values[i]!, ordinal: /^tm$/i.test((postCells[i] ?? '').replace(/\s*\(.*\)\s*$/, '')), exam: EXAM_DATE_HEADER_RE.test((postCells[i] ?? '').replace(/\s*\(.*\)\s*$/, '')) }] : []));
    const rowTerm = rowTermOf(
      termCells.filter((c) => c.ordinal || !/^\d{1,2}$/.test(c.value)).map((c) => c.value),
      termCells.some((c) => c.ordinal),
      termCells.some((c) => c.exam),
    );
    into.titleParts = title.filter((t) => !/^[*#@]$/.test(t));
    // "CH" is the credit hours (HEC: 1–4, the narrow asCredits range): a
    // value above 30 under it — a carga horária of 45 whose header gave no
    // language evidence — is consumed by position but not read as a credit
    // count (F6 review, 2026-10-09); the row keeps its title and grade and
    // its credits stay blank for the student, never 45.
    const creditHoursHeader = post.some((k, i) => k === 'credits' && values[i] !== undefined && /^ch$/i.test((postCells[i] ?? '').replace(/\s*\(.*\)\s*$/, '')));
    if (creditsToken !== undefined) {
      into.credits = creditHoursHeader && asCredits(creditsToken) === undefined ? undefined : asCreditsWide(creditsToken);
      into.creditsText = creditsToken;
    }
    if (gradeToken !== undefined) {
      // The cell the grade was read from — the OCR numeric correction asks
      // whether it was a corrected token (Batch C answer (4), 2026-10-09).
      into.gradeText = gradeToken;
      if (numericToken(gradeToken)) headerGrades.numbers += 1;
      else headerGrades.letters += 1;
      if (LETTER_GRADE_RE.test(gradeToken.toUpperCase())) headerGrades.letterGrades += 1;
      const bare = /^\([A-Za-z]{1,2}[+-]?\)$/.test(gradeToken) ? gradeToken.slice(1, -1) : gradeToken;
      const mapped = mapGrade(bare, legend);
      // A mark printed with a leading zero (DGS 2026-12-05: a percentage
      // grade column printed three digits wide) is the number it pads:
      // "075" is 75.
      const unpadded = /^0\d{2}$/.test(bare) ? String(Number(bare)) : bare;
      if (mapped !== undefined) into.grade = mapped;
      else into.rawGrade = /^W\d$/.test(bare) ? 'W' : band === undefined ? unpadded : `${unpadded} ${band}`;
    }
    // A status word beside a one-letter grade decides it (TUM "B   bestanden":
    // B is bestanden, a pass, not the letter B — 2026-09-26).
    const statusValues = post.map((k, i) => (k === 'flag' ? values[i] : undefined)).filter((t): t is string => t !== undefined);
    const germanStatus = statusValues.find((t) => /^(?:bestanden|nicht bestanden|nb)$/i.test(t));
    const statusGrade = germanStatus === undefined ? undefined : mapGrade(germanStatus, legend);
    if (statusGrade !== undefined && gradeToken !== undefined && /^[BU]$/.test(gradeToken)) {
      into.grade = statusGrade;
      into.rawGrade = undefined;
    }
    // A status cell saying the course is still running, with no grade printed
    // (USP "MA" — matriculado; "cursando"; "em curso"): in progress.
    if (gradeToken === undefined && statusValues.some((t) => /^(?:MA|matriculad[oa]|cursando|em\s+curso|en\s+curso|inscrit[oa]|enrolled|in\s+progress)$/i.test(t))) into.grade = 'IP';
    const levelToken = preValues.level ?? value('level');
    const level: Level | undefined = levelToken === undefined ? undefined : /^(?:UG|UGRD|US|U|L|[0-6]|undergraduate)$/i.test(levelToken) ? 'undergraduate' : 'graduate';
    return { level, ...rowTerm };
  };
  /** The term a row's own cells name (2026-09-26): a year with a semester
   * mark (U Tokyo "2022 S1S2" / "A1A2"), DTU's exam period ("E23" = efterår
   * = fall 2023, "F24" = forår = spring 2024), UNAM's "2019-1" (the first
   * semester of the 2019 academic year, which begins in August 2018) and
   * "2019-2", Uniandes' "2019-10 / -20 / -19" (spring / fall / summer), or a
   * full date, which termOfDate places. */
  /** A term-code cell (F2, transcript accuracy program, 2026-10-09): the
   * compact "2023FA" / "2024SP" / "2023SU" / "2024WI" (Colleague, Workday)
   * or Banner's six-digit "202310". Read ONLY from a cell the header mapped
   * as the term, or from the first cell of a row whose second cell is the
   * course code — never from a trailing cell no header named. */
  const TERM_CODE_CELL_RE = /^(?:19|20)\d{2}(?:FA|SP|SU|WI|\d{2})$/i;
  /** A scan's row start (leadCode): a serial number of up to three digits —
   * or none — and the table's rule read as "|", "[", "{", "/", "'" or "!",
   * right before a lettered code of digits ("XQA00003"; its last digit may
   * be read as a letter, "XQA0000S"), the rule after which is a "|" or a
   * space. */
  const OCR_SERIAL_RULE_RE = /^(?:(\d{1,3})\s*[|[\]{}/'!]*\s*|[|[\]{}/'!]+\s*)(?=[A-Z]{2,5}[0-9O]\d{2,6}[A-Z]?(?:\s|\||$))/;
  /** A Brazilian term cell before the code, the half-year and its year
   * ("1 Sem/2031", "2nd Sem/ 2031", "1º Sem/2031", "1S/2031") or the summer
   * session ("Summer/2032") — DGS 2026-12-15: a translated transcript whose
   * superscript "st"/"nd" sits on the line above, so "2 Sem/2031" opens the
   * line. Its word is no title: the row is the course after it. */
  const HALF_YEAR_TERM_CELL_RE = /^(?:[12]\s*(?:[ºª°]|st|nd)?\s*(?:S|Sem\.?)\s*\/\s*(?:19|20)\d{2}|summer\s*\/\s*(?:19|20)\d{2})$/i;
  // Six-digit Banner codes name a term only by a convention that differs
  // between schools — Notre Dame's 202610 is Fall 2026 (src/transcript/
  // parse.ts), elsewhere 202310 is Spring 2023 or Fall 2022 — so a row's code
  // is decoded only with the document's OWN key: a line that prints a code
  // beside the term it names ("202310 … Fall 2022", "Fall 2022 (202310)"),
  // one entry per term part seen. Without a key the row keeps its header's
  // term (never guess).
  // Bounds from the 2026-10-09 review (a key was read from any line, with
  // any offset, and decoded any six-digit cell): Banner names an academic
  // year by either of its calendar years, so the code's year is the named
  // year or one off it — "NOIDA 201301   Term: Spring 2023" (a postal code
  // beside an entry term, offset −10) is no key; a number the line labels as
  // an identifier ("Student ID 202310   Entry Term Fall 2022") is none
  // either; a course row never carries one (the pre-pass before the row
  // loop skips rows); and a decoded year must lie within a year of the years
  // the document prints (plausibleYear) — "200010" under a "202310 = Fall
  // 2022" key is not the fall of 1999. The key is read from the WHOLE
  // document before any row is, so a legend printed after the rows decodes
  // them too.
  /** Which hemisphere's calendar the document's Otoño and Primavera follow
   * (red-team RT-091, 2026-12-10), from the evidence on the record: a season
   * qualified "boreal" / "austral"; an academic year printed beside the
   * season ("Otoño 2021/22" — a northern year); the order of the term headers
   * (northern: Otoño Y, then Primavera Y+1, or Primavera Y, then Otoño Y;
   * southern: Otoño Y, then Primavera Y); else a country the institution's
   * heading names. With none of these the season is left to the student —
   * the year is kept. */
  const springAutumnHemisphere: 'north' | 'south' | undefined = (() => {
    const headers = lines
      .map((l) => l.replace(/\s+/g, ' ').trim())
      .filter((t) => (OTONO_RE.test(t) || PRIMAVERA_RE.test(t)) && YEAR_RE.test(t) && t.length < 80);
    if (headers.length === 0) return undefined;
    if (headers.some((t) => /\bboreal\b/i.test(t))) return 'north';
    if (headers.some((t) => /\baustral\b/i.test(t))) return 'south';
    // An academic year is two consecutive years ("2021/22", "2021-2022"); a
    // month range ("03/2021 - 07/2021") is not one.
    const academicYear = (t: string): boolean =>
      [...t.matchAll(/\b((?:19|20)\d{2})\s*[-/–]\s*((?:19|20)?\d{2})\b/g)].some((m) => {
        const first = Number(m[1]);
        const second = m[2]!;
        return second.length === 2 ? (Number(second) - (first % 100) + 100) % 100 === 1 : Number(second) === first + 1;
      });
    if (headers.some(academicYear)) return 'north';
    let seq = headers
      .map((t) => ({ otono: OTONO_RE.test(t), primavera: PRIMAVERA_RE.test(t), year: Number(YEAR_RE.exec(t)![1]) }))
      .filter((h) => h.otono !== h.primavera);
    // A record printed newest first reads in reverse.
    if (seq.length > 1 && seq[0]!.year > seq[seq.length - 1]!.year) seq = [...seq].reverse();
    let north = 0;
    let south = 0;
    for (let i = 1; i < seq.length; i++) {
      const a = seq[i - 1]!;
      const b = seq[i]!;
      if (a.otono === b.otono) continue;
      const gap = b.year - a.year;
      if (a.otono ? gap === 1 : gap === 0) north += 1;
      else if (a.otono ? gap === 0 : gap === 1) south += 1;
    }
    if (north !== south) return north > south ? 'north' : 'south';
    const cells = institutionHeading(lines).flatMap((l) => l.split(/\s{2,}/).map((c) => c.trim()));
    if (cells.some((c) => NORTHERN_COUNTRY_RE.test(c))) return 'north';
    if (cells.some((c) => SOUTHERN_COUNTRY_RE.test(c))) return 'south';
    return undefined;
  })();
  /** The season a term header names (`seasonOf`), Otoño and Primavera read
   * by the document's hemisphere. */
  const seasonHere = (text: string): Season | undefined => {
    const otono = OTONO_RE.test(text);
    const primavera = PRIMAVERA_RE.test(text);
    if (!otono && !primavera) return seasonOf(text);
    if (/\boto[ñn]o\s+boreal\b|\bprimavera\s+austral\b/i.test(text)) return 'fall';
    if (/\bprimavera\s+boreal\b|\boto[ñn]o\s+austral\b|\boutono\s+austral\b/i.test(text)) return 'spring';
    // Another season the line names ("Verano", "Fall") decides alone.
    const other = seasonOf(text.replace(/\b(?:otoño|otono|outono|primavera)\b/gi, ' '));
    if (other !== undefined) return other;
    if (otono === primavera || springAutumnHemisphere === undefined) return undefined;
    return (springAutumnHemisphere === 'north') === otono ? 'fall' : 'spring';
  };
  const bannerTermKey = new Map<string, { season: Season; offset: number }>();
  const BANNER_KEY_FORWARD_RE = /\b((?:19|20)\d{2})(\d{2})\b[^0-9]{0,24}?\b(fall|autumn|spring|summer|winter)\b[^0-9]{0,24}?\b((?:19|20)\d{2})\b/gi;
  const BANNER_KEY_REVERSE_RE = /\b(fall|autumn|spring|summer|winter)\b[^0-9]{0,24}?\b((?:19|20)\d{2})\b[^0-9]{0,8}\(\s*((?:19|20)\d{2})(\d{2})\s*\)/gi;
  /** A label right before a number that says it is an identifier, not a term
   * code: "Student ID 202310", "No. 202310", "PIN 201301". */
  const IDENTIFIER_LABEL_RE = /\b(?:id|no\.?|num(?:ber)?|pin|zip|postal|phone|tel|fax|ref|roll|reg(?:istration)?|ssn|student)\s*[:#.]?\s*$/i;
  const readBannerTermKey = (line: string): void => {
    const note = (part: string, seasonWord: string, codeYear: number, namedYear: number, codeAt: number) => {
      const season = seasonOf(seasonWord);
      if (season === undefined || Math.abs(codeYear - namedYear) > 1) return;
      if (IDENTIFIER_LABEL_RE.test(line.slice(0, codeAt))) return;
      if (!bannerTermKey.has(part)) bannerTermKey.set(part, { season, offset: codeYear - namedYear });
    };
    for (const m of line.matchAll(BANNER_KEY_FORWARD_RE)) note(m[2]!, m[3]!, Number(m[1]), Number(m[4]), m.index!);
    for (const m of line.matchAll(BANNER_KEY_REVERSE_RE)) note(m[4]!, m[1]!, Number(m[3]), Number(m[2]), line.indexOf(`${m[3]}${m[4]}`, m.index!));
  };
  // Every four-digit year the document prints outside its six-digit codes —
  // term headers, dates, the key line itself — widened by a year each way.
  const documentYears = lines.flatMap((l) => [...l.replace(/\b(?:19|20)\d{4}\b/g, ' ').matchAll(/\b(19[5-9]\d|20[0-4]\d)\b/g)].map((m) => Number(m[1])));
  const yearSpan = documentYears.length > 0 ? { min: Math.min(...documentYears) - 1, max: Math.max(...documentYears) + 1 } : undefined;
  const plausibleYear = (y: number): boolean => yearSpan !== undefined && y >= yearSpan.min && y <= yearSpan.max;
  // DTU's "E30" and "F31" are the autumn and the spring (efterår, forår), and
  // an exam's "F31" is February. No month begins with an E, so a record that
  // prints an "E30" cell prints both the Danish way.
  const danishTerms = /(?:^|\s{2})E\d{2}(?=\s{2}|$)/m.test(allText);
  const rowTermOf = (cells: string[], ordinal = false, examMonth = false): { year?: number; season?: Season } => {
    let year: number | undefined;
    let season: Season | undefined;
    for (const c of cells) {
      const y = /^((?:19|20)\d{2})$/.exec(c);
      if (y) { year = Number(y[1]); continue; }
      // An exam's month and year under an exam-date header (DGS 2026-12-07):
      // the term that sat it (examCellTerm) — read before the Uniandes
      // "2019-10" below, which is a term code, not a month.
      const exam = examMonth && !(danishTerms && /^F\d{2}$/.test(c)) ? examCellTerm(c) : undefined;
      if (exam) {
        year = exam.year;
        if (exam.season !== undefined) season = exam.season;
        continue;
      }
      // "2023FA": the calendar year and the season's two letters; a winter
      // term sits where the spring does, as a "Winter" header would (seasonOf).
      const compact = /^((?:19|20)\d{2})(FA|SP|SU|WI)$/i.exec(c);
      if (compact) {
        const part = compact[2]!.toUpperCase();
        year = Number(compact[1]);
        season = part === 'FA' ? 'fall' : part === 'SU' ? 'summer' : 'spring';
        continue;
      }
      // "202310": decoded by the document's key, or left unread.
      const banner = /^((?:19|20)\d{2})(\d{2})$/.exec(c);
      if (banner) {
        const key = bannerTermKey.get(banner[2]!);
        const decoded = key ? Number(banner[1]) - key.offset : undefined;
        if (key && decoded !== undefined && plausibleYear(decoded)) { year = decoded; season = key.season; }
        continue;
      }
      // A bare term ordinal (McMaster's TM column, F6 2026-10-09): 1 is the
      // session's first term — the fall of its first year — 2 the second (the
      // spring of its second year), 3 the summer; under a one-year header
      // ("SPRING/SUMMER 2021") the ordinal keeps that year.
      // Only a cell the header mapped as the term AND headed "TM" (`ordinal`
      // — F6 review, 2026-10-09: a continuously numbered "Semester" column
      // or a year-of-study "Year" column read 2 as the spring of the second
      // year and 3 as the summer; the serial number before a code ("No.
      // Course Code …") is never one either). McMaster's legend is the only
      // key the parser has for a bare number: "TM: term in which the course
      // was taken".
      if (ordinal && /^[1-3]$/.test(c) && currentYear !== undefined) {
        const second = academicRange?.second ?? (currentSeason === 'fall' ? currentYear + 1 : currentYear);
        if (c === '1') { year = academicRange?.first ?? currentYear; season = 'fall'; }
        else if (c === '2') { year = second; season = 'spring'; }
        else { year = second; season = 'summer'; }
        continue;
      }
      const jp = /^(S|A)(?:1|2|1S2|1A2)?$/.exec(c);
      if (jp && /^(?:S1S2|A1A2|S1|S2|A1|A2)$/.test(c)) { season = jp[1] === 'S' ? 'spring' : 'fall'; continue; }
      const dk = /^([EF])(\d{2})$/.exec(c);
      if (dk) { year = 2000 + Number(dk[2]); season = dk[1] === 'E' ? 'fall' : 'spring'; continue; }
      // "2031 秋" (DGS 2026-12-06): the autumn — the fall — of that year; 春
      // the spring, 夏 the summer; 冬, the winter, sits where the spring does
      // (as a "Winter" header would).
      const zh = /^((?:19|20)\d{2})\s*([秋春夏冬])$/.exec(c);
      if (zh) { year = Number(zh[1]); season = zh[2] === '秋' ? 'fall' : zh[2] === '夏' ? 'summer' : 'spring'; continue; }
      // An academic year and its semester in one cell (DGS 2026-12-05):
      // "2018-2019-1", or written short, "18-19(1)" — the first semester is
      // the fall of the first year, the second the spring of the second, the
      // rule the CHESICC report's "2018-2019   1" follows (preTitleTerm); a
      // third names nothing the parser can place, so the row keeps no term.
      const ay = academicYearTermCell(c);
      if (ay) {
        if (ay.semester === 1) { year = ay.first; season = 'fall'; }
        else if (ay.semester === 2) { year = ay.first + 1; season = 'spring'; }
        continue;
      }
      const mx = /^((?:19|20)\d{2})-([12])$/.exec(c);
      if (mx) { year = mx[2] === '1' ? Number(mx[1]) - 1 : Number(mx[1]); season = mx[2] === '1' ? 'fall' : 'spring'; continue; }
      const co = /^((?:19|20)\d{2})-(10|20|19)$/.exec(c);
      if (co) { year = Number(co[1]); season = co[2] === '10' ? 'spring' : co[2] === '20' ? 'fall' : 'summer'; continue; }
      // Brazil's "1S/2022", "1º Sem/2019", "2022/1": the numbered half-year, in
      // calendar order.
      // An English ordinal after the half ("2nd Sem/2031") reads the same,
      // and the summer session between them, "Summer/2032" (DGS 2026-12-15),
      // is that year's summer as printed.
      const brSummer = /^summer\s*\/\s*((?:19|20)\d{2})$/i.exec(c);
      if (brSummer) { year = Number(brSummer[1]); season = 'summer'; continue; }
      const br = /^([12])\s*(?:[ºª°]|st|nd)?\s*(?:S|Sem\.?)?\s*\/\s*((?:19|20)\d{2})$/i.exec(c) ?? /^((?:19|20)\d{2})\s*\/\s*([12])$/.exec(c);
      if (br) { const half = /^[12]/.test(br[1]!) ? br[1]! : br[2]!; year = Number(/^[12]$/.test(br[1]!) ? br[2] : br[1]); season = half === '1' ? 'spring' : 'fall'; continue; }
      // A result date places the row only when no term header does (VTU's
      // "Announced on" is months after the semester).
      const sane = (d: string | undefined) => (d !== undefined && Number(d.slice(5, 7)) <= 12 ? d : undefined);
      // …and only when no term cell of the row named one (DGS 2026-12-06: an
      // exam date after a fall course's own term cell, in January, read the
      // row as the spring's).
      const date = year === undefined && (currentYear === undefined || !headerSeasonExplicit) ? (isoOrEuropeanDate(c, dayFirstDocument) ?? sane(dateOnLine(c))) : undefined;
      if (date) { const t = termOfDate(date); year = t.year; season = t.season; }
    }
    return { ...(year !== undefined ? { year } : {}), ...(season !== undefined ? { season } : {}) };
  };

  /** The course code at the start of a line's first (or second) cell —
   * case-insensitive, stopword-guarded. Returns the UPPERCASED code and the
   * rest of the line's tokens (original case, for the title). */
  /** A date cell that may open a row before the code (Peradeniya "27-Jun-19
   * GP101 English I A 3", 2026-09-26): dd-Mon-yy, dd/mm/yyyy, yyyy-mm-dd. */
  const LEAD_DATE_RE = /^(?:\d{1,2}[-/.][A-Za-z]{3}[-/.]\d{2,4}|\d{1,2}[-/.]\d{1,2}[-/.]\d{2,4}|\d{4}-\d{2}-\d{2})$/;
  /** Colleague prints the section in its own cell right after the code
   * ("CS-101   01   Intro to CS   3   A" — F3, 2026-10-09): a zero-padded
   * one- or two-digit first token before a wordy title is the section, never
   * a title word or the credits ("CS-101   01   Calculus 2   3   B" read
   * credits 2). A section glued to the number ("CS 240-01", "CS 105/01")
   * leaves its "-01" as the first token: dropped the same way (red-team
   * RT-093, 2026-12-10) — left there it closed the title before any title
   * word was read, so a title word such as the "C" of "Programming in C" was
   * taken for the grade. It is not read as part of the code. */
  /** Minerva's multi-term mark (F3, Batch B 2026-10-09): a Wingdings diamond
   * — a private-use glyph (U+F0B2) in the text layer — or a superscript
   * "²" when the font is missing, printed right after the course number
   * ("MATH 470J1 ²   001 Honours Research Project"). A lone symbol token
   * before the section or the title is the mark, dropped; a connector the
   * title may start with ("&", "/", "-") is left alone. */
  const MULTI_TERM_MARK_RE = /^(?:[\u00B2\u00B3\u00B9\u2070-\u2079\u2460-\u24FF\u25C6\u25C7\u25CA\u2662\u2666\u2756\u2727\u2726\u2605\u2606\u2022\u00B0\u2020\u2021\u00A7\u00B6]|[\uE000-\uF8FF])$/u;
  /** The mark as a SCAN reads it (OCR plan step 2.5, 2026-10-09): the engine
   * has no glyph for the diamond and prints "<>", "<~", "©" — or "2" for the
   * superscript. On an OCR line a first token of one to three characters
   * with no letter and at most one digit in it is that mark when the
   * zero-padded section and a wordy title follow it ("ECSE 458D1 <>   001
   * Capstone Design Project", "MATH 470J1 2   001   Honours Research
   * Project"): all three are the evidence, so a lone digit or symbol anywhere
   * else is read as before. */
  const OCR_MARK_RE = /^[^\p{L}\d]{0,3}\d?[^\p{L}\d]{0,3}$/u;
  const ocrMark = (raw: string[]): boolean =>
    ocrLines && raw.length >= 3 && raw[0]!.length <= 3 && OCR_MARK_RE.test(raw[0]!) && /^0\d{1,2}$/.test(raw[1]!) && /^[\p{L}]/u.test(raw[2]!) && /[\p{L}]{2}/u.test(raw[2]!);
  const dropSection = (raw: string[]): string[] => {
    const tokens = raw.length >= 2 && (MULTI_TERM_MARK_RE.test(raw[0]!) || ocrMark(raw)) ? raw.slice(1) : raw;
    return tokens.length >= 2 && (/^0\d{1,2}$/.test(tokens[0]!) || /^[-/]\d{1,3}[A-Z]?$/.test(tokens[0]!)) && /^[\p{L}]/u.test(tokens[1]!) && /[\p{L}]{2}/u.test(tokens[1]!) ? tokens.slice(1) : tokens;
  };
  /** `printed`: the code as the line prints it, case kept ("fot ta 12",
   * "cs 430"); `decimalCell`: a code of digits whose cell is a decimal
   * number ("3837.3635", "2430.24") — the two facts the scan-only junk-code
   * guard reads (OCR plan step 2.5, `ocrJunkCode`). */
  /** The cells after a row's code, without a short code in a cell of its own
   * before the title — a course attribute the header names no column for
   * ("x", "AC" in invented rows; DGS 2026-12-06: such a cell was read as the
   * title's first word) — when the header in force prints the title right
   * after the code. A level ("GR") is kept for the level reading. */
  const withoutAttributeCell = (cellsAfterCode: string[]): string[] => {
    if (!columnKinds) return cellsAfterCode;
    const titleAt = columnKinds.indexOf('title');
    if (titleAt < 1 || columnKinds.lastIndexOf('code', titleAt) !== titleAt - 1) return cellsAfterCode;
    const [first, cell, next] = cellsAfterCode;
    const attribute = first !== undefined && first.trim() === '' && cell !== undefined && next !== undefined && /^[A-Za-z]{1,4}$/.test(cell.trim()) && !/^(?:UG|UGRD|GR|GRAD)$/.test(cell.trim()) && /\p{L}{2}/u.test(next);
    return attribute ? [first, ...cellsAfterCode.slice(2)] : cellsAfterCode;
  };
  /** Whether the row's first word after the code is a level word ("UG") that
   * shares its cell with the title (an invented "UG Pond Topic …", DGS 2026-12-06):
   * a word of the title then, never the row's level, which a level column
   * prints in a cell of its own. */
  const levelWordInTitleCell = (cellsAfterCode: string[]): boolean => {
    const firstCell = cellsAfterCode.find((c) => c.trim() !== '')?.trim() ?? '';
    return /^(?:UG|UGRD|GR|GRAD)\s+\S/.test(firstCell);
  };
  /** The kinds of the columns the header in force puts before its code
   * (or title) column, when every one is a figure column and one is the
   * credits (`leadCode`); undefined for any other header. */
  const leadingFigureColumns = (): ColumnKind[] | undefined => {
    if (!columnKinds) return undefined;
    const at = columnKinds.findIndex((k) => k === 'code' || k === 'title');
    if (at < 1) return undefined;
    const before = columnKinds.slice(0, at);
    return before.every((k) => k === 'credits' || k === 'workload' || k === 'ects') && before.some((k) => k === 'credits' || k === 'ects') ? before : undefined;
  };
  const leadCode = (printedFlat: string): { code: string; tokens: string[]; date?: string; preCell?: string; printed: string; decimalCell?: true; titleFirst?: TitleFirstRow; levelInTitle?: true; leadCells?: Partial<Record<ColumnKind, string>> } | undefined => {
    // On a scan (DGS 2026-12-16, a ruled record whose rows are "Nº | Course
    // ID | Course title | …"): the engine runs a row's serial number into the
    // rule after it, or sets the two a single space apart ("1|XQA00003 |",
    // "11/XQA00003", "171XQC00004" for "17" and the rule, "1 XQA00003 |",
    // invented) — the serial is its own cell and the rule no part of the
    // code, as on a text layer ("1   XQA00003   …"). OCR lines only.
    // A quote mark the engine set before a row's code ("‘XQ 501000", invented;
    // DGS 2026-12-25: a photographed page's margin read as one) is no part
    // of it. OCR lines only.
    const flat = ocrLines ? printedFlat.replace(OCR_SERIAL_RULE_RE, (_m, serial: string | undefined) => (serial !== undefined ? `${serial}  ` : '')).replace(/^(\s*)[‘’'`"“”]+(?=\p{Lu})/u, '$1') : printedFlat;
    // A stray 1–2-letter security mark merged onto the row's start ("XK ITWS
    // 1882 …", 2026-09-05) is skipped when a real code follows it. Three
    // letters are a college prefix that belongs to the code — BU's "CAS CS
    // 505" (DGS 2026-09-20) — so the mark is now at most two letters.
    // "C S 50300" reads as "CS 50300" (DGS 2026-09-20; see joinSpacedSubject).
    // Rutgers' undergraduate layout (DGS 2026-10-14, read structure-only with
    // scripts/diagnose-transcript.mjs): the title first, then the code as three
    // number cells — school, subject, course — then the section, the credits,
    // the grade and sometimes a flag ("OPERATING SYSTEMS   01   198   416   01
    // 4.0   A"). Read before the stray-mark strip below, which took a short
    // title for a subject ("LAB II   01 …" read as course "LAB II 01"). The
    // code is Rutgers' own form, "01:198:416", as its official transcript
    // prints it (COLON_SUBJECT_RE); the section and anything after the grade
    // (a flag, or a summary box's text merged onto the line) are not read.
    // A form's revision stamp on the key page — its number, "REVISED" and the
    // month and year, the year split by the PDF's kerning ("100200   REVISED
    // 4 /20 30", invented; DGS 2026-12-06: such a stamp read as a course) —
    // is no course.
    if (/^\s*\S+\s+rev(?:ised|ision)?\.?\s+\d{1,2}\s*[/.-]\s*\d{2}\s*\d{0,2}\s*$/i.test(flat)) return undefined;
    const titleFirst = titleFirstNumericRow(joinSpacedSubject(flat).split(/\s{2,}/)) ?? titleFirstLetterCodeRow(joinSpacedSubject(flat).split(/\s{2,}/));
    if (titleFirst) return { code: titleFirst.code, tokens: tokensOf([titleFirst.title, titleFirst.credits, ...(titleFirst.grade ? [titleFirst.grade] : [])]), printed: titleFirst.code, titleFirst };
    const cells = joinSpacedSubject(flat).replace(/^[A-Z]{1,2}\s+(?=[A-Za-z]{2,10}(?: [A-Za-z]{1,4})?\s+\d)/, '').split(/\s{2,}/);
    // Credits printed BEFORE the code, under a header that puts its credits
    // (and workload) columns first (DGS 2026-12-16: a Brazilian record,
    // "CRED.   CH.   DISCIPLINA   …", its rows "4   60   XQ01234   Title …"):
    // the leading figures are those columns' cells, and the code follows
    // them. A box's rule read as a mark before them ("I", "|", "!", "\\")
    // is no cell. Fewer figures than columns (one cell unread, or two run
    // together) say nothing about which is which: the code is still found,
    // and no cell is read — never guessed.
    const before = leadingFigureColumns();
    if (before !== undefined) {
      const start = /^[|!\\/I]$/.test(cells[0] ?? '') && /^\d/.test(cells[1] ?? '') ? 1 : 0;
      let n = 0;
      while (n < before.length && /^\d{1,3}(?:[.,]\d{1,2})?$/.test(cells[start + n] ?? '')) n += 1;
      if (n > 0 && cells[start + n] !== undefined) {
        const rest = leadCode(cells.slice(start + n).join('  '));
        if (rest !== undefined && rest.titleFirst === undefined && rest.preCell === undefined) {
          const leadCells: Partial<Record<ColumnKind, string>> = {};
          if (n === before.length) before.forEach((kind, i) => { leadCells[kind] = cells[start + i]!; });
          // The title is the cell after the code (or the code cell's rest),
          // kept whole: such a record leaves a column after it empty on every
          // row ("…   QOV      OK", invented, its final-exam column blank), and the
          // header's fit, which fills what it can, read the title's last word
          // — "I", "2", a letter its OCR set apart — as the grade.
          const codeCell = cells[start + n]!;
          const codeRest = codeCell.slice(codeCell.toUpperCase().indexOf(rest.printed.toUpperCase()) + rest.printed.length).trim();
          const after = cells.slice(start + n + 1).map((c) => c.trim()).filter((c) => c !== '');
          let [titleCell, ...valueCells] = codeRest !== '' ? [codeRest, ...after] : after;
          // …except a grade word this record prints in its own cell on other
          // rows, run into the title by the text layer ("Title Words QOV   OK",
          // invented), when no cell after the title holds one: it is the grade.
          const lastWord = /\s(\p{Lu}{3,5})$/u.exec(titleCell ?? '')?.[1];
          if (titleCell !== undefined && lastWord !== undefined && leadGradeWords.has(lastWord) && !valueCells.some((c) => leadGradeWords.has(c))) {
            titleCell = titleCell.slice(0, -lastWord.length).trim();
            valueCells = [lastWord, ...valueCells];
          }
          const tokens = titleCell !== undefined && /\p{L}{2}/u.test(titleCell) && codeCell.toUpperCase().includes(rest.printed.toUpperCase()) ? [titleCell, ...tokensOf(valueCells)] : rest.tokens;
          return { ...rest, tokens, leadCells };
        }
      }
    }
    // Banner / PeopleSoft layouts print the subject and the number in SEPARATE
    // columns ("CS   455   Data Communication   3.00 A   12.00"; Western's
    // "COMPSCI   3331A Title …" keeps the title in the number's cell; Johns
    // Hopkins leads with a 2-letter division cell) — so the code spans two
    // adjacent cells, starting at the first or second cell (2026-09-05;
    // stopword-guarded like the rest).
    for (const i of [0, 1] as const) {
      const rawSubjectCell = cells[i];
      const numberCell = cells[i + 1];
      if (rawSubjectCell === undefined || numberCell === undefined || cells.length < i + 3) break;
      if (i === 1 && !/^[A-Za-z]{1,3}$/.test(cells[0]!) && !LEAD_DATE_RE.test(cells[0]!) && !TERM_CODE_CELL_RE.test(cells[0]!)) break; // only a short division/security cell, a date or a term code (F2) may precede
      const subjectCell = rawSubjectCell.replace(CROSS_LISTED_SUBJECT_RE, '').replace(SUBJECT_TRAILING_DASH_RE, '');
      const colonSubject = COLON_SUBJECT_RE.test(subjectCell);
      if (!colonSubject && (!SUBJECT_RE.test(subjectCell) || !subjectCase(subjectCell) || proseSubject(subjectCell))) continue;
      const num = NUMBER_RE.exec(numberCell);
      if (!num) continue;
      // A whole-number figure ("24.00") in the number's cell with nothing but
      // figures after it is a row of a credits summary — the credits by
      // grading option, "Letter   24.00   24.00 …" (invented figures; DGS
      // 2026-12-06: such a row read as a course "LETTER 24.00") — never a course.
      if (/^\d+\.0+$/.test(num[1]!) && num[2]!.trim() === '' && cells.slice(i + 2).every((c) => /^-?\d{1,4}(?:[.,]\d{1,3})?$/.test(c.trim()))) continue;
      const subject = subjectCell.toUpperCase();
      if (CODE_STOPWORDS_RE.test(subject.replace(/ /g, '')) || subject.split(' ').some((w) => TERM_WORD_RE.test(w))) continue; // a term word is never a subject (review 2026-10-09)
      // The one-letter middle of a two-word subject cell is a capital (F3).
      if (/^[A-Za-z]+ [A-Za-z]$/.test(subjectCell) && !/ [A-Z]$/.test(subjectCell)) continue;
      const restCells = withoutAttributeCell([num[2]!.trim().replace(/^[-–—]\s+/, ''), ...cells.slice(i + 2)]);
      const tokens = dropSection(tokensOf(restCells));
      if (looksLikeIdentifierLine(subject, tokens)) continue;
      const date = i === 1 && LEAD_DATE_RE.test(cells[0]!) ? cells[0] : undefined;
      return { code: colonSubject ? `${subject}${num[1]!}` : `${subject} ${num[1]!.toUpperCase()}`, tokens, ...(date ? { date } : {}), ...(i === 1 ? { preCell: cells[0] } : {}), printed: `${subjectCell} ${num[1]!}`, ...(levelWordInTitleCell(restCells) ? { levelInTitle: true as const } : {}) };
    }
    for (const idx of [0, 1] as const) {
      const cell = cells[idx];
      if (cell === undefined) break;
      if (idx === 1 && /[a-z]{3}/i.test(cells[0]!) && !LEAD_DATE_RE.test(cells[0]!) && !HALF_YEAR_TERM_CELL_RE.test(cells[0]!)) break; // wordy first cell → not a leading term/date
      // A half-year term cell is the row's term, never its code ("2 Sem/2031").
      if (idx === 0 && HALF_YEAR_TERM_CELL_RE.test(cell) && cells[1] !== undefined) continue;
      // A field's label before it ("ID:   123456789   OFFICE OF THE …",
      // 2026-12-09): the number is the field's value, never a course.
      if (idx === 1 && /^[A-Za-z][A-Za-z .#/-]*:$/.test(cells[0]!.trim())) break;
      // A term-code cell before a letter-led course code ("202310   CS 101   …",
      // F2 2026-10-09) is the row's term cell, not its code — while "202310
      // Advanced Topics   3   A" keeps the six-digit code as the course id.
      if (idx === 0 && TERM_CODE_CELL_RE.test(cell) && cells[1] !== undefined && /^[A-Z]/.test(LEAD_CODE_RE.exec(cells[1]!.toUpperCase())?.[1] ?? '')) continue;
      const m = LEAD_CODE_RE.exec(cell.toUpperCase());
      if (!m) continue;
      const code = m[1]!;
      // The one-letter middle of "ENG M 612" is printed as a capital; "Use a
      // 2019 edition" is prose (F3, 2026-10-09).
      if (/^[A-Z]{2,10} [A-Z] \d/.test(code) && !/^[A-Za-z]+ [A-Z] /.test(cell)) return undefined;
      // A bare year or a year range is not a course code: on its own it is a
      // term line; as a first cell ("2022/2023   052513   …", Politecnico di
      // Milano) the code may follow it (2026-09-26).
      if (/^(19|20)\d{2}(?:-(19|20)\d{2})?$/.test(code)) {
        if (idx === 0 && cells.length > 1 && /^(?:19|20)\d{2}(?:[-–/](?:19|20)?\d{2})?$/.test(cell)) continue;
        return undefined;
      }
      // "IAP 2023" — and, since the 2026-10-09 review of F3, "SEMESTRE I
      // 2019" / "SEMESTRE I 2019-2020": a code whose number is a bare year,
      // alone in its cell with nothing but a year range after it, is a term
      // heading, not a course.
      if (/^[A-Z]{2,10}(?: [A-Z]{1,4})? (19|20)\d{2}$/.test(code) && /^(?:[-–/](?:19|20)?\d{2})?$/.test(m[2]!.trim()) && cells.length === 1) return undefined;
      // A digit-led or mixed code must be followed by a title (letters), or it
      // is a number on a totals line.
      // The rest of the cell in its printed case (the match ran on the
      // upper-cased cell; the code is length-stable).
      const restText = [cell.slice(cell.length - m[2]!.length), ...cells.slice(idx + 1)].join(' ');
      if (DIGIT_LED_CODE_RE.test(code) && !/[\p{L}]{2}/u.test(restText)) return undefined;
      if (proseSubject(cell.slice(0, code.length).replace(/[^A-Za-z].*$/, ''))) return undefined;
      // …and that title is printed with a capital or in another script — a
      // number-only code before lowercase prose is a grade-point table
      // ("B+   3.333 per credit", Delaware's key, 2026-09-26).
      if (DIGIT_LED_CODE_RE.test(code) && !/[\p{Lu}]|[^\x00-\x7F]/u.test(restText)) return undefined;
      // A course-number RANGE from a key ("0000-0999 … 5000-5999 Master's",
      // UConn) and a number the line continues ("199719/98", NUS) are not codes.
      if (/^\d000-\d999$/.test(code)) return undefined;
      if (/^\d{5,10}$/.test(code) && cell[code.length] === '/') return undefined;
      // Every word of the subject is tested ("TERM GPA 12" is no course), and
      // a term word is never a subject (review 2026-10-09: F3's one-letter-
      // middle shape read the headings "SEMESTRE I 2019", "CICLO I 2019",
      // "PERIODO I 2019", "TRIMESTER I 2019" as course codes, and a line
      // leadCode accepts never opens a term — TERM_WORD_RE is the one list,
      // so a term word added there is refused here without a second edit).
      if (code.split(/[^A-Z]+/).some((w) => CODE_STOPWORDS_RE.test(w) || TERM_WORD_RE.test(w))) return undefined;
      if (!subjectCase(cell.slice(0, code.length).replace(/\d.*$/, ''))) return undefined; // "Chapter 3": prose, not a code
      const rest = cell.slice(cell.length - m[2]!.length); // same indices — toUpperCase is length-stable for these codes
      const restCells = withoutAttributeCell([rest, ...cells.slice(idx + 1)]);
      const tokens = dropSection(tokensOf(restCells));
      if (looksLikeIdentifierLine(code.replace(/[^A-Z]/g, ''), tokens)) return undefined;
      const date = idx === 1 && LEAD_DATE_RE.test(cells[0]!) ? cells[0] : undefined;
      // A code of digits whose cell goes on with a decimal part ("3837.3635":
      // the pattern took "3837" and left ".3635"), or a dotted code whose
      // decimals are all zeros ("15.000"), is a number in that cell.
      const decimalCell = /^[\d.\-]+$/.test(code) && (/^[.:]\d/.test(cell.slice(code.length)) || /^\d+\.0+$/.test(code));
      return { code, tokens, ...(date ? { date } : {}), ...(idx === 1 ? { preCell: cells[0] } : {}), printed: cell.slice(0, code.length), ...(decimalCell ? { decimalCell: true as const } : {}), ...(levelWordInTitleCell(restCells) ? { levelInTitle: true as const } : {}) };
    }
    return undefined;
  };

  /** A plain wordy line — no code, no numbers, no label — that can only be
   * a course title printed on its own line (ShanghaiTech, bilingual Chinese
   * transcripts, 2026-09-05). */
  const NOT_TITLE_RE = /[:]|\b(standing|total|totals|gpa|term|semester|page|program|plan|major|college|school|department|degree|credits?|hours|grade|course|title|record|continued|end of)\b/i;
  /** The first line of a title centred over its row (2026-12-09): a plain
   * line as `plainTitleLine` reads one, except that a colon inside it is the
   * title's own ("Sample Thinking: Shared Ideas", invented) — never a label's
   * ("Major: …", "Date of Entrance: …") nor a heading ending in one. */
  const LABEL_BEFORE_COLON_RE = /^(?:student|name|id|no\.?|number|major|minor|program(?:me)?|plan|college|school|department|faculty|degree|date|term|semester|year|gpa|credits?|total|status|level|class|sex|gender|birth|nationality|address|print(?:ed)?|issued?|page|remarks?|note)\b[^:]{0,30}:/i;
  const titleStartLine = (text: string | undefined): string | undefined => {
    if (text === undefined) return undefined;
    const t = text.replace(/\s+/g, ' ').trim();
    if (!/:/.test(t)) return plainTitleLine(t);
    if (/:\s*$/.test(t) || LABEL_BEFORE_COLON_RE.test(t)) return undefined;
    return plainTitleLine(t.replace(/:/g, '\u0000'))?.replace(/\u0000/g, ':');
  };
  const plainTitleLine = (text: string | undefined): string | undefined => {
    if (text === undefined) return undefined;
    const t = text.replace(/\s+/g, ' ').trim();
    if (t.length < 4 || t.length > 90 || /\d{2,}/.test(t) || NOT_TITLE_RE.test(t) || leadCode(t)) return undefined;
    if ((t.match(/[\p{L}]/gu) ?? []).length < 4) return undefined;
    return t;
  };

  // Banner's "TRANSFER CREDIT ACCEPTED BY THE INSTITUTION:" block lists courses
  // this university accepted from ANOTHER school (often the student's
  // bachelor's) until "INSTITUTION CREDIT:" opens the university's own record.
  // Those rows are not this university's courses — importing them here would
  // let undergraduate work masquerade as graduate transfer credit — so they are
  // skipped and counted (2026-09-05).
  // …and Minerva's "Credits/Exemptions" block (F5, 2026-10-09): "From: Dawson
  // College - 24 credits" then bare rows — a code and "EXC" or a credit
  // value, no title ("COMP   202   EXC", "MATH   140   3", "TRNS   XXX   6").
  // Those are exemptions from another school's work, skipped and counted like
  // the transfer rows; the block ends at the first full course row (title,
  // credits, grade) or the next term header.
  // …and, on a title-first record, a block of another school's credit that
  // names the school ('named', 2026-10-14 — "JIAO TONG UNIVERSITY-SHANGHAI",
  // then that school's own terms, "Fall   2017"; namedTransferStarts): it
  // holds only the equivalents' rows (no section, no grade), the coded
  // electives and bare term headers; it ends at "TOTAL TRANSFER …", the
  // record's own credit heading, a term header that names the record's own
  // division ("Fall   2019 SCHOOL OF ARTS AND SCIENCES"), or any other row.
  let transferBlock: 'banner' | 'table' | 'exemptions' | 'named' | 'away' | undefined;
  /** The lines naming the school a 'named' block's credit came from. */
  const namedStarts = namedTransferStarts(lines);
  /** …and, on a record whose own rows print a section, the equivalents and
   * coded electives without a grade are skipped outside any block too. */
  const sectionedRecord = sectionedTitleFirstRecord(lines);
  const EXEMPTIONS_HEADING_RE = /^\s*credits?\s*\/\s*exemptions?\b|^\s*exemptions?\s*(?:and|\/|&)\s*credits?\b/i;
  // Banner's "COURSES IN PROGRESS" section (public keys, 2026-09-26): its rows
  // print credits and no grade — they are in progress until the next term
  // header or section heading, as the Notre Dame parser reads its own.
  let inProgressBlock = false;
  /** The block was opened by a term header's own "IN PROGRESS" (item 14). */
  let inProgressByTermLine = false;
  /** Under a FALL/WINTER session header, the year it starts (item 14). */
  let fallWinterSession: number | undefined;
  const IN_PROGRESS_HEADING_RE = /^\s*(?:\*+\s*)?(?:courses?\s+in\s+progress|(?:work\s+)?in[- ]progress(?:\s+courses?)?)\b/i;
  const SECTION_HEADING_RE = /^\s*(?:\*+\s*)?(?:transcript\s+totals|total\s+institution|totals?\b|overall\b|cumulative\b|end\s+of\s+(?:transcript|record)|transfer\s+credit|degrees?\s+awarded|academic\s+standing)/i;
  let transferRowsSkipped = 0;
  // Level signals (2026-09-05, combined B.S.+M.S. / 4+1 transcripts): a
  // "Level:" / "Term Totals (Graduate)" / "College: Graduate School" line sets
  // the level of the rows that follow, as does a cell that is exactly the
  // level word ("Graduate   Units Attempted: …", a "Year of Study" table) or a
  // term header ending in it ("Fall Quarter 2029 Graduate"); a UG/GR cell
  // right after the course code sets one row's; a dated bachelor's conferral
  // splits the rest by term; a closing "GRADUATE SEMESTER TOTALS" line labels
  // the rows above it when nothing else did.
  type Level = NonNullable<ExternalCourseCandidate['level']>;
  const LEVEL_BLOCK_RE =
    /^(?:[a-z]+\s+)?level\s*:?\s*(undergraduate|undergrad|graduate)\b|^term\s+totals\s*\(?\s*(undergraduate|graduate)\b|^\(?(undergraduate|graduate)\)?$|^college\s*:?\s*(?:the\s+)?(graduate)\s+school\b|^(?:[-*]\s*)*(?:beginning\s+of\s+)?(undergraduate|graduate)\s+(?:academic\s+)?record\b/i;
  // (The record's opening line may be set between dashes, "- - - - -
  // Beginning of Graduate Record - - - - -" — DGS 2026-12-17.)
  const CELL_LEVEL_RE =
    /^(?:academic\s+)?career\s*:?\s*(undergraduate|graduate|postgraduate|masters?|doctoral)\b|^program(?:me)?\s*:?\s*(?:master'?s|doctoral|ph\.?d\.?|graduate|postgraduate)\s+(?:program(?:me)?|course|degree)|^(graduate|postgraduate)\s+student'?s?\s+(?:work\s+)?record\b|^(?:p[oó]s-gradua[çc][aã]o|posgrado|mestrado|maestr[ií]a|doutorado|doctorado)\b|^(?:fheq|scqf|nfq)?\s*level\s*:?\s*([4-8])\b/i;
  const LEVEL_TOTALS_RE = /\b(undergraduate|graduate)\s+(?:semester\s+)?totals\b/i;
  const ROW_LEVEL_RE = /^(UG|UGRD|GR|GRAD)$/;
  // "Undergrad" is Banner's short level name ("Level: Undergrad - …", an
  // Illinois record, DGS 2026-12-05).
  const levelWord = (w: string): Level => (/^undergrad(?:uate)?$/i.test(w) ? 'undergraduate' : 'graduate');
  let blockLevel: Level | undefined;
  /** `blockLevel` came from a numbered level ("Level 7"), which is as often a year of study. */
  let blockLevelNumbered = false;
  let retroLevel: Level | undefined;
  let bachelorsConferredOn: string | undefined;
  let bachelorsConferred: true | undefined;
  let bachelorsNamed = false; // a bachelor's is named at all — dated or not (2026-09-08)
  let recentDegreeDate: { date: string; at: number } | undefined; // a dated "Degree Completion Date:" line, in case the degree name follows
  /** The record's closing bachelor's lines and their dates
   * (closingBachelorsDate), and whether one was printed beside a forecast or
   * a status — which voids them all. */
  const closingBachelors: { date: string; at: number }[] = [];
  let closingVoided = false;
  /** The line of the last course row read — with a code, and without one
   * (CC15's rows, which go when any row has a code). */
  let lastCodedRowLine = -1;
  /** The line a coded row took as its title from under it (2026-12-05). */
  let titleLineTaken = -1;
  let lastCodelessRowLine = -1;
  /** A line next to `i` (blank and filler lines passed over) forecasts or
   * denies a degree: then `i`'s month and year are not its award. */
  const besideNotAwarded = (i: number): boolean => {
    const filled = (step: number): string | undefined => {
      for (let j = i + step; j >= 0 && j < lines.length; j += step) if (!EMPTY_FILLER_RE.test(lines[j]!)) return lines[j];
      return undefined;
    };
    return [filled(-1), filled(1)].some((l) => l !== undefined && (NOT_YET_RE.test(l) || NOT_AWARDED_RE.test(l) || NOT_CONFERRED_STATUS_RE.test(l) || NOT_COMPLETE_RE.test(l)));
  };
  const rowLevels: (Level | undefined)[] = [];
  /** The courses whose level is their block's numbered one. */
  const numberedLevel = new Set<ExternalCourseCandidate>();
  // Degrees (2026-09-05): a "Degrees Awarded" block makes the degree lines
  // under it conferred even without an award word on the line itself (USC,
  // Duke, Western); a "Degree and Date Conferred" table header does the same
  // for the line below it (Johns Hopkins).
  let degreeBlock = 0; // lines of a degrees-awarded block still to read
  let blockConferredGrad = false;
  type Lead = ReturnType<typeof leadCode>;
  /** Block and term tracking for one line: which transfer block the scan is
   * in, and the year, season and level the next course rows inherit. */
  /** The line trackTermAndTransfer just read was a term header — never a
   * code-less course row (CC15). */
  let termLineHere = false;
  /** A term header was read since the table's header line (DGS 2026-12-05):
   * a term line across the page heads BOTH halves of a side-by-side table —
   * "Fall Term 2030-2031" over two columns of that term's courses — so a
   * half-row takes it, as a row of a one-column table does. Cleared by a
   * header line that differs from the one in force (a page's repeated header
   * keeps it: the page may go on with the same term). */
  let termOverTable = false;
  /** The header line in force, as its cells — this document's own (the
   * module keeps `lastHeaderCells` from the last document read). */
  let headerInForce = '';
  /** CC16 (DGS 2026-10-09, Batch C): the terms a "1st Semester   2nd
   * Semester" line names over the columns of the table below it, placed in
   * the academic year in force — `null` where the parser cannot place one
   * (never a guess). Cleared by the next term header. */
  let semesterColumns: ({ year: number; season: Season } | null)[] | undefined;
  /** One cell of such a line: an ordinal and a term word, nothing else. */
  const SEMESTER_CELL_RE = /^(?:(?:1st|2nd|3rd|first|second|third)\s+(?:semester|term)|(?:semester|term)\s*[-:]?\s*(?:[1-3]|I{1,3}))$/i;
  /** A numbered semester of the academic year in force: of a two-year range
   * ("2018-2019"), the first is the fall of its first year, the second the
   * spring and a third the summer of its second (readTermLine's rule for
   * "2018-2019 First Semester"); anything else is not placed. */
  const placeSemester = (n: number): { year: number; season: Season } | null => {
    if (academicRange) return n === 1 ? { year: academicRange.first, season: 'fall' } : n === 2 ? { year: academicRange.second, season: 'spring' } : n === 3 ? { year: academicRange.second, season: 'summer' } : null;
    // A single-year academic year ("2022 Academic Year") is placed only by
    // the document's country calendar (TH02).
    if (academicYearAlone !== undefined) return calendarSemester(n, academicYearAlone) ?? null;
    return null;
  };
  /** The year of a single-year academic-year header in force ("2001
   * Academic Year", "Academic Year: 2022") — not a calendar year. */
  let academicYearAlone: number | undefined;
  const ACADEMIC_YEAR_ALONE_RE = /^(?:((?:19|20)\d{2})\s+academic\s+year|academic\s+year\s*:?\s*((?:19|20)\d{2}))$/i;
  const readSemesterColumns = (line: string): boolean => {
    const cells = line.replace(/\s{2,}/g, '  ').trim().split(/\s{2,}/);
    if (cells.length < 1 || cells.length > 2 || !cells.every((c) => SEMESTER_CELL_RE.test(c))) return false;
    semesterColumns = cells.map((c) => {
      const n = ordinalOf(c);
      return n === undefined ? null : placeSemester(n);
    });
    return true;
  };
  /** The totals lines read in full (DGS 2026-10-11, item 11) — the shapes
   * whose figures are unambiguous: Banner's labelled term line, "Ehrs: 6.00
   * GPA-Hrs: 6.00 QPts: 24.00 GPA: 4.00" (one school prints no colons, and
   * "Pts", 2026-12-23), under the term it closes, and its
   * "TOTAL INSTITUTION 25.00 21.00 78.03 3.72" (earned, GPA hours, quality
   * points, GPA) for the whole record. Nothing inside a transfer block (its
   * rows are not read as courses), nothing else on a guess. */
  const printedTotals: (PrintedTotals & { block?: number })[] = [];
  /** Which term block each row was read in (its index in `courses`), and the
   * current block — a new one at every term header — so a term's line names
   * exactly the rows above it. */
  const rowBlocks: number[] = [];
  let termBlock = 0;
  /** The term each term header set, by its line (DGS 2026-12-18): what the
   * scan's term-order pass reads (below the row loop). */
  const termHeadings = new Map<number, { year?: number; season?: Season }>();
  /** The line each coded row's values were read from (DGS 2026-12-07), for
   * `secondCopyRows`. Keyed on the row, so the passes that drop rows need
   * not keep it in step. */
  const rowLineOf = new Map<ExternalCourseCandidate, number>();
  /** The line the row loop stands at, for the rows without a course number (`lineOf`). */
  let lineNow = 0;
  /** "Graduate   Ehrs: 29.000 …", under "TRANSCRIPT TOTALS": a whole level's,
   * not those of the term above it (2026-12-24). */
  const LEVEL_EHRS_RE = /\b(?:undergraduate|graduate|professional|law|doctoral|master'?s?)\s+Ehrs\b/i;
  const readPrintedTotals = (flat: string): void => {
    if (transferBlock !== undefined) return;
    const n = (s: string): number => Number(s.replace(',', '.'));
    const banner = /\bEhrs:?\s*(\d+[.,]\d+)\s+GPA-?Hrs:?\s*(\d+[.,]\d+)\s+Q?Pts:?\s*(\d+[.,]\d+)\s+GPA:?\s*(\d+[.,]\d+)/i.exec(flat);
    if (banner) {
      if (!/\b(total|overall|cumulative)\b/i.test(flat) && !LEVEL_EHRS_RE.test(flat) && currentSeason !== undefined && currentYear !== undefined) {
        printedTotals.push({ scope: 'term', term: { season: currentSeason, year: currentYear }, earned: n(banner[1]!), gpaHours: n(banner[2]!), gpa: n(banner[4]!), block: termBlock });
      }
      return;
    }
    // The enrollment-code record's term line (`enrollmentCodeRows`): "Quarter
    // Total (Grad)   GPA 3.20   9.0   8.0 8.0 25.60" (invented) — attempted,
    // completed and GPA units, then points; the completed units are earned.
    const quarter = /^Quarter\s+Total(?:\s*\([^)]*\))?\s+GPA\s+(\d\.\d{2})\s+\d{1,3}\.\d\s+(\d{1,3}\.\d)\s+(\d{1,3}\.\d)\s*\d{1,4}\.\d{2}$/i.exec(flat.replace(/\s+/g, ' '));
    if (quarter && currentSeason !== undefined && currentYear !== undefined) {
      printedTotals.push({ scope: 'term', term: { season: currentSeason, year: currentYear }, earned: n(quarter[2]!), gpaHours: n(quarter[3]!), gpa: n(quarter[1]!), block: termBlock });
      return;
    }
    const institution = /^TOTAL\s+INSTITUTION\s+(\d+[.,]\d+)\s+(\d+[.,]\d+)\s+(\d+[.,]\d+)\s+(\d+[.,]\d+)\s*$/i.exec(flat);
    // Of the level in force: a record of two levels (a 4+1's) prints each
    // level's totals at its end (DGS 2026-12-05), matched with that level's rows.
    if (institution) printedTotals.push({ scope: 'overall', earned: n(institution[1]!), gpaHours: n(institution[2]!), gpa: n(institution[4]!), ...(blockLevel ? { level: blockLevel } : {}) });
  };
  const trackTermAndTransfer = (line: string): void => {
    // Transfer blocks: Banner's "TRANSFER CREDIT ACCEPTED BY …" until
    // "INSTITUTION CREDIT"; PeopleSoft's "Term  Course  Transfer Course …"
    // table (2026-09-05, a scanned community-college block) until the next
    // term header.
    if (TRANSFER_BANNER_RE.test(line)) transferBlock = 'banner';
    else if (TRANSFER_TABLE_RE.test(line)) transferBlock = 'table';
    else if (EXEMPTIONS_HEADING_RE.test(line)) transferBlock = 'exemptions';
    // PeopleSoft's block (public keys, 2026-09-26): a bare "Transfer Credits"
    // heading, "Transfer Credit from <school>", "Applied Toward … Program";
    // closed by "Course Trans GPA" / "Transfer Totals" or the next term header.
    else if (TRANSFER_PEOPLESOFT_RE.test(line)) transferBlock = 'table';
    else if (INSTITUTION_CREDIT_RE.test(line) || TRANSFER_END_RE.test(line) || TRANSFER_TOTALS_RE.test(line)) transferBlock = undefined;
    // …and the institution's own credit heading after it (CC15, Batch C
    // 2026-10-09): Evergreen's "TRANSFER CREDIT:" block ends at "EVERGREEN
    // CREDIT:" — a heading in capitals that names a credit other than a
    // transfer.
    else if (transferBlock !== undefined && OWN_CREDIT_HEADING_RE.test(line)) transferBlock = undefined;
    // A term spent at another school (DGS 2026-12-07, a summer program
    // abroad: "Leave them out"): its term header, then a line naming that
    // school and the dates in parentheses — "(EXU, 2029/07/02~2029/08/09)".
    // Its rows are that school's, left out as transfer credit is, until the
    // next term header.
    else if (termLineHere && awayTermLine(line)) transferBlock = 'away';
    // …and ends with the term's own totals, or at the next term header (below).
    else if (transferBlock === 'away' && AWAY_TERM_END_RE.test(line)) transferBlock = undefined;
    // Track the nearest term-ish header so course rows inherit its year.
    if (IN_PROGRESS_HEADING_RE.test(line)) inProgressBlock = true;
    else if (SECTION_HEADING_RE.test(line)) inProgressBlock = false;
    // Two semesters named side by side ("First Semester   Second Semester")
    // head the two halves of a CC16 table — not one term header.
    const semesterLine = readSemesterColumns(line);
    const twoColumns = semesterLine && semesterColumns!.length === 2;
    // One semester alone under a single-year academic year that the country
    // calendar places ("2022 Academic Year" / "1st Semester", TH02) is that
    // term's header.
    const lone = semesterLine && !twoColumns && academicYearAlone !== undefined ? semesterColumns![0] : null;
    // A labelled field ("Admit Term: Fall 2019", "Date Issued: …") is no term
    // header (withoutFieldCells, red-team RT-099).
    const termText = lone || twoColumns || codelessRowShape(line) ? undefined : withoutFieldCells(line);
    const term: TermRead | undefined = lone ? { ...lone, explicit: true } : termText === undefined ? undefined : readTermLine(termText);
    termLineHere = term !== undefined;
    if (termLineHere) termBlock += 1;
    if (termLineHere) termOverTable = true;
    // A term header that says so itself — UCLA's "SPRING QUARTER 2024   IN
    // PROGRESS" (item 14, 2026-10-11) — opens an in-progress block for its
    // rows; the next term header without the words ends one opened this way
    // (a "COURSES IN PROGRESS" section still ends only at a section heading).
    if (term !== undefined) {
      if (/\s{2,}in\s+progress\s*$/i.test(line)) {
        inProgressBlock = true;
        inProgressByTermLine = true;
      } else if (inProgressByTermLine) {
        inProgressBlock = false;
        inProgressByTermLine = false;
      }
    }
    if (term) semesterColumns = undefined;
    if (term && !lone) {
      const alone = ACADEMIC_YEAR_ALONE_RE.exec(line.replace(/\s+/g, ' ').trim());
      academicYearAlone = alone && term.season === undefined ? term.year : undefined;
    }
    if (term) {
      // (The in-progress section's own term line — "Term: Fall 2024" under
      // "COURSES IN PROGRESS" — does not end it; a section heading does.)
      if (transferBlock === 'table' || transferBlock === 'exemptions' || transferBlock === 'away') transferBlock = undefined; // the table ends at the next term header
      // A bare term header ends Banner's block too (2026-09-20) — one that
      // names an institution, or credit by examination (2026-12-04), is a
      // transfer term inside it.
      if (transferBlock === 'banner' && !namesTransferSource(line)) transferBlock = undefined;
      // A named block's own terms are bare ("Fall   2017"); the record's own
      // term line carries its division ("Fall   2019 SCHOOL OF ARTS AND
      // SCIENCES") — that one ends the block, one naming a university does not.
      if (transferBlock === 'named' && termLineNamesOwnDivision(line)) transferBlock = undefined;
      // A session inside the term in force (DGS 2026-12-06: a record printing
      // "Session: Regular ( <start> - <end> )" under each "Spring <years>"
      // header, whose rows then read with no season): a "Session:" line that
      // names no season, its dates in the year of a header that named one, is
      // part of that term — it ends a transfer block as a term line does
      // (above), but keeps the term.
      const sessionInTerm =
        term.season === undefined &&
        currentSeason !== undefined &&
        term.year === currentYear &&
        /^\s*session\s*:[^()]*\(\s*\d{1,2}\/\d{1,2}\/\d{4}\s*[-–]\s*\d{1,2}\/\d{1,2}\/\d{4}\s*\)\s*$/i.test(line);
      // A winter session printed after the fall of its own year (DGS
      // 2026-12-07: on a Korean record "Winter <year>" runs from December to
      // February, a short term outside the main semesters, after "Fall
      // <year>") sits with the spring it comes before, as a winter session
      // does (SPRING_RE) — the next year's. One after the previous year's fall
      // ("Fall 2030", then "Winter 2031", a quarter record) is its own year's.
      const winterAfterFall = term.season === 'spring' && /\bwinter\b/i.test(line) && currentSeason === 'fall' && currentYear === term.year;
      if (!sessionInTerm) {
        currentYear = term.dateLost ? undefined : winterAfterFall ? term.year + 1 : term.year;
        // A header that names no season ("Term 2234", a bare "Session:
        // 2018-2019") leaves the season open rather than keeping the previous
        // header's (2026-09-26 — BITS Pilani's fall rows inherited "Summer").
        currentSeason = term.dateLost ? undefined : term.season;
        headerSeasonExplicit = term.explicit === true;
      }
      // Western's "FALL/WINTER 2019-2020" session (item 14, 2026-10-11): its
      // rows say their own term in the course number's suffix (below).
      fallWinterSession = /\bfall\s*\/\s*winter\b/i.test(line) ? term.year : undefined;
      const suffix = LEVEL_SUFFIX_RE.exec(line.trim());
      if (suffix) {
        blockLevel = levelWord(suffix[1]!);
        blockLevelNumbered = false;
      }
    }
  };
  /** A term header, read (2026-09-26) from the year(s) it prints and the
   * season, ordinal, month range or calendar it names. Undefined when the
   * line is not one: no term word, no usable year, a course row, or a
   * prose line (long, unless its only digits are years and an ordinal). */
  interface TermRead {
    year: number;
    season?: Season;
    /** The season came from the header itself, not from an academic-year default. */
    explicit?: true;
    /** A term header whose dates the scan lost, on a record whose other such
     * headers print theirs (`datedLevelHeaders`, DGS 2026-12-10): its rows
     * take no year and no season — the student enters them. */
    dateLost?: true;
  }
  /** How many of the record's term headers name a level and a term AND print
   * that term's dates — "Level-3 Term-2 (April,2033-November, 2033)" (DGS
   * 2026-12-10). On such a record the session beside them is no calendar: a
   * university running behind its sessions teaches a session's terms a year or
   * more after the session's own years. */
  let datedLevels: number | undefined;
  const datedLevelHeaders = (): number => {
    datedLevels ??= lines.filter((l) => LEVEL_TERM_RE.test(l) && MONTH_YEAR_RE.test(l)).length;
    return datedLevels;
  };
  // The academic year of the last header that printed one (BUET prints
  // "Session: 2018-2019" once and "Level-1 Term-I" per term) and the highest
  // ordinal any term line uses (three terms in one year — UNSW — put the
  // second in the summer; two put it in the fall).
  let academicRange: { first: number; second: number } | undefined;
  // Whether the current header named a season, ordinal or month: a row's own
  // date wins over a header that only names the academic year (Politecnico
  // di Milano's exam dates under "Academic year 2022/2023").
  let headerSeasonExplicit = false;
  let ubcSessionYear: number | undefined;
  // "2019 Winter Session" is UBC's academic year only when its Term 1 / Term 2
  // lines with month ranges follow; at Toronto "2024 WINTER SESSION" is the
  // January–April term (2026-09-26).
  const ubcStyle = lines.some((l) => MONTH_RANGE_RE.test(l) && /\bterm\s*[12]\b/i.test(l));
  // Over the term headers only (red-team RT-111, 2026-12-10): a course title
  // ("Industry Project Part 3"), a print date ("Issued 3/2023") or a sentence
  // ("Results for Term 3 are published …") is no term line, and one of them
  // anywhere put every "Semester 2" in the summer. A header names a term — a
  // term word, Nepal's Year/Part, or the whole line Thailand's "1/2022" — is
  // no course row and no sentence, and prints a year or is short.
  const termHeaderLine = (l: string): boolean => {
    const t = l.replace(/\s+/g, ' ').trim();
    if (t.length >= 60 || /[.!?]$/.test(t) || leadCode(l.replace(/\s{2,}/g, '  ').trim()) !== undefined) return false;
    const named = TERM_WORD_RE.test(t) || YEAR_PART_RE.test(t) || /^(?:(?:semester|sem\.?|term)\s*)?[1-3]\s*[ºª°]?\s*(?:S|Sem\.?)?\s*\/\s*(?:19|20)\d{2}$/i.test(t);
    return named && (YEAR_RE.test(t) || t.length <= 25);
  };
  const maxOrdinal = Math.max(1, ...lines.filter(termHeaderLine).map((l) => ordinalOf(l) ?? 0).filter((n) => n < 4));
  const PAREN_DATES_RE = /\s*\((?=[^()]*\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4})[^()]*\)/g;
  /** The year a parenthesised date range places its term in (review
   * 2026-10-09): the year of the date the term starts on — or, for a spring,
   * summer or winter term whose range starts in the December before ("Winter
   * Term (12/01/2023-03/15/2024)" is the 2024 term), the year it ends in.
   * Four-digit years only: a two-digit year ("09/05/23") is not read. */
  const rangeYear = (paren: string | undefined, season: Season | undefined): number | undefined => {
    if (paren === undefined) return undefined;
    const years = [...paren.matchAll(/\b(?:\d{1,2}[/.-]\d{1,2}[/.-]((?:19|20)\d{2})|((?:19|20)\d{2})-\d{2}-\d{2})\b/g)].map((m) => Number(m[1] ?? m[2]));
    if (years.length === 0) return undefined;
    const first = years[0]!;
    const last = years[years.length - 1]!;
    return season !== undefined && season !== 'fall' && last === first + 1 ? last : first;
  };
  // TH02's table, COUNTRY_CALENDARS, sits at module level beside
  // `institutionHeading` (moved 2026-11-03): its eras are read before the
  // scan begins (`inCommonEra`).
  /** The country calendar this document is placed by: its country named in
   * the INSTITUTION's own heading (`institutionHeading`, review fix
   * 2026-10-10), and no term printed with its own month range anywhere (the
   * transcript's months win). */
  const countryCalendar: CountryCalendar | undefined = lines.some((l) => MONTH_RANGE_RE.test(l) && TERM_WORD_RE.test(l)) ? undefined : headingCountry(lines);
  /** A numbered semester of `academicYear` by the country's calendar. */
  const calendarSemester = (n: number, academicYear: number): { year: number; season: Season } | undefined => {
    const place = countryCalendar?.semesters[n as 1 | 2 | 3];
    return place ? { year: academicYear + place.yearOffset, season: place.season } : undefined;
  };
  /** The summer of a country calendar's academic year (DGS 2026-11-03,
   * question 6 (b): Thailand's "Summer Session 2022" falls in 2023 — "Move it
   * to 2023?" — "Yes"). A document that numbers its semesters within the
   * academic year ("First Semester 2022", "Second Semester 2022", "1/2022")
   * prints that same academic year on its summer, which the calendar places
   * after the second semester; a document that names every term by its
   * season ("Fall 2022", "Summer 2023") prints calendar years, and keeps
   * them. */
  const calendarSummer = countryCalendar === undefined || !lines.some((l) => /^\s*(?:(?:first|second|1st|2nd)\s+semester\b|semester\s*[-:]?\s*(?:[12]|I{1,2})\b|[12]\s*\/\s*(?:19|20)\d{2}(?:\s|$))/i.test(l))
    ? undefined
    : Object.values(countryCalendar.semesters).find((p) => p.season === 'summer');
  const readTermLine = (raw: string): TermRead | undefined => {
    // A season written short before the year, alone at the line's start —
    // "Spr 2031", "Sumr 2031" (DGS 2026-12-08, a two-career record) — is
    // that season; a course row is still none (the test below reads the line
    // as printed: "SUM 2031   Topics …" is a course).
    // …and PeopleSoft's two-letter code before the year, a line of its own in
    // capitals — "SP 2031", "FA 2031", "SU 2031", "WI 2031" (DGS 2026-12-16).
    const line = raw
      .replace(YEAR_HALF_TERM_LINE_RE, (_m, year: string, half: string) => `${half === '1' ? 'Spring' : 'Fall'} ${year}`)
      .replace(TWO_LETTER_TERM_LINE_RE, (_m, lead: string, short: string, rest: string) => `${lead}${TWO_LETTER_SEASONS[short]}${rest}`)
      .replace(SEASON_ABBREVIATION_RE, (_m, lead: string, short: string, rest: string) => `${lead}${SEASON_ABBREVIATIONS[short.toLowerCase()]}${rest}`);
    // A UK record's year of study over its rows (DGS 2026-12-17): "Programme
    // Year 2 <degree> <subject> 2031/32" — a whole academic
    // year, which opens in the fall (as "Academic year 2022-2023" does,
    // below): not explicit, a dated row may override it.
    const programmeYear = /^programme\s+year\s+[1-6]\b.*?\b((?:19|20)\d{2})\s*\/\s*(\d{2})\b/i.exec(line.replace(/\s+/g, ' ').trim());
    if (programmeYear && (Number(programmeYear[1]) + 1) % 100 === Number(programmeYear[2])) {
      const year = Number(programmeYear[1]);
      academicRange = { first: year, second: year + 1 };
      return { year, season: 'fall' };
    }
    if (!TERM_WORD_RE.test(line) && !WISE_RE.test(line) && !SOSE_RE.test(line) && !YEAR_PART_RE.test(line) && !SLASH_ORDINAL_RE.test(line) && !/\bsession\s*:/i.test(line)) return undefined;
    // A year whose last digit the PDF sets apart ("200 3   FULL YEAR", the
    // ANU sample, 2026-09-26) is joined back before anything reads it.
    // Workday's "2023 Fall Semester (09/05/2023-12/15/2023)" (F2, 2026-10-09):
    // the parenthesised date range is dropped before anything reads the
    // line — its "2023-12" read as an academic year 2023/2012 and put a
    // spring term in 2005. When that range holds the line's ONLY year
    // ("Fall Semester (09/05/2023-12/15/2023)", review 2026-10-09) the
    // term's year is the one its dates give (rangeYear) — dropping the
    // range left the rows beneath with no year at all.
    const joined = line.replace(/\s{2,}/g, ' ').trim().replace(/\b((?:19|20)\d) (\d)\b/g, '$1$2');
    const outside = joined.replace(PAREN_DATES_RE, '');
    const parenYear = YEAR_RE.test(outside) ? undefined : rangeYear(joined.match(PAREN_DATES_RE)?.[0], seasonHere(outside));
    const flat = parenYear === undefined ? outside : `${outside} ${parenYear}`.trim();
    // A course row never opens a term ("ENGL 2010   Intermediate Writing").
    if (leadCode(raw.replace(/\s{2,}/g, '  ').trim())) return undefined;
    // An honour or list named FOR an academic year ("<Name> Scholar for
    // Academic Year 2014-2015" under a "Spring 2015" header, an Illinois
    // record — DGS 2026-12-05) is a note about the year, not a term header:
    // read as one, it put the spring's rows in the fall.
    if (/\b(?:scholars?|dean'?s\s+list|honou?rs?|award|prize|fellows?(?:hip)?|merit|distinction)\b.*\bfor\s+(?:the\s+)?academic\s+year\b/i.test(flat)) return undefined;
    // A "Winter" term dated by its own range (item 14, 2026-10-11): Workday's
    // "2024-25 Winter Term 1 (09/03/2024-12/20/2024)" is UBC's Term 1, the
    // FALL of 2024 — its dates say so, while "Winter" and "2024-25" read as
    // the spring of 2025. A winter term starting August to December is that
    // fall; one starting in December is the next year's spring (a December–
    // March winter term, the review of F2); January to April, that spring.
    // Day-first when the document is.
    const winterRange = /\bwinter\b/i.test(outside) ? /(\d{1,2})[/.-](\d{1,2})[/.-]((?:19|20)\d{2})/.exec(joined.match(PAREN_DATES_RE)?.[0] ?? '') : null;
    if (winterRange) {
      const month = Number(dayFirstDocument ? winterRange[2] : winterRange[1]);
      const year = Number(winterRange[3]);
      if (month >= 8 && month <= 11) return { year, season: 'fall', explicit: true };
      if (month === 12) return { year: year + 1, season: 'spring', explicit: true };
      if (month >= 1 && month <= 4) return { year, season: 'spring', explicit: true };
    }
    // Long lines are prose — unless bilingual (the Latin half before a
    // separator decides) or made only of term words, years and an ordinal.
    const latin = flat.split(/\s+[/|]\s+/)[0]!;
    // JNTU's "B.Tech III Year I Semester (R18) Regular Examinations, November
    // 2021" is a header despite its length: a term word, a month or ordinal,
    // a year, and no other long number.
    const headerLike = latin.length < 120 && (ordinalOf(latin) !== undefined || MONTH_YEAR_RE.test(latin) || MONTH_RANGE_RE.test(latin)) && !/\d{5,}/.test(latin);
    if (latin.length >= 60 && !headerLike && !/^[A-Za-z .,()':/-]*(?:19|20)\d{2}[A-Za-z .,()':/-]*$/.test(latin.replace(/\b(?:I{1,3}|IV|[1-4])\b/g, ' '))) return undefined;
    // UBC's "2019 Winter Session" is the academic year, its Term 1 the fall
    // and Term 2 the spring; "winter" must not read as a season there.
    const ubc = ubcStyle ? (/^((?:19|20)\d{2})\s+winter\s+session\b/i.exec(flat) ?? /\bwinter\s+session\s+((?:19|20)\d{2})\b/i.exec(flat)) : null;
    if (ubc) {
      ubcSessionYear = Number(ubc[1]);
      academicRange = { first: ubcSessionYear, second: ubcSessionYear + 1 };
      return { year: ubcSessionYear };
    }
    // Uniandes' "Periodo 2019-10" (first semester), "-20" (second), "-19" (summer).
    const periodo = /^per[ií]odo\s+((?:19|20)\d{2})-(10|20|19)\b/i.exec(flat);
    if (periodo) return { year: Number(periodo[1]), season: periodo[2] === '10' ? 'spring' : periodo[2] === '20' ? 'fall' : 'summer', explicit: true };
    const monthRange = MONTH_RANGE_RE.exec(flat);
    if (monthRange) {
      // The range's middle month places it: Jul–Nov (IIT Madras) is the fall,
      // Jan–Apr the spring, May–Jul the summer.
      const monthNo = (m: string) => ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'].indexOf(m.slice(0, 3).toLowerCase()) + 1;
      const from = monthNo(monthRange[1]!);
      const to = monthNo(/[-–—]\s*([a-z]{3})/i.exec(monthRange[0])?.[1] ?? monthRange[1]!);
      const mid = (from + (to < from ? to + 12 : to)) / 2;
      const season: Season = mid < 5 ? 'spring' : mid < 8 ? 'summer' : 'fall';
      return { year: Number(monthRange[2]), season, explicit: true };
    }
    // An examination month names the term (VTU "Examination: December 2021 /
    // January 2022", Anna "Month & Year of Exam: NOV/DEC 2015"): the FIRST
    // month and the year beside it — December is the fall's exam.
    const monthYear = MONTH_YEAR_RE.exec(flat);
    if (monthYear && !FALL_RE.test(flat) && !SUMMER_RE.test(flat) && !/\bspring\b/i.test(flat)) {
      const m = monthYear[1]!.toLowerCase();
      // An EXAMINATION month is the end of its term: India's odd semester sits
      // its exams in November–January, the even one in April–August.
      const exam = /\bexam/i.test(flat);
      const season: Season = exam
        ? /^(nov|dec|jan|feb)/.test(m) ? 'fall' : 'spring'
        : /^(jan|feb|mar|apr|may)/.test(m) ? 'spring' : /^(jun|jul)/.test(m) ? 'summer' : 'fall';
      return { year: Number(monthYear[2]), season, explicit: true };
    }
    // A level's term header without the dates the record's other such headers
    // print ("Session 2031-32   Level-4 Term", DGS 2026-12-10: a skewed scan
    // split "-2 (<month>,<year>-<month>, <year>)" off onto a line of its own)
    // lost them to the scan: the session beside it is no calendar on such a
    // record, so the term is unread — never the session's fall, nor its
    // spring for a Term-2.
    if (LEVEL_TERM_RE.test(flat) && datedLevelHeaders() >= 2) {
      const session = ACADEMIC_YEAR_RE.exec(flat) ?? YEAR_RE.exec(flat);
      return { year: session ? Number(session[1]) : 0, dateLost: true };
    }
    // Years: Gregorian first; a Gregorian year in parentheses or marked G.C. /
    // A.D. beats an Ethiopian or Nepali year beside it; a Solar Hijri year
    // (1397–1398) converts — Iran's first semester starts in September of
    // year + 621, its second in February of year + 622.
    const hint = GREGORIAN_HINT_RE.exec(flat);
    let year: number | undefined = hint ? Number(hint[1] ?? hint[2]) : undefined;
    // The hinted year may itself be a range ("(2019/20 G.C.)").
    let range = hint ? ACADEMIC_YEAR_RE.exec(hint[0]) : ACADEMIC_YEAR_RE.exec(flat);
    if (year === undefined && range) year = Number(range[1]);
    if (year === undefined) {
      const y = YEAR_RE.exec(flat);
      if (y) year = Number(y[1]);
    }
    let hijri = false;
    if (year === undefined) {
      const h = SOLAR_HIJRI_YEAR_RE.exec(flat);
      if (h) {
        hijri = true;
        year = Number(h[1]) + 621;
        const hr = /\b(13[5-9]\d|14[0-2]\d)\s*[-–/]\s*(13[5-9]\d|14[0-2]\d|\d{2})\b/.exec(flat);
        if (hr) range = [hr[0], hr[1]!, hr[2]!] as unknown as RegExpExecArray;
      }
    }
    const ordinal = ordinalOf(flat);
    if (year === undefined && currentYear !== undefined && flat.length <= 30 && !/\d/.test(flat)) {
      // A term line with no year of its own — "SECOND SEMESTER", "Summer
      // Session" — under a header that printed one (the ANU sample prints
      // "2005   FIRST SEMESTER" once, then "SECOND SEMESTER"; 2026-09-26).
      // One season word exactly; an ordinal alone falls in calendar order.
      const seasonWords = (flat.match(/\b(?:fall|spring|summer|autumn|winter)\b/gi) ?? []).length;
      const alone = seasonWords === 1 ? seasonHere(flat) : undefined;
      if (alone !== undefined) return { year: currentYear, season: alone, explicit: true };
      if (ordinal !== undefined && seasonWords === 0 && !/\blevel\b/i.test(flat)) {
        if (maxOrdinal >= 3) return { year: currentYear, season: ordinal === 1 ? 'spring' : ordinal === 2 ? 'summer' : 'fall', explicit: true };
        return { year: currentYear, season: ordinal === 1 ? 'spring' : ordinal === 2 ? 'fall' : 'summer', explicit: true };
      }
    }
    if (year === undefined) {
      // "Level-1 Term-I" under an earlier "Session: 2018-2019" (BUET): the
      // session is the admission year; Level N is N − 1 years on.
      if (ordinal === undefined || academicRange === undefined) return undefined;
      const level = /\blevel\s*[-:]?\s*([1-6])\b/i.exec(flat);
      const offset = level ? Number(level[1]) - 1 : 0;
      return { year: (ordinal === 1 ? academicRange.first : academicRange.second) + offset, season: ordinal === 1 ? 'fall' : ordinal === 2 ? 'spring' : 'summer', explicit: true };
    }
    const secondYear = (r: RegExpExecArray): number => {
      const raw = r[2]!;
      const n = raw.length === 4 ? Number(raw) : Number(String(r[1]).slice(0, 2) + raw);
      return hijri ? n + 621 : n;
    };
    if (range) academicRange = { first: year, second: secondYear(range) };
    else if (!ordinal || !/\bsession\b/i.test(flat)) academicRange = undefined;
    const wpi = WPI_TERM_RE.exec(line);
    if (wpi) return { year, season: /^[AB]$/i.test(wpi[1]!) ? 'fall' : 'spring', explicit: true };
    const season = seasonHere(ubcStyle ? flat.replace(/winter\s+session/i, '') : flat);
    if (season !== undefined) {
      // "Spring 2023-2024", "Sommersemester 2023", "Second Semester 1397-1398":
      // the spring and summer belong to the range's second year.
      if (range && season !== 'fall') return { year: secondYear(range), season, explicit: true };
      // Thailand's "Summer Session 2022" is the summer of academic year 2022,
      // June–July 2023 (`calendarSummer`) — unless the line prints a month.
      if (season === 'summer' && calendarSummer !== undefined && !MONTH_YEAR_RE.test(flat)) return { year: year + calendarSummer.yearOffset, season, explicit: true };
      return { year, season, explicit: true };
    }
    if (ordinal === undefined && range && /\b(academic\s+year|session|year)\b/i.test(flat)) return { year, season: 'fall' }; // a whole academic year (KU Leuven "Academic year 2022-2023"): it opens in the fall — not explicit, a dated row may override it
    if (ordinal !== undefined) {
      // Semesters numbered through the whole program — Tribhuvan's "Semester:
      // III" and "Semester: IV" under "Academic Year: 2081/082 B.S.
      // (2024/2025 A.D.)" (item 14, 2026-10-11) — alternate: an odd one is
      // its academic year's first (the fall), an even one its second (the
      // spring). Only "semester" says so; a third TERM or trimester is still
      // the year's summer.
      // …but a semester numbered inside a named year of study ("2nd Academic
      // Year (Semester 3)(<years>)", DGS 2026-12-05) is that year's own:
      // the third is its summer.
      if (range && ordinal === 3 && /\b(?:1st|2nd|3rd|4th|5th|first|second|third|fourth|fifth)\s+academic\s+year\b/i.test(flat)) return { year: secondYear(range), season: 'summer' };
      if (range && ordinal >= 3 && /\bsem(?:ester)?\b/i.test(flat) && !/\btrimester\b/i.test(flat)) return ordinal % 2 === 1 ? { year, season: 'fall' } : { year: secondYear(range), season: 'spring' };
      if (range) return ordinal === 1 ? { year, season: 'fall' } : ordinal === 2 ? { year: secondYear(range), season: 'spring' } : { year: secondYear(range), season: 'summer' };
      // One calendar year, numbered terms: in calendar order — the first is
      // the spring, the last the fall, a middle one the summer (UNSW's three
      // terms) — unless the document's country numbers them in its academic
      // year (TH02, above: Thailand's "First Semester 2022" is August–December).
      const byCountry = calendarSemester(ordinal, year);
      if (byCountry) return { ...byCountry, explicit: true };
      if (ubcSessionYear !== undefined && year === ubcSessionYear) return ordinal === 1 ? { year, season: 'fall' } : { year: year + 1, season: 'spring' };
      if (maxOrdinal >= 3) return { year, season: ordinal === 1 ? 'spring' : ordinal === 2 ? 'summer' : 'fall', explicit: true };
      return { year, season: ordinal === 1 ? 'spring' : ordinal === 2 ? 'fall' : 'summer', explicit: true };
    }
    return { year };
  };
  /** Level markers on one line. True when the line was only a marker and is
   * done with. */
  const readLevelMarkers = (flat: string, lead: Lead): boolean => {
    // A level named in one cell of a wider line (HKUST "Career: Postgraduate",
    // CU Boulder "Academic Career: Graduate", "Program: Master's Program",
    // "GRADUATE STUDENT'S WORK RECORD", Brazil's "PÓS-GRADUAÇÃO", the UK's
    // "FHEQ Level 7") — public transcript keys, 2026-09-26.
    if (!lead) {
      for (const cell of flat.split(/\s{2,}/)) {
        const m = CELL_LEVEL_RE.exec(cell.trim());
        if (m) {
          const word = (m[1] ?? m[2] ?? m[3] ?? '').toLowerCase();
          blockLevel = /^(undergraduate|bachelor|graduação|grado|licenciatura|[456])$/.test(word) ? 'undergraduate' : 'graduate';
          blockLevelNumbered = m[3] !== undefined;
          break;
        }
      }
    }
    const levelBlock = LEVEL_BLOCK_RE.exec(flat);
    if (levelBlock && !/\d{2,}/.test(flat.slice(0, 12))) {
      const word = levelBlock.slice(1).find((g) => g !== undefined) ?? '';
      blockLevel = levelWord(word);
      blockLevelNumbered = false;
      return true;
    }
    const levelCell = flat.split(/\s{2,}/).find((c) => LEVEL_ALONE_RE.test(c.trim()));
    if (levelCell && !lead) {
      blockLevel = levelWord(levelCell.trim());
      blockLevelNumbered = false;
      if (LEVEL_ALONE_RE.test(flat)) return true;
    }
    const totalsLevel = LEVEL_TOTALS_RE.exec(flat);
    if (totalsLevel) retroLevel = levelWord(totalsLevel[1]!);
    return false;
  };
  /** Degree lines: the degrees-awarded block, a graduate conferral, and the
   * bachelor's name and date (which may sit on a nearby line). */
  const readDegreeSignals = (flat: string, lead: Lead, lineIndex: number): void => {
    // Degrees awarded.
    if (DEGREES_AWARDED_HEADING_RE.test(flat) && !DEGREE_NAME_RE.test(flat)) {
      degreeBlock = 6;
    } else if (
      DEGREE_CONFERRED_HEADER_RE.test(flat) &&
      !DEGREE_NAME_RE.test(flat) &&
      // Either laid out in columns, or a heading and nothing else on the line
      // (Johns Hopkins prints "JHU Degree and Date Conferred" as one run,
      // 2026-09-08).
      (flat.split(/\s{2,}/).length >= 2 || DEGREE_CONFERRED_HEADER_ALONE_RE.test(flat))
    ) {
      degreeBlock = 2; // a table header: the values follow on the next line(s)
    }
    const namesDegree = namesDegreeIn(flat) && !NOT_AWARDED_RE.test(flat);
    // "Master of Science" / "Major: … Status: IN PROGRESS - NOT CONFERRED":
    // the status line under a bare degree name in the block (2026-09-20).
    const notConferred =
      NOT_CONFERRED_STATUS_RE.test(flat) || (degreeBlock > 0 && !CONFER_RE.test(flat) && NOT_CONFERRED_STATUS_RE.test(lines[lineIndex + 1] ?? ''));
    // Ladok's degree certificate line (item 14, 2026-10-11): "Degree of
    // Master of Science (120 credits) … Date of issue: 2025-06-27" — a degree
    // ISSUED on that date. Only on a line that opens "Degree of" and dates the
    // issue itself: a transcript's own "Date of Issue" header is no award.
    const issuedDegree = /^degree\s+of\s+/i.test(flat) && /\bdate\s+of\s+issue\s*:?\s*\d{4}-\d{2}-\d{2}\b/i.test(flat);
    const conferredHere = namesDegree && (saysConferred(flat) || degreeBlock > 0 || issuedDegree) && !NOT_YET_RE.test(flat) && !NOT_COMPLETE_RE.test(flat) && !notConferred;
    // The record's closing degree line (closingBachelorsDate, DGS
    // 2026-10-15), read after the record, below. One with a line beside it
    // that forecasts or denies the degree ("Degree Sought   Anticipated
    // Graduation" above, "Status: NOT CONFERRED" below) voids them all —
    // an earlier "… May 2018" must not stand in for it (re-review of the fix).
    if (!lead) {
      const closing = closingBachelorsDate(flat);
      if (closing !== undefined) {
        if (besideNotAwarded(lineIndex)) closingVoided = true;
        else closingBachelors.push({ date: closing, at: lineIndex });
      }
    }
    if (degreeBlock > 0 && !lead) degreeBlock -= 1;
    if (conferredHere && gradDegreeIn(flat)) blockConferredGrad = true;
    // Named, not necessarily conferred: "Degree Sought: Bachelor of Science"
    // still says this record covers an undergraduate degree.
    if (namesDegree && bachelorsIn(flat)) bachelorsNamed = true;
    // A dated degree line without a degree name ("Degree Completion Date:
    // 05/17/2024") is remembered: the degree name may follow it.
    if (!namesDegree && DEGREE_DATE_LINE_RE.test(flat) && !NOT_YET_RE.test(flat)) {
      const d = dateAfterLabel(flat, dayFirstDocument);
      if (d !== undefined) recentDegreeDate = { date: d, at: lineIndex };
    }
    if (namesDegree && bachelorsIn(flat) && !NOT_COMPLETE_RE.test(flat) && bachelorsConferredOn === undefined) {
      // The bachelor's date (2026-09-05; widened 2026-09-06, late evening):
      // on the degree line itself when it says conferred/awarded (or sits in a
      // degrees-awarded block); else on a labelled line within the next six
      // ("Degree Date:", "Degree Completion Date:", "Conferral Date:", "Date
      // Conferred:", "Graduation Date:", "Awarded:") — stopping at a course
      // row or at the NEXT degree's name, so a master's date is never taken;
      // else on such a line up to two lines before the name. A forecast
      // ("Expected graduation: May 2027") never counts. (A record's closing
      // line of only the degree and its month and year is read after the
      // record, when none of these dated it — closingBachelorsDate.)
      if (conferredHere) {
        bachelorsConferred = true;
        // A separate award-date column can follow an enrollment date and a
        // degree name. If the date cell is unreadable, the earlier date
        // belongs to a different column.
        const awardCell = /(?:^|\s{2,})date\s+conferred\b/i.exec(flat);
        const conferralText = awardCell ? flat.slice(awardCell.index) : flat;
        bachelorsConferredOn = dateAfterLabel(conferralText, dayFirstDocument) ?? looseDateOnLine(conferralText);
      }
      for (let k = 1; k <= 6 && bachelorsConferredOn === undefined; k++) {
        const later = lines[lineIndex + k];
        if (later === undefined || leadCode(later.replace(/\s{2,}/g, '  ').trim()) || gradDegreeNameIn(later)) break;
        if (DEGREE_DATE_LINE_RE.test(later) && !NOT_YET_RE.test(later)) bachelorsConferredOn = dateAfterLabel(later, dayFirstDocument);
        // A bare "Date:" right under "Degree Completed: Bachelor of Science"
        // is that degree's date (UMass Amherst, DGS 2026-09-13) — but only
        // when the degree line itself said completed/conferred/awarded, so a
        // "Date:" elsewhere in a block is never mistaken for it.
        else if (conferredHere && /^\s*date\s*:/i.test(later) && !NOT_YET_RE.test(later)) bachelorsConferredOn = (dayFirstDocument ? isoOrEuropeanDate(later, true) : undefined) ?? saneDate(dateOnLine(later));
      }
      if (bachelorsConferredOn === undefined && recentDegreeDate !== undefined && lineIndex - recentDegreeDate.at <= 2) bachelorsConferredOn = recentDegreeDate.date;
    }
  };
  /** One course row, when the line is one. Returns the index of the last line
   * consumed (a continuation or title line may be taken with the row). */
  const PROGRAM_TITLE_RE = /^(?:bachelor|master|doctor)s?(?:'s)?\s+(?:of|in)\b|^(?:graduate|postgraduate|advanced)\s+(?:diploma|certificate)\b|^(?:diploma|certificate|associate)\s+(?:of|in)\b|^(?:licenciatura|maestr[ií]a|mestrado|doutorado|doctorado)\s+(?:en|em)\b/i;
  const PROSE_WORD_RE = /^(?:is|are|was|were|be|been|shall|must|may|will|can|has|have|had|does|do|not|if|which|that|this|these|those|than|then|when|where|there|their|they|he|she|it|its|we|you|our|your|who|whom|whose|as|such|so|also|only|each|every|per|at|by|from|into|upon|about|after|before|during|until|while|because|provided|unless|otherwise|however|thus|therefore|hence|whereas|within|without|would|should|could|might|should)$/;
  const courseLikeTitle = (parts: readonly string[]): boolean => {
    if (parts.length === 0) return true;
    const text = parts.join(' ');
    if (PROGRAM_TITLE_RE.test(text)) return false;
    if (text.includes('@')) return false;
    if (/,$/.test(text)) return false;
    const words = parts.map((w) => w.replace(/[^\p{L}]/gu, ''));
    if (parts.length >= 6 && new Set(words.filter((w) => PROSE_WORD_RE.test(w))).size >= 2) return false;
    return true;
  };
  // ---------------------------------------------------------------------
  // Code-less rows — CC15 (DGS 2026-10-09, transcript accuracy program,
  // Batch C: code-less transcripts "are IMPORTED with an empty required
  // course-id box the student fills before the row can be added; the course
  // stays 'not yet reviewed by the DGS' until an ExternalCourses match").
  // Chinese and Egyptian statements, the CHESICC verification report and
  // Evergreen's narrative record print course NAMES and no course numbers.
  // Such a row is pushed with `courseId: ''` and `codeMissing: true` — never
  // a made-up number — and only from two shapes that carry their own
  // evidence; a document that prints a course number on any row keeps none
  // of them (filtered after the loop): there a line without a code is a
  // total, a remark or another school's credit, not a course.
  // ---------------------------------------------------------------------
  /** Code-less rows pushed, and transfer-block lines of that shape skipped —
   * both dropped when the document turns out to print course numbers. */
  let codelessSkipped = 0;
  /** A title cell that is a label, a total or a sentence, never a course. */
  const NOT_COURSE_TITLE_RE = /[:@]|\b(?:totals?|subtotal|gpa|cgpa|sgpa|average|cumulative|earned|attempted|credits?|hours|units|points|semester|term|page|report|date)\b/i;
  /** An academic-year cell ("2018-2019", "2021/2022"). */
  const ACADEMIC_YEAR_CELL_RE = /^((?:19|20)\d{2})\s*[-–/]\s*((?:19|20)?\d{2})$/;
  /** The term the cells BEFORE a code-less row's title name: the CHESICC
   * report's "2018-2019   1" — an academic year and the number of its
   * semester under a "Semester" header word — is the first (fall 2018) or
   * second (spring 2019) semester of that year, the rule readTermLine
   * applies to "2018-2019 First Semester"; a third number, or a number with
   * no academic year beside it, names nothing the parser can place. */
  const preTitleTerm = (cells: string[], headers: string[]): { year?: number; season?: Season } | undefined => {
    let range: { first: number; second: number } | undefined;
    let ordinal: string | undefined;
    const rest: string[] = [];
    cells.forEach((c, i) => {
      const r = ACADEMIC_YEAR_CELL_RE.exec(c);
      if (r) {
        const first = Number(r[1]);
        const second = r[2]!.length === 4 ? Number(r[2]) : Number(r[1]!.slice(0, 2) + r[2]);
        if (second === first + 1) range = { first, second };
        return;
      }
      if (/^[1-3]$/.test(c) && /^(?:semester|term|semestre|sem)$/i.test((headers[i] ?? '').replace(/\s*\(.*\)\s*$/, ''))) {
        ordinal = c;
        return;
      }
      rest.push(c);
    });
    if (range && ordinal === '1') return { year: range.first, season: 'fall' };
    if (range && ordinal === '2') return { year: range.second, season: 'spring' };
    const t = rowTermOf(rest);
    return t.year !== undefined ? t : undefined;
  };
  /** Push one code-less course row. */
  const pushCodeless = (row: Omit<ExternalCourseCandidate, 'courseId' | 'codeMissing'>, level: Level | undefined): void => {
    courses.push({ courseId: '', codeMissing: true, ...row });
    lineOf.set(courses[courses.length - 1]!, lineNow);
    rowLevels.push(level ?? blockLevel);
    if (level === undefined && blockLevelNumbered) numberedLevel.add(courses[courses.length - 1]!);
    rowBlocks.push(termBlock);
  };
  /** A course-type column printed BEFORE a code-less table's title (DGS
   * 2026-12-07, a record whose header reads "Type   Course Title   Credits
   * Grade", three such tables side by side on each page): its cell is the
   * course's category, a short code in capitals or one word — or blank on a
   * row the record prints without one. Only a header cell that says so
   * ("Type", "Course Type", "Category") makes the column; any other cell
   * before the title still keeps a line from being read as a code-less row. */
  const TYPE_HEADER_RE = /^(?:course\s*)?(?:type|category)$/i;
  const TYPE_CELL_RE = /^(?:[A-Z]{1,4}|\p{Lu}\p{Ll}{2,15})$/u;
  const typeColumn = (kinds: ColumnKind[], headers: string[], i: number): boolean => kinds[i] === 'flag' && TYPE_HEADER_RE.test((headers[i] ?? '').replace(/\s*\(.*\)\s*$/, '').trim());
  /** On a scan, the credits and grade cells of a code-less row with the
   * engine's letter-for-digit and plus misreadings put right
   * (`ocrCellCorrection`: "Bt" is B+, "AO" is A0) — only a cell that is no
   * value as read and is one corrected; the cells are matched to their
   * columns from the end, where a row with its type cell blank lines up too.
   * A text layer's cells come back as they are. */
  const ocrGradeCells = (cells: string[], kinds: ColumnKind[] | undefined, headers: string[]): string[] => {
    if (!ocrLines || !kinds) return cells;
    let out = cells;
    for (let j = 1; j <= Math.min(cells.length, kinds.length); j++) {
      const kind = kinds[kinds.length - j];
      const c = cells[cells.length - j]!.trim();
      // …and a credit value of 1 read as the letter or bar it looks like (DGS
      // 2026-12-09, a ruled grid read cell by cell): a credits cell holds no letter.
      const fix = ocrCellCorrection(c) ?? (kind === 'credits' && /^[lI|]$/.test(c) ? '1' : undefined);
      if (fix === undefined) continue;
      const fixes = kind === 'grade' ? mapGrade(c, legend) === undefined && mapGrade(fix, legend) !== undefined : kind === 'credits' ? asCreditsWide(c) === undefined && asCreditsWide(fix) !== undefined : false;
      if (!fixes || headers.length !== kinds.length) continue;
      if (out === cells) out = [...cells];
      out[cells.length - j] = fix;
    }
    return out;
  };
  /** Shape 1 — a table whose header names a title column and no code column
   * (Nankai's "COURSE NAME   CREDIT   RESULT   COURSE TYPE", the CHESICC
   * report's "Academic Year   Semester   Course Name   Credit   Score   Course
   * Type", Cairo's "Subject   Full Mark   Marks Obtained   Grade"): a line
   * whose cells line up with the header's columns ONE FOR ONE, each cell
   * fitting its column — a wordy title, a credit value or a grade where the
   * header says so. A line that does not line up (a totals line, a
   * label/value line, a sentence, a row of another table) is no row.
   * `kinds` / `headers` default to the header in force; the side-by-side
   * reader (CC16) passes one group's. True when a row was read. */
  const codelessFit = (cells: string[], kinds: ColumnKind[] | undefined, headers: string[]): { titleAt: number; titleTokens: string[]; post: ColumnKind[]; cells: string[] } | undefined => {
    if (!kinds) return undefined;
    const titleAt = kinds.indexOf('title');
    if (titleAt < 0 || kinds.includes('code')) return undefined;
    const pre = kinds.slice(0, titleAt);
    const post = kinds.slice(titleAt + 1);
    if (pre.some((k, i) => k !== 'term' && k !== 'serial' && !typeColumn(kinds, headers, i))) return undefined;
    if (post.some((k) => k === 'code' || k === 'serial' || k === 'title')) return undefined;
    // A row printed with its type cell blank (DGS 2026-12-07) is one cell
    // short: the blank is the type's.
    const typeAt = pre.findIndex((_, i) => typeColumn(kinds, headers, i));
    if (typeAt >= 0 && cells.length === kinds.length - 1) cells = [...cells.slice(0, typeAt), '', ...cells.slice(typeAt)];
    if (cells.length !== kinds.length) return undefined;
    const title = cells[titleAt]!.trim();
    const titleTokens = title.split(/\s+/);
    // A title starts with a letter or a parenthesis — or with a full stop
    // right before a letter, as a product name may (DGS 2026-12-05).
    if (!/^(?:[\p{L}(]|\.\p{L})/u.test(title) || (title.match(/[\p{L}]/gu) ?? []).length < 4 || title.length > (ocrLines && post.includes('credits') && (post.includes('grade') || post.includes('mark')) ? 150 : 90)) return undefined;
    // Under a type column a title may hold one colon between words ("Harbour
    // Rhetoric: Signals and Tides", DGS 2026-12-07) — a label's colon has no
    // type code before it.
    const guarded = typeAt >= 0 && /^[^:@]*\p{L}: \p{L}[^:@]*$/u.test(title) ? title.replace(': ', ' ') : title;
    if (NOT_COURSE_TITLE_RE.test(guarded) || TOTALS_LINE_RE.test(title) || leadCode(title) || !courseLikeTitle(titleTokens)) return undefined;
    // Every other cell fits its column (a printed placeholder fits any).
    for (let i = 0; i < kinds.length; i++) {
      if (i === titleAt) continue;
      const c = cells[i]!.trim();
      const kind = kinds[i]!;
      if (PLACEHOLDER_TOKEN_RE.test(c)) continue;
      const ok =
        i < titleAt && typeColumn(kinds, headers, i) ? c === '' || TYPE_CELL_RE.test(c)
        : kind === 'serial' ? /^\d{1,3}\.?$/.test(c)
        : kind === 'term' ? ACADEMIC_YEAR_CELL_RE.test(c) || fits('term', c, headers[i]) || c === '/'
        : kind === 'credits' || kind === 'ects' || kind === 'attempted' || kind === 'earned' ? asCreditsWide(c) !== undefined
        : kind === 'grade' ? gradeLike(c)
        : kind === 'mark' ? fits('mark', c) || gradeLike(c)
        : kind === 'flag' ? fits('flag', c) || /^[\p{L}][\p{L} .&/'-]*$/u.test(c)
        : fits(kind, c, headers[i]);
      if (!ok) return undefined;
    }
    return { titleAt, titleTokens, post, cells };
  };
  /** A line the header in force reads as a code-less course row — never a
   * term header, whatever season word its title holds ("2019-2020   2
   * Summer Practice   2.0   85"). */
  /** CC16 (DGS 2026-10-09, Batch C): a header whose cells are the same
   * group printed twice — SJTU's "Course   Credits   Score   Course   Credits
   * Score", two semesters side by side — is one table per half: the group's
   * own kinds and header words, read once per header. */
  let sideBySideFor: string[] | undefined;
  let sideBySideGroup: { kinds: ColumnKind[]; headers: string[] } | undefined;
  const sideBySide = (): { kinds: ColumnKind[]; headers: string[] } | undefined => {
    if (sideBySideFor === lastHeaderCells) return sideBySideGroup;
    sideBySideFor = lastHeaderCells;
    sideBySideGroup = undefined;
    const n = lastHeaderCells.length;
    if (columnKinds === undefined || n < 4) return undefined;
    const same = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase();
    // The second group begins where the first group's first two names come
    // again — exactly half-way on a printed header; on a scan's the second
    // copy's words may merge or drop (2026-12-09: "Course   Category
    // Credit   Score   Course   Category   Credit Score"), so its every cell
    // need only begin with the first copy's word.
    let half = n % 2 === 0 && lastHeaderCells.slice(0, n / 2).every((c, i) => same(c, lastHeaderCells[n / 2 + i]!)) ? n / 2 : -1;
    if (half < 0 && ocrLines) {
      const again = lastHeaderCells.findIndex((c, i) => i >= 2 && same(c, lastHeaderCells[0]!) && same(lastHeaderCells[i + 1] ?? '', lastHeaderCells[1] ?? ''));
      const firstWord = (c: string): string => c.trim().split(/\s+/)[0]!.toLowerCase();
      if (again > 0 && lastHeaderCells.slice(again).every((c, i) => i < again && firstWord(c) === firstWord(lastHeaderCells[i]!))) half = again;
    }
    if (half < 0) return undefined;
    const left = lastHeaderCells.slice(0, half);
    // readColumnHeader keeps the cells it read in lastHeaderCells: the
    // table's own header stays the one in force.
    const saved = lastHeaderCells;
    const kinds = readColumnHeader(left.join('   '));
    const headers = lastHeaderCells;
    lastHeaderCells = saved;
    sideBySideGroup = kinds !== undefined && kinds.length === half ? { kinds, headers } : undefined;
    return sideBySideGroup;
  };
  /** The cells of a line, by group: both halves of a side-by-side row, or
   * one group's cells — whose side the text cannot tell. */
  const sideBySideHalves = (cells: string[], group: { kinds: ColumnKind[] }): { cells: string[]; side?: 0 | 1 }[] => {
    const k = group.kinds.length;
    if (cells.length === 2 * k) return [{ cells: cells.slice(0, k), side: 0 }, { cells: cells.slice(k), side: 1 }];
    return cells.length === k ? [{ cells }] : [];
  };
  const codelessRowShape = (line: string): boolean => {
    const cells = line.replace(/\s{2,}/g, '  ').trim().split(/\s{2,}/);
    const group = sideBySide();
    if (group) return sideBySideHalves(cells, group).some((h) => codelessFit(h.cells, group.kinds, group.headers) !== undefined);
    return codelessFit(cells, columnKinds, lastHeaderCells) !== undefined;
  };
  const readCodelessCells = (cells: string[], lineIndex: number, kinds: ColumnKind[] | undefined = columnKinds, headers: string[] = lastHeaderCells, term?: { year?: number; season?: Season } | null): boolean => {
    let corrected = ocrGradeCells(cells, kinds, headers);
    // …and a credit value whose decimal point the scan lost ("55" for 5.5,
    // "15" for 1.5, under a credits column): the half-credit it was, shown
    // beside the scan's reading with the row flagged, as a corrected cell is.
    const creditsFromEnd = kinds ? kinds.length - kinds.lastIndexOf('credits') : 0;
    if (ocrLines && kinds?.includes('credits') && /^[1-9]5$/.test(corrected[corrected.length - creditsFromEnd]?.trim() ?? '')) {
      corrected = [...corrected];
      const at = corrected.length - creditsFromEnd;
      corrected[at] = `${corrected[at]!.trim()[0]}.5`;
    }
    const fit = codelessFit(corrected, kinds, headers);
    if (!fit) return false;
    const { titleAt, titleTokens, post } = fit;
    // The scan's own reading of each cell put right, shown beside the value
    // with the row flagged (Batch C answer (4), 2026-10-09).
    const ocrRead: { credits?: string; grade?: string } = {};
    for (let j = 1; corrected !== cells && j <= cells.length; j++) {
      if (corrected[corrected.length - j] === cells[cells.length - j]) continue;
      const kind = kinds![kinds!.length - j];
      if (kind === 'grade') ocrRead.grade = cells[cells.length - j]!.trim();
      else if (kind === 'credits') ocrRead.credits = cells[cells.length - j]!.trim();
    }
    const corrections = ocrRead.grade !== undefined || ocrRead.credits !== undefined;
    cells = fit.cells;
    const values = cells.slice(titleAt + 1).map((c) => (PLACEHOLDER_TOKEN_RE.test(c.trim()) ? undefined : c.trim()));
    const into: RowScan = { titleParts: [] };
    const mapped = readMappedValues(post, headers.slice(titleAt + 1), values, titleTokens, {}, into);
    if (!mapped) return false; // neither a credit value nor a grade
    if (transferBlock !== undefined) {
      codelessSkipped += 1;
      return true;
    }
    if (inProgressBlock && into.grade === undefined && into.rawGrade === undefined) into.grade = 'IP';
    const rowTerm = mapped.year !== undefined || mapped.season !== undefined ? mapped : (term ?? preTitleTerm(cells.slice(0, titleAt), headers.slice(0, titleAt)));
    const confidence = confidences?.[lineIndex];
    const oddCredits = confidences !== undefined && into.credits !== undefined && (into.credits * 2) % 1 !== 0;
    // `term === null`: the side-by-side reader cannot tell which term a
    // half-row belongs to — the term stays blank for the student.
    const year = term === null ? undefined : (rowTerm?.year ?? currentYear);
    const season = term === null ? undefined : rowTerm?.year !== undefined || rowTerm?.season !== undefined ? rowTerm?.season : currentSeason;
    pushCodeless(
      {
        title: sliceWhole(into.titleParts.join(' '), ocrLines ? 150 : 90),
        credits: into.credits,
        grade: into.grade,
        rawGrade: into.rawGrade,
        year,
        season,
        lowConfidence: (confidence !== undefined && confidence < OCR_CONFIDENCE_FLOOR) || oddCredits || corrections ? true : undefined,
        ...(corrections ? { ocrRead } : {}),
        ...(ocrLines ? { sourceLines: { from: lineIndex, to: lineIndex } } : {}),
      },
      mapped.level,
    );
    return true;
  };
  /** Shape 2 — Evergreen's credit breakdown: a program line (start and end
   * month, its credits, its title — "09/2004   06/2005   44   Introduction
   * to Natural Science") followed by lines "13 - General Chemistry with
   * Laboratory", "*6 - Organic Chemistry with Laboratory" (the asterisk marks
   * upper-division credit) whose credits add up EXACTLY to the program's.
   * Those lines are the courses — credits from the leading number, no grade
   * (Evergreen writes narrative evaluations), the term the program started
   * in — and the program line is their total, not a row. A list that does
   * not add up is read as nothing. Returns the last line consumed. */
  const PROGRAM_LINE_RE = /^(\d{1,2})\/((?:19|20)\d{2})\s{2,}\d{1,2}\/(?:19|20)\d{2}\s{2,}(\d{1,3}(?:\.\d{1,2})?)\s{2,}(\p{L}.*)$/u;
  const BREAKDOWN_LINE_RE = /^\*?\s*(\d{1,2}(?:\.\d{1,2})?)\s+[-–]\s+(\p{L}.*)$/u;
  const readCreditBreakdown = (flat: string, lineIndex: number): number | undefined => {
    const program = PROGRAM_LINE_RE.exec(flat);
    if (!program || Number(program[1]) < 1 || Number(program[1]) > 12) return undefined;
    const parts: { credits: number; title: string; at: number }[] = [];
    for (let j = lineIndex + 1; j < lines.length; j++) {
      const m = BREAKDOWN_LINE_RE.exec(lines[j]!.replace(/\s+/g, ' ').trim());
      if (!m) break;
      const title = m[2]!.trim();
      if (!courseLikeTitle(title.split(' ')) || NOT_COURSE_TITLE_RE.test(title)) break;
      parts.push({ credits: Number(m[1]), title, at: j });
    }
    const total = Number(program[3]);
    const sum = parts.reduce((n, p) => n + p.credits, 0);
    if (parts.length === 0 || Math.abs(sum - total) > 0.001) return undefined;
    const last = parts[parts.length - 1]!.at;
    if (transferBlock !== undefined) {
      codelessSkipped += parts.length;
      return last;
    }
    const start = termOfDate(`${program[2]}-${program[1]!.padStart(2, '0')}-15`);
    for (const p of parts) {
      const confidence = confidences?.[p.at];
      pushCodeless({ title: sliceWhole(p.title, 90), credits: p.credits, year: start.year, season: start.season, lowConfidence: confidence !== undefined && confidence < OCR_CONFIDENCE_FLOOR ? true : undefined, ...(ocrLines ? { sourceLines: { from: p.at, to: p.at } } : {}) }, undefined);
    }
    return last;
  };
  /** A line with no course code: one of the two code-less shapes, or nothing.
   * Returns the index of the last line consumed. */
  /** A scan's code-less row put back in its cells (2026-12-09, a ruled grid
   * read by OCR): a stray mark cell at its end ("i", ":") goes, a credit
   * value and a mark the engine joined with one space ("55 86", "15 B") are
   * two cells, and a title loses the junk of a misread numeral at its end
   * ("@)") and a stray quote at its start. Read lines only. */
  const ocrRowCells = (flatLine: string): string[] => {
    let cells = flatLine.split(/\s{2,}/);
    if (!ocrLines) return cells;
    // …only after a cell that is already the row's mark or grade ("81   i"):
    // after a credit value a lone letter is the grade ("2   s").
    while (cells.length > 2 && /^[^A-Z0-9]$/.test(cells[cells.length - 1]!.trim()) && /^(?:\d{2,3}(?:[.,]\d+)?|[A-F][+-]?)$/.test(cells[cells.length - 2]!.trim())) cells.pop();
    cells = cells.flatMap((c) => {
      const two = /^(\d{1,3}(?:[.,]\d)?)\s+(\d{1,3}(?:[.,]\d+)?|[A-F][+-]?|P)$/.exec(c.trim());
      return two ? [two[1]!, two[2]!] : [c];
    });
    cells[0] = cells[0]!.replace(/^["“”'‘’]+/, '').replace(/\s+[^\p{L}\d\s]{1,3}$/u, '');
    return cells;
  };
  const readCodelessRow = (line: string, flat: string, lineIndex: number): number => {
    if (termLineHere) return lineIndex;
    const breakdown = readCreditBreakdown(flat, lineIndex);
    if (breakdown !== undefined) return breakdown;
    // CC16: a side-by-side table splits each row at its second group; the
    // left half is read under the first term the semester line names, the
    // right half under the second. A line with one group's cells is a course
    // of either column — the text does not say which — so its term is left
    // blank for the student (null), never guessed.
    const group = sideBySide();
    if (group) {
      const wrapped = readWrappedHalf(ocrRowCells(flat), lineIndex, group);
      if (wrapped !== undefined) return wrapped;
      for (const half of sideBySideHalves(ocrRowCells(flat), group)) {
        // A term line across the page since the header heads both halves
        // (DGS 2026-12-05): the term in force, whichever side.
        const term = half.side !== undefined && semesterColumns?.length === 2 ? semesterColumns[half.side]! : termOverTable ? undefined : null;
        readCodelessCells(half.cells, lineIndex, group.kinds, group.headers, term);
      }
      return lineIndex;
    }
    const cells = ocrRowCells(flat);
    const before = courses.length;
    if (readCodelessCells(cells, lineIndex)) {
      // The English title on the line under a Chinese title, the grade's
      // English word in a cell after it where the grade is a word (DGS
      // 2026-12-06) — or that word alone, under a course whose title is
      // English already.
      const below = courses.length > before ? englishLineBelow(lines[lineIndex + 1]) : undefined;
      if (below !== undefined) {
        const row = courses[courses.length - 1]!;
        if (below.title !== undefined && /\p{Script=Han}/u.test(row.title ?? '')) {
          row.title = sliceWhole(below.title, 150);
          return lineIndex + 1;
        }
        if (below.title === undefined) return lineIndex + 1;
      }
      // An English title too long for its line goes on under it, before the
      // next bilingual block's Chinese title (DGS 2026-12-05).
      const tail = halfTitleFragment(lines[lineIndex + 1]);
      const next = (lines[lineIndex + 2] ?? '').trim();
      if (courses.length > before && tail !== undefined && !/\p{Script=Han}/u.test(tail) && (next === '' || /^\p{Script=Han}/u.test(next)) && /\p{Script=Han}/u.test(lines[lineIndex - 1] ?? '')) {
        const row = courses[courses.length - 1]!;
        row.title = sliceWhole(`${row.title ?? ''} ${tail}`.trim(), 150);
        return lineIndex + 1;
      }
      // A title in three lines, its middle on the row's own line.
      const around = courses.length > before ? titleAroundRow(lineIndex) : undefined;
      if (around !== undefined) {
        const row = courses[courses.length - 1]!;
        row.title = sliceWhole(`${around.above} ${row.title ?? ''} ${around.below}`.replace(/\s+/g, ' ').trim(), 150);
        if (row.sourceLines) row.sourceLines = { from: lineIndex - 1, to: lineIndex + 1 };
        return lineIndex + 1;
      }
      return lineIndex;
    }
    return readWrappedCodeless(cells, lineIndex) ?? lineIndex;
  };
  /** Whether the values of the table in force are CENTRED on their titles:
   * somewhere in the record a line of values alone sits between two halves
   * of a title (`readWrappedCodeless`). Asked once per header. */
  let centredFor: string | undefined;
  let centred = false;
  const centredValues = (): boolean => {
    if (centredFor === headerInForce) return centred;
    centredFor = headerInForce;
    centred = lines.some((l, j) => valuesOnly(l) !== undefined && halfTitleFragment(lines[j - 1]) !== undefined && halfTitleFragment(lines[j + 1]) !== undefined);
    return centred;
  };
  /** The other two lines of a title printed in THREE lines around its values
   * (DGS 2026-12-07, a record whose values are centred on their titles: a
   * two-line title's values sit on a line of their own between its halves, a
   * three-line title's beside its middle line). Only under a type column, on
   * a record whose values are centred, and only with both: the line above,
   * which no row before took, and the line below, which is not the first half
   * of the next wrapped row. Undefined otherwise — the row keeps its own line. */
  const titleAroundRow = (i: number): { above: string; below: string } | undefined => {
    if ((columnKinds?.indexOf('title') ?? 0) <= 0 || i - 1 <= lastCodelessRowLine) return undefined;
    const above = halfTitleFragment(lines[i - 1]);
    const below = halfTitleFragment(lines[i + 1]);
    if (above === undefined || below === undefined || valuesOnly(lines[i + 2]) !== undefined) return undefined;
    return centredValues() ? { above, below } : undefined;
  };
  /** The line under a code-less row (DGS 2026-12-06, a graduate record that
   * prints each course as its title and values, then its English title): the
   * English title, with the grade's English word in a cell after it or not;
   * `{}` when the line is that word alone; undefined for any other line. */
  const ENGLISH_GRADE_WORD_RE = /^(?:excellen(?:t|ce)|very\s+good|good|fine|fair|medium|average|pass(?:ed)?|fail(?:ed)?|poor|(?:un)?satisfactory|(?:un)?qualified)$/i;
  const englishLineBelow = (raw: string | undefined): { title?: string } | undefined => {
    if (raw === undefined || /\p{Script=Han}/u.test(raw)) return undefined;
    const cells = raw.trim().split(/\s{2,}/).filter((c) => c !== '');
    if (cells.length === 1 && ENGLISH_GRADE_WORD_RE.test(cells[0]!)) return {};
    if (cells.length < 1 || cells.length > 2 || (cells.length === 2 && !ENGLISH_GRADE_WORD_RE.test(cells[1]!))) return undefined;
    const t = cells[0]!.replace(/\s+/g, ' ').trim();
    if ((t.match(/\p{L}/gu) ?? []).length < 4 || t.length > 150 || !/^[\p{L}(（]/u.test(t)) return undefined;
    if (/\d[.,]\d/.test(t) || TOTALS_LINE_RE.test(t) || leadCode(t) || readTermLine(t) !== undefined) return undefined;
    return { title: t };
  };
  /** The term a half-row of a side-by-side table is read under: its own
   * column's semester, the term line across the page since the header, or —
   * neither — none (`null`), for the student. */
  const halfTerm = (side: 0 | 1 | undefined): { year: number; season: Season } | null | undefined =>
    side !== undefined && semesterColumns?.length === 2 ? semesterColumns[side]! : termOverTable ? undefined : null;
  /** A line that is part of a wrapped half-row's title (DGS 2026-12-05): one
   * cell, four letters at least, no figure, never a term line, a totals line
   * or a course code. Looser than `titleFragment`: these titles print colons
   * ("…the unknown：Invented …", "…imaginary science:") and may begin with the
   * transcript's own "？" for a space. */
  const halfTitleFragment = (raw: string | undefined): string | undefined => {
    if (raw === undefined || /\S\s{2,}\S/.test(raw.trim())) return undefined;
    const t = raw.replace(/\s+/g, ' ').trim();
    if ((t.match(/\p{L}/gu) ?? []).length < 4 || t.length > 90 || !/^[\p{L}(（？]/u.test(t)) return undefined;
    if (/\d[.,]\d|@/.test(t) || TOTALS_LINE_RE.test(t) || leadCode(t) || readTermLine(t) !== undefined) return undefined;
    if (/\b(?:totals?|subtotal|gpa|cgpa|average|cumulative|earned|attempted|credits?|page|date|signature|stamp)\b/i.test(t)) return undefined;
    return t;
  };
  /** The two ways a line of a side-by-side table holds a half-row whose title
   * wrapped (DGS 2026-12-05): one group's whole row and the other group's
   * values alone — left whole and right values, or left values and right
   * whole. Undefined for any other line, and where both readings fit. */
  const wrappedHalfSplit = (cells: string[], group: { kinds: ColumnKind[]; headers: string[] }): { values: string[]; whole: string[]; valuesSide: 0 | 1 } | undefined => {
    const k = group.kinds.length;
    if (cells.length !== 2 * k - 1 || group.kinds[0] !== 'title') return undefined;
    const fitsWhole = (c: string[]) => codelessFit(c, group.kinds, group.headers) !== undefined;
    const fitsValues = (c: string[]) => codelessFit(['Title', ...c], group.kinds, group.headers) !== undefined;
    const right = fitsWhole(cells.slice(0, k)) && fitsValues(cells.slice(k));
    const left = fitsValues(cells.slice(0, k - 1)) && fitsWhole(cells.slice(k - 1));
    if (right === left) return undefined;
    return right ? { whole: cells.slice(0, k), values: cells.slice(k), valuesSide: 1 } : { values: cells.slice(0, k - 1), whole: cells.slice(k - 1), valuesSide: 0 };
  };
  /** A half-row whose title is too long for its cell, in a side-by-side table
   * (DGS 2026-12-05, a code-less record of two columns per page): the title
   * wraps AROUND its values — a line above, the values on the line they share
   * with the other column's row, one or two lines below — the shape
   * `readWrappedCodeless` reads in a one-column table. Both half-rows are read
   * in reading order, the wrapped one titled by the fragments above and
   * below; a fragment right above another such line is that row's, not this
   * one's. No fragment at all, and the line is no row. Returns the last line
   * consumed, or undefined. */
  const readWrappedHalf = (cells: string[], lineIndex: number, group: { kinds: ColumnKind[]; headers: string[] }): number | undefined => {
    const split = wrappedHalfSplit(cells, group);
    if (split === undefined) return undefined;
    const holdsWrapped = (raw: string | undefined) => raw !== undefined && wrappedHalfSplit(raw.replace(/\s{2,}/g, '  ').trim().split(/\s{2,}/), group) !== undefined;
    const above = halfTitleFragment(lines[lineIndex - 1]);
    const below: string[] = [];
    let last = lineIndex;
    for (let j = lineIndex + 1; j < lines.length && below.length < 2; j++) {
      const fragment = halfTitleFragment(lines[j]);
      if (fragment === undefined || holdsWrapped(lines[j + 1])) break;
      below.push(fragment);
      last = j;
    }
    if (above === undefined && below.length === 0) return undefined;
    const title = sliceWhole([...(above !== undefined ? [above] : []), ...below].join(' '), 150);
    const wholeSide: 0 | 1 = split.valuesSide === 0 ? 1 : 0;
    const readWrapped = (): void => {
      const before = courses.length;
      if (!readCodelessCells(['Title', ...split.values], lineIndex, group.kinds, group.headers, halfTerm(split.valuesSide)) || courses.length === before) return;
      const row = courses[courses.length - 1]!;
      row.title = title;
      if (row.sourceLines) row.sourceLines = { from: above !== undefined ? lineIndex - 1 : lineIndex, to: last };
    };
    // Reading order: the left half first.
    if (split.valuesSide === 0) readWrapped();
    readCodelessCells(split.whole, lineIndex, group.kinds, group.headers, halfTerm(wholeSide));
    if (split.valuesSide === 1) readWrapped();
    return last;
  };
  /** One line that can be part of a code-less row's title: a single cell
   * that reads as a title (a letter first, four letters at least, no label's
   * colon, no totals or course code) — undefined for anything else. */
  const titleFragment = (raw: string | undefined): string | undefined => {
    if (raw === undefined || /\S\s{2,}\S/.test(raw.trim())) return undefined;
    const t = raw.replace(/\s+/g, ' ').trim();
    if (!/^(?:[\p{L}(]|\.\p{L})/u.test(t) || (t.match(/[\p{L}]/gu) ?? []).length < 4 || t.length > 90 || /[:：]/.test(t)) return undefined;
    if (NOT_COURSE_TITLE_RE.test(t) || TOTALS_LINE_RE.test(t) || leadCode(t) || !courseLikeTitle(t.split(' '))) return undefined;
    return t;
  };
  /** The cells of a line that holds only a code-less row's values — the
   * header's columns but the title, one for one: after a leading title, or
   * around it where a type column comes first ("LM   2   A+", DGS
   * 2026-12-07) — or undefined. On a scan the engine may print a speck where
   * the title is not ("LM   i.   2   A+": two characters at most, no digit —
   * no title is so short); it is dropped. */
  const valuesOnly = (raw: string | undefined): string[] | undefined => {
    if (raw === undefined || !columnKinds) return undefined;
    const titleAt = columnKinds.indexOf('title');
    if (titleAt < 0 || columnKinds.slice(0, titleAt).some((_, i) => !typeColumn(columnKinds!, lastHeaderCells, i))) return undefined;
    const cells = raw.replace(/\s{2,}/g, '  ').trim().split(/\s{2,}/);
    if (ocrLines && titleAt > 0 && cells.length === columnKinds.length && cells[titleAt]!.length <= 2 && !/\d/.test(cells[titleAt]!)) cells.splice(titleAt, 1);
    if (cells.length !== columnKinds.length - 1) return undefined;
    return codelessFit(ocrGradeCells(withTitleAt(cells, 'Title'), columnKinds, lastHeaderCells), columnKinds, lastHeaderCells) !== undefined ? cells : undefined;
  };
  /** A values-only line's cells with the title put in its column. */
  const withTitleAt = (cells: string[], title: string): string[] => {
    const titleAt = columnKinds?.indexOf('title') ?? 0;
    return [...cells.slice(0, titleAt), title, ...cells.slice(titleAt)];
  };
  /** A code-less row whose title is too long for its cell and wraps AROUND
   * its values (DGS 2026-12-05): the row's cells are centred on the title's
   * two lines, so the first half sits on the line above, the values alone on
   * this line, the rest on the line below. Read as one row when the line
   * above is a title fragment, and the line below too when it is one — and
   * not the first half of the next such row (a line of values right under
   * it). Returns the last line consumed, or undefined for no row. */
  const readWrappedCodeless = (cells: string[], lineIndex: number): number | undefined => {
    const values = valuesOnly(cells.join('  '));
    if (values === undefined) return readSplitBilingual(lineIndex);
    // A bilingual block (DGS 2026-12-05): the Chinese title above the values,
    // the English one under them, on one line or two — the English is the title.
    if (hanTitleLine(lines[lineIndex - 1])) {
      const first = halfTitleFragment(lines[lineIndex + 1]);
      if (first === undefined || /\p{Script=Han}/u.test(first)) return undefined;
      const second = halfTitleFragment(lines[lineIndex + 2]);
      const more = second !== undefined && !/\p{Script=Han}/u.test(second) && valuesOnly(lines[lineIndex + 3]) === undefined;
      const before = courses.length;
      if (!readCodelessCells(withTitleAt(values, 'Title'), lineIndex) || courses.length === before) return undefined;
      const row = courses[courses.length - 1]!;
      row.title = sliceWhole(more ? `${first} ${second}` : first, 150);
      if (row.sourceLines) row.sourceLines = { from: lineIndex, to: lineIndex + (more ? 2 : 1) };
      return lineIndex + (more ? 2 : 1);
    }
    // Under a type column (DGS 2026-12-07) a title's halves may hold a colon
    // ("Harbour Rhetoric: Signals and"), and the half above is this row's
    // only while no row before it took that line as its own last half.
    const typeFirst = (columnKinds?.indexOf('title') ?? 0) > 0;
    const fragment = typeFirst ? halfTitleFragment : titleFragment;
    const above = typeFirst && lineIndex - 1 <= lastCodelessRowLine ? undefined : fragment(lines[lineIndex - 1]);
    if (above === undefined) return undefined;
    const below = valuesOnly(lines[lineIndex + 2]) === undefined ? fragment(lines[lineIndex + 1]) : undefined;
    const before = courses.length;
    // A type column's row is read with its title put in after: a half alone
    // may end as no whole title does ("Topics in Lanterns,").
    if (!readCodelessCells(withTitleAt(values, typeFirst ? 'Title' : above), lineIndex) || courses.length === before) return undefined;
    // The whole title (capped as a Banner title wrapped under its row is), and every line it came from.
    const row = courses[courses.length - 1]!;
    if (below !== undefined || typeFirst) row.title = sliceWhole(below !== undefined ? `${above} ${below}` : above, 150);
    if (row.sourceLines) row.sourceLines = { from: lineIndex - 1, to: below !== undefined ? lineIndex + 1 : lineIndex };
    return below !== undefined ? lineIndex + 1 : lineIndex;
  };
  /** A bilingual block's Chinese title line: Han characters, with the
   * figures, numerals and brackets a title holds — no Latin word. */
  const hanTitleLine = (raw: string | undefined): boolean => raw !== undefined && /\p{Script=Han}/u.test(raw) && /^[\p{Script=Han}\s\d\-–IVⅠ-Ⅻ（）()·、]+$/u.test(raw.trim());
  /** The Chinese word of a pass/fail result whose English word prints on the
   * line of the English title (DGS 2026-12-09): a pass, or a fail. */
  const HAN_PASS_FAIL: Readonly<Record<string, Grade>> = { 通过: 'S', 合格: 'S', 不通过: 'U', 未通过: 'U', 不合格: 'U' };
  /** An English title beside its result's English word (DGS 2026-12-09):
   * looser than `halfTitleFragment` — the line's place in the block says what
   * it is, and such a title may begin with a figure and name its credits
   * (invented: "2 credits of dockside duty") — yet never a term line, a
   * totals line, a course code, a label or a figure with decimals. */
  const englishTitleBesideResult = (cell: string): string | undefined => {
    const t = cell.replace(/\s+/g, ' ').trim();
    if (/\p{Script=Han}/u.test(t) || (t.match(/\p{L}/gu) ?? []).length < 4 || t.length > 150 || !/^[\p{L}\d(（]/u.test(t)) return undefined;
    if (/\d[.,]\d|[@:：]/.test(t) || TOTALS_LINE_RE.test(t) || leadCode(t) || readTermLine(t) !== undefined) return undefined;
    return t;
  };
  /** A bilingual block whose values do not all sit on the line between its
   * two titles (DGS 2026-12-09, a Chinese bachelor's record): that line holds
   * the cells one line high, and a cell printed on two lines has a half
   * beside each title. Anchored on the line between the titles (`i`), and
   * read only when the cells account for the header's columns one for one:
   *  (1) a pass/fail result printed as its Chinese word after the Chinese
   *      title (or alone on the line under it) and its English word after the
   *      English title (invented: "示例海图   通过", "3", "harbour charts and
   *      soundings   pass"). The two words must agree; the line between holds
   *      the other values in column order — the grade points left out only
   *      because a pass or a fail carries none.
   *  (2) one value alone between the titles that can only be the score: above
   *      30 (`asCredits`' range), on a record whose every credit value read so
   *      far is 30 or under — so not its credits — and not its grade points,
   *      which a row cannot print without its grade. The credits stay blank,
   *      for the student.
   * A lone value of 30 or under may be either and is no row: never guessed.
   * Returns the last line consumed (the English title's), or undefined. */
  const readSplitBilingual = (i: number): number | undefined => {
    if (!columnKinds || columnKinds[0] !== 'title' || sideBySide()) return undefined;
    const post = columnKinds.slice(1);
    const cellsOf = (raw: string | undefined): string[] => (raw ?? '').trim().split(/\s{2,}/).filter((c) => c !== '');
    const values = cellsOf(lines[i]);
    const above = cellsOf(lines[i - 1]);
    const english = cellsOf(lines[i + 1]);
    const read = (cells: string[], title: string, from: number, to: number): number | undefined => {
      const before = courses.length;
      if (!readCodelessCells(cells, i) || courses.length === before) return undefined;
      const row = courses[courses.length - 1]!;
      row.title = sliceWhole(title, 150);
      if (row.sourceLines) row.sourceLines = { from, to };
      return to;
    };
    // (1) The result's Chinese word: a cell after the Chinese title, or the
    // line under that title alone.
    const hanWord = above.length === 2 && hanTitleLine(above[0]) ? above[1]! : above.length === 1 && hanTitleLine(lines[i - 2]) ? above[0]! : undefined;
    const result = hanWord === undefined ? undefined : HAN_PASS_FAIL[hanWord];
    if (result !== undefined) {
      const resultAt = post.includes('grade') ? post.indexOf('grade') : post.lastIndexOf('mark');
      if (resultAt < 0 || english.length !== 2 || mapGrade(english[1]!, legend) !== result) return undefined;
      const title = englishTitleBesideResult(english[0]!);
      if (title === undefined) return undefined;
      const others = post.map((_, k) => k).filter((k) => k !== resultAt);
      const shown = values.length === others.length ? others : values.length === others.length - 1 && post.includes('points') ? others.filter((k) => post[k] !== 'points') : undefined;
      if (shown === undefined) return undefined;
      return read(['Title', ...post.map((_, k) => (k === resultAt ? english[1]! : shown.includes(k) ? values[shown.indexOf(k)]! : '—'))], title, i - 1, i + 1);
    }
    // (2) A score alone.
    const scoreAt = post.includes('mark') ? post.lastIndexOf('mark') : post.indexOf('grade');
    if (scoreAt < 0 || values.length !== 1 || above.length !== 1 || !hanTitleLine(lines[i - 1])) return undefined;
    const score = values[0]!;
    if (!/^\d{2,3}$/.test(score) || Number(score) <= 30 || Number(score) > 100) return undefined;
    if (!courses.some((c) => c.credits !== undefined) || courses.some((c) => c.credits !== undefined && c.credits > 30)) return undefined;
    const first = halfTitleFragment(lines[i + 1]);
    if (first === undefined || /\p{Script=Han}/u.test(first)) return undefined;
    const second = halfTitleFragment(lines[i + 2]);
    const more = second !== undefined && !/\p{Script=Han}/u.test(second) && valuesOnly(lines[i + 3]) === undefined;
    return read(['Title', ...post.map((_, k) => (k === scoreAt ? score : '—'))], more ? `${first} ${second}` : first, i, i + (more ? 2 : 1));
  };
  /** The junk-code guard (OCR plan step 2.5, 2026-10-09). On a line the
   * engine read with low confidence (under OCR_CONFIDENCE_FLOOR — the lines
   * whose rows the preview flags), the cell path took junk for a course on
   * the registrar keys and forms the bench degrades: a word set in lower case
   * ("ec   20   55 - 59 %", "fot ta   12 db"), a number from a grade table
   * ("3837.3635   A   granied.", "2430.24   P   Pass. Work that…") or specks
   * read as a title ("Tc 23   i   fF   &   &   Fd", "343332   Br   N   Fis
   * ing   C"). A row on such a line is refused when
   *  (1) its subject is printed all in lower case with a letter whose capital
   *      has another shape (a b d e f g h i j l m n q r t y) — "cs", "soc",
   *      "sw" stay: the engine reads those capitals small; a subject with a
   *      capital is left alone (Addis Ababa prints "Math 1011", "Phys 1011");
   *  (2) its code of digits is a decimal number in its cell ("3837.3635":
   *      the pattern took "3837" and left ".3635"; "15.000");
   *  (3) its title holds no word of four letters or more.
   * Measured (DECISIONS 2026-10-09): no row of the 62 bench seeds, nor of ten
   * numeric-code and title-case layouts rendered and scanned, is lost; a
   * stricter (2) — a numeric code needs its credits — cost real rows whose
   * credits the scan misread, and a stricter (1) — any lower-case letter —
   * cost Addis Ababa's rows. A line read with confidence keeps every reading
   * it had; a text layer is never touched — a scanner's own embedded layer
   * included (review fix 2026-10-10: read at confidence 0, it switched the
   * guard on for every row). The refused row is not guessed at:
   * a course the scan could not show is the student's to add. */
  const ocrJunkCode = (lead: NonNullable<Lead>, into: RowScan): boolean => {
    const subject = lead.printed.replace(/[^A-Za-z ].*$/, '').trim();
    if (/[abd-jlmnqrty]/.test(subject) && !/[A-Z]/.test(subject)) return true;
    if (lead.decimalCell) return true;
    return !into.titleParts.some((w) => /\p{L}{4}/u.test(w));
  };
  /** One row's tokens after its code, read: by the header's columns when the
   * row fits them (`scanWithMap`), else by the position-free scan after a
   * leading UG/GR level cell. `tokens` are the ones the scan read (the level
   * cell taken off). */
  type LeadScan = { into: RowScan; mapped: ReturnType<typeof scanWithMap>; rowLevel?: Level; tokens: string[] };
  const scanLead = (tokens: string[], levelInTitle = false): LeadScan => {
    const into: RowScan = { titleParts: [] };
    const dual = dualScaleScan(tokens);
    if (dual) return { into: dual, mapped: undefined, tokens };
    const mapped = scanWithMap(tokens, into);
    if (mapped) return { into, mapped, ...(mapped.level !== undefined ? { rowLevel: mapped.level } : {}), tokens };
    let rest = tokens;
    let rowLevel: Level | undefined;
    if (rest.length > 0 && ROW_LEVEL_RE.test(rest[0]!) && !levelInTitle) {
      rowLevel = /^U/.test(rest[0]!) ? 'undergraduate' : 'graduate';
      rest = rest.slice(1);
    }
    scanTokens(rest, into);
    // A scan's row that did not line up with the header, read a LETTER as its
    // grade where every row under that header so far printed a mark and none
    // a letter (DGS 2026-12-07: a seal printed over a row's mark and date,
    // the engine reading its strokes as a letter): the letter is no reading of
    // that column — the grade stays blank for the student, never guessed.
    // Three marks at least, so a table's first rows decide nothing.
    if (letterAmongMarks(into)) {
      into.grade = undefined;
      into.gradeText = undefined;
    }
    return { into, mapped: undefined, ...(rowLevel !== undefined ? { rowLevel } : {}), tokens: rest };
  };
  /** A row of a record printing two grade scales (`dualScaleRecord`, DGS
   * 2026-12-16): its last three cells are the credits, printed with one
   * decimal ("4.0"), the 10-point grade ("6.50", or a result word — "Pass",
   * "M") and the 4-point grade ("2.75", or the same word; on a scan, "275"
   * with its point lost), and everything before them is the title — a
   * number in it included ("Programming 1", "Calculus 1B", "Physics 1
   * (Mechanics - Optics)"), which the position-free scan took for the
   * credits. The grade is the 10-point one, as printed (mapped when it is a
   * result the app knows, else kept for the student); the 4-point grade is a
   * conversion of it and is not read. A table rule read as a token ("|") is
   * no cell. Undefined for a row of any other shape. */
  const dualScaleScan = (tokens: string[]): RowScan | undefined => {
    if (!dualScaleRecord) return undefined;
    const cells = tokens.filter((t) => !RULE_MARK_TOKEN_RE.test(t));
    const n = cells.length;
    if (n < 4) return undefined;
    const [credits, ten, four] = [cells[n - 3]!, cells[n - 2]!, cells[n - 1]!];
    const word = /^[A-Z][A-Za-z]{0,5}$/;
    if (!/^\d{1,2}[.,]\d$/.test(credits) || asCredits(credits) === undefined) return undefined;
    if (!(/^\d{1,2}[.,]\d{2}$/.test(ten) && Number(ten.replace(',', '.')) <= 10) && !word.test(ten)) return undefined;
    if (!(/^\d[.,]\d{2}$/.test(four) && Number(four.replace(',', '.')) <= 4) && !(ocrLines && /^[0-4]\d{2}$/.test(four)) && !word.test(four)) return undefined;
    const titleParts = cells.slice(0, n - 3);
    if (!titleParts.some((t) => /\p{L}{2}/u.test(t))) return undefined;
    const into: RowScan = { titleParts, credits: asCredits(credits), creditsText: credits, gradeText: ten };
    const mapped = mapGrade(ten, legend);
    if (mapped !== undefined) into.grade = mapped;
    else into.rawGrade = ten;
    return into;
  };
  const letterAmongMarks = (into: RowScan): boolean =>
    ocrLines &&
    columnKinds !== undefined &&
    (columnKinds.includes('grade') || columnKinds.includes('mark')) &&
    headerGrades.numbers >= 3 &&
    headerGrades.letterGrades === 0 &&
    into.grade !== undefined &&
    into.gradeText !== undefined &&
    LETTER_GRADE_RE.test(into.gradeText.toUpperCase());
  /** The OCR numeric correction of one row (Batch C answer (4), DGS
   * 2026-10-09). Each token `ocrCellCorrection` would rewrite is rewritten and
   * the row read again; that second reading is kept ONLY when
   *  - it fills the row's credits, or its grade, that the scan's own reading
   *    (`raw`) left empty, from a corrected token — never a value the raw
   *    reading already had ("Course I1   5.00": a "II" misread in a title
   *    would become 11 credits; the raw reading's 5.00 stands);
   *  - every other value is the raw reading's; and
   *  - the title is the raw reading's word for word, less only the corrected
   *    tokens a raw reading took into it ("Operating Systems l.0" → "Operating
   *    Systems" with 1.0 credits) — no corrected form ever lands in a title, and
   *    no title word is ever rewritten.
   * Returns the kept reading with the raw text of each corrected cell, or
   * undefined (the raw reading stands, as do the header's grade counts it
   * made). Codes, titles, names and the university are never touched: the
   * code is read before the tokens, and the rest is not a cell. */
  const ocrCorrectedScan = (tokens: string[], raw: LeadScan, headerGradesBefore: { letters: number; numbers: number; letterGrades: number }): { scan: LeadScan; read: { credits?: string; grade?: string } } | undefined => {
    const fixes = tokens.map((t) => ocrCellCorrection(t));
    if (!fixes.some((f) => f !== undefined)) return undefined;
    const afterRaw = { ...headerGrades };
    headerGrades = { ...headerGradesBefore };
    const fixed = scanLead(tokens.map((t, i) => fixes[i] ?? t));
    const rawOf = (text: string | undefined): string | undefined => {
      const i = text === undefined ? -1 : fixes.indexOf(text);
      return i >= 0 ? tokens[i] : undefined;
    };
    const a = raw.into;
    const b = fixed.into;
    const creditsRead = a.credits === undefined && b.credits !== undefined ? rawOf(b.creditsText) : undefined;
    const gradeRead = a.grade === undefined && a.rawGrade === undefined && (b.grade !== undefined || b.rawGrade !== undefined) ? rawOf(b.gradeText) : undefined;
    const creditsKept = creditsRead !== undefined || b.credits === a.credits;
    const gradeKept = gradeRead !== undefined || (b.grade === a.grade && b.rawGrade === a.rawGrade);
    // Only a decimal ("l.0") or a grade ("Bt") may leave the title the raw
    // reading put it in — a whole number there is the title's own numeral,
    // never the credits (review fix 2026-10-10: "Calculus I1" had become 11
    // credits; `ocrCellCorrection` now refuses that token too).
    const leavesTitle = new Set(tokens.filter((t, i) => fixes[i] !== undefined && (/[.,]/.test(t) || /^[A-D]t$/.test(t))));
    const titleKept = b.titleParts.join('\u0000') === a.titleParts.filter((t) => !leavesTitle.has(t)).join('\u0000');
    if ((creditsRead === undefined && gradeRead === undefined) || !creditsKept || !gradeKept || !titleKept) {
      headerGrades = afterRaw;
      return undefined;
    }
    return { scan: fixed, read: { ...(creditsRead !== undefined ? { credits: creditsRead } : {}), ...(gradeRead !== undefined ? { grade: gradeRead } : {}) } };
  };
  /** On a scan whose lines' places are known (`ExternalParseOptions.geometry`),
   * line `b` lies too far under line `a` to be part of its row: on another
   * page, or starting more than two of `a`'s heights below its foot (DGS
   * 2026-12-10). Without places, never. */
  const farBelow = (a: number, b: number): boolean => {
    const ga = options.geometry?.[a];
    const gb = options.geometry?.[b];
    if (ga?.top === undefined || ga.bottom === undefined || gb?.top === undefined) return false;
    if (ga.page !== gb.page) return true;
    return gb.top - ga.bottom > 2 * (ga.bottom - ga.top);
  };
  /** A table's rule read as a token of its own: "|", "[", "]", "¦", "!". */
  const RULE_MARK_TOKEN_RE = /^[|[\]¦!]+$/;
  /** The record's own credits cells (DGS 2026-12-10): on its coded lines, each
   * two-decimal value printed right before a letter grade (a rule mark
   * between them aside), with the number of lines that print it there. */
  let pointedCredits: Map<string, number> | undefined;
  const pointedCreditValues = (): Map<string, number> => {
    if (pointedCredits) return pointedCredits;
    pointedCredits = new Map();
    for (const l of lines) {
      const lead = leadCode(l.replace(/\s{2,}/g, '  ').trim());
      if (!lead) continue;
      const tokens = lead.tokens.filter((t) => !RULE_MARK_TOKEN_RE.test(t));
      for (let k = 0; k + 1 < tokens.length; k++) {
        if (/^\d{1,2}\.\d{1,2}$/.test(tokens[k]!) && gradeLike(tokens[k + 1]!) && !numericToken(tokens[k + 1]!)) {
          pointedCredits.set(tokens[k]!, (pointedCredits.get(tokens[k]!) ?? 0) + 1);
          break;
        }
      }
    }
    return pointedCredits;
  };
  /** The letters the record prints with a plus ("A+" on a row or in its key). */
  let plusLetters: Set<string> | undefined;
  const plusLettersOnRecord = (): Set<string> => {
    plusLetters ??= new Set(lines.flatMap((l) => [...l.matchAll(/(?:^|\s)([A-D])\+(?=\s|$)/g)].map((m) => m[1]!)));
    return plusLetters;
  };
  /** A scan's credits and grade cells read where the engine lost the credits'
   * decimal point or misread the grade's plus (DGS 2026-12-10, a ruled
   * record printing credits with two decimals, then the grade and its grade
   * point: its scan read "400" for 4.00 and "At" or "A*" for A+, and the row
   * took its grade point for the credits or the grade). The cells are found
   * by their place — the credits cell is the number right before the grade
   * cell, as on the record's rows that read whole — and put right only on the
   * record's own evidence:
   *  - a three-digit number is a credit value with its point lost ("400" is
   *    4.00) only when the record prints that value so, right before a letter
   *    grade, and prints three such cells at least (`pointedCreditValues`);
   *  - a "t" after a letter is its plus (`ocrCellCorrection`), and a star is
   *    only on a record that prints that letter with a plus — "A*" is a grade
   *    of its own on another scale;
   *  - an H or an S before a letter is a course mark the key gives ("#", "$")
   *    read as a letter of its shape (`courseMarks`, DGS 2026-12-25).
   * The reading is kept only when its credits and grade come from those cells
   * and it takes no other value from the raw reading: the raw reading's
   * credits may have come only from a cell after the grade (the grade point),
   * its grade only from the credits cell, a number (a letter beats a numeric
   * guess) or the misread cell itself, kept raw for the student; the title
   * loses at most those two cells (and a rule mark kept beside them). The row
   * is flagged and the preview shows the scan's reading. */
  const ocrCellPlacesScan = (tokens: string[], raw: LeadScan, headerGradesBefore: { letters: number; numbers: number; letterGrades: number }): { scan: LeadScan; read: { credits?: string; grade?: string } } | undefined => {
    const plusFix = (t: string): string | undefined => {
      const m = /^([A-D])([t*])$/.exec(t);
      if (m && (m[2] === 't' || plusLettersOnRecord().has(m[1]!))) return `${m[1]}+`;
      // A course mark of the key (`courseMarks`) read as a letter of its
      // shape (DGS 2026-12-25: "#A" read "HA", "$A-" read "SA-", "#A+"
      // "#HA+"): the grade after it, on a record whose key gives that mark.
      if (legend.courseMarks) {
        const k = /^([#$HS§]{1,3})([A-E][+-]?)$/.exec(t);
        if (k && /[HS§]/.test(k[1]!) && [...k[1]!].every((ch) => legend.courseMarks!.includes(ch) || (ch === 'H' && legend.courseMarks!.includes('#')) || ((ch === 'S' || ch === '§') && legend.courseMarks!.includes('$')))) return k[2]!;
      }
      return undefined;
    };
    // A record printing a score column after the grade (DGS 2026-12-25): with
    // the grade misread, the raw reading took the score for the grade and the
    // misread cell for its band ("51.20 HA", invented) — no other value of the
    // row.
    const rawMarkAndBand = (rawGrade: string, cellText: string): boolean => {
      const parts = rawGrade.split(' ');
      return parts.length === 2 && parts[1] === cellText && numericToken(parts[0]!) && tokens.indexOf(parts[0]!) > tokens.indexOf(cellText);
    };
    const cells = tokens.map((t, i) => ({ t, i })).filter(({ t }) => !RULE_MARK_TOKEN_RE.test(t));
    for (let k = cells.length - 2; k >= 0; k--) {
      const cell = cells[k]!;
      const next = cells[k + 1]!;
      const evidence = pointedCreditValues();
      const cellsWith = (decimals: number): number => [...evidence].reduce((n, [v, c]) => n + (v.split('.')[1]!.length === decimals ? c : 0), 0);
      // Two decimals: the value itself printed so (DGS 2026-12-10). One
      // decimal (DGS 2026-12-18: "30" for 3.0, "40" for 4.0, on a record
      // printing its credits cells "3.0"): the record prints its credits
      // with one decimal, three cells at least, and none with two.
      const lostPoint = /^\d{3}$/.test(cell.t) ? `${cell.t[0]}.${cell.t.slice(1)}` : /^[1-9]\d$/.test(cell.t) ? `${cell.t[0]}.${cell.t[1]}` : undefined;
      const restored =
        lostPoint === undefined ? undefined
        : lostPoint.length === 4 ? (evidence.has(lostPoint) && cellsWith(2) >= 3 ? lostPoint : undefined)
        : cellsWith(1) >= 3 && cellsWith(2) === 0 ? lostPoint : undefined;
      if (restored === undefined && asCredits(cell.t) === undefined) continue;
      const gradeFix = plusFix(next.t);
      if (gradeFix === undefined && !(gradeLike(next.t) && !numericToken(next.t))) continue;
      if (restored === undefined && gradeFix === undefined) return undefined; // the cells read as printed
      const fixedTokens = [...tokens];
      if (restored !== undefined) fixedTokens[cell.i] = restored;
      if (gradeFix !== undefined) fixedTokens[next.i] = gradeFix;
      const afterRaw = { ...headerGrades };
      headerGrades = { ...headerGradesBefore };
      const fixed = scanLead(fixedTokens);
      const a = raw.into;
      const b = fixed.into;
      const rawCreditsAt = a.creditsText === undefined ? -1 : tokens.lastIndexOf(a.creditsText);
      const creditsOk =
        restored !== undefined
          ? b.creditsText === restored && (a.credits === undefined || rawCreditsAt > next.i || a.creditsText === cell.t)
          : b.credits === a.credits || (b.creditsText === cell.t && a.credits !== undefined && rawCreditsAt > next.i);
      const gradeOk =
        gradeFix !== undefined
          ? b.gradeText === gradeFix && b.grade !== undefined && a.grade === undefined && (a.rawGrade === undefined || numericToken(a.rawGrade) || a.rawGrade === next.t || rawMarkAndBand(a.rawGrade, next.t))
          : (b.grade === a.grade && b.rawGrade === a.rawGrade) || (a.gradeText === cell.t && b.gradeText === next.t);
      // (A rule mark the raw reading kept in the title — "4.00 | At" — is no
      // word of it.)
      const unmarked = (parts: readonly string[]) => parts.filter((t) => !RULE_MARK_TOKEN_RE.test(t));
      const titleOk = unmarked(b.titleParts).join('\u0000') === unmarked(a.titleParts).filter((t) => t !== cell.t && t !== next.t).join('\u0000');
      if (!creditsOk || !gradeOk || !titleOk) {
        headerGrades = afterRaw;
        return undefined;
      }
      return { scan: fixed, read: { ...(restored !== undefined ? { credits: cell.t } : {}), ...(gradeFix !== undefined ? { grade: next.t } : {}) } };
    }
    return undefined;
  };
  /** A title-first row's scan, from its own cells (review of the fix,
   * 2026-10-14): the whole title, the credits, and the grade as the legend
   * maps it — or kept as printed for the student when it maps to none. */
  const titleFirstScan = (row: TitleFirstRow, tokens: string[]): LeadScan => {
    const into: RowScan = { titleParts: row.title.split(/\s+/), credits: asCredits(row.credits) ?? Number(row.credits), creditsText: row.credits };
    if (row.grade !== undefined) {
      const g = mapGrade(row.grade, legend, true);
      if (g !== undefined) into.grade = g;
      else into.rawGrade = row.grade;
      into.gradeText = row.grade;
    }
    return { into, mapped: undefined, tokens };
  };
  // Wrapped titles (DGS 2026-12-04, a UNC Charlotte record): Banner prints a
  // long title — a topics course's topic above all — on the lines under its
  // row, in the title column alone ("HIST 3410   M   Topics in History:
  // 3.00   A   12.00", then "Maritime Trade in the Early", "Modern Atlantic"), and
  // the reader kept the first line only. A line right after a row with its
  // credits is the title's next line when it is one short cell of words: no
  // code, number, date, year, totals, heading, standing or list line. Across
  // a page or column break the title resumes after Banner's "Institution
  // Information continued:". Only on a Banner record — one that prints
  // Banner's term totals, "Ehrs: … GPA-Hrs: … QPts: …": elsewhere the line
  // under a block's last row is as often a heading or a note ("Core and
  // Technical Elective (TE) Courses", "Shared credit: counts toward both
  // degrees", "-- GRADUATE --"), which the replay showed read into titles.
  // Since 2026-12-05 (DGS: Duke and UMass Amherst records, "course titles
  // might have been truncated"): also on a record that closes each term with
  // PeopleSoft's "Term GPA" line ("Term GPA   4.000   Term Earned …", "TERM
  // GPA   4.000   TERM TOTALS …") — there too the line under a term's last
  // row is its totals line, and a title wraps under its row (a first line
  // ending at "&", at "FOR" or at a colon, its last word on the line below).
  // Since 2026-12-06 (DGS, a record whose terms close with "<campus> Term
  // Summary:" lines): on such a record too.
  // Since 2026-12-09: a record whose terms close with a box headed "Term
  // Units   Term Units   Term GPA   Term Grade   Term" (its "Term GPA" no
  // longer starts a line once the box is read as one row), a record closing
  // its terms with an "ATT … EARNED … GPAHRS …" line, and a Banner
  // record printing no term totals at all, known by Banner's course-table
  // header ("Subj   Crs   Title   Crd   Grd   Pts").
  const bannerTotalsRecord = lines.some(
    (l) =>
      // (with or without its colon, 2026-12-23)
      /^\s*Ehrs\s*(?::|\d)/i.test(l) ||
      /^\s*term\s+gpa\b/i.test(l) ||
      /^\s*term\s+units\b.*\bterm\s+gpa\b/i.test(l) ||
      /\bterm\s+summary\s*:/i.test(l) ||
      BANNER_TABLE_HEADER_RE.test(l) ||
      // …and a term closed by "ATT 6.0 EARNED 6.0 GPAHRS 6.0 GPAPTS 23.00 GPA …".
      /^\s*ATT\s+\d+(?:\.\d+)?\s+EARNED\s+\d/i.test(l) ||
      // Since 2026-12-25 (DGS, a record closing each term with a line "Subtotal
      // of Credits Earned:" and its figure, then "Cumulative Credits:" and its).
      /^\W*subtotal\s+of\s+credits\s+\w+\s*:?\s*\d+(?:\.\d+)?\s+cumulative\s+credits\b/i.test(l),
  );
  const CONTINUATION_NOT_RE =
    /\b(?:standing|totals?|gpa|semester|page|program|major|minor|concentration|degrees?|credits?|record|continued|end\s+of|issued|registrar|transcript|probation|suspension|warning|dismiss\w*|repeat(?:ed)?|excluded|included|replace(?:d|ment)|forgiv\w*|attributes?|honou?rs?\s+(?:list|roll)|(?:first|second|third)\s+honou?rs|(?:dean|chancellor|president|provost)'?s\s+list|ehrs|qpts|gpa-?hrs)\b|^\(?(?:under)?graduate\)?$|^(?:first|second|third)$|^-|-$/i;
  // A record printing each row's rank in its class on the line under the row
  // (DGS 2026-12-25: a "Relative Grade" header, rows' "12/47", invented): the
  // rank is the last cell of a wrapped title's next line, no part of it.
  const rankLineRecord = lines.some((l) => /^\s*relative\s+grade\s*$|\s{2,}relative\s+grade\b/i.test(l));
  const parenthesizedPart = /^\((?:I{1,3}|IV|VI{0,3}|IX|XI{0,2})\)$/;
  const titleContinuation = (raw: string | undefined): string | undefined => {
    if (raw === undefined || !bannerTotalsRecord) return undefined;
    const cell = (rankLineRecord ? raw.replace(/\s{2,}\d{1,3}\s*\/\s*\d{1,4}\s*$/, '') : raw).trim();
    // One cell (the layout joins a line's cells with wide gaps), no wider than
    // a title column.
    if (cell === '' || /\s{2,}/.test(cell) || cell.length > 48) return undefined;
    // A title's final parenthesized part can be the whole next line.
    if (parenthesizedPart.test(cell)) return cell;
    // A stray repeat mark ("R", "I") has fewer letters than a word — but a
    // Roman numeral of two letters or more ("II", "IV") ends a title wrapped
    // under its row (2026-12-09: a title lost its last line, a lone "II").
    if ((cell.match(/\p{L}/gu) ?? []).length < 3 && !/^(?:II|III|IV|VI|VII|VIII|IX|XI|XII)$/.test(cell)) return undefined;
    if (/\d[.,]\d|\b(?:19|20)\d{2}\b/.test(cell) || /^\*+/.test(cell)) return undefined;
    if (leadCode(cell) || TOTALS_LINE_RE.test(cell) || CONTINUATION_NOT_RE.test(cell)) return undefined;
    if (TRANSFER_BANNER_RE.test(cell) || INSTITUTION_CREDIT_RE.test(cell) || /^[A-Z][A-Z &/'-]+:$/.test(cell)) return undefined;
    if (TERM_WORD_RE.test(cell) && cell.split(' ').length <= 3) return undefined;
    // A topic line is the course's topic, read after its title (below).
    if (/^(?:course\s+)?topic(?:\(s\)|s)?\s*:/i.test(cell)) return undefined;
    return cell;
  };
  /** Banner's page and column break, and the line that resumes the record. */
  const BANNER_BREAK_RE = /^\s*\*+\s*CONTINUED\s+ON\s+(?:NEXT\s+COLUMN|PAGE\b)/i;
  const BANNER_RESUMED_RE = /^\s*(?:institution|transfer)\s+information\s+continued\s*:?\s*$/i;
  /** The last row read, while its title may still go on after a break. */
  let openTitleRow: number | undefined;
  /** Take the title lines from `from` on into `course` (at most four);
   * returns how many were taken. */
  const takeTitleLines = (course: ExternalCourseCandidate, from: number): number => {
    const more: string[] = [];
    for (let k = from; more.length < 4; k++) {
      const next = titleContinuation(lines[k]);
      if (next === undefined) break;
      more.push(next);
    }
    if (more.length === 0) return 0;
    // On a scan a stray mark in the space before the credits is no
    // part of the title when its numeral is printed below beside the rank.
    if (ocrLines && rankLineRecord && parenthesizedPart.test(more[0]!) && course.title?.endsWith(' ~~')) {
      course.title = course.title.slice(0, -3);
      course.lowConfidence = true;
    }
    course.title = sliceWhole([course.title ?? '', ...more].join(' ').trim(), 150);
    if (course.sourceLines) course.sourceLines = { ...course.sourceLines, to: Math.max(course.sourceLines.to, from + more.length - 1) };
    return more.length;
  };
  /** A remark printed in a column of its own after a title printed after
   * the values (DGS 2026-12-09, a record whose rows run "CODE   GRADE   UNITS
   * TITLE" and print a note far to the right of a few): the line's text keeps
   * no widths, so the remark is one more cell after the title's, and the row
   * read the two as one title. The extra cell is no part of the title where
   *  - the record's own rows of that shape print their title as one cell:
   *    three of them at least, and more of them than rows with an extra cell;
   *  - the title's cell does not end on a joining word ("… of", "… and"), so
   *    no title goes on in it;
   *  - the extra cell reads as a remark: two words or more, a capital first,
   *    letters only (invented: "Kept once in a sample series").
   * A text layer only: on a scan a word gap inside a title may read as a
   * cell gap. The remark is not kept — a remarks column under a header is a
   * flag column, never the title, either. */
  const VALUES_FIRST_CODE_RE = /^[A-Z]{2,6}[- ]?\d{2,5}[A-Z]{0,2}$/;
  const REMARK_CELL_RE = /^\p{Lu}[\p{L}'’-]*(?:\s+[\p{L}'’-]+)+$/u;
  const JOINING_END_RE = /\s(?:in|and|of|for|the|to|with|on|at|by|from|or|an?|&)$/i;
  /** The wordy cells after a values-first row's values — the title's, and an
   * extra one — or undefined for a line of any other shape. */
  const valuesFirstTail = (flat: string): string[] | undefined => {
    const cells = flat.trim().split(/\s{2,}/);
    if (cells.length < 3 || !VALUES_FIRST_CODE_RE.test(cells[0]!)) return undefined;
    const valueCell = (c: string): boolean => /^\S+$/.test(c) && (asCreditsWide(c) !== undefined || gradeLike(c));
    let k = 1;
    while (k < cells.length && valueCell(cells[k]!)) k += 1;
    const tail = cells.slice(k);
    if (k < 2 || tail.length < 1 || tail.length > 2 || !tail.every((c) => /\p{L}{2}/u.test(c) && !valueCell(c))) return undefined;
    return tail;
  };
  let valuesFirstShape: { one: number; two: number } | undefined;
  const remarkAfterTitle = (flat: string, titleParts: string[]): string[] | undefined => {
    if (ocrLines) return undefined;
    const tail = valuesFirstTail(flat);
    if (tail?.length !== 2) return undefined;
    const [title, extra] = tail as [string, string];
    if (titleParts.join(' ') !== `${title} ${extra}`.replace(/\s+/g, ' ') || JOINING_END_RE.test(title) || !REMARK_CELL_RE.test(extra)) return undefined;
    valuesFirstShape ??= lines.reduce(
      (n, l) => {
        const t = valuesFirstTail(l.replace(/\s{2,}/g, '  '));
        if (t?.length === 1) n.one += 1;
        else if (t?.length === 2) n.two += 1;
        return n;
      },
      { one: 0, two: 0 },
    );
    return valuesFirstShape.one >= 3 && valuesFirstShape.two < valuesFirstShape.one ? title.replace(/\s+/g, ' ').split(' ') : undefined;
  };
  const readCourseRow = (line: string, flat: string, lead: Lead, lineIndex: number): number => {
    // The row line's own confidence, before a title line below it is consumed.
    const rowConfidence = confidences?.[lineIndex];
    // …and its index, for the lines the row is read from (`sourceLines`).
    const rowLine = lineIndex;
    // A bilingual block's line of one value between its titles is short (DGS
    // 2026-12-09): it may anchor a row of its own.
    if (flat.length < 6) return lead ? lineIndex : (readSplitBilingual(lineIndex) ?? lineIndex);
    // A totals line whose GPA comes first, its label printed elsewhere or not
    // at all ("3.250   Term Totals   9.000   9.000 …", DGS 2026-12-08: a
    // record whose PDF dropped the "Term GPA" labels), is no course: a figure
    // before a totals label is the GPA, never a course number.
    if (VALUE_FIRST_TOTALS_RE.test(flat)) return lineIndex;
    // The course code is expected at the start of the row (or right after a
    // leading term/date cell). Column gaps are unreliable across layouts, so
    // the rest of the line is TOKENIZED: credits and grade are searched among
    // the tokens after the title; the title is the leading run of wordy tokens.
    // A line with no code may still be a code-less course (CC15, Batch C).
    if (!lead) {
      // A named block's other transferred rows, coded as the record's
      // electives ("PROGRAMMING BASICS   TR   T01   EL2   3.0"): skipped and
      // counted with the rest (review of the fix, 2026-10-14) — and one
      // printed without a grade on a record whose own rows print a section,
      // wherever it stands (sectionedTitleFirstRecord, 2026-10-15).
      if (transferBlock === 'named' ? codedTransferRow(flat) : sectionedRecord && codedTransferRow(flat, true)) {
        transferRowsSkipped += 1;
        return lineIndex;
      }
      // Banner's credit by examination at a level, not a course ("HIST 1--
      // Test-Based Credit   3.00 PS", Illinois, DGS 2026-11-07): a row of
      // the block, counted with the rest.
      if (transferBlock === 'banner' && BANNER_LEVEL_CREDIT_ROW_RE.test(flat)) {
        transferRowsSkipped += 1;
        return lineIndex;
      }
      return readCodelessRow(line, flat, lineIndex);
    }
    // An exemption row has no title: a code and "EXC" or a number. The first
    // row with a title ends the block and is read as the university's own.
    const bareExemption = transferBlock === 'exemptions' && !lead.tokens.some((t) => /[\p{L}]{2}/u.test(t) && !/^[A-Z]{1,4}$/.test(t));
    if (transferBlock === 'exemptions' && !bareExemption) transferBlock = undefined;
    // A named block holds only the equivalents' shape — a title-first row with
    // neither section nor grade; any other row is the record's own and ends
    // it, whatever closing line the block lacked (review of the fix).
    const equivalentShape = lead.titleFirst !== undefined && lead.titleFirst.section === undefined && lead.titleFirst.grade === undefined;
    if (transferBlock === 'named' && !equivalentShape) transferBlock = undefined;
    // Outside a block, on a record whose own rows print a section, that
    // shape is still another school's equivalent (sectionedTitleFirstRecord,
    // 2026-10-15).
    if (transferBlock !== undefined || (sectionedRecord && equivalentShape)) {
      // The block's own term-and-source line ("FA17   Advanced Placement
      // Tests", Illinois, DGS 2026-11-07) is no row: it prints no credits.
      if (transferBlock === 'banner' && BANNER_SOURCE_LINE_RE.test(flat) && !/\d[.,]\d/.test(flat)) return lineIndex;
      transferRowsSkipped += 1;
      return lineIndex;
    }
    // The header's column order first (2026-09-26); the position-free scan
    // when there is no header or the row does not fit it. A title-first row's
    // cells are already known, and are taken as they are.
    const headerGradesBefore = { ...headerGrades };
    let scan = lead.titleFirst ? titleFirstScan(lead.titleFirst, lead.tokens) : scanLead(lead.tokens, lead.levelInTitle === true);
    // OCR numeric corrections (Batch C answer (4), DGS 2026-10-09): on an OCR
    // line, a credits or grade cell the scan printed with a letter for a digit
    // ("3.O", "Bt") is read corrected — only where that fills what the scan's
    // own reading left empty (`ocrCorrectedScan`); the row is then flagged and
    // the preview shows the raw reading beside the value.
    // …and a credits cell whose decimal point the scan lost, or a grade whose
    // plus it misread, found by its place in the row (`ocrCellPlacesScan`,
    // DGS 2026-12-10).
    let ocrRead: ExternalCourseCandidate['ocrRead'];
    if (ocrLines && !lead.titleFirst) {
      const corrected = ocrCellPlacesScan(lead.tokens, scan, headerGradesBefore) ?? ocrCorrectedScan(lead.tokens, scan, headerGradesBefore);
      if (corrected) ({ scan, read: ocrRead } = corrected);
    }
    const { into, mapped } = scan;
    // A combined term/title heading followed by a repeat flag. Keep a
    // short final acronym when OCR grouped it with the title, separated
    // the credit and grade, and the flag column itself is empty.
    if (ocrLines && mapped && columnKinds?.join(' ') === 'title term flag credits grade') {
      const [extra, credit, grade, rest] = lead.tokens.slice(into.titleParts.length);
      if (extra && /^[A-Z]{3,4}$/.test(extra) && !rest && credit === into.creditsText && grade === into.gradeText &&
          flat.endsWith(' ' + [...into.titleParts, extra].join(' ') + '  ' + credit + ' ' + grade)) {
        into.titleParts.push(extra);
      }
    }
    const rowLevel: Level | undefined = scan.rowLevel;
    // The credits printed before the code (`leadCode`'s leading cells).
    const leadCredits = lead.leadCells?.credits ?? lead.leadCells?.ects;
    if (leadCredits !== undefined && into.credits === undefined && asCredits(leadCredits) !== undefined) {
      into.credits = asCredits(leadCredits);
      into.creditsText = leadCredits;
    }
    if (lead.leadCells !== undefined && into.rawGrade !== undefined && /^\p{Lu}{3,5}$/u.test(into.rawGrade) && lead.tokens.slice(1).includes(into.rawGrade)) leadGradeWords.add(into.rawGrade);
    // A bilingual row printed on three lines (DGS 2026-12-05): the code and
    // the Chinese title, the credits and score on the next line, the English
    // title under them. A number in the Chinese title ("<title> 1") is the
    // title's, never the credits, when the next line holds the row's values.
    const valuesBelow = lines[lineIndex + 1]?.replace(/\s{2,}/g, '  ').trim();
    if (/\p{Script=Han}/u.test(lead.tokens.join(' ')) && valuesBelow !== undefined && /^\d{1,3}(?:\.\d{1,2})?(?:  \d{1,3}(?:\.\d{1,2})?){1,2}$/.test(valuesBelow) && (into.credits !== undefined || into.grade !== undefined || into.rawGrade !== undefined)) {
      into.titleParts = [...lead.tokens];
      into.credits = undefined;
      into.grade = undefined;
      into.rawGrade = undefined;
      into.gradeText = undefined;
    }
    let cellTerm: { year?: number; season?: Season } | undefined;
    // A term cell before the code (Unicamp "1S/2022   MO 417   …").
    if (lead.preCell !== undefined && !lead.date) {
      const pre = rowTermOf([lead.preCell]);
      if (pre.year !== undefined) cellTerm = pre;
      // A half-year cell opens its term's block (DGS 2026-12-15): the rows
      // under it print no term cell of their own, as under a term header —
      // the line was read as that header before it was read as a course.
      if (pre.year !== undefined && pre.season !== undefined && HALF_YEAR_TERM_CELL_RE.test(lead.preCell)) {
        currentYear = pre.year;
        currentSeason = pre.season;
        headerSeasonExplicit = true;
      }
    }
    if (mapped && (mapped.year !== undefined || mapped.season !== undefined)) cellTerm = { year: mapped.year ?? cellTerm?.year, season: mapped.season ?? cellTerm?.season };
    // Lines a course row never looks like (the registrar keys and regulations
    // that travel as a transcript's back page, 2026-09-26): a program line
    // ("3500   BACHELOR OF CLASSES", the ANU sample), an address or e-mail
    // line, a title that ends in a comma, and prose — six words or more
    // with two of the function words no course title uses ("students were
    // admitted in a batch and there were 8 repeaters").
    // A title cut at a comma by the line's end is no prose when its row prints
    // credits and the title goes on below it, or after Banner's break
    // ("PHIL 2150   M   Topics in Ethics,   3.00 B   9.00", 2026-12-04).
    const wraps =
      into.credits !== undefined &&
      /,$/.test(into.titleParts.join(' ')) &&
      courseLikeTitle(into.titleParts.join(' ').replace(/,$/, '').split(' ')) &&
      (titleContinuation(lines[lineIndex + 1]) !== undefined || (bannerTotalsRecord && BANNER_BREAK_RE.test(lines[lineIndex + 1] ?? '')));
    if (!courseLikeTitle(into.titleParts) && !wraps) return lineIndex;
    let usedContinuation = false;
    /** The continuation line printed words of the title, not only numbers. */
    let continuationWords = false;
    if (into.credits === undefined && into.grade === undefined && into.rawGrade === undefined) {
      // Two-line rows (2026-09-04): some registrars print the code + title on
      // one line and the numbers on the next. If the NEXT line has no code of
      // its own, few tokens, and yields a credit or grade, treat it as this
      // row's continuation.
      // (On a scan whose lines' places are known, never a line lying far
      // under the row — DGS 2026-12-10: a seal's strokes under a table read
      // as its last row's grade and title.)
      const next = farBelow(lineIndex, lineIndex + 1) ? undefined : lines[lineIndex + 1]?.replace(/\s{2,}/g, '  ').trim();
      if (next && next.length >= 1 && !leadCode(next) && !TOTALS_LINE_RE.test(next)) {
        const nextTokens = tokensOf([next]);
        // The continuation holds the row's NUMBERS: a next line of words is
        // the following prose sentence, not this row's credits (2026-09-26).
        const nextWordy = nextTokens.filter((tk) => /[\p{L}]{2}/u.test(tk)).length;
        const numbersOnly = into.titleParts.length > 0 && nextTokens.length <= 8 && nextWordy <= 3;
        // Two shapes more (F1a, transcript accuracy program, 2026-10-09), each
        // taken ONLY when the next line ENDS in the credits and a grade token
        // — so a sentence that merely mentions a number is still refused:
        // (i) a code printed alone on its line, with the title and the
        // numbers on the next ("CS 500" / "Advanced Topics   3   A"); (ii) a
        // wrapped title whose continuation carries four or more words
        // ("Systems and Cloud Infrastructure Design   3   A").
        // A code alone on its line right under its Chinese title (DGS
        // 2026-12-05, the three-line bilingual rows): the next line is the
        // English title and the values, however long the title.
        const chineseAbove = /\p{Script=Han}/u.test(lines[lineIndex - 1] ?? '') && !/[A-Za-z]{3}/.test(lines[lineIndex - 1] ?? '');
        const underChinese = into.titleParts.length === 0 && scan.tokens.length === 0 && chineseAbove;
        // …and so is the line under a code printed beside its Chinese title
        // alone (DGS 2026-12-17: "<CODE> <Chinese title>" over "<a long
        // English title>   <credits>   <score>", the title fourteen words long).
        const hanOnlyTitle = into.titleParts.length > 0 && into.titleParts.some((w) => /\p{Script=Han}/u.test(w)) && into.titleParts.every((w) => !/[A-Za-z]{2}/.test(w));
        const tailGrade = nextTokens.length <= (underChinese || hanOnlyTitle ? 24 : 12) ? tailGradeToken(nextTokens) : undefined;
        const codeAlone = into.titleParts.length === 0 && scan.tokens.length === 0 && nextWordy >= 1 && tailGrade !== undefined;
        const wrappedTitle = into.titleParts.length > 0 && nextWordy >= 4 && tailGrade !== undefined;
        if (numbersOnly || codeAlone || wrappedTitle) {
          const probe = { titleParts: [...into.titleParts], credits: undefined, grade: undefined, rawGrade: undefined } as RowScan;
          scanTokens(nextTokens, probe);
          const read = probe.credits !== undefined || probe.grade !== undefined || probe.rawGrade !== undefined;
          // The two new shapes must yield the credits AND a grade token, and
          // a title that reads as a course's — and, since the 2026-10-09
          // review (a footnote after a code line read as its row: "Approved
          // for graduate credit by petition   3   B+" gave grade S from
          // "Approved", "Credits applied toward the degree this semester
          // 12   3.5" gave credits 12), the grade must be the line's last
          // grade cell (tailGrade), never a pass or grade WORD read earlier
          // in it, and the words the continuation adds to the title may hold
          // no function word at all (PROSE_WORD_RE): a sentence says "from",
          // "by", "this", "is"; a course title that does ("Learning from
          // Data") is three words, which the numbers-only rule still reads.
          const added = probe.titleParts.slice(into.titleParts.length).map((w) => w.replace(/[^\p{L}]/gu, ''));
          const whole =
            probe.credits !== undefined &&
            (probe.grade !== undefined || probe.rawGrade !== undefined) &&
            probe.gradeText === tailGrade &&
            probe.titleParts.length > 0 &&
            courseLikeTitle(probe.titleParts) &&
            (underChinese || !added.some((w) => PROSE_WORD_RE.test(w)));
          if (numbersOnly ? read : whole) {
            continuationWords = probe.titleParts.length > into.titleParts.length;
            into.credits = probe.credits;
            into.grade = probe.grade;
            into.rawGrade = probe.rawGrade;
            into.titleParts = probe.titleParts;
            usedContinuation = true;
          }
        }
      }
    }
    // A candidate needs a code plus at least a credit value or a grade —
    // otherwise it is a header/footer line that happened to start with a code.
    // On a scan, a course line right under a row of its table, whose values
    // its own line does not hold (DGS 2026-12-10: a table's last row, its
    // values printed a line higher), is still that course: kept, its credits
    // and grade blank for the student and the row flagged — never dropped
    // between rows that read.
    const valuesUnread =
      ocrLines &&
      into.credits === undefined &&
      into.grade === undefined &&
      into.rawGrade === undefined &&
      into.titleParts.filter((w) => /\p{L}{3}/u.test(w)).length >= 2 &&
      courses.length > 0 &&
      rowLineOf.get(courses[courses.length - 1]!) === lineIndex - 1 &&
      rowBlocks[rowBlocks.length - 1] === termBlock;
    if (into.credits === undefined && into.grade === undefined && into.rawGrade === undefined && !valuesUnread) return lineIndex;
    // UCLA's one-digit course numbers alone in their cell ("PHYSICS 1A",
    // "ENGCOMP 3"; item 14): on a scan a digit alone in its cell is as often a
    // misread or a stray mark — Duke's grade key "LP 2.5" read "LP 2S", the
    // legend lines "RE 1" and "HPAL 6" on Tokyo's grading page (item 13's
    // full-ladder check, 2026-10-11) — so there such a row needs its credits
    // AND a grade, or an in-progress term, as every real row of UCLA's has.
    if (ocrLines && /^[A-Z]{2,10} \d[A-Z]{0,2}$/.test(lead.code) && (into.credits === undefined || (into.grade === undefined && !inProgressBlock))) return lineIndex;
    // A row graded TR is credit transferred in from another school (item 14,
    // 2026-10-11): Colleague prints such rows among the student's own, under
    // no transfer heading ("MATH-1200   Calculus I   TR   4.00   2021FA").
    // Left out like a transfer block's rows — the course belongs on its own
    // school's transcript — and counted in the note that says so.
    if ((into.rawGrade ?? into.gradeText ?? '').toUpperCase() === 'TR' && into.grade === undefined) {
      transferRowsSkipped += 1;
      return lineIndex;
    }
    // …as is a grade behind the key's transfer prefix ("3.00 TA" where the
    // key's "T*" is transfer credit, 2026-12-04), wherever it stands.
    if (into.grade === undefined && transferMarked(into.rawGrade ?? into.gradeText, legend)) {
      transferRowsSkipped += 1;
      return lineIndex;
    }
    // A row printed without its title, or with an unreadable one (a bilingual
    // transcript's non-Latin title), takes the plain wordy line just above
    // and/or the one after the row (after a consumed continuation line).
    const unreadable = into.titleParts.length > 0 && (into.titleParts.join(' ').match(/[\p{L}]/gu) ?? []).length < 4;
    let titleAbove = false;
    let titleBelow = false;
    /** The line below was taken because the title ended on a joining word:
     * on a record whose titles wrap, it may go on further (DGS 2026-12-25, a
     * title over three lines, invented: "Survey of the" / "Pottery of the" /
     * "Delta"). */
    let joinedBelow = false;
    // A Chinese title (DGS 2026-12-05, the three-line bilingual rows): its
    // English title is the plain line under the row; a continuation that
    // printed English words beside the values keeps those words alone.
    const hanTitle = /\p{Script=Han}/u.test(into.titleParts.join(' '));
    if (hanTitle && continuationWords) {
      into.titleParts = into.titleParts.filter((w) => !/\p{Script=Han}/u.test(w));
    } else if (into.titleParts.length === 0 || unreadable || hanTitle) {
      // A line an earlier row took as its title is never this row's.
      // (A colon in the line above is the title's own — "Sample Thinking: …",
      // 2026-12-09 — unless it ends a label.)
      const before = lineIndex - 1 === titleLineTaken ? undefined : titleStartLine(lines[lineIndex - 1]);
      const afterAt = lineIndex + (usedContinuation ? 2 : 1);
      const after = plainTitleLine(lines[afterAt]) ?? (hanTitle ? halfTitleFragment(lines[afterAt]) : undefined);
      const englishBelow = hanTitle && after !== undefined;
      // Under a three-line row, a plain line above that no row took ends the
      // title of the row before it (an invented "…Lore of the Northern" / "Lighthouses").
      const previous = courses[courses.length - 1];
      if (englishBelow && before !== undefined && lastCodedRowLine === lineIndex - 2 && previous !== undefined && !/\p{Script=Han}/u.test(previous.title ?? '')) {
        previous.title = sliceWhole(`${previous.title ?? ''} ${before}`.trim(), 150);
      }
      const found = englishBelow ? [after] : [before, after].filter((t): t is string => t !== undefined);
      if (found.length > 0) {
        into.titleParts = found.join(' ').split(' ');
        titleAbove = !englishBelow && before !== undefined;
        titleBelow = after !== undefined;
        if (after !== undefined) {
          lineIndex += 1; // consumed as a title, never as a row
          titleLineTaken = afterAt;
        }
      }
    }
    // A title printed centred over its row whose own cell starts mid-phrase
    // ("ABCD1701   in Sample Design …", invented; 2026-12-09) began on the
    // plain line above — a colon there is the title's own ("Sample
    // Thinking: …"); and one ending on a joining word ("… System of") goes
    // on in the plain line below.
    if (!titleAbove && into.titleParts.length > 0 && /^(?:in|and|of|for|the|to|with|on|at|by|from|or|an?)$/.test(into.titleParts[0]!) && lineIndex - 1 !== titleLineTaken) {
      const above = titleStartLine(lines[lineIndex - 1]);
      if (above !== undefined) {
        into.titleParts = [...above.split(' '), ...into.titleParts];
        titleAbove = true;
      }
    }
    if (!titleBelow && into.titleParts.length > 0 && /^(?:in|and|of|for|the|to|with|on|at|by|from|or|an?|&)$/i.test(into.titleParts[into.titleParts.length - 1]!)) {
      const belowAt = lineIndex + (usedContinuation ? 2 : 1);
      const below = plainTitleLine(lines[belowAt]);
      if (below !== undefined) {
        into.titleParts.push(...below.split(' '));
        titleBelow = true;
        joinedBelow = true;
        lineIndex += 1; // consumed as a title, never as a row
        titleLineTaken = belowAt;
      }
    }
    // Our engine's low-confidence lines only — never a scanner's own layer
    // (`ExternalParseOptions.scannerLayer`, review fix 2026-10-10).
    if (ocrLines && options.scannerLayer !== true && rowConfidence !== undefined && rowConfidence < OCR_CONFIDENCE_FLOOR && ocrJunkCode(lead, into)) return lineIndex;
    if (inProgressBlock && into.grade === undefined && into.rawGrade === undefined) into.grade = 'IP';
    const confidence = confidences?.[lineIndex];
    // OCR-only sanity check: real credit values come in half-credit steps, so
    // "3.6" is a misread ("3.0" with a 0→6 confusion) — flag, never silently fix.
    const oddCredits = confidences !== undefined && into.credits !== undefined && (into.credits * 2) % 1 !== 0;
    // The row's own year, if it prints one — with the course code removed
    // first, so "CSCI 2018" is never read as the year 2018 (2026-09-05).
    const codeDigits = lead.code.replace(/^[A-Z ]+[- ]?/, '');
    const withoutCode = (text: string) => text.replace(codeDigits, ' ');
    // (A title-first row prints no year of its own: the term header decides —
    // a summary box's "MAY 2022" merged onto the line is not the row's.)
    const yearLine = lead.titleFirst ? '' : withoutCode(usedContinuation ? `${line} ${lines[lineIndex + 1] ?? ''}` : line);
    // A year inside the title ("Lab for CS 2000", 2026-09-20) is not the row's.
    const yearMatch = YEAR_RE.exec(yearLine);
    // A date on the row (a semester-ending date before the code, a result
    // date after the grade — KTH, Peradeniya, 2026-09-26) places the row by
    // termOfDate when no term header covers it; a header's year is never
    // overridden by a row's date.
    const rowDate = lead.date ? (dateOnLine(lead.date) ?? isoOrEuropeanDate(lead.date)) : isoOrEuropeanDate(yearLine) ?? (currentYear === undefined ? dateOnLine(yearLine) : undefined);
    if (cellTerm === undefined && rowDate !== undefined && (currentYear === undefined || lead.date !== undefined)) {
      const t = termOfDate(rowDate);
      cellTerm = { year: t.year, season: t.season };
    }
    // A year the title holds — whole, or with a word glued on ("1960-Present",
    // red-team RT-096) — is the title's, never the row's term.
    const rowYear = cellTerm === undefined && rowDate === undefined && yearMatch && !into.titleParts.some((w) => w === yearMatch[1]! || w.startsWith(`${yearMatch[1]!}-`) || w.startsWith(`${yearMatch[1]!}–`)) ? yearMatch : null;
    // A remark printed in a column of its own after the title (DGS 2026-12-09).
    into.titleParts = (!titleAbove && !titleBelow ? remarkAfterTitle(flat, into.titleParts) : undefined) ?? into.titleParts;
    // On a scan, the table's rule between the code and the title read at the
    // title's start — "|Pollination", "[Swarming", or a "|" alone before it — is
    // no part of the title (DGS 2026-12-10), as ocr-clean.ts's
    // `withoutRuleMarks` already says of a cleaned ruled page's cells. A
    // bracket the title closes is its own.
    if (ocrLines) into.titleParts = titleRuleMarkOff(into.titleParts);
    courses.push({
      // "CS5321" / "CS-5321" → "CS 5321". Subject words are two letters or
      // more, so Columbia's "COMS W4111" keeps its capital on the number.
      // "CS5321" / "CS-5321" → "CS 5321". A second word of one or two letters is
      // part of the number (Columbia "COMS W4111", BITS "SS ZG519"), and
      // IIIT Hyderabad's "CS1.301" stays as printed (2026-09-26).
      courseId: /^[A-Z]{2}\d\.\d{3}$/.test(lead.code) ? lead.code : lead.code.replace(/^([A-Z]{2,}(?: [A-Z]{3,})?)[- ]?(\d{2,})/, '$1 $2'),
      title: sliceWhole(into.titleParts.join(' '), ocrLines && into.credits !== undefined && into.grade !== undefined ? 150 : 90) || undefined,
      credits: into.credits,
      grade: into.grade,
      rawGrade: into.rawGrade,
      // Inside a FALL/WINTER session a course number's suffix names its term
      // (Western's calendar, item 14, 2026-10-11): B, G, S and T are the second
      // term — the winter, read as the spring of the session's second year —
      // while A, F, Q, R (the first term) and E, Y, Z (the whole year) keep the
      // session's fall.
      ...(cellTerm === undefined && !rowYear && fallWinterSession !== undefined && /\d[BGST]$/.test(lead.code)
        ? { year: fallWinterSession + 1, season: 'spring' as const }
        : {
            year: cellTerm?.year ?? (rowYear ? Number(rowYear[1]) : currentYear),
            season: cellTerm?.season ?? (rowYear ? (seasonHere(yearLine) ?? currentSeason) : currentSeason),
          }),
      // A corrected cell keeps the row flagged (Batch C answer (4)).
      lowConfidence: (confidence !== undefined && confidence < OCR_CONFIDENCE_FLOOR) || oddCredits || ocrRead !== undefined || valuesUnread ? true : undefined,
      ...(ocrRead !== undefined ? { ocrRead } : {}),
      ...(ocrLines ? { sourceLines: { from: rowLine - (titleAbove ? 1 : 0), to: rowLine + (usedContinuation ? 1 : 0) + (titleBelow ? 1 : 0) } } : {}),
    });
    // A digit look-alike in the course number, on a scan or a scanner's layer
    // only: offered to the student, never applied (DGS 2026-10-12).
    if (ocrLines) {
      const last = courses[courses.length - 1]!;
      // Read from the number as printed: the course id is upper-cased, so a
      // small "l" for 1 ("MATH 2l0") had become "2L0" and was never offered
      // (round 5, item 19; DGS 2026-10-14).
      const idTail = /(\S+)$/.exec(last.courseId)?.[1] ?? '';
      const printedTail = (/(\S+)\s*$/.exec(lead.printed)?.[1] ?? '').slice(-idTail.length);
      const asPrinted = idTail !== '' && printedTail.toUpperCase() === idTail ? `${last.courseId.slice(0, -idTail.length)}${printedTail}` : last.courseId;
      // …and from the upper-cased id when the printed case offers none: a
      // small "i" printed for 1 reads "1I1" in the id box, and an I is one of
      // the ruled look-alikes (verification, reader-5, 2026-10-14).
      const suggestion = codeLookalikeSuggestion(asPrinted) ?? codeLookalikeSuggestion(last.courseId);
      if (suggestion !== undefined) {
        last.codeSuggestion = suggestion;
        // A confidently read line is flagged for its code, and says so — not
        // "OCR read this line poorly" (round 5, item 21; DGS 2026-10-14).
        if (!last.lowConfidence) last.evidence ??= 'code';
        last.lowConfidence = true;
      }
    }
    rowLevels.push(rowLevel ?? blockLevel);
    if (rowLevel === undefined && blockLevelNumbered) numberedLevel.add(courses[courses.length - 1]!);
    rowBlocks.push(termBlock);
    rowLineOf.set(courses[courses.length - 1]!, rowLine);
    lineOf.set(courses[courses.length - 1]!, rowLine);
    if (usedContinuation) lineIndex += 1; // the continuation line is consumed
    // A title printed on the row's own line, with the row's credits there too,
    // goes on in the lines below it (wrapped titles, 2026-12-04) — and may go
    // on after a page break.
    openTitleRow = undefined;
    if (!usedContinuation && !titleAbove && (!titleBelow || joinedBelow) && into.titleParts.length > 0 && into.credits !== undefined) {
      lineIndex += takeTitleLines(courses[courses.length - 1]!, lineIndex + 1);
      openTitleRow = courses.length - 1;
    }
    // A topics course's topic, on its own labelled line under the row ("ABC
    // 596   SPECIAL READINGS IN ABC   2.000   B+", then "Topic:   <the topic>" —
    // DGS 2026-12-05, a Duke record): part of the title, as a Banner topic
    // wrapped under its row is ("Topics in History: Maritime Trade …") — one
    // code under different topics is different courses (2026-11-07).
    // …or "Course Topic: <the topic>" (DGS 2026-12-06).
    // "Course Topic(s):" too (2026-12-09).
    const topic = /^\s*(?:course\s+)?topic(?:\(s\)|s)?\s*:\s*(\S.{2,80})$/i.exec(lines[lineIndex + 1] ?? '');
    if (topic && into.credits !== undefined && into.titleParts.length > 0) {
      const course = courses[courses.length - 1]!;
      course.title = sliceWhole(`${(course.title ?? '').replace(/[\s:]+$/, '')}: ${topic[1]!.replace(/\s+/g, ' ').trim()}`, 150);
      if (course.sourceLines) course.sourceLines = { ...course.sourceLines, to: Math.max(course.sourceLines.to, lineIndex + 1) };
      lineIndex += 1;
    }
    return lineIndex;
  };
  // The document's own Banner term key, read from every line that is not a
  // course row, BEFORE the rows — a legend printed after them names their
  // codes too (review 2026-10-09).
  for (const l of lines) if (!leadCode(l.replace(/\s{2,}/g, '  ').trim())) readBannerTermKey(l);
  // A consolidated memo of marks — two courses a line, each year of study a
  // band of two semesters, no course numbers (DGS 2026-12-09) — is read whole
  // by its own reader (marks-memo.ts); the line readers below then read no
  // course row from it. Its rows are code-less (CC15), their terms placed by
  // the admission year and the band, and the credits it says were earned
  // are the total the preview checks the rows against.
  const memo = readMarksMemo(lines, options.geometry);
  for (const r of memo?.rows ?? []) {
    lineNow = r.line;
    const term = memoRowTerm(r, memo!.admissionYear);
    const grade = r.letter !== undefined ? mapGrade(r.letter, legend) : undefined;
    const confidence = confidences?.[r.line];
    pushCodeless(
      {
        title: sliceWhole(r.title, 90),
        credits: r.credits,
        grade,
        rawGrade: grade === undefined ? r.letter : undefined,
        year: term?.year,
        season: term?.season,
        lowConfidence: (confidence !== undefined && confidence < OCR_CONFIDENCE_FLOOR) || r.ocrRead !== undefined ? true : undefined,
        ...(r.ocrRead ? { ocrRead: r.ocrRead } : {}),
        ...(ocrLines ? { sourceLines: { from: r.line, to: r.line } } : {}),
      },
      undefined,
    );
  }
  if (memo?.credits !== undefined) printedTotals.push({ scope: 'overall', earned: memo.credits });
  // A table read cell by cell under its printed column words (ocr-columns.ts,
  // `headedTables`) carries each row's own values: its rows are read from
  // them, code-less (CC15), and no course row is read from any other line of a
  // page that has one (a footer's or a seal's words are no course).
  const headedRows = new Set<ExternalCourseCandidate>();
  const headedPages = new Set(options.geometry?.flatMap((g) => (g?.headed ? [g.page] : [])));
  const readHeadedRow = ({ title, credits, mark }: NonNullable<LineGeometry['headed']>, lineIndex: number): void => {
    // No course: nothing to name or grade it by, or a table's own total, its
    // label the whole of the name ("Total Quality Management" is a course).
    if ((mark === '' && title === '') || HEADED_TOTALS_RE.test(title)) return;
    const grade = mark === '' ? undefined : mapGrade(mark, legend);
    const confidence = confidences?.[lineIndex];
    pushCodeless(
      {
        title: sliceWhole(title, 150),
        credits: asCredits(credits),
        grade,
        rawGrade: grade === undefined && mark !== '' ? mark : undefined,
        year: currentYear,
        season: currentSeason,
        lowConfidence: confidence !== undefined && confidence < OCR_CONFIDENCE_FLOOR ? true : undefined,
        ...(ocrLines ? { sourceLines: { from: lineIndex, to: lineIndex } } : {}),
      },
      undefined,
    );
    headedRows.add(courses[courses.length - 1]!);
    lastCodelessRowLine = lineIndex;
  };
  // The lone capital letters printed right after a row's code, before a
  // title word, and how many rows each heads (red-team RT-291, 2026-12-10): a
  // letter heading three rows or more is a flag column's (Georgia Tech's,
  // 2026-09-05), one heading fewer the title's first word.
  for (const raw of lines) {
    const [first, second] = leadCode(raw.replace(/\s{2,}/g, '  ').trim())?.tokens ?? [];
    if (first !== undefined && second !== undefined && /^[A-Z]$/.test(first) && /[\p{L}]{2}/u.test(second) && asCredits(second) === undefined) leadLetterCounts.set(first, (leadLetterCounts.get(first) ?? 0) + 1);
  }
  for (let lineIndex = 0; lineIndex < lines.length; lineIndex++) {
    const line = lines[lineIndex]!;
    lineNow = lineIndex;
    const headed = options.geometry?.[lineIndex]?.headed;
    if (headed) {
      readHeadedRow(headed, lineIndex);
      continue;
    }
    trackTermAndTransfer(line);
    if (termLineHere) termHeadings.set(lineIndex, { year: currentYear, season: currentSeason });
    if (namedStarts.has(lineIndex)) transferBlock = 'named';
    // "4.00 IN PROGRESS" after a row's credits is its in-progress mark, as
    // "IP" (2026-12-09: read as a grade "IN", the row asked for a grade).
    const flat = line.replace(/\s{2,}/g, '  ').trim().replace(/(\d[.,]\d{1,3})\s+IN\s+PROGRESS\s*$/i, '$1  IP');
    // A wrapped title that a page or column break cut (2026-12-04): its next
    // lines come right after "Institution Information continued:". The
    // page's own furniture between them changes nothing; a term or totals
    // line ends the title.
    if (termLineHere || TOTALS_LINE_RE.test(flat)) openTitleRow = undefined;
    if (openTitleRow !== undefined && BANNER_RESUMED_RE.test(line)) {
      lineIndex += takeTitleLines(courses[openTitleRow]!, lineIndex + 1);
      openTitleRow = undefined;
      continue;
    }
    // The transcript's own totals (item 11, 2026-10-11): recorded for the
    // preview's check, never a course row.
    readPrintedTotals(flat);
    // The course code at the row's start, read once: the level and degree
    // tests below ask whether the line is a course row, and the row reader
    // needs the tokens.
    const lead = leadCode(flat);
    if (!lead) {
      const header = readColumnHeader(flat, ocrLines);
      if (header) {
        if (lastHeaderCells.join('\u0000') !== headerInForce) termOverTable = false;
        headerInForce = lastHeaderCells.join('\u0000');
        columnKinds = header;
        headerGrades = { letters: 0, numbers: 0, letterGrades: 0 };
        if ((globalThis as any).__DEBUG_COLUMNS) console.log('HEADER', JSON.stringify(flat), header);
        continue;
      }
      // A header printed on two lines (F6, 2026-10-09): this line holds the
      // top halves of the next line's column words.
      const nextFlat = lines[lineIndex + 1]?.replace(/\s{2,}/g, '  ').trim();
      const joined = nextFlat !== undefined && !leadCode(nextFlat) ? joinedHeaderKinds(flat, nextFlat, ocrLines) : undefined;
      if (joined) {
        termOverTable = false;
        headerInForce = lastHeaderCells.join('\u0000');
        columnKinds = joined;
        headerGrades = { letters: 0, numbers: 0, letterGrades: 0 };
        if ((globalThis as any).__DEBUG_COLUMNS) console.log('HEADER (two lines)', JSON.stringify(flat), JSON.stringify(nextFlat), joined);
        lineIndex += 1;
        continue;
      }
    }
    if (readLevelMarkers(flat, lead)) continue;
    readDegreeSignals(flat, lead, lineIndex);
    const rowsBefore = courses.length;
    // A headed page's course rows are its cells'. A line outside them is a
    // course only with a code and a letter grade: a totals line in the other
    // script reads as a code and figures.
    const outsideTables = headedPages.has(options.geometry?.[lineIndex]?.page);
    if (!memo && (!outsideTables || lead?.tokens.some((t) => OUTSIDE_GRADE_RE.test(t)))) lineIndex = readCourseRow(line, flat, lead, lineIndex);
    for (const c of courses.slice(rowsBefore)) {
      if (c.codeMissing) lastCodelessRowLine = lineIndex;
      else lastCodedRowLine = lineIndex;
    }
  }
  // A scan printing each row's grade point after its grade (DGS 2026-12-18:
  // a bachelor's record whose scan lost a grade's sign, read a plus as a
  // letter and dropped the points' decimal points): the grade is checked against its
  // point on the record's own scale (`recordGradePoints`), as the memo's is
  // (2026-12-09) — a letter that agrees, or one no point of the scale
  // contradicts, is kept; a letter that disagrees gives no grade, and the
  // student chooses with both readings shown; a cell that is no letter takes
  // the letter its point names, when that letter is the only one holding the
  // point and the cell begins with it (invented: "Cv" and 2.3 are C+), else no
  // grade. The row's credits, when their point was lost ("20") on a record printing
  // its credits with one decimal three times at least, are put right as in
  // `ocrCellPlacesScan`. Only on a record printing three rows at least as
  // "credits, a plain letter, a point". Every change is flagged, the scan's
  // reading shown.
  if (ocrLines && !memo) {
    const tails = new Map<number, GradePointTail>();
    const keyPairs: [string, number][] = [];
    lines.forEach((l, i) => {
      const flat = l.replace(/\s{2,}/g, '  ').trim();
      if (leadCode(flat)) {
        const tail = gradePointTail(flat);
        if (tail) tails.set(i, tail);
        return;
      }
      const key = /(?:^|\s)([A-F][+-]?)\s+([0-4]\.\d)$/.exec(flat);
      if (key) keyPairs.push([key[1]!, Number(key[2])]);
    });
    const plain = [...tails.values()].filter((t) => PLAIN_LETTER_RE.test(t.grade));
    const scale = plain.length >= 3 ? recordGradePoints(keyPairs, plain.map((t) => [t.grade, t.points])) : undefined;
    const oneDecimal = [...tails.values()].filter((t) => /^\d\.\d$/.test(t.credits)).length;
    const twoDecimals = [...tails.values()].filter((t) => /^\d{1,2}\.\d\d$/.test(t.credits)).length;
    const sameGrade = (a: string, b: string): boolean => mapGrade(a, legend) !== undefined && mapGrade(a, legend) === mapGrade(b, legend);
    for (const c of scale ? courses : []) {
      const at = c.sourceLines?.from;
      const tail = at === undefined ? undefined : tails.get(at);
      if (!tail || c.codeMissing) continue;
      const read: { credits?: string; grade?: string } = { ...c.ocrRead };
      if (oneDecimal >= 3 && twoDecimals === 0 && /^[1-9]\d$/.test(tail.credits) && c.credits === Number(tail.credits)) {
        c.credits = Number(`${tail.credits[0]}.${tail.credits[1]}`);
        read.credits = tail.credits;
      }
      const holders = [...scale!].filter(([, v]) => v === tail.points).map(([l]) => l);
      let letter: string | undefined;
      let decided = false;
      if (PLAIN_LETTER_RE.test(tail.grade)) {
        const own = scale!.get(tail.grade);
        const agrees = own !== undefined ? own === tail.points : holders.every((h) => sameGrade(h, tail.grade));
        if (!agrees) {
          decided = true;
          read.grade = `${tail.grade} ${tail.pointsRaw}`;
        } else if (tail.glued !== undefined) {
          // The letter run into its point ("C20"): the letter, the cell shown.
          decided = true;
          letter = tail.grade;
          read.grade = tail.glued;
        }
      } else {
        decided = true;
        const grades = new Set(holders.map((h) => mapGrade(h, legend)));
        const first = /[A-F]/.exec(tail.grade)?.[0];
        if (holders.length > 0 && grades.size === 1 && !grades.has(undefined) && first === holders[0]![0]) {
          letter = holders.find((h) => mapGrade(h, legend) === h) ?? holders[0]!;
          read.grade = tail.grade;
        } else read.grade = `${tail.grade} ${tail.pointsRaw}`;
      }
      if (decided) {
        const g = letter === undefined ? undefined : mapGrade(letter, legend);
        c.grade = g;
        c.rawGrade = undefined;
      }
      if (read.credits !== undefined || read.grade !== undefined) {
        c.ocrRead = read;
        c.lowConfidence = true;
      }
    }
  }
  // A term header the scan lost or misread (DGS 2026-12-18: "Fix the misread
  // semester headings"). On a scan whose headers run oldest first, each term
  // closed by its printed totals, rows after a term's totals with no header
  // read before them sit under a header the engine lost — they took the term
  // above; and a header reading a term outside the two read around it
  // ("Spring 2032", "Summer 2031", "Fall 2032"; invented) was misread. Such a
  // block takes the term between the trusted headers around it when exactly
  // one fits (one term for each such block between them, in order) — and a
  // misread header only when that term has the season it reads. Otherwise
  // its rows take no term, the student enters it. Never at the record's ends
  // (nothing bounds the term there), never where the other headers do not run
  // oldest first (newest first, a transfer block's earlier terms) — since
  // 2026-12-25 judged run by run, below, for a file holding two records — and
  // a lost header only on a record closing two of its terms at least, and
  // half, with totals. Each row moved is flagged.
  if (ocrLines && !memo) {
    const order = (t: { year?: number; season?: Season }): number | undefined =>
      t.year === undefined || t.season === undefined ? undefined : t.year * 3 + (t.season === 'spring' ? 0 : t.season === 'summer' ? 1 : 2);
    const SEASON_AT: Season[] = ['spring', 'summer', 'fall'];
    // A term's totals: credits attempted or earned, or a GPA, with two figures
    // at least — not a column header naming the same words, not a sentence of
    // the key ("probation under a term CGPA 1.80", invented), not a course row.
    const termTotals = (l: string): boolean =>
      (l.match(/\d+(?:[.,]\d+)?/g) ?? []).length >= 2 && /\bcredits?\s+(?:attempted|earned)\b|\bc?gpa\b/i.test(l) && !/\b(?:course|title)\b/i.test(l) && !leadCode(l.replace(/\s{2,}/g, '  ').trim());
    const rowsAt = new Map<number, ExternalCourseCandidate[]>();
    for (const c of courses) if (c.sourceLines) rowsAt.set(c.sourceLines.from, [...(rowsAt.get(c.sourceLines.from) ?? []), c]);
    interface TermBlock { read?: number; inherited?: number; lost: boolean; closed: boolean; rows: ExternalCourseCandidate[] }
    const blocks: TermBlock[] = [];
    let current: TermBlock | undefined;
    lines.forEach((l, i) => {
      const head = termHeadings.get(i);
      if (head !== undefined) {
        current = { read: order(head), inherited: order(head), lost: false, closed: false, rows: [] };
        blocks.push(current);
      } else if (current !== undefined && termTotals(l)) {
        current.closed = true;
        return;
      }
      const here = rowsAt.get(i);
      if (here === undefined || current === undefined) return;
      if (current.closed) {
        current = { inherited: current.inherited, lost: true, closed: false, rows: [] };
        blocks.push(current);
      }
      current.rows.push(...here);
    });
    // A header with no rows read under it (a date in the key's prose) heads no term.
    const heads = blocks.filter((b) => !b.lost && b.rows.length > 0);
    const closedHeads = heads.filter((b) => b.closed).length;
    const lostSeen = closedHeads >= 2 && closedHeads * 2 >= heads.length;
    const kept = blocks.filter((b) => (b.lost ? lostSeen : b.rows.length > 0));
    const misread = new Set<TermBlock>();
    heads.forEach((b, j) => {
      const p = heads[j - 1]?.read;
      const nx = heads[j + 1]?.read;
      if (p !== undefined && nx !== undefined && b.read !== undefined && p < nx && (b.read < p || b.read > nx)) misread.add(b);
    });
    const trusted = heads.filter((b) => !misread.has(b));
    // Each run of headers going oldest first is a record of its own (DGS
    // 2026-12-25: a file printing the master's record first, then the
    // bachelor's): the rule works inside one, between two headers of the same
    // run, three headers long at least — never across the break between two.
    const segmentOf = new Map<TermBlock, number>();
    const segmentSize: number[] = [];
    trusted.forEach((b, j) => {
      const prev = trusted[j - 1]?.read;
      const seg = j === 0 ? 0 : b.read === undefined || prev === undefined || b.read < prev ? segmentSize.length : segmentSize.length - 1;
      segmentOf.set(b, seg);
      segmentSize[seg] = (segmentSize[seg] ?? 0) + 1;
    });
    for (let j = 0; j < kept.length; j++) {
      if (!kept[j]!.lost && !misread.has(kept[j]!)) continue;
      let end = j;
      while (end + 1 < kept.length && (kept[end + 1]!.lost || misread.has(kept[end + 1]!))) end++;
      const run = kept.slice(j, end + 1);
      const left = kept[j - 1];
      const right = kept[end + 1];
      const before = left?.read;
      const after = right?.read;
      j = end;
      if (before === undefined || after === undefined) continue;
      const seg = segmentOf.get(left!);
      if (seg === undefined || seg !== segmentOf.get(right!) || segmentSize[seg]! < 3) continue;
      const fits = Array.from({ length: Math.max(0, after - before - 1) }, (_, k) => before + 1 + k);
      const settled = fits.length === run.length && run.every((b, k) => b.lost || b.read! % 3 === fits[k]! % 3);
      run.forEach((b, k) => {
        for (const c of b.rows) {
          if (order({ year: c.year, season: c.season }) !== b.inherited) continue;
          c.year = settled ? Math.floor(fits[k]! / 3) : undefined;
          c.season = settled ? SEASON_AT[fits[k]! % 3] : undefined;
          c.lowConfidence = true;
        }
      });
    }
  }
  // CC15: a document that prints a course number on any row has no
  // code-less courses — a line there without a code is a total, a remark or
  // another school's credit — so the code-less rows go (and so do the
  // transfer lines of that shape the count would otherwise report).
  if (courses.some((c) => !c.codeMissing)) {
    for (let i = courses.length - 1; i >= 0; i--) {
      if (courses[i]!.codeMissing && !headedRows.has(courses[i]!)) {
        courses.splice(i, 1);
        rowLevels.splice(i, 1);
        rowBlocks.splice(i, 1);
      }
    }
  } else transferRowsSkipped += codelessSkipped;
  // A capital the PDF's kerning set apart from the rest of its word (invented: "T ables
  // of …", "F ieldwork", "Old Z odiac"; DGS 2026-12-05) is closed up
  // — only the letters such kerning parts (F T V W Y Z), before two or more
  // lower-case letters.
  for (const c of courses) if (c.title) c.title = c.title.replace(/(^|[\s(])([FTVWYZ]) (?=[a-z]{2})/g, '$1$2');
  // Ladok's module lines (item 14, 2026-10-11): under a course, its parts
  // print with a four-digit module code ("EDAN70   Project in Computer
  // Science   7.5 hp   G" and then "0107   Project report   4.5 hp   G").
  // In a document whose course codes lead with letters, a row whose whole
  // code is four digits is such a part, never a course of its own (UNAM's
  // all-numeric "0001" codes are a document of numeric codes, untouched).
  const letterLed = courses.filter((c) => /^[A-Z]/.test(c.courseId)).length;
  if (courses.length >= 5 && letterLed / courses.length >= 0.8) {
    const moduleCode = (i: number): boolean => /^\d{4}$/.test(courses[i]!.courseId);
    for (let i = courses.length - 1; i >= 0; i--) {
      let above = i - 1;
      while (above >= 0 && moduleCode(above)) above -= 1; // a course's modules print one after another
      if (moduleCode(i) && above >= 0 && /^[A-Z]/.test(courses[above]!.courseId)) {
        courses.splice(i, 1);
        rowLevels.splice(i, 1);
        rowBlocks.splice(i, 1);
      }
    }
  }
  // A second copy of the record (DGS 2026-12-07, secondCopyRows): its rows
  // go, and the preview says how many.
  const copyRows = secondCopyRows(
    courses,
    (c) => {
      const at = rowLineOf.get(c);
      return at === undefined ? undefined : { text: lines[at]!, confidence: confidences?.[at] };
    },
    rowBlocks,
  );
  for (let i = courses.length - 1; i >= 0; i--) {
    if (copyRows.has(i)) {
      courses.splice(i, 1);
      rowLevels.splice(i, 1);
      rowBlocks.splice(i, 1);
    }
  }
  // The record's closing degree line is the bachelor's conferral (DGS
  // 2026-10-15, closingBachelorsDate) when it comes after the last course row
  // — "in the end" — and before any legend, and nothing else on the record
  // dated the degree (a conferral or award line read above keeps its own
  // date; review of the fix). The record itself must be finished by then
  // (re-review of the fix: an unfinished record printing "… MAY 2027" was
  // accepted): no row in progress, a final result in its latest term, and
  // the date in that term or the next — a January or October conferral
  // after the fall or summer — never before it (an admission term, a prior
  // degree, a key's example). Of two such lines, the later date.
  const legendIndex = lines.findIndex((l) => /^\s*(?:transcript\s+key|legend|key\s+to\s+(?:the\s+)?transcript|guide\s+to\s+transcript|explanation\s+of\s+(?:the\s+)?transcript|grading\s+(?:system|scale|key))\b/i.test(l.replace(/\s{2,}/g, ' ').trim()));
  const legendStart = legendIndex < 0 ? lines.length : legendIndex;
  const lastRowLine = courses.some((c) => !c.codeMissing) ? lastCodedRowLine : lastCodelessRowLine;
  const termed = courses.filter((c) => c.year !== undefined && c.season !== undefined);
  const latestTerm = Math.max(...termed.map((c) => termIndex({ season: c.season!, year: c.year! })));
  const finalResult = (c: ExternalCourseCandidate): boolean => (c.grade !== undefined && c.grade !== 'IP') || (c.rawGrade !== undefined && /^\d/.test(c.rawGrade.trim()));
  const recordFinished =
    termed.length > 0 && !courses.some((c) => c.grade === 'IP') && termed.some((c) => termIndex({ season: c.season!, year: c.year! }) === latestTerm && finalResult(c));
  const closing = closingVoided || !recordFinished
    ? undefined
    : closingBachelors
        .filter((k) => {
          const term = termIndex(termOfDate(k.date));
          return k.at > lastRowLine && k.at < legendStart && term >= latestTerm && term <= latestTerm + 1;
        })
        .sort((a, b) => b.date.localeCompare(a.date))[0];
  if (closing !== undefined && bachelorsConferredOn === undefined) {
    bachelorsConferred = true;
    bachelorsConferredOn = closing.date;
  }
  // A finished record's own "Date of Graduation: July 2031" (invented;
  // 2026-12-09), in its last term or the next, on a record that names no
  // graduate degree anywhere, is the bachelor's conferral, as a closing
  // degree line is.
  if (bachelorsConferredOn === undefined && recordFinished && !closingVoided && !lines.some((l) => gradDegreeNameIn(l))) {
    for (const l of lines) {
      const flatLine = l.replace(/\s+/g, ' ');
      const m = /\b(?:date\s+of\s+graduation|graduation\s+date|date\s+graduated)\s*[:：]\s*(\S.*)$/i.exec(flatLine);
      if (!m || NOT_YET_RE.test(flatLine)) continue;
      const d = dateAfterLabel(flatLine, dayFirstDocument) ?? looseDateOnLine(m[1]!);
      if (d === undefined) continue;
      const term = termIndex(termOfDate(d));
      if (term >= latestTerm && term <= latestTerm + 1) {
        bachelorsConferred = true;
        bachelorsConferredOn = d;
      }
      break;
    }
  }
  // A Roman numeral glyph closing a title as OCR reads it (2026-12-09: "Ⅰ"
  // read as "[" or "|", "Ⅱ" as "[I" or "11", "Ⅲ" as "lll"): the numeral. Read
  // lines (OCR or a scanner's layer) only, after a word of the title.
  if (confidences !== undefined) {
    const NUMERAL_READ: Record<string, string> = { '[': 'I', '|': 'I', '[I': 'II', '|I': 'II', 'I[': 'II', 'I|': 'II', '11': 'II', ll: 'II', lI: 'II', Il: 'II', lll: 'III', Ill: 'III', IIl: 'III', lIl: 'III', llI: 'III', I11: 'III' };
    for (const c of courses) {
      // OCR can split off a final parenthesized label just inside
      // its opening bracket. Keep any space before the bracket.
      if (c.title) c.title = c.title.replace(/\( +(?=\p{L}[^()]*\)$)/u, '(');
      if (c.title) c.title = c.title.replace(/(\p{L}{3,}) (\S{1,3})$/u, (all, word: string, tail: string) => (NUMERAL_READ[tail] !== undefined ? `${word} ${NUMERAL_READ[tail]}` : all));
      // The same numeral in brackets, its strokes read as two kinds ("(1I)");
      // digits alone ("(11)") stay as printed.
      if (c.title) c.title = c.title.replace(/\(([1Il]{2,3})\)$/, (all, n: string) => (/[Il]/.test(n) && /[1l]/.test(n) ? `(${'I'.repeat(n.length)})` : all));
      // Both halves print the same short title and numeral. Do not
      // split ordinary words merely because they end in a stroke.
      if (c.title) c.title = c.title.replace(/^(\p{L}{3,}?)[lI]{3} - \1 III$/u, '$1 III - $1 III');
    }
    // A type column instead of codes, with several Roman sequences
    // including a paired first and second part. A lone 1 on other
    // records can be an Arabic part number and stays as printed.
    if (lines.some(l => /^type\s+course title\s+credits\s+grade$/i.test(l.trim()))) {
      const titles = courses.filter(c => c.codeMissing).map(c => c.title ?? '');
      const second = new Set(titles.filter(t => t.endsWith(' II')).map(t => t.slice(0, -3).toLowerCase()));
      if (second.size >= 2 && !titles.some(t => / [2-9]$/.test(t)) && titles.filter(t => t.endsWith(' I')).length >= 2 &&
          titles.some(t => t.endsWith(' 1') && second.has(t.slice(0, -2).toLowerCase()))) {
        for (const c of courses) {
          if (!c.codeMissing || !c.title || !/(\p{L}{3,}) 1$/u.test(c.title)) continue;
          c.title = c.title.slice(0, -1) + 'I';
          c.lowConfidence = true;
        }
      }
    }
  }
  // Per-row level (2026-09-05): the row's or block's own marker first; else,
  // with a dated bachelor's conferral, the row's term against that date; else
  // the closing totals line's level.
  const conferralTerm = bachelorsConferredOn ? termOfDate(bachelorsConferredOn) : undefined;
  courses.forEach((c, i) => {
    let level = rowLevels[i];
    if (level !== undefined && !numberedLevel.has(c)) c.levelPrinted = true;
    if (level === undefined && conferralTerm && c.year !== undefined) {
      if (c.season !== undefined) level = termIndex({ season: c.season, year: c.year }) <= termIndex(conferralTerm) ? 'undergraduate' : 'graduate';
      else if (c.year !== conferralTerm.year) level = c.year < conferralTerm.year ? 'undergraduate' : 'graduate';
    }
    if (level === undefined && retroLevel !== undefined && rowLevels.every((l) => l === undefined)) level = retroLevel;
    if (level !== undefined) c.level = level;
  });
  const levels = new Set(courses.map((c) => c.level).filter((l) => l !== undefined));
  // Adjacent-line graduate conferral (DGS 2026-10-09, transcript accuracy
  // program Batch C, answer (3) — it supersedes the 2026-09-03 same-line
  // rule for this labelled shape ONLY): a "Degree:" cell naming a graduate
  // degree, and on the line right above or below it a "Date of Graduation:"
  // cell with a date that reads ("Degree: Master of Engineering" / "Date of
  // Admission: August 2022   Date of Graduation: 30 June 2024", the
  // Chulalongkorn layout). BOTH labels are required: a "Program:" line, a
  // "Date of Admission:" alone, a date two lines away or a forecast
  // ("Expected Date of Graduation") is no evidence.
  // Review fix (2026-10-10): the label's value is its own cell's text or, when
  // that is empty, the NEXT cell only if that cell is no label itself —
  // "Date of Graduation:   Date of Issue: 15 March 2024" leaves the graduation
  // date empty; it never borrows the issue date. And the value must be a date
  // and nothing else (`bareDate`): "Withdrawn 2023-06-30" holds a date but
  // says the student left, so it is no conferral either.
  const LABEL_CELL_RE = /^[^:]{1,40}:(?:\s|$)/;
  const labelledCell = (line: string, label: RegExp): string | undefined => {
    const cells = line.split(/\s{2,}/).map((c) => c.trim());
    for (let i = 0; i < cells.length; i++) {
      const m = label.exec(cells[i]!);
      if (!m) continue;
      const own = m[1]!.trim();
      if (own !== '') return own;
      const next = (cells[i + 1] ?? '').trim();
      return LABEL_CELL_RE.test(next) ? '' : next;
    }
    return undefined;
  };
  const MONTH_WORD_RE = /\b(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\b\.?/gi;
  /** A value that reads as a date and holds nothing but the date: digits,
   * month names, ordinal endings and separators. */
  const bareDate = (value: string): boolean =>
    dateOnLine(value) !== undefined &&
    value
      .replace(MONTH_WORD_RE, ' ')
      .replace(/(\d)(?:st|nd|rd|th)\b/gi, '$1')
      .replace(/[\d\s,./-]/g, '') === '';
  const adjacentConferral = lines.some((l, i) => {
    const degree = labelledCell(l, /^degree\s*:\s*(.*)$/i);
    if (degree === undefined || !gradDegreeNameIn(degree) || NOT_AWARDED_RE.test(l) || NOT_YET_RE.test(l) || NOT_COMPLETE_RE.test(l) || NOT_CONFERRED_STATUS_RE.test(l)) return false;
    return [lines[i - 1], lines[i + 1]].some((n) => {
      if (n === undefined || NOT_YET_RE.test(n)) return false;
      const date = labelledCell(n, /^date\s+of\s+graduation\s*:\s*(.*)$/i);
      return date !== undefined && bareDate(date);
    });
  });
  const degreeConferred =
    blockConferredGrad ||
    lines.some((l) => saysConferred(l) && gradDegreeIn(l) && !NOT_COMPLETE_RE.test(l) && !NOT_CONFERRED_STATUS_RE.test(l)) ||
    adjacentConferral ||
    undefined;
  // Quarter system (2026-09-11): the word "quarter" in a term header ("Fall
  // Quarter 2023", "Autumn Qtr 2023 Graduate") or in a credits heading
  // ("Quarter Units", "Qtr Hrs"). Nothing weaker — a lone "Winter" term can be
  // a January session on a semester calendar. Two more shapes (DGS 2026-09-20):
  // term headers that use Autumn AND Winter AND Spring (a three-season year is
  // a quarter calendar; a semester school says Fall), and WPI's lettered
  // seven-week terms (two or more of A–D).
  // (legendStart: where the transcript's key begins — above, with the closing degree line.)
  // A term's GPA labelled with the term's name, printed with its value
  // ("Trimester GPA: 3.47", North South University; DGS 2026-10-10, answer
  // 4c) is the registrar saying what its terms are — read for quarters too,
  // so the two calendars are read alike. Only the label with a number after
  // it, before any legend: a key's sentence ("three academic terms in each
  // academic year in the trimester system", "prior transcripts show quarter
  // hours") may describe another era, and is not read.
  const termGpaLabel = (word: RegExp): boolean => {
    const label = new RegExp(`${word.source}\\s+(?:g\\.?\\s?p\\.?\\s?a\\.?|grade\\s+point\\s+average)\\s*:?\\s*\\d`, 'i');
    return lines.slice(0, legendStart).some((l) => label.test(l));
  };
  const termHeaders = lines.filter((l) => (TERM_WORD_RE.test(l) || WISE_RE.test(l) || SOSE_RE.test(l)) && YEAR_RE.test(l) && l.replace(/\s{2,}/g, ' ').length < 60);
  const autumnWinterSpring = [/\bautumn\b/i, /\bwinter\b/i, /\bspring\b/i].every((re) => termHeaders.some((l) => re.test(l)));
  const wpiTerms = new Set(termHeaders.map((l) => WPI_TERM_RE.exec(l)?.[1]?.toUpperCase()).filter((t) => t !== undefined));
  const quarterSystem =
    lines.some((l) => /\b(fall|spring|summer|autumn|winter)\s+(quarter|qtr)\b/i.test(l) && YEAR_RE.test(l)) ||
    // A credits heading that says quarter — a column header or a short label,
    // never legend prose ("prior transcripts show quarter hours", Utah / Ohio
    // State keys, 2026-09-26) and nothing at or after a legend heading.
    lines.slice(0, legendStart).some((l) => /\b(quarter|qtr)\s+(units?|hours?|hrs?|credits?)\b/i.test(l) && l.replace(/\s{2,}/g, ' ').trim().length < 60 && !/\b(is|are|was|were|show|shown|prior|converted|conversion|equal|equals)\b/i.test(l)) ||
    autumnWinterSpring ||
    wpiTerms.size >= 2 ||
    termGpaLabel(/\b(?:quarter|qtr)/i) ||
    // A term's totals line labelled "Quarter Total" with its figures (DGS
    // 2026-12-17) — the registrar naming its terms, as a term GPA label does.
    lines.slice(0, legendStart).some((l) => /^\s*quarter\s+totals?\b.*\d/i.test(l)) ||
    // A key that says this record's credits ARE quarter hours — Oregon's
    // "Undergraduate and graduate credits are recorded in quarter hours"
    // (item 14, 2026-10-11) — in the present tense, never "prior …".
    lines.some((l) => /\bcredits?\s+(?:are|is)\s+(?:recorded|given|reported|expressed)\s+in\s+quarter\s+(?:hours|units|credits)\b/i.test(l) && !/\b(prior|before|until|converted|conversion)\b/i.test(l))
      ? (true as const)
      : undefined;
  const trimesterSystem =
    !quarterSystem &&
    (lines.some((l) => /\b(fall|spring|summer|autumn|winter)\s+(trimester|tri)\b/i.test(l) && YEAR_RE.test(l)) ||
      lines.some((l) => /\btrimester\s+(units?|hours?|hrs?|credits?)\b/i.test(l)) ||
      termGpaLabel(/\btrimester/i))
      ? (true as const)
      : undefined;
  // Spelled out for everyone who reads it (DGS 2026-09-08): the student,
  // the DGS review request and the Grad Admin's credit transfer request.
  const named = withCampus(guessedUniversity(lines), lines);
  // Johns Hopkins prints school.department.course, "EN.601.433"; its two-cell
  // layout reads the same code as "EN 601.433". Written back in the school's
  // dotted form, so both readings are one course on the page, in the review
  // request and in the sheet (red-team RT-285; Rutgers' three cells are
  // written "01:198:416" likewise). For Johns Hopkins only: elsewhere
  // "EE 601.001" is course 601, section 001.
  if (isJohnsHopkins(named.university)) {
    for (const c of courses) {
      const two = /^([A-Z]{2}) (\d{3}\.\d{3})$/.exec(c.courseId);
      if (two) c.courseId = `${two[1]!}.${two[2]!}`;
    }
  }
  if (ocrLines) for (const [c, suggestion] of subjectSlipSuggestions(courses)) {
    c.codeSuggestion = suggestion;
    if (!c.lowConfidence) c.evidence ??= 'code';
    c.lowConfidence = true;
  }
  // "Is this a transcript at all?" (DGS 2026-10-10, answer 4a — the gate
  // proposed on 2026-10-09, adopted as proposed): ONE course row, no
  // institution named and no GPA or totals line is a course outline, not a
  // record (the McGill project's outline page read "COMP 250 001 Intro to
  // Computer Science 3" as a course). Its row is not offered; the cost the
  // DGS accepted is that a one-course transcript with neither a name nor a
  // total is typed by hand. A text layer only: a scan's rows are all kept.
  // "Names no institution" is read widely (review, 2026-10-10): besides a
  // name the reader recognised, any short line with an institution word or a
  // record title ("UCLA Extension", "Georgia Tech", "Official Transcript")
  // keeps the row, and so does a transfer row the parser set aside — the
  // document then printed more than one course.
  const notATranscript =
    !ocrLines &&
    courses.length === 1 &&
    transferRowsSkipped === 0 &&
    named.university === undefined &&
    !lines.some((l) => l.replace(/\s{2,}/g, ' ').trim().length < 60 && INSTITUTION_OR_RECORD_RE.test(l)) &&
    !lines.some((l) => RECORD_FIGURES_RE.test(l));
  // The totals lines with the rows each names (item 11).
  const totalsRead: PrintedTotals[] = printedTotals.map(({ block, ...t }) => (block === undefined ? t : { ...t, rows: rowBlocks.flatMap((b, i) => (b === block ? [i] : [])) }));
  // Cell evidence on a scan (DGS 2026-10-11, item 13). The engine's confidence
  // flags a line it read poorly; a confident misread — "3" read as "8", a
  // grade cell that took the credits' "3.0" — passes it. Three facts of the
  // document flag such a row all the same: a credit value no other row of the
  // document has (four rows or more); a mark that is not a grade the app
  // reads AND has a digit or a stray sign in it (a mark of letters alone —
  // McGill's K, L, NR, WL, Banner's NG — is one the school prints, not
  // evidence: flagging those cost 9–11 right rows for 1–2 wrong ones); a term
  // whose rows do not add up to the transcript's own totals line. Measured on
  // the OCR bench's medium set (L2 and L5, the other universities' documents,
  // the same OCR lines before and after): the wrong rows flagged rose from
  // two thirds to nearly nine in ten (L2 67.5 → 86.7 %, L5 65.8 → 88.6 %) at
  // no cost in flag precision (60.9 → 61.5 %, 66.7 → 66.7 %). A text layer is
  // never touched.
  if (confidences !== undefined && !notATranscript) {
    const counts = new Map<number, number>();
    for (const c of courses) if (c.credits !== undefined) counts.set(c.credits, (counts.get(c.credits) ?? 0) + 1);
    const withCredits = courses.filter((c) => c.credits !== undefined).length;
    const offTotals = new Set<number>();
    if (totalsRead.length > 0) {
      const aligned = courses.map((c) => (c.season !== undefined && c.year !== undefined && c.credits !== undefined ? { term: { season: c.season, year: c.year }, credits: c.credits, grade: c.grade ?? '' } : undefined));
      for (const m of checkTotals(aligned, totalsRead)) {
        const t = totalsRead.find((x) => x.scope === m.scope && x.term === m.term);
        for (const i of t?.rows ?? []) offTotals.add(i);
      }
    }
    courses.forEach((c, i) => {
      if (c.lowConfidence) return;
      const evidence = withCredits >= 4 && c.credits !== undefined && counts.get(c.credits) === 1 ? 'credits' : c.grade === undefined && c.rawGrade !== undefined && /[^\p{L}+\-\u2212 ]/u.test(c.rawGrade) ? 'mark' : offTotals.has(i) ? 'totals' : undefined;
      if (evidence) {
        c.lowConfidence = true;
        c.evidence = evidence;
      }
    });
  }
  return {
    ...(quarterSystem ? { quarterSystem } : {}),
    ...(trimesterSystem ? { trimesterSystem } : {}),
    hasTextLayer: true,
    looksLikeNotreDame,
    ...named,
    degreeConferred,
    bachelorsConferredOn,
    ...(bachelorsConferred || bachelorsConferredOn !== undefined ? { bachelorsConferred: true as const } : {}),
    ...(bachelorsNamed ? { bachelorsNamed: true as const } : {}),
    mixedLevels: levels.size > 1 ? true : undefined,
    transferRowsSkipped: transferRowsSkipped > 0 ? transferRowsSkipped : undefined,
    ...(copyRows.size > 0 && !notATranscript ? { copyRowsDropped: copyRows.size } : {}),
    ...(notATranscript ? { notATranscript: true as const } : {}),
    ...(/\p{Script=Cyrillic}/u.test(allText) ? { nonLatinScript: true as const } : {}),
    ...(CYRILLIC_CODE_LINE.test(allText) ? { cyrillicCodes: true as const } : {}),
    ...(totalsRead.length > 0 && !notATranscript ? { printedTotals: totalsRead } : {}),
    courses: notATranscript ? [] : courses,
  };
}

/** The rows of a SECOND COPY of the record, as indices into `courses` (DGS
 * 2026-12-07: a scanned bachelor's record whose pages are printed twice, in
 * English and then in the language the school issues it in; the English
 * reader read the second copy as garbled titles beside the same numbers, and
 * offered every course twice). A second copy is the first one's courses
 * again — every row of it repeats the course number of an EARLIER row — in
 * the first one's order, after all of it, and each repeated row prints the
 * same numbers as the row it repeats: its credits, its mark, its date, as its
 * own line prints them (the digits after the course number; one row's list
 * runs inside the other's, so a stray digit in a garbled title, or a date
 * printed "2031 06" against "2031-06", still agrees). Taken as a copy only
 * with three such rows at least, and two in three of the repeated rows
 * agreeing:
 *  - a course retaken prints another term and, mostly, another grade;
 *  - a course numbered alike every term (research, a seminar) repeats ONE
 *    earlier row, never a run of different rows in order;
 *  - and a retaken course sits among the record's new courses, not after
 *    the whole record.
 * Of the two copies the one read better stays, whole: on a scan the copy
 * whose repeated lines the engine read with more confidence on average (one
 * line of the better copy may come out at 0 — a whole copy is the evidence,
 * never one line), on a text layer the copy with more Latin-letter titles (an
 * English reader's), else the first. Every row of the record that is not
 * repeated stays as read. */
export function secondCopyRows(
  courses: readonly ExternalCourseCandidate[],
  lineOf: (c: ExternalCourseCandidate) => { text: string; confidence?: number } | undefined,
  blocks?: readonly number[],
): Set<number> {
  const drop = new Set<number>();
  const firstAt = new Map<string, number>();
  const pairs: { original: number; repeat: number }[] = [];
  courses.forEach((c, i) => {
    if (c.codeMissing || c.courseId === '') return;
    const key = c.courseId.replace(/[\s-]+/g, '').toUpperCase();
    const at = firstAt.get(key);
    if (at === undefined) firstAt.set(key, i);
    else pairs.push({ original: at, repeat: i });
  });
  if (pairs.length < 3) return drop;
  // In the first copy's order, and after all of it.
  for (let k = 1; k < pairs.length; k++) if (pairs[k]!.original <= pairs[k - 1]!.original) return drop;
  if (pairs[pairs.length - 1]!.original >= pairs[0]!.repeat) return drop;
  // The numbers each line prints after its course number.
  const numbersOf = (c: ExternalCourseCandidate): number[] | undefined => {
    const line = lineOf(c)?.text;
    if (line === undefined) return undefined;
    const digits = /(\d+)\D*$/.exec(c.courseId)?.[1];
    const at = digits === undefined ? -1 : line.indexOf(digits);
    const after = at < 0 ? line : line.slice(at + digits!.length);
    const numbers = [...after.matchAll(/\d+/g)].map((m) => Number(m[0]));
    // A row printing its figures before its code ("4   60   XQ01234   …",
    // DGS 2026-12-16): those figures, when none follow it.
    return numbers.length >= 2 || at < 0 ? numbers : [...line.slice(0, at).matchAll(/\d+/g)].map((m) => Number(m[0]));
  };
  const runsInside = (short: number[], long: number[]): boolean => {
    let j = 0;
    for (const n of long) if (j < short.length && n === short[j]) j += 1;
    return j === short.length;
  };
  // Equal digits are not enough (red-team RT-098, 2026-12-11): a row
  // printing decimal credits and a letter grade under a term header — "3.00
  // F", then "3.00 B" next term — gives the same numbers. Two rows are no
  // copy when a grade was read on both and they differ (a retake; a copy in
  // another language may leave its grade unread, so only two read grades
  // count), or when the repeat sits under a term header read after the first
  // copy ended that names another term than the original's (a course taken
  // again). A copy that prints its term headers again repeats the same
  // terms, and one whose term lines go unread sits under the first copy's
  // last term, so neither is refused; a row printing its own year is judged
  // by its numbers alone.
  // A flagged row's grade is no evidence (a scan's misread), nor is a mark in
  // figures (the digits below compare those, misreads allowed).
  const sameGrade = (a: ExternalCourseCandidate, b: ExternalCourseCandidate): boolean => {
    if (a.lowConfidence || b.lowConfidence) return true;
    if (a.grade !== undefined && b.grade !== undefined) return a.grade === b.grade;
    const word = (c: ExternalCourseCandidate): string | undefined => {
      const raw = c.rawGrade?.replace(/\s+/g, '').toUpperCase();
      return raw !== undefined && /^[A-Z][A-Z+-]*$/.test(raw) ? raw : undefined;
    };
    const [x, y] = [word(a), word(b)];
    return a.grade !== undefined || b.grade !== undefined || x === undefined || y === undefined || x === y;
  };
  const copyStart = pairs[0]!.repeat;
  const laterTerm = (original: number, repeat: number): boolean => {
    if (blocks === undefined || blocks[repeat] === undefined || blocks[copyStart - 1] === undefined) return false;
    if (blocks[repeat]! <= blocks[copyStart - 1]!) return false;
    const a = courses[original]!;
    const b = courses[repeat]!;
    if (b.year !== undefined && (lineOf(b)?.text ?? '').includes(String(b.year))) return false;
    return (a.year !== undefined && b.year !== undefined && a.year !== b.year) || (a.season !== undefined && b.season !== undefined && a.season !== b.season);
  };
  const agree = (original: number, repeat: number): boolean => {
    const a = courses[original]!;
    const b = courses[repeat]!;
    if (!sameGrade(a, b) || laterTerm(original, repeat)) return false;
    const x = numbersOf(a);
    const y = numbersOf(b);
    if (x === undefined || y === undefined) return false;
    const [short, long] = x.length <= y.length ? [x, y] : [y, x];
    return short.length >= 2 && runsInside(short, long);
  };
  const agreeing = pairs.filter((p) => agree(p.original, p.repeat));
  if (agreeing.length < 3 || agreeing.length * 3 < pairs.length * 2) return drop;
  const latin = (c: ExternalCourseCandidate): boolean => /\p{Script=Latin}/u.test(c.title ?? '');
  const mean = (side: 'original' | 'repeat'): number | undefined => {
    const values = pairs.map((p) => lineOf(courses[p[side]]!)?.confidence);
    return values.every((v) => v !== undefined) ? values.reduce((sum: number, v) => sum + v!, 0) / values.length : undefined;
  };
  const [first, second] = [mean('original'), mean('repeat')];
  const latinCount = (side: 'original' | 'repeat'): number => pairs.filter((p) => latin(courses[p[side]]!)).length;
  // On a text layer whose copies are both in Latin letters (DGS 2026-12-16:
  // a Brazilian record, then its English translation), the copy whose
  // titles carry more English function words is the English reader's.
  const englishCount = (side: 'original' | 'repeat'): number =>
    pairs.filter((p) => /\b(?:of|and|to|in|the|for|with|on)\b/i.test(courses[p[side]]!.title ?? '')).length;
  const repeatsBetter =
    first !== undefined && second !== undefined && first !== second
      ? second > first
      : latinCount('repeat') !== latinCount('original')
        ? latinCount('repeat') > latinCount('original')
        : englishCount('repeat') > englishCount('original');
  for (const p of pairs) drop.add(repeatsBetter ? p.original : p.repeat);
  return drop;
}

/** A line any academic record prints and a course outline does not: a GPA,
 * a grade-point or quality-point figure, a total, a cumulative line, credits
 * or hours earned (the transcript gate, DGS 2026-10-10 answer 4a). Broad on
 * purpose — every match keeps a document's one row offered. */
const RECORD_FIGURES_RE =
  /\b(?:[cs]?gpa|[sc]pi|wam|g\.\s?p\.\s?a|qpa|grade\s+points?|quality\s+points?|totals?|cumulative|cum\.?\s+(?:gpa|credits?|hours?)|weighted\s+(?:average|percentage|mean)|average\s+(?:mark|grade|score|percentage)|(?:credits?|hours?|hrs|units?|ects)\s+(?:earned|attempted|passed|obtained)|earned\s+(?:credits?|hours?|hrs|units?))\b/i;
/** A short line naming an institution or a record (the transcript gate): a
 * name the university reader does not recognise still names one. */
const INSTITUTION_OR_RECORD_RE =
  /\b(?:universit\w*|universidad|universidade|università|college|institut\w*|school|extension|polytechnic|polytechnique|academy|tech|transcript|academic\s+record|record\s+of)\b/i;

