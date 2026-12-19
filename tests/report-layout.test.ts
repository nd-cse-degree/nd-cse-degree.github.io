// The report column's layout (DGS 2026-10-27). Core knowledge's three areas
// draw as one card whose pill is the area furthest behind; the allowances sit
// under Coursework; the residency sits under Basic requirements, so there is
// no "Residence and time" group. Since 2026-12-19 (DGS: the page checks the
// course-relevant requirements; what comes after shows its date only) the
// qualifier card counts §4.4's two course parts, core knowledge one of them,
// and the dates the page does not check — the research component, the Oral
// Candidacy Exam, admission to candidacy and the time limit — are the last
// group on the page, after everything it checks. The drawing itself is checked
// in the browser (scripts/e2e/drive-app.mjs); this pins the rules and the groups.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { audit } from '../src/engine/audit.ts';
import type { RequirementResult, Student } from '../src/engine/types.ts';
import { withoutCitations } from '../src/ui/citations.ts';
import { furthestBehind, pillLabel } from '../src/ui/report.ts';
import { buildRules } from './helpers.ts';
import { ndCourse, phdStudent } from './helpers/student.ts';

const rules = buildRules();
const TODAY = '2026-10-27';
const core = (s: Student): RequirementResult[] => audit(s, rules, TODAY).requirements.filter((r) => r.id.startsWith('phd.qualifier.core.'));

describe('the core-knowledge card shows the area furthest behind', () => {
  it('one area met, one in progress, one with no course: the card reads as the one with no course', () => {
    const rows = core(phdStudent({ courses: [ndCourse('CSE 60111'), ndCourse('CSE 60321', { grade: 'IP' })] }));
    assert.deepEqual(
      rows.map((r) => [r.id, r.status]),
      [
        ['phd.qualifier.core.os', 'unmet'],
        ['phd.qualifier.core.algorithms', 'met'],
        ['phd.qualifier.core.architecture', 'in_progress'],
      ],
    );
    assert.equal(furthestBehind(rows).id, 'phd.qualifier.core.os');
  });

  it('two met and one in progress: the card reads In progress', () => {
    const rows = core(phdStudent({ courses: [ndCourse('CSE 60111'), ndCourse('CSE 60641'), ndCourse('CSE 60321', { grade: 'IP' })] }));
    const lead = furthestBehind(rows);
    assert.equal(lead.id, 'phd.qualifier.core.architecture');
    assert.equal(pillLabel(lead), 'In progress');
  });

  it('all three met: the card reads Met', () => {
    const rows = core(phdStudent({ courses: [ndCourse('CSE 60111'), ndCourse('CSE 60641'), ndCourse('CSE 60321')] }));
    assert.ok(rows.every((r) => r.status === 'met'));
    assert.equal(pillLabel(furthestBehind(rows)), 'Met');
  });

  it('an overdue area outranks one that is merely not yet, and conditionally met outranks only met', () => {
    const base = core(phdStudent())[0]!;
    const row = (status: RequirementResult['status'], state?: 'overdue' | 'upcoming'): RequirementResult => ({
      ...base,
      status,
      deadline: state ? { date: '2028-05-15', approx: true, state, label: 'Due by the end of Spring 2028' } : undefined,
    });
    assert.equal(furthestBehind([row('unmet', 'upcoming'), row('unmet', 'overdue')]).deadline?.state, 'overdue');
    assert.equal(furthestBehind([row('met'), row('needs_dgs_review'), row('in_progress')]).status, 'in_progress');
    assert.equal(furthestBehind([row('met'), row('needs_dgs_review')]).status, 'needs_dgs_review');
  });
});

describe('the qualifier card counts the two course parts: core knowledge and specialization', () => {
  const standing = (s: Student): string => {
    const q = audit(s, rules, TODAY).requirements.find((r) => r.id === 'phd.qualifier')!;
    return q.detailParts![0] as string;
  };

  it('one core area met: core knowledge is still open and names the two areas left', () => {
    const text = standing(phdStudent({ courses: [ndCourse('CSE 60641')] }));
    assert.equal(text, '0 of 2 parts done — still open: core knowledge (Algorithms and Computer Architecture; §4.4.1), specialization (§4.4.2)');
    assert.equal(withoutCitations(text), '0 of 2 parts done — still open: core knowledge (Algorithms and Computer Architecture), specialization');
  });

  it('no core area met: core knowledge names no area', () => {
    assert.equal(standing(phdStudent()), '0 of 2 parts done — still open: core knowledge (§4.4.1), specialization (§4.4.2)');
  });

  it('every core area met: core knowledge counts as one part done', () => {
    // Three core courses in three areas cover three specialization groups too.
    assert.equal(standing(phdStudent({ courses: [ndCourse('CSE 60641'), ndCourse('CSE 60111'), ndCourse('CSE 60321')] })), '2 of 2 parts done');
    assert.match(standing(phdStudent({ courses: [ndCourse('CSE 60641'), ndCourse('CSE 60111'), ndCourse('CSE 60321', { grade: 'B-' })] })), /^\d of 2 parts done — still open: (?!core knowledge)/);
  });

  it('the research component is never one of the parts — it is a date under “Dates to keep in mind”', () => {
    for (const milestones of [{}, { researchQualifierPassed: '2027-01-15' }, { researchQualifierFailed: '2027-01-15' }]) {
      const rows = audit(phdStudent({ milestones }), rules, TODAY).requirements;
      const q = rows.find((r) => r.id === 'phd.qualifier')!;
      assert.equal(q.title, 'Qualifying examination — course components');
      assert.doesNotMatch(q.detailParts![0] as string, /research/);
      const research = rows.find((r) => r.id === 'phd.qualifier.research')!;
      assert.equal(research.deadlineOnly, true);
      assert.match(research.group, /^Dates to keep in mind/);
    }
  });
});

describe('the report groups (DGS 2026-10-27; the dates last since 2026-12-19)', () => {
  const phd = audit(phdStudent(), rules, TODAY).requirements;
  const ms = audit(phdStudent({ program: 'mscse', msOption: 'project' }), rules, TODAY).requirements;
  const groupOf = (rows: RequirementResult[], id: string): string | undefined => rows.find((r) => r.id === id)?.group;
  const heads = (rows: RequirementResult[]): string[] => [...new Set(rows.map((r) => r.group))];
  const DATES = 'Dates to keep in mind — not checked on this page';

  it('there is no "Residence and time" group in either program', () => {
    assert.ok(!heads(phd).some((g) => g.startsWith('Residence and time')), heads(phd).join(' | '));
    assert.ok(!heads(ms).some((g) => g.startsWith('Residence and time')), heads(ms).join(' | '));
  });

  it('the residency sits under Basic requirements', () => {
    assert.match(groupOf(phd, 'phd.residency') ?? '', /^Basic requirements/);
    assert.match(groupOf(ms, 'ms.residency') ?? '', /^Basic requirements/);
  });

  it('the groups, in order: what the page checks, then Approvals, then the dates', () => {
    assert.deepEqual(heads(phd), ['Basic requirements — §2.2–2.3', 'Coursework — §4.2', 'Qualifying examination — §4.4', 'MSCSE along the way — §4.5', 'Approvals', DATES]);
    assert.deepEqual(heads(ms), ['Basic requirements — §2.2–2.3', 'Coursework — §3.2', 'Approvals', DATES]);
    for (const gone of ['Oral Candidacy Exam (OCE) and candidacy — §4.5', 'Dissertation and defense — §4.7', 'M.S. project or thesis — §3.4']) {
      assert.ok(!heads(phd).includes(gone) && !heads(ms).includes(gone), gone);
    }
  });

  it('the date lines are the last rows, in the order the steps come; the time limit closes each tab', () => {
    assert.deepEqual(phd.filter((r) => r.group === DATES).map((r) => r.id), ['phd.qualifier.research', 'phd.candidacy', 'phd.candidacyAdmission', 'phd.timeLimit']);
    assert.deepEqual(ms.filter((r) => r.group === DATES).map((r) => r.id), ['ms.timeLimit']);
    for (const rows of [phd, ms]) {
      const firstDate = rows.findIndex((r) => r.deadlineOnly);
      assert.ok(rows.slice(firstDate).every((r) => r.deadlineOnly && r.group === DATES), 'nothing the page checks comes after a date line');
      assert.ok(rows.slice(0, firstDate).every((r) => !r.deadlineOnly && r.group !== DATES));
    }
    assert.equal(phd.at(-1)!.id, 'phd.timeLimit');
    assert.equal(ms.at(-1)!.id, 'ms.timeLimit');
  });

  it('every allowance sits under Coursework', () => {
    for (const rows of [phd, ms]) {
      const allowances = rows.filter((r) => r.allowance);
      assert.ok(allowances.length >= 2);
      for (const r of allowances) assert.match(r.group, /^Coursework/, r.id);
    }
  });
});
