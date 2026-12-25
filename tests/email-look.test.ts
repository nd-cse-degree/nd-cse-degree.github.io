// The formatted emails wear the app's look (DGS 2026-12-23: "did you match the
// visual style of those with the current one of app?"): src/ui/email-html.ts
// writes the stylesheet's colours out, since a mail program keeps no
// stylesheet, so a colour changed in style-base.css must be changed there too.
// And a message is only words and boxes: it loads nothing and carries nothing
// a mail program drops.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { audit } from '../src/engine/audit.ts';
import { termLabel } from '../src/engine/term.ts';
import { advisorSummary } from '../src/ui/advisor-summary.ts';
import { BADGE_STYLE, LOOK, htmlDateBlock, htmlHeading, htmlMark, htmlPanel, htmlRequirementBlock } from '../src/ui/email-html.ts';
import { HANDBOOK_URL } from '../src/ui/handbook.ts';
import { creditMeters } from '../src/ui/report.ts';
import { bareHtml, htmlWords } from './helpers/bare-html.ts';
import { gradAdminAll } from './helpers/grad-admin.ts';
import { allScenarios, buildRules } from './helpers.ts';

const css = readFileSync(new URL('../src/style-base.css', import.meta.url), 'utf8');
/** The day value of a token: the first :root block's. */
const token = (name: string): string => {
  const m = new RegExp(`\\n  --${name}: ([^;]+);`).exec(css);
  assert.ok(m, `style-base.css has --${name}`);
  return m[1]!;
};

describe('the emails’ colours are the app’s (email-html.ts, style-base.css)', () => {
  it('each written-out colour is its token’s day value', () => {
    const names: Record<keyof typeof LOOK, string> = {
      navy: 'navy', gold: 'gold', ink: 'ink', muted: 'muted', line: 'line', controlLine: 'control-line', grey: 'grey', ok: 'ok', bad: 'bad', info: 'info',
      warnMark: 'warn-mark', dueMark: 'due-mark', dueBg: 'due-bg', dueInk: 'due-ink', dueLine: 'due-line', badBg: 'bad-bg', alertInk: 'alert-ink', neutralBg: 'neutral-bg',
      navyTint: 'navy-tint', link: 'link', bandText: 'band-text', bandSoft: 'band-soft', bandGold: 'band-gold', panelOk: 'panel-ok', panelWarn: 'panel-warn', panelInfo: 'panel-info', panelBad: 'panel-bad',
    };
    for (const [key, name] of Object.entries(names)) assert.equal(LOOK[key as keyof typeof LOOK], token(name), `${key} is --${name}`);
    assert.deepEqual(Object.keys(names).sort(), Object.keys(LOOK).sort());
    assert.equal(LOOK.navy, token('band'), 'the panel’s ground is the band’s');
  });
  it('the pills too', () => {
    const pill = (bg: string, ink: string): string => `background:${token(bg)};color:${token(ink)}`;
    const { hollow, ...filled } = BADGE_STYLE;
    assert.deepEqual(filled, { green: pill('ok-bg', 'ok'), amber: pill('warn-bg', 'warn'), grey: pill('neutral-bg-2', 'muted'), notmet: pill('neutral-bg-2', 'bad'), red: pill('bad-bg', 'bad'), blue: pill('info-bg', 'info') });
    assert.equal(hollow, `background:#ffffff;color:${token('muted')};border:1px solid ${token('muted')}`, 'what cannot be evaluated is an outline');
  });
  it('an empty bar is the app’s track over its navy, as one colour', () => {
    const [r, g, b, a] = /rgba\((\d+), (\d+), (\d+), ([\d.]+)\)/.exec(token('band-track'))!.slice(1).map(Number) as [number, number, number, number];
    const over = [r, g, b].map((v, i) => Math.round(v * a + parseInt(LOOK.navy.slice(1 + 2 * i, 3 + 2 * i), 16) * (1 - a)).toString(16).padStart(2, '0')).join('');
    assert.match(htmlPanel({ counts: [], meters: [{ label: 'Total credits', value: '0 of 60', share: 0, done: false }] }), new RegExp(`<td width="100%" bgcolor="#${over}"`));
  });
});

describe('the pieces', () => {
  it('a row: the mark of its standing, the title and its section, the pill, then what belongs to it', () => {
    const row = htmlRequirementBlock({ word: 'In progress', color: 'amber', title: 'A <b> title', section: '§4.2', lines: ['9 of 24.'], deadline: { text: 'Due by the end of Spring 2027', alert: 'next' } });
    assert.equal(htmlWords(row), 'A <b> title (§4.2) In progress Deadline next semester: Due by the end of Spring 2027 9 of 24.');
    // A near deadline turns the mark and the pill orange, as on the page.
    assert.ok(row.includes(`border:2px solid ${LOOK.dueMark}`) && row.includes(`background:${LOOK.dueBg};color:${LOOK.dueInk};border:1px solid ${LOOK.dueLine}">In progress`));
    assert.ok(htmlMark('amber').includes(LOOK.warnMark));
    assert.equal(htmlWords(htmlMark('green')), '✓');
    assert.equal(htmlWords(htmlMark('red', 'passed')), '!');
    assert.equal(htmlWords(htmlMark('blue')), '···');
    // Waiting for someone, and due soon: the three dots in the deadline's orange, as on the page.
    assert.ok(htmlMark('blue', 'next').includes(`background:${LOOK.dueMark}`) && htmlWords(htmlMark('blue', 'next')) === '···');
    assert.ok(htmlMark('hollow').includes(`border:2px dashed ${LOOK.grey}`), 'cannot be evaluated: a dashed ring');
    // Near its deadline "In progress" turns orange; "Conditionally met" keeps its blue in the orange line, an outline stays one.
    const badge = (color: 'amber' | 'blue' | 'hollow' | 'notmet') => htmlRequirementBlock({ word: 'X', color, title: 'T', section: '', deadline: { text: 'Due', alert: 'next' } });
    assert.ok(badge('amber').includes(`background:${LOOK.dueBg};color:${LOOK.dueInk};border:1px solid ${LOOK.dueLine}">X`));
    assert.ok(badge('blue').includes(`${BADGE_STYLE.blue};border:1px solid ${LOOK.dueLine}">X`));
    assert.ok(badge('hollow').includes(`${BADGE_STYLE.hollow}">X`));
    // "Not met" keeps its red words on the deadline's orange, and an empty ring for its mark (DGS 2026-12-25).
    assert.ok(badge('notmet').includes(`background:${LOOK.dueBg};color:${LOOK.bad};border:1px solid ${LOOK.dueLine}">X`));
    assert.ok(htmlMark('notmet').includes(`border:2px solid ${LOOK.controlLine}`) && htmlMark('notmet', 'this').includes(`border:2px solid ${LOOK.dueMark}`) && htmlWords(htmlMark('notmet')) === '');
    // An allowance is a meter, not a verdict: grey words, no pill.
    assert.doesNotMatch(htmlRequirementBlock({ word: '3 of 9 used', color: 'grey', title: 'T', section: '', meter: true }), /border-radius:99px/);
    // A part of a requirement stands in, its status a word without a fill: the filled pills count what the score counts.
    const part = htmlRequirementBlock({ word: 'Met', color: 'green', title: 'T', section: '', part: true });
    assert.doesNotMatch(part, /border-radius:99px/);
    assert.match(part, /^<table [^>]*><tr><td width="32" style="width:32px;font-size:0">&nbsp;<\/td>/);
    // A long word stands under the title: at the row's end it left a phone no room for the title.
    const long = bareHtml(htmlRequirementBlock({ word: 'Met if the Graduate School approves', color: 'blue', title: 'T', section: '' }));
    assert.match(long, /<strong>T<\/strong><\/td><\/tr><tr>.*Met if the Graduate School approves/);
    assert.match(bareHtml(htmlRequirementBlock({ word: 'Conditionally met', color: 'blue', title: 'T', section: '' })), /<strong>T<\/strong><\/td><td><span>Conditionally met<\/span><\/td><\/tr><\/table>$/);
  });
  it('a date the page does not check has the calendar and no pill', () => {
    const date = htmlDateBlock({ title: 'Oral Candidacy Exam (OCE)', section: '§4.5', due: 'Due by the end of Spring 2029', lines: ['Passed on 2026-04-14'] });
    assert.equal(htmlWords(date), 'Oral Candidacy Exam (OCE) (§4.5) Due by the end of Spring 2029 Passed on 2026-04-14');
    assert.doesNotMatch(date, /border-radius:99px|border-radius:50%/);
  });
  it('a heading keeps its words, its section set small', () => {
    assert.equal(htmlWords(htmlHeading('Basic requirements — §2.2–2.3')), 'Basic requirements — §2.2–2.3');
    assert.match(htmlHeading('Basic requirements — §2.2–2.3'), />Basic requirements<span style="[^"]*font-size:13px[^"]*"> — §2\.2–2\.3<\/span><\/p>$/);
    assert.doesNotMatch(htmlHeading('Transfer credit to submit — recommended by the DGS'), /<span/, 'a dash that leads to no section stays in the heading');
  });
});

describe('what a message holds, in every scenario', () => {
  const VOID = new Set(['br', 'hr']);
  const messages = allScenarios().flatMap((sc) => {
    const rules = buildRules(sc.rules?.patch);
    const report = audit(sc.student, rules, sc.today);
    const opts = { todayIso: sc.today, entryTerm: termLabel(sc.student.entryTerm), priorStudy: 'No prior graduate degree', gpa: sc.student.gpa };
    const summary = advisorSummary(report, { ...opts, stamp: 'Checked with: x' });
    return [{ at: `${sc.name}: advisor`, report, ...summary }, ...gradAdminAll(report, sc.student, rules, opts).list.map((r) => ({ at: `${sc.name}: ${r.kind}`, report, ...r }))];
  });
  it('no picture, script, stylesheet or address but the handbook’s; every element closed', () => {
    assert.ok(messages.length > 350);
    for (const { at, html } of messages) {
      assert.doesNotMatch(html, /<(?:svg|img|script|style|link|iframe|input|button)\b|url\(|class=|undefined|NaN|\[object/i, at);
      for (const m of html.matchAll(/https?:\/\/[^"<\s)]+/g)) assert.ok(HANDBOOK_URL.replace(/&/g, '&amp;').startsWith(m[0]) || m[0] === HANDBOOK_URL.replace(/&/g, '&amp;'), `${at}: ${m[0]}`);
      const open: string[] = [];
      for (const m of html.matchAll(/<(\/?)([a-z]+)\b[^>]*>/g)) {
        if (VOID.has(m[2]!)) continue;
        if (m[1] === '') open.push(m[2]!);
        else assert.equal(open.pop(), m[2], `${at}: </${m[2]}>`);
      }
      assert.deepEqual(open, [], at);
    }
  });
  it('light words stand only where their ground is set with them, and keep their colour through a paste', () => {
    for (const { at, html } of messages) {
      const panel = new RegExp(`<td bgcolor="${LOOK.navy}" style="background:${LOOK.navy};[^"]*">`).exec(html)?.[0];
      if (html.includes('Regular courses</td>')) assert.ok(panel, at);
      // A paste drops a style that repeats what surrounds it: the navy cell names
      // no text colour, so every piece on it keeps its own (Apple Mail showed the
      // credit figures black on navy otherwise).
      if (panel) assert.doesNotMatch(panel, /[;"]color:/, at);
      assert.match(html, /^<div style="[^"]*color:#222a35;background:#ffffff;/, `${at}: the ink and the ground together`);
      // Nothing but a short status word may refuse to wrap: a phone is narrow.
      for (const m of html.matchAll(/white-space:nowrap[^>]*>((?:<[^>]+>)*)([^<]*)/g)) assert.ok(m[2]!.length <= 18, `${at}: “${m[2]}” cannot wrap`);
    }
  });
  it('the advisor’s message says in both flavours what each row says', () => {
    for (const { at, text, html } of messages.filter((m) => m.at.endsWith(': advisor'))) {
      const words = htmlWords(html);
      for (const m of text.matchAll(/^ +(?:Why: (.+)|\[[A-Z0-9 ]+\] (.+))$/gm)) {
        const said = m[1] ?? m[2]!.replace(/^(Operating Systems|Algorithms|Computer Architecture): /, '$1 '); // an area's row beneath "Core knowledge"
        assert.ok(words.includes(said), `${at}: “${said}”`);
      }
      const counts = /^\d+ of \d+ requirements met.*$/m.exec(text)![0].replace(/ · \d+ deadlines? in this semester or the next/, '').replace(/\.$/, '');
      assert.ok(words.replace(/[●○] /g, '').includes(counts), `${at}: ${counts}`);
    }
  });
  it('“Not met” is in red wherever it stands, and no other word but “Overdue” is (DGS 2026-12-25)', () => {
    const seen = new Map<string, number>();
    for (const { at, html } of messages) {
      for (const [, style, word] of html.matchAll(/<(?:span|strong) style="([^"]*)">([^<]+)</g)) {
        const red = new RegExp(`(?:^|;)color:${LOOK.bad}(?:;|$)`).test(style!);
        assert.equal(red, word === 'Not met' || word === 'Overdue', `${at}: “${word}”`);
        if (red) seen.set(word!, (seen.get(word!) ?? 0) + 1);
      }
    }
    assert.ok((seen.get('Not met') ?? 0) > 500 && (seen.get('Overdue') ?? 0) > 50, JSON.stringify([...seen]));
  });
  it('the credit bars are the page’s', () => {
    for (const { at, report, html } of messages.filter((m) => m.at.endsWith(': advisor'))) {
      const words = htmlWords(html);
      for (const m of creditMeters(report)) assert.ok(words.includes(`${m.label} ${m.value}`), `${at}: ${m.label} ${m.value}`);
    }
  });
});
