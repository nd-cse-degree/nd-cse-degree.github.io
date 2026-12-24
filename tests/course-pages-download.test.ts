// What the course rules' pages download (efficiency round, 2026-12-24). A file that one
// of their scripts imports is downloaded by every visitor of that page, whole; what only
// the self-check uses must therefore stay out of their reach. An `import()` is not
// followed: it runs at a click.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { LISTS, LIST_ORDER } from '../src/ui/course-lists.ts';

/** The source files a script reaches by static imports, from the repository's root.
 * `import type` brings nothing to the page. */
function reachedFrom(script: string): Set<string> {
  const root = new URL('../', import.meta.url);
  const seen = new Set<string>();
  const visit = (file: string): void => {
    if (seen.has(file) || !file.endsWith('.ts')) return;
    seen.add(file);
    const code = readFileSync(new URL(file, root), 'utf8');
    for (const m of code.matchAll(/^(?:import|export)\s+(?!type\b)(?:[^'";]*?\sfrom\s+)?'(\.[^']+)';/gm)) visit(new URL(m[1]!, new URL(file, root)).pathname.slice(root.pathname.length));
  };
  visit(script);
  return seen;
}

/** The script a page starts, as its HTML names it. */
const scriptOf = (page: string): string => /<script type="module" src="\.\/(src\/[^"]+)"/.exec(readFileSync(new URL(`../${page}`, import.meta.url), 'utf8'))![1]!;

describe('a course page downloads nothing that only the self-check uses', () => {
  for (const list of LIST_ORDER) {
    it(LISTS[list].name, () => {
      const reached = [...reachedFrom(scriptOf(LISTS[list].file))];
      assert.ok(reached.includes('src/ui/course-frame.ts') && reached.includes('src/data/parse.ts'), 'the walk follows the imports');
      const selfCheckOnly = reached.filter((f) => /^src\/(?:engine\/(?:allocate|audit|requirements\/)|transcript\/|ui\/(?:app|page-frame|report)\.ts)/.test(f));
      assert.deepEqual(selfCheckOnly, [], 'import what is needed from a smaller file (src/ui/page-band.ts, src/data/names.ts), or move it into one');
    });
  }
});

it('each course page downloads the code of its own list, not of the others (src/ui/course-rules.ts)', () => {
  const [first, reviewed] = ['courses.html', 'courses-non-nd.html'].map((page) => reachedFrom(scriptOf(page)));
  assert.ok(first!.has('src/ui/courses-page.ts') && !first!.has('src/ui/reviewed-courses-page.ts'));
  assert.ok(reviewed!.has('src/ui/reviewed-courses-page.ts') && !reviewed!.has('src/ui/courses-page.ts'));
});
