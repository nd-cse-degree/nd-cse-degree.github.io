// Which course numbers are undergraduate and which are graduate at a university
// (DGS 2026-12-27, for the transcript of a 4+1: "every school's codes and
// numbers are different"). 250 is a graduate course at one university and an
// undergraduate one at the next, so there is no rule for all of them: the DGS
// writes each university's in the Universities tab's `course_numbers` cell,
// one level at a time, separated by semicolons:
//
//   undergraduate 1-499; shared 500-699; graduate 700-999
//
// `shared` is for the numbers the university opens to both, which say nothing
// about the student; the transcript import then lets the student choose. A
// level may have several ranges ("graduate 500-999, 5000-9999") or end open
// ("500 and up", "below 500"). A code that is all figures is written whole, as
// "graduate 60000000-99999999" where the first of its eight says the level: a zero
// at the front counts for nothing. Two other systems can be written too: where only
// the end of the number says it ("undergraduate last two digits 1-79; graduate
// last two digits 80-99"), and where letters do ('undergraduate "UA"; graduate
// "GA"', for CSCI-UA 101 and CSCI-GA 2250).
//
// Pure: tests/course-numbers.test.ts.

export type NumberLevel = 'undergraduate' | 'shared' | 'graduate';

/** One item of a table: the numbers from `low` to `high` (both included), of
 * the whole number or of its last two digits; or one code of letters. */
export interface NumberBand {
  level: NumberLevel;
  low: number;
  high: number;
  lastTwoDigits?: true;
  /** Letters that stand in the course id, in capitals; `low` and `high` are NaN then. */
  code?: string;
}

export type CourseNumbers = readonly NumberBand[];

const LEVEL_WORDS: Readonly<Record<string, NumberLevel>> = {
  undergraduate: 'undergraduate',
  undergrad: 'undergraduate',
  ug: 'undergraduate',
  shared: 'shared',
  both: 'shared',
  graduate: 'graduate',
  grad: 'graduate',
  gr: 'graduate',
};

const EXAMPLE = 'write it like “graduate 500-999”';

/** One item after a level's word: "1-499", "500", "500 and up", "below 500", or a code in quotes. */
function readItem(item: string): Omit<NumberBand, 'level'> | undefined {
  const code = /^["“'‘]\s*([A-Za-z]{1,8})\s*["”'’]$/.exec(item);
  if (code) return { low: NaN, high: NaN, code: code[1]!.toUpperCase() };
  const digits = /^last two digits\s*:?\s+(.+)$/i.exec(item);
  const text = digits ? digits[1]! : item;
  const end = digits ? { lastTwoDigits: true as const } : {};
  const range = /^(\d{1,9})(?:\s*(?:[-–—~～]|to)\s*(\d{1,9}))?$/i.exec(text);
  if (range) {
    const first = Number(range[1]);
    const second = range[2] !== undefined ? Number(range[2]) : first;
    return { low: Math.min(first, second), high: Math.max(first, second), ...end };
  }
  const up = /^(\d{1,9})\s*(?:\+|and (?:up|above|higher)|or (?:above|higher))$/i.exec(text);
  if (up) return { low: Number(up[1]), high: Infinity, ...end };
  const below = /^(?:below|under|<)\s*(\d{1,9})$/i.exec(text);
  if (below) return { low: 0, high: Number(below[1]) - 1, ...end };
  return undefined;
}

/** The `course_numbers` cell as a table, or what is wrong with it (in words
 * for a DGS editing a spreadsheet). A blank cell is no table. */
export function parseCourseNumbers(text: string): { numbers: NumberBand[] } | { problem: string } {
  const entries = text
    .split(/[;\n]/)
    .map((s) => s.trim())
    .filter((s) => s !== '');
  if (entries.length === 0) return { problem: 'it has no numbers' };
  const numbers: NumberBand[] = [];
  for (const entry of entries) {
    const m = /^([A-Za-z]+)\s*:?\s+(.+)$/.exec(entry);
    const level = m ? LEVEL_WORDS[m[1]!.toLowerCase()] : undefined;
    if (!m || level === undefined) return { problem: `“${entry}” does not start with undergraduate, shared or graduate and then its numbers (${EXAMPLE})` };
    // "last two digits" said once is for every range after it in the entry.
    let digits = false;
    for (const part of m[2]!.split(',').map((s) => s.trim())) {
      digits ||= /^last two digits\b/i.test(part);
      const read = readItem(digits && !/^(?:last two digits\b|["“'‘])/i.test(part) ? `last two digits ${part}` : part);
      if (read === undefined) return { problem: `“${part}” in “${entry}” is not a range of course numbers (${EXAMPLE}, “graduate 500 and up”, or a code in quotes: graduate "GA")` };
      if (read.lastTwoDigits && read.high !== Infinity && read.high > 99) return { problem: `“${part}” in “${entry}” is more than two digits` };
      numbers.push({ level, ...read });
    }
  }
  const ranges = numbers.filter((b) => b.code === undefined);
  if (new Set(ranges.map((b) => b.lastTwoDigits === true)).size > 1) return { problem: 'some of its ranges are for the last two digits and some for the whole number, so a course could have two levels' };
  // A number, or a code, of two levels would leave it to chance: refused, never guessed.
  for (const [i, a] of numbers.entries()) {
    for (const b of numbers.slice(i + 1)) {
      if (a.level === b.level) continue;
      if (a.code !== undefined || b.code !== undefined) {
        if (a.code === b.code) return { problem: `“${a.code}” is given two levels` };
      } else if (a.low <= b.high && b.low <= a.high) {
        return { problem: `the numbers for ${a.level} and ${b.level} overlap, so a course in both would have two levels` };
      }
    }
  }
  return { numbers };
}

/** The number in a course id: its longest run of digits, the last one when two
 * are as long. "ECE 551DK" is 551; "01:198:344" (school, subject, course) is
 * 344, "CSCI 601.643" 643, "CSCI-GA.2250-001" 2250. */
export function courseNumberOf(courseId: string | undefined): number | undefined {
  const runs: readonly string[] = (courseId ?? '').match(/\d+/g) ?? [];
  const longest = runs.reduce((best, run) => (run.length >= best.length ? run : best), '');
  return longest === '' ? undefined : Number(longest);
}

/** What a university's table says of a course by its id alone: its letters
 * first, then its number. Undefined when the table does not say — a number in
 * none of its ranges, an id without one, or no table. */
export function levelByNumber(numbers: CourseNumbers | undefined, courseId: string | undefined): NumberLevel | undefined {
  if (numbers === undefined) return undefined;
  const letters: readonly string[] = (courseId ?? '').toUpperCase().match(/[A-Z]+/g) ?? [];
  const byCode = new Set(numbers.filter((b) => b.code !== undefined && letters.includes(b.code)).map((b) => b.level));
  if (byCode.size > 0) return byCode.size === 1 ? [...byCode][0] : undefined;
  const n = courseNumberOf(courseId);
  if (n === undefined) return undefined;
  return numbers.find((b) => b.code === undefined && (b.lastTwoDigits ? n % 100 : n) >= b.low && (b.lastTwoDigits ? n % 100 : n) <= b.high)?.level;
}

/** The table as the preview's note prints it: "undergraduate 1–499, shared 500–699, graduate 700–999". */
export function courseNumbersText(numbers: CourseNumbers): string {
  const item = (b: NumberBand): string => {
    if (b.code !== undefined) return `“${b.code}”`;
    const range = b.high === Infinity ? `${b.low} and up` : b.low === b.high ? String(b.low) : `${b.low}–${b.high}`;
    return b.lastTwoDigits ? `last two digits ${range}` : range;
  };
  return (['undergraduate', 'shared', 'graduate'] as const)
    .map((level) => ({ level, bands: numbers.filter((b) => b.level === level) }))
    .filter(({ bands }) => bands.length > 0)
    .map(({ level, bands }) => `${level} ${bands.map(item).join(' and ')}`)
    .join(', ');
}
