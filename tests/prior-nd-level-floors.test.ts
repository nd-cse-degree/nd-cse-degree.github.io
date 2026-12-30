// The level floors bind an unlisted Notre Dame course dated before the entry
// term too (red-team RT-048, 2026-12-10). On the non-degree branch and the
// earlier-program-elsewhere branch the floors lived only in priorNdShape,
// which runs for a LISTED course: an unlisted CSE 30777, ECON 40999 or
// CSE 50888 waited for the DGS as possible credit, took places in Academic
// Code §2.3's twelve non-degree credits, and could turn the 24-credit row from
// In progress to Conditionally met. Taken in the program, or listed, the same
// numbers are refused: nothing below 40000 earns graduate credit (Academic
// Code §4.1; F8, 2026-09-12), non-CSE credit starts at 60000 (2026-08-31),
// a CSE 50000-level course counts only when listed (§4.2; Q19) and never for
// the MSCSE (§3.6.1).
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { rulesFromCsvTexts } from '../src/data/assemble.ts';
import { parseCsv, serializeCsv } from '../src/data/csv.ts';
import type { Rules } from '../src/data/types.ts';
import { audit } from '../src/engine/audit.ts';
import { classify } from '../src/engine/allocate.ts';
import { coursesNeedingDgsReview } from '../src/engine/review.ts';
import type { CourseEntry, Program, Student } from '../src/engine/types.ts';
import { applyPatch, buildRules, fixtureCsvTexts } from './helpers.ts';
import { ndCourse, phdStudent } from './helpers/student.ts';

const rules = buildRules();
const TODAY = '2027-06-01';
/** A Notre Dame graduate row dated before the Fall 2026 entry. */
const prior = (courseId: string): CourseEntry => ({
  courseId,
  title: 'Invented',
  credits: 3,
  term: { season: 'spring', year: 2026 },
  grade: 'A',
  origin: 'transfer',
  institution: 'University of Notre Dame',
  degreeLevel: 'masters',
  registeredLevel: 'graduate',
});
const nonDegree = (program: Program, courses: CourseEntry[]): Student =>
  phdStudent({
    program,
    ...(program === 'mscse' ? { msOption: 'project' as Student['msOption'] } : {}),
    entryTerm: { season: 'fall', year: 2026 },
    bachelorsAwarded: { season: 'spring', year: 2024 },
    background: { bachelors: 'elsewhere', graduate: 'none' },
    ndNonDegree: true,
    gpa: 3.6,
    courses,
  });
const elsewhere = (courses: CourseEntry[]): Student =>
  phdStudent({
    entryTerm: { season: 'fall', year: 2026 },
    bachelorsAwarded: { season: 'spring', year: 2022 },
    priorMs: 'completed',
    background: { bachelors: 'elsewhere', graduate: 'elsewhere', samePlace: false, finished: true },
    gpa: 3.6,
    courses,
  });
const one = (s: Student, id: string) => classify(s, rules, TODAY).classified.find((c) => c.entry.courseId === id)!;

for (const [label, make] of [
  ['non-degree, Ph.D.', (cs: CourseEntry[]) => nonDegree('phd', cs)],
  ['earlier program elsewhere, Ph.D.', elsewhere],
] as const) {
  describe(`${label}: an unlisted course below a floor is refused with the floor’s reason`, () => {
    for (const [id, reason] of [
      ['CSE 30777', /below the 40000 level; no course under 40000 earns graduate credit \(Academic Code §4\.1\)/],
      ['ECON 40999', /non-CSE 40000-level courses do not count \(§4\.2\)/],
      ['CSE 50888', /a 50000-level course counts only if the DGS has listed it in the course rules \(§4\.2\)/],
    ] as const) {
      it(id, () => {
        const s = make([prior(id)]);
        const k = one(s, id);
        assert.match(k.ineligibleReason ?? '', reason, String(k.ineligibleReason ?? k.approvalPending));
        assert.equal(k.pool, 'none');
        assert.equal(k.unknown, true, '§4.4.1 still sees an unlisted course');
        assert.ok(!k.caps.includes('nondegree'));
        assert.ok(!coursesNeedingDgsReview(s, rules, TODAY).some((p) => p.course.entry.courseId === id), 'nothing to ask');
      });
    }
    it('EE 60999 and CSE 60999 still wait for the DGS', () => {
      for (const id of ['EE 60999', 'CSE 60999']) assert.equal(one(make([prior(id)]), id).tier, 'provisional', id);
    });
    it('an unlisted CSE 40000-level course draws the six-credit allowance below 60000', () => {
      assert.ok(one(make([prior('CSE 40777')]), 'CSE 40777').caps.includes('fourk'));
    });
  });
}

describe('MSCSE, non-degree: an unlisted CSE 50000-level course is refused by §3.6.1', () => {
  it('CSE 50888', () => {
    assert.match(one(nonDegree('mscse', [prior('CSE 50888')]), 'CSE 50888').ineligibleReason ?? '', /§3\.6\.1/);
  });
});

describe('the 24-credit row does not wait on a course that cannot count', () => {
  it('seven regular courses and an unlisted CSE 30777 from before admission: as without it, not Conditionally met', () => {
    const fall26 = { season: 'fall' as const, year: 2026 };
    const spring27 = { season: 'spring' as const, year: 2027 };
    const s = nonDegree('phd', [
      ...['CSE 60111', 'CSE 60641', 'CSE 60321', 'CSE 60427'].map((id) => ndCourse(id, { term: fall26 })),
      ...['CSE 60535', 'CSE 60762', 'CSE 60770'].map((id) => ndCourse(id, { term: spring27 })),
      prior('CSE 30777'),
    ]);
    const row = audit(s, rules, TODAY).requirements.find((r) => r.id === 'phd.credits.regular')!;
    assert.equal(row.status, 'unmet', row.detail); // 21 of 24, as with the seven alone
    assert.doesNotMatch(row.detail, /CSE 30777/);
  });
});

// DGS 2026-12-29: "Review whether non-CSE 40xxx courses currently count towards
// MSCSE. If so, block it. For 40xxx courses, only those from CSE department may
// count towards MSCSE." One way was open, on both degrees: an unlisted course of
// an EARLIER NOTRE DAME GRADUATE PROGRAM went down §5.2's transfer branch, which
// read the floors for a listed course only. It waited for the DGS as possible
// credit, and counted outright on an ExternalCourses `yes` for Notre Dame.
const rulesWith = (listed: Record<string, string>[], outside: { course_id: string; verdict: string }[] = []): Rules => {
  const texts = applyPatch(fixtureCsvTexts(), {
    external: outside.map((o) => ({ university: 'UNIVERSITY OF NOTRE DAME', course_id: o.course_id, course_title: 'Invented', satisfies_core_area: 'none', transferable_PhD: o.verdict, transferable_MSCSE: o.verdict })),
  });
  const usual: Record<string, string> = { title: 'Invented', credit_min: '3', credit_max: '3', credits_default: '3', course_type: 'regular', counts_toward_mscse: 'yes', counts_toward_phd: 'yes', active: 'yes', dgs_reviewed: 'yes' };
  const add = (csv: string, cse: boolean): string => {
    const rows = parseCsv(csv);
    return serializeCsv([...rows, ...listed.filter((r) => r.course_id!.startsWith('CSE ') === cse).map((r) => rows[0]!.map((h) => r[h] ?? usual[h] ?? ''))]);
  };
  return rulesFromCsvTexts({ ...texts, courses: add(texts.courses, true), noncse: add(texts.noncse!, false) }, { source: 'snapshot', syncedAt: '2026-08-31T00:00:00Z' });
};
const OUTSIDE = ['EE 40777', 'ACMS 50777'];

describe('a course of an earlier Notre Dame graduate program meets the same floors', () => {
  const earlier = (program: Program, c: CourseEntry): Student => phdStudent({ program, priorMs: 'completed', background: { bachelors: 'elsewhere', graduate: 'nd-other', finished: true }, bachelorsAwarded: { season: 'spring', year: 2022 }, gpa: 3.6, courses: [c] });
  const kinds: [string, Rules][] = [
    ['not in the course rules', rulesWith([])],
    ['approved in ExternalCourses', rulesWith([], [...OUTSIDE, 'ECON 30777', 'CSE 50888'].map((course_id) => ({ course_id, verdict: 'yes' })))],
    ['listed with a yes', rulesWith(OUTSIDE.map((course_id) => ({ course_id })))],
  ];
  for (const program of ['mscse', 'phd'] as const) {
    const section = program === 'mscse' ? '§3.2' : '§4.2';
    for (const [name, r] of kinds) {
      it(`${program}, ${name}: refused, and nothing to ask the DGS`, () => {
        for (const [id, reason] of [
          ['EE 40777', `non-CSE 40000-level courses do not count (${section})`],
          ['ACMS 50777', `non-CSE 50000-level courses do not count (${section})`],
          ...(name === 'listed with a yes' ? [] : [['ECON 30777', 'below the 40000 level; no course under 40000 earns graduate credit (Academic Code §4.1)'], ['CSE 50888', program === 'mscse' ? '§3.6.1' : 'only if the DGS has listed it in the course rules (§4.2)']]),
        ] as [string, string][]) {
          for (const extra of [{}, { dgsApproved: true as const, dgsHoldApproved: true as const }, { ndPosted: { term: { season: 'fall' as const, year: 2026 }, credits: 3, level: 'graduate' as const } }]) {
            const s = earlier(program, { ...prior(id), ...extra });
            const k = classify(s, r, TODAY).classified[0]!;
            assert.ok(k.ineligibleReason?.includes(reason), `${id}: ${k.ineligibleReason ?? k.approvalPending ?? k.approvedNote}`);
            assert.equal(k.pool, 'none');
            const report = audit(s, r, TODAY);
            assert.equal(report.requirements.some((q) => /[1-9]\d* of \d+ credits complete/.test(q.detail)), false, `${id} adds to no row`);
            assert.ok(!coursesNeedingDgsReview(s, r, TODAY).some((p) => p.course.entry.courseId === id), `${id}: nothing to ask`);
          }
        }
      });
    }
    it(`${program}: a 60000-level course from outside CSE still waits for the DGS, and an unlisted CSE 40000-level one draws the six`, () => {
      assert.equal(classify(earlier(program, prior('EE 60999')), rules, TODAY).classified[0]!.tier, 'provisional');
      assert.ok(classify(earlier(program, prior('CSE 40777')), rules, TODAY).classified[0]!.caps.includes('fourk'));
    });
  }
});

// The whole question at once: every kind of record, row, approval and earlier
// program, on both degrees. The one course left out is a transfer course with no
// university named: its number is not known to be Notre Dame's.
describe('no Notre Dame course from outside CSE below the 60000 level counts toward either degree', () => {
  const spring26 = { season: 'spring' as const, year: 2026 };
  const records: Partial<Student>[] = [
    {},
    { ndNonDegree: true },
    { background: { bachelors: 'nd-other', graduate: 'none' }, bachelorsAwarded: spring26 },
    { background: { bachelors: 'nd-cse', graduate: 'none' } },
    { background: { bachelors: 'nd-cse', graduate: 'none', ndIntegrated: true }, integratedBsMs: true, bachelorsAwarded: spring26 },
    { background: { bachelors: 'nd-cse', graduate: 'none', ndIntegrated: true }, integratedBsMs: true },
    { priorMs: 'completed', background: { bachelors: 'elsewhere', graduate: 'nd-other', finished: true } },
    { priorMs: 'unfinished', background: { bachelors: 'elsewhere', graduate: 'nd-other', finished: false } },
    { priorMs: 'completed', background: { bachelors: 'elsewhere', graduate: 'elsewhere', finished: true } },
    { priorMs: 'completed' },
    { priorMs: 'completed', background: { bachelors: 'elsewhere', graduate: 'nd-mscse', finished: true }, ndMasters: { term: spring26 } },
    { priorMs: 'completed', background: { bachelors: 'elsewhere', graduate: 'nd-mscse', finished: true }, ndMasters: { term: { season: 'spring', year: 2024 } } },
    { priorMs: 'completed', ndMasters: {} },
    { concurrentDegree: true },
  ];
  const nd = { origin: 'transfer' as const, institution: 'University of Notre Dame', term: { season: 'fall' as const, year: 2025 } };
  const taken: Partial<CourseEntry>[] = [
    { origin: 'nd' },
    { origin: 'nd', ndNonDegreeStatus: true },
    { origin: 'nd', term: { season: 'summer', year: 2026 } },
    ...(['bachelors', 'masters', 'phd', undefined] as const).map((degreeLevel) => ({ ...nd, ...(degreeLevel ? { degreeLevel } : {}) })),
    { ...nd, ndNonDegreeStatus: true },
    { ...nd, term: { season: 'spring', year: 2027 } },
    { ...nd, ndPosted: { term: { season: 'fall', year: 2026 }, credits: 3, level: 'graduate' } },
  ];
  const marks: Partial<CourseEntry>[] = [{}, { dgsApproved: true, dgsHoldApproved: true }, { registeredLevel: 'graduate', countedToward: 'neither' }, { registeredLevel: 'undergraduate', countedToward: 'bs' }];
  const types = ['regular', 'seminar', 'research', 'independent', 'project'];
  const books: [string, Rules][] = [
    ['unlisted', rulesWith([])],
    ['unlisted, approved in ExternalCourses', rulesWith([], OUTSIDE.map((course_id) => ({ course_id, verdict: 'yes' })))],
    ...types.map((course_type): [string, Rules] => [`listed as ${course_type}`, rulesWith([...OUTSIDE, 'CSE 40777'].map((course_id) => ({ course_id, course_type })), OUTSIDE.map((course_id) => ({ course_id, verdict: 'yes' })))]),
  ];
  for (const program of ['mscse', 'phd'] as const) {
    it(program, () => {
      let cse = 0;
      for (const [book, r] of books)
        for (const record of records)
          for (const how of taken)
            for (const mark of marks)
              for (const id of [...OUTSIDE, 'CSE 40777']) {
                const c = ndCourse(id, { title: 'Invented', ...how, ...mark });
                const k = classify(phdStudent({ program, ...record, courses: [c] }), r, TODAY).classified[0]!;
                if (id.startsWith('CSE ')) cse += k.ineligibleReason === undefined ? 1 : 0;
                else assert.notEqual(k.ineligibleReason, undefined, `${id} counts (${k.pool}, ${k.tier}): ${book}; ${JSON.stringify(record)}; ${JSON.stringify({ ...how, ...mark })}`);
              }
      assert.ok(cse > 500, `the same rows of a CSE course do count (${cse})`);
    });
  }
});
