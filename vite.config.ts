import { execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { defineConfig, transformWithEsbuild, type Plugin } from 'vite';
import { HEAD_START_MARK, headStartScript } from './src/data/head-start.ts';
import { LOADING_CARD_MARK, loadingCardHtml } from './src/ui/loading-card.ts';
import { inlineScripts, withPolicy, withoutPolicy } from './scripts/csp.ts';
import { snapshotMetaOf } from './src/data/snapshot-meta.ts';
import { APP_BUILD_META, buildMetaText } from './src/ui/build-info.ts';

/** Which code this build is (DGS 2026-10-11, item 8: "stamp every result"):
 * the git commit it was built from, that commit's date, and whether the
 * working tree had uncommitted changes to tracked files. The pages print it
 * in the footer, the print header, the emails and the saved file
 * (src/ui/build-info.ts, src/ui/stamp.ts). The deploy Action builds a clean
 * checkout, so a deployed page never reads "with local changes". Outside a
 * git checkout: GitHub's GITHUB_SHA, else "unknown". */
function buildInfo(): { commit: string; date: string; modified: boolean } {
  const git = (args: string): string => {
    try {
      return execSync(`git ${args}`, { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
    } catch {
      return '';
    }
  };
  const commit = git('rev-parse --short=7 HEAD') || (process.env.GITHUB_SHA ?? '').slice(0, 7) || 'unknown';
  return { commit, date: git('log -1 --format=%cs'), modified: git('status --porcelain --untracked-files=no') !== '' };
}

/** The saved copy of the course rules as two plain files beside the pages
 * (blue-team review 2026-10-17, W1; src/data/snapshot-meta.ts explains why):
 *   data/snapshot.json       — the committed file, as it is (the student's
 *                              "Continue with the copy saved on …" fetches it);
 *   data/snapshot-meta.json  — its date and one fingerprint per tab, computed
 *                              here from it (every load fetches this to date
 *                              the live rules).
 * Fixed names, outside the hashed chunk graph: a sheet sync that changes the
 * snapshot no longer renames a single chunk. The build EMITS both into dist/;
 * the dev server SERVES the same two paths from the committed file, so
 * `npm run dev`, `vite preview` and a deployed dist/ behave alike. The
 * sync-sheet Action is untouched — it still commits only data/snapshot.json. */
function rulesSnapshotFiles(): Plugin {
  const SNAPSHOT = 'data/snapshot.json';
  const META = 'data/snapshot-meta.json';
  const read = (): { snapshot: string; meta: string } => {
    const snapshot = readFileSync(new URL(SNAPSHOT, import.meta.url), 'utf8');
    return { snapshot, meta: JSON.stringify(snapshotMetaOf(JSON.parse(snapshot))) };
  };
  return {
    name: 'rules-snapshot-files',
    generateBundle() {
      const { snapshot, meta } = read();
      this.emitFile({ type: 'asset', fileName: SNAPSHOT, source: snapshot });
      this.emitFile({ type: 'asset', fileName: META, source: meta });
    },
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const path = (req.url ?? '').split('?')[0] ?? '';
        if (!path.endsWith(`/${SNAPSHOT}`) && !path.endsWith(`/${META}`)) return next();
        const { snapshot, meta } = read();
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.setHeader('Cache-Control', 'no-cache');
        res.end(path.endsWith(`/${META}`) ? meta : snapshot);
      });
    },
  };
}

/** The published tabs' links, read anew for every page: a new one reaches the pages with
 * the next deploy, and the dev server at the next reload. */
const sheetUrls = (): Record<string, unknown> => JSON.parse(readFileSync(new URL('data/sheet-urls.json', import.meta.url), 'utf8')) as Record<string, unknown>;

/** The rules start downloading while the script does (2026-10-26;
 * src/data/head-start.ts explains), and with them the page's one request to its
 * own server (2026-12-29): a few lines at the top of each page's <head>, written
 * from data/sheet-urls.json at every build and on the dev server, so a new tab
 * link reaches them with the next deploy like everything else. */
function rulesHeadStart(): Plugin {
  return {
    name: 'rules-head-start',
    // At the page's own marker, high in <head>: above the stylesheets Vite
    // adds, since a script below a stylesheet waits for it to download.
    transformIndexHtml(html, ctx) {
      if (!html.includes(HEAD_START_MARK)) throw new Error(`${ctx.filename}: the line ${HEAD_START_MARK} is missing from <head> — the rules would start downloading late (vite.config.ts rulesHeadStart)`);
      return html.replace(HEAD_START_MARK, `<script>\n${headStartScript(sheetUrls()).replace(/^/gm, '      ')}\n    </script>`);
    },
  };
}

/** The loading card in each page's own HTML, so that it shows before the script has
 * arrived (2026-12-29; src/ui/loading-card.ts explains). The page's HTML says where, and
 * the name to put on it. */
function firstCard(): Plugin {
  return {
    name: 'loading-card',
    transformIndexHtml(html, ctx) {
      const [mark, tool] = LOADING_CARD_MARK.exec(html) ?? [];
      if (mark === undefined || tool === undefined) throw new Error(`${ctx.filename}: the line <!-- loading-card: the page's name --> is missing from <div id="app"> — the page's script takes that card over (vite.config.ts firstCard)`);
      return html.replace(mark, () => loadingCardHtml(tool, sheetUrls()));
    },
  };
}

/** Which build this is, in each page's <head> — never in a script, whose file
 * name would then change at every deploy (2026-12-24; src/ui/build-info.ts). */
function appBuildStamp(): Plugin {
  const content = buildMetaText(buildInfo());
  return {
    name: 'app-build-stamp',
    transformIndexHtml: () => [{ tag: 'meta', attrs: { name: APP_BUILD_META, content }, injectTo: 'head' }],
  };
}

/** The pages without their comments, and their inline scripts minified as every
 * other script is (2026-12-24): each visit downloads the page anew, and more
 * than a third of it was notes to whoever edits index.html and courses.html.
 * Before the policy below, whose hashes are of the scripts as they ship. */
function compactPages(): Plugin {
  return {
    name: 'compact-pages',
    apply: 'build',
    transformIndexHtml: {
      order: 'post',
      async handler(html, ctx) {
        let page = html.replace(/[ \t]*<!--[\s\S]*?-->\n?/g, '');
        for (const body of inlineScripts(page)) {
          const { code } = await transformWithEsbuild(body, `${ctx.filename}.js`, { minify: true, target: 'es2015', sourcemap: false });
          page = page.replace(`<script>${body}</script>`, () => `<script>${code.trim()}</script>`);
        }
        return page;
      },
    },
  };
}

/** Each page's Content-Security-Policy (red-team RT-225, 2026-12-11;
 * scripts/csp.ts explains it): written last, when every inline <script> of the
 * page as it ships is known, with each one's sha256. The dev server's pages go
 * without it — Vite adds scripts of its own there. */
function contentSecurityPolicy(): Plugin {
  return {
    name: 'content-security-policy',
    transformIndexHtml: {
      order: 'post',
      handler(html, ctx) {
        return ctx.server ? withoutPolicy(html) : withPolicy(html, ctx.filename);
      },
    },
  };
}

/** The JavaScript the transcript reader's browsers all know, kept as pdf.js
 * writes it (2026-12-24). Vite writes the pages for Safari 14, Chrome 87 and
 * Firefox 78, and rewrote pdf.js's private and static class members for them:
 * 7 KB more to download, for browsers where pdf.js's worker, shipped as it is
 * with the same syntax, cannot start anyway (src/ui/pdf-support.ts). Only
 * pdf.js uses it; src/ must not, and tests/browser-support.test.ts says so. */
const PDF_READER_SYNTAX = Object.fromEntries(
  ['private-accessor', 'private-brand-check', 'private-field', 'private-method', 'private-static-accessor', 'private-static-field', 'private-static-method', 'static-blocks', 'static-field'].map((k) => [`class-${k}`, true]),
);

/** `?.` kept as we write it (2026-12-24). Every browser the pages are built for
 * has it, but the build tool counts it from Chrome 91 — before that, a spread
 * argument after one (`f?.(...list)`) went wrong — and wrote every `a?.b` out as
 * `a == null ? void 0 : a.b`: 3.5 KB more in the app's first download. src/ has
 * about a thousand and must have none with a spread argument, which
 * tests/browser-support.test.ts checks. */
const OPTIONAL_CHAINING = { 'optional-chain': true };

// base './' → relative asset paths, so dist/ works on GitHub Pages under a
// project path, on any plain web host, from file:// (the pages, not the saved
// copy of the rules — a fetch is refused from file:// — see W1 above), and
// inside an <iframe> on cse.nd.edu (CLAUDE.md "Static deployment").
//
// Tests do NOT run through vite — see the note in package.json.
export default defineConfig(({ mode }) => ({
  base: './',
  plugins: [rulesSnapshotFiles(), rulesHeadStart(), firstCard(), appBuildStamp(), compactPages(), contentSecurityPolicy()],
  // pdf.js as Mozilla minified it: the same version and exports, 2 KB smaller
  // than our own minifying makes of its readable file, which the code names.
  resolve: { alias: { 'pdfjs-dist/legacy/build/pdf.mjs': 'pdfjs-dist/legacy/build/pdf.min.mjs' } },
  esbuild: { supported: { ...OPTIONAL_CHAINING, ...PDF_READER_SYNTAX } },
  build: {
    outDir: 'dist',
    sourcemap: true,
    // The other course list's script is imported without a preload link: that script is
    // also what its own page starts with, and in Safari's engine one error answer to the
    // link left that page blank, reload after reload (2026-12-24). It needs nothing the
    // page does not have already.
    modulePreload: { resolveDependencies: (_file, deps, { hostId, hostType }) => (hostType === 'js' && /course-rules/.test(hostId) ? deps.filter((d) => !d.endsWith('.js')) : deps) },
    // The audit tool (index.html) and the public course rules, a page for each of
    // their three lists (DGS 2026-12-22): the first has src/courses.ts, the other two
    // src/courses-reviewed.ts (src/ui/course-rules.ts).
    // All share src/data/ and src/ui/; the lists hold no student data at all.
    // The check of a request email (DGS 2026-12-29, src/check/) is built in a pass of its own,
    // the second half of `npm run build`: in one pass the code it shares with the students'
    // pages was cut into more files, and the app's first download grew by four of them.
    ...(mode === 'request-check'
      ? { emptyOutDir: false, rollupOptions: { input: { 'request-check': 'request-check.html' } } }
      : { rollupOptions: { input: { index: 'index.html', courses: 'courses.html', 'courses-non-cse': 'courses-non-cse.html', 'courses-non-nd': 'courses-non-nd.html' } } }),
  },
}));
