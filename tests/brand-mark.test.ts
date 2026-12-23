// The University's mark (DGS 2026-12-22). Its rules: use the official file as it is —
// “Do not recreate, retrace …”, no other colour, outline or effect
// (https://onmessage.nd.edu/university-branding/logos/academic-mark/). A tool that
// "optimizes" an SVG, or a hand that recolours one, changes the bytes and fails here.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

/** Each file as the University serves it (read 2026-12-22). A newer official
 * file replaces the old one and its line here. */
const OFFICIAL = {
  'nd-mark-white.svg': { from: 'https://static.nd.edu/images/marks/white/ndmark.svg', sha256: '6d5fd090ab9a5f537715db463387d9657c7315c65384a373af04e5eb4cfeda19' },
  'nd-wordmark-white.svg': { from: 'https://static.nd.edu/images/brandbar/dept-nd-white.svg', sha256: 'f973993092463a1a2e57da9f8b4b1227bfbe3cc13746136cbe4ad5ee4a727436' },
};

const css = readFileSync(new URL('../src/style-base.css', import.meta.url), 'utf8');

for (const [name, { from, sha256 }] of Object.entries(OFFICIAL)) {
  test(`${name} is the University's own file, unmodified`, () => {
    const bytes = readFileSync(new URL(`../src/images/${name}`, import.meta.url));
    assert.equal(createHash('sha256').update(bytes).digest('hex'), sha256, `src/images/${name} differs from ${from}`);
    assert.doesNotMatch(bytes.toString('utf8'), /<script|\son[a-z]+\s*=|href\s*=|url\(|<foreignObject|<!ENTITY/i, 'a drawing only: nothing that runs or points elsewhere');
    assert.ok(css.includes(`url('./images/${name}')`), `src/style-base.css draws ${name}`);
  });
}

test('the mark is drawn without effects or another colour', () => {
  const rules = css.match(/[^{}]*\.nd-mark\b[^{}]*\{[^{}]*\}/g) ?? [];
  assert.ok(rules.length >= 3, 'the rules of .nd-mark: the desk, the phone and the cards');
  for (const rule of rules) assert.doesNotMatch(rule.replaceAll('text-transform', ''), /filter|opacity|shadow|blend|transform|mask|animation/, rule.trim().slice(0, 120));
});
