// A marks memo has two side-by-side lists per year. Reading the column
// alone keeps the serial number, security pattern and rules out of the
// title. Never infer a course, semester, or grade from a column reading.
import { pageContext } from './ocr-canvas.ts';
import { lineGeometry, type OcrBox, type OcrLine } from './ocr-lines.ts';
import { readMarksMemo } from './marks-memo.ts';

type Cell = { text: string; y: number };
type Strip = { title: OcrBox; credit: OcrBox };
export type StripReader = (box: OcrBox, scale: number, single?: boolean) => Promise<Cell[]>;

/** The two wide gaps between long vertical rules are the title columns.
 * Allow the lines of a tilted table to drift a few pixels. */
export function verticalRules(data: Uint8ClampedArray, width: number, y0: number, y1: number) {
  const drift = Math.max(1, Math.round(width / 600));
  const edges: { left: number; right: number }[] = [];
  for (let x = drift; x < width - drift; x++) {
    let dark = 0;
    for (let y = y0; y < y1; y++) {
      for (let d = -drift; d <= drift; d++) {
        if (data[(y * width + x + d) * 4]! < 150) {
          dark++;
          break;
        }
      }
    }
    if (dark < (y1 - y0) * 0.85) continue;
    const last = edges.at(-1);
    if (last && x - last.right <= drift) last.right = x;
    else edges.push({ left: x, right: x });
  }
  return edges;
}

export function memoRules(data: Uint8ClampedArray, width: number, y0: number, y1: number): Strip[] | undefined {
  const edges = verticalRules(data, width, y0, y1);
  const drift = Math.max(1, Math.round(width / 600));
  const gaps: OcrBox[] = edges.slice(1).map((e, i) => ({ x0: edges[i]!.right + drift, x1: e.left - drift, y0, y1 }));
  const wide = gaps.flatMap((b, i) => b.x1 - b.x0 > width * 0.22 ? [i] : []);
  if (wide.length !== 2 || wide[1]! - wide[0]! !== 5) return;
  const pair = wide.map(i => ({ title: gaps[i]!, credit: gaps[i + 3]! }));
  if (pair.some(s => !s.credit || s.credit.x1 - s.credit.x0 < width * 0.02 || s.credit.x1 - s.credit.x0 > width * 0.09)) return;
  return pair;
}

export function matchingCell(readings: Cell[][], y: number, tolerance: number) {
  const matches = readings.flatMap(list => {
    const cells = list.filter(c => Math.abs(c.y - y) <= tolerance);
    return cells.length === 1 ? [cells[0]!.text] : [];
  });
  return matches.length >= 2 && new Set(matches).size === 1 ? matches[0] : undefined;
}

export const memoHeading = (line: OcrLine) => /subject\s+title.*subject\s+title/i.test(line.text);

export async function reviewMemo(lines: OcrLine[], data: Uint8ClampedArray, width: number, read: StripReader) {
  const memo = readMarksMemo(lines.map(l => l.text), lineGeometry(lines));
  const bands = lines.filter(l => /semester.*year.*semester/i.test(l.text) && l.box);
  if (!memo || bands.length < 2 || bands.length > 6) return;
  const changes = new Map<number, { semester: number; title?: string; credits?: number }[]>();
  let sum = 0;
  for (const [i, band] of bands.entries()) {
    const rows = memo.rows.filter(r => r.yearOfStudy === i + 1);
    if (rows.length === 0 || rows.some(r => !lines[r.line]?.box || !r.semester)) return;
    const y0 = band.box!.y1;
    const next = bands[i + 1]?.box?.y0 ?? lines.find(l => /\bnumber of credits\b/i.test(l.text))?.box?.y0;
    const end = lines[rows.at(-1)!.line]!.box!.y1;
    const y1 = next && next > end ? Math.max(end, next - Math.round(width * 0.02)) : end;
    if (y1 <= y0) return;
    const pair = memoRules(data, width, y0, y1);
    if (!pair) return;
    for (const [side, columns] of pair.entries()) {
      const group = rows.filter(r => r.semester === side + 1);
      if (group.length < 2) return;
      const middle = (j: number) => {
        const box = lines[group[j]!.line]!.box!;
        return (box.y0 + box.y1) / 2;
      };
      const pitch = (middle(group.length - 1) - middle(0)) / (group.length - 1);
      if (pitch <= 0) return;
      const titles = [await read(columns.title, 1.8), await read(columns.title, 1.5)];
      for (const list of titles) for (const cell of list) {
        cell.text = cell.text.replace(/\s*-\s*([Il|1]{1,3})$/, (_, digits: string) => ' - ' + 'I'.repeat(digits.length));
      }
      const credits = [await read(columns.credit, 1.6), await read(columns.credit, 1.8)];
      for (const list of credits) for (const cell of list) {
        cell.text = cell.text.replace(/^(\d)[:.,](\d)[.)]?$/, '$1.$2');
      }
      for (const [j, row] of group.entries()) {
        const y = middle(j);
        const title = matchingCell(titles, y, pitch * 0.49);
        const credit = matchingCell(credits, y, pitch * 0.49);
        const value = credit && /^[1-9]\.[05]$/.test(credit) ? Number(credit) : undefined;
        sum += value ?? row.credits ?? NaN;
        const fixes = changes.get(row.line) ?? [];
        fixes.push({ semester: side + 1, title: title && /^[A-Z][A-Z &/.,()+:-]+$/.test(title) ? title : undefined, credits: value });
        changes.set(row.line, fixes);
      }
    }
  }
  const total = lines.find(l => /\bnumber of credits\b/i.test(l.text) && l.box);
  const run = total?.runs?.find(r => /^\d\d/.test(r.text));
  let balanced = memo.credits === sum;
  if (!balanced && run && total?.box && Number.isFinite(sum)) {
    const margin = Math.round((total.box.y1 - total.box.y0) / 4);
    const box = { ...total.box, x0: run.x0 - margin, x1: run.x1 + margin };
    const values = [await read(box, 1.6), await read(box, 1.8)];
    if (values.every(list => list.length === 1 && list[0]!.text === String(sum))) {
      total.text = total.text.replace(run.text, String(sum));
      total.confidence = Math.min(total.confidence, 65);
      balanced = true;
    }
  }
  for (const [i, fixes] of changes) {
    if (!balanced) for (const f of fixes) f.credits = undefined;
    lines[i]!.memoCells = fixes;
  }
}

/** The same canvas operations in the browser and the Node benchmark. */
export function memoStrip(page: CanvasImageSource, canvas: HTMLCanvasElement, box: OcrBox, scale: number, single = false) {
  const w = box.x1 - box.x0;
  const h = box.y1 - box.y0;
  const pad = 15;
  const sy = single ? 1 : 1.4;
  canvas.width = Math.round(w * scale) + 2 * pad;
  canvas.height = Math.round(h * sy) + 2 * pad;
  const ctx = pageContext(canvas)!;
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(page, box.x0, box.y0, w, h, pad, pad, canvas.width - 2 * pad, canvas.height - 2 * pad);
  return (l: { text: string; bbox: OcrBox }): Cell => ({ text: l.text.trim().replace(/\s+/g, ' '), y: box.y0 + ((l.bbox.y0 + l.bbox.y1) / 2 - pad) / sy });
}
