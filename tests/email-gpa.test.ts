// The GPA in the two generated emails (policy review round 3, P3-cse-1-2-1;
// DGS 2026-10-06: "Apply the suggested handling"). The §2.2 card prints the
// entered GPA to at least two decimals without rounding past the minimum
// (DECISIONS 2026-10-03: 2.996 stays 2.996), but the advisor summary and the
// Grad Admin request printed it with two decimals — "cumulative GPA 3.00" for
// a 2.996 that does not meet CSE §2.2's 3.0. Both now use the card's gpaText.
// (One request per errand since 2026-12-19: a request's record block carries
// the GPA, and the master's request the §2.2 row itself — the record here has
// a transfer to request, and the row is read as a request prints it.)
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { audit } from '../src/engine/audit.ts';
import { gpaText } from '../src/engine/requirements/shared.ts';
import type { Student } from '../src/engine/types.ts';
import { advisorSummary } from '../src/ui/advisor-summary.ts';
import { allTables, gradAdminAll } from './helpers/grad-admin.ts';
import { bareHtml } from './helpers/bare-html.ts';
import { buildRules } from './helpers.ts';
import { ndCourse, phdStudent, transferCourse } from './helpers/student.ts';

const rules = buildRules();
const TODAY = '2026-10-06';
const student = (gpa: number): Student =>
  phdStudent({
    entryTerm: { season: 'fall', year: 2025 }, bachelorsAwarded: { season: 'spring', year: 2022 }, priorMs: 'completed', gpa,
    // CS 50300 (Purdue): `yes` in the fixture's course rules — a credit transfer to request.
    courses: [ndCourse('CSE 60641', { term: { season: 'fall', year: 2025 } }), transferCourse('CS 50300', 'Operating Systems', { degreeLevel: 'masters' })],
  });

describe('the emails print the GPA as the §2.2 card does', () => {
  for (const [gpa, shown] of [
    [2.996, '2.996'],
    [2.9, '2.90'],
    [3.5, '3.50'],
    [3.456, '3.456'],
  ] as const) {
    it(`${gpa} prints as ${shown} in both emails, text and HTML`, () => {
      const s = student(gpa);
      const report = audit(s, rules, TODAY);
      const opts = { todayIso: TODAY, entryTerm: 'Fall 2025', priorStudy: 'None', gpa };
      const advisor = advisorSummary(report, opts);
      const grad = gradAdminAll(report, s, rules, opts).requests.transfer;
      assert.ok(grad !== undefined, 'the credit transfer request is built');
      // The §2.2 row as a request prints it (the master's request carries it).
      const row = allTables(report, s, rules).rows.find((t) => t.id === 'shared.gpa')!.lines.join(' ');
      for (const [name, body, phrase] of [
        ['advisor text', advisor.text, `cumulative GPA ${shown}`],
        ['advisor html', advisor.html, `cumulative GPA ${shown}`],
        ['grad admin text', grad.text, `\n- GPA: ${shown}\n`],
        ['grad admin html', bareHtml(grad.html), `<li>GPA: ${shown}</li>`],
        ['the request’s §2.2 row', row, `cumulative GPA ${shown}.`],
      ] as const) {
        assert.ok(body.includes(phrase), `${name} should say “${phrase.trim()}”`);
        if (gpa === 2.996) assert.ok(!/GPA:?\s*3\.00\b|cumulative GPA 3\.00\b|>3\.00</.test(body), `${name} must never round 2.996 up to 3.00`);
      }
    });
  }
  it('the §2.2 card agrees: 2.996 is below the minimum', () => {
    const card = audit(student(2.996), rules, TODAY).requirements.find((r) => r.id === 'shared.gpa')!;
    assert.equal(card.status, 'unmet');
    assert.match(card.detail, /Cumulative GPA 2\.996 is below the 3\.0 minimum/);
  });
});

// toFixed(3) rounded at the fourth decimal, so a GPA typed just under 3.0 with
// four or more decimals printed "3.00" in the sentence that says it is below
// 3.0 (red-team RT-017, 2026-12-10). The figure is cut, never rounded.
describe('a GPA with four or more decimals is cut at the third, never rounded up', () => {
  for (const [gpa, shown] of [
    [2.9996, '2.999'],
    [2.99951, '2.999'],
    [2.9999999, '2.999'],
    [2.999999999999, '2.999'],
    [2.9995, '2.999'],
    [3.9996, '3.999'],
    [4, '4.00'],
    [0, '0.00'],
    [3, '3.00'],
    [3.1, '3.10'],
  ] as const)
    it(`${gpa} prints as ${shown}`, () => assert.equal(gpaText(gpa), shown));
  it('a record with GPA 2.9997: the card and the advisor summary never say 3.00', () => {
    const s = student(2.9997);
    const report = audit(s, rules, TODAY);
    const card = report.requirements.find((r) => r.id === 'shared.gpa')!;
    assert.doesNotMatch(card.detail, /3\.00 is below/);
    assert.match(card.detail, /Cumulative GPA 2\.999 is below the 3\.0 minimum/);
    const advisor = advisorSummary(report, { todayIso: TODAY, entryTerm: 'Fall 2025', priorStudy: 'None', gpa: 2.9997 });
    assert.ok(!advisor.text.includes('cumulative GPA 3.00'), 'the advisor summary must not say “cumulative GPA 3.00”');
    assert.ok(advisor.text.includes('cumulative GPA 2.999'));
  });
});
