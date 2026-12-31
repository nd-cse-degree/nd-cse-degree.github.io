// The course rules for one degree at a time (DGS 2026-12-29: “If it is MSCSE, hide
// everything that's relevant only to PhD … If it is PhD, hide everything that's relevant
// only to MSCSE”). What the pages draw is checked in the browser (scripts/e2e/drive-app.mjs);
// here: what an address asks for, what each view's search matches, and its sentences.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { cseUndecided, degreeViewOf, shows } from '../src/ui/course-answers.ts';
import { beyondOutsideCap, courseLists, ndCourses, onlyOtherDegree, universityCourses } from '../src/ui/course-lists.ts';
import { buildRules } from './helpers.ts';

const term = { season: 'fall' as const, year: 2026 };
const VIEWS = ['all', 'mscse', 'phd'] as const;

describe('the degree an address names', () => {
  it('each view, as a person may write it', () => {
    for (const [search, view] of [
      ['?view=phd', 'phd'],
      ['?view=mscse#CSE-60641', undefined], // a hash never reaches the query
      ['?q=os&view=MSCSE', 'mscse'],
      ['?view=%20PhD%20', 'phd'],
      ['?embed=1&view=all', 'all'],
      ['?view=qualifier', 'phd'], // the first list's own view until 2026-12-29: old links are a Ph.D. student's
    ] as const)
      assert.equal(degreeViewOf(search), view, search);
  });
  it('none, or one there is not, and the page asks', () => {
    for (const search of ['', '?', '?q=60641', '?embed=1', '?view=', '?view=ms', '?program=phd']) assert.equal(degreeViewOf(search), undefined, search);
  });
  it('a view shows its own degree, and “all” shows both', () => {
    assert.deepEqual(
      VIEWS.map((v) => [shows(v, 'mscse'), shows(v, 'phd')]),
      [
        [true, true],
        [true, false],
        [false, true],
      ],
    );
  });
});

describe('what a view’s search matches', () => {
  const rules = buildRules({
    courses: [{ course_id: 'CSE 60641', set: { title: 'Invented Kernel Topics' } }], // an area its title does not name
    external: [
      { university: 'Example Harbour University', course_id: 'CS 200', course_title: 'Invented Kernel Topics', satisfies_core_area: 'os', transferable_PhD: 'yes', transferable_MSCSE: 'no' },
      { university: 'Example Harbour University', course_id: 'CS 201', course_title: 'Invented Compilers', satisfies_core_area: 'none', transferable_PhD: 'no', transferable_MSCSE: 'no' },
    ],
  });
  function courses(view: typeof VIEWS[number]) {
    const { nd, external, matches } = courseLists(rules, term, view);
    return { inArea: nd.find((r) => r.courseId === 'CSE 60641')!, outside: external[0]!, matches };
  }
  const { inArea } = courses('phd');
  const area = rules.coreAreas.find((a) => a.code === inArea.coreArea)!.name;
  const osName = rules.coreAreas.find((a) => a.code === 'os')!.name;

  it('a qualifier area finds a course only where the view says which area it satisfies', () => {
    for (const view of VIEWS) {
      const { inArea, outside, matches } = courses(view);
      assert.equal(matches(area)!.has(inArea), view !== 'mscse', `${view}: ${inArea.courseId}, ${area}`);
      assert.equal(matches(osName)!.has(outside), view !== 'mscse', view);
    }
  });
  it('a number, a title and a university find it in every view', () => {
    for (const view of VIEWS) {
      const { inArea, outside, matches } = courses(view);
      for (const q of [inArea.courseId, inArea.title]) assert.ok(matches(q)!.has(inArea), `${view}: ${q}`);
      for (const q of ['cs200', 'kernel', 'harbour']) assert.ok(matches(q)!.has(outside), `${view}: ${q}`);
    }
  });
  it('the area is in the Ph.D.’s search alone, in the tabs’ numbers too', () => {
    assert.ok(courseLists(rules, term, 'mscse').count(area).cse! < courseLists(rules, term, 'phd').count(area).cse!);
  });
});

describe('a course that is in the rules for the other degree alone', () => {
  const row = (countsTowardMscse: string | undefined, countsTowardPhd: string | undefined, more: object = {}) => ({ countsTowardMscse, countsTowardPhd, coreArea: null, categoryGroups: [], ...more }) as unknown as Parameters<typeof onlyOtherDegree>[0];
  it('is left out of that degree’s page, and of no other', () => {
    for (const [what, r, mscse, phd] of [
      ['Ph.D. credit alone', row('no', 'yes'), true, false],
      ['Ph.D. credit alone, once approved', row('no', 'dgs_approval'), true, false],
      ['core knowledge alone', row('no', 'no', { coreArea: 'os' }), true, false],
      ['a specialization alone', row('no', 'no', { categoryGroups: ['algorithms'] }), true, false],
      ['MSCSE credit alone', row('adgs_approval', 'no'), false, true],
      ['MSCSE credit, and a part of the qualifier', row('yes', 'no', { coreArea: 'os' }), false, false],
      ['both degrees', row('yes', 'yes'), false, false],
      // “No” for both is an answer to a student of either, and nobody's alone.
      ['neither degree', row('no', 'no'), false, false],
      // Not decided yet is not a “No”: never silently left out.
      ['undecided for the MSCSE', row(undefined, 'yes'), false, false],
      ['undecided for the Ph.D.', row('yes', undefined), false, false],
      ['undecided for both', row(undefined, undefined), false, false],
    ] as const)
      assert.deepEqual(VIEWS.map((v) => onlyOtherDegree(r, v)), [false, mscse, phd], what);
  });
  it('is not in the number on the first tab, and a search counts it', () => {
    const rules = buildRules({ courses: [{ course_id: 'CSE 60641', set: { counts_toward_mscse: 'no' } }] });
    const [all, mscse, phd] = VIEWS.map((v) => courseLists(rules, term, v).count);
    const out = ndCourses(rules, term).filter((r) => r.active && onlyOtherDegree(r, 'mscse'));
    assert.ok(out.some((r) => r.courseId === 'CSE 60641'));
    assert.equal(mscse!('').cse, all!('').cse! - out.length);
    assert.equal(phd!('').cse, all!('').cse! - ndCourses(rules, term).filter((r) => r.active && onlyOtherDegree(r, 'phd')).length);
    for (const count of [all, mscse, phd]) assert.equal(count!('60641').cse, 1);
  });
  it('the other two lists leave nothing out: a course that is not there has not been reviewed yet', () => {
    const rules = buildRules({
      external: [
        { university: 'Example Harbour University', course_id: 'CS 200', course_title: 'Invented Kernel Topics', satisfies_core_area: 'os', transferable_PhD: 'yes', transferable_MSCSE: 'no' },
        { university: 'Example Harbour University', course_id: 'CS 201', course_title: 'Invented Compilers', satisfies_core_area: 'none', transferable_PhD: 'no', transferable_MSCSE: 'yes' },
      ],
    });
    const [all, mscse, phd] = VIEWS.map((v) => courseLists(rules, term, v).count(''));
    for (const view of [mscse, phd]) assert.deepEqual([view!['non-cse'], view!['non-nd']], [all!['non-cse'], all!['non-nd']]);
    assert.equal(all!['non-nd'], 2);
  });
});

describe('a view’s sentences are its degree’s', () => {
  const rules = buildRules();
  it('what the credits beyond the nine from outside CSE count toward', () => {
    assert.equal(beyondOutsideCap(rules), 'beyond nine, they count only toward the Ph.D.’s 60 credits');
    assert.equal(beyondOutsideCap(rules, 'phd'), beyondOutsideCap(rules));
    // “the credits beyond the cap … do not count” (§3.2; DGS 2026-10-03).
    assert.equal(beyondOutsideCap(rules, 'mscse'), 'beyond nine, they do not count');
  });
  it('a course the sheet does not say is CSE’s waits only where it may transfer to the degree shown', () => {
    const r = universityCourses(
      buildRules({ external: [{ university: 'Example Harbour University', course_id: 'N/A', course_title: 'Invented Seminar', satisfies_core_area: 'none', transferable_PhD: 'yes', transferable_MSCSE: 'no' }] }).external,
    )[0]!.rows[0]!;
    assert.deepEqual(
      VIEWS.map((v) => cseUndecided(r, undefined, v)),
      [true, false, true],
    );
  });
});

it('nothing on the pages or in the self-check still sends a reader to the old qualifier view', () => {
  for (const file of ['courses-page', 'course-frame', 'course-rules', 'course-why', 'reviewed-courses-page', 'report', 'page-band', 'page-frame', 'sibling-links'])
    assert.doesNotMatch(readFileSync(new URL(`../src/ui/${file}.ts`, import.meta.url), 'utf8'), /view=qualifier/, file);
});
