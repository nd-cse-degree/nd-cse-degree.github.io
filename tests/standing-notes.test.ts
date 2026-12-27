// The two semesters of Your standing (DGS 2026-12-27: the text of the two
// yellow boxes is too long; shorten it, and show the explanation on a click).
// These pin the split: a short line in view that says what to do, every rule
// behind "Relevant Policies" — and nothing the student needs in order to
// answer ONLY behind it. The drawing is driven by scripts/e2e/drive-a11y.mjs
// checkAssumedEntry. Every record and transcript here is invented.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { Student, Term } from '../src/engine/types.ts';
import { inferEntryTerm, parseTranscript, type TranscriptTerm } from '../src/transcript/parse.ts';
import { bachelorsNote, entryTermNote, type StandingNote } from '../src/ui/standing-notes.ts';
import { buildRules } from './helpers.ts';
import { ndCourse, phdStudent, transferCourse } from './helpers/student.ts';

const rules = buildRules();
const t = (season: Term['season'], year: number): Term => ({ season, year });
const FIRST = 'the first graduate-level term on your transcript';
const none = { bachelors: 'elsewhere', graduate: 'none' } as const;
const entry = (over: Partial<Student>): StandingNote => entryTermNote(phdStudent(over), rules);
const behind = (n: StandingNote): string => n.more.join('\n');

/** The reader's own second reading, as a record keeps it. */
const readingOf = (read: ReturnType<typeof inferEntryTerm>): Partial<Student> => {
  assert.ok(read?.alternative, 'the transcript allows a second reading');
  return { entryTerm: read.term, entryTermInferred: { how: read.how, alternative: read.alternative } };
};
const twoAdmissions = readingOf(parseTranscript(['University of Notre Dame', 'Admit Term: Fall 2022', 'Admit Term: Fall 2024']).entryTerm);
const degreeBetween = readingOf(
  inferEntryTerm({
    courses: [t('fall', 2022), t('fall', 2024)].map((term) => ({ ...ndCourse('CSE 60641'), term, level: 'graduate' }) as never),
    admitTerms: [],
    newStudentTerms: new Set(),
    degreesAwarded: [{ name: 'Master of Science', level: 'masters', date: '2024-05-12' }],
  }),
);
const major = (term: Term, name: string): TranscriptTerm => ({ term, level: 'graduate', college: 'College of Engineering', major: name });
const otherProgram = readingOf(
  inferEntryTerm({
    courses: [t('fall', 2020), t('fall', 2022)].map((term) => ({ ...ndCourse('CSE 60641'), term, level: 'graduate' }) as never),
    admitTerms: [],
    newStudentTerms: new Set(),
    degreesAwarded: [],
    terms: [major(t('fall', 2020), 'Electrical Engineering'), major(t('fall', 2022), 'Computer Science & Engineering')],
  }),
);

describe('when the student entered the program', () => {
  it('a new record: the semester is assumed, one line, and it can be confirmed', () => {
    const n = entry({ entryTermInferred: { how: 'assumed' } });
    assert.equal(n.line, 'Fall 2026 is assumed — set the semester you entered the program.');
    assert.deepEqual([n.confirm, n.waiting], [true, true]);
    assert.match(behind(n), /^The residency count \(§4\.3\) and every deadline .* are counted from this term/);
  });

  it('read from the transcript: "Check it.", and how it was read is behind the click', () => {
    const n = entry({ background: none, entryTermInferred: { how: FIRST } });
    assert.equal(n.line, 'Fall 2026 was read from your transcript. Check it.');
    assert.deepEqual([n.confirm, n.waiting], [true, true]);
    assert.equal(n.more[0], `How it was read: ${FIRST}.`);
    assert.match(behind(n), /The residency count \(§4\.3\) and every deadline/);
    assert.match(behind(n), /non-degree \(unclassified or departmental non-degree\) student .* up to 12 non-degree credits may count \(Academic Code §2\.3\)/);
  });

  it('settled: no line and nothing waits; the rule stays behind the click', () => {
    const n = entry({ background: none });
    assert.deepEqual([n.line, n.confirm, n.waiting], ['', false, false]);
    assert.equal(n.more.length, 1);
    assert.match(n.more[0]!, /^The residency count/);
  });

  it('the MSCSE: its own rule, with the sheet’s number of years', () => {
    const n = entryTermNote(phdStudent({ program: 'mscse', entryTermInferred: { how: FIRST } }), rules);
    assert.equal(n.line, 'Fall 2026 was read from your transcript. Check it.');
    assert.equal(n.confirm, true);
    assert.match(behind(n), /The residency count and the five-year limit on completing the degree \(§3\.3\) are counted from this term\./);
    assert.match(entryTermNote(phdStudent({ program: 'mscse' }), buildRules({ parameters: { ms_time_limit_years: '4' } })).more[0]!, /four-year limit/);
  });

  it('a transcript that allows another semester says so in view, for each of the reader’s three explanations', () => {
    const cases: [string, Partial<Student>, string][] = [
      ['a later admission', twoAdmissions, 'Fall 2022 was read from your transcript. Check it: if you finished a master’s degree before your later admission, it is Fall 2024.'],
      ['a degree between', degreeBetween, 'Fall 2022 was read from your transcript. Check it: if the degree awarded 2024-05-12 was from an earlier program, it is Fall 2024.'],
      ['another program first', otherProgram, 'Fall 2022 was read from your transcript. Check it: if you moved into CSE from Electrical Engineering without finishing there, it is Fall 2020.'],
    ];
    for (const [what, reading, line] of cases) {
      const n = entry({ ...reading, background: none });
      assert.equal(n.line, line, what);
      const why = reading.entryTermInferred!.alternative!.why;
      assert.ok(behind(n).includes(why.slice(1)), `${what}: the reader’s full explanation is behind the click`);
    }
    // An explanation in words this page does not know still names the semester.
    const other = entry({ ...twoAdmissions, background: none, entryTermInferred: { how: FIRST, alternative: { term: t('fall', 2024), why: 'words of a later version' } } });
    assert.equal(other.line, 'Fall 2022 was read from your transcript. Check it: Fall 2024 is also possible.');
  });

  it('a degree finished in the other department settles it: nothing to choose', () => {
    const n = entry({ ...otherProgram, background: { bachelors: 'elsewhere', graduate: 'nd-other', finished: true } });
    assert.equal(n.line, 'Fall 2022 was read from your transcript. Check it.');
  });

  it('whose semester it is, is said in view: the MSCSE finished first, not finished, another department', () => {
    const held = { bachelors: 'nd-cse', graduate: 'nd-mscse' } as const;
    const suggested = entry({ ...degreeBetween, background: held });
    assert.equal(suggested.line, 'Fall 2022 is your MSCSE’s first semester. Set the semester you entered the Ph.D.: your transcript suggests Fall 2024.');
    const unknown = entry({ entryTerm: t('fall', 2022), entryTermInferred: { how: FIRST }, background: held });
    assert.equal(unknown.line, 'Fall 2022 is your MSCSE’s first semester. Set the semester you entered the Ph.D. (your transcript does not show it).');
    const moved = entry({ ...otherProgram, background: { bachelors: 'elsewhere', graduate: 'nd-other', finished: false } });
    assert.equal(moved.line, 'Fall 2022 is your first CSE semester. Set the semester you entered your earlier Notre Dame program: Fall 2020 on your transcript.');
    assert.match(behind(moved), /DGS Handbook §3\.15/);
    // Each may have started as a non-degree student, whose admission is the later one.
    for (const n of [suggested, unknown, moved]) assert.match(n.more.at(-1)!, /^If you were a non-degree/);
    // The semester shown is not the one asked for, so none of these can be confirmed as it is.
    for (const n of [suggested, unknown, moved]) assert.deepEqual([n.confirm, n.waiting], [false, true]);
    const transfer = { bachelors: 'elsewhere', graduate: 'nd-mscse-transfer' } as const;
    assert.equal(entry({ background: transfer, entryTermInferred: { how: FIRST } }).line, 'Fall 2026 was read from your transcript. Check that you started the MSCSE then.');
    assert.equal(entry({ background: transfer, entryTermInferred: { how: 'assumed' } }).line, 'Fall 2026 is assumed — set the semester you started the MSCSE.');
    assert.equal(entry({ background: transfer }).line, 'This is the semester you started the MSCSE.', 'and once it is settled, since the field’s label names the Ph.D.');
  });

  it('a Ph.D. reading that may be the MSCSE’s start waits for the earlier degrees; a stated admission does not', () => {
    assert.equal(entry({ entryTermInferred: { how: FIRST } }).confirm, false);
    assert.equal(entry({ entryTermInferred: { how: 'the admit-term line on your transcript' } }).confirm, true);
  });
});

describe('when the bachelor’s degree was awarded', () => {
  const how = 'the Bachelor of Science awarded 2021-05-16 on your Notre Dame transcript';
  const note = (over: Partial<Student>): StandingNote => bachelorsNote(phdStudent(over));

  it('not entered: one line; why it is needed is behind the click', () => {
    const n = note({ background: none });
    assert.equal(n.line, 'Enter the semester your bachelor’s degree was awarded.');
    assert.deepEqual([n.confirm, n.waiting], [false, true]);
    assert.match(behind(n), /^§5\.2 counts a course as transfer credit only if it was taken after the bachelor’s degree\.$/);
    assert.match(behind(note({ background: none, courses: [transferCourse('CS 501')] })), /cannot transfer \(§5\.2\); until it is set, every graduate-level course from before Notre Dame is taken as graduate coursework\.$/);
  });

  it('read from the transcript, then settled', () => {
    const read = note({ bachelorsAwarded: t('spring', 2021), bachelorsAwardedInferred: { how } });
    assert.equal(read.line, 'Spring 2021 was read from your transcript. Check it.');
    assert.deepEqual([read.confirm, read.waiting], [true, true]);
    assert.deepEqual(read.more, [`How it was read: ${how}.`, 'Courses taken in or before this term, even graduate-level ones, are not counted as transfer credit (§5.2: graduate student status).']);
    const settled = note({ bachelorsAwarded: t('spring', 2021) });
    assert.deepEqual([settled.line, settled.confirm, settled.waiting, settled.more], ['', false, false, read.more.slice(1)]);
  });

  it('only known to be before the master’s, or the Ph.D.: nothing waits, and the line says when to set it', () => {
    for (const [transcript, degree] of [['your master’s transcript', 'master’s'], ['your Ph.D. transcript', 'Ph.D.']] as const) {
      const n = note({ bachelorsAwarded: t('spring', 2021), bachelorsAwardedInferred: { how: `the first semester on ${transcript} from Lakeside University`, before: t('fall', 2021) } });
      assert.equal(n.line, `Set the exact semester only if you also have coursework from before your ${degree}.`);
      assert.deepEqual([n.confirm, n.waiting], [false, false]);
      assert.equal(behind(n), `Your ${degree} transcript starts in Fall 2021, so your bachelor’s degree counts as awarded before then — which is all §5.2 needs for the courses on it.`);
      // “Set the exact semester” pressed: the box starts at an estimate, and says so.
      const exact = note({ bachelorsAwarded: t('spring', 2021), bachelorsAwardedInferred: { how: `the first semester on ${transcript} from Lakeside University` } });
      assert.equal(exact.line, `Spring 2021 is assumed from the start of your ${degree} transcript. Check it.`);
      assert.deepEqual([exact.confirm, exact.waiting], [true, true]);
    }
  });
});

describe('the lines stay short', () => {
  it('a line without a second semester to weigh is one short sentence or two', () => {
    const lines = [
      entry({ entryTermInferred: { how: 'assumed' } }),
      entry({ background: none, entryTermInferred: { how: FIRST } }),
      bachelorsNote(phdStudent()),
      bachelorsNote(phdStudent({ bachelorsAwarded: t('spring', 2021), bachelorsAwardedInferred: { how: 'x' } })),
    ].map((n) => n.line);
    for (const line of lines) {
      assert.ok(line.length <= 70, `${line.length}: ${line}`);
      assert.ok(!line.includes('§'), `no citation in view: ${line}`);
    }
  });
});
