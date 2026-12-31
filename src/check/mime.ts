// An email file (.eml: Gmail's More → Download message, Mimestream's View → Raw Source and
// File → Save, or an email forwarded as an attachment) taken apart into its
// message and its attachments, in the browser. Only what the check page needs:
// the parts of a message (RFC 2045/2046), their transfer encodings, their character
// sets, and names written in other alphabets (RFC 2047, RFC 2231). Nothing here
// fetches anything, and a picture's address in a message is never followed.
//
// No DOM: the unit tests run it in node.

export interface EmailAttachment {
  name: string;
  /** The type the email gives it, in lower case ("application/pdf"). */
  type: string;
  bytes: Uint8Array;
}

export interface EmailFile {
  subject: string;
  from: string;
  /** As the email prints it. */
  date: string;
  /** The message as HTML — each piece, when a mail program cut it around its attachments. */
  html: string;
  /** The message as plain text; '' when the email has none. */
  text: string;
  attachments: EmailAttachment[];
}

/** One byte per character, so that lines and boundaries can be searched for. */
function byteString(bytes: Uint8Array): string {
  // Almost all exported messages are ASCII with base64 attachments. The native
  // decoder avoids spreading millions of bytes into function calls. Only accept a
  // one-to-one decoding — 8-bit parts must keep their original bytes and charset.
  if (bytes.length > 0x8000) {
    try {
      const ascii = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
      if (ascii.length === bytes.length) return ascii;
    } catch {
      // The message contains an 8-bit part.
    }
  }
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return s;
}
function bytesOf(s: string): Uint8Array {
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

/** Text in the character set the email names; UTF-8 for an unknown one. */
function decodeText(bytes: Uint8Array, charset: string | undefined): string {
  try {
    return new TextDecoder(charset || 'utf-8').decode(bytes);
  } catch {
    return new TextDecoder('utf-8').decode(bytes);
  }
}

function fromBase64(s: string): Uint8Array {
  // Current engines can decode wrapped MIME lines straight to bytes. Older
  // engines and damaged messages use the tolerant reader below.
  const native = (Uint8Array as { fromBase64?: (text: string) => Uint8Array }).fromBase64;
  if (native) {
    try {
      return native(s);
    } catch {
      // Ignore stray punctuation and a dangling character as before.
    }
  }
  const clean = s.replace(/[^A-Za-z0-9+/]/g, '');
  // One character over a group of four is no byte: a cut-off file, not an error.
  return bytesOf(atob(clean.slice(0, clean.length - (clean.length % 4 === 1 ? 1 : 0))));
}
const fromHexPairs = (s: string): string => s.replace(/=([0-9A-Fa-f]{2})/g, (_, h: string) => String.fromCharCode(parseInt(h, 16)));
/** A line without the spaces at its end. By hand: a pattern would try each space of a
 * long run in turn, and a message full of them would hold the page for minutes. */
function withoutEndSpaces(line: string): string {
  const cr = line.endsWith('\r') ? '\r' : '';
  let end = line.length - cr.length;
  while (end > 0 && (line[end - 1] === ' ' || line[end - 1] === '\t')) end--;
  return line.slice(0, end) + cr;
}
/** Spaces at the end of a line were added on the way; the one before the "=" that
 * joins two lines is the text's own ("my =" / "transcript"). */
const fromQuotedPrintable = (s: string): Uint8Array => bytesOf(fromHexPairs(s.split('\n').map(withoutEndSpaces).join('\n').replace(/=(?:\r?\n|$)/g, '')));

/** "=?UTF-8?Q?Course_review?=" → "Course review". Two encoded words side by side are
 * one, the space between them being the line's; a letter can be cut between the two. */
function decodeHeader(raw: string): string {
  const word = /=\?([^?]+)\?([bBqQ])\?([^?]*)\?=/g;
  return decodeText(
    bytesOf(
      raw
        .replace(/(\?=)\s+(?==\?[^?]+\?[bBqQ]\?)/g, '$1')
        .replace(word, (_, charset: string, how: string, body: string) => {
          const bytes = how.toLowerCase() === 'b' ? fromBase64(body) : bytesOf(fromHexPairs(body.replace(/_/g, ' ')));
          // Everything to UTF-8, so that the whole line is decoded once, whatever each word's set.
          const set = charset.replace(/\*.*$/, '').toLowerCase();
          return byteString(set === 'utf-8' || set === 'utf8' ? bytes : new TextEncoder().encode(decodeText(bytes, set)));
        }),
    ),
    'utf-8',
  );
}

type Headers = Map<string, string>;
function headersOf(head: string): Headers {
  const headers: Headers = new Map();
  for (const line of head.replace(/\r?\n[ \t]+/g, ' ').split(/\r?\n/)) {
    const at = line.indexOf(':');
    const name = line.slice(0, at).trim().toLowerCase();
    if (at > 0 && !headers.has(name)) headers.set(name, line.slice(at + 1).trim());
  }
  return headers;
}

/** `boundary`, `charset`, `name` or `filename` of a header line, in any of the ways
 * it may be written: quoted or not, in pieces (`name*0`), or in another alphabet (`name*`). */
function parameter(header: string | undefined, name: string): string | undefined {
  if (header === undefined) return undefined;
  const pieces = [...header.matchAll(new RegExp(`;\\s*${name}(\\*\\d+)?(\\*)?\\s*=\\s*(?:"((?:\\\\.|[^"\\\\])*)"|([^;\\s]*))`, 'gi'))];
  if (pieces.length === 0) return undefined;
  let charset: string | undefined;
  const joined = pieces
    .sort((a, b) => Number((a[1] ?? '*0').slice(1)) - Number((b[1] ?? '*0').slice(1)))
    .map((p, i) => {
      let value = p[3] !== undefined ? p[3].replace(/\\(.)/g, '$1') : (p[4] ?? '');
      if (p[2] === undefined) return value;
      if (i === 0) {
        const set = /^([^']*)'[^']*'/.exec(value);
        if (set) {
          charset = set[1];
          value = value.slice(set[0].length);
        }
      }
      return value.replace(/%([0-9A-Fa-f]{2})/g, (_, h: string) => String.fromCharCode(parseInt(h, 16)));
    })
    .join('');
  return charset !== undefined ? decodeText(bytesOf(joined), charset) : decodeHeader(joined);
}

/** An email file's text, without what may stand before its first line. */
const emailText = (bytes: Uint8Array): string => byteString(bytes).replace(/^\u00EF\u00BB\u00BF/, '').replace(/^\s+/, '').replace(/^From [^\r\n]*\r?\n/, '');
/** The headers of an email file; undefined when the text is no email. */
function emailHeaders(raw: string): Headers | undefined {
  const headers = headersOf(raw.slice(0, /\r?\n\r?\n/.exec(raw)?.index ?? 0));
  return ['from', 'subject', 'mime-version', 'received', 'message-id'].some((h) => headers.has(h)) && (headers.has('content-type') || headers.has('from')) ? headers : undefined;
}

interface Leaf {
  /** The headers of the email it stands in: another one, inside an email forwarded as a file. */
  email: Headers;
  type: string;
  name: string | undefined;
  attached: boolean;
  /** What the message calls the part by, when it shows it: a signature's logo. */
  id: string | undefined;
  charset: string | undefined;
  bytes: Uint8Array;
}

const boundaryLine = (boundary: string): RegExp => new RegExp(`(?:^|\\r?\\n)--${boundary.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(--)?[ \\t]*(?=\\r?\\n|$)`, 'g');

/** A part's own leaves, in reading order. Of the versions of one text
 * (multipart/alternative) all are kept: the caller prefers the HTML. `inside` is the email
 * the part stands in; none for an email itself. */
function leavesOf(raw: string, depth: number, inside?: Headers): Leaf[] {
  const gap = /\r?\n\r?\n/.exec(raw);
  // A part may start with its empty line at once: no headers at all.
  const headless = /^\r?\n/.exec(raw);
  const head = headless ? '' : raw.slice(0, gap?.index ?? raw.length);
  const body = headless ? raw.slice(headless[0].length) : gap ? raw.slice(gap.index + gap[0].length) : '';
  const headers = headersOf(head);
  const email = inside ?? headers;
  const kind = headers.get('content-type');
  const type = (kind ?? 'text/plain').split(';')[0]!.trim().toLowerCase();
  const boundary = parameter(kind, 'boundary');
  if (depth > 12) return [];
  if (type.startsWith('multipart/') && boundary !== undefined) {
    const cuts = [...body.matchAll(boundaryLine(boundary))];
    return cuts.flatMap((cut, i) => (cut[1] !== undefined ? [] : leavesOf(body.slice(cut.index + cut[0].length, cuts[i + 1]?.index ?? body.length).replace(/^\r?\n/, ''), depth + 1, email)));
  }
  const how = (headers.get('content-transfer-encoding') ?? '').trim().toLowerCase();
  const bytes = how === 'base64' ? fromBase64(body) : how === 'quoted-printable' ? fromQuotedPrintable(body) : bytesOf(body);
  const disposition = headers.get('content-disposition');
  const name = parameter(disposition, 'filename') ?? parameter(kind, 'name');
  // An email forwarded as a file: what is inside it. Some mail programs send it as a plain file.
  if (type === 'message/rfc822' || /\.eml$/i.test(name ?? '')) {
    const nested = emailText(bytes);
    if (type === 'message/rfc822' || emailHeaders(nested)) return leavesOf(nested, depth + 1);
  }
  return [{ email, type, name, attached: /^\s*attachment/i.test(disposition ?? '') || (name !== undefined && !type.startsWith('text/')), id: /<([^>]+)>/.exec(headers.get('content-id') ?? '')?.[1], charset: parameter(kind, 'charset'), bytes }];
}

/** The email in a file, or undefined when the file is no email. `asked` is found in the
 * message the reader is after: when that one was forwarded as a file, the subject, the
 * sender and the date are its own, not those of the email that carries it. */
export function readEmailFile(bytes: Uint8Array, asked?: RegExp): EmailFile | undefined {
  const raw = emailText(bytes);
  const outer = emailHeaders(raw);
  return outer && readMessage(raw, outer, asked);
}

/** A text selection needs the original MIME headers and the complete message.
 * In particular, a mail link, the rendered body and a selection cut short before
 * the last attachment must never stand in for the message. */
export function readEmailSource(source: string, asked?: RegExp): EmailFile | undefined {
  const raw = /[^\x00-\x7f]/.test(source) ? emailText(new TextEncoder().encode(source)) : source.trimStart();
  const outer = emailHeaders(raw);
  const kind = outer?.get('content-type');
  if (!outer || !kind || !/^[\w-]+:/.test(raw)) return undefined;
  if (/^multipart\//i.test(kind)) {
    const boundary = parameter(kind, 'boundary');
    if (!boundary || ![...raw.matchAll(boundaryLine(boundary))].some((cut) => cut[1])) return undefined;
  }
  return readMessage(raw, outer, asked);
}

function readMessage(raw: string, outer: Headers, asked?: RegExp): EmailFile {
  const leaves = leavesOf(raw, 0);
  const texts = leaves.filter((l) => /^text\/(?:html|plain)$/.test(l.type) && !l.attached).map((l) => ({ ...l, words: decodeText(l.bytes, l.charset) }));
  const said = (type: string): string =>
    texts
      .filter((l) => l.type === type)
      .map((l) => l.words)
      .join('\n');
  // In HTML a mail program may have put a tag or a fixed space between two of the words.
  const headers = (asked && texts.find((l) => asked.test(l.words.replace(/<[^>]*>/g, '').replace(/&nbsp;|&#(?:160|xa0);/gi, ' ')))?.email) ?? outer;
  const html = said('text/html');
  const shownInside = (l: Leaf): boolean => l.type.startsWith('image/') && l.id !== undefined && html.includes(`cid:${l.id}`);
  return {
    subject: decodeHeader(headers.get('subject') ?? ''),
    from: decodeHeader(headers.get('from') ?? ''),
    date: headers.get('date') ?? '',
    html,
    text: said('text/plain'),
    attachments: leaves.filter((l) => (l.attached || !/^text\/(?:html|plain)$/.test(l.type)) && !shownInside(l)).map((l) => ({ name: l.name ?? '', type: l.type, bytes: l.bytes })),
  };
}

/** A PDF by what it holds: mail programs send some as "application/octet-stream". */
export const isPdf = (bytes: Uint8Array): boolean => byteString(bytes.subarray(0, 1024)).includes('%PDF-');
