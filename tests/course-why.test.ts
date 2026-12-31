// “Why?” — the course rules as the explanation of a verdict (DGS 2026-12-24: “Use the
// course rule site as the explanation to the verdicts given in the app. Keep the texts short
// and simple.”). Over every invented record: it reads the very rule the engine used, never
// contradicts the verdict beside it, names every course a card counts and gives a word for
// each it does not, and no link carries a student's course to a server.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { courseName, isNotreDameInstitution } from '../src/data/external.ts';
import type { Rules } from '../src/data/types.ts';
import { classify } from '../src/engine/allocate.ts';
import { audit } from '../src/engine/audit.ts';
import type { CourseEntry, Student, Term } from '../src/engine/types.ts';
import { LISTS, courseAnchor, externalAnchor } from '../src/ui/course-answers.ts';
import { ndCourses, universityCourses } from '../src/ui/course-lists.ts';
import { type Listed, courseRule, courseWhy, listingsFor } from '../src/ui/course-why.ts';
import { withoutGrades } from '../src/ui/results-page.ts';
import { allScenarios, buildRules } from './helpers.ts';
import { ndCourse, phdStudent, transferCourse } from './helpers/student.ts';

const runs = allScenarios().map((s) => {
  const rules = buildRules(s.rules?.patch);
  const report = audit(s.student, rules, s.today);
  return { name: s.name, student: s.student, rules, report, list: listingsFor(s.student, rules, report), classified: classify(s.student, rules, s.today).classified };
});
const CARDS = ['phd.qualifier.core', 'phd.qualifier.categories', 'phd.credits.regular', 'phd.credits.total', 'ms.credits.regular', 'ms.credits.total'];
const FALL: Term = { season: 'fall', year: 2026 };
const SPRING: Term = { season: 'spring', year: 2027 };

describe('a course’s “Why?”', () => {
  /** “lead | name: answer | …” */
  const text = (c: CourseEntry, program: 'phd' | 'mscse' = 'phd', rules = buildRules(), mark: 'counts' | 'pending' | 'excluded' = 'counts'): string => {
    const why = courseWhy(c, program, rules, { mark });
    return why === undefined ? '' : [why.lead, ...(why.rule?.answers ?? []).map((a) => (a.of ? `${a.of}: ${a.says}` : a.says))].join(' | ').replaceAll('\u00a0', ' ');
  };

  it('reads the rules the engine used', () => {
    let seen = 0;
    for (const { name, student, rules, classified } of runs)
      for (const cc of classified) {
        const c = cc.entry;
        const ruled = cc.external !== undefined && [cc.external.satisfiesCoreArea, cc.external.transferablePhd, cc.external.transferableMscse].some((x) => x !== undefined);
        if (cc.rule === undefined && !ruled) continue;
        if (c.origin !== 'nd' && !isNotreDameInstitution(c.institution) && !ruled) continue; // another university's course numbered like one of ours
        seen++;
        assert.ok(courseRule(c, student.program, rules)?.href?.endsWith(`#${cc.rule && (c.origin === 'nd' || isNotreDameInstitution(c.institution)) ? courseAnchor(cc.rule.courseId) : externalAnchor(cc.external!)}`), `${name} ${c.courseId}`);
      }
    assert.ok(seen > 700, `${seen}`);
  });

  it('gives each degree its own answer, in the lists’ words', () => {
    assert.equal(text(ndCourse('CSE 60641')), 'The course rules say: | Ph.D. credit: Yes · regular course | Core knowledge: Yes · Operating Systems | Specialization: Yes · Systems and Software');
    assert.equal(text(ndCourse('CSE 40113')), 'The course rules say: | Ph.D. credit: Yes · regular course · 6-credit cap | Core knowledge: Yes · Algorithms | Specialization: Ineligible');
    assert.equal(text(ndCourse('CSE 40437'), 'mscse'), 'The course rules say: | MSCSE credit: With ADGS approval · regular course · 6-credit cap');
    assert.equal(text(ndCourse('CSE 60876')), 'The course rules say: | Ph.D. credit: Yes · regular course | Core knowledge: No | Specialization: Yes · any one category');
    assert.equal(text(ndCourse('CSE 63801', { credits: 1 })), 'The course rules say: | Ph.D. credit: Yes · seminar'); // the qualifier asks for regular courses
    // Each degree's own cap, and none where the sheet has no number for it.
    assert.match(text(ndCourse('CSE 40113'), 'mscse', buildRules({ parameters: { ms_4xxxx_credits_max: '5' } })), /· 5-credit cap$/);
    assert.match(text(ndCourse('CSE 40113'), 'phd', buildRules({ parameters: { phd_4xxxx_cse_credits_max: null } })), /Ph\.D\. credit: Yes · regular course \|/);
    // Another university's.
    const stat = transferCourse('STAT 51200', 'Applied Regression Analysis');
    assert.equal(text(stat), 'The course rules say: | Ph.D. transfer credit: With DGS approval · 9-credit cap | Core knowledge: No');
    assert.equal(text(stat, 'mscse'), 'The course rules say: | MSCSE transfer credit: With ADGS approval · 9-credit cap');
    const unnumbered = buildRules({ external: [{ university: 'PURDUE UNIVERSITY', course_id: 'N/A', course_title: 'Invented Course', transferable_PhD: 'yes', transferable_MSCSE: 'yes' }] });
    assert.match(text(transferCourse('N/A', 'Invented Course'), 'phd', unnumbered), /\| The DGS first decides whether it is a CSE course\.$/);
    assert.match(text(transferCourse('N/A', 'Invented Course'), 'mscse', unnumbered), /\| The ADGS first decides whether it is a CSE course\.$/);
  });

  it('a rule that changed: the rules of the course’s own semester, and what the handbook refuses whatever the cell says', () => {
    assert.match(text(ndCourse('CSE 50502')), /^For Fall 2026, the course rules say: \| Ph\.D\. credit: Yes /);
    assert.match(text(ndCourse('CSE 50502', { term: SPRING })), /^For Spring 2027, the course rules say: \| Ph\.D\. credit: No \|/);
    const rules = buildRules({ courses: [{ course_id: 'CSE 50502', rules_effective_term: 'Fall 2026', set: { counts_toward_mscse: 'yes' } }] });
    assert.equal(text(ndCourse('CSE 50502'), 'mscse', rules), 'For Fall 2026, the course rules say: | MSCSE credit: No'); // §3.6.1
  });

  it('beside “not counted”, says that the course itself can', () => {
    assert.match(text(ndCourse('CSE 60641'), 'phd', buildRules(), 'excluded'), /^The course itself can count\. The course rules say: \| Ph\.D\. credit: Yes /);
    assert.match(text(ndCourse('CSE 50502', { term: SPRING }), 'phd', buildRules(), 'excluded'), /^For Spring 2027, the course rules say: \| Ph\.D\. credit: No /);
    let seen = 0;
    for (const { name, student, rules, report } of runs)
      for (const l of report.courseLines) {
        const c = student.courses[l.entryIndex ?? -1];
        const why = c && courseWhy(c, student.program, rules, l);
        const credit = why?.rule?.credit;
        if (credit === undefined) continue;
        const said = `${name} ${l.courseId}: “${l.text}” beside “${why!.lead} ${credit}”`;
        if (l.mark === 'counts' || l.mark === 'in_progress') assert.ok(credit !== 'no' || c!.ndPosted !== undefined || c!.fromNdTranscript === true, said);
        if (/the course rules say (?:this course|it) does not count|the A?DGS decided this .* does not transfer/.test(l.text)) assert.equal(credit, 'no', said);
        if (l.mark === 'excluded') { seen++; assert.equal(why!.lead.startsWith('The course itself can count.'), credit !== 'no', said); }
      }
    assert.ok(seen > 60, `${seen}`);
  });

  it('stands only where it adds to the verdict’s own line', () => {
    const elsewhere = transferCourse('CS 59999', 'Invented Course', { institution: 'Invented State University' });
    assert.equal(text(elsewhere, 'phd', buildRules(), 'pending'), 'Not in the course rules yet: the DGS decides.');
    assert.equal(text(elsewhere, 'mscse', buildRules(), 'pending'), 'Not in the course rules yet: the ADGS decides.');
    // Its credit is refused, and its core knowledge still waits.
    const why = courseWhy(elsewhere, 'phd', buildRules(), { mark: 'excluded', qualifier: { mark: 'pending', text: '' } });
    assert.equal(why?.lead, 'Not in the course rules yet: the DGS decides.');
    assert.equal(text(elsewhere), '', 'credit the Graduate School has accepted waits for nobody');
    assert.equal(text(elsewhere, 'phd', buildRules(), 'excluded'), '', 'refused for a reason its line gives');
    for (const id of ['CSE 69999', 'MATH 40210', 'CSE 20110']) assert.equal(text(ndCourse(id), 'phd', buildRules(), 'pending'), '', `${id}: its line says it`);
    const unread = { ...buildRules({ external: [] }), tabsNotLoaded: ['external' as const] };
    assert.equal(text(elsewhere, 'phd', unread, 'pending'), 'The DGS’s rulings on courses of other universities could not be loaded just now.');
    // Notre Dame's other departments have a tab of their own (DGS 2026-12-26); CSE's courses do not wait for it.
    const noNonCse = { ...buildRules(), tabsNotLoaded: ['noncse' as const] };
    assert.equal(text(ndCourse('EE 69991'), 'phd', noNonCse, 'pending'), 'The DGS’s rulings on Notre Dame courses outside CSE could not be loaded just now.');
    assert.equal(text(ndCourse('CSE 69999'), 'phd', noNonCse, 'pending'), '');
    assert.equal(text(elsewhere, 'phd', noNonCse, 'pending'), 'Not in the course rules yet: the DGS decides.');
  });

  it('a course of an earlier Notre Dame program: its own row, and the ruling on its transfer', () => {
    const c = transferCourse('CSE 60111', 'Complexity and Algorithms', { institution: 'University of Notre Dame' });
    const row = (course_id: string, course_title: string, answer: string) => ({ university: 'UNIVERSITY OF NOTRE DAME', course_id, course_title, transferable_PhD: answer });
    const rules = buildRules({ external: [row('CSE 60111', 'Complexity and Algorithms', 'no'), row('MATH 60999', 'Invented Course', 'yes')] });
    assert.match(text(c, 'phd', rules, 'excluded'), /^The course rules say: \| Ph\.D\. credit: Yes · regular course \| Transfer credit: No \| Core knowledge: Yes · Algorithms \|/);
    // The public lists draw no ruling on a Notre Dame course: no link that would find nothing.
    const only = transferCourse('MATH 60999', 'Invented Course', { institution: 'University of Notre Dame' });
    assert.match(text(only, 'phd', rules), /^The course rules say: \| Ph\.D\. transfer credit: Yes/);
    assert.equal(courseRule(only, 'phd', rules)?.href, undefined);
  });

  it('a cell that could not be read is not “No”', () => {
    const rules = buildRules({ courses: [{ course_id: 'CSE 60641', set: { core_area: 'no such area' } }] });
    assert.match(text(ndCourse('CSE 60641'), 'phd', rules), /Core knowledge: Not yet decided/);
  });

  it('is short', () => {
    for (const { name, student, rules } of runs)
      for (const c of student.courses) {
        const answers = courseRule(c, student.program, rules)?.answers ?? [];
        assert.ok(answers.length <= 4, name);
        for (const a of answers) assert.ok(`${a.of ?? ''}: ${a.says}`.length <= 90, `${name}: ${a.of}: ${a.says}`);
      }
  });
});

describe('a card’s “Why?”', () => {
  /** What a card says, a string per heading. */
  const say = (g: Listed): string => g.courses.map((c) => `${c.name}${c.times ? ` ×${c.times}` : ''}${c.says ? ` (${c.says})` : ''}`).join(', ') || 'none yet';
  const of = (card: string, courses: CourseEntry[], extra: Partial<Student> = {}, rules: Rules = buildRules()): Record<string, string> => {
    const student = phdStudent({ entryTerm: FALL, courses, ...extra });
    const list = listingsFor(student, rules, audit(student, rules, '2027-06-01'));
    return Object.fromEntries((list(card) ?? []).map((g) => [g.name, say(g)]));
  };
  const os = ndCourse('CSE 60641', { grade: 'A', term: FALL });

  it('reads each rule once across all cards and starts fresh for a new report', (t) => {
    const rules = buildRules();
    const student = phdStudent({ courses: [os] });
    const report = audit(student, rules, '2027-06-01');
    const reads = t.mock.method(rules.courses, 'get');
    const list = listingsFor(student, rules, report);
    assert.ok(list('phd.qualifier.core'));
    assert.ok(list('phd.qualifier.categories'));
    assert.ok(list('phd.credits.regular'));
    list('phd.credits.total');
    assert.equal(reads.mock.callCount(), 1);
    const empty = phdStudent();
    assert.equal(listingsFor(empty, rules, audit(empty, rules, '2027-06-01'))('phd.qualifier.core'), undefined);
  });

  it('puts each course under its headings in the course rules', () => {
    assert.deepEqual(of('phd.qualifier.core', [os]), { 'Operating Systems': 'CSE 60641', Algorithms: 'none yet', 'Computer Architecture': 'none yet' });
    assert.equal(of('phd.qualifier.categories', [os])['Systems and Software'], 'CSE 60641');
    const seminar = ndCourse('CSE 63801', { grade: 'S', credits: 1, term: FALL });
    const research = ndCourse('CSE 98900', { grade: 'S', term: FALL });
    assert.deepEqual(of('phd.credits.regular', [os, seminar, research, { ...research, term: SPRING }]), { 'Regular course': 'CSE 60641', 'Not a regular course': 'CSE 63801 (seminar), CSE 98900 ×2 (research)' });
    const [unlisted, never] = [ndCourse('CSE 69999', { grade: 'A', term: FALL }), ndCourse('MATH 40210', { grade: 'A', term: FALL })];
    assert.deepEqual(of('phd.credits.total', [os, seminar, unlisted, never]), { 'Can count for the Ph.D.': 'CSE 60641, CSE 63801', 'Does not count for the Ph.D.': 'MATH 40210', 'Not decided yet': 'CSE 69999' });
    // An answer the course still waits for is said where the card would count it.
    assert.equal(of('phd.credits.regular', [ndCourse('CSE 40437', { grade: 'A', term: FALL })])['Regular course'], 'CSE 40437 (with DGS approval)');
    // One number at two universities is two courses.
    const elsewhere = ['PURDUE UNIVERSITY', 'INVENTED STATE UNIVERSITY'].map((institution) => transferCourse('CS 50000', 'Invented Course', { institution, grade: institution.startsWith('P') ? 'A' : 'C' }));
    const both = buildRules({ external: elsewhere.map((c) => ({ university: c.institution!, course_id: c.courseId, course_title: c.title!, transferable_PhD: 'yes' })) });
    assert.equal(of('phd.credits.regular', elsewhere, { priorMs: 'completed' }, both)['Transfer credit'], 'CS 50000, CS 50000 (does not transfer)');
  });

  it('gives each course that waits a word, or a heading that names the approval', () => {
    let seen = 0;
    for (const { name, student, report, list } of runs)
      for (const card of CARDS.filter((x) => x.includes('.credits.'))) {
        const waiting = (report.requirements.find((r) => r.id === card)?.contributions ?? []).filter((k) => k.kind === 'waiting' || k.kind === 'plan').map((k) => courseName(student.courses[k.entryIndex!]!));
        const listed = list(card);
        for (const n of waiting) {
          seen++;
          const on = (listed ?? []).filter((g) => g.courses.some((c) => c.name === n));
          assert.ok(on.some((g) => /with A?DGS approval$|^Not decided yet$|^Rulings not loaded$/.test(g.name) || g.courses.some((c) => c.name === n && c.says !== undefined)), `${name} ${card}: ${n} waits, and “Why?” says ${JSON.stringify(on)}`);
        }
      }
    assert.ok(seen > 200, `${seen}`);
  });

  it('a course that fits any category stands under the one the card counts it for', () => {
    const any = ndCourse('CSE 60876', { grade: 'A', term: FALL });
    const held = of('phd.qualifier.categories', [{ ...any, assignedGroup: 'dsai' }]);
    assert.equal(held['Data Science and Artificial Intelligence'], 'CSE 60876 (fits any one category)');
    // The pick would cost a category: the card sets it aside, and so does “Why?”.
    const aside = of('phd.qualifier.categories', [{ ...any, assignedGroup: 'alg' }, ndCourse('CSE 60111', { grade: 'A', term: FALL })]);
    assert.equal(aside['Algorithms'], 'CSE 60111');
    assert.equal(Object.values(aside).filter((t) => t === 'CSE 60876 (fits any one category)').length, 1);
    let seen = 0;
    for (const { name, rules, report, list } of runs) {
      const row = report.requirements.find((r) => r.id === 'phd.qualifier.categories');
      for (const [id, code] of Object.entries(row?.placedIn ?? {})) {
        const g = rules.categoryGroups.find((x) => x.code === code)!;
        seen++;
        assert.match(row!.detail, new RegExp(`${id}[^·]*? → ${g.name}`), `${name}: the card’s own list`);
        assert.ok(list(row!.id)!.find((x) => x.name === g.name)?.courses.some((c) => c.name === id), `${name}: ${id} not under ${g.name}`);
      }
    }
    assert.ok(seen > 15, `${seen}`);
  });

  it('asks for no more categories once the courses in progress complete them', () => {
    const three = ['CSE 60111', 'CSE 60321', 'CSE 60641'].map((id, i) => ndCourse(id, { grade: i === 2 ? 'IP' : 'A', term: i === 2 ? SPRING : FALL }));
    const student = phdStudent({ entryTerm: FALL, courses: three });
    const listed = listingsFor(student, buildRules(), audit(student, buildRules(), '2027-02-01'))('phd.qualifier.categories')!;
    assert.deepEqual(listed.map((g) => [g.name, say(g), g.href]), [['Algorithms', 'CSE 60111', undefined], ['Architecture', 'CSE 60321', undefined], ['Systems and Software', 'CSE 60641', undefined]]);
  });

  it('a core course being taken at another university is on its area’s list', () => {
    const student = phdStudent({ entryTerm: { season: 'spring', year: 2027 }, priorMs: 'in_progress' as never, courses: [transferCourse('CS 50300', 'Operating Systems', { grade: 'IP', term: FALL, degreeLevel: 'masters' })] });
    const report = audit(student, buildRules(), '2026-11-01');
    assert.match(report.requirements.find((r) => r.id === 'phd.qualifier.core.os')!.detail, /^In progress: CS 50300/);
    assert.equal(say(listingsFor(student, buildRules(), report)('phd.qualifier.core')!.find((g) => g.name === 'Operating Systems')!), 'CS 50300');
  });

  it('nothing to explain: no course, or total credits every course simply counts toward', () => {
    for (const card of CARDS) assert.deepEqual(of(card, []), {}, card);
    assert.deepEqual(of('phd.credits.total', [os]), {});
    assert.deepEqual(of('phd.credits.nd', [os]), {}, 'the nine at Notre Dame repeats the 24');
    assert.notDeepEqual(of('phd.credits.total', [os, ndCourse('CSE 60111', { grade: 'F', term: FALL })]), {});
  });

  it('says in a few words why a listed course does not count', () => {
    const at = (card: string, heading: string, ...courses: CourseEntry[]) => of(card, courses)[heading];
    assert.equal(at('phd.qualifier.categories', 'Systems and Software', { ...os, grade: 'B-' }), 'CSE 60641 (B- is below the B floor)');
    for (const grade of ['F', 'W', 'V', 'U'] as const) assert.equal(at('phd.qualifier.core', 'Operating Systems', { ...os, grade }), 'CSE 60641 (earns no credit)', grade);
    // The cap that is full, by name: four courses from outside CSE, one too many.
    const outside = [['CSE 60876', 'MATH 60850'], ['CSE 60770', 'EE 60770'], ['CSE 60762', 'PHYS 60762'], ['CSE 60427', 'ACMS 60427']] as const;
    const rules = buildRules({ courses: outside.map(([from, to]) => ({ course_id: from, set: { course_id: to, title: to, category_group: '', counts_toward_phd: 'yes' } })) });
    const said = of('phd.credits.regular', outside.map(([, id]) => ndCourse(id, { grade: 'A', term: FALL })), {}, rules)['Regular course'] ?? '';
    assert.equal(said.match(/\(over the 9-credit non-CSE cap\)/g)?.length, 1, said);
    // “Can count …”, since a bare “Counts” stood beside “(earns no credit)”.
    assert.deepEqual(of('phd.credits.total', [{ ...os, grade: 'C-' }]), { 'Can count for the Ph.D.': 'CSE 60641 (earns no credit)' });
  });

  it('names a course taken again once, by the attempt that counts', () => {
    const again = (first: string, second: string): CourseEntry[] => [{ ...os, grade: first as CourseEntry['grade'] }, { ...os, grade: second as CourseEntry['grade'], term: SPRING }];
    assert.equal(of('phd.qualifier.core', again('A', 'A'))['Operating Systems'], 'CSE 60641');
    assert.equal(of('phd.qualifier.core', again('F', 'B'))['Operating Systems'], 'CSE 60641');
    // Research adds up: a semester that earned nothing is not hidden behind one that did.
    const research = (grade: 'S' | 'U', term: Term): CourseEntry => ndCourse('CSE 98900', { grade, term, credits: 6 });
    assert.deepEqual(of('phd.credits.total', [research('S', FALL), research('U', SPRING)]), { 'Can count for the Ph.D.': 'CSE 98900, CSE 98900 (earns no credit)' });
    assert.equal(of('phd.qualifier.categories', again('C', 'A'))['Systems and Software'], 'CSE 60641');
    assert.equal(of('phd.qualifier.categories', again('A', 'B-'))['Systems and Software'], 'CSE 60641 (B- is below the B floor)');
    // The retake is under way: it counts here once passed with a B, while its credit counts once.
    const student = phdStudent({ entryTerm: FALL, courses: again('B-', 'IP') });
    const now = listingsFor(student, buildRules(), audit(student, buildRules(), '2027-02-01'))('phd.qualifier.categories')!.find((g) => g.name === 'Systems and Software')!;
    assert.deepEqual([say(now), now.href], ['CSE 60641', undefined]);
    // Several courses can share a number, too: each is one.
    const topics = ['Invented Topic One', 'Invented Topic Two'].map((t) => transferCourse('CS 59100', t));
    const rules = buildRules({ external: topics.map((c) => ({ university: 'PURDUE UNIVERSITY', course_id: c.courseId, course_title: c.title!, transferable_PhD: 'yes' })) });
    assert.equal(of('phd.credits.regular', topics, { priorMs: 'completed' }, rules)['Transfer credit'], 'CS 59100 ×2');
  });

  it('names every course the card counts, and gives a word for each other one', () => {
    let seen = 0;
    for (const { name, student, report, list } of runs)
      for (const card of CARDS.filter((x) => x.includes('.credits.'))) {
        const row = report.requirements.find((r) => r.id === card);
        const listed = list(card);
        if (row === undefined || listed === undefined) continue;
        const counted = new Set((row.contributions ?? []).map((k) => courseName(student.courses[k.entryIndex!]!)));
        const on = new Set(listed.flatMap((g) => g.courses.filter((c) => c.counted).map((c) => c.name)));
        for (const n of counted) { seen++; assert.ok(on.has(n), `${name} ${card}: ${n} counts, and “Why?” does not list it`); }
        for (const g of listed)
          for (const c of g.courses) {
            if (c.counted) assert.ok(counted.has(c.name), `${name} ${card}: ${c.name} under “${g.name}”`);
            else if (/^(Can count for|Regular course|Transfer credit)/.test(g.name)) assert.ok(c.says, `${name} ${card}: ${c.name} under “${g.name}” without a word, and the card does not count it`);
            if (/^Does not count/.test(g.name)) assert.equal(c.counted, false, `${name} ${card}: ${c.name}`);
          }
      }
    assert.ok(seen > 1000, `${seen}`);
  });

  it('names the limit that stopped a course, an undergraduate’s too', () => {
    let seen = 0;
    for (const { name, student, rules, report, list } of runs)
      for (const l of report.courseLines) {
        const c = student.courses[l.entryIndex ?? -1];
        const limit = /^not counted — (over the [^(;—]+?)(?= \(| —|;|$)/.exec(l.text)?.[1];
        const card = `${student.program === 'phd' ? 'phd' : 'ms'}.credits.total`;
        if (c === undefined || limit === undefined || !report.requirements.some((r) => r.id === card) || !['yes', 'dgs_approval', 'adgs_approval'].includes(courseRule(c, student.program, rules)?.credit ?? '')) continue; // nothing the rules say of it
        seen++;
        const on = (list(card) ?? []).flatMap((g) => g.courses).filter((x) => x.name === courseName(c));
        // On the Ph.D.’s total, Notre Dame’s credits over the nine still count: the other limit is why.
        assert.ok(on.some((x) => x.says === limit || (x.says !== undefined && limit.endsWith(x.says.replace('over the ', '')))), `${name} ${l.courseId}: “${limit}”, and “Why?” says ${JSON.stringify(on)}`);
      }
    assert.ok(seen > 25, `${seen}`);
  });

  it('credit the Graduate School has accepted counts, whatever the rules say', () => {
    const c = transferCourse('CS 59000', 'Special Topics', { ndPosted: { term: FALL, credits: 3 }, degreeLevel: 'masters' });
    assert.equal(courseRule(c, 'phd', buildRules())?.credit, 'no');
    assert.equal(of('phd.credits.total', [c], { priorMs: 'completed' })['Accepted on your Notre Dame record'], 'CS 59000');
    assert.equal(courseWhy(c, 'phd', buildRules(), { mark: 'counts' })?.lead, 'Already accepted on your Notre Dame record. The course rules say:');
  });

  it('names every course that fills an area or a category, an earlier Notre Dame program’s too', () => {
    let seen = 0;
    for (const { name, student, report, list } of runs)
      for (const card of ['phd.qualifier.core', 'phd.qualifier.categories']) {
        if (student.program !== 'phd') continue;
        const on = (list(card) ?? []).flatMap((g) => g.courses.filter((c) => c.counted).map((c) => c.name));
        for (const r of report.requirements.filter((x) => x.id === card || x.id.startsWith(`${card}.`)))
          for (const id of [...(r.satisfiedBy ?? []), ...(r.pendingBy ?? [])]) { seen++; assert.ok(on.includes(id), `${name} ${r.id}: ${id} not among ${on.join(', ')}`); }
      }
    assert.ok(seen > 900, `${seen}`);
  });

  it('shows where to find a course only while one is still asked for', () => {
    for (const { name, rules, report, list } of runs)
      for (const card of CARDS)
        for (const g of list(card) ?? []) {
          if (g.courses.length === 0) assert.ok(g.href, `${name} ${card}: “${g.name}: none yet” on a card that asks for no more`);
          if (g.href === undefined) continue;
          const id = card === 'phd.qualifier.core' ? `${card}.${rules.coreAreas.find((a) => a.name === g.name)!.code}` : card;
          assert.notEqual(report.requirements.find((r) => r.id === id)?.status, 'met', `${name} ${id}`);
          assert.ok(g.courses.every((c) => !c.counted), `${name} ${id}`);
          const code = card === 'phd.qualifier.core' ? id.slice(card.length + 1) : rules.categoryGroups.find((x) => x.name === g.name)!.code;
          assert.ok(g.href.includes(`=${code}&`), `${name}: ${g.name} leads to ${g.href}`);
        }
    // …and an open area always does.
    assert.match(listingsFor(phdStudent({ entryTerm: FALL, courses: [os] }), buildRules(), audit(phdStudent({ entryTerm: FALL, courses: [os] }), buildRules(), '2027-06-01'))('phd.qualifier.core')![1]!.href ?? '', /core=algorithms&/);
  });

  it('counts a course in part by the figures of the card itself', () => {
    const part = runs.flatMap(({ list }) => CARDS.flatMap((card) => (list(card) ?? []).flatMap((g) => g.courses.map((c) => c.says ?? '')))).filter((t) => / of .* credits/.test(t));
    assert.ok(part.length > 8, `${part.length}`);
    for (const t of part) assert.match(t, /^[\d.]+ of [\d.]+ credits, the rest over the /, t);
  });

  it('reads only sentences the engine writes', () => {
    // What course-why.ts looks for in a line's text. A rewording there has to be followed here.
    const engine = ['allocate', 'audit'].map((f) => readFileSync(new URL(`../src/engine/${f}.ts`, import.meta.url), 'utf8')).join('\n');
    for (const phrase of ['superseded by the ', 'credits count once', 'not counted here — the same course as ', 'Incomplete (I) past its deadline', 'a passed grade below ', ' limits the rest)', 'specialization course (§4.4.2): not counted — ', 'on your Notre Dame record'])
      assert.ok(engine.includes(phrase), `no line says “${phrase}” any more`);
  });

  it('a tab that did not load is not “not decided yet”', () => {
    const rules = { ...buildRules({ external: [] }), tabsNotLoaded: ['external' as const] };
    const said = of('phd.credits.total', [transferCourse('CS 50300', 'Operating Systems')], { priorMs: 'completed' }, rules);
    assert.deepEqual(said, { 'Rulings not loaded': 'CS 50300' });
    assert.equal(of('phd.qualifier.core', [transferCourse('CS 50300', 'Operating Systems')], { priorMs: 'completed' }, rules)['Operating Systems'], 'CS 50300 (ruling not loaded)');
    const noNonCse = { ...buildRules(), tabsNotLoaded: ['noncse' as const] };
    assert.deepEqual(of('phd.credits.total', [ndCourse('EE 69991'), ndCourse('CSE 69999')], {}, noNonCse), { 'Not decided yet': 'CSE 69999', 'Rulings not loaded': 'EE 69991' });
  });

  it('holds no grade, nor a word for one, once Print has reworded it (DGS 2026-11-22)', () => {
    for (const { name, list } of runs)
      for (const card of CARDS)
        for (const g of list(card) ?? [])
          for (const c of g.courses) assert.doesNotMatch(withoutGrades(c.says ?? ''), /\bpassed\b|fail|withdr|audit|incomplete|\b[A-DF][+-]?(?= is below)/i, `${name}: ${c.name} (${c.says})`);
  });
});

describe('the links', () => {
  it('lead to rows the public lists draw', () => {
    let seen = 0;
    for (const { name, student, rules } of runs) {
      const drawn = new Set([...ndCourses(rules, FALL).map((r) => courseAnchor(r.courseId)), ...universityCourses(rules.external).flatMap((u) => u.rows.map(externalAnchor))]);
      for (const c of student.courses) {
        const href = courseRule(c, student.program, rules)?.href;
        if (href === undefined) continue;
        const [, file, view, id] = /^\.\/([a-z-]+\.html)\?view=(phd|mscse)#(.+)$/.exec(href) ?? [];
        seen++;
        assert.ok(Object.values(LISTS).some((l) => l.file === file) && drawn.has(id!), `${name}: ${href}`);
        assert.equal(view, student.program, `${name}: ${href}`); // the page opens for the student's degree, and does not ask (DGS 2026-12-29)
      }
    }
    assert.ok(seen > 700, `${seen}`);
  });

  it('each row of another university has an address of its own', () => {
    const rules = buildRules({
      external: [
        { university: 'PURDUE UNIVERSITY', course_id: 'CS 59100', course_title: 'Invented Topic One', transferable_PhD: 'yes' },
        { university: 'PURDUE UNIVERSITY', course_id: 'CS 59100', course_title: 'Invented Topic Two', transferable_PhD: 'no' },
        { university: 'PURDUE UNIVERSITY', course_id: 'N/A', course_title: 'Invented Course', transferable_PhD: 'yes' },
      ],
    });
    const ids = universityCourses(rules.external).flatMap((u) => u.rows.map(externalAnchor));
    assert.equal(new Set(ids).size, ids.length);
    assert.ok(ids.includes('purdue-university-CS-59100-Invented-Topic-One') && ids.includes('purdue-university-Invented-Course'), ids.join(' '));
  });

  it('carry nothing of the student to a server but the degree, as the page’s own tab does: a course or a university stands only after the “#”', () => {
    for (const { name, list } of runs)
      for (const card of CARDS)
        for (const g of list(card) ?? []) {
          assert.ok(g.href === undefined || /^\.\/courses\.html\?(?:core|category)=[a-z_-]+&view=phd#all-courses$/.test(g.href), `${name}: ${g.href}`);
          for (const c of g.courses) assert.ok(c.href === undefined || /^\.\/[a-z-]+\.html\?view=(?:phd|mscse)#/.test(c.href), `${name}: ${c.href}`);
        }
  });
});
