// The request check (DGS 2026-12-29: "Build it"): a page for whoever receives the
// requests. Drop the email a student sent; the page reads it and the PDFs inside it,
// says whether its “do not modify” part was changed after the app copied it, and lists
// where its courses differ from the transcripts.
//
// It shows where to look and proves nothing (check-code.ts, compare.ts). The files stay
// in this browser: they are held in memory while the page is open, and nothing of them is
// stored or sent. The page saves nothing and never touches a student's saved record.
import { canonicalCourseId } from '../data/course-id.ts';
import { NOTRE_DAME_ROW_UNIVERSITY, findExternalRule } from '../data/external.ts';
import type { Rules } from '../data/types.ts';
import { formatCredits } from '../engine/credits.ts';
import { gpaText } from '../engine/requirements/shared.ts';
import { MARKER_LINE } from '../ui/check-code.ts';
import { LICENSE_URL, REPO_URL, mailto } from '../ui/contacts.ts';
import { el, longRun } from '../ui/dom.ts';
import { loadRulesWithCard } from '../ui/loading.ts';
import { mastheadTop } from '../ui/page-band.ts';
import { resultStamp, stampLine } from '../ui/stamp.ts';
import { startTheme } from '../ui/theme.ts';
import { type CheckedCourse, type Comparison, type Difference, type RulesTitles, type Transcript, compareRequest, roundedGpa, sameGpa } from './compare.ts';
import { readHtmlMessage, readPlainMessage } from './email-text.ts';
import { type EmailFile, isPdf, readEmailFile, readEmailSource } from './mime.ts';
import { type RequestFacts, readRequest } from './read-request.ts';
import { type PdfReading, readTranscriptPdf } from './read-transcript.ts';

const TITLE = 'Request Check';

interface HeldFile {
  name: string;
  size: number;
  bytes?: Uint8Array;
  pdf: boolean;
  reading?: PdfReading;
}
function holdFile({ name, bytes }: { name: string; bytes: Uint8Array }): HeldFile {
  const pdf = isPdf(bytes);
  return { name, size: bytes.length, pdf, bytes: pdf ? bytes : undefined };
}
function recordReading(f: HeldFile, reading: PdfReading): void {
  f.reading = reading;
  // Only "Read the scan" needs the original bytes again.
  if (reading.state !== 'no-courses') delete f.bytes;
}
interface Held {
  email?: Pick<EmailFile, 'subject' | 'from' | 'date'>;
  facts?: RequestFacts;
  /** The message came without its HTML copy: a mail program may have rewritten the words. */
  plainOnly: boolean;
  files: HeldFile[];
}

type Mark = 'ok' | 'bad' | 'ask';
interface Finding {
  mark: Mark;
  label: string;
  words: string;
}

/** "December 29, 2026 at 9:30 AM", in the reader's own time; as the email prints it when
 * that is no date. */
function sentOn(date: string): string {
  const at = new Date(date);
  return Number.isNaN(at.getTime()) ? date : at.toLocaleString('en-US', { dateStyle: 'long', timeStyle: 'short' });
}
const capital = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);
const count = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;
const fileName = (f: HeldFile): string => f.name || 'A file without a name';

/** What the marks say to a screen reader; on screen they are drawn (style-check.css). */
const MARK_WORDS: Record<Mark, string> = { ok: 'Fine: ', bad: 'Look at this: ', ask: 'To check by eye: ' };
const marked = (mark: Mark, ...said: (Node | string)[]): HTMLElement => el('span', { class: `check-mark ${mark}` }, el('span', { class: 'visually-hidden' }, MARK_WORDS[mark]), ...said);

const transcriptName = (t: Transcript): string => (t.notreDame ? 'Notre Dame' : (t.university ?? t.file));

function protectedPartFinding(facts: RequestFacts, plainOnly: boolean): Finding {
  const label = '“Do not modify” part';
  if (facts.protectedPart === 'intact') return { mark: 'ok', label, words: 'Not changed.' };
  // Published on December 29, 2026; a tab opened before that copies without a code until it is reloaded.
  if (facts.protectedPart === 'no-code') return { mark: 'ask', label, words: 'Cannot tell: this email has no check code. Requests copied before January 2027 may have none.' };
  if (plainOnly) return { mark: 'ask', label, words: 'Cannot tell: the email came as plain text, which a mail program may have rewritten.' };
  return { mark: 'bad', label, words: 'Changed after the app copied it.' };
}

const COURSE_MARK: Record<CheckedCourse['state'], Mark> = { same: 'ok', declared: 'ask', differs: 'bad', unsure: 'ask', absent: 'bad', 'no-transcript': 'ask' };

/** A PDF that nobody has read yet: it is locked, broken or a picture. A text without
 * courses, a syllabus say, is none of these. */
const notRead = (f: HeldFile): boolean => f.pdf && (f.reading?.state === 'locked' || f.reading?.state === 'failed' || (f.reading?.state === 'no-courses' && f.reading.picture));

/** The course rules' titles for a course of the email, which prints one where the transcript cuts its own. */
const titlesIn = (rules: Rules): RulesTitles => (c) => {
  const other = findExternalRule(rules.external, c.university || NOTRE_DAME_ROW_UNIVERSITY, c.courseId, c.title);
  return [...(c.university === '' ? (rules.courses.get(canonicalCourseId(c.courseId)) ?? []).map((r) => r.title) : []), ...(other ? [other.title] : [])];
};

function findings(facts: RequestFacts, plainOnly: boolean, c: Comparison): Finding[] {
  const out = [protectedPartFinding(facts, plainOnly)];
  const total = facts.courses.length;
  const by = (mark: Mark): number => c.courses.filter((x) => COURSE_MARK[x.state] === mark).length;
  if (total > 0) {
    const [bad, ask] = [by('bad'), by('ask')];
    out.push({
      mark: bad > 0 ? 'bad' : ask > 0 ? 'ask' : 'ok',
      label: 'Courses',
      words:
        bad + ask === 0
          ? total === 1 ? 'The one course matches its transcript.' : `All ${total} match the transcripts.`
          : `${[bad > 0 ? `${bad} of ${total} ${bad === 1 ? 'does' : 'do'} not match the transcripts` : '', ask > 0 ? `${ask} of ${total} to check by eye` : ''].filter((x) => x !== '').join('; ')}.`,
    });
  }
  // Never "no differences" over a list that was not read. Some requests list no course:
  // a question about a leave or an advisor.
  if (facts.unread) out.push({ mark: 'ask', label: 'Course list', words: 'Part of it could not be read. Compare it with the transcripts by eye.' });
  else if (total === 0) out.push({ mark: 'ok', label: 'Courses', words: 'This email lists none.' });
  if (facts.elsewhere) out.push({ mark: 'ask', label: 'Another course list', words: 'It stands outside the “do not modify” part, so it was not compared.' });
  // By eye: a transcript can be misread by a line, here or at the student's import.
  for (const g of c.gaps)
    out.push({
      mark: 'ask',
      label: 'Left out',
      words:
        g.said < g.shown
          ? `The email accounts for ${g.said} of the ${g.shown} courses on the ${transcriptName(g.transcript)} transcript.`
          : `The email speaks of ${g.said} courses from the ${transcriptName(g.transcript)} transcript, which shows ${g.shown}.`,
    });
  if (!c.notreDame) {
    const stated = [...(c.gpa ? ['GPA'] : []), ...(c.entered ? ['program start'] : [])].join(' and ');
    return stated === '' ? out : [...out, { mark: 'ask', label: capital(stated), words: 'Not compared: no Notre Dame transcript here.' }];
  }
  if (c.gpa) {
    const { email, transcript } = c.gpa;
    const [mark, words]: [Mark, string] =
      transcript === undefined
        ? ['ask', `${gpaText(email)} in the email. The transcript shows none.`]
        : sameGpa(email, transcript)
          ? ['ok', `${gpaText(email)}, as on the transcript.`]
          : [roundedGpa(email, transcript) ? 'ask' : 'bad', `${gpaText(email)} in the email, ${gpaText(transcript)} on the transcript.`];
    out.push({ mark, label: 'GPA', words });
  }
  if (c.entered) {
    // By eye: the app works the start out of the transcript's semesters, and asks the student to correct it.
    const { email, transcript } = c.entered;
    out.push({ mark: email === transcript ? 'ok' : 'ask', label: 'Program start', words: email === transcript ? `${email}, as on the transcript.` : `${email} in the email. The transcript ${transcript === undefined ? 'does not show it' : `looks like ${transcript}`}.` });
  }
  return out;
}

// ---------- the result ----------

const table = (label: string, heads: string[], rows: (string | Node)[][]): HTMLElement =>
  el(
    'div',
    { class: 'table-scroll', tabindex: '0', role: 'group', 'aria-label': label },
    el(
      'table',
      { class: 'check-table' },
      el('thead', {}, el('tr', {}, ...heads.map((h) => el('th', { scope: 'col' }, h)))),
      el('tbody', {}, ...rows.map((r) => el('tr', {}, ...r.map((cell, i) => el('td', { 'data-label': heads[i]!, class: typeof cell === 'string' ? longRun(cell).trim() : '' }, cell))))),
    ),
  );
const lines = (...said: (string | Node)[]): HTMLElement => el('div', {}, ...said.map((s) => el('div', {}, s)));
const courseCell = (id: string, title: string): HTMLElement => lines(el('strong', {}, id || title || 'No number'), ...(id && title ? [title] : []));

/** The emails do not print a level, only that the student changed it, or the row of the app that takes one of them. */
const OTHER_LEVEL: Record<string, string> = { undergraduate: 'graduate', graduate: 'undergraduate' };
function inTheEmail(c: CheckedCourse['course'], d: Difference): string {
  const said = { 'course number': c.courseId || 'no number', title: c.title, credits: c.credits === undefined ? '' : formatCredits(c.credits), grade: c.mark === undefined ? c.grade : `${c.grade} for “${c.mark}”`, term: c.term, level: OTHER_LEVEL[d.transcript] ?? 'set by the student', university: c.university };
  return `${capital(d.part)}: ${said[d.part]}`;
}

/** A course that is not simply the same: what the email says, and what its transcript does. */
function lookRow({ course: c, state, differences, transcript }: CheckedCourse): (string | Node)[] {
  const facts = [c.credits === undefined ? '' : count(c.credits, 'credit'), c.grade, c.term].filter((x) => x !== '').join(' · ');
  const notes = [
    c.typed ? 'The email says the student typed it in.' : '',
    differences.some((d) => d.declared) ? `The email says the student changed ${differences.every((d) => d.declared) ? 'this' : `the ${differences.filter((d) => d.declared).map((d) => d.part).join(' and the ')}`}.` : '',
    transcript?.approximate ? 'Read from a scan: check the PDF itself.' : '',
  ].filter((x) => x !== '');
  const name = el('div', {}, marked(COURSE_MARK[state], el('strong', {}, c.courseId || c.title || 'No number')), ...(c.courseId && c.title ? [el('div', { class: 'check-under' }, c.title)] : []), ...notes.map((n) => el('div', { class: 'check-under check-note' }, n)));
  if (state === 'unsure' && differences.length === 0) return [name, facts, 'Not found on the scan.'];
  if (state === 'absent') return [name, facts, transcript === undefined && c.university !== '' ? `Not on the ${c.university} transcript.` : 'Not on the Notre Dame transcript.'];
  if (state === 'no-transcript') return [name, facts, `No ${c.university || 'Notre Dame'} transcript here.`];
  return [name, lines(...differences.map((d) => inTheEmail(c, d))), lines(...differences.map((d) => `${capital(d.part)}: ${d.transcript || 'could not be read'}`))];
}

function resultSection(held: Held, facts: RequestFacts, rules: Rules, readPicture: (f: HeldFile) => void): HTMLElement {
  const transcripts = held.files.flatMap((f) => (f.reading?.state === 'read' ? [f.reading.transcript] : []));
  const c = transcripts.length > 0 ? compareRequest(facts, transcripts, titlesIn(rules)) : undefined;
  const found = c ? findings(facts, held.plainOnly, c) : [protectedPartFinding(facts, held.plainOnly)];
  // “No differences found” never stands over a transcript that was not read.
  const unread = held.files.filter(notRead).length;
  if (unread > 0) found.push({ mark: 'ask', label: 'Files', words: `${count(unread, 'PDF')} ${unread === 1 ? 'was' : 'were'} not read. See “Files in this check” below.` });
  // The most urgent first; what is the same waits in a fold.
  const order: CheckedCourse['state'][] = ['differs', 'absent', 'declared', 'unsure', 'no-transcript'];
  const look = (c?.courses ?? []).filter((x) => x.state !== 'same').sort((a, b) => order.indexOf(a.state) - order.indexOf(b.state));
  const same = (c?.courses ?? []).filter((x) => x.state === 'same');
  const open = found.filter((f) => f.mark !== 'ok' && f.label !== 'Courses').length + look.length;
  const unlisted = (c?.unlisted ?? []).flatMap((u) => u.rows.map((r) => ({ ...r, transcript: u.transcript })));
  const verdict: [Mark, string] =
    c === undefined
      ? ['ask', 'No transcript to compare with yet']
      : open === 0
        ? ['ok', 'No differences found']
        : [found.some((f) => f.mark === 'bad') ? 'bad' : 'ask', `${count(open, 'thing')} to look at`];
  return el(
    'section',
    { class: 'check-card', 'aria-labelledby': 'verdict' },
    el('p', { class: 'check-email' }, el('strong', {}, held.email!.subject || 'No subject'), ...[held.email!.from, sentOn(held.email!.date)].filter((x) => x !== '').map((x) => el('span', {}, x))),
    el('h2', { id: 'verdict', class: `check-verdict ${verdict[0]}`, tabindex: '-1' }, verdict[1]),
    el('ul', { class: 'check-findings' }, ...found.map((f) => el('li', {}, marked(f.mark, el('strong', {}, `${f.label}: `), f.words)))),
    look.length > 0 ? el('h3', {}, 'Courses to look at') : null,
    look.length > 0 ? table('Courses to look at', ['Course', 'In the email', 'On the transcript'], look.map(lookRow)) : null,
    same.length > 0
      ? el(
          'details',
          { class: 'check-fold' },
          el('summary', {}, `${count(same.length, 'course')} that ${same.length === 1 ? 'matches' : 'match'}`),
          table('Courses that match', ['Course', 'Credits', 'Grade', 'Term', 'Transcript'], same.map(({ course: x, transcript }) => [courseCell(x.courseId, x.title), x.credits === undefined ? '' : formatCredits(x.credits), x.grade, x.term, transcriptName(transcript!)])),
        )
      : null,
    unlisted.length > 0
      ? el(
          'details',
          { class: 'check-fold', ...(c!.gaps.length > 0 ? { open: true } : {}) },
          el('summary', {}, `${count(unlisted.length, 'course')} on the transcripts that the email does not list`),
          el('p', { class: 'hint' }, 'This is normal: a request lists only the courses it is about.'),
          table(
            'Courses the email does not list',
            ['Course', 'Credits', 'Grade', 'Term', 'Transcript'],
            unlisted.map((r) => [
              r.leftOut ? lines(courseCell(r.courseId, r.title), el('span', { class: 'check-note' }, 'The email says the student left it out.')) : courseCell(r.courseId, r.title),
              r.credits === undefined ? '' : formatCredits(r.credits),
              r.letters.join(' or ') || r.mark || (r.posted ? 'transferred' : ''),
              r.term,
              transcriptName(r.transcript),
            ]),
          ),
        )
      : null,
    el('h3', {}, 'Files in this check'),
    held.files.some((f) => f.pdf) ? null : el('p', { class: 'check-missing' }, 'No PDF was found inside this email. Drop the transcripts here too.'),
    el('ul', { class: 'check-files' }, ...held.files.map((f) => fileLine(f, readPicture))),
    el('p', { class: 'hint' }, 'This page shows where to look; it proves nothing. It cannot tell whether a PDF was altered, and it can misread one. Dates, approvals and advisors are the student’s own entries: no transcript shows them.'),
  );
}

function fileLine(f: HeldFile, readPicture: (f: HeldFile) => void): HTMLElement {
  const name = el('strong', { class: longRun(fileName(f)).trim() }, fileName(f));
  if (!f.pdf) return el('li', {}, name, ' is not a PDF and was not read.');
  if (f.reading?.state === 'read') {
    const t = f.reading.transcript;
    return el('li', {}, name, `: ${t.notreDame ? 'Notre Dame' : (t.university ?? 'university not named')}, ${count(t.rows.length, 'course')}${t.approximate ? ', read from a scan' : ''}`);
  }
  if (f.reading?.state === 'locked') return el('li', {}, name, ' needs a password to open, so it was not read.');
  if (f.reading?.state === 'failed') return el('li', {}, name, ' could not be read.');
  return el(
    'li',
    {},
    name,
    ': no course found. If it is a scanned transcript, its pictures can be read; that takes about a minute. ',
    el('button', { type: 'button', class: 'btn tiny', onclick: () => readPicture(f) }, 'Read the scan'),
  );
}

// ---------- the page ----------

function show(app: HTMLElement, rules: Rules): void {
  document.title = `${TITLE} — CSE Graduate Degree Simulation`;
  const nothing = (): Held => ({ plainOnly: false, files: [] });
  let held = nothing();
  /** Counts the files dropped: what an earlier one's reading brings is not drawn over a later one. */
  let run = 0;
  const result = el('div', { class: 'check-result' });
  const status = el('p', { class: 'check-status', role: 'status' });
  const say = (words: string): void => void (status.textContent = words);
  const clear = el('button', { type: 'button', class: 'btn check-clear', hidden: true }, 'Clear check');
  const reset = (message: string): void => {
    ++run;
    held = nothing();
    result.replaceChildren();
    clear.hidden = true;
    say(message);
  };

  const draw = (): void => {
    const { email, facts } = held;
    result.replaceChildren(
      ...(email === undefined
        ? []
        : facts === undefined
          ? [el('section', { class: 'check-card' }, el('h2', { id: 'verdict', class: 'check-verdict ask', tabindex: '-1' }, 'No request found in this email'), el('p', {}, 'It has no “do not modify” line. Open the email in which the student sent the request.'))]
          : [resultSection(held, facts, rules, (f) => void readScan(f))]),
    );
  };
  const landOnVerdict = (): void => document.getElementById('verdict')?.focus();

  const readAll = async (mine: number): Promise<void> => {
    for (const f of held.files) {
      if (!f.bytes || f.reading) continue;
      say(`Reading ${fileName(f)}…`);
      const reading = await readTranscriptPdf(f.name, f.bytes, rules);
      if (mine !== run) return;
      recordReading(f, reading);
    }
    say(held.email ? '' : `${count(held.files.length, 'PDF')} ready. Now drop the email.`);
    draw();
    landOnVerdict();
  };

  const readScan = async (f: HeldFile): Promise<void> => {
    if (!f.bytes) return;
    const mine = ++run;
    result.querySelectorAll<HTMLButtonElement>('button').forEach((b) => (b.disabled = true));
    const reading = await readTranscriptPdf(f.name, f.bytes, rules, (said) => {
      if (mine === run) say(`${fileName(f)}: ${said}`);
    });
    if (mine !== run) return;
    recordReading(f, reading);
    say(reading.state === 'read' ? '' : `${fileName(f)}: no course could be read.`);
    draw();
    landOnVerdict();
  };

  /** One email starts a new check; PDFs join the one that is open. Until the files are
   * read, no result stands on the page: it would be taken for theirs. */
  const open = async (files: readonly File[], source?: string): Promise<void> => {
    if (files.length === 0 && source === undefined) return;
    const mine = ++run;
    clear.hidden = false;
    say('Reading…');
    result.replaceChildren();
    try {
      await read(files, mine, source);
    } catch {
      if (mine !== run) return;
      reset(source !== undefined ? 'This message could not be read. Try the saved .eml file.' : files.length === 1 ? `“${files[0]!.name}” could not be read.` : 'These files could not be read.');
    }
  };
  const read = async (files: readonly File[], mine: number, source?: string): Promise<void> => {
    const got = await Promise.all(
      files.map(async (f) => {
        const bytes = await f.arrayBuffer().then((b) => new Uint8Array(b), () => new Uint8Array());
        const file = holdFile({ name: f.name, bytes });
        return { file, email: file.pdf ? undefined : readEmailFile(bytes, MARKER_LINE) };
      }),
    );
    if (mine !== run) return;
    const mail = source === undefined ? got.find((g) => g.email)?.email : readEmailSource(source, MARKER_LINE);
    const pdfs = got.filter((g) => g.file.pdf).map((g) => g.file);
    if (!mail && pdfs.length === 0) {
      if (source !== undefined || files.some((f) => /\.(?:eml|webloc|url)$/i.test(f.name) || f.type === 'message/rfc822')) {
        if (held.email) held = nothing();
        clear.hidden = held.files.length === 0;
        say('This was not the full email. In Mimestream, press ⌥⌘U, then ⌘A and ⌘C, and paste into the box above.');
        return;
      }
      clear.hidden = !held.email && held.files.length === 0;
      say(`${files.length === 1 ? `“${files[0]!.name}” is` : 'These files are'} neither an email file (.eml) nor a PDF.`);
      return draw();
    }
    if (mail) {
      const html = mail.html === '' ? undefined : readRequest(readHtmlMessage(mail.html));
      const facts = html ?? readRequest(readPlainMessage(mail.text, MARKER_LINE));
      // PDFs dropped before their email belong to it; those of an earlier check do not.
      const waiting = held.email ? [] : held.files;
      const { subject, from, date } = mail;
      held = { email: { subject, from, date }, ...(facts ? { facts } : {}), plainOnly: html === undefined, files: [...waiting, ...mail.attachments.map(holdFile)] };
    }
    for (const p of pdfs) if (!held.files.some((f) => f.name === p.name && f.size === p.size)) held.files.push(p);
    return readAll(mine);
  };

  const input = el('input', { type: 'file', multiple: true, accept: '.eml,message/rfc822,.pdf,application/pdf', id: 'check-files', class: 'visually-hidden' });
  clear.addEventListener('click', () => {
    reset('Check cleared.');
    input.focus();
  });
  input.addEventListener('change', () => {
    void open([...(input.files ?? [])]);
    input.value = ''; // the same file again is a new choice
  });
  /** Where the raw source goes. It stays empty: what is pasted or dropped is read at once. */
  const source = el('textarea', { id: 'check-source', class: 'check-source', spellcheck: 'false', placeholder: 'Click here and press ⌘V, or drop the text here.' });
  const zone = el(
    'section',
    { class: 'check-card check-drop', 'aria-labelledby': 'open-a-request' },
    el('h2', { id: 'open-a-request' }, 'Open a request'),
    el('p', {}, 'Drop the original email (.eml) anywhere on this page. The check starts automatically.'),
    el('div', { class: 'check-actions' }, input, el('label', { class: 'btn primary', for: 'check-files' }, 'Choose files'), clear),
    el('label', { class: 'check-source-label', for: 'check-source' }, 'Or paste the message’s raw source'),
    source,
    el('p', {}, el('strong', {}, 'Mimestream'), ' — Open the email and press ', el('kbd', {}, '⌥⌘U'), ' (Raw Source). There, press ', el('kbd', {}, '⌘A'), ' and ', el('kbd', {}, '⌘C'), ', click the box above and press ', el('kbd', {}, '⌘V'), '. Or press ', el('kbd', {}, '⌘S'), ' and drop the saved .eml file.'),
    el('p', {}, el('strong', {}, 'Gmail'), ' — Open the email and choose ', el('strong', {}, '⋮ More → Download message'), '.'),
    el('p', { class: 'check-privacy' }, 'When finished, clear the check and delete any downloaded copies of the student’s records.'),
    status,
  );
  // Cancel the browser's default navigation even when a mail app supplies just
  // a private link. Read only files or the actual text of an explicit drop.
  const over = (on: boolean) => (e: DragEvent): void => {
    e.preventDefault();
    zone.classList.toggle('over', on);
  };
  document.addEventListener('dragenter', over(true));
  document.addEventListener('dragover', over(true));
  document.addEventListener('dragleave', (e) => {
    if (e.relatedTarget === null) zone.classList.remove('over');
  });
  document.addEventListener('drop', (e) => {
    over(false)(e);
    const data = e.dataTransfer;
    if (!data) return;
    if (data.files.length) void open([...data.files]);
    else void open([], data.getData('message/rfc822') || data.getData('text/plain'));
  });
  // A paste anywhere on the page is read like a drop. The page never asks for the
  // clipboard: it gets only what the reader pastes.
  document.addEventListener('paste', (e) => {
    const data = e.clipboardData;
    if (!data) return;
    e.preventDefault();
    const files = [...data.files];
    const text = data.getData('text/plain');
    if (files.length) void open(files);
    else if (text.trim()) void open([], text);
  });

  app.classList.add('check-page');
  app.replaceChildren(
    el('a', { class: 'skip-link', href: '#main' }, 'Skip to the check'),
    el(
      'header',
      { class: 'masthead' },
      el(
        'div',
        { class: 'masthead-band' },
        mastheadTop(undefined),
        el(
          'div',
          { class: 'masthead-main' },
          el('h1', { tabindex: '-1' }, TITLE),
          el('p', { class: 'sub' }, 'For the DGS, the ADGS and the Grad Admin: compares a student’s request email with the transcripts attached to it. The files are read in this browser only; nothing is uploaded or saved.'),
        ),
      ),
    ),
    el('main', { id: 'main' }, zone, result),
    el(
      'footer',
      { class: 'legal' },
      el(
        'div',
        { class: 'legal-license' },
        el('strong', {}, 'License. '),
        '© 2026 University of Notre Dame du Lac. Free for non-commercial (academic and research) use; commercial use requires a license from Notre Dame’s IDEA Center (',
        mailto('softwarelicensing@nd.edu'),
        '). Full terms: ',
        el('a', { href: LICENSE_URL, target: '_blank', rel: 'noopener noreferrer' }, 'LICENSE.md'),
        ' · source: ',
        el('a', { href: REPO_URL, target: '_blank', rel: 'noopener noreferrer' }, 'GitHub'),
        '.',
      ),
      el('p', { class: 'legal-stamp' }, `Version: ${stampLine(resultStamp(rules))}.`),
    ),
  );
}

export function startRequestCheck(): void {
  const app = document.querySelector<HTMLDivElement>('#app');
  if (!app) return;
  startTheme();
  // The course rules: the universities' grade tables, by which a printed mark is a letter.
  void loadRulesWithCard(app, new Date().toISOString()).then(({ rules }) => show(app, rules));
}
