// What each course counts toward (DGS request 2026-09-08). One course routinely
// serves several requirements — a 60000-level course feeds the total credits,
// the regular-course credits, the nine at Notre Dame, a §4.4.1 core area and a
// §4.4.2 specialization group — but the course's line named only its credit
// pool. `audit()` now indexes the requirement rows the other way round.
import { courseCellLines } from '../src/engine/course-lines.ts';
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { audit } from '../src/engine/audit.ts';
import type { CourseEntry, Student } from '../src/engine/types.ts';
import { allScenarios, buildRules } from './helpers.ts';
import { ndCourse as nd, phdStudent } from './helpers/student.ts';

const rules = buildRules();
const student = (courses: CourseEntry[]): Student => phdStudent({ gpa: 3.5, courses });
const countsFor = (s: Student, courseId: string) =>
  audit(s, rules, '2027-03-01').courseLines.find((l) => l.courseId === courseId)?.counts ?? [];

describe('what a course counts toward', () => {
  it('names every requirement the course feeds, not just its credit pool', () => {
    const titles = countsFor(student([nd('CSE 60641', { title: 'Graduate Operating Systems' })]), 'CSE 60641')
      .filter((c) => c.when === 'now')
      .map((c) => c.title);
    assert.ok(titles.length >= 3, `expected several requirements, got ${JSON.stringify(titles)}`);
    assert.ok(titles.some((t) => /total credits/.test(t)), JSON.stringify(titles));
    assert.ok(titles.some((t) => /regular-course credits/.test(t)), JSON.stringify(titles));
    // Short forms in this column (DGS 2026-09-08); the row's own title keeps
    // "At least 9 credits taken at Notre Dame".
    assert.ok(titles.some((t) => /credits at ND/.test(t)), JSON.stringify(titles));
    assert.ok(titles.some((t) => /^Core: /.test(t)), 'the §4.4.1 area the course covers: ' + JSON.stringify(titles));
  });

  it('a course still to be passed says what it WILL count toward', () => {
    const counts = countsFor(student([nd('CSE 60641', { grade: 'IP' })]), 'CSE 60641');
    assert.equal(counts.filter((c) => c.when === 'now').length, 0, 'nothing counts yet');
    const later = counts.filter((c) => c.when === 'later').map((c) => c.title);
    assert.ok(later.some((t) => /total credits/.test(t)), JSON.stringify(later));
    assert.ok(later.some((t) => /regular-course credits/.test(t)), JSON.stringify(later));
  });

  it('a seminar counts toward the seminar requirement and the total, not the regular-course credits', () => {
    const titles = countsFor(student([nd('CSE 63801', { credits: 1, grade: 'S' })]), 'CSE 63801').map((c) => c.title);
    assert.ok(titles.some((t) => /Research seminar/i.test(t)), JSON.stringify(titles));
    assert.ok(titles.some((t) => /total credits/.test(t)), JSON.stringify(titles));
    assert.ok(!titles.some((t) => /regular-course credits/.test(t)), 'a seminar is not a regular course: ' + JSON.stringify(titles));
  });

  it('a course that earns nothing lists nothing', () => {
    // 50000-level CSE courses do not count (decision Q19), and since
    // 2026-09-12 (red-team F8) neither does anything below the 40000 level;
    // an unlisted 6xxxx course is a different case — it is counted
    // provisionally pending review, and its line says what it WOULD feed.
    assert.deepEqual(countsFor(student([nd('CSE 50001')]), 'CSE 50001'), []);
    assert.deepEqual(countsFor(student([nd('CSE 10001')]), 'CSE 10001'), []);
    const unlisted = countsFor(student([nd('CSE 69999')]), 'CSE 69999');
    assert.ok(unlisted.length > 0 && unlisted.every((c) => c.when === 'later'), 'provisional, so everything is conditional: ' + JSON.stringify(unlisted));
  });

  it('every listed requirement is a real row, so its link resolves', () => {
    const report = audit(student([nd('CSE 60641'), nd('CSE 63801', { credits: 1, grade: 'S' })]), rules, '2027-03-01');
    const ids = new Set(report.requirements.map((r) => r.id));
    for (const line of report.courseLines) {
      for (const c of line.counts) assert.ok(ids.has(c.id), `${line.courseId} points at a row that does not exist: ${c.id}`);
    }
  });

  it('semesters are never mistaken for courses (the residency row lists terms)', () => {
    const report = audit(student([nd('CSE 60641')]), rules, '2027-03-01');
    const entered = new Set(report.courseLines.map((l) => l.courseId));
    for (const line of report.courseLines) {
      for (const c of line.counts) assert.ok(entered.has(line.courseId), c.title);
      assert.ok(!line.counts.some((c) => /residence/i.test(c.title)), 'residency counts semesters, not courses');
    }
  });
});

// The sheet may name SEVERAL specialization groups for one course (DGS
// 2026-09-08): a course can then satisfy any one of them, not just one group
// or all five, and the student picks which.
describe('a course listed under several specialization groups', () => {
  // The sheet's one such course is CSE 60876 Research Methods, whose cell
  // spells the five groups out — `alg, hcc, arch, dsai, sys`, separated by
  // commas and spaces where the sheet elsewhere uses a semicolon. CSE 60427
  // and CSE 60641 name a single group each. (Re-pointed 2026-09-18, when the
  // fixture was re-read off the live sheet: CSE 60427 is `hcc` alone there,
  // and the `any` keyword this block used to exercise has left both the
  // Courses tab and the live Categories tab.)
  const rule = (id: string) => rules.courses.get(id)?.[0];

  it('the sheet cell is read as a list', () => {
    assert.deepEqual(
      rule('CSE 60876')?.categoryGroups,
      ['alg', 'hcc', 'arch', 'dsai', 'sys'],
      'commas and spaces separate the codes just as a semicolon does',
    );
    assert.deepEqual(rule('CSE 60427')?.categoryGroups, ['hcc'], 'one group still reads as a list of one');
    assert.deepEqual(rule('CSE 60641')?.categoryGroups, ['sys'], 'one group still reads as a list of one');
    assert.equal(rule('CSE 40113')?.categoryIneligible, true);
  });

  it('offers only the groups the course is listed under, minus those another course covers', () => {
    const s = student([
      nd('CSE 60876', { title: 'Research Methods' }),
      nd('CSE 60641', { title: 'Graduate Operating Systems' }),
    ]);
    const row = audit(s, rules, '2027-03-01').requirements.find((r) => r.id === 'phd.qualifier.categories');
    const offered = row?.groupChoices?.['CSE 60876'] ?? [];
    assert.ok(offered.length > 0, 'its own groups: ' + JSON.stringify(offered));
    assert.ok(!offered.includes('sys'), 'CSE 60641 already covers sys, so it is not offered again: ' + JSON.stringify(offered));
    // "Only the groups it is listed under" has no course left to bite on while
    // the sheet's one multi-group course is listed under all five; the check
    // stays as the invariant a narrower cell would have to honour.
    const listed = rule('CSE 60876')?.categoryGroups ?? [];
    assert.ok(offered.every((g) => listed.includes(g)), 'never a group it is not listed under: ' + JSON.stringify(offered));
    // A course the sheet pins to one group is offered no choice at all.
    assert.equal(row?.groupChoices?.['CSE 60641'], undefined, 'the sheet fixes this course’s group');
  });

  it('a multi-group course can fill any one of them, so it covers whichever is still open', () => {
    const s = student([
      nd('CSE 60876', { title: 'Research Methods' }),
      nd('CSE 60641', { title: 'Graduate Operating Systems' }),
      nd('CSE 60111', { title: 'Complexity and Algorithms' }),
    ]);
    const row = audit(s, rules, '2027-03-01').requirements.find((r) => r.id === 'phd.qualifier.categories');
    assert.equal(row?.status, 'met', String(row?.detail));
    assert.ok((row?.satisfiedBy ?? []).includes('CSE 60876'), JSON.stringify(row?.satisfiedBy));
  });
});

// The specialization and seminar roles on a course's line agree with their
// cards (red-team RT-069, RT-070, 2026-12-10; DECISIONS 2026-09-08: the cell is
// the rows' lists read the other way round, "so the list can never disagree
// with the report").
describe('the specialization and seminar roles match their cards', () => {
  const at = '2026-12-10';
  const fall = (year: number) => ({ season: 'fall' as const, year });
  const spring = (year: number) => ({ season: 'spring' as const, year });
  it('a prior Notre Dame course the Met specialization card counts reads “counts”, though its credit waits (RT-069)', () => {
    const s = phdStudent({
      entryTerm: fall(2025),
      bachelorsAwarded: spring(2025),
      background: { bachelors: 'nd-cse', ndIntegrated: false, graduate: 'none' },
      gpa: 3.7,
      courses: [
        { ...nd('CSE 60427', { term: spring(2024), title: 'Human-Centered Computing Research' }), origin: 'transfer', institution: 'University of Notre Dame', degreeLevel: 'bachelors', registeredLevel: 'undergraduate', countedToward: 'neither' },
        nd('CSE 60321', { term: fall(2025), grade: 'B+' }),
        nd('CSE 60641', { term: fall(2025), grade: 'A-' }),
      ],
    });
    const report = audit(s, rules, at);
    assert.equal(report.requirements.find((r) => r.id === 'phd.qualifier.categories')!.status, 'met');
    const line = report.courseLines.find((l) => l.courseId === 'CSE 60427')!;
    assert.ok(line.counts.some((c) => c.id === 'phd.qualifier.categories' && c.when === 'now'), JSON.stringify(line.counts));
    assert.equal(line.qualifier?.mark, 'counts');
    // Its credit still waits.
    assert.ok(line.counts.some((c) => /regular-course credits/.test(c.title) && c.when === 'later'), JSON.stringify(line.counts));
  });
  it('…but a course from before a separation of five years or more stays pending while the DGS rules (RT-069)', () => {
    const t = (season: 'fall' | 'spring', year: number) => ({ season, year });
    const ms = (id: string, term: { season: 'fall' | 'spring'; year: number }) => ({ ...nd(id, { term }), origin: 'transfer' as const, institution: 'University of Notre Dame', degreeLevel: 'masters' as const });
    const s = phdStudent({
      entryTerm: t('fall', 2026),
      bachelorsAwarded: t('spring', 2017),
      priorMs: 'none',
      gpa: 3.6,
      ndMasters: { term: t('spring', 2019) },
      courses: [ms('CSE 60641', t('fall', 2017)), ms('CSE 60111', t('fall', 2017)), ms('CSE 60321', t('spring', 2018)), ms('CSE 60427', t('spring', 2018)), ms('CSE 60535', t('fall', 2018)), ms('CSE 60762', t('spring', 2019))],
    });
    const report = audit(s, rules, '2026-10-06');
    const cats = report.requirements.find((r) => r.id === 'phd.qualifier.categories')!;
    assert.equal(cats.forfeitReview, true);
    const line = report.courseLines.find((l) => l.courseId === 'CSE 60427')!;
    assert.ok(!line.counts.some((c) => c.id === 'phd.qualifier.categories' && c.when === 'now'), JSON.stringify(line.counts));
    assert.equal(line.qualifier?.mark, 'pending');
  });
  it('a seminar in progress lists the seminar requirement as one it may count toward (RT-070)', () => {
    const counts = audit(phdStudent({ entryTerm: fall(2026), courses: [nd('CSE 63801', { term: fall(2026), credits: 1, grade: 'IP' })] }), rules, at).courseLines.find((l) => l.courseId === 'CSE 63801')!.counts;
    assert.ok(counts.some((c) => c.id === 'phd.seminar' && c.when === 'later'), JSON.stringify(counts));
  });
  it('a course in progress the specialization card places lists it; one whose group is covered does not (RT-070)', () => {
    const report = audit(phdStudent({ entryTerm: fall(2026), courses: [nd('CSE 60641', { term: fall(2026), grade: 'IP' }), nd('CSE 60770', { term: fall(2026), grade: 'IP' })] }), rules, at);
    const placed = report.courseLines.find((l) => l.courseId === 'CSE 60641')!;
    assert.ok(placed.counts.some((c) => c.id === 'phd.qualifier.categories' && c.when === 'later'), JSON.stringify(placed.counts));
    assert.match(placed.qualifier?.text ?? '', /specialization course \(§4\.4\.2\)/);
    assert.equal(placed.qualifier?.mark, 'in_progress');
    const covered = report.courseLines.find((l) => l.courseId === 'CSE 60770')!;
    assert.ok(!covered.counts.some((c) => c.id === 'phd.qualifier.categories'), JSON.stringify(covered.counts));
  });
});

// The invariant RT-069 asked for, over every scenario: each course a Met
// specialization row names counts toward it now on its line.
describe('a Met specialization row’s courses count toward it on their lines', () => {
  it('in every scenario', () => {
    let checked = 0;
    for (const sc of allScenarios()) {
      if (sc.student.program !== 'phd') continue;
      const report = audit(sc.student, buildRules(sc.rules.patch), sc.today);
      const cats = report.requirements.find((r) => r.id === 'phd.qualifier.categories');
      if (cats?.status !== 'met') continue;
      for (const id of cats.satisfiedBy ?? []) {
        const lines = report.courseLines.filter((l) => l.courseId === id);
        assert.ok(lines.some((l) => l.counts.some((c) => c.id === 'phd.qualifier.categories' && c.when === 'now')), `${sc.name} · ${id}`);
        checked++;
      }
    }
    assert.ok(checked > 0);
  });
});

// DGS 2026-12-22 (review of the new design, item 5): “… core knowledge (§4.4.1) ·
// specialization course (§4.4.2): not counted — B- is below the B floor” stood
// beside one green tick. Each part has the mark that is true of it.
describe('the qualifier’s parts each have their own mark', () => {
  const rules = buildRules();
  const fall = (year: number) => ({ season: 'fall' as const, year });
  const lineOf = (grade: 'B-' | 'B' | 'IP') =>
    audit(phdStudent({ entryTerm: fall(2026), courses: [nd('CSE 60111', { term: fall(2026), grade })] }), rules, '2027-02-01').courseLines[0]!.qualifier;
  it('a grade below the floor: the core area counts, the specialization does not', () => {
    assert.deepEqual(lineOf('B-'), {
      mark: 'counts',
      text: 'Algorithms core knowledge (§4.4.1)',
      also: [{ mark: 'excluded', text: 'specialization course (§4.4.2): not counted — B- is below the B floor' }],
    });
  });
  it('a grade that serves both, and a course in progress, keep one line', () => {
    assert.deepEqual(lineOf('B'), { mark: 'counts', text: 'Algorithms core knowledge (§4.4.1) · specialization course (§4.4.2)' });
    assert.deepEqual(lineOf('IP'), { mark: 'in_progress', text: 'Algorithms core knowledge (§4.4.1) · specialization course (§4.4.2)' });
  });
  it('in every scenario no line under a tick says “not counted” or “in progress”', () => {
    let several = 0;
    for (const sc of allScenarios()) {
      for (const l of audit(sc.student, buildRules(sc.rules.patch), sc.today).courseLines) {
        const parts = l.qualifier ? [l.qualifier, ...(l.qualifier.also ?? [])] : [];
        if (parts.length > 1) several++;
        for (const q of parts) if (q.mark === 'counts') assert.doesNotMatch(q.text, /not counted|in progress/, `${sc.name}, ${l.courseId}: ${q.text}`);
        for (const x of courseCellLines(l)) if (x.mark !== 'excluded') assert.doesNotMatch(x.text, /not counted(?! yet)/, `${sc.name}, ${l.courseId}: ${x.text}`);
        assert.equal(new Set(parts.map((q) => q.mark)).size, parts.length, `${sc.name}, ${l.courseId}: one line per mark`);
      }
    }
    assert.ok(several > 0, 'the scenarios hold a course with two lines');
  });
});
