// What the parser must NOT let through silently — the cases the blue/red-team
// review of the course-rules page found on 2026-09-18, each of which used to
// change what students read with no diagnostic anywhere.
//
// The theme: the sheet is edited by hand, by a DGS, in a spreadsheet. A typo, a
// renamed column or a cell that says two things must produce a message in the
// diagnostics, not a quietly different page.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { rulesFromCsvTexts } from '../src/data/assemble.ts';
import { parseCategoriesTab, parseCoursesTab, parseExternalTab, parseUniversitiesTab } from '../src/data/parse.ts';
import type { SheetIssue } from '../src/data/types.ts';
import { looksLikeEmail } from '../src/ui/contacts.ts';
import { formatYmdLong } from '../src/ui/handbook.ts';
import { diagnosticsContent } from '../src/ui/sheet-warnings.ts';

const HEAD = 'course_id,title,level,credit_min,credit_max,credits_default,course_type,counts_toward_mscse,counts_toward_phd,core_area,category_group,typically_offered,active,last_offered,rules_effective_term,offered_now,offered_next,dgs_reviewed,notes';
const row = (cells: Partial<Record<string, string>>): string =>
  HEAD.split(',')
    .map((h) => cells[h] ?? '')
    .join(',');
const parse = (csv: string): { courses: ReturnType<typeof parseCoursesTab>; issues: SheetIssue[] } => {
  const issues: SheetIssue[] = [];
  return { courses: parseCoursesTab(csv, issues), issues };
};
const messages = (issues: SheetIssue[]): string => issues.map((i) => i.message).join(' | ');

describe('a Courses column that has been renamed or deleted (R-4)', () => {
  it('is reported by name, for every column the app reads', () => {
    const csv = [HEAD.replace('counts_toward_phd', 'phd_counts'), row({ course_id: 'CSE 60641', title: 'Graduate Operating Systems', course_type: 'regular', counts_toward_mscse: 'yes', active: 'yes' })].join('\n');
    const { courses, issues } = parse(csv);
    assert.equal(courses.length, 1, 'the rows still parse — only the column is gone');
    assert.equal(courses[0]!.countsTowardPhd, undefined);
    assert.match(messages(issues), /no 'counts_toward_phd' column/);
    assert.match(messages(issues), /read as if that cell were blank/);
  });
  it('accepts either spelling of the rules-effective column, and reports neither', () => {
    const old = HEAD.replace('rules_effective_term', 'effective_term');
    const { issues } = parse([old, row({ course_id: 'CSE 60641', course_type: 'regular', active: 'yes' })].join('\n'));
    assert.doesNotMatch(messages(issues), /effective_term/);
  });
  it('says nothing about extra columns the app does not read', () => {
    const { issues } = parse([HEAD + ',banner_crn', row({ course_id: 'CSE 60641', course_type: 'regular', active: 'yes' }) + ',12345'].join('\n'));
    assert.doesNotMatch(messages(issues), /column/);
  });
  // Red-team RT-279: eight more columns the app reads were outside the check — renamed, each read
  // as blank on every row (offered_now renamed: "The rules sheet does not list Fall 2026 yet").
  const without = (name: string) => HEAD.split(',').filter((h) => h !== name).join(',');
  const one = { course_id: 'CSE 60641', course_type: 'regular', active: 'yes' };
  for (const name of ['level', 'credit_min', 'credit_max', 'credits_default', 'typically_offered', 'last_offered', 'offered_now', 'offered_next']) {
    it(`a missing ${name} column is one error naming it (RT-279)`, () => {
      const header = without(name);
      const { issues } = parse([header, header.split(',').map((h) => (one as Record<string, string>)[h] ?? '').join(',')].join('\n'));
      assert.deepEqual(issues.map((i) => [i.severity, i.column]), [['error', name]], messages(issues));
      assert.match(issues[0]!.message, new RegExp(`^The Courses tab has no '${name}' column`));
    });
  }
  it('a tab from before the schedule columns, with neither offered_now nor offered_next, is not reported (RT-279)', () => {
    const header = HEAD.split(',').filter((h) => h !== 'offered_now' && h !== 'offered_next').join(',');
    const { issues } = parse([header, header.split(',').map((h) => (one as Record<string, string>)[h] ?? '').join(',')].join('\n'));
    assert.deepEqual(issues, []);
  });
});

// The same for the ExternalCourses tab (red-team RT-075, 2026-12-11): its
// columns were read by name with no check, so deleting transferable_PhD made
// every Ph.D. ruling "not decided yet" — approved courses waiting for the DGS,
// transfer credit 0 — with nothing in the diagnostics. And a column the app
// does not read, in that tab or the Universities one, is named: a renamed
// optional column ('credit factor') vanished without a trace.
describe('an ExternalCourses column renamed or deleted, and a column no one reads (RT-075)', () => {
  const EXT = 'university,course_id,course_title,satisfies_core_area,transferable_PhD,transferable_MSCSE,is_cse override,nd_credits,decided_on,notes';
  const ROW = 'Example Tech,CS 550,Advanced Operating Systems,os,yes,no,FALSE,,2026-12-11,';
  const parse = (header: string, row = ROW) => {
    const issues: SheetIssue[] = [];
    const out = parseExternalTab([header, row].join('\n'), [{ code: 'os', name: 'Operating Systems' }], issues);
    return { issues, out };
  };
  const without = (name: string) => {
    const names = EXT.split(',');
    const at = names.indexOf(name);
    return { header: names.filter((_, i) => i !== at).join(','), row: ROW.split(',').filter((_, i) => i !== at).join(',') };
  };

  it('the full header: nothing to say', () => {
    assert.deepEqual(parse(EXT).issues, []);
  });
  for (const [column, named] of [
    ['course_title', 'course_title'],
    ['satisfies_core_area', 'satisfies_core_area'],
    ['nd_credits', 'nd_credits'],
    ['transferable_PhD', 'transferable_PhD'],
    ['transferable_MSCSE', 'transferable_MSCSE'],
    ['is_cse override', 'is_cse override'],
  ] as const) {
    it(`no ${column} column: one error naming it, and the rows still read`, () => {
      const { header, row } = without(column);
      const { issues, out } = parse(header, row);
      const errors = issues.filter((i) => i.severity === 'error');
      assert.equal(errors.length, 1, JSON.stringify(issues));
      assert.match(errors[0]!.message, new RegExp(`^The ExternalCourses tab has no '${named}' column \\(the header row names: `));
      assert.match(errors[0]!.message, /Every row is being read as if that cell were blank — rename the column back, or tell the DGS\.$/);
      assert.equal(out.length, 1);
    });
  }
  it('no university or course_id column: one error each, and nothing read — not one error per row', () => {
    const { header, row } = without('university');
    const { issues, out } = parse(header, `${row}\n${row}\n${row}`);
    assert.deepEqual(issues.filter((i) => i.severity === 'error').map((i) => i.column), ['university']);
    assert.deepEqual(out, []);
  });
  it('the single old `transferable` column fills the pair; the old checkbox spellings count', () => {
    const header = 'university,course_id,course_title,satisfies_core_area,transferable,is_cse,nd_credits,decided_on,notes';
    assert.deepEqual(parse(header, 'Example Tech,CS 550,Advanced Operating Systems,os,yes,yes,,2026-12-11,').issues, []);
  });
  it('a renamed checkbox column: its error and a warning naming it — its unticked FALSE does not make empty rows into rows missing a university', () => {
    const header = EXT.replace('is_cse override', 'is cse override');
    const { issues } = parse(header, `${ROW}\n,,,,,,FALSE,,,\n,,,,,,FALSE,,,`);
    assert.deepEqual(issues.filter((i) => i.severity === 'error').map((i) => i.column), ['is_cse override']);
    const warned = issues.filter((i) => i.severity === 'warning');
    assert.equal(warned.length, 1, JSON.stringify(issues));
    assert.match(warned[0]!.message, /^The ExternalCourses tab has a column the app does not read, 'is cse override' — it is ignored\. Fine if it is for people; if it was meant to be one the app reads, give it that column's name \(the app reads: university, course_id, /);
  });
  it('a misspelled column is named', () => {
    const { issues } = parse(EXT.replace('transferable_PhD', 'transferrable_PhD'));
    assert.deepEqual(issues.map((i) => [i.severity, i.column]), [['error', 'transferable_PhD'], ['warning', 'transferrable_PhD']]);
  });
  it('Universities: a deleted optional column says nothing; a renamed one is named', () => {
    const quiet: SheetIssue[] = [];
    parseUniversitiesTab('university,credit_system,notes\nExample Tech,quarter,', quiet);
    parseUniversitiesTab('university,credit_system,course_numbers\nExample Tech,quarter,undergraduate 1-199; graduate 200-299', quiet);
    assert.deepEqual(quiet, []);
    const issues: SheetIssue[] = [];
    parseUniversitiesTab('university,credit_system,credit factor,grade_scale,graduate_grade_scale,notes\nExample Tech,semester,6,,,', issues);
    assert.equal(issues.length, 1, JSON.stringify(issues));
    assert.equal(issues[0]!.severity, 'warning');
    assert.match(issues[0]!.message, /^The Universities tab has a column the app does not read, 'credit factor' — it is ignored\. Fine if it is for people; if it was meant to be one the app reads, give it that column's name \(the app reads: university, credit_system, credit_factor, grade_scale, graduate_grade_scale, course_numbers, notes\)\.$/);
  });
});

describe('cells whose case the DGS did not match (R-5)', () => {
  // Red-team RT-278: any other word read as yes with a warning no page shows, so a retired course
  // whose cell said FALSE, N or Retired came back as current. Now an error the diagnostics show.
  for (const word of ['FALSE', 'retired', 'N']) {
    it(`an active cell '${word}' is an error (RT-278)`, () => {
      const { courses, issues } = parse([HEAD, row({ course_id: 'CSE 60641', course_type: 'regular', active: word })].join('\n'));
      assert.deepEqual(issues.map((i) => [i.severity, i.column]), [['error', 'active']]);
      assert.equal(issues[0]!.message, `Courses row 2 (CSE 60641), column active: '${word}' is not 'yes' or 'no'. The course is shown as current until this is fixed.`);
      assert.equal(courses[0]!.active, true);
    });
  }
  it("'No' retires a course, as 'no' does", () => {
    const { courses, issues } = parse([HEAD, row({ course_id: 'CSE 60641', course_type: 'regular', active: 'No' })].join('\n'));
    assert.equal(courses[0]!.active, false);
    assert.doesNotMatch(messages(issues), /is not yes\|no/);
  });
  it("'Regular' is a regular course, not a skipped row", () => {
    const { courses, issues } = parse([HEAD, row({ course_id: 'CSE 60641', course_type: 'Regular', active: 'yes' })].join('\n'));
    assert.equal(courses.length, 1);
    assert.equal(courses[0]!.courseType, 'regular');
    assert.doesNotMatch(messages(issues), /Row skipped/);
  });
  it('a word that is not a course type is still refused', () => {
    const { courses, issues } = parse([HEAD, row({ course_id: 'CSE 60641', course_type: 'lecture', active: 'yes' })].join('\n'));
    assert.equal(courses.length, 0);
    assert.match(messages(issues), /'lecture' is not one of/);
  });
  // Red-team RT-082: data/README.md gave 'Independent Study' as a forgiven spelling; it is a
  // different word (the type is `independent`), so the row is skipped. Only case and separators
  // are forgiven (parse.ts, verdictWord), so the schema's examples must be spellings the parser keeps.
  it("'Independent Study' is not a course type", () => {
    const { courses, issues } = parse([HEAD, row({ course_id: 'CSE 60641', course_type: 'Independent Study', active: 'yes' })].join('\n'));
    assert.equal(courses.length, 0);
    assert.match(messages(issues), /'Independent Study' is not one of/);
  });
  it("every spelling data/README.md says is forgiven is kept (red-team RT-082)", () => {
    const doc = readFileSync(new URL('../data/README.md', import.meta.url), 'utf8');
    const line = doc.split('\n').find((l) => l.startsWith('| `course_type` |'));
    assert.ok(line, 'data/README.md has no course_type row');
    const forgiven = line.match(/forgiven \(([^)]*)\)/);
    assert.ok(forgiven, 'the course_type row no longer names its forgiven spellings');
    const examples = [...forgiven[1]!.matchAll(/`([^`]+)`/g)].map((m) => m[1]!);
    assert.ok(examples.length >= 2);
    for (const word of examples) {
      const { courses } = parse([HEAD, row({ course_id: 'CSE 60641', course_type: word, active: 'yes' })].join('\n'));
      assert.equal(courses.length, 1, `data/README.md says '${word}' is forgiven, but the row is skipped`);
    }
  });
});

// Red-team RT-219: a Categories code that names a member of every JavaScript object passed the
// check as a fourth core area and crashed the Ph.D. audit; refused like B-12's typically_offered.
describe('a Categories code that names an object member (red-team RT-219)', () => {
  for (const code of ['constructor', '__proto__']) {
    it(`core_area and category_group '${code}' are reported and skipped`, () => {
      const issues: SheetIssue[] = [];
      const out = parseCategoriesTab(`core_area,core_area_name,,category_group,category_group_name\nos,Operating Systems,,alg,Algorithms\n${code},Invented Formal Methods,,${code},Invented Group\n`, issues);
      assert.deepEqual(out.coreAreas.map((c) => c.code), ['os']);
      assert.deepEqual(out.categoryGroups.map((c) => c.code), ['alg']);
      assert.deepEqual(issues.map((i) => [i.severity, i.row, i.column]), [['error', 3, 'core_area'], ['error', 3, 'category_group']]);
      assert.equal(issues[0]!.message, `Categories row 3, column core_area: '${code}' is a word the app cannot use as a code — choose another. Entry skipped.`);
    });
  }
  it('an ordinary fourth code still works', () => {
    const issues: SheetIssue[] = [];
    const out = parseCategoriesTab('core_area,core_area_name,,category_group,category_group_name\nos,Operating Systems,,alg,Algorithms\nformal,Invented Formal Methods,,theory_x,Invented Group\n', issues);
    assert.deepEqual(out.coreAreas.map((c) => c.code), ['os', 'formal']);
    assert.deepEqual(out.categoryGroups.map((c) => c.code), ['alg', 'theory_x']);
    assert.deepEqual(issues, []);
  });
});

describe('typically_offered is not free text (B-12)', () => {
  it('an unexpected value is dropped and reported, not printed in the column', () => {
    const { courses, issues } = parse([HEAD, row({ course_id: 'CSE 60641', course_type: 'regular', active: 'yes', typically_offered: 'constructor' })].join('\n'));
    assert.equal(courses[0]!.typicallyOffered, undefined);
    assert.match(messages(issues), /typically_offered: 'constructor' is not one of/);
  });
  it('the four words are kept, whatever their case', () => {
    const { courses, issues } = parse([HEAD, row({ course_id: 'CSE 60641', course_type: 'regular', active: 'yes', typically_offered: 'Both' })].join('\n'));
    assert.equal(courses[0]!.typicallyOffered, 'both');
    assert.equal(issues.length, 0);
  });
});

describe('cells that contradict each other', () => {
  const rules = (courses: string) =>
    rulesFromCsvTexts(
      { courses, parameters: 'key,value\ngpa_min,3.0\n', categories: 'core_area,core_area_name,,category_group,category_group_name\nos,Operating Systems,,alg,Algorithms\n' },
      { source: 'snapshot', syncedAt: '2026-09-18T00:00:00Z' },
    );
  it("'ineligible' beside a group code is reported, and ineligible wins (R-12)", () => {
    const r = rules([HEAD, row({ course_id: 'CSE 60641', course_type: 'regular', active: 'yes', category_group: 'alg; ineligible' })].join('\n'));
    assert.match(messages(r.issues), /says 'ineligible' AND names a group/);
  });
  it('retired AND marked as offered is reported (B-4)', () => {
    const r = rules([HEAD, row({ course_id: 'CSE 60641', course_type: 'regular', active: 'no', offered_now: 'yes', last_offered: 'Fall 2026' })].join('\n'));
    assert.match(messages(r.issues), /active is 'no' \(retired\) but offered_now is 'yes'/);
  });
});

describe('two Categories entries sharing a name (B-38)', () => {
  it('are reported, because the reader sees two identical headings', () => {
    const issues: SheetIssue[] = [];
    const out = parseCategoriesTab('core_area,core_area_name,,category_group,category_group_name\nalg,Algorithms,,alg,Algorithms\narch,Architecture,,algorithms,Algorithms\n', issues);
    assert.equal(out.categoryGroups.length, 2);
    assert.match(messages(issues), /share the name 'algorithms'/);
  });
});

describe('a date the DGS mistyped (R-23)', () => {
  it('is refused rather than rolled into a different, plausible date', () => {
    assert.equal(formatYmdLong('2026-09-31'), undefined, 'September has 30 days');
    assert.equal(formatYmdLong('2026-13-01'), undefined);
    assert.equal(formatYmdLong('2026-02-30'), undefined);
    assert.equal(formatYmdLong('2026-00-10'), undefined);
  });
  it('still reads a real date', () => {
    assert.equal(formatYmdLong('2026-09-01'), 'September 1, 2026');
    assert.equal(formatYmdLong('2028-02-29'), 'February 29, 2028', 'a leap day is a real date');
  });
});

describe('a contact address the sheet has mangled (R-20)', () => {
  it('is not turned into a mailto: link', () => {
    assert.equal(looksLikeEmail('tjung@nd.edu'), true);
    assert.equal(looksLikeEmail(' tjung@nd.edu '), true);
    assert.equal(looksLikeEmail('mailto:tjung@nd.edu'), false);
    assert.equal(looksLikeEmail('tjung at nd.edu'), false);
    assert.equal(looksLikeEmail('tjung@nd'), false);
    assert.equal(looksLikeEmail(''), false);
  });
  // RT-217 (red-team, 2026-12-10): mailto syntax after the address — "?" starts
  // header fields, "," separates recipients (RFC 6068 §2) — passed the check
  // and was written into every contact link. One address, or plain text.
  it('a cell carrying mailto syntax or a second recipient is not an address (RT-217)', () => {
    for (const bad of ['tjung@nd.edu?bcc=x%40y.example', 'tjung@nd.edu?subject=Hello', 'a@nd.edu,b%40c.example', '<tjung@nd.edu>', 'adingler@nd.edu;', 'Aaron Dingler <adingler@nd.edu>', 'tjung@nd.edu#x', 'tj"ung@nd.edu']) {
      assert.equal(looksLikeEmail(bad), false, bad);
    }
    assert.equal(looksLikeEmail("o'brien@nd.edu"), true, 'an apostrophe is a real address character');
    assert.equal(looksLikeEmail('first.last+cse@cse.nd.edu'), true);
  });
  it('a contact link’s href is the address alone, its special characters encoded (RT-217)', async () => {
    const { mailtoAddressHref } = await import('../src/ui/contacts.ts');
    assert.equal(mailtoAddressHref('tjung@nd.edu'), 'mailto:tjung@nd.edu');
    assert.equal(mailtoAddressHref("o'brien@nd.edu"), "mailto:o'brien@nd.edu");
    assert.equal(mailtoAddressHref('a?b@nd.edu'), 'mailto:a%3Fb@nd.edu');
  });
});

// Red-team RT-236: README A7 told the DGS that the page's diagnostics box lists every sheet
// problem, but without an error it shows only the warnings marked onPage (decided 2026-09-05);
// an unreadable rules_effective_term is a log-only warning that inverts a rule change (README A3).
describe('where the DGS reads sheet warnings (red-team RT-236)', () => {
  for (const term of ['Spring 27', 'Spring2027', '2027 Fall']) {
    it(`a rules_effective_term written '${term}' leaves the row undated, with a warning the page does not show`, () => {
      const { courses, issues } = parse([HEAD, row({ course_id: 'CSE 60641', course_type: 'regular', active: 'yes', rules_effective_term: term })].join('\n'));
      assert.equal(courses.length, 1);
      assert.equal(courses[0]!.effectiveTerm, undefined);
      assert.deepEqual(issues.map((i) => [i.severity, i.column, i.onPage === true]), [['warning', 'rules_effective_term', false]]);
      assert.equal(diagnosticsContent(issues), null);
    });
  }
  it('the docs do not say the page lists every sheet problem', () => {
    for (const doc of ['../README.md', '../MAINTENANCE.md', '../data/README.md']) {
      const text = readFileSync(new URL(doc, import.meta.url), 'utf8');
      assert.doesNotMatch(text, /Every sheet problem is\s+listed|lists every sheet problem/, doc);
    }
  });
});
