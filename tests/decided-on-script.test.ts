// The rules sheet's own script, data/apps-script/decided-on.gs (DGS
// 2026-12-05; since 2026-12-08 every tab with a `decided_on` column, who made
// the change, and a trigger the DGS installs so the protected column is written
// whoever edits the row; since 2026-12-28 who made it stands in the value, not
// in a note). Apps Script cannot run here, so the file is run against a small
// stand-in for a sheet: the same calls, the cells kept in arrays, and Google's
// habit of turning a text that looks like a date into one, unless the cell is
// plain text ("@"). The rows are invented.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import vm from 'node:vm';
import { rulesFromCsvTexts } from '../src/data/assemble.ts';
import { parseCsv, serializeCsv } from '../src/data/csv.ts';
import { fixtureCsvTexts } from './helpers.ts';

type Cell = string | boolean | Date;
interface FakeSheet {
  name: string;
  values: Cell[][];
  notes: string[][];
  formats: string[][];
}

const ZONE = 'America/New_York';
/** The moment of every edit here, and how the sheet shows it (Eastern). */
const NOW = '2026-12-28T16:05:02Z';
const NOW_SHOWN = '12/28/2026 11:05:02';

/** Google's Utilities.formatDate, for the one pattern the script uses. */
function formatDate(date: Date, zone: string, pattern: string): string {
  assert.equal(pattern, 'M/d/yyyy H:mm:ss');
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: zone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: '2-digit', second: '2-digit' }).formatToParts(date);
  const at = (type: string): string => parts.find((p) => p.type === type)!.value;
  return `${at('month')}/${at('day')}/${at('year')} ${Number(at('hour'))}:${at('minute')}:${at('second')}`;
}
class FixedDate extends Date {
  constructor(...args: [] | [string]) {
    super(args.length === 0 ? NOW : args[0]);
  }
}

const source = readFileSync(new URL('../data/apps-script/decided-on.gs', import.meta.url), 'utf8');
const context: { stampDecidedOn?: (e: unknown) => void; Date: unknown; Utilities: unknown } = { Date: FixedDate, Utilities: { formatDate } };
vm.createContext(context);
vm.runInContext(source, context);
const stamp = context.stampDecidedOn!;

function sheetOf(name: string, rows: Cell[][]): FakeSheet {
  const width = Math.max(...rows.map((r) => r.length));
  const values = rows.map((r) => [...r, ...Array<Cell>(width - r.length).fill('')]);
  return { name, values, notes: values.map((r) => r.map(() => '')), formats: values.map((r) => r.map(() => '')) };
}
/** What Google keeps of a text written into a cell of this format. */
const kept = (x: Cell, format: string): Cell => (typeof x === 'string' && format !== '@' && /^\d+\/\d+\/\d{4}( \d+:\d\d:\d\d)?$/.test(x) ? new Date(x) : x);

function rangeOf(s: FakeSheet, row: number, col: number, numRows = 1, numCols = 1) {
  const each = (f: (r: number, c: number, i: number, j: number) => void): void => {
    for (let i = 0; i < numRows; i++) for (let j = 0; j < numCols; j++) f(row - 1 + i, col - 1 + j, i, j);
  };
  return {
    getSheet: () => api(s),
    getRow: () => row,
    getLastRow: () => row + numRows - 1,
    getColumn: () => col,
    getLastColumn: () => col + numCols - 1,
    getValues: () => s.values.slice(row - 1, row - 1 + numRows).map((r) => r.slice(col - 1, col - 1 + numCols)),
    setValues: (v: Cell[][]) => each((r, c, i, j) => (s.values[r]![c] = kept(v[i]![j]!, s.formats[r]![c]!))),
    setNumberFormat: (f: string) => each((r, c) => (s.formats[r]![c] = f)),
    clearNote: () => each((r, c) => (s.notes[r]![c] = '')),
  };
}
function api(s: FakeSheet) {
  return {
    getName: () => s.name,
    getParent: () => ({ getSpreadsheetTimeZone: () => ZONE }),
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

describe('decided-on.gs, the sheet’s own script (DGS 2026-12-05, 2026-12-08, 2026-12-28)', () => {
  it('ExternalCourses: an edited ruling gets the date and time now and who changed it, in the value', () => {
    const s = sheetOf('ExternalCourses', [EXTERNAL_HEAD, ['Example State University', 'CS 501', 'Algorithms', 'algorithms', 'yes', 'yes'], ['Lakeside College', 'MA 201', 'Calculus']]);
    edit(s, 2, 4);
    assert.equal(s.values[1]![9], `${NOW_SHOWN} by editor@nd.edu`);
    assert.equal(s.formats[1]![9], '@', 'plain text, so Sheets never reads it back as a date');
    assert.equal(s.notes[1]![9], '', 'nothing goes in a note (DGS 2026-12-28)');
    assert.equal(s.values[2]![9], '', 'a row the edit did not touch keeps its cell');
  });
  it('names the editor by the whole address, as Google gives it (DGS 2026-12-28)', () => {
    const s = sheetOf('Courses', [COURSES_HEAD, ['CSE 60641', 'Graduate Operating Systems']]);
    edit(s, 2, 2, 'someone.else@nd.edu');
    assert.equal(s.values[1]![6], `${NOW_SHOWN} by someone.else@nd.edu`);
  });
  it('a row stamped before 2026-12-28 loses its note at its next edit', () => {
    const s = sheetOf('Courses', [COURSES_HEAD, ['CSE 60641', 'Graduate Operating Systems', '', '', '', '', new Date('2026-12-08T14:00:00Z')]]);
    s.notes[1]![6] = 'Last changed by someone@nd.edu';
    edit(s, 2, 2);
    assert.equal(s.values[1]![6], `${NOW_SHOWN} by editor@nd.edu`);
    assert.equal(s.notes[1]![6], '');
  });
  it('Courses: a row whose course_id the app reads as one is stamped, written in any case or spacing', () => {
    const s = sheetOf('Courses', [COURSES_HEAD, ['CSE 60641', 'Graduate Operating Systems', 'regular', 'yes', 'yes'], ['cse  40243', 'Compilers', 'regular', 'yes', 'yes']]);
    edit(s, 2, 5, 'editor@nd.edu', 2, 1);
    assert.equal(s.values[1]![6], `${NOW_SHOWN} by editor@nd.edu`);
    assert.equal(s.values[2]![6], `${NOW_SHOWN} by editor@nd.edu`);
  });
  it('NonCSECourses, the tab of the other departments (DGS 2026-12-26): stamped as Courses is, its note lines left alone', () => {
    const s = sheetOf('NonCSECourses', [COURSES_HEAD, ['MATH 60210', 'Basic Algebra', 'regular', 'yes', 'yes'], ['Rows below are drafts, not yet decided']]);
    edit(s, 2, 4, 'editor@nd.edu', 2, 1);
    assert.equal(s.values[1]![6], `${NOW_SHOWN} by editor@nd.edu`);
    assert.equal(s.values[2]![6], '');
  });
  it('a note line is left alone — a date would make the app read it as a broken row', () => {
    const s = sheetOf('Courses', [COURSES_HEAD, ['Rows below are drafts, not yet decided', 'see the README tab']]);
    edit(s, 2, 2);
    assert.equal(s.values[1]![6], '');
    const x = sheetOf('ExternalCourses', [EXTERNAL_HEAD, ['Example State University', '', 'transcripts list no course numbers']]);
    edit(x, 2, 3);
    assert.equal(x.values[1]![9], '', 'a university with no course_id is a note line');
  });
  it('a row the edit emptied loses its date', () => {
    const s = sheetOf('Courses', [COURSES_HEAD, ['', '', '', '', '', '', '12/1/2026 9:00:00 by someone@nd.edu']]);
    edit(s, 2, 1, 'editor@nd.edu', 1, 6);
    assert.equal(s.values[1]![6], '');
  });
  it('an emptied ExternalCourses row loses its date too, though its unticked box stays', () => {
    const s = sheetOf('ExternalCourses', [EXTERNAL_HEAD, ['', '', '', '', '', '', false, '', '', '12/1/2026 9:00:00 by someone@nd.edu']]);
    edit(s, 2, 1, 'editor@nd.edu', 1, 3);
    assert.equal(s.values[1]![9], '');
  });
  it('a date typed into decided_on by itself stays, and says who typed it, unless it names someone already', () => {
    const row = (decidedOn: Cell): Cell[] => ['Example State University', 'CS 501', 'Algorithms', '', '', '', false, '', '', decidedOn];
    const s = sheetOf('ExternalCourses', [EXTERNAL_HEAD, row('11/30/2026'), row(new Date('2026-11-30T15:00:00Z')), row('11/30/2026 by colleague@nd.edu'), row('')]);
    edit(s, 2, 10, 'dgs@nd.edu', 4, 1);
    assert.deepEqual(s.values.slice(1).map((r) => r[9]), ['11/30/2026 by dgs@nd.edu', '11/30/2026 10:00:00 by dgs@nd.edu', '11/30/2026 by colleague@nd.edu', '']);
  });
  it('an editor Google does not name — an account outside nd.edu — is said to be one', () => {
    const s = sheetOf('Courses', [COURSES_HEAD, ['CSE 60641', 'Graduate Operating Systems']]);
    edit(s, 2, 2, '');
    assert.equal(s.values[1]![6], `${NOW_SHOWN} by an editor outside nd.edu`);
  });
  it('changes nothing in a tab with no decided_on column, in the header row, or right of the table', () => {
    const p = sheetOf('Parameters', [['key', 'value', 'handbook_section', 'notes'], ['min_gpa', '3.0']]);
    const before = structuredClone(p.values);
    edit(p, 2, 2);
    assert.deepEqual(p.values, before);
    const s = sheetOf('Courses', [COURSES_HEAD, ['CSE 60641', 'Graduate Operating Systems', '', '', '', '', '', '', 'How to read this tab']]);
    edit(s, 1, 2);
    edit(s, 2, 9);
    assert.equal(s.values[1]![6], '');
    assert.equal(s.formats[1]![6], '');
  });
  it('a tab with its own decided_on and no rule of its own needs its first column filled', () => {
    const s = sheetOf('Universities', [['university', 'credit_system', 'decided_on'], ['Example State University', 'quarter'], ['', 'semester']]);
    edit(s, 2, 2, 'editor@nd.edu', 2, 1);
    assert.equal(s.values[1]![2], `${NOW_SHOWN} by editor@nd.edu`);
    assert.equal(s.values[2]![2], '');
  });
  it('the app reads a row the same whatever its decided_on says', () => {
    const texts = fixtureCsvTexts();
    const dated = (csv: string): string => {
      const [head, ...rows] = parseCsv(csv) as [string[], ...string[][]];
      const [col, id] = [head.indexOf('decided_on'), head.indexOf('course_id')];
      assert.ok(col !== -1 && id !== -1);
      return serializeCsv([head, ...rows.map((r) => r.map((c, j) => (j === col && r[id] !== '' ? `${NOW_SHOWN} by editor@nd.edu` : c)))]);
    };
    const meta = { source: 'snapshot', syncedAt: '2026-12-28T00:00:00Z' } as const;
    const plain = rulesFromCsvTexts(texts, meta);
    const named = rulesFromCsvTexts({ ...texts, courses: dated(texts.courses), noncse: dated(texts.noncse), external: dated(texts.external) }, meta);
    assert.deepEqual(named.courses, plain.courses);
    assert.deepEqual(named.issues, plain.issues);
    assert.deepEqual(named.external!.map((r) => ({ ...r, decidedOn: '' })), plain.external!.map((r) => ({ ...r, decidedOn: '' })));
  });
  it('is a trigger the DGS installs, not a simple onEdit that runs as the editor and cannot write the protected column', () => {
    assert.doesNotMatch(source, /function onEdit\b/);
    assert.match(source, /^\/\*\* @OnlyCurrentDoc \*\//);
  });
});
