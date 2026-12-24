// "Print" downloads the results as a web page (DGS 2026-11-22: "When 'Print'
// is clicked, can you generate an HTML page instead of a PDF?" — and, asked
// where it goes and what it covers: "1. A download; 2. the results only.").
//
// The file is the page's own results, copied from what the page shows at the
// click: the standing in one sentence, the report column (the score, the
// warnings, Next steps and every requirement card, each "Relevant Policies"
// fold still opening and closing — on paper a folded section was left out)
// and the course tables of the Coursework card. Nothing the student types
// into: a tick box becomes ☑ or ☐, a dropdown the words it shows, and the
// buttons go. The page's stylesheets are written into the file, so it opens
// offline, years later, on any browser — in the reader's light or dark mode
// (the page's night colours are keyed on the theme switch, which the file has
// no script to run; they are copied under prefers-color-scheme instead).
//
// It opens as the app does (DGS 2026-12-23: "did you match the visual style of
// those with the current one of app?"): the navy band under its gold line, with
// the University's and the department's names, the title and what it was checked
// with; the program in its blue block on the white bar; the notice as the app's
// red strip; Next steps under the app's heading; and the app's two typefaces,
// written into the file. The University's MARK is not in it: a file a student
// hands on could pass for a record of the University's, as on paper (DECISIONS
// 2026-12-22) — its name stands there in plain type.
//
// Built in the browser, like everything else: nothing is sent anywhere (the
// FERPA promise). The file names no grade, mark or GPA figure (DGS
// 2026-11-22: it is shared with the advisor), and its footer says so —
// withoutGrades below rewords every sentence that would.
//
// Pure helpers first (tests/results-page.test.ts), then the DOM part, which
// the e2e checks (scripts/e2e/drive-app.mjs checkResultsPage). Loaded at the
// click, as the advisor summary is: the page's first load does not carry it.
import type { Program, Term } from '../engine/types.ts';
import { termShort } from '../engine/term.ts';
import { DEPARTMENT, UNIVERSITY } from './brand.ts';
import { esc } from './email-html.ts';

/** cse-degree-audit-phd-2026-11-22-results.html — the record file's name
 * (state.ts selfCheckFileName, simulation.ts simulationFileName) with
 * "-results.html", so the two are told apart in a downloads folder and
 * "Load a file" is never handed the page. */
export function resultsFileName(program: Program, auditDate: string, simulationTerm?: Term): string {
  return simulationTerm ? `cse-degree-audit-${program}-simulation-${termShort(simulationTerm)}-results.html` : `cse-degree-audit-${program}-${auditDate}-results.html`;
}

/** The night colours' selector, keyed on the reader's device instead of the
 * page's theme switch: `:root[data-theme="dark"]` → `:root:not([data-theme="light"])`,
 * to sit inside `@media (prefers-color-scheme: dark)`. */
export function deviceDarkSelector(selector: string): string {
  return selector.replace(/\[data-theme=(["']?)dark\1\]/g, ':not([data-theme="light"])');
}

/** The part of a CSSOM rule this file reads — CSSStyleRule, CSSMediaRule,
 * CSSSupportsRule; anything else is copied as its text. */
export interface CssRuleLike {
  cssText: string;
  selectorText?: string;
  cssRules?: ArrayLike<CssRuleLike>;
}

/** Every rule that paints the night colours, re-keyed on the device
 * (deviceDarkSelector), inside the at-rules that held it. */
export function deviceDarkRules(rules: ArrayLike<CssRuleLike>): string[] {
  const out: string[] = [];
  for (const rule of Array.from(rules)) {
    if (rule.selectorText !== undefined) {
      if (/\[data-theme=(["']?)dark\1\]/.test(rule.selectorText) && rule.cssText.startsWith(rule.selectorText)) {
        out.push(deviceDarkSelector(rule.selectorText) + rule.cssText.slice(rule.selectorText.length));
      }
    } else if (rule.cssRules !== undefined) {
      const inner = deviceDarkRules(rule.cssRules);
      const head = rule.cssText.slice(0, rule.cssText.indexOf('{')).trim();
      if (inner.length > 0 && head.startsWith('@')) out.push(`${head} {\n${inner.join('\n')}\n}`);
    }
  }
  return out;
}

/** The stylesheet text the file carries: the page's rules as they are, then
 * the night colours again for a dark device. Without the @font-face rules that
 * load a file: it stands beside the page, and a file opened from a disk has not
 * got it. `embeddedFaces` writes the two typefaces in instead (since
 * 2026-12-23); without them the same declarations show their fallbacks,
 * Georgia and the device's own sans. A rule that names a face of the device
 * stays: the page draws a sign its typefaces lack, “●”, from that face. */
export function fileCss(sheets: readonly ArrayLike<CssRuleLike>[]): string {
  const all = sheets.flatMap((rules) =>
    Array.from(rules)
      .map((r) => r.cssText)
      .filter((css) => faceFile(css) === undefined),
  );
  const dark = sheets.flatMap((rules) => deviceDarkRules(rules));
  return [...all, ...(dark.length > 0 ? [`@media (prefers-color-scheme: dark) {\n${dark.join('\n')}\n}`] : [])].join('\n');
}

/** The file a typeface's rule loads — "./lora-latin.woff2" — or undefined for
 * one that names a face of the device (local(…)) or carries its own data. */
export function faceFile(cssText: string): string | undefined {
  if (!/^@font-face\b/i.test(cssText)) return undefined;
  const url = /\burl\(\s*(["']?)([^"')]+)\1\s*\)/i.exec(cssText)?.[2];
  return url === undefined || /^data:/i.test(url) ? undefined : url;
}
/** The rule with the typeface itself in the file's place. */
export function faceWithData(cssText: string, base64: string): string {
  return cssText.replace(/\burl\(\s*(["']?)[^"')]+\1\s*\)/i, () => `url("data:font/woff2;base64,${base64}")`);
}

/** The file's own rules: the app's band, bar and notice around one centred
 * column, the report column's sticky placement undone, and the footer. The
 * colours are the app's tokens, so its night palette repaints them. */
export const RESULTS_PAGE_CSS = `
#app.results-file { max-width: none; padding: 0 0 40px; }
.results-file > *, .results-band > * { box-sizing: border-box; width: min(900px, 100% - 40px); margin-left: auto; margin-right: auto; }
.results-file > .results-band { width: auto; background: var(--band); color: var(--band-ink); border-top: 5px solid var(--gold); padding: 26px 0 50px; }
.results-band > .results-brand { margin-top: 0; margin-bottom: 26px; display: flex; flex-wrap: wrap; gap: 2px 14px; font-size: 16px; font-weight: 600; line-height: 1.35; }
.results-brand > .results-dept { padding-left: 14px; border-left: 1px solid var(--band-line); }
.results-band > h1 { margin-top: 0; margin-bottom: 8px; color: var(--band-ink); font: 600 30px/1.2 var(--serif); letter-spacing: -0.005em; }
.results-band > p { margin-top: 4px; margin-bottom: 0; }
.results-earlier { color: var(--band-text); font-size: 15px; }
.results-stamp { color: var(--band-soft); font-size: 13.5px; }
.results-file > .results-standing { position: relative; margin-top: -28px; margin-bottom: 14px; display: flex; flex-wrap: wrap; align-items: stretch; background: var(--card); border-radius: 6px; box-shadow: var(--shadow-bar); font-size: 15px; }
.results-program { background: var(--badge); color: var(--on-badge); font: 600 20px/1.3 var(--serif); padding: 12px 22px; border-radius: 6px 0 0 6px; }
.results-entry { flex: 1 1 260px; align-self: center; padding: 10px 18px; }
.results-entry::first-letter { text-transform: uppercase; }
.results-file > .results-checked { margin-top: 0; margin-bottom: 14px; padding: 8px 14px; border-radius: 6px; font-size: 15px; }
.results-checked { background: var(--alert-bg); color: var(--alert-ink); border-left: 4px solid var(--alert-line); }
.results-band > .results-simulation { margin-top: 12px; margin-bottom: 12px; padding: 8px 14px; border: 2px solid var(--band-gold); border-radius: 6px; font-weight: 600; }
.results-file > .audit-col { position: static; max-height: none; overflow: visible; }
/* On a phone the page hides the report's own score, which its summary and
   sticky bar show instead; the file has neither, so it keeps it. */
.results-file .audit .scorehead { display: flex; }
.results-file .audit > .meters { display: block; }
/* Next steps under the heading of the app's floating box, in its place. */
.results-file .attention { background: var(--card); border: 1px solid var(--line); border-radius: 8px; padding: 0 14px 8px; margin: 14px 0 6px; overflow: hidden; }
.results-file .attention h3 { margin: 0 -14px 8px; padding: 9px 14px; background: var(--btn); color: var(--navy); border-top: 3px solid var(--gold); font: 600 17px/1.35 var(--serif); }
.results-file > .results-courses { margin-top: 18px; margin-bottom: 0; }
.results-file .static-tick { font-weight: 700; }
.results-file .results-foot { margin-top: 18px; margin-bottom: 0; color: var(--muted); font-size: 14px; }
@media (max-width: 600px) {
  .results-file > *, .results-band > * { width: calc(100% - 28px); }
  .results-file > .results-band { padding: 18px 0 40px; }
  .results-band > .results-brand { display: block; margin-bottom: 18px; font-size: 15px; }
  .results-brand > .results-dept { display: block; padding-left: 0; border-left: 0; color: var(--band-soft); font-weight: 500; }
  .results-band > h1 { font-size: 25px; }
  .results-file > .results-standing { display: block; }
  .results-program { display: block; font-size: 18px; padding: 8px 14px; border-radius: 6px 6px 0 0; }
  .results-entry { display: block; padding: 9px 14px; }
}
/* On paper, as the app's own page: dark words on the sheet, no filled ground —
   and no requirement or course cut in two by the end of a sheet. */
@media print {
  .results-file > *, .results-band > * { width: auto; }
  .results-file > .results-band { background: none; color: #0c2340; border-top: 0; border-bottom: 2px solid #0c2340; padding: 0 0 8px; }
  .results-band > .results-brand { margin-bottom: 6px; font-size: 14px; }
  .results-brand > .results-dept { border-left-color: #0c2340; }
  .results-band > h1 { color: #0c2340; font-size: 24px; }
  .results-earlier, .results-stamp { color: #333; }
  .results-file > .results-standing { margin: 10px 0; display: block; box-shadow: none; background: none; }
  .results-program { display: inline; background: none; color: #0c2340; padding: 0; font-size: 17px; }
  .results-entry { display: inline-block; padding: 0 0 0 8px; }
  .results-file > .results-checked { background: none; color: #222a35; padding: 0 0 0 10px; }
  .results-band > .results-simulation { color: #000; border-color: #000; }
  .results-file .attention h3 { background: none; border-top: 0; padding-bottom: 0; }
  #app.results-file { padding-bottom: 0; }
  .results-file .req, .results-file .req-area, .results-file .results-keep, .results-file table.courses tr, .results-file .course-key, .results-file .attention, .results-file .warnings, .results-file .results-foot { break-inside: avoid; }
  .results-file .group-head, .results-file .group-intro, .results-file .results-courses > h2, .results-file .subhead, .results-file .course-key, .results-file table.courses tr:first-child { break-after: avoid; }
  .results-file .results-foot { break-before: avoid; }
  .results-file .results-courses { box-shadow: none; padding: 0; }
}
`;

/** The whole file: a complete page, nothing fetched. `bodyHtml` is markup
 * built from the page's own elements (serialised, so already escaped). */
export function resultsPageHtml(opts: { title: string; css: string; bodyHtml: string; /** The typefaces, as `embeddedFaces` wrote them. */ faces?: string }): string {
  return (
    '<!doctype html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n' +
    '<meta name="viewport" content="width=device-width, initial-scale=1">\n' +
    `<title>${esc(opts.title)}</title>\n` +
    `<style>\n${opts.css.replace(/<\/style/gi, '<\\/style')}\n</style>\n` +
    `<style>${opts.faces ? `\n/* Libre Franklin and Lora: SIL Open Font License 1.1 */\n${opts.faces.replace(/<\/style/gi, '<\\/style')}` : ''}${RESULTS_PAGE_CSS}</style>\n` +
    '</head>\n<body>\n' +
    `<div id="app" class="results-file">\n${opts.bodyHtml}\n</div>\n` +
    '</body>\n</html>\n'
  );
}

// ---------- no grades in the file (DGS 2026-11-22) ----------
//
// "The purpose is to ensure those HTML files do not show sensitive data like
// grades. I want to share those files with the advisors. In the normal pages,
// grades should be shown with all the information. Such information should be
// hidden and reworded only in the HTML files generated by the 'Print' button."
//
// So the file names no grade: no letter grade (A–F, S, U, I, W, V) and no word
// that stands for one (Incomplete, withdrawn, audited, failed for a course),
// no transcript mark, no GPA or semester-GPA figure. A sentence that explained
// a result by its grade says "its grade" instead. What the grade DECIDED stays —
// Met or not, counts or not, below the B floor — since that is the result the
// advisor reads. Each rule below rewrites one engine sentence (the file named
// beside it); the last few are nets that blank any grade or GPA figure a
// future sentence brings, and tests/results-page.test.ts runs every scenario
// and a record holding every kind of grade through them.

/** A grade as a transcript prints it (engine/grades.ts GRADES, but IP). */
const G = String.raw`(?:A-|A|B\+|B-|B|C\+|C-|C|D|F|S|U|I|W|V)`;
/** A figure: "3.50", "2.996", "35.00", "4". */
const NUM = String.raw`\d+(?:\.\d+)?`;
const re = (source: string, flags = 'g'): RegExp => new RegExp(source, flags);

/** [pattern, replacement] in order — a later rule sees the earlier ones' output. */
const GRADE_RULES: [RegExp, string | ((...m: string[]) => string)][] = [
  // phd.ts categoriesRow: "CSE 60111 (B-) is below the B floor — retake it …",
  // "CSE 60111 (B-), CSE 60321 (C) are below the B floor — retake them …".
  [
    re(String.raw`((?:[^,()—;:.]+? \(${G}\), )*[^,()—;:.]+? \(${G}\)) (is|are) below the (${G}) floor`),
    (_m, list, verb, floor) => {
      const ids = list!.replace(re(String.raw` \(${G}\)`), '');
      return verb === 'is' ? `${ids}’s grade is below the ${floor} floor` : `${ids}: grades below the ${floor} floor`;
    },
  ],
  // audit.ts course line: "specialization course (§4.4.2): not counted — B- is below the B floor".
  // (The character before the grade is matched, not looked behind at: Safari
  // before 16.4 cannot compile a lookbehind — tests/browser-support.test.ts.)
  [re(String.raw`(^|[^\w+\-])${G} is below the (${G}) floor`), '$1its grade is below the $2 floor'],
  // allocate.ts: "B is your own reading of the transcript’s mark “85” — the DGS checks it …".
  [re(String.raw`(?:in progress|(^|[^\w+\-])${G}) is your own reading of the transcript’s mark “[^”]*”`), (_m, before) => `${before ?? ''}the grade here is your own reading of the transcript’s mark`],
  // allocate.ts (DGS 2026-12-05, a university's grade_scale): "the transcript’s mark “87” reads as A by
  // the DGS’s table for this university", and "… — the DGS’s table for this university reads it as A; …".
  [re(String.raw`the transcript’s mark “[^”]*” reads as ${G} by the DGS’s table for this university`), 'its grade is the transcript’s mark as the DGS’s table for this university reads it'],
  [re(String.raw`the DGS’s table for this university reads it as ${G}(?![\w+\-])`), 'the DGS’s table for this university reads it otherwise'],
  // allocate.ts: "withdrawn (W) — earns no credit", "audited (V) — earns no credit …", "failed — earns no credit".
  [/\b(?:withdrawn \(W\)|audited \(V\)) — earns no credit/g, 'earns no credit'],
  [/\bfailed — earns no credit/g, 'not counted — earns no credit'],
  // allocate.ts: "Incomplete (I) past its deadline (about 2026-01-15) — it became an F unless the Graduate School extended it".
  [/\bIncomplete \(I\) past its deadline \(about ([^)]*)\) — it became an F unless the Graduate School extended it/g, 'its grade was not final by its deadline (about $1) — it counts only if the Graduate School extended the deadline'],
  // transfer.ts: "an Incomplete past its deadline (Academic Code §4.4)".
  [/\ban Incomplete past its deadline/g, 'a grade not final by its deadline'],
  // phd.ts, the seminar card (red-team RT-260): "CSE 63802: Incomplete past its
  // deadline (Spring 2026)" and "… whether the Graduate School extended your
  // Incomplete in CSE 63802 (Academic Code §4.4)".
  [/: Incomplete past its deadline \(/g, ': grade not final by its deadline ('],
  [/\bextended your Incomplete in\b/g, 'extended the deadline for your grade in'],
  // allocate.ts: "Incomplete (I): finish the work within 30 calendar days … or the I becomes an F; the instructor then has 14 days to report the grade".
  [/\bIncomplete \(I\): finish the work within 30 calendar days of the date grades were due for that semester, or the I becomes an F; the instructor then has 14 days to report the grade/g, 'its grade is not final yet: the work is due within 30 calendar days of the date grades were due for that semester, and the instructor then has 14 days to report the grade'],
  // allocate.ts: "Fall 2026 is your graduation semester, and the degree is conferred only with no I grades in it";
  // next-steps.ts, the Next steps box (red-team RT-162): "… confers it only with no I grades in Fall 2026, the
  // semester you graduate". The term is named, not matched as any text, so "in it (DGS Handbook §3.23.1)"
  // keeps its section number whole.
  [/\bonly with no I grades in (it|that semester|(?:Fall|Spring|Summer) \d{4,})/g, 'only once every grade in $1 is final'],
  // next-steps.ts: "Have the I in CSE 60876 made final before your degree is conferred …", one course or several.
  [/\bHave the I in (.+?) made final/g, (_m, ids) => `Have the ${ids!.includes(',') ? 'grades' : 'grade'} in ${ids} made final`],
  // audit.ts: "An Incomplete cannot stand in the semester you graduate: CSE 60625 is graded I in Fall 2026, …".
  [/\bAn Incomplete cannot stand in the semester you graduate/g, 'A grade that is not final cannot stand in the semester you graduate'],
  [/ (is|are) graded I in /g, (_m, verb) => ` ${verb === 'is' ? 'has' : 'have'} no final grade in `],
  // audit.ts: "More than one Incomplete in one semester", "Incompletes in two consecutive semesters".
  [/\bMore than one Incomplete in one semester/g, 'More than one grade not yet final in one semester'],
  [/\bIncompletes in two consecutive semesters/g, 'Grades not yet final in two consecutive semesters'],
  // allocate.ts: "graded I (Incomplete) at University X — no final grade yet, so it cannot show the B …".
  [/\b([Gg])raded I \(Incomplete\) at (.+?) — no final grade yet/g, (_m, g, where) => `${g === 'G' ? 'N' : 'n'}o final grade yet at ${where}`],
  // allocate.ts: "graded S (pass/fail), which cannot show the B that §5.2 requires".
  [/\bgraded S \(pass\/fail\), which cannot show/g, 'its grade cannot show'],
  // transfer.ts: "CS 50800: Graded pass/fail, which cannot show the B §5.2 requires".
  [/\b([Gg])raded pass\/fail, which cannot show/g, (_m, g) => `${g === 'G' ? 'I' : 'i'}ts grade cannot show`],
  // audit.ts: "A U in research in 2 consecutive semesters (…)", "three consecutive U grades in research".
  [/\bA U in research in /g, 'Research not passed in '],
  [/\bthree consecutive U grades in research/g, 'three consecutive semesters of research not passed'],
  // phd.ts / mscse.ts residency: "Fall 2025: every course withdrawn — not counted".
  [/: every course withdrawn — not counted/g, ': no course that counts — not counted'],
  // allocate.ts: "grade 'Q' is not recognized", "unrecognized grade 'Q'".
  [/\bgrade '[^']*' is not recognized/g, 'its grade is not recognized'],
  [/\bunrecognized grade '[^']*'/g, 'unrecognized grade'],
  // ---- the GPA ----
  // (Three rules went on 2026-12-19 with the sentences they masked — the
  // defense's and the admission's GPA checks, "You show a 2.80 GPA — …" and
  // the candidacy checklist's "Cumulative GPA of 3.0 or better: 3.50": those
  // steps are dates the page shows and does not check, and their lines state
  // the rule, never the student's figure. The sweep in
  // tests/results-page.test.ts fails if a new sentence brings a figure back.)
  // shared.ts: "this program’s courses alone average 3.12, on the other side of the minimum".
  [re(String.raw`\bcourses alone average ${NUM}, on the other side`), 'courses alone fall on the other side'],
  // shared.ts, phd.ts: "your transcript’s cumulative GPA is 2.95, on the other side …", "Your cumulative GPA is 2.80, below …".
  [re(String.raw`\bGPA is ${NUM}, `), 'GPA is '],
  // shared.ts: "Cumulative GPA 3.50 meets the 3.0 minimum", "Cumulative GPA 35.00 is outside …".
  [re(String.raw`\bGPA ${NUM}(?!\d|\.\d)`), 'GPA'],
];

/** The nets, for a sentence no rule above knows: a figure in a GPA sentence,
 * and a grade in brackets after a course or after "graded". */
function gradeNets(text: string): string {
  let out = text;
  if (/GPA|grade-point|\baverage\b/i.test(out)) {
    // audit.ts probation and dismissal warnings: "(Fall 2025: 2.80, Spring 2026: 2.90)" keeps its semesters.
    out = out.replace(re(String.raw`\b((?:Fall|Spring|Summer) \d{4}): ${NUM}(?!\d|\.\d)`), '$1');
    // Any other figure with two or three decimals — a GPA as gpaText prints it;
    // never a threshold ("3.0"), a range ("0.00–4.00") or credits ("2.64 cr").
    out = out.replace(/(^|[^\w§.–-])\d{1,3}\.\d{2,3}(?!\d|\.\d|[–-]|\s*(?:cr\b|credit))/g, '$1—');
  }
  out = out.replace(re(String.raw`(\b[A-Z]{2,5}[ -]?\d{3,5}[A-Z]?) \(${G}\)(?=[\s,;:.)—]|$)`), '$1');
  out = out.replace(re(String.raw`\b([Gg]raded) ${G}(?![\w+\-])(?: \([^)]*\))?`), '$1');
  return out;
}

/** One piece of the page's text with its grades left out (DGS 2026-11-22). */
export function withoutGrades(text: string): string {
  let out = text;
  for (const [pattern, replacement] of GRADE_RULES) out = out.replace(pattern, replacement as string);
  return gradeNets(out);
}

/** Every text and tooltip in the file, its grades left out — but not a
 * handbook quote or the glossary's definitions, which are the rules' own
 * words, not the student's grades. */
export function leaveOutGrades(root: Element): void {
  const doc = root.ownerDocument;
  const policy = '.rule-quote, blockquote, q, details.glossary';
  const walker = doc.createTreeWalker(root, 4 /* NodeFilter.SHOW_TEXT */);
  const nodes: Text[] = [];
  for (let n = walker.nextNode(); n; n = walker.nextNode()) nodes.push(n as Text);
  for (const node of nodes) {
    if (node.parentElement?.closest(policy)) continue;
    const value = node.nodeValue ?? '';
    const next = withoutGrades(value);
    if (next !== value) node.nodeValue = next;
  }
  for (const n of Array.from(root.querySelectorAll('[title], [aria-label]'))) {
    if (n.closest(policy)) continue;
    for (const a of ['title', 'aria-label']) {
      const v = n.getAttribute(a);
      if (v !== null && withoutGrades(v) !== v) n.setAttribute(a, withoutGrades(v));
    }
  }
}

// ---------- the DOM part ----------

/** Turn a copy of part of the page into something to read: every control
 * becomes the words it shows, every button goes, the floating boxes stay in
 * place, and nothing keeps the page's focus or event hooks. `original` is the
 * element `copy` was cloned from — a clone keeps a dropdown's choice only
 * when the choice is in the markup, so each is read off the original. */
export function staticCopy(original: Element, copy: Element): void {
  const doc = copy.ownerDocument;
  const span = (cls: string, text: string): HTMLElement => {
    const s = doc.createElement('span');
    s.className = cls;
    s.textContent = text;
    return s;
  };
  // Dropdowns and boxes, read off the original (same document order).
  const origSelects = Array.from(original.querySelectorAll('select'));
  Array.from(copy.querySelectorAll('select')).forEach((sel, i) => {
    const o = origSelects[i];
    const chosen = o !== undefined && o.value !== '' ? (o.selectedOptions[0]?.textContent ?? '').trim() : '';
    // A dropdown named only for a screen reader (the specialization group's)
    // says what it is, or its choice would stand alone.
    const labelled = sel.closest('label') !== null || (sel.id !== '' && copy.querySelector(`label[for="${sel.id}"]`) !== null);
    const name = labelled ? '' : (sel.getAttribute('aria-label') ?? '').trim();
    sel.replaceWith(span('static-choice', `${name ? `${name}: ` : ''}${chosen || '—'}`));
  });
  const origInputs = Array.from(original.querySelectorAll('input'));
  Array.from(copy.querySelectorAll('input')).forEach((inp, i) => {
    const o = origInputs[i];
    if (inp.type === 'checkbox' || inp.type === 'radio') inp.replaceWith(span('static-tick', o?.checked ? '☑' : '☐'));
    else if (inp.type === 'hidden' || inp.type === 'file') inp.remove();
    else inp.replaceWith(span('static-choice', (o?.value ?? '').trim() || '—'));
  });
  const origAreas = Array.from(original.querySelectorAll('textarea'));
  Array.from(copy.querySelectorAll('textarea')).forEach((t, i) => t.replaceWith(span('static-choice', (origAreas[i]?.value ?? '').trim() || '—')));
  // A section chip keeps its words; its hover panel (fetched handbook text) goes.
  copy.querySelectorAll('.sec-pop').forEach((n) => n.remove());
  copy.querySelectorAll('button.sec-ref').forEach((b) => b.replaceWith(span((b.getAttribute('class') ?? '').replace(/\bsec-ref\b/, '').trim(), b.textContent ?? '')));
  // Everything else that only works on the live page.
  copy.querySelectorAll('button, script, style, template, dialog, .jump-link, .skip-link, .req-problem').forEach((n) => n.remove());
  // The two floating boxes stay where they stand in the report, open.
  for (const n of Array.from(copy.querySelectorAll('.floating, .folded, .next-step-ring, .feeds-hidden'))) n.classList.remove('floating', 'folded', 'next-step-ring', 'feeds-hidden');
  // The course tables' Remove column, and their Grade column (DGS
  // 2026-11-22: "In the 'Print', remove the grades from the html.").
  copy.querySelectorAll('td.cell-remove, td[data-label="Grade"]').forEach((n) => n.remove());
  copy.querySelectorAll('th').forEach((th) => {
    if (['Remove', 'Grade'].includes((th.textContent ?? '').trim()) && th.closest('table.courses')) th.remove();
  });
  for (const n of [copy, ...Array.from(copy.querySelectorAll('*'))]) {
    for (const a of ['data-key', 'tabindex', 'aria-controls', 'aria-expanded', 'contenteditable']) n.removeAttribute(a);
  }
}

/** Links in the finished file: a jump to a card that is in the file stays; a
 * jump to an input the file does not have becomes its words; a link to a
 * page of this site points at the site (the file lives elsewhere). */
export function settleLinks(root: Element, baseUri: string): void {
  const ids = new Set(Array.from(root.querySelectorAll('[id]')).map((n) => n.id));
  for (const a of Array.from(root.querySelectorAll('a[href]'))) {
    const href = a.getAttribute('href') ?? '';
    if (href.startsWith('#')) {
      if (!ids.has(decodeURIComponent(href.slice(1)))) a.replaceWith(...Array.from(a.childNodes));
    } else if (!/^mailto:/i.test(href)) {
      try {
        a.setAttribute('href', new URL(href, baseUri).href);
      } catch {
        a.replaceWith(...Array.from(a.childNodes));
      }
    }
  }
}

/** The page's stylesheets as rule lists — one whose rules cannot be read
 * (another origin's) is left out. */
function pageSheets(doc: Document): ArrayLike<CssRuleLike>[] {
  const out: ArrayLike<CssRuleLike>[] = [];
  for (const sheet of Array.from(doc.styleSheets)) {
    try {
      out.push(sheet.cssRules);
    } catch {
      /* another origin's sheet: not ours to copy */
    }
  }
  return out;
}

/** How long the typefaces may take: they are in the browser's store since the
 * page itself is set in them. Without them the file is made all the same. */
const FACES_MS = 4000;

/** The page's typefaces written into rules that need no file beside the page
 * (2026-12-23): 67 KB of WOFF2, read from this site again, like the page's
 * own script. Empty when they cannot be read. */
async function embeddedFaces(doc: Document): Promise<string> {
  const found: { css: string; url: string }[] = [];
  for (const sheet of Array.from(doc.styleSheets)) {
    let rules: ArrayLike<CssRuleLike>;
    try {
      rules = sheet.cssRules;
    } catch {
      continue; // another origin's sheet
    }
    for (const { cssText } of Array.from(rules)) {
      const file = faceFile(cssText);
      if (file !== undefined) found.push({ css: cssText, url: new URL(file, sheet.href ?? doc.baseURI).href });
    }
  }
  const read = async (f: { css: string; url: string }): Promise<string> => {
    const answer = await fetch(f.url, { cache: 'force-cache' });
    if (!answer.ok) throw new Error(String(answer.status));
    const bytes = new Uint8Array(await answer.arrayBuffer());
    let binary = '';
    for (let i = 0; i < bytes.length; i += 8192) binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
    return faceWithData(f.css, btoa(binary));
  };
  const late = new Promise<never>((_, refuse) => setTimeout(() => refuse(new Error('late')), FACES_MS));
  try {
    return (await Promise.race([Promise.all(found.map(read)), late])).join('\n');
  } catch {
    return '';
  }
}

export interface ResultsPageText {
  title: string;
  heading: string;
  /** Simulation mode's notice, first (D10). */
  simulation?: string;
  /** "Ph.D. (CSE Handbook §4); entered Fall 2025; no prior graduate degree." */
  standing: string;
  earlier?: string;
  checked: string;
  stamp: string;
  coursesHeading: string;
  footer: string;
}

/** Build the file from the page as it is now and hand it to the browser to
 * save. Resolves to the file's name. */
export async function downloadResultsPage(doc: Document, text: ResultsPageText, fileName: string): Promise<string> {
  const body = doc.createElement('div');
  const make = (tag: string, cls: string, ...inside: (Node | string)[]): HTMLElement => {
    const n = doc.createElement(tag);
    if (cls) n.className = cls;
    n.append(...inside);
    return n;
  };
  body.append(
    make(
      'header',
      'results-band',
      make('p', 'results-brand', make('span', '', UNIVERSITY), make('span', 'results-dept', DEPARTMENT)),
      make('h1', '', text.heading),
      // A plan says it is one first (D10): right under the title.
      ...(text.simulation ? [make('p', 'results-simulation', text.simulation)] : []),
      ...(text.earlier ? [make('p', 'results-earlier', text.earlier)] : []),
      make('p', 'results-stamp', text.stamp),
    ),
  );
  // The program in its block, what follows it beside; read out, one sentence.
  const [program, ...rest] = text.standing.split('; ');
  body.append(make('p', 'results-standing', make('strong', 'results-program', program!), ...(rest.length > 0 ? [make('span', 'results-entry', make('span', 'visually-hidden', '; '), rest.join('; '))] : [])));
  body.append(make('p', 'results-checked', text.checked));

  const report = doc.querySelector('#report .audit');
  if (report) {
    const copy = report.cloneNode(true) as Element;
    staticCopy(report, copy);
    // A heading and what follows it are one block on paper: Safari's engine
    // leaves a heading alone at a sheet's end whatever `break-after` says.
    for (const head of Array.from(copy.querySelectorAll('.group-head'))) {
      const block = make('div', 'results-keep');
      head.before(block);
      let next = head.nextElementSibling;
      block.append(head);
      while (next !== null) {
        const row = next;
        next = row.nextElementSibling;
        if (row.classList.contains('group-head')) break;
        block.append(row);
        if (!row.classList.contains('group-intro')) break; // the heading, its sentence, its first row
      }
    }
    body.append(make('div', 'audit-col', copy));
  }

  // The Coursework card's tables, each under its heading, and the key above
  // the first — not its form, its hints or its GPA box.
  const card = doc.getElementById('coursework');
  let last: Element = body;
  if (card) {
    const parts = Array.from(card.querySelectorAll('h3.subhead, p.course-key, table.courses, p.empty')).filter((n) => !n.closest('form, .transcript-preview'));
    if (parts.length > 0) {
      const section = make('section', 'card results-courses', make('h2', '', text.coursesHeading));
      for (const p of parts) {
        const copy = p.cloneNode(true) as Element;
        staticCopy(p, copy);
        section.append(copy);
      }
      body.append(section);
      last = section;
    }
  }
  // Inside the last card, so that paper does not give it a sheet of its own.
  last.append(make('p', 'results-foot', text.footer));
  settleLinks(body, doc.baseURI);
  leaveOutGrades(body);
  const css = fileCss(pageSheets(doc));

  // The page is copied above, at the click; only the typefaces are waited for.
  const html = resultsPageHtml({ title: text.title, css, bodyHtml: body.innerHTML, faces: await embeddedFaces(doc) });
  const blob = new Blob([html], { type: 'text/html' });
  const a = doc.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = fileName;
  a.click();
  URL.revokeObjectURL(a.href);
  return fileName;
}
