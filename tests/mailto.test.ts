// "Open in my email app" (DGS 2026-09-13): the mailto: link behind the copy
// dialog carries To, Cc and Subject; the body only while short enough for
// every client (Outlook for Windows cuts a mailto: at about 2 000 characters).
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { MAILTO_BODY_LIMIT } from '../src/ui/contacts.ts';
import { mailtoHref } from '../src/ui/copy-dialog.ts';

describe('mailto: behind the copy dialog', () => {
  const dgs = { role: 'DGS', name: 'X', email: 'tjung@nd.edu' };
  it('To, Cc, Subject and a short body', () => {
    const href = mailtoHref({ ...dgs, cc: { role: 'Grad Admin', name: 'Y', email: 'csalmons@nd.edu' } }, 'Course review request', 'Dear DGS,\n\nline & more', true)!;
    assert.equal(href, 'mailto:tjung%40nd.edu?cc=csalmons%40nd.edu&subject=Course%20review%20request&body=Dear%20DGS%2C%0A%0Aline%20%26%20more');
  });
  it('a long message is replaced by a clipboard reminder, never truncated', () => {
    const long = 'x'.repeat(MAILTO_BODY_LIMIT + 1);
    const href = mailtoHref(dgs, 'S', long, true)!;
    assert.doesNotMatch(href, /xxxxxxxxxx/);
    assert.match(decodeURIComponent(href), /^mailto:tjung@nd\.edu\?subject=S&body=\[DELETE THIS LINE AND PASTE: the full message was automatically copied to your clipboard/);
    assert.match(decodeURIComponent(mailtoHref(dgs, 'S', long, false)!), /\[DELETE THIS LINE AND PASTE: copy the full message from the Graduate Degree Simulation page/);
  });
  it('half a character in the message or subject does not throw (red-team RT-288)', () => {
    const href = mailtoHref(dgs, 'Review of Special Topics \ud835', 'CS 59100 Special Topics in Computer Systems \ud835', true);
    assert.match(decodeURIComponent(href), /Special Topics in Computer Systems \uFFFD$/);
    assert.match(decodeURIComponent(href), /subject=Review of Special Topics \uFFFD&/);
    assert.match(decodeURIComponent(mailtoHref(dgs, 'S', 'a whole one: \u{1D53C}', true)), /a whole one: \u{1D53C}$/u);
  });
  it('no address on file (the advisor): the link still opens the email app, To left empty (DGS 2026-09-15)', () => {
    // A message with tables is always pasted, however short (2026-09-23).
    assert.match(decodeURIComponent(mailtoHref(dgs, 'S', 'short', true, true)), /body=\[DELETE THIS LINE AND PASTE: the full message was automatically copied/);
    assert.equal(mailtoHref({ role: 'Your advisor', name: 'Prof. Example' }, 'S', 'body', true), 'mailto:?subject=S&body=body');
  });
});

// RT-191 (red-team, 2026-12-10): the placeholder said "Then attach your
// transcript PDFs and send." on every draft, where the advisor summary's
// dialog asks for none (W-CL878). Since 2026-12-19 every request to the DGS
// and to the Grad Admin asks for ALL transcripts, the current Notre Dame one
// included, whether or not they were sent before (DGS) — the placeholder
// says so; the advisor summary's still ends "Then send."
describe('the placeholder asks for transcripts only where the dialog does (RT-191)', () => {
  const dgs = { role: 'DGS', name: 'X', email: 'tjung@nd.edu' };
  const long = 'x'.repeat(MAILTO_BODY_LIMIT + 1);
  it('no attach step: “Then send.”, copied or not', () => {
    for (const copied of [true, false]) {
      const body = decodeURIComponent(mailtoHref(dgs, 'S', long, copied, false, false));
      assert.match(body, /Then send\.\]/);
      assert.doesNotMatch(body, /attach/i);
    }
  });
  it('an attach step, or a caller that says nothing: every transcript, named', () => {
    const then = /Then attach ALL your transcript PDFs — your current Notre Dame transcript and every earlier one — and send\.\]/;
    assert.match(decodeURIComponent(mailtoHref(dgs, 'S', long, true, false, true)), then);
    assert.match(decodeURIComponent(mailtoHref(dgs, 'S', long, true)), then);
    assert.match(decodeURIComponent(mailtoHref(dgs, 'S', long, false, false, true)), then, 'not copied: the same ending');
  });
});

// RT-192 (red-team, 2026-12-10): with a co-advisor, step 1 read "type your
// advisors’s email address in the To field". The caller names the address.
describe('step 1 names the address to type in the reader’s number (RT-192)', async () => {
  const { typeAddressClause } = await import('../src/ui/copy-dialog.ts');
  it('two advisors: “your advisors’ email addresses”', () => {
    const clause = typeAddressClause({ role: 'Your advisors', name: 'A and B', addressPhrase: 'your advisors’ email addresses' }, true);
    assert.equal(clause, ' and type your advisors’ email addresses in the To field');
    assert.doesNotMatch(clause, /advisors’s/);
  });
  it('one advisor: as before, byte for byte', () => {
    assert.equal(typeAddressClause({ role: 'Your advisor', name: 'A' }, true), ' and type your advisor’s email address in the To field');
  });
  it('an address on file: nothing to type', () => {
    assert.equal(typeAddressClause({ role: 'Your advisor', name: 'A', email: 'a@nd.edu' }, false), '');
  });
});

// RT-193 (red-team, 2026-12-10): a contact cell the page marks unusable
// (“mailto:tjung@nd.edu”, “csalmons@nd,edu”) still became the To or Cc of
// “Open in my email app”. It is handled as a missing one (DGS 2026-09-15).
describe('an unusable To or Cc is left out of the email-app link (RT-193)', async () => {
  const { ccClause, typeAddressClause } = await import('../src/ui/copy-dialog.ts');
  it('a bad To: the link opens with an empty To', () => {
    assert.match(mailtoHref({ role: 'Director of Graduate Studies (DGS)', name: 'X', email: 'mailto:tjung@nd.edu' }, 'S', 'body', true), /^mailto:\?/);
  });
  it('a bad Cc: no cc=', () => {
    const href = mailtoHref({ role: 'Grad Admin', name: 'Y', email: 'csalmons@nd.edu', cc: { role: 'DGS', name: 'X', email: 'csalmons@nd,edu' } }, 'S', 'body', true);
    assert.doesNotMatch(href, /cc=/);
    assert.match(href, /^mailto:csalmons%40nd\.edu\?subject=S/);
  });
  it('step 1 asks to type the address, by the caller’s short name, and to add a dropped Cc', () => {
    assert.equal(typeAddressClause({ role: 'Director of Graduate Studies (DGS)', name: 'X', email: 'tjung at nd.edu', addressPhrase: 'the DGS’s email address' }, true), ' and type the DGS’s email address in the To field');
    assert.equal(ccClause({ role: 'Grad Admin', name: 'Y', email: 'csalmons@nd.edu', cc: { role: 'Director of Graduate Studies (DGS)', name: 'X', email: 'csalmons@nd,edu', addressPhrase: 'the DGS’s address' } }), ' and add the DGS’s address in Cc');
    assert.equal(ccClause({ role: 'Grad Admin', name: 'Y', email: 'csalmons@nd.edu', cc: { role: 'DGS', name: 'X', email: 'tjung@nd.edu' } }), '');
  });
});
