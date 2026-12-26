// The software has one name: "ND CSE Degree Requirement Progress Simulation"
// (DGS 2026-10-09: "Change the 'Degree Requirement Progress Checking' to
// 'Degree Requirement Progress Simulation' on GitHub"). Red-team RT-249 found
// the old name left in LICENSE.md's field-of-use bullet, split across a line
// break so a one-line search missed it; the DGS had it changed on 2026-12-11
// (question Q20, the suggested answer). This test reads every text file of the
// repository with its whitespace normalised. Only docs/DECISIONS.md, the
// history, may still say the old name.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { TOOL_NAME } from '../src/ui/brand.ts';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
/** Folders that are not the repository's own text: installed packages, builds,
 * browser runs, the self-hosted OCR engine, Claude's worktrees and git. */
const SKIP_DIRS = new Set(['node_modules', 'dist', '.git', '.e2e-out', '.claude', 'ocr', 'coverage']);
const TEXT = /\.(md|ts|mts|mjs|js|json|html|css|csv|gs|yml|yaml|txt|svg)$|^LICENSE/i;
/** The history, and this file, which names what it looks for. */
const HISTORY = new Set(['docs/DECISIONS.md', 'tests/one-name.test.ts']);

function textFiles(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) {
      if (!SKIP_DIRS.has(name)) textFiles(path, out);
    } else if (TEXT.test(name)) out.push(path);
  }
  return out;
}

describe('one name for the software (RT-249)', () => {
  it('no file but the decisions log says “Progress Checking”, even across a line break', () => {
    const files = textFiles(ROOT);
    assert.ok(files.some((f) => relative(ROOT, f) === 'LICENSE.md'), 'LICENSE.md is read');
    const offenders = files
      .map((f) => relative(ROOT, f).split('\\').join('/'))
      .filter((rel) => !HISTORY.has(rel))
      .filter((rel) => /Progress\s+Checking/i.test(readFileSync(join(ROOT, rel), 'utf8')));
    assert.deepEqual(offenders, []);
  });
  it('the licence names the software as the README does', () => {
    const licence = readFileSync(join(ROOT, 'LICENSE.md'), 'utf8').replace(/\s+/g, ' ');
    assert.match(licence, /plans to use ND CSE Degree Requirement Progress Simulation - Name of the person/);
  });
});

// DGS 2026-12-26, asked whether the browser tab and the department's main page
// should follow the page's new title, “Graduate Degree Simulation”: both. The
// tab says “CSE” before it, as the course pages' tabs say “CSE Graduate Course
// Rules” over the heading “Graduate Course Rules”.
describe('one title for the self-check', () => {
  it('the browser tab and the page without JavaScript say the heading after “CSE”', () => {
    const page = readFileSync(join(ROOT, 'index.html'), 'utf8');
    assert.deepEqual([...page.matchAll(/<(title|h1)>([^<]*)</g)].map((m) => [m[1], m[2]]), [
      ['title', `CSE ${TOOL_NAME}`],
      ['h1', `CSE ${TOOL_NAME}`],
    ]);
  });
});
