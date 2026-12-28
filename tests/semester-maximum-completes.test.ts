// Academic Code §3.8's maximum (15 graduate credits a fall or spring semester,
// 10 a summer session) when a semester is over it and no credit overload is
// ticked: "Keep the courses that complete requirements" (DGS 2026-10-31,
// question 12 of the credit-transfer review). The allocator's own order puts
// regular courses before research and other total-only credit; a course whose
// requirements are already complete now yields the room to one a requirement
// still needs — never at the cost of another requirement (keepWhatCompletes).
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { audit } from '../src/engine/audit.ts';
import { courseCellLines } from '../src/engine/course-lines.ts';
import type { CourseEntry, CourseLine, Student, Term } from '../src/engine/types.ts';
import { buildRules } from './helpers.ts';
import { phdStudent } from './helpers/student.ts';

const t = (season: Term['season'], year: number): Term => ({ season, year });
const nd = (id: string, term: Term, extra: Partial<CourseEntry> = {}): CourseEntry => ({ courseId: id, credits: 3, term, grade: 'A', origin: 'nd', ...extra });
const whole = (l: CourseLine): string => courseCellLines(l).map((x) => x.text).join('; ');
const YIELDED = /— the room went first to the courses your requirements still need/;
// Twelve regular credits and both seminars in the first year, three research
// credits in the spring; then Fall 2026: five regular courses (15) and three
// research credits (3) — 18, over the maximum, with no overload ticked.
const firstYear = [
  nd('CSE 60770', t('fall', 2025)), nd('CSE 60762', t('fall', 2025)), nd('CSE 63801', t('fall', 2025), { credits: 1, grade: 'S' }),
  nd('CSE 60876', t('spring', 2026)), nd('CSE 60535', t('spring', 2026)), nd('CSE 63802', t('spring', 2026), { credits: 1, grade: 'S' }), nd('CSE 98900', t('spring', 2026), { grade: 'S' }),
];
const fall2026 = [nd('CSE 60111', t('fall', 2026)), nd('CSE 60641', t('fall', 2026)), nd('CSE 60321', t('fall', 2026)), nd('CSE 60868', t('fall', 2026)), nd('CSE 60427', t('fall', 2026)), nd('CSE 98900', t('fall', 2026), { grade: 'S' })];
const student = (extra: Partial<Student> = {}): Student =>
  phdStudent({ entryTerm: t('fall', 2025), bachelorsAwarded: t('spring', 2025), gpa: 3.8, milestones: { candidacyPassed: '2027-04-15' }, attestations: { wantsMsAlongTheWay: true }, courses: [...firstYear, ...fall2026], ...extra });
const run = (s: Student, rules = buildRules()) => {
  const r = audit(s, rules, '2027-06-01');
  return { r, row: (id: string) => r.requirements.find((x) => x.id === id)!, lines: (id: string, term = t('fall', 2026)) => r.courseLines.filter((l) => l.courseId === id && l.term?.season === term.season && l.term.year === term.year) };
};

describe('the research the MSCSE along the way still needs keeps the room', () => {
  it('the regular credits are complete without the last course: it yields, and the award is complete', () => {
    const { r, row, lines } = run(student());
    assert.match(row('phd.msAlongTheWay').detail, /Earned at Notre Dame: 24 credits of regular courses and 6 credits of research/);
    assert.equal(row('phd.credits.regular').status, 'met');
    assert.equal(lines('CSE 98900')[0]!.mark, 'counts');
    // The last of the semester in the record's order (term, then course number) yields.
    assert.match(lines('CSE 60868')[0]!.text, /^not counted — over the 15-credit semester maximum for Fall 2026 \(Academic Code §3\.8\) — the room went first to the courses your requirements still need/);
    assert.equal(r.courseLines.filter((l) => YIELDED.test(whole(l))).length, 1);
  });
  it('a student who does not want the MSCSE along the way: the research adds to the 60 alone, and the regular course keeps the room, as before', () => {
    const { r, lines } = run(student({ attestations: {} }));
    assert.match(lines('CSE 98900')[0]!.text, /^not counted — over the 15-credit semester maximum for Fall 2026 \(Academic Code §3\.8\)$/);
    assert.ok(!r.courseLines.some((l) => YIELDED.test(whole(l))));
  });
  it('the overload ticked: no maximum, nothing cut', () => {
    const { r } = run(student({ creditOverloadTerms: [t('fall', 2026)] }));
    assert.ok(!r.courseLines.some((l) => /semester maximum/.test(whole(l))));
  });
  it('the regular credits still short: no requirement is traded for another — the research waits, as before', () => {
    // Without the spring's two regular courses the Fall 2026 ones are all needed for the 24.
    const s = student({ courses: [...firstYear.filter((c) => c.courseId !== 'CSE 60876' && c.courseId !== 'CSE 60535'), ...fall2026] });
    const { r, lines } = run(s);
    assert.match(lines('CSE 98900')[0]!.text, /^not counted — over the 15-credit semester maximum for Fall 2026/);
    assert.ok(!r.courseLines.some((l) => YIELDED.test(whole(l))));
  });
});

describe('the research seminars keep the room when the regular credits allow it', () => {
  // Summer 2026: four regular courses and CSE 63801 (13 of 10); Fall 2026:
  // five regular courses and CSE 63802 (16 of 15). The regular credits reach
  // 25 with no seminar counted — one to spare.
  const su = t('summer', 2026);
  const fa = t('fall', 2026);
  const courses = [nd('CSE 60111', su), nd('CSE 60641', su), nd('CSE 60321', su), nd('CSE 63801', su, { credits: 1, grade: 'S' }), nd('CSE 60535', su), nd('CSE 60770', fa), nd('CSE 60762', fa), nd('CSE 60876', fa), nd('CSE 60868', fa), nd('CSE 60427', fa), nd('CSE 63802', fa, { credits: 1, grade: 'S' })];
  it('one seminar keeps its room — the spare credit — and the other stays refused, which would cost the 24', () => {
    const { r, row } = run(phdStudent({ entryTerm: t('fall', 2025), bachelorsAwarded: t('spring', 2025), gpa: 3.8, courses }));
    const detail = row('phd.seminar').detail;
    assert.equal([/CSE 63801: done/, /CSE 63802: done/].filter((re) => re.test(detail)).length, 1, detail);
    assert.match(detail, /was taken but not counted/);
    assert.equal(row('phd.credits.regular').status, 'met');
    assert.equal(r.courseLines.filter((l) => YIELDED.test(whole(l))).length, 1);
  });
});

describe('the MSCSE: the project keeps the room the 24 does not need', () => {
  it('a thesis project beside a fifth regular course', () => {
    const rules = buildRules({ courses: [{ course_id: 'CSE 68902', set: { counts_toward_mscse: 'yes' } }] });
    const s = phdStudent({
      program: 'mscse',
      entryTerm: t('fall', 2025),
      bachelorsAwarded: t('spring', 2025),
      gpa: 3.8,
      // 27 regular credits, three to spare; three project credits in the spring.
      courses: [nd('CSE 60770', t('fall', 2025)), nd('CSE 60762', t('fall', 2025)), nd('CSE 60876', t('fall', 2025)), nd('CSE 60535', t('spring', 2026)), nd('CSE 68902', t('spring', 2026)), ...fall2026.filter((c) => c.courseId !== 'CSE 98900'), nd('CSE 68902', t('fall', 2026))],
    });
    const { r, lines } = run(s, rules);
    assert.equal(lines('CSE 68902')[0]!.mark, 'counts', lines('CSE 68902')[0]!.text);
    assert.match(lines('CSE 60868')[0]!.text, YIELDED);
    assert.equal(r.courseLines.filter((l) => YIELDED.test(whole(l))).length, 1);
  });
});

// Red-team RT-051/052: no single course's yielding helps when the room it frees
// goes to another refused course that sorts ahead of the one a requirement
// needs — a sixth regular course ahead of the seminar or the project, or
// research no requirement needs taking what the seminar leaves. The course a
// requirement needs then takes the semester's room first, under the same rule:
// more of the requirements' minimums within reach and less of none.
describe('the course a requirement needs takes the room first when no yield can reach it', () => {
  // Two more listed regular courses than the fixture has, one of variable credit.
  const rules = buildRules({
    courses: [
      { course_id: 'CSE 60999', set: { counts_toward_phd: 'yes', counts_toward_mscse: 'yes', credit_min: '1', credit_max: '3', credits_default: '3', category_group: '', core_area: '' } },
      { course_id: 'CSE 50502', set: { course_id: 'CSE 60990', title: 'Invented Topics', level: '6', counts_toward_phd: 'yes', counts_toward_mscse: 'yes', category_group: '', core_area: '' } },
    ],
  });
  const fa25 = t('fall', 2025);
  const sp26 = t('spring', 2026);
  const fa26 = t('fall', 2026);
  const seminarDone = (detail: string) => /CSE 63801: done/.test(detail) && /CSE 63802: done/.test(detail);
  const phd = (courses: CourseEntry[]) => phdStudent({ entryTerm: fa25, bachelorsAwarded: t('spring', 2025), gpa: 3.8, courses });
  // Fall 2025: five regular courses and CSE 63801 (16 of 15); 29 regular credits in all.
  const five = [nd('CSE 60111', fa25), nd('CSE 60321', fa25), nd('CSE 60427', fa25), nd('CSE 60535', fa25), nd('CSE 60641', fa25), nd('CSE 63801', fa25, { credits: 1, grade: 'S' }), nd('CSE 60770', sp26), nd('CSE 60868', sp26), nd('CSE 60876', sp26), nd('CSE 63802', sp26, { credits: 1, grade: 'S' }), nd('CSE 60999', fa26), nd('CSE 60990', fa26)];
  it('a sixth regular course in the semester: the seminar still counts, and the regular credits stay above the 24', () => {
    for (const courses of [five, [...five, nd('CSE 60762', fa25)], [...five, nd('CSE 60762', fa25, { grade: 'B-' })]]) {
      const { r, row, lines } = run(phd(courses), rules);
      assert.equal(row('phd.seminar').status, 'met', row('phd.seminar').detail);
      assert.ok(seminarDone(row('phd.seminar').detail));
      assert.match(row('phd.credits.regular').detail, /^29 credits/);
      assert.equal(lines('CSE 63801', fa25)[0]!.mark, 'counts');
      // The regular course last in the semester's order gives up the credit the seminar takes.
      assert.match(whole(lines('CSE 60641', fa25)[0]!), /^counts 2 of 3 credits toward regular courses; 1 of 3 credits not counted — over the 15-credit semester maximum for Fall 2025 \(Academic Code §3\.8\) — the room went first to the courses your requirements still need;/);
      assert.ok(r.courseLines.every((l) => !/semester maximum/.test(whole(l)) || l.term?.season === 'fall' && l.term.year === 2025));
    }
  });
  it('the MSCSE: a sixth regular course beside the thesis direction — the project still counts', () => {
    const ms = (courses: CourseEntry[]) => phdStudent({ program: 'mscse', msOption: 'project', entryTerm: fa25, bachelorsAwarded: t('spring', 2025), gpa: 3.8, courses } as never);
    const before = [nd('CSE 60111', fa25), nd('CSE 60321', fa25), nd('CSE 60999', fa25), nd('CSE 40113', sp26), nd('CSE 60990', sp26)];
    const fall = [nd('CSE 60641', fa26), nd('CSE 60762', fa26), nd('CSE 60770', fa26), nd('CSE 60868', fa26), nd('CSE 60876', fa26), nd('CSE 68901', fa26, { credits: 6, grade: 'S' })];
    for (const courses of [[...before, ...fall], [...before, ...fall, nd('CSE 60427', fa26)]]) {
      const { row, lines } = run(ms(courses), rules);
      assert.equal(row('ms.credits.project').status, 'met', row('ms.credits.project').detail);
      assert.equal(row('ms.credits.regular').status, 'met', row('ms.credits.regular').detail);
      assert.equal(lines('CSE 68901')[0]!.mark, 'counts');
    }
  });
  // Fall 2025: three regular courses, one 1-credit regular course and CSE 63801;
  // Spring 2026: five regular courses and CSE 63802 (16 of 15). 25 regular
  // credits: one to spare, so the seminar can have its credit.
  const spare = [nd('CSE 60641', fa25), nd('CSE 60770', fa25), nd('CSE 60535', fa25), nd('CSE 60999', fa25, { credits: 1 }), nd('CSE 63801', fa25, { credits: 1, grade: 'S' }), nd('CSE 60111', sp26), nd('CSE 60321', sp26), nd('CSE 60762', sp26), nd('CSE 60868', sp26), nd('CSE 60427', sp26), nd('CSE 63802', sp26, { credits: 1, grade: 'S' })];
  it('research no requirement needs, added to that semester, does not take the seminar’s place', () => {
    for (const research of [[], [nd('CSE 98900', sp26, { grade: 'S' })], [nd('CSE 98900', sp26, { credits: 1, grade: 'S' })]]) {
      const { row, lines } = run(phd([...spare, ...research]), rules);
      assert.equal(row('phd.seminar').status, 'met', row('phd.seminar').detail);
      assert.match(row('phd.credits.regular').detail, /^24 credits/);
      assert.match(lines('CSE 60868', sp26)[0]!.text, /^counts 2 of 3 credits toward regular courses/);
      if (research.length > 0) assert.match(lines('CSE 98900', sp26)[0]!.text, /^not counted — over the 15-credit semester maximum for Spring 2026/);
    }
  });
});

// Red-team RT-051/052's property: in generated records whose regular credits
// outside the overloaded semester already reach the 24 — so no requirement can
// be traded for another — adding a passed course to that semester, or raising
// an F there to a passing grade, never turns a Met seminar (Ph.D.) or project
// (MSCSE) row unmet.
describe('adding a passed course to an overloaded semester never costs a requirement it already met', () => {
  // Sixteen listed 3-credit regular courses: the fixture's nine, and seven rows renamed.
  const renamed: [string, string][] = [['CSE 60999', 'CSE 60999'], ['CSE 50502', 'CSE 60990'], ['CSE 40600', 'CSE 60600'], ['CSE 67900', 'CSE 60790'], ['CSE 40437', 'CSE 60437'], ['CSE 40567', 'CSE 60567'], ['CSE 40243', 'CSE 60243']];
  const rules = buildRules({
    courses: renamed.map(([from, to]) => ({ course_id: from, set: { course_id: to, title: 'Invented Topics', level: '6', course_type: 'regular', credit_min: '3', credit_max: '3', credits_default: '3', counts_toward_phd: 'yes', counts_toward_mscse: 'yes', category_group: '', core_area: '' } })),
  });
  const pool = ['CSE 60111', 'CSE 60321', 'CSE 60427', 'CSE 60535', 'CSE 60641', 'CSE 60762', 'CSE 60770', 'CSE 60868', 'CSE 60876', ...renamed.map(([, to]) => to)];
  // A small seeded generator (mulberry32), so a failure names a record that comes back.
  const rng = (seed: number) => () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let x = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
  const shuffled = (next: () => number) => [...pool].map((id) => [next(), id] as const).sort((a, b) => a[0] - b[0]).map(([, id]) => id);
  const fa25 = t('fall', 2025);
  const sp26 = t('spring', 2026);
  const fa26 = t('fall', 2026);
  const sp27 = t('spring', 2027);
  const same = (a: Term, b: Term | undefined) => b !== undefined && a.season === b.season && a.year === b.year;
  const metRow = (courses: CourseEntry[], extra: Partial<Student>, id: string) => run(phdStudent({ entryTerm: fa25, bachelorsAwarded: t('spring', 2025), gpa: 3.8, courses, ...extra } as never), rules).row(id);

  it('the Ph.D.: the research seminar of an overloaded first-year semester', () => {
    let checked = 0;
    for (let seed = 1; seed <= 24; seed++) {
      const next = rng(seed);
      const order = shuffled(next);
      const over = next() < 0.5 ? fa25 : sp26;
      const other = same(fa25, over) ? sp26 : fa25;
      const k = 5 + Math.floor(next() * 3);
      const research = Math.floor(next() * 4);
      const failed = next() < 0.5;
      // Eight courses (24 credits) outside the overloaded semester: two beside the other seminar, six in the second year.
      const outside = [...order.slice(0, 2).map((id) => nd(id, other)), ...order.slice(2, 5).map((id) => nd(id, fa26)), ...order.slice(5, 8).map((id) => nd(id, sp27))];
      const inside = order.slice(8, 8 + k).map((id) => nd(id, over));
      const seminars = [nd('CSE 63801', fa25, { credits: 1, grade: 'S' }), nd('CSE 63802', sp26, { credits: 1, grade: 'S' })];
      const spare = order[8 + k]!;
      const base = [...outside, ...inside, ...seminars, ...(research > 0 ? [nd('CSE 98900', over, { credits: research, grade: 'S' })] : []), ...(failed ? [nd(spare, over, { grade: 'F' })] : [])];
      const changes: [string, CourseEntry[]][] = failed
        ? [['the F raised to B-', base.map((c) => (c.courseId === spare ? { ...c, grade: 'B-' as const } : c))]]
        : [['a passed regular course added', [...base, nd(spare, over)]]];
      if (research === 0) changes.push(['passed research added', [...base, nd('CSE 98900', over, { credits: 1 + Math.floor(next() * 3), grade: 'S' })]]);
      const before = metRow(base, {}, 'phd.seminar');
      if (before.status !== 'met') continue;
      for (const [what, courses] of changes) {
        const after = metRow(courses, {}, 'phd.seminar');
        assert.equal(after.status, 'met', `seed ${seed}, ${what}: ${after.detail}`);
        checked++;
      }
    }
    assert.ok(checked >= 20, `only ${checked} changes checked`);
  });

  it('the MSCSE: the thesis direction of an overloaded semester', () => {
    let checked = 0;
    for (let seed = 101; seed <= 116; seed++) {
      const next = rng(seed);
      const order = shuffled(next);
      const k = 4 + Math.floor(next() * 3);
      const failed = next() < 0.5;
      const outside = [...order.slice(0, 4).map((id) => nd(id, fa25)), ...order.slice(4, 8).map((id) => nd(id, sp26))];
      const inside = [...order.slice(8, 8 + k).map((id) => nd(id, fa26)), nd('CSE 68901', fa26, { credits: 6, grade: 'S' })];
      const spare = order[8 + k]!;
      const base = [...outside, ...inside, ...(failed ? [nd(spare, fa26, { grade: 'F' })] : [])];
      const changed = failed ? base.map((c) => (c.courseId === spare ? { ...c, grade: 'B-' as const } : c)) : [...base, nd(spare, fa26)];
      const ms = { program: 'mscse', msOption: 'project' } as Partial<Student>;
      if (metRow(base, ms, 'ms.credits.project').status !== 'met') continue;
      const after = metRow(changed, ms, 'ms.credits.project');
      assert.equal(after.status, 'met', `seed ${seed}: ${after.detail}`);
      checked++;
    }
    assert.ok(checked >= 10, `only ${checked} changes checked`);
  });
});
