// The three pages of course rules (DGS 2026-12-22): which course is on which, in
// what order, and one search over the three. Invented rows only.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { rulesFromCsvTexts } from '../src/data/assemble.ts';
import { isCseNumber } from '../src/data/course-id.ts';
import { serializeCsv } from '../src/data/csv.ts';
import { classify } from '../src/engine/allocate.ts';
import { audit } from '../src/engine/audit.ts';
import type { CourseEntry, Student } from '../src/engine/types.ts';
import { LISTS, LIST_ORDER, capNote, coreAreaOf, cseUndecided, listOfPath, outsideBelow60000, sharedCap, sharedCapExternal, universityAnchor } from '../src/ui/course-answers.ts';
import { beyondOutsideCap, courseLists, ndCourses, universityCourses, wordsOf } from '../src/ui/course-lists.ts';
import { buildRules, fixtureCsvTexts } from './helpers.ts';

const term = { season: 'fall' as const, year: 2026 };
const row = (university: string, course_id: string, course_title: string, cells: Record<string, string> = {}): Record<string, string> => ({ university, course_id, course_title, satisfies_core_area: 'none', transferable_PhD: 'yes', transferable_MSCSE: 'adgs_approval', ...cells });

/** Rules whose two tabs of Notre Dame courses hold these rows only, each in its own. */
const ndRules = (rows: Record<string, string>[]): ReturnType<typeof buildRules> => {
  const texts = fixtureCsvTexts();
  const cols = texts.courses.split('\n')[0]!.split(',');
  const usual: Record<string, string> = { title: 'Example Course', credit_min: '3', credit_max: '3', credits_default: '3', course_type: 'regular', active: 'yes', dgs_reviewed: 'yes' };
  const tab = (cse: boolean): string => serializeCsv([cols, ...rows.filter((r) => isCseNumber(r.course_id!) === cse).map((r) => cols.map((c) => r[c] ?? usual[c] ?? ''))]);
  return rulesFromCsvTexts({ ...texts, courses: tab(true), noncse: tab(false) }, { source: 'snapshot', syncedAt: '2026-08-31T00:00:00Z' });
};

describe('which course is on which page', () => {
  it('every Notre Dame course is on exactly one of the first two', () => {
    const rules = buildRules();
    const all = ndCourses(rules, term);
    assert.equal(all.length, rules.courses.size);
    const count = courseLists(rules, term).count('');
    assert.equal(count.cse! + count['non-cse']!, all.filter((r) => r.active).length);
    for (const id of ['CSE 60641', 'cse 60641']) assert.ok(isCseNumber(id));
    for (const id of ['CSEG 60641', 'EE 60641', 'ACMS 60880']) assert.ok(!isCseNumber(id), id);
  });
  it('a course of Notre Dame and a row nobody has decided stay off the third', () => {
    const rules = buildRules({
      external: [
        row('Example Harbour University', 'CS 200', 'Decided'),
        row('UNIVERSITY OF NOTRE DAME', 'EE 60001', 'An earlier Notre Dame program'),
        row('Example Harbour University', 'CS 300', 'Pasted, not decided', { satisfies_core_area: '', transferable_PhD: '', transferable_MSCSE: '' }),
      ],
    });
    assert.deepEqual(universityCourses(rules.external).map((u) => [u.university, u.rows.map((r) => r.title)]), [['Example Harbour University', ['Decided']]]);
  });
  it('universities by their folded names, printed as the sheet has them; courses by number, those without one last', () => {
    const rules = buildRules({
      external: [
        row('The University of Example Bay', 'CS 1010', 'B'),
        row('EXAMPLE COLLEGE OFFICIAL DOCUMENT', 'CS 9', 'Late'),
        row('EXAMPLE COLLEGE OFFICIAL DOCUMENT', 'N/A', 'No number'),
        row('EXAMPLE COLLEGE OFFICIAL DOCUMENT', 'CS 10', 'Two'),
        row('EXAMPLE COLLEGE OFFICIAL DOCUMENT', 'CS 10', 'One'),
      ],
    });
    assert.deepEqual(universityCourses(rules.external).map((u) => [u.university, universityAnchor(u.key), u.rows.map((r) => `${r.courseId} ${r.title}`)]), [
      ['EXAMPLE COLLEGE OFFICIAL DOCUMENT', 'example-college-official-document', ['CS 9 Late', 'CS 10 One', 'CS 10 Two', 'N/A No number']],
      ['The University of Example Bay', 'university-of-example-bay', ['CS 1010 B']],
    ]);
  });
});

// The pages print a row's answers and the allowance beside them from course-lists.ts; the
// self-check counts by classify(). A seminar from outside CSE stood on the page without the
// nine credits the MSCSE counts it in (review 2026-12-22).
describe('the pages say of a course what the self-check does with it', () => {
  const ANSWERS = ['yes', 'no', 'dgs_approval', 'adgs_approval', ''];
  const TYPES = ['regular', 'seminar', 'research', 'independent', 'project'];
  const student = (program: 'mscse' | 'phd', course: CourseEntry, priorMs: Student['priorMs']): Student => ({ program, entryTerm: { season: 'fall', year: 2025 }, priorMs, courses: [course], milestones: {}, attestations: {} }) as Student;
  it('Notre Dame’s courses: every level, type and answer, in CSE and outside it', () => {
    const rows: Record<string, string>[] = [];
    for (const dept of ['CSE', 'EE']) for (const level of [3, 4, 5, 6, 7]) for (const [t, course_type] of TYPES.entries()) for (const [a, answer] of ANSWERS.entries()) {
      rows.push({ course_id: `${dept} ${level}09${t}${a}`, level: String(level), course_type, counts_toward_mscse: answer, counts_toward_phd: answer });
    }
    const rules = ndRules(rows);
    const listed = ndCourses(rules, term);
    assert.equal(listed.length, rows.length);
    for (const r of listed) for (const program of ['mscse', 'phd'] as const) {
      const c = classify(student(program, { courseId: r.courseId, title: r.title, credits: 3, term, grade: 'A', origin: 'nd' }, 'none'), rules, '2026-12-22').classified[0]!;
      const answer = program === 'mscse' ? r.countsTowardMscse : r.countsTowardPhd;
      const what = `${r.courseId} ${r.courseType} “${answer}” ${program}`;
      assert.equal(answer === 'no', c.ineligibleReason !== undefined, `${what}: ${c.ineligibleReason}`);
      if (answer === undefined || answer === 'no') continue;
      const engine = c.caps.includes('fourk') ? 'below-60000' : c.caps.includes('noncse') ? 'outside-cse' : undefined;
      assert.equal(sharedCap(r, program), engine, what);
      assert.equal(capNote(rules, sharedCap(r, program), program) !== undefined, engine !== undefined, what);
    }
  });
  it('more than nine credits from outside CSE count only toward the Ph.D.’s total, as the key of ND non-CSE courses says (DGS 2026-12-23)', () => {
    const ids = [1, 2, 3, 4, 5].map((n) => `EE 6000${n}`);
    const rules = ndRules(ids.map((course_id) => ({ course_id, level: '6', counts_toward_mscse: 'yes', counts_toward_phd: 'yes' })));
    const have = (program: 'mscse' | 'phd'): unknown[] => {
      const courses = ids.map((courseId) => ({ courseId, credits: 3, term, grade: 'A', origin: 'nd' }) as CourseEntry);
      const { requirements } = audit({ ...student(program, courses[0]!, 'none'), courses }, rules, '2028-12-23');
      return ['total', 'regular'].map((what) => requirements.find((r) => r.id === `${program === 'mscse' ? 'ms' : 'phd'}.credits.${what}`)?.progress).map((p) => p && [p.have, p.need]);
    };
    assert.deepEqual(have('phd'), [[15, 60], [9, 24]]);
    assert.deepEqual(have('mscse'), [[9, 30], [9, 24]]);
    assert.equal(beyondOutsideCap(rules), 'beyond nine, they count only toward the Ph.D.’s 60 credits');
    const withNumbers = (n: Record<string, number | undefined>) => ({ parameters: { number: (key: string) => (key in n ? n[key] : rules.parameters.number(key)) } }) as unknown as typeof rules;
    assert.equal(beyondOutsideCap(withNumbers({ ms_noncse_credits_max: 6 })), 'beyond it, they count only toward the Ph.D.’s 60 credits');
    assert.equal(beyondOutsideCap(withNumbers({ phd_total_credits_min: undefined })), undefined);
  });
  it('other universities’ courses: by the list of codes, the DGS’s box, and without a number', () => {
    const cells = (answer: string, box: string): Record<string, string> => ({ satisfies_core_area: 'none', transferable_PhD: answer, transferable_MSCSE: answer, 'is_cse override': box });
    const external = ['yes', 'no', 'dgs_approval', 'adgs_approval'].flatMap((answer) => [
      row('Example Harbour University', 'CS 600', `In CSE ${answer}`, cells(answer, 'FALSE')),
      row('Example Harbour University', 'MATH 600', `Outside ${answer}`, cells(answer, 'FALSE')),
      row('Example Harbour University', 'MATH 601', `Outside, but ticked ${answer}`, cells(answer, 'TRUE')),
      row('Example Harbour University', 'N/A', `No number ${answer}`, cells(answer, 'FALSE')),
    ]);
    const rules = buildRules({ external });
    const codes = rules.parameters.codeList('cse_subject_codes');
    const listed = universityCourses(rules.external).flatMap((u) => u.rows);
    assert.equal(listed.length, external.length);
    let held = 0;
    for (const r of listed) for (const program of ['mscse', 'phd'] as const) {
      const c = classify(student(program, { courseId: r.courseId, title: r.title, credits: 3, term: { season: 'spring', year: 2024 }, grade: 'A', origin: 'transfer', institution: r.university, degreeLevel: 'masters' } as CourseEntry, 'completed'), rules, '2026-12-22').classified[0]!;
      const answer = program === 'mscse' ? r.transferableMscse : r.transferablePhd;
      const what = `${r.title} ${program}`;
      assert.equal(answer === 'no', c.ineligibleReason !== undefined, `${what}: ${c.ineligibleReason}`);
      if (answer === 'no') continue;
      assert.equal(sharedCapExternal(r, program, codes), c.caps.includes('noncse') ? 'outside-cse' : undefined, what);
      assert.equal(cseUndecided(r, codes), c.cseUnknown === true, what);
      held += Number(c.cseUnknown === true);
    }
    assert.equal(held, 6, 'the three rows without a number that may transfer, for each degree');
  });
});

describe('core knowledge is answered as the row answers it (DGS 2026-12-23)', () => {
  const answers = (r: Record<string, string>) => ({ counts_toward_mscse: 'yes', counts_toward_phd: 'yes', ...r });
  it('an area, none — or no answer, where the row gives none', () => {
    const rules = ndRules([
      answers({ course_id: 'CSE 60001', core_area: 'os' }),
      answers({ course_id: 'CSE 60002' }),
      { course_id: 'CSE 60003' }, // nothing decided yet
      { course_id: 'EE 40001' }, // a course from outside CSE below 60000 counts for nothing, whatever its row says
      answers({ course_id: 'CSE 60004', core_area: 'operating' }), // no code of the Categories tab: reported, and not a No
    ]);
    const area = Object.fromEntries(ndCourses(rules, term).map((r) => [r.courseId, coreAreaOf(r)]));
    assert.deepEqual(area, { 'CSE 60001': 'os', 'CSE 60002': null, 'CSE 60003': undefined, 'EE 40001': null, 'CSE 60004': undefined });
    assert.ok(rules.issues.some((i) => i.column === 'core_area'));
  });
  it('another university’s area that cannot be read is told from one not decided', () => {
    const rules = buildRules({ external: [row('Example Harbour University', 'CS 200', 'Misspelled', { satisfies_core_area: 'operating' }), row('Example Harbour University', 'CS 201', 'Not decided', { satisfies_core_area: '' })] });
    assert.deepEqual(rules.external.map((r) => [r.satisfiesCoreArea, r.coreAreaUnread]), [[undefined, true], [undefined, undefined]]);
  });
});

describe('one search over the three lists', () => {
  const rules = buildRules({ external: [row('Universidade de Pará do Exemplo', 'INF-7', 'Operating Systems'), row('Example College', 'CS 598', 'Advanced Topics', { satisfies_core_area: 'os' })] });
  const { nd, external, matches } = courseLists(rules, term);
  const hits = (query: string): string[] => nd.filter((r) => matches(query)!.has(r)).map((r) => r.courseId);
  const outside = (query: string): string[] => external.filter((r) => matches(query)!.has(r)).map((r) => r.courseId);
  it('a number in any spelling, words in any order, an area by name or code', () => {
    for (const q of ['CSE60641', 'cse 60641', 'CSE-60641', '60641 operating']) assert.deepEqual(hits(q), ['CSE 60641'], q);
    assert.deepEqual(outside('inf7'), ['INF-7']);
    assert.deepEqual(outside('operating'), ['CS 598', 'INF-7'], 'by title, and by the core area it satisfies');
    assert.deepEqual(outside('para systems'), ['INF-7'], 'the university’s name without its accent');
  });
  it('a university by the ways its name is written: punctuation, “at”, “&”, initials', () => {
    const rules = buildRules({
      external: [
        row('University of Example Harbour-Bay', 'BIO 1', 'Introduction to Statistical Optics'),
        row('University of Example Harbour-Bay', 'CS 2', 'Compilers'),
        row("QU'EN INSTITUTE OF LANTERNS AND TIDES", 'CS 3', 'Programming in C++ & C'),
      ],
    });
    const { external, matches } = courseLists(rules, term);
    const ids = (query: string): string[] => external.filter((r) => matches(query)!.has(r)).map((r) => r.courseId).sort();
    const bay = ['BIO 1', 'CS 2'];
    for (const q of ['University of Example at Harbour-Bay', 'university of example, harbour bay', 'UEHB', 'UE Harbour', 'the University of Example Harbour Bay']) assert.deepEqual(ids(q), bay, q);
    for (const q of ['Qu’en Institute', "qu'en", 'Institute of Lanterns & Tides', 'QIL', 'C++']) assert.deepEqual(ids(q), q === 'QIL' ? [] : ['CS 3'], q);
    assert.deepEqual(ids('QEILT'), ['CS 3'], 'the initials of its name’s words');
    // Letters inside other words are no match for a short word: “uc” is in “Introduction”.
    for (const q of ['uc harbour', 'at', 'tics']) assert.deepEqual(ids(q), q === 'tics' ? ['BIO 1'] : [], q);
    assert.deepEqual(wordsOf('Science & the Technology'), ['science', 'technology']);
    assert.deepEqual(wordsOf('&'), ['&']);
  });
  it('another department’s number below 60000 is known without a review', () => {
    assert.equal(outsideBelow60000(' math 40210 '), 'MATH 40210');
    assert.equal(outsideBelow60000('EE-50001'), 'EE 50001');
    for (const q of ['MATH 60210', 'CSE 40113', 'CS 5800', 'MATH 402', '40210', 'machine learning']) assert.equal(outsideBelow60000(q), undefined, q);
  });
  it('the tabs count what each list holds or a search finds', () => {
    const count = courseLists(rules, term).count;
    assert.equal(count('')['non-nd'], 2);
    assert.equal(count('college')['non-nd'], 1);
    assert.deepEqual(count('zzzz'), { cse: 0, 'non-cse': 0, 'non-nd': 0 });
    // Retired courses count when no current one is found, as the list shows them.
    const retired = nd.find((r) => !r.active && isCseNumber(r.courseId) && hits(r.courseId).length === 1);
    if (retired) assert.equal(count(retired.courseId).cse, 1);
  });
  it('the table, counts and empty message share the last result, never an earlier search', () => {
    const { count, matches, external } = courseLists(rules, term);
    const first = matches('college')!;
    assert.equal(count(' college ')['non-nd'], 1);
    assert.strictEqual(matches(' college '), first);
    assert.ok(first.has(external.find((r) => r.courseId === 'CS 598')!));
    assert.equal(matches('zzzz')!.size, 0);
    assert.equal(count('zzzz')['non-nd'], 0);
    assert.equal(matches('  '), undefined);
    assert.equal(count('')['non-nd'], 2);
    assert.deepEqual(matches('college'), first);
  });
  it('a retired course of another department is listed, and counted', () => {
    const count = courseLists(ndRules([{ course_id: 'EE 60001' }, { course_id: 'EE 60002', active: 'no' }, { course_id: 'CSE 60001' }, { course_id: 'CSE 60002', active: 'no' }]), term).count;
    assert.deepEqual([count('').cse, count('')['non-cse']], [1, 2]);
    assert.deepEqual([count('example').cse, count('example')['non-cse']], [1, 2]);
  });
  it('a tab of the sheet that did not load is no zero', () => {
    assert.equal(courseLists({ ...rules, tabsNotLoaded: ['external'] }, term).count('')['non-nd'], undefined);
    const { cse, ...others } = courseLists({ ...rules, tabsNotLoaded: ['external', 'noncse'] }, term).count('');
    assert.deepEqual(others, { 'non-cse': undefined, 'non-nd': undefined });
    assert.ok(cse! > 0);
  });
});

describe('the pages’ addresses', () => {
  it('each list has a file, and its address names it, with “.html” or without', () => {
    for (const list of LIST_ORDER) {
      const html = readFileSync(new URL(`../${LISTS[list].file}`, import.meta.url), 'utf8');
      assert.match(html, new RegExp(`<title>${LISTS[list].name} — CSE Graduate Course Rules</title>`));
      assert.ok(html.includes(`src="./src/${list === 'cse' ? 'courses' : 'courses-reviewed'}.ts"`));
      assert.equal(listOfPath(`/some/folder/${LISTS[list].file}`), list);
      assert.equal(listOfPath(`/${LISTS[list].file.replace('.html', '')}`), list);
    }
    assert.equal(listOfPath('/'), 'cse');
    // As some hosts and some writers of links have it: another case, the hyphens escaped.
    assert.equal(listOfPath('/Courses-Non-CSE.html'), 'non-cse');
    assert.equal(listOfPath('/courses%2Dnon%2dnd.html'), 'non-nd');
  });
  it('the build makes every page', () => {
    const config = readFileSync(new URL('../vite.config.ts', import.meta.url), 'utf8');
    for (const list of LIST_ORDER) assert.ok(config.includes(`'${LISTS[list].file}'`), LISTS[list].file);
  });
});

it('the two new pages print no working note, date or bare box of the ExternalCourses tab', () => {
  const page = readFileSync(new URL('../src/ui/reviewed-courses-page.ts', import.meta.url), 'utf8').replace(/^\s*(\/\/|\*|\/\*).*$/gm, '');
  assert.doesNotMatch(page, /\.notes\b|\.decidedOn\b|\.isCse\b|\.sheetRow\b/);
});
