// "Does this text come from a Notre Dame transcript?" — shared by the ND
// parser (which REJECTS transcripts that fail it) and the external parser
// (which REDIRECTS transcripts that pass it to the ND row). Pure.
//
// Positive markers only. An e-mail address never decides (2026-09-05): a
// current ND student's contact address on file at a previous institution is
// "…@nd.edu", which made a real IIT transcript look like Notre Dame's. Nor
// does a "Notre Dame, IN 46556" mailing address (a student's home address on
// another university's transcript).
import { otherNotreDameSpans } from '../data/other-notre-dames.ts';

// Other institutions called Notre Dame are told apart in src/data/other-notre-dames.ts:
// the course names every page reads need that much of this file, and only the transcript
// readers, loaded at an import, the rest.
export { namesOtherNotreDame } from '../data/other-notre-dames.ts';

/** `text` with each other Notre Dame replaced by a space. */
export function withoutOtherNotreDames(text: string): string {
  let out = '';
  let at = 0;
  for (const [start, end] of otherNotreDameSpans(text)) {
    out += text.slice(at, start) + ' ';
    at = end;
  }
  return out + text.slice(at);
}

/** The part of a transcript that names the university that issued it: the
 * lines before its first course line (a subject code, a number and a title).
 * Another university's transcript names Notre Dame among its courses — a
 * transfer-credit block, a course taken there one summer — and that is not
 * Notre Dame's transcript (blue/red-team review of Option 1, item 14; DGS
 * 2026-10-08: option (b)). */
function headerOf(text: string): string {
  const firstCourse = /^[ \t]*[A-Z]{2,4}[ \t]?\d{3,5}[A-Z]?[ \t]+[A-Za-z]/m.exec(text);
  return firstCourse ? text.slice(0, firstCourse.index) : text;
}

export function looksLikeNotreDameTranscript(text: string): boolean {
  // An "@" drawn apart from its address ("robin.testcase @ nd.edu": another
  // font, or a gap the line reader turned into spaces) is joined to it first,
  // so the address goes whole (red-team RT-287).
  const noEmails = withoutOtherNotreDames(text.replace(/[ \t]*@[ \t]*/g, '@').replace(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, ' '));
  // insideND URLs live in the browser's print footer of the unofficial
  // transcript. An nd.edu address counts only as a URL — after a scheme or
  // "www." — or as insideND: the second half of an e-mail address wrapped
  // onto another line ("robin.testcase@" … "nd.edu", "@nd.edu",
  // "cse.nd.edu") is still an e-mail address, which never decides (RT-287).
  if (/(?:https?:\/\/|\bwww\.)(?:[\w-]+\.)*nd\.edu\b/i.test(noEmails) || /\binside\.nd\b/i.test(noEmails)) return true;
  // The issuer's own labels, anywhere: the official transcript's
  // "UNIVERSITY OF NOTRE DAME CREDIT:" section (it follows the transfer
  // block, whose course lines end the header) and the running-totals
  // "NOTRE DAME Ehrs:". A transfer block names a source, not a section.
  if (/university\s+of\s+notre\s+dame\s+credit\b/i.test(noEmails) || /notre\s+dame\s+ehrs\b/i.test(noEmails)) return true;
  // Only the header names the issuer (item 14, above), and not a line about
  // transfer credit — nor one up to three lines under a "transfer" heading,
  // where another university's transcript names the credit's source.
  const header = headerOf(noEmails);
  // Every mention below contains "notre dame", so a text without it has none
  // (efficiency, 2026-10-07): the line scan only runs on text that can match.
  if (!/notre\s+dame/i.test(header)) return false;
  const lines = header.split('\n');
  return lines.some((line, i) => {
    if (!/notre\s+dame/i.test(line)) return false;
    if (lines.slice(Math.max(0, i - 3), i + 1).some((l) => /transfer/i.test(l))) return false;
    // The RECIPIENT of another university's transcript (F5, Batch B
    // 2026-10-09): a delivery cover names Notre Dame as where the document
    // goes — UCLA's "Recipient: University of Notre Dame", eScrip-Safe's
    // "To: University of Notre Dame" and the lines under its "Receiver
    // Information" heading. A label before the mention, or such a heading up
    // to three lines above, says the line is not the issuer's.
    if (RECIPIENT_LABEL_RE.test(line) || RECIPIENT_PHRASE_RE.test(line)) return false;
    if (lines.slice(Math.max(0, i - 3), i).some((l) => RECIPIENT_HEADING_RE.test(l))) return false;
    // An earlier degree or school on another university's record (red-team
    // RT-104, 2026-12-11): a master's record lists the bachelor's from Notre
    // Dame under "External Degrees" or "Prior Degree:". That label on the
    // line or up to three lines above says Notre Dame is not the issuer.
    if (lines.slice(Math.max(0, i - 3), i + 1).some((l) => EARLIER_SCHOOL_RE.test(l))) return false;
    if (/university\s+of\s+notre\s+dame/i.test(line)) return true;
    return !/notre\s+dame,?\s+(in|indiana)\b/i.test(line);
  });
}
/** "Recipient:", "To:", "Sent to", "Delivered to", "Receiver", "Destination",
 * "Requested by", "Order(ed) by" — before the mention of Notre Dame on the
 * same line. */
const RECIPIENT_LABEL_RE = /\b(?:recipient|to|sent\s+to|deliver(?:ed)?\s+to|receiver|destination|requested\s+by|order(?:ed)?\s+(?:by|for)|release\s+to)\s*:[^\n]*notre\s+dame/i;
/** The recipient named without a colon (red-team RT-104): "Sent to
 * University of Notre Dame on …", "Prepared for …". */
const RECIPIENT_PHRASE_RE = /\b(?:(?:sent|issued|mailed|released|delivered|forwarded)\s+to|prepared\s+for)\b[^\n]*notre\s+dame/i;
/** A heading that opens the recipient's block on a delivery cover — also any
 * short line ending in "to:" ("Issued To:", "Mailed To:"; RT-104). */
const RECIPIENT_HEADING_RE = /^\s*(?:(?:receiver|recipient|destination|deliver(?:y|ed)\s+to|sent\s+to)(?:\s+information|\s+details)?\s*:?|[A-Za-z]+(?:\s+[A-Za-z]+)?\s+to\s*:)\s*$/i;
/** A label naming an earlier degree or school (RT-104). */
const EARLIER_SCHOOL_RE = /\b(?:previous|prior|external|other|earlier|outside)\s+(?:degrees?|institutions?|schools?|colleges?|universit(?:y|ies)|education)\b|\badmitted\s+from\b|\bdegrees?\s+(?:earned|received|awarded)\s+elsewhere\b/i;
