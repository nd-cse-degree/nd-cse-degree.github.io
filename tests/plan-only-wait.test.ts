// A dual-degree course whose only wait is the Graduate School's approval of
// the plan of study (DGS Handbook §2.9) is said to wait for the Graduate
// School everywhere (red-team RT-173, 2026-12-10): its own line, the fold
// titles and the approvals card already did (DECISIONS 2026-10-11, P4-ac-5),
// but the sentence under the score said "waiting for the DGS", and so did the
// mark of the admission card's regular-credit condition.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { audit } from '../src/engine/audit.ts';
import type { ConditionMark, DetailPart, Student } from '../src/engine/types.ts';
import { conditionWord } from '../src/ui/marks.ts';
import { courseworkSentence } from '../src/ui/next-steps.ts';
import { buildRules, loadScenario } from './helpers.ts';

const scenario = loadScenario('phd-dual-degree-plan-pending-candidacy');
const rules = buildRules(scenario.rules.patch);
const run = (student: Student) => audit(student, rules, scenario.today!);

/** Each condition of a card with its mark, from either detail form. */
function marked(parts: DetailPart[] | undefined): [string, ConditionMark][] {
  const out: [string, ConditionMark][] = [];
  for (const p of parts ?? []) {
    if (typeof p !== 'object') continue;
    if ('check' in p) out.push([p.check, p.mark]);
    else if ('items' in p && p.marks) p.items.forEach((t, i) => p.marks![i] && out.push([t, p.marks![i]!]));
  }
  return out;
}

describe('a wait for the plan of study names the Graduate School (RT-173)', () => {
  it('the sentence under the score names the Graduate School for the shared course', () => {
    const sentence = courseworkSentence(run(scenario.student as Student), [], '2030-01-01') ?? '';
    assert.ok(sentence.includes('1 is waiting for the Graduate School (CSE 60641)'), sentence);
    assert.ok(!sentence.includes('waiting for the DGS'), sentence);
  });

  it('a course the DGS decides beside it is still waiting for the DGS', () => {
    const s = structuredClone(scenario.student) as Student;
    s.courses.push({ courseId: 'CSE 60999', title: 'Invented Topics', credits: 3, term: { season: 'spring', year: 2026 }, grade: 'A', origin: 'nd' });
    const sentence = courseworkSentence(run(s), [], '2030-01-01') ?? '';
    assert.ok(sentence.includes('1 is waiting for the DGS (CSE 60999), 1 is waiting for the Graduate School (CSE 60641)'), sentence);
  });

  // The exam's coursework facts are on the Oral Candidacy Exam's date line
  // since 2026-12-19 (the admission's card until then).
  it('the exam’s line marks the regular-credit condition as waiting for the Graduate School', () => {
    const card = run(scenario.student as Student).requirements.find((r) => r.id === 'phd.candidacy')!;
    const regular = marked(card.detailParts).find(([t]) => t.startsWith('Regular-course credits'));
    assert.ok(regular, JSON.stringify(card.detailParts));
    assert.equal(regular![1], 'waiting_graduate_school');
    assert.equal(conditionWord(regular![1]), 'waiting for the Graduate School');
  });

  it('the mark words name who decides, and a DGS wait reads as before', () => {
    assert.equal(conditionWord('waiting'), 'waiting for the DGS');
    assert.equal(conditionWord('waiting_both'), 'waiting for the DGS and the Graduate School');
  });
});
