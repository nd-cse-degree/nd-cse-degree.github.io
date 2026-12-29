// E2E: the transcript-upload flow — reject a non-ND PDF with the right message,
// preview + add the courses from an ND PDF, prefill the GPA. Then the
// external-transcripts card: upload another university's PDF into the Master's
// slot, correct/confirm the preview, and check the DGS-verdict lines (in the
// sandbox the ExternalCourses tab is unconfigured, so everything is honestly
// "not yet reviewed" and the copy-ready review request appears).
// `pdfs` is the name → path map run.mjs builds from tests/fixtures/.
import { copyFileSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parseCsv, serializeCsv } from '../../src/data/csv.ts';
import { STAMP_RE, copiedMessage, goOnWithout, hideForShot, recordCopies, showAfterShot } from './session-common.mjs';
import { runFile } from './example-record.mjs';
import { nextStepShown } from './drive-a11y.mjs';

// The English model an earlier build kept in IndexedDB (red-team RT-294):
// tesseract.js's idb-keyval database for the whole origin, a key with no
// version. Seeded with stand-in bytes, then looked for.
const SEED_OCR_MODEL = `new Promise((resolve, reject) => {
  const o = indexedDB.open('keyval-store');
  o.onupgradeneeded = () => o.result.createObjectStore('keyval');
  o.onerror = () => reject(o.error);
  o.onsuccess = () => {
    const db = o.result;
    const tx = db.transaction('keyval', 'readwrite');
    tx.objectStore('keyval').put(new Uint8Array([1, 2, 3, 4]), './eng.traineddata');
    tx.oncomplete = () => { db.close(); resolve(true); };
    tx.onerror = () => reject(tx.error);
  };
})`;
const OCR_MODEL_KEPT = `new Promise((resolve) => {
  const o = indexedDB.open('keyval-store');
  o.onupgradeneeded = () => o.transaction.abort();
  o.onerror = () => resolve(false);
  o.onsuccess = () => {
    const db = o.result;
    if (!db.objectStoreNames.contains('keyval')) { db.close(); resolve(false); return; }
    const g = db.transaction('keyval').objectStore('keyval').get('./eng.traineddata');
    g.onsuccess = () => { db.close(); resolve(g.result !== undefined); };
    g.onerror = () => { db.close(); resolve(false); };
  };
})`;

/** The opening dialog's Continue after a Reset, which asks for the transcripts
 * again (DGS 2026-12-27): what follows looks at results, so it goes on without
 * them, as `open` does. */
const CONTINUE_AFTER_RESET = `${goOnWithout()}; document.querySelector('.consent-overlay button.btn').click()`;

/** The connection drops while the student is choosing the file, so what the preview needs
 * cannot load, and is back at the second try (2026-12-24). The first says it could not read
 * the PDF; the second must preview it, with its own styles: Vite adds a stylesheet's <link>
 * once and lets a later import() pass without it, and a kept refusal failed every import
 * until the page was reloaded. Blocked through DevTools (Chrome and Opera only). */
async function checkLostConnection(s, baseUrl, ndPdf) {
  if (process.env.E2E_BROWSER && process.env.E2E_BROWSER !== 'chrome' && process.env.E2E_BROWSER !== 'opera') return;
  await s.open(baseUrl, '.transcript-upload'); // no import yet: nothing of it is loaded
  await s.send('Network.enable');
  await s.send('Network.setBlockedURLs', { urls: ['*style-preview-*'] });
  try {
    await s.setFileInput('.transcript-upload input[type=file]', ndPdf);
    await s.waitFor(`document.querySelector('.transcript-upload .import-error')`);
    if (await s.evalJs(`!!document.querySelector('.transcript-preview')`)) throw new Error('a preview without its styles was drawn');
  } finally {
    await s.send('Network.setBlockedURLs', { urls: [] });
  }
  await s.setFileInput('.transcript-upload input[type=file]', ndPdf);
  await s.waitFor(`document.querySelector('.transcript-preview') || document.querySelector('.transcript-upload .import-error') === null`);
  await s.waitFor(`document.querySelector('.transcript-preview')`);
  const border = await s.evalJs(`getComputedStyle(document.querySelector('.transcript-preview')).borderTopStyle`);
  if (border !== 'dashed') throw new Error('the preview after a lost connection has no styles of its own: border ' + border);
  await s.open(baseUrl, '.transcript-upload');
  console.log('  an import tried again after a lost connection: the preview, with its styles');
}

export async function driveTranscript(s, baseUrl, pdfs) {
  const { nd: ndPdf, other: otherPdf, external: externalPdf, externalUnofficial: externalUnofficialPdf, scan: scanPdf, banner: bannerPdf, watermarked: watermarkedPdf, combined: combinedPdf, ndUg: ndUgPdf, uc: ucPdf, ndOfficial: ndOfficialPdf, noLines: noLinesPdf, ndUgInProgress: ndUgInProgressPdf, ndInsideNd: ndInsideNdPdf, codeless: codelessPdf, codelessAcademicYear: codelessAcademicYearPdf, logoName: logoNamePdf, outline: outlinePdf, totalsMismatch: totalsMismatchPdf, unreadCells: unreadCellsPdf, scanClean: scanCleanPdf, panelScan: panelScanPdf, panelScanSealed: panelScanSealedPdf, gridScan: gridScanPdf, columnPairScan: columnPairScanPdf, scannerLayer: scannerLayerPdf, ndParchmentNew: ndParchmentNewPdf } = pdfs;
  await s.open(baseUrl, '.transcript-upload');
  await s.evalJs(`localStorage.clear()`);
  await s.open(baseUrl, '.transcript-upload');

  // 1) Non-ND transcript → rejection message, no preview.
  await s.setFileInput('.transcript-upload input[type=file]', otherPdf);
  // The rejection is a persistent inline message under the row (2026-09-05,
  // usability review item 6), not a vanishing toast — and it has focus.
  await s.waitFor(
    `document.querySelector('.transcript-upload .import-error')?.textContent.includes("Only ND's unofficial transcript")`,
  );
  if (await s.evalJs(`!!document.querySelector('.transcript-preview')`)) {
    throw new Error('preview must NOT appear for a non-ND transcript');
  }
  if (!(await s.evalJs(`document.activeElement?.classList.contains('import-error')`))) {
    throw new Error('the rejection message must receive focus (role=alert, tabindex=-1)');
  }
  console.log('  non-ND transcript rejected with the required message (inline, focused)');
  await s.shot('transcript-rejected');
  await s.evalJs(`document.querySelector('.transcript-upload .import-error button').click()`);
  await s.waitFor(`!document.querySelector('.transcript-upload .import-error')`);
  await checkUnreadablePdf(s, pdfs);
  await checkLostConnection(s, baseUrl, ndPdf);

  // 2) ND transcript (COMBINED since 2026-09-05: a B.S. before the Ph.D.) →
  //    preview reads the entry term (Fall 2026, the first graduate-level term),
  //    files the two undergraduate terms as prior coursework, unticks the
  //    undergraduate course that cannot matter (Calculus) → add.
  // While the PDF is read, the student types into the GPA box (red-team
  // RT-133): the preview's rebuild removes the box with its typed text, and
  // Chrome fires the box's change inside that rebuild — the nested rebuild
  // threw, and the import called a good PDF unreadable. The read is slowed so
  // the typing lands before the preview.
  await s.evalJs(`(() => { window.__importErrors = []; window.addEventListener('error', (e) => window.__importErrors.push(String(e.message))); window.addEventListener('unhandledrejection', (e) => window.__importErrors.push(String(e.reason))); const real = File.prototype.arrayBuffer; window.__realArrayBuffer = real; File.prototype.arrayBuffer = function () { return new Promise((r) => setTimeout(r, 800)).then(() => real.call(this)); }; })()`);
  await s.setFileInput('.transcript-upload input[type=file]', ndPdf);
  await s.evalJs(`(() => { const g = document.querySelector('[data-key="courses.gpa"]'); g.focus(); g.select(); })()`);
  for (const ch of '3.5') {
    const code = ch === '.' ? 'Period' : `Digit${ch}`;
    const vk = ch === '.' ? 190 : 48 + Number(ch);
    await s.send('Input.dispatchKeyEvent', { type: 'keyDown', key: ch, code, text: ch, windowsVirtualKeyCode: vk });
    await s.send('Input.dispatchKeyEvent', { type: 'keyUp', key: ch, code, windowsVirtualKeyCode: vk });
  }
  await s.waitFor(`document.querySelector('.transcript-preview') || document.querySelector('.transcript-upload .import-error')`);
  const typedDuring = JSON.parse(await s.evalJs(`JSON.stringify({ error: document.querySelector('.transcript-upload .import-error')?.textContent ?? '', errors: window.__importErrors, gpa: JSON.parse(localStorage.getItem('cse-degree-audit/v1/student') || '{}').gpa ?? null })`));
  await s.evalJs(`(() => { File.prototype.arrayBuffer = window.__realArrayBuffer; const g = document.querySelector('[data-key="courses.gpa"]'); g.value = ''; g.dispatchEvent(new Event('change')); })()`);
  await s.settle();
  console.log('  typing while the Notre Dame transcript is read:', JSON.stringify(typedDuring));
  if (typedDuring.error || typedDuring.errors.length > 0) throw new Error('typing into a box while the transcript was read broke the import: ' + JSON.stringify(typedDuring));
  // Chrome commits the typed GPA as the rebuild removes its box; a browser
  // that does not fire change on removal drops the unsaved text, as before.
  if (typedDuring.gpa !== null && typedDuring.gpa !== 3.5) throw new Error('the GPA typed during the read was stored as ' + typedDuring.gpa);
  await s.waitFor(`document.querySelector('.transcript-preview')`);
  // The "Reading the transcript…" toast ends with the preview (blue-team
  // review 2026-10-17, U8): it used to stay its four seconds beside it.
  await checkNoReadingToast(s, 'the Notre Dame preview');
  const rows = await s.evalJs(
    `document.querySelectorAll('.transcript-preview table tr').length - 1`,
  );
  console.log('  preview rows:', rows);
  if (rows !== 9) throw new Error(`expected 9 parsed courses (1 transfer + 3 undergraduate + 5 graduate), got ${rows}`);
  const entryLine = await s.evalJs(`document.querySelector('.transcript-preview .entry-term-line')?.textContent ?? ''`);
  const entryTicked = await s.evalJs(`document.querySelector('.transcript-preview .use-entry-term')?.checked`);
  console.log('  entry-term line:', entryLine.slice(0, 120), '| ticked:', entryTicked);
  if (!entryLine.includes('Your first semester in the program looks like Fall 2026') || !entryLine.includes('first graduate-level term') || entryTicked !== true) {
    throw new Error('the preview must offer the entry term read from the transcript, ticked');
  }
  const priorNote = await s.evalJs(`document.querySelector('.transcript-preview .prior-note')?.textContent ?? ''`);
  if (!priorNote.startsWith('3 courses dated before Fall 2026')) throw new Error('prior-coursework note missing/wrong: ' + priorNote.slice(0, 120));
  const ticks = await s.evalJs(
    `[...document.querySelectorAll('.transcript-preview table tr')].slice(1).map(tr => tr.querySelector('.cid').textContent + ':' + (tr.querySelector('input[type=checkbox]').checked ? 'on' : 'off') + ':' + tr.cells[5].textContent)`,
  );
  console.log('  preview ticks:', JSON.stringify(ticks));
  if (!ticks.includes('MATH 10550:off:taken before Fall 2026, as an undergraduate')) throw new Error('an irrelevant undergraduate course must start unticked: ' + ticks.slice(0, 200));
  if (!ticks.includes('CSE 30321:on:taken before Fall 2026, as an undergraduate')) throw new Error('a core-title undergraduate course must start ticked');
  if (!ticks.includes('CSE 60641:on:')) throw new Error('a program course must start ticked without a prior note');
  // Graduate credit on the Notre Dame record's transfer block (P3-import-1,
  // DGS 2026-10-05): named as accepted credit with the term it was posted, no grade.
  if (!ticks.includes('EECS 58200:on:transfer credit accepted on your Notre Dame record (posted Spring 2027)')) throw new Error('the transfer-block row must say it is accepted credit on the record: ' + JSON.stringify(ticks));
  const blockGrade = await s.evalJs(`[...document.querySelectorAll('.transcript-preview table tr')].find(tr => tr.querySelector('.cid')?.textContent === 'EECS 58200')?.cells[4].textContent`);
  if (blockGrade !== '—') throw new Error('a credit-only transfer-block row shows no grade, not "In progress": ' + blockGrade);
  // The dated bachelor's award (2026-09-06) fills "Bachelor's degree awarded" on add; the preview says so.
  const bsLine = await s.evalJs(`document.querySelector('.transcript-preview .bachelors-line')?.textContent ?? ''`);
  console.log('  bachelor’s line:', bsLine.slice(0, 140));
  if (!bsLine.includes('Bachelor of Science awarded 2021-05-16') || !bsLine.includes('Spring 2021 will be recorded as the semester you finished your bachelor’s')) throw new Error('the preview must announce the bachelor’s award term: ' + bsLine.slice(0, 160));
  await s.shot('transcript-preview');

  await s.evalJs(
    `[...document.querySelectorAll('.transcript-preview button')].find(b => /^Add \\d+ selected course/.test(b.textContent)).click()`,
  );
  await s.waitFor(
    `document.querySelectorAll('table.courses tr').length > 4 && !document.querySelector('.transcript-preview')`,
  );
  const added = await s.evalJs(
    `[...document.querySelectorAll('table.courses .cid')].map(e => e.textContent)`,
  );
  console.log('  course table now has:', JSON.stringify(added));
  if (added.includes('MATH 10550')) throw new Error('the unticked undergraduate course was added');
  // Option 1 (P3-import-1): the accepted credit counts as posted, under its own
  // group with the posted-credit note instead of the candidate rule.
  const posted = JSON.parse(await s.evalJs(`JSON.stringify((() => {
    const h = [...document.querySelectorAll('h3.subhead')].find(h => h.textContent.includes('University of Michigan — graduate coursework'));
    const hint = h?.nextElementSibling?.matches('p.hint') ? h.nextElementSibling.textContent : '';
    const tr = [...document.querySelectorAll('table.courses tr')].find(tr => tr.querySelector('.cid')?.textContent === 'EECS 58200');
    return { hint, mark: tr?.querySelector('.mark')?.className ?? '', note: tr?.querySelector('.cell-note')?.textContent ?? '', grade: tr?.querySelector('[data-label="Grade"]')?.textContent ?? '' };
  })())`));
  console.log('  accepted transfer credit:', JSON.stringify(posted).slice(0, 260));
  if (!posted.mark.includes('mark-counts') || !posted.note.includes('transfer credit on your Notre Dame record (posted Spring 2027) — accepted by the Graduate School; nothing to send') || posted.grade !== '—' || !posted.hint.startsWith('Accepted transfer credit on your Notre Dame transcript')) {
    throw new Error('accepted transfer credit must count as posted, with its own note: ' + JSON.stringify(posted));
  }
  const gpa = await s.evalJs(`document.querySelector('input[step="0.01"]')?.value`);
  console.log('  GPA prefilled from transcript:', gpa);
  if (!gpa) throw new Error('cumulative GPA was not prefilled');
  // "Bachelor's degree awarded" was filled from the transcript (2026-09-06): the toast says so and the standing card shows it, flagged.
  const addToast = await s.evalJs(`document.querySelector('.toast')?.textContent ?? ''`);
  const bsYear = await s.evalJs(`document.querySelector('[data-key="standing.bachelors.year"]')?.value`);
  const bsSeason = await s.evalJs(`document.querySelector('[data-key="standing.bachelors.season"]')?.value`);
  const bsNote = await s.evalJs(`document.querySelector('.bachelors-note')?.textContent ?? ''`);
  console.log('  bachelor’s award from the transcript:', bsSeason, bsYear, '|', bsNote.slice(0, 90));
  if (!addToast.includes('your bachelor’s semester (Spring 2021)') || !addToast.includes('confirm them under Your standing')) throw new Error('the add toast must say the award term was set: ' + addToast.slice(0, 220));
  if (bsYear !== '2021' || bsSeason !== 'spring' || !bsNote.startsWith('Spring 2021 was read from your transcript')) throw new Error(`standing card: bachelor’s award ${bsSeason} ${bsYear} — ${bsNote.slice(0, 100)}`);
  // The Notre Dame import is a finished step (DGS 2026-10-17: "after student
  // completes each step, highlight the next things to do"): what it set is
  // next — its "Looks right" under Your standing, ringed, focused and said
  // (W-CL526) below the import's own message.
  const afterNd = await nextStepShown(s);
  console.log('  after the Notre Dame Add, the next step:', JSON.stringify(afterNd));
  if (!/^standing\.(entry|bachelors)\.confirm$/.test(afterNd.focused) || !afterNd.note.startsWith('Next step: Check what your transcript set — ')) throw new Error('after the Notre Dame Add, what it set must be the next step: ' + JSON.stringify(afterNd));
  await s.shot('next-step-after-nd-import');
  // The Notre Dame row now names what it added and offers Remove (2026-09-06),
  // like a previous-university slot — and the import stays available.
  const ndRow = await s.evalJs(`document.querySelector('.transcript-upload')?.textContent ?? ''`);
  if (!ndRow.includes('7 courses from your transcript') || !ndRow.includes('Import again') || !(await s.evalJs(`!!document.querySelector('[data-key="import.nd.remove"]')`))) {
    throw new Error('the Notre Dame row must show the imported count, Remove and Import again: ' + ndRow.slice(0, 160));
  }
  // What the student answered on an imported course is not on the transcript,
  // so Import again keeps it (red-team RT-284): a group picked for CSE 60876,
  // listed under all five, is still picked after the earlier import is replaced.
  const groupPickOf60876 = `[...document.querySelectorAll('select[data-key$=".group"]')].find((sel) => (sel.getAttribute('aria-label') ?? '').includes('CSE 60876'))`;
  if (!(await s.evalJs(`!!${groupPickOf60876}`))) throw new Error('CSE 60876, listed under several groups, must offer a group pick after the Notre Dame import');
  await s.evalJs(`(() => { const sel = ${groupPickOf60876}; sel.value = 'dsai'; sel.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  await s.settle();
  if ((await s.evalJs(`${groupPickOf60876}?.value ?? ''`)) !== 'dsai') throw new Error('the group pick on CSE 60876 must take');
  // "Import again" replaces the earlier import (UI review item 13; DGS
  // 2026-10-09: option (b)): the same PDF again previews with every row ticked
  // (nothing "already entered"), Add leaves the same 7 rows and says the
  // earlier ones were replaced, and one Undo puts the earlier import back.
  await s.setFileInput('.transcript-upload input[type=file]', ndPdf);
  await s.waitFor(`document.querySelector('.transcript-preview table tr:nth-child(2)')`);
  // The same 7 rows ticked as the first time (the two undergraduate rows that
  // cannot matter start unticked either time); none held back as a duplicate.
  const againTicked = JSON.parse(await s.evalJs(`JSON.stringify([...document.querySelectorAll('.transcript-preview table tr')].slice(1).map(tr => tr.querySelector('.cell-check input')?.checked))`));
  const againNotes = await s.evalJs(`document.querySelector('.transcript-preview')?.textContent ?? ''`);
  if (againTicked.filter((on) => on === true).length !== 7 || /already entered|already on your record/i.test(againNotes)) throw new Error('re-importing the same transcript must offer the same rows again (the earlier import is replaced): ' + JSON.stringify(againTicked) + ' ' + againNotes.slice(0, 160));
  // "Did the reader get this transcript wrong?" (DGS 2026-10-11, item 18): counts only for Notre Dame.
  const ndProblem = await readerProblemBody(s, 'preview.problem');
  if (!/^Transcript: Notre Dame transcript — University of Notre Dame\nRead from: the PDF’s text\nRows read: \d+; ticked to add: 7; changed by me: 0; typed by me: 0$/m.test(ndProblem)) throw new Error('the Notre Dame preview’s reader-problem email: ' + ndProblem);
  console.log('  Notre Dame preview: "Did the reader get this transcript wrong?" —', ndProblem.split('\n').find((l) => l.startsWith('Rows read')));
  await s.evalJs(`document.querySelector('[data-key="preview.add"]').click()`);
  await s.waitFor(`!document.querySelector('.transcript-preview')`);
  const againToast = await s.evalJs(`[...document.querySelectorAll('.toast')].map(t => t.textContent).join(' | ')`);
  const againRow = await s.evalJs(`document.querySelector('.transcript-upload')?.textContent ?? ''`);
  if (!againRow.includes('7 courses from your transcript') || !/The 7 courses imported earlier were replaced\./.test(againToast)) throw new Error('Import again must replace the earlier import and say so: ' + againRow.slice(0, 100) + ' | ' + againToast.slice(0, 200));
  const keptGroup = await s.evalJs(`${groupPickOf60876}?.value ?? ''`);
  if (keptGroup !== 'dsai') throw new Error('Import again must keep the group picked on CSE 60876 (red-team RT-284): ' + JSON.stringify(keptGroup));
  // The next step stays ringed until it is done (DGS 2026-11-05): "Looks
  // right", ringed after the first Add, is still ringed after Import again.
  const ringedKey = () => s.evalJs(`[...document.querySelectorAll('.next-step-ring')].map((r) => r.querySelector('[data-key]')?.getAttribute('data-key') ?? r.className).join(' | ')`);
  const beforeUndo = await ringedKey();
  if (beforeUndo !== afterNd.focused) throw new Error('the next step must stay ringed through other changes until it is done: ' + JSON.stringify({ was: afterNd.focused, now: beforeUndo }));
  await s.evalJs(`[...document.querySelectorAll('.toast button')].find(b => b.textContent === 'Undo').click()`);
  await s.settle();
  const undone = await s.evalJs(`document.querySelector('.transcript-upload')?.textContent ?? ''`);
  if (!undone.includes('7 courses from your transcript')) throw new Error('Undo must put the earlier import back: ' + undone.slice(0, 100));
  // An Undo finishes no step, so it highlights nothing new: the ring stays where it was (DGS 2026-10-17, 2026-11-05; next-step.ts).
  if ((await ringedKey()) !== beforeUndo) throw new Error('an Undo must not move the highlight: ' + JSON.stringify({ before: beforeUndo, after: await ringedKey() }));
  console.log('  Import again: every row offered, the earlier import replaced (7 rows stay 7), the group picked on CSE 60876 kept, Undo restores it');
  // The standing card now shows the term read from the transcript, flagged.
  const entryNote = await s.evalJs(`document.querySelector('.entry-note')?.textContent ?? ''`);
  // By data-key, not by max=2040: a year has no upper bound since the DGS's
  // ruling of 2026-09-18, so the boxes carry no `max` attribute at all.
  const entryYear = await s.evalJs(`document.querySelector('[data-key="standing.year"]')?.value`);
  console.log('  standing card entry term:', entryYear, '|', entryNote.slice(0, 100));
  if (entryYear !== '2026' || !entryNote.startsWith('Fall 2026 was read from your transcript')) {
    throw new Error('the standing card must show the transcript entry term, flagged as read from the transcript');
  }
  const priorHeading = await s.evalJs(`[...document.querySelectorAll('h3.subhead')].map(h => h.textContent).find(t => t.includes('before entering the program')) ?? ''`);
  if (!priorHeading.includes('undergraduate coursework')) throw new Error('prior Notre Dame coursework heading missing: ' + priorHeading);
  // Residence is counted from the entry term: the full-time checkboxes list
  // the program terms only (never the undergraduate Fall 2024 / Spring 2025).
  // (A term counted automatically reads "✓ Fall 2027 — counted automatically (9+ credits entered)" since 2026-09-05.)
  // A semester with courses that did not reach full-time is highlighted with a
  // "⚠" (DGS 2026-10-04) and says why; the selector opens for it.
  const ftTerms = await s.evalJs(`[...document.querySelectorAll('.ft-term')].map(e => e.textContent.trim().replace(/^[✓⚠]\\s*/, '').replace(/\\s[—(].*$/, ''))`);
  console.log('  full-time term checkboxes:', JSON.stringify(ftTerms));
  const ftWarned = JSON.parse(await s.evalJs(`JSON.stringify({ warned: [...document.querySelectorAll('.ft-term.ft-warn')].map(e => e.textContent.trim()), open: document.querySelector('details.rare[data-key="rare.fulltime"]')?.open ?? null })`));
  console.log('  full-time terms highlighted:', JSON.stringify(ftWarned));
  if (ftWarned.warned.some((t) => !/^⚠ .* — (not full-time|every course withdrawn)/.test(t))) throw new Error('a highlighted semester must say why: ' + JSON.stringify(ftWarned.warned));
  if (ftWarned.warned.length > 0 && ftWarned.open !== true) throw new Error('a semester that was not full-time must open the Full-time terms selector');
  if (JSON.stringify(ftTerms) !== JSON.stringify(['Fall 2026', 'Spring 2027', 'Fall 2027'])) {
    throw new Error('residency terms must start at the entry term');
  }
  await s.shot('transcript-added');

  // 2b) An unlisted (typically non-CSE) ND course typed by hand → the single
  // "Ask the DGS to review" card offers a copy-ready request addressed to the
  // DGS alone (2026-09-06: the Grad Admin is not part of the review).
  await s.evalJs(`(() => {
    const form = document.querySelector('.course-form');
    form.querySelector('input.course-id').value = 'MATH 60610'; // labelled "Course number" since 2026-09-05 (no placeholder)
    [...form.querySelectorAll('button')].find((b) => b.textContent === 'Add course').click();
  })()`);
  await s.waitFor(`document.querySelector('.dgs-review .cid')`); // the card is always shown (2026-10-16); its first course
  const ndReview = await s.evalJs(`document.querySelector('.dgs-review').textContent`);
  // 3 pending: the typed MATH 60610, the ND transcript's transfer-credit
  // line EECS 58200 "Operating Systems" — counted as accepted credit (Option 1,
  // 2026-10-05), but its core-keyword title asks the DGS for a §4.4.1 core
  // area (DGS rule 2026-09-04) — and
  // the undergraduate CSE 30321 "Computer Architecture" taken before entry
  // (2026-09-05: prior Notre Dame coursework not in the Courses tab).
  // The LIVE sheet decides whether CSE 30321 is pending: on 2026-09-22 the DGS
  // added it to the Courses tab with its core area, which settles its §4.4.1
  // question, so the request then holds two courses, not three.
  const listed30321 = await s.evalJs(`!!document.querySelector('#known-courses option[value="CSE 30321"]')`);
  // `p30321` is that course's share of every later count in this driver.
  const p30321 = listed30321 ? 0 : 1;
  const wantReview = 2 + p30321;
  if (!ndReview.includes(`Initiate the review request for ${wantReview} courses`) || ndReview.includes('Grad Admin') || !ndReview.includes('send to the DGS')) { // the shortened paragraph (UI review item 3, 2026-10-09)
    throw new Error('review card wrong: ' + ndReview.slice(0, 140));
  }
  console.log('  unlisted ND course → review request offered');
  // The typed course has no title: its line says so before the request is
  // sent (blue-team review 2026-10-17, U14).
  const mathLine = await s.evalJs(`[...document.querySelectorAll('.dgs-review .review-line')].map((e) => e.textContent).find((t) => t.startsWith('MATH 60610')) ?? ''`);
  if (!/^MATH 60610 \(Notre Dame\) — .+ — no title entered$/.test(mathLine)) throw new Error('a pending Notre Dame course without a title must say so on the review card: ' + JSON.stringify(mathLine));
  // One Grad Admin button per request (DGS 2026-12-19): the imported courses
  // complete the qualifier's course components, so the qualifier's button is
  // the one active (§4.4) — nothing to transfer, and nothing "for the record"
  // goes along any more.
  const gaState = JSON.parse(await s.evalJs(`JSON.stringify((() => { const card = document.querySelector('.grad-admin-request'); const state = (kind) => { const b = card?.querySelector('[data-key="gradadmin.' + kind + '"]'); return b ? (b.getAttribute('aria-disabled') ?? 'active') : 'absent'; }; return { qualifier: state('qualifier'), transfer: state('transfer'), masters: state('masters'), chip: card?.querySelector('.chip-note')?.textContent, lines: [...(card?.querySelectorAll('.review-line') ?? [])].map((e) => e.textContent), next: [...(card?.querySelectorAll('.ga-next') ?? [])].map((e) => e.textContent), record: card?.querySelector('p.for-the-record')?.textContent ?? '' }; })())`));
  console.log('  Grad Admin card after the ND import:', JSON.stringify(gaState));
  if (gaState.qualifier !== 'active' || gaState.transfer !== 'true' || gaState.masters !== 'absent' || gaState.chip !== '1 request ready' || gaState.lines.length !== 1 || !/^The qualifier’s course components are complete — core knowledge, specialization and nine credits of regular courses at Notre Dame \((?:CSE )?§4\.4\)$/.test(gaState.lines[0]) || gaState.next.length !== 1 || !/^What happens next: the Grad Admin checks your courses against your record and records the completion/.test(gaState.next[0]) || gaState.record !== '') throw new Error('the complete course components make the qualifier’s own button active, and only it: ' + JSON.stringify(gaState));
  await s.shotElement('grad-admin-after-nd-import', '.grad-admin-request');
  // The review card at the top of the window: the page leaves room for the
  // floating boxes at its end since 2026-10-10, so a shot left at the end showed
  // the footer and blank space instead of the card.
  await s.evalJs(`document.querySelector('.dgs-review').scrollIntoView({ block: 'start' })`);
  await s.shot('nd-review');
  // Copy → its window (2026-09-06 evening): the DGS by name and address, the
  // subject, what to do next; OK closes it, focus returns.
  await recordCopies(s);
  await s.evalJs(`document.querySelector('[data-key="review.copy"]').click()`);
  await s.waitFor(`document.querySelector('dialog.copy-check[open]')`);
  {
    const mail = await s.evalJs(`document.querySelector('dialog.copy-check [data-key="copy.email"]')?.getAttribute('href') ?? ''`);
    if (!/^mailto:tjung%40nd\.edu\?subject=Course%20review%20request/.test(mail)) throw new Error('the review dialog must open the email app addressed to the DGS with the subject: ' + mail.slice(0, 100));
    console.log('  review dialog: "Open in my email app" addressed to the DGS');
  }
  const dlg = JSON.parse(await s.evalJs(`JSON.stringify((() => {
    const d = document.querySelector('dialog.copy-check');
    const dgs = [...document.querySelectorAll('.contact-card li')].find(li => li.textContent.startsWith('Director of Graduate Studies'));
    const lead = d.querySelector('.copy-lead');
    return { title: d.querySelector('h2').textContent, to: d.querySelector('.copy-to').textContent, subject: d.querySelector('.copy-subject').textContent, dgsEmail: dgs?.querySelector('a')?.textContent ?? '', lead: lead?.querySelector('strong')?.textContent ?? '', step1: d.querySelector('ol.copy-steps li').textContent };
  })())`));
  const sent = await copiedMessage(s);
  dlg.text = sent.text.slice(0, 260);
  dlg.last = sent.text.trimEnd().split('\n').pop();
  console.log('  copy dialog:', dlg.title, '|', dlg.to, '|', dlg.subject);
  // What the request was checked with (DGS 2026-10-11, item 8): its last line.
  if (!new RegExp(`^Checked with: ${STAMP_RE.source}\\.$`).test(dlg.last)) throw new Error('the review request must end with its "Checked with" line: ' + JSON.stringify(dlg.last));
  if (!/^Review request (copied|— copy it yourself \(the clipboard was blocked\))$/.test(dlg.title)) throw new Error('copy dialog title: ' + dlg.title);
  if (dlg.dgsEmail === '' || !dlg.to.startsWith('To: Director of Graduate Studies') || !dlg.to.includes(dlg.dgsEmail)) throw new Error('copy dialog recipient: ' + dlg.to);
  // The subject carries the Notre Dame programs since 2026-09-28.
  if (!/^Subject: Course review request \(degree self-check\) — Ph\.D\., entered Fall \d{4}$/.test(dlg.subject) || !dlg.text.startsWith('[BEFORE YOU SEND: attach ALL your transcripts as PDFs — previous undergraduate, previous graduate, and current Notre Dame — even if you have sent them before. Then delete this line.]\n\nSubject: Course review request')) throw new Error('copy dialog subject/text: ' + dlg.subject + ' | ' + dlg.text);
  // The message itself reminds the student to attach every transcript (DGS 2026-12-27): its first line, marked, in the part they may edit.
  if (!sent.refused && !/^(?:<div[^>]*>)?<p><strong style="background:#ffe3c9;color:#8a3a00">\[BEFORE YOU SEND: attach ALL your transcripts as PDFs [^<]+\]<\/strong><\/p>/.test(sent.html)) throw new Error('the message opens with the marked reminder to attach every transcript: ' + sent.html.slice(0, 300));
  // The lead line says the message is on the clipboard (DGS request 2026-09-06, late evening), and step 1 both ways to paste it (DGS 2026-12-27).
  if (dlg.lead !== (sent.refused ? 'The following message was NOT copied — your browser blocked the clipboard.' : '✓ The message has already been copied to your clipboard.')) throw new Error('copy dialog lead line: ' + JSON.stringify(dlg.lead));
  if (!sent.refused && dlg.step1 !== 'Click “Open in my email app”, then paste the message there. Or open your email in a browser, paste the message into a new email, then add the To and subject above.') throw new Error('step 1 names both ways to paste the message: ' + dlg.step1);
  // Numbered steps (2026-09-06 evening): paste, fill in the Student line,
  // attach ALL the transcripts — the one marked step (DGS 2026-12-19: "In all
  // the popup after clicking the button, highlight that the students must
  // submit all transcripts … whether or not they have submitted these
  // transcripts before") — the official transcript's own route, send.
  const reviewSteps = JSON.parse(await s.evalJs(`JSON.stringify([...document.querySelectorAll('dialog.copy-check ol.copy-steps li')].map((li) => ({ must: li.classList.contains('copy-must'), text: li.textContent })))`));
  const marked = reviewSteps.filter((t) => t.must);
  if (reviewSteps.length !== 5 || marked.length !== 1 || marked[0].text !== 'Attach ALL your transcripts as PDFs — your current Notre Dame transcript and every earlier one, undergraduate and graduate — even if you have sent them before: the DGS reviews this request against them.' || reviewSteps[2].text !== marked[0].text || !/^The official transcript is separate: /.test(reviewSteps[3].text)) throw new Error('the review dialog marks ONE step, the transcripts (DGS 2026-12-19): ' + JSON.stringify(reviewSteps));
  // In a new student's words (DGS 2026-12-19): what is asked, why, what happens next.
  const reviewText = sent.text;
  if (!/\n\nI am asking you to decide whether the courses listed below can count toward my Ph\.D\.\n\nAttached: all my transcripts \(PDF\)\.\n/.test(reviewText) || /Why I am asking|What happens next/.test(reviewText) || !/BELOW THIS LINE\)\n\nPrior graduate study: /.test(reviewText)) throw new Error('the review request opens with the ask alone, prior graduate study below the line (DGS 2026-12-26): ' + reviewText.slice(0, 900));
  // A, what the DGS enters in the sheet, is one line with nothing listed under it (DGS 2026-12-28: "I know what to do").
  const asked = /\nACTION REQUESTED\n([\s\S]*?)\n\nThank you!\n/.exec(reviewText)?.[1] ?? '';
  console.log('  what the review request asks:', JSON.stringify(asked));
  if (!/^A\. Decide in the course rules — no reply needed\.(?:\nB\. Decide for my record — please reply:\n1\. |$)/.test(asked)) throw new Error('A is one line, then B with its questions from 1: ' + JSON.stringify(asked));
  await s.shot('copy-dialog');
  await s.shotElement('copy-dialog-steps', 'dialog.copy-check ol.copy-steps');
  await s.evalJs(`document.querySelector('[data-key="copy.ok"]').click()`);
  await s.waitFor(`!document.querySelector('dialog.copy-check')`);
  if ((await s.evalJs(`document.activeElement?.dataset?.key ?? ''`)) !== 'review.copy') throw new Error('focus must return to the copy button after OK');
  console.log('  copy dialog names the DGS and the subject, and how to paste the message; OK closes it, focus back on the button');

  // The tables must survive every copy path (DGS 2026-09-23: "They used to
  // be"). As inside the sites.nd.edu iframe, the async clipboard is refused;
  // the legacy fallback must still hand over the HTML tables, and "Open in my
  // email app" must ask for a paste rather than pre-fill a plain-text body.
  {
    await s.evalJs(`(() => {
      window.__copiedHtml = null;
      window.__copiedFired = false;
      window.addEventListener('copy', (e) => { window.__copiedFired = true; window.__copiedHtml = e.clipboardData?.getData('text/html') ?? null; });
      const refuse = () => Promise.reject(new Error('refused as in a frame'));
      Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { write: refuse, writeText: refuse } });
    })()`);
    await s.evalJs(`document.querySelector('[data-key="review.copy"]').click()`);
    await s.waitFor(`document.querySelector('dialog.copy-check[open]')`);
    const got = JSON.parse(await s.evalJs(`JSON.stringify({ fired: window.__copiedFired, html: window.__copiedHtml ?? '', mail: decodeURIComponent(document.querySelector('dialog.copy-check [data-key="copy.email"]')?.getAttribute('href') ?? '') })`));
    if (got.fired && !/<table\b/.test(got.html)) throw new Error('the iframe fallback copied no HTML table: ' + got.html.slice(0, 80));
    if (!/body=\[DELETE THIS LINE AND PASTE/.test(got.mail)) throw new Error('a request with tables must be pasted, not pre-filled: ' + got.mail.slice(0, 120));
    // Its step 3 asks for the transcripts, so the placeholder does too
    // (red-team RT-191) — ALL of them since 2026-12-19.
    if (!/Then attach ALL your transcript PDFs — your current Notre Dame transcript and every earlier one — and send\.\]/.test(got.mail)) throw new Error('the review request’s email-app placeholder asks for every transcript (RT-191, DGS 2026-12-19): ' + got.mail.slice(-200));
    await s.evalJs(`document.querySelector('[data-key="copy.ok"]').click()`);
    await s.waitFor(`!document.querySelector('dialog.copy-check')`);
    console.log(`  tables survive: iframe-style fallback ${got.fired ? 'copied HTML tables' : 'not exercised (no copy event in this browser)'}; the email app asks for a paste`);
  }

  // The note above the rows that said where a bachelor's and a master's from
  // one university go became questions (DGS 2026-12-08: "ask questions about
  // these, and depending on the results, hide/show import functions"): no
  // note, and the rows the answers need — here a bachelor's elsewhere and "one
  // of each" at another university, all three (checkQuestionsDecideRows has
  // the rest).
  if (await s.evalJs(`!!document.querySelector('.combined-note')`)) throw new Error('the “one university” note is gone: the questions decide the rows');
  const shownRows = await s.evalJs(`JSON.stringify([...document.querySelectorAll('.external-slot .slot-label')].map((e) => e.textContent).filter((t) => t.startsWith('Previous')))`);
  if (shownRows !== JSON.stringify(['Previous Undergraduate Transcript', 'Previous Master’s Transcript', 'Previous Ph.D. Transcript'])) throw new Error('a bachelor’s elsewhere and one of each degree elsewhere: all three rows — ' + shownRows);
  console.log('  no “one university” note; a master’s and a Ph.D. elsewhere: all three Previous rows');
  await s.evalJs(`(() => { const c = [...document.querySelectorAll('.card')].find(c => c.querySelector('h2')?.textContent.includes('Transcripts')); if (c) c.id = 'shot-transcripts'; })()`);
  await s.shotElement('transcript-shapes', '#shot-transcripts');

  // 3) External transcript (Master's slot) → editable preview → add → verdicts.
  await s.setFileInput('.external-file-masters', externalPdf);
  await s.waitFor(`[...document.querySelectorAll('.external-card h3')].some(h => h.textContent.includes('Previous Master’s Transcript'))`);
  const uni = await s.evalJs(`[...document.querySelectorAll('.external-card .field input')].map(i => i.value)[0]`);
  console.log('  external university guessed:', uni);
  if (uni !== 'Purdue University') throw new Error(`university not guessed from the PDF header: '${uni}'`);
  const extRows = await s.evalJs(`document.querySelectorAll('.external-card .transcript-preview table tr').length - 1`);
  console.log('  external preview rows:', extRows);
  if (extRows !== 3) throw new Error(`expected 3 parsed external courses, got ${extRows}`);
  // Typing the award term in the preview updates "Your standing" at once
  // (DGS 2026-09-13), and the preview keeps the value across that render.
  // (Done here, on graduate-only rows, so the re-levelling it triggers
  // changes nothing else.)
  await s.evalJs(`(() => { const y = document.querySelector('[data-key="ext.preview.bachelors.year"]'); y.value = '2020'; y.dispatchEvent(new Event('change')); })()`);
  await s.waitFor(`document.querySelector('[data-key="standing.bachelors.year"]')?.value === '2020' && document.querySelector('[data-key="ext.preview.bachelors.year"]')?.value === '2020'`);
  await s.evalJs(`(() => { const y = document.querySelector('[data-key="ext.preview.bachelors.year"]'); y.value = '2021'; y.dispatchEvent(new Event('change')); })()`);
  await s.waitFor(`document.querySelector('[data-key="standing.bachelors.year"]')?.value === '2021'`);
  console.log('  preview award term → Your standing in real time (2020, then back to 2021)');
  // Emptying the box undoes its re-fill (red-team RT-107): a slip — 2025,
  // after every row — re-fills all three rows "UG student" and leaves one
  // out; emptying the box gives them back as they opened, and the note says
  // how they were filled in (it read "How “Taken as” was filled in: .").
  const setPreviewAward = (v) => s.evalJs(`(() => { const y = document.querySelector('[data-key="ext.preview.bachelors.year"]'); y.value = '${v}'; y.dispatchEvent(new Event('change')); })()`);
  const addLabel = `document.querySelector('[data-key="ext.preview.add"]')?.textContent`;
  await setPreviewAward('2025');
  await s.waitFor(`${addLabel} === 'Add 2 selected courses'`);
  await setPreviewAward('');
  await s.waitFor(`document.querySelector('[data-key="standing.bachelors.year"]')?.value === '' && ${addLabel} === 'Add 3 selected courses'`);
  const emptied = JSON.parse(await s.evalJs(`JSON.stringify({
    levels: [...document.querySelectorAll('.external-card select[data-key$=".level"]')].map((x) => x.value),
    note: document.querySelector('.external-card .level-note')?.textContent ?? '',
  })`));
  if (emptied.levels.join() !== 'graduate,graduate,graduate' || !emptied.note.includes('Every row as “Grad student”')) throw new Error(`emptying the award box must give the rows back as they opened: ${JSON.stringify(emptied)}`);
  console.log('  award box emptied → the rows are back as they opened (RT-107):', emptied.note.slice(0, 90));
  await setPreviewAward('2021');
  await s.waitFor(`document.querySelector('[data-key="standing.bachelors.year"]')?.value === '2021' && ${addLabel} === 'Add 3 selected courses'`);
  await checkNoReadingToast(s, 'an earlier-transcript preview');
  // Add / Cancel at the top of the preview too (blue-team review 2026-10-17,
  // U2), as the Notre Dame preview has had since 2026-10-08 — before the
  // rows, the same label as the foot's.
  const topActions = JSON.parse(await s.evalJs(`JSON.stringify((() => {
    const top = document.querySelector('.external-card .transcript-preview .preview-top-actions');
    const table = document.querySelector('.external-card .transcript-preview table');
    const foot = document.querySelector('[data-key="ext.preview.add"]');
    return {
      has: !!top && !!top.querySelector('[data-key="ext.preview.add.top"]') && !!top.querySelector('[data-key="ext.preview.cancel.top"]'),
      beforeRows: !!top && !!table && !!(top.compareDocumentPosition(table) & Node.DOCUMENT_POSITION_FOLLOWING),
      topLabel: top?.querySelector('[data-key="ext.preview.add.top"]')?.textContent ?? '',
      footLabel: foot?.textContent ?? '',
    };
  })())`));
  if (!topActions.has || !topActions.beforeRows || topActions.topLabel !== topActions.footLabel || !/^Add \d+ selected course/.test(topActions.topLabel)) throw new Error('the earlier-transcript preview must have Add / Cancel above its rows, labelled as at the foot: ' + JSON.stringify(topActions));
  console.log('  earlier-transcript preview: Add / Cancel at the top too —', topActions.topLabel);
  // A text-layer import is COMPACT and locked (2026-09-06, second pass):
  // number, title, credits, grade and term as printed — only "Taken as" is a
  // control; and while the preview is open every transcript-row button is
  // inactive, explaining itself on click instead of acting.
  const compact = await s.evalJs(`[...document.querySelectorAll('.external-card .transcript-preview tr.compact')].map(tr => tr.querySelectorAll('input:not([type=checkbox]), select').length + ':' + [...tr.querySelectorAll('td.locked-cell')].map(td => td.textContent.trim()).join('/'))`);
  console.log('  compact rows (controls:locked cells):', JSON.stringify(compact));
  // The term cell shows the short form "FA23" (DGS 2026-09-07); its tooltip is the full name.
  if (compact.length !== 3 || !compact.every((c) => /^1:\d+(\.\d+)? cr\/[A-Z][+-]?\/(FA|SP|SU)\d{2}$/.test(c))) {
    throw new Error('text-layer rows must be compact: only the level select editable, credits/grade/term locked, the term in its short form');
  }
  const termTip = await s.evalJs(`document.querySelector('.external-card .transcript-preview tr.compact td.locked-cell abbr.term')?.title ?? ''`);
  if (!/^(Fall|Spring|Summer) \d{4}$/.test(termTip)) {
    throw new Error('the short term must carry the full name as its tooltip: ' + termTip);
  }
  const inactive = await s.evalJs(`[...document.querySelectorAll('.transcript-upload button, .external-slot button')].map(b => b.textContent.trim() + ':' + b.getAttribute('aria-disabled'))`);
  console.log('  transcript-row buttons while the preview is open:', JSON.stringify(inactive));
  if (inactive.length < 4 || !inactive.every((b) => b.endsWith(':true'))) throw new Error('every Import/Remove button must be inactive while a preview is open');
  const ndBefore = await s.evalJs(`document.querySelectorAll('table.courses .cid').length`);
  await s.evalJs(`document.querySelector('[data-key="import.nd.remove"]').click()`);
  const inactiveToast = await s.evalJs(`document.querySelector('.toast')?.textContent ?? ''`);
  if (!inactiveToast.startsWith('Not available while a transcript preview is open') || (await s.evalJs(`document.querySelectorAll('table.courses .cid').length`)) !== ndBefore || !(await s.evalJs(`!!document.querySelector('.external-card .transcript-preview')`))) {
    throw new Error('an inactive Remove must explain itself and do nothing: ' + inactiveToast.slice(0, 100));
  }
  console.log('  inactive Remove explained itself, nothing removed');
  await s.shot('external-preview');
  await checkPreviewSelects(s); // after the shot: it visits 320 px and comes back
  await checkCreditNote(s);
  await s.evalJs(
    `[...document.querySelectorAll('.external-card button')].find(b => /^Add \\d+ selected course/.test(b.textContent)).click()`,
  );
  await s.waitFor(`!document.querySelector('.external-card .transcript-preview') && [...document.querySelectorAll('h3.subhead')].some(h => h.textContent.includes('Purdue University'))`);
  // The Master's transcript imported first (the DGS's case, 2026-10-27): the
  // next step follows the earlier-degrees answer — the Undergraduate row, still
  // empty, which says what it is for and when it can be skipped (W-CL1217).
  // Then the Ph.D. row, because this student answered a master's AND a Ph.D.
  // (DGS 2026-12-27; with one graduate degree it is never next —
  // tests/next-step-after-each.test.ts).
  const afterMasters = await nextStepShown(s);
  console.log('  after the Master’s row’s Add, the next step:', JSON.stringify(afterMasters));
  if (afterMasters.focused !== 'ext.import.bachelors' || afterMasters.note !== 'Next step: import your Previous Undergraduate Transcript (highlighted).') throw new Error('after the Master’s transcript, the Undergraduate row must be next: ' + JSON.stringify(afterMasters));
  const ugNotice = await s.evalJs(`document.querySelector('.next-step-ring [data-key="ext.optional.bachelors"]')?.textContent ?? ''`);
  if (!/^Import this one too: an undergraduate course can satisfy core knowledge \(CSE §4\.4\.1\) — .+\. Skip it only if your bachelor’s had no such course\. Skip$/.test(ugNotice)) throw new Error('the Undergraduate row must say what it is for, and when it can be skipped: ' + ugNotice);
  console.log('  the Undergraduate row’s notice:', ugNotice);
  await s.shotElement('next-step-undergraduate', '.next-step-ring');
  // Skip (DGS 2026-11-07: "Keep pulsing, but allow students to skip the step
  // and move on to the next"): the optional row's Skip moves the highlight on
  // and is saved with the record; the row says so and keeps its Import.
  await s.evalJs(`document.querySelector('.next-step-ring [data-key="ext.skip.bachelors"]').click()`);
  const afterSkip = await nextStepShown(s);
  console.log('  the Undergraduate row skipped, the next step:', JSON.stringify(afterSkip));
  if (afterSkip.focused !== 'ext.import.phd' || afterSkip.note !== 'Next step: import your Previous Ph.D. Transcript (highlighted).') throw new Error('Skip must move the highlight on, to the Ph.D. row of a student with one of each: ' + JSON.stringify(afterSkip));
  const skippedRow = JSON.parse(await s.evalJs(`JSON.stringify({ note: document.querySelector('[data-key="ext.skipped.bachelors"]')?.textContent ?? '', button: !!document.querySelector('[data-key="ext.skip.bachelors"]'), importStays: !!document.querySelector('[data-key="ext.import.bachelors"]'), ringedRow: !!document.querySelector('.next-step-ring [data-key="ext.import.bachelors"]'), saved: JSON.parse(localStorage.getItem('cse-degree-audit/v1/student')).skippedSteps })`));
  console.log('  the skipped row:', JSON.stringify(skippedRow));
  if (skippedRow.note !== 'Skipped — you can still import it.' || skippedRow.button || !skippedRow.importStays || skippedRow.ringedRow || JSON.stringify(skippedRow.saved) !== '["import:bachelors"]') throw new Error('the skipped row must say so, keep its Import, lose its ring and be saved: ' + JSON.stringify(skippedRow));
  await s.evalJs(`document.querySelector('[data-key="ext.skipped.bachelors"]').closest('.external-slot').id = 'e2e-skipped-row'`);
  await s.shotElement('next-step-undergraduate-skipped', '#e2e-skipped-row');
  await s.evalJs(`document.getElementById('e2e-skipped-row')?.removeAttribute('id')`);
  // One transcript may hold both graduate degrees, so the empty row beside the
  // Master's can be skipped too; then the Next steps list goes on.
  const phdNotice = await s.evalJs(`document.querySelector('.next-step-ring [data-key="ext.optional.phd"]')?.textContent ?? ''`);
  if (phdNotice !== 'Is your Ph.D. on a transcript you already imported? Then skip this one. Skip') throw new Error('the empty Ph.D. row must say when it can be skipped: ' + phdNotice);
  await s.evalJs(`document.querySelector('.next-step-ring [data-key="ext.skip.phd"]').click()`);
  const afterBoth = await nextStepShown(s);
  if (afterBoth.focused !== 'review.copy' || !afterBoth.note.startsWith('Next step: Send the review request')) throw new Error('with both rows skipped, the review request must be next: ' + JSON.stringify(afterBoth));
  // The DGS's rulings live on each course's line in the coursework table
  // (2026-09-06 — the separate verdicts block was removed as redundant): the
  // 3 Purdue courses are unreviewed §5.2 transfer CANDIDATES, amber (later
  // the same day: only CSE-related courses transfer, the DGS decides, so
  // every unreviewed graduate course is a candidate, never "would count");
  // the prior Notre Dame undergraduate course (CSE 30321, filed under the
  // Bachelor's slot by the combined import) may satisfy a core area, amber too.
  // Rows of the table under a coursework heading (the coursework card groups
  // courses by university + transcript).
  const groupLines = (heading) => s.evalJs(`(() => {
    const h = [...document.querySelectorAll('h3.subhead')].find(h => h.textContent.includes(${JSON.stringify(heading)}));
    const table = h?.nextElementSibling?.matches('.table-scroll') ? h.nextElementSibling : h?.nextElementSibling?.nextElementSibling;
    return [...(table?.querySelectorAll('tr') ?? [])].slice(1).map(tr => tr.querySelector('.cid').textContent + ' [' + (tr.querySelector('.mark')?.className ?? 'no mark') + '] ' + tr.querySelector('.cell-note').textContent);
  })()`);
  const purdueLines = await groupLines('Purdue University — Previous Master’s Transcript');
  console.log('  Purdue transfer lines:', JSON.stringify(purdueLines));
  // With a master's transcript from another university on the record, the
  // "I already hold the MSCSE from Notre Dame" box is not offered (DGS 2026-09-13).
  if (await s.evalJs(`[...document.querySelectorAll('label.check')].some(l => /already hold the MSCSE from Notre Dame/.test(l.textContent))`)) throw new Error('the ND-MSCSE box must not show beside another university’s master’s transcript');
  console.log('  ND-MSCSE box hidden while a Purdue master’s is on the record');
  // The DGS's approval is a tick on the course it concerns, offered only where
  // the sheet decides the course case by case (DGS 2026-09-27); the sandbox
  // has no ExternalCourses tab, so no Purdue row offers one, and the three
  // record-level boxes are gone from the milestones card.
  {
    const boxes = await s.evalJs(`JSON.stringify({ perCourse: document.querySelectorAll('[data-key^="course."][data-key$=".approved"]').length, old: document.querySelectorAll('[data-key^="attest.the-dgs-approved"], [data-key^="attest.the-dgs-explicitly-approved"]').length })`);
    const { perCourse, old } = JSON.parse(boxes);
    if (perCourse !== 0) throw new Error('an unlisted course must not offer the approval tick: ' + perCourse);
    if (old !== 0) throw new Error('the record-level DGS boxes must be gone: ' + old);
    console.log('  approval ticks: none offered (nothing in the sheet is case by case here); record-level boxes gone');
  }
  const candidates = purdueLines.filter((l) => l.includes('mark-pending') && l.includes('waiting for the DGS — '));
  const wouldCount = candidates.filter((l) => l.includes('would count toward regular courses'));
  if (purdueLines.length !== 3 || candidates.length !== 3 || wouldCount.length < 2) {
    throw new Error('expected the 3 Purdue lines to be amber "waiting for the DGS" lines, at least two "would count toward regular courses … if approved" (the sandbox has no ExternalCourses tab)');
  }
  const groupHint = await s.evalJs(`(() => {
    const h = [...document.querySelectorAll('h3.subhead')].find(h => h.textContent.includes('Purdue University — Previous Master’s Transcript'));
    return h?.nextElementSibling?.matches('p.hint') ? h.nextElementSibling.textContent : '';
  })()`);
  if (!groupHint.includes('normally CSE-related ones') || !groupHint.includes('every graduate course here is a candidate') || !groupHint.includes('after your bachelor’s degree, within')) {
    throw new Error('the transfer group must explain the candidate rule once above the table: ' + groupHint.slice(0, 160));
  }

  // 3c) The graduate-status rule (DGS 2026-09-06): set the bachelor's award to
  //     Spring 2024 by hand — every Purdue row (Fall 2023 / Spring 2024) is then
  //     "not counted — taken before / in the term your bachelor's degree was
  //     awarded", the §5.2 paragraph stays, and only the core-sounding
  //     titles stay in the review request. Then back to 2021.
  const setBachelorsYear = async (year) => {
    await s.evalJs(`(() => { const y = document.querySelector('[data-key="standing.bachelors.year"]'); y.value = '${year}'; y.dispatchEvent(new Event('change')); })()`);
    await s.waitFor(`document.querySelector('[data-key="standing.bachelors.year"]')?.value === '${year}'`);
  };
  await setBachelorsYear('2024');
  const ruleLines = await groupLines('Purdue University — Previous Master’s Transcript');
  console.log('  with the bachelor’s awarded Spring 2024:', JSON.stringify(ruleLines));
  if (ruleLines.length !== 3 || ruleLines.some((l) => l.includes('mark-counts'))) throw new Error('rule lines: ' + JSON.stringify(ruleLines));
  if (!ruleLines.some((l) => l.startsWith('CS 50300') && l.includes('not counted — taken before your bachelor’s degree was awarded (Spring 2024)'))) throw new Error('CS 50300 (Fall 2023) must be excluded by the award term');
  if (!ruleLines.some((l) => l.startsWith('CS 58000') && l.includes('taken in the term your bachelor’s degree was awarded (Spring 2024)'))) throw new Error('CS 58000 (Spring 2024) must be excluded as taken in the award term');
  // The §5.2 paragraph stays above the group even when every row is refused
  // (clarity review 2026-09-26): a student whose courses were all excluded
  // used to see three struck-through rows and no rule at all.
  const hintStays = await s.evalJs(`(() => { const h = [...document.querySelectorAll('h3.subhead')].find(h => h.textContent.includes('Purdue University — Previous Master’s Transcript')); return h?.nextElementSibling?.matches('p.hint') && h.nextElementSibling.textContent.includes('Transfer credit (CSE §5.2)'); })()`);
  if (!hintStays) throw new Error('the §5.2 paragraph must stay above the group when every row is refused');
  const bsNoteChosen = await s.evalJs(`document.querySelector('.bachelors-note')?.textContent ?? ''`);
  if (bsNoteChosen.includes('read from your transcript')) throw new Error('a hand-set award term is no longer "read from your transcript"');
  const reviewAfterRule = await s.evalJs(`document.querySelector('.dgs-review')?.textContent ?? ''`);
  if (!reviewAfterRule.includes(`Initiate the review request for ${4 + p30321} courses`)) throw new Error(`two excluded Purdue rows with core-sounding titles stay, one leaves — ${4 + p30321} expected: ` + reviewAfterRule.slice(0, 140));
  await s.evalJs(`(() => { const c = [...document.querySelectorAll('.card')].find(c => c.querySelector('h2')?.textContent.includes('Coursework')); c.id = 'shot-coursework'; })()`);
  await s.shotElement('bachelors-rule', '#shot-coursework');
  await setBachelorsYear('2021');
  const candidatesBack = await groupLines('Purdue University — Previous Master’s Transcript');
  if (!candidatesBack.every((l) => l.includes('waiting for the DGS'))) throw new Error('back to 2021: the rows must be waiting for the DGS again: ' + JSON.stringify(candidatesBack));
  if (!(await s.evalJs(`document.querySelector('.dgs-review')?.textContent ?? ''`)).includes(`Initiate the review request for ${5 + p30321} courses`)) throw new Error(`back to 2021: ${5 + p30321} courses expected in the request`);
  console.log('  bachelor’s award Spring 2024 → all three Purdue rows excluded (§5.2 status), 5 in the request; back to 2021 → candidates again');
  const priorNdLines = await groupLines('ND, before entering the program — undergraduate coursework');
  // Pending (amber, "may satisfy") while the sheet does not list CSE 30321;
  // settled by its core-area cell once it does (the live sheet, 2026-09-22).
  if (!priorNdLines.some((l) => l.startsWith('CSE 30321') && (listed30321 ? /satisf(y|ies) the Computer Architecture core-knowledge requirement/.test(l) : l.includes('mark-pending') && l.includes('may satisfy the Computer Architecture core-knowledge requirement')))) {
    throw new Error('the prior Notre Dame undergraduate course should carry its core-knowledge line: ' + JSON.stringify(priorNdLines));
  }
  // ONE combined request: the 3 from 2b + the 3 external courses.
  const copyBtn = await s.evalJs(
    `[...document.querySelectorAll('.dgs-review button')].some(b => b.textContent.includes('Initiate the review request for ${5 + p30321} courses'))`,
  );
  if (!copyBtn) throw new Error('the combined review request button is missing/wrong');
  const transferDetail = await s.evalJs(
    `[...document.querySelectorAll('.req')].map(e => e.textContent).find(t => t.includes('credits you may transfer are counted')) ?? ''`,
  );
  console.log('  transfer row mentions:', transferDetail.slice(0, 140));
  if (!transferDetail.includes('Waiting for the DGS')) {
    throw new Error('the §5.2 transfer row does not mention the unreviewed external courses');
  }
  await s.shot('external-added');

  // 3b) The Notre Dame import's own pre-entry course does NOT fill the
  // Previous Undergraduate row (blue/red-team review, 2026-10-08: that row's
  // Remove deleted it, and a real bachelor's transcript could not be added):
  // the row still offers its import, and CSE 30321 stays on the record.
  {
    const ugRow = await s.evalJs(`[...document.querySelectorAll('.external-slot')].find((e) => e.textContent.includes('Previous Undergraduate Transcript'))?.textContent ?? ''`);
    if (/University of Notre Dame/.test(ugRow) || !(await s.evalJs(`!!document.querySelector('[data-key="ext.import.bachelors"]')`))) throw new Error('the Notre Dame transcript’s own course must not fill the Previous Undergraduate row: ' + ugRow.slice(0, 160));
    if (!(await s.evalJs(`[...document.querySelectorAll('table.courses .cid')].some((e) => e.textContent === 'CSE 30321')`))) throw new Error('the prior Notre Dame undergraduate course must stay on the record');
    console.log('  the prior ND undergraduate course stays with the Notre Dame transcript; the Undergraduate row stays free');
  }

  // 3c') A transcript marked UNOFFICIAL (DGS 2026-10-16): it may be used to
  //     check and simulate, and for the DGS's informal review — never for
  //     official processing. The preview says so, the row keeps saying so
  //     after Add, the review request notes it, and Remove takes it all back.
  await s.setFileInput('.external-file-phd', externalUnofficialPdf);
  await s.waitFor(`document.querySelector('.external-card .transcript-preview')`);
  const unofficialPreview = await s.evalJs(`document.querySelector('[data-key="ext.preview.unofficial"]')?.textContent ?? ''`);
  if (unofficialPreview !== 'This transcript appears to be marked “unofficial” — the self-check reads that from its wording, so this may be a false alarm. You can use it here to check your requirements and to simulate, and the DGS can review it informally, but an unofficial copy will not be accepted for official processing — transfer credit is processed only on the official transcript, which that university’s registrar sends directly to the Graduate School.') throw new Error('the preview must warn about the unofficial transcript: ' + unofficialPreview);
  await s.shotElement('unofficial-preview', '.external-card .transcript-preview');
  await s.evalJs(`[...document.querySelectorAll('.external-card button')].find(b => /^Add \\d+ selected course/.test(b.textContent)).click()`);
  await s.waitFor(`!document.querySelector('.external-card .transcript-preview') && !!document.querySelector('[data-key="ext.unofficial.phd"]')`);
  const unofficialRow = await s.evalJs(`document.querySelector('[data-key="ext.unofficial.phd"]')?.textContent ?? ''`);
  if (unofficialRow !== 'Read as an unofficial copy (this may be a false alarm) — for the DGS’s informal review only; an unofficial copy will not be accepted for official processing until the registrar sends the official transcript to the Graduate School.') throw new Error('the Ph.D. row must keep the unofficial warning: ' + unofficialRow);
  await s.evalJs(`(() => { const c = [...document.querySelectorAll('.card')].find(c => c.querySelector('h2')?.textContent.includes('Transcripts')); if (c) c.id = 'shot-transcripts'; })()`);
  await s.shotElement('unofficial-row', '#shot-transcripts');
  await s.waitFor(`document.querySelector('#dgs-review .cid')`);
  await recordCopies(s);
  await s.evalJs(`document.querySelector('[data-key="review.copy"]').click()`);
  await s.waitFor(`document.querySelector('dialog.copy-check[open]')`);
  const reviewWithUnofficial = (await copiedMessage(s)).text;
  await s.evalJs(`document.querySelector('[data-key="copy.ok"]').click()`);
  await s.waitFor(`!document.querySelector('dialog.copy-check')`);
  if (!reviewWithUnofficial.includes('Note: the prior Ph.D. transcript I imported into the self-check appears to be an unofficial copy — the self-check’s reading of its wording, which may be a false alarm. If so, it is for your informal review — I understand it will not be accepted for official processing; the university’s registrar will send the official transcript directly to the Graduate School.')) throw new Error('the review request must note the unofficial copy: ' + reviewWithUnofficial.slice(0, 900));
  await s.evalJs(`document.querySelector('[data-key="ext.remove.phd"]').click()`);
  await s.waitFor(`!document.querySelector('[data-key="ext.unofficial.phd"]') && !!document.querySelector('[data-key="ext.import.phd"]')`);
  console.log('  unofficial transcript: preview and row warnings, the review request’s note; Remove takes them back');

  // 3d) A text-layer PDF with NO readable course line (DGS 2026-09-16) is
  //     offered OCR, with its own lead sentence; Cancel leaves nothing behind.
  await s.setFileInput('.external-file-phd', noLinesPdf);
  await s.waitFor(`document.querySelector('.ocr-optin')`);
  const noLines = await s.evalJs(`document.querySelector('.ocr-optin')?.textContent ?? ''`);
  if (!/No course-like lines could be read from “no-lines-transcript\.pdf” — its layout is new to the parser/.test(noLines) || !/English-language transcripts only/.test(noLines)) throw new Error('a no-lines PDF must be offered OCR with its own reason: ' + noLines.slice(0, 160));
  console.log('  text PDF with no course lines → OCR offered');
  await s.evalJs(`document.querySelector('[data-key="ext.scan.cancel"]').click()`);
  await s.waitFor(`!document.querySelector('.ocr-optin')`);
  // …and under a 64-character name with no space, on a phone (red-team RT-229):
  // the offer quotes the name, which pushed the page sideways.
  const longName = runFile('e2e-' + 'x'.repeat(56) + '.pdf');
  copyFileSync(noLinesPdf, longName);
  await s.setViewport({ width: 390, height: 844, mobile: true, settleMs: 250 });
  try {
    await s.setFileInput('.external-file-phd', longName);
    await s.waitFor(`document.querySelector('.ocr-optin')`);
    await s.settle(200);
    const fit = JSON.parse(await s.evalJs(`JSON.stringify({ scrollW: document.documentElement.scrollWidth, clientW: document.documentElement.clientWidth, named: document.querySelector('.ocr-optin').textContent.includes(${JSON.stringify('x'.repeat(56))}) })`));
    await s.evalJs(`document.querySelector('.ocr-optin').scrollIntoView({ block: 'center' })`);
    await s.shot('phone-external-long-name');
    if (!fit.named || fit.scrollW > fit.clientW) throw new Error('a long file name in the OCR offer must wrap on a phone, not push the page sideways (RT-229): ' + JSON.stringify(fit));
    console.log(`  a 64-character file name in the OCR offer wraps on a 390 px phone (${fit.scrollW} px)`);
    await s.evalJs(`document.querySelector('[data-key="ext.scan.cancel"]').click()`);
    await s.waitFor(`!document.querySelector('.ocr-optin')`);
  } finally {
    await s.setViewport({ width: 1400, height: 1900, settleMs: 250 });
  }

  // 3e) A course outline, not a transcript (DGS 2026-10-10, answer 4a): one
  //     course-like line, no university named, no GPA or totals — the upload
  //     says so and imports nothing: no preview, no OCR offer.
  await s.setFileInput('.external-file-phd', outlinePdf);
  await s.waitFor(`document.querySelector('[data-key="ext.error.phd"]')`);
  const outline = await s.evalJs(`document.querySelector('[data-key="ext.error.phd"]')?.textContent ?? ''`);
  if (!/“course-outline\.pdf” does not look like a transcript/.test(outline) || !/Nothing was imported\. If it is your transcript, add the course by hand below\./.test(outline)) throw new Error('a course outline must be refused with its own message: ' + outline.slice(0, 200));
  if (await s.evalJs(`!!document.querySelector('.ocr-optin') || !!document.querySelector('.transcript-preview')`)) throw new Error('a course outline must open no preview and no OCR offer');
  await s.shot('external-not-a-transcript');
  console.log('  course outline → "does not look like a transcript", nothing imported');
  await s.evalJs(`document.querySelector('[data-key="ext.error.phd"] button').click()`);
  await s.waitFor(`!document.querySelector('[data-key="ext.error.phd"]')`);

  // 4) Scanned transcript (Bachelor's slot) → explicit OCR opt-in (English only)
  //    → OCR in the browser (self-hosted WASM) → flagged preview → add.
  await s.setFileInput('.external-file-bachelors', scanPdf);
  await s.waitFor(`document.querySelector('.ocr-optin')`);
  const optinText = await s.evalJs(`document.querySelector('.ocr-optin')?.textContent`);
  if (!optinText.includes('English-language transcripts only')) {
    throw new Error('the OCR opt-in must state English-only');
  }
  await s.shot('external-ocr-optin');
  // 4a) A page that may not compile WebAssembly — a host's Content-Security-
  //     Policy without 'wasm-unsafe-eval' (cross-browser review, 2026-10-10):
  //     OCR says it cannot run, at once, instead of hanging at 0 % and blocking
  //     every import. Stood in for by a WebAssembly.Module that refuses.
  await s.evalJs(`(() => { window.__e2eWasmModule = WebAssembly.Module; WebAssembly.Module = function () { throw new WebAssembly.CompileError('refused (e2e)'); }; })()`);
  try {
    await s.evalJs(`[...document.querySelectorAll('.ocr-optin button')].find(b => b.textContent === 'Try OCR (English only)').click()`);
    await s.waitFor(`document.querySelector('[data-key="ext.error.bachelors"]')?.textContent.includes('The text reader could not run in this browser')`, 15000);
  } finally {
    await s.evalJs(`(() => { WebAssembly.Module = window.__e2eWasmModule; delete window.__e2eWasmModule; })()`);
  }
  console.log('  OCR where WebAssembly may not run: "The text reader could not run in this browser" at once');
  if (await s.evalJs(`!!document.querySelector('.ocr-optin')`)) throw new Error('where the text reader cannot run, the scan is not offered OCR again');
  await s.evalJs(`document.querySelector('[data-key="ext.error.bachelors"] button').click()`);
  await s.waitFor(`!document.querySelector('[data-key="ext.error.bachelors"]')`);
  // 4a′) An engine file that does not download (red-team RT-120): the worker,
  //      then the core's two files, taken out of the served build (vite preview serves
  //      them no-cache, so a renamed file answers 404). The message names the
  //      download and the way on, and the scan's offer stays, to try again.
  await s.setFileInput('.external-file-bachelors', scanPdf);
  await s.waitFor(`document.querySelector('.ocr-optin')`);
  for (const name of ['worker.min.js', 'tesseract-core-simd-lstm.js', 'tesseract-core-simd-lstm.wasm']) {
    const file = fileURLToPath(new URL(`../../dist/ocr/${name}`, import.meta.url));
    renameSync(file, file + '.e2e-away');
    try {
      await s.evalJs(`[...document.querySelectorAll('.ocr-optin button')].find(b => b.textContent === 'Try OCR (English only)').click()`);
      await s.waitFor(`!!document.querySelector('[data-key="ext.error.bachelors"]') && !document.querySelector('.ocr-progress')`, 30000);
    } finally {
      renameSync(file + '.e2e-away', file);
    }
    const missing = JSON.parse(await s.evalJs(`JSON.stringify({ error: document.querySelector('[data-key="ext.error.bachelors"]').textContent, offer: !!document.querySelector('.ocr-optin [data-key="ext.scan.ocr"]'), focused: document.activeElement?.dataset.key ?? '' })`));
    if (!missing.error.includes('The text reader could not be downloaded — check your connection and try again.') || missing.error.includes('in this browser') || !missing.offer) throw new Error(`a missing ${name} must name the download and keep the offer (red-team RT-120): ` + JSON.stringify(missing));
  }
  console.log('  OCR whose worker or core does not download: "could not be downloaded — … try again", the offer kept');
  await s.evalJs(`document.querySelector('[data-key="ext.scan.cancel"]').click()`);
  await s.evalJs(`document.querySelector('[data-key="ext.error.bachelors"] button').click()`);
  await s.waitFor(`!document.querySelector('[data-key="ext.error.bachelors"]') && !document.querySelector('.ocr-optin')`);
  // 4b) The English model fails to download (red-team RT-105): a refused,
  //     missing or cut-off eng.traineddata.gz left the start at "Starting the
  //     text reader… 0%" for good, every import blocked. Stood in for by the
  //     file taken out of the served build for this step (since RT-294 the
  //     model is never kept in IndexedDB; deleting tesseract.js's database
  //     first stays, for a run of an older build).
  {
    const model = fileURLToPath(new URL('../../dist/ocr/eng.traineddata.gz', import.meta.url));
    await s.evalJs(`new Promise((r) => { const q = indexedDB.deleteDatabase('keyval-store'); q.onsuccess = q.onerror = q.onblocked = () => r(true); })`);
    await s.setFileInput('.external-file-bachelors', scanPdf);
    await s.waitFor(`document.querySelector('.ocr-optin')`);
    renameSync(model, model + '.e2e-away');
    try {
      await s.evalJs(`[...document.querySelectorAll('.ocr-optin button')].find(b => b.textContent === 'Try OCR (English only)').click()`);
      await s.waitFor(`!!document.querySelector('[data-key="ext.error.bachelors"]')`, 30000);
    } finally {
      renameSync(model + '.e2e-away', model);
    }
    const after = JSON.parse(await s.evalJs(`JSON.stringify({ progress: !!document.querySelector('.ocr-progress'), preview: !!document.querySelector('.external-card .transcript-preview'), offer: !!document.querySelector('.ocr-optin'), error: document.querySelector('[data-key="ext.error.bachelors"]').textContent })`));
    if (after.progress || after.preview || !after.offer || !after.error.includes('could not be downloaded')) throw new Error('a text reader whose model does not download must end in the row’s message, with the offer to try again (RT-105, RT-120): ' + JSON.stringify(after));
    // The offer's Cancel then frees every import.
    await s.evalJs(`document.querySelector('[data-key="ext.scan.cancel"]').click()`);
    await s.waitFor(`!document.querySelector('.ocr-optin')`);
    if (await s.evalJs(`document.body.textContent.includes('One transcript at a time')`)) throw new Error('with the offer cancelled the imports are free');
    console.log('  OCR whose model fails to download: the row’s message, at once, the offer kept; its Cancel frees the imports');
    await s.evalJs(`document.querySelector('[data-key="ext.error.bachelors"] button').click()`);
    await s.waitFor(`!document.querySelector('[data-key="ext.error.bachelors"]')`);
  }
  await s.setFileInput('.external-file-bachelors', scanPdf);
  await s.waitFor(`document.querySelector('.ocr-optin')`);
  // A model an earlier build kept in IndexedDB is never read, and deleted
  // (red-team RT-294): stand-in bytes there must not stop this run.
  await s.evalJs(SEED_OCR_MODEL);
  // Every text the progress line shows while OCR runs (red-team RT-119): the
  // start-up label only while the engine starts, never over a page's reading.
  await s.evalJs(`(() => {
    window.__ocrProgressTexts = [];
    const note = () => {
      const t = (document.querySelector('.ocr-progress')?.textContent ?? '').trim();
      const seen = window.__ocrProgressTexts;
      if (t !== '' && seen[seen.length - 1] !== t) seen.push(t);
    };
    window.__ocrProgressWatch = new MutationObserver(note);
    window.__ocrProgressWatch.observe(document.body, { subtree: true, childList: true, characterData: true });
  })()`);
  await s.evalJs(
    `[...document.querySelectorAll('.ocr-optin button')].find(b => b.textContent === 'Try OCR (English only)').click()`,
  );
  // Model load + three-page-equivalent OCR takes a while in headless Chrome.
  await s.waitFor(`document.querySelector('.external-card .transcript-preview')`, 120000);
  const progressTexts = JSON.parse(await s.evalJs(`(() => { window.__ocrProgressWatch.disconnect(); return JSON.stringify(window.__ocrProgressTexts); })()`));
  const firstPage = progressTexts.findIndex((t) => t.startsWith('Reading page'));
  if (firstPage < 0) throw new Error('the OCR progress line must say "Reading page …": ' + JSON.stringify(progressTexts));
  const restarted = progressTexts.slice(firstPage).filter((t) => t.includes('Starting the text reader'));
  if (restarted.length > 0) throw new Error('the start-up label must not come back while a page is read (red-team RT-119): ' + JSON.stringify(progressTexts));
  console.log(`  OCR progress: ${progressTexts.length} texts; the start-up label only before "${progressTexts[firstPage]}"`);
  if (await s.evalJs(OCR_MODEL_KEPT)) throw new Error('the text reader must not keep its model in IndexedDB, and must delete the copy an earlier build kept (red-team RT-294)');
  console.log('  OCR model: read through the HTTP cache; the copy an earlier build kept in IndexedDB is gone');
  const ocrBanner = await s.evalJs(`document.querySelector('.ocr-banner')?.textContent ?? ''`);
  if (!ocrBanner.includes('English transcripts only')) throw new Error('OCR preview banner missing');
  const ocrUni = await s.evalJs(`[...document.querySelectorAll('.external-card .field input')].map(i => i.value)[0]`);
  const ocrRows = await s.evalJs(`document.querySelectorAll('.external-card .transcript-preview table tr:not([hidden])').length - 1`);
  console.log('  OCR university:', ocrUni, '| rows shown:', ocrRows);
  if (ocrUni !== 'Purdue University') throw new Error(`OCR university guess wrong: '${ocrUni}'`);
  // Undergrad relevance filter (2026-09-04): OCR reads 3 courses, but only
  // the two whose titles match the core keywords are offered — 'Special
  // Topics in Systems' is left out (undergraduate credits never transfer).
  if (ocrRows !== 2) throw new Error(`expected 2 core-relevant OCR courses in the preview, got ${ocrRows}`);
  const bachNote = await s.evalJs(`document.querySelector('.external-card .transcript-preview .hint.warn')?.textContent ?? ''`);
  if (!bachNote.includes('do not transfer') || !bachNote.includes('1 other course was read and left out')) {
    throw new Error('bachelors preview note missing/wrong: ' + bachNote.slice(0, 160));
  }
  // The left-out row is kept, not dropped (blue-team review 2026-10-17, U3):
  // hidden behind "Show the 1 course that was left out", and once shown it is
  // the locked, greyed row of the mixed case — unticked, its reason on hover —
  // so a core course under an unusual title can be found and its "Taken as"
  // changed. Hidden again, the shown count is back to 2.
  const omittedRows = () => s.evalJs(`JSON.stringify((() => {
    const rows = [...document.querySelectorAll('.external-card .transcript-preview table tr')].slice(1);
    const toggle = document.querySelector('[data-key="ext.preview.omitted.toggle"]');
    return {
      all: rows.length,
      shown: rows.filter((tr) => !tr.hidden).length,
      toggle: toggle?.textContent ?? null,
      expanded: toggle?.getAttribute('aria-expanded') ?? null,
      hidden: rows.filter((tr) => tr.hidden).map((tr) => ({ id: tr.querySelector('input[data-key$=".id"]')?.value ?? '', blocked: tr.classList.contains('blocked-row') })),
      leftOut: rows.filter((tr) => tr.classList.contains('blocked-row')).map((tr) => ({ id: tr.querySelector('input[data-key$=".id"]')?.value ?? '', hidden: tr.hidden, ticked: tr.querySelector('.cell-check input')?.checked, locked: tr.querySelector('.cell-check input')?.disabled, why: (tr.getAttribute('title') ?? '').slice(0, 60) })),
    };
  })())`).then(JSON.parse);
  const tucked = await omittedRows();
  console.log('  OCR left-out row:', JSON.stringify(tucked));
  if (tucked.all !== 3 || tucked.shown !== 2 || tucked.toggle !== 'Show the 1 course that was left out' || tucked.expanded !== 'false' || tucked.hidden.length !== 1 || !tucked.hidden[0].blocked) throw new Error('the left-out undergraduate row must be kept behind the toggle: ' + JSON.stringify(tucked));
  await s.evalJs(`document.querySelector('[data-key="ext.preview.omitted.toggle"]').click()`);
  await s.settle();
  const shownAll = await omittedRows();
  if (shownAll.shown !== 3 || shownAll.toggle !== 'Hide the 1 course that was left out' || shownAll.expanded !== 'true' || shownAll.leftOut.length !== 1 || shownAll.leftOut[0].hidden || shownAll.leftOut[0].ticked !== false || shownAll.leftOut[0].locked !== true || !shownAll.leftOut[0].why.startsWith('Not selectable')) throw new Error('shown, the left-out row must be the locked greyed row with its reason: ' + JSON.stringify(shownAll));
  if ((await s.evalJs(`document.activeElement?.dataset?.key`)) !== 'ext.preview.omitted.toggle') throw new Error('the toggle must keep focus through the re-render');
  await s.shotElement('external-ocr-left-out', '.external-card .transcript-preview');
  await s.evalJs(`document.querySelector('[data-key="ext.preview.omitted.toggle"]').click()`);
  await s.settle();
  if ((await omittedRows()).shown !== 2) throw new Error('hidden again, the shown rows are the two relevant ones');
  console.log('  left-out row: behind the toggle, shown locked on request, hidden again');
  // The scanned line beside each OCR row (Batch C answer (5), DGS 2026-10-09;
  // the e2e leg 2026-10-10): a flagged row (⚠, under the confidence floor)
  // shows its strip at once — a canvas drawn from the page copy, with ink on
  // it — and any other row the "show the scanned line" toggle (W-CL413/414).
  const strips = JSON.parse(await s.evalJs(`JSON.stringify((() => {
    const ink = (c) => { const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let n = 0; for (let k = 0; k < d.length; k += 4) if (d[k] < 128) n++; return n; };
    return {
      head: !!document.querySelector('.external-card .transcript-preview th.scan-head'),
      rows: [...document.querySelectorAll('.external-card .transcript-preview table tr:not([hidden])')].slice(1).map((tr) => {
        const cell = tr.querySelector('td.cell-scan');
        const canvas = cell?.querySelector('.scan-strip > canvas');
        const box = canvas?.getBoundingClientRect();
        return {
          id: tr.querySelector('input[data-key$=".id"]')?.value ?? '',
          flagged: tr.classList.contains('ocr-low'),
          toggle: cell?.querySelector('details.scan-line > summary')?.textContent ?? null,
          canvas: canvas ? { w: canvas.width, h: canvas.height, shownW: Math.round(box.width), shownH: Math.round(box.height), ink: ink(canvas), label: canvas.getAttribute('aria-label') } : null,
        };
      }),
    };
  })())`));
  console.log('  OCR scanned-line strips:', JSON.stringify(strips));
  const flaggedRows = strips.rows.filter((r) => r.flagged);
  if (!strips.head || flaggedRows.length === 0) throw new Error('the OCR preview must carry the scanned-line column and at least one flagged row on this scan: ' + JSON.stringify(strips));
  for (const r of flaggedRows) {
    if (!r.canvas || r.canvas.w < 200 || r.canvas.h < 20 || r.canvas.shownW < 100 || r.canvas.shownH < 10 || r.canvas.ink < 200 || r.canvas.label !== 'The scanned line this row was read from') throw new Error('a flagged OCR row must show its scanned line at once, drawn: ' + JSON.stringify(r));
  }
  for (const r of strips.rows.filter((x) => !x.flagged)) {
    if (r.toggle !== 'show the scanned line' || r.canvas) throw new Error('an unflagged OCR row keeps its scanned line behind the toggle: ' + JSON.stringify(r));
  }
  await s.shotElement('external-ocr-strip', '.external-card .transcript-preview');
  // At phone width the strip takes the row's full width and shrinks to fit it:
  // the whole line in view, nothing scrolls sideways — the strip's box or the
  // page (DGS 2026-10-10: "yes, shrink").
  await s.setViewport({ width: 390, height: 1900, mobile: true, settleMs: 300 });
  const phoneStrip = JSON.parse(await s.evalJs(`JSON.stringify((() => {
    const c = document.querySelector('.external-card .transcript-preview tr.ocr-low:not([hidden]) .scan-strip > canvas');
    const r = c?.getBoundingClientRect();
    const box = c?.parentElement;
    return { pageSideways: document.documentElement.scrollWidth - window.innerWidth, stripSideways: box ? box.scrollWidth - box.clientWidth : -1, overBox: r && box ? Math.round(r.right - box.getBoundingClientRect().right) : -1, shownW: r ? Math.round(r.width) : 0, shownH: r ? Math.round(r.height) : 0, left: r ? Math.round(r.left) : -1 };
  })())`));
  console.log('  OCR strip at 390 px:', JSON.stringify(phoneStrip));
  if (phoneStrip.pageSideways > 0 || phoneStrip.stripSideways !== 0 || phoneStrip.overBox > 1 || phoneStrip.shownW < 100 || phoneStrip.shownH < 10 || phoneStrip.left < 0) throw new Error('the scanned-line strip at phone width: ' + JSON.stringify(phoneStrip));
  // The crop is of the preview alone: the window's floating panels (Next
  // steps, the warnings, the toasts, the phone's score bar) are held out of
  // it — WebKit's element shot paints them over a 1900-px-tall phone frame.
  await s.evalJs(hideForShot('no-float', '.attention.floating, .warnings.floating, .toast-stack, .sticky-score { visibility: hidden !important; }'));
  await s.shotElement('phone-external-ocr-strip', '.external-card .transcript-preview');
  await s.evalJs(showAfterShot('no-float'));
  await s.setViewport({ width: 1400, height: 1900, settleMs: 300 });
  // The whole frame from the preview's top (the crops above leave the page scrolled).
  await s.evalJs(`document.querySelector('.external-card .transcript-preview').scrollIntoView({ block: 'start' })`);
  await s.shot('external-ocr-preview');
  // A ticked row with an empty Credits box holds Add up (blue-team review
  // 2026-10-17, U1): it used to be dropped, said only in the four-second
  // toast after the preview had closed. The button counts the complete rows
  // and says how many ticked rows still need something; Add refuses, names
  // the row, marks its empty box and focuses it. OCR usually leaves one
  // credits box empty on this scan; if it read them all, one is blanked by
  // hand so the leg always runs.
  const blank = JSON.parse(await s.evalJs(`JSON.stringify((() => {
    const rows = [...document.querySelectorAll('.external-card .transcript-preview table tr:not([hidden])')].slice(1).filter((tr) => tr.querySelector('.cell-check input')?.checked);
    let tr = rows.find((t) => t.querySelector('input[data-key$=".credits"]')?.value === '');
    let blankedByHand = false;
    if (!tr) {
      tr = rows[0];
      const c = tr.querySelector('input[data-key$=".credits"]');
      c.value = '';
      c.dispatchEvent(new Event('change'));
      blankedByHand = true;
    }
    const incomplete = rows.filter((t) => ['.credits', '.year'].some((f) => t.querySelector('input[data-key$="' + f + '"]')?.value === '') || t.querySelector('select[data-key$=".grade"]')?.value === '').length;
    return {
      id: tr.querySelector('input[data-key$=".id"]').value,
      key: tr.querySelector('input[data-key$=".credits"]').dataset.key,
      blankedByHand,
      ticked: rows.length,
      incomplete,
      labels: [...document.querySelectorAll('.external-card .transcript-preview button')].filter((b) => /^Add \\d+ selected course/.test(b.textContent)).map((b) => b.textContent),
    };
  })())`));
  console.log('  OCR row with an empty credits box:', JSON.stringify(blank));
  const expectedLabel = `Add ${blank.ticked - blank.incomplete} selected course${blank.ticked - blank.incomplete === 1 ? '' : 's'} — ${blank.incomplete} ticked row${blank.incomplete === 1 ? '' : 's'} still need${blank.incomplete === 1 ? 's' : ''} a grade, credits, a semester or a year`;
  if (blank.labels.length !== 2 || blank.labels.some((l) => l !== expectedLabel)) throw new Error(`both Add buttons must count the complete rows and say what is missing — expected “${expectedLabel}”: ` + JSON.stringify(blank.labels));
  await s.evalJs(`document.querySelector('[data-key="ext.preview.add.top"]').click()`);
  await s.settle();
  const refused = JSON.parse(await s.evalJs(`JSON.stringify((() => {
    const box = document.querySelector('[data-key="${blank.key}"]');
    return {
      previewOpen: !!document.querySelector('.external-card .transcript-preview'),
      error: document.querySelector('.external-card .transcript-preview .import-error')?.textContent ?? '',
      invalid: box?.getAttribute('aria-invalid') ?? null,
      focused: document.activeElement?.dataset?.key ?? document.activeElement?.tagName ?? '',
      rowsOnPage: document.querySelectorAll('table.courses .cid').length,
    };
  })())`));
  console.log('  Add refused:', JSON.stringify(refused));
  if (!refused.previewOpen || !refused.error.startsWith('Fill in what is missing before adding — ') || !refused.error.includes(`${blank.id} needs credits`) || refused.invalid !== 'true' || refused.focused !== blank.key) throw new Error('Add must wait for the ticked row, name it, mark and focus its empty box: ' + JSON.stringify(refused));
  await s.shotElement('external-ocr-incomplete', '.external-card .transcript-preview');
  // A 0 typed into that box is kept (red-team RT-123): no refusal, the box
  // valid — a 0-credit course is allowed and asked about at Add (DGS
  // 2026-09-11). Cleared again, the box is "not filled in yet" as before.
  const zeroTyped = JSON.parse(await s.evalJs(`JSON.stringify((() => {
    const box = document.querySelector('[data-key="${blank.key}"]');
    box.value = '0';
    box.dispatchEvent(new Event('change'));
    const kept = { invalid: box.getAttribute('aria-invalid'), refused: [...document.querySelectorAll('.toast')].some((t) => t.textContent.includes('was not added')) };
    box.value = '';
    box.dispatchEvent(new Event('change'));
    return kept;
  })())`));
  if (zeroTyped.invalid !== null || zeroTyped.refused) throw new Error('a 0 typed into a preview’s Credits box must be kept, not refused (red-team RT-123): ' + JSON.stringify(zeroTyped));
  // Do what the preview tells every student to do: check the fields and fix
  // what OCR got wrong (an empty credits box blocks that row from being added).
  const fixed = await s.evalJs(`(() => {
    let n = 0;
    for (const tr of [...document.querySelectorAll('.external-card .transcript-preview table tr')].slice(1)) {
      // Per-row boxes by data-key for the same reason (and the credits box's
      // max is 15 since 2026-09-18, not 30).
      const credits = tr.querySelector('input[data-key$=".credits"]');
      if (credits && credits.value === '') { credits.value = '3'; credits.dispatchEvent(new Event('change')); n++; }
      const year = tr.querySelector('input[data-key$=".year"]');
      if (year && year.value === '') { year.value = '2023'; year.dispatchEvent(new Event('change')); n++; }
    }
    return n;
  })()`);
  console.log('  OCR fields fixed by hand in the preview:', fixed);
  // Filled in, the mark goes and both labels count the row (no re-render).
  const filled = JSON.parse(await s.evalJs(`JSON.stringify({ invalid: document.querySelector('[data-key="${blank.key}"]')?.getAttribute('aria-invalid') ?? null, labels: [...document.querySelectorAll('.external-card .transcript-preview button')].filter((b) => /^Add \\d+ selected course/.test(b.textContent)).map((b) => b.textContent) })`));
  if (filled.invalid !== null || filled.labels.some((l) => l !== `Add ${blank.ticked} selected courses`)) throw new Error('filling the box must clear the mark and the label must count the row: ' + JSON.stringify(filled));
  console.log('  filled in: mark gone, both Add buttons read', filled.labels[0]);
  await s.evalJs(
    `[...document.querySelectorAll('.external-card button')].find(b => /^Add \\d+ selected course/.test(b.textContent)).click()`,
  );
  await s.waitFor(`[...document.querySelectorAll('h3.subhead')].some(h => h.textContent.includes('Purdue University — Previous Undergraduate Transcript'))`);
  const ocrLines = (await groupLines('Purdue University — Previous Master’s Transcript')).length + (await groupLines('Purdue University — Previous Undergraduate Transcript')).length;
  if (ocrLines !== 5) throw new Error(`expected 5 external course lines (3 typed + 2 core-relevant OCR), got ${ocrLines}`);
  console.log('  5 external courses (3 typed + 2 core-relevant OCR) in the coursework table');
  // The strips were in memory only (Batch C answer (5)): gone with the
  // preview, and nothing of the scan reached the saved record.
  const savedAfterOcr = await s.evalJs(`localStorage.getItem('cse-degree-audit/v1/student') ?? ''`);
  if ((await s.evalJs(`document.querySelectorAll('.scan-strip, canvas.scan-strip-image').length`)) !== 0) throw new Error('the scanned-line strips must leave with the preview');
  if (savedAfterOcr === '' || /data:image|ocrRead|sourceLines|lowConfidence/.test(savedAfterOcr)) throw new Error('the saved record must hold no image, data: URL or OCR field after an OCR import');
  console.log('  after Add: no strip left on the page; the saved record holds no image or OCR field');
  // Undergrad core-title rule (2026-09-03; relevance filter 2026-09-04): only
  // the two keyword-matching bachelors courses were added, and both join the
  // request — MATH + EECS 58200 (2) + masters slot (3) + those two = 7 pending.
  const combined7 = await s.evalJs(`document.querySelector('.dgs-review')?.textContent ?? ''`);
  if (!combined7.includes('Initiate the review request for 7 courses')) {
    throw new Error('expected 7 pending after OCR (undergrad core-title rule): ' + combined7.slice(0, 140));
  }
  console.log('  undergrad core-title courses joined the review request (7 pending)');
  await s.shot('external-ocr-added');

  // 5) Banner two-column official transcript (Ph.D. slot, 2026-09-05): read
  // column by column through real pdfjs; the student's nd.edu e-mail in its
  // header must NOT redirect it to the ND row; the transfer-credit block is
  // left out with a note; the institution comes from the legend page.
  await s.setFileInput('.external-file-phd', bannerPdf);
  await s.waitFor(`[...document.querySelectorAll('.external-card h3')].some(h => h.textContent.includes('Previous Ph.D. Transcript'))`);
  const redirected = await s.evalJs(`[...document.querySelectorAll('.import-error')].some(e => e.textContent.includes('This is a Notre Dame transcript'))`);
  if (redirected) throw new Error('the Banner transcript was redirected to the ND row because of an nd.edu e-mail');
  const bannerUni = await s.evalJs(`[...document.querySelectorAll('.external-card .field input')].map(i => i.value)[0]`);
  const bannerRows = await s.evalJs(`document.querySelectorAll('.external-card .transcript-preview table tr').length - 1`);
  const bannerIds = await s.evalJs(
    `[...document.querySelectorAll('.external-card .transcript-preview table tr')].slice(1).map(tr => tr.querySelector('.cell-course input')?.value ?? tr.querySelector('.cell-course .course-id')?.textContent)`,
  );
  const transferNote = await s.evalJs(`[...document.querySelectorAll('.external-card .transcript-preview .hint.warn')].map(e => e.textContent).join(' | ')`);
  console.log('  Banner two-column transcript:', bannerUni, '|', bannerRows, 'rows |', JSON.stringify(bannerIds));
  if (bannerUni !== 'Example Institute of Technology') throw new Error('Banner institution not found on the legend page: ' + bannerUni);
  if (bannerRows !== 10) throw new Error(`expected 10 institution-credit rows from the Banner transcript, got ${bannerRows}`);
  // Its terms and its total add up (item 11, 2026-10-11): the check says nothing.
  if (await s.evalJs(`!!document.querySelector('[data-key="ext.preview.totals"]')`)) throw new Error('the Banner transcript adds up — no totals warning may show: ' + (await s.evalJs(`document.querySelector('[data-key="ext.preview.totals"]').textContent`)));
  // W-CL372 (F5, 2026-10-09): the heading is named generically since Minerva's "Credits/Exemptions" block is skipped like a transfer block.
  if (!/2 rows listed under a transfer-credit or credits\/exemptions heading, or in a term taken at another school, were left out/.test(transferNote)) {
    throw new Error('transfer-credit block note missing: ' + transferNote);
  }
  await s.shot('banner-preview');
  await s.evalJs(`[...document.querySelectorAll('.external-card button')].find(b => b.textContent === 'Cancel').click()`);
  await s.waitFor(`!document.querySelector('.external-card .transcript-preview')`);

  // 6) The same transcript over a text watermark (tiled institution name +
  // a diagonal banner, 2026-09-05): must read exactly like the clean one.
  await s.setFileInput('.external-file-phd', watermarkedPdf);
  await s.waitFor(`[...document.querySelectorAll('.external-card h3')].some(h => h.textContent.includes('Previous Ph.D. Transcript'))`);
  const wmUni = await s.evalJs(`[...document.querySelectorAll('.external-card .field input')].map(i => i.value)[0]`);
  const wmIds = await s.evalJs(
    `[...document.querySelectorAll('.external-card .transcript-preview table tr')].slice(1).map(tr => tr.querySelector('.cell-course input')?.value ?? tr.querySelector('.cell-course .course-id')?.textContent)`,
  );
  console.log('  watermarked Banner transcript:', wmUni, '|', JSON.stringify(wmIds));
  if (wmUni !== bannerUni || JSON.stringify(wmIds) !== JSON.stringify(bannerIds)) {
    throw new Error('the watermarked transcript did not read like the clean one');
  }
  await s.shot('banner-watermarked-preview');
  await s.evalJs(`[...document.querySelectorAll('.external-card button')].find(b => b.textContent === 'Cancel').click()`);
  await s.waitFor(`!document.querySelector('.external-card .transcript-preview')`);

  // 7) A COMBINED B.S.+M.S. transcript from one university (2026-09-05): the
  //    Master's slot is freed, then the PDF's bachelor's conferral line splits
  //    the rows — undergraduate rows can only serve §4.4.1 (the irrelevant one
  //    starts unticked), graduate rows are §5.2 transfer candidates — and the
  //    M.S. conferral marks the prior degree completed.
  await s.evalJs(`(() => {
    const slot = [...document.querySelectorAll('.external-slot')].find((e) => e.textContent.includes('Previous Master’s Transcript'));
    [...slot.querySelectorAll('button')].find((b) => b.textContent === 'Remove').click();
  })()`);
  await s.waitFor(`document.querySelector('[data-key="ext.import.masters"]')`);
  await s.setFileInput('.external-file-masters', combinedPdf);
  await s.waitFor(`document.querySelector('.external-card .transcript-preview .mixed-note')`);
  const combinedRows = await s.evalJs(
    `[...document.querySelectorAll('.external-card .transcript-preview table tr')].slice(1).map(tr => (tr.querySelector('.cell-course input')?.value ?? tr.querySelector('.cell-course .course-id')?.textContent) + ':' + tr.querySelector('select.row-level').value + ':' + (tr.querySelector('input[type=checkbox]').checked ? 'on' : 'off'))`,
  );
  console.log('  combined transcript rows:', JSON.stringify(combinedRows));
  const expectedCombined = ['CS 25100:undergraduate:on', 'CS 30700:undergraduate:off', 'CS 35400:undergraduate:on', 'CS 50300:graduate:on', 'CS 58000:graduate:on'];
  if (JSON.stringify(combinedRows) !== JSON.stringify(expectedCombined)) throw new Error('combined transcript levels/ticks wrong');
  // A combined record makes "Bachelor's degree awarded" required in the preview. What it is
  // pre-filled WITH depends on whether the student has already answered (DGS bug 2026-09-07):
  // a term they set by hand — step 3c above set Spring 2021 — must survive this import, and the
  // transcript's own conferral line (May 2024) must not overwrite it.
  const bsCtl = JSON.parse(await s.evalJs(`JSON.stringify((() => { const y = document.querySelector('[data-key="ext.preview.bachelors.year"]'); return { year: y?.value, required: y?.required, season: document.querySelector('[data-key="ext.preview.bachelors.season"]')?.value, hint: document.querySelector('#ext-bachelors-hint')?.textContent.slice(0, 70) }; })())`));
  console.log('  preview bachelor’s control:', JSON.stringify(bsCtl));
  if (bsCtl.year !== '2021' || bsCtl.season !== 'spring' || bsCtl.required !== true || !bsCtl.hint.startsWith('The same value as “Bachelor’s degree awarded” under Your standing')) throw new Error('the combined preview must keep the term the student set by hand: ' + JSON.stringify(bsCtl));
  await s.shot('combined-preview');
  // The compact (text-layer) rows at the two desktop widths the DGS checks in
  // Safari (2026-09-06): one line per course, the small columns aligned across
  // rows, nothing spilling out of the card — measured, and a cropped screenshot
  // of the preview for the eye (combined-preview-1400.png / -1100.png).
  for (const width of [1400, 1100]) await checkCompactPreview(s, width);
  await s.setViewport({ width: 1400, height: 1900 });
  await s.evalJs(
    `[...document.querySelectorAll('.external-card button')].find(b => /^Add \\d+ selected course/.test(b.textContent)).click()`,
  );
  await s.waitFor(`!document.querySelector('.external-card .transcript-preview')`);
  const combinedToast = await s.evalJs(`document.querySelector('.toast')?.textContent ?? ''`);
  console.log('  combined toast:', combinedToast.slice(0, 160));
  // Prior study is no longer inferred by an import once the earlier-degrees
  // answer exists (DGS 2026-09-22): the consent helper answered "finished".
  if (!combinedToast.includes('(2 undergraduate, 2 graduate)')) throw new Error('combined import must report the level split');
  // An earlier transcript added is a finished step (DGS 2026-10-17). The
  // Ph.D. row is still empty, but it was skipped above, and the Undergraduate
  // row holds courses — so the Next steps list goes on: the review request the
  // new courses added to.
  const afterRow = await nextStepShown(s);
  console.log('  after the combined transcript’s Add, the next step:', JSON.stringify(afterRow));
  if (afterRow.focused !== 'review.copy' || !afterRow.note.startsWith('Next step: Send the review request')) throw new Error('the Ph.D. row was skipped, so it must not be next: ' + JSON.stringify(afterRow));
  if ((await s.evalJs(`JSON.parse(localStorage.getItem('cse-degree-audit/v1/student')).priorMs`)) !== 'completed') throw new Error('prior study must stay as the earlier-degrees answer set it');
  // The hand-set award term (3c) is kept — an import only replaces an inferred one (2026-09-06).
  if (combinedToast.includes('Bachelor’s degree awarded')) throw new Error('a hand-set award term must not be replaced by an import');
  if ((await s.evalJs(`document.querySelector('[data-key="standing.bachelors.year"]')?.value`)) !== '2021') throw new Error('the hand-set award term must survive the combined import');
  const headings = await s.evalJs(`[...document.querySelectorAll('h3.subhead')].map(h => h.textContent)`);
  console.log('  coursework headings:', JSON.stringify(headings));
  if (!headings.includes('Purdue University — Previous Undergraduate Transcript') || !headings.includes('Purdue University — Previous Master’s Transcript')) {
    throw new Error('the combined transcript must split into undergraduate and Master’s coursework groups');
  }
  // "Prior graduate study" is a radio group since 2026-09-05 (item 12).
  // Since 2026-09-22 the fact comes from the earlier-degrees answer (the consent helper says finished), not from the import.
  const priorSel = await s.evalJs(`JSON.parse(localStorage.getItem('cse-degree-audit/v1/student')).priorMs`);
  if (priorSel !== 'completed') throw new Error('prior study should be "completed" from the earlier-degrees answer, got ' + priorSel);
  await s.shot('combined-added');

  // 8) A Notre Dame transcript in a previous-degree slot is REFUSED (DGS
  //    2026-09-22, superseding 2026-09-05): insideND prints one transcript for
  //    every degree, and the Notre Dame row reads the earlier degrees from it.
  //    Unofficial or official, the answer is the same.
  for (const [label, pdf] of [['unofficial', ndPdf], ['official', ndOfficialPdf]]) {
    await s.setFileInput('.external-file-phd', pdf);
    await s.waitFor(`document.querySelector('[data-key="ext.error.phd"]')?.textContent.includes('This is a Notre Dame transcript')`);
    const refusal = await s.evalJs(`document.querySelector('[data-key="ext.error.phd"]').textContent`);
    if (!/belongs in the “Current ND Unofficial Ph\.D\. Transcript” row above, once/.test(refusal)) throw new Error('ND-in-previous-row refusal wording: ' + refusal.slice(0, 160));
    if (await s.evalJs(`!!document.querySelector('.external-card .transcript-preview')`)) throw new Error('a refused Notre Dame transcript must not open a preview');
    console.log(`  ${label} ND transcript in the Ph.D. slot refused: ` + refusal.slice(0, 80));
  }
  await s.shot('nd-in-previous-slot-refused');

  // 9) The Notre Dame transcript is removable like the others (2026-09-06):
  //    Remove takes back exactly what the import added — the 5 program
  //    courses, the prior undergraduate row (CSE 30321; it stays with this
  //    transcript since the blue/red-team review, 3b) and the transcript's
  //    own transfer-credit line — plus the GPA it filled in; the hand-typed
  //    MATH 60610 and the external courses stay.
  //    Undo puts everything back.
  const gpaBefore = await s.evalJs(`document.querySelector('input[step="0.01"]')?.value`);
  const idsBefore = await s.evalJs(`[...document.querySelectorAll('table.courses .cid')].map(e => e.textContent)`);
  const ndRowBefore = await s.evalJs(`document.querySelector('.transcript-upload')?.textContent ?? ''`);
  if (!ndRowBefore.includes('7 courses from your transcript')) throw new Error('ND row count before Remove: ' + ndRowBefore.slice(0, 120));
  const dgsBefore = await s.evalJs(`document.querySelector('.dgs-review')?.textContent ?? ''`);
  await s.evalJs(`document.querySelector('[data-key="import.nd.remove"]').click()`);
  await s.waitFor(`!document.querySelector('[data-key="import.nd.remove"]')`);
  const idsAfterRemove = await s.evalJs(`[...document.querySelectorAll('table.courses .cid')].map(e => e.textContent)`);
  const headingsAfterRemove = await s.evalJs(`[...document.querySelectorAll('h3.subhead')].map(h => h.textContent)`);
  const gpaAfterRemove = await s.evalJs(`document.querySelector('input[step="0.01"]')?.value`);
  const removeToast = await s.evalJs(`document.querySelector('.toast')?.textContent ?? ''`);
  console.log('  after ND Remove:', JSON.stringify(idsAfterRemove), '| GPA:', JSON.stringify(gpaAfterRemove), '|', removeToast.slice(0, 120));
  // The transcript's transfer-credit line (EECS 58200 from Michigan, no degree
  // slot) had its own "graduate coursework (§5.2)" group — gone with it.
  if (idsAfterRemove.length !== idsBefore.length - 7 || idsAfterRemove.some((id) => /^CSE (6|30321)/.test(id)) || headingsAfterRemove.includes('University of Michigan — graduate coursework (CSE §5.2)')) {
    throw new Error('ND Remove must take back exactly the 7 transcript rows: ' + JSON.stringify(headingsAfterRemove));
  }
  if (!idsAfterRemove.includes('MATH 60610') || !idsAfterRemove.includes('CS 58000')) throw new Error('ND Remove must keep hand-typed and external rows');
  if (gpaAfterRemove !== '') throw new Error('ND Remove must clear the GPA the transcript filled in');
  if (!removeToast.startsWith('7 courses from your ND transcript removed, and the GPA it filled in.')) throw new Error('ND Remove toast wrong: ' + removeToast.slice(0, 120));
  const ndRowAfter = await s.evalJs(`document.querySelector('.transcript-upload')?.textContent ?? ''`);
  if (!ndRowAfter.includes('Import from PDF') || ndRowAfter.includes('from your transcript')) throw new Error('ND row after Remove: ' + ndRowAfter.slice(0, 120));
  await s.shot('nd-removed');
  if ((await s.evalJs(`document.querySelector('[data-key="standing.bachelors.year"]')?.value`)) !== '2021') throw new Error('Remove must leave the bachelor’s award term alone');
  // The Undo must survive a re-render (2026-09-06 evening: it used to die with
  // the first keystroke, checkbox or toast after a Remove) — commit an
  // unrelated change, then Undo.
  await s.evalJs(`(() => { const g = document.querySelector('input[step="0.01"]'); g.value = '3.4'; g.dispatchEvent(new Event('change')); })()`);
  await s.waitFor(`document.querySelector('input[step="0.01"]')?.value === '3.4'`);
  if (!(await s.evalJs(`!!document.querySelector('.toast .toast-action')`))) throw new Error('the Undo toast must survive a re-render');
  await s.evalJs(`document.querySelector('.toast .toast-action').click()`);
  await s.waitFor(`document.querySelector('[data-key="import.nd.remove"]')`);
  const idsAfterUndo = await s.evalJs(`[...document.querySelectorAll('table.courses .cid')].map(e => e.textContent)`);
  const gpaAfterUndo = await s.evalJs(`document.querySelector('input[step="0.01"]')?.value`);
  if (JSON.stringify(idsAfterUndo) !== JSON.stringify(idsBefore) || gpaAfterUndo !== gpaBefore) {
    throw new Error(`Undo must restore the rows in their original order and the GPA (${gpaBefore} → ${gpaAfterUndo}; ${JSON.stringify(idsBefore)} → ${JSON.stringify(idsAfterUndo)})`);
  }
  const dgsAfterUndo = await s.evalJs(`document.querySelector('.dgs-review')?.textContent ?? ''`);
  if (dgsAfterUndo !== dgsBefore) throw new Error('the review card must come back exactly as it was: ' + dgsAfterUndo.slice(0, 120));
  if ((await s.evalJs(`document.activeElement?.dataset?.key ?? ''`)) !== 'import.nd.remove') throw new Error('focus must land on the Remove button after Undo');
  console.log('  ND transcript removed (rows + GPA) and restored with Undo — same order, same review card, Undo survived a re-render');
  // A new import retires the Remove's Undo (red-team RT-103): Remove, import
  // the same PDF again and Add — the removal's Undo used to stay, and a click
  // on it put every course on the record twice.
  await s.evalJs(`document.querySelector('[data-key="import.nd.remove"]').click()`);
  await s.waitFor(`!document.querySelector('[data-key="import.nd.remove"]')`);
  const removalUndo = `[...document.querySelectorAll('.toast.has-action')].some((t) => /from your ND transcript removed/.test(t.textContent))`;
  if (!(await s.evalJs(removalUndo))) throw new Error('the Remove must offer its Undo');
  await s.setFileInput('.transcript-upload input[type=file]', ndPdf);
  await s.waitFor(`document.querySelector('.transcript-preview')`);
  await s.evalJs(`[...document.querySelectorAll('.transcript-preview button')].find(b => /^Add \\d+ selected course/.test(b.textContent)).click()`);
  await s.waitFor(`!document.querySelector('.transcript-preview') && !!document.querySelector('[data-key="import.nd.remove"]')`);
  const reimported = JSON.parse(await s.evalJs(`JSON.stringify({ stale: ${removalUndo}, row: document.querySelector('.transcript-upload')?.textContent ?? '', ids: [...document.querySelectorAll('table.courses .cid')].map(e => e.textContent) })`));
  if (reimported.stale || !reimported.row.includes('7 courses from your transcript') || reimported.ids.length !== idsBefore.length) {
    throw new Error('a new import must retire the Remove’s Undo and leave the 7 courses once: ' + JSON.stringify({ stale: reimported.stale, row: reimported.row.slice(0, 80), n: reimported.ids.length, before: idsBefore.length }));
  }
  console.log('  a new import retired the Remove’s Undo: 7 courses once, no stale Undo');

  // 10) The MSCSE side of the same card (DGS 2026-09-11). Notre Dame's 4+1
  //     issues two transcripts, so an MSCSE student's own bachelor's record
  //     arrives by itself in the Previous Undergraduate row. Its 40000-level
  //     CSE courses MAY count — "subject to all other constraints" — so they
  //     must be OFFERED, not dropped, and must end up in the review request
  //     rather than counted silently. The Notre Dame row is named for the
  //     program the student picked at the top.
  // A multi-campus system (DGS 2026-09-12): the transcript prints only
  // "UNIVERSITY OF CALIFORNIA", so the preview asks which campus, refuses
  // to add until one is chosen, and files the courses under the campus.
  {
    await s.evalJs(`localStorage.clear()`);
    await s.open(baseUrl, '.transcript-upload');
    await s.setFileInput('.external-file-masters', ucPdf);
    await s.waitFor(`!!document.querySelector('[data-key="ext.preview.campus"]')`);
    const before = JSON.parse(await s.evalJs(`JSON.stringify({ uni: document.querySelector('[data-key="ext.preview.university"]').value, chosen: document.querySelector('[data-key="ext.preview.campus"]').value, note: document.querySelector('.campus-note')?.textContent ?? '', options: [...document.querySelectorAll('[data-key="ext.preview.campus"] option')].map(o => o.textContent) })`));
    if (before.uni !== 'University of California' || before.chosen !== '') throw new Error('the system name alone must not pass as the university: ' + JSON.stringify(before));
    if (!/names only the University of California system/.test(before.note)) throw new Error('the campus hint must say why it is asked: ' + before.note);
    if (!before.options.includes('University of California, San Diego') || !before.options.includes('University of California, Berkeley')) throw new Error('the campus list is incomplete: ' + JSON.stringify(before.options));
    // The reader-problem email (DGS 2026-10-11, item 18): after one corrected
    // row (its "Taken as" level), it names the university and the shape of
    // that row — never a course number or a grade in clear.
    const ucIds = JSON.parse(await s.evalJs(`JSON.stringify([...document.querySelectorAll('[data-key^="ext.row."][data-key$=".id"]')].map((e) => e.value || e.textContent).filter(Boolean))`));
    await s.evalJs(`(() => { const l = document.querySelector('select[data-key="ext.row.0.level"]'); l.value = l.value === 'graduate' ? 'undergraduate' : 'graduate'; l.dispatchEvent(new Event('change')); })()`);
    const ucProblem = await readerProblemBody(s, 'ext.preview.problem');
    if (!/^Transcript: Previous Master’s Transcript — University of California$/m.test(ucProblem) || !/^Rows read: \d+; ticked to add: \d+; changed by me: 1; typed by me: 0$/m.test(ucProblem) || !/^ {2}1\. [Aa9 |+-]+ — I changed: level$/m.test(ucProblem) || ucIds.length === 0 || ucIds.some((id) => ucProblem.includes(id))) throw new Error('the reader-problem email must name the university, the counts and the changed row’s shape, and no course in clear: ' + JSON.stringify({ ucIds, ucProblem }));
    await s.evalJs(`(() => { const l = document.querySelector('select[data-key="ext.row.0.level"]'); l.value = l.value === 'graduate' ? 'undergraduate' : 'graduate'; l.dispatchEvent(new Event('change')); })()`); // put it back
    console.log('  external preview: "Did the reader get this transcript wrong?" —', ucProblem.split('\n').find((l) => l.startsWith('Rows read')), '| shapes:', ucProblem.split('\n').filter((l) => /^ {2}\d+\. /.test(l)).join(' / ') || '(none)');
    await s.evalJs(`document.querySelector('[data-key="ext.preview.add"]').click()`);
    await s.waitFor(`/Choose the University of California campus/.test(document.querySelector('.external-card .import-error')?.textContent ?? '')`);
    console.log('  UC system transcript: campus required — Add refused with a reason');
    await s.evalJs(`(() => { const sel = document.querySelector('[data-key="ext.preview.campus"]'); sel.value = 'San Diego'; sel.dispatchEvent(new Event('change')); })()`);
    await s.waitFor(`document.querySelector('[data-key="ext.preview.university"]')?.value === 'University of California, San Diego'`);
    await s.evalJs(`document.querySelector('[data-key="ext.preview.add"]').click()`);
    await s.waitFor(`[...document.querySelectorAll('h3.subhead')].some(h => h.textContent.includes('University of California, San Diego'))`);
    console.log('  campus chosen → courses filed under "University of California, San Diego"');
    // The Notre Dame credits beside the printed ones (DGS 2026-12-05: "Need to
    // show the equivalent ND's credits next to the original credits"): the
    // rules sheet's Universities tab has UC San Diego on quarters.
    const ucCredits = JSON.parse(await s.evalJs(`JSON.stringify([...document.querySelectorAll('table.courses td[data-label="Credits"]')].filter((td) => td.querySelector('.nd-credits')).map((td) => ({ text: td.textContent, title: td.querySelector('.nd-credits').title })))`));
    if (ucCredits.length === 0 || !ucCredits.every((c) => /^\d+(?:\.\d+)? \(\d+(?:\.\d+)? ND\)$/.test(c.text) && /Notre Dame credits? — quarter hours × 0\.66$/.test(c.title))) throw new Error('a quarter course must show its Notre Dame credits beside the printed ones: ' + JSON.stringify(ucCredits));
    console.log(`  quarter credits shown with their Notre Dame credits: ${ucCredits.map((c) => c.text).join(', ')}`);
    await s.evalJs(`[...document.querySelectorAll('table.courses td[data-label="Credits"]')].find((td) => td.querySelector('.nd-credits')).closest('table').setAttribute('data-e2e-shot', 'uc')`);
    await s.shotElement('uc-nd-credits', 'table[data-e2e-shot="uc"]');
    await s.shot('uc-campus-picker');
  }

  await checkCampusGradeTable(s, baseUrl, pdfs);

  // A transcript whose rows do not add up to its own totals (DGS 2026-10-11,
  // item 11): the preview names the term and both figures, and marks that
  // term's row; the whole record's line says so too.
  {
    await s.evalJs(`localStorage.clear()`);
    await s.open(baseUrl, '.transcript-upload');
    await s.setFileInput('.external-file-masters', totalsMismatchPdf);
    await s.waitFor(`!!document.querySelector('[data-key="ext.preview.totals"]')`);
    const check = JSON.parse(await s.evalJs(`JSON.stringify({
      items: [...document.querySelectorAll('[data-key="ext.preview.totals"] li')].map((li) => li.textContent),
      doubted: [...document.querySelectorAll('.external-card .transcript-preview tr.totals-doubt')].map((tr) => tr.querySelector('.cell-course .course-id, .cell-course input')?.textContent || tr.querySelector('.cell-course input')?.value),
      note: document.querySelector('.external-card .transcript-preview tr.totals-doubt .totals-doubt-note')?.textContent ?? '',
    })`));
    console.log('  totals check:', JSON.stringify(check));
    if (!check.items.includes('Fall 2023 prints 6.0 earned hours; the rows read add to 3.0 — a row may be missing or misread.') || !check.items.some((t) => /^The transcript's totals print 12\.0 earned hours; the rows read add to 9\.0/.test(t))) throw new Error('the preview must name the term and both figures: ' + JSON.stringify(check.items));
    if (JSON.stringify(check.doubted) !== JSON.stringify(['CS 50100']) || check.note !== '⚠ Fall 2023 does not add up: check this row') throw new Error('only the Fall 2023 row is marked: ' + JSON.stringify(check));
    await s.shotElement('totals-check-preview', '.external-card .transcript-preview');
    // The missing row typed in by hand settles it (2026-12-28: it was counted
    // twice against the whole record's line, which then read 15.0 of 12.0).
    await s.evalJs(`document.querySelector('[data-key="ext.preview.addRow"]').click()`);
    const typedRow = await s.evalJs(`Math.max(...[...document.querySelectorAll('.external-card [data-key^="ext.row."][data-key$=".id"]')].map((e) => Number(e.dataset.key.split('.')[2])))`);
    for (const [field, value] of [['id', 'CS 50300'], ['title', 'Typed Example'], ['credits', '3'], ['grade', 'A'], ['season', 'fall'], ['year', '2023']]) {
      await s.evalJs(`(() => { const e = document.querySelector('[data-key="ext.row.${typedRow}.${field}"]'); e.value = '${value}'; e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); })()`);
    }
    await s.evalJs(`document.querySelector('[data-key="ext.row.0.include"]').click()`); // anything that draws the preview again
    await s.settle();
    const settled = JSON.parse(await s.evalJs(`JSON.stringify([...document.querySelectorAll('[data-key="ext.preview.totals"] li')].map((li) => li.textContent))`));
    console.log('  …after the missing row is typed in:', JSON.stringify(settled));
    if (settled.some((t) => /earned hours/.test(t))) throw new Error('a row typed by hand counts once toward the printed totals: ' + JSON.stringify(settled));
    await s.evalJs(`document.querySelector('[data-key="ext.preview.cancel"]').click()`);
    await s.waitFor(`!document.querySelector('[data-key="ext.preview.totals"]')`);
  }

  // The bachelor's "Before <semester>" estimate goes with the transcript that
  // set it (red-team RT-127; DGS 2026-12-11, Q15 option 1): Remove withdraws
  // it, and Undo puts it back.
  {
    await s.evalJs(`localStorage.clear()`);
    await s.open(baseUrl, '.transcript-upload');
    await s.setFileInput('.external-file-masters', externalPdf);
    await s.waitFor(`[...document.querySelectorAll('.external-card button')].some(b => /^Add \\d+ selected course/.test(b.textContent))`);
    await s.evalJs(`[...document.querySelectorAll('.external-card button')].find(b => /^Add \\d+ selected course/.test(b.textContent)).click()`);
    await s.waitFor(`!document.querySelector('.external-card .transcript-preview') && !!document.querySelector('[data-key="ext.remove.masters"]')`);
    const estimate = () => s.evalJs(`JSON.stringify({ line: document.querySelector('[data-key="standing.bachelors.before"]')?.textContent ?? '', inferred: JSON.parse(localStorage.getItem('cse-degree-audit/v1/student') ?? '{}').bachelorsAwardedInferred ?? null })`).then(JSON.parse);
    const added = await estimate();
    await s.evalJs(`document.querySelector('[data-key="ext.remove.masters"]').click()`);
    await s.waitFor(`!document.querySelector('[data-key="ext.remove.masters"]')`);
    await s.settle();
    const removed = await estimate();
    await s.evalJs(`[...document.querySelectorAll('.toast button')].find(b => b.textContent === 'Undo').click()`);
    await s.waitFor(`!!document.querySelector('[data-key="ext.remove.masters"]')`);
    await s.settle();
    const undone = await estimate();
    console.log('  the bachelor’s estimate through Remove and Undo (RT-127):', JSON.stringify({ added: added.line, removed: removed.line, undone: undone.line }));
    if (added.line !== 'Before Fall 2023' || removed.line !== '' || removed.inferred !== null || undone.line !== 'Before Fall 2023' || undone.inferred?.before?.year !== 2023)
      throw new Error('Remove must withdraw the bachelor’s estimate its transcript set, and Undo put it back: ' + JSON.stringify({ added, removed, undone }));
  }

  // A value the student fills into a text-layer row stays a control for as
  // long as the preview is open (red-team RT-282): a chosen letter keeps its
  // menu and the printed mark, typed credits their box, across a re-render —
  // while what the transcript printed stays locked text.
  {
    await s.evalJs(`localStorage.clear()`);
    await s.open(baseUrl, '.transcript-upload');
    await s.setFileInput('.external-file-masters', unreadCellsPdf);
    await s.waitFor(`!!document.querySelector('[data-key="ext.row.0.grade"]') && !!document.querySelector('[data-key="ext.row.2.credits"]')`);
    await s.evalJs(`(() => {
      const g = document.querySelector('[data-key="ext.row.0.grade"]'); g.value = 'B+'; g.dispatchEvent(new Event('change'));
      const c = document.querySelector('[data-key="ext.row.2.credits"]'); c.value = '3'; c.dispatchEvent(new Event('change'));
    })()`);
    // Anything that re-renders the preview: another row's tick, off and on.
    await s.evalJs(`document.querySelector('[data-key="ext.row.1.include"]').click()`);
    await s.settle();
    await s.evalJs(`document.querySelector('[data-key="ext.row.1.include"]').click()`);
    await s.settle();
    const cells = JSON.parse(await s.evalJs(`JSON.stringify((() => {
      const at = (k) => document.querySelector('[data-key="' + k + '"]');
      return {
        grade: { tag: at('ext.row.0.grade')?.tagName, value: at('ext.row.0.grade')?.value, first: at('ext.row.0.grade')?.options?.[0]?.textContent },
        credits: { tag: at('ext.row.2.credits')?.tagName, value: at('ext.row.2.credits')?.value },
        printed: { tag: at('ext.row.1.grade')?.tagName, text: at('ext.row.1.grade')?.textContent },
        add: at('ext.preview.add')?.textContent,
      };
    })())`));
    console.log('  values the student filled in after a re-render (RT-282):', JSON.stringify(cells));
    if (cells.grade.tag !== 'SELECT' || cells.grade.value !== 'B+' || cells.grade.first !== 'choose… (transcript says “84.5”)' || cells.credits.tag !== 'INPUT' || cells.credits.value !== '3' || cells.printed.tag !== 'SPAN' || cells.printed.text !== 'A' || cells.add !== 'Add 3 selected courses')
      throw new Error('a value the student supplied must stay a control, the printed ones locked: ' + JSON.stringify(cells));
    await s.evalJs(`document.querySelector('[data-key="ext.preview.cancel"]').click()`);
    await s.waitFor(`!document.querySelector('.external-card .transcript-preview')`);
  }

  // A CLEAN scan (item 13, 2026-10-11): a row the engine read with confidence,
  // and no cell evidence against it, is NOT flagged — its scanned line stays
  // behind "show the scanned line" until asked for, and opening it draws the
  // line. (The noisy scan above flags every row, so this leg never ran.)
  {
    await s.evalJs(`localStorage.clear()`);
    await s.open(baseUrl, '.transcript-upload');
    await s.setFileInput('.external-file-masters', scanCleanPdf);
    await s.waitFor(`document.querySelector('.ocr-optin')`);
    await s.evalJs(`[...document.querySelectorAll('.ocr-optin button')].find(b => b.textContent === 'Try OCR (English only)').click()`);
    await s.waitFor(`document.querySelector('.external-card .transcript-preview')`, 120000);
    const rowsNow = () => s.evalJs(`JSON.stringify([...document.querySelectorAll('.external-card .transcript-preview table tr')].slice(1).map((tr) => ({ id: tr.querySelector('input[data-key$=".id"]')?.value ?? '', flagged: tr.classList.contains('ocr-low'), toggle: tr.querySelector('td.cell-scan details.scan-line > summary')?.textContent ?? null, canvas: !!tr.querySelector('td.cell-scan .scan-strip > canvas'), why: tr.querySelector('td.cell-check span[title]')?.getAttribute('title') ?? '' })))`);
    const clean = JSON.parse(await rowsNow());
    console.log('  clean scan rows:', JSON.stringify(clean));
    // A flagged row says why: the line read poorly, or one of the three facts
    // of the document (item 13's evidence).
    const REASONS = ['OCR read this line poorly — check it carefully', 'No other row of this transcript has this credit value — check it against the scan', 'The grade cell holds a number or a stray sign, not a grade — check it against the scan', 'This term’s rows do not add up to the transcript’s own totals — check it against the scan'];
    for (const r of clean.filter((x) => x.flagged)) if (!REASONS.includes(r.why)) throw new Error('a flagged OCR row says why it is flagged: ' + JSON.stringify(r));
    const unflagged = clean.filter((r) => !r.flagged);
    if (unflagged.length === 0) throw new Error('the clean scan must read at least one row with confidence (unflagged): ' + JSON.stringify(clean));
    for (const r of unflagged) if (r.toggle !== 'show the scanned line' || r.canvas) throw new Error('an unflagged OCR row keeps its scanned line behind the toggle: ' + JSON.stringify(r));
    await s.evalJs(`[...document.querySelectorAll('.external-card .transcript-preview table tr')].slice(1).find((t) => !t.classList.contains('ocr-low')).querySelector('td.cell-scan details.scan-line > summary').click()`);
    await s.waitFor(`[...document.querySelectorAll('.external-card .transcript-preview table tr')].slice(1).some((t) => !t.classList.contains('ocr-low') && t.querySelector('td.cell-scan .scan-strip > canvas'))`, 15000);
    console.log('  unflagged row: its scanned line opens from the toggle and is drawn');
    await s.shotElement('external-ocr-clean', '.external-card .transcript-preview');
    await s.evalJs(`document.querySelector('[data-key="ext.preview.cancel"]').click()`);
    await s.waitFor(`!document.querySelector('.external-card .transcript-preview')`);
  }

  // A scan whose ruled lines cut the page into three course tables side by
  // side (DGS 2026-12-07; tests/fixtures/make-panel-scan-fixture.mjs): read
  // table by table, every row of the record's own terms comes back — a type
  // code before each title, the titles wrapped around their values whole —
  // the term spent at another school is left out and said so, and the winter
  // session after its year's fall is the next spring. Read as one page, it
  // gave six of its ten rows. The same page under red seals on its heading,
  // its student's box and its registrar's line reads poorly enough that the
  // cleaned copy is read too — part by part, as the page was (red-team
  // RT-286): read whole, three of the ten rows were lost.
  for (const [label, panelPdf] of [['ruled-table scan', panelScanPdf], ['ruled-table scan under red seals', panelScanSealedPdf]]) {
    await s.evalJs(`localStorage.clear()`);
    await s.open(baseUrl, '.transcript-upload');
    await s.setFileInput('.external-file-bachelors', panelPdf);
    await s.waitFor(`document.querySelector('.ocr-optin')`);
    await s.evalJs(`[...document.querySelectorAll('.ocr-optin button')].find(b => b.textContent === 'Try OCR (English only)').click()`);
    await s.waitFor(`document.querySelector('.external-card .transcript-preview')`, 120000);
    const read = JSON.parse(
      await s.evalJs(`JSON.stringify({
        university: document.querySelector('[data-key="ext.preview.university"]')?.value ?? '',
        note: [...document.querySelectorAll('.external-card .transcript-preview .hint.warn')].map((e) => e.textContent).join(' | '),
        rows: [...document.querySelectorAll('.external-card .transcript-preview table tr')].slice(1).map((tr, i) => {
          const cell = (k) => { const e = tr.querySelector('[data-key="ext.row.' + i + '.' + k + '"]'); return e ? (e.value ?? e.textContent ?? '') : ''; };
          return { hidden: tr.hidden, title: cell('title'), credits: cell('credits'), term: cell('season') + ' ' + cell('year') };
        }),
      })`),
    );
    console.log(`  ${label}:`, JSON.stringify({ university: read.university, rows: read.rows.length }));
    const titles = read.rows.map((r) => r.title);
    // In the Previous Undergraduate row the rows outside the core-knowledge
    // areas are read and kept behind "Show the … courses that were left out":
    // every one of these invented titles is, so all ten are counted here.
    if (read.rows.length !== 10) throw new Error(`the ${label} must read its ten own rows, table by table: ` + JSON.stringify(read.rows));
    for (const whole of ['Harbour Rhetoric: Signals and Tidal Letters', 'Mapping of Harbour Signals across Tidal Basins', 'Lantern Signals Practitioner Award', 'Beacon Theory', 'Lantern Practicum']) {
      if (!titles.some((t) => t.includes(whole))) throw new Error(`the ${label} must read "${whole}" whole: ` + JSON.stringify(titles));
    }
    if (titles.some((t) => /Beacon Engineering|Harbour Logic/.test(t))) throw new Error(`${label}: the term at another school is left out: ` + JSON.stringify(titles));
    const practicum = read.rows.find((r) => r.title.includes('Lantern Practicum'));
    if (practicum?.term !== 'spring 2029') throw new Error(`${label}: the winter session after its year’s fall is the next spring: ` + JSON.stringify(practicum));
    if (!/2 rows listed under a transfer-credit or credits\/exemptions heading, or in a term taken at another school, were left out/.test(read.note)) throw new Error(`${label}: the left-out note must count the term at another school: ` + read.note);
    if (read.university !== 'Example Institute of Science and Technology') throw new Error(`the ${label} names its institution: ` + read.university);
    await s.shotElement(panelPdf === panelScanPdf ? 'external-ocr-ruled-tables' : 'external-ocr-ruled-tables-sealed', '.external-card .transcript-preview');
    await s.evalJs(`document.querySelector('[data-key="ext.preview.cancel"]').click()`);
    await s.waitFor(`!document.querySelector('.external-card .transcript-preview')`);
  }

  // A scan printed as one ruled table — a rule between every two cells and
  // under every row, the page a little skewed, the table over a light
  // security hatching (DGS 2026-12-09; tests/fixtures/make-grid-scan-fixture.mjs):
  // read as a page the engine passes the hatched table by — the page scores
  // high on its heading alone — and the reader finds no table; read cell by
  // cell (src/transcript/ocr-grid.ts) the rows come back under their terms.
  {
    await s.evalJs(`localStorage.clear()`);
    await s.open(baseUrl, '.transcript-upload');
    await s.setFileInput('.external-file-bachelors', gridScanPdf);
    await s.waitFor(`document.querySelector('.ocr-optin')`);
    await s.evalJs(`[...document.querySelectorAll('.ocr-optin button')].find(b => b.textContent === 'Try OCR (English only)').click()`);
    await s.waitFor(`document.querySelector('.external-card .transcript-preview')`, 180000);
    const read = JSON.parse(
      await s.evalJs(`JSON.stringify({
        university: document.querySelector('[data-key="ext.preview.university"]')?.value ?? '',
        rows: [...document.querySelectorAll('.external-card .transcript-preview table tr')].slice(1).map((tr, i) => {
          const cell = (k) => { const e = tr.querySelector('[data-key="ext.row.' + i + '.' + k + '"]'); return e ? (e.value ?? e.textContent ?? '') : ''; };
          return { title: cell('title'), credits: cell('credits'), grade: cell('grade'), term: cell('season') + ' ' + cell('year') };
        }),
      })`),
    );
    console.log('  ruled-grid scan:', JSON.stringify({ university: read.university, rows: read.rows.length }));
    // Eleven courses are printed; the engine reads a thin serif "1" poorly,
    // so a row or two may be lost to a credit cell it cannot read — never more.
    if (read.rows.length < 9) throw new Error('the ruled-grid scan must read its rows cell by cell: ' + JSON.stringify(read.rows));
    const row = (title) => read.rows.find((r) => r.title === title);
    for (const [title, credits, term] of [['Harbour Signals and Beacons', '3', 'fall 2030'], ['Basics of Lantern Optics', '4', 'fall 2030'], ['Tide Tables', '2', 'fall 2030'], ['Coastal Mapping (I)', '3.5', 'fall 2030'], ['Ship Stability', '3', 'spring 2031'], ['Weather Routing', '4', 'spring 2031']]) {
      const r = row(title);
      if (r?.credits !== credits || r.term !== term) throw new Error(`the ruled-grid scan must read "${title}" with ${credits} credits in ${term}: ` + JSON.stringify(read.rows));
    }
    if (read.university !== 'Example Polytechnic of Lanterns') throw new Error('the ruled-grid scan names its institution: ' + read.university);
    await s.shotElement('external-ocr-ruled-grid', '.external-card .transcript-preview');
    await s.evalJs(`document.querySelector('[data-key="ext.preview.cancel"]').click()`);
    await s.waitFor(`!document.querySelector('.external-card .transcript-preview')`);
  }

  // A scan of two equal tables side by side, ruled between their columns and
  // not under their rows, small print on tinted paper (transcript sweep
  // 2026-12-23; tests/fixtures/make-column-pair-scan-fixture.mjs): read as a
  // page a row is strung across both tables and the rules are taken for
  // letters; read cell by cell (src/transcript/ocr-columns.ts) each table's
  // rows come back, their terms from the month and year of each exam.
  {
    await s.evalJs(`localStorage.clear()`);
    await s.open(baseUrl, '.transcript-upload');
    await s.setFileInput('.external-file-bachelors', columnPairScanPdf);
    await s.waitFor(`document.querySelector('.ocr-optin')`);
    await s.evalJs(`[...document.querySelectorAll('.ocr-optin button')].find(b => b.textContent === 'Try OCR (English only)').click()`);
    await s.waitFor(`document.querySelector('.external-card .transcript-preview')`, 180000);
    const read = JSON.parse(
      await s.evalJs(`JSON.stringify({
        university: document.querySelector('[data-key="ext.preview.university"]')?.value ?? '',
        rows: [...document.querySelectorAll('.external-card .transcript-preview table tr')].slice(1).map((tr, i) => {
          const cell = (k) => { const e = tr.querySelector('[data-key="ext.row.' + i + '.' + k + '"]'); return e ? (e.value ?? e.textContent ?? '') : ''; };
          return ['id', 'title', 'credits', 'grade', 'season', 'year'].map(cell).join(' | ') + (tr.classList.contains('ocr-low') ? ' | ⚠' : '');
        }),
      })`),
    );
    const printed = [
      'LN 6708 | PLAIN SPEECH I | 4 | A | fall | 2030',
      'LN 6786 | LANTERN THEORY | 3 | B+ | fall | 2030',
      'LN 6789 | HARBOUR METHODS | 4 | A | fall | 2030',
      'LN 6765 | TIDAL STUDIES | 3 | B | fall | 2030',
      'LN 6806 | PLAIN SPEECH II | 4 | A | spring | 2031',
      'LN 6860 | ROPE AND KNOT DESIGN | 3 | A | spring | 2031',
      'LN 6868 | BEACON WORKSHOP | 2 | A | spring | 2031',
      'LN 6895 | STAR CHARTS | 3 | B+ | spring | 2031',
      'LN 6903 | WEATHER ROUTING | 4 | B | fall | 2031',
      'LN 6983 | PRINCIPLES OF SIGNAL FLAGS AND LAMPS | 3 | A | fall | 2031',
      'LN 6959 | SHIP STABILITY | 3 | A | fall | 2031',
      'LN 5608 | COASTAL MAPPING | 4 | A | spring | 2032',
      'LN 5668 | NIGHT WATCH DRILL | 2 | B+ | spring | 2032',
      'LN 5686 | ANCHOR MECHANICS | 3 | A | spring | 2032',
      'LN 5802 | FOG AND VISIBILITY | 3 | B | fall | 2032',
      'LN 5839 | LIGHT VESSELS | 4 | A | fall | 2032',
      'LN 5895 | HARBOUR LAW | 3 | A | fall | 2032',
      'LN 5963 | LIGHTHOUSE OPTICS | 3 | B+ | spring | 2033',
      'LN 5958 | LANTERN PROJECT | 6 | A | spring | 2033',
    ];
    const missing = printed.filter((row) => !read.rows.some((r) => r === row || r === row + ' | ⚠'));
    console.log('  two tables side by side:', JSON.stringify({ university: read.university, rows: read.rows.length, asPrinted: printed.length - missing.length, flagged: read.rows.filter((r) => r.endsWith('⚠')).length }));
    // Every engine draws the page a little differently: a row or two may
    // read otherwise — each of them flagged — and no more.
    if (read.rows.length !== printed.length || missing.length > 2) throw new Error('the two tables must read cell by cell, a row for each course: ' + JSON.stringify({ missing, rows: read.rows }));
    const unflagged = read.rows.filter((r) => !r.endsWith('⚠') && !printed.includes(r));
    if (unflagged.length > 0) throw new Error('a row read otherwise than printed must be flagged: ' + JSON.stringify(unflagged));
    if (!/^example university of lanterns$/i.test(read.university)) throw new Error('the scan of two tables names its university: ' + read.university);
    // The courses outside the core areas are folded: shown, for the picture.
    await s.evalJs(`[...document.querySelectorAll('.external-card .transcript-preview button')].find((b) => /^Show the \\d+ courses that were left out/.test(b.textContent)).click()`);
    await s.waitFor(`document.querySelectorAll('.external-card .transcript-preview table tr:not([hidden])').length > 19`);
    await s.shotElement('external-ocr-two-tables', '.external-card .transcript-preview');
    await s.evalJs(`document.querySelector('[data-key="ext.preview.cancel"]').click()`);
    await s.waitFor(`!document.querySelector('.external-card .transcript-preview')`);
  }

  // Another university's scan that carries its SCANNER's own text layer (item
  // 13, 2026-10-11 — the leg the e2e lacked; the PDF is the OCR bench's L7 of
  // the generator's external transcript): the preview says the text is the
  // scanner's reading, and every row is marked ⚠ to be checked.
  {
    await s.evalJs(`localStorage.clear()`);
    await s.open(baseUrl, '.transcript-upload');
    await s.setFileInput('.external-file-masters', scannerLayerPdf);
    await s.waitFor(`document.querySelector('.external-card .transcript-preview')`, 30000);
    const layer = JSON.parse(await s.evalJs(`JSON.stringify({
      text: document.querySelector('.external-card')?.textContent ?? '',
      rows: [...document.querySelectorAll('.external-card .transcript-preview table tr')].slice(1).map((tr) => ({ flagged: tr.classList.contains('ocr-low'), title: tr.querySelector('td.cell-check span[title]')?.getAttribute('title') ?? '' })),
    })`));
    console.log('  scanner text layer:', JSON.stringify({ rows: layer.rows.length, flagged: layer.rows.filter((r) => r.flagged).length, said: /scanner/.test(layer.text) }));
    if (!/carries its scanner’s own reading of the text|Read from the text your scanner embedded in this scan/.test(layer.text)) throw new Error('the preview must say the text is the scanner’s own reading');
    if (layer.rows.length === 0 || !layer.rows.every((r) => r.flagged && r.title === 'Read from the scanner’s embedded text — check it carefully')) throw new Error('every row of a scanner’s text layer is marked ⚠: ' + JSON.stringify(layer.rows));
    await s.shotElement('external-scanner-layer', '.external-card .transcript-preview');
    // Try OCR, and the engine does not download (red-team RT-121): the
    // scanner's preview comes back with the student's edit, beside the offer.
    await s.evalJs(`(() => { const t = document.querySelector('[data-key="ext.row.0.title"]'); t.value = 'Corrected By The Student'; t.dispatchEvent(new Event('input', { bubbles: true })); t.dispatchEvent(new Event('change', { bubbles: true })); })()`);
    const worker = fileURLToPath(new URL('../../dist/ocr/worker.min.js', import.meta.url));
    renameSync(worker, worker + '.e2e-away');
    try {
      await s.evalJs(`document.querySelector('[data-key="ext.scan.ocr"]').click()`);
      await s.waitFor(`!!document.querySelector('[data-key="ext.error.masters"]') && !document.querySelector('.ocr-progress')`, 30000);
    } finally {
      renameSync(worker + '.e2e-away', worker);
    }
    const back = JSON.parse(await s.evalJs(`JSON.stringify({ title: document.querySelector('[data-key="ext.row.0.title"]')?.value ?? null, offer: !!document.querySelector('[data-key="ext.scan.ocr"]'), banner: /Read from the text your scanner embedded in this scan/.test(document.querySelector('.external-card')?.textContent ?? ''), error: document.querySelector('[data-key="ext.error.masters"]').textContent })`));
    console.log('  scanner text layer, OCR not downloaded:', JSON.stringify(back));
    if (back.title !== 'Corrected By The Student' || !back.offer || !back.banner || !back.error.includes('could not be downloaded')) throw new Error('a failed OCR attempt must give back the scanner’s preview with the edit, its banner and the offer (red-team RT-121): ' + JSON.stringify(back));
    await s.evalJs(`document.querySelector('[data-key="ext.preview.cancel"]').click()`);
    await s.waitFor(`!document.querySelector('.external-card .transcript-preview')`);
    if (await s.evalJs(`!!document.querySelector('.ocr-optin')`)) throw new Error('cancelling the scanner’s preview withdraws its OCR offer');
  }

  // A transcript that prints no course numbers (CC15, DGS 2026-10-09; the e2e
  // leg 2026-10-10). Since 2026-12-05 the course-id box is optional (DGS: "can
  // you allow empty course numbers?"): each row comes in ticked, its box empty
  // and not required; Add adds every row — the ones left empty as "N/A" (the
  // DGS rules on them by their title), one with a typed id under that id.
  {
    await s.evalJs(`localStorage.clear()`);
    await s.open(baseUrl, '.transcript-upload');
    await s.setFileInput('.external-file-masters', codelessPdf);
    await s.waitFor(`document.querySelector('.external-card .transcript-preview [data-key="ext.preview.codeMissing"]')`);
    const readRows = async () => JSON.parse(await s.evalJs(`JSON.stringify([...document.querySelectorAll('.external-card .transcript-preview table tr')].slice(1).map((tr, i) => {
      const id = tr.querySelector('input[data-key="ext.row.' + i + '.id"]');
      const cb = tr.querySelector('input[data-key="ext.row.' + i + '.include"]');
      return { title: tr.querySelector('[data-key="ext.row.' + i + '.title"]')?.textContent || tr.querySelector('[data-key="ext.row.' + i + '.title"]')?.value || '', id: id?.value ?? null, required: id?.required ?? null, invalid: id?.getAttribute('aria-invalid') ?? null, placeholder: id?.placeholder ?? null, ticked: cb?.checked ?? null, disabled: cb?.disabled ?? null };
    }))`));
    const addLabel = () => s.evalJs(`document.querySelector('[data-key="ext.preview.add"]')?.textContent ?? ''`);
    const before = await readRows();
    const note = await s.evalJs(`document.querySelector('[data-key="ext.preview.codeMissing"]').textContent`);
    const uni = await s.evalJs(`document.querySelector('[data-key="ext.preview.university"]')?.value ?? ''`);
    console.log('  code-less transcript:', uni, '|', JSON.stringify(before), '|', await addLabel());
    if (uni !== 'Example Normal University' || before.length !== 3 || before.map((r) => r.title).join(' | ') !== 'Advanced Operating Systems | Machine Learning | Distributed Computing') throw new Error('the code-less transcript must read its three rows: ' + uni + ' ' + JSON.stringify(before));
    if (!before.every((r) => r.id === '' && r.required === false && r.invalid === null && r.placeholder === 'optional' && r.ticked === true && r.disabled === false)) throw new Error('every code-less row starts ticked, its id box empty and optional: ' + JSON.stringify(before));
    if (!note.startsWith('3 courses on this transcript have no course number printed. They can be added as printed')) throw new Error('the preview must say once that course numbers are missing and the rows can be added (W-CL684): ' + note.slice(0, 160));
    if ((await addLabel()) !== 'Add 3 selected courses') throw new Error('every code-less row counts toward Add: ' + (await addLabel()));
    await s.shotElement('codeless-preview', '.external-card .transcript-preview');
    // A number typed into the first row is kept; the other two stay empty.
    await s.evalJs(`(() => { const i = document.querySelector('[data-key="ext.row.0.id"]'); i.value = 'CS 60100'; i.dispatchEvent(new Event('change')); })()`);
    await s.settle();
    if ((await addLabel()) !== 'Add 3 selected courses') throw new Error('typing a number changes nothing in the count: ' + (await addLabel()));
    await s.shotElement('codeless-preview-filled', '.external-card .transcript-preview');
    await s.evalJs(`document.querySelector('[data-key="ext.preview.add"]').click()`);
    await s.waitFor(`!document.querySelector('.external-card .transcript-preview') && [...document.querySelectorAll('h3.subhead')].some((h) => h.textContent.includes('Example Normal University'))`);
    const added = await s.evalJs(`(() => { const h = [...document.querySelectorAll('h3.subhead')].find((h) => h.textContent.includes('Example Normal University')); const t = h?.nextElementSibling?.matches('.table-scroll') ? h.nextElementSibling : h?.nextElementSibling?.nextElementSibling; return [...(t?.querySelectorAll('tr') ?? [])].slice(1).map((tr) => tr.querySelector('.cid').textContent); })()`);
    const saved = JSON.parse(await s.evalJs(`localStorage.getItem('cse-degree-audit/v1/student') ?? '{}'`));
    const savedIds = (saved.courses ?? []).map((c) => [c.courseId, c.title]);
    console.log('  added:', JSON.stringify(added), '| saved:', JSON.stringify(savedIds));
    if (JSON.stringify(savedIds) !== JSON.stringify([['CS 60100', 'Advanced Operating Systems'], ['N/A', 'Machine Learning'], ['N/A', 'Distributed Computing']])) throw new Error('every row is added: the typed id kept, the empty boxes saved as N/A with their titles, no empty id: ' + JSON.stringify(savedIds));
    // The course table names a course with no number by its title (DGS 2026-12-07).
    if (JSON.stringify(added) !== JSON.stringify(['CS 60100', 'Machine Learning', 'Distributed Computing'])) throw new Error('the course table must name a course with no number by its title: ' + JSON.stringify(added));
    await s.evalJs(`(() => { const h = [...document.querySelectorAll('h3.subhead')].find((h) => h.textContent.includes('Example Normal University')); const t = h?.nextElementSibling?.matches('.table-scroll') ? h.nextElementSibling : h?.nextElementSibling?.nextElementSibling; if (t) t.id = 'e2e-codeless-table'; })()`);
    await s.shotElement('codeless-added', '#e2e-codeless-table');
    console.log('  code-less transcript: all three rows added — CS 60100 as typed, the two empty boxes as N/A');
    // The review card lists each by its number and its title (DGS 2026-12-07:
    // "When course numbers are empty, the card of 'Ask DGS' looks weird. Can
    // you list both course number and title?").
    await s.waitFor(`[...document.querySelectorAll('.dgs-review .review-line')].filter((e) => e.textContent.includes('(Example Normal University)')).length === 3`);
    const reviewLines = JSON.parse(await s.evalJs(`JSON.stringify([...document.querySelectorAll('.dgs-review .review-line')].map((e) => e.textContent).filter((t) => t.includes('(Example Normal University)')))`));
    console.log('  the review card’s lines:', JSON.stringify(reviewLines.map((l) => l.slice(0, 90))));
    // A course with no number by its title alone, in the number's place (DGS
    // 2026-12-07: "listed with the titles instead of course numbers if the
    // course numbers are 'N/A'").
    for (const head of ['CS 60100 Advanced Operating Systems (Example Normal University) — ', '“Machine Learning” (Example Normal University) — ', '“Distributed Computing” (Example Normal University) — ']) {
      if (!reviewLines.some((l) => l.startsWith(head))) throw new Error('the review card must list each course by its number and its title: ' + JSON.stringify(head) + ' in ' + JSON.stringify(reviewLines));
    }
    // A course with no number and no row: why the sheet cannot place it
    // inside or outside CSE, in the checkbox's words (DGS 2026-12-07).
    if (reviewLines.filter((l) => l.startsWith('“') && l.includes('(it has no ExternalCourses row yet, and with no course number, the cse_subject_codes list cannot tell)')).length !== 2) throw new Error('a course with no number must say why its CSE side is open, by the is_cse override box: ' + JSON.stringify(reviewLines));
    await s.evalJs(`document.querySelector('#dgs-review').scrollIntoView({ block: 'start' })`);
    await s.shotElement('dgs-review-codeless', '#dgs-review');
  }

  // A university named only in the logo (DGS 2026-12-07: "When a
  // transcript's university name is not found, can you attempt the OCR
  // additionally to infer the university name?"): the preview opens at once,
  // its name box empty and a line saying the name is being read; the text
  // reader then fills the box in from the logo, editable, and says where the
  // name came from. Invented content (tests/fixtures/make-logo-fixture.mjs).
  {
    await s.evalJs(`localStorage.clear()`);
    await s.open(baseUrl, '.transcript-upload');
    await s.setFileInput('.external-file-masters', logoNamePdf);
    await s.waitFor(`document.querySelector('.external-card .transcript-preview')`);
    const first = JSON.parse(await s.evalJs(`JSON.stringify({ university: document.querySelector('[data-key="ext.preview.university"]')?.value ?? null, reading: document.querySelector('[data-key="ext.preview.logoName"]')?.textContent ?? '', rows: document.querySelectorAll('.external-card .transcript-preview table tr').length - 1 })`));
    console.log('  logo-only name, at once:', JSON.stringify(first));
    if (first.rows !== 3) throw new Error('the logo transcript must read its three rows from the text: ' + JSON.stringify(first));
    if (first.university !== '' && first.university !== 'EXAMPLE HARBOUR UNIVERSITY') throw new Error('the name box opens empty (or already read from the logo): ' + JSON.stringify(first));
    if (first.university === '' && !first.reading.startsWith('Reading the university’s name from the transcript’s logo')) throw new Error('while the logo is read the preview must say so (W-CL709): ' + JSON.stringify(first));
    if (first.university === '') await s.shotElement('logo-name-reading', '.external-card .transcript-preview');
    // The engine loads (first time ~7 MB, same-origin) and reads the top band.
    await s.waitFor(`document.querySelector('[data-key="ext.preview.university"]')?.value === 'EXAMPLE HARBOUR UNIVERSITY'`, 90000);
    const after = JSON.parse(await s.evalJs(`JSON.stringify({ hint: document.getElementById('ext-university-hint')?.textContent ?? '', readOnly: document.querySelector('[data-key="ext.preview.university"]').readOnly, reading: !!document.querySelector('[data-key="ext.preview.logoName"]') })`));
    console.log('  logo-only name, read:', JSON.stringify(after));
    if (after.readOnly || after.reading || !after.hint.startsWith('This transcript prints its university’s name only in its logo, so the name above was read from the logo by the text reader')) throw new Error('the name read from the logo stays editable and says where it came from (W-CL710): ' + JSON.stringify(after));
    await s.shotElement('logo-name-preview', '.external-card .transcript-preview');
    await s.evalJs(`document.querySelector('[data-key="ext.preview.add"]').click()`);
    await s.waitFor(`!document.querySelector('.external-card .transcript-preview')`);
    const saved = JSON.parse(await s.evalJs(`JSON.stringify(JSON.parse(localStorage.getItem('cse-degree-audit/v1/student') ?? '{}').courses.map((c) => c.institution))`));
    if (saved.length !== 3 || !saved.every((u) => u === 'EXAMPLE HARBOUR UNIVERSITY')) throw new Error('the courses are added under the name read from the logo: ' + JSON.stringify(saved));
    console.log('  logo-only name: EXAMPLE HARBOUR UNIVERSITY read from the logo, its three courses added under it');
  }

  // A code-less record of two columns whose rows end in an academic year and
  // its semester, "18-19(1)" (DGS 2026-12-05: a transcript of this shape read
  // "No course-like lines"): the header's "Credits Score" is two columns, a
  // title wrapped around its values is one row, a title may begin ".", and
  // the issuer is named at the foot as its undergraduate school. Invented
  // content (tests/fixtures/make-transcript-pdfs.mjs), in the Undergraduate row.
  {
    await s.evalJs(`localStorage.clear()`);
    await s.open(baseUrl, '.transcript-upload');
    await s.setFileInput('.external-file-bachelors', codelessAcademicYearPdf);
    await s.waitFor(`document.querySelector('.external-card .transcript-preview') || document.querySelector('.ocr-optin') || document.querySelector('[data-key="ext.error.bachelors"]')`);
    const read = JSON.parse(await s.evalJs(`JSON.stringify({ offer: !!document.querySelector('.ocr-optin'), error: document.querySelector('[data-key="ext.error.bachelors"]')?.textContent ?? '', university: document.querySelector('[data-key="ext.preview.university"]')?.value ?? '', rows: [...document.querySelectorAll('.external-card .transcript-preview table tr')].slice(1).map((tr, i) => [tr.querySelector('[data-key="ext.row.' + i + '.title"]')?.textContent || tr.querySelector('[data-key="ext.row.' + i + '.title"]')?.value || '', tr.querySelector('[data-key="ext.row.' + i + '.season"]')?.value ?? tr.querySelector('[data-key="ext.row.' + i + '.season"]')?.textContent ?? '']) })`));
    const titles = read.rows.map(([t]) => t);
    console.log('  code-less academic-year record:', read.university, '|', read.rows.length, 'rows |', JSON.stringify(read.rows.slice(0, 4)));
    if (read.offer || read.error) throw new Error('the code-less academic-year record must open a preview, not ' + (read.offer ? 'the OCR offer' : read.error));
    if (read.university !== 'Example University' || read.rows.length !== 13) throw new Error('the record must read its 13 rows and its university: ' + JSON.stringify({ university: read.university, rows: read.rows.length }));
    if (!titles.includes('Survey of the Invented Theory and the Practice of Fictional Placeholder Inquiry') || !titles.includes('.Qrs Toolkit Workshop') || titles.includes('Fictional Placeholder Inquiry')) throw new Error('the wrapped title must be one row, and the dot-led title read: ' + JSON.stringify(titles));
    await s.evalJs(`document.querySelector('.external-card .transcript-preview').scrollIntoView({ block: 'start' })`);
    await s.shotElement('codeless-academic-year-preview', '.external-card');
    // "+ Add a row by hand" on a record whose other courses were left out
    // (red-team RT-109): the typed row is in sight with focus in its id box —
    // not tucked behind the toggle, which still counts only the rows read —
    // and it is judged as its title is typed: a core title ticks it at once,
    // another title locks it again, so the Add below leaves it out.
    const typedRow = () => s.evalJs(`JSON.stringify((() => {
      const rows = [...document.querySelectorAll('.external-card .transcript-preview table tr')].slice(1);
      const tr = rows[rows.length - 1];
      const box = tr?.querySelector('.cell-check input');
      return { n: rows.length, hidden: tr?.hidden ?? null, blocked: tr?.classList.contains('blocked-row') ?? null, ticked: box?.checked ?? null, locked: box?.disabled ?? null, focus: document.activeElement?.dataset?.key ?? null, toggle: document.querySelector('[data-key="ext.preview.omitted.toggle"]')?.textContent ?? null };
    })())`).then(JSON.parse);
    const beforeTyped = await typedRow();
    if (!beforeTyped.toggle?.startsWith('Show the ')) throw new Error('this record must leave courses out behind the toggle: ' + JSON.stringify(beforeTyped));
    await s.evalJs(`document.querySelector('[data-key="ext.preview.addRow"]').click()`);
    await s.settle();
    const typed = await typedRow();
    const last = typed.n - 1;
    if (typed.n !== beforeTyped.n + 1 || typed.hidden || typed.focus !== `ext.row.${last}.id` || typed.toggle !== beforeTyped.toggle) throw new Error('a row added by hand must be in sight, with focus in its id box, and the left-out toggle unchanged: ' + JSON.stringify({ beforeTyped, typed }));
    const setTypedTitle = (t) => s.evalJs(`(() => { const x = document.querySelector('[data-key="ext.row.${last}.title"]'); x.value = ${JSON.stringify(t)}; x.dispatchEvent(new Event('change')); })()`);
    await setTypedTitle('Operating Systems Laboratory');
    const typedCore = await typedRow();
    if (typedCore.blocked || typedCore.locked || !typedCore.ticked) throw new Error('a typed row with a core title must be offered ticked at once: ' + JSON.stringify(typedCore));
    await setTypedTitle('Sample History Survey');
    const typedOther = await typedRow();
    if (!typedOther.blocked || !typedOther.locked || typedOther.ticked) throw new Error('a typed row retitled out of the core areas must be unticked and locked again: ' + JSON.stringify(typedOther));
    console.log('  a row added by hand on a record with courses left out: in sight, judged as its title is typed (RT-109)', beforeTyped.toggle);
    // The rows offered for core knowledge come in ticked and are added with
    // their boxes empty, as N/A (DGS 2026-12-05).
    await s.evalJs(`document.querySelector('[data-key="ext.preview.add"]').click()`);
    await s.waitFor(`!document.querySelector('.external-card .transcript-preview')`);
    const kept = JSON.parse(await s.evalJs(`JSON.stringify(JSON.parse(localStorage.getItem('cse-degree-audit/v1/student') ?? '{}').courses.filter((c) => c.institution === 'Example University').map((c) => [c.courseId, c.title]))`));
    if (kept.length === 0 || !kept.every(([id]) => id === 'N/A')) throw new Error('the record’s core-knowledge rows must be added with no number, as N/A: ' + JSON.stringify(kept));
    console.log('  code-less academic-year record: 13 rows in two columns, the wrapped title one row, Example University; ' + kept.length + ' core rows added as N/A');
  }

  await s.evalJs(`localStorage.clear()`);
  // The program is chosen in the opening dialog, and Reset brings it back
  // (DGS 2026-09-22): the Notre Dame row's label follows the choice.
  await s.open(baseUrl, '.transcript-upload');
  const chooseViaReset = async (program) => {
    await s.evalJs(`window.confirm = () => true; document.querySelector('[data-key="tools.reset"]').click()`);
    await s.waitFor(`document.querySelector('.consent-overlay')`);
    // The earlier degrees are the notice's again (DGS 2026-12-08), under the program.
    await s.evalJs(`document.querySelector('[data-key="consent.program.${program}"]').click()`);
    for (const k of ['consent.ack', 'consent.bachelors.elsewhere', 'consent.graduate.elsewhere', 'consent.elsewheredegree.both', 'consent.finished.yes']) await s.evalJs(`document.querySelector('[data-key="${k}"]').click()`);
    await s.evalJs(CONTINUE_AFTER_RESET);
    await s.waitFor(`!document.querySelector('.consent-overlay')`);
  };
  await chooseViaReset('mscse');
  await s.waitFor(`document.querySelector('.transcript-upload')?.textContent.includes('Current ND Unofficial MSCSE Transcript')`);
  if (await s.evalJs(`!!document.querySelector('[data-key^="program."]')`)) throw new Error('the program tabs must be gone (DGS 2026-09-22)');
  await chooseViaReset('phd');
  await s.waitFor(`document.querySelector('.transcript-upload')?.textContent.includes('Current ND Unofficial Ph.D. Transcript')`);
  await chooseViaReset('mscse');
  await s.waitFor(`document.querySelector('.transcript-upload')?.textContent.includes('Current ND Unofficial MSCSE Transcript')`);
  console.log('  the Notre Dame row follows the program chosen in the opening dialog: MSCSE → "Current ND Unofficial MSCSE Transcript", Ph.D. → "Current ND Unofficial Ph.D. Transcript"; Reset brings the dialog back');

  // The §3.4 route is read off the record (DGS 2026-09-12, red-team F4): a
  // Master's project course added while "Undecided" sets the option to
  // project, with a toast, and the date line names the project report only
  // (the thesis rows it once removed left the page on 2026-12-19).
  {
    await s.evalJs(`(() => {
      const o = document.querySelector('[data-key="course.new.origin"]'); o.value = 'nd'; o.dispatchEvent(new Event('change'));
      const id = document.querySelector('[data-key="course.new.id"]'); id.value = 'CSE 68902'; id.dispatchEvent(new Event('change'));
      const cr = document.querySelector('[data-key="course.new.credits"]'); cr.value = '3'; cr.dispatchEvent(new Event('change')); // the live sheet has no default credits for it
      document.querySelector('[data-key="course.new.add"]').click();
    })()`);
    await s.waitFor(`[...document.querySelectorAll('table.courses .cid')].some(e => e.textContent === 'CSE 68902')`);
    await s.waitFor(`document.querySelector('[data-key="standing.msOption.project"]')?.checked === true`);
    const optToast = await s.evalJs(`document.querySelector('.toast.auto-notice')?.textContent ?? ''`);
    if (!/set to “M.S. project” from your record/.test(optToast)) throw new Error('pre-filling the option must be announced: ' + optToast);
    // The thesis and project milestones are one line under "Dates to keep in
    // mind" since 2026-12-19 (a date the page shows and does not check): with
    // the project route read off the record it names the project report only.
    const lastStep = await s.evalJs(`document.querySelector('#req-ms-timeLimit .req-title')?.textContent ?? ''`);
    if (lastStep !== 'Project report accepted — all MSCSE requirements complete') throw new Error('with the project route read off the record the last step’s line names the project report only: ' + JSON.stringify(lastStep));
    const thesisRow = await s.evalJs(`!![...document.querySelectorAll('#report *')].find(e => /Thesis defense|Thesis defended/.test(e.textContent ?? '') && e.children.length === 0)`);
    if (thesisRow) throw new Error('with the project route read off the record no thesis step must show');
    console.log('  CSE 68902 added while undecided → option pre-filled to project (toast shown), the last step’s line names the project report only');
    await s.evalJs(`[...document.querySelectorAll('table.courses tr')].find(tr => tr.querySelector('.cid')?.textContent === 'CSE 68902').querySelector('button.remove').click()`);
    await s.waitFor(`![...document.querySelectorAll('table.courses .cid')].some(e => e.textContent === 'CSE 68902')`);
    await s.evalJs(`document.querySelector('[data-key="standing.msOption.undecided"]').click()`);
  }

  // The MSCSE has no Undergraduate row (DGS 2026-10-27): with a bachelor's
  // and a graduate degree elsewhere, only the Master's and Ph.D. rows show,
  // and the "one university" fold sends a separate bachelor's nowhere.
  const msRows = await s.evalJs(`[...document.querySelectorAll('.external-slot .slot-label')].map((e) => e.textContent).filter((t) => t.startsWith('Previous'))`);

  if (JSON.stringify(msRows) !== JSON.stringify(['Previous Master’s Transcript', 'Previous Ph.D. Transcript']) || (await s.evalJs(`!!document.querySelector('.external-file-bachelors')`))) throw new Error('the MSCSE tab must have no Undergraduate row: ' + JSON.stringify(msRows));
  if (await s.evalJs(`!!document.querySelector('.combined-note')`)) throw new Error('the MSCSE tab has no “one university” note either');
  console.log('  MSCSE tab: rows', JSON.stringify(msRows), '— no Undergraduate row');
  // A Notre Dame undergraduate transcript in a previous row is refused (DGS
  // 2026-09-22): it goes in the Notre Dame row, once. The in-progress fixture
  // is a Notre Dame transcript too, so it gets the same answer.
  for (const [label, pdf] of [['in-progress', ndUgInProgressPdf], ['finished', ndUgPdf]]) {
    await s.setFileInput('.external-file-masters', pdf);
    await s.waitFor(`document.querySelector('[data-key="ext.error.masters"]')?.textContent.includes('This is a Notre Dame transcript')`);
    if (await s.evalJs(`!!document.querySelector('.external-card .transcript-preview')`)) throw new Error('a refused Notre Dame transcript must not open a preview');
    console.log(`  ${label} ND undergraduate transcript in the Master’s row refused`);
  }
  // The 4+1 record — the courses the Notre Dame row's import files as prior
  // undergraduate coursework — is loaded as a saved record, so the rest of
  // the step tests the MSCSE audit and its lines, not an import path.
  await s.evalJs(`localStorage.setItem('cse-degree-audit/v1/student', JSON.stringify({ schemaVersion: 1, program: 'mscse', entryTerm: { season: 'fall', year: 2026 }, priorMs: 'none', gpa: 3.5, bachelorsAwarded: { season: 'spring', year: 2026 }, background: { bachelors: 'nd-cse', ndIntegrated: false, graduate: 'none' }, integratedBsMs: undefined, courses: [
    { courseId: 'CSE 40113', title: 'Design/Analysis of Algorithms', credits: 3, grade: 'A', term: { season: 'fall', year: 2024 }, origin: 'transfer', institution: 'University of Notre Dame', degreeLevel: 'bachelors', registeredLevel: 'undergraduate' },
    { courseId: 'CSE 40166', title: 'Computer Graphics', credits: 3, grade: 'A-', term: { season: 'spring', year: 2025 }, origin: 'transfer', institution: 'University of Notre Dame', degreeLevel: 'bachelors', registeredLevel: 'undergraduate' },
    { courseId: 'CSE 60641', title: 'Graduate Operating Systems', credits: 3, grade: 'A', term: { season: 'spring', year: 2026 }, origin: 'transfer', institution: 'University of Notre Dame', degreeLevel: 'bachelors', registeredLevel: 'undergraduate' } ], milestones: {}, attestations: {} }))`);
  await s.open(baseUrl, '.transcript-upload');
  await s.waitFor(`[...document.querySelectorAll('table.courses .cid')].map(e => e.textContent).includes('CSE 40166')`);

  // The student is never asked (DGS 2026-09-11): the app applies the two
  // 40000-level CSE courses to both degrees and saves the 60000-level one for
  // the MSCSE, and every line says which. No dropdown exists on this tab.
  const lineOf = (id) => `[...document.querySelectorAll('table.courses tr')].find(tr => tr.querySelector('.cid')?.textContent === '${id}')?.textContent ?? ''`;
  if (await s.evalJs(`document.querySelectorAll('[data-key^="course."][data-key$=".countedToward"]').length`)) throw new Error('the MSCSE tab must not ask which degrees a course counted toward');
  // The LIVE sheet decides whether these two are `yes` (counted) or
  // `adgs_approval` (counted provisionally, listed for the ADGS) for the
  // MSCSE — the DGS changes such cells (2026-09-16: both became yes). The
  // step accepts either verdict and pins what does not depend on it.
  await s.waitFor(`/pending ADGS review|waiting for the ADGS|counts toward regular courses/.test(${lineOf('CSE 40113')})`);
  // A handbook quote keeps the handbook's words on the MSCSE tab too: §3.5
  // says "With approval of the instructor and DGS", and the page's DGS → ADGS
  // rewrite skips `.rule-quote` (policy review round 4, P4-text-6; DGS
  // 2026-10-12). This 4+1 student has the shared-credits card; the §5.2
  // card ("recommended by the DGS") shows only with a transfer course.
  const sharedQuote = await s.evalJs(`document.querySelector('#req-ms-cap-sharedbs .rule-quote')?.textContent ?? ''`);
  console.log('  MSCSE §3.5 quote:', sharedQuote.slice(0, 110));
  if (!/With approval of the instructor and DGS,/.test(sharedQuote)) throw new Error('the §3.5 quote on the MSCSE tab must be the handbook’s words: ' + sharedQuote.slice(0, 200));
  const after40113 = await s.evalJs(lineOf('CSE 40113'));
  const after40166 = await s.evalJs(lineOf('CSE 40166'));
  console.log('  CSE 40113:', after40113.replace(/\s+/g, ' ').slice(0, 190));
  console.log('  CSE 40166:', after40166.replace(/\s+/g, ' ').slice(0, 190));
  const provisional = {};
  for (const [id, text] of [['CSE 40113', after40113], ['CSE 40166', after40166]]) {
    provisional[id] = /waiting for the ADGS — would count toward regular courses \(3 cr\) once approved/.test(text);
    if (!provisional[id] && !/counts toward regular courses \(3 cr\)/.test(text)) throw new Error(id + ' must be counted, provisionally or in full: ' + text.slice(0, 200));
    if (!/uses the 40000-level allowance \(6 credits, (?:CSE )?§3\.2\)/.test(text)) throw new Error(id + ' must cite the MSCSE allowance: ' + text.slice(0, 200));
  }
  // Only a 4+1's undergraduate 60000-level course earns credit (DGS
  // 2026-09-12, red-team F7). This fixture registers CSE 60641 at the
  // undergraduate level, so nothing marks the student as a 4+1: the standing
  // card asks, the course earns nothing until answered, and "Yes" counts it.
  const before60641 = await s.evalJs(lineOf('CSE 60641'));
  if (!/earns MSCSE credit only for a student who was in the Integrated B\.S\. \+ M\.S\. \(4\+1\) program(?: \((?:CSE )?§3\.5\))?; if you were, say so in the earlier-degrees questions/.test(before60641)) {
    throw new Error('unanswered 4+1: the 60000-level undergraduate course must earn nothing and say why: ' + before60641.slice(0, 220));
  }
  // The 4+1 is answered in the earlier-degrees questions since 2026-09-22.
  await s.evalJs(`document.querySelector('[data-key="standing.background.change"]').click()`);
  await s.waitFor(`document.querySelector('dialog.background-dialog[open]')`);
  // Since 2026-10-04 (P2-fourplusone-1) the "Yes" asks when the student was
  // admitted to the Integrated program: the senior fall, before the Spring 2026
  // bachelor's — so the extra senior-year course may count.
  await s.evalJs(`document.querySelector('[data-key="background.ndintegrated.yes"]').click()`);
  await s.waitFor(`document.querySelector('[data-key="background.admitted.year"]')`);
  await s.evalJs(`(() => {
    const season = document.querySelector('[data-key="background.admitted.season"]'); season.value = 'fall'; season.dispatchEvent(new Event('change'));
    const year = document.querySelector('[data-key="background.admitted.year"]'); year.value = '2025'; year.dispatchEvent(new Event('change'));
    document.querySelector('[data-key="background.save"]').click();
  })()`);
  await s.waitFor(`!document.querySelector('dialog.background-dialog')`);
  // Since 2026-10-03 a 4+1 course applied to the MSCSE alone, registered UG on
  // the transcript, counts provisionally until the ADGS confirms the UG→GR move
  // ("would count toward regular courses … once approved"); the shared pair counts outright.
  await s.waitFor(`/(counts|would count) toward regular courses/.test(${lineOf('CSE 60641')})`);
  console.log('  4+1 asked; answered Yes → the senior-year 60000-level course counts (or waits for the UG→GR confirmation)');
  // The UG-registered row waits on the ADGS's confirmation of the UG→GR move:
  // it carries the approval tick (DGS 2026-10-08), which settles it — the line
  // then counts outright and names the tick; unticked, it waits again.
  if (/would count toward regular courses/.test(await s.evalJs(lineOf('CSE 60641')))) {
    const tickKey = await s.evalJs(`[...document.querySelectorAll('table.courses tr')].find(tr => tr.querySelector('.cid')?.textContent === 'CSE 60641')?.querySelector('[data-key$=".approved"]')?.dataset.key ?? ''`);
    if (!tickKey) throw new Error('a course waiting on the UG→GR confirmation must offer “The ADGS approved this course for me”');
    await s.evalJs(`document.querySelector('[data-key="${tickKey}"]').click()`);
    await s.waitFor(`/^.*counts toward regular courses \\(3 cr\\).*approved by the ADGS for you, as you ticked on the course/.test(${lineOf('CSE 60641')})`);
    await s.evalJs(`document.querySelector('[data-key="${tickKey}"]').click()`);
    await s.waitFor(`/would count toward regular courses/.test(${lineOf('CSE 60641')})`);
    console.log('  the UG-registered course offers the approval tick; ticked, it counts and says so; unticked, it waits again');
  }
  const after60641 = await s.evalJs(lineOf('CSE 60641'));
  console.log('  CSE 60641:', after60641.replace(/\s+/g, ' ').slice(0, 190));
  // §3.5's senior-year graduate course: saved for the graduate degree and
  // said so; the two 40000-level courses are the ones applied to both.
  if (!/(counts|would count) toward regular courses \(3 cr\)/.test(after60641) || !/will apply to your MSCSE only/.test(after60641)) {
    throw new Error('a 60000-level senior-year course must count (in full, or once the UG→GR move is confirmed), for the MSCSE only: ' + after60641.slice(0, 200));
  }
  for (const [id, text] of [['CSE 40113', after40113], ['CSE 40166', after40166]]) {
    if (!/will apply to both your bachelor’s degree and your MSCSE/.test(text)) throw new Error(id + ' must say it applies to both degrees: ' + text.slice(0, 200));
  }
  const dgsCard = await s.evalJs(`document.querySelector('.dgs-review')?.textContent ?? ''`);
  for (const id of ['CSE 40113', 'CSE 40166']) {
    if (provisional[id] && !dgsCard.includes(id)) throw new Error(id + ' must be listed for the DGS: ' + dgsCard.slice(0, 300));
    if (!provisional[id] && dgsCard.includes(id)) throw new Error(id + ' is counted by the sheet and must not be asked about: ' + dgsCard.slice(0, 300));
  }
  if (Object.values(provisional).some(Boolean) && !/may count toward the MSCSE \(§3\.2\) inside the allowance for courses below the 60000 level/.test(dgsCard)) {
    throw new Error('the review card must say what the 40000-level courses may do: ' + dgsCard.slice(0, 400));
  }
  await s.shot('mscse-prior-undergrad');
  console.log('  MSCSE + ND undergraduate transcript: 40000-level courses offered, asked about, counted provisionally and listed for the DGS');

  // 11) The MSCSE has no qualifying examination, so nothing about §4.4.1 core
  //     knowledge or §4.4.2 specialization may reach a student on this tab
  //     (DGS 2026-09-11). Asserted over the whole page, and over the preview
  //     of an external transcript — where the undergraduate notes used to say
  //     "core knowledge only" whichever degree the student was in.
  const FORBIDDEN = /§4(\.\d)*\b|core.knowledge|core area|core-area|core keyword|specialization|qualifying examination|qualifier/i;
  // The program tabs are the one place "Ph.D. §4" belongs on this page.
  const tabLabels = await s.evalJs(`JSON.stringify([...document.querySelectorAll('.tabs button')].map(b => b.textContent.trim()))`);
  const pageText = (await s.evalJs(`document.querySelector('#app').innerText`)).split('\n').filter((line) => !JSON.parse(tabLabels).includes(line.trim())).join('\n');
  // A Graduate School citation (“Academic Code §4.4”) is not the CSE handbook's §4 (2026-10-03).
  const offending = pageText.split('\n').filter((line) => FORBIDDEN.test(line.replace(/(?:Academic Code|DGS Handbook) §\d+(?:\.\d+)*/g, '')));
  if (offending.length > 0) throw new Error('the MSCSE tab must not mention the qualifying examination:\n  ' + offending.slice(0, 6).join('\n  '));
  console.log('  MSCSE tab: no §4.4.1 / §4.4.2 anywhere on the page (' + pageText.length + ' characters checked)');
  // …and the decider is the ADGS (DGS 2026-09-11): outside the contact card,
  // the notices, the glossary, the footer and the quoted handbook sentences
  // (`.rule-quote`, the handbook's own words — P4-text-6, DGS 2026-10-12)
  // and the rules-sheet box's heading, which is for the DGS who keeps the
  // sheet (round 5, item 18; verification, sheet-pages-7),
  // "DGS" alone must not appear.
  const dgsLines = (await s.evalJs(`(() => { const c = document.querySelector('#app').cloneNode(true); c.querySelectorAll('.contact-card, .notice-line, .notice-details, details.glossary, .print-header, footer, .tabs, .rule-quote, details.diagnostics > summary, [data-keep-dgs]').forEach(e => e.remove()); return c.textContent; })()`))
    // "DGS Handbook" is the Graduate School's document, not the decider (2026-10-03),
    // and the DGS's own dated rulings keep the DGS's name — "DGS decision
    // 2026-08-31", "(DGS 2026-10-03)" (policy review round 3, P3-text-engine-4).
    // The same rule as src/engine/decider.ts DECIDER_DGS; change both together.
    .split(/[.!?]\s|\n/).map((l) => l.trim()).filter((l) => /\bDGS\b(?! Handbook| decision 20\d\d| 20\d\d-\d\d)/.test(l));
  if (dgsLines.length) throw new Error('the MSCSE tab must send the student to the ADGS, not the DGS:\n  ' + dgsLines.slice(0, 6).join('\n  '));
  const reviewHead = await s.evalJs(`document.querySelector('.dgs-review h2')?.textContent ?? ''`);
  // The review card is always shown (DGS 2026-10-16) — with “0 courses” when the live sheet has settled every course (both 40xxx rows are `yes` since 2026-09-16) — and addresses the ADGS.
  if (!/^Ask the ADGS to review/.test(reviewHead)) throw new Error('the review card must address the ADGS on the MSCSE tab: ' + reviewHead);
  const reviewIdleMs = JSON.parse(await s.evalJs(`JSON.stringify((() => { const card = document.querySelector('#dgs-review'); const b = card?.querySelector('[data-key="review.copy"]'); return { idle: !!card?.classList.contains('is-idle'), inactive: b?.getAttribute('aria-disabled') ?? null, reason: (b?.getAttribute('title') ?? '').slice(0, 60) }; })())`));
  if (reviewIdleMs.idle && (reviewIdleMs.inactive !== 'true' || reviewIdleMs.reason !== 'Nothing for the ADGS to review yet. This becomes active when')) throw new Error('with nothing to review the ADGS card waits, saying why: ' + JSON.stringify(reviewIdleMs));
  console.log('  MSCSE tab: every decision goes to the ADGS — no standalone "DGS" outside the contact card, notices, glossary and footer');

  // This record answered "no graduate degree", so it has no Master's row
  // (DGS 2026-09-22); say a master's elsewhere before importing one. A 4+1
  // student cannot have one (DGS 2026-10-08: the option is not offered while
  // the 4+1 is "Yes"), so the 4+1 goes back to "No" first — the record is
  // reset right after the preview below.
  await s.evalJs(`document.querySelector('[data-key="standing.background.change"]').click()`);
  await s.waitFor(`document.querySelector('dialog.background-dialog[open]')`);
  // …and, with only “No” left to answer, is not asked (2026-12-27); Save does not wait for it.
  const askedOf4plus1 = JSON.parse(await s.evalJs(`JSON.stringify({ shown: [...document.querySelectorAll('[data-key^="background.graduate."]')].some((i) => i.closest('label').offsetParent !== null), saveDisabled: document.querySelector('[data-key="background.save"]').disabled })`));
  if (askedOf4plus1.shown || askedOf4plus1.saveDisabled) throw new Error('an MSCSE student in the 4+1 must not be asked about an earlier graduate degree: ' + JSON.stringify(askedOf4plus1));
  await s.evalJs(`document.querySelector('[data-key="background.ndintegrated.no"]').click()`);
  await s.evalJs(`(() => { for (const k of ['background.graduate.elsewhere', 'background.elsewheredegree.masters', 'background.finished.yes']) document.querySelector('[data-key="' + k + '"]').click(); document.querySelector('[data-key="background.save"]').click(); })()`);
  await s.waitFor(`!document.querySelector('dialog.background-dialog') && !!document.querySelector('[data-key="ext.import.masters"]')`);
  await s.setFileInput('.external-file-masters', combinedPdf);
  await s.waitFor(`document.querySelector('.external-card .transcript-preview table tr:nth-child(2)')`);
  const previewText = await s.evalJs(
    `(() => { const b = document.querySelector('.external-card .transcript-preview'); return b.innerText + ' || ' + [...b.querySelectorAll('[title]')].map(e => e.title).join(' || '); })()`,
  );
  const previewOffending = previewText.split(/\n|\|\|/).filter((line) => FORBIDDEN.test(line));
  if (previewOffending.length > 0) throw new Error('the MSCSE preview must not mention the qualifying examination:\n  ' + previewOffending.slice(0, 6).join('\n  '));
  const ugOffered = await s.evalJs(
    `[...document.querySelectorAll('.external-card .transcript-preview table tr')].slice(1).map(tr => (tr.querySelector('.cell-course input')?.value ?? tr.querySelector('.cell-course .course-id')?.textContent) + ':' + (tr.querySelector('.cell-check input').checked ? 'ticked' : 'unticked') + ':' + tr.querySelector('select.row-level').value)`,
  );
  console.log('  MSCSE + a combined external transcript:', JSON.stringify(ugOffered));
  // CS 35400 "Operating Systems" is undergraduate on that transcript: a core
  // keyword is no reason to offer it to an MSCSE student.
  if (ugOffered.some((r) => /^CS 35400/.test(r) && /:ticked/.test(r))) throw new Error('an undergraduate row must not be offered to an MSCSE student: ' + JSON.stringify(ugOffered));
  await s.shot('mscse-external-preview');
  await s.evalJs(`[...document.querySelectorAll('.external-card button')].find(b => b.textContent === 'Cancel').click()`);
  await s.waitFor(`!document.querySelector('.external-card .transcript-preview')`);
  console.log('  MSCSE preview: undergraduate rows are not offered on a core-sounding title, and no note names the qualifier');

  // The earlier degrees are the notice's (DGS 2026-12-08, reversing
  // 2026-10-08's Option 1): a fresh Ph.D. record answers them there — a Notre
  // Dame CSE bachelor's, not in the 4+1, no graduate degree before — and the
  // insideND-layout transcript imported after leaves the answer as given.
  {
    await s.evalJs(`window.confirm = () => true; document.querySelector('[data-key="tools.reset"]').click()`);
    await s.waitFor(`document.querySelector('.consent-overlay')`);
    await s.evalJs(`document.querySelector('[data-key="consent.program.phd"]').click()`);
    if (!(await s.evalJs(`!!document.querySelector('dialog.consent [data-key="consent.bachelors.nd-cse"]')`))) throw new Error('the opening dialog must ask the earlier degrees under the program (DGS 2026-12-08)');
    for (const k of ['consent.ack', 'consent.bachelors.nd-cse', 'consent.graduate.none', 'consent.ndintegrated.no']) await s.evalJs(`document.querySelector('[data-key="${k}"]').click()`);
    await s.evalJs(CONTINUE_AFTER_RESET);
    await s.waitFor(`!document.querySelector('.consent-overlay')`);
    const answerLine = await s.evalJs(`document.querySelector('[data-key="transcripts.background"]')?.textContent ?? ''`);
    if (!/^Bachelor’s: Notre Dame CSE · Graduate degree before this program: none — Change\.$/.test(answerLine) || (await s.evalJs(`!!document.querySelector('.external-slot [data-key^="ext.import."]')`))) throw new Error('a Notre Dame bachelor’s and no graduate degree: the answer line and no Previous row — ' + answerLine);
    // At phone width (UI review, 2026-10-08): the rows that start unticked are
    // tucked — really hidden in the stack layout — behind a toggle whose
    // aria-expanded follows it, with Add at the top too.
    await s.setViewport({ width: 390, height: 844, settleMs: 200 });
    await s.setFileInput('.transcript-upload input[type=file]', ndInsideNdPdf);
    await s.waitFor(`document.querySelector('.transcript-preview')`);
    // Every term and both levels' totals add up (item 11, 2026-10-11): no warning.
    if (await s.evalJs(`!!document.querySelector('[data-key="preview.totals"]')`)) throw new Error('the insideND transcript adds up — no totals warning may show: ' + (await s.evalJs(`document.querySelector('[data-key="preview.totals"]').textContent`)));
    const tuck = async () => JSON.parse(await s.evalJs(`JSON.stringify((() => { const rows = [...document.querySelectorAll('.transcript-preview table tr')].slice(1); const t = document.querySelector('[data-key="preview.unticked.toggle"]'); return { rows: rows.length, shown: rows.filter((r) => getComputedStyle(r).display !== 'none').length, toggle: t?.textContent ?? '', expanded: t?.getAttribute('aria-expanded') ?? '', top: !!document.querySelector('[data-key="preview.add.top"]') }; })())`));
    const t0 = await tuck();
    if (!t0.top || t0.shown >= t0.rows || !/^Show the \d+ courses? that start unticked$/.test(t0.toggle) || t0.expanded !== 'false') throw new Error('phone preview: unticked rows must be tucked behind the toggle, Add at the top: ' + JSON.stringify(t0));
    await s.evalJs(`document.querySelector('[data-key="preview.unticked.toggle"]').click()`);
    await s.settle();
    const t1 = await tuck();
    if (t1.shown !== t1.rows || t1.expanded !== 'true') throw new Error('phone preview: Show must show every row: ' + JSON.stringify(t1));
    await s.evalJs(`document.querySelector('[data-key="preview.unticked.toggle"]').click()`);
    await s.settle();
    const t2 = await tuck();
    if (t2.shown !== t0.shown || t2.expanded !== 'false') throw new Error('phone preview: Hide must tuck them again, aria-expanded back to false: ' + JSON.stringify(t2));
    console.log(`  phone preview: ${t0.rows - t0.shown} of ${t0.rows} rows tucked behind the toggle (aria-expanded follows), Add at the top`);
    await s.setViewport({ width: 1400, height: 1900, settleMs: 200 });
    const entry = await s.evalJs(`document.querySelector('.transcript-preview .entry-term-line')?.textContent ?? ''`);
    if (!entry.includes('Fall 2025')) throw new Error('the insideND transcript’s entry term is its first graduate term, Fall 2025: ' + entry.slice(0, 120));
    await s.evalJs(`[...document.querySelectorAll('.transcript-preview button')].find(b => /^Add \\d+ selected course/.test(b.textContent)).click()`);
    await s.waitFor(`!document.querySelector('.transcript-preview')`);
    const after = await s.evalJs(`document.querySelector('[data-key="transcripts.background"]')?.textContent ?? ''`);
    if (after !== answerLine) throw new Error('an import leaves the earlier-degrees answer as the student gave it: ' + after);
    console.log('  the earlier degrees answered in the notice: one line with Change, no Previous row for a Notre Dame bachelor’s; the insideND import leaves the answer as given');
  }

  // A new student's official transcript as Parchment delivers it (DGS
  // 2026-10-14: "This looks like an ND transcript, but no course lines could be
  // read from it"): a delivery cover first, then the record, whose rows in
  // progress print "IN PROGRESS" after the credits beside a one-letter cell.
  // Every row reads, in progress, the entry term is that first semester, and
  // Add puts the four courses on the record.
  {
    await s.evalJs(`window.confirm = () => true; document.querySelector('[data-key="tools.reset"]').click()`);
    await s.waitFor(`document.querySelector('.consent-overlay')`);
    await s.evalJs(`document.querySelector('[data-key="consent.program.phd"]').click()`);
    for (const k of ['consent.ack', 'consent.bachelors.elsewhere', 'consent.graduate.none']) await s.evalJs(`document.querySelector('[data-key="${k}"]').click()`);
    await s.evalJs(CONTINUE_AFTER_RESET);
    await s.waitFor(`!document.querySelector('.consent-overlay')`);
    await s.setFileInput('.transcript-upload input[type=file]', ndParchmentNewPdf);
    await s.waitFor(`document.querySelector('.transcript-preview') || document.querySelector('[data-key="import.nd.error"]')`);
    const error = await s.evalJs(`document.querySelector('[data-key="import.nd.error"]')?.textContent ?? ''`);
    if (error) throw new Error('the new student’s official transcript must read: ' + error);
    const rows = JSON.parse(await s.evalJs(`JSON.stringify([...document.querySelectorAll('.transcript-preview table tr')].slice(1).map((r) => [r.querySelector('.cid')?.textContent, r.querySelector('.ctitle')?.textContent, r.querySelector('[data-label="Credits"]')?.textContent, r.querySelector('[data-label="Grade"]')?.textContent, r.querySelector('input[type=checkbox]')?.checked]))`));
    const expected = [
      ['CSE 60111', 'Complexity and Algorithms', '3', 'In progress', true],
      ['CSE 60641', 'Graduate Operating Systems', '3', 'In progress', true],
      ['CSE 60321', 'Computer Architecture I', '3', 'In progress', true],
      ['CSE 63801', 'Graduate Research Seminar', '1', 'In progress', true],
    ];
    if (JSON.stringify(rows) !== JSON.stringify(expected)) throw new Error('the four courses in progress, ticked, titles clean: ' + JSON.stringify(rows));
    const entry = await s.evalJs(`document.querySelector('.transcript-preview .entry-term-line')?.textContent ?? ''`);
    if (!entry.includes('Fall 2026')) throw new Error('the entry term is the first semester, Fall 2026: ' + entry.slice(0, 160));
    await s.evalJs(`document.querySelector('.transcript-preview').scrollIntoView({ block: 'start' })`);
    await s.shot('nd-parchment-new-student-preview');
    await s.evalJs(`[...document.querySelectorAll('.transcript-preview button')].find(b => /^Add \\d+ selected course/.test(b.textContent)).click()`);
    await s.waitFor(`!document.querySelector('.transcript-preview')`);
    const saved = JSON.parse(await s.evalJs(`JSON.stringify(JSON.parse(localStorage.getItem('cse-degree-audit/v1/student')).courses.map((c) => [c.courseId, c.grade, c.credits, c.term.season + ' ' + c.term.year]))`));
    if (JSON.stringify(saved) !== JSON.stringify(expected.map(([id, , cr]) => [id, 'IP', Number(cr), 'fall 2026']))) throw new Error('Add must put the four courses on the record, in progress: ' + JSON.stringify(saved));
    // The GPA card (DGS 2026-10-14): in the first semester, before any grade,
    // the semester that brings it is what is in progress (DGS 2026-12-24); once Fall 2026 has ended (this fixture is dated), the GPA
    // is asked for again — by the page's own semester, which is the rules sheet's
    // from the day Fall 2026 is over (DGS 2026-12-26).
    const gpaCard = await s.evalJs(`(() => { const c = [...document.querySelectorAll('.req')].find((e) => /^Cumulative GPA of at least/.test(e.querySelector('.req-title')?.textContent ?? '')); return c ? c.querySelector('.pill').textContent + ' | ' + c.textContent : ''; })()`);
    const firstSemester = (await s.evalJs(`document.querySelector('.masthead .semester-line strong').textContent`)) === 'Fall 2026';
    if (firstSemester ? !/^In progress \| .*In progress: Fall 2026 — your GPA comes with its grades\./.test(gpaCard) : !/Enter your graduate-level cumulative GPA/.test(gpaCard)) throw new Error(`the GPA card ${firstSemester ? 'must name the first semester as what brings the GPA' : 'must ask for the GPA once the first semester has ended'}: ` + gpaCard.slice(0, 200));
    await s.evalJs(`document.getElementById('req-shared-gpa')?.scrollIntoView({ block: 'center' })`);
    await s.shot('nd-new-student-gpa-card');
    console.log('  Parchment-delivered official transcript of a new student: 4 courses in progress read past the delivery cover, entry term Fall 2026, added; GPA card: ' + (firstSemester ? 'in progress, with its semester' : 'asks for the GPA (Fall 2026 has ended)'));
    await checkQuestionsDecideRows(s);
    await checkSeveralTranscripts(s, pdfs);
    await checkHandSetAwardLevels(s, baseUrl, pdfs);
    await checkAnswersDecideTakenAs(s, baseUrl, pdfs);
    await checkFourPlusOne(s, baseUrl, pdfs);
    await checkSeparatePrograms(s, baseUrl, pdfs);
    await checkReadInFlight(s, baseUrl, pdfs);
    await checkOcrStartHeld(s, baseUrl, pdfs);
    await checkZeroCreditRows(s, baseUrl, pdfs);
    await checkEntryTermOffer(s, baseUrl, pdfs);
    await checkUndoKeepsAnswer(s, baseUrl, pdfs);
    await checkLeftOut(s, baseUrl, pdfs);
    await checkPreviewFocus(s, baseUrl, pdfs);
    await checkListUntilAllIn(s, baseUrl, pdfs);
  }
}

/** The list of missing transcripts, until every one is in (DGS 2026-12-27): it
 * stands where the results would, each Add takes its row off, and the results
 * come by themselves with the last one — nothing else is pressed. A row skipped
 * counts as answered; a transcript removed brings the list back. The rest of
 * the list is drive-a11y.mjs's (checkMissingTranscripts). Invented PDFs. */
async function checkListUntilAllIn(s, baseUrl, pdfs) {
  await s.evalJs(`localStorage.clear()`);
  await s.open(baseUrl, '.transcript-upload'); // a bachelor's elsewhere, and a finished master's AND Ph.D. elsewhere
  await s.evalJs(`${goOnWithout(true)}; window.__leaving = true; location.reload()`);
  await s.waitFor(`!window.__leaving && (document.querySelector('.transcript-upload') || document.querySelector('.load-card.failed'))`, 60000);
  if (await s.evalJs(`!!document.querySelector('.load-card.failed')`)) {
    await s.evalJs(`document.querySelector('.load-card.failed button.use-saved').click()`);
    await s.waitFor(`document.querySelector('.transcript-upload')`);
  }
  await s.settle();
  const list = async () =>
    JSON.parse(await s.evalJs(`JSON.stringify({
      count: document.querySelector('#report .transcripts-first .subline')?.textContent ?? null,
      words: [...document.querySelectorAll('#report .transcript .transcript-word')].map((e) => e.textContent.replace(/\\d+ courses?/, 'n courses')),
      waits: [...document.querySelectorAll('#report .transcript .btn.inactive[aria-disabled="true"]')].length,
      results: document.querySelectorAll('#report .req').length > 5,
      note: document.querySelector('#report .not-imported')?.textContent ?? null,
    })`));
  const same = (what, got, want) => {
    if (JSON.stringify(got) !== JSON.stringify(want)) throw new Error(`the list until every transcript is in: ${what}\n   got ${JSON.stringify(got)}\n  want ${JSON.stringify(want)}`);
  };
  const shown = (count, words, waits = 0) => ({ count, words, waits, results: false, note: null });
  same('a new record', await list(), shown('All 4 are still missing.', ['Missing', 'Missing', 'Missing', 'Missing']));
  await s.setFileInput('.transcript-upload input[type=file]', pdfs.nd);
  await s.waitFor(`document.querySelector('[data-key="preview.add"]')`, 30000);
  same('a preview open holds the other Imports', (await list()).waits, 4);
  await s.evalJs(`document.querySelector('[data-key="preview.add"]').click()`);
  await s.waitFor(`document.querySelector('[data-key="import.nd.remove"]')`);
  await s.settle(300);
  const afterNd = await list();
  same('the Notre Dame transcript in', afterNd, shown('3 of 4 are still missing.', ['Added · n courses', 'Missing', 'Missing', 'Missing']));
  await s.shot('transcripts-list');
  const add = async (slot, pdf) => {
    await s.setFileInput(`.external-file-${slot}`, pdf);
    await s.waitFor(`document.querySelector('[data-key="ext.preview.add"]')`, 30000);
    await s.evalJs(`document.querySelector('[data-key="ext.preview.add"]').click()`);
    await s.waitFor(`document.querySelector('[data-key="ext.remove.${slot}"]')`, 10000);
    await s.settle(300);
  };
  await add('masters', pdfs.external);
  same('the master’s in', await list(), shown('2 of 4 are still missing.', ['Added · n courses', 'Missing', 'Added · n courses', 'Missing']));
  // The university may print both graduate degrees on one transcript: the other row can be skipped.
  await s.evalJs(`document.querySelector('[data-key="ext.skip.phd"]').click()`);
  await s.settle(300);
  same('the Ph.D. row skipped', await list(), shown('1 of 4 is still missing.', ['Added · n courses', 'Missing', 'Added · n courses', 'Skipped']));
  await add('bachelors', pdfs.undergradScholarship);
  same('the last one in: the results, by themselves', await list(), { count: null, words: [], waits: 0, results: true, note: 'Skipped: Previous Ph.D. Transcript.' });
  await s.evalJs(`(() => { window.confirm = () => true; document.querySelector('[data-key="ext.remove.masters"]').click(); })()`);
  await s.waitFor(`!document.querySelector('[data-key="ext.remove.masters"]')`);
  await s.settle(300);
  same('a transcript removed', await list(), shown('1 of 4 is still missing.', ['Added · n courses', 'Added · n courses', 'Missing', 'Skipped']));
  // An undergraduate transcript with nothing the page can use: its preview says
  // how to finish the row all the same (W-CL1219).
  await s.evalJs(`document.querySelector('[data-key="ext.remove.bachelors"]').click()`);
  await s.waitFor(`!document.querySelector('[data-key="ext.remove.bachelors"]')`);
  await s.setFileInput('.external-file-bachelors', pdfs.externalUnofficial);
  await s.waitFor(`document.querySelector('[data-key="ext.preview.add"]')`, 30000);
  same('nothing on it can count', JSON.parse(await s.evalJs(`JSON.stringify([document.querySelector('[data-key="ext.preview.add"]').textContent, document.querySelector('[data-key="ext.preview.noneCounts"]')?.textContent.trim() ?? null])`)), ['Add 0 selected courses', 'None of its courses can count here, so there is nothing to add: choose Cancel, then press “Skip” on this row.']);
  await s.evalJs(`localStorage.clear()`);
  await s.open(baseUrl, '.transcript-upload');
  console.log('  the list of missing transcripts: each Add takes its row off, the last one brings the results, a Remove brings the list back; a transcript with nothing to add says to skip its row');
}

/** Grades between two of the app's letters, and results that are no letter (DGS
 * 2026-12-28: "Add grade conversion so that the grades are imported correctly"):
 * the table of the campus the student picks fills them in, each with its printed
 * mark beside it, a mark the table does not name stays the student's, and a row the
 * table marks as credit from elsewhere (T) is left out and counted. The page
 * is served the committed snapshot with that campus's row as this check needs it,
 * whatever the live sheet says. Chrome only (the Fetch domain). */
async function checkCampusGradeTable(s, baseUrl, pdfs) {
  if (typeof s.serveSheetTabs !== 'function') return;
  const urls = JSON.parse(readFileSync(new URL('../../data/sheet-urls.json', import.meta.url), 'utf8'));
  const snapshot = JSON.parse(readFileSync(new URL('../../data/snapshot.json', import.meta.url), 'utf8')).csv;
  const gidOf = (tab) => /gid=([0-9]+)/.exec(urls[tab] ?? '')?.[1];
  const [head, ...rows] = parseCsv(snapshot.universities);
  const cells = { university: 'University of Wisconsin–Madison', credit_system: 'semester', grade_scale: 'B+ "AB"; C+ "BC"; S "SD"; U "UD"; U "N"; W "DR"; TR "T"; TR "TI"' };
  const universities = serializeCsv([head, ...rows.filter((r) => r[head.indexOf('university')] !== cells.university), head.map((h) => cells[h] ?? '')]);
  const restore = await s.serveSheetTabs(Object.fromEntries(Object.entries({ ...snapshot, universities }).filter(([tab]) => gidOf(tab)).map(([tab, csv]) => [gidOf(tab), csv])));
  try {
    await s.evalJs(`localStorage.clear()`);
    await s.open(baseUrl, '.transcript-upload');
    await s.setFileInput('.external-file-masters', pdfs.uw);
    await s.waitFor(`!!document.querySelector('[data-key="ext.preview.campus"]')`);
    const grades = async () => JSON.parse(await s.evalJs(`JSON.stringify([...document.querySelectorAll('.transcript-preview [data-key$=".grade"]')].map((e) => (e.tagName === 'SELECT' ? e.selectedOptions[0].textContent : e.textContent)))`));
    const left = (mark) => `choose… (transcript says “${mark}”)`;
    const before = await grades();
    if (JSON.stringify(before) !== JSON.stringify([left('T'), left('T'), left('AB'), left('BC'), 'A', left('DR'), left('SD'), left('UD'), left('NW')])) throw new Error('without a campus every mark but the A is the student’s to read: ' + JSON.stringify(before));
    await s.evalJs(`(() => { const sel = document.querySelector('[data-key="ext.preview.campus"]'); sel.value = 'Madison'; sel.dispatchEvent(new Event('change')); })()`);
    await s.waitFor(`document.querySelector('[data-key="ext.preview.university"]')?.value === 'University of Wisconsin–Madison'`);
    const after = await grades();
    if (JSON.stringify(after) !== JSON.stringify(['B+ (AB)', 'C+ (BC)', 'A', 'W (DR)', 'S (SD)', 'U (UD)', left('NW')])) throw new Error('the campus’s grade table must fill in its marks: ' + JSON.stringify(after));
    const note = await s.evalJs(`document.querySelector('[data-key="ext.preview.gradescale"]')?.textContent ?? ''`);
    if (!/DGS’s table for University of Wisconsin–Madison \(B\+ “AB”, C\+ “BC”, S “SD”, U “UD”, U “N”, W “DR”\)/.test(note)) throw new Error('the preview must say which table read the marks: ' + note);
    const campusWidth = await s.evalJs(`Math.round(document.querySelector('[data-key="ext.preview.campus"]').getBoundingClientRect().width)`);
    if (campusWidth < 200) throw new Error(`the campus menu must show the campus's name: ${campusWidth} px wide`);
    const aside = await s.evalJs(`document.querySelector('[data-key="ext.preview.transferMarked"]')?.textContent ?? ''`);
    if (aside !== '2 rows graded “T” were left out: at University of Wisconsin–Madison, that is credit from another school or an exam. A course taken at another school belongs on that school’s own transcript.') throw new Error('the preview must say how many T rows it left out, and why: ' + aside);
    await s.shotElement('campus-grade-table', '.transcript-preview');
    console.log('  the grade table of the campus the student picked:', after.join(', '));
  } finally {
    await restore();
    await s.evalJs(`localStorage.clear()`);
  }
}

// Focus around a transcript preview (red-team RT-231, 2026-12-11): a preview
// that opens takes the focus to its heading, and either Cancel puts it back on
// the Import button that opened it — the row's own, the one in its "Another …
// transcript?" fold once the row holds a transcript, or that fold's summary
// when the fold was closed meanwhile — never on the page's top (it fell to
// <body>, and the next Tab went to "Skip to the report"). The Notre Dame row's
// preview the same. Every step is read before any is judged, so one run says
// all that is wrong.
async function checkPreviewFocus(s, baseUrl, pdfs) {
  const focused = () => s.evalJs(`document.activeElement?.dataset?.key ?? document.activeElement?.tagName ?? ''`);
  const open = async (importKey, input, pdf, addKey) => {
    await s.evalJs(`document.querySelector('[data-key="${importKey}"]').focus()`);
    await s.setFileInput(input, pdf);
    await s.waitFor(`document.querySelector('[data-key="${addKey}"]')`, 30000);
    await s.settle();
    return focused();
  };
  const cancel = async (cancelKey) => {
    await s.evalJs(`(() => { const b = document.querySelector('[data-key="${cancelKey}"]'); b.focus(); b.click(); })()`);
    await s.waitFor(`!document.querySelector('.transcript-preview')`);
    await s.settle();
    return focused();
  };
  const fold = (open) => s.evalJs(`document.querySelector('details[data-key="rare.ext.another.masters"]').open = ${open}`);
  await s.evalJs(`localStorage.clear()`);
  await s.open(baseUrl, '.transcript-upload');
  const seen = {};
  const want = {};
  want.opened = 'ext.preview.heading';
  seen.opened = await open('ext.import.masters', '.external-file-masters', pdfs.external, 'ext.preview.add');
  want.cancelled = 'ext.import.masters';
  seen.cancelled = await cancel('ext.preview.cancel');
  await open('ext.import.masters', '.external-file-masters', pdfs.external, 'ext.preview.add');
  want.cancelledTop = 'ext.import.masters';
  seen.cancelledTop = await cancel('ext.preview.cancel.top');
  await open('ext.import.masters', '.external-file-masters', pdfs.external, 'ext.preview.add');
  await s.evalJs(`document.querySelector('[data-key="ext.preview.add"]').click()`);
  await s.waitFor(`!document.querySelector('.transcript-preview') && !!document.querySelector('[data-key="ext.remove.masters"]')`);
  await fold(true);
  want.anotherOpened = 'ext.preview.heading';
  seen.anotherOpened = await open('ext.another.import.masters', '.external-file-masters', pdfs.external, 'ext.preview.add');
  want.anotherCancelled = 'ext.another.import.masters';
  seen.anotherCancelled = await cancel('ext.preview.cancel');
  await open('ext.another.import.masters', '.external-file-masters', pdfs.external, 'ext.preview.add');
  await fold(false);
  want.foldClosedCancelled = 'rare.ext.another.masters.summary';
  seen.foldClosedCancelled = await cancel('ext.preview.cancel.top');
  want.ndOpened = 'preview.heading';
  seen.ndOpened = await open('import.nd', '.transcript-upload input[type=file]', pdfs.nd, 'preview.add');
  want.ndCancelled = 'import.nd';
  seen.ndCancelled = await cancel('preview.cancel');
  console.log('  focus around a preview:', JSON.stringify(seen));
  if (JSON.stringify(seen) !== JSON.stringify(want)) throw new Error('a preview takes the focus to its heading, and Cancel gives it back to the Import that opened it (red-team RT-231): want ' + JSON.stringify(want));
}

// An Undo of a Remove after the earlier-degrees answer changed (red-team
// RT-128, 2026-12-11): the courses come back, and "Prior graduate study" stays
// what the newer answer decided — the Undo put back the old value beside it,
// the §5.2 cap at 24 credits where the answer gives 6.
async function checkUndoKeepsAnswer(s, baseUrl, pdfs) {
  const student = async () => JSON.parse(await s.evalJs(`localStorage.getItem('cse-degree-audit/v1/student') ?? '{}'`));
  await s.evalJs(`localStorage.clear()`);
  await s.open(baseUrl, '.transcript-upload');
  await s.setFileInput('.external-file-masters', pdfs.external);
  await s.waitFor(`document.querySelector('.external-card .transcript-preview [data-key="ext.preview.add"]')`, 30000);
  await s.evalJs(`document.querySelector('[data-key="ext.preview.add"]').click()`);
  await s.waitFor(`!document.querySelector('.external-card .transcript-preview') && !!document.querySelector('[data-key="ext.remove.masters"]')`);
  const added = await student();
  if (added.priorMs !== 'completed') throw new Error('a finished master’s answered: Prior graduate study completed — ' + added.priorMs);
  await s.evalJs(`(() => { window.confirm = () => true; document.querySelector('[data-key="ext.remove.masters"]').click(); })()`);
  await s.waitFor(`[...document.querySelectorAll('.toast button')].some((b) => b.textContent === 'Undo')`);
  await s.evalJs(`document.querySelector('[data-key="transcripts.background.change"]').click()`);
  await s.waitFor(`document.querySelector('dialog.background-dialog[open]')`);
  await s.evalJs(`document.querySelector('[data-key="background.finished.no"]').click()`);
  await s.evalJs(`document.querySelector('[data-key="background.save"]').click()`);
  await s.waitFor(`!document.querySelector('dialog.background-dialog')`);
  await s.evalJs(`[...document.querySelectorAll('.toast button')].find((b) => b.textContent === 'Undo').click()`);
  await s.waitFor(`!!document.querySelector('[data-key="ext.remove.masters"]')`);
  await s.settle();
  const undone = await student();
  const courses = undone.courses.filter((c) => c.institution === 'Purdue University').length;
  console.log('  Remove, the answer changed to “not finished”, Undo:', JSON.stringify({ courses, priorMs: undone.priorMs, finished: undone.background?.finished }));
  if (courses !== 3 || undone.background?.finished !== false || undone.priorMs !== 'unfinished') throw new Error('the Undo puts the courses back and leaves Prior graduate study to the newer answer (red-team RT-128): ' + JSON.stringify({ courses, priorMs: undone.priorMs, background: undone.background }));
}

/** A course of an imported transcript that the student leaves out is named in the
 * emails (DGS 2026-12-29: "Mark them"): unticked in either preview, or taken off the
 * list. Its Undo, the transcript's Remove and Import again take the note with them,
 * and a row removed in simulation mode is a plan, not a note. Invented transcripts. */
async function checkLeftOut(s, baseUrl, pdfs) {
  const STUDENT = `(() => { const r = JSON.parse(localStorage.getItem('cse-degree-audit/v1/student') ?? '{}'); return r.student ?? r; })()`;
  const LINE = `document.querySelector('[data-key="coursework.leftout"]')?.textContent ?? null`;
  const noted = async () => JSON.parse(await s.evalJs(`JSON.stringify((${STUDENT}.leftOut ?? []).map((r) => r.courseId))`));
  const line = () => s.evalJs(LINE);
  const toast = () => s.evalJs(`[...document.querySelectorAll('.toast')].map((t) => t.textContent).join(' | ')`);
  const same = (what, got, want) => {
    if (JSON.stringify(got) !== JSON.stringify(want)) throw new Error(`courses the student left out: ${what}\n   got ${JSON.stringify(got)}\n  want ${JSON.stringify(want)}`);
  };
  const undo = async (says) => {
    await s.evalJs(`[...document.querySelectorAll('.toast.has-action')].find((t) => t.textContent.includes(${JSON.stringify(says)})).querySelector('.toast-action').click()`);
    await s.settle(300);
  };
  const rowOf = (id) => s.evalJs(`${STUDENT}.courses.findIndex((c) => c.courseId === ${JSON.stringify(id)})`);
  const remove = async (id) => {
    await s.evalJs(`document.querySelector('[data-key="course.${await rowOf(id)}.remove"]').click()`);
    await s.settle(300);
  };

  await s.evalJs(`localStorage.clear()`);
  await s.open(baseUrl, '.transcript-upload');
  // The Notre Dame preview: the first ticked row, unticked.
  const addNd = async (untick) => {
    await s.setFileInput('.transcript-upload input[type=file]', pdfs.nd);
    await s.waitFor(`document.querySelector('[data-key="preview.add"]')`, 30000);
    const id = untick
      ? await s.evalJs(`(() => { const box = [...document.querySelectorAll('[data-key^="preview.row."]')].find((b) => b.checked); const id = box.getAttribute('aria-label').replace(/^Add (.*) \\(.*$/, '$1'); box.click(); return id; })()`)
      : null;
    await s.evalJs(`document.querySelector('[data-key="preview.add"]').click()`);
    await s.waitFor(`document.querySelector('[data-key="import.nd.remove"]')`);
    await s.settle(300);
    return id;
  };
  const nd = await addNd(true);
  if (!/ You left out 1 course; your request emails will say so\./.test(await toast())) throw new Error('the message after Add says what was left out: ' + (await toast()));
  same('unticked in the Notre Dame preview — not the rows the page left out', await noted(), [nd]);
  // Another university's: the last ticked row.
  await s.setFileInput('.external-file-masters', pdfs.external);
  await s.waitFor(`document.querySelector('[data-key="ext.preview.add"]')`, 30000);
  const other = await s.evalJs(`(() => { const box = [...document.querySelectorAll('[data-key^="ext.row."][data-key$=".include"]')].filter((b) => b.checked).at(-1); const id = box.getAttribute('aria-label').replace(/^Add /, ''); box.click(); return id; })()`);
  await s.evalJs(`document.querySelector('[data-key="ext.preview.add"]').click()`);
  await s.waitFor(`document.querySelector('[data-key="ext.remove.masters"]')`, 10000);
  await s.settle(300);
  if (!/ You left out 1 course; your request emails will say so\./.test(await toast())) throw new Error('the message after Add says what was left out: ' + (await toast()));
  same('unticked in another university’s preview', await noted(), [nd, other]);

  // Taken off the list: noted, and the Undo takes the note back.
  const listed = await s.evalJs(`${STUDENT}.courses.find((c) => c.institution === 'Purdue University').courseId`);
  await remove(listed);
  same('taken off the list', await noted(), [nd, other, listed]);
  if (!(await toast()).includes(`${listed} removed. Your request emails will say so.`)) throw new Error('the message after ✕: ' + (await toast()));
  await undo(`${listed} removed.`);
  same('its Undo', await noted(), [nd, other]);
  await remove(listed);
  const said = await line();
  if (!new RegExp(`^Left out by you: ${nd} \\([^)]+\\), ${other} \\([^)]+\\), ${listed} \\([^)]+\\)\\. Your request emails say so\\. To put one back, import its transcript again\\.$`).test(said ?? '')) throw new Error('the line under the course list: ' + said);
  await s.evalJs(`document.querySelector('[data-key="coursework.leftout"]').scrollIntoView({ block: 'center' })`);
  await s.shot('left-out-line');

  // The DGS's request, below its line: each transcript's own sentence, and every course's source.
  await recordCopies(s);
  await s.evalJs(`document.querySelector('[data-key="review.copy"]').click()`);
  await s.waitFor(`document.querySelector('dialog.copy-check[open]')`);
  const { text, html } = await copiedMessage(s);
  await s.evalJs(`document.querySelector('dialog.copy-check').close()`);
  const below = text.slice(text.indexOf('(DO NOT MODIFY ANYTHING BELOW THIS LINE)'));
  const sentences = below.split('\n').filter((l) => l.startsWith('Read from my '));
  if (sentences.length !== 2 || !sentences[0].startsWith(`Read from my Notre Dame transcript but left out by me: ${nd} `) || !(sentences[1].startsWith('Read from my master’s transcript (Purdue University) but left out by me: ') && sentences[1].includes(`${other} `) && sentences[1].includes(`; ${listed} `)))
    throw new Error('the request names what was left out, a sentence per transcript: ' + JSON.stringify(sentences));
  if (!/\n {3}Source: imported\n/.test(below) || (html !== '' && !html.includes('<th>Source</th></tr>'))) throw new Error('every course of the request has its source: ' + below.slice(0, 900));

  // Import again without the untick, and its Undo; then the other transcript's Remove, and its Undo.
  await addNd(false);
  same('the Notre Dame transcript imported again', await noted(), [other, listed]);
  await undo('Added ');
  same('…and undone', await noted(), [other, listed, nd]);
  await s.evalJs(`(() => { window.confirm = () => true; document.querySelector('[data-key="ext.remove.masters"]').click(); })()`);
  await s.waitFor(`!document.querySelector('[data-key="ext.remove.masters"]')`);
  await s.settle(300);
  same('the master’s transcript removed', await noted(), [nd]);
  await undo('Previous Master’s Transcript course');
  await s.waitFor(`!!document.querySelector('[data-key="ext.remove.masters"]')`);
  same('…and undone', await noted(), [nd, other, listed]);

  // Simulation mode: a course taken off a plan is not noted, and the line is the record's.
  await s.evalJs(`document.querySelector('[data-key="tools.simulate"]').click()`);
  await s.waitFor(`document.querySelector('.simulation-banner')`);
  await s.settle(300);
  await s.evalJs(`[...document.querySelectorAll('[data-key^="course."][data-key$=".remove"]')][0].click()`);
  await s.settle(300);
  const plan = JSON.parse(await s.evalJs(`JSON.stringify({ line: ${LINE}, toast: [...document.querySelectorAll('.toast')].map((t) => t.textContent).join(' | '), left: (JSON.parse(localStorage.getItem('cse-degree-audit/v1/simulation') ?? '{}').student?.leftOut ?? []).length })`));
  if (plan.line !== null || !/ removed\./.test(plan.toast) || / removed\. Your request emails/.test(plan.toast)) throw new Error('simulation mode notes nothing: ' + JSON.stringify(plan));
  same('the record, from simulation mode', await noted(), [nd, other, listed]);
  console.log(`  courses the student left out (${nd} and ${other} unticked, ${listed} taken off): named on the page and in the DGS's request; Undo, Import again and Remove take the note with them; none from simulation mode`);
  await s.evalJs(`localStorage.clear()`);
  await s.open(baseUrl, '.transcript-upload');
}

// The Notre Dame preview's entry-term line on a record whose term the student
// set (red-team RT-293, 2026-12-11): read differently, the unticked “Replace
// …” line (DGS 2026-09-22); read the same, no line — there is nothing to
// replace, and ticking it only undid the student's confirmation.
async function checkEntryTermOffer(s, baseUrl, pdfs) {
  const load = async (season, year) => {
    const file = runFile('cse-degree-audit-e2e-entry-term.json');
    writeFileSync(file, JSON.stringify({ savedAt: new Date().toISOString(), student: { schemaVersion: 1, program: 'phd', entryTerm: { season, year }, priorMs: 'none', background: { bachelors: 'nd-cse', graduate: 'none' }, courses: [] } }));
    await s.evalJs(`window.confirm = () => true`);
    await s.setFileInput('[data-key="save.fileinput"]', file);
    await s.waitFor(`(() => { const t = JSON.parse(localStorage.getItem('cse-degree-audit/v1/student') ?? '{}').entryTerm; return !!t && t.season === '${season}' && t.year === ${year}; })()`);
    await s.settle();
  };
  const preview = async () => {
    await s.setFileInput('.transcript-upload input[type=file]', pdfs.nd);
    await s.waitFor(`document.querySelector('.transcript-preview [data-key="preview.add"]')`, 30000);
    const read = JSON.parse(await s.evalJs(`JSON.stringify({ line: document.querySelector('.transcript-preview .entry-term-line')?.textContent.trim() ?? '', ticked: document.querySelector('[data-key="preview.entryTerm"]')?.checked ?? null })`));
    await s.evalJs(`document.querySelector('[data-key="preview.cancel"]').click()`);
    await s.waitFor(`!document.querySelector('.transcript-preview')`);
    return read;
  };
  await s.evalJs(`localStorage.clear()`);
  await s.open(baseUrl, '.transcript-upload');
  await load('fall', 2025);
  const other = await preview();
  if (!other.line.startsWith('Replace the entry term you entered (Fall 2025) with this transcript’s reading, Fall 2026') || other.ticked !== false) throw new Error('a reading other than the student’s term: the unticked “Replace …” line (DGS 2026-09-22): ' + JSON.stringify(other));
  await load('fall', 2026);
  const same = await preview();
  if (same.line !== '' || same.ticked !== null) throw new Error('a reading equal to the student’s term offers nothing to replace (red-team RT-293): ' + JSON.stringify(same));
  console.log('  entry term set by the student: “Replace …” only when the transcript reads another term');
}

// Rows with 0 credits at Add (red-team RT-123, RT-124, 2026-12-11; invented
// records). The dialog names each row as the app names a course — one with no
// number by its title — and its advice fits the rows: a 0 the transcript
// printed is locked text, added or unticked; a 0 in an editable box (typed,
// or read by OCR) can be retyped.
async function checkZeroCreditRows(s, baseUrl, pdfs) {
  const dialog = async () => {
    await s.waitFor(`document.querySelector('dialog.confirm-check[open]')`);
    return JSON.parse(await s.evalJs(`JSON.stringify({ title: document.querySelector('dialog.confirm-check h2').textContent, body: [...document.querySelectorAll('dialog.confirm-check p')].map((p) => p.textContent), yes: document.querySelector('[data-key="confirm.yes"]').textContent, no: document.querySelector('[data-key="confirm.no"]').textContent })`));
  };
  const goBack = async () => {
    await s.evalJs(`document.querySelector('[data-key="confirm.no"]').click()`);
    await s.waitFor(`!document.querySelector('dialog.confirm-check') && !!document.querySelector('.external-card .transcript-preview')`);
  };
  await s.evalJs(`localStorage.clear()`);
  await s.open(baseUrl, '.transcript-upload');
  // A printed 0.0 on a text-layer record: locked, so "untick", not "type".
  await s.setFileInput('.external-file-masters', pdfs.zeroPrinted);
  await s.waitFor(`document.querySelector('.external-card .transcript-preview')`, 30000);
  const cell = await s.evalJs(`document.querySelector('[data-key="ext.row.1.credits"]')?.tagName + ' ' + document.querySelector('[data-key="ext.row.1.credits"]')?.textContent`);
  if (cell !== 'SPAN 0 cr') throw new Error('the printed 0.0 must read as locked "0 cr": ' + cell);
  await s.evalJs(`document.querySelector('[data-key="ext.preview.add.top"]').click()`);
  const printed = await dialog();
  console.log('  0 credits printed:', JSON.stringify(printed));
  if (printed.title !== 'One course has 0 credits' || !printed.body[0].startsWith('CS 50400 is about to be added with 0 credits') || printed.body[1] !== 'Your transcript prints 0 credit hours for it. Add it anyway, or go back and untick it.' || printed.yes !== 'Add it anyway' || printed.no !== 'Go back') throw new Error('a printed 0 is added or unticked, not retyped (red-team RT-124): ' + JSON.stringify(printed));
  await goBack();
  // A row added by hand with a typed 0 (RT-123) reaches the same dialog,
  // whose box can be retyped: the advice to type the credits.
  await s.evalJs(`document.querySelector('[data-key="ext.preview.addRow"]').click()`);
  await s.settle();
  await s.evalJs(`(() => {
    const set = (key, value) => { const x = document.querySelector('[data-key="' + key + '"]'); x.value = value; x.dispatchEvent(new Event('input', { bubbles: true })); x.dispatchEvent(new Event('change', { bubbles: true })); };
    set('ext.row.3.id', 'CS 59900');
    set('ext.row.3.title', 'Sample Reading Course');
    set('ext.row.3.grade', 'A');
    set('ext.row.3.year', '2024');
    set('ext.row.3.credits', '0');
  })()`);
  await s.settle();
  const typedInvalid = await s.evalJs(`document.querySelector('[data-key="ext.row.3.credits"]').getAttribute('aria-invalid')`);
  if (typedInvalid !== null) throw new Error('a typed 0 must be kept (red-team RT-123): aria-invalid ' + typedInvalid);
  await s.evalJs(`document.querySelector('[data-key="ext.preview.add.top"]').click()`);
  const mixed = await dialog();
  console.log('  0 credits printed and typed:', JSON.stringify(mixed));
  if (mixed.title !== '2 courses have 0 credits' || !mixed.body[0].startsWith('CS 50400, CS 59900 are about to be added') || !mixed.body[1].includes('type the credits') || mixed.no !== 'Go back and fix the credits') throw new Error('a typed 0 reaches the dialog, whose advice is to type the credits (red-team RT-123, RT-124): ' + JSON.stringify(mixed));
  await goBack();
  await s.evalJs(`document.querySelector('[data-key="ext.preview.cancel"]').click()`);
  await s.waitFor(`!document.querySelector('.external-card .transcript-preview')`);
  // A record that prints no course numbers: the rows named by their titles.
  await s.setFileInput('.external-file-masters', pdfs.codelessZero);
  await s.waitFor(`document.querySelector('.external-card .transcript-preview')`, 30000);
  await s.evalJs(`document.querySelector('[data-key="ext.preview.add.top"]').click()`);
  const codeless = await dialog();
  console.log('  0 credits, no course numbers:', JSON.stringify(codeless));
  if (codeless.body[0] !== '“Harbour Ethics Seminar”, “Tide Watch Colloquium” are about to be added with 0 credits, which counts toward nothing — not the total credits, not the regular-course credits, not any cap.' || codeless.body[1] !== 'Your transcript prints 0 credit hours for them. Add them anyway, or go back and untick them.' || codeless.yes !== 'Add them anyway') throw new Error('rows with no course number are named by their titles (red-team RT-124): ' + JSON.stringify(codeless));
  await s.evalJs(`(() => { const c = [...document.querySelectorAll('dialog.confirm-check')][0]; if (c) c.id = 'shot-zero-credit'; })()`);
  await s.shotElement('external-zero-credit-codeless', 'dialog.confirm-check .consent-box');
  await goBack();
  await s.evalJs(`document.querySelector('[data-key="ext.preview.cancel"]').click()`);
  await s.waitFor(`!document.querySelector('.external-card .transcript-preview')`);
  console.log('  0-credit rows at Add: a typed 0 kept; named by number or title; locked rows told to untick, editable ones to retype');
}

// The text reader's start held, then failed (red-team RT-121, RT-122,
// 2026-12-11), stood in for by a Worker that never answers until the check
// fails it — tesseract.js starts its engine in one, and a file that does not
// arrive ends there in the worker's error. (a) An answer that rules the row
// out while a scan waits for the OCR choice keeps the row and its offer.
// (b) The same while OCR starts: the failure is said under that row, focused.
// (c) A Reset while OCR starts: nothing of the old record comes back.
async function checkOcrStartHeld(s, baseUrl, pdfs) {
  const rows = () => s.evalJs(`[...document.querySelectorAll('.external-slot .slot-label')].map((e) => e.textContent).filter((t) => t.startsWith('Previous')).map((t) => t.replace(/^Previous (\\S+).*$/, '$1')).join(' ')`);
  const noGraduateDegree = async () => {
    await s.evalJs(`document.querySelector('[data-key="transcripts.background.change"]').click()`);
    await s.waitFor(`document.querySelector('dialog.background-dialog[open]')`);
    await s.evalJs(`document.querySelector('[data-key="background.graduate.none"]').click()`);
    await s.evalJs(`document.querySelector('[data-key="background.save"]').click()`);
    await s.waitFor(`!document.querySelector('dialog.background-dialog')`);
  };
  const holdWorker = `(() => { window.__e2eWorker = window.Worker; window.__heldWorker = null; window.Worker = function () { const w = { postMessage() {}, terminate() {} }; window.__heldWorker = w; return w; }; })()`;
  const failWorker = `(() => { window.__heldWorker.onerror({ message: 'NetworkError: held, then failed (e2e)' }); window.Worker = window.__e2eWorker; })()`;
  await s.evalJs(`localStorage.clear()`);
  await s.open(baseUrl, '.transcript-upload');
  // (a)
  await s.setFileInput('.external-file-masters', pdfs.scan);
  await s.waitFor(`document.querySelector('.ocr-optin')`);
  await noGraduateDegree();
  const waiting = { rows: await rows(), offer: await s.evalJs(`!!document.querySelector('.ocr-optin')`) };
  if (!waiting.rows.includes('Master’s') || !waiting.offer) throw new Error('a scan waiting for the OCR choice keeps its row (red-team RT-122): ' + JSON.stringify(waiting));
  await s.evalJs(`document.querySelector('[data-key="ext.scan.cancel"]').click()`);
  await s.waitFor(`!document.querySelector('.ocr-optin')`);
  if ((await rows()).includes('Master’s')) throw new Error('with the offer cancelled, the answer decides again: no Master’s row — ' + (await rows()));
  // (b)
  await s.evalJs(`localStorage.clear()`);
  await s.open(baseUrl, '.transcript-upload');
  await s.setFileInput('.external-file-masters', pdfs.scan);
  await s.waitFor(`document.querySelector('.ocr-optin')`);
  await s.evalJs(holdWorker);
  await s.evalJs(`document.querySelector('[data-key="ext.scan.ocr"]').click()`);
  await s.waitFor(`!!window.__heldWorker && !!document.querySelector('.ocr-progress')`, 30000);
  await noGraduateDegree();
  if (!(await rows()).includes('Master’s')) throw new Error('the row OCR reads into stays while it reads (red-team RT-122): ' + (await rows()));
  await s.evalJs(failWorker);
  await s.waitFor(`!!document.querySelector('[data-key="ext.error.masters"]')`, 15000);
  const failed = JSON.parse(await s.evalJs(`JSON.stringify({ error: document.querySelector('[data-key="ext.error.masters"]').textContent, focused: document.activeElement?.closest('[data-key="ext.error.masters"]') !== null, offer: !!document.querySelector('.ocr-optin') })`));
  if (!failed.error.includes('could not be downloaded') || !failed.focused || !failed.offer) throw new Error('the failure is said under its own row, focused, with the offer (red-team RT-122): ' + JSON.stringify(failed));
  await s.evalJs(`document.querySelector('[data-key="ext.scan.cancel"]').click()`);
  await s.evalJs(`document.querySelector('[data-key="ext.error.masters"] button').click()`);
  await s.waitFor(`!document.querySelector('[data-key="ext.error.masters"]') && !document.querySelector('.ocr-optin')`);
  if ((await rows()).includes('Master’s')) throw new Error('with the message dismissed the answer decides again: ' + (await rows()));
  // (c)
  await s.evalJs(`localStorage.clear()`);
  await s.open(baseUrl, '.transcript-upload');
  await s.setFileInput('.external-file-masters', pdfs.scannerLayer);
  await s.waitFor(`document.querySelector('.external-card .transcript-preview') && document.querySelector('[data-key="ext.scan.ocr"]')`, 30000);
  await s.evalJs(holdWorker);
  await s.evalJs(`document.querySelector('[data-key="ext.scan.ocr"]').click()`);
  await s.waitFor(`!!window.__heldWorker && !!document.querySelector('.ocr-progress')`, 30000);
  await s.evalJs(SEED_OCR_MODEL); // and Reset deletes the model an earlier build kept (red-team RT-294)
  await s.evalJs(`(() => { window.confirm = () => true; document.querySelector('[data-key="tools.reset"]').click(); })()`);
  await s.waitFor(`document.querySelector('.consent-overlay')`);
  await s.evalJs(`document.querySelector('[data-key="consent.program.phd"]').click()`);
  for (const k of ['consent.ack', 'consent.bachelors.elsewhere', 'consent.graduate.elsewhere', 'consent.elsewheredegree.both', 'consent.finished.yes']) await s.evalJs(`document.querySelector('[data-key="${k}"]').click()`);
  await s.evalJs(CONTINUE_AFTER_RESET);
  await s.waitFor(`!document.querySelector('.consent-overlay')`);
  await s.settle();
  if (await s.evalJs(OCR_MODEL_KEPT)) throw new Error('Reset must delete the text reader’s model an earlier build kept (red-team RT-294)');
  await s.evalJs(failWorker);
  await s.waitFor(`!document.querySelector('.ocr-progress')`, 15000);
  await s.settle();
  const afterReset = JSON.parse(await s.evalJs(`JSON.stringify({ preview: !!document.querySelector('.transcript-preview'), offer: !!document.querySelector('.ocr-optin') })`));
  if (afterReset.preview || afterReset.offer) throw new Error('an OCR start that fails after a Reset brings nothing of the old record back (red-team RT-121): ' + JSON.stringify(afterReset));
  console.log('  OCR start held, then failed: a waiting scan and a reading keep their row, the failure is said there, focused; after a Reset nothing comes back');
}

// A transcript PDF still being read is an import under way (red-team RT-114,
// RT-129, 2026-12-11): every Import and Simulate waits for it and says why, a
// file delivered meanwhile is not read, and a Reset during the read leaves
// the reset record empty when the read ends. The two PDFs are slow to read on
// purpose (scripts/e2e/slow-pdf.mjs: hundreds of pages of an invented legend).
async function checkReadInFlight(s, baseUrl, pdfs) {
  const READING = 'Not available while a transcript is being read';
  const held = `document.querySelector('[data-key="tools.simulate"]')?.getAttribute('aria-disabled') === 'true'`;
  await s.evalJs(`localStorage.clear()`);
  await s.open(baseUrl, '.transcript-upload');
  // 1) Another university's transcript in the Ph.D. row.
  const started = Date.now();
  await s.setFileInput('.external-file-phd', pdfs.slowExternal);
  await s.waitFor(`${held} || !!document.querySelector('.transcript-preview')`);
  const during = JSON.parse(await s.evalJs(`JSON.stringify({
    preview: !!document.querySelector('.transcript-preview'),
    buttons: [...document.querySelectorAll('[data-key^="ext.import."], [data-key="import.nd"], [data-key="tools.simulate"], [data-key="coursework.simulate"]')].map((b) => [b.dataset.key, b.getAttribute('aria-disabled'), b.title.slice(0, 48)]),
    hint: [...document.querySelectorAll('.external-card p.hint.warn')].map((p) => p.textContent).join(' | '),
  })`));
  console.log('  while another university’s transcript is read:', JSON.stringify(during));
  if (during.preview) throw new Error('nothing was held while the transcript was read (or it was read too fast to check — make scripts/e2e/slow-pdf.mjs slower): ' + JSON.stringify(during.buttons));
  if (during.buttons.length < 4 || during.buttons.some(([, disabled, title]) => disabled !== 'true' || !title.startsWith(READING))) throw new Error('every Import and Simulate must wait for the read, saying why: ' + JSON.stringify(during.buttons));
  if (!during.hint.includes('wait for the transcript being read')) throw new Error('the card must say a transcript is being read: ' + during.hint);
  // Simulate does nothing; a Notre Dame file delivered anyway is not read.
  await s.evalJs(`document.querySelector('[data-key="tools.simulate"]').click()`);
  await s.setFileInput('.transcript-upload input[type=file]', pdfs.nd);
  await s.waitFor(`[...document.querySelectorAll('.toast')].some((t) => t.textContent.startsWith('${READING}'))`);
  await s.waitFor(`document.querySelector('.external-card .transcript-preview [data-key="ext.preview.add.top"]')`, 120000);
  const after = JSON.parse(await s.evalJs(`JSON.stringify({
    previews: [...document.querySelectorAll('.transcript-preview')].map((p) => p.textContent.slice(0, 40)),
    simulation: localStorage.getItem('cse-degree-audit/v1/simulation'),
    title: document.querySelector('[data-key="tools.simulate"]')?.title.slice(0, 48),
  })`));
  console.log(`  read in ${((Date.now() - started) / 1000).toFixed(1)} s, then:`, JSON.stringify(after));
  if (after.previews.length !== 1 || !after.previews[0].startsWith('Previous Ph.D. Transcript') || after.simulation !== null) throw new Error('the read’s own preview alone, on the record, not in a simulation: ' + JSON.stringify(after));
  if (!after.title?.startsWith('Not available while a transcript preview is open')) throw new Error('with the preview open the buttons say so: ' + after.title);
  await s.evalJs(`document.querySelector('[data-key="ext.preview.cancel"]').click()`);
  await s.waitFor(`!document.querySelector('.transcript-preview') && document.querySelector('[data-key="tools.simulate"]')?.getAttribute('aria-disabled') !== 'true'`);
  // 2) Reset while a Notre Dame transcript is read: the reset record stays empty.
  await s.setFileInput('.transcript-upload input[type=file]', pdfs.slowNd);
  await s.waitFor(`${held} || !!document.querySelector('.transcript-preview')`);
  const inFlight = await s.evalJs(`(() => { const reading = ${held} && !document.querySelector('.transcript-preview'); window.confirm = () => true; document.querySelector('[data-key="tools.reset"]').click(); return reading; })()`);
  if (!inFlight) throw new Error('the slow Notre Dame PDF was read before Reset — make scripts/e2e/slow-pdf.mjs slower');
  await s.waitFor(`document.querySelector('.consent-overlay')`);
  await s.evalJs(`document.querySelector('[data-key="consent.program.phd"]').click()`);
  for (const k of ['consent.ack', 'consent.bachelors.elsewhere', 'consent.graduate.elsewhere', 'consent.elsewheredegree.both', 'consent.finished.yes']) await s.evalJs(`document.querySelector('[data-key="${k}"]').click()`);
  await s.evalJs(CONTINUE_AFTER_RESET);
  await s.waitFor(`!document.querySelector('.consent-overlay')`);
  await s.waitFor(`document.querySelector('[data-key="tools.simulate"]')?.getAttribute('aria-disabled') !== 'true'`, 120000); // the read has ended
  await s.settle();
  const reset = JSON.parse(await s.evalJs(`JSON.stringify({ preview: !!document.querySelector('.transcript-preview'), error: document.querySelector('[data-key="import.nd.error"]')?.textContent ?? '', courses: JSON.parse(localStorage.getItem('cse-degree-audit/v1/student') ?? '{"courses":[]}').courses.length })`));
  console.log('  after a Reset during a Notre Dame read, once the read ended:', JSON.stringify(reset));
  if (reset.preview || reset.error !== '' || reset.courses !== 0) throw new Error('a read that ends after Reset writes nothing on the reset record: ' + JSON.stringify(reset));
  console.log('  a transcript being read holds every Import and Simulate, saying why; a file delivered meanwhile is not read; a Reset during the read leaves the record empty');
}

// A bachelor's award term set by hand under Your standing decides the levels
// of a combined record that labels no row (red-team RT-289, 2026-12-11): the
// two-year rule guesses only when no term is known. The rows read as typing
// the same term into the preview's own box makes them, and the Add toast
// names no two-year rule. For degrees from two universities, where the rule
// guesses nothing (DGS 2026-12-27); a 4+1 has a check of its own.
async function checkHandSetAwardLevels(s, baseUrl, pdfs) {
  const record = { schemaVersion: 1, program: 'phd', entryTerm: { season: 'fall', year: 2025 }, priorMs: 'completed', background: { bachelors: 'elsewhere', graduate: 'elsewhere', samePlace: false, elsewhereDegree: 'masters', finished: true }, courses: [] };
  await s.evalJs(`localStorage.clear(); localStorage.setItem('cse-degree-audit/v1/student', ${JSON.stringify(JSON.stringify(record))})`);
  await s.open(baseUrl, '.transcript-upload');
  await s.evalJs(`(() => { const y = document.querySelector('[data-key="standing.bachelors.year"]'); y.value = '2021'; y.dispatchEvent(new Event('change')); })()`);
  await s.waitFor(`JSON.stringify(JSON.parse(localStorage.getItem('cse-degree-audit/v1/student')).bachelorsAwarded) === '{"season":"spring","year":2021}'`);
  await s.setFileInput('.external-file-masters', pdfs.combinedUnlabelled);
  await s.waitFor(`document.querySelector('.external-card .transcript-preview [data-key="ext.preview.add.top"]')`);
  const rows = async () => JSON.parse(await s.evalJs(`JSON.stringify([...document.querySelectorAll('.external-card .transcript-preview table tr')].slice(1).map(tr => (tr.querySelector('.cell-course input')?.value ?? tr.querySelector('.cell-course .course-id')?.textContent) + ':' + tr.querySelector('select.row-level').value + ':' + (tr.querySelector('input[type=checkbox]').checked ? 'on' : 'off')))`));
  const opened = await rows();
  const box = JSON.parse(await s.evalJs(`JSON.stringify({ year: document.querySelector('[data-key="ext.preview.bachelors.year"]')?.value, season: document.querySelector('[data-key="ext.preview.bachelors.season"]')?.value })`));
  const note = await s.evalJs(`document.querySelector('.external-card .transcript-preview')?.textContent ?? ''`);
  console.log(`  a combined record with no level labels, after the award term was set by hand:`, JSON.stringify({ opened, box }));
  const expected = ['CS 30100:undergraduate:on', 'CS 30400:undergraduate:on', 'CS 61000:graduate:on', 'CS 61100:graduate:on', 'CS 62000:graduate:on', 'CS 63000:graduate:on', 'CS 64000:graduate:on', 'CS 65000:graduate:on', 'CS 66000:graduate:on'];
  if (box.year !== '2021' || box.season !== 'spring') throw new Error('the preview’s box must show the term set by hand: ' + JSON.stringify(box));
  if (JSON.stringify(opened) !== JSON.stringify(expected)) throw new Error('the term set by hand must decide the rows the two-year rule would guess: ' + JSON.stringify(opened));
  if (!note.includes('Every row by the bachelor’s award term you set (Spring 2021)') || note.includes('two-year rule')) throw new Error('the note must name the student’s term, not the two-year rule: ' + note.slice(0, 400));
  // The same rows as typing the term into the preview's box (another term, then back).
  for (const year of ['2022', '2021']) {
    await s.evalJs(`(() => { const y = document.querySelector('[data-key="ext.preview.bachelors.year"]'); y.value = '${year}'; y.dispatchEvent(new Event('change')); })()`);
    await s.waitFor(`document.querySelector('[data-key="ext.preview.bachelors.year"]')?.value === '${year}'`);
  }
  const typed = await rows();
  if (JSON.stringify(typed) !== JSON.stringify(opened)) throw new Error('typing the same term into the box must give the same rows: ' + JSON.stringify(typed));
  await s.shotElement('combined-unlabelled-hand-set-award', '.external-card .transcript-preview');
  await s.evalJs(`document.querySelector('[data-key="ext.preview.add.top"]').click()`);
  await s.waitFor(`!document.querySelector('.external-card .transcript-preview')`);
  const toast = await s.evalJs(`[...document.querySelectorAll('.toast')].map((t) => t.textContent).join(' | ')`);
  const saved = JSON.parse(await s.evalJs(`JSON.stringify(JSON.parse(localStorage.getItem('cse-degree-audit/v1/student')).courses.filter((c) => c.institution === 'Sample Harbor University').map((c) => c.courseId + ':' + c.degreeLevel))`));
  console.log('  added:', toast.slice(0, 160), '|', JSON.stringify(saved));
  if (!toast.includes('Added 9 courses from Sample Harbor University (2 undergraduate, 7 graduate)') || toast.includes('two-year rule')) throw new Error('the Add toast must count the levels the term decided, with no two-year rule: ' + toast);
  if (JSON.stringify(saved) !== JSON.stringify(['CS 30100:bachelors', 'CS 30400:bachelors', ...expected.slice(2).map((r) => r.split(':')[0] + ':masters')])) throw new Error('the master’s courses must be added as master’s coursework: ' + JSON.stringify(saved));
}

// "Taken as" follows the student's answers before the transcript's dates and words (DGS 2026-12-27): an
// undergraduate transcript that dates a scholarship beside the degree's name came in with its later years as
// graduate courses, although the answers rule out one university for both degrees.
async function checkAnswersDecideTakenAs(s, baseUrl, pdfs) {
  const answers = { bachelors: 'elsewhere', graduate: 'elsewhere', samePlace: false, finished: true, elsewhereDegree: 'masters' };
  const record = (extra) => ({ schemaVersion: 1, program: 'phd', entryTerm: { season: 'fall', year: 2025 }, priorMs: 'completed', background: answers, courses: [], ...extra });
  const importInto = async (slot, student) => {
    await s.evalJs(`localStorage.clear(); localStorage.setItem('cse-degree-audit/v1/student', ${JSON.stringify(JSON.stringify(student))})`);
    await s.open(baseUrl, '.transcript-upload');
    await s.setFileInput(`.external-file-${slot}`, pdfs.undergradScholarship);
    await s.waitFor(`document.querySelector('.external-card .transcript-preview [data-key="ext.preview.add.top"]')`);
    return JSON.parse(await s.evalJs(`JSON.stringify((() => {
      const p = document.querySelector('.external-card .transcript-preview');
      const rows = [...p.querySelectorAll('table tr')].filter((tr) => tr.querySelector('select.row-level'));
      const said = (key) => p.querySelector('[data-key="ext.preview.' + key + '"]')?.textContent ?? null;
      return {
        graduate: rows.filter((tr) => tr.querySelector('select.row-level').value === 'graduate').length,
        shown: rows.filter((tr) => !tr.hidden).map((tr) => tr.querySelector('.cell-course .course-id')?.textContent),
        byAnswer: said('byAnswer'), wrongRow: said('maybeUndergraduate'), mixed: p.querySelector('.mixed-note') !== null,
      };
    })())`));
  };
  const add = async () => {
    await s.evalJs(`document.querySelector('[data-key="ext.preview.add.top"]').click()`);
    await s.waitFor(`!document.querySelector('.external-card .transcript-preview')`);
    return JSON.parse(await s.evalJs(`JSON.stringify((() => { const r = JSON.parse(localStorage.getItem('cse-degree-audit/v1/student')); return { courses: r.courses.map((c) => c.courseId + ':' + c.degreeLevel), awarded: r.bachelorsAwarded ?? null, toast: [...document.querySelectorAll('.toast')].map((t) => t.textContent).join(' | ') }; })())`));
  };
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

  const said = 'Every course is filled in as “UG student”, because you answered that you did no graduate study at this university. Change a row if that is wrong.';
  const core = ['CS 2040', 'CS 3010', 'CS 4010'];
  const undergraduate = await importInto('bachelors', record({}));
  await s.shotElement('undergraduate-row-by-answers', '.external-card .transcript-preview');
  const added = await add();
  console.log('  the Undergraduate row, with a graduate degree elsewhere:', JSON.stringify({ undergraduate, added: added.courses, awarded: added.awarded }));
  if (undergraduate.graduate !== 0 || undergraduate.mixed || undergraduate.wrongRow !== null || undergraduate.byAnswer !== said || !same(undergraduate.shown, core)) throw new Error('every course must be “UG student”, and the note must say why: ' + JSON.stringify(undergraduate));
  if (!same(added.courses, core.map((c) => c + ':bachelors')) || added.awarded !== null) throw new Error('nothing may be saved as graduate coursework, nor the scholarship’s date as the award: ' + JSON.stringify(added));

  // The date an import saved before this fix goes when the transcript is imported again.
  const wrong = { bachelorsAwarded: { season: 'spring', year: 2021 }, bachelorsAwardedInferred: { how: 'the bachelor’s degree conferred 2021-05-15 on your transcript from Sample Lakeside University' } };
  await importInto('bachelors', record(wrong));
  const again = await add();
  if (again.awarded !== null || !again.toast.includes('“Bachelor’s degree awarded” no longer uses the date read from this transcript')) throw new Error('the date saved by an earlier import must go, and the message must say so: ' + JSON.stringify(again));

  const masters = await importInto('masters', record({}));
  if (masters.wrongRow !== 'If this is your undergraduate transcript, press Cancel and import it in its own row.') throw new Error('the Master’s row must say what to do with an undergraduate transcript: ' + JSON.stringify(masters));

  // The undergraduate transcript of a 4+1 that has one for each degree.
  const own = await importInto('bachelors', record({ background: { bachelors: 'elsewhere', graduate: 'elsewhere', samePlace: true, combinedProgram: true, oneTranscript: false, finished: true } }));
  const ownSaid = 'Every course is filled in as “UG student”, because you answered that each degree has its own transcript. Change a row if that is wrong.';
  if (own.graduate !== 0 || own.mixed || own.byAnswer !== ownSaid) throw new Error('the undergraduate transcript of a 4+1 holds the bachelor’s courses alone: ' + JSON.stringify(own));
  console.log('  the same transcript in the Master’s row, and as the undergraduate one of a 4+1:', JSON.stringify({ masters: masters.wrongRow, own: own.byAnswer }));
  await s.evalJs(`document.querySelector('[data-key="ext.preview.cancel.top"]').click()`);
}

// The one transcript of a 4+1 (DGS 2026-12-27): the first four years are “UG student”, a graduate course taken
// as a senior included; the fifth goes by the university's course numbers in the rules sheet, and what they do
// not settle waits for the student. The Universities tab is served by the check: no real one lists the invented
// university. (Chrome only, as every check of this file.)
async function checkFourPlusOne(s, baseUrl, pdfs) {
  const record = { schemaVersion: 1, program: 'phd', entryTerm: { season: 'fall', year: 2025 }, priorMs: 'completed', background: { bachelors: 'elsewhere', graduate: 'elsewhere', samePlace: true, combinedProgram: true, oneTranscript: true, finished: true }, courses: [] };
  const importIt = async () => {
    await s.evalJs(`localStorage.clear(); localStorage.setItem('cse-degree-audit/v1/student', ${JSON.stringify(JSON.stringify(record))})`);
    await s.open(baseUrl, '.transcript-upload');
    await s.setFileInput('.external-file-masters', pdfs.fourPlusOne);
    await s.waitFor(`document.querySelector('.external-card .transcript-preview [data-key="ext.preview.add.top"]')`);
  };
  const read = async () => JSON.parse(await s.evalJs(`JSON.stringify((() => {
    const p = document.querySelector('.external-card .transcript-preview');
    const rows = [...p.querySelectorAll('table tr')].filter((tr) => tr.querySelector('select.row-level'));
    const of = (value) => rows.filter((tr) => tr.querySelector('select.row-level').value === value).map((tr) => tr.querySelector('.cell-course .course-id')?.textContent + (tr.querySelector('input[type=checkbox]').checked ? '' : ' (off)'));
    return { graduate: of('graduate'), choose: of(''), undergraduate: of('undergraduate').length, note: p.querySelector('.mixed-note')?.textContent ?? '', add: p.querySelector('[data-key="ext.preview.add.top"]').textContent };
  })())`));
  const choose = async (id, value) => {
    await s.evalJs(`(() => { const tr = [...document.querySelectorAll('.external-card .transcript-preview table tr')].find((r) => r.querySelector('.cell-course .course-id')?.textContent === '${id}'); const sel = tr.querySelector('select.row-level'); sel.value = '${value}'; sel.dispatchEvent(new Event('change')); })()`);
    await s.settle();
  };
  const award = async (year) => {
    await s.evalJs(`(() => { const y = document.querySelector('[data-key="ext.preview.bachelors.year"]'); y.value = '${year}'; y.dispatchEvent(new Event('change')); })()`);
    await s.waitFor(`document.querySelector('[data-key="ext.preview.bachelors.year"]')?.value === '${year}'`);
  };
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

  // Without the university's course numbers the whole fifth year waits, and Add says so.
  await importIt();
  await award('2023');
  const unknown = await read();
  await s.evalJs(`document.querySelector('[data-key="ext.preview.add.top"]').click()`);
  await s.waitFor(`document.querySelector('.external-card .transcript-preview [role="alert"], .external-card .transcript-preview .preview-error')`);
  const refused = JSON.parse(await s.evalJs(`JSON.stringify({ said: (document.querySelector('.external-card .transcript-preview [role="alert"], .external-card .transcript-preview .preview-error')?.textContent ?? ''), focus: document.activeElement?.getAttribute('data-key') })`));
  console.log('  a 4+1’s transcript from a university without course numbers in the rules:', JSON.stringify({ ...unknown, refused }));
  if (!same([unknown.graduate, unknown.choose, unknown.undergraduate], [[], ['CS 6200', 'CS 5300', 'CS 6400', 'CS 4500'], 9])) throw new Error('the first four years are undergraduate and the fifth is the student’s to choose: ' + JSON.stringify(unknown));
  if (!unknown.add.endsWith('— 4 ticked rows still need a choice under “Taken as”') || !unknown.note.includes('4 rows left for you to choose, because the transcript does not say and the course rules do not have this university’s course numbers yet')) throw new Error('the page must say what the rows wait for: ' + JSON.stringify(unknown));
  if (!refused.said.includes('CS 6200, CS 5300, CS 6400 and CS 4500 need a choice under “Taken as”') || !/^ext\.row\.\d+\.level$/.test(refused.focus ?? '')) throw new Error('Add must name the rows and take the student to the first: ' + JSON.stringify(refused));

  // The rest needs other course numbers served on the sheet's tab, which only Chrome's session can do.
  if (typeof s.serveSheetTabs !== 'function') {
    await s.evalJs(`[...document.querySelectorAll('.external-card .transcript-preview button')].find((b) => b.textContent === 'Cancel')?.click()`);
    await s.waitFor(`!document.querySelector('.external-card .transcript-preview')`);
    return;
  }
  const universities = 'university,credit_system,course_numbers\nSAMPLE LAKESIDE UNIVERSITY,semester,undergraduate 1000-4999; shared 5000-5999; graduate 6000-9999\n';
  const release = await s.serveSheetTabs({ 714661529: universities });
  try {
    await importIt();
    const known = await read();
    console.log('  …and from one whose course numbers are there:', JSON.stringify(known));
    if (!same([known.graduate, known.choose, known.undergraduate], [['CS 6200', 'CS 6400'], ['CS 5300'], 10])) throw new Error('graduate numbers are graduate work, the shared one waits: ' + JSON.stringify(known));
    if (!known.note.includes('9 rows as “UG student”, because they are from your first four years at this university; 3 rows by the university’s course numbers (undergraduate 1000–4999, shared 5000–5999, graduate 6000–9999); 1 row left for you to choose, because neither the transcript nor the course number says.')) throw new Error('the note must give each reason: ' + known.note);
    await s.shotElement('four-plus-one-preview', '.external-card .transcript-preview');
    await s.setViewport({ width: 390, height: 1500, deviceScaleFactor: 2, mobile: true });
    await s.settle();
    const wide = await s.evalJs(`document.documentElement.scrollWidth > document.documentElement.clientWidth`);
    await s.shotElement('four-plus-one-preview-phone', '.external-card .transcript-preview');
    await s.setViewport({ width: 1500, height: 1900, deviceScaleFactor: 1, mobile: false });
    if (wide) throw new Error('the preview must fit a phone');

    // The award the student sets ends the undergraduate years; set to the fourth year's end, nothing moves.
    await award('2022');
    const early = await read();
    if (!early.graduate.includes('CS 6100')) throw new Error('a bachelor’s finished in three years makes the fourth year’s graduate course one: ' + JSON.stringify(early));
    await award('2023');
    await choose('CS 5300', 'graduate');
    const chosen = await read();
    if (!same([chosen.graduate, chosen.choose], [['CS 6200', 'CS 5300', 'CS 6400'], []]) || chosen.add.includes('still need')) throw new Error('the choice must settle the row: ' + JSON.stringify(chosen));
    await s.evalJs(`document.querySelector('[data-key="ext.preview.add.top"]').click()`);
    await s.waitFor(`!document.querySelector('.external-card .transcript-preview')`);
    const saved = JSON.parse(await s.evalJs(`JSON.stringify(JSON.parse(localStorage.getItem('cse-degree-audit/v1/student')).courses.map((c) => [c.courseId, c.degreeLevel, c.changedOnImport ?? null]))`));
    console.log('  added:', JSON.stringify(saved));
    if (!same(saved.filter(([, level]) => level === 'masters'), [['CS 6200', 'masters', null], ['CS 5300', 'masters', ['level']], ['CS 6400', 'masters', null]])) throw new Error('the fifth year’s graduate courses are the master’s, and only the chosen one is the student’s own word: ' + JSON.stringify(saved));

    // The award in the fifth year's last semester: both degrees together (DGS 2026-12-27). Every graduate course is
    // dated by then, so each waits for the DGS, where all of them used to be refused. On the MSCSE, for the ADGS.
    const together = async (program) => {
      await s.waitFor(`document.querySelector('[data-key="standing.bachelors.year"]')?.value === '2024' && document.querySelector('table.courses td.counts')`);
      await s.settle();
      const got = JSON.parse(await s.evalJs(`JSON.stringify({
        lines: Object.fromEntries([...document.querySelectorAll('table.courses tr')].map((tr) => [/CS (6200|5300|6400)/.exec(tr.querySelector('.cell-course')?.textContent ?? '')?.[0], tr.querySelector('td.counts')?.textContent ?? '']).filter(([id]) => id)),
        standing: document.querySelector('.bachelors-note').textContent,
        group: [...document.querySelectorAll('#coursework p.hint')].map((e) => e.textContent).find((t) => t.startsWith('Transfer credit (CSE §5.2)')) ?? '',
      })`));
      console.log(`  both degrees awarded together, Spring 2024 (${program}):`, JSON.stringify(got));
      const who = program === 'mscse' ? 'ADGS' : 'DGS';
      const waits = `taken in your combined program before your bachelor’s degree was awarded (Spring 2024), so the ${who} decides whether you took it as a graduate student (CSE §5.2)`;
      if (Object.keys(got.lines).length !== 3 || !Object.values(got.lines).every((t) => t.includes(`waiting for the ${who}`) && t.includes(waits))) throw new Error('each graduate course waits for the decision: ' + JSON.stringify(got.lines));
      if (!got.standing.includes(`so the ${who} decides which of them you took as a graduate student (CSE §5.2)`)) throw new Error('the award’s hint must say who decides: ' + got.standing);
      if (!got.group.includes('can count if you took it as a graduate student') || !got.group.includes(`the ${who} decides the first, because you took these courses before your bachelor’s degree was awarded`)) throw new Error('the rule above the courses must say the same: ' + got.group);
    };
    await s.evalJs(`(() => { const y = document.querySelector('[data-key="standing.bachelors.year"]'); y.value = '2024'; y.dispatchEvent(new Event('change', { bubbles: true })); })()`);
    await together('phd');
    await s.shotElement('four-plus-one-together', '#coursework');
    await s.shotElement('four-plus-one-together-standing', '#standing');
    await s.evalJs(`(() => { const k = 'cse-degree-audit/v1/student'; localStorage.setItem(k, JSON.stringify({ ...JSON.parse(localStorage.getItem(k)), program: 'mscse' })); })()`);
    await s.open(baseUrl, '.transcript-upload');
    await together('mscse');
  } finally {
    await release();
  }
}

// Two separate programs of one university on one transcript (DGS 2026-12-27): the semester the bachelor's was
// awarded parts the courses, whatever their numbers. The invented transcript dates only a scholarship, so every
// course waits for the student to enter that semester, and Add says so.
async function checkSeparatePrograms(s, baseUrl, pdfs) {
  const record = { schemaVersion: 1, program: 'phd', entryTerm: { season: 'fall', year: 2025 }, priorMs: 'completed', background: { bachelors: 'elsewhere', graduate: 'elsewhere', samePlace: true, combinedProgram: false, oneTranscript: true, finished: true }, courses: [] };
  await s.evalJs(`localStorage.clear(); localStorage.setItem('cse-degree-audit/v1/student', ${JSON.stringify(JSON.stringify(record))})`);
  await s.open(baseUrl, '.transcript-upload');
  await s.setFileInput('.external-file-masters', pdfs.fourPlusOne);
  await s.waitFor(`document.querySelector('.external-card .transcript-preview [data-key="ext.preview.add.top"]')`);
  const read = async () => JSON.parse(await s.evalJs(`JSON.stringify((() => {
    const p = document.querySelector('.external-card .transcript-preview');
    const rows = [...p.querySelectorAll('table tr')].filter((tr) => tr.querySelector('select.row-level'));
    const of = (value) => rows.filter((tr) => tr.querySelector('select.row-level').value === value).map((tr) => tr.querySelector('.cell-course .course-id')?.textContent);
    return { graduate: of('graduate'), undergraduate: of('undergraduate').length, choose: of('').length, marked: p.querySelectorAll('select.row-level[aria-invalid="true"]').length, note: p.querySelector('.mixed-note')?.textContent ?? '', add: p.querySelector('[data-key="ext.preview.add.top"]').textContent };
  })())`));
  const opened = await read();
  await s.shotElement('separate-programs-waiting', '.external-card .transcript-preview');
  await s.evalJs(`document.querySelector('[data-key="ext.preview.add.top"]').click()`);
  await s.waitFor(`document.querySelector('.external-card .transcript-preview [role="alert"], .external-card .transcript-preview .preview-error')`);
  const refused = JSON.parse(await s.evalJs(`JSON.stringify({ said: document.querySelector('.external-card .transcript-preview [role="alert"], .external-card .transcript-preview .preview-error')?.textContent ?? '', focus: document.activeElement?.getAttribute('data-key') })`));
  console.log('  two separate programs on one transcript, its bachelor’s not dated:', JSON.stringify({ ...opened, refused }));
  if (opened.choose !== 13 || opened.graduate.length + opened.undergraduate !== 0 || opened.marked !== 0) throw new Error('every course waits for the award’s semester, none marked as the student’s mistake: ' + JSON.stringify(opened));
  if (!opened.note.includes('Every row left until you enter the semester your bachelor’s degree was awarded.') || !opened.add.includes('need the semester your bachelor’s degree was awarded')) throw new Error('the page must say what the courses wait for: ' + JSON.stringify(opened));
  if (!refused.said.includes('Enter the semester your bachelor’s degree was awarded') || refused.focus !== 'ext.preview.bachelors.year') throw new Error('Add must ask for that semester and take the student to its box: ' + JSON.stringify(refused));
  await s.evalJs(`(() => { const y = document.querySelector('[data-key="ext.preview.bachelors.year"]'); y.value = '2023'; y.dispatchEvent(new Event('change')); })()`);
  await s.waitFor(`document.querySelector('[data-key="ext.preview.bachelors.year"]')?.value === '2023'`);
  await s.settle();
  const entered = await read();
  await s.shotElement('separate-programs-entered', '.external-card .transcript-preview');
  console.log('  …and once the student entered Spring 2023:', JSON.stringify(entered));
  if (JSON.stringify([entered.graduate, entered.undergraduate, entered.choose]) !== JSON.stringify([['CS 6200', 'CS 5300', 'CS 6400', 'CS 4500'], 9, 0]) || !entered.note.includes('Every row by the bachelor’s award term you set (Spring 2023)')) throw new Error('the courses after the award are the master’s, whatever their numbers: ' + JSON.stringify(entered));
  await s.evalJs(`document.querySelector('[data-key="ext.preview.add.top"]').click()`);
  await s.waitFor(`!document.querySelector('.external-card .transcript-preview')`);
  const saved = JSON.parse(await s.evalJs(`JSON.stringify((() => { const r = JSON.parse(localStorage.getItem('cse-degree-audit/v1/student')); return { masters: r.courses.filter((c) => c.degreeLevel === 'masters').map((c) => c.courseId), awarded: r.bachelorsAwarded }; })())`));
  if (JSON.stringify(saved) !== JSON.stringify({ masters: entered.graduate, awarded: { season: 'spring', year: 2023 } })) throw new Error('added as the master’s courses, with the award’s semester: ' + JSON.stringify(saved));
}

// The earlier-degrees answers decide which rows show (DGS 2026-12-08: "ask
// questions about these, and depending on the results, hide/show import
// functions and buttons so that only relevant ones are shown" — the "one
// university" note's two shapes; "Was it a master's or a Ph.D.?": "Yes, ask
// it"; the answers given in the notice and changed from the card's Change).
// A follow-up appears under the answer that asks it; Save waits for every
// question that applies.
async function checkQuestionsDecideRows(s) {
  const rows = () => s.evalJs(`[...document.querySelectorAll('.external-slot .slot-label')].map((e) => e.textContent.replace(/^Previous (\\S+).*$/, '$1')).filter((t) => !t.startsWith('Current')).join(' ')`);
  const change = async (keys) => {
    await s.evalJs(`document.querySelector('[data-key="transcripts.background.change"]').click()`);
    await s.waitFor(`document.querySelector('dialog.background-dialog[open]')`);
    for (const k of keys) await s.evalJs(`document.querySelector('[data-key="${k}"]').click()`);
  };
  const save = async () => {
    if (await s.evalJs(`document.querySelector('[data-key="background.save"]').disabled`)) throw new Error('Save must be live once every question that applies is answered');
    await s.evalJs(`document.querySelector('[data-key="background.save"]').click()`);
    await s.waitFor(`!document.querySelector('dialog.background-dialog')`);
  };
  const asked = (name) => s.evalJs(`(() => { const i = document.querySelector('dialog.background-dialog [data-key="background.${name}.yes"], dialog.background-dialog [data-key="background.${name}.masters"]'); return !!i && !i.closest('fieldset').hidden; })()`);
  const labelAndNote = async () => JSON.parse(await s.evalJs(`JSON.stringify({ label: [...document.querySelectorAll('.external-slot .slot-label')].map((e) => e.textContent).find((t) => t.startsWith('Previous')) ?? '', note: document.querySelector('[data-key="ext.combined.masters"]')?.textContent ?? '', line: document.querySelector('[data-key="transcripts.background"]')?.textContent ?? '' })`));
  // “Which degree was it?” (DGS 2026-12-27) tells a 4+1 or 5+1 from two separate programs at one university;
  // either way one transcript or two is asked, and Save waits for it.
  await change(['background.bachelors.elsewhere', 'background.graduate.elsewhere']);
  const offered = JSON.parse(await s.evalJs(`JSON.stringify([...document.querySelectorAll('dialog.background-dialog [data-key^="background.elsewheredegree."]')].filter((i) => i.closest('label').offsetParent !== null).map((i) => i.dataset.key.split('.').pop()))`));
  if (JSON.stringify(offered) !== JSON.stringify(['masters', 'combined', 'same', 'phd', 'both'])) throw new Error('“Which degree was it?”, its answers in order: ' + JSON.stringify(offered));
  await s.evalJs(`document.querySelector('[data-key="background.elsewheredegree.combined"]').click()`);
  if (!(await asked('onetranscript')) || !(await s.evalJs(`document.querySelector('[data-key="background.save"]').disabled`))) throw new Error('a combined program asks one transcript or two, and Save waits for it');
  await s.evalJs(`(() => { for (const k of ['background.onetranscript.yes', 'background.finished.yes']) document.querySelector('[data-key="' + k + '"]').click(); })()`);
  await save();
  // One transcript: the Master's row alone, named for it (DGS 2026-12-08: "Rename the row").
  if ((await rows()) !== 'Bachelor’s') throw new Error('one transcript for both degrees: the one combined row — ' + (await rows()));
  const { label, note } = await labelAndNote();
  if (label !== 'Previous Bachelor’s and Master’s Transcript (4+1 or 5+1)' || !note.startsWith('Import the one transcript that covers both degrees.')) throw new Error('the combined row’s name and note: ' + JSON.stringify({ label, note }));
  await s.evalJs(`(() => { const c = [...document.querySelectorAll('.card')].find(c => c.querySelector('h2')?.textContent.includes('Transcripts')); if (c) c.id = 'shot-transcripts'; })()`);
  await s.shotElement('earlier-degrees-one-transcript', '#shot-transcripts');
  // Two separate programs on one transcript: the same row, which does not call them a 4+1. One transcript or
  // two is the same question, so its answer stays.
  await change(['background.elsewheredegree.same']);
  await s.shot('earlier-degrees-separate');
  await save();
  const separate = await labelAndNote();
  if (separate.label !== 'Previous Bachelor’s and Master’s Transcript' || !separate.note.startsWith('Import the one transcript that covers both degrees.') || !separate.line.includes('a master’s, finished, at the same university as the bachelor’s (a separate program), one transcript for both')) throw new Error('two separate programs on one transcript, the row and the line: ' + JSON.stringify(separate));
  // A transcript for each degree: the Undergraduate and Master's rows.
  await change(['background.onetranscript.no']);
  await save();
  if ((await rows()) !== 'Undergraduate Master’s') throw new Error('a transcript for each degree: the Undergraduate and Master’s rows — ' + (await rows()));
  // A Ph.D. instead: no question about the bachelor's transcript.
  await change(['background.elsewheredegree.phd']);
  if (await asked('onetranscript')) throw new Error('a Ph.D. shares no transcript with the bachelor’s: one or two is not asked');
  await save();
  const line = await s.evalJs(`document.querySelector('[data-key="transcripts.background"]')?.textContent ?? ''`);
  if (!/Graduate degree before this program: a Ph\.D\., finished, at another university/.test(line) || (await rows()) !== 'Undergraduate Ph.D.') throw new Error('a Ph.D. elsewhere: the answer line and its rows — ' + JSON.stringify({ line, rows: await rows() }));
  await s.evalJs(`(() => { const c = [...document.querySelectorAll('.card')].find(c => c.querySelector('h2')?.textContent.includes('Transcripts')); if (c) c.id = 'shot-transcripts'; })()`);
  await s.shotElement('earlier-degrees-rows', '#shot-transcripts');
  console.log('  the answers decide the rows: a 4+1, or two separate programs at one university → one transcript (the one row, named for it) or two; a Ph.D. → that row alone; Save waits for each question');
}

// The Master's-slot preview of a text-layer transcript at a given window width
// (DGS check 2026-09-06, Safari + Chrome). Rows are `tr.compact`; from a
// 560 px preview up (the recorded decision) every cell of a row sits on its
// first line, the credits / grade / term / level columns start at the same x
// in every row, and nothing reaches past the row or scrolls the preview
// sideways. The cropped screenshot is what to look at when a number is off.
async function checkCompactPreview(s, width) {
  await s.setViewport({ width, height: 1900, settleMs: 200 });
  const m = JSON.parse(
    await s.evalJs(`JSON.stringify((() => {
      const box = document.querySelector('.external-card .transcript-preview');
      const r = (e) => e.getBoundingClientRect();
      const rows = [...box.querySelectorAll('tr.compact')].map((tr) => {
        const cells = [...tr.querySelectorAll('td')].filter((td) => r(td).width > 0);
        return {
          id: tr.querySelector('.course-id')?.textContent ?? tr.querySelector('.cell-course input')?.value ?? '?',
          height: Math.round(r(tr).height),
          secondLine: cells.filter((td) => r(td).top - r(tr).top > 18).length,
          spill: Math.round(Math.max(0, ...cells.map((td) => r(td).right - r(tr).right), r(tr).right - r(box).right)),
          columns: [...tr.querySelectorAll('td.locked-cell, td.level-cell')].map((td) => Math.round(r(td).left)).join(','),
        };
      });
      const cs = getComputedStyle(box);
      // The one visible header, "Taken as", sits over the dropdown column (DGS 2026-09-07).
      const ths = [...box.querySelectorAll('tr:first-child th')].filter((th) => r(th).width > 2);
      const sel = box.querySelector('tr.compact select.row-level');
      const header = { labels: ths.map((th) => th.textContent), right: ths[0] ? Math.round(r(ths[0]).right) : null, left: ths[0] ? Math.round(r(ths[0]).left) : null, selectRight: sel ? Math.round(r(sel).right) : null, selectLeft: sel ? Math.round(r(sel).left) : null, above: !!(ths[0] && sel) && r(ths[0]).bottom <= r(sel).top };
      return { previewWidth: Math.round(box.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight)), sideways: box.scrollWidth - box.clientWidth, rows, header };
    })())`),
  );
  await s.shotElement(`combined-preview-${width}`, '.external-card .transcript-preview');
  const problems = [];
  if (m.rows.length === 0) problems.push('no compact rows');
  if (m.sideways > 0) problems.push(`the preview scrolls sideways by ${m.sideways} px`);
  for (const row of m.rows) {
    if (row.secondLine > 0) problems.push(`${row.id}: ${row.secondLine} cell(s) on a second line`);
    if (row.spill > 0) problems.push(`${row.id}: content reaches ${row.spill} px past its row/card`);
  }
  const columnSets = new Set(m.rows.map((row) => row.columns));
  if (columnSets.size > 1) problems.push(`columns start at different x across rows: ${[...columnSets].join(' | ')}`);
  const h = m.header;
  if (h.labels.join('|') !== 'Taken as') problems.push(`visible headers must be exactly "Taken as": ${JSON.stringify(h.labels)}`);
  if (h.right === null || Math.abs(h.right - h.selectRight) > 2 || Math.abs(h.left - h.selectLeft) > 2 || !h.above) problems.push(`the "Taken as" header must sit over the dropdown column: ${JSON.stringify(h)}`);
  console.log(`  compact preview at ${width} px: content box ${m.previewWidth} px, ${m.rows.length} rows of ${m.rows.map((row) => row.height).join('/')} px, columns at x=${m.rows[0]?.columns}; header ${JSON.stringify(m.header.labels)} at x=${m.header.left}–${m.header.right} over the dropdown at ${m.header.selectLeft}–${m.header.selectRight}`);
  if (problems.length) throw new Error(`compact preview at ${width} px (content box ${m.previewWidth} px): ${problems.join('; ')}`);
}

// The previous-transcript preview's drop-downs as each engine draws them
// (cross-browser review, 2026-10-10). The credit system and the bachelor's
// season are sentences' fields, not table cells: the 74 px cell cap cut
// "Semester hours — counted as printed" to "Semest", and on a 320 px phone
// even the uncapped label was cut (W-CL426 shortened the choices). Each must
// be as wide as its own longest choice — the engine's intrinsic size, arrow
// included — at 1400 and at 320 px. Safari ignores a drop-down's vertical
// padding, so the preview's drop-downs were about 21 px tall until they were
// given the boxes' height (the one-line rows keep their small "Taken as").
// The credit-system note says who chose the system (DGS 2026-10-10, item 3):
// a system the student picks by hand was still "read from how the transcript
// names its terms". The menu is changed and put back, so nothing else moves.
// This fixture is a semester transcript, so it drives one branch in the page;
// tests/credit-system-note.test.ts covers every reading × choice.
async function checkCreditNote(s) {
  const note = () => s.evalJs(`JSON.stringify((() => {
    const p = document.querySelector('.external-card .transcript-preview .quarter-note');
    const sel = p?.querySelector('[data-key="ext.preview.creditsystem"]');
    return p ? { value: sel.value, text: p.textContent.replace(/\\s+/g, ' ').trim() } : null;
  })())`).then(JSON.parse);
  const pick = async (value) => {
    await s.evalJs(`(() => { const sel = document.querySelector('.external-card .transcript-preview [data-key="ext.preview.creditsystem"]'); sel.value = ${JSON.stringify('VALUE')}; sel.dispatchEvent(new Event('change', { bubbles: true })); })()`.replace('VALUE', value));
    await s.settle(100);
    return note();
  };
  const start = await note();
  if (!start) throw new Error('expected the credit-system menu in the external preview');
  const read = /read from how the transcript names its terms/.test(start.text);
  const other = start.value === 'semester' ? 'quarter' : 'semester';
  const changed = await pick(other);
  const back = await pick(start.value);
  const want = read
    ? /chosen by you; the parser read (quarter|trimester) hours\. Its credits will be counted as printed/
    : /chosen by you; the parser found none on the transcript\. Its credits will be converted \(a 4-credit course counts 2\.64 Notre Dame credits/;
  if (/read from how/.test(changed.text) || !want.test(changed.text)) throw new Error('a credit system chosen by hand must say so: ' + JSON.stringify({ start, changed }));
  if (back.text !== start.text) throw new Error('putting the parser\'s reading back must restore its note: ' + JSON.stringify({ start, back }));
  console.log(`  credit-system note: "${changed.text.split(' — ')[1]?.slice(0, 70)}…" when chosen by hand; the parser's note back when undone`);
}

async function checkPreviewSelects(s) {
  const measure = () => s.evalJs(`JSON.stringify((() => {
    const preview = document.querySelector('.external-card .transcript-preview');
    const fits = (e) => {
      if (!e) return null;
      const w = e.getBoundingClientRect().width;
      const saved = ['width', 'min-width', 'max-width'].map((k) => [k, e.style.getPropertyValue(k), e.style.getPropertyPriority(k)]);
      e.style.setProperty('width', 'auto', 'important');
      e.style.setProperty('min-width', '0', 'important');
      e.style.setProperty('max-width', 'none', 'important');
      const natural = e.getBoundingClientRect().width;
      for (const [k, v, p] of saved) e.style.setProperty(k, v, p);
      return { w: Math.round(w * 10) / 10, natural: Math.round(natural * 10) / 10, label: e.selectedOptions[0]?.textContent ?? '' };
    };
    const year = preview.querySelector('[data-key="ext.preview.bachelors.year"]');
    const h = (e) => Math.round(e.getBoundingClientRect().height * 2) / 2;
    const tall = [...preview.querySelectorAll('select')].filter((e) => e.getClientRects().length > 0 && !e.closest('tr.compact')).map((e) => ({ k: e.dataset.key || e.className, h: h(e) }));
    return { credit: fits(preview.querySelector('[data-key="ext.preview.creditsystem"]')), season: fits(preview.querySelector('.bachelors-field select')), year: year ? h(year) : null, tall, pageScroll: document.documentElement.scrollWidth - document.documentElement.clientWidth };
  })())`).then(JSON.parse);
  const judge = (m, width) => {
    for (const [name, f] of [['credit-system', m.credit], ['bachelor\'s season', m.season]]) {
      if (!f) throw new Error(`the ${name} drop-down is missing from the preview at ${width} px`);
      if (f.w < f.natural - 0.5) throw new Error(`the ${name} drop-down cuts its choices at ${width} px: ${f.w} px wide, its longest choice needs ${f.natural} px ("${f.label}")`);
    }
    if (m.year === null) throw new Error('expected the bachelor\'s year box in the preview');
    const short = m.tall.filter((x) => Math.abs(x.h - m.year) > 1);
    if (m.tall.length < 2 || short.length > 0) throw new Error(`the preview's drop-downs must be as tall as its boxes (${m.year} px) at ${width} px: ` + JSON.stringify(m.tall));
    if (m.pageScroll > 0) throw new Error(`the page scrolls sideways at ${width} px with the preview open (${m.pageScroll} px)`);
  };
  const wide = await measure();
  judge(wide, 1400);
  const scrollY = await s.evalJs('window.scrollY');
  await s.setViewport({ width: 320, height: 700, mobile: true, settleMs: 250 });
  const phone = await measure();
  await s.setViewport({ width: 1400, height: 1900, settleMs: 250 });
  await s.evalJs(`window.scrollTo(0, ${scrollY})`); // as it was, for the shots that follow
  judge(phone, 320);
  console.log(`  preview drop-downs: the credit system "${wide.credit.label}" whole at 1400 px (${wide.credit.w}/${wide.credit.natural}) and 320 px (${phone.credit.w}/${phone.credit.natural}); the season whole; ${wide.tall.length} drop-down(s) as tall as the boxes (${wide.year} px, ${phone.year} px on the phone)`);
}

// 1b) A file pdf.js cannot read, on both import rows (cross-browser review,
//     2026-10-10): the plain "could not be read" messages — and, in a browser
//     too old to run the PDF reader at all (older than Safari 16.4, Chrome 94,
//     Firefox 93), W-CL425 instead, so a student is not sent to fetch another
//     PDF for nothing. That browser is stood in for by making the probe's
//     class-static-block compile throw a SyntaxError, as such an engine would.
// The "Reading the transcript… (it never leaves this browser)" toast goes up
// before the read and, until the blue-team review (2026-10-17, U8), stayed
// its four seconds beside the preview, the OCR offer or the refusal that
// ended the read. Now the outcome takes it down (toasts.ts `dismiss`).
async function checkNoReadingToast(s, where) {
  const toasts = JSON.parse(await s.evalJs(`JSON.stringify([...document.querySelectorAll('.toast')].map((t) => t.textContent))`));
  if (toasts.some((t) => t.startsWith('Reading the transcript'))) throw new Error(`the "Reading the transcript…" toast must be gone once ${where} is on screen: ` + JSON.stringify(toasts));
}

async function checkUnreadablePdf(s, pdfs) {
  const file = runFile('cse-audit-e2e-not-a-pdf.pdf');
  writeFileSync(file, 'This is plain text, not a PDF.\n');
  const TOO_OLD = 'This browser is too old to read a PDF here. Update it (Safari 16.4, Chrome 94 or Firefox 93, or newer) and import again, or add your courses manually.';
  const UPDATED = 'This page was updated since you opened it, so its transcript reader could not load. Reload the page — your record stays in this browser — and import the transcript again.';
  const rows = [
    { input: '.transcript-upload input[type=file]', error: '.transcript-upload .import-error', plain: 'That PDF could not be read (a scanned image, or not a PDF?). Add your courses manually.' },
    { input: '.external-file-phd', error: '[data-key="ext.error.phd"]', plain: 'That PDF could not be read (is it a PDF?). Only system-generated PDFs are accepted.' },
  ];
  const tryRow = async (row) => {
    await s.setFileInput(row.input, row.file ?? file);
    await s.waitFor(`document.querySelector('${row.error.replace(/'/g, "\\'")}')`);
    const text = await s.evalJs(`document.querySelector('${row.error.replace(/'/g, "\\'")}').textContent`);
    const buttons = await s.evalJs(`[...document.querySelectorAll('${row.error.replace(/'/g, "\\'")} button')].map((b) => b.textContent.trim()).join('|')`);
    if (buttons !== (text.includes(UPDATED) ? 'Reload the page|Dismiss' : 'Dismiss')) throw new Error(`the message's buttons: ${buttons}`);
    await s.evalJs(`document.querySelector('${row.error.replace(/'/g, "\\'")} button[aria-label="Dismiss this message"]').click()`);
    await s.waitFor(`!document.querySelector('${row.error.replace(/'/g, "\\'")}')`);
    return text;
  };
  for (const row of rows) {
    const plain = await tryRow(row);
    if (!plain.includes(row.plain) || plain.includes('too old')) throw new Error(`an unreadable file must say "${row.plain}": ${plain.slice(0, 160)}`);
  }
  // A PDF that needs a password to open names its cause and the way on, in
  // both rows (red-team RT-118, W-CL892) — not "a scanned image, or not a PDF?".
  const PASSWORD = 'This PDF needs a password to open, so it cannot be read here. Open it with its password, save a copy without one (Print → Save as PDF), and import that copy.';
  for (const row of rows) {
    const locked = await tryRow({ ...row, file: pdfs.password });
    if (!locked.includes(PASSWORD) || locked.includes('not a PDF')) throw new Error('a password-protected PDF must say so: ' + locked.slice(0, 200));
  }
  console.log('  a password-protected PDF: both rows name the password and the way on');
  // A newer version replaced the page while it was open (DGS 2026-12-05,
  // app-updated.ts): the page's own address, loaded uncached, now starts
  // another script. Stood in for by an answer naming another main script —
  // the read fails here on the file, as a reader whose files are gone fails
  // after a deploy, and the row says the page was updated, with the reload.
  await s.evalJs(`(() => {
    window.__e2eFetch = window.fetch;
    window.fetch = function (input, init) {
      const url = new URL(typeof input === 'string' ? input : input.url, location.href);
      if (init && init.cache === 'no-store' && url.origin === location.origin && url.pathname === location.pathname) {
        return Promise.resolve(new Response('<!doctype html><script type="module" crossorigin src="./assets/index-NEWBUILD.js"></script>', { status: 200, headers: { 'Content-Type': 'text/html' } }));
      }
      return window.__e2eFetch.apply(this, arguments);
    };
  })()`);
  try {
    for (const row of rows) {
      const updated = await tryRow(row);
      if (!updated.includes(UPDATED)) throw new Error('after an update the row must say the page was updated (W-CL688): ' + updated.slice(0, 160));
    }
  } finally {
    await s.evalJs(`(() => { window.fetch = window.__e2eFetch; delete window.__e2eFetch; })()`);
  }
  await s.evalJs(`(() => {
    window.__e2eFunction = window.Function;
    window.Function = new Proxy(window.__e2eFunction, { construct(target, args) { if (/static\\s*\\{/.test(String(args[args.length - 1]))) throw new SyntaxError('Unexpected token'); return Reflect.construct(target, args); } });
  })()`);
  try {
    for (const row of rows) {
      const old = await tryRow(row);
      if (!old.includes(TOO_OLD)) throw new Error('a browser too old for the PDF reader must be told so (W-CL425): ' + old.slice(0, 160));
    }
  } finally {
    await s.evalJs(`(() => { window.Function = window.__e2eFunction; delete window.__e2eFunction; })()`);
  }
  console.log('  unreadable file: "could not be read" on both rows; "this page was updated" + Reload when a newer version replaced the page; W-CL425 on both when the browser cannot run the PDF reader');
}

/** The reader-problem link's email body (item 18): its message is built when
 * it is clicked, so the click runs with the navigation prevented and the
 * address read back. */
async function readerProblemBody(s, key) {
  const href = await s.evalJs(`(() => {
    const a = document.querySelector('[data-key="${key}"]');
    if (!a) return '';
    const stop = (e) => e.preventDefault();
    window.addEventListener('click', stop, { capture: true, once: true });
    a.click();
    return a.getAttribute('href') ?? '';
  })()`);
  if (!href.startsWith('mailto:')) throw new Error(`the preview must offer "Did the reader get this transcript wrong?" (${key}): ` + href);
  return new URL(href).searchParams.get('body') ?? '';
}

// Several transcripts at one level (DGS 2026-12-08: "Students may submit
// multiple MS and multiple Undergrad transcripts … I don't want those rare
// cases to bother other vast majority of the students" — "Yes, build it"):
// one transcript sits beside the row's name as before, with "Another …
// transcript?" closed under it; a second university's takes a line of its
// own; an updated copy of one already there replaces it — said before Add,
// with Undo after — and each line has its own Remove. Runs on the record
// checkQuestionsDecideRows leaves: a Ph.D. elsewhere, so a Ph.D. row.
async function checkSeveralTranscripts(s, pdfs) {
  const row = `[...document.querySelectorAll('.external-slot')].find((e) => e.querySelector('.external-file-phd'))`;
  const state = async () => JSON.parse(await s.evalJs(`JSON.stringify((() => {
    const r = ${row};
    const f = r?.querySelector('details[data-key="rare.ext.another.phd"]');
    return {
      lines: [...(r?.querySelectorAll('.slot-line') ?? [])].map((l) => l.textContent.trim()),
      inline: r && !r.querySelector('.slot-line') ? r.querySelector('.slot-label').nextElementSibling?.nextElementSibling?.textContent.trim() ?? '' : '',
      removes: [...(r?.querySelectorAll('button') ?? [])].filter((b) => b.textContent === 'Remove').map((b) => b.dataset.key),
      fold: !!f, open: f?.open ?? null,
      summary: f?.querySelector('summary')?.textContent ?? '',
      note: f?.querySelector('.another-note')?.firstChild?.textContent ?? '',
      importKey: f?.querySelector('.another-note button')?.dataset.key ?? '',
      purdue: JSON.parse(localStorage.getItem('cse-degree-audit/v1/student')).courses.filter((c) => c.institution === 'Purdue University').length,
    };
  })())`));
  const addTop = async () => {
    await s.evalJs(`document.querySelector('[data-key="ext.preview.add.top"]').click()`);
    try {
      await s.waitFor(`!document.querySelector('.external-card .transcript-preview')`, 8000);
    } catch {
      throw new Error('Add left the preview open: ' + (await s.evalJs(`document.querySelector('.external-card .transcript-preview .import-error')?.textContent ?? document.querySelector('dialog[open]')?.textContent ?? '(no message)'`)));
    }
  };
  // The card is drawn afresh on each render: marked right before each shot.
  const shot = async (name) => {
    await s.evalJs(`(() => { const c = [...document.querySelectorAll('.card')].find(c => c.querySelector('h2')?.textContent.includes('Transcripts')); if (c) c.id = 'shot-transcripts'; })()`);
    await s.shotElement(name, '#shot-transcripts');
  };
  const toasts = () => s.evalJs(`[...document.querySelectorAll('.toast')].map((t) => t.textContent).join(' | ')`);
  const undo = async () => {
    await s.evalJs(`[...document.querySelectorAll('.toast button')].find((b) => b.textContent === 'Undo').click()`);
    await s.settle();
  };
  // 1) One transcript: as before, beside the row's name; the rare case closed.
  await s.setFileInput('.external-file-phd', pdfs.external);
  await s.waitFor(`document.querySelector('.external-card .transcript-preview [data-key="ext.preview.add.top"]')`);
  if (await s.evalJs(`!!document.querySelector('[data-key="ext.preview.replaces"]')`)) throw new Error('a first transcript in the row replaces nothing');
  await addTop();
  const one = await state();
  console.log('  one transcript in the Ph.D. row:', JSON.stringify(one));
  if (one.lines.length !== 0 || !/^3 courses from Purdue University/.test(one.inline) || JSON.stringify(one.removes) !== '["ext.remove.phd"]') throw new Error('one transcript sits beside the row’s name, as before: ' + JSON.stringify(one));
  if (!one.fold || one.open !== false || one.summary !== 'Another Ph.D. transcript?') throw new Error('“Another Ph.D. transcript?” must sit closed under one transcript: ' + JSON.stringify(one));
  if (one.importKey !== 'ext.another.import.phd' || (await s.evalJs(`!!document.querySelector('.next-step-ring [data-key="ext.another.import.phd"]')`))) throw new Error('the rare case’s Import is never the Next step: ' + JSON.stringify(one));
  await shot('several-transcripts-one'); // what most students see: the selector closed
  await s.evalJs(`document.querySelector('details[data-key="rare.ext.another.phd"] summary').click()`);
  await s.waitFor(`document.querySelector('details[data-key="rare.ext.another.phd"]').open`);
  const opened = await state();
  if (!/^For a second university — a transfer, or a term abroad printed on its own transcript\. An updated copy of a transcript already here replaces it\. $/.test(opened.note)) throw new Error('the rare case says what it is for: ' + JSON.stringify(opened.note));
  // 2) A second university's transcript: a line each, and the selector open.
  await s.setFileInput('.external-file-phd', pdfs.banner);
  await s.waitFor(`document.querySelector('.external-card .transcript-preview [data-key="ext.preview.add.top"]')`);
  if (await s.evalJs(`!!document.querySelector('[data-key="ext.preview.replaces"]')`)) throw new Error('another university’s transcript replaces nothing');
  // Its row with no grade and its 0-credit row are left out (Add refuses
  // the one and asks about the other).
  for (const id of ['INTR 020', 'HUM 610']) {
    await s.evalJs(`(() => { const tr = [...document.querySelectorAll('.external-card .transcript-preview table tr')].slice(1).find((r) => (r.querySelector('.cell-course input')?.value ?? r.querySelector('.cell-course .course-id')?.textContent ?? '').trim() === '${id}'); tr.querySelector('.cell-check input').click(); })()`);
  }
  await s.waitFor(`/^Add 8 selected course/.test(document.querySelector('[data-key="ext.preview.add.top"]')?.textContent ?? '')`);
  await addTop();
  const two = await state();
  console.log('  two universities in the Ph.D. row:', JSON.stringify(two));
  if (JSON.stringify(two.lines) !== JSON.stringify(['3 courses from Purdue University Remove', '8 courses from Example Institute of Technology Remove']) || JSON.stringify(two.removes) !== '["ext.remove.phd","ext.another.remove.phd.2"]' || two.open !== true) throw new Error('two universities: a line each, each with its Remove, the selector open: ' + JSON.stringify(two));
  await shot('several-transcripts');
  await s.setViewport({ width: 390, height: 844, settleMs: 200 });
  const sideways = await s.evalJs(`document.documentElement.scrollWidth > window.innerWidth`);
  // The row alone, toasts hidden for the crop (a style, so the toasts themselves are untouched).
  await s.evalJs(hideForShot('no-toasts', '.toast { visibility: hidden !important; }'));
  await s.evalJs(`(() => { const r = ${row}; if (r) r.id = 'shot-phd-row'; })()`);
  await s.shotElement('phone-several-transcripts', '#shot-phd-row');
  await s.evalJs(showAfterShot('no-toasts'));
  await s.setViewport({ width: 1400, height: 1900, settleMs: 200 });
  if (sideways) throw new Error('at 390 px the two lines must not scroll sideways');
  // 3) An updated copy of the first: said before Add, replaced — never
  //    doubled — and Undo puts the earlier import back. One row unticked,
  //    so the replacement shows in the count.
  await s.setFileInput('.external-file-phd', pdfs.external);
  await s.waitFor(`document.querySelector('[data-key="ext.preview.replaces"]')`);
  const replaces = await s.evalJs(`document.querySelector('[data-key="ext.preview.replaces"]').textContent`);
  if (replaces !== 'Adding replaces the 3 courses imported earlier from Purdue University.') throw new Error('the preview must say what Add replaces: ' + replaces);
  await s.evalJs(`(() => { const box = document.querySelector('.external-card .transcript-preview table tr:nth-child(2) .cell-check input'); box.click(); })()`);
  await s.waitFor(`/^Add 2 selected course/.test(document.querySelector('[data-key="ext.preview.add.top"]')?.textContent ?? '')`);
  await addTop();
  const replaced = await state();
  const replacedToast = await toasts();
  console.log('  an updated copy:', JSON.stringify(replaced), '|', replacedToast.slice(0, 160));
  if (replaced.purdue !== 2 || replaced.lines[0] !== '2 courses from Purdue University Remove' || replaced.lines.length !== 2) throw new Error('an updated copy replaces the earlier import, never doubles it: ' + JSON.stringify(replaced));
  if (!replacedToast.includes('The 3 courses imported earlier from Purdue University were replaced.') || !(await s.evalJs(`[...document.querySelectorAll('.toast button')].some((b) => b.textContent === 'Undo')`))) throw new Error('the Add toast must say what was replaced, with Undo: ' + replacedToast);
  await undo();
  const back = await state();
  if (back.purdue !== 3 || back.lines[0] !== '3 courses from Purdue University Remove' || back.lines.length !== 2) throw new Error('Undo must put the earlier import back: ' + JSON.stringify(back));
  // 4) Each line's Remove takes its own university; Undo puts it back.
  await s.evalJs(`document.querySelector('[data-key="ext.another.remove.phd.2"]').click()`);
  await s.waitFor(`!document.querySelector('[data-key="ext.another.remove.phd.2"]')`);
  const removed = await state();
  const removedToast = await toasts();
  if (removed.lines.length !== 0 || !/^3 courses from Purdue University/.test(removed.inline) || !removedToast.includes('8 Previous Ph.D. Transcript courses from Example Institute of Technology removed.')) throw new Error('Remove takes its own university, and says which: ' + JSON.stringify({ removed, removedToast }));
  await undo();
  const restored = await state();
  if (restored.lines.length !== 2) throw new Error('Undo puts the removed transcript back: ' + JSON.stringify(restored));
  console.log('  several transcripts in one row: a line each, “Another Ph.D. transcript?” closed under one, an updated copy replaced (Undo puts it back), each line’s Remove its own');
}
