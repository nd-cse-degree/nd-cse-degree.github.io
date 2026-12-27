// Read one transcript PDF with the app's own readers in node and print what
// they read: the reader that claimed it (Notre Dame or another university),
// every row, the printed totals check, and the facts the import uses.
//
// FOR A REAL RECORD THIS OUTPUT IS THE RECORD (CLAUDE.md, FERPA, DGS
// 2026-12-04): run it only on the FERPA-approved plan, send stdout to the session
// scratchpad or the terminal, never into the repository, a commit, an
// artifact or another tool.
//
//   node --experimental-strip-types .claude/skills/transcript-sweep/scripts/read-node.mts <file.pdf> [--head N] [--pages <outDir>]
//
//   --head N      also print the first N text lines (to find the student's
//                 name and degree for the file name)
//   --pages DIR   also render every page to DIR as PNG (about 150 dpi) for
//                 the page-image check
import { pdfToLinesNode, pdfScanPagesNode, pdfToPagePngsAt } from '../../../../scripts/dev/pdf-lines-node.mts';
import { parseTranscript, totalsMismatchesOf } from '../../../../src/transcript/parse.ts';
import { parseExternalTranscript } from '../../../../src/transcript/external.ts';
import { SCANNER_LAYER_CONFIDENCE } from '../../../../src/transcript/scanner-layer.ts';
import { rowOf } from '../../../../tests/helpers/row-of.ts';

const args = process.argv.slice(2);
const file = args.find((a, i) => !a.startsWith('--') && !['--head', '--pages'].includes(args[i - 1] ?? ''));
if (!file) {
  console.error('usage: read-node.mts <file.pdf> [--head N] [--pages <outDir>]');
  process.exit(2);
}
const opt = (name: string): string | undefined => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};

const lines = await pdfToLinesNode(file);
const scan = await pdfScanPagesNode(file);
const head = Number(opt('--head') ?? 0);
if (head > 0) {
  console.log(`--- first ${head} lines`);
  for (const l of lines.slice(0, head)) console.log(l);
}
const out: string[] = [];
const nd = parseTranscript(lines);
if (nd.isNotreDame) {
  out.push('reader: Notre Dame (src/transcript/parse.ts)');
  out.push(`entry term: ${nd.entryTerm ? JSON.stringify(nd.entryTerm) : '—'} · cumulative GPA: ${nd.cumulativeGpa ?? '—'} · by level: ${JSON.stringify(nd.cumulativeGpaByLevel ?? {})}`);
  out.push(`degrees awarded: ${JSON.stringify(nd.degreesAwarded)}`);
  out.push(`rows: ${nd.courses.length}`);
  for (const c of nd.courses)
    out.push(`  ${c.courseId} | ${c.title ?? ''} | ${c.credits} | ${c.grade} | ${c.term.season} ${c.term.year}${c.level ? ' | ' + c.level : ''}${c.origin === 'transfer' ? ' | transfer' + (c.institution ? ' ' + c.institution : '') : ''}${c.nonDegree ? ' | non-degree' : ''}`);
  const mism = totalsMismatchesOf(nd);
  out.push(`printed totals that disagree with the rows: ${mism.length === 0 ? 'none' : JSON.stringify(mism)}`);
  out.push(`warnings: ${nd.warnings.length === 0 ? 'none' : ''}`);
  for (const w of nd.warnings) out.push(`  ${w}`);
} else {
  const scannerLayer = scan.everyPageScanned && lines.some((l) => l.trim() !== '');
  const r = scannerLayer ? parseExternalTranscript(lines, lines.map(() => SCANNER_LAYER_CONFIDENCE), { scannerLayer: true }) : parseExternalTranscript(lines);
  out.push(`reader: another university (src/transcript/external.ts) · ${!r.hasTextLayer ? 'NO TEXT LAYER — a scan: read it with read-browser.mjs --ocr' : scannerLayer ? "a scanner's invisible text layer (rows flagged; OCR offered — also run read-browser.mjs --ocr)" : 'text layer'}`);
  out.push(`university: ${r.university ?? '—'}${r.universityGuessed ? ' (guessed)' : ''} · degree conferred: ${r.degreeConferred ? 'yes' : '—'} · bachelor's conferred: ${r.bachelorsConferredOn ?? (r.bachelorsConferred ? 'yes' : '—')} · quarters: ${r.quarterSystem ? 'yes' : 'no'}`);
  out.push(`rows: ${r.courses.length}${r.transferRowsSkipped ? ` · transfer rows skipped: ${r.transferRowsSkipped}` : ''}${r.copyRowsDropped ? ` · second-copy rows dropped: ${r.copyRowsDropped}` : ''}`);
  for (const c of r.courses) out.push(`  ${rowOf(c)}${c.lowConfidence ? '  ⚠' : ''}`);
  out.push(`printed totals: ${r.printedTotals?.length ? JSON.stringify(r.printedTotals) : 'none read'}`);
  const warnings = (r as { warnings?: string[] }).warnings ?? [];
  out.push(`warnings: ${warnings.length === 0 ? 'none' : ''}`);
  for (const w of warnings) out.push(`  ${w}`);
}
console.log(out.join('\n'));

const pages = opt('--pages');
if (pages) {
  const done = await pdfToPagePngsAt(file, () => 150, pages);
  console.log(`--- ${done.length} page image(s) in ${pages}`);
}
