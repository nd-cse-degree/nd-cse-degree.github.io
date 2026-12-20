// A consolidated memo of marks (DGS 2026-12-09: "Yes, the memo next").
//
// Some universities issue, at the end of a degree, one page that lists every
// course of every year of study. Its header prints "S.No   SUBJECT TITLE
// GRADE POINT   GRADE   CREDITS" twice across the page; each year has a band
// line, "I SEMESTER   II YEAR   II SEMESTER", with the year's first semester
// on the left and its second on the right — so each printed line carries two
// courses; and the page closes with the credits earned ("Number of Credits
// registered and secured are …"). No course numbers are printed, and no terms:
// the year the student was admitted ("Year of Admission : 2015-2016") and the
// band's place in the memo name them — the first semester of the Nth year is
// the fall of the admission year + N − 1, the second the spring after it, the
// rule the reader already applies to a session and a level (BUET's "Session"
// and "Level-2 Term-I", 2026-09-26).
//
// The memo arrives as a scan. Its lines come back with the table's rules read
// as bars, brackets and stray letters between the cells, the grade letter O
// read as a zero, a credit value's decimal point lost ("45" for 4.5) or a rule
// read as a 1 before it ("16.0" for 6.0). So each row is read from its own landmarks:
// its serial number, then a title of words, then the grade point, the grade
// letter and the credits — the grade point and the letter checked against
// each other on the memo's ten-point scale, and the scan's own reading shown
// beside any cell put right. A course printed with dashes for its grade point
// and grade and 0.0 credits (a course the memo counts without credit) is
// no row. A line that holds one course is placed by evidence only: the other
// column's cells read without their title; on a scan, where its title begins
// across the page against where the lines holding two courses begin theirs
// (DGS 2026-12-09: the words' places, which the text of a line does not keep);
// or a serial number that continues one column's count and not the other's.
// Otherwise its term is left for the student, never guessed.
//
// Pure: lines (and a scan's geometry) in, rows out. external.ts turns the rows
// into code-less course rows (CC15: the student types each course's id).
import type { LineGeometry, OcrLineRun } from './ocr-lines.ts';

/** A row of the memo as read. */
export interface MemoRow {
  title: string;
  credits?: number;
  /** The grade letter as the memo prints it (O, A+, A, B+, B, C) — the
   * letter cell and the grade point beside it agreeing, or one of them read
   * where the other was not. Undefined when neither was read, or when they
   * disagree (`ocrRead.grade` then shows both). */
  letter?: string;
  /** The scan's own reading of a cell the reader put right. */
  ocrRead?: { credits?: string; grade?: string };
  /** The year of study the row's band names (1 = the first band). */
  yearOfStudy: number;
  /** 1 = the band's left column (the year's first semester), 2 = its right;
   * undefined when the text cannot tell which. */
  semester?: 1 | 2;
  /** The line the row was read from (an index into the lines given). */
  line: number;
}

export interface MemoRead {
  rows: MemoRow[];
  /** The first year of "Year of Admission : 2015-2016". */
  admissionYear?: number;
  /** The credits the memo says were earned in all. */
  credits?: number;
}

/** A band line: "I SEMESTER   III YEAR   II SEMESTER" — the scan's roman
 * numerals are not read (they come back as 1, l, |, Il, glued to the word),
 * only the words: "semester", then "year", then "semester", in that order. An
 * in-order search, not /SEMESTER.*YEAR.*SEMESTER/i — the same answer, but that
 * pattern cost cubic time on a long line of "SEMESTER … YEAR …" (red-team
 * RT-112), and it runs on every line of every document. */
function namesBand(line: string): boolean {
  const text = line.toLowerCase();
  const first = text.indexOf('semester');
  if (first < 0) return false;
  const year = text.indexOf('year', first + 'semester'.length);
  return year >= 0 && text.indexOf('semester', year + 'year'.length) >= 0;
}
/** The table's header, printed once per half of the page. */
const HEADER_RE = /SUBJECT\s+TITLE.*SUBJECT\s+TITLE/i;
const MEMO_TITLE_RE = /\bMEMO\s+OF\s+MARKS\b/i;
const ADMISSION_RE = /\byear\s+of\s+admission\s*:?\s*((?:19|20)\d{2})\b/i;
const CREDITS_TOTAL_RE = /\bnumber\s+of\s+credits\b\D{0,40}?(\d{2,3}(?:[.,]\d{1,2})?)(?!\d)/i;

/** The ten-point scale the memo's grade points are on. */
const SCALE: Readonly<Record<number, string>> = { 10: 'O', 9: 'A+', 8: 'A', 7: 'B+', 6: 'B', 5: 'C' };

/** Where a row begins: its serial number (1 to 19, or the "o" a scan reads
 * for a 9) after a space, a rule or a stray mark, then a rule or a space,
 * then the title's first letter. */
const ROW_START_RE = /(?:^|[\s|[\]{}()\\/.'"‘’])(1\d|[1-9]|[oO])(?:\s*[|[\]{}()'"‘’]\s*|\s+)(?=[A-Za-z])/g;
/** A row whose serial number the scan lost or misread: a title whose first
 * word has four letters or more (it must have cells after it to be a row). */
const UNNUMBERED_START_RE = /(?:^|[\s|[\]{}()'"‘’.,:;©])(?=[A-Za-z]{4,})/g;
const TITLE_WORD = String.raw`[A-Za-z][A-Za-z+&'.,/-]*[*^?»]?`;
/** The title: words; a lone "&", "/" or "-" only between two of them, so a
 * dash cell after a title is never taken into it; a lone mark ("*", "^"). */
const TITLE_RE = new RegExp(String.raw`^${TITLE_WORD}(?:\s+(?:${TITLE_WORD}|[&/-](?=\s+[A-Za-z])|[*^?»](?=\s|$)))*`);
/** A roman numeral after a dash ends a title ("… - II", "…-1": a scan's 1
 * for I; "=I"). */
const ROMAN_AFTER_DASH_RE = /^\s*[-–=~]\s*(?:[1Il|]{1,3}|IV|VI{0,3})(?=\s|$)/;
/** A dash alone in a cell (or a scan's tildes): the grade point or grade of
 * a course without them. */
const LONE_DASH_RE = /(?:^|[\s|[\]{}()=_:;.,])[-–—~]{1,3}(?=$|[\s|[\]{}()=_:;.,])/;
/** A title the memo marks with a sign ("*", "^"): a course its key sets
 * apart, outside the aggregate or without credit. */
const MARKED_TITLE_RE = /[*^»]\s*$/;

/** The letter a grade cell reads as, its look-alikes put right: a zero for
 * O, an 8 for B, a doubled or lower-case C. */
function letterOf(raw: string): string | undefined {
  const t = raw.toUpperCase().replace(/[^A-Z0-9+]/g, '');
  if (/^[O0]$/.test(t)) return 'O';
  if (t === 'A+' || t === 'A' || t === 'B+' || t === 'B') return t;
  if (t === '8') return 'B';
  if (/^\d?C{1,2}\d?$/.test(t)) return 'C';
  return undefined;
}

interface Values {
  dash?: true;
  letter?: string;
  credits?: number;
  ocrRead?: { credits?: string; grade?: string };
  /** The text after the credits value, when one was read. */
  after?: string;
}

/** The cells after a title: grade point, grade letter, credits. */
function readValues(text: string): Values {
  // Stray letters past the cells (a rule read as a word) end them.
  const cut = /[A-Za-z]{4,}/.exec(text);
  const v = cut ? text.slice(0, cut.index) : text;
  if (LONE_DASH_RE.test(v)) return { dash: true };
  const out: Values = {};
  let pos = 0;
  let gpLetter: string | undefined;
  let gpRaw: string | undefined;
  // The grade point: the first number on the scale — or the second, past a
  // stray number a misread title word left ("172" before "9/A+").
  const runs = [...v.matchAll(/\d+/g)].slice(0, 2);
  for (const run of runs) {
    const digits = run[0];
    const gp = digits.startsWith('10') ? 10 : Number(digits[0]);
    if (SCALE[gp] === undefined) continue;
    if (/[.,:]\s*\d/.test(v.slice(run.index + digits.length, run.index + digits.length + 2)) && digits.length === 1) continue; // "3.0": the credits, not a grade point
    gpLetter = SCALE[gp];
    gpRaw = digits;
    pos = run.index + (gp === 10 ? 2 : 1);
    break;
  }
  // The grade letter: an O glued to a grade point of 10 ("100" is 10, O), or the
  // next short token past the rules (an 8 or a 0 glued to the credits too:
  // "6/815" is 6, B, 1.5).
  let tokenRaw: string | undefined;
  if (gpLetter === 'O' && v[pos] === '0') {
    tokenRaw = '0';
    pos += 1;
  } else {
    const skip = /^[\s|[\]{}()/\\:;,.=_~!'"`‘’-]*/.exec(v.slice(pos))![0].length;
    const token = /^(?:[A-Za-z]{1,2}\+?|[08](?![.,:]?\d)|[08](?=1?[1-9][05](?!\d))|\d[A-Za-z])/.exec(v.slice(pos + skip));
    if (token) {
      tokenRaw = token[0];
      pos += skip + token[0].length;
    }
  }
  const tokenLetter = tokenRaw === undefined ? undefined : letterOf(tokenRaw);
  if (gpLetter !== undefined && tokenLetter !== undefined && gpLetter !== tokenLetter) {
    out.ocrRead = { grade: `${gpRaw} ${tokenRaw}` };
  } else {
    out.letter = tokenLetter ?? gpLetter;
    if (tokenRaw !== undefined && tokenLetter !== undefined && tokenRaw !== tokenLetter) out.ocrRead = { grade: tokenRaw };
  }
  // The credits: the first value with a decimal point ("3.0"; a colon, a
  // comma or a parenthesis for the point), its integer part cut to its last
  // digit when a rule read as a 1 made it more than ten ("16.0" for 6.0);
  // else a two-digit value whose point the scan lost ("45" for 4.5), a rule
  // read as a 1 before it too ("145").
  const tail = v.slice(pos);
  const decimal = /(\d+)\s*([.,:)])\s*(\d)(?!\d)/.exec(tail);
  if (decimal) {
    const whole = Number(decimal[1]) <= 10 ? Number(decimal[1]) : Number(decimal[1]!.slice(-1));
    out.credits = whole + Number(decimal[3]) / 10;
    if (String(whole) !== decimal[1] || decimal[2] !== '.') out.ocrRead = { ...out.ocrRead, credits: decimal[0].replace(/\s+/g, '') };
    out.after = text.slice(pos + decimal.index + decimal[0].length);
  } else {
    const lost = /(?:^|\D)(1?)([1-9])([05])(?!\d)/.exec(tail);
    if (lost) {
      out.credits = Number(lost[2]) + Number(lost[3]) / 10;
      out.ocrRead = { ...out.ocrRead, credits: `${lost[1]}${lost[2]}${lost[3]}` };
      out.after = text.slice(pos + lost.index + lost[0].length);
    }
  }
  return out;
}

interface Part {
  serial?: number;
  title: string;
  values: Values;
  /** The line's text before the row's serial number. */
  before: string;
}

/** A title from the start of `text`, or undefined when it is no course's. */
function titleAt(text: string): { title: string; end: number } | undefined {
  const m = TITLE_RE.exec(text);
  if (!m) return undefined;
  let title = m[0];
  let end = m[0].length;
  const roman = ROMAN_AFTER_DASH_RE.exec(text.slice(end));
  if (roman) {
    title += roman[0];
    end += roman[0].length;
  }
  title = title.replace(/[\s?\-–]+$/, '').replace(/\s+/g, ' ').trim();
  const letters = (title.match(/[A-Za-z]/g) ?? []).length;
  if (letters < 4 || !/[A-Za-z]{3,}/.test(title) || /^SUBJECT\s+TITLE\b/i.test(title)) return undefined;
  return { title, end };
}

/** The rows a line holds, left to right. */
function partsOf(line: string): Part[] {
  const starts: { at: number; titleFrom: number; serial?: number; title: { title: string; end: number } }[] = [];
  for (const m of line.matchAll(ROW_START_RE)) {
    const titleFrom = m.index! + m[0].length;
    const title = titleAt(line.slice(titleFrom));
    if (title === undefined) continue;
    const serial = /^\d+$/.test(m[1]!) ? Number(m[1]) : undefined;
    starts.push({ at: m.index!, titleFrom, ...(serial !== undefined ? { serial } : {}), title });
  }
  // A title whose serial number was lost, where no row's title already is —
  // only when cells follow it (a dash counts): stray words are no row.
  const inTitle = (i: number): boolean => starts.some((s) => i >= s.titleFrom && i < s.titleFrom + s.title.end);
  for (const m of line.matchAll(UNNUMBERED_START_RE)) {
    const titleFrom = m.index! + m[0].length;
    if (inTitle(titleFrom)) continue;
    const title = titleAt(line.slice(titleFrom));
    if (title === undefined) continue;
    const nextAt = Math.min(line.length, ...starts.filter((s) => s.at > titleFrom).map((s) => s.at));
    const cells = readValues(line.slice(titleFrom + title.end, nextAt));
    if (!cells.dash && cells.letter === undefined && cells.credits === undefined) continue;
    starts.push({ at: m.index!, titleFrom, title });
  }
  starts.sort((a, b) => a.at - b.at);
  return starts.map((s, i) => ({
    ...(s.serial !== undefined ? { serial: s.serial } : {}),
    title: s.title.title,
    values: readValues(line.slice(s.titleFrom + s.title.end, starts[i + 1]?.at ?? line.length)),
    before: line.slice(0, s.at),
  }));
}

/** Where a title begins across its page, from the line's runs: the place of
 * its first word of three letters or more — the first place that word has on
 * the line for the left of two rows, the last for the right, the only one
 * for a row alone (a word printed twice there says nothing). A run's letters
 * are taken as evenly wide inside it. Undefined where the word is not found. */
function titleX(title: string, runs: readonly OcrLineRun[], which: 'first' | 'last' | 'only'): number | undefined {
  const word = title.split(' ').find((w) => (w.match(/[A-Za-z]/g) ?? []).length >= 3);
  if (word === undefined) return undefined;
  const re = new RegExp(`(?:^|[^A-Za-z])(${word.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')})(?![A-Za-z])`, 'gi');
  const xs: number[] = [];
  for (const r of runs) {
    for (const m of r.text.matchAll(re)) {
      const at = m.index! + m[0].length - m[1]!.length;
      xs.push(r.x0 + ((r.x1 - r.x0) * at) / Math.max(1, r.text.length));
    }
  }
  if (xs.length === 0) return undefined;
  xs.sort((a, b) => a - b);
  return which === 'first' ? xs[0] : which === 'last' ? xs[xs.length - 1] : xs.length === 1 ? xs[0] : undefined;
}

/** Where the two columns' titles begin on each page of a scan: the middle
 * value over the lines that hold two rows — three such lines at least, the
 * right column's to the right of the left's. */
function columnStarts(lines: readonly string[], geometry: readonly (LineGeometry | undefined)[]): Map<number, { left: number; right: number }> {
  const seen = new Map<number, { left: number[]; right: number[] }>();
  lines.forEach((line, i) => {
    const g = geometry[i];
    if (g === undefined) return;
    const parts = partsOf(line);
    if (parts.length !== 2) return;
    const left = titleX(parts[0]!.title, g.runs, 'first');
    const right = titleX(parts[1]!.title, g.runs, 'last');
    if (left === undefined || right === undefined || right <= left) return;
    const page = seen.get(g.page ?? 0) ?? { left: [], right: [] };
    page.left.push(left);
    page.right.push(right);
    seen.set(g.page ?? 0, page);
  });
  const middle = (xs: number[]): number => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)]!;
  const starts = new Map<number, { left: number; right: number }>();
  for (const [page, xs] of seen) {
    if (xs.left.length < 3) continue;
    const left = middle(xs.left);
    const right = middle(xs.right);
    if (right > left) starts.set(page, { left, right });
  }
  return starts;
}

/** The memo's rows, or undefined when the lines are not such a memo.
 * `geometry` (a scan's, one entry per line) places a line holding one row. */
export function readMarksMemo(lines: readonly string[], geometry?: readonly (LineGeometry | undefined)[]): MemoRead | undefined {
  const isBand = (l: string): boolean => namesBand(l) && !/\d[.,]\d/.test(l);
  if (lines.filter(isBand).length < 2 || !lines.some((l) => HEADER_RE.test(l) || MEMO_TITLE_RE.test(l))) return undefined;
  const admission = lines.map((l) => ADMISSION_RE.exec(l)).find((m) => m !== null);
  const starts = geometry !== undefined ? columnStarts(lines, geometry) : undefined;
  const rows: MemoRow[] = [];
  let started = false;
  let yearOfStudy = 0;
  // The rows read in each column of the band so far, kept or not.
  let counts = { left: 0, right: 0 };
  // The rows read since a band line, placed in a column or not (red-team
  // RT-113, 2026-12-11): a band of one-course lines whose column could not be
  // told is a year too, so the next band line opens the next year. Rows read
  // before the first band line are not counted here.
  let bandSeen = false;
  let rowsInBand = 0;
  let printed: number | undefined;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    const total = CREDITS_TOTAL_RE.exec(line);
    if (total) {
      printed = Number(total[1]!.replace(',', '.'));
      break;
    }
    if (isBand(line)) {
      // A band line printed twice is one year: a new year needs a row since the last.
      if (!started || counts.left + counts.right > 0 || rowsInBand > 0) yearOfStudy += 1;
      started = true;
      bandSeen = true;
      rowsInBand = 0;
      counts = { left: 0, right: 0 };
      continue;
    }
    if (HEADER_RE.test(line)) {
      started = true;
      continue;
    }
    if (!started) continue;
    const parts = partsOf(line);
    if (parts.length === 0) continue;
    if (yearOfStudy === 0) yearOfStudy = 1;
    if (bandSeen) rowsInBand += parts.length;
    // A band line the scan lost: the left column's numbering starts again.
    if (parts[0]!.serial === 1 && (parts.length === 1 || parts[parts.length - 1]!.serial === 1) && counts.left >= 3) {
      yearOfStudy += 1;
      counts = { left: 0, right: 0 };
    }
    // Two rows on the line: the left is the first semester's. One row: the
    // other column's cells, read without their title, place it — a credit
    // value after its own is the right row's, so it is the left; one before
    // its serial number is the left row's; on a scan, where its title begins
    // — within a quarter of the columns' distance from where the two-row
    // lines begin the left column's titles or the right's; and failing
    // those, a serial number that continues one column's count and not the
    // other's.
    const sides: (1 | 2 | undefined)[] = parts.map((p, k) => {
      if (parts.length >= 2) return k === 0 ? 1 : k === parts.length - 1 ? 2 : undefined;
      const value = /\d\s*[.,:]\s*\d|(?:^|\D)1?[1-9][05](?!\d)/;
      const cellsAfter = p.values.after !== undefined && value.test(p.values.after);
      const cellsBefore = value.test(p.before);
      if (cellsAfter !== cellsBefore) return cellsAfter ? 1 : 2;
      const g = geometry?.[i];
      const columns = g !== undefined ? starts?.get(g.page ?? 0) : undefined;
      const x = g !== undefined && columns !== undefined ? titleX(p.title, g.runs, 'only') : undefined;
      if (columns !== undefined && x !== undefined) {
        const reach = (columns.right - columns.left) / 4;
        if (Math.abs(x - columns.left) <= reach) return 1;
        if (Math.abs(x - columns.right) <= reach) return 2;
      }
      const leftNext = p.serial === counts.left + 1;
      const rightNext = p.serial === counts.right + 1;
      return leftNext && !rightNext ? 1 : rightNext && !leftNext ? 2 : undefined;
    });
    parts.forEach((p, k) => {
      const side = sides[k];
      if (side === 1) counts.left += 1;
      if (side === 2) counts.right += 1;
      // A course without credit: dashes for its grade point and grade, 0.0
      // credits — or a marked title with nothing read after it.
      if (p.values.dash || p.values.credits === 0) return;
      if (MARKED_TITLE_RE.test(p.title) && p.values.letter === undefined && p.values.credits === undefined) return;
      rows.push({
        title: p.title.replace(/\s*[*^»]+$/, ''),
        ...(p.values.credits !== undefined && p.values.credits <= 10 ? { credits: p.values.credits } : {}),
        ...(p.values.letter !== undefined ? { letter: p.values.letter } : {}),
        ...(p.values.ocrRead ? { ocrRead: p.values.ocrRead } : {}),
        yearOfStudy,
        ...(side !== undefined ? { semester: side } : {}),
        line: i,
      });
    });
  }
  if (rows.length === 0) return undefined;
  for (const row of rows) {
    const cell = geometry?.[row.line]?.memoCells?.find(c => c.semester === row.semester);
    if (cell?.title) row.title = cell.title;
    if (cell?.credits !== undefined && row.credits !== cell.credits) {
      row.ocrRead = { ...row.ocrRead, credits: row.ocrRead?.credits ?? String(row.credits ?? '—') };
      row.credits = cell.credits;
    }
  }
  // The credits earned, unless the figure is plainly misread: less than half
  // what the rows add to (a figure that lost a digit). More than they add to is kept —
  // rows are missing, which the preview's check then says.
  const sum = rows.reduce((n, r) => n + (r.credits ?? 0), 0);
  const credits = printed !== undefined && printed >= sum / 2 ? printed : undefined;
  return { rows, ...(admission ? { admissionYear: Number(admission[1]) } : {}), ...(credits !== undefined ? { credits } : {}) };
}

/** The term a memo row was taken in: the first semester of the Nth year of
 * study is the fall of the admission year + N − 1, the second the spring of
 * the year after. Undefined when the memo prints no admission year or the
 * row's column is not known. */
export function memoRowTerm(row: Pick<MemoRow, 'yearOfStudy' | 'semester'>, admissionYear: number | undefined): { year: number; season: 'fall' | 'spring' } | undefined {
  if (admissionYear === undefined || row.semester === undefined) return undefined;
  const fallYear = admissionYear + row.yearOfStudy - 1;
  return row.semester === 1 ? { year: fallYear, season: 'fall' } : { year: fallYear + 1, season: 'spring' };
}
