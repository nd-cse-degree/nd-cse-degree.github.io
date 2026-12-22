// What the OLD address serves since the app moved to its own organization
// (DGS 2026-12-21; docs/DECISIONS.md, the rows of that day).
//
// The app used to be at
//   https://tjungnd.github.io/ND-CSE-Degree-Requirement-Progress-Simulation/
// A student's record lives in the browser storage of the address the page was
// opened at, and no page at another address can read it. So the old address
// keeps a small page: it gives the student their record as a file — the file
// "Save to a file" wrote there — and "Load a file" on the new page reads it.
// A browser with nothing saved goes straight on to the new address.
//
// The promise is the app's own: nothing the student entered leaves this page
// except into the file (the page's policy in index.html refuses a request too),
// and nothing is deleted unless the student asks.
//
// In a frame the browser keeps the storage apart from this address opened on
// its own, so a record saved there can be read there only. Two pages of the
// department's WordPress site framed the tool and the course rules and still
// hold this address, so in a frame this page never moves on by itself: it shows
// where the page went, with a button that opens it in the whole window, and the
// record if there is one. If that site also carries the script of
// docs/wordpress-head-redirect.html, it goes on by itself unless this page
// answers that there is something to save: see `tellHost`.
//
// Plain JavaScript with no build step: the old repository holds a copy of this
// folder (see README.md here). The storage keys and the files' shape are the
// app's; tests/old-address.test.ts compares them with src/ui/state.ts and
// src/ui/simulation.ts, and reads the files back with the app's own loader.

/** Where the app is now. */
export const NEW_ADDRESS = 'https://nd-cse-degree.github.io/';

/** Where the app kept things in this browser: state.ts LS_KEY, simulation.ts
 * SIM_KEY and state.ts SET_ASIDE_KEY (a record the page could not read). */
export const RECORD_KEY = 'cse-degree-audit/v1/student';
export const SIMULATION_KEY = 'cse-degree-audit/v1/simulation';
export const UNREADABLE_KEY = 'cse-degree-audit/v1/unreadable';

/** The site whose page framed the tool. It alone is told anything, and only
 * whether to stay and how tall this page is. */
export const HOST = 'https://sites.nd.edu';

/** That page, for a student whose record is not at this address on its own. */
export const HOST_PAGE = `${HOST}/csedept/degree-requirement-self-checking/`;

/** In the address when the student came looking for their record (the note on
 * the new page links here with it): the page then stays and says when this
 * browser holds nothing, instead of sending the student back at once. */
export const LOOKING = 'my-record';

/** The same page at the new address, with whatever followed the old address
 * kept: ?embed=1, a filter of the course rules, #CSE-60641. */
export function newAddress(page, search = '', hash = '') {
  let query = search;
  const params = new URLSearchParams(search);
  if (params.has(LOOKING)) {
    params.delete(LOOKING);
    query = String(params) === '' ? '' : `?${params}`;
  }
  return NEW_ADDRESS + (page === 'courses' ? 'courses.html' : '') + query + hash;
}

/** Does a record hold anything the student entered — a course, or a milestone
 * answer? The app's own test (state.ts recordHoldsEntries): the app stores a
 * record at the first visit, before anything is entered. */
export function holdsEntries(student) {
  return student.courses.length > 0 || Object.values(student.milestones ?? {}).some((v) => v !== undefined && v !== '');
}

const SEASON_CODES = { fall: 'FA', spring: 'SP', summer: 'SU' };
const SEASON_NAMES = { fall: 'Fall', spring: 'Spring', summer: 'Summer' };

const isObject = (v) => typeof v === 'object' && v !== null;
const isRecord = (v) => isObject(v) && Array.isArray(v.courses);
const isTerm = (v) => isObject(v) && ['fall', 'spring', 'summer'].includes(v.season) && Number.isInteger(v.year);

function parsed(text) {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

/** What this browser holds, read with `read(key)`:
 *   record      the student's record, when it holds an entry; else null
 *   simulation  { term, student }, when simulation mode was left on; else null
 *   unreadable  the text of each record that cannot be read, kept as it is */
export function savedHere(read) {
  const recordText = read(RECORD_KEY);
  const record = recordText ? parsed(recordText) : undefined;
  const simulation = parsed(read(SIMULATION_KEY) ?? '');
  const setAside = read(UNREADABLE_KEY);
  return {
    record: isRecord(record) && holdsEntries(record) ? record : null,
    simulation: isObject(simulation) && isTerm(simulation.term) && isRecord(simulation.student) && holdsEntries(simulation.student) ? simulation : null,
    unreadable: [...(recordText && !isRecord(record) ? [recordText] : []), ...(setAside ? [setAside] : [])],
  };
}

export const holdsNothing = (saved) => saved.record === null && saved.simulation === null && saved.unreadable.length === 0;

/** The record's file, as "Save to a file" wrote it (state.ts exportFile),
 * without the stamp of a check: this page checks nothing. */
export function recordFile(student, now) {
  const day = [now.getFullYear(), now.getMonth() + 1, now.getDate()].map((n) => String(n).padStart(2, '0')).join('-');
  return {
    name: `cse-degree-audit-${student.program}-${day}.json`,
    text: JSON.stringify({ savedAt: now.toISOString(), student }, null, 2),
  };
}

/** The simulation's file (simulation.ts simulationFileName and
 * simulationFilePayload). */
export function simulationFile({ term, student }, now) {
  return {
    name: `cse-degree-audit-${student.program}-simulation-${SEASON_CODES[term.season]}${String(term.year % 100).padStart(2, '0')}.json`,
    text: JSON.stringify(
      {
        note: `SIMULATION of ${SEASON_NAMES[term.season]} ${term.year} — a planning copy, not this student's record`,
        simulation: { term },
        savedAt: now.toISOString(),
        student,
      },
      null,
      2,
    ),
  };
}

/** A record the page could not read, exactly as it was stored. */
export function unreadableFile(text, index) {
  return { name: `cse-degree-audit-unreadable-record${index === 0 ? '' : `-${index + 1}`}.json`, text };
}

// ---------- the page ----------

/** An element with its text. Text only, never HTML. */
function make(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [name, value] of Object.entries(attrs)) {
    if (typeof value === 'function') node.addEventListener(name, value);
    else node.setAttribute(name, value);
  }
  node.append(...children);
  return node;
}

const framed = () => window.parent !== window;

/** Answer the page around the frame: it stays when there is something here for
 * the student to save, and goes on to the new address when there is not. */
function tellHost(stay) {
  window.parent.postMessage({ type: 'nd-cse-moved', stay }, HOST);
}

/** Tell the page around the frame how tall this one is, with the message the
 * app's own frame sends (src/ui/embed.ts), so that it fits the frame to it. */
function tellHeight() {
  const tell = () => window.parent.postMessage({ type: 'nd-cse-audit:height', height: Math.ceil(document.body.offsetHeight) }, HOST);
  new ResizeObserver(tell).observe(document.body);
}

function readStorage(key) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null; // this browser blocks the page's storage: nothing is saved here
  }
}

function download({ name, text }) {
  const link = make('a', { href: URL.createObjectURL(new Blob([text], { type: 'application/json' })), download: name });
  link.click();
  URL.revokeObjectURL(link.href);
}

/** The course rules' old address in a frame: where the page went. */
function drawCourses() {
  const to = newAddress('courses');
  document.getElementById('moved').replaceChildren(
    make('h1', {}, 'This page has moved'),
    make('p', {}, 'The course rules page is now at ', make('a', { href: to, target: '_top' }, to.replace('https://', '')), '.'),
    make('p', {}, make('a', { class: 'button', href: to, target: '_top', 'data-key': 'open' }, 'Open the new page')),
  );
}

/** The tool's page: for a browser that holds something, for a student who came
 * `looking` for a record (LOOKING) and has none here, and for a frame. */
function draw(saved, to, looking) {
  const status = make('p', { id: 'status', role: 'status' });
  const save = (file) => {
    download(file);
    status.textContent = 'Saved. Now open the new page.';
  };
  // From a frame the new page opens in the whole window, not in the frame.
  const link = framed() ? { href: newAddress('tool'), target: '_top' } : { href: to };
  const openNew = () => make('a', { class: 'button', ...link, 'data-key': 'open' }, 'Open the new page');
  const intro = (sentence) =>
    make('p', {}, 'The degree simulation tool is now at ', make('a', link, new URL(NEW_ADDRESS).host), `. ${sentence}`);
  const saveButton = (key, label, file) => make('button', { type: 'button', class: 'button', 'data-key': key, click: () => save(file(new Date())) }, label);

  const main = document.getElementById('moved');
  const parts = [make('h1', {}, 'This page has moved')];

  if (holdsNothing(saved) && !looking) {
    // In a frame, and nothing to bring along: where the page went, one button.
    parts.push(intro(''), make('p', {}, openNew()));
    main.replaceChildren(...parts);
    return;
  }

  if (holdsNothing(saved)) {
    parts.push(
      intro('No record of yours is saved in this browser. If you used the tool in another browser or on another computer, open this address there.'),
      make('p', {}, 'If you used it inside the department’s website, ', make('a', { href: HOST_PAGE, target: '_top', 'data-key': 'host' }, 'open that page'), ' instead: it shows your record if it is there.'),
      make('p', {}, openNew()),
    );
    main.replaceChildren(...parts);
    return;
  }

  // The record first; a simulation without a record takes its place.
  const first = saved.record !== null ? 'record' : saved.simulation !== null ? 'simulation' : null;
  if (first !== null) {
    const button =
      first === 'record'
        ? saveButton('save.record', 'Save to a file', (now) => recordFile(saved.record, now))
        : saveButton('save.simulation', 'Save to a file', (now) => simulationFile(saved.simulation, now));
    button.classList.add('primary');
    parts.push(
      intro(`Your ${first} is still saved in this browser, but the new page cannot see it. To bring it along:`),
      make(
        'ol',
        {},
        make('li', {}, `Save your ${first} to a file.`, make('div', {}, button)),
        make('li', {}, 'Open the new page.', make('div', {}, openNew())),
        make('li', {}, 'There, choose “Load a file” and pick the file you saved.'),
      ),
    );
  } else {
    parts.push(intro(''), make('p', {}, openNew()));
  }
  parts.push(status);

  if (first === 'record' && saved.simulation !== null) {
    parts.push(
      make('p', {}, 'You also have a simulation here. Save it the same way.'),
      make('p', {}, saveButton('save.simulation', 'Save the simulation to a file', (now) => simulationFile(saved.simulation, now))),
    );
  }
  saved.unreadable.forEach((text, i) => {
    parts.push(
      make('p', {}, `A record this page could not read is ${first === null && i === 0 ? '' : 'also '}kept here.`),
      make('p', {}, saveButton(`save.unreadable.${i}`, 'Save it as it is', () => unreadableFile(text, i))),
    );
  });

  // The app's Reset is gone from this address, so a shared computer would keep
  // the record for good without this.
  const remove = make('div', { id: 'remove' });
  const ask = make('button', { type: 'button', class: 'button', 'data-key': 'delete.ask', click: () => confirmDelete() }, 'Delete my record from this browser');
  const drawRemove = () => remove.replaceChildren(make('p', {}, 'Once your record is on the new page, delete it here, especially on a shared computer.'), make('p', {}, ask));
  function confirmDelete() {
    const keep = make('button', { type: 'button', class: 'button', 'data-key': 'delete.keep', click: () => (drawRemove(), ask.focus()) }, 'Keep it');
    const yes = make('button', { type: 'button', class: 'button danger', 'data-key': 'delete.yes', click: () => deleteAll() }, 'Delete');
    remove.replaceChildren(make('p', {}, 'Delete it? This cannot be undone.'), make('p', {}, yes, ' ', keep));
    keep.focus();
  }
  function deleteAll() {
    for (const key of [RECORD_KEY, SIMULATION_KEY, UNREADABLE_KEY]) localStorage.removeItem(key);
    status.textContent = 'Deleted. Nothing you entered is saved at this address any more.';
    main.replaceChildren(make('h1', {}, 'This page has moved'), intro(''), make('p', {}, openNew()), status);
    main.querySelector('[data-key="open"]').focus();
  }
  drawRemove();
  parts.push(remove);
  main.replaceChildren(...parts);
}

function start() {
  const page = document.documentElement.dataset.page; // 'tool' or 'courses'
  const to = newAddress(page, location.search, location.hash);
  if (framed()) tellHeight();
  // The course rules hold nothing of the student's: straight on.
  if (page !== 'tool') return framed() ? drawCourses() : location.replace(to);
  const saved = savedHere(readStorage);
  const looking = new URLSearchParams(location.search).has(LOOKING);
  const nothing = holdsNothing(saved) && !looking;
  if (framed()) tellHost(!nothing);
  else if (nothing) return location.replace(to);
  draw(saved, to, looking);
}

if (typeof document !== 'undefined') start(); // node imports this file in the tests
