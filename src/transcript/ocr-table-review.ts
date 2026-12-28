// A targeted second look at weak rows after the isolated-word pass. These
// checks are shared by the browser and the OCR benchmark. Neighbours tell
// us where to look. Only new readings of this row can supply a value.
import { pageContext } from './ocr-canvas.ts';
import { reviewPeriodCells } from './ocr-translation.ts';
import { levelHeading, reviewLevels } from './ocr-level-table.ts';
import { memoHeading, memoStrip, reviewMemo, type StripReader } from './ocr-memo.ts';
import { panelHeading, reviewPanels } from './ocr-panels.ts';
import type { OcrBlockLike, OcrBox, OcrLine } from './ocr-lines.ts';
import { REREAD_BELOW, withRereadWords, type RereadWord as Word } from './ocr-reread.ts';

type Token = Pick<Word, 'text' | 'confidence'>;
type CropMode = 'digits' | 'subject';
export type CropReader = (box: OcrBox, scale: number, threshold: number, margin: number, mode?: CropMode) => Promise<Token[]>;

export function cropOptions(mode?: CropMode): Record<string, string> {
  return mode ? { tessedit_char_whitelist: mode === 'digits' ? '0123456789-' : 'ABCDEFGHIJKLMNOPQRSTUVWXYZ' } : {};
}

const height = (w: Word) => w.bbox.y1 - w.bbox.y0;
const span = (a: Word, b: Word): OcrBox => ({
  x0: a.bbox.x0, x1: b.bbox.x1, y0: Math.min(a.bbox.y0, b.bbox.y0), y1: Math.max(a.bbox.y1, b.bbox.y1),
});
const codePattern = /^(?:\d+[|/])?([A-Z]{2,6})(-?)(\d{3,6})$/;
const decimal = /^\d{1,2}[.,]\d{2}$/;
const letter = /^[A-F][+-]?$/;
const creditKey = (s: string) => s.replace(',', '.');

type Code = { word: Word; prefix: string; number: string; row: readonly Word[] };
type Pair = { credit: Word; grade: Word };
type Replacement = Map<Word, readonly Word[]>;

/**
 * Narrow capitals can look like figures at the start of a subject.
 * Establish the column from other rows, then read each suspect glyph on
 * its own. Never derive a subject from the neighbouring courses. Keep the
 * original word confidence so the preview still asks for a check.
 */
async function reviewSubject(row: readonly Word[], rows: readonly Word[][], read: CropReader, replace: Replacement) {
  const subject = row[0]!;
  const number = row[1]!;
  if (subject.confidence >= REREAD_BELOW || !/^11[A-Z]{1,4}$/.test(subject.text) ||
      !/^\d{3,6}$/.test(number.text) || !/^\p{L}/u.test(row[2]!.text)) return;
  const { symbols } = subject;
  if (!symbols || symbols.map(s => s.text).join('') !== subject.text || symbols.length !== subject.text.length) return;
  const peers = rows.filter(([prefix, n]) => prefix && n && /^[A-Z]{2,6}$/.test(prefix.text) &&
    /^\d+$/.test(n.text) && n.text.length === number.text.length &&
    Math.abs(prefix.bbox.x0 - subject.bbox.x0) <= height(subject) / 2 &&
    Math.abs(n.bbox.x0 - number.bbox.x0) <= height(number) / 2 &&
    Math.abs(n.bbox.y0 - number.bbox.y0) >= height(number));
  if (peers.length < 3) return;

  let text = '';
  for (const symbol of symbols.slice(0, 2)) {
    const matches: Token[] = [];
    for (const [scale, threshold] of [[1.5, 140], [1.5, 170], [1.6, 150]] as const) {
      const [token, extra] = await read(symbol.bbox, scale, threshold, 3, 'subject');
      if (!token || extra || token.confidence < 50) continue;
      if (token.text !== 'I') return;
      matches.push(token);
    }
    if (matches.length < 2 || !matches.some(t => t.confidence > subject.confidence)) return;
    text += matches[0]!.text;
  }
  replace.set(subject, [{ ...subject, text: text + subject.text.slice(2) }]);
}

/** Require a peer subject in the same column and two new readings of
 * the entire code. Never change the number or derive it from nearby rows.
 * A duplicate round glyph at the letter/digit boundary needs a narrower
 * crop. An unclear letter on a hyphenated row benefits from title context. */
async function reviewCode(code: Code, codes: Code[], read: CropReader, replace: Replacement) {
  const { word, prefix, number, row } = code;
  const doubled = prefix.endsWith('O') && number.startsWith('0');
  if (!doubled && (!number.startsWith('-') || row[0] !== word)) return;
  const peers = codes.filter(p => p.number.length === number.length &&
    p.number.startsWith('-') === number.startsWith('-') && Math.abs(p.word.bbox.x1 - word.bbox.x1) <= height(word) / 2 &&
    p.word.text === p.prefix + p.number && Math.abs(p.word.bbox.y0 - word.bbox.y0) >= height(word));
  const possible = peers.filter(p => doubled ? p.prefix + 'O' === prefix :
    p.prefix.length === prefix.length && [...prefix].filter((c, i) => c !== p.prefix[i]).length === 1);
  if (possible.length < 3) return;
  const strong = new Set(possible.filter(p => possible.filter(q => q.prefix === p.prefix).length >= 3).map(p => p.prefix));
  if (strong.size !== 1) return;
  const subject = [...strong][0]!;
  const box = { ...word.bbox };
  if (doubled && word.text !== prefix + number) {
    // A table rule joined the line number to the code. Crop at the edge
    // of the nearest independently bounded code.
    const distance = (p: Code) => Math.abs(p.word.bbox.y0 - box.y0);
    const near = possible.filter(p => p.prefix === subject).sort((a, b) => distance(a) - distance(b))[0]!;
    box.x0 = near.word.bbox.x0;
  } else if (!doubled) {
    const creditAt = row.findIndex(w => decimal.test(w.text) || /^\d+[.,]\d\d\.[A-F]/.test(w.text));
    if (creditAt < 2) return;
    Object.assign(box, span(word, row[creditAt - 1]!));
  }
  const samples = doubled ? [[0.6, 170], [0.7, 150], [0.7, 185], [0.8, 170], [0.8, 185]] as const
    : [[1.6, 175], [1.6, 185], [2, 165], [2, 195]] as const;
  const matches: Token[] = [];
  for (const [scale, threshold] of samples) {
    const [token, extra] = await read(box, scale, threshold, doubled ? 5 : 4);
    if (!token || (doubled && extra)) continue;
    if (token.text === word.text && token.confidence >= REREAD_BELOW) return;
    if (token.text === subject + number && token.confidence >= 50) matches.push(token);
  }
  if (matches.length >= 2 && matches.some(t => t.confidence > 60)) {
    replace.set(word, [{ ...word, text: matches[0]!.text, bbox: { ...word.bbox, x0: box.x0 } }]);
  }
}

/** A weak, malformed grade after a credit or joined to it. Read the
 * pair at higher resolution with and without background suppression.
 * The decimal must match, the grade (including any sign) must agree. */
async function reviewGrade(row: readonly Word[], pairs: Pair[], read: CropReader, replace: Replacement) {
  const last = row.at(-1)!;
  const prev = row.at(-2)!;
  if (last.confidence >= REREAD_BELOW || letter.test(last.text)) return;
  const joined = /^(\d{1,2}[.,]\d\d)\.[A-F][+-]?$/.exec(last.text);
  if (!joined && (!decimal.test(prev.text) || !/^(?:[a-z]|[A-F]=)$/.test(last.text))) return;
  const credit = joined ? joined[1]! : prev.text;
  const box = joined ? last.bbox : span(prev, last);
  const tolerance = (box.y1 - box.y0) / 2;
  const nearby = pairs.filter(p => Math.abs(p.credit.bbox.x0 - box.x0) <= tolerance &&
    Math.abs(p.grade.bbox.x1 - box.x1) <= tolerance * 2 && Math.abs(p.grade.bbox.y0 - box.y0) > tolerance * 2);
  if (nearby.length < 3) return;
  const agreed: Token[] = [];
  for (const threshold of [0, 150, 175]) {
    const [value, grade, extra] = await read(box, 2, threshold, 4);
    if (!value || !grade || extra || grade.confidence < 70 || value.confidence < 70) continue;
    if (creditKey(value.text) !== creditKey(credit) || !letter.test(grade.text)) return;
    agreed.push(grade);
  }
  const grade = agreed[0];
  if (!grade || agreed.length < 2 || agreed.some(g => g.text !== grade.text)) return;
  if (!joined) {
    replace.set(last, [{ ...last, text: grade.text }]);
    return;
  }
  const peer = nearby[0]!;
  if (peer.credit.bbox.x1 >= peer.grade.bbox.x0 || peer.grade.bbox.x0 >= box.x1) return;
  replace.set(last, [
    { ...last, text: credit, bbox: { ...box, x1: peer.credit.bbox.x1 } },
    { ...last, text: grade.text, bbox: { ...box, x0: peer.grade.bbox.x0 } },
  ]);
}

const monthCell = /^(?:19|20)\d\d-(?:0[1-9]|1[0-2])$/;

/** A mark or exam month seen through a stamp. Stretch faint narrow
 * figures horizontally. Conflicting clear readings leave the scan alone. */
async function figures(read: CropReader, box: OcrBox, month: boolean) {
  const valid = month ? monthCell : /^(?:\d\d|100)$/;
  const sizes = month ? [[1.5, 205], [1.5, 215], [1.65, 205], [1.8, 190]] as const :
    [[1, 215], [1.3, 215], [1.3, 224], [1.5, 215]] as const;
  const values: string[] = [];
  for (const [scale, threshold] of sizes) {
    const [value, extra] = await read(box, scale, threshold, 6, 'digits');
    if (value && !extra && valid.test(value.text) && value.confidence >= 75) values.push(value.text);
  }
  return values.length >= 2 && new Set(values).size === 1 ? values[0] : undefined;
}

async function reviewExams(rows: readonly Word[][], read: CropReader, replace: Replacement) {
  if (!rows.some(row => /\bcredits (?:record|mark|grade) exam date\b/i.test(row.map(w => w.text).join(' ')))) return;
  const table = rows.filter(r => /^\d{5,12}$/.test(r[0]!.text) && r.length >= 5);
  const aligned = table.filter(r => monthCell.test(r.at(-1)!.text) && /^\d\d$/.test(r.at(-2)!.text));
  if (aligned.length < 4) return;
  const median = (a: number[]) => a.sort((x, y) => x - y)[Math.floor(a.length / 2)]!;
  const column = median(aligned.map(r => r.at(-2)!.bbox.x0));
  for (const row of table) {
    const i = row.findIndex(w => Math.abs(w.bbox.x0 - column) < height(w) && /^\d{2,3}\)?$/.test(w.text));
    if (i < 3 || !/^[\d|Il]{1,2}$/.test(row[i - 1]!.text)) continue;
    const mark = row[i]!;
    if (mark.confidence < 90 && /^(?:0\d|\d0)|\)$/.test(mark.text)) {
      const value = await figures(read, mark.bbox, false);
      if (value && value !== mark.text) replace.set(mark, [{ ...mark, text: value, confidence: 65 }]);
    }
    const tail = row.slice(i + 1);
    // Intact dates and well-defined digit boxes go to the normal
    // reader. Use column geometry only where the stamp broke the box.
    if (!tail.length || (tail.length === 1 && /^(?:19|20)\d\d-\d{2,3}$/.test(tail[0]!.text))) continue;
    const distance = (r: Word[]) => Math.abs(r.at(-2)!.bbox.y0 - mark.bbox.y0);
    const near = [...aligned].sort((a, b) => distance(a) - distance(b)).slice(0, 5);
    const shift = (key: keyof OcrBox) => median(near.map(r => r.at(-1)!.bbox[key] - r.at(-2)!.bbox.x0));
    const x0 = mark.bbox.x0 + shift('x0');
    const x1 = mark.bbox.x0 + shift('x1');
    const dy = median(near.map(r => r.at(-1)!.bbox.y1 - r.at(-2)!.bbox.y1));
    const box = { x0, x1, y0: mark.bbox.y0 + dy, y1: mark.bbox.y1 + dy };
    if (tail.some(w => w.bbox.x0 <= mark.bbox.x1 || w.bbox.x0 > x1 || w.confidence >= 95)) continue;
    const value = await figures(read, box, true);
    if (!value) continue;
    replace.set(tail[0]!, [{ text: value, confidence: 60, bbox: box }]);
    for (const extra of tail.slice(1)) replace.set(extra, []);
  }
}

export async function reviewTable(blocks: OcrBlockLike[] | null, read: CropReader, context = blocks): Promise<OcrBlockLike[] | null> {
  const tableRows = (source: OcrBlockLike[] | null) => (source ?? []).flatMap(b => b.paragraphs ?? []).flatMap(p => p.lines ?? [])
    .map(l => l.words ?? []).filter(r => r.length >= 3);
  const rows = tableRows(blocks);
  const allRows = context === blocks ? rows : tableRows(context);
  const codes: Code[] = [];
  const pairs: Pair[] = [];
  for (const row of rows) {
    const credit = row.at(-2)!;
    const grade = row.at(-1)!;
    if (decimal.test(credit.text) && letter.test(grade.text) && grade.bbox.x0 > credit.bbox.x1) pairs.push({ credit, grade });
    for (const word of row.slice(0, 3)) {
      const m = codePattern.exec(word.text);
      if (m) {
        codes.push({ word, prefix: m[1]!, number: m[2]! + m[3]!, row });
        break;
      }
    }
  }
  const replace: Replacement = new Map();
  let budget = 60;
  const bounded: CropReader = async (...args) => {
    const [box, scale] = args;
    if (budget <= 0 || box.x1 <= box.x0 || box.y1 <= box.y0 || (box.x1 - box.x0) * scale > 3000 || box.y1 - box.y0 > 150) return [];
    budget--;
    return read(...args);
  };
  await reviewExams(rows, bounded, replace);
  // A short stroke inside a title column can be a part number.
  // Require another part at the same position, a wide gap before
  // credits, and repeated recognition of both the word and numeral.
  for (const row of rows) {
    if (budget < 3) break;
    for (let k = 1; k < row.length - 2; k++) {
      const tail = row[k]!;
      const base = row[k - 1]!;
      const next = row[k + 1]!;
      if (tail.confidence >= REREAD_BELOW || !/^(?:IT|\|)$/.test(tail.text) || !/^\p{L}{3,}$/u.test(base.text) ||
          !/^\d{1,2}(?:\.\d+)?$/.test(next.text) || next.bbox.x0 - tail.bbox.x1 < 3 * height(tail) ||
          Math.abs(tail.bbox.x0 - base.bbox.x1) > height(base)) continue;
      const roman = tail.text === 'IT';
      if (!allRows.some(r => r.some((w, i) => w.text === base.text && Math.abs(w.bbox.x0 - base.bbox.x0) < height(base) &&
        (roman ? /^(?:I|1|\[)$/ : /^2$/).test(r[i + 1]?.text ?? '')))) continue;
      const confirmed: Token[] = [];
      const samples = roman ? [[1, 0], [1.2, 0], [1.7, 175]] as const : [[0.85, 0], [1.4, 175], [2, 175]] as const;
      for (const [scale, threshold] of samples) {
        const [w, n, extra] = await bounded(span(base, tail), scale, threshold, 8);
        if (w?.text === base.text && !extra && n?.text === (roman ? 'II' : '1') && n.confidence >= 50) confirmed.push(n);
      }
      if (confirmed.length >= 2 && confirmed.some(w => w.confidence >= 70)) replace.set(tail, [{ ...tail, text: confirmed[0]!.text }]);
    }
  }
  for (const code of codes) {
    if (budget < 5) break;
    if (code.word.confidence < REREAD_BELOW) await reviewCode(code, codes, bounded, replace);
    await reviewGrade(code.row, pairs, bounded, replace);
  }
  for (const row of rows) {
    if (budget < 6) break;
    await reviewSubject(row, rows, bounded, replace);
  }
  return replace.size ? withRereadWords(blocks, replace) : blocks;
}

const PANEL_PAD = 15;

/** Resample from the original page, never from the cleaned retry. A
 * scale below one compresses the width alone, as in the word re-read. */
export function paintTableCrop(canvas: HTMLCanvasElement, page: CanvasImageSource, offset: { x: number; y: number }, box: OcrBox, scale: number, threshold: number, margin: number, mode?: CropMode | 'panel') {
  const w = box.x1 - box.x0 + margin * 2;
  const h = box.y1 - box.y0 + margin * 2;
  const pad = mode === 'panel' ? PANEL_PAD : 12;
  canvas.width = Math.round(w * scale) + 2 * pad;
  canvas.height = Math.round(h * (mode && mode !== 'panel' ? 1 : Math.max(1, scale))) + 2 * pad;
  const ctx = pageContext(canvas);
  if (!ctx) throw new Error('no canvas 2d context');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(page, offset.x + box.x0 - margin, offset.y + box.y0 - margin, w, h, pad, pad, canvas.width - 2 * pad, canvas.height - 2 * pad);
  if (!threshold) return;
  const image = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const d = image.data;
  for (let i = 0; i < d.length; i += 4) {
    // The brightest channel suppresses coloured stamps and background tiles.
    const gray = mode ? Math.max(d[i]!, d[i + 1]!, d[i + 2]!) : 0.299 * d[i]! + 0.587 * d[i + 1]! + 0.114 * d[i + 2]!;
    const value = gray < threshold ? 0 : 255;
    d[i] = d[i + 1] = d[i + 2] = value;
  }
  ctx.putImageData(image, 0, 0);
}

export const tableHeading = (line: OcrLine) => memoHeading(line) || levelHeading(line) || panelHeading(line);
type CropLine = { text: string; bbox: OcrBox; words: { text: string; confidence: number; bbox: OcrBox }[] };

/** Keep the cropping and evidence checks identical in the browser and
 * the benchmark. Reuse one temporary canvas for these sequential reads. */
export async function reviewPageTables(lines: OcrLine[], data: Uint8ClampedArray, width: number,
  page: CanvasImageSource, canvas: HTMLCanvasElement, recognize: (psm: string) => Promise<CropLine[]>, mixed = false) {
  const strip: StripReader = async (box, scale, single) => {
    const cell = memoStrip(page, canvas, box, scale, single);
    return (await recognize(single ? '7' : '6')).map(cell);
  };
  if (mixed) await reviewPeriodCells(lines, data, width, strip);
  if (lines.some(memoHeading)) return reviewMemo(lines, data, width, strip);
  if (lines.some(levelHeading)) return reviewLevels(lines, data, width, strip);
  await reviewPanels(lines, data, width, async (box, scale, threshold) => {
    paintTableCrop(canvas, page, { x: 0, y: 0 }, box, scale, threshold, 0, 'panel');
    return (await recognize('7')).flatMap(l => l.words.map(w => ({
      text: w.text, confidence: w.confidence, x: (w.bbox.x0 - PANEL_PAD) / (canvas.width - 2 * PANEL_PAD),
    })));
  });
}
