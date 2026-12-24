// The request buttons' emails load at the click (DGS 2026-12-24: "make the app
// and the course site more lightweight"): the page shows what a request holds
// from request-items.ts at every render, and request-emails.ts builds the email
// from the same record once its button is clicked. Over every scenario: a
// button that is active has an email and an inactive one has none; the email is
// the builders' own, word for word; and nothing the page loads at start brings
// the builders back into the first download.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { describe, it } from 'node:test';
import { classify } from '../src/engine/allocate.ts';
import { audit } from '../src/engine/audit.ts';
import { coursesNeedingDgsReviewFor } from '../src/engine/review.ts';
import { termLabel } from '../src/engine/term.ts';
import { gradAdminRequests } from '../src/ui/grad-admin-request.ts';
import { priorStudyLabel, programHistory } from '../src/ui/program-history.ts';
import { requestMessage, type ShownRecord } from '../src/ui/request-emails.ts';
import { GRAD_ADMIN_REQUEST_KINDS, requestItems, reviewNotes } from '../src/ui/request-items.ts';
import { checkedWithLine, resultStamp } from '../src/ui/stamp.ts';
import { allScenarios, buildRules, type ScenarioFile } from './helpers.ts';

/** What app.ts renderPage keeps of a render. */
const shownOf = (sc: ScenarioFile): ShownRecord => {
  const rules = buildRules(sc.rules.patch);
  const report = audit(sc.student, rules, sc.today);
  const { classified } = classify(sc.student, rules, sc.today);
  return { student: sc.student, rules, report, classified, pending: coursesNeedingDgsReviewFor(classified, sc.student, rules.parameters), todayIso: sc.today, stamp: resultStamp(rules, { commit: 'abc1234', date: '2026-12-24', modified: false }) };
};

describe('a request’s button and its email, over every scenario', () => {
  const seen = { review: 0, transfer: 0, qualifier: 0, masters: 0 };
  it('the Grad Admin card’s active buttons have an email, the builder’s own; the inactive ones none', () => {
    for (const sc of allScenarios()) {
      const shown = shownOf(sc);
      const { student: s, rules, report, classified, stamp } = shown;
      const items = requestItems(report, s, rules, classified, sc.today);
      const { requests } = gradAdminRequests(report, s, rules, { todayIso: sc.today, entryTerm: termLabel(s.entryTerm), priorStudy: priorStudyLabel(s), gpa: s.gpa, history: programHistory(s), stamp: checkedWithLine(stamp) }, classified);
      for (const kind of GRAD_ADMIN_REQUEST_KINDS) {
        const m = requestMessage({ kind, what: 'This request', key: `gradadmin.${kind}` }, shown);
        assert.equal(m !== undefined, items.ready[kind], `${sc.name}: ${kind}`);
        assert.equal(items.lines[kind].length > 0 || !items.ready[kind], true, `${sc.name}: a ready request says on the card what it asks for`);
        if (m === undefined) continue;
        seen[kind] += 1;
        assert.deepEqual({ subject: m.subject, text: m.text, html: m.html }, { subject: requests[kind]!.subject, text: requests[kind]!.text, html: requests[kind]!.html }, sc.name);
        assert.equal(m.returnFocusKey, `gradadmin.${kind}`);
        assert.equal(m.what, 'This request');
        assert.equal(m.steps!.filter((step) => step.highlight).length, 1, 'one marked step: every transcript');
        assert.equal(m.steps!.length, kind === 'transfer' ? 3 : 2, 'the official transcript is asked for with transfer credit only');
      }
    }
  });
  it('the review request’s button is active for a course or a note, and its email holds them', () => {
    for (const sc of allScenarios()) {
      const shown = shownOf(sc);
      const m = requestMessage({ kind: 'review', what: 'Review request', key: 'review.copy' }, shown);
      const notes = reviewNotes(shown.report);
      assert.equal(m !== undefined, shown.pending.length > 0 || notes.length > 0, sc.name);
      if (m === undefined) continue;
      seen.review += 1;
      for (const n of notes) assert.ok(m.text.includes(`Please also check: ${n}`), `${sc.name}: ${n}`);
      for (const p of shown.pending) assert.ok(m.text.includes(p.course.entry.courseId), `${sc.name}: ${p.course.entry.courseId}`);
      assert.ok(m.text.trimEnd().endsWith(checkedWithLine(shown.stamp)), sc.name);
    }
  });
  it('…each of the four in several scenarios', () => assert.ok(Object.values(seen).every((n) => n > 5), JSON.stringify(seen)));
});

describe('what loads at a click stays out of the first download', () => {
  // The modules a page's script reaches without a click: every import that is
  // not a type and not an `import()`. One of the files below among them is in
  // every visitor's first load again (npm run bundle-report shows the size).
  const src = join(import.meta.dirname, '..', 'src');
  const staticImports = (file: string): string[] => {
    const text = readFileSync(file, 'utf8');
    const out: string[] = [];
    for (const m of text.matchAll(/^(?:import|export)\s+(type\s+)?(?:([^'";]*?)\s+from\s+)?'(\.[^']+\.ts)';/gm)) {
      const names = /^\{([\s\S]*)\}$/.exec((m[2] ?? '').trim())?.[1];
      const typesOnly = m[1] !== undefined || (names !== undefined && names.split(',').map((n) => n.trim()).filter((n) => n !== '').every((n) => n.startsWith('type ')));
      if (!typesOnly) out.push(join(dirname(file), m[3]!));
    }
    return out;
  };
  const reached = (entry: string): Map<string, string> => {
    const from = new Map([[entry, '']]);
    for (const file of from.keys()) for (const next of staticImports(file)) if (!from.has(next)) from.set(next, file);
    return from;
  };
  const AT_A_CLICK = ['request-emails.ts', 'grad-admin-request.ts', 'review-request.ts', 'advisor-summary.ts', 'copy-dialog.ts', 'message-preview.ts', 'email-html.ts', 'email-why.ts', 'results-page.ts'];
  it('the self-check reaches none of the emails’ files, the copy window or Print’s file without a click', () => {
    const from = reached(join(src, 'main.ts'));
    assert.ok(from.has(join(src, 'ui', 'app.ts')) && from.has(join(src, 'ui', 'request-items.ts')) && from.has(join(src, 'ui', 'words.ts')), 'the walk follows the page’s own imports');
    for (const name of AT_A_CLICK) {
      const at = from.get(join(src, 'ui', name));
      assert.equal(at === undefined ? undefined : relative(src, at), undefined, `src/ui/${name} is in the first download again, through this file: import what the page needs of it from words.ts, dialogs.ts or request-items.ts, or load it at the click`);
    }
  });
  it('…and app.ts loads them there', () => {
    const app = readFileSync(join(src, 'ui', 'app.ts'), 'utf8');
    assert.match(app, /Promise\.all\(\[import\('\.\/request-emails\.ts'\), import\('\.\/copy-dialog\.ts'\)\]\)/);
    assert.match(app, /Promise\.all\(\[import\('\.\/advisor-summary\.ts'\), import\('\.\/copy-dialog\.ts'\)\]\)/);
  });
});
