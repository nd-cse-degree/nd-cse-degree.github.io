// The transcript previews' stylesheet is not in the first load (2026-12-24):
// src/style-preview.css comes with the transcript readers, at the click on
// Import. A preview drawn before it, or a preview's rule left in the app's
// sheet, shows no error anywhere — only a table with no layout, or a first
// load that grows back — so both are read from the sources here.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

const src = (file: string): string => readFileSync(new URL(`../src/${file}`, import.meta.url), 'utf8');
const rules = (css: string): string => css.replace(/\/\*[\s\S]*?\*\//g, '');

describe('the previews’ stylesheet loads with the transcript readers', () => {
  it('both imports wait for it in the same step as the PDF reader, before anything is drawn', () => {
    for (const file of ['ui/nd-upload.ts', 'ui/external-upload.ts']) {
      const code = src(file);
      const waits = /await Promise\.all\(\[import\('\.\.\/transcript\/pdf\.ts'\),[^\]]*previewStyles\(\)\]\)/.exec(code);
      assert.ok(waits, `${file}: the change handler waits for previewStyles() beside the PDF reader`);
      assert.equal((code.match(/import\('\.\.\/transcript\/pdf\.ts'\)/g) ?? []).length, 1, `${file}: one place loads the PDF reader; a second needs previewStyles() too`);
    }
  });

  it('nothing loads it earlier', () => {
    for (const file of ['main.ts', 'courses.ts', 'ui/app.ts', 'ui/nd-upload.ts', 'ui/external-upload.ts', 'ui/pdf-warm.ts']) assert.doesNotMatch(src(file), /import\s*\(?\s*['"][^'"]*style-preview\.css/, file);
  });

  it('a preview’s rules are in it and not in the app’s sheet', () => {
    assert.match(rules(src('style-preview.css')), /\.transcript-preview \{/);
    assert.doesNotMatch(rules(src('style-app.css')), /\.transcript-preview|\.stack\.edit|\.ocr-|\.import-warnings/);
  });
});
