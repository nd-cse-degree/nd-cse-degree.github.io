// The copied message as it will look once pasted, drawn in the copy window
// (DGS 2026-12-23: "did you match the visual style of those with the current
// one of app?"). The window showed the plain-text flavour, whose [MET] tags and
// tab-separated rows are not what a mail program receives.
//
// The formatted flavour is a string of our own making (email-html.ts,
// review-request.ts): a handful of tags, every attribute in double quotes,
// every text escaped. It is READ here — cut into tags and words, and built
// with createElement and text nodes — and never handed to innerHTML; a tag or
// an attribute that is not on the lists below is left out, and a style is set
// through the element's own `style`, as the page's policy asks (style-src
// 'self' refuses a style attribute).

export type MessagePart = string | MessageElement;
export interface MessageElement {
  tag: string;
  attributes: Record<string, string>;
  parts: MessagePart[];
}

const TAGS = new Set(['a', 'br', 'div', 'hr', 'li', 'ol', 'p', 'span', 'strong', 'table', 'td', 'th', 'tr', 'ul']);
const VOID = new Set(['br', 'hr']);
const ATTRIBUTES = new Set(['align', 'bgcolor', 'border', 'cellpadding', 'cellspacing', 'colspan', 'href', 'role', 'start', 'style', 'width']);
const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', nbsp: '\u00a0', middot: '·' };

/** Text as written, its character references read. */
function readText(raw: string): string {
  return raw.replace(/&(?:#(\d+)|([a-z]+));/g, (whole, code: string | undefined, name: string | undefined) => (code !== undefined ? String.fromCodePoint(Number(code)) : (ENTITIES[name!] ?? whole)));
}

/** The message as a tree. A tag not on the list gives its words to the element
 * around it; an unmatched closing tag closes nothing. */
export function readMessage(html: string): MessagePart[] {
  const root: MessageElement = { tag: '', attributes: {}, parts: [] };
  const open: MessageElement[] = [root];
  for (const m of html.matchAll(/<(\/?)([a-z][a-z0-9]*)((?:\s+[a-z-]+="[^"]*")*)\s*>|[^<]+|</g)) {
    const at = open[open.length - 1]!;
    const tag = m[2];
    if (tag === undefined) {
      at.parts.push(readText(m[0]));
    } else if (!TAGS.has(tag)) {
      continue;
    } else if (m[1] === '/') {
      const i = open.map((e) => e.tag).lastIndexOf(tag);
      if (i > 0) open.length = i;
    } else {
      const attributes: Record<string, string> = {};
      for (const a of m[3]!.matchAll(/([a-z-]+)="([^"]*)"/g)) {
        const value = readText(a[2]!);
        if (ATTRIBUTES.has(a[1]!) && (a[1] !== 'href' || /^https:\/\//.test(value))) attributes[a[1]!] = value;
      }
      const e: MessageElement = { tag, attributes, parts: [] };
      at.parts.push(e);
      if (!VOID.has(tag)) open.push(e);
    }
  }
  return root.parts;
}

/** The tree as elements of the page. */
export function drawMessage(parts: readonly MessagePart[], doc: Document = document): DocumentFragment {
  const out = doc.createDocumentFragment();
  for (const p of parts) {
    if (typeof p === 'string') {
      out.append(p);
      continue;
    }
    const e = doc.createElement(p.tag);
    for (const [name, value] of Object.entries(p.attributes)) {
      if (name === 'style') e.style.cssText = value;
      else e.setAttribute(name, value);
    }
    if (p.tag === 'a') {
      e.setAttribute('target', '_blank');
      e.setAttribute('rel', 'noopener noreferrer');
    }
    e.append(drawMessage(p.parts, doc));
    out.append(e);
  }
  return out;
}
