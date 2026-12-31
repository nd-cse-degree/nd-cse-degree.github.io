// The request check (DGS 2026-12-29: "Build it"): the code at the end of a request
// email, and the page that compares the email with its transcripts (check.html,
// src/check/). A browser reads an email's HTML, so that part is in
// scripts/e2e/drive-check.mjs; everything here is invented.
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { audit } from '../src/engine/audit.ts';
import { classify } from '../src/engine/allocate.ts';
import { coursesNeedingDgsReview } from '../src/engine/review.ts';
import { termLabel } from '../src/engine/term.ts';
import { courseIdKey } from '../src/data/names.ts';
import { canonicalText, checkCodeOf, MARKER_LINE, protectedPart, withCheckCodes, wordsOf } from '../src/ui/check-code.ts';
import { labelCitations } from '../src/ui/citations.ts';
import { withVerbatim } from '../src/ui/first-mention.ts';
import { requestMessage } from '../src/ui/request-emails.ts';
import { sourceOf } from '../src/ui/provenance.ts';
import { resultStamp } from '../src/ui/stamp.ts';
import { compareRequest, roundedGpa, type RulesTitles, sameGpa, type Transcript, type TranscriptRow } from '../src/check/compare.ts';
import { readPlainMessage } from '../src/check/email-text.ts';
import { isPdf, readEmailFile, readEmailSource } from '../src/check/mime.ts';
import { type ListedCourse, readRequest, type RequestFacts, transcriptCredits } from '../src/check/read-request.ts';
import { MULTI_CAMPUS_SYSTEMS } from '../src/transcript/campus.ts';
import { allScenarios, buildRules } from './helpers.ts';

const bytes = (s: string): Uint8Array => new TextEncoder().encode(s);
const text = (b: Uint8Array): string => new TextDecoder().decode(b);
const b64 = (s: string | Uint8Array): string => Buffer.from(typeof s === 'string' ? bytes(s) : s).toString('base64').replace(/(.{76})/g, '$1\r\n');

/** Quoted-printable as a mail program writes it: a soft break at `width` characters. */
function quotedPrintable(s: string, width: number): string {
  const lines: string[] = [];
  for (const l of s.split('\n')) {
    let line = '';
    for (const b of bytes(l)) {
      const sign = (b < 32 && b !== 9) || b > 126 || b === 61 ? `=${b.toString(16).toUpperCase().padStart(2, '0')}` : String.fromCharCode(b);
      if (line.length + sign.length > width) {
        lines.push(`${line}=`);
        line = '';
      }
      line += sign;
    }
    lines.push(line.replace(/[ \t]$/, (e) => (e === ' ' ? '=20' : '=09')));
  }
  return lines.join('\r\n');
}

const PDF = bytes('%PDF-1.7\ninvented\n%%EOF');

describe('an email file is taken apart', () => {
  const HTML = '<div dir="ltr"><p>Résumé — “A” ≥ B</p><table><tr><th align="left">Course</th></tr></table></div>';
  /** Gmail's own arrangement: the two copies of the message, its logo, then the attachments. */
  const whole = (eol = '\r\n'): string =>
    [
      'Received: by 10.0.0.1 with SMTP id x;',
      '        Tue, 29 Dec 2026 09:30:00 -0500 (EST)',
      'MIME-Version: 1.0',
      'From: =?UTF-8?Q?Invent=C3=A9d_Student?= <student@example.edu>',
      'Date: Tue, 29 Dec 2026 09:30:00 -0500',
      'Subject: =?UTF-8?B?Q291cnNlIHJldmlldyA=?= =?UTF-8?B?4oCUIFBoLkQu?=',
      'Content-Type: multipart/mixed; boundary="mixed+1"',
      '',
      '--mixed+1',
      'Content-Type: multipart/related; boundary=rel',
      '',
      '--rel',
      'Content-Type: multipart/alternative; boundary="alt"',
      '',
      '--alt',
      'Content-Type: text/plain; charset="UTF-8"',
      'Content-Transfer-Encoding: base64',
      '',
      b64('The plain copy'),
      '--alt',
      'Content-Type: text/html; charset="UTF-8"',
      'Content-Transfer-Encoding: quoted-printable',
      '',
      quotedPrintable(HTML.replace('</div>', '<img src="cid:logo-1"></div>'), 60),
      '--alt--',
      '--rel',
      'Content-Type: image/png; name="logo.png"',
      'Content-Disposition: inline; filename="logo.png"',
      'Content-ID: <logo-1>',
      'Content-Transfer-Encoding: base64',
      '',
      b64('not a picture'),
      '--rel--',
      '--mixed+1',
      'Content-Type: application/pdf; name="nd.pdf"',
      'Content-Disposition: attachment; filename="nd.pdf"',
      'Content-Transfer-Encoding: base64',
      '',
      b64(PDF),
      '--mixed+1',
      'Content-Type: application/octet-stream',
      "Content-Disposition: attachment; filename*0*=UTF-8''Universit%C3%A9%20; filename*1*=transcript.pdf",
      'Content-Transfer-Encoding: base64',
      '',
      b64(PDF),
      '--mixed+1--',
      '',
    ].join(eol);

  it('the complete raw source gives the same message and PDF bytes as a file', () => {
    for (const eol of ['\r\n', '\n']) {
      const source = whole(eol).replace(/^Subject: .+$/m, 'Subject: Review — résumé');
      assert.deepEqual(readEmailSource(source), readEmailFile(bytes(source)));
      assert.deepEqual(readEmailSource(whole(eol)), readEmailFile(bytes(whole(eol))));
    }
    for (const s of ['https://example.edu/', 'mimestream://message/example', 'From: a@example.edu\nSubject: request\n\nBody', whole().split('--mixed+1--')[0]!, whole().replace('--mixed+1--', '--mixed+1--wrong')]) {
      assert.equal(readEmailSource(s), undefined);
    }
  });

  it('large ASCII and 8-bit messages keep exact bytes, including wrapped and damaged base64', () => {
    const head = 'From: a@example.edu\nContent-Type: text/plain; charset=iso-8859-1\n\n';
    const long = 'a'.repeat(65536);
    for (const tail of ['', 'é', 'Ã©']) {
      const input = new Uint8Array(Buffer.from(head + long + tail, 'latin1'));
      assert.equal(readEmailFile(input)!.text, long + tail);
    }
    for (const encoded of ['YQ==', 'Y\r\nQ==', 'YQ', 'Y!Q==', 'YWJjZ']) {
      const source = 'From: a@example.edu\nContent-Transfer-Encoding: base64\n\n' + encoded;
      assert.equal(readEmailFile(bytes(source))!.text, encoded === 'YWJjZ' ? 'abc' : 'a');
    }
  });

  it('the message, both copies, and its attachments; the logo of a signature is none', () => {
    for (const eol of ['\r\n', '\n']) {
      const mail = readEmailFile(bytes(whole(eol)))!;
      assert.equal(mail.subject, 'Course review — Ph.D.');
      assert.equal(mail.from, 'Inventéd Student <student@example.edu>');
      assert.equal(mail.date, 'Tue, 29 Dec 2026 09:30:00 -0500');
      assert.equal(mail.text.trim(), 'The plain copy');
      assert.equal(mail.html.trim(), HTML.replace('</div>', '<img src="cid:logo-1"></div>'));
      assert.deepEqual(mail.attachments.map((a) => [a.name, a.type, text(a.bytes), isPdf(a.bytes)]), [
        ['nd.pdf', 'application/pdf', text(PDF), true],
        ['Université transcript.pdf', 'application/octet-stream', text(PDF), true],
      ]);
    }
  });

  it('a picture the message does not show is an attachment', () => {
    const mail = readEmailFile(bytes(whole().replace(/<logo-1>/, '<another>')))!;
    assert.equal(mail.attachments.length, 3);
  });

  it('the text is the same wherever the mail program cut its lines: a space before the cut is the text’s own', () => {
    const said = '<table class="x"><tr><th align="left">University</th><td>imported from my master’s transcript =  ok </td></tr></table>\nA line that ends in a space \nand one more';
    for (let width = 8; width <= 76; width++) {
      const mail = readEmailFile(bytes(`From: a@example.edu\r\nContent-Type: text/html; charset=UTF-8\r\nContent-Transfer-Encoding: quoted-printable\r\n\r\n${quotedPrintable(said, width)}`))!;
      assert.equal(mail.html.replace(/\r\n/g, '\n'), said, `cut at ${width}`);
    }
    // Spaces added on the way, after the cut or at the end of a line, are not.
    const padded = readEmailFile(bytes('From: a@example.edu\r\nContent-Type: text/html\r\nContent-Transfer-Encoding: Quoted-Printable\r\n\r\nmy =  \r\ntranscript \t\r\nend='))!;
    assert.equal(padded.html, 'my transcript\r\nend');
  });

  it('a very long run of spaces, or very many lines, does not hold the page', { timeout: 20000 }, () => {
    const gap = ' '.repeat(400_000);
    const mail = readEmailFile(bytes(`From: a@example.edu\r\nContent-Type: text/plain\r\nContent-Transfer-Encoding: quoted-printable\r\n\r\n${gap}end${gap}\r\n${'one\r\n'.repeat(200_000)}`))!;
    assert.equal(mail.text.slice(0, 400_008), `${gap}end\r\none`);
    assert.equal(readPlainMessage(mail.text, MARKER_LINE).blocks.length, 200_001);
    // Lines of 76 characters without a space: a file pasted into a message.
    assert.doesNotThrow(() => readPlainMessage(`${'x'.repeat(76)}\n`.repeat(20_000), MARKER_LINE));
  });

  /** An email that carries `file` as an attachment, as the four ways to call it go. */
  const carrying = (file: string, [type, encoding]: readonly [string, 'base64' | '8bit']): string =>
    `From: admin@example.edu\r\nDate: Wed, 30 Dec 2026 08:00:00 -0500\r\nSubject: Fwd\r\nMIME-Version: 1.0\r\nContent-Type: multipart/mixed; boundary=out\r\n\r\n--out\r\nContent-Type: text/plain\r\n\r\nPlease see this.\r\n--out\r\nContent-Type: ${type}\r\nContent-Disposition: attachment; filename="Course review.eml"\r\nContent-Transfer-Encoding: ${encoding}\r\n\r\n${encoding === 'base64' ? b64(file) : file}\r\n--out--\r\n`;
  const WAYS = [['message/rfc822', '8bit'], ['message/rfc822', 'base64'], ['application/octet-stream', 'base64'], ['text/plain', 'base64']] as const;

  it('an email forwarded as an attachment is read like the email itself, whatever type its file is given', () => {
    for (const way of WAYS) {
      const mail = readEmailFile(bytes(carrying(whole(), way)), /The plain copy/)!;
      assert.ok(mail.html.includes('Résumé'), way.join());
      assert.deepEqual(mail.attachments.map((a) => a.name), ['nd.pdf', 'Université transcript.pdf'], way.join());
      // Whose email it is: the student's, not the one who forwarded it.
      assert.deepEqual([mail.subject, mail.from, mail.date], ['Course review — Ph.D.', 'Inventéd Student <student@example.edu>', 'Tue, 29 Dec 2026 09:30:00 -0500'], way.join());
      // The text looked for is the outer email's own: an older email attached to a request.
      assert.equal(readEmailFile(bytes(carrying(whole(), way)), /Please see this/)!.subject, 'Fwd');
    }
    // Also when a mail program wrote the words looked for in its own way.
    for (const [as, way] of [['<b>R&eacute;sum&eacute;</b> in&nbsp;short', 'a fixed space'], ['R&eacute;sum&eacute; <span>in</span> <b>short</b>', 'tags between']] as const) {
      const file = `From: student@example.edu\r\nSubject: Mine\r\nMIME-Version: 1.0\r\nContent-Type: text/html\r\n\r\n<p>${as}</p>`;
      assert.equal(readEmailFile(bytes(carrying(file, ['message/rfc822', '8bit'])), /in\s+short/)!.subject, 'Mine', way);
    }
    // Named like an email, and none: a file like any other.
    assert.deepEqual(readEmailFile(bytes(carrying('milk, bread', ['application/octet-stream', 'base64'])))!.attachments.map((a) => a.name), ['Course review.eml']);
  });

  it('another character set, a file cut short, and files that are no email', () => {
    const latin = new Uint8Array([...bytes('From: a@example.edu\r\nContent-Type: text/plain; charset=ISO-8859-1\r\n\r\nR'), 0xe9, ...bytes('sum'), 0xe9]);
    assert.equal(readEmailFile(latin)!.text, 'Résumé');
    for (const at of [200, 700, 1100, whole().length - 20]) assert.doesNotThrow(() => readEmailFile(bytes(whole().slice(0, at))), `cut at ${at}`);
    for (const none of ['', 'hello', 'Shopping: milk\n\nand bread', text(PDF), '<!doctype html><p>From: here</p>']) assert.equal(readEmailFile(bytes(none)), undefined, none);
  });
});

/** Every request the scenarios produce, as it is copied. */
const requests = allScenarios().flatMap((sc) => {
  const rules = buildRules(sc.rules.patch);
  const shown = { student: sc.student, rules, report: audit(sc.student, rules, sc.today), classified: classify(sc.student, rules, sc.today).classified, pending: coursesNeedingDgsReview(sc.student, rules, sc.today), todayIso: sc.today, printedIso: sc.today, stamp: resultStamp(rules) };
  return (['review', 'transfer', 'qualifier', 'masters'] as const).flatMap((kind) => {
    const m = requestMessage({ kind, key: 'x', what: kind } as Parameters<typeof requestMessage>[0], shown as Parameters<typeof requestMessage>[1]);
    if (!m) return [];
    const said = (s: string): string => withVerbatim(s, (m as { verbatim?: string[] }).verbatim ?? [], labelCitations);
    return [{ name: `${sc.name}, ${kind}`, kind, sc, pending: shown.pending, ...withCheckCodes({ text: said(m.text), html: said(m.html) }) }];
  });
});
/** As a mail program cuts a plain message: at a space, at most 78 characters a line. */
const cutAt78 = (t: string): string =>
  t
    .split('\n')
    .flatMap((l) => {
      const parts: string[] = [];
      let rest = l;
      for (let at = rest.lastIndexOf(' ', 78); rest.length > 78 && at > 0; at = rest.lastIndexOf(' ', 78)) {
        parts.push(rest.slice(0, at));
        rest = rest.slice(at + 1);
      }
      return [...parts, rest];
    })
    .join('\r\n');

describe('the check code of a request email', () => {
  it('ends both copies of every request, each with its own', () => {
    assert.ok(requests.length > 250);
    for (const r of requests) {
      assert.match(r.text, /\nCheck code: [0-9a-f]{8}\n$/, r.name);
      for (const copy of [r.text, wordsOf(r.html)]) {
        const part = protectedPart(copy)!;
        assert.equal(checkCodeOf(part.text), part.code, r.name);
      }
    }
  });

  it('knows every sign the emails write by name: one it did not would make an untouched email look changed', () => {
    const named = new Set(requests.flatMap((r) => r.html.match(/&[a-z]+;/gi) ?? []));
    assert.ok(named.has('&middot;') && named.has('&nbsp;'));
    for (const sign of named) assert.notEqual(wordsOf(sign), sign, sign);
    // What a student typed is escaped once, and read back once.
    assert.equal(wordsOf('<td>&amp;nbsp; &lt;b&gt; &#39;x&#39; &quot;y&quot;</td>'), '&nbsp; <b> \'x\' "y"');
  });

  it('a digit, a letter or a name changed below the line is found; spaces, quotes and dashes are the mail program’s', () => {
    const mail = requests.find((r) => r.kind === 'transfer' && /GPA: \d/.test(r.text))!.text;
    const state = (t: string): string => readRequest(readPlainMessage(t, MARKER_LINE))!.protectedPart;
    assert.equal(state(mail), 'intact');
    const at = mail.indexOf('(DO NOT MODIFY');
    const [above, below] = [mail.slice(0, at), mail.slice(at)];
    assert.equal(state(above + below.replace(/GPA: (\d)\.(\d)/, (_, a: string, b: string) => `GPA: ${a}.${(Number(b) + 1) % 10}`)), 'changed');
    assert.equal(state(above + below.replace(/\tA\t/, '\tA-\t')), 'changed');
    assert.equal(state(above + below.replace('entered', 'began')), 'changed');
    assert.equal(state(above + below.replace(/’/g, "'").replace(/—/g, '-').replace(/ /g, '\u00a0').replace(/\n/g, '\r\n\r\n')), 'intact');
    // The student's own part above the line, and whatever follows the code.
    assert.equal(state(`Hello!\n${above.replace('[your name', 'Invented [')}${below}\n--\nInvented Student\n> CSE 60111 A\n`), 'intact');
    // Taken off, or copied before there was one.
    assert.equal(state(mail.replace(/Check code:.*\n/, '')), 'no-code');
  });

  it('is found whatever follows it: the longer line of its first two days, or a signature with nothing in between', () => {
    for (const r of requests.slice(0, 40))
      for (const copy of [r.text.trimEnd(), wordsOf(r.html).trimEnd()])
        for (const after of ['', ' (shows whether this part was changed)', 'Invented Student', '2026 Dean', '\n--\nInvented Student']) {
          const part = protectedPart(copy + after)!;
          assert.equal(checkCodeOf(part.text), part.code, `${r.name}: ${after}`);
        }
  });

  it('is not added to a message without the line, the advisor summary', () => {
    const summary = { text: 'A summary\n', html: '<div>A summary</div>' };
    assert.deepEqual(withCheckCodes(summary), summary);
    assert.equal(readRequest(readPlainMessage(summary.text, MARKER_LINE)), undefined);
  });

  it('reads text as its letters, digits and signs; its codes never change, or every email sent before would look changed', () => {
    assert.equal(canonicalText(' “A”\u00a0— it’s\n10…'), '"A"-it\'s10...');
    // A mail program's bullets, and its two hyphens for a dash. A minus next to a dash stays one.
    assert.equal(canonicalText('•\tCredits: 3 · Grade: A-\n- Source -- typed'), 'Credits:3Grade:A--Source-typed');
    assert.equal(checkCodeOf('ABOUT THIS RECORD — “Invented Topics” §4.2\n- GPA: 3.67 · it’s 24 credits…'), 'e422324a');
  });
});

describe('a request is read back', () => {
  it('every scenario’s, with each course of its lists once: number, credits, grade and semester as on the record', () => {
    for (const r of requests) {
      const facts = readRequest(readPlainMessage(r.text, MARKER_LINE))!;
      assert.equal(facts.protectedPart, 'intact', r.name);
      assert.equal(facts.unread, false, r.name);
      assert.equal(facts.elsewhere, undefined, r.name);
      for (const c of facts.courses) {
        const own = r.sc.student.courses.filter((x) => courseIdKey(x.courseId) === courseIdKey(c.courseId) && termLabel(x.term) === c.term);
        assert.ok(own.some((x) => Math.abs(x.credits - c.credits!) < 0.0051 && (c.grade === '—' || c.grade === x.grade)), `${r.name}: ${JSON.stringify(c)}`);
        // "Typed" is said only of a course the student typed, or one from before the record kept a
        // source: credit that Notre Dame's transcript lists stood under “Entered by hand” until 2026-12-29.
        if (c.typed) assert.ok(own.some((x) => ['typed', 'unrecorded'].includes(sourceOf(x).kind)), `${r.name}: ${c.courseId} was not typed`);
      }
      const key = (c: { courseId: string; term: string }): string => `${courseIdKey(c.courseId)} ${c.term}`;
      assert.equal(new Set(facts.courses.map((c) => `${key(c)} ${c.title} ${c.university}`)).size, facts.courses.length, r.name);
      if (r.kind === 'review') for (const p of r.pending) assert.ok(facts.courses.some((c) => key(c) === key({ courseId: p.course.entry.courseId, term: termLabel(p.course.entry.term) })), `${r.name}: ${p.course.entry.courseId}`);
      else {
        assert.ok(facts.courses.length > 0, r.name);
        assert.equal(facts.entered, termLabel(r.sc.student.entryTerm), r.name);
      }
    }
  });

  it('the same after a mail program cut the plain copy into short lines, or quoted it', () => {
    for (const r of requests) {
      const facts = readRequest(readPlainMessage(r.text, MARKER_LINE));
      assert.deepEqual(readRequest(readPlainMessage(cutAt78(r.text), MARKER_LINE)), facts, r.name);
      assert.deepEqual(readRequest(readPlainMessage(r.text.replace(/^/gm, '> '), MARKER_LINE)), facts, r.name);
    }
  });

  it('the same with the lists as a mail program writes them, a bullet for our hyphen', () => {
    for (const r of requests) {
      const facts = readRequest(readPlainMessage(r.text, MARKER_LINE))!;
      for (const mark of ['• ', '·\t', '* ']) {
        const written = readRequest(readPlainMessage(r.text.replace(/^- /gm, mark), MARKER_LINE))!;
        // The code has our hyphens in it: a plain copy whose code does not match is never called changed.
        assert.deepEqual({ ...written, protectedPart: '' }, { ...facts, protectedPart: '' }, `${r.name}, ${mark}`);
      }
    }
  });

  it('with its tabs turned into spaces, the same — or, where a cell was empty, said to be unread', () => {
    let read = 0;
    for (const r of requests) {
      const facts = readRequest(readPlainMessage(r.text, MARKER_LINE));
      const spaced = readRequest(readPlainMessage(r.text.replace(/\t/g, '    '), MARKER_LINE))!;
      if (spaced.unread) assert.match(r.text, /\t\t|\t\n/, r.name);
      else {
        assert.deepEqual(spaced, facts, r.name);
        read++;
      }
    }
    assert.ok(read > requests.length * 0.8, `${read} of ${requests.length}`);
  });

  it('says so when a course list could not be read: a row without all its cells, or a table without its headings', () => {
    const mail = requests.find((r) => r.kind === 'transfer')!.text;
    const unread = (t: string): boolean => readRequest(readPlainMessage(t, MARKER_LINE))!.unread;
    assert.equal(unread(mail), false);
    const row = /\n[^\n\t]+\t[^\n]*imported from[^\n]*|\n[^\n\t]+\t[^\n]*source not recorded[^\n]*/.exec(mail)![0];
    assert.equal(unread(mail.replace(row, row.replace(/\t[^\t]*$/, ''))), true);
    assert.equal(unread(mail.replace(/\nUniversity\tCourse\t/, '\nUniversity Course\t')), true);
    // The plain copy of before October 30, 2026 drew its columns with "|".
    assert.equal(unread(mail.replaceAll('\t', ' | ')), true);
  });

  it('the plain copy’s numbers: a subject of two or three words in capitals, and a title that begins with a digit', () => {
    const mail = requests.find((r) => r.kind === 'review' && /\n- CSE \d{5} /.test(r.text))!.text;
    const read = (line: string): string[] => {
      const c = readRequest(readPlainMessage(mail.replace(/\n- CSE \d{5} [^\n]*/, `\n- ${line}`), MARKER_LINE))!.courses.find((x) => line.endsWith(x.title) && x.title !== '');
      return [c?.courseId ?? '(not found)', c?.title ?? ''];
    };
    assert.deepEqual(read('COMP SCI 701 Imaginary Compilers'), ['COMP SCI 701', 'Imaginary Compilers']);
    assert.deepEqual(read('E E 330 Invented Circuits'), ['E E 330', 'Invented Circuits']);
    assert.deepEqual(read('CS 501 3D Inventions'), ['CS 501', '3D Inventions']);
    assert.deepEqual(read('CSCI-GA.2250-001 Invented Systems'), ['CSCI-GA.2250-001', 'Invented Systems']);
    assert.deepEqual(read('N/A INVENTED TOPICS 2'), ['', 'INVENTED TOPICS 2']);
  });

  it('a course list outside the protected part is not read, and is said not to be', () => {
    const [mail, other] = [requests.find((r) => r.kind === 'transfer')!.text, requests.find((r) => r.kind === 'qualifier')!.text];
    const alone = readRequest(readPlainMessage(mail, MARKER_LINE))!;
    const row = 'Course\tTitle\tCredits\tGrade\tTerm\nCS 799\tInvented\t3\tA\tFall 2024\n';
    for (const both of [mail + other, mail + row, row + mail, `${mail}- CS 799 Invented\nCredits: 3 · Grade: A · Term: Fall 2024\n`])
      assert.deepEqual(readRequest(readPlainMessage(both, MARKER_LINE)), { ...alone, elsewhere: true });
  });

  it('the transcript’s own credits, however the emails put them', () => {
    for (const [cell, credits] of [['3', 3], ['2 (3 quarter credits on the transcript)', 3], ['3 on the transcript (2 Notre Dame credits)', 3], ['1.5 of 3 (the rest is over the cap)', 3], ['', undefined]] as const) assert.equal(transcriptCredits(cell), credits, cell);
  });
});

describe('a request is compared with its transcripts', () => {
  const row = (courseId: string, title: string, letters: string | string[], term: string, more: Partial<TranscriptRow> = {}): TranscriptRow => ({ courseId, title, credits: 3, letters: [letters].flat(), term, ...more });
  const nd: Transcript = { file: 'nd.pdf', notreDame: true, gpa: 3.667, entered: ['Fall 2026'], rows: [row('CSE 60111', 'Complexity and Algorithms', 'A', 'Fall 2026'), row('CSE 60641', 'Graduate Operating Systems', 'B+', 'Fall 2026')] };
  const other: Transcript = { file: 'ms.pdf', notreDame: false, university: 'Example State University', rows: [row('CS 501', 'Invented Systems', 'A', 'Fall 2024'), row('CS 502', 'Invented Networks', 'B', 'Spring 2025'), row('CS 503', 'Invented Theory', [], 'Spring 2025', { mark: '72' })] };
  const listed = (courseId: string, title: string, grade: string, term: string, more: Partial<ListedCourse> = {}): ListedCourse => ({ courseId, title, university: 'Example State University', credits: 3, grade, term, typed: false, changed: [], slot: 'masters', ...more });
  const facts = (courses: ListedCourse[], more: Partial<RequestFacts> = {}): RequestFacts => ({ protectedPart: 'intact', courses, unread: false, imported: {}, fromNone: 0, leftOut: '', ...more });
  const one = (course: ListedCourse, transcripts: Transcript[] = [nd, other], titles?: RulesTitles): [string, ...string[]] => {
    const c = compareRequest(facts([course]), transcripts, titles).courses[0]!;
    return [c.state, ...c.differences.map((d) => `${d.part}: ${d.transcript}${d.declared ? ' (declared)' : ''}`)];
  };

  it('the same course; a title the transcript cuts short is the same where the course rules have it in full', () => {
    assert.deepEqual(one(listed('CS 501', 'Invented Systems', 'A', 'Fall 2024')), ['same']);
    const longer = listed('cs501', 'INVENTED SYSTEMS AND MORE OF THEM', 'A', 'Fall 2024');
    assert.deepEqual(one(longer, undefined, () => ['Invented Systems and More of Them']), ['same']);
    // Otherwise by eye, and so is a title that says less than the transcript's.
    assert.deepEqual(one(longer), ['unsure', 'title: Invented Systems']);
    assert.deepEqual(one(listed('CS 501', 'Invented', 'A', 'Fall 2024')), ['unsure', 'title: Invented Systems']);
    // Without a number the title finds the course, cut short or not.
    const unnumbered: Transcript = { ...other, rows: [row('', 'Invented Theory of', 'A', 'Fall 2024')] };
    assert.deepEqual(one(listed('', 'Invented Theory of Everything', 'A', 'Fall 2024'), [unnumbered], () => ['Invented Theory of Everything']), ['same']);
    assert.deepEqual(one(listed('CSE 60111', 'Complexity and Algorithms', 'A', 'Fall 2026', { university: '', slot: 'nd' })), ['same']);
  });

  it('a part that differs, whether or not the email says the student changed it', () => {
    assert.deepEqual(one(listed('CS 502', 'Invented Networks', 'A', 'Spring 2025')), ['differs', 'grade: B']);
    assert.deepEqual(one(listed('CS 502', 'Invented Networks', 'A', 'Spring 2025', { changed: ['grade'] })), ['declared', 'grade: B (declared)']);
    assert.deepEqual(one(listed('CS 502', 'Invented Networks', 'A', 'Fall 2025', { credits: 4, changed: ['grade'] })), ['differs', 'credits: 3', 'grade: B (declared)', 'term: Spring 2025']);
    assert.deepEqual(one(listed('CS 601', 'Invented Networks', 'B', 'Spring 2025')), ['differs', 'course number: CS 502']);
    assert.deepEqual(one(listed('CS 502', 'Another Subject', 'B', 'Spring 2025')), ['differs', 'title: Invented Networks']);
  });

  it('a level the student changed, or an undergraduate course under a master’s transcript, is looked at', () => {
    const levels: Transcript = { ...other, rows: [row('CS 301', 'Invented Basics', 'A', 'Fall 2024', { level: 'undergraduate' }), row('CS 501', 'Invented Systems', 'A', 'Fall 2024', { level: 'graduate' })] };
    assert.deepEqual(one(listed('CS 301', 'Invented Basics', 'A', 'Fall 2024'), [levels]), ['unsure', 'level: undergraduate']);
    assert.deepEqual(one(listed('CS 301', 'Invented Basics', 'A', 'Fall 2024', { changed: ['level'] }), [levels]), ['declared', 'level: undergraduate (declared)']);
    assert.deepEqual(one(listed('CS 301', 'Invented Basics', 'A', 'Fall 2024', { slot: 'bachelors' }), [levels]), ['same']);
    assert.deepEqual(one(listed('CS 501', 'Invented Systems', 'A', 'Fall 2024'), [levels]), ['same']);
    assert.deepEqual(one(listed('CS 501', 'Invented Systems', 'A', 'Fall 2024', { changed: ['level'] })), ['declared', 'level: not printed (declared)']);
  });

  it('a campus of a system whose transcript prints only the system’s name is no other university; another campus is, by eye', () => {
    let campuses = 0;
    for (const s of MULTI_CAMPUS_SYSTEMS)
      for (const campus of s.campuses) {
        assert.deepEqual(one(listed('CS 501', 'Invented Systems', 'A', 'Fall 2024', { university: campus.full }), [{ ...other, university: s.system }]), ['same'], campus.full);
        campuses++;
      }
    assert.ok(campuses > 50);
    const at = (name: string): string => MULTI_CAMPUS_SYSTEMS.flatMap((s) => s.campuses).find((c) => c.name === name)!.full;
    assert.deepEqual(one(listed('CS 501', 'Invented Systems', 'A', 'Fall 2024', { university: at('Buffalo') }), [{ ...other, university: at('Stony Brook') }]), ['unsure', `university: ${at('Stony Brook')}`]);
  });

  it('credit that Notre Dame posted has no grade there: it never confirms one', () => {
    const posting: Transcript = { ...nd, rows: [...nd.rows, row('CS 501', 'Invented Systems', 'IP', 'Fall 2026', { posted: true })] };
    assert.deepEqual(one(listed('CS 501', 'Invented Systems', 'A', 'Fall 2024'), [posting]), ['unsure', 'grade: not printed']);
    // The university's own transcript has it, whichever comes first.
    for (const both of [[posting, other], [other, posting]]) {
      assert.deepEqual(one(listed('CS 501', 'Invented Systems', 'A', 'Fall 2024'), both), ['same']);
      assert.deepEqual(one(listed('CS 501', 'Invented Systems', 'B', 'Fall 2024'), both), ['differs', 'grade: A']);
      // Taken from Notre Dame's transcript, by its source or by its missing grade.
      for (const grade of ['—', 'IP']) assert.deepEqual(one(listed('CS 501', 'Invented Systems', grade, 'Fall 2026', { slot: 'nd' }), both), ['same']);
      assert.deepEqual(one({ ...listed('CS 501', 'Invented Systems', '—', 'Fall 2026', { typed: true }), slot: undefined } as unknown as ListedCourse, both), ['same']);
    }
  });

  it('a mark in no table is the student’s reading, and said to be', () => {
    assert.deepEqual(one(listed('CS 503', 'Invented Theory', 'B', 'Spring 2025', { mark: '72' })), ['declared', 'grade: 72 (declared)']);
    assert.deepEqual(one(listed('CS 503', 'Invented Theory', 'B', 'Spring 2025')), ['differs', 'grade: 72']);
  });

  it('not on its transcript, and no transcript of its university', () => {
    assert.deepEqual(one(listed('CS 999', 'Nowhere', 'A', 'Fall 2024')), ['absent']);
    assert.deepEqual(one(listed('CS 501', 'Invented Systems', 'A', 'Fall 2024'), [nd]), ['no-transcript']);
    assert.deepEqual(one(listed('CSE 60999', 'Nowhere', 'A', 'Fall 2026', { university: '' })), ['absent']);
  });

  it('what only a scan shows is to be checked by eye', () => {
    const scan: Transcript = { ...other, approximate: true };
    assert.deepEqual(one(listed('CS 502', 'Invented Networks', 'A', 'Spring 2025'), [scan]), ['unsure', 'grade: B']);
    assert.deepEqual(one(listed('CS 999', 'Nowhere', 'A', 'Fall 2024'), [scan]), ['unsure']);
  });

  it('one course listed twice with two grades is two courses, and only one is on the transcript', () => {
    const mail = requests.find((r) => r.kind === 'transfer')!.text;
    const [line] = /\n[^\n\t]+\t[^\n]*\t(?:A|A-|B\+|B)\t[^\n]*/.exec(mail)!;
    const again = line.replace(/\t(?:A|A-|B\+|B)\t/, '\tC\t');
    const before = readRequest(readPlainMessage(mail, MARKER_LINE))!.courses.length;
    const twice = readRequest(readPlainMessage(mail.replace(line, line + again), MARKER_LINE))!.courses;
    assert.equal(twice.length, before + 1);
    const c = compareRequest(facts([listed('CS 501', 'Invented Systems', 'A', 'Fall 2024'), listed('CS 501', 'Invented Systems', 'B-', 'Fall 2024')]), [other]);
    assert.deepEqual(c.courses.map((x) => x.state), ['same', 'absent']);
  });

  it('a course taken twice is compared with its own semester', () => {
    const twice: Transcript = { ...other, rows: [row('CS 501', 'Invented Systems', 'C', 'Fall 2023'), row('CS 501', 'Invented Systems', 'A', 'Fall 2024')] };
    const c = compareRequest(facts([listed('CS 501', 'Invented Systems', 'A', 'Fall 2024'), listed('CS 501', 'Invented Systems', 'C', 'Fall 2023')]), [twice]);
    assert.deepEqual(c.courses.map((x) => x.state), ['same', 'same']);
  });

  it('of an older and a newer transcript, the one the email agrees with; its courses are not listed twice', () => {
    const older: Transcript = { ...nd, file: 'old.pdf', gpa: 3.5, rows: [row('CSE 60111', 'Complexity and Algorithms', 'IP', 'Fall 2026')] };
    const c = compareRequest(facts([listed('CSE 60111', 'Complexity and Algorithms', 'A', 'Fall 2026', { university: '', slot: 'nd' })], { gpa: 3.67, entered: 'Fall 2026', imported: { nd: 2 } }), [older, nd]);
    assert.deepEqual([c.courses[0]!.state, c.courses[0]!.transcript!.file], ['same', 'nd.pdf']);
    assert.deepEqual(c.unlisted.map((u) => [u.transcript.file, u.rows.map((r) => r.courseId)]), [['nd.pdf', ['CSE 60641']]]);
    assert.deepEqual([c.gpa, c.entered, c.gaps], [{ email: 3.67, transcript: 3.667 }, { email: 'Fall 2026', transcript: 'Fall 2026' }, []]);
  });

  it('a GPA is compared as printed; without Notre Dame’s transcript it is not compared at all', () => {
    assert.deepEqual([sameGpa(3.667, 3.667), sameGpa(3, 3.0), sameGpa(3.0, 2.996), roundedGpa(3.0, 2.996), roundedGpa(3.67, 3.667), roundedGpa(3.9, 3.667)], [true, true, false, true, true, false]);
    const course = listed('CS 501', 'Invented Systems', 'A', 'Fall 2024');
    const said = (transcripts: Transcript[]): unknown[] => (({ gpa, entered, notreDame }) => [gpa, entered, notreDame])(compareRequest(facts([course], { gpa: 3.667, entered: 'Fall 2026' }), transcripts));
    assert.deepEqual(said([other]), [{ email: 3.667 }, { email: 'Fall 2026' }, false]);
    // The Ph.D. after our own MSCSE: its semester, where the transcript shows the first degree awarded.
    assert.deepEqual(said([{ ...nd, entered: ['Fall 2024', 'Fall 2026'] }])[1], { email: 'Fall 2026', transcript: 'Fall 2026' });
    assert.deepEqual(said([{ ...nd, entered: ['Fall 2024'] }])[1], { email: 'Fall 2026', transcript: 'Fall 2024' });
    assert.deepEqual(said([other, { file: 'nd.pdf', notreDame: true, rows: nd.rows }]), [{ email: 3.667 }, { email: 'Fall 2026' }, true]);
  });

  it('the email’s own count: a course it does not account for is named by number only when there is no other reason', () => {
    const ask = listed('CS 501', 'Invented Systems', 'A', 'Fall 2024');
    const gaps = (more: Partial<RequestFacts>, transcripts: Transcript[] = [nd, other]): string[] => compareRequest(facts([ask], more), transcripts).gaps.map((g) => `${g.transcript.file} ${g.said} of ${g.shown}`);
    assert.deepEqual(gaps({ imported: { nd: 2, masters: 3 } }), []);
    assert.deepEqual(gaps({ imported: { nd: 1, masters: 2 } }), ['nd.pdf 1 of 2', 'ms.pdf 2 of 3']);
    assert.deepEqual(gaps({ imported: { nd: 2, masters: 9 } }), ['ms.pdf 9 of 3']);
    // Left out by the student, and said; typed in; credit Notre Dame's transcript lists too; a 4+1; a scan.
    assert.deepEqual(gaps({ imported: { nd: 2, masters: 2 }, leftOut: 'Read from my master’s transcript but left out by me: CS 502 Invented Networks (3 credits, B, Spring 2025).' }), []);
    assert.deepEqual(gaps({ imported: { nd: 2, masters: 2 }, leftOut: 'Read from my master’s transcript but left out by me: CS 5020 Another (3 credits, B, Spring 2025).' }), ['ms.pdf 2 of 3']);
    assert.deepEqual(gaps({ imported: { nd: 2, masters: 2 }, fromNone: 1 }), []);
    const posting: Transcript = { ...nd, rows: [...nd.rows, row('CS 502', 'Invented Networks', [], 'Fall 2026', { posted: true })] };
    assert.deepEqual(gaps({ imported: { nd: 2, masters: 2 } }, [posting, other]), []);
    // The course asked about is that credit: which transcript the Master's row held is then not known.
    const listedThere = compareRequest(facts([listed('CS 502', 'Invented Networks', '—', 'Fall 2026', { slot: 'nd' })], { imported: { nd: 3, masters: 3 } }), [posting, other]);
    assert.deepEqual([listedThere.courses[0]!.state, listedThere.courses[0]!.transcript!.file, listedThere.gaps], ['same', 'nd.pdf', []]);
    const elsewhere = compareRequest(facts([listed('CS 502', 'Invented Networks', '—', 'Spring 2025', { slot: 'nd' })], { imported: { nd: 3, masters: 3 } }), [nd, other]);
    assert.deepEqual([elsewhere.courses[0]!.state, elsewhere.gaps.map((g) => g.transcript.file)], ['same', ['nd.pdf']]);
    assert.deepEqual(gaps({ imported: { nd: 2, masters: 1 } }, [nd, { ...other, undergraduateToo: true }]), []);
    assert.deepEqual(gaps({ imported: { nd: 2, masters: 1 } }, [nd, { ...other, approximate: true }]), []);
  });
});

describe('the page’s address', () => {
  it('its first one, request-check.html, still leads to it: a bookmark keeps working', () => {
    const root = new URL('../', import.meta.url);
    const first = readFileSync(new URL('public/request-check.html', root), 'utf8');
    const to = /<meta http-equiv="refresh" content="0; url=([^"]+)" \/>/.exec(first)?.[1];
    assert.equal(to, 'check.html');
    assert.ok(first.includes(`<a href="${to}">`)); // for a browser that does not follow by itself
    assert.ok(existsSync(new URL(to!, root)));
    assert.match(first, /<meta name="robots" content="noindex" \/>/);
    assert.doesNotMatch(first, /<script/);
  });
});
