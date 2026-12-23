// A figure with a raised sign after it on another university's transcript: a resit's or a
// footnote's star or dagger, a repeat's "#", the degree sign a scan reads for one (DGS
// 2026-12-23: “Fix both”, of a mark such as "87°" or "87.5*" that joined its course's title
// while the credits were read as the mark, which a grade table then made an F). How it is
// read: src/transcript/raised-signs.ts. Every line below is invented; only column headers
// are generic.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { gradeFromScale, parseGradeScale } from '../src/data/grade-scale.ts';
import { parseExternalTranscript, type ExternalCourseCandidate } from '../src/transcript/external.ts';
import { withoutSigns } from '../src/transcript/raised-signs.ts';
import { checkTotals } from '../src/transcript/totals-check.ts';
import { rowOf } from './helpers/row-of.ts';

const FOOT = ['Issued by the registrar of an institute that does not exist, for the reader’s tests alone.', 'Every course, mark and term on this record is invented; the signs beside its figures are explained nowhere on it.'];
const document = (lines: string[]): string[] => ['SAMPLE INSTITUTE OF NAVIGATION', 'Official Transcript', ...lines, ...FOOT];
const rowsOf = (lines: string[], scan = false): string[] => parseExternalTranscript(lines, scan ? lines.map(() => 95) : undefined).courses.map((c) => rowOf(c).replace(' | fall 2031', ''));
/** The rows of one table under “Fall 2031”. */
const read = (header: string, rows: string[], scan = false): string[] => rowsOf(document(['Fall 2031', header, ...rows]), scan);

describe('a mark with a raised sign (DGS 2026-12-23)', () => {
  it('on a row with a course number: the mark, the credits, and the title whole', () => {
    for (const mark of ['87°', '87†', '87‡', '87#', '87.5*', '87.5°', '87%*', '17/20*', '87**', '8*']) {
      assert.equal(read('Course   Title   Score   Credits', [`QX 5101   Harbor Lights   ${mark}   3.0`, 'QX 5102   Star Charts   91   3.0'])[0], `QX 5101 | Harbor Lights | 3 | ${mark === '8*' ? '8' : mark}`);
      assert.equal(read('Course   Title   Credits   Grade', [`QX 5101   Harbor Lights   3.0   ${mark}`, 'QX 5102   Star Charts   3.0   91'])[0], `QX 5101 | Harbor Lights | 3 | ${mark === '8*' ? '8' : mark}`);
    }
  });
  it('with a sign set apart, on a line without column gaps, and in a scan', () => {
    const others = ['QX 5102   Star Charts   91   3.0', 'QX 5103   Rope Work   78   3.0'];
    for (const sign of ['†', '°', '**']) assert.equal(read('Course   Title   Score   Credits', [`QX 5101   Harbor Lights   87 ${sign}   3.0`, ...others])[0], `QX 5101 | Harbor Lights | 3 | 87${sign}`);
    assert.deepEqual(read('Course Title Score Credits', ['QX 5101 Harbor Lights 87.5° 3.0', 'QX 5102 Star Charts 91 3.0']), ['QX 5101 | Harbor Lights | 3 | 87.5°', 'QX 5102 | Star Charts | 3 | 91']);
    assert.equal(read('Course   Title   Score   Credits', ['QX 5101   Harbor Lights   87°   3.0', ...others], true)[0], 'QX 5101 | Harbor Lights | 3 | 87°');
    assert.equal(rowsOf(document(['Fall 2031', 'QX 5101   Harbor Lights   3.0   87.5°', 'QX 5102   Star Charts   3.0   91']))[0], 'QX 5101 | Harbor Lights | 3 | 87.5°'); // no table header
  });
  it('among other columns: no hours, level or points in its place, and its band beside it', () => {
    assert.equal(read('Course   Title   Hours   Credits   Grade', ['QX 5101   Harbor Lights   60   3   98#', 'QX 5102   Star Charts   45   3   77'])[0], 'QX 5101 | Harbor Lights | 3 | 98#');
    assert.equal(read('Course   Title   Level   Mark   Credits', ['QX 5101   Harbor Lights   7   87°   15', 'QX 5102   Star Charts   7   71   15'])[0], 'QX 5101 | Harbor Lights | 15 | 87° | graduate');
    assert.equal(read('Course   Title   Credits   Mark   Result', ['QX 5101   Harbor Lights   3   68°   P', 'QX 5102   Star Charts   3   71   P'])[0], 'QX 5101 | Harbor Lights | 3 | 68° P');
    assert.deepEqual(read('Course   Title   Credits   Mark   Remarks', ['QX 5101   Harbor Lights   3   87.5* Repeated', 'QX 5102   Star Charts   3   77   Core']), ['QX 5101 | Harbor Lights | 3 | 87.5*', 'QX 5102 | Star Charts | 3 | 77']);
  });
  it('in a table without course numbers, and in either half of two such tables', () => {
    assert.deepEqual(read('Course Name   Credit   Score', ['Harbor Lights   3   87 *', 'Star Charts   2†   91', 'Rope Work   2   78']), [' | Harbor Lights | 3 | 87*', ' | Star Charts | 2 | 91', ' | Rope Work | 2 | 78']);
    const beside = parseExternalTranscript(document(['Fall 2031', 'Course   Credits   Score   Course   Credits   Score', 'Harbor Lights   3   86 *   Star Charts   2   86', 'Rope Work   2   78   Tide Tables   3   91 #'])).courses;
    assert.deepEqual(beside.map((c) => `${c.title} ${c.credits} ${c.rawGrade}`), ['Harbor Lights 3 86', 'Star Charts 2 86', 'Rope Work 2 78', 'Tide Tables 3 91#']); // 86 twice on one line: whose the sign is, is not known
  });
  it('credits with a sign are the credits, and no grade is lost to them', () => {
    assert.deepEqual(read('Course   Title   Credits   Grade', ['QX 5101   Harbor Lights   3.0*   B+', 'QX 5102   Star Charts   1.5†   A']), ['QX 5101 | Harbor Lights | 3 | B+', 'QX 5102 | Star Charts | 1.5 | A']);
    assert.deepEqual(read('Course   Title   Grade   Units   Points', ['QX 5101   Harbor Lights   A   4.000*   16.000', 'QX 5102   Star Charts   B   3.000   9.000']), ['QX 5101 | Harbor Lights | 4 | A', 'QX 5102 | Star Charts | 3 | B']);
    // A course in progress, where every grade is a letter: its credits are no mark.
    assert.equal(read('Course   Title   Units   Points', ['QX 5101   Harbor Lights   3.000*   0.000', 'QX 5102   Star Charts   B   3.000   9.000'])[0], 'QX 5101 | Harbor Lights | 3 | ?');
  });
});

// The first versions of this fix read each of these wrong, and the reader before them right
// (independent reviews, 2026-12-23).
describe('what read right without it still does', () => {
  it('a sign that belongs to words: titles, headings, notes', () => {
    assert.deepEqual(read('Asignatura   Créditos   Calificación', ['Luces del Puerto   6   8,5', 'Taller 1º   6   7,0', 'Nudos Marinos   4   6,5*']), [' | Luces del Puerto | 6 | 8,5', ' | Taller 1º | 6 | 7,0', ' | Nudos Marinos | 4 | 6,5*']);
    const titles = ['Redes - 2º', 'Programming in C++ 1º', 'Views at 0°, 90°, 180°', 'Rotation by 90°'];
    assert.deepEqual(read('Course   Title   Credits   Grade', titles.map((t, i) => `QX 510${i}   ${t}   6.0   8.5`)), titles.map((t, i) => `QX 510${i} | ${t} | 6 | 8.5`));
    const values = parseExternalTranscript(document(['Fall 2031', 'QX 5101 Taller de Redes 1º 6.0 8.5', 'QX 5102 Rotation by 90° 3 S'])).courses.map((c) => `${c.credits} ${c.grade ?? c.rawGrade}`);
    assert.deepEqual(values, ['6 8.5', '3 S']);
    for (const [heading, term] of [['1º SEM 2031', 'spring 2031'], ['2º SEM 2031', 'fall 2031'], ['2° SEM 2031-2032', 'spring 2032'], ['1°   SEM   2031', 'spring 2031']] as const) {
      const [row] = parseExternalTranscript(document([heading, 'Course   Title   Credits   Grade', 'QX 5101   Harbor Lights   3.0   87.5*', 'QX 5102   Star Charts   3.0   91'])).courses.map(rowOf);
      assert.ok(row!.startsWith('QX 5101 | Harbor Lights | 3 | 87.5*'), `${heading}: ${row}`);
      assert.ok(row!.endsWith(term), `${heading}: ${row}`);
    }
    for (const note of ['TURMA 301 - 2º', 'SALA 201   1º', 'LEI 9394, ART. 48, § 1º', 'REGISTRO 1234   2º']) assert.deepEqual(rowsOf(document(['Fall 2031', note, 'Course   Title   Credits   Grade', 'QX 5101   Harbor Lights   3.0   91', note])), ['QX 5101 | Harbor Lights | 3 | 91'], note);
  });
  it('credits with a star, whatever their size, and beside a grade not given yet', () => {
    assert.equal(read('Course   Title   Level   Mark   Credits   Result', ['QX 5101   Dissertation in Navigation   7   68   60*   Pass', 'QX 5102   Rope Work   7   64   15   Pass'])[0], 'QX 5101 | Dissertation in Navigation | 60 | 68 Pass | graduate');
    assert.deepEqual(read('Course   Title   Grade   Credits', ['QX 5101   Dissertation   A   60*', 'QX 5102   Star Charts   B+   4', 'QX 5103   Rope Work   3*']), ['QX 5101 | Dissertation | 60 | A', 'QX 5102 | Star Charts | 4 | B+', 'QX 5103 | Rope Work | 3 | ?']);
  });
  it('a mark whose neighbours are blank', () => {
    assert.deepEqual(read('Course   Title   Credits   Grade', ['QX 5101   Harbor Lights   42†', 'QX 5102   Star Charts   3.0   71']), ['QX 5101 | Harbor Lights | ? | 42†', 'QX 5102 | Star Charts | 3 | 71']);
    assert.deepEqual(read('Course   Title   Credits   Grade   Points', ['QX 5101   Calculus 2   3.0   2.3*', 'QX 5102   Physics 1   4   55†', 'QX 5103   Star Charts   3.0   3.7   11.1']), ['QX 5101 | Calculus 2 | 3 | 2.3*', 'QX 5102 | Physics 1 | 4 | 55†', 'QX 5103 | Star Charts | 3 | 3.7']);
    assert.deepEqual(read('Code   Title   Mark   ECTS', ['QX 5101   Knots   12   6', 'QX 5102   Tides   14   5', 'QX 5103   Rope Work   4', 'QX 5104   Tide Tables   5']), ['QX 5101 | Knots | 6 | 12', 'QX 5102 | Tides | 5 | 14', 'QX 5103 | Rope Work | ? | 4', 'QX 5104 | Tide Tables | ? | 5']);
  });
  it('a course without a mark yet: another column’s figure is not taken for one', () => {
    assert.deepEqual(read('Código   Asignatura   Créditos   Nota   Curso', ['QX 5101   Luces del Puerto   6   8,5   1º', 'QX 5102   Nudos Marinos   6   2º', 'QX 5103   Cartas de Mareas   6   7,0   2º']), ['QX 5101 | Luces del Puerto | 6 | 8,5', 'QX 5102 | Nudos Marinos | 6 | ?', 'QX 5103 | Cartas de Mareas | 6 | 7,0']);
    assert.deepEqual(read('Course   Title   Credits   Mark   ECTS', ['QX 5101   Harbor Lights   10   14   7.5**', 'QX 5102   Star Charts   10   7.5**', 'QX 5103   Rope Work   20   11   15**']), ['QX 5101 | Harbor Lights | 10 | 14', 'QX 5102 | Star Charts | 10 | ?', 'QX 5103 | Rope Work | 20 | 11']);
  });
  it('a row read whole keeps its credits, with a signed mark beside its letter', () => {
    assert.deepEqual(read('Course   Title   Mark   Grade   Credits', ['QX 5101   Harbor Lights', '8.5*   B+   3.0', 'QX 5102   Star Charts', '9.1*   A   3.0']), ['QX 5101 | Harbor Lights | 3 | B+', 'QX 5102 | Star Charts | 3 | A']);
  });
  it('no course is added from the grading key, nor from a second copy of the record', () => {
    assert.deepEqual(read('Course Name   Credit   Score', ['Harbor Lights   3   87', 'Star Charts   2   91', 'Honours   70*   Pass', 'Pass mark   60*   100']), [' | Harbor Lights | 3 | 87', ' | Star Charts | 2 | 91']);
    const copy = ['Fall 2031', 'Course   Title   Grade   Credits', 'QX 5101   Harbor Lights   B+   3.0', 'QX 5102   Star Charts   B   4.0', 'QX 5103   Rope Work   B+   2.0', 'QX 5104   Tide Tables   A   3.0*'];
    assert.equal(parseExternalTranscript(document([...copy, 'Office copy', ...copy, 'Repeated for a better mark'])).courses.length, 4);
  });
  it('the printed totals still find their rows when a lost one is added', () => {
    const totals = (hours: string): string => `Ehrs: ${hours} GPA-Hrs: 0.000 QPts: 0.000 GPA: 0.00`;
    const header = 'Course   Title   Credits   Grade';
    const { courses, printedTotals } = parseExternalTranscript(document(['Fall 2031', header, 'QX 5101   Harbor Lights   4†   87**', 'QX 5102   Star Charts   3   91', totals('7.000'), 'Spring 2032', header, 'QX 5201   Rope Work   1   78', 'QX 5202   Tide Tables   2   84', totals('3.000')]));
    assert.equal(courses.length, 4);
    assert.equal(printedTotals!.length, 2);
    assert.deepEqual(checkTotals(courses.map((c) => ({ term: { season: c.season!, year: c.year! }, credits: c.credits!, grade: 'B' as const })), printedTotals!), []);
  });
  it('a year or a rank in a column of its own is no mark', () => {
    assert.deepEqual(rowsOf(document(['Fall 2031', 'QX 5101   Luces del Puerto   2º   6.0   8.5', 'QX 5102   Nudos   1º   6.0   7.5'])), ['QX 5101 | Luces del Puerto | 6 | 8.5', 'QX 5102 | Nudos | 6 | 7.5']);
    assert.deepEqual(read('Course   Title   Credits   Mark   Rank', ['QX 5101   Harbor Lights   3.0   87   4º', 'QX 5102   Star Charts   3.0   91   14º', 'QX 5103   Rope Work   3.0   78   2*']), ['QX 5101 | Harbor Lights | 3 | 87', 'QX 5102 | Star Charts | 3 | 91', 'QX 5103 | Rope Work | 3 | 78']);
  });
  it('and the signs taken off are those of values only', () => {
    const off = (line: string): string => withoutSigns(line).line;
    assert.equal(off('QX 5101   Harbor Lights   87.5*   3.000 †'), 'QX 5101   Harbor Lights   87.5   3.000');
    for (const line of ['1° Semestre 2031', '2º   Ano', 'QX 5101   Taller 1º   6.0', 'QX 5101 Rotation by 90° 3.0', 'A3°   B12*', '# 12   Harbor Lights', '87*']) assert.equal(off(line), line === '87*' ? '87' : line, line);
  });
});

describe('the grade table looks up the number beside a single sign (DGS 2026-12-20)', () => {
  const parsed = parseGradeScale('A 93-100; B 85-92; C 77-84; D 60-76; F below 60');
  assert.ok('scale' in parsed);
  const { scale } = parsed;
  it('converts a mark with one sign, a band beside it or not', () => {
    for (const mark of ['87*', '87.5°', '87†', '87‡', '87#', '87%*', '87* CR']) assert.equal(gradeFromScale(scale, mark), 'B', mark);
  });
  it('leaves a mark with two, or with one it does not know, for the student', () => {
    for (const mark of ['87**', '87^', '87+', '*87', '(87)', '87*1']) assert.equal(gradeFromScale(scale, mark), undefined, mark);
  });
});

describe('every pinned layout, with a sign put after a figure', () => {
  const DIRS = ['public-transcripts', 'ms-transcripts'].map((d) => new URL(`./fixtures/${d}/`, import.meta.url).pathname);
  const FIGURE_RE = /(^|\s)(\d{1,3}(?:[.,]\d{1,3})?)(?=\s|$)/g;
  const documents = DIRS.flatMap((dir) => readdirSync(dir).filter((f) => f.endsWith('.json')).map((f) => ({ name: f, lines: JSON.parse(readFileSync(join(dir, f), 'utf8')) as unknown })))
    .filter((d): d is { name: string; lines: string[] } => Array.isArray(d.lines) && typeof d.lines[0] === 'string')
    .map((d) => ({ ...d, courses: parseExternalTranscript(d.lines).courses }));
  const rows = (lines: string[]): string[] => parseExternalTranscript(lines).courses.map(rowOf);
  const unsigned = (r: string[]): string[] => r.map((x) => x.replace(/(\d)[*†°]/g, '$1'));
  /** The document with the sign after each figure that `is` the one looked for, one at a
   * time, on the lines that name the course. */
  const signed = (lines: string[], course: ExternalCourseCandidate, sign: string, is: (figure: string) => boolean): string[][] => {
    const names = [course.title?.split(' ')[0], /\d+/.exec(course.courseId)?.[0]].filter((n): n is string => n !== undefined && n !== '');
    return lines.flatMap((line, i) => (names.some((n) => line.includes(n)) ? [...line.matchAll(FIGURE_RE)].filter((m) => is(m[2]!)).map((m) => lines.map((l, j) => (j === i ? `${l.slice(0, m.index! + m[0].length)}${sign}${l.slice(m.index! + m[0].length)}` : l))) : []));
  };
  it('a mark: every course reads the same, and the mark is not lost', () => {
    let tried = 0;
    for (const { name, lines, courses } of documents) {
      const marked = courses.filter((c) => /^\d{2,3}(?:[.,]\d{1,3})?(?:$| )/.test(c.rawGrade ?? '') && Number.parseFloat(c.rawGrade!.replace(',', '.')) > 12);
      for (const c of marked.slice(0, 2)) for (const sign of ['*', '†', '°']) for (const doc of signed(lines, c, sign, (f) => f === c.rawGrade!.split(' ')[0])) {
        assert.deepEqual(unsigned(rows(doc)), courses.map(rowOf), `${name}, ${sign}`);
        tried += 1;
      }
    }
    assert.ok(tried >= 100, `${tried} marks tried`);
  });
  it('a course’s credits: they are not taken for a mark', () => {
    let tried = 0;
    const wrong: string[] = [];
    for (const { name, lines, courses } of documents) {
      const at = courses.findIndex((c) => c.credits !== undefined);
      if (at === -1) continue;
      const grade = (c: ExternalCourseCandidate | undefined): string | undefined => c?.grade ?? c?.rawGrade?.replace(/[*†]/g, '');
      for (const doc of signed(lines, courses[at]!, '*', (f) => Number(f.replace(',', '.')) === courses[at]!.credits).slice(0, 3)) {
        tried += 1;
        if (grade(parseExternalTranscript(doc).courses[at]) !== grade(courses[at])) wrong.push(name);
      }
    }
    assert.ok(tried >= 150, `${tried} figures tried`);
    assert.deepEqual([...new Set(wrong)], []);
  });
});
