// A university's table from a printed MARK to a letter grade (DGS 2026-12-05:
// "use this table to convert from the mark to the letter grade", for a
// university whose transcripts print a mark — a percentage — where a letter
// would be). The DGS writes it in the Universities tab's `grade_scale` cell,
// one range per letter, separated by semicolons:
//
//   A 93-100; B 85-92; C 77-84; D 70-76; F below 70
//
// (an invented table: every real one is the DGS's to enter). A range may be
// written highest first or with a tilde ("100~93"), as a key prints it, and a
// letter for one mark alone as that mark ("D 60"). Since DGS 2026-12-07 ("3.0
// is B, 2.0 is C", for the word grades a university prints beside its marks) an
// entry may also give the letter of a WORD the transcript prints as its result,
// in quotes: B "Good". Since DGS 2026-12-28 (a university whose transcripts
// print AB between A and B, and DR on a dropped course: "Add grade conversion
// so that the grades are imported correctly") a word may also be read as one of
// the app's results that is no letter grade: W "DR". And a word may stand for
// no grade at all but for credit from another school or an exam (DGS the same
// day, for that university's T): TR "T", as Notre Dame's own transcript marks
// such credit. The import leaves those rows out. The transcript import
// fills in the letter of each row whose mark falls in a range, or whose result
// is one of the words; a mark in no range, or any other result, is left for the
// student to read, as before. A letter the app's grade scale does not
// have is read the way the import reads it printed: A+ as A, D+ and D− as D.
import type { Grade } from '../engine/types.ts';

/** One range of a table: marks from `low` to `high` (both included), or —
 * written "below 70" — every mark under `high`; or one printed word (`word`,
 * DGS 2026-12-07), whose `low` and `high` are NaN. */
export interface GradeBand {
  /** The app's letter for the range — none on a `transfer` entry. */
  letter?: Grade;
  /** The letter as the DGS wrote it ("A+"), for the preview's note. */
  written: string;
  low: number;
  high: number;
  /** "below N": `high` itself is not in the range. */
  belowHigh?: true;
  /** A result the transcript prints as a word — as the DGS wrote it, for
   * the note; compared case and spacing aside. */
  word?: string;
  /** TR "T" (DGS 2026-12-28): the word marks credit from another school or an
   * exam, so a row with it is no course of this university's
   * (`isTransferMark`). */
  transfer?: true;
}

export type GradeScale = readonly GradeBand[];

/** The letters a table may give, and the app's letter for each. */
const TABLE_LETTERS: Readonly<Record<string, Grade>> = {
  'A+': 'A',
  A: 'A',
  'A-': 'A-',
  'B+': 'B+',
  B: 'B',
  'B-': 'B-',
  'C+': 'C+',
  C: 'C',
  'C-': 'C-',
  'D+': 'D',
  D: 'D',
  'D-': 'D',
  F: 'F',
};

/** What a printed WORD may be read as besides a letter (DGS 2026-12-28): the
 * app's other final results — satisfactory, unsatisfactory, incomplete,
 * withdrawn, audited. Not "in progress": the import says that itself. A range
 * of marks gives letters only. */
const WORD_RESULTS: Readonly<Record<string, Grade>> = { S: 'S', U: 'U', I: 'I', W: 'W', V: 'V' };
/** What an entry gives a word that marks transferred credit. */
const TRANSFER = 'TR';

const NUMBER = String.raw`\d{1,3}(?:[.,]\d{1,3})?`;
const toNumber = (text: string): number => Number(text.replace(',', '.'));
/** A printed word as the table compares it: case, and the spaces around and
 * inside it, aside. */
const wordKey = (text: string): string => text.trim().replace(/\s+/g, ' ').toLocaleLowerCase();
/** An entry giving a printed word's letter: the letter, then the word in
 * quotes — straight, curly or single (B "Good", B “良”, W "DR", TR "T"). No digit
 * in the word: a mark is a range's. */
const WORD_ENTRY_RE = /^([A-FISUVWa-fisuvw]|[Tt][Rr])\s*([+\-−–]?)\s*:?\s+(?:"([^"\d]{1,30})"|“([^”\d]{1,30})”|'([^'\d]{1,30})'|‘([^’\d]{1,30})’)$/;

/** The `grade_scale` cell as a table, or what is wrong with it (in words for a
 * DGS editing a spreadsheet). A blank cell is no table. */
export function parseGradeScale(text: string): { scale: GradeBand[] } | { problem: string } {
  // Ranges are separated by semicolons or line breaks; a comma works too
  // where a letter follows it ("A 93-100, B 85-92"), or one of the other
  // results with its word in quotes (`B "Good", W "DR", TR "T"`).
  const entries = text
    .split(new RegExp(String.raw`[;\n]|,(?=\s*(?:[A-Fa-f][+\-−–]?\s|(?:[ISUVWisuvw]|[Tt][Rr])\s+["“'‘]))`))
    .map((s) => s.trim())
    .filter((s) => s !== '');
  if (entries.length === 0) return { problem: 'it has no ranges' };
  const scale: GradeBand[] = [];
  for (const entry of entries) {
    // A printed word in quotes (DGS 2026-12-07): B "Good".
    const w = WORD_ENTRY_RE.exec(entry);
    if (w) {
      const writtenLetter = `${w[1]!.toUpperCase()}${w[2] === '+' ? '+' : w[2] ? '-' : ''}`;
      const wordLetter = TABLE_LETTERS[writtenLetter] ?? WORD_RESULTS[writtenLetter];
      const word = (w[3] ?? w[4] ?? w[5] ?? w[6] ?? '').trim().replace(/\s+/g, ' ');
      if (wordLetter === undefined && writtenLetter !== TRANSFER) return { problem: `“${writtenLetter}” in “${entry}” is not a grade a word can have (A+ to D-, F, S, U, I, W or V, or TR for transfer credit)` };
      if (word === '') return { problem: `“${entry}” gives a letter to no word` };
      if (wordLetter === undefined) {
        scale.push({ written: TRANSFER, low: NaN, high: NaN, word, transfer: true });
        continue;
      }
      scale.push({ letter: wordLetter, written: writtenLetter, low: NaN, high: NaN, word });
      continue;
    }
    // A range "85-92" (or "85~92", either way round, as a key may print it
    // highest first), one mark alone ("D 60"), or "below 70".
    const m = new RegExp(String.raw`^([A-Fa-f])\s*([+\-−–]?)\s*:?\s+(?:(${NUMBER})\s*%?(?:\s*[-–—~～]\s*(${NUMBER}))?|(?:below|under|<)\s*(${NUMBER}))\s*%?$`, 'i').exec(entry);
    if (!m) return { problem: `“${entry}” is not a letter and a range of marks (write it like “B 85-92”, “D 60”, or “F below 70” — or, for a word the transcript prints, the word in quotes: B "Good", W "DR" for a dropped course, or TR "T" for transfer credit)` };
    const written = `${m[1]!.toUpperCase()}${m[2] === '+' ? '+' : m[2] ? '-' : ''}`;
    const letter = TABLE_LETTERS[written];
    if (letter === undefined) return { problem: `“${written}” in “${entry}” is not a letter grade (A+ to D-, or F)` };
    if (m[5] !== undefined) {
      scale.push({ letter, written, low: -Infinity, high: toNumber(m[5]), belowHigh: true });
      continue;
    }
    const first = toNumber(m[3]!);
    const second = m[4] !== undefined ? toNumber(m[4]) : first;
    scale.push({ letter, written, low: Math.min(first, second), high: Math.max(first, second) });
  }
  // Two ranges sharing a mark would give it two letters: refused, never
  // guessed — and so would one word written twice.
  for (let i = 0; i < scale.length; i++) {
    for (let j = i + 1; j < scale.length; j++) {
      const a = scale[i]!;
      const b = scale[j]!;
      if (a.word !== undefined || b.word !== undefined) {
        if (a.word !== undefined && b.word !== undefined && wordKey(a.word) === wordKey(b.word)) return { problem: `“${a.word}” is given two letters` };
        continue;
      }
      const apart = endsBefore(a, b) || endsBefore(b, a);
      if (!apart) return { problem: `the ranges for ${a.written} and ${b.written} overlap, so a mark in both would have two letters` };
    }
  }
  return { scale };
}

/** Does every mark of `a` lie below every mark of `b`? */
function endsBefore(a: GradeBand, b: GradeBand): boolean {
  if (b.belowHigh) return false; // "below N" reaches down to every mark
  return a.belowHigh ? a.high <= b.low : a.high < b.low;
}

/** The signs a transcript raises beside a figure — a resit's or a footnote's
 * star or dagger, a repeat's "#" or "@" — and the degree sign a scan reads for
 * one. The transcript reader keeps the sign beside the mark the student sees. */
export const RAISED_SIGNS = '*#@†‡°º';

/** The number a printed mark carries — "87", "87.5", "87%", "14,5", the 16 of
 * "16/20", the 61 of "61 CR" (a band printed beside it) — or undefined when the
 * result is not a mark ("PAS", "WDN", "Very Good"). A single raised sign right
 * after it ("87*", "87.5°", "61† CR") is ignored (DGS 2026-12-20). */
export function markNumber(mark: string): number | undefined {
  const m = new RegExp(String.raw`^\s*(${NUMBER})(?:\s*(?:%|\/\s*\d{1,3}))?[${RAISED_SIGNS}]?(?:\s+[A-Za-z]{1,3})?\s*$`).exec(mark);
  return m ? toNumber(m[1]!) : undefined;
}

/** The letter a table gives a printed result, or undefined: a mark in none
 * of its ranges, or a result neither a mark nor one of its words. */
export function gradeFromScale(scale: GradeScale | undefined, mark: string | undefined): Grade | undefined {
  if (scale === undefined || mark === undefined) return undefined;
  const n = markNumber(mark);
  if (n === undefined) {
    const key = wordKey(mark);
    return key === '' ? undefined : scale.find((b) => b.word !== undefined && wordKey(b.word) === key)?.letter;
  }
  return scale.find((b) => b.word === undefined && (b.belowHigh ? n < b.high : n >= b.low && n <= b.high))?.letter;
}

/** Does the table say that this printed result is no grade but credit from
 * another school or an exam (TR "T", DGS 2026-12-28)? */
export function isTransferMark(scale: GradeScale | undefined, mark: string | undefined): boolean {
  if (scale === undefined || mark === undefined) return false;
  const key = wordKey(mark);
  return scale.some((b) => b.transfer === true && wordKey(b.word ?? '') === key);
}

/** The table as the preview's note prints it: "A 93–100, B 85–92, D 60, …, F below 70, B “Good”"
 * — its letters: the rows a `transfer` entry leaves out have a note of their own. */
export function gradeScaleText(scale: GradeScale): string {
  const num = (n: number) => String(n);
  return scale.filter((b) => b.transfer !== true).map((b) => (b.word !== undefined ? `${b.written} “${b.word}”` : b.belowHigh ? `${b.written} below ${num(b.high)}` : b.low === b.high ? `${b.written} ${num(b.low)}` : `${b.written} ${num(b.low)}–${num(b.high)}`)).join(', ');
}
