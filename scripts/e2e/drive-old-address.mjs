// E2E: the page the OLD address serves since the app moved to its own
// organization (DGS 2026-12-21; old-address/), and the note on the new page
// for a student whose record is still at the old one (src/ui/moved-note.ts).
//
// Two servers: the app on the preview port, and the folder old-address/ on a
// port of its own. A browser keeps the storage of two ports apart, exactly as
// it does for the two real addresses, so the walk here is the student's: a
// record saved at the old address, handed over as a file, loaded at the new
// one. The folder is served as it is, with the new address in it replaced by
// the preview server's.
//
// The old server also plays the department's WordPress site (since 2026-12-22,
// docs/wordpress-head-redirect.html): its two pages, with the script in <head>
// and the old address in a frame. One server for both, so that the driver can
// look into the frame; in the real pair the browser keeps the frame's storage
// for that page alone, which is why the page asks.
import { readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { checkAxe } from './drive-a11y.mjs';
import { exampleRecord, runFile } from './example-record.mjs';

const NEW_ADDRESS = 'https://nd-cse-degree.github.io/';
const RECORD = 'cse-degree-audit/v1/student';
const SIMULATION = 'cse-degree-audit/v1/simulation';
const UNREADABLE = 'cse-degree-audit/v1/unreadable';
const TYPES = { html: 'text/html; charset=utf-8', css: 'text/css; charset=utf-8', js: 'text/javascript; charset=utf-8' };

/** old-address/ on a free port, plus pages that hold it in a frame: two plain
 * ones, as the department's pages are without the redirect script, and that
 * site's two pages with it. */
async function serveOldAddress(baseUrl) {
  const pages = ['/csedept/courses-and-rules/', '/csedept/degree-requirement-self-checking/', '/silent/csedept/'];
  const server = createServer((req, res) => {
    const name = (req.url ?? '/').split('?')[0].slice(1) || 'index.html';
    const here = `http://localhost:${server.address().port}`;
    if (pages.includes(`/${name}`)) {
      const script = readFileSync(new URL('../../docs/wordpress-head-redirect.html', import.meta.url), 'utf8').replaceAll(NEW_ADDRESS, baseUrl).replaceAll('https://tjungnd.github.io', here);
      const silent = name.startsWith('silent/'); // a frame that never answers
      const frame = silent ? '/silent.html' : `/${name.includes('courses') ? 'courses' : 'index'}.html?embed=1`;
      res.writeHead(200, { 'Content-Type': TYPES.html, 'Cache-Control': 'no-store' });
      return res.end(`<!doctype html><html lang="en"><head><title>The department</title>${silent ? script.replaceAll('/csedept/degree-requirement-self-checking', '/silent/csedept') : script}</head><body><h1>The department</h1><iframe title="The tool" src="${frame}" width="100%" height="1200"></iframe></body></html>`);
    }
    if (name === 'silent.html') {
      res.writeHead(200, { 'Content-Type': TYPES.html });
      return res.end('<!doctype html><title>Silent</title>');
    }
    if (name === 'host-courses.html' || name === 'host-index.html') {
      res.writeHead(200, { 'Content-Type': TYPES.html });
      return res.end(`<!doctype html><html lang="en"><title>A page around the frame</title><body><h1>Host</h1><iframe title="The old address" src="${name.slice(5)}?embed=1" width="700" height="1200"></iframe></body></html>`);
    }
    const known = ['index.html', 'courses.html', 'moved.js', 'moved.css'].includes(name);
    const file = readFileSync(new URL(`../../old-address/${known ? name : '404.html'}`, import.meta.url), 'utf8');
    res.writeHead(known ? 200 : 404, { 'Content-Type': TYPES[known ? name.split('.').at(-1) : 'html'], 'Cache-Control': 'no-store' });
    return res.end(file.replaceAll(NEW_ADDRESS, baseUrl).replaceAll("HOST = 'https://sites.nd.edu'", `HOST = '${here}'`));
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  return { url: `http://localhost:${server.address().port}/`, close: () => server.close() };
}

const json = async (s, expression) => JSON.parse(await s.evalJs(`JSON.stringify(${expression})`));
const must = (ok, what, got) => {
  if (!ok) throw new Error(`${what}: ${JSON.stringify(got)}`);
};

/** What the old page says and offers. */
const card = (s) =>
  json(
    s,
    `{
      heading: document.querySelector('#moved h1')?.textContent,
      text: document.querySelector('#moved').innerText.replace(/\\s+/g, ' '),
      buttons: [...document.querySelectorAll('#moved [data-key]')].map((b) => b.dataset.key),
      open: document.querySelector('[data-key="open"]')?.href,
      status: document.querySelector('#status')?.textContent ?? null,
      focus: document.activeElement?.dataset?.key ?? null,
      wide: document.documentElement.scrollWidth > document.documentElement.clientWidth,
    }`,
  );

/** Click a save button of the old page and return the file it hands over. */
const savedFile = (s, key) =>
  s
    .evalJs(
      `(async () => {
        let blob; let name;
        const make = URL.createObjectURL; const click = HTMLAnchorElement.prototype.click;
        URL.createObjectURL = (b) => { blob = b; return make.call(URL, b); };
        HTMLAnchorElement.prototype.click = function () { if (this.download) name = this.download; else click.call(this); };
        try { document.querySelector('[data-key="${key}"]').click(); } finally { URL.createObjectURL = make; HTMLAnchorElement.prototype.click = click; }
        return JSON.stringify({ name, text: await blob.text(), status: document.querySelector('#status').textContent });
      })()`,
    )
    .then(JSON.parse);

const store = (s, entries) => s.evalJs(`localStorage.clear(); for (const [k, v] of Object.entries(${JSON.stringify(entries)})) localStorage.setItem(k, v)`);

export async function driveOldAddress(s, baseUrl) {
  const old = await serveOldAddress(baseUrl);
  const looking = `${old.url}?my-record=1`; // stays on the page even when nothing is saved
  const at = () => json(s, 'location.href');
  try {
    // ---- nothing saved: straight on, with the rest of the link kept
    await s.open(baseUrl);
    await s.evalJs('localStorage.clear()');
    await s.open(old.url, '.masthead h1');
    must((await at()) === baseUrl, 'a browser with nothing saved must land on the new address', await at());
    await s.open(`${old.url}?embed=1`, '.masthead h1');
    must((await at()) === `${baseUrl}?embed=1` && (await json(s, `document.documentElement.classList.contains('embed')`)), 'the frame’s parameter must come along', await at());
    await s.open(`${old.url}courses.html?embed=1#CSE-60641`, '.all-courses table.course-rules');
    const rules = new URL(await at());
    must(rules.href.startsWith(`${baseUrl}courses.html?`) && rules.searchParams.get('embed') === '1' && rules.hash === '#CSE-60641', 'a link to one course must arrive at it', rules.href);
    for (const [name, to, says] of [['courses', `${baseUrl}courses.html`, 'The course rules page is now at '], ['index', baseUrl, 'The degree simulation tool is now at ']]) {
      await s.open(`${old.url}host-${name}.html`, 'iframe');
      await s.waitFor(`document.querySelector('iframe').contentDocument?.querySelector('[data-key="open"]')`);
      await s.settle?.(600);
      const inFrame = await json(s, `(() => { const f = document.querySelector('iframe').contentDocument; const a = f.querySelector('[data-key="open"]'); return { at: f.location.pathname, text: f.querySelector('#moved').innerText.replace(/\\s+/g, ' '), href: a.href, target: a.target, keys: f.querySelectorAll('[data-key]').length }; })()`);
      must(inFrame.at === `/${name}.html` && inFrame.text.startsWith(`This page has moved ${says}`) && inFrame.href === to && inFrame.target === '_top' && inFrame.keys === 1, 'a frame must say where the page went and open it in the whole window', inFrame);
    }
    console.log('  old address, nothing saved: straight on to the new one, ?embed=1 and #CSE-60641 kept; in a frame it says where the page went, with one button');

    // ---- the student who came looking and has nothing here
    await s.open(looking, '#moved h1');
    const none = await card(s);
    must(/No record of yours is saved in this browser\. .* If you used it inside the department’s website, open that page instead: it shows your record if it is there\./.test(none.text) && none.buttons.join() === 'host,open' && none.open === baseUrl, 'a student with nothing here must be told so', none);
    await s.open(`${old.url}some/old/path`, '#moved h1');
    must(/The degree simulation tool is now at/.test((await card(s)).text), 'an unknown path must say where the tool is', await card(s));

    // ---- the department's two pages (WordPress): straight on when there is nothing to save
    await s.open(`${old.url}csedept/courses-and-rules/`, '.all-courses table.course-rules');
    must((await at()) === `${baseUrl}courses.html`, 'the department’s course page must send the visitor on', await at());
    await s.open(`${old.url}csedept/degree-requirement-self-checking/`, '.masthead h1');
    must((await at()) === baseUrl, 'the department’s self-check page must send the visitor on, out of the frame', await at());
    await s.open(`${old.url}silent/csedept/`, '.masthead h1'); // the frame never answers: on after 5 seconds, never a blank page for good
    must((await at()) === baseUrl, 'without an answer the department’s page must go on by itself', await at());

    // ---- a record: saved to a file here, loaded there, the same record
    const record = exampleRecord('phd');
    await s.open(looking, '#moved h1');
    await store(s, { [RECORD]: JSON.stringify(record) });
    await s.open(old.url, '#moved ol');
    const mine = await card(s);
    must(mine.heading === 'This page has moved' && /Your record is still saved in this browser, but the new page cannot see it\./.test(mine.text), 'the page must say the record is still here', mine);
    must(mine.buttons.join() === 'save.record,open,delete.ask' && mine.open === baseUrl && !mine.wide, 'the page must offer to save, open and delete', mine);
    await checkAxe(s, 'page at the old address');
    await s.shot('old-address-record');
    const file = await savedFile(s, 'save.record');
    must(/^cse-degree-audit-phd-\d{4}-\d{2}-\d{2}\.json$/.test(file.name) && file.status === 'Saved. Now open the new page.', 'the file must be named and the student told', file);

    await s.evalJs(`document.querySelector('[data-key="open"]').click()`);
    await s.waitFor(`location.href === ${JSON.stringify(baseUrl)} && document.querySelector('.masthead h1')`, 60000);
    await s.open(`${baseUrl}courses.html`, '.all-courses table.course-rules'); // …and past the opening notice, which open() answers
    await s.open(baseUrl);
    const note = await json(s, `{ text: document.querySelector('[data-key="moved.note"]')?.textContent ?? null, href: document.querySelector('[data-key="moved.note"] a')?.href ?? null }`);
    must(/^Used this tool before [A-Z][a-z]+ \d{1,2}, 20\d\d\? Your record is still in the browser you used, at the old address\. Open the old address there, save your record to a file, then choose “Load a file” here\.$/.test(note.text ?? ''), 'an empty page must say where the record is', note);
    must(note.href === 'https://tjungnd.github.io/ND-CSE-Degree-Requirement-Progress-Simulation/?my-record=1', 'the note must link to the old address', note);
    await s.shotElement?.('moved-note', '.masthead');

    const path = runFile(file.name);
    writeFileSync(path, file.text);
    await s.setFileInput('[data-key="save.fileinput"]', path);
    await s.waitFor(`document.querySelectorAll('#coursework table.courses tr').length > ${record.courses.length}`);
    const loaded = JSON.parse(await s.evalJs(`localStorage.getItem('${RECORD}')`));
    const told = (r) => JSON.stringify([r.program, r.entryTerm, r.gpa, r.priorMs, r.background, r.milestones, r.courses.map((c) => [c.courseId, c.title, c.credits, c.term, c.grade])]);
    must(told(loaded) === told(record), 'the record on the new page must be the one saved at the old address', { loaded: told(loaded), record: told(record) });
    must((await json(s, `document.querySelector('[data-key="moved.note"]')`)) === null, 'the note must be gone once there is a record', null);
    console.log(`  old address, a record: ${file.name} loads on the new page as the same ${record.courses.length} courses; the note there is gone after it`);

    // ---- the department's page again: a record saved in its frame stays within reach
    await s.open(looking, '#moved h1');
    await store(s, { [RECORD]: JSON.stringify(record) });
    await s.open(`${old.url}csedept/degree-requirement-self-checking/`, 'iframe');
    await s.waitFor(`document.documentElement.style.visibility === '' && document.querySelector('iframe').contentDocument?.querySelector('#moved ol')`);
    await s.settle?.(1800); // longer than a frame's own fallback: nothing may move on
    const framedCard = await json(
      s,
      `(() => { const f = document.querySelector('iframe').contentDocument; const a = f.querySelector('[data-key="open"]'); return { at: location.pathname, buttons: [...f.querySelectorAll('[data-key]')].map((b) => b.dataset.key), open: a.href, target: a.target }; })()`,
    );
    must(framedCard.at === '/csedept/degree-requirement-self-checking/' && framedCard.buttons.join() === 'save.record,open,delete.ask', 'a record saved in the frame must be offered there', framedCard);
    must(framedCard.open === baseUrl && framedCard.target === '_top', 'the new page must open in the whole window', framedCard);
    console.log('  the department’s pages: straight on with nothing saved, and after 5 seconds without an answer; a record in the frame is offered first');

    // ---- a simulation and a record that could not be read, at phone width
    await s.open(looking, '#moved h1');
    must((await card(s)).buttons.includes('save.record'), 'saving must delete nothing', await card(s));
    const term = { season: 'spring', year: record.entryTerm.year + 3 };
    await store(s, { [RECORD]: JSON.stringify(record), [SIMULATION]: JSON.stringify({ term, student: record }), [UNREADABLE]: '{"cut off' });
    await s.setViewport({ width: 390, height: 844, mobile: true, settleMs: 200 });
    await s.open(old.url, '#moved ol');
    const all = await card(s);
    must(all.buttons.join() === 'save.record,open,save.simulation,save.unreadable.0,delete.ask' && !all.wide, 'everything kept here must be offered, within a phone’s width', all);
    await checkAxe(s, 'page at the old address, with everything it can hold');
    await s.shot('old-address-phone');
    const unread = await savedFile(s, 'save.unreadable.0');
    must(unread.text === '{"cut off', 'a record that could not be read must be handed over as it was stored', unread);
    const plan = await savedFile(s, 'save.simulation');
    await s.setViewport({ width: 1400, height: 1900 });
    await s.open(baseUrl);
    const planPath = runFile(plan.name);
    writeFileSync(planPath, plan.text);
    await s.setFileInput('[data-key="save.fileinput"]', planPath);
    await s.waitFor(`document.documentElement.classList.contains('simulation')`);
    must((await json(s, `JSON.parse(localStorage.getItem('${SIMULATION}')).term`)).year === term.year, 'the simulation must open in its own semester', plan.name);
    await s.evalJs('localStorage.clear()');
    console.log('  old address, a simulation and an unreadable record too: each saved as its own file; the simulation opens on the new page');

    // ---- only a simulation, or only a record that could not be read
    await s.open(looking, '#moved h1');
    await store(s, { [SIMULATION]: JSON.stringify({ term, student: record }) });
    await s.open(old.url, '#moved ol');
    const planOnly = await card(s);
    must(/Your simulation is still saved in this browser, but the new page cannot see it\. To bring it along: Save your simulation to a file\./.test(planOnly.text) && planOnly.buttons.join() === 'save.simulation,open,delete.ask', 'a simulation on its own must be offered as one', planOnly);
    await store(s, { [RECORD]: '{"cut off' });
    await s.open(old.url, '#remove');
    const unreadOnly = await card(s);
    must(/A record this page could not read is kept here\./.test(unreadOnly.text) && unreadOnly.buttons.join() === 'open,save.unreadable.0,delete.ask', 'a record that cannot be read must be offered on its own', unreadOnly);
    await store(s, { [RECORD]: JSON.stringify(record) });

    // ---- deleting: asked twice, everything gone, nothing else touched
    await s.open(looking, '#moved h1');
    await s.evalJs(`localStorage.setItem('another-page', 'kept'); document.querySelector('[data-key="delete.ask"]').click()`);
    const asked = await card(s);
    must(/Delete it\? This cannot be undone\./.test(asked.text) && asked.focus === 'delete.keep', 'deleting must ask first, with “Keep it” in focus', asked);
    await s.evalJs(`document.querySelector('[data-key="delete.keep"]').click()`);
    must((await card(s)).focus === 'delete.ask' && (await json(s, `localStorage.getItem('${RECORD}') !== null`)), '“Keep it” must keep it', await card(s));
    await s.evalJs(`document.querySelector('[data-key="delete.ask"]').click(); document.querySelector('[data-key="delete.yes"]').click()`);
    const gone = await card(s);
    must(gone.status === 'Deleted. Nothing you entered is saved at this address any more.' && gone.buttons.join() === 'open' && gone.focus === 'open', 'the page must say it is deleted', gone);
    must((await json(s, 'Object.keys(localStorage)')).join() === 'another-page', 'only the tool’s own record may be deleted', await json(s, 'Object.keys(localStorage)'));
    await s.evalJs('localStorage.clear()');
    await s.open(old.url, '.masthead h1');
    must((await at()) === baseUrl, 'with the record gone, the old address goes straight on', await at());
    console.log('  old address, deleting: asked twice, “Keep it” keeps it, then only the tool’s own entries are gone');
  } finally {
    old.close();
  }
}
