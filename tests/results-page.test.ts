// "Print" downloads the results as a web page (DGS 2026-11-22: "When 'Print'
// is clicked, can you generate an HTML page instead of a PDF?" — "1. A
// download; 2. the results only."). The pure parts of src/ui/results-page.ts;
// the copy of the page itself is checked in a real browser
// (scripts/e2e/drive-app.mjs checkResultsPage).
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { RESULTS_PAGE_CSS, deviceDarkRules, deviceDarkSelector, faceFile, faceWithData, fileCss, resultsFileName, resultsPageHtml, type CssRuleLike } from '../src/ui/results-page.ts';

describe('the downloaded results page (DGS 2026-11-22)', () => {
  it('is named like the record file, told apart by "-results.html"', () => {
    assert.equal(resultsFileName('phd', '2026-11-22'), 'cse-degree-audit-phd-2026-11-22-results.html');
    assert.equal(resultsFileName('mscse', '2026-11-22'), 'cse-degree-audit-mscse-2026-11-22-results.html');
    // A plan's file names its semester, as the simulation's record file does.
    assert.equal(resultsFileName('phd', '2027-01-11', { season: 'spring', year: 2027 }), 'cse-degree-audit-phd-simulation-SP27-results.html');
  });

  it('is a whole page that fetches nothing: its styles are in it, and no script', () => {
    const html = resultsPageHtml({ title: 'CSE Graduate Degree Simulation — results, November 22, 2026', css: ':root { --navy: #0c2340; }', bodyHtml: '<p>x</p>' });
    assert.match(html, /^<!doctype html>\n<html lang="en">/);
    assert.match(html, /<meta charset="utf-8">/);
    assert.match(html, /<meta name="viewport" content="width=device-width, initial-scale=1">/);
    assert.match(html, /<style>\n:root \{ --navy: #0c2340; \}\n<\/style>/);
    assert.match(html, /<div id="app" class="results-file">\n<p>x<\/p>\n<\/div>/);
    assert.doesNotMatch(html, /<script|<link|src=/i);
  });

  it('escapes its title, and a stylesheet cannot close its own <style>', () => {
    const html = resultsPageHtml({ title: 'A & <B>', css: 'a::after { content: "</style><script>"; }', bodyHtml: '' });
    assert.match(html, /<title>A &amp; &lt;B&gt;<\/title>/);
    assert.equal(html.match(/<\/style>/g)?.length, 2, 'only the two <style> blocks close');
  });

  it('paints the night colours on a dark device: the theme switch’s rules, re-keyed on prefers-color-scheme', () => {
    assert.equal(deviceDarkSelector(':root[data-theme="dark"]'), ':root:not([data-theme="light"])');
    assert.equal(deviceDarkSelector(':where(html[data-theme="dark"]) a:where(:visited)'), ':where(html:not([data-theme="light"])) a:where(:visited)');
    const style = (selectorText: string, body: string): CssRuleLike => ({ selectorText, cssText: `${selectorText} { ${body} }` });
    const sheet: CssRuleLike[] = [
      style(':root', '--bg: #f4f6f9;'),
      { cssText: '@media screen { :root[data-theme="dark"] { --bg: #091b34; } }', cssRules: [style(':root[data-theme="dark"]', '--bg: #091b34;')] },
      style('.x', 'color: red;'),
    ];
    assert.deepEqual(deviceDarkRules(sheet), ['@media screen {\n:root:not([data-theme="light"]) { --bg: #091b34; }\n}']);
    const css = fileCss([sheet]);
    // Every rule as it was, then the night block for a dark device.
    assert.ok(css.startsWith(':root { --bg: #f4f6f9; }\n@media screen { :root[data-theme="dark"] { --bg: #091b34; } }\n.x { color: red; }\n'));
    assert.ok(css.endsWith('@media (prefers-color-scheme: dark) {\n@media screen {\n:root:not([data-theme="light"]) { --bg: #091b34; }\n}\n}'));
    // A sheet with no night rules adds no block.
    assert.equal(fileCss([[style('.x', 'color: red;')]]), '.x { color: red; }');
  });

  it('carries the app’s two typefaces inside it, never their files’ addresses (2026-12-23)', () => {
    const franklin = `@font-face { font-family: "Libre Franklin"; font-weight: 100 900; src: url("./fonts/libre-franklin.woff2") format("woff2"); unicode-range: U+0000-00FF; }`;
    assert.equal(faceFile(franklin), './fonts/libre-franklin.woff2');
    assert.equal(faceFile("@font-face { font-family: X; src: url('/a/b.woff2'); }"), '/a/b.woff2');
    assert.equal(faceFile('@font-face { font-family: "Lora Wait"; src: local("Georgia Bold"); }'), undefined, 'a face of the device has no file');
    assert.equal(faceFile('@font-face { font-family: X; src: url(data:font/woff2;base64,AAAA); }'), undefined);
    assert.equal(faceFile('.nd-mark { background: url("./images/nd-mark-white.svg"); }'), undefined, 'only a typeface');
    const written = faceWithData(franklin, 'd09GMgAB$&+/');
    assert.equal(written, `@font-face { font-family: "Libre Franklin"; font-weight: 100 900; src: url("data:font/woff2;base64,d09GMgAB$&+/") format("woff2"); unicode-range: U+0000-00FF; }`);
    const html = resultsPageHtml({ title: 't', css: '', bodyHtml: '', faces: written });
    assert.ok(html.includes(`/* Libre Franklin and Lora: SIL Open Font License 1.1 */\n${written}`));
    assert.doesNotMatch(html, /url\((?!["']?data:)/, 'nothing beside the file');
    assert.doesNotMatch(resultsPageHtml({ title: 't', css: '', bodyHtml: '' }), /Open Font License/, 'without them the file is made all the same');
  });

  it('its own rules use the app’s colours, so its night palette repaints them', () => {
    const screen = RESULTS_PAGE_CSS.slice(0, RESULTS_PAGE_CSS.indexOf('@media print'));
    assert.doesNotMatch(screen, /#[0-9a-f]{3,8}\b(?!\.)|rgba?\(/i);
  });

  it('the copied stylesheet leaves out a typeface’s own file, and keeps a face of the device', () => {
    const face: CssRuleLike = { cssText: "@font-face { font-family: Lora; src: url(\"./lora.woff2\"); }" };
    const wait: CssRuleLike = { cssText: '@font-face { font-family: "Lora Wait"; src: local("Georgia Bold"); }' };
    assert.equal(fileCss([[face, wait, { selectorText: '.x', cssText: '.x { font-family: Lora, Georgia, serif; }' }]]), `${wait.cssText}\n.x { font-family: Lora, Georgia, serif; }`);
  });
});

// ---- No grades in the file (DGS 2026-11-22: "The purpose is to ensure those
// HTML files do not show sensitive data like grades. I want to share those
// files with the advisors. In the normal pages, grades should be shown with
// all the information. Such information should be hidden and reworded only in
// the HTML files generated by the 'Print' button.") ----

import { withoutGrades } from '../src/ui/results-page.ts';
import { nextSteps } from '../src/ui/next-steps.ts';
import { allScenarios, buildRules } from './helpers.ts';
import { audit } from '../src/engine/audit.ts';
import { courseCellLines } from '../src/engine/course-lines.ts';
import type { AuditReport, DetailPart, Student, Term } from '../src/engine/types.ts';

/** What a leak looks like, said independently of the rules that remove one. */
const GRADE_TOKEN = /(?<![\w§.+\-–’'])(A-|B\+|B-|C\+|C-|B|C|D|F|S|U|W|V)(?![\w+\-’'])/g;
/** A and I are also an article and a pronoun: a grade only where one stands. */
const A_OR_I = /\((A|I)\)|\bgraded (A|I)\b|(?<![\w’'])(A|I) is (?:below|your own)|\bwith an? (A|I)\b/g;
/** The rules' own words, which name a floor or a minimum, not anyone's grade. */
const RULE_WORDS = [/\b(?:a|the|of|an)\s+B\b/g, /\bB (?:or (?:higher|better|above)|floor|average|minimum)\b/g, /\(B\)/g, /\bgrade of [A-D]\b/g, /\bAppendix A\b/g, /\bU\.S\./g, /\bbelow [BC]\b/g, /\bC- (?:and|or) D\b/g];
function leaks(text: string): string[] {
  const found: string[] = [];
  let rest = text;
  for (const w of RULE_WORDS) rest = rest.replace(w, ' ');
  for (const m of rest.matchAll(GRADE_TOKEN)) found.push(`grade “${m[1]}”`);
  for (const m of text.matchAll(A_OR_I)) found.push(`grade “${m[0]}”`);
  // The I named as a grade: "Have the I in …", "no I grades" (red-team RT-162).
  for (const m of text.matchAll(/\bthe I\b(?!\.)|\bI grades?\b/g)) found.push(`grade “${m[0]}”`);
  for (const m of text.matchAll(/\bIncompletes?\b|\bwithdrawn \(W\)|\baudited \(V\)|\bfailed — earns|\bgraded [A-Z]\b|\bA U\b|\bU grades?\b|pass\/fail|mark “/g)) found.push(`“${m[0]}”`);
  // A figure that ends a sentence ("…: 3.70.") is a figure too (red-team RT-157).
  if (/GPA|grade-point|\baverage\b/i.test(text)) for (const m of text.matchAll(/(?<![\w§.–-])\d{1,3}\.\d{2,3}(?!\d|\.\d|[–-]|\s*(?:cr\b|credit))/g)) found.push(`GPA figure ${m[0]}`);
  return found;
}

/** Every piece of text the page shows of a report: each card's facts and
 * notes, its deadline and status words, each course's lines, the warnings. */
function pageTexts(r: AuditReport): string[] {
  const out: string[] = [...r.warnings];
  const part = (p: DetailPart): string[] =>
    typeof p === 'string' ? [p] : 'note' in p ? [p.note] : 'warn' in p ? [p.warn] : 'check' in p ? [p.check] : 'lead' in p ? [p.lead, ...p.items] : [];
  for (const q of r.requirements) {
    out.push(q.title, ...(q.statusLabel ? [q.statusLabel] : []), ...(q.deadline?.label ? [q.deadline.label] : []));
    for (const p of q.shortDetailParts ?? q.detailParts ?? (q.detail ? [q.detail] : [])) out.push(...part(p));
  }
  for (const l of r.courseLines) out.push(...courseCellLines(l).map((x) => x.text));
  return out;
}

const T = (season: Term['season'], year: number): Term => ({ season, year });
/** A record built to bring every grade sentence the engine has: a B- and a C
 * under the specialization floor, an F, a W, a V, an Incomplete in progress,
 * Incompletes past their deadline in consecutive semesters, research graded U
 * three semesters running, semester GPAs under the probation and dismissal
 * lines, a GPA under 3.0 the program's own courses alone would clear, another
 * university's course read from a mark, one graded S, one Incomplete there, an
 * unrecognized grade, and a graduation semester holding an Incomplete. */
function everyGrade(program: 'phd' | 'mscse'): Student {
  const nd = (courseId: string, term: Term, grade: string, credits = 3) => ({ courseId, credits, term, grade, origin: 'nd' });
  const elsewhere = (courseId: string, grade: string, extra: object = {}) => ({ courseId, credits: 3, term: T('fall', 2023), grade, origin: 'transfer', institution: 'Purdue University', degreeLevel: 'masters', ...extra });
  return {
    schemaVersion: 1,
    program,
    entryTerm: T('fall', 2024),
    gpa: 2.8,
    gpaSource: { basis: 'transcript-graduate', transcriptGpa: 2.8, programGpa: 3.12 },
    termGpas: [
      { term: T('fall', 2024), termGpa: 2.4, cumulativeGpa: 2.4 },
      { term: T('spring', 2025), termGpa: 1.8, cumulativeGpa: 2.1 },
      { term: T('fall', 2025), termGpa: 2.6, cumulativeGpa: 2.3 },
    ],
    priorMs: 'completed',
    graduationTerm: T('fall', 2026),
    milestones: { candidacyAdmitted: '2026-05-01', defensePassed: '2026-10-01', thesisDefensePassed: '2026-10-01' },
    attestations: {},
    courses: [
      nd('CSE 60111', T('fall', 2024), 'B-'),
      nd('CSE 60321', T('fall', 2024), 'C'),
      nd('CSE 60641', T('spring', 2025), 'F'),
      nd('CSE 60770', T('spring', 2025), 'W'),
      nd('CSE 60876', T('fall', 2025), 'V'),
      nd('CSE 60625', T('fall', 2026), 'I'),
      nd('CSE 60647', T('spring', 2025), 'I'),
      nd('CSE 60535', T('fall', 2025), 'I'),
      nd('CSE 98900', T('fall', 2024), 'U', 6),
      nd('CSE 98900', T('spring', 2025), 'U', 6),
      nd('CSE 98900', T('fall', 2025), 'U', 6),
      elsewhere('CS 50300', 'B', { transcriptMark: '85' }),
      elsewhere('CS 50800', 'S'),
      elsewhere('CS 52500', 'I'),
      elsewhere('CS 59000', 'Q'),
    ],
  } as unknown as Student;
}

describe('the results page names no grade (DGS 2026-11-22)', () => {
  it('rewords each sentence that names a grade, a mark or a GPA', () => {
    const cases: [string, string][] = [
      ['specialization course (§4.4.2): not counted — B- is below the B floor', 'specialization course (§4.4.2): not counted — its grade is below the B floor'],
      ['CSE 60111 (B-) is below the B floor — retake it or take another course (§4.4.2)', 'CSE 60111’s grade is below the B floor — retake it or take another course (§4.4.2)'],
      ['CSE 60111 (B-), CSE 60321 (C) are below the B floor — retake them or take another course (§4.4.2)', 'CSE 60111, CSE 60321: grades below the B floor — retake them or take another course (§4.4.2)'],
      ['Cumulative GPA 3.50 meets the 3.0 minimum', 'Cumulative GPA meets the 3.0 minimum'],
      ['Cumulative GPA 2.996 is below the 3.0 minimum', 'Cumulative GPA is below the 3.0 minimum'],
      // As the card prints it, with its full stop (red-team RT-157: the stop hid the figure from the rule).
      ['Cumulative GPA 3.85.', 'Cumulative GPA.'],
      ['Your transcript shows a semester GPA below 2.0 (Fall 2025: 1.80, Spring 2026: 1.905).', 'Your transcript shows a semester GPA below 2.0 (Fall 2025, Spring 2026).'],
      ['Its grade-point average reads 3.333.', 'Its grade-point average reads —.'],
      // …and what is not a figure stays: a threshold, a range, credits, a section.
      ['The minimum GPA is 3.0.', 'The minimum GPA is 3.0.'],
      ['GPA on the 0.00–4.00 scale.', 'GPA on the 0.00–4.00 scale.'],
      ['GPA: 2.64 cr counted (§2.2).', 'GPA: 2.64 cr counted (§2.2).'],
      ['Your transcript shows a semester GPA below 2.0 (Fall 2025: 1.80) — the Academic Code lists this as a ground for dismissal', 'Your transcript shows a semester GPA below 2.0 (Fall 2025) — the Academic Code lists this as a ground for dismissal'],
      ['not counted — withdrawn (W) — earns no credit; it still counts as a registration for that semester’s full-time status (Academic Code §3.3)', 'not counted — earns no credit; it still counts as a registration for that semester’s full-time status (Academic Code §3.3)'],
      ['failed — earns no credit (DGS decision 2026-08-31)', 'not counted — earns no credit (DGS decision 2026-08-31)'],
      ['B is your own reading of the transcript’s mark “85” — the DGS checks it against the B that §5.2 requires', 'the grade here is your own reading of the transcript’s mark — the DGS checks it against the B that §5.2 requires'],
      ['A U in research in two consecutive semesters (Fall 2024, Spring 2025) — a Graduate School probation trigger (Academic Code §5.7.3)', 'Research not passed in two consecutive semesters (Fall 2024, Spring 2025) — a Graduate School probation trigger (Academic Code §5.7.3)'],
      ['Spring 2025: every course withdrawn — not counted as residence', 'Spring 2025: no course that counts — not counted as residence'],
      ['Your cumulative GPA is 2.80, below the 3.0 the award needs (§2.2)', 'Your cumulative GPA is below the 3.0 the award needs (§2.2)'],
      // next-steps.ts, an I in the graduation semester (red-team RT-162): the
      // step the file kept word for word, with one course and with two.
      ['Have the I in CSE 60876 made final before your degree is conferred — the Graduate School confers it only with no I grades in Fall 2026, the semester you graduate; otherwise move your graduation semester (DGS Handbook §3.23.1).', 'Have the grade in CSE 60876 made final before your degree is conferred — the Graduate School confers it only once every grade in Fall 2026 is final, the semester you graduate; otherwise move your graduation semester (DGS Handbook §3.23.1).'],
      ['Have the I in CSE 60625, CSE 60884 made final before your degree is conferred — the Graduate School confers it only with no I grades in Spring 2027, the semester you graduate; otherwise move your graduation semester (DGS Handbook §3.23.1).', 'Have the grades in CSE 60625, CSE 60884 made final before your degree is conferred — the Graduate School confers it only once every grade in Spring 2027 is final, the semester you graduate; otherwise move your graduation semester (DGS Handbook §3.23.1).'],
      // …and the course line's "in it" still ends where it did: a wider
      // pattern would carry "is final" into the section number.
      ['Fall 2026 is your graduation semester, and the degree is conferred only with no I grades in it (DGS Handbook §3.23.1)', 'Fall 2026 is your graduation semester, and the degree is conferred only once every grade in it is final (DGS Handbook §3.23.1)'],
    ];
    for (const [page, file] of cases) assert.equal(withoutGrades(page), file);
  });

  it('leaves the rules’ own words, credits and section numbers alone', () => {
    for (const text of [
      '3 distinct groups and 3 courses with a grade of B or higher are required (§4.4.2).',
      'Continuation in a CSE graduate degree program … require maintenance of at least a 3.0 (B) cumulative GPA.',
      'counts toward regular courses (2.64 cr); counted as 2.64 ND credits converted from the quarter system at 0.66 (transcript shows 4; §5.2)',
      'A cumulative GPA of 3.0 or better (§2.2; Academic Code §6.2.9; DGS Handbook §3.22.3)',
      'Cumulative GPA of at least 3.0',
      'counts toward regular courses (3 cr)',
    ])
      assert.equal(withoutGrades(text), text);
  });

  it('the made-up record brings every grade sentence, and none survives', () => {
    for (const program of ['phd', 'mscse'] as const) {
      const texts = pageTexts(audit(everyGrade(program), buildRules(), '2026-11-22'));
      const all = texts.join('\n');
      // Proof the record reaches the sentences (the page shows them all).
      const expected =
        program === 'phd'
          ? ['is below the B floor', 'withdrawn (W)', 'audited (V)', 'failed — earns no credit', 'Incomplete (I)', 'graded I (Incomplete)', 'graded S (pass/fail)', 'mark “85”', 'A U in research', 'Cumulative GPA 2.80', 'semester GPA below', 'courses alone average 3.12', "grade 'Q'"]
          : ['withdrawn (W)', 'audited (V)', 'failed — earns no credit', 'Incomplete (I)', 'Cumulative GPA 2.80'];
      for (const e of expected) assert.ok(all.includes(e), `${program}: the record should bring “${e}”`);
      // The record's older dates (an admission, a defense below the GPA
      // minimum) bring no sentence with the student's GPA in it any more: the
      // steps after the coursework are dates the page does not check (DGS 2026-12-19).
      assert.doesNotMatch(all, /You show an? \d|or better: \d/, program);
      const leaked = texts.map((t) => ({ t, l: leaks(withoutGrades(t)) })).filter((x) => x.l.length > 0);
      assert.deepEqual(leaked, [], `${program}: grades left in the file`);
    }
  });

  it('every scenario’s page text, with its grades left out, names none', () => {
    const leaked: string[] = [];
    for (const sc of allScenarios()) {
      const r = audit(sc.student, buildRules(sc.rules?.patch), sc.today);
      // As the page prints each one: a card's fact ends with a full stop
      // (report.ts sentence), which hid "…: 3.70." from the rule (RT-157).
      // The file is the report column with its Next steps box (DECISIONS
      // 2026-11-22, row 73), so the steps are scanned too (red-team RT-162).
      const steps = nextSteps({ report: r, student: sc.student, review: { unlisted: 0, caseByCase: 0 } }).map((s) => s.text);
      for (const t of [...pageTexts(r), ...steps].flatMap((x) => [x, /[.!?]$/.test(x) ? x : `${x}.`])) {
        const l = leaks(withoutGrades(t));
        if (l.length > 0) leaked.push(`${sc.name}: ${l.join(', ')} — ${withoutGrades(t).slice(0, 160)}`);
      }
    }
    assert.deepEqual(leaked, []);
  });
});
