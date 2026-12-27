// Read one transcript PDF in headless Chrome with the app's own modules — the
// browser's PDF text, and with --ocr the browser's OCR (the bundled engine in
// public/ocr, exactly as the upload runs it). The browser's OCR lines differ
// from any node OCR, so a scan is judged on THIS reading (CLAUDE-HANDOFF, the
// transcript-folder bullet).
//
// FOR A REAL RECORD THIS OUTPUT IS THE RECORD (CLAUDE.md, FERPA, DGS
// 2026-12-04): run it only on the FERPA-approved plan; write <out.json> into the
// session scratchpad, never into the repository. The PDF's bytes go to the
// local dev server's page only (localhost), nowhere else.
//
//   node .claude/skills/transcript-sweep/scripts/read-browser.mjs <file.pdf> <out.json> [--ocr] [--port 5391] [--debug-port 9491]
//
// Prints the rows; <out.json> holds them with the lines read (text and, for
// OCR, confidence) for a closer look.
import { spawn } from 'node:child_process';
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
const args = process.argv.slice(2);
const opt = (name, dflt) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : dflt; };
const [file, outFile] = args.filter((a, i) => !a.startsWith('--') && !['--port', '--debug-port'].includes(args[i - 1]));
if (!file || !outFile) { console.error('usage: read-browser.mjs <file.pdf> <out.json> [--ocr] [--port N] [--debug-port N]'); process.exit(2); }
const OCR = args.includes('--ocr');
const PORT = Number(opt('--port', 5391));
const DBG = Number(opt('--debug-port', 9491));
const CHROME = process.env.CHROME_BIN ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const profile = mkdtempSync(join(tmpdir(), 'transcript-sweep-chrome-'));
const server = spawn('npx', ['vite', '--port', String(PORT), '--strictPort'], { cwd: repo, stdio: 'ignore' });
const chrome = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${DBG}`, `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check', 'about:blank'], { stdio: 'ignore' });
try {
  let up = false;
  for (let i = 0; i < 120 && !up; i++) {
    try { await fetch(`http://localhost:${PORT}/`); await fetch(`http://localhost:${DBG}/json/version`); up = true; } catch { await wait(500); }
  }
  if (!up) throw new Error(`the dev server (port ${PORT}) or Chrome (port ${DBG}) did not start — free the ports or pass --port / --debug-port`);
  const { openSession } = await import(join(repo, 'scripts/e2e/cdp.mjs'));
  const s = await openSession(DBG, profile);
  await s.open(`http://localhost:${PORT}/`);
  const b64 = readFileSync(file).toString('base64');
  const result = await s.evalJs(`(async () => {
    const bin = atob(${JSON.stringify(b64)});
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    const copy = () => bytes.slice().buffer;
    const { pdfToLinesForImport } = await import('/src/transcript/pdf.ts');
    const { parseTranscript, totalsMismatchesOf } = await import('/src/transcript/parse.ts');
    const { parseExternalTranscript } = await import('/src/transcript/external.ts');
    const { SCANNER_LAYER_CONFIDENCE } = await import('/src/transcript/scanner-layer.ts');
    const { rowOf } = await import('/tests/helpers/row-of.ts');
    const { lines, scannedTextLayer } = await pdfToLinesForImport(copy());
    const nd = parseTranscript(lines);
    if (nd.isNotreDame) return {
      reader: 'Notre Dame (src/transcript/parse.ts)', lines,
      entryTerm: nd.entryTerm ?? null, cumulativeGpa: nd.cumulativeGpa ?? null, degreesAwarded: nd.degreesAwarded,
      rows: nd.courses.map((c) => c.courseId + ' | ' + (c.title ?? '') + ' | ' + c.credits + ' | ' + c.grade + ' | ' + c.term.season + ' ' + c.term.year + (c.level ? ' | ' + c.level : '') + (c.origin === 'transfer' ? ' | transfer' : '')),
      totalsMismatches: totalsMismatchesOf(nd), warnings: nd.warnings,
    };
    const shape = (r, how, read) => ({
      reader: 'another university (src/transcript/external.ts) · ' + how, lines: read,
      university: r.university ?? null, universityGuessed: !!r.universityGuessed,
      rows: r.courses.map((c) => rowOf(c) + (c.lowConfidence ? '  ⚠' : '')),
      printedTotals: r.printedTotals ?? [], warnings: r.warnings ?? [],
    });
    let r = scannedTextLayer
      ? parseExternalTranscript(lines, lines.map(() => SCANNER_LAYER_CONFIDENCE), { scannerLayer: true })
      : parseExternalTranscript(lines);
    const textReading = shape(r, scannedTextLayer ? "scanner's text layer" : r.hasTextLayer ? 'text layer' : 'no text layer', lines);
    if (!${OCR}) return textReading;
    const { ocrPdfToLines } = await import('/src/transcript/ocr.ts');
    const { lineGeometry } = await import('/src/transcript/ocr-lines.ts');
    const o = await ocrPdfToLines(copy(), () => {});
    r = parseExternalTranscript(o.lines.map((l) => l.text), o.lines.map((l) => l.confidence), { geometry: lineGeometry(o.lines) });
    return { ...shape(r, 'OCR, ' + o.pagesRead + ' of ' + o.pagesTotal + ' pages' + (o.turned ? ', turned ' + o.turned : ''), o.lines.map((l) => ({ text: l.text, confidence: Math.round(l.confidence) }))), textReading: { reader: textReading.reader, rows: textReading.rows } };
  })()`);
  writeFileSync(outFile, JSON.stringify(result, null, 1));
  console.log(`reader: ${result.reader}`);
  if (result.university !== undefined) console.log(`university: ${result.university ?? '—'}${result.universityGuessed ? ' (guessed)' : ''}`);
  if (result.entryTerm !== undefined) console.log(`entry term: ${JSON.stringify(result.entryTerm)} · cumulative GPA: ${result.cumulativeGpa ?? '—'}`);
  console.log(`rows: ${result.rows.length}`);
  for (const row of result.rows) console.log(`  ${row}`);
  if (result.totalsMismatches) console.log(`printed totals that disagree: ${result.totalsMismatches.length === 0 ? 'none' : JSON.stringify(result.totalsMismatches)}`);
  if (result.printedTotals) console.log(`printed totals: ${result.printedTotals.length ? JSON.stringify(result.printedTotals) : 'none read'}`);
  for (const w of result.warnings ?? []) console.log(`warning: ${w}`);
  console.log(`(lines and rows in ${outFile})`);
} finally {
  chrome.kill();
  server.kill();
  await wait(300);
  rmSync(profile, { recursive: true, force: true });
}
