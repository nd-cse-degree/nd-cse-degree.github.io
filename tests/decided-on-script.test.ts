// The rules sheet's own script, data/apps-script/decided-on.gs (DGS
// 2026-12-05; since 2026-12-08 every tab with a `decided_on` column, a note
// naming who made the change, and a trigger the DGS installs so the protected
// column is written whoever edits the row). Apps Script cannot run here, so the
// file is run against a small stand-in for a sheet: the same calls, the cells
// kept in arrays. The rows are invented.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import vm from 'node:vm';

type Cell = string | Date;
interface FakeSheet {
  name: string;
  values: Cell[][];
  notes: string[][];
  formats: string[];
}

const source = readFileSync(new URL('../data/apps-script/decided-on.gs', import.meta.url), 'utf8');
const context: { stampDecidedOn?: (e: unknown) => void } = {};
vm.createContext(context);
vm.runInContext(source, context);
const stamp = context.stampDecidedOn!;
/** A date made inside the script's own context (not this file's `Date`). */
const isDate = (x: unknown): boolean => Object.prototype.toString.call(x) === '[object Date]';

function sheetOf(name: string, rows: string[][]): FakeSheet {
  const width = Math.max(...rows.map((r) => r.length));
  const values = rows.map((r) => [...r, ...Array(width - r.length).fill('')]);
  return { name, values, notes: values.map((r) => r.map(() => '')), formats: [] };
}

function rangeOf(s: FakeSheet, row: number, col: number, numRows = 1, numCols = 1) {
  return {
    getSheet: () => api(s),
    getRow: () => row,
    getLastRow: () => row + numRows - 1,
    getColumn: () => col,
    getLastColumn: () => col + numCols - 1,
    getValues: () => s.values.slice(row - 1, row - 1 + numRows).map((r) => r.slice(col - 1, col - 1 + numCols)),
    getNotes: () => s.notes.slice(row - 1, row - 1 + numRows).map((r) => r.slice(col - 1, col - 1 + numCols)),
    setValues: (v: Cell[][]) => v.forEach((r, i) => r.forEach((x, j) => (s.values[row - 1 + i]![col - 1 + j] = x))),
    setNotes: (v: string[][]) => v.forEach((r, i) => r.forEach((x, j) => (s.notes[row - 1 + i]![col - 1 + j] = x))),
    setNumberFormat: (f: string) => s.formats.push(f),
  };
}
function api(s: FakeSheet) {
  return {
    getName: () => s.name,
    getLastColumn: () => s.values[0]!.length,
    getRange: (row: number, col: number, numRows?: number, numCols?: number) => rangeOf(s, row, col, numRows, numCols),
  };
}
/** An edit of `numRows` × `numCols` cells at (row, col), by `email` ('' when Google names no one). */
function edit(s: FakeSheet, row: number, col: number, email = 'editor@nd.edu', numRows = 1, numCols = 1): void {
  stamp({ range: rangeOf(s, row, col, numRows, numCols), user: { getEmail: () => email } });
}

const EXTERNAL_HEAD = ['university', 'course_id', 'course_title', 'satisfies_core_area', 'transferable_MSCSE', 'transferable_PhD', 'is_cse override', 'nd_credits', 'notes', 'decided_on'];
const COURSES_HEAD = ['course_id', 'title', 'course_type', 'counts_toward_mscse', 'counts_toward_phd', 'dgs_reviewed', 'decided_on'];

describe('decided-on.gs, the sheet’s own script (DGS 2026-12-05, 2026-12-08)', () => {
  it('ExternalCourses: an edited ruling gets the date and time now, and a note naming who changed it', () => {
    const s = sheetOf('ExternalCourses', [EXTERNAL_HEAD, ['Example State University', 'CS 501', 'Algorithms', 'algorithms', 'yes', 'yes'], ['Lakeside College', 'MA 201', 'Calculus']]);
    edit(s, 2, 4);
    assert.ok(isDate(s.values[1]![9]));
    assert.equal(s.notes[1]![9], 'Last changed by editor@nd.edu');
    assert.deepEqual(s.formats, ['M/d/yyyy H:mm:ss']);
    assert.equal(s.values[2]![9], '', 'a row the edit did not touch keeps its cell');
  });
  it('Courses: a row whose course_id the app reads as one is stamped, written in any case or spacing', () => {
    const s = sheetOf('Courses', [COURSES_HEAD, ['CSE 60641', 'Graduate Operating Systems', 'regular', 'yes', 'yes'], ['cse  40243', 'Compilers', 'regular', 'yes', 'yes']]);
    edit(s, 2, 5, 'editor@nd.edu', 2, 1);
    assert.ok(isDate(s.values[1]![6]));
    assert.ok(isDate(s.values[2]![6]));
    assert.equal(s.notes[2]![6], 'Last changed by editor@nd.edu');
  });
  it('NonCSECourses, the tab of the other departments (DGS 2026-12-26): stamped as Courses is, its note lines left alone', () => {
    const s = sheetOf('NonCSECourses', [COURSES_HEAD, ['MATH 60210', 'Basic Algebra', 'regular', 'yes', 'yes'], ['Rows below are drafts, not yet decided']]);
    edit(s, 2, 4, 'editor@nd.edu', 2, 1);
    assert.ok(isDate(s.values[1]![6]));
    assert.equal(s.notes[1]![6], 'Last changed by editor@nd.edu');
    assert.equal(s.values[2]![6], '');
    assert.equal(s.notes[2]![6], '');
  });
  it('a note line is left alone — a date would make the app read it as a broken row', () => {
    const s = sheetOf('Courses', [COURSES_HEAD, ['Rows below are drafts, not yet decided', 'see the README tab']]);
    edit(s, 2, 2);
    assert.equal(s.values[1]![6], '');
    assert.equal(s.notes[1]![6], '');
    const x = sheetOf('ExternalCourses', [EXTERNAL_HEAD, ['Example State University', '', 'transcripts list no course numbers']]);
    edit(x, 2, 3);
    assert.equal(x.values[1]![9], '', 'a university with no course_id is a note line');
  });
  it('a row the edit emptied loses its date and its note', () => {
    const s = sheetOf('Courses', [COURSES_HEAD, ['', '', '', '', '', '', '12/1/2026 9:00:00']]);
    s.notes[1]![6] = 'Last changed by someone@nd.edu';
    edit(s, 2, 1, 'editor@nd.edu', 1, 6);
    assert.equal(s.values[1]![6], '');
    assert.equal(s.notes[1]![6], '');
  });
  it('a date typed into decided_on by itself stays, and its note says who typed it', () => {
    const s = sheetOf('ExternalCourses', [EXTERNAL_HEAD, ['Example State University', 'CS 501', 'Algorithms', '', '', '', '', '', '', '11/30/2026 10:00:00']]);
    edit(s, 2, 10, 'dgs@nd.edu');
    assert.equal(s.values[1]![9], '11/30/2026 10:00:00');
    assert.equal(s.notes[1]![9], 'Date entered by hand by dgs@nd.edu');
  });
  it('an editor Google does not name — an account outside nd.edu — is said to be one', () => {
    const s = sheetOf('Courses', [COURSES_HEAD, ['CSE 60641', 'Graduate Operating Systems']]);
    edit(s, 2, 2, '');
    assert.equal(s.notes[1]![6], 'Last changed by an editor outside nd.edu (Google does not name them)');
  });
  it('changes nothing in a tab with no decided_on column, in the header row, or right of the table', () => {
    const p = sheetOf('Parameters', [['key', 'value', 'handbook_section', 'notes'], ['min_gpa', '3.0']]);
    edit(p, 2, 2);
    assert.deepEqual(p.formats, []);
    const s = sheetOf('Courses', [COURSES_HEAD, ['CSE 60641', 'Graduate Operating Systems', '', '', '', '', '', '', 'How to read this tab']]);
    edit(s, 1, 2);
    edit(s, 2, 9);
    assert.equal(s.values[1]![6], '');
    assert.deepEqual(s.formats, []);
  });
  it('a tab with its own decided_on and no rule of its own needs its first column filled', () => {
    const s = sheetOf('Universities', [['university', 'credit_system', 'decided_on'], ['Example State University', 'quarter'], ['', 'semester']]);
    edit(s, 2, 2, 'editor@nd.edu', 2, 1);
    assert.ok(isDate(s.values[1]![2]));
    assert.equal(s.values[2]![2], '');
  });
  it('is a trigger the DGS installs, not a simple onEdit that runs as the editor and cannot write the protected column', () => {
    assert.doesNotMatch(source, /function onEdit\b/);
    assert.match(source, /^\/\*\* @OnlyCurrentDoc \*\//);
  });
});
