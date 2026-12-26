// The software has one name: “CSE Graduate Degree Simulation” (DGS 2026-12-26, in
// Korean: change the software's name, the license and the rest to the new name) —
// the page's heading with “CSE” before it (src/ui/brand.ts). Before that it was “ND CSE Degree
// Requirement Progress Checking” and, from 2026-10-09, “… Progress Simulation”.
// Red-team RT-249 found the first of them left in LICENSE.md's field-of-use bullet,
// split across a line break so a one-line search missed it (DGS 2026-12-11,
// question Q20). So this test reads every text file of the repository with its
// line breaks. Only the records of what happened may still say an old name; the
// old address says the last one in its URL, with hyphens, and always will.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { SOFTWARE_NAME, TOOL_NAME } from '../src/ui/brand.ts';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
/** Folders that are not the repository's own text: installed packages, builds,
 * browser runs, the self-hosted OCR engine, Claude's worktrees and git. */
const SKIP_DIRS = new Set(['node_modules', 'dist', '.git', '.e2e-out', '.claude', 'ocr', 'coverage']);
const TEXT = /\.(md|ts|mts|mjs|js|json|html|css|csv|gs|yml|yaml|txt|svg)$|^LICENSE/i;
/** The records of what happened, and this file, which names what it looks for. */
const HISTORY = new Set(['docs/DECISIONS.md', 'docs/STATE.md', 'docs/WORDING-REVIEW.md', 'docs/RED-TEAM-REVIEW-2026-12-10.md', 'tests/one-name.test.ts']);

function textFiles(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) {
      if (!SKIP_DIRS.has(name)) textFiles(path, out);
    } else if (TEXT.test(name)) out.push(path);
  }
  return out;
}

/** The files that say it, the records aside. */
function saying(name: RegExp): string[] {
  return textFiles(ROOT)
    .map((f) => relative(ROOT, f).split('\\').join('/'))
    .filter((rel) => !HISTORY.has(rel) && name.test(readFileSync(join(ROOT, rel), 'utf8')));
}

describe('one name for the software (RT-249)', () => {
  /** A file on one line, so a name split over two is still found. */
  const read = (rel: string): string => readFileSync(join(ROOT, rel), 'utf8').replace(/\s+/g, ' ');

  it('it is the page’s heading, with “CSE” before it', () => {
    assert.equal(SOFTWARE_NAME, 'CSE Graduate Degree Simulation');
    assert.equal(SOFTWARE_NAME, `CSE ${TOOL_NAME}`);
  });
  it('no file but the records says an old name, even across a line break', () => {
    assert.ok(textFiles(ROOT).some((f) => relative(ROOT, f) === 'LICENSE.md'), 'LICENSE.md is read');
    assert.deepEqual(saying(/Requirement\s+Progress\s+Simulation|Progress\s+Checking/i), []);
  });
  it('the license, the README, the package and the page at the old address say the new one', () => {
    const licence = read('LICENSE.md');
    for (const place of [`**${SOFTWARE_NAME}** is freely available`, `plans to use ${SOFTWARE_NAME} - Name of the person`, `begin using the ${SOFTWARE_NAME} software.`]) assert.ok(licence.includes(place), `LICENSE.md: ${place}`);
    assert.ok(read('README.md').startsWith(`# ${SOFTWARE_NAME} `) && read('README.md').includes(`**${SOFTWARE_NAME}** is freely available`), 'README.md');
    assert.ok(read('package.json').includes(`"description": "${SOFTWARE_NAME} — `), 'package.json');
    for (const page of ['index.html', 'courses.html', '404.html']) assert.ok(read(`old-address/${page}`).includes(`<title>This page has moved — ${SOFTWARE_NAME}</title>`), `old-address/${page}`);
    assert.ok(read('old-address/README.md').includes(`**${SOFTWARE_NAME}** is now at:`), 'old-address/README.md');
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
      ['title', SOFTWARE_NAME],
      ['h1', SOFTWARE_NAME],
    ]);
  });
});
