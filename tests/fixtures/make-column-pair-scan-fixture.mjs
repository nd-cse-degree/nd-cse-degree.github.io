// Generates tests/fixtures/column-pair-scan-transcript.pdf (transcript sweep
// 2026-12-23: a scanned mark sheet that read badly): an
// IMAGE-ONLY page, 150 dpi, in that layout — two equal tables
// side by side, "SEM   COURSE CODE   COURSE NAME   CREDITS   GRADE   YEAR OF
// PASSING", ruled between their columns and not under their rows, in small
// print on tinted paper under a pale watermark and a coloured stamp, the page
// a little turned. Read as a page, the engine strings a row across both tables
// and takes the rules for letters; read cell by cell
// (src/transcript/ocr-columns.ts) its rows come back. The e2e reads it through
// the app's OCR (scripts/e2e/drive-transcript.mjs). Every word and figure is
// invented (CLAUDE.md: nothing from a transcript on GitHub).
//
// Drawn with @napi-rs/canvas, which pdfjs-dist installs as an optional
// dependency (dev only — the committed PDF needs nothing):
//   node tests/fixtures/make-column-pair-scan-fixture.mjs
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';
import { createCanvas } from '@napi-rs/canvas';

const here = dirname(fileURLToPath(import.meta.url));

// A4 portrait (595 × 842 pt) at 150 dpi.
const W = 1240;
const H = 1754;
const canvas = createCanvas(W, H);
const ctx = canvas.getContext('2d');
ctx.fillStyle = '#e4ecd8';
ctx.fillRect(0, 0, W, H);
ctx.textBaseline = 'alphabetic';
const FONT = 'Arial, Helvetica, sans-serif';
const text = (s, x, y, size = 17, align = 'left', weight = '') => {
  ctx.font = `${weight} ${size}px ${FONT}`;
  ctx.textAlign = align;
  ctx.fillText(s, x, y);
};

// A scan is never quite square: the whole page a sixth of a degree turned.
ctx.translate(12, 4);
ctx.rotate(0.003);

// The paper's watermark, pale, under the tables: one word again and
// again.
ctx.save();
ctx.beginPath();
ctx.rect(0, 290, W, H);
ctx.clip();
ctx.fillStyle = '#d3dfc4';
ctx.rotate(-0.5);
for (let y = -200; y < H + 700; y += 90) for (let x = -900; x < W; x += 420) text('LANTERNS   ·   LANTERNS   ·   LANTERNS', x + (y % 180), y, 22);
ctx.restore();

ctx.fillStyle = '#161616';
text('EXAMPLE UNIVERSITY OF LANTERNS', W / 2, 110, 28, 'center', 'bold');
text('STATEMENT OF COURSES AND GRADES', W / 2, 160, 24, 'center');
text('Name :  SAMPLE STUDENT', 70, 230, 20);
text('Roll No. :  000000', 820, 230, 20);
text('Programme :  LANTERN STUDIES', 70, 265, 20);
text('Hall :  NORTH PIER', 640, 265, 20);

const COLUMNS = [44, 86, 250, 62, 50, 62];
const HEADER = [['SEM'], ['COURSE', 'CODE'], ['COURSE NAME'], ['CREDITS'], ['GRADE'], ['YEAR OF', 'PASSING']];
const LEFT = [
  ['1', 'LN6708', 'PLAIN SPEECH I', '4', 'A', 'N30'],
  ['1', 'LN6786', 'LANTERN THEORY', '3', 'B+', 'N30'],
  ['1', 'LN6789', 'HARBOUR METHODS', '4', 'A+', 'N30'],
  ['1', 'LN6765', 'TIDAL STUDIES', '3', 'B', 'N30'],
  ['2', 'LN6806', 'PLAIN SPEECH II', '4', 'A', 'A31'],
  ['2', 'LN6860', 'ROPE AND KNOT DESIGN', '3', 'A+', 'A31'],
  ['2', 'LN6868', 'BEACON WORKSHOP', '2', 'A', 'A31'],
  ['2', 'LN6895', 'STAR CHARTS', '3', 'B+', 'A31'],
  ['3', 'LN6903', 'WEATHER ROUTING', '4', 'B', 'N31'],
  ['3', 'LN6983', 'PRINCIPLES OF SIGNAL', '3', 'A', 'N31'],
  ['3', 'LN6959', 'SHIP STABILITY', '3', 'A+', 'N31'],
];
const RIGHT = [
  ['4', 'LN5608', 'COASTAL MAPPING', '4', 'A', 'A32'],
  ['4', 'LN5668', 'NIGHT WATCH DRILL', '2', 'B+', 'A32'],
  ['4', 'LN5686', 'ANCHOR MECHANICS', '3', 'A', 'A32'],
  ['5', 'LN5802', 'FOG AND VISIBILITY', '3', 'B', 'N32'],
  ['5', 'LN5839', 'LIGHT VESSELS', '4', 'A+', 'N32'],
  ['5', 'LN5895', 'HARBOUR LAW', '3', 'A', 'N32'],
  ['6', 'LN5963', 'LIGHTHOUSE OPTICS', '3', 'B+', 'A33'],
  ['6', 'LN5958', 'LANTERN PROJECT', '6', 'A+', 'A33'],
];
/** What a second line of the title says under its row. */
const UNDER = { LN6983: 'FLAGS AND LAMPS' };

const TOP = 300;
const FOOT = 1010;
ctx.strokeStyle = '#1d1d1d';
ctx.lineWidth = 2;
let left = 50;
for (const rows of [LEFT, RIGHT]) {
  const edges = COLUMNS.reduce((all, w) => [...all, all[all.length - 1] + w], [left]);
  for (const x of edges) {
    ctx.beginPath();
    ctx.moveTo(x, TOP);
    ctx.lineTo(x, FOOT);
    ctx.stroke();
  }
  // The one line across, under the header.
  ctx.beginPath();
  ctx.moveTo(edges[0], TOP + 52);
  ctx.lineTo(edges[edges.length - 1], TOP + 52);
  ctx.stroke();
  HEADER.forEach((lines, c) => lines.forEach((line, k) => text(line, (edges[c] + edges[c + 1]) / 2, TOP + (lines.length === 1 ? 32 : 24 + 16 * k), 12, 'center', 'bold')));
  let y = TOP + 92;
  for (const row of rows) {
    row.forEach((cell, c) => (c === 2 ? text(cell, edges[c] + 8, y) : text(cell, (edges[c] + edges[c + 1]) / 2, y, 17, 'center')));
    if (UNDER[row[1]]) text(UNDER[row[1]], edges[2] + 8, (y += 24));
    y += 38;
  }
  left = edges[edges.length - 1] + 14;
}

text('Credits taken : 64        Credits passed : 64', 70, FOOT + 60, 20);
text('Remarks: this record is invented for the self-check’s tests; it names no real person or school.', 70, FOOT + 110, 17);
text('Keeper of the Records', 860, FOOT + 260, 20);
// The office's stamp, in violet, over the foot of the right table.
ctx.strokeStyle = 'rgba(120, 70, 190, 0.75)';
ctx.fillStyle = 'rgba(120, 70, 190, 0.75)';
ctx.lineWidth = 4;
ctx.beginPath();
ctx.arc(930, 905, 78, 0, 2 * Math.PI);
ctx.stroke();
text('EXAMPLE', 930, 900, 24, 'center', 'bold');
text('OFFICE', 930, 928, 24, 'center', 'bold');

const rgba = ctx.getImageData(0, 0, W, H).data;
const rgb = Buffer.alloc(W * H * 3);
for (let i = 0, k = 0; i < rgba.length; i += 4) for (let c = 0; c < 3; c++) rgb[k++] = rgba[i + c];
const image = deflateSync(rgb, { level: 9 });
// One page, the image over all of it, and no text: a scan.
const content = 'q 595 0 0 842 0 0 cm /Im1 Do Q';
const parts = [];
const offsets = [0];
let length = 0;
const push = (chunk) => {
  const b = typeof chunk === 'string' ? Buffer.from(chunk, 'latin1') : chunk;
  parts.push(b);
  length += b.length;
};
push('%PDF-1.4\n');
const objects = [
  '<< /Type /Catalog /Pages 2 0 R >>',
  '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
  '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /XObject << /Im1 5 0 R >> >> /Contents 4 0 R >>',
  [`<< /Length ${content.length} >>\nstream\n`, Buffer.from(content, 'latin1'), '\nendstream'],
  [`<< /Type /XObject /Subtype /Image /Width ${W} /Height ${H} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /FlateDecode /Length ${image.length} >>\nstream\n`, image, '\nendstream'],
];
objects.forEach((body, i) => {
  offsets.push(length);
  push(`${i + 1} 0 obj\n`);
  for (const piece of Array.isArray(body) ? body : [body]) push(piece);
  push('\nendobj\n');
});
const xref = length;
push(`xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`);
for (let i = 1; i <= objects.length; i++) push(`${String(offsets[i]).padStart(10, '0')} 00000 n \n`);
push(`trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
writeFileSync(join(here, 'column-pair-scan-transcript.pdf'), Buffer.concat(parts));
console.log('wrote tests/fixtures/column-pair-scan-transcript.pdf');
