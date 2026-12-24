// What the transcript imports keep out of every visitor's first download
// (2026-12-24, DGS: “make the app and the course site more lightweight”). The
// rows of the Transcripts card are drawn at once; the readers, the previews and
// the Add load when a transcript is imported. One static import, however small
// the thing it wants, would bring a whole file and all it imports back into the
// first download — with nothing on the page to show it. So this walks the static
// imports from the app's entry, as the build does.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { broughtBy, firstDownload } from './helpers/first-download.ts';

describe('the first download of the app', () => {
  const app = firstDownload('src/main.ts');
  it('is walked whole: the page’s own files are in it', () => {
    for (const f of ['src/ui/app.ts', 'src/ui/nd-row.ts', 'src/ui/external-rows.ts', 'src/engine/audit.ts']) assert.ok(app.has(f), f);
  });
  it('holds no transcript import: those files load when one is chosen', () => {
    const later = ['src/ui/nd-upload.ts', 'src/ui/external-upload.ts', 'src/ui/background-from-transcript.ts', 'src/ui/scan-strips.ts', 'src/ui/reader-problem.ts', 'src/transcript/pdf.ts', 'src/transcript/parse.ts', 'src/transcript/external.ts', 'src/transcript/ocr.ts', 'src/transcript/campus.ts', 'src/transcript/totals-check.ts'];
    assert.deepEqual(broughtBy(app, later), []);
  });
});
