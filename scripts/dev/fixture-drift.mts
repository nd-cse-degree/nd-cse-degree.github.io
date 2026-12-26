// `npm run fixture-drift` — does the test fixture's rules sheet still mirror the
// live sheet? (red-team RT-247, 2026-12-11.)
//
// DECISIONS 2026-09-18 (fifth), the DGS: "The live sheet always wins. If tests
// are obsolete, delete them." So tests/fixtures/rules/ mirrors data/snapshot.json
// for every real course id it carries; a test that needs a shape no live row has
// patches it in (tests/helpers.ts `phdCaseByCase`) or uses an invented id. Nothing
// kept the two in step, and by 2026-12-10 seven real courses and one parameter
// had drifted, so the suite asserted verdicts the live sheet contradicts.
//
// This check is ON DEMAND, never part of `npm test`: the six-hourly sync rewrites
// data/snapshot.json and then runs `npm test`, and the deploy runs it too, so a
// comparison inside the suite would stop the sync and the redeploy after any
// sheet edit to a fixture course (RT-224). Run it before changing rule logic or
// the fixture, and after the DGS edits a course the fixture carries; then update
// the fixture's cells and re-point any test that leaned on the old ones.
//
// Compared: for each Courses and NonCSECourses row of the fixture, keyed by course id
// and rules_effective_term, the cells a verdict rests on; the snapshot's rows of a
// course the fixture carries that the fixture lacks; every Parameters value whose
// key both tabs hold (the fixture leaves out the contact keys on purpose); and
// each Categories code's name. Schedule columns (offered_now, offered_next,
// typically_offered, last_offered) and notes are not compared: no verdict rests
// on them. The ExternalCourses and Universities tabs are small invented samples,
// not mirrors.

import { readFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseCsv } from '../../src/data/csv.ts';

/** The Courses cells a verdict rests on. */
export const VERDICT_COLUMNS = ['course_type', 'level', 'credit_min', 'credit_max', 'counts_toward_mscse', 'counts_toward_phd', 'core_area', 'category_group'] as const;

/**
 * Fixture rows the live sheet never had, each kept for a test that needs its
 * shape. A new one is added here with the test that needs it.
 */
export const INVENTED_ROWS: readonly { courseId: string; term: string; why: string }[] = [
  { courseId: 'CSE 60999', term: 'Fall 2026', why: 'an invented course id (DECISIONS 2026-09-18, fifth)' },
  { courseId: 'CSE 60868', term: 'Fall 2027', why: 'a later-term row for the rules_effective_term tests (tests/scenarios/effective-term-fallback.json)' },
];

export interface SheetTexts {
  courses: string;
  noncse?: string;
  parameters: string;
  categories: string;
}

type Row = Record<string, string>;

function records(text: string): Row[] {
  const [header = [], ...body] = parseCsv(text);
  return body
    .filter((cells) => cells.some((c) => c.trim() !== ''))
    .map((cells) => Object.fromEntries(header.map((h, i) => [h.trim(), (cells[i] ?? '').trim()])));
}

const courseKey = (r: Row) => `${r.course_id} | ${r.rules_effective_term || '(no term)'}`;

/** Every difference between the fixture and the snapshot, one line each; empty when they agree. */
export function fixtureDrift(fixture: SheetTexts, snapshot: SheetTexts, invented = INVENTED_ROWS): string[] {
  const out: string[] = [];

  // The two tabs together: a course is compared wherever its row stands.
  const coursesOf = (texts: SheetTexts): Row[] => [...records(texts.courses), ...records(texts.noncse ?? '')];
  const fixtureCourses = coursesOf(fixture);
  const liveCourses = coursesOf(snapshot);
  const live = new Map(liveCourses.map((r) => [courseKey(r), r]));
  const isInvented = (r: Row) => invented.some((x) => x.courseId === r.course_id && x.term === r.rules_effective_term);
  for (const row of fixtureCourses) {
    if (isInvented(row)) continue;
    const twin = live.get(courseKey(row));
    if (!twin) {
      out.push(`Courses: ${courseKey(row)} is in the fixture but not in the live sheet (remove it, or list it in INVENTED_ROWS with the test that needs it)`);
      continue;
    }
    for (const col of VERDICT_COLUMNS) {
      if ((row[col] ?? '') !== (twin[col] ?? '')) out.push(`Courses: ${courseKey(row)} ${col} is "${row[col] ?? ''}" in the fixture, "${twin[col] ?? ''}" live`);
    }
  }
  const fixtureIds = new Set(fixtureCourses.map((r) => r.course_id));
  const fixtureKeys = new Set(fixtureCourses.map(courseKey));
  for (const row of liveCourses) {
    if (fixtureIds.has(row.course_id) && !fixtureKeys.has(courseKey(row))) out.push(`Courses: ${courseKey(row)} is live but missing from the fixture`);
  }

  const values = (text: string) => new Map(records(text).filter((r) => r.key).map((r) => [r.key, r.value ?? '']));
  const fixtureParams = values(fixture.parameters);
  const liveParams = values(snapshot.parameters);
  for (const [key, value] of fixtureParams) {
    if (liveParams.has(key) && liveParams.get(key) !== value) out.push(`Parameters: ${key} is "${value}" in the fixture, "${liveParams.get(key)}" live`);
  }

  const names = (text: string) => {
    const m = new Map<string, string>();
    for (const r of records(text)) {
      if (r.core_area && r.core_area_name !== undefined && r.core_area_name !== '') m.set(`core area ${r.core_area}`, r.core_area_name);
      if (r.category_group) m.set(`group ${r.category_group}`, r.category_group_name ?? '');
    }
    return m;
  };
  const fixtureNames = names(fixture.categories);
  const liveNames = names(snapshot.categories);
  for (const [code, name] of fixtureNames) {
    if (!liveNames.has(code)) out.push(`Categories: ${code} is in the fixture but not in the live sheet`);
    else if (liveNames.get(code) !== name) out.push(`Categories: ${code} is named "${name}" in the fixture, "${liveNames.get(code)}" live`);
  }
  for (const code of liveNames.keys()) if (!fixtureNames.has(code)) out.push(`Categories: ${code} is live but missing from the fixture`);

  return out;
}

function main(): void {
  const root = fileURLToPath(new URL('../../', import.meta.url));
  const read = (p: string) => readFileSync(root + p, 'utf8');
  const snap = JSON.parse(read('data/snapshot.json')) as { syncedAt?: string; csv: SheetTexts };
  const fixture: SheetTexts = {
    courses: read('tests/fixtures/rules/courses.csv'),
    noncse: read('tests/fixtures/rules/noncse.csv'),
    parameters: read('tests/fixtures/rules/parameters.csv'),
    categories: read('tests/fixtures/rules/categories.csv'),
  };
  const drift = fixtureDrift(fixture, snap.csv);
  const when = snap.syncedAt ? ` (data/snapshot.json, synced ${snap.syncedAt})` : '';
  if (drift.length === 0) {
    console.log(`The test fixture's rules tabs mirror the live sheet${when}.`);
    return;
  }
  console.log(`The test fixture's rules tabs differ from the live sheet${when} in ${drift.length} place${drift.length === 1 ? '' : 's'}:`);
  for (const line of drift) console.log(`  - ${line}`);
  console.log('Update tests/fixtures/rules/ to the live cells, then run npm test and re-point any test that leaned on the old ones (scripts/dev/fixture-drift.mts says how).');
  process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
