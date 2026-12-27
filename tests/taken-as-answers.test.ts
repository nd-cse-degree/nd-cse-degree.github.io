// "Taken as" on an earlier transcript follows the student's own answers before the transcript's dates and
// words (DGS 2026-12-27): an undergraduate transcript of a student with no graduate study there came in with
// its later years as graduate courses. Invented transcripts only.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { parseExternalTranscript } from '../src/transcript/external.ts';
import type { Background } from '../src/ui/background.ts';
import { maybeUndergraduateNote, previewRowOf, takenAsByAnswerNote } from '../src/ui/external-upload.ts';
import { fillTakenAs, noCombinedRecord } from '../src/ui/taken-as.ts';

type Slot = 'bachelors' | 'masters' | 'phd';
type Answers = Partial<Background> | undefined;

const DIFFERENT: Answers = { bachelors: 'elsewhere', graduate: 'elsewhere', samePlace: false, elsewhereDegree: 'masters', finished: true };
const NO_GRADUATE: Answers = { bachelors: 'elsewhere', graduate: 'none' };
const FOUR_PLUS_ONE: Answers = { bachelors: 'elsewhere', graduate: 'elsewhere', samePlace: true, oneTranscript: true, finished: true };
const FOUR_PLUS_ONE_TWO_TRANSCRIPTS: Answers = { ...FOUR_PLUS_ONE, oneTranscript: false };

/** An invented transcript: the lines above the courses, two courses a semester, the lines below them. */
function transcript(o: { top?: string[]; terms: string[]; bottom?: string[] }): string[] {
  let n = 100;
  const course = (word: string): string => `CSCI ${(n += 1)} Sample ${word} Topic 3.00 A`;
  return ['Sample Lakeside University', 'Office of the Registrar', 'OFFICIAL TRANSCRIPT', ...(o.top ?? []), 'Course Title Credits Grade', ...o.terms.flatMap((t) => [t, course('First'), course('Second')]), ...(o.bottom ?? []), 'END OF TRANSCRIPT'];
}
const YEARS = (first: number, count: number): string[] => Array.from({ length: count }, (_, i) => [`Fall ${first + i}`, `Spring ${first + i + 1}`]).flat();

/** The preview's rows and what was settled, as an import into `slot` opens with them. */
function opened(lines: string[], slot: Slot, answers: Answers, awardSetByHand?: { season: 'fall' | 'spring'; year: number }) {
  const parsed = parseExternalTranscript(lines);
  const rows = parsed.courses.map((c) => previewRowOf(c, slot));
  assert.ok(rows.length >= 8, `the invented transcript must be read: ${rows.length} rows`);
  const settled = fillTakenAs(rows, slot, parsed, answers, awardSetByHand);
  const graduate = [...new Set(rows.filter((r) => r.level === 'graduate').map((r) => `${r.season} ${r.year}`))];
  return { parsed, rows, settled, graduate };
}

const SCHOLARSHIP = transcript({
  top: ['Program: Bachelor of Science in Computer Science', 'Merit Scholarship awarded 05/15/2031'],
  terms: YEARS(2029, 4),
});

describe('the answers say when no transcript can cover both a bachelor’s and a graduate degree', () => {
  const cases: [string, Answers, boolean][] = [
    ['two universities', DIFFERENT, true],
    ['no graduate study before this program', NO_GRADUATE, true],
    ['a graduate degree in another Notre Dame department', { bachelors: 'elsewhere', graduate: 'nd-other' }, true],
    ['the Notre Dame MSCSE and nothing elsewhere', { bachelors: 'elsewhere', graduate: 'nd-mscse', alsoElsewhere: false }, true],
    ['a Notre Dame bachelor’s, a master’s elsewhere', { bachelors: 'nd-cse', graduate: 'elsewhere' }, true],
    ['a Notre Dame bachelor’s and MSCSE, and a degree elsewhere', { bachelors: 'nd-cse', graduate: 'nd-4plus1', alsoElsewhere: true }, true],
    ['4+1 on one transcript', FOUR_PLUS_ONE, false],
    ['4+1 on two transcripts', FOUR_PLUS_ONE_TWO_TRANSCRIPTS, false],
    ['the MSCSE, and a degree elsewhere at a university not asked about', { bachelors: 'elsewhere', graduate: 'nd-mscse', alsoElsewhere: true }, false],
    ['the MSCSE, and whether there was one elsewhere not answered yet', { bachelors: 'elsewhere', graduate: 'nd-mscse' }, false],
    ['the same university or not: not answered yet', { bachelors: 'elsewhere', graduate: 'elsewhere' }, false],
    ['only the bachelor’s answered', { bachelors: 'elsewhere' }, false],
    ['nothing answered', undefined, false],
    ['an answer this version does not know', { bachelors: 'elsewhere', graduate: 'something-else' } as unknown as Answers, false],
  ];
  for (const [what, answers, expected] of cases) it(`${what}: ${expected}`, () => assert.equal(noCombinedRecord(answers), expected));
});

describe('the Undergraduate row of a student with no graduate study at that university', () => {
  // Each made the later years graduate courses. The reading itself is shown to still do so, so that this
  // stays a test of the answers when the reader improves.
  const misread: [string, string[]][] = [
    ['a scholarship’s date beside the degree’s name', SCHOLARSHIP],
    ['an associate degree’s date', transcript({ top: ['Degree Awarded: Associate of Science 05/15/2031', 'Program: Bachelor of Science in Computer Science'], terms: YEARS(2029, 4) })],
    ['semesters numbered as levels', transcript({ top: ['Program: Bachelor of Science in Computer Science'], terms: YEARS(2029, 4).map((t, i) => `${t} Level ${i + 1}`) })],
    ['the word “Graduate” on a line of its own', transcript({ top: ['Program: Bachelor of Science in Computer Science'], terms: YEARS(2029, 4).flatMap((t, i) => (i === 5 ? ['Graduate', t] : [t])) })],
  ];
  for (const [what, lines] of misread) {
    it(`${what}: every course is “UG student”`, () => {
      for (const answers of [DIFFERENT, NO_GRADUATE]) {
        const o = opened(lines, 'bachelors', answers);
        assert.deepEqual(o.graduate, []);
        assert.ok(o.rows.every((r) => r.level === 'undergraduate' && r.registeredLevel !== 'graduate')); // the check against the printed totals reads the second
        assert.equal(o.settled.mixed, false);
      }
    });
  }

  it('says so only when the reading was otherwise', () => {
    const read = opened(SCHOLARSHIP, 'bachelors', undefined);
    assert.ok(read.graduate.length > 0, 'the invented transcript must be one the reader takes for graduate work');
    assert.equal(opened(SCHOLARSHIP, 'bachelors', DIFFERENT).settled.byAnswer, 'some');
    const plain = opened(transcript({ top: ['Program: Bachelor of Science in Computer Science'], terms: YEARS(2029, 4), bottom: ['Degree Awarded: Bachelor of Science 05/20/2033'] }), 'bachelors', DIFFERENT);
    assert.deepEqual([plain.graduate, plain.settled.byAnswer], [[], undefined]);
  });

  it('a whole transcript of graduate courses there may be in the wrong row', () => {
    const lines = transcript({ top: ['Program: Master of Science in Computer Science', 'Level: Graduate'], terms: YEARS(2033, 2) });
    const o = opened(lines, 'bachelors', DIFFERENT);
    assert.deepEqual([o.graduate, o.settled.byAnswer], [[], 'all']);
    // With no graduate degree there is no other row to send it to.
    assert.equal(opened(lines, 'bachelors', NO_GRADUATE).settled.byAnswer, 'some');
    assert.match(takenAsByAnswerNote('all')!, /If this is your graduate transcript, press Cancel/);
    assert.doesNotMatch(takenAsByAnswerNote('some')!, /Cancel/);
    assert.equal(takenAsByAnswerNote(undefined), undefined);
  });

  it('a date that courses follow is not the bachelor’s award', () => {
    const o = opened(SCHOLARSHIP, 'bachelors', DIFFERENT);
    assert.equal(o.parsed.bachelorsConferredOn, '2031-05-15');
    assert.deepEqual([o.settled.bachelorsConferredOn, o.settled.awardNotUsed], [undefined, '2031-05-15']);
  });

  it('a date in the last semester or after it is', () => {
    for (const [printed, date] of [['05/20/2033', '2033-05-20'], ['08/12/2033', '2033-08-12']] as const) {
      const o = opened(transcript({ terms: YEARS(2029, 4), bottom: [`Degree Awarded: Bachelor of Science ${printed}`] }), 'bachelors', DIFFERENT);
      assert.deepEqual([o.settled.bachelorsConferredOn, o.settled.awardNotUsed], [date, undefined]);
    }
  });
});

describe('a 4+1, or questions not answered yet: the transcript is read as before', () => {
  for (const [what, answers] of [['4+1 on two transcripts', FOUR_PLUS_ONE_TWO_TRANSCRIPTS], ['not answered', undefined]] as const) {
    it(`${what}: the date decides, and is kept`, () => {
      const o = opened(SCHOLARSHIP, 'bachelors', answers);
      assert.deepEqual(o.graduate, ['fall 2031', 'spring 2032', 'fall 2032', 'spring 2033']);
      assert.deepEqual(o.settled, { mixed: true, bachelorsConferredOn: '2031-05-15' });
    });
  }

  it('4+1 on one transcript: the two-year rule still splits it', () => {
    const o = opened(transcript({ top: ['Program: Bachelor of Science and Master of Science in Computer Science'], terms: YEARS(2029, 5) }), 'masters', FOUR_PLUS_ONE);
    assert.deepEqual(o.graduate, ['fall 2032', 'spring 2033', 'fall 2033', 'spring 2034']);
    assert.ok(o.settled.termPrefill !== undefined && o.settled.mixed && o.settled.maybeUndergraduate === undefined);
  });
});

it('Notre Dame’s own transcript keeps the levels it states, whatever the answers about other universities', () => {
  const row = (level: 'undergraduate' | 'graduate', year: number) => previewRowOf({ courseId: 'CSE 60000', title: 'Sample Topic', credits: 3, grade: 'A', season: 'fall', year, level } as Parameters<typeof previewRowOf>[0], 'bachelors');
  const rows = [row('undergraduate', 2030), row('graduate', 2031)];
  const settled = fillTakenAs(rows, 'bachelors', { university: 'University of Notre Dame', bachelorsConferredOn: '2031-05-18' }, NO_GRADUATE);
  assert.deepEqual([rows.map((r) => r.level), settled], [['undergraduate', 'graduate'], { mixed: true, bachelorsConferredOn: '2031-05-18' }]);
});

describe('the Master’s row of a student whose degrees are from two universities', () => {
  const threeYears = transcript({ top: ['Program: Master of Science in Computer Science', 'Admitted with: Bachelor of Science in Computer Science'], terms: YEARS(2033, 3) });

  it('a three-year master’s that names the bachelor’s is not split by its years', () => {
    assert.ok(opened(threeYears, 'masters', FOUR_PLUS_ONE).rows.some((r) => r.level === 'undergraduate'), 'the two-year rule must be what this is about');
    const o = opened(threeYears, 'masters', DIFFERENT);
    assert.ok(o.rows.every((r) => r.level === 'graduate'));
    assert.deepEqual([o.settled.mixed, o.settled.termPrefill], [false, undefined]);
  });

  it('what may be the undergraduate transcript is said to be in the wrong row', () => {
    const undergraduate = transcript({ top: ['Program: Bachelor of Science in Computer Science'], terms: YEARS(2029, 4) });
    assert.equal(opened(undergraduate, 'masters', DIFFERENT).settled.maybeUndergraduate, true);
    assert.equal(opened(SCHOLARSHIP, 'masters', DIFFERENT).settled.maybeUndergraduate, true);
    // Nothing to say of a two-year master's, or where the degree was conferred on the transcript.
    assert.equal(opened(transcript({ top: ['Program: Master of Science in Computer Science'], terms: YEARS(2033, 2) }), 'masters', DIFFERENT).settled.maybeUndergraduate, undefined);
    assert.equal(opened([...threeYears, 'Degree Awarded: Master of Science 05/20/2036'], 'masters', DIFFERENT).settled.maybeUndergraduate, undefined);
    // A Notre Dame bachelor's is on the Notre Dame transcript: no other one exists.
    assert.equal(opened(undergraduate, 'masters', { ...DIFFERENT, bachelors: 'nd-cse' }).settled.maybeUndergraduate, undefined);
  });

  it('an award term the student set by hand still decides (red-team RT-289)', () => {
    // Inside the transcript's years: the courses up to it are undergraduate ones, and nothing is guessed.
    const undergraduate = transcript({ top: ['Program: Bachelor of Science in Computer Science'], terms: YEARS(2029, 4) });
    const inside = opened(undergraduate, 'masters', DIFFERENT, { season: 'spring', year: 2031 });
    assert.deepEqual(inside.settled, { mixed: true, maybeUndergraduate: true, awardDecides: true });
    assert.ok(inside.rows.every((r) => r.level === 'graduate' && r.levelSource === 'slot'), 'what emptying the box goes back to');
    // Before the first course: a master's that took three years.
    const before = opened(threeYears, 'masters', DIFFERENT, { season: 'spring', year: 2033 });
    assert.deepEqual([before.graduate.length, before.settled], [6, { mixed: false }]);
    // A 4+1 has the rule's guess, for the term to re-fill, as before.
    const combined = opened(undergraduate, 'masters', FOUR_PLUS_ONE, { season: 'spring', year: 2031 });
    assert.deepEqual([combined.settled.awardDecides, combined.settled.termPrefill !== undefined], [undefined, true]);
    // The Undergraduate row holds undergraduate courses, whatever the term.
    assert.deepEqual(opened(undergraduate, 'bachelors', DIFFERENT, { season: 'spring', year: 2031 }).graduate, []);
  });

  it('the words for a transcript in the wrong row', () => {
    assert.match(maybeUndergraduateNote('phd'), /import it in its own row/);
    assert.match(maybeUndergraduateNote('mscse'), /counts toward nothing in the MSCSE \(§5\.2\)/);
  });
});
