// A repeated ruled table with a session and level, a code column and
// separate credit, letter and point columns. Read from inside the rules.
import type { OcrBox, OcrLine } from './ocr-lines.ts';
import { verticalRules, type StripReader } from './ocr-memo.ts';

interface Evidence {
  count: number;
  bounded: boolean;
  total: number;
  credit: string[];
  grade: string[];
  points: string[];
}

const amount = /^\d\.\d\d$/;
const letter = /^[A-F][+-]?$/;

/** DGS: a shifted column can be paired in order only when confined
 * to this table, complete and balanced. Bracketed carry-over counts
 * towards the printed total but stays on its earlier course attempt. */
export function alignedValues({ count, bounded, total, credit, grade, points }: Evidence) {
  if (!bounded || count < 3 || grade.length !== count || points.length !== count) return;
  let earned = 0;
  const values: string[] = [];
  for (const [i, c] of credit.entries()) {
    const extra = /^\[\+\s*(\d\.\d\d)\]$/.exec(c);
    if (extra && i === 1 && Number(extra[1]) > 0 && credit.length === count + 1) earned += Number(extra[1]);
    else if (amount.test(c) && Number(c) > 0) {
      values.push(c);
      earned += Number(c);
    } else return;
  }
  if (values.length !== count || Math.round(earned * 100) !== Math.round(total * 100)) return;
  const key = new Map<string, string>();
  const pointOf = new Map<string, string>();
  for (let i = 0; i < count; i++) {
    const g = grade[i]!;
    const p = points[i]!;
    if (!letter.test(g) || !amount.test(p) || (key.has(p) && key.get(p) !== g) || (pointOf.has(g) && pointOf.get(g) !== p)) return;
    pointOf.set(g, p);
    key.set(p, g);
  }
  return values.map((credits, i) => ({ credits, grade: grade[i]!, point: points[i]! }));
}

export const levelHeading = (l: OcrLine) => /\blevel\s*-\s*\d\s+term\b/i.test(l.text);
const code = /^([A-Z]{2,5}\s*\d{3,4})\b/;
const center = (l: OcrLine) => (l.box!.y0 + l.box!.y1) / 2;

async function agree(read: StripReader, box: OcrBox, scales: number[], single = false) {
  if (box.x1 <= box.x0 || box.y1 <= box.y0) return;
  const counts = new Map<string, number>();
  for (const scale of scales) {
    const lines = await read(box, scale, single);
    if (!lines.length) continue;
    const value = lines.map(l => l.text).join('\n');
    counts.set(value, (counts.get(value) ?? 0) + 1);
  }
  const valid = [...counts].filter(([, n]) => n >= 2);
  return valid.length === 1 ? valid[0]![0] : undefined;
}

export async function reviewLevels(lines: OcrLine[], data: Uint8ClampedArray, w: number, read: StripReader) {
  const heads = lines.flatMap((l, i) => levelHeading(l) ? [i] : []);
  if (heads.length < 2 || heads.length > 6) return;
  const size = Math.round(w / 48);
  const pixel = (x: number, y: number) => data[4 * (y * w + x)]! < 140;
  const rule = (x: number, start: number, direction: number) => {
    for (let d = 0; d < 2.5 * size; d++) {
      const y = Math.round(start + d * direction);
      let ink = 0;
      for (let i = -size; i <= size; i++) if (pixel(x + i, y) || pixel(x + i, y + direction)) ink++;
      if (ink > (x < w * 0.5 ? 1.85 : 1.4) * size) return y + direction;
    }
    return undefined;
  };
  for (const [i, at] of heads.entries()) {
    const end = heads[i + 1] ?? lines.length;
    const rows = lines.slice(at + 1, end).filter(l => l.box && code.test(l.text));
    if (rows.length < 4 || rows.length > 30) continue;
    const first = rows[0]!;
    const last = rows.at(-1)!;
    const top = center(first);
    const bottom = center(last);
    const left = first.runs?.[0]?.x0;
    if (left === undefined || left >= w / 4 || bottom - top < 3 * size) continue;
    const edges = verticalRules(data, w, Math.ceil(top + size / 2), Math.floor(bottom - size));
    const bars = edges.filter(e => e.left > left && e.right - e.left < size / 2);
    if (bars.length !== 4) continue;
    const [a, b, c, d] = bars;
    if (b!.left - a!.right < w * 0.35 || d!.left - c!.right > w * 0.1) continue;
    const mid = (x: number, y: number) => Math.round((x + y) / 2);
    const bounds = (x: number) => {
      const y0 = rule(x, top - size * 0.25, -1);
      const y1 = rule(x, bottom - size, 1);
      if (!y0 || !y1 || y1 <= y0) return;
      return { y0: y0 + 3, y1: y1 - 2 };
    };
    const names = bounds(a!.right + size * 2);
    const cr = bounds(mid(b!.right, c!.left));
    const gr = bounds(mid(c!.right, d!.left));
    if (!names || !cr || !gr) continue;
    const credit = { ...cr, x0: b!.right + 4, x1: c!.left - 4 };
    const grade = { ...gr, x0: c!.right + 4, x1: d!.left - 4 };
    const title = { ...names, x0: a!.right + 1, x1: b!.left - 2 };
    const header = lines[at]!;
    const update = (line: OcrLine, text: string) => {
      line.text = text;
      line.confidence = Math.min(line.confidence, 55);
    };

    // A stroke numeral before the credits next to a companion
    // practical. Keep it only if the second title repeats that stem.
    const part = /^(.+?)\s+11\s{2,}(\d{3})\s*[|]?\s*([A-F][+-]?)\s+(\d\.\d\d)$/.exec(first.text);
    if (part && rows[1]!.text.includes(part[1]!.replace(code, '').replace(/^[|\s]+/, '') + ' II ')) {
      const value = await agree(read, { ...credit, y1: cr.y0 + size - 2 }, [1, 1.3], true);
      if (value && amount.test(value) && value.replace('.', '') === part[2]) {
        update(first, part[1] + ' II   ' + value + '   ' + part[3] + '   ' + part[4]);
      }
    }
    // A malformed first result on a pass-only table needs positive
    // readings of the grade itself and no numeric point.
    const suspect = /(\d\.\d\d)\s+(\d)\s+[-—.]+$/.exec(first.text);
    if (suspect && rows.filter(r => /[ |]S\b/.test(r.text)).length >= 3) {
      const result = await agree(read, { ...grade, x0: grade.x0 - 2, y0: gr.y0 - 2, y1: gr.y0 + size - 1 }, [1.15, 1.3, 1.5], true);
      if (result === 'S') update(first, first.text.slice(0, suspect.index) + suspect[1] + '   ' + result);
    }
    const before = lines[lines.indexOf(last) - 1];
    if (before?.box && !code.test(before.text) && before.box.x0 >= title.x0 - 6 &&
        before.box.x0 <= title.x0 + size && last.box!.y1 - last.box!.y0 > size * 1.4) {
      // A wrapped title at the foot: find the two baselines by
      // their ink at the start of the title, clear of the bottom rule.
      const spans: { start: number; end: number }[] = [];
      for (let y = title.y1 - size * 2; y < title.y1 - 1; y++) {
        let count = 0;
        for (let x = title.x0; x < title.x0 + 5 * size; x++) if (pixel(x, y)) count++;
        if (count < size / 4) continue;
        const tail = spans.at(-1);
        if (tail && y - tail.end < 3) tail.end = y;
        else spans.push({ start: y, end: y });
      }
      const tall = spans.filter(s => s.end - s.start >= size * 0.35);
      if (tall.length === 2) {
        const [up, down] = tall;
        const split = mid(up!.end, down!.start);
        const topLine = await agree(read, { ...title, y0: up!.start - 13, y1: split }, [1, 1.15, 1.3], true);
        const bottomLine = await agree(read, { ...title, x1: mid(title.x0, title.x1), y0: split, y1: down!.end + 1 }, [1, 1.15, 1.3], true);
        const amountRead = await agree(read, { ...credit, y0: Math.floor(cr.y1 - size * 1.35) }, [1, 1.3], true);
        const match = /[| ]([A-FS][+-]?)(?=\s|$|[|])/.exec(last.text.slice(last.text.lastIndexOf('   ')));
        const g = match?.[1] ?? /\|\s*([A-FS][+-]?)(?=\s|$|[|])/.exec(last.text)?.[1];
        if (topLine && bottomLine && amountRead && amount.test(amountRead) && g &&
            topLine.startsWith(before.text.split(' ')[0]!) && /\p{L}{3}/u.test(bottomLine)) {
          update(last, code.exec(last.text)![1] + '   ' + topLine + ' ' + bottomLine.replace(/\s+~+$/, '') + '   ' + amountRead + '   ' + g);
          last.box = { ...last.box!, y0: Math.min(before.box.y0, last.box!.y0) };
          update(before, '');
        }
      }
    }
    if (!/\[\s*\+/.test(first.text) || /\d\.\d\d/.test(last.text) || !header.box) continue;
    const point = bounds(d!.right + 3 * size);
    if (!point) continue;
    const bounded = [cr, point].every(b => Math.abs(b.y1 - gr.y1) <= size / 2 && Math.abs(b.y0 - gr.y0) <= size / 2)
      && Math.abs(names.y1 - gr.y1) <= 2 * size && Math.abs(names.y0 - gr.y0) <= 2 * size;
    if (!bounded || new Set(rows.map(r => code.exec(r.text)![1]!.replace(/\s/g, ''))).size !== rows.length) continue;
    const pointBox = { ...point, x0: d!.right + 4, x1: d!.right + 5 * size };
    const footer = { x0: left - 4, x1: left + 10 * size, y0: names.y1 + 10, y1: names.y1 + size + 6 };
    const totals = await agree(read, footer, [1.3, 1.5], true);
    const total = /credit\s+ea\w+[\s:]+(\d+\.\d\d)/i.exec(totals ?? '');
    if (!total) continue;
    const readList = async (box: OcrBox) => {
      const column = await agree(read, box, [1.5, 1.65]);
      return column?.split('\n').map(t => t.replace(/^(\d)(\d\d)$/, '$1.$2')) ?? [];
    };
    const credits = await readList(credit);
    const grades = await readList(grade);
    const points = await readList(pointBox);
    const values = alignedValues({ count: rows.length, bounded, total: Number(total[1]), credit: credits, grade: grades, points });
    if (!values) continue;
    const heading = { x0: Math.round(w / 2) + size, x1: pointBox.x1, y0: header.box.y0 - size + 9, y1: point.y0 - size + 7 };
    const dates: string[] = [];
    for (const scale of [1.15, 1.3, 1.5]) {
      const phrase = await read(heading, scale, true);
      const period = /\(([A-Za-z]+),\s*(\d{4})\s*-\s*([A-Za-z]+),\s*(\d{4})\)/.exec(phrase.map(l => l.text).join(' '));
      if (period) dates.push(period[0].replace(/,\s*/g, ', '));
    }
    const titleBox = { ...title, y1: Math.floor(title.y1 - size / 3) };
    const namesAgain = await read(titleBox, 1.3);
    const check = await read(titleBox, 1);
    if (namesAgain.length !== rows.length || check.length !== rows.length) continue;
    if (dates.length >= 2 && new Set(dates).size === 1) update(header, header.text.replace(/\s+grade point.*$/i, '') + ' ' + dates[0]);
    rows.forEach((row, j) => {
      const id = code.exec(row.text)![1]!;
      let name = row.text.slice(id.length).trim().replace(/^[|\[]/, '').split(/\s{2,}/)[0]!;
      const clean = namesAgain[j]!.text;
      if (clean === check[j]!.text && clean.replace(/rn/g, 'm') === name.replace(/mn|rn/g, 'm')) name = clean;
      const v = values[j]!;
      update(row, [id, name, v.credits, v.grade, v.point].join('   '));
    });
  }
}
