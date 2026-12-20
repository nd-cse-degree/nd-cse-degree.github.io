// Entirely invented OCR input. The crop reader is supplied in memory.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { parseExternalTranscript } from '../../src/transcript/external.ts';
import { reviewTable, type CropReader } from '../../src/transcript/ocr-table-review.ts';
import type { OcrBlockLike } from '../../src/transcript/ocr-lines.ts';

const scan = (lines: string[]) => parseExternalTranscript(['East Mill Institute of Applied Craft', 'Academic Transcript', 'Courses completed as part of a degree', ...lines, 'East Mill registrar office seal'], Array(lines.length + 4).fill(62)).courses;
const word = (text: string, x0: number, x1: number, confidence = 92) => ({ text, confidence, bbox: { x0, x1, y0: 40, y1: 60 } });
function table(rows: ReturnType<typeof word>[][]): OcrBlockLike[] {
  return [{ paragraphs: [{ lines: rows.map((row, i) => ({
    text: '', confidence: 60, baseline: { x0: 0, y0: 60 + i * 30, x1: 800, y1: 60 + i * 30 },
    words: row.map(w => ({ ...w, bbox: { ...w.bbox, y0: 40 + i * 30, y1: 60 + i * 30 } })),
  })) }] }];
}
const row = (code: string, ...tail: ReturnType<typeof word>[]) =>
  [word(code, 32, 162, 54), word('WEAVING', 190, 295), ...(tail.length ? tail : [word('2.50', 540, 595), word('C', 620, 633)])];
const peers = ['QZV-551', 'QZV-569', 'QZV-590', 'QZV-604'].map(code => row(code));
const read = async (rows: ReturnType<typeof word>[][], engine: CropReader) => {
  const result = await reviewTable(table(rows), engine);
  return result![0]!.paragraphs![0]!.lines!.map(l => l.words!.map(w => w.text).join(' '));
};
const crop = (...tokens: string[]) => tokens.map(text => ({ text, confidence: 91 }));

describe('Another reading of a damaged table cell', () => {
  it('keeps an acronym before an empty repeat column in the title', () => {
    const lines = ['Course   Term/Title   Replc   Credits Grade', 'FALL 2034 SEMESTER', 'QZV-785 WEAVING WITH RAY   2.50 C', 'QZV-789 KILN STUDIO   2.50 B', 'QZV-729 METALS   2.50 B'];
    assert.equal(scan(lines)[0]?.title, 'WEAVING WITH RAY');
    assert.equal(scan(lines.map(l => l.replace('WITH RAY', 'WITH   RAY')))[0]?.title, 'WEAVING WITH');
  });
  it('keeps real IT and normalizes a repeated numeral even if attached to one copy', () => {
    const lines = ['Type   Course Title   Credits   Grade', 'Spring 2032', 'QT   Orchid Culture I   2   B', 'QT   Workshoplll - Workshop Ill   2   S', 'QT   Digital Tools IT   4   B'];
    assert.deepEqual(scan(lines).map(c => c.title), ['Orchid Culture I', 'Workshop III - Workshop III', 'Digital Tools IT']);
  });
  it('checks a damaged letter beside a decimal and a joined pair against aligned columns', async () => {
    const damaged = row('QZV-623', word('2.50', 540, 595), word('C=', 620, 646, 21));
    const merged = row('QZV-695', word('2.50.C', 540, 633, 35));
    const result = await read([...peers, damaged, merged], async box => crop('2.50', box.x1 === 646 ? 'C-' : 'C'));
    assert.match(result.at(-2)!, /2\.50 C-$/);
    assert.match(result.at(-1)!, /2\.50 C$/);
    for (const value of ['1.50', '2.50']) {
      let count = 0;
      const conflict = await read([...peers, damaged], async () => crop(value, count++ === 0 ? 'B' : 'C-'));
      assert.match(conflict.at(-1)!, /C=$/);
    }
    assert.match((await read([damaged], async () => crop('2.50', 'C-')))[0]!, /C=$/);
  });
  it('accepts a subject only when the crop itself reads the same digits repeatedly', async () => {
    const rows = [...peers, row('QXV-713')];
    for (const [code, expected] of [['QZV-713', 'QZV-713'], ['QZV-718', 'QXV-713'], ['QXV-713', 'QXV-713']] as const) {
      const result = await read(rows, async () => crop(code, 'WEAVING'));
      assert.equal(result.at(-1)?.split(' ')[0], expected);
    }
    const plain = ['QZV0583', 'QZV0516', 'QZV0577', 'QZV0572', 'QZVO0543'].map(code => row(code));
    assert.match((await read(plain, async () => crop('QZV0543'))).at(-1)!, /^QZV0543 /);
    assert.match((await read(plain, async () => crop('QZV0548'))).at(-1)!, /^QZVO0543 /);
  });
});

it('checks a stroke against the printed title and another numbered part, never an isolated rule', async () => {
  const part = (n: string) => [word('SPA212', 30, 120), word('Calligraphy', 150, 302), word(n, 314, 320, 55), word('2.0', 530, 574), word('89', 614, 640)];
  assert.match((await read([part('|'), part('2')], async () => crop('Calligraphy', '1')))[0]!, /Calligraphy 1 /);
  assert.match((await read([part('|')], async () => crop('Calligraphy', '1')))[0]!, /Calligraphy \| /);
  assert.match((await read([part('IT'), part('I')], async () => crop('Calligraphy', 'II')))[0]!, /Calligraphy II /);
  assert.match((await read([part('IT'), part('I')], async () => crop('Calligraphy', 'IT')))[0]!, /Calligraphy IT /);
});

it('recognizes a Roman sequence in a table with a type column', () => {
  const lines = ['Type   Course Title   Credits   Grade', 'Spring 2032', 'QT   Orchid Culture I   2   B', 'QT   Pottery 1   2   B',
    'QT   Dyeing I   2   C', 'QT   Pottery II   2   B', 'QT   Dyeing II   2   B', 'QT   Ceramics 1   2   B'];
  assert.equal(scan(lines)[2]!.title, 'Dyeing I');
  assert.equal(scan(lines)[1]!.title, 'Pottery I');
  assert.equal(scan(lines.map(l => l.replace(' II ', ' IV ')))[1]!.title, 'Pottery 1');
  assert.equal(scan([...lines, 'QT   Ceramics 2   2   B']).at(-2)!.title, 'Ceramics 1');
});

it('allows a wrapped OCR title in a complete row under a credit and score header', () => {
  const title = 'Preparation of Specialized Natural Inks for Printing Traditional Decorative Patterns on Cotton Fabric';
  const lines = ['Course   Category   Credit   Score', 'Academic Year 2034-2035 1 Term', title + '   RC   2   88', 'Pottery   RC   2   84'];
  assert.equal(scan(lines)[0]?.title, title);
});

it('uses a second printing only for a matching course sequence and an independently balanced credit total', () => {
  const lines = ['Course Number   Course   Credits Record   Exam Date',
    '810021   Kiln Use   4   87   2033-02', '810023   Enamels   |   68   2033-00', '810025   Foundry   2   93   2033-07',
    '810029   Casting   4   82   2033-11', 'Total Credits Listed   11.0', '',
    '810021   Atelier du four   4   87   2033 02', '810023   Vernis   1   68   2033 07',
    '810025   Fonderie   2   93   2033 07', '810029   Moulage   4   82   2033 11'];
  const result = scan(lines);
  assert.equal(result.length, 4);
  assert.equal(result[1]?.season, 'spring');
  assert.equal(result[1]?.credits, 1);
  assert.equal(result[1]?.lowConfidence, true);
  assert.equal(scan(lines.map(l => l.replace('11.0', '12.0')))[1]?.credits, undefined);
  assert.equal(scan(lines.map(l => l.replace('Vernis   1   68', 'Vernis   1   78')))[1]?.credits, undefined);
  assert.equal(scan(lines.map(l => l.replace('810023   Vernis', '810024   Vernis')))[1]?.season, undefined);
});

it('recovers a stamped exam cell only from repeated readings in its column', async () => {
  const head = ['Course', 'Number', 'Course', 'Credits', 'Record', 'Exam', 'Date'].map((t, i) => word(t, 30 + i * 110, 119 + i * 110));
  const exam = (id: string, mark: string, date: string) => [word(id, 20, 100), word('Embroidery', 130, 330), word('4', 495, 510),
    word(mark, 550, 582, 82), word(date, 690, 787)];
  const good = ['880091', '880092', '880093', '880094'].map(id => exam(id, '78', '2033-02'));
  const rows = [head, ...good, exam('880095', '08', 'stain')];
  assert.match((await read(rows, async box => crop(box.x0 < 600 ? '68' : '2033-08'))).at(-1)!, /68 2033-08$/);
  assert.match((await read(rows, async () => crop('2033-17'))).at(-1)!, /08 stain$/);
  assert.match((await read(rows.slice(1), async () => crop('68'))).at(-1)!, /08 stain$/);
});
