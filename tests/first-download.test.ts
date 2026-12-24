// What the transcript imports keep out of every visitor's first download
// (2026-12-24, DGS: “make the app and the course site more lightweight”). The
// rows of the Transcripts card are drawn at once; the readers, the previews and
// the Add load when a transcript is imported. One static import, however small
// the thing it wants, would bring a whole file and all it imports back into the
// first download — with nothing on the page to show it. So this walks the static
// imports from the app's entry, as the build does.
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { describe, it } from 'node:test';

const ROOT = join(import.meta.dirname, '..');

/** The files `file` imports statically — not a type-only import, which the
 * build drops, nor an `import()`, which loads later. */
function staticImports(file: string): string[] {
  const src = readFileSync(file, 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '');
  const out: string[] = [];
  for (const m of src.matchAll(/^(?:import|export)\s+(type\s+)?(?:([^'";]*?)\s*from\s*)?'(\.[^']+)'/gm)) {
    const names = m[2]?.match(/^\{([\s\S]*)\}$/)?.[1]?.split(',').map((n) => n.trim()).filter(Boolean);
    if (m[1] || (names !== undefined && names.length > 0 && names.every((n) => n.startsWith('type ')))) continue;
    const to = join(dirname(file), m[3]!);
    if (to.endsWith('.ts') && existsSync(to)) out.push(to);
  }
  return out;
}

/** Every source file the first download of `entry` holds, with the file that brought it. */
function firstDownload(entry: string): Map<string, string> {
  const from = new Map<string, string>([[entry, '']]);
  const queue = [join(ROOT, entry)];
  for (let f = queue.pop(); f !== undefined; f = queue.pop()) {
    for (const to of staticImports(f)) {
      const name = relative(ROOT, to);
      if (from.has(name)) continue;
      from.set(name, relative(ROOT, f));
      queue.push(to);
    }
  }
  return from;
}

describe('the first download of the app', () => {
  const app = firstDownload('src/main.ts');
  it('is walked whole: the page’s own files are in it', () => {
    for (const f of ['src/ui/app.ts', 'src/ui/nd-row.ts', 'src/ui/external-rows.ts', 'src/engine/audit.ts']) assert.ok(app.has(f), f);
  });
  it('holds no transcript import: those files load when one is chosen', () => {
    const later = ['src/ui/nd-upload.ts', 'src/ui/external-upload.ts', 'src/ui/scan-strips.ts', 'src/ui/reader-problem.ts', 'src/transcript/pdf.ts', 'src/transcript/parse.ts', 'src/transcript/external.ts', 'src/transcript/ocr.ts', 'src/transcript/campus.ts', 'src/transcript/totals-check.ts'];
    for (const f of later) assert.ok(existsSync(join(ROOT, f)), `${f} is gone: name the file that replaced it here`);
    assert.deepEqual(later.filter((f) => app.has(f)).map((f) => `${f}, imported by ${app.get(f)}`), []);
  });
});
