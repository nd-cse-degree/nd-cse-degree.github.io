// The Universities tab's `course_numbers` (DGS 2026-12-27): which of a
// university's course numbers are undergraduate, shared and graduate, for the
// transcript of a 4+1 (src/data/course-numbers.ts). The course ids are shapes
// catalogs use, not anybody's courses.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { courseNumberOf, courseNumbersText, levelByNumber, parseCourseNumbers, type CourseNumbers } from '../src/data/course-numbers.ts';
import { universityCourseNumbers } from '../src/data/external.ts';
import { parseUniversitiesTab } from '../src/data/parse.ts';
import type { SheetIssue } from '../src/data/types.ts';

const table = (text: string): CourseNumbers => {
  const read = parseCourseNumbers(text);
  if (!('numbers' in read)) throw new Error(read.problem);
  return read.numbers;
};
const problem = (text: string): string => {
  const read = parseCourseNumbers(text);
  if ('numbers' in read) throw new Error(`read: ${courseNumbersText(read.numbers)}`);
  return read.problem;
};

describe('the number in a course id', () => {
  it('is its longest run of digits, the last one when two are as long', () => {
    const want: [string, number | undefined][] = [
      ['CS 6105', 6105],
      ['ECE 551DK', 551],
      ['CSE 8A', 8],
      ['MGQ 606LEC', 606],
      ['ECE 53800', 53800],
      ['CSCI 601.643', 643], // a school, then the course
      ['01:198:344', 344], // a school, a subject, a course
      ['01:640:151:02', 151], // …and a section
      ['CSCI-GA.2250-001', 2250],
      ['COMS W4118', 4118],
      ['15-213', 213],
      ['COMP_SCI 340-0', 340],
      ['N/A', undefined],
      ['', undefined],
    ];
    for (const [id, n] of want) assert.equal(courseNumberOf(id), n, id);
    assert.equal(courseNumberOf(undefined), undefined);
  });
});

describe('the course_numbers cell', () => {
  it('gives each number its level, and says nothing of a number in none of its ranges', () => {
    const t = table('undergraduate 1-499; shared 500-699; graduate 700-999');
    assert.deepEqual(['CS 101', 'CS 499', 'CS 500', 'CS 699', 'CS 700', 'CS 999L', 'CS 1000', 'N/A'].map((id) => levelByNumber(t, id)), ['undergraduate', 'undergraduate', 'shared', 'shared', 'graduate', 'graduate', undefined, undefined]);
    assert.equal(levelByNumber(undefined, 'CS 101'), undefined, 'no table');
    assert.equal(courseNumbersText(t), 'undergraduate 1–499, shared 500–699, graduate 700–999');
  });
  it('takes several ranges for a level, open ends, short words, a range either way round, and line breaks', () => {
    const t = table('UG: 1-349, 1000–3999\nshared 350 to 499, 4999~4000; Grad 5000 and up, 500-999');
    assert.deepEqual(['CS 349', 'CS 3999', 'CS 350', 'CS 4000', 'CS 500', 'CS 9000'].map((id) => levelByNumber(t, id)), ['undergraduate', 'undergraduate', 'shared', 'shared', 'graduate', 'graduate']);
    assert.equal(courseNumbersText(t), 'undergraduate 1–349 and 1000–3999, shared 350–499 and 4000–4999, graduate 5000 and up and 500–999');
    assert.deepEqual(['CS 7', 'CS 200'].map((id) => levelByNumber(table('undergraduate below 200; graduate 200+'), id)), ['undergraduate', 'graduate']);
  });
  it('takes a code that is all figures, whose first digit says the level', () => {
    const t = table('undergraduate 10000-49999999; graduate 60000000-99999999');
    assert.deepEqual(['30240233', '00240074', '80240283', '50240011', 'CS 101'].map((id) => levelByNumber(t, id)), ['undergraduate', 'undergraduate', 'graduate', undefined, undefined]);
  });
  it('takes the last two digits, where only they say it', () => {
    const t = table('undergraduate last two digits 1-79; graduate last two digits 80-99');
    assert.deepEqual(['CS 378', 'EE 360C', 'CS 380L', 'CS 395T', 'M 300'].map((id) => levelByNumber(t, id)), ['undergraduate', 'undergraduate', 'graduate', 'graduate', undefined]);
    assert.equal(levelByNumber(table('undergraduate last two digits 1-19, 20-79; graduate last two digits 80-99'), 'M 340L'), 'undergraduate', 'said once for the entry');
    assert.equal(courseNumbersText(t), 'undergraduate last two digits 1–79, graduate last two digits 80–99');
  });
  it('takes letters in quotes, where they say it, before any number', () => {
    const t = table('undergraduate "UA", “UY”; graduate "GA", "gy"; undergraduate 1-499');
    assert.deepEqual(['CSCI-UA 9480', 'CS-UY 1134', 'CSCI-GA.2250-001', 'CS-GY 101', 'CSCI 101'].map((id) => levelByNumber(t, id)), ['undergraduate', 'undergraduate', 'graduate', 'graduate', 'undergraduate']);
    assert.equal(levelByNumber(t, 'UAX 700'), undefined, 'the letters stand by themselves');
    assert.equal(courseNumbersText(t), 'undergraduate “UA” and “UY” and 1–499, graduate “GA” and “GY”');
  });
  it('says what is wrong with a cell it cannot read, and reads none of it', () => {
    assert.match(problem('1-499 undergraduate'), /^“1-499 undergraduate” does not start with undergraduate, shared or graduate/);
    assert.match(problem('undergraduate 1-499; masters 500-999'), /^“masters 500-999” does not start with/);
    assert.match(problem('undergraduate 1-499; graduate five hundred'), /^“five hundred” in “graduate five hundred” is not a range of course numbers/);
    assert.match(problem('undergraduate 1-500; graduate 500-999'), /^the numbers for undergraduate and graduate overlap/);
    assert.match(problem('undergraduate "UA"; graduate "ua"'), /^“UA” is given two levels$/);
    assert.match(problem('undergraduate last two digits 1-79; graduate 500-999'), /^some of its ranges are for the last two digits/);
    assert.match(problem('graduate last two digits 80-199'), /more than two digits$/);
    assert.match(problem(' ; '), /^it has no numbers$/);
  });
});

describe('the column in the Universities tab', () => {
  const read = (rows: string): { rows: ReturnType<typeof parseUniversitiesTab>; issues: SheetIssue[] } => {
    const issues: SheetIssue[] = [];
    return { rows: parseUniversitiesTab(rows, issues), issues };
  };
  it('is optional, and read where it is filled in', () => {
    const { rows, issues } = read('university,credit_system,course_numbers,notes\nInvented State University,semester,"undergraduate 1-499; graduate 500-999",\nOther Invented College,semester,,\n');
    assert.deepEqual(issues, []);
    assert.equal(levelByNumber(universityCourseNumbers(rows, 'INVENTED STATE UNIVERSITY'), 'CS 500'), 'graduate', 'by name, as every column of the tab');
    assert.equal(universityCourseNumbers(rows, 'Other Invented College'), undefined);
    assert.equal(universityCourseNumbers(rows, 'Not Listed University'), undefined);
    assert.deepEqual(read('university,credit_system\nInvented State University,semester\n').issues, [], 'a sheet without the column reads as before');
  });
  it('a cell it cannot read is reported in words and ignored; the row stays', () => {
    const { rows, issues } = read('university,credit_system,course_numbers\nInvented State University,semester,all of them\n');
    assert.equal(rows.length, 1);
    assert.equal(rows[0]!.courseNumbers, undefined);
    assert.deepEqual(issues.map((i) => [i.severity, i.row, i.column]), [['error', 2, 'course_numbers']]);
    assert.match(issues[0]!.message, /^Universities row 2 \(Invented State University\): course_numbers cannot be read — “all of them” does not start with undergraduate, shared or graduate .+That cell is ignored \(a 4\+1 student from Invented State University chooses “Taken as” for each course after the fourth year\)\.$/);
  });
});
