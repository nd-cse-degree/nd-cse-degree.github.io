// The request that has the Grad Admin record the qualifier lists the
// specialization as the core knowledge: a line per group, with the course in
// it (DGS 2026-12-28: "expand this to three categories and show which course
// satisfy which category, just like the core knowledge"). Until then one line,
// "Three specialization courses from three distinct groups, each B or higher",
// named the courses — up to five — and not their groups.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { audit } from '../src/engine/audit.ts';
import { compareTerm } from '../src/engine/term.ts';
import type { CourseEntry, RequirementResult, Student, Term } from '../src/engine/types.ts';
import { gradAdminAll } from './helpers/grad-admin.ts';
import { ndCourse, phdStudent } from './helpers/student.ts';
import { allScenarios, buildRules, type RulesPatch } from './helpers.ts';

const TODAY = '2028-06-10';
const fall = (year: number): Term => ({ season: 'fall', year });
const spring = (year: number): Term => ({ season: 'spring', year });
/** The three core areas at Notre Dame, one a semester: Algorithms, Systems and Software, Architecture. */
const CORE = [ndCourse('CSE 60111', { term: fall(2026) }), ndCourse('CSE 60641', { term: spring(2027) }), ndCourse('CSE 60321', { term: fall(2027) })];
const record = (courses: Student['courses'], extra: Partial<Student> = {}): Student => phdStudent({ entryTerm: fall(2026), gpa: 3.7, courses, ...extra });
const specialization = (s: Student, patch?: RulesPatch): RequirementResult => audit(s, buildRules(patch), TODAY).requirements.find((r) => r.id === 'phd.qualifier.categories')!;
const groups = (r: RequirementResult): string[] | undefined => r.groupsMet?.map((g) => `${g.group}: ${g.courseIds.join(', ')}`);
const email = (s: Student, patch?: RulesPatch) => {
  const rules = buildRules(patch);
  return gradAdminAll(audit(s, rules, TODAY), s, rules, { todayIso: TODAY, entryTerm: 'Fall 2026', priorStudy: 'None' }).requests.qualifier!;
};
/** The email's specialization lines: the heading, then what satisfies it. */
const lines = (text: string): string[] => [...text.matchAll(/^\[(\w+)\] (Specialization[^\n]*)\n {4}Evidence: ([^\n]+)$/gm)].map((m) => `${m[1]} ${m[2]} — ${m[3]}`);

describe('the qualifier request: the specialization group by group (DGS 2026-12-28)', () => {
  it('a line per group with its course, as the core knowledge has per area; the course table names the group too', () => {
    const { text, html } = email(record(CORE));
    assert.deepEqual(lines(text), [
      'MET Specialization: Algorithms — CSE 60111 (in the course table above).',
      'MET Specialization: Architecture — CSE 60321 (in the course table above).',
      'MET Specialization: Systems and Software — CSE 60641 (in the course table above).',
    ]);
    assert.doesNotMatch(text + html, /distinct groups|Specialization \(\d groups\)/, 'the one line it was');
    assert.match(text, /\nCSE 60641\t[^\n]*; Core: OS; Specialization: Sys\/Soft\t/);
    // Drawn as the core areas are: the same row, the same small "Met" at its end.
    const row = (title: string): string => {
      const at = html.indexOf(`<strong style="font-size:16px;line-height:1.4">${title}</strong>`);
      assert.notEqual(at, -1, `no row for ${title}`);
      return html.slice(html.lastIndexOf('<table', at), html.indexOf('</table>', at)).replaceAll(title, 'TITLE');
    };
    assert.equal(row('Specialization: Algorithms'), row('Core knowledge: Algorithms'));
    assert.equal(row('Specialization: Systems and Software'), row('Core knowledge: Operating Systems'));
  });

  it('more groups than the requirement asks for: the three completed first', () => {
    const more = record([...CORE, ndCourse('CSE 60427', { term: spring(2028) }), ndCourse('CSE 60535', { term: spring(2028) })]);
    const r = specialization(more);
    assert.equal(r.satisfiedBy?.length, 5, 'the card counts all five');
    assert.deepEqual(groups(r), ['alg: CSE 60111', 'arch: CSE 60321', 'sys: CSE 60641']);
    assert.equal(lines(email(more).text).length, 3);
    // The other way round in time, the other way round in the email.
    const later = record([ndCourse('CSE 60427', { term: fall(2026) }), ndCourse('CSE 60535', { term: fall(2026) }), ...CORE.map((c, i) => ({ ...c, term: [spring(2027), fall(2027), spring(2028)][i]! }))]);
    assert.deepEqual(groups(specialization(later)), ['alg: CSE 60111', 'hcc: CSE 60427', 'dsai: CSE 60535']);
  });

  it('a course that may fill several groups is named under the one the card counts it for', () => {
    const chosen = (assignedGroup: CourseEntry['assignedGroup']) => record([...CORE.slice(0, 2), ndCourse('CSE 60876', { term: spring(2028), assignedGroup })]);
    assert.deepEqual(groups(specialization(chosen('dsai'))), ['alg: CSE 60111', 'dsai: CSE 60876', 'sys: CSE 60641']);
    // A pick that would cost a group is set aside for the count (DGS 2026-09-12).
    const aside = specialization(chosen('alg'));
    assert.equal(aside.status, 'met');
    assert.equal(aside.groupsMet!.length, 3);
    assert.equal(aside.groupsMet!.find((g) => g.courseIds.includes('CSE 60876'))!.group, aside.placedIn!['CSE 60876']);
    assert.notEqual(aside.placedIn!['CSE 60876'], 'alg');
  });

  it('the sheet’s own numbers: three courses from two groups are two lines with three courses', () => {
    const s = record([...CORE.slice(0, 2), ndCourse('CSE 60770', { term: fall(2027) }), ndCourse('CSE 60535', { term: spring(2028) })]);
    const patch: RulesPatch = { parameters: { category_distinct_groups_required: '2' } };
    assert.deepEqual(groups(specialization(s, patch)), ['alg: CSE 60111', 'sys: CSE 60641, CSE 60770']);
    const two: RulesPatch = { parameters: { category_courses_required: '2', category_distinct_groups_required: '2' } };
    assert.deepEqual(groups(specialization(s, two)), ['alg: CSE 60111', 'sys: CSE 60641']);
  });

  it('said only once the courses meet the requirement', () => {
    const open = specialization(record(CORE.slice(0, 2)));
    assert.equal(open.status, 'unmet');
    assert.equal(open.groupsMet, undefined);
  });

  it('in every scenario: as many groups as asked for, each course where the card lists it, none completed after one left out', () => {
    let seen = 0;
    for (const sc of allScenarios()) {
      const rules = buildRules(sc.rules.patch);
      const r = audit(sc.student, rules, sc.today).requirements.find((x) => x.id === 'phd.qualifier.categories');
      if (r === undefined) continue;
      // Completed after the deadline is completed: it waits for the DGS's extension alone.
      assert.equal(r.groupsMet !== undefined, r.status === 'met' || r.completedLate === true, sc.name);
      if (r.groupsMet === undefined) continue;
      seen++;
      const used = r.groupsMet.flatMap((g) => g.courseIds);
      assert.equal(r.groupsMet.length, 3, sc.name);
      assert.equal(new Set(used).size, 3, sc.name);
      const order = rules.categoryGroups.map((g) => g.code);
      assert.deepEqual(r.groupsMet.map((g) => g.group), order.filter((c) => r.groupsMet!.some((g) => g.group === c)), `${sc.name}: the Categories tab’s order`);
      const card = r.detailParts!.flatMap((p) => (typeof p === 'object' && 'items' in p ? p.items : []));
      for (const { group, courseIds } of r.groupsMet) {
        const name = rules.categoryGroups.find((g) => g.code === group)!.name;
        assert.ok(card.some((i) => i.startsWith(courseIds[0]!) && i.replace(/ \(flexible course[^)]*\)$/, '').endsWith(`→ ${name}`)), `${sc.name}: the card lists ${courseIds[0]} under ${name}`);
      }
      // Completed when first passed at the floor, a B: a grade below it completes nothing.
      const taken = (id: string): Term => sc.student.courses.filter((c) => c.courseId === id && /^(?:A|A-|B\+|B)$/.test(c.grade)).map((c) => c.term).sort(compareTerm)[0]!;
      const last = used.map(taken).sort(compareTerm).pop()!;
      for (const id of r.satisfiedBy!.filter((x) => !used.includes(x))) assert.ok(compareTerm(taken(id), last) >= 0, `${sc.name}: ${id} was completed before one that is listed`);
    }
    assert.ok(seen >= 20, `only ${seen} scenarios have a completed specialization`);
  });
});
