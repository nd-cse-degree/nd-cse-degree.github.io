// What opening the page has to say (red-team RT-180, RT-303, 2026-12-10).
//
// A stored record's refused values were toasts raised behind the opening
// notice's backdrop, and a refused milestone date left no trace: its box was
// empty with no message. The browser half — one note at the top of <main>
// once the notice closes, until dismissed; the record's refusals put back at
// Exit from simulation mode — is driven by scripts/e2e (drive-a11y
// checkOpeningNotes, drive-app checkRefusalsAcrossSimulation). Here: a
// refused milestone date now lands in the refused-values map the date box
// reads (dateBox, by its data-key), as a refused GPA always has.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { type RefusedValues, applyRefusals } from '../src/ui/refusals.ts';
import { type Refusal, validateStudent } from '../src/ui/state.ts';

const record = {
  schemaVersion: 1,
  program: 'phd',
  entryTerm: { season: 'fall', year: 2025 },
  bachelorsAwarded: { season: 'spring', year: 2025 },
  gpa: 4.6,
  // A date the page reads and one it stopped reading on 2026-12-19 (the
  // defense's), neither a date — and the advisor's, which has a box on the MSCSE
  // tab only since 2026-12-28. The two with no box are dropped without a word.
  milestones: { advisorIdentified: '0002-03-09', candidacyPassed: '2029-02-31', defensePassed: '2029-02-31' },
  attestations: {},
  courses: [{ courseId: 'CSE 60111', credits: 44, term: { season: 'fall', year: 2025 }, grade: 'A-', origin: 'nd' }],
};

describe('a stored record’s refused values have a place to be shown (RT-180)', () => {
  it('a refused milestone date goes back to its box, beside the refused GPA; a course’s credits stay on its line', () => {
    const refusals: Refusal[] = [];
    const s = validateStudent(structuredClone(record), refusals);
    assert.equal(s.milestones.advisorIdentified, undefined, 'the record does not keep the date');
    assert.equal(s.milestones.candidacyPassed, undefined);
    assert.equal(s.milestones.defensePassed, undefined, 'nor one the page does not read');
    const map: RefusedValues = new Map();
    applyRefusals(map, refusals);
    assert.deepEqual([...map.keys()].sort(), ['courses.gpa', 'milestone.candidacyPassed']);
    assert.equal(map.get('milestone.candidacyPassed')?.text, '2029-02-31', 'the refused text, shown back in the box');
    assert.equal(
      map.get('milestone.candidacyPassed')?.message,
      'Oral Candidacy Exam (OCE) passed: “2029-02-31” in the file is not a date (YYYY-MM-DD), so it was not loaded — enter it again under Milestones.',
    );
    assert.equal(refusals.length, 3, 'every refusal is still said: the course’s credits included');
    assert.equal(refusals.some((r) => /defense|advisor/i.test(r.message)), false, 'nothing is said of a date that has no box');
  });

  it('on the MSCSE tab, the advisor’s refused date goes back to its box', () => {
    const refusals: Refusal[] = [];
    const s = validateStudent({ ...structuredClone(record), program: 'mscse', gpa: 3.6, milestones: { advisorIdentified: '0002-03-09' } }, refusals);
    assert.equal(s.milestones.advisorIdentified, undefined);
    const map: RefusedValues = new Map();
    applyRefusals(map, refusals);
    assert.deepEqual([...map.keys()], ['milestone.advisorIdentified']);
    assert.equal(map.get('milestone.advisorIdentified')?.text, '0002-03-09', 'the refused text, shown back in the box');
    assert.equal(
      map.get('milestone.advisorIdentified')?.message,
      'Advisor identified: “0002-03-09” in the file is not a date (YYYY-MM-DD), so it was not loaded — enter it again under Milestones.',
    );
  });
});
