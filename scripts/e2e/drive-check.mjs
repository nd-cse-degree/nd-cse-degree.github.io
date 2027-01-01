// E2E: the check of a request email (DGS 2026-12-29: "Build it"; check.html).
//
// The true round trip, in each engine: the app imports invented transcripts and its own
// button copies the request; an email file holding that message and those PDFs is opened
// on the page, which must find no difference. Then what a student could change: a grade
// with the app's marks erased, a word below the line, a course taken off. The emails are
// written here, in the shape a mail program gives them; none is real.
import { readFileSync, writeFileSync } from 'node:fs';
import { basename } from 'node:path';
import { parseCsv, serializeCsv } from '../../src/data/csv.ts';
import { checkAxe, checkNamesHoldLabels, checkPhone, checkWide, checkWordsKeptWhole } from './drive-a11y.mjs';
import { clipboard } from './drive-app.mjs';
import { runFile } from './example-record.mjs';

const RECORD = 'cse-degree-audit/v1/student';

/** RFC 2045: 76 characters a line, everything but plain ASCII as =XX. */
function quotedPrintable(text) {
  const signs = [...Buffer.from(text.replace(/\r?\n/g, '\n'), 'utf8')].map((b) => (b === 10 ? '\r\n' : (b >= 33 && b <= 126 && b !== 61) || b === 32 ? String.fromCharCode(b) : `=${b.toString(16).toUpperCase().padStart(2, '0')}`));
  let line = '';
  let out = '';
  for (const s of signs) {
    if (s === '\r\n') {
      out += `${line.replace(/ $/, '=20')}\r\n`;
      line = '';
      continue;
    }
    if (line.length + s.length > 75) {
      out += `${line}=\r\n`;
      line = '';
    }
    line += s;
  }
  return out + line;
}

/** An email file as a mail program saves it: the message in plain text and in HTML, a
 * signature under it with its logo, then the attachments. */
export function writeEmail(name, { subject = 'Course review request', text, html, files = [] }) {
  const part = (boundary, headers, body) => `--${boundary}\r\n${headers.join('\r\n')}\r\n\r\n${body}\r\n`;
  const base64 = (bytes) => bytes.toString('base64').replace(/.{76}/g, '$&\r\n');
  const signed = html && `<div dir="ltr">${html}<br clear="all"><div class="gmail_signature">Invented Student<br><img src="cid:logo-1" alt="logo"></div></div>`;
  const words =
    part('in-0001', ['Content-Type: text/plain; charset="UTF-8"', 'Content-Transfer-Encoding: quoted-printable'], quotedPrintable(`${text}\n--\nInvented Student\n`)) +
    (html ? part('in-0001', ['Content-Type: text/html; charset="UTF-8"', 'Content-Transfer-Encoding: quoted-printable'], quotedPrintable(signed)) : '') +
    '--in-0001--\r\n';
  const email = [
    'MIME-Version: 1.0',
    'Date: Tue, 29 Dec 2026 09:30:00 -0500',
    `Subject: =?UTF-8?B?${Buffer.from(subject, 'utf8').toString('base64')}?=`,
    'From: Invented Student <student@example.edu>',
    'To: dgs@example.edu',
    'Content-Type: multipart/mixed; boundary="out-0001"',
    '',
    `--out-0001\r\nContent-Type: multipart/alternative; boundary="in-0001"\r\n\r\n${words}`,
  ].join('\r\n');
  const logo = html ? part('out-0001', ['Content-Type: image/png; name="logo.png"', 'Content-Disposition: inline; filename="logo.png"', 'Content-Transfer-Encoding: base64', 'Content-ID: <logo-1>'], base64(Buffer.from('invented logo'))) : '';
  const attached = files.map((f) => part('out-0001', [`Content-Type: application/pdf; name="${basename(f)}"`, `Content-Disposition: attachment; filename="${basename(f)}"`, 'Content-Transfer-Encoding: base64'], base64(readFileSync(f)))).join('');
  const path = runFile(name);
  writeFileSync(path, `${email}${logo}${attached}--out-0001--\r\n`, 'latin1');
  return path;
}

/** That email forwarded as an attachment: an email of the reader's own, which carries it as a file. */
function writeForwarded(name, path) {
  const head = ['MIME-Version: 1.0', 'Date: Wed, 30 Dec 2026 08:00:00 -0500', 'Subject: Fwd: Course review request', 'From: Invented Director <dgs@example.edu>', 'To: dgs@example.edu', 'Content-Type: multipart/mixed; boundary="fwd-0001"'];
  const own = ['Content-Type: text/html; charset="UTF-8"', '', '<div>Forwarded</div>'];
  const file = ['Content-Type: message/rfc822; name="Course review request.eml"', 'Content-Disposition: attachment; filename="Course review request.eml"', 'Content-Transfer-Encoding: base64', '', readFileSync(path).toString('base64').replace(/.{76}/g, '$&\r\n')];
  const out = runFile(name);
  writeFileSync(out, [...head, '', '--fwd-0001', ...own, '--fwd-0001', ...file, '--fwd-0001--', ''].join('\r\n'), 'latin1');
  return out;
}

/** What the page says of the open email. */
const reading = async (s) =>
  JSON.parse(
    await s.evalJs(`JSON.stringify((() => {
      // Safari's engine gives the hidden words for screen readers without the space after them.
      const text = (e) => (e?.innerText ?? '').replace(/\\s+/g, ' ').replace(/(Fine|Look at this|To check by eye):(?! )/g, '$1: ').trim();
      const all = (sel) => [...document.querySelectorAll(sel)];
      return {
        verdict: text(document.getElementById('verdict')),
        focused: document.activeElement?.id === 'verdict',
        email: text(document.querySelector('.check-email')),
        findings: all('.check-findings li').map((l) => (l.querySelector('.check-mark').classList.contains('ok') ? 'ok ' : l.querySelector('.check-mark').classList.contains('bad') ? 'bad ' : 'ask ') + text(l).replace(/^(Fine|Look at this|To check by eye): /, '')),
        look: all('.check-card > .table-scroll .check-table tbody tr').map((r) => [...r.cells].map(text)),
        folds: all('.check-fold').map((f) => (f.open ? 'open ' : 'shut ') + text(f.querySelector('summary'))),
        files: all('.check-files li').map(text),
        missing: text(document.querySelector('.check-missing')),
        status: text(document.querySelector('.check-status')),
      };
    })())`),
  );

/** Opens a file on the page and waits until it has been read. */
async function check(s, path, timeout = 30000) {
  await s.evalJs(`document.getElementById('verdict')?.setAttribute('data-old', '')`);
  await s.setFileInput('#check-files', path);
  await s.waitFor(`(() => { const v = document.getElementById('verdict'); const said = document.querySelector('.check-status').textContent; return !/^Reading/.test(said) && ((v && !v.hasAttribute('data-old')) || said !== ''); })()`, timeout);
  await s.settle(100);
  return reading(s);
}

/** The message a request button copies, both copies of it. */
async function copyRequest(s, selector = '[data-key="review.copy"]') {
  await s.evalJs(clipboard(true));
  await s.evalJs(`document.querySelector(${JSON.stringify(selector)}).click()`);
  await s.waitFor(`document.querySelector('dialog.copy-check[open]')`);
  const message = JSON.parse(await s.evalJs(`JSON.stringify({ text: window.__copied['text/plain'], html: window.__copied['text/html'] })`));
  await s.evalJs(`document.querySelector('dialog.copy-check').close()`);
  return message;
}

/** The two invented transcripts in the app: Notre Dame's, and a finished master's. */
async function importBoth(s, baseUrl, pdfs, nd = pdfs.nd) {
  await openCheck(s, baseUrl); // a page of the site first: a new tab has no storage in Safari's engine and Firefox
  await s.evalJs(`localStorage.clear()`);
  await s.open(baseUrl, '.transcript-upload');
  for (const [input, file, add, added] of [
    ['.transcript-upload input[type=file]', nd, 'preview.add', 'import.nd.remove'],
    ['.external-file-masters', pdfs.external, 'ext.preview.add', 'ext.remove.masters'],
  ]) {
    await s.setFileInput(input, file);
    await s.waitFor(`document.querySelector('[data-key="${add}"]')`, 30000);
    await s.evalJs(`document.querySelector('[data-key="${add}"]').click()`);
    await s.waitFor(`document.querySelector('[data-key="${added}"]')`, 10000);
    await s.settle(300);
  }
}

const same = (what, got, want) => {
  if (JSON.stringify(got) !== JSON.stringify(want)) throw new Error(`request check, ${what}:\n   got ${JSON.stringify(got)}\n  want ${JSON.stringify(want)}`);
};
const openCheck = async (s, baseUrl) => s.open(new URL('check.html', baseUrl).href, '.check-drop');

/** The review request of an honest record, and of one whose grade and credits were
 * changed behind the app's back. */
export async function copyBoth(s, baseUrl, pdfs) {
  await importBoth(s, baseUrl, pdfs);
  const honest = await copyRequest(s);
  if (!/\nCheck code: [0-9a-f]{8}\n$/.test(honest.text)) throw new Error('a request ends with its check code: ' + honest.text.slice(-300));
  // A grade and a credit changed in the browser's own storage, where no mark is left.
  await s.evalJs(`(() => {
    const box = JSON.parse(localStorage.getItem('${RECORD}'));
    const mine = (box.student ?? box).courses.filter((c) => c.institution === 'Purdue University');
    mine[0].grade = mine[0].grade === 'A' ? 'A-' : 'A';
    mine[1].credits = 4;
    localStorage.setItem('${RECORD}', JSON.stringify(box));
  })()`);
  await s.open(baseUrl, '.transcript-upload');
  const secret = await copyRequest(s);
  if (/changed by me/.test(secret.text)) throw new Error('the change was meant to leave no mark');
  return { honest, secret };
}

/** Imported, copied, sent, checked: nothing to look at. Then the same with changes. */
async function checkRoundTrip(s, baseUrl, pdfs, { honest, secret }) {
  const kept = await s.evalJs(`localStorage.getItem('${RECORD}')`);

  await openCheck(s, baseUrl);
  const before = await s.evalJs(`JSON.stringify([{ ...localStorage }, { ...sessionStorage }])`);
  const both = [pdfs.nd, pdfs.external];
  const good = await check(s, writeEmail('honest.eml', { ...honest, files: both }));
  console.log('  an honest request:', JSON.stringify(good));
  same('an honest request', { verdict: good.verdict, look: good.look, marks: good.findings.map((f) => f.split(' ')[0]), missing: good.missing, status: good.status }, { verdict: 'No differences found', look: [], marks: good.findings.map(() => 'ok'), missing: '', status: '' });
  if (!good.focused) throw new Error('the verdict takes the focus, so that a screen reader reads it');
  if (good.findings[0] !== 'ok “Do not modify” part: Not changed.' || !good.findings.some((f) => /^ok Courses: All \d+ match the transcripts\.$/.test(f))) throw new Error('what the page says of an honest request: ' + JSON.stringify(good.findings));
  same('the files, without the logo of the signature', good.files, ['nd-transcript.pdf: Notre Dame, 9 courses', 'external-transcript.pdf: Purdue University, 3 courses']);
  // Whose email it is, and when it was sent, in the reader's own time.
  same('whose email it is', good.email, `Course review request Invented Student <student@example.edu> ${new Date('2026-12-29T09:30:00-05:00').toLocaleString('en-US', { dateStyle: 'long', timeStyle: 'short' }).replace(/\s+/g, ' ')}`);
  await s.shot('request-check-same');

  // The same email forwarded as an attachment: the same answer, and the student's email, not the reader's.
  same('an email forwarded as an attachment', await check(s, writeForwarded('forwarded.eml', runFile('honest.eml'))), good);
  // Requests copied on December 29 and 30, 2026 say more after the code (writeEmail puts a signature right behind it).
  const longer = honest.html.replace(/(Check code: [0-9a-f]{8})/, '$1 (shows whether this part was changed)');
  if (longer === honest.html) throw new Error('the message has its check code');
  same('the last line of the first two days', await check(s, writeEmail('longer-line.eml', { ...honest, html: longer, files: both })), good);

  const changed = await check(s, writeEmail('secret.eml', { ...secret, files: both }));
  console.log('  a grade and a credit changed without a mark:', JSON.stringify(changed.look));
  if (changed.verdict !== '2 things to look at' || changed.look.length !== 2 || changed.findings[0] !== 'ok “Do not modify” part: Not changed.' || !changed.look.some((r) => /^Grade: A-$/.test(r[1]) && /^Grade: A$/.test(r[2])) || !changed.look.some((r) => /^Credits: 4$/.test(r[1]) && /^Credits: 3$/.test(r[2]))) throw new Error('a change the marks do not show is found on the transcript: ' + JSON.stringify(changed));
  await s.shot('request-check-differs');

  // One word below the line, in the email itself; then a course taken off.
  const edited = { text: honest.text, html: honest.html.replace(/(\(DO NOT MODIFY[\s\S]*?)imported/, '$1verified') };
  if (edited.html === honest.html) throw new Error('nothing was changed below the line');
  const word = await check(s, writeEmail('edited.eml', { ...edited, files: both }));
  same('one word changed below the line', word.findings[0], 'bad “Do not modify” part: Changed after the app copied it.');
  if (word.verdict !== '1 thing to look at') throw new Error('one changed word is one thing to look at: ' + word.verdict);

  // A list added below the code changes no word above it: the page says that it did not compare it.
  const extra = '<table><tr><th>Course</th><th>Title</th><th>Credits</th><th>Grade</th><th>Term</th></tr><tr><td>CS 79900</td><td>Invented Extra</td><td>3</td><td>A</td><td>Fall 2024</td></tr></table>';
  const added = await check(s, writeEmail('added.eml', { ...honest, html: honest.html + extra, files: both }));
  same('a course list below the code', [added.verdict, added.findings.filter((f) => !f.startsWith('ok '))], ['1 thing to look at', ['ask Another course list: It stands outside the “do not modify” part, so it was not compared.']]);

  // The other copy, pasted as plain text: the same answer, and no verdict on what a mail program rewrote.
  const plain = await check(s, writeEmail('plain.eml', { text: honest.text, files: both }));
  same('the plain copy', [plain.verdict, plain.findings.length], ['No differences found', good.findings.length]);
  const rewritten = await check(s, writeEmail('plain-edited.eml', { text: honest.text.replace(/imported/g, 'verified'), files: both }));
  same('a plain copy that was rewritten', rewritten.findings[0], 'ask “Do not modify” part: Cannot tell: the email came as plain text, which a mail program may have rewritten.');

  // An email copied before there was a code; then the PDFs apart, one by one.
  const old = await check(s, writeEmail('old.eml', { ...honest, html: honest.html.replace(/<p[^>]*>Check code: [^<]*<\/p>/, '') }));
  if (!/^ask “Do not modify” part: Cannot tell: this email has no check code\./.test(old.findings[0])) throw new Error('an email without a code: ' + JSON.stringify(old.findings));
  same('an email without a PDF', [old.verdict, old.missing, old.files], ['No transcript to compare with yet', 'No PDF was found inside this email. Drop the transcripts here too.', []]);
  const one = await check(s, pdfs.nd);
  if (!one.look.some((r) => /^No Purdue University transcript here\.$/.test(r[2]))) throw new Error('a course whose transcript is missing: ' + JSON.stringify(one.look));
  const two = await check(s, pdfs.external);
  same('the PDFs dropped after the email', [two.look, two.files.length, two.missing], [[], 2, '']);
  same('the same PDF again', (await check(s, pdfs.external)).files.length, 2);

  // The page keeps nothing, and the student's record in the same browser is as it was.
  same('nothing saved', [await s.evalJs(`JSON.stringify([{ ...localStorage }, { ...sessionStorage }])`), await s.evalJs(`localStorage.getItem('${RECORD}')`)], [before, kept]);
  const asked = JSON.parse(await s.evalJs(`JSON.stringify(performance.getEntriesByType('resource').map((r) => new URL(r.name)).filter((u) => u.origin !== location.origin && !/^(docs\\.google\\.com|.*\\.googleusercontent\\.com)$/.test(u.hostname) && u.protocol !== 'blob:' && u.protocol !== 'data:').map((u) => u.href))`));
  same('nothing asked of another server but the course rules', asked, []);
}

/** A request to the Grad Admin, which also states the GPA and when the program began.
 * Chrome only (the Fetch domain): the page is served the committed snapshot with the
 * invented master's courses approved for transfer, which the live sheet does not list. */
async function checkGradAdminRequest(s, baseUrl, pdfs) {
  if (typeof s.serveSheetTabs !== 'function') return;
  const urls = JSON.parse(readFileSync(new URL('../../data/sheet-urls.json', import.meta.url), 'utf8'));
  const snapshot = JSON.parse(readFileSync(new URL('../../data/snapshot.json', import.meta.url), 'utf8')).csv;
  const gidOf = (tab) => /gid=([0-9]+)/.exec(urls[tab] ?? '')?.[1];
  const [head, ...rows] = parseCsv(snapshot.external);
  const approved = [['CS 50300', 'Operating Systems'], ['CS 59000', 'Special Topics in Systems'], ['CS 58000', 'Algorithm Design']].map(([course_id, course_title]) => ({ university: 'Purdue University', course_id, course_title, satisfies_core_area: 'none', transferable_PhD: 'yes', transferable_MSCSE: 'yes', decided_on: '12/1/2026 10:00:00 by netid@nd.edu' }));
  const external = serializeCsv([head, ...rows, ...approved.map((r) => head.map((h) => r[h] ?? ''))]);
  const restore = await s.serveSheetTabs(Object.fromEntries(Object.entries({ ...snapshot, external }).filter(([tab]) => gidOf(tab)).map(([tab, csv]) => [gidOf(tab), csv])));
  try {
    await importBoth(s, baseUrl, pdfs, pdfs.ndInsideNd);
    // The invented master's came after a bachelor's of Spring 2023: graduate work, so it can transfer.
    await s.evalJs(`(() => {
      const box = JSON.parse(localStorage.getItem('${RECORD}'));
      (box.student ?? box).bachelorsAwarded = { season: 'spring', year: 2023 };
      localStorage.setItem('${RECORD}', JSON.stringify(box));
    })()`);
    await s.open(baseUrl, '.transcript-upload');
    const transfer = await copyRequest(s, '[data-key="gradadmin.transfer"]');
    await openCheck(s, baseUrl);
    const files = [pdfs.ndInsideNd, pdfs.external];
    const good = await check(s, writeEmail('transfer.eml', { ...transfer, subject: 'Credit transfer request', files }));
    console.log('  a credit transfer request:', JSON.stringify([good.verdict, good.findings, good.look]));
    same('a credit transfer request', [good.verdict, good.findings], ['No differences found', ['ok “Do not modify” part: Not changed.', 'ok Courses: All 3 match the transcripts.', 'ok GPA: 4.00, as on the transcript.', 'ok Program start: Fall 2025, as on the transcript.']]);
    const without = await check(s, writeEmail('transfer-without.eml', { ...transfer, files: [pdfs.external] }));
    same('its GPA and its start without the transcript that shows them', [without.verdict, without.findings.slice(-1)], ['1 thing to look at', ['ask GPA and program start: Not compared: no Notre Dame transcript here.']]);
    const edited = transfer.html.replace(/GPA: 4\.00/, 'GPA: 3.90').replace(/(\(DO NOT MODIFY[\s\S]*?entered )Fall 2025/, '$1Spring 2025');
    const other = await check(s, writeEmail('transfer-edited.eml', { ...transfer, html: edited, files }));
    same('its GPA and its start changed', [other.verdict, other.findings[0], other.findings.slice(-2)], ['3 things to look at', 'bad “Do not modify” part: Changed after the app copied it.', ['bad GPA: 3.90 in the email, 4.00 on the transcript.', 'ask Program start: Spring 2025 in the email. The transcript looks like Fall 2025.']]);
  } finally {
    await restore();
  }
}

/** What is no request, no transcript, or no file the page can read. */
async function checkOtherFiles(s, baseUrl, pdfs, { honest }) {
  await openCheck(s, baseUrl);
  const text = runFile('notes.txt');
  writeFileSync(text, 'Invented notes, not an email.\n');
  same('a file that is neither', (await check(s, text)).status, '“notes.txt” is neither an email file (.eml) nor a PDF.');
  // PDFs before their email wait for it.
  same('a PDF alone', (await check(s, pdfs.nd)).status, '1 PDF ready. Now drop the email.');
  const joined = await check(s, writeEmail('without.eml', { ...honest, files: [pdfs.external] }));
  same('…and its email after it', [joined.verdict, joined.files.length], ['No differences found', 2]);
  const letter = await check(s, writeEmail('letter.eml', { subject: 'A question', text: 'Dear Professor, may I ask a question?', files: [pdfs.nd] }));
  same('an email that is no request', letter.verdict, 'No request found in this email');
  const others = await check(s, writeEmail('others.eml', { ...honest, files: [pdfs.nd, pdfs.external, pdfs.password, pdfs.outline] }));
  // The locked one was not read, so nothing is called fine; a syllabus is no transcript.
  same('a PDF nobody read is something to look at', [others.verdict, others.findings.at(-1)], ['1 thing to look at', 'ask Files: 1 PDF was not read. See “Files in this check” below.']);
  same('a locked PDF, and one with no courses', others.files.slice(2), ['password-transcript.pdf needs a password to open, so it was not read.', 'course-outline.pdf: no course found. If it is a scanned transcript, its pictures can be read; that takes about a minute. Read the scan']);

  // Another student's email that the page fails to read: the result before it is gone.
  await s.evalJs(`Object.defineProperty(HTMLTemplateElement.prototype, 'innerHTML', { configurable: true, set() { throw new Error('e2e: one message made unreadable'); } }); true`);
  await s.setFileInput('#check-files', writeEmail('unreadable.eml', { ...honest, files: [pdfs.nd] }));
  await s.waitFor(`/could not be read/.test(document.querySelector('.check-status').textContent)`, 10000);
  same('an email that cannot be read', await s.evalJs(`JSON.stringify([document.querySelector('.check-status').textContent, document.querySelector('.check-result').childElementCount])`), JSON.stringify(['“unreadable.eml” could not be read.', 0]));
  await s.evalJs(`delete HTMLTemplateElement.prototype.innerHTML`);
  // A file that is no email leaves the open one as it was.
  await check(s, writeEmail('honest-again.eml', { ...honest, files: [pdfs.nd, pdfs.external] }));
  same('a wrong file after an email', [(await check(s, text)).status, (await reading(s)).verdict], ['“notes.txt” is neither an email file (.eml) nor a PDF.', 'No differences found']);

  // Dropped anywhere on the page, several at once.
  await openCheck(s, baseUrl);
  const bytes = (path) => JSON.stringify([basename(path), readFileSync(path).toString('base64')]);
  await s.evalJs(`(() => {
    const files = [${bytes(writeEmail('dropped.eml', { ...honest }))}, ${bytes(pdfs.nd)}, ${bytes(pdfs.external)}].map(([name, b]) => new File([Uint8Array.from(atob(b), (c) => c.charCodeAt(0))], name));
    const data = { types: ['Files'], files };
    const send = (type) => { const e = new Event(type, { bubbles: true, cancelable: true }); Object.defineProperty(e, 'dataTransfer', { value: data }); document.querySelector('footer').dispatchEvent(e); return e.defaultPrevented; };
    window.__drop = { over: send('dragover'), lit: document.querySelector('.check-drop').classList.contains('over'), dropped: send('drop'), after: document.querySelector('.check-drop').classList.contains('over') };
  })()`);
  await s.waitFor(`document.getElementById('verdict')`, 30000);
  same('dropped beside the zone', [await s.evalJs(`JSON.stringify(window.__drop)`), (await reading(s)).verdict], [JSON.stringify({ over: true, lit: true, dropped: true, after: false }), 'No differences found']);

  // A mail app might hand over a link, the selected raw source, or a MIME
  // message. A link must never navigate or leave the previous verdict showing.
  const drop = (kind, contents) => s.evalJs(`(() => {
    const e = new Event('drop', { bubbles: true, cancelable: true });
    Object.defineProperty(e, 'dataTransfer', { value: { types: [${JSON.stringify(kind)}], files: [], getData: (type) => type === ${JSON.stringify(kind)} ? ${JSON.stringify(contents)} : '' } });
    document.querySelector('footer').dispatchEvent(e);
    return e.defaultPrevented;
  })()`);
  for (const kind of ['text/uri-list', 'text/plain']) {
    same('a link is intercepted', await drop(kind, 'https://example.edu/mail/invented'), true);
    await s.waitFor(`document.querySelector('.check-status').textContent.includes('full email')`, 5000);
    same('no previous result or private URL', await s.evalJs(`!document.querySelector('.check-result').childElementCount && !document.body.innerText.includes('/mail/invented')`), true);
  }
  const trap = '<style>body{display:none}</style><script>window.__ranMail=true</script><img src="https://example.invalid/mail-image"><iframe src="https://example.invalid/mail-frame"></iframe>';
  const source = readFileSync(writeEmail('source.eml', { ...honest, html: honest.html + trap, subject: 'Raw source test', files: [pdfs.nd, pdfs.external] }), 'utf8');
  for (const kind of ['text/plain', 'message/rfc822']) {
    same('the drop opens the source', await drop(kind, source.replace(/\r\n/g, '\n')), true);
    await s.waitFor(`document.getElementById('verdict')`, 30000);
    const opened = await reading(s);
    same('the source includes both transcripts', [opened.email.startsWith('Raw source test'), opened.verdict, opened.files.length], [true, 'No differences found', 2]);
    same('the email has no active content', await s.evalJs(`!window.__ranMail && !document.querySelector('.check-page iframe, .check-page img[src*="example.invalid"]')`), true);
    await s.evalJs(`document.querySelector('.check-clear').click()`);
    same('clear releases the result', await s.evalJs(`!document.querySelector('.check-result').childElementCount && document.querySelector('.check-clear').hidden && document.activeElement.id === 'check-files'`), true);
  }

  // The box for the raw source: a paste there, or anywhere else, is read like a drop,
  // and the box stays empty.
  const paste = (text, at = '#check-source') => s.evalJs(`(() => {
    const e = new Event('paste', { bubbles: true, cancelable: true });
    Object.defineProperty(e, 'clipboardData', { value: { files: [], getData: (type) => type === 'text/plain' ? ${JSON.stringify(text)} : '' } });
    document.querySelector(${JSON.stringify(at)}).dispatchEvent(e);
    return e.defaultPrevented;
  })()`);
  same('the box has a name', await s.evalJs(`document.querySelector('#check-source').labels[0].textContent`), 'Or paste the message’s raw source');
  same('a pasted link is intercepted', await paste('https://example.edu/mail/invented'), true);
  await s.waitFor(`document.querySelector('.check-status').textContent.includes('full email')`, 5000);
  for (const at of ['#check-source', 'footer']) {
    same('the paste opens the source', await paste(source.replace(/\r\n/g, '\n'), at), true);
    await s.waitFor(`document.getElementById('verdict')`, 30000);
    const opened = await reading(s);
    same(`pasted at ${at}`, [opened.email.startsWith('Raw source test'), opened.verdict, opened.files.length, await s.evalJs(`document.querySelector('#check-source').value`)], [true, 'No differences found', 2, '']);
    await s.evalJs(`document.querySelector('.check-clear').click()`);
  }
  // The same text dragged onto the box by the browser itself (Chrome's DevTools only).
  if (typeof s.serveSheetTabs === 'function') {
    const point = JSON.parse(await s.evalJs(`(() => { const b = document.querySelector('#check-source'); b.scrollIntoView({ block: 'center' }); const r = b.getBoundingClientRect(); return JSON.stringify({ x: r.x + r.width / 2, y: r.y + r.height / 2 }); })()`));
    const data = { items: [{ mimeType: 'text/plain', data: source.replace(/\r\n/g, '\n') }], dragOperationsMask: 1 };
    for (const type of ['dragEnter', 'dragOver', 'drop']) await s.send('Input.dispatchDragEvent', { type, ...point, data });
    await s.waitFor(`document.getElementById('verdict')`, 30000);
    same('text dragged onto the box', [(await reading(s)).verdict, await s.evalJs(`document.querySelector('#check-source').value`)], ['No differences found', '']);
  }
}

/** A scanned transcript: no text in it, so its pictures are read on request, and a
 * difference found there is one to check by eye. */
async function checkScan(s, baseUrl, pdfs, { honest }) {
  await openCheck(s, baseUrl);
  const found = await check(s, writeEmail('scan.eml', { ...honest, files: [pdfs.nd, pdfs.scanClean] }));
  if (!/no course found\. If it is a scanned transcript/.test(found.files[1])) throw new Error('a scan has a button that reads it: ' + JSON.stringify(found.files));
  if (found.findings.at(-1) !== 'ask Files: 1 PDF was not read. See “Files in this check” below.') throw new Error('a scan that was not read is something to look at: ' + JSON.stringify(found.findings));
  await s.evalJs(`document.getElementById('verdict').setAttribute('data-old', ''); [...document.querySelectorAll('.check-files button')].at(-1).click()`);
  await s.waitFor(`/%$/.test(document.querySelector('.check-status').textContent)`, 60000); // says how far it is
  await s.waitFor(`!document.getElementById('verdict').hasAttribute('data-old')`, 180000);
  await s.settle(100);
  const read = await reading(s);
  console.log('  a scan, read from its pictures:', JSON.stringify([read.verdict, read.files, read.look]));
  if (!/^external-transcript-scan-clean\.pdf: .*\d+ courses?, read from a scan$/.test(read.files[1]) || read.findings.some((f) => f.startsWith('bad Courses') || f.includes('Files:'))) throw new Error('what a scan shows is to be checked by eye, never “wrong”: ' + JSON.stringify(read));
}

/** Its looks: a computer, a phone, enlarged, at night; and by keyboard and screen reader. */
async function checkLooks(s, baseUrl, pdfs, { secret }) {
  await s.setViewport({ width: 1400, height: 1900 });
  // By its first address, which sends the browser on (check.html since DGS 2026-12-30).
  await s.open(new URL('request-check.html', baseUrl).href, '.check-drop');
  same('its first address', await s.evalJs(`location.pathname.split('/').pop()`), 'check.html');
  await s.shot('request-check-start');
  await checkAxe(s, 'request check (nothing open)');
  await check(s, writeEmail('looks.eml', { ...secret, files: [pdfs.nd, pdfs.external, pdfs.outline] }));
  await s.evalJs(`document.querySelectorAll('.check-fold').forEach((f) => { f.open = true; })`);
  await checkAxe(s, 'request check (an open request)');
  await checkNamesHoldLabels(s, 'request check');
  await checkWordsKeptWhole(s, 'request check', 'request-check', [1000, 390, 320]);
  await s.evalJs(`document.querySelectorAll('.check-fold').forEach((f) => { f.open = true; })`);
  const ready = `document.getElementById('verdict')`;
  for (const width of [320, 390, 820, 1000]) await checkPhone(s, `request-check-${width}`, ready, width);
  await checkWide(s, 'request-check', ready);
  await s.setViewport({ width: 1400, height: 1900 });
  await s.evalJs(`document.querySelector('[data-key="theme.dark"]').click()`);
  await s.settle(200);
  await s.shot('request-check-dark');
  await checkAxe(s, 'request check, night mode');
  await s.evalJs(`document.querySelector('[data-key="theme.auto"]').click()`);
  await s.settle();
}

export async function driveCheck(s, baseUrl, pdfs) {
  const requests = await copyBoth(s, baseUrl, pdfs);
  await checkRoundTrip(s, baseUrl, pdfs, requests);
  await checkGradAdminRequest(s, baseUrl, pdfs);
  await checkOtherFiles(s, baseUrl, pdfs, requests);
  await checkScan(s, baseUrl, pdfs, requests);
  await checkLooks(s, baseUrl, pdfs, requests);
  await s.evalJs(`localStorage.clear()`);
}
