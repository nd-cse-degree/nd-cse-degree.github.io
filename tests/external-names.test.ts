// The university names the ExternalCourses tab lists must keep being read,
// unchanged, by the transcript reader (DGS 2026-10-07, the CLAUDE.md hard
// constraint): each name on the sheet is what this import read from an
// official transcript, so a future transcript from that school prints the
// same name and must read the same — "GEORGIA INSTITUTE OF TECHNOLOGY OFFICIAL
// DOCUMENT INFORMATION" included, header words and all. Before any change to
// guessUniversity / stripRecordWords / watermarkName / awardingInstitution /
// resolveCampus in src/transcript/external.ts, or to normalizeUniversity in
// src/data/names.ts, this test must still pass: every name in the fixture
// tab (tests/fixtures/rules/external.csv) and in the live sheet's snapshot
// (data/snapshot.json, the ExternalCourses tab) read from a transcript that
// prints it as its header comes back exactly as printed and finds the rows
// filed under it. The precondition for the transcript accuracy program's
// parser fixes (plan §2, F5; 2026-10-09).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { rulesFromCsvTexts, type CsvTexts } from '../src/data/assemble.ts';
import { findExternalRule, normalizeUniversity, schoolKey } from '../src/data/external.ts';
import type { Rules } from '../src/data/types.ts';
import { parseExternalTranscript } from '../src/transcript/external.ts';
import { buildRules } from './helpers.ts';

/** A transcript body below the header line: enough text for the reader to
 * treat it as a transcript at all (the 200-character floor), course rows,
 * nothing that names another school. */
const BODY = [
  'Office of the Registrar',
  'Unofficial Transcript',
  'Student: SAMPLE STUDENT',
  '',
  'Fall 2023',
  'CS 50300   Operating Systems                 3.0   A',
  'CS 59000   Special Topics in Systems         3.0   A-',
  '',
  'Spring 2024',
  'CS 58000   Algorithm Design                  3.0   B+',
  '',
  'Cumulative GPA: 3.83',
  'Page 1 of 1   Generated 2024-06-01',
];

const snapshot = JSON.parse(readFileSync(new URL('../data/snapshot.json', import.meta.url), 'utf8')) as { syncedAt: string; csv: CsvTexts };
// The fixture always; the snapshot whenever it holds the tab. The tab is optional (MAINTENANCE:
// clearing its URL turns the rulings off), and the sync runs this suite on the snapshot it has
// just written, so a snapshot without the tab must not fail it (red-team RT-244).
function sources(csv: CsvTexts, syncedAt: string): [string, Rules][] {
  return [
    ['tests/fixtures/rules/external.csv', buildRules()],
    ...(csv.external !== undefined
      ? [['data/snapshot.json (ExternalCourses)', rulesFromCsvTexts(csv, { source: 'snapshot', syncedAt })] as [string, Rules]]
      : []),
  ];
}
const SOURCES = sources(snapshot.csv, snapshot.syncedAt);

describe('a snapshot without the optional ExternalCourses tab (red-team RT-244)', () => {
  it('is left out of the check rather than failing it; the fixture stays', () => {
    const { external: _e, ...noExternal } = snapshot.csv;
    assert.deepEqual(sources(noExternal, snapshot.syncedAt).map(([label]) => label), ['tests/fixtures/rules/external.csv']);
    assert.deepEqual(sources(snapshot.csv, snapshot.syncedAt).map(([label]) => label).length, snapshot.csv.external === undefined ? 1 : 2);
  });
});

describe('every university name the ExternalCourses tab lists is read unchanged (DGS 2026-10-07)', () => {
  for (const [label, rules] of SOURCES) {
    const names = [...new Set(rules.external.map((r) => r.university))];
    it(`${label} lists at least one university`, () => {
      assert.ok(names.length >= 1, `${label}: no ExternalCourses rows parsed`);
    });
    for (const name of names) {
      it(`${label}: ${JSON.stringify(name)} reads as printed and finds its rows`, () => {
        const r = parseExternalTranscript([name, ...BODY]);
        assert.equal(r.university, name, 'the name must come back exactly as the sheet lists it');
        assert.equal(r.universityGuessed, undefined, 'read from the printed text, not recovered from an acronym');
        const row = rules.external.find((x) => x.university === name)!;
        // Looked up as the page looks a course up: by its number and its title —
        // and a course with no number (course_id N/A) by its title alone (DGS
        // 2026-11-22), which a lookup without the title can never find.
        assert.ok(findExternalRule(rules.external, r.university!, row.courseId, row.title), `the read name must find the ruling for ${row.courseId}${row.title ? ` “${row.title}”` : ''}`);
      });
    }
  }
});

// Georgia Tech's official transcript prints heading words after its name, and its rulings are
// filed under all of it; its unofficial one prints the plain name (DGS 2026-12-25).
describe('a ruling filed under a name with heading words is found under the plain name too (DGS 2026-12-25)', () => {
  for (const [label, rules] of SOURCES)
    it(label, () => {
      const plain = new Map(rules.external.map((r) => [r.university, schoolKey(r.university)] as const).filter(([name, key]) => key !== normalizeUniversity(name)));
      for (const r of rules.external) {
        const name = plain.get(r.university);
        if (name !== undefined) assert.ok(findExternalRule(rules.external, name, r.courseId, r.title), `${name}: ${r.courseId} “${r.title}”`);
      }
    });
});
