// The list of missing transcripts that comes before the results (DGS
// 2026-12-27: students import only their Notre Dame transcript and do not know
// that the earlier ones belong on the page too; the way the DGS chose lists
// what is missing first, until every transcript is in or the student goes on
// without it — and then the results keep saying what is missing).
// The page itself is driven by the e2e (scripts/e2e/drive-a11y.mjs
// checkMissingTranscripts); these pin what is asked for, and when.
import assert from 'node:assert/strict';
import { afterEach, describe, it } from 'node:test';
import type { AuditReport, CourseEntry, Student } from '../src/engine/types.ts';
import {
  EARLIER_OPEN,
  askedTranscripts,
  continueLabel,
  continueNote,
  listComesFirst,
  listHeading,
  missingCount,
  missingForSummary,
  missingInBar,
  notImportedLine,
  requestsLackLine,
  resultsWaitNote,
  skippedLine,
  transcriptsState,
  waitingFor,
} from '../src/ui/missing-transcripts.ts';
import { pendingOn } from '../src/ui/next-step.ts';
import { nextSteps, STEP_KEYS } from '../src/ui/next-steps.ts';
import { continuedWithout, emptyStudent, forgetContinued, rememberContinued } from '../src/ui/state.ts';
import { ndCourse, phdStudent, transferCourse } from './helpers/student.ts';

/** A course an import brought into a row. */
const imported = (transcript: 'bachelors' | 'masters' | 'phd'): CourseEntry => ({ ...transferCourse('CS 501'), degreeLevel: transcript, imported: { transcript, on: '2026-12-27' } }) as CourseEntry;
const bothElsewhere: Student = { ...phdStudent(), background: { bachelors: 'elsewhere', graduate: 'elsewhere', elsewhereDegree: 'masters', samePlace: false, finished: true } };
const states = (s: Student): Record<string, string> => Object.fromEntries(transcriptsState(s).wanted.map((t) => [t.id, t.state]));

describe('which transcripts are wanted', () => {
  it('the case the DGS described: only the Notre Dame transcript is in', () => {
    const s: Student = { ...bothElsewhere, courses: [ndCourse('CSE 60641')] };
    const state = transcriptsState(s);
    assert.deepEqual(state.wanted.map((t) => [t.label, t.state]), [
      ['Current ND Unofficial Ph.D. Transcript', 'in'],
      ['Previous Undergraduate Transcript', 'missing'],
      ['Previous Master’s Transcript', 'missing'],
    ]);
    assert.equal(listHeading(state), 'Import all your transcripts to see your results');
    assert.equal(missingCount(state), '2 of 3 are still missing.');
    assert.equal(missingInBar(state), '2 transcripts missing');
    assert.equal(continueLabel(state), 'Continue without them for now');
    assert.equal(continueNote(state), 'Your results will leave out the courses on them.');
    assert.equal(notImportedLine(state), 'Not imported yet: Previous Undergraduate Transcript and Previous Master’s Transcript. Their courses are not in these results.');
    assert.ok(listComesFirst(state, undefined, false));
  });

  it('every one in, or skipped: the results, with nothing to say but what was skipped', () => {
    const all: Student = { ...bothElsewhere, courses: [ndCourse('CSE 60641'), imported('bachelors'), imported('masters')] };
    assert.deepEqual(waitingFor(transcriptsState(all)), []);
    assert.equal(notImportedLine(transcriptsState(all)), undefined);
    assert.equal(skippedLine(transcriptsState(all)), undefined);
    assert.equal(missingForSummary(transcriptsState(all)), undefined);
    const skipped: Student = { ...bothElsewhere, courses: [ndCourse('CSE 60641'), imported('masters')], skippedSteps: ['import:bachelors'] };
    const state = transcriptsState(skipped);
    assert.equal(listComesFirst(state, undefined, false), false, 'a skipped row holds nothing up');
    assert.equal(notImportedLine(state), undefined);
    assert.equal(skippedLine(state), 'Skipped: Previous Undergraduate Transcript.');
    assert.equal(missingForSummary(state), 'Not imported: Previous Undergraduate Transcript (I skipped it). Its courses are not in these results.');
  });

  it('courses typed in by hand stand for their transcript', () => {
    const s: Student = { ...bothElsewhere, courses: [{ ...ndCourse('CSE 60641') }, { ...transferCourse('CS 501'), degreeLevel: 'bachelors' }, transferCourse('CS 501')] };
    assert.ok(s.courses.every((c) => c.imported === undefined));
    assert.deepEqual(states(s), { 'import.nd': 'in', 'import:bachelors': 'in', 'import:masters': 'in' });
  });

  it('a course the Notre Dame transcript lists as transferred is that transcript’s, not the university’s own', () => {
    const s: Student = { ...bothElsewhere, courses: [ndCourse('CSE 60641'), { ...transferCourse('CS 501'), fromNdTranscript: true }] };
    assert.deepEqual(states(s), { 'import.nd': 'in', 'import:bachelors': 'missing', 'import:masters': 'missing' });
  });

  it('one of each graduate degree: both are asked for; one graduate degree: its own row alone', () => {
    const one: Student = { ...bothElsewhere, courses: [ndCourse('CSE 60641'), imported('masters')] };
    assert.deepEqual(waitingFor(transcriptsState(one)), ['import:bachelors']);
    const both: Student = { ...one, background: { ...one.background!, elsewhereDegree: 'both' } };
    assert.deepEqual(waitingFor(transcriptsState(both)), ['import:bachelors', 'import:phd']);
    assert.deepEqual(waitingFor(transcriptsState({ ...both, skippedSteps: ['import:phd'] })), ['import:bachelors'], 'both on one transcript: the other row is skipped');
  });

  it('one transcript for a bachelor’s and a master’s: one row, named for both', () => {
    const s: Student = { ...bothElsewhere, background: { bachelors: 'elsewhere', graduate: 'elsewhere', elsewhereDegree: 'masters', samePlace: true, combinedProgram: true, oneTranscript: true, finished: true }, courses: [ndCourse('CSE 60641')] };
    assert.deepEqual(transcriptsState(s).missing.map((t) => t.label), ['Previous Bachelor’s and Master’s Transcript (4+1 or 5+1)']);
    assert.equal(missingCount(transcriptsState(s)), '1 of 2 is still missing.');
    assert.equal(missingCount(transcriptsState({ ...s, courses: [] })), 'Both are still missing.');
    assert.equal(notImportedLine(transcriptsState(s)), 'Not imported yet: Previous Bachelor’s and Master’s Transcript (4+1 or 5+1). Its courses are not in these results.');
    assert.equal(continueLabel(transcriptsState(s)), 'Continue without it for now');
  });

  it('the MSCSE asks for no undergraduate transcript (DGS 2026-10-27)', () => {
    const s: Student = { ...bothElsewhere, program: 'mscse', courses: [ndCourse('CSE 60641')] };
    const state = transcriptsState(s);
    assert.deepEqual(state.missing.map((t) => t.id), ['import:masters']);
    assert.equal(state.missing[0]!.why, 'its courses can transfer (§5.2).');
  });

  it('a Notre Dame bachelor’s and no graduate degree: the one transcript, which has no Skip', () => {
    const s: Student = { ...phdStudent(), background: { bachelors: 'nd-other', graduate: 'none' }, courses: [], skippedSteps: ['import.nd'] };
    const state = transcriptsState(s);
    assert.deepEqual(state.wanted.map((t) => [t.id, t.state]), [['import.nd', 'missing']], 'a Skip saved before the answer changed counts for nothing');
    assert.equal(listHeading(state), 'Import your transcript to see your results');
    assert.equal(missingCount(state), undefined, 'the heading has said it');
    assert.equal(missingInBar(state), '1 transcript missing');
  });

  it('the earlier degrees not answered (a file saved before they were asked): the question stands for their rows', () => {
    const s: Student = { ...phdStudent(), background: undefined, courses: [ndCourse('CSE 60641')] };
    const state = transcriptsState(s);
    assert.deepEqual(state.wanted.map((t) => t.id), ['import.nd']);
    assert.deepEqual(waitingFor(state), [EARLIER_OPEN]);
    assert.equal(listHeading(state), 'Import all your transcripts to see your results');
    assert.equal(continueLabel(state), 'Continue without answering for now');
    assert.match(notImportedLine(state)!, /^Your earlier degrees are not answered yet/);
    // The card still offers every row, which the next step reads.
    assert.deepEqual(askedTranscripts(s), ['import:bachelors', 'import:masters', 'import:phd']);
  });
});

describe('“Continue without them for now”', () => {
  const ndOnly: Student = { ...bothElsewhere, courses: [ndCourse('CSE 60641')] };
  const pressedOn = (s: Student, newRecord = false): { ids: string[]; newRecord: boolean } => ({ ids: waitingFor(transcriptsState(s)), newRecord });

  it('shows the results for what was missing then', () => {
    assert.equal(listComesFirst(transcriptsState(ndOnly), pressedOn(ndOnly), false), false);
    const oneMore: Student = { ...ndOnly, courses: [...ndOnly.courses, imported('masters')] };
    assert.equal(listComesFirst(transcriptsState(oneMore), pressedOn(ndOnly), false), false, 'one of them imported since: still on the results');
  });
  it('a transcript asked for since brings the list back', () => {
    const answered: Student = { ...ndOnly, background: { ...ndOnly.background!, elsewhereDegree: 'both' } };
    assert.ok(listComesFirst(transcriptsState(answered), pressedOn(ndOnly), false));
    const removed: Student = { ...ndOnly, courses: [] };
    assert.ok(listComesFirst(transcriptsState(removed), pressedOn(ndOnly), false), 'the Notre Dame transcript removed');
  });
  it('pressed on an empty record, it lasts until something is entered: then the student learns of the others', () => {
    const empty: Student = { ...bothElsewhere, courses: [] };
    assert.equal(listComesFirst(transcriptsState(empty), pressedOn(empty, true), true), false);
    assert.ok(listComesFirst(transcriptsState(ndOnly), pressedOn(empty, true), false));
  });
  it('why Print and the summary wait names the button', () => {
    assert.equal(resultsWaitNote(transcriptsState(ndOnly)), 'Your results are not shown yet: 2 transcripts missing. Import them, or press “Continue without them for now” first.');
    assert.equal(resultsWaitNote(transcriptsState({ ...ndOnly, background: undefined })), 'Your results are not shown yet: your earlier degrees are not answered. Answer them, or press “Continue without answering for now” first.');
  });
});

describe('the missing transcripts lead the Next steps', () => {
  const report = { program: 'phd', requirements: [], courseLines: [], summary: { met: 0, conditional: 0, scored: 0 }, warnings: [], tracks: [], reviewFlags: [] } as unknown as AuditReport;
  const steps = (missingTranscripts?: number): ReturnType<typeof nextSteps> =>
    nextSteps({ report, student: { ...bothElsewhere, courses: [ndCourse('CSE 60641')] }, review: { unlisted: 0, caseByCase: 0 }, ...(missingTranscripts === undefined ? {} : { missingTranscripts }) });
  it('first, and only while there is one', () => {
    assert.equal(steps(2)[0]!.text, 'Import your 2 missing transcripts — their courses are not in these results.');
    assert.equal(steps(1)[0]!.text, 'Import your missing transcript — its courses are not in these results.');
    assert.equal(steps(2)[0]!.key, STEP_KEYS[0]);
    assert.deepEqual([steps(0), steps()].map((x) => x.some((s) => s.key === 'transcripts')), [false, false]);
    assert.deepEqual(steps(2).slice(1), steps(), 'and the rest as before');
  });
  it('the ring goes to the transcripts’ own Imports, not to that line', () => {
    const page = { querySelector: () => null } as unknown as ParentNode;
    assert.deepEqual([...pendingOn(page, steps(2))].filter((id) => /transcript|import/.test(id)), []);
  });
});

describe('Continue is kept for the visit, never on the record', () => {
  const real = Object.getOwnPropertyDescriptor(globalThis, 'sessionStorage');
  const useStorage = (value: unknown): void => void Object.defineProperty(globalThis, 'sessionStorage', { value, configurable: true });
  const stored = (): { kept: Map<string, string>; storage: object } => {
    const kept = new Map<string, string>();
    return { kept, storage: { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v), removeItem: (k: string) => void kept.delete(k) } };
  };
  afterEach(() => {
    forgetContinued();
    if (real) Object.defineProperty(globalThis, 'sessionStorage', real);
    else delete (globalThis as { sessionStorage?: unknown }).sessionStorage;
  });

  it('one tab, one day at Notre Dame', () => {
    const { kept, storage } = stored();
    useStorage(storage);
    assert.equal(continuedWithout('2026-12-27'), undefined);
    rememberContinued('2026-12-27', { ids: ['import:masters'], newRecord: false });
    assert.deepEqual(continuedWithout('2026-12-27'), { ids: ['import:masters'], newRecord: false });
    assert.equal(continuedWithout('2026-12-28'), undefined, 'the next day lists what is missing again');
    assert.deepEqual([...kept.keys()], ['cse-degree-audit/v1/without-transcripts']);
    forgetContinued();
    assert.equal(continuedWithout('2026-12-27'), undefined, 'Reset');
  });
  it('a browser that refuses storage keeps it until the page is left', () => {
    const refuse = (): never => {
      throw new Error('storage refused');
    };
    useStorage({ getItem: refuse, setItem: refuse, removeItem: refuse });
    rememberContinued('2026-12-27', { ids: ['import.nd'], newRecord: true });
    assert.deepEqual(continuedWithout('2026-12-27'), { ids: ['import.nd'], newRecord: true });
  });
  it('one that reads its storage but refuses to write there does too (a private window of an older Safari)', () => {
    useStorage({ getItem: () => null, setItem: () => { throw new Error('QuotaExceededError'); }, removeItem: () => {} });
    rememberContinued('2026-12-27', { ids: ['import:masters'], newRecord: false });
    assert.deepEqual(continuedWithout('2026-12-27'), { ids: ['import:masters'], newRecord: false });
    forgetContinued();
    assert.equal(continuedWithout('2026-12-27'), undefined);
  });
  it('what is stored is read with care', () => {
    const { kept, storage } = stored();
    useStorage(storage);
    for (const bad of ['', 'x', '[]', '{"day":"2026-12-27"}', '{"day":"2026-12-27","ids":"import.nd"}']) {
      kept.set('cse-degree-audit/v1/without-transcripts', bad);
      assert.equal(continuedWithout('2026-12-27'), undefined, bad);
    }
    kept.set('cse-degree-audit/v1/without-transcripts', '{"day":"2026-12-27","ids":["import.nd",3]}');
    assert.deepEqual(continuedWithout('2026-12-27'), { ids: ['import.nd'], newRecord: false });
  });
  it('the record itself says nothing of it', () => {
    assert.ok(!('withoutTranscripts' in emptyStudent(2026)));
  });
});

// On the two request cards too (DGS 2026-12-27): without every transcript the
// page does not know all the coursework, so a request may lack courses, or its
// button stay inactive.
describe('each request card says what a missing transcript means for its requests', () => {
  const lacks = (s: Student): string | undefined => requestsLackLine(transcriptsState(s), 'gradadmin');
  const reviewLacks = (s: Student, answersDecide = false): string | undefined => requestsLackLine(transcriptsState(s), 'review', answersDecide);
  it('names what is missing, one or two', () => {
    const two: Student = { ...bothElsewhere, courses: [ndCourse('CSE 60641')] };
    assert.equal(lacks(two), 'Not imported yet: Previous Undergraduate Transcript and Previous Master’s Transcript. Until they are in, this page does not see all your coursework, so a request may be incomplete or its button inactive.');
    const one: Student = { ...two, courses: [...two.courses, imported('masters')] };
    assert.equal(lacks(one), 'Not imported yet: Previous Undergraduate Transcript. Until it is in, this page does not see all your coursework, so a request may be incomplete or its button inactive.');
  });
  it('the earlier degrees not answered, alone or with a transcript', () => {
    const open: Student = { ...phdStudent(), background: undefined, courses: [ndCourse('CSE 60641')] };
    assert.equal(lacks(open), 'Your earlier degrees are not answered yet. Until then, this page does not see all your coursework, so a request may be incomplete or its button inactive.');
    assert.match(lacks({ ...open, courses: [] })!, /^Not imported yet: Current ND Unofficial Ph\.D\. Transcript\. Your earlier degrees are not answered yet\. Until then, /);
  });
  it('the review request’s card says the same of its one request', () => {
    const two: Student = { ...bothElsewhere, courses: [ndCourse('CSE 60641')] };
    assert.equal(reviewLacks(two), lacks(two)!.replace('so a request', 'so this request'));
    assert.match(reviewLacks(two)!, / so this request may be incomplete or its button inactive\.$/);
  });
  it('…and, with courses on it that the earlier degrees decide about, that it may list too much', () => {
    const open: Student = { ...phdStudent(), background: undefined, courses: [ndCourse('CSE 60641')] };
    assert.equal(reviewLacks(open, true), 'Your earlier degrees are not answered yet. Until then, this page does not see all your coursework, so this request may be incomplete or list courses that need no review.');
  });
  it('nothing once every one is in, or the rest skipped', () => {
    const all: Student = { ...bothElsewhere, courses: [ndCourse('CSE 60641'), imported('bachelors'), imported('masters')] };
    assert.deepEqual([lacks(all), reviewLacks(all)], [undefined, undefined]);
  });
});
