// A UK record whose header names only its value columns — "Results   Level
// Credits   ECTS", the code and title columns unheaded — under year-of-study
// headings "Programme Year N <degree> <subject> YYYY/YY"
// (DGS 2026-12-17). The reader read no header, so a title's trailing figure
// ("… 1") went to the credits and the level to the grade, and the headings
// named no term. Every line is invented, written fresh in that shape (a
// university that does not exist); only the column headers are generic.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { parseExternalTranscript } from '../src/transcript/external.ts';
import { rowOf } from './helpers/row-of.ts';

const LINES = [
  'Name:   Pat Sample   Award:   Bachelor of Arts',
  'Classification: Class II',
  'Programme:   Ocean Studies',
  'Date awarded: 03-Jul-2034',
  'Date of Admission: 15-Sep-2030',
  'Academic Transcript',
  'Results   Level   Credits   ECTS',
  'Programme Year 1 BA Ocean Studies 2030/31',
  'QQFY 0100   Writing for Sailors   61   0   60   30',
  'QQFY 0205   Tides 1: Currents and Swell   72   0   15   7.5',
  'QQFY 0300   Charts 1   90   0   15   7.5',
  'Programme Year 2 BA Ocean Studies 2031/32',
  'QQOS 1011   Harbour Design   81   1   10   5',
  'QQFY 1000   Deck Signalling   PD   1   20   10',
  'QQFY 2010   Deck Signalling 2   P   2   10   5',
  'Programme Year 4 BA Ocean Studies 2033/34',
  'QQOS 3931   Project   66   3   40   20',
];

describe('a header over the value columns only, under year-of-study headings', () => {
  const r = parseExternalTranscript(LINES);
  it('reads each row\'s whole title, its mark, its credits and its level', () => {
    assert.deepEqual(r.courses.map(rowOf), [
      'QQFY 0100 | Writing for Sailors | 60 | 61 | fall 2030 | undergraduate',
      'QQFY 0205 | Tides 1: Currents and Swell | 15 | 72 | fall 2030 | undergraduate',
      'QQFY 0300 | Charts 1 | 15 | 90 | fall 2030 | undergraduate',
      'QQOS 1011 | Harbour Design | 10 | 81 | fall 2031 | undergraduate',
      'QQFY 1000 | Deck Signalling | 20 | S | fall 2031 | undergraduate',
      'QQFY 2010 | Deck Signalling 2 | 10 | S | fall 2031 | undergraduate',
      'QQOS 3931 | Project | 40 | 66 | fall 2033 | undergraduate',
    ]);
  });
  it('places no term from a heading whose two years are not consecutive', () => {
    const odd = parseExternalTranscript(LINES.map((l) => l.replace('2030/31', '2030/35')));
    assert.equal(odd.courses[0]!.year, undefined);
  });
});

describe('a graduate record opened by a line set between dashes (DGS 2026-12-17)', () => {
  // Invented lines.
  const r = parseExternalTranscript([
    'Harbourside State University',
    '- - - - -   Beginning of Graduate Record   - - - - -',
    'Fall 2031   Eastport',
    'Program   : Marine Graduate',
    'Course   Title   Hrs Grd',
    'OCE   54400   TIDAL SYSTEMS   4.00 A-',
    'Semester:   GPA Hours:   4.00   GPA Points:   14.800',
    'Spring 2032   Eastport',
    'Program   : Marine Graduate',
    'Course   Title   Hrs Grd',
    'OCE   53800   WAVE PHYSICS I   3.00 A',
  ]);
  it('files the rows under it as graduate work', () => {
    assert.deepEqual(r.courses.map(rowOf), ['OCE 54400 | TIDAL SYSTEMS | 4 | A- | fall 2031 | graduate', 'OCE 53800 | WAVE PHYSICS I | 3 | A | spring 2032 | graduate']);
  });
});
