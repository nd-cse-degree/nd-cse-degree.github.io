// The page the old address serves since the app moved (DGS 2026-12-21;
// old-address/moved.js). It hands a student the record saved in their browser
// as a file, and the new page's "Load a file" reads it: so its storage keys,
// file names and file shapes must stay the app's own, and what it writes must
// come back through the app's own loader unchanged.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { describe, it } from 'node:test';
import { HOST, HOST_PAGE, LOOKING, NEW_ADDRESS, RECORD_KEY, SIMULATION_KEY, UNREADABLE_KEY, holdsEntries, holdsNothing, newAddress, recordFile, savedHere, simulationFile, unreadableFile } from '../old-address/moved.js';
import { pagesMetaUrl } from '../scripts/deployed-meta-check.ts';
import type { Student, Term } from '../src/engine/types.ts';
import { REPO_URL } from '../src/ui/contacts.ts';
import { LOOK_AT_OLD_ADDRESS, MOVED_NOTE_UNTIL, MOVED_ON, OLD_ADDRESS, movedNoteShown } from '../src/ui/moved-note.ts';
import { DEFAULT_HOST_PAGES } from '../src/ui/sibling-links.ts';
import { SIM_KEY, routeLoadedFile, simulationFileName, simulationFilePayload } from '../src/ui/simulation.ts';
import { LS_KEY, SET_ASIDE_KEY, emptyStudent, parseSavedFile, recordHoldsEntries, selfCheckFileName, validateStudent } from '../src/ui/state.ts';
import { allScenarios } from './helpers.ts';

const folder = new URL('../old-address/', import.meta.url);
const text = (name: string): string => readFileSync(new URL(name, folder), 'utf8');
const NOW = new Date(2027, 0, 5, 9, 30); // January 5, 2027, on the device
/** Where the app is: the address of its repository's site. */
const APP_ADDRESS = pagesMetaUrl(new URL(REPO_URL).pathname.slice(1))!.replace('data/snapshot-meta.json', '');
/** The browser's storage, holding `entries`. */
const storage =
  (entries: Record<string, string>) =>
  (key: string): string | null =>
    entries[key] ?? null;
const records = allScenarios().map((s) => s.student);
const withCourses = records.find((s) => s.courses.length > 3)!;

describe('the page at the old address: what it finds in the browser', () => {
  it('looks under the keys the app stores under', () => {
    assert.deepEqual([RECORD_KEY, SIMULATION_KEY, UNREADABLE_KEY], [LS_KEY, SIM_KEY, SET_ASIDE_KEY]);
  });

  it('tells a record that holds something from an untouched one as the app does', () => {
    const untouched = emptyStudent(2026);
    const oneAnswer: Student = { ...untouched, milestones: { ...untouched.milestones, advisorName: 'Prof. Example' } };
    const blankAnswer: Student = { ...untouched, milestones: { ...untouched.milestones, advisorName: '' } };
    for (const s of [...records, untouched, oneAnswer, blankAnswer]) assert.equal(holdsEntries(s), recordHoldsEntries(s));
    assert.deepEqual([untouched, oneAnswer, blankAnswer].map(holdsEntries), [false, true, false]);
  });

  it('finds nothing in a browser that never used the page, or never entered anything', () => {
    assert.equal(holdsNothing(savedHere(storage({}))), true);
    assert.equal(holdsNothing(savedHere(storage({ [LS_KEY]: JSON.stringify(emptyStudent(2026)) }))), true);
  });

  it('keeps a record it cannot read, exactly as it was stored', () => {
    for (const raw of ['{"schemaVersion":1,"courses":[{"cour', '"text"', '{"no":"courses"}']) {
      const saved = savedHere(storage({ [LS_KEY]: raw }));
      assert.deepEqual([saved.record, saved.unreadable], [null, [raw]]);
    }
    const both = savedHere(storage({ [LS_KEY]: 'not JSON', [SET_ASIDE_KEY]: 'older, not JSON either' }));
    assert.deepEqual(both.unreadable, ['not JSON', 'older, not JSON either']);
    assert.deepEqual(both.unreadable.map(unreadableFile), [
      { name: 'cse-degree-audit-unreadable-record.json', text: 'not JSON' },
      { name: 'cse-degree-audit-unreadable-record-2.json', text: 'older, not JSON either' },
    ]);
  });

  it('leaves a simulation the app would not reopen alone', () => {
    for (const raw of ['not JSON', '{}', JSON.stringify({ term: { season: 'winter', year: 2027 }, student: withCourses }), JSON.stringify({ term: { season: 'fall', year: 2027.5 }, student: withCourses })]) {
      assert.equal(savedHere(storage({ [SIM_KEY]: raw })).simulation, null);
    }
  });
});

describe('the page at the old address: the files, read by the app', () => {
  it('writes every record so that “Load a file” gives it back unchanged', () => {
    // A few scenarios hold what the loader refuses (a course with no term): the
    // file must then be refused in the same words, no more and no less.
    const loaded = (raw: unknown): Student | string => {
      try {
        return validateStudent(raw);
      } catch (e) {
        return String(e);
      }
    };
    let checked = 0;
    for (const student of records) {
      if (!recordHoldsEntries(student)) continue;
      const stored = JSON.stringify(student);
      const saved = savedHere(storage({ [LS_KEY]: stored }));
      assert.ok(saved.record);
      const file = recordFile(saved.record, NOW);
      assert.equal(file.name, selfCheckFileName(student.program, '2027-01-05'));
      const raw = parseSavedFile(file.text);
      const back = loaded(raw);
      assert.deepEqual(back, loaded(JSON.parse(stored)));
      assert.equal((raw as { savedAt: string }).savedAt, NOW.toISOString());
      if (typeof back !== 'string') checked += 1;
    }
    assert.ok(checked > 300, `only ${checked} records checked`);
  });

  it('writes a simulation as the app does, and the app opens it in simulation mode', () => {
    for (const term of [{ season: 'spring', year: 2028 }, { season: 'summer', year: 2027 }, { season: 'fall', year: 2030 }] satisfies Term[]) {
      const saved = savedHere(storage({ [SIM_KEY]: JSON.stringify({ term, student: withCourses }) }));
      assert.ok(saved.simulation);
      const file = simulationFile(saved.simulation, NOW);
      assert.equal(file.name, simulationFileName(withCourses.program, term));
      const raw = parseSavedFile(file.text);
      assert.deepEqual(raw, JSON.parse(JSON.stringify(simulationFilePayload(withCourses, term, NOW.toISOString()))));
      const route = routeLoadedFile(raw, { student: emptyStudent(2026), simulation: undefined, realStudent: undefined }, '2027-01-05');
      assert.deepEqual([route.outcome, route.simulation?.term, route.student.courses.length], ['entered', term, withCourses.courses.length]);
    }
  });
});

describe('the page at the old address: where it sends the browser', () => {
  it('names the address the app names, on every page of the folder', () => {
    assert.equal(NEW_ADDRESS, APP_ADDRESS);
    for (const page of ['index.html', 'courses.html', '404.html']) assert.ok(text(page).includes(`href="${APP_ADDRESS}`), page);
    const readme = text('README.md');
    for (const address of [APP_ADDRESS, OLD_ADDRESS, REPO_URL]) assert.ok(readme.includes(address), address);
  });

  it('keeps what followed the old address, and drops only its own word', () => {
    assert.equal(newAddress('tool'), NEW_ADDRESS);
    assert.equal(newAddress('tool', '?embed=1'), `${NEW_ADDRESS}?embed=1`);
    assert.equal(newAddress('courses', '?q=graduate%20algorithms&view=phd', '#CSE-60641'), `${NEW_ADDRESS}courses.html?q=graduate%20algorithms&view=phd#CSE-60641`);
    assert.equal(newAddress('tool', `?${LOOKING}=1`), NEW_ADDRESS);
    assert.equal(newAddress('tool', `?embed=1&${LOOKING}=1`, '#x'), `${NEW_ADDRESS}?embed=1#x`);
  });
});

describe('the note on the new page', () => {
  const empty = { todayIso: MOVED_ON, holdsEntries: false, simulating: false, embedded: false };
  it('shows while the page holds nothing of the student’s, for the first year', () => {
    assert.equal(movedNoteShown(empty), true);
    assert.equal(movedNoteShown({ ...empty, todayIso: MOVED_NOTE_UNTIL }), true);
    assert.equal(movedNoteShown({ ...empty, todayIso: '2028-01-01' }), false);
  });
  it('is gone once there is a record, in simulation mode and in the frame', () => {
    for (const other of [{ holdsEntries: true }, { simulating: true }, { embedded: true }]) assert.equal(movedNoteShown({ ...empty, ...other }), false);
  });
  it('links to the old address with the word that makes the old page answer', () => {
    assert.equal(LOOK_AT_OLD_ADDRESS, `${OLD_ADDRESS}?${LOOKING}=1`);
  });
});

describe('the script on the department’s WordPress site (docs/wordpress-head-redirect.html)', () => {
  const script = readFileSync(new URL('../docs/wordpress-head-redirect.html', import.meta.url), 'utf8');
  const constant = (name: string): string | undefined => new RegExp(`var ${name} = '([^']+)';`).exec(script)?.[1];
  it('sends the two pages the app links to on to the app’s address, and asks the old address first', () => {
    assert.equal(constant('APP'), APP_ADDRESS);
    assert.equal(constant('OLD_ORIGIN'), new URL(OLD_ADDRESS).origin);
    const paths = [...script.matchAll(/page [!=]== '([^']+)'/g)].map((m) => `${HOST}${m[1]}/`);
    assert.deepEqual(paths, [DEFAULT_HOST_PAGES['course-rules'], DEFAULT_HOST_PAGES['self-check']]);
    assert.equal(HOST_PAGE, DEFAULT_HOST_PAGES['self-check']);
  });
  it('is one script and nothing that WordPress or the plugin would run as something else', () => {
    assert.equal(script.match(/<script>/g)?.length, 1);
    assert.doesNotMatch(script, /<\?|\[[a-z]/); // no PHP and no shortcode: the field may run either
  });
});

describe('the page at the old address: it sends nothing anywhere', () => {
  it('asks the network for nothing, and its policy refuses it too', () => {
    const js = text('moved.js');
    assert.doesNotMatch(js, /\bfetch\(|XMLHttpRequest|sendBeacon|WebSocket|EventSource|\bimport\(|innerHTML|\.submit\(/);
    // A frame's two messages go to the department's site alone, and carry a yes/no and a height.
    const messages = [...js.matchAll(/postMessage\(([^\n]*)\)/g)].map((m) => m[1]);
    assert.deepEqual(messages, ["{ type: 'nd-cse-moved', stay }, HOST", "{ type: 'nd-cse-audit:height', height: Math.ceil(document.body.offsetHeight) }, HOST"]);
    assert.equal(HOST, 'https://sites.nd.edu');
    for (const page of ['index.html', 'courses.html', '404.html']) {
      const html = text(page);
      const policy = /http-equiv="Content-Security-Policy" content="([^"]*)"/.exec(html)?.[1] ?? '';
      assert.match(policy, /^default-src 'none'; script-src 'self'; style-src 'self';/, page);
      assert.doesNotMatch(policy, /connect-src|https?:|unsafe/, page);
      assert.doesNotMatch(html, /<script(?![^>]*\ssrc=)|<style|\son[a-z]+=/i, `${page}: nothing inline`);
      assert.ok(html.indexOf('Content-Security-Policy') < html.search(/<script|<link rel="stylesheet"/), `${page}: the policy comes first`);
    }
  });

  it('publishes the page’s own files and nothing else', () => {
    const published = /cp ([^\n]+) site\//.exec(text('.github/workflows/deploy.yml'))?.[1]?.split(' ') ?? [];
    const pages = readdirSync(folder).filter((f) => /\.(html|css|js)$/.test(f));
    assert.deepEqual(published.sort(), pages.sort());
  });
});
