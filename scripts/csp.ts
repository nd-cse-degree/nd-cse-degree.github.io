// The Content-Security-Policy both pages carry (red-team RT-225, 2026-12-11).
//
// Why: the pages promise that nothing a student enters leaves the browser
// (CLAUDE.md, the FERPA paragraph on the self-check). The code keeps that
// promise; this policy makes the BROWSER refuse it too, should a script ever
// run that the code did not mean to (an injection bug, a compromised build
// dependency): a request to any host but this site and Google's published
// CSVs is refused — fetch, XHR, sendBeacon, an image, a script, a stylesheet,
// a frame, a form — and so are inline scripts other than the page's own two,
// inline event handlers, eval and a <base> element.
//
// Limits (a <meta> policy, the only kind GitHub Pages allows): it does not
// cover a top-level navigation, WebRTC, or the workers loaded from the site's
// own URL (pdf.js), and it cannot say frame-ancestors — the pages must stay
// embeddable on ND's sites anyway (MAINTENANCE.md). It is defence in depth;
// never write that the browser now enforces the FERPA promise.
//
// Where it lives: index.html and courses.html hold
//   <meta http-equiv="Content-Security-Policy" content="__CSP_POLICY__" />
// right after <meta charset> (a <meta> policy governs only what follows it).
// The build (vite.config.ts) writes the policy below in place of the
// placeholder (not Vite's %ENV% syntax, which Vite rewrites itself), with
// the sha256 of every inline <script> of the FINAL page — the rules' head-start
// script is written from data/sheet-urls.json at every build, so no hash can
// be kept by hand — and fails if the tag is missing or a script went unhashed.
// The dev server leaves the tag out (it adds its own scripts).
import { createHash } from 'node:crypto';

/** What each page holds in place of the policy until the build writes it. */
export const CSP_PLACEHOLDER = '__CSP_POLICY__';

/** The tag, as the two pages write it. */
export const CSP_META_PATTERN = /<meta http-equiv="Content-Security-Policy" content="([^"]*)" \/>/;

/** The policy, one directive per line. `'self'` is the site itself
 * (nd-cse-degree.github.io, or wherever dist/ is copied). `INLINE` is replaced by
 * the hashes of the page's own inline scripts. */
const DIRECTIVES: readonly string[] = [
  "default-src 'none'",
  // The app's own bundles; the two inline <head> scripts by hash; and
  // WebAssembly for the opt-in OCR, whose start-up probe compiles an empty
  // module first so a refusal shows at once (src/transcript/ocr.ts).
  "script-src 'self' INLINE 'wasm-unsafe-eval'",
  // pdf.js's worker (own URL) and the OCR engine's worker (a blob: URL that
  // loads the engine and the worker of public/ocr/: src/transcript/ocr-worker.ts).
  // child-src: the same, for a browser older
  // than worker-src and frame-src.
  "worker-src 'self' blob:",
  "child-src 'self' blob:",
  // A same-origin frame only: the pages never frame anything, but the e2e
  // frames one inside the other, and a frame from this site is held to this
  // same policy.
  "frame-src 'self'",
  "style-src 'self'",
  // data: — the empty icon each page names so no browser asks for /favicon.ico.
  "img-src 'self' data:",
  "font-src 'self'",
  // The rules: Google's published CSVs answer from docs.google.com with a 307
  // to *.googleusercontent.com (data/sheet-urls.json). 'self': the saved copy,
  // the clock's HEAD, the handbook text, the OCR model.
  "connect-src 'self' https://docs.google.com https://*.googleusercontent.com",
  "form-action 'none'",
  "base-uri 'none'",
  "object-src 'none'",
];

/** Every inline <script> body of a page, as the browser hashes it: the exact
 * text between the tags. A <script src> is not inline. */
export function inlineScripts(html: string): string[] {
  const out: string[] = [];
  const re = /<script(\s[^>]*)?>([\s\S]*?)<\/script>/gi;
  const text = uncommented(html);
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    const attrs = m[1] ?? '';
    if (/\ssrc\s*=/i.test(attrs)) continue;
    // The body from the page itself: blanking comments kept every index.
    const start = m.index + m[0].indexOf('>') + 1;
    out.push(html.slice(start, start + (m[2] ?? '').length));
  }
  return out;
}

/** The page with every HTML comment blanked to spaces, so a comment that
 * mentions a <script> is not taken for one, and every index still holds. */
function uncommented(html: string): string {
  return html.replace(/<!--[\s\S]*?-->/g, (c) => ' '.repeat(c.length));
}

/** The CSP source for one inline script: 'sha256-<base64>'. */
export function scriptHash(body: string): string {
  return `'sha256-${createHash('sha256').update(body, 'utf8').digest('base64')}'`;
}

/** The policy for a page whose inline scripts are `bodies`. */
export function policyFor(bodies: readonly string[]): string {
  const hashes = [...new Set(bodies.map(scriptHash))].join(' ');
  return DIRECTIVES.map((d) => d.replace('INLINE', hashes).replace(/\s+/g, ' ').trim()).join('; ');
}

/** The page with its policy written in. Throws when the page has no policy tag
 * holding the placeholder, or holds it after an inline script (the policy
 * would not reach that script), so the build stops rather than ship a page
 * without the browser's guard. */
export function withPolicy(html: string, file = 'the page'): string {
  const tag = CSP_META_PATTERN.exec(html);
  if (!tag || tag[1] !== CSP_PLACEHOLDER) {
    throw new Error(`${file}: the <meta http-equiv="Content-Security-Policy" content="${CSP_PLACEHOLDER}" /> line is missing from <head> (red-team RT-225; scripts/csp.ts)`);
  }
  const firstScript = uncommented(html).search(/<script[\s>]/i);
  if (firstScript !== -1 && firstScript < tag.index) {
    throw new Error(`${file}: the Content-Security-Policy <meta> must come before the first <script> — a <meta> policy governs only what follows it (scripts/csp.ts)`);
  }
  const policy = policyFor(inlineScripts(html));
  const out = html.replace(CSP_META_PATTERN, `<meta http-equiv="Content-Security-Policy" content="${policy}" />`);
  // Every inline script of the page as it ships is in the policy.
  for (const body of inlineScripts(out)) {
    if (!policy.includes(scriptHash(body))) throw new Error(`${file}: an inline <script> is not in the Content-Security-Policy (scripts/csp.ts)`);
  }
  return out;
}

/** The page without the tag — the dev server's, which injects scripts of its own. */
export function withoutPolicy(html: string): string {
  return html.replace(new RegExp(`\\s*${CSP_META_PATTERN.source}`), '');
}
