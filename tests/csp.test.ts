// The Content-Security-Policy both pages ship with (red-team RT-225): the build
// writes it with the hash of each inline script (scripts/csp.ts), and refuses a
// page that would ship without it.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { CSP_META_PATTERN, CSP_PLACEHOLDER, inlineScripts, policyFor, scriptHash, withPolicy, withoutPolicy } from '../scripts/csp.ts';

const page = (head: string): string => `<!doctype html>\n<html><head>\n<meta charset="UTF-8" />\n${head}\n</head><body><div id="app"></div></body></html>`;
const TAG = `<meta http-equiv="Content-Security-Policy" content="${CSP_PLACEHOLDER}" />`;

describe('the Content-Security-Policy the build writes', () => {
  it('hashes exactly the inline scripts, not a <script src>', () => {
    const html = page(`${TAG}\n<script>\n  one();\n</script>\n<script type="module" crossorigin src="./assets/index.js"></script>\n<script>two()</script>`);
    assert.deepEqual(inlineScripts(html), ['\n  one();\n', 'two()']);
    // A comment that mentions a script is not one.
    assert.deepEqual(inlineScripts(page(`<!-- above every <script>x</script> -->\n${TAG}\n<script>two()</script>`)), ['two()']);
    const out = withPolicy(html);
    const policy = CSP_META_PATTERN.exec(out)?.[1] ?? '';
    const sha = (s: string): string => `'sha256-${createHash('sha256').update(s).digest('base64')}'`;
    assert.ok(policy.includes(sha('\n  one();\n')) && policy.includes(sha('two()')), policy);
    assert.equal(policy.match(/'sha256-/g)?.length, 2);
    assert.equal(scriptHash('two()'), sha('two()'));
  });

  it('allows the site, Google’s CSVs and the OCR engine, and nothing else', () => {
    const policy = policyFor(['x']);
    assert.match(policy, /^default-src 'none'; /);
    assert.match(policy, /script-src 'self' 'sha256-[^']+' 'wasm-unsafe-eval'/);
    assert.match(policy, /connect-src 'self' https:\/\/docs\.google\.com https:\/\/\*\.googleusercontent\.com;/);
    for (const d of ["form-action 'none'", "base-uri 'none'", "object-src 'none'", "style-src 'self'", "worker-src 'self' blob:"]) assert.ok(policy.includes(d), d);
    assert.doesNotMatch(policy, /'unsafe-inline'|'unsafe-eval'|\s\*(;|$)|\shttps:(;|$)/);
  });

  it('stops the build for a page without the tag, or with it below a script', () => {
    assert.throws(() => withPolicy(page('<script>one()</script>'), 'x.html'), /x\.html: the <meta http-equiv="Content-Security-Policy"/);
    assert.throws(() => withPolicy(page(`<script>one()</script>\n${TAG}`), 'x.html'), /must come before the first <script>/);
  });

  it('is left out on the dev server', () => {
    assert.equal(withoutPolicy(page(`${TAG}\n<script>one()</script>`)).includes('Content-Security-Policy'), false);
  });

  it('is in both pages’ <head>, right after the charset, before any script', () => {
    for (const file of ['index.html', 'courses.html', 'courses-non-cse.html', 'courses-non-nd.html', 'request-check.html']) {
      const html = readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
      const tag = CSP_META_PATTERN.exec(html);
      assert.ok(tag && tag[1] === CSP_PLACEHOLDER, `${file} has no ${TAG}`);
      assert.ok(tag.index < html.replace(/<!--[\s\S]*?-->/g, (c) => ' '.repeat(c.length)).search(/<script[\s>]/i), `${file}: the policy must come before the first <script>`);
      // Nothing but a comment between the charset and the policy.
      const between = html.slice(html.indexOf('<meta charset="UTF-8" />') + '<meta charset="UTF-8" />'.length, tag.index);
      assert.equal(between.replace(/<!--[\s\S]*?-->/g, '').trim(), '', `${file}: the policy belongs right after <meta charset>`);
      // The referrer stays the site's origin: courses.html writes the search box
      // into its address, which must not ride along as a Referer (red-team RT-216).
      assert.match(html, /<meta name="referrer" content="strict-origin" \/>/, file);
    }
  });
});
