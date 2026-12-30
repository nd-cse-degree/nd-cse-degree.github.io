// A PDF from a request email, read as the app reads it at an import: the same readers
// (src/transcript/), the same order. They load with the first PDF, so opening the page
// stays quick. Everything happens in this browser.
import type { Rules } from '../data/types.ts';
import { isPasswordProtected } from '../ui/pdf-support.ts';
import { type Transcript, ndTranscript, otherTranscript } from './compare.ts';

export type PdfReading =
  | { state: 'read'; transcript: Transcript }
  /** No course could be read: a scan or a photo (`picture`), which can still be read on request, or no transcript at all. */
  | { state: 'no-courses'; picture: boolean }
  /** It needs a password to open. */
  | { state: 'locked' }
  | { state: 'failed' };

/** `onPicture`: read the pages as pictures instead (the app's own text recognition; it
 * loads about 4 MB from this site once), and say how far it is. */
export async function readTranscriptPdf(file: string, bytes: Uint8Array, rules: Pick<Rules, 'universities'>, onPicture?: (said: string) => void): Promise<PdfReading> {
  // pdf.js empties the buffer it is given.
  const copy = (): ArrayBuffer => bytes.slice().buffer as ArrayBuffer;
  try {
    const [{ pdfToLinesForImport }, { parseTranscript }, { parseExternalTranscript }, { SCANNER_LAYER_CONFIDENCE }] = await Promise.all([
      import('../transcript/pdf.ts'),
      import('../transcript/parse.ts'),
      import('../transcript/external.ts'),
      import('../transcript/scanner-layer.ts'),
    ]);
    if (onPicture) {
      const { ocrPdfToLines, lineGeometry } = await import('../transcript/ocr.ts');
      const { lines } = await ocrPdfToLines(copy(), (p) => onPicture(`${p.label} ${p.percent}%`));
      const words = lines.map((l) => l.text);
      const nd = parseTranscript(words);
      const transcript: Transcript = nd.isNotreDame
        ? { ...ndTranscript(file, nd), approximate: true }
        : otherTranscript(file, parseExternalTranscript(words, lines.map((l) => l.confidence), { geometry: lineGeometry(lines) }), rules, true);
      return transcript.rows.length > 0 ? { state: 'read', transcript } : { state: 'no-courses', picture: true };
    }
    const { lines, scannedTextLayer } = await pdfToLinesForImport(copy());
    const nd = parseTranscript(lines);
    if (nd.isNotreDame) return nd.courses.length > 0 ? { state: 'read', transcript: ndTranscript(file, nd) } : { state: 'no-courses', picture: scannedTextLayer };
    // A scan whose scanner wrote its own reading under the picture: no surer than ours.
    const parsed = scannedTextLayer ? parseExternalTranscript(lines, lines.map(() => SCANNER_LAYER_CONFIDENCE), { scannerLayer: true }) : parseExternalTranscript(lines);
    return parsed.courses.length > 0 ? { state: 'read', transcript: otherTranscript(file, parsed, rules, scannedTextLayer) } : { state: 'no-courses', picture: scannedTextLayer || !parsed.hasTextLayer };
  } catch (err) {
    return { state: isPasswordProtected(err) ? 'locked' : 'failed' };
  }
}
