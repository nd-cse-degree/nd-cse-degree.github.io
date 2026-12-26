// Transfer credit the Notre Dame record lists only as a total from a school —
// a TR row of its transfer block, no grade (DGS 2026-12-26: a Ph.D.
// student's Notre Dame transcript shows credit transferred from the master's
// school whose transcript was imported too, yet the page still read it
// "Graduate School approval pending" and offered the credit transfer request
// — "Fix it.").
// Invented lines and an invented school; the scenarios
// phd-nd-transfer-total-*.json pin the rows.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { audit } from '../src/engine/audit.ts';
import { classify } from '../src/engine/allocate.ts';
import { lumpCoverOf, lumpSchool, programLumps } from '../src/engine/nd-lump.ts';
import type { Student } from '../src/engine/types.ts';
import { parseTranscript } from '../src/transcript/parse.ts';
import { putBackNdImport, takeNdImport } from '../src/ui/nd-row.ts';
import { requestItems } from '../src/ui/request-items.ts';
import { validateStudent } from '../src/ui/state.ts';
import { buildRules, loadScenario } from './helpers.ts';

const ND_LINES = `
University of Notre Dame
Unofficial Academic Transcript
This is not an official transcript.
Name : Sample Student

TRANSFER CREDIT ACCEPTED BY INSTITUTION
203110: Example Plains Univ
Subject   Course   Title   Grade   Credit Hours   Quality Points R
ABCD   10500   Accepted Hours Award   TR   18.000   0.000
202010: Sample Valley College
CS 51400 GR Numerical Sample Methods TR 3.000

INSTITUTION CREDIT
Fall Semester 2031
CSE 60641 GR Graduate Operating Systems A 3.000 12.000
`.split('\n');

describe('the reader keeps a TR row as the school’s transferred-credit total', () => {
  const p = parseTranscript(ND_LINES);
  it('each with its school, the term the block dates it and its record’s level', () => {
    assert.deepEqual(p.transferLumps, [
      { institution: 'Example Plains Univ', term: { season: 'fall', year: 2031 }, credits: 18 },
      { institution: 'Sample Valley College', term: { season: 'fall', year: 2020 }, credits: 3, level: 'graduate' },
    ]);
    assert.equal(p.courses.some((c) => c.courseId === 'ABCD 10500' || c.courseId === 'CS 51400'), false, 'never a course row');
    assert.deepEqual(p.skippedTransferCredits, [18, 3], 'the totals check still counts them');
  });
  it('and tells the student how the school’s courses come to count', () => {
    assert.ok(p.warnings.includes('ABCD 10500 (TR): 18 credits transferred from Example Plains Univ (posted Fall 2031), with no course or grade shown — import that university’s transcript to count its courses.'), p.warnings.join(' | '));
    assert.equal(p.warnings.some((w) => w.includes('add it manually')), false);
  });
});

describe('a total that covers the counted courses: nothing for the Grad Admin to submit', () => {
  const rules = buildRules(loadScenario('phd-nd-transfer-total-covers-approved-courses').rules.patch);
  const covers = loadScenario('phd-nd-transfer-total-covers-approved-courses');
  const report = audit(covers.student, rules, covers.today);
  it('the report names the eight courses it covers', () => {
    assert.equal(report.ndLumpCovered?.length, 8);
    assert.ok(report.ndLumpCovered!.every((c) => c.institution === 'Westfield Inst of Technology' && c.credits === 24));
  });
  it('the request lists none of them — on the page’s classification and on its own', () => {
    const classified = classify(covers.student, rules, covers.today, lumpCoverOf(report)).classified;
    for (const items of [requestItems(report, covers.student, rules, classified, covers.today), requestItems(report, covers.student, rules)]) {
      assert.deepEqual(items.transfers.map((t) => t.courseId), []);
    }
  });
  it('a total short of the counted credits covers nothing, and the request lists them all', () => {
    const short = loadScenario('phd-nd-transfer-total-short-of-counted');
    const r = audit(short.student, rules, short.today);
    assert.equal(r.ndLumpCovered, undefined);
    assert.equal(requestItems(r, short.student, rules).transfers.filter((t) => t.courseId.startsWith('WIT')).length, 8);
  });
});

describe('which totals this program reads (P3-import-1, conditions 1 and 3)', () => {
  const entry = { season: 'fall' as const, year: 2026 };
  const lump = (over: object) => ({ institution: 'Example Plains Univ', term: { season: 'spring' as const, year: 2027 }, credits: 6, ...over });
  it('one per school, its credits added and its terms listed', () => {
    assert.deepEqual(programLumps({ ndTransferLumps: [lump({}), lump({ institution: 'EXAMPLE PLAINS UNIVERSITY', term: { season: 'fall', year: 2027 } })] }, entry), [
      { institution: 'Example Plains Univ', credits: 12, terms: [{ season: 'spring', year: 2027 }, { season: 'fall', year: 2027 }] },
    ]);
  });
  it('not one under an undergraduate record, nor one posted before the program began', () => {
    assert.deepEqual(programLumps({ ndTransferLumps: [lump({ level: 'undergraduate' }), lump({ term: { season: 'spring', year: 2026 } })] }, entry), []);
  });
});

describe('the record keeps the totals', () => {
  const s = loadScenario('phd-nd-transfer-total-covers-approved-courses').student;
  it('a saved file loads them, and drops a malformed one', () => {
    const loaded = validateStudent(JSON.parse(JSON.stringify({ ...s, ndTransferLumps: [...s.ndTransferLumps!, { institution: '', term: { season: 'fall', year: 2027 }, credits: 3 }, { institution: 'X', credits: 'three' }] })));
    assert.deepEqual(loaded.ndTransferLumps, s.ndTransferLumps);
  });
  it('Remove of the Notre Dame transcript takes them away, and Undo puts them back', () => {
    const copy: Student = JSON.parse(JSON.stringify(s));
    const snap = takeNdImport(copy);
    assert.equal(copy.ndTransferLumps, undefined);
    putBackNdImport(copy, snap);
    assert.deepEqual(copy.ndTransferLumps, s.ndTransferLumps);
  });
});

describe('which school a total names: one school, by name alone', () => {
  it('Notre Dame’s short forms are read: “Univ”, a state’s postal code, “at” before a campus', () => {
    assert.ok(lumpSchool('Univ of OH Lakeside', 'UNIVERSITY OF OHIO LAKESIDE'));
    assert.ok(lumpSchool('Univ of TX Ridgeview', 'The University of Texas at Ridgeview'));
    assert.ok(lumpSchool('Westfield Inst of Technology', 'WESTFIELD INSTITUTE OF TECHNOLOGY'));
  });
  it('one name inside the other is not one school — a total names no course to confirm it', () => {
    assert.equal(lumpSchool('Northfield Univ', 'NORTHFIELD UNIVERSITY OF PENNSYLVANIA'), false);
    assert.equal(lumpSchool('Univ of OH', 'UNIVERSITY OF OHIO LAKESIDE'), false);
  });
  it('a name in capitals keeps its words, and Notre Dame is never the school', () => {
    assert.equal(lumpSchool('UNIV OF OH LAKESIDE', 'UNIVERSITY OF OHIO LAKESIDE'), false);
    assert.equal(lumpSchool('Univ of Notre Dame', 'University of Notre Dame'), false);
    assert.equal(lumpSchool('Univ of OH Lakeside', undefined), false);
  });
});
