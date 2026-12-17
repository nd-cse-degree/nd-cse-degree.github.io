// Shapes from the DGS's transcript sweep of 2026-12-16 (a scanned bachelor's
// record whose PDF carries its OCR software's visible, re-typeset text, the
// original and then an English translation), every line invented: a
// university that does not exist, made-up titles and codes; only the column
// headers are generic layout vocabulary the reader must recognize.
//
// 1. Its rows print the credits and the hours BEFORE the code ("4   60
//    QX01234   Title …   QOV   OK"), under a header "CRED.   HOURS   …":
//    no row was read. The figures are those columns' cells; a box's rule read
//    as a mark before them is no cell; one figure where the header has two
//    says nothing about which it is, so no credits are read.
// 2. The title is the cell after the code, kept whole: the final-exam column
//    is empty on every row, and the header's fit took the title's last word
//    ("I", "2") as the grade. A grade word the record prints in its own cell
//    elsewhere, run into the title by the text layer, is the grade.
// 3. Its term lines are a year and a half ("Term: 2031/1", "Período:
//    2031/2"; 1 is the spring semester, 2 the fall, DGS 2026-12-15), with a
//    rule mark before them or the word split ("T erm").
// 4. Printed twice in Latin letters, the copy with English titles stays.
// 5. On a text-layer page its OCR software re-typeset (a line's words a
//    fraction of a unit apart in height), a row whose code, title and grade
//    sit 2.5 units above its credits came out as two lines of pieces; they
//    are one line again — never on a page a program wrote, never a header
//    printed on two lines.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { parseExternalTranscript } from '../src/transcript/external.ts';
import { groupLineRuns, pageLayout, type Run } from '../src/transcript/layout.ts';
import { rowOf } from './helpers/row-of.ts';

const HEADER = 'CRED.   HOURS   COURSE TITLE   GRADE   EXAM   STATUS';
// (A document under 200 letters and figures reads as having no text layer,
// so each record below is long enough to be read at all.)

describe('a record printing its credits and hours before the code', () => {
  const lines = [
    'NORTHGATE PROVINCIAL UNIVERSITY',
    'Academic Record',
    HEADER,
    'Term: 2031/1',
    '4   60   QX01234   Harbor Theory Seminar   QOV   OK',
    '3   45   QX01235   Methods of Lantern Study I   QAL   OK',
    '5   75   QX01236   Tidal Mapping C 2   QUR   OK',
    'I T erm:   2031/2',
    '4   60   QX02240   Applied Orchard Logic   QOV   OK',
    '3   45   QX02241   Ferry Route Planning Workshop QOV   OK',
    '15   QX02242   Lighthouse Survey   QAL   OK',
    'I   4   60   QX02243   Canal Engineering   QUR   OK',
  ];
  const rows = parseExternalTranscript(lines).courses.map(rowOf);

  it('reads every row, its credits from the first figure and its grade from the cell after the title', () => {
    assert.deepEqual(rows, [
      'QX 01234 | Harbor Theory Seminar | 4 | QOV | spring 2031',
      'QX 01235 | Methods of Lantern Study I | 3 | QAL | spring 2031',
      'QX 01236 | Tidal Mapping C 2 | 5 | QUR | spring 2031',
      'QX 02240 | Applied Orchard Logic | 4 | QOV | fall 2031',
      'QX 02241 | Ferry Route Planning Workshop | 3 | QOV | fall 2031',
      'QX 02242 | Lighthouse Survey | ? | QAL | fall 2031',
      'QX 02243 | Canal Engineering | 4 | QUR | fall 2031',
    ]);
  });

  it('keeps a title ending in a capital word that is no grade of the record', () => {
    const more = [...lines, '4   60   QX02244   Signals Lab DSP   QAL   OK'];
    assert.equal(parseExternalTranscript(more).courses.map(rowOf).at(-1), 'QX 02244 | Signals Lab DSP | 4 | QAL | fall 2031');
  });

  it('reads "CH." beside the credits as the hours, and a Portuguese term line', () => {
    const portuguese = [
      'NORTHGATE PROVINCIAL UNIVERSITY',
      'Academic Record',
      'CRED.   CH.   DISCIPLINA   AGC   SITUACAO',
      'Período: 2032/2',
      '2   30   QX03310   Estudo das Pontes   QAL   OK',
      '6   90   QX03311   Teoria dos Faróis   QOV   OK',
      '4   60   QX03312   Mapas das Marés   QUR   OK',
      '3   45   QX03313   Lógica dos Pomares   QAL   OK',
      '4   60   QX03314   Rotas das Balsas   QOV   OK',
    ];
    assert.deepEqual(parseExternalTranscript(portuguese).courses.map(rowOf), [
      'QX 03310 | Estudo das Pontes | 2 | QAL | fall 2032',
      'QX 03311 | Teoria dos Faróis | 6 | QOV | fall 2032',
      'QX 03312 | Mapas das Marés | 4 | QUR | fall 2032',
      'QX 03313 | Lógica dos Pomares | 3 | QAL | fall 2032',
      'QX 03314 | Rotas das Balsas | 4 | QOV | fall 2032',
    ]);
  });
});

describe('a record printed twice in Latin letters', () => {
  it('keeps the copy whose titles are English', () => {
    const lines = [
      'NORTHGATE PROVINCIAL UNIVERSITY',
      'CRED.   CH.   DISCIPLINA   AGC   SITUACAO',
      'Período: 2031/1',
      '4   60   QX01234   Teoria do Porto   QOV   OK',
      '3   45   QX01235   Estudo das Lanternas   QAL   OK',
      '5   75   QX01236   Mapas das Marés   QUR   OK',
      '4   60   QX01237   Lógica dos Pomares   QOV   OK',
      'English translation',
      HEADER,
      'Term: 2031/1',
      '4   60   QX01234   Theory of the Harbor   QOV   OK',
      '3   45   QX01235   Study of Lanterns   QAL   OK',
      '5   75   QX01236   Maps of the Tides   QUR   OK',
      '4   60   QX01237   Logic of Orchards   QOV   OK',
    ];
    assert.deepEqual(parseExternalTranscript(lines).courses.map(rowOf), [
      'QX 01234 | Theory of the Harbor | 4 | QOV | spring 2031',
      'QX 01235 | Study of Lanterns | 3 | QAL | spring 2031',
      'QX 01236 | Maps of the Tides | 5 | QUR | spring 2031',
      'QX 01237 | Logic of Orchards | 4 | QOV | spring 2031',
    ]);
  });
});

describe('a row whose cells sit at slightly different heights (text layers)', () => {
  // A page its OCR software re-typeset: each word drawn where the scan had
  // it, so a line's words sit a fraction of a unit apart in height, and each
  // row's code, title, grade and status 2.5 units above its credits and hours
  // — two lines of pieces by the 2-unit rule.
  const run = (x: number, y: number, text: string): Run => ({ x, y, text, width: text.length * 5 });
  const row = (y: number, jitter = true): Run[] => [
    run(40, y, '4'),
    run(70, jitter ? y + 0.3 : y, '60'),
    run(110, y + 2.5, 'QX01234'),
    run(180, jitter ? y + 2.8 : y + 2.5, 'Harbor Theory Seminar'),
    run(330, jitter ? y + 2.4 : y + 2.5, 'QOV'),
    run(400, jitter ? y + 3 : y + 2.5, 'OK'),
  ];
  const page = (jitter = true): Run[] => [600, 588, 576, 564, 552, 540].flatMap((y) => row(y, jitter));
  const ONE_LINE = '4   60   QX01234   Harbor Theory Seminar   QOV   OK';
  const textOf = (runs: Run[], joinDrift?: boolean) => groupLineRuns(runs, joinDrift ? { joinDrift } : {}).map((l) => l.text);

  it('joins the pieces of each row on a re-typeset page, and only with joinDrift', () => {
    assert.deepEqual(textOf(page(), true), Array(6).fill(ONE_LINE));
    assert.equal(textOf(page()).length, 12);
    assert.deepEqual(pageLayout(page(), 612, undefined, { joinDrift: true }).lines, Array(6).fill(ONE_LINE));
  });

  it('leaves a page a program wrote as it is: its lines each on one baseline', () => {
    assert.equal(textOf(page(false), true).length, 12);
  });

  it('puts back an hours figure drawn below its row, between the credits and the code', () => {
    // The first row's credits drawn with its code, its hours alone below.
    const rows = page().filter((r) => !(r.y >= 600 && (r.text === '4' || r.text === '60')));
    const moved = [...rows, run(40, 602.5, '4'), run(70, 600, '60')];
    assert.deepEqual(textOf(moved, true), Array(6).fill(ONE_LINE));
  });

  it('never joins a header printed on two lines, two printed lines, or pieces that overlap', () => {
    // A header whose second line's word sits under a gap of its first line.
    const header = [run(40, 700.3, 'Course'), run(200, 700, 'Credits'), run(300, 700.4, 'Grade'), run(100, 697.2, 'Title')];
    const lines = textOf([...header, ...page()], true);
    assert.deepEqual(lines.slice(0, 2), ['Course   Credits   Grade', 'Title']);
    // Two rows a line's height apart stay two rows (above), and pieces that
    // overlap across the page are not one row: a stamp's words over the first
    // row's hours keep that row in its two pieces.
    const stamp = textOf([...page(), run(60, 603.5, 'Stamp Word')], true);
    assert.equal(stamp.length, 7);
    assert.equal(stamp[1], '4   60');
  });
});
