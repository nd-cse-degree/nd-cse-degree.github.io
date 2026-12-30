// The two typefaces of the redesign (DGS 2026-12-22): Libre Franklin for text
// and Lora for headings, cse.nd.edu's own open faces, served by the site itself.
// The page promises that nothing it loads comes from another host, and its policy
// (scripts/csp.ts, font-src 'self') refuses a font from one — or from a data: URI,
// which is what Vite makes of a file under 4 KB.
import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';
import { describe, it } from 'node:test';

const css = readFileSync(new URL('../src/style-base.css', import.meta.url), 'utf8');
const all = [...css.matchAll(/@font-face\s*\{([^}]*)\}/g)].map((m) => m[1]!);
/** The two that are files; the rest stand in from the device until those arrive. */
const faces = all.filter((f) => f.includes('url('));

describe('the page’s typefaces', () => {
  it('are two, each a file in src/fonts/ large enough to stay a file, and swap in over the device’s own', () => {
    assert.deepEqual(faces.map((f) => /font-family:\s*'([^']+)'/.exec(f)?.[1]).sort(), ['Libre Franklin', 'Lora']);
    for (const f of faces) {
      const urls = [...f.matchAll(/url\('([^']+)'\)/g)].map((m) => m[1]!);
      assert.equal(urls.length, 1, f);
      assert.match(urls[0]!, /^\.\/fonts\/[a-z0-9-]+\.woff2$/, 'a file of ours, never another host');
      assert.ok(statSync(new URL(`../src/${urls[0]!.slice(2)}`, import.meta.url)).size > 4096, `${urls[0]} would be inlined as data:, which the policy refuses`);
      assert.match(f, /font-display:\s*swap/);
    }
  });

  // Lora's file holds one weight since 2026-12-24 (22 KB, not 38): a heading set in
  // another would be drawn in this one, or thickened by the browser.
  it('ask Lora only for the one weight its file holds', () => {
    const lora = faces.find((f) => /font-family:\s*'Lora'/.test(f))!;
    assert.match(lora, /font-weight:\s*600;/);
    const sheets = ['src/style-base.css', 'src/style-app.css', 'src/style-preview.css', 'src/style-courses.css', 'src/ui/results-page.ts'].map((f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8'));
    const uses = sheets.flatMap((text) => [...text.matchAll(/[^;{]*var\(--serif\)/g)].map((m) => m[0].trim()));
    assert.ok(uses.length > 10, 'the headings');
    for (const use of uses) assert.match(use, /^font: 600 /, use);
  });

  it('carry their open licence beside them', () => {
    for (const [file, name] of [['lora-OFL.txt', 'Lora'], ['libre-franklin-OFL.txt', 'Libre Franklin']] as const) {
      const text = readFileSync(new URL(`../src/fonts/${file}`, import.meta.url), 'utf8');
      assert.match(text, /SIL Open Font License, Version 1\.1/i);
      assert.ok(text.includes(name), file);
    }
  });

  it('fall back to faces every device has, Georgia for the headings (the University’s own alternative)', () => {
    assert.match(css, /--font-wait: 'Libre Franklin Wait', -apple-system, [^;]*sans-serif;/);
    assert.match(css, /--serif-wait: 'Lora Wait', Georgia, [^;]*serif;/);
    assert.match(css, /--font: 'Libre Franklin', var\(--font-wait\);/);
    assert.match(css, /--serif: Lora, var\(--serif-wait\);/);
  });

  it('are stood in for by the device’s own faces only, drawn as wide, so the lines keep their breaks', () => {
    const waiting = all.filter((f) => !f.includes('url('));
    assert.equal(waiting.length, 3);
    for (const f of waiting) {
      assert.match(f, /font-family:\s*'(Libre Franklin|Lora) Wait'/);
      assert.match(f, /src:\s*local\('[^']+'\)/);
      assert.match(f, /size-adjust:\s*\d+%/);
    }
  });
});
