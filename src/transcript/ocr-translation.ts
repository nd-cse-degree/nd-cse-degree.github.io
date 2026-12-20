// A mixed PDF can contain scanned originals and a translated table whose
// embedded text disagrees with the visible page. Preserve the layer's term
// headings and IDs. Consult the rendered pages only on the OCR path.
import type { OcrLine } from './ocr-lines.ts';
import type { StripReader } from './ocr-memo.ts';

const divider = /\btranslation\s+(?:in|to|into)\s+english\b/i;
const rowPattern = /^(?:(\d{1,2})\s{2,})?(\d{1,3})\s{2,}([A-Z]{2,5}\d{3,6})\s{2,}(.+?)\s+([A-Z]{2,4})\s{2,}([A-Z]{2,4})$/;
const keyPattern = /^([A-Z]{2,4})\s*[-–]\s*\p{L}/u;
const termPattern = /(?:t\s*erm|per[ií]odo)\s*:?\s*((?:19|20)\d\d\s*\/\s*[1-4])\b/i;
const keys = (lines: string[]) => new Set(lines.map(l => keyPattern.exec(l)?.[1]).filter(Boolean));

export function needsTranslationReview(lines: string[]): boolean {
  const at = lines.findIndex(l => divider.test(l));
  if (at < 1 || !lines.slice(0, at).some(l => /\boriginal\b/i.test(l))) return false;
  const translated = lines.slice(at);
  const grades = keys(translated);
  const rows = translated.map(l => rowPattern.exec(l)).filter(r => r !== null);
  return grades.size >= 2 && rows.length >= 3 && rows.some(r => !grades.has(r[5]));
}

/** The original's boxed period can be missing entirely from OCR,
 * especially under a seal. Read the year and period together between
 * the two short rules. Do this only on the mixed-document path. */
export async function reviewPeriodCells(lines: OcrLine[], data: Uint8ClampedArray, width: number, read: StripReader) {
  if (!lines.some(l => /\bdisciplina\b/i.test(l.text))) return;
  const rules: { start: number; end: number }[] = [];
  const height = data.length / (width * 4);
  for (let y = 0; y < height - 1; y++) {
    let dark = 0;
    for (let x = Math.round(width * 0.075); x < width * 0.18; x++) {
      const i = 4 * (y * width + x);
      if (data[i]! < 195 || data[i + 4 * width]! < 195) dark++;
    }
    if (dark < width * 0.081) continue;
    const rule = rules.at(-1);
    if (rule && y - rule.end <= 4) rule.end = y;
    else rules.push({ start: y, end: y });
  }
  const pairs = rules.slice(1).map(({ start }, i) => ({ top: rules[i]!.end, bottom: start }))
    .filter(({ top, bottom }) => bottom - top > width * 0.017 && bottom - top < width * 0.026);
  if (pairs.length > 12) return;
  for (const { top, bottom } of pairs) {
    const box = { x0: Math.round(width * 0.117), x1: Math.round(width * 0.194), y0: top + 2, y1: bottom - 1 };
    const at = lines.findIndex(l => l.box && l.box.y0 >= bottom && l.box.y0 <= bottom + width * 0.09 &&
      /\b[A-Z]{2,5}[0-9O]{3,6}\b/.test(l.text));
    if (at < 0) continue;
    const values: string[] = [];
    for (const scale of [1.3, 1.8, 1.5]) {
      const cell = await read(box, scale, true);
      const value = /\b(?:19|20)\d\d\/[1-4]\b/.exec(cell[0]?.text ?? '');
      if (value && cell.length === 1) values.push(value[0]);
    }
    const exact = values.length >= 2 && new Set(values).size === 1;
    const term = exact ? values[0] : undefined;
    // A missed or conflicting period ends the previous one.
    lines.splice(at, 0, { text: term ? 'Term: ' + term : 'Term: ?', box, confidence: 55 });
  }
}

function withTerms(lines: OcrLine[], original = false) {
  let term: string | undefined;
  return lines.map((line, i) => {
    // The original can continue onto the next page without a heading.
    // Require the same neighbouring IDs in the translated period below.
    if (!original && line.page !== lines[i - 1]?.page) term = undefined;
    const heading = termPattern.exec(line.text);
    if (heading) term = heading[1]!.replace(/\s/g, '');
    else if (line.text === 'Term: ?' || /\b(?:t\s*[eo]rm|te?m|p[eo]r[ií][eo]do)\b\s*:?\s*\d/i.test(line.text)) term = undefined;
    return { line, i, term };
  });
}

const compact = (s: string) => s.replace(/\s/g, '').replace(/[l|]/g, 'I');

/** An ID must be unique on each side. OCR's O in the number can locate
 * a row with the same full title, but never change a printed code. */
export function reviewedTranslation(layer: string[], scan: OcrLine[]): OcrLine[] {
  const split = scan.findIndex(l => divider.test(l.text));
  if (split < 1 || !needsTranslationReview(layer)) return scan;
  const at = layer.findIndex(l => divider.test(l));
  const result: OcrLine[] = layer.map(text => ({ text, confidence: 60 }));
  const translated = withTerms(scan.slice(split));
  const original = withTerms(scan.slice(0, split), true);
  const rows = withTerms(result.slice(at));
  const grades = keys(layer.slice(at));
  const statuses = new Set(layer.slice(at).flatMap(l => {
    const names = [...l.matchAll(/\b([A-Z]{2,4})\s+\([A-Z ]+\)/g)].map(m => m[1]);
    return names.length >= 3 ? names : [];
  }));
  const totals = layer.slice(at).flatMap(l => {
    const m = /\btotal credits\s*:?\s*(\d+)\b/i.exec(l);
    return m ? [Number(m[1])] : [];
  });
  const credits: { i: number; value: string }[] = [];
  let sum = 0;
  for (const { line, i, term } of rows) {
    const m = rowPattern.exec(line.text);
    if (!m) {
      const value = /^(\d{1,2})\s{2,}\d+\s{2,}[A-Z]{2,5}\d{3,6}\b/.exec(line.text);
      if (value) sum += Number(value[1]);
      // The final status is not a grade. On a row without a mark,
      // both readings must have just this one declared status cell.
      const cells = line.text.split(/\s{2,}/);
      if (value && cells.length === 5 && statuses.has(cells[4]) && !grades.has(cells[4])) {
        const candidates = translated.filter(r => r.line.text.split(/\s{2,}/).includes(cells[2]!));
        const page = candidates[0]?.line;
        if (page && candidates.length === 1 && compact(page.text) === compact(line.text)) {
          result[at + i] = { ...page, text: cells.slice(0, -1).join('   '), confidence: 60 };
        }
      }
      continue;
    }
    const [, cr, hours, code, title, mark, status] = m;
    sum += Number(cr ?? 0);
    if (!term || rows.filter(r => r.line.text.split(/\s{2,}/).includes(code!)).length !== 1) continue;
    const pattern = new RegExp('\\b' + code!.replace(/0/g, '[0O]') + '\\b');
    const matches = translated.filter(r => pattern.test(r.line.text));
    if (matches.length !== 1) continue;
    const found = matches[0]!;
    if (found.term && found.term !== term) continue;
    const [before, after] = found.line.text.split(pattern);
    const numbers = /(\d{1,2})\s+(\d{1,3})\s*$/.exec(before!);
    if (!numbers || numbers[2] !== hours || (cr && numbers[1] !== cr)) continue;
    result[at + i] = { ...found.line, text: line.text, confidence: 60 };
    const dest = result[at + i]!;
    const words = after!.trim().split(/\s{2,}/);
    const printed = words[0]!.replace(/\s+/g, ' ');
    if (compact(printed) === compact(title!)) {
      const clean = printed.replace(/(^|\s)([|Il]{1,3})(?=\s|$)/g, (_, gap: string, part: string) => gap + 'I'.repeat(part.length)).replace(/\.([A-Z])/g, '. $1');
      dest.text = dest.text.replace(title!, clean);
    } else if (compact(printed).startsWith(compact(title!))) {
      // A grade or stray rule can be part of the last text run.
      const prefix = printed.split(' ').filter((_, k, a) => compact(a.slice(0, k + 1).join(' ')).length <= compact(title!).length).join(' ');
      if (compact(prefix) === compact(title!)) dest.text = dest.text.replace(title!, prefix);
    } else continue;

    const sources = original.filter(r => pattern.test(r.line.text));
    if (sources.length !== 1) continue;
    const source = sources[0]!;
    if (source.term !== term || !source.line.text.split(/\s+/).includes(code!)) continue;
    const periodStart = original.slice(0, source.i).reverse().find(r => termPattern.test(r.line.text));
    if (periodStart && periodStart.line.page !== source.line.page) {
      const prior = original.slice(periodStart.i, source.i).flatMap(r => r.line.text.match(/\b[A-Z]{2,5}\d{3,6}\b/g) ?? []);
      const peers = rows.slice(0, i).filter(r => r.term === term).flatMap(r => rowPattern.exec(r.line.text)?.[3] ?? []);
      if (!prior.length || prior.at(-1) !== peers.at(-1)) continue;
    }
    const src = source.line.text.split(code!);
    const oldNumbers = /(\d{1,2})\s+(\d{1,3})\s*$/.exec(src[0]!);
    if (!oldNumbers || oldNumbers[1] !== numbers[1] || oldNumbers[2] !== hours) continue;
    const ending = (text: string) => /(?:^|\s)([A-Z]{2,4})\s+([A-Z]{2,4})\s*[|]?\s*$/.exec(text);
    const one = ending(src[1]!);
    const two = ending(after!);
    if (!one || !two || one[2] !== status || two[2] !== status || one[1] !== two[1] || !grades.has(one[1])) continue;
    // The translation's own visible grade must agree independently.
    if (!grades.has(mark)) dest.text = dest.text.replace(/\s+[A-Z]{2,4}\s+[A-Z]{2,4}$/, '   ' + two[1] + '   ' + status);
    if (!cr && mark === two[1]) credits.push({ i: at + i, value: numbers[1]! });
  }
  if (totals.length === 1 && totals[0] === sum + credits.reduce((s, c) => s + Number(c.value), 0)) {
    for (const c of credits) result[c.i]!.text = c.value + '   ' + result[c.i]!.text;
  }
  return result;
}
