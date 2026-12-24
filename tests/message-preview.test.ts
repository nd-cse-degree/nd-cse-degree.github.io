// The copied message drawn in its window as it will look once pasted
// (src/ui/message-preview.ts, 2026-12-23). The page never hands a string to
// innerHTML, so the message is read into tags and words here; what matters is
// that nothing of a real message is lost on the way, and that nothing but the
// few tags a message is made of can come out — whatever a student typed.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { audit } from '../src/engine/audit.ts';
import { classify } from '../src/engine/allocate.ts';
import { coursesNeedingDgsReviewFor } from '../src/engine/review.ts';
import { termLabel } from '../src/engine/term.ts';
import { advisorSummary } from '../src/ui/advisor-summary.ts';
import { readMessage, type MessagePart } from '../src/ui/message-preview.ts';
import { buildCombinedReviewRequest, reviewRequestCourses } from '../src/ui/review-request.ts';
import { htmlWords } from './helpers/bare-html.ts';
import { gradAdminAll } from './helpers/grad-admin.ts';
import { allScenarios, buildRules } from './helpers.ts';

/** Every element of the tree, and its words in reading order. */
const elements = (parts: readonly MessagePart[]): Exclude<MessagePart, string>[] => parts.flatMap((p) => (typeof p === 'string' ? [] : [p, ...elements(p.parts)]));
const BREAKS = new Set(['p', 'br', 'li', 'div', 'tr', 'td', 'th', 'hr']);
const words = (parts: readonly MessagePart[]): string => parts.map((p) => (typeof p === 'string' ? p : words(p.parts) + (BREAKS.has(p.tag) ? ' ' : ''))).join('');
const flat = (s: string): string => s.replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();

const messages = allScenarios().flatMap((sc) => {
  const rules = buildRules(sc.rules?.patch);
  const report = audit(sc.student, rules, sc.today);
  const opts = { todayIso: sc.today, entryTerm: termLabel(sc.student.entryTerm), priorStudy: 'No prior graduate degree', gpa: sc.student.gpa };
  const pending = coursesNeedingDgsReviewFor(classify(sc.student, rules, sc.today).classified, sc.student, rules.parameters);
  return [
    { at: `${sc.name}: advisor`, html: advisorSummary(report, opts).html },
    ...gradAdminAll(report, sc.student, rules, opts).list.map((r) => ({ at: `${sc.name}: ${r.kind}`, html: r.html })),
    ...(pending.length > 0 ? [{ at: `${sc.name}: review`, html: buildCombinedReviewRequest({ priorStudy: opts.priorStudy, ...reviewRequestCourses(pending, () => undefined), notes: report.reviewFlags ?? [] }).html }] : []),
  ];
});

describe('the copied message in its window (message-preview.ts)', () => {
  it('nothing of a message is lost: every word, every element, every attribute', () => {
    assert.ok(messages.some((m) => m.at.endsWith(': review')) && messages.some((m) => m.at.endsWith(': transfer')));
    for (const { at, html } of messages) {
      const tree = readMessage(html);
      assert.equal(flat(words(tree)), htmlWords(html), at);
      const all = elements(tree);
      assert.equal(all.length, (html.match(/<[a-z]/g) ?? []).length, `${at}: elements`);
      assert.equal(all.reduce((n, e) => n + Object.keys(e.attributes).length, 0), (html.match(/ [a-z-]+="[^"]*"(?=[^<]*>)/g) ?? []).length, `${at}: attributes`);
    }
  });
  it('what a student typed stays words', () => {
    const typed = '<img src="x" onerror="alert(1)"> & <b>bold</b> "quoted"';
    const escaped = typed.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    assert.deepEqual(readMessage(`<p>${escaped}</p>`), [{ tag: 'p', attributes: {}, parts: [typed] }]);
  });
  it('a tag, an attribute or an address that is not a message’s is left out, its words kept', () => {
    const tree = readMessage('<p onclick="x()" style="color:#222a35">a<script>b</script><img src="c"><a href="javascript:d()">e</a><a href="https://example.edu/?q=1&amp;r=2">f</a></p></div>g < h');
    assert.deepEqual(elements(tree).map((e) => [e.tag, e.attributes]), [['p', { style: 'color:#222a35' }], ['a', {}], ['a', { href: 'https://example.edu/?q=1&r=2' }]]);
    assert.equal(words(tree), 'abef g < h');
  });
  it('character references are read as the characters they name', () => {
    assert.deepEqual(readMessage('&#10003;&nbsp;&middot;&#9679;&amp;amp;&unknown;'), ['✓\u00a0·●&amp;&unknown;']);
  });
});
