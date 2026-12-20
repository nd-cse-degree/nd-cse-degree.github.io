// A pale, repeating security pattern can break rows or join two tables
// across the gutter. Locate the ruled headings and read the dark lines
// underneath them. Never mix cells from different horizontal bands.
import type { OcrBox, OcrLine } from './ocr-lines.ts';

type Word = { text: string; x: number; confidence?: number }; // fraction of the strip's width
type Read = (box: OcrBox, scale: number, threshold: number) => Promise<Word[]>;
type Band = { box: OcrBox; kind: 'term' | 'course' | 'wrap' };

export function panelHeading(line: OcrLine) {
  return /course no\s+course title.*credits ea\w+\s+grade grade points.*course no\s+course title/i.test(line.text);
}

function consensus(values: string[]) {
  const counts = new Map<string, number>();
  for (const v of values) if (v) counts.set(v, (counts.get(v) ?? 0) + 1);
  const best = [...counts].sort((a, b) => b[1] - a[1]);
  if (best[0] && best[0][1] >= 2 && best[0][1] !== best[1]?.[1]) return best[0][0];
}

function titleText(text: string) {
  // Isolated strokes in an uppercase title, before a colon or at the end.
  return text.replace(/\s+[.-]$/, '').replace(/([ -])([Il|i{]{1,3})(?=:|$)/g,
    (_, gap: string, strokes: string) => gap + 'I'.repeat(strokes.length));
}

export function panelCourse(samples: Word[][]) {
  const cells = samples.map(words => {
    const cell = (x0: number, x1: number) => words.filter(w => w.x >= x0 && w.x < x1).map(w => w.text).join(' ');
    const number = (s: string) => s.replace(/^~+\s+/, '').replace(/^(\d)(\d)$/, '$1.$2');
    const strongCode = words.filter(w => w.x < 0.11).every(w => (w.confidence ?? 100) >= 50);
    return [strongCode ? cell(0, 0.11).replace(/\s/g, '') : '', titleText(cell(0.11, 0.73)),
      number(cell(0.73, 0.84)), cell(0.84, 0.93), number(cell(0.93, 1))];
  });
  const patterns = [/^[A-Z]{2,5}\d{3,5}$/, /^[A-Z][A-Z0-9 ,:/&()'.-]{2,}$/, /^\d\.\d$/, /^[A-F][+-]?$/, /^[0-4]\.\d$/];
  const row = patterns.map((pattern, j) => consensus(cells.map(c => c[j]!).filter(v => pattern.test(v))));
  if (row.every(Boolean)) return row.join('   ');
}

/** Use the actual lower edges of two matching header boxes. */
function edges(header: OcrBox, width: number, ink: (x: number, y: number) => boolean) {
  const candidates: OcrBox[] = [];
  for (let y = header.y1 - Math.round(width / 100); y < header.y1 + 3; y++) {
    let start = 0;
    let last = -10;
    for (let x = 0; x < width; x++) {
      if (!ink(x, y)) continue;
      if (x - last >= 5) start = x;
      last = x;
      if (x - start >= width * 0.39 && !ink(x + 1, y) && !ink(x + 2, y)) candidates.push({ x0: start, x1: x, y0: y, y1: y });
    }
  }
  const left = candidates.find(c => c.x0 < width * 0.15 && Math.abs(c.x1 - width / 2) < width * 0.03);
  const right = candidates.find(c => left && c.x0 > left.x1 && Math.abs(c.y0 - left.y0) < width / 200 &&
    Math.abs(c.x1 - c.x0 - (left.x1 - left.x0)) < width / 100);
  return left && right ? [left, right] : [];
}

function bands(edge: OcrBox, ink: (x: number, y: number) => boolean, height: number) {
  const span = edge.x1 - edge.x0;
  const x0 = edge.x0 + Math.round(span * 0.006);
  const x1 = x0 + Math.round(span * 0.952);
  const strips: { first: number; gap: number; title: number; y0: number; y1: number }[] = [];
  for (let y = edge.y1 + 4; y < height * 0.885; y++) {
    let first = 1;
    let gap = 0;
    let title = 0;
    let count = 0;
    for (let x = x0; x < x1; x++) {
      if (!ink(x, y)) continue;
      count++;
      const pos = (x - x0) / span;
      first = Math.min(first, pos);
      if (pos > 0.103 && pos < 0.12) gap++;
      if (pos >= 0.12 && pos < 0.155) title++;
    }
    if (count < span * 0.014) continue;
    const s = strips.at(-1);
    if (!s || y - s.y1 > 2) strips.push({ first, gap, title, y0: y, y1: y });
    else {
      s.first = Math.min(s.first, first);
      s.gap += gap;
      s.title += title;
      s.y1 = y;
    }
  }
  const result: Band[] = [];
  const margin = Math.round(span / 260);
  for (const { y0, y1, first, gap, title } of strips) {
    if (y1 - y0 < span / 100 || y1 - y0 > span / 40) continue;
    const box = { x0, x1, y0: y0 - margin, y1: y1 + margin + 1 };
    if (first > 0.25 && first < 0.33) result.push({ box, kind: 'term' });
    else if (first < 0.03 && gap < 8 && title > 8) result.push({ box, kind: 'course' });
    else if (first > 0.11 && first < 0.15) result.push({ box, kind: 'wrap' });
  }
  return result;
}

async function readBand({ kind, box }: Band, read: Read) {
  const samples: Word[][] = [];
  if (kind === 'term') {
    const years: string[] = [];
    const seasons: string[] = [];
    const w = box.x1 - box.x0;
    const date = { x0: box.x0 + Math.round(w * 0.557), x1: box.x0 + Math.round(w * 0.703), y0: box.y0 - 1, y1: box.y1 + 1 };
    for (const scale of [2.5, 3, 3.5]) {
      const year = (await read(date, scale, scale < 3.5 ? 160 : 180)).filter(r => /^(?:19|20)\d\d$/.test(r.text));
      if (year.length === 1) years.push(year[0]!.text);
      const heading = (await read(box, scale - 1, 165)).map(w => w.text).join(' ');
      const term = /^SEMESTER\s*:?\s*(SPRING|SUMMER|FALL|WINTER)\b/.exec(heading);
      if (term) seasons.push(term[1]!);
    }
    const season = consensus(seasons);
    const year = consensus(years);
    if (season && year) return 'SEMESTER : ' + season + ' , ' + year;
    return;
  }
  for (const [scale, threshold] of [[1.6, 165], [2, 152], [1.8, 185], [2, 0], [2, 140]] as const) {
    samples.push(await read(box, scale, threshold));
    const result = kind === 'course' ? panelCourse(samples) :
      consensus(samples.map(a => a.map(w => w.text).join(' ')).filter(t => /^[A-Z][A-Z &-]+$/.test(t)));
    if (result) return result;
  }
}

/** Replace a complete panel only when every band reads and the
 * number of bounded course rows is at least the original count. Keep
 * summaries and everything outside the rows, including the grade key. */
export async function reviewPanels(lines: OcrLine[], data: Uint8ClampedArray, width: number, read: Read) {
  const header = lines.find(panelHeading)?.box;
  if (!header || width < 1200 || width <= data.length / (4 * width)) return;
  const ink = (x: number, y: number) => {
    const i = 4 * (x + y * width);
    return Math.max(data[i]!, data[i + 1]!, data[i + 2]!) < 155;
  };
  for (const edge of edges(header, width, ink)) {
    const rows = bands(edge, ink, data.length / (4 * width));
    const n = rows.filter(r => r.kind === 'course').length;
    if (rows[0]?.kind !== 'term' || n < 4 || rows.length > 50) continue;
    const inside = lines.filter(({ box: b }) => b && b.x1 - b.x0 > width / 100 && (b.x0 + b.x1) / 2 > edge.x0 && (b.x0 + b.x1) / 2 < edge.x1 &&
      (b.y0 + b.y1) / 2 >= rows[0]!.box.y0 && (b.y0 + b.y1) / 2 <= rows.at(-1)!.box.y1);
    const old = inside.filter(l => !/gpa|credits|cumulative/i.test(l.text) && /\b[A-Z]{2,5}\s*\d{3,5}\b/.test(l.text));
    if (old.length > n || !inside.length) continue;
    const out: OcrLine[] = [];
    let lastTerm = -1;
    for (const row of rows) {
      const text = await readBand(row, read);
      if (!text) break;
      const prev = out.at(-1);
      if (row.kind === 'wrap') {
        if (!prev?.box || prev.text.startsWith('SEMESTER') || row.box.y0 - prev.box.y1 > width * 0.006) break;
        const cells = prev.text.split('   ');
        cells[1] += ' ' + text;
        prev.text = cells.join('   ');
        prev.box.y1 = row.box.y1;
        continue;
      }
      if (row.kind === 'term') {
        const [, season, year] = /: (\w+) , (\d{4})/.exec(text)!;
        const position = Number(year) * 4 + ['WINTER', 'SPRING', 'SUMMER', 'FALL'].indexOf(season!);
        if (lastTerm >= position || prev?.text.startsWith('SEMESTER')) break;
        lastTerm = position;
      }
      out.push({ text, box: { ...row.box }, confidence: 55 });
    }
    if (out.at(-1)?.text.startsWith('SEMESTER') || out.length !== rows.filter(r => r.kind !== 'wrap').length || out.at(-1)?.box?.y1 !== rows.at(-1)!.box.y1) continue;
    const keep = inside.filter(l => /\b(?:gpa|cgpa|cumulative|credits attempted)\b/i.test(l.text));
    const start = lines.indexOf(inside[0]!);
    if (lines.indexOf(inside.at(-1)!) - start + 1 !== inside.length) continue;
    lines.splice(start, inside.length, ...[...out, ...keep].sort((a, b) => a.box!.y0 - b.box!.y0));
  }
}
