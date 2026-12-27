// A bachelor's and a master's at one university need not be a 4+1 (DGS 2026-12-27: some students did
// them separately, and the university may still print both on one PDF). The questions name the two cases
// apart, and on one transcript for two separate programs the semester the bachelor's was awarded parts
// the courses. Invented transcripts and an invented university only.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { Program, Season, Student } from '../src/engine/types.ts';
import { parseExternalTranscript } from '../src/transcript/external.ts';
import { readBackgroundFromPriorBachelors, readBackgroundFromPriorGraduate } from '../src/ui/background-from-transcript.ts';
import { draftForProgram, mergeReading } from '../src/ui/background-read.ts';
import {
  asksOneTranscript,
  chooseDegree,
  completeBackground,
  degreeChoiceOf,
  degreeOptions,
  describeBackground,
  graduateSteps,
  isFourPlusOne,
  priorSlotsFor,
  priorSlotsForDraft,
  type Background,
  type DegreeChoice,
} from '../src/ui/background.ts';
import { combinedTranscriptNote, slotLabelFor } from '../src/ui/external-rows.ts';
import { changedFields, levelNote, missingOf, previewRowOf, readyToAdd, relevelByAward, refillTakenAs, takenAsByAnswerNote } from '../src/ui/external-upload.ts';
import { validateStudent } from '../src/ui/state.ts';
import { fillTakenAs, noCombinedRecord } from '../src/ui/taken-as.ts';
import { buildRules } from './helpers.ts';
import { phdStudent } from './helpers/student.ts';

type Answers = Partial<Background>;
const ELSEWHERE: Answers = { bachelors: 'elsewhere', graduate: 'elsewhere' };
const COMBINED: Answers = { ...ELSEWHERE, samePlace: true, combinedProgram: true, oneTranscript: true, finished: true };
const SEPARATE: Answers = { ...COMBINED, combinedProgram: false };
const SEPARATE_TWO: Answers = { ...SEPARATE, oneTranscript: false };
/** The answer "Yes" to the question asked until 2026-12-27, which named only the 4+1. */
const BEFORE: Answers = { ...ELSEWHERE, samePlace: true, oneTranscript: true, finished: true };

describe('“Which degree was it?”', () => {
  it('a bachelor’s from another university: the most probable first, the combined program before the separate one', () => {
    assert.deepEqual(degreeOptions(ELSEWHERE).map((c) => [c.value, c.head]), [
      ['masters', 'A master’s, at a different university from my bachelor’s'],
      ['combined', 'A combined bachelor’s and master’s program, such as a 4+1 or 5+1'],
      ['same', 'A separate master’s, at the same university as my bachelor’s'],
      ['phd', 'A Ph.D.'],
      ['both', 'Both a master’s and a Ph.D.'],
    ]);
  });
  it('a bachelor’s from Notre Dame, or a degree beside the Notre Dame MSCSE: only the degree', () => {
    for (const b of [{ bachelors: 'nd-other', graduate: 'elsewhere' }, { bachelors: 'elsewhere', graduate: 'nd-mscse', alsoElsewhere: true }] as Answers[]) {
      assert.deepEqual(degreeOptions(b).map((c) => c.value), ['masters', 'phd', 'both'], JSON.stringify(b));
    }
  });
  it('each choice is put on the answer and read back from it', () => {
    const want: Record<DegreeChoice, Answers> = {
      masters: { samePlace: false, elsewhereDegree: 'masters' },
      phd: { samePlace: false, elsewhereDegree: 'phd' },
      both: { samePlace: false, elsewhereDegree: 'both' },
      combined: { samePlace: true, combinedProgram: true },
      same: { samePlace: true, combinedProgram: false },
    };
    for (const v of Object.keys(want) as DegreeChoice[]) {
      const b: Answers = { ...ELSEWHERE };
      chooseDegree(b, v);
      assert.equal(degreeChoiceOf(b), v);
      assert.deepEqual(JSON.parse(JSON.stringify(b)), { ...ELSEWHERE, ...want[v] });
    }
  });
  it('one transcript or two: kept between the two programs at one university, gone with any other degree', () => {
    const b: Answers = { ...COMBINED };
    chooseDegree(b, 'same');
    assert.equal(b.oneTranscript, true);
    chooseDegree(b, 'masters');
    assert.equal(b.oneTranscript, undefined);
  });
  it('a “Yes” from before the question named two programs is asked again, and is a 4+1 until then', () => {
    assert.equal(degreeChoiceOf(BEFORE), undefined);
    assert.equal(completeBackground(BEFORE, 'phd'), undefined);
    assert.equal(isFourPlusOne(BEFORE), true);
    // Nothing else is asked again: a different university, a Ph.D., one of each.
    for (const elsewhereDegree of ['masters', 'phd', 'both'] as const) assert.ok(completeBackground({ ...ELSEWHERE, samePlace: false, elsewhereDegree, finished: true }, 'phd'));
  });
  it('an answer from a loaded file is kept, and dropped where it is not asked', () => {
    const loaded = (background: object): Student['background'] => validateStudent({ ...phdStudent(), background }, []).background;
    for (const b of [COMBINED, SEPARATE, SEPARATE_TWO]) assert.deepEqual(loaded(b), b);
    assert.equal(loaded({ ...BEFORE })?.combinedProgram, undefined);
    assert.equal(loaded({ ...SEPARATE, samePlace: false, elsewhereDegree: 'masters' })?.combinedProgram, undefined);
    assert.equal(loaded({ ...SEPARATE, bachelors: 'nd-other' })?.combinedProgram, undefined);
    assert.deepEqual(validateStudent({ ...phdStudent(), backgroundDraft: { ...ELSEWHERE, samePlace: true, combinedProgram: false } }, []).backgroundDraft, { ...ELSEWHERE, samePlace: true, combinedProgram: false });
    assert.deepEqual(completeBackground({ ...SEPARATE }, 'phd'), SEPARATE);
    assert.deepEqual(completeBackground({ ...SEPARATE }, 'mscse'), { ...ELSEWHERE, samePlace: true, combinedProgram: false, finished: true }, 'the MSCSE is not asked how many transcripts there are');
  });
});

describe('what the answer shows', () => {
  it('two separate programs: one transcript or two is asked, and decides the rows, as for a 4+1', () => {
    for (const b of [COMBINED, SEPARATE]) {
      assert.equal(asksOneTranscript(b, 'phd'), true);
      assert.equal(asksOneTranscript(b, 'mscse'), false);
      assert.deepEqual(priorSlotsFor(b as Background, 'phd'), ['masters']);
      assert.deepEqual(priorSlotsFor({ ...b, oneTranscript: false } as Background, 'phd'), ['bachelors', 'masters']);
      assert.deepEqual(priorSlotsForDraft({ ...b, oneTranscript: undefined }, 'phd'), ['bachelors', 'masters']);
      assert.deepEqual(priorSlotsFor(b as Background, 'mscse'), ['masters']);
    }
  });
  it('the row for one transcript is named for both degrees, and “4+1 or 5+1” only for a 4+1', () => {
    const at = (b: Answers, program: Program = 'phd'): Student => ({ ...phdStudent(), program, background: b as Background });
    assert.equal(slotLabelFor('masters', at(SEPARATE)), 'Previous Bachelor’s and Master’s Transcript');
    assert.equal(slotLabelFor('masters', at(COMBINED)), 'Previous Bachelor’s and Master’s Transcript (4+1 or 5+1)');
    assert.equal(slotLabelFor('masters', at(SEPARATE_TWO)), 'Previous Master’s Transcript');
    assert.match(combinedTranscriptNote(at(SEPARATE)) ?? '', /^Import the one transcript that covers both degrees\./);
    assert.equal(combinedTranscriptNote(at(SEPARATE_TWO)), undefined);
    assert.match(combinedTranscriptNote(at(SEPARATE, 'mscse')) ?? '', /^From the same university as your bachelor’s/);
  });
  it('the summary line names the program', () => {
    assert.match(describeBackground(SEPARATE as Background), /a master’s, finished, at the same university as the bachelor’s \(a separate program\), one transcript for both$/);
    assert.match(describeBackground({ ...SEPARATE_TWO, finished: false } as Background), /a master’s, not finished, at the same university as the bachelor’s \(a separate program\), a transcript for each$/);
  });
});

describe('the Notre Dame answers, one step at a time', () => {
  const steps = (b: Answers, program: Program): string[] => graduateSteps(b, program).map((c) => c.head);
  it('the Ph.D.’s four are one “Yes, at Notre Dame”, where the most probable of them stood', () => {
    assert.deepEqual(steps({ bachelors: 'elsewhere' }, 'phd'), ['No', 'Yes, at another university', 'Yes, at Notre Dame']);
    assert.deepEqual(steps({ bachelors: 'nd-cse', ndIntegrated: true }, 'phd'), ['Yes, at Notre Dame', 'Yes, at another university']);
    assert.deepEqual(steps({ bachelors: 'nd-other' }, 'phd'), ['No', 'Yes, at Notre Dame', 'Yes, at another university']);
  });
  it('the MSCSE’s one stays as it is; a 4+1 student there, with only “No” left, is not asked', () => {
    assert.deepEqual(steps({ bachelors: 'elsewhere' }, 'mscse'), ['No', 'Yes, at another university', 'Yes, at Notre Dame in another department']);
    assert.deepEqual(completeBackground({ bachelors: 'nd-cse', ndIntegrated: true }, 'mscse'), { bachelors: 'nd-cse', ndIntegrated: true, graduate: 'none' });
    assert.equal(completeBackground({ bachelors: 'nd-cse', ndIntegrated: false }, 'mscse'), undefined);
    assert.equal(completeBackground({ bachelors: 'nd-cse', ndIntegrated: true }, 'phd'), undefined);
  });
});

describe('what transcripts say of it', () => {
  it('that both degrees are from one university, never whether they were one program', () => {
    const one = phdStudent({ backgroundDraft: { bachelors: 'elsewhere' } });
    mergeReading(one, readBackgroundFromPriorGraduate({ slot: 'masters', university: 'Sample Lakeside University', conferred: true, bachelorsOnThisTranscript: true }));
    const two = phdStudent();
    mergeReading(two, readBackgroundFromPriorBachelors('Sample Lakeside University'));
    mergeReading(two, readBackgroundFromPriorGraduate({ slot: 'masters', university: 'Sample Lakeside University', conferred: true, bachelorsUniversity: 'Sample Lakeside University' }));
    for (const [s, oneTranscript] of [[one, true], [two, false]] as const) {
      assert.deepEqual([s.backgroundDraft?.samePlace, s.backgroundDraft?.oneTranscript, s.backgroundDraft?.combinedProgram], [true, oneTranscript, undefined]);
      assert.equal(completeBackground(s.backgroundDraft, 'phd'), undefined, 'the student is asked');
    }
  });
  it('a Ph.D.’s transcript says nothing of where the bachelor’s and a master’s were', () => {
    const s = phdStudent({ backgroundDraft: { bachelors: 'elsewhere' } });
    mergeReading(s, readBackgroundFromPriorGraduate({ slot: 'phd', university: 'Sample Lakeside University', conferred: true, bachelorsUniversity: 'Sample Lakeside University', bachelorsOnThisTranscript: true }));
    assert.deepEqual(s.backgroundDraft, { bachelors: 'elsewhere', graduate: 'elsewhere', elsewhereDegree: 'phd', finished: true });
    // …nor does an undergraduate one added after a Ph.D.'s from there.
    mergeReading(s, readBackgroundFromPriorBachelors('Sample Lakeside University', 'Sample Lakeside University'));
    assert.equal(s.backgroundDraft?.samePlace, undefined);
  });
  it('the answer goes with the graduate degree it is about', () => {
    assert.deepEqual(draftForProgram({ bachelors: 'elsewhere', graduate: 'nd-mscse', samePlace: true, combinedProgram: false } as Answers, 'mscse'), { bachelors: 'elsewhere' });
    assert.deepEqual(draftForProgram(SEPARATE, 'mscse'), SEPARATE);
  });
});

/** An invented transcript: lines above, then each term with its course numbers, then lines below. */
function transcript(o: { top?: string[]; terms: [string, ...(number | string)[]][]; bottom?: string[] }): string[] {
  const words = ['First', 'Second', 'Third', 'Fourth'];
  const rows = o.terms.flatMap(([term, ...ids]) => [term, ...ids.map((id, i) => `CSCI ${id} Sample ${words[i]} Topic 3.00 A`)]);
  return ['Sample Lakeside University', 'Office of the Registrar', 'OFFICIAL TRANSCRIPT', ...(o.top ?? []), 'Course Title Credits Grade', ...rows, ...(o.bottom ?? []), 'END OF TRANSCRIPT'];
}
type Terms = [string, ...(number | string)[]][];
/** Four undergraduate years; the last spring has a 700-level course a senior took. */
const FOUR: Terms = [
  ['Fall 2029', 101, 102],
  ['Spring 2030', 103, 104],
  ['Fall 2030', 201, 202],
  ['Spring 2031', 203, 204],
  ['Fall 2031', 301, 302],
  ['Spring 2032', 303, 304],
  ['Fall 2032', 401, 402],
  ['Spring 2033', 403, 710],
];
/** …and a master's begun a year later, with a 400-level course in it. */
const MASTERS: Terms = [
  ['Fall 2034', 720, 450],
  ['Spring 2035', 730, 740],
  ['Fall 2035', 750, 760],
];
const BOTH = [...FOUR, ...MASTERS];
const AWARDED = 'Degree Awarded: Bachelor of Science 05/20/2033';
type SetByHand = { season: Season; year: number };

function opened(lines: string[], slot: 'bachelors' | 'masters' | 'phd', answers: Answers | undefined, award?: SetByHand) {
  const parsed = parseExternalTranscript(lines);
  const rows = parsed.courses.map((c) => previewRowOf(c, slot));
  const settled = fillTakenAs(rows, slot, parsed, answers, award);
  const by = (want: (r: (typeof rows)[number]) => boolean): string[] => rows.filter(want).map((r) => r.courseId.replace('CSCI ', ''));
  return { parsed, rows, settled, graduate: by((r) => r.level === 'graduate' && !r.levelOpen), open: by((r) => r.levelOpen === true) };
}
const MASTERS_COURSES = ['720', '450', '730', '740', '750', '760'];

describe('“Taken as” on one transcript for two separate programs', () => {
  it('the award the transcript dates parts them, whatever the course numbers', () => {
    const o = opened(transcript({ top: [AWARDED], terms: BOTH, bottom: ['Degree Awarded: Master of Science 12/18/2035'] }), 'masters', SEPARATE);
    assert.deepEqual([o.graduate, o.open], [MASTERS_COURSES, []]);
    assert.deepEqual([o.settled.byAward, o.settled.byYears, o.settled.mixed, o.settled.bachelorsConferredOn !== undefined, o.settled.awardNotUsed], [true, undefined, true, true, undefined]);
  });
  it('a 4+1’s goes by its years and course numbers instead', () => {
    const o = opened(transcript({ top: [AWARDED], terms: BOTH }), 'masters', COMBINED);
    assert.deepEqual([o.settled.byAward, o.settled.byYears], [undefined, true]);
  });
  it('no date: every course waits for the semester the student enters', () => {
    const o = opened(transcript({ terms: BOTH }), 'masters', SEPARATE);
    assert.deepEqual([o.graduate, o.open.length, o.settled.byAward], [[], o.rows.length, true]);
  });
  it('…which is not asked again when it is on the record', () => {
    const o = opened(transcript({ terms: BOTH }), 'masters', SEPARATE, { season: 'spring', year: 2033 });
    assert.deepEqual([o.graduate, o.open], [MASTERS_COURSES, []]);
    assert.ok(o.rows.every((r) => r.levelSource === 'award'));
  });
  it('a date that cannot be the award (a scholarship’s, or one with no course after it) is not used', () => {
    for (const top of [['Program: Bachelor of Science in Computer Science', 'Merit Scholarship awarded 05/15/2031'], ['Degree Awarded: Bachelor of Science 12/18/2035']]) {
      const o = opened(transcript({ top, terms: BOTH }), 'masters', SEPARATE);
      assert.deepEqual([o.graduate, o.open.length], [[], o.rows.length], top.join(' / '));
      if (o.parsed.bachelorsConferredOn !== undefined) assert.equal(o.settled.awardNotUsed, o.parsed.bachelorsConferredOn);
      assert.equal(o.settled.bachelorsConferredOn, undefined);
    }
  });
  it('an award the student set by hand wins over the transcript’s date', () => {
    const o = opened(transcript({ top: [AWARDED], terms: BOTH }), 'masters', SEPARATE, { season: 'fall', year: 2032 });
    assert.deepEqual(o.graduate, ['403', '710', ...MASTERS_COURSES]);
  });
  it('the MSCSE page, which does not ask: more than four years are both degrees, two are the master’s', () => {
    const notAsked: Answers = { ...SEPARATE, oneTranscript: undefined };
    assert.equal(opened(transcript({ terms: BOTH }), 'masters', notAsked).settled.byAward, true);
    const alone = opened(transcript({ terms: MASTERS, bottom: ['Degree Awarded: Master of Science 12/18/2035'] }), 'masters', notAsked);
    assert.deepEqual([alone.graduate.length, alone.open, alone.settled.byAward], [alone.rows.length, [], undefined]);
  });
});

describe('a transcript for each of two separate programs', () => {
  it('no transcript covers both', () => {
    assert.deepEqual([noCombinedRecord(SEPARATE_TWO), noCombinedRecord(SEPARATE), noCombinedRecord({ ...COMBINED, oneTranscript: false })], [true, false, false]);
  });
  it('the undergraduate one is all “UG student”, however many years; the master’s all “Grad student”, also with a third year', () => {
    const misread = opened(transcript({ top: ['Program: Bachelor of Science in Computer Science', 'Merit Scholarship awarded 05/15/2031'], terms: [...FOUR, ['Fall 2033', 405, 406]] }), 'bachelors', SEPARATE_TWO);
    assert.deepEqual([misread.graduate, misread.open], [[], []]);
    assert.equal(takenAsByAnswerNote(misread.settled), 'Every course is filled in as “UG student”, because you answered that each degree has its own transcript. Change a row if that is wrong.');
    const master = opened(transcript({ top: ['Admitted with: Bachelor of Science'], terms: [...MASTERS, ['Fall 2036', 770, 780]] }), 'masters', SEPARATE_TWO);
    assert.deepEqual([master.graduate.length, master.open, master.settled.termPrefill], [master.rows.length, [], undefined]);
  });
  it('one or two not answered yet: the Undergraduate row says it is the undergraduate transcript', () => {
    const o = opened(transcript({ top: ['Program: Bachelor of Science in Computer Science', 'Merit Scholarship awarded 05/15/2031'], terms: FOUR }), 'bachelors', { ...SEPARATE, oneTranscript: undefined });
    assert.deepEqual([o.graduate, o.open], [[], []]);
    assert.equal(takenAsByAnswerNote(o.settled), 'Every course is filled in as “UG student”, because you are importing it as your undergraduate transcript. Change a row if that is wrong.');
  });
});

describe('the preview of one transcript for two separate programs', () => {
  const rules = buildRules({});
  type Preview = Parameters<typeof refillTakenAs>[0];
  function preview(lines = transcript({ terms: BOTH })): Preview {
    const o = opened(lines, 'masters', SEPARATE);
    for (const r of o.rows) r.read = { course: r.courseId, title: r.title, credits: r.credits, season: r.season, year: r.year, grade: r.grade, level: r.level, levelSource: r.levelSource, ...(r.levelOpen ? { levelOpen: true as const } : {}) };
    return { slot: 'masters', university: 'Sample Lakeside University', rows: o.rows, mixedLevels: true, byAward: true, bachelorsRequired: true } as Preview;
  }
  const row = (p: Preview, id: string) => p.rows.find((r) => r.courseId === `CSCI ${id}`)!;
  const enter = (p: Preview, award: SetByHand | undefined): void => {
    p.bachelorsAwarded = award;
    p.bachelorsSource = 'student';
    relevelByAward(p, rules, 'phd');
  };

  it('entering the semester fills in every row, and emptying it opens them again', () => {
    const p = preview();
    assert.equal(levelNote(p), 'Every row left until you enter the semester your bachelor’s degree was awarded.');
    assert.equal(readyToAdd(row(p, '720')), false);
    enter(p, { season: 'spring', year: 2033 });
    assert.equal(p.rows.some((r) => r.levelOpen), false);
    assert.deepEqual([row(p, '710').level, row(p, '720').level, row(p, '450').level], ['undergraduate', 'graduate', 'graduate']);
    assert.equal(levelNote(p), 'Every row by the bachelor’s award term you set (Spring 2033) — dated in or before it → “UG student”, later → “Grad student”.');
    // An undergraduate row that cannot matter is not offered; the master's are.
    assert.deepEqual([row(p, '101').include, row(p, '720').include], [false, true]);
    assert.deepEqual(changedFields(row(p, '720')), [], 'nothing gave this row a level before');
    enter(p, undefined);
    assert.ok(p.rows.every((r) => r.levelOpen));
    assert.equal(row(p, '101').include, true);
  });

  it('a row the student has set stays', () => {
    const p = preview();
    Object.assign(row(p, '710'), { level: 'graduate', levelSource: 'student' });
    delete row(p, '710').levelOpen;
    enter(p, { season: 'spring', year: 2033 });
    assert.deepEqual([row(p, '710').level, row(p, '403').level], ['graduate', 'undergraduate']);
    assert.deepEqual(changedFields(row(p, '710')), ['level']);
  });

  it('a row typed by hand waits for its own semester', () => {
    const p = preview();
    enter(p, { season: 'spring', year: 2033 });
    p.rows.push({ include: true, courseId: 'CSCI 790', title: 'Sample Topic', credits: 3, grade: 'A', season: 'fall', year: undefined, level: 'graduate', levelSource: 'slot', manual: true } as Preview['rows'][number]);
    assert.equal(refillTakenAs(p, rules, 'phd'), true);
    const typed = row(p, '790');
    assert.deepEqual([typed.levelOpen, missingOf(typed)], [true, ['a year']]);
    assert.match(levelNote(p), /; 1 row left until you enter its semester\.$/);
    typed.year = 2032;
    refillTakenAs(p, rules, 'phd');
    assert.deepEqual([typed.levelOpen, typed.level], [undefined, 'undergraduate']);
  });

  it('a date read from the transcript, then corrected: the rows follow, and the DGS sees which the student moved', () => {
    const p = preview(transcript({ top: [AWARDED], terms: BOTH }));
    p.bachelorsAwarded = { season: 'spring', year: 2033 };
    p.bachelorsSource = 'transcript';
    assert.match(levelNote(p), /^Every row from the level the transcript itself states \(.*the date your bachelor’s degree was awarded\)\.$/);
    enter(p, { season: 'fall', year: 2032 });
    assert.equal(row(p, '710').level, 'graduate');
    assert.deepEqual([changedFields(row(p, '710')), changedFields(row(p, '720'))], [['level'], []]);
  });
});
