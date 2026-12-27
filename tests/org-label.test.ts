// The label `org` in ExternalCourses' satisfies_core_area. DGS 2026-12-26: “I added "org" as a value in
// Column D in case Organization becomes one of the core knowledge areas. No need to change any
// logic/engine/rule. I'm labeling them in the spreadsheets only.” Asked how the app should take it until
// then: “Read as none.” Before that it was reported as a mistake in the sheet: an error box on the page,
// a sheet sync that stopped at its tests, and courses the DGS had decided asked for once more.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { rulesFromCsvTexts } from '../src/data/assemble.ts';
import type { Rules } from '../src/data/types.ts';
import { audit } from '../src/engine/audit.ts';
import { coursesNeedingDgsReview } from '../src/engine/review.ts';
import { applyPatch, fixtureCsvTexts } from './helpers.ts';
import { phdStudent, transferCourse } from './helpers/student.ts';

const TODAY = '2026-12-26';
const UNI = 'Example Harbour University';
const student = phdStudent({ courses: [transferCourse('CS 250', 'Computer Organization', { institution: UNI, degreeLevel: 'bachelors' })] });

/** The fixture sheet with that one course ruled on, and — `listed` — with `org` among the Categories tab's areas. */
function rulesWith(satisfies_core_area: string, listed = false): Rules {
  const texts = applyPatch(fixtureCsvTexts(), { external: [{ university: UNI, course_id: 'CS 250', course_title: 'Computer Organization', satisfies_core_area, transferable_PhD: 'no', transferable_MSCSE: 'no' }] });
  if (listed) texts.categories = `${texts.categories.trimEnd()}\norg,Computer Organization,,,\n`;
  return rulesFromCsvTexts(texts, { source: 'live', syncedAt: `${TODAY}T12:00:00Z` });
}
const errors = (rules: Rules) => rules.issues.filter((i) => i.severity === 'error');
const coreRow = (rules: Rules, area: string) => audit(student, rules, TODAY).requirements.find((r) => r.title === `Core knowledge: ${area}`);

describe('the label org in satisfies_core_area (DGS 2026-12-26)', () => {
  it('answers as none does: no error, the same results, and nothing asked of the DGS', () => {
    for (const label of ['org', ' Org ']) {
      const org = rulesWith(label), none = rulesWith('none');
      assert.deepEqual(errors(org), [], label);
      assert.deepEqual(org.issues, none.issues, label);
      assert.deepEqual(org.external, none.external, label);
      assert.deepEqual(audit(student, org, TODAY), audit(student, none, TODAY), label);
      assert.deepEqual(coursesNeedingDgsReview(student, org, TODAY), [], label);
    }
    // Blank is what it must not be read as: that course is asked for, its title being a core area's.
    assert.equal(coursesNeedingDgsReview(student, rulesWith(''), TODAY).length, 1);
  });

  it('adds no requirement: the areas are the Categories tab’s', () => {
    assert.equal(coreRow(rulesWith('org'), 'Computer Organization'), undefined);
  });

  it('counts for the area from the day the Categories tab lists it', () => {
    const listed = rulesWith('org', true);
    assert.deepEqual(errors(listed), []);
    assert.equal(listed.external[0]!.satisfiesCoreArea, 'org');
    assert.equal(coreRow(listed, 'Computer Organization')?.status, 'met');
    assert.equal(coreRow(rulesWith('none', true), 'Computer Organization')?.status, 'unmet');
  });

  it('leaves every other unknown word reported, and undecided', () => {
    const typo = rulesWith('orgs');
    assert.deepEqual(errors(typo).map((i) => i.column), ['satisfies_core_area']);
    assert.equal(typo.external[0]!.coreAreaUnread, true);
  });
});
