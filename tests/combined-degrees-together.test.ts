// A combined program at another university (a 4+1 or 5+1) that gave the
// bachelor's and the master's together (DGS 2026-12-27): every graduate course
// is dated in or before the bachelor's award, so the date cannot tell which
// were taken with "graduate student status" (§5.2), and the DGS decides each.
// Until then all of them were refused. The two scenarios
// phd-combined-degrees-together-wait-for-the-dgs and …-masters-later show the
// whole result; here are the edges.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { combinedDegreesTogether, combinedProgramElsewhere } from '../src/engine/allocate.ts';
import { audit } from '../src/engine/audit.ts';
import { coursesNeedingDgsReview } from '../src/engine/review.ts';
import type { CourseEntry, Student, Term } from '../src/engine/types.ts';
import { isFourPlusOne } from '../src/ui/background.ts';
import { buildRules } from './helpers.ts';
import { phdStudent, transferCourse } from './helpers/student.ts';

const TODAY = '2026-12-27';
const fall = (year: number): Term => ({ season: 'fall', year });
const spring = (year: number): Term => ({ season: 'spring', year });
const summer = (year: number): Term => ({ season: 'summer', year });
const row = (course_id: string, course_title: string, PhD: string, MSCSE = PhD) => ({ university: 'PURDUE UNIVERSITY', course_id, course_title, transferable_PhD: PhD, transferable_MSCSE: MSCSE, is_cse: 'yes', credit_system: 'semester' });
const rules = buildRules({ external: [row('CS 57100', 'Distributed Systems', 'yes'), row('CS 57200', 'Program Analysis', 'dgs_approval', 'adgs_approval')] });
const COMBINED = { bachelors: 'elsewhere', graduate: 'elsewhere', samePlace: true, combinedProgram: true, finished: true } as const;
const graduate = (id: string, title: string, term: Term, extra: Partial<CourseEntry> = {}): CourseEntry => transferCourse(id, title, { term, degreeLevel: 'masters', ...extra });
const DISTRIBUTED = graduate('CS 57100', 'Distributed Systems', fall(2025));
const ANALYSIS = graduate('CS 57200', 'Program Analysis', spring(2026));
const student = (extra: Partial<Student> = {}, courses: CourseEntry[] = [DISTRIBUTED, ANALYSIS]): Student =>
  phdStudent({ entryTerm: fall(2026), priorMs: 'completed', bachelorsAwarded: spring(2026), background: COMBINED, courses, ...extra });
const line = (s: Student, id = 'CS 57100') => audit(s, rules, TODAY).courseLines.find((l) => l.courseId === id)!;
const REFUSED = /^not counted — taken (before|in the term) your bachelor’s degree was awarded/;
const HELD = /taken in your combined program before your bachelor’s degree was awarded \(Spring 2026\), so the A?DGS decides whether you took it as a graduate student \(§5\.2\)/;

describe('both degrees of a combined program together: the DGS decides each graduate course', () => {
  it('waits, on a `yes` row too, with a box for the DGS’s ruling', () => {
    for (const id of ['CS 57100', 'CS 57200']) {
      const l = line(student(), id);
      assert.equal(l.mark, 'pending', l.text);
      assert.match(l.text, HELD);
      assert.equal(l.approvable, true);
    }
  });
  it('the review request asks for the decision, once per course', () => {
    const asked = coursesNeedingDgsReview(student(), rules, TODAY);
    assert.deepEqual(asked.map((p) => p.course.entry.courseId), ['CS 57100', 'CS 57200']);
    for (const p of asked) {
      assert.equal(p.ask.replyNeeded, true);
      assert.equal(p.ask.needsRow, false);
      const rulings = p.ask.rulings ?? [];
      assert.ok(rulings.some((r) => r.startsWith('decide whether I took this course as a graduate student (§5.2) — like every graduate course of my combined bachelor’s and master’s program, I took it before my bachelor’s degree was awarded (Spring 2026)')), rulings.join(' | '));
    }
  });
  it('on the MSCSE the ADGS decides', () => {
    const l = line(student({ program: 'mscse' }));
    assert.equal(l.mark, 'pending', l.text);
    assert.match(l.text, /so the ADGS decides whether you took it as a graduate student/);
  });
  it('the grade §5.2 asks for and its five years still refuse a course', () => {
    assert.match(line(student({}, [{ ...DISTRIBUTED, grade: 'C+' }, ANALYSIS])).text, /^not counted — .*(below|requires|grade)/);
    assert.match(line(student({ entryTerm: fall(2033) })).text, /^not counted — .*(five|5)/);
  });
});

describe('every other record keeps the award as the line between the two (DGS 2026-09-06)', () => {
  const refused = (what: string, s: Student): void => {
    it(what, () => {
      const l = line(s);
      assert.match(l.text, REFUSED);
      assert.equal(l.mark, 'excluded');
    });
  };
  refused('two separate programs at the bachelor’s university', student({ background: { ...COMBINED, combinedProgram: false } }));
  refused('a master’s at another university', student({ background: { ...COMBINED, samePlace: false, combinedProgram: undefined } }));
  refused('a program left unfinished: no second degree came with the bachelor’s', student({ priorMs: 'unfinished', background: { ...COMBINED, finished: false } }));
  refused('no earlier-degrees answer on the record', student({ background: undefined }));
  refused('a graduate course after the award: the master’s came later', student({}, [DISTRIBUTED, ANALYSIS, graduate('CS 57300', 'Computer Vision', fall(2026))]));

  it('the bachelor’s known only to be before the graduate transcript refuses nothing on it', () => {
    const s = student({ bachelorsAwarded: summer(2025), bachelorsAwardedInferred: { how: 'your master’s transcript', before: fall(2025) } });
    assert.equal(combinedDegreesTogether(s, 'Purdue University'), false);
    assert.equal(line(s).mark, 'counts', line(s).text);
  });
});

describe('which university the program was at', () => {
  const senior = (institution: string): CourseEntry => transferCourse('CS 30100', 'Networks', { term: fall(2023), institution, degreeLevel: 'bachelors' });
  const elsewhere = graduate('CS 6000', 'Summer Algorithms', summer(2025), { institution: 'Rice University' });
  it('a graduate course from another one is not the program’s, once the undergraduate courses show where it was', () => {
    const s = student({}, [senior('Purdue University'), DISTRIBUTED, ANALYSIS, elsewhere]);
    assert.match(line(s).text, HELD);
    assert.match(line(s, 'CS 6000').text, REFUSED);
  });
  it('not shown: neither is refused', () => {
    const s = student({}, [DISTRIBUTED, ANALYSIS, elsewhere]);
    assert.match(line(s).text, HELD);
    assert.match(line(s, 'CS 6000').text, HELD);
    // Undergraduate courses from a third one (a transfer student's first) say nothing.
    assert.match(line({ ...s, courses: [senior('Drexel University'), ...s.courses] }).text, HELD);
  });
  it('two spellings of its name are one university', () => {
    const s = student({}, [{ ...DISTRIBUTED, institution: 'PURDUE UNIVERSITY' }, ANALYSIS, graduate('CS 57300', 'Computer Vision', fall(2026))]);
    assert.match(line(s).text, REFUSED); // the later course is the same school's
  });
  it('a course dated by its posting on the Notre Dame record is no later graduate course', () => {
    const posted = graduate('CS 57300', 'Computer Vision', fall(2026), { fromNdTranscript: true });
    assert.equal(combinedDegreesTogether(student({}, [DISTRIBUTED, ANALYSIS, posted]), 'Purdue University'), true);
  });
  it('Notre Dame’s own 4+1 is decided by its own rules', () => {
    assert.equal(combinedDegreesTogether(student({ background: { bachelors: 'nd-cse', graduate: 'nd-4plus1' } }, [DISTRIBUTED]), 'University of Notre Dame'), false);
    assert.equal(combinedDegreesTogether(student(), 'University of Notre Dame'), false);
  });
});

it('the page and the engine agree on which records are a combined program', () => {
  const yes = [COMBINED, { ...COMBINED, combinedProgram: undefined }, { ...COMBINED, elsewhereDegree: 'masters' as const }];
  const no = [
    { ...COMBINED, combinedProgram: false },
    { ...COMBINED, samePlace: false },
    { ...COMBINED, elsewhereDegree: 'phd' as const },
    { ...COMBINED, elsewhereDegree: 'both' as const },
    { ...COMBINED, bachelors: 'nd-cse' as const },
    { bachelors: 'elsewhere' as const, graduate: 'none' as const },
    { bachelors: 'nd-cse' as const, graduate: 'nd-4plus1' as const },
  ];
  for (const b of yes) assert.deepEqual([combinedProgramElsewhere(b), isFourPlusOne(b)], [true, true], JSON.stringify(b));
  for (const b of no) assert.deepEqual([combinedProgramElsewhere(b), isFourPlusOne(b)], [false, false], JSON.stringify(b));
});
