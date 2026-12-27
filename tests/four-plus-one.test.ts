// "Taken as" on the one transcript of a 4+1 or 5+1 (DGS 2026-12-27): the first four years are
// undergraduate whatever the transcript or the course number says; after them the transcript's own
// UG/GR decides, else the university's course numbers from the rules sheet, else the student.
// Invented transcripts and an invented university only.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { parseCourseNumbers, type CourseNumbers } from '../src/data/course-numbers.ts';
import type { Season } from '../src/engine/types.ts';
import { parseExternalTranscript } from '../src/transcript/external.ts';
import type { Background } from '../src/ui/background.ts';
import { changedFields, levelNote, missingOf, previewRowOf, readyToAdd, relevelByAward, refillTakenAs, takenAsByAnswerNote } from '../src/ui/external-upload.ts';
import { coversBothDegrees, fillByYears, studyYears } from '../src/ui/four-plus-one.ts';
import { fillTakenAs, type TakenAsRow } from '../src/ui/taken-as.ts';
import { buildRules } from './helpers.ts';

type Slot = 'bachelors' | 'masters' | 'phd';
type SetByHand = { season: Season; year: number };

const ONE: Partial<Background> = { bachelors: 'elsewhere', graduate: 'elsewhere', samePlace: true, oneTranscript: true, finished: true };
const TWO: Partial<Background> = { ...ONE, oneTranscript: false };
/** The MSCSE page does not ask how many transcripts there are. */
const NOT_ASKED: Partial<Background> = { bachelors: 'elsewhere', graduate: 'elsewhere', samePlace: true, finished: true };

const NUMBERS_TEXT = 'undergraduate 1-499; shared 500-699; graduate 700-999';
const NUMBERS: CourseNumbers = (() => {
  const read = parseCourseNumbers(NUMBERS_TEXT);
  if (!('numbers' in read)) throw new Error(read.problem);
  return read.numbers;
})();

/** An invented transcript: lines above, then each term with its course numbers, then lines below. */
function transcript(o: { top?: string[]; terms: [string, ...(number | string)[]][]; bottom?: string[] }): string[] {
  const words = ['First', 'Second', 'Third', 'Fourth'];
  const rows = o.terms.flatMap(([term, ...ids]) => [term, ...ids.map((id, i) => `CSCI ${id} Sample ${words[i]} Topic 3.00 A`)]);
  return ['Sample Lakeside University', 'Office of the Registrar', 'OFFICIAL TRANSCRIPT', ...(o.top ?? []), 'Course Title Credits Grade', ...rows, ...(o.bottom ?? []), 'END OF TRANSCRIPT'];
}
/** Four undergraduate years; the last spring has a 700-level course a senior took. */
const FOUR: [string, ...(number | string)[]][] = [
  ['Fall 2029', 101, 102],
  ['Spring 2030', 103, 104],
  ['Fall 2030', 201, 202],
  ['Spring 2031', 203, 204],
  ['Fall 2031', 301, 302],
  ['Spring 2032', 303, 304],
  ['Fall 2032', 401, 402],
  ['Spring 2033', 403, 710],
];
/** …and a fifth: a graduate number, a shared one and an undergraduate one. */
const FIFTH: [string, ...(number | string)[]][] = [
  ['Fall 2033', 720, 550],
  ['Spring 2034', 730, 450],
];

function opened(lines: string[], slot: Slot, answers: Partial<Background> | undefined, o: { numbers?: CourseNumbers; award?: SetByHand } = {}) {
  const parsed = parseExternalTranscript(lines);
  const rows = parsed.courses.map((c) => previewRowOf(c, slot));
  const settled = fillTakenAs(rows, slot, parsed, answers, o.award, o.numbers);
  const by = (want: (r: (typeof rows)[number]) => boolean): string[] => rows.filter(want).map((r) => r.courseId.replace('CSCI ', ''));
  return { parsed, rows, settled, graduate: by((r) => r.level === 'graduate' && !r.levelOpen), open: by((r) => r.levelOpen === true) };
}

describe('the years a student took courses in', () => {
  const at = (...terms: [Season, number][]) => terms.map(([season, year]) => ({ season, year }));
  const yearsOf = (rows: ReturnType<typeof at>) => {
    const y = studyYears(rows);
    return [y.count, ...rows.map((r) => y.of(r))];
  };
  it('run from fall to summer', () => {
    assert.deepEqual(yearsOf(at(['fall', 2029], ['spring', 2030], ['summer', 2030], ['fall', 2030], ['spring', 2031])), [2, 1, 1, 1, 2, 2]);
  });
  it('leave out a year without a course', () => {
    assert.deepEqual(yearsOf(at(['fall', 2029], ['fall', 2030], ['fall', 2032], ['fall', 2033], ['fall', 2034])), [5, 1, 2, 3, 4, 5]);
  });
  it('go by the calendar where the studies began in a spring', () => {
    assert.deepEqual(yearsOf(at(['spring', 2030], ['fall', 2030], ['spring', 2031], ['fall', 2031])), [2, 1, 1, 2, 2]);
  });
  it('count a summer before the first semester with the first year', () => {
    assert.deepEqual(yearsOf(at(['summer', 2029], ['fall', 2029], ['spring', 2030], ['fall', 2030])), [2, 1, 1, 1, 2]);
  });
  it('say nothing of a row without its semester', () => {
    const unread = { season: 'fall' as const, seasonUnread: true as const, year: 2033 };
    const y = studyYears([...at(['fall', 2029]), unread, { season: 'fall', year: undefined }]);
    assert.deepEqual([y.count, y.of(unread), y.of({ season: 'fall', year: undefined })], [1, undefined, undefined]);
    assert.equal(studyYears([]).count, 0);
  });
});

describe('one transcript for both degrees, in the Previous Bachelor’s and Master’s row', () => {
  const program = 'Program: Bachelor of Science and Master of Science in Computer Science';

  it('the fifth year goes by the course numbers, a shared number is left to the student', () => {
    const o = opened(transcript({ top: [program], terms: [...FOUR, ...FIFTH] }), 'masters', ONE, { numbers: NUMBERS });
    assert.equal(o.rows.length, 20);
    assert.deepEqual([o.graduate, o.open], [['720', '730'], ['550']]);
    assert.deepEqual(o.settled, { mixed: true, byYears: true });
    const source = (id: string) => o.rows.find((r) => r.courseId === `CSCI ${id}`)!.levelSource;
    assert.deepEqual([source('101'), source('710'), source('720'), source('450')], ['years', 'years', 'number', 'number']);
  });

  it('without the university’s course numbers, the whole fifth year is the student’s to choose', () => {
    const o = opened(transcript({ top: [program], terms: [...FOUR, ...FIFTH] }), 'masters', ONE);
    assert.deepEqual([o.graduate, o.open], [[], ['720', '550', '730', '450']]);
  });

  it('the transcript’s own UG and GR decide the fifth year, not the first four', () => {
    const levels = ['UG', 'UG', 'UG', 'UG', 'UG', 'UG', 'UG', 'GR', 'GR', 'UG'];
    const lines = ['Sample Lakeside University', 'OFFICIAL TRANSCRIPT'];
    [...FOUR, ...FIFTH].forEach(([term, ...ids], i) => lines.push(term, ...ids.map((id, n) => `CSCI ${id} ${levels[i]}  Sample ${n === 0 ? 'First' : 'Second'} Topic   3.0   A`)));
    const o = opened([...lines, 'END OF TRANSCRIPT'], 'masters', ONE, { numbers: NUMBERS });
    assert.equal(o.parsed.courses.filter((c) => c.levelPrinted).length, 20, 'the reader must have read the column');
    // Spring 2033 prints GR for both of its courses; Spring 2034 prints UG for a 730.
    assert.deepEqual([o.graduate, o.open], [['720', '550'], []]);
    assert.equal(o.rows.find((r) => r.courseId === 'CSCI 710')!.registeredLevel, 'graduate', 'kept for the check against the printed totals');
  });

  it('a scholarship’s date does not end the undergraduate years, nor is it kept as the award', () => {
    const o = opened(transcript({ top: [program, 'Merit Scholarship awarded 05/15/2031'], terms: [...FOUR, ...FIFTH] }), 'masters', ONE, { numbers: NUMBERS });
    assert.equal(o.parsed.bachelorsConferredOn, '2031-05-15', 'the invented transcript must be one the reader takes for the award');
    assert.deepEqual([o.graduate, o.open], [['720', '730'], ['550']]);
    assert.deepEqual([o.settled.bachelorsConferredOn, o.settled.awardNotUsed], [undefined, '2031-05-15']);
  });

  it('the bachelor’s award after the fourth year is kept; both degrees awarded together still have a graduate year', () => {
    for (const [line, date] of [['Degree Awarded: Bachelor of Science 05/20/2033', '2033-05-20'], ['Degree Awarded: Bachelor of Science 05/20/2034', '2034-05-20']] as const) {
      const o = opened(transcript({ terms: [...FOUR, ...FIFTH], bottom: [line] }), 'masters', ONE, { numbers: NUMBERS });
      assert.deepEqual([o.graduate, o.open, o.settled.bachelorsConferredOn], [['720', '730'], ['550'], date]);
    }
  });

  it('a leave does not make the fourth year a fifth', () => {
    const late = FOUR.map(([term, ...ids], i): [string, ...(number | string)[]] => [i < 6 ? term : term.replace(/\d+/, (y) => String(Number(y) + 1)), ...ids]);
    const o = opened(transcript({ top: [program], terms: late }), 'masters', ONE, { numbers: NUMBERS });
    assert.deepEqual([o.graduate, o.open], [[], []]);
    assert.ok(o.rows.every((r) => r.level === 'undergraduate'));
  });

  it('a student who finished in three years says so by the award they set', () => {
    const lines = transcript({ top: [program], terms: [...FOUR.slice(0, 6), ['Fall 2032', 720, 550], ['Spring 2033', 730, 450]] });
    assert.deepEqual(opened(lines, 'masters', ONE, { numbers: NUMBERS }).graduate, []);
    const set = opened(lines, 'masters', ONE, { numbers: NUMBERS, award: { season: 'spring', year: 2032 } });
    assert.deepEqual([set.graduate, set.open], [['720', '730'], ['550']]);
  });

  it('Notre Dame’s own transcript keeps the levels it states', () => {
    const row = (level: 'undergraduate' | 'graduate', year: number) => previewRowOf({ courseId: 'CSE 60000', title: 'Sample Topic', credits: 3, grade: 'A', season: 'fall', year, level } as Parameters<typeof previewRowOf>[0], 'masters');
    const rows = [row('undergraduate', 2030), row('graduate', 2031)];
    assert.equal(fillTakenAs(rows, 'masters', { university: 'University of Notre Dame' }, ONE).byYears, undefined);
    assert.deepEqual(rows.map((r) => r.level), ['undergraduate', 'graduate']);
  });
});

describe('whether the transcript in that row covers both degrees', () => {
  const rows = (years: number, printed?: 'both'): TakenAsRow[] =>
    Array.from({ length: years * 2 }, (_, i) => ({
      courseId: 'CSCI 100',
      season: i % 2 === 0 ? ('fall' as const) : ('spring' as const),
      year: 2029 + Math.ceil(i / 2),
      level: 'graduate' as const,
      levelSource: 'slot' as const,
      ...(printed ? { registeredLevel: i < years ? ('undergraduate' as const) : ('graduate' as const), levelPrinted: true as const } : {}),
    }));
  const cases: [string, number, boolean | undefined, boolean, 'both' | undefined, boolean][] = [
    ['more than four years, whatever was answered', 5, false, false, undefined, true],
    ['one transcript, answered on the Ph.D. page', 4, true, false, undefined, true],
    ['a transcript for each degree', 4, false, true, undefined, false],
    ['two years: the master’s alone, whatever was answered', 2, true, true, undefined, false],
    ['not asked, three years that name the bachelor’s degree', 3, undefined, true, undefined, true],
    ['not asked, three years that print both levels', 3, undefined, false, 'both', true],
    ['not asked, three years with no sign of the bachelor’s', 3, undefined, false, undefined, false],
  ];
  for (const [what, years, one, named, printed, expected] of cases) it(`${what}: ${expected}`, () => assert.equal(coversBothDegrees(rows(years, printed), one, named), expected));

  it('the MSCSE page, which does not ask: a combined record is read by its years', () => {
    const o = opened(transcript({ top: ['Program: Bachelor of Science in Computer Science'], terms: [...FOUR, ...FIFTH] }), 'masters', NOT_ASKED, { numbers: NUMBERS });
    assert.deepEqual([o.graduate, o.open], [['720', '730'], ['550']]);
  });
});

describe('a transcript for each degree', () => {
  it('the undergraduate one is all “UG student”, and says why where the reading was otherwise', () => {
    const lines = transcript({ top: ['Program: Bachelor of Science in Computer Science', 'Merit Scholarship awarded 05/15/2031'], terms: FOUR });
    const o = opened(lines, 'bachelors', TWO, { numbers: NUMBERS });
    assert.deepEqual([o.graduate, o.open, o.settled.byYears], [[], [], undefined]);
    assert.deepEqual([o.settled.byAnswer, o.settled.byAnswerBecause], ['some', 'own-transcript']);
    assert.equal(takenAsByAnswerNote(o.settled), 'Every course is filled in as “UG student”, because you answered that each degree has its own transcript. Change a row if that is wrong.');
    const undecided = opened(lines, 'bachelors', NOT_ASKED).settled;
    assert.equal(takenAsByAnswerNote(undecided), 'Every course is filled in as “UG student”, because they are all from your first four years at this university. Change a row if that is wrong.');
  });

  it('an undergraduate one of five years stays the bachelor’s; not answered, it is taken for both', () => {
    const lines = transcript({ terms: [...FOUR, ...FIFTH] });
    assert.deepEqual(opened(lines, 'bachelors', TWO, { numbers: NUMBERS }).graduate, []);
    assert.deepEqual(opened(lines, 'bachelors', NOT_ASKED, { numbers: NUMBERS }).graduate, ['720', '730']);
  });

  it('the graduate one is all “Grad student”, also where it dates both degrees after its last course', () => {
    const master: [string, ...(number | string)[]][] = [['Fall 2033', 720, 550], ['Spring 2034', 730, 540]];
    for (const bottom of [[], ['Degree Awarded: Bachelor of Science 05/20/2034', 'Degree Awarded: Master of Science 05/20/2034']]) {
      const o = opened(transcript({ terms: master, bottom }), 'masters', TWO, { numbers: NUMBERS });
      assert.deepEqual([o.graduate.length, o.open, o.settled.byYears], [4, [], undefined]);
    }
  });

  it('the undergraduate one put in the Master’s row is said to be in the wrong row', () => {
    assert.equal(opened(transcript({ top: ['Program: Bachelor of Science in Computer Science'], terms: FOUR }), 'masters', TWO).settled.maybeUndergraduate, true);
  });
});

describe('filled in again when something it goes by changes', () => {
  const rules = buildRules({ universities: [{ university: 'Sample Lakeside University', course_numbers: NUMBERS_TEXT }] });
  type Preview = Parameters<typeof refillTakenAs>[0];
  function preview(university: string): Preview {
    const o = opened(transcript({ terms: [...FOUR, ...FIFTH] }), 'masters', ONE);
    for (const r of o.rows) r.read = { course: r.courseId, title: r.title, credits: r.credits, season: r.season, year: r.year, grade: r.grade, level: r.level, levelSource: r.levelSource, ...(r.levelOpen ? { levelOpen: true as const } : {}) };
    return { slot: 'masters', university, rows: o.rows, mixedLevels: true, byYears: true } as Preview;
  }
  const row = (p: Preview, id: string) => p.rows.find((r) => r.courseId === `CSCI ${id}`)!;

  it('the university’s name, typed or corrected', () => {
    const p = preview('');
    assert.equal(p.rows.filter((r) => r.levelOpen).length, 4);
    p.university = 'SAMPLE LAKESIDE UNIVERSITY';
    assert.equal(refillTakenAs(p, rules, 'phd'), true);
    assert.deepEqual(p.rows.filter((r) => r.levelOpen).map((r) => r.courseId), ['CSCI 550']);
    assert.deepEqual([row(p, '720').level, row(p, '450').level], ['graduate', 'undergraduate']);
    // An undergraduate row that cannot matter leaves the ticked ones, as on import.
    assert.deepEqual([row(p, '720').include, row(p, '450').include, row(p, '450').irrelevant], [true, false, true]);
  });

  it('a row the student has set stays, whatever changes after it', () => {
    const p = preview('');
    Object.assign(row(p, '720'), { level: 'undergraduate', levelSource: 'student' });
    delete row(p, '720').levelOpen;
    p.university = 'Sample Lakeside University';
    refillTakenAs(p, rules, 'phd');
    assert.deepEqual([row(p, '720').level, row(p, '730').level], ['undergraduate', 'graduate']);
  });

  it('the award semester the student sets ends the undergraduate years, and emptying the box undoes it', () => {
    const p = preview('Sample Lakeside University');
    refillTakenAs(p, rules, 'phd');
    assert.equal(row(p, '710').level, 'undergraduate');
    p.bachelorsAwarded = { season: 'fall', year: 2032 };
    p.bachelorsSource = 'student';
    relevelByAward(p, rules, 'phd');
    assert.deepEqual([row(p, '710').level, row(p, '403').level, row(p, '402').level], ['graduate', 'undergraduate', 'undergraduate']);
    assert.equal(p.mixedLevels, true);
    assert.deepEqual(changedFields(row(p, '710')), ['level'], 'their award made it one: the DGS sees that');
    p.bachelorsAwarded = undefined;
    relevelByAward(p, rules, 'phd');
    assert.equal(row(p, '710').level, 'undergraduate');
    assert.deepEqual(changedFields(row(p, '710')), []);
  });

  it('a year or a course number the student types', () => {
    const p = preview('Sample Lakeside University');
    p.rows.push({ include: true, courseId: 'CSCI 740', title: 'Sample Topic', credits: 3, grade: 'A', season: 'fall', year: undefined, level: 'graduate', levelSource: 'slot', manual: true } as Preview['rows'][number]);
    refillTakenAs(p, rules, 'phd');
    const typed = row(p, '740');
    assert.equal(typed.levelOpen, true, 'a graduate number may be from any year');
    typed.year = 2030;
    refillTakenAs(p, rules, 'phd');
    assert.deepEqual([typed.level, typed.levelSource], ['undergraduate', 'years']);
    typed.year = 2033;
    refillTakenAs(p, rules, 'phd');
    assert.deepEqual([typed.level, typed.levelSource], ['graduate', 'number']);
    typed.courseId = 'CSCI 540';
    refillTakenAs(p, rules, 'phd');
    assert.equal(typed.levelOpen, true);
  });

  it('every other transcript is left alone', () => {
    const p = { ...preview(''), byYears: undefined } as Preview;
    const before = JSON.stringify(p.rows);
    assert.equal(refillTakenAs(p, rules, 'phd'), false);
    assert.equal(JSON.stringify(p.rows), before);
  });

  it('a row waits for its choice, which counts as the student’s own; the app’s own filling in does not', () => {
    const p = preview('');
    const r = row(p, '720');
    assert.deepEqual([readyToAdd(r), missingOf(r)], [false, ['a choice under “Taken as”']]);
    const noYear = { ...r, year: undefined };
    assert.deepEqual(missingOf(noYear), ['a year'], 'the year may settle it');
    p.university = 'Sample Lakeside University';
    refillTakenAs(p, rules, 'phd');
    assert.deepEqual([readyToAdd(r), changedFields(r)], [true, []]);
    const shared = row(p, '550');
    shared.levelSource = 'student'; // chosen: “Grad student”, the menu's own value
    delete shared.levelOpen;
    assert.deepEqual([readyToAdd(shared), changedFields(shared)], [true, ['level']]);
  });

  it('the note counts each reason', () => {
    const p = preview('Sample Lakeside University');
    refillTakenAs(p, rules, 'phd');
    assert.equal(
      levelNote(p, NUMBERS),
      '16 rows as “UG student”, because they are from your first four years at this university; 3 rows by the university’s course numbers (undergraduate 1–499, shared 500–699, graduate 700–999); 1 row left for you to choose, because neither the transcript nor the course number says.',
    );
    assert.match(levelNote(preview('')), /; 4 rows left for you to choose, because the transcript does not say and the course rules do not have this university’s course numbers yet\.$/);
  });
});

it('fillByYears: a row without a year waits, unless it can only be undergraduate', () => {
  const row = (courseId: string, over: Partial<TakenAsRow> = {}): TakenAsRow => ({ courseId, season: 'fall', year: undefined, level: 'graduate', levelSource: 'slot', ...over });
  const rows = [row('CSCI 101'), row('CSCI 720'), row('CSCI 550'), row('CSCI 720', { registeredLevel: 'undergraduate', levelPrinted: true }), row('CSCI 101', { registeredLevel: 'graduate', levelPrinted: true })];
  fillByYears(rows, NUMBERS);
  assert.deepEqual(rows.map((r) => (r.levelOpen ? 'open' : r.level)), ['undergraduate', 'open', 'open', 'undergraduate', 'open']);
});
