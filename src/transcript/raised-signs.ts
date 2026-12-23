// A sign raised after a figure on another university's transcript: the star or dagger of a
// resit or a footnote, a repeat's "#" — or the degree sign a scan reads for one.
//
// The reader (external.ts) does not know "87.5*" or "87°" for a figure. In a row with a
// course number such a mark went into the title, and the credits beside it were read as the
// mark, which a university's grade table can turn into an F (DGS 2026-12-23: "Fix both").
//
// Taking the signs off every line would read those marks and spoil other lines: in "Taller
// 1º", "Rotation by 90°" and "2º SEM 2031" the sign belongs to the words. So the record is
// read twice, as printed and with the signs off (`withoutSigns`), and `withSignedFigures`
// keeps the first reading of every row, except where the second one shows where a signed
// figure went that the first one lost: the row then holds more, or its title had taken in
// the figure, or the rows around it have their mark in that place. A course without a mark
// yet is left without one when any other cell of its row may have been blank.
import { RAISED_SIGNS } from '../data/grade-scale.ts';
import type { ExternalCourseCandidate } from './external.ts';

/** A signed figure of a line: "87.5*", without its sign and as printed. */
interface Signed {
  bare: string;
  printed: string;
  /** It stands beside a word, on a line that has columns: more likely the title's. */
  besideWord: boolean;
}

const SIGNED_RE = new RegExp(String.raw`(-?\d{1,3}(?:[.,]\d{1,3})?(?:%|/\d{1,3})?)(\s?[${RAISED_SIGNS}]{1,3})(?=\s|$)`, 'gu');
const TERM_WORD_NEXT_RE = /^\s+(?:sem|term|trim|bim|quarter|year|a[nñ]o)/iu;

/** The line with the raised signs off its values, and those values. A sign stays where the
 * figure is no value: before the line's first word ("1° Semestre", "2º   SEM   2031"), and
 * beside a word where it is an ordinal, a footnoted numeral or an angle. */
export function withoutSigns(line: string): { line: string; signed: Signed[] } {
  const signed: Signed[] = [];
  const firstWord = /\p{L}{2}/u.exec(line)?.index ?? -1; // -1: a line of figures alone, a row's values on their own
  const gapped = /\S\s{2,}\S/.test(line);
  const text = line.replace(SIGNED_RE, (whole: string, bare: string, sign: string, at: number) => {
    const before = line.slice(Math.max(0, at - 40), at);
    const after = line.slice(at + whole.length, at + whole.length + 40);
    const cellEnds = after === '' || /^(?:\s{2}|\s$)/.test(after);
    if (before !== '' && !/\s$/.test(before)) return whole; // the end of a longer word
    if (/^\s/.test(sign) && !cellEnds) return whole; // a sign set apart is raised only at its cell's end
    if (firstWord > at) return whole;
    const numeral = /^\d+$/.test(bare) && Number(bare) <= 12;
    if (numeral && TERM_WORD_NEXT_RE.test(after)) return whole;
    const ownCell = gapped && cellEnds && (at === 0 || /\s{2}$/.test(before));
    if (!ownCell && (numeral || (/[°º]/.test(sign) && /(?:^|\s)\p{Ll}+\s$/u.test(before)))) return whole;
    signed.push({ bare, printed: `${bare}${sign.trim()}`, besideWord: gapped && !ownCell && /\p{L}\S*\s$/u.test(before) });
    return bare;
  });
  return { line: text, signed };
}

/** The rows of one reading, and the line each was read from. */
export interface RowsRead {
  courses: readonly ExternalCourseCandidate[];
  lineOf: ReadonlyMap<ExternalCourseCandidate, number>;
}

const squash = (s: string | undefined): string => (s ?? '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim().toLowerCase();
/** How much of a row is unread: its credits, its mark. */
const missing = (c: ExternalCourseCandidate): number => (c.credits === undefined ? 1 : 0) + (c.grade === undefined && c.rawGrade === undefined ? 1 : 0);
/** "2º", "1°": as likely a year or a semester in a column of its own as a mark. */
const ordinalLike = (f: Signed): boolean => /^\d{1,2}[°º]$/.test(f.printed) && Number(f.bare) <= 12;

/** The rows as printed, with the signed figures the second reading found a place for.
 * `noNewRows`: the first reading left out a second copy of the record, and the second may
 * have left out the other one, so no row is added from it. */
export function withSignedFigures(printed: RowsRead, unsigned: RowsRead, lines: readonly string[], signedOn: ReadonlyMap<number, readonly Signed[]>, noNewRows = false): ExternalCourseCandidate[] {
  const byLine = (r: RowsRead): Map<number, ExternalCourseCandidate[]> => {
    const at = new Map<number, ExternalCourseCandidate[]>();
    for (const c of r.courses) {
      const line = r.lineOf.get(c)!;
      at.set(line, [...(at.get(line) ?? []), c]);
    }
    return at;
  };
  const [first, second] = [byLine(printed), byLine(unsigned)];
  /** The signed figures of a row: on its own line, or on the lines below it that head no other row. */
  const figuresOf = (line: number): Signed[] => {
    const found = [...(signedOn.get(line) ?? [])];
    for (let i = line + 1; i <= line + 2 && !first.has(i) && !second.has(i); i++) found.push(...(signedOn.get(i) ?? []));
    return found;
  };
  /** The signed figure that is a row's mark, or else its credits, in the second reading. */
  const placed = (n: ExternalCourseCandidate, line: number): { figure?: Signed; isMark: boolean } => {
    const figures = figuresOf(line);
    const mark = figures.find((f) => f.bare === /^\S+/.exec(n.rawGrade ?? '')?.[0]);
    const figure = mark ?? figures.find((f) => Number(f.bare.replace(',', '.')) === n.credits);
    return { ...(figure ? { figure } : {}), isMark: mark !== undefined };
  };
  /** The row with the sign back beside its mark — not where the line prints that figure
   * twice, and once without a sign: then it is not known whose the sign is. */
  const asShown = (n: ExternalCourseCandidate, line: number): ExternalCourseCandidate => {
    const { figure, isMark } = placed(n, line);
    if (!figure || !isMark) return n;
    const twice = withoutSigns(lines[line] ?? '').line.split(/\s+/).filter((w) => w === figure.bare).length > 1;
    return twice ? n : { ...n, rawGrade: figure.printed + n.rawGrade!.slice(figure.bare.length) };
  };
  /** Whether two readings of a row differ in nothing but a sign. */
  const agree = (o: ExternalCourseCandidate, n: ExternalCourseCandidate, line: number): boolean =>
    o.credits === n.credits && o.grade === n.grade && squash(o.title) === squash(n.title) && (o.rawGrade === n.rawGrade || figuresOf(line).some((f) => o.rawGrade?.startsWith(f.printed) && f.bare + o.rawGrade.slice(f.printed.length) === n.rawGrade));
  /** Whether the record prints marks in figures at all: where every grade is a letter, a
   * signed figure is a course's credits. */
  const marksInFigures = unsigned.courses.some((c) => /^-?\d/.test(c.rawGrade ?? ''));
  /** What a row prints after its title, in words without their signs: on the title's line,
   * or on the line below it. Nothing where the title is not on the row's line. */
  const valuesOf = (c: ExternalCourseCandidate, line: number): string[] | undefined => {
    const wordsOf = (i: number): string[] => withoutSigns(lines[i] ?? '').line.trim().split(/\s+/);
    const words = wordsOf(line);
    const last = squash(c.title).split(' ').pop()!;
    const at = last === '' ? -1 : words.map((w) => squash(w).split(' ').pop()).lastIndexOf(last);
    return at === -1 ? undefined : at < words.length - 1 ? words.slice(at + 1) : wordsOf(line + 1);
  };
  /** The rows that hold as much as any, and what their lines print: the two above a line
   * and the two below it say what a row there should hold. */
  const least = printed.courses.reduce((n, c) => Math.min(n, missing(c)), 2);
  const whole = printed.courses.flatMap((c) => {
    const line = printed.lineOf.get(c)!;
    const values = missing(c) === least ? valuesOf(c, line) : undefined;
    return values !== undefined ? [{ line, values, mark: c.rawGrade?.split(' ')[0], credits: c.credits }] : [];
  });
  const around = (line: number): typeof whole => {
    const below = whole.findIndex((w) => w.line > line);
    return below === -1 ? whole.slice(-2) : whole.slice(Math.max(0, below - 2), below + 2);
  };
  /** Whether a row may have a blank cell: the rows around it print more. A figure it has
   * may then be any column's, the ECTS or the rank of a course without a mark yet. */
  const mayLackCell = (n: ExternalCourseCandidate, line: number): boolean => {
    const values = valuesOf(n, line);
    return values === undefined || around(line).some((w) => w.values.length > values.length);
  };
  /** Whether a row around it has its mark, or its credits, where this one has the figure. */
  const inPlaceOf = (what: 'mark' | 'credits', n: ExternalCourseCandidate, figure: Signed, line: number): boolean => {
    const values = valuesOf(n, line);
    return values !== undefined && around(line).some((w) => w.values.length === values.length && w.values.some((v, k) => values[k] === figure.bare && (what === 'mark' ? v === w.mark : Number(v.replace(',', '.')) === w.credits)));
  };
  /** The second reading of a row, where it is to be taken for the first. */
  const secondFor = (o: ExternalCourseCandidate, n: ExternalCourseCandidate, line: number): ExternalCourseCandidate | undefined => {
    if (o.courseId !== n.courseId || agree(o, n, line)) return undefined;
    const figures = figuresOf(line);
    // The first title may differ only by what shows that it was read wrong: it took in the
    // cells after its own, or a signed figure close behind it — or it ends within its cell.
    const [a, b] = [squash(o.title), squash(n.title)];
    let tookCells = false;
    if (a !== b) {
      const cells = (lines[line] ?? '').trim().split(/\s{2,}/).map(squash).filter((c) => c !== '');
      const own = b === '' ? -1 : cells.findIndex((c) => c === b || b.endsWith(` ${c}`) || c.endsWith(` ${b}`));
      const cut = a.startsWith(`${b} `) ? a.slice(b.length + 1) : '';
      const next = cells.slice(own + 1);
      tookCells = own !== -1 && cut !== '' && next.length > 0 && (` ${next.join(' ')} `.startsWith(` ${cut} `) || ` ${cut} `.startsWith(` ${next[0]} `));
      const tookFigure = cut !== '' && figures.some((f) => ` ${cut} `.startsWith(` ${squash(f.printed)} `));
      const endsWithin = b.startsWith(`${a} `) && cells.some((c) => c === b || c.endsWith(` ${b}`));
      if (b === '' || !(tookCells || tookFigure || endsWithin)) return undefined;
    }
    // The term is the first one's, read from the headings, unless the row prints its own.
    const ownTerm = n.year !== undefined && new RegExp(String.raw`(?:^|\D)${n.year}(?!\d)`).test(lines[line] ?? '');
    const taken = { ...asShown(n, line), ...(ownTerm || (o.year === undefined && o.season === undefined) ? {} : { year: o.year, season: o.season }) };
    const { figure, isMark } = placed(n, line);
    const more = missing(o) - missing(n);
    // A row that lacks nothing but its mark may be a course without one yet.
    if (more > 0 && isMark && a === b && (ordinalLike(figure!) || mayLackCell(n, line))) return undefined;
    // …and a figure beside a word the title's own, unless it is the mark the row lacks.
    if (more !== 0) return more > 0 && (isMark || figures.some((f) => !f.besideWord)) ? taken : undefined;
    // As much in both. If the signed figure was the first one's mark already, a grade in
    // letters is a better one, or the same figure with the band printed beside it ("68° P");
    // and where no mark is a figure, it is the credits.
    if (figures.some((f) => o.rawGrade?.startsWith(f.printed)) && a === b) {
      const better = n.credits === o.credits && (n.grade !== undefined || isMark);
      return better || (figure && !isMark && !marksInFigures) ? taken : undefined;
    }
    if (tookCells && n.credits === o.credits && n.grade === o.grade && n.rawGrade === o.rawGrade) return taken; // only the title was wrong
    // Else it has to be the second one's mark or credits. If the titles are the same, the
    // first one had another column's figure for it, as the rows around it show.
    if (!figure || figure.besideWord || ordinalLike(figure)) return undefined;
    const restSame = isMark ? n.credits === o.credits : n.grade === o.grade && n.rawGrade === o.rawGrade;
    return a !== b || (restSame && inPlaceOf(isMark ? 'mark' : 'credits', n, figure, line)) ? taken : undefined;
  };
  /** A row the first reading did not have at all: whole, or with a signed mark. Without a
   * course number it has to be whole, with credits like the others': a line of the grading
   * key reads as a row too ("Honours   70*   Pass"). */
  const mostCredits = printed.courses.reduce((most, c) => Math.max(most, c.credits ?? 0), 12);
  const found = (n: ExternalCourseCandidate, line: number): ExternalCourseCandidate[] => {
    if (noNewRows) return [];
    const { figure, isMark } = placed(n, line);
    const sure = missing(n) === 0 ? figuresOf(line).length > 0 && !(n.codeMissing && n.credits! > mostCredits) : !n.codeMissing && isMark && !ordinalLike(figure!);
    return sure && /\p{L}{3}/u.test(n.title ?? '') ? [asShown(n, line)] : [];
  };
  // Not one course as printed: nothing to keep.
  if (printed.courses.length === 0) return unsigned.courses.map((n) => asShown(n, unsigned.lineOf.get(n)!));
  /** The rows of a line: the first reading's, each as it is or as the second one has it. */
  const rowsAt = (line: number): ExternalCourseCandidate[] => {
    const [os, ns] = [first.get(line) ?? [], second.get(line) ?? []];
    if (os.length === ns.length) return os.map((o, i) => secondFor(o, ns[i]!, line) ?? o);
    // A line it had no row of — or two tables side by side, one of whose halves it lost.
    const half = ns.map((n) => os.find((o) => squash(o.title) === squash(n.title) || secondFor(o, n, line) !== undefined));
    if (os.length > ns.length || !os.every((o) => half.includes(o))) return os;
    return ns.flatMap((n, i) => (half[i] ? [secondFor(half[i], n, line) ?? half[i]] : found(n, line)));
  };
  // In the first reading's order; a line it had no row of goes before the next line's.
  const lost = [...second.keys()].filter((line) => !first.has(line)).sort((x, y) => x - y);
  const rows: ExternalCourseCandidate[] = [];
  for (const line of first.keys()) {
    while (lost.length > 0 && lost[0]! < line) rows.push(...rowsAt(lost.shift()!));
    rows.push(...rowsAt(line));
  }
  return [...rows, ...lost.flatMap(rowsAt)];
}
